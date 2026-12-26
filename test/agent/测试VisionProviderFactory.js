let assert = require('assert')
let fixture = require('./visionFixture.js')()
let VisionClient = fixture.load('lib/agent/model/VisionClient.js').VisionClient

function create (vision, extra) {
  return new VisionClient({ settings: Object.assign({ vision: vision }, extra || {}) })
}
let provider = create({ apiKey: 'synthetic-agent-key' })
assert.strictEqual(provider.provider, 'bigmodel')
assert.strictEqual(provider.options.model, 'autoglm-phone')
assert.strictEqual(provider.options.timeoutSeconds, 45)
assert.strictEqual(fixture.calls.config, 0)
assert.strictEqual(fixture.loaded('lib/BigModelVisionUtil.js'), false, '构造不能加载设备工具')
assert.strictEqual(create({ apiKey: ' \nsynthetic-key\n ' }).options.apiKey, 'synthetic-key')
assert.strictEqual(create({ apiKey: 'Bearer synthetic-key' }).options.apiKey, 'synthetic-key')
assert.throws(function () { create({ apiKey: '独立工具-secret' }) }, function (error) {
  return /vision.apiKey/.test(error.message) && /0x72ec/.test(error.message) && !/独立工具-secret/.test(error.message)
})
assert.throws(function () { create({ enabled: false }) }, /未启用/)
assert.throws(function () { create({ provider: '' }) }, /vision.provider/)
assert.throws(function () { create({ provider: 'custom', apiKey: 'synthetic-key' }) }, /Base URL/)
assert.strictEqual(create({ provider: 'custom', apiKey: 'synthetic-key', baseUrl: 'https://vision.invalid', model: 'm' }).provider, 'openai_compatible')
assert.throws(function () { create({ provider: 'openai_compatible', apiKey: 'synthetic-key' }) }, /Base URL/)
assert.throws(function () { create({}, { chatglm_api_key: 'synthetic-general-key', agent_vision_llm_api_key: 'synthetic-old-key' }) }, /API Key/)
assert.throws(function () { create({ apiKey: '' }, { brain: { apiKey: 'synthetic-brain-key' } }) }, /API Key/)
assert.throws(function () { create({ apiKey: 'synthetic-key', providerOptions: { headers: {} } }) }, /受保护/)
let compatible = create({
  provider: 'openai_compatible', baseUrl: 'https://vision.invalid/v1',
  model: 'synthetic-vl', apiKey: 'synthetic-compatible-key', timeoutSeconds: 12
})
assert.strictEqual(compatible.provider, 'openai_compatible')
assert.strictEqual(compatible.options.timeoutSeconds, 12)
assert.strictEqual(fixture.calls.config, 0)
assert.strictEqual(fixture.calls.nativeTransport, 0)

