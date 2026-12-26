// 运行策略：会话记忆、阶段迁移、观察效果、完成判定及失败恢复。
// 加载与纯判定不访问配置、文件、模型或设备；可变记忆和熔断计数只属于各自实例。
module.exports = {
  Memory: Memory,
  EffectEvaluator: EffectEvaluator,
  FailureCircuitBreaker: FailureCircuitBreaker,
  fingerprint: {
    coarsePageSignature: coarsePageSignature,
    normalize: normalizeFingerprint,
    create: createFingerprint
  },
  CompletionEvaluator: CompletionEvaluator,
  RecoveryPolicy: RecoveryPolicy,
  StageManager: StageManager
}

// 共享纯规则。效果只认 pageType；完成判定额外接受 pageState，不合并这两种语义。
function getPerception (observation) {
  return observation && (observation.perception || observation.localPerception || observation.vlmPerception) || observation || {}
}

function getReopenTaskList (profile) {
  return profile && profile.recovery && profile.recovery.reopenTaskList || null
}

function getMaxConsecutiveNoTask (profile, state) {
  profile = profile || {}
  state = state || {}
  return Number(state.maxConsecutiveNoTask ||
    profile.guardrails && profile.guardrails.maxConsecutiveNoTask ||
    profile.runtimeHints && profile.runtimeHints.maxConsecutiveNoTask || 3)
}

function isNoTaskComplete (profile, state) {
  state = state || {}
  return Number(state.consecutiveNoTask || 0) >= getMaxConsecutiveNoTask(profile, state)
}

function positiveInteger (value, fallback) {
  return typeof value === 'number' && isFinite(value) && value > 0 && Math.floor(value) === value ? value : fallback
}

function fingerprintId (value) {
  return typeof value === 'string' ? value : value && value.id || ''
}

// 会话记忆：有界保留最近记录；summary 不扩展为完整轨迹或持久化入口。
function Memory (options) {
  options = options || {}
  this.sessionId = options.sessionId || ('agent_' + new Date().getTime())
  this.taskId = options.taskId || 'default'
  this.goal = options.goal || ''
  this.round = 0
  this.status = 'running'
  this.observations = []
  this.actions = []
  this.failures = []
  this.outcomes = []
  let limits = options.limits || {}
  this.limits = {
    observations: positiveInteger(limits.observations, 50),
    actions: positiveInteger(limits.actions, 50),
    failures: positiveInteger(limits.failures, 30),
    outcomes: positiveInteger(limits.outcomes, 30)
  }
}

Memory.prototype._appendBounded = function (items, item, limit) {
  items.push(item)
  if (items.length > limit) items.splice(0, items.length - limit)
}

Memory.prototype.nextRound = function () {
  this.round += 1
  return this.round
}

Memory.prototype.addObservation = function (observation) {
  this._appendBounded(this.observations, {
    round: this.round, observation: observation, time: new Date().getTime()
  }, this.limits.observations)
}

Memory.prototype.addAction = function (action, result) {
  this._appendBounded(this.actions, {
    round: this.round, action: action, result: result, time: new Date().getTime()
  }, this.limits.actions)
}

Memory.prototype.addFailure = function (failure) {
  this._appendBounded(this.failures, {
    round: this.round, failure: failure, time: new Date().getTime()
  }, this.limits.failures)
}

Memory.prototype.addOutcome = function (outcome) {
  this._appendBounded(this.outcomes, {
    round: this.round, outcome: outcome, time: new Date().getTime()
  }, this.limits.outcomes)
}

Memory.prototype.summary = function () {
  return {
    sessionId: this.sessionId,
    taskId: this.taskId,
    goal: this.goal,
    round: this.round,
    status: this.status,
    observations: this.observations.slice(-5),
    actions: this.actions.slice(-10),
    failures: this.failures.slice(-5),
    outcomes: this.outcomes.slice(-5)
  }
}

