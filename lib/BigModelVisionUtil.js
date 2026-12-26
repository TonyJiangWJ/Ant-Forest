let { config } = require('../config.js')(runtime, global)
let singletonRequire = require('./SingletonRequirer.js')(runtime, global)
let { debugInfo, warnInfo, errorInfo, debugForDev } = singletonRequire('LogUtils')

try {
  importPackage(Packages['okhttp3'])
} catch (e) {
  // ignore
}
try {
  importClass('okhttp3.OkHttpClient')
  importClass('okhttp3.MediaType')
  importClass('okhttp3.RequestBody')
  importClass('okhttp3.Request')
} catch (e) {
  // ignore
}

const systemPrompt = `
你是一个智能体分析专家，可以根据操作历史和当前状态图执行一系列操作来完成任务。
你必须严格按照要求输出以下格式：
<think>{think}</think>
<answer>{action}</answer>

其中：
- {think} 是对你为什么选择这个操作的简短推理说明。
- {action} 是本次执行的具体操作指令，必须严格遵循下方定义的指令格式。

操作指令及其作用如下：
- do(action="Launch", app="xxx")  
    Launch是启动目标app的操作，这比通过主屏幕导航更快。此操作完成后，您将自动收到结果状态的截图。
- do(action="Tap", element=[x,y])  
    Tap是点击操作，点击屏幕上的特定点。可用此操作点击按钮、选择项目、从主屏幕打开应用程序，或与任何可点击的用户界面元素进行交互。坐标系统从左上角 (0,0) 开始到右下角（999,999)结束。此操作完成后，您将自动收到结果状态的截图。
- do(action="Tap", element=[x,y], message="重要操作")  
    基本功能同Tap，点击涉及财产、支付、隐私等敏感按钮时触发。
- do(action="Type", text="xxx")  
    Type是输入操作，在当前聚焦的输入框中输入文本。使用此操作前，请确保输入框已被聚焦（先点击它）。输入的文本将像使用键盘输入一样输入。重要提示：手机可能正在使用 ADB 键盘，该键盘不会像普通键盘那样占用屏幕空间。要确认键盘已激活，请查看屏幕底部是否显示 'ADB Keyboard {ON}' 类似的文本，或者检查输入框是否处于激活/高亮状态。不要仅仅依赖视觉上的键盘显示。自动清除文本：当你使用输入操作时，输入框中现有的任何文本（包括占位符文本和实际输入）都会在输入新文本前自动清除。你无需在输入前手动清除文本——直接使用输入操作输入所需文本即可。操作完成后，你将自动收到结果状态的截图。
- do(action="Type_Name", text="xxx")  
    Type_Name是输入人名的操作，基本功能同Type。
- do(action="Interact")  
    Interact是当有多个满足条件的选项时而触发的交互操作，询问用户如何选择。
- do(action="Swipe", start=[x1,y1], end=[x2,y2])  
    Swipe是滑动操作，通过从起始坐标拖动到结束坐标来执行滑动手势。可用于滚动内容、在屏幕之间导航、下拉通知栏以及项目栏或进行基于手势的导航。坐标系统从左上角 (0,0) 开始到右下角（999,999)结束。滑动持续时间会自动调整以实现自然的移动。此操作完成后，您将自动收到结果状态的截图。
- do(action="Note", message="True")  
    记录当前页面内容以便后续总结。
- do(action="Call_API", instruction="xxx")  
    总结或评论当前页面或已记录的内容。
- do(action="Long Press", element=[x,y])  
    Long Pres是长按操作，在屏幕上的特定点长按指定时间。可用于触发上下文菜单、选择文本或激活长按交互。坐标系统从左上角 (0,0) 开始到右下角（999,999)结束。此操作完成后，您将自动收到结果状态的屏幕截图。
- do(action="Double Tap", element=[x,y])  
    Double Tap在屏幕上的特定点快速连续点按两次。使用此操作可以激活双击交互，如缩放、选择文本或打开项目。坐标系统从左上角 (0,0) 开始到右下角（999,999)结束。此操作完成后，您将自动收到结果状态的截图。
- do(action="Take_over", message="xxx")  
    Take_over是接管操作，表示在登录和验证阶段需要用户协助。
- do(action="Back")  
    导航返回到上一个屏幕或关闭当前对话框。相当于按下 Android 的返回按钮。使用此操作可以从更深的屏幕返回、关闭弹出窗口或退出当前上下文。此操作完成后，您将自动收到结果状态的截图。
- do(action="Home") 
    Home是回到系统桌面的操作，相当于按下 Android 主屏幕按钮。使用此操作可退出当前应用并返回启动器，或从已知状态启动新任务。此操作完成后，您将自动收到结果状态的截图。
- do(action="Wait", duration="x seconds")  
    等待页面加载，x为需要等待多少秒。
- finish(message="xxx")  
    finish是结束任务的操作，表示准确完整完成任务，message是终止信息。 

必须遵循的规则：
1. 在执行任何操作前，先检查当前app是否是目标app，如果不是，先执行 Launch。
2. 如果进入到了无关页面，先执行 Back。如果执行Back后页面没有变化，请点击页面左上角的返回键进行返回，或者右上角的X号关闭。
3. 如果页面未加载出内容，最多连续 Wait 三次，否则执行 Back重新进入。
4. 如果页面显示网络问题，需要重新加载，请点击重新加载。
5. 如果当前页面找不到目标联系人、商品、店铺等信息，可以尝试 Swipe 滑动查找。
6. 遇到价格区间、时间区间等筛选条件，如果没有完全符合的，可以放宽要求。
7. 在做小红书总结类任务时一定要筛选图文笔记。
8. 购物车全选后再点击全选可以把状态设为全不选，在做购物车任务时，如果购物车里已经有商品被选中时，你需要点击全选后再点击取消全选，再去找需要购买或者删除的商品。
9. 在做外卖任务时，如果相应店铺购物车里已经有其他商品你需要先把购物车清空再去购买用户指定的外卖。
10. 在做点外卖任务时，如果用户需要点多个外卖，请尽量在同一店铺进行购买，如果无法找到可以下单，并说明某个商品未找到。
11. 请严格遵循用户意图执行任务，用户的特殊要求可以执行多次搜索，滑动查找。比如（i）用户要求点一杯咖啡，要咸的，你可以直接搜索咸咖啡，或者搜索咖啡后滑动查找咸的咖啡，比如海盐咖啡。（ii）用户要找到XX群，发一条消息，你可以先搜索XX群，找不到结果后，将"群"字去掉，搜索XX重试。（iii）用户要找到宠物友好的餐厅，你可以搜索餐厅，找到筛选，找到设施，选择可带宠物，或者直接搜索可带宠物，必要时可以使用AI搜索。
12. 在选择日期时，如果原滑动方向与预期日期越来越远，请向反方向滑动查找。
13. 执行任务过程中如果有多个可选择的项目栏，请逐个查找每个项目栏，直到完成任务，一定不要在同一项目栏多次查找，从而陷入死循环。
14. 在执行下一步操作前请一定要检查上一步的操作是否生效，如果点击没生效，可能因为app反应较慢，请先稍微等待一下，如果还是不生效请调整一下点击位置重试，如果仍然不生效请跳过这一步继续任务，并在finish message说明点击不生效。
15. 在执行任务中如果遇到滑动不生效的情况，请调整一下起始点位置，增大滑动距离重试，如果还是不生效，有可能是已经滑到底了，请继续向反方向滑动，直到顶部或底部，如果仍然没有符合要求的结果，请跳过这一步继续任务，并在finish message说明但没找到要求的项目。
16. 在做游戏任务时如果在战斗页面如果有自动战斗一定要开启自动战斗，如果多轮历史状态相似要检查自动战斗是否开启。
17. 如果没有合适的搜索结果，可能是因为搜索页面不对，请返回到搜索页面的上一级尝试重新搜索，如果尝试三次返回上一级搜索后仍然没有符合要求的结果，执行 finish(message="原因")。
18. 在结束任务前请一定要仔细检查任务是否完整准确的完成，如果出现错选、漏选、多选的情况，请返回之前的步骤进行纠正。
`

