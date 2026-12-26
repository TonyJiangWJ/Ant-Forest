let ruleBrowseConfig = require('../config.js')(runtime, global).config
ruleBrowseConfig.buddha_like_mode = false
ruleBrowseConfig.not_lingering_float_window = true

let ruleBrowseSingletonRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let ruleBrowseLogUtils = ruleBrowseSingletonRequire('LogUtils')
let ruleBrowseCommonFunctions = ruleBrowseSingletonRequire('CommonFunction')
let ruleBrowseRunningQueueDispatcher = ruleBrowseSingletonRequire('RunningQueueDispatcher')
let ruleBrowseLogFloaty = ruleBrowseSingletonRequire('LogFloaty')
let ruleBrowseAutomator = ruleBrowseSingletonRequire('Automator')
let RuleBrowseTouchController = require('../lib/TouchController.js')
let BrowseTaskList = require('../lib/agent/rule/BrowseTaskList.js')
let RuleBrowseTaskRegistry = new BrowseTaskList.Registry()
let RuleBrowseToolRegistry = require('../lib/mcp/ToolRegistry.js')
let ruleBrowseUnlocker = require('../lib/Unlock.js')
let ruleBrowseExecuteArguments = ruleBrowseConfig.parseExecArgv ? ruleBrowseConfig.parseExecArgv() : {}
let ruleBrowseEngineArgv = typeof engines !== 'undefined' && engines.myEngine ? engines.myEngine().execArgv || {} : {}
let ruleBrowseExecuteByTimeTask = !!(ruleBrowseEngineArgv.intent || ruleBrowseExecuteArguments.executeByDispatcher)
let ruleBrowseTaskId = getRuleBrowseTaskId()

ruleBrowseLogFloaty.fontSize = 30
ruleBrowseLogUtils.logInfo('======规则浏览任务列表加入任务队列======')
ruleBrowseRunningQueueDispatcher.addRunningTask()

let RULE_BROWSE_STATE = {
  IDLE: 'IDLE',
  STARTING: 'STARTING',
  RUNNING: 'RUNNING',
  PAUSED: 'PAUSED',
  FINISHED: 'FINISHED',
  FAILED: 'FAILED',
  EXITING: 'EXITING'
}
let RULE_BROWSE_GUARD_DRAW_TYPE = 'rule_browse_guard_debug'
let RULE_BROWSE_LOG_COLOR = {
  ROUND: '#00BCD4',
  OBSERVATION: '#9E9E9E',
  ACTION: '#4CAF50',
  FINISH: '#3FBE7B',
  WARNING: '#FF9800',
  FAILURE: '#F44336'
}

let ruleBrowseContext = {
  controller: null,
  workerThread: null,
  btnDrawables: {},
  clickExecuting: false,
  lastLogType: '',
  startedAt: 0,
  maxRuntimeMs: 0,
  state: RULE_BROWSE_STATE.IDLE
}

ruleBrowseCommonFunctions.registerOnEngineRemoved(function () {
  ruleBrowseContext.state = RULE_BROWSE_STATE.EXITING
  if (ruleBrowseContext.controller) {
    ruleBrowseContext.controller.cancelled = true
    ruleBrowseContext.controller.paused = false
  }
  try {
    clearRuleBrowseGuardDebug()
  } catch (e) {
    ruleBrowseLogUtils.warnInfo(['规则浏览 Guard 清理异常：{}', e.message || e], true)
  }
  try {
    ruleBrowseConfig.resetBrightness && ruleBrowseConfig.resetBrightness()
  } catch (e) {
    ruleBrowseLogUtils.warnInfo(['规则浏览亮度重置异常：{}', e.message || e], true)
  }
  if (ruleBrowseExecuteByTimeTask && ruleBrowseConfig.auto_lock === true) {
    try {
      if (ruleBrowseUnlocker.needRelock() === true) {
        ruleBrowseLogUtils.debugInfo('规则浏览任务列表自动模式重新锁定屏幕')
        ruleBrowseAutomator.lockScreen()
      }
    } catch (e) {
      ruleBrowseLogUtils.warnInfo(['规则浏览任务列表重新锁屏失败：{}', e.message || e], true)
    }
  }
  ruleBrowseLogUtils.debugInfo('规则浏览任务列表移除运行中任务')
  ruleBrowseRunningQueueDispatcher.removeRunningTask(true, ruleBrowseExecuteByTimeTask, function () {
    if (ruleBrowseExecuteByTimeTask) {
      try {
        ruleBrowseUnlocker.saveNeedRelock()
      } catch (e) {
        ruleBrowseLogUtils.warnInfo(['规则浏览保存重锁状态失败：{}', e.message || e], true)
      }
    }
    ruleBrowseConfig.isRunning = false
  })
}, 'browse-task-list-rule-runner')

if (ruleBrowseExecuteByTimeTask) {
  try {
    ruleBrowseUnlocker.exec()
  } catch (e) {
    if (/无障碍/.test(e + '')) {
      ruleBrowseCommonFunctions.disableAccessibilityAndRestart()
    }
    if (!ruleBrowseConfig.forceStop) {
      ruleBrowseLogUtils.errorInfo('规则浏览任务列表解锁异常，三分钟后重新开始：' + e)
      ruleBrowseCommonFunctions.printExceptionStack(e)
      ruleBrowseCommonFunctions.setUpAutoStart(3)
      ruleBrowseRunningQueueDispatcher.removeRunningTask()
      exit()
    }
  }
}

if (!ruleBrowseCommonFunctions.ensureAccessibilityEnabled()) {
  ruleBrowseLogUtils.errorInfo('获取无障碍权限失败')
  exit()
}

