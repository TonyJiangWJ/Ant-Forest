function getCommonFunctions () {
  let singletonRequire = require('../../SingletonRequirer.js')(runtime, global)
  return singletonRequire('CommonFunction')
}

function boundsToJson (bounds) {
  if (!bounds) return null
  return {
    left: bounds.left,
    top: bounds.top,
    right: bounds.right,
    bottom: bounds.bottom
  }
}

module.exports = [{
  name: 'ocr.recognize',
  description: '调用本地 OCR 识别屏幕文字并返回坐标。',
  schema: {
    type: 'object',
    properties: {
      region: { type: ['array', 'null'], items: { type: 'number' } },
      regex: { type: ['string', 'null'] },
      showDetail: { type: 'boolean' }
    }
  },
  executor: function (args) {
    let localOcrUtil = require('../../LocalOcrUtil.js')
    if (!localOcrUtil.enabled) {
      return { enabled: false, results: [] }
    }
    let screen = getCommonFunctions().captureScreen(3)
    if (!screen) throw new Error('截图失败，无法 OCR')
    let results = localOcrUtil.recognizeWithBounds(screen, args.region || null, args.regex || null, args.showDetail)
    return {
      enabled: true,
      type: localOcrUtil.type,
      results: (results || []).map(function (item) {
        return {
          label: item.label || item.text || '',
          bounds: boundsToJson(item.bounds || item.frame || item)
        }
      })
    }
  }
}]
