let ToolRegistry = require('../../lib/mcp/ToolRegistry.js')

function assertTrue (condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

function printResult (name, result) {
  console.log(name + ': ' + JSON.stringify(result))
}

let tools = ToolRegistry.list()
printResult('registered tools', tools.map(tool => tool.name))
assertTrue(tools.length > 0, '工具列表不能为空')
assertTrue(tools.some(tool => tool.name === 'state.observe'), '必须注册 state.observe')
assertTrue(tools.some(tool => tool.name === 'action.tap'), '必须注册 action.tap')

let invalidToolResult = ToolRegistry.invoke('missing.tool', {})
printResult('missing.tool', invalidToolResult)
assertTrue(invalidToolResult.success === false, '不存在的工具必须返回失败')

let invalidArgsResult = ToolRegistry.invoke('action.tap', { x: 'bad', y: 100 })
printResult('action.tap invalid args', invalidArgsResult)
assertTrue(invalidArgsResult.success === false, '参数类型错误必须返回失败')

let redactedResult = ToolRegistry.wrapResult(true, { imageBase64: 'abc', apiKey: 'secret', nested: { Authorization: 'Bearer x' } }, '', 1)
printResult('redacted result', redactedResult)
assertTrue(redactedResult.data.imageBase64 === '******', 'imageBase64 必须脱敏')
assertTrue(redactedResult.data.apiKey === '******', 'apiKey 必须脱敏')

let observeResult = ToolRegistry.invoke('state.observe', { includeOcr: false, includeAccessibility: false, includeVision: false })
printResult('state.observe safe', observeResult)
assertTrue(observeResult.success === true, 'state.observe 安全调用应成功')

console.log('Agent 工具调用基础测试通过')
