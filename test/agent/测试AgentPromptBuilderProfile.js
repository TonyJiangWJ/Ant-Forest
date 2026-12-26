let Brain = require('../../lib/agent/model/BrainClient.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let builder = { build: Brain.buildPrompt }
let messages = builder.build({
  goal: '完成当前页面所有看一看任务',
  profile: {
    taskId: 'browse_task_list',
    name: '看一看任务列表',
    goal: '完成当前任务列表中的所有看一看任务',
    prompts: {
      system: '必须严格遵守任务 Profile 中的流程规则。',
      role: '你正在执行任务列表型移动端任务。',
      workflow: ['进入任务页后等待', '返回任务列表后确认列表加载完整'],
      success: '没有未完成的看一看任务时完成。',
      retry: '返回后未加载完整时等待并重新观察。',
      forbidden: '不要在内容页未等待足够时间时提前返回。'
    },
    runtimeHints: {
      defaultStaySeconds: 15
    }
  },
  tools: [{ name: 'action.sleep', description: '等待', schema: { type: 'object' } }],
  observation: { page: '任务列表' },
  memory: { summary: function () { return { rounds: 1 } } }
})

let systemMessage = messages.filter(message => message.role === 'system')[0].content
let userMessage = messages.filter(message => message.role === 'user')[0].content

assertTrue(systemMessage.indexOf('Hybrid Agent 的 LLM 决策大脑') > -1, '应保留当前基础系统提示词')
assertTrue(systemMessage.indexOf('Action Guard') > -1, '模型不能绕过动作安全校验')
assertTrue(systemMessage.indexOf('必须严格遵守任务 Profile 中的流程规则') > -1, '应注入 profile.prompts.system')
assertTrue(userMessage.indexOf('任务 Profile：browse_task_list / 看一看任务列表') > -1, '应注入 Profile 标识')
let defaultMessages = builder.build({ profile: { goal: 'Profile默认目标' } })
assertTrue(defaultMessages[1].content.indexOf('本次目标：Profile默认目标') > -1, '未传本次目标时使用Profile目标')
assertTrue(userMessage.indexOf('本次目标：完成当前页面所有看一看任务') > -1, '应注入本次目标')
assertTrue(userMessage.indexOf('进入任务页后等待') > -1, '应注入 workflow')
assertTrue(userMessage.indexOf('没有未完成的看一看任务时完成') > -1, '应注入 success')
assertTrue(userMessage.indexOf('返回后未加载完整时等待并重新观察') > -1, '应注入 retry')
assertTrue(userMessage.indexOf('不要在内容页未等待足够时间时提前返回') > -1, '应注入 forbidden')
assertTrue(userMessage.indexOf('defaultStaySeconds') > -1, '应注入 runtimeHints')
assertTrue(userMessage.indexOf('"finish":{"success":true') > -1, '应保留 JSON 输出协议')

let legacyMessages = builder.build({ goal: '旧任务', tools: [], observation: {}, memory: null })
let legacyUserMessage = legacyMessages.filter(message => message.role === 'user')[0].content
assertTrue(legacyUserMessage.indexOf('本次目标：旧任务') > -1, '无Profile时仍注入本次目标；旧提示文案不再兼容')

console.log('AgentPromptBuilder Profile 注入测试通过')
