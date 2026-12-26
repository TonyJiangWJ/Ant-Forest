let { config } = require('../config.js')(runtime, global)
let agentSettings = config.loadAgentSettings()
if (agentSettings.enabled !== true) {
  toastLog('Agent 自动化未启用，请先在配置中开启')
  exit()
}
config.buddha_like_mode = false

let singletonRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let { logInfo, errorInfo, debugInfo } = singletonRequire('LogUtils')
let commonFunctions = singletonRequire('CommonFunction')
let runningQueueDispatcher = singletonRequire('RunningQueueDispatcher')
let logFloaty = singletonRequire('LogFloaty')
let TouchController = require('../lib/TouchController.js')

let AgentRuntimeFactory = require('../lib/agent/RuntimeFactory.js')
let { TaskRegistry } = require('../lib/agent/profiles/AgentProfiles.js')

config.not_lingering_float_window = true
logFloaty.fontSize = 30

logInfo('======Agent自动化助手加入任务队列======')
runningQueueDispatcher.addRunningTask()

let STATE = {
  IDLE: 'IDLE',
  STARTING: 'STARTING',
  RUNNING: 'RUNNING',
  PAUSED: 'PAUSED',
  FINISHED: 'FINISHED',
  FAILED: 'FAILED',
  EXITING: 'EXITING'
}

let LOG_COLOR = {
  ROUND: '#00BCD4',
  OBSERVATION: '#9E9E9E',
  THOUGHT: '#FFC107',
  ACTION: '#4CAF50',
  EXPECTATION: '#8BC34A',
  FINISH: '#3FBE7B',
  WARNING: '#FF9800',
  FAILURE: '#F44336'
}

let ctx = {
  state: STATE.IDLE,
  lastGoal: '',
  currentRound: 0,
  currentProfileTitle: '',
  controller: null,
  workerThread: null,
  btnDrawables: {},
  clickExecuting: false,
  lastLogType: ''
}

commonFunctions.registerOnEngineRemoved(function () {
  ctx.state = STATE.EXITING
  if (ctx.controller) {
    ctx.controller.cancelled = true
    ctx.controller.paused = false
  }
  config.resetBrightness && config.resetBrightness()
  debugInfo('Agent自动化助手移除运行中任务')
  runningQueueDispatcher.removeRunningTask(true, false, function () {
    config.isRunning = false
  })
}, 'agent-automation-helper')

