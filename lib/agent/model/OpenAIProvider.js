// OpenAI 兼容请求统一处理：传输、响应正文、用量和错误脱敏集中在本模块。
// 注入 transport 时不加载原生 HTTP；请求失败保留脱敏诊断。
// 原生传输禁用自动重试，chat 按配置执行有限重试。
function _agentBrainUsageNumber (value) {
  if (value === null || typeof value === 'undefined' || value === '' ||
    typeof value === 'boolean') {
    return null
  }
  let number = Number(value)
  return isFinite(number) && number >= 0 && Math.floor(number) === number ? number : null
}

function _agentBrainNormalizeUsage (usage) {
  if (!usage || typeof usage !== 'object') {
    return null
  }
  let promptTokens = _agentBrainUsageNumber(usage.prompt_tokens)
  let completionTokens = _agentBrainUsageNumber(usage.completion_tokens)
  let totalTokens = _agentBrainUsageNumber(usage.total_tokens)
  let cachedPromptTokens = _agentBrainUsageNumber(
    usage.prompt_tokens_details && usage.prompt_tokens_details.cached_tokens
  )
  let totalTokensDerived = false
  if (totalTokens === null && promptTokens !== null && completionTokens !== null) {
    totalTokens = promptTokens + completionTokens
    totalTokensDerived = true
  }
  return {
    promptTokens: promptTokens,
    completionTokens: completionTokens,
    totalTokens: totalTokens,
    cachedPromptTokens: cachedPromptTokens,
    totalTokensDerived: totalTokensDerived
  }
}

function _agentBrainStructuredResponse (raw, provider, fallbackModel) {
  if (typeof raw === 'string') {
    return raw
  }
  raw = raw || {}
  let choice = raw.choices && raw.choices.length ? raw.choices[0] : {}
  return {
    content: choice.message && typeof choice.message.content === 'string' ? choice.message.content : '',
    usage: _agentBrainNormalizeUsage(raw.usage),
    provider: provider,
    model: raw.model || fallbackModel,
    responseId: raw.id || null,
    finishReason: choice.finish_reason || null
  }
}

// 文本与兼容视觉共用传输；构造只接线，不读取配置、不检查业务门禁。
function OpenAIProvider (settings, dependencies) {
  settings = settings || {}
  Object.keys(settings).forEach(function (key) {
    this[key] = settings[key]
  }, this)
  this.timeout = settings.timeoutSeconds || 60
  this.retryCount = settings.retryCount || 0
  this.authMode = settings.authMode || "bearer"
  this.providerOptions = settings.providerOptions || {}
  this.dependencies = dependencies || {}
}

let aiProviderRules = require('../../AIRequestConfig.js')
let aiProviderRedaction = require('../storage/Redaction.js')

// 可选诊断只由答题接入；回调失败不能改变传输与资源生命周期。
function aiProviderDiagnostic (callback, stage, details) {
  if (typeof callback === 'function') {
    try { callback(stage, details) } catch (ignoredDiagnosticError) {}
  }
}
function aiNormalizeTransportResponse (response, diagnostic) {
  function invalidResponse () {
    return aiProviderError('TRANSPORT_RESPONSE_INVALID', 'transport 响应形状无效')
  }
  if (!response || typeof response !== 'object' || Array.isArray(response)) {
    throw invalidResponse()
  }
  let status = response.status
  if (typeof status !== 'number' || !isFinite(status) || Math.floor(status) !== status ||
    status < 100 || status > 599) {
    throw invalidResponse()
  }
  let text
  try {
    text = response.text
  } catch (bodyError) {
    aiProviderDiagnostic(diagnostic, 'response.read.error', { error: bodyError })
    let invalid = invalidResponse()
    invalid.cause = aiSanitizeTransportError(bodyError, 0)
    throw invalid
  }
  if (typeof text !== 'string') {
    throw invalidResponse()
  }
  return {
    status: status,
    text: text,
    body: {
      string: function () {
        return text
      },
      json: function () {
        return JSON.parse(text)
      }
    },
    retryAfter: response.retryAfter,
    close: typeof response.close === 'function'
      ? function () {
        try {
          response.close()
        } catch (closeError) {
          aiProviderDiagnostic(diagnostic, 'response.close.error', { error: closeError })
          throw aiSanitizeTransportError(closeError, 0)
        }
      }
      : null
  }
}

function aiSanitizeTransportError (source, depth) {
  source = source || {}
  let safe = new Error(aiProviderRedaction.api.sanitize(source.message || String(source)))
  if (typeof source.code === 'string' || typeof source.code === 'number') {
    safe.code = aiProviderRedaction.api.sanitize(source.code)
  }
  ;['status', 'statusCode', 'httpStatus', 'retryAfterMs'].forEach(function (key) {
    if (typeof source[key] === 'number' && isFinite(source[key])) {
      safe[key] = source[key]
    }
  })
  safe.retryable = source.retryable === true
  if (source.cause && depth < 3 && source.cause !== source) {
    safe.cause = aiSanitizeTransportError(source.cause, depth + 1)
  }
  return safe
}

