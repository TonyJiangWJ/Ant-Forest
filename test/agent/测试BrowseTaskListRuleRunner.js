const fs = require('fs')
const path = require('path')
let BrowseTaskListRuleRunner = require('../../lib/agent/rule/BrowseTaskList.js').Runner

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function createProfile () {
  return {
    taskId: 'browse_task_list',
    maxRounds: 8,
    tools: ['state.observe', 'vision.recognize', 'ocr.recognize', 'action.tap', 'action.swipe', 'action.back', 'action.back_until', 'action.open_alipay_ant_forest_reward', 'action.claim_alipay_ant_forest_reward', 'action.sleep'],
    observe: { includeOcr: true, includeAccessibility: true, includeVision: false },
    perception: {
      mode: 'local_first',
      fallback: 'vlm',
      minConfidence: 0.55,
      vlmFallbackMinConfidence: 0.55,
      fallbackWhen: ['local_unknown', 'local_no_actionable_target', 'local_conflict', 'accessibility_unavailable', 'ocr_unavailable', 'last_tool_failed'],
      prompt: '识别页面',
      localRules: {
        taskListAnchorKeywords: ['我的活力值', '限时挑战'],
        taskListAnchorMatchMode: 'all'
      }
    },
    rewardAction: {
      tool: 'action.claim_alipay_ant_forest_reward',
      arguments: {
        claimTexts: ['领取奖励', '立即领取'],
        immediateLotteryRegex: '立即抽奖',
        immediateLotteryPopupDelay: 1200,
        immediateLotteryRewardKeywords: ['抽奖', '机会'],
        immediateLotteryFallbackRepeatThreshold: 2
      }
    },
    stages: [
      { id: 'confirm_list', allowedTools: ['state.observe', 'vision.recognize', 'action.back', 'action.back_until', 'action.tap', 'action.open_alipay_ant_forest_reward'], expectedPageTypes: ['task_list', 'popup', 'unknown'] },
      { id: 'find_task', allowedTools: ['state.observe', 'vision.recognize', 'action.tap', 'action.swipe', 'action.sleep'], expectedPageTypes: ['task_list', 'reward_ready', 'all_done'] },
      { id: 'enter_content', allowedTools: ['state.observe', 'vision.recognize', 'action.sleep', 'action.back', 'action.back_until', 'action.open_alipay_ant_forest_reward'], expectedPageTypes: ['content_page', 'third_party', 'popup', 'unknown'] },
      { id: 'wait_content', allowedTools: ['state.observe', 'vision.recognize', 'action.sleep', 'action.wait_until', 'action.back', 'action.open_alipay_ant_forest_reward'], expectedPageTypes: ['content_page', 'third_party', 'reward_ready'] },
      { id: 'return_list', allowedTools: ['state.observe', 'vision.recognize', 'action.back', 'action.back_until', 'action.open_alipay_ant_forest_reward', 'action.tap', 'action.sleep'], expectedPageTypes: ['task_list', 'popup', 'unknown', 'third_party'] },
      { id: 'claim_reward', allowedTools: ['state.observe', 'vision.recognize', 'ocr.recognize', 'action.tap', 'action.sleep', 'action.claim_alipay_ant_forest_reward'], expectedPageTypes: ['task_list', 'reward_ready', 'popup'] }
    ],
    guardrails: { maxRounds: 8, maxRecoveryAttempts: 4, maxSameCoordinateRepeats: 2, maxConsecutiveNoTask: 2, tapBounds: { minX: 0, minY: 0, maxX: 1080, maxY: 2400 }, riskyPageRecoveryTools: ['action.open_alipay_ant_forest_reward'] },
    recovery: { reopenTaskList: { tool: 'action.open_alipay_ant_forest_reward', arguments: { rewardRegex: '领奖励|领取奖励', waitAfterOpen: 3000, retry: 3, retryInterval: 1000, homeBeforeOpen: true, homeWait: 800 } } },
    runtimeHints: { defaultStayMilliseconds: 100, listReloadWaitSeconds: 1, maxConsecutiveNoTask: 2 }
  }
}

function createToolRegistry (calls) {
  return {
    invoke: function (name, args) {
      calls.push({ name: name, args: args || {} })
      return { success: true, data: { ok: true }, error: '', cost: 0 }
    }
  }
}

function createObservationBuilder (observations) {
  let index = 0
  return {
    observe: function () {
      let perception = observations[index] || observations[observations.length - 1]
      index++
      return { perception: perception, localPerception: perception, perceptionSource: perception.source || 'local', stateObserve: { success: true, data: {} } }
    }
  }
}

let runnerSource = fs.readFileSync(path.join(__dirname, '..', '..', 'lib', 'agent', 'rule', 'BrowseTaskList.js'), 'utf8')
assertTrue(runnerSource.indexOf('立即抽奖') < 0, '通用 Runner 不应残留立即抽奖业务词')
assertTrue(runnerSource.indexOf("concat(['领取奖励', '立即领取'])") < 0, '通用 Runner 不应追加默认奖励业务词')

