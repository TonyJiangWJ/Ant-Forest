// 完整真实模块与页面方法离线执行；禁止设备和真实网络。
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const zlib = require('zlib')
const settings = require('../../lib/agent/Settings.js')
const metadata = require('../../lib/agent/model/ProviderMetadata.js')
const diagnostics = require('../../lib/agent/model/ConfigDiagnostics.js')
const vision = require('../../lib/agent/model/VisionClient.js')
const root = path.resolve(__dirname, '../..')
const read = p => fs.readFileSync(path.join(root, p), 'utf8')
const clone = x => JSON.parse(JSON.stringify(x))
let count = 0
function test(name, fn) { fn(); count++; console.log('PASS ' + name) }
function fixture(options = {}) {
  let record = settings.resolve(options.record), now = 0, seq = 0, locked = false
  const replies = [], requests = [], work = []
  record.brain.apiKey = 'brain-private-key'; record.vision.apiKey = 'vision-private-key'
  const deps = Object.assign({
    loadSettings: () => clone(record), randomToken: () => 'opaque-' + (++seq),
    lock: { lock() { assert(!locked); locked = true }, unlock() { locked = false } },
    clock: () => now, startThread: fn => options.delayed ? work.push(fn) : fn(),
    postMessage: response => { assert(!locked); replies.push(response) },
    modelsTransport: (request, budget, token) => {
      assert(!locked); requests.push({ request, budget, token }); now += 3
      return { status: 200, text: JSON.stringify({ data: [{ id: 'm1' }, { id: ' m1 ' }, { id: 'brain-private-key' }, { id: 'bad\n' }] }) }
    },
    chatTransport: (request, budget, token) => {
      requests.push({ request, budget, token }); now += 4
      return { status: 200, text: JSON.stringify({ choices: [{ message: { content: 'private-response' } }] }) }
    }
  }, options.deps)
  const service = diagnostics.create(deps)
  service.load({}, 'load')
  let publicData = replies.at(-1).data.data
  function payload(role = 'brain', changes = {}) {
    const config = clone(record[role]); delete config.apiKey; delete config.enabled
    return Object.assign({ operationId: 'operation-' + (++seq), role, sourceToken: publicData.roles[role].sourceToken,
      config, apiKeyAction: 'keep', credentialConfirmed: false, allowHttp: false }, changes)
  }
  function run(p = payload(), kind = 'models') { service.run(kind, p, 'run'); return replies.at(-1).data }
  return { service, payload, run, record, replies, requests, work, publicData, advance: ms => { now += ms } }
}
function fail(f, p, code, kind) {
  const result = f.run(p, kind)
  assert.equal(result.success, false); assert.equal(result.error.code, code)
  assert(!JSON.stringify(result).includes('private-key')); assert.equal(f.requests.length, 0)
}
test('新默认、任意provider、明确旧值保留、独立深复制', () => {
  const s = settings.resolve(); assert.equal(s.brain.model, 'deepseek-flash')
  assert.equal(s.vision.baseUrl, 'https://open.bigmodel.cn/api/paas/v4'); assert.equal(s.brain.apiKey, '')
  const old = settings.resolve({ brain: { model: 'deepseek-chat' }, vision: { baseUrl: '' } })
  assert.equal(old.brain.model, 'deepseek-chat'); assert.equal(old.vision.baseUrl, '')
  const custom = settings.resolve({ brain: { provider: 'My Gateway' }, vision: { provider: 'ChatGLM' } })
  assert.equal(custom.brain.baseUrl, ''); assert.equal(custom.vision.model, '')
  assert.equal(metadata.adapter('vision', 'ChatGLM'), 'openai_chat_completions')
  assert.equal(metadata.adapter('vision', 'bigmodel'), 'bigmodel')
  const a = metadata.getMetadata(); a.presets[0].model = 'mutated'
  assert.equal(metadata.getMetadata().presets[0].model, '')
  for (const provider of ['', ' ', null, 2, 'bad\n']) assert.throws(() => settings.resolve({ brain: { provider } }))
  assert.throws(() => settings.resolve({ vision: { providerOptions: { nested: { headers: {} } } } }))
})
test('来源不含Key、GET路径与独立角色凭据、models空model可用', () => {
  const f = fixture(); assert(!JSON.stringify(f.publicData).includes('private-key'))
  const p = f.payload(); p.config.model = ''
  const result = f.run(p); assert.deepEqual(result.data.models, ['m1']); assert.equal(result.data.elapsedMs, 3)
  assert.equal(f.requests[0].request.url, 'https://api.deepseek.com/models')
  assert.equal(f.requests[0].request.headers.Authorization, 'Bearer brain-private-key')
  assert.equal(f.requests[0].request.payload, undefined)
  f.run(f.payload('vision')); assert.equal(f.requests[1].request.headers.Authorization, 'Bearer vision-private-key')
})
for (const field of ['apiKey', 'model', 'provider', 'baseUrl', 'temperature', 'providerOptions']) test('完整来源陈旧 ' + field, () => {
  const f = fixture(), p = f.payload()
  f.record.brain[field] = field === 'temperature' ? 0.6 : field === 'providerOptions' ? { x: 1 } : 'changed'
  fail(f, p, 'AGENT_DIAGNOSTIC_SOURCE_STALE')
})
test('跨角色token、重载失效、keep不可确认转投', () => {
  let f = fixture(), p = f.payload(); p.sourceToken = f.publicData.roles.vision.sourceToken
  fail(f, p, 'AGENT_DIAGNOSTIC_SOURCE_STALE')
  f = fixture(); p = f.payload(); f.service.load({}, 'reload'); fail(f, p, 'AGENT_DIAGNOSTIC_SOURCE_STALE')
  f = fixture(); p = f.payload(); p.config.baseUrl = 'https://other.test/v1'; p.credentialConfirmed = true
  fail(f, p, 'AGENT_DIAGNOSTIC_KEY_SCOPE')
})
test('replace逐次确认、clear零网络、未知字段拒绝', () => {
  let f = fixture(), p = f.payload('brain', { apiKeyAction: 'replace', apiKey: 'replacement' })
  fail(f, p, 'AGENT_DIAGNOSTIC_CONFIRM')
  p.credentialConfirmed = true; p.config.baseUrl = 'https://new.test/gateway'
  assert(f.run(p).success); assert.equal(f.requests[0].request.headers.Authorization, 'Bearer replacement')
  f = fixture(); fail(f, f.payload('brain', { apiKeyAction: 'clear' }), 'AGENT_DIAGNOSTIC_DISABLED')
  for (const field of ['apiKey', 'headers', 'enabled', 'protocol']) {
    f = fixture(); p = f.payload(); p.config[field] = 'invalid'; fail(f, p, 'AGENT_CONFIG_INVALID')
  }
})
for (const url of ['https://x.test/chat/completions', 'https://user@x.test', 'https://x.test?q=1', 'https://x.test#frag', 'http://x.test']) test('纯URL安全拒绝 ' + url, () => {
  const f = fixture(), p = f.payload('brain', { apiKeyAction: 'replace', apiKey: 'new-key', credentialConfirmed: true })
  p.config.baseUrl = url; fail(f, p, 'AGENT_CONFIG_INVALID')
})
test('脑短测真实Provider、参数、预算、无正文返回', () => {
  const f = fixture(); const result = f.run(f.payload(), 'test')
  assert(result.success); assert(result.data.valid); assert(!JSON.stringify(result).includes('private-response'))
  assert.equal(f.requests[0].budget, 30000); assert.equal(f.requests[0].request.payload.messages[0].content, 'Reply with OK.')
  assert.equal(f.requests[0].request.payload.model, 'deepseek-flash')
})
test('脑短测拒绝畸形envelope、伪choices/message/content、error及空回复并释放槽位', () => {
  const invalid = [null, 'OK', [], {}, { choices: { 0: { message: { content: 'OK' } } } },
    { choices: [] }, { choices: 'OK' }, { choices: [null] }, { choices: [{ message: 'OK' }] },
    { choices: [{ message: { content: { text: 'OK' } } }] },
    { choices: [{ message: { content: [{ type: 'text', text: 'OK' }] } }] },
    { choices: [{ message: { content: '' } }] }, { choices: [{ message: { content: '  ' } }] },
    { choices: [{ message: { reasoning_content: 'OK' } }] },
    { error: { message: 'private-response' }, choices: [{ message: { content: 'OK' } }] }]
  for (const body of invalid) {
    let closes = 0, reads = 0, requests = 0
    const f = fixture({ deps: { chatTransport: () => { requests++; return { status: 200,
      get text() { reads++; return JSON.stringify(body) }, close() { closes++ } } } } })
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = f.run(f.payload(), 'test')
      assert.equal(result.success, false, JSON.stringify(body)); assert.equal(result.error.code, 'AGENT_RESPONSE_INVALID')
      assert(!JSON.stringify(result).includes('private-response'))
    }
    assert.equal(requests, 2); assert.equal(reads, 2); assert.equal(closes, 2)
  }
})
test('脑短测接受真实非空文本而非仅字面OK', () => {
  const f = fixture({ deps: { chatTransport: () => ({ status: 200,
    text: JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'A valid response.' } }] }) }) } })
  assert.equal(f.run(f.payload(), 'test').data.valid, true)
})
for (const status of [401, 403, 404, 405, 429, 500]) test('models HTTP ' + status, () => {
  const f = fixture({ deps: { modelsTransport: () => ({ status, text: '{}' }) } })
  const r = f.run(); assert(!r.success); assert.equal(r.error.httpStatus, status)
})
test('空列表、无效结构、限额、读取和关闭失败安全释放', () => {
  for (const text of ['{"data":[]}', '{}', 'invalid', JSON.stringify({ data: Array(501).fill({ id: 'x' }) }), JSON.stringify({ data: [{ id: 'x'.repeat(257) }] })]) {
    const f = fixture({ deps: { modelsTransport: () => ({ status: 200, text }) } }), r = f.run()
    if (text === '{"data":[]}') assert.deepEqual(r.data.models, []); else assert(!r.success)
  }
  for (const mode of ['read', 'close']) {
    let closes = 0
    const f = fixture({ deps: { modelsTransport: () => ({ status: 200, get text() { if (mode === 'read') throw Error('private-key'); return '{"data":[]}' }, close() { closes++; if (mode === 'close') throw Error('private-key') } }) } })
    assert(!f.run().success); assert.equal(closes, 1); assert(!JSON.stringify(f.replies).includes('private-key'))
    assert(!f.run().success) // 槽位已释放，不是BUSY
    assert.notEqual(f.replies.at(-1).data.error.code, 'AGENT_DIAGNOSTIC_BUSY')
  }
})
test('登记先于线程、BUSY、角色取消、call.cancel、终态一次', () => {
  const f = fixture({ delayed: true }), p = f.payload()
  f.run(p); const second = f.payload('vision'); assert.equal(f.run(second).error.code, 'AGENT_DIAGNOSTIC_BUSY')
  f.service.cancel({ operationId: p.operationId, role: 'vision' }, 'cancel'); assert(!f.replies.at(-1).data.data.cancelRequested)
  f.service.cancel({ operationId: p.operationId, role: 'brain' }, 'cancel'); assert(f.replies.at(-1).data.data.cancelRequested)
  f.work.shift()(); assert.equal(f.replies.at(-1).data.error.code, 'AGENT_CANCELLED'); assert.equal(f.requests.length, 0)
  let calls = 0
  let live
  live = fixture({ deps: { modelsTransport: (request, budget, token) => {
    token.call = { cancel() { calls++ } }
    live.service.cancel({ operationId: live.current.operationId, role: 'brain' }, 'cancel')
    return { status: 200, text: '{"data":[]}' }
  } } })
  live.current = live.payload(); assert.equal(live.run(live.current).error.code, 'AGENT_CANCELLED'); assert.equal(calls, 1)
})
test('慢来源读取及视觉builder计入剩余总预算', () => {
  for (const kind of ['models', 'test']) {
    let f, reads = 0
    f = fixture({ deps: { loadSettings: () => {
      reads++; if (f) f.advance(1000)
      const record = settings.resolve(); record.brain.apiKey = 'brain-private-key'; record.vision.apiKey = 'vision-private-key'
      return record
    } } })
    assert(f.run(f.payload(), kind).success); assert.equal(f.requests[0].budget, 28000)
    let g
    g = fixture({ deps: { loadSettings: () => {
      if (g) g.advance(16000)
      const record = settings.resolve(); record.brain.apiKey = 'brain-private-key'; record.vision.apiKey = 'vision-private-key'
      return record
    } } })
    assert.equal(g.run(g.payload(), kind).error.code, 'AGENT_TIMEOUT'); assert.equal(g.requests.length, 0)
  }
  let visual, calls = 0
  const real = legacyUtil()
  visual = fixture({ deps: { visionUtil: { buildRequestBody: (...args) => { visual.advance(30000); return real.buildRequestBody(...args) } },
    visionTransport: () => { calls++; return { status: 200, text: '{}' } } } })
  assert.equal(visual.run(visual.payload('vision'), 'test').error.code, 'AGENT_TIMEOUT'); assert.equal(calls, 0)
})
test('总预算耗尽、线程失败与来源读取失败固定安全错误', () => {
  let f
  f = fixture({ deps: { modelsTransport: () => { f.advance(30001); return { status: 200, text: '{"data":[]}' } } } })
  assert.equal(f.run().error.code, 'AGENT_TIMEOUT')
  f = fixture({ deps: { startThread: () => { throw Error('private-key') } } }); assert.equal(f.run().error.code, 'AGENT_DIAGNOSTIC_UNAVAILABLE')
  f = fixture(); f.record.brain.apiKey = null; assert(!f.run().success)
})
test('真实config_ex整对象加密/解密/回读入口，缺记录零写入与旧值保留', () => {
  const source = read('config_ex.js')
  const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)))
  let stored, writes = 0
  const sandbox = { agentSettingsRules: { resolve: value => settings.resolve(value === undefined ? undefined : clone(value)) },
    aiConfigRules: require('../../lib/AIRequestConfig.js'), config: {}, CONFIG_STORAGE_NAME: 'isolated', aesKey: 'offline',
    agentSettingsPrefix: 'AGENT_SETTINGS_V1:', securityFields: ['agent_settings'],
    AesUtil: { encrypt: text => Buffer.from(text).toString('base64'), decrypt: text => Buffer.from(text, 'base64').toString() },
    storages: { create: () => ({ get: () => stored, put: (key, value) => { writes++; stored = value } }) } }
  vm.runInNewContext(section('  function agentStorageError ()', '  // AI 记录读改写共用文件锁') +
    section('  function encodeConfigValue (', '  function readAIRecordLocked ()') +
    section('  function decodeAgentSettings (', '\n\n\n}'), sandbox)
  assert.equal(sandbox.reloadAgentSettings().brain.model, 'deepseek-flash'); assert.equal(writes, 0)
  const record = settings.resolve({ brain: { provider: 'My Gateway', baseUrl: 'https://custom.test/prefix', model: 'deepseek-chat', apiKey: 'brain-kept' },
    vision: { baseUrl: '', model: 'autoglm-phone', apiKey: 'vision-kept' } })
  assert.deepEqual(clone(sandbox.writeAgentSettings(record)), record); assert.equal(writes, 1)
  assert(stored.startsWith('AGENT_SETTINGS_V1:')); assert(!stored.includes('brain-kept'))
  assert.deepEqual(clone(sandbox.reloadAgentSettings()), record); assert.equal(writes, 1)
  sandbox.reloadAgentSettings(); assert.equal(writes, 1)
  // AES边界为替身；这里只验证真实编码/存储入口，不宣称宿主加密已测。
})

