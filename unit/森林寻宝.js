let currentEngine = engines.myEngine()
let runningEngines = engines.all()
let runningSize = runningEngines.length
let currentSource = currentEngine.getSource() + ''
if (runningSize > 1) {
  runningEngines.forEach(compareEngine => {
    let compareSource = compareEngine.getSource() + ''
    if (currentEngine.id !== compareEngine.id && compareSource === currentSource) {
      // 强制关闭同名的脚本
      compareEngine.forceStop()
    }
  })
}

let { config } = require('../config.js')(runtime, global)
let sRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let automator = sRequire('Automator')
let { debugInfo, errorInfo } = sRequire('LogUtils')
let commonFunction = sRequire('CommonFunction')
let widgetUtils = sRequire('WidgetUtils')
require('../lib/ResourceMonitor.js')(runtime, global)
let FloatyInstance = sRequire('FloatyUtil')
let LogFloaty = sRequire('LogFloaty')
let localOcrUtil = require('../lib/LocalOcrUtil.js')
let SimpleFloatyButton = require('../lib/FloatyButtonSimple.js')
let unlocker = require('../lib/Unlock.js')
let runningQueueDispatcher = sRequire('RunningQueueDispatcher')

let treasureOpenAlipayPackageName = config.package_name || 'com.eg.android.AlipayGphone'
let treasureOpenForestScheme = 'alipays://platformapi/startapp?appId=60000002'
let treasurePageText = /^(抽奖明细|一键连抽(\d+次)?|还有\d+次机会.*|.+公益林)$/
let drawResultText = /^\s*(抽奖结果|再抽\s*\d+\s*次|做任务继续抽|开心收下|知道了|关闭抽奖结果)\s*$/
let drawPageOcrText = /(一键连抽|抽奖明细|明日再来|立即抽奖)/
let browseTaskAction = /^(去逛逛|去看看|继续看)$/
let taskRowAction = /^(去逛逛|去看看|继续看|去参与|签到|去兑换|领取|已完成|已领取)$/
let fixedBrowseTaskName = /去森林市集逛一逛|去物种集卡得机会/
let unsafeBrowseTask = /快手|抖音|淘宝|拼多多|下单|购买/
let skipBrowseReward = /^放弃奖励$/
let maxDynamicBrowseTaskCount = 5
let maxDrawCount = 20
let maxDailyAutoRetryCount = 5
let retryIntervalMinutes = 5
let retryStorageKey = 'forest_treasure_hunt_retry_state'
let treasureHuntLogCategory = 'treasureHunt'
let treasureHuntStatusReplaceKey = 'treasureHunt:status'
let TREASURE_HUNT_LOG_COLOR = {
  WAITING: '#9E9E9E',
  ACTION: '#4CAF50',
  RECOVERING: '#FF9800',
  FINISH: '#3FBE7B',
  WARNING: '#FF9800',
  FAILURE: '#F44336'
}
let CONTEXT = {
  activeTabIndex: -1,
  tabSignatures: {},
  drawExecuteCount: 0,
  drawEnd: false,
  continueTaskRetryCount: 0
}

let executeArguments = config.parseExecArgv()
let executeByTimeTask = !!(currentEngine.execArgv && currentEngine.execArgv.intent) || executeArguments.executeByDispatcher
let unlockStarted = false
commonFunction.registerOnEngineRemoved(function () {
  if (!executeByTimeTask || !unlockStarted) {
    runningQueueDispatcher.removeRunningTask()
    return
  }
  try {
    config.resetBrightness && config.resetBrightness()
    if (config.auto_lock === true && unlocker.needRelock() === true) {
      debugInfo('重新锁定屏幕')
      automator.lockScreen()
    }
  } finally {
    runningQueueDispatcher.removeRunningTask(true, true, () => {
      unlocker.saveNeedRelock()
      config.isRunning = false
    })
  }
}, 'main')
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
config.show_debug_log = true
commonFunction.autoSetUpBangOffset(true)

if (executeByTimeTask) {
  unlockStarted = true
  try {
    unlocker.exec()
  } catch (e) {
    if (/无障碍/.test(e + '')) {
      commonFunction.disableAccessibilityAndRestart()
    }
    if (!config.forceStop) {
      errorInfo('解锁发生异常, 三分钟后重新开始' + e)
      commonFunction.printExceptionStack(e)
      commonFunction.setUpAutoStart(3)
      runningQueueDispatcher.removeRunningTask()
      exit()
    }
  }
  commonFunction.showCommonDialogAndWait('森林寻宝')
}

let clickButtons = new SimpleFloatyButton('clickBalls', [
  {
    id: 'openTreasureHunt',
    text: '主动打开并执行任务',
    onClick: function () {
      executeTreasureHuntWorkflow()
    }
  },
  {
    id: 'hangout',
    text: '开始逛一逛',
    hide: executeByTimeTask,
    onClick: function () {
      toastLog('请手动进入逛一逛界面，自动上下滑动15秒')
      clickButtons.changeButtonStyle('hangout', null, '#FF753A')
      executeBrowseWaitAndScroll('手动逛一逛')
      clickButtons.changeButtonStyle('hangout', null, '#3FBE7B')
    }
  },
  {
    id: 'draw',
    text: '自动抽奖',
    hide: executeByTimeTask,
    onClick: function () {
      if (!waitForTreasureHuntPage(1500)) {
        finishTreasureHuntStatus(false, '请先打开森林寻宝页面')
        return
      }
      try {
        CONTEXT.activeTabIndex = -1
        let success = doDraw(Object.create(null))
        finishTreasureHuntStatus(success, success ? '当前活动抽奖流程结束' : '无法确认抽奖状态，请检查页面')
      } catch (e) {
        commonFunction.printExceptionStack(e)
        finishTreasureHuntStatus(false, '抽奖异常：' + e)
      } finally {
        CONTEXT.activeTabIndex = -1
      }
    }
  }
])
let clickButtonWindow = clickButtons.window

ui.run(() => {
  clickButtonWindow.setPosition(config.device_width * 0.05, config.device_height * 0.7)
})
updateTreasureHuntStatus('waiting', '森林寻宝待启动', '点击主动打开并执行任务', 'breathe', TREASURE_HUNT_LOG_COLOR.WAITING)
// 保持运行（手动模式保活；定时任务模式执行完清理并正常退出）
let keepAliveTimer = executeByTimeTask ? null : setInterval(function () { }, 1000)


function readTodayDateKey() {
  let now = new Date()
  let month = now.getMonth() + 1
  let day = now.getDate()
  return now.getFullYear() + '-' + (month < 10 ? '0' + month : month) + '-' + (day < 10 ? '0' + day : day)
}

