let AgentProfiles = require('../../lib/agent/profiles/AgentProfiles.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function cloneValue (value) {
  return JSON.parse(JSON.stringify(value))
}

function createValidProfile () {
  return {
    taskId: 'browse_task_list',
    name: '看一看任务列表',
    enabled: true,
    taskFamily: 'task_browsing',
    experience: { enabled: true, maxResults: 3, minScore: 60 },
    runtime: { mode: 'hybrid', maxRounds: 80, maxNoProgressRounds: 5 },
    goal: '完成任务列表',
    maxRounds: 80,
    tools: ['state.observe', 'vision.recognize', 'action.tap', 'action.sleep'],
    observe: { includeOcr: true, includeAccessibility: true, includeVision: false },
    perception: {
      provider: 'bigmodel',
      promptCode: 'browse_task_page_perception',
      minConfidence: 0.55,
      timeout: 45000,
      mode: 'local_first',
      fallback: 'vlm',
      vlmFallbackMinConfidence: 0.55,
      fallbackWhen: ['local_unknown', 'local_no_actionable_target', 'local_conflict'],
      localDecision: { certainty: ['deterministic', 'actionable', 'informational', 'unknown', 'conflict', 'risk'], riskLevel: ['safe', 'caution', 'danger'] },
      localRules: { rewardKeywords: ['领取奖励'], taskEntryKeywords: ['去完成'], doneKeywords: ['全部完成'], contentKeywords: ['继续浏览'], popupRiskKeywords: ['授权'], safeCloseKeywords: ['关闭'] }
    },
    logging: { includeCodeLocation: true, rawTextPreviewLength: 80, argumentPreviewLength: 120, promptPreview: false, observationPreview: true },
    stages: [
      { id: 'find_task', name: '寻找任务', allowedTools: ['state.observe', 'vision.recognize', 'action.tap'], expectedPageTypes: ['task_list'], expectedEffects: { anyOf: [{ type: 'pageTypeChanged' }] }, actionEffects: { 'action.tap:task_entry': { allOf: [{ type: 'pageTypeIs', value: 'content_page' }] } } },
      { id: 'wait_content', name: '浏览停留', allowedTools: ['state.observe', 'vision.recognize', 'action.sleep'], expectedPageTypes: ['content_page'], expectedEffects: { anyOf: [{ type: 'completionMatched' }] } }
    ],
    guardrails: { maxRounds: 80, maxRecoveryAttempts: 8, maxSameActionRepeats: 2, maxSameCoordinateRepeats: 2, maxConsecutiveNoTask: 3, tapBounds: { minX: 0, minY: 0, maxXFromScreen: true, maxYFromScreen: true }, forbidden: ['不要点击支付'] },
    recovery: { popup: { strategy: 'close_or_back_then_observe', maxAttempts: 3 } },
    completion: { successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] },
    prompts: { system: '系统提示', role: '角色提示', workflow: ['按阶段执行'] },
    runtimeHints: { defaultStayMilliseconds: 15000 }
  }
}

let validResult = AgentProfiles.validate(createValidProfile(), 'browse_task_list')
assertTrue(validResult.success === true, '合法 Hybrid Profile 应校验成功：' + validResult.errors.join(' | '))
assertTrue(validResult.errors.length === 0, '合法 Hybrid Profile 不应产生错误')
assertTrue(validResult.normalized !== createValidProfile(), '校验结果应返回独立 normalized Profile')

let learningProfile = createValidProfile()
learningProfile.taskFamily = 'task_browsing'
learningProfile.experience = { enabled: true, maxResults: 3, minScore: 60 }
learningProfile.stages[0].expectedEffects = { anyOf: [{ type: 'pageTypeChanged' }, { type: 'completionMatched' }] }
learningProfile.stages[0].actionEffects = {
  'action.tap:task_entry': { allOf: [{ type: 'pageTypeIs', value: 'content_page' }, { type: 'packageIs', value: 'com.eg.android.AlipayGphone' }] }
}
let learningResult = AgentProfiles.validate(learningProfile, 'browse_task_list')
assertTrue(learningResult.success === true, '合法学习与效果契约应校验成功：' + learningResult.errors.join(' | '))
assertTrue(learningResult.normalized.taskFamily === 'task_browsing', 'normalized 应保留 taskFamily')
assertTrue(learningResult.normalized.experience.maxResults === 3, 'normalized 应保留 experience')

