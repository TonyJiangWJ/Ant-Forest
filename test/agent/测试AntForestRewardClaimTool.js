const path = require('path')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

const root = path.resolve(__dirname, '..', '..')
const automatorPath = path.join(root, 'lib', 'prototype', 'Automator.js')
let clickCalls = []
require.cache[automatorPath] = {
  id: automatorPath,
  filename: automatorPath,
  loaded: true,
  exports: {
    click: function (x, y) {
      clickCalls.push({ x: x, y: y })
      return true
    },
    back: function () { return true },
    swipe: function () { return true }
  }
}

global.sleep = function () {}

let ToolRegistry = require('../../lib/mcp/ToolRegistry.js')
let originalInvoke = ToolRegistry.invoke.bind(ToolRegistry)
let invokeCalls = []
ToolRegistry.invoke = function (name, args, ctx) {
  invokeCalls.push({ name: name, args: args || {} })
  if (name === 'ocr.recognize') return { success: true, data: { results: [{ label: '立即抽奖', bounds: { left: 500, top: 900, right: 700, bottom: 980 } }] }, error: '', cost: 0 }
  return originalInvoke(name, args, ctx)
}

let result = ToolRegistry.invoke('action.claim_alipay_ant_forest_reward', {
  claimTexts: ['领取奖励', '立即领取'],
  immediateLotteryRegex: '立即抽奖',
  immediateLotteryPopupDelay: 1,
  immediateLotteryRewardKeywords: ['抽奖任务'],
  __rewardElement: {
    text: '领取奖励',
    taskTitle: '抽奖任务',
    taskKey: '抽奖任务',
    center: [100, 200]
  }
})

ToolRegistry.invoke = originalInvoke

assertTrue(result.success === true, '活力值领取工具应执行成功')
assertTrue(result.data.claimed === true, '应点击奖励按钮')
assertTrue(result.data.lotteryMatched === true, '命中奖励后应识别立即抽奖')
assertTrue(clickCalls.some(function (call) { return call.x === 100 && call.y === 200 }), '应点击奖励元素中心')
assertTrue(invokeCalls.some(function (call) { return call.name === 'ocr.recognize' && call.args.regex === '立即抽奖' }), '应 OCR 查找立即抽奖')
assertTrue(clickCalls.some(function (call) { return call.x === 600 && call.y === 940 }), 'OCR 命中后应点击立即抽奖中心')

// 场景 2：rewardElement 无 taskTitle（仅文本“立即领取”）首次点击后弹出“立即抽奖”，且后续弹出“开心收下”结果确认
clickCalls = []
invokeCalls = []
ToolRegistry.invoke = function (name, args, ctx) {
  invokeCalls.push({ name: name, args: args || {} })
  if (name === 'ocr.recognize' && args.regex === '立即抽奖') {
    return { success: true, data: { results: [{ label: '立即抽奖', bounds: { left: 583, top: 2248, right: 857, bottom: 2329 } }] }, error: '', cost: 0 }
  }
  if (name === 'ocr.recognize' && String(args.regex || '').indexOf('开心收下') >= 0) {
    return { success: true, data: { results: [{ label: '开心收下', bounds: { left: 500, top: 2000, right: 900, bottom: 2100 } }] }, error: '', cost: 0 }
  }
  return originalInvoke(name, args, ctx)
}
let untitledResult = ToolRegistry.invoke('action.claim_alipay_ant_forest_reward', {
  claimTexts: ['领取奖励', '立即领取'],
  immediateLotteryRegex: '立即抽奖',
  immediateLotteryPopupDelay: 1,
  immediateLotteryPostClickDelay: 1,
  immediateLotteryConfirmRegex: '^(开心收下|收下|知道了|关闭)$',
  __rewardElement: {
    text: '立即领取',
    center: [1146, 1913]
  }
}, { state: {} })
ToolRegistry.invoke = originalInvoke

