var assert = require('assert')
var core = require('../独立工具/GitHub Actions触发器.js')()
var config = core.validate({
  workflowUrl: 'https://github.com/acme/demo/actions/workflows/build.yml?query=1',
  ref: ' feature/test ', inputs: '{"enabled":true}'
})
assert.strictEqual(config.ref, 'feature/test')
assert.strictEqual(config.retries, 3)
assert.strictEqual(config.responseLimitKB, 8)
assert.strictEqual(core.target(config.workflowUrl).api,
  'https://api.github.com/repos/acme/demo/actions/workflows/build.yml/dispatches')
;[
  'https://github.com.evil/acme/demo/actions/workflows/build.yml',
  'https://user@github.com/acme/demo/actions/workflows/build.yml',
  'https://github.com/acme/demo/actions/workflows/%2e%2e',
  'https://github.com/acme/demo/actions/workflows/a%2fb.yml'
].forEach(function (url) { assert.throws(function () { core.target(url) }) })
assert.throws(function () { core.validate({ workflowUrl: config.workflowUrl, ref: '' }) })
assert.throws(function () { core.validate({ workflowUrl: config.workflowUrl, ref: 'main', inputs: '[]' }) })
assert.throws(function () { core.validate({ workflowUrl: config.workflowUrl, ref: 'main', retries: NaN }) })
assert.deepStrictEqual([0, 1, 2].map(function (index) {
  return core.retry(0, {}, '', index, config, 0)
}), [2000, 4000, 8000])
;[401, 403, 404, 422, 302, 201].forEach(function (status) {
  assert.strictEqual(core.retry(status, {}, '', 0, config, 0), null)
})
assert.strictEqual(core.retry(429, { 'retry-after': '90' }, '', 0, config, 0), 90000)
assert.strictEqual(core.retry(403, {}, 'secondary rate limit', 0, config, 0), 60000)
assert.strictEqual(core.retry(429, { 'retry-after': 'Thu, 01 Jan 1970 00:01:00 GMT' }, '', 0, config, 0), 60000)
assert.strictEqual(core.outcome(true, 401, false).state, 'unknown')
assert.deepStrictEqual(core.outcome(true, 204, false), { state: 'accepted', remoteMayHaveRun: true })
assert.strictEqual(core.outcome(false, 0, true).remoteMayHaveRun, true)
var secret = 'private-token-value'
assert(!JSON.stringify(core.responseSummary('{"message":"' + secret + '"}', false)).includes(secret))
assert(!JSON.stringify(core.responseSummary(secret, true)).includes(secret))
// 只补充诊断核心和一个启动失败回归，不模拟整个 Android 运行器。
var javaCause = {
  getClass: function () { return { getName: function () { return 'java.lang.IllegalStateException' } } },
  getMessage: function () { return 'native bridge unavailable' },
  getStackTrace: function () { return ['android.view.WindowManager.addView(WindowManager.java:42)'] },
  getCause: function () { return null }
}
var original = new TypeError('inflate unavailable')
original.javaException = javaCause
var wrapped = core.failure('STARTUP_FAILED', original)
assert.strictEqual(wrapped.cause, original)
var detail = core.diagnostic('startup.ui.inflate', wrapped)
;['startup.ui.inflate', 'TypeError', 'inflate unavailable', 'JS stack', 'Java stack',
  'java.lang.IllegalStateException', 'WindowManager.java:42'].forEach(function (value) { assert(detail.includes(value), value) })
