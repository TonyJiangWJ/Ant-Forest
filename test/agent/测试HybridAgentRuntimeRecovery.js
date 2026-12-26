let HybridAgentRuntime = require('../../lib/agent/runtime/Runtime.js')
let Settings = require('../../lib/agent/Settings.js')
let Profiles = require('../../lib/agent/profiles/AgentProfiles.js')
let settings = Settings.resolve({ enabled: true, brain: { baseUrl: 'https://example.invalid/v1', apiKey: 'offline-test-key', model: 'offline-test' } })

function runTask (runtime, task) {
  let profile = Object.assign({
    runtime: { mode: 'hybrid' },
    perception: {},
    observe: { includeAccessibility: true, includeOcr: true },
    completion: { successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] }
  }, task.profile)
  profile.completion = Object.assign({ successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] }, profile.completion)
  let validated = Profiles.validate(profile)
  assertTrue(validated.success, '恢复用例必须使用合法 Profile：' + validated.errors.join(' | '))
  runtime.settings = settings
  return runtime.run(Object.assign({}, task, { profile: validated.normalized }))
}

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function createToolRegistry (calls, visionData, observeData) {
  return {
    list: function () {
      return [
        { name: 'state.observe', description: 'observe', schema: { type: 'object' } },
        { name: 'vision.recognize', description: 'vision', schema: { type: 'object' } },
        { name: 'action.tap', description: 'tap', schema: { type: 'object' } },
        { name: 'action.back', description: 'back', schema: { type: 'object' } },
        { name: 'action.back_until', description: 'back until', schema: { type: 'object' } },
        { name: 'action.open_alipay_ant_forest_reward', description: 'open reward', schema: { type: 'object' } },
        { name: 'action.swipe', description: 'swipe', schema: { type: 'object' } }
      ]
    },
    invoke: function (name, args) {
      calls.push({ name: name, args: args })
      if (name === 'state.observe') return { success: true, data: observeData || {}, error: '', cost: 0 }
      if (name === 'vision.recognize') return { success: true, data: visionData || { parsed: { pageType: 'task_list', confidence: 0.8, visibleElements: [] } }, error: '', cost: 0 }
      return { success: true, data: { tool: name }, error: '', cost: 0 }
    }
  }
}

let baseProfile = {
  taskId: 'hybrid_recovery',
  tools: ['state.observe', 'vision.recognize', 'action.tap', 'action.back', 'action.back_until', 'action.swipe'],
  maxRounds: 2,
  perception: { minConfidence: 0.55, prompt: '识别页面' },
  guardrails: { maxRecoveryAttempts: 8, maxConsecutiveNoTask: 3 },
  stages: [{ id: 'find_task', allowedTools: ['state.observe', 'vision.recognize', 'action.tap', 'action.back', 'action.back_until', 'action.swipe'], expectedPageTypes: ['task_list', 'popup', 'third_party', 'all_done'] }]
}