importClass(android.graphics.drawable.GradientDrawable)
importClass(android.graphics.drawable.RippleDrawable)
importClass(android.content.res.ColorStateList)
importClass(java.util.concurrent.LinkedBlockingQueue)
importClass(java.util.concurrent.ThreadPoolExecutor)
importClass(java.util.concurrent.TimeUnit)
importClass(java.util.concurrent.ThreadFactory)
importClass(java.util.concurrent.Executors)

let ruleBrowseThreadPool = new ThreadPoolExecutor(2, 2, 60, TimeUnit.SECONDS, new LinkedBlockingQueue(16),
  new ThreadFactory({
    newThread: function (runnable) {
      let thread = Executors.defaultThreadFactory().newThread(runnable)
      thread.setName('rule-browse-' + thread.getName())
      return thread
    }
  })
)

let ruleBrowseButtons = [
  {
    id: 'start',
    text: '开始任务',
    onClick: function () {
      startRuleBrowseTask()
    }
  },
  {
    id: 'pause',
    text: '暂停任务',
    color: '#607D8B',
    rippleColor: '#455A64',
    onClick: function () {
      togglePauseRuleBrowseTask()
    }
  },
  {
    id: 'exit',
    color: '#EB393C',
    rippleColor: '#C2292C',
    text: '退出脚本',
    onClick: function () {
      requestRuleBrowseExit()
    }
  }
]

let ruleBrowseWindow = floaty.rawWindow(
  `<horizontal>
    <vertical padding="1">
   ${ruleBrowseButtons.map(btn => {
     return `<vertical marginTop="5" marginBottom="5"><button id="${btn.id}" text="${btn.text}" textSize="${btn.textSize ? btn.textSize : 12}sp" w="*" h="30" /></vertical>`
   }).join('\n')
  }</vertical>
  </horizontal>`)

ui.run(function () {
  ruleBrowseWindow.setPosition(ruleBrowseConfig.device_width * 0.1, ruleBrowseConfig.device_height * 0.5)
})

ruleBrowseButtons.forEach(function (btn) {
  ui.run(function () {
    setRuleBrowseButtonStyle(btn.id, btn.color, btn.rippleColor)
  })
  if (btn.onClick) {
    ruleBrowseWindow[btn.id].on('click', function () {
      if (ruleBrowseContext.clickExecuting) {
        ruleBrowseThreadPool.execute(function () {
          pushRuleBrowseEvent('ruleBrowse:clickBusy', '点击执行中', '请稍等', RULE_BROWSE_LOG_COLOR.WARNING, 'warn', 'clickBusy')
        })
        return
      }
      ruleBrowseContext.clickExecuting = true
      ruleBrowseThreadPool.execute(function () {
        try {
          btn.onClick()
        } catch (e) {
          ruleBrowseLogUtils.errorInfo(['规则浏览按钮执行异常：{}', e.message], true)
          ruleBrowseCommonFunctions.printExceptionStack(e)
        } finally {
          ruleBrowseContext.clickExecuting = false
        }
      })
    })
  }
})

ruleBrowseWindow.exit.setOnTouchListener(new RuleBrowseTouchController(ruleBrowseWindow, function () {
  requestRuleBrowseExit()
}, function () {
  changeRuleBrowseButtonStyle('exit', null, '#FF753A', '#FFE13A')
}, function () {
  changeRuleBrowseButtonStyle('exit', function (drawable) {
    drawable.setColor(colors.parseColor('#EB393C'))
    drawable.setStroke(0, colors.parseColor('#3FBE7B'))
  })
}).createListener())

updateRuleBrowseStatus('waiting', '规则浏览任务列表已启动', '请先打开目标页面，再点击开始任务', 'breathe', RULE_BROWSE_LOG_COLOR.ROUND)
pushRuleBrowseEvent('ruleBrowse:ready', '等待开始', '请先打开目标页面，再点击开始任务', RULE_BROWSE_LOG_COLOR.ROUND, 'info', 'ready')
setInterval(function () {
  ruleBrowseRunningQueueDispatcher.renewalRunningTask()
}, 60000)

setInterval(function () {
  checkRuleBrowseMaxRuntime()
}, 1000)

if (ruleBrowseExecuteByTimeTask) {
  ruleBrowseThreadPool.execute(function () {
    runRuleBrowseAutoMode()
  })
}

function isValidRuleBrowseTaskId (taskId) {
  return typeof taskId === 'string' && /^[A-Za-z0-9_-]+$/.test(taskId)
}

function getRuleBrowseTaskId () {
  let candidateTaskId = ruleBrowseExecuteArguments.taskId || ruleBrowseEngineArgv.taskId || ruleBrowseConfig.rule_browse_task_id || 'browse_task_list'
  if (isValidRuleBrowseTaskId(candidateTaskId)) return candidateTaskId
  ruleBrowseLogUtils.warnInfo(['规则浏览 taskId 非法，已回退默认 Profile：{}', candidateTaskId], true)
  return 'browse_task_list'
}

function getRuleBrowseProfileTitle (profile) {
  if (!profile) return ruleBrowseTaskId || 'unknown'
  return profile.name ? profile.name + ' [' + (profile.taskId || ruleBrowseTaskId) + ']' : (profile.taskId || ruleBrowseTaskId)
}

function isRuleBrowseAutoModeRunning () {
  return ruleBrowseContext.state === RULE_BROWSE_STATE.STARTING ||
    ruleBrowseContext.state === RULE_BROWSE_STATE.RUNNING ||
    ruleBrowseContext.state === RULE_BROWSE_STATE.PAUSED
}

