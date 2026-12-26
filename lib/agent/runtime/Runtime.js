// 运行编排：每次 run 独占实例，创建全新的会话策略；观察、授权与效果证明保持独立。
// 配置由入口显式注入，核心模块不读取全局配置或在加载期注册设备工具。

function getObservationPerception (observation) {
  return observation && (observation.perception || observation.localPerception || observation.vlmPerception) || null
}

function isVlmPerception (perception) {
  return perception && (perception.source === 'vlm' || perception.source === 'vlm_fallback')
}

function isRiskPerception (perception) {
  return perception && (perception.pageType === 'popup' || perception.pageType === 'third_party' || perception.certainty === 'risk' || perception.riskLevel === 'danger')
}

function hasReopenTaskList (profile) {
  profile = profile || {}
  return !!(profile.recovery && profile.recovery.reopenTaskList && profile.recovery.reopenTaskList.tool)
}

function isReopenTaskListAction (profile, action) {
  let reopen = profile && profile.recovery && profile.recovery.reopenTaskList || {}
  return !!(action && reopen.tool && action.tool === reopen.tool)
}

function getHybridRuntimeLogger () {
  try {
    if (typeof runtime === 'undefined' || typeof importClass === 'undefined') return {}
    let scope = typeof global !== 'undefined' ? global : {}
    let singletonRequire = require('../../SingletonRequirer.js')(runtime, scope)
    return singletonRequire('LogUtils') || {}
  } catch (e) {
    return {}
  }
}

function logHybridRuntime (logger, method, content) {
  try {
    if (logger && typeof logger[method] === 'function') logger[method](content)
  } catch (e) {}
}

function summarizeActionForLog (action) {
  if (!action) return 'none'
  return (action.tool || '') + ' argumentKeys=' + Object.keys(action.arguments || {}).sort().join(',')
}

function getHybridErrorCode (value, fallback) {
  if (value && typeof value.errorCode === 'string' && value.errorCode) return value.errorCode
  if (value && value.guardResult) return 'GUARD_REJECTED'
  return fallback || 'AGENT_ERROR'
}

function getHybridTraceErrorCode (value, fallback) {
  let code = getHybridErrorCode(value, fallback)
  return /^[A-Z0-9_]+$/.test(code) ? code : fallback || 'AGENT_ERROR'
}

function isHybridSafetyGuardFailure (guardResult) {
  let risk = guardResult && guardResult.risk || ''
  return ['tool_not_authorized', 'risky_page_action_denied', 'forbidden_action'].indexOf(risk) >= 0
}

function summarizePerceptionForLog (perception) {
  perception = perception || {}
  let parts = []
  parts.push('source=' + (perception.source || ''))
  parts.push('pageType=' + (perception.pageType || 'unknown'))
  if (perception.certainty) parts.push('certainty=' + perception.certainty)
  if (perception.riskLevel) parts.push('risk=' + perception.riskLevel)
  if (isVlmPerception(perception)) parts.push('confidence=' + Number(perception.confidence || 0))
  if (perception.status) parts.push('status=' + perception.status)
  return parts.join(' ')
}

let RuntimePolicy = require('./RuntimePolicy.js')
let AgentMemory = RuntimePolicy.Memory
let Brain = require('../model/BrainClient.js')
let Settings = require('../Settings.js')
let Profiles = require('../profiles/AgentProfiles.js')
let HybridActionGuard = require('./ActionGuard.js')
let HybridRecoveryPolicy = RuntimePolicy.RecoveryPolicy
let HybridObservationBuilder = require('../perception/Observation.js').ObservationBuilder
let HybridCompletionEvaluator = RuntimePolicy.CompletionEvaluator
let HybridStageManager = RuntimePolicy.StageManager
let AgentEffectEvaluator = RuntimePolicy.EffectEvaluator
let AgentFailureFingerprint = RuntimePolicy.fingerprint
let AgentFailureCircuitBreaker = RuntimePolicy.FailureCircuitBreaker