// 阶段授权：未知阶段或不在允许迁移集合中时拒绝，不自行推进会话状态。
function StageManager () {}

StageManager.prototype.findStage = function (profile, stageId) {
  profile = profile || {}
  let stages = profile.stages || []
  if (stages.length === 0) return { id: 'default', allowedTools: profile.tools || [] }
  for (let i = 0; i < stages.length; i++) {
    if (stages[i].id === stageId) return stages[i]
  }
  return null
}

StageManager.prototype.getInitialStageId = function (profile) {
  profile = profile || {}
  return profile.stages && profile.stages[0] ? profile.stages[0].id : 'default'
}

StageManager.prototype.validateNextStage = function (profile, currentStage, nextStageId) {
  if (!nextStageId) return { valid: true, stageId: currentStage && currentStage.id || '' }
  let nextStage = this.findStage(profile, nextStageId)
  if (!nextStage) return { valid: false, reason: '非法阶段迁移：' + nextStageId }
  let allowedNextStages = currentStage && currentStage.allowedNextStages
  if (Array.isArray(allowedNextStages) && allowedNextStages.length > 0 && allowedNextStages.indexOf(nextStageId) === -1) {
    return { valid: false, reason: '当前阶段不允许迁移到：' + nextStageId }
  }
  return { valid: true, stageId: nextStageId, stage: nextStage }
}

StageManager.prototype.isExpectedPageType = function (stage, pageType) {
  if (!stage || !Array.isArray(stage.expectedPageTypes) || stage.expectedPageTypes.length === 0) return true
  if (!pageType) return true
  return stage.expectedPageTypes.indexOf(pageType) >= 0
}

// 动作效果与任务完成分开：工具调用成功不是效果证据，必须有契约和后续观察。
function getEffectContract (profile, stage, action) {
  stage = stage || {}
  action = action || {}
  let actionEffects = stage.actionEffects || {}
  let intent = action.intent || action.arguments && (action.arguments.intent || action.arguments.targetRole)
  let keys = []
  if (action.tool && intent) keys.push(action.tool + ':' + intent)
  if (action.tool) keys.push(action.tool)
  for (let i = 0; i < keys.length; i++) {
    if (actionEffects[keys[i]]) return actionEffects[keys[i]]
  }
  return stage.expectedEffects || null
}

function matchEffectCondition (condition, context) {
  condition = condition || {}
  context = context || {}
  let before = getPerception(context.beforeObservation)
  let after = getPerception(context.observation)
  if (condition.type === 'stageChanged') return context.beforeStageId !== context.stageId
  if (condition.type === 'stageIs') return context.stageId === condition.value
  if (condition.type === 'pageTypeChanged') return !!after.pageType && after.pageType !== before.pageType
  if (condition.type === 'pageTypeIs') return after.pageType === condition.value
  if (condition.type === 'targetStateIs') {
    let states = after.targetStates || after.states || {}
    return states[condition.targetRole || condition.target] === condition.value
  }
  if (condition.type === 'packageChanged') {
    if (after.packageName === before.packageName) return false
    return !Array.isArray(condition.allowedPackages) || condition.allowedPackages.indexOf(after.packageName) >= 0
  }
  if (condition.type === 'packageIs') return after.packageName === condition.value
  if (condition.type === 'completionMatched') return !!context.completionMatched
  return false
}

function matchesEffect (contract, context) {
  if (!contract || typeof contract !== 'object') return false
  let anyOf = Array.isArray(contract.anyOf) ? contract.anyOf : []
  let allOf = Array.isArray(contract.allOf) ? contract.allOf : []
  if (anyOf.length > 0 && !anyOf.some(function (item) {
    return matchEffectCondition(item, context)
  })) return false
  if (allOf.length > 0 && !allOf.every(function (item) {
    return matchEffectCondition(item, context)
  })) return false
  return anyOf.length > 0 || allOf.length > 0
}

function EffectEvaluator () {}

