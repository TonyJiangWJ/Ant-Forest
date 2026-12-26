function getAutomator() {
  return require('../../prototype/Automator.js')
}

function getConfig() {
  try {
    return require('../../../config.js')(runtime, global).config || {}
  } catch (e) {
    return {}
  }
}

function randomOffset(value, offset) {
  offset = offset || 0
  if (!offset) return value
  return value + Math.floor(Math.random() * (offset * 2 + 1)) - offset
}

function now() {
  return new Date().getTime()
}

function safeSleep(duration) {
  duration = Math.floor(duration || 0)
  if (duration <= 0) return
  if (typeof sleep === 'function') {
    sleep(duration)
  } else {
    var actionToolSleepStartMs = now()
    while (now() - actionToolSleepStartMs < duration) { }
  }
}

function safeCurrentPackage() {
  try {
    return typeof currentPackage === 'function' ? currentPackage() : ''
  } catch (e) {
    return ''
  }
}

function findText(content, timeout) {
  if (!content) return false
  let registry = require('../ToolRegistry.js')
  let result = registry.invoke('accessibility.find', { text: content, timeout: timeout || 300 })
  return result.success && result.data && result.data.widgets && result.data.widgets.length > 0
}

function checkMatch(args) {
  let packageName = safeCurrentPackage()
  if (args.packageName && packageName === args.packageName) {
    return { matched: true, reason: 'packageName:' + args.packageName, packageName: packageName }
  }
  let textAny = args.textAny || []
  for (let i = 0; i < textAny.length; i++) {
    if (findText(textAny[i], args.timeoutPerCheck || 300)) {
      return { matched: true, reason: 'text:' + textAny[i], packageName: packageName }
    }
  }
  return { matched: false, reason: '', packageName: packageName }
}

function centerOfOcrBounds(bounds) {
  if (!bounds) return null
  if (typeof bounds.centerX === 'function' && typeof bounds.centerY === 'function') return [bounds.centerX(), bounds.centerY()]
  let left = Number(bounds.left)
  let top = Number(bounds.top)
  let right = Number(bounds.right)
  let bottom = Number(bounds.bottom)
  if (isNaN(left) || isNaN(top) || isNaN(right) || isNaN(bottom)) return null
  return [Math.floor((left + right) / 2), Math.floor((top + bottom) / 2)]
}

function findOcrTarget(regex, showDetail, region) {
  let registry = require('../ToolRegistry.js')
  let result = registry.invoke('ocr.recognize', { regex: regex || '领奖励|领取奖励', showDetail: showDetail !== false, region: region || null })
  let rows = result && result.success && result.data && result.data.results || []
  for (let i = 0; i < rows.length; i++) {
    let center = centerOfOcrBounds(rows[i].bounds)
    if (center) return { item: rows[i], center: center, ocr: result.data }
  }
  return { item: null, center: null, ocr: result && result.data || {} }
}

function centerOfWidgetBounds(bounds) {
  if (!bounds) return null
  if (typeof bounds.centerX === 'function' && typeof bounds.centerY === 'function') return [bounds.centerX(), bounds.centerY()]
  if (typeof bounds.centerX === 'number' && typeof bounds.centerY === 'number') return [bounds.centerX, bounds.centerY]
  let left = Number(bounds.left)
  let top = Number(bounds.top)
  let right = Number(bounds.right)
  let bottom = Number(bounds.bottom)
  if (isNaN(left) || isNaN(top) || isNaN(right) || isNaN(bottom)) return null
  return [Math.floor((left + right) / 2), Math.floor((top + bottom) / 2)]
}

function centerOfElement(element) {
  if (!element) return null
  if (Array.isArray(element.center) && element.center.length >= 2) return [Number(element.center[0]), Number(element.center[1])]
  return centerOfWidgetBounds(element.bounds)
}

