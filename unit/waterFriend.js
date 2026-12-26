let { config } = require('../config.js')(runtime, global)
let singletonRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let logUtils = singletonRequire('LogUtils')
let floatyInstance = singletonRequire('FloatyUtil')
let widgetUtils = singletonRequire('WidgetUtils')
let automator = singletonRequire('Automator')
let commonFunctions = singletonRequire('CommonFunction')
let OpenCvUtil = require('../lib/OpenCvUtil.js')
let unlocker = require('../lib/Unlock.js')
let resourceMonitor = require('../lib/ResourceMonitor.js')(runtime, global)

module.exports = {
  openFriendHome: openFriendHome,
  doWaterFriend: doWaterFriend,
  openAndWaitForPersonalHome: openAndWaitForPersonalHome,
  getSignReward: getSignReward,
}


function startApp () {
  logUtils.logInfo('准备打开蚂蚁森林')
  app.startActivity({
    action: 'VIEW',
    data: 'alipays://platformapi/startapp?appId=60000002',
    packageName: config.package_name
  })
  floatyInstance.setFloatyInfo({ x: config.device_width / 2, y: config.device_height / 2 }, "查找是否有'打开'对话框")
  let confirm = widgetUtils.widgetGetOne(/^打开$/, 1000)
  if (confirm) {
    automator.clickCenter(confirm)
  }
}
function openAndWaitForPersonalHome () {
  let restartCount = 0
  let waitFlag
  let startWait = 1000
  startApp()
  // 首次启动等待久一点
  sleep(1500)
  while (!(waitFlag = widgetUtils.homePageWaiting()) && restartCount++ < 5) {
    logUtils.warnInfo('程序未启动，尝试再次唤醒')
    automator.clickClose()
    logUtils.debugInfo('关闭H5')
    if (restartCount >= 3) {
      startWait += 200 * restartCount
      home()
    }
    sleep(1000)
    // 解锁并启动
    unlocker.exec()
    startApp(false)
    sleep(startWait)
  }
  if (!waitFlag && restartCount >= 5) {
    logUtils.logInfo('执行失败')
    return false
  }
  logUtils.logInfo('进入个人首页成功')
  return true
}
function openFriendHome (inPersonalHome) {
  if (!config.to_main_by_user_id || !config.main_userid) {
    if (!config.main_account_username) {
      floatyInstance.setFloatyText('无法获取主账号用户名，进入主页失败')
      sleep(500)
      return false
    }
    if (!inPersonalHome) {
      openAndWaitForPersonalHome()
    }
    floatyInstance.setFloatyText('通过主账号用户名，进入主页')
    sleep(500)
    return openFriendHomeByWidget()
  } else {
    floatyInstance.setFloatyText('通过主账号userid，进入主页')
    sleep(500)
    return openFriendHomeByUserId()
  }
}

function openFriendHomeByWidget () {
  let target = widgetUtils.widgetGetOne(config.main_account_username + '.*')
  if (target) {
    target.click()
  } else {
    floatyInstance.setFloatyText('查找主账号失败 跳过浇水')
    return false
  }
  sleep(1000)
  floatyInstance.setFloatyText('查找是否存在点击展开好友')
  let openSuccess = false, limit = 3
  while (!(openSuccess = widgetUtils.widgetWaiting(config.friend_load_more_content)) && limit-- > 0) {
    target = widgetUtils.widgetGetOne('重新加载')
    if (target) {
      automator.clickCenter(target)
    }
  }
  return openSuccess
}

function waitForFriendHomeReady (maxChecks) {
  let limit = maxChecks || 3
  let friendHomeRegex = config.friend_home_check_regex || '(你收取TA|TA收取你).*|.*的蚂蚁森林'
  while (limit-- > 0) {
    if (widgetUtils.widgetWaiting(config.friend_load_more_content)) {
      return true
    }
    let reload = widgetUtils.widgetGetOne('重新加载', 800)
    if (reload) {
      logUtils.warnInfo('好友页面出现重新加载，尝试点击重新加载')
      automator.clickCenter(reload)
      sleep(1500)
      continue
    }
    if (widgetUtils.widgetCheck(friendHomeRegex, 1000)) {
      logUtils.debugInfo('通过好友主页特征控件确认已进入好友主页')
      return true
    }
  }
  return false
}

