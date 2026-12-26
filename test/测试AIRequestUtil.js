const assert = require('assert')
const fs = require('fs')
const vm = require('vm')
const Rules = require('../lib/AIRequestConfig.js')
const Util = require('../lib/AIRequestUtil.js')
let requests = []
let config = Object.assign(
  Rules.getDefaults(),
  {
    revision: 1,
    baseUrl: 'https://one.test/v1',
    credentialBaseUrl: 'https://one.test/v1',
    model: 'one',
    apiKey: 'synthetic-key'
  })
const options = {
  config: { loadAIRequestConfig: () => config },
  dependencies: {
    transport: request => {
      requests.push(request)
      return {
        status: 200,
        text: '{"choices":[{"message":{"content":"<answer>2</answer><describe>test</describe>"}}]}'
      }
    }
  }
}
assert.equal(Util.aiRequest('question', options), '<answer>2</answer><describe>test</describe>')
config = Object.assign(
  {},
  config,
  {
    baseUrl: 'https://two.test/v4',
    credentialBaseUrl: 'https://two.test/v4',
    model: 'two',
    apiKey: 'new-synthetic-key'
  })
Util.aiRequest('question', options)
assert.equal(requests[0].url, 'https://one.test/v1/chat/completions')
assert.equal(requests[1].url, 'https://two.test/v4/chat/completions')
assert.equal(requests[0].payload.model, 'one')
assert.equal(requests[1].payload.model, 'two')
config = Rules.getDefaults()
assert.throws(() => Util.aiRequest('question', options))
assert.equal(requests.length, 2, 'unconfigured quiz makes no requests')
config = Object.assign(
  Rules.getDefaults(),
  {
    baseUrl: 'https://two.test/v4',
    model: 'two',
    authMode: 'none'
  })
for (const text of [
  null,
  {},
  '',
  '<answer>3</answer><describe>bad</describe>',
  '<answer>1</answer>',
  '<answer>1</answer><answer>2</answer><describe>bad</describe>'
]) {
  assert.equal(Util.inspectAnswer(text), null)
}
assert.equal(Util.inspectAnswer('<answer>2</answer><describe>ok</describe>').answerIdx, 1)
let response = '<answer>1</answer><describe>ok</describe>'
let logs = []
let interruptions = 0
const widgets = [10, 20].map(x => ({
  text: () => 'option',
  bounds: () => ({ centerX: () => x, centerY: () => 100 })
}))
const runtimeConfig = { scaleRate: 1, loadAIRequestConfig: () => config }
const box = {
  module: { exports: {} },
  runtime: {},
  global: {},
  threads: {
    start: action => {
      action()
      return { join: () => {}, interrupt: () => interruptions++ }
    }
  },
  selector: () => ({
    className: () => ({
      filter: () => ({ findOne: () => ({ depth: () => 17, text: () => 'question' }) }),
      depth: () => ({ untilFind: () => widgets })
    })
  }),
  require: name => {
    if (name.includes('AIRequestConfig')) {
      return Rules
    }
    if (name === './agent/model/OpenAIProvider.js') {
      function Provider () { this.chat = () => ({ content: response }) }
      Provider.createCancellation = () => ({})
      return Provider
    }
    if (name.includes('SingletonRequirer')) {
      return () => key => key === 'FloatyUtil'
        ? { setFloatyText: () => {}, setFloatyInfo: () => {} }
        : { pushErrorLog: text => logs.push(text) }
    }
    if (name.includes('config.js')) {
      return () => ({ config: runtimeConfig })
    }
    throw new Error(name)
  }
}
vm.runInNewContext(fs.readFileSync(require.resolve('../lib/AIRequestUtil.js'), 'utf8'), box)
assert.equal(box.module.exports.getQuestionInfo().target.x, 10)
response = '<answer>3</answer><describe>bad</describe>'
assert.equal(box.module.exports.getQuestionInfo(), null)
assert.equal(logs.length, 1)
assert.equal(interruptions, 2)
assert.ok(
  !/OkHttp|retryCount|tryTime/.test(
    fs.readFileSync(require.resolve('../lib/AIRequestUtil.js'), 'utf8')
  )
)
// Run the real early-exit cleanup registration before pool/window initialization.
const toolSource = fs.readFileSync(require.resolve('../独立工具/AI答题辅助.js'), 'utf8')
const cleanupStart = toolSource.indexOf('let aiToolCancellation = null')
const cleanupEnd = toolSource.indexOf('if (!commonFunctions.ensureAccessibilityEnabled())', cleanupStart)
let cleanup
let removed = false
vm.runInNewContext(
  toolSource.slice(cleanupStart, cleanupEnd),
  {
    commonFunctions: {
      registerOnEngineRemoved: fn => {
        cleanup = fn
      }
    },
    config: {},
    debugInfo: () => {},
    runningQueueDispatcher: {
      removeRunningTask: () => {
        removed = true
      }
    }
  })
assert.doesNotThrow(() => cleanup())
assert.equal(removed, true, 'early exit must still remove running task')
const visualSource = fs.readFileSync(require.resolve('../可视化配置.js'), 'utf8')
assert.ok(
  visualSource.includes('config.parseExecArgv().aiServiceConfig'),
  'route flag must normalize Java Boolean arguments'
)
console.log(
  'AIRequestUtil snapshot/text/coordinate/failure/unconfigured-zero-network and early cleanup tests passed'
)
