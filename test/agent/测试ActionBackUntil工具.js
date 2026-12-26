let ToolRegistry = require('../../lib/mcp/ToolRegistry.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function printResult (name, result) {
  console.log(name + ': ' + JSON.stringify(result))
}

let tools = ToolRegistry.list()
assertTrue(tools.some(tool => tool.name === 'action.back_until'), '必须注册 action.back_until')
assertTrue(tools.some(tool => tool.name === 'action.open_alipay_ant_forest_reward'), '必须注册 action.open_alipay_ant_forest_reward')
let openRewardTool = tools.filter(function (tool) { return tool.name === 'action.open_alipay_ant_forest_reward' })[0]
assertTrue(openRewardTool.description.indexOf('蚂蚁森林') >= 0 && openRewardTool.description.indexOf('OCR') >= 0, '打开蚂蚁森林工具说明应包含 OCR 语义')

let startedActivity = null
let homeCallCount = 0
global.app = {
  startActivity: function (intent) {
    startedActivity = intent
    return true
  }
}
global.home = function () {
  homeCallCount++
  return true
}
let originalOcrExecutor = ToolRegistry.tools['ocr.recognize'].executor
ToolRegistry.tools['ocr.recognize'].executor = function () {
  return { enabled: true, results: [] }
}
let openRewardNoMatchResult = ToolRegistry.invoke('action.open_alipay_ant_forest_reward', { waitAfterOpen: 1, retry: 1, retryInterval: 1 })
ToolRegistry.tools['ocr.recognize'].executor = originalOcrExecutor
printResult('action.open_alipay_ant_forest_reward no match', openRewardNoMatchResult)
assertTrue(openRewardNoMatchResult.success === true, '打开蚂蚁森林工具 OCR 未命中时不应因 findOcrTarget 缺失而失败')
assertTrue(openRewardNoMatchResult.data.opened === true && openRewardNoMatchResult.data.matched === false, 'OCR 未命中时应返回 opened=true matched=false')
assertTrue(openRewardNoMatchResult.data.homeBeforeOpen === true && openRewardNoMatchResult.data.homeCalled === true, '默认应先 home 再打开蚂蚁森林')
assertTrue(homeCallCount === 1, '默认打开蚂蚁森林工具应调用一次 home')
assertTrue(startedActivity && startedActivity.data === 'alipays://platformapi/startapp?appId=60000002', '应使用支付宝蚂蚁森林 Scheme 打开')

homeCallCount = 0
ToolRegistry.tools['ocr.recognize'].executor = function () {
  return { enabled: true, results: [] }
}
let openRewardNoHomeResult = ToolRegistry.invoke('action.open_alipay_ant_forest_reward', { waitAfterOpen: 1, retry: 1, retryInterval: 1, homeBeforeOpen: false })
ToolRegistry.tools['ocr.recognize'].executor = originalOcrExecutor
printResult('action.open_alipay_ant_forest_reward no home', openRewardNoHomeResult)
assertTrue(openRewardNoHomeResult.success === true, '关闭 homeBeforeOpen 时工具仍应成功')
assertTrue(openRewardNoHomeResult.data.homeBeforeOpen === false && openRewardNoHomeResult.data.homeCalled === false, 'homeBeforeOpen=false 时不应调用 home')
assertTrue(homeCallCount === 0, '关闭 homeBeforeOpen 时 home 调用次数应为 0')

let originalGlobalHome = global.home
delete global.home
ToolRegistry.tools['ocr.recognize'].executor = function () {
  return { enabled: true, results: [] }
}
let openRewardNoHomeSupportResult = ToolRegistry.invoke('action.open_alipay_ant_forest_reward', { waitAfterOpen: 1, retry: 1, retryInterval: 1 })
ToolRegistry.tools['ocr.recognize'].executor = originalOcrExecutor
global.home = originalGlobalHome
printResult('action.open_alipay_ant_forest_reward no home support', openRewardNoHomeSupportResult)
assertTrue(openRewardNoHomeSupportResult.success === true, '环境不支持 home() 时不应导致重开工具失败')
assertTrue(openRewardNoHomeSupportResult.data.homeBeforeOpen === true && openRewardNoHomeSupportResult.data.homeCalled === false, '无 home 支持时应记录未调用但继续打开')

let originalAccessibilityFindExecutor = ToolRegistry.tools['accessibility.find'].executor
let automatorPath = require.resolve('../../lib/prototype/Automator.js')
let originalAutomatorCache = require.cache[automatorPath]
require.cache[automatorPath] = { exports: { click: function () { return true }, back: function () { return true } } }
let accessibilityFindCalls = []
ToolRegistry.tools['ocr.recognize'].executor = function () {
  return { enabled: true, results: [{ text: '领奖励', bounds: { left: 10, top: 20, right: 110, bottom: 80 } }] }
}
ToolRegistry.tools['accessibility.find'].executor = function (args) {
  accessibilityFindCalls.push(args)
  return { widgets: accessibilityFindCalls.length >= 2 ? [{ text: '我的活力值' }] : [] }
}
let openRewardConfirmedResult = ToolRegistry.invoke('action.open_alipay_ant_forest_reward', { waitAfterOpen: 1, retry: 1, retryInterval: 1, confirmTimeout: 5, confirmInterval: 1, confirmDelay: 1 })
ToolRegistry.tools['ocr.recognize'].executor = originalOcrExecutor
ToolRegistry.tools['accessibility.find'].executor = originalAccessibilityFindExecutor
if (originalAutomatorCache) {
  require.cache[automatorPath] = originalAutomatorCache
} else {
  delete require.cache[automatorPath]
}
delete global.app
delete global.home
printResult('action.open_alipay_ant_forest_reward confirmed', openRewardConfirmedResult)
assertTrue(openRewardConfirmedResult.success === true, '打开领奖励工具等待我的活力值后应成功')
assertTrue(openRewardConfirmedResult.data.matched === true && openRewardConfirmedResult.data.clicked === true, 'OCR 命中奖励按钮后应点击')
assertTrue(openRewardConfirmedResult.data.confirmed === true, '点击后应等待我的活力值确认')
assertTrue(openRewardConfirmedResult.data.confirmReason === 'text:我的活力值', '确认原因应记录我的活力值')
assertTrue(accessibilityFindCalls.length >= 2, '应轮询等待我的活力值，而不是点击后直接返回')
assertTrue(accessibilityFindCalls[0].text === '我的活力值', '应使用我的活力值作为确认关键元素')

let invalidMaxBackResult = ToolRegistry.invoke('action.back_until', { maxBack: 'bad' })
printResult('action.back_until invalid maxBack', invalidMaxBackResult)
assertTrue(invalidMaxBackResult.success === false, '非法 maxBack 应失败')

let tooManyBackResult = ToolRegistry.invoke('action.back_until', { maxBack: 999 })
printResult('action.back_until too many', tooManyBackResult)
assertTrue(tooManyBackResult.success === false, '超过最大返回次数应失败')

let noBackResult = ToolRegistry.invoke('action.back_until', { maxBack: 0, interval: 1, timeoutPerCheck: 1 })
printResult('action.back_until no back', noBackResult)
assertTrue(noBackResult.success === true, 'maxBack=0 不应崩溃')
assertTrue(typeof noBackResult.data.matched === 'boolean', '应返回 matched')
assertTrue(typeof noBackResult.data.attempts === 'number', '应返回 attempts')
assertTrue(typeof noBackResult.data.packageName === 'string', '应返回 packageName')

console.log('ActionBackUntil 工具测试通过')
