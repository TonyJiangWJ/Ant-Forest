#!/usr/bin/env node
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const routerSource = read('js/routerIndex.js')
const appSource = read('js/app.js')
const indexSource = read('index.html')
const drawerSource = read('js/components/configuration/ConfigSearch.js')
const nativeSource = fs.readFileSync(path.resolve(root, '..', '可视化配置.js'), 'utf8')

assert.strictEqual(routerSource.includes("path: '/config/search'"), false, 'Router 不应保留 /config/search')
assert.strictEqual((indexSource.match(/<van-popup\b/g) || []).length, 1, '根模板应只有一个搜索 Popup')
assert.match(indexSource, /<router-view[^>]*ref="configRouterView"[^>]*><\/router-view>[\s\S]*<van-popup/,
  '搜索 Popup 应位于 router-view 外，并可访问当前路由组件')
assert.match(indexSource, /<van-popup[\s\S]*position="right"[\s\S]*@opened="onConfigSearchOpened"[\s\S]*@closed="onConfigSearchClosed"/,
  '搜索 Popup 应为右侧抽屉，并在 opened/closed 管理时序')
assert.strictEqual(/openConfigSearch[\s\S]{0,300}\$router\.(push|replace)/.test(appSource), false,
  '打开搜索不得写 Router')
assert.strictEqual(/history\.(pushState|replaceState)/.test(appSource + drawerSource), false,
  '搜索抽屉不得使用 history sentinel')
