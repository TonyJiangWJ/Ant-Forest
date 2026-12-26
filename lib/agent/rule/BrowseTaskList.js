// 浏览任务规则入口：Registry 提供隔离的 Profile，Runner 经观察、授权、恢复后执行动作。
let LocalPagePerceptionBuilder = require('../perception/LocalPerception.js')
let HybridObservationBuilder = require('../perception/Observation.js').ObservationBuilder
let HybridActionGuard = require('../runtime/ActionGuard.js')
let RuntimePolicy = require('../runtime/RuntimePolicy.js')
let HybridRecoveryPolicy = RuntimePolicy.RecoveryPolicy
let HybridStageManager = RuntimePolicy.StageManager
let HybridCompletionEvaluator = RuntimePolicy.CompletionEvaluator
let AgentProfiles = require('../profiles/AgentProfiles.js')

function BrowseTaskListRuleRunner (options) {
  options = options || {}
  this.profile = options.profile || {}
  if (options.toolRegistry === null) throw new Error('规则执行器 toolRegistry 不能为 null')
  this.toolRegistry = options.toolRegistry === undefined ? require('../../mcp/ToolRegistry.js') : options.toolRegistry
  this.localPerceptionBuilder = options.localPerceptionBuilder || new LocalPagePerceptionBuilder()
  this.observationBuilder = options.observationBuilder || new HybridObservationBuilder({
    toolRegistry: this.toolRegistry,
    localPerceptionBuilder: this.localPerceptionBuilder
  })
  this.actionGuard = options.actionGuard || new HybridActionGuard(options.guardOptions || {})
  this.recoveryPolicy = options.recoveryPolicy || HybridRecoveryPolicy.fromProfile(this.profile)
  this.stageManager = options.stageManager || new HybridStageManager()
  this.completionEvaluator = options.completionEvaluator || new HybridCompletionEvaluator()
  this.controller = options.controller || null
}

function safeArray (value) {
  return Array.isArray(value) ? value : []
}

function getRuntimeHint (profile, name, defaultValue) {
  profile = profile || {}
  return profile.runtimeHints && typeof profile.runtimeHints[name] !== 'undefined' ? profile.runtimeHints[name] : defaultValue
}

function getMaxRounds (profile) {
  profile = profile || {}
  return Number(
    profile.runtimeHints && profile.runtimeHints.maxBrowseTaskRounds ||
    profile.maxRounds ||
    profile.guardrails && profile.guardrails.maxRounds ||
    profile.runtime && profile.runtime.maxRounds || 160
  )
}

function getTaskListAnchorKeywords (profile) {
  let localRules = profile && profile.perception && profile.perception.localRules || {}
  let anchorKeywords = safeArray(localRules.taskListAnchorKeywords)
  return anchorKeywords.length > 0 ? anchorKeywords : ['我的活力值']
}

function getMaxConsecutiveNoTask (profile) {
  profile = profile || {}
  return Number(profile.guardrails && profile.guardrails.maxConsecutiveNoTask || profile.runtimeHints && profile.runtimeHints.maxConsecutiveNoTask || 3)
}

function getCenter (element) {
  if (!element) return null
  if (Array.isArray(element.center) && element.center.length >= 2) return [Number(element.center[0]), Number(element.center[1])]
  let bounds = element.bounds || {}
  if (typeof bounds.centerX === 'number' && typeof bounds.centerY === 'number') return [bounds.centerX, bounds.centerY]
  if (typeof bounds.left === 'number' && typeof bounds.top === 'number' &&
    typeof bounds.right === 'number' && typeof bounds.bottom === 'number') return [
    Math.floor((bounds.left + bounds.right) / 2),
    Math.floor((bounds.top + bounds.bottom) / 2)
  ]
  return null
}

function textOf (element) {
  if (!element) return ''
  return String(element.text || element.label || element.content || element.desc || '')
}

function compactText (value, maxLength) {
  if (value === null || typeof value === 'undefined') return ''
  let text = String(value).replace(/\s+/g, ' ').trim()
  maxLength = maxLength || 80
  return text.length <= maxLength ? text : text.substring(0, maxLength - 3) + '...'
}

function compactBounds (bounds) {
  if (!bounds) return null
  let result = {}
  ;['left', 'top', 'right', 'bottom', 'centerX', 'centerY'].forEach(function (key) {
    if (typeof bounds[key] === 'number') result[key] = bounds[key]
  })
  return Object.keys(result).length > 0 ? result : null
}

function compactElement (element) {
  if (!element) return null
  return {
    type: compactText(element.type, 40),
    text: compactText(textOf(element), 80),
    source: compactText(element.source, 40),
    actionability: compactText(element.actionability, 40),
    riskLevel: compactText(element.riskLevel, 40),
    taskTitle: compactText(element.taskTitle, 80),
    taskKey: compactText(element.taskKey, 80),
    weakTaskKey: compactText(element.weakTaskKey, 80),
    taskTitleSource: compactText(element.taskTitleSource, 40),
    ignored: element.ignored === true,
    ignoreReason: compactText(element.ignoreReason, 60),
    blacklistKeyword: compactText(element.blacklistKeyword, 40),
    bounds: compactBounds(element.bounds),
    center: getCenter(element)
  }
}

function compactPerceptionSummary (perception) {
  perception = perception || {}
  return {
    source: compactText(perception.source, 40),
    pageType: compactText(perception.pageType, 40),
    certainty: compactText(perception.certainty, 40),
    riskLevel: compactText(perception.riskLevel, 40),
    status: compactText(perception.status, 60),
    actionableCount: safeArray(perception.actionableElements).length,
    visibleCount: safeArray(perception.visibleElements).length
  }
}

