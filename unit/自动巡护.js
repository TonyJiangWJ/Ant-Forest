let { config } = require('../config.js')(runtime, global)
let singletonRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let { logInfo, errorInfo, warnInfo, debugInfo, infoLog, debugForDev, clearLogFile, flushAllLogs } = singletonRequire('LogUtils')
let runningQueueDispatcher = singletonRequire('RunningQueueDispatcher')
logInfo('======加入任务队列，并关闭重复运行的脚本=======')
runningQueueDispatcher.addRunningTask()
let commonFunctions = singletonRequire('CommonFunction')
let widgetUtils = singletonRequire('WidgetUtils')
let automator = singletonRequire('Automator')
let FloatyInstance = singletonRequire('FloatyUtil')
let logFloaty = singletonRequire('LogFloaty')
let WarningFloaty = singletonRequire('WarningFloaty')
let localOcrUtil = require('../lib/LocalOcrUtil.js')
let alipayUnlocker = singletonRequire('AlipayUnlocker')

config.not_lingering_float_window = true

// 注册自动移除运行中任务
commonFunctions.registerOnEngineRemoved(function () {
  if (config.auto_lock === true && unlocker.needRelock() === true) {
    debugInfo('重新锁定屏幕')
    automator.lockScreen()
    unlocker.saveNeedRelock(true)
  }
  config.resetBrightness && config.resetBrightness()
  debugInfo('校验并移除已加载的dex')
  // 移除运行中任务
  runningQueueDispatcher.removeRunningTask(true, false,
    () => {
      // 保存是否需要重新锁屏
      unlocker.saveNeedRelock()
      config.isRunning = false
    }
  )
}, 'main')
if (!commonFunctions.ensureAccessibilityEnabled()) {
  errorInfo('获取无障碍权限失败')
  exit()
}
// 设置自动静音
config.mute_exec = true
let unlocker = require('../lib/Unlock.js')
unlocker.exec()

commonFunctions.showCommonDialogAndWait('自动巡护')
commonFunctions.listenDelayStart()
commonFunctions.backHomeIfInVideoPackage()
let patrol = new Patrol()
patrol.exec()

function toWidgetArray (collection) {
  if (!collection) {
    return []
  }
  if (Array.isArray(collection)) {
    return collection
  }
  let result = []
  if (typeof collection.size === 'function' && typeof collection.get === 'function') {
    let size = collection.size()
    for (let i = 0; i < size; i++) {
      result.push(collection.get(i))
    }
    return result
  }
  if (typeof collection.length === 'number') {
    for (let i = 0; i < collection.length; i++) {
      result.push(collection[i])
    }
    return result
  }
  if (typeof collection.forEach === 'function') {
    collection.forEach(item => result.push(item))
  }
  return result
}

function getWidgetText (widget) {
  if (!widget) {
    return ''
  }
  let text = typeof widget.text === 'function' ? widget.text() : ''
  let desc = typeof widget.desc === 'function' ? widget.desc() : ''
  return (text || desc || '').trim()
}

function getWidgetBounds (widget) {
  if (!widget || typeof widget.bounds !== 'function') {
    return null
  }
  try {
    return widget.bounds()
  } catch (e) {
    return null
  }
}

