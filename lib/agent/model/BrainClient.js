// Brain 请求入口与 Hybrid 纯协议；加载时不创建实例、读取配置或访问设备。
let OpenAIProvider = require("./OpenAIProvider.js")
let Settings = require("../Settings.js")

function createBrainProvider (settings, dependencies) {
  return new OpenAIProvider(settings, dependencies)
}

function BrainClient (options) {
  options = options || {}
  if (!options.settings) throw new Error("BrainClient requires resolved settings")
  this.settings = Settings.resolve(options.settings)
  this.dependencies = options.dependencies || {}
  if (this.dependencies.provider === null) throw new Error("Brain provider is required")
  this.provider = this.dependencies.provider
  this.providerFactory = typeof this.dependencies.providerFactory === 'undefined'
    ? createBrainProvider
    : this.dependencies.providerFactory
  if (typeof this.providerFactory !== 'function') {
    throw new Error('Brain providerFactory must be a function')
  }
  this.requestOptions = {}
}

BrainClient.prototype.withOptions = function (options) {
  let wrapped = Object.create(this)
  wrapped.requestOptions = Object.assign({}, this.requestOptions, options || {})
  return wrapped
}

// 双门禁在创建传输前校验；通用 chat 不附加 Hybrid 提示或解析分析/候选输出。
BrainClient.prototype.chat = function (messages, options) {
  options = Object.assign({}, this.requestOptions, options || {})
  if (this.settings.enabled !== true || this.settings.brain.enabled !== true || options.enabled !== true) {
    let error = new Error("AGENT_BRAIN_DISABLED")
    error.code = "AGENT_BRAIN_DISABLED"
    throw error
  }
  if (this.provider) return this.provider.chat(messages, options)
  let brain = this.settings.brain
  let requestSettings = Object.assign({}, brain, {
    model: options.model || brain.model,
    temperature: typeof options.temperature === "number" ? options.temperature : brain.temperature,
    maxTokens: options.maxTokens || brain.maxTokens
  })
  let provider = this.providerFactory(requestSettings, this.dependencies)
  if (!provider || typeof provider.chat !== 'function') {
    throw new Error('Brain providerFactory must return a chat provider')
  }
  return provider.chat(messages, options)
}

BrainClient.prototype.getProviderInfo = function () {
  return {
    provider: this.provider && this.provider.provider || this.settings.brain.provider,
    model: this.provider && this.provider.model || this.settings.brain.model
  }
}

function stringifyTools (tools) {
  return (tools || []).map(function (tool) {
    return '- ' + tool.name + ': ' + (tool.description || '') + ' schema=' + JSON.stringify(tool.schema || {})
  }).join('\n')
}

