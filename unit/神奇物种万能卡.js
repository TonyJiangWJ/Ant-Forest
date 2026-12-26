let { config } = require('../config.js')(runtime, global)
// config.buddha_like_mode = false
let singletonRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let { logInfo, errorInfo, warnInfo, debugInfo, infoLog, debugForDev, clearLogFile, flushAllLogs } = singletonRequire('LogUtils')
let floatyInstance = singletonRequire('FloatyUtil')
floatyInstance.enableLog()
let commonFunctions = singletonRequire('CommonFunction')
let widgetUtils = singletonRequire('WidgetUtils')
let automator = singletonRequire('Automator')
let YoloTrainHelper = singletonRequire('YoloTrainHelper')
let YoloDetectionUtil = singletonRequire('YoloDetectionUtil')
let runningQueueDispatcher = singletonRequire('RunningQueueDispatcher')
let TouchController = require('../lib/TouchController.js')
let logFloaty = singletonRequire('LogFloaty')
let warningFloaty = singletonRequire('WarningFloaty')
let NotificationHelper = singletonRequire('Notification')
let ocrUtil = require('../lib/LocalOcrUtil.js')
let bigModelVisionUtil = require('../lib/BigModelVisionUtil.js')
let formatDate = require('../lib/DateUtil.js')
// 神奇海洋专用通知id
const NOTIFICATION_ID = config.notificationId * 10 + 2
infoLog(['当前使用的OCR类型为：{} 是否启用：{}', ocrUtil.type, ocrUtil.enabled])
infoLog(['当前使用的AI视觉识别类型为：{} 是否启用：{}', bigModelVisionUtil.type, bigModelVisionUtil.enabled])
let unlocker = require('../lib/Unlock.js')
// 回收图像资源
let resourceMonitor = require('../lib/ResourceMonitor.js')(runtime, global)
let SCALE_RATE = config.scaleRate
let cvt = (v) => parseInt(v * SCALE_RATE)
let bigModelVisionDisabled = !bigModelVisionUtil.enabled
let bigModelVisionPrompt = '图片中间偏下是否存在一个关闭弹窗的按钮，如果有，给出它的点击位置。只需要返回关闭按钮的Tap坐标。'
config.not_lingering_float_window = true
config.sea_ball_region = config.sea_ball_region || [cvt(860), cvt(1350), cvt(140), cvt(160)]
logInfo('======加入任务队列，并关闭重复运行的脚本=======')
runningQueueDispatcher.addRunningTask()

