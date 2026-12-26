let AgentWorkflowConfigModule = require('../../vue_configs/js/components/configuration/AgentWorkflowConfig.js')
let helpers = AgentWorkflowConfigModule.helpers

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let sourceProfile = {
  taskId: 'browse_task_list',
  name: '看一看任务列表',
  enabled: true,
  taskFamily: 'task_browsing',
  experience: { enabled: true, maxResults: 2, minScore: 70 },
  runtime: { mode: 'hybrid', maxRounds: 80, maxNoProgressRounds: 5 },
  goal: '完成当前任务列表中的所有可执行看一看任务',
  maxRounds: 80,
  tools: ['state.observe', 'vision.recognize', 'action.tap'],
  observe: { includeOcr: true, includeAccessibility: true, includeVision: false },
  perception: { provider: 'bigmodel', promptCode: 'browse_task_page_perception', minConfidence: 0.55, timeout: 45000, mode: 'local_first', fallback: 'vlm', localMinConfidence: 0.72, fallbackWhen: ['local_unknown', 'local_low_confidence', 'local_no_coordinate'], localRules: { rewardKeywords: ['领取奖励'], taskEntryKeywords: ['去完成'], doneKeywords: ['全部完成'] } },
  logging: { includeCodeLocation: true, rawTextPreviewLength: 80 },
  stages: [{ id: 'find_task', name: '寻找任务', allowedTools: ['state.observe', 'vision.recognize', 'action.tap'], expectedPageTypes: ['task_list'] }],
  guardrails: { maxRounds: 80, maxRecoveryAttempts: 8, maxConsecutiveNoTask: 3, tapBounds: { minX: 0, minY: 0, maxXFromScreen: true, maxYFromScreen: true }, forbidden: ['不要点击支付'] },
  recovery: { popup: { strategy: 'close_or_back_then_observe', maxAttempts: 3 } },
  completion: { successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] },
  prompts: { system: '系统提示', role: '角色提示', workflow: ['按阶段执行'], success: '成功条件' },
  runtimeHints: { defaultStayMilliseconds: 15000 },
  workflowV2: { version: 2, entry: 'old', nodes: [{ id: 'old', type: 'finish' }] }
}

assertTrue(typeof helpers.createProfileDraft === 'function', '应导出 createProfileDraft')
assertTrue(typeof helpers.buildProfilePreview === 'function', '应导出 buildProfilePreview')
assertTrue(typeof helpers.createDefaultHybridProfile === 'function', '应导出 createDefaultHybridProfile')

let draft = helpers.createProfileDraft(sourceProfile, 'browse_task_list')
assertTrue(draft.taskId === 'browse_task_list', '草稿应保留 taskId')
assertTrue(draft.taskFamily === 'task_browsing', '草稿应保留 taskFamily')
assertTrue(draft.experience && draft.experience.maxResults === 2 && draft.experience.minScore === 70, '草稿应原样保留 experience 配置')
assertTrue(draft.runtime && draft.runtime.mode === 'hybrid', '草稿应保留已有 hybrid 模式')
assertTrue(JSON.stringify(draft.workflowV2) === JSON.stringify(sourceProfile.workflowV2), '草稿应保留 workflowV2 供显式纠正')
assertTrue(Array.isArray(draft.tools) && draft.tools.indexOf('vision.recognize') > -1, '草稿应保留 tools')
assertTrue(draft.observe.includeVision === false, 'local-first 草稿默认不应启用 includeVision')
assertTrue(draft.perception.mode === 'local_first', '草稿应保留 local_first 感知模式')
assertTrue(draft.perception.localMinConfidence === 0.72, '草稿应保留已有 localMinConfidence')
assertTrue(JSON.stringify(draft.perception.fallbackWhen) === JSON.stringify(sourceProfile.perception.fallbackWhen), '草稿应原样保留旧 fallbackWhen 项及顺序')
assertTrue(draft.perception.localDecision && Array.isArray(draft.perception.localDecision.certainty), '草稿应支持 localDecision')
assertTrue(draft.logging && draft.logging.includeCodeLocation === true, '草稿应支持 logging')
assertTrue(draft.perception.localRules && Array.isArray(draft.perception.localRules.rewardKeywords), '草稿应支持 localRules')
assertTrue(Array.isArray(draft.stages) && draft.stages[0].id === 'find_task', '草稿应保留 stages')
assertTrue(draft.taskFamily === 'task_browsing', '草稿应保留显式 taskFamily')
assertTrue(draft.experience.enabled === true && draft.experience.maxResults === 2 && draft.experience.minScore === 70, '草稿不得覆盖已有 experience 配置')

