let ToolRegistry = require('../../lib/mcp/ToolRegistry.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let tools = ToolRegistry.list()
assertTrue(tools.some(tool => tool.name === 'action.sleep'), '必须注册 action.sleep')

let shortSleepResult = ToolRegistry.invoke('action.sleep', { duration: 1, reason: '测试短等待' })
console.log('action.sleep short: ' + JSON.stringify(shortSleepResult))
assertTrue(shortSleepResult.success === true, '短等待应成功')
assertTrue(shortSleepResult.data.duration === 1, '应返回实际等待时长')
assertTrue(shortSleepResult.data.reason === '测试短等待', '应返回等待原因')

let longSleepResult = ToolRegistry.invoke('action.sleep', { duration: 999999, reason: '测试最大值限制' })
console.log('action.sleep long: ' + JSON.stringify(longSleepResult))
assertTrue(longSleepResult.success === false, '超过最大等待时长应被拒绝')
assertTrue(longSleepResult.error.indexOf('超过最大等待时长') > -1, '应返回最大等待时长错误')

let invalidSleepResult = ToolRegistry.invoke('action.sleep', { duration: 'bad' })
assertTrue(invalidSleepResult.success === false, '非法 duration 应失败')

console.log('ActionSleep 工具测试通过')
