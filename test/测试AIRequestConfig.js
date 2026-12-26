const assert = require('assert')
const fs = require('fs')
const vm = require('vm')
const path = require('path')
const Rules = require('../lib/AIRequestConfig.js')
const AgentSettings = require('../lib/agent/Settings.js')
const root = path.resolve(__dirname, '..')
const source = fs.readFileSync(path.join(root, 'config_ex.js'), 'utf8')
function valid () {
  return Object.assign(
    Rules.getDefaults(),
    {
      revision: 1,
      baseUrl: 'https://example.test/v1',
      credentialBaseUrl: 'https://example.test/v1',
      model: 'test',
      apiKey: 'synthetic-secret'
    })
}
assert.equal(Rules.migrateLegacy, undefined)
assert.equal(Rules.getDefaults().model, '')
assert.equal(Rules.getDefaults().apiKey, '')
assert.throws(() => Rules.normalize({ schemaVersion: 2 }))
let cleared = Rules.prepareSave(valid(), { expectedRevision: 1, apiKeyAction: 'clear' })
assert.equal(cleared.apiKey, '')
assert.equal(cleared.revision, 2)
assert.throws(() => Rules.resolveForRequest(cleared))
assert.equal(Rules.toPublicView(cleared).ready, false)
assert.equal(Rules.prepareSave(cleared, { expectedRevision: 2 }).apiKey, '')
const clearedLocal = Rules.prepareSave(
  Object.assign(valid(), { authMode: 'none', apiKey: '' }),
  { expectedRevision: 1, apiKeyAction: 'clear' })
