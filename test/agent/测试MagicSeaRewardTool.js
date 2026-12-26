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
let findCalls = []
ToolRegistry.invoke = function (name, args, ctx) {
  if (name === 'accessibility.find') {
    findCalls.push(args)
    if (args.text === '立即领取') return { success: true, data: { widgets: [{ text: '立即领取', bounds: { centerX: 120, centerY: 240 } }] }, error: '', cost: 0 }
    if (args.text === '收下') return { success: true, data: { widgets: [{ text: '收下', bounds: { centerX: 360, centerY: 480 } }] }, error: '', cost: 0 }
    return { success: true, data: { widgets: [] }, error: '', cost: 0 }
  }
  return originalInvoke(name, args, ctx)
}

let result = ToolRegistry.invoke('action.claim_magic_sea_reward', {
  claimText: '立即领取',
  confirmText: '收下',
  confirmRetry: 2,
  confirmRetryInterval: 1,
  confirmDelay: 1
})

ToolRegistry.invoke = originalInvoke

assertTrue(result.success === true, '神奇海洋领取工具应执行成功')
assertTrue(result.data.claimed === true && result.data.confirmed === true, '应返回已领取且已确认')
assertTrue(findCalls[0].text === '立即领取', '应先通过无障碍查找立即领取')
assertTrue(findCalls.some(function (call) { return call.text === '收下' }), '领取后应通过无障碍查找收下')
assertTrue(clickCalls.length === 2, '应点击立即领取和收下两个按钮')
assertTrue(clickCalls[0].x === 120 && clickCalls[0].y === 240, '应点击立即领取中心')
assertTrue(clickCalls[1].x === 360 && clickCalls[1].y === 480, '应点击收下中心')

console.log('MagicSeaRewardTool 测试通过')
