let assert = require('assert')
let Factory = require('../../lib/agent/RuntimeFactory.js')
let Runtime = require('../../lib/agent/runtime/Runtime.js')
let forbidden = function () { throw new Error('offline: default execution forbidden') }
let dependencies = {
  toolRegistry: { invoke: forbidden },
  chatClient: { chat: forbidden },
  actionGuard: { check: forbidden }
}
let defaults = Factory.createRuntime({ settings: { enabled: true }, dependencies: dependencies })
assert(defaults instanceof Runtime)
assert(defaults.effectEvaluator, 'Factory 默认装配 effectEvaluator')
assert.strictEqual(typeof defaults.circuitBreakerFactory, 'function', 'Factory 默认装配 circuitBreakerFactory')
for (let key of ['toolRegistry', 'chatClient', 'actionGuard']) {
  assert.throws(function () {
    Factory.createRuntime({ settings: {}, dependencies: Object.assign({}, dependencies, { [key]: null }) })
  }, /不能为空|必须|缺失|不可关闭/, key + ' 必要执行能力不得为 null')
}
let injected = Object.assign({}, dependencies, {
  effectEvaluator: { marker: 'effectEvaluator' },
  failureFingerprint: { marker: 'failureFingerprint' },
  circuitBreakerFactory: function () { return {} }
})
let injectedRuntime = Factory.createRuntime({ settings: { enabled: true }, dependencies: injected })
Object.keys(injected).forEach(function (key) { assert.strictEqual(injectedRuntime[key], injected[key], '保留依赖 ' + key) })
let task = Factory.buildRuntimeTask({
  profile: { taskId: 'task' }, goal: '目标', controller: { name: 'controller' },
  observeArgs: { includeOcr: true }, chatOptions: { enabled: true },
  appVersion: '1.2.3', deviceBucket: 'phone', rolloutKey: 'stable-device'
})
assert.strictEqual(task.taskId, 'task')
assert.strictEqual(task.goal, '目标')
assert.strictEqual(task.observeArgs.includeOcr, true)
assert.strictEqual(task.controller.name, 'controller')
assert.strictEqual(task.chatOptions.enabled, true)
assert.strictEqual(task.appVersion, '1.2.3')
assert.strictEqual(task.deviceBucket, 'phone')
assert.strictEqual(task.rolloutKey, 'stable-device')
console.log('RuntimeFactory behavior tests passed')
