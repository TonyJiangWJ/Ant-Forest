let HybridAgentRuntime = require('../../lib/agent/runtime/Runtime.js')
let Settings = require('../../lib/agent/Settings.js')
let Profiles = require('../../lib/agent/profiles/AgentProfiles.js')
let settings = Settings.resolve({ enabled: true, brain: { baseUrl: 'https://example.invalid/v1', apiKey: 'offline-test-key', model: 'offline-test' } })

function runTask (runtime, task) {
  let profile = Object.assign({
    runtime: { mode: 'hybrid' },
    perception: {},
    guardrails: {},
    completion: { successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] }
  }, task.profile)
  profile.completion = Object.assign({ successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] }, profile.completion)
  profile.stages = (profile.stages || [{ id: 'find_task', allowedTools: profile.tools }]).map(function (stage) {
    return Object.assign({ expectedPageTypes: ['task_list', 'content_page', 'all_done', 'unknown'] }, stage)
  })
  let validated = Profiles.validate(profile)
  assertTrue(validated.success, '运行用例必须使用合法 Profile：' + validated.errors.join(' | '))
  runtime.settings = settings
  return runtime.run(Object.assign({}, task, { profile: validated.normalized }))
}

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function createToolRegistry (calls, visionText) {
  return {
    list: function () {
      return [
        { name: 'state.observe', description: 'observe', schema: { type: 'object' } },
        { name: 'action.tap', description: 'tap', schema: { type: 'object' } },
        { name: 'vision.recognize', description: 'vision', schema: { type: 'object' } }
      ]
    },
    invoke: function (name, args) {
      calls.push({ name: name, args: args })
      if (name === 'state.observe') return { success: true, data: { name: 'observe' }, error: '', cost: 0 }
      if (name === 'vision.recognize') return { success: true, data: { text: visionText || '{"pageType":"task_list","confidence":0.8,"visibleElements":[{"text":"去完成","center":[10,20]}]}' }, error: '', cost: 0 }
      if (name === 'action.tap') return { success: true, data: { clicked: true }, error: '', cost: 0 }
      return { success: false, data: {}, error: 'unknown', cost: 0 }
    }
  }
}

let actionCalls = []
let actionRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry(actionCalls),
  chatClient: { chat: function () { return '{"thought":"点击","action":{"tool":"action.tap","arguments":{"x":10,"y":20}},"expectation":"完成"}' } },
  maxRounds: 1
})
let actionResult = runTask(actionRuntime, { profile: { taskId: 'hybrid', tools: ['state.observe', 'vision.recognize', 'action.tap'], runtime: { mode: 'hybrid' }, stages: [{ id: 'find_task', allowedTools: ['action.tap', 'vision.recognize', 'state.observe'] }], perception: { prompt: '看页面' } }, goal: '测试', chatOptions: { enabled: true } })
assertTrue(actionCalls.some(function (call) { return call.name === 'action.tap' }), '应执行 LLM 决策的工具')
assertTrue(actionResult.success === false, '单轮 action 后未 finish 应因轮数结束失败')
assertTrue(actionResult.memory.outcomes.length === 1 && actionResult.memory.outcomes[0].outcome.status === 'unverified_success', '会话结束前未观察的 pending effect 应收尾为未验证成功')

let finishRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([], '{"pageType":"all_done","confidence":0.9,"visibleElements":[]}'),
  chatClient: { chat: function () { return '{"thought":"完成","finish":{"success":true,"message":"done"}}' } },
  maxRounds: 2
})
let finishResult = runTask(finishRuntime, { profile: { taskId: 'hybrid', tools: ['state.observe', 'vision.recognize'], runtime: { mode: 'hybrid' }, perception: { prompt: '看页面' } }, goal: '测试', chatOptions: { enabled: true } })
assertTrue(finishResult.success === true, 'finish 决策应结束任务')

let guardRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([]),
  chatClient: { chat: function () { return '{"thought":"越界","action":{"tool":"action.tap","arguments":{"x":9999,"y":20}}}' } },
  maxRounds: 1
})
let guardResult = runTask(guardRuntime, { profile: { taskId: 'hybrid', tools: ['state.observe', 'action.tap'], runtime: { mode: 'hybrid' }, stages: [{ id: 'find_task', allowedTools: ['action.tap'] }] }, goal: '测试', chatOptions: { enabled: true } })
assertTrue(guardResult.success === false, 'Guard 拒绝后应失败或恢复后超限')
assertTrue(guardResult.memory.failures.length > 0, 'Guard 拒绝应写入失败记忆')

