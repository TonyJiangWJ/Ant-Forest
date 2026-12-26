let ToolRegistry = require('../../lib/mcp/ToolRegistry.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function printResult (name, result) {
  console.log(name + ': ' + JSON.stringify(result))
}

let tools = ToolRegistry.list()
assertTrue(tools.some(tool => tool.name === 'accessibility.snapshot'), '必须注册 accessibility.snapshot')

let invalidMaxItemsResult = ToolRegistry.invoke('accessibility.snapshot', { maxItems: 'bad' })
printResult('accessibility.snapshot invalid maxItems', invalidMaxItemsResult)
assertTrue(invalidMaxItemsResult.success === false, '非法 maxItems 应失败')

let result = ToolRegistry.invoke('accessibility.snapshot', { maxItems: 3, includeBounds: true })
printResult('accessibility.snapshot basic', result)
assertTrue(result.success === true, 'accessibility.snapshot 基础调用应成功')
assertTrue(result.data.widgets instanceof Array, '应返回 widgets 数组')
assertTrue(typeof result.data.count === 'number', '应返回 count')
assertTrue(typeof result.data.truncated === 'boolean', '应返回 truncated')

console.log('AccessibilitySnapshot 工具测试通过')