EffectEvaluator.prototype.getContract = function (profile, stage, action) {
  return getEffectContract(profile, stage, action)
}

EffectEvaluator.prototype.evaluate = function (pendingEffect, context) {
  pendingEffect = pendingEffect || {}
  context = context || {}
  if (!pendingEffect.toolResult || pendingEffect.toolResult.success !== true) {
    return { status: 'tool_failure', verified: false, errorCode: 'TOOL_FAILURE', sourceAction: pendingEffect.action || null }
  }
  let contract = pendingEffect.contract || getEffectContract(context.profile, pendingEffect.stage, pendingEffect.action)
  if (!contract || !context.observation) {
    return { status: 'unverified_success', verified: false, errorCode: '', sourceAction: pendingEffect.action || null }
  }
  let matched = matchesEffect(contract, Object.assign({}, context, {
    beforeObservation: pendingEffect.observation,
    beforeStageId: pendingEffect.stageId
  }))
  return {
    status: matched ? 'verified_success' : 'verified_failure',
    verified: matched,
    errorCode: matched ? '' : 'EFFECT_NOT_OBSERVED',
    sourceAction: pendingEffect.action || null
  }
}

function getMaxRounds (profile, state) {
  return Number(state.maxRounds || profile.maxRounds ||
    profile.guardrails && profile.guardrails.maxRounds ||
    profile.runtime && profile.runtime.maxRounds || 0)
}

function matchedResult (success, reason, message) {
  return { matched: true, success: !!success, reason: reason || '', message: message || reason || '' }
}

function CompletionEvaluator () {}

CompletionEvaluator.prototype.evaluate = function (profile, state, observation) {
  profile = profile || {}
  state = state || {}
  let perception = getPerception(observation)
  let pageType = perception && (perception.pageType || perception.pageState) || ''
  // 保持成功条件优先；完成判定的恢复上限使用 truthy 回退，不套用恢复策略的数值覆盖规则。
  if (pageType === 'all_done') return matchedResult(true, 'pageType == all_done', '页面显示全部完成')
  if (isNoTaskComplete(profile, state)) {
    return matchedResult(true, 'consecutiveNoTask >= maxConsecutiveNoTask', '连续无可执行任务，结束')
  }
  let maxRecoveryAttempts = Number(state.maxRecoveryAttempts ||
    profile.guardrails && profile.guardrails.maxRecoveryAttempts || 0)
  let reopen = getReopenTaskList(profile)
  if (!(reopen && reopen.tool) && maxRecoveryAttempts > 0 && Number(state.recoveryAttempts || 0) > maxRecoveryAttempts) {
    return matchedResult(false, 'recoveryAttempts > maxRecoveryAttempts', '恢复次数超限')
  }
  let maxRounds = getMaxRounds(profile, state)
  if (maxRounds > 0 && Number(state.round || 0) >= maxRounds) {
    return matchedResult(false, 'round >= maxRounds', '达到最大执行轮数')
  }
  return { matched: false, success: false, reason: '', message: '' }
}

// 指纹只保留粗粒度文本类别和布局桶；字段顺序及 hash 算法属于稳定标识契约。
function failureTextBucket (value) {
  let text = String(value || '').toLowerCase()
  if (/reward|奖励|领取/.test(text)) return 'reward'
  if (/task|任务|完成|浏览/.test(text)) return 'task'
  if (/popup|弹窗|授权|允许|支付/.test(text)) return 'risk'
  if (/content|内容|阅读/.test(text)) return 'content'
  return ''
}

function failureLayoutBucket (bounds, screen) {
  bounds = bounds || {}
  screen = screen || { width: 1080, height: 2400 }
  let x = typeof bounds.left === 'number' && typeof bounds.right === 'number' ? (bounds.left + bounds.right) / 2 : null
  let y = typeof bounds.top === 'number' && typeof bounds.bottom === 'number' ? (bounds.top + bounds.bottom) / 2 : null
  if (x === null || y === null) return ''
  return Math.min(2, Math.floor(x / Math.max(1, screen.width) * 3)) + ':' +
    Math.min(2, Math.floor(y / Math.max(1, screen.height) * 3))
}

