// 视觉选择与响应适配；兼容服务复用 HTTP，BigModel 设备工具只在识别时加载。
let Settings = require("../Settings.js")
let OpenAIProvider = require("./OpenAIProvider.js")

function VisionClient (options) {
  options = options || {}
  if (!options.settings) throw new Error("VisionClient requires resolved settings")
  let vision = Settings.resolve(options.settings).vision
  if (!vision.enabled) throw new Error("视觉模型未启用")
  vision.apiKey = validateVisionApiKey(vision.apiKey, "vision.apiKey")
  if (vision.provider !== "bigmodel" && (!vision.baseUrl || !vision.model)) {
    throw new Error("缺少视觉模型 Base URL 或 Model")
  }
  return vision.provider === "bigmodel"
    ? new BigModelVision(vision, options.dependencies)
    : new CompatibleVision(vision, options.dependencies)
}

function normalizeVisionApiKey (value) {
  if (typeof value === 'undefined' || value === null) return ''
  let apiKey = (value + '').trim()
  let bearerMatch = /^Bearer\s+(.+)$/i.exec(apiKey)
  if (bearerMatch) apiKey = bearerMatch[1].trim()
  return apiKey
}

function describeVisionApiKeyIllegalChar (apiKey) {
  apiKey = apiKey || ''
  for (let i = 0; i < apiKey.length; i++) {
    let code = apiKey.charCodeAt(i)
    if (code <= 31 || code >= 127) {
      return { index: i, code: '0x' + code.toString(16), char: apiKey.charAt(i) }
    }
  }
  return null
}

function validateVisionApiKey (apiKey, source) {
  apiKey = normalizeVisionApiKey(apiKey)
  source = source || 'unknown'
  if (!apiKey) throw new Error('缺少视觉模型 API Key：' + source)
  let illegalChar = describeVisionApiKeyIllegalChar(apiKey)
  if (illegalChar) {
    throw new Error('视觉模型 API Key 包含非法字符，请检查 ' + source + '，位置 ' + illegalChar.index + '，字符码点 ' + illegalChar.code + '，长度 ' + apiKey.length)
  }
  return apiKey
}

// 构造配置与调用级扩展共用 Settings 的保护规则，返回独立 JSON 快照。
function validateProviderOptions (providerOptions) {
  return Settings.resolve({
    vision: providerOptions === undefined ? {} : { providerOptions: providerOptions }
  }).vision.providerOptions
}

// 两种客户端的调用级配置采用同一校验；固定协议实例不允许偷偷切换 Provider。
function resolveCallOptions (configured, overrides) {
  overrides = overrides || {}
  let options = Object.assign({}, configured, overrides)
  if (options.provider !== configured.provider) throw new Error('切换视觉 Provider 必须创建新客户端')
  if (options.baseUrl !== configured.baseUrl && overrides.apiKey === undefined) options.apiKey = ''
  let vision = Settings.resolve({ vision: options }).vision
  if (!vision.enabled) throw new Error('视觉模型未启用')
  vision.apiKey = validateVisionApiKey(vision.apiKey, 'vision.apiKey')
  if (vision.provider !== 'bigmodel' && (!vision.baseUrl || !vision.model)) {
    throw new Error('缺少视觉模型 Base URL 或 Model')
  }
  return Object.assign({}, overrides, vision)
}

function CompatibleVision (options, dependencies) {
  options = options || {}
  this.dependencies = dependencies || {}
  this.provider = 'openai_compatible'
  this.options = options
  this.baseUrl = options.baseUrl || ''
  this.apiKey = options.apiKey || ''
  this.model = options.model || ''
  this.timeout = options.timeoutSeconds || 45
}

CompatibleVision.prototype.buildImageUrl = function (imageBase64, options) {
  options = options || {}
  if (!imageBase64) return null
  if (/^data:image\/.+;base64,/.test(imageBase64)) return imageBase64
  return 'data:' + (options.mimeType || 'image/png') + ';base64,' + imageBase64
}

CompatibleVision.prototype.buildPayload = function (imageBase64, prompt, options) {
  options = options || {}
  let imageUrl = this.buildImageUrl(imageBase64, options)
  if (!imageUrl) return null
  return {
    model: options.model || this.model,
    messages: [{
      role: 'user',
      content: [{
        type: 'image_url',
        image_url: { url: imageUrl }
      }, {
        type: 'text',
        text: prompt
      }]
    }],
    stream: false
  }
}

CompatibleVision.prototype.extractContent = function (message) {
  if (!message) return ''
  let content = message.content
  if (typeof content === 'string') return content
  if (content && content.length) {
    return content.map(function (item) {
      return item.text || JSON.stringify(item)
    }).join('')
  }
  return ''
}

