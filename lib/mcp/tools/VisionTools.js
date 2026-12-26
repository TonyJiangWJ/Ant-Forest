// 工具边界读取新配置；客户端只接收显式快照，不读取全局配置或旧凭证。
function getSettings (ctx) {
  let Settings = require('../../agent/Settings.js')
  if (typeof ctx.settings !== 'undefined') return Settings.resolve(ctx.settings)
  let config = ctx.config
  if (!config) config = require('../../../config.js')(runtime, global).config
  return Settings.resolve(config.agent_settings)
}

function captureScreen (ctx) {
  if (ctx && typeof ctx.captureScreen === 'function') return ctx.captureScreen()
  return getCommonFunctions().captureScreen(3)
}

function getCommonFunctions () {
  let singletonRequire = require('../../SingletonRequirer.js')(runtime, global)
  return singletonRequire('CommonFunction')
}

function createClient (settings, args, ctx) {
  let vision = settings.vision
  let targetChanged = ['provider', 'baseUrl'].some(function (key) {
    return args[key] !== undefined && args[key] !== null && args[key] !== vision[key]
  })
  // 参数可换目标，但不能替调用方授权旧凭证；新目标必须显式提供自己的 Key。
  if (targetChanged) vision.apiKey = ''
  ;['provider', 'baseUrl', 'apiKey', 'model'].forEach(function (key) {
    if (args[key] !== undefined && args[key] !== null) vision[key] = args[key]
  })
  if (args.providerOptions !== undefined) vision.providerOptions = args.providerOptions
  if (args.timeout !== undefined && args.timeout !== null) vision.timeoutSeconds = args.timeout
  let VisionClient = require('../../agent/model/VisionClient.js').VisionClient
  return new VisionClient({ settings: settings, dependencies: ctx.visionDependencies })
}

function hasMeaningfulParsed (parsed) {
  if (!parsed || typeof parsed !== 'object') return false
  return Object.keys(parsed).length > 0
}

module.exports = [{
  name: 'vision.recognize',
  description: '调用可配置视觉 Provider 识别屏幕目标坐标。',
  schema: {
    type: 'object',
    required: ['prompt'],
    properties: {
      prompt: { type: 'string' },
      region: { type: ['array', 'null'], items: { type: 'number' } },
      provider: { type: ['string', 'null'] },
      model: { type: ['string', 'null'] },
      timeout: { type: ['number', 'null'], description: '请求超时，单位：秒' },
      apiKey: { type: ['string', 'null'] },
      baseUrl: { type: ['string', 'null'] },
      providerOptions: { type: 'object', description: '模型扩展参数，禁止覆盖请求目标、认证和消息' }
    }
  },
  executor: function (args, ctx) {
    args = args || {}
    ctx = ctx || {}
    let settings = getSettings(ctx)
    if (!settings.vision.enabled) {
      return { success: false, data: {}, error: '视觉模型未启用', cost: 0 }
    }
    let provider = createClient(settings, args, ctx)
    let screen = captureScreen(ctx)
    if (!screen) throw new Error('截图失败，无法视觉识别')
    let start = new Date().getTime()
    let result = provider.recognizeWithBounds(screen, args.region || null, args.prompt, provider.options || {}) || {}
    // 协议响应原文（包括错误 JSON）不代表有效感知文本。
    let hasText = [result.text, result.rawText, result.content].some(function (text) {
      return typeof text === 'string' && text.trim().length > 0
    })
    let hasParsed = hasMeaningfulParsed(result.parsed)
    let hasCoordinate = !!(result.coordinate || result.coordinates)
    let status = 'perception_ok'
    let success = true
    let error = ''
    if (result.error && !hasCoordinate && !hasText && !hasParsed) {
      status = 'api_failed'
      success = false
      error = result.error
    } else if (!hasText && !hasParsed && !hasCoordinate) {
      status = 'no_signal'
      success = false
      error = '视觉识别无有效信号'
    } else if (result.parseError) {
      status = 'parse_failed'
    }
    let data = {
      provider: result.provider || provider.provider,
      model: result.model || (provider.options && provider.options.model) || '',
      coordinate: result.coordinate || result.coordinates || null,
      coordinates: result.coordinate || result.coordinates || null,
      text: result.text || result.rawText || result.content || '',
      rawText: result.rawText || result.text || result.content || '',
      content: result.content || result.text || '',
      parsed: result.parsed || null,
      raw: result.raw || {},
      rawResponse: result.rawResponse || result.raw || {},
      responseText: result.responseText || '',
      parseError: result.parseError || '',
      confidence: result.confidence,
      status: status,
      error: result.error || error
    }
    return { success: success, data: data, error: error, cost: new Date().getTime() - start }
  }
}]