let forbiddenCalls = 0
const forbidden = () => { forbiddenCalls++; throw Error('Forbidden device access') }
global.images = { toBase64: forbidden, clip: forbidden, captureScreen: forbidden }
global.captureScreen = forbidden
global.requestScreenCapture = forbidden
test('脑拒绝2xx error envelope；视觉低于5秒预算合法而脑不扩宽参数', () => {
  const f = fixture({ deps: { chatTransport: () => ({ status: 200, text: '{"error":{},"choices":[{"message":{"content":"not success"}}]}' }) } })
  assert.equal(f.run(f.payload(), 'test').error.code, 'AGENT_RESPONSE_INVALID')
  const brain = fixture(); const p = brain.payload(); p.config.timeoutSeconds = 1
  fail(brain, p, 'AGENT_CONFIG_INVALID', 'test')
  const visual = fixture({ deps: { visionUtil: legacyUtil(), visionTransport: (req, ms) => {
    assert(ms <= 1000); return { status: 200, text: '{"choices":[{"message":{"content":"valid"}}]}' }
  } } })
  const v = visual.payload('vision'); v.config.timeoutSeconds = 1; assert(visual.run(v, 'test').success)
})

function legacyUtil() {
  const sandbox = { module: { exports: {} }, runtime: {}, global: {}, require: name => {
    if (name === '../config.js') return () => ({ config: { chatglm_api_key: 'DO-NOT-USE' } })
    if (name === './SingletonRequirer.js') return () => () => ({ debugInfo() {}, warnInfo() {}, errorInfo() {} })
    if (name === './agent/model/VisionClient.js') return vision
    throw Error('Unexpected dependency ' + name)
  } }
  vm.runInNewContext(read('lib/BigModelVisionUtil.js'), sandbox)
  return sandbox.module.exports
}
for (const provider of ['bigmodel', 'ChatGLM', 'openai_compatible', 'custom']) test('真实视觉适配器固定PNG与非坐标文本 ' + provider, () => {
  const util = legacyUtil(), requests = [], record = settings.resolve({ vision: { provider, baseUrl: provider === 'bigmodel' ? '' : 'https://vision.test/v4', model: 'vision-model' } })
  let closes = 0
  const f = fixture({ record, deps: { visionUtil: util, visionTransport: (request, ms, token) => {
    requests.push(request); assert(ms <= 30000); assert(token)
    return { status: 200, text: '{"choices":[{"message":{"content":"a blue square"}}]}', close() { closes++ } }
  } } })
  const result = f.run(f.payload('vision'), 'test'); assert(result.success); assert.equal(closes, 1)
  const req = requests[0], msg = req.payload.messages.at(-1), url = msg.content[0].image_url.url
  assert.equal(req.headers.Authorization, 'Bearer vision-private-key'); assert(url.startsWith('data:image/png;base64,'))
  const png = Buffer.from(url.split(',')[1], 'base64')
  assert.equal(png.subarray(1, 4).toString(), 'PNG'); assert.equal(png.readUInt32BE(16), 64); assert.equal(png.readUInt32BE(20), 64)
  const length = png.readUInt32BE(33); assert.equal(zlib.inflateSync(png.subarray(41, 41 + length)).length, 64 * (64 * 3 + 1))
  assert.equal(forbiddenCalls, 0)
  if (provider === 'bigmodel') assert.deepEqual(req.payload, clone(util.buildRequestBody(url.split(',')[1], 'Briefly describe this test image.', Object.assign({}, record.vision, { apiKey: 'vision-private-key' }))))
  else assert.equal(req.payload.messages.length, 1)
  assert(!JSON.stringify(result).includes('blue square')); assert(!JSON.stringify(result).includes('base64'))
})
for (const content of ['', {}, [{ type: 'text', text: {} }], [{ type: 'reasoning', text: 'not output' }], null]) test('视觉伪文本拒绝 ' + JSON.stringify(content), () => {
  for (const provider of ['bigmodel', 'custom']) {
    const f = fixture({ record: { vision: { provider, baseUrl: 'https://vision.test', model: 'm' } }, deps: {
      visionUtil: legacyUtil(), visionTransport: () => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content } }] }) })
    } })
    assert.equal(f.run(f.payload('vision'), 'test').error.code, 'AGENT_RESPONSE_INVALID')
  }
})
test('视觉error envelope与有效text block', () => {
  for (const provider of ['bigmodel', 'custom']) for (const error of [true, false]) {
    const f = fixture({ record: { vision: { provider, baseUrl: 'https://vision.test', model: 'm' } }, deps: {
      visionUtil: legacyUtil(), visionTransport: () => ({ status: 200, text: JSON.stringify({ error: error ? {} : undefined, choices: [{ message: { content: [{ type: 'text', text: 'valid' }] } }] }) })
    } })
    assert.equal(f.run(f.payload('vision'), 'test').success, !error)
  }
})
for (const provider of ['bigmodel', 'custom']) test('视觉真实入口取消绑定call ' + provider, () => {
  let f, p, cancelled = 0, closed = 0
  f = fixture({ record: { vision: { provider, baseUrl: 'https://vision.test', model: 'm' } }, deps: {
    visionUtil: legacyUtil(), visionTransport: (req, ms, token) => {
      token.call = { cancel() { cancelled++ } }
      f.service.cancel({ operationId: p.operationId, role: 'vision' }, 'cancel')
      return { status: 200, text: '{"choices":[{"message":{"content":"late"}}]}', close() { closed++ } }
    }
  } })
  p = f.payload('vision'); assert.equal(f.run(p, 'test').error.code, 'AGENT_CANCELLED')
  assert.equal(cancelled, 1); assert.equal(closed, 1); assert.equal(forbiddenCalls, 0)
})
test('任意provider经真实BrainClient运行，来源二次读取变更零网络', () => {
  const BrainClient = require('../../lib/agent/model/BrainClient.js')
  let sent
  const client = new BrainClient.BrainClient({ settings: { enabled: true, brain: { enabled: true, provider: 'My Gateway',
    baseUrl: 'https://brain.test/prefix', model: 'custom-model', apiKey: 'brain-only' } }, dependencies: {
    transport: req => { sent = req; return { status: 200, text: '{"choices":[{"message":{"content":"valid"}}]}' } }
  } })
  assert.equal(client.chat([{ role: 'user', content: 'hello' }], { enabled: true }).content, 'valid')
  assert.equal(sent.url, 'https://brain.test/prefix/chat/completions'); assert.equal(sent.headers.Authorization, 'Bearer brain-only')
  let f, reads = 0
  f = fixture({ deps: { loadSettings: () => { reads++; const record = settings.resolve(); record.brain.apiKey = reads > 2 ? 'changed' : 'brain-private-key'; record.vision.apiKey = 'vision-private-key'; return record } } })
  fail(f, f.payload(), 'AGENT_DIAGNOSTIC_SOURCE_STALE')
})

