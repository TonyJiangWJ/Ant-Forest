// 纯 Node 隔离测试：只读取 Settings 源码，不加载 config、Provider 或任何运行数据。
let assert = require('assert')
let fs = require('fs')
let path = require('path')
let vm = require('vm')
let Module = require('module')
let settingsPath = path.resolve(__dirname, '../../lib/agent/Settings.js')
let source = fs.readFileSync(settingsPath, 'utf8')
let dependencyCalls = 0
let externalCalls = 0
let originalLoad = Module._load
let Settings

// 实际 CommonJS 入口不能隐式加载配置、文件适配器或设备依赖。
Module._load = function (request, parent, isMain) {
  if (parent && parent.filename === settingsPath) {
    dependencyCalls++
    throw new Error('Settings 不允许加载依赖')
  }
  return originalLoad.call(this, request, parent, isMain)
}
try {
  Settings = require(settingsPath)
} finally {
  Module._load = originalLoad
}
assert.strictEqual(dependencyCalls, 0)
assert.deepStrictEqual(Object.keys(Settings), ['resolve'])

// 另在没有宿主能力的上下文中验证加载和解析，访问外部入口即失败。
let sandbox = { module: { exports: {} } }
let blockedGlobals = [
  'require', 'files', 'storages', 'http', 'fetch', 'runtime', 'global',
  'config', 'device', 'java', 'Packages', 'android', 'threads', 'engines',
  'console', 'process', 'setTimeout', 'setInterval', 'sleep',
  'click', 'swipe', 'captureScreen', 'requestScreenCapture'
]
blockedGlobals.forEach(function (name) {
  Object.defineProperty(sandbox, name, {
    get: function () {
      externalCalls++
      throw new Error('禁止访问外部能力：' + name)
    }
  })
})
vm.createContext(sandbox)
new vm.Script(source, { filename: settingsPath }).runInContext(sandbox, { timeout: 1000 })
let isolatedEnabled = vm.runInContext(
  'module.exports.resolve({ brain: { providerOptions: { thinking: { type: "disabled" } } } }).enabled',
  sandbox,
  { timeout: 1000 }
)
assert.strictEqual(isolatedEnabled, false)
assert.strictEqual(externalCalls, 0)
assert.strictEqual(/\bconst\b/.test(source), false)

let defaults = {
  enabled: false,
  runtime: { maxRounds: 15 },
  observe: { ocr: true, accessibility: true, vision: false },
  brain: {
    enabled: false,
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    apiKey: '',
    model: 'deepseek-flash',
    temperature: 0.2,
    maxTokens: 4096,
    timeoutSeconds: 60,
    contextTokens: 32768,
    providerOptions: {}
  },
  vision: {
    enabled: true,
    provider: 'bigmodel',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiKey: '',
    model: 'autoglm-phone',
    timeoutSeconds: 45,
    providerOptions: {}
  }
}
let checks = 0
function test (name, run) {
  run()
  checks++
  console.log('通过：' + name)
}

function invalid (input, field) {
  assert.throws(function () {
    Settings.resolve(input)
  }, function (error) {
    return error.code === 'AGENT_SETTINGS_INVALID' && (!field || error.field === field)
  })
}

function freezeTree (value) {
  if (!value || typeof value !== 'object') return value
  Object.keys(value).forEach(function (key) {
    freezeTree(value[key])
  })
  return Object.freeze(value)
}

test('纯加载与解析无外部访问', function () {
  assert.strictEqual(dependencyCalls, 0)
  assert.strictEqual(externalCalls, 0)
})

test('完整默认结构与独立默认对象', function () {
  assert.deepStrictEqual(Settings.resolve(), defaults)
  assert.deepStrictEqual(Settings.resolve({}), defaults)
  assert.deepStrictEqual(Settings.resolve({ runtime: {}, observe: {}, brain: {}, vision: {} }), defaults)
  let first = Settings.resolve()
  first.runtime.maxRounds = 99
  first.brain.providerOptions.thinking = { type: 'enabled' }
  first.vision.enabled = false
  assert.deepStrictEqual(Settings.resolve(), defaults)
})

test('显式 false 不被默认值重新启用', function () {
  let disabled = {
    enabled: false,
    observe: { ocr: false, accessibility: false, vision: false },
    brain: { enabled: false },
    vision: { enabled: false }
  }
  let result = Settings.resolve(disabled)
  assert.strictEqual(result.enabled, false)
  assert.deepStrictEqual(result.observe, disabled.observe)
  assert.strictEqual(result.brain.enabled, false)
  assert.strictEqual(result.vision.enabled, false)
  assert.strictEqual(Settings.resolve({ brain: { enabled: true } }).enabled, false)
  assert.strictEqual(Settings.resolve({ enabled: true }).brain.enabled, false)
})