let cancelledRuntime = new HybridAgentRuntime({ toolRegistry: createToolRegistry([]), chatClient: { chat: function () { return '{}' } }, traceStore: null })
let cancelledResult = runTask(cancelledRuntime, { profile: { taskId: 'hybrid', tools: ['state.observe'] }, controller: { isCancelled: function () { return true } } })
assertTrue(cancelledResult.cancelled === true, '取消应中断执行')

let effectCalls = []
let effectRound = 0
let effectRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([]),
  observationBuilder: {
    observe: function () {
      effectRound += 1
      return { perception: { pageType: effectRound === 1 ? 'task_list' : 'content_page', packageName: 'alipay', visibleElements: [] } }
    }
  },
  chatClient: {
    chat: function () {
      return effectRound === 1
        ? '{"action":{"tool":"action.tap","arguments":{"x":10,"y":20,"intent":"task_entry"}}}'
        : '{"finish":{"success":true,"message":"done"}}'
    }
  },
  effectEvaluator: {
    getContract: function () { return { anyOf: [{ type: 'pageTypeChanged' }] } },
    evaluate: function (pending, context) {
      effectCalls.push({ pending: pending, context: context, observedRound: effectRound })
      return { status: context.observation ? 'verified_success' : 'unverified_success', verified: !!context.observation }
    }
  },
  traceStore: null,
  maxRounds: 2
})
let effectResult = runTask(effectRuntime, {
  profile: {
    taskId: 'hybrid_effect',
    tools: ['action.tap'],
    runtime: { mode: 'hybrid' },
    stages: [{ id: 'find_task', allowedTools: ['action.tap'], expectedPageTypes: ['task_list', 'content_page'] }],
    completion: { successWhen: ['pageType == all_done'], failWhen: ['round > maxRounds'] }
  },
  chatOptions: { enabled: true }
})
assertTrue(effectCalls.length === 1 && effectCalls[0].observedRound === 2, '工具成功后应等下一轮正常观察再验证效果')
assertTrue(effectCalls[0].context.observation.perception.pageType === 'content_page', '效果验证应使用下一轮观察')
assertTrue(effectResult.memory.outcomes.length === 1 && effectResult.memory.outcomes[0].outcome.status === 'verified_success', '效果结果应写入 Memory.outcomes')

let pendingFinalizeCalls = 0
let pendingFinalizeRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([]),
  observationBuilder: { observe: function () { return { perception: { pageType: 'task_list', visibleElements: [] } } } },
  chatClient: { chat: function () { return '{"action":{"tool":"action.tap","arguments":{"x":10,"y":20}}}' } },
  effectEvaluator: {
    getContract: function () { return { anyOf: [{ type: 'pageTypeChanged' }] } },
    evaluate: function (pending, context) {
      pendingFinalizeCalls += 1
      assertTrue(typeof context.observation === 'undefined', '最大轮次出口不得伪造下一轮观察')
      return { status: 'unverified_success', verified: false }
    }
  },
  traceStore: null,
  maxRounds: 1
})
let pendingFinalizeResult = runTask(pendingFinalizeRuntime, { profile: { taskId: 'pending_finalize', tools: ['action.tap'], stages: [{ id: 'find_task', allowedTools: ['action.tap'], expectedPageTypes: ['task_list'] }] }, chatOptions: { enabled: true } })
assertTrue(pendingFinalizeCalls === 1, '达到最大轮次时应收尾 pending effect')
assertTrue(pendingFinalizeResult.memory.outcomes[0].outcome.status === 'unverified_success', '无下一轮观察的收尾不得记为已验证成功')

