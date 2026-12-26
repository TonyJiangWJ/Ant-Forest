const assert = require('assert')
const fs = require('fs')
const vm = require('vm')
const Rules = require('../../lib/AIRequestConfig.js')
const source = fs.readFileSync(require.resolve('../js/components/configuration/AIServiceConfig.js'), 'utf8')
let record = Object.assign(
  Rules.getDefaults(),
  {
    revision: 1,
    baseUrl: 'https://one.test/v1',
    credentialBaseUrl: 'https://one.test/v1',
    model: 'one',
    apiKey: 'synthetic-key'
  })
let pending
let payload
let fail = false
let confirms = []
let bridgeCalls = []
const Toast = () => {}
const sandbox = {
  mixin_methods: {},
  Promise,
  setTimeout,
  clearTimeout,
  vant: {
    Toast,
    Dialog: {
      confirm: options => {
        confirms.push(options)
        return Promise.resolve()
      }
    }
  },
  $app: {
    invoke: (name, input, callback) => {
      bridgeCalls.push(name)
      if (name === 'loadAIRequestConfig') {
        callback({ success: true, data: Rules.toPublicView(record) })
      } else if (name === 'revealAIRequestApiKey') {
        callback({ success: true, data: { apiKey: record.apiKey } })
      } else {
        payload = input
        pending = () => {
          if (fail) {
            callback({ success: false, error: { code: 'AI_STORAGE_ERROR', message: 'failed' } })
          } else {
            record = Rules.prepareSave(record, input)
            callback({ success: true, data: Rules.toPublicView(record) })
          }
        }
      }
    }
  }
}
vm.runInNewContext(source, sandbox)
const component = vm.runInNewContext('AIServiceConfig', sandbox)
function page () {
  const instance = Object.assign(
    component.data(),
    { $root: {}, $store: { commit: () => {} }, $router: { push: () => {} } })
  Object.keys(component.methods).forEach(key => {
    instance[key] = component.methods[key].bind(instance)
  })
  Object.keys(component.computed).forEach(key => {
    Object.defineProperty(instance, key, { get: component.computed[key].bind(instance) })
  })
  return instance
}
const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve()
  }
}
async function main () {
  const p = page()
  await p.load()
  assert.equal(p.secretInput, '')
  assert.equal(p.revealedKey, '')
  assert.equal(p.showSecret, false)
  assert.equal(p.dirty, false)
  p.draft.model = 'draft-model'
  fail = true
  let saving = p.save()
  await flush()
  assert.equal(p.saving, true)
  assert.equal(payload.apiKey, undefined)
  assert.equal(await p.save(), false)
  pending()
  assert.equal(await saving, false)
  assert.equal(p.draft.model, 'draft-model')
  assert.equal(p.dirty, true)
  assert.equal(p.saving, false)
  fail = false
  saving = p.save()
  await flush()
  p.draft.model = 'newer-edit'
  pending()
  assert.equal(await saving, true)
  assert.equal(p.draft.model, 'newer-edit')
  assert.equal(p.dirty, true)
  assert.equal(p.revision, 2)
  p.draft.baseUrl = 'https://two.test/v1'
  saving = p.save()
  await flush()
  assert.equal(confirms[0].title, '确认凭据归属')
  assert.equal(payload.credentialConfirmed, true)
  pending()
  await saving
  assert.equal(p.dirty, false)
  assert.equal(p.secretInput, '')
  p.reveal()
  await flush()
  assert.equal(p.revealedKey, 'synthetic-key')
  p.reveal()
  assert.equal(p.revealedKey, '')
  const normalRequest = p.request
  let finishReveal
  p.request = () => new Promise(resolve => {
    finishReveal = resolve
  })
  p.reveal()
  p.accept(Rules.toPublicView(Object.assign({}, record, { revision: record.revision + 1, apiKey: '' })))
  finishReveal({ apiKey: 'stale-key' })
  await flush()
  assert.equal(p.revealedKey, '', 'late reveal must not restore a cleared/reset Key')
  assert.equal(p.showSecret, false)
  p.accept(Rules.toPublicView(record))
  p.reveal()
  p.secretAction = 'replace'
  finishReveal({ apiKey: 'stale-key' })
  await flush()
  assert.equal(p.showSecret, false, 'late reveal must not expose a replacement input')
  p.request = normalRequest
  p.secretAction = 'clear'
  saving = p.save()
  await flush()
  pending()
  await saving
  assert.equal(p.ready, false)
  assert.equal(record.apiKey, '')
  p.draft.model = 'leave-edit'
  let leave = p.confirmLeave()
  assert.equal(p.leaveDialog, true)
  p.cancelLeave()
  assert.equal(await leave, false)
  assert.equal(p.dirty, true)
  leave = p.confirmLeave()
  p.discardAndLeave()
  assert.equal(await leave, true)
  assert.equal(p.dirty, false)
  assert.equal(
    p.draft.model,
    record.model,
    'discard before native reset cancellation restores persisted values'
  )
  p.uncertain = true
  assert.equal(await p.save(), false)
  await p.load()
  assert.equal(p.uncertain, false)
  p.secretInput = 'temporary'
  p.revealedKey = 'revealed'
  component.beforeDestroy.call(p)
  assert.equal(p.secretInput, '')
  assert.equal(p.revealedKey, '')
  assert.ok(!component.mixins.includes('mixin_common'))
  assert.ok(!bridgeCalls.includes('saveConfigs'))
  console.log(
    'AIServiceConfig draft/save-failure/concurrent-edit/credential/reveal/clear/leave tests passed'
  )
}
main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
