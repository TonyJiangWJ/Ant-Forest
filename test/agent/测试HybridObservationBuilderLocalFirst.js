let HybridObservationBuilder = require('../../lib/agent/perception/Observation.js').ObservationBuilder

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

function createRegistry (calls, observeData, visionData) {
  return {
    invoke: function (name, args) {
      calls.push({ name: name, args: args })
      if (name === 'state.observe') return { success: true, data: observeData || {}, error: '', cost: 0 }
      if (name === 'vision.recognize') return { success: true, data: visionData || { parsed: { pageType: 'task_list', confidence: 0.9, visibleElements: [{ text: '去完成', center: [10, 20] }] } }, error: '', cost: 0 }
      return { success: false, error: 'unknown tool' }
    }
  }
}

function createProfile (options) {
  options = options || {}
  return {
    taskId: 'browse_task_list',
    tools: ['state.observe', 'vision.recognize'],
    observe: { includeOcr: true, includeAccessibility: true, includeVision: false },
    stages: [{ id: 'find_task' }],
    perception: {
      mode: 'local_first',
      fallback: typeof options.fallback === 'undefined' ? 'none' : options.fallback,
      enableVlmFallback: options.enableVlmFallback === true,
      minConfidence: 0.55,
      vlmFallbackMinConfidence: 0.55,
      fallbackWhen: ['local_unknown', 'local_no_actionable_target', 'local_conflict', 'ocr_unavailable', 'accessibility_unavailable', 'last_tool_failed'],
      localRules: {
        rewardKeywords: ['领取奖励'],
        taskEntryKeywords: ['去完成'],
        doneKeywords: ['全部完成'],
        contentKeywords: ['继续浏览'],
        popupRiskKeywords: ['授权'],
        safeCloseKeywords: ['关闭'],
        thirdPartyPackagePolicy: 'non_alipay_as_third_party'
      }
    }
  }
}

let localCalls = []
let localBuilder = new HybridObservationBuilder({
  toolRegistry: createRegistry(localCalls, {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '去完成', bounds: { left: 10, top: 20, right: 110, bottom: 80 }, clickable: true }] } },
    ocr: { results: [] }
  })
})
let localObservation = localBuilder.observe({ profile: createProfile() }, { round: 1, stageId: 'find_task', lastPerception: null, pageMayChanged: true })
assertTrue(localCalls.filter(function (call) { return call.name === 'vision.recognize' }).length === 0, '本地 actionable 时不应调用 VLM')
assertTrue(localObservation.perceptionSource === 'local', '本地命中时 perceptionSource 应为 local')
assertTrue(localObservation.perception && localObservation.perception.pageType === 'task_list', '应返回统一 perception')
assertTrue(localObservation.perception.certainty === 'actionable', '本地命中应保留 certainty')
assertTrue(typeof localObservation.perception.confidence === 'undefined', '本地统一 perception 不应包含 confidence')
assertTrue(localObservation.localPerception && localObservation.localPerception.source === 'local', '应保留 localPerception')
assertTrue(localObservation.vlmPerception === null, '未 fallback 时 vlmPerception 应为空')

let unknownCalls = []
let unknownBuilder = new HybridObservationBuilder({
  toolRegistry: createRegistry(unknownCalls, {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { results: [] }
  }, { parsed: { pageType: 'task_list', confidence: 0.88, visibleElements: [{ text: '去完成', center: [33, 44] }] } })
})
let unknownObservation = unknownBuilder.observe({ profile: createProfile() }, { round: 1, stageId: 'find_task', lastPerception: null, pageMayChanged: true })
assertTrue(!unknownCalls.some(function (call) { return call.name === 'vision.recognize' }), '默认关闭 VLM fallback 时本地 unknown 不应调用 VLM')
assertTrue(unknownObservation.perceptionSource === 'local', '默认关闭 fallback 时应保留本地感知')
assertTrue(unknownObservation.fallbackReason === 'local_unknown', '默认关闭 fallback 仍应记录 fallbackReason')
assertTrue(unknownObservation.perception.pageType === 'unknown', '默认关闭 fallback 时统一 perception 应使用本地 unknown')

let enabledFallbackCalls = []
let enabledFallbackBuilder = new HybridObservationBuilder({
  toolRegistry: createRegistry(enabledFallbackCalls, {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { results: [] }
  }, { parsed: { pageType: 'task_list', confidence: 0.88, visibleElements: [{ text: '去完成', center: [33, 44] }] } })
})
let enabledFallbackObservation = enabledFallbackBuilder.observe({ profile: createProfile({ enableVlmFallback: true }) }, { round: 1, stageId: 'find_task', lastPerception: null, pageMayChanged: true })
assertTrue(enabledFallbackCalls.some(function (call) { return call.name === 'vision.recognize' }), '显式开启 VLM fallback 时本地 unknown 应调用 VLM')
assertTrue(enabledFallbackObservation.perceptionSource === 'vlm_fallback', '显式开启 fallback 后 source 应为 vlm_fallback')
assertTrue(enabledFallbackObservation.fallbackReason === 'local_unknown', '显式开启 fallback 应记录 fallbackReason')
assertTrue(enabledFallbackObservation.perception.pageType === 'task_list', '显式开启 fallback 后统一 perception 应使用 VLM 结果')
assertTrue(typeof enabledFallbackObservation.perception.confidence === 'number', 'VLM fallback perception 可以包含 confidence')