function normalizeTextBlock (value) {
  if (!value) return ''
  if (Array.isArray(value)) return value.map(function (item, index) {
    return (index + 1) + '. ' + item
  }).join('\n')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function appendIfPresent (lines, title, value) {
  let text = normalizeTextBlock(value)
  if (!text) return
  lines.push(title + '：')
  lines.push(text)
  lines.push('')
}

let defaultSystemPrompt = [
    '你是移动端 Hybrid Agent 的 LLM 决策大脑。',
    '默认优先使用 observation.perception 中的本地无障碍/OCR 感知；本地感知使用 certainty、riskLevel、evidence、actionableElements 表达确定性，不使用 confidence。',
    'confidence 仅表示 VLM/模型置信度；VLM 只是后备页面感知来源，不代表必须执行的动作；本地与 VLM 冲突时应保守处理。',
    '只能输出 JSON，不要输出 Markdown、代码块或解释文本。',
    '只能使用可用工具，动作会被 Action Guard 校验。'
  ].join('\n')
function buildPrompt (params, options) {
  params = params || {}
  let profile = params.profile || {}
  let prompts = profile.prompts || {}
  let stage = params.stage || {}
  let memory = params.memorySummary || (params.memory && params.memory.summary ? params.memory.summary() : {})
  let systemLines = [options && options.systemPrompt || defaultSystemPrompt]
  if (prompts.system) systemLines.push(prompts.system)
  let userLines = []
  userLines.push('任务 Profile：' + (profile.taskId || '') + ' / ' + (profile.name || ''))
  userLines.push('本次目标：' + (params.goal || profile.goal || ''))
  userLines.push('当前阶段：' + (stage.id || 'default') + ' / ' + (stage.name || ''))
  appendIfPresent(userLines, '阶段约束', stage)
  appendIfPresent(userLines, '角色说明', prompts.role)
  appendIfPresent(userLines, '任务规则', prompts.workflow)
  appendIfPresent(userLines, '成功条件', prompts.success || profile.completion)
  appendIfPresent(userLines, '恢复策略', prompts.retry || profile.recovery)
  appendIfPresent(userLines, '禁止行为', prompts.forbidden || profile.guardrails && profile.guardrails.forbidden)
  appendIfPresent(userLines, 'runtimeHints', profile.runtimeHints)
  appendIfPresent(userLines, '当前阶段期望页面', stage.expectedPageTypes)
  userLines.push('可用工具：')
  userLines.push(stringifyTools(params.tools || []))
  userLines.push('')
  userLines.push('当前观察：')
  userLines.push(JSON.stringify(params.observation || {}))
  userLines.push('')
  userLines.push('历史摘要：')
  userLines.push(JSON.stringify(memory))
  userLines.push('')
  userLines.push(
    '请输出 JSON：{"thought":"...","action":{"tool":"...","arguments":{}},"expectation":"...","stageUpdate":{"nextStage":"...","reason":"..."}} 或 {"thought":"...","finish":{"success":true,"message":"..."}}。'
  )
  return [{ role: 'system', content: systemLines.join('\n') }, { role: 'user', content: userLines.join('\n') }]
}

function stripFence (content) {
  content = (content || '').trim()
  let match = content.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  return match ? match[1].trim() : content
}

function parseJson (content) {
  content = stripFence(content)
  try {
    return JSON.parse(content)
  } catch (e) {
    let start = content.indexOf('{')
    let end = content.lastIndexOf('}')
    if (start >= 0 && end > start) return JSON.parse(content.substring(start, end + 1))
    throw e
  }
}

function invalidResult (error, raw) {
  return { type: 'invalid', error: error || '无效 Hybrid 决策', raw: raw }
}

function parseOutput (content) {
  try {
    let data = typeof content === 'object' ? content : parseJson(content)
    if (data.finish) {
      if (typeof data.finish.success !== 'boolean') return invalidResult('finish.success 必须是 boolean', data)
      return { type: 'finish', thought: data.thought || '', finish: data.finish, recoveryIntent: data.recoveryIntent || null, stageUpdate: data.stageUpdate || null, raw: data }
    }
    if (data.action) {
      if (typeof data.action.tool !== 'string' || !data.action.tool) return invalidResult('action.tool 必须是非空 string', data)
      if (data.action.arguments && (typeof data.action.arguments !== 'object' || Array.isArray(data.action.arguments))) return invalidResult('action.arguments 必须是 object', data)
      // 默认参数只补到返回副本；raw 和调用方持有的 action 必须保持原样。
      let action = Object.assign({}, data.action, { arguments: data.action.arguments || {} })
      return {
        type: 'action',
        thought: data.thought || '',
        action: action,
        expectation: data.expectation || '',
        stageUpdate: data.stageUpdate || null,
        recoveryIntent: data.recoveryIntent || null,
        raw: data
      }
    }
    if (data.recoveryIntent) return invalidResult('recoveryIntent 缺少可执行 action 或 finish', data)
    return invalidResult('缺少 action 或 finish', data)
  } catch (e) {
    return invalidResult(e && e.message ? e.message : String(e), content)
  }
}

module.exports = { BrainClient: BrainClient, buildPrompt: buildPrompt, parseOutput: parseOutput }
