function agentProfileDeepClone (value) {
  if (typeof value === 'undefined' || value === null) return {}
  return JSON.parse(JSON.stringify(value))
}

function agentProfileStableStringify (value) {
  function sortValue (item) {
    if (Array.isArray(item)) return item.map(sortValue)
    if (item && typeof item === 'object') {
      let result = {}
      Object.keys(item).sort().forEach(function (key) { result[key] = sortValue(item[key]) })
      return result
    }
    return item
  }
  return JSON.stringify(sortValue(value))
}

function createDefaultHybridProfile (taskId) {
  taskId = taskId || 'browse_task_list'
  return {
    taskId: taskId, name: taskId, enabled: true,
    experience: { enabled: false, maxResults: 3, minScore: 60 },
    runtime: { mode: 'hybrid', maxRounds: 80, maxNoProgressRounds: 5 },
    goal: '', maxRounds: 80,
    tools: ['state.observe', 'vision.recognize'],
    observe: { includeOcr: true, includeAccessibility: true, includeVision: false },
    perception: {
      mode: 'local_first', primary: 'local', fallback: 'vlm', provider: 'bigmodel', promptCode: '', prompt: '',
      outputSchema: 'hybrid_page_perception', minConfidence: 0.55, vlmFallbackMinConfidence: 0.55, timeout: 45000,
      refreshPolicy: 'stage_or_page_change',
      fallbackWhen: ['local_unknown', 'local_no_actionable_target', 'local_conflict', 'accessibility_unavailable', 'ocr_unavailable', 'last_tool_failed'],
      localDecision: { certainty: ['deterministic', 'actionable', 'informational', 'unknown', 'conflict', 'risk'], riskLevel: ['safe', 'caution', 'danger'], actionability: ['direct', 'indirect', 'readonly', 'unsafe'] },
      localRules: { rewardKeywords: ['领取', '去领取', '领奖', '领取奖励', '立即领取'], taskEntryKeywords: ['看一看', '浏览', '去完成', '去看看', '逛一逛'], doneKeywords: ['全部完成', '暂无任务', '已完成', '没有更多', '今日已完成'], contentKeywords: ['继续浏览', '阅读', '倒计时', '浏览中'], popupRiskKeywords: ['授权', '允许', '同意', '支付', '安装', '打开', '登录'], safeCloseKeywords: ['关闭', '取消', '稍后', '返回'], thirdPartyPackagePolicy: 'non_alipay_as_third_party' }
    },
    logging: { includeCodeLocation: true, rawTextPreviewLength: 80, argumentPreviewLength: 120, promptPreview: false, observationPreview: true },
    stages: [{ id: 'default', name: '默认阶段', allowedTools: ['state.observe', 'vision.recognize'], expectedPageTypes: ['unknown'], expectedEffects: { anyOf: [{ type: 'pageTypeChanged' }] } }],
    guardrails: { maxRounds: 80, maxRecoveryAttempts: 8, maxSameActionRepeats: 2, maxSameCoordinateRepeats: 2, maxConsecutiveNoTask: 3, tapBounds: { minX: 0, minY: 0, maxXFromScreen: true, maxYFromScreen: true }, forbidden: [] },
    recovery: {}, completion: { successWhen: [], failWhen: [] }, prompts: { system: '', role: '', workflow: [] }, runtimeHints: {}
  }
}