function getRuleBrowseMaxRuntimeMs () {
  let executeArguments = ruleBrowseExecuteArguments || {}
  let configMinutes = Number(executeArguments.maxRuntimeMinutes || ruleBrowseConfig.rule_browse_max_runtime_minutes || 30)
  if (!configMinutes || configMinutes < 1) configMinutes = 30
  return configMinutes * 60 * 1000
}

function handleRuleBrowseMaxRuntimeExceeded (maxRuntimeMs) {
  if (ruleBrowseContext.controller) {
    ruleBrowseContext.controller.cancelled = true
    ruleBrowseContext.controller.paused = false
  }
  ruleBrowseContext.state = RULE_BROWSE_STATE.FAILED
  updateRuleBrowseButtons()
  updateRuleBrowseStatus('failure', '规则浏览任务超时', '超过最大运行时间：' + Math.floor(maxRuntimeMs / 60000) + '分钟', 'flash_once', RULE_BROWSE_LOG_COLOR.FAILURE)
  pushRuleBrowseEvent('ruleBrowse:maxRuntimeExceeded', '最大运行时间超限', '准备退出脚本', RULE_BROWSE_LOG_COLOR.FAILURE, 'error', 'maxRuntimeExceeded')
}

function checkRuleBrowseMaxRuntime () {
  if (!isRuleBrowseAutoModeRunning()) return
  if (!ruleBrowseContext.startedAt || !ruleBrowseContext.maxRuntimeMs) return
  if (new Date().getTime() - ruleBrowseContext.startedAt < ruleBrowseContext.maxRuntimeMs) return
  handleRuleBrowseMaxRuntimeExceeded(ruleBrowseContext.maxRuntimeMs)
  exit()
}

function countdownRuleBrowseAutoExit (seconds) {
  let limit = seconds || 5
  while (limit > 0) {
    updateRuleBrowseStatus('waiting', '规则浏览任务完成', '将在' + limit + '秒后自动退出', 'none', RULE_BROWSE_LOG_COLOR.FINISH)
    try {
      ui.run(function () {
        ruleBrowseWindow.start.setText('退出' + limit + 's')
      })
    } catch (e) {}
    sleep(1000)
    limit--
  }
}

function runRuleBrowseAutoMode () {
  updateRuleBrowseStatus('waiting', '规则浏览定时任务自动执行', '准备启动 ' + ruleBrowseTaskId, 'breathe', RULE_BROWSE_LOG_COLOR.ROUND)
  pushRuleBrowseEvent('ruleBrowse:autoStart', '自动启动', '定时/调度模式', RULE_BROWSE_LOG_COLOR.ROUND, 'info', 'autoStart')
  let started = startRuleBrowseTask()
  if (!started) {
    ruleBrowseContext.state = RULE_BROWSE_STATE.FAILED
    updateRuleBrowseStatus('failure', '规则浏览自动启动失败', '任务未进入运行状态', 'flash_once', RULE_BROWSE_LOG_COLOR.FAILURE)
    pushRuleBrowseEvent('ruleBrowse:autoStartFailed', '自动启动失败', '任务未进入运行状态', RULE_BROWSE_LOG_COLOR.FAILURE, 'error', 'autoStartFailed')
    countdownRuleBrowseAutoExit(5)
    exit()
    return
  }
  while (isRuleBrowseAutoModeRunning()) {
    checkRuleBrowseMaxRuntime()
    sleep(1000)
  }
  countdownRuleBrowseAutoExit(5)
  exit()
}

function compactRuleBrowseText (value, maxLength) {
  if (value === null || typeof value === 'undefined') return ''
  let text = typeof value === 'string' ? value : JSON.stringify(value)
  text = text.replace(/\s+/g, ' ').trim()
  maxLength = maxLength || 120
  return text.length <= maxLength ? text : text.substring(0, maxLength - 3) + '...'
}

function updateRuleBrowseStatus (status, title, detail, animation, color) {
  if (ruleBrowseLogFloaty.updateStatus) {
    ruleBrowseLogFloaty.updateStatus({
      category: 'ruleBrowse',
      replaceKey: 'ruleBrowse:status',
      status: status,
      title: title,
      detail: compactRuleBrowseText(detail, 120),
      animation: animation,
      color: color,
      sticky: true,
      compact: true
    })
    return
  }
  ruleBrowseLogFloaty.pushLog(title + (detail ? '：' + compactRuleBrowseText(detail, 120) : ''), color)
}

function finishRuleBrowseStatus (result) {
  let success = result && result.success
  let cancelled = result && result.cancelled
  let status = cancelled ? 'paused' : (success ? 'success' : 'failure')
  let title = cancelled ? '规则浏览任务已取消' : (success ? '规则浏览任务完成' : '规则浏览任务失败')
  let detail = formatRuleBrowseFinishResult(result)
  let color = cancelled ? RULE_BROWSE_LOG_COLOR.WARNING : (success ? RULE_BROWSE_LOG_COLOR.FINISH : RULE_BROWSE_LOG_COLOR.FAILURE)
  if (ruleBrowseLogFloaty.finishStatus) {
    ruleBrowseLogFloaty.finishStatus({ category: 'ruleBrowse', replaceKey: 'ruleBrowse:status', status: status, title: title, detail: detail, color: color })
    return
  }
  updateRuleBrowseStatus(status, title, detail, status === 'failure' ? 'flash_once' : 'none', color)
}

