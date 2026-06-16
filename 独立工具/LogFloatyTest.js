let { config } = require('../config.js')(runtime, global)
config.buddha_like_mode = false
let singletonRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let { logInfo, errorInfo, debugInfo } = singletonRequire('LogUtils')
let floatyInstance = singletonRequire('FloatyUtil')
floatyInstance.enableLog()
let commonFunctions = singletonRequire('CommonFunction')
let runningQueueDispatcher = singletonRequire('RunningQueueDispatcher')
let TouchController = require('../lib/TouchController.js')
let logFloaty = singletonRequire('LogFloaty')
let warningFloaty = singletonRequire('WarningFloaty')
logFloaty.fontSize = 30
config.debuging = true
config.not_lingering_float_window = true

logInfo('======加入任务队列，并关闭重复运行的脚本=======')
runningQueueDispatcher.addRunningTask()

commonFunctions.registerOnEngineRemoved(function () {
  config.resetBrightness && config.resetBrightness()
  debugInfo('LogFloatyTest 移除运行中任务')
  runningQueueDispatcher.removeRunningTask(true, false, function () {
    config.isRunning = false
  })
}, 'log-floaty-test')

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
      thread.setName('log-floaty-test-' + thread.getName())
      return thread
    }
  })
)
let data = {
  btnDrawables: {},
  clickExecuting: false,
  testRound: 1
}
let btns = [
  {
    id: 'legacy',
    text: '旧日志',
    onClick: function () {
      logFloaty.pushLog('旧 API 短文本')
      logFloaty.pushLog('旧 API 长文本：这是一条用于验证普通日志兼容和长文本裁剪的内容，应该不会单条占满整个悬浮窗，也不会影响后续结构化状态展示。')
      logFloaty.pushWarningLog('旧 API 警告日志')
      logFloaty.pushErrorLog('旧 API 错误日志')
    }
  },
  {
    id: 'legacyObject',
    text: '对象兼容',
    onClick: function () {
      logFloaty.pushLog({ text: '对象参数兼容测试：不应显示 JSON', color: '#00BCD4' })
      sleep(800)
      logFloaty.replaceLastLog({ title: '对象替换兼容测试', detail: '颜色应变为红色', color: '#F44336' })
    }
  },
  {
    id: 'replaceColor',
    text: '替换颜色',
    onClick: function () {
      logFloaty.pushLog('准备替换为红色', '#00BCD4')
      sleep(800)
      logFloaty.replaceLastLog('已替换为红色，颜色应同步变化', '#F44336')
    }
  },
  {
    id: 'thinking',
    text: '思考动画',
    onClick: function () {
      updateStatus({ status: 'thinking', title: '第 ' + data.testRound + ' 轮思考中', detail: '等待 LLM 响应', animation: 'dots', color: '#FFC107' })
      replaceEvent('agent:round:' + data.testRound + ':thought', '思考摘要', '正在生成下一步动作，重复点击应替换本行', '#FFC107')
    }
  },
  {
    id: 'executing',
    text: '执行动画',
    onClick: function () {
      updateStatus({ status: 'executing', title: '第 ' + data.testRound + ' 轮执行中', detail: 'tap 领取奖励', animation: 'bar', color: '#4CAF50' })
      logFloaty.pushStructuredLog({ category: 'agent', level: 'info', title: '执行工具', detail: 'tap {x:100,y:200}', status: 'executing', color: '#4CAF50' })
    }
  },
  {
    id: 'waiting',
    text: '等待动画',
    onClick: function () {
      updateStatus({ status: 'waiting', title: '等待页面加载', detail: '最多等待 5 秒', animation: 'breathe', color: '#9E9E9E' })
      replaceEvent('agent:round:' + data.testRound + ':observation', '观察页面', '等待任务列表刷新', '#9E9E9E')
    }
  },
  {
    id: 'recovering',
    text: '恢复动画',
    onClick: function () {
      updateStatus({ status: 'recovering', title: '尝试恢复流程', detail: '返回任务列表并重新观察', animation: 'spin', color: '#FF9800' })
      logFloaty.pushStructuredLog({ category: 'agent', level: 'warn', title: '恢复策略', detail: 'back_to_task_list', status: 'recovering', color: '#FF9800' })
    }
  },
  {
    id: 'isolation',
    text: '隔离验证',
    onClick: function () {
      warningFloaty.addRectangle('非日志标注', [100, 260, 220, 90], '#00BCD4', 'test')
      updateStatus({ status: 'thinking', title: '日志动画隔离验证', detail: '蓝色矩形不应被日志刷新清理', animation: 'dots', color: '#FFC107' })
      logFloaty.pushStructuredLog({ category: 'agent', level: 'info', title: '隔离验证', detail: 'drawType=test 应保持显示', color: '#00BCD4' })
    }
  },
  {
    id: 'finish',
    text: '完成/失败',
    onClick: function () {
      logFloaty.finishStatus({ category: 'agent', status: 'success', title: 'Agent 任务完成', detail: '本轮手动测试完成', color: '#3FBE7B' })
      logFloaty.pushStructuredLog({ category: 'agent', level: 'success', title: '结果', detail: 'success=true', status: 'success', color: '#3FBE7B' })
      data.testRound++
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

let window = floaty.rawWindow(
  `<horizontal>
    <vertical padding="1">
   ${btns.map(function (btn) {
    return `<vertical marginTop="5" marginBottom="5"><button id="${btn.id}" text="${btn.text}" textSize="${btn.textSize ? btn.textSize : 12}sp" w="*" h="30" /></vertical>`
  }).join('\n')}
  </vertical>
  </horizontal>`)

ui.run(function () {
  window.setPosition(config.device_width * 0.1, config.device_height * 0.45)
})
btns.forEach(function (btn) {
  ui.run(function () {
    setButtonStyle(btn.id, btn.color, btn.rippleColor)
  })
  if (btn.onClick) {
    window[btn.id].on('click', function () {
      if (data.clickExecuting) {
        threadPool.execute(function () {
          logFloaty.pushLog('点击执行中，请稍等')
        })
        return
      }
      data.clickExecuting = true
      threadPool.execute(function () {
        try {
          btn.onClick()
        } catch (e) {
          errorInfo(['点击执行异常：{}', e.message], true)
          commonFunctions.printExceptionStack(e)
        } finally {
          data.clickExecuting = false
        }
      })
    })
  }
})
window.exit.setOnTouchListener(new TouchController(window, function () {
  exit()
}, function () {
  changeButtonStyle('exit', null, '#FF753A', '#FFE13A')
}, function () {
  changeButtonStyle('exit', function (drawable) {
    drawable.setColor(colors.parseColor('#EB393C'))
    drawable.setStroke(0, colors.parseColor('#3FBE7B'))
  })
}).createListener())

logFloaty.pushLog('LogFloaty 测试已启动：请依次点击旧日志、替换颜色、各状态动画按钮')
setInterval(function () {
  runningQueueDispatcher.renewalRunningTask()
}, 60000)

function updateStatus (options) {
  options.category = 'agent'
  options.replaceKey = 'agent:status'
  logFloaty.updateStatus(options)
}

function replaceEvent (replaceKey, title, detail, color) {
  logFloaty.replaceLogByKey(replaceKey, {
    category: 'agent',
    replaceKey: replaceKey,
    title: title,
    detail: detail,
    color: color,
    level: 'info',
    compact: true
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
