let LocalPagePerceptionBuilder = require('../../lib/agent/perception/LocalPerception.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function assertNoLocalConfidence (perception, message) {
  assertTrue(typeof perception.confidence === 'undefined', message + '：页面级不应输出 confidence')
  ;(perception.visibleElements || []).forEach(function (element) {
    assertTrue(typeof element.confidence === 'undefined', message + '：元素级不应输出 confidence')
  })
  ;(perception.actionableElements || []).forEach(function (element) {
    assertTrue(typeof element.confidence === 'undefined', message + '：可执行元素不应输出 confidence')
  })
}

function createBuilder () {
  return new LocalPagePerceptionBuilder()
}

let profile = {
  taskId: 'browse_task_list',
  perception: {
    localRules: {
      rewardKeywords: ['领取', '领取奖励'],
      taskEntryKeywords: ['看一看', '浏览', '去完成', '去看看'],
      doneKeywords: ['全部完成', '暂无任务'],
      contentKeywords: ['继续浏览', '倒计时'],
      popupRiskKeywords: ['授权', '允许', '支付', '打开', '授权登录', '同意协议', '打开外部应用'],
      safeCloseKeywords: ['关闭', '取消'],
      taskListAnchorKeywords: ['我的活力值', '限时挑战'],
      taskTitleBlacklistKeywords: ['蚂蚁阿福', '看病保障', '旧衣回收'],
      taskListAnchorMatchMode: 'all',
      thirdPartyPackagePolicy: 'non_alipay_as_third_party'
    }
  }
}

let rewardResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '领取奖励', bounds: { left: 100, top: 200, right: 300, bottom: 260 }, clickable: true }] } },
    ocr: { results: [] }
  }
})
assertTrue(rewardResult.source === 'local', '本地感知 source 应为 local')
assertTrue(rewardResult.pageType === 'reward_ready', '奖励按钮应识别为 reward_ready')
assertTrue(rewardResult.certainty === 'actionable', '奖励按钮应输出 actionable 确定性')
assertTrue(rewardResult.riskLevel === 'safe', '奖励按钮风险应为 safe')
assertTrue(rewardResult.status === 'local_ok', '奖励按钮状态应为 local_ok')
assertTrue(Array.isArray(rewardResult.evidence) && rewardResult.evidence.some(function (item) { return item.field === 'rewardKeywords' && item.keyword === '领取' }), '奖励按钮应输出关键词证据')
assertTrue(rewardResult.visibleElements[0].type === 'reward_button', '应输出奖励按钮元素')
assertTrue(rewardResult.visibleElements[0].actionability === 'direct', '有坐标奖励按钮应可直接执行')
assertTrue(rewardResult.actionableElements.length === 1, '奖励按钮应进入 actionableElements')
assertTrue(rewardResult.visibleElements[0].center[0] === 200 && rewardResult.visibleElements[0].center[1] === 230, '应从 bounds 计算 center')
assertNoLocalConfidence(rewardResult, '奖励按钮')

let taskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '去完成', bounds: { left: 10, top: 20, right: 110, bottom: 80 }, clickable: true }] } },
    ocr: { results: [] }
  }
})
assertTrue(taskResult.pageType === 'task_list', '任务入口应识别为 task_list')
assertTrue(taskResult.certainty === 'actionable', '任务入口应输出 actionable')
assertTrue(taskResult.visibleElements[0].type === 'task_entry', '应输出任务入口元素')
assertTrue(typeof taskResult.visibleElements[0].taskTitle === 'undefined' || taskResult.visibleElements[0].taskTitle === '', '无前置标题时不应生成任务标题')
assertTrue(taskResult.actionableElements[0].center[0] === 60 && taskResult.actionableElements[0].center[1] === 50, '任务入口应有 center')
assertNoLocalConfidence(taskResult, '任务入口')

let titledTaskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [
      { text: '浏览指定页面得活力值', bounds: { left: 20, top: 120, right: 420, bottom: 170 }, clickable: false },
      { text: '去完成', bounds: { left: 460, top: 120, right: 620, bottom: 180 }, clickable: true }
    ] } },
    ocr: { results: [] }
  }
})
assertTrue(titledTaskResult.pageType === 'task_list', '带标题任务入口应识别为 task_list')
assertTrue(titledTaskResult.visibleElements[0].taskTitle === '浏览指定页面得活力值', '任务入口应绑定前一个控件作为任务标题')
assertTrue(titledTaskResult.visibleElements[0].taskKey === '浏览指定页面得活力值', '任务入口应基于标题生成 taskKey')
assertTrue(titledTaskResult.actionableElements[0].taskTitle === '浏览指定页面得活力值', 'actionableElements 应保留任务标题')
assertTrue(titledTaskResult.decisionReason.taskEntries[0].taskTitle === '浏览指定页面得活力值', '判定原因应输出任务标题摘要')
assertNoLocalConfidence(titledTaskResult, '带标题任务入口')

let filteredTitleTaskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [
      { text: '我的活力值', bounds: { left: 20, top: 120, right: 420, bottom: 170 }, clickable: false },
      { text: '去完成', bounds: { left: 460, top: 120, right: 620, bottom: 180 }, clickable: true }
    ] } },
    ocr: { results: [] }
  }
})
assertTrue(!filteredTitleTaskResult.visibleElements[0].taskTitle, '前一个控件是任务列表锚点时不应作为任务标题')
assertTrue(!filteredTitleTaskResult.visibleElements[0].taskKey, '无有效标题时不应生成强去重 taskKey')
assertNoLocalConfidence(filteredTitleTaskResult, '过滤无效任务标题')

let accessibilityOcrTitleTaskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [
      { text: '旧控件标题', bounds: { left: 20, top: 300, right: 360, bottom: 350 }, clickable: false },
      { text: '去完成', bounds: { left: 760, top: 300, right: 940, bottom: 370 }, clickable: true }
    ] } },
    ocr: { results: [
      { text: '逛指定小程序得活力值', bounds: { left: 80, top: 305, right: 520, bottom: 360 } },
      { text: '去完成', bounds: { left: 770, top: 310, right: 930, bottom: 365 } }
    ] }
  }
})
assertTrue(accessibilityOcrTitleTaskResult.visibleElements[0].taskTitle === '逛指定小程序得活力值', '无障碍入口应优先使用入口附近 OCR 标题')
assertTrue(accessibilityOcrTitleTaskResult.visibleElements[0].taskKey === '逛指定小程序得活力值', 'OCR 标题应生成强 taskKey')
assertTrue(accessibilityOcrTitleTaskResult.visibleElements[0].taskTitleSource === 'ocr_nearby', '无障碍入口 OCR 标题应标记来源')
assertTrue(accessibilityOcrTitleTaskResult.visibleElements[0].taskTitleBounds.left === 80, 'OCR 标题应保留 bounds')
assertTrue(accessibilityOcrTitleTaskResult.decisionReason.taskEntries[0].taskTitleSource === 'ocr_nearby', '判定摘要应输出任务标题来源')
assertNoLocalConfidence(accessibilityOcrTitleTaskResult, '无障碍入口 OCR 标题')

let ocrNearbyTitleTaskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { results: [
      { text: '浏览页面15秒得活力值', bounds: { left: 70, top: 420, right: 520, bottom: 480 } },
      { text: '去完成', bounds: { left: 760, top: 410, right: 940, bottom: 485 } }
    ] }
  }
})
assertTrue(ocrNearbyTitleTaskResult.pageType === 'task_list', 'OCR 标题和入口应识别为任务列表')
assertTrue(ocrNearbyTitleTaskResult.visibleElements[0].source === 'ocr', 'OCR 入口应保持 OCR 来源')
assertTrue(ocrNearbyTitleTaskResult.visibleElements[0].taskTitle === '浏览页面15秒得活力值', 'OCR 入口应使用同行左侧 OCR 标题')
assertTrue(ocrNearbyTitleTaskResult.visibleElements[0].taskKey === '浏览页面15秒得活力值', 'OCR 入口标题应生成强 taskKey')
assertTrue(ocrNearbyTitleTaskResult.visibleElements[0].taskTitleSource === 'ocr_nearby', 'OCR 入口标题应标记来源')
assertNoLocalConfidence(ocrNearbyTitleTaskResult, 'OCR 入口附近标题')

let blacklistTitleTaskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { results: [
      { text: '蚂蚁阿福任务得活力值', bounds: { left: 70, top: 500, right: 520, bottom: 560 } },
      { text: '去完成', bounds: { left: 760, top: 490, right: 940, bottom: 565 } }
    ] }
  }
})
assertTrue(blacklistTitleTaskResult.visibleElements[0].taskTitle === '蚂蚁阿福任务得活力值', '黑名单任务仍应保留识别到的任务标题')
assertTrue(blacklistTitleTaskResult.visibleElements[0].ignored === true, '标题命中黑名单时应标记忽略')
assertTrue(blacklistTitleTaskResult.visibleElements[0].ignoreReason === 'task_title_blacklist', '标题黑名单应输出忽略原因')
assertTrue(blacklistTitleTaskResult.visibleElements[0].blacklistKeyword === '蚂蚁阿福', '标题黑名单应输出命中的关键字')
assertTrue(blacklistTitleTaskResult.actionableElements.length === 0, '标题命中黑名单的任务不应进入 actionableElements')
assertTrue(blacklistTitleTaskResult.decisionReason.taskEntries[0].ignored === true, '判定摘要应输出忽略标记')
assertNoLocalConfidence(blacklistTitleTaskResult, '任务标题黑名单')