javaCause.getCause = function () { return original }
assert(core.diagnostic('cycle', wrapped).includes('循环引用'))
;['private-pat', 'input-secret', 'a1b2c3d4e5f60718', 'encrypted-value'].forEach(function (value) { core.remember(value) })
var sensitive = core.diagnostic('redaction', new Error('private-pat input-secret a1b2c3d4e5f60718 encrypted-value\nAuthorization: Basic hidden-value'))
;['private-pat', 'input-secret', 'a1b2c3d4e5f60718', 'encrypted-value', 'hidden-value'].forEach(function (value) {
  assert(!sensitive.includes(value), value)
})
assert(core.diagnostic('bounded', new Error('x'.repeat(200000))).length <= 16000)
core.remember({ version: 1, inputs: { count: 426 } })
assert.strictEqual(core.redact('Builder.java:1 execute:426', 200), 'Builder.java:1 execute:426')
core.remember('12345')
assert(!core.redact('token value 12345', 200).includes('12345'))
var vm = require('vm')
var fs = require('fs')
var source = fs.readFileSync(require.resolve('../独立工具/GitHub Actions触发器.js'), 'utf8')
// 不提供全局 okhttp3，仅由 Packages 暴露内置类，复现原先的引用边界。
var builder = {
  followRedirects: function () { return this }, followSslRedirects: function () { return this },
  retryOnConnectionFailure: function () { return this }, connectTimeout: function () { return this },
  readTimeout: function () { return this }, writeTimeout: function () { return this },
  build: function () { return 'mock-client' }
}
var okhttpContext = {
  Packages: { okhttp3: { OkHttpClient: { Builder: function () { return builder } } } },
  TimeUnit: { SECONDS: 'seconds' }
}
var clientStart = source.indexOf("    var okhttp3 = Packages['okhttp3']")
assert(clientStart >= 0)
vm.runInNewContext(source.slice(clientStart, source.indexOf('    try {', clientStart)), okhttpContext)
assert.strictEqual(okhttpContext.client, 'mock-client')
var logs = []
var statusText = ''
var historyText = ''
var diagnosticUi = {
  core: core, stopped: false,
  window: {
    status: { setText: function (text) { statusText = text } },
    history: { setText: function (text) { historyText = text } }
  },
  ui: { post: function (action) { action() } },
  console: { log: function () {}, warn: function () {}, error: function () {} }
}
vm.runInNewContext(source.slice(source.indexOf('  function message(code)'), source.indexOf('  function safely(')), diagnosticUi)
var fullDetail = diagnosticUi.report('execute', new ReferenceError('bridge unavailable'))
assert.strictEqual(historyText, fullDetail)
assert(fullDetail.includes('JS stack'))
diagnosticUi.message('操作失败：ReferenceError；详情见下方日志/控制台\n' + fullDetail)
assert(!statusText.includes('\n'))
assert(statusText.length <= 206)
assert.strictEqual(historyText, fullDetail)
// 历史默认仅显示摘要；展开/收起使用实际渲染函数，不读取设备文件。
var historyRecord = { startedAt: 0, source: 'manual', state: 'accepted', durationMs: 0,
  attempts: [{ status: 204 }], response: 'detail-only' }
