let magicSeaRuleBrowseConfig = require('../config.js')(runtime, global).config
magicSeaRuleBrowseConfig.buddha_like_mode = false
magicSeaRuleBrowseConfig.not_lingering_float_window = true

let magicSeaRuleBrowseSingletonRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let magicSeaRuleBrowseLogUtils = magicSeaRuleBrowseSingletonRequire('LogUtils')
let magicSeaRuleBrowseCommonFunctions = magicSeaRuleBrowseSingletonRequire('CommonFunction')
let magicSeaRuleBrowseRunningQueueDispatcher = magicSeaRuleBrowseSingletonRequire('RunningQueueDispatcher')
let magicSeaRuleBrowseLogFloaty = magicSeaRuleBrowseSingletonRequire('LogFloaty')
let magicSeaRuleBrowseAutomator = magicSeaRuleBrowseSingletonRequire('Automator')
let MagicSeaRuleBrowseTouchController = require('../lib/TouchController.js')
let BrowseTaskList = require('../lib/agent/rule/BrowseTaskList.js')
let MagicSeaRuleBrowseTaskRegistry = new BrowseTaskList.Registry()
let MagicSeaRuleBrowseToolRegistry = require('../lib/mcp/ToolRegistry.js')
let magicSeaRuleBrowseUnlocker = require('../lib/Unlock.js')
let magicSeaRuleBrowseExecuteArguments = magicSeaRuleBrowseConfig.parseExecArgv ? magicSeaRuleBrowseConfig.parseExecArgv() : {}
let magicSeaRuleBrowseEngineArgv = typeof engines !== 'undefined' && engines.myEngine ? engines.myEngine().execArgv || {} : {}
let magicSeaRuleBrowseExecuteByTimeTask = !!(magicSeaRuleBrowseEngineArgv.intent || magicSeaRuleBrowseExecuteArguments.executeByDispatcher)
let magicSeaRuleBrowseTaskId = getMagicSeaRuleBrowseTaskId()

magicSeaRuleBrowseLogFloaty.fontSize = 30
magicSeaRuleBrowseLogUtils.logInfo('======神奇海洋规则浏览加入任务队列======')
magicSeaRuleBrowseRunningQueueDispatcher.addRunningTask()

let MAGIC_SEA_RULE_BROWSE_STATE = {
  IDLE: 'IDLE',
  STARTING: 'STARTING',
  RUNNING: 'RUNNING',
  PAUSED: 'PAUSED',
  FINISHED: 'FINISHED',
  FAILED: 'FAILED',
  EXITING: 'EXITING'
}
let MAGIC_SEA_RULE_BROWSE_GUARD_DRAW_TYPE = 'rule_browse_guard_debug'
let MAGIC_SEA_RULE_BROWSE_LOG_COLOR = {
  ROUND: '#00BCD4',
  OBSERVATION: '#9E9E9E',
  ACTION: '#4CAF50',
  FINISH: '#3FBE7B',
  WARNING: '#FF9800',
  FAILURE: '#F44336'
}

let magicSeaRuleBrowseContext = {
  controller: null,
  workerThread: null,
  btnDrawables: {},
  clickExecuting: false,
  lastLogType: '',
  startedAt: 0,
  maxRuntimeMs: 0,
  state: MAGIC_SEA_RULE_BROWSE_STATE.IDLE
}

magicSeaRuleBrowseCommonFunctions.registerOnEngineRemoved(function () {
  magicSeaRuleBrowseContext.state = MAGIC_SEA_RULE_BROWSE_STATE.EXITING
  if (magicSeaRuleBrowseContext.controller) {
    magicSeaRuleBrowseContext.controller.cancelled = true
    magicSeaRuleBrowseContext.controller.paused = false
  }
  try {
    clearMagicSeaRuleBrowseGuardDebug()
  } catch (e) {
    magicSeaRuleBrowseLogUtils.warnInfo(['神奇海洋规则浏览 Guard 清理异常：{}', e.message || e], true)
  }
  try {
    magicSeaRuleBrowseConfig.resetBrightness && magicSeaRuleBrowseConfig.resetBrightness()
  } catch (e) {
    magicSeaRuleBrowseLogUtils.warnInfo(['神奇海洋规则浏览亮度重置异常：{}', e.message || e], true)
  }
  if (magicSeaRuleBrowseExecuteByTimeTask && magicSeaRuleBrowseConfig.auto_lock === true) {
    try {
      if (magicSeaRuleBrowseUnlocker.needRelock() === true) {
        magicSeaRuleBrowseLogUtils.debugInfo('神奇海洋规则浏览自动模式重新锁定屏幕')
        magicSeaRuleBrowseAutomator.lockScreen()
      }
    } catch (e) {
      magicSeaRuleBrowseLogUtils.warnInfo(['神奇海洋规则浏览重新锁屏失败：{}', e.message || e], true)
    }
  }
  magicSeaRuleBrowseLogUtils.debugInfo('神奇海洋规则浏览移除运行中任务')
  magicSeaRuleBrowseRunningQueueDispatcher.removeRunningTask(true, magicSeaRuleBrowseExecuteByTimeTask, function () {
    if (magicSeaRuleBrowseExecuteByTimeTask) {
      try {
        magicSeaRuleBrowseUnlocker.saveNeedRelock()
      } catch (e) {
        magicSeaRuleBrowseLogUtils.warnInfo(['神奇海洋规则浏览保存重锁状态失败：{}', e.message || e], true)
      }
    }
    magicSeaRuleBrowseConfig.isRunning = false
  })
}, 'magic-sea-rule-runner')

if (magicSeaRuleBrowseExecuteByTimeTask) {
  try {
    magicSeaRuleBrowseUnlocker.exec()
  } catch (e) {
    if (/无障碍/.test(e + '')) {
      magicSeaRuleBrowseCommonFunctions.disableAccessibilityAndRestart()
    }
    if (!magicSeaRuleBrowseConfig.forceStop) {
      magicSeaRuleBrowseLogUtils.errorInfo('神奇海洋规则浏览解锁异常，三分钟后重新开始：' + e)
      magicSeaRuleBrowseCommonFunctions.printExceptionStack(e)
      magicSeaRuleBrowseCommonFunctions.setUpAutoStart(3)
      magicSeaRuleBrowseRunningQueueDispatcher.removeRunningTask()
      exit()
    }
  }
}

