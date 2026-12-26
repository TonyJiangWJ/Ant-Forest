let HybridActionGuard = require('../../lib/agent/runtime/ActionGuard.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let guard = new HybridActionGuard()
let context = {
  profile: { tools: ['action.tap', 'action.back'] },
  stage: { id: 'find_task', allowedTools: ['action.tap'] },
  screen: { width: 1080, height: 1920 },
  memorySummary: { actions: [] },
  guardrails: { maxSameCoordinateRepeats: 2 }
}

let allowTap = guard.validate({ tool: 'action.tap', arguments: { x: 100, y: 200 } }, context)
assertTrue(allowTap.allowed === true, '合法点击应通过')

let deniedTool = guard.validate({ tool: 'action.swipe', arguments: { start: [1, 2], end: [3, 4] } }, context)
assertTrue(deniedTool.allowed === false && deniedTool.risk === 'tool_not_authorized', '未授权工具应拒绝')

let deniedStage = guard.validate({ tool: 'action.back', arguments: {} }, context)
assertTrue(deniedStage.allowed === false && deniedStage.risk === 'stage_tool_denied', '阶段不允许工具应拒绝')

let deniedBounds = guard.validate({ tool: 'action.tap', arguments: { x: 2000, y: 100, reason: '进入浏览任务' } }, context)
assertTrue(deniedBounds.allowed === false && deniedBounds.risk === 'coordinate_out_of_bounds', '越界坐标应拒绝')
assertTrue(deniedBounds.diagnostics && deniedBounds.diagnostics.x === 2000 && deniedBounds.diagnostics.y === 100, '越界诊断应包含实际坐标')
assertTrue(deniedBounds.diagnostics.actionTool === 'action.tap', '越界诊断应包含动作工具名')
assertTrue(deniedBounds.diagnostics.arguments && deniedBounds.diagnostics.arguments.reason === '进入浏览任务', '越界诊断应包含动作参数')
assertTrue(deniedBounds.diagnostics.tapBounds && deniedBounds.diagnostics.tapBounds.maxX === 1080 && deniedBounds.diagnostics.tapBounds.maxY === 1920, '越界诊断应包含允许范围')
assertTrue(deniedBounds.diagnostics.screen && deniedBounds.diagnostics.screen.width === 1080 && deniedBounds.diagnostics.screen.height === 1920, '越界诊断应包含屏幕信息')

let repeatContext = {
  profile: context.profile,
  stage: context.stage,
  screen: context.screen,
  guardrails: { maxSameCoordinateRepeats: 2 },
  memorySummary: {
    actions: [
      { action: { tool: 'action.tap', arguments: { x: 100, y: 200 } } },
      { action: { tool: 'action.tap', arguments: { x: 100, y: 200 } } }
    ]
  }
}
let deniedRepeat = guard.validate({ tool: 'action.tap', arguments: { x: 100, y: 200 } }, repeatContext)
assertTrue(deniedRepeat.allowed === false && deniedRepeat.risk === 'same_coordinate_repeated', '重复点击同坐标应拒绝')

let tapBoundsContext = {
  profile: { tools: ['action.tap'] },
  stage: { id: 'find_task', allowedTools: ['action.tap'] },
  screen: { width: 1080, height: 1920 },
  guardrails: { tapBounds: { minX: 10, minY: 20, maxX: 300, maxY: 400, maxXFromScreen: false, maxYFromScreen: false } },
  memorySummary: { actions: [] }
}
let deniedTapBounds = guard.validate({ tool: 'action.tap', arguments: { x: 5, y: 30 } }, tapBoundsContext)
assertTrue(deniedTapBounds.allowed === false && deniedTapBounds.risk === 'coordinate_out_of_bounds', 'tapBounds 之外坐标应拒绝')

let riskyContext = {
  profile: { tools: ['action.tap', 'action.back'] },
  stage: { id: 'find_task', allowedTools: ['action.tap', 'action.back'] },
  screen: context.screen,
  guardrails: {},
  perception: { pageType: 'third_party' },
  memorySummary: { actions: [] }
}
let deniedRiskyTap = guard.validate({ tool: 'action.tap', arguments: { x: 100, y: 100 } }, riskyContext)
assertTrue(deniedRiskyTap.allowed === false && deniedRiskyTap.risk === 'risky_page_action_denied', '第三方页应拒绝点击')
let allowRiskyBack = guard.validate({ tool: 'action.back', arguments: {} }, riskyContext)
assertTrue(allowRiskyBack.allowed === true, '第三方页应允许返回')
let deniedRiskyReopenByDefault = guard.validate({ tool: 'action.open_alipay_ant_forest_reward', arguments: { rewardRegex: '领奖励|领取奖励' } }, {
  profile: { tools: ['action.open_alipay_ant_forest_reward'] },
  stage: { id: 'return_list', allowedTools: ['action.open_alipay_ant_forest_reward'] },
  screen: context.screen,
  guardrails: {},
  perception: { pageType: 'third_party' },
  memorySummary: { actions: [] }
})
assertTrue(deniedRiskyReopenByDefault.allowed === false && deniedRiskyReopenByDefault.risk === 'risky_page_action_denied', '第三方页默认不应允许活力值专属重开工具')
assertTrue(String(deniedRiskyReopenByDefault.reason || '').indexOf('蚂蚁森林') < 0, '风险页拒绝文案不应写死蚂蚁森林')
let deniedContextOnlyRiskyReopen = guard.validate({ tool: 'action.open_alipay_ant_forest_reward', arguments: { rewardRegex: '领奖励|领取奖励' } }, {
  profile: { tools: ['action.open_alipay_ant_forest_reward'] },
  stage: { id: 'return_list', allowedTools: ['action.open_alipay_ant_forest_reward'] },
  screen: context.screen,
  guardrails: { riskyPageRecoveryTools: ['action.open_alipay_ant_forest_reward'] },
  perception: { pageType: 'third_party' },
  memorySummary: { actions: [] }
})
assertTrue(deniedContextOnlyRiskyReopen.allowed === false && deniedContextOnlyRiskyReopen.risk === 'risky_page_action_denied', '仅 context.guardrails 授权不应允许风险页专属恢复工具')
let allowRiskyReopen = guard.validate({ tool: 'action.open_alipay_ant_forest_reward', arguments: { rewardRegex: '领奖励|领取奖励' } }, {
  profile: { tools: ['action.open_alipay_ant_forest_reward'], guardrails: { riskyPageRecoveryTools: ['action.open_alipay_ant_forest_reward'] } },
  stage: { id: 'return_list', allowedTools: ['action.open_alipay_ant_forest_reward'] },
  screen: context.screen,
  guardrails: {},
  perception: { pageType: 'third_party' },
  memorySummary: { actions: [] }
})
assertTrue(allowRiskyReopen.allowed === true, '第三方页仅在 Profile 显式授权后允许专属重开工具')
let magicSeaClaimAllowed = guard.validate({ tool: 'action.claim_magic_sea_reward', arguments: { claimText: '立即领取', confirmText: '收下' } }, {
  profile: { tools: ['action.claim_magic_sea_reward'] },
  stage: { id: 'claim_reward', allowedTools: ['action.claim_magic_sea_reward'] },
  screen: context.screen,
  guardrails: {},
  perception: { pageType: 'reward_ready' },
  memorySummary: { actions: [] }
})
assertTrue(magicSeaClaimAllowed.allowed === true, 'claim_reward 阶段应允许 Profile 授权的神奇海洋领取工具')
let magicSeaShouldNotUseAntForest = guard.validate({ tool: 'action.open_alipay_ant_forest_reward', arguments: {} }, {
  profile: { tools: ['action.open_magic_sea_task_list'], guardrails: { riskyPageRecoveryTools: ['action.open_magic_sea_task_list'] } },
  stage: { id: 'return_list', allowedTools: ['action.open_magic_sea_task_list'] },
  screen: context.screen,
  guardrails: {},
  perception: { pageType: 'third_party' },
  memorySummary: { actions: [] }
})
assertTrue(magicSeaShouldNotUseAntForest.allowed === false && magicSeaShouldNotUseAntForest.risk === 'tool_not_authorized', 'magic_sea 不应默认允许活力值重开工具')
let magicSeaRiskyReopen = guard.validate({ tool: 'action.open_magic_sea_task_list', arguments: { appId: '2021003115672468' } }, {
  profile: { tools: ['action.open_magic_sea_task_list'], guardrails: { riskyPageRecoveryTools: ['action.open_magic_sea_task_list'] } },
  stage: { id: 'return_list', allowedTools: ['action.open_magic_sea_task_list'] },
  screen: context.screen,
  guardrails: {},
  perception: { pageType: 'third_party' },
  memorySummary: { actions: [] }
})
assertTrue(magicSeaRiskyReopen.allowed === true, 'magic_sea 风险页应允许 Profile 显式授权的重开工具')

let localRiskContext = {
  profile: { tools: ['action.tap', 'action.back'] },
  stage: { id: 'find_task', allowedTools: ['action.tap', 'action.back'] },
  screen: context.screen,
  guardrails: {},
  perception: { source: 'local', pageType: 'task_list', certainty: 'risk', riskLevel: 'danger' },
  memorySummary: { actions: [] }
}
let deniedLocalRiskTap = guard.validate({ tool: 'action.tap', arguments: { x: 100, y: 100 } }, localRiskContext)
assertTrue(deniedLocalRiskTap.allowed === false && deniedLocalRiskTap.risk === 'risky_page_action_denied', '本地 risk/danger 应拒绝点击')
let allowLocalRiskBack = guard.validate({ tool: 'action.back', arguments: {} }, localRiskContext)
assertTrue(allowLocalRiskBack.allowed === true, '本地 risk/danger 应允许返回')

let forbiddenContext = {
  profile: { tools: ['action.tap'] },
  stage: { id: 'find_task', allowedTools: ['action.tap'] },
  screen: context.screen,
  guardrails: { forbidden: ['不要点击支付、授权登录、安装、允许、同意协议'] },
  memorySummary: { actions: [] }
}
let deniedForbidden = guard.validate({ tool: 'action.tap', arguments: { x: 100, y: 100, targetText: '允许' } }, forbiddenContext)
assertTrue(deniedForbidden.allowed === false && deniedForbidden.risk === 'forbidden_action', '命中 forbidden 关键词应拒绝')

console.log('HybridActionGuard 测试通过')
