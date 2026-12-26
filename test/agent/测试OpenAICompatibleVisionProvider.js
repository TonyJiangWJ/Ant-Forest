// 只通过已审查 VM 白名单加载视觉源码；传输、图片和配置均为合成数据。
let assert = require('assert')
let fixture = require('./visionFixture.js')()
let VisionClient = fixture.load('lib/agent/model/VisionClient.js').VisionClient
let calls = []
let closes = 0
let response = { status: 200, text: JSON.stringify({ choices: [{ message: { content: 'element=[500,500]' } }] }) }
let transportError = null
let settings = {
  vision: {
    provider: 'openai_compatible', baseUrl: 'https://vision.invalid/v1/',
    apiKey: 'synthetic-compatible-key', model: 'synthetic-vl', timeoutSeconds: 12,
    providerOptions: { temperature: 0, max_tokens: 128 }
  }
}
let dependencies = {
  transport: function (request, timeoutMs, cancellation) {
    calls.push({ request: request, timeoutMs: timeoutMs, cancellation: cancellation })
    if (transportError) throw transportError
    return { status: response.status, text: response.text, close: function () { closes++ } }
  }
}
let client = new VisionClient({ settings: settings, dependencies: dependencies })
let result = client.recognizeWithBounds(fixture.screen, [10, 20, 200, 400], '识别')
assert.strictEqual(result.coordinate.x, 110)
assert.strictEqual(result.coordinate.y, 220)
assert.strictEqual(result.coordinates, result.coordinate)
assert.strictEqual(result.text, 'element=[500,500]')
assert.strictEqual(result.rawText, result.text)
assert.strictEqual(result.content, result.text)
assert.strictEqual(result.rawResponse, result.raw)
assert.strictEqual(result.responseText, response.text)
assert.strictEqual(calls[0].timeoutMs, 12000, '配置秒只在兼容 HTTP 边界换算一次毫秒')
assert.strictEqual(calls[0].request.url, 'https://vision.invalid/v1/chat/completions')
assert.strictEqual(calls[0].request.headers.Authorization, 'Bearer synthetic-compatible-key')
assert.strictEqual(calls[0].request.payload.model, 'synthetic-vl')
assert.strictEqual(calls[0].request.payload.stream, false)
assert.strictEqual(calls[0].request.payload.temperature, 0)
assert.strictEqual(calls[0].request.payload.max_tokens, 128)
assert.strictEqual(calls[0].request.payload.messages[0].content[0].image_url.url, 'data:image/png;base64,synthetic-image')
assert.strictEqual(calls[0].request.payload.messages[0].content[1].text, '识别')
assert.strictEqual(fixture.calls.recycle, 1)
assert.strictEqual(closes, 1)
assert.strictEqual(client.buildImageUrl('data:image/jpeg;base64,synthetic'), 'data:image/jpeg;base64,synthetic')
assert.strictEqual(client.buildPayload('', '识别'), null)
assert.strictEqual(client.findCoordinatePair('（120，340）').rawY, 340)
assert.strictEqual(client.convertCoordinate({ rawX: 100, rawY: 200 }, {}).converted, false)

let tool = fixture.load('lib/mcp/tools/VisionTools.js')[0]
let ctx = { settings: settings, captureScreen: fixture.captureScreen, visionDependencies: dependencies }
response.text = JSON.stringify({ choices: [{ message: { content: [{ type: 'text', text: '任务列表' }] } }] })
result = tool.executor({ prompt: '识别' }, ctx)
assert.strictEqual(result.success, true, '文本感知不要求坐标')
assert.strictEqual(result.data.status, 'perception_ok')
assert.strictEqual(result.data.text, '任务列表')
assert.strictEqual(result.data.coordinate, null)
response.text = JSON.stringify({ choices: [] })
result = tool.executor({ prompt: '识别' }, ctx)
assert.strictEqual(result.success, false)
assert.strictEqual(result.data.status, 'no_signal')
response.text = '{bad json'
result = tool.executor({ prompt: '识别' }, ctx)
assert.strictEqual(result.success, false)
assert.strictEqual(result.data.status, 'api_failed')
assert.strictEqual(result.data.responseText, '{bad json')
assert.ok(result.data.parseError)
response.status = 401
response.text = '{"error":"synthetic-error"}'
result = tool.executor({ prompt: '识别' }, ctx)
assert.strictEqual(result.success, false)
assert.strictEqual(result.data.status, 'api_failed')
assert.ok(/401/.test(result.error))
assert.strictEqual(closes, calls.length, '成功、解析失败和 HTTP 失败均关闭响应')

