// Audited offline entry: source-only VM loader, synthetic FileUtils and memory I/O.
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const root = path.resolve(__dirname, '../..')
let passed = 0
function test (name, action) {
  action()
  passed++
  console.log('PASS ' + name)
}
function environment () {
  const counts = { load: 0, resolve: 0, io: 0, cwd: 0, java: 0, exit: 0 }
  const state = { root: '/synthetic/project', failure: null }
  const cache = Object.create(null)
  function forbidden () { counts.io++; throw Error('unexpected I/O') }
  const context = vm.createContext({
    console,
    files: { cwd: function () { counts.cwd++; throw Error('Agent cwd forbidden') }, exists: forbidden, read: forbidden, write: forbidden, listDir: forbidden },
    events: { on: function () { counts.exit++ } },
    importClass: function () { counts.java++; throw Error('unexpected Java import') }
  })
  function load (relative) {
    const absolute = path.resolve(root, relative)
    assert(absolute.startsWith(root + '/lib/agent/') || ['lib/Base64.js', 'lib/AIRequestConfig.js'].some(name => absolute === root + '/' + name))
    if (cache[absolute]) return cache[absolute].exports
    const module = { exports: {} }
    cache[absolute] = module
    function localRequire (id) {
      if (id === '../../prototype/FileUtils.js') {
        counts.load++
        if (state.failure === 'load') throw Error('synthetic unavailable')
        if (state.failure === 'missing') return {}
        return { getCurrentWorkPath: function () {
          counts.resolve++
          if (state.failure === 'call') throw Error('synthetic unavailable')
          return state.root
        } }
      }
      assert(id.startsWith('.'), 'VM denies native module: ' + id)
      return load(path.relative(root, path.resolve(path.dirname(absolute), id)))
    }
    try {
      const wrapper = vm.runInContext('(function(require,module,exports){\n' + fs.readFileSync(absolute, 'utf8') + '\n})', context, { filename: relative })
      wrapper(localRequire, module, module.exports)
    } catch (error) {
      delete cache[absolute]
      throw error
    }
    return module.exports
  }
  return { counts, state, load: name => load('lib/agent/' + name), context }
}
function constructors (env) {
  const load = env.load
  const storage = load('storage/FileStore.js')
  return {
    profile: new (load('profiles/AgentProfiles.js').ProfileStore)(),
    rule: new (load('rule/BrowseTaskList.js').Registry)(),
    runtime: load('RuntimeFactory.js').createRuntime({ dependencies: { actionGuard: {} } }),
    storage
  }
}
const defaults = {
  profile: ['baseDir', 'config_data/agent_profiles']
}
test('all module/default/composite constructors have zero path/IO/Java/listener calls', function () {
  const env = environment()
  constructors(env)
  assert.deepStrictEqual(env.counts, { load: 0, resolve: 0, io: 0, cwd: 0, java: 0, exit: 0 })
  assert.strictEqual(vm.runInContext('typeof __dirname + ":" + typeof process', env.context), 'undefined:undefined')
})
for (const startup of ['/synthetic/project', '/synthetic/project/独立工具']) {
  test('all defaults and derived paths: ' + startup, function () {
    const env = environment()
    env.context.files.cwd = function () { env.counts.cwd++; throw Error('Agent must not inspect startup: ' + startup) }
    const stores = constructors(env)
    for (const key of Object.keys(defaults)) {
      const [field, suffix] = defaults[key]
      assert.strictEqual(stores[key][field], env.state.root + '/' + suffix, key)
    }
    assert.strictEqual(stores.rule.store.baseDir, env.state.root + '/config_data/rule_profiles')
    assert.strictEqual(env.counts.cwd + env.counts.io + env.counts.java + env.counts.exit, 0)
  })
}
test('real FileUtils upward search in VM for both startup directories', function () {
  const source = fs.readFileSync(path.join(root, 'lib/prototype/FileUtils.js'), 'utf8')
  for (const cwd of ['/synthetic/project', '/synthetic/project/独立工具']) {
    const probes = []
    const module = { exports: {} }
    vm.runInNewContext(source, {
      module, exports: module.exports,
      require: id => { assert(['../PrintExceptionStack.js', '../AutoJSRemoveDexResolver.js', '../DateUtil.js'].includes(id)); return function () {} },
      java: { io: { File: {}, RandomAccessFile: {} }, util: { ArrayList: {} } },
      importClass: function () {},
      files: { cwd: () => cwd, exists: file => { probes.push(file); return file === '/synthetic/project/main.js' } }
    })
    assert.strictEqual(module.exports.getCurrentWorkPath(), '/synthetic/project')
    assert(probes.every(file => file.endsWith('/main.js')))
  }
})
test('explicit paths, per-field overrides and complete stores bypass FileUtils', function () {
  const env = environment()
  env.state.failure = 'load'
  const stores = constructors(env)
  for (const key of Object.keys(defaults)) {
    const field = defaults[key][0]
    stores[key][field] = 'relative/injected/' + key
    assert.strictEqual(stores[key][field], 'relative/injected/' + key)
  }
  const load = env.load
  let reads = 0
  const store = new (load('profiles/AgentProfiles.js').ProfileStore)({ get baseDir () { reads++; return 'relative/fixture' } })
  assert.strictEqual(reads, 0)
  assert.strictEqual(store.baseDir, 'relative/fixture')
  assert.strictEqual(reads, 1)
  for (const Registry of [load('profiles/AgentProfiles.js').TaskRegistry, load('rule/BrowseTaskList.js').Registry]) {
    const injectedStore = {}
    assert.strictEqual(new Registry({ store: injectedStore, get baseDir () { throw Error('injected store must win') } }).store, injectedStore)
  }
  assert.strictEqual(env.counts.load, 0)
})
test('lazy getter cache, setter, enumeration and failed resolution retry', function () {
  const env = environment()
  const Paths = env.load('storage/FileStore.js').Paths
  const target = {}
  let calls = 0
  Paths.defineLazyPath(target, 'dir', function () { calls++; if (calls === 1) throw Error('transient'); return '/ok' })
  assert.deepStrictEqual(Object.keys(target), ['dir'])
  assert.strictEqual(calls, 0)
  assert.throws(() => target.dir, /transient/)
  assert.strictEqual(target.dir, '/ok')
  assert.strictEqual(target.dir, '/ok')
  assert.strictEqual(calls, 2)
  target.dir = 'relative/replacement'
  assert.strictEqual(target.dir, 'relative/replacement')
  assert(Object.getOwnPropertyDescriptor(target, 'dir').configurable)
  for (const failure of ['load', 'missing', 'call', '', null, 'relative', 42]) {
    const store = new (env.load('profiles/AgentProfiles.js').ProfileStore)()
    env.state.failure = ['load', 'missing', 'call'].includes(failure) ? failure : null
    env.state.root = failure
    assert.throws(() => store.baseDir, error => error.errorCode === 'PROJECT_ROOT_UNAVAILABLE')
    env.state.failure = null
    env.state.root = '/recovered'
    assert.strictEqual(store.baseDir, '/recovered/config_data/agent_profiles')
    env.state.root = '/changed'
    assert.strictEqual(store.baseDir, '/recovered/config_data/agent_profiles')
  }
})
test('copyOptions keeps original getter receiver and allows local overrides of frozen input', function () {
  const env = environment()
  const Paths = env.load('storage/FileStore.js').Paths
  let reads = 0
  const source = Object.freeze({
    get baseDir () { reads++; assert.strictEqual(this, source); return '/receiver' },
    value: 'original'
  })
  const copied = Paths.copyOptions(source)
  assert.strictEqual(reads, 0)
  assert.strictEqual(copied.baseDir, '/receiver')
  Object.assign(copied, { baseDir: '/override', value: 'copy' })
  assert.strictEqual(copied.baseDir, '/override')
  assert.strictEqual(copied.value, 'copy')
  assert.strictEqual(source.value, 'original')
})
console.log('Agent project paths: ' + passed + ' passed')