function openFriendHomeByUserId (maxRetries) {
  let totalAttempts = typeof maxRetries === 'number' && maxRetries >= 0 ? maxRetries + 1 : 4
  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    floatyInstance.setFloatyText('准备打开主账号页面进行浇水(' + attempt + '/' + totalAttempts + ')')
    logUtils.debugInfo(['准备通过userId打开主账号页面({}/{})', attempt, totalAttempts])
    home()
    sleep(2000)
    app.startActivity({
      action: "VIEW",
      data: "alipays://platformapi/startapp?appId=60000002&url=" + encodeURIComponent("https://60000002.h5app.alipay.com/www/home.html?userId=" + config.main_userid),
      packageName: config.package_name
    })
    sleep(1000)
    let confirm = widgetUtils.widgetGetOne(/^打开$/, 3000)
    if (confirm) {
      automator.clickCenter(confirm)
    }
    sleep(1000)
    floatyInstance.setFloatyText('查找是否存在点击展开好友')
    if (waitForFriendHomeReady(3)) {
      // 等待 H5 底部按钮（浇水图标）渲染稳定，避免首帧识别落空
      sleep(1200)
      return true
    }
    floatyInstance.setFloatyText('打开好友界面失败(' + attempt + '/' + totalAttempts + ')')
    logUtils.warnInfo(['通过userId打开好友界面失败({}/{})', attempt, totalAttempts])
  }
  return false
}

function doWaterFriend () {
  config.targetWateringAmount = 66
  floatyInstance.setFloatyText('准备进行浇水')
  sleep(1000)
  let retryLimit = 6
  let limit = 3
  while (limit-- > 0 && retryLimit-- > 0) {
    let round = 3 - limit
    floatyInstance.setFloatyText('第' + round + '次浇水')
    if (!widgetUtils.wateringFriends()) {
      if (widgetUtils.waterDone) {
        logUtils.debugInfo('浇水已经达到上限')
        break
      }
      logUtils.warnInfo(['第{}次浇水失败，准备清理残留弹窗并重试(剩余重试次数:{})', round, retryLimit])
      if (typeof widgetUtils.closeWateringMenu === 'function') {
        widgetUtils.closeWateringMenu(800)
      }
      limit++
    }
    limit > 0 && retryLimit > 0 && sleep(1500)
  }
}
// 每日签到奖励
function getSignReward () {
  floatyInstance.setFloatyText('准备校验是否有奖励')
  let screen = commonFunctions.checkCaptureScreenPermission()
  if (screen && config.image_config.sign_reward_icon) {
    let collect = OpenCvUtil.findByImageSimple(images.cvtColor(images.grayscale(screen), 'GRAY2BGRA'), images.fromBase64(config.image_config.sign_reward_icon))
    if (collect) {
      floatyInstance.setFloatyInfo({ x: collect.centerX(), y: collect.centerY() }, '点击奖励按钮')
      automator.click(collect.centerX(), collect.centerY())
      sleep(1000)
      let getRewards = widgetUtils.widgetGetAll('(立即)?领取')
      if (getRewards && getRewards.length > 0) {
        floatyInstance.setFloatyText('找到可领取的奖励数量：' + getRewards.length)
        getRewards.forEach(getReward => {
          getReward.click()
          sleep(500)
        })
      } else {
        floatyInstance.setFloatyText('未找到可领取的奖励')
      }
      commonFunctions.setRewardCollected()
      automator.click(config.device_width * 0.2, config.device_width * 0.3)
      sleep(200)
    } else {
      floatyInstance.setFloatyText('未找到奖励按钮')
    }
    sleep(500)
  }
}