function containsKeyword (text, keywords) {
  text = String(text || '')
  keywords = safeArray(keywords)
  for (let i = 0; i < keywords.length; i++) {
    if (keywords[i] && text.indexOf(String(keywords[i])) >= 0) return true
  }
  return false
}

function perceptionHasTaskListAnchor (profile, perception) {
  perception = perception || {}
  let decisionReason = perception.decisionReason || {}
  let hits = decisionReason.hits || {}
  if (hits.taskListAnchorHit === true) return true
  let matchedKeywords = decisionReason.matchedKeywords || perception.matchedKeywords || {}
  if (containsKeyword(safeArray(matchedKeywords.taskListAnchorKeywords).join(' '), ['我的活力值'])) return true
  let anchors = getTaskListAnchorKeywords(profile)
  let elements = collectElements(perception)
  for (let runnerAnchorIndex = 0; runnerAnchorIndex < elements.length; runnerAnchorIndex++) {
    if (containsKeyword(textOf(elements[runnerAnchorIndex]), anchors)) return true
  }
  return containsKeyword(String(perception.rawText || ''), anchors)
}

function isVerifiedTaskListPerception (profile, perception) {
  perception = perception || {}
  if (perception.riskLevel === 'danger' || perception.certainty === 'risk') return false
  if (perception.pageType !== 'task_list' && perception.pageType !== 'reward_ready') return false
  return perceptionHasTaskListAnchor(profile, perception)
}

function getRules (profile) {
  let localRules = profile && profile.perception && profile.perception.localRules || {}
  return {
    rewardKeywords: safeArray(localRules.rewardKeywords),
    taskEntryKeywords: safeArray(localRules.taskEntryKeywords)
  }
}

function isSafeDirectElement (element) {
  return element && element.ignored !== true && element.riskLevel !== 'danger' && element.actionability !== 'unsafe' && getCenter(element)
}

function collectElements (perception) {
  perception = perception || {}
  return safeArray(perception.actionableElements).concat(safeArray(perception.visibleElements))
}

function findElementByTypeOrKeyword (profile, perception, typeName, keywords) {
  let elements = collectElements(perception)
  for (let i = 0; i < elements.length; i++) {
    let element = elements[i]
    if (!isSafeDirectElement(element)) continue
    if (element.type === typeName || containsKeyword(textOf(element), keywords)) return element
  }
  return null
}

function isTaskEntryElement (element, rules) {
  return element && (element.type === 'task_entry' || containsKeyword(textOf(element), rules.taskEntryKeywords))
}

function getTaskTitle (element) {
  if (!element) return ''
  return String(element.taskTitle || '').replace(/\s+/g, ' ').trim()
}

function getTaskKey (element) {
  if (!element) return ''
  return String(element.taskKey || element.taskTitle || element.weakTaskKey || '').replace(/\s+/g, ' ').trim()
}

function getFallbackCoordTaskKey (element) {
  let center = getCenter(element)
  if (!center) return ''
  let bucketX = Math.round(center[0] / 40) * 40
  let bucketY = Math.round(center[1] / 40) * 40
  return '__coord:' + textOf(element) + '@' + bucketX + ',' + bucketY
}

function getTaskProgress (element) {
  let progress = element && element.taskProgress || null
  if (progress && typeof progress.current === 'number' && typeof progress.total === 'number' && progress.total > 1) {
    return { current: progress.current, total: progress.total }
  }
  let text = String(element && (element.taskTitle || element.text) || '')
  let match = text.match(/[（(]\s*(\d+)\s*\/\s*(\d+)\s*[)）]/)
  if (!match) return null
  let current = parseInt(match[1], 10)
  let total = parseInt(match[2], 10)
  if (!isFinite(current) || !isFinite(total) || total <= 1 || current < 0 || current > total) return null
  return { current: current, total: total }
}

function isTaskAttemptExhausted (state, element, runnerTaskKey) {
  if (!runnerTaskKey) return false
  if (state.sessionBlacklistedTaskKeys && state.sessionBlacklistedTaskKeys[runnerTaskKey]) return true
  if (!state.attemptedTaskKeys[runnerTaskKey]) return false
  let progress = getTaskProgress(element)
  if (!progress) return true
  if (progress.current >= progress.total) return true
  let tracker = state.taskProgressTracker && state.taskProgressTracker[runnerTaskKey] || null
  if (!tracker) return false
  let maxAttempts = progress.total + 2
  if (tracker.attempts >= maxAttempts) return true
  if (tracker.lastCurrent === progress.current && tracker.stalledCount >= 2) return true
  return false
}

function blacklistCurrentSessionTask (state, reason) {
  let active = state && state.activeTaskEntry || null
  if (!active || !active.key) return ''
  state.sessionBlacklistedTaskKeys = state.sessionBlacklistedTaskKeys || {}
  state.sessionBlacklistedTaskKeys[active.key] = reason || 'app_install_required'
  state.attemptedTaskKeys[active.key] = true
  let title = String(active.title || active.key)
  state.sessionBlacklistedTaskTitles = state.sessionBlacklistedTaskTitles || []
  if (state.sessionBlacklistedTaskTitles.indexOf(title) < 0) state.sessionBlacklistedTaskTitles.push(title)
  if (state.attemptedTaskTitles.indexOf(title) < 0) state.attemptedTaskTitles.push(title)
  return title
}