let invalidTaskFamilyProfile = cloneValue(learningProfile)
invalidTaskFamilyProfile.taskFamily = '   '
assertTrue(AgentProfiles.validate(invalidTaskFamilyProfile, 'browse_task_list').success === false, '空 taskFamily 应失败')

let invalidExperienceProfile = cloneValue(learningProfile)
invalidExperienceProfile.experience.enabled = 'true'
invalidExperienceProfile.experience.maxResults = 4
invalidExperienceProfile.experience.minScore = 101
let invalidExperienceResult = AgentProfiles.validate(invalidExperienceProfile, 'browse_task_list')
assertTrue(invalidExperienceResult.success === false, '非法 experience 配置应失败')
assertTrue(invalidExperienceResult.errors.length === 3, '非法 experience 字段应分别报告错误')

let invalidExpectedEffectsProfile = cloneValue(learningProfile)
invalidExpectedEffectsProfile.stages[0].expectedEffects = { anyOf: [] }
assertTrue(AgentProfiles.validate(invalidExpectedEffectsProfile, 'browse_task_list').success === false, '空 expectedEffects 条件组应失败')

let invalidActionEffectsProfile = cloneValue(learningProfile)
invalidActionEffectsProfile.stages[0].actionEffects['action.tap:task_entry'] = { anyOf: [{ type: 'pageTypeIs', value: '' }] }
assertTrue(AgentProfiles.validate(invalidActionEffectsProfile, 'browse_task_list').success === false, '非法 actionEffects 条件应失败')

assertTrue(typeof AgentProfiles.normalize === 'function', 'Validator 应导出唯一 normalizer')
assertTrue(validResult.normalized !== createValidProfile(), '校验结果应返回规范化副本')
let missingEffectsProfile = createValidProfile()
delete missingEffectsProfile.stages[0].expectedEffects
let missingEffectsResult = AgentProfiles.validate(missingEffectsProfile, 'browse_task_list')
assertTrue(missingEffectsResult.success === true && missingEffectsResult.warnings.some(function (message) { return message.indexOf('unverified_success') >= 0 }), '缺少效果契约应只产生兼容 warning')
let missingFamilyProfile = createValidProfile()
delete missingFamilyProfile.taskFamily
assertTrue(AgentProfiles.validate(missingFamilyProfile, 'browse_task_list').success === true, '缺少 taskFamily 应保守兼容')
let invalidLearningFields = ['enabled', 'maxResults', 'minScore']
invalidLearningFields.forEach(function (fieldName) {
  let invalidProfile = createValidProfile()
  invalidProfile.experience[fieldName] = fieldName === 'enabled' ? 'true' : (fieldName === 'maxResults' ? 4 : 101)
  assertTrue(AgentProfiles.validate(invalidProfile, 'browse_task_list').success === false, '非法 experience.' + fieldName + ' 应失败')
})
let invalidFamilyProfile = createValidProfile()
invalidFamilyProfile.taskFamily = ' '
assertTrue(AgentProfiles.validate(invalidFamilyProfile, 'browse_task_list').success === false, '空 taskFamily 应失败')
let supportedConditions = [
  { type: 'stageChanged' },
  { type: 'stageIs', value: 'wait_content' },
  { type: 'pageTypeChanged' },
  { type: 'pageTypeIs', value: 'content_page' },
  { type: 'targetStateIs', targetRole: 'reward', value: 'claimed' },
  { type: 'packageChanged', allowedPackages: ['com.eg.android.AlipayGphone'] },
  { type: 'packageIs', value: 'com.eg.android.AlipayGphone' },
  { type: 'completionMatched' }
]
supportedConditions.forEach(function (condition) {
  let conditionProfile = createValidProfile()
  conditionProfile.stages[0].expectedEffects = { anyOf: [condition] }
  assertTrue(AgentProfiles.validate(conditionProfile, 'browse_task_list').success === true, '应支持效果条件：' + condition.type)
})
let unsupportedEffectProfile = createValidProfile()
unsupportedEffectProfile.stages[0].expectedEffects = { anyOf: [{ type: 'unknownEffect' }] }
assertTrue(AgentProfiles.validate(unsupportedEffectProfile, 'browse_task_list').success === false, '未知效果类型应失败')