let before = calls.length
let captures = fixture.calls.capture
;[
  { baseUrl: 'https://other.invalid/v1' },
  { baseUrl: 'https://vision.invalid/gateway' },
  { provider: 'bigmodel' },
  { apiKey: '' }
].forEach(function (overrides) {
  assert.throws(function () { tool.executor(Object.assign({ prompt: '识别' }, overrides), ctx) }, /API Key|凭证/)
})
assert.strictEqual(calls.length, before)
assert.strictEqual(fixture.calls.capture, captures, '配置失败必须先于截图')
response.status = 200
response.text = JSON.stringify({ choices: [{ message: { content: '有效文本' } }] })
result = tool.executor({ prompt: '识别', baseUrl: 'https://other.invalid/v2', apiKey: 'synthetic-new-key', timeout: 7 }, ctx)
assert.strictEqual(result.success, true)
assert.strictEqual(calls[calls.length - 1].request.url, 'https://other.invalid/v2/chat/completions')
assert.strictEqual(calls[calls.length - 1].request.headers.Authorization, 'Bearer synthetic-new-key')
assert.strictEqual(calls[calls.length - 1].timeoutMs, 7000)
assert.strictEqual(settings.vision.apiKey, 'synthetic-compatible-key')
assert.strictEqual(settings.vision.timeoutSeconds, 12)

// 调用级扩展走相同保护边界；空配置保持原始非流式 payload。
client.requestImageBase64('synthetic-image', '识别', { providerOptions: { temperature: 0.8, stop: ['END'] } })
let overridePayload = calls[calls.length - 1].request.payload
assert.strictEqual(overridePayload.temperature, 0.8)
assert.deepStrictEqual(overridePayload.stop, ['END'])
assert.strictEqual(overridePayload.max_tokens, undefined)
assert.strictEqual(client.options.providerOptions.temperature, 0)
let defaults = new VisionClient({ settings: { vision: {
  provider: 'openai_compatible', baseUrl: 'https://vision.invalid/v1', model: 'synthetic-vl', apiKey: 'synthetic-key'
} }, dependencies: dependencies })
defaults.requestImageBase64('synthetic-image', '识别')
assert.deepStrictEqual(Object.keys(calls[calls.length - 1].request.payload).sort(), ['messages', 'model', 'stream'])
assert.strictEqual(calls[calls.length - 1].request.payload.stream, false)
assert.strictEqual(calls[calls.length - 1].timeoutMs, 45000)
;['messages', 'model', 'baseUrl', 'headers', 'apiKey', 'Authorization', 'stream', 'tools'].forEach(function (key) {
  let providerOptions = {}; providerOptions[key] = 'synthetic-forbidden-value'
  let count = calls.length
  assert.throws(function () {
    new VisionClient({ settings: { vision: Object.assign({}, settings.vision, { providerOptions: providerOptions }) }, dependencies: dependencies })
  }, function (error) { return error.code === 'AGENT_SETTINGS_INVALID' })
  assert.throws(function () {
    client.requestImageBase64('synthetic-image', '识别', { providerOptions: providerOptions })
  }, function (error) { return error.code === 'AGENT_SETTINGS_INVALID' })
  let clips = fixture.calls.clip
  assert.throws(function () {
    client.recognizeWithBounds(fixture.screen, [0, 0, 100, 100], '识别', { providerOptions: providerOptions })
  }, function (error) { return error.code === 'AGENT_SETTINGS_INVALID' })
  assert.strictEqual(fixture.calls.clip, clips, '参数拒绝必须先于图像处理')
  assert.strictEqual(calls.length, count, '危险参数必须零传输拒绝，不能静默丢弃')
})

// 直接客户端调用与工具入口保持一致，覆盖参数不能被忽略。
;[
  { baseUrl: 'https://other.invalid/v1' }, { apiKey: '' }, { timeoutSeconds: 0 },
  { timeoutSeconds: '7' }, { enabled: false }, { model: '' }
].forEach(function (options) {
  let count = calls.length
  assert.throws(function () { client.requestImageBase64('synthetic-image', '识别', options) })
  assert.strictEqual(calls.length, count)
})
let directOptions = { baseUrl: 'https://other.invalid/v2', apiKey: 'synthetic-direct-key', timeoutSeconds: 7 }
let directSnapshot = JSON.stringify(directOptions)
client.requestImageBase64('synthetic-image', '识别', directOptions)
assert.strictEqual(calls[calls.length - 1].request.url, 'https://other.invalid/v2/chat/completions')
assert.strictEqual(calls[calls.length - 1].request.headers.Authorization, 'Bearer synthetic-direct-key')
assert.strictEqual(calls[calls.length - 1].timeoutMs, 7000)
assert.strictEqual(JSON.stringify(directOptions), directSnapshot)
assert.strictEqual(client.options.apiKey, 'synthetic-compatible-key')

transportError = new Error('synthetic-transport-failure')
let recycled = fixture.calls.recycle
assert.throws(function () { client.recognizeWithBounds(fixture.screen, [0, 0, 100, 100], '识别') }, /synthetic-transport-failure/)
assert.strictEqual(fixture.calls.recycle, recycled + 1, '请求异常仍回收裁剪图片')
assert.strictEqual(fixture.calls.config, 0)
assert.strictEqual(fixture.calls.nativeTransport, 0)
assert.strictEqual(fixture.loaded('lib/BigModelVisionUtil.js'), false)
console.log('OpenAICompatibleVisionProvider 通过：共享传输、毫秒换算、DTO、失败清理和换目标凭证隔离；真实网络/设备/配置读取=0')
