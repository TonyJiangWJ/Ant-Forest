// 只共享静态预设，不读取任何用户配置。
let agentMetadataRules = require('../../AIRequestConfig.js')
let agentMetadataSettings = require('../Settings.js')
function adapter(role, provider) {
  return role === 'vision' && provider === 'bigmodel' ? 'bigmodel' : 'openai_chat_completions'
}
function effectiveUrl(role, config) {
  return (role === 'vision' && config.provider === 'bigmodel' && !config.baseUrl
    ? 'https://open.bigmodel.cn/api/paas/v4' : config.baseUrl).trim().replace(/\/+$/, '')
}
module.exports = {
  getMetadata: function () {
    return { presets: JSON.parse(JSON.stringify(agentMetadataRules.getMetadata().presets)),
      defaults: agentMetadataSettings.resolve(), protocol: 'openai_chat_completions' }
  },
  adapter: adapter,
  effectiveUrl: effectiveUrl
}
