let { config } = require('../../config.js')(runtime, global)
let sRequire = require('../SingletonRequirer.js')(runtime, global)
let warningFloaty = sRequire('WarningFloaty')
let logUtils = sRequire('LogUtils')
/**
 * 非UI线程安全，请在UI线程调用时另外起线程调用
 */
function LogFloaty () {
  this.logQueue = new LogQueue(15, this)
  this.fontSize = 25
  this.animationIntervalMs = 400

  let parentFloaty = this
  let left = config.scaleRate * 100

  if (!config.do_not_show_floaty_log) {
    console.warn('悬浮日志会有一定的性能影响，如果手机发热卡顿，可以在可视化配置-日志设置中 开启是否隐藏日志悬浮窗')
  }

  this.hide = function () {
    warningFloaty.disableTip()
  }

  this.show = function () {
    if (config.do_not_show_floaty_log) {
      return
    }
    warningFloaty.enableTip()
  }

  this.setFontSize = function (size) {
    this.fontSize = size
  }

  this.pushLog = function (text, color) {
    let normalizedLogArgs = normalizeLegacyLogArgs(text, color)
    logUtils.debugInfo(normalizedLogArgs.text)
    this.logQueue.push(normalizedLogArgs.text, normalizedLogArgs.color)
  }

  this.replaceLastLog = function (text, color) {
    let normalizedLogArgs = normalizeLegacyLogArgs(text, color)
    logUtils.debugInfo(normalizedLogArgs.text)
    this.logQueue.replaceLast(normalizedLogArgs.text, normalizedLogArgs.color)
  }

  this.pushErrorLog = function (text) {
    logUtils.errorInfo(text)
    this.logQueue.push(text, '#ff0000')
  }

  this.pushWarningLog = function (text) {
    logUtils.warnInfo(text)
    this.logQueue.push(text, '#0000ff')
  }

  this.pushStructuredLog = function (options) {
    this.logQueue.pushStructured(options || {})
  }

  this.pushStatusLog = function (options) {
    options = Object.assign({}, options || {})
    options.sticky = true
    options.category = options.category || 'agent'
    options.replaceKey = options.replaceKey || options.category + ':status'
    this.logQueue.replaceLogByKey(options.replaceKey, options)
  }

  this.updateStatus = function (options) {
    options = Object.assign({}, options || {})
    options.sticky = true
    options.category = options.category || 'agent'
    options.replaceKey = options.replaceKey || options.category + ':status'
    this.logQueue.replaceLogByKey(options.replaceKey, options)
  }

  this.finishStatus = function (options) {
    options = Object.assign({}, options || {})
    options.sticky = true
    options.category = options.category || 'agent'
    options.replaceKey = options.replaceKey || options.category + ':status'
    options.animation = options.animation || (options.status === 'failure' ? 'flash_once' : 'none')
    this.logQueue.replaceLogByKey(options.replaceKey, options)
  }

  this.replaceLogByKey = function (replaceKey, options) {
    this.logQueue.replaceLogByKey(replaceKey, options || {})
  }

  this.clearStatus = function (category) {
    this.logQueue.clearStatus(category || 'agent')
  }

  function normalizeLegacyLogArgs (text, color) {
    if (text && typeof text === 'object') {
      if (typeof color === 'undefined' && typeof text.color !== 'undefined') {
        color = text.color
      }
      if (typeof text.text !== 'undefined') {
        text = text.text
      } else if (typeof text.title !== 'undefined' || typeof text.detail !== 'undefined') {
        text = stringifyLegacyLogPart(text.title || '') + (text.detail ? '：' + stringifyLegacyLogPart(text.detail) : '')
      }
    }
    return { text: text, color: color }
  }

  function stringifyLegacyLogPart (value) {
    if (value === null || typeof value === 'undefined') return ''
    if (typeof value === 'string') return value
    try {
      return JSON.stringify(value)
    } catch (e) {
      return String(value)
    }
  }

  function LogQueue (maxSize, parent) {
    this.currentSize = 0
    this._innerList = []
    this.lock = threads.lock()
    this.nextId = 1
    this.animationFrame = 0
    this.animationThread = null
    this.animationRunning = false

    this.push = function (logText, color) {
      this.lock.lock()
      try {
        this._innerList.push(normalizeItem({ text: stringifyLogText(logText), color: color, category: 'normal' }))
        trimNormalLogs(this)
        this.drawLogs(false)
        this.refreshAnimationTick()
      } finally {
        this.lock.unlock()
      }
    }

    this.pushStructured = function (options) {
      this.lock.lock()
      try {
        let item = normalizeItem(options || {})
        this._innerList.push(item)
        trimNormalLogs(this)
        this.drawLogs(false)
        this.refreshAnimationTick()
      } finally {
        this.lock.unlock()
      }
    }

    this.replaceLast = function (logText, color) {
      this.lock.lock()
      try {
        if (this._innerList.length <= 0) {
          return
        }
        let idx = -1
        for (let i = this._innerList.length - 1; i >= 0; i--) {
          if (!this._innerList[i].sticky && this._innerList[i].category === 'normal') {
            idx = i
            break
          }
        }
        if (idx < 0) {
          idx = this._innerList.length - 1
        }
        this._innerList[idx].text = stringifyLogText(logText)
        this._innerList[idx].title = this._innerList[idx].text
        this._innerList[idx].detail = ''
        this._innerList[idx].category = this._innerList[idx].sticky ? this._innerList[idx].category : 'normal'
        this._innerList[idx].animation = this._innerList[idx].sticky ? this._innerList[idx].animation : 'none'
        if (color) {
          this._innerList[idx].color = color
        }
        this._innerList[idx].timestamp = new Date().getTime()
        this.drawLogs(false)
        this.refreshAnimationTick()
      } finally {
        this.lock.unlock()
      }
    }

    this.replaceLogByKey = function (replaceKey, options) {
      this.lock.lock()
      try {
        options = options || {}
        options.replaceKey = replaceKey || options.replaceKey
        let item = normalizeItem(options)
        let replaced = false
        if (item.replaceKey) {
          for (let i = this._innerList.length - 1; i >= 0; i--) {
            if (this._innerList[i].replaceKey === item.replaceKey) {
              item.id = this._innerList[i].id
              this._innerList[i] = item
              replaced = true
              break
            }
          }
        }
        if (!replaced) {
          this._innerList.push(item)
          trimNormalLogs(this)
        }
        this.drawLogs(false)
        this.refreshAnimationTick()
      } finally {
        this.lock.unlock()
      }
    }

    this.clearStatus = function (category) {
      this.lock.lock()
      try {
        this._innerList = this._innerList.filter(function (item) {
          return !(item.sticky && item.category === category)
        })
        this.drawLogs(false)
        this.refreshAnimationTick()
      } finally {
        this.lock.unlock()
      }
    }

    this.refreshAnimationTick = function () {
      if (!hasActiveAnimation(this._innerList)) {
        this.stopAnimationTick()
        return
      }
      if (this.animationRunning) {
        return
      }
      let queueRef = this
      this.animationRunning = true
      this.animationThread = threads.start(function () {
        while (queueRef.animationRunning) {
          sleep(parentFloaty.animationIntervalMs || 400)
          queueRef.lock.lock()
          try {
            if (!hasActiveAnimation(queueRef._innerList)) {
              queueRef.animationRunning = false
              break
            }
            queueRef.animationFrame++
            queueRef.drawLogs(true)
          } finally {
            queueRef.lock.unlock()
          }
        }
        queueRef.animationThread = null
      })
    }

    this.stopAnimationTick = function () {
      this.animationRunning = false
      this.animationThread = null
    }

    this.drawLogs = function (isAnimationFrame) {
      if (config.do_not_show_floaty_log) {
        return
      }
      let oldDisableDebugInfo = warningFloaty.disableDebugInfo
      let warningLocked = false
      try {
        if (warningFloaty.lock) {
          warningFloaty.lock.lock()
          warningLocked = true
        }
        warningFloaty.disableDebugInfo = true
        warningFloaty.clearAll('log')
        renderStructuredLogs(this)
      } catch (e) {
        try {
          renderLegacyLogs(this)
        } catch (ex) {
          if (!isAnimationFrame) {
            logUtils.errorInfo(['日志绘制异常：' + ex], true)
          }
        }
        if (!isAnimationFrame) {
          logUtils.errorInfo(['结构化日志绘制异常：' + e], true)
        }
      } finally {
        warningFloaty.disableDebugInfo = oldDisableDebugInfo
        if (warningLocked) {
          warningFloaty.lock.unlock()
        }
      }
    }

    function normalizeItem (options) {
      options = options || {}
      let now = new Date().getTime()
      let rawText = typeof options.text === 'undefined' ? '' : stringifyLogText(options.text)
      let title = stringifyLogText(options.title || rawText || options.status || '')
      let detail = stringifyLogText(options.detail || '')
      let status = stringifyLogText(options.status || '')
      let category = stringifyLogText(options.category || 'normal')
      let level = stringifyLogText(options.level || levelFromStatus(status))
      let sticky = !!options.sticky
      let animation = typeof options.animation === 'undefined' ? (sticky ? defaultAnimation(status) : 'none') : stringifyLogText(options.animation)
      if (!rawText) {
        rawText = title + (detail ? '：' + detail : '')
      }
      return {
        id: options.id || 'log-' + (parent.logQueue.nextId++),
        text: rawText,
        title: title,
        detail: detail,
        color: options.color || colorFromLevel(level, status),
        level: level,
        category: category,
        status: status,
        animation: animation,
        timestamp: options.timestamp || now,
        replaceKey: stringifyLogText(options.replaceKey || ''),
        sticky: sticky,
        compact: !!options.compact,
        flashUntil: animation === 'flash_once' ? now + 1600 : (options.flashUntil || 0)
      }
    }

    function renderStructuredLogs (queue) {
      let groupedLines = layoutItems(queue._innerList, queue.animationFrame)
      let statusLines = expandLines(groupedLines.statusLines)
      let eventLines = expandLines(groupedLines.eventLines.concat(groupedLines.normalLines))
      let remain = maxSize - statusLines.length
      if (remain < 0) remain = 0
      while (eventLines.length > remain) {
        eventLines.shift()
      }
      let displayLines = statusLines.concat(eventLines)
      while (displayLines.length > maxSize) {
        displayLines.pop()
      }
      let top = getTop(displayLines.length)
      for (let k = 0; k < displayLines.length; k++) {
        warningFloaty.addText(displayLines[k].text, { x: left, y: top + k * parent.fontSize }, displayLines[k].color, parent.fontSize, 'log')
      }
      queue.currentSize = queue._innerList.length
    }

    function expandLines (lines) {
      let displayLines = []
      for (let i = 0; i < lines.length; i++) {
        let lineText = lines[i] && typeof lines[i].text !== 'undefined' ? lines[i].text : ''
        let lineParts = splitLine(lineText, maxCharsPerLine())
        for (let j = 0; j < lineParts.length; j++) {
          displayLines.push({ text: lineParts[j], color: lines[i].color })
        }
      }
      return displayLines
    }

    function renderLegacyLogs (queue) {
      warningFloaty.clearAll('log')
      let displayQueue = []
      for (let i = 0; i < queue._innerList.length; i++) {
        let logInfo = queue._innerList[i]
        let legacyLines = splitLine(stringifyLogText(logInfo.text || logInfo.title), maxCharsPerLine())
        for (let j = 0; j < legacyLines.length; j++) {
          displayQueue.push({ text: legacyLines[j], color: logInfo.color })
        }
      }
      while (displayQueue.length > maxSize) {
        displayQueue.shift()
      }
      let top = getTop(displayQueue.length)
      for (let k = 0; k < displayQueue.length; k++) {
        warningFloaty.addText(displayQueue[k].text, { x: left, y: top + k * parent.fontSize }, displayQueue[k].color, parent.fontSize, 'log')
      }
    }

    function layoutItems (items, frame) {
      let sticky = []
      let agentEvents = []
      let normalEvents = []
      for (let i = 0; i < items.length; i++) {
        if (items[i].sticky) {
          sticky.push(items[i])
        } else if (items[i].category && items[i].category !== 'normal') {
          agentEvents.push(items[i])
        } else {
          normalEvents.push(items[i])
        }
      }
      let statusLines = []
      let eventLines = []
      let normalLines = []
      sticky.sort(sortByTimeDesc)
      for (let s = 0; s < sticky.length && s < 2; s++) {
        statusLines.push(formatStatusLine(sticky[s], frame))
      }
      agentEvents = takeLatest(agentEvents, 7)
      for (let a = 0; a < agentEvents.length; a++) {
        eventLines.push(formatEventLine(agentEvents[a], frame))
      }
      normalEvents = takeLatest(normalEvents, maxSize)
      for (let n = 0; n < normalEvents.length; n++) {
        normalLines.push(formatNormalLine(normalEvents[n], frame))
      }
      return { statusLines: statusLines, eventLines: eventLines, normalLines: normalLines }
    }

    function formatStatusLine (item, frame) {
      let statusText = statusLabel(item.status)
      let prefix = '● '
      let title = compactText(item.title || statusText, 34)
      let detail = compactText(item.detail, 46)
      let text = prefix + (item.category === 'agent' ? 'Agent · ' : '') + statusText + ' · ' + title
      if (detail) text += ' / ' + detail
      return { text: decorateAnimation(text, item, frame), color: decorateColor(item, frame) }
    }

    function formatEventLine (item, frame) {
      let prefix = levelIcon(item.level, item.status) + ' '
      let title = compactText(item.title || item.text, 28)
      let detail = compactText(item.detail, item.compact ? 46 : 68)
      let text = prefix + title + (detail ? '：' + detail : '')
      return { text: decorateAnimation(text, item, frame), color: decorateColor(item, frame) }
    }

    function formatNormalLine (item, frame) {
      let text = compactText(item.text || item.title, 90)
      return { text: decorateAnimation(text, item, frame), color: decorateColor(item, frame) }
    }

    function decorateAnimation (text, item, frame) {
      if (!item.animation || item.animation === 'none') return text
      if (item.animation === 'dots') {
        let dots = ['.', '..', '...'][frame % 3]
        return text.replace(/\.*$/, '') + dots
      }
      if (item.animation === 'pulse') {
        return (frame % 2 === 0 ? '● ' : '○ ') + text
      }
      if (item.animation === 'bar') {
        let bars = ['▰▱▱▱', '▰▰▱▱', '▰▰▰▱', '▰▰▰▰']
        return text + ' ' + bars[frame % bars.length]
      }
      if (item.animation === 'breathe') {
        return (frame % 2 === 0 ? '◇ ' : '◆ ') + text
      }
      if (item.animation === 'spin') {
        let spins = ['↻', '↺', '⟳', '⟲']
        return spins[frame % spins.length] + ' ' + text
      }
      if (item.animation === 'flash_once') {
        return (new Date().getTime() <= item.flashUntil && frame % 2 === 0 ? '!' : ' ') + ' ' + text
      }
      return text
    }

    function decorateColor (item, frame) {
      if (item.animation === 'breathe' && frame % 2 === 1) return '#B0BEC5'
      if (item.animation === 'flash_once' && new Date().getTime() <= item.flashUntil && frame % 2 === 0) return '#FFFFFF'
      return item.color
    }

    function hasActiveAnimation (items) {
      let now = new Date().getTime()
      for (let i = 0; i < items.length; i++) {
        let animation = items[i].animation
        if (!animation || animation === 'none') continue
        if (animation === 'flash_once') {
          if (now <= items[i].flashUntil) return true
        } else {
          return true
        }
      }
      return false
    }

    function defaultAnimation (status) {
      if (status === 'thinking') return 'dots'
      if (status === 'observing') return 'breathe'
      if (status === 'executing') return 'bar'
      if (status === 'waiting') return 'breathe'
      if (status === 'recovering') return 'spin'
      if (status === 'failure') return 'flash_once'
      return 'none'
    }

    function levelFromStatus (status) {
      if (status === 'success') return 'success'
      if (status === 'failure') return 'error'
      if (status === 'recovering' || status === 'paused') return 'warn'
      return 'info'
    }

    function colorFromLevel (level, status) {
      if (status === 'thinking') return '#FFC107'
      if (status === 'observing' || status === 'waiting') return '#9E9E9E'
      if (status === 'executing') return '#4CAF50'
      if (status === 'recovering' || level === 'warn') return '#FF9800'
      if (status === 'success' || level === 'success') return '#3FBE7B'
      if (status === 'failure' || level === 'error') return '#F44336'
      return '#00ff00'
    }

    function statusLabel (status) {
      let labels = {
        thinking: '思考中',
        observing: '观察中',
        executing: '执行中',
        waiting: '等待中',
        recovering: '恢复中',
        success: '已完成',
        failure: '失败',
        paused: '已暂停',
        idle: '空闲'
      }
      return labels[status] || (status || '运行中')
    }

    function levelIcon (level, status) {
      if (status === 'executing') return '→'
      if (level === 'success' || status === 'success') return '✓'
      if (level === 'warn' || status === 'recovering') return '!'
      if (level === 'error' || status === 'failure') return '×'
      return '·'
    }

    function trimNormalLogs (queue) {
      let sticky = []
      let normal = []
      for (let i = 0; i < queue._innerList.length; i++) {
        if (queue._innerList[i].sticky) sticky.push(queue._innerList[i])
        else normal.push(queue._innerList[i])
      }
      while (normal.length > maxSize) {
        normal.shift()
      }
      queue._innerList = sticky.concat(normal)
      queue.currentSize = queue._innerList.length
    }

    function takeLatest (list, count) {
      list.sort(sortByTimeAsc)
      while (list.length > count) {
        list.shift()
      }
      return list
    }

    function sortByTimeAsc (a, b) {
      return a.timestamp - b.timestamp
    }

    function sortByTimeDesc (a, b) {
      return b.timestamp - a.timestamp
    }

    function maxCharsPerLine () {
      let chars = Math.floor(config.device_width * 0.9 / parent.fontSize)
      return chars > 8 ? chars : 8
    }

    function getTop (lineCount) {
      let count = lineCount > 0 ? lineCount : maxSize
      return config.device_height - 1.2 * parent.fontSize * count
    }

    function splitLine (text, maxChars) {
      text = stringifyLogText(text)
      maxChars = maxChars || 30
      if (text.length <= maxChars) return [text]
      let lines = []
      let words = text.split('')
      let line = ''
      for (let i = 0; i < words.length; i++) {
        if (line.length >= maxChars) {
          lines.push(line)
          line = ''
        }
        line += words[i]
      }
      if (line.length > 0) lines.push(line)
      return lines
    }

    function compactText (text, maxLength) {
      text = stringifyLogText(text).replace(/\s+/g, ' ').trim()
      maxLength = maxLength || 80
      if (text.length <= maxLength) return text
      return text.substring(0, maxLength - 3) + '...'
    }

    function stringifyLogText (value) {
      if (value === null || typeof value === 'undefined') return ''
      if (typeof value === 'string') return value
      try {
        return JSON.stringify(value)
      } catch (e) {
        return String(value)
      }
    }
  }
}

module.exports = new LogFloaty()
