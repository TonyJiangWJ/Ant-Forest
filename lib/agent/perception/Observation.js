// 统一观察编排与视觉结果归一化：优先本地感知，仅在 Profile 授权时调用视觉回退。
let LocalPagePerceptionBuilder = require('./LocalPerception.js')

function addWarning (warnings, warning) {
  if (warning && warnings.indexOf(warning) < 0) warnings.push(warning)
}

function cloneWarnings (warnings) {
  let result = []
  if (Array.isArray(warnings)) warnings.forEach(function (warning) {
    addWarning(result, warning)
  })
  return result
}

function firstText (source) {
  if (!source) return ''
  if (typeof source === 'string') return source
  return source.rawText || source.text || source.content || source.responseText || ''
}

function parseJsonText (text) {
  if (!text) return { parsed: null, error: '' }
  try {
    return { parsed: JSON.parse(text), error: '' }
  } catch (e) {
    let start = text.indexOf('{')
    let end = text.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return { parsed: JSON.parse(text.substring(start, end + 1)), error: '' }
      } catch (ignored) {}
    }
    return { parsed: null, error: e && e.message ? e.message : String(e) }
  }
}

function normalizeCoordinate (coordinate) {
  if (!coordinate) return null
  if (Array.isArray(coordinate) && coordinate.length >= 2) return [Number(coordinate[0]), Number(coordinate[1])]
  if (typeof coordinate.x === 'number' && typeof coordinate.y === 'number') return [coordinate.x, coordinate.y]
  return null
}

function normalizeVisibleElements (data) {
  let elements = data && data.visibleElements
  if (!elements && data && data.targets) elements = data.targets
  if (!Array.isArray(elements)) elements = []
  let result = elements.slice()
  let coordinate = normalizeCoordinate(data && (data.coordinate || data.coordinates))
  if (coordinate) {
    result.push({ type: 'coordinate', text: data.rawText || data.text || data.content || '', center: coordinate, confidence: data.confidence || null })
  }
  return result
}

function normalizeVlm (toolResult) {
  toolResult = toolResult || {}
  let data = toolResult.data || toolResult
  let warnings = cloneWarnings(data.warnings)
  if (toolResult.success === false) addWarning(warnings, 'tool_failed')
  let rawText = firstText(data)
  let parsed = data.parsed || data.decision || data.result || null
  let parseError = data.parseError || ''
  let status = data.status || (toolResult.success === false ? 'api_failed' : 'perception_ok')
  if (!parsed && rawText && rawText.indexOf('{') >= 0) {
    let parsedResult = parseJsonText(rawText)
    parsed = parsedResult.parsed
    parseError = parsedResult.error
  }
  let merged = {}
  if (parsed && typeof parsed === 'object') {
    Object.keys(parsed).forEach(function (key) {
      merged[key] = parsed[key]
    })
  }
  Object.keys(data || {}).forEach(function (key) {
    if (typeof merged[key] === 'undefined') merged[key] = data[key]
  })
  let confidence = typeof merged.confidence === 'number' ? merged.confidence : null
  if (confidence === null) addWarning(warnings, 'missing_confidence')
  if (parseError && status === 'perception_ok') status = 'parse_failed'
  let normalizedElements = normalizeVisibleElements(merged)
  if (!rawText && !parsed && normalizedElements.length === 0 && toolResult.success === false) status = data.status || 'no_signal'
  return {
    success: toolResult.success !== false && status !== 'api_failed' && status !== 'no_signal',
    provider: merged.provider || '',
    model: merged.model || '',
    pageType: merged.pageType || merged.pageState || 'unknown',
    confidence: confidence === null ? 0 : confidence,
    rawText: rawText,
    visibleElements: normalizedElements,
    warnings: warnings,
    rawResponse: merged.rawResponse || merged.raw || {},
    parsed: parsed,
    parseError: parseError,
    status: status
  }
}

function HybridObservationBuilder (options) {
  options = options || {}
  this.toolRegistry = options.toolRegistry
  this.localPerceptionBuilder = options.localPerceptionBuilder || new LocalPagePerceptionBuilder()
}

function hasTool (profile, toolName) {
  return (profile.tools || []).indexOf(toolName) >= 0
}

function hasFallbackReason (profile, reason) {
  let fallbackWhen = profile && profile.perception && profile.perception.fallbackWhen
  if (!Array.isArray(fallbackWhen) || fallbackWhen.length === 0) return true
  return fallbackWhen.indexOf(reason) >= 0
}

function isVlmSource (perception) {
  return perception && (perception.source === 'vlm' || perception.source === 'vlm_fallback')
}

function isLocalRisk (localPerception) {
  return localPerception && (localPerception.certainty === 'risk' || localPerception.riskLevel === 'danger' || localPerception.pageType === 'popup' || localPerception.pageType === 'third_party')
}

