let fs = require('fs')
let path = require('path')
let vm = require('vm')
let AgentProfiles = require('../../lib/agent/profiles/AgentProfiles.js')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function resetDir (dirPath) {
  if (fs.existsSync(dirPath)) fs.rmSync(dirPath, { recursive: true, force: true })
  fs.mkdirSync(dirPath, { recursive: true })
}

function createValidProfile () {
  return {
    taskId: 'browse_task_list',
    name: '看一看任务列表',
    enabled: true,
    runtime: { mode: 'hybrid', maxRounds: 80, maxNoProgressRounds: 5 },
    goal: '完成任务列表',
    maxRounds: 80,
    tools: ['state.observe', 'vision.recognize', 'action.tap'],
    observe: { includeOcr: true, includeAccessibility: true, includeVision: true },
    perception: { provider: 'bigmodel', promptCode: 'browse_task_page_perception', minConfidence: 0.55, timeout: 45000 },
    stages: [{ id: 'find_task', name: '寻找任务', allowedTools: ['state.observe', 'vision.recognize', 'action.tap'], expectedPageTypes: ['task_list'] }],
    guardrails: { maxRounds: 80, maxRecoveryAttempts: 8, maxSameActionRepeats: 2, maxSameCoordinateRepeats: 2, maxConsecutiveNoTask: 3, tapBounds: { minX: 0, minY: 0, maxXFromScreen: true, maxYFromScreen: true }, forbidden: ['不要点击支付'] },
    recovery: { popup: { strategy: 'close_or_back_then_observe', maxAttempts: 3 } },
    completion: { successWhen: ['pageType == all_done'], failWhen: ['round >= maxRounds'] },
    prompts: { system: '系统提示', role: '角色提示', workflow: ['按阶段执行'] },
    runtimeHints: { defaultStayMilliseconds: 15000 }
  }
}

// Profile 读写只落内存，禁止接触真实配置或依赖 JSON require 缓存。
let testProfileDir = '/synthetic/bridge-profiles'
let documents = Object.create(null)
let profileIo = {
  exists: function (file) { return Object.prototype.hasOwnProperty.call(documents, file) },
  read: function (file) {
    assertTrue(this.exists(file), '只能读取合成 Profile：' + file)
    return documents[file]
  },
  list: function (dir) {
    return Object.keys(documents).filter(function (file) { return path.dirname(file) === dir })
      .map(function (file) { return path.basename(file) })
  },
  write: function (file, text) { documents[file] = text },
  copy: function (from, to) { documents[to] = this.read(from) }
}

profileIo.write(path.join(testProfileDir, 'default.json'), JSON.stringify({
  taskId: 'default',
  name: '默认任务',
  enabled: true,
  runtime: { mode: 'hybrid' },
  tools: ['state.observe'],
  stages: [{ id: 'default', allowedTools: ['state.observe'], expectedPageTypes: ['unknown'] }],
  completion: { successWhen: [], failWhen: [] }
}, null, 2))
profileIo.write(path.join(testProfileDir, 'browse_task_list.json'), JSON.stringify(createValidProfile(), null, 2))
profileIo.write(path.join(testProfileDir, 'unregistered.json'), JSON.stringify({
  taskId: 'unregistered',
  name: '未注册任务',
  enabled: true
}, null, 2))
profileIo.write(path.join(testProfileDir, 'disabled_custom.json'), JSON.stringify({
  taskId: 'disabled_custom',
  name: '禁用自定义任务',
  enabled: false
}, null, 2))
profileIo.write(path.join(testProfileDir, 'backup_custom.json.bak'), JSON.stringify({
  taskId: 'backup_custom',
  name: '备份任务',
  enabled: true
}, null, 2))

let profileStore = new AgentProfiles.ProfileStore({ baseDir: testProfileDir, fileAccess: profileIo })

assertTrue(AgentProfiles.isValidTaskId('browse_task_list'), '合法 taskId 应通过')
assertTrue(!AgentProfiles.isValidTaskId('../config'), '路径穿越 taskId 应拒绝')
assertTrue(!AgentProfiles.isValidTaskId('bad/name'), '包含路径分隔符的 taskId 应拒绝')

let profiles = profileStore.list()
assertTrue(profiles.every(function (profile) {
  return profile.path === testProfileDir + '/' + profile.taskId + '.json'
}), '列表必须返回 ProfileStore 的 path 字段')
assertTrue(profiles.length === 3, '应列出已注册 Profile 和发现的合法自定义 Profile')
assertTrue(profiles.some(function (profile) { return profile.taskId === 'default' }), '应列出 default')
assertTrue(profiles.some(function (profile) { return profile.taskId === 'browse_task_list' }), '应列出 browse_task_list')
assertTrue(profiles.some(function (profile) { return profile.taskId === 'unregistered' && profile.name === '未注册任务' }), '应列出发现的未注册合法 Profile')
assertTrue(!profiles.some(function (profile) { return profile.taskId === 'disabled_custom' }), '不应列出禁用自定义 Profile')
assertTrue(!profiles.some(function (profile) { return profile.taskId === 'backup_custom' }), '不应列出备份 Profile 文件')

