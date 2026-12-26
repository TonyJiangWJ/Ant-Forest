// 原 ReAct 独立入口已退役；回调协议由统一 Runtime 覆盖。
let HybridRuntime = require('../../lib/agent/runtime/Runtime.js')

function profile (taskId, maxRounds) {
  return {
    taskId: taskId, name: 'callbacks', goal: 'synthetic', mode: 'hybrid', enabled: true,
    maxRounds: maxRounds, tools: ['state.observe', 'mock.done'],
    runtime: { mode: 'hybrid' }, guardrails: {},
    stages: [{ id: 'main', allowedTools: ['state.observe', 'mock.done'], expectedPageTypes: ['all_done'] }],
    completion: { successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] }, perception: { fallbackPolicy: 'never' }
  }
}

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function createRuntime (chatResponses, invokeHandler) {
  let chatIndex = 0
  return new HybridRuntime({
    settings: { enabled: true, brain: { enabled: true } },
    observationBuilder: {
      observe: function () {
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
    chatClient: {
      chat: function () {
        return chatResponses[chatIndex++]
      }
    },
    toolRegistry: {
      list: function () {
        return [
          { name: 'state.observe', description: 'observe', schema: { type: 'object' } },
          { name: 'mock.done', description: 'done', schema: { type: 'object' } }
        ]
      },
      invoke: invokeHandler || function (name, args) {
        return { success: true, data: { name: name, args: args }, error: '', cost: 0 }
      }
    },
    promptBuilder: {
      build: function () {
        return [{ role: 'user', content: 'test' }]
      }
    },
    maxRounds: 2
  })
}

let events = []
let runtime = createRuntime([
  '{"thought":"准备执行工具","action":{"tool":"mock.done","arguments":{"ok":true}},"expectation":"工具完成"}',
  '{"thought":"任务完成","finish":{"success":true,"message":"done"}}'
])
let result = runtime.run({
  goal: '测试回调',
  profile: profile('callback_test', 2),
  chatOptions: { enabled: true },
  controller: {
    onRoundStart: function (round) { events.push('round:' + round) },
    onObservation: function (round, observation) { events.push('observation:' + round + ':' + observation.success) },
    onLlmResponse: function (round, response) { events.push('llm:' + round + ':' + response.indexOf('thought')) },
    onParsedResponse: function (round, parsed) { events.push('parsed:' + round + ':' + parsed.type) },
    onToolInvoke: function (round, action) { events.push('toolInvoke:' + round + ':' + action.tool) },
    onToolResult: function (round, action, toolResult) { events.push('toolResult:' + round + ':' + action.tool + ':' + toolResult.success) },
    onRoundEnd: function (round, roundResult) { events.push('roundEnd:' + round + ':' + roundResult.success) }
  }
})
console.log('callback result: ' + JSON.stringify(result))
console.log('callback events: ' + JSON.stringify(events))
assertTrue(result.success === true, '回调测试运行结果应成功')
assertTrue(events.join('|') === [
  'round:1',
  'observation:1:true',
  'llm:1:2',
  'parsed:1:action',
  'toolInvoke:1:mock.done',
  'toolResult:1:mock.done:true',
  'roundEnd:1:true',
  'round:2',
  'observation:2:true',
  'llm:2:2',
  'parsed:2:finish',
  'roundEnd:2:true'
].join('|'), 'Runtime 回调顺序不符合预期')

let invalidEvents = []
let invalidRuntime = createRuntime(['not json'])
let invalidResult = invalidRuntime.run({
  goal: '测试解析失败',
  profile: profile('invalid_test', 1),
  chatOptions: { enabled: true },
  controller: {
    onParsedResponse: function (round, parsed) { invalidEvents.push('parsed:' + parsed.type) },
    onParseError: function (round, parsed) { invalidEvents.push('parseError:' + parsed.type + ':' + !!parsed.error) }
  }
})
console.log('invalid result: ' + JSON.stringify(invalidResult))
console.log('invalid events: ' + JSON.stringify(invalidEvents))
assertTrue(invalidResult.success === false, '解析失败后应返回失败')
assertTrue(invalidEvents.indexOf('parsed:invalid') > -1, '解析失败也应触发 parsed 回调')
assertTrue(invalidEvents.indexOf('parseError:invalid:true') > -1, '解析失败应触发 parseError 回调')

let safeRuntime = createRuntime(['{"thought":"完成","finish":{"success":true,"message":"done"}}'])
let safeResult = safeRuntime.run({
  goal: '测试回调异常隔离',
  profile: profile('safe_test', 1),
  chatOptions: { enabled: true },
  controller: {
    onObservation: function () { throw new Error('callback boom') },
    onLlmResponse: function () { throw new Error('callback boom') },
    onParsedResponse: function () { throw new Error('callback boom') }
  }
})
console.log('safe callback result: ' + JSON.stringify(safeResult))
assertTrue(safeResult.success === true, '回调异常不应中断 Runtime 主流程')

console.log('ReAct Runtime 回调测试通过')