// 原生边界替身执行真实 GET / POST，证明代码清理路径而非Android行为。
for (const method of ['GET', 'POST']) for (const mode of ['modern', 'legacy', 'cancel-before-execute', 'timer-timeout', 'read-failure', 'close-failure']) test('真实传输边界 ' + method + '/' + mode, () => {
  let reads = 0, closes = 0, executes = 0, cancels = 0, timerCancels = 0, purges = 0, now = 0, task, service
  const options = {}, replies = [], headers = {}
  const record = settings.resolve(); record.brain.apiKey = 'native-private-key'
  const call = { cancel() { cancels++ }, execute() {
    executes++
    if (mode === 'timer-timeout') { now = 30001; task.run(); throw Error('private-key') }
    return { code: () => 200, header: () => null, body: () => ({ string() {
      reads++; if (mode === 'read-failure') throw Error('private-key')
      return method === 'GET' ? '{"data":[{"id":"native-model"}]}' : '{"choices":[{"message":{"content":"OK"}}]}'
    } }), close() { closes++; if (mode === 'close-failure') throw Error('private-key') } }
  } }
  function ClientBuilder() {}
  for (const key of ['connectTimeout', 'readTimeout', 'writeTimeout', 'followRedirects', 'followSslRedirects', 'retryOnConnectionFailure']) ClientBuilder.prototype[key] = function (value) { options[key] = value; return this }
  ClientBuilder.prototype.callTimeout = function () { if (mode !== 'modern') throw Error('old') }
  ClientBuilder.prototype.build = () => ({ newCall: () => {
    if (mode === 'cancel-before-execute') service.cancel({ operationId: 'native-1', role: 'brain' }, 'cancel')
    return call
  } })
  function RequestBuilder() {}
  RequestBuilder.prototype.url = function (url) { options.url = url; return this }
  RequestBuilder.prototype.get = function () { options.method = 'GET'; return this }
  RequestBuilder.prototype.post = function () { options.method = 'POST'; return this }
  RequestBuilder.prototype.addHeader = function (key, value) { headers[key] = value; return this }
  RequestBuilder.prototype.build = function () { return this }
  function Timer() {}
  Timer.prototype.schedule = t => { task = t }; Timer.prototype.cancel = () => timerCancels++; Timer.prototype.purge = () => purges++
  const packages = { okhttp3: { OkHttpClient: { Builder: ClientBuilder }, Request: { Builder: RequestBuilder },
    MediaType: { parse: value => value }, RequestBody: { create: () => ({}) } } }
  const javaMock = { util: { concurrent: { TimeUnit: { MILLISECONDS: 1 }, locks: { ReentrantLock: function () { return { lock() {}, unlock() {} } } } }, Timer, TimerTask: function () {} } }
  const providerSandbox = { module: { exports: {} }, Packages: packages, java: javaMock, JavaAdapter: function (type, methods) { return methods },
    require: name => name.includes('AIRequestConfig') ? require('../../lib/AIRequestConfig.js') : require('../../lib/agent/storage/Redaction.js') }
  vm.runInNewContext(read('lib/agent/model/OpenAIProvider.js'), providerSandbox)
  const sandbox = { module: { exports: {} }, Packages: packages, java: javaMock, JavaAdapter: providerSandbox.JavaAdapter,
    require: name => name === './OpenAIProvider.js' ? providerSandbox.module.exports
      : name === '../Settings.js' ? { resolve: value => settings.resolve(clone(value)) } : name === './ProviderMetadata.js' ? metadata
        : name === '../../AIRequestConfig.js' ? require('../../lib/AIRequestConfig.js') : vision }
  vm.runInNewContext(read('lib/agent/model/ConfigDiagnostics.js'), sandbox)
  service = sandbox.module.exports.create({ loadSettings: () => record, randomToken: () => 'native-source',
    clock: () => now, startThread: fn => fn(), postMessage: reply => replies.push(reply) })
  service.load({}, 'load')
  const config = clone(record.brain); delete config.apiKey; delete config.enabled
  service.run(method === 'GET' ? 'models' : 'test', { operationId: 'native-1', role: 'brain', sourceToken: replies[0].data.data.roles.brain.sourceToken,
    config, apiKeyAction: 'keep', credentialConfirmed: false, allowHttp: false }, 'native')
  const result = replies.find(reply => reply.callbackId === 'native').data
  for (const key of ['followRedirects', 'followSslRedirects', 'retryOnConnectionFailure']) assert.equal(options[key], false)
  assert.equal(headers.Authorization, 'Bearer native-private-key')
  if (mode === 'cancel-before-execute') { assert.equal(executes, 0); assert.equal(result.error.code, 'AGENT_CANCELLED') }
  else if (mode === 'timer-timeout') { assert.equal(cancels, 1); assert.equal(result.error.code, 'AGENT_TIMEOUT') }
  else { assert.equal(reads, 1); assert.equal(closes, 1); assert.equal(result.success, mode === 'modern' || mode === 'legacy') }
  if (mode !== 'modern' && mode !== 'cancel-before-execute') { assert.equal(timerCancels, 1); assert.equal(purges, 1) }
  assert(!JSON.stringify(result).includes('private-key'))
})