function aiProviderError (code, message, status, retryable) {
  let aiTransportError = new Error(message)
  aiTransportError.code = code
  aiTransportError.httpStatus = status || null
  aiTransportError.retryable = retryable === true
  return aiTransportError
}
OpenAIProvider.createCancellation = function () {
  return {
    cancelled: false,
    call: null,
    cancel: function () {
      this.cancelled = true
      if (this.call) {
        this.call.cancel()
      }
    }
  }
}
OpenAIProvider.prototype.withOptions = function (options) {
  let wrapped = Object.create(this)
  Object.keys(options || {}).forEach(function (key) {
    if (key !== '__proto__' && key !== 'constructor' && key !== 'prototype' &&
      key !== 'dependencies' && key !== 'withOptions' &&
      typeof wrapped[key] !== 'function') {
      wrapped[key] = options[key]
    }
  })
  return wrapped
}

OpenAIProvider.prototype.buildPayload = function (messages) {
  let aiPayload = { model: this.model, messages: messages, stream: false }
  let aiTemperature = this.temperature
  let aiMaxTokens = this.maxTokens
  if (aiTemperature !== null && typeof aiTemperature !== 'undefined') {
    aiPayload.temperature = aiTemperature
  }
  if (aiMaxTokens !== null && typeof aiMaxTokens !== 'undefined') {
    aiPayload.max_tokens = aiMaxTokens
  }
  return Object.assign({}, this.providerOptions, aiPayload)
}
// Brain 与答题共用原生传输；禁用重定向以免凭据被转发，
// 禁用底层自动重试，避免与 chat 的有限重试叠加。
OpenAIProvider.prototype.executeRequest = function (requestInfo, remainingMs, cancellation, diagnostic) {
  if (this.dependencies.transport) {
    let response = null
    try {
      response = this.dependencies.transport(requestInfo, remainingMs, cancellation)
      return aiNormalizeTransportResponse(response, diagnostic)
    } catch (error) {
      aiProviderDiagnostic(diagnostic, 'transport.error', { error: error })
      if (response && typeof response.close === 'function') {
        try {
          response.close()
        } catch (ignoredCloseError) {
          aiProviderDiagnostic(diagnostic, 'response.close.error', { error: ignoredCloseError })
        }
      }
      throw aiSanitizeTransportError(error, 0)
    }
  }
  if (typeof Packages === 'undefined') {
    throw aiProviderError('AI_NETWORK_ERROR', '当前环境不支持 OkHttp')
  }
  remainingMs = Math.max(1, Math.ceil(remainingMs))
  let aiHttpPackage = Packages.okhttp3
  let aiTimeUnit = java.util.concurrent.TimeUnit.MILLISECONDS
  let aiClientBuilder = new aiHttpPackage.OkHttpClient.Builder()
    .connectTimeout(remainingMs, aiTimeUnit)
    .readTimeout(remainingMs, aiTimeUnit)
    .writeTimeout(remainingMs, aiTimeUnit)
    .followRedirects(false)
    .followSslRedirects(false)
    .retryOnConnectionFailure(false)
  let aiHasCallTimeout = false
  try {
    aiClientBuilder.callTimeout(remainingMs, aiTimeUnit)
    aiHasCallTimeout = true
  } catch (aiUnsupportedTimeout) { /* Older OkHttp uses a cancellable Java timer below. */ }
  let aiRequestBuilder = new aiHttpPackage.Request.Builder().url(requestInfo.url).post(
    aiHttpPackage.RequestBody.create(
      aiHttpPackage.MediaType.parse('application/json'),
      JSON.stringify(requestInfo.payload)
    )
  )
  Object.keys(requestInfo.headers).forEach(function (aiHeaderName) {
    aiRequestBuilder.addHeader(aiHeaderName, requestInfo.headers[aiHeaderName])
  })
  let aiNativeCall = aiClientBuilder.build().newCall(aiRequestBuilder.build())
  let aiNativeResponse = null
  let aiDeadlineTimer = null
  cancellation.call = aiNativeCall
  try {
    if (cancellation.cancelled) {
      throw aiProviderError('AI_CANCELLED', 'AI 请求已取消')
    }
    // 读超时不能限制整次请求时长；旧 OkHttp 改用定时 cancel，
    // 请求结束在 finally 清理计时器与响应，避免遗留后台资源。
    if (!aiHasCallTimeout) {
      aiDeadlineTimer = new java.util.Timer(true)
      aiDeadlineTimer.schedule(
        new JavaAdapter(java.util.TimerTask, {
          run: function () {
            aiNativeCall.cancel()
          }
        }),
        remainingMs
      )
    }
    aiNativeResponse = aiNativeCall.execute()
    return aiNormalizeTransportResponse({
      status: Number(aiNativeResponse.code()),
      text: aiNativeResponse.body() ? String(aiNativeResponse.body().string()) : '',
      retryAfter: aiNativeResponse.header('Retry-After')
    }, diagnostic)
  } catch (aiNativeError) {
    aiProviderDiagnostic(diagnostic, 'transport.error', { error: aiNativeError })
    throw aiSanitizeTransportError(aiNativeError, 0)
  } finally {
    cancellation.call = null
    if (aiDeadlineTimer) {
      aiDeadlineTimer.cancel()
      aiDeadlineTimer.purge()
    }
    if (aiNativeResponse) {
      try {
        aiNativeResponse.close()
      } catch (aiNativeCloseError) {
        aiProviderDiagnostic(diagnostic, 'response.close.error', { error: aiNativeCloseError })
        throw aiNativeCloseError
      }
    }
  }
}
OpenAIProvider.prototype.chat = function (messages, options) {
  let aiChatOptions = options || {}
  let aiDiagnosticStart = Date.now()
  let aiDiagnosticAttempt = 0
  let aiDiagnosticCallback = this.dependencies.diagnostic
  function aiEmit (stage, details) {
    // 默认路径不读取诊断对象，也不依赖宿主日志。
    if (typeof aiDiagnosticCallback !== 'function') return
    aiProviderDiagnostic(aiDiagnosticCallback, stage, Object.assign({
      attempt: aiDiagnosticAttempt, elapsedMs: Date.now() - aiDiagnosticStart
    }, details))
  }
  try {
    if (aiChatOptions.mockResponse) {
      return _agentBrainStructuredResponse(
        aiChatOptions.mockResponse,
        aiChatOptions.provider || this.provider,
        aiChatOptions.model || this.model
      )
    }
    let aiPayload = this.buildPayload(messages, aiChatOptions)
    // baseUrl 是完整 API 根地址；不猜测或重复追加版本路径。
    let aiRoot = this.baseUrl.replace(/\/+$/, "")
    let aiKey = this.apiKey
    aiProviderRules.resolveForRequest(
      {
        provider: this.provider,
        baseUrl: aiRoot,
        model: aiPayload.model,
        apiKey: aiKey,
        credentialBaseUrl: aiRoot,
        authMode: this.authMode,
        timeoutSeconds: this.timeout,
        retryCount: this.retryCount,
        temperature: aiPayload.temperature,
        maxTokens: aiPayload.max_tokens,
        allowHttp: this.allowHttp === true
      })
    let aiHeaders = { 'Content-Type': 'application/json' }
    if (this.authMode !== 'none') {
      aiHeaders.Authorization = 'Bearer ' + aiKey
    }
    let aiRequestInfo = { url: aiRoot + '/chat/completions', headers: aiHeaders, payload: aiPayload }
    let aiClock = this.dependencies.clock || function () {
      return typeof java !== 'undefined' ? Number(java.lang.System.nanoTime()) / 1000000 : Date.now()
    }
    let aiSleep = this.dependencies.sleep || function (aiDelay) {
      sleep(aiDelay)
    }
    let aiCancel = aiChatOptions.cancellation || OpenAIProvider.createCancellation()
    // 所有尝试复用同一请求快照与截止时间；超时预算包含重试和退避，
    // 不在每次尝试时重新计时，原生传输只接收剩余预算。
    let aiDeadline = aiClock() + this.timeout * 1000
    for (let aiAttempt = 0; aiAttempt <= this.retryCount; aiAttempt++) {
      aiDiagnosticAttempt = aiAttempt + 1
      if (aiCancel.cancelled) {
        throw aiProviderError('AI_CANCELLED', 'AI 请求已取消')
      }
      if (aiClock() >= aiDeadline) {
        throw aiProviderError('AI_TIMEOUT', 'AI 请求超时')
      }
      let aiResponse = null
      let aiFailure = null
      try {
        if (typeof aiDiagnosticCallback === 'function') {
          aiEmit('request', { method: 'POST', request: aiRequestInfo, remainingMs: aiDeadline - aiClock() })
        }
        aiResponse = this.executeRequest(aiRequestInfo, aiDeadline - aiClock(), aiCancel, aiEmit)
        aiEmit('response', { status: aiResponse.status, text: aiResponse.text, retryAfter: aiResponse.retryAfter })
        if (aiCancel.cancelled) {
          throw aiProviderError('AI_CANCELLED', 'AI 请求已取消')
        }
        if (aiClock() >= aiDeadline) {
          throw aiProviderError('AI_TIMEOUT', 'AI 请求超时')
        }
        let aiStatus = Number(aiResponse.status)
        if (aiStatus < 200 || aiStatus >= 300) {
          let aiErrorCode = 'AI_HTTP_ERROR'
          if (aiStatus === 401 || aiStatus === 403) {
            aiErrorCode = 'AI_AUTH_FAILED'
          } else if (aiStatus === 429) {
            aiErrorCode = 'AI_RATE_LIMITED'
          }
          try {
            let aiErrorBody = JSON.parse(aiResponse.text)
            if (aiErrorBody.error &&
              ['model_not_found', 'model_not_available'].indexOf(aiErrorBody.error.code) >= 0) {
              aiErrorCode = 'AI_MODEL_UNAVAILABLE'
            }
          } catch (aiIgnoredBody) {}
          aiFailure = aiProviderError(
            aiErrorCode,
            'AI 请求失败，HTTP ' + aiStatus + '，请检查认证、模型或服务状态',
            aiStatus,
            aiErrorCode !== 'AI_MODEL_UNAVAILABLE' && [429, 500, 502, 503, 504].indexOf(aiStatus) >= 0
          )
          let aiRetryAfter = Number(aiResponse.retryAfter) * 1000
          if (!isFinite(aiRetryAfter)) {
            let aiWallTime = this.dependencies.wallClock
              ? this.dependencies.wallClock()
              : Date.now()
            aiRetryAfter = Date.parse(aiResponse.retryAfter) - aiWallTime
          }
          aiFailure.retryAfterMs = isFinite(aiRetryAfter) ? Math.min(10000, Math.max(0, aiRetryAfter)) : 0
          throw aiFailure
        }
        let aiJson
        try {
          aiJson = JSON.parse(aiResponse.text)
        } catch (aiInvalidJson) {
          aiEmit('response.parse.error', { error: aiInvalidJson })
          throw aiProviderError('AI_RESPONSE_INVALID', 'AI 响应不是有效 JSON')
        }
        if (!aiJson || typeof aiJson !== 'object' || !aiJson.choices || !aiJson.choices[0] ||
          !aiJson.choices[0].message ||
          typeof aiJson.choices[0].message.content !== 'string' ||
          !aiJson.choices[0].message.content.trim()) {
          throw aiProviderError('AI_RESPONSE_INVALID', 'AI 响应缺少有效文本')
        }
        return _agentBrainStructuredResponse(
          aiJson,
          this.provider,
          aiPayload.model
        )
      } catch (aiCaughtError) {
        aiEmit('attempt.error', { error: aiCaughtError })
        let aiKnownError = aiCaughtError && aiCaughtError.code &&
          (/^AI_/.test(aiCaughtError.code) || aiCaughtError.code === 'TRANSPORT_RESPONSE_INVALID')
        aiFailure = aiKnownError
          ? aiSanitizeTransportError(aiCaughtError, 0)
          : aiProviderError('AI_NETWORK_ERROR', 'AI 网络请求失败', null, true)
        if (!aiKnownError) {
          aiFailure.cause = aiSanitizeTransportError(aiCaughtError, 0)
        }
        if (aiCancel.cancelled) {
          aiFailure = aiProviderError('AI_CANCELLED', 'AI 请求已取消')
        } else if (aiClock() >= aiDeadline) {
          aiFailure = aiProviderError('AI_TIMEOUT', 'AI 请求超时')
        }
      } finally {
        if (aiResponse && typeof aiResponse.close === 'function') {
          aiResponse.close()
        }
      }
      if (!aiFailure.retryable || aiAttempt === this.retryCount) {
        aiEmit('retry.stop', { reason: aiFailure.retryable ? 'attempts_exhausted' : 'not_retryable', error: aiFailure })
        throw aiFailure
      }
      // 退避耗尽预算就停止，不额外开始一次请求；等待分片检查取消，
      // 正在执行的原生请求则由取消信号直接调用 call.cancel()。
      let aiWaitMs = Math.max(Math.pow(2, aiAttempt) * 1000, aiFailure.retryAfterMs || 0)
      let aiWaitUntil = aiClock() + aiWaitMs
      if (aiWaitUntil >= aiDeadline) {
        aiEmit('retry.stop', { reason: 'budget_exhausted', waitMs: aiWaitMs, error: aiFailure })
        throw aiProviderError('AI_TIMEOUT', 'AI 请求超时')
      }
      aiEmit('retry', { waitMs: aiWaitMs, error: aiFailure })
      while (aiClock() < aiWaitUntil) {
        if (aiCancel.cancelled) {
          throw aiProviderError('AI_CANCELLED', 'AI 请求已取消')
        }
        aiSleep(Math.min(100, aiWaitUntil - aiClock()))
      }
    }
  } catch (aiFinalError) {
    aiEmit('stop', { reason: aiFinalError.code || 'exception', error: aiFinalError })
    throw aiFinalError
  }
}
module.exports = OpenAIProvider