let lowConfidenceCalls = []
let lowConfidenceRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry(lowConfidenceCalls, { parsed: { pageType: 'task_list', confidence: 0.2, visibleElements: [] } }),
  chatClient: { chat: function () { throw new Error('低置信度预检不应进入 LLM') } },
  maxRounds: 1
})
let lowConfidenceResult = runTask(lowConfidenceRuntime, { profile: baseProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(lowConfidenceCalls.filter(function (call) { return call.name === 'vision.recognize' }).length >= 2, 'VLM 低置信度应执行恢复视觉识别动作')
assertTrue(lowConfidenceResult.state.recoveryAttempts >= 1, 'VLM 低置信度恢复应累计恢复次数')

let localNoConfidenceCalls = []
let localNoConfidenceChatCalled = false
let localFirstProfile = {
  taskId: 'local_no_confidence',
  tools: ['state.observe', 'vision.recognize', 'action.tap', 'action.back'],
  maxRounds: 1,
  perception: {
    mode: 'local_first',
    fallback: 'none',
    minConfidence: 0.55,
    localRules: { rewardKeywords: ['领取奖励'], taskEntryKeywords: ['去完成'], doneKeywords: ['全部完成'], contentKeywords: ['继续浏览'], popupRiskKeywords: ['授权'], safeCloseKeywords: ['关闭'] }
  },
  guardrails: { maxRecoveryAttempts: 8, maxConsecutiveNoTask: 3 },
  stages: [{ id: 'find_task', allowedTools: ['state.observe', 'action.tap', 'action.back'], expectedPageTypes: ['task_list'] }]
}
let localNoConfidenceRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry(localNoConfidenceCalls, null, { packageName: 'com.eg.android.AlipayGphone', accessibility: { snapshot: { widgets: [{ text: '去完成', bounds: { left: 1, top: 2, right: 101, bottom: 102 }, clickable: true }] } }, ocr: { results: [] } }),
  chatClient: { chat: function () { localNoConfidenceChatCalled = true; return '{"thought":"本地无 confidence 仍应继续","finish":{"success":false,"message":"continue"}}' } },
  maxRounds: 1
})
runTask(localNoConfidenceRuntime, { profile: localFirstProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(localNoConfidenceChatCalled === true, '本地 perception 无 confidence 不应触发低置信恢复或阻断 LLM')
assertTrue(localNoConfidenceCalls.filter(function (call) { return call.name === 'vision.recognize' }).length === 0, '本地 actionable 且 fallback=none 不应调用 VLM')

let localRiskCalls = []
let localRiskRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry(localRiskCalls, null, { packageName: 'com.eg.android.AlipayGphone', accessibility: { snapshot: { widgets: [{ text: '允许授权登录', bounds: { left: 1, top: 2, right: 101, bottom: 102 } }] } }, ocr: { results: [] } }),
  chatClient: { chat: function () { throw new Error('本地风险预检不应进入 LLM') } },
  maxRounds: 1
})
runTask(localRiskRuntime, { profile: localFirstProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(localRiskCalls.some(function (call) { return call.name === 'action.back' }), '本地 risk/danger 应执行页面风险恢复')

let pageRiskCalls = []
let receivedRiskAttempts = -1
let pageRiskRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry(pageRiskCalls, { parsed: { pageType: 'third_party', confidence: 0.8, visibleElements: [] } }),
  chatClient: { chat: function () { throw new Error('第三方页预检不应进入 LLM') } },
  recoveryPolicy: {
    maxRecoveryAttempts: 3,
    configureFromProfile: function () {},
    onPageRisk: function (perception, state) { receivedRiskAttempts = state && state.recoveryAttempts; return { success: true, action: { tool: 'action.back_until', arguments: {} } } }
  },
  maxRounds: 1
})
runTask(pageRiskRuntime, { profile: baseProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(pageRiskCalls.some(function (call) { return call.name === 'action.back_until' }), '第三方页风险默认应执行 back_until 恢复动作')
assertTrue(receivedRiskAttempts >= 1, '页面风险恢复应接收累计 state，实际=' + receivedRiskAttempts)

let browseReopenCalls = []
let browseReopenProfile = Object.assign({}, baseProfile, {
  taskId: 'browse_task_list',
  tools: baseProfile.tools.concat(['action.open_alipay_ant_forest_reward']),
  stages: [{ id: 'find_task', allowedTools: ['state.observe', 'vision.recognize', 'action.tap', 'action.back', 'action.back_until', 'action.swipe', 'action.open_alipay_ant_forest_reward'], expectedPageTypes: ['task_list', 'popup', 'third_party', 'all_done'] }],
  recovery: { reopenTaskList: { tool: 'action.open_alipay_ant_forest_reward', rewardRegex: '领奖励|领取奖励', waitAfterOpen: 3000 } }
})
let browseReopenRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry(browseReopenCalls, { parsed: { pageType: 'third_party', confidence: 0.8, visibleElements: [] } }),
  chatClient: { chat: function () { throw new Error('browse_task_list 第三方页恢复不应进入 LLM') } },
  maxRounds: 1
})
runTask(browseReopenRuntime, { profile: browseReopenProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(browseReopenCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' && call.args.rewardRegex === '领奖励|领取奖励' }), 'browse_task_list 第三方页恢复应调用打开蚂蚁森林并 OCR 领奖励工具')

let allDoneCalls = []
let allDoneRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry(allDoneCalls, { parsed: { pageType: 'all_done', confidence: 0.9, visibleElements: [] } }),
  chatClient: { chat: function () { throw new Error('all_done 预检应直接完成') } },
  maxRounds: 3
})
let allDoneResult = runTask(allDoneRuntime, { profile: baseProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(allDoneResult.success === true, 'all_done 预检应直接成功结束')

let invalidStageRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([], { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ text: '去完成', center: [10, 20] }] } }),
  chatClient: { chat: function () { return '{"thought":"点击","action":{"tool":"action.tap","arguments":{"x":10,"y":20}},"stageUpdate":{"nextStage":"missing_stage","reason":"测试"}}' } },
  maxRounds: 1
})
let invalidStageResult = runTask(invalidStageRuntime, { profile: baseProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(invalidStageResult.state.stageId === 'find_task', '非法阶段迁移不应改变当前阶段')
assertTrue(invalidStageResult.memory.failures.some(function (item) { return String(item.failure).indexOf('missing_stage') >= 0 }), '非法阶段迁移应写入失败记忆')

let confirmListCalls = []
let confirmListChatCalled = false
let confirmListProfile = {
  taskId: 'confirm_list_no_task',
  tools: ['state.observe', 'vision.recognize', 'action.tap', 'action.swipe'],
  maxRounds: 1,
  perception: { minConfidence: 0.55, prompt: '识别页面' },
  guardrails: { maxRecoveryAttempts: 8, maxConsecutiveNoTask: 3 },
  stages: [{ id: 'confirm_list', allowedTools: ['state.observe', 'vision.recognize', 'action.tap'], expectedPageTypes: ['task_list'] }]
}
let confirmListRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry(confirmListCalls, { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [] } }),
  chatClient: { chat: function () { confirmListChatCalled = true; return '{"thought":"观察为空但仍交给 LLM 判断","finish":{"success":false,"message":"需要继续确认"}}' } },
  maxRounds: 1
})
let confirmListResult = runTask(confirmListRuntime, { profile: confirmListProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(confirmListChatCalled === true, 'confirm_list 阶段无元素但不允许 swipe 时不应被恢复动作直接失败，应进入 LLM')
assertTrue(confirmListResult.message === '需要继续确认', 'confirm_list 阶段无元素应保留 LLM 决策结果')

let failedActionCalls = []
let failedActionRegistry = createToolRegistry(failedActionCalls, { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ text: '去完成', center: [10, 20] }] } })
failedActionRegistry.invoke = function (name, args) {
  failedActionCalls.push({ name: name, args: args })
  if (name === 'state.observe') return { success: true, data: {}, error: '', cost: 0 }
  if (name === 'vision.recognize') return { success: true, data: { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ text: '去完成', center: [10, 20] }] } }, error: '', cost: 0 }
  if (name === 'action.tap') return { success: false, data: {}, error: 'tap failed', cost: 0 }
  return { success: true, data: {}, error: '', cost: 0 }
}
let failedStageRuntime = new HybridAgentRuntime({
  toolRegistry: failedActionRegistry,
  chatClient: { chat: function () { return '{"thought":"点击","action":{"tool":"action.tap","arguments":{"x":10,"y":20}},"stageUpdate":{"nextStage":"enter_content","reason":"点击后进入"}}' } },
  maxRounds: 1
})
let failedStageProfile = {
  taskId: 'failed_stage',
  tools: ['state.observe', 'vision.recognize', 'action.tap'],
  maxRounds: 1,
  perception: { minConfidence: 0.55, prompt: '识别页面' },
  guardrails: { maxRecoveryAttempts: 8, maxConsecutiveNoTask: 3 },
  stages: [
    { id: 'find_task', allowedTools: ['state.observe', 'vision.recognize', 'action.tap'], expectedPageTypes: ['task_list'] },
    { id: 'enter_content', allowedTools: ['state.observe', 'vision.recognize'], expectedPageTypes: ['content_page'] }
  ]
}
let failedStageResult = runTask(failedStageRuntime, { profile: failedStageProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(failedStageResult.state.stageId === 'find_task', '工具失败时不应执行 stageUpdate 阶段迁移')

let mismatchChatCalled = false
let mismatchRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([], { parsed: { pageType: 'content_page', confidence: 0.9, visibleElements: [{ text: '内容', center: [10, 20] }] } }),
  chatClient: { chat: function () { mismatchChatCalled = true; return '{"thought":"页面不匹配，交给 LLM 恢复","finish":{"success":false,"message":"页面不匹配"}}' } },
  maxRounds: 1
})
let mismatchResult = runTask(mismatchRuntime, { profile: failedStageProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(mismatchChatCalled === true, '非风险页 expectedPageTypes 不匹配不应空恢复循环，应进入 LLM')
assertTrue(mismatchResult.message === '页面不匹配', '非风险页不匹配应保留 LLM 决策结果')

let prematureFinishRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([], { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ text: '去完成', center: [10, 20] }] } }),
  chatClient: { chat: function () { return '{"thought":"误判完成","finish":{"success":true,"message":"done"}}' } },
  maxRounds: 1
})
let prematureFinishResult = runTask(prematureFinishRuntime, { profile: baseProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(prematureFinishResult.success === false, '页面仍有可见任务时不应接受 LLM finish.success=true')
assertTrue(prematureFinishResult.memory.failures.some(function (item) { return String(item.failure).indexOf('finish') >= 0 || String(item.failure).indexOf('完成') >= 0 }), '拒绝提前 finish 应写入失败记忆')

let browsePrematureFinishCalls = []
let browsePrematureFinishRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry(browsePrematureFinishCalls, { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ text: '去完成', center: [10, 20] }] } }),
  chatClient: { chat: function () { return '{"thought":"误判完成","finish":{"success":true,"message":"done"}}' } },
  maxRounds: 2
})
let browsePrematureFinishResult = runTask(browsePrematureFinishRuntime, { profile: Object.assign({}, browseReopenProfile, { maxRounds: 2 }), goal: '测试', chatOptions: { enabled: true } })
assertTrue(browsePrematureFinishCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), 'browse_task_list 拒绝提前完成后应重开任务界面')
assertTrue(browsePrematureFinishResult.message === '超过最大执行轮数', '拒绝提前完成重开后应继续到最大轮次而不是立即失败')