function getRetryStorage() {
  try {
    return typeof storages !== 'undefined' && storages ? storages.create(retryStorageKey) : null
  } catch (e) {
    debugInfo('获取重试存储失败：' + e)
    return null
  }
}

function resetDailyRetryCount() {
  let storage = getRetryStorage()
  if (!storage) return
  try {
    storage.put('state', { date: readTodayDateKey(), count: 0 })
  } catch (e) {
    debugInfo('重置重试计数失败：' + e)
  }
}

function scheduleRetryIfIncomplete(reason) {
  if (!executeByTimeTask) {
    return false
  }
  let today = readTodayDateKey()
  let storage = getRetryStorage()
  let count = 0
  if (storage) {
    try {
      let state = storage.get('state')
      if (state && state.date === today && typeof state.count === 'number') {
        count = state.count
      }
    } catch (e) {
      debugInfo('读取重试计数失败：' + e)
    }
  }
  if (count >= maxDailyAutoRetryCount) {
    LogFloaty.pushWarningLog('今日自动重试已达上限（' + maxDailyAutoRetryCount + '次），不再预约定时重试：' + reason)
    return false
  }
  let nextCount = count + 1
  if (storage) {
    try {
      storage.put('state', { date: today, count: nextCount })
    } catch (e) {
      debugInfo('保存重试计数失败：' + e)
    }
  }
  LogFloaty.pushWarningLog('未能确认所有任务已完成（' + reason + '），预约' + retryIntervalMinutes + '分钟后重试（今日第' + nextCount + '/' + maxDailyAutoRetryCount + '次）')
  commonFunction.setUpAutoStart(retryIntervalMinutes)
  return true
}

if (executeByTimeTask) {
  clickButtons.data.clickExecuting = true
  let completedAll = executeTreasureHuntWorkflow()
  if (completedAll) {
    resetDailyRetryCount()
  }
  clickButtons.changeButtonText('openTreasureHunt', '主动打开并执行任务')
  clickButtons.changeButtonStyle('openTreasureHunt', null, '#3FBE7B')
  let limit = 5
  while (limit > 0) {
    clickButtons.changeButtonText('openTreasureHunt', '将在' + limit + '秒后自动退出')
    sleep(1000)
    limit--
  }
  if (keepAliveTimer) clearInterval(keepAliveTimer)
  exit()
}


function sleepIfNeeded(time) {
  if (time > 0) {
    sleep(time)
  }
}

function compactTreasureHuntText(value, maxLength) {
  if (value === null || typeof value === 'undefined') return ''
  let text = typeof value === 'string' ? value : JSON.stringify(value)
  text = text.replace(/\s+/g, ' ').trim()
  maxLength = maxLength || 120
  return text.length <= maxLength ? text : text.substring(0, maxLength - 3) + '...'
}

function updateTreasureHuntStatus(status, title, detail, animation, color) {
  if (LogFloaty.updateStatus) {
    LogFloaty.updateStatus({
      category: treasureHuntLogCategory,
      replaceKey: treasureHuntStatusReplaceKey,
      status: status,
      title: title,
      detail: compactTreasureHuntText(detail, 120),
      animation: animation,
      color: color,
      sticky: true,
      compact: true
    })
    return
  }
  LogFloaty.pushLog(title + (detail ? '：' + compactTreasureHuntText(detail, 120) : ''), color)
}

function finishTreasureHuntStatus(success, detail) {
  let status = success ? 'success' : 'failure'
  let title = success ? '森林寻宝执行完成' : '森林寻宝执行失败'
  let color = success ? TREASURE_HUNT_LOG_COLOR.FINISH : TREASURE_HUNT_LOG_COLOR.FAILURE
  let compactDetail = compactTreasureHuntText(detail, 120)
  debugInfo('[' + title + '] ' + compactDetail)
  if (LogFloaty.finishStatus) {
    LogFloaty.finishStatus({
      category: treasureHuntLogCategory,
      replaceKey: treasureHuntStatusReplaceKey,
      status: status,
      title: title,
      detail: compactDetail,
      color: color
    })
    return
  }
  updateTreasureHuntStatus(status, title, detail, success ? 'none' : 'flash_once', color)
}

function pushTreasureHuntEvent(replaceKey, title, detail, color, level) {
  if (LogFloaty.pushStructuredLog) {
    LogFloaty.pushStructuredLog({
      category: treasureHuntLogCategory,
      replaceKey: replaceKey,
      title: title,
      detail: compactTreasureHuntText(detail, 140),
      color: color,
      level: level || 'info',
      compact: true
    })
    return
  }
  LogFloaty.pushLog('[' + title + '] ' + compactTreasureHuntText(detail, 140), color)
}

function replaceTreasureHuntEvent(replaceKey, title, detail, color, level) {
  if (LogFloaty.replaceLogByKey) {
    LogFloaty.replaceLogByKey(replaceKey, {
      category: treasureHuntLogCategory,
      replaceKey: replaceKey,
      title: title,
      detail: compactTreasureHuntText(detail, 140),
      color: color,
      level: level || 'info',
      compact: true
    })
    return
  }
  LogFloaty.pushLog('[' + title + '] ' + compactTreasureHuntText(detail, 140), color)
}

function executeBrowseWaitAndScroll(taskName) {
  taskName = taskName || '逛一逛'
  let browseWaitSeconds = 15
  LogFloaty.pushLog('开始自动滑动浏览')
  updateTreasureHuntStatus('executing', '执行浏览等待', '任务=' + taskName, 'bar', TREASURE_HUNT_LOG_COLOR.ACTION)
  while (browseWaitSeconds-- > 0) {
    let start = new Date().getTime()
    let waitDetail = '任务=' + taskName + ' / 剩余=' + browseWaitSeconds + 's'
    LogFloaty.replaceLastLog('逛一逛 等待倒计时结束 剩余：' + browseWaitSeconds + 's')
    updateTreasureHuntStatus('executing', '执行浏览等待', waitDetail, 'bar', TREASURE_HUNT_LOG_COLOR.ACTION)
    replaceTreasureHuntEvent('treasureHunt:browseWait', '浏览等待', waitDetail, TREASURE_HUNT_LOG_COLOR.ACTION, 'info')
    clickButtons.changeButtonText('hangout', '等待' + browseWaitSeconds + 's')
    if (browseWaitSeconds % 2 == 0) {
      automator.randomScrollDown()
    } else {
      automator.randomScrollUp()
    }
    if (browseWaitSeconds <= 8) {
      let findTarget = findTextByOcr(skipBrowseReward)
      if (findTarget) {
        LogFloaty.pushLog('OCR找到' + skipBrowseReward)
        pushTreasureHuntEvent('treasureHunt:skipBrowseReward:' + new Date().getTime(), '跳过浏览奖励', skipBrowseReward, TREASURE_HUNT_LOG_COLOR.WARNING, 'warn')
        automator.click(findTarget.x, findTarget.y)
        sleep(1000)
      }
    }
    sleepIfNeeded(1000 - (new Date().getTime() - start))
  }
  replaceTreasureHuntEvent('treasureHunt:browseWait', '浏览等待完成', '任务=' + taskName, TREASURE_HUNT_LOG_COLOR.FINISH, 'success')
  clickButtons.changeButtonText('hangout', '开始逛一逛')
}

