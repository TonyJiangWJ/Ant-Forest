let AgentConfig = {
  mixins: [mixin_methods, mixin_explicit_leave],
  data () {
    return {
      configs: {
        agent_settings: {
          enabled: false,
          runtime: { maxRounds: 15 },
          observe: { ocr: true, accessibility: true, vision: false },
          brain: {
            enabled: false, provider: 'deepseek', baseUrl: 'https://api.deepseek.com',
            model: 'deepseek-flash', temperature: 0.2, maxTokens: 4096,
            timeoutSeconds: 60, contextTokens: 32768, providerOptions: {}
          },
          vision: {
            enabled: true, provider: 'bigmodel', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'autoglm-phone',
            timeoutSeconds: 45, providerOptions: {}
          }
        }
      },
      loaded: false,
      loading: false,
      saving: false,
      uncertain: false,
      disposed: false,
      baseline: '',
      saveError: '',
      brainOptionsText: '{}',
      visionOptionsText: '{}',
      brainKey: '',
      visionKey: '',
      clearBrainKey: false,
      clearVisionKey: false,
      presets: [],
      presetSheetRole: '',
      showPresetSheet: false,
      metadataToken: 0,
      diagnosticEpoch: 0,
      diagnosticBusy: false,
      diagnosticOperation: null,
      diagnosticRoles: {
        brain: { sourceToken: '', hasApiKey: false, models: [], signature: '', message: '', resultSnapshot: '' },
        vision: { sourceToken: '', hasApiKey: false, models: [], signature: '', message: '', resultSnapshot: '' }
      }
    }
  },
  computed: {
    dirty: function () { return !!this.baseline && this.snapshot() !== this.baseline },
    brainPresetOptions: function () { return this.buildPresetOptions('brain') },
    visionPresetOptions: function () { return this.buildPresetOptions('vision') },
    brainSelectedPreset: function () { return this.getSelectedPreset('brain') },
    visionSelectedPreset: function () { return this.getSelectedPreset('vision') },
    brainSelectedPresetLabel: function () { return this.getSelectedPresetLabel('brain') },
    visionSelectedPresetLabel: function () { return this.getSelectedPresetLabel('vision') },
    activePresetSheetActions: function () {
      return this.presetSheetRole === 'vision' ? this.visionPresetOptions : this.brainPresetOptions
    }
  },
  beforeRouteLeave: function (to, from, next) { this.confirmLeave().then(ok => next(ok)) },
  mounted: function () {
    this.$root.configFieldsOwner = this
    this.$store.commit('setCurrentFields', ['agent_settings'])
    this.$store.commit('setConfigChangedCallback', this.loadConfigs)
    this.loadConfigs()
  },
  beforeDestroy: function () {
    this.cancelDiagnostic()
    if (this.diagnosticOperation && this.diagnosticOperation.abortWait) this.diagnosticOperation.abortWait()
    this.invalidateSources()
    this.disposed = true
    this.brainKey = this.visionKey = ''
  },
  methods: {
    confirmLeave: function () {
      this.cancelDiagnostic()
      return mixin_explicit_leave.methods.confirmLeave.call(this)
    },
    roleConfig: function (role) {
      let config = JSON.parse(JSON.stringify(this.configs.agent_settings[role]))
      delete config.apiKey
      delete config.enabled
      config.timeoutSeconds = this.strictNumber(config.timeoutSeconds, '超时', 1, 9007199254740991, true)
      config.providerOptions = this.parseOptions(this[role + 'OptionsText'], '扩展参数')
      if (role === 'brain') {
        config.temperature = this.strictNumber(config.temperature, 'Temperature', 0, 2, false)
        ;['maxTokens', 'contextTokens'].forEach(field => {
          config[field] = this.strictNumber(config[field], field, 1, 9007199254740991, true)
        })
      }
      return config
    },
    roleSnapshot: function (role) {
      return JSON.stringify([this.configs.agent_settings[role], this[role + 'OptionsText'],
        this[role + 'Key'], this[role === 'brain' ? 'clearBrainKey' : 'clearVisionKey']])
    },
    modelTargetSignature: function (role) {
      let config = this.configs.agent_settings[role]
      let url = config.baseUrl || (role === 'vision' && config.provider === 'bigmodel' ? 'https://open.bigmodel.cn/api/paas/v4' : '')
      return JSON.stringify([config.provider.trim().toLowerCase(), url.trim().replace(/\/+$/, ''),
        role === 'vision' && config.provider === 'bigmodel', this.diagnosticRoles[role].sourceToken,
        this[role + 'Key'], this[role === 'brain' ? 'clearBrainKey' : 'clearVisionKey']])
    },
    diagnosticMessage: function (role) {
      let state = this.diagnosticRoles[role]
      return state.resultSnapshot && state.resultSnapshot !== this.roleSnapshot(role)
        ? '配置已变化，请重新测试' : state.message
    },
    invalidateSources: function () {
      this.metadataToken++
      ;['brain', 'vision'].forEach(role => {
        this.diagnosticRoles[role].sourceToken = ''
        this.diagnosticRoles[role].models = []
        this.diagnosticRoles[role].signature = ''
        this.diagnosticRoles[role].resultSnapshot = ''
      })
    },
    refreshModelMetadata: function (baseline) {
      this.invalidateSources()
      let token = this.metadataToken
      let done = false
      let unavailable = () => {
        if (this.disposed || token !== this.metadataToken) return
        ;['brain', 'vision'].forEach(role => { this.diagnosticRoles[role].message = '诊断来源加载失败，请重新加载' })
      }
      let timer = setTimeout(() => { done = true; unavailable() }, 10000)
      try { $app.invoke('loadAgentModelConfigMetadata', {}, response => {
        if (done) return
        done = true
        clearTimeout(timer)
        if (this.disposed || token !== this.metadataToken) return
        let data = response && response.success && response.data
        if (!data || !Array.isArray(data.presets) || !data.roles) {
          ;['brain', 'vision'].forEach(role => { this.diagnosticRoles[role].message = '诊断来源加载失败，请重新加载' })
          return
        }
        this.presets = data.presets.filter(preset => preset && typeof preset.provider === 'string' &&
          typeof preset.baseUrl === 'string' && preset.model === '' &&
          (!preset.aliases || (Array.isArray(preset.aliases) && preset.aliases.every(alias => typeof alias === 'string'))))
        ;['brain', 'vision'].forEach(role => {
          let source = data.roles[role], state = this.diagnosticRoles[role]
          if (source && source.config && !Object.prototype.hasOwnProperty.call(source.config, 'apiKey') &&
            typeof source.sourceToken === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(source.sourceToken) &&
            typeof source.hasApiKey === 'boolean' && this.publicRoleEqual(source.config, baseline[role])) {
            state.sourceToken = source.sourceToken
            state.hasApiKey = source.hasApiKey
            state.message = '来源已就绪；模型列表不保证推理可用'
          } else state.message = '配置来源不一致，请重新加载'
        })
      }) } catch (ignoredMetadata) { done = true; clearTimeout(timer); unavailable() }
    },
    publicRoleEqual: function (a, b) {
      if (!a || !b) return false
      // 固定字段序列比较，避免对象属性次序或数字输入字符串造成假陈旧。
      let project = value => {
        let copy = JSON.parse(JSON.stringify(value)); delete copy.apiKey
        ;['temperature', 'maxTokens', 'timeoutSeconds', 'contextTokens'].forEach(field => {
          if (Object.prototype.hasOwnProperty.call(copy, field) && copy[field] !== '' && isFinite(Number(copy[field]))) copy[field] = Number(copy[field])
        })
        let sort = object => object && typeof object === 'object' ? (Array.isArray(object)
          ? object.map(sort) : Object.keys(object).sort().map(key => [key, sort(object[key])])) : object
        return JSON.stringify(sort(copy))
      }
      return project(a) === project(b)
    },
    findPreset: function (provider) {
      let name = String(provider || '').trim().toLowerCase()
      return this.presets.find(preset => [preset.provider].concat(preset.aliases || []).some(alias => alias.toLowerCase() === name))
    },
    buildPresetOptions: function (role) {
      let labels = { deepseek: 'DeepSeek', kimi: 'Kimi (Moonshot)', mimo: 'MiMo', chatgml: '智谱 ChatGLM', bigmodel: '智谱 BigModel', custom: '自定义' }
      let options = []
      if (role === 'vision') {
        options.push({ text: labels.bigmodel, name: labels.bigmodel, value: 'bigmodel', subname: 'https://open.bigmodel.cn/api/paas/v4' })
      }
      ;(this.presets || []).forEach(function (preset) {
        if (!preset || !preset.provider || preset.provider === 'custom') return
        if (role === 'vision' && preset.provider === 'bigmodel') return
        let label = labels[preset.provider] || preset.provider
        options.push({ text: label, name: label, value: preset.provider, subname: preset.baseUrl || '' })
      })
      options.push({ text: '自定义', name: '自定义', value: 'custom', subname: '手动填写兼容服务地址' })
      return options
    },
    getSelectedPresetLabel: function (role) {
      let current = this.getSelectedPreset(role)
      let matched = this.buildPresetOptions(role).filter(function (item) { return item.value === current })[0]
      return matched ? matched.text : '自定义'
    },
    openPresetSheet: function (role) {
      if (!this.loaded || this.disposed || this.saving || this.loading || this.diagnosticBusy) return
      this.presetSheetRole = role
      this.showPresetSheet = true
    },
    onPresetSelect: function (action) {
      this.showPresetSheet = false
      if (this.presetSheetRole && action && action.value) {
        this.onPresetChange(this.presetSheetRole, action.value)
      }
    },
    resolvePresetForRole: function (role, provider) {
      let name = String(provider || '').trim().toLowerCase()
      if (role === 'vision' && name === 'bigmodel') {
        return { provider: 'bigmodel', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: '' }
      }
      return this.findPreset(name)
    },
    getSelectedPreset: function (role) {
      let provider = this.configs.agent_settings[role] && this.configs.agent_settings[role].provider
      let preset = this.resolvePresetForRole(role, provider)
      return preset && preset.provider !== 'custom' ? preset.provider : 'custom'
    },
    onPresetChange: function (role, value) {
      if (!this.loaded || this.disposed || this.saving || this.loading || this.diagnosticBusy) return
      let config = this.configs.agent_settings[role]
      let prevPreset = this.resolvePresetForRole(role, config.provider)
      if (value === 'custom') {
        if (prevPreset && prevPreset.provider !== 'custom') {
          config.provider = 'openai_compatible'
          if (config.baseUrl === prevPreset.baseUrl) config.baseUrl = ''
        }
        return
      }
      let nextPreset = this.resolvePresetForRole(role, value)
      if (!nextPreset) return
      let currentUrl = String(config.baseUrl || '').trim()
      let isDefaultOrEmpty = !currentUrl || (prevPreset && prevPreset.baseUrl && currentUrl === prevPreset.baseUrl)
      config.provider = nextPreset.provider
      if (isDefaultOrEmpty) {
        config.baseUrl = nextPreset.baseUrl
      }
      if (!String(config.model || '').trim() && nextPreset.model) {
        config.model = nextPreset.model
      }
    },
    onProviderInput: function (role, provider) {
      if (!this.loaded || this.disposed || this.saving || this.loading || this.diagnosticBusy) return
      let preset = this.resolvePresetForRole(role, provider), config = this.configs.agent_settings[role]
      if (preset && !config.baseUrl.trim()) config.baseUrl = preset.baseUrl
    },
    applyPreset: async function (role) {
      if (this.diagnosticBusy || this.saving || !this.loaded || this.disposed) return false
      let preset = this.findPreset(this.configs.agent_settings[role].provider)
      if (!preset) { this.diagnosticRoles[role].message = '无同名预设，请手填兼容服务地址'; return false }
      let operation = this.beginDiagnostic(role, 'preset')
      try {
        await this.diagnosticConfirm(operation, '应用同名预设', '仅替换当前角色地址；预设模型建议为空，不覆盖手填模型和 Key。')
        if (!this.diagnosticMatches(operation)) return false
        this.configs.agent_settings[role].baseUrl = preset.baseUrl
        return true
      } catch (ignored) { return false } finally { this.endDiagnostic(operation) }
    },
    beginDiagnostic: function (role, kind) {
      let operation = { role: role, kind: kind, epoch: ++this.diagnosticEpoch,
        operationId: 'agent-' + Date.now() + '-' + this.diagnosticEpoch + '-' + role,
        sourceToken: this.diagnosticRoles[role].sourceToken, snapshot: this.roleSnapshot(role), sent: false, cancelled: false }
      this.diagnosticOperation = operation
      this.diagnosticBusy = true
      return operation
    },
    diagnosticMatches: function (operation) {
      return !this.disposed && !operation.cancelled && this.diagnosticOperation === operation &&
        this.diagnosticEpoch === operation.epoch && this.diagnosticRoles[operation.role].sourceToken === operation.sourceToken &&
        this.roleSnapshot(operation.role) === operation.snapshot
    },
    endDiagnostic: function (operation) {
      if (this.diagnosticOperation !== operation) return
      this.diagnosticOperation = null
      this.diagnosticBusy = false
    },
    diagnosticConfirm: function (operation, title, message) {
      return new Promise((resolve, reject) => {
        let done = false
        let finish = ok => {
          if (done) return
          done = true
          operation.abortConfirmation = null
          if (ok) resolve(true); else reject(new Error('AGENT_CONFIRM_CANCELLED'))
        }
        operation.abortConfirmation = () => { finish(false); vant.Dialog.close() }
        try {
          vant.Dialog.confirm({ title: title, message: message, closeOnPopstate: false,
            getContainer: () => this.$el }).then(() => finish(true), () => finish(false))
        } catch (ignored) { finish(false) }
      })
    },
    diagnosticRequest: function (operation, payload) {
      return new Promise((resolve, reject) => {
        let done = false, timer
        let finish = (value, failed) => {
          if (done) return
          done = true
          clearTimeout(timer)
          operation.abortWait = null
          if (failed) reject(new Error('AGENT_WAIT_UNKNOWN')); else resolve(value)
        }
        operation.abortWait = () => finish(null, true)
        timer = setTimeout(() => {
          if (this.diagnosticOperation !== operation) return
          try { $app.invoke('cancelAgentModelDiagnostic', { operationId: operation.operationId, role: operation.role }) } catch (ignored) {}
          finish(null, true)
        }, (Math.min(payload.config.timeoutSeconds, 30) + 10) * 1000)
        operation.sent = true
        try {
          $app.invoke(operation.kind === 'models' ? 'listAgentModelModels' : 'testAgentModelConfig', payload, response => finish(response, false))
        } catch (ignored) { finish(null, true) }
      })
    },
    cancelDiagnostic: function () {
      let operation = this.diagnosticOperation
      if (!operation) return
      operation.cancelled = true
      this.diagnosticEpoch++
      this.diagnosticRoles[operation.role].message = '正在取消；远端仍可能处理或计费'
      if (operation.abortConfirmation) operation.abortConfirmation()
      if (operation.sent) {
        try { $app.invoke('cancelAgentModelDiagnostic', { operationId: operation.operationId, role: operation.role }) } catch (ignored) {}
      } else this.endDiagnostic(operation)
    },
    diagnose: async function (role, kind) {
      if (this.loading || this.leaveDialog || this.diagnosticBusy || this.saving || this.uncertain || !this.loaded || this.disposed ||
        !this.diagnosticRoles[role].sourceToken) return false
      let operation = this.beginDiagnostic(role, kind), state = this.diagnosticRoles[role]
      state.resultSnapshot = ''
      try {
        let config = this.roleConfig(role)
        let clear = this[role === 'brain' ? 'clearBrainKey' : 'clearVisionKey']
        let key = this[role + 'Key']
        if (clear || (kind === 'test' && !config.model.trim())) { state.message = '请配置 Key 和模型；清除 Key 时不能诊断'; return false }
        let payload = { operationId: operation.operationId, role: role, sourceToken: operation.sourceToken,
          config: config, apiKeyAction: key ? 'replace' : 'keep', credentialConfirmed: false, allowHttp: false }
        if (key) {
          await this.diagnosticConfirm(operation, '确认当前角色新 Key', '仅本次向 ' + config.provider + ' / ' + config.baseUrl + ' 发送当前新 Key；不会保存。')
          if (!this.diagnosticMatches(operation)) return false
          payload.apiKey = key
          payload.credentialConfirmed = true
        }
        if (/^http:\/\//.test(config.baseUrl)) {
          await this.diagnosticConfirm(operation, 'HTTP 明文风险', '本次诊断会明文发送凭据和固定测试内容，仍可能计费。')
          if (!this.diagnosticMatches(operation)) return false
          payload.allowHttp = true
        }
        if (!this.diagnosticMatches(operation)) return false
        state.message = '诊断中（最多30秒），不会保存；取消不保证不计费'
        let response = await this.diagnosticRequest(operation, payload)
        if (!this.diagnosticMatches(operation)) {
          if (!this.disposed && this.diagnosticOperation === operation) state.message = operation.cancelled ? '诊断已取消；远端仍可能计费' : '配置已变化，请重新测试'
          return false
        }
        let data = response && response.success ? response.data : null
        if (!data) {
          let error = response && response.error
          // 仅展示本页固定状态，不信任任意异常正文。
          let codes = { AGENT_DIAGNOSTIC_SOURCE_STALE: '配置来源已变化，请重新加载', AGENT_DIAGNOSTIC_KEY_SCOPE: '旧 Key 不属于当前目标，请输入新 Key',
            AGENT_MODELS_UNSUPPORTED: '服务不支持 models，可手填模型 ID', AGENT_AUTH_FAILED: '认证失败，请检查当前角色 Key',
            AGENT_RATE_LIMITED: '服务限流，请稍后重试', AGENT_TIMEOUT: '诊断超时', AGENT_CANCELLED: '诊断已取消；远端仍可能计费',
            AGENT_DIAGNOSTIC_BUSY: '原生上一项诊断尚未结束，请稍后重试', AGENT_RESPONSE_INVALID: '未获得有效非空回复',
            AGENT_MODEL_UNAVAILABLE: '模型不可用，请检查模型 ID 或权限', AGENT_CONFIG_INVALID: '配置无效，请检查参数、地址和 Key' }
          state.message = error && error.operationId === operation.operationId && error.role === role && codes[error.code] || '诊断失败，可检查配置或手填模型'
          if (error && error.code === 'AGENT_DIAGNOSTIC_SOURCE_STALE') state.sourceToken = ''
          return false
        }
        if (data.operationId !== operation.operationId || data.role !== role || data.kind !== kind ||
          typeof data.elapsedMs !== 'number' || !isFinite(data.elapsedMs) || data.elapsedMs < 0 ||
          (kind === 'test' ? data.valid !== true : !Array.isArray(data.models) || data.models.length > 500 ||
            data.models.some(id => typeof id !== 'string' || !id.trim() || id.length > 256 || /[\x00-\x1f\x7f]/.test(id) || (key && id.indexOf(key) >= 0)))) {
          state.message = '诊断响应无效'; return false
        }
        if (kind === 'models') { state.models = data.models; state.signature = this.modelTargetSignature(role) }
        state.resultSnapshot = operation.snapshot
        state.message = (kind === 'test' ? '已获得有效非空回复' : data.models.length ? '模型列表已加载，不保证推理可用' : '模型列表为空，可手填模型 ID') + '（' + Math.floor(data.elapsedMs) + 'ms；未保存）'
        return true
      } catch (ignored) {
        if (!this.disposed && this.diagnosticOperation === operation) state.message = operation.sent ? '原生结束状态未确认，请稍后重试或重载' : '确认取消或配置无效，未发送诊断'
        return false
      } finally { this.endDiagnostic(operation) }
    },
    selectModel: function (role, id) {
      let state = this.diagnosticRoles[role]
      if (this.disposed || this.saving || this.diagnosticBusy || state.signature !== this.modelTargetSignature(role) || state.models.indexOf(id) < 0) return false
      this.configs.agent_settings[role].model = id
      return true
    },

    snapshot: function () {
      return JSON.stringify({ settings: this.configs.agent_settings, brainOptionsText: this.brainOptionsText,
        visionOptionsText: this.visionOptionsText, brainKey: this.brainKey, visionKey: this.visionKey,
        clearBrainKey: this.clearBrainKey, clearVisionKey: this.clearVisionKey })
    },
    restoreSavedDraft: function () {
      let saved = JSON.parse(this.baseline)
      this.configs.agent_settings = saved.settings
      ;['brainOptionsText', 'visionOptionsText', 'brainKey', 'visionKey', 'clearBrainKey', 'clearVisionKey'].forEach(key => { this[key] = saved[key] })
    },
    loadConfigs: function () {
      if (this.diagnosticBusy || this.loading || this.saving) return
      if (this.dirty && !this.uncertain) {
        return this.confirmLeave().then(ok => { if (ok) this.loadConfigs() })
      }
      this.loading = true
      let snapshot = this.snapshot()
      let done = false
      let timer = setTimeout(() => { done = true; if (!this.disposed) { this.loading = false; this.saveError = '加载超时，草稿保留，请重试' } }, 10000)
      try {
        $app.invoke('loadConfigs', {}, config => {
          if (done || this.disposed) return
          done = true; clearTimeout(timer); this.loading = false
          // 未知写入后的读取只核验状态，不丢弃仍在编辑的草稿。
          if (this.uncertain) {
            this.saveError = '已读取保存状态；为避免重复提交未知写入，请退出后重新打开核对'
            return
          }
          if (this.snapshot() !== snapshot) {
            this.saveError = '读取期间有新编辑，草稿已保留；请处理草稿后重新加载'
            return
          }
          this.onConfigLoad(config || {})
        })
      } catch (error) { clearTimeout(timer); this.loading = false; this.saveError = '加载失败，请重试' }
    },
    onConfigLoad: function (config) {
      this.loaded = !config.agentSettingsLoadError && !!config.agent_settings
      this.saveError = this.loaded ? '' : 'Agent 配置加载失败，请重新加载后再保存'
      if (!this.loaded) return
      this.configs.agent_settings = JSON.parse(JSON.stringify(config.agent_settings))
      this.brainOptionsText = JSON.stringify(this.configs.agent_settings.brain.providerOptions, null, 2)
      this.visionOptionsText = JSON.stringify(this.configs.agent_settings.vision.providerOptions, null, 2)
      this.brainKey = this.visionKey = ''
      this.clearBrainKey = this.clearVisionKey = false
      this.baseline = this.snapshot()
      this.refreshModelMetadata(JSON.parse(JSON.stringify(this.configs.agent_settings)))
    },
    strictNumber: function (value, field, minimum, maximum, integer) {
      if (typeof value !== 'number' &&
        (typeof value !== 'string' || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value.trim()))) {
        throw new Error(field + '必须是有效数字')
      }
      let number = Number(value)
      if (!isFinite(number) || number < minimum || number > maximum ||
        (integer && Math.floor(number) !== number)) throw new Error(field + '数值范围错误')
      return number
    },
    parseOptions: function (text, field) {
      let value
      try { value = JSON.parse(text) } catch (error) { throw new Error(field + '必须是 JSON 对象') }
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(field + '必须是 JSON 对象')
      return value
    },
    buildSettings: function () {
      let settings = JSON.parse(JSON.stringify(this.configs.agent_settings))
      settings.runtime.maxRounds = this.strictNumber(settings.runtime.maxRounds, '最大轮数', 1, 9007199254740991, true)
      ;['maxTokens', 'timeoutSeconds', 'contextTokens'].forEach(field => {
        settings.brain[field] = this.strictNumber(settings.brain[field], '大脑 ' + field, 1, 9007199254740991, true)
      })
      settings.brain.temperature = this.strictNumber(settings.brain.temperature, 'Temperature', 0, 2, false)
      settings.vision.timeoutSeconds = this.strictNumber(settings.vision.timeoutSeconds, '视觉超时', 1, 9007199254740991, true)
      settings.brain.providerOptions = this.parseOptions(this.brainOptionsText, '大脑扩展参数')
      settings.vision.providerOptions = this.parseOptions(this.visionOptionsText, '视觉扩展参数')
      // 空白输入表示未编辑；只有显式清除才发送空串。加载结果从不包含已有密钥。
      delete settings.brain.apiKey
      delete settings.vision.apiKey
      if (this.clearBrainKey) settings.brain.apiKey = ''
      else if (this.brainKey) settings.brain.apiKey = this.brainKey
      if (this.clearVisionKey) settings.vision.apiKey = ''
      else if (this.visionKey) settings.vision.apiKey = this.visionKey
      return settings
    },
    doSaveConfigs: function () { return this.save() },
    save: function () {
      if (this.disposed || this.diagnosticBusy || !this.loaded || this.loading || this.saving || this.uncertain) return Promise.resolve(false)
      let settings
      try { settings = this.buildSettings() } catch (error) {
        this.saveError = error.message
        return Promise.resolve(false)
      }
      let submitted = this.snapshot()
      let saved = JSON.parse(submitted)
      // 来源和保存基线使用实际提交的解析结果，不使用尚未同步的 options 草稿对象。
      saved.settings = JSON.parse(JSON.stringify(settings))
      delete saved.settings.brain.apiKey
      delete saved.settings.vision.apiKey
      saved.brainKey = saved.visionKey = ''
      saved.clearBrainKey = saved.clearVisionKey = false
      this.saving = true
      this.saveError = ''
      return new Promise(resolve => {
        let done = false
        let finish = (result, unknown) => {
          if (done) return
          done = true; clearTimeout(timer); this.saving = false
          if (this.disposed) return resolve(false)
          this.uncertain = !!unknown
          let ok = !!(result && result.success === true)
          this.saveError = ok ? '' : unknown ? '保存结果未知，请读取核对；禁止重复保存' : 'Agent 配置保存失败，草稿保留'
          if (ok) {
            this.invalidateSources()
            this.refreshModelMetadata(saved.settings)
            this.baseline = JSON.stringify(saved)
            if (this.snapshot() === submitted) this.restoreSavedDraft()
            else {
              // options 文本是编辑源；仅同步已保存的内部对象，不回写并发文本或其他字段。
              ;['brain', 'vision'].forEach(role => {
                this.configs.agent_settings[role].providerOptions = JSON.parse(JSON.stringify(saved.settings[role].providerOptions))
              })
              // 已提交的密钥不能因其他字段继续编辑而再次附到新服务目标。
              let previous = JSON.parse(submitted)
              ;['brainKey', 'visionKey', 'clearBrainKey', 'clearVisionKey'].forEach(key => {
                if (this[key] === previous[key]) this[key] = saved[key]
              })
            }
          }
          resolve(ok)
        }
        let timer = setTimeout(() => finish(null, true), 10000)
        try { $app.invoke('saveConfigs', { agent_settings: settings }, result => finish(result, false)) }
        catch (error) { finish(null, true) }
      })
    }
  },
  template: `<div class="agent-config-page">
    <van-loading v-if="loading">正在加载配置</van-loading>
    <van-button :loading="saving" :disabled="!loaded || loading || uncertain || diagnosticBusy" @click="save">保存 Agent 配置</van-button>
    <van-button :disabled="saving || loading || diagnosticBusy" @click="loadConfigs">重新加载</van-button>
    <config-leave-dialog :value="leaveDialog" :saving="saving" @save="saveAndLeave" @discard="discardAndLeave" @cancel="cancelLeave"/>
    <van-notice-bar v-if="saveError" :text="saveError" />
    <section class="agent-config-group">
    <van-divider content-position="left">Agent 基础配置</van-divider>
    <switch-cell data-config-anchor="cfg-agent-enabled" title="启用Agent自动化" v-model="configs.agent_settings.enabled" />
    <van-field data-config-anchor="cfg-agent-maxRounds" label="最大执行轮数" v-model="configs.agent_settings.runtime.maxRounds" type="number" />
    <switch-cell data-config-anchor="cfg-agent-ocr" title="观测时启用OCR" v-model="configs.agent_settings.observe.ocr" />
    <switch-cell data-config-anchor="cfg-agent-accessibility" title="观测时启用无障碍" v-model="configs.agent_settings.observe.accessibility" />
    <switch-cell data-config-anchor="cfg-agent-observeVision" title="观测时启用视觉识别" v-model="configs.agent_settings.observe.vision" />
    <tip-block>诊断只使用当前角色草稿，不会保存或启动 Agent。短测最多30秒、无重试，可能计费；视觉仅发送固定64×64测试图，不读取屏幕。更改服务商、地址或模型后保存不会继承旧 Key。</tip-block>
    </section><section class="agent-config-group">
    <van-divider content-position="left">大脑 LLM 配置</van-divider>
    <switch-cell data-config-anchor="cfg-agent-brain-enabled" title="启用大脑LLM" v-model="configs.agent_settings.brain.enabled" />
    <van-cell data-config-anchor="cfg-agent-brain-preset" title="大脑服务商预设" :value="brainSelectedPresetLabel" is-link @click="openPresetSheet('brain')" />
    <van-field v-show="brainSelectedPreset === 'custom'" data-config-anchor="cfg-agent-brain-provider" label="大脑模型服务商" v-model="configs.agent_settings.brain.provider" placeholder="openai_compatible / 自定义标识" @input="onProviderInput('brain', $event)" />
    <van-field data-config-anchor="cfg-agent-brain-baseUrl" label="大脑API Base URL" v-model="configs.agent_settings.brain.baseUrl" />
    <van-field data-config-anchor="cfg-agent-brain-apiKey" label="大脑API Key" v-model="brainKey" type="password" placeholder="留空保留；变更服务目标需重新输入" :disabled="clearBrainKey" />
    <switch-cell data-config-anchor="cfg-agent-brain-clearKey" title="清除大脑密钥" v-model="clearBrainKey" />
    <van-field data-config-anchor="cfg-agent-brain-model" label="大脑模型名称" v-model="configs.agent_settings.brain.model" />
    <div class="agent-model-actions">
      <van-button data-config-anchor="cfg-agent-brain-models" :disabled="diagnosticBusy || saving || !diagnosticRoles.brain.sourceToken" @click="diagnose('brain', 'models')">加载模型列表</van-button>
      <van-button data-config-anchor="cfg-agent-brain-test" :disabled="diagnosticBusy || saving || !diagnosticRoles.brain.sourceToken" @click="diagnose('brain', 'test')">简短测试</van-button>
      <van-button data-config-anchor="cfg-agent-brain-cancel" :disabled="!diagnosticBusy || !diagnosticOperation || diagnosticOperation.role !== 'brain'" @click="cancelDiagnostic">取消诊断</van-button>
    </div>
    <p class="agent-model-status" role="status">{{diagnosticMessage('brain')}}</p>
    <div class="agent-model-list" v-if="diagnosticRoles.brain.signature && diagnosticRoles.brain.signature === modelTargetSignature('brain')">
      <van-button v-for="id in diagnosticRoles.brain.models" :key="id" :disabled="diagnosticBusy || saving" @click="selectModel('brain', id)">{{id}}</van-button>
      <van-button :disabled="diagnosticBusy" @click="diagnosticRoles.brain.signature = ''">关闭列表</van-button>
    </div>

    <van-field data-config-anchor="cfg-agent-brain-timeoutSeconds" label="大脑请求超时" v-model="configs.agent_settings.brain.timeoutSeconds" type="number" />
    <van-field data-config-anchor="cfg-agent-brain-temperature" label="Temperature" v-model="configs.agent_settings.brain.temperature" type="number" />
    <van-field data-config-anchor="cfg-agent-brain-maxTokens" label="Max Tokens" v-model="configs.agent_settings.brain.maxTokens" type="number" />
    <van-field data-config-anchor="cfg-agent-brain-contextTokens" label="上下文Token预算" v-model="configs.agent_settings.brain.contextTokens" type="number" />
    <van-field data-config-anchor="cfg-agent-brain-providerOptions" label="大脑扩展参数 JSON" v-model="brainOptionsText" type="textarea" autosize />
    </section><section class="agent-config-group">
    <van-divider content-position="left">视觉模型配置</van-divider>
    <switch-cell data-config-anchor="cfg-agent-vision-enabled" title="启用视觉模型" v-model="configs.agent_settings.vision.enabled" />
    <van-cell data-config-anchor="cfg-agent-vision-preset" title="视觉服务商预设" :value="visionSelectedPresetLabel" is-link @click="openPresetSheet('vision')" />
    <van-field v-show="visionSelectedPreset === 'custom'" data-config-anchor="cfg-agent-vision-provider" label="视觉模型服务商" v-model="configs.agent_settings.vision.provider" placeholder="openai_compatible / 自定义标识" @input="onProviderInput('vision', $event)" />
    <van-field data-config-anchor="cfg-agent-vision-baseUrl" label="视觉API Base URL" v-model="configs.agent_settings.vision.baseUrl" />
    <van-field data-config-anchor="cfg-agent-vision-model" label="视觉模型名称" v-model="configs.agent_settings.vision.model" />
    <div class="agent-model-actions">
      <van-button data-config-anchor="cfg-agent-vision-models" :disabled="diagnosticBusy || saving || !diagnosticRoles.vision.sourceToken" @click="diagnose('vision', 'models')">加载模型列表</van-button>
      <van-button data-config-anchor="cfg-agent-vision-test" :disabled="diagnosticBusy || saving || !diagnosticRoles.vision.sourceToken" @click="diagnose('vision', 'test')">简短测试</van-button>
      <van-button data-config-anchor="cfg-agent-vision-cancel" :disabled="!diagnosticBusy || !diagnosticOperation || diagnosticOperation.role !== 'vision'" @click="cancelDiagnostic">取消诊断</van-button>
    </div>
    <p class="agent-model-status" role="status">{{diagnosticMessage('vision')}}</p>
    <div class="agent-model-list" v-if="diagnosticRoles.vision.signature && diagnosticRoles.vision.signature === modelTargetSignature('vision')">
      <van-button v-for="id in diagnosticRoles.vision.models" :key="id" :disabled="diagnosticBusy || saving" @click="selectModel('vision', id)">{{id}}</van-button>
      <van-button :disabled="diagnosticBusy" @click="diagnosticRoles.vision.signature = ''">关闭列表</van-button>
    </div>

    <van-field data-config-anchor="cfg-agent-vision-apiKey" label="视觉API Key" v-model="visionKey" type="password" placeholder="留空保留；变更服务目标需重新输入" :disabled="clearVisionKey" />
    <switch-cell data-config-anchor="cfg-agent-vision-clearKey" title="清除视觉密钥" v-model="clearVisionKey" />
    <van-field data-config-anchor="cfg-agent-vision-timeoutSeconds" label="视觉请求超时" v-model="configs.agent_settings.vision.timeoutSeconds" type="number" />
    <van-field data-config-anchor="cfg-agent-vision-providerOptions" label="视觉扩展参数 JSON" v-model="visionOptionsText" type="textarea" autosize />
    </section>
    <van-action-sheet
      v-model="showPresetSheet"
      :actions="activePresetSheetActions"
      cancel-text="取消"
      close-on-click-action
      @select="onPresetSelect"
    />
    </div>`
}
