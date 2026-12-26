#!/usr/bin/env node
const assert = require('assert')
const search = require('../js/configSearchIndex.js')

const fullIndex = search.CONFIG_SEARCH_INDEX
function byId (id) {
  return fullIndex.find(item => item.id === id)
}
assert.strictEqual(byId('agent.agent_settings.enabled').label, '启用Agent自动化', '动态标签表达式应解析为 CONFIG_LABELS 中的实际配置项名称')
assert.strictEqual(byId('water.wateringthreshold').label, '浇水阈值', 'getLabelByConfigKey 标签应使用 CONFIG_LABELS 的实际值')
assert.strictEqual(fullIndex.some(item => /^getLabelByConfigKey\(/.test(item.label)), false, '索引中不应残留标签函数表达式')

const index = [
  { id: 'a', label: '快速收集模式', key: 'fast_collect_mode', path: 'configs.fast_collect_mode', pageTitle: '收集设置', aliases: ['极速收取'], keywords: ['能量球'], rank: 0 },
  { id: 'b', label: 'API Key', key: 'api_key', path: 'configs.api_key', pageTitle: 'Agent配置', aliases: [], keywords: ['密钥'], rank: 0 },
  { id: 'c', label: '快速收集模式扩展', key: 'other', path: 'configs.other', pageTitle: '高级设置', aliases: [], keywords: [], rank: 0 }
]

assert.deepStrictEqual(Array.from(search.searchConfigIndex('   ', index)), [])
assert.strictEqual(search.searchConfigIndex('FAST_COLLECT_MODE', index)[0].id, 'a')
assert.strictEqual(search.searchConfigIndex('快速收集模式', index)[0].id, 'a')
assert.strictEqual(search.searchConfigIndex('极速', index)[0].id, 'a')
assert.strictEqual(search.searchConfigIndex('能量球', index)[0].id, 'a')
assert.strictEqual(search.searchConfigIndex('收集设置', index)[0].id, 'a')
assert.deepStrictEqual(Array.from(search.searchConfigIndex('不存在', index)), [])
assert.deepStrictEqual(Array.from(search.searchConfigIndex('快速', index)).map(item => item.id), ['a', 'c'])
const rankedIndex = [
  { id: 'contains', label: '普通快速项', key: 'ordinary', path: 'configs.ordinary', pageTitle: '普通页', aliases: [], keywords: [], rank: 0 },
  { id: 'page', label: '其他项', key: 'other', path: 'configs.other', pageTitle: '快速设置', aliases: [], keywords: [], rank: 0 },
  { id: 'alias', label: '其他项', key: 'alias', path: 'configs.alias', pageTitle: '普通页', aliases: ['快速'], keywords: [], rank: 0 },
  { id: 'prefix', label: '快速模式', key: 'prefix', path: 'configs.prefix', pageTitle: '普通页', aliases: [], keywords: [], rank: 0 },
  { id: 'exact', label: '快速', key: 'exact', path: 'configs.exact', pageTitle: '普通页', aliases: [], keywords: [], rank: 0 }
]
assert.deepStrictEqual(Array.from(search.searchConfigIndex('快速', rankedIndex)).map(item => item.id), ['exact', 'prefix', 'alias', 'page', 'contains'])
assert.strictEqual(search.searchConfigIndex('api KEY', index)[0].id, 'b')
assert.strictEqual(JSON.stringify(search.searchConfigIndex('api', index)).indexOf('real-secret-value'), -1)
console.log('配置搜索逻辑测试通过。')
