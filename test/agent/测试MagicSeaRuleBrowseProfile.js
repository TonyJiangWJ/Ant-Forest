let profile = require('../../config_data/agent_profiles/magic_sea.json')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

assertTrue(profile.taskId === 'magic_sea', 'magic_sea Profile taskId 应为 magic_sea')
assertTrue(profile.name && profile.name.indexOf('神奇海洋') >= 0, 'Profile 名称应包含神奇海洋')
assertTrue(profile.runtime && profile.runtime.mode === 'hybrid', 'magic_sea 应使用 hybrid runtime')
assertTrue(profile.observe && profile.observe.includeAccessibility === true, 'magic_sea 应启用无障碍观察')
assertTrue(profile.observe && profile.observe.includeOcr === true, 'magic_sea 应保留 OCR 观察')
assertTrue(profile.observe && profile.observe.includeVision === false, 'magic_sea 默认不启用视觉观察')
assertTrue(Array.isArray(profile.tools), 'magic_sea 应声明 tools')
assertTrue(profile.tools.indexOf('action.open_magic_sea_task_list') >= 0, 'magic_sea 应授权打开神奇海洋任务列表工具')
assertTrue(profile.tools.indexOf('action.claim_magic_sea_reward') >= 0, 'magic_sea 应授权神奇海洋领取工具')
assertTrue(profile.tools.indexOf('action.scroll_browse') >= 0, 'magic_sea 应授权通用滑动浏览工具')
assertTrue(profile.tools.indexOf('action.open_alipay_ant_forest_reward') < 0, 'magic_sea 不应授权活力值打开工具')
assertTrue(profile.tools.indexOf('ocr.recognize') >= 0, 'magic_sea 应授权 OCR')

let localRules = profile.perception && profile.perception.localRules || {}
assertTrue(localRules.rewardKeywords && localRules.rewardKeywords.indexOf('立即领取') >= 0, '应配置立即领取奖励关键词')
assertTrue(localRules.taskEntryKeywords && localRules.taskEntryKeywords.indexOf('去看看') >= 0, '应配置去看看任务入口')
assertTrue(localRules.taskEntryKeywords && localRules.taskEntryKeywords.indexOf('去逛逛') >= 0, '应配置去逛逛任务入口')
assertTrue(localRules.safeCloseKeywords && localRules.safeCloseKeywords.indexOf('收下') >= 0, '应配置收下为安全关闭词')
assertTrue(localRules.taskListAnchorKeywords && localRules.taskListAnchorKeywords.indexOf('做任务领奖励') >= 0, '应配置任务抽屉强锚点做任务领奖励')
assertTrue(localRules.taskListAnchorKeywords.indexOf('神奇海洋') < 0, '任务列表锚点不应只使用神奇海洋首页标题，避免误判已打开任务抽屉')

assertTrue(profile.rewardAction && profile.rewardAction.tool === 'action.claim_magic_sea_reward', '应通过 rewardAction 配置神奇海洋领取工具')
assertTrue(profile.rewardAction.arguments && profile.rewardAction.arguments.claimText === '立即领取', 'rewardAction 应配置领取按钮文本')
assertTrue(profile.rewardAction.arguments && profile.rewardAction.arguments.confirmText === '收下', 'rewardAction 应配置收下确认文本')
assertTrue(profile.recovery && profile.recovery.reopenTaskList && profile.recovery.reopenTaskList.tool === 'action.open_magic_sea_task_list', '应配置神奇海洋重开工具')
assertTrue(profile.recovery.reopenTaskList.arguments.appId === '2021003115672468', '重开工具应配置神奇海洋 appId')
assertTrue(profile.recovery.reopenTaskList.arguments.rewardButtonOcrText === '奖励', '重开工具应配置奖励 OCR 文本')
assertTrue(Array.isArray(profile.recovery.reopenTaskList.arguments.rewardButtonRegion) && profile.recovery.reopenTaskList.arguments.rewardButtonRegion.length === 4, '重开工具应限制奖励 OCR 到右下角区域')
assertTrue(profile.recovery.reopenTaskList.arguments.seaInfoText === '神奇海洋', '重开工具应校验进入神奇海洋')
assertTrue(profile.recovery.reopenTaskList.arguments.taskDrawerOcrText === '做任务领奖励', '重开工具应配置任务抽屉 OCR 文本')
assertTrue(profile.recovery.reopenTaskList.arguments.waitBeforeRewardOcr === 1000, '重开工具应配置神奇海洋检测后再等待 1000ms 才 OCR 奖励')
assertTrue(typeof profile.recovery.reopenTaskList.arguments.rewardRegex === 'undefined', 'magic_sea 不应残留活力值 rewardRegex')
assertTrue(profile.guardrails && profile.guardrails.riskyPageRecoveryTools.indexOf('action.open_magic_sea_task_list') >= 0, '风险页应显式授权神奇海洋重开工具')

let claimStage = profile.stages.filter(function (stage) { return stage.id === 'claim_reward' })[0]
assertTrue(claimStage && claimStage.allowedTools.indexOf('action.claim_magic_sea_reward') >= 0, 'claim_reward 阶段应授权神奇海洋领取工具')
let returnStage = profile.stages.filter(function (stage) { return stage.id === 'return_list' })[0]
assertTrue(returnStage && returnStage.allowedTools.indexOf('action.open_magic_sea_task_list') >= 0, 'return_list 阶段应授权神奇海洋重开工具')
let waitContentStage = profile.stages.filter(function (stage) { return stage.id === 'wait_content' })[0]
assertTrue(waitContentStage && waitContentStage.allowedTools.indexOf('action.scroll_browse') >= 0, 'wait_content 阶段应授权滑动浏览工具')

assertTrue(Array.isArray(profile.contentActions) && profile.contentActions.length > 0, 'magic_sea 应配置内容页特化动作')
let scrollBrowseAction = profile.contentActions.filter(function (action) { return action && action.id === 'magic_sea_scroll_browse_puzzle' })[0]
assertTrue(scrollBrowseAction, '应配置滑动浏览得拼图特化动作')
assertTrue(scrollBrowseAction.match && scrollBrowseAction.match.pageTypes && scrollBrowseAction.match.pageTypes.indexOf('content_page') >= 0, '特化动作应只匹配内容页')
assertTrue(scrollBrowseAction.match.textAny && scrollBrowseAction.match.textAny.indexOf('滑动浏览得拼图') >= 0, '特化动作应通过滑动浏览得拼图无障碍文本匹配')
assertTrue(scrollBrowseAction.action && scrollBrowseAction.action.tool === 'action.scroll_browse', '特化动作应调用通用滑动浏览工具')
assertTrue(scrollBrowseAction.action.arguments && scrollBrowseAction.action.arguments.duration === 15000, '滑动浏览应持续 15000ms')
assertTrue(profile.tools.indexOf(scrollBrowseAction.action.tool) >= 0, 'contentActions 使用的工具必须在 Profile tools 中授权')
assertTrue(waitContentStage.allowedTools.indexOf(scrollBrowseAction.action.tool) >= 0, 'contentActions 使用的工具必须在 wait_content 阶段授权')

console.log('MagicSeaRuleBrowseProfile 测试通过')