function executeTreasureHuntWorkflow() {
  CONTEXT.tabSignatures = {}
  let completedAll = false
  clickButtons.changeButtonStyle('openTreasureHunt', null, '#FF753A')
  clickButtons.changeButtonText('openTreasureHunt', '打开寻宝中...')
  try {
    if (!openTreasureHuntAndEnterLottery()) {
      finishTreasureHuntStatus(false, '未能打开森林寻宝')
      scheduleRetryIfIncomplete('未能打开森林寻宝')
      return false
    }
    let indexes = getEventTabs().length ? [0, 1] : [-1]
    let failedActivities = []
    LogFloaty.pushLog('检测到活动列表：' + (indexes.length > 1 ? '双活动（先旧后新）' : '单活动'))
    for (let i = 0; i < indexes.length; i++) {
      CONTEXT.activeTabIndex = indexes[i]
      let activity = activityLabel()
      let processed = Object.create(null)
      let tabFailed = false
      LogFloaty.pushLog('开始处理 ' + activity)
      try {
        clickButtons.changeButtonText('openTreasureHunt', '执行任务...')
        if (!switchToActiveTab() && !(ensureActiveTreasurePage(activity + ' 切换活动') && switchToActiveTab())) {
          LogFloaty.pushWarningLog(activity + '：未能确认目标活动页，跳过并继续后续活动')
          failedActivities.push(activity)
          continue
        }
        if (!doAutoCollect(processed)) {
          tabFailed = true
          LogFloaty.pushWarningLog(activity + '：部分任务流程异常，尝试自愈后继续抽奖')
          ensureActiveTreasurePage(activity + ' 任务异常后恢复')
        }
        clickButtons.changeButtonText('openTreasureHunt', '抽奖中...')
        if (!doDraw(processed)) {
          tabFailed = true
          LogFloaty.pushWarningLog(activity + '：抽奖流程已安全停止，继续处理后续活动')
        }
      } catch (tabErr) {
        tabFailed = true
        commonFunction.printExceptionStack(tabErr)
        LogFloaty.pushWarningLog(activity + '：执行异常（' + tabErr + '），继续处理后续活动')
      }
      if (tabFailed) {
        failedActivities.push(activity)
      } else {
        LogFloaty.pushLog('已完成 ' + activity + ' 全部任务与抽奖')
      }
    }
    if (failedActivities.length === 0) {
      completedAll = true
      finishTreasureHuntStatus(true, '任务与抽奖流程结束')
    } else {
      let reason = '部分活动存在异常：' + failedActivities.join('、')
      finishTreasureHuntStatus(false, reason)
      scheduleRetryIfIncomplete(reason)
    }
  } catch (e) {
    commonFunction.printExceptionStack(e)
    let reason = '执行异常：' + e
    finishTreasureHuntStatus(false, reason)
    scheduleRetryIfIncomplete(reason)
  } finally {
    CONTEXT.activeTabIndex = -1
    clickButtons.changeButtonText('openTreasureHunt', '主动打开并执行任务')
    clickButtons.changeButtonStyle('openTreasureHunt', null, '#3FBE7B')
  }
  return completedAll
}

function openTreasureHuntAndEnterLottery() {
  if (waitForTreasureHuntPage(1000)) return true
  updateTreasureHuntStatus('waiting', '打开支付宝蚂蚁森林', 'Scheme 启动', 'breathe', TREASURE_HUNT_LOG_COLOR.WAITING)
  try {
    home()
    sleep(800)
    app.startActivity({ action: 'VIEW', data: treasureOpenForestScheme, packageName: treasureOpenAlipayPackageName })
  } catch (e) {
    LogFloaty.pushErrorLog('打开支付宝蚂蚁森林失败：' + e)
    return false
  }
  sleep(3000)
  for (let attempt = 0; attempt < 5; attempt++) {
    if (waitForTreasureHuntPage(1500)) return true
    let inRewardDialog = !!(widgetUtils.widgetGetOne(/^(关闭奖励弹窗|我的活力值)$/, 600, false, true) || hasTextByOcr(/我的活力值|今日累计奖励/))
    if (inRewardDialog) {
      let entry = findTextByOcr(/^\s*去抽奖\s*[>＞›]?\s*$/, (x, y, image) => {
        return x > image.getWidth() * 2 / 3 && y < image.getHeight() / 3
      })
      if (entry) {
        LogFloaty.pushLog('点击右上角去抽奖')
        if (clickOcrTarget(entry) && waitForTreasureHuntPage(8000)) return true
      }
      let fallback = findTaskRowButton(/^去森林寻宝.*$/, /^去参与$/)
      if (fallback) {
        LogFloaty.pushLog('点击森林寻宝任务行的去参与')
        return clickNamedNode(fallback) && waitForTreasureHuntPage(8000)
      }
    }
    let rewards = findTextByOcr(/(领奖励|领取奖励)/)
    if (rewards) {
      LogFloaty.pushLog('点击蚂蚁森林首页领奖励')
      clickOcrTarget(rewards)
    } else {
      // 蚂蚁森林首页可能先弹出寻宝推广弹窗（含「立即抽奖」直达入口）或其他活动弹窗遮挡「领奖励」
      let promoDraw = findTextByOcr(/^\s*立即抽奖\s*$/, (x, y, image) => y >= 350 && y < image.getHeight() * 0.85)
      if (promoDraw) {
        LogFloaty.pushLog('点击蚂蚁森林首页推广弹窗立即抽奖')
        if (clickOcrTarget(promoDraw) && waitForTreasureHuntPage(8000)) return true
      } else {
        dismissBlockingTreasureDialog()
      }
    }
    sleep(1500)
  }
  return false
}