let rewardCalls = []
let rewardRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(rewardCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '看一看 去完成', center: [300, 500], riskLevel: 'safe', actionability: 'direct' },
      { type: 'reward', text: '领取奖励', taskTitle: '普通奖励任务', taskKey: '普通奖励任务', center: [100, 200], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let rewardResult = rewardRunner.run({ profile: createProfile() })
let rewardActionCall = rewardCalls.filter(function (call) { return call.name === 'action.claim_alipay_ant_forest_reward' })[0]
assertTrue(rewardResult.success === true, '奖励领取后应正常结束')
assertTrue(rewardActionCall && rewardActionCall.args.claimTexts[0] === '领取奖励', '配置 rewardAction 后应优先调用领取工具并透传参数')
assertTrue(rewardActionCall.args.__rewardElement && rewardActionCall.args.__rewardElement.center[0] === 100 && rewardActionCall.args.__rewardElement.center[1] === 200, '领取工具参数应携带奖励元素摘要')
assertTrue(!rewardCalls.some(function (call) { return call.name === 'action.tap' && call.args.x === 100 && call.args.y === 200 }), '配置 rewardAction 后 Runner 不应直接点击奖励按钮')
assertTrue(!rewardCalls.some(function (call) { return call.name === 'ocr.recognize' }), '配置 rewardAction 后 Runner 不应内置 OCR 检查立即抽奖弹窗')
assertTrue(rewardCalls.every(function (call) { return call.name !== 'AgentChatClient' && call.name !== 'chatClient' }), '规则 Runner 不应调用 LLM')

let lotteryProbeCalls = []
let lotteryProbeProfile = createProfile()
lotteryProbeProfile.runtimeHints.immediateLotteryRewardKeywords = ['抽奖任务']
let lotteryProbeRunner = new BrowseTaskListRuleRunner({
  profile: lotteryProbeProfile,
  toolRegistry: createToolRegistry(lotteryProbeCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'reward', text: '领取奖励', taskTitle: '抽奖任务', taskKey: '抽奖任务', center: [100, 200], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let lotteryProbeResult = lotteryProbeRunner.run({ profile: lotteryProbeProfile })
assertTrue(lotteryProbeResult.success === true, '命中候选奖励后应正常调用领取工具')
assertTrue(lotteryProbeCalls.some(function (call) { return call.name === 'action.claim_alipay_ant_forest_reward' }), '候选奖励应交给活力值领取工具处理立即抽奖')
assertTrue(!lotteryProbeCalls.some(function (call) { return call.name === 'ocr.recognize' }), 'Runner 不应再内置 OCR 识别立即抽奖')

let fallbackRewardCalls = []
let fallbackRewardProfile = createProfile()
delete fallbackRewardProfile.rewardAction
let fallbackRewardRunner = new BrowseTaskListRuleRunner({
  profile: fallbackRewardProfile,
  toolRegistry: createToolRegistry(fallbackRewardCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'reward', text: '领取奖励', center: [100, 200], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let fallbackRewardResult = fallbackRewardRunner.run({ profile: fallbackRewardProfile })
assertTrue(fallbackRewardResult.success === true, '未配置 rewardAction 时应保留直接点击兼容路径')
assertTrue(fallbackRewardCalls.some(function (call) { return call.name === 'action.tap' && call.args.x === 100 && call.args.y === 200 }), '未配置 rewardAction 时应直接点击奖励按钮')
assertTrue(!fallbackRewardCalls.some(function (call) { return call.name === 'ocr.recognize' }), '兼容直接点击路径也不应再执行活力值立即抽奖逻辑')

let taskCalls = []
let taskRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(taskCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '浏览 去完成', taskTitle: '浏览得活力值', taskKey: '浏览得活力值', center: [320, 720], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] },
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let taskResult = taskRunner.run({ profile: createProfile() })
assertTrue(taskResult.success === true, '任务浏览流程应正常结束')
let taskTapCall = taskCalls.filter(function (call) { return call.name === 'action.tap' && call.args.x === 320 && call.args.y === 720 })[0]
assertTrue(taskTapCall, '应点击任务入口')
assertTrue(taskTapCall.args.taskTitle === '浏览得活力值', '点击任务入口时应携带任务名称便于日志排查')
assertTrue(String(taskTapCall.args.reason || '').indexOf('浏览得活力值') >= 0, '点击任务入口日志原因应包含任务名称')
let enterContentSleepCall = taskCalls.filter(function (call) { return call.name === 'action.sleep' && call.args.reason === '等待内容页加载' })[0]
assertTrue(enterContentSleepCall && enterContentSleepCall.args.duration >= 10000, '进入任务界面后应至少等待十秒再判断页面')
assertTrue(taskCalls.some(function (call) { return call.name === 'action.sleep' }), '进入内容页后应等待浏览')
assertTrue(taskCalls.some(function (call) { return call.name === 'action.back_until' }), '等待后应返回任务列表')
let taskBackUntilCall = taskCalls.filter(function (call) { return call.name === 'action.back_until' })[0]
assertTrue(taskBackUntilCall.args.textAny.indexOf('我的活力值') >= 0, '返回任务列表应使用我的活力值作为强锚点')
assertTrue(taskBackUntilCall.args.textAny.indexOf('任务') < 0 && taskBackUntilCall.args.textAny.indexOf('浏览') < 0, '返回任务列表不应依赖任务/浏览等宽泛文本')

let returnVerifyFailCalls = []
let returnVerifyFailRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(returnVerifyFailCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] },
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: false } }, actionableElements: [
      { type: 'task_entry', text: '浏览 去完成', taskTitle: '误判任务', taskKey: '误判任务', center: [320, 720], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let returnVerifyFailResult = returnVerifyFailRunner.run({ profile: createProfile() })
assertTrue(returnVerifyFailResult.success === false || returnVerifyFailResult.state.returnListVerifyAttempts > 0, '返回后未命中任务列表强锚点时应记录验证失败或安全退出')
assertTrue(!returnVerifyFailCalls.some(function (call) { return call.name === 'action.tap' }), '返回后未通过强锚点验证时不应继续点击任务')

let directUnverifiedListCalls = []
let directUnverifiedListRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(directUnverifiedListCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: false } }, actionableElements: [
      { type: 'task_entry', text: '浏览 去完成', taskTitle: '未确认列表任务', taskKey: '未确认列表任务', center: [320, 720], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let directUnverifiedListResult = directUnverifiedListRunner.run({ profile: createProfile() })
assertTrue(directUnverifiedListCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '开始判断任务前应先校验任务列表强锚点并在异常时重开任务界面')
assertTrue(!directUnverifiedListCalls.some(function (call) { return call.name === 'action.tap' }), '未确认处于任务列表时不应点击可执行任务')

let popupThenUnverifiedListCalls = []
let popupThenUnverifiedListRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(popupThenUnverifiedListCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'popup', certainty: 'risk', riskLevel: 'danger', actionableElements: [{ type: 'risk', text: '允许', center: [400, 900], riskLevel: 'danger', actionability: 'unsafe' }] },
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: false } }, actionableElements: [
      { type: 'task_entry', text: '浏览 去完成', taskTitle: '弹窗后误判任务', taskKey: '弹窗后误判任务', center: [320, 720], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let popupThenUnverifiedListResult = popupThenUnverifiedListRunner.run({ profile: createProfile() })
assertTrue(popupThenUnverifiedListCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '关闭弹窗后开始判断任务前也应校验任务列表强锚点并在异常时重开任务界面')
assertTrue(!popupThenUnverifiedListCalls.some(function (call) { return call.name === 'action.tap' }), '关闭弹窗后未确认处于任务列表时不应点击任务')

let returnRewardReadyCalls = []
let returnRewardReadyRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(returnRewardReadyCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] },
    { pageType: 'reward_ready', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'reward', text: '领取奖励', center: [100, 200], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let returnRewardReadyResult = returnRewardReadyRunner.run({ profile: createProfile() })
assertTrue(returnRewardReadyResult.success === true, '返回后 reward_ready 且命中强锚点应允许继续流程')
assertTrue(returnRewardReadyCalls.some(function (call) { return call.name === 'action.claim_alipay_ant_forest_reward' }), '返回验证通过后应允许调用配置化领取工具')

let runtimeHintProfile = createProfile()
delete runtimeHintProfile.maxRounds
delete runtimeHintProfile.guardrails.maxRounds
delete runtimeHintProfile.runtime
runtimeHintProfile.runtimeHints.maxBrowseTaskRounds = 160
let runtimeHintRunner = new BrowseTaskListRuleRunner({
  profile: runtimeHintProfile,
  toolRegistry: createToolRegistry([]),
  observationBuilder: createObservationBuilder([{ pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }])
})
let runtimeHintResult = runtimeHintRunner.run({ profile: runtimeHintProfile })
assertTrue(runtimeHintResult.state.maxRounds === 160, '规则 Runner 应优先使用 runtimeHints.maxBrowseTaskRounds 作为执行上限')

let dedupCalls = []
let dedupRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(dedupCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '去完成', taskTitle: '下载后浏览任务', taskKey: '下载后浏览任务', center: [320, 720], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] },
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '去完成', taskTitle: '下载后浏览任务', taskKey: '下载后浏览任务', center: [320, 720], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let dedupResult = dedupRunner.run({ profile: createProfile() })
let dedupTapCalls = dedupCalls.filter(function (call) { return call.name === 'action.tap' })
assertTrue(dedupResult.success === true, '重复待完成任务跳过后应继续流程并正常结束')
assertTrue(dedupTapCalls.length === 1, '同一 taskKey 返回后仍待完成时不应重复点击')
assertTrue(dedupResult.state.attemptedTaskKeys['下载后浏览任务'] === true, 'Runner 应记录已尝试任务 key')
assertTrue(dedupResult.state.attemptedTaskTitles.indexOf('下载后浏览任务') >= 0, 'Runner 应记录已尝试任务标题')
assertTrue(dedupCalls.some(function (call) { return call.name === 'action.swipe' }), '所有可见任务均已尝试时应滑动查找新任务')

let nextTaskCalls = []
let nextTaskRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(nextTaskCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '去完成', taskTitle: '任务A', taskKey: '任务A', center: [300, 500], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] },
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '去完成', taskTitle: '任务A', taskKey: '任务A', center: [300, 500], riskLevel: 'safe', actionability: 'direct' },
      { type: 'task_entry', text: '逛一逛', taskTitle: '任务B', taskKey: '任务B', center: [300, 800], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let nextTaskResult = nextTaskRunner.run({ profile: createProfile() })
assertTrue(nextTaskResult.success === true, '同屏存在未尝试任务时应继续执行')
assertTrue(nextTaskCalls.some(function (call) { return call.name === 'action.tap' && call.args.x === 300 && call.args.y === 800 }), '已尝试任务 A 应跳过并点击任务 B')

let weakDedupCalls = []
let weakDedupRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(weakDedupCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '去完成', weakTaskKey: 'ocr:去完成:8', taskTitleSource: 'weak_fallback', center: [320, 660], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] },
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '去完成', weakTaskKey: 'ocr:去完成:8', taskTitleSource: 'weak_fallback', center: [320, 660], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let weakDedupResult = weakDedupRunner.run({ profile: createProfile() })
let weakDedupTapCalls = weakDedupCalls.filter(function (call) { return call.name === 'action.tap' })
assertTrue(weakDedupResult.success === true, '弱 key 重复任务跳过后应正常结束')
assertTrue(weakDedupTapCalls.length === 1, '无标题 OCR fallback 入口返回后不应重复点击同一弱 key')
assertTrue(weakDedupResult.state.attemptedTaskKeys['ocr:去完成:8'] === true, 'Runner 应记录弱 key 到已尝试 key')
assertTrue(weakDedupResult.state.attemptedTaskTitles.indexOf('ocr:去完成:8') >= 0, 'Runner 应用弱 key 补充已尝试标题摘要')

let keyOnlyDedupCalls = []
let keyOnlyDedupRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(keyOnlyDedupCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '去完成', taskKey: 'OCR标题任务', taskTitleSource: 'ocr_nearby', center: [320, 700], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] },
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '去完成', taskKey: 'OCR标题任务', taskTitleSource: 'ocr_nearby', center: [320, 700], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let keyOnlyDedupResult = keyOnlyDedupRunner.run({ profile: createProfile() })
let keyOnlyTapCalls = keyOnlyDedupCalls.filter(function (call) { return call.name === 'action.tap' })
assertTrue(keyOnlyDedupResult.success === true, '只有 taskKey 没有 taskTitle 时也应可去重')
assertTrue(keyOnlyTapCalls.length === 1, 'getTaskKey 不应再要求 taskTitle 存在')
assertTrue(keyOnlyTapCalls[0].args.taskKey === 'OCR标题任务', '点击参数应携带仅 taskKey 元素的 key')

let blacklistSkipCalls = []
let blacklistSkipRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(blacklistSkipCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '去完成', taskTitle: '蚂蚁阿福任务', taskKey: '蚂蚁阿福任务', ignored: true, ignoreReason: 'task_title_blacklist', blacklistKeyword: '蚂蚁阿福', center: [320, 700], riskLevel: 'safe', actionability: 'direct' },
      { type: 'task_entry', text: '去完成', taskTitle: '正常浏览任务', taskKey: '正常浏览任务', center: [320, 900], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let blacklistSkipResult = blacklistSkipRunner.run({ profile: createProfile() })
let blacklistSkipTapCalls = blacklistSkipCalls.filter(function (call) { return call.name === 'action.tap' })
assertTrue(blacklistSkipResult.success === true, '存在黑名单任务时应跳过并继续执行后续任务')
assertTrue(blacklistSkipTapCalls.length === 1 && blacklistSkipTapCalls[0].args.taskKey === '正常浏览任务', 'Runner 不应点击已标记忽略的黑名单任务')

let unknownCalls = []
let unknownProfile = createProfile()
let unknownRunner = new BrowseTaskListRuleRunner({
  profile: unknownProfile,
  toolRegistry: {
    invoke: function (name, args) {
      unknownCalls.push({ name: name, args: args || {} })
      if (name === 'state.observe') return { success: true, data: {}, error: '', cost: 0 }
      if (name === 'vision.recognize') return { success: true, data: { text: '{"pageType":"all_done","confidence":0.9,"visibleElements":[]}' }, error: '', cost: 0 }
      return { success: true, data: {}, error: '', cost: 0 }
    }
  },
  localPerceptionBuilder: { build: function () { return { pageType: 'unknown', certainty: 'unknown', riskLevel: 'safe', status: 'local_unknown', warnings: [], actionableElements: [] } } }
})
let unknownResult = unknownRunner.run({ profile: unknownProfile })
assertTrue(unknownResult.success === true, 'VLM fallback 识别完成页后应结束')
assertTrue(unknownCalls.some(function (call) { return call.name === 'vision.recognize' }), '本地未知时应调用 VLM fallback')

let packageConflictCalls = []
let packageConflictRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(packageConflictCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'third_party', certainty: 'risk', riskLevel: 'danger', warnings: ['package_conflict_with_action_target'], actionableElements: [
      { type: 'task_entry', text: '去完成', center: [300, 500], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let packageConflictResult = packageConflictRunner.run({ profile: createProfile() })
assertTrue(packageConflictResult.success === true, '包名冲突恢复后应继续执行')
assertTrue(packageConflictCalls[0] && packageConflictCalls[0].name === 'action.open_alipay_ant_forest_reward', '包名冲突应优先重新打开支付宝蚂蚁森林任务入口')
assertTrue(packageConflictCalls[0].args.homeBeforeOpen === true && packageConflictCalls[0].args.homeWait === 800, '包名冲突重开任务入口应透传 home 参数')
assertTrue(!packageConflictCalls.some(function (call) { return call.name === 'action.tap' }), '包名冲突时不应直接点击疑似任务入口')

let riskExceededCalls = []
let riskExceededProfile = createProfile()
riskExceededProfile.guardrails.maxRecoveryAttempts = 0
let riskExceededRunner = new BrowseTaskListRuleRunner({
  profile: riskExceededProfile,
  toolRegistry: createToolRegistry(riskExceededCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'third_party', certainty: 'risk', riskLevel: 'danger', actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let riskExceededResult = riskExceededRunner.run({ profile: riskExceededProfile })
assertTrue(riskExceededResult.success === true, '风险页恢复超限后应重开任务列表并继续执行')
assertTrue(riskExceededCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '风险页恢复超限应调用 Profile 重开任务工具')

let popupCalls = []
let popupRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(popupCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'popup', certainty: 'risk', riskLevel: 'danger', actionableElements: [{ type: 'risk', text: '允许', center: [400, 900], riskLevel: 'danger', actionability: 'unsafe' }] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let popupResult = popupRunner.run({ profile: createProfile() })
assertTrue(popupResult.success === true, '弹窗恢复后应继续执行')
assertTrue(popupCalls.some(function (call) { return call.name === 'action.back' }), '弹窗风险页应返回关闭')
assertTrue(!popupCalls.some(function (call) { return call.name === 'action.tap' }), '弹窗风险页不应点击')

let noTaskCalls = []
let noTaskRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(noTaskCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'informational', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] },
    { pageType: 'task_list', certainty: 'informational', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let noTaskResult = noTaskRunner.run({ profile: createProfile() })
assertTrue(noTaskResult.success === true, '连续无任务应正常结束')
assertTrue(noTaskCalls.some(function (call) { return call.name === 'action.swipe' }), '首次无任务应在 find_task 阶段滑动列表')
assertTrue(!noTaskResult.state.failures.some(function (failure) { return failure.type === 'guard' }), '无任务滑动不应被阶段守卫拒绝')

let guardPayloads = []
let guardRejectProfile = createProfile()
guardRejectProfile.guardrails.maxRecoveryAttempts = 1
guardRejectProfile.guardrails.tapBounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 }
let guardRejectCalls = []
let guardRejectRunner = new BrowseTaskListRuleRunner({
  profile: guardRejectProfile,
  toolRegistry: createToolRegistry(guardRejectCalls),
  controller: {
    onHybridGuard: function (payload) {
      guardPayloads.push(payload)
    }
  },
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', source: 'local', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '浏览 去完成', source: 'accessibility', center: [320, 720], bounds: { left: 300, top: 700, right: 340, bottom: 740 }, riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', source: 'local', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'task_entry', text: '浏览 去完成', source: 'accessibility', center: [320, 720], bounds: { left: 300, top: 700, right: 340, bottom: 740 }, riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let guardRejectResult = guardRejectRunner.run({ profile: guardRejectProfile })
let guardRejectPayload = guardPayloads.filter(function (payload) { return payload && payload.guardResult && payload.guardResult.risk === 'coordinate_out_of_bounds' })[0]
assertTrue(guardRejectResult.success === true, 'Guard 多次拒绝后应重新打开任务列表并继续后续流程')
assertTrue(guardRejectPayload && guardRejectPayload.action && guardRejectPayload.action.arguments.x === 320 && guardRejectPayload.action.arguments.y === 720, 'Guard 回调 payload 应包含 action 坐标')
assertTrue(guardRejectPayload.stageId === 'find_task', 'Guard 回调 payload 应包含阶段')
assertTrue(guardRejectPayload.action.arguments.__element && guardRejectPayload.action.arguments.__element.bounds.left === 300, 'Guard 回调 payload 应包含元素 bounds 摘要')
assertTrue(guardRejectPayload.action.arguments.__element.text === '浏览 去完成', 'Guard 回调 payload 应包含元素文本摘要')
assertTrue(guardRejectPayload.perceptionSummary && guardRejectPayload.perceptionSummary.pageType === 'task_list', 'Guard 回调 payload 应包含感知摘要')
assertTrue(!guardRejectCalls.some(function (call) { return call.name === 'action.tap' }), 'Guard 拒绝时不应调用 action.tap')
assertTrue(guardRejectCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), 'Guard 多次拒绝后应重新打开任务列表')
assertTrue(guardRejectResult.state.recoveryAttempts === 0, '重新打开任务列表后应重置恢复计数，避免下一轮直接超限退出')

let taskListReopenProfile = createProfile()
taskListReopenProfile.runtimeHints.maxTaskListVerifyAttempts = 1
let taskListReopenCalls = []
let taskListReopenRunner = new BrowseTaskListRuleRunner({
  profile: taskListReopenProfile,
  toolRegistry: createToolRegistry(taskListReopenCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: false } }, actionableElements: [
      { type: 'task_entry', text: '浏览 去完成', center: [320, 720], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let taskListReopenResult = taskListReopenRunner.run({ profile: taskListReopenProfile })
assertTrue(taskListReopenResult.success === true, '任务列表验证超限重开后应继续执行而不是失败退出')
assertTrue(taskListReopenCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '任务列表验证超限应重新打开任务界面')
assertTrue(taskListReopenResult.state.taskListVerifyAttempts === 0 && taskListReopenResult.state.recoveryAttempts === 0, '任务列表验证超限重开后应重置计数')

let returnListReopenProfile = createProfile()
returnListReopenProfile.runtimeHints.maxReturnListVerifyAttempts = 1
let returnListReopenCalls = []
let returnListReopenRunner = new BrowseTaskListRuleRunner({
  profile: returnListReopenProfile,
  toolRegistry: createToolRegistry(returnListReopenCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] },
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: false } }, actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let returnListReopenResult = returnListReopenRunner.run({ profile: returnListReopenProfile })
assertTrue(returnListReopenResult.success === true, '返回任务列表验证超限重开后应继续执行而不是失败退出')
assertTrue(returnListReopenCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '返回任务列表验证超限应重新打开任务界面')
assertTrue(returnListReopenResult.state.returnListVerifyAttempts === 0 && returnListReopenResult.state.recoveryAttempts === 0, '返回任务列表验证超限重开后应重置计数')

let toolFailureReopenProfile = createProfile()
toolFailureReopenProfile.guardrails.maxRecoveryAttempts = 0
let toolFailureReopenCalls = []
let toolFailureReopenRegistry = createToolRegistry(toolFailureReopenCalls)
toolFailureReopenRegistry.invoke = function (name, args) {
  toolFailureReopenCalls.push({ name: name, args: args || {} })
  if (name === 'action.claim_alipay_ant_forest_reward') return { success: false, data: {}, error: 'claim failed', cost: 0 }
  return { success: true, data: { ok: true }, error: '', cost: 0 }
}
let toolFailureReopenRunner = new BrowseTaskListRuleRunner({
  profile: toolFailureReopenProfile,
  toolRegistry: toolFailureReopenRegistry,
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [
      { type: 'reward', text: '领取奖励', center: [100, 200], riskLevel: 'safe', actionability: 'direct' }
    ] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let toolFailureReopenResult = toolFailureReopenRunner.run({ profile: toolFailureReopenProfile })
assertTrue(toolFailureReopenResult.success === true, '普通工具失败超限重开后应继续执行而不是失败退出')
assertTrue(toolFailureReopenCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '普通工具失败超限应重新打开任务界面')

let reopenFailureProfile = createProfile()
reopenFailureProfile.maxRounds = 2
reopenFailureProfile.guardrails.maxRounds = 2
reopenFailureProfile.runtimeHints.maxTaskListVerifyAttempts = 1
let reopenFailureCalls = []
let reopenFailureRegistry = createToolRegistry(reopenFailureCalls)
reopenFailureRegistry.invoke = function (name, args) {
  reopenFailureCalls.push({ name: name, args: args || {} })
  if (name === 'action.open_alipay_ant_forest_reward') return { success: false, data: {}, error: 'open failed', cost: 0 }
  return { success: true, data: {}, error: '', cost: 0 }
}
let reopenFailureRunner = new BrowseTaskListRuleRunner({
  profile: reopenFailureProfile,
  toolRegistry: reopenFailureRegistry,
  observationBuilder: createObservationBuilder([
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: false } }, actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let reopenFailureResult = reopenFailureRunner.run({ profile: reopenFailureProfile })
assertTrue(reopenFailureResult.success === true, '重开任务动作自身失败时不应立即最终失败，应进入下一轮继续观察')
assertTrue(reopenFailureCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '重开动作自身失败场景应已尝试重开')

let contentActionProfile = createProfile()
contentActionProfile.tools = contentActionProfile.tools.concat(['action.scroll_browse'])
contentActionProfile.stages.filter(function (stage) { return stage.id === 'wait_content' })[0].allowedTools.push('action.scroll_browse')
contentActionProfile.contentActions = [{
  id: 'test_scroll_browse_action',
  match: { pageTypes: ['content_page'], textAny: ['滑动浏览得拼图'], source: 'accessibility' },
  action: { tool: 'action.scroll_browse', arguments: { duration: 15000, interval: 1000, directionPattern: 'alternating', reason: '滑动浏览得拼图' } }
}]
let contentActionCalls = []
let contentActionRunner = new BrowseTaskListRuleRunner({
  profile: contentActionProfile,
  toolRegistry: createToolRegistry(contentActionCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', rawText: '滑动浏览得拼图', visibleElements: [{ text: '滑动浏览得拼图', source: 'accessibility' }], actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let contentActionResult = contentActionRunner.run({ profile: contentActionProfile })
let contentActionScrollIndex = contentActionCalls.map(function (call) { return call.name }).indexOf('action.scroll_browse')
let contentActionBackIndex = contentActionCalls.map(function (call) { return call.name }).indexOf('action.back_until')
assertTrue(contentActionResult.success === true, '内容页命中特化控件后应正常结束')
assertTrue(contentActionScrollIndex >= 0, '内容页命中特化控件时应执行 Profile 配置的 action.scroll_browse')
assertTrue(contentActionBackIndex > contentActionScrollIndex, '特化动作执行后仍应返回任务列表')
assertTrue(!contentActionCalls.some(function (call) { return call.name === 'action.sleep' && call.args.reason === '浏览任务停留' }), '命中特化动作时应替换默认浏览停留 sleep')

let contentActionMissCalls = []
let contentActionMissRunner = new BrowseTaskListRuleRunner({
  profile: contentActionProfile,
  toolRegistry: createToolRegistry(contentActionMissCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', rawText: '普通浏览页面', visibleElements: [{ text: '普通浏览页面', source: 'accessibility' }], actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let contentActionMissResult = contentActionMissRunner.run({ profile: contentActionProfile })
assertTrue(contentActionMissResult.success === true, '内容页未命中特化控件后应正常结束')
assertTrue(!contentActionMissCalls.some(function (call) { return call.name === 'action.scroll_browse' }), '内容页未命中特化控件时不应执行特化动作')
assertTrue(contentActionMissCalls.some(function (call) { return call.name === 'action.sleep' && call.args.reason === '浏览任务停留' }), '内容页未命中特化控件时应保留默认浏览停留')

let emptyMatchContentActionProfile = createProfile()
emptyMatchContentActionProfile.tools = emptyMatchContentActionProfile.tools.concat(['action.scroll_browse'])
emptyMatchContentActionProfile.stages.filter(function (stage) { return stage.id === 'wait_content' })[0].allowedTools.push('action.scroll_browse')
emptyMatchContentActionProfile.contentActions = [{
  id: 'empty_match_should_not_trigger',
  match: {},
  action: { tool: 'action.scroll_browse', arguments: { duration: 15000, interval: 1000, directionPattern: 'alternating', reason: '空匹配不应触发' } }
}]
let emptyMatchContentActionCalls = []
let emptyMatchContentActionRunner = new BrowseTaskListRuleRunner({
  profile: emptyMatchContentActionProfile,
  toolRegistry: createToolRegistry(emptyMatchContentActionCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'content_page', certainty: 'deterministic', riskLevel: 'safe', rawText: '任意内容页', visibleElements: [{ text: '任意内容页', source: 'accessibility' }], actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
  ])
})
let emptyMatchContentActionResult = emptyMatchContentActionRunner.run({ profile: emptyMatchContentActionProfile })
assertTrue(emptyMatchContentActionResult.success === true, '空 match 的 contentActions 不应破坏内容页流程')
assertTrue(!emptyMatchContentActionCalls.some(function (call) { return call.name === 'action.scroll_browse' }), '空 match 的 contentActions 不应在任意内容页触发')
assertTrue(emptyMatchContentActionCalls.some(function (call) { return call.name === 'action.sleep' && call.args.reason === '浏览任务停留' }), '空 match 时应回退到默认浏览停留')

let cancelledObserveCount = 0
let cancelledToolCalls = []
let cancelledRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  controller: { isCancelled: function () { return true } },
  toolRegistry: createToolRegistry(cancelledToolCalls),
  observationBuilder: { observe: function () { cancelledObserveCount++; return {} } }
})
let cancelledResult = cancelledRunner.run({ profile: createProfile() })
assertTrue(cancelledResult.cancelled === true && cancelledObserveCount === 0 && cancelledToolCalls.length === 0, '启动前取消不得观察或调用工具')

let runtimeCancelObserveCount = 0
let runtimeCancelToolCalls = []
let runtimeCancelled = false
let runtimeCancelRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  controller: { isCancelled: function () { return runtimeCancelled } },
  toolRegistry: createToolRegistry(runtimeCancelToolCalls),
  observationBuilder: { observe: function () { runtimeCancelObserveCount++; runtimeCancelled = true; return { pageType: 'task_list', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] } } }
})
let runtimeCancelResult = runtimeCancelRunner.run({ profile: createProfile() })
assertTrue(runtimeCancelResult.cancelled === true && runtimeCancelObserveCount === 1 && runtimeCancelToolCalls.length <= 1, '运行中取消后下一轮不得继续观察或执行更多工具')

let highResCalls = []
let highResProfile = createProfile()
highResProfile.guardrails.tapBounds = { minX: 0, minY: 0, maxXFromScreen: true, maxYFromScreen: true }
let prevDevice = global.device
global.device = { width: 1440, height: 3200 }
try {
  let highResRunner = new BrowseTaskListRuleRunner({
    profile: highResProfile,
    toolRegistry: createToolRegistry(highResCalls),
    observationBuilder: createObservationBuilder([
      {
        pageType: 'task_list',
        certainty: 'actionable',
        riskLevel: 'safe',
        decisionReason: { hits: { taskListAnchorHit: true } },
        actionableElements: [
          { type: 'task_entry', text: '去逛逛', taskKey: '高分屏任务', center: [1144, 2770], riskLevel: 'safe', actionability: 'direct' }
        ]
      },
      { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] }
    ])
  })
  let highResResult = highResRunner.run({ profile: highResProfile })
  assertTrue(highResResult.success === true, '高分屏（1440x3200）坐标点击不应被默认 1080x2400 边界拦截')
  assertTrue(highResCalls.some(function (call) { return call.name === 'action.tap' && call.args.x === 1144 && call.args.y === 2770 }), '高分屏任务入口坐标应正常下发点击')
} finally {
  if (prevDevice === undefined) delete global.device
  else global.device = prevDevice
}

let subpageDoneCalls = []
let subpageDoneRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(subpageDoneCalls),
  observationBuilder: createObservationBuilder([
    {
      pageType: 'task_list',
      certainty: 'actionable',
      riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [
        { type: 'task_entry', text: '去参与', taskKey: '去森林寻宝抽1t能量', center: [500, 600], riskLevel: 'safe', actionability: 'direct' }
      ]
    },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: false, doneHit: true } }, actionableElements: [] },
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let subpageDoneResult = subpageDoneRunner.run({ profile: createProfile() })
assertTrue(subpageDoneResult.success === true, '子页出现已完成文案时返回列表后应继续正常收尾')
assertTrue(subpageDoneCalls.some(function (call) { return call.name === 'action.back_until' }), '进入子页后子页显示已完成不应直接结束整轮任务，应先返回任务列表')

let startUnanchoredDoneCalls = []
let startUnanchoredDoneRunner = new BrowseTaskListRuleRunner({
  profile: createProfile(),
  toolRegistry: createToolRegistry(startUnanchoredDoneCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: false, doneHit: true } }, actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true, doneHit: true } }, actionableElements: [] }
  ])
})
let startUnanchoredDoneResult = startUnanchoredDoneRunner.run({ profile: createProfile() })
assertTrue(startUnanchoredDoneResult.success === true, '启动时非任务列表页命中已完成文案重开后应正常结束')
assertTrue(startUnanchoredDoneCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '启动时停在非任务列表页即使命中已完成也应先重开任务列表')

let progressCalls = []
let progressProfile = createProfile()
progressProfile.maxRounds = 20
progressProfile.guardrails.maxRounds = 20
let progressRunner = new BrowseTaskListRuleRunner({
  profile: progressProfile,
  toolRegistry: createToolRegistry(progressCalls),
  observationBuilder: createObservationBuilder([
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [{ type: 'task_entry', text: '去看看', taskTitle: '随机任务：逛一逛市集15s (0/3)', taskKey: '随机任务：逛一逛市集15s', taskProgress: { current: 0, total: 3 }, center: [500, 600], riskLevel: 'safe', actionability: 'direct' }]
    },
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [{ type: 'task_entry', text: '去看看', taskTitle: '随机任务：逛一逛市集15s (1/3)', taskKey: '随机任务：逛一逛市集15s', taskProgress: { current: 1, total: 3 }, center: [500, 600], riskLevel: 'safe', actionability: 'direct' }]
    },
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [{ type: 'task_entry', text: '去看看', taskTitle: '随机任务：逛一逛市集15s (2/3)', taskKey: '随机任务：逛一逛市集15s', taskProgress: { current: 2, total: 3 }, center: [500, 600], riskLevel: 'safe', actionability: 'direct' }]
    },
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [{ type: 'task_entry', text: '去看看', taskTitle: '随机任务：逛一逛市集15s (3/3)', taskKey: '随机任务：逛一逛市集15s', taskProgress: { current: 3, total: 3 }, center: [500, 600], riskLevel: 'safe', actionability: 'direct' }]
    },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let progressResult = progressRunner.run({ profile: progressProfile })
let progressTaps = progressCalls.filter(function (call) { return call.name === 'action.tap' })
assertTrue(progressResult.success === true, '带进度任务全部完成后应正常收尾')
assertTrue(progressTaps.length === 3, '0/3 进度任务应自动重复执行满 3 次直至 3/3 完成')

let stalledCalls = []
let stalledProfile = createProfile()
stalledProfile.maxRounds = 20
stalledProfile.guardrails.maxRounds = 20
let stalledRunner = new BrowseTaskListRuleRunner({
  profile: stalledProfile,
  toolRegistry: createToolRegistry(stalledCalls),
  observationBuilder: createObservationBuilder([
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [{ type: 'task_entry', text: '去看看', taskTitle: '随机任务：逛一逛市集15s (0/3)', taskKey: '随机任务：逛一逛市集15s', taskProgress: { current: 0, total: 3 }, center: [500, 600], riskLevel: 'safe', actionability: 'direct' }]
    },
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [{ type: 'task_entry', text: '去看看', taskTitle: '随机任务：逛一逛市集15s (0/3)', taskKey: '随机任务：逛一逛市集15s', taskProgress: { current: 0, total: 3 }, center: [500, 600], riskLevel: 'safe', actionability: 'direct' }]
    },
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [{ type: 'task_entry', text: '去看看', taskTitle: '随机任务：逛一逛市集15s (0/3)', taskKey: '随机任务：逛一逛市集15s', taskProgress: { current: 0, total: 3 }, center: [500, 600], riskLevel: 'safe', actionability: 'direct' }]
    },
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [{ type: 'task_entry', text: '去看看', taskTitle: '随机任务：逛一逛市集15s (0/3)', taskKey: '随机任务：逛一逛市集15s', taskProgress: { current: 0, total: 3 }, center: [500, 600], riskLevel: 'safe', actionability: 'direct' }]
    },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let stalledResult = stalledRunner.run({ profile: stalledProfile })
let stalledTaps = stalledCalls.filter(function (call) { return call.name === 'action.tap' })
assertTrue(stalledResult.success === true, '进度停滞任务熔断跳过后应正常收尾')
assertTrue(stalledTaps.length <= 3, '连续多次进度不增长应触发熔断，避免死循环')

let defaultScrollCalls = []
let defaultScrollProfile = createProfile()
defaultScrollProfile.tools = defaultScrollProfile.tools.concat(['action.scroll_browse'])
defaultScrollProfile.stages.filter(function (stage) { return stage.id === 'wait_content' })[0].allowedTools.push('action.scroll_browse')
defaultScrollProfile.runtimeHints.enterContentWaitMilliseconds = 3000
defaultScrollProfile.runtimeHints.defaultContentBrowseTool = 'action.scroll_browse'
defaultScrollProfile.runtimeHints.defaultScrollBrowseInterval = 1500
let defaultScrollRunner = new BrowseTaskListRuleRunner({
  profile: defaultScrollProfile,
  toolRegistry: createToolRegistry(defaultScrollCalls),
  observationBuilder: createObservationBuilder([
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [{ type: 'task_entry', text: '去逛逛', taskTitle: '动态逛一逛任务', taskKey: '动态逛一逛任务', center: [500, 600], riskLevel: 'safe', actionability: 'direct' }]
    },
    { pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: false } }, actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let defaultScrollResult = defaultScrollRunner.run({ profile: defaultScrollProfile })
let enterWaitCall = defaultScrollCalls.filter(function (call) { return call.name === 'action.sleep' && call.args.reason === '等待内容页加载' })[0]
assertTrue(defaultScrollResult.success === true, '配置默认上下滑动浏览后应正常收尾')
assertTrue(enterWaitCall && enterWaitCall.args.duration === 3000, '配置 enterContentWaitMilliseconds 后应使用配置的等待时长')
assertTrue(defaultScrollCalls.some(function (call) { return call.name === 'action.scroll_browse' }), '进入子页后即使子页无固定锚点也应执行默认上下滑动浏览')

// 场景：未知页面被悬浮窗遮挡时，优先命中 Profile 配置的 overlayActions 解除遮挡
let overlayProfile = createProfile()
overlayProfile.tools = overlayProfile.tools.concat(['action.dismiss_overlay_by_ocr'])
overlayProfile.stages.forEach(function (stage) {
  if (stage.id === 'confirm_list' || stage.id === 'find_task' || stage.id === 'return_list' || stage.id === 'claim_reward') {
    stage.allowedTools.push('action.dismiss_overlay_by_ocr')
  }
})
overlayProfile.overlayActions = [{
  id: 'test_dismiss_overlay',
  match: { pageTypes: ['unknown', 'task_list'], textAny: ['立即抽奖', '赶紧点击抽奖吧'] },
  action: { tool: 'action.dismiss_overlay_by_ocr', arguments: { regex: '立即抽奖', reason: '解除测试悬浮窗遮挡' } }
}]
let overlayCalls = []
let overlayRunner = new BrowseTaskListRuleRunner({
  profile: overlayProfile,
  toolRegistry: createToolRegistry(overlayCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'unknown', certainty: 'unknown', riskLevel: 'safe', rawText: '森林寻宝 赶紧点击抽奖吧 立即抽奖', visibleElements: [], actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let overlayResult = overlayRunner.run({ profile: overlayProfile })
assertTrue(overlayResult.success === true, '遮挡悬浮窗解除后应继续并正常结束')
assertTrue(overlayCalls[0] && overlayCalls[0].name === 'action.dismiss_overlay_by_ocr', '遇到遮挡悬浮窗时应优先执行 overlayActions 工具')
assertTrue(!overlayCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '遮挡悬浮窗成功解除后不应触发重开任务列表')

// 场景：overlayActions 连续触发达到上限仍未解除时，应安全降级走原有 unknown/reopen 恢复逻辑
let overlayGuardProfile = createProfile()
overlayGuardProfile.tools = overlayGuardProfile.tools.concat(['action.dismiss_overlay_by_ocr'])
overlayGuardProfile.stages.forEach(function (stage) {
  if (stage.id === 'confirm_list' || stage.id === 'find_task' || stage.id === 'return_list' || stage.id === 'claim_reward') {
    stage.allowedTools.push('action.dismiss_overlay_by_ocr')
  }
})
overlayGuardProfile.runtimeHints.maxConsecutiveOverlayDismiss = 2
overlayGuardProfile.overlayActions = [{
  id: 'test_dismiss_overlay',
  match: { pageTypes: ['unknown'], textAny: ['立即抽奖'] },
  action: { tool: 'action.dismiss_overlay_by_ocr', arguments: { regex: '立即抽奖', reason: '解除测试悬浮窗遮挡' } }
}]
let overlayGuardCalls = []
let overlayGuardRunner = new BrowseTaskListRuleRunner({
  profile: overlayGuardProfile,
  toolRegistry: createToolRegistry(overlayGuardCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'unknown', certainty: 'unknown', riskLevel: 'safe', rawText: '立即抽奖', visibleElements: [], actionableElements: [] },
    { pageType: 'unknown', certainty: 'unknown', riskLevel: 'safe', rawText: '立即抽奖', visibleElements: [], actionableElements: [] },
    { pageType: 'unknown', certainty: 'unknown', riskLevel: 'safe', rawText: '立即抽奖', visibleElements: [], actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let overlayGuardResult = overlayGuardRunner.run({ profile: overlayGuardProfile })
let overlayGuardDismissCount = overlayGuardCalls.filter(function (call) { return call.name === 'action.dismiss_overlay_by_ocr' }).length
assertTrue(overlayGuardResult.success === true, '遮挡解除达上限后降级重开应正常结束')
assertTrue(overlayGuardDismissCount === 2, '连续遮挡解除次数不应超过 maxConsecutiveOverlayDismiss 上限')
assertTrue(overlayGuardCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '达上限后应安全降级到重开任务列表')

// 场景：在 popup 风险页面命中 overlayActions 时，配置了 riskyPageRecoveryTools 应允许执行而不被 Guard 拦截
let popupOverlayProfile = createProfile()
popupOverlayProfile.tools = popupOverlayProfile.tools.concat(['action.dismiss_overlay_by_ocr'])
popupOverlayProfile.guardrails.riskyPageRecoveryTools = ['action.open_alipay_ant_forest_reward', 'action.dismiss_overlay_by_ocr']
popupOverlayProfile.stages.forEach(function (stage) {
  if (stage.id === 'confirm_list' || stage.id === 'find_task' || stage.id === 'return_list' || stage.id === 'claim_reward') {
    stage.allowedTools.push('action.dismiss_overlay_by_ocr')
  }
})
popupOverlayProfile.overlayActions = [{
  id: 'test_popup_overlay',
  match: { pageTypes: ['popup'], textAny: ['立即抽奖'] },
  action: { tool: 'action.dismiss_overlay_by_ocr', arguments: { regex: '立即抽奖', reason: '解除弹窗遮挡' } }
}]
let popupOverlayCalls = []
let popupOverlayRunner = new BrowseTaskListRuleRunner({
  profile: popupOverlayProfile,
  toolRegistry: createToolRegistry(popupOverlayCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'popup', certainty: 'risk', riskLevel: 'danger', rawText: '森林寻宝 立即抽奖', visibleElements: [], actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let popupOverlayResult = popupOverlayRunner.run({ profile: popupOverlayProfile })
assertTrue(popupOverlayResult.success === true, 'popup 页面命中 overlayActions 解除遮挡后应正常结束')
assertTrue(popupOverlayCalls[0] && popupOverlayCalls[0].name === 'action.dismiss_overlay_by_ocr', 'popup 页面配置 riskyPageRecoveryTools 后应顺利执行 overlayActions')

// 场景：抽奖动画延迟导致下一轮残留“收下奖励”结果悬浮窗时，应命中兜底 overlayActions 直接关闭而不重开界面
let receiveOverlayProfile = createProfile()
receiveOverlayProfile.tools = receiveOverlayProfile.tools.concat(['action.dismiss_overlay_by_ocr'])
receiveOverlayProfile.stages.forEach(function (stage) {
  if (stage.id === 'confirm_list' || stage.id === 'find_task' || stage.id === 'return_list' || stage.id === 'claim_reward') {
    stage.allowedTools.push('action.dismiss_overlay_by_ocr')
  }
})
receiveOverlayProfile.overlayActions = [{
  id: 'dismiss_forest_treasure_lottery_result_overlay',
  match: { pageTypes: ['unknown', 'popup', 'task_list', 'reward_ready'], textAny: ['收下奖励', '开心收下', '立即收下'] },
  action: { tool: 'action.dismiss_overlay_by_ocr', arguments: { regex: '^(收下奖励|开心收下|立即收下)$', reason: '关闭抽奖结果弹窗' } }
}]
let receiveOverlayCalls = []
let receiveOverlayRunner = new BrowseTaskListRuleRunner({
  profile: receiveOverlayProfile,
  toolRegistry: createToolRegistry(receiveOverlayCalls),
  observationBuilder: createObservationBuilder([
    { pageType: 'unknown', certainty: 'unknown', riskLevel: 'safe', rawText: '恭喜获得 能量保护罩 收下奖励', visibleElements: [], actionableElements: [] },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let receiveOverlayResult = receiveOverlayRunner.run({ profile: receiveOverlayProfile })
assertTrue(receiveOverlayResult.success === true, '残留收下奖励结果弹窗解除后应继续并正常结束')
assertTrue(receiveOverlayCalls[0] && receiveOverlayCalls[0].name === 'action.dismiss_overlay_by_ocr' && receiveOverlayCalls[0].args.regex === '^(收下奖励|开心收下|立即收下)$', '应直接调用 overlayActions 点击收下奖励')
assertTrue(!receiveOverlayCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '成功点击收下奖励后不应走重开任务列表')

// 场景：点击“淘宝成就（逛一逛）”跳到白名单第三方 App（com.taobao.taobao）时，应先安全停留再切回支付宝任务列表
let taobaoProfile = createProfile()
taobaoProfile.runtimeHints.enterContentWaitMilliseconds = 3000
taobaoProfile.runtimeHints.allowedThirdPartyBrowsePackages = ['com.taobao.taobao']
taobaoProfile.runtimeHints.thirdPartyBrowseStayMilliseconds = 16000
let taobaoCalls = []
let taobaoRunner = new BrowseTaskListRuleRunner({
  profile: taobaoProfile,
  toolRegistry: createToolRegistry(taobaoCalls),
  observationBuilder: createObservationBuilder([
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [
        { type: 'task_entry', text: '逛一逛', taskTitle: '淘宝成就', taskKey: '淘宝成就', center: [1142, 1911], riskLevel: 'safe', actionability: 'direct' }
      ]
    },
    {
      pageType: 'third_party', certainty: 'risk', riskLevel: 'danger', packageName: 'com.taobao.taobao',
      decisionReason: { packageName: 'com.taobao.taobao', hits: { taskListAnchorHit: false, riskKeywordHit: false, explicitPopupPhraseHit: false, popupStructureHit: false } },
      warnings: [], actionableElements: []
    },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let taobaoResult = taobaoRunner.run({ profile: taobaoProfile })
let taobaoStayCall = taobaoCalls.filter(function (call) { return call.name === 'action.sleep' && call.args.duration === 16000 })[0]
assertTrue(taobaoResult.success === true, '白名单淘宝任务停留并切回后应正常结束')
assertTrue(!!taobaoStayCall, '跳到白名单 com.taobao.taobao 后应执行配置时长 16000ms 的安全停留')
assertTrue(taobaoCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '淘宝停留结束后应重开支付宝任务列表')

// 场景：点击任务跳到非白名单第三方 App（如 com.taobao.idlefish）时，不应停留，应立即切回支付宝任务列表
let idlefishCalls = []
let idlefishRunner = new BrowseTaskListRuleRunner({
  profile: taobaoProfile,
  toolRegistry: createToolRegistry(idlefishCalls),
  observationBuilder: createObservationBuilder([
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [
        { type: 'task_entry', text: '逛一逛', taskTitle: '闲鱼任务', taskKey: '闲鱼任务', center: [1142, 1911], riskLevel: 'safe', actionability: 'direct' }
      ]
    },
    {
      pageType: 'third_party', certainty: 'risk', riskLevel: 'danger', packageName: 'com.taobao.idlefish',
      decisionReason: { packageName: 'com.taobao.idlefish', hits: { taskListAnchorHit: false, riskKeywordHit: false } },
      warnings: [], actionableElements: []
    },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let idlefishResult = idlefishRunner.run({ profile: taobaoProfile })
assertTrue(idlefishResult.success === true, '非白名单第三方 App 切回后应正常结束')
assertTrue(!idlefishCalls.some(function (call) { return call.name === 'action.sleep' && call.args.duration === 16000 }), '非白名单第三方 App 不应执行 16000ms 停留')
assertTrue(idlefishCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '非白名单第三方 App 应立即重开支付宝任务列表')

// 场景：白名单淘宝页仅命中弱支付词（如页面文案含“支付宝”）或自带“去看看/去领取”按钮（package_conflict_with_action_target）时，仍应执行安全停留后切回
let taobaoWeakRiskCalls = []
let taobaoWeakRiskRunner = new BrowseTaskListRuleRunner({
  profile: taobaoProfile,
  toolRegistry: createToolRegistry(taobaoWeakRiskCalls),
  observationBuilder: createObservationBuilder([
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [
        { type: 'task_entry', text: '逛一逛', taskTitle: '淘宝成就', taskKey: '淘宝成就', center: [1142, 1911], riskLevel: 'safe', actionability: 'direct' }
      ]
    },
    {
      pageType: 'third_party', certainty: 'risk', riskLevel: 'danger', packageName: 'com.taobao.taobao',
      decisionReason: {
        packageName: 'com.taobao.taobao',
        hits: {
          taskListAnchorHit: false,
          riskKeywordHit: true,
          weakPaymentRiskHit: true,
          onlyWeakPaymentRiskHit: true,
          explicitPopupPhraseHit: false,
          popupStructureHit: false
        }
      },
      warnings: ['popup_risk', 'package_conflict_with_action_target'],
      actionableElements: [
        { type: 'task_entry', text: '去看看', center: [900, 1200], riskLevel: 'safe', actionability: 'direct' }
      ]
    },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let taobaoWeakRiskResult = taobaoWeakRiskRunner.run({ profile: taobaoProfile })
assertTrue(taobaoWeakRiskResult.success === true, '白名单淘宝页仅命中弱支付词或自带普通按钮时应停留并正常结束')
assertTrue(taobaoWeakRiskCalls.some(function (call) { return call.name === 'action.sleep' && call.args.duration === 16000 }), '白名单淘宝页仅命中弱支付词和 package_conflict_with_action_target 时仍应执行 16000ms 安全停留')
assertTrue(taobaoWeakRiskCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '停留结束后应切回支付宝任务列表')

// 场景：白名单淘宝页命中真实风险弹窗（如授权登录/明确弹窗短语）时，不应停留，应立即切回支付宝
let taobaoRealRiskCalls = []
let taobaoRealRiskRunner = new BrowseTaskListRuleRunner({
  profile: taobaoProfile,
  toolRegistry: createToolRegistry(taobaoRealRiskCalls),
  observationBuilder: createObservationBuilder([
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [
        { type: 'task_entry', text: '逛一逛', taskTitle: '淘宝成就', taskKey: '淘宝成就', center: [1142, 1911], riskLevel: 'safe', actionability: 'direct' }
      ]
    },
    {
      pageType: 'third_party', certainty: 'risk', riskLevel: 'danger', packageName: 'com.taobao.taobao',
      decisionReason: {
        packageName: 'com.taobao.taobao',
        hits: {
          taskListAnchorHit: false,
          riskKeywordHit: true,
          onlyWeakPaymentRiskHit: false,
          explicitPopupPhraseHit: true,
          popupStructureHit: true
        }
      },
      warnings: ['popup_risk'],
      actionableElements: []
    },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let taobaoRealRiskResult = taobaoRealRiskRunner.run({ profile: taobaoProfile })
assertTrue(taobaoRealRiskResult.success === true, '白名单淘宝页命中真实风险弹窗时应立即切回并正常结束')
assertTrue(!taobaoRealRiskCalls.some(function (call) { return call.name === 'action.sleep' && call.args.duration === 16000 }), '白名单淘宝页命中真实风险弹窗时不应执行 16000ms 停留')
assertTrue(taobaoRealRiskCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '白名单淘宝页命中真实风险弹窗时应立即重开支付宝任务列表')

// 场景：点击带进度任务后进入“下载并打开APP”引导页，应跳过停留、立即返回并在本次运行中拉黑（不再重复点击），下次新 run() 正常重新评估
let installSkipProfile = createProfile()
installSkipProfile.runtimeHints.enterContentWaitMilliseconds = 3000
installSkipProfile.runtimeHints.defaultContentBrowseTool = 'action.scroll_browse'
installSkipProfile.runtimeHints.appInstallSkipKeywords = ['下载并打开', '立即下载']
let installSkipCalls = []
let installSkipEvents = []
let installSkipRunner = new BrowseTaskListRuleRunner({
  profile: installSkipProfile,
  toolRegistry: createToolRegistry(installSkipCalls),
  controller: {
    onTaskSkipped: function (payload) { installSkipEvents.push(payload) }
  },
  observationBuilder: createObservationBuilder([
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [
        { type: 'task_entry', text: '去完成', taskTitle: '体验某新应用 (0/3)', taskKey: '体验某新应用', taskProgress: { current: 0, total: 3 }, center: [500, 600], riskLevel: 'safe', actionability: 'direct' },
        { type: 'task_entry', text: '逛一逛', taskTitle: '正常浏览任务', taskKey: '正常浏览任务', center: [500, 800], riskLevel: 'safe', actionability: 'direct' }
      ]
    },
    {
      pageType: 'unknown', certainty: 'unknown', riskLevel: 'safe',
      rawText: '下载并打开某App领大额奖励 立即下载',
      decisionReason: { packageName: 'com.eg.android.AlipayGphone', hits: { taskListAnchorHit: false } },
      actionableElements: []
    },
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [
        { type: 'task_entry', text: '去完成', taskTitle: '体验某新应用 (0/3)', taskKey: '体验某新应用', taskProgress: { current: 0, total: 3 }, center: [500, 600], riskLevel: 'safe', actionability: 'direct' },
        { type: 'task_entry', text: '逛一逛', taskTitle: '正常浏览任务', taskKey: '正常浏览任务', center: [500, 800], riskLevel: 'safe', actionability: 'direct' }
      ]
    },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let installSkipResult = installSkipRunner.run({ profile: installSkipProfile })
let installSkipTaps = installSkipCalls.filter(function (call) { return call.name === 'action.tap' })
assertTrue(installSkipResult.success === true, '下载引导页跳过并切去执行其他任务后应正常结束')
assertTrue(!installSkipCalls.some(function (call) { return call.name === 'action.scroll_browse' }), '需要下载并打开 APP 的页面不应执行停留/滑动浏览')
assertTrue(installSkipCalls.some(function (call) { return call.name === 'action.back_until' }), '需要下载并打开 APP 的页面应直接返回任务列表')
assertTrue(installSkipResult.state.sessionBlacklistedTaskKeys['体验某新应用'] === 'app_install_required', '当前运行会话应将该任务加入动态黑名单')
assertTrue(installSkipTaps.length === 2 && installSkipTaps[0].args.taskKey === '体验某新应用' && installSkipTaps[1].args.taskKey === '正常浏览任务', '即使带 0/3 进度，被本次拉黑后也应直接跳过并执行下一个任务')
assertTrue(installSkipEvents.some(function (ev) { return ev && ev.reason === 'app_install_required_session_blacklist' }), '应上报 app_install_required_session_blacklist 事件')

// 场景：下一次新 run() 启动时，上一轮的会话黑名单不持久化，应按正常逻辑重新尝试该任务
let nextRunCalls = []
let nextRunRunner = new BrowseTaskListRuleRunner({
  profile: installSkipProfile,
  toolRegistry: createToolRegistry(nextRunCalls),
  observationBuilder: createObservationBuilder([
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [
        { type: 'task_entry', text: '去完成', taskTitle: '体验某新应用 (0/3)', taskKey: '体验某新应用', taskProgress: { current: 0, total: 3 }, center: [500, 600], riskLevel: 'safe', actionability: 'direct' }
      ]
    },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let nextRunResult = nextRunRunner.run({ profile: installSkipProfile })
assertTrue(nextRunResult.success === true, '下一次启动应正常完成')
assertTrue(nextRunCalls.some(function (call) { return call.name === 'action.tap' && call.args.taskKey === '体验某新应用' }), '下一次运行会话不应继承上一轮动态黑名单，应重新按正常逻辑执行')

// 场景：跳转到应用商店包名（如 com.xiaomi.market）时，同样跳过停留、本次拉黑并重开任务列表
let marketCalls = []
let marketRunner = new BrowseTaskListRuleRunner({
  profile: installSkipProfile,
  toolRegistry: createToolRegistry(marketCalls),
  observationBuilder: createObservationBuilder([
    {
      pageType: 'task_list', certainty: 'actionable', riskLevel: 'safe',
      decisionReason: { hits: { taskListAnchorHit: true } },
      actionableElements: [
        { type: 'task_entry', text: '去完成', taskTitle: '应用商店下载任务', taskKey: '应用商店下载任务', center: [500, 600], riskLevel: 'safe', actionability: 'direct' }
      ]
    },
    {
      pageType: 'third_party', certainty: 'risk', riskLevel: 'danger', packageName: 'com.xiaomi.market',
      decisionReason: { packageName: 'com.xiaomi.market', hits: { taskListAnchorHit: false } },
      actionableElements: []
    },
    { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', decisionReason: { hits: { taskListAnchorHit: true } }, actionableElements: [] }
  ])
})
let marketResult = marketRunner.run({ profile: installSkipProfile })
assertTrue(marketResult.success === true, '跳转到应用商店后切回任务列表应正常结束')
assertTrue(marketResult.state.sessionBlacklistedTaskKeys['应用商店下载任务'] === 'app_install_required', '跳转到应用商店的任务应加入本次运行黑名单')
assertTrue(marketCalls.some(function (call) { return call.name === 'action.open_alipay_ant_forest_reward' }), '跳转到外部应用商店时应直接重开支付宝任务列表')

console.log('BrowseTaskListRuleRunner 测试通过')
