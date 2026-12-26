let HybridCompletionEvaluator = require('../../lib/agent/runtime/RuntimePolicy.js').CompletionEvaluator

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let evaluator = new HybridCompletionEvaluator()
let baseProfile = {
  guardrails: { maxConsecutiveNoTask: 3, maxRecoveryAttempts: 2 },
  completion: {
    successWhen: ['pageType == all_done', 'consecutiveNoTask >= maxConsecutiveNoTask'],
    failWhen: ['round >= maxRounds', 'recoveryAttempts > maxRecoveryAttempts']
  },
  maxRounds: 5
}

let allDone = evaluator.evaluate(baseProfile, { round: 1, consecutiveNoTask: 0, recoveryAttempts: 0 }, { vlmPerception: { pageType: 'all_done' } })
assertTrue(allDone.matched === true && allDone.success === true, 'all_done 页面应判定成功完成')

let unifiedPriority = evaluator.evaluate(baseProfile, { round: 1, consecutiveNoTask: 0, recoveryAttempts: 0 }, { perception: { pageType: 'task_list' }, vlmPerception: { pageType: 'all_done' } })
assertTrue(unifiedPriority.matched === false, '统一 perception 应优先于 vlmPerception，避免 VLM 冲突时误完成')

let noTask = evaluator.evaluate(baseProfile, { round: 2, consecutiveNoTask: 3, maxConsecutiveNoTask: 3, recoveryAttempts: 0 }, { vlmPerception: { pageType: 'task_list' } })
assertTrue(noTask.matched === true && noTask.success === true, '连续无任务达到阈值应判定成功完成')

let tooManyRecovery = evaluator.evaluate(baseProfile, { round: 2, consecutiveNoTask: 0, recoveryAttempts: 3 }, { vlmPerception: { pageType: 'unknown' } })
assertTrue(tooManyRecovery.matched === true && tooManyRecovery.success === false, '无 reopenTaskList 配置时恢复次数超限应判定失败')

let reopenProfile = Object.assign({}, baseProfile, { recovery: { reopenTaskList: { tool: 'action.open_alipay_ant_forest_reward' } } })
let reopenTooManyRecovery = evaluator.evaluate(reopenProfile, { round: 2, consecutiveNoTask: 0, recoveryAttempts: 3 }, { vlmPerception: { pageType: 'unknown' } })
assertTrue(reopenTooManyRecovery.matched === false, '配置 reopenTaskList 后恢复次数超限不应判定最终失败')

let maxRound = evaluator.evaluate(baseProfile, { round: 5, consecutiveNoTask: 0, recoveryAttempts: 0 }, { vlmPerception: { pageType: 'task_list' } })
assertTrue(maxRound.matched === true && maxRound.success === false, '达到最大轮数应判定失败')

let keepRunning = evaluator.evaluate(baseProfile, { round: 1, consecutiveNoTask: 1, recoveryAttempts: 0 }, { vlmPerception: { pageType: 'task_list' } })
assertTrue(keepRunning.matched === false, '未命中完成/失败条件时应继续运行')

assertTrue(evaluator.evaluate(baseProfile, { round: 9, recoveryAttempts: 9 }, {
  pageState: 'all_done'
}).success === true, '完成判定保留 pageState 回退，成功优先于轮数及恢复超限')
assertTrue(evaluator.evaluate(baseProfile, { round: 9, consecutiveNoTask: 3 }, {}).success === true,
  '连续无任务成功仍优先于轮数超限')
assertTrue(evaluator.evaluate(baseProfile, { recoveryAttempts: 2 }, {}).matched === false,
  '恢复次数等于上限不应判定超限')
assertTrue(evaluator.evaluate(baseProfile, { recoveryAttempts: 3, maxRecoveryAttempts: 0 }, {}).matched === true,
  '完成判定中 state 零上限仍回退 Profile，不混用恢复策略数值规则')
console.log('HybridCompletionEvaluator 测试通过')
