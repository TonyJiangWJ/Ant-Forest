let aiAnswerProvider = require('./agent/model/OpenAIProvider.js')
let aiAnswerRules = require('./AIRequestConfig.js')
let aiAnswerDiagnosticSequence = 0
function aiAnswerDiagnostic (options) {
  let aiDiagnosticKeys = []
  let aiDiagnosticId = Date.now() + '-' + (++aiAnswerDiagnosticSequence)
  function register (key) {
    if (typeof key !== 'string' || !key) return
    ;[key, key.trim()].forEach(function (value) {
      if (!value) return
      let forms = [value]
      let jsonForm = value
      // 原始响应中的 content 可能再次包含 JSON 文本，登记常见嵌套转义。
      for (let aiEscapeDepth = 0; aiEscapeDepth < 3; aiEscapeDepth++) {
        jsonForm = JSON.stringify(jsonForm).slice(1, -1)
        forms.push(jsonForm)
      }
      try {
        forms.push(encodeURI(value), encodeURIComponent(value), encodeURIComponent(value).replace(/%20/g, '+'))
      } catch (ignoredEncodingError) {}
      forms.push(value.split('').map(function (character) {
        return '\\u' + ('0000' + character.charCodeAt(0).toString(16)).slice(-4)
      }).join(''))
      forms.slice().forEach(function (form) {
        forms.push(form.replace(/%[0-9A-F]{2}/g, function (part) { return part.toLowerCase() }))
        forms.push(form.replace(/\//g, '\\/'))
      })
      forms.forEach(function (form) {
        if (aiDiagnosticKeys.indexOf(form) < 0) aiDiagnosticKeys.push(form)
      })
    })
    aiDiagnosticKeys.sort(function (a, b) { return b.length - a.length })
  }
  function credentialField (name) {
    return /^(?:(?:api|access|secret)[_-]?key|key|authorization|proxy-authorization|x-api-key)$/i.test(name)
  }
  function text (value) {
    let safe = String(value)
    // 结构化正文逐层处理，避免嵌套 JSON 中凭据含转义引号时只过滤前半段。
    if (/^\s*[\[{]/.test(safe)) {
      try {
        JSON.parse(safe)
        return safe.replace(/"(?:\\.|[^"\\])*"/g, function (token, offset) {
          let prefix = safe.slice(0, offset)
          let field = /("(?:\\.|[^"\\])*")\s*:\s*$/.exec(prefix)
          let decoded = JSON.parse(token)
          let filtered = field && credentialField(JSON.parse(field[1])) ? '[KEY]' : text(decoded)
          return filtered === decoded ? token : JSON.stringify(filtered)
        })
      } catch (ignoredJsonText) {}
    }
    aiDiagnosticKeys.forEach(function (key) { safe = safe.split(key).join('[KEY]') })
    // 也覆盖服务返回的凭据字段，不把 max_tokens 等业务参数当作 key。
    // 模型 content 内的 JSON 在原始响应中带转义引号，不能只匹配普通 JSON。
    safe = safe.replace(/(\\+"(?:api[_-]?key|access[_-]?key|secret[_-]?key|key|authorization|proxy-authorization|x-api-key)\\+"\s*:\s*\\+")[\s\S]*?(\\+")/gi, '$1[KEY]$2')
    safe = safe.replace(/((?:"|')?\b(?:api[_-]?key|access[_-]?key|secret[_-]?key|key|authorization|proxy-authorization|x-api-key)(?:"|')?\s*[:=]\s*)("(?:\\.|[^"\\])*"|'[^']*'|[^\s,;}]+)/gi, '$1"[KEY]"')
    return safe.replace(/\bBearer\s+[^\s"',;}]+/gi, 'Bearer [KEY]')
  }
  function project (value, ancestors) {
    // 不复制 toJSON 等可执行值，避免最终序列化重新调用原对象而泄漏闭包内凭据。
    if (typeof value === 'function') return undefined
    if (value === null || typeof value !== 'object') return typeof value === 'string' ? text(value) : value
    if (ancestors.indexOf(value) >= 0) return '[Circular]'
    let next = ancestors.concat([value])
    let output = Array.isArray(value) ? [] : Object.create(null)
    // Error 字段通常不可枚举；Java 异常保留类型、cause 和栈。
    let fields = Object.keys(value)
    ;['name', 'message', 'code', 'stack', 'cause', 'javaException'].forEach(function (field) {
      if (typeof value[field] !== 'undefined' && fields.indexOf(field) < 0) fields.push(field)
    })
    fields.forEach(function (field) {
      try { output[text(field)] = credentialField(field) ? '[KEY]' : project(value[field], next) } catch (ignoredFieldError) {}
    })
    if (typeof value.getClass === 'function') output.javaType = text(String(value.getClass().getName()))
    if (typeof value.getMessage === 'function') output.javaMessage = text(String(value.getMessage()))
    if (typeof value.getCause === 'function') output.javaCause = project(value.getCause(), next)
    if (typeof value.getStackTrace === 'function') {
      output.javaStack = []
      let stack = value.getStackTrace()
      for (let index = 0; index < stack.length; index++) output.javaStack.push(text(String(stack[index])))
    }
    return output
  }
  return {
    register: function (record) { try { register(record && record.apiKey) } catch (ignoredKeyError) {} },
    emit: function (stage, details) {
      try {
        // 仅安全字符串交给异步 LogUtils，不回退输出原始对象。
        let message = '[AI答题 ' + aiDiagnosticId + '] ' + stage + ' ' + JSON.stringify(project(details, []))
        let logger = options && options.debugInfo
        if (!logger) logger = require('./SingletonRequirer.js')(runtime, global)('LogUtils').debugInfo
        logger(message)
      } catch (ignoredDiagnosticError) {}
    }
  }
}
function aiAnswerRuntime () {
  let aiAnswerSingleton = require('./SingletonRequirer.js')(runtime, global)
  return {
    config: require('../config.js')(runtime, global).config,
    floaty: aiAnswerSingleton('FloatyUtil'),
    log: aiAnswerSingleton('LogFloaty')
  }
}
function inspectAnswer (content) {
  if (typeof content !== 'string') {
    return null
  }
  let aiAnswerMatch = /^\s*<answer>([12])<\/answer>\s*<describe>([\s\S]+?)<\/describe>\s*$/.exec(content)
  if (!aiAnswerMatch) {
    return null
  }
  return {
    valid: true,
    answerIdx: Number(aiAnswerMatch[1]) - 1,
    describe: aiAnswerMatch[2].trim()
  }
}
function buildRequest (question, answers) {
  return question + ' 选项：1、' + answers[0] + ' 2、' + answers[1] +
    ' 请严格回答答案顺序号1或者2，并附加简短解释。' +
    '只返回：<answer>1</answer><describe>解释</describe>'
}
// 每次调用重读配置，随后由同一 Provider 快照完成请求与重试。
// 答题层只适配文本，不维护独立 HTTP、usage 解析或重试逻辑。
function aiRequest (content, options) {
  let aiRequestOptions = options || {}
  let aiDiagnostic = aiRequestOptions.answerDiagnostic || aiAnswerDiagnostic(aiRequestOptions)
  let aiRequestStage = 'config'
  try {
    let aiRequestConfig = aiRequestOptions.config || aiAnswerRuntime().config
    let aiRequestRecord = aiRequestConfig.loadAIRequestConfig()
    aiDiagnostic.register(aiRequestRecord)
    let aiRequestSnapshot = aiAnswerRules.resolveForRequest(aiRequestRecord)
    aiDiagnostic.emit('config', { valid: true })
    aiRequestStage = 'request'
    let aiRequestDependencies = Object.assign({}, aiRequestOptions.dependencies, { diagnostic: aiDiagnostic.emit })
    let aiRequestProvider = new aiAnswerProvider(aiRequestSnapshot, aiRequestDependencies)
    let aiTextResult = aiRequestProvider.chat(
      [
        { role: 'system', content: '你是答题助手，请按指定结构回答，不附带其他文本。' },
        { role: 'user', content: content }
      ],
      { cancellation: aiRequestOptions.cancellation }
    )
    aiRequestStage = 'answer'
    let aiResultText = typeof aiTextResult === 'string' ? aiTextResult : aiTextResult && aiTextResult.content
    aiDiagnostic.emit('answer.text', { content: aiResultText })
    if (typeof aiResultText !== 'string' || !aiResultText.trim()) {
      throw aiAnswerRules.error('', 'AI 未返回有效文本', 'AI_RESPONSE_INVALID')
    }
    return aiResultText
  } catch (aiRequestError) {
    aiDiagnostic.emit(aiRequestStage + '.error', { error: aiRequestError })
    throw aiRequestError
  }
}
function getQuestionInfo (options) {
  let aiQuestionRuntime = aiAnswerRuntime()
  let aiQuestionOptions = Object.assign({}, options)
  let aiQuestionDiagnostic = aiAnswerDiagnostic(aiQuestionOptions)
  aiQuestionDiagnostic.register(aiQuestionRuntime.config.ai_request_config)
  aiQuestionOptions.answerDiagnostic = aiQuestionDiagnostic
  let aiQuestionStage = 'question'
  try {
    aiQuestionRuntime.floaty.setFloatyText('正在获取题目信息...')
    let aiQuestionWidget = selector().className('android.widget.TextView').filter(function (aiQuestionCandidate) {
      let aiQuestionBounds = aiQuestionCandidate.bounds()
      return aiQuestionBounds.left < 200 &&
        aiQuestionBounds.top > aiQuestionRuntime.config.scaleRate * 300 &&
        aiQuestionBounds.top < aiQuestionRuntime.config.scaleRate * 1120
    }).findOne(2000)
    let aiAnswerWidgets = null
    let aiWidgetThread = threads.start(function () {
      let aiWidgetDepth = aiQuestionWidget ? aiQuestionWidget.depth() + 1 : 18
      aiAnswerWidgets = selector().className('android.widget.TextView').depth(aiWidgetDepth).untilFind()
    })
    try {
      aiWidgetThread.join(5000)
    } finally {
      aiWidgetThread.interrupt()
    }
    if (!aiQuestionWidget || !aiAnswerWidgets || aiAnswerWidgets.length < 2) {
      throw aiAnswerRules.error('', '题目信息获取失败', 'AI_QUESTION_INVALID')
    }
    let aiQuestionText = aiQuestionWidget.text()
    let aiAnswers = []
    let aiPositions = []
    for (let aiWidgetIndex = 0; aiWidgetIndex < 2; aiWidgetIndex++) {
      let aiOptionWidget = aiAnswerWidgets[aiWidgetIndex]
      let aiOptionBounds = aiOptionWidget.bounds()
      aiAnswers.push(aiOptionWidget.text())
      aiPositions.push({ x: aiOptionBounds.centerX(), y: aiOptionBounds.centerY() })
    }
    aiQuestionRuntime.floaty.setFloatyText('请求AI接口中...')
    aiQuestionStage = 'request'
    let aiQuestionResponse = aiRequest(buildRequest(aiQuestionText, aiAnswers), aiQuestionOptions)
    aiQuestionDiagnostic.emit('question', { question: aiQuestionText, answers: aiAnswers })
    aiQuestionStage = 'answer.parse'
    // 只接受两选项的严格标签，不猜测或重试修正答案；成功也仅返回坐标，
    // 点击由业务调用方决定，受控失败在下方返回 null 供调用方跳过。
    let aiParsedAnswer = inspectAnswer(aiQuestionResponse)
    if (!aiParsedAnswer) {
      throw aiAnswerRules.error('', 'AI 答案格式无效，请手动答题', 'AI_ANSWER_INVALID')
    }
    aiQuestionDiagnostic.emit('answer.parse', { valid: true, answer: aiParsedAnswer })
    let aiAnswerTarget = aiPositions[aiParsedAnswer.answerIdx]
    aiQuestionRuntime.floaty.setFloatyInfo(aiAnswerTarget, '解释信息：' + aiParsedAnswer.describe)
    return { target: aiAnswerTarget, describe: aiParsedAnswer.describe }
  } catch (aiQuestionError) {
    aiQuestionDiagnostic.emit(aiQuestionStage + '.error', { error: aiQuestionError })
    let aiSafeMessage = aiQuestionError.code && /^AI_/.test(aiQuestionError.code)
      ? aiQuestionError.message
      : 'AI 答题失败，请检查配置或手动答题'
    aiQuestionRuntime.log.pushErrorLog(aiSafeMessage)
    aiQuestionRuntime.floaty.setFloatyText(aiSafeMessage)
    return null
  }
}
module.exports = {
  aiRequest: aiRequest,
  buildRequest: buildRequest,
  getQuestionInfo: getQuestionInfo,
  inspectAnswer: inspectAnswer,
  createCancellation: aiAnswerProvider.createCancellation
}