let workflowProfile = createValidProfile()
workflowProfile.workflowV2 = { version: 2, nodes: [] }
let workflowResult = AgentProfiles.validate(workflowProfile, 'browse_task_list')
assertTrue(workflowResult.success === false, '残留 workflowV2 应校验失败')
assertTrue(workflowResult.errors.some(function (message) { return message.indexOf('workflowV2') > -1 }), 'workflowV2 错误应可检索')

let wrongModeProfile = createValidProfile()
wrongModeProfile.runtime.mode = 'workflow'
let wrongModeResult = AgentProfiles.validate(wrongModeProfile, 'browse_task_list')
assertTrue(wrongModeResult.success === false, 'runtime.mode 非 hybrid 应失败')

let emptyToolsProfile = createValidProfile()
emptyToolsProfile.tools = []
let emptyToolsResult = AgentProfiles.validate(emptyToolsProfile, 'browse_task_list')
assertTrue(emptyToolsResult.success === false, '空 tools 应失败')

let missingVisionToolProfile = createValidProfile()
missingVisionToolProfile.tools = ['state.observe', 'action.tap']
let missingVisionToolResult = AgentProfiles.validate(missingVisionToolProfile, 'browse_task_list')
assertTrue(missingVisionToolResult.success === false, 'fallback=vlm 时缺少 vision.recognize 应失败')

let invalidLocalModeProfile = createValidProfile()
invalidLocalModeProfile.perception.mode = 'unknown_mode'
let invalidLocalModeResult = AgentProfiles.validate(invalidLocalModeProfile, 'browse_task_list')
assertTrue(invalidLocalModeResult.success === false, '非法 perception.mode 应失败')

let deprecatedLocalConfidenceProfile = createValidProfile()
deprecatedLocalConfidenceProfile.perception.localMinConfidence = 0.72
let deprecatedLocalConfidenceResult = AgentProfiles.validate(deprecatedLocalConfidenceProfile, 'browse_task_list')
assertTrue(deprecatedLocalConfidenceResult.success === true, 'localMinConfidence 为兼容字段不应导致失败')
assertTrue(deprecatedLocalConfidenceResult.warnings.some(function (message) { return message.indexOf('localMinConfidence') >= 0 }), 'localMinConfidence 应输出弃用 warning')

let invalidFallbackWhenProfile = createValidProfile()
invalidFallbackWhenProfile.perception.fallbackWhen = 'local_unknown'
let invalidFallbackWhenResult = AgentProfiles.validate(invalidFallbackWhenProfile, 'browse_task_list')
assertTrue(invalidFallbackWhenResult.success === false, 'perception.fallbackWhen 非数组应失败')

let deprecatedFallbackReasonProfile = createValidProfile()
deprecatedFallbackReasonProfile.perception.fallbackWhen.push('local_low_confidence')
let deprecatedFallbackReasonResult = AgentProfiles.validate(deprecatedFallbackReasonProfile, 'browse_task_list')
assertTrue(deprecatedFallbackReasonResult.success === true, 'local_low_confidence 为兼容原因不应导致失败')
assertTrue(deprecatedFallbackReasonResult.warnings.some(function (message) { return message.indexOf('local_low_confidence') >= 0 }), 'local_low_confidence 应输出弃用 warning')

let invalidLocalDecisionProfile = createValidProfile()
invalidLocalDecisionProfile.perception.localDecision.certainty = 'actionable'
let invalidLocalDecisionResult = AgentProfiles.validate(invalidLocalDecisionProfile, 'browse_task_list')
assertTrue(invalidLocalDecisionResult.success === false, 'localDecision.certainty 非数组应失败')

let invalidLoggingProfile = createValidProfile()
invalidLoggingProfile.logging.rawTextPreviewLength = -1
let invalidLoggingResult = AgentProfiles.validate(invalidLoggingProfile, 'browse_task_list')
assertTrue(invalidLoggingResult.success === false, 'logging 预览长度非法应失败')

let invalidLocalRulesProfile = createValidProfile()
invalidLocalRulesProfile.perception.localRules.rewardKeywords = '领取奖励'
let invalidLocalRulesResult = AgentProfiles.validate(invalidLocalRulesProfile, 'browse_task_list')
assertTrue(invalidLocalRulesResult.success === false, 'localRules 关键词非数组应失败')

