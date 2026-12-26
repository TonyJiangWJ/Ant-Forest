// 临时草稿诊断：只读取配置；不持久化、不广播、不记录请求或响应。
let manorDiagnosticRules = require('./AIRequestConfig.js')
let manorDiagnosticProvider = require('./agent/model/OpenAIProvider.js')
let manorDiagnosticMessages = {
  AI_CONFIG_INVALID: '配置无效，请检查地址、认证、模型和请求参数',
  AI_CONFIG_CONFLICT: '配置已更新，请重新加载后再诊断',
  AI_DIAGNOSTIC_KEY_SCOPE: '旧 Key 不属于当前目标，请更换 Key 或先显式保存确认',
  AI_DIAGNOSTIC_CONFIRM: '请确认本次凭据归属',
  AI_DIAGNOSTIC_DISABLED: '清除 Key 表示停用，不能执行诊断',
  AI_DIAGNOSTIC_BUSY: '上一项诊断尚未结束，请稍后重试',
  AI_DIAGNOSTIC_UNAVAILABLE: '原生诊断不可用，请稍后重试',
  AI_MODELS_UNSUPPORTED: '服务不支持 models 端点，可手填模型 ID',
  AI_MODELS_INVALID: '模型列表响应结构无效，可手填模型 ID',
  AI_MODELS_LIMIT: '模型列表超出数量或 ID 长度限制，可手填模型 ID',
  AI_AUTH_FAILED: '认证失败，请检查当前服务的 Key',
  AI_RATE_LIMITED: '服务限流，请稍后重试',
  AI_MODEL_UNAVAILABLE: '模型不可用，请检查模型 ID 或权限',
  AI_RESPONSE_INVALID: '服务未返回有效非空文本',
  AI_HTTP_ERROR: '服务 HTTP 请求失败',
  AI_NETWORK_ERROR: '网络或响应处理失败，请检查服务连接',
  AI_TIMEOUT: '诊断已超时',
  AI_CANCELLED: '诊断已取消；服务端仍可能处理或计费'
}
function manorDiagnosticError(code, status) {
  let error = new Error('AI diagnostic failed')
  error.code = code
  error.httpStatus = status
  return error
}
function manorDiagnosticId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : ''
}
function manorDiagnosticFailure(id, error, elapsed) {
  let code = error && error.code
  if (!Object.prototype.hasOwnProperty.call(manorDiagnosticMessages, code)) code = 'AI_NETWORK_ERROR'
  let safe = {
    operationId: manorDiagnosticId(id), code: code, message: manorDiagnosticMessages[code],
    elapsedMs: typeof elapsed === 'number' && isFinite(elapsed) ? Math.min(2147483647, Math.max(0, Math.floor(elapsed))) : 0
  }
  let status = error && error.httpStatus
  if (typeof status === 'number' && Math.floor(status) === status && status >= 100 && status <= 599) safe.httpStatus = status
  return { success: false, error: safe }
}
function manorDiagnosticCandidate(current, payload, kind) {
  if (!payload || !payload.config || typeof payload.config !== 'object' || Array.isArray(payload.config)) {
    throw manorDiagnosticError('AI_CONFIG_INVALID')
  }
  let revision = payload.expectedRevision
  if (typeof revision !== 'number' || !isFinite(revision) || Math.floor(revision) !== revision || revision < 0) {
    throw manorDiagnosticError('AI_CONFIG_INVALID')
  }
  current = manorDiagnosticRules.normalize(current)
  if (revision !== current.revision) throw manorDiagnosticError('AI_CONFIG_CONFLICT')
  let config = {}
  let fields = manorDiagnosticRules.getMetadata().editableFields
  Object.keys(payload.config).forEach(function (field) {
    if (fields.indexOf(field) < 0) throw manorDiagnosticError('AI_CONFIG_INVALID')
    config[field] = payload.config[field]
  })
  if (kind === 'models' && typeof config.model === 'string' && !config.model.trim()) config.model = 'diagnostic-model-placeholder'
  let action = payload.apiKeyAction
  if (['keep', 'replace', 'clear'].indexOf(action) < 0) throw manorDiagnosticError('AI_CONFIG_INVALID')
  if (action === 'clear') throw manorDiagnosticError('AI_DIAGNOSTIC_DISABLED')
  // 规则层会 trim；先拒绝原始换行，不能让首尾换行被归一吞掉。
  if (action === 'replace' && (typeof payload.apiKey !== 'string' || /[\r\n]/.test(payload.apiKey))) {
    throw manorDiagnosticError('AI_CONFIG_INVALID')
  }
  let target = manorDiagnosticRules.normalize(Object.assign({}, current, config))
  let changed = ['provider', 'baseUrl', 'authMode'].some(function (field) { return current[field] !== target[field] })
  if ((action === 'replace' || (current.apiKey && changed)) && payload.credentialConfirmed !== true) {
    throw manorDiagnosticError('AI_DIAGNOSTIC_CONFIRM')
  }
  if (action === 'keep' && target.authMode !== 'none' &&
    (changed || (current.apiKey && current.credentialBaseUrl !== target.baseUrl))) {
    throw manorDiagnosticError('AI_DIAGNOSTIC_KEY_SCOPE')
  }
  // prepareSave 仅构造内存候选，绝不发布其递增版本或调用保存入口。
  let candidate = manorDiagnosticRules.prepareSave(current, {
    expectedRevision: revision, config: config, apiKeyAction: action,
    apiKey: payload.apiKey, credentialConfirmed: payload.credentialConfirmed
  })
  if (candidate.authMode === 'none') {
    candidate.apiKey = ''
    candidate.credentialBaseUrl = ''
  }
  candidate.revision = revision
  return manorDiagnosticRules.resolveForRequest(candidate)
}
function manorDiagnosticModels(text) {
  let parsed
  try { parsed = JSON.parse(text) } catch (ignoredJson) { throw manorDiagnosticError('AI_MODELS_INVALID') }
  if (!parsed || typeof parsed !== 'object' || parsed.error || !Array.isArray(parsed.data)) throw manorDiagnosticError('AI_MODELS_INVALID')
  if (parsed.data.length > 500) throw manorDiagnosticError('AI_MODELS_LIMIT')
  let models = []
  parsed.data.forEach(function (item) {
    if (!item || typeof item.id !== 'string' || /[\x00-\x1f\x7f]/.test(item.id)) return
    let id = item.id.trim()
    if (id.length > 256) throw manorDiagnosticError('AI_MODELS_LIMIT')
    if (!id || /[\x00-\x1f\x7f]/.test(id) || models.indexOf(id) >= 0) return
    models.push(id)
  })
  return models
}
// GET 独立小适配：共享 Provider 仅支持 POST，chat 仍完整复用 Provider。
function manorDiagnosticGet(request, budget, cancellation) {
  let pkg = Packages.okhttp3
  let unit = java.util.concurrent.TimeUnit.MILLISECONDS
  budget = Math.max(1, Math.ceil(budget))
  let builder = new pkg.OkHttpClient.Builder().connectTimeout(budget, unit)
    .readTimeout(budget, unit).writeTimeout(budget, unit)
    .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
  let hasTimeout = false
  try { builder.callTimeout(budget, unit); hasTimeout = true } catch (ignoredOldOkHttp) {}
  let req = new pkg.Request.Builder().url(request.url).get()
  Object.keys(request.headers).forEach(function (name) { req.addHeader(name, request.headers[name]) })
  let call = builder.build().newCall(req.build())
  let response = null
  let timer = null
  let timedOut = false
  cancellation.call = call
  try {
    if (cancellation.cancelled) throw manorDiagnosticError('AI_CANCELLED')
    if (!hasTimeout) {
      timer = new java.util.Timer(true)
      timer.schedule(new JavaAdapter(java.util.TimerTask, { run: function () { timedOut = true; call.cancel() } }), budget)
    }
    response = call.execute()
    let body = response.body()
    let text = body ? String(body.string()) : ''
    if (timedOut) throw manorDiagnosticError('AI_TIMEOUT')
    return { status: Number(response.code()), text: text }
  } catch (error) {
    if (timedOut) throw manorDiagnosticError('AI_TIMEOUT')
    throw error
  } finally {
    cancellation.call = null
    try {
      if (timer) { try { timer.cancel() } finally { timer.purge() } }
    } finally {
      if (response) response.close()
    }
  }
}
function createManorDiagnostics(dependencies) {
  let deps = dependencies || {}
  let lock = deps.lock || new java.util.concurrent.locks.ReentrantLock()
  let clock = deps.clock || function () { return Number(java.lang.System.nanoTime()) / 1000000 }
  let startThread = deps.startThread || function (work) { return threads.start(work) }
  let active = null
  function locked(action) {
    lock.lock()
    try { return action() } finally { lock.unlock() }
  }
  function reply(callbackId, response) { deps.postMessage({ callbackId: callbackId, data: response }) }
  function cancel(payload, callbackId) {
    let id = manorDiagnosticId(payload && payload.operationId)
    let requested = locked(function () {
      if (!id || !active || active.id !== id || active.finished || active.cancellation.cancelled) return false
      try { active.cancellation.cancel() } catch (ignoredCancel) { /* 标记已设置，工作线程仍负责终态。 */ }
      return true
    })
    reply(callbackId, { success: true, data: { operationId: id, cancelRequested: requested } })
  }
  function run(kind, payload, callbackId) {
    let id = manorDiagnosticId(payload && payload.operationId)
    if (!id || ['models', 'test'].indexOf(kind) < 0) { reply(callbackId, manorDiagnosticFailure(id, manorDiagnosticError('AI_CONFIG_INVALID'), 0)); return }
    let operation = { id: id, callbackId: callbackId, cancellation: manorDiagnosticProvider.createCancellation(), finished: false }
    let registered = locked(function () {
      if (active) return false
      active = operation
      return true
    })
    if (!registered) { reply(callbackId, manorDiagnosticFailure(id, manorDiagnosticError('AI_DIAGNOSTIC_BUSY'), 0)); return }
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
        let began = clock()
        let budget = null
        let result
        function remaining() {
          if (operation.cancellation.cancelled) throw manorDiagnosticError('AI_CANCELLED')
          let left = budget - (clock() - began)
          if (left <= 0) throw manorDiagnosticError('AI_TIMEOUT')
          return left
        }
        try {
          if (operation.cancellation.cancelled) throw manorDiagnosticError('AI_CANCELLED')
          let candidate = manorDiagnosticCandidate(deps.loadConfig(), payload, kind)
          budget = candidate.timeoutSeconds * 1000
          if (operation.cancellation.cancelled) throw manorDiagnosticError('AI_CANCELLED')
          let data = { operationId: id, kind: kind }
          if (kind === 'models') {
            let headers = { Accept: 'application/json' }
            if (candidate.authMode === 'bearer') headers.Authorization = 'Bearer ' + candidate.apiKey
            let response = null
            try {
              response = (deps.modelsTransport || manorDiagnosticGet)({ method: 'GET', url: candidate.baseUrl + '/models', headers: headers }, remaining(), operation.cancellation)
              if (operation.cancellation.cancelled) throw manorDiagnosticError('AI_CANCELLED')
              if (clock() - began >= budget) throw manorDiagnosticError('AI_TIMEOUT')
              let status = response && response.status
              if (typeof status !== 'number' || Math.floor(status) !== status || status < 100 || status > 599) throw manorDiagnosticError('AI_MODELS_INVALID')
              if (status < 200 || status >= 300) {
                throw manorDiagnosticError(status === 404 || status === 405 ? 'AI_MODELS_UNSUPPORTED'
                  : status === 401 || status === 403 ? 'AI_AUTH_FAILED'
                    : status === 429 ? 'AI_RATE_LIMITED' : 'AI_HTTP_ERROR', status)
              }
              let text = response.text
              if (typeof text !== 'string') throw manorDiagnosticError('AI_MODELS_INVALID')
              data.models = manorDiagnosticModels(text).filter(function (model) {
                // 服务可能把认证值回显成合法 ID；白名单形状不等于已脱敏。
                return !candidate.apiKey || model.indexOf(candidate.apiKey) < 0
              })
            } finally {
              if (response && typeof response.close === 'function') response.close()
            }
          } else {
            let provider = new manorDiagnosticProvider(candidate, {
              transport: function (request, ms, cancellation) {
                let response = (deps.chatTransport || function (req, left, token) {
                  return new manorDiagnosticProvider({}).executeRequest(req, left, token)
                })(request, Math.min(ms, remaining()), cancellation)
                try {
                  let text = response.text
                  if (response.status >= 200 && response.status < 300) {
                    let json
                    try { json = JSON.parse(text) } catch (ignoredJson) {}
                    let choice = json && !Array.isArray(json) && !json.error && Array.isArray(json.choices) && json.choices[0]
                    let message = choice && typeof choice === 'object' && !Array.isArray(choice) && choice.message
                    if (!message || typeof message !== 'object' || Array.isArray(message) ||
                      typeof message.content !== 'string' || !message.content.trim()) throw manorDiagnosticError('AI_RESPONSE_INVALID')
                  }
                  return { status: response.status, text: text, retryAfter: response.retryAfter,
                    close: function () { if (typeof response.close === 'function') response.close() } }
                } catch (error) {
                  if (response && typeof response.close === 'function') response.close()
                  throw error
                }
              }, clock: clock, sleep: function (delay) {
                let left = remaining()
                ;(deps.sleep || function (ms) { sleep(ms) })(Math.min(delay, left))
                remaining()
              }
            })
            provider.chat([{ role: 'user', content: 'Reply with OK.' }], { cancellation: operation.cancellation })
            data.valid = true
          }
          if (operation.cancellation.cancelled) throw manorDiagnosticError('AI_CANCELLED')
          remaining()
          data.elapsedMs = Math.min(2147483647, Math.max(0, Math.floor(clock() - began)))
          result = { success: true, data: data }
        } catch (error) {
          if (operation.cancellation.cancelled) error = manorDiagnosticError('AI_CANCELLED')
          else if (budget !== null && clock() - began >= budget) error = manorDiagnosticError('AI_TIMEOUT')
          result = manorDiagnosticFailure(id, error, clock() - began)
        } finally {
          operation.cancellation.call = null
          finish(result || manorDiagnosticFailure(id, manorDiagnosticError('AI_DIAGNOSTIC_UNAVAILABLE'), clock() - began))
        }
      })
    } catch (ignoredThread) {
      finish(manorDiagnosticFailure(id, manorDiagnosticError('AI_DIAGNOSTIC_UNAVAILABLE'), 0))
    }
  }
  return { run: run, cancel: cancel }
}
module.exports = { create: createManorDiagnostics }
