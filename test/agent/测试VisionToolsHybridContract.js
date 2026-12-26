let assert = require('assert')
let createFixture = require('./visionFixture.js')
let fixture = createFixture()
let visionTool = fixture.load('lib/mcp/tools/VisionTools.js')[0]
let utilCalls = []

function createCtx (result) {
  return {
    settings: { vision: { apiKey: 'synthetic-agent-key', timeoutSeconds: 19 } },
    captureScreen: fixture.captureScreen,
    visionDependencies: {
      visionUtil: {
        recognizeWithBounds: function (screen, region, prompt, options) {
          utilCalls.push(options)
          return result
        }
      }
    }
  }
}

let raw = { source: 'synthetic-response' }
let rawResponse = { source: 'synthetic-envelope' }
let parsed = { pageType: 'task_list', confidence: 0 }
let okResult = visionTool.executor({ prompt: '识别' }, createCtx({
  rawText: '{"pageType":"task_list","confidence":0}', parsed: parsed,
  raw: raw, rawResponse: rawResponse, confidence: 0
}))
assert.strictEqual(okResult.success, true)
assert.strictEqual(okResult.data.status, 'perception_ok')
assert.strictEqual(okResult.data.provider, 'bigmodel')
assert.strictEqual(okResult.data.parsed, parsed)
assert.strictEqual(okResult.data.raw, raw)
assert.strictEqual(okResult.data.rawResponse, rawResponse, '不得覆盖独立 rawResponse DTO')
assert.strictEqual(okResult.data.confidence, 0)
assert.strictEqual(typeof okResult.cost, 'number')
assert.strictEqual(utilCalls[0].timeout, 19, 'BigModel 超时单位为秒')

let parseResult = visionTool.executor({ prompt: '识别' }, createCtx({
  rawText: '{bad json', parseError: 'Unexpected token'
}))
assert.strictEqual(parseResult.success, true)
assert.strictEqual(parseResult.data.status, 'parse_failed')
assert.strictEqual(parseResult.data.parseError, 'Unexpected token')
;[{}, { parsed: {} }, { rawText: '', parsed: null }, { responseText: '{"choices":[]}' }].forEach(function (result) {
  let noSignal = visionTool.executor({ prompt: '识别' }, createCtx(result))
  assert.strictEqual(noSignal.success, false)
  assert.strictEqual(noSignal.data.status, 'no_signal', '空结果和协议原文不是感知信号')
})
;[{ error: 'api failed' }, { success: false, responseText: '{"error":"failed"}' }].forEach(function (result) {
  let failed = visionTool.executor({ prompt: '识别' }, createCtx(result))
  assert.strictEqual(failed.success, false)
  assert.strictEqual(failed.data.status, 'api_failed')
})
let coordinate = { x: 0, y: 10 }
let located = visionTool.executor({ prompt: '识别' }, createCtx({ coordinates: coordinate }))
assert.strictEqual(located.data.coordinate, coordinate)
assert.strictEqual(located.data.coordinates, coordinate)

let disabled = createCtx({})
disabled.settings.vision.enabled = false
let before = fixture.calls.capture
assert.strictEqual(visionTool.executor({ prompt: '识别' }, disabled).success, false)
assert.strictEqual(fixture.calls.capture, before, '禁用时不能截图')

// 全局配置仅允许读取新结构；任何旧平铺字段访问立即失败。
let config = { agent_settings: { vision: { apiKey: 'synthetic-agent-key' } } }
;['agent_vision_llm_enabled', 'agent_vision_llm_api_key', 'agent_vision_llm_timeout', 'chatglm_api_key'].forEach(function (key) {
  Object.defineProperty(config, key, { get: function () { throw new Error('禁止读取旧字段') } })
})
let configured = createCtx({ text: 'synthetic-signal' })
delete configured.settings
configured.config = config
assert.strictEqual(visionTool.executor({ prompt: '识别' }, configured).success, true)
configured.config = {}
before = fixture.calls.capture
assert.throws(function () { visionTool.executor({ prompt: '识别' }, configured) }, /API Key/)
assert.strictEqual(fixture.calls.capture, before)

