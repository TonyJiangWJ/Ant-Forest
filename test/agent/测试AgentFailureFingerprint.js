let AgentFailureFingerprint = require('../../lib/agent/runtime/RuntimePolicy.js').fingerprint

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function createContext (overrides) {
  let base = {
    taskId: 'task',
    taskFamily: 'family',
    stageId: 'find_task',
    errorCode: 'EFFECT_NOT_OBSERVED',
    action: { tool: 'action.tap', arguments: { targetRole: 'task_entry', x: 123, y: 456 } },
    screen: { width: 1080, height: 2400 },
    perception: {
      pageType: 'task_list',
      packageName: 'alipay',
      visibleElements: [{ role: 'button', text: '任务 123', bounds: { left: 100, top: 400, right: 500, bottom: 600 } }]
    }
  }
  Object.keys(overrides || {}).forEach(function (key) { base[key] = overrides[key] })
  return base
}

let base = createContext()
let baseFingerprint = AgentFailureFingerprint.create(base)
let dynamic = createContext({
  screen: { width: 2160, height: 4800 },
  action: { tool: 'action.tap', arguments: { targetRole: 'task_entry', x: 999, y: 777 } },
  perception: {
    pageType: 'task_list',
    packageName: 'alipay',
    visibleElements: [{ role: 'button', text: '任务 999999', bounds: { left: 200, top: 800, right: 1000, bottom: 1200 } }]
  }
})
assertTrue(AgentFailureFingerprint.create(dynamic).id === baseFingerprint.id, '动态文本、精确坐标和等比例分辨率变化不应改变指纹')
assertTrue(JSON.stringify(baseFingerprint.fields).indexOf('任务 123') === -1 && JSON.stringify(baseFingerprint.fields).indexOf('123') === -1, '指纹字段不得保存原始文本或精确坐标')

let variants = [
  createContext({ perception: { pageType: 'content_page', packageName: 'alipay', visibleElements: base.perception.visibleElements } }),
  createContext({ action: { tool: 'action.swipe', arguments: { targetRole: 'task_entry' } } }),
  createContext({ errorCode: 'TOOL_FAILURE' }),
  createContext({ action: { tool: 'action.tap', arguments: { targetRole: 'reward' } } })
]
variants.forEach(function (variant, index) {
  assertTrue(AgentFailureFingerprint.create(variant).id !== baseFingerprint.id, '关键规范化字段变化应区分指纹，序号=' + index)
})

let familyScoped = AgentFailureFingerprint.normalize({ taskId: 'task_a', taskFamily: 'shared_family' })
assertTrue(familyScoped.taskScope === 'shared_family', '存在 taskFamily 时指纹应使用任务族 Scope')
let taskScoped = AgentFailureFingerprint.normalize({ taskId: 'task_a' })
assertTrue(taskScoped.taskScope === 'task_a', '缺少 taskFamily 时指纹应保守使用 taskId Scope')

console.log('AgentFailureFingerprint 测试通过')
