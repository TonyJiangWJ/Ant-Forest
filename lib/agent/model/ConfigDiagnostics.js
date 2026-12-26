// Agent 私有来源和只读诊断；不加载 Runtime、答题配置或日志。
let agentDiagSettings = require('../Settings.js')
let agentDiagMetadata = require('./ProviderMetadata.js')
let agentDiagRules = require('../../AIRequestConfig.js')
let agentDiagProvider = require('./OpenAIProvider.js')
let agentDiagVision = require('./VisionClient.js')
let agentDiagImage = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAeklEQVR4nO3PUQkAIBTAwBfJqEYymiH8OITBAtxm7fN1wwUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWPHYBHrcBaQ18gA8AAAAASUVORK5CYII='
let agentDiagMessages = {
  AGENT_CONFIG_INVALID: '配置无效，请检查地址、凭据、模型和参数',
  AGENT_DIAGNOSTIC_SOURCE_STALE: '配置来源已变化，请重新加载',
  AGENT_DIAGNOSTIC_KEY_SCOPE: '旧 Key 不属于当前目标，请输入新 Key',
  AGENT_DIAGNOSTIC_CONFIRM: '请确认本次新 Key 的目标归属',
  AGENT_DIAGNOSTIC_DISABLED: '清除 Key 时不能诊断',
  AGENT_DIAGNOSTIC_BUSY: '上一项诊断尚未结束，请稍后重试',
  AGENT_DIAGNOSTIC_UNAVAILABLE: '原生诊断不可用，请重新加载',
  AGENT_MODELS_UNSUPPORTED: '服务不支持 models，可手填模型 ID',
  AGENT_MODELS_INVALID: '模型列表响应无效，可手填模型 ID',
  AGENT_MODELS_LIMIT: '模型列表超出限制，可手填模型 ID',
  AGENT_AUTH_FAILED: '认证失败，请检查当前角色 Key',
  AGENT_RATE_LIMITED: '服务限流，请稍后重试',
  AGENT_MODEL_UNAVAILABLE: '模型不可用，请检查模型 ID 或权限',
  AGENT_RESPONSE_INVALID: '服务未返回有效非空文本',
  AGENT_HTTP_ERROR: '服务 HTTP 请求失败',
  AGENT_NETWORK_ERROR: '网络或响应处理失败',
  AGENT_TIMEOUT: '诊断已超时',
  AGENT_CANCELLED: '诊断已取消；远端仍可能处理或计费'
}
function agentDiagError(code, status) { let e = new Error('Agent diagnostic failed'); e.code = code; e.httpStatus = status; return e }
function agentDiagId(value) { return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : '' }
function agentDiagRole(value) { return value === 'brain' || value === 'vision' ? value : '' }
function agentDiagFailure(id, role, error, elapsed) {
  let code = error && error.code
  if (typeof code === 'string' && /^AI_/.test(code)) code = code.replace(/^AI_/, 'AGENT_')
  if (code === 'AGENT_SETTINGS_INVALID') code = 'AGENT_CONFIG_INVALID'
  if (!Object.prototype.hasOwnProperty.call(agentDiagMessages, code)) code = 'AGENT_NETWORK_ERROR'
  let safe = { operationId: agentDiagId(id), role: agentDiagRole(role), code: code, message: agentDiagMessages[code],
    elapsedMs: isFinite(elapsed) ? Math.min(2147483647, Math.max(0, Math.floor(elapsed))) : 0 }
  let status = error && error.httpStatus
  if (typeof status === 'number' && Math.floor(status) === status && status >= 100 && status <= 599) safe.httpStatus = status
  return { success: false, error: safe }
}
function agentDiagSame(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  let keys = Object.keys(a).sort(), other = Object.keys(b).sort()
  return JSON.stringify(keys) === JSON.stringify(other) && keys.every(function (k) { return agentDiagSame(a[k], b[k]) })
}
function agentDiagFields(role) {
  return ['provider', 'baseUrl', 'model', 'timeoutSeconds', 'providerOptions'].concat(role === 'brain' ? ['temperature', 'maxTokens', 'contextTokens'] : [])
}
function agentDiagCandidate(source, payload, kind) {
  let allowed = ['operationId', 'role', 'sourceToken', 'config', 'apiKeyAction', 'credentialConfirmed', 'allowHttp', 'apiKey']
  if (Object.keys(payload).some(function (key) { return allowed.indexOf(key) < 0 }) ||
    typeof payload.credentialConfirmed !== 'boolean' || typeof payload.allowHttp !== 'boolean') throw agentDiagError('AGENT_CONFIG_INVALID')
  let role = payload.role, input = payload.config, fields = agentDiagFields(role)
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
    Object.keys(input).some(function (key) { return fields.indexOf(key) < 0 }) ||
    fields.some(function (key) { return !Object.prototype.hasOwnProperty.call(input, key) })) throw agentDiagError('AGENT_CONFIG_INVALID')
  let action = payload.apiKeyAction
  if (['keep', 'replace', 'clear'].indexOf(action) < 0) throw agentDiagError('AGENT_CONFIG_INVALID')
  if (action === 'clear') throw agentDiagError('AGENT_DIAGNOSTIC_DISABLED')
  if (action !== 'replace' && Object.prototype.hasOwnProperty.call(payload, 'apiKey')) throw agentDiagError('AGENT_CONFIG_INVALID')
  let copy = Object.assign({}, input, { enabled: true, apiKey: '' })
  let candidate = agentDiagSettings.resolve(role === 'brain' ? { brain: copy } : { vision: copy })[role]
  let baseUrl = agentDiagMetadata.effectiveUrl(role, candidate)
  if (action === 'keep') {
    if (source.provider.trim().toLowerCase() !== candidate.provider.trim().toLowerCase() ||
      agentDiagMetadata.effectiveUrl(role, source) !== baseUrl ||
      agentDiagMetadata.adapter(role, source.provider) !== agentDiagMetadata.adapter(role, candidate.provider)) throw agentDiagError('AGENT_DIAGNOSTIC_KEY_SCOPE')
    candidate.apiKey = source.apiKey
  } else {
    if (payload.credentialConfirmed !== true) throw agentDiagError('AGENT_DIAGNOSTIC_CONFIRM')
    if (typeof payload.apiKey !== 'string' || /[\x00-\x1f\x7f]/.test(payload.apiKey) || !payload.apiKey.trim()) throw agentDiagError('AGENT_CONFIG_INVALID')
    candidate.apiKey = payload.apiKey.trim()
  }
  if (!candidate.apiKey.trim() || /[\x00-\x1f\x7f]/.test(candidate.apiKey) || /^[*•●]+$/.test(candidate.apiKey.trim())) throw agentDiagError('AGENT_CONFIG_INVALID')
  // 纯规则副本验证 URL / bearer / 共享参数；绝不读取 AI 用户记录。
  let rule = agentDiagRules.resolveForRequest({ provider: candidate.provider, baseUrl: baseUrl,
    model: kind === 'models' && !candidate.model.trim() ? 'diagnostic-placeholder' : candidate.model,
    apiKey: candidate.apiKey, credentialBaseUrl: baseUrl, authMode: 'bearer', allowHttp: payload.allowHttp,
    timeoutSeconds: role === 'brain' ? Math.min(candidate.timeoutSeconds, 30) : 5, retryCount: 0,
    temperature: role === 'brain' ? candidate.temperature : null, maxTokens: role === 'brain' ? candidate.maxTokens : null })
  candidate.baseUrl = rule.baseUrl
  candidate.allowHttp = payload.allowHttp
  candidate.retryCount = 0
  candidate.timeoutSeconds = Math.min(candidate.timeoutSeconds, 30)
  return candidate
}
function agentDiagModels(text, key) {
  let json
  try { json = JSON.parse(text) } catch (ignored) { throw agentDiagError('AGENT_MODELS_INVALID') }
  if (!json || json.error || !Array.isArray(json.data)) throw agentDiagError('AGENT_MODELS_INVALID')
  if (json.data.length > 500) throw agentDiagError('AGENT_MODELS_LIMIT')
  let result = []
  json.data.forEach(function (item) {
    if (!item || typeof item.id !== 'string' || /[\x00-\x1f\x7f]/.test(item.id)) return
    let id = item.id.trim()
    if (id.length > 256) throw agentDiagError('AGENT_MODELS_LIMIT')
    if (id && (!key || id.indexOf(key) < 0) && result.indexOf(id) < 0) result.push(id)
  })
  return result
}
// 小型 GET 适配有意局部保留：共享 Provider 只有 POST，不扩改答题传输。
function agentDiagGet(request, budget, cancellation) {
  let pkg = Packages.okhttp3, unit = java.util.concurrent.TimeUnit.MILLISECONDS
  budget = Math.max(1, Math.ceil(budget))
  let builder = new pkg.OkHttpClient.Builder().connectTimeout(budget, unit).readTimeout(budget, unit).writeTimeout(budget, unit)
    .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
  let hasTimeout = false
  try { builder.callTimeout(budget, unit); hasTimeout = true } catch (ignoredOldOkHttp) {}
  let req = new pkg.Request.Builder().url(request.url).get()
  Object.keys(request.headers).forEach(function (name) { req.addHeader(name, request.headers[name]) })
  let call = builder.build().newCall(req.build()), response = null, timer = null, timedOut = false
  cancellation.call = call
  try {
    if (cancellation.cancelled) throw agentDiagError('AGENT_CANCELLED')
    if (!hasTimeout) {
      timer = new java.util.Timer(true)
      timer.schedule(new JavaAdapter(java.util.TimerTask, { run: function () { timedOut = true; call.cancel() } }), budget)
    }
    response = call.execute()
    let body = response.body(), text = body ? String(body.string()) : ''
    if (timedOut) throw agentDiagError('AGENT_TIMEOUT')
    return { status: Number(response.code()), text: text }
  } catch (error) {
    if (timedOut) throw agentDiagError('AGENT_TIMEOUT')
    throw error
  } finally {
    cancellation.call = null
    try { if (timer) { try { timer.cancel() } finally { timer.purge() } } }
    finally { if (response) response.close() }
  }
}
function createAgentDiagnostics(dependencies) {
  let deps = dependencies || {}, active = null, sources = {}, generation = 0
  let lock = deps.lock || new java.util.concurrent.locks.ReentrantLock()
  let clock = deps.clock || function () { return Number(java.lang.System.nanoTime()) / 1000000 }
  let startThread = deps.startThread || function (work) { return threads.start(work) }
  function locked(action) { lock.lock(); try { return action() } finally { lock.unlock() } }
  function reply(callbackId, response) { deps.postMessage({ callbackId: callbackId, data: response }) }
  function fresh() { return agentDiagSettings.resolve(deps.loadSettings()) }
  function checkSource(payload) {
    let source = locked(function () { return sources[payload.role] })
    if (!source || payload.sourceToken !== source.token || !agentDiagSame(fresh()[payload.role], source.config) ||
      !locked(function () { return sources[payload.role] === source })) throw agentDiagError('AGENT_DIAGNOSTIC_SOURCE_STALE')
    return source
  }
  function load(payload, callbackId) {
    try {
      let record = fresh(), metadata = agentDiagMetadata.getMetadata(), roles = {}, next = {}
      ;['brain', 'vision'].forEach(function (role) {
        let token = String(deps.randomToken ? deps.randomToken() : java.util.UUID.randomUUID().toString()).replace(/[^a-zA-Z0-9_-]/g, '') + '-' + (++generation)
        next[role] = { config: record[role], token: token }
        let publicConfig = Object.assign({}, record[role]); delete publicConfig.apiKey
        roles[role] = { config: publicConfig, hasApiKey: !!record[role].apiKey, sourceToken: token }
      })
      locked(function () { sources = next })
      reply(callbackId, { success: true, data: { presets: metadata.presets, roles: roles, protocol: metadata.protocol } })
    } catch (ignored) { reply(callbackId, agentDiagFailure('', '', agentDiagError('AGENT_DIAGNOSTIC_UNAVAILABLE'), 0)) }
  }
  function cancel(payload, callbackId) {
    let id = agentDiagId(payload && payload.operationId), role = agentDiagRole(payload && payload.role)
    let requested = locked(function () {
      if (!id || !role || !active || active.id !== id || active.role !== role || active.finished || active.cancellation.cancelled) return false
      try { active.cancellation.cancel() } catch (ignored) {}
      return true
    })
    reply(callbackId, { success: true, data: { operationId: id, role: role, cancelRequested: requested } })
  }
  function run(kind, payload, callbackId) {
    let id = agentDiagId(payload && payload.operationId), role = agentDiagRole(payload && payload.role)
    if (!id || !role || !agentDiagId(payload.sourceToken) || ['models', 'test'].indexOf(kind) < 0) {
      reply(callbackId, agentDiagFailure(id, role, agentDiagError('AGENT_CONFIG_INVALID'), 0)); return
    }
    let operation = { id: id, role: role, cancellation: agentDiagProvider.createCancellation(), finished: false }
    if (!locked(function () { if (active) return false; active = operation; return true })) {
      reply(callbackId, agentDiagFailure(id, role, agentDiagError('AGENT_DIAGNOSTIC_BUSY'), 0)); return
    }
    function finish(response) {
      let deliver = locked(function () {
        if (operation.finished) return false
        operation.finished = true
        if (active === operation) active = null
        return true
      })
      if (deliver) reply(callbackId, response)
    }
    try {
      startThread(function () {
        let began = clock(), budget = null, result
        function remaining() {
          if (operation.cancellation.cancelled) throw agentDiagError('AGENT_CANCELLED')
          let left = budget - (clock() - began)
          if (left <= 0) throw agentDiagError('AGENT_TIMEOUT')
          return left
        }
        try {
          if (operation.cancellation.cancelled) throw agentDiagError('AGENT_CANCELLED')
          let source = checkSource(payload)
          let candidate = agentDiagCandidate(source.config, payload, kind)
          budget = candidate.timeoutSeconds * 1000
          if (checkSource(payload) !== source) throw agentDiagError('AGENT_DIAGNOSTIC_SOURCE_STALE')
          remaining()
          let data = { operationId: id, role: role, kind: kind }
          if (kind === 'models') {
            let response = null
            try {
              response = (deps.modelsTransport || agentDiagGet)({ method: 'GET', url: candidate.baseUrl + '/models',
                headers: { Accept: 'application/json', Authorization: 'Bearer ' + candidate.apiKey } }, remaining(), operation.cancellation)
              remaining()
              let status = response && response.status
              if (typeof status !== 'number' || status < 100 || status > 599 || Math.floor(status) !== status) throw agentDiagError('AGENT_MODELS_INVALID')
              if (status < 200 || status >= 300) throw agentDiagError(status === 404 || status === 405 ? 'AGENT_MODELS_UNSUPPORTED'
                : status === 401 || status === 403 ? 'AGENT_AUTH_FAILED' : status === 429 ? 'AGENT_RATE_LIMITED' : 'AGENT_HTTP_ERROR', status)
              data.models = agentDiagModels(response.text, candidate.apiKey)
            } finally { if (response && typeof response.close === 'function') response.close() }
          } else if (role === 'brain') {
            // Provider 保留自己的合法秒数；传输再裁剪到本次总预算的剩余值。
            let provider = new agentDiagProvider(candidate, { clock: clock, sleep: deps.sleep, transport: function (request, ms, cancellation) {
              let response = (deps.chatTransport || function (req, left, token) { return new agentDiagProvider({}).executeRequest(req, left, token) })(request, Math.min(ms, remaining()), cancellation)
              try {
                let text = response.text
                if (response.status >= 200 && response.status < 300) {
                  let json
                  try { json = JSON.parse(text) } catch (ignoredJson) {}
                  // 共享 Provider 对 choices 的形状较宽松；仅在 Agent 短测边界收紧。
                  let choice = json && !Array.isArray(json) && !json.error && Array.isArray(json.choices) && json.choices[0]
                  let message = choice && typeof choice === 'object' && !Array.isArray(choice) && choice.message
                  if (!message || typeof message !== 'object' || Array.isArray(message) ||
                    typeof message.content !== 'string' || !message.content.trim()) throw agentDiagError('AI_RESPONSE_INVALID')
                }
                return { status: response.status, text: text, close: function () { if (typeof response.close === 'function') response.close() } }
              } catch (error) {
                if (response && typeof response.close === 'function') response.close()
                throw error
              }
            } })
            provider.chat([{ role: 'user', content: 'Reply with OK.' }], { cancellation: operation.cancellation })
            data.valid = true
          } else {
            let client = new agentDiagVision.VisionClient({ settings: { vision: candidate }, dependencies: {
              visionUtil: deps.visionUtil, transport: function (request, ms, cancellation) {
                return (deps.visionTransport || function (req, left, token) {
                  return new agentDiagProvider({}).executeRequest(req, left, token)
                })(request, Math.min(ms, remaining()), cancellation)
              }
            } })
            client.requestImageBase64(agentDiagImage, 'Briefly describe this test image.', {
              diagnostic: true, remainingMs: remaining(), cancellation: operation.cancellation
            })
            data.valid = true
          }
          remaining()
          data.elapsedMs = Math.min(2147483647, Math.max(0, Math.floor(clock() - began)))
          result = { success: true, data: data }
        } catch (error) {
          if (operation.cancellation.cancelled) error = agentDiagError('AGENT_CANCELLED')
          else if (budget !== null && clock() - began >= budget) error = agentDiagError('AGENT_TIMEOUT')
          result = agentDiagFailure(id, role, error, clock() - began)
        } finally {
          operation.cancellation.call = null
          finish(result || agentDiagFailure(id, role, agentDiagError('AGENT_DIAGNOSTIC_UNAVAILABLE'), 0))
        }
      })
    } catch (ignored) { finish(agentDiagFailure(id, role, agentDiagError('AGENT_DIAGNOSTIC_UNAVAILABLE'), 0)) }
  }
  return { load: load, run: run, cancel: cancel }
}
module.exports = { create: createAgentDiagnostics }
