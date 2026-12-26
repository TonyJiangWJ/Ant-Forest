#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const loaded = require('../js/components/configuration/AgentWorkflowConfig.js')
const helpers = loaded.helpers
function ok (value, message) { if (!value) throw new Error(message) }
function equal (actual, expected, message) { ok(JSON.stringify(actual) === JSON.stringify(expected), message + '：' + JSON.stringify(actual)) }

const original = { taskId: 'demo', name: 'Demo', customRoot: { keep: true }, runtime: { customRuntime: 7 }, perception: { customPerception: 'yes' }, stages: [{ id: 'a', name: 'A', allowedTools: ['state.observe'], expectedPageTypes: ['one'], customStage: 1 }], tools: ['state.observe'], workflowV2: { old: true } }
const draft = helpers.createProfileDraft(original, 'demo')
ok(draft !== original && draft.customRoot.keep && draft.runtime.customRuntime === 7 && draft.stages[0].customStage === 1, '草稿应深拷贝并保留未知字段')
equal(draft.workflowV2, original.workflowV2, '草稿应保留 workflowV2 等待显式纠正')
const preview = helpers.buildProfilePreview(draft)
equal(preview, draft, '预览应仅复制草稿')
equal(helpers.buildProfilePreview({ custom: true }), { custom: true }, '预览不得补 runtime 或转换格式')
const validOriginal = Object.assign({}, original)
delete validOriginal.workflowV2
const validDraft = helpers.createProfileDraft(validOriginal, 'demo')
;['experience', 'logging', 'recovery', 'prompts', 'runtimeHints'].forEach(function (fieldName) {
  ok(typeof draft[fieldName] === 'undefined', '存量草稿不应隐式新增可选字段 ' + fieldName)
  ok(typeof preview[fieldName] === 'undefined', '存量预览不应隐式新增可选字段 ' + fieldName)
})
const defaultProfile = helpers.createDefaultHybridProfile('new_demo')
ok(defaultProfile.experience && defaultProfile.logging && defaultProfile.recovery && defaultProfile.prompts && defaultProfile.runtimeHints, '新建默认 Profile 应保留合理的可选字段默认值')

const stages = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
equal(helpers.moveStage(stages, 0, 2).map(item => item.id), ['b', 'c', 'a'], '排序应只改变数组顺序')
equal(stages.map(item => item.id), ['a', 'b', 'c'], '排序不得修改原数组')
ok(helpers.createUniqueStageId([{ id: 'stage' }, { id: 'stage_2' }], 'stage') === 'stage_3', '应生成唯一阶段 ID')

const beforeInvalid = helpers.stableStringify(draft)
let invalidFailed = false
try { helpers.applyAdvancedJson(draft, 'recovery', '{bad') } catch (e) { invalidFailed = true }
ok(invalidFailed && helpers.stableStringify(draft) === beforeInvalid, '高级 JSON 失败不得修改草稿')
const advanced = helpers.applyAdvancedJson(draft, 'recovery', '{"strategy":"back"}')
ok(advanced.recovery.strategy === 'back' && typeof draft.recovery === 'undefined', '高级 JSON 应原子应用到副本且不修改原草稿')
;['null', '[]', '"text"'].forEach(function (text) {
  let typeFailed = false
  try { helpers.applyAdvancedJson(draft, 'recovery', text) } catch (e) { typeFailed = /必须是 JSON 对象/.test(e.message) }
  ok(typeFailed && helpers.stableStringify(draft) === beforeInvalid, '对象分区应拒绝非对象且保留草稿：' + text)
})
ok(!helpers.dragMovedBeyondThreshold({ x: 10, y: 10 }, { x: 15, y: 15 }, 8), '阈值内移动应继续等待长按')
ok(helpers.dragMovedBeyondThreshold({ x: 10, y: 10 }, { x: 20, y: 10 }, 8), '明显移动应取消长按')
ok(helpers.dragEdgeScrollDelta(5, 800) < 0 && helpers.dragEdgeScrollDelta(795, 800) > 0 && helpers.dragEdgeScrollDelta(400, 800) === 0, '边缘拖动应按方向自动滚动')