function coarsePageSignature (perception, screen) {
  perception = perception || {}
  let elements = perception.actionableElements || perception.visibleElements || []
  let parts = elements.slice(0, 20).map(function (element) {
    return [
      String(element.role || element.type || 'unknown').toLowerCase(),
      failureTextBucket(element.keywordClass || element.text),
      failureLayoutBucket(element.bounds, screen)
    ].join(':')
  }).sort()
  return parts.join('|')
}

function normalizeFingerprint (context) {
  context = context || {}
  let perception = context.perception || {}
  let action = context.action || {}
  return {
    taskScope: String(context.taskFamily || context.taskId || ''),
    stageId: String(context.stageId || ''),
    pageType: String(perception.pageType || context.pageType || ''),
    packageName: String(perception.packageName || context.packageName || ''),
    tool: String(action.tool || context.tool || ''),
    errorCode: String(context.errorCode || ''),
    targetRole: String(action.intent || action.arguments &&
      (action.arguments.targetRole || action.arguments.intent) || context.targetRole || ''),
    coarsePageSignature: coarsePageSignature(perception, context.screen)
  }
}

function hashFingerprint (normalized) {
  let text = JSON.stringify(normalized)
  let value = 2166136261
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i)
    value += (value << 1) + (value << 4) + (value << 7) + (value << 8) + (value << 24)
  }
  return 'fp_' + (value >>> 0).toString(16)
}

function createFingerprint (context) {
  let normalized = normalizeFingerprint(context)
  return { id: hashFingerprint(normalized), fields: normalized }
}

// 熔断：成功只清连续次数，累计失败保留到会话实例结束，防止恢复绕过分支上限。
function FailureCircuitBreaker (options) {
  options = options || {}
  this.retryThreshold = options.retryThreshold || 2
  this.branchThreshold = options.branchThreshold || 3
  this.counts = {}
  this.lastFingerprint = ''
  this.consecutive = 0
}

FailureCircuitBreaker.prototype.recordFailure = function (fingerprint, options) {
  let id = fingerprintId(fingerprint)
  options = options || {}
  if (!id) return { action: 'allow', count: 0, consecutive: 0 }
  this.counts[id] = Number(this.counts[id] || 0) + 1
  if (this.lastFingerprint === id) this.consecutive += 1
  else {
    this.lastFingerprint = id
    this.consecutive = 1
  }
  if (options.safety === true) {
    return { action: 'terminate_branch', reason: 'SAFETY_FAILURE', count: this.counts[id], consecutive: this.consecutive }
  }
  if (this.counts[id] >= this.branchThreshold) {
    return { action: 'terminate_branch', reason: 'ACCUMULATED_FAILURE', count: this.counts[id], consecutive: this.consecutive }
  }
  if (this.consecutive >= this.retryThreshold) {
    return { action: 'change_action', reason: 'IDENTICAL_RETRY_BLOCKED', count: this.counts[id], consecutive: this.consecutive }
  }
  return { action: 'allow', count: this.counts[id], consecutive: this.consecutive }
}

FailureCircuitBreaker.prototype.check = function (fingerprint) {
  let id = fingerprintId(fingerprint)
  let count = Number(this.counts[id] || 0)
  if (count >= this.branchThreshold) return { allowed: false, terminate: true, reason: 'ACCUMULATED_FAILURE', count: count }
  if (this.lastFingerprint === id && this.consecutive >= this.retryThreshold) {
    return { allowed: false, terminate: false, reason: 'IDENTICAL_RETRY_BLOCKED', count: count }
  }
  return { allowed: true, terminate: false, count: count }
}

