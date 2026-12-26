// 仅供 AutoJS 手工联网诊断；请求统一经 VisionClient，不另建 HTTP 或凭证回退链路。
let BigModelVisionApiSettings = require('../../lib/agent/Settings.js')
let BigModelVisionApiClient = require('../../lib/agent/model/VisionClient.js').VisionClient

console.show()
console.log('智谱视觉模型 API 可用性测试')
console.log('注意：会读取配置和测试图片并联网；诊断文件仅保存状态摘要，不保存凭证或原始请求响应。')

threads.start(function () {
  runBigModelVisionApiTest()
})

function runBigModelVisionApiTest () {
  let image = null
  try {
    let configModule = require('../../config.js')(runtime, global)
    let settings = BigModelVisionApiSettings.resolve((configModule.config || {}).agent_settings)
    if (settings.vision.provider !== 'bigmodel') {
      console.error('请先将 agent_settings.vision.provider 配置为 bigmodel；不会切换目标或借用其他凭证。')
      return
    }
    // 只限制本次诊断快照的等待时间，不修改持久化设置或启用门禁。
    settings.vision.timeoutSeconds = Math.min(settings.vision.timeoutSeconds, 60)
    let client = new BigModelVisionApiClient({ settings: settings })
    let workPath = resolveBigModelVisionApiWorkPath()
    let imagePath = resolveBigModelVisionApiImagePath(workPath)
    if (!imagePath) {
      console.error('未找到测试图片，请放置 bigmodel_vision_test.png 或 .jpg 到 test/agent/。')
      return
    }
    image = images.read(imagePath)
    if (!image) {
      console.error('读取测试图片失败。')
      return
    }

    console.log('开始网络请求，最长等待 ' + settings.vision.timeoutSeconds + ' 秒...')
    let result = client.recognizeWithBounds(image, null,
      '请描述这张图片，并判断图片中是否存在可点击按钮或二维码。') || {}
    // 只投影布尔值/数值；响应和异常可能回显认证信息，不能直接写入诊断输出。
    let hasText = !!(result.text || result.content || result.rawText)
    let hasCoordinate = !!(result.coordinate || result.coordinates)
    let hasError = !!(result.error || result.parseError || (result.rawResponse && result.rawResponse.error))
    let summary = {
      provider: 'bigmodel',
      apiKeySource: 'agent_settings.vision.apiKey',
      timeoutSeconds: settings.vision.timeoutSeconds,
      success: !hasError && (hasText || hasCoordinate),
      hasText: hasText,
      hasCoordinate: hasCoordinate,
      hasError: hasError
    }
    files.write(workPath + '/test/agent/bigmodel_vision_api_summary.json', JSON.stringify(summary, null, 2))
    console.log('诊断摘要：' + JSON.stringify(summary))
    toastLog(summary.success ? '智谱视觉 API 测试通过' : '智谱视觉 API 失败或未返回有效识别结果')
  } catch (e) {
    console.error('智谱视觉 API 测试异常；请检查配置、图片和网络。为保护凭证，不输出原始异常。')
  } finally {
    if (image) image.recycle()
  }
}

function resolveBigModelVisionApiWorkPath () {
  let currentPath = files.cwd()
  if (files.exists(currentPath + '/main.js')) return currentPath
  let paths = currentPath.split('/')
  while (paths.length > 0) {
    paths = paths.slice(0, paths.length - 1)
    currentPath = paths.join('/') || '/'
    if (files.exists(currentPath + '/main.js')) return currentPath
  }
  return files.cwd()
}

function getBigModelVisionApiImageCandidates (workPath) {
  return [
    workPath + '/test/agent/bigmodel_vision_test.png',
    workPath + '/test/agent/bigmodel_vision_test.jpg',
    workPath + '/test/originImg.png',
    workPath + '/resources/alipay_qrcode.png',
    workPath + '/resources/hongbao_qrcode.png',
    workPath + '/resources/wechat_qrcode.png'
  ]
}

function resolveBigModelVisionApiImagePath (workPath) {
  let candidates = getBigModelVisionApiImageCandidates(workPath)
  for (let i = 0; i < candidates.length; i++) {
    if (files.exists(candidates[i])) return candidates[i]
  }
  return ''
}
