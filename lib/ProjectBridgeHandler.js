let singletonRequire = require('./SingletonRequirer.js')(runtime, global)
let FileUtils = singletonRequire('FileUtils')
let commonFunctions = singletonRequire('CommonFunction')
let AntForestDao = singletonRequire('AntForestDao')
let floatyInstance = singletonRequire('FloatyUtil')
let formatDate = require('../lib/DateUtil.js')
let TTSUtil = singletonRequire('TTSUtil')
let { changeAccount, inspectMainAccountAvatar } = require('../lib/AlipayAccountManage.js')
AntForestDao.init()
module.exports = function (BaseHandler, postMessageToWebView) {
  let aiBridgeConfig = require('../config.js')(runtime, global).config
  let aiBridgeRules = require('./AIRequestConfig.js')
  function aiBridgeReply (aiCallbackId, aiAction) {
    try {
      postMessageToWebView({ callbackId: aiCallbackId, data: { success: true, data: aiAction() } })
    } catch (aiBridgeError) {
      postMessageToWebView({
        callbackId: aiCallbackId,
        data: {
          success: false,
          error: {
            code: aiBridgeError.code || 'AI_STORAGE_ERROR',
            message: aiBridgeError.code ? aiBridgeError.message : 'AI 配置操作失败，请重新加载',
            fieldErrors: aiBridgeError.fieldErrors || {}
          }
        }
      })
    }
  }
  BaseHandler.loadAIRequestConfig = (aiData, aiCallbackId) => aiBridgeReply(aiCallbackId, () => {
    return aiBridgeRules.toPublicView(aiBridgeConfig.loadAIRequestConfig())
  })
  // 校验、凭据确认与加密写入由配置层统一负责，Bridge 不维护第二份存储逻辑。
  // 通知仅带 revision；通知失败不否定已完成的保存，答题请求仍会重新读取。
  BaseHandler.saveAIRequestConfig = (aiData, aiCallbackId) => aiBridgeReply(aiCallbackId, () => {
    let aiSavedRecord = aiBridgeConfig.saveAIRequestConfig(aiData)
    try {
      singletonRequire('ProcessShare')
        .setBufferSize(2048 * 1024)
        .postInfo(JSON.stringify({ ai_request_config: aiSavedRecord.revision }), '.configShare')
    } catch (aiNotifyError) {
      console.warn('AI 配置已保存，广播失败；请求时会重新读取')
    }
    return aiBridgeRules.toPublicView(aiSavedRecord)
  })
  // 普通加载与保存只返回公开视图；明文仅经主动显隐入口返回，
  // 并核对页面 revision，避免将新记录的 Key 配到旧页面状态。
  BaseHandler.revealAIRequestApiKey = (aiData, aiCallbackId) => aiBridgeReply(aiCallbackId, () => {
    let aiRevealRecord = aiBridgeConfig.loadAIRequestConfig()
    if (!aiData || aiData.expectedRevision !== aiRevealRecord.revision) {
      throw aiBridgeRules.error('', '配置已变更，请重新加载', 'AI_CONFIG_CONFLICT')
    }
    return { apiKey: aiRevealRecord.apiKey }
  })
  // 每个 WebView handler 独立登记；诊断不走保存、显隐或广播。
  let aiDiagnostics = null
  function dispatchAIDiagnostic(kind, data, callbackId) {
    try {
      if (!aiDiagnostics) aiDiagnostics = require('./AIServiceDiagnostics.js').create({
        loadConfig: function () { return aiBridgeConfig.loadAIRequestConfig() },
        postMessage: postMessageToWebView
      })
      if (kind === 'cancel') aiDiagnostics.cancel(data, callbackId)
      else aiDiagnostics.run(kind, data, callbackId)
    } catch (ignoredDiagnostic) {
      postMessageToWebView({ callbackId: callbackId, data: { success: false, error: {
        operationId: data && typeof data.operationId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(data.operationId) ? data.operationId : '',
        code: 'AI_DIAGNOSTIC_UNAVAILABLE', message: '原生诊断不可用，请稍后重试', elapsedMs: 0
      } } })
    }
  }
  BaseHandler.listAIRequestModels = (data, callbackId) => dispatchAIDiagnostic('models', data, callbackId)
  BaseHandler.testAIRequestConfig = (data, callbackId) => dispatchAIDiagnostic('test', data, callbackId)
  BaseHandler.cancelAIRequestDiagnostic = (data, callbackId) => dispatchAIDiagnostic('cancel', data, callbackId)
  let agentDiagnostics = null
  function dispatchAgentDiagnostic(kind, data, callbackId) {
    try {
      if (!agentDiagnostics) agentDiagnostics = require('./agent/model/ConfigDiagnostics.js').create({
        loadSettings: function () { return aiBridgeConfig.loadAgentSettings() },
        postMessage: postMessageToWebView
      })
      if (kind === 'load') agentDiagnostics.load(data, callbackId)
      else if (kind === 'cancel') agentDiagnostics.cancel(data, callbackId)
      else agentDiagnostics.run(kind, data, callbackId)
    } catch (ignoredAgentDiagnostic) {
      postMessageToWebView({ callbackId: callbackId, data: { success: false, error: {
        code: 'AGENT_DIAGNOSTIC_UNAVAILABLE', message: '原生诊断不可用，请重新加载', elapsedMs: 0
      } } })
    }
  }
  BaseHandler.loadAgentModelConfigMetadata = (data, callbackId) => dispatchAgentDiagnostic('load', data, callbackId)
  BaseHandler.listAgentModelModels = (data, callbackId) => dispatchAgentDiagnostic('models', data, callbackId)
  BaseHandler.testAgentModelConfig = (data, callbackId) => dispatchAgentDiagnostic('test', data, callbackId)
  BaseHandler.cancelAgentModelDiagnostic = (data, callbackId) => dispatchAgentDiagnostic('cancel', data, callbackId)
  // 扩展方法 
  BaseHandler.loadProtectedList = (data, callbackId) => {
    let protectList = commonFunctions.getFullTimeRuntimeStorage('protectList').protectList || []
    protectList.forEach(protectInfo => protectInfo.timeout = formatDate(new Date(protectInfo.timeout)))
    postMessageToWebView({ callbackId: callbackId, data: { protectList: protectList } })
  }
  BaseHandler.removeFromProtectList = (data, callbackId) => {
    log('移除保护罩使用记录：' + data.name)
    commonFunctions.removeFromProtectList(data.name)
    postMessageToWebView({ callbackId: callbackId, data: { success: true } })
  }
  BaseHandler.updateProtectList = (data, callbackId) => {
    log('更新保护罩使用信息:' + data.protectList)
    if (!data.protectList) {
      return
    }
    commonFunctions.updateProtectList(data.protectList.map(v => {
      v.timeout = new Date(v.timeout.replace(/-/g, '/')).getTime()
      return v
    }))
    postMessageToWebView({ callbackId: callbackId, data: { success: true } })
  }
  BaseHandler.startRainCollect = () => {
    BaseHandler.executeTargetScript("/unit/能量雨收集.js")
  }
  BaseHandler.checkIfInCooldown = (data, callbackId) => {
    postMessageToWebView({ callbackId: callbackId, data: { coolDownInfo: commonFunctions.checkIfNeedCoolDown() } })
  }
  BaseHandler.showRealtimeVisualConfig = () => {
    BaseHandler.executeTargetScript('/test/全局悬浮窗显示-配置信息.js')
  }
  BaseHandler.ocrInvokeCount = (data, callbackId) => {
    let invokeStorage = commonFunctions.getBaiduInvokeCountStorage()
    console.log(JSON.stringify(invokeStorage))
    postMessageToWebView({ callbackId: callbackId, data: '今日已调用次数:' + invokeStorage.count + (' 剩余:' + (500 - invokeStorage.count)) })
  }

  BaseHandler.pageCollectInfo = (data, callbackId) => {
    let pageResult = null
    if (data.groupByFriend) {
      pageResult = AntForestDao.pageGroupedCollectInfo(data)
    } else {
      pageResult = AntForestDao.pageCollectInfo(data)
      if (pageResult.result && pageResult.result.length > 0) {
        pageResult.result.forEach(collect => collect.createTime = formatDate(collect.createTime))
      }
    }
    postMessageToWebView({ callbackId: callbackId, data: pageResult })
  }

  BaseHandler.getCollectSummary = (data, callbackId) => {
    let result = AntForestDao.getCollectSummary(data)
    postMessageToWebView({ callbackId: callbackId, data: result })
  }

  BaseHandler.getMyEnergyIncreased = (data, callbackId) => {
    let result = AntForestDao.getMyEnergyIncreased(data)
    postMessageToWebView({ callbackId: callbackId, data: { totalIncreased: result } })
  }

  BaseHandler.getMyEnergyByDate = (data, callbackId) => {
    let result = AntForestDao.getMyEnergyByDate(data)
    postMessageToWebView({ callbackId: callbackId, data: result })
  }

  BaseHandler.queryDailyCollectByDate = (data, callbackId) => {
    let result = AntForestDao.queryDailyCollectByDate(data.startDate, data.endDate)
    postMessageToWebView({ callbackId: callbackId, data: result })
  }

  BaseHandler.queryMyDailyEnergyByDate = (data, callbackId) => {
    let result = AntForestDao.queryMyDailyEnergyByDate(data.startDate, data.endDate)
    postMessageToWebView({ callbackId: callbackId, data: result })
  }


  BaseHandler.changeAlipayAccount = (data, callbackId) => {
    threads.start(function () {
      changeAccount(data.account, null, true)
      floatyInstance.close()
      commonFunctions.minimize()
    })
  }

  BaseHandler.getCurrentIncreased = (data, callbackId) => {

    let date = formatDate(new Date(), 'yyyy-MM-dd')
    let timeStart = formatDate(new Date(new Date().getTime() - 3600000))
    let timeEnd = formatDate(new Date())
    // 获取1小时内收集的能量总数
    let { increased } = AntForestDao.getCollectInTimeRange(date, timeStart)
    let { increased: energyIncreased } = AntForestDao.getIncreasedInTimeRange(date, timeStart, timeEnd)

    postMessageToWebView({ callbackId: callbackId, data: { collected: increased, energyIncreased: energyIncreased } })
  }

  BaseHandler.getAvatar = (data, callbackId) => {
    inspectMainAccountAvatar()
    postMessageToWebView({ callbackId: callbackId, data: {} })
  }

  BaseHandler.checkTTS = (data, callbackId) => {
    TTSUtil.initTTS()
    TTSUtil.speak(data.content)
    postMessageToWebView({ callbackId: callbackId, data: {} })
  }

  return BaseHandler
}