assert.equal(Rules.toPublicView(clearedLocal).ready, false)
assert.throws(
  () => Rules.resolveForRequest(clearedLocal),
  'clear disables even an unauthenticated local service'
)
assert.throws(
  () => Rules.prepareSave(valid(), { expectedRevision: 0 }),
  e => e.code === 'AI_CONFIG_CONFLICT'
)
assert.throws(
  () => Rules.prepareSave(valid(), { expectedRevision: 1, config: { baseUrl: 'https://other.test' } })
)
assert.equal(
  Rules.prepareSave(
    valid(),
    {
      expectedRevision: 1,
      config: { baseUrl: 'https://other.test' },
      credentialConfirmed: true
    }).credentialBaseUrl,
  'https://other.test'
)
assert.throws(
  () => Rules.prepareSave(valid(), {
    expectedRevision: 1,
    apiKeyAction: 'replace',
    apiKey: '******',
    credentialConfirmed: true
  })
)
assert.ok(!JSON.stringify(Rules.toPublicView(valid())).includes('synthetic-secret'))
const stores = {}
const logs = []
let locked = false
let lockAttempts = 0
let releaseCount = 0
let failEncrypt = false
let failPut = false
let clock = 0
let overlaps = 0
let cacheHandles = false
let returnFalse = false
let subscriber
let agentWriteFault = ''
let agentEncryptFault = ''
let agentWrites = 0
class OverlappingFileLockException extends Error {}
function encrypt (text, key) {
  if (text.indexOf('synthetic-agent-brain') >= 0 && agentEncryptFault) {
    if (agentEncryptFault === 'throw') throw new Error(text)
    return 'invalid-roundtrip'
  }
  if (failEncrypt) {
    return null
  }
  return Buffer.from(key + ':' + text).toString('base64')
}
function decrypt (text, key) {
  const decoded = Buffer.from(String(text), 'base64').toString()
  return decoded.startsWith(key + ':') ? decoded.slice(key.length + 1) : null
}
function makeConfig () {
  const context = {
    module: { exports: {} },
    // Settings 与测试输入在宿主 realm，JSON 解码保持同一普通对象原型。
    JSON,
    console: {
      verbose: (...x) => logs.push(x),
      error: (...x) => logs.push(x),
      info: (...x) => logs.push(x)
    },
    com: { stardust: { autojs: { core: { timing: { TimedTask: { Companion: {} } } } } } },
    device: { sdkInt: 30, width: 1080, height: 2400, getAndroidId: () => 'target' },
    engines: { myEngine: () => ({ getSource: () => '/main.js' }) },
    storages: {
      create: name => {
        if (!stores[name]) {
          stores[name] = {}
        }
        const view = cacheHandles ? Object.assign({}, stores[name]) : stores[name]
        return {
          get: (key, fallback) => key in view ? view[key] : fallback,
          put: (key, value) => {
            if (key === 'agent_settings') {
              agentWrites++
              if (agentWriteFault === 'throw') throw new Error('synthetic-agent-brain')
              if (agentWriteFault === 'false') return false
              if (agentWriteFault === 'noop') return
              if (agentWriteFault === 'corrupt') value = 'AGENT_SETTINGS_V1:damaged'
            }
            if (key === 'ai_request_config') {
              assert.ok(locked, 'every AI write holds cross-engine lock')
              if (failPut) {
                throw new Error('write failure')
              }
            }
            stores[name][key] = value
            view[key] = value
            if (returnFalse) {
              return false
            }
          },
          remove: key => {
            assert.ok(locked)
            delete stores[name][key]
            delete view[key]
          }
        }
      }
    },
    require: name => name === './lib/agent/Settings.js' ? AgentSettings :
      (name.includes('AesUtil') ? { encrypt, decrypt } : (name.includes('ProcessShare') ? {
      setBufferSize: function () {
        return this
      },
      loop: function () {
        return this
      },
      setInterval: function () {
        return this
      },
      subscribe: callback => {
        subscriber = callback
      }
    } : Rules)),
    context: { getFilesDir: () => '/test-private' },
    java: {
      lang: { System: { nanoTime: () => clock } },
      nio: { channels: { OverlappingFileLockException } },
      io: {
        File: function () {},
        RandomAccessFile: function () {
          return {
            getChannel: () => ({
              tryLock: () => {
                lockAttempts++
                if (overlaps-- > 0 || locked) {
                  throw new OverlappingFileLockException()
                }
                locked = true
                return {
                  release: () => {
                    locked = false
                    releaseCount++
                  }
                }
              },
              close: () => {}
            }),
            close: () => {}
          }
        }
      }
    },
    sleep: ms => {
      clock += ms * 1000000
    },
    files: { cwd: () => '/test', exists: () => true }
  }
  vm.runInNewContext(source, context)
  return context.module.exports(
    {
      ai_request_config: Rules.getDefaults(),
      agent_settings: AgentSettings.resolve(),
      chatglm_api_key: '',
      chatgml_api_key: '',
      ordinary: 'base',
      image_config: { icon: 'default' }
    },
    {
      CONFIG_STORAGE_NAME: 'test',
      PROJECT_NAME: 'test',
      securityFields: ['ai_request_config', 'chatglm_api_key', 'chatgml_api_key']
    })
}
stores.test = { ai_type: 'kimi', kimi_api_key: encrypt('legacy', 'target') }
let cfg = makeConfig()
assert.equal(cfg.loadAIRequestConfig().apiKey, '')
assert.equal(cfg.loadAIRequestConfig().revision, 0)
assert.equal(
  stores.test.ai_request_config,
  undefined,
  'loading must not migrate or persist old quiz settings'
)
let previous = cfg.loadAIRequestConfig()
let changed = cfg.saveAIRequestConfig(
  {
    expectedRevision: previous.revision,
    config: { baseUrl: 'https://example.test/v1', model: 'new-model' },
    apiKeyAction: 'replace',
    apiKey: 'new-quiz-key',
    credentialConfirmed: true
  })
