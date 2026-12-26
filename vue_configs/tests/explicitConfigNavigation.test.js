const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const read = file => fs.readFileSync(path.join(__dirname, '../js', file), 'utf8')
const flush = async () => { for (let i = 0; i < 16; i++) await Promise.resolve() }
const copy = value => JSON.parse(JSON.stringify(value))
let appOptions
const timers = new Map()
let timerId = 0
const bridge = { invoke: () => {} }
const native = { request: () => Promise.resolve({ success: true }) }
const sandbox = {
  Vue: function (options) { appOptions = options }, router: {}, store: {}, vant: { Toast: () => {}, Dialog: { confirm: () => Promise.resolve() } },
  window: {}, console, Promise, $app: bridge, $nativeApi: native,
  setTimeout: callback => { timers.set(++timerId, callback); return timerId },
  clearTimeout: id => timers.delete(id)
}
sandbox.Vue.use = () => {}
sandbox.Vue.component = () => {}
vm.createContext(sandbox)
vm.runInContext(read('components/common.js'), sandbox)
vm.runInContext(read('components/configuration/AgentConfig.js'), sandbox)
vm.runInContext(read('components/configuration/AIServiceConfig.js'), sandbox)
vm.runInContext(read('components/configuration/AgentWorkflowConfig.js'), sandbox)
vm.runInContext(read('app.js'), sandbox)
const leaveMixin = vm.runInContext('mixin_explicit_leave', sandbox)
const common = vm.runInContext('mixin_common', sandbox)
const agent = vm.runInContext('AgentConfig', sandbox)
const ai = vm.runInContext('AIServiceConfig', sandbox)
const workflow = vm.runInContext('AgentWorkflowConfig', sandbox)
function route (fullPath) { return { fullPath, path: fullPath.split('?')[0], query: {}, matched: [{}], meta: { index: fullPath === '/' ? 0 : 1 } } }
function root (initial) {
  const commits = []
  const calls = []
  const instance = { $route: route(initial), $refs: {}, $toast: () => {}, $store: { commit: (...args) => commits.push(args), getters: { getCurrentFields: ['agent_settings'], getExtendPrepend: '', getTitleByPath: () => '' } } }
  Object.assign(instance, appOptions.data.call(instance), appOptions.methods)
  const history = [instance.$route]
  function update (to) {
    const from = instance.$route
    instance.$route = to
    appOptions.watch.$route.call(instance, to, from)
  }
  instance.$router = {
    push: target => { calls.push(['push', target]); const to = route(typeof target === 'string' ? target : target.path); history.push(to); update(to); return Promise.resolve() },
    replace: target => { calls.push(['replace', target]); const to = route(target); history[history.length - 1] = to; update(to); return Promise.resolve() },
    back: () => { calls.push(['back']); if (history.length > 1) { history.pop(); update(history[history.length - 1]) } }
  }
  appOptions.beforeCreate.call(instance)
  return { instance, commits, calls }
}
function page (component, owner) {
  const instance = { $root: owner, $store: owner.$store }
  if (component === agent || component === workflow) Object.assign(instance, leaveMixin.data(), leaveMixin.methods)
  instance.$set = (target, key, value) => { target[key] = value }
  Object.assign(instance, component.data(), component.methods)
  Object.keys(component.computed || {}).forEach(key => Object.defineProperty(instance, key, { get: component.computed[key].bind(instance) }))
  return instance
}
function agentPage (owner) {
  const p = page(agent, owner)
  p.onConfigLoad({ agent_settings: copy(p.configs.agent_settings) })
  leaveMixin.mounted.call(p)
  return p
}
async function main () {
  let state = root('/config/ai-service')
  let r = state.instance
  assert.equal(Object.getOwnPropertyDescriptor(r, 'explicitConfigPage').enumerable, false)
  assert.equal(Object.getOwnPropertyDescriptor(r, 'explicitConfigPage').get, undefined, '组件引用必须不是响应式 getter')
  await r.$router.replace('/')
  assert.equal(r.routeTrail.length, 0, '深链 fallback 不得记录 AI 为首页的来源')
  await r.$router.push('/advance/agent')
  r.navigateConfigBack()
  assert.equal(r.$route.path, '/')
  assert.equal(r.routeTrail.length, 0)
  await r.$router.push('/config/ai-service')
  await r.$router.replace('/config/ai-service?focus=model')
  r.navigateConfigBack()
  assert.equal(r.$route.path, '/', '同页 focus replace 不得返回旧 focus 或 AI 页')
  await r.$router.push('/advance/agent')
  await r.$router.push('/advance/agent/workflow')
  r.navigateConfigBack()
  assert.equal(r.$route.path, '/advance/agent')
  r.navigateConfigBack()
  assert.equal(r.$route.path, '/')

  await r.$router.push('/advance/agent')
  let p = agentPage(r)
  p.configs.agent_settings.runtime.maxRounds = 20
  const beforeBack = state.calls.length
  assert.equal(r.handleAndroidBack(), true)
  assert.equal(r.handleAndroidBack(), true)
  await flush()
  assert.equal(p.leaveDialog, true)
  p.cancelLeave()
  await flush()
  assert.equal(state.calls.length, beforeBack)
  assert.equal(p.dirty, true)
  r.handleAndroidBack(); await flush()
  p.discardAndLeave(); await flush()
  assert.equal(state.calls.length, beforeBack + 1, '一次返回只导航一次')
  assert.equal(r.$route.path, '/')
  assert.equal(r.configBackPending, false)

  state = root('/advance/agent'); r = state.instance; p = agentPage(r)
  p.configs.agent_settings.runtime.maxRounds = 21
  let resets = 0
  native.request = () => { resets++; return Promise.resolve({ success: true }) }
  for (const method of ['resetPageConfigs', 'resetDefaultConfigs']) {
    const reset = r[method]()
    assert.equal(p.leaveDialog, true, 'Agent 重置必须保护未保存草稿')
    p.cancelLeave(); await reset
  }
  assert.equal(resets, 0)
  assert.equal(p.configs.agent_settings.runtime.maxRounds, 21)
  let reset = r.resetPageConfigs(); p.discardAndLeave(); await reset
  assert.equal(resets, 1)

  const savedCalls = []
  let callback
  bridge.invoke = (name, payload, cb) => { savedCalls.push([name, payload]); callback = cb }
  p.configs.agent_settings.runtime.maxRounds = 22
  p.brainKey = 'synthetic-key'
  let leave = p.confirmLeave()
  let saving = p.saveAndLeave()
  await flush()
  p.configs.agent_settings.brain.baseUrl = 'https://new.synthetic.test'
  callback({ success: true })
  await saving
  assert.equal(await leave, false, '保存期间继续编辑不得直接离开')
  assert.equal(p.dirty, true)
  assert.equal(p.brainKey, '', '已提交密钥不能混入后续目标编辑')
  assert.equal(p.configs.agent_settings.brain.baseUrl, 'https://new.synthetic.test')
  saving = p.save()
  callback({ success: false }); assert.equal(await saving, false)
  assert.equal(p.dirty, true)
  saving = p.save()
  const lateCallback = callback
  const timeout = Array.from(timers.values()).pop(); timeout()
  assert.equal(await saving, false)
  assert.equal(p.uncertain, true)
  const count = savedCalls.length
  assert.equal(await p.save(), false)
  assert.equal(savedCalls.length, count, '未知结果不得自动重放保存')
  lateCallback({ success: true })
  assert.equal(p.uncertain, true, '迟到回调不得静默解除未知状态')

  p.uncertain = false
  p.restoreSavedDraft()
  p.loadConfigs()
  p.configs.agent_settings.runtime.maxRounds = 77
  callback({ agent_settings: copy(p.configs.agent_settings) })
  assert.equal(p.configs.agent_settings.runtime.maxRounds, 77, '读取期间编辑不可被加载覆盖')
  assert.match(p.saveError, /草稿已保留/)

  const originalSave = p.save
  p.uncertain = false
  leave = p.confirmLeave()
  p.save = () => { throw new Error('synthetic') }
  await p.saveAndLeave()
  assert.equal(await leave, false, '同步异常也必须释放离开确认')
  p.save = originalSave
  r.configFieldsOwner = p
  leaveMixin.beforeDestroy.call(p)
  agent.beforeDestroy.call(p)
  assert.equal(r.explicitConfigPage, null)
  assert.equal(r.configFieldsOwner, null)
  const newOwner = {}
  r.configFieldsOwner = newOwner
  const commitsBefore = state.commits.length
  common.destroyed.call({ $root: r, $store: r.$store, saveConfigs: () => {} })
  assert.equal(state.commits.length, commitsBefore, '旧传统页销毁不可清掉新页面字段')

  // 弹层输入尚未进入 Profile：即使 isDirty=false，也不能通过返回/路由丢弃。
  for (const editor of ['stage', 'advanced', 'list']) {
    state = root('/advance/agent/workflow'); r = state.instance
    const w = page(workflow, r)
    const messages = []
    w.toastMessage = message => messages.push(message)
    leaveMixin.mounted.call(w)
    if (editor === 'stage') {
      w.editStage(0)
      w.stageEditorDraft.name = 'isolated stage input'
      w.stagePageTypeInput = 'unadded page type'
      w.stageEffectMode = 'json'; w.stageEffectJson = '{invalid effects'
    } else if (editor === 'advanced') {
      w.openAdvancedEditor('profile', '完整 Profile JSON')
      w.advancedEditorText = '{invalid JSON input'
    } else {
      w.openListEditor('授权工具', 'tools'); w.listEditorInput = 'unadded tool'
    }
    assert.equal(w.isDirty, false)
    const isolated = () => JSON.stringify([w.stageEditorDraft, w.stagePageTypeInput, w.stageEffectJson, w.advancedEditorText, w.listEditorInput])
    const inputSnapshot = isolated()
    const visible = editor === 'stage' ? 'showStageEditor' : editor === 'advanced' ? 'showAdvancedEditor' : 'showListEditor'
    r.onClickBack(); r.handleAndroidBack(); await flush()
    assert.equal(w[visible], true)
    assert.equal(isolated(), inputSnapshot)
    assert.equal(w.leaveDialog, false, '弹层优先于页面保存确认')
    assert.equal(r.configBackPending, false)
    let allowed
    workflow.beforeRouteLeave.call(w, {}, {}, value => { allowed = value })
    await flush()
    assert.equal(allowed, false, '直接路由离开必须保护未应用输入')
    assert.equal(isolated(), inputSnapshot)
    assert.equal(state.calls.length, 0)
    assert.ok(messages.length >= 3)
    let prevented = false
    const event = { preventDefault: () => { prevented = true } }
    w.onBeforeUnload(event); assert.equal(prevented, true)
    assert.equal(event.returnValue, '')
    r.showConfigSearch = true; r.onClickBack()
    assert.equal(r.showConfigSearch, false)
    assert.equal(w[visible], true, '搜索弹层仍优先于编辑弹层')
    w[visible] = false // 用户明确点击取消，放弃弹层输入。
    assert.equal(await w.confirmLeave(), true)
    r.onClickBack(); await flush()
    assert.equal(r.$route.path, '/')
  }
  state = root('/advance/agent/workflow'); r = state.instance
  const w = page(workflow, r)
  leaveMixin.mounted.call(w)
  w.openListEditor('授权工具', 'tools'); r.onClickBack()
  assert.equal(w.showListEditor, false, '无待添加输入的列表弹层只关闭，不离页')
  assert.equal(state.calls.length, 0)
  w.editStage(0); w.stageEditorDraft.name = 'applied stage'; w.saveStageEditor()
  assert.equal(w.showStageEditor, false)
  assert.equal(w.isDirty, true)
  let workflowLeave = w.confirmLeave(); assert.equal(w.leaveDialog, true)
  w.cancelLeave(); assert.equal(await workflowLeave, false)
  w.restoreSavedDraft(); w.openAdvancedEditor('runtimeHints', 'RuntimeHints')
  w.advancedEditorText = '{"synthetic":true}'; w.applyAdvancedEditor()
  assert.equal(w.showAdvancedEditor, false)
  workflowLeave = w.confirmLeave(); assert.equal(w.leaveDialog, true)
  w.discardAndLeave(); assert.equal(await workflowLeave, true)
  assert.equal((workflow.template.match(/:close-on-click-overlay="false" :close-on-popstate="false"/g) || []).length, 3)

  const a = page(ai, r)
  const publicData = { metadata: { editableFields: ['baseUrl', 'model', 'provider', 'authMode'] }, config: { baseUrl: 'https://synthetic.test', model: 'one', provider: 'custom', authMode: 'bearer' }, revision: 1, ready: true, hasApiKey: false }
  a.accept(copy(publicData))
  a.draft.model = 'submitted'
  saving = a.save(); await flush()
  const lateAi = callback
  Array.from(timers.values()).pop()()
  assert.equal(await saving, false)
  assert.equal(a.uncertain, true)
  a.draft.model = 'newer-draft'
  let loading = a.load()
  callback({ success: true, data: Object.assign(copy(publicData), { revision: 2 }) })
  await loading
  assert.equal(a.draft.model, 'newer-draft', '超时读回必须保留草稿')
  assert.equal(a.revision, 2)
  assert.equal(a.uncertain, false)
  lateAi({ success: true, data: publicData })
  assert.equal(a.revision, 2)
  bridge.invoke = () => { throw new Error('synthetic bridge failure') }
  saving = a.save(); await flush()
  assert.equal(await saving, false)
  assert.equal(a.uncertain, true, '保存派发同步异常不能视为已知未写入')
  console.log('explicit navigation/reset/save/concurrent-edit/timeout/lifecycle regression tests passed')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