console.log('Agent 模型服务原生离线回归通过：' + count + ' 项；未验证 DOM/设备/真实网络')
async function uiTests() {
  const pending = [], timers = new Map(), confirmations = []; let seq = 0
  const sandbox = { mixin_methods: {}, $app: { invoke: (name, payload, callback) => pending.push({ name, payload, callback }) },
    setTimeout: (callback, ms) => { timers.set(++seq, { callback, ms }); return seq }, clearTimeout: id => timers.delete(id),
    vant: { Dialog: { confirm: () => new Promise((resolve, reject) => confirmations.push({ resolve, reject })), close() {} } } }
  const common = read('vue_configs/js/components/common.js')
  vm.runInNewContext(common.slice(common.indexOf('let mixin_explicit_leave ='), common.indexOf("Vue.component('config-leave-dialog'")) +
    '\nthis.mixin_explicit_leave = mixin_explicit_leave', sandbox)
  vm.runInNewContext(read('vue_configs/js/components/configuration/AgentConfig.js') + '\nthis.component = AgentConfig', sandbox)
  const component = sandbox.component, page = Object.assign(component.data(), sandbox.mixin_explicit_leave.data())
  Object.keys(sandbox.mixin_explicit_leave.methods).forEach(k => { page[k] = sandbox.mixin_explicit_leave.methods[k].bind(page) })
  Object.keys(component.methods).forEach(k => { page[k] = component.methods[k].bind(page) })
  Object.defineProperty(page, 'dirty', { get: () => component.computed.dirty.call(page) })
  const publicSettings = clone(settings.resolve())
  delete publicSettings.brain.apiKey; delete publicSettings.vision.apiKey
  page.$el = {}; page.onConfigLoad({ agent_settings: publicSettings })
  function take(name) { const i = pending.findIndex(r => r.name === name); assert(i >= 0, name); return pending.splice(i, 1)[0] }
  function sourceReply(request) {
    const roles = {}; for (const role of ['brain', 'vision']) roles[role] = { config: clone(page.configs.agent_settings[role]), sourceToken: role + '-source', hasApiKey: true }
    request.callback({ success: true, data: { presets: metadata.getMetadata().presets, roles } })
  }
  sourceReply(take('loadAgentModelConfigMetadata'))
  for (const role of ['brain', 'vision']) for (const preset of metadata.getMetadata().presets) for (const alias of [preset.provider].concat(preset.aliases || [])) {
    page.configs.agent_settings[role].baseUrl = ''
    const model = page.configs.agent_settings[role].model
    page.onProviderInput(role, ' ' + alias.toUpperCase() + ' ')
    assert.equal(page.configs.agent_settings[role].baseUrl, preset.baseUrl)
    assert.equal(page.configs.agent_settings[role].model, model)
    page.configs.agent_settings[role].baseUrl = 'https://manual.test'
    page.onProviderInput(role, alias); assert.equal(page.configs.agent_settings[role].baseUrl, 'https://manual.test')
  }
  page.configs.agent_settings.brain.provider = 'deepseek'
  page.configs.agent_settings.brain.baseUrl = 'https://manual.test'
  let presetWait = page.applyPreset('brain'); confirmations.shift().resolve(); assert(await presetWait)
  assert.equal(page.configs.agent_settings.brain.baseUrl, 'https://api.deepseek.com')
  assert.equal(page.configs.agent_settings.vision.baseUrl, 'https://manual.test')
  page.configs.agent_settings.vision.baseUrl = 'https://open.bigmodel.cn/api/paas/v4'
  presetWait = page.applyPreset('brain'); page.cancelDiagnostic(); assert.equal(await presetWait, false); confirmations.shift().resolve()
  page.configs.agent_settings.brain.baseUrl = ''
  page.onProviderInput('brain', ' MOONSHOT '); assert.equal(page.configs.agent_settings.brain.baseUrl, 'https://api.moonshot.cn/v1')
  page.onProviderInput('brain', 'deepseek'); assert.equal(page.configs.agent_settings.brain.baseUrl, 'https://api.moonshot.cn/v1')
  page.configs.agent_settings.brain.baseUrl = 'https://api.deepseek.com'
  for (const role of ['brain', 'vision']) for (const outcome of ['failed', 'cancelled', 'timeout', 'watchdog']) {
    const originalModel = page.configs.agent_settings[role].model
    let retest = page.diagnose(role, 'test'), sent = take('testAgentModelConfig')
    sent.callback({ success: true, data: { operationId: sent.payload.operationId, role, kind: 'test', valid: true, elapsedMs: 1 } })
    assert(await retest); assert(page.diagnosticMessage(role).includes('已获得有效非空回复'))
    page.configs.agent_settings[role].model += '-edited'
    assert.equal(page.diagnosticMessage(role), '配置已变化，请重新测试')
    retest = page.diagnose(role, 'test'); sent = take('testAgentModelConfig')
    assert.equal(page.diagnosticRoles[role].resultSnapshot, '')
    assert(page.diagnosticMessage(role).includes('诊断中'))
    if (outcome === 'watchdog') {
      ;[...timers.values()][0].callback(); take('cancelAgentModelDiagnostic')
    } else {
      if (outcome === 'cancelled') {
        page.cancelDiagnostic(); take('cancelAgentModelDiagnostic')
        assert(page.diagnosticBusy); assert(page.diagnosticMessage(role).includes('正在取消'))
      }
      sent.callback({ success: false, error: { operationId: sent.payload.operationId, role,
        code: outcome === 'failed' ? 'AGENT_AUTH_FAILED' : outcome === 'timeout' ? 'AGENT_TIMEOUT' : 'AGENT_CANCELLED' } })
    }
    assert.equal(await retest, false); assert(!page.diagnosticBusy); assert(!page.uncertain); assert.equal(timers.size, 0)
    assert.equal(page.diagnosticMessage(role), outcome === 'failed' ? '认证失败，请检查当前角色 Key'
      : outcome === 'timeout' ? '诊断超时' : outcome === 'watchdog' ? '原生结束状态未确认，请稍后重试或重载' : '诊断已取消；远端仍可能计费')
    page.configs.agent_settings[role].model = originalModel
    count++; console.log('PASS UI 成功→编辑→重测 ' + role + ' ' + outcome)
  }
  let promise = page.diagnose('brain', 'models'), request = take('listAgentModelModels')
  assert(page.diagnosticBusy); assert.equal(await page.doSaveConfigs(), false); assert.equal(page.loadConfigs(), undefined)
  assert.equal([...timers.values()][0].ms, 40000)
  request.callback({ success: true, data: { operationId: request.payload.operationId, role: 'brain', kind: 'models', elapsedMs: 1, models: ['model-a'] } })
  assert(await promise); assert(page.selectModel('brain', 'model-a')); assert.equal(page.configs.agent_settings.vision.model, 'autoglm-phone')
  page.brainKey = 'new-key'; assert.equal(page.selectModel('brain', 'model-a'), false)
  promise = page.diagnose('brain', 'test'); assert(page.diagnosticBusy); page.cancelDiagnostic(); assert.equal(await promise, false)
  confirmations.shift().resolve(); await Promise.resolve(); assert(!pending.some(r => r.name === 'testAgentModelConfig'))
  promise = page.diagnose('brain', 'test'); confirmations.shift().resolve(); await Promise.resolve(); await Promise.resolve()
  request = take('testAgentModelConfig'); assert(request.payload.credentialConfirmed)
  page.cancelDiagnostic(); assert(page.diagnosticBusy)
  take('cancelAgentModelDiagnostic')
  request.callback({ success: false, error: { operationId: request.payload.operationId, role: 'brain', code: 'AGENT_CANCELLED' } })
  assert.equal(await promise, false); assert(!page.diagnosticBusy)
  page.brainKey = ''
  promise = page.diagnose('vision', 'test'); request = take('testAgentModelConfig')
  const timer = [...timers.values()][0]; timer.callback(); assert.equal(await promise, false); assert(!page.uncertain)
  take('cancelAgentModelDiagnostic')
  const next = page.diagnose('brain', 'test'), newer = take('testAgentModelConfig')
  request.callback({ success: true, data: { operationId: request.payload.operationId, role: 'vision', kind: 'test', valid: true, elapsedMs: 1 } })
  timer.callback(); assert(page.diagnosticBusy)
  page.configs.agent_settings.brain.model = 'edited'
  newer.callback({ success: true, data: { operationId: newer.payload.operationId, role: 'brain', kind: 'test', valid: true, elapsedMs: 2 } })
  assert.equal(await next, false); assert(page.diagnosticRoles.brain.message.includes('配置已变化'))
  // JSON 文本才是实际提交值；来源和保存基线不能沿用加载时的 options 对象。
  for (const role of ['brain', 'vision']) for (const concurrent of [false, true]) {
    page[role + 'OptionsText'] = '{"stop":["END"]}'
    page[role + 'Key'] = 'submitted-key'
    const saving = page.save(), submitted = take('saveConfigs')
    assert.deepEqual(clone(submitted.payload.agent_settings[role].providerOptions), { stop: ['END'] })
    if (concurrent) {
      page[role + 'OptionsText'] = '{"stop":["NEW"]}'
      page.configs.agent_settings[role].model = 'concurrent-model'
      page[role + 'Key'] = 'concurrent-key'
    }
    submitted.callback({ success: true }); assert(await saving)
    const refresh = take('loadAgentModelConfigMetadata'), roles = {}
    for (const r of ['brain', 'vision']) {
      const config = clone(submitted.payload.agent_settings[r]); delete config.apiKey
      roles[r] = { config, sourceToken: r + '-options-saved', hasApiKey: true }
    }
    refresh.callback({ success: true, data: { presets: metadata.getMetadata().presets, roles } })
    const baseline = JSON.parse(page.baseline)
    assert.deepEqual(baseline.settings[role].providerOptions, { stop: ['END'] })
    assert(!Object.prototype.hasOwnProperty.call(baseline.settings[role], 'apiKey'))
    assert.equal(baseline[role + 'Key'], '')
    for (const r of ['brain', 'vision']) assert.equal(page.diagnosticRoles[r].sourceToken, r + '-options-saved')
    assert.equal(page[role + 'OptionsText'], concurrent ? '{"stop":["NEW"]}' : '{"stop":["END"]}')
    assert.equal(page[role + 'Key'], concurrent ? 'concurrent-key' : '')
    if (concurrent) {
      assert.equal(page.configs.agent_settings[role].model, 'concurrent-model')
      assert.notEqual(page.snapshot(), page.baseline)
      page.restoreSavedDraft()
    } else {
      assert.deepEqual(clone(page.configs.agent_settings[role].providerOptions), { stop: ['END'] })
      assert.equal(page.snapshot(), page.baseline)
    }
    count++; console.log('PASS UI options保存来源/基线 ' + role + ' concurrent=' + concurrent)
  }
  // 并发编辑逐项撤销后应自然变 clean，不能靠 restoreSavedDraft 掩盖内部双重表示。
  for (const role of ['brain', 'vision']) for (const edit of ['model', 'options', 'invalid-options', 'options-model-key']) {
    page.onConfigLoad({ agent_settings: clone(publicSettings) })
    sourceReply(take('loadAgentModelConfigMetadata'))
    page[role + 'OptionsText'] = '{"stop":["END"]}'
    page[role + 'Key'] = 'submitted-key'
    const saving = page.save(), submitted = take('saveConfigs')
    const model = page.configs.agent_settings[role].model
    if (edit.includes('model')) page.configs.agent_settings[role].model = 'pending-model'
    if (edit.includes('options')) page[role + 'OptionsText'] = edit === 'invalid-options' ? '{' : '{"stop":["NEW"]}'
    if (edit.includes('key')) page[role + 'Key'] = 'pending-key'
    const pendingText = page[role + 'OptionsText']
    submitted.callback({ success: true }); assert(await saving)
    const refresh = take('loadAgentModelConfigMetadata'), roles = {}
    for (const r of ['brain', 'vision']) {
      const config = clone(submitted.payload.agent_settings[r]); delete config.apiKey
      roles[r] = { config, sourceToken: r + '-revert-saved', hasApiKey: true }
    }
    refresh.callback({ success: true, data: { presets: metadata.getMetadata().presets, roles } })
    assert.equal(page[role + 'OptionsText'], pendingText)
    assert.equal(page.configs.agent_settings[role].model, edit.includes('model') ? 'pending-model' : model)
    assert.equal(page[role + 'Key'], edit.includes('key') ? 'pending-key' : '')
    assert(page.dirty)
    const leave = page.confirmLeave(); assert(page.leaveDialog); page.cancelLeave(); assert.equal(await leave, false)
    if (edit === 'invalid-options') assert.throws(() => page.buildSettings())
    else assert.deepEqual(clone(page.buildSettings()[role].providerOptions), { stop: [edit.includes('options') ? 'NEW' : 'END'] })
    assert.deepEqual(clone(page.configs.agent_settings[role].providerOptions), { stop: ['END'] })
    // 仅撤销用户实际编辑的控件；不调用 restoreSavedDraft，也不重新保存。
    page.configs.agent_settings[role].model = model
    page[role + 'OptionsText'] = '{"stop":["END"]}'
    page[role + 'Key'] = ''
    assert.deepEqual(clone(page.buildSettings()), JSON.parse(page.baseline).settings)
    assert.equal(page.dirty, false)
    assert.equal(page.snapshot(), page.baseline)
    assert.equal(await page.confirmLeave(), true); assert.equal(page.leaveDialog, false)
    assert(!pending.some(r => r.name === 'saveConfigs'))
    count++; console.log('PASS UI options并发编辑撤销无假dirty ' + role + ' ' + edit)
  }
  // 保存刷新来源但保留提交后新编辑；来源失败不得继续keep旧token。
  page.brainKey = 'submitted-key'
  const savePromise = page.doSaveConfigs(); const saved = take('saveConfigs')
  page.brainKey = 'newer-key'; page.configs.agent_settings.brain.model = 'newer-model'
  saved.callback({ success: true }); await savePromise; assert.equal(page.brainKey, 'newer-key')
  const refresh = take('loadAgentModelConfigMetadata'), roles = {}
  for (const role of ['brain', 'vision']) { const config = clone(saved.payload.agent_settings[role]); delete config.apiKey; roles[role] = { config, sourceToken: role + '-saved', hasApiKey: true } }
  refresh.callback({ success: true, data: { presets: metadata.getMetadata().presets, roles } })
  assert.equal(page.configs.agent_settings.brain.model, 'newer-model'); assert.equal(page.diagnosticRoles.brain.sourceToken, 'brain-saved')
  page.brainKey = ''
  // HTTP确认期间取消必须真正结束Promise，迟到确认不能发包。
  page.configs.agent_settings.brain.baseUrl = 'http://example.test'
  promise = page.diagnose('brain', 'test'); page.cancelDiagnostic(); assert.equal(await promise, false)
  confirmations.shift().resolve(); await Promise.resolve(); assert(!pending.some(r => r.name === 'testAgentModelConfig'))
  promise = page.diagnose('vision', 'test'); request = take('testAgentModelConfig')
  component.beforeDestroy.call(page); assert.equal(await promise, false); assert(!timers.size)
  assert.equal(await page.doSaveConfigs(), false); assert.equal(pending.filter(r => r.name === 'saveConfigs').length, 0)
  request.callback({ success: true, data: {} }); assert(page.disposed)
  count++; console.log('PASS UI 真实方法：预设/角色隔离/确认取消/晚包/旧timer/离页保存')
}
function bridgeTest() {
  const replies = [], loads = [], services = [], config = { loadAgentSettings() { loads.push('agent'); return settings.resolve() }, loadAIRequestConfig() { throw Error('AI读取禁止') } }
  const sandbox = { module: { exports: {} }, runtime: {}, global: {}, require: name => {
    if (name === './SingletonRequirer.js') return () => () => ({ init() {} })
    if (name === '../lib/AlipayAccountManage.js') return {}
    if (name === '../config.js') return () => ({ config })
    if (name === './AIRequestConfig.js') return require('../../lib/AIRequestConfig.js')
    if (name === './agent/model/ConfigDiagnostics.js') return { create: deps => {
      const service = diagnostics.create(Object.assign({}, deps, { randomToken: () => 'bridge-token', lock: { lock() {}, unlock() {} }, clock: () => 0, startThread: fn => fn() }))
      services.push(service); return service
    } }
    if (name === '../lib/DateUtil.js') return () => 'offline'
    throw Error('Unexpected require ' + name)
  } }
  vm.runInNewContext(read('lib/ProjectBridgeHandler.js'), sandbox)
  const handler = {}; sandbox.module.exports(handler, r => replies.push(r)); assert.equal(services.length, 0)
  handler.loadAgentModelConfigMetadata({}, 'load'); assert.equal(services.length, 1); assert.equal(loads.length, 1)
  const token = replies.at(-1).data.data.roles.brain.sourceToken
  handler.testAgentModelConfig({ operationId: 'bridge-test', role: 'brain', sourceToken: token, config: {}, apiKeyAction: 'clear', credentialConfirmed: false, allowHttp: false }, 'test')
  assert.equal(replies.at(-1).callbackId, 'test'); assert(!replies.at(-1).data.success)
  handler.cancelAgentModelDiagnostic({ operationId: 'bridge-test', role: 'brain' }, 'cancel'); assert.equal(replies.at(-1).data.data.cancelRequested, false)
  count++; console.log('PASS 完整ProjectBridge惰性接线与Agent-only读取')
}
// 两个完整项目 Bridge 共用合成记录，但 sender、服务实例、线程和私有来源均独立。
function dualBridgeFixture() {
  const rules = require('../../lib/AIRequestConfig.js')
  const aiDiagnostics = require('../../lib/AIServiceDiagnostics.js')
  const record = settings.resolve()
  record.brain.apiKey = 'bridge-brain-private-key'; record.vision.apiKey = 'bridge-vision-private-key'
  const aiRecord = Object.assign(rules.getDefaults(), { revision: 3, baseUrl: 'https://ai.test/gateway',
    credentialBaseUrl: 'https://ai.test/gateway', model: 'synthetic-model', apiKey: 'bridge-ai-private-key', retryCount: 0 })
  const hosts = [], jobs = [], requests = [], loads = [], creates = []
  let sequence = 0, onTransport = null
  function createService(lane, deps) {
    const host = hosts.find(h => h.sender === deps.postMessage)
    assert(host)
    creates.push({ host: host.id, lane })
    let locked = false
    const transport = (request, budget, token) => {
      assert(!locked)
      const call = { cancels: 0, cancel() { this.cancels++ } }
      token.call = call
      const sent = { host: host.id, lane, request, token, call, closes: 0 }
      requests.push(sent)
      try {
        if (onTransport) onTransport(sent)
        return { status: 200, text: request.method === 'GET' ? '{"data":[{"id":"bridge-model"}]}'
          : '{"choices":[{"message":{"content":"synthetic response"}}]}', close() { sent.closes++ } }
      } finally { token.call = null }
    }
    const injected = Object.assign({}, deps, {
      lock: { lock() { assert(!locked); locked = true }, unlock() { locked = false } }, clock: () => 0,
      startThread: work => { assert(!locked); jobs.push({ host: host.id, lane, work }) },
      postMessage: reply => { assert(!locked); deps.postMessage(reply) }, randomToken: () => 'host-' + host.id + '-' + (++sequence),
      modelsTransport: transport, chatTransport: transport, visionTransport: transport, visionUtil: legacyUtil()
    })
    return (lane === 'ai' ? aiDiagnostics : diagnostics).create(injected)
  }
  const config = {
    loadAgentSettings() { loads.push('agent'); return clone(record) },
    loadAIRequestConfig() { loads.push('ai'); return clone(aiRecord) },
    saveAIRequestConfig() { throw Error('diagnostic must not save') }
  }
  const sandbox = { module: { exports: {} }, runtime: {}, global: {}, require: name => {
    if (name === './SingletonRequirer.js') return () => key => {
      if (key === 'ProcessShare') throw Error('diagnostic must not broadcast')
      return { init() {} }
    }
    if (name === '../lib/AlipayAccountManage.js') return {}
    if (name === '../config.js') return () => ({ config })
    if (name === './AIRequestConfig.js') return rules
    if (name === './AIServiceDiagnostics.js') return { create: deps => createService('ai', deps) }
    if (name === './agent/model/ConfigDiagnostics.js') return { create: deps => createService('agent', deps) }
    if (name === '../lib/DateUtil.js') return () => 'offline'
    throw Error('Unexpected require ' + name)
  } }
  vm.runInNewContext(read('lib/ProjectBridgeHandler.js'), sandbox)
  for (let id = 0; id < 2; id++) {
    const host = { id, handler: {}, replies: [] }
    host.sender = reply => host.replies.push(reply)
    hosts.push(host); sandbox.module.exports(host.handler, host.sender)
  }
  assert.equal(creates.length, 0); assert.equal(loads.length, 0)
  for (const host of hosts) {
    host.handler.loadAgentModelConfigMetadata({}, 'load')
    host.sources = host.replies[0].data.data.roles
  }
  assert.deepEqual(loads, ['agent', 'agent'])
  function payload(host, lane, role = 'brain', operationId = 'same-operation') {
    if (lane === 'ai') {
      const config = {}; rules.getMetadata().editableFields.forEach(field => { config[field] = aiRecord[field] })
      return { operationId, expectedRevision: aiRecord.revision, config, apiKeyAction: 'keep', credentialConfirmed: false }
    }
    const config = clone(host.sources[role].config); delete config.enabled
    return { operationId, role, sourceToken: host.sources[role].sourceToken, config,
      apiKeyAction: 'keep', credentialConfirmed: false, allowHttp: false }
  }
  function run(host, lane, input, callbackId, kind = 'models') {
    host.handler[lane === 'ai' ? kind === 'models' ? 'listAIRequestModels' : 'testAIRequestConfig'
      : kind === 'models' ? 'listAgentModelModels' : 'testAgentModelConfig'](input, callbackId)
  }
  function cancel(host, lane, input, callbackId) {
    host.handler[lane === 'ai' ? 'cancelAIRequestDiagnostic' : 'cancelAgentModelDiagnostic'](input, callbackId)
  }
  function flush(host, lane) {
    const i = jobs.findIndex(job => job.host === host.id && job.lane === lane)
    assert(i >= 0); jobs.splice(i, 1)[0].work()
  }
  function reply(host, callbackId) {
    const found = host.replies.filter(r => r.callbackId === callbackId)
    assert.equal(found.length, 1, '每个sender/callback仅一个回包：' + callbackId)
    return found[0].data
  }
  return { hosts, jobs, requests, creates, payload, run, cancel, flush, reply, hook: fn => { onTransport = fn } }
}
for (const role of ['brain', 'vision']) for (const direction of [0, 1]) test('完整双Bridge跨handler token拒绝 ' + role + '/' + direction, () => {
  const f = dualBridgeFixture(), source = f.hosts[direction], target = f.hosts[1 - direction]
  const p = f.payload(target, 'agent', role); p.sourceToken = source.sources[role].sourceToken
  f.run(target, 'agent', p, 'cross-token'); assert.equal(f.jobs.length, 1)
  f.flush(target, 'agent')
  assert.equal(f.reply(target, 'cross-token').error.code, 'AGENT_DIAGNOSTIC_SOURCE_STALE')
  assert.equal(source.replies.length, 1); assert.equal(f.requests.length, 0)
  // 被拒绝的线程只释放自身，合法来源仍可派发。
  f.run(target, 'agent', f.payload(target, 'agent', role), 'own-token'); f.flush(target, 'agent')
  assert(f.reply(target, 'own-token').success); assert.equal(f.requests.length, 1)
})
for (const role of ['brain', 'vision']) for (const lane of ['ai', 'agent']) for (const phase of ['queued', 'transport']) for (const kind of ['models', 'test']) {
  test('完整双Bridge独立槽/取消/终态 ' + [role, lane, phase, kind].join('/'), () => {
    const f = dualBridgeFixture(), [a, b] = f.hosts
    const other = lane === 'ai' ? 'agent' : 'ai'
    const inputs = new Map()
    // 四槽同时登记，故意复用operationId及callbackId，证明归属依赖实例而非全局ID。
    for (const host of f.hosts) for (const service of ['ai', 'agent']) {
      const p = f.payload(host, service, role); inputs.set(host.id + service, p)
      f.run(host, service, p, service + '-terminal', kind)
    }
    assert.equal(f.jobs.length, 4); assert.equal(f.creates.length, 4)
    function busy(host, service, label) {
      const p = f.payload(host, service, role === 'brain' ? 'vision' : 'brain', 'busy-operation')
      f.run(host, service, p, label, kind)
      assert.equal(f.reply(host, label).error.code, service === 'ai' ? 'AI_DIAGNOSTIC_BUSY' : 'AGENT_DIAGNOSTIC_BUSY')
    }
    for (const host of f.hosts) for (const service of ['ai', 'agent']) busy(host, service, service + '-busy')
    const input = inputs.get('0' + lane)
    f.cancel(b, lane, { operationId: 'absent-operation', role }, 'foreign-cancel')
    assert.equal(f.reply(b, 'foreign-cancel').data.cancelRequested, false)
    f.cancel(a, 'agent', { operationId: input.operationId, role: role === 'brain' ? 'vision' : 'brain' }, 'wrong-role')
    assert.equal(f.reply(a, 'wrong-role').data.cancelRequested, false)
    function cancelTarget() {
      f.cancel(a, lane, input, 'cancel')
      assert.equal(f.reply(a, 'cancel').data.cancelRequested, true)
      f.cancel(a, lane, input, 'cancel-again')
      assert.equal(f.reply(a, 'cancel-again').data.cancelRequested, false)
      assert.equal(a.replies.filter(r => r.callbackId === lane + '-terminal').length, 0)
      busy(a, lane, 'cancel-still-busy')
    }
    if (phase === 'queued') cancelTarget()
    else f.hook(sent => { if (sent.host === a.id && sent.lane === lane) cancelTarget() })
    f.flush(a, lane)
    const terminal = f.reply(a, lane + '-terminal')
    assert.equal(terminal.error.code, lane === 'ai' ? 'AI_CANCELLED' : 'AGENT_CANCELLED')
    f.hook(null)
    // 取消和终态均未释放同handler另一服务或另一个handler的槽。
    busy(a, other, 'other-still-busy')
    for (const service of ['ai', 'agent']) busy(b, service, service + '-still-busy')
    f.run(a, lane, f.payload(a, lane, role, 'next-operation'), 'next-terminal', kind)
    assert.equal(f.jobs.length, 4)
    // 逆序完成其他handler及同handler另一服务，再执行新操作。
    f.flush(b, 'agent'); f.flush(a, other); f.flush(b, 'ai'); f.flush(a, lane)
    for (const host of f.hosts) for (const service of ['ai', 'agent']) {
      if (host === a && service === lane) continue
      assert(f.reply(host, service + '-terminal').success)
    }
    assert(f.reply(a, 'next-terminal').success)
    for (const host of f.hosts) for (const service of ['ai', 'agent']) {
      f.cancel(host, service, inputs.get(host.id + service), service + '-ended-cancel')
      assert.equal(f.reply(host, service + '-ended-cancel').data.cancelRequested, false)
    }
    assert.equal(f.jobs.length, 0)
    assert.equal(f.requests.length, phase === 'queued' ? 4 : 5)
    for (const sent of f.requests) {
      assert.equal(sent.closes, 1)
      assert.equal(sent.call.cancels, phase === 'transport' && sent.host === a.id && sent.lane === lane && sent.token.cancelled ? 1 : 0)
      assert.equal(sent.request.headers.Authorization, 'Bearer bridge-' + (sent.lane === 'ai' ? 'ai' : role) + '-private-key')
    }
    for (const host of f.hosts) assert(!JSON.stringify(host.replies).includes('private-key'))
    assert.equal(a.replies.filter(r => r.callbackId === lane + '-terminal').length, 1)
  })
}
bridgeTest()
uiTests().then(() => console.log('Agent model config offline passed: ' + count + ' groups; DOM/Android/network not tested')).catch(error => { console.error(error); process.exitCode = 1 })