// 注册自动移除运行中任务
commonFunctions.registerOnEngineRemoved(function () {
  if (config.auto_lock === true && unlocker.needRelock() === true) {
    debugInfo('重新锁定屏幕')
    automator.lockScreen()
    unlocker.saveNeedRelock(true)
  }
  config.resetBrightness && config.resetBrightness()
  debugInfo('校验并移除已加载的dex')
  if (typeof destoryPool != 'undefined') {
    destoryPool()
  }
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

const _package_name = 'com.eg.android.AlipayGphone'
let HOME_PAGE_ANCHOR_REGEX = '领抽卡机会|抽好友卡片|抽卡截止日期|收集进度|当前图鉴|抽好友卡'
let TASK_DRAWER_ANCHOR_REGEX = '任务奖励|我的道具|万能任务|逛一逛市集'
let UNIVERSAL_TASK_TITLE_REGEX = '万能任务.*|.*逛一逛市集.*|.*万能卡道具.*'
let UNIVERSAL_TASK_ACTION_REGEX = '^(去看看|去逛逛|去完成|立即领取|领取|已完成|今日完成)$'
let BROWSE_DISMISS_POPUP_REGEX = '放弃奖励|残忍离开|知道了|跳过'
let BROWSE_OVERLAY_PROMPT_REGEX = '猜价格赢额外奖励|最高可获得|立即参与|抽好友道具卡'
let executeArguments = config.parseExecArgv()
let executeByTimeTask = !!engines.myEngine().execArgv.intent
if (executeArguments) {
  debugInfo(['启动参数：{}', JSON.stringify(executeArguments)])
}
if (executeArguments.change_auto_start) {
  // 修改自启动脚本，避免参数丢失
  config._force_auto_start_script = executeArguments.change_auto_start
}

unlocker.exec()
commonFunctions.listenDelayStart()
commonFunctions.requestScreenCaptureOrRestart()

if (executeByTimeTask || executeArguments.executeByDispatcher) {
  if (!(executeArguments.find_friend_trash || executeArguments.collect_reward)) {
    commonFunctions.showCommonDialogAndWait('神奇物种签到收集万能卡')
  }
  lanuchApp()
  sleep(1000)
  doCollectCards()
  // 执行主要动作
  commonFunctions.minimize()
  exit()
} else {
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
        thread.setName('magic-operator-' + thread.getName())
        return thread
      }
    })
  )
  function destoryPool () {
    threadPool && threadPool.shutdown()
  }
  let data = {
    _clickExecuting: false,
    set clickExecuting (val) {
      threadPool.execute(function () {
        if (val) {
          logFloaty.logQueue.push('点击执行中，请稍等', '#888888')
        } else {
          logFloaty.logQueue.push('执行完毕', '#888888')
        }
      })
      this._clickExecuting = val
    },
    get clickExecuting () {
      return this._clickExecuting
    },
    btnDrawables: {}
  }

  // 启动UI形式，支持手动执行更多功能
  let btns = [
    {
      id: 'launch_app',
      text: '打开界面',
      textSize: 6,
      onClick: function () {
        lanuchApp()
      }
    },
    // {
    //   id: 'do_daily_sign',
    //   text: '执行每日签到',
    //   textSize: 6,
    //   onClick: function () {
    //     //
    //   }
    // },
    {
      id: 'do_collect_cards',
      text: '领万能卡',
      onClick: function () {
        //
        doCollectCards()
      }
    },
    // {
    //   id: 'help_friends',
    //   text: '抽好友卡',
    //   onClick: () => {
    //     //
    //   },
    // },
    {
      id: 'exit',
      color: '#EB393C',
      rippleColor: '#C2292C',
      text: '退出脚本',
      onClick: function () {
        exit()
      }
    }
  ]

  let window = floaty.rawWindow(
    `<horizontal>
    <vertical padding="1">
   ${btns.map(btn => {
      return `<vertical padding="1"><button id="${btn.id}" text="${btn.text}" textSize="${btn.textSize ? btn.textSize : 12}sp" w="*" h="30" marginTop="5" marginBottom="5" /></vertical>`
    }).join('\n')
    }</vertical>
  </horizontal>`)

  function setButtonStyle (btnId, color, rippleColor) {
    let shapeDrawable = new GradientDrawable();
    shapeDrawable.setShape(GradientDrawable.RECTANGLE);
    // 设置圆角大小，或者直接使用setCornerRadius方法
    // shapeDrawable.setCornerRadius(20); // 调整这里的数值来控制圆角的大小
    let radius = util.java.array('float', 8)
    for (let i = 0; i < 8; i++) {
      radius[i] = 20
    }
    shapeDrawable.setCornerRadii(radius); // 调整这里的数值来控制圆角的大小
    shapeDrawable.setColor(colors.parseColor(color || '#3FBE7B')); // 按钮的背景色
    shapeDrawable.setPadding(10, 10, 10, 10); // 调整这里的数值来控制按钮的内边距
    // shapeDrawable.setStroke(5, colors.parseColor('#FFEE00')); // 调整这里的数值来控制按钮的边框宽度和颜色
    data.btnDrawables[btnId] = shapeDrawable
    let btn = window[btnId]
    btn.setShadowLayer(10, 5, 5, colors.parseColor('#888888'))
    btn.setBackground(new RippleDrawable(ColorStateList.valueOf(colors.parseColor(rippleColor || '#27985C')), shapeDrawable, null))
  }

  function changeButtonStyle (btnId, handler, color, storkColor) {
    handler = handler || function (shapeDrawable) {
      color && shapeDrawable.setColor(colors.parseColor(color))
      storkColor && shapeDrawable.setStroke(5, colors.parseColor(storkColor))
    }
    handler(data.btnDrawables[btnId])
  }

  ui.run(() => {
    window.setPosition(config.device_width * 0.1, config.device_height * 0.5)
  })
  btns.forEach(btn => {
    ui.run(() => {
      if (typeof btn.render == 'function') {
        btn.render(window[btn.id])
      } else {
        setButtonStyle(btn.id, btn.color, btn.rippleColor)
      }
    })
    if (btn.onClick) {
      window[btn.id].on('click', () => {
        // region 点击操作执行中，对于collect_friends触发终止，等待执行结束
        if (data.clickExecuting) {
          if (btn.handleExecuting) {
            btn.handleExecuting()
            return
          }
          threadPool.execute(function () {
            logFloaty.pushLog('点击执行中，请稍等')
          })
          return
        }
        data.clickExecuting = true
        // endregion
        threadPool.execute(function () {
          try {
            btn.onClick()
          } catch (e) {
            errorInfo(['点击执行异常：{} {}', e, e.message], true)
            commonFunctions.printExceptionStack(e)
          } finally {
            data.clickExecuting = false
          }
        })
      })
    }
  })

  window.exit.setOnTouchListener(new TouchController(window, () => {
    exit()
  }, () => {
    changeButtonStyle('exit', null, '#FF753A', '#FFE13A')
  }, () => {
    changeButtonStyle('exit', (drawable) => {
      drawable.setColor(colors.parseColor('#EB393C'))
      drawable.setStroke(0, colors.parseColor('#3FBE7B'))
    })
  }).createListener())

}