let parseExceededCalls = []
let parseExceededRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry(parseExceededCalls, { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ text: '去完成', center: [10, 20] }] } }),
  chatClient: { chat: function () { return 'not json' } },
  maxRounds: 2
})
runTask(parseExceededRuntime, { profile: Object.assign({}, browseReopenProfile, { maxRounds: 2, guardrails: { maxRecoveryAttempts: 1, maxConsecutiveNoTask: 3 } }), goal: '测试', chatOptions: { enabled: true } })
assertTrue(parseExceededCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '解析失败超限后应重开任务界面')

let toolExceededCalls = []
let toolExceededRegistry = createToolRegistry(toolExceededCalls, { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ text: '去完成', center: [10, 20] }] } })
toolExceededRegistry.invoke = function (name, args) {
  toolExceededCalls.push({ name: name, args: args })
  if (name === 'state.observe') return { success: true, data: {}, error: '', cost: 0 }
  if (name === 'vision.recognize') return { success: true, data: { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ text: '去完成', center: [10, 20] }] } }, error: '', cost: 0 }
  if (name === 'action.tap') return { success: false, data: {}, error: 'tap failed', cost: 0 }
  return { success: true, data: {}, error: '', cost: 0 }
}
let toolExceededRuntime = new HybridAgentRuntime({
  toolRegistry: toolExceededRegistry,
  chatClient: { chat: function () { return '{"thought":"点击","action":{"tool":"action.tap","arguments":{"x":10,"y":20}}}' } },
  maxRounds: 2
})
runTask(toolExceededRuntime, { profile: Object.assign({}, browseReopenProfile, { maxRounds: 2, guardrails: { maxRecoveryAttempts: 1, maxConsecutiveNoTask: 3 } }), goal: '测试', chatOptions: { enabled: true } })
assertTrue(toolExceededCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '工具失败超限后应重开任务界面')