function rememberTaskAttempt (state, element, includeCoordFallback) {
  let runnerTaskKey = getTaskKey(element) || (includeCoordFallback ? getFallbackCoordTaskKey(element) : '')
  if (!runnerTaskKey) return
  state.attemptedTaskKeys[runnerTaskKey] = true
  let runnerTaskTitle = String(element.taskTitle || runnerTaskKey)
  if (state.attemptedTaskTitles.indexOf(runnerTaskTitle) < 0) state.attemptedTaskTitles.push(runnerTaskTitle)
  let progress = getTaskProgress(element)
  if (progress) {
    state.taskProgressTracker = state.taskProgressTracker || {}
    let tracker = state.taskProgressTracker[runnerTaskKey]
    if (!tracker) {
      state.taskProgressTracker[runnerTaskKey] = { attempts: 1, lastCurrent: progress.current, total: progress.total, stalledCount: 0 }
    } else {
      tracker.attempts += 1
      if (progress.current > tracker.lastCurrent) {
        tracker.lastCurrent = progress.current
        tracker.stalledCount = 0
      } else {
        tracker.stalledCount += 1
      }
      tracker.total = progress.total
    }
  }
}

function findNextUnattemptedTaskEntry (profile, perception, state) {
  let rules = getRules(profile)
  let elements = collectElements(perception)
  for (let runnerTaskIndex = 0; runnerTaskIndex < elements.length; runnerTaskIndex++) {
    let element = elements[runnerTaskIndex]
    if (!isSafeDirectElement(element)) continue
    if (!isTaskEntryElement(element, rules)) continue
    let runnerTaskKey = getTaskKey(element) || getFallbackCoordTaskKey(element)
    if (isTaskAttemptExhausted(state, element, runnerTaskKey)) continue
    return element
  }
  return null
}

function hasOnlyAttemptedTaskEntries (profile, perception, state) {
  let rules = getRules(profile)
  let hasTaskEntry = false
  let elements = collectElements(perception)
  for (let runnerTaskIndex = 0; runnerTaskIndex < elements.length; runnerTaskIndex++) {
    let element = elements[runnerTaskIndex]
    if (!isSafeDirectElement(element)) continue
    if (!isTaskEntryElement(element, rules)) continue
    hasTaskEntry = true
    let runnerTaskKey = getTaskKey(element) || getFallbackCoordTaskKey(element)
    if (!isTaskAttemptExhausted(state, element, runnerTaskKey)) return false
  }
  return hasTaskEntry
}

function createTapAction (element, reason) {
  let center = getCenter(element)
  let runnerTaskTitle = getTaskTitle(element)
  let runnerTapReason = reason || textOf(element)
  if (runnerTaskTitle && runnerTapReason.indexOf(runnerTaskTitle) < 0) runnerTapReason += '：' + runnerTaskTitle
  return {
    tool: 'action.tap',
    arguments: {
      x: center[0],
      y: center[1],
      randomOffset: 3,
      reason: runnerTapReason,
      taskTitle: runnerTaskTitle,
      taskKey: getTaskKey(element),
      __element: compactElement(element)
    }
  }
}

function createRewardAction (profile, reward) {
  let rewardAction = profile && profile.rewardAction || {}
  if (!rewardAction.tool) return createTapAction(reward, '领取奖励')
  let args = {}
  let configuredArgs = rewardAction.arguments || {}
  Object.keys(configuredArgs).forEach(function (key) {
    args[key] = configuredArgs[key]
  })
  args.__rewardElement = compactElement(reward)
  args.taskTitle = getTaskTitle(reward)
  args.taskKey = getTaskKey(reward)
  return {
    tool: rewardAction.tool,
    arguments: args
  }
}

function collectTextParts (value, output) {
  if (value === null || typeof value === 'undefined') return
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    output.push(String(value))
    return
  }
  if (Array.isArray(value)) {
    value.forEach(function (item) {
      collectTextParts(item, output)
    })
    return
  }
  if (typeof value === 'object') {
    Object.keys(value).forEach(function (key) {
      collectTextParts(value[key], output)
    })
  }
}

function getPerceptionSearchText (perception) {
  let parts = []
  perception = perception || {}
  parts.push(perception.rawText || '')
  safeArray(perception.visibleElements).concat(safeArray(perception.actionableElements)).forEach(function (element) {
    parts.push(textOf(element))
  })
  collectTextParts(perception.decisionReason && perception.decisionReason.matchedKeywords || perception.matchedKeywords || {}, parts)
  return parts.join(' ')
}

function matchContentActionRule (rule, perception) {
  rule = rule || {}
  let match = rule.match || {}
  let pageTypes = safeArray(match.pageTypes)
  let textAny = safeArray(match.textAny)
  if (pageTypes.length === 0 && textAny.length === 0) return false
  if (pageTypes.length > 0 && pageTypes.indexOf(perception && perception.pageType) < 0) return false
  if (textAny.length > 0 && !containsKeyword(getPerceptionSearchText(perception), textAny)) return false
  return true
}

function createContentPageAction (profile, perception) {
  let contentActions = safeArray(profile && profile.contentActions)
  for (let i = 0; i < contentActions.length; i++) {
    let rule = contentActions[i]
    if (!rule || !rule.action || !rule.action.tool) continue
    if (matchContentActionRule(rule, perception)) return rule.action
  }
  return null
}

function getAllowedThirdPartyBrowsePackages (profile) {
  let packages = safeArray(getRuntimeHint(profile, 'allowedThirdPartyBrowsePackages', []))
  return packages.map(function (pkg) { return String(pkg || '').trim() }).filter(function (pkg) { return pkg.length > 0 })
}

function getPerceptionPackageName (perception) {
  perception = perception || {}
  return String(perception.packageName || (perception.decisionReason && perception.decisionReason.packageName) || '').trim()
}

