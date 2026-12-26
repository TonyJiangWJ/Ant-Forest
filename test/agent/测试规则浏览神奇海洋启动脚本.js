const fs = require('fs')
const path = require('path')

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

const root = path.resolve(__dirname, '..', '..')
const scriptPath = path.join(root, '独立工具', '自动执行神奇海洋任务.js')
assertTrue(fs.existsSync(scriptPath), '应创建神奇海洋规则浏览入口脚本')
const source = fs.readFileSync(scriptPath, 'utf8')

assertTrue(source.indexOf('magic_sea') >= 0, '入口脚本应默认使用 magic_sea')
assertTrue(source.indexOf('browse_task_list') < 0, '神奇海洋入口脚本不应硬编码 browse_task_list')
assertTrue(source.indexOf('自动执行神奇海洋任务') >= 0 || source.indexOf('神奇海洋') >= 0, '入口脚本文案应体现神奇海洋')
assertTrue(source.indexOf('function isValid') >= 0 || source.indexOf('/^[A-Za-z0-9_-]+$/') >= 0, '入口脚本应校验 taskId')
assertTrue(source.indexOf('/^[A-Za-z0-9_-]+$/') >= 0, 'taskId 只能允许字母数字下划线和中划线')
assertTrue(source.indexOf("RuleBrowseTaskRegistry.get('magic_sea')") < 0, '入口脚本不应在 Runner 启动时硬编码 get magic_sea，应使用解析后的 taskId')
assertTrue(source.indexOf('rule/BrowseTaskList.js') >= 0 && source.indexOf('new BrowseTaskList.Registry()') >= 0, '入口脚本应显式创建规则注册表')
assertTrue(source.indexOf('AgentTaskRegistry') < 0, '入口脚本不得加载 AgentTaskRegistry')
assertTrue(source.indexOf('new BrowseTaskList.Runner(') >= 0, '入口脚本应创建具名 Runner')
assertTrue(source.indexOf('new BrowseTaskListRuleRunner(') < 0, '入口脚本不得直接引用未定义的 BrowseTaskListRuleRunner')
assertTrue(source.indexOf('magicSeaMagicSea') < 0, '入口脚本不应出现重复 magicSea 前缀')
assertTrue(source.indexOf('神奇海洋神奇海洋') < 0, '入口脚本文案不应重复神奇海洋')
assertTrue(!/2026-06-23-magic-sea-rule-browse-task-spec/.test(source), '业务代码中不应写入 spec 文档引用')

console.log('规则浏览神奇海洋启动脚本测试通过')