function findAccessibilityWidget(args) {
  let registry = require('../ToolRegistry.js')
  let result = registry.invoke('accessibility.find', args || {})
  let widgets = result && result.success && result.data && result.data.widgets || []
  return { widget: widgets[0] || null, result: result }
}

function clickCenterOf(target) {
  let center = centerOfElement(target)
  if (!center) return { clicked: false, center: null }
  return { clicked: getAutomator().click(center[0], center[1]), center: center }
}

function containsAnyText(text, keywords) {
  text = String(text || '')
  keywords = Array.isArray(keywords) ? keywords : []
  for (let i = 0; i < keywords.length; i++) {
    if (keywords[i] && text.indexOf(String(keywords[i])) >= 0) return true
  }
  return false
}

function createWeakRewardKey(element) {
  if (!element) return ''
  let center = centerOfElement(element) || []
  let x = typeof center[0] === 'number' ? Math.floor(center[0] / 20) * 20 : ''
  let y = typeof center[1] === 'number' ? Math.floor(center[1] / 20) * 20 : ''
  return [String(element.text || ''), x, y].join(':')
}

function shouldProbeAntForestLottery(args, state, rewardElement) {
  if (args && args.alwaysProbeImmediateLottery !== false) return true
  state = state || {}
  rewardElement = rewardElement || {}
  let rewardKey = String(args.taskKey || rewardElement.taskKey || rewardElement.taskTitle || '')
  if (rewardKey && state.immediateLotteryRewardKeys && state.immediateLotteryRewardKeys[rewardKey]) return true
  let weakKey = createWeakRewardKey(rewardElement)
  if (weakKey && state.immediateLotteryRewardWeakKeys && state.immediateLotteryRewardWeakKeys[weakKey]) return true
  if (weakKey && state.rewardClaimWeakKeyCounts) {
    state.rewardClaimWeakKeyCounts[weakKey] = Number(state.rewardClaimWeakKeyCounts[weakKey] || 0) + 1
    let repeatThreshold = Number(args.immediateLotteryFallbackRepeatThreshold || 2)
    if (state.rewardClaimWeakKeyCounts[weakKey] >= repeatThreshold) return true
  }
  let keywords = Array.isArray(args.immediateLotteryRewardKeywords) ? args.immediateLotteryRewardKeywords : ['抽奖', '机会']
  let rewardText = [rewardKey, rewardElement.taskTitle, rewardElement.text].join(' ')
  return containsAnyText(rewardText, keywords)
}

function tryDismissOverlayTarget(args) {
  args = args || {}
  let regex = String(args.regex || args.immediateLotteryRegex || '')
  if (!regex) return { matched: false, clicked: false, center: null, confirmMatched: false, confirmClicked: false, confirmCenter: null }
  let retry = Math.max(1, Math.floor(args.retry || args.immediateLotteryRetry || 2))
  let retryInterval = Math.max(0, Number(args.retryInterval || args.immediateLotteryRetryInterval || 600))
  let target = waitForOcrText(regex, retry, retryInterval, args.region || null)
  if (!target || !target.center) {
    return { matched: false, clicked: false, center: null, confirmMatched: false, confirmClicked: false, confirmCenter: null }
  }
  let clicked = getAutomator().click(target.center[0], target.center[1])
  if (!clicked) {
    return { matched: true, clicked: false, center: target.center, confirmMatched: false, confirmClicked: false, confirmCenter: null }
  }
  let postClickDelay = Math.max(0, Number(args.postClickDelay || args.immediateLotteryPostClickDelay || 0))
  if (postClickDelay > 0) safeSleep(postClickDelay)
  let confirmRegex = String(args.confirmRegex || args.immediateLotteryConfirmRegex || '')
  let confirmMatched = false
  let confirmClicked = false
  let confirmCenter = null
  if (confirmRegex) {
    let confirmRetry = Math.max(1, Math.floor(args.confirmRetry || 2))
    let confirmInterval = Math.max(0, Number(args.confirmInterval || 600))
    let confirmTarget = waitForOcrText(confirmRegex, confirmRetry, confirmInterval, null)
    if (confirmTarget && confirmTarget.center) {
      confirmMatched = true
      confirmCenter = confirmTarget.center
      confirmClicked = getAutomator().click(confirmTarget.center[0], confirmTarget.center[1])
    }
  }
  return {
    matched: true,
    clicked: true,
    center: target.center,
    item: target.item || null,
    confirmMatched: confirmMatched,
    confirmClicked: confirmClicked,
    confirmCenter: confirmCenter
  }
}