let customProfileWithoutBuiltinBlacklist = JSON.parse(JSON.stringify(profile))
customProfileWithoutBuiltinBlacklist.taskId = 'custom_task_list'
customProfileWithoutBuiltinBlacklist.perception.localRules.taskTitleBlacklistKeywords = []
let customBlacklistResult = createBuilder().build(customProfileWithoutBuiltinBlacklist, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { results: [
      { text: '蚂蚁阿福任务得活力值', bounds: { left: 70, top: 500, right: 520, bottom: 560 } },
      { text: '去完成', bounds: { left: 760, top: 490, right: 940, bottom: 565 } }
    ] }
  }
})
assertTrue(customBlacklistResult.visibleElements[0].ignored !== true, '非活力值 Profile 不应继承活力值任务标题黑名单')
assertTrue(customBlacklistResult.actionableElements.length === 1, '替换 Profile 未配置黑名单时应允许点击同名任务')

let ocrButtonOnlyTaskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { results: [{ text: '去完成', bounds: { left: 760, top: 520, right: 940, bottom: 590 } }] }
  }
})
assertTrue(!ocrButtonOnlyTaskResult.visibleElements[0].taskTitle, '只有按钮词时不应把按钮词作为任务标题')
assertTrue(!ocrButtonOnlyTaskResult.visibleElements[0].taskKey, '只有按钮词时不应生成强 taskKey')
assertTrue(!!ocrButtonOnlyTaskResult.visibleElements[0].weakTaskKey, '只有按钮词时应生成弱 task key 防止短周期重复')
assertTrue(ocrButtonOnlyTaskResult.visibleElements[0].taskTitleSource === 'weak_fallback', '弱 key 应标记来源')
assertNoLocalConfidence(ocrButtonOnlyTaskResult, 'OCR 按钮词弱 key')

let taskWithGenericRiskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '看一看 打开 去完成', bounds: { left: 10, top: 20, right: 210, bottom: 80 }, clickable: true }] } },
    ocr: { results: [] }
  }
})
assertTrue(taskWithGenericRiskResult.pageType === 'task_list', '任务入口同时出现泛化风险词“打开”时不应误判 popup')
assertTrue(taskWithGenericRiskResult.warnings.indexOf('popup_risk') >= 0, '泛化风险词仍应保留 popup_risk warning')
assertTrue(taskWithGenericRiskResult.warnings.indexOf('local_conflict') >= 0, '任务入口与风险词并存应输出 local_conflict')
assertTrue(taskWithGenericRiskResult.decisionReason && taskWithGenericRiskResult.decisionReason.pageType === 'task_list', '应输出 task_list 判定原因')
assertTrue(taskWithGenericRiskResult.decisionReason.hits.riskKeywordHit === true, '判定原因应记录风险词命中')
assertTrue(taskWithGenericRiskResult.decisionReason.hits.popupStructureHit === false, '泛化风险词无弹窗结构时不应成立 popupStructureHit')
assertTrue(taskWithGenericRiskResult.decisionReason.matchedKeywords.popupRiskKeywords.indexOf('打开') >= 0, '判定原因应记录命中的泛化风险词')
assertNoLocalConfidence(taskWithGenericRiskResult, '任务入口泛化风险词')

let rewardWithGenericRiskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '打开 领取奖励', bounds: { left: 100, top: 200, right: 300, bottom: 260 }, clickable: true }] } },
    ocr: { results: [] }
  }
})
assertTrue(rewardWithGenericRiskResult.pageType === 'reward_ready', '奖励入口同时出现泛化风险词“打开”时不应误判 popup')
assertTrue(rewardWithGenericRiskResult.decisionReason.priority === 'reward_over_generic_risk', '奖励入口应优先于泛化风险词')
assertNoLocalConfidence(rewardWithGenericRiskResult, '奖励入口泛化风险词')

let alipayPaymentTextResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '支付宝 支付 宝首页 蚂蚁森林', bounds: { left: 20, top: 40, right: 420, bottom: 100 }, clickable: false }] } },
    ocr: { results: [{ text: '支付宝', bounds: { left: 20, top: 40, right: 120, bottom: 80 } }] }
  }
})
assertTrue(alipayPaymentTextResult.pageType !== 'popup', '支付宝界面普通“支付”文本不应误判为 popup')
assertTrue(alipayPaymentTextResult.riskLevel !== 'danger', '支付宝界面普通“支付”文本不应标记 danger')
assertTrue(alipayPaymentTextResult.decisionReason.hits.popupStructureHit === false, '普通“支付”文本不应成立 popupStructureHit')
assertNoLocalConfidence(alipayPaymentTextResult, '支付宝普通支付文本')

let alipayWeakRiskTextResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '登录状态正常 支付宝服务提醒', bounds: { left: 20, top: 40, right: 500, bottom: 120 }, clickable: false }] } },
    ocr: { results: [] }
  }
})
assertTrue(alipayWeakRiskTextResult.pageType !== 'popup', '支付宝界面普通“登录/支付”弱风险词不应误判 popup')
assertTrue(alipayWeakRiskTextResult.riskLevel !== 'danger', '支付宝界面普通弱风险词不应标记 danger')
assertTrue(alipayWeakRiskTextResult.decisionReason.hits.popupStructureHit === false, '普通弱风险词无弹窗结构时不应成立 popupStructureHit')
assertNoLocalConfidence(alipayWeakRiskTextResult, '支付宝普通弱风险词')

let alipayWeakAllowTextResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '允许接收蚂蚁森林通知提醒', bounds: { left: 20, top: 140, right: 620, bottom: 200 }, clickable: false }] } },
    ocr: { results: [] }
  }
})
assertTrue(alipayWeakAllowTextResult.pageType !== 'popup', '支付宝界面普通“允许”说明文本不应误判 popup')
assertTrue(alipayWeakAllowTextResult.riskLevel !== 'danger', '支付宝界面普通“允许”说明文本不应标记 danger')
assertTrue(alipayWeakAllowTextResult.decisionReason.hits.popupStructureHit === false, '普通“允许”文本无弹窗结构时不应成立 popupStructureHit')
assertNoLocalConfidence(alipayWeakAllowTextResult, '支付宝普通允许文本')

let ocrTaskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { results: [{ text: '去完成', bounds: { left: 20, top: 40, right: 120, bottom: 100 } }] }
  }
})
assertTrue(ocrTaskResult.pageType === 'task_list', 'OCR 任务入口应识别为 task_list')
assertTrue(ocrTaskResult.visibleElements[0].source === 'ocr', 'OCR 命中应输出 OCR 来源元素')
assertTrue(ocrTaskResult.actionableElements[0].center[0] === 70 && ocrTaskResult.actionableElements[0].center[1] === 70, 'OCR bounds 应转换为 center')
assertNoLocalConfidence(ocrTaskResult, 'OCR 任务入口')

let noCoordinateResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '去完成' }] } },
    ocr: { results: [] }
  }
})
assertTrue(noCoordinateResult.pageType === 'task_list', '无坐标任务入口仍可识别页面')
assertTrue(noCoordinateResult.certainty === 'informational', '无坐标任务入口只能 informational')
assertTrue(noCoordinateResult.status === 'local_no_actionable_target', '无坐标任务入口应标记无可执行目标')
assertTrue(noCoordinateResult.visibleElements[0].actionability === 'indirect', '无坐标元素应为 indirect')
assertTrue(noCoordinateResult.actionableElements.length === 0, '无坐标元素不应进入 actionableElements')
assertTrue(noCoordinateResult.warnings.indexOf('local_no_actionable_target') >= 0, '无坐标应输出 no actionable warning')
assertNoLocalConfidence(noCoordinateResult, '无坐标任务入口')

let ocrUnavailableResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { error: 'ocr failed' }
  }
})
assertTrue(ocrUnavailableResult.warnings.indexOf('ocr_unavailable') >= 0, 'OCR 不可用应输出 warning')
assertTrue(ocrUnavailableResult.certainty === 'unknown', 'OCR 不可用且无其他证据应为 unknown')
assertNoLocalConfidence(ocrUnavailableResult, 'OCR 不可用')

let doneResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { results: [{ text: '今日任务全部完成' }] }
  }
})
assertTrue(doneResult.pageType === 'all_done', 'OCR 完成态应识别为 all_done')
assertTrue(doneResult.certainty === 'deterministic', '完成态应为 deterministic')
assertTrue(doneResult.visibleElements.length === 0, '完成态不应输出任务入口')
assertNoLocalConfidence(doneResult, '完成态')

let riskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '允许授权登录', bounds: { left: 1, top: 2, right: 3, bottom: 4 } }] } },
    ocr: { results: [] }
  }
})
assertTrue(riskResult.pageType === 'popup', '风险关键词应识别为 popup')
assertTrue(riskResult.certainty === 'risk', '风险关键词应输出 risk 确定性')
assertTrue(riskResult.riskLevel === 'danger', '风险关键词应输出 danger')
assertTrue(riskResult.warnings.indexOf('popup_risk') >= 0, '风险关键词应输出 warning')
assertTrue(riskResult.evidence.some(function (item) { return item.type === 'risk_keyword' }), '风险关键词应输出风险证据')
assertTrue(riskResult.decisionReason && riskResult.decisionReason.hits.popupStructureHit === true, '真实风险弹窗应记录 popupStructureHit')
assertTrue(riskResult.decisionReason.hits.explicitPopupPhraseHit === true, '授权登录应记录 explicitPopupPhraseHit')
assertNoLocalConfidence(riskResult, '风险弹窗')

let closePopupResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '允许', bounds: { left: 1, top: 2, right: 3, bottom: 4 } }, { text: '取消', bounds: { left: 10, top: 20, right: 110, bottom: 80 } }] } },
    ocr: { results: [] }
  }
})
assertTrue(closePopupResult.pageType === 'popup', '风险词和关闭按钮并存应识别为真实 popup')
assertTrue(closePopupResult.decisionReason.hits.safeCloseHit === true, '真实 popup 应记录 safeCloseHit')
assertNoLocalConfidence(closePopupResult, '关闭按钮弹窗')

let autoJsPackageTaskListAnchorResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'org.autojs.autojspro',
    activity: 'org.autojs.autojs.external.open.RunIntentActivity',
    accessibility: { snapshot: { widgets: [{ text: '我的活力值', bounds: { left: 20, top: 80, right: 220, bottom: 130 }, clickable: false }] } },
    ocr: { results: [{ text: '限时挑战', bounds: { left: 20, top: 180, right: 220, bottom: 240 } }] }
  }
})
assertTrue(autoJsPackageTaskListAnchorResult.pageType === 'task_list', 'Auto.js 包名下双锚点应优先识别为 task_list')
assertTrue(autoJsPackageTaskListAnchorResult.certainty !== 'risk', 'Auto.js 包名下双锚点不应输出 risk')
assertTrue(autoJsPackageTaskListAnchorResult.riskLevel !== 'danger', 'Auto.js 包名下双锚点不应输出 danger')
assertTrue(autoJsPackageTaskListAnchorResult.decisionReason.hits.taskListAnchorHit === true, '双锚点应记录 taskListAnchorHit')
assertTrue(autoJsPackageTaskListAnchorResult.decisionReason.hits.taskListAnchorMatchedCount === 2, '双锚点应记录命中数量')
assertTrue(autoJsPackageTaskListAnchorResult.decisionReason.hits.taskListAnchorRequiredCount === 2, '双锚点应记录要求数量')
assertTrue(autoJsPackageTaskListAnchorResult.decisionReason.priority === 'task_list_anchor_over_package', '双锚点应覆盖异常包名判定')
assertTrue(autoJsPackageTaskListAnchorResult.warnings.indexOf('package_conflict_with_task_list_anchor') >= 0, '双锚点覆盖异常包名时应输出 warning')
assertTrue(autoJsPackageTaskListAnchorResult.evidence.some(function (item) { return item.type === 'task_list_anchor_over_package' }), '双锚点覆盖异常包名时应输出证据')
assertTrue(autoJsPackageTaskListAnchorResult.decisionReason.matchedKeywords.taskListAnchorKeywords.indexOf('我的活力值') >= 0, '应记录我的活力值锚点')
assertTrue(autoJsPackageTaskListAnchorResult.decisionReason.matchedKeywords.taskListAnchorKeywords.indexOf('限时挑战') >= 0, '应记录限时挑战锚点')
assertNoLocalConfidence(autoJsPackageTaskListAnchorResult, 'Auto.js 包名双锚点任务列表')

let singleTaskListAnchorResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'org.autojs.autojspro',
    accessibility: { snapshot: { widgets: [{ text: '我的活力值', bounds: { left: 20, top: 80, right: 220, bottom: 130 }, clickable: false }] } },
    ocr: { results: [] }
  }
})
assertTrue(singleTaskListAnchorResult.pageType !== 'task_list', '单个锚点不应强制识别为 task_list')
assertTrue(singleTaskListAnchorResult.decisionReason.hits.taskListAnchorHit === false, '单个锚点不应记录 taskListAnchorHit')
assertTrue(singleTaskListAnchorResult.decisionReason.hits.taskListAnchorMatchedCount === 1, '单个锚点应记录命中数量')
assertTrue(singleTaskListAnchorResult.pageType === 'third_party', '单个锚点且异常包名时应保留第三方防御')
assertNoLocalConfidence(singleTaskListAnchorResult, '单锚点任务列表')

let alipayPackageTaskListAnchorResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '我的活力值 限时挑战', bounds: { left: 20, top: 80, right: 520, bottom: 160 }, clickable: false }] } },
    ocr: { results: [] }
  }
})
assertTrue(alipayPackageTaskListAnchorResult.pageType === 'task_list', '支付宝包名下双锚点应识别为 task_list')
assertTrue(alipayPackageTaskListAnchorResult.decisionReason.priority === 'task_list_anchor', '支付宝包名下双锚点 priority 应为 task_list_anchor')
assertTrue(alipayPackageTaskListAnchorResult.riskLevel !== 'danger', '支付宝包名下双锚点不应输出 danger')
assertNoLocalConfidence(alipayPackageTaskListAnchorResult, '支付宝包名双锚点任务列表')

let packageConflictTaskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.android.systemui',
    activity: 'fake.Activity',
    accessibility: { snapshot: { widgets: [{ text: '去完成', bounds: { left: 10, top: 20, right: 110, bottom: 80 }, clickable: true }] } },
    ocr: { results: [] }
  }
})
assertTrue(packageConflictTaskResult.pageType === 'third_party', '非支付宝包即使存在 direct 任务入口也应优先识别为 third_party')
assertTrue(packageConflictTaskResult.certainty === 'risk', '非支付宝包 direct 任务入口应输出 risk')
assertTrue(packageConflictTaskResult.riskLevel === 'danger', '非支付宝包 direct 任务入口应输出 danger')
assertTrue(packageConflictTaskResult.warnings.indexOf('package_conflict_with_action_target') >= 0, '应输出包名冲突 warning')
assertTrue(packageConflictTaskResult.decisionReason.priority === 'third_party_package', '包名证据应优先于任务入口关键词')
assertTrue(packageConflictTaskResult.decisionReason.packageName === 'com.android.systemui', '判定原因应记录实际包名')
assertTrue(packageConflictTaskResult.decisionReason.activity === 'fake.Activity', '判定原因应记录实际 Activity')
assertTrue(packageConflictTaskResult.decisionReason.alipayPackage === false, '判定原因应记录非支付宝包')
assertTrue(packageConflictTaskResult.decisionReason.hits.hasDirectTaskTarget === true, '判定原因应记录 direct 任务入口')
assertTrue(packageConflictTaskResult.decisionReason.hits.packageConflictWithActionTarget === true, '判定原因应记录包名冲突命中')
assertTrue(packageConflictTaskResult.decisionReason.matchedKeywords.taskEntryKeywords.indexOf('去完成') >= 0, '判定原因应记录命中的任务关键词')
assertTrue(Array.isArray(packageConflictTaskResult.decisionReason.evidenceSummary), '判定原因应输出证据摘要')
assertTrue(packageConflictTaskResult.evidence.some(function (item) { return item.type === 'package_conflict' }), '应输出包名冲突证据')
assertNoLocalConfidence(packageConflictTaskResult, '非支付宝包 direct 任务入口')

let packageConflictRewardResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.android.systemui',
    activity: 'fake.Activity',
    accessibility: { snapshot: { widgets: [{ text: '领取奖励', bounds: { left: 100, top: 200, right: 300, bottom: 260 }, clickable: true }] } },
    ocr: { results: [] }
  }
})
assertTrue(packageConflictRewardResult.pageType === 'third_party', '非支付宝包即使存在 direct 奖励入口也应优先识别为 third_party')
assertTrue(packageConflictRewardResult.riskLevel === 'danger', '非支付宝包 direct 奖励入口应输出 danger')
assertTrue(packageConflictRewardResult.warnings.indexOf('package_conflict_with_action_target') >= 0, '奖励入口包名冲突应输出 warning')
assertTrue(packageConflictRewardResult.decisionReason.priority === 'third_party_package', '包名证据应优先于奖励入口关键词')
assertTrue(packageConflictRewardResult.decisionReason.hits.hasDirectRewardTarget === true, '判定原因应记录 direct 奖励入口')
assertTrue(packageConflictRewardResult.evidence.some(function (item) { return item.type === 'package_conflict' && item.pageType === 'third_party' }), '奖励入口包名冲突应输出 third_party 证据')
assertNoLocalConfidence(packageConflictRewardResult, '非支付宝包 direct 奖励入口')

let packageConflictWeakTaskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.android.systemui',
    accessibility: { snapshot: { widgets: [{ text: '去完成' }] } },
    ocr: { results: [] }
  }
})
assertTrue(packageConflictWeakTaskResult.pageType === 'third_party', '非支付宝包且无 direct 任务入口时应保守识别为 third_party')
assertTrue(packageConflictWeakTaskResult.riskLevel === 'danger', '非支付宝包弱任务证据应保持 danger')
assertTrue(packageConflictWeakTaskResult.decisionReason.hits.hasDirectTaskTarget === false, '判定原因应记录无 direct 任务入口')
assertTrue(packageConflictWeakTaskResult.decisionReason.hits.packageConflictWithActionTarget === false, '无 direct 目标时不应记录包名冲突强证据')
assertNoLocalConfidence(packageConflictWeakTaskResult, '非支付宝包弱任务入口')

let emptyPackageTaskResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: '',
    accessibility: { snapshot: { widgets: [{ text: '去完成', bounds: { left: 10, top: 20, right: 110, bottom: 80 }, clickable: true }] } },
    ocr: { results: [] }
  }
})
assertTrue(emptyPackageTaskResult.pageType === 'third_party', '包名为空且存在任务关键词时应保守识别为 third_party')
assertTrue(emptyPackageTaskResult.decisionReason.alipayPackage === false, '包名为空不应视为支付宝')
assertTrue(emptyPackageTaskResult.decisionReason.priority === 'third_party_package', '包名为空时应优先触发包名风险')
assertNoLocalConfidence(emptyPackageTaskResult, '空包名任务入口')

let thirdPartyResult = createBuilder().build(profile, {
  success: true,
  data: {
    packageName: 'com.other.app',
    accessibility: { snapshot: { widgets: [{ text: '继续浏览', bounds: { left: 1, top: 2, right: 3, bottom: 4 } }] } },
    ocr: { results: [] }
  }
})
assertTrue(thirdPartyResult.pageType === 'third_party', '非支付宝包且无任务/奖励强证据应识别为 third_party')
assertTrue(thirdPartyResult.certainty === 'risk', '第三方包应输出 risk')
assertTrue(thirdPartyResult.riskLevel === 'danger', '第三方包应输出 danger')
assertNoLocalConfidence(thirdPartyResult, '第三方页')

let magicSeaProfile = {
  taskId: 'magic_sea',
  perception: {
    localRules: {
      rewardKeywords: ['立即领取'],
      taskEntryKeywords: ['去看看', '去逛逛'],
      doneKeywords: ['全部完成', '暂无任务'],
      contentKeywords: ['继续浏览', '倒计时'],
      popupRiskKeywords: ['授权', '允许', '支付', '打开外部应用'],
      safeCloseKeywords: ['关闭', '取消', '收下'],
      taskListAnchorKeywords: ['做任务领奖励'],
      taskListAnchorMatchMode: 'any',
      taskTitleBlacklistKeywords: [],
      thirdPartyPackagePolicy: 'non_alipay_as_third_party'
    }
  }
}
let magicSeaTaskResult = createBuilder().build(magicSeaProfile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [
      { text: '做任务领奖励', bounds: { left: 60, top: 220, right: 420, bottom: 280 }, clickable: false },
      { text: '清理海洋垃圾', bounds: { left: 60, top: 300, right: 420, bottom: 360 }, clickable: false },
      { text: '去看看', bounds: { left: 760, top: 300, right: 940, bottom: 370 }, clickable: true },
      { text: '去逛逛', bounds: { left: 760, top: 420, right: 940, bottom: 490 }, clickable: true }
    ] } },
    ocr: { results: [
      { text: '保护海洋得奖励', bounds: { left: 70, top: 420, right: 520, bottom: 480 } },
      { text: '去逛逛', bounds: { left: 760, top: 420, right: 940, bottom: 490 } }
    ] }
  }
})
assertTrue(magicSeaTaskResult.pageType === 'task_list', '神奇海洋去看看/去逛逛应识别为任务列表')
assertTrue(magicSeaTaskResult.actionableElements.length >= 2, '神奇海洋任务入口应进入 actionableElements')
assertTrue(magicSeaTaskResult.actionableElements.some(function (element) { return element.text === '去看看' }), '应识别去看看任务入口')
assertTrue(magicSeaTaskResult.actionableElements.some(function (element) { return element.text === '去逛逛' }), '应识别去逛逛任务入口')
assertTrue(magicSeaTaskResult.actionableElements.some(function (element) { return element.taskTitle === '保护海洋得奖励' && element.taskTitleSource === 'ocr_nearby' }), '神奇海洋应保留 OCR 标题提取和去重能力')
assertNoLocalConfidence(magicSeaTaskResult, '神奇海洋任务入口')
let magicSeaHomeOnlyResult = createBuilder().build(magicSeaProfile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '神奇海洋', bounds: { left: 60, top: 120, right: 360, bottom: 180 }, clickable: false }] } },
    ocr: { results: [{ text: '神奇海洋', bounds: { left: 60, top: 120, right: 360, bottom: 180 } }] }
  }
})
assertTrue(magicSeaHomeOnlyResult.pageType !== 'task_list', '仅打开神奇海洋首页但未打开任务抽屉时不应误判为任务列表')
let magicSeaRewardResult = createBuilder().build(magicSeaProfile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '立即领取', bounds: { left: 760, top: 600, right: 940, bottom: 670 }, clickable: true }] } },
    ocr: { results: [] }
  }
})
assertTrue(magicSeaRewardResult.pageType === 'reward_ready', '神奇海洋立即领取应识别为奖励')
assertTrue(magicSeaRewardResult.actionableElements[0].type === 'reward_button', '立即领取应输出奖励按钮元素')