function PatrolNavigator () {
  let _this = this
  let TOP_BAR_GUARD_Y = 350

  function isNewPatrolPage () {
    auto.clearCache && auto.clearCache()
    if (widgetUtils.widgetGetOne(/^(切换旧版|GO|更多步数|巡护操作|更多巡护步数)$/, 800)) {
      return true
    }
    return !!(findOverlayCloseButton() && widgetUtils.widgetGetOne(/可得\s*\d+\s*次巡护机会|兑巡护机会|更多.+巡护步数/, 500))
  }

  function isOldPatrolPage () {
    auto.clearCache && auto.clearCache()
    if (widgetUtils.widgetGetOne(/保护地|^(新版巡护|开始巡护.*|兑换巡护机会)$/, 800)) {
      return true
    }
    if (widgetUtils.idCheck('J_event_main-btn', 500) || widgetUtils.idCheck('J_event_answerBtns', 500)) {
      return true
    }
    return false
  }

  function findOverlayCloseButton () {
    let closeNodes = toWidgetArray(widgetUtils.widgetGetAll(/^关闭$/, 800))
    for (let i = 0; i < closeNodes.length; i++) {
      let node = closeNodes[i]
      let bd = getWidgetBounds(node)
      // 严禁误点小程序顶栏右上角「关闭」（y < 350）
      if (bd && bd.top >= TOP_BAR_GUARD_Y) {
        return node
      }
    }
    return null
  }

  function dismissNewPatrolOverlays (maxTimes) {
    let limit = maxTimes || 3
    let dismissed = false
    for (let i = 0; i < limit; i++) {
      auto.clearCache && auto.clearCache()
      let closeBtn = findOverlayCloseButton()
      if (closeBtn) {
        logFloaty.pushLog('关闭新版巡护弹窗')
        automator.clickCenter(closeBtn)
        sleep(800)
        dismissed = true
        continue
      }
      let confirmBtn = widgetUtils.widgetGetOne(/^(暂不设置|开心收下|知道了|立即领取|收下)$/, 600)
      if (confirmBtn) {
        let bd = getWidgetBounds(confirmBtn)
        if (!bd || bd.top >= TOP_BAR_GUARD_Y) {
          logFloaty.pushLog('点击新版弹窗按钮：' + getWidgetText(confirmBtn))
          automator.clickCenter(confirmBtn)
          sleep(800)
          dismissed = true
          continue
        }
      }
      break
    }
    return dismissed
  }

  function clickSwitchToOldByOcr () {
    if (!localOcrUtil || !localOcrUtil.enabled || typeof commonFunctions.captureScreen !== 'function') {
      return false
    }
    try {
      let screen = commonFunctions.captureScreen()
      if (!screen) {
        return false
      }
      let width = config.device_width || 1080
      let height = config.device_height || 2400
      let region = [Math.floor(width * 0.5), 0, Math.floor(width * 0.5), Math.floor(height * 0.35)]
      let results = localOcrUtil.recognizeWithBounds(screen, region, /切换旧版/)
      if (results && results.length > 0 && results[0].bounds) {
        let bd = results[0].bounds
        logFloaty.pushLog('OCR识别到切换旧版，点击切换')
        automator.click(bd.centerX(), bd.centerY())
        return true
      }
    } catch (e) {
      warnInfo(['OCR识别切换旧版异常：{}', e])
    }
    return false
  }

  function waitForPage (checker, timeout) {
    let deadline = Date.now() + (timeout || 5000)
    while (Date.now() < deadline) {
      if (checker()) {
        return true
      }
      sleep(500)
    }
    return false
  }

  function launchIntent () {
    app.startActivity({
      action: 'VIEW',
      data: 'alipays://platformapi/startapp?appId=68687842',
      packageName: config.package_name
    })
    FloatyInstance.setFloatyInfo({ x: config.device_width / 2, y: config.device_height / 2 }, "查找是否有'打开'对话框")
    let confirm = widgetUtils.widgetGetOne(/^打开$/, 1000)
    if (confirm) {
      automator.clickCenter(confirm)
    }
  }

  function openAlipayMultiLogin (targetVersion, reopen) {
    if (config.multi_device_login && !reopen) {
      debugInfo(['已开启多设备自动登录检测，检查是否有 进入支付宝 按钮'])
      let entryBtn = widgetUtils.widgetGetOne(/^进入支付宝$/, 1000)
      if (entryBtn) {
        automator.clickCenter(entryBtn)
        sleep(1000)
        return _this.startApp(targetVersion, true)
      } else {
        debugInfo(['未找到 进入支付宝 按钮'])
      }
    }
    return null
  }

  function reopenAndUnlock (targetVersion) {
    launchIntent()
    let multiResult = openAlipayMultiLogin(targetVersion, false)
    if (multiResult !== null) {
      return multiResult
    }
    if (config.is_alipay_locked) {
      sleep(1000)
      alipayUnlocker.unlockAlipay()
    }
    return null
  }

  function startApp (targetVersion, reopen) {
    targetVersion = targetVersion || 'new'
    launchIntent()
    let multiResult = openAlipayMultiLogin(targetVersion, reopen)
    if (multiResult !== null) {
      return multiResult
    }
    if (config.is_alipay_locked) {
      sleep(1000)
      alipayUnlocker.unlockAlipay()
    }
    sleep(1000)
    return ensurePatrolPage(targetVersion, 3)
  }

  function ensurePatrolPage (targetVersion, maxRetry) {
    targetVersion = targetVersion || 'new'
    maxRetry = maxRetry || 3
    let targetChecker = targetVersion === 'old' ? isOldPatrolPage : isNewPatrolPage

    for (let attempt = 1; attempt <= maxRetry; attempt++) {
      if (targetChecker()) {
        debugInfo(['已处于{}版巡护页面', targetVersion === 'old' ? '旧' : '新'])
        return true
      }

      if (targetVersion === 'old') {
        if (isNewPatrolPage()) {
          dismissNewPatrolOverlays(3)
          let switchOld = widgetUtils.widgetGetOne(/^切换旧版$/, 1500)
          if (switchOld) {
            logFloaty.pushLog('点击切换旧版（第' + attempt + '次尝试）')
            if (!(typeof switchOld.clickable === 'function' && switchOld.clickable() && switchOld.click())) {
              automator.clickCenter(switchOld)
            }
          } else if (!clickSwitchToOldByOcr()) {
            warnInfo(['第{}次未找到切换旧版按钮', attempt])
          }
          if (waitForPage(isOldPatrolPage, 5000)) {
            logFloaty.pushLog('已成功切换至旧版巡护页面')
            return true
          }
          // 若仍在原界面，再补一次坐标点击兜底
          if (isNewPatrolPage() && switchOld) {
            automator.clickCenter(switchOld)
            if (waitForPage(isOldPatrolPage, 4000)) {
              logFloaty.pushLog('已成功切换至旧版巡护页面（坐标兜底）')
              return true
            }
          }
        } else {
          logFloaty.pushLog('当前不在巡护页面，重新唤起并进入旧版（第' + attempt + '次）')
          let reopened = reopenAndUnlock('old')
          if (reopened !== null) {
            return reopened
          }
          sleep(1500)
          if (isOldPatrolPage()) {
            return true
          }
          if (isNewPatrolPage()) {
            dismissNewPatrolOverlays(2)
            let switchOld = widgetUtils.widgetGetOne(/^切换旧版$/, 1500)
            if (switchOld) {
              automator.clickCenter(switchOld)
            } else {
              clickSwitchToOldByOcr()
            }
            if (waitForPage(isOldPatrolPage, 5000)) {
              return true
            }
          }
        }
      } else {
        if (isOldPatrolPage()) {
          let switchNew = widgetUtils.widgetGetOne(/^新版巡护$/, 1500)
          if (switchNew) {
            logFloaty.pushLog('点击新版巡护（第' + attempt + '次尝试）')
            automator.clickCenter(switchNew)
            if (waitForPage(isNewPatrolPage, 5000)) {
              logFloaty.pushLog('已成功切换至新版巡护页面')
              return true
            }
          }
        } else {
          logFloaty.pushLog('当前不在新版巡护页面，重新唤起（第' + attempt + '次）')
          let reopened = reopenAndUnlock('new')
          if (reopened !== null) {
            return reopened
          }
          if (waitForPage(isNewPatrolPage, 5000)) {
            return true
          }
        }
      }
      sleep(800)
    }

    warnInfo(['无法校验 {} 版巡护界面，重试 {} 次后仍失败', targetVersion, maxRetry], true)
    return false
  }

  this.isNewPatrolPage = isNewPatrolPage
  this.isOldPatrolPage = isOldPatrolPage
  this.dismissNewPatrolOverlays = dismissNewPatrolOverlays
  this.findOverlayCloseButton = findOverlayCloseButton
  this.startApp = startApp
  this.ensurePatrolPage = ensurePatrolPage
  this.openAlipayMultiLogin = openAlipayMultiLogin
}