let readProfile = profileStore.read('browse_task_list')
assertTrue(readProfile.taskId === 'browse_task_list', '应读取指定 profile')

let profileValidation = AgentProfiles.validate(readProfile, 'browse_task_list')
assertTrue(profileValidation.success === true, 'validateAgentProfile 应可委托 AgentProfiles 校验')

let readRejected = false
try {
  profileStore.read('../config')
} catch (e) {
  readRejected = e.message.indexOf('非法 taskId') > -1
}
assertTrue(readRejected, 'readAgentProfile 应拒绝非法 taskId')

let saveRejected = false
try {
  profileStore.save('../config', { taskId: '../config' })
} catch (e) {
  saveRejected = e.message.indexOf('非法 taskId') > -1
}
assertTrue(saveRejected, 'saveAgentProfile 应拒绝非法 taskId')

let workflowRejected = false
let workflowProfile = createValidProfile()
workflowProfile.workflowV2 = { version: 2, nodes: [] }
try {
  profileStore.save('browse_task_list', workflowProfile)
} catch (e) {
  workflowRejected = e.message.indexOf('workflowV2') > -1
}
assertTrue(workflowRejected, 'saveAgentProfile 应拒绝含 workflowV2 的 Profile')

let mismatchRejected = false
try {
  profileStore.save('browse_task_list', Object.assign(createValidProfile(), { taskId: 'other_task' }))
} catch (e) {
  mismatchRejected = e.message.indexOf('taskId') > -1
}
assertTrue(mismatchRejected, 'saveAgentProfile 不应改变 taskId 安全约束')

let savedProfile = createValidProfile()
savedProfile.name = '看一看任务列表新版'
let savedResult = profileStore.save('browse_task_list', savedProfile)
assertTrue(savedResult.success === true, '合法 Hybrid Profile 保存应成功')
assertTrue(profileIo.exists(path.join(testProfileDir, 'browse_task_list.json.bak')), '覆盖保存前应创建 .bak')
let savedContent = profileIo.read(path.join(testProfileDir, 'browse_task_list.json'))
assertTrue(savedContent.indexOf('\n  "name": "看一看任务列表新版"') > -1, '保存内容应格式化')
assertTrue(savedContent.indexOf('workflowV2') === -1, '保存内容不得包含 workflowV2')

let normalizedProfile = createValidProfile()
normalizedProfile.extension = { nested: { value: '保留未知字段' } }
let expectedNormalized = AgentProfiles.validate(normalizedProfile, 'browse_task_list').normalized
let normalizedResult = profileStore.save('browse_task_list', normalizedProfile)
assertTrue(normalizedResult.success === true, '保存应使用内置 Hybrid 校验')
assertTrue(JSON.stringify(profileStore.read('browse_task_list')) === JSON.stringify(expectedNormalized), '保存内容应等于统一 normalized 结果并保留未知字段')
expectedNormalized.extension.nested.value = '修改校验副本'
assertTrue(normalizedProfile.extension.nested.value === '保留未知字段', '校验不得修改编辑草稿')

// 外部 validator 不能绕过同一入口的授权检查，也不能触发备份或写入。
let bypassStore = new AgentProfiles.ProfileStore({
  baseDir: testProfileDir,
  fileAccess: profileIo,
  validator: { validate: function () { throw new Error('不得调用替代 validator') } }
})
let beforeRejectedSave = JSON.stringify(documents)
let unauthorizedProfile = createValidProfile()
unauthorizedProfile.stages[0].allowedTools.push('action.unauthorized')
let unauthorizedRejected = false
try {
  bypassStore.save('browse_task_list', unauthorizedProfile)
} catch (error) {
  unauthorizedRejected = error.message.indexOf('未授权工具') >= 0
}
assertTrue(unauthorizedRejected, '保存不能通过注入 validator 绕过阶段工具授权')
assertTrue(JSON.stringify(documents) === beforeRejectedSave, '校验失败不得改写 Profile 或备份')

let bridgeSource = fs.readFileSync(path.join(__dirname, '../../lib/BridgeHandler.js'), 'utf8')
;['listAgentProfiles', 'readAgentProfile', 'saveAgentProfile', 'validateAgentProfile'].forEach(function (name) {
  assertTrue(bridgeSource.indexOf(name) > -1, 'Bridge 应暴露 ' + name)
})

console.log('AgentWorkflowBridge Hybrid Profile 测试通过')
