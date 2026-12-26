// Agent 配置的纯解析边界：只接收 agent_settings，不加载配置、凭证或运行环境。
// 返回独立快照；错误抛出且不回显配置值，避免调用方误用部分结果或泄漏密钥。
function invalidSetting (field, reason) {
  let error = new Error('Agent 配置无效：' + field + ' ' + reason)
  error.code = 'AGENT_SETTINGS_INVALID'
  error.field = field
  throw error
}

function requireObject (value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    invalidSetting(field, '必须是普通对象')
  }
  let prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    invalidSetting(field, '必须是普通对象')
  }
  Object.getOwnPropertyNames(value).forEach(function (key) {
    let descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
      invalidSetting(field, '不允许访问器')
    }
  })
  if (typeof Object.getOwnPropertySymbols === 'function' &&
    Object.getOwnPropertySymbols(value).length > 0) {
    invalidSetting(field, '不允许 Symbol 字段')
  }
  return value
}

function ownValue (object, key, fallback, field) {
  let descriptor = Object.getOwnPropertyDescriptor(object, key)
  if (!descriptor) {
    return fallback
  }
  // 不执行 getter；配置只能是数据，不能在解析期间触发外部操作。
  if (!Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
    invalidSetting(field, '不允许访问器')
  }
  return descriptor.value
}

function booleanValue (object, key, fallback, field) {
  let value = ownValue(object, key, fallback, field)
  if (typeof value !== 'boolean') {
    invalidSetting(field, '必须是布尔值')
  }
  return value
}

function stringValue (object, key, fallback, field) {
  let value = ownValue(object, key, fallback, field)
  if (typeof value !== 'string') {
    invalidSetting(field, '必须是字符串')
  }
  return value
}

function numberValue (object, key, fallback, field, minimum, maximum, integer) {
  let value = ownValue(object, key, fallback, field)
  if (typeof value !== 'number' || !isFinite(value) ||
    value < minimum || value > maximum || (integer && Math.floor(value) !== value)) {
    invalidSetting(field, '数值类型或范围错误')
  }
  return value
}

function sectionValue (object, key) {
  return requireObject(ownValue(object, key, {}, key), key)
}

function providerValue (object, fallback, allowed, field) {
  let provider = stringValue(object, 'provider', fallback, field)
  if (!provider.trim() || /[\x00-\x1f\x7f]/.test(provider)) invalidSetting(field, '必须是有效非空名称')
  return provider
}

function protectedOption (key) {
  let normalized = key.replace(/[^a-z0-9]/gi, '').toLowerCase()
  // 扩展参数只能补充模型选项，不能重定向请求、替换输入或改变认证和工具权限。
  let reserved = [
    'proto', 'prototype', 'constructor',
    'messages', 'model', 'stream', 'streamoptions',
    'url', 'baseurl', 'endpoint', 'headers', 'host', 'method', 'body', 'payload',
    'provider', 'enabled', 'auth', 'authmode', 'authorization', 'proxyauthorization',
    'apikey', 'key', 'token', 'accesstoken', 'refreshtoken', 'bearertoken',
    'secret', 'clientsecret', 'password', 'credential', 'credentials',
    'cookie', 'cookies', 'setcookie', 'xapikey',
    'tools', 'toolchoice', 'functions', 'functioncall', 'paralleltoolcalls'
  ]
  return reserved.indexOf(normalized) >= 0 ||
    /authorization|apikey|password|secret|credential/.test(normalized)
}

function copyOption (value, field, ancestors) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'number' && isFinite(value)) {
    return value
  }
  if (!value || typeof value !== 'object') {
    invalidSetting(field, '必须是 JSON 数据')
  }
  // 限制嵌套并拒绝循环，避免配置错误耗尽栈；不用 JSON.stringify 执行自定义 toJSON。
  if (ancestors.length >= 32 || ancestors.indexOf(value) >= 0) {
    invalidSetting(field, '存在循环或嵌套过深')
  }
  let array = Array.isArray(value)
  if (!array) {
    requireObject(value, field)
  }
  let nextAncestors = ancestors.concat([value])
  let result = array ? [] : {}
  Object.getOwnPropertyNames(value).forEach(function (key) {
    if (array && key === 'length') {
      return
    }
    if (protectedOption(key)) {
      invalidSetting(field, '包含受保护的请求字段')
    }
    if (array && !/^(0|[1-9][0-9]*)$/.test(key)) {
      invalidSetting(field, '数组不允许附加属性')
    }
    let item = ownValue(value, key, undefined, field)
    result[key] = copyOption(item, field, nextAncestors)
  })
  if (array && Object.keys(result).length !== value.length) {
    invalidSetting(field, '数组不允许缺失元素')
  }
  if (typeof Object.getOwnPropertySymbols === 'function' &&
    Object.getOwnPropertySymbols(value).length > 0) {
    invalidSetting(field, '不允许 Symbol 字段')
  }
  return result
}