// 真实 BigModel 适配器 -> Util -> 纯 key 校验，最多一次桩请求，不递归构造客户端。
let result = provider.recognizeWithBounds(fixture.screen, [10, 20, 200, 400], '识别', {})
assert.strictEqual(result.coordinate.x, 110)
assert.strictEqual(result.coordinate.y, 220)
assert.strictEqual(result.coordinates, result.coordinate)
assert.strictEqual(result.text, 'element=[500,500]')
assert.strictEqual(result.rawResponse, result.raw)
assert.strictEqual(fixture.calls.config, 1, '只允许 VM 配置桩')
assert.strictEqual(fixture.calls.nativeTransport, 1)
assert.strictEqual(fixture.calls.timeout, 45)
assert.strictEqual(fixture.calls.close, 1)
assert.strictEqual(fixture.calls.recycle, 1)
assert.strictEqual(fixture.requests[0].headers.Authorization, 'Bearer synthetic-agent-key')
let util = fixture.load('lib/BigModelVisionUtil.js')
assert.strictEqual(util.getApiKey({}), 'synthetic-general-key', '通用视觉不继承 Agent 凭证')
assert.strictEqual(util.getApiKey({ apiKey: '' }), '', '显式空凭证不回退')
assert.throws(function () {
  provider.recognizeWithBounds(fixture.screen, null, '识别', { apiKey: '' })
}, /API Key/)
assert.strictEqual(fixture.calls.nativeTransport, 1)
assert.throws(function () {
  provider.recognizeWithBounds(fixture.screen, null, '识别', { baseUrl: 'https://other.invalid/v1' })
}, /API Key/)
assert.strictEqual(fixture.calls.nativeTransport, 1, '直接调用换目标也不能继承原凭证')
provider.recognizeWithBounds(fixture.screen, null, '识别', {
  baseUrl: 'https://other.invalid/v1', apiKey: 'synthetic-new-key', timeoutSeconds: 9
})
assert.strictEqual(fixture.calls.nativeTransport, 2)
assert.strictEqual(fixture.calls.timeout, 9, 'BigModel 仍使用秒，不乘 1000')
assert.strictEqual(fixture.requests[1].url, 'https://other.invalid/v1/chat/completions')
assert.strictEqual(fixture.requests[1].headers.Authorization, 'Bearer synthetic-new-key')
assert.strictEqual(provider.options.apiKey, 'synthetic-agent-key')
assert.strictEqual(provider.options.timeoutSeconds, 45)
assert.strictEqual(fixture.calls.config, 1, '延迟模块只加载一次')
let disabledDependency = new VisionClient({
  settings: { vision: { apiKey: 'synthetic-key' } }, dependencies: { visionUtil: null }
})
assert.throws(function () { disabledDependency.recognizeWithBounds(fixture.screen, null, '识别') }, /依赖不可用/)
// 默认请求不能因接入扩展参数而增加采样字段或改变模型/提示词。
let baseline = fixture.requests[0].payload
assert.deepStrictEqual(Object.keys(baseline).sort(), ['messages', 'model'])
assert.strictEqual(baseline.model, 'autoglm-phone')
assert.strictEqual(baseline.messages[0].role, 'system')
assert.strictEqual(baseline.messages[0].content, util.defaultSystemPrompt)
assert.strictEqual(baseline.messages[1].content[0].image_url.url, 'data:image/png;base64,synthetic-image')
assert.strictEqual(baseline.messages[1].content[1].text, '识别')
assert.strictEqual(fixture.calls.timeoutUnit, 'seconds')

let extension = { temperature: 0, max_tokens: 128, thinking: { type: 'disabled' }, stop: ['END'] }
let configured = create({ apiKey: 'synthetic-agent-key', providerOptions: extension })
let snapshot = JSON.stringify(extension)
configured.recognizeWithBounds(fixture.screen, null, '识别')
let sent = fixture.requests[fixture.requests.length - 1]
assert.deepStrictEqual(sent.payload, Object.assign({}, extension, baseline))
assert.strictEqual(sent.url, 'https://open.bigmodel.cn/api/paas/v4/chat/completions')
assert.strictEqual(sent.headers.Authorization, 'Bearer synthetic-agent-key')
assert.strictEqual(fixture.calls.timeout, 45)
assert.strictEqual(JSON.stringify(extension), snapshot)
configured.recognizeWithBounds(fixture.screen, null, '识别', { providerOptions: { temperature: 0.7 } })
sent = fixture.requests[fixture.requests.length - 1]
assert.strictEqual(sent.payload.temperature, 0.7)
assert.strictEqual(sent.payload.max_tokens, undefined, '调用级对象替换配置对象，不隐式深合并')
assert.strictEqual(configured.options.providerOptions.temperature, 0)

// 通用 Util 直接调用也必须消费并校验参数，不能只在 Agent 构造阶段挡住。
util.requestImageBase64('synthetic-image', '识别', { providerOptions: extension })
sent = fixture.requests[fixture.requests.length - 1]
assert.deepStrictEqual(sent.payload, Object.assign({}, extension, baseline))
assert.strictEqual(sent.headers.Authorization, 'Bearer synthetic-general-key')
assert.strictEqual(fixture.calls.timeout, 30, '通用工具默认仍为 30 秒')

