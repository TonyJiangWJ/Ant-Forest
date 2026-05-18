let { config } = require('../config.js')(runtime, global)
let singletonRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let { logInfo, errorInfo } = singletonRequire('LogUtils')
let bigModelVisionUtil = require('../lib/BigModelVisionUtil.js')

console.show()

let TEST_IMAGE_CANDIDATES = [
  './bigmodel_test_image.png',
  './bigmodel_test_image.jpg',
  './bigmodel_test_image.jpeg',
  './bigmodel_test_image.webp',
  './大模型识图测试图片.png',
  './大模型识图测试图片.jpg',
  './大模型识图测试图片.jpeg',
  './大模型识图测试图片.webp'
]
let RESULT_FILE_PATH = files.path('./bigmodel_vision_result.json')

let prompt = '图片中存在一个关闭按钮，给出它的点击位置?'
let imagePath = resolveTestImagePath()
if (!imagePath) {
  let tips = '未找到测试图片，请将图片放到以下任一位置：\n' + TEST_IMAGE_CANDIDATES.join('\n')
  errorInfo(tips, true)
  exit()
}

logInfo(['使用测试图片：{}', imagePath], true)
let image = images.read(imagePath)
if (!image) {
  errorInfo(['读取测试图片失败：{}', imagePath], true)
  exit()
}

let imageBase64 = null
try {
  imageBase64 = images.toBase64(image)
  let mimeType = resolveMimeType(imagePath)
  let imageWidth = image.getWidth ? image.getWidth() : image.width
  let imageHeight = image.getHeight ? image.getHeight() : image.height
  logInfo(['开始调用 BigModel 图片识别接口，mimeType: {}', mimeType], true)
  let result = bigModelVisionUtil.requestImageBase64(imageBase64, prompt, {
    mimeType: mimeType,
    timeout: 60,
    model: 'autoglm-phone',
    apiKey: config.chatglm_api_key,
    imageWidth: imageWidth,
    imageHeight: imageHeight
  })
  let output = {
    imagePath: imagePath,
    imageWidth: imageWidth,
    imageHeight: imageHeight,
    prompt: prompt,
    requestBase64Prefix: bigModelVisionUtil.buildImageUrl(imageBase64, { mimeType: mimeType }).substring(0, 64),
    result: result
  }
  files.write(RESULT_FILE_PATH, JSON.stringify(output, null, 2))
  logInfo(['识别结果已写入：{}', RESULT_FILE_PATH], true)
  console.log(JSON.stringify(output, null, 2))
  toastLog('执行完成，请查看控制台和结果文件')
} catch (e) {
  errorInfo(['测试执行异常：{}', e], true)
  console.error(e)
} finally {
  image.recycle()
}

function resolveTestImagePath () {
  for (let i = 0; i < TEST_IMAGE_CANDIDATES.length; i++) {
    let targetPath = files.path(TEST_IMAGE_CANDIDATES[i])
    if (files.exists(targetPath)) {
      return targetPath
    }
  }
  return null
}

function resolveMimeType (imagePath) {
  let lowerCasePath = (imagePath || '').toLowerCase()
  if (lowerCasePath.endsWith('.jpg') || lowerCasePath.endsWith('.jpeg')) {
    return 'image/jpeg'
  }
  if (lowerCasePath.endsWith('.webp')) {
    return 'image/webp'
  }
  return 'image/png'
}