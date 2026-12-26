// 原 ReAct 独立入口已退役；循环与工具授权由统一 Runtime 覆盖。
let HybridRuntime = require('../../lib/agent/runtime/Runtime.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let calls = []
let promptToolsCount = 0
let mockTools = {
  list: function () {
    return [
      { name: 'state.observe', description: 'observe', schema: { type: 'object' } },
      { name: 'mock.done', description: 'done', schema: { type: 'object' } },
      { name: 'forbidden.tool', description: 'not authorized', schema: { type: 'object' } }
    ]
  },
  invoke: function (name, args) {
    calls.push({ name: name, args: args })
    return { success: true, data: { name: name, args: args }, error: '', cost: 0 }
  }
}

let mockClient = {
  index: 0,
  chat: function () {
    this.index += 1
    if (this.index === 1) {
      return '{"thought":"先执行工具","action":{"tool":"mock.done","arguments":{"ok":true}},"expectation":"完成"}'
    }
    return '{"thought":"已经完成","finish":{"success":true,"message":"done"}}'
  }
}

let promptBuilder = {
  build: function (params) {
    promptToolsCount = params.tools.length
    return [{ role: 'user', content: params.goal }]
  }
}

let runtime = new HybridRuntime({
  settings: { enabled: true, brain: { enabled: true } },
  observationBuilder: {
    observe: function () {
      mockTools.invoke('state.observe', {})
      return {
        success: true,
        perception: { source: 'local', pageType: 'all_done', certainty: 'certain', riskLevel: 'safe', visibleElements: [] }
      }
    }
  },
  completionEvaluator: {
    evaluate: function () {
      return { matched: false }
    }
  },
  chatClient: mockClient,
  toolRegistry: mockTools,
  promptBuilder: promptBuilder,
  maxRounds: 3
})
let result = runtime.run({
  goal: '测试任务',
  profile: {
    taskId: 'test', name: 'loop', goal: 'synthetic', mode: 'hybrid', enabled: true,
    maxRounds: 3, tools: ['state.observe', 'mock.done'],
    runtime: { mode: 'hybrid' }, guardrails: {},
    stages: [{ id: 'main', allowedTools: ['state.observe', 'mock.done'], expectedPageTypes: ['all_done'] }],
    completion: { successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] }, perception: { fallbackPolicy: 'never' }
  },
  chatOptions: { enabled: true }
})
console.log('runtime result: ' + JSON.stringify(result))
assertTrue(result.success === true, '运行结果应成功')
assertTrue(calls.some(call => call.name === 'state.observe'), '应调用 state.observe')
assertTrue(calls.some(call => call.name === 'mock.done'), '应调用模型指定工具')
assertTrue(promptToolsCount === 2, 'Prompt 中只应暴露 profile 允许的工具')

console.log('ReAct 循环测试通过')
