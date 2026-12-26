const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const project = path.resolve(__dirname, '../..')
const nativeSource = fs.readFileSync(path.join(project, '可视化配置.js'), 'utf8')
const appSource = fs.readFileSync(path.join(project, 'vue_configs/js/app.js'), 'utf8')
const bridgeSource = fs.readFileSync(path.join(project, 'lib/webview_bridge.js'), 'utf8')
const flush = async () => { for (let i = 0; i < 16; i++) await Promise.resolve() }

// 只编译入口中的协议与事件片段，不加载 AutoJS、存储、服务或真实数据。
function fixture (initial = '/config/ai-service') {
  let now = 1000
  let timerId = 0
  const timers = new Map()
  const outbound = []
  const claims = []
  const receipts = []
  const calls = { toast: [], finish: 0, sensorCleanup: 0, webBack: 0, navigation: 0, confirms: 0 }
  const clock = { now: () => now }
  function MockDate () { this.getTime = () => now }
  MockDate.now = clock.now
  const setTimer = (fn, delay) => { timers.set(++timerId, { fn, at: now + delay }); return timerId }
  let onBack
  const native = {
    Date: MockDate, setTimeout: setTimer, clearTimeout: id => timers.delete(id),
    postMessageToWebView: message => (message.functionName ? outbound : receipts).push(message),
    ui: { run: fn => fn(), emitter: { on: (name, fn) => { assert.equal(name, 'back_pressed'); onBack = fn } },
      webview: { canGoBack: () => true, goBack: () => { calls.webBack++ } } },
    sensors: { unregisterAll: () => { calls.sensorCleanup++ } },
    activity: { finish: () => { calls.finish++ } }, toastLog: text => calls.toast.push(text)
  }
  vm.createContext(native)
  vm.runInContext(nativeSource.slice(nativeSource.indexOf('let androidBackSerial'), nativeSource.indexOf('/**/', nativeSource.indexOf('let androidBackSerial'))), native)
  vm.runInContext(nativeSource.slice(nativeSource.indexOf('let timeout = null'), nativeSource.indexOf('let gravitySensor')), native)
  let options
  const h5 = { window: {}, console: { log: () => {} }, Date: MockDate, Promise,
    router: {}, store: {}, vant: {}, Vue: function (value) { options = value },
    setTimeout: setTimer, clearTimeout: id => timers.delete(id),
    nativeWebviewBridge: { postMessage: params => claims.push(JSON.parse(params)) } }
  h5.Vue.use = () => {}
  h5.Vue.component = () => {}
  vm.createContext(h5)
  vm.runInContext(fs.readFileSync(path.join(project, 'vue_configs/js/components/common.js'), 'utf8'), h5)
  vm.runInContext(fs.readFileSync(path.join(project, 'vue_configs/js/components/configuration/AgentWorkflowConfig.js'), 'utf8'), h5)
  vm.runInContext(bridgeSource, h5)
  h5.$app = h5.window.$app
  vm.runInContext(appSource, h5)
  const root = { $route: { path: initial }, $refs: {}, $router: { replace: () => { calls.navigation++; root.$route = { path: '/' }; return Promise.resolve() }, back: () => { calls.navigation++ } } }
  Object.assign(root, options.data.call(root), options.methods)
  root.registerAndroidBackHandler()
  function workflowPage () {
    const component = vm.runInContext('AgentWorkflowConfig', h5)
    const mixin = vm.runInContext('mixin_explicit_leave', h5)
    const page = Object.assign({ $root: root, $set: (target, key, value) => { target[key] = value } }, mixin.data(), mixin.methods, component.data(), component.methods)
    Object.keys(component.computed).forEach(key => Object.defineProperty(page, key, { get: component.computed[key].bind(page) }))
    page.toastMessage = message => calls.toast.push(message)
    mixin.mounted.call(page)
    return page
  }
  function press () { const event = {}; onBack(event); assert.equal(event.consumed, true); return outbound[outbound.length - 1] }
  function deliver (message = outbound.shift()) { return h5.$app.receiveMessage(message) }
  function claim (message = claims.shift()) { native.claimAndroidBack(message.data, message.callbackId) }
  function receipt (message = receipts.shift()) { h5.$app.receiveMessage(message) }
  function tick (ms) {
    now += ms
    for (const [id, timer] of Array.from(timers)) {
      if (timer.at <= now) { timers.delete(id); timer.fn() }
    }
  }
  return { root, calls, workflowPage, press, deliver, claim, receipt, tick, claims, receipts, outbound, setNow: value => { now = value } }
}