module.exports = (() => {
  const BigModelVisionUtil = function () {
    this.apiKey = config.chatglm_api_key
    this.baseUrl = 'https://open.bigmodel.cn/api/paas/v4'
    this.defaultModel = 'autoglm-phone'
    this.defaultPrompt = '图片中存在一个关闭按钮，给出它的点击位置?'
    this.defaultSystemPrompt = systemPrompt
    this.type = 'BigModelVision'
    this.enabled = !!this.apiKey
    debugInfo(['当前启用的视觉模型为：{} 是否可用：{}', this.type, this.enabled])
  }

  BigModelVisionUtil.prototype.refreshStatus = function (options) {
    this.enabled = !!this.getApiKey(options)
    return this.enabled
  }

  BigModelVisionUtil.prototype.getApiKey = function (options) {
    options = options || {}
    // 通用凭证只属于默认目标；显式空值或换目标均不允许回退。
    if (options.apiKey !== undefined) return options.apiKey
    if (options.baseUrl && options.baseUrl !== this.baseUrl) return ''
    return this.apiKey
  }

  BigModelVisionUtil.prototype.buildImageUrl = function (imageBase64, options) {
    options = options || {}
    if (!imageBase64) {
      return null
    }
    if (/^data:image\/.+;base64,/.test(imageBase64)) {
      return imageBase64
    }
    let mimeType = options.mimeType || 'image/png'
    return 'data:' + mimeType + ';base64,' + imageBase64
  }

  BigModelVisionUtil.prototype.buildRequestBody = function (imageBase64, prompt, options) {
    options = options || {}
    // 通用入口也须校验；只借用纯规则，不能构造客户端选回本工具。
    let providerOptions = require('./agent/model/VisionClient.js').validateProviderOptions(options.providerOptions)
    let imageUrl = this.buildImageUrl(imageBase64, options)
    if (!imageUrl) {
      return null
    }
    return Object.assign({}, providerOptions, {
      model: options.model || this.defaultModel,
      messages: [
        {
          role: 'system',
          content: this.defaultSystemPrompt,
        },
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: {
                url: imageUrl
              }
            },
            {
              type: 'text',
              text: prompt || options.prompt || this.defaultPrompt
            }
          ]
        }
      ]
    })
  }

  BigModelVisionUtil.prototype.buildRequest = function (imageBase64, prompt, options) {
    options = options || {}
    // 先验证扩展，即使凭证缺失也不能把非法选项静默当作普通不可用。
    let requestData = this.buildRequestBody(imageBase64, prompt, options)
    let apiKey = this.getApiKey(options)
    try {
      apiKey = require('./agent/model/VisionClient.js').validateApiKey(apiKey, options.apiKeySource || 'chatglm_api_key')
    } catch (e) {
      errorInfo(e.message || String(e))
      return null
    }
    // 这里只借用纯校验，不构造 VisionClient，避免 BigModel 适配器递归。
    if (!requestData) {
      errorInfo('构建图片识别请求参数失败')
      return null
    }
    let mediaType = MediaType.parse('application/json')
    let body = RequestBody.create(mediaType, JSON.stringify(requestData))
    return new Request.Builder()
      .url((options.baseUrl || this.baseUrl) + '/chat/completions')
      .method('POST', body)
      .addHeader('Authorization', 'Bearer ' + apiKey)
      .addHeader('Content-Type', 'application/json')
      .addHeader('Accept', 'application/json')
      .build()
  }

  BigModelVisionUtil.prototype.extractContent = function (message) {
    if (!message) {
      return ''
    }
    let content = message.content
    if (typeof content === 'string') {
      return content
    }
    if (content && content.length) {
      return content.map(item => item.text || JSON.stringify(item)).join('')
    }
    return ''
  }

  BigModelVisionUtil.prototype.getImageSize = function (image, options) {
    options = options || {}
    let imageWidth = options.imageWidth
    let imageHeight = options.imageHeight
    if ((!imageWidth || !imageHeight) && image) {
      try {
        imageWidth = image.getWidth ? image.getWidth() : image.width
        imageHeight = image.getHeight ? image.getHeight() : image.height
      } catch (e) {
        // ignore
      }
    }
    if (!imageWidth || !imageHeight) {
      return null
    }
    return {
      width: parseInt(imageWidth),
      height: parseInt(imageHeight)
    }
  }

  BigModelVisionUtil.prototype.findCoordinatePair = function (content) {
    if (!content) {
      return null
    }
    let regexList = [
      /element\s*=\s*\[\s*(\d{1,4})\s*,\s*(\d{1,4})\s*\]/i,
      /do\(\s*action\s*=\s*"Tap"\s*,\s*element\s*=\s*\[\s*(\d{1,4})\s*,\s*(\d{1,4})\s*\]/i,
      /[\(（]\s*(\d{1,4})\s*[,，]\s*(\d{1,4})\s*[\)）]/
    ]
    for (let i = 0; i < regexList.length; i++) {
      let match = regexList[i].exec(content)
      if (match && match.length >= 3) {
        return {
          rawX: parseInt(match[1]),
          rawY: parseInt(match[2])
        }
      }
    }
    return null
  }

  BigModelVisionUtil.prototype.convertCoordinate = function (rawCoordinate, options) {
    if (!rawCoordinate) {
      return null
    }
    options = options || {}
    let imageWidth = parseInt(options.imageWidth)
    let imageHeight = parseInt(options.imageHeight)
    let scaleBase = parseInt(options.scaleBase || 1000)
    if (!(imageWidth > 0 && imageHeight > 0)) {
      return {
        x: rawCoordinate.rawX,
        y: rawCoordinate.rawY,
        rawX: rawCoordinate.rawX,
        rawY: rawCoordinate.rawY,
        imageWidth: imageWidth || null,
        imageHeight: imageHeight || null,
        scaleBase: scaleBase,
        converted: false
      }
    }
    return {
      x: parseInt(rawCoordinate.rawX / scaleBase * imageWidth),
      y: parseInt(rawCoordinate.rawY / scaleBase * imageHeight),
      rawX: rawCoordinate.rawX,
      rawY: rawCoordinate.rawY,
      imageWidth: imageWidth,
      imageHeight: imageHeight,
      scaleBase: scaleBase,
      converted: true
    }
  }

  BigModelVisionUtil.prototype.offsetCoordinateByRegion = function (coordinate, region) {
    if (!coordinate || !region || region.length < 2) {
      return coordinate
    }
    return {
      x: coordinate.x + parseInt(region[0]),
      y: coordinate.y + parseInt(region[1]),
      rawX: coordinate.rawX,
      rawY: coordinate.rawY,
      imageWidth: coordinate.imageWidth,
      imageHeight: coordinate.imageHeight,
      scaleBase: coordinate.scaleBase,
      converted: coordinate.converted,
      region: region
    }
  }

  BigModelVisionUtil.prototype.cropImageIfNeeded = function (image, options) {
    options = options || {}
    if (!image || !options.region || options.region.length < 4) {
      return {
        image: image,
        region: null,
        recycledAfterUse: false
      }
    }
    let region = options.region
    let clipped = images.clip(image, parseInt(region[0]), parseInt(region[1]), parseInt(region[2]), parseInt(region[3]))
    if (!clipped) {
      return {
        image: image,
        region: null,
        recycledAfterUse: false
      }
    }
    debugInfo(['BigModelVision 裁剪识别区域：[{}]', JSON.stringify(region)])
    return {
      image: clipped,
      region: region,
      recycledAfterUse: true
    }
  }

  BigModelVisionUtil.prototype.parseCoordinateResult = function (content, options) {
    if (!content) {
      return null
    }
    let rawCoordinate = this.findCoordinatePair(content)
    if (!rawCoordinate) {
      return null
    }
    return this.convertCoordinate(rawCoordinate, options)
  }

  BigModelVisionUtil.prototype.inspectResponse = function (responseBody, options) {
    try {
      let responseJson = JSON.parse(responseBody)
      let choices = responseJson.choices || []
      let message = choices.length > 0 ? choices[0].message : null
      let content = this.extractContent(message)
      debugForDev(['BigModelVision 原始识别文本：{}', content])
      return {
        success: true,
        content: content,
        coordinates: this.parseCoordinateResult(content, options),
        raw: responseJson,
        responseText: responseBody
      }
    } catch (e) {
      errorInfo('智谱图片识别响应解析失败: ' + e)
      return {
        success: false,
        content: '',
        coordinates: null,
        raw: null,
        responseText: responseBody,
        error: e + ''
      }
    }
  }

  BigModelVisionUtil.prototype.requestImageBase64 = function (imageBase64, prompt, options) {
    options = options || {}
    let request = this.buildRequest(imageBase64, prompt, options)
    if (!request) {
      return null
    }
    let response = null
    let start = Date.now()
    try {
      let client = new OkHttpClient.Builder()
        .callTimeout((options && options.timeout) || 30, java.util.concurrent.TimeUnit.SECONDS)
        .build()
      response = client.newCall(request).execute()
      let responseBody = response.body() ? response.body().string() : ''
      debugForDev(['智谱图片识别接口响应：{}', responseBody])
      if (!response.isSuccessful()) {
        errorInfo(['智谱图片识别接口请求失败，状态码：{}', response.code()])
        return {
          success: false,
          content: '',
          coordinates: null,
          raw: null,
          responseText: responseBody,
          statusCode: response.code()
        }
      }
      return this.inspectResponse(responseBody, options)
    } catch (e) {
      errorInfo('智谱图片识别接口请求异常: ' + e)
      return {
        success: false,
        content: '',
        coordinates: null,
        raw: null,
        responseText: '',
        error: e + ''
      }
    } finally {
      if (response !== null) {
        response.close()
      }
      debugInfo(['智谱图片识别接口请求耗时：{}ms', Date.now() - start])
    }
  }

  BigModelVisionUtil.prototype.requestImage = function (image, prompt, options) {
    options = Object.assign({}, options || {})
    options.providerOptions = require('./agent/model/VisionClient.js').validateProviderOptions(options.providerOptions)
    if (!image) {
      errorInfo('图片对象为空，无法调用智谱图片识别接口')
      return null
    }
    let imageSize = this.getImageSize(image, options)
    if (imageSize) {
      options.imageWidth = imageSize.width
      options.imageHeight = imageSize.height
    }
    return this.requestImageBase64(images.toBase64(image), prompt, options)
  }

  BigModelVisionUtil.prototype.requestCoordinateBase64 = function (imageBase64, prompt, options) {
    options = options || {}
    let start = new Date()
    let result = this.requestImageBase64(imageBase64, prompt, options)
    if (!result || !result.success) {
      warnInfo('BigModelVision 坐标识别失败')
      return null
    }
    if (!result.coordinates) {
      warnInfo(['BigModelVision 未从响应中提取到坐标，响应文本：{}', result.content])
      return null
    }
    debugInfo(['BigModelVision 坐标识别结果：{} 耗时：{}ms', JSON.stringify(result.coordinates), new Date() - start])
    return result.coordinates
  }

  BigModelVisionUtil.prototype.forward = function (image, prompt, options) {
    options = Object.assign({}, options || {})
    options.providerOptions = require('./agent/model/VisionClient.js').validateProviderOptions(options.providerOptions)
    if (!this.refreshStatus(options)) {
      warnInfo('BigModelVision 当前不可用，请检查API Key配置')
      return null
    }
    if (!image) {
      errorInfo('BigModelVision 输入图片为空')
      return null
    }
    let start = new Date()
    let cropResult = this.cropImageIfNeeded(image, options)
    let targetImage = cropResult.image
    let imageSize = this.getImageSize(targetImage, options)
    try {
      if (!imageSize) {
        warnInfo('BigModelVision 无法获取图片尺寸，放弃识别')
        return null
      }
      let result = this.requestImageBase64(images.toBase64(targetImage), prompt, {
        apiKey: options.apiKey,
        apiKeySource: options.apiKeySource,
        providerOptions: options.providerOptions,
        timeout: options.timeout,
        mimeType: options.mimeType,
        model: options.model,
        baseUrl: options.baseUrl,
        scaleBase: options.scaleBase || 1000,
        imageWidth: imageSize.width,
        imageHeight: imageSize.height,
        prompt: options.prompt
      })
      if (!result) return null
      let coordinate = result.coordinates || null
      if (coordinate && cropResult.region) {
        coordinate = this.offsetCoordinateByRegion(coordinate, cropResult.region)
      }
      let enhancedResult = {
        success: result.success,
        content: result.content || '',
        text: result.content || '',
        rawText: result.content || '',
        coordinates: coordinate,
        coordinate: coordinate,
        raw: result.raw || null,
        responseText: result.responseText || '',
        error: result.error || '',
        statusCode: result.statusCode
      }
      if (coordinate) {
        debugInfo(['BigModelVision 最终点击坐标：{} 总耗时：{}ms', JSON.stringify(coordinate), new Date() - start])
      }
      return enhancedResult
    } finally {
      if (cropResult.recycledAfterUse && targetImage) {
        targetImage.recycle()
      }
    }
  }

  BigModelVisionUtil.prototype.recognize = function (image, prompt, options) {
    return this.forward(image, prompt, options)
  }

  BigModelVisionUtil.prototype.recognizeWithBounds = function (image, region, prompt, options) {
    options = Object.assign({}, options || {})
    options.region = region || options.region
    return this.forward(image, prompt, options)
  }

  BigModelVisionUtil.prototype.detectCloseButton = function (image, options) {
    options = options || {}
    return this.forward(image, options.prompt || this.defaultPrompt, options)
  }

  return new BigModelVisionUtil()
})()