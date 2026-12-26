function getCommonFunctions () {
  let singletonRequire = require('../../SingletonRequirer.js')(runtime, global)
  return singletonRequire('CommonFunction')
}

function imageToBase64 (image) {
  if (!image || typeof images === 'undefined') return ''
  return images.toBase64(image)
}

module.exports = [{
  name: 'screen.capture',
  description: '获取当前屏幕截图，按需返回 base64。',
  schema: {
    type: 'object',
    properties: {
      base64: { type: 'boolean' },
      errorLimit: { type: 'number' },
      captureGap: { type: 'number' }
    }
  },
  executor: function (args) {
    let commonFunctions = getCommonFunctions()
    let screen = commonFunctions.captureScreen(args.errorLimit || 3, false, args.captureGap)
    if (!screen) {
      throw new Error('截图失败')
    }
    return {
      width: screen.width,
      height: screen.height,
      imageBase64: args.base64 ? imageToBase64(screen) : ''
    }
  }
}]