FailureCircuitBreaker.prototype.recordSuccess = function () {
  this.lastFingerprint = ''
  this.consecutive = 0
}

// 恢复仅生成建议动作，不执行工具；重开建议仍须经调用方 Guard 授权。
function getProfileMaxRecoveryAttempts (profile) {
  profile = profile || {}
  if (profile.guardrails && typeof profile.guardrails.maxRecoveryAttempts === 'number') {
    return profile.guardrails.maxRecoveryAttempts
  }
  return null
}

function RecoveryPolicy (options) {
  options = options || {}
  // 构造时显式上限是该实例的默认值；Profile 的临时覆盖不能成为下一会话默认值。
  this.defaultMaxRecoveryAttempts = typeof options.maxRecoveryAttempts === 'number' ? options.maxRecoveryAttempts : 3
  this.reset(options.profile)
  if (typeof options.maxRecoveryAttempts === 'number') this.maxRecoveryAttempts = options.maxRecoveryAttempts
}

RecoveryPolicy.fromProfile = function (profile, options) {
  options = options || {}
  options.profile = profile || {}
  return new RecoveryPolicy(options)
}

// 每次完整应用 Profile；缺省上限与重开入口都恢复，避免顺序会话继承上一任务的策略。
RecoveryPolicy.prototype.reset = function (profile) {
  let profileMax = getProfileMaxRecoveryAttempts(profile)
  this.maxRecoveryAttempts = profileMax !== null ? profileMax : this.defaultMaxRecoveryAttempts
  this.reopenTaskList = getReopenTaskList(profile)
}

RecoveryPolicy.prototype.configureFromProfile = function (profile) {
  this.reset(profile)
}

RecoveryPolicy.prototype.isExceeded = function (state) {
  state = state || {}
  let maxRecoveryAttempts = typeof state.maxRecoveryAttempts === 'number' ? state.maxRecoveryAttempts : this.maxRecoveryAttempts
  return Number(state.recoveryAttempts || 0) > maxRecoveryAttempts
}

function createReopenTaskListArguments (reopen) {
  reopen = reopen || {}
  if (reopen.arguments && typeof reopen.arguments === 'object' && !Array.isArray(reopen.arguments)) {
    let copiedArguments = {}
    Object.keys(reopen.arguments).forEach(function (key) {
      copiedArguments[key] = reopen.arguments[key]
    })
    return copiedArguments
  }
  let legacyArguments = {}
  ;['rewardRegex', 'waitAfterOpen', 'retry', 'retryInterval', 'homeBeforeOpen', 'homeWait'].forEach(function (fieldName) {
    if (typeof reopen[fieldName] !== 'undefined') legacyArguments[fieldName] = reopen[fieldName]
  })
  return legacyArguments
}

RecoveryPolicy.prototype.createReopenTaskListRecovery = function (reason, type) {
  let reopen = this.reopenTaskList || {}
  if (!reopen.tool) return null
  return {
    success: true,
    recoveryIntent: { type: type || 'reopen_task_list', reason: reason || '重新打开任务界面' },
    resetRecoveryAttempts: true,
    resetVerifyAttempts: true,
    nextStage: 'confirm_list',
    action: { tool: reopen.tool, arguments: createReopenTaskListArguments(reopen) }
  }
}

// 共用超限后的重开/失败分支；各入口仍保留自己的错误文本、意图和正常动作。
function exceededRecovery (policy, state, reason, type, error) {
  if (!policy.isExceeded(state)) return null
  return policy.createReopenTaskListRecovery(reason, type) || { success: false, error: error }
}

function recoverySuggestion (type, reason, action) {
  return { success: true, recoveryIntent: { type: type, reason: reason }, action: action }
}

RecoveryPolicy.prototype.onParseError = function (state, parsed) {
  let error = parsed && parsed.error || ''
  let exceeded = exceededRecovery(this, state,
    '解析失败恢复次数超限：' + error, 'reopen_task_list_after_parse_error', '恢复次数超限：' + error)
  return exceeded || recoverySuggestion('retry_decision', parsed && parsed.error || '解析失败', null)
}

