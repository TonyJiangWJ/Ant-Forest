// 这里只定义答题配置规则，不读取运行时、存储或网络。
// 默认值不继承旧答题渠道、Key 或模型，预设也不代填可用模型。
let aiEditableFields = [
  'provider',
  'protocol',
  'baseUrl',
  'model',
  'authMode',
  'timeoutSeconds',
  'retryCount',
  'temperature',
  'maxTokens',
  'allowHttp'
]
function aiConfigError(field, message, code) {
  let aiRuleError = new Error(message)
  aiRuleError.code = code || 'AI_CONFIG_INVALID'
  aiRuleError.fieldErrors = {}
  if (field) {
    aiRuleError.fieldErrors[field] = message
  }
  return aiRuleError
}
function getDefaults() {
  return {
    schemaVersion: 1,
    revision: 0,
    provider: 'custom',
    protocol: 'openai_chat_completions',
    baseUrl: '',
    model: '',
    apiKey: '',
    authMode: 'bearer',
    timeoutMigrationVersion: 1,
    timeoutSeconds: 300,
    retryCount: 1,
    temperature: null,
    maxTokens: null,
    allowHttp: false,
    credentialBaseUrl: ''
  }
}
function getMetadata() {
  return {
    defaults: getDefaults(),
    editableFields: aiEditableFields.slice(),
    protocols: ['openai_chat_completions'],
    authModes: ['bearer', 'none'],
    limits: {
      timeoutSeconds: [5, 300],
      retryCount: [0, 3],
      temperature: [0, 2],
      maxTokens: [1, 131072]
    },
    presets: [
      { provider: 'custom', baseUrl: '', model: '' },
      { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: '' },
      { provider: 'kimi', aliases: ['moonshot'], baseUrl: 'https://api.moonshot.cn/v1', model: '' },
      { provider: 'mimo', baseUrl: 'https://api.xiaomimimo.com/v1', model: '' },
      { provider: 'chatgml', aliases: ['chatglm', 'glm', 'zhipu', '智谱'], baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: '' }
    ]
  }
}
function normalize(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw aiConfigError('', 'AI 配置必须为对象')
  }
  if (typeof input.schemaVersion !== 'undefined' && input.schemaVersion !== 1) {
    throw aiConfigError('', 'AI 配置版本不支持，请升级')
  }
  let aiNormalized = getDefaults()
  // 在补默认值前保留旧记录身份；只有持锁持久化成功才算迁移完成。
  aiNormalized.timeoutMigrationVersion = typeof input.timeoutMigrationVersion === 'undefined'
    ? 0 : input.timeoutMigrationVersion
  if ([0, 1].indexOf(aiNormalized.timeoutMigrationVersion) < 0) {
    throw aiConfigError('', 'AI 超时迁移版本不支持')
  }
  Object.keys(aiNormalized).forEach(function (aiField) {
    if (typeof input[aiField] !== 'undefined') {
      aiNormalized[aiField] = input[aiField]
    }
  })
  let aiTextFields = [
    'provider',
    'protocol',
    'baseUrl',
    'model',
    'apiKey',
    'authMode',
    'credentialBaseUrl'
  ]
  aiTextFields.forEach(function (aiTextField) {
    if (typeof aiNormalized[aiTextField] !== 'string') {
      throw aiConfigError(aiTextField, '字段必须为文本')
    }
    aiNormalized[aiTextField] = aiNormalized[aiTextField].trim()
  })
  aiNormalized.baseUrl = aiNormalized.baseUrl.replace(/\/+$/, '')
  let aiNumberFields = ['timeoutSeconds', 'retryCount', 'temperature', 'maxTokens']
  aiNumberFields.forEach(function (aiNumberField) {
    let aiNumberValue = aiNormalized[aiNumberField]
    if ((aiNumberField === 'temperature' || aiNumberField === 'maxTokens') && (
      aiNumberValue === '' || aiNumberValue === null)) {
      aiNormalized[aiNumberField] = null
    } else if (typeof aiNumberValue === 'boolean' || aiNumberValue === '' || aiNumberValue === null) {
      throw aiConfigError(aiNumberField, '请输入有效数字')
    } else {
      aiNormalized[aiNumberField] = Number(aiNumberValue)
    }
  })
  return aiNormalized
}
function validateForSave(input, options) {
  let aiValidated = normalize(input)
  let aiValidationOptions = options || {}
  if (typeof aiValidated.allowHttp !== 'boolean') {
    throw aiConfigError('allowHttp', 'HTTP 风险确认必须为布尔值')
  }
  if (typeof aiValidated.revision !== 'number' || !isFinite(aiValidated.revision) ||
    aiValidated.revision < 0 ||
    Math.floor(aiValidated.revision) !== aiValidated.revision ||
    aiValidated.revision >= 9007199254740991) {
    throw aiConfigError('', 'AI 配置版本号无效')
  }
  if (aiValidationOptions.allowEmpty && !aiValidated.baseUrl && !aiValidated.model &&
    !aiValidated.apiKey) {
    validateForSave(
      Object.assign({}, aiValidated, { baseUrl: 'https://unconfigured.invalid', model: 'unconfigured' }),
      { allowCleared: true })
    return aiValidated
  }
  if (!aiValidated.provider) {
    throw aiConfigError('provider', '请填写提供商标识')
  }
  if (aiValidated.protocol !== 'openai_chat_completions') {
    throw aiConfigError('protocol', '仅支持 Chat Completions 非流式协议')
  }
  // baseUrl 是含网关前缀、版本路径的 API 根地址，不自动补 /v1。
  // 完整 endpoint 必须由用户改回根地址，避免重复拼接请求路径。
  let aiUrlMatch = /^(https?):\/\/(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(?::([0-9]+))?(\/[^\s?#]*)?$/.exec(
    aiValidated.baseUrl
  )
  if (!aiUrlMatch || /[@\\\s?#]/.test(aiValidated.baseUrl) || (
    aiUrlMatch[3] && (+aiUrlMatch[3] < 1 || +aiUrlMatch[3] > 65535))) {
    throw aiConfigError('baseUrl', '请输入绝对 HTTP(S) API 根地址，不含凭据、query 或 fragment')
  }
  if (/\/chat\/completions$/i.test(aiValidated.baseUrl)) {
    throw aiConfigError('baseUrl', '请移除 /chat/completions，填写 API 根地址')
  }
  if (aiUrlMatch[1] === 'http' && aiValidated.allowHttp !== true) {
    throw aiConfigError('allowHttp', 'HTTP 会明文传输题目及凭据，请明确确认风险')
  }
  if (!aiValidated.model) {
    throw aiConfigError('model', '请填写当前可用的模型 ID')
  }
  if (['bearer', 'none'].indexOf(aiValidated.authMode) < 0) {
    throw aiConfigError('authMode', '认证方式无效')
  }
  if (/[\r\n]/.test(aiValidated.apiKey) || /^[*•●]+$/.test(aiValidated.apiKey)) {
    throw aiConfigError('apiKey', 'API Key 不能为掩码或包含换行')
  }
  if (aiValidated.authMode === 'bearer') {
    if (!aiValidated.apiKey && !aiValidationOptions.allowCleared) {
      throw aiConfigError('apiKey', '请配置 API Key，或明确选择无认证')
    }
    if (aiValidated.apiKey && aiValidated.credentialBaseUrl !== aiValidated.baseUrl) {
      throw aiConfigError('apiKey', '请确认凭据归属后保存')
    }
  }
  let aiLimits = getMetadata().limits
  Object.keys(aiLimits).forEach(function (aiRangeField) {
    let aiRangeValue = aiValidated[aiRangeField]
    if (aiRangeValue === null && (aiRangeField === 'temperature' || aiRangeField === 'maxTokens')) {
      return
    }
    let aiRange = aiLimits[aiRangeField]
    if (!isFinite(aiRangeValue) || aiRangeValue < aiRange[0] || aiRangeValue > aiRange[1] || (
      aiRangeField !== 'temperature' && Math.floor(aiRangeValue) !== aiRangeValue)) {
      throw aiConfigError(aiRangeField, '数值超出范围 ' + aiRange.join('–'))
    }
  })
  return aiValidated
}
function resolveForRequest(input) {
  return validateForSave(input)
}
// revision 防止旧草稿覆盖新记录；原生调用方须在同一文件锁内重读并写入。
// 本函数只校验本次保存，不提供跨引擎互斥。
function prepareSave(current, request) {
  let aiCurrent = normalize(current)
  let aiSaveRequest = request || {}
  if (aiSaveRequest.expectedRevision !== aiCurrent.revision) {
    throw aiConfigError('', '配置已变更，请重新加载后保存', 'AI_CONFIG_CONFLICT')
  }
  let aiNext = normalize(aiCurrent)
  Object.keys(aiSaveRequest.config || {}).forEach(function (aiSaveField) {
    if (aiEditableFields.indexOf(aiSaveField) < 0) {
      throw aiConfigError(aiSaveField, '不允许修改此字段')
    }
    aiNext[aiSaveField] = aiSaveRequest.config[aiSaveField]
  })
  aiNext = normalize(aiNext)
  let aiSecretAction = aiSaveRequest.apiKeyAction || 'keep'
  if (['keep', 'replace', 'clear'].indexOf(aiSecretAction) < 0) {
    throw aiConfigError('apiKey', '凭据操作无效')
  }
  if (aiSecretAction === 'replace') {
    if (typeof aiSaveRequest.apiKey !== 'string' || !aiSaveRequest.apiKey.trim()) {
      throw aiConfigError('apiKey', '请输入新 API Key')
    }
    aiNext.apiKey = aiSaveRequest.apiKey.trim()
  }
  if (aiSecretAction === 'clear') {
    aiNext.apiKey = ''
    aiNext.credentialBaseUrl = ''
    // 清除同时表示停用，不能让原本无认证的本地服务继续请求。
    aiNext.authMode = 'bearer'
  }
  // 保留 Key 不等于允许改投其他服务；换 Key 或变更目标均需本次确认。
  // 凭据绑定完整根路径，同域名下切换网关前缀也属于目标变更。
  let aiDestinationChanged = aiNext.baseUrl !== aiCurrent.baseUrl || aiNext.provider !== aiCurrent.provider ||
    aiNext.authMode !== aiCurrent.authMode
  if (aiNext.apiKey && (aiDestinationChanged || aiSecretAction === 'replace') &&
    aiSaveRequest.credentialConfirmed !== true) {
    throw aiConfigError('apiKey', '请确认凭据属于本次服务地址')
  }
  if (aiNext.apiKey) {
    aiNext.credentialBaseUrl = aiNext.baseUrl
  }
  let aiUnchanged = aiEditableFields.every(function (aiCompareField) {
    return aiNext[aiCompareField] === aiCurrent[aiCompareField]
  })
  aiNext = validateForSave(aiNext, {
    allowEmpty: aiUnchanged,
    allowCleared: aiSecretAction === 'clear' || (aiUnchanged && !aiCurrent.apiKey)
  })
  aiNext.revision = aiCurrent.revision + 1
  return aiNext
}
function toPublicView(input) {
  let aiPublic = normalize(input)
  let aiReady = true
  try {
    resolveForRequest(aiPublic)
  } catch (aiNotReady) {
    aiReady = false
  }
  let aiHasKey = !!aiPublic.apiKey
  delete aiPublic.apiKey
  return {
    config: aiPublic,
    hasApiKey: aiHasKey,
    revision: aiPublic.revision,
    ready: aiReady,
    metadata: getMetadata()
  }
}
module.exports = {
  getDefaults: getDefaults,
  getMetadata: getMetadata,
  normalize: normalize,
  validateForSave: validateForSave,
  resolveForRequest: resolveForRequest,
  prepareSave: prepareSave,
  toPublicView: toPublicView,
  error: aiConfigError
}