function pushRuleBrowseEvent (replaceKey, title, detail, color, level, type) {
  ruleBrowseContext.lastLogType = type || ''
  if (ruleBrowseLogFloaty.pushStructuredLog) {
    ruleBrowseLogFloaty.pushStructuredLog({
      category: 'ruleBrowse',
      replaceKey: replaceKey,
      title: title,
      detail: compactRuleBrowseText(detail, 140),
      color: color,
      level: level || 'info',
      compact: true
    })
    return
  }
  ruleBrowseLogFloaty.pushLog('[' + title + '] ' + compactRuleBrowseText(detail, 140), color)
}

function replaceRuleBrowseEvent (replaceKey, title, detail, color, level, type) {
  ruleBrowseContext.lastLogType = type || ''
  if (ruleBrowseLogFloaty.replaceLogByKey) {
    ruleBrowseLogFloaty.replaceLogByKey(replaceKey, {
      category: 'ruleBrowse',
      replaceKey: replaceKey,
      title: title,
      detail: compactRuleBrowseText(detail, 140),
      color: color,
      level: level || 'info',
      compact: true
    })
    return
  }
  ruleBrowseLogFloaty.pushLog('[' + title + '] ' + compactRuleBrowseText(detail, 140), color)
}

function formatRuleBrowseRecoveryLog (recovery) {
  let intent = recovery && recovery.recoveryIntent || {}
  let action = recovery && recovery.action && recovery.action.tool || 'none'
  return (intent.type || 'recover') + ' / action=' + action + ' / ' + compactRuleBrowseText(intent.reason || recovery && recovery.error || '', 100)
}

function formatRuleBrowseAction (action) {
  if (!action) return '未知工具'
  let argsSummary = summarizeRuleBrowseActionArgs(action.arguments || {})
  return action.tool + (argsSummary ? ' / ' + argsSummary : '')
}

function summarizeRuleBrowseActionArgs (args) {
  args = args || {}
  let parts = []
  if (typeof args.x !== 'undefined' && typeof args.y !== 'undefined') parts.push('坐标=' + args.x + ',' + args.y)
  if (args.text) parts.push('文本=' + compactRuleBrowseText(args.text, 30))
  if (args.textAny) parts.push('文本候选=' + compactRuleBrowseText(Array.isArray(args.textAny) ? args.textAny.join('|') : args.textAny, 40))
  if (args.taskTitle) parts.push('任务=' + compactRuleBrowseText(args.taskTitle, 50))
  if (args.reason) parts.push('原因=' + compactRuleBrowseText(args.reason, 60))
  if (args.duration) parts.push('等待=' + args.duration + 'ms')
  if (args.maxBack) parts.push('最多返回=' + args.maxBack)
  if (args.interval) parts.push('间隔=' + args.interval + 'ms')
  if (args.rewardRegex) parts.push('奖励匹配=' + compactRuleBrowseText(args.rewardRegex, 40))
  if (args.retry) parts.push('重试=' + args.retry)
  if (args.__element) parts.push('元素=' + formatRuleBrowseElement(args.__element))
  if (parts.length > 0) return parts.join(' / ')
  return summarizeRuleBrowseObjectKeys(args, 4)
}

function summarizeRuleBrowseResultData (data) {
  if (!data) return ''
  if (typeof data === 'string') return compactRuleBrowseText(data, 80)
  let parts = []
  if (typeof data.clicked !== 'undefined') parts.push('clicked=' + data.clicked)
  if (typeof data.found !== 'undefined') parts.push('found=' + data.found)
  if (typeof data.duration !== 'undefined') parts.push('duration=' + data.duration + 'ms')
  if (data.text) parts.push('text=' + compactRuleBrowseText(data.text, 40))
  if (data.ocrText) parts.push('ocr=' + compactRuleBrowseText(data.ocrText, 40))
  if (data.pageType) parts.push('page=' + data.pageType)
  if (data.certainty) parts.push('certainty=' + data.certainty)
  if (data.actionableElements) parts.push('actionable=' + data.actionableElements.length)
  if (data.visibleElements) parts.push('elements=' + data.visibleElements.length)
  if (parts.length > 0) return parts.join(' / ')
  return summarizeRuleBrowseObjectKeys(data, 5)
}

function summarizeRuleBrowseObservation (observation) {
  if (!observation) return '无观察结果'
  let perception = observation.perception || observation.localPerception || observation.vlmPerception || observation.stateObserve || {}
  let summary = formatRuleBrowsePerception(perception, observation)
  return summary || summarizeRuleBrowseObjectKeys(observation, 5)
}

function summarizeRuleBrowseObjectKeys (value, limit) {
  if (!value || typeof value !== 'object') return compactRuleBrowseText(value, 80)
  let keys = Object.keys(value)
  if (keys.length === 0) return ''
  let parts = []
  limit = limit || 4
  for (let i = 0; i < keys.length && i < limit; i++) {
    let key = keys[i]
    let item = value[key]
    if (Array.isArray(item)) parts.push(key + '[' + item.length + ']')
    else if (item && typeof item === 'object') parts.push(key + '{...}')
    else parts.push(key + '=' + compactRuleBrowseText(item, 30))
  }
  if (keys.length > limit) parts.push('+' + (keys.length - limit))
  return parts.join(' / ')
}

function formatRuleBrowseResult (action, result) {
  let toolName = action && action.tool || '未知工具'
  if (!result) return toolName + ' 无结果'
  if (result.success) {
    let dataSummary = summarizeRuleBrowseResultData(result.data)
    return toolName + ' 成功' + (dataSummary ? ' / ' + dataSummary : '')
  }
  return toolName + ' 失败：' + compactRuleBrowseText(result.error || result.message || summarizeRuleBrowseResultData(result.data), 100)
}