function getScreenSize () {
  let width = Number(config.device_width || (typeof device !== 'undefined' ? device.width : 0) || 1080)
  let height = Number(config.device_height || (typeof device !== 'undefined' ? device.height : 0) || 2400)
  return { width: width, height: height }
}

function parseBrowseDurationSeconds (titleText) {
  let text = String(titleText || '')
  let match = text.match(/(\d+)\s*[sS秒]/)
  if (match) {
    let parsed = parseInt(match[1], 10)
    if (isFinite(parsed) && parsed >= 5 && parsed <= 60) {
      return parsed
    }
  }
  return 15
}

function isOnMagicSpeciesHome (timeout) {
  if (commonFunctions.myCurrentPackage() !== _package_name) {
    return false
  }
  return !!widgetUtils.widgetCheck(HOME_PAGE_ANCHOR_REGEX, timeout || 1000)
}

function isTaskDrawerOpen (timeout) {
  return !!widgetUtils.widgetCheck(TASK_DRAWER_ANCHOR_REGEX, timeout || 1000)
}

function lanuchApp (retry) {
  if (isOnMagicSpeciesHome(1000) || isTaskDrawerOpen(500)) {
    logFloaty.pushLog('当前已经打开了神奇物种界面')
    return true
  }
  commonFunctions.backHomeIfInVideoPackage()
  app.startActivity({
    action: 'VIEW',
    data: 'alipays://platformapi/startapp?appId=68687886',
    packageName: _package_name
  })
  let screenSize = getScreenSize()
  floatyInstance.setFloatyInfo({ x: screenSize.width / 2, y: screenSize.height / 2 }, "查找是否有'打开'对话框")
  let confirm = widgetUtils.widgetGetOne(/^打开$/, 1000)
  if (confirm) {
    automator.clickCenter(confirm)
  }
  sleep(1500)
  logFloaty.pushLog('等待神奇物种页面元素')
  let checkResult = widgetUtils.widgetCheck(HOME_PAGE_ANCHOR_REGEX, 5000)
  if (checkResult) {
    logFloaty.pushLog('打开神奇物种成功')
  } else {
    logFloaty.pushWarningLog('首次校验未命中首页，检查是否有每日签到或领卡弹窗')
    let popupGuard = 0
    while (popupGuard++ < 4) {
      let reward = widgetUtils.widgetGetOne('.*(收下|再抽一次|开心收下|知道了).*', 1000)
      if (!reward) {
        break
      }
      logFloaty.pushLog('点击弹窗按钮：' + (reward.text() || reward.desc() || ''))
      automator.clickCenter(reward)
      sleep(1000)
    }
    checkResult = widgetUtils.widgetCheck(HOME_PAGE_ANCHOR_REGEX, 3000)
  }
  if (!checkResult && !retry) {
    commonFunctions.minimize(_package_name)
    sleep(800)
    return lanuchApp(true)
  }
  return checkResult
}