function getAppInstallSkipKeywords (profile) {
  let configured = safeArray(getRuntimeHint(profile, 'appInstallSkipKeywords', []))
  if (configured.length > 0) return configured
  return ['下载并打开', '立即下载', '下载安装', '前往下载', '安全下载', '去应用商店', '去应用市场', '安装并打开', '未安装']
}

function getAppStorePackages (profile) {
  let configured = safeArray(getRuntimeHint(profile, 'appStorePackages', []))
  if (configured.length > 0) return configured
  return ['com.xiaomi.market', 'com.huawei.appmarket', 'com.heytap.market', 'com.bbk.appstore', 'com.android.vending', 'com.tencent.android.qqdownloader', 'com.coolapk.market', 'com.miui.packageinstaller', 'com.android.packageinstaller', 'com.google.android.packageinstaller']
}

function isAppInstallRequiredPage (profile, perception) {
  if (!perception) return false
  let packageName = getPerceptionPackageName(perception)
  if (packageName && getAppStorePackages(profile).indexOf(packageName) >= 0) return true
  let searchText = getPerceptionSearchText(perception)
  return containsKeyword(searchText, getAppInstallSkipKeywords(profile))
}

function isAllowedThirdPartyBrowsePage (profile, perception) {
  if (!perception || perception.pageType !== 'third_party') return false
  let hits = perception.decisionReason && perception.decisionReason.hits || {}
  let onlyWeakPaymentRisk = hits.onlyWeakPaymentRiskHit === true
  if (hits.explicitPopupPhraseHit === true || hits.popupStructureHit === true) return false
  if (hits.riskKeywordHit === true && !onlyWeakPaymentRisk) return false
  let warnings = safeArray(perception.warnings)
  if ((warnings.indexOf('popup_risk') >= 0 && !onlyWeakPaymentRisk) || warnings.indexOf('package_conflict_with_task_list_anchor') >= 0) {
    return false
  }
  let packageName = getPerceptionPackageName(perception)
  if (!packageName) return false
  return getAllowedThirdPartyBrowsePackages(profile).indexOf(packageName) >= 0
}

function createOverlayAction (profile, perception) {
  let overlayActions = safeArray(profile && profile.overlayActions)
  for (let i = 0; i < overlayActions.length; i++) {
    let rule = overlayActions[i]
    if (!rule || !rule.action || !rule.action.tool) continue
    if (matchContentActionRule(rule, perception)) return rule.action
  }
  return null
}

function compactAction (action) {
  return { tool: action && action.tool || '', arguments: action && action.arguments || {} }
}

function isReopenTaskListAction (profile, action) {
  let reopen = profile && profile.recovery && profile.recovery.reopenTaskList || {}
  return !!(action && reopen.tool && action.tool === reopen.tool)
}

BrowseTaskListRuleRunner.prototype.notify = function (name, payload) {
  if (this.controller && typeof this.controller[name] === 'function') {
    try {
      this.controller[name](payload)
    } catch (e) {}
  }
}

BrowseTaskListRuleRunner.prototype.waitIfPaused = function () {
  if (this.controller && typeof this.controller.waitIfPaused === 'function') this.controller.waitIfPaused()
}

BrowseTaskListRuleRunner.prototype.isCancelled = function () {
  return !!(this.controller && typeof this.controller.isCancelled === 'function' && this.controller.isCancelled())
}

BrowseTaskListRuleRunner.prototype.getStage = function (stageId) {
  return this.stageManager.findStage(this.profile, stageId) || { id: stageId || 'default', allowedTools: this.profile.tools || [] }
}

BrowseTaskListRuleRunner.prototype.setStage = function (state, stageId) {
  state.stageId = stageId
  this.notify('onHybridStageChange', { stageId: stageId, stage: this.getStage(stageId) })
}

BrowseTaskListRuleRunner.prototype.applyRecoveryControl = function (state, recovery) {
  if (!recovery) return
  if (recovery.resetRecoveryAttempts === true) state.recoveryAttempts = 0
  if (recovery.resetVerifyAttempts === true) {
    state.returnListVerifyAttempts = 0
    state.taskListVerifyAttempts = 0
  }
  if (recovery.nextStage) this.setStage(state, recovery.nextStage)
}

BrowseTaskListRuleRunner.prototype.createReopenRecovery = function (reason, type) {
  if (this.recoveryPolicy && typeof this.recoveryPolicy.createReopenTaskListRecovery === 'function') return this.recoveryPolicy.createReopenTaskListRecovery(reason, type)
  return null
}

BrowseTaskListRuleRunner.prototype.observe = function (task, state) {
  let observation = this.observationBuilder.observe(task, state)
  this.notify('onObservation', observation)
  this.notify('onHybridPerception', observation)
  return observation
}

BrowseTaskListRuleRunner.prototype.getScreenInfo = function (perception) {
  if (perception && perception.screen && Number(perception.screen.width) > 0 && Number(perception.screen.height) > 0) {
    return { width: Number(perception.screen.width), height: Number(perception.screen.height) }
  }
  try {
    if (typeof device !== 'undefined' && Number(device.width) > 0 && Number(device.height) > 0) {
      return { width: Number(device.width), height: Number(device.height) }
    }
  } catch (e) {}
  return { width: 1080, height: 2400 }
}

BrowseTaskListRuleRunner.prototype.validateAction = function (action, state, perception) {
  let stage = this.getStage(state.stageId)
  let guardResult = this.actionGuard.validate(action, {
    profile: this.profile,
    stage: stage,
    screen: this.getScreenInfo(perception),
    perception: perception || {},
    guardrails: this.profile.guardrails || {},
    memorySummary: { actions: state.actions || [] }
  })
  this.notify('onHybridGuard', {
    guardResult: guardResult,
    action: action,
    stageId: state.stageId,
    stage: stage,
    perceptionSummary: compactPerceptionSummary(perception)
  })
  return guardResult
}