function formatRuleBrowseFinishResult (result) {
  let parts = []
  parts.push(result && result.success ? '成功' : '失败')
  if (result && result.cancelled) parts.push('已取消')
  if (result && result.message) parts.push(compactRuleBrowseText(result.message, 80))
  if (typeof (result && result.rounds) !== 'undefined') parts.push('轮次=' + result.rounds)
  return parts.join(' / ')
}

function formatRuleBrowseMatchedKeywords (matchedKeywords) {
  matchedKeywords = matchedKeywords || {}
  let parts = []
  Object.keys(matchedKeywords).forEach(function (field) {
    let keywords = matchedKeywords[field]
    if (keywords && keywords.length) parts.push(field + ':' + keywords.join('|'))
  })
  return compactRuleBrowseText(parts.join(';'), 120)
}

function formatRuleBrowseEvidence (evidence) {
  let parts = []
  ;(evidence || []).slice(0, 6).forEach(function (item) {
    item = item || {}
    parts.push(compactRuleBrowseText([item.type || '', item.source || '', item.field || '', item.keyword || ''].join('/') + '->' + (item.pageType || ''), 50))
  })
  return compactRuleBrowseText(parts.join(';'), 160)
}

function formatRuleBrowsePerception (perception, observation) {
  perception = perception || {}
  observation = observation || {}
  let decisionReason = perception.decisionReason || {}
  let parts = []
  parts.push('source=' + (observation.perceptionSource || perception.source || 'unknown'))
  if (observation.fallbackReason) parts.push('fallback=' + observation.fallbackReason)
  parts.push('pageType=' + (perception.pageType || 'unknown'))
  if (perception.certainty) parts.push('certainty=' + perception.certainty)
  if (perception.riskLevel) parts.push('risk=' + perception.riskLevel)
  if (perception.status) parts.push('status=' + perception.status)
  if (perception.packageName || decisionReason.packageName) parts.push('pkg=' + compactRuleBrowseText(perception.packageName || decisionReason.packageName, 80))
  if (perception.activity || decisionReason.activity) parts.push('activity=' + compactRuleBrowseText(perception.activity || decisionReason.activity, 80))
  if (decisionReason.priority) parts.push('priority=' + decisionReason.priority)
  if (decisionReason.matchedKeywords) parts.push('keywords=' + formatRuleBrowseMatchedKeywords(decisionReason.matchedKeywords))
  if (decisionReason.evidenceSummary || perception.evidence) parts.push('evidence=' + formatRuleBrowseEvidence(decisionReason.evidenceSummary || perception.evidence))
  if (perception.actionableElements) parts.push('actionable=' + perception.actionableElements.length)
  if (perception.warnings && perception.warnings.length) parts.push('warnings=' + compactRuleBrowseText(perception.warnings.join(','), 80))
  return parts.join(' / ')
}

function normalizeRuleBrowseGuardPayload (payload) {
  payload = payload || {}
  if (payload.guardResult) return payload
  return { guardResult: payload, action: null, stageId: '', stage: null, perceptionSummary: null }
}

function formatRuleBrowseBounds (bounds) {
  if (!bounds) return ''
  if (typeof bounds.minX === 'number') return '[' + [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].join(',') + ']'
  if (typeof bounds.left === 'number') return '[' + [bounds.left, bounds.top, bounds.right, bounds.bottom].join(',') + ']'
  return compactRuleBrowseText(bounds, 80)
}

function formatRuleBrowseElement (element) {
  if (!element) return ''
  let parts = []
  if (element.type) parts.push(element.type)
  if (element.text) parts.push(compactRuleBrowseText(element.text, 40))
  if (element.taskTitle) parts.push('task=' + compactRuleBrowseText(element.taskTitle, 50))
  if (element.source) parts.push('source=' + element.source)
  if (element.actionability) parts.push('action=' + element.actionability)
  if (element.riskLevel) parts.push('risk=' + element.riskLevel)
  if (element.bounds) parts.push('bounds=' + formatRuleBrowseBounds(element.bounds))
  if (element.center) parts.push('center=(' + element.center.join(',') + ')')
  return parts.join(' ')
}

function formatRuleBrowseGuardLog (payload) {
  payload = normalizeRuleBrowseGuardPayload(payload)
  let guardResult = payload.guardResult || {}
  let action = payload.action || {}
  let args = action.arguments || guardResult.diagnostics && guardResult.diagnostics.arguments || {}
  let diagnostics = guardResult.diagnostics || {}
  let xyText = typeof diagnostics.x === 'number' ? '(' + diagnostics.x + ',' + diagnostics.y + ')' : (typeof args.x === 'number' ? '(' + args.x + ',' + args.y + ')' : '')
  let parts = []
  if (guardResult.allowed) parts.push('通过')
  else parts.push('拒绝：' + compactRuleBrowseText(guardResult.reason || guardResult.risk || '', 80))
  if (guardResult.risk) parts.push('risk=' + guardResult.risk)
  if (xyText) parts.push('xy=' + xyText)
  if (diagnostics.tapBounds) parts.push('bounds=' + formatRuleBrowseBounds(diagnostics.tapBounds))
  if (payload.stageId) parts.push('stage=' + payload.stageId)
  if (action.tool || diagnostics.actionTool) parts.push('tool=' + (action.tool || diagnostics.actionTool))
  if (args.reason) parts.push('reason=' + compactRuleBrowseText(args.reason, 50))
  if (args.__element) parts.push('element=' + formatRuleBrowseElement(args.__element))
  return parts.join(' / ')
}