let missingAccessibilityProfile = createValidProfile()
missingAccessibilityProfile.observe.includeAccessibility = false
let missingAccessibilityResult = AgentProfiles.validate(missingAccessibilityProfile, 'browse_task_list')
assertTrue(missingAccessibilityResult.success === false, 'local_first 时未启用 includeAccessibility 应失败')

let missingOcrProfile = createValidProfile()
missingOcrProfile.observe.includeOcr = false
let missingOcrResult = AgentProfiles.validate(missingOcrProfile, 'browse_task_list')
assertTrue(missingOcrResult.success === false, 'local_first 时未启用 includeOcr 应失败')

let invalidPrimaryProfile = createValidProfile()
invalidPrimaryProfile.perception.primary = 'remote'
let invalidPrimaryResult = AgentProfiles.validate(invalidPrimaryProfile, 'browse_task_list')
assertTrue(invalidPrimaryResult.success === false, '非法 perception.primary 应失败')

let invalidFallbackProfile = createValidProfile()
invalidFallbackProfile.perception.fallback = 'remote'
let invalidFallbackResult = AgentProfiles.validate(invalidFallbackProfile, 'browse_task_list')
assertTrue(invalidFallbackResult.success === false, '非法 perception.fallback 应失败')

let invalidConfidenceProfile = createValidProfile()
invalidConfidenceProfile.perception.minConfidence = 1.2
let invalidConfidenceResult = AgentProfiles.validate(invalidConfidenceProfile, 'browse_task_list')
assertTrue(invalidConfidenceResult.success === false, '非法 perception.minConfidence 应失败')

let invalidVlmConfidenceProfile = createValidProfile()
invalidVlmConfidenceProfile.perception.vlmFallbackMinConfidence = 2
let invalidVlmConfidenceResult = AgentProfiles.validate(invalidVlmConfidenceProfile, 'browse_task_list')
assertTrue(invalidVlmConfidenceResult.success === false, '非法 perception.vlmFallbackMinConfidence 应失败')

let duplicateStageProfile = createValidProfile()
duplicateStageProfile.stages[1].id = duplicateStageProfile.stages[0].id
let duplicateStageResult = AgentProfiles.validate(duplicateStageProfile, 'browse_task_list')
assertTrue(duplicateStageResult.success === false, '重复 stage id 应失败')

let unknownStageToolProfile = createValidProfile()
unknownStageToolProfile.stages[0].allowedTools.push('action.unknown')
let unknownStageToolResult = AgentProfiles.validate(unknownStageToolProfile, 'browse_task_list')
assertTrue(unknownStageToolResult.success === false, '阶段 allowedTools 使用未授权工具应失败')

let emptyPageTypesProfile = createValidProfile()
emptyPageTypesProfile.stages[0].expectedPageTypes = []
let emptyPageTypesResult = AgentProfiles.validate(emptyPageTypesProfile, 'browse_task_list')
assertTrue(emptyPageTypesResult.success === false, '阶段 expectedPageTypes 为空应失败')

let badGuardrailsProfile = createValidProfile()
badGuardrailsProfile.guardrails.maxRecoveryAttempts = 0
let badGuardrailsResult = AgentProfiles.validate(badGuardrailsProfile, 'browse_task_list')
assertTrue(badGuardrailsResult.success === false, 'guardrails 正数阈值非法应失败')

let badCompletionProfile = createValidProfile()
badCompletionProfile.completion.successWhen = 'pageType == all_done'
let badCompletionResult = AgentProfiles.validate(badCompletionProfile, 'browse_task_list')
assertTrue(badCompletionResult.success === false, 'completion.successWhen 非数组应失败')

let badPromptsProfile = createValidProfile()
badPromptsProfile.prompts.workflow = '按阶段执行'
let badPromptsResult = AgentProfiles.validate(badPromptsProfile, 'browse_task_list')
assertTrue(badPromptsResult.success === false, 'prompts.workflow 非数组应失败')

let mismatchTaskProfile = cloneValue(createValidProfile())
let mismatchTaskResult = AgentProfiles.validate(mismatchTaskProfile, 'other_task')
assertTrue(mismatchTaskResult.success === false, 'profile.taskId 与保存目标不一致应失败')

console.log('AgentProfiles 测试通过')