assert.equal(changed.model, 'new-model')
assert.equal(makeConfig().loadAIRequestConfig().apiKey, 'new-quiz-key')
assert.ok(stores.test.ai_request_config.startsWith('AI_REQUEST_V1:'))
assert.ok(!stores.test.ai_request_config.includes('new-quiz-key'))
assert.throws(
  () => cfg.saveAIRequestConfig({ expectedRevision: previous.revision }),
  e => e.code === 'AI_CONFIG_CONFLICT'
)
assert.throws(() => cfg.overwrite('ai_request.model', 'bad'))
assert.throws(() => cfg.overwrite('ai_request_config.model', 'bad'))
assert.throws(() => cfg.overwrite(
  'ai_request_config',
  Object.assign({}, changed, {
    baseUrl: 'https://other.test',
    credentialBaseUrl: 'https://other.test'
  })
))
cfg.overwrite('chatglm_api_key', 'vision-key')
assert.equal(cfg.chatglm_api_key, 'vision-key')
assert.equal(makeConfig().chatglm_api_key, 'vision-key')
assert.ok(!stores.test.chatglm_api_key.includes('vision-key'))
let before = stores.test.ai_request_config
failEncrypt = true
assert.throws(
  () => cfg.saveAIRequestConfig({ expectedRevision: changed.revision, config: { model: 'failed' } })
)
assert.equal(stores.test.ai_request_config, before)
assert.equal(locked, false)
failEncrypt = false
failPut = true
assert.throws(
  () => cfg.saveAIRequestConfig({ expectedRevision: changed.revision, config: { model: 'failed' } })
)
assert.equal(stores.test.ai_request_config, before)
assert.equal(locked, false)
failPut = false
assert.equal(cfg.loadAIRequestConfig().model, 'new-model')
overlaps = 2
cfg.loadAIRequestConfig()
assert.ok(clock >= 50000000)
assert.equal(locked, false)
overlaps = 1000
assert.throws(() => cfg.loadAIRequestConfig(), e => e.code === 'AI_CONFIG_BUSY')
overlaps = 0
const envelope = cfg.exportLogicalConfig()
assert.equal(envelope.formatVersion, 1)
assert.equal(envelope.config.ai_request_config.apiKey, 'new-quiz-key')
assert.ok(!('kimi_api_key' in envelope.config))
assert.ok(!('ai_type' in envelope.config))
cfg.importLogicalConfig(envelope, 'source')
assert.equal(makeConfig().loadAIRequestConfig().apiKey, 'new-quiz-key')
cfg.importLogicalConfig({ kimi_api_key: 'ignored-old-key', ai_type: 'kimi' }, 'source')
assert.equal(cfg.kimi_api_key, undefined)
assert.equal(cfg.loadAIRequestConfig().apiKey, 'new-quiz-key')
// Existing visual credentials still support source-device encrypted backups.
cfg.importLogicalConfig({ chatglm_api_key: encrypt('vision-key', 'source') }, 'source')
assert.equal(cfg.chatglm_api_key, 'vision-key')
const beforeAmbiguous = stores.test.chatglm_api_key
assert.throws(
  () => cfg.importLogicalConfig({
    ordinary: 'must-not-write',
    chatglm_api_key: 'ambiguous-plaintext'
  }, 'source'),
  e => e.code === 'AI_LEGACY_SECRET_AMBIGUOUS'
)
assert.equal(stores.test.chatglm_api_key, beforeAmbiguous)
assert.notEqual(stores.test.ordinary, 'must-not-write')
cfg.resetAIRequestConfig()
assert.equal(makeConfig().loadAIRequestConfig().apiKey, '')
assert.equal(cfg.chatglm_api_key, 'vision-key')
cfg.importLogicalConfig(
  { kimi_api_key: encrypt('old-import', 'source'), ai_type: 'kimi' },
  'source'
)
assert.equal(cfg.loadAIRequestConfig().apiKey, '')
stores.test.ai_request_config = 'AI_REQUEST_V2:damaged'
const broken = makeConfig()
assert.throws(() => broken.loadAIRequestConfig())
assert.equal(stores.test.ai_request_config, 'AI_REQUEST_V2:damaged')
assert.throws(() => broken.importLogicalConfig(envelope), e => e.code === 'AI_STORAGE_ERROR')
stores.test.ai_request_config = 'AI_REQUEST_V1:damaged'
broken.importLogicalConfig(envelope)
assert.equal(
  broken.loadAIRequestConfig().apiKey,
  'new-quiz-key',
  'valid backup repairs corrupt V1 record'
)
cacheHandles = true
const firstEngine = makeConfig()
const secondEngine = makeConfig()
const sharedRevision = firstEngine.loadAIRequestConfig().revision
firstEngine.saveAIRequestConfig(
  { expectedRevision: sharedRevision, config: { model: 'first-engine' } })