test('Provider 枚举、创建预设与显式值', function () {
  let result = Settings.resolve({
    enabled: true,
    runtime: { maxRounds: 1 },
    brain: {
      enabled: true,
      provider: 'openai_compatible',
      baseUrl: 'https://brain.example.invalid/v1',
      apiKey: 'synthetic-brain-key',
      model: 'synthetic-model',
      temperature: 0,
      maxTokens: 1,
      timeoutSeconds: 5,
      contextTokens: 100
    },
    vision: {
      provider: 'openai_compatible',
      baseUrl: 'https://vision.example.invalid/v1',
      apiKey: 'synthetic-vision-key',
      model: 'synthetic-vision',
      timeoutSeconds: 9
    }
  })
  assert.strictEqual(result.enabled, true)
  assert.strictEqual(result.brain.temperature, 0)
  assert.strictEqual(result.brain.apiKey, 'synthetic-brain-key')
  assert.strictEqual(result.brain.model, 'synthetic-model')
  assert.strictEqual(result.vision.timeoutSeconds, 9)
  let compatible = Settings.resolve({
    brain: { provider: 'openai_compatible' },
    vision: { provider: 'openai_compatible' }
  })
  assert.strictEqual(compatible.brain.baseUrl, '')
  assert.strictEqual(compatible.brain.model, '')
  assert.strictEqual(compatible.vision.model, '')
  assert.strictEqual(Settings.resolve({ brain: { baseUrl: '', model: '' } }).brain.baseUrl, '')
  ;['', ' ', 'bad\n', null, 1].forEach(function (provider) {
    invalid({ brain: { provider: provider } }, 'brain.provider')
    invalid({ vision: { provider: provider } }, 'vision.provider')
  })
  ;['custom', 'openai', 'DeepSeek', 'bigmodel'].forEach(function (provider) {
    assert.strictEqual(Settings.resolve({ brain: { provider: provider } }).brain.baseUrl, '')
    assert.strictEqual(Settings.resolve({ vision: { provider: provider } }).vision.provider, provider)
  })
})

test('顶层与分区类型错误拒绝，不将错误视为缺省', function () {
  ;[null, false, 0, '', [], new Date()].forEach(function (value) {
    invalid(value, 'agent_settings')
  })
  ;['runtime', 'observe', 'brain', 'vision'].forEach(function (section) {
    ;[undefined, null, false, 0, '', [], new Date()].forEach(function (value) {
      let input = {}
      input[section] = value
      invalid(input, section)
    })
  })
  ;[undefined, null, 0, 1, 'false', [], {}].forEach(function (value) {
    invalid({ enabled: value }, 'enabled')
    invalid({ brain: { enabled: value } }, 'brain.enabled')
    invalid({ vision: { enabled: value } }, 'vision.enabled')
    ;['ocr', 'accessibility', 'vision'].forEach(function (key) {
      let observe = {}
      observe[key] = value
      invalid({ observe: observe }, 'observe.' + key)
    })
  })
  ;['brain', 'vision'].forEach(function (section) {
    ;['baseUrl', 'apiKey', 'model'].forEach(function (key) {
      ;[undefined, null, 123, false, [], {}].forEach(function (value) {
        let input = {}
        input[section] = {}
        input[section][key] = value
        invalid(input, section + '.' + key)
      })
    })
  })
})

test('数值严格校验，不接受字符串、非有限值或无效范围', function () {
  let fields = [
    ['runtime', 'maxRounds'], ['brain', 'maxTokens'],
    ['brain', 'timeoutSeconds'], ['brain', 'contextTokens'], ['vision', 'timeoutSeconds']
  ]
  fields.forEach(function (entry) {
    ;[undefined, null, '15', false, NaN, Infinity, -Infinity, 0, -1, 1.5, 9007199254740992].forEach(function (value) {
      let input = {}
      input[entry[0]] = {}
      input[entry[0]][entry[1]] = value
      invalid(input, entry.join('.'))
    })
  })
  ;[undefined, null, '0.2', false, NaN, Infinity, -0.1, 2.1].forEach(function (value) {
    invalid({ brain: { temperature: value } }, 'brain.temperature')
  })
  assert.strictEqual(Settings.resolve({ brain: { temperature: 2 } }).brain.temperature, 2)
})