function waitForTreasureHuntPage(timeout) {
  let until = Date.now() + timeout
  do {
    if (typeof auto !== 'undefined' && auto && auto.clearCache) {
      auto.clearCache()
    }
    let probeTimeout = Math.min(2000, Math.max(800, until - Date.now()))
    if (widgetUtils.widgetGetOne(treasurePageText, probeTimeout, false, true)) return true
    if (hasTextByOcr(/(一键连抽|抽奖明细|还有\s*\d+\s*次机会)/)) return true
    // “明细”和“明日再来”都不是寻宝独有文案；弱标识用寻宝任务佐证。
    if (widgetUtils.widgetGetOne(/^(明细|明日再来)$/, Math.min(1500, probeTimeout), false, true) &&
      widgetUtils.widgetGetOne(/^(消耗活力值得机会|去物种集卡得机会)$/, Math.min(1200, probeTimeout), false, true)) return true
    if (Date.now() < until) sleep(350)
  } while (Date.now() < until)
  return false
}

function hasTextByOcr(regex, inRegion) {
  let points = readOcrPoints(regex, inRegion)
  return !!(points && points.length > 0)
}

function findTextByOcr(regex, inRegion) {
  let points = readOcrPoints(regex, inRegion)
  // 重复文字无法确定目标时不点击。
  return points && points.length === 1 ? points[0] : null
}

function readOcrPoints(regex, inRegion) {
  try {
    if (!localOcrUtil.enabled) return null
    let image = commonFunction.captureScreen()
    if (!image) return null
    let matches = localOcrUtil.recognizeWithBounds(image, null, regex)
    if (!matches) return null
    let points = []
    for (let i = 0; i < matches.length; i++) {
      let bounds = matches[i].bounds
      let label = String(matches[i].label || '')
      if (!regex.test(label)) continue
      if (!bounds) return null
      let x = bounds.centerX(), y = bounds.centerY()
      if ((!inRegion || inRegion(x, y, image)) && !points.some(point => point.x === x && point.y === y && point.label === label)) {
        points.push({ x: x, y: y, label: label })
      }
    }
    return points
  } catch (e) {
    debugInfo('OCR识别失败：' + e)
    return null
  }
}

function clickOcrTarget(target) {
  return !!(target && automator.checkClickable(target.x, target.y) && automator.click(target.x, target.y))
}

function clickNamedNode(node) {
  if (!node || !automator.checkCenterClickable(node)) return false
  let clicked = false
  if (node.clickable()) {
    try {
      clicked = !!node.click()
    } catch (e) {
      debugInfo('node.click 异常，改用坐标点击：' + e)
    }
  }
  if (!clicked) {
    automator.clickCenter(node)
    clicked = true
  }
  return clicked
}

function activityLabel() {
  return CONTEXT.activeTabIndex === 0 ? 'Tab 0（旧活动）'
    : CONTEXT.activeTabIndex === 1 ? 'Tab 1（新活动）' : '单活动'
}

function getEventTabs() {
  let root = widgetUtils.widgetGetById('app', 600)
  try {
    let page = root && root.child(0)
    if (!page) return []
    let section = page.childCount() > 1 && page.child(1)
    let preferred = section && section.childCount() > 0 && readTabPair(section.child(0))
    if (preferred && preferred.length) return preferred
    let candidates = []
    for (let i = 0; i < Math.min(page.childCount(), 3); i++) {
      section = page.child(i)
      let tabs = readTabPair(section)
      if (!tabs.length && section && section.childCount() > 0) tabs = readTabPair(section.child(0))
      if (tabs.length && tabs.every(tab => tab.bounds().top < config.device_height * 0.2)) candidates.push(tabs)
    }
    if (candidates.length > 1) throw new Error('存在多组活动 Tab 候选')
    return candidates[0] || []
  } catch (e) {
    throw new Error('无法可靠读取活动 Tab：' + e)
  }
}

function readTabPair(container) {
  if (!container || container.childCount() !== 2) return []
  let tabs = [container.child(0), container.child(1)]
  if (!tabs.every(tab => tab && tab.clickable() && automator.checkCenterClickable(tab))) return []
  tabs.sort((left, right) => left.bounds().left - right.bounds().left)
  let left = tabs[0].bounds(), right = tabs[1].bounds()
  let overlap = left.right - right.left
  return left.centerX() < right.centerX() && overlap <= Math.min(left.width(), right.width()) * 0.05 &&
    left.top < right.bottom && right.top < left.bottom ? tabs : []
}

function readPageActivitySignature() {
  if (typeof auto !== 'undefined' && auto && auto.clearCache) {
    auto.clearCache()
  }
  let forest = widgetUtils.widgetGetOne(/^.{2,20}公益林$/, 1500, false, true)
  if (forest) return getNodeTextContent(forest).replace(/\s+/g, '')
  let endDate = widgetUtils.widgetGetOne(/\d+月\d+日结束/, 1200, false, true)
  if (endDate) return getNodeTextContent(endDate).replace(/\s+/g, '')
  return ''
}

function readActivity(tabs) {
  if (tabs.length !== 2) return -1
  let active = tabs.map(tab => tab.selected() || (tab.checkable() && tab.checked()))
  if (active[0] && active[1]) return -1
  let selected = active[0] ? 0 : active[1] ? 1 : -1
  if (selected >= 0) return selected

  let currentSig = readPageActivitySignature()
  if (currentSig) {
    let sig0 = CONTEXT.tabSignatures[0]
    let sig1 = CONTEXT.tabSignatures[1]
    if (sig0 && sig0 !== sig1 && currentSig === sig0) return 0
    if (sig1 && sig0 !== sig1 && currentSig === sig1) return 1
  }
  return -1
}