BrowseTaskListRuleRunner.prototype.invokeAction = function (action, state, perception) {
  let guardResult = this.validateAction(action, state, perception)
  if (!guardResult.allowed) {
    state.recoveryAttempts++
    state.failures.push({ type: 'guard', guard: guardResult, action: action })
    let recovery = this.recoveryPolicy.onGuardRejected(state, guardResult)
    this.notify('onHybridRecovery', recovery)
    if (recovery && recovery.action) {
      this.applyRecoveryControl(state, recovery)
      return this.invokeAction(recovery.action, state, perception)
    }
    return { success: false, data: {}, error: guardResult.reason || guardResult.risk || 'guard rejected', cost: 0, guard: guardResult }
  }
  this.notify('onToolInvoke', action)
  let result = this.toolRegistry.invoke(action.tool, action.arguments || {}, { profile: this.profile, state: state })
  this.notify('onToolResult', { action: action, result: result })
  state.lastAction = compactAction(action)
  state.lastToolResult = result
  state.actions.push({ action: compactAction(action), result: result })
  if (result && result.success === false) {
    state.recoveryAttempts++
    state.failures.push({ type: 'tool', action: action, result: result })
  }
  return result
}

BrowseTaskListRuleRunner.prototype.executeAction = function (action, state, perception, nextStage) {
  if (nextStage) this.setStage(state, nextStage)
  let result = this.invokeAction(action, state, perception)
  if (result && result.success === false && isReopenTaskListAction(this.profile, action)) return { finished: false, result: result }
  if (result && result.success === false) {
    let recovery = this.recoveryPolicy.onToolFailure(state, result)
    this.notify('onHybridRecovery', recovery)
    if (recovery && recovery.success === false) return { finished: true, result: { success: false, message: recovery.error, state: state } }
    if (recovery && recovery.action) return this.executeRecovery(recovery, state, perception)
  }
  return { finished: false, result: result }
}

BrowseTaskListRuleRunner.prototype.executeRecovery = function (recovery, state, perception) {
  this.notify('onHybridRecovery', recovery)
  if (!recovery) return { finished: false }
  if (recovery.finish) return { finished: true, result: { success: recovery.finish.success, message: recovery.finish.message, state: state } }
  if (recovery.success === false) return { finished: true, result: { success: false, message: recovery.error || '恢复失败', state: state } }
  if (recovery.action) {
    this.applyRecoveryControl(state, recovery)
    let recoveryResult = this.executeAction(recovery.action, state, perception)
    if (recoveryResult.finished) return recoveryResult
    if (recoveryResult.result && recoveryResult.result.success === false && isReopenTaskListAction(this.profile, recovery.action)) return { finished: false, result: recoveryResult.result }
    return recoveryResult
  }
  return { finished: false }
}

BrowseTaskListRuleRunner.prototype.handleTaskList = function (state, perception) {
  if (!isVerifiedTaskListPerception(this.profile, perception)) {
    state.taskListVerifyAttempts++
    state.recoveryAttempts++
    state.failures.push({ type: 'task_list_verify', perception: compactPerceptionSummary(perception) })
    if (state.taskListVerifyAttempts >= state.maxTaskListVerifyAttempts) {
      let reopenRecovery = this.createReopenRecovery('任务列表验证失败', 'reopen_task_list_after_task_list_verify_failed')
      if (reopenRecovery) return this.executeRecovery(reopenRecovery, state, perception)
      return { finished: true, result: { success: false, message: '任务列表验证失败', state: state } }
    }
    return this.handleUnknownPage(state, perception)
  }
  state.taskListVerifyAttempts = 0
  let rules = getRules(this.profile)
  let reward = findElementByTypeOrKeyword(this.profile, perception, 'reward', rules.rewardKeywords)
  if (reward) {
    state.consecutiveNoTask = 0
    let claimResult = this.executeAction(createRewardAction(this.profile, reward), state, perception, 'claim_reward')
    if (claimResult.finished) return claimResult
    return this.executeAction({ tool: 'action.sleep', arguments: { duration: 1000, reason: '等待奖励刷新' } }, state, perception, 'claim_reward')
  }
  let taskEntry = findNextUnattemptedTaskEntry(this.profile, perception, state)
  if (taskEntry) {
    state.consecutiveNoTask = 0
    let explicitKey = getTaskKey(taskEntry)
    let hasExplicitKey = !!explicitKey
    state.activeTaskEntry = {
      key: explicitKey || getFallbackCoordTaskKey(taskEntry),
      title: getTaskTitle(taskEntry) || explicitKey || getFallbackCoordTaskKey(taskEntry)
    }
    rememberTaskAttempt(state, taskEntry, false)
    let tapTask = this.executeAction(createTapAction(taskEntry, '进入浏览任务'), state, perception, 'find_task')
    if (tapTask.finished) return tapTask
    if (!hasExplicitKey && (!tapTask.result || !tapTask.result.guard)) {
      rememberTaskAttempt(state, taskEntry, true)
    }
    let configuredEnterWait = Number(getRuntimeHint(this.profile, 'enterContentWaitMilliseconds', 0))
    let enterContentWait = configuredEnterWait > 0
      ? configuredEnterWait
      : Math.max(10000, Number(getRuntimeHint(this.profile, 'listReloadWaitSeconds', 2)) * 1000)
    return this.executeAction({ tool: 'action.sleep', arguments: { duration: enterContentWait, reason: '等待内容页加载' } }, state, perception, 'enter_content')
  }
  if (hasOnlyAttemptedTaskEntries(this.profile, perception, state)) this.notify('onTaskSkipped', { reason: 'skip_attempted_task', attemptedTaskTitles: state.attemptedTaskTitles.slice(0) })
  state.consecutiveNoTask++
  this.setStage(state, 'find_task')
  let noTaskRecovery = this.recoveryPolicy.onNoTask({
    consecutiveNoTask: state.consecutiveNoTask,
    maxConsecutiveNoTask: state.maxConsecutiveNoTask,
    screen: this.getScreenInfo(perception)
  })
  return this.executeRecovery(noTaskRecovery, state, perception)
}