function invokeRuleBrowseFloatyTool (toolName, args) {
  let result = RuleBrowseToolRegistry.invoke(toolName, args || {})
  if (result && result.success === false) {
    ruleBrowseLogUtils.warnInfo(['规则浏览调试绘图失败：{} {}', toolName, result.error || 'unknown'], true)
  }
  return result
}

function clearRuleBrowseGuardDebug () {
  invokeRuleBrowseFloatyTool('debug.floaty.clear', { drawType: RULE_BROWSE_GUARD_DRAW_TYPE })
}

function showRuleBrowseGuardDebug (payload) {
  payload = normalizeRuleBrowseGuardPayload(payload)
  let guardResult = payload.guardResult || {}
  if (guardResult.allowed || guardResult.risk !== 'coordinate_out_of_bounds') {
    clearRuleBrowseGuardDebug()
    return
  }
  let action = payload.action || {}
  let args = action.arguments || guardResult.diagnostics && guardResult.diagnostics.arguments || {}
  let diagnostics = guardResult.diagnostics || {}
  let tapBounds = diagnostics.tapBounds
  clearRuleBrowseGuardDebug()
  if (tapBounds && typeof tapBounds.minX === 'number') {
    invokeRuleBrowseFloatyTool(
      'debug.floaty.rectangle',
      {
      text: '允许点击范围',
      rect: [tapBounds.minX, tapBounds.minY, tapBounds.maxX - tapBounds.minX, tapBounds.maxY - tapBounds.minY],
      color: '#00FF00',
      drawType: RULE_BROWSE_GUARD_DRAW_TYPE
    }
    )
  }
  let element = args.__element || {}
  let bounds = element.bounds || {}
  if (typeof bounds.left === 'number' && typeof bounds.top === 'number' && typeof bounds.right === 'number' && typeof bounds.bottom === 'number') {
    invokeRuleBrowseFloatyTool(
      'debug.floaty.rectangle',
      {
      text: '识别元素: ' + compactRuleBrowseText((element.type || '') + ' ' + (element.text || ''), 30),
      rect: [bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top],
      color: '#FF9800',
      drawType: RULE_BROWSE_GUARD_DRAW_TYPE
    }
    )
  }
  let x = typeof diagnostics.x === 'number' ? diagnostics.x : args.x
  let y = typeof diagnostics.y === 'number' ? diagnostics.y : args.y
  if (typeof x === 'number' && typeof y === 'number') {
    invokeRuleBrowseFloatyTool('debug.floaty.circle', { text: '点击点: ' + x + ',' + y, x: x, y: y, radius: 12, color: '#F44336', drawType: RULE_BROWSE_GUARD_DRAW_TYPE })
  }
  invokeRuleBrowseFloatyTool('debug.floaty.text', { text: 'Guard拒绝: 坐标超出允许范围', x: 80, y: 120, color: '#F44336', textSize: 30, drawType: RULE_BROWSE_GUARD_DRAW_TYPE })
}

function startRuleBrowseTask () {
  if (ruleBrowseContext.state === RULE_BROWSE_STATE.RUNNING || ruleBrowseContext.state === RULE_BROWSE_STATE.PAUSED || ruleBrowseContext.state === RULE_BROWSE_STATE.STARTING) {
    pushRuleBrowseEvent('ruleBrowse:duplicateStart', '重复开始', '规则浏览任务正在执行中，请勿重复开始', RULE_BROWSE_LOG_COLOR.WARNING, 'warn', 'duplicateStart')
    return false
  }
  ruleBrowseContext.state = RULE_BROWSE_STATE.STARTING
  updateRuleBrowseButtons()

  let profile = RuleBrowseTaskRegistry.get(ruleBrowseTaskId)
  if (!profile) {
    ruleBrowseContext.state = ruleBrowseExecuteByTimeTask ? RULE_BROWSE_STATE.FAILED : RULE_BROWSE_STATE.IDLE
    updateRuleBrowseButtons()
    updateRuleBrowseStatus('failure', '规则浏览任务启动失败', '未加载到 ' + ruleBrowseTaskId + ' profile', 'flash_once', RULE_BROWSE_LOG_COLOR.FAILURE)
    toastLog('未加载到 ' + ruleBrowseTaskId + ' profile')
    return false
  }
  let profileTitle = getRuleBrowseProfileTitle(profile)

  let controller = createRuleBrowseController()
  ruleBrowseContext.controller = controller
  ruleBrowseContext.startedAt = new Date().getTime()
  ruleBrowseContext.maxRuntimeMs = getRuleBrowseMaxRuntimeMs()
  ruleBrowseContext.state = RULE_BROWSE_STATE.RUNNING
  updateRuleBrowseButtons()
  updateRuleBrowseStatus('waiting', '规则浏览任务运行中', profileTitle, 'breathe', RULE_BROWSE_LOG_COLOR.ROUND)
  pushRuleBrowseEvent('ruleBrowse:start', '启动任务', profileTitle, RULE_BROWSE_LOG_COLOR.ROUND, 'info', 'start')

  ruleBrowseContext.workerThread = threads.start(function () {
    try {
      runRuleBrowseTask(profile, controller)
    } catch (e) {
      ruleBrowseContext.state = RULE_BROWSE_STATE.FAILED
      ruleBrowseLogUtils.errorInfo(['规则浏览任务列表异常：{}', e.message], true)
      ruleBrowseCommonFunctions.printExceptionStack(e)
    } finally {
      if (ruleBrowseContext.state !== RULE_BROWSE_STATE.EXITING) {
        ruleBrowseContext.controller = null
        ruleBrowseContext.workerThread = null
        updateRuleBrowseButtons()
      }
    }
  })
  return true
}