let titleButtonProfile = {
  taskId: 'browse_task_list',
  perception: {
    localRules: {
      rewardKeywords: ['领取奖励', '立即领取'],
      taskEntryKeywords: ['逛一逛', '去看看', '去领取', '去打卡', '去参与'],
      doneKeywords: ['全部完成'],
      contentKeywords: ['继续浏览'],
      popupRiskKeywords: ['授权', '允许'],
      safeCloseKeywords: ['关闭', '取消'],
      taskListAnchorKeywords: ['我的活力值', '限时挑战'],
      taskListAnchorMatchMode: 'all',
      taskTitleBlacklistKeywords: ['旧衣回收'],
      thirdPartyPackagePolicy: 'non_alipay_as_third_party'
    }
  }
}
let titleButtonResult = createBuilder().build(titleButtonProfile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [
      { text: '我的活力值', bounds: { left: 90, top: 580, right: 300, bottom: 630 }, clickable: false },
      { text: '限时挑战', bounds: { left: 640, top: 990, right: 800, bottom: 1030 }, clickable: false },
      { text: '逛一逛淘宝特价版', bounds: { left: 105, top: 2100, right: 301, bottom: 2299 }, clickable: true },
      { text: '逛一逛淘宝特价版', bounds: { left: 329, top: 2149, right: 966, bottom: 2250 }, clickable: true },
      { text: '逛一逛', bounds: { left: 1015, top: 2152, right: 1337, bottom: 2247 }, clickable: true }
    ] } },
    ocr: { results: [] }
  }
})
let titleTaskEntries = titleButtonResult.actionableElements.filter(function (item) { return item.type === 'task_entry' })
assertTrue(titleTaskEntries.length === 1, '同行标题 Button 含关键词时只能保留右侧动作按钮为 task_entry')
assertTrue(titleTaskEntries[0].text === '逛一逛' && titleTaskEntries[0].taskTitle === '逛一逛淘宝特价版', '右侧动作按钮应正确绑定同行标题')

let progressWidgetResult = createBuilder().build(magicSeaProfile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [
      { text: '做任务领奖励', bounds: { left: 539, top: 723, right: 901, bottom: 779 }, clickable: false },
      { text: '任务图标', bounds: { left: 70, top: 1907, right: 301, bottom: 2135 }, clickable: false },
      { text: '随机任务：逛一逛市集15s', bounds: { left: 336, top: 1900, right: 920, bottom: 2065 }, clickable: false },
      { text: '(0/3)', bounds: { left: 423, top: 1981, right: 560, bottom: 2065 }, clickable: false },
      { text: '随机获得海洋伙伴线索拼图1块', bounds: { left: 336, top: 2096, right: 1078, bottom: 2142 }, clickable: false },
      { text: '去看看', bounds: { left: 1134, top: 1946, right: 1372, bottom: 2096 }, clickable: true }
    ] } },
    ocr: { results: [] }
  }
})
let progressEntry = progressWidgetResult.actionableElements.filter(function (item) { return item.type === 'task_entry' })[0]
assertTrue(progressEntry && progressEntry.taskTitle === '随机任务：逛一逛市集15s', '应跳过副标题和纯进度文本，准确绑定任务主标题')
assertTrue(progressEntry.taskProgress && progressEntry.taskProgress.current === 0 && progressEntry.taskProgress.total === 3, '应解析同行 (0/3) 进度到 taskProgress')
assertNoLocalConfidence(magicSeaRewardResult, '神奇海洋奖励')

let blacklistedRewardProfile = {
  perception: {
    localRules: {
      rewardKeywords: ['立即领取', '领取奖励'],
      taskEntryKeywords: ['去完成'],
      taskListAnchorKeywords: ['我的活力值'],
      taskListAnchorMatchMode: 'any',
      taskTitleBlacklistKeywords: ['一键浇水']
    }
  }
}
let blacklistedRewardResult = createBuilder().build(blacklistedRewardProfile, {
  success: true,
  data: {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [
      { text: '我的活力值', bounds: { left: 90, top: 580, right: 300, bottom: 630 }, clickable: false },
      { text: '一键浇水给好友', bounds: { left: 320, top: 1860, right: 920, bottom: 1960 }, clickable: false },
      { text: '立即领取', bounds: { left: 1015, top: 1869, right: 1333, bottom: 1963 }, clickable: true }
    ] } },
    ocr: { results: [] }
  }
})
let blacklistedRewardElement = blacklistedRewardResult.actionableElements.filter(function (item) { return item.type === 'reward_button' })[0]
assertTrue(blacklistedRewardElement && blacklistedRewardElement.taskTitle === '一键浇水给好友', 'reward_button 应绑定同行任务标题')
assertTrue(blacklistedRewardElement && blacklistedRewardElement.ignored !== true, '已完成任务的 reward_button 即使标题命中任务黑名单也应保留可领取状态')

console.log('LocalPagePerceptionBuilder 测试通过')