let location = helpers.locateValidationMessage('stages[2].allowedTools 使用未授权工具')
ok(location.section === 'stages' && location.stageIndex === 2, '应定位阶段校验消息')
ok(helpers.locateValidationMessage('guardrails.maxRounds 必须是正数').section === 'guardrails', '应定位折叠分区')
ok(helpers.stableStringify({ b: 1, a: 2 }) === helpers.stableStringify({ a: 2, b: 1 }), 'dirty 快照应稳定序列化')

const source = fs.readFileSync(path.join(__dirname, '../js/components/configuration/AgentWorkflowConfig.js'), 'utf8')
;['listAgentProfiles', 'readAgentProfile', 'validateAgentProfile', 'saveAgentProfile'].forEach(function (bridge) { ok(source.indexOf("'" + bridge + "'") >= 0, '应保留 Bridge 合约 ' + bridge) })
ok(!/stagesText\s*[:=]/.test(source), '不应保留 stagesText 双数据源')
ok(source.indexOf('beforeRouteLeave') >= 0 && source.indexOf('beforeunload') >= 0, '应保护未保存修改')

async function testComponentBehaviors () {
  const methods = loaded.component.methods
  const legacyProfiles = [
    Object.assign({}, validDraft, { workflowV2: { old: true } }),
    Object.assign({}, validDraft, { workflowV2: null }),
    Object.assign({}, validDraft, { workflowV2: false })
  ]
  ;['react', 'workflow', '', null, false, 0].forEach(function (mode) {
    legacyProfiles.push(Object.assign({}, validDraft, { runtime: { mode: mode } }))
  })
  for (const legacy of legacyProfiles) {
    let calls = []
    let context = Object.assign(loaded.component.data(), methods, {
      selectedTaskId: 'demo',
      requestNative: function (name) { calls.push(name); return Promise.resolve(name === 'readAgentProfile' ? legacy : { success: true }) },
      toastMessage: function () {}
    })
    const inputSnapshot = helpers.stableStringify(legacy)
    ok(await context.loadProfile('demo'), '旧格式应仍可加载为草稿')
    equal(calls, ['readAgentProfile'], '加载不得写入或依赖 native 校验桩')
    ok(!context.validationResult.success && context.validationResult.errors.length > 0 && context.expandedSections.indexOf('validation') >= 0, '加载旧格式必须立即展示错误')
    ok(context.draftNotice.indexOf('原样保留') >= 0, '加载提示不得宣称已转换')
    const loadedSnapshot = helpers.stableStringify(context.profileDraft)
    const savedSnapshot = context.savedProfileSnapshot
    context.openAdvancedEditor('profile', '完整 Profile JSON')
    equal(JSON.parse(context.advancedEditorText), context.profileDraft, '高级编辑应展示未转换草稿')
    const editorText = context.advancedEditorText
    context.applyAdvancedEditor()
    ok(context.advancedEditorText === editorText && helpers.stableStringify(context.profileDraft) === loadedSnapshot, '应用高级编辑不得清理或改写输入')
    calls = []
    ok(!(await context.validateProfile()).success, '旧格式校验应本地失败')
    ok(!(await context.saveProfile()).success, '旧格式保存应本地失败')
    equal(calls, [], '旧格式校验和保存不得产生任何 Bridge 调用')
    context.validateProfile = function () { throw new Error('不应依赖替换后的校验方法') }
    ok(!(await context.saveProfile()).success, '保存入口应独立阻断旧格式')
    equal(calls, [], '独立保存阻断必须零 Bridge 写入')
    ok(context.savedProfileSnapshot === savedSnapshot && helpers.stableStringify(context.profileDraft) === loadedSnapshot, '拒绝保存不得改变草稿或保存基线')
    ok(helpers.stableStringify(legacy) === inputSnapshot, '完整编辑链路不得修改加载源对象')
    context.openAdvancedEditor('profile', '完整 Profile JSON')
    const corrected = JSON.parse(context.advancedEditorText)
    delete corrected.workflowV2
    corrected.runtime.mode = 'hybrid'
    context.advancedEditorText = JSON.stringify(corrected)
    context.applyAdvancedEditor()
    ok(context.validationResult.success, '高级编辑允许显式纠正旧格式')
    context.validateProfile = methods.validateProfile
    context.requestNative = function (name) { calls.push(name); return Promise.resolve(name === 'readAgentProfile' ? corrected : { success: true }) }
    ok((await context.saveProfile()).success, '显式纠正后应允许正常保存')
    equal(calls, ['validateAgentProfile', 'saveAgentProfile', 'readAgentProfile'], '纠正后必须校验、保存并读回')
  }
  let requests = []
  let saveContext = {
    selectedTaskId: 'demo', loadedTaskId: 'demo', profileDraft: validDraft, savedProfileSnapshot: 'old', expandedSections: [],
    validateProfile: methods.validateProfile,
    requestNative: function (name) { requests.push(name); if (name === 'validateAgentProfile') return Promise.resolve({ success: true }); if (name === 'saveAgentProfile') return Promise.resolve({ success: true, profile: { name: 'bridge-response-must-not-win' } }); return Promise.resolve(Object.assign({}, validOriginal, { name: 'Persisted' })) },
    setDraft: methods.setDraft, toastMessage: function () {}
  }
  await methods.saveProfile.call(saveContext)
  equal(requests, ['validateAgentProfile', 'saveAgentProfile', 'readAgentProfile'], '保存成功后必须重新读取持久化 Profile')
  ok(saveContext.profileDraft.name === 'Persisted' && saveContext.savedProfileSnapshot !== 'old', '已保存状态必须来自实际读回结果')

  let failedContext = Object.assign({}, saveContext, { savedProfileSnapshot: 'still-dirty', requestNative: function (name) { return name !== 'readAgentProfile' ? Promise.resolve({ success: true }) : Promise.reject(new Error('read failed')) } })
  await methods.saveProfile.call(failedContext)
  ok(failedContext.savedProfileSnapshot === 'still-dirty', '保存后读回失败不得标记已保存')

  const perceptionProfile = helpers.createDefaultHybridProfile('perception_demo')
  perceptionProfile.perception.localMinConfidence = 0.72
  perceptionProfile.perception.fallbackWhen = ['local_unknown', 'local_low_confidence', 'local_no_coordinate']
  let perceptionPayloads = []
  const perceptionContext = Object.assign(loaded.component.data(), methods, {
    selectedTaskId: 'perception_demo', loadedTaskId: 'perception_demo', profileDraft: perceptionProfile,
    requestNative: function (name, data) {
      if (name !== 'readAgentProfile') perceptionPayloads.push(data.profile)
      return Promise.resolve(name === 'readAgentProfile' ? perceptionProfile : { success: true })
    },
    toastMessage: function () {}
  })
  ok((await perceptionContext.saveProfile()).success, '已有感知字段应保留并交由 native 完整校验')
  equal(perceptionPayloads, [perceptionProfile, perceptionProfile], '校验和保存必须保留已有旧感知字段')

  let savedPayload = null
  let raceDraft = helpers.createProfileDraft(validOriginal, 'demo')
  let raceContext = {
    selectedTaskId: 'demo', loadedTaskId: 'demo', profileDraft: raceDraft, savedProfileSnapshot: 'old', expandedSections: [],
    validateProfile: methods.validateProfile, setDraft: methods.setDraft, toastMessage: function () {},
    requestNative: function (name, data) {
      if (name === 'validateAgentProfile') { raceContext.profileDraft.name = 'Edited While Saving'; raceContext.profileDraft.runtime.mode = 'react'; raceContext.profileDraft.workflowV2 = { edited: true }; return Promise.resolve({ success: true }) }
      if (name === 'saveAgentProfile') { savedPayload = data.profile; return Promise.resolve({ success: true }) }
      return Promise.resolve(Object.assign({}, validOriginal, { name: 'Persisted Snapshot' }))
    }
  }
  await methods.saveProfile.call(raceContext)
  ok(savedPayload.name === original.name, '保存必须使用校验时固定的同一快照')
  ok(raceContext.profileDraft.name === 'Edited While Saving', '保存期间产生的新修改不得被读回结果覆盖')
  ok(savedPayload.runtime.mode === 'hybrid' && !Object.prototype.hasOwnProperty.call(savedPayload, 'workflowV2'), '保存不得混入校验期间新增的旧格式字段')
  ok(raceContext.profileDraft.runtime.mode === 'react' && raceContext.profileDraft.workflowV2.edited, '竞态中新增的旧格式字段应保留在未保存草稿中')
  ok(loaded.component.computed.isDirty.call(raceContext), '竞态后草稿仍应标记为未保存')
  ok(raceContext.savedProfileSnapshot === helpers.stableStringify(helpers.buildProfilePreview(Object.assign({}, validOriginal, { name: 'Persisted Snapshot' }))), '读回内容应成为已保存基线并保留后续 dirty 修改')

  let resolvers = {}
  let loadContext = { selectedTaskId: 'old', loadedTaskId: 'old', profileLoadSequence: 0, expandedSections: [], requestNative: function (name, data) { return new Promise(function (resolve, reject) { resolvers[data.taskId] = { resolve: resolve, reject: reject } }) }, setDraft: methods.setDraft, toastMessage: function () {}, validationResult: {}, draftNotice: '' }
  let first = methods.loadProfile.call(loadContext, 'first'); let second = methods.loadProfile.call(loadContext, 'second')
  resolvers.second.resolve(Object.assign({}, original, { taskId: 'second', name: 'Second' })); await second
  resolvers.first.resolve(Object.assign({}, original, { taskId: 'first', name: 'First' })); await first
  ok(loadContext.selectedTaskId === 'second' && loadContext.profileDraft.name === 'Second', '较旧读取响应不得覆盖最新切换')
  let rejected = methods.loadProfile.call(loadContext, 'broken'); resolvers.broken.reject(new Error('broken')); await rejected
  ok(loadContext.selectedTaskId === 'second', 'Profile 读取拒绝后应恢复已加载选择')

  // 使用真实 Bridge 方法体与 ProfileStore，所有配置仅存于内存；禁止默认文件适配器。
  const vm = require('vm')
  const AgentProfiles = require('../../lib/agent/profiles/AgentProfiles.js')
  const bridgeSource = fs.readFileSync(path.join(__dirname, '../../lib/BridgeHandler.js'), 'utf8')
  const bridgeStart = bridgeSource.indexOf('    listAgentProfiles:')
  const bridgeEnd = bridgeSource.indexOf('    saveConfigs:', bridgeStart)
  ok(bridgeStart >= 0 && bridgeEnd > bridgeStart, '应定位真实 Profile Bridge 方法')
  let stored = helpers.createDefaultHybridProfile('demo')
  stored.completion = { successWhen: ['done'], failWhen: ['failed'] }
  let storedText = JSON.stringify(stored)
  let writes = 0
  const store = new AgentProfiles.ProfileStore({
    baseDir: '/synthetic-ui-profiles',
    fileAccess: {
      exists: function (file) { ok(file === '/synthetic-ui-profiles/demo.json', '只允许合成 Profile'); return true },
      read: function (file) { ok(file === '/synthetic-ui-profiles/demo.json', '只允许合成读取'); return storedText },
      copy: function () { writes++; return true },
      write: function (file, text) { ok(file === '/synthetic-ui-profiles/demo.json', '只允许合成写入'); writes++; storedText = text }
    }
  })
  const bridge = vm.runInNewContext('({' + bridgeSource.slice(bridgeStart, bridgeEnd) + '})', {
    AgentProfiles: AgentProfiles, agentProfileStore: store,
    postBridgeResult: function (callback, action) {
      try { callback(action()) } catch (error) { callback({ success: false, error: error.message }) }
    }
  })
  function callBridge (name, data) { return new Promise(resolve => bridge[name](data, resolve)) }
  const realContext = Object.assign(loaded.component.data(), methods, {
    selectedTaskId: 'demo', requestNative: callBridge, toastMessage: function () {}
  })
  await realContext.loadProfile('demo')
  realContext.profileDraft.name = '真实链路编辑'
  ok((await realContext.saveProfile()).success && JSON.parse(storedText).name === '真实链路编辑', '真实校验→存储→读回应闭环')
  ok(!loaded.component.computed.isDirty.call(realContext), '真实读回后应清除 dirty')
  for (const legacy of legacyProfiles) {
    const before = storedText
    const writesBefore = writes
    ok(!(await callBridge('saveAgentProfile', { taskId: 'demo', profile: legacy })).success, '绕过 UI 直接 Bridge 保存仍应拒绝旧格式')
    ok(storedText === before && writes === writesBefore, 'native 旧格式拒绝必须零备份/写入')
  }

  function deferred () {
    let resolve, reject
    const promise = new Promise(function (yes, no) { resolve = yes; reject = no })
    return { promise: promise, resolve: resolve, reject: reject }
  }
  function makeContext (request) {
    return Object.assign(loaded.component.data(), methods, {
      selectedTaskId: 'demo', loadedTaskId: 'demo', profileDraft: helpers.createProfileDraft(validOriginal, 'demo'),
      savedProfileSnapshot: 'baseline', requestNative: request, toastMessage: function () {}
    })
  }
  for (const phase of ['validateAgentProfile', 'saveAgentProfile', 'readAgentProfile']) {
    for (const sync of [false, true]) {
      const context = makeContext(function (name) {
        if (name === phase) {
          if (sync) throw new Error('synthetic failure')
          return Promise.reject(new Error('synthetic failure'))
        }
        return Promise.resolve({ success: true })
      })
      const before = helpers.stableStringify(context.profileDraft)
      ok(!(await context.saveProfile()).success, '异常应报告失败：' + phase)
      ok(context.savedProfileSnapshot === 'baseline' && helpers.stableStringify(context.profileDraft) === before, '失败不得丢草稿或清 dirty')
      ok(!context.savingProfile, '异常后必须释放保存互斥')
    }
  }
  for (const invalidRead of [null, {}, [], { success: false }, { error: 'read failed' }, { taskId: 'other' }]) {
    const context = makeContext(name => Promise.resolve(name === 'readAgentProfile' ? invalidRead : { success: true }))
    ok(!(await context.saveProfile()).success && context.savedProfileSnapshot === 'baseline', '无效读回不得标记已保存')
  }

  const pendingValidation = deferred()
  let validationCalls = []
  const pendingContext = makeContext(function (name) {
    validationCalls.push(name)
    return pendingValidation.promise
  })
  const pendingSave = pendingContext.saveProfile()
  await Promise.resolve(); await Promise.resolve()
  ok(!(await pendingContext.saveProfile()).success, '同一组件不得并发派发保存')
  pendingContext.selectedTaskId = 'other'
  pendingContext.profileLoadSequence++
  pendingContext.validationResult = { success: false, errors: ['新页面错误'] }
  pendingValidation.resolve({ success: true })
  ok(!(await pendingSave).success, '校验期间切换后必须取消旧保存')
  equal(validationCalls, ['validateAgentProfile'], '失效校验之后不得写入')
  equal(pendingContext.validationResult.errors, ['新页面错误'], '旧校验不得覆盖新页面错误')

  const pendingRead = deferred()
  const readStarted = deferred()
  const lateContext = makeContext(function (name) {
    if (name === 'readAgentProfile') { readStarted.resolve(); return pendingRead.promise }
    return Promise.resolve({ success: true })
  })
  const lateSave = lateContext.saveProfile()
  await readStarted.promise
  lateContext.profileLoadSequence += 2 // A→B→A，taskId 相同也不是同一加载身份。
  lateContext.profileDraft.name = '重新加载后的新草稿'
  lateContext.savedProfileSnapshot = 'new-baseline'
  pendingRead.resolve(validOriginal)
  await lateSave
  ok(lateContext.profileDraft.name === '重新加载后的新草稿' && lateContext.savedProfileSnapshot === 'new-baseline', '旧读回不得污染同 ID 新加载基线')

  const pendingWrite = deferred()
  const writeStarted = deferred()
  let writePreview
  const writeContext = makeContext(function (name, data) {
    if (name === 'saveAgentProfile') {
      writePreview = data.profile
      writeStarted.resolve()
      return pendingWrite.promise
    }
    return Promise.resolve(name === 'readAgentProfile' ? writePreview : { success: true })
  })
  const writeSave = writeContext.saveProfile()
  await writeStarted.promise
  writeContext.profileDraft.name = '写入期间继续编辑'
  pendingWrite.resolve({ success: true })
  await writeSave
  ok(writeContext.profileDraft.name === '写入期间继续编辑' && writePreview.name === validOriginal.name, '写入期间编辑不得混入提交或被覆盖')
  ok(loaded.component.computed.isDirty.call(writeContext), '写入期间新编辑必须保持 dirty')

  const destroyValidation = deferred()
  let destroyCalls = []
  const destroyedContext = makeContext(function (name) { destroyCalls.push(name); return destroyValidation.promise })
  const destroyedSave = destroyedContext.saveProfile()
  await Promise.resolve(); await Promise.resolve()
  loaded.component.beforeDestroy.call(destroyedContext)
  destroyValidation.resolve({ success: true })
  ok(!(await destroyedSave).success, '销毁后不得继续派发保存')
  equal(destroyCalls, ['validateAgentProfile'], '销毁后零写入')

  const staleValidation = deferred()
  const editedContext = makeContext(() => staleValidation.promise)
  const oldValidation = editedContext.validateProfile()
  editedContext.openAdvancedEditor('profile', '完整 Profile JSON')
  const edited = JSON.parse(editedContext.advancedEditorText)
  edited.workflowV2 = false
  editedContext.advancedEditorText = JSON.stringify(edited)
  editedContext.applyAdvancedEditor()
  staleValidation.resolve({ success: true })
  await oldValidation
  ok(!editedContext.validationResult.success, '高级 JSON 新增旧字段后旧校验成功不得遮蔽本地错误')

  let scrolled = false
  methods.locateValidation.call({ expandedSections: [], $refs: { runtime: { $el: { scrollIntoView: function () { scrolled = true } } } } }, { location: { section: 'runtime', stageIndex: null } })
  await new Promise(resolve => setTimeout(resolve, 100))
  ok(scrolled, '校验定位应通过 Vue 组件 $el 滚动')
  let stageState = [{ type: 'warning', location: { stageIndex: 0 } }, { type: 'error', location: { stageIndex: 1 } }]
  equal(loaded.component.computed.stageErrors.call({ validationMessages: stageState }), { 1: true }, '只有错误应触发阶段 invalid')
  equal(loaded.component.computed.stageWarnings.call({ validationMessages: stageState }), { 0: true }, '警告应使用独立阶段状态')
}

testComponentBehaviors().then(function () { console.log('agentWorkflowConfigLogic 测试通过') }, function (error) { console.error(error); process.exit(1) })