let legacyFallbackCalls = []
let legacyFallbackBuilder = new HybridObservationBuilder({
  toolRegistry: createRegistry(legacyFallbackCalls, {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { results: [] }
  }, { parsed: { pageType: 'task_list', confidence: 0.88, visibleElements: [{ text: '去完成', center: [33, 44] }] } })
})
let legacyFallbackObservation = legacyFallbackBuilder.observe({ profile: createProfile({ fallback: 'vlm' }) }, { round: 1, stageId: 'find_task', lastPerception: null, pageMayChanged: true })
assertTrue(legacyFallbackCalls.some(function (call) { return call.name === 'vision.recognize' }), '旧配置 fallback=vlm 应继续启用 VLM fallback')
assertTrue(legacyFallbackObservation.perceptionSource === 'vlm_fallback', '旧配置 fallback=vlm 后 source 应为 vlm_fallback')

let noCoordinateCalls = []
let noCoordinateBuilder = new HybridObservationBuilder({
  toolRegistry: createRegistry(noCoordinateCalls, {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '去完成' }] } },
    ocr: { results: [] }
  })
})
let noCoordinateObservation = noCoordinateBuilder.observe({ profile: createProfile({ enableVlmFallback: true }) }, { round: 1, stageId: 'find_task', lastPerception: null, pageMayChanged: true })
assertTrue(noCoordinateCalls.some(function (call) { return call.name === 'vision.recognize' }), '显式开启 VLM fallback 时本地有任务入口但无可执行目标应 fallback')
assertTrue(noCoordinateObservation.fallbackReason === 'local_no_actionable_target', '无可执行目标应记录 local_no_actionable_target')

let riskCalls = []
let riskBuilder = new HybridObservationBuilder({
  toolRegistry: createRegistry(riskCalls, {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [{ text: '允许授权登录', bounds: { left: 1, top: 2, right: 3, bottom: 4 } }] } },
    ocr: { results: [] }
  }, { parsed: { pageType: 'task_list', confidence: 0.95, visibleElements: [{ text: '去完成', center: [33, 44] }] } })
})
let riskObservation = riskBuilder.observe({ profile: createProfile() }, { round: 1, stageId: 'find_task', lastPerception: null, pageMayChanged: true })
assertTrue(riskCalls.filter(function (call) { return call.name === 'vision.recognize' }).length === 0, '本地 risk/danger 不应调用 VLM 覆盖')
assertTrue(riskObservation.perceptionSource === 'local', '本地风险应保留 local perception')
assertTrue(riskObservation.perception.certainty === 'risk' && riskObservation.perception.riskLevel === 'danger', '本地风险应保留 risk/danger')

let failedVisionCalls = []
let failedVisionBuilder = new HybridObservationBuilder({
  toolRegistry: createRegistry(failedVisionCalls, {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { results: [] }
  }, { status: 'api_failed', error: 'api failed' })
})
let failedObservation = failedVisionBuilder.observe({ profile: createProfile({ enableVlmFallback: true }) }, { round: 1, stageId: 'find_task', lastPerception: null, pageMayChanged: true })
assertTrue(failedObservation.perceptionSource === 'local', 'VLM 失败时应回退保留 local perception')
assertTrue(failedObservation.localPerception.warnings.indexOf('vlm_fallback_failed') >= 0, 'VLM 失败应写入本地 warning')

let lowVlmCalls = []
let lowVlmBuilder = new HybridObservationBuilder({
  toolRegistry: createRegistry(lowVlmCalls, {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { results: [] }
  }, { parsed: { pageType: 'task_list', confidence: 0.2, visibleElements: [{ text: '去完成', center: [33, 44] }] } })
})
let lowVlmObservation = lowVlmBuilder.observe({ profile: createProfile({ enableVlmFallback: true }) }, { round: 1, stageId: 'find_task', lastPerception: null, pageMayChanged: true })
assertTrue(lowVlmObservation.perceptionSource === 'local', 'VLM fallback 低置信度时不应覆盖本地感知')
assertTrue(lowVlmObservation.localPerception.warnings.indexOf('vlm_fallback_low_confidence') >= 0, 'VLM 低置信度应写入 warning')

let ocrUnavailableCalls = []
let ocrUnavailableBuilder = new HybridObservationBuilder({
  toolRegistry: createRegistry(ocrUnavailableCalls, {
    packageName: 'com.eg.android.AlipayGphone',
    accessibility: { snapshot: { widgets: [] } },
    ocr: { error: 'ocr failed' }
  })
})
let ocrUnavailableObservation = ocrUnavailableBuilder.observe({ profile: createProfile() }, { round: 1, stageId: 'find_task', lastPerception: null, pageMayChanged: true })
assertTrue(ocrUnavailableObservation.fallbackReason === 'ocr_unavailable', 'OCR 不可用应作为 fallback reason')

console.log('HybridObservationBuilder local-first 测试通过')