BrowseTaskListRuleRunner.prototype.handleContentPage = function (task, state, perception) {
  let contentAction = createContentPageAction(this.profile, perception)
  let stayResult = null
  if (contentAction) {
    stayResult = this.executeAction(contentAction, state, perception, 'wait_content')
  } else {
    let stayDuration = Number(getRuntimeHint(this.profile, 'defaultStayMilliseconds', 15000))
    let defaultContentTool = getRuntimeHint(this.profile, 'defaultContentBrowseTool', '')
    let profileTools = safeArray(this.profile && this.profile.tools)
    if (defaultContentTool === 'action.scroll_browse' && profileTools.indexOf('action.scroll_browse') >= 0) {
      stayResult = this.executeAction({
        tool: 'action.scroll_browse',
        arguments: {
          duration: stayDuration,
          interval: Number(getRuntimeHint(this.profile, 'defaultScrollBrowseInterval', 1500)),
          directionPattern: 'alternating',
          reason: '浏览任务上下滑动停留'
        }
      }, state, perception, 'wait_content')
    } else {
      stayResult = this.executeAction({ tool: 'action.sleep', arguments: { duration: stayDuration, reason: '浏览任务停留' } }, state, perception, 'wait_content')
    }
  }
  if (stayResult.finished) return stayResult
  let returnAction = {
    tool: 'action.back_until',
    arguments: {
      textAny: getTaskListAnchorKeywords(this.profile),
      maxBack: Number(getRuntimeHint(this.profile, 'returnListMaxBack', 5)),
      interval: Number(getRuntimeHint(this.profile, 'returnListBackInterval', 1000)),
      timeoutPerCheck: Number(getRuntimeHint(this.profile, 'returnListTimeoutPerCheck', 1200))
    }
  }
  let backResult = this.executeAction(returnAction, state, perception, 'return_list')
  if (backResult.finished) return backResult
  let returnObservation = this.observe(task, state)
  let returnPerception = returnObservation.perception || returnObservation.localPerception || returnObservation.vlmPerception || {}
  if (isVerifiedTaskListPerception(this.profile, returnPerception)) {
    state.returnListVerifyAttempts = 0
    this.setStage(state, 'find_task')
    return this.handleTaskList(state, returnPerception)
  }
  state.returnListVerifyAttempts++
  state.recoveryAttempts++
  state.failures.push({ type: 'return_list_verify', perception: compactPerceptionSummary(returnPerception), action: compactAction(returnAction) })
  if (state.returnListVerifyAttempts >= state.maxReturnListVerifyAttempts) {
    let reopenRecovery = this.createReopenRecovery('返回任务列表验证失败', 'reopen_task_list_after_return_list_verify_failed')
    if (reopenRecovery) return this.executeRecovery(reopenRecovery, state, returnPerception)
    return { finished: true, result: { success: false, message: '返回任务列表验证失败', state: state, observation: returnObservation } }
  }
  return this.executeAction(returnAction, state, returnPerception, 'return_list')
}

BrowseTaskListRuleRunner.prototype.handleAppInstallRequiredPage = function (state, perception) {
  let blacklistedTitle = blacklistCurrentSessionTask(state, 'app_install_required')
  state.activeTaskEntry = null
  this.notify('onTaskSkipped', {
    reason: 'app_install_required_session_blacklist',
    taskTitle: blacklistedTitle,
    sessionBlacklistedTaskTitles: safeArray(state.sessionBlacklistedTaskTitles).slice(0)
  })
  if (perception && perception.pageType === 'third_party') {
    let reopenRecovery = this.createReopenRecovery('页面需要下载或安装应用，本次运行拉黑该任务并返回列表', 'reopen_task_list_after_app_install_skip')
    if (reopenRecovery) return this.executeRecovery(reopenRecovery, state, perception)
  }
  return this.executeAction({
    tool: 'action.back_until',
    arguments: {
      textAny: getTaskListAnchorKeywords(this.profile),
      maxBack: Number(getRuntimeHint(this.profile, 'returnListMaxBack', 5)),
      interval: Number(getRuntimeHint(this.profile, 'returnListBackInterval', 1000)),
      timeoutPerCheck: Number(getRuntimeHint(this.profile, 'returnListTimeoutPerCheck', 1200))
    }
  }, state, perception, 'return_list')
}

BrowseTaskListRuleRunner.prototype.handleAllowedThirdPartyPage = function (state, perception) {
  let stayDuration = Number(getRuntimeHint(this.profile, 'thirdPartyBrowseStayMilliseconds', 16000))
  if (!isFinite(stayDuration) || stayDuration < 0) stayDuration = 16000
  let packageName = getPerceptionPackageName(perception)
  let stayResult = this.executeAction({
    tool: 'action.sleep',
    arguments: {
      duration: stayDuration,
      reason: '白名单第三方应用安全停留：' + packageName
    }
  }, state, perception, 'wait_content')
  if (stayResult.finished) return stayResult
  let reopenRecovery = this.createReopenRecovery('白名单第三方应用停留结束，返回任务列表', 'reopen_task_list_after_third_party_browse')
  if (reopenRecovery) return this.executeRecovery(reopenRecovery, state, perception)
  return this.executeAction({
    tool: 'action.back_until',
    arguments: {
      textAny: getTaskListAnchorKeywords(this.profile),
      maxBack: Number(getRuntimeHint(this.profile, 'returnListMaxBack', 5)),
      interval: Number(getRuntimeHint(this.profile, 'returnListBackInterval', 1000)),
      timeoutPerCheck: Number(getRuntimeHint(this.profile, 'returnListTimeoutPerCheck', 1200))
    }
  }, state, perception, 'return_list')
}