function NewPatrolRunner (navigator) {
  let TOP_BAR_GUARD_Y = 350
  let ACTION_BTN_REGEX = /^(去兑换|去看看|去逛逛|去完成|领取|立即领取|去订阅|去观看|去开启|去浏览)$/
  let MORE_STEPS_TITLE_REGEX = /^(更多.+步数|巡护.+任务)$/
  let MORE_STEPS_SEMANTIC_REGEX = /可得\s*\d+\s*次巡护机会|兑巡护机会|巡护机会|更多.+巡护步数/
  let DIALOG_NOISE_TEXT_REGEX = /^(更多.+步数|巡护.+任务|关闭)$/
  let BLACKLIST_REGEX = /快手|抖音|淘宝|拼多多|下单|购买/
  let MAX_NEW_PATROL_LOOPS = 30

  function clickWidgetReliable (node) {
    if (!node) {
      return false
    }
    automator.clickCenter(node)
    return true
  }

  function parseBrowseSeconds (text) {
    let match = /(\d+)\s*[s秒]/i.exec(text || '')
    if (match && match[1]) {
      let raw = parseInt(match[1], 10)
      let clamped = Math.max(5, Math.min(20, raw))
      return clamped + 2
    }
    return 15
  }

  function waitCountdown (seconds, label, needScroll) {
    let remaining = seconds
    let elapsed = 0
    logFloaty.pushLog(label + '，等待' + remaining + '秒')
    while (remaining > 0) {
      let tickStart = Date.now()
      if (needScroll && elapsed > 0 && elapsed % 2 === 0) {
        try {
          if (Math.floor(elapsed / 2) % 2 === 1) {
            automator.randomScrollDown && automator.randomScrollDown()
          } else {
            automator.randomScrollUp && automator.randomScrollUp()
          }
        } catch (e) {
          debugInfo(['浏览任务滑动异常（忽略）：{}', e])
        }
      }
      let waitMs = 1000 - (Date.now() - tickStart)
      if (waitMs > 0) {
        sleep(waitMs)
      }
      remaining--
      elapsed++
      if (logFloaty.replaceLastLog) {
        logFloaty.replaceLastLog(label + '，剩余' + remaining + '秒')
      }
    }
  }

  function returnToNewPatrolPage () {
    for (let i = 0; i < 2; i++) {
      if (navigator.isNewPatrolPage()) {
        return true
      }
      automator.back()
      sleep(1200)
    }
    if (navigator.isNewPatrolPage()) {
      return true
    }
    logFloaty.pushLog('返回新版巡护页失败，重新唤起')
    return navigator.ensurePatrolPage('new', 3)
  }

  let NEW_PATROL_TASK_RULES = [
    {
      id: 'exchange_steps',
      match: /兑.*巡护|步数/,
      actionPattern: /^去兑换$/,
      maxRuns: 3,
      execute: function (taskInfo) {
        logFloaty.pushLog('执行步数兑换任务：' + taskInfo.title)
        automator.clickCenter(taskInfo.button)
        sleep(1500)
        let confirm = widgetUtils.widgetGetOne(/^(立即兑换|确认兑换|确定)$/, 1000)
        if (confirm) {
          let bd = getWidgetBounds(confirm)
          if (!bd || bd.top >= TOP_BAR_GUARD_Y) {
            automator.clickCenter(confirm)
            sleep(1200)
          }
        }
        return true
      }
    },
    {
      id: 'watch_video',
      match: /视频/,
      actionPattern: /^(去看看|去观看|去完成)$/,
      maxRuns: 2,
      execute: function (taskInfo) {
        logFloaty.pushLog('执行科普视频任务：' + taskInfo.title)
        automator.clickCenter(taskInfo.button)
        waitCountdown(15, '观看科普视频')
        return returnToNewPatrolPage()
      }
    },
    {
      id: 'subscribe_guide',
      match: /攻略|订阅|接收/,
      actionPattern: /^(去看看|去订阅|去开启|去完成)$/,
      maxRuns: 1,
      execute: function (taskInfo) {
        let fullText = (taskInfo.title || '') + ' ' + (taskInfo.description || '')
        let waitSeconds = Math.max(7, parseBrowseSeconds(fullText))
        logFloaty.pushLog('执行攻略/订阅任务：' + taskInfo.title + '（' + waitSeconds + 's）')
        automator.clickCenter(taskInfo.button)
        sleep(1500)
        let confirm = widgetUtils.widgetGetOne(/^(同意|允许|确认|立即订阅|知道了|开启)$/, 1500)
        if (confirm) {
          let bd = getWidgetBounds(confirm)
          if (bd && bd.top >= TOP_BAR_GUARD_Y) {
            logFloaty.pushLog('点击确认按钮：' + getWidgetText(confirm))
            clickWidgetReliable(confirm)
            sleep(1000)
          }
        }
        // 攻略页通常要求浏览至少 5 秒且需滑动触发计时
        waitCountdown(waitSeconds, '浏览巡护攻略', true)
        return returnToNewPatrolPage()
      }
    },
    {
      id: 'dynamic_browse',
      match: /.*/,
      actionPattern: /^(去看看|去逛逛|去浏览|去完成|领取|立即领取)$/,
      maxRuns: 1,
      execute: function (taskInfo) {
        let fullText = (taskInfo.title || '') + ' ' + (taskInfo.description || '')
        if (BLACKLIST_REGEX.test(fullText)) {
          logFloaty.pushLog('命中黑名单，跳过任务：' + taskInfo.title)
          return false
        }
        if (/^(领取|立即领取)$/.test(taskInfo.actionText)) {
          logFloaty.pushLog('领取任务奖励：' + taskInfo.title)
          clickWidgetReliable(taskInfo.button)
          sleep(1200)
          return true
        }
        let waitSeconds = Math.max(7, parseBrowseSeconds(fullText))
        logFloaty.pushLog('执行动态浏览任务：' + taskInfo.title + '（' + waitSeconds + 's）')
        automator.clickCenter(taskInfo.button)
        sleep(1500)
        waitCountdown(waitSeconds, '浏览任务', true)
        return returnToNewPatrolPage()
      }
    }
  ]

  function getDialogAreaBounds (closeBtn) {
    let screenH = config.device_height || 2400
    let dialogTop = Math.floor(screenH * 0.25)
    let dialogBottom = Math.floor(screenH * 0.96)
    if (closeBtn) {
      let cb = getWidgetBounds(closeBtn)
      if (cb && cb.bottom > TOP_BAR_GUARD_Y && cb.bottom < screenH * 0.7) {
        dialogTop = cb.bottom - 20
      }
    }
    return {
      top: dialogTop,
      bottom: dialogBottom,
      screenH: screenH
    }
  }

  function hasNodeInDialogArea (nodes, area) {
    for (let i = 0; i < nodes.length; i++) {
      let bd = getWidgetBounds(nodes[i])
      if (bd && bd.top >= area.top && bd.bottom <= area.bottom) {
        return true
      }
    }
    return false
  }

  function sampleDialogTexts (closeBtn, maxCount) {
    let limit = maxCount || 6
    let area = getDialogAreaBounds(closeBtn)
    let candidateNodes = []
    if (closeBtn && typeof closeBtn.parent === 'function') {
      let ancestor = closeBtn.parent()
      if (ancestor && typeof ancestor.parent === 'function' && ancestor.parent()) {
        ancestor = ancestor.parent()
      }
      if (ancestor) {
        collectSubtreeNodes(ancestor, 4, candidateNodes)
      }
    }
    if (candidateNodes.length <= 1) {
      candidateNodes = toWidgetArray(widgetUtils.widgetGetAll(/.+/, 500))
    }
    let samples = []
    let seen = {}
    for (let i = 0; i < candidateNodes.length && samples.length < limit; i++) {
      let node = candidateNodes[i]
      if (node === closeBtn) {
        continue
      }
      let bd = getWidgetBounds(node)
      if (!bd || bd.top < area.top || bd.bottom > area.bottom) {
        continue
      }
      let text = getWidgetText(node)
      if (!text || text === '关闭' || seen[text]) {
        continue
      }
      seen[text] = true
      samples.push(text)
    }
    return samples
  }

  function isMoreStepsDialogOpen () {
    auto.clearCache && auto.clearCache()
    if (widgetUtils.widgetGetOne(MORE_STEPS_TITLE_REGEX, 400)) {
      return true
    }
    let closeBtn = navigator.findOverlayCloseButton()
    if (!closeBtn) {
      return false
    }
    let area = getDialogAreaBounds(closeBtn)
    let semanticNodes = toWidgetArray(widgetUtils.widgetGetAll(MORE_STEPS_SEMANTIC_REGEX, 400))
    if (hasNodeInDialogArea(semanticNodes, area)) {
      return true
    }
    let actionBtns = toWidgetArray(widgetUtils.widgetGetAll(ACTION_BTN_REGEX, 400))
    if (hasNodeInDialogArea(actionBtns, area)) {
      return true
    }
    return false
  }

  function openMoreStepsDialog () {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (isMoreStepsDialogOpen()) {
        return true
      }
      let moreBtn = widgetUtils.widgetGetOne(/^更多步数$/, 1500)
      if (!moreBtn) {
        debugInfo(['未找到 更多步数 按钮'])
        return false
      }
      logFloaty.pushLog('打开更多巡护步数弹窗' + (attempt > 0 ? '（重试）' : ''))
      automator.clickCenter(moreBtn)
      let deadline = Date.now() + 3500
      while (Date.now() < deadline) {
        sleep(500)
        if (isMoreStepsDialogOpen()) {
          return true
        }
      }
    }
    if (isMoreStepsDialogOpen()) {
      return true
    }
    let leftoverClose = navigator.findOverlayCloseButton()
    if (leftoverClose) {
      let texts = sampleDialogTexts(leftoverClose, 6)
      warnInfo(['点击更多步数后存在未识别弹窗，采样文本：{}，尝试关闭清理', texts.join(' | ')])
      navigator.dismissNewPatrolOverlays(1)
    }
    return false
  }

  function closeMoreStepsDialog () {
    for (let i = 0; i < 3; i++) {
      if (!isMoreStepsDialogOpen()) {
        return true
      }
      let closeBtn = navigator.findOverlayCloseButton()
      if (closeBtn) {
        logFloaty.pushLog('关闭更多巡护步数弹窗')
        clickWidgetReliable(closeBtn)
        sleep(900)
        if (!isMoreStepsDialogOpen()) {
          return true
        }
        automator.clickCenter(closeBtn)
        sleep(900)
      } else {
        sleep(500)
      }
    }
    return !isMoreStepsDialogOpen()
  }

  function collectSubtreeNodes (rootNode, depth, list) {
    if (!rootNode || depth < 0) {
      return
    }
    list.push(rootNode)
    if (depth === 0 || typeof rootNode.childCount !== 'function') {
      return
    }
    let count = rootNode.childCount()
    for (let i = 0; i < count; i++) {
      let ch = rootNode.child(i)
      if (ch) {
        collectSubtreeNodes(ch, depth - 1, list)
      }
    }
  }

  function scanMoreStepsTasks () {
    let closeBtn = navigator.findOverlayCloseButton()
    let area = getDialogAreaBounds(closeBtn)
    let dialogTop = area.top
    let dialogBottom = area.bottom
    let rowTolerance = Math.max(120, Math.floor(area.screenH * 0.055))

    let buttons = toWidgetArray(widgetUtils.widgetGetAll(ACTION_BTN_REGEX, 1000))
    let fallbackTextNodes = null
    let tasks = []

    for (let i = 0; i < buttons.length; i++) {
      let btn = buttons[i]
      let btnBounds = getWidgetBounds(btn)
      if (!btnBounds) {
        continue
      }
      if (btnBounds.top < dialogTop || btnBounds.bottom > dialogBottom) {
        continue
      }
      let actionText = getWidgetText(btn)
      if (!ACTION_BTN_REGEX.test(actionText)) {
        continue
      }
      let btnCenterY = btnBounds.centerY()
      // 优先从按钮所在行/列表祖先容器采集节点，避免 widgetGetAll(/.+/) 的 text/desc 线程竞态
      let candidateNodes = []
      let ancestor = typeof btn.parent === 'function' ? btn.parent() : null
      if (ancestor && typeof ancestor.parent === 'function' && ancestor.parent()) {
        ancestor = ancestor.parent()
      }
      if (ancestor) {
        collectSubtreeNodes(ancestor, 4, candidateNodes)
      }
      if (candidateNodes.length <= 1) {
        if (!fallbackTextNodes) {
          fallbackTextNodes = toWidgetArray(widgetUtils.widgetGetAll(/.+/, 1000))
        }
        candidateNodes = fallbackTextNodes
      }

      let rowTexts = []
      let seenTexts = {}
      for (let j = 0; j < candidateNodes.length; j++) {
        let node = candidateNodes[j]
        if (node === btn) {
          continue
        }
        let nBounds = getWidgetBounds(node)
        if (!nBounds) {
          continue
        }
        if (nBounds.top < dialogTop || nBounds.bottom > dialogBottom) {
          continue
        }
        if (Math.abs(nBounds.centerY() - btnCenterY) > rowTolerance) {
          continue
        }
        // 排除与按钮重叠的文本自身
        if (nBounds.left >= btnBounds.left - 10) {
          continue
        }
        let text = getWidgetText(node)
        if (!text || DIALOG_NOISE_TEXT_REGEX.test(text) || text === actionText) {
          continue
        }
        if (!seenTexts[text]) {
          seenTexts[text] = true
          rowTexts.push({ text: text, top: nBounds.top })
        }
      }
      rowTexts.sort((a, b) => a.top - b.top)
      let orderedTexts = rowTexts.map(item => item.text)
      let title = orderedTexts[0] || actionText
      let description = orderedTexts.slice(1).join(' ')
      tasks.push({
        key: title + '|' + actionText,
        title: title,
        description: description,
        actionText: actionText,
        button: btn
      })
    }
    return tasks
  }

  function matchTaskRule (taskInfo) {
    let fullText = (taskInfo.title || '') + ' ' + (taskInfo.description || '')
    for (let i = 0; i < NEW_PATROL_TASK_RULES.length; i++) {
      let rule = NEW_PATROL_TASK_RULES[i]
      if (rule.match.test(fullText) && rule.actionPattern.test(taskInfo.actionText)) {
        return rule
      }
    }
    return null
  }

  function runMoreStepsTasks () {
    if (!openMoreStepsDialog()) {
      warnInfo(['未能打开更多巡护步数弹窗，跳过新版任务阶段'])
      return
    }
    let executedCounts = {}
    let maxRounds = 12
    for (let round = 0; round < maxRounds; round++) {
      if (!isMoreStepsDialogOpen()) {
        if (!navigator.isNewPatrolPage()) {
          navigator.ensurePatrolPage('new', 3)
        }
        if (!openMoreStepsDialog()) {
          break
        }
      }
      let tasks = scanMoreStepsTasks()
      debugInfo(['扫描到更多巡护步数任务数量：{}', tasks.length])
      let nextTask = null
      let nextRule = null
      for (let i = 0; i < tasks.length; i++) {
        let task = tasks[i]
        let fullText = (task.title || '') + ' ' + (task.description || '')
        if (BLACKLIST_REGEX.test(fullText)) {
          if (!executedCounts[task.key]) {
            logFloaty.pushLog('黑名单跳过任务：' + task.title)
          }
          executedCounts[task.key] = 99
          continue
        }
        let rule = matchTaskRule(task)
        if (!rule) {
          continue
        }
        let count = executedCounts[task.key] || 0
        if (count >= (rule.maxRuns || 1)) {
          continue
        }
        nextTask = task
        nextRule = rule
        break
      }
      if (!nextTask || !nextRule) {
        logFloaty.pushLog('更多巡护步数可执行任务已全部处理')
        break
      }
      executedCounts[nextTask.key] = (executedCounts[nextTask.key] || 0) + 1
      try {
        nextRule.execute(nextTask)
      } catch (e) {
        warnInfo(['执行新版任务 {} 异常：{}', nextTask.title, e])
      }
      sleep(800)
    }
    closeMoreStepsDialog()
  }

  function waitForNewPatrolReaction (maxWaitMs) {
    let deadline = Date.now() + (maxWaitMs || 7500)
    sleep(2000)
    while (Date.now() < deadline) {
      auto.clearCache && auto.clearCache()
      if (isMoreStepsDialogOpen()) return true
      if (widgetUtils.widgetGetOne(/^(跳过|追寻踪迹|派它巡护|立即出发|开始探索|查看详情)$/, 300)) return true
      if (widgetUtils.widgetGetOne(/继续(巡护|前进)(\s*[×xX]?\s*\d+)?/, 300)) return true
      if (widgetUtils.widgetGetOne(/^(暂不设置|开心收下|知道了|立即领取|收下|确定|确认)$/, 300)) return true
      if (navigator.findOverlayCloseButton()) return true
      sleep(500)
    }
    return false
  }

  function findNewPatrolPopupByOcr (regex) {
    if (!localOcrUtil || !localOcrUtil.enabled || typeof commonFunctions.captureScreen !== 'function') {
      return null
    }
    try {
      let screen = commonFunctions.captureScreen()
      if (!screen) {
        return null
      }
      let width = config.device_width || 1080
      let height = config.device_height || 2400
      let region = [0, Math.floor(height * 0.2), width, Math.floor(height * 0.8)]
      let results = localOcrUtil.recognizeWithBounds(screen, region, regex)
      if (results && results.length > 0 && results[0].bounds) {
        return {
          text: String(results[0].label || results[0].text || '').trim(),
          bounds: results[0].bounds
        }
      }
    } catch (e) {
      debugInfo(['新版巡护弹窗 OCR 识别异常：{}', e])
    }
    return null
  }

  function runNewPatrolLoop () {
    let lastState = ''
    let sameStateCount = 0
    let triggeredPatrol = false
    let noProgressGoCount = 0
    let pendingGoWithoutProgress = false

    // 入口兜底：若上一阶段遗留了延迟弹出的更多巡护步数弹窗，先关闭再开始巡护
    if (isMoreStepsDialogOpen()) {
      closeMoreStepsDialog()
    }

    for (let loop = 1; loop <= MAX_NEW_PATROL_LOOPS; loop++) {
      auto.clearCache && auto.clearCache()
      let currentState = ''

      if (isMoreStepsDialogOpen()) {
        if (triggeredPatrol) {
          logFloaty.pushLog('新版巡护机会已用完（弹出更多巡护步数），关闭弹窗并结束新版巡护')
          closeMoreStepsDialog()
          return true
        }
        closeMoreStepsDialog()
        continue
      }

      let eventActionBtn = widgetUtils.widgetGetOne(/^(跳过|追寻踪迹|派它巡护|立即出发|开始探索|查看详情)$/, 800)
      if (eventActionBtn) {
        let actionBounds = getWidgetBounds(eventActionBtn)
        let actionText = getWidgetText(eventActionBtn)
        if (actionBounds && actionBounds.top >= TOP_BAR_GUARD_Y) {
          currentState = 'event_' + actionText
          triggeredPatrol = true
          noProgressGoCount = 0
          pendingGoWithoutProgress = false
          logFloaty.pushLog('新版巡护事件：点击 ' + actionText)
          clickWidgetReliable(eventActionBtn)
          sleep(2500)
          sameStateCount = currentState === lastState ? sameStateCount + 1 : 0
          lastState = currentState
          if (sameStateCount >= 3) {
            warnInfo(['新版巡护事件状态连续重复（{}），安全退出', actionText])
            return false
          }
          continue
        }
      }

      // 优先匹配带次数和不带次数的「继续巡护」按钮（如“继续巡护 ×2”、“继续巡护 ×0”、“继续巡护”、“继续前进”）
      let continueBtn = widgetUtils.widgetGetOne(/继续(巡护|前进)(\s*[×xX]?\s*\d+)?/, 800)
      let continueText = continueBtn ? getWidgetText(continueBtn) : ''
      let continueOcr = null
      if (!continueBtn) {
        continueOcr = findNewPatrolPopupByOcr(/继续(巡护|前进)(\s*[×xX]?\s*\d+)?/)
        if (continueOcr) {
          continueText = continueOcr.text
        }
      }
      if (continueBtn || continueOcr) {
        let match = /继续(?:巡护|前进)\s*[×xX]?\s*(\d+)/.exec(continueText)
        let hasZero = !!(match && parseInt(match[1], 10) === 0)
        if (hasZero) {
          logFloaty.pushLog('新版巡护剩余次数为0（' + continueText + '），关闭弹窗并结束新版巡护')
          let closeBtn = navigator.findOverlayCloseButton()
          if (closeBtn) {
            clickWidgetReliable(closeBtn)
            sleep(800)
          }
          return true
        }
        let remainTag = match ? match[1] : 'plain'
        currentState = 'continue_' + remainTag
        triggeredPatrol = true
        noProgressGoCount = 0
        pendingGoWithoutProgress = false
        logFloaty.pushLog('新版巡护弹窗：点击 ' + continueText)
        if (continueBtn) {
          clickWidgetReliable(continueBtn)
        } else {
          automator.click(continueOcr.bounds.centerX(), continueOcr.bounds.centerY())
        }
        waitForNewPatrolReaction(7500)
        sameStateCount = currentState === lastState ? sameStateCount + 1 : 0
        lastState = currentState
        if (sameStateCount >= 3) {
          warnInfo(['新版巡护继续状态连续重复，安全退出'])
          return false
        }
        continue
      }

      let rewardBtn = widgetUtils.widgetGetOne(/^(暂不设置|开心收下|知道了|立即领取|收下|确定|确认)$/, 800)
      if (rewardBtn) {
        let rewardBounds = getWidgetBounds(rewardBtn)
        if (rewardBounds && rewardBounds.top >= TOP_BAR_GUARD_Y) {
          currentState = 'reward_' + getWidgetText(rewardBtn)
          noProgressGoCount = 0
          pendingGoWithoutProgress = false
          logFloaty.pushLog('处理新版奖励弹窗：' + getWidgetText(rewardBtn))
          clickWidgetReliable(rewardBtn)
          sleep(1200)
          sameStateCount = currentState === lastState ? sameStateCount + 1 : 0
          lastState = currentState
          if (sameStateCount >= 3) {
            warnInfo(['新版奖励弹窗连续重复，安全退出'])
            return false
          }
          continue
        }
      }

      // 关键：在点击底层 GO 之前先检查是否存在未识别文案的遮罩弹窗关闭按钮，防止弹窗遮挡时误点底层的 GO
      let overlayClose = navigator.findOverlayCloseButton()
      if (overlayClose) {
        currentState = 'overlay_close'
        let closeBd = getWidgetBounds(overlayClose)
        let sampledTexts = sampleDialogTexts(overlayClose, 5)
        debugInfo(['关闭未知新版弹窗：bounds=[{},{}]，采样文本=[{}]', closeBd ? closeBd.centerX() : -1, closeBd ? closeBd.centerY() : -1, sampledTexts.join(' | ')])
        logFloaty.pushLog('检测到新版巡护弹窗，先点击关闭按钮')
        clickWidgetReliable(overlayClose)
        sleep(1200)
        if (pendingGoWithoutProgress) {
          noProgressGoCount++
          pendingGoWithoutProgress = false
          if (noProgressGoCount >= 3) {
            warnInfo(['新版巡护 GO 后连续 {} 次仅弹出未知弹窗无有效推进，熔断退出', noProgressGoCount])
            return false
          }
        }
        sameStateCount = currentState === lastState ? sameStateCount + 1 : 0
        lastState = currentState
        if (sameStateCount >= 3) {
          warnInfo(['新版巡护关闭未知弹窗连续重复，安全退出'])
          return false
        }
        continue
      }

      // OCR 兜底检测未在控件树暴露的「暂不设置」「跳过」「追寻踪迹」或「开心收下/知道了」
      let ocrPopup = findNewPatrolPopupByOcr(/^\s*(暂不设置|跳过|追寻踪迹|开心收下|知道了|立即领取)\s*$/)
      if (ocrPopup) {
        currentState = 'ocr_popup_' + ocrPopup.text
        noProgressGoCount = 0
        pendingGoWithoutProgress = false
        logFloaty.pushLog('OCR识别新版弹窗按钮：' + ocrPopup.text)
        automator.click(ocrPopup.bounds.centerX(), ocrPopup.bounds.centerY())
        sleep(1800)
        sameStateCount = currentState === lastState ? sameStateCount + 1 : 0
        lastState = currentState
        if (sameStateCount >= 3) {
          warnInfo(['新版巡护OCR弹窗连续重复，安全退出'])
          return false
        }
        continue
      }

      let goBtn = widgetUtils.widgetGetOne(/^GO$/, 1000)
      if (goBtn && (typeof goBtn.enabled !== 'function' || goBtn.enabled())) {
        if (pendingGoWithoutProgress) {
          noProgressGoCount++
          if (noProgressGoCount >= 3) {
            warnInfo(['新版巡护 GO 连续 {} 次无有效推进，熔断退出', noProgressGoCount])
            return false
          }
        }
        currentState = 'go'
        triggeredPatrol = true
        pendingGoWithoutProgress = true
        logFloaty.pushLog('点击新版巡护 GO（第' + loop + '轮）')
        clickWidgetReliable(goBtn)
        waitForNewPatrolReaction(7500)
        sameStateCount = currentState === lastState ? sameStateCount + 1 : 0
        lastState = currentState
        if (sameStateCount >= 3) {
          warnInfo(['新版巡护 GO 连续无响应，安全退出'])
          return false
        }
        continue
      }

      currentState = 'idle'
      sleep(1000)
      sameStateCount = currentState === lastState ? sameStateCount + 1 : 0
      lastState = currentState
      if (sameStateCount >= 3) {
        warnInfo(['新版巡护连续3轮无有效状态变化，安全退出'])
        return false
      }
    }
    warnInfo(['新版巡护达到最大循环次数 {}，结束新版巡护', MAX_NEW_PATROL_LOOPS])
    return false
  }

  this.NEW_PATROL_TASK_RULES = NEW_PATROL_TASK_RULES
  this.isMoreStepsDialogOpen = isMoreStepsDialogOpen
  this.parseBrowseSeconds = parseBrowseSeconds
  this.scanMoreStepsTasks = scanMoreStepsTasks
  this.matchTaskRule = matchTaskRule
  this.runMoreStepsTasks = runMoreStepsTasks
  this.runNewPatrolLoop = runNewPatrolLoop
  this.run = function () {
    if (!navigator.ensurePatrolPage('new', 3)) {
      warnInfo(['未进入新版巡护页面，跳过新版巡护'])
      return false
    }
    logFloaty.pushLog('开始执行新版巡护：先完成更多巡护步数任务')
    runMoreStepsTasks()
    logFloaty.pushLog('开始执行新版巡护 GO 主循环')
    if (!navigator.isNewPatrolPage()) {
      navigator.ensurePatrolPage('new', 2)
    }
    runNewPatrolLoop()
    navigator.dismissNewPatrolOverlays(2)
    return true
  }
}