// 通用工具直接入口也不能修改调用方对象或向新目标继承通用凭证。
let imageOptions = { providerOptions: { temperature: 0 } }
let imageSnapshot = JSON.stringify(imageOptions)
util.recognizeWithBounds(fixture.screen, [0, 0, 100, 100], '识别', imageOptions)
assert.strictEqual(JSON.stringify(imageOptions), imageSnapshot)
util.requestImage(fixture.screen, '识别', imageOptions)
assert.strictEqual(JSON.stringify(imageOptions), imageSnapshot)
let requestCount = fixture.requests.length
assert.strictEqual(util.requestImageBase64('synthetic-image', '识别', { baseUrl: 'https://other.invalid/v1' }), null)
assert.strictEqual(fixture.requests.length, requestCount, '通用工具换目标必须显式提供凭证')

let dangerous = ['messages', 'model', 'baseUrl', 'url', 'endpoint', 'headers', 'Authorization',
  'api_key', 'credentials', 'stream', 'tools', '__proto__', 'constructor'].map(function (key) {
  return JSON.parse('{"' + key + '":"synthetic-forbidden-value"}')
})
dangerous.push({ extra: { headers: {} } })
let cyclic = {}; cyclic.extra = cyclic
dangerous.push(cyclic, [], null)
let getterCalls = 0
let accessor = {}
Object.defineProperty(accessor, 'temperature', { enumerable: true, get: function () { getterCalls++; return 1 } })
dangerous.push(accessor)
dangerous.forEach(function (providerOptions) {
  let isolated = require('./visionFixture.js')()
  let Client = isolated.load('lib/agent/model/VisionClient.js').VisionClient
  let direct = new Client({ settings: { vision: { apiKey: 'synthetic-agent-key' } } })
  function rejected (error) { return error.code === 'AGENT_SETTINGS_INVALID' && !/synthetic-forbidden-value/.test(error.message) }
  assert.throws(function () {
    new Client({ settings: { vision: { apiKey: 'synthetic-agent-key', providerOptions: providerOptions } } })
  }, rejected)
  assert.throws(function () {
    direct.recognizeWithBounds(isolated.screen, null, '识别', { providerOptions: providerOptions })
  }, rejected)
  assert.strictEqual(isolated.loaded('lib/BigModelVisionUtil.js'), false, '非法调用参数必须先于设备依赖加载拒绝')
  let directUtil = isolated.load('lib/BigModelVisionUtil.js')
  assert.throws(function () {
    directUtil.requestImageBase64('synthetic-image', '识别', { providerOptions: providerOptions })
  }, rejected)
  assert.throws(function () {
    directUtil.recognizeWithBounds(isolated.screen, null, '识别', { providerOptions: providerOptions })
  }, rejected)
  ;['forward', 'recognize', 'requestImage'].forEach(function (method) {
    assert.throws(function () {
      directUtil[method](null, '识别', { apiKey: '', providerOptions: providerOptions })
    }, rejected)
  })
  ;['buildRequestBody', 'buildRequest', 'requestCoordinateBase64'].forEach(function (method) {
    assert.throws(function () {
      directUtil[method]('synthetic-image', '识别', { providerOptions: providerOptions })
    }, rejected)
  })
  assert.throws(function () {
    directUtil.detectCloseButton(isolated.screen, { providerOptions: providerOptions })
  }, rejected)
  assert.throws(function () {
    directUtil.requestImageBase64('synthetic-image', '识别', { apiKey: '', providerOptions: providerOptions })
  }, rejected)
  assert.strictEqual(isolated.calls.nativeTransport, 0)
  assert.strictEqual(isolated.requests.length, 0)
})
assert.strictEqual(getterCalls, 0, '校验不能执行扩展参数 getter')
console.log('VisionProviderFactory -> VisionClient 测试通过：payload 接线、危险参数零网络、默认值、延迟加载、防递归及凭证隔离；真实网络/设备/配置读取=0')
