let DebugFloatyTools = require('../../lib/mcp/tools/DebugFloatyTools.js')
let ToolRegistry = require('../../lib/mcp/ToolRegistry.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function createMockWarningFloaty (calls) {
  return {
    addRectangle: function (text, rect, color, drawType) {
      calls.push({ method: 'addRectangle', text: text, rect: rect, color: color, drawType: drawType })
      return this
    },
    addCircle: function (text, circle, color, drawType) {
      calls.push({ method: 'addCircle', text: text, circle: circle, color: color, drawType: drawType })
      return this
    },
    addText: function (text, position, color, textSize, drawType) {
      calls.push({ method: 'addText', text: text, position: position, color: color, textSize: textSize, drawType: drawType })
      return this
    },
    clearAll: function (drawType) {
      calls.push({ method: 'clearAll', drawType: drawType })
      return this
    },
    closeFloaty: function () {
      calls.push({ method: 'closeFloaty' })
      return this
    }
  }
}

assertTrue(Array.isArray(DebugFloatyTools), 'DebugFloatyTools 必须导出工具数组')
let toolNames = DebugFloatyTools.map(function (tool) { return tool.name })
assertTrue(toolNames.indexOf('debug.floaty.rectangle') >= 0, '必须提供 debug.floaty.rectangle')
assertTrue(toolNames.indexOf('debug.floaty.circle') >= 0, '必须提供 debug.floaty.circle')
assertTrue(toolNames.indexOf('debug.floaty.text') >= 0, '必须提供 debug.floaty.text')
assertTrue(toolNames.indexOf('debug.floaty.clear') >= 0, '必须提供 debug.floaty.clear')
assertTrue(toolNames.indexOf('debug.floaty.close') >= 0, '必须提供 debug.floaty.close')
assertTrue(ToolRegistry.list().some(function (tool) { return tool.name === 'debug.floaty.rectangle' }), '默认 ToolRegistry 必须注册 debug.floaty.rectangle')

let registry = new ToolRegistry.ToolRegistry()
registry.registerAll(DebugFloatyTools)
let calls = []
let ctx = { warningFloaty: createMockWarningFloaty(calls) }

let rectangleResult = registry.invoke('debug.floaty.rectangle', { text: '允许点击范围', rect: [1, 2, 3, 4], color: '#00FF00', drawType: 'rule_browse_guard_debug' }, ctx)
assertTrue(rectangleResult.success === true, 'rectangle 合法参数应成功')
assertTrue(calls[0].method === 'addRectangle' && calls[0].rect[2] === 3, 'rectangle 应调用 WarningFloaty.addRectangle')
assertTrue(rectangleResult.data.drawn === true && rectangleResult.data.type === 'rectangle', 'rectangle 应返回绘制摘要')

let circleResult = registry.invoke('debug.floaty.circle', { text: '点击点', x: 10, y: 20, radius: 12, color: '#F44336', drawType: 'rule_browse_guard_debug' }, ctx)
assertTrue(circleResult.success === true, 'circle 合法参数应成功')
assertTrue(calls[1].method === 'addCircle' && calls[1].circle.x === 10 && calls[1].circle.y === 20, 'circle 应调用 WarningFloaty.addCircle')

let textResult = registry.invoke('debug.floaty.text', { text: 'Guard拒绝', x: 80, y: 120, color: '#F44336', textSize: 30, drawType: 'rule_browse_guard_debug' }, ctx)
assertTrue(textResult.success === true, 'text 合法参数应成功')
assertTrue(calls[2].method === 'addText' && calls[2].position.x === 80 && calls[2].position.y === 120, 'text 应调用 WarningFloaty.addText')

let clearResult = registry.invoke('debug.floaty.clear', { drawType: 'rule_browse_guard_debug' }, ctx)
assertTrue(clearResult.success === true, 'clear 应成功')
assertTrue(calls[3].method === 'clearAll' && calls[3].drawType === 'rule_browse_guard_debug', 'clear 应按 drawType 调用 clearAll')

let invalidRectResult = registry.invoke('debug.floaty.rectangle', { rect: [1, 2, 0, 4] }, ctx)
assertTrue(invalidRectResult.success === false && invalidRectResult.error.indexOf('rect') >= 0, '无效 rect 应返回清晰错误')

let invalidCircleResult = registry.invoke('debug.floaty.circle', { x: 10, y: 20, radius: -1 }, ctx)
assertTrue(invalidCircleResult.success === false && invalidCircleResult.error.indexOf('radius') >= 0, '无效 radius 应返回清晰错误')

let closeResult = registry.invoke('debug.floaty.close', {}, ctx)
assertTrue(closeResult.success === true, 'close 本地调用应成功')
assertTrue(calls[4].method === 'closeFloaty', 'close 应调用 WarningFloaty.closeFloaty')

console.log('DebugFloatyTools 测试通过')
