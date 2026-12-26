// 只读取模块源码；所有 Profile、缓存和文件操作均在合成内存中。
let assert = require('assert')
let fs = require('fs')
let path = require('path')
let vm = require('vm')
let agentDir = path.resolve(__dirname, '../../lib/agent')
let documents = Object.create(null)
let reads = []
let writes = []

function fixture (taskId, label) {
  return {
    taskId: taskId,
    name: label,
    enabled: true,
    runtime: { mode: 'hybrid', maxRounds: 10 },
    tools: ['state.observe'],
    perception: {},
    stages: [{ id: 'observe', allowedTools: ['state.observe'], expectedPageTypes: ['unknown'] }],
    guardrails: { maxRecoveryAttempts: 3 },
    completion: { successWhen: ['done'], failWhen: ['limit'] },
    prompts: { system: label },
    extension: { nested: [{ value: label }] }
  }
}

function put (root, taskId, profile) {
  documents[root + '/' + taskId + '.json'] = JSON.stringify(profile)
}

let rootA = '/synthetic/profiles-a'
let rootB = '/synthetic/profiles-b'
put(rootA, 'default', fixture('default', 'root-a'))
put(rootB, 'default', fixture('default', 'root-b'))
put(rootA, 'child', { taskId: 'child', name: 'child-before', prompts: { role: 'child-role' } })
put(rootB, 'child', { taskId: 'child', name: 'child-b' })
let io = {
  exists: function (file) { reads.push(file); return Object.prototype.hasOwnProperty.call(documents, file) },
  read: function (file) {
    reads.push(file)
    assert.ok(Object.prototype.hasOwnProperty.call(documents, file), '只能读取合成 Profile：' + file)
    return documents[file]
  },
  list: function (root) {
    reads.push(root)
    return Object.keys(documents).filter(function (file) { return path.dirname(file) === root }).map(function (file) { return path.basename(file) })
  },
  write: function (file, content) { writes.push(file); documents[file] = content },
  copy: function (from, to) { writes.push(to); documents[to] = io.read(from) }
}

function loadSource (name, dependencies, globals) {
  let module = { exports: {} }
  vm.runInNewContext(fs.readFileSync(path.join(agentDir, name), 'utf8'), Object.assign({
    module: module,
    exports: module.exports,
    __dirname: path.dirname(path.join(agentDir, name)),
    require: dependencies
  }, globals || {}), { filename: name })
  return module.exports
}

{
  let externalCalls = 0
  function forbidden () { externalCalls++; throw new Error('构造/纯校验不得访问外部资源') }
  let globals = { files: new Proxy({}, { get: forbidden }) }
  // 允许纯存储模块接线；默认路径服务和其他外部依赖仍一律拒绝。
  let storage = loadSource('storage/FileStore.js', function () {
    return forbidden()
  }, globals)
  let profiles = loadSource('profiles/AgentProfiles.js', function (id) {
    if (id === '../storage/FileStore.js') return storage
    return forbidden()
  }, globals)
  let inertStore = new profiles.ProfileStore()
  new profiles.TaskRegistry()
  new profiles.TaskRegistry({ store: inertStore })
  let input = fixture('child', 'validation')
  assert.strictEqual(profiles.validate(input, 'child').success, true)
  assert.strictEqual(externalCalls, 0)
  assert.strictEqual(typeof profiles.get, 'undefined', '不导出默认 Registry 单例')
  let storeA = new profiles.ProfileStore({ baseDir: rootA, fileAccess: io })
  let storeB = new profiles.ProfileStore({ baseDir: rootB, fileAccess: io })
  let a = new profiles.TaskRegistry({ store: storeA })
  let b = new profiles.TaskRegistry({ store: storeB })
  assert.strictEqual(a.get('child').prompts.system, 'root-a')
  assert.strictEqual(b.get('child').prompts.system, 'root-b')
  assert.strictEqual(a.get('child').prompts.role, 'child-role')
  let detached = a.get('child')
  detached.extension.nested[0].value = 'changed'
  assert.strictEqual(a.get('child').extension.nested[0].value, 'root-a')
  let saved = fixture('child', 'child-after')
  assert.strictEqual(storeA.save('child', saved).success, true)
  assert.strictEqual(a.get('child').name, 'child-after')
  assert.strictEqual(new profiles.TaskRegistry({ baseDir: rootA, fileAccess: io }).get('child').name, 'child-after')
  assert.strictEqual(b.get('child').name, 'child-b')
  assert.strictEqual(JSON.parse(documents[rootA + '/child.json.bak']).name, 'child-before')
  assert.strictEqual(storeA.read('child').extension.nested[0].value, 'child-after')
  storeA.save('default', fixture('default', 'default-after'))
  put(rootA, 'inherits', { taskId: 'inherits' })
  assert.strictEqual(a.get('inherits').prompts.system, 'default-after')
  assert.strictEqual(b.get('default').prompts.system, 'root-b')
  put(rootA, 'disabled', { taskId: 'disabled', enabled: false })
  put(rootA, 'mismatch', { taskId: 'another' })
  documents[rootA + '/broken.json'] = '{invalid'
  documents[rootA + '/bad.name.json'] = '{}'
  documents[rootA + '/backup.json.bak'] = '{}'
  assert.strictEqual(a.get('missing'), null)
  assert.strictEqual(a.get('disabled'), null)
  assert.strictEqual(a.get('mismatch'), null)
  assert.strictEqual(a.get('broken'), null)
  let beforeInvalidReads = reads.length
  ;['../escape', 'bad/name', 'bad.name'].forEach(function (id) {
    assert.strictEqual(a.get(id), null)
    assert.throws(function () { storeA.read(id) }, /非法 taskId/)
    assert.throws(function () { storeA.save(id, saved) }, /非法 taskId/)
  })
  assert.strictEqual(reads.length, beforeInvalidReads)
  let candidates = a.listCandidates()
  assert.strictEqual(candidates.length, 3)
  assert.strictEqual(storeA.list().length, 3)
  assert.strictEqual(new Set(candidates.map(function (item) { return item.taskId })).size, 3)
  let legacy = fixture('child', 'legacy')
  legacy.workflowV2 = { nodes: [] }
  let beforeRejectedWrites = writes.length
  assert.throws(function () { storeA.save('child', legacy) }, /workflowV2/)
  assert.strictEqual(writes.length, beforeRejectedWrites)
  put(rootA, 'legacy', Object.assign(legacy, { taskId: 'legacy' }))
  assert.strictEqual(a.get('legacy'), null)
  let merged = profiles.mergeProfile({ tools: ['a'], nested: { left: 1 } }, { tools: ['b'], nested: { right: 2 } })
  assert.strictEqual(JSON.stringify(merged), JSON.stringify({ tools: ['b'], nested: { left: 1, right: 2 } }))
  assert.ok(reads.every(function (file) { return file.indexOf('/synthetic/') === 0 }))
  assert.strictEqual(externalCalls, 0, '显式 Profile 路径操作不得解析默认路径或访问外部资源')
  console.log('AgentProfiles：跨根目录、保存再读、纯加载/构造、授权校验与合成枚举测试通过')
}