let legacySource = {
  taskId: 'legacy_task',
  unknownRoot: { keep: true },
  runtime: { maxRounds: 12 },
  perception: { provider: 'legacy_provider' }
}
let legacyDraft = helpers.createProfileDraft(legacySource, 'legacy_task')
assertTrue(typeof legacyDraft.taskFamily === 'undefined', 'UI 不应为存量 Profile 自行补 taskFamily')
;['experience', 'logging', 'recovery', 'prompts', 'runtimeHints'].forEach(function (fieldName) {
  assertTrue(typeof legacyDraft[fieldName] === 'undefined', 'UI 不应为存量 Profile 自行补可选字段 ' + fieldName)
})
assertTrue(legacyDraft.unknownRoot.keep === true, '草稿应保留未知顶层字段')
assertTrue(legacyDraft.runtime.maxRounds === 12 && legacyDraft.runtime.mode === 'hybrid', '草稿应保留已有 runtime 并固定 hybrid 模式')
assertTrue(legacyDraft.perception.provider === 'legacy_provider', '草稿应保留已有 perception 字段')
let legacyPreview = helpers.buildProfilePreview(legacyDraft)
;['experience', 'logging', 'recovery', 'prompts', 'runtimeHints'].forEach(function (fieldName) {
  assertTrue(typeof legacyPreview[fieldName] === 'undefined', '预览不应为存量 Profile 新增可选字段 ' + fieldName)
})
assertTrue(legacyPreview.unknownRoot.keep === true, '预览应保留未知字段')

draft.stages[0].id = 'changed'
assertTrue(sourceProfile.stages[0].id === 'find_task', 'createProfileDraft 应深拷贝 profile')

let preview = helpers.buildProfilePreview(draft)
assertTrue(preview.taskId === 'browse_task_list', '预览应保留 taskId')
assertTrue(JSON.stringify(preview) === JSON.stringify(draft), '预览只能复制，不得转换或删除任何草稿字段')
assertTrue(preview.workflowV2 !== draft.workflowV2 && preview.perception !== draft.perception, '预览中的旧字段也必须深拷贝')
let explicitLegacy = helpers.createProfileDraft({ taskId: 'old', runtime: { mode: 'react' }, workflowV2: false, perception: sourceProfile.perception })
assertTrue(explicitLegacy.runtime.mode === 'react' && explicitLegacy.workflowV2 === false, '草稿应保留显式非 hybrid 模式及假值旧字段')
let advancedProfile = helpers.applyAdvancedJson(draft, 'profile', JSON.stringify(explicitLegacy))
assertTrue(JSON.stringify(advancedProfile) === JSON.stringify(explicitLegacy), '完整高级 JSON 不得静默转换旧格式')
let advancedPerception = helpers.applyAdvancedJson(draft, 'perception', JSON.stringify(draft.perception))
assertTrue(JSON.stringify(advancedPerception.perception) === JSON.stringify(draft.perception), '分区高级 JSON 不得清除旧感知字段')
assertTrue(JSON.stringify(helpers.buildProfilePreview({ custom: true })) === '{"custom":true}', '预览不得补充 runtime 默认值')
preview.tools.push('action.sleep')
assertTrue(draft.tools.indexOf('action.sleep') === -1, 'buildProfilePreview 应深拷贝草稿')

let defaultProfile = helpers.createDefaultHybridProfile('new_task')
assertTrue(defaultProfile.taskId === 'new_task', '默认 Hybrid Profile 应使用传入 taskId')
assertTrue(typeof defaultProfile.taskFamily === 'undefined', '默认 Profile 缺省 taskFamily 时应按 taskId 隔离')
assertTrue(defaultProfile.experience && defaultProfile.experience.enabled === false, '默认 Profile 应显式关闭 experience')
assertTrue(defaultProfile.runtime.mode === 'hybrid', '默认 Hybrid Profile 应使用 hybrid runtime')
assertTrue(defaultProfile.observe.includeVision === false, '默认 Hybrid Profile 应关闭 state.observe 视觉')
assertTrue(defaultProfile.perception.mode === 'local_first', '默认 Hybrid Profile 应使用 local_first')
assertTrue(typeof defaultProfile.perception.localMinConfidence === 'undefined', '默认 Hybrid Profile 不应包含 localMinConfidence')
assertTrue(defaultProfile.perception.fallbackWhen.indexOf('local_low_confidence') === -1, '默认 Hybrid Profile 不应包含 local_low_confidence')
assertTrue(defaultProfile.perception.localDecision && Array.isArray(defaultProfile.perception.localDecision.riskLevel), '默认 Hybrid Profile 应包含 localDecision')
assertTrue(defaultProfile.logging && defaultProfile.logging.includeCodeLocation === true, '默认 Hybrid Profile 应包含 logging')
assertTrue(defaultProfile.perception.localRules && Array.isArray(defaultProfile.perception.localRules.taskEntryKeywords), '默认 Hybrid Profile 应包含 localRules')
assertTrue(defaultProfile.experience && defaultProfile.experience.enabled === false, '默认 Profile 应关闭经验召回')
assertTrue(Array.isArray(defaultProfile.stages) && defaultProfile.stages.length > 0, '默认 Hybrid Profile 应包含 stages')
assertTrue(defaultProfile.stages[0].expectedEffects && Array.isArray(defaultProfile.stages[0].expectedEffects.anyOf), '默认阶段应包含效果契约')
assertTrue(Array.isArray(defaultProfile.completion.successWhen), '默认 Hybrid Profile 应包含 completion.successWhen')
assertTrue(!defaultProfile.workflowV2, '默认 Hybrid Profile 不得包含 workflowV2')