function switchToActiveTab() {
  let index = CONTEXT.activeTabIndex
  let tabs = getEventTabs()
  if (index < 0) return !tabs.length && waitForTreasureHuntPage(1500)
  updateTreasureHuntStatus('recovering', '确认活动页', activityLabel(), 'spin', TREASURE_HUNT_LOG_COLOR.RECOVERING)
  dismissBlockingTreasureDialog()
  if (tabs.length !== 2) tabs = getEventTabs()
  if (tabs.length !== 2) return false
  let beforeSig = readPageActivitySignature()
  let current = readActivity(tabs)
  if (current !== index) {
    if (!clickNamedNode(tabs[index])) return false
    sleep(1500)
  }
  if (!waitForTreasureHuntPage(2500)) {
    LogFloaty.pushWarningLog('切换活动后未能确认寻宝页：' + activityLabel())
    return false
  }
  let afterSig = readPageActivitySignature()
  if (afterSig) {
    CONTEXT.tabSignatures[index] = afterSig
    // 如果点击 Tab 0 前后签名发生变化，说明点击前的页面正是 Tab 1，顺手缓存
    if (beforeSig && beforeSig !== afterSig && !CONTEXT.tabSignatures[1 - index]) {
      CONTEXT.tabSignatures[1 - index] = beforeSig
    }
  }
  let knownOther = CONTEXT.tabSignatures[1 - index]
  if (afterSig && knownOther && afterSig === knownOther) {
    LogFloaty.pushWarningLog('切换活动后签名仍与另一活动一致，先清理遮挡弹窗并重试点击：' + activityLabel())
    dismissBlockingTreasureDialog()
    let retryTabs = getEventTabs()
    if (retryTabs.length !== 2 || !clickNamedNode(retryTabs[index])) return false
    sleep(1500)
    afterSig = readPageActivitySignature()
    if (!afterSig || afterSig === knownOther) return false
    CONTEXT.tabSignatures[index] = afterSig
  }
  LogFloaty.pushLog('已确认 ' + activityLabel() + (afterSig ? ' [' + afterSig + ']' : ''))
  return true
}

function isActiveTreasurePage() {
  for (let retry = 0; retry < 2; retry++) {
    if (waitForTreasureHuntPage(3500)) {
      if (CONTEXT.activeTabIndex < 0) {
        return true
      }
      let tabs = getEventTabs()
      if (tabs.length === 2) {
        let actual = readActivity(tabs)
        if (actual === CONTEXT.activeTabIndex) return true
        // 若当前页签名已落回另一活动（例如任务返回后默认回到 Tab 1），主动切回目标 Tab
        if (actual >= 0 && actual !== CONTEXT.activeTabIndex) {
          return switchToActiveTab()
        }
        // 页面已确认是寻宝页且未检测到落入另一 Tab（如页面滚动导致公益林文字滑出视野），允许继续
        return true
      }
    }
    if (retry === 0) sleep(500)
  }
  return false
}

function dismissBlockingTreasureDialog() {
  let closeNodes = toWidgetArray(widgetUtils.widgetGetAll(/^(知道了|开心收下|关闭|做任务继续抽)$/, 800))
  for (let i = 0; i < closeNodes.length; i++) {
    let node = closeNodes[i]
    let bounds = node && node.bounds && node.bounds()
    // 严格避开顶部小程序导航栏，防止误点关闭退出整个寻宝页面
    if (!bounds || bounds.top < 350) continue
    if (clickNamedNode(node)) {
      LogFloaty.pushLog('尝试关闭残留遮挡弹窗：' + getNodeTextContent(node))
      sleep(1000)
      return true
    }
  }
  let ocrClose = findTextByOcr(/(知道了|开心收下|关闭抽奖结果|做任务继续抽)/, (x, y) => y >= 350)
  if (ocrClose && clickOcrTarget(ocrClose)) {
    LogFloaty.pushLog('通过OCR关闭残留遮挡弹窗：' + ocrClose.label)
    sleep(1000)
    return true
  }
  return false
}

function ensureActiveTreasurePage(contextName) {
  if (isActiveTreasurePage()) return true
  if (dismissBlockingTreasureDialog() && isActiveTreasurePage()) return true
  LogFloaty.pushWarningLog((contextName || '当前步骤') + '未能确认活动页，尝试自愈恢复')
  return recoverTreasureHuntAfterTask(contextName || '页面自愈')
}

function recoverTreasureHuntAfterTask(taskName) {
  updateTreasureHuntStatus('recovering', '返回森林寻宝', activityLabel() + ' / ' + taskName, 'spin', TREASURE_HUNT_LOG_COLOR.RECOVERING)
  for (let attempt = 0; attempt <= 2; attempt++) {
    // 如果点击后没有离开，或任务自动返回，不再按返回键离开寻宝页。
    if (waitForTreasureHuntPage(1500)) return switchToActiveTab()
    if (attempt < 2) {
      automator.back()
      sleep(1500)
    }
  }
  return openTreasureHuntAndEnterLottery() && switchToActiveTab()
}

function getNodeTextContent(node) {
  return String(node.text() || node.desc() || '').trim()
}

// 内层按钮容器的文字可能只是说明；确认外层边界后再读取完整任务行。
function readTaskRow(entry, rejectUnsafe) {
  let action = getNodeTextContent(entry)
  if (!taskRowAction.test(action) || !automator.checkCenterClickable(entry)) return null
  let bounds = entry.bounds()
  let row = entry.parent()
  let contents = null
  let rowBand = bounds
  let level = 0
  for (; row && level < 4; level++, row = row.parent()) {
    let rowBounds = row.bounds()
    if (!rowBounds.contains(bounds.centerX(), bounds.centerY())) return null
    let scan = { texts: [], alignedTexts: [], remaining: 96, actionCount: 0, hasOtherAction: false }
    if (!scanTaskRow(row, 5, scan, action, bounds, rowBand) || scan.actionCount !== 1) return null
    if (scan.hasOtherAction) {
      // 相邻行可以确定边界；同行还有未归属文字或另一个操作则不能确定。
      if (!contents || scan.hasAlignedOtherAction || scan.alignedTexts.some(text => contents.indexOf(text) < 0)) return null
      if (rejectUnsafe && scan.alignedTexts.some(text => unsafeBrowseTask.test(text))) return null
      break
    }
    if (rejectUnsafe && scan.texts.some(text => unsafeBrowseTask.test(text))) return null
    contents = scan.texts
    rowBand = rowBounds
  }
  // 到达搜索上限却未看到边界时，不猜测任务。
  if (!contents || (row && level === 4)) return null
  let isMetaText = text => taskRowAction.test(text) ||
    /^([（(]?\d+[/／]\d+[）)]?|\d+|(浏览|停留|观看|每天|每日访问|消耗\d+|完成可得|访问可得|可得|可获得|奖励).*|.*(得\d+次|兑\d+次|已完成|已领取).*)$/i.test(text)
  let titles = contents.filter(text => !isMetaText(text))
  if (titles.length !== 1) return null
  return { entry: entry, title: titles[0], description: contents.join(' ') }
}