test('深复制嵌套对象与数组，冻结输入保持不变', function () {
  let input = freezeTree({
    runtime: { maxRounds: 20 },
    brain: { providerOptions: { thinking: { type: 'disabled' }, stop: ['a', 'b'], top_p: 0.9 } },
    vision: { providerOptions: { response_format: { type: 'json_object' }, extra: [null, false, 0, { value: 'x' }] } }
  })
  let before = JSON.stringify(input)
  let result = Settings.resolve(input)
  assert.deepStrictEqual(result.brain.providerOptions, input.brain.providerOptions)
  assert.notStrictEqual(result.runtime, input.runtime)
  assert.notStrictEqual(result.brain.providerOptions.thinking, input.brain.providerOptions.thinking)
  assert.notStrictEqual(result.brain.providerOptions.stop, input.brain.providerOptions.stop)
  assert.notStrictEqual(result.vision.providerOptions.extra[3], input.vision.providerOptions.extra[3])
  result.brain.providerOptions.thinking.type = 'enabled'
  result.brain.providerOptions.stop.push('c')
  result.vision.providerOptions.extra[3].value = 'changed'
  assert.strictEqual(JSON.stringify(input), before)
})

test('旧平铺 key 不读取、不回退、无迁移', function () {
  let legacy = {}
  let getterCalls = 0
  let ordinaryLegacy = {}
  ;[
    'agent_enabled', 'agent_max_rounds', 'agent_brain_llm_enabled',
    'agent_brain_llm_provider', 'agent_brain_llm_base_url', 'agent_brain_llm_api_key',
    'agent_brain_llm_model', 'agent_vision_llm_enabled', 'agent_vision_llm_provider',
    'agent_vision_llm_api_key', 'chatglm_api_key', 'agent_settings'
  ].forEach(function (key) {
    Object.defineProperty(legacy, key, {
      enumerable: true,
      get: function () {
        getterCalls++
        throw new Error('不应读取旧字段或外层配置')
      }
    })
    ordinaryLegacy[key] = 'synthetic-ignored-legacy-value'
  })
  invalid(legacy, 'agent_settings')
  assert.strictEqual(getterCalls, 0)
  assert.deepStrictEqual(Settings.resolve(ordinaryLegacy), defaults)
  ordinaryLegacy.enabled = false
  ordinaryLegacy.brain = { enabled: false }
  assert.deepStrictEqual(Settings.resolve(ordinaryLegacy), defaults)
})

test('providerOptions 不接受 JSON 文本或非 JSON 数据', function () {
  ;['brain', 'vision'].forEach(function (section) {
    ;[undefined, null, '{}', [], false, new Date(), { x: undefined }, { x: NaN }, { x: function () {} }].forEach(function (value) {
      let input = {}
      input[section] = { providerOptions: value }
      invalid(input, section + '.providerOptions')
    })
  })
  let circular = {}
  circular.extra = circular
  invalid({ brain: { providerOptions: circular } })
  let deep = {}
  let cursor = deep
  for (let i = 0; i < 33; i++) {
    cursor.extra = {}
    cursor = cursor.extra
  }
  invalid({ brain: { providerOptions: deep } })
  invalid({ brain: { providerOptions: { stop: new Array(2) } } })
  let symbolOptions = {}
  symbolOptions[Symbol('synthetic')] = true
  invalid({ brain: { providerOptions: symbolOptions } })
})

test('providerOptions 必填字段、凭证、目的地和工具参数保护', function () {
  let forbidden = [
    'messages', 'model', 'stream', 'stream_options', 'Authorization',
    'apiKey', 'api_key', 'x-api-key', 'access_token', 'password', 'clientSecret',
    'credentialBaseUrl', 'headers', 'base_url', 'url', 'endpoint', 'body', 'payload',
    'cookie', 'tools', 'tool_choice', 'functions', 'function_call',
    '__proto__', 'constructor', 'prototype'
  ]
  ;['brain', 'vision'].forEach(function (section) {
    forbidden.forEach(function (key) {
      let options = Object.create(null)
      options[key] = 'synthetic-private-value'
      let input = {}
      input[section] = { providerOptions: options }
      invalid(input, section + '.providerOptions')
      input[section].providerOptions = { extra: [options] }
      invalid(input, section + '.providerOptions')
    })
  })
  assert.strictEqual(Object.prototype.polluted, undefined)
})

test('访问器和自定义序列化不执行，错误不泄漏输入值', function () {
  let getterCalls = 0
  let input = {}
  Object.defineProperty(input, 'enabled', {
    get: function () { getterCalls++; return true }
  })
  invalid(input)
  let options = {}
  Object.defineProperty(options, 'extra', {
    enumerable: true,
    get: function () { getterCalls++; return 'private' }
  })
  invalid({ brain: { providerOptions: options } })
  invalid({ brain: { providerOptions: {
    toJSON: function () { getterCalls++; return {} }
  } } })
  assert.strictEqual(getterCalls, 0)
  assert.throws(function () {
    Settings.resolve({ brain: { provider: 'synthetic-secret-value\n' } })
  }, function (error) {
    return error.code === 'AGENT_SETTINGS_INVALID' &&
      error.message.indexOf('synthetic-secret-value') < 0
  })
})

console.log('Agent Settings：' + checks + ' 组测试通过；无配置数据、网络或设备访问。')