function openTaskDrawer () {
  if (isTaskDrawerOpen(800)) {
    logFloaty.pushLog('任务奖励抽屉已打开')
    return true
  }
  let entry = widgetUtils.widgetGetOne('领抽卡机会|奖励', 2000)
  if (entry) {
    logFloaty.pushLog('通过无障碍找到任务入口：' + (entry.text() || entry.desc() || '领抽卡机会'))
    automator.clickCenter(entry)
    sleep(1200)
    if (isTaskDrawerOpen(2500)) {
      return true
    }
  }
  let screenSize = getScreenSize()
  let lowerRegion = [0, Math.floor(screenSize.height * 0.55), screenSize.width, Math.ceil(screenSize.height * 0.45)]
  let ocrEntry = ocrWait('领抽卡机会|奖励', lowerRegion, 2)
  if (ocrEntry && ocrEntry.bounds) {
    logFloaty.pushLog('通过OCR找到任务入口：' + ocrEntry.label)
    automator.click(ocrEntry.bounds.centerX(), ocrEntry.bounds.centerY())
    sleep(1200)
    if (isTaskDrawerOpen(2500)) {
      return true
    }
  }
  logFloaty.pushErrorLog('未能打开领抽卡机会任务抽屉')
  return false
}

function findActionButtonForRowByAccessibility (titleBounds) {
  if (!titleBounds) return null
  let titleCenterY = titleBounds.centerY()
  let titleHeight = Math.max(40, titleBounds.height())
  let maxDeltaY = Math.max(120, Math.floor(titleHeight * 2.2))
  let candidates = widgetUtils.widgetGetAll(UNIVERSAL_TASK_ACTION_REGEX, 1200)
  if (!candidates || candidates.length === 0) return null
  let best = null
  let bestDist = Infinity
  for (let i = 0; i < candidates.length; i++) {
    let node = candidates[i]
    if (!node) continue
    let b = node.bounds()
    if (!b || b.centerX() <= titleBounds.left) continue
    let dy = Math.abs(b.centerY() - titleCenterY)
    if (dy <= maxDeltaY && dy < bestDist) {
      bestDist = dy
      best = node
    }
  }
  if (!best) return null
  let text = String(best.text() || best.desc() || '').trim()
  let bounds = best.bounds()
  return {
    source: 'accessibility',
    label: text,
    widget: best,
    centerX: bounds.centerX(),
    centerY: bounds.centerY(),
    bounds: bounds
  }
}

function buildRowActionOcrRegion (titleBounds) {
  let screenSize = getScreenSize()
  let titleHeight = Math.max(40, titleBounds.height())
  let left = Math.max(0, Math.min(screenSize.width - 100, titleBounds.right - Math.floor(screenSize.width * 0.08)))
  let top = Math.max(0, titleBounds.top - Math.floor(titleHeight * 0.6))
  let width = Math.max(80, screenSize.width - left)
  let height = Math.min(screenSize.height - top, Math.max(titleHeight * 3, Math.floor(screenSize.height * 0.08)))
  return [left, top, width, height]
}

