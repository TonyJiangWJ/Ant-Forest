let AIServiceConfig = {
  // 使用显式保存，不继承通用配置页销毁时自动保存、清空非法字段的行为。
  // 草稿与已保存基线分开，校验失败或取消时保留用户输入。
  mixins: [mixin_methods],
  data: function () {
    return {
      draft: {},
      baseline: '',
      original: {},
      metadata: null,
      revision: 0,
      ready: false,
      hasApiKey: false,
      secretAction: 'keep',
      secretInput: '',
      revealedKey: '',
      showSecret: false,
      saving: false,
      loading: false,
      uncertain: false,
      error: '',
      fieldErrors: {},
      leaveDialog: false,
      leaveResolve: null,
      disposed: false,
      loadToken: 0,
      revealToken: 0,
      diagnosticBusy: false,
      diagnosticKind: '',
      diagnosticOperation: null,
      diagnosticSequence: 0,
      diagnosticPrefix: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10),
      diagnosticEpoch: 0,
      diagnosticMessage: '',
      diagnosticSnapshot: '',
      diagnosticRevision: -1,
      models: [],
      modelsSignature: '',
      modelsExpanded: false,
      showPresetSheet: false
    }
  },
  computed: {
    modelsCurrent: function () {
      return this.modelsSignature === this.modelTargetSignature()
    },
    presetOptions: function () {
      let labels = { deepseek: 'DeepSeek', kimi: 'Kimi (Moonshot)', mimo: 'MiMo', chatgml: '智谱 ChatGLM', custom: '自定义' }
      let presets = this.metadata && Array.isArray(this.metadata.presets) ? this.metadata.presets : []
      let options = presets.filter(function (preset) {
        return preset && preset.provider && preset.provider !== 'custom'
      }).map(function (preset) {
        return { text: labels[preset.provider] || preset.provider, name: labels[preset.provider] || preset.provider, value: preset.provider, subname: preset.baseUrl || '' }
      })
      options.push({ text: '自定义', name: '自定义', value: 'custom', subname: '手动填写兼容服务地址' })
      return options
    },
    selectedPreset: function () {
      let preset = this.metadata ? this.findPreset(this.draft.provider || '') : null
      return preset && preset.provider !== 'custom' ? preset.provider : 'custom'
    },
    selectedPresetLabel: function () {
      let current = this.selectedPreset
      let matched = this.presetOptions.filter(function (item) { return item.value === current })[0]
      return matched ? matched.text : '自定义'
    },
    isCustomProvider: function () {
      return this.selectedPreset === 'custom'
    },
    diagnosticStatus: function () {
      if (this.diagnosticSnapshot && (this.diagnosticSnapshot !== this.snapshot() || this.diagnosticRevision !== this.revision)) {
        return '配置已变化，请重新验证'
      }
      return this.diagnosticMessage
    },

    dirty: function () {
      return !!this.baseline && this.snapshot() !== this.baseline
    },
    endpoint: function () {
      return this.draft.baseUrl ? this.draft.baseUrl.replace(/\/+$/, '') + '/chat/completions' : '尚未配置'
    }
  },
  methods: {
    modelTargetSignature: function () {
      return JSON.stringify([this.draft.provider, this.draft.protocol, this.draft.baseUrl,
        this.draft.authMode, this.secretAction, this.secretInput, this.revision])
    },
    selectModel: function (id) {
      if (this.disposed || this.diagnosticBusy || this.loading || this.saving || !this.modelsCurrent || this.models.indexOf(id) < 0) return
      this.draft.model = id
    },
    diagnosticMatches: function (operation) {
      return !this.disposed && this.diagnosticOperation === operation &&
        operation.epoch === this.diagnosticEpoch && operation.snapshot === this.snapshot() && operation.revision === this.revision
    },
    cancelDiagnostic: function () {
      let operation = this.diagnosticOperation
      if (!operation || operation.cancelled) return
      operation.cancelled = true
      this.diagnosticEpoch++
      this.diagnosticMessage = '取消中；服务端仍可能处理或计费'
      // 取消确认等待可立即释放；已发送则等待原请求终态，不能把取消回执当完成。
      if (!operation.sent) {
        if (operation.abortConfirmation) operation.abortConfirmation()
        this.diagnosticOperation = null
        this.diagnosticBusy = false
        this.diagnosticMessage = '诊断已取消'
        return
      }
      try { $app.invoke('cancelAIRequestDiagnostic', { operationId: operation.id }, function () {}) } catch (ignoredCancel) {}
    },
    diagnosticConfirm: function (operation, options) {
      return new Promise(function (resolve, reject) {
        let done = false
        function finish(ok) {
          if (done) return
          done = true
          operation.abortConfirmation = null
          if (ok) resolve()
          else reject({ code: 'DIAGNOSTIC_CONFIRM_CANCELLED' })
        }
        operation.abortConfirmation = function () {
          finish(false)
          vant.Dialog.close()
        }
        vant.Dialog.confirm(options).then(function () { finish(true) }, function () { finish(false) })
      })
    },
    diagnosticRequest: function (operation, payload) {
      let self = this
      let seconds = Number(payload.config.timeoutSeconds)
      if (!isFinite(seconds) || seconds < 5 || seconds > 300 || Math.floor(seconds) !== seconds) seconds = this.metadata.defaults.timeoutSeconds
      return new Promise(function (resolve, reject) {
        let done = false
        function finish(response) {
          if (done) return
          done = true
          clearTimeout(operation.timer)
          operation.timer = null
          if (response && response.success) resolve(response.data)
          else reject(response && response.error || { message: '诊断响应无效' })
        }
        operation.abortWait = function () { finish({ success: false, error: { code: 'PAGE_DISPOSED' } }) }
        operation.timer = setTimeout(function () {
          if (done) return
          self.cancelDiagnostic()
          finish({ success: false, error: { code: 'DIAGNOSTIC_WATCHDOG', message: '等待超时，原生结束状态未确认；服务端仍可能计费' } })
        }, seconds * 1000 + 10000)
        operation.sent = true
        try {
          $app.invoke(operation.kind === 'models' ? 'listAIRequestModels' : 'testAIRequestConfig', payload, finish)
        } catch (ignoredInvoke) { finish({ success: false, error: { message: '原生诊断不可用' } }) }
      })
    },
    diagnose: function (kind) {
      if (this.disposed || this.diagnosticBusy || this.saving || this.loading || this.uncertain || !this.metadata || this.leaveDialog || ['models', 'test'].indexOf(kind) < 0) return Promise.resolve(false)
      let self = this
      let operation = {
        id: this.diagnosticPrefix + '-' + (++this.diagnosticSequence), kind: kind,
        epoch: ++this.diagnosticEpoch, snapshot: this.snapshot(), revision: this.revision,
        sent: false, cancelled: false, timer: null
      }
      let payload = {
        operationId: operation.id, expectedRevision: this.revision,
        config: JSON.parse(JSON.stringify(this.draft)), apiKeyAction: this.secretAction,
        apiKey: this.secretAction === 'replace' ? this.secretInput : undefined, credentialConfirmed: false
      }
      if (payload.apiKeyAction === 'clear' || (kind === 'test' && !payload.config.model.trim())) {
        this.diagnosticMessage = payload.apiKeyAction === 'clear' ? '清除 Key 表示停用，不能执行诊断' : '请先填写模型 ID'
        this.diagnosticSnapshot = ''
        return Promise.resolve(false)
      }
      this.diagnosticOperation = operation
      this.diagnosticBusy = true
      this.diagnosticKind = kind
      this.diagnosticMessage = '等待确认 / 准备诊断'
      this.diagnosticSnapshot = operation.snapshot
      this.diagnosticRevision = operation.revision
      this.revealToken++
      this.revealedKey = ''
      this.showSecret = false
      let changed = ['provider', 'baseUrl', 'authMode'].some(function (field) { return self.original[field] !== payload.config[field] })
      let confirm = (payload.apiKeyAction === 'replace' || (this.hasApiKey && changed))
        ? this.diagnosticConfirm(operation, { title: '确认凭据归属', message: '旧地址：' + (this.original.baseUrl || '未配置') + '\n新地址：' + payload.config.baseUrl + '\n确认本次 Key 属于新服务并允许向此地址发送？' })
        : Promise.resolve()
      return confirm.then(function () {
        if (!self.diagnosticMatches(operation)) throw { code: 'DIAGNOSTIC_STALE' }
        payload.credentialConfirmed = true
        if (/^http:\/\//.test(payload.config.baseUrl.trim())) {
          return self.diagnosticConfirm(operation, { title: 'HTTP 明文风险', message: '本次诊断的 API Key 与输入将明文传输，确认仅在可信环境使用？' }).then(function () { payload.config.allowHttp = true })
        }
      }).then(function () {
        if (!self.diagnosticMatches(operation)) throw { code: 'DIAGNOSTIC_STALE' }
        self.diagnosticMessage = kind === 'models' ? '正在加载模型…' : '正在执行简短推理验证…'
        return self.diagnosticRequest(operation, payload)
      }).then(function (data) {
        if (!self.diagnosticMatches(operation)) return false
        if (!data || data.operationId !== operation.id || data.kind !== kind ||
          typeof data.elapsedMs !== 'number' || !isFinite(data.elapsedMs) || data.elapsedMs < 0 ||
          (kind === 'test' && data.valid !== true)) throw { message: '诊断响应无效' }
        if (kind === 'models') {
          if (!Array.isArray(data.models) || data.models.some(function (id) { return typeof id !== 'string' })) throw { message: '模型列表响应无效' }
          self.models = data.models
          self.modelsSignature = self.modelTargetSignature()
          self.modelsExpanded = true
          self.diagnosticMessage = data.models.length ? '模型列表已加载；不代表推理可用' : '服务返回空模型列表，可手填 ID'
        } else self.diagnosticMessage = '验证成功：已返回有效非空文本'
        self.diagnosticMessage += '（耗时 ' + data.elapsedMs + ' ms）'
        return true
      }).catch(function (error) {
        if (self.disposed || self.diagnosticOperation !== operation) return false
        if (error && error.code === 'DIAGNOSTIC_WATCHDOG') self.diagnosticMessage = error.message
        else if (operation.cancelled) self.diagnosticMessage = '诊断已取消；服务端仍可能处理或计费'
        else if (self.diagnosticMatches(operation)) {
          self.diagnosticMessage = (error && error.message || '确认已取消，未发送诊断') +
            (error && typeof error.httpStatus === 'number' ? '（HTTP ' + error.httpStatus + '）' : '') +
            (error && typeof error.elapsedMs === 'number' ? '（耗时 ' + error.elapsedMs + ' ms）' : '')
        }
        return false
      }).then(function (ok) {
        if (!self.disposed && self.diagnosticOperation === operation) {
          if (operation.cancelled && self.diagnosticMessage.indexOf('取消中') === 0) self.diagnosticMessage = '诊断已取消；服务端仍可能处理或计费'
          self.diagnosticBusy = false
          self.diagnosticOperation = null
        }
        return ok
      })
    },

    snapshot: function () {
      return JSON.stringify({ config: this.draft, action: this.secretAction, key: this.secretInput })
    },
    request: function (name, payload) {
      return new Promise(function (resolve, reject) {
        let aiCallbackDone = false
        let aiCallbackTimeout = setTimeout(function () {
          aiCallbackDone = true
          reject({
            code: 'BRIDGE_TIMEOUT',
            message: '原生响应超时，请重新加载确认保存状态；不要重复保存'
          })
        }, 10000)
        try { $app.invoke(
          name,
          payload || {},
          function (response) {
            if (aiCallbackDone) {
              return
            }
            aiCallbackDone = true
            clearTimeout(aiCallbackTimeout)
            if (response && response.success) {
              resolve(response.data)
            } else {
              reject(response && response.error || { message: 'AI 配置操作失败' })
            }
          }) } catch (error) {
          aiCallbackDone = true
          clearTimeout(aiCallbackTimeout)
          reject({ code: name === 'saveAIRequestConfig' ? 'BRIDGE_TIMEOUT' : 'BRIDGE_ERROR', message: '原生调用失败，请重新加载核对' })
        }
      })
    },
    editable: function (config) {
      let aiUiDraft = {}
      this.metadata.editableFields.forEach(function (field) {
        aiUiDraft[field] = config[field]
      })
      return aiUiDraft
    },
    accept: function (data) {
      this.metadata = data.metadata
      this.original = data.config
      this.revision = data.revision
      this.ready = data.ready
      this.hasApiKey = data.hasApiKey
      this.draft = this.editable(data.config)
      this.secretInput = ''
      this.revealedKey = ''
      this.showSecret = false
      this.secretAction = 'keep'
      this.baseline = this.snapshot()
    },
    load: function () {
      if (this.diagnosticBusy || this.loading || this.saving) return Promise.resolve(false)
      let self = this
      let snapshot = this.snapshot()
      let wasUncertain = this.uncertain
      this.loading = true
      return this.request('loadAIRequestConfig').then(function (data) {
        if (self.disposed) {
          return
        }
        if (self.snapshot() !== snapshot || (wasUncertain && self.dirty)) {
          self.metadata = data.metadata
          self.original = data.config
          self.revision = data.revision
          self.ready = data.ready
          self.hasApiKey = data.hasApiKey
          self.baseline = JSON.stringify({ config: self.editable(data.config), action: 'keep', key: '' })
        } else self.accept(data)
        self.error = ''
        self.uncertain = false
        self.fieldErrors = {}
      }).catch(function (error) {
        self.error = error.message || '加载失败'
      }).then(function () {
        self.loading = false
      })
    },
    reload: function () {
      if (this.diagnosticBusy || this.saving || this.loading) return Promise.resolve(false)
      let self = this
      if (!this.dirty) {
        return this.load()
      }
      return vant.Dialog.confirm({ title: '重新加载', message: '将放弃当前草稿并读取已保存配置，是否继续？' }).then(function () {
        return self.load()
      }).catch(function () {})
    },
    findPreset: function (provider) {
      let aiProviderName = provider.trim().toLowerCase()
      return this.metadata.presets.filter(function (preset) {
        return preset.provider === aiProviderName || (preset.aliases || []).indexOf(aiProviderName) >= 0
      })[0]
    },
    onProviderInput: function (provider) {
      if (this.disposed || this.diagnosticBusy || this.saving || this.loading || !this.metadata || this.draft.baseUrl.trim()) return
      // 只响应用户输入，不在加载、放弃草稿或单独清空地址时补全。
      let aiPreset = this.findPreset(provider)
      if (aiPreset && aiPreset.baseUrl) this.draft.baseUrl = aiPreset.baseUrl
    },
    openPresetSheet: function () {
      if (this.disposed || this.diagnosticBusy || this.saving || this.loading || !this.metadata) return
      this.showPresetSheet = true
    },
    onPresetSelect: function (action) {
      this.showPresetSheet = false
      if (action && action.value) this.onPresetChange(action.value)
    },
    onPresetChange: function (value) {
      if (this.disposed || this.diagnosticBusy || this.saving || this.loading || !this.metadata) return
      this.revealToken++
      this.revealedKey = ''
      this.showSecret = false
      if (value === 'custom') {
        let currentPreset = this.findPreset(this.draft.provider || '')
        if (currentPreset && currentPreset.provider !== 'custom') {
          this.draft.provider = 'custom'
          if (this.draft.baseUrl === currentPreset.baseUrl) this.draft.baseUrl = ''
        }
        return
      }
      let nextPreset = this.findPreset(value)
      if (!nextPreset) return
      let prevPreset = this.findPreset(this.draft.provider || '')
      let currentUrl = String(this.draft.baseUrl || '').trim()
      let isDefaultOrEmpty = !currentUrl || (prevPreset && prevPreset.baseUrl && currentUrl === prevPreset.baseUrl)
      this.draft.provider = nextPreset.provider
      if (isDefaultOrEmpty) {
        this.draft.baseUrl = nextPreset.baseUrl
      }
      if (!String(this.draft.model || '').trim() && nextPreset.model) {
        this.draft.model = nextPreset.model
      }
    },
    choosePreset: function () {
      if (this.disposed || this.diagnosticBusy || this.saving || this.loading || !this.metadata) return
      let self = this
      let operation = { epoch: ++this.diagnosticEpoch, snapshot: this.snapshot(), revision: this.revision, sent: false, cancelled: false }
      this.diagnosticOperation = operation
      this.diagnosticBusy = true
      return this.diagnosticConfirm(operation, {
        title: '应用预设',
        message: '仅修改当前草稿地址；保留手填模型和 Key，不会自动保存。'
      }).then(function () {
        if (!self.diagnosticMatches(operation)) return
        self.revealToken++
        let aiPreset = self.findPreset(self.draft.provider)
        if (!aiPreset) {
          self.error = '自定义提供商请直接填写地址和模型'
          return
        }
        self.draft.baseUrl = aiPreset.baseUrl
        if (!self.draft.model.trim()) self.draft.model = aiPreset.model
        self.revealedKey = ''
        self.showSecret = false
      }).catch(function () {}).then(function () {
        if (self.diagnosticOperation === operation) {
          self.diagnosticOperation = null
          self.diagnosticBusy = false
        }
      })
    },
    reveal: function () {
      if (this.diagnosticBusy || this.saving || this.loading || this.disposed) return
      let self = this
      if (this.showSecret) {
        this.showSecret = false
        this.revealedKey = ''
        return
      }
      if (this.secretAction === 'replace') {
        this.showSecret = true
        return
      }
      if (this.secretAction !== 'keep') {
        return
      }
      // 明文显示与待保存输入分开；异步回包只在页面仍存活、revision 未变
      // 且仍选择保留 Key 时应用，不把显隐结果当成更换凭据的输入。
      let aiRevealRevision = this.revision
      let token = ++this.revealToken
      this.request('revealAIRequestApiKey', { expectedRevision: aiRevealRevision }).then(function (data) {
        if (!self.disposed && !self.diagnosticBusy && token === self.revealToken && self.revision === aiRevealRevision && self.secretAction === 'keep') {
          self.revealedKey = data.apiKey
          self.showSecret = true
        }
      }).catch(function (error) {
        self.error = error.message
      })
    },
    save: function () {
      if (this.diagnosticBusy || this.saving || this.loading || this.uncertain || !this.metadata) {
        return Promise.resolve(false)
      }
      let self = this
      // 确认对话框与原生保存共用这份快照，等待期间的新编辑不混入本次提交。
      let aiSaveSnapshot = this.snapshot()
      let aiPayload = {
        config: JSON.parse(JSON.stringify(this.draft)),
        expectedRevision: this.revision,
        apiKeyAction: this.secretAction,
        apiKey: this.secretAction === 'replace' ? this.secretInput : undefined,
        credentialConfirmed: false
      }
      if (!aiPayload.config.baseUrl || !aiPayload.config.model || (
        aiPayload.apiKeyAction === 'replace' && !aiPayload.apiKey)) {
        this.error = '请填写 API 根地址、模型和待更换的 Key'
        return Promise.resolve(false)
      }
      this.saving = true
      this.error = ''
      this.fieldErrors = {}
      let aiDestinationChanged = this.original.baseUrl !== aiPayload.config.baseUrl ||
        this.original.provider !== aiPayload.config.provider ||
        this.original.authMode !== aiPayload.config.authMode
      let aiNeedsCredentialConfirmation = (this.hasApiKey || aiPayload.apiKey) &&
        aiPayload.apiKeyAction !== 'clear' &&
        (aiPayload.apiKeyAction === 'replace' || aiDestinationChanged)
      let aiConfirmPromise = aiNeedsCredentialConfirmation
        ? vant.Dialog.confirm({
          title: '确认凭据归属',
          message: '旧地址：' + (this.original.baseUrl || '未配置') +
            '\n新地址：' + aiPayload.config.baseUrl +
            '\n确认本次 Key 属于新服务并允许向此地址发送？'
        })
        : Promise.resolve()
      return aiConfirmPromise.then(function () {
        aiPayload.credentialConfirmed = true
        if (/^http:\/\//.test(aiPayload.config.baseUrl)) {
          return vant.Dialog.confirm({
            title: 'HTTP 明文风险',
            message: '题目与 API Key 将明文传输。确认仅在可信本地环境使用？'
          }).then(function () {
            aiPayload.config.allowHttp = true
          })
        }
      }).then(function () {
        if (self.disposed) return Promise.reject({ message: '页面已关闭，未派发保存' })
        return self.request('saveAIRequestConfig', aiPayload)
      }).then(function (data) {
        if (self.disposed) {
          return false
        }
        // 回包只覆盖未继续编辑的草稿；否则推进已保存基线与 revision，
        // 保留较新的输入，离开前仍需处理这些未保存修改。
        if (self.snapshot() === aiSaveSnapshot) {
          self.accept(data)
        } else {
          self.revision = data.revision
          self.original = data.config
          self.ready = data.ready
          self.hasApiKey = data.hasApiKey
          self.baseline = JSON.stringify({ config: self.editable(data.config), action: 'keep', key: '' })
          let submitted = JSON.parse(aiSaveSnapshot)
          if (self.secretAction === submitted.action && self.secretInput === submitted.key) {
            self.secretAction = 'keep'
            self.secretInput = ''
          }
        }
        vant.Toast(data.ready ? '已保存，下一次答题生效' : '凭据已清除，答题已停用')
        return true
      }).catch(function (error) {
        // 回调超时不代表原生写入失败，先重载确认状态，不自动重放保存。
        if (error && error.code === 'BRIDGE_TIMEOUT') {
          self.uncertain = true
        }
        self.error = error && error.message || '已取消保存，草稿保留'
        self.fieldErrors = error && error.fieldErrors || {}
        return false
      }).then(function (saved) {
        self.saving = false
        return saved
      })
    },
    confirmLeave: function () {
      this.cancelDiagnostic()
      this.diagnosticEpoch++
      if (this.saving) {
        vant.Toast('请等待保存完成')
        return Promise.resolve(false)
      }
      if (!this.dirty) {
        return Promise.resolve(true)
      }
      if (this.leaveResolve) {
        return Promise.resolve(false)
      }
      let self = this
      this.leaveDialog = true
      return new Promise(function (resolve) {
        self.leaveResolve = resolve
      })
    },
    finishLeave: function (allow) {
      this.leaveDialog = false
      let aiResolveLeave = this.leaveResolve
      this.leaveResolve = null
      if (aiResolveLeave) {
        aiResolveLeave(allow)
      }
    },
    saveAndLeave: function () {
      let self = this
      return this.save().then(function (ok) {
        self.finishLeave(ok && !self.dirty)
      })
    },
    discardAndLeave: function () {
      // 重置前也复用此入口；先恢复已保存基线，避免原生重置取消后留下伪状态。
      let aiSavedDraft = JSON.parse(this.baseline)
      this.draft = aiSavedDraft.config
      this.secretAction = aiSavedDraft.action
      this.secretInput = aiSavedDraft.key
      this.revealedKey = ''
      this.showSecret = false
      this.finishLeave(true)
    },
    cancelLeave: function () {
      this.finishLeave(false)
    },
    handleNativeBack: function () {
      // 由根页面统一消费历史；这里不再 push 首页制造反向历史。
      if (this.$root.requestConfigBack) this.$root.requestConfigBack(this)
      return true
    }
  },
  mounted: function () {
    this.$root.configFieldsOwner = this
    this.$store.commit('setCurrentFields', ['ai_request_config'])
    this.$store.commit('setConfigChangedCallback', this.load)
    this.$root.aiConfigPage = this
    this.load()
  },
  beforeRouteLeave: function (to, from, next) {
    this.confirmLeave().then(function (ok) {
      next(ok)
    })
  },
  beforeDestroy: function () {
    this.cancelDiagnostic()
    if (this.diagnosticOperation && this.diagnosticOperation.abortWait) this.diagnosticOperation.abortWait()
    this.diagnosticEpoch++
    this.disposed = true
    this.secretInput = ''
    this.revealedKey = ''
    this.showSecret = false
    this.finishLeave(false)
    if (this.$root.aiConfigPage === this) {
      this.$root.aiConfigPage = null
    }
    if (this.$root.configFieldsOwner === this) {
      this.$store.commit('clearConfig')
      this.$root.configFieldsOwner = null
    }
  },
  template: `
  <div class="ai-service-config-page">
    <tip-block>
      {{ready ? '当前配置就绪' : '当前答题未就绪，请配置服务'}}。仅支持 OpenAI-compatible Chat Completions 非流式；答题与 Agent 配置独立，请求可能计费。
    </tip-block>
    <tip-block v-if="error">{{error}}</tip-block>
    <div v-if="metadata" data-config-anchor="cfg-ai-service-form">
      <section class="ai-config-group">
      <h3>服务目标</h3>
      <van-cell
        data-config-anchor="cfg-ai-service-preset"
        title="服务商预设"
        :value="selectedPresetLabel"
        is-link
        @click="openPresetSheet"
      />
      <van-field
        v-show="isCustomProvider"
        data-config-anchor="cfg-ai-service-provider"
        v-model="draft.provider"
        @input="onProviderInput"
        label="提供商标识"
        placeholder="custom / 其他 OpenAI 兼容服务商"
        :error-message="fieldErrors.provider"
      />
      <van-field
        data-config-anchor="cfg-ai-service-protocol"
        v-model="draft.protocol"
        label="协议类型"
        readonly
      />
      <van-field
        data-config-anchor="cfg-ai-service-baseurl"
        v-model="draft.baseUrl"
        label="API根地址"
        placeholder="https://example.com/v1"
        :error-message="fieldErrors.baseUrl"
      />
      <tip-block>最终请求地址：{{endpoint}}；保留网关前缀和版本路径，不自动添加 /v1。HTTP 保存时需确认明文风险。</tip-block>
      </section><section class="ai-config-group">
      <h3>模型与连通验证</h3>
      <van-field
        data-config-anchor="cfg-ai-service-model"
        v-model="draft.model"
        label="模型ID"
        placeholder="填写服务商当前可用模型"
        :error-message="fieldErrors.model"
      />
      <div class="ai-config-actions">
        <van-button size="small" plain type="info" data-config-anchor="cfg-ai-service-models" data-config-search-label="加载模型列表" :disabled="diagnosticBusy || saving || loading || uncertain" @click="diagnose('models')">加载模型</van-button>
        <van-button size="small" plain type="primary" data-config-anchor="cfg-ai-service-test" data-config-search-label="简短推理连通验证" :disabled="diagnosticBusy || saving || loading || uncertain" @click="diagnose('test')">简短推理验证</van-button>
        <van-button size="small" plain type="warning" data-config-anchor="cfg-ai-service-diagnostic-cancel" v-if="diagnosticBusy" :disabled="diagnosticOperation && diagnosticOperation.cancelled" @click="cancelDiagnostic">取消诊断</van-button>
      </div>
      <p v-if="diagnosticStatus" role="status" class="ai-config-status">{{diagnosticStatus}}</p>
      <tip-block>诊断仅使用当前草稿，不会保存；验证按当前参数发送简短输入，可能计费。</tip-block>
      <van-button size="small" plain v-if="modelsCurrent && models.length" @click="modelsExpanded = !modelsExpanded">{{modelsExpanded ? '收起模型列表' : '展开模型列表 (' + models.length + ')'}}</van-button>
      <ul v-if="modelsCurrent && modelsExpanded && models.length" class="ai-config-model-list" aria-label="可选模型">
        <li v-for="id in models" :key="id"><span>{{id}}</span><van-button size="mini" plain type="info" :disabled="diagnosticBusy || saving || loading" @click="selectModel(id)">选择</van-button></li>
      </ul>
      </section><section class="ai-config-group">
      <h3>认证与 Key</h3>
      <van-radio-group
        data-config-anchor="cfg-ai-service-authmode"
        v-model="draft.authMode"
        direction="horizontal"
      >
        <van-radio name="bearer">Bearer认证</van-radio>
        <van-radio name="none">明确无认证</van-radio>
      </van-radio-group>
      <van-radio-group
        data-config-anchor="cfg-ai-service-secret-action"
        v-model="secretAction"
        direction="horizontal"
      >
        <van-radio name="keep">保留Key</van-radio>
        <van-radio name="replace">更换Key</van-radio>
        <van-radio name="clear">清除Key并停用</van-radio>
      </van-radio-group>
      <div data-config-anchor="cfg-ai-service-secret" class="ai-secret-box">
        <tip-block>{{hasApiKey ? '已保存 Key（默认隐藏）' : '尚未保存 Key'}}</tip-block>
        <van-field
          v-if="secretAction === 'replace'"
          data-config-anchor="cfg-ai-service-apikey"
          v-model="secretInput"
          :type="showSecret ? 'text' : 'password'"
          label="新API Key"
          :error-message="fieldErrors.apiKey"
          autocomplete="off"
        />
        <div class="ai-config-actions">
          <van-button size="small" plain data-config-anchor="cfg-ai-service-reveal" @click="reveal">{{showSecret ? '隐藏Key' : '显示Key'}}</van-button>
        </div>
        <div v-if="showSecret && secretAction === 'keep'" class="ai-revealed-key">{{revealedKey}}</div>
      </div>
      </section><section class="ai-config-group">
      <h3>高级请求参数</h3>
      <van-field
        data-config-anchor="cfg-ai-service-timeout"
        v-model="draft.timeoutSeconds"
        label="总超时(秒)"
        type="number"
        :placeholder="metadata.limits.timeoutSeconds.join('–')"
        :error-message="fieldErrors.timeoutSeconds"
      />
      <van-field
        data-config-anchor="cfg-ai-service-retry"
        v-model="draft.retryCount"
        label="重试次数"
        type="number"
        :placeholder="metadata.limits.retryCount.join('–')"
        :error-message="fieldErrors.retryCount"
      />
      <tip-block>重试次数不含首次请求；总超时包含所有尝试与等待。</tip-block>
      <van-field
        data-config-anchor="cfg-ai-service-temperature"
        v-model="draft.temperature"
        label="temperature"
        type="number"
        placeholder="可选，留空不发送"
        :error-message="fieldErrors.temperature"
      />
      <van-field
        data-config-anchor="cfg-ai-service-max-tokens"
        v-model="draft.maxTokens"
        label="max tokens"
        type="number"
        placeholder="可选，留空不发送"
        :error-message="fieldErrors.maxTokens"
      />
      </section>
    </div>
    <section class="ai-config-group ai-config-footer">
      <div class="ai-config-footer-actions">
        <van-button
          v-if="metadata"
          data-config-anchor="cfg-ai-service-save"
          type="primary"
          block
          :loading="saving"
          :disabled="uncertain || loading || diagnosticBusy"
          @click="save"
        >保存AI配置</van-button>
        <van-button
          data-config-anchor="cfg-ai-service-reload"
          plain
          block
          :disabled="saving || loading || diagnosticBusy"
          @click="reload"
        >重新加载配置</van-button>
      </div>
    </section>
    <van-action-sheet
      v-model="showPresetSheet"
      :actions="presetOptions"
      cancel-text="取消"
      close-on-click-action
      @select="onPresetSelect"
    />
    <van-dialog v-model="leaveDialog" title="存在未保存修改" :show-confirm-button="false" :show-cancel-button="false" :close-on-click-overlay="false" :close-on-popstate="false" class="config-leave-dialog">
      <van-button
        data-config-anchor="cfg-ai-service-save-leave"
        :loading="saving"
        @click="saveAndLeave"
      >保存并离开</van-button>
      <van-button
        data-config-anchor="cfg-ai-service-discard"
        :disabled="saving"
        @click="discardAndLeave"
      >放弃修改</van-button>
      <van-button
        data-config-anchor="cfg-ai-service-cancel"
        :disabled="saving"
        @click="cancelLeave"
      >取消离开</van-button>
    </van-dialog>
  </div>`
}