let reopenActionFailureCalls = []
let reopenActionFailureRegistry = createToolRegistry(reopenActionFailureCalls, { parsed: { pageType: 'third_party', confidence: 0.8, visibleElements: [] } })
reopenActionFailureRegistry.invoke = function (name, args) {
  reopenActionFailureCalls.push({ name: name, args: args })
  if (name === 'state.observe') return { success: true, data: {}, error: '', cost: 0 }
  if (name === 'vision.recognize') return { success: true, data: { parsed: { pageType: 'third_party', confidence: 0.8, visibleElements: [] } }, error: '', cost: 0 }
  if (name === 'action.open_alipay_ant_forest_reward') return { success: false, data: {}, error: 'open failed', cost: 0 }
  return { success: true, data: {}, error: '', cost: 0 }
}
let reopenActionFailureRuntime = new HybridAgentRuntime({
  toolRegistry: reopenActionFailureRegistry,
  chatClient: { chat: function () { throw new Error('重开动作失败后下一轮仍应预检处理，不应进入 LLM') } },
  maxRounds: 2
})
let reopenActionFailureResult = runTask(reopenActionFailureRuntime, { profile: Object.assign({}, browseReopenProfile, { maxRounds: 2 }), goal: '测试', chatOptions: { enabled: true } })
assertTrue(reopenActionFailureCalls.filter(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }).length >= 1, '重开动作自身失败时应记录尝试')
assertTrue(reopenActionFailureResult.message === '超过最大执行轮数', '重开动作自身失败不应立即最终失败，应由最大轮次兜底')

