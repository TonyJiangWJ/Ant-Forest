// 只运行真实诊断模块、Provider、完整项目 Bridge 与页面方法；无设备/网络。
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const rules = require('../lib/AIRequestConfig.js')
const diagnostics = require('../lib/AIServiceDiagnostics.js')
const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const clone = value => JSON.parse(JSON.stringify(value))
const secret = 'synthetic-private-secret'
const base = Object.assign(rules.getDefaults(), {
  revision: 3, baseUrl: 'https://example.test/gateway/v4', credentialBaseUrl: 'https://example.test/gateway/v4',
  model: 'test-model', apiKey: secret, retryCount: 0, timeoutSeconds: 30
})
let count = 0
function test(name, action) { action(); count++; console.log('PASS ' + name) }
function fixture(options = {}) {
  const replies = [], requests = [], work = []
  let now = 0, locked = false
  const record = clone(options.record || base)
  const before = JSON.stringify(record)
  const deps = Object.assign({
    loadConfig: () => record,
    postMessage: reply => replies.push(reply),
    lock: { lock: () => { assert.strictEqual(locked, false); locked = true }, unlock: () => { locked = false } },
    clock: () => now, sleep: delay => { now += delay },
    startThread: action => { assert.strictEqual(locked, false); options.delayed ? work.push(action) : action() },
    modelsTransport: (request, budget, token) => {
      assert.strictEqual(locked, false)
      requests.push({ request, budget, token }); now += 12
      return { status: 200, text: JSON.stringify({ data: [{ id: ' model-a ' }, { id: 'model-a' }, { id: '' }, { id: 'bad\u0000id' }, { id: 'trailing-newline\n' }, { id: 'model-b' }, {}] }) }
    },
    chatTransport: (request, budget, token) => {
      requests.push({ request, budget, token }); now += 19
      return { status: 200, text: JSON.stringify({ choices: [{ message: { content: secret } }] }) }
    }
  }, options.deps)
  const service = diagnostics.create(deps)
  let seq = 0
  function payload(changes = {}) {
    const config = {}
    rules.getMetadata().editableFields.forEach(field => { config[field] = record[field] })
    return Object.assign({ operationId: 'offline-' + (++seq), expectedRevision: record.revision, config, apiKeyAction: 'keep', credentialConfirmed: false }, changes)
  }
  function run(kind = 'models', input = payload()) {
    service.run(kind, input, 'request-' + seq)
    assert.strictEqual(JSON.stringify(record), before, '诊断不得修改原生记录')
    return replies[replies.length - 1] && replies[replies.length - 1].data
  }
  return { service, replies, requests, work, record, payload, run, advance: ms => { now += ms } }
}
function fails(f, input, code, kind) {
  const result = f.run(kind || 'models', input)
  assert.strictEqual(result.success, false)
  assert.strictEqual(result.error.code, code)
  assert.ok(!JSON.stringify(result).includes(secret))
  assert.strictEqual(f.requests.length, 0)
}
test('GET 正确路径/无 body/模型空白/去重过滤/耗时/原输入不变', () => {
  const f = fixture(), input = f.payload(); input.config.model = ' '
  const before = JSON.stringify(input), result = f.run('models', input)
  assert.deepStrictEqual(result.data.models, ['model-a', 'model-b'])
  assert.strictEqual(result.data.elapsedMs, 12)
  assert.strictEqual(JSON.stringify(input), before)
  const req = f.requests[0].request
  assert.strictEqual(req.method, 'GET'); assert.strictEqual(req.url, base.baseUrl + '/models')
  assert.strictEqual(req.headers.Authorization, 'Bearer ' + secret)
  assert.strictEqual(req.payload, undefined); assert.strictEqual(req.headers['Content-Type'], undefined)
})
for (const field of ['baseUrl', 'provider', 'credentialBaseUrl']) test('keep 归属拒绝 ' + field, () => {
  const f = fixture(field === 'credentialBaseUrl' ? { record: Object.assign({}, base, { credentialBaseUrl: 'https://other.test' }) } : {})
  const p = f.payload({ credentialConfirmed: true })
  if (field !== 'credentialBaseUrl') p.config[field] += '-other'
  fails(f, p, 'AI_DIAGNOSTIC_KEY_SCOPE')
})
test('尾斜杠归一可复用；只改模型不改变归属', () => {
  const f = fixture(), p = f.payload(); p.config.baseUrl += '///'; p.config.model = 'other'
  assert.strictEqual(f.run('models', p).success, true)
})
for (const revision of [undefined, '3', null, 2, 3.5]) test('revision 严格校验 ' + revision, () => {
  const f = fixture(); fails(f, f.payload({ expectedRevision: revision }), revision === 2 ? 'AI_CONFIG_CONFLICT' : 'AI_CONFIG_INVALID')
})
test('读取迁移后 revision 冲突', () => {
  const f = fixture({ deps: { loadConfig: () => Object.assign({}, base, { revision: 4 }) } })
  fails(f, f.payload(), 'AI_CONFIG_CONFLICT')
})
for (const key of ['', 'a\nb', 'key\n', '\rkey', '****']) test('replace 非法凭据 ' + JSON.stringify(key), () => {
  const f = fixture(); fails(f, f.payload({ apiKeyAction: 'replace', apiKey: key, credentialConfirmed: true }), 'AI_CONFIG_INVALID')
})
test('replace 未确认零网络', () => {
  const f = fixture(); fails(f, f.payload({ apiKeyAction: 'replace', apiKey: 'replacement' }), 'AI_DIAGNOSTIC_CONFIRM')
})
test('replace 仅本次草稿并可换目标', () => {
  const f = fixture(), p = f.payload({ apiKeyAction: 'replace', apiKey: 'replacement', credentialConfirmed: true })
  p.config.baseUrl = 'https://other.test/v7'
  assert.strictEqual(f.run('models', p).success, true)
  assert.strictEqual(f.requests[0].request.headers.Authorization, 'Bearer replacement')
  assert.strictEqual(f.record.apiKey, secret)
})
test('none 改认证先确认，确认后无 Authorization', () => {
  const f = fixture(), p = f.payload(); p.config.authMode = 'none'
  fails(f, p, 'AI_DIAGNOSTIC_CONFIRM')
  p.credentialConfirmed = true
  assert.strictEqual(f.run('models', p).success, true)
  assert.strictEqual(f.requests[0].request.headers.Authorization, undefined)
  assert.strictEqual(f.run('test', p).success, true)
  assert.strictEqual(f.requests[1].request.headers.Authorization, undefined)
})
test('clear 停用；内部/未知字段注入拒绝', () => {
  let f = fixture(); fails(f, f.payload({ apiKeyAction: 'clear' }), 'AI_DIAGNOSTIC_DISABLED')
  for (const field of ['apiKey', 'credentialBaseUrl', 'timeoutMigrationVersion', 'unknown']) {
    f = fixture(); const p = f.payload(); p.config[field] = secret
    fails(f, p, 'AI_CONFIG_INVALID')
  }
})
for (const [status, code] of [[404, 'AI_MODELS_UNSUPPORTED'], [405, 'AI_MODELS_UNSUPPORTED'], [401, 'AI_AUTH_FAILED'], [403, 'AI_AUTH_FAILED'], [429, 'AI_RATE_LIMITED'], [500, 'AI_HTTP_ERROR'], [302, 'AI_HTTP_ERROR']]) test('models HTTP ' + status, () => {
  const f = fixture({ deps: { modelsTransport: () => ({ status, text: secret }) } }), result = f.run()
  assert.strictEqual(result.error.code, code); assert.strictEqual(result.error.httpStatus, status)
  assert.ok(!JSON.stringify(result).includes(secret))
})
for (const [text, code] of [['{}', 'AI_MODELS_INVALID'], ['invalid ' + secret, 'AI_MODELS_INVALID'], ['{"data":{}}', 'AI_MODELS_INVALID'], [JSON.stringify({ data: Array(501).fill({ id: 'a' }) }), 'AI_MODELS_LIMIT'], [JSON.stringify({ data: [{ id: 'a'.repeat(257) }] }), 'AI_MODELS_LIMIT']]) test('models 非法结构/限制 ' + code, () => {
  const f = fixture({ deps: { modelsTransport: () => ({ status: 200, text }) } })
  assert.strictEqual(f.run().error.code, code)
})
test('空列表与非法结构区分；正文只读取一次并关闭', () => {
  let reads = 0, closes = 0
  const f = fixture({ deps: { modelsTransport: () => ({ status: 200, get text() { reads++; return '{"data":[]}' }, close: () => closes++ }) } })
  assert.deepStrictEqual(f.run().data.models, []); assert.strictEqual(reads, 1); assert.strictEqual(closes, 1)
})
test('models ID 回显旧Key或替换Key不能回传页面', () => {
  for (const action of ['keep', 'replace']) {
    const key = action === 'keep' ? secret : 'replacement-private-key'
    const f = fixture({ deps: { modelsTransport: () => ({ status: 200, text: JSON.stringify({ data: [{ id: key }, { id: 'echo-' + key }, { id: 'safe-model' }] }) }) } })
    const p = f.payload({ apiKeyAction: action, apiKey: action === 'replace' ? key : undefined, credentialConfirmed: true })
    const result = f.run('models', p)
    assert.deepStrictEqual(result.data.models, ['safe-model'])
    assert.ok(!JSON.stringify(result).includes(key))
  }
})
test('原生HTTP未确认、无效类型和非法operationId均零网络', () => {
  for (const kind of ['models', 'test']) {
    const f = fixture(), p = f.payload({ credentialConfirmed: true })
    p.config.baseUrl = 'http://local.test/v1'; p.apiKeyAction = 'replace'; p.apiKey = 'replacement'
    fails(f, p, 'AI_CONFIG_INVALID', kind)
  }
  for (const value of [-1, Infinity, NaN]) {
    const f = fixture(); fails(f, f.payload({ expectedRevision: value }), 'AI_CONFIG_INVALID')
  }
  const f = fixture(); fails(f, f.payload({ operationId: '../invalid' }), 'AI_CONFIG_INVALID')
})
test('models网络异常安全投影及chat关闭失败释放槽位', () => {
  const f = fixture({ deps: { modelsTransport: () => { throw Object.assign(new Error(secret), { stack: secret, cause: secret }) } } })
  const result = f.run(); assert.strictEqual(result.error.code, 'AI_NETWORK_ERROR'); assert.ok(!JSON.stringify(result).includes(secret))
  const g = fixture({ deps: { chatTransport: () => ({ status: 200, text: '{"choices":[{"message":{"content":"OK"}}]}', close: () => { throw Error(secret) } }) } })
  assert.strictEqual(g.run('test').error.code, 'AI_NETWORK_ERROR')
  assert.strictEqual(g.run('test').error.code, 'AI_NETWORK_ERROR')
})
test('真实 Provider.chat 短输入与草稿参数；不回传正文', () => {
  const f = fixture(), p = f.payload(); p.config.temperature = 0.3; p.config.maxTokens = 55
  const result = f.run('test', p), req = f.requests[0].request
  assert.strictEqual(result.data.valid, true); assert.strictEqual(result.data.elapsedMs, 19)
  assert.ok(!JSON.stringify(result).includes(secret))
  assert.strictEqual(req.url, base.baseUrl + '/chat/completions')
  assert.deepStrictEqual(req.payload, { model: 'test-model', stream: false, messages: [{ role: 'user', content: 'Reply with OK.' }], temperature: 0.3, max_tokens: 55 })
})
for (const [status, text, code] of [[200, '{"choices":[{"message":{"content":" "}}]}', 'AI_RESPONSE_INVALID'], [200, '{}', 'AI_RESPONSE_INVALID'], [200, secret, 'AI_RESPONSE_INVALID'], [401, secret, 'AI_AUTH_FAILED'], [429, secret, 'AI_RATE_LIMITED'], [404, '{"error":{"code":"model_not_found"}}', 'AI_MODEL_UNAVAILABLE']]) test('真实 chat 错误分类 ' + code, () => {
  const f = fixture({ deps: { chatTransport: () => ({ status, text }) } })
  assert.strictEqual(f.run('test').error.code, code)
})
test('chat 模型必填，不使用占位值', () => {
  const f = fixture(), p = f.payload(); p.config.model = ''
  fails(f, p, 'AI_CONFIG_INVALID', 'test')
})
test('Provider 重试共用总预算', () => {
  let attempts = 0, f
  f = fixture({ deps: { chatTransport: (req, budget) => {
    attempts++; assert.ok(budget <= 30000); f.advance(10)
    return { status: attempts === 1 ? 500 : 200, text: '{"choices":[{"message":{"content":"OK"}}]}' }
  } } })
  const p = f.payload(); p.config.retryCount = 1
  assert.strictEqual(f.run('test', p).success, true); assert.strictEqual(attempts, 2)
})
test('models/chat 总超时及安全异常不执行 toJSON', () => {
  for (const kind of ['models', 'test']) {
    let f
    const transport = () => { f.advance(31000); const error = new Error(secret); error.cause = secret; error.toJSON = () => { throw Error('forbidden') }; throw error }
    f = fixture({ deps: { modelsTransport: transport, chatTransport: transport } })
    const result = f.run(kind); assert.strictEqual(result.error.code, 'AI_TIMEOUT'); assert.ok(!JSON.stringify(result).includes(secret))
  }
})
test('登记先于线程：BUSY/错误取消/开始前取消/重复取消/exactly once', () => {
  const f = fixture({ delayed: true }), p = f.payload()
  f.run('models', p)
  assert.strictEqual(f.run('test').error.code, 'AI_DIAGNOSTIC_BUSY')
  f.service.cancel({ operationId: 'wrong' }, 'cancel1'); assert.strictEqual(f.replies.pop().data.data.cancelRequested, false)
  f.service.cancel({ operationId: p.operationId }, 'cancel2'); assert.strictEqual(f.replies.pop().data.data.cancelRequested, true)
  f.service.cancel({ operationId: p.operationId }, 'cancel3'); assert.strictEqual(f.replies.pop().data.data.cancelRequested, false)
  f.work.shift()(); assert.strictEqual(f.replies.pop().data.error.code, 'AI_CANCELLED'); assert.strictEqual(f.requests.length, 0)
  f.run(); f.work.shift()(); assert.strictEqual(f.replies.pop().data.success, true)
})
test('执行中取消会取消绑定 call；终态只一次，取消不释放槽位', () => {
  let cancelled = 0, f
  f = fixture({ deps: { modelsTransport: (req, budget, token) => {
    token.call = { cancel: () => cancelled++ }
    f.service.cancel({ operationId: 'offline-1' }, 'cancel')
    f.service.run('test', f.payload(), 'overlap')
    return { status: 200, text: '{"data":[]}' }
  } } })
  const result = f.run(); assert.strictEqual(result.error.code, 'AI_CANCELLED'); assert.strictEqual(cancelled, 1)
  assert.strictEqual(f.replies.filter(r => r.callbackId === 'request-1').length, 1)
  assert.ok(f.replies.some(r => r.data.error && r.data.error.code === 'AI_DIAGNOSTIC_BUSY'))
})
test('配置读取异常安全失败并释放原生槽位', () => {
  const f = fixture({ deps: { loadConfig: () => { throw Error(secret) } } })
  fails(f, f.payload(), 'AI_NETWORK_ERROR'); fails(f, f.payload(), 'AI_NETWORK_ERROR')
})
test('原生取消后旧operationId不能取消新操作', () => {
  const f = fixture({ delayed: true }), first = f.payload()
  f.run('models', first); f.work.shift()()
  const next = f.payload(); f.run('test', next)
  f.service.cancel({ operationId: first.operationId }, 'old-cancel')
  assert.strictEqual(f.replies.pop().data.data.cancelRequested, false)
  f.work.shift()(); assert.strictEqual(f.replies.pop().data.success, true)
})
test('chat取消退避停止重试且不泄漏异常', () => {
  let f, attempts = 0
  f = fixture({ deps: { chatTransport: () => { attempts++; return { status: 500, text: secret } }, sleep: () => f.service.cancel({ operationId: 'offline-1' }, 'cancel') } })
  const p = f.payload(); p.config.retryCount = 3
  assert.strictEqual(f.run('test', p).error.code, 'AI_CANCELLED'); assert.strictEqual(attempts, 1)
})
test('chat重试耗尽与预算不足不额外发请求', () => {
  let attempts = 0
  const f = fixture({ deps: { chatTransport: () => { attempts++; return { status: 500, text: secret } } } })
  const p = f.payload(); p.config.retryCount = 1
  assert.strictEqual(f.run('test', p).error.code, 'AI_HTTP_ERROR'); assert.strictEqual(attempts, 2)
  let g, budgetAttempts = 0
  g = fixture({ deps: { chatTransport: () => { budgetAttempts++; g.advance(4500); return { status: 500, text: secret } } } })
  const q = g.payload(); q.config.retryCount = 3; q.config.timeoutSeconds = 5
  assert.strictEqual(g.run('test', q).error.code, 'AI_TIMEOUT'); assert.strictEqual(budgetAttempts, 1)
})
test('慢load与解析耗时纳入总预算，超时不得派发或返回成功', () => {
  for (const kind of ['models', 'test']) {
    let f
    f = fixture({ deps: { loadConfig: () => { f.advance(1000); return base } } })
    assert.strictEqual(f.run(kind).success, true)
    assert.strictEqual(f.requests[0].budget, 29000)
    let g
    g = fixture({ deps: { loadConfig: () => { g.advance(30000); return base } } })
    assert.strictEqual(g.run(kind).error.code, 'AI_TIMEOUT'); assert.strictEqual(g.requests.length, 0)
    let h
    h = fixture({ deps: { modelsTransport: () => ({ status: 200, get text() { h.advance(30000); return '{"data":[]}' } }),
      chatTransport: () => ({ status: 200, get text() { h.advance(30000); return '{"choices":[{"message":{"content":"OK"}}]}' } }) } })
    assert.strictEqual(h.run(kind).error.code, 'AI_TIMEOUT')
  }
})
test('短测不接受2xx error及伪choices/message', () => {
  for (const body of [{ error: {}, choices: [{ message: { content: 'OK' } }] },
    { choices: { 0: { message: { content: 'OK' } } } }, { choices: [{ message: { reasoning_content: 'OK' } }] }]) {
    const f = fixture({ deps: { chatTransport: () => ({ status: 200, text: JSON.stringify(body) }) } })
    assert.strictEqual(f.run('test').error.code, 'AI_RESPONSE_INVALID')
  }
})
test('线程启动异常安全回包并释放', () => {
  const f = fixture({ deps: { startThread: () => { throw Error(secret) } } })
  assert.strictEqual(f.run().error.code, 'AI_DIAGNOSTIC_UNAVAILABLE')
  assert.strictEqual(f.run().error.code, 'AI_DIAGNOSTIC_UNAVAILABLE')
})
test('资源关闭失败不泄露异常并释放', () => {
  const f = fixture({ deps: { modelsTransport: () => ({ status: 200, text: '{"data":[]}', close: () => { throw Error(secret) } }) } })
  assert.strictEqual(f.run().error.code, 'AI_NETWORK_ERROR'); assert.strictEqual(f.run().error.code, 'AI_NETWORK_ERROR')
})
test('完整 ProjectBridgeHandler 真服务接线且零保存/广播/显隐', () => {
  let sideEffects = 0
  const f = fixture(), replies = []
  const forbidden = () => { sideEffects++; throw Error('forbidden') }
  const sandbox = { module: { exports: {} }, runtime: {}, global: {}, console: { warn: forbidden },
    require: name => {
      if (name.includes('AIRequestConfig')) return rules
      if (name.includes('AIServiceDiagnostics')) return { create: deps => diagnostics.create(Object.assign({}, {
        lock: { lock() {}, unlock() {} }, clock: () => 0, startThread: fn => fn(),
        modelsTransport: () => ({ status: 200, text: '{"data":[{"id":"bridge-model"}]}' }),
        chatTransport: () => ({ status: 200, text: '{"choices":[{"message":{"content":"OK"}}]}' })
      }, deps)) }
      if (name.includes('SingletonRequirer')) return () => () => ({ init() {}, setBufferSize: forbidden, postInfo: forbidden })
      if (name.includes('AlipayAccountManage')) return {}
      return () => ({ config: { loadAIRequestConfig: () => base, saveAIRequestConfig: forbidden, overwrite: forbidden, resetAIRequestConfig: forbidden } })
    }
  }
  vm.runInNewContext(read('lib/ProjectBridgeHandler.js'), sandbox)
  const bridge = sandbox.module.exports({}, reply => replies.push(reply))
  bridge.revealAIRequestApiKey = forbidden
  bridge.listAIRequestModels(f.payload(), 1); bridge.testAIRequestConfig(f.payload(), 2)
  bridge.cancelAIRequestDiagnostic({ operationId: 'old' }, 3)
  const otherReplies = []
  const other = sandbox.module.exports({}, reply => otherReplies.push(reply))
  other.listAIRequestModels(f.payload(), 'other')
  assert.strictEqual(otherReplies.length, 1); assert.strictEqual(otherReplies[0].callbackId, 'other')
  assert.strictEqual(replies.length, 3, 'handler sender 必须隔离')
  assert.strictEqual(replies[0].data.data.models[0], 'bridge-model'); assert.strictEqual(replies[1].data.data.valid, true)
  assert.strictEqual(sideEffects, 0); assert.ok(!JSON.stringify(replies).includes(secret))
})
for (const mode of ['modern', 'legacy', 'cancel-before-execute', 'timer-timeout', 'read-failure', 'close-failure']) test('真实 GET 原生适配边界 ' + mode, () => {
  let reads = 0, closes = 0, executed = 0, cancelled = 0, timerCancelled = 0, purged = 0, timerTask
  const options = {}, headers = {}, replies = []
  const lock = { lock() {}, unlock() {} }
  let service
  const call = {
    cancel: () => { cancelled++ },
    execute: () => {
      executed++
      if (mode === 'timer-timeout') { timerTask.run(); throw Error(secret) }
      return { code: () => 200, body: () => ({ string: () => {
        reads++; if (mode === 'read-failure') throw Error(secret)
        return '{"data":[{"id":"native-model"}]}'
      } }), close: () => { closes++; if (mode === 'close-failure') throw Error(secret) } }
    }
  }
  function ClientBuilder() {}
  for (const name of ['connectTimeout', 'readTimeout', 'writeTimeout', 'followRedirects', 'followSslRedirects', 'retryOnConnectionFailure']) {
    ClientBuilder.prototype[name] = function (value) { options[name] = value; return this }
  }
  ClientBuilder.prototype.callTimeout = function () { if (mode !== 'modern') throw Error('old') }
  ClientBuilder.prototype.build = () => ({ newCall: () => {
    if (mode === 'cancel-before-execute') service.cancel({ operationId: 'native-1' }, 'cancel')
    return call
  } })
  function RequestBuilder() {}
  RequestBuilder.prototype.url = function (url) { options.url = url; return this }
  RequestBuilder.prototype.get = function () { options.method = 'GET'; return this }
  RequestBuilder.prototype.addHeader = function (key, value) { headers[key] = value; return this }
  RequestBuilder.prototype.build = function () { return this }
  function Timer() {}
  Timer.prototype.schedule = task => { timerTask = task }
  Timer.prototype.cancel = () => timerCancelled++
  Timer.prototype.purge = () => purged++
  const sandbox = { module: { exports: {} }, require: name => name.includes('AIRequestConfig') ? rules : require('../lib/agent/model/OpenAIProvider.js'),
    Packages: { okhttp3: { OkHttpClient: { Builder: ClientBuilder }, Request: { Builder: RequestBuilder } } },
    java: { util: { concurrent: { TimeUnit: { MILLISECONDS: 1 }, locks: { ReentrantLock: function () { return lock } } }, Timer, TimerTask: function () {} } },
    JavaAdapter: function (type, methods) { return methods }
  }
  vm.runInNewContext(read('lib/AIServiceDiagnostics.js'), sandbox)
  service = sandbox.module.exports.create({ loadConfig: () => base, postMessage: reply => replies.push(reply), clock: () => 0, startThread: fn => fn() })
  const f = fixture(), payload = f.payload({ operationId: 'native-1' })
  service.run('models', payload, 'native')
  const result = replies.find(reply => reply.callbackId === 'native').data
  assert.strictEqual(options.url, base.baseUrl + '/models'); assert.strictEqual(options.method, 'GET')
  for (const key of ['followRedirects', 'followSslRedirects', 'retryOnConnectionFailure']) assert.strictEqual(options[key], false)
  assert.strictEqual(headers.Authorization, 'Bearer ' + secret)
  if (mode === 'cancel-before-execute') { assert.strictEqual(executed, 0); assert.strictEqual(result.error.code, 'AI_CANCELLED') }
  else if (mode === 'timer-timeout') { assert.strictEqual(cancelled, 1); assert.strictEqual(result.error.code, 'AI_TIMEOUT') }
  else { assert.strictEqual(reads, 1); assert.strictEqual(closes, 1); assert.strictEqual(result.success, mode === 'modern' || mode === 'legacy') }
  if (mode !== 'modern' && mode !== 'cancel-before-execute') { assert.strictEqual(timerCancelled, 1); assert.strictEqual(purged, 1) }
  assert.ok(!JSON.stringify(result).includes(secret))
})
const tick = async () => { for (let i = 0; i < 15; i++) await Promise.resolve() }
function ui() {
  const pending = [], timers = new Map(), confirmations = []
  let sequence = 0, mode = 'ok', defer
  const sandbox = { mixin_methods: {},
    $app: { invoke: (name, payload, callback) => pending.push({ name, payload, callback }) },
    setTimeout: (callback, ms) => { timers.set(++sequence, { callback, ms }); return sequence },
    clearTimeout: id => timers.delete(id),
    vant: { Toast() {}, Dialog: { close: () => confirmations.push('closed'), confirm: options => {
      confirmations.push(options.title)
      return mode === 'cancel' ? Promise.reject() : mode === 'defer' ? new Promise(resolve => { defer = resolve }) : Promise.resolve()
    } } }
  }
  vm.runInNewContext(read('vue_configs/js/components/configuration/AIServiceConfig.js') + '\nthis.options = AIServiceConfig', sandbox)
  const options = sandbox.options, page = options.data()
  Object.keys(options.methods).forEach(key => { page[key] = options.methods[key].bind(page) })
  Object.keys(options.computed).forEach(key => Object.defineProperty(page, key, { get: options.computed[key].bind(page) }))
  page.$root = {}; page.$store = { commit() {} }; page.accept(rules.toPublicView(base))
  return { page, options, pending, timers, confirmations, mode: value => { mode = value }, confirm: () => defer() }
}
async function uiTests() {
  let presetUi = ui(), presetPage = presetUi.page
  for (const preset of rules.getMetadata().presets) for (const alias of [preset.provider].concat(preset.aliases || [])) {
    presetPage.draft.baseUrl = ''
    const model = presetPage.draft.model, key = presetPage.secretInput
    presetPage.onProviderInput(' ' + alias.toUpperCase() + ' ')
    assert.strictEqual(presetPage.draft.baseUrl, preset.baseUrl)
    assert.strictEqual(presetPage.draft.model, model); assert.strictEqual(presetPage.secretInput, key)
    presetPage.draft.baseUrl = 'https://manual.test'
    presetPage.onProviderInput(alias); assert.strictEqual(presetPage.draft.baseUrl, 'https://manual.test')
  }
  presetPage.draft.provider = 'mimo'; presetPage.draft.model = 'handwritten'
  presetPage.choosePreset(); await tick()
  assert.strictEqual(presetPage.draft.baseUrl, 'https://api.xiaomimimo.com/v1')
  assert.strictEqual(presetPage.draft.model, 'handwritten')
  assert.strictEqual(presetUi.pending.length, 0)
  count++; console.log('PASS AI aliases输入补空及显式预设保留手填模型，零自动保存')
  let u = ui(), p = u.page, baseline = p.baseline
  const promise = p.diagnose('models'); await tick()
  assert.strictEqual(u.pending[0].name, 'listAIRequestModels'); assert.strictEqual(u.pending[0].payload.apiKey, undefined)
  assert.strictEqual([...u.timers.values()][0].ms, 40000)
  assert.strictEqual(await p.save(), false); assert.strictEqual(await p.reload(), false); p.reveal(); p.choosePreset()
  assert.strictEqual(u.pending.length, 1)
  assert.strictEqual(await p.diagnose('test'), false)
  const request = u.pending[0]
  request.callback({ success: true, data: { operationId: request.payload.operationId, kind: 'models', elapsedMs: 8, models: ['long-model'] } })
  assert.strictEqual(await promise, true); assert.strictEqual(p.baseline, baseline); assert.strictEqual(p.revision, 3); assert.strictEqual(p.ready, true)
  p.selectModel('long-model'); assert.strictEqual(p.draft.model, 'long-model'); assert.strictEqual(p.modelsCurrent, true)
  p.draft.baseUrl += '/other'; p.selectModel('long-model'); assert.strictEqual(p.modelsCurrent, false)
  count++; console.log('PASS UI 草稿/互斥/预算/列表/基线不推进')
  for (const kind of ['models', 'test']) {
    u = ui(); p = u.page; u.mode('cancel'); p.secretAction = 'replace'; p.secretInput = 'replacement'
    await p.diagnose(kind); assert.strictEqual(u.pending.length, 0)
    u = ui(); p = u.page; u.mode('cancel'); p.draft.baseUrl = 'http://local.test/v1'
    await p.diagnose(kind); assert.strictEqual(u.pending.length, 0)
  }
  u = ui(); p = u.page; u.mode('defer'); p.secretAction = 'replace'; p.secretInput = 'replacement'
  const confirming = p.diagnose('models'); p.draft.model = 'edited'; u.confirm(); await confirming; assert.strictEqual(u.pending.length, 0)
  count++; console.log('PASS UI 确认取消/确认中编辑零请求')
  u = ui(); p = u.page; p.draft.baseUrl = 'http://local.test/v1'; p.secretAction = 'replace'; p.secretInput = 'replacement'
  const http = p.diagnose('models'); await tick()
  assert.deepStrictEqual(u.confirmations, ['确认凭据归属', 'HTTP 明文风险'])
  assert.strictEqual(u.pending[0].payload.config.allowHttp, true); assert.strictEqual(p.draft.allowHttp, false)
  assert.strictEqual(u.pending[0].payload.apiKey, 'replacement'); p.cancelDiagnostic()
  assert.strictEqual(p.diagnosticBusy, true); u.pending[1].callback({ success: true, data: { cancelRequested: true } }); assert.strictEqual(p.diagnosticBusy, true)
  u.pending[0].callback({ success: true, data: { operationId: u.pending[0].payload.operationId, kind: 'models', models: ['stale'], elapsedMs: 1 } })
  await http; assert.strictEqual(p.models.length, 0); assert.strictEqual(p.diagnosticBusy, false)
  count++; console.log('PASS UI 本次 HTTP 快照/取消回执不冒充终态')
  for (const change of ['edit', 'revision', 'destroy', 'leave']) {
    u = ui(); p = u.page
    const operation = p.diagnose('test'); await tick(); const r = u.pending[0]
    if (change === 'edit') p.draft.model = 'new-model'
    if (change === 'revision') p.revision++
    if (change === 'destroy') u.options.beforeDestroy.call(p)
    if (change === 'leave') assert.strictEqual(await p.confirmLeave(), true)
    r.callback({ success: true, data: { operationId: r.payload.operationId, kind: 'test', valid: true, elapsedMs: 1 } })
    await operation; assert.ok(!p.diagnosticMessage.includes('验证成功')); assert.strictEqual(p.uncertain, false)
    r.callback({ success: true, data: { operationId: r.payload.operationId, kind: 'test', valid: true, elapsedMs: 1 } })
  }
  count++; console.log('PASS UI 编辑/revision/销毁/离页/重复晚包隔离')
  u = ui(); p = u.page; p.draft.timeoutSeconds = 300
  const timed = p.diagnose('test'); await tick()
  assert.strictEqual([...u.timers.values()][0].ms, 310000)
  ;[...u.timers.values()][0].callback(); await timed
  assert.strictEqual(p.uncertain, false); assert.strictEqual(p.diagnosticBusy, false); assert.ok(p.diagnosticMessage.includes('原生结束状态未确认'))
  assert.ok(u.pending.every(r => !/save|reveal|loadAI/.test(r.name)))
  count++; console.log('PASS UI 300秒等待/超时不设置保存 uncertain/零写入显隐')
  for (const phase of ['credential', 'http']) {
    for (const ending of ['cancel', 'destroy', 'leave']) {
      u = ui(); p = u.page; u.mode('defer')
      if (phase === 'credential') { p.secretAction = 'replace'; p.secretInput = 'replacement' }
      else { p.draft.baseUrl = 'http://local.test/v1'; p.hasApiKey = false }
      const waiting = p.diagnose('models'); await tick()
      if (ending === 'destroy') u.options.beforeDestroy.call(p)
      else if (ending === 'leave') { const permission = p.confirmLeave(); p.cancelLeave(); await permission }
      else p.cancelDiagnostic()
      assert.strictEqual(await waiting, false)
      assert.ok(u.confirmations.includes('closed')); assert.strictEqual(u.pending.length, 0)
      assert.strictEqual(u.timers.size, 0)
      u.confirm(); await tick(); assert.strictEqual(u.pending.length, 0)
      count++; console.log('PASS UI 确认等待终止 ' + phase + '/' + ending)
    }
  }
  u = ui(); p = u.page
  const old = p.diagnose('models'); await tick(); const oldRequest = u.pending[0]
  ;[...u.timers.values()][0].callback(); await old
  const next = p.diagnose('test'); await tick(); const nextRequest = u.pending.find(r => r.name === 'testAIRequestConfig')
  oldRequest.callback({ success: true, data: { operationId: oldRequest.payload.operationId, kind: 'models', models: ['late'], elapsedMs: 1 } })
  await tick(); assert.strictEqual(p.diagnosticBusy, true); assert.strictEqual(p.models.length, 0)
  nextRequest.callback({ success: true, data: { operationId: nextRequest.payload.operationId, kind: 'test', valid: true, elapsedMs: 1 } })
  assert.strictEqual(await next, true); assert.strictEqual(p.diagnosticBusy, false)
  count++; console.log('PASS UI 旧watchdog晚包不能释放新诊断或覆盖列表')
  assert.ok(/data-config-anchor="cfg-ai-service-reload"/.test(u.options.template))
  count++; console.log('PASS UI 重载搜索锚点指向常驻可见操作分组')
}
uiTests().then(() => console.log('Forest AI 诊断离线回归通过：' + count + ' 项；无 DOM/Android/真实网络验证')).catch(error => { console.error(error); process.exitCode = 1 })