assert.throws(
  () => secondEngine.saveAIRequestConfig({
    expectedRevision: sharedRevision,
    config: { model: 'stale-engine' }
  }),
  e => e.code === 'AI_CONFIG_CONFLICT'
)
assert.equal(secondEngine.loadAIRequestConfig().model, 'first-engine')
const beforeFalse = stores.test.ai_request_config
returnFalse = true
assert.throws(
  () => firstEngine.saveAIRequestConfig({ expectedRevision: firstEngine.loadAIRequestConfig().revision }),
  e => e.code === 'AI_STORAGE_ERROR'
)
returnFalse = false
assert.equal(stores.test.ai_request_config, beforeFalse)
stores.test = { ai_type: 'kimi', kimi_api_key: 'ambiguous' }
const unconfigured = makeConfig()
assert.equal(unconfigured.loadAIRequestConfig().revision, 0)
assert.ok(!stores.test.ai_request_config)
stores.test.kimi_api_key = 'SECRET_V1:' + encrypt('refilled-key', 'target')
assert.equal(
  unconfigured.loadAIRequestConfig().apiKey,
  '',
  'old credential changes never configure quiz'
)
for (const ai_type of ['kimi', 'chatgml', 'YQCloud', 'none', '', 'unknown']) {
  stores.test = {
    ai_type,
    kimi_api_key: encrypt('old-kimi', 'target'),
    chatglm_api_key: encrypt('visual-key', 'target'),
    chatgml_api_key: encrypt('visual-alias', 'target')
  }
  const fresh = makeConfig()
  assert.equal(fresh.loadAIRequestConfig().apiKey, '')
  assert.equal(fresh.loadAIRequestConfig().model, '')
  assert.equal(fresh.chatglm_api_key, 'visual-key')
  assert.equal(fresh.chatgml_api_key, 'visual-alias')
  assert.equal(Rules.toPublicView(fresh.loadAIRequestConfig()).ready, false)
}
const broadcastConfig = makeConfig()
const exported = {}
const scope = {}
broadcastConfig.exportIfNeeded(exported)
exported.exports({}, scope)
broadcastConfig.subscribe_changes()
stores.test_image = { icon: 'new-icon' }
stores.test.ordinary = 'from-other-engine'
subscriber(JSON.stringify({ ordinary: true, image_config: true, ai_request_config: true }))
assert.equal(broadcastConfig.ordinary, 'from-other-engine')
assert.equal(
  broadcastConfig.image_config.icon,
  'new-icon',
  'extension notification reloads its own namespace'
)
assert.ok(releaseCount > 10)
assert.ok(lockAttempts > releaseCount)
assert.ok(!JSON.stringify(logs).includes('legacy'))
assert.ok(!JSON.stringify(logs).includes('vision-key'))
// A newly configured record survives clear, backup/restore, restart and reset without old-Key revival.
const lifecycle = makeConfig()
let lifecycleRecord = lifecycle.saveAIRequestConfig({
  expectedRevision: lifecycle.loadAIRequestConfig().revision,
  config: { baseUrl: 'https://lifecycle.test/v1', model: 'current-model' },
  apiKeyAction: 'replace',
  apiKey: 'lifecycle-key',
  credentialConfirmed: true
})
lifecycleRecord = lifecycle.saveAIRequestConfig({
  expectedRevision: lifecycleRecord.revision,
  apiKeyAction: 'clear'
})
assert.equal(lifecycleRecord.baseUrl, 'https://lifecycle.test/v1')
assert.equal(lifecycleRecord.model, 'current-model')
assert.equal(makeConfig().loadAIRequestConfig().apiKey, '')
assert.throws(() => Rules.resolveForRequest(makeConfig().loadAIRequestConfig()))
const clearedBackup = lifecycle.exportLogicalConfig()
lifecycle.importLogicalConfig(clearedBackup)
lifecycle.importLogicalConfig(clearedBackup)
assert.equal(makeConfig().loadAIRequestConfig().apiKey, '')
assert.equal(Rules.toPublicView(makeConfig().loadAIRequestConfig()).ready, false)
lifecycle.resetAIRequestConfig()
assert.equal(makeConfig().loadAIRequestConfig().baseUrl, '')
assert.equal(makeConfig().chatglm_api_key, 'visual-key')
assert.ok(!JSON.stringify(logs).includes('lifecycle-key'))
// Agent 编解码仅使用上述内存存储、伪 AES/Java 与广播桩，不读真实配置或设备。
cacheHandles = false
stores.test = {
  agent_enabled: true,
  agent_brain_llm_api_key: 'ignored-agent-secret',
  chatglm_api_key: encrypt('independent-visual-secret', 'target')
}
const agent = makeConfig()
assert.deepStrictEqual(agent.agent_settings, AgentSettings.resolve())
assert.equal(stores.test.agent_settings, undefined, 'missing record does not write or migrate')
function agentInput () {
  return {
    enabled: true,
    runtime: { maxRounds: 8 },
    observe: { vision: true },
    brain: {
      enabled: true,
      apiKey: 'synthetic-agent-brain',
      providerOptions: { stop: ['end', '结束'], extra: { values: [false, 0, null] } }
    },
    vision: { apiKey: 'synthetic-agent-vision' }
  }
}
const agentExpected = AgentSettings.resolve(agentInput())
const agentDraft = agentInput()
const agentSaved = agent.overwrite('agent_settings', agentDraft)
assert.deepStrictEqual(agentSaved, agentExpected)
const agentCipher = stores.test.agent_settings
assert.ok(agentCipher.startsWith('AGENT_SETTINGS_V1:'))
assert.ok(!agentCipher.includes('synthetic-agent'))
assert.deepStrictEqual(makeConfig().agent_settings, agentExpected)
agentDraft.brain.providerOptions.stop.push('mutated-input')
agentSaved.vision.apiKey = 'mutated-return'
assert.deepStrictEqual(agent.agent_settings, agentExpected, 'runtime owns a detached resolved snapshot')
for (const key of ['agent_settings.brain.apiKey', 'agent_settings.enabled']) {
  assert.throws(() => agent.overwrite(key, 'synthetic-agent-brain'), e => e.code === 'AGENT_SETTINGS_INVALID')
  assert.throws(() => agent.importLogicalConfig({ [key]: true }), e => e.code === 'AGENT_SETTINGS_INVALID')
}
for (const invalid of [null, [], 'plaintext', { enabled: 'true' },
  { brain: { providerOptions: [] } }, { brain: { providerOptions: { model: 'override' } } }]) {
  const writesBefore = agentWrites
  assert.throws(() => agent.overwrite('agent_settings', invalid))
  assert.throws(() => agent.importLogicalConfig({
    formatVersion: 1, config: { ordinary: 'invalid-batch', agent_settings: invalid }
  }))
  assert.equal(agentWrites, writesBefore)
  assert.notEqual(stores.test.ordinary, 'invalid-batch')
  assert.equal(stores.test.agent_settings, agentCipher)
}
const agentBackup = agent.exportLogicalConfig()
assert.deepStrictEqual(agentBackup.config.agent_settings, agentExpected)
assert.equal(agentBackup.config.agent_brain_llm_api_key, undefined)
// exportLogicalConfig 是外层加密前的逻辑对象；模拟完整备份跨设备恢复。
const encryptedBackup = encrypt(JSON.stringify(agentBackup), 'backup-key')
assert.ok(!encryptedBackup.includes('synthetic-agent'))
agent.overwrite('agent_settings', {})
agent.importLogicalConfig(JSON.parse(decrypt(encryptedBackup, 'backup-key')), 'source')
assert.deepStrictEqual(makeConfig().agent_settings, agentExpected)
agentBackup.config.agent_settings.brain.apiKey = 'mutated-export'
assert.deepStrictEqual(agent.agent_settings, agentExpected)
agent.importLogicalConfig({ agent_settings: 'AGENT_SETTINGS_V1:' + encrypt(JSON.stringify(agentInput()), 'source') }, 'source')
assert.deepStrictEqual(makeConfig().agent_settings, agentExpected)
assert.throws(() => agent.importLogicalConfig({ agent_settings: agentCipher }, 'wrong-device'))
assert.equal(stores.test.agent_settings, agentCipher)
for (const fault of ['throw', 'roundtrip']) {
  agentEncryptFault = fault
  assert.throws(() => agent.overwrite('agent_settings', agentInput()), e => {
    assert.ok(!e.message.includes('synthetic-agent'))
    return e.code === 'AGENT_SETTINGS_STORAGE_ERROR'
  })
  assert.equal(stores.test.agent_settings, agentCipher)
}
agentEncryptFault = ''
for (const fault of ['false', 'throw', 'noop', 'corrupt']) {
  agent.overwrite('agent_settings', agentInput())
  agentWriteFault = fault
  const changedAgent = agentInput()
  changedAgent.runtime.maxRounds = 9
  assert.throws(() => agent.overwrite('agent_settings', changedAgent), e => {
    assert.ok(!e.message.includes('synthetic-agent'))
    return e.code === 'AGENT_SETTINGS_STORAGE_ERROR'
  })
  assert.deepStrictEqual(agent.agent_settings, AgentSettings.resolve(), 'uncertain write disables cached credentials')
  agentWriteFault = ''
}
agent.overwrite('agent_settings', agentInput())
cacheHandles = true
const receivingAgent = makeConfig()
const agentModule = {}
let agentNotifications = 0
receivingAgent.exportIfNeeded(agentModule, () => { agentNotifications++ })
agentModule.exports({}, {})
receivingAgent.subscribe_changes()
const broadcastInput = agentInput()
broadcastInput.runtime.maxRounds = 12
agent.overwrite('agent_settings', broadcastInput)
subscriber(JSON.stringify({ agent_settings: { brain: { apiKey: 'untrusted-broadcast-secret' } } }))
assert.deepStrictEqual(receivingAgent.agent_settings, AgentSettings.resolve(broadcastInput))
assert.equal(agentNotifications, 1)
subscriber(JSON.stringify({ 'agent_settings.brain.apiKey': 'untrusted-broadcast-secret' }))
assert.equal(agentNotifications, 1)
assert.equal(receivingAgent['agent_settings.brain.apiKey'], undefined)
const invalidStoredRecords = [
  agentInput(), JSON.stringify(agentInput()), 'SECRET_V1:' + encrypt(JSON.stringify(agentInput()), 'target'),
  'AI_REQUEST_V1:' + encrypt(JSON.stringify(agentInput()), 'target'),
  'AGENT_SETTINGS_V2:' + encrypt(JSON.stringify(agentInput()), 'target'),
  'AGENT_SETTINGS_V1:damaged', 'AGENT_SETTINGS_V1:' + encrypt('not-json', 'target'),
  'AGENT_SETTINGS_V1:' + encrypt('[]', 'target'),
  'AGENT_SETTINGS_V1:' + encrypt('{"enabled":"yes"}', 'target'),
  'AGENT_SETTINGS_V1:' + encrypt(JSON.stringify(agentInput()), 'wrong-device')
]
for (const stored of invalidStoredRecords) {
  stores.test.agent_settings = stored
  const writesBefore = agentWrites
  const damagedAgent = makeConfig()
  assert.deepStrictEqual(damagedAgent.agent_settings, AgentSettings.resolve())
  assert.throws(() => damagedAgent.exportLogicalConfig(), e => e.code === 'AGENT_SETTINGS_STORAGE_ERROR')
  assert.equal(agentWrites, writesBefore, 'load/export never repair damaged storage')
  subscriber(JSON.stringify({ agent_settings: true }))
  assert.deepStrictEqual(receivingAgent.agent_settings, AgentSettings.resolve())
  assert.equal(agentNotifications, 1, 'invalid broadcast reload does not announce success')
}
delete stores.test.agent_settings
subscriber(JSON.stringify({ agent_settings: true }))
assert.deepStrictEqual(receivingAgent.agent_settings, AgentSettings.resolve())
assert.equal(agentNotifications, 2)
assert.equal(stores.test.agent_settings, undefined)
agent.importLogicalConfig({ formatVersion: 1, config: { agent_settings: agentInput() } })
assert.deepStrictEqual(makeConfig().agent_settings, agentExpected)
agent.overwrite('agent_settings', {})
assert.deepStrictEqual(makeConfig().agent_settings, AgentSettings.resolve())
assert.equal(makeConfig().chatglm_api_key, 'independent-visual-secret')
for (const secret of ['synthetic-agent-brain', 'synthetic-agent-vision', 'ignored-agent-secret',
  'untrusted-broadcast-secret', 'independent-visual-secret']) {
  assert.ok(!JSON.stringify(logs).includes(secret), 'logs contain no credentials')
}
assert.equal(stores.test_agent_settings, undefined, 'no split Agent namespace')
// 本任务：真实 config_ex 完整工厂入口，全部使用已有内存 storage/AES/Java 桩。
cacheHandles = false
function legacyRecord (timeout) {
  const value = valid()
  delete value.timeoutMigrationVersion
  if (timeout === undefined) delete value.timeoutSeconds
  else value.timeoutSeconds = timeout
  return value
}
function storeAI (value) {
  stores.test.ai_request_config = 'AI_REQUEST_V1:' + encrypt(JSON.stringify(value), 'target')
}
for (const seconds of [60, 90, undefined]) {
  storeAI(legacyRecord(seconds))
  const migratedConfig = makeConfig()
  const migrated = migratedConfig.loadAIRequestConfig()
  assert.equal(migrated.timeoutSeconds, seconds === 90 ? 90 : 300)
  assert.equal(migrated.timeoutMigrationVersion, 1)
  assert.equal(migrated.revision, 2)
  const ciphertext = stores.test.ai_request_config
  assert.equal(migratedConfig.loadAIRequestConfig().revision, 2)
  assert.equal(stores.test.ai_request_config, ciphertext, 'second load performs no migration write')
  assert.throws(() => migratedConfig.saveAIRequestConfig({ expectedRevision: 1 }), e => e.code === 'AI_CONFIG_CONFLICT')
  migratedConfig.saveAIRequestConfig({ expectedRevision: 2, config: { timeoutSeconds: 60 } })
  const backup = migratedConfig.exportLogicalConfig()
  assert.equal(backup.config.ai_request_config.timeoutSeconds, 60)
  migratedConfig.importLogicalConfig(backup)
  assert.equal(makeConfig().loadAIRequestConfig().timeoutSeconds, 60)
  const overwrite = migratedConfig.loadAIRequestConfig()
  overwrite.timeoutMigrationVersion = 0
  migratedConfig.overwrite('ai_request_config', overwrite)
  assert.equal(migratedConfig.loadAIRequestConfig().timeoutMigrationVersion, 1)
  migratedConfig.resetAIRequestConfig()
  assert.equal(migratedConfig.loadAIRequestConfig().timeoutSeconds, 300)
}
const migrationConfig = makeConfig()
migrationConfig.importLogicalConfig({ formatVersion: 1, config: { ai_request_config: legacyRecord(60) } })
assert.equal(migrationConfig.loadAIRequestConfig().timeoutSeconds, 300)
for (const failure of ['encrypt', 'put', 'false']) {
  storeAI(legacyRecord(60))
  const originalCiphertext = stores.test.ai_request_config
  failEncrypt = failure === 'encrypt'
  failPut = failure === 'put'
  returnFalse = failure === 'false'
  assert.throws(() => migrationConfig.loadAIRequestConfig(), e => e.code === 'AI_STORAGE_ERROR')
  assert.equal(migrationConfig.ai_request_config.apiKey, '')
  assert.throws(() => migrationConfig.importLogicalConfig({
    formatVersion: 1, config: { ai_request_config: valid() }
  }), e => e.code === 'AI_STORAGE_ERROR', 'failed migration of valid old record is not corrupt-record repair')
  assert.equal(stores.test.ai_request_config, originalCiphertext)
  failEncrypt = failPut = returnFalse = false
  assert.equal(migrationConfig.loadAIRequestConfig().revision, 2, 'real reload may retry after failure')
}
for (const future of [{ schemaVersion: 2 }, { timeoutMigrationVersion: 2 }]) {
  storeAI(Object.assign(valid(), future))
  const originalCiphertext = stores.test.ai_request_config
  assert.throws(() => migrationConfig.loadAIRequestConfig(), e => e.code === 'AI_STORAGE_ERROR')
  assert.throws(() => migrationConfig.importLogicalConfig({
    formatVersion: 1, config: { ai_request_config: valid() }
  }), e => e.code === 'AI_STORAGE_ERROR')
  assert.equal(stores.test.ai_request_config, originalCiphertext)
}
for (const operation of ['reset', 'overwrite', 'import']) {
  storeAI(Object.assign(valid(), { revision: 9007199254740990 }))
  const originalCiphertext = stores.test.ai_request_config
  assert.throws(() => {
    if (operation === 'reset') migrationConfig.resetAIRequestConfig()
    else if (operation === 'overwrite') migrationConfig.overwrite('ai_request_config', migrationConfig.loadAIRequestConfig())
    else migrationConfig.importLogicalConfig({ formatVersion: 1, config: { ai_request_config: valid() } })
  }, e => e.code === 'AI_STORAGE_ERROR')
  assert.equal(stores.test.ai_request_config, originalCiphertext)
  assert.equal(migrationConfig.ai_request_config.apiKey, '')
}
const presets = Rules.getMetadata().presets
assert.equal(presets.length, 5)
assert.equal(presets.find(p => p.provider === 'mimo').baseUrl, 'https://api.xiaomimimo.com/v1')
assert.deepStrictEqual(presets.find(p => p.provider === 'kimi').aliases, ['moonshot'])
assert.deepStrictEqual(presets.find(p => p.provider === 'chatgml').aliases, ['chatglm', 'glm', 'zhipu', '智谱'])
assert.ok(presets.every(p => p.model === ''))
console.log('AIRequestConfig and Agent settings codec/lifecycle plus timeout migration passed; native Java/AES remain unverified')