var summary = core.historySummary(historyRecord)
;['API 已接受（不代表工作流成功）', '来源：手动', '执行次数（已记录）：1', '耗时：0 毫秒', 'HTTP：204'].forEach(function (text) {
  assert(summary.includes(text), text)
})
assert(!summary.includes('detail-only'))
assert(core.historySummary({ state: 'rejected', source: 'timer' }).includes('请求被拒绝'))
assert(core.historySummary({ source: 'timer' }).includes('来源：定时'))
;['unknown', 'interrupted_unknown', 'running'].forEach(function (state) {
  assert(core.historySummary({ state: state }).includes('结果未知'))
})
assert(core.historySummary({}).includes('执行次数（已记录）：未知'))
assert(core.historySummary({ attempts: [] }).includes('执行次数（已记录）：0'))
assert(core.historySummary({}).includes('耗时：未知（未记录）'))
var cards = []
var renderUi = {
  core: core, stopped: false,
  window: {
    historyPage: { setText: function () {} },
    historyList: { removeAllViews: function () { cards = [] }, addView: function (card) { cards.push(card) } }
  },
  ui: { inflate: function () {
    return {
      summary: { setText: function (text) { this.text = text } },
      detailsButton: {
        setEnabled: function (enabled) { this.enabled = enabled },
        setText: function (text) { this.text = text }, click: function (action) { this.action = action }
      },
      detailsJson: {
        setText: function (text) { this.text = text }, setVisibility: function (value) { this.visibility = value }
      }
    }
  } }
}
vm.runInNewContext(source.slice(source.indexOf('  function renderHistory('), source.indexOf('  function showHistory(')), renderUi)
renderUi.renderHistory({ page: 0, total: 2, records: [{ record: historyRecord }, { record: null }] })
assert.strictEqual(cards.length, 2)
assert.strictEqual(cards[0].detailsJson.text, undefined)
assert.strictEqual(cards[1].detailsButton.enabled, false)
cards[0].detailsButton.action()
assert.strictEqual(cards[0].detailsJson.visibility, 0)
assert.deepStrictEqual(JSON.parse(cards[0].detailsJson.text), historyRecord)
cards[0].detailsButton.action()
assert.strictEqual(cards[0].detailsJson.visibility, 8)
assert.strictEqual(cards[0].detailsJson.text, '')
assert.strictEqual(historyText, fullDetail) // 列表渲染不覆盖诊断。
var startupError = new TypeError('atomic boolean unavailable')
assert.throws(function () {
  vm.runInNewContext(source, {
    device: {}, events: { on: function () {} },
    java: { util: { concurrent: { atomic: { AtomicBoolean: function () { throw startupError } } } } },
    console: { log: function (text) { logs.push(text) }, warn: function (text) { logs.push(text) }, error: function (text) { logs.push(text) } }
  })
}, function (error) { return error.cause === startupError && error.message.includes('startup.java.atomicBoolean') })
assert(logs.join('\n').includes('atomic boolean unavailable'))
assert(logs.every(function (text) { return typeof text === 'string' }))
// 使用实际操作/点击函数，假线程和单调时钟覆盖防抖及按钮恢复。
function button() {
  return {
    setEnabled: function (value) { this.enabled = value },
    setText: function (value) { this.text = value },
    click: function (action) { this.action = action }
  }
}
var task = null
var now = 0
var saves = 0
var released = 0
var flag = false
var operationUi = {
  busy: false, stopped: false, closing: false, operationLabel: '', nextClickAt: 0,
  window: { save: button(), run: button(), cancel: button(), closeButton: button() },
  ui: { run: function (action) { action() }, post: function (action) { action() } },
  threads: { start: function (action) { task = action; return {} } },
  android: { os: { SystemClock: { elapsedRealtime: function () { return now } } } },
  cancelFlag: { set: function (value) { flag = value }, get: function () { return flag } },
  acquire: function () { return {} }, release: function () { released++ },
  report: function () {}, message: function () {}, exit: function () {},
  snapshot: function () { return {} }, hideKeyboard: function () {}
}
vm.runInNewContext(source.slice(source.indexOf('  function updateOperationButtons('), source.indexOf('  function fill(')), operationUi)
operationUi.save = function (input, run) {
  operationUi.operation(function () { saves++ }, 'save', run ? 'run' : 'save')
}
vm.runInNewContext(source.slice(source.indexOf('      function saveClicked('), source.indexOf('      window.cancel.click(')), operationUi)
operationUi.window.run.action()
assert.strictEqual(operationUi.window.save.enabled, false)
assert.strictEqual(operationUi.window.run.enabled, false)
assert.strictEqual(operationUi.window.run.text, '执行中…')
operationUi.window.save.action() // 工作线程尚未开始也不能再次点击。
task()
assert.strictEqual(saves, 1)
assert.strictEqual(operationUi.busy, false)
assert.strictEqual(operationUi.window.run.text, '保存并执行')
now = 999
operationUi.window.save.action()
assert.strictEqual(operationUi.busy, false)
now = 1000
operationUi.window.save.action()
assert.strictEqual(operationUi.window.save.text, '保存中…')
task()
assert.strictEqual(saves, 2)
// 异常、取消和跨引擎占用均在 finally 恢复，取消/关闭控件未被禁用。
;['error', 'cancel', 'lock'].forEach(function (mode) {
  operationUi.acquire = function () { if (mode === 'lock') throw new Error('BUSY_OR_LOCK_UNAVAILABLE'); return {} }
  operationUi.operation(function () {
    if (mode === 'cancel') operationUi.cancelFlag.set(true)
    else throw new Error('REF_INVALID')
  }, 'save', 'run')
  task()
  assert.strictEqual(operationUi.busy, false)
  assert.strictEqual(operationUi.window.save.enabled, true)
  assert.strictEqual(operationUi.window.run.enabled, true)
})
assert.strictEqual(released, 5)
assert.strictEqual(operationUi.window.cancel.enabled, undefined)
assert.strictEqual(operationUi.window.closeButton.enabled, undefined)
operationUi.threads.start = function () { throw new Error('thread unavailable') }
operationUi.operation(function () {}, 'save', 'save')
assert.strictEqual(operationUi.busy, false)
assert.strictEqual(operationUi.window.save.text, '保存')
// 定时操作没有窗口，不触及 UI；内部执行不受点击间隔限制。
operationUi.window = null
operationUi.ui.run = operationUi.ui.post = function () { throw new Error('unexpected timer UI') }
operationUi.threads.start = function (action) { task = action; return {} }
operationUi.acquire = function () { return {} }
operationUi.operation(function () { saves++ })
task()
assert.strictEqual(saves, 3)
console.log('Actions 核心离线测试通过（含点击防抖、忙态恢复；未调用网络/设备/私有文件）')