function waitForOcrText(regex, retry, interval, region) {
  let attempts = Math.max(1, Math.floor(retry || 1))
  let lastTarget = null
  for (let i = 0; i < attempts; i++) {
    let target = findOcrTarget(regex, true, region)
    lastTarget = target
    if (target.center) return target
    safeSleep(interval || 500)
  }
  return lastTarget || { item: null, center: null, ocr: {} }
}

function getDefaultBottomRightRegion() {
  let currentConfig = getConfig()
  let width = Number(currentConfig.device_width || (typeof device !== 'undefined' ? device.width : 0) || 0)
  let height = Number(currentConfig.device_height || (typeof device !== 'undefined' ? device.height : 0) || 0)
  if (!width || !height) return null
  return [Math.floor(width * 0.55), Math.floor(height * 0.55), Math.ceil(width * 0.45), Math.ceil(height * 0.45)]
}

function widgetMatchesText(widget, keyword) {
  if (!widget || !keyword) return false
  let content = [widget.text, widget.desc, widget.id].join(' ')
  return content.indexOf(String(keyword)) >= 0
}

function waitUntilMatch(args) {
  let timeout = Math.floor(args.timeout || 10000)
  let interval = Math.floor(args.interval || 500)
  if (timeout < 0) throw new Error('等待超时时长不能小于 0')
  if (timeout > 60000) throw new Error('超过最大等待时长：60000ms')
  if (interval < 1) interval = 1
  var actionToolWaitStartMs = now()
  let match = checkMatch(args)
  while (!match.matched && now() - actionToolWaitStartMs < timeout) {
    safeSleep(Math.min(interval, timeout - (now() - actionToolWaitStartMs)))
    match = checkMatch(args)
  }
  return {
    matched: match.matched,
    reason: match.reason,
    packageName: match.packageName,
    elapsed: now() - actionToolWaitStartMs
  }
}

function scrollBrowse(args) {
  let duration = typeof args.duration === 'number' ? Math.floor(args.duration) : 15000
  let interval = typeof args.interval === 'number' ? Math.floor(args.interval) : 1000
  let directionPattern = args.directionPattern || 'alternating'
  let dismissPopupRegex = args.dismissPopupRegex || '放弃奖励|残忍离开|知道了|跳过'
  let dismissPopupAfterMs = typeof args.dismissPopupAfterMs === 'number' ? Math.floor(args.dismissPopupAfterMs) : 6000
  if (!isFinite(duration)) throw new Error('滑动浏览时长必须是有限数字')
  if (!isFinite(interval)) throw new Error('滑动浏览间隔必须是有限数字')
  if (duration < 0) throw new Error('滑动浏览时长不能小于 0')
  if (duration > 60000) throw new Error('超过最大滑动浏览时长：60000ms')
  if (interval < 1) interval = 1
  if (interval > 60000) throw new Error('超过最大滑动浏览间隔：60000ms')
  if (directionPattern !== 'alternating') throw new Error('不支持的滑动浏览模式：' + directionPattern)
  let actionToolScrollStartMs = now()
  let scrollCount = duration === 0 ? 0 : Math.max(1, Math.ceil(duration / interval))
  let automator = getAutomator()
  let dismissedPopups = 0
  let lastPopupCheckMs = 0
  for (let i = 0; i < scrollCount; i++) {
    if (i % 2 === 0) {
      automator.randomScrollDown()
    } else {
      automator.randomScrollUp()
    }
    let elapsed = now() - actionToolScrollStartMs
    if (dismissPopupRegex && duration >= 3000 && elapsed >= dismissPopupAfterMs && elapsed - lastPopupCheckMs >= 2500) {
      lastPopupCheckMs = elapsed
      try {
        let popupTarget = findOcrTarget(dismissPopupRegex, true, null)
        if (popupTarget && popupTarget.center) {
          automator.click(popupTarget.center[0], popupTarget.center[1])
          dismissedPopups++
          safeSleep(500)
        }
      } catch (e) {}
    }
    elapsed = now() - actionToolScrollStartMs
    let remaining = duration - elapsed
    if (remaining > 0 && i < scrollCount - 1) safeSleep(Math.min(interval, remaining))
  }
  return {
    duration: duration,
    interval: interval,
    directionPattern: directionPattern,
    scrollCount: scrollCount,
    dismissedPopups: dismissedPopups,
    elapsed: now() - actionToolScrollStartMs,
    reason: args.reason || ''
  }
}