function findUniversalCardTask () {
  let titleWidget = widgetUtils.widgetGetOne(UNIVERSAL_TASK_TITLE_REGEX, 2000)
  if (titleWidget) {
    let titleText = String(titleWidget.text() || titleWidget.desc() || '').trim()
    let titleBounds = titleWidget.bounds()
    let action = findActionButtonForRowByAccessibility(titleBounds)
    if (action) {
      return {
        title: titleText,
        durationSeconds: parseBrowseDurationSeconds(titleText),
        action: action
      }
    }
    let ocrRegion = buildRowActionOcrRegion(titleBounds)
    debugInfo(['万能卡任务右侧OCR校验区域：{}', JSON.stringify(ocrRegion)])
    warningFloaty.addRectangle('万能卡按钮区域', ocrRegion)
    let ocrAction = ocrWait('去看看|去逛逛|去完成|立即领取|领取|已完成|今日完成', ocrRegion, 2)
    if (ocrAction && ocrAction.bounds) {
      return {
        title: titleText,
        durationSeconds: parseBrowseDurationSeconds(titleText),
        action: {
          source: 'ocr',
          label: ocrAction.label,
          centerX: ocrAction.bounds.centerX(),
          centerY: ocrAction.bounds.centerY(),
          bounds: ocrAction.bounds
        }
      }
    }
  }
  let screenSize = getScreenSize()
  let drawerRegion = [0, Math.floor(screenSize.height * 0.35), screenSize.width, Math.ceil(screenSize.height * 0.65)]
  let ocrTitle = ocrWait('万能任务|逛一逛市集|万能卡道具', drawerRegion, 2)
  if (ocrTitle && ocrTitle.bounds) {
    let ocrRegion = buildRowActionOcrRegion(ocrTitle.bounds)
    debugInfo(['OCR回退校验区域：{}', JSON.stringify(ocrRegion)])
    warningFloaty.addRectangle('万能卡按钮区域', ocrRegion)
    let ocrAction = ocrWait('去看看|去逛逛|去完成|立即领取|领取|已完成|今日完成', ocrRegion, 2)
    if (ocrAction && ocrAction.bounds) {
      return {
        title: ocrTitle.label,
        durationSeconds: parseBrowseDurationSeconds(ocrTitle.label),
        action: {
          source: 'ocr',
          label: ocrAction.label,
          centerX: ocrAction.bounds.centerX(),
          centerY: ocrAction.bounds.centerY(),
          bounds: ocrAction.bounds
        }
      }
    }
  }
  return null
}

function clickTaskAction (action) {
  if (!action) return false
  if (action.widget) {
    return automator.clickCenter(action.widget)
  }
  return automator.click(action.centerX, action.centerY)
}

function confirmRewardDialogIfPresent () {
  sleep(800)
  let confirm = widgetUtils.widgetGetOne('^(收下|开心收下|知道了|确定)$', 1500)
  if (confirm) {
    logFloaty.pushLog('确认领取弹窗：' + (confirm.text() || confirm.desc() || ''))
    automator.clickCenter(confirm)
    sleep(600)
    return true
  }
  return false
}

function returnToTaskDrawerAfterBrowse () {
  for (let i = 0; i < 4; i++) {
    if (isTaskDrawerOpen(1200)) {
      return true
    }
    if (isOnMagicSpeciesHome(800)) {
      return openTaskDrawer()
    }
    automator.back()
    sleep(1200)
  }
  if (isTaskDrawerOpen(1000)) return true
  if (isOnMagicSpeciesHome(800)) return openTaskDrawer()
  return false
}