RecoveryPolicy.prototype.onLowConfidence = function (state, perception) {
  let exceeded = exceededRecovery(this, state,
    '低置信度恢复次数超限', 'reopen_task_list_after_low_confidence', '低置信度恢复次数超限')
  return exceeded || recoverySuggestion('refresh_perception', 'VLM 置信度过低：' + (perception && perception.confidence), {
    tool: 'vision.recognize', arguments: { prompt: '重新识别当前页面状态' }
  })
}

RecoveryPolicy.prototype.onPageRisk = function (perception, state) {
  perception = perception || {}
  // 页面风险超限但没有重开入口时，仍保留原有返回/再观察策略，不套用失败终止分支。
  if (this.isExceeded(state)) {
    let exceededReopen = this.createReopenTaskListRecovery('页面风险恢复次数超限', 'reopen_task_list_after_page_risk')
    if (exceededReopen) return exceededReopen
  }
  if (perception.pageType === 'popup') {
    return recoverySuggestion('close_popup', '弹窗遮挡', { tool: 'action.back', arguments: { reason: '关闭弹窗' } })
  }
  if (perception.pageType === 'third_party') {
    let thirdPartyReopen = this.createReopenTaskListRecovery('第三方页重新打开任务入口', 'reopen_task_list')
    if (thirdPartyReopen) return thirdPartyReopen
    return recoverySuggestion('back_to_list', '第三方页', {
      tool: 'action.back_until', arguments: { textAny: ['任务', '领取', '去完成'], maxBack: 5 }
    })
  }
  if (perception.certainty === 'risk' || perception.riskLevel === 'danger') {
    return recoverySuggestion('local_risk', '本地感知风险页面', { tool: 'action.back', arguments: { reason: '本地风险页面返回' } })
  }
  return recoverySuggestion('observe_again', '未知页面', null)
}

function resolveScrollScreen (state) {
  let screen = state && state.screen || null
  if (screen && Number(screen.width) > 0 && Number(screen.height) > 0) {
    return { width: Number(screen.width), height: Number(screen.height) }
  }
  try {
    if (typeof device !== 'undefined' && Number(device.width) > 0 && Number(device.height) > 0) {
      return { width: Number(device.width), height: Number(device.height) }
    }
  } catch (e) {}
  return { width: 1080, height: 2400 }
}

RecoveryPolicy.prototype.onNoTask = function (state) {
  if (isNoTaskComplete(null, state)) {
    return { success: true, finish: { success: true, message: '连续无可执行任务，结束' } }
  }
  let screen = resolveScrollScreen(state)
  let x = Math.round(screen.width * 0.5)
  let startY = Math.round(screen.height * 0.8)
  let endY = Math.round(screen.height * 0.45)
  return recoverySuggestion('scroll_or_observe', '暂未发现任务', {
    tool: 'action.swipe', arguments: { start: [x, startY], end: [x, endY], duration: 500 }
  })
}

RecoveryPolicy.prototype.onGuardRejected = function (state, guardResult) {
  let reason = guardResult && guardResult.reason || ''
  let exceeded = exceededRecovery(this, state,
    'Guard 拒绝次数超限，重新打开任务列表：' + reason,
    'reopen_task_list_after_guard_rejected', 'Guard 拒绝后恢复次数超限：' + reason)
  return exceeded || recoverySuggestion('guard_rejected', reason, null)
}

RecoveryPolicy.prototype.onToolFailure = function (state, toolResult) {
  let error = toolResult && toolResult.error || ''
  let exceeded = exceededRecovery(this, state,
    '工具失败恢复次数超限：' + error, 'reopen_task_list_after_tool_failure', '工具失败恢复次数超限：' + error)
  return exceeded || recoverySuggestion('tool_failed', error, null)
}
