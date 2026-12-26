let AgentFailureCircuitBreaker = require('../../lib/agent/runtime/RuntimePolicy.js').FailureCircuitBreaker

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let breaker = new AgentFailureCircuitBreaker()
assertTrue(breaker.recordFailure('same').action === 'allow', '首次普通失败应允许恢复')
assertTrue(breaker.recordFailure('same').action === 'change_action', '连续两次相同失败应禁止原样重试')
assertTrue(breaker.recordFailure('other').action === 'allow', '不同失败应打断连续计数')
assertTrue(breaker.recordFailure('same').action === 'terminate_branch', '累计三次相同失败应终止策略分支')
assertTrue(breaker.check('same').terminate === true, '终止状态应可在执行前查询')

let safetyBreaker = new AgentFailureCircuitBreaker()
let safety = safetyBreaker.recordFailure('safety', { safety: true })
assertTrue(safety.action === 'terminate_branch' && safety.count === 1, '安全错误首次应立即熔断')

let persistenceBreaker = new AgentFailureCircuitBreaker()
persistenceBreaker.recordFailure('persistent')
persistenceBreaker.recordFailure('persistent')
persistenceBreaker.recordSuccess()
assertTrue(persistenceBreaker.check('persistent').allowed === true, '成功可清除连续重试阻断')
let accumulated = persistenceBreaker.recordFailure('persistent')
assertTrue(accumulated.action === 'terminate_branch', '成功或恢复计数重置不得清除累计失败历史')

console.log('AgentFailureCircuitBreaker 测试通过')
