const assert = require('assert')
const fs = require('fs')
const vm = require('vm')
const Rules = require('../lib/AIRequestConfig.js')
const text = fs.readFileSync(require.resolve('../lib/ProjectBridgeHandler.js'), 'utf8')
const begin = text.indexOf('  let aiBridgeConfig =')
const end = text.indexOf('  // 扩展方法', begin)
let current = Object.assign(
  Rules.getDefaults(),
  {
    revision: 1,
    baseUrl: 'https://example.test',
    credentialBaseUrl: 'https://example.test',
    model: 'model',
    apiKey: 'synthetic-secret'
  })
let replies = []
let notifications = []
let fail = false
const config = {
  loadAIRequestConfig: () => {
    if (fail) {
      throw new Error('private-secret exception')
    }
    return current
  },
  saveAIRequestConfig: input => {
    current = Rules.prepareSave(current, input)
    return current
  }
}
const sandbox = {
  BaseHandler: {},
  runtime: {},
  global: {},
  console,
  require: name => name.includes('AIRequestConfig') ? Rules : () => ({ config }),
  singletonRequire: () => ({
    setBufferSize: function () {
      return this
    },
    postInfo: message => notifications.push(message)
  }),
  postMessageToWebView: reply => replies.push(reply)
}
vm.runInNewContext(text.slice(begin, end), sandbox)
const bridge = sandbox.BaseHandler
bridge.loadAIRequestConfig({}, 1)
assert.equal(replies.pop().data.data.hasApiKey, true)
bridge.saveAIRequestConfig({ expectedRevision: 1, config: { baseUrl: 'https://new.test' } }, 2)
assert.equal(replies.pop().data.success, false)
bridge.saveAIRequestConfig(
  {
    expectedRevision: 1,
    config: { baseUrl: 'https://new.test' },
    credentialConfirmed: true
  },
  3
)
const saved = replies.pop()
assert.equal(saved.data.success, true)
assert.ok(!JSON.stringify(saved).includes('synthetic-secret'))
assert.ok(!notifications.join().includes('synthetic-secret'))
bridge.revealAIRequestApiKey({ expectedRevision: 1 }, 4)
assert.equal(replies.pop().data.success, false)
bridge.revealAIRequestApiKey({ expectedRevision: 2 }, 5)
assert.equal(replies.pop().data.data.apiKey, 'synthetic-secret')
bridge.saveAIRequestConfig({ expectedRevision: 2, apiKeyAction: 'clear' }, 6)
assert.equal(replies.pop().data.data.ready, false)
fail = true
bridge.loadAIRequestConfig({}, 7)
const failure = replies.pop()
assert.equal(failure.data.success, false)
assert.ok(!JSON.stringify(failure).includes('private-secret'))
const baseSource = fs.readFileSync(require.resolve('../lib/BridgeHandler.js'), 'utf8')
const resetBegin = baseSource.indexOf('    resetConfigs:')
const resetEnd = baseSource.indexOf('    exportConfigs:', resetBegin)
const resetDefaults = {
  ai_request_config: Rules.getDefaults(),
  chatglm_api_key: '',
  chatgml_api_key: ''
}
const resetWrites = []
const resetReplies = []
const resetSandbox = {
  default_config: resetDefaults,
  config: {
    overwrite: (key, value) => resetWrites.push({ key, value })
  },
  ui: { run: action => action() },
  confirm: () => ({ then: action => action(true) }),
  toastLog: () => {},
  sendConfigChangedBroadcast: () => {},
  postMessageToWebView: reply => resetReplies.push(reply)
}
const resetHandlers = vm.runInNewContext(
  '({' + baseSource.slice(resetBegin, resetEnd) + '})',
  resetSandbox
)
resetHandlers.resetConfigs({}, 8)
assert.equal(resetReplies.pop().data.success, true)
assert.deepStrictEqual(resetWrites.map(item => item.key), Object.keys(resetDefaults))
assert.strictEqual(resetWrites[0].value, resetDefaults.ai_request_config)
resetWrites.length = 0
resetHandlers.resetPageConfigs({ resetFields: ['ai_request_config'], prepend: '' }, 9)
assert.equal(resetReplies.pop().data.success, true)
assert.deepStrictEqual(resetWrites.map(item => item.key), ['ai_request_config'])
resetWrites.length = 0
resetHandlers.resetPageConfigs({ resetFields: ['model'], prepend: 'ai_request' }, 10)
assert.equal(resetReplies.pop().data.success, false)
assert.equal(resetWrites.length, 0)
console.log('AI Bridge DTO/revision/credential/clear/reveal/safe-error and native reset tests passed')
