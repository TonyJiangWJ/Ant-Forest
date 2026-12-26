let Brain = require('../../lib/agent/model/BrainClient.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let actionResult = Brain.parseOutput('{"thought":"点击任务","action":{"tool":"action.tap","arguments":{"x":10,"y":20}},"expectation":"进入内容页","stageUpdate":{"nextStage":"enter_content","reason":"已点击"}}')
assertTrue(actionResult.type === 'action', '应解析 action 类型')
assertTrue(actionResult.action.tool === 'action.tap', '应保留 action.tool')
assertTrue(actionResult.stageUpdate.nextStage === 'enter_content', '应保留 stageUpdate')

let finishResult = Brain.parseOutput('前缀 {"thought":"完成","finish":{"success":true,"message":"done"}} 后缀')
assertTrue(finishResult.type === 'finish', '应从包裹文本解析 finish')
assertTrue(finishResult.finish.success === true, 'finish.success 应为 true')

let recoveryResult = Brain.parseOutput('{"thought":"关闭弹窗","recoveryIntent":{"type":"close_popup","reason":"遮挡"},"action":{"tool":"action.tap","arguments":{"x":1,"y":2}}}')
assertTrue(recoveryResult.type === 'action', '带 recoveryIntent 和 action 时仍应可执行 action')
assertTrue(recoveryResult.recoveryIntent.type === 'close_popup', '应保留 recoveryIntent')

let invalidResult = Brain.parseOutput('{"thought":"缺少工具","action":{"arguments":{}}}')
assertTrue(invalidResult.type === 'invalid', '缺少 action.tool 应 invalid')
assertTrue(!!invalidResult.error, 'invalid 应包含错误')

let nonJsonResult = Brain.parseOutput('not json')
assertTrue(nonJsonResult.type === 'invalid', '非 JSON 应 invalid')
assertTrue(nonJsonResult.raw === 'not json', '应保留原始文本')

let frozenInput = Object.freeze({ action: Object.freeze({ tool: 'action.observe' }) })
let defaultArguments = Brain.parseOutput(frozenInput)
assertTrue(defaultArguments.type === 'action', '冻结 action 仍可解析')
assertTrue(defaultArguments.action !== frozenInput.action, '规范化必须返回 action 副本')
assertTrue(!Object.prototype.hasOwnProperty.call(frozenInput.action, 'arguments'), '不得向输入补写 arguments')
assertTrue(defaultArguments.raw === frozenInput && Object.keys(defaultArguments.action.arguments).length === 0, '保留原始输入与缺省参数语义')
let existingArguments = Object.freeze({ x: 0, y: 2 })
let completeInput = Object.freeze({ action: Object.freeze({ tool: 'action.tap', arguments: existingArguments }) })
assertTrue(Brain.parseOutput(completeInput).action.arguments === existingArguments, '已有参数不被重写')
assertTrue(Brain.parseOutput('```json\n{"finish":{"success":false}}\n```').finish.success === false, '代码围栏及 false 不丢失')
assertTrue(Brain.parseOutput(null).type === 'invalid', '空输入应受控失败')

console.log('HybridOutputParser 测试通过（包含冻结输入不变性）')
