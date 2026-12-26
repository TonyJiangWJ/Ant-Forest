/*
 * @Author: TonyJiangWJ
 * @Date: 2020-11-29 11:28:15
 * @Last Modified by: TonyJiangWJ
 * @Last Modified time: 2025-04-11 17:24:06
 * @Description: 
 */
"ui";
const prepareWebView = require('./lib/PrepareWebView.js')
importClass(android.view.View)
importClass(android.view.WindowManager)

// ---修改状态栏颜色 start--
// clear FLAG_TRANSLUCENT_STATUS flag:
activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS)
// add FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS flag to the window
activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
activity.getWindow().setStatusBarColor(android.R.color.white)
activity.getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR)
// ---修改状态栏颜色 end--

let { config } = require('./config.js')(runtime, global)
let singletonRequire = require('./lib/SingletonRequirer.js')(runtime, global)
let FileUtils = singletonRequire('FileUtils')

config.hasRootPermission = files.exists("/sbin/su") || files.exists("/system/xbin/su") || files.exists("/system/bin/su")
if (config.device_width < 10 || config.device_height < 10) {
  toastLog('设备分辨率信息不正确，可能无法正常运行脚本, 请先运行一遍main.js以便自动获取分辨率')
  exit()
}
console.log('当前设备分辨率：' + config.device_width + ',' + config.device_height)
ui.layout(
  <vertical>
    <webview id="loadingWebview" margin="0 0" h="*" w="*" />
    <webview id="webview" margin="0 0" h="*" w="*" />
  </vertical>
)
let mainScriptPath = FileUtils.getRealMainScriptPath(true)
let indexFilePath = "file://" + mainScriptPath + "/vue_configs/index.html"
if (config.parseExecArgv().aiServiceConfig === true) {
  indexFilePath += '#/config/ai-service'
}
let loadingFilePath = "file://" + mainScriptPath + "/vue_configs/loading.html"
let errorFilePath = "file://" + mainScriptPath + "/vue_configs/error.html"

let postMessageToWebView = () => { console.error('function not ready') }

ui.webview.setVisibility(View.GONE)
let clearLocalStorage = false
if (config.clear_webview_cache) {
  ui.webview.clearCache(true)
  clearLocalStorage = true
  config.overwrite('clear_webview_cache', false)
}
prepareWebView(ui.loadingWebview, {
  enable_log: config.webview_loging,
  mainScriptPath: mainScriptPath,
  indexFilePath: loadingFilePath,
  // 延迟注册
  bridgeHandler: () => { },
  onPageFinished: () => {
    const getLocalVersion = function () {
      let mainPath = FileUtils.getCurrentWorkPath()
      let versionFile = files.join(mainPath, 'version.json')
      let projectFile = files.join(mainPath, 'project.json')
      let versionName = ''
      if (files.exists(versionFile)) {
        versionName = JSON.parse(files.read(versionFile)).version
      } else if (files.exists(projectFile)) {
        versionName = JSON.parse(files.read(projectFile)).versionName
      }
      return versionName
    }
    ui.loadingWebview.loadUrl('javascript:setVersion("' + getLocalVersion() + '")')
    ui.loadingWebview.loadUrl('javascript:setGithubUrl("' + config.github_url + '")')
  }
})

/**/
let params = ui.loadingWebview.getLayoutParams();
params.height = config.device_height;
params.width = config.device_width;
ui.loadingWebview.setLayoutParams(params);
let bridgeHandlerBuilder = require('./lib/BridgeHandler.js')
let loadSuccess = false
let androidBackSerial = 0
let androidBackRequests = {}

function claimAndroidBack (data, callbackId) {
  // 与超时降级在 UI 线程争用同一个一次性请求，先获所有权者唯一执行。
  ui.run(function () {
    let request = data && androidBackRequests[data.requestId]
    let accepted = !!request && data.deadline === request.deadline && new Date().getTime() < request.deadline
    if (accepted) {
      delete androidBackRequests[data.requestId]
      clearTimeout(request.timer)
    }
    postMessageToWebView({ callbackId: callbackId, data: {
      requestId: data && data.requestId, accepted: accepted
    } })
    if (accepted && data.handled !== true) handleOriginalBackPressed()
  })
}
/**/
postMessageToWebView = prepareWebView(ui.webview, {
  // 内部跳转的地址
  innerJumpUrls: [config.forum_url].concat(config.innerJumpUrls || []),
  enable_log: config.webview_loging,
  mainScriptPath: mainScriptPath,
  indexFilePath: indexFilePath,
  // 延迟注册
  bridgeHandler: () => {
    let handlers = bridgeHandlerBuilder(postMessageToWebView)
    handlers.claimAndroidBack = claimAndroidBack
    return handlers
  },
  onPageFinished: () => {
    log('页面加载完毕')
    registerSensors()
    setTimeout(function () {
      ui.loadingWebview.setVisibility(View.GONE)
      ui.webview.setVisibility(View.VISIBLE)
      activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS)
      log('切换webview')
      ui.webview.loadUrl('javascript:window.vConsole && window.vConsole.destroy()')
      clearLocalStorage && ui.webview.loadUrl('javascript:localStorage.clear()')
      loadSuccess = true
      setTimeout(function () {
        console.log('loadingWebview height:', ui.loadingWebview.getHeight())
        console.log('webview height:', ui.webview.getHeight())
        postMessageToWebView({ functionName: 'resizeWindow', data: { height: ui.loadingWebview.getHeight(), width: ui.webview.getWidth()} })
      }, 100)
      ui.loadingWebview.clearView()
    }, 1000)
  }
})

setTimeout(function () {
  if (loadSuccess) {
    return
  }
  toastLog('加载资源异常 请重试')
  ui.loadingWebview.loadUrl(errorFilePath)
}, 10000)


// ---------------------

let timeout = null
function handleOriginalBackPressed () {
  // 配置路由由 H5 消费；WebView 的 hash 历史可能在首页重新打开 AI 页面。
  // H5 无响应时仍保留双击退出，但不猜测其路由或未保存草稿。
  // toastLog('触发了返回')
  if (timeout == null || timeout < new Date().getTime()) {
    toastLog('再按一次退出')
    // 一秒内再按一次
    timeout = new Date().getTime() + 1000
  } else {
    sensors.unregisterAll()
    toastLog('再见~')
    activity.finish()
  }
}

ui.emitter.on('back_pressed', (e) => {
  e.consumed = true
  let requestId = ++androidBackSerial
  let request = { deadline: new Date().getTime() + 300 }
  androidBackRequests[requestId] = request
  request.timer = setTimeout(() => {
    ui.run(function () {
      if (androidBackRequests[requestId] !== request) return
      delete androidBackRequests[requestId]
      handleOriginalBackPressed()
    })
  }, 300)
  // evaluateJavascript 的返回回调不代表执行所有权；仅 claim 回执允许 H5 产生副作用。
  postMessageToWebView({ functionName: 'onAndroidBack', data: {
    requestId: requestId, deadline: request.deadline
  } })
})

let gravitySensor = null
let distanceSensor = null
function registerSensors () {
  gravitySensor = sensors.register('gravity', sensors.delay.ui)
  if (gravitySensor) {
    gravitySensor.on('change', (event, x, y, z) => {
      postMessageToWebView({ functionName: 'gravitySensorChange', data: { x: x, y: y, z: z } })
    })
  }
  distanceSensor = sensors.register('proximity', sensors.delay.ui)
  if (distanceSensor) {
    distanceSensor.on('change', (event, d) => {
      postMessageToWebView({ functionName: 'distanceSensorChange', data: { distance: d } })
    })
  }
}