function scanTaskRow(node, depth, scan, action, bounds, rowBand) {
  if (!node || depth < 0 || scan.remaining-- <= 0) return false
  let texts = [node.text(), node.desc()]
  for (let i = 0; i < texts.length; i++) {
    let text = String(texts[i] || '').trim()
    if (!text) continue
    let area = node.bounds()
    let aligned = area.top < rowBand.bottom && rowBand.top < area.bottom
    if (scan.texts.indexOf(text) < 0) scan.texts.push(text)
    if (aligned && scan.alignedTexts.indexOf(text) < 0) scan.alignedTexts.push(text)
    if (taskRowAction.test(text) && (i === 0 || text !== String(texts[0] || '').trim())) {
      if (text === action && area.contains(bounds.centerX(), bounds.centerY())) {
        scan.actionCount++
      } else {
        scan.hasOtherAction = true
        if (aligned) scan.hasAlignedOtherAction = true
      }
    }
  }
  for (let i = 0; i < node.childCount(); i++) {
    if (!scanTaskRow(node.child(i), depth - 1, scan, action, bounds, rowBand)) return false
  }
  return true
}

function toWidgetArray(collection) {
  if (!collection) return []
  let list = []
  if (typeof collection.size === 'function' && typeof collection.get === 'function') {
    for (let i = 0; i < collection.size(); i++) list.push(collection.get(i))
    return list
  }
  if (typeof collection.forEach === 'function' && !Array.isArray(collection)) {
    collection.forEach(item => list.push(item))
    return list
  }
  if (typeof collection.length === 'number') {
    for (let i = 0; i < collection.length; i++) list.push(collection[i])
    return list
  }
  return list
}

function findTaskRowButton(title, action) {
  let entries = toWidgetArray(widgetUtils.widgetGetAll(action, 600))
  let match = null
  for (let i = 0; i < entries.length; i++) {
    let row = readTaskRow(entries[i])
    if (!row || !title.test(row.title)) continue
    if (match) return null
    match = row.entry
  }
  return match
}

function browseSeconds(description) {
  let match = description.match(/(?:浏览|停留|观看)\s*(\d+)\s*[s秒]|(\d+)\s*[s秒]/i)
  return match ? Math.max(5, Math.min(20, Number(match[1] || match[2]))) : 15
}

function executeDynamicBrowseCountdownWait(taskName, seconds) {
  let scrollDirectionDown = true
  for (let remaining = seconds; remaining > 0; remaining--) {
    let start = Date.now()
    let detail = activityLabel() + ' / ' + taskName + ' / 剩余 ' + remaining + 's'
    updateTreasureHuntStatus('executing', '动态任务等待', detail, 'bar', TREASURE_HUNT_LOG_COLOR.ACTION)
    replaceTreasureHuntEvent('treasureHunt:dynamicWait', '动态任务等待', detail, TREASURE_HUNT_LOG_COLOR.ACTION, 'info')
    if (remaining !== seconds && (seconds - remaining) % 3 === 0) {
      try {
        if (scrollDirectionDown) {
          automator.randomScrollDown()
        } else {
          automator.randomScrollUp()
        }
        scrollDirectionDown = !scrollDirectionDown
      } catch (e) {
        debugInfo('动态浏览轻度滑动失败：' + e)
      }
    }
    sleepIfNeeded(1000 - (Date.now() - start))
  }
}

function executeDynamicBrowseTasks(processed) {
  for (let attempt = 0; attempt < maxDynamicBrowseTaskCount; attempt++) {
    if (!ensureActiveTreasurePage('动态任务扫描')) return false
    let entries = toWidgetArray(widgetUtils.widgetGetAll(browseTaskAction, 1200, false, null, { algorithm: 'VDFS' }))
    let task = null
    for (let i = 0; i < entries.length; i++) {
      let row = readTaskRow(entries[i], true)
      if (!row || processed[row.title] || fixedBrowseTaskName.test(row.description)) continue
      if (/已完成|已领取/.test(row.description) || unsafeBrowseTask.test(row.description)) {
        debugInfo('跳过不可执行的动态任务：' + row.title)
        continue
      }
      task = row
      break
    }
    if (!task) return true
    processed[task.title] = true
    let seconds = browseSeconds(task.description)
    LogFloaty.pushLog('执行动态任务：' + task.title + '（等待 ' + seconds + 's）')
    pushTreasureHuntEvent('treasureHunt:dynamic:' + task.title, '执行动态任务', task.title + ' / ' + seconds + 's', TREASURE_HUNT_LOG_COLOR.ACTION, 'info')
    if (!clickNamedNode(task.entry)) continue
    executeDynamicBrowseCountdownWait(task.title, seconds)
    if (!recoverTreasureHuntAfterTask(task.title)) {
      LogFloaty.pushWarningLog('动态任务返回后恢复失败，停止继续扫描：' + task.title)
      return false
    }
    claimRewards()
  }
  LogFloaty.pushWarningLog('动态任务达到执行上限，请手动检查剩余任务')
  return true
}

function claimRewards() {
  for (let attempt = 0; attempt < 8; attempt++) {
    if (!ensureActiveTreasurePage('领取奖励')) return false
    let buttons = toWidgetArray(widgetUtils.widgetGetAll(/^领取$/, 800))
    let clickable = buttons.find(btn => automator.checkCenterClickable(btn))
    if (!clickable) return true
    if (!clickNamedNode(clickable)) return true
    sleep(800)
  }
  LogFloaty.pushWarningLog('领取奖励达到点击上限')
  return ensureActiveTreasurePage('领取奖励收尾')
}

