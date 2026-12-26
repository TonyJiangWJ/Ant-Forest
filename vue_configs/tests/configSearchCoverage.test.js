#!/usr/bin/env node
/* 配置搜索静态覆盖检查。失败后按 .trellis/spec/frontend/config-search.md 修复。 */
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const root = path.resolve(__dirname, '../..')
const indexFile = path.join(root, 'vue_configs/js/configSearchIndex.js')
const routerFile = path.join(root, 'vue_configs/js/routerIndex.js')
const source = fs.readFileSync(indexFile, 'utf8')
const sandbox = { module: { exports: {} }, exports: {} }
vm.runInNewContext(source, sandbox, { filename: indexFile })
const data = sandbox.module.exports
const failures = []
function fail (message) { failures.push(message) }
function duplicates (values) { return values.filter((value, index) => values.indexOf(value) !== index) }

const expectedRoutes = [
  '/config/ai-service',
  '/basic/rain', '/basic/magic_sea', '/basic/collect', '/basic/patrol/walker', '/advance/accounts', '/advance/agent',
  '/advance/agent/workflow', '/advance/region', '/advance/imageConfig', '/advance/region/ocr', '/advance/region/threadPool',
  '/advance/protect', '/advance/white', '/advance/water', '/basic/lock', '/basic/floaty', '/basic/log',
  '/advance/skipPackage', '/advance/videoPackage', '/advance/common', '/content_widget_config', '/about/develop'
]
const actualRoutes = data.CONFIG_SEARCH_PAGES.map(page => page.route)
expectedRoutes.forEach(route => { if (actualRoutes.indexOf(route) < 0) fail('受管路由缺失：' + route) })
actualRoutes.forEach(route => { if (expectedRoutes.indexOf(route) < 0) fail('登记了非 PRD 受管路由：' + route) })

const routerSource = fs.readFileSync(routerFile, 'utf8')
data.CONFIG_SEARCH_PAGES.forEach(page => {
  if (routerSource.indexOf("path: '" + page.route + "'") < 0) fail(page.file + ' [' + page.route + '] 路由无效')
  const file = path.join(root, page.file)
  if (!fs.existsSync(file)) fail(page.file + ' [' + page.route + '] 受管页面文件缺失')
  else if (!new RegExp('(?:const|let|var)\\s+' + page.component + '\\s*=').test(fs.readFileSync(file, 'utf8'))) fail(page.file + ' [' + page.route + '] 组件 ' + page.component + ' 不存在')
})