function Patrol () {
  let navigator = new PatrolNavigator()
  let newPatrolRunner = new NewPatrolRunner(navigator)

  this.navigator = navigator
  this.newPatrolRunner = newPatrolRunner

  this.openForest = function (targetVersion) {
    return navigator.startApp(targetVersion || 'new')
  }

  this.exec = function () {
    logFloaty.pushLog('启动森林巡护（先新版后旧版）')
    if (this.openForest('new')) {
      newPatrolRunner.run()
    } else {
      warnInfo(['未能确认进入新版巡护页面，尝试直接切换旧版'], true)
    }

    logFloaty.pushLog('切换至旧版森林巡护')
    if (navigator.ensurePatrolPage('old', 3)) {
      debugInfo(['开始执行旧版巡护'])
      let PatrolWalker = prepareWalker(navigator)
      let walker = new PatrolWalker()
      walker.operate()
    } else {
      warnInfo(['无法进入旧版森林巡护页面，跳过旧版巡护'], true)
    }
    debugInfo(['巡护结束'])
    commonFunctions.minimize()
    exit()
  }
}

function prepareWalker (navigator) {
  function PatrolWalker () {
    this.currentState = 'init'
    this.ended = false
    this.loopCount = 0
    this.operate = function () {
      this.currentWalker = new InitWalker()
      let lastState = this.currentState
      do {
        WarningFloaty.clearAll()
        this.currentWalker.doOperate(this)
        if (lastState == this.currentState) {
          this.loopCount++
          this.duplicateState = true
        } else {
          this.loopCount = 0
          this.duplicateState = false
        }
        lastState = this.currentState
        sleep(2000)
        debugInfo(['current loop count: {}', this.loopCount])
      } while (this.checkCurrentState() && this.loopCount <= 10)
      if (this.loopCount >= 10) {
        warnInfo(['可能界面卡死循环了'], true)
      }
    }

    this.checkCurrentState = function () {
      if (this.ended) {
        WarningFloaty.clearAll()
        return false
      }
      auto.clearCache && auto.clearCache()
      // 等待动画结束
      sleep(1500)
      WarningFloaty.clearAll()
      logFloaty.pushLog('检查是否有关闭按钮')
      let closeDialog = widgetUtils.widgetGetById('J_event_main-btn', 1000, matcher => matcher.filter(node => node.text().indexOf('派它巡护') < 0))
      if (closeDialog) {
        closeDialog = {
          content: closeDialog.text() || closeDialog.desc(),
          target: closeDialog
        }
      } else {
       closeDialog = widgetUtils.widgetGetOne('关闭|送去鼓励|继续|继续前进', 1000, true, true, matcher => matcher.boundsInside(0, config.device_height / 2, config.device_width, config.device_height))
      }
      if (closeDialog) {
        WarningFloaty.addRectangle(closeDialog.content, boundsToRegion(closeDialog.target.bounds()))
        logFloaty.pushLog('找到' + closeDialog.content + '按钮')
        automator.clickCenter(closeDialog.target)
        sleep(1000)
        if (closeDialog.content.indexOf('观看视频') > -1) {
          this.currentWalker = new VideoWalker()
        } else {
          this.currentWalker = new InitWalker()
          this.currentWalker.tmpState = 'close'
        }
        WarningFloaty.clearAll()
        return true
      }
      logFloaty.pushLog('检查当前界面元素')
      sleep(1000)
      let answerBtnsExists = widgetUtils.idCheck('J_event_answerBtns', 1000)
      if (answerBtnsExists) {
        logFloaty.pushLog('切换为回答提问')
        this.currentWalker = new QuestionWalker()
        return true
      }
      let stateCheckWidget = widgetUtils.widgetGetOne('追寻踪迹|观看视频.*|邀请好友得巡护机会', 1500, true)
      if (stateCheckWidget) {
        let content = stateCheckWidget.content
        WarningFloaty.addRectangle(content, boundsToRegion(stateCheckWidget.target.bounds()))
        switch (content) {
          case '追寻踪迹':
            logFloaty.pushLog('切换为追寻踪迹')
            this.currentWalker = new SeekWalker()
            return true
          case '观看视频':
            logFloaty.pushLog('切换为观看视频')
            this.currentWalker = new VideoWalker()
            return true
          case '邀请好友得巡护机会':
            logFloaty.pushLog('切换为邀请好友')
            this.currentWalker = new InviteWalker()
            return true
          default:
            errorInfo(['无法确认当前状态：{}', content])
            logFloaty.pushErrorLog('无法确认当前状态：' + content)
        }
      }
      let checkWidget = widgetUtils.widgetGetOne('兑换巡护机会|开始巡护.*', 1000, true)
      if (checkWidget) {
        let content = checkWidget.content
        if (content == '兑换巡护机会') {
          logFloaty.pushLog('切换为兑换机会')
          this.currentRemainTime = ''
          this.currentWalker = new ExchangeWalker()
          return true
        }
        WarningFloaty.addRectangle('开始巡护', boundsToRegion(checkWidget.target.bounds()))
        logFloaty.pushLog('切换为初始状态')
        this.currentRemainTime = checkWidget.content
        this.currentWalker = new InitWalker()
        return true
      }
      logFloaty.pushWarningLog('无法确定当前状态，退出执行')
      warnInfo(['无法确定当前状态，退出执行'], true)
      if (/开始巡护.*[1-9]/.test(this.currentRemainTime)) {
        logFloaty.pushWarningLog('检测到当前还存在巡护次数，设置五分钟后重试')
        commonFunctions.setUpAutoStart(5)
      }
      return false
    }
  }

  PatrolWalker.prototype.doOperate = function () {
    errorInfo(['do nonthing, should be override by subclass'], true)
  }

  function extend(child, parent) {
    child.prototype = Object.create(parent.prototype)
    child.prototype.constructor = child
  }
  function InitWalker () {
    PatrolWalker.call(this)
  }

  extend(InitWalker, PatrolWalker)
  InitWalker.prototype.doOperate = function (context) {
    context.currentState = this.tmpState || 'init'
    let start = widgetUtils.widgetGetOne('开始巡护.*', 1000)
    if (start) {
      automator.clickCenter(start)
      sleep(1000)
    }
  }


  function SeekWalker () {
    PatrolWalker.call(this)
  }

  extend(SeekWalker, PatrolWalker)
  SeekWalker.prototype.doOperate = function (context) {
    context.currentState = 'seek'
    sleep(1000)
    let seekTrack = widgetUtils.widgetGetOne('追寻踪迹', 1000)
    if (seekTrack) {
      WarningFloaty.addRectangle('追寻踪迹', boundsToRegion(seekTrack.bounds()))
      // automator.clickCenter(seekTrack)
      seekTrack.click()
      sleep(1000)
      let keepForward = widgetUtils.widgetGetOne('继续前进', 1000)
      if (keepForward) {
        WarningFloaty.addRectangle('继续前进', boundsToRegion(keepForward.bounds()))
        logFloaty.pushLog('找到了继续前进')
        automator.clickCenter(keepForward)
        sleep(1000)
      }
    }
  }

  function InviteWalker () {
    PatrolWalker.call(this)
  }
  extend(InviteWalker, PatrolWalker)
  InviteWalker.prototype.doOperate = function (context) {
    context.currentState = 'invite'
    if (config.invite_friends_gaint_chance) {
      let invite = widgetUtils.widgetGetOne('邀请TA', 1000)
      if (invite) {
        debugInfo('点击邀请TA')
        automator.clickCenter(invite)
        sleep(1000)
        let continueWalk = widgetUtils.widgetGetOne('继续', 1000)
        if (continueWalk) {
          automator.clickCenter(continueWalk)
          sleep(1000)
        }
      }
    } else {
      let closeInvite = widgetUtils.widgetGetById('inviteFriendDialog-close', 1000)
      if (closeInvite) {
        WarningFloaty.addRectangle('关闭邀请', boundsToRegion(closeInvite.bounds()))
        logFloaty.pushLog('关闭邀请')
        automator.clickCenter(closeInvite)
        sleep(1000)
      }
    }
  }

  function ExchangeWalker () {
    PatrolWalker.call(this)
  }

  extend(ExchangeWalker, PatrolWalker)
  ExchangeWalker.prototype.doOperate = function (context) {
    context.currentState = 'exchange'
    let exchange = widgetUtils.widgetGetOne('兑换巡护机会', 1000)
    if (exchange) {
      WarningFloaty.addRectangle('兑换巡护机会', boundsToRegion(exchange.bounds()))
      automator.clickCenter(exchange)
      sleep(1000)
      let exchangeInstantly = widgetUtils.widgetGetOne('立即兑换', 1000)
      if (exchangeInstantly) {
        debugInfo(['点击立即兑换'])
        WarningFloaty.clearAll()
        WarningFloaty.addRectangle('立即兑换', boundsToRegion(exchangeInstantly.bounds()))
        logFloaty.pushLog('点击立即兑换')
        automator.clickCenter(exchangeInstantly)
        sleep(1000)
      } else {
        let ended = widgetUtils.widgetGetOne('.*(兑换次数已达上限|步数不足).*', 1000)
        if (ended) {
          WarningFloaty.clearAll()
          WarningFloaty.addRectangle(ended.desc() || ended.text() || '次数不够', boundsToRegion(ended.bounds()))
          warnInfo(['兑换已达到上限或步数不足'], true)
          logFloaty.pushWarningLog('兑换已达到上限或步数不足')
          context.ended = true
        }
      }
    } else {
      warnInfo(['未找到兑换巡护机会按钮'])
      logFloaty.pushWarningLog('未找到兑换巡护机会按钮')
      context.ended = true
    }
  }
  function VideoWalker () {
    PatrolWalker.call(this)
  }

  extend(VideoWalker, PatrolWalker)
  VideoWalker.prototype.doOperate = function (context) {
    context.currentState = 'video'
    sleep(1000)
    let watchVideo = widgetUtils.widgetGetOne('观看视频.*', 1000)
    if (watchVideo) {
      WarningFloaty.addRectangle('观看视频', boundsToRegion(watchVideo.bounds()))
      automator.clickCenter(watchVideo)
      infoLog('观看视频，等待15秒', true)
      logFloaty.pushLog('观看视频，等待15秒')
      let count = 15
      while (count-- > 0) {
        logFloaty.replaceLastLog('观看视频，等待' + count + '秒')
        sleep(1000)
      }
      sleep(1000)
      WarningFloaty.clearAll()
      automator.back()
      let tryTime = 3
      let returned = false
      while (!(returned = widgetUtils.widgetWaiting('.*保护地.*', null, 2000)) && --tryTime > 0) {
        automator.back()
      }
      if (!returned && navigator) {
        logFloaty.pushWarningLog('视频返回未回到旧版巡护页，尝试重新进入旧版')
        navigator.ensurePatrolPage('old')
      }
    } else {
      let tryTime = 3
      let returned = false
      logFloaty.pushWarningLog('未找到观看视频按钮')
      while (!(returned = widgetUtils.widgetWaiting('.*保护地.*', null, 2000)) && --tryTime > 0) {
        automator.back()
      }
      if (!returned && navigator) {
        logFloaty.pushWarningLog('未回到旧版巡护页，尝试重新进入旧版')
        navigator.ensurePatrolPage('old')
      }
    }
  }

  function QuestionWalker() {
    PatrolWalker.call(this)
  }
  extend(QuestionWalker, PatrolWalker)
  QuestionWalker.prototype.doOperate = function (context) {
    context.currentState = 'question'
    sleep(1000)
    let target = selector().className('android.widget.Button').filter(node => node.bounds().left < config.device_width * 0.3 && node.bounds().right > 0.8 * config.device_width).findOne(config.timeout_findOne)
    if (target) {
      WarningFloaty.addRectangle(target.desc() || target.text(), boundsToRegion(target.bounds()))
      if (!target.click()) {
        // 如果无法通过click触发 使用控件位置偏移
        let regionBounds = target.bounds()
        // 这该死的控件 和实际有偏差 中心点x 顶点下偏移10像素
        automator.click(regionBounds.centerX(), regionBounds.top + 10)
      }
    } else {
      logFloaty.pushLog('查找答案控件失败')
    }
  }
  return PatrolWalker
}

function boundsToRegion (bd) {
  return [bd.left, bd.top, bd.right - bd.left, (bd.bottom - bd.top)]
}