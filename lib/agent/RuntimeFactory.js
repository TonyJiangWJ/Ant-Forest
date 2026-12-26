// 运行时组装边界：默认能力只在此创建，内部模块不读取全局配置。
let Settings = require('./Settings.js')
let Runtime = require('./runtime/Runtime.js')
let RuntimePolicy = require('./runtime/RuntimePolicy.js')

function selectDependency (dependencies, name, createDefault) {
  return dependencies[name] === undefined ? createDefault() : dependencies[name]
}

/** 默认对象仅在组装时创建；显式 null 关闭必要依赖将抛出错误。 */
function createRuntime (options) {
  options = options || {}
  let settings = Settings.resolve(options.settings)
  let dependencies = options.dependencies === undefined ? {} : options.dependencies
  if (!dependencies || typeof dependencies !== 'object' || Array.isArray(dependencies)) {
    throw new Error('dependencies 必须是对象')
  }
  let required = [
    'chatClient', 'toolRegistry', 'promptBuilder', 'outputParser', 'actionGuard',
    'observationBuilder', 'completionEvaluator', 'effectEvaluator',
    'stageManager', 'recoveryPolicy', 'failureFingerprint', 'circuitBreakerFactory'
  ]
  required.forEach(function (name) {
    if (dependencies[name] === null) throw new Error('必要执行依赖不可关闭：' + name)
  })
  let runtimeOptions = Object.assign({}, dependencies, {
    settings: settings,
    profile: options.profile,
    maxRounds: settings.runtime.maxRounds
  })
  runtimeOptions.effectEvaluator = selectDependency(dependencies, 'effectEvaluator', function () {
    return new RuntimePolicy.EffectEvaluator()
  })
  runtimeOptions.circuitBreakerFactory = selectDependency(dependencies, 'circuitBreakerFactory', function () {
    return function () {
      return new RuntimePolicy.FailureCircuitBreaker()
    }
  })
  return new Runtime(runtimeOptions)
}

function buildRuntimeTask (options) {
  options = options || {}
  let profile = options.profile || {}
  return {
    taskId: profile.taskId,
    profile: profile,
    goal: options.goal,
    maxRounds: options.maxRounds,
    controller: options.controller,
    observeArgs: options.observeArgs,
    chatOptions: options.chatOptions,
    appVersion: options.appVersion,
    deviceBucket: options.deviceBucket,
    rolloutKey: options.rolloutKey
  }
}

module.exports = {
  createRuntime: createRuntime,
  buildRuntimeTask: buildRuntimeTask
}