assert.match(appSource, /registerFunction\('onAndroidBack',[\s\S]*handleAndroidBack/, '根应用应通过 JS bridge 注册 Android 返回处理')
assert.match(nativeSource, /back_pressed[\s\S]*e\.consumed = true[\s\S]*setTimeout\([\s\S]*300\)/,
  '原生返回应先同步消费事件，并提供 300ms fallback')
assert.match(nativeSource, /handlers\.claimAndroidBack = claimAndroidBack/,
  '原生返回应通过一次消费 claim 回执授权 H5 副作用，而非信任 evaluateJavascript 返回时序')
assert.strictEqual(nativeSource.includes('handlingBackPress'), false,
  '原生返回不得用全局锁吞掉 300ms 窗口内的并发返回')
assert.match(nativeSource, /sensors\.unregisterAll\(\)[\s\S]*activity\.finish\(\)/,
  '双击退出应清理传感器并显式结束 Activity')
assert.strictEqual(/\$router\.(push|replace|back)/.test(drawerSource), false, '搜索内容组件只能 emit，不得导航')
assert.match(drawerSource, /this\.\$emit\('select', item\)/, '结果点击应 emit select')
assert.match(drawerSource, /this\.\$emit\('close'\)/, '关闭按钮应 emit close')
assert.strictEqual(/autofocus/.test(drawerSource), false, '输入框不得在抽屉动画前 autofocus')

let appOptions
const sandbox = {
  Vue: function (options) { appOptions = options },
  router: {},
  store: {},
  vant: {},
  currentHeight: 0,
  window: { innerHeight: 800 },
  document: {
    querySelector: function () { return {} },
    getElementById: function () { return { style: {} } }
  },
  console: { log: function () {} },
  setTimeout: function () {},
  $app: { mock: true, delay_off: true, registerFunction: function () {} },
  $nativeApi: { request: function () { return Promise.resolve({}) } },
  Promise
}
sandbox.Vue.use = function () {}
vm.runInNewContext(appSource, sandbox, { filename: 'app.js' })
assert.ok(appOptions, '应可加载根 Vue 配置')

function makeRoot (route) {
  const calls = []
  const located = []
  const rootVm = {
    $route: route,
    $router: {
      push: function (target) { calls.push(['push', target]); return Promise.resolve() },
      replace: function (target) { calls.push(['replace', target]); return Promise.resolve() },
      back: function () { calls.push(['back']) }
    },
    $refs: {
      configRouterView: {
        relocateConfigSearchTarget: function () { located.push(route.query.focus) }
      },
      configSearchDrawer: { focusInput: function () {}, blurInput: function () {} }
    },
    $nextTick: function (callback) { callback() },
    $toast: function () {},
    showConfigSearch: true,
    showMenuDialog: false,
    configSearchScrollLocked: true,
    pendingSearchTarget: null,
    configSearchBusy: false,
    configSearchConsuming: false,
    routeTrail: ['/'],
    configBackPending: false
  }
  Object.keys(appOptions.methods).forEach(key => { rootVm[key] = appOptions.methods[key] })
  return { rootVm, calls, located }
}

async function consume (route, item) {
  const state = makeRoot(route)
  state.rootVm.selectConfigSearchResult(item)
  assert.strictEqual(state.rootVm.showConfigSearch, false, '选择结果应先关闭抽屉')
  assert.strictEqual(state.rootVm.configSearchBusy, true, '关闭和导航期间应保持 busy')
  state.rootVm.selectConfigSearchResult({ id: 'ignored', route: '/ignored' })
  await state.rootVm.onConfigSearchClosed()
  assert.strictEqual(state.rootVm.pendingSearchTarget, null, 'pending 应只消费一次')
  assert.strictEqual(state.rootVm.configSearchBusy, false, '完成后应恢复 busy')
  assert.strictEqual(state.rootVm.configSearchConsuming, false, '完成后应恢复 closed 消费锁')
  assert.strictEqual(state.rootVm.configSearchScrollLocked, false, 'closed 后应解除底层滚动锁')
  return state
}

;(async function () {
  let state = await consume({ path: '/basic/rain', query: { source: 'keep-out' } }, { id: 'collect.target', route: '/basic/collect' })
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.calls)), [['push', { path: '/basic/collect', query: { focus: 'collect.target' } }]], '跨页应 push 且不复制来源 query')

  state = await consume({ path: '/basic/collect', query: { tab: 'detail', focus: 'old' } }, { id: 'collect.new', route: '/basic/collect' })
  assert.deepStrictEqual(JSON.parse(JSON.stringify(state.calls)), [['replace', { path: '/basic/collect', query: { tab: 'detail', focus: 'collect.new' } }]], '同页不同 focus 应 replace 并合并 query')

  state = await consume({ path: '/basic/collect', query: { focus: 'collect.same' } }, { id: 'collect.same', route: '/basic/collect' })
  assert.deepStrictEqual(state.calls, [], '同页同 focus 不应导航')
  assert.deepStrictEqual(state.located, ['collect.same'], '同页同 focus 应显式重新定位')

  state = makeRoot({ path: '/basic/rain', query: {} })
  state.rootVm.configSearchBusy = true
  await state.rootVm.onConfigSearchClosed()
  assert.deepStrictEqual(state.calls, [], '无 pending 关闭不得导航')
  assert.strictEqual(state.rootVm.configSearchBusy, false, '无 pending 的 closed 也应清理 busy')
  assert.strictEqual(state.rootVm.configSearchScrollLocked, false, '无 pending 的 closed 应解除滚动锁')

  state = makeRoot({ path: '/basic/rain', query: {} })
  assert.strictEqual(state.rootVm.handleAndroidBack(), true, '抽屉打开时 Android 返回应由 H5 消费')
  assert.strictEqual(state.rootVm.showConfigSearch, false, 'Android 返回应关闭抽屉')
  assert.deepStrictEqual(state.calls, [], 'Android 返回关闭抽屉时不得执行 router.back')

  state = makeRoot({ path: '/basic/rain', query: {} })
  state.rootVm.showConfigSearch = false
  state.rootVm.showMenuDialog = true
  assert.strictEqual(state.rootVm.handleAndroidBack(), true, '设置弹窗打开时 Android 返回应由 H5 消费')
  assert.strictEqual(state.rootVm.showMenuDialog, false, 'Android 返回应优先关闭设置弹窗')
  assert.deepStrictEqual(state.calls, [], 'Android 返回关闭设置弹窗时不得执行 router.back')

  state = makeRoot({ path: '/basic/rain', query: {} })
  state.rootVm.showConfigSearch = false
  state.rootVm.showMenuDialog = false
  assert.strictEqual(state.rootVm.handleAndroidBack(), false, '无抽屉和设置弹窗时 Android 返回应交还原生旧逻辑')

  state = makeRoot({ path: '/basic/rain', query: {} })
  state.rootVm.onClickBack()
  assert.strictEqual(state.rootVm.showConfigSearch, false, '抽屉打开时顶部返回应优先关闭')
  assert.deepStrictEqual(state.calls, [], '抽屉打开时顶部返回不得执行 router.back')

  state = makeRoot({ path: '/basic/rain', query: {} })
  state.rootVm.showConfigSearch = false
  state.rootVm.showMenuDialog = true
  state.rootVm.onClickBack()
  assert.strictEqual(state.rootVm.showMenuDialog, false, '设置弹窗打开时顶部返回应优先关闭')
  assert.deepStrictEqual(state.calls, [], '设置弹窗打开时顶部返回不得执行 router.back')

  state = makeRoot({ path: '/basic/rain', query: {} })
  state.rootVm.showConfigSearch = false
  state.rootVm.showMenuDialog = false
  state.rootVm.onClickBack()
  assert.deepStrictEqual(state.calls, [['back']], '无覆盖层时顶部返回应保持原行为')

  state = makeRoot({ path: '/basic/rain', query: {} })
  state.rootVm.$router.push = function () { return Promise.reject(new Error('failed')) }
  state.rootVm.selectConfigSearchResult({ id: 'collect.target', route: '/basic/collect' })
  const firstClosed = state.rootVm.onConfigSearchClosed()
  await state.rootVm.onConfigSearchClosed()
  assert.strictEqual(state.rootVm.configSearchBusy, true, '重复 closed 不应提前解除导航 busy')
  await firstClosed
  assert.strictEqual(state.rootVm.configSearchBusy, false, '导航异常后应恢复 busy')
  assert.strictEqual(state.rootVm.pendingSearchTarget, null, '导航异常后应清理 pending')

  state = makeRoot({ path: '/config/ai-service', query: {} })
  const resetMessages = []
  const resetCommits = []
  state.rootVm.$toast = message => resetMessages.push(message)
  state.rootVm.$store = {
    getters: { getCurrentFields: ['ai_request_config'], getExtendPrepend: '' },
    commit: value => resetCommits.push(value)
  }
  sandbox.$nativeApi.request = () => Promise.resolve({ success: false, error: 'storage failed' })
  state.rootVm.resetDefaultConfigs()
  state.rootVm.resetPageConfigs()
  for (let i = 0; i < 8; i++) {
    await Promise.resolve()
  }
  assert.deepStrictEqual(resetMessages, ['storage failed', 'storage failed'], '重置失败应展示原生错误')
  assert.deepStrictEqual(resetCommits, [], '重置失败不得触发加载覆盖草稿')
  sandbox.$nativeApi.request = () => Promise.resolve({ success: false, cancelled: true })
  state.rootVm.resetDefaultConfigs()
  for (let i = 0; i < 8; i++) {
    await Promise.resolve()
  }
  assert.strictEqual(resetMessages.length, 2, '主动取消重置不报错')
  console.log('配置搜索 Drawer 及重置失败反馈测试通过。')
})().catch(error => {
  console.error(error)
  process.exit(1)
})
