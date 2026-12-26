const path = require('path')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

const root = path.resolve(__dirname, '..', '..')
const automatorPath = path.join(root, 'lib', 'prototype', 'Automator.js')
let clickCalls = []
let sleepCalls = []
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

global.sleep = function (duration) { sleepCalls.push(duration) }
global.app = {
  started: null,
  startActivity: function (args) { this.started = args }
}

global.runtime = {}

global.currentPackage = function () { return 'com.eg.android.AlipayGphone' }

let ToolRegistry = require('../../lib/mcp/ToolRegistry.js')
let originalInvoke = ToolRegistry.invoke.bind(ToolRegistry)
let ocrCalls = []
let findCalls = []
let drawerOcrAttempts = 0
ToolRegistry.invoke = function (name, args, ctx) {
  if (name === 'accessibility.find') {
    findCalls.push(args)
    if (args.text === '打开') return { success: true, data: { widgets: [{ text: '打开', bounds: { centerX: 400, centerY: 900 } }] }, error: '', cost: 0 }
    if (args.id === 'user-energy-info') return { success: true, data: { widgets: [] }, error: '', cost: 0 }
    return { success: true, data: { widgets: [] }, error: '', cost: 0 }
  }
  if (name === 'ocr.recognize') {
    ocrCalls.push(args)
    if (args.regex === '奖励') return { success: true, data: { results: [{ label: '奖励', bounds: { left: 900, top: 1700, right: 1000, bottom: 1800 } }] }, error: '', cost: 0 }
    if (args.regex === '做任务领奖励') {
      drawerOcrAttempts++
      if (drawerOcrAttempts < 3) return { success: true, data: { results: [] }, error: '', cost: 0 }
      return { success: true, data: { results: [{ label: '做任务领奖励', bounds: { left: 200, top: 1200, right: 600, bottom: 1260 } }] }, error: '', cost: 0 }
    }
    return { success: true, data: { results: [] }, error: '', cost: 0 }
  }
  return originalInvoke(name, args, ctx)
}

let result = ToolRegistry.invoke('action.open_magic_sea_task_list', {
  appId: '2021003115672468',
  openDialogText: '打开',
  rewardButtonOcrText: '奖励',
  rewardButtonRegion: [720, 1450, 360, 500],
  taskDrawerOcrText: '做任务领奖励',
  drawerVerifyRetry: 3,
  drawerVerifyInterval: 500,
  waitAfterOpen: 1000,
  waitBeforeRewardOcr: 1000
})

ToolRegistry.invoke = originalInvoke

assertTrue(result.success === true, '打开神奇海洋任务列表工具应执行成功')
assertTrue(result.data.opened === true && result.data.drawerVerified === true, '应打开并校验任务抽屉')
assertTrue(result.data.entered === false, '神奇海洋 id 检测超时不应阻断后续 OCR 打开奖励抽屉')
assertTrue(global.app.started && String(global.app.started.data).indexOf('2021003115672468') >= 0, '应通过神奇海洋 appId Scheme 打开')
assertTrue(findCalls.some(function (call) { return call.text === '打开' }), '应处理打开确认对话框')
assertTrue(ocrCalls.some(function (call) { return call.regex === '奖励' && Array.isArray(call.region) }), '应在限定区域 OCR 查找奖励按钮')
assertTrue(ocrCalls.some(function (call) { return call.regex === '做任务领奖励' }), '应 OCR 校验任务抽屉')
assertTrue(drawerOcrAttempts === 3, '任务抽屉 OCR 应按 500ms 间隔重试 3 次直到命中')
assertTrue(sleepCalls[0] === 1000 && sleepCalls[1] === 1000, '打开后应等待 1000ms，神奇海洋检测后应再等待 1000ms 再 OCR 奖励')
assertTrue(sleepCalls.filter(function (duration) { return duration === 500 }).length === 2, '任务抽屉 OCR 未命中时应按 500ms 间隔等待')
assertTrue(clickCalls.some(function (call) { return call.x === 950 && call.y === 1750 }), '应点击 OCR 奖励按钮中心')

console.log('MagicSeaOpenTaskListTool 测试通过')