let cancellationChecks = 0
let cancellationFinalizeCalls = 0
let cancellationRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([]),
  observationBuilder: { observe: function () { return { perception: { pageType: 'task_list', visibleElements: [] } } } },
  chatClient: { chat: function () { return '{"action":{"tool":"action.tap","arguments":{"x":10,"y":20}}}' } },
  effectEvaluator: {
    getContract: function () { return { anyOf: [{ type: 'pageTypeChanged' }] } },
    evaluate: function (pending, context) { cancellationFinalizeCalls += 1; return { status: context.observation ? 'verified_success' : 'unverified_success', verified: false } }
  },
  traceStore: null,
  maxRounds: 2
})
let cancellationResult = runTask(cancellationRuntime, {
  profile: { taskId: 'pending_cancel', tools: ['action.tap'], stages: [{ id: 'find_task', allowedTools: ['action.tap'], expectedPageTypes: ['task_list'] }] },
  controller: { isCancelled: function () { cancellationChecks += 1; return cancellationChecks >= 5 } },
  chatOptions: { enabled: true }
})
assertTrue(cancellationResult.cancelled === true && cancellationFinalizeCalls === 1, '动作后取消时应统一收尾 pending effect')
assertTrue(cancellationResult.memory.outcomes[0].outcome.status === 'unverified_success', '取消出口不得伪造下一轮观察')

let exceptionRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([]),
  observationBuilder: { observe: function () { throw new Error('observe failed') } },
  traceStore: null,
  maxRounds: 1
})
let exceptionResult = runTask(exceptionRuntime, { profile: { taskId: 'exception', tools: ['state.observe'] } })
assertTrue(exceptionResult.success === false && exceptionResult.errorCode === 'RUNTIME_EXCEPTION', 'Runtime 异常应统一返回失败结果')
assertTrue(exceptionResult.memory.failures.length === 1, 'Runtime 异常应写入失败记忆')

let lifecycleProfile = { taskId: 'lifecycle', tools: ['state.observe', 'action.tap'] }
let resetCount = 0
let controllerRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([]),
  recoveryPolicy: { reset: function () { resetCount += 1 } },
  observationBuilder: { observe: function () { return { perception: { pageType: 'all_done', confidence: 1 } } } },
  chatClient: { chat: function () { throw new Error('all_done 不应调用模型') } },
  traceStore: null,
  maxRounds: 1
})
let pauseWaits = 0
let pauseResult = runTask(controllerRuntime, {
  profile: lifecycleProfile,
  controller: { waitIfPaused: function () { pauseWaits += 1 }, isCancelled: function () { return false } }
})
assertTrue(pauseResult.success && pauseWaits === 1, '暂停等待恢复后应继续执行并完成')
let pauseCancelled = false
let cancelAfterPause = runTask(controllerRuntime, {
  profile: lifecycleProfile,
  controller: { waitIfPaused: function () { pauseCancelled = true }, isCancelled: function () { return pauseCancelled } }
})
assertTrue(cancelAfterPause.cancelled && controllerRuntime.running === false, '暂停期间取消应结束并清理运行标记')
let interrupted = runTask(controllerRuntime, {
  profile: lifecycleProfile,
  controller: { waitIfPaused: function () { throw new Error('controller interrupted') } }
})
assertTrue(interrupted.success === false && controllerRuntime.running === false, '控制器异常必须清除运行标记')
assertTrue(runTask(controllerRuntime, { profile: lifecycleProfile }).success, '控制器异常后同实例应允许下一次运行')
assertTrue(resetCount === 4, '每次有效运行必须重置恢复策略状态')

let reentrantResult
let reentrantRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([]),
  observationBuilder: { observe: function () {
    reentrantResult = reentrantRuntime.run({ profile: lifecycleProfile })
    return { perception: { pageType: 'all_done', confidence: 1 } }
  } },
  traceStore: null,
  maxRounds: 1
})
let outerResult = runTask(reentrantRuntime, { profile: lifecycleProfile })
assertTrue(outerResult.success && reentrantResult.errorCode === 'RUNTIME_ALREADY_RUNNING', '同实例重入必须 fail-closed，不干扰外层运行')
assertTrue(reentrantRuntime.running === false, '外层完成后必须清除运行标记')

let protocolRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([]),
  observationBuilder: { observe: function () { return { perception: { pageType: 'task_list', confidence: 1 } } } },
  chatClient: { chat: function () { return '{}' } },
  outputParser: { parse: function () { throw new Error('protocol interrupted') } },
  traceStore: null,
  maxRounds: 1
})
let protocolFailure = runTask(protocolRuntime, { profile: lifecycleProfile })
assertTrue(protocolFailure.success === false && protocolRuntime.running === false, '协议解析中断必须清除运行标记')
protocolRuntime.observationBuilder = { observe: function () { return { perception: { pageType: 'all_done', confidence: 1 } } } }
assertTrue(runTask(protocolRuntime, { profile: lifecycleProfile }).success, '协议中断后下一运行不得被旧标记阻塞')

console.log('HybridAgentRuntime 测试通过')