BrowseTaskListRuleRunner.prototype.handleUnknownPage = function (state, perception) {
  state.recoveryAttempts++
  state.consecutiveUnknownPage = Number(state.consecutiveUnknownPage || 0) + 1
  let stageId = state.stageId || ''
  let maxUnknownBackAttempts = Number(state.maxUnknownBackAttempts || 1)
  let shouldReopen = stageId === 'confirm_list' || stageId === 'return_list' || Number(state.unknownBackAttempts || 0) >= maxUnknownBackAttempts
  if (shouldReopen) {
    let reopenRecovery = this.createReopenRecovery('未知页面无法确认，重新打开任务列表', 'reopen_task_list_after_unknown_page')
    if (reopenRecovery) return this.executeRecovery(reopenRecovery, state, perception)
  }
  state.unknownBackAttempts = Number(state.unknownBackAttempts || 0) + 1
  return this.executeAction({ tool: 'action.back', arguments: { reason: '未知页面轻量返回重试' } }, state, perception, 'return_list')
}

BrowseTaskListRuleRunner.prototype.step = function (task, state) {
  let observation = this.observe(task, state)
  let perception = observation.perception || observation.localPerception || observation.vlmPerception || {}
  let inEnteredSubpage = state.stageId === 'enter_content' && state.lastAction && state.lastAction.tool === 'action.sleep' && !perceptionHasTaskListAnchor(this.profile, perception)
  if (inEnteredSubpage && isAppInstallRequiredPage(this.profile, perception)) {
    return this.handleAppInstallRequiredPage(state, perception)
  }
  let isUnanchoredLocalDone = perception.pageType === 'all_done' && !perceptionHasTaskListAnchor(this.profile, perception) &&
    perception.decisionReason && perception.decisionReason.hits && perception.decisionReason.hits.doneHit === true
  if (isUnanchoredLocalDone) {
    if (inEnteredSubpage) {
      return this.handleContentPage(task, state, perception)
    }
    return this.handleUnknownPage(state, perception)
  }
  if (inEnteredSubpage && (perception.pageType === 'unknown' || perception.pageType === 'task_list')) {
    return this.handleContentPage(task, state, perception)
  }
  if (inEnteredSubpage && isAllowedThirdPartyBrowsePage(this.profile, perception)) {
    return this.handleAllowedThirdPartyPage(state, perception)
  }
  let completion = this.completionEvaluator.evaluate(this.profile, state, observation)
  if (perception.pageType !== 'unknown') {
    state.consecutiveUnknownPage = 0
    state.unknownBackAttempts = 0
  }
  if (completion.matched) return { finished: true, result: { success: completion.success, message: completion.message, state: state, observation: observation } }

  let overlayAction = createOverlayAction(this.profile, perception)
  let maxConsecutiveOverlayDismiss = Math.max(1, Number(getRuntimeHint(this.profile, 'maxConsecutiveOverlayDismiss', 3)))
  if (overlayAction && Number(state.consecutiveOverlayDismiss || 0) < maxConsecutiveOverlayDismiss) {
    state.consecutiveOverlayDismiss = Number(state.consecutiveOverlayDismiss || 0) + 1
    state.consecutiveUnknownPage = 0
    state.unknownBackAttempts = 0
    let overlayStageId = state.stageId || 'confirm_list'
    let currentStage = this.getStage(overlayStageId)
    if (currentStage && Array.isArray(currentStage.allowedTools) && currentStage.allowedTools.indexOf(overlayAction.tool) === -1) {
      let stages = safeArray(this.profile && this.profile.stages)
      for (let i = 0; i < stages.length; i++) {
        if (stages[i] && Array.isArray(stages[i].allowedTools) && stages[i].allowedTools.indexOf(overlayAction.tool) >= 0) {
          overlayStageId = stages[i].id
          break
        }
      }
    }
    return this.executeAction(overlayAction, state, perception, overlayStageId)
  }
  if (!overlayAction) {
    state.consecutiveOverlayDismiss = 0
  }
  if (perception.pageType === 'popup' || perception.pageType === 'third_party' || perception.certainty === 'risk' || perception.riskLevel === 'danger') {
    state.recoveryAttempts++
    return this.executeRecovery(this.recoveryPolicy.onPageRisk(perception, state), state, perception)
  }
  if (perception.pageType === 'content_page') return this.handleContentPage(task, state, perception)
  if ((perception.pageType === 'task_list' || perception.pageType === 'reward_ready') && state.stageId === 'return_list' && !isVerifiedTaskListPerception(this.profile, perception)) {
    state.returnListVerifyAttempts++
    state.recoveryAttempts++
    state.failures.push({ type: 'return_list_verify', perception: compactPerceptionSummary(perception) })
    if (state.returnListVerifyAttempts >= state.maxReturnListVerifyAttempts) {
      let reopenRecovery = this.createReopenRecovery('返回任务列表验证失败', 'reopen_task_list_after_return_list_verify_failed')
      if (reopenRecovery) return this.executeRecovery(reopenRecovery, state, perception)
      return { finished: true, result: { success: false, message: '返回任务列表验证失败', state: state, observation: observation } }
    }
    return this.handleUnknownPage(state, perception)
  }
  if (perception.pageType === 'task_list' || perception.pageType === 'reward_ready') return this.handleTaskList(state, perception)
  if (perception.pageType === 'all_done') return { finished: true, result: { success: true, message: '页面显示全部完成', state: state, observation: observation } }
  return this.handleUnknownPage(state, perception)
}

