#!/usr/bin/env node
// 仅在 Node 中编译源码、执行提取函数和受限 mock；不加载 AutoJS 入口或真实网络。
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const Module = require('module')

const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const quiet = { log () {}, error () {} }
const tests = []
function test (name, run) { tests.push({ name, run }) }
function between (source, start, end) {
  const from = source.indexOf(start)
  assert.ok(from >= 0, '缺少源码起始边界：' + start)
  assert.strictEqual(source.indexOf(start, from + start.length), -1, '源码起始边界必须唯一')
  const to = source.indexOf(end, from + start.length)
  assert.ok(to > from, '缺少源码结束边界：' + end)
  return source.slice(from, to).trim()
}
function evaluate (source, sandbox = {}) {
  return vm.runInNewContext(source, sandbox, { timeout: 1000 })
}
function sourceFunction (file, start, end, sandbox) {
  return evaluate('(' + between(read(file), start, end) + ')', sandbox)
}

const files = [
  'lib/prototype/Automator.js', 'modules/__$crypto__.js', 'unit/waterFriend.js',
  'core/StrollScanner.js', 'lib/prototype/CallStateListener.js',
  'unit/支持作者.js', 'unit/支持作者自动版.js',
  'vue_configs/js/components/common.js', 'vue_configs/js/components/configuration/About.js',
  'test/visual_test/js/components/visual_test.js'
]
files.forEach(file => test('parse: ' + file, () => {
  new vm.Script(Module.wrap(read(file).replace(/^#![^\n]*/, '')), { filename: file })
}))

test('S1 gesturePath 保留端点、默认时长和触摸顺序', () => {
  const calls = []
  const source = between(read(files[0]), 'function Automation_root () {', 'function Automation () {')
  const Constructor = evaluate('(' + source + ')', {
    CommonAutomation () {},
    generateRandomCubicBezierPath (...args) {
      calls.push(['path', ...args])
      return [[1, 2], [3, 4], [5, 6]]
    },
    RootAutomator: function () {
      this.touchDown = (...args) => calls.push(['down', ...args])
      this.touchMove = (...args) => calls.push(['move', ...args])
      this.touchUp = () => calls.push(['up'])
      this.exit = () => calls.push(['exit'])
    },
    sleep: time => calls.push(['sleep', time])
  })
  const instance = new Constructor()
  instance.check_root = () => calls.push(['root'])
  const start = { x: 10, y: 20 }, end = { x: 30, y: 40 }
  assert.strictEqual(instance.gesturePath(start, end), true)
  assert.deepStrictEqual(calls, [
    ['root'], ['path', 10, 20, 30, 40, 10], ['down', 1, 2], ['sleep', 1000 / 3],
    ['move', 3, 4], ['sleep', 1000 / 3], ['move', 5, 6], ['sleep', 1000 / 3], ['up'], ['exit']
  ])
  assert.deepStrictEqual(start, { x: 10, y: 20 })
})

test('S2 KeyPair 拷贝选项并区分公私钥', () => {
  const KeyPair = sourceFunction(files[1], 'function KeyPair (publicKey, privateKey, options) {', 'return $cypto;', {
    Key: function (value, options) { this.value = value; this.options = Object.assign({}, options) }
  })
  const options = Object.freeze({ encoding: 'base64' })
  const pair = new KeyPair('public-data', 'private-data', options)
  assert.strictEqual(pair.publicKey.options.keyPair, 'public')
  assert.strictEqual(pair.privateKey.options.keyPair, 'private')
  assert.strictEqual(pair.publicKey.options.encoding, 'base64')
  assert.strictEqual(pair.privateKey.value, 'private-data')
  assert.deepStrictEqual(options, { encoding: 'base64' })
  assert.strictEqual(new KeyPair('a', 'b').publicKey.options.keyPair, 'public')
})

test('S3 openFriendHomeByUserId 正常路径及有限重试上限', () => {
  let opened = 0, waitingCalls = 0, succeedAtAttempt = 1
  const sandbox = {
    config: { main_userid: 'mock-id', package_name: 'mock-package', friend_load_more_content: '展开好友动态' },
    floatyInstance: { setFloatyText () {} },
    logUtils: { debugInfo () {}, warnInfo () {}, errorInfo () {} },
    automator: { clickCenter () {} },
    home () {}, sleep () {},
    app: { startActivity: () => opened++ },
    widgetUtils: {
      widgetGetOne: () => null,
      widgetCheck: () => false,
      widgetWaiting: () => {
        waitingCalls++
        return opened === succeedAtAttempt
      }
    }
  }
  const source = between(read(files[2]), 'function waitForFriendHomeReady (maxChecks) {', 'function doWaterFriend () {')
  evaluate(source, sandbox)
  const open = sandbox.openFriendHomeByUserId
  // 首次即成功
  assert.strictEqual(open(), true)
  assert.strictEqual(opened, 1)
  // 全部失败时严格在 count+1 次内停止，不再出现 0||3 无限递归
  opened = 0
  succeedAtAttempt = 999
  assert.strictEqual(open(2), false)
  assert.strictEqual(opened, 3)
  assert.strictEqual(open(0), false)
  assert.strictEqual(opened, 4)
  // 重试第 2 次成功时正确返回 true
  opened = 0
  succeedAtAttempt = 2
  assert.strictEqual(open(2), true)
  assert.strictEqual(opened, 2)
})

test('S4 ProjectWidgetUtils 浇水档位 TextView 竞态兜底、YOLO 异常区域过滤与弹窗自愈', () => {
  const widgetSrc = read('lib/ProjectWidgetUtils.js')
  const helperSrc = between(widgetSrc, '  this.isValidWateringBtnCandidate = function (bounds) {', '  this.reachBottom = function (grayImg) {')
  let clickCalls = []
  let clickCenterCalls = []
  let menuOpen = false
  let targetsQueue = []
  let yoloQueue = []
  const ctx = {
    _config: { device_width: 1440, device_height: 3200, targetWateringAmount: 66, image_config: {} },
    config: { device_width: 1440, device_height: 3200 },
    _commonFunctions: { checkCaptureScreenPermission: () => ({ width: 1440, height: 3200 }) },
    YoloDetection: { enabled: true, forward: () => yoloQueue.shift() || [] },
    localOcrUtil: { enabled: false },
    OpenCvUtil: {},
    warningFloaty: { addRectangle () {}, clearAll () {} },
    automator: {
      click: (x, y) => clickCalls.push({ x, y }),
      clickCenter: node => clickCenterCalls.push(node)
    },
    sleep () {},
    debugInfo () {},
    infoLog () {},
    warnInfo () {},
    errorInfo () {},
    console: quiet
  }
  const obj = {
    widgetGetOne: regex => {
      if (regex === '请选择为TA浇水的克数') {
        return menuOpen ? { bounds: () => ({ left: 100, top: 1800, right: 1000, bottom: 1900, width: () => 900, height: () => 100 }) } : null
      }
      if (String(regex).indexOf('送给') >= 0) {
        return { bounds: () => ({ left: 94, top: 2912, right: 1347, bottom: 3087, width: () => 1253, height: () => 175 }) }
      }
      return null
    },
    widgetGetAll: () => targetsQueue.shift() || null,
    widgetCheck: () => true
  }
  evaluate('(function () {\n' + helperSrc + '\n}).call(__target)', Object.assign({ __target: obj }, ctx))

  // 1. YOLO 异常顶部误检点 (361, 658) 应被过滤，保留正常右下角候选点 (1308, 2450)
  assert.strictEqual(obj.isValidWateringBtnCandidate({ centerX: 361, centerY: 658 }), false)
  assert.strictEqual(obj.isValidWateringBtnCandidate({ centerX: 1308, centerY: 2450 }), true)

  // 2. 浇水克数选项命中 clickable=false TextView 时，能向上匹配可点击 Button 父节点
  const parentButton = {
    isClickable: () => true,
    getClassName: () => 'android.widget.Button',
    bounds: () => ({ left: 1000, top: 2500, right: 1350, bottom: 2700, width: () => 350, height: () => 200 })
  }
  const textChild = {
    isClickable: () => false,
    getClassName: () => 'android.widget.TextView',
    depth: () => 19,
    parent: () => parentButton,
    bounds: () => ({ left: 1100, top: 2550, right: 1250, bottom: 2650, width: () => 150, height: () => 100 })
  }
  assert.strictEqual(obj.selectWateringAmountTarget([textChild], { top: 1800 }), parentButton)

  // 3. 若 TextView 无 Button 父节点但处于弹窗区域内，仍允许作为坐标兜底目标
  const orphanText = {
    isClickable: () => false,
    getClassName: () => 'android.widget.TextView',
    depth: () => 19,
    parent: () => null,
    bounds: () => ({ left: 1100, top: 2550, right: 1250, bottom: 2650, width: () => 150, height: () => 100 })
  }
  assert.strictEqual(obj.selectWateringAmountTarget([orphanText], { top: 1800 }), orphanText)

  // 4. 浇水弹窗残留时直接复用弹窗完成浇水，无需再次寻找被遮挡的浇水图标
  menuOpen = true
  targetsQueue = [[parentButton]]
  clickCalls = []
  clickCenterCalls = []
  assert.strictEqual(obj.wateringFriends(false), true)
  assert.strictEqual(clickCenterCalls[0], parentButton)
  assert.strictEqual(clickCalls.length, 1)
})

test('R1 首页误判只写入 _config，非首页保持原分支', () => {
  let home = true, target = { content: '能量雨' }
  const config = { home_ui_content: 'mock-home', collect_rain_when_stroll: false }
  const source = between(read(files[3]), 'StrollScanner.prototype.checkAndCollectRain = function () {', 'StrollScanner.prototype.saveButtonRegionIfNeeded')
  const sandbox = {
    StrollScanner: function () {}, _config: config, auto: {}, warnInfo () {}, debugInfo () {},
    _widgetUtils: { widgetGetOne: () => target, widgetCheck: () => home }
  }
  evaluate(source, sandbox)
  const scanner = new sandbox.StrollScanner()
  assert.strictEqual(scanner.checkAndCollectRain(), false)
  assert.strictEqual(config._regenerate_stroll_button, true)
  delete config._regenerate_stroll_button
  home = false
  assert.strictEqual(scanner.checkAndCollectRain(), true)
  assert.strictEqual(config._regenerate_stroll_button, undefined)
  target = null
  assert.strictEqual(scanner.checkAndCollectRain(), false)
})

function callListener (state, enabled = true) {
  const warnings = [], effects = []
  const Constructor = sourceFunction(files[4], 'function CallStateListener () {', 'module.exports =', {
    context: { getSystemService: () => ({ getCallState: () => {
      if (state instanceof Error) throw state
      return state
    } }) },
    Context: { TELEPHONY_SERVICE: 'mock-phone' }, BroadcastReceiver: {},
    config: { enable_call_state_control: enabled },
    logUtils: { debugInfo () {}, infoLog () {}, warnInfo: (...args) => warnings.push(args) },
    commonFunctions: {
      createInterfaceOrJavaAdapter: () => ({}), registerOnEngineRemoved () {},
      setUpAutoStart: minutes => effects.push(['restart', minutes])
    },
    exit: () => effects.push(['exit'])
  })
  return { instance: new Constructor(), warnings, effects }
}
test('R2 权限异常通过 scoped logger 警告并返回空闲状态', () => {
  const { instance, warnings } = callListener(new Error('permission denied'))
  assert.strictEqual(instance.getCurrentCallState(), 0)
  assert.strictEqual(warnings.length, 1)
  assert.ok(warnings[0][0].includes('权限'))
  assert.strictEqual(warnings[0][1], true)
})
;[1, 2, 0].forEach(state => test('R2 通话状态 ' + state + ' 的退出/重试行为', () => {
  const { instance, warnings, effects } = callListener(state)
  instance.exitIfNotIdle()
  assert.deepStrictEqual(effects, state ? [['restart', 5], ['exit']] : [])
  assert.strictEqual(warnings.length, state ? 1 : 0)
  if (state) assert.strictEqual(warnings[0][0][1], state === 1 ? '响铃' : '通话')
}))
test('R2 禁用监听时不退出或重试', () => {
  const { instance, effects } = callListener(2, false)
  instance.exitIfNotIdle()
  assert.deepStrictEqual(effects, [])
})

for (const file of files.slice(5, 7)) {
  for (const scenario of ['server-error', 'invalid-json', 'transport-error', 'success']) {
    test('R3 ' + file + ' ' + scenario, () => {
      let callback
      const results = []
      // 只执行 http.get 注册语句，http 是捕获回调的本地 mock，不执行入口/付款流程。
      evaluate(between(read(file), "http.get('https://", 'let result = disposable.blockedGet()'), {
        http: { get: (url, options, cb) => { callback = cb } },
        device: { getAndroidId: () => 'mock-id' }, console: quiet, toastLog () {},
        disposable: { setAndNotify: result => results.push(result) }
      })
      const body = scenario === 'invalid-json' ? '{' : JSON.stringify(
        scenario === 'success' ? { announcement: { text: 'mock-code' } } : { error: 'mock-server-error' })
      callback({ body: { string: () => body } }, scenario === 'transport-error' ? 'mock-offline' : null)
      assert.strictEqual(results.length, 1)
      assert.strictEqual(results[0].success, scenario === 'success')
      if (scenario === 'success') assert.strictEqual(results[0].text, 'mock-code')
      else assert.strictEqual(results[0].error, {
        'server-error': 'mock-server-error', 'invalid-json': '执行异常，具体见日志', 'transport-error': '请求异常mock-offline'
      }[scenario])
    })
  }
}

function loadCommon (extra = {}) {
  const components = {}, globalMixins = []
  const sandbox = Object.assign({
    Vue: { component: (name, factory) => { components[name] = factory }, mixin: value => globalMixins.push(value) },
    console: quiet
  }, extra)
  evaluate(read(files[7]), sandbox)
  evaluate(read('vue_configs/js/components/configSearchTarget.js'), sandbox)
  // common.js 自行定义 API，加载后再注入 mock，禁止落入 axios 网络边界。
  Object.assign(sandbox, extra)
  return { sandbox, components, globalMixins }
}

test('R4 number-field 字符串初始化回传数字，数字/空值不重复回传', () => {
  const { components } = loadCommon()
  let component
  components['number-field'](value => { component = value })
  for (const value of ['12.5', '0', 12.5, 0, '', null, undefined]) {
    const emitted = []
    const instance = Object.assign({ value, $emit: (...args) => emitted.push(args) }, component.mixins[0].methods)
    const data = component.data.call(instance)
    const nonempty = instance.isNotEmpty(value)
    assert.strictEqual(data.innerValue, nonempty ? parseFloat(value) : null)
    assert.deepStrictEqual(emitted, typeof value === 'string' && nonempty ? [['change', parseFloat(value)]] : [])
    assert.strictEqual(instance.value, value)
    component.watch.value.call(instance, '3.5')
    assert.strictEqual(instance.innerValue, 3.5)
    assert.deepStrictEqual(emitted[emitted.length - 1], ['change', 3.5])
  }
})

test('R5 Sponsor 实际 mixin 无旧方法，设备 ID 回调请求公告', async () => {
  let resolveDevice, deviceCallback
  const requests = [], announcements = []
  const { sandbox, globalMixins } = loadCommon({
    $nativeApi: { request: (name, payload) => {
      requests.push([name, payload])
      return { then: callback => { resolveDevice = value => { deviceCallback = Promise.resolve().then(() => callback(value)) } } }
    } },
    API: { get: (url, options) => {
      announcements.push([url, options.params.category, options.params.deviceId])
      return Promise.resolve({ announcement: { text: 'mock-announcement', updatedAt: 'mock-date' } })
    } }
  })
  const Sponsor = evaluate(read(files[8]) + '\nSponsor', sandbox)
  function methods (options) {
    return Object.assign({}, ...(options.mixins || []).map(methods), options.methods || {})
  }
  const inherited = Object.assign({}, ...globalMixins.map(methods), ...Sponsor.mixins.map(methods))
  assert.strictEqual(inherited.getMine, undefined)
  assert.strictEqual(inherited.getTotalAvailable, undefined)
  const instance = Object.assign(Sponsor.data(), inherited, Sponsor.methods)
  assert.strictEqual(typeof instance.getAnnouncement, 'function')
  instance.getDeviceId()
  assert.strictEqual(requests.length, 1)
  assert.strictEqual(requests[0][0], 'getDeviceId')
  assert.deepStrictEqual(announcements, [])
  resolveDevice({ deviceId: 'resolved-device' })
  await deviceCallback
  await Promise.resolve()
  assert.strictEqual(instance.deviceId, 'resolved-device')
  assert.deepStrictEqual(announcements, [[instance.url + '/announcement', 'hongbao', 'resolved-device']])
  assert.strictEqual(instance.announcement, 'mock-announcement')
  assert.strictEqual(instance.announcedAt, 'mock-date')
  assert.strictEqual(instance.showAnnouncementDialog, true)
})

for (const detections of [[], [{ x: 10, y: 30, width: 40, height: 50, label: 'mock-ball', confidence: 0.876 }]]) {
  test('R6 图片 onload 使用 ctx/self，检测框数量 ' + detections.length, () => {
    let image
    const calls = []
    const ctx = {
      drawImage: (...args) => calls.push(['image', ...args]),
      fillText: (...args) => calls.push(['text', ...args]),
      rect: (...args) => calls.push(['rect', ...args]), stroke: () => calls.push(['stroke'])
    }
    const canvas = { getContext: kind => { assert.strictEqual(kind, '2d'); return ctx } }
    const component = evaluate(between(read(files[9]), 'let YoloCanvasViewer = {', 'let YoloImageTest = {') + '\nYoloCanvasViewer', {
      mixin_methods: {}, console: quiet,
      Image: function () { image = this; this.width = 100; this.height = 200 }
    })
    const instance = { timeoutId: null, displayImageData: 'mock-image', $refs: { canvas }, detectResult: detections }
    component.methods.displayImage.call(instance)
    assert.strictEqual(image.src, 'mock-image')
    // 模拟浏览器异步触发，this 必须为 Image，不能意外绑定成组件。
    image.onload.call(image)
    assert.strictEqual(canvas.width, 100)
    assert.strictEqual(canvas.height, 200)
    assert.strictEqual(ctx.fillStyle, 'green')
    assert.strictEqual(ctx.strokeStyle, 'green')
    assert.deepStrictEqual(calls[0], ['image', image, 0, 0, 100, 200])
    assert.deepStrictEqual(calls.slice(1), detections.length
      ? [['text', 'mock-ball: 0.88', 10, 10], ['rect', 10, 30, 40, 50], ['stroke']]
      : [['stroke']])
  })
}

;(async function () {
  let failures = 0
  for (const { name, run } of tests) {
    try {
      await run()
      console.log('PASS ' + name)
    } catch (error) {
      failures++
      console.error('FAIL ' + name + ': ' + error.message)
    }
  }
  console.log('Syntax/reference regression: ' + (tests.length - failures) + ' passed, ' + failures + ' failed, ' + tests.length + ' total')
  if (failures) process.exitCode = 1
})().catch(error => { console.error(error); process.exitCode = 1 })
