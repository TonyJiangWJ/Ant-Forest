let HybridRecoveryPolicy = require('../../lib/agent/runtime/RuntimePolicy.js').RecoveryPolicy

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let policy = new HybridRecoveryPolicy({ maxRecoveryAttempts: 2 })

let parseRecovery = policy.onParseError({ recoveryAttempts: 0 }, { error: 'bad json' })
assertTrue(parseRecovery.success === true, '解析失败第一次应可恢复')
assertTrue(parseRecovery.recoveryIntent.type === 'retry_decision', '解析失败应建议重试决策')

let lowConfidenceRecovery = policy.onLowConfidence({ recoveryAttempts: 0 }, { confidence: 0.2 })
assertTrue(lowConfidenceRecovery.action.tool === 'vision.recognize', '低置信度应刷新视觉感知')

let popupRecovery = policy.onPageRisk({ pageType: 'popup' })
assertTrue(popupRecovery.recoveryIntent.type === 'close_popup', '弹窗应触发关闭恢复')

let thirdPartyRecovery = policy.onPageRisk({ pageType: 'third_party' })
assertTrue(thirdPartyRecovery.action.tool === 'action.back_until', '第三方页默认应 back_until')

let browsePolicy = new HybridRecoveryPolicy({ maxRecoveryAttempts: 2 })
browsePolicy.configureFromProfile({ taskId: 'browse_task_list', recovery: { reopenTaskList: { tool: 'action.open_alipay_ant_forest_reward', arguments: { rewardRegex: '领奖励|领取奖励', waitAfterOpen: 3000, homeBeforeOpen: true, homeWait: 800 } } } })
let browseThirdPartyRecovery = browsePolicy.onPageRisk({ pageType: 'third_party' })
assertTrue(browseThirdPartyRecovery.action.tool === 'action.open_alipay_ant_forest_reward', 'browse_task_list 第三方页应重新打开蚂蚁森林并通过 OCR 打开领奖励')
assertTrue(browseThirdPartyRecovery.action.arguments.rewardRegex === '领奖励|领取奖励', '应透传 arguments 中的领奖励 OCR 识别规则')
assertTrue(browseThirdPartyRecovery.action.arguments.homeBeforeOpen === true, '应透传重开前回桌面开关')
assertTrue(browseThirdPartyRecovery.action.arguments.homeWait === 800, '应透传重开前回桌面等待时间')

let legacyBrowsePolicy = new HybridRecoveryPolicy({ maxRecoveryAttempts: 2 })
legacyBrowsePolicy.configureFromProfile({ taskId: 'browse_task_list', recovery: { reopenTaskList: { tool: 'action.open_alipay_ant_forest_reward', rewardRegex: '领奖励|领取奖励', waitAfterOpen: 3000, homeBeforeOpen: true, homeWait: 800 } } })
let legacyBrowseRecovery = legacyBrowsePolicy.onPageRisk({ pageType: 'third_party' })
assertTrue(legacyBrowseRecovery.action.arguments.rewardRegex === '领奖励|领取奖励', '旧 reopenTaskList 字段应保持兼容')

let customReopenPolicy = new HybridRecoveryPolicy({ maxRecoveryAttempts: 2 })
customReopenPolicy.configureFromProfile({ taskId: 'custom_task_list', recovery: { reopenTaskList: { tool: 'action.open_custom_task_list', arguments: { entryRegex: '任务中心', waitAfterOpen: 1200 } } } })
let customReopenRecovery = customReopenPolicy.onPageRisk({ pageType: 'third_party' })
assertTrue(customReopenRecovery.action.tool === 'action.open_custom_task_list', '自定义 Profile 应使用自己的重开工具')
assertTrue(customReopenRecovery.action.arguments.entryRegex === '任务中心', '自定义 Profile 应透传自己的重开参数')
assertTrue(typeof customReopenRecovery.action.arguments.rewardRegex === 'undefined', '非活力值 Profile 不应自动继承领奖励参数')

let magicSeaPolicy = new HybridRecoveryPolicy({ maxRecoveryAttempts: 2 })
magicSeaPolicy.configureFromProfile({ taskId: 'magic_sea', recovery: { reopenTaskList: { tool: 'action.open_magic_sea_task_list', arguments: { appId: '2021003115672468', rewardButtonOcrText: '奖励', taskDrawerOcrText: '做任务领奖励', drawerVerifyRetry: 3 } } } })
let magicSeaRecovery = magicSeaPolicy.onPageRisk({ pageType: 'third_party' })
assertTrue(magicSeaRecovery.action.tool === 'action.open_magic_sea_task_list', 'magic_sea 第三方页应使用神奇海洋重开工具')
assertTrue(magicSeaRecovery.action.arguments.appId === '2021003115672468', 'magic_sea 应透传 appId')
assertTrue(magicSeaRecovery.action.arguments.rewardButtonOcrText === '奖励', 'magic_sea 应透传奖励 OCR 文本')
assertTrue(magicSeaRecovery.action.arguments.taskDrawerOcrText === '做任务领奖励', 'magic_sea 应透传任务抽屉 OCR 文本')
assertTrue(typeof magicSeaRecovery.action.arguments.rewardRegex === 'undefined', 'magic_sea 不应注入活力值 rewardRegex')

let noTaskRecovery = policy.onNoTask({ consecutiveNoTask: 3, maxConsecutiveNoTask: 3 })
assertTrue(noTaskRecovery.finish.success === true, '连续无任务应成功结束')