function optionsValue (object, field) {
  let value = ownValue(object, 'providerOptions', {}, field)
  requireObject(value, field)
  return copyOption(value, field, [])
}

function resolveBrain (brain) {
  let provider = providerValue(brain, 'deepseek', ['deepseek', 'openai_compatible'], 'brain.provider')
  // 兼容服务必须自行指定目的地和模型，不能因缺省值把凭证发送到 DeepSeek。
  let deepseek = provider === 'deepseek'
  return {
    enabled: booleanValue(brain, 'enabled', false, 'brain.enabled'),
    provider: provider,
    baseUrl: stringValue(brain, 'baseUrl', deepseek ? 'https://api.deepseek.com' : '', 'brain.baseUrl'),
    apiKey: stringValue(brain, 'apiKey', '', 'brain.apiKey'),
    model: stringValue(brain, 'model', deepseek ? 'deepseek-flash' : '', 'brain.model'),
    temperature: numberValue(brain, 'temperature', 0.2, 'brain.temperature', 0, 2, false),
    maxTokens: numberValue(brain, 'maxTokens', 4096, 'brain.maxTokens', 1, 9007199254740991, true),
    timeoutSeconds: numberValue(brain, 'timeoutSeconds', 60, 'brain.timeoutSeconds', 1, 9007199254740991, true),
    contextTokens: numberValue(brain, 'contextTokens', 32768, 'brain.contextTokens', 1, 9007199254740991, true),
    providerOptions: optionsValue(brain, 'brain.providerOptions')
  }
}

function resolveVision (vision) {
  let provider = providerValue(vision, 'bigmodel', ['bigmodel', 'openai_compatible'], 'vision.provider')
  return {
    enabled: booleanValue(vision, 'enabled', true, 'vision.enabled'),
    provider: provider,
    baseUrl: stringValue(vision, 'baseUrl', provider === 'bigmodel' ? 'https://open.bigmodel.cn/api/paas/v4' : '', 'vision.baseUrl'),
    apiKey: stringValue(vision, 'apiKey', '', 'vision.apiKey'),
    model: stringValue(vision, 'model', provider === 'bigmodel' ? 'autoglm-phone' : '', 'vision.model'),
    timeoutSeconds: numberValue(vision, 'timeoutSeconds', 45, 'vision.timeoutSeconds', 1, 9007199254740991, true),
    providerOptions: optionsValue(vision, 'vision.providerOptions')
  }
}

/**
 * 接收 agent_settings 本身，缺省字段补默认；显式类型错误抛 AGENT_SETTINGS_INVALID。
 * 只读取已声明字段，不尝试识别旧配置或迁移。返回值不与输入共享嵌套对象。
 * 此处允许空凭证以支持未配置状态；请求入口仍须检查启用门禁和必填凭证。
 */
function resolve (settings) {
  if (typeof settings === 'undefined') settings = {}
  requireObject(settings, 'agent_settings')
  let runtime = sectionValue(settings, 'runtime')
  let observe = sectionValue(settings, 'observe')
  return {
    enabled: booleanValue(settings, 'enabled', false, 'enabled'),
    runtime: {
      maxRounds: numberValue(runtime, 'maxRounds', 15, 'runtime.maxRounds', 1, 9007199254740991, true)
    },
    observe: {
      ocr: booleanValue(observe, 'ocr', true, 'observe.ocr'),
      accessibility: booleanValue(observe, 'accessibility', true, 'observe.accessibility'),
      vision: booleanValue(observe, 'vision', false, 'observe.vision')
    },
    brain: resolveBrain(sectionValue(settings, 'brain')),
    vision: resolveVision(sectionValue(settings, 'vision'))
  }
}

module.exports = { resolve: resolve }
