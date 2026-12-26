let Brain = require('../../lib/agent/model/BrainClient.js')
let parser = { parse: Brain.parseOutput }

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let action = parser.parse('{"thought":"点击按钮","action":{"tool":"action.tap","arguments":{"x":1,"y":2}},"expectation":"进入下一页"}')
console.log('action parse: ' + JSON.stringify(action))
assertTrue(action.type === 'action', '应解析 action')
assertTrue(action.action.tool === 'action.tap', '应解析工具名')

let fenced = parser.parse('```json\n{"thought":"完成","finish":{"success":true,"message":"done"}}\n```')
console.log('fenced finish parse: ' + JSON.stringify(fenced))
assertTrue(fenced.type === 'finish', '应解析 fenced finish')
assertTrue(fenced.finish.success === true, 'finish.success 应为 true')

let invalid = parser.parse('not json')
console.log('invalid parse: ' + JSON.stringify(invalid))
assertTrue(invalid.type === 'invalid', '非法输出应返回 invalid')

let badAction = parser.parse('{"action":{"tool":"action.tap","arguments":[]}}')
console.log('bad action parse: ' + JSON.stringify(badAction))
assertTrue(badAction.type === 'invalid', '畸形 action.arguments 应返回 invalid')

let stageOnly = parser.parse('{"stageUpdate":{"nextStage":"done","reason":"synthetic"}}')
assertTrue(stageOnly.type === 'invalid', '独立阶段更新不能代替可执行action或finish')
let recoveryOnly = parser.parse('{"recoveryIntent":{"type":"retry"}}')
assertTrue(recoveryOnly.type === 'invalid', '恢复意图不能独立授权执行')
let invalidFinish = parser.parse('{"finish":{"success":"true"}}')
assertTrue(invalidFinish.type === 'invalid', '完成状态必须为布尔值')
console.log('Brain 输出解析测试通过')
