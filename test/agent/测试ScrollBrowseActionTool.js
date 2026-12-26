let ToolRegistry = require('../../lib/mcp/ToolRegistry.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let tools = ToolRegistry.list()
assertTrue(tools.some(function (tool) { return tool.name === 'action.scroll_browse' }), '必须注册 action.scroll_browse')

let automatorPath = require.resolve('../../lib/prototype/Automator.js')
let originalAutomatorCache = require.cache[automatorPath]
let scrollCalls = []
require.cache[automatorPath] = { exports: {
  randomScrollDown: function () { scrollCalls.push('down'); return true },
  randomScrollUp: function () { scrollCalls.push('up'); return true }
} }
let originalSleep = global.sleep
global.sleep = function () {}

let scrollResult = ToolRegistry.invoke('action.scroll_browse', { duration: 3, interval: 1, directionPattern: 'alternating', reason: '测试滑动浏览' })
assertTrue(scrollResult.success === true, '合法滑动浏览应成功')
assertTrue(scrollResult.data.reason === '测试滑动浏览', '应返回动作原因')
assertTrue(scrollResult.data.directionPattern === 'alternating', '应返回滑动模式')
assertTrue(scrollResult.data.scrollCount === 3, '应按 duration / interval 计算滑动次数')
assertTrue(scrollCalls.join(',') === 'down,up,down', '应上下交替滑动并以下滑开始')
assertTrue(typeof scrollResult.data.elapsed === 'number', '应返回 elapsed')

let tooLongResult = ToolRegistry.invoke('action.scroll_browse', { duration: 999999, interval: 1000 })
assertTrue(tooLongResult.success === false, '超过最大滑动浏览时长应失败')
assertTrue(tooLongResult.error.indexOf('超过最大滑动浏览时长') >= 0, '应返回最大滑动浏览时长错误')

let invalidPatternResult = ToolRegistry.invoke('action.scroll_browse', { duration: 1000, interval: 1000, directionPattern: 'random' })
assertTrue(invalidPatternResult.success === false, '非法 directionPattern 应失败')

scrollCalls = []
let zeroDurationResult = ToolRegistry.invoke('action.scroll_browse', { duration: 0, interval: 1000 })
assertTrue(zeroDurationResult.success === true, 'duration=0 应合法且不滑动')
assertTrue(zeroDurationResult.data.duration === 0 && zeroDurationResult.data.scrollCount === 0, 'duration=0 应返回零时长和零滑动次数')
assertTrue(scrollCalls.length === 0, 'duration=0 不应调用滑动')

let negativeDurationResult = ToolRegistry.invoke('action.scroll_browse', { duration: -1, interval: 1000 })
assertTrue(negativeDurationResult.success === false, '负数 duration 应失败')
let nanDurationResult = ToolRegistry.invoke('action.scroll_browse', { duration: NaN, interval: 1000 })
assertTrue(nanDurationResult.success === false, 'NaN duration 应失败')
let infiniteIntervalResult = ToolRegistry.invoke('action.scroll_browse', { duration: 1000, interval: Infinity })
assertTrue(infiniteIntervalResult.success === false, 'Infinity interval 应失败')

if (typeof originalSleep === 'function') {
  global.sleep = originalSleep
} else {
  delete global.sleep
}
if (originalAutomatorCache) {
  require.cache[automatorPath] = originalAutomatorCache
} else {
  delete require.cache[automatorPath]
}

console.log('ScrollBrowseActionTool 测试通过')