if (!magicSeaRuleBrowseCommonFunctions.ensureAccessibilityEnabled()) {
  magicSeaRuleBrowseLogUtils.errorInfo('获取无障碍权限失败')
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

let magicSeaRuleBrowseThreadPool = new ThreadPoolExecutor(2, 2, 60, TimeUnit.SECONDS, new LinkedBlockingQueue(16),
  new ThreadFactory({
    newThread: function (runnable) {
      let thread = Executors.defaultThreadFactory().newThread(runnable)
      thread.setName('rule-browse-' + thread.getName())
      return thread
    }
  })
)

let magicSeaRuleBrowseButtons = [
  {
    id: 'start',
    text: '开始任务',
    onClick: function () {
      startMagicSeaRuleBrowseTask()
    }
  },
  {
    id: 'pause',
    text: '暂停任务',
    color: '#607D8B',
    rippleColor: '#455A64',
    onClick: function () {
      togglePauseMagicSeaRuleBrowseTask()
    }
  },
  {
    id: 'exit',
    color: '#EB393C',
    rippleColor: '#C2292C',
    text: '退出脚本',
    onClick: function () {
      requestMagicSeaRuleBrowseExit()
    }
  }
]

let magicSeaRuleBrowseWindow = floaty.rawWindow(
  `<horizontal>
    <vertical padding="1">
   ${magicSeaRuleBrowseButtons.map(btn => {
     return `<vertical marginTop="5" marginBottom="5"><button id="${btn.id}" text="${btn.text}" textSize="${btn.textSize ? btn.textSize : 12}sp" w="*" h="30" /></vertical>`
   }).join('\n')
  }</vertical>
  </horizontal>`)

ui.run(function () {
  magicSeaRuleBrowseWindow.setPosition(magicSeaRuleBrowseConfig.device_width * 0.1, magicSeaRuleBrowseConfig.device_height * 0.5)
})

magicSeaRuleBrowseButtons.forEach(function (btn) {
  ui.run(function () {
    setMagicSeaRuleBrowseButtonStyle(btn.id, btn.color, btn.rippleColor)
  })
  if (btn.onClick) {
    magicSeaRuleBrowseWindow[btn.id].on('click', function () {
      if (magicSeaRuleBrowseContext.clickExecuting) {
        magicSeaRuleBrowseThreadPool.execute(function () {
          pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:clickBusy', '点击执行中', '请稍等', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.WARNING, 'warn', 'clickBusy')
        })
        return
      }
      magicSeaRuleBrowseContext.clickExecuting = true
      magicSeaRuleBrowseThreadPool.execute(function () {
        try {
          btn.onClick()
        } catch (e) {
          magicSeaRuleBrowseLogUtils.errorInfo(['神奇海洋规则浏览按钮执行异常：{}', e.message], true)
          magicSeaRuleBrowseCommonFunctions.printExceptionStack(e)
        } finally {
          magicSeaRuleBrowseContext.clickExecuting = false
        }
      })
    })
  }
})

magicSeaRuleBrowseWindow.exit.setOnTouchListener(new MagicSeaRuleBrowseTouchController(magicSeaRuleBrowseWindow, function () {
  requestMagicSeaRuleBrowseExit()
}, function () {
  changeMagicSeaRuleBrowseButtonStyle('exit', null, '#FF753A', '#FFE13A')
}, function () {
  changeMagicSeaRuleBrowseButtonStyle('exit', function (drawable) {
    drawable.setColor(colors.parseColor('#EB393C'))
    drawable.setStroke(0, colors.parseColor('#3FBE7B'))
  })
}).createListener())

updateMagicSeaRuleBrowseStatus('waiting', '神奇海洋规则浏览已启动', '请先打开神奇海洋任务列表页面，再点击开始任务', 'breathe', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ROUND)
pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:ready', '等待开始', '请先打开神奇海洋任务列表页面，再点击开始任务', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ROUND, 'info', 'ready')
setInterval(function () {
  magicSeaRuleBrowseRunningQueueDispatcher.renewalRunningTask()
}, 60000)

setInterval(function () {
  checkMagicSeaRuleBrowseMaxRuntime()
}, 1000)

if (magicSeaRuleBrowseExecuteByTimeTask) {
  magicSeaRuleBrowseThreadPool.execute(function () {
    runMagicSeaRuleBrowseAutoMode()
  })
}

function isValidMagicSeaRuleBrowseTaskId (taskId) {
  return typeof taskId === 'string' && /^[A-Za-z0-9_-]+$/.test(taskId)
}

function getMagicSeaRuleBrowseTaskId () {
  let candidateTaskId = magicSeaRuleBrowseExecuteArguments.taskId || magicSeaRuleBrowseEngineArgv.taskId || magicSeaRuleBrowseConfig.rule_browse_task_id || 'magic_sea'
  if (isValidMagicSeaRuleBrowseTaskId(candidateTaskId)) return candidateTaskId
  magicSeaRuleBrowseLogUtils.warnInfo(['神奇海洋规则浏览 taskId 非法，已回退默认 Profile：{}', candidateTaskId], true)
  return 'magic_sea'
}

function getMagicSeaRuleBrowseProfileTitle (profile) {
  if (!profile) return magicSeaRuleBrowseTaskId || 'unknown'
  return profile.name ? profile.name + ' [' + (profile.taskId || magicSeaRuleBrowseTaskId) + ']' : (profile.taskId || magicSeaRuleBrowseTaskId)
}

function isMagicSeaRuleBrowseAutoModeRunning () {
  return magicSeaRuleBrowseContext.state === MAGIC_SEA_RULE_BROWSE_STATE.STARTING ||
    magicSeaRuleBrowseContext.state === MAGIC_SEA_RULE_BROWSE_STATE.RUNNING ||
    magicSeaRuleBrowseContext.state === MAGIC_SEA_RULE_BROWSE_STATE.PAUSED
}

function getMagicSeaRuleBrowseMaxRuntimeMs () {
  let executeArguments = magicSeaRuleBrowseExecuteArguments || {}
  let configMinutes = Number(executeArguments.maxRuntimeMinutes || magicSeaRuleBrowseConfig.rule_browse_max_runtime_minutes || 30)
  if (!configMinutes || configMinutes < 1) configMinutes = 30
  return configMinutes * 60 * 1000
}

function handleMagicSeaRuleBrowseMaxRuntimeExceeded (maxRuntimeMs) {
  if (magicSeaRuleBrowseContext.controller) {
    magicSeaRuleBrowseContext.controller.cancelled = true
    magicSeaRuleBrowseContext.controller.paused = false
  }
  magicSeaRuleBrowseContext.state = MAGIC_SEA_RULE_BROWSE_STATE.FAILED
  updateMagicSeaRuleBrowseButtons()
  updateMagicSeaRuleBrowseStatus('failure', '神奇海洋规则浏览任务超时', '超过最大运行时间：' + Math.floor(maxRuntimeMs / 60000) + '分钟', 'flash_once', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE)
  pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:maxRuntimeExceeded', '最大运行时间超限', '准备退出脚本', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE, 'error', 'maxRuntimeExceeded')
}

function checkMagicSeaRuleBrowseMaxRuntime () {
  if (!isMagicSeaRuleBrowseAutoModeRunning()) return
  if (!magicSeaRuleBrowseContext.startedAt || !magicSeaRuleBrowseContext.maxRuntimeMs) return
  if (new Date().getTime() - magicSeaRuleBrowseContext.startedAt < magicSeaRuleBrowseContext.maxRuntimeMs) return
  handleMagicSeaRuleBrowseMaxRuntimeExceeded(magicSeaRuleBrowseContext.maxRuntimeMs)
  exit()
}

function countdownMagicSeaRuleBrowseAutoExit (seconds) {
  let limit = seconds || 5
  while (limit > 0) {
    updateMagicSeaRuleBrowseStatus('waiting', '神奇海洋规则浏览任务完成', '将在' + limit + '秒后自动退出', 'none', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FINISH)
    try {
      ui.run(function () {
        magicSeaRuleBrowseWindow.start.setText('退出' + limit + 's')
      })
    } catch (e) {}
    sleep(1000)
    limit--
  }
}

function runMagicSeaRuleBrowseAutoMode () {
  updateMagicSeaRuleBrowseStatus('waiting', '神奇海洋规则浏览定时任务自动执行', '准备启动 ' + magicSeaRuleBrowseTaskId, 'breathe', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ROUND)
  pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:autoStart', '自动启动', '定时/调度模式', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ROUND, 'info', 'autoStart')
  let started = startMagicSeaRuleBrowseTask()
  if (!started) {
    magicSeaRuleBrowseContext.state = MAGIC_SEA_RULE_BROWSE_STATE.FAILED
    updateMagicSeaRuleBrowseStatus('failure', '神奇海洋规则浏览自动启动失败', '任务未进入运行状态', 'flash_once', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE)
    pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:autoStartFailed', '自动启动失败', '任务未进入运行状态', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE, 'error', 'autoStartFailed')
    countdownMagicSeaRuleBrowseAutoExit(5)
    exit()
    return
  }
  while (isMagicSeaRuleBrowseAutoModeRunning()) {
    checkMagicSeaRuleBrowseMaxRuntime()
    sleep(1000)
  }
  countdownMagicSeaRuleBrowseAutoExit(5)
  exit()
}

function compactMagicSeaRuleBrowseText (value, maxLength) {
  if (value === null || typeof value === 'undefined') return ''
  let text = typeof value === 'string' ? value : JSON.stringify(value)
  text = text.replace(/\s+/g, ' ').trim()
  maxLength = maxLength || 120
  return text.length <= maxLength ? text : text.substring(0, maxLength - 3) + '...'
}

function updateMagicSeaRuleBrowseStatus (status, title, detail, animation, color) {
  if (magicSeaRuleBrowseLogFloaty.updateStatus) {
    magicSeaRuleBrowseLogFloaty.updateStatus({
      category: 'magicSeaRuleBrowse',
      replaceKey: 'magicSeaRuleBrowse:status',
      status: status,
      title: title,
      detail: compactMagicSeaRuleBrowseText(detail, 120),
      animation: animation,
      color: color,
      sticky: true,
      compact: true
    })
    return
  }
  magicSeaRuleBrowseLogFloaty.pushLog(title + (detail ? '：' + compactMagicSeaRuleBrowseText(detail, 120) : ''), color)
}

function finishMagicSeaRuleBrowseStatus (result) {
  let success = result && result.success
  let cancelled = result && result.cancelled
  let status = cancelled ? 'paused' : (success ? 'success' : 'failure')
  let title = cancelled ? '神奇海洋规则浏览任务已取消' : (success ? '神奇海洋规则浏览任务完成' : '神奇海洋规则浏览任务失败')
  let detail = formatMagicSeaRuleBrowseFinishResult(result)
  let color = cancelled ? MAGIC_SEA_RULE_BROWSE_LOG_COLOR.WARNING : (success ? MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FINISH : MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE)
  if (magicSeaRuleBrowseLogFloaty.finishStatus) {
    magicSeaRuleBrowseLogFloaty.finishStatus({ category: 'magicSeaRuleBrowse', replaceKey: 'magicSeaRuleBrowse:status', status: status, title: title, detail: detail, color: color })
    return
  }
  updateMagicSeaRuleBrowseStatus(status, title, detail, status === 'failure' ? 'flash_once' : 'none', color)
}

function pushMagicSeaRuleBrowseEvent (replaceKey, title, detail, color, level, type) {
  magicSeaRuleBrowseContext.lastLogType = type || ''
  if (magicSeaRuleBrowseLogFloaty.pushStructuredLog) {
    magicSeaRuleBrowseLogFloaty.pushStructuredLog({
      category: 'magicSeaRuleBrowse',
      replaceKey: replaceKey,
      title: title,
      detail: compactMagicSeaRuleBrowseText(detail, 140),
      color: color,
      level: level || 'info',
      compact: true
    })
    return
  }
  magicSeaRuleBrowseLogFloaty.pushLog('[' + title + '] ' + compactMagicSeaRuleBrowseText(detail, 140), color)
}

function replaceMagicSeaRuleBrowseEvent (replaceKey, title, detail, color, level, type) {
  magicSeaRuleBrowseContext.lastLogType = type || ''
  if (magicSeaRuleBrowseLogFloaty.replaceLogByKey) {
    magicSeaRuleBrowseLogFloaty.replaceLogByKey(replaceKey, {
      category: 'magicSeaRuleBrowse',
      replaceKey: replaceKey,
      title: title,
      detail: compactMagicSeaRuleBrowseText(detail, 140),
      color: color,
      level: level || 'info',
      compact: true
    })
    return
  }
  magicSeaRuleBrowseLogFloaty.pushLog('[' + title + '] ' + compactMagicSeaRuleBrowseText(detail, 140), color)
}

function formatMagicSeaRuleBrowseRecoveryLog (recovery) {
  let intent = recovery && recovery.recoveryIntent || {}
  let action = recovery && recovery.action && recovery.action.tool || 'none'
  return (intent.type || 'recover') + ' / action=' + action + ' / ' + compactMagicSeaRuleBrowseText(intent.reason || recovery && recovery.error || '', 100)
}

function formatMagicSeaRuleBrowseAction (action) {
  if (!action) return '未知工具'
  let argsSummary = summarizeMagicSeaRuleBrowseActionArgs(action.arguments || {})
  return action.tool + (argsSummary ? ' / ' + argsSummary : '')
}

function summarizeMagicSeaRuleBrowseActionArgs (args) {
  args = args || {}
  let parts = []
  if (typeof args.x !== 'undefined' && typeof args.y !== 'undefined') parts.push('坐标=' + args.x + ',' + args.y)
  if (args.text) parts.push('文本=' + compactMagicSeaRuleBrowseText(args.text, 30))
  if (args.textAny) parts.push('文本候选=' + compactMagicSeaRuleBrowseText(Array.isArray(args.textAny) ? args.textAny.join('|') : args.textAny, 40))
  if (args.taskTitle) parts.push('任务=' + compactMagicSeaRuleBrowseText(args.taskTitle, 50))
  if (args.reason) parts.push('原因=' + compactMagicSeaRuleBrowseText(args.reason, 60))
  if (args.duration) parts.push('等待=' + args.duration + 'ms')
  if (args.maxBack) parts.push('最多返回=' + args.maxBack)
  if (args.interval) parts.push('间隔=' + args.interval + 'ms')
  if (args.rewardRegex) parts.push('奖励匹配=' + compactMagicSeaRuleBrowseText(args.rewardRegex, 40))
  if (args.retry) parts.push('重试=' + args.retry)
  if (args.__element) parts.push('元素=' + formatMagicSeaRuleBrowseElement(args.__element))
  if (parts.length > 0) return parts.join(' / ')
  return summarizeMagicSeaRuleBrowseObjectKeys(args, 4)
}

function summarizeMagicSeaRuleBrowseResultData (data) {
  if (!data) return ''
  if (typeof data === 'string') return compactMagicSeaRuleBrowseText(data, 80)
  let parts = []
  if (typeof data.clicked !== 'undefined') parts.push('clicked=' + data.clicked)
  if (typeof data.found !== 'undefined') parts.push('found=' + data.found)
  if (typeof data.duration !== 'undefined') parts.push('duration=' + data.duration + 'ms')
  if (data.text) parts.push('text=' + compactMagicSeaRuleBrowseText(data.text, 40))
  if (data.ocrText) parts.push('ocr=' + compactMagicSeaRuleBrowseText(data.ocrText, 40))
  if (data.pageType) parts.push('page=' + data.pageType)
  if (data.certainty) parts.push('certainty=' + data.certainty)
  if (data.actionableElements) parts.push('actionable=' + data.actionableElements.length)
  if (data.visibleElements) parts.push('elements=' + data.visibleElements.length)
  if (parts.length > 0) return parts.join(' / ')
  return summarizeMagicSeaRuleBrowseObjectKeys(data, 5)
}

function summarizeMagicSeaRuleBrowseObservation (observation) {
  if (!observation) return '无观察结果'
  let perception = observation.perception || observation.localPerception || observation.vlmPerception || observation.stateObserve || {}
  let summary = formatMagicSeaRuleBrowsePerception(perception, observation)
  return summary || summarizeMagicSeaRuleBrowseObjectKeys(observation, 5)
}

function summarizeMagicSeaRuleBrowseObjectKeys (value, limit) {
  if (!value || typeof value !== 'object') return compactMagicSeaRuleBrowseText(value, 80)
  let keys = Object.keys(value)
  if (keys.length === 0) return ''
  let parts = []
  limit = limit || 4
  for (let i = 0; i < keys.length && i < limit; i++) {
    let key = keys[i]
    let item = value[key]
    if (Array.isArray(item)) parts.push(key + '[' + item.length + ']')
    else if (item && typeof item === 'object') parts.push(key + '{...}')
    else parts.push(key + '=' + compactMagicSeaRuleBrowseText(item, 30))
  }
  if (keys.length > limit) parts.push('+' + (keys.length - limit))
  return parts.join(' / ')
}

function formatMagicSeaRuleBrowseResult (action, result) {
  let toolName = action && action.tool || '未知工具'
  if (!result) return toolName + ' 无结果'
  if (result.success) {
    let dataSummary = summarizeMagicSeaRuleBrowseResultData(result.data)
    return toolName + ' 成功' + (dataSummary ? ' / ' + dataSummary : '')
  }
  return toolName + ' 失败：' + compactMagicSeaRuleBrowseText(result.error || result.message || summarizeMagicSeaRuleBrowseResultData(result.data), 100)
}

function formatMagicSeaRuleBrowseFinishResult (result) {
  let parts = []
  parts.push(result && result.success ? '成功' : '失败')
  if (result && result.cancelled) parts.push('已取消')
  if (result && result.message) parts.push(compactMagicSeaRuleBrowseText(result.message, 80))
  if (typeof (result && result.rounds) !== 'undefined') parts.push('轮次=' + result.rounds)
  return parts.join(' / ')
}

function formatMagicSeaRuleBrowseMatchedKeywords (matchedKeywords) {
  matchedKeywords = matchedKeywords || {}
  let parts = []
  Object.keys(matchedKeywords).forEach(function (field) {
    let keywords = matchedKeywords[field]
    if (keywords && keywords.length) parts.push(field + ':' + keywords.join('|'))
  })
  return compactMagicSeaRuleBrowseText(parts.join(';'), 120)
}

function formatMagicSeaRuleBrowseEvidence (evidence) {
  let parts = []
  ;(evidence || []).slice(0, 6).forEach(function (item) {
    item = item || {}
    parts.push(compactMagicSeaRuleBrowseText([item.type || '', item.source || '', item.field || '', item.keyword || ''].join('/') + '->' + (item.pageType || ''), 50))
  })
  return compactMagicSeaRuleBrowseText(parts.join(';'), 160)
}

function formatMagicSeaRuleBrowsePerception (perception, observation) {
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
  if (perception.packageName || decisionReason.packageName) parts.push('pkg=' + compactMagicSeaRuleBrowseText(perception.packageName || decisionReason.packageName, 80))
  if (perception.activity || decisionReason.activity) parts.push('activity=' + compactMagicSeaRuleBrowseText(perception.activity || decisionReason.activity, 80))
  if (decisionReason.priority) parts.push('priority=' + decisionReason.priority)
  if (decisionReason.matchedKeywords) parts.push('keywords=' + formatMagicSeaRuleBrowseMatchedKeywords(decisionReason.matchedKeywords))
  if (decisionReason.evidenceSummary || perception.evidence) parts.push('evidence=' + formatMagicSeaRuleBrowseEvidence(decisionReason.evidenceSummary || perception.evidence))
  if (perception.actionableElements) parts.push('actionable=' + perception.actionableElements.length)
  if (perception.warnings && perception.warnings.length) parts.push('warnings=' + compactMagicSeaRuleBrowseText(perception.warnings.join(','), 80))
  return parts.join(' / ')
}

function normalizeMagicSeaRuleBrowseGuardPayload (payload) {
  payload = payload || {}
  if (payload.guardResult) return payload
  return { guardResult: payload, action: null, stageId: '', stage: null, perceptionSummary: null }
}

function formatMagicSeaRuleBrowseBounds (bounds) {
  if (!bounds) return ''
  if (typeof bounds.minX === 'number') return '[' + [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].join(',') + ']'
  if (typeof bounds.left === 'number') return '[' + [bounds.left, bounds.top, bounds.right, bounds.bottom].join(',') + ']'
  return compactMagicSeaRuleBrowseText(bounds, 80)
}

function formatMagicSeaRuleBrowseElement (element) {
  if (!element) return ''
  let parts = []
  if (element.type) parts.push(element.type)
  if (element.text) parts.push(compactMagicSeaRuleBrowseText(element.text, 40))
  if (element.taskTitle) parts.push('task=' + compactMagicSeaRuleBrowseText(element.taskTitle, 50))
  if (element.source) parts.push('source=' + element.source)
  if (element.actionability) parts.push('action=' + element.actionability)
  if (element.riskLevel) parts.push('risk=' + element.riskLevel)
  if (element.bounds) parts.push('bounds=' + formatMagicSeaRuleBrowseBounds(element.bounds))
  if (element.center) parts.push('center=(' + element.center.join(',') + ')')
  return parts.join(' ')
}

function formatMagicSeaRuleBrowseGuardLog (payload) {
  payload = normalizeMagicSeaRuleBrowseGuardPayload(payload)
  let guardResult = payload.guardResult || {}
  let action = payload.action || {}
  let args = action.arguments || guardResult.diagnostics && guardResult.diagnostics.arguments || {}
  let diagnostics = guardResult.diagnostics || {}
  let xyText = typeof diagnostics.x === 'number' ? '(' + diagnostics.x + ',' + diagnostics.y + ')' : (typeof args.x === 'number' ? '(' + args.x + ',' + args.y + ')' : '')
  let parts = []
  if (guardResult.allowed) parts.push('通过')
  else parts.push('拒绝：' + compactMagicSeaRuleBrowseText(guardResult.reason || guardResult.risk || '', 80))
  if (guardResult.risk) parts.push('risk=' + guardResult.risk)
  if (xyText) parts.push('xy=' + xyText)
  if (diagnostics.tapBounds) parts.push('bounds=' + formatMagicSeaRuleBrowseBounds(diagnostics.tapBounds))
  if (payload.stageId) parts.push('stage=' + payload.stageId)
  if (action.tool || diagnostics.actionTool) parts.push('tool=' + (action.tool || diagnostics.actionTool))
  if (args.reason) parts.push('reason=' + compactMagicSeaRuleBrowseText(args.reason, 50))
  if (args.__element) parts.push('element=' + formatMagicSeaRuleBrowseElement(args.__element))
  return parts.join(' / ')
}

function invokeMagicSeaRuleBrowseFloatyTool (toolName, args) {
  let result = MagicSeaRuleBrowseToolRegistry.invoke(toolName, args || {})
  if (result && result.success === false) {
    magicSeaRuleBrowseLogUtils.warnInfo(['神奇海洋规则浏览调试绘图失败：{} {}', toolName, result.error || 'unknown'], true)
  }
  return result
}

function clearMagicSeaRuleBrowseGuardDebug () {
  invokeMagicSeaRuleBrowseFloatyTool('debug.floaty.clear', { drawType: MAGIC_SEA_RULE_BROWSE_GUARD_DRAW_TYPE })
}

function showMagicSeaRuleBrowseGuardDebug (payload) {
  payload = normalizeMagicSeaRuleBrowseGuardPayload(payload)
  let guardResult = payload.guardResult || {}
  if (guardResult.allowed || guardResult.risk !== 'coordinate_out_of_bounds') {
    clearMagicSeaRuleBrowseGuardDebug()
    return
  }
  let action = payload.action || {}
  let args = action.arguments || guardResult.diagnostics && guardResult.diagnostics.arguments || {}
  let diagnostics = guardResult.diagnostics || {}
  let tapBounds = diagnostics.tapBounds
  clearMagicSeaRuleBrowseGuardDebug()
  if (tapBounds && typeof tapBounds.minX === 'number') {
    invokeMagicSeaRuleBrowseFloatyTool(
      'debug.floaty.rectangle',
      {
      text: '允许点击范围',
      rect: [tapBounds.minX, tapBounds.minY, tapBounds.maxX - tapBounds.minX, tapBounds.maxY - tapBounds.minY],
      color: '#00FF00',
      drawType: MAGIC_SEA_RULE_BROWSE_GUARD_DRAW_TYPE
    }
    )
  }
  let element = args.__element || {}
  let bounds = element.bounds || {}
  if (typeof bounds.left === 'number' && typeof bounds.top === 'number' && typeof bounds.right === 'number' && typeof bounds.bottom === 'number') {
    invokeMagicSeaRuleBrowseFloatyTool(
      'debug.floaty.rectangle',
      {
      text: '识别元素: ' + compactMagicSeaRuleBrowseText((element.type || '') + ' ' + (element.text || ''), 30),
      rect: [bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top],
      color: '#FF9800',
      drawType: MAGIC_SEA_RULE_BROWSE_GUARD_DRAW_TYPE
    }
    )
  }
  let x = typeof diagnostics.x === 'number' ? diagnostics.x : args.x
  let y = typeof diagnostics.y === 'number' ? diagnostics.y : args.y
  if (typeof x === 'number' && typeof y === 'number') {
    invokeMagicSeaRuleBrowseFloatyTool(
      'debug.floaty.circle',
      { text: '点击点: ' + x + ',' + y, x: x, y: y, radius: 12, color: '#F44336', drawType: MAGIC_SEA_RULE_BROWSE_GUARD_DRAW_TYPE }
    )
  }
  invokeMagicSeaRuleBrowseFloatyTool(
    'debug.floaty.text',
    { text: 'Guard拒绝: 坐标超出允许范围', x: 80, y: 120, color: '#F44336', textSize: 30, drawType: MAGIC_SEA_RULE_BROWSE_GUARD_DRAW_TYPE }
  )
}

function startMagicSeaRuleBrowseTask () {
  if (magicSeaRuleBrowseContext.state === MAGIC_SEA_RULE_BROWSE_STATE.RUNNING ||
    magicSeaRuleBrowseContext.state === MAGIC_SEA_RULE_BROWSE_STATE.PAUSED ||
    magicSeaRuleBrowseContext.state === MAGIC_SEA_RULE_BROWSE_STATE.STARTING) {
    pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:duplicateStart', '重复开始', '神奇海洋规则浏览任务正在执行中，请勿重复开始', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.WARNING, 'warn', 'duplicateStart')
    return false
  }
  magicSeaRuleBrowseContext.state = MAGIC_SEA_RULE_BROWSE_STATE.STARTING
  updateMagicSeaRuleBrowseButtons()

  let profile = MagicSeaRuleBrowseTaskRegistry.get(magicSeaRuleBrowseTaskId)
  if (!profile) {
    magicSeaRuleBrowseContext.state = magicSeaRuleBrowseExecuteByTimeTask ? MAGIC_SEA_RULE_BROWSE_STATE.FAILED : MAGIC_SEA_RULE_BROWSE_STATE.IDLE
    updateMagicSeaRuleBrowseButtons()
    updateMagicSeaRuleBrowseStatus('failure', '神奇海洋规则浏览任务启动失败', '未加载到 ' + magicSeaRuleBrowseTaskId + ' profile', 'flash_once', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE)
    toastLog('未加载到 ' + magicSeaRuleBrowseTaskId + ' profile')
    return false
  }
  let profileTitle = getMagicSeaRuleBrowseProfileTitle(profile)

  let controller = createMagicSeaRuleBrowseController()
  magicSeaRuleBrowseContext.controller = controller
  magicSeaRuleBrowseContext.startedAt = new Date().getTime()
  magicSeaRuleBrowseContext.maxRuntimeMs = getMagicSeaRuleBrowseMaxRuntimeMs()
  magicSeaRuleBrowseContext.state = MAGIC_SEA_RULE_BROWSE_STATE.RUNNING
  updateMagicSeaRuleBrowseButtons()
  updateMagicSeaRuleBrowseStatus('waiting', '神奇海洋规则浏览任务运行中', profileTitle, 'breathe', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ROUND)
  pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:start', '启动任务', profileTitle, MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ROUND, 'info', 'start')

  magicSeaRuleBrowseContext.workerThread = threads.start(function () {
    try {
      runMagicSeaRuleBrowseTask(profile, controller)
    } catch (e) {
      magicSeaRuleBrowseContext.state = MAGIC_SEA_RULE_BROWSE_STATE.FAILED
      magicSeaRuleBrowseLogUtils.errorInfo(['神奇海洋规则浏览异常：{}', e.message], true)
      magicSeaRuleBrowseCommonFunctions.printExceptionStack(e)
    } finally {
      if (magicSeaRuleBrowseContext.state !== MAGIC_SEA_RULE_BROWSE_STATE.EXITING) {
        magicSeaRuleBrowseContext.controller = null
        magicSeaRuleBrowseContext.workerThread = null
        updateMagicSeaRuleBrowseButtons()
      }
    }
  })
  return true
}

function togglePauseMagicSeaRuleBrowseTask () {
  if (!magicSeaRuleBrowseContext.controller || (magicSeaRuleBrowseContext.state !== MAGIC_SEA_RULE_BROWSE_STATE.RUNNING && magicSeaRuleBrowseContext.state !== MAGIC_SEA_RULE_BROWSE_STATE.PAUSED)) {
    pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:noRunningTask', '无法暂停', '当前没有运行中的神奇海洋规则浏览任务', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.WARNING, 'warn', 'noRunningTask')
    return
  }
  if (magicSeaRuleBrowseContext.state === MAGIC_SEA_RULE_BROWSE_STATE.RUNNING) {
    magicSeaRuleBrowseContext.controller.paused = true
    magicSeaRuleBrowseContext.state = MAGIC_SEA_RULE_BROWSE_STATE.PAUSED
    updateMagicSeaRuleBrowseStatus('paused', '神奇海洋规则浏览任务已暂停', '点击继续任务后恢复执行', 'none', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.WARNING)
    pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:pause', '暂停任务', '等待用户继续', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.WARNING, 'warn', 'pause')
  } else {
    magicSeaRuleBrowseContext.controller.paused = false
    magicSeaRuleBrowseContext.state = MAGIC_SEA_RULE_BROWSE_STATE.RUNNING
    updateMagicSeaRuleBrowseStatus('executing', '神奇海洋规则浏览任务继续执行', '恢复执行', 'bar', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ACTION)
    pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:resume', '继续任务', '恢复执行', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ACTION, 'info', 'resume')
  }
  updateMagicSeaRuleBrowseButtons()
}

function requestMagicSeaRuleBrowseExit () {
  magicSeaRuleBrowseContext.state = MAGIC_SEA_RULE_BROWSE_STATE.EXITING
  if (magicSeaRuleBrowseContext.controller) {
    magicSeaRuleBrowseContext.controller.cancelled = true
    magicSeaRuleBrowseContext.controller.paused = false
  }
  updateMagicSeaRuleBrowseStatus('failure', '神奇海洋规则浏览退出', '用户请求退出', 'flash_once', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE)
  pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:exit', '退出脚本', '用户请求退出', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE, 'warn', 'exit')
  exit()
}

function createMagicSeaRuleBrowseController () {
  return {
    paused: false,
    cancelled: false,
    isCancelled: function () {
      return this.cancelled || magicSeaRuleBrowseContext.state === MAGIC_SEA_RULE_BROWSE_STATE.EXITING
    },
    waitIfPaused: function () {
      while (this.paused && !this.cancelled && magicSeaRuleBrowseContext.state !== MAGIC_SEA_RULE_BROWSE_STATE.EXITING) {
        sleep(300)
      }
    },
    onObservation: function (observation) {
      let detail = summarizeMagicSeaRuleBrowseObservation(observation)
      updateMagicSeaRuleBrowseStatus('observing', '规则观察中', detail, 'breathe', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.OBSERVATION)
      replaceMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:observation', '观察', detail, MAGIC_SEA_RULE_BROWSE_LOG_COLOR.OBSERVATION, 'info', 'observation')
    },
    onHybridPerception: function (observation) {
      let perception = observation && (observation.perception || observation.localPerception || observation.vlmPerception)
      let detail = formatMagicSeaRuleBrowsePerception(perception, observation)
      updateMagicSeaRuleBrowseStatus('observing', '规则感知中', perception && perception.pageType || 'unknown', 'breathe', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.OBSERVATION)
      replaceMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:perception', '感知', detail, MAGIC_SEA_RULE_BROWSE_LOG_COLOR.OBSERVATION, 'info', 'hybridPerception')
    },
    onHybridGuard: function (payload) {
      let normalizedPayload = normalizeMagicSeaRuleBrowseGuardPayload(payload)
      let guardResult = normalizedPayload.guardResult || {}
      let allowed = guardResult.allowed
      let detail = formatMagicSeaRuleBrowseGuardLog(normalizedPayload)
      pushMagicSeaRuleBrowseEvent(
        'magicSeaRuleBrowse:guard:' + new Date().getTime(),
        '守卫',
        detail,
        allowed ? MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FINISH : MAGIC_SEA_RULE_BROWSE_LOG_COLOR.WARNING,
        allowed ? 'success' : 'warn',
        'hybridGuard'
      )
      if (!allowed) {
        updateMagicSeaRuleBrowseStatus(
          'failure',
          '守卫拒绝动作',
          compactMagicSeaRuleBrowseText(guardResult.reason || guardResult.risk, 100),
          'flash_once',
          MAGIC_SEA_RULE_BROWSE_LOG_COLOR.WARNING
        )
      }
      showMagicSeaRuleBrowseGuardDebug(normalizedPayload)
    },
    onHybridRecovery: function (recovery) {
      let failed = recovery && recovery.success === false
      let detail = formatMagicSeaRuleBrowseRecoveryLog(recovery)
      updateMagicSeaRuleBrowseStatus(
        failed ? 'failure' : 'recovering',
        failed ? '恢复失败' : '恢复中',
        detail,
        failed ? 'flash_once' : 'spin',
        failed ? MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE : MAGIC_SEA_RULE_BROWSE_LOG_COLOR.WARNING
      )
      pushMagicSeaRuleBrowseEvent(
        'magicSeaRuleBrowse:recovery:' + new Date().getTime(),
        '恢复',
        detail,
        failed ? MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE : MAGIC_SEA_RULE_BROWSE_LOG_COLOR.WARNING,
        failed ? 'error' : 'warn',
        'hybridRecovery'
      )
    },
    onToolInvoke: function (action) {
      let detail = formatMagicSeaRuleBrowseAction(action)
      updateMagicSeaRuleBrowseStatus('executing', '执行规则动作', detail, 'bar', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ACTION)
      pushMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:toolInvoke:' + new Date().getTime(), '执行', detail, MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ACTION, 'info', 'toolInvoke')
    },
    onToolResult: function (payload) {
      let action = payload && payload.action
      let result = payload && payload.result
      let success = result && result.success
      let detail = formatMagicSeaRuleBrowseResult(action, result)
      updateMagicSeaRuleBrowseStatus(
        success ? 'waiting' : 'failure',
        success ? '执行完成，等待下一步' : '执行失败',
        detail,
        success ? 'breathe' : 'flash_once',
        success ? MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FINISH : MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE
      )
      pushMagicSeaRuleBrowseEvent(
        'magicSeaRuleBrowse:toolResult:' + new Date().getTime(),
        '结果',
        detail,
        success ? MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FINISH : MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE,
        success ? 'success' : 'error',
        'toolResult'
      )
    },
    onHybridStageChange: function (payload) {
      let detail = compactMagicSeaRuleBrowseText(payload && payload.stageId || '', 80)
      updateMagicSeaRuleBrowseStatus('waiting', '规则阶段切换', detail, 'breathe', MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ROUND)
      replaceMagicSeaRuleBrowseEvent('magicSeaRuleBrowse:stage', '阶段', detail, MAGIC_SEA_RULE_BROWSE_LOG_COLOR.ROUND, 'info', 'hybridStage')
    }
  }
}

function runMagicSeaRuleBrowseTask (profile, controller) {
  let runner = new BrowseTaskList.Runner({
    profile: profile,
    controller: controller
  })
  let result = runner.run({
    profile: profile,
    controller: controller,
    observeArgs: profile.observe || {}
  })
  magicSeaRuleBrowseContext.state = result.success ? MAGIC_SEA_RULE_BROWSE_STATE.FINISHED : MAGIC_SEA_RULE_BROWSE_STATE.FAILED
  finishMagicSeaRuleBrowseStatus(result)
  pushMagicSeaRuleBrowseEvent(
    'magicSeaRuleBrowse:finish',
    '规则 Runner 执行结果',
    formatMagicSeaRuleBrowseFinishResult(result),
    result.success ? MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FINISH : MAGIC_SEA_RULE_BROWSE_LOG_COLOR.FAILURE,
    result.success ? 'success' : 'error',
    'finish'
  )
  if (result.cancelled) toastLog('神奇海洋规则浏览已取消')
  else if (result.success) toastLog('神奇海洋规则浏览完成：' + (result.message || 'success'))
  else toastLog('神奇海洋规则浏览失败：' + (result.message || 'failed'))
}

function updateMagicSeaRuleBrowseButtons () {
  ui.run(function () {
    if (!magicSeaRuleBrowseWindow || !magicSeaRuleBrowseWindow.start || !magicSeaRuleBrowseWindow.pause) {
      return
    }
    if (magicSeaRuleBrowseContext.state === MAGIC_SEA_RULE_BROWSE_STATE.RUNNING) {
      magicSeaRuleBrowseWindow.start.setText('运行中')
      magicSeaRuleBrowseWindow.pause.setText('暂停任务')
      changeMagicSeaRuleBrowseButtonStyle('start', null, '#9E9E9E')
      changeMagicSeaRuleBrowseButtonStyle('pause', null, '#FF9800')
    } else if (magicSeaRuleBrowseContext.state === MAGIC_SEA_RULE_BROWSE_STATE.PAUSED) {
      magicSeaRuleBrowseWindow.start.setText('运行中')
      magicSeaRuleBrowseWindow.pause.setText('继续任务')
      changeMagicSeaRuleBrowseButtonStyle('start', null, '#9E9E9E')
      changeMagicSeaRuleBrowseButtonStyle('pause', null, '#3FBE7B')
    } else if (magicSeaRuleBrowseContext.state === MAGIC_SEA_RULE_BROWSE_STATE.STARTING) {
      magicSeaRuleBrowseWindow.start.setText('准备中')
      magicSeaRuleBrowseWindow.pause.setText('暂停任务')
      changeMagicSeaRuleBrowseButtonStyle('start', null, '#9E9E9E')
      changeMagicSeaRuleBrowseButtonStyle('pause', null, '#607D8B')
    } else {
      magicSeaRuleBrowseWindow.start.setText('开始任务')
      magicSeaRuleBrowseWindow.pause.setText('暂停任务')
      changeMagicSeaRuleBrowseButtonStyle('start', null, '#3FBE7B')
      changeMagicSeaRuleBrowseButtonStyle('pause', null, '#607D8B')
    }
  })
}

function setMagicSeaRuleBrowseButtonStyle (btnId, color, rippleColor) {
  let shapeDrawable = new GradientDrawable()
  shapeDrawable.setShape(GradientDrawable.RECTANGLE)
  let radius = util.java.array('float', 8)
  for (let i = 0; i < 8; i++) {
    radius[i] = 20
  }
  shapeDrawable.setCornerRadii(radius)
  shapeDrawable.setColor(colors.parseColor(color || '#3FBE7B'))
  shapeDrawable.setPadding(10, 10, 10, 10)
  magicSeaRuleBrowseContext.btnDrawables[btnId] = shapeDrawable
  let btn = magicSeaRuleBrowseWindow[btnId]
  btn.setShadowLayer(10, 5, 5, colors.parseColor('#888888'))
  btn.setBackground(new RippleDrawable(ColorStateList.valueOf(colors.parseColor(rippleColor || '#27985C')), shapeDrawable, null))
}

function changeMagicSeaRuleBrowseButtonStyle (btnId, handler, color, storkColor) {
  let drawable = magicSeaRuleBrowseContext.btnDrawables[btnId]
  if (!drawable) {
    return
  }
  handler = handler || function (shapeDrawable) {
    color && shapeDrawable.setColor(colors.parseColor(color))
    storkColor && shapeDrawable.setStroke(5, colors.parseColor(storkColor))
  }
  handler(drawable)
}
