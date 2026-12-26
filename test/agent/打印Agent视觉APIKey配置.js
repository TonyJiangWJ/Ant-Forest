// 手工配置诊断：只输出状态和长度，不输出密钥、字符片段或配置对象。
let AgentVisionApiKeySettings = require('../../lib/agent/Settings.js')
let AgentVisionApiKeyClient = require('../../lib/agent/model/VisionClient.js')

console.log('Agent 视觉 API Key 配置排查（不发送请求）')
console.log('source=agent_settings.vision.apiKey')
try {
  let configModule = require('../../config.js')(runtime, global)
  let settings = AgentVisionApiKeySettings.resolve((configModule.config || {}).agent_settings)
  let vision = settings.vision
  console.log('provider=' + vision.provider)
  console.log('enabled=' + vision.enabled)
  console.log('baseUrlConfigured=' + (vision.baseUrl.length > 0))
  console.log('modelConfigured=' + (vision.model.length > 0))
  console.log('apiKeyConfigured=' + (vision.apiKey.length > 0))
  console.log('apiKeyLength=' + vision.apiKey.length)
  let validatedKey = AgentVisionApiKeyClient.validateApiKey(vision.apiKey, 'vision.apiKey')
  console.log('normalizedLength=' + validatedKey.length)
  console.log('keyValidation=pass')
  // 构造只校验配置，BigModel 工具仍在真正识别时才加载。
  new AgentVisionApiKeyClient.VisionClient({ settings: settings })
  console.log('clientValidation=pass')
} catch (e) {
  // 不回显异常：配置加载或第三方异常可能携带凭证。
  console.log('validation=fail')
  console.log('请检查新视觉配置的类型、启用状态、凭证及目标设置；不会回退旧配置。')
}