async function main () {
  // true：确认离开不等待用户操作；回执重放不能重复导航。
  let f = fixture()
  let resolveLeave
  f.root.explicitConfigPage = { confirmLeave: () => { f.calls.confirms++; return new Promise(resolve => { resolveLeave = resolve }) } }
  f.press(); assert.equal(f.deliver(), true)
  assert.equal(f.calls.confirms, 0, 'claim 回执前不能弹确认')
  f.claim(); const accepted = f.receipts[0]; f.receipt(); await flush()
  assert.equal(f.calls.confirms, 1)
  f.tick(400)
  assert.equal(f.calls.toast.length, 0)
  resolveLeave(true); await flush()
  assert.equal(f.calls.navigation, 1)
  f.receipt(accepted); await flush()
  assert.equal(f.calls.navigation, 1)

  // false：首页即使 WebView 有 AI 历史也只走双击退出。
  f = fixture('/')
  f.press(); assert.equal(f.deliver(), false); f.claim(); f.receipt()
  assert.equal(f.calls.toast.length, 1)
  f.press(); f.deliver(); f.claim(); f.receipt(); f.tick(300)
  assert.equal(f.calls.finish, 1)
  assert.equal(f.calls.sensorCleanup, 1)
  assert.equal(f.calls.webBack, 0)
  assert.equal(f.calls.navigation, 0)

  // 正常弹层关闭也必须在回执之后，不能在查询阶段关闭。
  for (const field of ['showConfigSearch', 'showMenuDialog']) {
    f = fixture(); f.root[field] = true; f.press(); f.deliver()
    assert.equal(f.root[field], true)
    f.claim(); f.receipt(); assert.equal(f.root[field], false)
    f.tick(300); assert.equal(f.calls.toast.length, 0)
  }

  // Hybrid 未应用弹层输入：接受回执前无提示/副作用，接受后保留输入且不离页。
  for (const editor of ['stage', 'advanced']) {
    f = fixture('/advance/agent/workflow')
    const page = f.workflowPage()
    if (editor === 'stage') { page.editStage(0); page.stageEditorDraft.name = 'isolated stage' }
    else { page.openAdvancedEditor('profile', 'Profile'); page.advancedEditorText = '{invalid input' }
    assert.equal(page.isDirty, false)
    const snapshot = JSON.stringify([page.stageEditorDraft, page.advancedEditorText])
    const visible = editor === 'stage' ? 'showStageEditor' : 'showAdvancedEditor'
    f.press(); f.deliver(); assert.equal(f.calls.toast.length, 0)
    f.claim(); const receipt = f.receipts[0]; f.receipt(); await flush()
    assert.equal(page[visible], true)
    assert.equal(JSON.stringify([page.stageEditorDraft, page.advancedEditorText]), snapshot)
    assert.equal(page.leaveDialog, false)
    assert.equal(f.calls.toast.length, 1)
    f.receipt(receipt); f.tick(300)
    assert.equal(f.calls.toast.length, 1, '重复接受回执不重复提示')
    assert.equal(f.calls.navigation + f.calls.webBack, 0)
  }

  // 已接受但回执丢失：不执行 H5，也不原生降级；新按键使用新请求。
  f = fixture(); const lostRequest = f.press(); f.deliver(); f.claim()
  f.receipts.shift(); f.tick(1000); await flush()
  assert.equal(f.calls.navigation + f.calls.toast.length, 0)
  const freshRequest = f.press()
  assert.notEqual(freshRequest.data.requestId, lostRequest.data.requestId)
  f.deliver(); assert.equal(f.claims[0].data.requestId, freshRequest.data.requestId)
  f.claim(); f.receipt(); await flush(); f.tick(300)
  assert.equal(f.calls.navigation, 1)
  assert.equal(f.calls.toast.length, 0)

  // 同一个原生请求即使重复 claim，也只能退出一次。
  f = fixture('/'); f.press(); f.deliver()
  const repeatedClaim = f.claims[0]
  f.claim(); f.claim(repeatedClaim); f.receipt(); f.receipt(); f.tick(300)
  assert.equal(f.calls.toast.length, 1)
  assert.equal(f.calls.finish, 0)

  // 超时后才执行 H5：请求失效，不弹窗、不关闭菜单、不导航。
  for (const overlay of ['page', 'search', 'menu', 'ordinary']) {
    f = fixture()
    if (overlay === 'page') f.root.explicitConfigPage = { confirmLeave: () => { f.calls.confirms++; return Promise.resolve(true) } }
    if (overlay === 'search') f.root.showConfigSearch = true
    if (overlay === 'menu') f.root.showMenuDialog = true
    f.press(); f.tick(300); assert.equal(f.deliver(), false); await flush()
    assert.equal(f.claims.length, 0)
    assert.equal(f.calls.confirms + f.calls.navigation, 0)
    if (overlay === 'search') assert.equal(f.root.showConfigSearch, true)
    if (overlay === 'menu') assert.equal(f.root.showMenuDialog, true)
    assert.equal(f.calls.toast.length, 1)
  }

  // H5 早执行但 claim 晚到：原生拒绝，拒绝回执不能产生任何副作用。
  f = fixture(); f.press(); f.deliver(); f.tick(300); f.claim(); f.receipt(); await flush()
  assert.equal(f.calls.navigation, 0)
  assert.equal(f.calls.toast.length, 1)

  // 原生已经接受，但 evaluateJavascript/claim 回执迟到：不得双导航。
  f = fixture(); f.press(); f.deliver(); f.claim(); f.tick(1000)
  assert.equal(f.calls.toast.length, 0)
  f.receipt(); await flush()
  assert.equal(f.calls.navigation, 1)
  assert.equal(f.calls.webBack, 0)

  // 重复请求、伪造 deadline、旧回执及路由漂移。
  f = fixture(); const request = f.press(); f.deliver(request); assert.equal(f.deliver(request), false)
  const original = f.claims.shift()
  f.claim({ data: Object.assign({}, original.data, { deadline: original.data.deadline + 1 }), callbackId: original.callbackId })
  f.receipt(); f.tick(300); assert.equal(f.calls.navigation, 0); assert.equal(f.calls.toast.length, 1)
  f = fixture(); f.press(); f.deliver(); f.claim(); f.root.$route = { path: '/other' }; f.receipt()
  assert.equal(f.calls.navigation, 0)

  // 完全无响应仍能退出；并发按键各有请求，不能被一个全局锁吞掉。
  f = fixture(); f.press(); f.press(); f.tick(300)
  assert.equal(f.calls.finish, 1)
  assert.equal(f.calls.webBack, 0)
  console.log('Android back request/deadline/claim/receipt/once-only isolated tests passed')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