function agentEnsureObject (profile, key, fallback) {
  if (!profile[key] || typeof profile[key] !== 'object' || Array.isArray(profile[key])) profile[key] = agentProfileDeepClone(fallback)
}
function agentFillDefaults (target, defaults) {
  Object.keys(defaults || {}).forEach(function (key) { if (typeof target[key] === 'undefined') target[key] = agentProfileDeepClone(defaults[key]) })
}
function createProfileDraft (profile, taskId) {
  let defaults = createDefaultHybridProfile(taskId || (profile && profile.taskId))
  let draft = agentProfileDeepClone(profile || {})
  draft.taskId = draft.taskId || taskId || defaults.taskId
  draft.name = draft.name || defaults.name
  draft.enabled = draft.enabled !== false
  draft.goal = typeof draft.goal === 'string' ? draft.goal : defaults.goal
  draft.maxRounds = typeof draft.maxRounds === 'number' ? draft.maxRounds : defaults.maxRounds
  ;['runtime', 'observe', 'perception', 'guardrails', 'completion'].forEach(function (key) { agentEnsureObject(draft, key, defaults[key]) })
  agentFillDefaults(draft.runtime, defaults.runtime)
  agentFillDefaults(draft.observe, defaults.observe); agentFillDefaults(draft.perception, defaults.perception)
  agentFillDefaults(draft.guardrails, defaults.guardrails); agentEnsureObject(draft.guardrails, 'tapBounds', defaults.guardrails.tapBounds); agentFillDefaults(draft.guardrails.tapBounds, defaults.guardrails.tapBounds)
  if (!Array.isArray(draft.tools)) draft.tools = agentProfileDeepClone(defaults.tools)
  if (!Array.isArray(draft.stages)) draft.stages = agentProfileDeepClone(defaults.stages)
  if (!Array.isArray(draft.completion.successWhen)) draft.completion.successWhen = []
  if (!Array.isArray(draft.completion.failWhen)) draft.completion.failWhen = []
  return draft
}
function buildProfilePreview (draft) {
  return agentProfileDeepClone(draft || {})
}
function validateAgentProfileFormat (profile) {
  let errors = []
  if (Object.prototype.hasOwnProperty.call(profile, 'workflowV2')) errors.push('workflowV2 已不支持，请在高级 JSON 中显式移除并修正为 Hybrid Profile')
  if (profile.runtime && Object.prototype.hasOwnProperty.call(profile.runtime, 'mode') && profile.runtime.mode !== 'hybrid') errors.push('runtime.mode 仅支持 hybrid，请在高级 JSON 中显式修正')
  return { success: errors.length === 0, errors: errors, warnings: [] }
}
function showAgentProfileValidation (context, result) {
  context.validationResult = result
  if (!result.success && context.expandedSections.indexOf('validation') < 0) context.expandedSections.push('validation')
  return result
}
function moveAgentStage (stages, from, to) {
  let copy = agentProfileDeepClone(Array.isArray(stages) ? stages : [])
  if (from < 0 || to < 0 || from >= copy.length || to >= copy.length || from === to) return copy
  let item = copy.splice(from, 1)[0]; copy.splice(to, 0, item); return copy
}
function createUniqueAgentStageId (stages, seed) {
  let base = String(seed || 'stage').replace(/[^a-zA-Z0-9_-]/g, '_') || 'stage'
  let used = {}; (stages || []).forEach(function (stage) { used[stage && stage.id] = true })
  let candidate = base; let index = 2
  while (used[candidate]) { candidate = base + '_' + index; index++ }
  return candidate
}
// Legacy experienceText editing is now provided by an isolated advanced editor over the single profileDraft source.
function applyAgentAdvancedJson (draft, section, text) {
  let parsed = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error((section === 'profile' ? 'Profile' : section) + ' 必须是 JSON 对象')
  let copy = agentProfileDeepClone(draft)
  if (section === 'profile') return createProfileDraft(parsed, parsed.taskId || copy.taskId)
  copy[section] = parsed
  return createProfileDraft(copy, copy.taskId)
}
function agentDragPoint (event) {
  let point = event && event.touches ? event.touches[0] : event
  return point && typeof point.clientX === 'number' && typeof point.clientY === 'number' ? { x: point.clientX, y: point.clientY } : null
}
function agentDragMovedBeyondThreshold (start, point, threshold) {
  if (!start || !point) return false
  let x = point.x - start.x; let y = point.y - start.y
  return Math.sqrt(x * x + y * y) > (threshold || 8)
}
function agentDragEdgeScrollDelta (clientY, viewportHeight, edgeSize, maxStep) {
  edgeSize = edgeSize || 64; maxStep = maxStep || 18
  if (clientY < edgeSize) return -Math.ceil(maxStep * (edgeSize - Math.max(0, clientY)) / edgeSize)
  if (clientY > viewportHeight - edgeSize) return Math.ceil(maxStep * (edgeSize - Math.max(0, viewportHeight - clientY)) / edgeSize)
  return 0
}
function locateAgentValidationMessage (message) {
  let text = String(message || '')
  let match = /stages\[(\d+)\]/.exec(text)
  if (match) return { section: 'stages', stageIndex: parseInt(match[1]) }
  let mappings = [['workflowV2', 'advanced'], ['runtime', 'runtime'], ['tools', 'tools'], ['observe', 'tools'], ['perception', 'perception'], ['guardrails', 'guardrails'], ['completion', 'completion'], ['experience', 'advanced'], ['recovery', 'advanced'], ['prompts', 'advanced'], ['runtimeHints', 'advanced'], ['logging', 'advanced']]
  for (let i = 0; i < mappings.length; i++) if (text.indexOf(mappings[i][0]) >= 0) return { section: mappings[i][1], stageIndex: null }
  return { section: 'validation', stageIndex: null }
}
function collectValidationMessages (result) {
  let messages = []
  ;((result && result.errors) || []).forEach(function (message) { messages.push({ type: 'error', message: message, location: locateAgentValidationMessage(message) }) })
  ;((result && result.warnings) || []).forEach(function (message) { messages.push({ type: 'warning', message: message, location: locateAgentValidationMessage(message) }) })
  return messages
}

let AgentWorkflowConfigHelpers = { createDefaultHybridProfile: createDefaultHybridProfile, createProfileDraft: createProfileDraft, buildProfilePreview: buildProfilePreview, stableStringify: agentProfileStableStringify, moveStage: moveAgentStage, createUniqueStageId: createUniqueAgentStageId, applyAdvancedJson: applyAgentAdvancedJson, dragMovedBeyondThreshold: agentDragMovedBeyondThreshold, dragEdgeScrollDelta: agentDragEdgeScrollDelta, locateValidationMessage: locateAgentValidationMessage, collectValidationMessages: collectValidationMessages }

