'use strict'
// 离线：完整真实 Provider/答题模块；配置只执行真实持锁读写函数，隔离宿主初始化。
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
// 安全边界由 historyClosureRegression runner 统一安装，不替换其拦截器。
const root = path.resolve(__dirname, "..")
const rules = require(path.join(root, 'lib/AIRequestConfig.js'))
const Provider = require(path.join(root, 'lib/agent/model/OpenAIProvider.js'))
const util = require(path.join(root, 'lib/AIRequestUtil.js'))
let count = 0
function test(name, action) { action(); count++; console.log('ok ' + count + ' ' + name) }
const key = 'fake/key+"秘密'
const validText = '<answer>2</answer><describe>完整解释</describe>'
function record(extra) {
  return Object.assign(rules.getDefaults(), {
    revision: 3, baseUrl: 'https://offline.invalid/v1', credentialBaseUrl: 'https://offline.invalid/v1',
    apiKey: key, model: 'offline-model', retryCount: 1
  }, extra)
}
function response(content = validText) { return JSON.stringify({ choices: [{ message: { content } }] }) }
function run(sequence, extra = {}, diagnostic = true) {
  let time = 0, calls = 0, reads = 0, closes = 0
  const requests = [], budgets = [], logs = [], events = []
  const cancel = Provider.createCancellation()
  const dependencies = {
    clock: () => time, sleep: ms => { time += ms; if (extra.cancelWait) cancel.cancel() }, wallClock: () => 0,
    transport: (request, remaining) => {
      calls++; requests.push(JSON.parse(JSON.stringify(request))); budgets.push(remaining)
      const item = sequence[Math.min(calls - 1, sequence.length - 1)]
      if (item.advance) time += item.advance
      if (item.cancel) cancel.cancel()
      if (item.error) throw item.error
      return { status: item.status || 200, retryAfter: item.retryAfter,
        get text() { reads++; if (item.readError) throw item.readError; return item.text === undefined ? response() : item.text },
        close() { closes++; if (item.closeError) throw item.closeError }
      }
    }
  }
  let result, error
  const configRecord = record(extra.record)
  try {
    if (diagnostic === 'provider' || diagnostic === false || diagnostic === 'throw') {
      if (diagnostic !== false) dependencies.diagnostic = (stage, details) => {
        if (diagnostic === 'throw') throw Error('logger failure')
        events.push({ stage, details })
      }
      result = new Provider(configRecord, dependencies).chat([{ role: 'user', content: extra.content || '题目' }], { cancellation: cancel })
    } else {
      result = util.aiRequest(extra.content || '题目', {
        config: { loadAIRequestConfig() { if (extra.loadError) throw extra.loadError; return configRecord } },
        dependencies, cancellation: cancel, debugInfo: message => { logs.push(message); if (extra.logError) throw Error('logger') }
      })
    }
  } catch (e) { error = e }
  return { result, error, calls, reads, closes, requests, budgets, logs, events, time }
}
function noLeak(logs, secret = key) {
  const all = logs.join('\n')
  for (const value of [secret, JSON.stringify(secret).slice(1, -1), encodeURI(secret), encodeURIComponent(secret), encodeURIComponent(secret).toLowerCase()]) {
    assert.ok(!all.includes(value), 'credential leaked: ' + value)
  }
}
function logged(result, stage) { return result.logs.some(line => line.includes('] ' + stage + ' ')) }
function rawError() {
  const cause = new Error('根因 ' + key)
  const e = new Error('原始故障 ' + key + ' ' + encodeURIComponent(key))
  e.name = 'OfflineSocketError'; e.cause = cause; cause.cause = e
  e.stack = '完整原始栈 ' + key
  return e
}