let safetyRuntime = new HybridAgentRuntime({
  toolRegistry: createToolRegistry([], { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ text: '去完成', center: [10, 20] }] } }),
  chatClient: { chat: function () { return '{"action":{"tool":"action.open_alipay_ant_forest_reward","arguments":{}}}' } },
  maxRounds: 1
})
let safetyResult = runTask(safetyRuntime, { profile: baseProfile, goal: '测试', chatOptions: { enabled: true } })
assertTrue(safetyResult.state.terminateBranch === true, '未授权工具属于安全错误，首次出现应立即终止当前策略分支')

let repeatedFailureCalls = []
let repeatedFailureInvocations = 0
let repeatedFailureRegistry = createToolRegistry(repeatedFailureCalls, { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ role: 'task_entry', text: '去完成' }] } })
repeatedFailureRegistry.invoke = function (name, args) {
  repeatedFailureCalls.push({ name: name, args: args })
  if (name === 'state.observe') return { success: true, data: {}, error: '', cost: 0 }
  if (name === 'vision.recognize') return { success: true, data: { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ role: 'task_entry', text: '去完成' }] } }, error: '', cost: 0 }
  if (name === 'action.tap') {
    repeatedFailureInvocations += 1
    return { success: false, data: {}, error: 'tap failed', errorCode: 'TOOL_FAILURE', cost: 0 }
  }
  return { success: true, data: {}, error: '', cost: 0 }
}
let repeatedFailureRuntime = new HybridAgentRuntime({
  toolRegistry: repeatedFailureRegistry,
  observationBuilder: {
    observe: function () { return { perception: { pageType: 'task_list', packageName: 'com.eg.android.AlipayGphone', visibleElements: [{ role: 'task_entry', text: '去完成' }] } } }
  },
  chatClient: {
    chat: function () { return '{"action":{"tool":"action.tap","arguments":{"x":' + (10 + repeatedFailureInvocations) + ',"y":20,"targetRole":"task_entry"}}}' }
  },
  recoveryPolicy: {
    maxRecoveryAttempts: 8,
    configureFromProfile: function () {},
    onToolFailure: function () { return { success: true, resetRecoveryAttempts: true, nextStage: 'find_task' } }
  },
  maxRounds: 3
})
let repeatedFailureProfile = {
  taskId: 'repeated_failure',
  tools: ['action.tap'],
  guardrails: { maxRecoveryAttempts: 8 },
  stages: [{ id: 'find_task', allowedTools: ['action.tap'], expectedPageTypes: ['task_list'] }],
  completion: { successWhen: ['pageType == all_done'], failWhen: ['round > maxRounds'] }
}
let repeatedFailureResult = runTask(repeatedFailureRuntime, { profile: repeatedFailureProfile, chatOptions: { enabled: true } })
assertTrue(repeatedFailureInvocations === 2, '连续两次同指纹失败后，即使坐标变化、恢复计数重置和阶段重设，也应在第三次调用前熔断')
assertTrue(repeatedFailureResult.state.recoveryAttempts === 0, '测试应覆盖恢复计数重置路径')

let nextRunInvocations = repeatedFailureInvocations
let nextRunResult = runTask(repeatedFailureRuntime, { profile: repeatedFailureProfile, chatOptions: { enabled: true } })
assertTrue(repeatedFailureInvocations - nextRunInvocations === 2, '新运行必须使用新的指纹熔断计数，不能沿用上一运行封禁')
assertTrue(nextRunResult.state.recoveryAttempts === 0, '新运行仍应保持恢复计数与指纹计数相互独立')
assertTrue(repeatedFailureRuntime.running === false, '指纹熔断结束后必须清理运行标记')

console.log('HybridAgentRuntimeRecovery 测试通过')