BrowseTaskListRuleRunner.prototype.run = function (task) {
  task = task || {}
  this.profile = task.profile || this.profile || {}
  if (this.recoveryPolicy && typeof this.recoveryPolicy.configureFromProfile === 'function') this.recoveryPolicy.configureFromProfile(this.profile)
  let state = {
    round: 0,
    stageId: this.stageManager.getInitialStageId(this.profile),
    maxRounds: getMaxRounds(this.profile),
    maxConsecutiveNoTask: getMaxConsecutiveNoTask(this.profile),
    maxReturnListVerifyAttempts: Number(getRuntimeHint(this.profile, 'maxReturnListVerifyAttempts', 2)),
    maxTaskListVerifyAttempts: Number(getRuntimeHint(this.profile, 'maxTaskListVerifyAttempts', 2)),
    returnListVerifyAttempts: 0,
    taskListVerifyAttempts: 0,
    consecutiveNoTask: 0,
    recoveryAttempts: 0,
    consecutiveUnknownPage: 0,
    consecutiveOverlayDismiss: 0,
    unknownBackAttempts: 0,
    maxUnknownBackAttempts: Number(getRuntimeHint(this.profile, 'maxUnknownBackAttempts', 1)),
    lastAction: null,
    lastToolResult: null,
    lastPerception: null,
    pageMayChanged: true,
    actions: [],
    failures: [],
    attemptedTaskKeys: {},
    attemptedTaskTitles: [],
    activeTaskEntry: null,
    sessionBlacklistedTaskKeys: {},
    sessionBlacklistedTaskTitles: [],
    immediateLotteryRewardKeys: Object.assign({}, task.initialState && task.initialState.immediateLotteryRewardKeys || {}),
    immediateLotteryRewardWeakKeys: Object.assign({}, task.initialState && task.initialState.immediateLotteryRewardWeakKeys || {}),
    rewardClaimWeakKeyCounts: Object.assign({}, task.initialState && task.initialState.rewardClaimWeakKeyCounts || {})
  }
  let runtimeTask = {
    profile: this.profile,
    observeArgs: task.observeArgs || this.profile.observe || {}
  }
  this.notify('onHybridStageChange', { stageId: state.stageId, stage: this.getStage(state.stageId) })
  while (state.round < state.maxRounds) {
    if (this.isCancelled()) return { success: false, cancelled: true, message: '用户取消', rounds: state.round, state: state }
    this.waitIfPaused()
    state.round++
    let stepResult = this.step(runtimeTask, state)
    if (stepResult && stepResult.finished) {
      let result = stepResult.result || {}
      return {
        success: result.success !== false,
        message: result.message || '',
        rounds: state.round,
        state: state,
        observation: result.observation || null
      }
    }
    state.pageMayChanged = true
  }
  return { success: false, message: '达到最大执行轮数', rounds: state.round, state: state }
}

function RuleTaskRegistry (options) {
  options = options || {}
  this.store = options.store
  if (!this.store) {
    let paths = require('../storage/FileStore.js').Paths
    let storeOptions = { fileAccess: options.fileAccess }
    paths.defineLazyPath(storeOptions, 'baseDir', function () {
      return options.baseDir || paths.projectPath('config_data/rule_profiles')
    })
    this.store = new AgentProfiles.ProfileStore(storeOptions)
  }
  this.defaultProfile = {
    taskId: 'default',
    name: '默认规则任务',
    enabled: true,
    maxRounds: 160,
    tools: [],
    observe: { includeOcr: true, includeAccessibility: true, includeVision: false },
    guardrails: {},
    recovery: {},
    completion: {}
  }
}

RuleTaskRegistry.prototype.loadProfile = function (taskId) {
  return this.store.read(taskId)
}

RuleTaskRegistry.prototype.getDefaultProfile = function () {
  let profile
  try {
    profile = this.loadProfile('default')
  } catch (error) {}
  if (!profile || profile.enabled === false || profile.taskId && profile.taskId !== 'default') {
    profile = {}
  }
  return AgentProfiles.mergeProfile(this.defaultProfile, profile)
}

RuleTaskRegistry.prototype.get = function (taskId) {
  taskId = taskId || 'default'
  if (!AgentProfiles.isValidTaskId(taskId)) return null
  let defaults = this.getDefaultProfile()
  if (taskId === 'default') return defaults
  try {
    let profile = this.loadProfile(taskId)
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null
    if (profile.enabled === false || profile.taskId && profile.taskId !== taskId) return null
    let merged = AgentProfiles.mergeProfile(defaults, profile)
    merged.taskId = taskId
    merged.name = merged.name || taskId
    return merged
  } catch (error) {
    // 指定任务读取失败时视为不存在，不能借用默认任务代替执行。
    return null
  }
}

RuleTaskRegistry.prototype.getProfileIds = function () {
  return this.store.list().map(function (item) {
    return item.taskId
  }).filter(function (id) {
    return id !== 'default'
  })
}

RuleTaskRegistry.prototype.listCandidates = function () {
  let self = this
  return this.getProfileIds().map(function (taskId) {
    return self.get(taskId)
  }).filter(function (profile) {
    return !!profile
  })
}

module.exports = { Registry: RuleTaskRegistry, Runner: BrowseTaskListRuleRunner }
