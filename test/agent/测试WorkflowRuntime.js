let assert = require('assert')
let Runtime = require('../../lib/agent/runtime/Runtime.js')
let Settings = require('../../lib/agent/Settings.js')

// Retired node execution is rejected before any model, device, or history effect.
// Active action/recovery/cancellation/risk behavior is covered by HybridRuntime,
// HybridRuntimeRecovery, HybridActionGuard, and BrowseTaskListRuleRunner tests.
function profile () {
  return {
    taskId: 'retired_workflow',
    runtime: { mode: 'hybrid' },
    perception: {},
    tools: ['state.observe', 'action.tap'],
    stages: [{ id: 'observe', allowedTools: ['state.observe', 'action.tap'], expectedPageTypes: ['task_list', 'all_done'] }],
    guardrails: {},
    completion: { successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] }
  }
}

let effects = []
let runtime = new Runtime({
  settings: Settings.resolve({ enabled: true }),
  toolRegistry: { invoke: function () { effects.push('tool'); throw new Error('unexpected tool') }, list: function () { return [] } },
  chatClient: { chat: function () { effects.push('model'); throw new Error('unexpected model') } },
  observationBuilder: { observe: function () { effects.push('observe'); return { perception: { pageType: 'all_done', confidence: 1 } } } },
  apiSessionStore: { startSession: function () { effects.push('session') } },
  traceStore: null,
  maxRounds: 1
})

;[1, 2].forEach(function (version) {
  let legacy = profile()
  legacy.workflowV2 = { version: version, entry: 'observe', nodes: [{ id: 'observe', type: 'observe' }] }
  let original = JSON.stringify(legacy)
  let result = runtime.run({ profile: legacy })
  assert.strictEqual(result.success, false)
  assert.strictEqual(result.errorCode, 'PROFILE_INVALID')
  assert.ok(result.message.indexOf('workflowV2') >= 0)
  assert.strictEqual(JSON.stringify(legacy), original, '拒绝旧流程不得偷偷迁移或删除用户字段')
  assert.strictEqual(runtime.running, false)
})
;['workflow', 'legacy', 'rule'].forEach(function (mode) {
  let invalid = profile()
  invalid.runtime.mode = mode
  let result = runtime.run({ profile: invalid })
  assert.strictEqual(result.errorCode, 'PROFILE_INVALID')
})
assert.deepStrictEqual(effects, [], '旧流程拒绝必须发生于所有副作用之前')
let valid = runtime.run({ profile: profile() })
assert.strictEqual(valid.success, true, '退役拒绝不能阻塞下一次合法 hybrid 运行')
assert.strictEqual(runtime.running, false)
assert.ok(effects.indexOf('observe') >= 0)
assert.strictEqual(effects.indexOf('model'), -1)
assert.strictEqual(effects.indexOf('tool'), -1)
console.log('WorkflowRuntime 退役契约测试通过')