CompatibleVision.prototype.findCoordinatePair = function (content) {
  if (!content) return null
  let regexList = [
    /element\s*=\s*\[\s*(\d{1,4})\s*,\s*(\d{1,4})\s*\]/i,
    /do\(\s*action\s*=\s*"Tap"\s*,\s*element\s*=\s*\[\s*(\d{1,4})\s*,\s*(\d{1,4})\s*\]/i,
    /[\(（]\s*(\d{1,4})\s*[,，]\s*(\d{1,4})\s*[\)）]/
  ]
  for (let i = 0; i < regexList.length; i++) {
    let match = regexList[i].exec(content)
    if (match && match.length >= 3) {
      return { rawX: parseInt(match[1]), rawY: parseInt(match[2]) }
    }
  }
  return null
}

CompatibleVision.prototype.getImageSize = function (image, options) {
  options = options || {}
  let imageWidth = options.imageWidth
  let imageHeight = options.imageHeight
  if ((!imageWidth || !imageHeight) && image) {
    try {
      imageWidth = image.getWidth ? image.getWidth() : image.width
      imageHeight = image.getHeight ? image.getHeight() : image.height
    } catch (e) {
      // ignore
    }
  }
  if (!imageWidth || !imageHeight) return null
  return { width: parseInt(imageWidth), height: parseInt(imageHeight) }
}

CompatibleVision.prototype.convertCoordinate = function (rawCoordinate, options) {
  if (!rawCoordinate) return null
  options = options || {}
  let imageWidth = parseInt(options.imageWidth)
  let imageHeight = parseInt(options.imageHeight)
  let scaleBase = parseInt(options.scaleBase || 1000)
  if (!(imageWidth > 0 && imageHeight > 0)) {
    return {
      x: rawCoordinate.rawX,
      y: rawCoordinate.rawY,
      rawX: rawCoordinate.rawX,
      rawY: rawCoordinate.rawY,
      imageWidth: imageWidth || null,
      imageHeight: imageHeight || null,
      scaleBase: scaleBase,
      converted: false
    }
  }
  return {
    x: parseInt(rawCoordinate.rawX / scaleBase * imageWidth),
    y: parseInt(rawCoordinate.rawY / scaleBase * imageHeight),
    rawX: rawCoordinate.rawX,
    rawY: rawCoordinate.rawY,
    imageWidth: imageWidth,
    imageHeight: imageHeight,
    scaleBase: scaleBase,
    converted: true
  }
}

CompatibleVision.prototype.offsetCoordinateByRegion = function (coordinate, region) {
  if (!coordinate || !region || region.length < 2) return coordinate
  coordinate.x = coordinate.x + parseInt(region[0])
  coordinate.y = coordinate.y + parseInt(region[1])
  coordinate.region = region
  return coordinate
}

CompatibleVision.prototype.cropImageIfNeeded = function (image, region) {
  if (!image || !region || region.length < 4 || typeof images === 'undefined') {
    return { image: image, region: null, recycledAfterUse: false }
  }
  let clipped = images.clip(image, parseInt(region[0]), parseInt(region[1]), parseInt(region[2]), parseInt(region[3]))
  if (!clipped) return { image: image, region: null, recycledAfterUse: false }
  return { image: clipped, region: region, recycledAfterUse: true }
}

CompatibleVision.prototype.inspectResponse = function (responseText, options) {
  options = options || {}
  try {
    let json = JSON.parse(responseText)
    let choices = json.choices || []
    let message = choices.length > 0 ? choices[0].message : null
    let content = this.extractContent(message)
    let coordinate = this.convertCoordinate(this.findCoordinatePair(content), options)
    return {
      provider: this.provider,
      model: options.model || this.model,
      coordinate: coordinate || null,
      coordinates: coordinate || null,
      text: content,
      rawText: content,
      content: content,
      raw: json,
      rawResponse: json,
      responseText: responseText,
      error: json.error ? '视觉模型返回错误' : ''
    }
  } catch (e) {
    return {
      provider: this.provider,
      model: options.model || this.model,
      coordinate: null,
      coordinates: null,
      raw: {},
      responseText: responseText,
      parseError: '视觉模型响应解析失败',
      error: '视觉模型响应解析失败'
    }
  }
}

CompatibleVision.prototype.requestImageBase64 = function (imageBase64, prompt, options) {
  options = resolveCallOptions(this.options, options)
  let providerOptions = options.providerOptions
  if (options.mockResponse) return this.inspectResponse(options.mockResponse, options)
  let payload = this.buildPayload(imageBase64, prompt, options)
  if (!payload) throw new Error("构建视觉模型请求参数失败")
  let apiKey = options.apiKey
  let transport = new OpenAIProvider({}, this.dependencies)
  let response = null
  try {
    response = transport.executeRequest({
      url: options.baseUrl.replace(/\/+$/, "") + "/chat/completions",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
      payload: Object.assign({}, providerOptions, payload)
    }, options.remainingMs || options.timeoutSeconds * 1000, options.cancellation || OpenAIProvider.createCancellation())
    if (options.diagnostic) validateDiagnosticVisionResponse(response)
    if (response.status < 200 || response.status >= 300) {
      return { provider: this.provider, model: options.model || this.model, coordinate: null, raw: {},
        error: "视觉模型请求失败，HTTP " + response.status }
    }
    return this.inspectResponse(response.text, options)
  } finally {
    if (response && typeof response.close === "function") response.close()
  }
}

CompatibleVision.prototype.recognizeWithBounds = function (image, region, prompt, options) {
  options = resolveCallOptions(this.options, options)
  let cropResult = this.cropImageIfNeeded(image, region)
  let targetImage = cropResult.image
  try {
    let imageSize = this.getImageSize(targetImage, options)
    if (imageSize) {
      options.imageWidth = imageSize.width
      options.imageHeight = imageSize.height
    }
    let result = this.requestImageBase64(images.toBase64(targetImage), prompt, options)
    if (result.coordinate && cropResult.region) {
      result.coordinate = this.offsetCoordinateByRegion(result.coordinate, cropResult.region)
    }
    return result
  } finally {
    if (cropResult.recycledAfterUse && targetImage) targetImage.recycle()
  }
}

function BigModelVision (options, dependencies) {
  this.dependencies = dependencies || {}
  this.provider = 'bigmodel'
  this.options = options || {}
  this.model = this.options.model || 'autoglm-phone'
}

// 诊断专用 base64 入口复用历史 body，但不进入其不可取消的旧 HTTP。
BigModelVision.prototype.requestImageBase64 = function (imageBase64, prompt, options) {
  options = resolveCallOptions(this.options, options)
  let util = this.dependencies.visionUtil === undefined ? require('../../BigModelVisionUtil.js') : this.dependencies.visionUtil
  let payload = util.buildRequestBody(imageBase64, prompt, options)
  if (!payload) throw new Error('Invalid image payload')
  let transport = new OpenAIProvider({}, this.dependencies)
  let response = null
  try {
    response = transport.executeRequest({
      url: (options.baseUrl || 'https://open.bigmodel.cn/api/paas/v4').replace(/\/+$/, '') + '/chat/completions',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + options.apiKey }, payload: payload
    }, options.remainingMs || options.timeoutSeconds * 1000, options.cancellation || OpenAIProvider.createCancellation())
    validateDiagnosticVisionResponse(response)
    return { valid: true }
  } finally {
    if (response && typeof response.close === 'function') response.close()
  }
}