function HybridAgentRuntime (options) {
  options = options || {}
  this.settings = options.settings
  this.profile = options.profile
  this.chatClient = options.chatClient
  this.toolRegistry = options.toolRegistry
  this.running = false
  this.recoveryPolicyFactory = options.recoveryPolicyFactory || function (profile) {
    return HybridRecoveryPolicy.fromProfile(profile)
  }
  this.injectedRecoveryPolicy = options.recoveryPolicy
  ;[
    'chatClient', 'toolRegistry', 'promptBuilder', 'outputParser', 'actionGuard',
    'recoveryPolicy', 'recoveryPolicyFactory', 'observationBuilder',
    'completionEvaluator', 'stageManager', 'effectEvaluator',
    'failureFingerprint', 'circuitBreakerFactory'
  ].forEach(function (name) {
    if (options[name] === null) throw new Error('Agent 必要依赖不能为 null: ' + name)
  })
  this.promptBuilder = options.promptBuilder || { build: function (params) {
    return Brain.buildPrompt(params, options)
  } }
  this.outputParser = options.outputParser || { parse: Brain.parseOutput }
  this.actionGuard = options.actionGuard || new HybridActionGuard(options)
  this.recoveryPolicy = options.recoveryPolicy || new HybridRecoveryPolicy(options)
  this.observationBuilder = options.observationBuilder || new HybridObservationBuilder({ toolRegistry: this.toolRegistry })
  this.completionEvaluator = options.completionEvaluator || new HybridCompletionEvaluator()
  this.stageManager = options.stageManager || new HybridStageManager()
  this.effectEvaluator = options.effectEvaluator || new AgentEffectEvaluator()
  this.failureFingerprint = options.failureFingerprint || AgentFailureFingerprint
  this.circuitBreakerFactory = options.circuitBreakerFactory || function () {
    return new AgentFailureCircuitBreaker()
  }
  this.maxRounds = options.maxRounds || 5
}

HybridAgentRuntime.prototype.getAllowedTools = function (profile) {
  let allowedNames = profile.tools || []
  return this.toolRegistry.list().filter(function (tool) {
    return allowedNames.indexOf(tool.name) > -1
  })
}

HybridAgentRuntime.prototype.findStage = function (profile, stageId) {
  return this.stageManager.findStage(profile, stageId) || this.stageManager.findStage(profile, this.stageManager.getInitialStageId(profile)) || { id: 'default', allowedTools: profile.tools || [] }
}

HybridAgentRuntime.prototype.getScreenInfo = function () {
  try {
    if (typeof device !== 'undefined') return { width: device.width || 1080, height: device.height || 2400 }
  } catch (e) {}
  return { width: 1080, height: 2400 }
}

HybridAgentRuntime.prototype.run = function (task) {
  if (this.running) {
    return { success: false, errorCode: 'RUNTIME_ALREADY_RUNNING', message: '同一运行实例不能并发执行' }
  }
  this.running = true
  try {
    task = task || {}
    let settings = Settings.resolve(this.settings)
    if (!settings.enabled) return { success: false, errorCode: 'AGENT_DISABLED', message: 'Agent 未启用' }
    let checked = Profiles.validate(task.profile || this.profile)
    if (!checked.success) {
      return { success: false, errorCode: 'PROFILE_INVALID', message: checked.errors.join('; ') }
    }
    if (checked.normalized.enabled === false) {
      return { success: false, errorCode: 'PROFILE_DISABLED', message: '任务 Profile 未启用' }
    }
    let profile = checked.normalized
    this.recoveryPolicy = this.injectedRecoveryPolicy || this.recoveryPolicyFactory(profile)
    if (this.recoveryPolicy && typeof this.recoveryPolicy.reset === 'function') this.recoveryPolicy.reset(profile)
    else if (this.recoveryPolicy && typeof this.recoveryPolicy.configureFromProfile === 'function') this.recoveryPolicy.configureFromProfile(profile)
    if (this.toolRegistry === undefined) this.toolRegistry = require('../../mcp/ToolRegistry.js')
    this.observationBuilder.toolRegistry = this.toolRegistry
    return this.runSession(Object.assign({}, task, { profile: profile }), settings)
  } catch (error) {
    return { success: false, errorCode: error && error.code || 'RUNTIME_EXCEPTION', message: error && error.message || '运行异常' }
  } finally {
    // 所有拒绝、取消和异常出口都释放实例占用，后续运行重新初始化会话状态。
    this.running = false
  }
}