function doCollectCards () {
  if (!lanuchApp()) {
    logFloaty.pushErrorLog('打开神奇物种界面失败，执行失败')
    return false
  }
  if (!openTaskDrawer()) {
    return false
  }
  let task = findUniversalCardTask()
  if (!task || !task.action) {
    logFloaty.pushErrorLog('未能找到万能卡逛一逛任务入口')
    return false
  }
  let actionLabel = task.action.label
  logFloaty.pushLog('识别万能卡任务[' + task.title + '] 状态：' + actionLabel + '（来源：' + task.action.source + '）')
  if (/已完成|今日完成/.test(actionLabel)) {
    logFloaty.pushLog('当日万能卡任务已完成：' + actionLabel)
    return true
  }
  if (/立即领取|领取/.test(actionLabel)) {
    logFloaty.pushLog('直接点击领取万能卡奖励')
    clickTaskAction(task.action)
    confirmRewardDialogIfPresent()
    return true
  }
  if (/去看看|去逛逛|去完成/.test(actionLabel)) {
    clickTaskAction(task.action)
    logFloaty.pushLog('等待进入逛一逛界面（计划浏览 ' + task.durationSeconds + 's）')
    sleep(2000)
    widgetUtils.widgetCheck('逛商品得万能卡|逛一逛|浏览得|以下信息由支付宝', 2500)
    browseAds(task.durationSeconds)
    logFloaty.pushLog('返回任务抽屉领取万能卡奖励')
    if (!returnToTaskDrawerAfterBrowse()) {
      logFloaty.pushWarningLog('返回任务抽屉失败，尝试重新打开神奇物种')
      if (!lanuchApp() || !openTaskDrawer()) {
        return false
      }
    }
    sleep(1000)
    let afterTask = findUniversalCardTask()
    if (afterTask && afterTask.action) {
      let afterLabel = afterTask.action.label
      if (/立即领取|领取/.test(afterLabel)) {
        logFloaty.pushLog('点击领取万能卡奖励：' + afterLabel)
        clickTaskAction(afterTask.action)
        confirmRewardDialogIfPresent()
        return true
      }
      if (/已完成|今日完成/.test(afterLabel)) {
        logFloaty.pushLog('万能卡任务已完成并自动发放：' + afterLabel)
        return true
      }
      logFloaty.pushWarningLog('返回后万能卡任务状态未就绪：' + afterLabel)
      return false
    }
    logFloaty.pushWarningLog('返回后未能重新定位万能卡任务行')
    return false
  }
  logFloaty.pushWarningLog('未识别的万能卡按钮状态：' + actionLabel)
  return false
}

function findAccessibilityOverlayCloseButton (screenSize, minTopY) {
  let centerLeft = Math.floor(screenSize.width * 0.35)
  let centerRight = Math.ceil(screenSize.width * 0.65)
  let topBound = Math.max(Math.floor(screenSize.height * 0.45), Math.floor(minTopY || 0))
  let bottomBound = Math.floor(screenSize.height * 0.92)
  let minSize = Math.floor(screenSize.width * 0.03)
  let maxSize = Math.ceil(screenSize.width * 0.16)
  try {
    let nodes = boundsInside(centerLeft, topBound, centerRight, bottomBound).visibleToUser(true).find()
    let best = null
    let bestScore = Infinity
    let screenCenterX = screenSize.width / 2
    for (let i = 0; i < nodes.length; i++) {
      let node = nodes[i]
      if (!node) continue
      let text = String(node.text() || node.desc() || '').trim()
      let b = node.bounds()
      if (!b) continue
      let w = b.width()
      let h = b.height()
      if (w < minSize || h < minSize || w > maxSize || h > maxSize) continue
      let ratio = w > h ? w / h : h / w
      if (ratio > 1.6) continue
      let isExplicitClose = /关闭|close|cancel|×|✕/i.test(text)
      let isIconClass = /Image|Button|View/i.test(String(node.className() || ''))
      if (!isExplicitClose && !(node.clickable() && isIconClass && !text)) continue
      let score = Math.abs(b.centerX() - screenCenterX) + (isExplicitClose ? 0 : 200)
      if (score < bestScore) {
        bestScore = score
        best = node
      }
    }
    return best
  } catch (e) {
    debugInfo('无障碍查找居中关闭按钮异常：' + e)
    return null
  }
}