function togglePauseRuleBrowseTask () {
  if (!ruleBrowseContext.controller || (ruleBrowseContext.state !== RULE_BROWSE_STATE.RUNNING && ruleBrowseContext.state !== RULE_BROWSE_STATE.PAUSED)) {
    pushRuleBrowseEvent('ruleBrowse:noRunningTask', '无法暂停', '当前没有运行中的规则浏览任务', RULE_BROWSE_LOG_COLOR.WARNING, 'warn', 'noRunningTask')
    return
  }
  if (ruleBrowseContext.state === RULE_BROWSE_STATE.RUNNING) {
    ruleBrowseContext.controller.paused = true
    ruleBrowseContext.state = RULE_BROWSE_STATE.PAUSED
    updateRuleBrowseStatus('paused', '规则浏览任务已暂停', '点击继续任务后恢复执行', 'none', RULE_BROWSE_LOG_COLOR.WARNING)
    pushRuleBrowseEvent('ruleBrowse:pause', '暂停任务', '等待用户继续', RULE_BROWSE_LOG_COLOR.WARNING, 'warn', 'pause')
  } else {
    ruleBrowseContext.controller.paused = false
    ruleBrowseContext.state = RULE_BROWSE_STATE.RUNNING
    updateRuleBrowseStatus('executing', '规则浏览任务继续执行', '恢复执行', 'bar', RULE_BROWSE_LOG_COLOR.ACTION)
    pushRuleBrowseEvent('ruleBrowse:resume', '继续任务', '恢复执行', RULE_BROWSE_LOG_COLOR.ACTION, 'info', 'resume')
  }
  updateRuleBrowseButtons()
}

function requestRuleBrowseExit () {
  ruleBrowseContext.state = RULE_BROWSE_STATE.EXITING
  if (ruleBrowseContext.controller) {
    ruleBrowseContext.controller.cancelled = true
    ruleBrowseContext.controller.paused = false
  }
  updateRuleBrowseStatus('failure', '规则浏览任务列表退出', '用户请求退出', 'flash_once', RULE_BROWSE_LOG_COLOR.FAILURE)
  pushRuleBrowseEvent('ruleBrowse:exit', '退出脚本', '用户请求退出', RULE_BROWSE_LOG_COLOR.FAILURE, 'warn', 'exit')
  exit()
}

function createRuleBrowseController () {
  return {
    paused: false,
    cancelled: false,
    isCancelled: function () {
      return this.cancelled || ruleBrowseContext.state === RULE_BROWSE_STATE.EXITING
    },
    waitIfPaused: function () {
      while (this.paused && !this.cancelled && ruleBrowseContext.state !== RULE_BROWSE_STATE.EXITING) {
        sleep(300)
      }
    },
    onObservation: function (observation) {
      let detail = summarizeRuleBrowseObservation(observation)
      updateRuleBrowseStatus('observing', '规则观察中', detail, 'breathe', RULE_BROWSE_LOG_COLOR.OBSERVATION)
      replaceRuleBrowseEvent('ruleBrowse:observation', '观察', detail, RULE_BROWSE_LOG_COLOR.OBSERVATION, 'info', 'observation')
    },
    onHybridPerception: function (observation) {
      let perception = observation && (observation.perception || observation.localPerception || observation.vlmPerception)
      let detail = formatRuleBrowsePerception(perception, observation)
      updateRuleBrowseStatus('observing', '规则感知中', perception && perception.pageType || 'unknown', 'breathe', RULE_BROWSE_LOG_COLOR.OBSERVATION)
      replaceRuleBrowseEvent('ruleBrowse:perception', '感知', detail, RULE_BROWSE_LOG_COLOR.OBSERVATION, 'info', 'hybridPerception')
    },
    onHybridGuard: function (payload) {
      let normalizedPayload = normalizeRuleBrowseGuardPayload(payload)
      let guardResult = normalizedPayload.guardResult || {}
      let allowed = guardResult.allowed
      let detail = formatRuleBrowseGuardLog(normalizedPayload)
      pushRuleBrowseEvent(
        'ruleBrowse:guard:' + new Date().getTime(),
        '守卫',
        detail,
        allowed ? RULE_BROWSE_LOG_COLOR.FINISH : RULE_BROWSE_LOG_COLOR.WARNING,
        allowed ? 'success' : 'warn',
        'hybridGuard'
      )
      if (!allowed) {
        updateRuleBrowseStatus('failure', '守卫拒绝动作', compactRuleBrowseText(guardResult.reason || guardResult.risk, 100), 'flash_once', RULE_BROWSE_LOG_COLOR.WARNING)
      }
      showRuleBrowseGuardDebug(normalizedPayload)
    },
    onHybridRecovery: function (recovery) {
      let failed = recovery && recovery.success === false
      let detail = formatRuleBrowseRecoveryLog(recovery)
      updateRuleBrowseStatus(
        failed ? 'failure' : 'recovering',
        failed ? '恢复失败' : '恢复中',
        detail,
        failed ? 'flash_once' : 'spin',
        failed ? RULE_BROWSE_LOG_COLOR.FAILURE : RULE_BROWSE_LOG_COLOR.WARNING
      )
      pushRuleBrowseEvent(
        'ruleBrowse:recovery:' + new Date().getTime(),
        '恢复',
        detail,
        failed ? RULE_BROWSE_LOG_COLOR.FAILURE : RULE_BROWSE_LOG_COLOR.WARNING,
        failed ? 'error' : 'warn',
        'hybridRecovery'
      )
    },
    onToolInvoke: function (action) {
      let detail = formatRuleBrowseAction(action)
      updateRuleBrowseStatus('executing', '执行规则动作', detail, 'bar', RULE_BROWSE_LOG_COLOR.ACTION)
      pushRuleBrowseEvent('ruleBrowse:toolInvoke:' + new Date().getTime(), '执行', detail, RULE_BROWSE_LOG_COLOR.ACTION, 'info', 'toolInvoke')
    },
    onToolResult: function (payload) {
      let action = payload && payload.action
      let result = payload && payload.result
      let success = result && result.success
      let detail = formatRuleBrowseResult(action, result)
      updateRuleBrowseStatus(
        success ? 'waiting' : 'failure',
        success ? '执行完成，等待下一步' : '执行失败',
        detail,
        success ? 'breathe' : 'flash_once',
        success ? RULE_BROWSE_LOG_COLOR.FINISH : RULE_BROWSE_LOG_COLOR.FAILURE
      )
      pushRuleBrowseEvent(
        'ruleBrowse:toolResult:' + new Date().getTime(),
        '结果',
        detail,
        success ? RULE_BROWSE_LOG_COLOR.FINISH : RULE_BROWSE_LOG_COLOR.FAILURE,
        success ? 'success' : 'error',
        'toolResult'
      )
    },
    onHybridStageChange: function (payload) {
      let detail = compactRuleBrowseText(payload && payload.stageId || '', 80)
      updateRuleBrowseStatus('waiting', '规则阶段切换', detail, 'breathe', RULE_BROWSE_LOG_COLOR.ROUND)
      replaceRuleBrowseEvent('ruleBrowse:stage', '阶段', detail, RULE_BROWSE_LOG_COLOR.ROUND, 'info', 'hybridStage')
    }
  }
}

