let assert = require('assert')
let createFixture = require('./visionFixture.js')
let fixture = createFixture()
let VisionTools = fixture.load('lib/mcp/tools/VisionTools.js')

function assertTrue (condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

function printResult (name, result) {
  console.log(name + ': ' + JSON.stringify(result))
}

let visionTool = VisionTools.filter(function (tool) {
  return tool.name === 'vision.recognize'
})[0]

assertTrue(!!visionTool, '必须注册 vision.recognize')
assertTrue(!!visionTool.schema.properties.provider, 'schema 必须支持 provider')
assertTrue(!!visionTool.schema.properties.apiKey, 'schema 必须支持 apiKey')
assertTrue(!!visionTool.schema.properties.baseUrl, 'schema 必须支持 baseUrl')

let disabledResult = visionTool.executor({ prompt: '找关闭按钮' }, {
  settings: { vision: { enabled: false } },
  captureScreen: function () {
    throw new Error('禁用视觉模型时不应截图')
  }
})
printResult('disabled result', disabledResult)
assertTrue(disabledResult.success === false, '视觉模型关闭时必须返回失败结果')
assertTrue(disabledResult.error.indexOf('未启用') >= 0, '视觉模型关闭时必须返回明确错误')

let captureCalled = false
let providerCalled = false
let switchResult = visionTool.executor({
  prompt: '找关闭按钮',
  region: [1, 2, 100, 200],
  provider: 'openai_compatible',
  model: 'qwen-vl-plus',
  timeout: 12,
  apiKey: 'call-key',
  baseUrl: 'https://example.com/v1'
}, {
  settings: {
    vision: {
      enabled: true,
      provider: 'bigmodel',
      apiKey: 'config-key',
      model: 'autoglm-phone',
      timeoutSeconds: 45
    }
  },
  captureScreen: function () {
    captureCalled = true
    return fixture.screen
  },
  visionDependencies: {
    transport: function (request, remainingMs) {
      providerCalled = true
      assert.strictEqual(request.url, 'https://example.com/v1/chat/completions')
      assert.strictEqual(request.headers.Authorization, 'Bearer call-key')
      assert.strictEqual(request.payload.model, 'qwen-vl-plus')
      assert.strictEqual(request.payload.messages[0].content[1].text, '找关闭按钮')
      assert.strictEqual(remainingMs, 12000)
      assert.strictEqual(fixture.calls.clip, 1, 'region必须裁剪合成截图')
      return {
        status: 200,
        text: JSON.stringify({
          choices: [{ message: { content: 'element=[100,100]' } }]
        })
      }
    }
  }
})
printResult('switch result', switchResult)
assertTrue(captureCalled === true, '启用视觉模型时必须截图')
assertTrue(providerCalled === true, '必须调用选中的 Provider')
assertTrue(switchResult.success, '合成视觉调用必须成功')
assertTrue(switchResult.data.provider === 'openai_compatible', '工具返回必须包含 provider')
assertTrue(switchResult.data.model === 'qwen-vl-plus', '工具返回必须包含 model')
assertTrue(switchResult.data.coordinate.x === 11 && switchResult.data.coordinates.y === 22,
  '工具必须返回含区域偏移的统一坐标字段')
assert.strictEqual(fixture.calls.recycle, 1)
assert.strictEqual(fixture.calls.config, 0)
assert.strictEqual(fixture.calls.nativeTransport, 0)

console.log('Vision 多 Provider 切换测试通过')