test('完整请求响应及模型文本，正文只读取/关闭一次', () => {
  const r = run([{}]); assert.strictEqual(r.result, validText)
  assert.deepStrictEqual([r.calls, r.reads, r.closes], [1, 1, 1])
  for (const stage of ['config', 'request', 'response', 'answer.text']) assert.ok(logged(r, stage))
  const request = JSON.parse(r.logs.find(s => s.includes('] request ')).split('] request ')[1])
  assert.strictEqual(request.method, 'POST'); assert.strictEqual(request.request.url, 'https://offline.invalid/v1/chat/completions')
  assert.strictEqual(request.request.payload.stream, false); assert.strictEqual(request.attempt, 1)
  noLeak(r.logs)
})
for (const status of [401, 403, 400, 429, 500, 502, 503, 504]) test('HTTP ' + status + '完整正文及停止', () => {
  const body = '服务诊断正文 ' + key
  const r = run([{ status, text: body }], { record: { retryCount: 0 } })
  assert.ok(r.error); assert.ok(logged(r, 'response')); assert.ok(logged(r, 'retry.stop')); assert.ok(logged(r, 'stop'))
  assert.ok(r.logs.join('').includes('服务诊断正文')); noLeak(r.logs)
})
for (const status of [429, 503]) test('HTTP ' + status + '重试成功复用快照与剩余预算', () => {
  const r = run([{ status, retryAfter: '2', text: 'retry' }, {}])
  assert.strictEqual(r.result, validText); assert.strictEqual(r.calls, 2)
  assert.deepStrictEqual(r.requests[0], r.requests[1]); assert.deepStrictEqual(r.budgets, [300000, 298000])
  assert.ok(logged(r, 'retry')); assert.strictEqual(r.closes, 2)
})
test('模型不存在不重试', () => {
  const r = run([{ status: 503, text: '{"error":{"code":"model_not_found"}}' }])
  assert.strictEqual(r.error.code, 'AI_MODEL_UNAVAILABLE'); assert.strictEqual(r.calls, 1)
})
test('耗尽尝试次数', () => {
  const r = run([{ status: 503, text: '不可用' }]); assert.strictEqual(r.calls, 2)
  assert.ok(r.logs.join('').includes('attempts_exhausted'))
})
test('网络原始type/message/cause/stack与循环异常', () => {
  const r = run([{ error: rawError() }]); assert.strictEqual(r.error.code, 'AI_NETWORK_ERROR')
  assert.ok(logged(r, 'transport.error'))
  for (const value of ['OfflineSocketError', '原始故障', '根因', '完整原始栈', '[Circular]']) assert.ok(r.logs.join('').includes(value))
  noLeak(r.logs)
})
test('读取异常在转换前可见且响应关闭一次', () => {
  const r = run([{ readError: rawError() }]); assert.strictEqual(r.error.code, 'TRANSPORT_RESPONSE_INVALID')
  assert.deepStrictEqual([r.calls, r.reads, r.closes], [1, 1, 1]); assert.ok(logged(r, 'response.read.error')); noLeak(r.logs)
})
test('关闭异常保持抛错契约且原始异常可见', () => {
  const r = run([{ closeError: rawError() }]); assert.ok(r.error); assert.strictEqual(r.closes, 1)
  assert.ok(logged(r, 'response.close.error')); noLeak(r.logs)
})
for (const text of ['非法JSON' + key, '{}', response(''), response('   ')]) test('非法JSON或空内容安全失败 ' + text.slice(0, 12), () => {
  const r = run([{ text }]); assert.strictEqual(r.error.code, 'AI_RESPONSE_INVALID'); assert.strictEqual(r.calls, 1)
  assert.ok(logged(r, 'response')); noLeak(r.logs)
})
test('超时不重置预算', () => {
  const r = run([{ advance: 300001 }]); assert.strictEqual(r.error.code, 'AI_TIMEOUT'); assert.strictEqual(r.calls, 1)
})
test('重试等待耗尽预算', () => {
  const r = run([{ status: 503, retryAfter: '10' }], { record: { timeoutSeconds: 5 } })
  assert.strictEqual(r.error.code, 'AI_TIMEOUT'); assert.strictEqual(r.calls, 1)
  assert.ok(r.logs.join('').includes('budget_exhausted'))
})
test('请求中取消', () => {
  const r = run([{ cancel: true }]); assert.strictEqual(r.error.code, 'AI_CANCELLED'); assert.strictEqual(r.closes, 1)
})
test('退避中取消', () => {
  const r = run([{ status: 503 }], { cancelWait: true }); assert.strictEqual(r.error.code, 'AI_CANCELLED'); assert.strictEqual(r.calls, 1)
})
test('配置读取异常阶段', () => {
  const r = run([{}], { loadError: Error('离线存储异常') }); assert.ok(logged(r, 'config.error')); assert.strictEqual(r.calls, 0)
})
test('配置校验之前登记key', () => {
  const r = run([{}], { record: { model: '', authMode: 'none' } }); assert.ok(logged(r, 'config.error')); noLeak(r.logs)
})
test('URL/正文/残留key常见编码重复替换，无认证头', () => {
  const encoded = encodeURIComponent(key)
  const text = [key, key, encoded, encoded.toLowerCase(), JSON.stringify(key).slice(1, -1)].join(' ')
  const r = run([{ text: response(text) }], { content: text, record: {
    authMode: 'none', baseUrl: 'https://offline.invalid/' + encoded, maxTokens: 123
  } })
  assert.strictEqual(r.result, text); assert.strictEqual(r.requests[0].headers.Authorization, undefined)
  assert.ok(r.logs.join('').includes('max_tokens\\":123') || r.logs.join('').includes('"max_tokens":123'))
  noLeak(r.logs)
})
test('服务正文凭据字段过滤，非key长文本不截断', () => {
  const long = '完整正文'.repeat(5000)
  const text = JSON.stringify({ api_key: 'another-fake-secret', max_tokens: 456, text: long })
  const r = run([{ text: response(text) }]); const all = r.logs.join('')
  assert.ok(!all.includes('another-fake-secret')); assert.ok(all.includes(long)); assert.ok(all.includes('456'))
})
test('日志抛错不影响结果', () => { const r = run([{}], { logError: true }); assert.strictEqual(r.result, validText) })
test('Provider诊断开启/关闭/抛错请求次数参数结果预算完全相同', () => {
  const seq = [{ status: 503 }, {}]
  const results = [false, 'provider', 'throw'].map(mode => run(seq, {}, mode))
  for (const r of results) {
    assert.deepStrictEqual(r.requests, results[0].requests); assert.deepStrictEqual(r.budgets, results[0].budgets)
    assert.deepStrictEqual([r.calls, r.reads, r.closes, r.result], [2, 2, 2, results[0].result])
  }
  assert.strictEqual(results[0].events.length, 0); assert.strictEqual(results[0].logs.length, 0)
})

