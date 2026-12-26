let BrowseTaskListRuleRunner = require('../../lib/agent/rule/BrowseTaskList.js').Runner

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function createProfile (reopenTool) {
  reopenTool = reopenTool || 'action.open_alipay_ant_forest_reward'
  return {
    taskId: reopenTool === 'action.open_magic_sea_task_list' ? 'magic_sea' : 'browse_task_list',
    tools: ['state.observe', 'action.back', reopenTool],
    stages: [
      { id: 'confirm_list', allowedTools: ['state.observe', 'action.back', reopenTool] },
      { id: 'return_list', allowedTools: ['state.observe', 'action.back', reopenTool] },
      { id: 'enter_content', allowedTools: ['state.observe', 'action.back', reopenTool] }
    ],
    recovery: {
      reopenTaskList: {
        tool: reopenTool,
        arguments: { retry: 1 }
      }
    },
    runtimeHints: {
      maxUnknownBackAttempts: 1
    }
  }
}

function createState (stageId) {
  return {
    stageId: stageId,
    recoveryAttempts: 0,
    returnListVerifyAttempts: 0,
    taskListVerifyAttempts: 0,
    consecutiveUnknownPage: 0,
    unknownBackAttempts: 0,
    maxUnknownBackAttempts: 1,
    actions: [],
    failures: []
  }
}

function createRunner (profile, calls, observationBuilder) {
  return new BrowseTaskListRuleRunner({
    profile: profile,
    toolRegistry: {
      invoke: function (name, args) {
        calls.push({ name: name, args: args || {} })
        return { success: true, data: {}, error: '', cost: 0 }
      }
    },
    observationBuilder: observationBuilder
  })
}

let returnListCalls = []
let returnListProfile = createProfile('action.open_alipay_ant_forest_reward')
let returnListRunner = createRunner(returnListProfile, returnListCalls)
let returnListState = createState('return_list')
returnListRunner.handleUnknownPage(returnListState, { pageType: 'unknown', certainty: 'unknown', riskLevel: 'safe' })
assertTrue(returnListCalls.length === 1, 'return_list unknown 应只执行一次恢复动作')
assertTrue(returnListCalls[0].name === 'action.open_alipay_ant_forest_reward', 'return_list unknown 应直接重开活力值任务列表')
assertTrue(returnListState.stageId === 'confirm_list', '重开任务列表后应切回 confirm_list')
assertTrue(!returnListCalls.some(function (call) { return call.name === 'action.back' }), 'return_list unknown 不应继续 action.back')

let firstUnknownCalls = []
let firstUnknownProfile = createProfile('action.open_alipay_ant_forest_reward')
let firstUnknownRunner = createRunner(firstUnknownProfile, firstUnknownCalls)
let firstUnknownState = createState('enter_content')
firstUnknownRunner.handleUnknownPage(firstUnknownState, { pageType: 'unknown', certainty: 'unknown', riskLevel: 'safe' })
assertTrue(firstUnknownCalls.length === 1 && firstUnknownCalls[0].name === 'action.back', '非 return_list 首次 unknown 应允许一次轻量返回')
assertTrue(firstUnknownState.stageId === 'return_list', '轻量返回后应进入 return_list')
assertTrue(firstUnknownState.unknownBackAttempts === 1, '轻量返回后应记录 unknown back 次数')

firstUnknownRunner.handleUnknownPage(firstUnknownState, { pageType: 'unknown', certainty: 'unknown', riskLevel: 'safe' })
assertTrue(firstUnknownCalls[firstUnknownCalls.length - 1].name === 'action.open_alipay_ant_forest_reward', '二次 unknown 应重开活力值任务列表')
assertTrue(firstUnknownState.stageId === 'confirm_list', '二次 unknown 重开后应切回 confirm_list')

let magicSeaCalls = []
let magicSeaProfile = createProfile('action.open_magic_sea_task_list')
let magicSeaRunner = createRunner(magicSeaProfile, magicSeaCalls)
let magicSeaState = createState('return_list')
magicSeaRunner.handleUnknownPage(magicSeaState, { pageType: 'unknown', certainty: 'unknown', riskLevel: 'safe' })
assertTrue(magicSeaCalls.length === 1 && magicSeaCalls[0].name === 'action.open_magic_sea_task_list', '神奇海洋 return_list unknown 应使用 Profile 配置的重开工具')

let resetCalls = []
let resetProfile = createProfile('action.open_alipay_ant_forest_reward')
let resetRunner = createRunner(resetProfile, resetCalls, {
  observe: function () {
    return { perception: { pageType: 'all_done', certainty: 'deterministic', riskLevel: 'safe', actionableElements: [] } }
  }
})
let resetState = createState('confirm_list')
resetState.consecutiveUnknownPage = 2
resetState.unknownBackAttempts = 1
resetRunner.step({ profile: resetProfile }, resetState)
assertTrue(resetState.consecutiveUnknownPage === 0 && resetState.unknownBackAttempts === 0, '识别到非 unknown 页面后应清空 unknown 计数')

console.log('规则浏览未知页面恢复策略测试通过')