if (!commonFunctions.ensureAccessibilityEnabled()) {
  errorInfo('获取无障碍权限失败')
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

let threadPool = new ThreadPoolExecutor(2, 2, 60, TimeUnit.SECONDS, new LinkedBlockingQueue(16),
  new ThreadFactory({
    newThread: function (runnable) {
      let thread = Executors.defaultThreadFactory().newThread(runnable)
      thread.setName('agent-helper-' + thread.getName())
      return thread
    }
  })
)

let btns = [
  {
    id: 'start',
    text: '开始任务',
    onClick: function () {
      startAgentTask()
    }
  },
  {
    id: 'pause',
    text: '暂停任务',
    color: '#607D8B',
    rippleColor: '#455A64',
    onClick: function () {
      togglePauseTask()
    }
  },
  {
    id: 'exit',
    color: '#EB393C',
    rippleColor: '#C2292C',
    text: '退出脚本',
    onClick: function () {
      requestExit()
    }
  }
]

let window = floaty.rawWindow(
  `<horizontal>
    <vertical padding="1">
   ${btns.map(btn => {
     return `<vertical marginTop="5" marginBottom="5"><button id="${btn.id}" text="${btn.text}" textSize="${btn.textSize ? btn.textSize : 12}sp" w="*" h="30" /></vertical>`
   }).join('\n')
  }</vertical>
  </horizontal>`)

ui.run(function () {
  window.setPosition(config.device_width * 0.1, config.device_height * 0.5)
})

btns.forEach(function (btn) {
  ui.run(function () {
    setButtonStyle(btn.id, btn.color, btn.rippleColor)
  })
  if (btn.onClick) {
    window[btn.id].on('click', function () {
      if (ctx.clickExecuting) {
        threadPool.execute(function () {
          logFloaty.pushLog('点击执行中，请稍等')
        })
        return
      }
      ctx.clickExecuting = true
      threadPool.execute(function () {
        try {
          btn.onClick()
        } catch (e) {
          errorInfo(['点击执行异常：{}', e.message], true)
          commonFunctions.printExceptionStack(e)
        } finally {
          ctx.clickExecuting = false
        }
      })
    })
  }
})

window.exit.setOnTouchListener(new TouchController(window, function () {
  requestExit()
}, function () {
  changeButtonStyle('exit', null, '#FF753A', '#FFE13A')
}, function () {
  changeButtonStyle('exit', function (drawable) {
    drawable.setColor(colors.parseColor('#EB393C'))
    drawable.setStroke(0, colors.parseColor('#3FBE7B'))
  })
}).createListener())

logFloaty.pushLog('Agent自动化助手已启动，请先打开目标页面，再点击开始任务')
setInterval(function () {
  runningQueueDispatcher.renewalRunningTask()
}, 60000)

function buildObserveArgs (profile, settings) {
  let observeArgs = Object.assign({}, profile && profile.observe ? profile.observe : {})
  let observation = settings.observe
  observeArgs.includeOcr = observation.ocr !== false
  observeArgs.includeAccessibility = observation.accessibility !== false
  observeArgs.includeVision = observation.vision === true
  return observeArgs
}

function startAgentTask () {
  let latestAgentSettings = config.loadAgentSettings()
  if (latestAgentSettings.enabled !== true) {
    ctx.state = STATE.IDLE
    updateButtons()
    toastLog('Agent 自动化已关闭，无法开始任务')
    return
  }
  if (ctx.state === STATE.RUNNING || ctx.state === STATE.PAUSED || ctx.state === STATE.STARTING) {
    logFloaty.pushLog('Agent任务正在执行中，请勿重复开始')
    return
  }
  ctx.state = STATE.STARTING
  updateButtons()

  let profile = selectTaskProfile()
  if (!profile) {
    ctx.state = STATE.IDLE
    updateButtons()
    toastLog('未选择任务 Profile，等待下一次开始')
    return
  }

  let profileTitle = formatProfileTitle(profile)
  ctx.currentProfileTitle = profileTitle
  let defaultGoal = ctx.lastGoal || profile.goal || '请输入需要执行的任务目标'
  let goal = dialogs.rawInput('Agent自动化助手 - ' + profileTitle, defaultGoal)
  if (!goal) {
    ctx.state = STATE.IDLE
    updateButtons()
    toastLog('未输入任务目标，等待下一次开始')
    return
  }

  ctx.lastGoal = goal
  ctx.controller = createController()
  ctx.state = STATE.RUNNING
  updateButtons()
  updateAgentStatus('waiting', 'Agent任务运行中', profileTitle + ' / ' + compactLogText(goal, 80), 'breathe', LOG_COLOR.ROUND)
  pushAgentEvent('agent:start', '启动任务', profileTitle + ' / ' + compactLogText(goal, 80), LOG_COLOR.ROUND, 'info', 'start')

  ctx.workerThread = threads.start(function () {
    try {
      let maxRounds = latestAgentSettings.runtime.maxRounds
      let runtimeInstance = AgentRuntimeFactory.createRuntime({
        settings: latestAgentSettings,
        profile: profile,
        dependencies: {}
      })
      let result = runtimeInstance.run(AgentRuntimeFactory.buildRuntimeTask({
        profile: profile,
        goal: goal,
        maxRounds: maxRounds,
        controller: ctx.controller,
        observeArgs: buildObserveArgs(profile, latestAgentSettings)
      }))
      finishAgentStatus(result)
      if (result.cancelled) {
        toastLog('Agent任务已取消')
      } else if (result.success) {
        toastLog('Agent任务完成：' + (result.message || 'success'))
      } else {
        toastLog('Agent任务失败：' + (result.message || 'failed'))
      }
      ctx.state = result.success ? STATE.FINISHED : STATE.FAILED
    } catch (e) {
      ctx.state = STATE.FAILED
      updateAgentStatus('failure', 'Agent任务异常', compactLogText(e && (e.message || e), 120), 'flash_once', LOG_COLOR.FAILURE)
      pushAgentEvent('agent:exception', '任务异常', compactLogText(e && (e.message || e), 160), LOG_COLOR.FAILURE, 'error', 'exception')
      errorInfo(['Agent任务异常：{}', e.message], true)
      commonFunctions.printExceptionStack(e)
    } finally {
      if (ctx.state !== STATE.EXITING) {
        ctx.controller = null
        ctx.workerThread = null
        updateButtons()
      }
    }
  })
}

function formatProfileTitle (profile) {
  if (!profile) return '未知 Profile'
  let taskId = profile.taskId || 'unknown'
  let name = profile.name || taskId
  return name + ' [' + taskId + ']'
}

function selectTaskProfile () {
  let profiles = new TaskRegistry().listCandidates()
  if (!profiles || profiles.length === 0) {
    toastLog('未加载到可用任务 Profile')
    return null
  }
  let options = profiles.map(function (profile) {
    return formatProfileTitle(profile)
  })
  let selectedIndex = dialogs.select('请选择任务 Profile', options)
  if (selectedIndex < 0 || selectedIndex >= profiles.length) {
    return null
  }
  return profiles[selectedIndex]
}

function togglePauseTask () {
  if (!ctx.controller || (ctx.state !== STATE.RUNNING && ctx.state !== STATE.PAUSED)) {
    logFloaty.pushLog('当前没有运行中的 Agent 任务')
    return
  }
  if (ctx.state === STATE.RUNNING) {
    ctx.controller.paused = true
    ctx.state = STATE.PAUSED
    updateAgentStatus('paused', 'Agent任务已暂停', '点击继续任务后恢复执行', 'none', LOG_COLOR.WARNING)
    pushAgentEvent('agent:pause', '暂停任务', '等待用户继续', LOG_COLOR.WARNING, 'warn', 'pause')
  } else {
    ctx.controller.paused = false
    ctx.state = STATE.RUNNING
    updateAgentStatus('executing', 'Agent任务继续执行', '第 ' + (ctx.currentRound || '-') + ' 轮', 'bar', LOG_COLOR.ACTION)
    pushAgentEvent('agent:resume', '继续任务', '恢复执行', LOG_COLOR.ACTION, 'info', 'resume')
  }
  updateButtons()
}

function requestExit () {
  ctx.state = STATE.EXITING
  if (ctx.controller) {
    ctx.controller.cancelled = true
    ctx.controller.paused = false
  }
  updateAgentStatus('failure', 'Agent自动化助手退出', '用户请求退出', 'flash_once', LOG_COLOR.FAILURE)
  pushAgentEvent('agent:exit', '退出脚本', '用户请求退出', LOG_COLOR.FAILURE, 'warn', 'exit')
  exit()
}

function createController () {
  return {
    paused: false,
    cancelled: false,
    isCancelled: function () {
      return this.cancelled || ctx.state === STATE.EXITING
    },
    waitIfPaused: function () {
      while (this.paused && !this.cancelled && ctx.state !== STATE.EXITING) {
        sleep(300)
      }
    },
    onRoundStart: function (round) {
      ctx.currentRound = round
      updateAgentStatus('thinking', '第 ' + round + ' 轮思考中', ctx.currentProfileTitle || ctx.lastGoal, 'dots', LOG_COLOR.THOUGHT)
      pushAgentEvent('agent:round:' + round + ':start', '第 ' + round + ' 轮开始', ctx.currentProfileTitle || '', LOG_COLOR.ROUND, 'info', 'round')
      replaceAgentEvent('agent:round:' + round + ':thought', '等待 LLM 响应', '思考中', LOG_COLOR.THOUGHT, 'info', 'thought')
    },
    onObservation: function (round, observationResult) {
      ctx.currentRound = round
      updateAgentStatus('observing', '第 ' + round + ' 轮观察中', '读取页面状态', 'breathe', LOG_COLOR.OBSERVATION)
      replaceAgentEvent(
        'agent:round:' + round + ':observation',
        '观察',
        formatObservationLog(observationResult),
        LOG_COLOR.OBSERVATION,
        observationResult && observationResult.success === false ? 'warn' : 'info',
        'observation'
      )
    },
    onLlmResponse: function () {
      updateAgentStatus('thinking', '正在解析 LLM 响应', '第 ' + (ctx.currentRound || '-') + ' 轮', 'dots', LOG_COLOR.THOUGHT)
      replaceAgentEvent('agent:round:' + (ctx.currentRound || '-') + ':thought', '解析响应', 'LLM 已响应，正在解析', LOG_COLOR.THOUGHT, 'info', 'thought')
    },
    onParsedResponse: function (round, parsed) {
      ctx.currentRound = round
      replaceThoughtLog(round, parsed && parsed.thought)
      if (parsed && parsed.type === 'action') {
        updateAgentStatus('executing', '第 ' + round + ' 轮准备执行', formatActionLog(parsed.action), 'bar', LOG_COLOR.ACTION)
        pushAgentEvent('agent:round:' + round + ':action:' + new Date().getTime(), '动作', formatActionLog(parsed.action), LOG_COLOR.ACTION, 'info', 'action')
        if (parsed.expectation) {
          replaceAgentEvent('agent:round:' + round + ':expectation', '预期', compactLogText(parsed.expectation, 120), LOG_COLOR.EXPECTATION, 'info', 'expectation')
        }
      } else if (parsed && parsed.type === 'finish') {
        updateAgentStatus('success', 'Agent 判断任务完成', compactLogText(parsed.finish && parsed.finish.message || '任务结束', 120), 'none', LOG_COLOR.FINISH)
        pushAgentEvent('agent:round:' + round + ':finish', '完成', compactLogText(parsed.finish && parsed.finish.message || '任务结束', 120), LOG_COLOR.FINISH, 'success', 'finish')
      }
    },
    onToolInvoke: function (round, action) {
      ctx.currentRound = round
      updateAgentStatus('executing', '第 ' + round + ' 轮执行中', formatActionLog(action), 'bar', LOG_COLOR.ACTION)
      pushAgentEvent('agent:round:' + round + ':toolInvoke:' + new Date().getTime(), '执行', formatActionLog(action), LOG_COLOR.ACTION, 'info', 'toolInvoke')
    },
    onToolResult: function (round, action, result) {
      ctx.currentRound = round
      let success = result && result.success
      updateAgentStatus(
        success ? 'waiting' : 'failure',
        success ? '执行完成，等待下一步' : '执行失败',
        formatToolResult(action, result),
        success ? 'breathe' : 'flash_once',
        success ? LOG_COLOR.FINISH : LOG_COLOR.FAILURE
      )
      pushAgentEvent(
        'agent:round:' + round + ':toolResult:' + new Date().getTime(),
        '结果',
        formatToolResult(action, result),
        success ? LOG_COLOR.FINISH : LOG_COLOR.FAILURE,
        success ? 'success' : 'error',
        'toolResult'
      )
    },
    onParseError: function (round, parsed) {
      ctx.currentRound = round
      updateAgentStatus('failure', '解析失败', compactLogText(parsed && parsed.error, 120), 'flash_once', LOG_COLOR.FAILURE)
      pushAgentEvent('agent:round:' + round + ':parseError', '解析失败', compactLogText(parsed && parsed.error, 120), LOG_COLOR.FAILURE, 'error', 'parseError')
      replaceAgentEvent('agent:round:' + round + ':rawResponse', 'LLM原文摘要', compactLogText(parsed && parsed.raw, 160), LOG_COLOR.OBSERVATION, 'info', 'rawResponse')
    },
    onHybridPerception: function (round, perception, observation) {
      ctx.currentRound = round
      updateAgentStatus('observing', '第 ' + round + ' 轮感知中', perception && perception.pageType || 'unknown', 'breathe', LOG_COLOR.OBSERVATION)
      replaceAgentEvent('agent:round:' + round + ':perception', '感知', formatHybridPerceptionLog(perception, observation), LOG_COLOR.OBSERVATION, 'info', 'hybridPerception')
    },
    onHybridGuard: function (round, guardResult) {
      ctx.currentRound = round
      let allowed = guardResult && guardResult.allowed
      pushAgentEvent(
        'agent:round:' + round + ':guard:' + new Date().getTime(),
        '守卫',
        formatHybridGuardLog(guardResult),
        allowed ? LOG_COLOR.FINISH : LOG_COLOR.WARNING,
        allowed ? 'success' : 'warn',
        'hybridGuard'
      )
      if (!allowed) {
        updateAgentStatus('failure', '守卫拒绝动作', compactLogText(guardResult && (guardResult.reason || guardResult.risk), 100), 'flash_once', LOG_COLOR.WARNING)
      }
    },
    onHybridRecovery: function (round, recovery) {
      ctx.currentRound = round
      let failed = recovery && recovery.success === false
      updateAgentStatus(
        failed ? 'failure' : 'recovering',
        failed ? '恢复失败' : '恢复中',
        formatHybridRecoveryLog(recovery),
        failed ? 'flash_once' : 'spin',
        failed ? LOG_COLOR.FAILURE : LOG_COLOR.WARNING
      )
      pushAgentEvent(
        'agent:round:' + round + ':recovery:' + new Date().getTime(),
        '恢复',
        formatHybridRecoveryLog(recovery),
        failed ? LOG_COLOR.FAILURE : LOG_COLOR.WARNING,
        failed ? 'error' : 'warn',
        'hybridRecovery'
      )
    },
    onHybridStageChange: function (round, fromStage, toStage, reason) {
      ctx.currentRound = round || ctx.currentRound
      let stageText = compactLogText(fromStage || 'unknown', 40) + ' -> ' + compactLogText(toStage || 'unknown', 40)
      updateAgentStatus('waiting', '阶段切换', stageText + ' / ' + compactLogText(reason || '', 80), 'breathe', LOG_COLOR.ROUND)
      replaceAgentEvent(
        'agent:round:' + (round || ctx.currentRound || '-') + ':stage',
        '阶段',
        stageText + ' / ' + compactLogText(reason || '', 80),
        LOG_COLOR.ROUND,
        'info',
        'hybridStage'
      )
    }
  }
}

function updateAgentStatus (status, title, detail, animation, color) {
  if (logFloaty.updateStatus) {
    logFloaty.updateStatus({
      category: 'agent',
      replaceKey: 'agent:status',
      status: status,
      title: title,
      detail: detail,
      animation: animation,
      color: color,
      sticky: true,
      compact: true
    })
    return
  }
  logFloaty.pushLog(title + (detail ? '：' + detail : ''), color)
}

function finishAgentStatus (result) {
  let success = result && result.success
  let cancelled = result && result.cancelled
  let status = cancelled ? 'paused' : (success ? 'success' : 'failure')
  let title = cancelled ? 'Agent任务已取消' : (success ? 'Agent任务完成' : 'Agent任务失败')
  let detail = compactLogText(result && result.message || summarizeResultData(result && result.data), 120)
  let color = cancelled ? LOG_COLOR.WARNING : (success ? LOG_COLOR.FINISH : LOG_COLOR.FAILURE)
  let level = cancelled ? 'warn' : (success ? 'success' : 'error')
  if (logFloaty.finishStatus) {
    logFloaty.finishStatus({ category: 'agent', replaceKey: 'agent:status', status: status, title: title, detail: detail, color: color })
  } else {
    logFloaty.pushLog(title + '：' + detail, color)
  }
  pushAgentEvent('agent:finish', 'Agent执行结果', buildFinishSummary(success, cancelled, result), color, level, 'finish')
}

function pushAgentEvent (replaceKey, title, detail, color, level, type) {
  ctx.lastLogType = type || ''
  if (logFloaty.pushStructuredLog) {
    logFloaty.pushStructuredLog({ category: 'agent', replaceKey: replaceKey, title: title, detail: compactLogText(detail, 140), color: color, level: level || 'info', compact: true })
    return
  }
  logFloaty.pushLog('[' + title + '] ' + compactLogText(detail, 140), color)
}

function replaceAgentEvent (replaceKey, title, detail, color, level, type) {
  ctx.lastLogType = type || ''
  if (logFloaty.replaceLogByKey) {
    logFloaty.replaceLogByKey(
      replaceKey,
      { category: 'agent', replaceKey: replaceKey, title: title, detail: compactLogText(detail, 140), color: color, level: level || 'info', compact: true }
    )
    return
  }
  logFloaty.pushLog('[' + title + '] ' + compactLogText(detail, 140), color)
}

function replaceThoughtLog (round, thought) {
  replaceAgentEvent('agent:round:' + round + ':thought', '思考', compactLogText(thought, 120) || 'LLM 未返回 thought 摘要', LOG_COLOR.THOUGHT, 'info', 'thought')
}

function compactLogText (text, maxLength) {
  text = stringifyLogValue(text).replace(/\s+/g, ' ').trim()
  maxLength = maxLength || 120
  if (text.length <= maxLength) {
    return text
  }
  return text.substring(0, maxLength - 3) + '...'
}

function stringifyLogValue (value) {
  if (value === null || typeof value === 'undefined') {
    return ''
  }
  if (typeof value === 'string') {
    return value
  }
  try {
    return JSON.stringify(value)
  } catch (e) {
    return String(value)
  }
}

function formatActionLog (action) {
  if (!action) {
    return '未知工具'
  }
  let argsSummary = summarizeActionArgs(action.arguments || {})
  return action.tool + (argsSummary ? ' / ' + argsSummary : '')
}

function formatToolResult (action, result) {
  let toolName = action && action.tool || '未知工具'
  if (!result) {
    return toolName + ' 无结果'
  }
  if (result.success) {
    let dataSummary = summarizeResultData(result.data)
    return toolName + ' 成功' + (dataSummary ? ' / ' + dataSummary : '')
  }
  return toolName + ' 失败：' + compactLogText(result.error || result.message || summarizeResultData(result.data), 100)
}

function summarizeActionArgs (args) {
  args = args || {}
  let parts = []
  if (typeof args.x !== 'undefined' && typeof args.y !== 'undefined') parts.push('坐标=' + args.x + ',' + args.y)
  if (args.text) parts.push('文本=' + compactLogText(args.text, 30))
  if (args.textAny) parts.push('文本候选=' + compactLogText(Array.isArray(args.textAny) ? args.textAny.join('|') : args.textAny, 40))
  if (args.taskTitle) parts.push('任务=' + compactLogText(args.taskTitle, 50))
  if (args.reason) parts.push('原因=' + compactLogText(args.reason, 60))
  if (args.prompt) parts.push('提示=' + compactLogText(args.prompt, 40))
  if (args.duration) parts.push('等待=' + args.duration + 'ms')
  if (args.maxBack) parts.push('最多返回=' + args.maxBack)
  if (args.retry) parts.push('重试=' + args.retry)
  if (parts.length > 0) return parts.join(' / ')
  return summarizeObjectKeys(args, 4)
}

function summarizeResultData (data) {
  if (!data) return ''
  if (typeof data === 'string') return compactLogText(data, 80)
  let parts = []
  if (typeof data.clicked !== 'undefined') parts.push('clicked=' + data.clicked)
  if (typeof data.found !== 'undefined') parts.push('found=' + data.found)
  if (typeof data.duration !== 'undefined') parts.push('duration=' + data.duration + 'ms')
  if (data.text) parts.push('text=' + compactLogText(data.text, 40))
  if (data.ocrText) parts.push('ocr=' + compactLogText(data.ocrText, 40))
  if (data.pageType) parts.push('page=' + data.pageType)
  if (data.certainty) parts.push('certainty=' + data.certainty)
  if (data.actionableElements) parts.push('actionable=' + data.actionableElements.length)
  if (data.visibleElements) parts.push('elements=' + data.visibleElements.length)
  if (parts.length > 0) return parts.join(' / ')
  return summarizeObjectKeys(data, 5)
}

function summarizeObjectKeys (value, limit) {
  if (!value || typeof value !== 'object') return compactLogText(value, 80)
  let keys = Object.keys(value)
  if (keys.length === 0) return ''
  let parts = []
  limit = limit || 4
  for (let i = 0; i < keys.length && i < limit; i++) {
    let key = keys[i]
    let item = value[key]
    if (Array.isArray(item)) parts.push(key + '[' + item.length + ']')
    else if (item && typeof item === 'object') parts.push(key + '{...}')
    else parts.push(key + '=' + compactLogText(item, 30))
  }
  if (keys.length > limit) parts.push('+' + (keys.length - limit))
  return parts.join(' / ')
}

function buildFinishSummary (success, cancelled, result) {
  let parts = []
  parts.push(success ? '成功' : '失败')
  if (cancelled) parts.push('已取消')
  if (result && result.message) parts.push(compactLogText(result.message, 80))
  let dataSummary = summarizeResultData(result && result.data)
  if (dataSummary) parts.push(dataSummary)
  return parts.join(' / ')
}

function formatHybridPerceptionLog (perception, observation) {
  if (!perception) return '无页面感知'
  observation = observation || {}
  let parts = []
  let source = observation.perceptionSource || perception.source || 'unknown'
  parts.push('source=' + source)
  if (observation.fallbackReason) parts.push('fallback=' + observation.fallbackReason)
  parts.push('pageType=' + (perception.pageType || 'unknown'))
  if (perception.certainty) parts.push('certainty=' + perception.certainty)
  if (perception.riskLevel) parts.push('risk=' + perception.riskLevel)
  if (perception.status) parts.push('status=' + perception.status)
  if (source === 'vlm' || source === 'vlm_fallback') parts.push('confidence=' + Number(perception.confidence || 0))
  if (perception.visibleElements) parts.push('elements=' + perception.visibleElements.length)
  if (perception.actionableElements) parts.push('actionable=' + perception.actionableElements.length)
  if (perception.evidence) parts.push('evidence=' + perception.evidence.length)
  if (perception.warnings && perception.warnings.length) parts.push('warnings=' + compactLogText(perception.warnings.join(','), 80))
  if (perception.parseError) parts.push('parseError=' + compactLogText(perception.parseError, 80))
  if (perception.rawText) parts.push('text=' + compactLogText(perception.rawText, 60))
  parts.push('code=lib/agent/perception/Observation.js#observe')
  return parts.join(' / ')
}

function formatHybridGuardLog (guardResult) {
  if (!guardResult) return '无守卫结果'
  if (guardResult.allowed) return '通过 / code=lib/agent/runtime/ActionGuard.js#validate'
  return '拒绝：' + compactLogText(guardResult.reason || guardResult.risk || '', 100) + ' / risk=' + (guardResult.risk || '') + ' / code=lib/agent/runtime/ActionGuard.js#validate'
}

function formatHybridRecoveryLog (recovery) {
  if (!recovery) return '无恢复结果'
  if (recovery.finish) return '完成：' + compactLogText(recovery.finish.message || '', 100) + ' / code=lib/agent/runtime/RuntimePolicy.js#CompletionEvaluator'
  if (recovery.success === false) return '失败：' + compactLogText(recovery.error || '', 100) + ' / code=lib/agent/runtime/RuntimePolicy.js#RecoveryPolicy'
  let intent = recovery.recoveryIntent || {}
  let action = recovery.action && recovery.action.tool || 'none'
  return (intent.type || 'recover') + ' / action=' + action + ' / ' + compactLogText(intent.reason || recovery.error || '', 100) + ' / code=lib/agent/runtime/RuntimePolicy.js#RecoveryPolicy'
}

function formatObservationLog (observationResult) {
  if (!observationResult) {
    return '无观察结果'
  }
  let parts = []
  parts.push(observationResult.success ? '成功' : '失败')
  if (observationResult.cost) {
    parts.push('cost=' + observationResult.cost)
  }
  if (observationResult.error) {
    parts.push('error=' + compactLogText(observationResult.error, 80))
  }
  let data = observationResult.data || {}
  if (data.ocrText) {
    parts.push('ocr=' + compactLogText(data.ocrText, 40))
  }
  if (data.accessibility) {
    parts.push('accessibility=已获取')
  }
  if (data.vision) {
    parts.push('vision=已获取')
  }
  if (parts.length === 1 && data.name) {
    parts.push(data.name)
  }
  return parts.join(' / ')
}

function updateButtons () {
  ui.run(function () {
    if (!window || !window.start || !window.pause) {
      return
    }
    if (ctx.state === STATE.RUNNING) {
      window.start.setText('运行中')
      window.pause.setText('暂停任务')
      changeButtonStyle('start', null, '#9E9E9E')
      changeButtonStyle('pause', null, '#FF9800')
    } else if (ctx.state === STATE.PAUSED) {
      window.start.setText('运行中')
      window.pause.setText('继续任务')
      changeButtonStyle('start', null, '#9E9E9E')
      changeButtonStyle('pause', null, '#3FBE7B')
    } else if (ctx.state === STATE.STARTING) {
      window.start.setText('准备中')
      window.pause.setText('暂停任务')
      changeButtonStyle('start', null, '#9E9E9E')
      changeButtonStyle('pause', null, '#607D8B')
    } else {
      window.start.setText('开始任务')
      window.pause.setText('暂停任务')
      changeButtonStyle('start', null, '#3FBE7B')
      changeButtonStyle('pause', null, '#607D8B')
    }
  })
}

function setButtonStyle (btnId, color, rippleColor) {
  let shapeDrawable = new GradientDrawable()
  shapeDrawable.setShape(GradientDrawable.RECTANGLE)
  let radius = util.java.array('float', 8)
  for (let i = 0; i < 8; i++) {
    radius[i] = 20
  }
  shapeDrawable.setCornerRadii(radius)
  shapeDrawable.setColor(colors.parseColor(color || '#3FBE7B'))
  shapeDrawable.setPadding(10, 10, 10, 10)
  ctx.btnDrawables[btnId] = shapeDrawable
  let btn = window[btnId]
  btn.setShadowLayer(10, 5, 5, colors.parseColor('#888888'))
  btn.setBackground(new RippleDrawable(ColorStateList.valueOf(colors.parseColor(rippleColor || '#27985C')), shapeDrawable, null))
}

function changeButtonStyle (btnId, handler, color, storkColor) {
  let drawable = ctx.btnDrawables[btnId]
  if (!drawable) {
    return
  }
  handler = handler || function (shapeDrawable) {
    color && shapeDrawable.setColor(colors.parseColor(color))
    storkColor && shapeDrawable.setStroke(5, colors.parseColor(storkColor))
  }
  handler(drawable)
}
