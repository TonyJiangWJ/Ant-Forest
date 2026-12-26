/**
 * 蚂蚁森林任务执行脚本 v4 实战版
 *
 * 功能：
 * 1. 悬浮按钮控制开始/停止
 * 2. 支持滚动扫描任务
 * 3. 支持仅浏览模式 / 首屏模式
 * 4. 任务执行后自动判断“立即领取”
 * 5. 返回任务列表失败时停止后续任务
 * 6. 增加任务超时、失败次数控制、失败任务记录
 * 7. 增加“重置执行记录”按钮
 *
 * 使用前：
 * - 请手动进入蚂蚁森林任务页面
 */

;(function dailyForestTaskRunnerEntry () {
require('../config.js')(runtime, global)
let sRequire = require('../lib/SingletonRequirer.js')(runtime, global)

let automator = sRequire('Automator')
let widgetUtils = sRequire('WidgetUtils')
let commonFunction = sRequire('CommonFunction')
let runningQueueDispatcher = sRequire('RunningQueueDispatcher')
let FloatyInstance = sRequire('FloatyUtil')
let LogFloaty = sRequire('LogFloaty')
let WarningFloaty = sRequire('WarningFloaty')
let dailyTaskLogUtils = sRequire('LogUtils')
let debugInfo = dailyTaskLogUtils.debugInfo
let warnInfo = dailyTaskLogUtils.warnInfo
let errorInfo = dailyTaskLogUtils.errorInfo
let infoLog = dailyTaskLogUtils.infoLog
let logInfo = dailyTaskLogUtils.logInfo

let SimpleFloatyButton = require('../lib/FloatyButtonSimple.js')
let unlocker = require('../lib/Unlock.js')

let currentEngine = engines.myEngine()
let runningEngines = engines.all()
let currentSource = currentEngine.getSource() + ''
if (runningEngines.length > 1) {
  runningEngines.forEach(function (compareEngine) {
    let compareSource = compareEngine.getSource() + ''
    if (compareEngine.id !== currentEngine.id && compareSource === currentSource) {
      compareEngine.forceStop()
    }
  })
}

runningQueueDispatcher.addRunningTask()

if (!FloatyInstance.init()) {
  toastLog('初始化悬浮窗失败')
  exit()
}
FloatyInstance.enableLog()

if (!commonFunction.ensureAccessibilityEnabled()) {
  errorInfo('获取无障碍权限失败')
  exit()
}
commonFunction.autoSetUpBangOffset(true)

let CONTEXT = {
  autoRunning: false,
  manualOperationRunning: false,
  stopRequested: false,
  workerThread: null,
  executedKeys: {},
  pageVisitedKeys: {},
  lastRenewalMillis: 0,
  failedTasks: [],
  currentTaskInfo: null,
  onlyBrowseMode: false,
  firstScreenOnly: false,
  shouldStopByBackFail: false,
  maxLoop: 80,
  maxScrollCount: 20,
  browseDuration: 16000,
  normalStayTime: 8000,
  taskTimeout: 35000,
  backCheckTimes: 10,
  backRetryRound: 3,
  maxFailCount: 5,
  currentFailCount: 0,
  whiteList: [],
  blackList: [],
  actionKeywords: [
    '去看看',
    '去完成',
    '去参与',
    '去开启',
    '去领取',
    '去打卡',
    '逛一逛',
    '一键浇水',
    '继续看',
    '去践行'
  ]
}

let clickButtons = new SimpleFloatyButton('forestTaskRunnerV4', [
  {
    id: 'autoRun',
    text: '开始自动任务',
    onClick: function () {
      if (CONTEXT.autoRunning) {
        requestStopAutoRun()
      } else {
        startAutoRun()
      }
    }
  },
  {
    id: 'browseOnly',
    text: '仅浏览:关',
    onClick: function () {
      CONTEXT.onlyBrowseMode = !CONTEXT.onlyBrowseMode
      clickButtons.changeButtonText('browseOnly', '仅浏览:' + (CONTEXT.onlyBrowseMode ? '开' : '关'))
      LogFloaty.pushLog('仅浏览模式：' + (CONTEXT.onlyBrowseMode ? '开启' : '关闭'))
    }
  },
  {
    id: 'firstScreen',
    text: '首屏模式:关',
    onClick: function () {
      CONTEXT.firstScreenOnly = !CONTEXT.firstScreenOnly
      clickButtons.changeButtonText('firstScreen', '首屏模式:' + (CONTEXT.firstScreenOnly ? '开' : '关'))
      LogFloaty.pushLog('首屏模式：' + (CONTEXT.firstScreenOnly ? '开启' : '关闭'))
    }
  },
  {
    id: 'runOne',
    text: '执行一个任务',
    onClick: function () {
      if (!beginManualOperation('单步执行')) {
        return
      }
      threads.start(function () {
        try {
          prepareEnv()
          if (!ensureInTaskList()) {
            return
          }
          let task = findNextExecutableTask()
          if (!task) {
            toastLog('当前没有可执行任务')
            return
          }
          CONTEXT.executedKeys[buildTaskKey(task)] = true
          executeOneTask(task, 1)
        } catch (e) {
          errorInfo(['单步执行异常: {}', e], true)
          commonFunction.printExceptionStack(e)
        } finally {
          CONTEXT.manualOperationRunning = false
        }
      })
    }
  },
  {
    id: 'scan',
    text: '扫描任务',
    onClick: function () {
      if (!beginManualOperation('扫描任务')) {
        return
      }
      threads.start(function () {
        try {
          prepareEnv()
          if (!ensureInTaskList()) {
            return
          }
          scanAllTasks()
        } catch (e) {
          errorInfo(['扫描任务异常: {}', e], true)
          commonFunction.printExceptionStack(e)
        } finally {
          CONTEXT.manualOperationRunning = false
        }
      })
    }
  },
  {
    id: 'reset',
    text: '重置记录',
    onClick: function () {
      if (CONTEXT.autoRunning || CONTEXT.manualOperationRunning) {
        toastLog('任务执行中，暂不能重置记录')
        return
      }
      CONTEXT.executedKeys = {}
      CONTEXT.pageVisitedKeys = {}
      CONTEXT.failedTasks = []
      CONTEXT.currentFailCount = 0
      LogFloaty.pushLog('已重置执行记录')
      toastLog('已重置执行记录')
    }
  }
])

commonFunction.registerOnEngineRemoved(function () {
  try {
    CONTEXT.stopRequested = true
    CONTEXT.autoRunning = false
    runningQueueDispatcher.removeRunningTask(true)
  } catch (e) { }
}, 'forest-task-v4-main')

LogFloaty.pushLog('脚本已启动，请进入蚂蚁森林任务页')
setInterval(function () {
  renewRunningTaskIfNeeded(true)
}, 30000)

function renewRunningTaskIfNeeded (force) {
  let now = new Date().getTime()
  if (force || now - CONTEXT.lastRenewalMillis >= 30000) {
    runningQueueDispatcher.renewalRunningTask()
    CONTEXT.lastRenewalMillis = now
  }
}

function beginManualOperation (operationName) {
  if (CONTEXT.autoRunning || CONTEXT.manualOperationRunning) {
    toastLog((CONTEXT.autoRunning ? '自动执行' : '其他操作') + '进行中，请先停止或等待完成')
    return false
  }
  CONTEXT.manualOperationRunning = true
  LogFloaty.pushLog('开始' + operationName)
  return true
}

function startAutoRun () {
  if (CONTEXT.manualOperationRunning) {
    toastLog('手动操作进行中，请等待完成')
    return
  }
  CONTEXT.autoRunning = true
  CONTEXT.stopRequested = false
  CONTEXT.shouldStopByBackFail = false
  CONTEXT.currentFailCount = 0
  clickButtons.changeButtonText('autoRun', '停止自动任务')
  clickButtons.changeButtonStyle('autoRun', null, '#FF753A')
  LogFloaty.pushLog('开始自动执行任务')

  CONTEXT.workerThread = threads.start(function () {
    try {
      prepareEnv()
      if (!ensureInTaskList()) {
        errorInfo('当前不在任务列表页，停止执行', true)
        return
      }
      executeTasksWithScroll()
    } catch (e) {
      errorInfo(['自动执行异常: {}', e], true)
      commonFunction.printExceptionStack(e)
    } finally {
      CONTEXT.autoRunning = false
      CONTEXT.stopRequested = false
      clickButtons.changeButtonText('autoRun', '开始自动任务')
      clickButtons.changeButtonStyle('autoRun', null, '#3FBE7B')
      dumpFailedTasks()
      LogFloaty.pushLog('自动任务已结束')
    }
  })
}

function requestStopAutoRun () {
  CONTEXT.stopRequested = true
  clickButtons.changeButtonText('autoRun', '停止中...')
  clickButtons.changeButtonStyle('autoRun', null, '#E91E63')
  LogFloaty.pushWarningLog('已请求停止')
}

function prepareEnv () {
  try {
    unlocker.exec()
  } catch (e) {
    warnInfo('解锁执行异常，继续尝试')
  }
}

function executeTasksWithScroll () {
  let noNewTaskRounds = 0
  let scrollCount = 0

  for (let loop = 1; loop <= CONTEXT.maxLoop; loop++) {
    renewRunningTaskIfNeeded(false)
    if (CONTEXT.stopRequested) {
      warnInfo('检测到停止请求，结束执行')
      break
    }

    if (CONTEXT.shouldStopByBackFail) {
      errorInfo('因返回任务列表失败，停止执行后续任务', true)
      break
    }

    if (CONTEXT.currentFailCount >= CONTEXT.maxFailCount) {
      errorInfo(['失败次数已达上限：{}，停止执行', CONTEXT.maxFailCount], true)
      LogFloaty.pushErrorLog('失败次数过多，停止执行')
      break
    }

    LogFloaty.pushLog('第' + loop + '轮查找任务')
    let task = findNextExecutableTask()

    if (task) {
      noNewTaskRounds = 0
      let key = buildTaskKey(task)
      if (!CONTEXT.executedKeys[key]) {
        CONTEXT.executedKeys[key] = true
        let success = executeOneTask(task, loop)
        if (!success) {
          CONTEXT.currentFailCount++
          warnInfo(['当前累计失败次数：{}', CONTEXT.currentFailCount], true)
          if (CONTEXT.shouldStopByBackFail) {
            break
          }
        } else {
          CONTEXT.currentFailCount = 0
        }
        sleep(1500)
      }
      continue
    }

    if (CONTEXT.firstScreenOnly) {
      logInfo('首屏模式开启，当前无可执行任务，结束')
      break
    }

    noNewTaskRounds++
    if (noNewTaskRounds > 2) {
      if (scrollCount >= CONTEXT.maxScrollCount) {
        logInfo('滚动次数达到上限，结束')
        break
      }
      let scrolled = scrollTaskContainerDown()
      if (!scrolled) {
        logInfo('无法继续滚动，结束')
        break
      }
      scrollCount++
      sleep(1800)
    }
  }
}

function executeOneTask (task, index) {
  CONTEXT.currentTaskInfo = task
  let taskDesc = '[' + task.taskType + '] ' + (task.taskName || '未知任务') + ' -> ' + task.actionText
  logInfo(['开始执行第{}个任务：{}', index, taskDesc], true)
  LogFloaty.pushLog('执行任务：' + taskDesc)
  showTaskRegion(task)

  let success = false
  let taskStart = new Date().getTime()

  try {
    if (!clickTask(task)) {
      recordFailedTask(task, '任务按钮点击失败')
      return false
    }

    sleep(2500)

    success = executeTaskWithTimeout(task, taskStart)
    if (!success) {
      recordFailedTask(task, '任务执行超时或失败')
      forceTryBackToTaskList()
      return false
    }

    tryClickImmediateClaimAfterTask()

    let backSuccess = backToTaskListStrict()
    if (!backSuccess) {
      CONTEXT.shouldStopByBackFail = true
      recordFailedTask(task, '任务结束后无法返回任务列表')
      errorInfo(['任务执行后无法返回任务列表：{} -> {}', task.taskName || '未知任务', task.actionText], true)
      LogFloaty.pushErrorLog('返回任务列表失败，停止后续任务')
      return false
    }

    return true
  } catch (e) {
    recordFailedTask(task, '任务执行异常: ' + e)
    errorInfo(['任务执行异常: {}', e], true)
    commonFunction.printExceptionStack(e)
    forceTryBackToTaskList()
    return false
  } finally {
    WarningFloaty.clearAll()
  }
}

function executeTaskWithTimeout (task, taskStart) {
  while (new Date().getTime() - taskStart < CONTEXT.taskTimeout) {
    if (CONTEXT.stopRequested) {
      return false
    }

    let elapsed = new Date().getTime() - taskStart
    let remain = parseInt((CONTEXT.taskTimeout - elapsed) / 1000)
    if (remain < 0) remain = 0
    LogFloaty.replaceLastLog('执行中：' + (task.taskName || task.actionText) + ' 剩余超时：' + remain + 's')

    if (executeTaskStep(task, taskStart)) {
      return true
    }
    sleep(800)
  }
  errorInfo(['任务执行超时：{} -> {}', task.taskName || '未知任务', task.actionText], true)
  return false
}

function executeTaskStep (task, taskStart) {
  switch (task.taskType) {
    case 'browse':
      return executeBrowseTask(task, taskStart)
    case 'claim':
      return executeClaimTask(task, taskStart)
    case 'sign':
      return executeSignTask(task, taskStart)
    case 'water':
      return executeWaterTask(task, taskStart)
    case 'open':
      return executeOpenTask(task, taskStart)
    default:
      return executeDefaultTask(task, taskStart)
  }
}

function executeBrowseTask (task, taskStart) {
  let elapsed = new Date().getTime() - taskStart
  if (elapsed < CONTEXT.browseDuration) {
    if (parseInt(elapsed / 1000) % 2 === 0) {
      automator.randomScrollDown()
    } else {
      automator.randomScrollUp()
    }
    tryHandleInnerButtons(['允许', '同意', '确认', '继续', '打开'])
    return false
  }
  return true
}

function executeClaimTask (task, taskStart) {
  if (tryHandleInnerButtons(['立即领取', '领取', '收下', '确认', '知道了'])) {
    sleep(1200)
  }
  return new Date().getTime() - taskStart > 5000
}

function executeSignTask (task, taskStart) {
  if (tryHandleInnerButtons(['打卡', '立即打卡', '签到', '去打卡', '确认', '确定'])) {
    sleep(1200)
  }
  return new Date().getTime() - taskStart > 6000
}

function executeWaterTask (task, taskStart) {
  if (tryHandleInnerButtons(['一键浇水', '浇水', '确认', '确定', '继续'])) {
    sleep(1200)
  }
  return new Date().getTime() - taskStart > 5000
}

function executeOpenTask (task, taskStart) {
  tryHandleInnerButtons(['允许', '同意', '确认', '打开', '继续', '去完成', '立即前往'])
  return new Date().getTime() - taskStart > CONTEXT.normalStayTime
}

function executeDefaultTask (task, taskStart) {
  tryHandleInnerButtons(['允许', '同意', '确认', '继续', '打开', '确定'])
  return new Date().getTime() - taskStart > CONTEXT.normalStayTime
}

function tryClickImmediateClaimAfterTask () {
  let clicked = false
  let endTime = new Date().getTime() + 6000
  while (new Date().getTime() < endTime) {
    if (CONTEXT.stopRequested) {
      break
    }
    let claimBtn = widgetUtils.widgetGetOne('立即领取', 800)
    if (claimBtn && claimBtn.visibleToUser()) {
      try {
        LogFloaty.pushLog('检测到“立即领取”，自动点击')
        automator.clickCenter(claimBtn)
        clicked = true
        sleep(1500)
        tryHandleInnerButtons(['领取', '收下', '确认', '知道了'])
      } catch (e) {
        warnInfo(['点击立即领取失败: {}', e])
        break
      }
    } else {
      break
    }
  }
  return clicked
}

function backToTaskListStrict () {
  LogFloaty.pushLog('尝试返回任务列表')
  for (let round = 1; round <= CONTEXT.backRetryRound; round++) {
    let success = backToTaskListOnce(round)
    if (success) {
      LogFloaty.pushLog('已回到任务列表')
      return true
    }
    warnInfo(['第{}轮返回任务列表失败，继续重试', round])
    sleep(1500)
  }
  errorInfo('多轮返回后仍无法确认回到任务列表', true)
  return false
}

function backToTaskListOnce (round) {
  for (let i = 0; i < CONTEXT.backCheckTimes; i++) {
    if (isInTaskList()) {
      return true
    }

    let closeBtn = desc('关闭').findOne(400)
    if (closeBtn && closeBtn.visibleToUser()) {
      try {
        logInfo(['第{}轮-第{}次：点击关闭按钮', round, i + 1])
        automator.clickCenter(closeBtn)
        sleep(1500)
        if (isInTaskList()) {
          return true
        }
      } catch (e) { }
    }

    let backBtn = desc('返回').findOne(300)
    if (backBtn && backBtn.visibleToUser()) {
      try {
        logInfo(['第{}轮-第{}次：点击返回按钮', round, i + 1])
        automator.clickCenter(backBtn)
        sleep(1500)
        if (isInTaskList()) {
          return true
        }
      } catch (e) { }
    }

    logInfo(['第{}轮-第{}次：执行系统返回', round, i + 1])
    automator.back()
    sleep(1800)

    tryClickImmediateClaimAfterTask()
  }
  return false
}

function forceTryBackToTaskList () {
  warnInfo('开始执行失败后的强制回退')
  for (let i = 0; i < 8; i++) {
    if (isInTaskList()) {
      return true
    }
    automator.back()
    sleep(1500)
    tryClickImmediateClaimAfterTask()
  }
  return isInTaskList()
}

function ensureInTaskList () {
  if (isInTaskList()) {
    return true
  }
  errorInfo('未检测到任务列表页', true)
  return false
}

function isInTaskList () {
  let title = widgetUtils.widgetGetOne('蚂蚁森林', 500)
  if (!title) {
    return false
  }

  let hasAction = false
  for (let i = 0; i < CONTEXT.actionKeywords.length; i++) {
    let btn = widgetUtils.widgetGetOne(CONTEXT.actionKeywords[i], 200)
    if (btn && btn.visibleToUser()) {
      hasAction = true
      break
    }
  }

  let hasAnchor = widgetUtils.widgetGetOne('更多任务', 200) ||
    widgetUtils.widgetGetOne('限时挑战', 200) ||
    widgetUtils.widgetGetOne('森林广场', 200) ||
    widgetUtils.widgetGetOne('逛一逛神奇海洋', 200)

  return !!(hasAction || hasAnchor)
}

function scanAllTasks () {
  let allTasks = []
  let seenMap = {}
  let samePageCount = 0
  let localVisitedPages = {}

  for (let i = 0; i < (CONTEXT.firstScreenOnly ? 1 : CONTEXT.maxScrollCount); i++) {
    let tasks = findAllExecutableTasks()
    tasks.forEach(function (task) {
      let key = buildTaskKey(task)
      if (!seenMap[key]) {
        seenMap[key] = true
        allTasks.push(task)
      }
    })

    let pageMark = buildCurrentPageMark(tasks)
    if (localVisitedPages[pageMark]) {
      samePageCount++
    } else {
      localVisitedPages[pageMark] = true
      samePageCount = 0
    }

    if (samePageCount >= 2 || CONTEXT.firstScreenOnly) {
      break
    }

    if (!scrollTaskContainerDown()) {
      break
    }
    sleep(1500)
  }

  logInfo('扫描到的任务列表：')
  allTasks.forEach(function (task, idx) {
    logInfo(['{}. [{}] {} -> {}', idx + 1, task.taskType, task.taskName || '未知任务', task.actionText])
  })
  LogFloaty.pushLog('扫描完成，共 ' + allTasks.length + ' 个任务')
  toastLog('扫描完成，共 ' + allTasks.length + ' 个任务')
}

function findNextExecutableTask () {
  let candidates = findAllExecutableTasks()
  if (!candidates || candidates.length === 0) {
    return null
  }

  candidates.sort(function (a, b) {
    if (Math.abs(a.bounds.top - b.bounds.top) > 20) {
      return a.bounds.top - b.bounds.top
    }
    return a.bounds.left - b.bounds.left
  })

  for (let i = 0; i < candidates.length; i++) {
    let task = candidates[i]
    let key = buildTaskKey(task)
    if (!CONTEXT.executedKeys[key]) {
      return task
    }
  }
  return null
}

function findAllExecutableTasks () {
  let result = []
  let buttons = className('android.widget.Button').visibleToUser(true).find()
  if (!buttons || buttons.empty()) {
    return []
  }

  buttons.forEach(function (btn) {
    try {
      let actionText = safeText(btn) || safeDesc(btn)
      if (!actionText || CONTEXT.actionKeywords.indexOf(actionText) < 0) {
        return
      }
      let task = buildTaskInfo(btn)
      if (!task || !isValidActionButton(task)) {
        return
      }
      fillTaskName(task)
      fillTaskType(task)
      if (!isTaskAllowed(task)) {
        return
      }
      result.push(task)
    } catch (e) { }
  })

  return distinctTasks(result)
}

function buildTaskInfo (btn) {
  if (!btn) return null
  let bounds = btn.bounds()
  return {
    node: btn,
    actionText: safeText(btn) || safeDesc(btn),
    bounds: bounds,
    centerX: bounds.centerX(),
    centerY: bounds.centerY(),
    taskName: '',
    taskType: 'unknown'
  }
}

function fillTaskName (task) {
  let btn = task.node
  let parent = null
  let container = null
  let taskName = ''

  try {
    parent = btn.parent()
    container = parent ? parent.parent() : null
  } catch (e) { }

  if (container) {
    taskName = findTextInContainer(container, task.actionText)
    task.identityText = buildTaskIdentityText(container, task.actionText)
  }
  if (!taskName && parent) {
    taskName = findTextInContainer(parent, task.actionText)
  }
  if (!task.identityText && parent) {
    task.identityText = buildTaskIdentityText(parent, task.actionText)
  }
  if (!taskName) {
    taskName = task.actionText
  }
  task.taskName = taskName
}

function buildTaskIdentityText (container, actionText) {
  try {
    let identityParts = []
    collectTextFromNode(container, identityParts)
    return identityParts.filter(function (text, index, allTexts) {
      return text && text.trim() && text !== actionText && allTexts.indexOf(text) === index
    }).join('|').replace(/\s+/g, '')
  } catch (e) {
    return ''
  }
}

function findTextInContainer (container, actionText) {
  try {
    let texts = []
    collectTextFromNode(container, texts)
    texts = texts.filter(function (txt) {
      return txt && txt.trim() && txt !== actionText && !isPureActionText(txt)
    })
    if (texts.length > 0) {
      texts.sort(function (a, b) {
        return a.length - b.length
      })
      return texts[0]
    }
  } catch (e) { }
  return ''
}

function collectTextFromNode (node, result) {
  if (!node) return
  try {
    let t = safeText(node)
    if (t) result.push(t)
  } catch (e) { }

  try {
    let childCount = node.childCount()
    for (let i = 0; i < childCount; i++) {
      collectTextFromNode(node.child(i), result)
    }
  } catch (e) { }
}

function isPureActionText (text) {
  return [
    '去看看', '去完成', '去参与', '去开启', '去领取', '去打卡',
    '逛一逛', '一键浇水', '继续看', '去践行',
    '已完成', '已领取', '今日完成', '立即领取'
  ].indexOf(text) >= 0
}

function fillTaskType (task) {
  let action = task.actionText
  let name = task.taskName || ''

  if (action === '逛一逛' || action === '去看看' || action === '继续看') {
    task.taskType = 'browse'
    return
  }
  if (action === '去领取') {
    task.taskType = 'claim'
    return
  }
  if (action === '去打卡') {
    task.taskType = 'sign'
    return
  }
  if (action === '一键浇水') {
    task.taskType = 'water'
    return
  }
  if (action === '去参与' || action === '去开启' || action === '去践行') {
    task.taskType = 'open'
    return
  }
  if (action === '去完成') {
    if (/逛|浏览|看看|神奇海洋|淘金币|支付宝就业|芝麻攒粒攻略|大众点评|快手/.test(name)) {
      task.taskType = 'browse'
    } else {
      task.taskType = 'open'
    }
    return
  }
  task.taskType = 'unknown'
}

function isTaskAllowed (task) {
  let name = task.taskName || ''
  let action = task.actionText || ''
  let combined = name + '|' + action

  for (let i = 0; i < CONTEXT.blackList.length; i++) {
    let black = CONTEXT.blackList[i]
    if (combined.indexOf(black) >= 0 || name.indexOf(black) >= 0 || action.indexOf(black) >= 0) {
      return false
    }
  }

  if (CONTEXT.onlyBrowseMode && task.taskType !== 'browse') {
    return false
  }

  if (CONTEXT.whiteList && CONTEXT.whiteList.length > 0) {
    let matched = false
    for (let i = 0; i < CONTEXT.whiteList.length; i++) {
      let white = CONTEXT.whiteList[i]
      if (combined.indexOf(white) >= 0 || name.indexOf(white) >= 0 || action.indexOf(white) >= 0) {
        matched = true
        break
      }
    }
    return matched
  }

  return true
}

function isValidActionButton (task) {
  if (!task || !task.node) return false
  if (!task.node.visibleToUser()) return false
  if (!task.node.clickable()) return false
  if (!task.actionText) return false
  if (task.bounds.top < 500) return false

  let excludeTexts = ['已完成', '已领取', '今日完成', '关闭奖励弹窗', '立即领取']
  return excludeTexts.indexOf(task.actionText) < 0
}

function distinctTasks (taskList) {
  let result = []
  let map = {}
  taskList.forEach(function (task) {
    let key = buildTaskKey(task)
    if (!map[key]) {
      map[key] = true
      result.push(task)
    }
  })
  return result
}

function clickTask (task) {
  try {
    return automator.clickCenter(task.node)
  } catch (e) {
    return automator.click(task.centerX, task.centerY)
  }
}

function tryHandleInnerButtons (buttonTexts) {
  let innerButtons = buttonTexts || ['允许', '同意', '确认', '继续', '打开', '确定', '领取', '收下']
  for (let i = 0; i < innerButtons.length; i++) {
    let btn = widgetUtils.widgetGetOne(innerButtons[i], 300)
    if (btn && btn.visibleToUser()) {
      try {
        automator.clickCenter(btn)
        sleep(1200)
        return true
      } catch (e) { }
    }
  }
  return false
}

function scrollTaskContainerDown () {
  try {
    let beforeMark = buildCurrentPageMark(findAllExecutableTasks())
    automator.randomScrollDown()
    sleep(1200)
    let afterMark = buildCurrentPageMark(findAllExecutableTasks())
    if (beforeMark === afterMark) {
      debugInfo(['滚动前后页面标记未变化：{}', beforeMark])
      return false
    }
    CONTEXT.pageVisitedKeys[afterMark] = true
    return true
  } catch (e) {
    warnInfo(['滚动任务列表异常：{}', e])
    return false
  }
}

function showTaskRegion (task) {
  try {
    let b = task.bounds
    WarningFloaty.clearAll()
    WarningFloaty.addRectangle(
      (task.taskName || '任务') + ' -> ' + task.actionText,
      [b.left, b.top, b.width(), b.height()],
      '#00FF00',
      1
    )
  } catch (e) { }
}

function recordFailedTask (task, reason) {
  let item = {
    taskName: task ? (task.taskName || '未知任务') : '未知任务',
    actionText: task ? (task.actionText || '') : '',
    taskType: task ? (task.taskType || '') : '',
    reason: reason || '未知原因',
    time: new Date().toLocaleString()
  }
  CONTEXT.failedTasks.push(item)
  errorInfo(['任务失败记录：{} -> {}，原因：{}', item.taskName, item.actionText, item.reason], true)
  LogFloaty.pushErrorLog('失败：' + item.taskName + ' -> ' + item.actionText)
}

function dumpFailedTasks () {
  if (!CONTEXT.failedTasks || CONTEXT.failedTasks.length === 0) {
    logInfo('本次执行无失败任务')
    return
  }
  errorInfo(['本次执行共失败 {} 个任务：', CONTEXT.failedTasks.length], true)
  CONTEXT.failedTasks.forEach(function (item, idx) {
    errorInfo(['{}. [{}] {} -> {}，原因：{}，时间：{}',
      idx + 1,
      item.taskType,
      item.taskName,
      item.actionText,
      item.reason,
      item.time
    ])
  })
}

function buildCurrentPageMark (tasks) {
  if (!tasks || tasks.length === 0) return 'EMPTY_PAGE'
  return tasks.map(function (task) {
    return buildTaskKey(task) + '@' + task.bounds.left + ',' + task.bounds.top
  }).join('|')
}

function buildTaskKey (task) {
  return [
    (task.identityText || task.taskName || '').replace(/\s+/g, ''),
    task.actionText || '',
    task.taskType || 'unknown'
  ].join('_')
}

function safeText (widget) {
  try {
    return widget.text() || ''
  } catch (e) {
    return ''
  }
}

function safeDesc (widget) {
  try {
    return widget.desc() || ''
  } catch (e) {
    return ''
  }
}
})()