module.exports = [{
  name: 'action.tap',
  description: '点击屏幕坐标。',
  schema: {
    type: 'object',
    required: ['x', 'y'],
    properties: {
      x: { type: 'number' },
      y: { type: 'number' },
      randomOffset: { type: 'number' }
    }
  },
  executor: function (args) {
    let x = randomOffset(args.x, args.randomOffset)
    let y = randomOffset(args.y, args.randomOffset)
    return { clicked: getAutomator().click(x, y), x: x, y: y }
  }
}, {
  name: 'action.swipe',
  description: '执行滑动手势。',
  schema: {
    type: 'object',
    required: ['start', 'end'],
    properties: {
      start: { type: 'array', items: { type: 'number' } },
      end: { type: 'array', items: { type: 'number' } },
      duration: { type: 'number' }
    }
  },
  executor: function (args) {
    let duration = args.duration || 500
    return { swiped: getAutomator().swipe(args.start[0], args.start[1], args.end[0], args.end[1], duration), duration: duration }
  }
}, {
  name: 'action.back',
  description: '执行返回。',
  schema: { type: 'object' },
  executor: function () {
    return { back: getAutomator().back() }
  }
}, {
  name: 'action.scroll_browse',
  description: '执行通用滑动浏览动作，按指定时长上下交替滑动。最大 60000ms。',
  schema: {
    type: 'object',
    properties: {
      duration: { type: 'number' },
      interval: { type: 'number' },
      directionPattern: { type: 'string' },
      reason: { type: 'string' },
      dismissPopupRegex: { type: 'string' },
      dismissPopupAfterMs: { type: 'number' }
    }
  },
  executor: function (args) {
    return scrollBrowse(args)
  }
}, {
  name: 'action.sleep',
  description: '等待指定毫秒数，用于页面加载或浏览任务停留计时。最大等待 60000ms。',
  schema: {
    type: 'object',
    required: ['duration'],
    properties: {
      duration: { type: 'number' },
      reason: { type: 'string' }
    }
  },
  executor: function (args) {
    let duration = Math.floor(args.duration || 0)
    if (duration < 0) {
      throw new Error('等待时长不能小于 0')
    }
    if (duration > 60000) {
      throw new Error('超过最大等待时长：60000ms')
    }
    safeSleep(duration)
    return { duration: duration, reason: args.reason || '' }
  }
}, {
  name: 'action.wait_until',
  description: '等待页面出现指定文本或包名，超时后返回未命中。最大等待 60000ms。',
  schema: {
    type: 'object',
    properties: {
      textAny: { type: 'array', items: { type: 'string' } },
      packageName: { type: 'string' },
      timeout: { type: 'number' },
      interval: { type: 'number' }
    }
  },
  executor: function (args) {
    return waitUntilMatch(args)
  }
}, {
  name: 'action.back_until',
  description: '连续返回直到当前页面匹配指定文本或包名，达到最大次数后返回未命中。',
  schema: {
    type: 'object',
    properties: {
      textAny: { type: 'array', items: { type: 'string' } },
      packageName: { type: 'string' },
      maxBack: { type: 'number' },
      interval: { type: 'number' },
      timeoutPerCheck: { type: 'number' }
    }
  },
  executor: function (args) {
    let maxBack = Math.floor(typeof args.maxBack === 'number' ? args.maxBack : 5)
    let interval = Math.floor(args.interval || 1000)
    if (maxBack < 0) throw new Error('最大返回次数不能小于 0')
    if (maxBack > 10) throw new Error('超过最大返回次数：10')
    if (interval < 1) interval = 1
    let attempts = 0
    let match = checkMatch(args)
    while (!match.matched && attempts < maxBack) {
      getAutomator().back()
      attempts++
      safeSleep(interval)
      match = checkMatch(args)
    }
    return {
      matched: match.matched,
      reason: match.reason,
      attempts: attempts,
      packageName: match.packageName
    }
  }
}, {
  name: 'action.open_alipay_ant_forest_reward',
  description: '通过 Scheme 打开支付宝蚂蚁森林界面，再用 OCR 识别并点击“领奖励/领取奖励”。',
  schema: {
    type: 'object',
    properties: {
      rewardRegex: { type: 'string' },
      waitAfterOpen: { type: 'number' },
      retry: { type: 'number' },
      retryInterval: { type: 'number' },
      confirmText: { type: 'string' },
      confirmTimeout: { type: 'number' },
      confirmInterval: { type: 'number' },
      confirmDelay: { type: 'number' },
      homeBeforeOpen: { type: 'boolean' },
      homeWait: { type: 'number' }
    }
  },
  executor: function (args) {
    let currentConfig = getConfig()
    let packageName = currentConfig.package_name || 'com.eg.android.AlipayGphone'
    let actionToolHomeBeforeOpen = args.homeBeforeOpen !== false
    let actionToolHomeCalled = false
    if (actionToolHomeBeforeOpen && typeof home === 'function') {
      try {
        home()
        actionToolHomeCalled = true
        safeSleep(args.homeWait || 800)
      } catch (e) {
        actionToolHomeCalled = false
      }
    }
    if (typeof app === 'undefined' || typeof app.startActivity !== 'function') throw new Error('当前环境不支持 app.startActivity')
    app.startActivity({
      action: 'VIEW',
      data: 'alipays://platformapi/startapp?appId=60000002',
      packageName: packageName
    })
    safeSleep(args.waitAfterOpen || 3000)
    let retry = Math.max(1, Math.floor(args.retry || 3))
    let lastOcr = {}
    for (let i = 0; i < retry; i++) {
      let target = findOcrTarget(args.rewardRegex || '领奖励|领取奖励', true)
      lastOcr = target.ocr
      if (target.center) {
        let clicked = getAutomator().click(target.center[0], target.center[1])
        let confirmText = args.confirmText || '我的活力值'
        let confirm = waitUntilMatch({ textAny: [confirmText], timeout: args.confirmTimeout || 10000, interval: args.confirmInterval || 500 })
        if (confirm.matched) safeSleep(args.confirmDelay || 1000)
        return { opened: true, packageName: packageName, matched: true, clicked: clicked, target: target.item, center: target.center, confirmed: confirm.matched, confirmReason: confirm.reason, confirmElapsed: confirm.elapsed, homeBeforeOpen: actionToolHomeBeforeOpen, homeCalled: actionToolHomeCalled }
      }
      safeSleep(args.retryInterval || 1000)
    }
    return { opened: true, packageName: packageName, matched: false, clicked: false, ocr: lastOcr, homeBeforeOpen: actionToolHomeBeforeOpen, homeCalled: actionToolHomeCalled }
  }
}, {
  name: 'action.claim_alipay_ant_forest_reward',
  description: '领取活力值任务奖励，并按配置兼容处理“立即抽奖”弹窗。',
  schema: {
    type: 'object',
    properties: {
      claimTexts: { type: 'array', items: { type: 'string' } },
      immediateLotteryRegex: { type: 'string' },
      immediateLotteryPopupDelay: { type: 'number' },
      immediateLotteryRetry: { type: 'number' },
      immediateLotteryRetryInterval: { type: 'number' },
      immediateLotteryPostClickDelay: { type: 'number' },
      immediateLotteryConfirmRegex: { type: 'string' },
      immediateLotteryConfirmRetry: { type: 'number' },
      immediateLotteryConfirmInterval: { type: 'number' },
      alwaysProbeImmediateLottery: { type: 'boolean' },
      immediateLotteryRewardKeywords: { type: 'array', items: { type: 'string' } },
      immediateLotteryFallbackRepeatThreshold: { type: 'number' },
      randomOffset: { type: 'number' },
      taskKey: { type: 'string' },
      __rewardElement: { type: 'object' }
    }
  },
  executor: function (args, ctx) {
    let state = ctx && ctx.state || {}
    let rewardElement = args.__rewardElement || {}
    let rewardCenter = centerOfElement(rewardElement)
    if (!rewardCenter) {
      let claimTexts = Array.isArray(args.claimTexts) ? args.claimTexts : ['领取奖励', '立即领取']
      for (let i = 0; i < claimTexts.length && !rewardCenter; i++) {
        let found = findAccessibilityWidget({ text: claimTexts[i], timeout: args.claimTimeout || 1000 })
        if (found.widget) rewardCenter = centerOfElement(found.widget)
      }
    }
    if (!rewardCenter) return { success: false, data: { claimed: false }, error: '未找到活力值奖励按钮', cost: 0 }
    let claimClicked = getAutomator().click(rewardCenter[0], rewardCenter[1])
    if (!claimClicked) return { success: false, data: { claimed: false, clicked: false, center: rewardCenter }, error: '点击活力值奖励按钮失败', cost: 0 }
    let lotteryMatched = false
    let lotteryClicked = false
    let lotteryCenter = null
    let lotteryConfirmMatched = false
    let lotteryConfirmClicked = false
    if (shouldProbeAntForestLottery(args, state, rewardElement)) {
      safeSleep(args.immediateLotteryPopupDelay || 1200)
      let dismissed = tryDismissOverlayTarget({
        regex: args.immediateLotteryRegex || '立即抽奖',
        retry: args.immediateLotteryRetry || 2,
        retryInterval: args.immediateLotteryRetryInterval || 600,
        postClickDelay: typeof args.immediateLotteryPostClickDelay === 'number' ? args.immediateLotteryPostClickDelay : 3000,
        confirmRegex: typeof args.immediateLotteryConfirmRegex === 'string' ? args.immediateLotteryConfirmRegex : '^(收下奖励|开心收下|收下|知道了|立即收下|关闭)$',
        confirmRetry: typeof args.immediateLotteryConfirmRetry === 'number' ? args.immediateLotteryConfirmRetry : 6,
        confirmInterval: typeof args.immediateLotteryConfirmInterval === 'number' ? args.immediateLotteryConfirmInterval : 800
      })
      if (dismissed.matched) {
        lotteryMatched = true
        lotteryCenter = dismissed.center
        lotteryClicked = dismissed.clicked
        lotteryConfirmMatched = dismissed.confirmMatched
        lotteryConfirmClicked = dismissed.confirmClicked
        if (!lotteryClicked) return { success: false, data: { claimed: true, clicked: true, lotteryMatched: true, lotteryClicked: false, lotteryCenter: dismissed.center }, error: '点击立即抽奖弹窗失败', cost: 0 }
        let rewardKey = String(args.taskKey || rewardElement.taskKey || rewardElement.taskTitle || '')
        let weakKey = createWeakRewardKey(rewardElement)
        if (rewardKey) {
          state.immediateLotteryRewardKeys = state.immediateLotteryRewardKeys || {}
          state.immediateLotteryRewardKeys[rewardKey] = true
        }
        if (weakKey) {
          state.immediateLotteryRewardWeakKeys = state.immediateLotteryRewardWeakKeys || {}
          state.immediateLotteryRewardWeakKeys[weakKey] = true
        }
      }
    }
    return {
      claimed: true,
      clicked: claimClicked,
      center: rewardCenter,
      lotteryMatched: lotteryMatched,
      lotteryClicked: lotteryClicked,
      lotteryCenter: lotteryCenter,
      lotteryConfirmMatched: lotteryConfirmMatched,
      lotteryConfirmClicked: lotteryConfirmClicked
    }
  }
}, {
  name: 'action.dismiss_overlay_by_ocr',
  description: '通过 OCR 识别并点击页面遮挡悬浮窗按钮，必要时继续确认结果弹窗。',
  schema: {
    type: 'object',
    properties: {
      regex: { type: 'string' },
      retry: { type: 'number' },
      retryInterval: { type: 'number' },
      postClickDelay: { type: 'number' },
      confirmRegex: { type: 'string' },
      confirmRetry: { type: 'number' },
      confirmInterval: { type: 'number' },
      region: { type: ['array', 'null'], items: { type: 'number' } },
      reason: { type: 'string' }
    },
    required: ['regex']
  },
  executor: function (args) {
    let dismissed = tryDismissOverlayTarget(args)
    if (dismissed.matched && !dismissed.clicked) {
      return { success: false, data: dismissed, error: '点击遮挡悬浮窗按钮失败', cost: 0 }
    }
    return dismissed
  }
}, {
  name: 'action.claim_magic_sea_reward',
  description: '领取神奇海洋任务奖励：无障碍点击“立即领取”，再点击“收下”。',
  schema: {
    type: 'object',
    properties: {
      claimText: { type: 'string' },
      confirmText: { type: 'string' },
      claimTimeout: { type: 'number' },
      confirmRetry: { type: 'number' },
      confirmRetryInterval: { type: 'number' },
      confirmDelay: { type: 'number' }
    }
  },
  executor: function (args) {
    let claimText = args.claimText || '立即领取'
    let confirmText = args.confirmText || '收下'
    let claim = findAccessibilityWidget({ text: claimText, timeout: args.claimTimeout || 1000 })
    if (!claim.widget) return { success: false, data: { claimed: false, confirmed: false }, error: '未找到领取按钮：' + claimText, cost: 0 }
    let claimClick = clickCenterOf(claim.widget)
    if (!claimClick.clicked) return { success: false, data: { claimed: false, confirmed: false, claimCenter: claimClick.center }, error: '点击领取按钮失败：' + claimText, cost: 0 }
    safeSleep(args.confirmDelay || 500)
    let retry = Math.max(1, Math.floor(args.confirmRetry || 3))
    let confirmWidget = null
    for (let i = 0; i < retry && !confirmWidget; i++) {
      let confirm = findAccessibilityWidget({ text: confirmText, timeout: args.confirmTimeout || 1000 })
      confirmWidget = confirm.widget
      if (!confirmWidget) safeSleep(args.confirmRetryInterval || 500)
    }
    if (!confirmWidget) return { success: false, data: { claimed: true, confirmed: false, claimCenter: claimClick.center }, error: '未找到确认按钮：' + confirmText, cost: 0 }
    let confirmClick = clickCenterOf(confirmWidget)
    if (!confirmClick.clicked) return { success: false, data: { claimed: true, confirmed: false, claimCenter: claimClick.center, confirmCenter: confirmClick.center }, error: '点击确认按钮失败：' + confirmText, cost: 0 }
    return { claimed: true, confirmed: true, claimClicked: claimClick.clicked, confirmClicked: confirmClick.clicked, claimCenter: claimClick.center, confirmCenter: confirmClick.center }
  }
}, {
  name: 'action.open_magic_sea_task_list',
  description: '通过 Scheme 打开神奇海洋，OCR 点击“奖励”并校验“做任务领奖励”抽屉。',
  schema: {
    type: 'object',
    properties: {
      appId: { type: 'string' },
      openDialogText: { type: 'string' },
      rewardButtonOcrText: { type: 'string' },
      rewardButtonRegion: { type: 'array', items: { type: 'number' } },
      taskDrawerOcrText: { type: 'string' },
      drawerVerifyRetry: { type: 'number' },
      drawerVerifyInterval: { type: 'number' },
      waitAfterOpen: { type: 'number' },
      waitBeforeRewardOcr: { type: 'number' },
      packageName: { type: 'string' },
      seaInfoText: { type: 'string' }
    }
  },
  executor: function (args) {
    let currentConfig = getConfig()
    let packageName = args.packageName || currentConfig.package_name || 'com.eg.android.AlipayGphone'
    try {
      let singletonRequire = require('../../SingletonRequirer.js')(runtime, global)
      let commonFunctions = singletonRequire('CommonFunction')
      if (commonFunctions && typeof commonFunctions.backHomeIfInVideoPackage === 'function') commonFunctions.backHomeIfInVideoPackage()
    } catch (e) { }
    if (typeof app === 'undefined' || typeof app.startActivity !== 'function') throw new Error('当前环境不支持 app.startActivity')
    if (typeof home === 'function') {
      home()
      safeSleep(500)
    }
    let appId = args.appId || '2021003115672468'
    app.startActivity({
      action: 'VIEW',
      data: 'alipays://platformapi/startapp?appId=' + appId,
      packageName: packageName
    })
    let openText = args.openDialogText || '打开'
    let openConfirm = findAccessibilityWidget({ text: openText, timeout: 1000 })
    if (openConfirm.widget) clickCenterOf(openConfirm.widget)
    safeSleep(args.waitAfterOpen || 1000)
    let seaInfo = findAccessibilityWidget({ id: 'user-energy-info', timeout: 1000 })
    let seaInfoText = args.seaInfoText || '神奇海洋'
    let entered = !!seaInfo.widget && widgetMatchesText(seaInfo.widget, seaInfoText)
    safeSleep(args.waitBeforeRewardOcr || 1000)
    let rewardRegion = Array.isArray(args.rewardButtonRegion) && args.rewardButtonRegion.length >= 4 ? args.rewardButtonRegion : getDefaultBottomRightRegion()
    if (!rewardRegion) return { success: false, data: { opened: true, entered: entered, rewardMatched: false }, error: '缺少奖励按钮 OCR 区域', cost: 0 }
    let reward = waitForOcrText(args.rewardButtonOcrText || '奖励', 3, 0, rewardRegion)
    if (!reward.center) return { success: false, data: { opened: true, entered: entered, rewardMatched: false }, error: '未找到奖励按钮', cost: 0 }
    let rewardClicked = getAutomator().click(reward.center[0], reward.center[1])
    if (!rewardClicked) return { success: false, data: { opened: true, entered: entered, rewardMatched: true, rewardClicked: false, rewardCenter: reward.center }, error: '点击奖励按钮失败', cost: 0 }
    let drawer = waitForOcrText(args.taskDrawerOcrText || '做任务领奖励', args.drawerVerifyRetry || 3, args.drawerVerifyInterval || 500, null)
    if (!drawer.center) return { success: false, data: { opened: true, entered: entered, rewardMatched: true, rewardClicked: rewardClicked, drawerVerified: false }, error: '未找到任务抽屉标识', cost: 0 }
    return { opened: true, entered: entered, rewardMatched: true, rewardClicked: rewardClicked, rewardCenter: reward.center, drawerVerified: true, drawerTarget: drawer.item }
  }
}, {
  name: 'action.home',
  description: '回到桌面。',
  schema: { type: 'object' },
  executor: function () {
    if (typeof home === 'function') {
      return { home: home() }
    }
    throw new Error('当前环境不支持 home()')
  }
}]