function doAutoCollect(processed) {
  if (!ensureActiveTreasurePage('开始执行任务')) return false
  updateTreasureHuntStatus('executing', '执行森林寻宝任务', activityLabel(), 'bar', TREASURE_HUNT_LOG_COLOR.ACTION)
  let signIn = findTaskRowButton(/^每日签到$/, /^签到$/)
  if (signIn && !processed['每日签到']) {
    LogFloaty.pushLog('执行每日签到')
    processed['每日签到'] = true
    if (!clickNamedNode(signIn)) {
      LogFloaty.pushWarningLog('点击每日签到失败，继续后续任务')
    } else {
      sleep(1000)
    }
  }

  for (let attempt = processed['消耗活力值得机会'] || 0; attempt < 2; attempt++) {
    if (!ensureActiveTreasurePage('活力值兑换')) {
      LogFloaty.pushWarningLog('活力值兑换前未能确认当前活动页，跳过剩余兑换并继续后续任务')
      break
    }
    let exchange = findTaskRowButton(/^消耗活力值得机会$/, /^去兑换$/)
    if (!exchange) break
    processed['消耗活力值得机会'] = attempt + 1
    LogFloaty.pushLog('执行活力值兑换（第 ' + (attempt + 1) + ' 次）')
    if (!clickNamedNode(exchange)) {
      LogFloaty.pushWarningLog('点击去兑换按钮失败，继续后续任务')
      break
    }
    sleep(1000)
    let confirm = widgetUtils.widgetGetOne(/^确认兑换$/, 2500, false, true)
    if (!confirm) {
      LogFloaty.pushWarningLog('未找到确认兑换按钮，尝试关闭弹窗继续')
      dismissBlockingTreasureDialog()
      break
    }
    if (!clickNamedNode(confirm)) {
      LogFloaty.pushWarningLog('点击确认兑换按钮失败，尝试关闭弹窗继续')
      dismissBlockingTreasureDialog()
      break
    }
    sleep(1500)
  }

  let fixedTasks = [
    { name: '去森林市集逛一逛', maxRuns: 2, needScroll: true },
    { name: '去物种集卡得机会', maxRuns: 1, needScroll: false }
  ]
  for (let i = 0; i < fixedTasks.length; i++) {
    let task = fixedTasks[i]
    let taskName = task.name
    for (let attempt = processed[taskName] || 0; attempt < task.maxRuns; attempt++) {
      if (!ensureActiveTreasurePage(taskName)) {
        LogFloaty.pushWarningLog(taskName + ' 前未能确认活动页，跳过当前固定任务')
        break
      }
      let button = findTaskRowButton(new RegExp('^' + taskName + '$'), /^去逛逛$/)
      if (!button) break
      processed[taskName] = attempt + 1
      LogFloaty.pushLog('执行 ' + taskName + (task.maxRuns > 1 ? '（第 ' + (attempt + 1) + ' 次）' : ''))
      if (!clickNamedNode(button)) {
        LogFloaty.pushWarningLog('点击 ' + taskName + ' 失败，继续下一项')
        break
      }
      if (task.needScroll) {
        // 等待浏览页加载。如果仍在寻宝页，不在任务列表上执行滑动。
        widgetUtils.widgetWaiting(/滑动浏览得抽奖机会/, 2000)
        if (!waitForTreasureHuntPage(1000)) executeBrowseWaitAndScroll(taskName)
      } else {
        sleep(2000)
      }
      if (!recoverTreasureHuntAfterTask(taskName)) {
        LogFloaty.pushWarningLog(taskName + ' 返回恢复失败，跳过当前固定任务')
        break
      }
      claimRewards()
      sleep(800)
    }
  }
  let dynamicOk = executeDynamicBrowseTasks(processed)
  let claimOk = claimRewards()
  return dynamicOk && claimOk
}

function findDrawChanceInfo() {
  if (typeof auto !== 'undefined' && auto && auto.clearCache) {
    auto.clearCache()
  }
  let info = widgetUtils.widgetGetOne(/^还有\d+次机会/, 1800, false, true)
  if (info) {
    let match = getNodeTextContent(info).match(/还有(\d+)次机会/)
    if (match) {
      if (info.clickable()) return { count: Number(match[1]), button: info }
      let ocrDraw = findTextByOcr(/立即抽奖/, (x, y, image) => y < image.getHeight() * 0.72)
      return { count: Number(match[1]), button: null, ocrButton: ocrDraw }
    }
  }
  let label = widgetUtils.widgetGetOne(/^还有$/, 1800, false, true)
  let parent = label && label.parent()
  let count = parent && widgetUtils.subWidgetGetOne(parent, /^\d+$/, 1800)
  if (count) {
    let text = getNodeTextContent(count)
    if (/^\d+$/.test(text)) {
      let ocrDraw = findTextByOcr(/立即抽奖/, (x, y, image) => y < image.getHeight() * 0.72)
      if (ocrDraw) return { count: Number(text), ocrButton: ocrDraw }
      let clickTarget = count
      if (parent && parent.clickable() && parent.bounds().height() <= 350 && parent.bounds().centerY() < config.device_height * 0.72) {
        clickTarget = parent
      }
      return { count: Number(text), button: clickTarget }
    }
  }
  let batch = widgetUtils.widgetGetOne(/^一键连抽\d+次$/, 1800, false, true)
  if (batch) {
    let match = getNodeTextContent(batch).match(/(\d+)/)
    let ocrDraw = findTextByOcr(/立即抽奖/, (x, y, image) => y < image.getHeight() * 0.72)
    if (match && ocrDraw) return { count: Number(match[1]), ocrButton: ocrDraw }
  }
  let ocrChancePoints = readOcrPoints(/还有\s*\d+\s*次机会/)
  if (ocrChancePoints && ocrChancePoints.length > 0) {
    for (let i = 0; i < ocrChancePoints.length; i++) {
      let match = ocrChancePoints[i].label.match(/还有\s*(\d+)\s*次机会/)
      if (match) {
        let countNum = Number(match[1])
        if (countNum <= 0) return { count: 0, button: null, ocrButton: null }
        let ocrDraw = findTextByOcr(/立即抽奖/, (x, y, image) => y < image.getHeight() * 0.72)
        if (ocrDraw) return { count: countNum, button: null, ocrButton: ocrDraw }
        debugInfo('OCR 识别到剩余抽奖次数 ' + countNum + '，但未定位到立即抽奖按钮')
        return null
      }
    }
  }
  if (widgetUtils.widgetGetOne(/^明日再来$/, 800, false, true) || hasTextByOcr(/明日再来/)) {
    return { count: 0 }
  }
  return null
}

function prepareBatchDraw(chance) {
  if (chance.count <= 1) return { ok: true, toggled: false }
  let label = widgetUtils.widgetGetOne(/^一键连抽(\d+次)?$/, 1200, false, true)
  if (!label) return { ok: true, toggled: false }
  let toggle = label.checkable() ? label : label.parent()
  // 单凭文案无法判断是开关还是立即抽奖按钮。只操作无障碍可确认的开关。
  if (!toggle || !toggle.checkable() || !toggle.clickable()) {
    LogFloaty.pushWarningLog('无法确认一键连抽开关，使用主抽奖按钮')
    return { ok: true, toggled: false }
  }
  if (toggle.checked()) return { ok: true, toggled: false }
  if (!clickNamedNode(toggle)) return { ok: false, toggled: false }
  sleep(800)
  if (!ensureActiveTreasurePage('切换一键连抽')) return { ok: false, toggled: true }
  label = widgetUtils.widgetGetOne(/^一键连抽(\d+次)?$/, 1200, false, true)
  toggle = label && (label.checkable() ? label : label.parent())
  let current = findDrawChanceInfo()
  return {
    ok: !!(toggle && toggle.checkable() && toggle.checked() && current && current.count === chance.count),
    toggled: true,
    current: current
  }
}