HybridAgentRuntime.prototype.runSession = function (task, settings) {
  let chatClient = this.chatClient || new Brain.BrainClient({ settings: settings })
  let runtimeLogger = getHybridRuntimeLogger()
  let profile = task.profile
  let controller = task.controller || {}
  let memory = new AgentMemory({ goal: task.goal || profile.goal || '', taskId: task.taskId || profile.taskId || 'default' })
  let circuitBreaker = this.circuitBreakerFactory()
  let state = {
    stageId: this.stageManager.getInitialStageId(profile),
    round: 0,
    recoveryAttempts: 0,
    consecutiveNoTask: 0,
    maxRecoveryAttempts: profile.guardrails && profile.guardrails.maxRecoveryAttempts || this.recoveryPolicy.maxRecoveryAttempts,
    maxConsecutiveNoTask: profile.guardrails && profile.guardrails.maxConsecutiveNoTask || profile.runtimeHints && profile.runtimeHints.maxConsecutiveNoTask || 3,
    lastAction: null,
    lastToolResult: null,
    lastPerception: null,
    recentFailures: [],
    blockedFailureErrorCode: '',
    terminateBranch: false,
    pendingEffect: null,
    pageMayChanged: true
  }
  let self = this

  function finalizeResult (result, status) {
    if (state.pendingEffect) {
      let pendingOutcome = self.effectEvaluator.evaluate(state.pendingEffect, { profile: profile, stageId: state.stageId })
      memory.addOutcome(pendingOutcome)
      state.pendingEffect = null
    }
    if (status) memory.status = status
    result.memory = memory.summary()
    return result
  }

  function failureContext (action, errorCode, observation) {
    return {
      taskId: task.taskId || profile.taskId,
      taskFamily: profile.taskFamily,
      stageId: state.stageId,
      perception: getObservationPerception(observation) || state.lastPerception || {},
      action: action || state.lastAction,
      errorCode: errorCode
    }
  }

  function recordFailureFingerprint (action, errorCode, observation, safety) {
    let fingerprint = self.failureFingerprint.create(failureContext(action, errorCode, observation))
    state.lastFailureFingerprint = fingerprint.id
    let breaker = circuitBreaker.recordFailure(fingerprint, { safety: safety === true })
    if (breaker.action === 'change_action') state.blockedFailureErrorCode = errorCode
    if (breaker.action === 'terminate_branch') state.terminateBranch = true
    return { fingerprint: fingerprint, breaker: breaker }
  }

  function safeNotify (eventName, args) {
    if (typeof controller[eventName] !== 'function') return
    try {
      controller[eventName].apply(controller, args)
    } catch (e) {}
  }

  function cancelledResult () {
    return finalizeResult({ success: false, cancelled: true, message: '用户已取消', state: state }, 'cancelled')
  }

  function checkController () {
    if (typeof controller.isCancelled === 'function' && controller.isCancelled()) return cancelledResult()
    if (typeof controller.waitIfPaused === 'function') controller.waitIfPaused()
    if (typeof controller.isCancelled === 'function' && controller.isCancelled()) return cancelledResult()
    return null
  }

  function finishFromRecovery (round, recovery) {
    let finish = recovery.finish || {}
    let result = finalizeResult({ success: !!finish.success, message: finish.message || recovery.error || '', state: state }, finish.success ? 'success' : 'failed')
    safeNotify('onRoundEnd', [round, result])
    return result
  }

  function invokeRuntimeAction (round, action, stage, observation) {
    let blockedErrorCode = state.blockedFailureErrorCode || 'TOOL_FAILURE'
    let candidateFingerprint = self.failureFingerprint.create(failureContext(action, blockedErrorCode, observation))
    let circuitCheck = circuitBreaker.check(candidateFingerprint)
    if (state.terminateBranch || !circuitCheck.allowed) {
      let terminate = state.terminateBranch || circuitCheck.terminate
      // 熔断拒绝先于 Guard 与工具执行，避免同一失败动作产生额外副作用。
      return { success: false, error: terminate ? '重复失败已终止当前策略分支' : '重复失败禁止原样重试', circuitBreaker: true }
    }
    let guardResult = self.actionGuard.validate(action, { profile: profile,
      stage: stage,
      screen: self.getScreenInfo(),
      memorySummary: memory.summary(),
      guardrails: profile.guardrails || {},
      perception: getObservationPerception(observation) })
    logHybridRuntime(runtimeLogger, guardResult.allowed ? 'debugInfo' : 'warnInfo', ['[Guard] round={} allowed={} tool={} risk={} reason={} code={}',
      round,
      guardResult.allowed,
      action && action.tool || '',
      guardResult.risk || '',
      guardResult.reason || '',
      'lib/agent/runtime/ActionGuard.js#validate'])
    safeNotify('onHybridGuard', [round, guardResult])
    if (!guardResult.allowed) {
      memory.addFailure(guardResult.reason)
      state.recentFailures.push(guardResult.reason)
      recordFailureFingerprint(action, 'GUARD_REJECTED', observation, isHybridSafetyGuardFailure(guardResult))
      return { success: false, error: guardResult.reason, errorCode: 'GUARD_REJECTED', guardResult: guardResult }
    }
    safeNotify('onToolInvoke', [round, action])
    safeNotify('onHybridToolInvoke', [round, action])
    let toolResult = self.toolRegistry.invoke(action.tool, action.arguments || {})
    logHybridRuntime(runtimeLogger, toolResult && toolResult.success ? 'debugInfo' : 'warnInfo', ['[工具] round={} tool={} success={} cost={} errorCode={} code={}',
      round,
      action && action.tool || '',
      toolResult && toolResult.success,
      toolResult && toolResult.cost || 0,
      toolResult && toolResult.success ? '' : getHybridTraceErrorCode(toolResult,
      'TOOL_FAILURE'),
      'lib/agent/runtime/Runtime.js#invokeRuntimeAction'])
    safeNotify('onToolResult', [round, action, toolResult])
    safeNotify('onHybridToolResult', [round, action, toolResult])
    memory.addAction(action, toolResult)
    state.lastAction = action
    state.lastToolResult = toolResult
    state.pageMayChanged = action.tool !== 'vision.recognize' && action.tool !== 'state.observe'
    if (toolResult && toolResult.success) {
      state.pendingEffect = { action: action,
        toolResult: toolResult,
        stage: stage,
        stageId: state.stageId,
        observation: observation,
        contract: self.effectEvaluator.getContract(profile,
        stage,
        action) }
    } else {
      let outcome = self.effectEvaluator.evaluate({ action: action, toolResult: toolResult, stage: stage, stageId: state.stageId, observation: observation }, { profile: profile })
      memory.addOutcome(outcome)
      recordFailureFingerprint(action, outcome.errorCode || 'TOOL_FAILURE', observation, false)
    }
    return toolResult
  }

  function createReopenRecovery (reason, type) {
    if (self.recoveryPolicy && typeof self.recoveryPolicy.createReopenTaskListRecovery === 'function') return self.recoveryPolicy.createReopenTaskListRecovery(reason, type)
    return null
  }

  function applyRecoveryControl (recovery) {
    if (!recovery) return stage
    if (recovery.resetRecoveryAttempts === true) state.recoveryAttempts = 0
    if (recovery.resetVerifyAttempts === true) {
      if (typeof state.returnListVerifyAttempts !== 'undefined') state.returnListVerifyAttempts = 0
      if (typeof state.taskListVerifyAttempts !== 'undefined') state.taskListVerifyAttempts = 0
    }
    if (recovery.nextStage) {
      let oldStage = state.stageId
      state.stageId = recovery.nextStage
      safeNotify('onHybridStageChange', [state.round, oldStage, state.stageId, 'recovery'])
    }
  }

  function applyRecovery (round, recovery, stage, observation) {
    let recoveryIntent = recovery && recovery.recoveryIntent || {}
    logHybridRuntime(runtimeLogger, recovery && recovery.success === false ? 'errorInfo' : 'warnInfo', ['[恢复] round={} type={} action={} reason={} code={}',
      round,
      recoveryIntent.type || '',
      recovery && recovery.action && recovery.action.tool || '',
      recoveryIntent.reason || recovery && recovery.error || '',
      'lib/agent/runtime/RuntimePolicy.js#policy'])
    safeNotify('onHybridRecovery', [round, recovery])
    if ((!recovery || !recovery.success) && hasReopenTaskList(profile)) recovery = createReopenRecovery(recovery && recovery.error || '恢复失败', 'reopen_task_list_after_recovery_failed')
    if (!recovery || !recovery.success) return finalizeResult({ success: false, message: recovery && recovery.error || '恢复失败', state: state }, 'failed')
    if (recovery.finish) return finishFromRecovery(round, recovery)
    applyRecoveryControl(recovery)
    if (!recovery.action) {
      state.pageMayChanged = true
      return null
    }
    safeNotify('onHybridRecoveryAction', [round, recovery.action, recovery])
    let recoveryStage = recovery.nextStage ? self.findStage(profile, state.stageId) : stage
    let actionResult = invokeRuntimeAction(round, recovery.action, recoveryStage, observation)
    if (!actionResult.success && actionResult.guardResult) {
      state.pageMayChanged = true
      return null
    }
    if (!actionResult.success) {
      if (isReopenTaskListAction(profile, recovery.action)) {
        state.pageMayChanged = true
        return null
      }
      if (hasReopenTaskList(profile)) {
        let reopenRecovery = createReopenRecovery(actionResult.error || '恢复动作失败', 'reopen_task_list_after_recovery_action_failed')
        if (reopenRecovery) return applyRecovery(round, reopenRecovery, stage, observation)
      }
      return finalizeResult({ success: false, message: actionResult.error || '恢复动作失败', state: state }, 'failed')
    }
    return null
  }

  function checkNoTask (observation) {
    let perception = getObservationPerception(observation)
    let visibleElements = perception && perception.visibleElements || []
    if (perception && perception.pageType === 'task_list' && visibleElements.length === 0) state.consecutiveNoTask += 1
    else if (perception && perception.pageType && perception.pageType !== 'unknown') state.consecutiveNoTask = 0
  }

  function validateFinishDecision (decision, observation) {
    if (!decision || !decision.finish || !decision.finish.success) return { allowed: true }
    let perception = getObservationPerception(observation) || {}
    let visibleElements = perception.visibleElements || []
    if (perception.pageType === 'all_done') return { allowed: true }
    let latestOutcomes = memory.outcomes || []
    let latestOutcome = latestOutcomes.length > 0 ? latestOutcomes[latestOutcomes.length - 1].outcome : null
    if (latestOutcome && latestOutcome.status === 'verified_success') return { allowed: true }
    if (Number(state.consecutiveNoTask || 0) >= Number(state.maxConsecutiveNoTask || 3)) return { allowed: true }
    if (visibleElements.length > 0) return { allowed: false, reason: '拒绝提前完成：页面仍有可见任务元素' }
    return { allowed: false, reason: '拒绝提前完成：未命中确定性完成条件' }
  }

  function precheckObservation (round, stage, observation) {
    checkNoTask(observation)
    let completionState = Object.assign({}, state, { maxRounds: -1 })
    let completion = self.completionEvaluator.evaluate(profile, completionState, observation)
    if (completion.matched) return { success: true, finish: { success: completion.success, message: completion.message || completion.reason } }
    let perception = getObservationPerception(observation)
    if (!perception) return null
    if (isVlmPerception(perception) && perception.confidence < Number(profile.perception && profile.perception.minConfidence || 0)) {
      state.recoveryAttempts += 1
      return self.recoveryPolicy.onLowConfidence(state, perception)
    }
    if (isRiskPerception(perception)) {
      state.recoveryAttempts += 1
      return self.recoveryPolicy.onPageRisk(perception, state)
    }
    if (!self.stageManager.isExpectedPageType(stage, perception.pageType)) return null
    if (state.consecutiveNoTask > 0) {
      let noTaskRecovery = self.recoveryPolicy.onNoTask(state)
      if (noTaskRecovery && noTaskRecovery.action && stage.allowedTools && stage.allowedTools.indexOf(noTaskRecovery.action.tool) === -1) return null
      return noTaskRecovery
    }
    return null
  }

  let maxRounds = task.maxRounds || profile.maxRounds || profile.runtime && profile.runtime.maxRounds || this.maxRounds
  state.maxRounds = maxRounds
  try {
    for (let i = 0; i < maxRounds; i++) {
    let controlResult = checkController()
    if (controlResult) return controlResult
    let round = i + 1
    state.round = round
    memory.nextRound()
    let stage = this.findStage(profile, state.stageId)
    logHybridRuntime(runtimeLogger, 'infoLog', ['[轮次] round={} stage={} expected={} pageMayChanged={} lastAction={} lastToolSuccess={} recoveryAttempts={} consecutiveNoTask={} code={}',
      round,
      stage.id || '',
      (stage.expectedPageTypes || []).join(','),
      !!state.pageMayChanged,
      summarizeActionForLog(state.lastAction),
      state.lastToolResult && state.lastToolResult.success,
      state.recoveryAttempts,
      state.consecutiveNoTask,
      'lib/agent/runtime/Runtime.js#run'])
    safeNotify('onRoundStart', [round])
    safeNotify('onHybridRoundStart', [round, state])

    let observation = this.observationBuilder.observe(Object.assign({}, task, { profile: profile }), state)
    state.pageMayChanged = false
    memory.addObservation(observation)
    let perceptionForLog = getObservationPerception(observation)
    state.lastPerception = perceptionForLog || state.lastPerception
    if (state.pendingEffect) {
      let completionForEffect = this.completionEvaluator.evaluate(profile, Object.assign({}, state, { maxRounds: -1 }), observation)
      let effectOutcome = this.effectEvaluator.evaluate(state.pendingEffect, { profile: profile, stageId: state.stageId, observation: observation, completionMatched: !!completionForEffect.matched })
      memory.addOutcome(effectOutcome)
      if (effectOutcome.status === 'verified_failure') recordFailureFingerprint(state.pendingEffect.action, effectOutcome.errorCode, observation, false)
      else if (effectOutcome.status === 'verified_success') {
        circuitBreaker.recordSuccess()
        state.blockedFailureErrorCode = ''
      }
      state.pendingEffect = null
    }
    logHybridRuntime(runtimeLogger, 'debugInfo', ['[本地感知] round={} {} fallback={} warnings={} code={}',
      round,
      summarizePerceptionForLog(perceptionForLog),
      observation.fallbackReason || '',
      perceptionForLog && perceptionForLog.warnings ? perceptionForLog.warnings.join(',') : '',
      'lib/agent/perception/Observation.js#observe'])
    safeNotify('onObservation', [round, observation.stateObserve || observation])
    safeNotify('onHybridObservation', [round, observation])
    if (getObservationPerception(observation)) safeNotify('onHybridPerception', [round, getObservationPerception(observation), observation])
    let precheckRecovery = precheckObservation(round, stage, observation)
    if (precheckRecovery) {
      let precheckResult = applyRecovery(round, precheckRecovery, stage, observation)
      if (precheckResult) return precheckResult
      safeNotify('onRoundEnd', [round, state.lastToolResult || precheckRecovery])
      continue
    }

    let messages = this.promptBuilder.build({
      goal: task.goal || profile.goal,
      profile: profile,
      stage: stage,
      tools: this.getAllowedTools(profile),
      observation: observation,
      memorySummary: memory.summary()
    })
    let chatOptions = Object.assign({}, task.chatOptions || {})
    chatOptions.enabled = settings.enabled && settings.brain.enabled && chatOptions.enabled !== false
    let response = chatClient.chat(messages, chatOptions)
    let responseContent = typeof response === 'string' ? response : response && response.content
    if (typeof responseContent !== 'string') responseContent = ''
    logHybridRuntime(runtimeLogger, 'debugInfo', [
      '[LLM] round={} enabled={} messages={} responseLength={} code={}',
      round,
      !!chatOptions.enabled,
      messages.length,
      responseContent.length,
      'lib/agent/model/BrainClient.js#chat'
    ])
    safeNotify('onLlmResponse', [round, responseContent])
    let decision = this.outputParser.parse(responseContent)
    logHybridRuntime(runtimeLogger, decision.type === 'invalid' ? 'warnInfo' : 'infoLog', ['[决策] round={} type={} tool={} nextStage={} error={} code={}',
      round,
      decision.type || '',
      decision.action && decision.action.tool || '',
      decision.stageUpdate && decision.stageUpdate.nextStage || '',
      decision.error || '',
      'lib/agent/model/BrainClient.js#parseOutput'])
    safeNotify('onParsedResponse', [round, decision])
    safeNotify('onHybridDecision', [round, decision])

    if (decision.type === 'invalid') {
      memory.addFailure(decision.error)
      state.recentFailures.push(decision.error)
      state.recoveryAttempts += 1
      safeNotify('onParseError', [round, decision])
      let parseRecovery = this.recoveryPolicy.onParseError(state, decision)
      let parseRecoveryResult = applyRecovery(round, parseRecovery, stage, observation)
      if (parseRecoveryResult) return parseRecoveryResult
      continue
    }

    if (decision.type === 'finish') {
      let finishValidation = validateFinishDecision(decision, observation)
      if (!finishValidation.allowed) {
        memory.addFailure(finishValidation.reason)
        state.recentFailures.push(finishValidation.reason)
        state.recoveryAttempts += 1
        if (hasReopenTaskList(profile)) {
          let finishRecovery = createReopenRecovery(finishValidation.reason, 'reopen_task_list_after_finish_rejected')
          let finishRecoveryResult = applyRecovery(round, finishRecovery, stage, observation)
          if (finishRecoveryResult) return finishRecoveryResult
          safeNotify('onRoundEnd', [round, state.lastToolResult || finishRecovery])
          continue
        }
        memory.status = 'failed'
        let rejectedFinishResult = { success: false, message: finishValidation.reason, state: state, memory: memory.summary() }
        safeNotify('onRoundEnd', [round, rejectedFinishResult])
        return finalizeResult(rejectedFinishResult, 'failed')
      }
      memory.status = decision.finish.success ? 'success' : 'failed'
      let decisionFinishResult = { success: !!decision.finish.success, message: decision.finish.message || '', state: state, memory: memory.summary() }
      safeNotify('onRoundEnd', [round, decisionFinishResult])
      return finalizeResult(decisionFinishResult, decision.finish.success ? 'success' : 'failed')
    }

    controlResult = checkController()
    if (controlResult) return controlResult
    let toolResult = invokeRuntimeAction(round, decision.action, stage, observation)
    if (!toolResult.success && toolResult.guardResult) {
      state.recoveryAttempts += 1
      let guardRecovery = this.recoveryPolicy.onGuardRejected(state, toolResult.guardResult)
      let guardRecoveryResult = applyRecovery(round, guardRecovery, stage, observation)
      if (guardRecoveryResult) return guardRecoveryResult
      continue
    }
    if (toolResult.success && decision.stageUpdate && decision.stageUpdate.nextStage) {
      let oldStage = state.stageId
      let stageValidation = this.stageManager.validateNextStage(profile, stage, decision.stageUpdate.nextStage)
      if (stageValidation.valid) {
        state.stageId = decision.stageUpdate.nextStage
        logHybridRuntime(runtimeLogger, 'logInfo', [
          '[阶段] round={} from={} to={} reason={} code={}',
          round,
          oldStage,
          state.stageId,
          decision.stageUpdate.reason || '',
          'lib/agent/runtime/Runtime.js#run'
        ])
        safeNotify('onHybridStageChange', [round, oldStage, state.stageId, decision.stageUpdate.reason || ''])
      } else {
        memory.addFailure(stageValidation.reason)
        state.recentFailures.push(stageValidation.reason)
      }
    }
    if (!toolResult.success) {
      memory.addFailure(toolResult.error)
      state.recentFailures.push(toolResult.error)
      state.recoveryAttempts += 1
      let toolRecovery = self.recoveryPolicy.onToolFailure(state, toolResult)
      let toolRecoveryResult = applyRecovery(round, toolRecovery, stage, observation)
      if (toolRecoveryResult) return toolRecoveryResult
    }
      safeNotify('onRoundEnd', [round, toolResult])
    }
  } catch (error) {
    memory.addFailure(error && error.message || '运行异常')
    return finalizeResult({ success: false, message: error && error.message || '运行异常', errorCode: 'RUNTIME_EXCEPTION', state: state }, 'failed')
  }

  return finalizeResult({ success: false, message: '超过最大执行轮数', state: state }, 'failed')
}

module.exports = HybridAgentRuntime
