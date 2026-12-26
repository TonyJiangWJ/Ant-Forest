let assert = require('assert')
let Profiles = require('../../lib/agent/profiles/AgentProfiles.js')

// The retired node grammar has no validator or migration path. Only complete
// hybrid profiles are accepted; stage/tool authorization remains mandatory.
function profile () {
  return {
    taskId: 'validator_retirement',
    runtime: { mode: 'hybrid' },
    perception: {},
    tools: ['state.observe', 'action.tap'],
    stages: [{ id: 'observe', allowedTools: ['state.observe'], expectedPageTypes: ['task_list'] }],
    guardrails: {},
    completion: { successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] },
    extension: { preserved: true }
  }
}

let valid = profile()
let before = JSON.stringify(valid)
let accepted = Profiles.validate(valid)
assert.strictEqual(accepted.success, true)
assert.strictEqual(JSON.stringify(valid), before, '校验不得修改输入文档')
assert.strictEqual(accepted.normalized.extension.preserved, true)
;[null, {}, { version: 1, entry: 'observe', nodes: [] }, { version: 2, entry: 'decide', nodes: [] }].forEach(function (workflow) {
  let legacy = profile()
  legacy.workflowV2 = workflow
  let source = JSON.stringify(legacy)
  let result = Profiles.validate(legacy)
  assert.strictEqual(result.success, false)
  assert.ok(result.errors.some(function (error) { return error.indexOf('workflowV2') >= 0 }))
  assert.strictEqual(JSON.stringify(legacy), source, '不得静默清洗旧 workflowV2')
})
let unauthorized = profile()
unauthorized.stages[0].allowedTools.push('action.swipe')
assert.strictEqual(Profiles.validate(unauthorized).success, false, '阶段不得越过 Profile 工具授权')
let duplicate = profile()
duplicate.stages.push(JSON.parse(JSON.stringify(duplicate.stages[0])))
assert.strictEqual(Profiles.validate(duplicate).success, false, '重复阶段必须拒绝')
let traversal = profile()
traversal.taskId = '../config'
assert.strictEqual(Profiles.validate(traversal).success, false, '路径穿越 taskId 必须拒绝')
;['workflow', 'legacy', 'rule'].forEach(function (mode) {
  let invalid = profile()
  invalid.runtime.mode = mode
  assert.strictEqual(Profiles.validate(invalid).success, false, '只接受 hybrid 运行模式')
})
console.log('AgentWorkflowValidator 退役契约测试通过')
