function safeCall (fn, fallback) {
  try {
    return fn()
  } catch (e) {
    return fallback
  }
}

function getDeviceInfo () {
  return {
    width: typeof device !== 'undefined' ? device.width : 0,
    height: typeof device !== 'undefined' ? device.height : 0,
    sdkInt: typeof device !== 'undefined' ? device.sdkInt : 0
  }
}

module.exports = [{
  name: 'state.observe',
  description: '获取轻量页面状态摘要。',
  schema: {
    type: 'object',
    properties: {
      includeOcr: { type: 'boolean' },
      includeAccessibility: { type: 'boolean' },
      includeVision: { type: 'boolean' },
      ocrRegex: { type: ['string', 'null'] },
      accessibilityText: { type: ['string', 'null'] },
      visionPrompt: { type: ['string', 'null'] }
    }
  },
  executor: function (args) {
    let registry = require('../ToolRegistry.js')
    let state = {
      screen: getDeviceInfo(),
      packageName: safeCall(function () { return currentPackage() }, ''),
      activity: safeCall(function () { return currentActivity() }, ''),
      accessibility: { widgets: [] },
      ocr: { results: [] },
      vision: {}
    }
    if (args.includeAccessibility) {
      let snapshotResult = registry.invoke('accessibility.snapshot', { maxItems: 40, includeBounds: true })
      let findResult = null
      if (args.accessibilityText) {
        findResult = registry.invoke('accessibility.find', { text: args.accessibilityText, timeout: 500 })
      }
      state.accessibility = {
        snapshot: snapshotResult.success ? snapshotResult.data : null,
        find: findResult && findResult.success ? findResult.data : null,
        error: snapshotResult.success ? (findResult && !findResult.success ? findResult.error : '') : snapshotResult.error
      }
    }
    if (args.includeOcr) {
      let ocrResult = registry.invoke('ocr.recognize', { regex: args.ocrRegex || null })
      state.ocr = ocrResult.success ? ocrResult.data : { results: [], error: ocrResult.error }
    }
    if (args.includeVision && args.visionPrompt) {
      let visionResult = registry.invoke('vision.recognize', { prompt: args.visionPrompt })
      state.vision = visionResult.success ? visionResult.data : { error: visionResult.error }
    }
    return state
  }
}]