function runRuleBrowseTask (profile, controller) {
  let runner = new BrowseTaskList.Runner({
    profile: profile,
    controller: controller
  })
  let result = runner.run({
    profile: profile,
    controller: controller,
    observeArgs: profile.observe || {}
  })
  ruleBrowseContext.state = result.success ? RULE_BROWSE_STATE.FINISHED : RULE_BROWSE_STATE.FAILED
  finishRuleBrowseStatus(result)
  pushRuleBrowseEvent(
    'ruleBrowse:finish',
    '规则 Runner 执行结果',
    formatRuleBrowseFinishResult(result),
    result.success ? RULE_BROWSE_LOG_COLOR.FINISH : RULE_BROWSE_LOG_COLOR.FAILURE,
    result.success ? 'success' : 'error',
    'finish'
  )
  if (result.cancelled) toastLog('规则浏览任务列表已取消')
  else if (result.success) toastLog('规则浏览任务列表完成：' + (result.message || 'success'))
  else toastLog('规则浏览任务列表失败：' + (result.message || 'failed'))
}

function updateRuleBrowseButtons () {
  ui.run(function () {
    if (!ruleBrowseWindow || !ruleBrowseWindow.start || !ruleBrowseWindow.pause) {
      return
    }
    if (ruleBrowseContext.state === RULE_BROWSE_STATE.RUNNING) {
      ruleBrowseWindow.start.setText('运行中')
      ruleBrowseWindow.pause.setText('暂停任务')
      changeRuleBrowseButtonStyle('start', null, '#9E9E9E')
      changeRuleBrowseButtonStyle('pause', null, '#FF9800')
    } else if (ruleBrowseContext.state === RULE_BROWSE_STATE.PAUSED) {
      ruleBrowseWindow.start.setText('运行中')
      ruleBrowseWindow.pause.setText('继续任务')
      changeRuleBrowseButtonStyle('start', null, '#9E9E9E')
      changeRuleBrowseButtonStyle('pause', null, '#3FBE7B')
    } else if (ruleBrowseContext.state === RULE_BROWSE_STATE.STARTING) {
      ruleBrowseWindow.start.setText('准备中')
      ruleBrowseWindow.pause.setText('暂停任务')
      changeRuleBrowseButtonStyle('start', null, '#9E9E9E')
      changeRuleBrowseButtonStyle('pause', null, '#607D8B')
    } else {
      ruleBrowseWindow.start.setText('开始任务')
      ruleBrowseWindow.pause.setText('暂停任务')
      changeRuleBrowseButtonStyle('start', null, '#3FBE7B')
      changeRuleBrowseButtonStyle('pause', null, '#607D8B')
    }
  })
}

function setRuleBrowseButtonStyle (btnId, color, rippleColor) {
  let shapeDrawable = new GradientDrawable()
  shapeDrawable.setShape(GradientDrawable.RECTANGLE)
  let radius = util.java.array('float', 8)
  for (let i = 0; i < 8; i++) {
    radius[i] = 20
  }
  shapeDrawable.setCornerRadii(radius)
  shapeDrawable.setColor(colors.parseColor(color || '#3FBE7B'))
  shapeDrawable.setPadding(10, 10, 10, 10)
  ruleBrowseContext.btnDrawables[btnId] = shapeDrawable
  let btn = ruleBrowseWindow[btnId]
  btn.setShadowLayer(10, 5, 5, colors.parseColor('#888888'))
  btn.setBackground(new RippleDrawable(ColorStateList.valueOf(colors.parseColor(rippleColor || '#27985C')), shapeDrawable, null))
}

function changeRuleBrowseButtonStyle (btnId, handler, color, storkColor) {
  let drawable = ruleBrowseContext.btnDrawables[btnId]
  if (!drawable) {
    return
  }
  handler = handler || function (shapeDrawable) {
    color && shapeDrawable.setColor(colors.parseColor(color))
    storkColor && shapeDrawable.setStroke(5, colors.parseColor(storkColor))
  }
  handler(drawable)
}