assertTrue(untitledResult.success === true, '无 taskTitle 的立即领取应执行成功')
assertTrue(untitledResult.data.lotteryMatched === true && untitledResult.data.lotteryClicked === true, '无 taskTitle 首次点击也应探测并点击立即抽奖')
assertTrue(untitledResult.data.lotteryConfirmMatched === true && untitledResult.data.lotteryConfirmClicked === true, '点击立即抽奖后应识别并点击结果确认按钮')
assertTrue(clickCalls.some(function (call) { return call.x === 720 && call.y === 2288 }), '应点击立即抽奖按钮中心')
assertTrue(clickCalls.some(function (call) { return call.x === 700 && call.y === 2050 }), '应点击开心收下按钮中心')

// 场景 3：独立调用 action.dismiss_overlay_by_ocr 解除遮挡悬浮窗
clickCalls = []
ToolRegistry.invoke = function (name, args, ctx) {
  if (name === 'ocr.recognize' && args.regex === '立即抽奖') {
    return { success: true, data: { results: [{ label: '立即抽奖', bounds: { left: 583, top: 2248, right: 857, bottom: 2329 } }] }, error: '', cost: 0 }
  }
  if (name === 'ocr.recognize') {
    return { success: true, data: { results: [] }, error: '', cost: 0 }
  }
  return originalInvoke(name, args, ctx)
}
let dismissResult = ToolRegistry.invoke('action.dismiss_overlay_by_ocr', {
  regex: '立即抽奖',
  retry: 1,
  postClickDelay: 1,
  confirmRegex: '^(开心收下|收下)$'
})
ToolRegistry.invoke = originalInvoke

assertTrue(dismissResult.success === true && dismissResult.data.matched === true && dismissResult.data.clicked === true, 'action.dismiss_overlay_by_ocr 应成功识别并点击遮挡按钮')
assertTrue(clickCalls.length === 1 && clickCalls[0].x === 720 && clickCalls[0].y === 2288, '应准确点击遮挡按钮中心')

// 场景 4：点击“立即抽奖”后存在延迟动画，前 2 次确认 OCR 为空，第 3 次才出现“收下奖励”，应透传重试次数并自动点击“收下奖励”关闭
clickCalls = []
let confirmProbeCount = 0
ToolRegistry.invoke = function (name, args, ctx) {
  if (name === 'ocr.recognize' && args.regex === '立即抽奖') {
    return { success: true, data: { results: [{ label: '立即抽奖', bounds: { left: 583, top: 2248, right: 857, bottom: 2329 } }] }, error: '', cost: 0 }
  }
  if (name === 'ocr.recognize' && String(args.regex || '').indexOf('收下奖励') >= 0) {
    confirmProbeCount++
    if (confirmProbeCount < 3) {
      return { success: true, data: { results: [] }, error: '', cost: 0 }
    }
    return { success: true, data: { results: [{ label: '收下奖励', bounds: { left: 520, top: 2100, right: 920, bottom: 2200 } }] }, error: '', cost: 0 }
  }
  return originalInvoke(name, args, ctx)
}
let delayedReceiveResult = ToolRegistry.invoke('action.claim_alipay_ant_forest_reward', {
  claimTexts: ['领取奖励', '立即领取'],
  immediateLotteryRegex: '立即抽奖',
  immediateLotteryPopupDelay: 1,
  immediateLotteryPostClickDelay: 1,
  immediateLotteryConfirmRetry: 5,
  immediateLotteryConfirmInterval: 1,
  __rewardElement: {
    text: '立即领取',
    center: [1146, 1913]
  }
}, { state: {} })
ToolRegistry.invoke = originalInvoke

assertTrue(delayedReceiveResult.success === true, '延迟动画后出现收下奖励应执行成功')
assertTrue(confirmProbeCount === 3, '应在第 3 次确认 OCR 探测命中收下奖励后立即停止重试')
assertTrue(delayedReceiveResult.data.lotteryConfirmMatched === true && delayedReceiveResult.data.lotteryConfirmClicked === true, '默认确认正则应命中并点击收下奖励')
assertTrue(clickCalls.some(function (call) { return call.x === 720 && call.y === 2150 }), '应点击收下奖励按钮中心')

console.log('AntForestRewardClaimTool 测试通过')
