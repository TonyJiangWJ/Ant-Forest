;(function interfaceElementInspectorToolEntry () {
let interfaceElementConfig = require('../config.js')(runtime, global).config
interfaceElementConfig.buddha_like_mode = false
let interfaceElementRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let elementLogUtils = interfaceElementRequire('LogUtils')
let logInfo = elementLogUtils.logInfo
let errorInfo = elementLogUtils.errorInfo
let debugInfo = elementLogUtils.debugInfo
let floatyInstance = interfaceElementRequire('FloatyUtil')
floatyInstance.enableLog()
let commonFunctions = interfaceElementRequire('CommonFunction')
let runningQueueDispatcher = interfaceElementRequire('RunningQueueDispatcher')
let TouchController = require('../lib/TouchController.js')
let logFloaty = interfaceElementRequire('LogFloaty')
logFloaty.fontSize = 30
interfaceElementConfig.debuging = true
interfaceElementConfig.not_lingering_float_window = true
logInfo('======加入任务队列，并关闭重复运行的脚本=======')
runningQueueDispatcher.addRunningTask()

// 注册自动移除运行中任务
commonFunctions.registerOnEngineRemoved(function () {
  interfaceElementConfig.resetBrightness && interfaceElementConfig.resetBrightness()
  debugInfo('校验并移除已加载的dex')
  // 移除运行中任务
  if (typeof interfaceElementThreadPool !== 'undefined' && interfaceElementThreadPool) {
    interfaceElementThreadPool.shutdownNow()
  }
  runningQueueDispatcher.removeRunningTask(true, false,
    function () {
      interfaceElementConfig.isRunning = false
    }
  )
}, 'inspect-layout-tool')

importClass(android.graphics.drawable.GradientDrawable)
importClass(android.graphics.drawable.RippleDrawable)
importClass(android.content.res.ColorStateList)
importClass(java.util.concurrent.LinkedBlockingQueue)
importClass(java.util.concurrent.ThreadPoolExecutor)
importClass(java.util.concurrent.TimeUnit)
importClass(java.util.concurrent.ThreadFactory)
importClass(java.util.concurrent.Executors)
let interfaceElementThreadPool = new ThreadPoolExecutor(2, 2, 60, TimeUnit.SECONDS, new LinkedBlockingQueue(16),
  new ThreadFactory({
    newThread: function (runnable) {
      let thread = Executors.defaultThreadFactory().newThread(runnable)
      thread.setName('inspect-test-operator-' + thread.getName())
      return thread
    }
  })
)
let interfaceElementState = {
  btnDrawables: {}
}
// 启动UI形式，支持手动执行更多功能
let interfaceElementButtons = [
  {
    id: 'inspectLayout',
    text: '检查元素',
    onClick: function () {
      app.sendBroadcast('inspect_layout_bounds');
    }
  },
  {
    id: 'exit',
    text: '退出脚本',
    onClick: function () {
      exit()
    }
  }
]

let interfaceElementWindow = floaty.rawWindow(
  `<horizontal>
    <vertical padding="1">
   ${interfaceElementButtons.map(function (btn) {
    return `<vertical marginTop="5" marginBottom="5"><button id="${btn.id}" text="${btn.text}" textSize="${btn.textSize ? btn.textSize : 12}sp" w="*" h="30" /></vertical>`
  }).join('\n')
  }</vertical>
  </horizontal>`)
ui.run(function () {
  interfaceElementWindow.setPosition(interfaceElementConfig.device_width * 0.1, interfaceElementConfig.device_height * 0.5)
})
interfaceElementButtons.forEach(function (btn) {
  ui.run(function () {
    setButtonStyle(btn.id, btn.color, btn.rippleColor)
  })
  if (btn.onClick) {
    interfaceElementWindow[btn.id].on('click', function () {
      if (btn.id === 'exit') {
        btn.onClick()
        return
      }
      if (interfaceElementState.clickExecuting) {
        interfaceElementThreadPool.execute(function () {
          logFloaty.pushLog('点击执行中，请稍等')
        })
        return
      }
      interfaceElementState.clickExecuting = true
      interfaceElementThreadPool.execute(function () {
        try {
          btn.onClick()
        } catch (e) {
          errorInfo(['点击执行异常：{}', e.message], true)
        } finally {
          interfaceElementState.clickExecuting = false
        }
      })
    })
  }
})
interfaceElementWindow.exit.setOnTouchListener(new TouchController(interfaceElementWindow, function () {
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
  interfaceElementState.btnDrawables[btnId] = shapeDrawable
  let btn = interfaceElementWindow[btnId]
  btn.setShadowLayer(10, 5, 5, colors.parseColor('#888888'))
  btn.setBackground(new RippleDrawable(ColorStateList.valueOf(colors.parseColor(rippleColor || '#27985C')), shapeDrawable, null))
}

function changeButtonStyle (btnId, handler, color, storkColor) {
  handler = handler || function (shapeDrawable) {
    color && shapeDrawable.setColor(colors.parseColor(color))
    storkColor && shapeDrawable.setStroke(5, colors.parseColor(storkColor))
  }
  handler(interfaceElementState.btnDrawables[btnId])
}

})()
