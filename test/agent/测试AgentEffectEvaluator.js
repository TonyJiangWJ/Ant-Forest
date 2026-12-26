let AgentEffectEvaluator = require('../../lib/agent/runtime/RuntimePolicy.js').EffectEvaluator

function assertTrue (condition, message) { if (!condition) throw new Error(message) }

let evaluator = new AgentEffectEvaluator()
let base = { action: { tool: 'action.tap', arguments: { targetRole: 'task_entry' } }, toolResult: { success: true }, stageId: 'find', observation: { perception: { pageType: 'task_list', packageName: 'alipay' } } }
function evaluate (contract, context) { return evaluator.evaluate(Object.assign({}, base, { contract: contract }), Object.assign({ stageId: 'content', observation: { perception: { pageType: 'content_page', packageName: 'alipay', targetStates: { reward: 'claimed' } } } }, context || {})) }
assertTrue(evaluate({ anyOf: [{ type: 'stageChanged' }] }).status === 'verified_success', '应验证阶段迁移')
assertTrue(evaluate({ anyOf: [{ type: 'stageIs', value: 'content' }] }).status === 'verified_success', '应验证目标阶段')
assertTrue(evaluate({ anyOf: [{ type: 'pageTypeChanged' }] }).status === 'verified_success', '应验证页面类型变化')
assertTrue(evaluate({ anyOf: [{ type: 'pageTypeIs', value: 'content_page' }] }).status === 'verified_success', '应验证页面类型')
assertTrue(evaluate({ anyOf: [{ type: 'targetStateIs', targetRole: 'reward', value: 'claimed' }] }).status === 'verified_success', '应验证目标状态')
assertTrue(evaluator.evaluate(Object.assign({}, base, { observation: { perception: { packageName: 'other' } }, contract: { anyOf: [{ type: 'packageChanged', allowedPackages: ['alipay'] }] } }), { stageId: 'content', observation: { perception: { packageName: 'alipay' } } }).status === 'verified_success', '应验证包名变化及允许列表')
assertTrue(evaluate({ anyOf: [{ type: 'packageIs', value: 'alipay' }] }).status === 'verified_success', '应验证包名')
assertTrue(evaluate({ anyOf: [{ type: 'completionMatched' }] }, { completionMatched: true }).status === 'verified_success', '应验证完成条件')
assertTrue(evaluate({ allOf: [{ type: 'pageTypeIs', value: 'missing' }] }).status === 'verified_failure', '未观察到效果应失败')
assertTrue(evaluator.evaluate(base, {}).status === 'unverified_success', '缺少契约应返回未验证成功')
assertTrue(evaluator.evaluate(Object.assign({}, base, { contract: { anyOf: [{ type: 'pageTypeChanged' }] } }), {}).status === 'unverified_success', '没有下一轮观察时不得把契约判定为失败')
assertTrue(evaluator.evaluate({ action: base.action, toolResult: { success: false } }, {}).status === 'tool_failure', '工具失败应单独记录')
let stage = { expectedEffects: { anyOf: [{ type: 'pageTypeIs', value: 'wrong' }] }, actionEffects: { 'action.tap:task_entry': { anyOf: [{ type: 'pageTypeIs', value: 'content_page' }] } } }
assertTrue(evaluator.getContract({}, stage, base.action) === stage.actionEffects['action.tap:task_entry'], '动作契约应覆盖阶段契约')
assertTrue(evaluate({ anyOf: [{ type: 'pageTypeIs', value: 'content_page' }],
  allOf: [{ type: 'packageIs', value: 'other' }] }).status === 'verified_failure', 'anyOf 命中不能绕过 allOf')
assertTrue(evaluate({ anyOf: [], allOf: [] }).status === 'verified_failure', '空契约不能作为成功证明')
assertTrue(evaluate({ anyOf: [{ type: 'unknown' }] }).status === 'verified_failure', '未知条件必须拒绝')
assertTrue(evaluate({ anyOf: [{ type: 'pageTypeIs', value: 'all_done' }] }, {
  observation: { pageState: 'all_done' }
}).status === 'verified_failure', '效果判定不能借用完成判定的 pageState 回退')
assertTrue(evaluate({ anyOf: [{ type: 'packageChanged', allowedPackages: ['other'] }] }).status === 'verified_failure',
  '包名相同不能满足变化条件，即使有允许列表')
assertTrue(evaluator.evaluate(Object.assign({}, base, { toolResult: { success: 1 } }), {}).status === 'tool_failure',
  'truthy 工具结果不能代替明确成功')
console.log('AgentEffectEvaluator 测试通过')
