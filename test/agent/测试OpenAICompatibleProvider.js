const assert = require('assert')
const Provider = require('../../lib/agent/model/OpenAIProvider.js')
const BrainClient = require('../../lib/agent/model/BrainClient.js').BrainClient
// 通用请求先校验配置；传输本身不承担 Agent 门禁或历史配置转换。
function createProvider (settings, dependencies) {
  return new Provider(Rules.resolveForRequest(settings), dependencies)
}
const Rules = require('../../lib/AIRequestConfig.js')
function settings (changes) {
  return Object.assign(
    Rules.getDefaults(),
    {
      baseUrl: 'https://example.test/gateway/v2',
      model: 'test-model',
      apiKey: 'synthetic-key',
      credentialBaseUrl: 'https://example.test/gateway/v2'
    },
    changes || {})
}
function success () {
  return {
    status: 200,
    text: JSON.stringify(
      {
        id: 'id',
        model: 'actual-model',
        choices: [{ message: { content: 'answer' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 2, completion_tokens: 3 }
      })
  }
}
let calls = 0
let closes = 0
let now = 0
let captured
function deps (results) {
  return {
    clock: () => now,
    sleep: ms => {
      now += ms
    },
    transport: request => {
      calls++
      captured = request
      const r = results.shift()
      if (r instanceof Error) {
        throw r
      }
      return Object.assign(r, { close: () => closes++ })
    }
  }
}
let p = createProvider(settings({ temperature: 0 }), deps([success()]))
let result = p.chat([{ role: 'user', content: 'test' }], { model: 'forbidden-override', apiKey: 'other' })
assert.equal(result.content, 'answer')
assert.equal(result.model, 'actual-model')
assert.equal(result.usage.totalTokens, 5)
assert.equal(result.responseId, 'id')
assert.equal(result.finishReason, 'stop')
assert.equal(captured.url, 'https://example.test/gateway/v2/chat/completions')
assert.equal(captured.payload.model, 'test-model')
assert.equal(captured.payload.temperature, 0)
assert.ok(!('max_tokens' in captured.payload))
assert.equal(captured.headers.Authorization, 'Bearer synthetic-key')
assert.equal(closes, 1)
for (const baseUrl of [
  'https://example.test',
  'https://example.test/v1/',
  'https://example.test/prefix/v4///'
]) {
  const normalized = baseUrl.replace(/\/+$/, '')
  createProvider(
    settings({ baseUrl, credentialBaseUrl: normalized, authMode: 'none' }),
    deps([success()])
  ).chat(
    []
  )
  assert.equal(captured.url, normalized + '/chat/completions')
  assert.ok(!captured.headers.Authorization)
}
for (const invalid of [
  { model: '' },
  { protocol: 'responses' },
  { apiKey: '' },
  { baseUrl: 'http://example.test' },
  { baseUrl: 'https://user:pw@example.test' },
  { baseUrl: 'https://example.test/v1?key=x' },
  { baseUrl: 'https://example.test/chat/completions' },
  { timeoutSeconds: NaN },
  { retryCount: 4 },
  { temperature: -1 }
]) {
  const before = calls
  assert.throws(
    () => createProvider(settings(invalid), deps([success()])),
    e => e.code === 'AI_CONFIG_INVALID'
  )
  assert.equal(calls, before)
}
for (const status of [301, 400, 401, 403, 404, 422, 501]) {
  const before = calls
  assert.throws(
    () => createProvider(
      settings(),
      deps([{ status, text: 'synthetic-key must not leak' }, success()])
    ).chat([]),
    e => !e.message.includes('synthetic-key') && !e.retryable
  )
  assert.equal(calls, before + 1)
}
for (const status of [429, 500, 502, 503, 504]) {
  const before = calls
  assert.equal(
    createProvider(settings(), deps([{ status, retryAfter: '2', text: '{}' }, success()])).chat(
      []
    ).content,
    'answer'
  )
  assert.equal(calls, before + 2)
}
for (const text of [
  '',
  'not json',
  '"string"',
  '{}',
  '{"choices":[]}',
  '{"choices":[{"message":{"content":{}}}]}',
  '{"choices":[{"message":{"content":" "}}]}'
]) {
  const before = calls
  assert.throws(
    () => createProvider(settings(), deps([{ status: 200, text }, success()])).chat([]),
    e => e.code === 'AI_RESPONSE_INVALID'
  )
  assert.equal(calls, before + 1)
}
assert.throws(
  () => createProvider(
    settings(),
    deps([{ status: 404, text: '{"error":{"code":"model_not_found"}}' }])
  ).chat([]),
  e => e.code === 'AI_MODEL_UNAVAILABLE'
)
for (const status of [429, 503]) {
  const before = calls
  assert.throws(
    () => createProvider(settings(), deps([
      { status, text: '{"error":{"code":"model_not_available"}}' },
      success()
    ])).chat([]),
    e => e.code === 'AI_MODEL_UNAVAILABLE' && !e.retryable
  )
  assert.equal(calls, before + 1, 'known unavailable models must not be retried')
}
assert.equal(
  createProvider(settings(), deps([new Error('private endpoint/key'), success()])).chat([]).content,
  'answer'
)
const cancel = Provider.createCancellation()
cancel.cancel()
const beforeCancel = calls
assert.throws(
  () => createProvider(settings(), deps([success()])).chat([], { cancellation: cancel }),
  e => e.code === 'AI_CANCELLED'
)
assert.equal(calls, beforeCancel)
const during = Provider.createCancellation()
assert.throws(
  () => createProvider(settings(), {
    clock: () => now,
    sleep: ms => {
      now += ms
      during.cancel()
    },
    transport: () => ({ status: 429, text: '{}' })
  }).chat([], { cancellation: during }),
  e => e.code === 'AI_CANCELLED'
)
assert.throws(
  () => createProvider(settings({ timeoutSeconds: 5 }), {
    clock: () => now,
    transport: () => {
      now += 5001
      return success()
    }
  }).chat([]),
  e => e.code === 'AI_TIMEOUT'
)
const brain = new BrainClient({
  settings: { enabled: true, brain: { enabled: true, apiKey: 'brain-key' } },
  dependencies: deps([success()])
})
assert.throws(
  () => brain.chat([], { mockResponse: 'mock' }),
  e => e.code === 'AGENT_BRAIN_DISABLED'
)
assert.equal(brain.chat([], { enabled: true, mockResponse: 'mock' }), 'mock')
brain.chat([], { enabled: true })
assert.equal(captured.url, 'https://api.deepseek.com/chat/completions')
assert.equal(captured.payload.max_tokens, 4096)
assert.equal(captured.payload.temperature, 0.2)
const compatibleBrain = new BrainClient({
  settings: { enabled: true, brain: {
    enabled: true, provider: 'openai_compatible',
    baseUrl: 'https://compatible.test/v3', apiKey: 'synthetic-key', model: 'fixture'
  } },
  dependencies: deps([success()])
})
compatibleBrain.chat([], { enabled: true, maxTokens: 800, temperature: 0 })
assert.equal(captured.url, 'https://compatible.test/v3/chat/completions')
assert.equal(captured.payload.max_tokens, 800)
assert.equal(captured.payload.temperature, 0)
// Exercise the real executeRequest branch with Java/OkHttp doubles, not mockResponse.
let nativeClosed = 0
let timerCancelled = 0
let timeoutSupported = true
let nativeThrows = false
let nativeOptions = {}
let nativeCancelCount = 0
const nativeCall = {
  cancel: () => nativeCancelCount++,
  execute: () => {
    if (nativeThrows) {
      throw new Error('private network details')
    }
    return {
      code: () => 200,
      header: () => null,
      body: () => ({ string: () => success().text }),
      close: () => nativeClosed++
    }
  }
}
function ClientBuilder () {
  for (const name of [
    'connectTimeout',
    'readTimeout',
    'writeTimeout',
    'followRedirects',
    'followSslRedirects',
    'retryOnConnectionFailure'
  ]) {
    this[name] = value => {
      nativeOptions[name] = value
      return this
    }
  }
  this.callTimeout = value => {
    if (!timeoutSupported) {
      throw new Error('unsupported')
    }
    nativeOptions.callTimeout = value
    return this
  }
  this.build = () => ({ newCall: () => nativeCall })
}
function RequestBuilder () {
  this.url = () => this
  this.post = () => this
  this.addHeader = () => this
  this.build = () => ({})
}
global.Packages = {
  okhttp3: {
    OkHttpClient: { Builder: ClientBuilder },
    Request: { Builder: RequestBuilder },
    MediaType: { parse: v => v },
    RequestBody: { create: () => ({}) }
  }
}
global.java = {
  util: {
    concurrent: { TimeUnit: { MILLISECONDS: 'ms' } },
    TimerTask: function () {},
    Timer: function () {
      this.schedule = task => {
        nativeOptions.timer = task
      }
      this.cancel = () => timerCancelled++
      this.purge = () => {}
    }
  },
  lang: { System: { nanoTime: () => now * 1000000 } }
}
global.JavaAdapter = function (type, methods) {
  return methods
}
const nativeProvider = createProvider(settings({ retryCount: 0 }), { clock: () => now })
assert.equal(nativeProvider.chat([]).content, 'answer')
assert.equal(nativeClosed, 1)
assert.equal(nativeOptions.followRedirects, false)
assert.equal(nativeOptions.followSslRedirects, false)
assert.equal(nativeOptions.retryOnConnectionFailure, false)
timeoutSupported = false
nativeProvider.chat([])
assert.equal(timerCancelled, 1)
assert.equal(nativeClosed, 2)
nativeOptions.timer.run()
assert.equal(nativeCancelCount, 1)
nativeThrows = true
assert.throws(
  () => nativeProvider.chat([]),
  e => e.code === 'AI_NETWORK_ERROR' && !e.message.includes('private')
)
assert.equal(timerCancelled, 2)
delete global.Packages
delete global.java
delete global.JavaAdapter
console.log(
  'OpenAICompatibleProvider offline tests passed (including mocked native transport; no native/network calls)'
)