function dismissBrowsePopupLocally () {
  let screenSize = getScreenSize()
  let safeMinY = Math.floor(screenSize.height * 0.15)
  let popupBtn = widgetUtils.widgetGetOne(BROWSE_DISMISS_POPUP_REGEX, 400)
  if (popupBtn) {
    let b = popupBtn.bounds()
    if (b && b.centerY() >= safeMinY) {
      let text = String(popupBtn.text() || popupBtn.desc() || '').trim()
      logFloaty.pushLog('无障碍关闭逛一逛遮挡弹窗：' + text)
      automator.clickCenter(popupBtn)
      sleep(500)
      return true
    }
  }
  let screen = commonFunctions.captureScreen()
  if (screen) {
    let safeRegion = [0, safeMinY, screenSize.width, screenSize.height - safeMinY]
    let results = ocrUtil.recognizeWithBounds(screen, safeRegion, BROWSE_DISMISS_POPUP_REGEX)
    if (results && results.length > 0 && results[0].bounds) {
      logFloaty.pushLog('OCR关闭逛一逛遮挡弹窗：' + results[0].label)
      automator.click(results[0].bounds.centerX(), results[0].bounds.centerY())
      sleep(500)
      return true
    }
    let overlayHits = ocrUtil.recognizeWithBounds(screen, safeRegion, BROWSE_OVERLAY_PROMPT_REGEX)
    if (overlayHits && overlayHits.length > 0) {
      let joinBtn = null
      for (let i = 0; i < overlayHits.length; i++) {
        if (/立即参与/.test(overlayHits[i].label) && overlayHits[i].bounds) {
          joinBtn = overlayHits[i]
          break
        }
      }
      let a11yClose = findAccessibilityOverlayCloseButton(screenSize, joinBtn && joinBtn.bounds ? joinBtn.bounds.bottom : 0)
      if (a11yClose) {
        logFloaty.pushLog('通过无障碍控件关闭居中遮挡弹窗[' + overlayHits[0].label + ']')
        automator.clickCenter(a11yClose)
        sleep(600)
        return true
      }
      if (!bigModelVisionDisabled && checkAndCloseDialog()) {
        logFloaty.pushLog('通过AI视觉关闭纯图居中遮挡弹窗[' + overlayHits[0].label + ']')
        sleep(600)
        return true
      }
      let closeX = Math.round(screenSize.width * 0.5)
      let closeY = joinBtn && joinBtn.bounds
        ? Math.min(Math.round(screenSize.height * 0.90), Math.round(joinBtn.bounds.bottom + screenSize.height * 0.088))
        : Math.round(screenSize.height * 0.707)
      logFloaty.pushLog('纯图弹窗无对应无障碍节点，回退相对位置关闭[' + overlayHits[0].label + '](' + closeX + ',' + closeY + ')')
      automator.click(closeX, closeY)
      sleep(600)
      return true
    }
  }
  return false
}

