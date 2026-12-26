;(function shieldRecognitionToolEntry () {
let shieldRecognitionConfig = require('../config.js')(runtime, global).config
shieldRecognitionConfig.buddha_like_mode = false
shieldRecognitionConfig.not_lingering_float_window = true
shieldRecognitionConfig.debuging = true

let shieldRecognitionRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let shieldRecognitionLogUtils = shieldRecognitionRequire('LogUtils')
let logInfo = shieldRecognitionLogUtils.logInfo
let errorInfo = shieldRecognitionLogUtils.errorInfo
let warnInfo = shieldRecognitionLogUtils.warnInfo
let debugInfo = shieldRecognitionLogUtils.debugInfo
let floatyInstance = shieldRecognitionRequire('FloatyUtil')
floatyInstance.enableLog()
let commonFunctions = shieldRecognitionRequire('CommonFunction')
let runningQueueDispatcher = shieldRecognitionRequire('RunningQueueDispatcher')
let YoloDetection = shieldRecognitionRequire('YoloDetectionUtil')
let logFloaty = shieldRecognitionRequire('LogFloaty')
let warningFloaty = shieldRecognitionRequire('WarningFloaty')
let localOcrUtil = require('../lib/LocalOcrUtil.js')
let TouchController = require('../lib/TouchController.js')

logFloaty.fontSize = 30

if (!YoloDetection.enabled) {
  toastLog('当前版本不支持Yolo检测或Yolo模型无效，请检查日志')
  exit()
}
YoloDetection.validLabels()

logInfo('======加入任务队列，并关闭重复运行的脚本=======')
runningQueueDispatcher.addRunningTask()
commonFunctions.registerOnEngineRemoved(function () {
  shieldRecognitionConfig.resetBrightness && shieldRecognitionConfig.resetBrightness()
  debugInfo('校验并移除已加载的dex')
  if (typeof shieldRecognitionThreadPool !== 'undefined' && shieldRecognitionThreadPool) {
    shieldRecognitionThreadPool.shutdownNow()
  }
  warningFloaty.clearAll(DRAW_TYPE)
  runningQueueDispatcher.removeRunningTask(true, false,
    function () {
      shieldRecognitionConfig.isRunning = false
    }
  )
}, 'shield-recognition-tool')

let captureScreenPermit = false
threads.start(function () {
  if (!commonFunctions.requestScreenCaptureOrRestart()) {
    errorInfo('获取截图权限失败, 退出执行')
    exit()
  }
  captureScreenPermit = true
})

importClass(android.graphics.drawable.GradientDrawable)
importClass(android.graphics.drawable.RippleDrawable)
importClass(android.content.res.ColorStateList)
importClass(java.util.concurrent.LinkedBlockingQueue)
importClass(java.util.concurrent.ThreadPoolExecutor)
importClass(java.util.concurrent.TimeUnit)
importClass(java.util.concurrent.ThreadFactory)
importClass(java.util.concurrent.Executors)

let shieldRecognitionThreadPool = new ThreadPoolExecutor(2, 2, 60, TimeUnit.SECONDS, new LinkedBlockingQueue(16),
  new ThreadFactory({
    newThread: function (runnable) {
      let thread = Executors.defaultThreadFactory().newThread(runnable)
      thread.setName('shield-recognition-' + thread.getName())
      return thread
    }
  })
)

let shieldRecognitionState = {
  _clickExecuting: false,
  set clickExecuting (val) {
    shieldRecognitionThreadPool.execute(function () {
      logFloaty.pushLog(val ? '点击执行中，请稍等' : '执行完毕')
    })
    this._clickExecuting = val
  },
  get clickExecuting () {
    return this._clickExecuting
  },
  btnDrawables: {}
}

let DRAW_TYPE = 'shield_detect'
let COLORS = {
  default: '#00ff00',
  shield: '#ff6b6b',
  shieldCenter: '#ff3333',
  oneKey: '#ffa500',
  ocrRegion: '#00bfff',
  ocrBox: '#ff00ff',
  ocrCenter: '#ffff00',
  ocrText: '#ffffff',
  empty: '#ffd166'
}

let shieldRecognitionButtons = [
  {
    id: 'detect',
    text: '检测',
    onClick: function () {
      if (!captureScreenPermit) {
        toastLog('未获取截图权限，请稍等')
        return
      }
      warningFloaty.clearAll(DRAW_TYPE)
      sleep(30)
      let screen = commonFunctions.captureScreen()
      if (!screen) {
        logFloaty.pushErrorLog('截图失败')
        return
      }
      try {
        let start = new Date().getTime()
        let yoloResult = YoloDetection.forward(screen, {
        confidence: 0.5,
        filter: function (result) { return result.label == 'one_key' || result.label == 'collect' || result.label == 'shield' || result.label == 'gift' }
      }) || []
      let yoloCost = new Date().getTime() - start
      let shield = null
      let oneKey = null
      if (yoloResult.length > 0) {
        yoloResult.forEach(function (r) {
          let color = COLORS.default
          if (r.label == 'shield') {
            color = COLORS.shield
            shield = shield || r
          } else if (r.label == 'one_key') {
            color = COLORS.oneKey
            oneKey = oneKey || r
          }
          warningFloaty.addRectangle(r.label + ': ' + r.confidence.toFixed(2), [r.x, r.y, r.width, r.height], color, DRAW_TYPE)
          if (r.label == 'shield') {
            warningFloaty.addCircle('YOLO中心', { x: r.centerX, y: r.centerY, radius: 10 }, COLORS.shieldCenter, DRAW_TYPE)
          }
        })
      }
      logFloaty.pushLog('YOLO耗时：' + yoloCost + 'ms 结果数：' + yoloResult.length)

      let ocrMessage = null
      if (shield && !oneKey) {
        let regionLeft = Math.max(0, parseInt(shield.x - 30))
        let regionTop = Math.max(0, parseInt(shield.y - 30))
        let regionRight = Math.min(shieldRecognitionConfig.device_width, parseInt(shield.x + shield.width + 30))
        let regionBottom = Math.min(shieldRecognitionConfig.device_height, parseInt(shield.y + shield.height + 30))
        let region = [regionLeft, regionTop, regionRight - regionLeft, regionBottom - regionTop]
        warningFloaty.addRectangle('OCR区域', region, COLORS.ocrRegion, DRAW_TYPE)
        if (!localOcrUtil.enabled) {
          ocrMessage = 'OCR不可用'
        } else {
          let ocrStart = new Date().getTime()
          let ocrResults = localOcrUtil.recognizeWithBounds(screen, region) || []
          let ocrCost = new Date().getTime() - ocrStart
          let text = ocrResults.map(function (result) { return result.label }).filter(function (value) { return !!value }).join(' ')
          text = text ? ('' + text).trim() : ''
          ocrMessage = text ? ('倒计时: ' + text) : '倒计时: 未识别到文本'
          logFloaty.pushLog('OCR耗时：' + ocrCost + 'ms 结果数：' + ocrResults.length)
          if (ocrResults.length > 0) {
            ocrResults.forEach(function (result, idx) {
              if (!result || !result.bounds) {
                return
              }
              let bounds = result.bounds
              let rect = [bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top]
              let center = {
                x: bounds.centerX(),
                y: bounds.centerY()
              }
              warningFloaty.addRectangle('OCR' + (idx + 1) + ': ' + (result.label || ''), rect, COLORS.ocrBox, DRAW_TYPE)
              warningFloaty.addCircle('中心点' + (idx + 1), { x: center.x, y: center.y, radius: 8 }, COLORS.ocrCenter, DRAW_TYPE)
            })
          }
        }
        warningFloaty.addText(ocrMessage, { x: region[0], y: Math.max(80, region[1] - 20) }, COLORS.ocrText, 30, DRAW_TYPE)
        logFloaty.pushLog(ocrMessage)
      } else if (shield && oneKey) {
        logFloaty.pushLog('同时识别到保护罩和一键收，跳过OCR')
      } else if (!shield) {
        logFloaty.pushLog('未识别到保护罩')
      }

        logFloaty.pushLog('总耗时：' + (new Date().getTime() - start) + 'ms')
      } finally {
        screen.recycle && screen.recycle()
      }
    }
  },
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

warningFloaty.addText('打开好友保护罩页面后点击“检测”', { x: 100, y: shieldRecognitionConfig.device_height * 0.45 }, COLORS.empty, 30, DRAW_TYPE)
warningFloaty.addText('会绘制YOLO框，并在命中保护罩时显示OCR文本', { x: 100, y: shieldRecognitionConfig.device_height * 0.45 + 50 }, COLORS.empty, 30, DRAW_TYPE)
logFloaty.pushLog('请先打开需要检测的页面，再点击检测')
if (!localOcrUtil.enabled) {
  logFloaty.pushLog('当前OCR不可用，仅展示YOLO结果')
}

let shieldRecognitionWindow = floaty.rawWindow(
  `<horizontal>
    <vertical padding="1">
   ${shieldRecognitionButtons.map(function (btn) {
    return `<vertical marginTop="5" marginBottom="5"><button id="${btn.id}" text="${btn.text}" textSize="${btn.textSize ? btn.textSize : 12}sp" w="*" h="30" /></vertical>`
  }).join('\n')
  }</vertical>
  </horizontal>`)

ui.run(function () {
  shieldRecognitionWindow.setPosition(shieldRecognitionConfig.device_width * 0.1, shieldRecognitionConfig.device_height * 0.5)
})

shieldRecognitionButtons.forEach(function (btn) {
  ui.run(function () {
    setButtonStyle(btn.id, btn.color, btn.rippleColor)
  })
  if (btn.onClick) {
    shieldRecognitionWindow[btn.id].on('click', function () {
      if (btn.id === 'exit') {
        btn.onClick()
        return
      }
      if (shieldRecognitionState.clickExecuting) {
        shieldRecognitionThreadPool.execute(function () {
          logFloaty.pushLog('点击执行中，请稍等')
        })
        return
      }
      shieldRecognitionState.clickExecuting = true
      shieldRecognitionThreadPool.execute(function () {
        try {
          btn.onClick()
        } catch (e) {
          errorInfo(['点击执行异常：{}', e.message], true)
          logFloaty.pushErrorLog('执行异常：' + e.message)
        } finally {
          shieldRecognitionState.clickExecuting = false
        }
      })
    })
  }
})

shieldRecognitionWindow.exit.setOnTouchListener(new TouchController(shieldRecognitionWindow, function () {
  exit()
}, function () {
  changeButtonStyle('exit', null, '#FF753A', '#FFE13A')
}, function () {
  changeButtonStyle('exit', function (drawable) {
    drawable.setColor(colors.parseColor('#EB393C'))
    drawable.setStroke(0, colors.parseColor('#3FBE7B'))
  })
}).createListener())

setInterval(function () {
  runningQueueDispatcher.renewalRunningTask()
}, 60000)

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
  shieldRecognitionState.btnDrawables[btnId] = shapeDrawable
  let btn = shieldRecognitionWindow[btnId]
  btn.setShadowLayer(10, 5, 5, colors.parseColor('#888888'))
  btn.setBackground(new RippleDrawable(ColorStateList.valueOf(colors.parseColor(rippleColor || '#27985C')), shapeDrawable, null))
}

function changeButtonStyle (btnId, handler, color, storkColor) {
  handler = handler || function (shapeDrawable) {
    color && shapeDrawable.setColor(colors.parseColor(color))
    storkColor && shapeDrawable.setStroke(5, colors.parseColor(storkColor))
  }
  handler(shieldRecognitionState.btnDrawables[btnId])
}

})()