let AgentWorkflowConfig = {
  name: 'AgentWorkflowConfig',
  mixins: typeof mixin_explicit_leave !== 'undefined' ? [mixin_methods, mixin_explicit_leave] : [],
  data: function () {
    let draft = createDefaultHybridProfile('browse_task_list')
    return {
      loading: false, loadError: '', saveError: '', uncertain: false,
      listLoadSequence: 0,
      profiles: [], selectedTaskId: '', loadedTaskId: '', profileDraft: draft,
      savedProfileSnapshot: agentProfileStableStringify(buildProfilePreview(draft)), draftNotice: '',
      expandedSections: ['basic', 'stages'], validationResult: { success: true, errors: [], warnings: [] },
      showStageEditor: false, editingStageIndex: -1, stageEditorDraft: {}, stagePageTypeInput: '', stageEffectMode: 'visual', stageEffectJson: '{}',
      showListEditor: false, listEditorTitle: '', listEditorPath: '', listEditorInput: '',
      showAdvancedEditor: false, advancedEditorSection: '', advancedEditorTitle: '', advancedEditorText: '', advancedEditorError: '',
      draggingStageIndex: -1, pendingStageDrag: null, stageDragTimer: null, stageDragListeners: null, lastPointerDragStart: 0,
      profileLoadSequence: 0, profileValidationSequence: 0, savingProfile: false
    }
  },
  computed: {
    profileOptions: function () { return (this.profiles || []).map(function (profile) { return { text: profile.name || profile.taskId, value: profile.taskId } }) },
    profilePreviewText: function () { return JSON.stringify(buildProfilePreview(this.profileDraft), null, 2) },
    validationMessages: function () { return collectValidationMessages(this.validationResult) },
    isDirty: function () { return agentProfileStableStringify(buildProfilePreview(this.profileDraft)) !== this.savedProfileSnapshot },
    stageErrors: function () { let result = {}; this.validationMessages.forEach(function (item) { if (item.type === 'error' && item.location.stageIndex !== null) result[item.location.stageIndex] = true }); return result },
    stageWarnings: function () { let result = {}; this.validationMessages.forEach(function (item) { if (item.type === 'warning' && item.location.stageIndex !== null) result[item.location.stageIndex] = true }); return result }
  },
  methods: {
    toastMessage: function (message) { if (typeof vant !== 'undefined' && vant.Toast) vant.Toast(message); else if (typeof console !== 'undefined') console.log(message) },
    requestNative: function (name, data) {
      return new Promise(function (resolve, reject) {
        let done = false
        let timer = setTimeout(function () { done = true; reject({ code: 'BRIDGE_TIMEOUT', message: '原生响应超时' }) }, 10000)
        Promise.resolve().then(function () {
          if (typeof $nativeApi === 'undefined' || !$nativeApi.request) throw new Error('native bridge 不可用')
          return $nativeApi.request(name, data || {})
        }).then(function (value) { if (!done) { done = true; clearTimeout(timer); resolve(value) } }, function (error) { if (!done) { done = true; clearTimeout(timer); reject(error) } })
      })
    },
    handleEditorBack: function () {
      if (this.showAdvancedEditor || this.showStageEditor) {
        this.toastMessage('请先应用编辑内容，或点击取消放弃本次弹层输入')
        return true
      }
      if (this.showListEditor) {
        if (this.listEditorInput) this.toastMessage('请先添加输入内容，或清空输入后关闭')
        else this.showListEditor = false
        return true
      }
      return false
    },
    confirmLeave: function () {
      if (this.handleEditorBack()) return Promise.resolve(false)
      return mixin_explicit_leave.methods.confirmLeave.call(this)
    },
    restoreSavedDraft: function () { this.profileDraft = JSON.parse(this.savedProfileSnapshot) },
    stageView: function (stage) { return stage && typeof stage === 'object' && !Array.isArray(stage) ? stage : {} },
    stagePages: function (stage) { return Array.isArray(this.stageView(stage).expectedPageTypes) ? stage.expectedPageTypes.join('、') : '未设置或格式错误' },
    confirmAction: function (title, message) { if (this.$dialog && this.$dialog.confirm) return this.$dialog.confirm({ title: title, message: message }); if (typeof window !== 'undefined' && window.confirm(message)) return Promise.resolve(); return Promise.reject(new Error('cancel')) },
    setDraft: function (profile, markSaved) { this.profileDraft = createProfileDraft(profile, this.selectedTaskId); if (markSaved !== false) this.savedProfileSnapshot = agentProfileStableStringify(buildProfilePreview(this.profileDraft)) },
    loadProfiles: function () {
      if (this.savingProfile || this.loading || this.uncertain) return Promise.resolve(false)
      let self = this; this.loading = true; this.loadError = ''
      let sequence = ++this.listLoadSequence
      return this.requestNative('listAgentProfiles', {}).then(function (resp) {
        if (sequence !== self.listLoadSequence) return false
        if (!Array.isArray(resp)) throw new Error('Profile 列表读取失败')
        self.profiles = resp.filter(function (item) { return item && typeof item.taskId === 'string' })
        if (!self.profiles.length) { self.selectedTaskId = ''; self.loadedTaskId = ''; return false }
        if (!self.profiles.some(function (item) { return item.taskId === self.selectedTaskId })) self.selectedTaskId = self.profiles[0].taskId
        return self.loadProfile(self.selectedTaskId)
      }).then(function (value) { if (sequence === self.listLoadSequence) self.loading = false; return value }, function (error) { if (sequence === self.listLoadSequence) { self.loading = false; self.loadError = (error && error.message) || '加载失败' }; return false })
    },
    loadProfile: function (taskId) {
      let self = this; taskId = taskId || this.selectedTaskId
      if (!taskId) return Promise.resolve(false)
      let sequence = ++this.profileLoadSequence
      return this.requestNative('readAgentProfile', { taskId: taskId }).then(function (profile) {
        if (sequence !== self.profileLoadSequence) return false
        if (!profile || typeof profile !== 'object' || Array.isArray(profile) || profile.error || profile.success === false || profile.taskId !== taskId) {
          self.selectedTaskId = self.loadedTaskId
          self.loadError = (profile && profile.error) || 'Profile 读取失败'
          self.toastMessage(self.loadError)
          return false
        }
        self.loadError = ''
        self.selectedTaskId = taskId; self.loadedTaskId = taskId
        self.setDraft(profile, true)
        let validation = showAgentProfileValidation(self, validateAgentProfileFormat(self.profileDraft))
        self.draftNotice = validation.success ? '' : '旧格式已原样保留，请通过高级 JSON 修正后再保存'
        return true
      }, function (error) {
        if (sequence !== self.profileLoadSequence) return false
        self.selectedTaskId = self.loadedTaskId
        self.loadError = (error && error.message) || String(error)
        self.toastMessage(self.loadError)
        return false
      })
    },
    onProfileSelection: function (taskId) {
      let self = this
      this.selectedTaskId = this.loadedTaskId
      return this.confirmLeave().then(function (ok) {
        if (ok) { self.selectedTaskId = taskId; return self.loadProfile(taskId) }
        return false
      })
    },
    openListEditor: function (title, path) { this.listEditorTitle = title; this.listEditorPath = path; this.listEditorInput = ''; this.showListEditor = true },
    listValue: function () { if (this.listEditorPath === 'tools') return this.profileDraft.tools; let parts = this.listEditorPath.split('.'); if (parts.length < 2 || !this.profileDraft[parts[0]] || !Array.isArray(this.profileDraft[parts[0]][parts[1]])) return []; return this.profileDraft[parts[0]][parts[1]] },
    addListItem: function () { let value = String(this.listEditorInput || '').trim(); let list = this.listValue(); if (value && list.indexOf(value) < 0) list.push(value); this.listEditorInput = '' },
    removeListItem: function (index) { this.listValue().splice(index, 1) },
    openNewStage: function () { this.editingStageIndex = -1; this.stageEditorDraft = { id: createUniqueAgentStageId(this.profileDraft.stages, 'stage'), name: '新阶段', allowedTools: [], expectedPageTypes: ['unknown'], expectedEffects: { anyOf: [{ type: 'pageTypeChanged' }] } }; this.prepareStageEditor() },
    editStage: function (index) { this.editingStageIndex = index; this.stageEditorDraft = agentProfileDeepClone(this.stageView(this.profileDraft.stages[index])); this.prepareStageEditor() },
    prepareStageEditor: function () { if (!Array.isArray(this.stageEditorDraft.allowedTools)) this.$set(this.stageEditorDraft, 'allowedTools', []); if (!Array.isArray(this.stageEditorDraft.expectedPageTypes)) this.$set(this.stageEditorDraft, 'expectedPageTypes', []); this.stageEffectJson = JSON.stringify(this.stageEditorDraft.expectedEffects || {}, null, 2); this.stageEffectMode = 'visual'; this.showStageEditor = true },
    addStagePageType: function () { let value = String(this.stagePageTypeInput || '').trim(); if (value && this.stageEditorDraft.expectedPageTypes.indexOf(value) < 0) this.stageEditorDraft.expectedPageTypes.push(value); this.stagePageTypeInput = '' },
    removeStagePageType: function (index) { this.stageEditorDraft.expectedPageTypes.splice(index, 1) },
    setCommonStageEffect: function (type) { this.$set(this.stageEditorDraft, 'expectedEffects', { anyOf: [{ type: type }] }); this.stageEffectJson = JSON.stringify(this.stageEditorDraft.expectedEffects, null, 2) },
    saveStageEditor: function () {
      let stage = agentProfileDeepClone(this.stageEditorDraft)
      if (!String(stage.id || '').trim() || !String(stage.name || '').trim()) { this.toastMessage('阶段 ID 和名称不能为空'); return }
      if (this.stageEffectMode === 'json') { try { stage.expectedEffects = JSON.parse(this.stageEffectJson) } catch (e) { this.toastMessage('Expected Effects JSON 解析失败：' + e.message); return } }
      stage.allowedTools = (stage.allowedTools || []).filter(function (tool) { return this.profileDraft.tools.indexOf(tool) >= 0 }, this)
      if (this.editingStageIndex < 0) this.profileDraft.stages.push(stage); else this.$set(this.profileDraft.stages, this.editingStageIndex, stage)
      this.showStageEditor = false
    },
    deleteStage: function (index) { let self = this; this.confirmAction('删除阶段？', '删除后无法撤销，确定继续吗？').then(function () { self.profileDraft.stages.splice(index, 1) }, function () {}) },
    moveStageBy: function (index, delta) { this.profileDraft.stages = moveAgentStage(this.profileDraft.stages, index, index + delta) },
    startStageDrag: function (index, event) {
      if (typeof document === 'undefined' || !event) return
      let isPointer = event.type === 'pointerdown'
      let now = Date.now()
      if (this.pendingStageDrag || this.draggingStageIndex >= 0) return
      if (!isPointer && now - this.lastPointerDragStart < 500) return
      if (isPointer) this.lastPointerDragStart = now
      this.endStageDrag()
      let point = agentDragPoint(event)
      if (!point) return
      let self = this
      this.pendingStageDrag = { index: index, start: point, pointerId: event.pointerId }
      let moveName = isPointer ? 'pointermove' : 'touchmove'; let endName = isPointer ? 'pointerup' : 'touchend'; let cancelName = isPointer ? 'pointercancel' : 'touchcancel'
      let move = function (moveEvent) { self.moveStageDrag(moveEvent) }; let end = function () { self.endStageDrag() }
      this.stageDragListeners = { moveName: moveName, endName: endName, cancelName: cancelName, move: move, end: end }
      document.addEventListener(moveName, move, isPointer ? false : { passive: false }); document.addEventListener(endName, end); document.addEventListener(cancelName, end)
      this.stageDragTimer = setTimeout(function () {
        if (!self.pendingStageDrag) return
        self.draggingStageIndex = self.pendingStageDrag.index
        if (document.body && document.body.classList) document.body.classList.add('stage-drag-active')
      }, 350)
    },
    moveStageDrag: function (event) {
      let point = agentDragPoint(event)
      if (!point || typeof document === 'undefined') return
      if (this.draggingStageIndex < 0) {
        if (this.pendingStageDrag && agentDragMovedBeyondThreshold(this.pendingStageDrag.start, point, 8)) this.endStageDrag()
        return
      }
      if (event.cancelable) event.preventDefault()
      if (typeof window !== 'undefined' && window.scrollBy) { let delta = agentDragEdgeScrollDelta(point.y, window.innerHeight || document.documentElement.clientHeight); if (delta) window.scrollBy(0, delta) }
      let target = document.elementFromPoint(point.x, point.y); let card = target && target.closest ? target.closest('[data-stage-index]') : null
      if (!card) return
      let to = parseInt(card.getAttribute('data-stage-index'))
      if (to !== this.draggingStageIndex) { this.profileDraft.stages = moveAgentStage(this.profileDraft.stages, this.draggingStageIndex, to); this.draggingStageIndex = to }
    },
    endStageDrag: function () {
      if (this.stageDragTimer) clearTimeout(this.stageDragTimer)
      this.stageDragTimer = null; this.pendingStageDrag = null; this.draggingStageIndex = -1
      if (typeof document !== 'undefined' && this.stageDragListeners) {
        document.removeEventListener(this.stageDragListeners.moveName, this.stageDragListeners.move); document.removeEventListener(this.stageDragListeners.endName, this.stageDragListeners.end); document.removeEventListener(this.stageDragListeners.cancelName, this.stageDragListeners.end)
      }
      this.stageDragListeners = null
      if (typeof document !== 'undefined' && document.body && document.body.classList) document.body.classList.remove('stage-drag-active')
    },
    openAdvancedEditor: function (section, title) { let value = section === 'profile' ? buildProfilePreview(this.profileDraft) : this.profileDraft[section]; if (typeof value === 'undefined') value = {}; this.advancedEditorSection = section; this.advancedEditorTitle = title; this.advancedEditorText = JSON.stringify(value, null, 2); this.advancedEditorError = ''; this.showAdvancedEditor = true },
    applyAdvancedEditor: function () { try { this.profileDraft = applyAgentAdvancedJson(this.profileDraft, this.advancedEditorSection, this.advancedEditorText); this.advancedEditorError = ''; this.showAdvancedEditor = false; showAgentProfileValidation(this, validateAgentProfileFormat(this.profileDraft)); this.draftNotice = '' } catch (e) { this.advancedEditorError = e.message; this.toastMessage('JSON 应用失败，草稿未修改') } },
    validateProfile: function (profile, taskId) {
      let self = this
      let preview = profile || buildProfilePreview(this.profileDraft)
      let validationTaskId = taskId || this.selectedTaskId
      let snapshot = agentProfileStableStringify(preview)
      let loadSequence = this.profileLoadSequence
      let sequence = this.profileValidationSequence = (this.profileValidationSequence || 0) + 1
      function displayIfCurrent (result) {
        // 校验返回值仍供原保存流程使用，但不能覆盖新草稿或新 Profile 的错误。
        if (sequence === self.profileValidationSequence && loadSequence === self.profileLoadSequence &&
            validationTaskId === self.selectedTaskId && snapshot === agentProfileStableStringify(buildProfilePreview(self.profileDraft))) {
          showAgentProfileValidation(self, result)
        }
        return result
      }
      let localResult = validateAgentProfileFormat(preview)
      if (!localResult.success) return Promise.resolve(displayIfCurrent(localResult))
      return Promise.resolve().then(function () {
        return self.requestNative('validateAgentProfile', { taskId: validationTaskId, profile: preview })
      }).then(function (resp) {
        return displayIfCurrent(resp || { success: false, errors: ['校验无返回'], warnings: [] })
      }, function (error) {
        return displayIfCurrent({ success: false, errors: [(error && error.message) || '校验请求失败'], warnings: [] })
      })
    },
    locateValidation: function (item) { let location = item.location; if (this.expandedSections.indexOf(location.section) < 0) this.expandedSections.push(location.section); let self = this; setTimeout(function () { let ref = location.stageIndex !== null ? self.$refs['stage-' + location.stageIndex] : self.$refs[location.section]; let target = Array.isArray(ref) ? ref[0] : ref; let element = target && target.$el ? target.$el : target; if (element && element.scrollIntoView) element.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, 80) },
    copyProfile: function () { if (typeof $app !== 'undefined' && $app.invoke) $app.invoke('copyText', { text: this.profilePreviewText }) },
    saveProfile: function () {
      if (this.savingProfile || this.uncertain || this.loading || !this.loadedTaskId) return Promise.resolve({ success: false, error: '尚未加载或保存状态未确认' })
      let self = this
      let taskId = this.selectedTaskId
      let loadSequence = this.profileLoadSequence
      let preview = buildProfilePreview(this.profileDraft)
      let savingSnapshot = agentProfileStableStringify(preview)
      function isCurrent () {
        return taskId === self.selectedTaskId && loadSequence === self.profileLoadSequence
      }
      let localResult = validateAgentProfileFormat(preview)
      if (!localResult.success) {
        showAgentProfileValidation(this, localResult)
        this.toastMessage('校验失败，已取消保存')
        return Promise.resolve(localResult)
      }
      this.savingProfile = true
      this.saveError = ''
      let writeDispatched = false
      return Promise.resolve().then(function () {
        return self.validateProfile(preview, taskId)
      }).then(function (validation) {
        // 切换、重载或销毁后不再派发写入；同一草稿内的新编辑留待下次保存。
        if (!isCurrent()) return { success: false, error: 'Profile 已切换，取消保存' }
        if (!validation || validation.success !== true) {
          self.toastMessage('校验失败，已取消保存')
          return validation
        }
        writeDispatched = true
        return self.requestNative('saveAgentProfile', { taskId: taskId, profile: preview }).then(function (resp) {
          if (!resp || resp.success !== true) {
            if (isCurrent()) { self.saveError = (resp && resp.error) || '保存失败，草稿保留'; self.toastMessage(self.saveError) }
            return resp
          }
          return self.requestNative('readAgentProfile', { taskId: taskId }).then(function (persisted) {
            if (!persisted || typeof persisted !== 'object' || Array.isArray(persisted) ||
                persisted.error || persisted.success === false || persisted.taskId !== taskId) {
              throw new Error('保存后读取失败，仍保留未保存状态')
            }
            if (!isCurrent()) return resp
            let draftUnchanged = agentProfileStableStringify(buildProfilePreview(self.profileDraft)) === savingSnapshot
            if (draftUnchanged) {
              self.loadedTaskId = taskId
              self.setDraft(persisted, true)
              showAgentProfileValidation(self, validateAgentProfileFormat(self.profileDraft))
            } else {
              self.savedProfileSnapshot = agentProfileStableStringify(buildProfilePreview(persisted))
            }
            self.toastMessage(draftUnchanged ? '保存成功' : '保存成功，后续修改仍未保存')
            return resp
          })
        })
      }).catch(function (error) {
        if (isCurrent()) {
          self.uncertain = writeDispatched
          self.saveError = writeDispatched ? '保存结果未知，草稿保留；请读取核对，不要重复保存' : '校验失败，已取消保存'
          self.toastMessage(self.saveError)
        }
        return { success: false, error: (error && error.message) || String(error) }
      }).then(function (result) {
        self.savingProfile = false
        return result
      })
    },
    verifySaveState: function () {
      if (!this.uncertain || this.savingProfile) return Promise.resolve(false)
      return this.requestNative('readAgentProfile', { taskId: this.loadedTaskId }).then(profile => {
        if (!profile || profile.error || profile.taskId !== this.loadedTaskId) throw new Error('读取失败')
        this.saveError = '已读取当前持久化内容，结果仍需核对；禁止自动重放。可复制草稿后重新进入。'
        return true
      }, () => { this.saveError = '保存状态读取失败，继续保留草稿与写入锁'; return false })
    },
    onBeforeUnload: function (event) { if (!this.isDirty && !this.showStageEditor && !this.showAdvancedEditor && !(this.showListEditor && this.listEditorInput)) return; event.preventDefault(); event.returnValue = '' }
  },
  beforeRouteLeave: function (to, from, next) { this.confirmLeave().then(function (ok) { next(ok) }) },
  mounted: function () { this.loadProfiles(); if (typeof window !== 'undefined') window.addEventListener('beforeunload', this.onBeforeUnload) },
  beforeDestroy: function () { this.profileLoadSequence++; this.listLoadSequence++; this.endStageDrag(); if (typeof window !== 'undefined') window.removeEventListener('beforeunload', this.onBeforeUnload) },
  template: `<div class="agent-profile-editor">
    <config-leave-dialog :value="leaveDialog" :saving="savingProfile" @save="saveAndLeave" @discard="discardAndLeave" @cancel="cancelLeave"/>
    <van-loading v-if="loading">正在加载 Profile</van-loading>
    <van-notice-bar v-if="loadError" :text="loadError"/>
    <van-notice-bar v-if="saveError" :text="saveError"/>
    <van-button v-if="loadError" :disabled="loading || savingProfile" @click="loadProfiles">重试加载</van-button>
    <van-button v-if="uncertain" @click="verifySaveState">读取保存状态</van-button>
    <van-empty v-if="!loading && !loadError && !profiles.length" description="暂无可用 Profile"/>
    <div class="agent-profile-header"><div><strong>Agent Hybrid Profile</strong><span class="dirty-badge" :class="{ dirty: isDirty }">{{ isDirty ? '未保存' : '已保存' }}</span></div><small>移动端可视化编辑 · 未识别字段会原样保留</small></div>
    <van-cell-group><van-cell title="Profile"><template #right-icon><van-dropdown-menu class="cell-dropdown"><van-dropdown-item v-model="selectedTaskId" :options="profileOptions" @change="onProfileSelection" /></van-dropdown-menu></template></van-cell><van-cell v-if="draftNotice" title="兼容提示" :label="draftNotice" /></van-cell-group>
    <van-collapse v-if="loadedTaskId" v-model="expandedSections">
      <van-collapse-item name="basic" title="基础信息" ref="basic"><van-cell title="任务 ID" :value="profileDraft.taskId || selectedTaskId"/><van-field data-config-anchor="cfg-agent-workflow-name" v-model="profileDraft.name" label="名称"/><switch-cell data-config-anchor="cfg-agent-workflow-enabled" title="启用" v-model="profileDraft.enabled"/><van-field data-config-anchor="cfg-agent-workflow-goal" v-model="profileDraft.goal" label="目标" type="textarea" autosize/><van-field data-config-anchor="cfg-agent-workflow-taskfamily" v-model="profileDraft.taskFamily" label="任务族"/><van-field v-model.number="profileDraft.maxRounds" label="最大轮次" type="number"/></van-collapse-item>
      <van-collapse-item name="runtime" title="Runtime" ref="runtime"><van-cell title="运行模式" :value="String(profileDraft.runtime.mode)"/><van-field v-model.number="profileDraft.runtime.maxRounds" label="最大轮次" type="number"/><van-field v-model.number="profileDraft.runtime.maxNoProgressRounds" label="无进展轮次" type="number"/></van-collapse-item>
      <van-collapse-item name="tools" title="Tools / Observe" ref="tools"><van-cell data-config-anchor="cfg-agent-workflow-toolstext" title="授权工具" is-link @click="openListEditor('授权工具', 'tools')"><template #label><van-tag v-for="tool in profileDraft.tools" :key="tool" class="agent-tag">{{tool}}</van-tag></template></van-cell><switch-cell data-config-anchor="cfg-agent-workflow-observe-includeocr" title="OCR" v-model="profileDraft.observe.includeOcr"/><switch-cell data-config-anchor="cfg-agent-workflow-observe-includeaccessibility" title="Accessibility" v-model="profileDraft.observe.includeAccessibility"/><switch-cell data-config-anchor="cfg-agent-workflow-observe-includevision" title="Vision" v-model="profileDraft.observe.includeVision"/></van-collapse-item>
      <van-collapse-item name="perception" title="Perception" ref="perception"><van-field data-config-anchor="cfg-agent-workflow-perception-mode" v-model="profileDraft.perception.mode" label="模式"/><van-field data-config-anchor="cfg-agent-workflow-perception-primary" v-model="profileDraft.perception.primary" label="主感知"/><van-field data-config-anchor="cfg-agent-workflow-perception-fallback" v-model="profileDraft.perception.fallback" label="回退"/><van-field data-config-anchor="cfg-agent-workflow-perception-provider" v-model="profileDraft.perception.provider" label="Provider"/><van-field data-config-anchor="cfg-agent-workflow-perception-promptcode" v-model="profileDraft.perception.promptCode" label="Prompt Code"/><van-field data-config-anchor="cfg-agent-workflow-perception-outputschema" v-model="profileDraft.perception.outputSchema" label="Schema"/><van-field v-model.number="profileDraft.perception.minConfidence" label="最低置信度" type="number"/><van-field v-model.number="profileDraft.perception.vlmFallbackMinConfidence" label="VLM 回退置信度" type="number"/><van-field v-model.number="profileDraft.perception.timeout" label="超时(ms)" type="number"/><van-field data-config-anchor="cfg-agent-workflow-perception-refreshpolicy" v-model="profileDraft.perception.refreshPolicy" label="刷新策略"/><van-field data-config-anchor="cfg-agent-workflow-perception-prompt" v-model="profileDraft.perception.prompt" label="提示词" type="textarea" autosize/><van-cell title="复杂 Perception JSON" is-link @click="openAdvancedEditor('perception', 'Perception JSON')"/></van-collapse-item>
      <van-collapse-item name="stages" title="阶段流" ref="stages"><div data-config-anchor="cfg-agent-workflow-stagestext" class="stage-flow"><div v-for="(stage,index) in profileDraft.stages" :key="String(stageView(stage).id || 'invalid') + '-' + index" :data-stage-index="index" :ref="'stage-' + index" class="stage-node" :class="{ invalid: stageErrors[index], warning: stageWarnings[index] && !stageErrors[index], dragging: draggingStageIndex === index }"><div class="stage-number">{{index+1}}</div><div class="stage-card" @click="editStage(index)"><div class="stage-title"><strong>{{stageView(stage).name || '未命名或异常阶段'}}</strong><small>{{stageView(stage).id}}</small></div><div><van-tag v-for="tool in (stageView(stage).allowedTools || [])" :key="tool" class="agent-tag">{{tool}}</van-tag></div><div class="stage-pages">页面：{{stagePages(stage) || '未设置'}}</div><div class="stage-actions" @click.stop><van-button size="mini" :disabled="index===0" @click="moveStageBy(index,-1)">上移</van-button><van-button size="mini" :disabled="index===profileDraft.stages.length-1" @click="moveStageBy(index,1)">下移</van-button><van-button size="mini" type="danger" @click="deleteStage(index)">删除</van-button><button type="button" class="drag-handle" aria-label="长按拖动排序" @pointerdown.stop="startStageDrag(index,$event)" @touchstart.stop="startStageDrag(index,$event)">↕</button></div></div></div></div><van-button data-config-anchor="cfg-agent-workflow-addstage" block icon="plus" @click="openNewStage">新增阶段</van-button></van-collapse-item>
      <van-collapse-item name="guardrails" title="Guardrails" ref="guardrails"><van-field v-model.number="profileDraft.guardrails.maxRounds" label="轮次限制" type="number"/><van-field v-model.number="profileDraft.guardrails.maxRecoveryAttempts" label="恢复重试" type="number"/><van-field v-model.number="profileDraft.guardrails.maxSameActionRepeats" label="重复动作" type="number"/><van-field v-model.number="profileDraft.guardrails.maxSameCoordinateRepeats" label="重复坐标" type="number"/><van-field v-model.number="profileDraft.guardrails.maxConsecutiveNoTask" label="连续无任务" type="number"/><van-field v-model.number="profileDraft.guardrails.tapBounds.minX" label="点击 minX" type="number"/><van-field v-model.number="profileDraft.guardrails.tapBounds.minY" label="点击 minY" type="number"/><switch-cell data-config-anchor="cfg-agent-workflow-guardrails-tapbounds-maxxfromscreen" title="X 上限为屏宽" v-model="profileDraft.guardrails.tapBounds.maxXFromScreen"/><switch-cell data-config-anchor="cfg-agent-workflow-guardrails-tapbounds-maxyfromscreen" title="Y 上限为屏高" v-model="profileDraft.guardrails.tapBounds.maxYFromScreen"/></van-collapse-item>
      <van-collapse-item name="completion" title="Completion" ref="completion"><van-cell title="成功条件" is-link @click="openListEditor('成功条件', 'completion.successWhen')"><template #label><van-tag v-for="item in profileDraft.completion.successWhen" :key="item" class="agent-tag">{{item}}</van-tag></template></van-cell><van-cell title="失败条件" is-link @click="openListEditor('失败条件', 'completion.failWhen')"><template #label><van-tag v-for="item in profileDraft.completion.failWhen" :key="item" class="agent-tag">{{item}}</van-tag></template></van-cell></van-collapse-item>
      <van-collapse-item name="advanced" title="高级 JSON" ref="advanced"><van-cell data-config-anchor="cfg-agent-workflow-experiencetext" title="Experience" is-link @click="openAdvancedEditor('experience','Experience JSON')"/><van-cell data-config-anchor="cfg-agent-workflow-recoverytext" title="Recovery" is-link @click="openAdvancedEditor('recovery','Recovery JSON')"/><van-cell data-config-anchor="cfg-agent-workflow-completiontext" title="Completion 完整对象" is-link @click="openAdvancedEditor('completion','Completion JSON')"/><van-cell data-config-anchor="cfg-agent-workflow-promptstext" title="Prompts" is-link @click="openAdvancedEditor('prompts','Prompts JSON')"/><van-cell data-config-anchor="cfg-agent-workflow-runtimehintstext" title="RuntimeHints" is-link @click="openAdvancedEditor('runtimeHints','RuntimeHints JSON')"/><van-cell data-config-anchor="cfg-agent-workflow-loggingtext" title="Logging" is-link @click="openAdvancedEditor('logging','Logging JSON')"/><van-cell title="完整 Profile JSON" is-link @click="openAdvancedEditor('profile','完整 Profile JSON')"/></van-collapse-item>
      <van-collapse-item name="preview" title="预览与保存"><van-field :value="profilePreviewText" class="profile-json-preview" type="textarea" autosize readonly/><div class="editor-button-row"><van-button data-config-anchor="cfg-agent-workflow-validateprofile" @click="validateProfile()">校验</van-button><van-button data-config-anchor="cfg-agent-workflow-copyprofile" @click="copyProfile">复制 JSON</van-button><van-button data-config-anchor="cfg-agent-workflow-saveprofile" type="primary" :loading="savingProfile" :disabled="savingProfile || uncertain || loading" @click="saveProfile">保存</van-button></div></van-collapse-item>
      <van-collapse-item name="validation" title="校验结果" ref="validation"><van-cell v-if="!validationMessages.length" title="暂无错误或警告"/><van-cell v-for="(item,index) in validationMessages" :key="index" is-link @click="locateValidation(item)" :title="item.type === 'error' ? '错误' : '警告'" :label="item.message" :class="'validation-' + item.type"/></van-collapse-item>
    </van-collapse>
    <van-popup v-model="showListEditor" :close-on-click-overlay="false" :close-on-popstate="false" position="bottom" round class="agent-editor-popup"><h3>{{listEditorTitle}}</h3><div class="tag-editor"><van-tag v-for="(item,index) in listValue()" :key="item + index" closeable class="agent-tag" @close="removeListItem(index)">{{item}}</van-tag></div><van-field v-model="listEditorInput" label="新增" @keyup.enter="addListItem"><template #button><van-button size="small" @click="addListItem">添加</van-button></template></van-field><van-button block type="primary" @click="showListEditor=false">完成</van-button></van-popup>
    <van-popup v-model="showStageEditor" :close-on-click-overlay="false" :close-on-popstate="false" position="bottom" round class="agent-editor-popup stage-editor-popup"><h3>{{editingStageIndex < 0 ? '新增阶段' : '编辑阶段'}}</h3><van-field v-model="stageEditorDraft.id" label="阶段 ID"/><van-field v-model="stageEditorDraft.name" label="名称"/><van-cell title="允许工具"/><van-checkbox-group v-model="stageEditorDraft.allowedTools" class="stage-tool-options"><van-checkbox v-for="tool in profileDraft.tools" :key="tool" :name="tool">{{tool}}</van-checkbox></van-checkbox-group><van-cell title="预期页面类型"/><div class="tag-editor"><van-tag v-for="(item,index) in stageEditorDraft.expectedPageTypes" :key="item + index" closeable class="agent-tag" @close="removeStagePageType(index)">{{item}}</van-tag></div><van-field v-model="stagePageTypeInput" placeholder="输入页面类型"><template #button><van-button size="small" @click="addStagePageType">添加</van-button></template></van-field><van-cell title="Expected Effects"><template #right-icon><van-switch v-model="stageEffectMode" active-value="json" inactive-value="visual" size="20"/></template></van-cell><div v-if="stageEffectMode==='visual'" class="common-effects"><van-button size="small" @click="setCommonStageEffect('pageTypeChanged')">页面变化</van-button><van-button size="small" @click="setCommonStageEffect('stageChanged')">阶段变化</van-button><van-button size="small" @click="setCommonStageEffect('completionMatched')">完成匹配</van-button></div><van-field v-else v-model="stageEffectJson" type="textarea" rows="8" label="Effects JSON"/><div class="editor-button-row"><van-button @click="showStageEditor=false">取消</van-button><van-button type="primary" @click="saveStageEditor">应用</van-button></div></van-popup>
    <van-popup v-model="showAdvancedEditor" :close-on-click-overlay="false" :close-on-popstate="false" position="bottom" round class="agent-editor-popup advanced-editor-popup"><h3>{{advancedEditorTitle}}</h3><van-field v-model="advancedEditorText" type="textarea" rows="16" class="advanced-json-input"/><div v-if="advancedEditorError" class="json-error">{{advancedEditorError}}</div><div class="editor-button-row"><van-button @click="showAdvancedEditor=false">取消</van-button><van-button type="primary" @click="applyAdvancedEditor">解析并应用</van-button></div></van-popup>
  </div>`
}
if (typeof Vue !== 'undefined') Vue.component('agent-workflow-config', function (resolve) { resolve(AgentWorkflowConfig) })
if (typeof module !== 'undefined' && module.exports) module.exports = { component: AgentWorkflowConfig, helpers: AgentWorkflowConfigHelpers }
