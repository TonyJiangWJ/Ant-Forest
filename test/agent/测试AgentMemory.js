let AgentMemory = require('../../lib/agent/runtime/RuntimePolicy.js').Memory
function assertTrue (condition, message) { if (!condition) throw new Error(message) }
let memory = new AgentMemory({ limits: { observations: 2, actions: 2, failures: 2, outcomes: 2 } })
for (let i = 1; i <= 3; i++) {
  memory.nextRound()
  memory.addObservation(i)
  memory.addAction({ id: i }, { success: true })
  memory.addFailure('failure-' + i)
  memory.addOutcome({ status: 'outcome-' + i })
}
assertTrue(memory.observations.length === 2 && memory.observations[0].observation === 2, '观察应淘汰最旧项')
assertTrue(memory.actions.length === 2 && memory.actions[0].action.id === 2, '动作应淘汰最旧项')
assertTrue(memory.failures.length === 2 && memory.failures[0].failure === 'failure-2', '失败应淘汰最旧项')
assertTrue(memory.outcomes.length === 2 && memory.outcomes[0].outcome.status === 'outcome-2', '结果应淘汰最旧项')
assertTrue(memory.summary().outcomes.length === 2, '摘要应稳定包含有界 outcomes')
let RuntimePolicy = require('../../lib/agent/runtime/RuntimePolicy.js')
let assert = require('assert')
let fs = require('fs')
let vm = require('vm')
// 仅读取待测源码；沙箱拒绝外部依赖及所有外部能力，验证加载/构造/纯规则可独立使用。
let sandbox = { module: { exports: {} }, require: function () { throw new Error('策略不得加载外部模块') } }
;['files', 'runtime', 'http', 'device', 'config'].forEach(function (name) {
  Object.defineProperty(sandbox, name, { get: function () { throw new Error('策略不得访问 ' + name) } })
})
vm.runInNewContext(fs.readFileSync(require.resolve('../../lib/agent/runtime/RuntimePolicy.js'), 'utf8'), sandbox)
assert.deepStrictEqual(Object.keys(sandbox.module.exports).sort(), [
  'CompletionEvaluator', 'EffectEvaluator', 'FailureCircuitBreaker', 'Memory', 'RecoveryPolicy', 'StageManager', 'fingerprint'
])
Object.keys(sandbox.module.exports).forEach(function (key) {
  if (key !== 'fingerprint') new sandbox.module.exports[key]()
})
assertTrue(!!sandbox.module.exports.fingerprint.create({}).id, '纯指纹入口不应访问外部能力')
let independent = new AgentMemory()
assertTrue(independent.round === 0 && independent.actions.length === 0, 'Memory 实例状态不得共享')
let firstBreaker = new RuntimePolicy.FailureCircuitBreaker()
let secondBreaker = new RuntimePolicy.FailureCircuitBreaker()
firstBreaker.recordFailure('same')
firstBreaker.recordFailure('same')
assertTrue(secondBreaker.check('same').allowed && secondBreaker.check('same').count === 0, '熔断计数必须实例隔离')

let stages = new RuntimePolicy.StageManager()
let profile = { stages: [
  { id: 'find', allowedNextStages: ['verify'], expectedPageTypes: ['task_list'] },
  { id: 'verify' }, { id: 'finish' }
] }
assertTrue(stages.getInitialStageId(profile) === 'find', '应选择首阶段')
assertTrue(stages.getInitialStageId({}) === 'default', '无阶段时使用默认阶段')
assert.deepStrictEqual(stages.findStage({ tools: ['state.observe'] }, 'missing'), {
  id: 'default', allowedTools: ['state.observe']
})
assertTrue(stages.findStage(profile, 'missing') === null, '未知阶段不可解析')
assertTrue(stages.validateNextStage(profile, profile.stages[0], '').stageId === 'find', '空迁移保持当前阶段')
assertTrue(stages.validateNextStage(profile, profile.stages[0], 'verify').valid, '允许的迁移应通过')
assertTrue(!stages.validateNextStage(profile, profile.stages[0], 'finish').valid, '存在但未授权的迁移应拒绝')
assertTrue(!stages.validateNextStage(profile, profile.stages[0], 'missing').valid, '未知迁移应拒绝')
assertTrue(stages.isExpectedPageType(profile.stages[0], ''), '缺少页面类型保持原有允许语义')
assertTrue(!stages.isExpectedPageType(profile.stages[0], 'content'), '错误页面类型应拒绝')
assertTrue(stages.isExpectedPageType(profile.stages[1], 'content'), '未限制页面类型时应允许')
console.log('AgentMemory / RuntimePolicy 纯加载、实例隔离及 StageManager 测试通过')
