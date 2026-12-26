// 只读取白名单源代码；所有业务执行在屏蔽设备、存储和网络的内存 VM 中。
let assert = require('assert')
let fs = require('fs')
let path = require('path')
let vm = require('vm')
let root = path.resolve(__dirname, '../..')
let allowed = [
  'lib/AIRequestConfig.js',
  'lib/agent/Settings.js',
  'lib/agent/model/OpenAIProvider.js',
  'lib/agent/model/BrainClient.js',
  'lib/agent/storage/Redaction.js'
]
let sources = {}
allowed.forEach(function (name) {
  sources[name] = fs.readFileSync(path.join(root, name), 'utf8')
})
let externalCalls = 0
function denied () {
  externalCalls++
  throw new Error('unexpected external capability')
}
let context = vm.createContext({
  assert: assert,
  console: console,
  files: { exists: denied, read: denied, write: denied },
  storages: { create: denied },
  http: { request: denied, post: denied },
  runtime: null,
  sleep: denied,
  importClass: denied
})
let modules = {}
function load (name) {
  if (!Object.prototype.hasOwnProperty.call(sources, name)) {
    throw new Error('unapproved dependency: ' + name)
  }
  if (modules[name]) return modules[name].exports
  let loaded = { exports: {} }
  modules[name] = loaded
  let localRequire = function (request) {
    return load(path.posix.normalize(path.posix.join(path.posix.dirname(name), request)))
  }
  let wrapper = vm.runInContext('(function (require, module, exports) {\n' + sources[name] + '\n})', context)
  wrapper(localRequire, loaded, loaded.exports)
  return loaded.exports
}
context.Settings = load('lib/agent/Settings.js')
context.Provider = load('lib/agent/model/OpenAIProvider.js')
context.Brain = load('lib/agent/model/BrainClient.js').BrainClient
context.Redaction = load('lib/agent/storage/Redaction.js')
vm.runInContext(`
  let checks = 0
  function test (name, run) {
    run()
    checks++
    console.log('通过：' + name)
  }
  test('transport 数值状态与可重复 body', function () {
    let reads = 0
    let closes = 0
    let raw = {
      status: 200,
      get text () {
        reads++
        return '{"ok":true}'
      },
      retryAfter: '2',
      close: function () {
        assert.strictEqual(this, raw)
        closes++
      }
    }
    let provider = new Provider({}, { transport: function () { return raw } })
    let response = provider.executeRequest({}, 100)
    assert.strictEqual(response.status, 200)
    assert.strictEqual(response.text, '{"ok":true}')
    assert.strictEqual(response.retryAfter, '2')
    Object.defineProperty(raw, 'text', { value: '{"ok":false}' })
    assert.strictEqual(response.body.string(), response.text)
    assert.strictEqual(response.body.string(), response.text)
    assert.strictEqual(response.body.json().ok, true)
    response.body.json().ok = false
    assert.strictEqual(response.body.json().ok, true)
    response.close()
    assert.strictEqual(reads, 1)
    assert.strictEqual(closes, 1)
  })
  test('transport 严格状态边界与字符串正文', function () {
    ;[100, 200, 599].forEach(function (status) {
      let provider = new Provider({}, {
        transport: function () { return { status: status, text: '' } }
      })
      let response = provider.executeRequest({}, 10)
      assert.strictEqual(response.status, status)
      assert.strictEqual(response.body.string(), '')
      assert.strictEqual(response.close, null)
    })
  })
  test('transport 坏形状不被当成网络重试', function () {
    let alternativeCalls = 0
    function alternative () {
      alternativeCalls++
      return '{"ok":true}'
    }
    let shapes = [
      null, [], {}, '{"ok":true}',
      { statusCode: 200, text: '{}' }, { statusCode: '200', text: '{}' },
      { status: 200 }, { status: 200, body: '{}' }, { status: 200, body: 7 },
      { status: 200, body: { string: alternative } },
      { status: 200, body: { json: alternative } },
      { status: 200, body: { ok: true } },
      { status: 200, string: alternative }, { status: 200, json: alternative }
    ]
    ;[undefined, null, true, '', '200', NaN, Infinity, -Infinity, 99, 600, 200.5,
      new Number(200)].forEach(function (status) {
      shapes.push({ status: status, statusCode: 200, text: '{}' })
    })
    ;[null, 7, true, {}, new String('{}'), alternative].forEach(function (text) {
      shapes.push({ status: 200, text: text, body: { string: alternative } })
    })
    shapes.forEach(function (shape) {
      let calls = 0
      let closes = 0
      if (shape && typeof shape === 'object' && !Array.isArray(shape)) {
        shape.close = function () { closes++ }
      }
      let provider = new Provider({
        provider: 'openai_compatible', baseUrl: 'https://example.test',
        model: 'fixture', apiKey: 'synthetic', retryCount: 2
      }, {
        clock: function () { return 0 },
        sleep: function () { assert.fail('invalid response must not retry') },
        transport: function () { calls++; return shape }
      })
      assert.throws(function () { provider.chat([]) }, function (error) {
        assert.strictEqual(error.code, 'TRANSPORT_RESPONSE_INVALID')
        assert.strictEqual(error.retryable, false)
        return true
      })
      assert.strictEqual(calls, 1)
      assert.strictEqual(closes, shape && typeof shape.close === 'function' ? 1 : 0)
    })
    assert.strictEqual(alternativeCalls, 0)
  })
  test('transport 异常与 cause 脱敏并保留错误元信息', function () {
    let cause = new Error('authorization=Bearer synthetic-secret-value')
    cause.code = 'UPSTREAM'
    cause.statusCode = 429
    cause.cause = new Error('refreshToken=synthetic-secret-value')
    cause.cause.httpStatus = 502
    let original = new Error('apiKey=synthetic-secret-value')
    original.code = 'TRANSPORT_FAILED'
    original.status = 503
    original.statusCode = 503
    original.retryable = true
    original.retryAfterMs = 1000
    original.cause = cause
    let provider = new Provider({}, { transport: function () { throw original } })
    assert.throws(function () { provider.executeRequest({}, 10) }, function (error) {
      assert.notStrictEqual(error, original)
      assert.strictEqual(error.code, 'TRANSPORT_FAILED')
      assert.strictEqual(error.status, 503)
      assert.strictEqual(error.statusCode, 503)
      assert.strictEqual(error.retryable, true)
      assert.strictEqual(error.retryAfterMs, 1000)
      assert.strictEqual(error.cause.statusCode, 429)
      assert.strictEqual(error.cause.code, 'UPSTREAM')
      assert.strictEqual(error.cause.cause.httpStatus, 502)
      assert.strictEqual(JSON.stringify(error).indexOf('synthetic-secret-value'), -1)
      ;[error, error.cause, error.cause.cause].forEach(function (item) {
        assert.strictEqual(item.message.indexOf('synthetic-secret-value'), -1)
        assert.strictEqual(item.stack.indexOf('synthetic-secret-value'), -1)
      })
      return true
    })
    assert.strictEqual(original.message, 'apiKey=synthetic-secret-value')
    assert.strictEqual(cause.message, 'authorization=Bearer synthetic-secret-value')
  })
  test('transport 正文读取与 close 异常递归脱敏', function () {
    let failure = new Error('apiKey=synthetic-secret-value')
    failure.cause = new Error('access_token=synthetic-secret-value')
    failure.cause.statusCode = 502
    function assertSafe (error) {
      ;[error, error.cause].forEach(function (item) {
        assert.strictEqual(item.message.indexOf('synthetic-secret-value'), -1)
        assert.strictEqual(item.stack.indexOf('synthetic-secret-value'), -1)
      })
      assert.strictEqual(error.cause.statusCode, 502)
      return true
    }
    let closes = 0
    let provider = new Provider({}, { transport: function () {
      return {
        status: 200,
        get text () { throw failure },
        close: function () { closes++ }
      }
    } })
    assert.throws(function () { provider.executeRequest({}, 10) }, function (error) {
      assert.strictEqual(error.code, 'TRANSPORT_RESPONSE_INVALID')
      return assertSafe(error.cause)
    })
    assert.strictEqual(closes, 1)
    let closingProvider = new Provider({}, { transport: function () {
      return { status: 200, text: '{}', close: function () { closes++; throw failure } }
    } })
    let response = closingProvider.executeRequest({}, 10)
    assert.throws(function () { response.close() }, assertSafe)
    assert.strictEqual(closes, 2)
  })
  test('provider 包装保持依赖且不污染原对象', function () {
    let provider = new Provider({ model: 'base', temperature: 0.2 }, { transport: function () {} })
    let first = provider.withOptions({ model: 'first' })
    let second = first.withOptions({ temperature: 0.7 })
    assert.strictEqual(second instanceof Provider, true)
    assert.strictEqual(second.model, 'first')
    assert.strictEqual(second.temperature, 0.7)
    assert.strictEqual(second.dependencies, provider.dependencies)
    assert.strictEqual(first.temperature, 0.2)
    assert.strictEqual(provider.model, 'base')
  })
  test('Brain 默认工厂纯构造与注入工厂链式配置', function () {
    let settings = Settings.resolve({ enabled: true, brain: { enabled: true, apiKey: 'synthetic' } })
    let plain = new Brain({ settings: settings })
    assert.strictEqual(typeof plain.providerFactory, 'function')
    let captured
    let client = new Brain({ settings: settings, dependencies: {
      providerFactory: function (config) {
        captured = config
        return { chat: function (messages, options) { return options } }
      }
    } })
    let wrapped = client.withOptions({ model: 'first' }).withOptions({ temperature: 0.8 })
    let result = wrapped.chat([], { model: 'second', enabled: true })
    assert.strictEqual(captured.model, 'second')
    assert.strictEqual(captured.temperature, 0.8)
    assert.strictEqual(result.model, 'second')
    assert.strictEqual(client.requestOptions.model, undefined)
    assert.throws(function () {
      new Brain({ settings: settings, dependencies: { providerFactory: null } })
    })
  })
  test('API 脱敏识别凭证并保留无关字段', function () {
    let input = {
      authorization: 'secret', cookie: 'secret', apiKey: 'secret',
      refreshToken: 'secret', access_token: 'secret', monkey: 'value', api_key_version: 2
    }
    let output = Redaction.api.sanitize(input)
    assert.strictEqual(output.monkey, 'value')
    assert.strictEqual(output.api_key_version, 2)
    ;['authorization', 'cookie', 'apiKey', 'refreshToken', 'access_token'].forEach(function (key) {
      assert.notStrictEqual(output[key], 'secret')
    })
  })
  test('Settings 拒绝访问器 Symbol null 与非有限数', function () {
    let getterCalls = 0
    let input = {}
    Object.defineProperty(input, 'unknown', { get: function () { getterCalls++; return true } })
    assert.throws(function () { Settings.resolve(input) })
    assert.strictEqual(getterCalls, 0)
    let symbolic = {}
    symbolic[Symbol('unknown')] = true
    assert.throws(function () { Settings.resolve(symbolic) })
    ;[null, NaN, Infinity].forEach(function (value) {
      assert.throws(function () { Settings.resolve({ runtime: { maxRounds: value } }) })
    })
    assert.throws(function () { Settings.resolve({ brain: null }) })
    assert.throws(function () { Settings.resolve({ brain: { providerOptions: null } }) })
    assert.strictEqual(Settings.resolve({ agent_ai_enable: true }).enabled, false)
  })
  console.log('Agent model contracts: ' + checks + ' passed')
`, context)
assert.strictEqual(externalCalls, 0)