// 完整答题模块运行，控件/线程仅为设备边界替身，不mock答题或Provider算法。
function questionRun(missing, content) {
  const logs = [], errors = [], actions = []
  const config = { scaleRate: 1, loadAIRequestConfig: () => record({ retryCount: 0 }) }
  const bounds = { left: 10, top: 400, centerX: () => 10, centerY: () => 20 }
  const widget = text => ({ text: () => text, bounds: () => bounds, depth: () => 4 })
  const sandbox = { module: { exports: {} }, runtime: {}, global: {},
    require(name) {
      if (name.includes('OpenAIProvider')) return Provider
      if (name.includes('AIRequestConfig')) return rules
      if (name.includes('config.js')) return () => ({ config })
      if (name.includes('SingletonRequirer')) return () => name => name === 'FloatyUtil'
        ? { setFloatyText() {}, setFloatyInfo() { actions.push('info') } }
        : { pushErrorLog: msg => errors.push(msg), debugInfo: msg => logs.push(msg) }
      throw Error('禁止加载 ' + name)
    },
    selector() { const query = { className: () => query, filter: () => query, depth: () => query,
      findOne: () => missing ? null : widget('题目'), untilFind: () => missing ? [] : [widget('甲'), widget('乙')] }; return query },
    threads: { start(fn) { fn(); return { join() {}, interrupt() { actions.push('interrupt') } } } }
  }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'lib/AIRequestUtil.js'), 'utf8'), sandbox)
  const result = sandbox.module.exports.getQuestionInfo({ debugInfo: msg => logs.push(msg), dependencies: {
    transport: () => ({ status: 200, text: response(content) })
  } })
  return { result, logs, errors, actions }
}
test('题目获取失败返回null并保留线程清理', () => {
  const r = questionRun(true); assert.strictEqual(r.result, null); assert.ok(logged(r, 'question.error')); assert.ok(r.actions.includes('interrupt'))
})
test('无效答案标签不点击返回null', () => {
  const r = questionRun(false, '<answer>3</answer>'); assert.strictEqual(r.result, null); assert.ok(logged(r, 'answer.parse.error'))
  assert.ok(!r.actions.includes('info'))
})
test('有效答案保留坐标解释及关联日志', () => {
  const r = questionRun(false, validText); assert.strictEqual(r.result.describe, '完整解释'); assert.strictEqual(r.result.target.x, 10)
  assert.ok(logged(r, 'question')); assert.ok(logged(r, 'answer.parse'))
  assert.strictEqual(new Set(r.logs.map(s => s.split(']')[0])).size, 1)
})