const components = {}
data.CONFIG_SEARCH_PAGES.forEach(page => {
  const sourceText = fs.readFileSync(path.join(root, page.file), 'utf8')
  const declarationMatch = new RegExp('(?:const|let|var)\\s+' + page.component + '\\s*=').exec(sourceText)
  const start = declarationMatch ? declarationMatch.index : -1
  const nextComponentMatch = sourceText.slice(start + 1).match(/\n(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*\{/)
  const end = nextComponentMatch ? start + 1 + nextComponentMatch.index : sourceText.length
  const componentSource = sourceText.slice(start, end < 0 ? sourceText.length : end)
  const templateMatch = componentSource.match(/template\s*:\s*`([\s\S]*?)`/)
  if (!templateMatch) {
    fail(page.file + ' [' + page.route + '] 无法提取 ' + page.component + ' 模板')
    components[page.component] = { template: '' }
  } else components[page.component] = { template: templateMatch[1] }
})

const ids = data.CONFIG_SEARCH_INDEX.map(item => item.id)
const anchors = data.CONFIG_SEARCH_INDEX.map(item => item.anchor)
duplicates(ids).forEach(id => fail('索引 ID 重复：' + id))
duplicates(anchors).forEach(anchor => fail('anchor 重复：' + anchor))

data.CONFIG_SEARCH_INDEX.forEach(item => {
  ;['id', 'kind', 'label', 'pageId', 'pageTitle', 'route', 'anchor'].forEach(field => {
    if (!item[field]) fail('索引缺少必填字段 ' + field + '：' + JSON.stringify(item))
  })
  if (item.kind === 'config' && !item.key) fail('config 条目缺少 key：' + item.id)
  const page = data.CONFIG_SEARCH_PAGES.find(candidate => candidate.id === item.pageId)
  if (!page || page.route !== item.route) fail('索引页面/路由不一致：' + item.id)
  if (!page) return
  const count = (components[page.component].template.match(new RegExp('data-config-anchor="' + item.anchor + '"', 'g')) || []).length
  if (count !== 1) fail(page.file + ' [' + page.route + '] 孤立索引 ' + item.id + '，anchor 出现 ' + count + ' 次；请添加唯一 marker')
})

const discoveredCandidates = {}
const anchoredCandidates = {}
data.CONFIG_SEARCH_PAGES.forEach(page => {
  const template = components[page.component].template
  discoveredCandidates[page.route] = new Set()
  anchoredCandidates[page.route] = new Set()
  const markerRe = /data-config-anchor="([^"]+)"/g
  let marker
  while ((marker = markerRe.exec(template))) {
    if (anchors.indexOf(marker[1]) < 0) fail(page.file + ' [' + page.route + '] 孤立 anchor：' + marker[1] + '；请添加索引或删除 marker')
  }
  const repeatedBlocks = []
  const repeatedBlockRe = /<([\w-]+)\b[^>]*\bv-for="[^"]+"[^>]*>[\s\S]*?<\/\1>/g
  let repeatedBlock
  while ((repeatedBlock = repeatedBlockRe.exec(template))) repeatedBlocks.push(repeatedBlock[0])
  repeatedBlocks.forEach(block => {
    const repeatedMarkerRe = /data-config-anchor="([^"]+)"/g
    let repeatedMarker
    while ((repeatedMarker = repeatedMarkerRe.exec(block))) fail(page.file + ' [' + page.route + '] 动态集合中存在重复 anchor：' + repeatedMarker[1] + '；请只索引静态管理入口')
  })
  const candidateRe = /<(switch-cell|van-field|number-field|region-input-field|color-input-field|swipe-color-input-field|base64-image-viewer|van-cell|van-button)\b(?=[^>]*(?:v-model|:value|@click(?:\.stop)?)="((?:configs|profileDraft)\.[^"]+|[a-zA-Z_$][\w$]*\s*(?:\([^"<]*\))?)")[^>]*>/g
  let candidate
  while ((candidate = candidateRe.exec(template))) {
    if (/\bv-for=/.test(candidate[0])) continue
    discoveredCandidates[page.route].add(candidate[2])
    const covered = /data-config-anchor=/.test(candidate[0])
    if (covered) anchoredCandidates[page.route].add(candidate[2])
    const excluded = data.CONFIG_SEARCH_EXCLUSIONS.some(exclusion => exclusion.route === page.route && exclusion.candidate === candidate[2])
    if (!covered && !excluded) fail(page.file + ' [' + page.route + '] 未索引候选：' + candidate[2] + '；请添加索引和 marker，或添加带原因排除')
  }
})

data.CONFIG_SEARCH_EXCLUSIONS.forEach(exclusion => {
  if (!exclusion.file || !exclusion.route || !exclusion.candidate || !String(exclusion.reason || '').trim()) fail('排除项字段不完整：' + JSON.stringify(exclusion))
  else if (!discoveredCandidates[exclusion.route] || !discoveredCandidates[exclusion.route].has(exclusion.candidate)) fail(exclusion.file + ' [' + exclusion.route + '] 无效/过期排除：' + exclusion.candidate + '；请删除排除或恢复真实候选')
  else if (anchoredCandidates[exclusion.route].has(exclusion.candidate)) fail(exclusion.file + ' [' + exclusion.route + '] 排除项重复掩盖已索引候选：' + exclusion.candidate)
})

if (failures.length) {
  console.error('配置搜索覆盖检查失败：\n- ' + failures.join('\n- '))
  console.error('\n修复：为候选添加 CONFIG_SEARCH_INDEX 条目和唯一 data-config-anchor，或登记带具体原因的 CONFIG_SEARCH_EXCLUSIONS。')
  process.exit(1)
}
console.log('配置搜索覆盖检查通过：' + actualRoutes.length + ' 个页面，' + data.CONFIG_SEARCH_INDEX.length + ' 个静态候选。')