// 切换 Provider 或完整根路径不能把原配置凭证发送到新目标。
;[
  { baseUrl: 'https://other.invalid/v1' },
  { provider: 'openai_compatible', baseUrl: 'https://other.invalid/v1', model: 'other-vl' }
].forEach(function (overrides) {
  let ctx = createCtx({ text: 'synthetic-signal' })
  let snapshot = JSON.stringify(ctx.settings)
  before = fixture.calls.capture
  assert.throws(function () {
    visionTool.executor(Object.assign({ prompt: '识别' }, overrides), ctx)
  }, /API Key|凭证/)
  assert.strictEqual(fixture.calls.capture, before)
  assert.strictEqual(JSON.stringify(ctx.settings), snapshot)
})
let overrideCtx = createCtx({ text: 'synthetic-signal' })
visionTool.executor({ prompt: '识别', baseUrl: 'https://other.invalid/v1', apiKey: 'synthetic-new-key', timeout: 12 }, overrideCtx)
assert.strictEqual(utilCalls[utilCalls.length - 1].apiKey, 'synthetic-new-key')
assert.strictEqual(utilCalls[utilCalls.length - 1].timeout, 12)
assert.strictEqual(overrideCtx.settings.vision.apiKey, 'synthetic-agent-key')
assert.strictEqual(overrideCtx.settings.vision.timeoutSeconds, 19)
;['', null].forEach(function (apiKey) {
  assert.throws(function () {
    visionTool.executor({ prompt: '识别', baseUrl: 'https://other.invalid/v1', apiKey: apiKey }, createCtx({}))
  }, /API Key|凭证/)
})
;[0, -1, 1.5, '12'].forEach(function (timeout) {
  assert.throws(function () { visionTool.executor({ prompt: '识别', timeout: timeout }, createCtx({})) }, /timeoutSeconds/)
})
// 工具调用级扩展不能被静默忽略，必须在截图/Provider 调用前拒绝危险字段。
;['messages', 'model', 'baseUrl', 'headers', 'Authorization', 'apiKey', 'stream', 'tools'].forEach(function (key) {
  let providerOptions = {}; providerOptions[key] = 'synthetic-forbidden-value'
  let captures = fixture.calls.capture
  let requests = utilCalls.length
  assert.throws(function () {
    visionTool.executor({ prompt: '识别', providerOptions: providerOptions }, createCtx({ text: 'signal' }))
  }, function (error) { return error.code === 'AGENT_SETTINGS_INVALID' })
  assert.strictEqual(fixture.calls.capture, captures)
  assert.strictEqual(utilCalls.length, requests)
})
let optionCtx = createCtx({ text: 'signal' })
optionCtx.settings.vision.providerOptions = { max_tokens: 128 }
let optionArgs = { prompt: '识别', providerOptions: { temperature: 0, stop: ['END'] } }
let optionSnapshot = JSON.stringify({ settings: optionCtx.settings, args: optionArgs })
visionTool.executor(optionArgs, optionCtx)
assert.deepStrictEqual(utilCalls[utilCalls.length - 1].providerOptions, optionArgs.providerOptions)
assert.strictEqual(JSON.stringify({ settings: optionCtx.settings, args: optionArgs }), optionSnapshot)
let whitespace = visionTool.executor({ prompt: '识别' }, createCtx({ text: ' \n\t ' }))
assert.strictEqual(whitespace.data.status, 'no_signal')
assert.strictEqual(whitespace.success, false)
assert.strictEqual(fixture.calls.config, 0)
assert.strictEqual(fixture.calls.nativeTransport, 0)
assert.strictEqual(fixture.loaded('lib/BigModelVisionUtil.js'), false, '注入依赖不能加载真实工具')
console.log('VisionToolsHybridContract 通过：DTO、配置门禁、目标/凭证隔离、秒单位；真实网络/设备/配置读取=0')