let scrollHighRes = policy.onNoTask({ consecutiveNoTask: 1, maxConsecutiveNoTask: 3, screen: { width: 1440, height: 3200 } })
assertTrue(scrollHighRes.action.tool === 'action.swipe', '未达上限时应返回滑动动作')
assertTrue(scrollHighRes.action.arguments.start[0] === 720 && scrollHighRes.action.arguments.start[1] === 2560, '1440x3200 分辨率应按比例计算滑动起点')
assertTrue(scrollHighRes.action.arguments.end[0] === 720 && scrollHighRes.action.arguments.end[1] === 1440, '1440x3200 分辨率应按比例计算滑动终点')

let scrollCompact = policy.onNoTask({ consecutiveNoTask: 1, maxConsecutiveNoTask: 3, screen: { width: 720, height: 1600 } })
assertTrue(scrollCompact.action.arguments.start[0] === 360 && scrollCompact.action.arguments.start[1] === 1280, '720x1600 分辨率应按比例计算滑动起点')
assertTrue(scrollCompact.action.arguments.end[0] === 360 && scrollCompact.action.arguments.end[1] === 720, '720x1600 分辨率应按比例计算滑动终点')

let exceeded = policy.onParseError({ recoveryAttempts: 3 }, { error: 'bad json' })
assertTrue(exceeded.success === false, '无 reopenTaskList 配置时恢复超限应失败')

let browseParseExceeded = browsePolicy.onParseError({ recoveryAttempts: 3 }, { error: 'bad json' })
assertTrue(browseParseExceeded.success === true, '配置 reopenTaskList 后解析失败超限应重开任务界面')
assertTrue(browseParseExceeded.action.tool === 'action.open_alipay_ant_forest_reward', '解析失败超限应调用重开任务工具')
assertTrue(browseParseExceeded.resetRecoveryAttempts === true && browseParseExceeded.resetVerifyAttempts === true, '重开任务恢复应重置恢复与验证计数')
assertTrue(browseParseExceeded.nextStage === 'confirm_list', '重开任务恢复应切回确认列表阶段')

let browseLowConfidenceExceeded = browsePolicy.onLowConfidence({ recoveryAttempts: 3 }, { confidence: 0.1 })
assertTrue(browseLowConfidenceExceeded.action.tool === 'action.open_alipay_ant_forest_reward', '低置信度超限应重开任务界面')

let browseToolFailureExceeded = browsePolicy.onToolFailure({ recoveryAttempts: 3 }, { error: 'tap failed' })
assertTrue(browseToolFailureExceeded.action.tool === 'action.open_alipay_ant_forest_reward', '工具失败超限应重开任务界面')

let browseGuardExceeded = browsePolicy.onGuardRejected({ recoveryAttempts: 3 }, { reason: 'same coordinate' })
assertTrue(browseGuardExceeded.action.tool === 'action.open_alipay_ant_forest_reward', 'Guard 拒绝超限应复用重开任务恢复')
assertTrue(browseGuardExceeded.resetVerifyAttempts === true, 'Guard 拒绝超限重开也应重置验证计数')

let browsePopupExceeded = browsePolicy.onPageRisk({ pageType: 'popup' }, { recoveryAttempts: 3 })
assertTrue(browsePopupExceeded.action.tool === 'action.open_alipay_ant_forest_reward', '弹窗恢复超限应升级为重开任务界面')

// 顺序 Profile 重置不能继承上一任务上限或重开入口；显式构造默认值仍属于实例。
let reused = HybridRecoveryPolicy.fromProfile({
  guardrails: { maxRecoveryAttempts: 8 },
  recovery: { reopenTaskList: { tool: 'action.open_custom' } }
})
reused.reset({})
assertTrue(reused.maxRecoveryAttempts === 3 && reused.reopenTaskList === null, 'reset 应完整恢复默认策略')
assertTrue(reused.isExceeded({ recoveryAttempts: 3 }) === false, '恢复次数恰好等于上限仍可恢复')
assertTrue(reused.isExceeded({ recoveryAttempts: 4 }) === true, '默认上限恢复后应拒绝第四次恢复')
reused.configureFromProfile({ guardrails: { maxRecoveryAttempts: 0 } })
assertTrue(reused.isExceeded({ recoveryAttempts: 1 }), '数值零是有效恢复上限')
reused.configureFromProfile({})
assertTrue(reused.maxRecoveryAttempts === 3, '现有 configure 入口也必须完整重置')
let configured = new HybridRecoveryPolicy({ maxRecoveryAttempts: 2 })
configured.reset({ guardrails: { maxRecoveryAttempts: 8 } })
configured.reset()
assertTrue(configured.maxRecoveryAttempts === 2, '缺省 Profile 应恢复构造时明确的实例默认上限')
assertTrue(reused.maxRecoveryAttempts === 3, '不同实例的恢复默认值不得互相污染')
assertTrue(configured.isExceeded({ recoveryAttempts: 1, maxRecoveryAttempts: 0 }), 'state 的数值零仍覆盖实例上限')
assertTrue(new HybridRecoveryPolicy({
  maxRecoveryAttempts: 2, profile: { guardrails: { maxRecoveryAttempts: 8 } }
}).maxRecoveryAttempts === 2, '构造显式上限优先级保持不变')

console.log('HybridRecoveryPolicy 测试通过')