function findFallbackReason (localPerception, state) {
  localPerception = localPerception || {}
  let warnings = localPerception.warnings || []
  if (isLocalRisk(localPerception)) return ''
  if (localPerception.certainty === 'conflict' || warnings.indexOf('local_conflict') >= 0) return 'local_conflict'
  if (warnings.indexOf('ocr_unavailable') >= 0) return 'ocr_unavailable'
  if (localPerception.status === 'local_no_actionable_target' || warnings.indexOf('local_no_actionable_target') >= 0) return 'local_no_actionable_target'
  if (localPerception.pageType === 'unknown' || localPerception.certainty === 'unknown') return 'local_unknown'
  if (warnings.indexOf('local_no_text') >= 0) return 'accessibility_unavailable'
  if (state && state.lastToolResult && state.lastToolResult.success === false && localPerception.status !== 'local_ok') return 'last_tool_failed'
  return ''
}

function shouldUseLocalFirst (profile) {
  return profile && profile.perception && profile.perception.mode === 'local_first'
}

function isVlmFallbackEnabled (profile) {
  let hybridObservationPerception = profile && profile.perception || {}
  if (hybridObservationPerception.enableVlmFallback === true) return true
  return hybridObservationPerception.fallback === 'vlm'
}

HybridObservationBuilder.prototype.shouldRefreshPerception = function (profile, state) {
  if (!profile || !profile.perception) return false
  if (!state.lastPerception) return true
  if (state.lastToolResult && state.lastToolResult.success === false) return true
  if (isVlmSource(state.lastPerception) && state.lastPerception.confidence < Number(profile.perception.minConfidence || 0)) return true
  return !!state.pageMayChanged
}

HybridObservationBuilder.prototype.callVisionPerception = function (profile) {
  let perceptionConfig = profile.perception || {}
  let visionResult = this.toolRegistry.invoke('vision.recognize', {
    prompt: perceptionConfig.prompt || perceptionConfig.promptCode || '请识别当前页面类型和可见元素，只输出 JSON。',
    provider: perceptionConfig.provider || null,
    timeout: perceptionConfig.timeout || null
  })
  let normalized = normalizeVlm(visionResult)
  normalized.source = 'vlm'
  return normalized
}

HybridObservationBuilder.prototype.observe = function (task, state) {
  task = task || {}
  state = state || {}
  let profile = task.profile || {}
  let observeArgs = Object.assign({}, profile.observe || {}, task.observeArgs || {})
  let observeResult = this.toolRegistry.invoke('state.observe', observeArgs)
  let perception = state.lastPerception || null
  let localPerception = null
  let vlmPerception = null
  let perceptionSource = perception && perception.source || ''
  let fallbackReason = ''

  if (shouldUseLocalFirst(profile)) {
    localPerception = this.localPerceptionBuilder.build(profile, observeResult)
    perception = localPerception
    perceptionSource = 'local'
    fallbackReason = findFallbackReason(localPerception, state)
    if (fallbackReason && isVlmFallbackEnabled(profile) && hasFallbackReason(profile, fallbackReason) && hasTool(profile, 'vision.recognize')) {
      vlmPerception = this.callVisionPerception(profile)
      localPerception.warnings = localPerception.warnings || []
      let vlmMinConfidence = Number(profile.perception.vlmFallbackMinConfidence || profile.perception.minConfidence || 0)
      let vlmConfidence = Number(vlmPerception && vlmPerception.confidence || 0)
      let hasVlmConflict = localPerception.pageType &&
        localPerception.pageType !== 'unknown' &&
        vlmPerception && vlmPerception.pageType &&
        vlmPerception.pageType !== 'unknown' &&
        localPerception.pageType !== vlmPerception.pageType
      if (vlmPerception && vlmPerception.success !== false && vlmConfidence >= vlmMinConfidence && !hasVlmConflict) {
        perception = Object.assign({}, vlmPerception, { source: 'vlm_fallback' })
        perceptionSource = 'vlm_fallback'
        state.lastPerception = perception
      } else {
        // 视觉失败、低置信度或页面冲突时保留本地证据，不把回退响应当作可信覆盖。
        if (hasVlmConflict) addWarning(localPerception.warnings, 'local_vlm_conflict')
        if (vlmPerception && vlmPerception.success !== false && vlmConfidence < vlmMinConfidence) {
          addWarning(localPerception.warnings, 'vlm_fallback_low_confidence')
        }
        if (!vlmPerception || vlmPerception.success === false) addWarning(localPerception.warnings, 'vlm_fallback_failed')
        perception = localPerception
        perceptionSource = 'local'
      }
    } else if (!fallbackReason) {
      state.lastPerception = perception
    }
  } else if (this.shouldRefreshPerception(profile, state) && hasTool(profile, 'vision.recognize')) {
    vlmPerception = this.callVisionPerception(profile)
    perception = vlmPerception
    perceptionSource = 'vlm'
    state.lastPerception = perception
  } else if (perception) {
    perception.stale = true
  }

  return {
    round: state.round || 0,
    stage: state.stageId || '',
    stateObserve: observeResult,
    perception: perception,
    localPerception: localPerception,
    vlmPerception: vlmPerception,
    perceptionSource: perceptionSource || (perception && perception.source) || '',
    fallbackReason: fallbackReason,
    lastAction: state.lastAction || null,
    lastToolResult: state.lastToolResult || null,
    recentFailures: state.recentFailures || [],
    screenChanged: !!state.pageMayChanged
  }
}

module.exports = { ObservationBuilder: HybridObservationBuilder, normalizeVlm: normalizeVlm }