function doDraw(processed) {
  CONTEXT.drawExecuteCount = 0
  CONTEXT.drawEnd = false
  CONTEXT.continueTaskRetryCount = 0
  while (CONTEXT.drawExecuteCount < maxDrawCount && !CONTEXT.drawEnd) {
    if (!ensureActiveTreasurePage('抽奖前确认')) {
      LogFloaty.pushWarningLog('抽奖前未能确认当前活动页')
      break
    }
    let chance = findDrawChanceInfo()
    if (!chance) {
      sleep(1200)
      if (ensureActiveTreasurePage('抽奖状态复核')) {
        chance = findDrawChanceInfo()
      }
    }
    if (!chance) {
      LogFloaty.pushWarningLog('未能识别剩余抽奖次数')
      break
    }
    if (chance.count <= 0) {
      let moreTasks = findTextByOcr(/^\s*做任务继续抽\s*$/)
      if (moreTasks && CONTEXT.continueTaskRetryCount === 0) {
        if (!continueTasksAfterDraw(moreTasks, processed)) break
        continue
      }
      CONTEXT.drawEnd = true
      return true
    }
    let batchState = prepareBatchDraw(chance)
    if (!batchState.ok) {
      LogFloaty.pushWarningLog('准备一键连抽状态失败')
      break
    }
    let current = batchState.toggled ? (batchState.current || findDrawChanceInfo()) : chance
    if (!current || current.count !== chance.count) {
      LogFloaty.pushWarningLog('抽奖前复核次数不一致，停止抽奖')
      break
    }
    let clickedDraw = current.ocrButton ? clickOcrTarget(current.ocrButton) : clickNamedNode(current.button)
    if (!clickedDraw) {
      LogFloaty.pushWarningLog('抽奖按钮当前不可见或点击失败，尝试回到顶部后重试')
      try {
        automator.randomScrollUp && automator.randomScrollUp()
      } catch (e) {
        debugInfo('抽奖前上滑异常：' + e)
      }
      sleep(800)
      let retried = findDrawChanceInfo()
      clickedDraw = !!(retried && (retried.ocrButton ? clickOcrTarget(retried.ocrButton) : clickNamedNode(retried.button)))
      if (!clickedDraw) {
        LogFloaty.pushWarningLog('重试点击抽奖按钮仍失败')
        break
      }
    }
    CONTEXT.drawExecuteCount++
    updateTreasureHuntStatus('executing', '执行抽奖', activityLabel() + ' / 第 ' + CONTEXT.drawExecuteCount + ' 次操作', 'spin', TREASURE_HUNT_LOG_COLOR.ACTION)
    sleep(2500)
    if (!handleDrawResult(processed)) break
    let remaining = findDrawChanceInfo()
    if (!remaining) {
      sleep(1200)
      if (ensureActiveTreasurePage('抽奖状态复核')) {
        remaining = findDrawChanceInfo()
      }
    }
    if (!remaining || remaining.count >= chance.count) break
  }
  CONTEXT.drawEnd = true
  LogFloaty.pushWarningLog('无法确认抽奖状态或达到操作上限，已停止')
  return false
}

function continueTasksAfterDraw(target, processed) {
  if (!clickOcrTarget(target)) return false
  CONTEXT.continueTaskRetryCount++
  sleep(1500)
  return verifyDrawResultDismissed() && doAutoCollect(processed)
}

function verifyDrawResultDismissed() {
  // 控件树可能仍包含弹窗后的页面。用同一帧的页面文案和结果标识交叉确认。
  let points = readOcrPoints(new RegExp(drawPageOcrText.source + '|' + drawResultText.source))
  let hasPage = !!(points && points.some(point => drawPageOcrText.test(point.label)))
  let hasResultOcr = !!(points && points.some(point => drawResultText.test(point.label)))
  if (!hasPage || hasResultOcr) {
    debugInfo(['verifyDrawResultDismissed 未通过：hasPage={} hasResultOcr={}', hasPage, hasResultOcr])
    return false
  }
  if (widgetUtils.widgetGetOne(drawResultText, 350, false, true)) {
    debugInfo('verifyDrawResultDismissed 未通过：控件树仍存在结果弹窗文案')
    return false
  }
  return isActiveTreasurePage()
}

function handleDrawResult(processed) {
  let clickedDismiss = false
  let clickedAgain = false
  for (let attempt = 0; attempt < 6; attempt++) {
    let again = findTextByOcr(/^\s*再抽\s*\d+\s*次\s*$/, (x, y, image) => y > image.getHeight() * 0.45)
    if (again && CONTEXT.drawExecuteCount < maxDrawCount) {
      LogFloaty.pushLog('点击再抽：' + again.label)
      if (!clickOcrTarget(again)) return false
      clickedDismiss = false
      clickedAgain = true
      CONTEXT.drawExecuteCount++
      sleep(2000)
      continue
    }
    let moreTasks = findTextByOcr(/^\s*做任务继续抽\s*$/)
    if (moreTasks) {
      if (CONTEXT.continueTaskRetryCount === 0) {
        return continueTasksAfterDraw(moreTasks, processed)
      }
      LogFloaty.pushLog('点击做任务继续抽以关闭最后一抽弹窗')
      if (!clickOcrTarget(moreTasks)) return false
      clickedDismiss = true
      sleep(1200)
    }
    let dismiss = findTextByOcr(/(开心收下|知道了|关闭抽奖结果)/)
    if (dismiss) {
      LogFloaty.pushLog('点击关闭抽奖弹窗：' + dismiss.label)
      if (!clickOcrTarget(dismiss)) return false
      clickedDismiss = true
      sleep(1200)
    } else if (!clickedDismiss) {
      let closeCandidates = toWidgetArray(widgetUtils.widgetGetAll(/^(开心收下|知道了|关闭)$/, 400))
      let closeWidget = closeCandidates.find(node => {
        let b = node && node.bounds && node.bounds()
        return b && b.top >= 350 && automator.checkCenterClickable(node)
      }) || null
      if (!closeWidget) {
        closeWidget = selector().clickable().className('android.widget.TextView').filter(node => {
          let b = node.bounds()
          return b.width() > 30 && b.width() < 160 && Math.abs(b.width() - b.height()) <= 6 && b.centerY() > config.device_height * 0.5
        }).findOne(400)
      }
      if (closeWidget && clickNamedNode(closeWidget)) {
        LogFloaty.pushLog('点击无障碍关闭弹窗按钮')
        clickedDismiss = true
        sleep(1200)
      }
    }
    // 弹窗已确认关闭（含无弹窗动画直接回到主界面），才继续下一轮抽奖。
    if ((clickedDismiss || clickedAgain || attempt >= 1) && verifyDrawResultDismissed()) return true
    sleep(600)
  }
  return false
}
