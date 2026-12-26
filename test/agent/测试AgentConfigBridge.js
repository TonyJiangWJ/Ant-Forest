// 内存 VM：只读取源码，配置、广播、WebView 均为合成对象；不加载真实 Bridge 组装层。
let assert = require('assert')
let fs = require('fs')
let path = require('path')
let vm = require('vm')
let root = path.resolve(__dirname, '../..')
let readSource = name => fs.readFileSync(path.join(root, name), 'utf8')
let bridgeSource = readSource('lib/BridgeHandler.js')
let loadStart = bridgeSource.indexOf('    loadConfigs:')
let loadEnd = bridgeSource.indexOf('    listAgentProfiles:', loadStart)
let saveStart = bridgeSource.indexOf('    saveConfigs:')
let saveEnd = bridgeSource.indexOf('    saveExtendConfigs:', saveStart)
assert(loadStart > 0 && loadEnd > loadStart && saveStart > 0 && saveEnd > saveStart)
let context = vm.createContext({ assert, module: { exports: {} } })
vm.runInContext(readSource('lib/agent/Settings.js'), context)
vm.runInContext(`
  let Settings = module.exports
  let messages = [], broadcasts = [], logs = [], writes = 0, failWrite = false
  let config = {
    agent_settings: Settings.resolve(),
    loadAIRequestConfig: function () { return {} },
    overwrite: function (key, value) {
      assert.strictEqual(key, 'agent_settings')
      writes++
      if (failWrite === 'throw') throw new Error('synthetic-secret-in-error')
      if (failWrite) return false
      config[key] = Settings.resolve(value)
    }
  }
  let console = { log: function (v) { logs.push(v) }, error: function (v) { logs.push(v) } }
  let require = function (name) {
    if (name === './agent/Settings.js') return Settings
    if (name === './AIRequestConfig.js') return { toPublicView: function () { return { config: {} } } }
    throw new Error('禁止加载其他依赖')
  }
  let postMessageToWebView = function (value) { messages.push(value) }
  let sendConfigChangedBroadcast = function (value) { broadcasts.push(value) }
  let bridge = { ${bridgeSource.slice(loadStart, loadEnd)} ${bridgeSource.slice(saveStart, saveEnd)} }
  function seed () {
    config.agent_settings = Settings.resolve({
      brain: { apiKey: 'synthetic-brain-secret' },
      vision: { apiKey: 'synthetic-vision-secret' }
    })
  }
  function load () {
    bridge.loadConfigs({}, 'load')
    return JSON.parse(JSON.stringify(messages[messages.length - 1].data))
  }
  function save (settings) { bridge.saveConfigs({ agent_settings: settings }, 'save') }
  seed()
  let publicConfig = load()
  assert(!Object.prototype.hasOwnProperty.call(publicConfig.agent_settings.brain, 'apiKey'))
  assert(!Object.prototype.hasOwnProperty.call(publicConfig.agent_settings.vision, 'apiKey'))
  assert.strictEqual(config.agent_settings.brain.apiKey, 'synthetic-brain-secret')
  publicConfig.agent_settings.brain.temperature = 0
  save(publicConfig.agent_settings)
  assert.strictEqual(config.agent_settings.brain.apiKey, 'synthetic-brain-secret')
  assert.strictEqual(config.agent_settings.vision.apiKey, 'synthetic-vision-secret')
  assert.strictEqual(config.agent_settings.brain.temperature, 0)
  ;['brain', 'vision'].forEach(function (section) {
    seed()
    let draft = load().agent_settings
    draft[section].apiKey = ''
    save(draft)
    assert.strictEqual(config.agent_settings[section].apiKey, '')
    seed()
    draft = load().agent_settings
    draft[section].apiKey = 'synthetic-replacement'
    save(draft)
    assert.strictEqual(config.agent_settings[section].apiKey, 'synthetic-replacement')
    ;['provider', 'baseUrl', 'model'].forEach(function (field) {
      seed()
      draft = load().agent_settings
      draft[section][field] = field === 'provider' ? 'openai_compatible' : 'other-target'
      save(draft)
      assert.strictEqual(config.agent_settings[section].apiKey, '')
      assert.strictEqual(config.agent_settings[section === 'brain' ? 'vision' : 'brain'].apiKey,
        section === 'brain' ? 'synthetic-vision-secret' : 'synthetic-brain-secret')
    })
  })
  seed()
  let stale = load().agent_settings
  config.agent_settings.brain.baseUrl = 'https://other.example.invalid'
  config.agent_settings.brain.apiKey = 'synthetic-other-target-secret'
  save(stale)
  assert.strictEqual(config.agent_settings.brain.apiKey, '')
  let beforeWrites = writes
  let bad = load().agent_settings
  bad.brain.providerOptions = { headers: { Authorization: 'synthetic-forbidden' } }
  save(bad)
  assert.strictEqual(writes, beforeWrites)
  assert.strictEqual(messages[messages.length - 1].data.success, false)
  ;[true, 'throw'].forEach(function (failure) {
    failWrite = failure
    let beforeBroadcasts = broadcasts.length
    save(load().agent_settings)
    assert.strictEqual(messages[messages.length - 1].data.success, false)
    assert.strictEqual(broadcasts.length, beforeBroadcasts)
  })
  failWrite = false
  assert(!JSON.stringify(messages).includes('synthetic-'))
  assert(!JSON.stringify(broadcasts).includes('synthetic-'))
  assert.strictEqual(logs.length, 0)
  let mixin_common = {}
  let sent = []
  let $app = { invoke: function (name, payload, callback) {
    sent.push({ name: name, payload: payload })
    bridge[name](payload, 'ui')
    if (callback) callback(messages[messages.length - 1].data)
  } }
`, context)
vm.runInContext(readSource('vue_configs/js/components/configuration/AgentConfig.js'), context)
vm.runInContext(`
  let page = AgentConfig.data()
  Object.keys(AgentConfig.methods).forEach(function (name) { page[name] = AgentConfig.methods[name].bind(page) })
  assert.deepStrictEqual(Object.keys(page.configs), ['agent_settings'])
  assert.strictEqual(page.doSaveConfigs(), false)
  seed()
  page.onConfigLoad(load())
  assert.strictEqual(page.configs.agent_settings.brain.model, 'deepseek-chat')
  page.configs.agent_settings.runtime.maxRounds = '21'
  page.configs.agent_settings.brain.temperature = '0'
  page.brainOptionsText = '{"thinking":{"type":"disabled"},"stop":["END"]}'
  assert.strictEqual(page.doSaveConfigs(), true)
  assert.strictEqual(config.agent_settings.runtime.maxRounds, 21)
  assert.strictEqual(config.agent_settings.brain.temperature, 0)
  assert.deepStrictEqual(config.agent_settings.brain.providerOptions.stop, ['END'])
  assert.strictEqual(config.agent_settings.brain.apiKey, 'synthetic-brain-secret')
  let numbers = ['', ' ', '12abc', '0x10', 'Infinity', 'NaN', true, null, 1.5, 0, -1, 9007199254740992]
  numbers.forEach(function (value) {
    let count = sent.length
    page.configs.agent_settings.runtime.maxRounds = value
    assert.strictEqual(page.doSaveConfigs(), false)
    assert.strictEqual(sent.length, count)
  })
  page.configs.agent_settings.runtime.maxRounds = '15'
  ;['[]', 'null', '"text"', '{synthetic-secret-json}'].forEach(function (value) {
    let count = sent.length
    page.brainOptionsText = value
    assert.strictEqual(page.doSaveConfigs(), false)
    assert.strictEqual(sent.length, count)
    assert(!page.saveError.includes('synthetic-secret'))
  })
  page.brainOptionsText = '{}'
  page.clearBrainKey = true
  page.visionKey = 'synthetic-new-vision-secret'
  page.doSaveConfigs()
  assert.strictEqual(config.agent_settings.brain.apiKey, '')
  assert.strictEqual(config.agent_settings.vision.apiKey, 'synthetic-new-vision-secret')
  page.clearBrainKey = false
  failWrite = true
  page.brainKey = 'synthetic-unsaved-secret'
  page.doSaveConfigs()
  assert(page.saveError)
  assert.strictEqual(page.brainKey, 'synthetic-unsaved-secret')
  assert.deepStrictEqual(page.providerOptions.map(function (o) { return o.value }), ['deepseek', 'openai_compatible'])
  assert.deepStrictEqual(page.visionProviderOptions.map(function (o) { return o.value }), ['bigmodel', 'openai_compatible'])
`, context)
console.log('Agent 配置 UI/Bridge 内存 VM 测试通过：隐藏/保留/替换/清除密钥、目标隔离、保存失败、JSON 与严格数字转换；无真实配置/网络/设备访问。')
