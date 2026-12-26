let Brain = require('../../lib/agent/model/BrainClient.js')
let HybridRecoveryPolicy = require('../../lib/agent/runtime/RuntimePolicy.js').RecoveryPolicy

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let profile = {
  taskId: 'profile_consumption',
  name: 'Profile 消费测试',
  tools: ['state.observe'],
  guardrails: { maxRecoveryAttempts: 8 },
  recovery: { parseError: { maxAttempts: 1 } },
  runtimeHints: { defaultStayMilliseconds: 15000, listReloadWaitSeconds: 2 },
  prompts: { system: '系统提示', workflow: ['规则'] },
  stages: [{ id: 'find_task', name: '寻找任务', allowedTools: ['state.observe'], expectedPageTypes: ['task_list'] }]
}

let policy = HybridRecoveryPolicy.fromProfile ? HybridRecoveryPolicy.fromProfile(profile) : new HybridRecoveryPolicy({ profile: profile })
assertTrue(policy.maxRecoveryAttempts === 8, 'RecoveryPolicy 应消费 profile.guardrails.maxRecoveryAttempts')

let messages = Brain.buildPrompt({
  goal: '测试',
  profile: profile,
  stage: profile.stages[0],
  tools: [],
  observation: {},
  memorySummary: {}
})
assertTrue(messages[1].content.indexOf('runtimeHints') >= 0 || messages[1].content.indexOf('defaultStayMilliseconds') >= 0, 'Hybrid Prompt 应注入 runtimeHints')
assertTrue(messages[1].content.indexOf('expectedPageTypes') >= 0, 'Hybrid Prompt 应包含阶段 expectedPageTypes')

let Profiles = require('../../lib/agent/profiles/AgentProfiles.js')
let profileDocuments = {}
let defaultProfile = {
  "taskId": "default",
  "name": "默认 Agent 任务",
  "enabled": true,
  "experience": {
    "enabled": false,
    "maxResults": 3,
    "minScore": 60
  },
  "runtime": {
    "mode": "hybrid",
    "maxRounds": 10,
    "maxNoProgressRounds": 5
  },
  "goal": "根据用户输入完成移动端自动化任务",
  "maxRounds": 10,
  "tools": [
    "state.observe",
    "accessibility.find",
    "ocr.recognize",
    "vision.recognize",
    "action.tap",
    "action.swipe",
    "action.back",
    "action.home"
  ],
  "observe": {
    "includeOcr": true,
    "includeAccessibility": true,
    "includeVision": false
  },
  "perception": {
    "mode": "local_first",
    "primary": "local",
    "fallback": "vlm",
    "minConfidence": 0.55,
    "vlmFallbackMinConfidence": 0.55,
    "timeout": 45000,
    "fallbackWhen": [
      "local_unknown",
      "local_no_actionable_target",
      "local_conflict"
    ]
  },
  "stages": [
    {
      "id": "default",
      "name": "默认阶段",
      "allowedTools": [
        "state.observe",
        "accessibility.find",
        "ocr.recognize",
        "vision.recognize",
        "action.tap",
        "action.swipe",
        "action.back",
        "action.home"
      ],
      "expectedPageTypes": [
        "unknown"
      ],
      "expectedEffects": {
        "anyOf": [
          {
            "type": "pageTypeChanged"
          }
        ]
      }
    }
  ],
  "guardrails": {
    "maxRounds": 10,
    "maxRecoveryAttempts": 3,
    "maxSameActionRepeats": 2,
    "maxSameCoordinateRepeats": 2,
    "maxConsecutiveNoTask": 3,
    "forbidden": []
  },
  "recovery": {},
  "completion": {
    "successWhen": [
      "pageType == all_done"
    ],
    "failWhen": [
      "round >= maxRounds"
    ]
  },
  "prompts": {
    "system": "你是移动端自动化任务规划大脑。你不能直接操作屏幕，必须通过工具调用完成任务。输出必须是可解析 JSON。",
    "workflow": [],
    "success": "如果页面状态表明用户目标已完成，则输出 finish.success=true。",
    "retry": "如果动作后页面无变化，先重新观察，再更换查找方式或调整参数。"
  }
}
;['/profiles-a', '/profiles-b'].forEach(function (baseDir, index) {
  let defaults = JSON.parse(JSON.stringify(defaultProfile))
  defaults.name = index === 0 ? '目录A默认' : '目录B默认'
  profileDocuments[baseDir + '/default.json'] = JSON.stringify(defaults)
  profileDocuments[baseDir + '/isolated.json'] = JSON.stringify({ taskId: 'isolated' })
})
let profileIo = {
  exists: function (path) { return Object.prototype.hasOwnProperty.call(profileDocuments, path) },
  read: function (path) { return profileDocuments[path] },
  list: function () { return ['default.json', 'isolated.json'] }
}
let registryA = new Profiles.TaskRegistry({ baseDir: '/profiles-a', fileAccess: profileIo })
let registryB = new Profiles.TaskRegistry({ baseDir: '/profiles-b', fileAccess: profileIo })
let profileA = registryA.get('isolated')
let profileB = registryB.get('isolated')
assertTrue(profileA && profileA.name === '目录A默认', '任务必须只继承当前 baseDir 的默认 Profile')
assertTrue(profileB && profileB.name === '目录B默认', '不同 baseDir 不得复用另一目录默认 Profile')
profileA.name = '仅修改副本'
assertTrue(registryA.get('isolated').name === '目录A默认', 'Profile 查询应返回独立文档副本')
delete profileDocuments['/profiles-b/default.json']
assertTrue(registryB.get('isolated') === null, '当前目录默认 Profile 缺失必须 fail-closed，不能跨目录兜底')
assertTrue(registryA.get('isolated').name === '目录A默认', '另一目录失效不得影响当前目录解析')

console.log('HybridProfileConsumption 测试通过')
