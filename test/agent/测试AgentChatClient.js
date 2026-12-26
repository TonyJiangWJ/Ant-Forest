const Client = require('../../lib/agent/model/BrainClient.js').BrainClient
const Provider = require('../../lib/agent/model/OpenAIProvider.js')
function ok (value, message) { if (!value) throw new Error(message) }
function disabledCode (callback) { try { callback() } catch (error) { return error.code } return '' }
let providerCalls = 0
let dependencies = { provider: { chat: function () { providerCalls++; return 'ok' } } }
;[{}, { enabled: false, brain: { enabled: true } }, { enabled: true, brain: { enabled: false } }].forEach(function (settings) {
  let client = new Client({ settings: settings, dependencies: dependencies })
  ok(disabledCode(function () { client.chat([], { enabled: true, mockResponse: 'mock' }) }) === 'AGENT_BRAIN_DISABLED', '缺失或关闭任一全局门禁必须拒绝')
  ok(providerCalls === 0, '拒绝时 Provider 零调用')
})
let enabledClient = new Client({ settings: { enabled: true, brain: { enabled: true } }, dependencies: dependencies })
ok(disabledCode(function () { enabledClient.chat([], { enabled: false }) }) === 'AGENT_BRAIN_DISABLED', 'task 可进一步收紧 Brain 权限')
ok(disabledCode(function () { enabledClient.chat([]) }) === 'AGENT_BRAIN_DISABLED', '缺失请求许可应拒绝')
ok(enabledClient.chat([], { enabled: true }) === 'ok' && providerCalls === 1, '所有门禁启用时才允许分发 Provider')
// 公共 Provider 不继承 Agent 权限；答题可独立使用相同响应解析。
let enabledProvider = new Provider({ provider: 'openai_compatible', model: 'model-a' })
ok(enabledProvider.chat([], { enabled: true, mockResponse: 'mock' }) === 'mock', '启用 Provider 应保留旧字符串 mock 测试能力')
let structuredMock = enabledProvider.chat([], {
  enabled: true,
  mockResponse: {
    id: 'response-1',
    model: 'model-b',
    choices: [{ message: { content: '{"finish":{"success":true}}' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 8, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 2 } }
  }
})
ok(structuredMock.content === '{"finish":{"success":true}}', 'Provider 应保留响应内容')
ok(structuredMock.usage.promptTokens === 8 && structuredMock.usage.completionTokens === 3, 'Provider 应规范化 token usage')
ok(structuredMock.usage.totalTokens === 11 && structuredMock.usage.totalTokensDerived === true, '缺少 total 时仅可由 prompt 与 completion 推导')
ok(structuredMock.usage.cachedPromptTokens === 2 && structuredMock.responseId === 'response-1' && structuredMock.finishReason === 'stop', 'Provider 应保留响应元数据')
let explicitTotal = enabledProvider.chat([], {
  enabled: true,
  mockResponse: { choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 2, total_tokens: 9 } }
})
ok(explicitTotal.usage.completionTokens === null && explicitTotal.usage.totalTokens === 9 && explicitTotal.usage.totalTokensDerived === false, '供应商缺失字段应保持为空且不得伪造')
console.log('AgentChatClient 测试通过')