function browseAds (durationSeconds) {
  let targetSeconds = Math.max(15, Number(durationSeconds || 15)) + 3
  logFloaty.pushLog('准备逛商品（目标有效浏览 ' + targetSeconds + 's）')
  sleep(1000)
  let effectiveMs = 0
  let step = 0
  let lastPopupCheckMs = 0
  let done = false
  let maxTotalMs = (targetSeconds + 30) * 1000
  let totalStartMs = Date.now()
  while (!done && Date.now() - totalStartMs < maxTotalMs) {
    let remaining = Math.ceil((targetSeconds * 1000 - effectiveMs) / 1000)
    if (remaining <= 0) break
    let roundStartMs = Date.now()
    if (step % 2 === 0) {
      automator.randomScrollDown()
    } else {
      automator.randomScrollUp()
    }
    step++
    sleep(800)
    let roundElapsed = Math.min(2500, Date.now() - roundStartMs)
    effectiveMs += roundElapsed
    let remainNow = Math.max(0, Math.ceil((targetSeconds * 1000 - effectiveMs) / 1000))
    logFloaty.replaceLastLog('逛商品 剩余：' + remainNow + 's')
    if (widgetUtils.widgetCheck('任务完成返回领奖|任务已完成|已完成浏览|去领奖|返回领奖', 400)) {
      logFloaty.pushLog('检测到浏览任务已完成提示')
      done = true
      break
    }
    let elapsedTotalMs = Date.now() - totalStartMs
    if (elapsedTotalMs >= 4000 && elapsedTotalMs - lastPopupCheckMs >= 2500) {
      lastPopupCheckMs = elapsedTotalMs
      if (dismissBrowsePopupLocally()) {
        effectiveMs = Math.min(effectiveMs, 3000)
        logFloaty.pushLog('已关闭遮挡弹窗，继续补足有效浏览时长')
      }
    }
  }
  automator.back()
  sleep(1200)
}

function checkAndCloseDialog() {
  logFloaty.pushLog('检查是否有关闭弹窗按钮')
  if (bigModelVisionDisabled) {
    debugInfo('AI视觉识别已禁用，跳过关闭按钮识别')
    return false
  }
  let screen = commonFunctions.captureScreen()
  if (!screen) {
    warnInfo('获取截图失败，无法通过AI识别关闭按钮')
    return false
  }
  let detectRegion = [0, config.device_height * 0.35, config.device_width, config.device_height * 0.65]
  debugInfo(['尝试通过AI识别关闭按钮，识别区域：{}', JSON.stringify(detectRegion)])
  let result = null
  try {
    result = bigModelVisionUtil.requestImage(screen, bigModelVisionPrompt, {
      region: detectRegion,
      timeout: 45,
      model: 'autoglm-phone'
    })
  } catch (e) {
    warnInfo(['AI视觉识别关闭按钮异常，自动禁用：{}', e])
    bigModelVisionDisabled = true
    return false
  }
  if (!result) {
    warnInfo('AI视觉识别关闭按钮无返回结果，自动禁用')
    bigModelVisionDisabled = true
    return false
  }
  if (!result.success) {
    warnInfo(['AI视觉识别关闭按钮失败，自动禁用，错误信息：{} 状态码：{}', result.error || '', result.statusCode || ''])
    bigModelVisionDisabled = true
    return false
  }
  if (result.coordinates) {
    let cx = Number(result.coordinates.x)
    let cy = Number(result.coordinates.y)
    let minY = Math.floor(config.device_height * 0.35)
    let maxY = Math.floor(config.device_height * 0.96)
    if (!isFinite(cx) || !isFinite(cy) || cy < minY || cy > maxY) {
      warnInfo(['AI识别坐标超出安全关闭区域（保护顶部返回栏），忽略本次点击：{}', JSON.stringify(result.coordinates)])
      return false
    }
    debugInfo(['AI识别到安全区域内关闭按钮坐标：{}', JSON.stringify(result.coordinates)])
    automator.click(cx, cy)
    return true
  }
  warnInfo(['AI视觉识别未提取到关闭按钮坐标，自动禁用，响应文本：{}', result.content])
  bigModelVisionDisabled = true
  return false
}

function ocrWait (targetContent, region, tryTime) {
  tryTime = tryTime || 0
  if (tryTime >= 5) {
    logFloaty.pushErrorLog('未能通过ocr找到目标元素：' + targetContent)
    return null
  }
  let results = ocrUtil.recognizeWithBounds(commonFunctions.captureScreen(), region, targetContent)
  if (results && results.length > 0) {
    return results[0]
  } else {
    sleep(500)
    return ocrWait(targetContent, region, tryTime + 1)
  }
}