function validateDiagnosticVisionResponse(response) {
  let status = response && response.status
  let code = status === 401 || status === 403 ? 'AI_AUTH_FAILED'
    : status === 429 ? 'AI_RATE_LIMITED' : 'AI_HTTP_ERROR'
  if (typeof status !== 'number' || status < 200 || status >= 300 || Math.floor(status) !== status) {
    let error = new Error('Vision request failed'); error.code = code; error.httpStatus = status; throw error
  }
  let json
  try { json = JSON.parse(response.text) } catch (ignored) {}
  let message = json && !json.error && Array.isArray(json.choices) && json.choices[0] && json.choices[0].message
  let content = message && message.content
  let valid = typeof content === 'string' ? !!content.trim() : Array.isArray(content) && content.some(function (block) {
    return block && block.type === 'text' && typeof block.text === 'string' && !!block.text.trim()
  })
  if (!valid) { let error = new Error('Invalid vision response'); error.code = 'AI_RESPONSE_INVALID'; throw error }
}

BigModelVision.prototype.recognizeWithBounds = function (image, region, prompt, options) {
  options = resolveCallOptions(this.options, options)
  // 明确空凭证必须失败，不能进入通用工具后回退到它的独立凭证。
  let apiKey = options.apiKey
  let providerOptions = options.providerOptions
  let visionUtil = this.dependencies.visionUtil === undefined
    ? require("../../BigModelVisionUtil.js")
    : this.dependencies.visionUtil
  if (!visionUtil) throw new Error('视觉识别依赖不可用')
  let result = visionUtil.recognizeWithBounds(image, region || null, prompt, {
    apiKey: apiKey,
    apiKeySource: 'vision.apiKey',
    model: options.model || this.model,
    timeout: options.timeoutSeconds,
    baseUrl: options.baseUrl,
    providerOptions: providerOptions
  }) || {}
  return {
    provider: this.provider,
    model: options.model || this.model,
    coordinate: result.coordinate || result.coordinates || null,
    coordinates: result.coordinate || result.coordinates || null,
    text: result.text || result.content || '',
    rawText: result.rawText || result.content || '',
    content: result.content || result.text || '',
    parsed: result.parsed || null,
    raw: result.raw || {},
    rawResponse: result.rawResponse || result.raw || {},
    responseText: result.responseText || '',
    parseError: result.parseError || '',
    confidence: result.confidence,
    error: result.error || (result.success === false ? '视觉模型请求失败' : '')
  }
}

module.exports = {
  VisionClient: VisionClient,
  validateApiKey: validateVisionApiKey,
  validateProviderOptions: validateProviderOptions
}