let messages = helpers.collectValidationMessages({ success: false, errors: ['错误A'], warnings: ['警告B'] })
assertTrue(messages.length === 2, 'collectValidationMessages 应合并错误和警告')
assertTrue(messages[0].type === 'error' && messages[1].type === 'warning', 'collectValidationMessages 应标记消息类型')

let component = AgentWorkflowConfigModule.component
let initialData = component.data()
assertTrue(initialData.profileDraft && initialData.profileDraft.runtime.mode === 'hybrid', '组件应以 profileDraft 作为唯一编辑源')
assertTrue(typeof initialData.advancedEditorText === 'string' && typeof initialData.advancedEditorSection === 'string', '组件应使用隔离的高级 JSON 编辑状态')
let legacyComponentState = component.data()
legacyComponentState.selectedTaskId = 'legacy_task'
component.methods.setDraft.call(legacyComponentState, legacySource)
;['experience', 'logging', 'recovery', 'prompts', 'runtimeHints'].forEach(function (fieldName) {
  assertTrue(typeof legacyComponentState.profileDraft[fieldName] === 'undefined', '组件 setDraft 不应新增可选字段 ' + fieldName)
})
assertTrue(legacyComponentState.profileDraft.unknownRoot.keep === true, '组件统一草稿应保留未知字段')
assertTrue(typeof initialData.workflow === 'undefined', '组件不应再维护 workflow 状态')
assertTrue(typeof initialData.showNodeEditor === 'undefined', '组件不应再维护节点编辑弹窗')
assertTrue(typeof initialData.nodeTypeOptions === 'undefined', '组件不应再暴露节点类型选项')

assertTrue(component.computed && typeof component.computed.profileOptions === 'function', 'Profile 下拉选项应由 computed 提供')
assertTrue(component.computed && typeof component.computed.profilePreviewText === 'function', '应提供完整 Profile 预览')
assertTrue(component.computed && typeof component.computed.isDirty === 'function', '统一 profileDraft 应提供 dirty 比较')
assertTrue(!component.computed.workflowGraph, '组件不应再计算 workflowGraph')
assertTrue(component.methods && typeof component.methods.validateProfile === 'function', '组件应提供 validateProfile')
assertTrue(typeof component.methods.openAdvancedEditor === 'function' && typeof component.methods.applyAdvancedEditor === 'function', '组件应通过高级 JSON 编辑统一草稿')
assertTrue(!component.methods.validateWorkflow, '组件不应再调用 validateAgentWorkflow')
assertTrue(!component.methods.createVersion2Workflow, '组件不应再创建 version 2 草案')
assertTrue(!component.methods.addNode, '组件不应再新增旧 workflow 节点')

assertTrue(component.template.indexOf('Agent Hybrid Profile') > -1, '模板应展示 Hybrid Profile 标题')
assertTrue(component.template.indexOf('Perception') > -1, '模板应包含 Perception 配置')
assertTrue(component.template.indexOf('阶段流') > -1, '模板应包含阶段流配置')
assertTrue(component.template.indexOf('Guardrails') > -1, '模板应包含 Guardrails 配置')
assertTrue(component.template.indexOf('RuntimeHints') > -1, '模板应包含 RuntimeHints 配置')
assertTrue(component.template.indexOf('@click="validateProfile()"') > -1, '校验按钮不得把点击事件当成 Profile 入参')
assertTrue(component.template.indexOf(':disabled="savingProfile') > -1 && initialData.savingProfile === false, '保存按钮应绑定保存互斥状态')
assertTrue(component.template.indexOf('高级 JSON') > -1 && component.template.indexOf('advancedEditorText') > -1, '模板应提供统一草稿的高级 JSON 编辑入口')
assertTrue(component.template.indexOf('workflow.version') === -1, '模板不应支持 workflow.version')
assertTrue(component.template.indexOf('vlm_decide') === -1, '模板不应出现 vlm_decide')
assertTrue(component.template.indexOf('stateWrite') === -1, '模板不应出现 stateWrite')
assertTrue(component.template.indexOf('创建 version 2 草案') === -1, '模板不应出现 version 2 草案入口')
assertTrue(component.template.indexOf('图谱视图') === -1, '模板不应出现旧图谱视图')
assertTrue(component.template.indexOf('workflowGraph') === -1, '模板不应渲染 workflowGraph')
assertTrue(component.template.indexOf('validateAgentWorkflow') === -1, '模板不应引用旧校验入口')
assertTrue(component.template.indexOf('=>') === -1, '模板表达式不应使用箭头函数以兼容 WebView 编译')

console.log('AgentWorkflowConfig Hybrid Profile 数据结构测试通过')