// 源码截取真实函数声明和入口赋值，保留文件锁/加密/回读/revision算法。
const configSource = fs.readFileSync(path.join(root, 'config_ex.js'), 'utf8')
function storageHarness(input, failure) {
  let stored = input === undefined ? undefined : 'AI_REQUEST_V1:' + Buffer.from(JSON.stringify(input)).toString('base64')
  let locked = false, writes = 0, releases = 0
  function assertLocked() { assert.ok(locked, '持久化必须在锁内') }
  const storage = {
    get() { assertLocked(); if (failure === 'read') throw Error('read'); return stored },
    put(name, value) { assertLocked(); writes++; if (failure === 'put') return false; stored = failure === 'readback' ? 'damaged' : value },
    remove() { assertLocked(); stored = undefined }
  }
  const aes = {
    encrypt(text) { if (failure === 'encrypt') throw Error('encrypt'); return Buffer.from(text).toString('base64') },
    decrypt(text) { return Buffer.from(text, 'base64').toString() }
  }
  const sandbox = { aiConfigRules: rules, config: {}, default_config: { ai_request_config: rules.getDefaults() },
    storageConfig: storage, CONFIG_STORAGE_NAME: 'offline', securityFields: ['ai_request_config'],
    AesUtil: aes, aesKey: 'fake-device-key', storages: { create: () => storage }, context: { getFilesDir: () => 'offline' }, sleep() { throw Error('unexpected lock wait') },
    java: { io: { File: function () {}, RandomAccessFile: function () { this.getChannel = () => ({
      tryLock: () => { assert.ok(!locked); locked = true; return { release() { locked = false; releases++ } } }, close() {}
    }); this.close = () => {} } }, lang: { System: { nanoTime: () => 0 } }, nio: { channels: { OverlappingFileLockException: Error } } }
  }
  let source = configSource.slice(configSource.indexOf('  function withAIRecordLock'), configSource.indexOf('  // 复制公共配置'))
  source += configSource.slice(configSource.indexOf('  config.loadAIRequestConfig ='), configSource.indexOf('  try {\n    config.loadAIRequestConfig()'))
  source += '\n' + configSource.slice(configSource.indexOf('  function getConfigValue'), configSource.indexOf("    if (securityFields.indexOf(key) > -1 && configValue)")) + '\nreturn configValue\n}'
  vm.runInNewContext(source, sandbox)
  return { config: sandbox.config, load: () => sandbox.config.loadAIRequestConfig(), save: req => sandbox.config.saveAIRequestConfig(req),
    reset: () => sandbox.config.resetAIRequestConfig(), stored: () => stored, writes: () => writes, releases: () => releases,
    migrate: sandbox.migrateAIRecordTimeout }
}
function legacy(timeout) { const r = record({ timeoutSeconds: timeout }); delete r.timeoutMigrationVersion; return r }
test('默认及缺字段300，UI metadata同步，Agent默认不变', () => {
  assert.strictEqual(rules.getDefaults().timeoutSeconds, 300); assert.strictEqual(rules.normalize({}).timeoutSeconds, 300)
  assert.deepStrictEqual(rules.getMetadata().limits.timeoutSeconds, [5, 300])
  const settings = require(path.join(root, 'lib/agent/Settings.js')).resolve()
  assert.strictEqual(settings.brain.timeoutSeconds, 60)
  assert.strictEqual(new Provider({}).timeout, 60)
})
for (const seconds of [5, 300]) test('允许保存及请求 ' + seconds, () => {
  assert.strictEqual(rules.resolveForRequest(record({ timeoutSeconds: seconds })).timeoutSeconds, seconds)
  const h = storageHarness(record()); const next = h.save({ expectedRevision: 3, config: { timeoutSeconds: seconds } })
  assert.strictEqual(next.timeoutSeconds, seconds); assert.strictEqual(h.load().timeoutSeconds, seconds)
  const r = run([{}], { record: { timeoutSeconds: seconds } }); assert.strictEqual(r.budgets[0], seconds * 1000)
})
for (const seconds of [4, 301, 5.5]) test('拒绝非法预算 ' + seconds, () => {
  assert.throws(() => rules.validateForSave(record({ timeoutSeconds: seconds })), e => e.code === 'AI_CONFIG_INVALID')
})
test('旧60加锁升级/加密持久化/revision递增/幂等', () => {
  const h = storageHarness(legacy(60)); const next = h.load()
  assert.strictEqual(next.timeoutSeconds, 300); assert.strictEqual(next.revision, 4); assert.strictEqual(next.apiKey, key)
  assert.strictEqual(next.timeoutMigrationVersion, 1); assert.ok(h.stored().startsWith('AI_REQUEST_V1:')); assert.ok(!h.stored().includes(key))
  assert.strictEqual(h.load().revision, 4); assert.strictEqual(h.writes(), 1); assert.strictEqual(h.releases(), 2)
})
for (const seconds of [5, 90, 120, 300]) test('其他旧超时不变 ' + seconds, () => {
  const h = storageHarness(legacy(seconds)); const next = h.load(); assert.strictEqual(next.timeoutSeconds, seconds)
  const expected = Object.assign({}, legacy(seconds), { revision: 4, timeoutMigrationVersion: 1 })
  assert.strictEqual(JSON.stringify(next), JSON.stringify(rules.normalize(expected)))
})
test('迁移后主动设回60重载不覆盖', () => {
  const h = storageHarness(legacy(60)); h.load(); h.save({ expectedRevision: 4, config: { timeoutSeconds: 60 } })
  assert.strictEqual(h.load().timeoutSeconds, 60); assert.strictEqual(h.writes(), 2)
})
test('保存前重读迁移使旧草稿冲突', () => {
  const h = storageHarness(legacy(60))
  assert.throws(() => h.save({ expectedRevision: 3, config: { timeoutSeconds: 90 } }), e => e.code === 'AI_CONFIG_CONFLICT')
  assert.strictEqual(h.load().timeoutSeconds, 300)
})
test('缺记录不写入，重置携带当前标识', () => {
  const h = storageHarness(); assert.strictEqual(h.load().timeoutSeconds, 300); assert.strictEqual(h.writes(), 0)
  assert.strictEqual(h.reset().timeoutMigrationVersion, 1); assert.strictEqual(h.load().revision, 1)
})
for (const failure of ['read', 'encrypt', 'put', 'readback']) test('迁移失败安全失败 ' + failure, () => {
  const h = storageHarness(legacy(60), failure)
  assert.throws(h.load, e => e.code === 'AI_STORAGE_ERROR')
  assert.strictEqual(h.config.ai_request_config.apiKey, ''); assert.strictEqual(h.releases(), 1)
})
test('迁移标识不可编辑及未来标识拒绝', () => {
  assert.throws(() => rules.prepareSave(record(), { expectedRevision: 3, config: { timeoutMigrationVersion: 0 } }))
  assert.throws(() => rules.normalize(record({ timeoutMigrationVersion: 2 })))
})
test('旧备份迁移、新备份60保持（实际导入所用函数）', () => {
  const h = storageHarness(); assert.strictEqual(h.migrate(rules.validateForSave(legacy(60))).timeoutSeconds, 300)
  assert.strictEqual(h.migrate(rules.validateForSave(record({ timeoutSeconds: 60 }))).timeoutSeconds, 60)
  assert.match(configSource, /aiImportValue = migrateAIRecordTimeout\(aiConfigRules.validateForSave/)
  assert.match(configSource, /aiOverwriteValue.timeoutMigrationVersion = aiOverwriteCurrent.timeoutMigrationVersion/)
})
test('迁移revision上界不写入无效记录', () => {
  const h = storageHarness(Object.assign(legacy(60), { revision: 9007199254740990 }))
  assert.throws(h.load, e => e.code === 'AI_STORAGE_ERROR'); assert.strictEqual(h.writes(), 0)
})
test('不可序列化诊断对象不回退打印且不影响结果', () => {
  let calls = 0
  const poison = { toString() { throw Error('private') } }
  Object.defineProperty(poison, 'message', { get() { throw Error('private') } })
  const logs = []
  assert.strictEqual(util.aiRequest('题目', { config: { loadAIRequestConfig: () => record() }, debugInfo: msg => logs.push(msg),
    dependencies: { transport() { calls++; return { status: 200, text: response(), retryAfter: poison } } }
  }), validText)
  assert.strictEqual(calls, 1); assert.ok(!logs.join('').includes('private'))
})
test('非凭据monkey/max_tokens正文完整', () => {
  const r = run([{ text: response('monkey=banana max_tokens=123') }])
  assert.ok(r.logs.join('').includes('monkey=banana max_tokens=123'))
})
test('真实Brain/Vision默认接线不产生日志', () => {
  const Brain = require(path.join(root, 'lib/agent/model/BrainClient.js')).BrainClient
  const Vision = require(path.join(root, 'lib/agent/model/VisionClient.js')).VisionClient
  let calls = 0
  const dependencies = { transport() { calls++; return { status: 200, text: response() } } }
  const settings = { enabled: true,
    brain: { enabled: true, baseUrl: 'https://offline.invalid/v1', model: 'offline', apiKey: 'fake-client-key' },
    vision: { enabled: true, provider: 'openai_compatible', baseUrl: 'https://offline.invalid/v1', model: 'offline', apiKey: 'fake-client-key' }
  }
  const brain = new Brain({ settings, dependencies })
  assert.strictEqual(brain.chat([{ role: 'user', content: '题目' }], { enabled: true }).content, validText)
  const vision = new Vision({ settings, dependencies })
  assert.strictEqual(vision.requestImageBase64('ZmFrZQ==', 'offline').text, validText)
  assert.strictEqual(calls, 2); assert.strictEqual(dependencies.diagnostic, undefined)
})
test('原生OkHttp真实分支只消费正文一次并关闭（宿主边界替身）', () => {
  let reads = 0, closes = 0, calls = 0
  const nativeResponse = { code: () => 200, body: () => ({ string() { reads++; return response() } }), header: () => null, close() { closes++ } }
  function Builder() {}
  for (const method of ['connectTimeout', 'readTimeout', 'writeTimeout', 'followRedirects', 'followSslRedirects', 'retryOnConnectionFailure', 'callTimeout', 'url', 'post', 'addHeader']) {
    Builder.prototype[method] = function () { return this }
  }
  Builder.prototype.build = function () { return { newCall() { return { execute() { calls++; return nativeResponse }, cancel() {} } } } }
  const sandbox = { module: { exports: {} },
    require(name) { if (name.includes('AIRequestConfig')) return rules; if (name.includes('Redaction')) return require(path.join(root, 'lib/agent/storage/Redaction.js')); throw Error('禁止加载 ' + name) },
    java: { util: { concurrent: { TimeUnit: { MILLISECONDS: 1 } } } },
    Packages: { okhttp3: { OkHttpClient: { Builder }, Request: { Builder }, RequestBody: { create: () => ({}) }, MediaType: { parse: value => value } } }
  }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'lib/agent/model/OpenAIProvider.js'), 'utf8'), sandbox)
  const events = []
  const result = new sandbox.module.exports(record(), { clock: () => 0, diagnostic: stage => events.push(stage) }).chat([])
  assert.strictEqual(result.content, validText); assert.deepStrictEqual([calls, reads, closes], [1, 1, 1]); assert.ok(events.includes('response'))
})
test('已知key嵌套JSON转义不泄露', () => {
  const nested = JSON.stringify({ text: JSON.stringify({ content: key }) })
  const r = run([{ text: response(nested) }], { content: nested })
  assert.strictEqual(r.result, nested); noLeak(r.logs)
  assert.ok(!r.logs.join('').includes('fake/key'))
})
test('嵌套凭据含转义引号不泄漏尾部，非key JSON格式完整', () => {
  const body = ' { "api_key" : "unknown-\\\"credential-tail", "text" : "保持正文", "max_tokens": 9 } '
  const r = run([{ text: response(body) }])
  const all = r.logs.join('')
  assert.ok(!all.includes('credential-tail')); assert.ok(!all.includes('unknown-'))
  const event = JSON.parse(r.logs.find(s => s.includes('] response ')).split('] response ')[1])
  assert.strictEqual(JSON.parse(event.text).choices[0].message.content,
    ' { "api_key" : "[KEY]", "text" : "保持正文", "max_tokens": 9 } ')
})
test('Unicode JSON及表单URL编码key不泄漏', () => {
  const secret = 'fake key/秘密'
  const unicode = secret.split('').map(c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')).join('')
  const form = encodeURIComponent(secret).replace(/%20/g, '+')
  const r = run([{ text: response(unicode + ' ' + form) }], { record: { apiKey: secret } })
  assert.ok(!r.logs.join('').includes('fake+key')); assert.ok(!r.logs.join('').includes('u0066'))
})
test('Java原始message/cause/逐帧堆栈完整过滤', () => {
  const javaError = {
    getClass: () => ({ getName: () => 'java.net.OfflineException' }),
    getMessage: () => '原生根因 ' + key,
    getCause: () => ({ getMessage: () => '原生cause ' + key }),
    getStackTrace: () => [{ toString: () => '原生帧1 ' + key }, { toString: () => '原生帧2' }]
  }
  const r = run([{ error: Object.assign(Error('网络失败'), { javaException: javaError }) }])
  for (const value of ['原生根因', '原生cause', '原生帧1', '原生帧2']) assert.ok(r.logs.join('').includes(value))
  noLeak(r.logs)
})
test('真实导入导出保留一次迁移标识及主动60', () => {
  const h = storageHarness(legacy(60))
  const backup = h.config.exportLogicalConfig()
  assert.strictEqual(backup.config.ai_request_config.timeoutSeconds, 300)
  assert.strictEqual(backup.config.ai_request_config.timeoutMigrationVersion, 1)
  h.save({ expectedRevision: 4, config: { timeoutSeconds: 60 } })
  const restored = storageHarness()
  restored.config.importLogicalConfig(h.config.exportLogicalConfig())
  assert.strictEqual(restored.load().timeoutSeconds, 60)
  assert.strictEqual(restored.load().timeoutMigrationVersion, 1)
  assert.strictEqual(restored.load().apiKey, key)
  const old = storageHarness()
  old.config.importLogicalConfig({ formatVersion: 1, config: { ai_request_config: legacy(60) } })
  assert.strictEqual(old.load().timeoutSeconds, 300)
})
test('真实导入拒绝覆盖未来迁移版本及迁移revision失败', () => {
  for (const input of [record({ timeoutMigrationVersion: 2 }), Object.assign(legacy(60), { revision: 9007199254740990 })]) {
    const h = storageHarness(input)
    assert.throws(() => h.config.importLogicalConfig({ formatVersion: 1, config: { ai_request_config: record() } }), e => e.code === 'AI_STORAGE_ERROR')
    assert.strictEqual(h.writes(), 0); assert.strictEqual(h.releases(), 1)
  }
})
test('读取失败清理时关闭异常也保留原始原因', () => {
  const r = run([{ readError: Error('读取根因'), closeError: Error('清理关闭根因') }])
  assert.ok(logged(r, 'response.close.error')); assert.ok(r.logs.join('').includes('清理关闭根因'))
  assert.strictEqual(r.closes, 1)
})
test('异常toJSON不能在安全投影后执行并泄漏凭据', () => {
  const error = Error('保留故障原因')
  error.toJSON = () => ({ leaked: key })
  const r = run([{ error }])
  assert.ok(logged(r, 'transport.error')); assert.ok(r.logs.join('').includes('保留故障原因'))
  noLeak(r.logs)
})
console.log("PASS " + count + " synthetic regressions; Java/AES/device remain unverified")
