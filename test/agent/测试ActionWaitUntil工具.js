let ToolRegistry = require('../../lib/mcp/ToolRegistry.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function printResult (name, result) {
  console.log(name + ': ' + JSON.stringify(result))
}

let tools = ToolRegistry.list()
assertTrue(tools.some(tool => tool.name === 'action.wait_until'), '必须注册 action.wait_until')

let invalidTextAnyResult = ToolRegistry.invoke('action.wait_until', { textAny: 'bad' })
printResult('action.wait_until invalid textAny', invalidTextAnyResult)
assertTrue(invalidTextAnyResult.success === false, '非法 textAny 应失败')

let tooLongResult = ToolRegistry.invoke('action.wait_until', { timeout: 999999 })
printResult('action.wait_until too long', tooLongResult)
assertTrue(tooLongResult.success === false, '超过最大等待时长应失败')

let emptyResult = ToolRegistry.invoke('action.wait_until', { timeout: 1, interval: 1 })
printResult('action.wait_until empty condition', emptyResult)
assertTrue(emptyResult.success === true, '空条件短等待不应崩溃')
assertTrue(emptyResult.data.matched === false, '空条件应返回未命中')
assertTrue(typeof emptyResult.data.elapsed === 'number', '应返回 elapsed')

console.log('ActionWaitUntil 工具测试通过')
