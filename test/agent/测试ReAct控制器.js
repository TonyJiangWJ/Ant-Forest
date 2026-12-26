// 原 ReAct 独立入口已退役；取消与暂停语义由统一 Runtime 覆盖。
let HybridRuntime = require('../../lib/agent/runtime/Runtime.js')

function profile (taskId, maxRounds) {
  return {
    taskId: taskId, name: 'controller', goal: 'synthetic', mode: 'hybrid', enabled: true,
    maxRounds: maxRounds, tools: ['state.observe', 'mock.done'],
    runtime: { mode: 'hybrid' }, guardrails: {},
    stages: [{ id: 'main', allowedTools: ['state.observe', 'mock.done'], expectedPageTypes: ['all_done'] }],
    completion: { successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] }, perception: { fallbackPolicy: 'never' }
  }
}

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function createRuntime (chatResponse, invokeHandler) {
  return new HybridRuntime({
    settings: { enabled: true, brain: { enabled: true } },
    observationBuilder: {
      observe: function () {
        if (invokeHandler) invokeHandler('state.observe', {})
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
        return chatResponse || '{"thought":"完成","finish":{"success":true,"message":"done"}}'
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

let cancelledBeforeObserveCalls = 0
let cancelledRuntime = createRuntime(null, function () {
  cancelledBeforeObserveCalls += 1
  return { success: true, data: {}, error: '', cost: 0 }
})
let cancelledResult = cancelledRuntime.run({
  goal: '测试取消',
  profile: profile('cancel_test', 2),
  controller: {
    isCancelled: function () {
      return true
    }
  }
})
console.log('cancelled result: ' + JSON.stringify(cancelledResult))
assertTrue(cancelledResult.success === false, '取消后运行结果应失败')
assertTrue(cancelledResult.cancelled === true, '取消结果必须标记 cancelled')
assertTrue(cancelledBeforeObserveCalls === 0, '取消后不应继续调用 observe')

let waitCalls = 0
let pauseRuntime = createRuntime()
let pauseResult = pauseRuntime.run({
  goal: '测试暂停检查',
  profile: profile('pause_test', 1),
  chatOptions: { enabled: true },
  controller: {
    isCancelled: function () {
      return false
    },
    waitIfPaused: function () {
      waitCalls += 1
    }
  }
})
console.log('pause result: ' + JSON.stringify(pauseResult))
assertTrue(pauseResult.success === true, '未取消时应正常完成')
assertTrue(waitCalls > 0, 'Runtime 必须调用 waitIfPaused 检查暂停状态')

console.log('ReAct 控制器测试通过')
