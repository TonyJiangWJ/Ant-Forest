function getWidgetUtils () {
  let singletonRequire = require('../../SingletonRequirer.js')(runtime, global)
  return singletonRequire('WidgetUtils')
}

function boundsToJson (bounds) {
  if (!bounds) return null
  return {
    left: bounds.left,
    top: bounds.top,
    right: bounds.right,
    bottom: bounds.bottom,
    centerX: typeof bounds.centerX === 'function' ? bounds.centerX() : Math.floor((bounds.left + bounds.right) / 2),
    centerY: typeof bounds.centerY === 'function' ? bounds.centerY() : Math.floor((bounds.top + bounds.bottom) / 2)
  }
}

function safeWidgetValue (widget, method, fallback) {
  try {
    return widget && widget[method] ? widget[method]() : fallback
  } catch (e) {
    return fallback
  }
}

function widgetToJson (widget, isDesc, options) {
  if (!widget) return null
  options = options || {}
  let text = safeWidgetValue(widget, 'text', '')
  let desc = safeWidgetValue(widget, 'desc', '')
  let id = safeWidgetValue(widget, 'id', '')
  let clickable = safeWidgetValue(widget, 'clickable', false)
  let visibleToUser = safeWidgetValue(widget, 'visibleToUser', true)
  let className = safeWidgetValue(widget, 'className', '')
  let depth = safeWidgetValue(widget, 'depth', -1)
  let result = {
    text: text || '',
    desc: desc || '',
    id: id || '',
    clickable: clickable,
    visibleToUser: visibleToUser,
    className: className ? String(className) : '',
    depth: typeof depth === 'number' ? depth : -1,
    matchType: isDesc ? 'desc' : 'text'
  }
  if (options.includeBounds !== false) {
    result.bounds = boundsToJson(safeWidgetValue(widget, 'bounds', null))
  }
  return result
}

function shouldKeepWidget (widgetJson, args) {
  if (!widgetJson) return false
  if (args.includeInvisible !== true && widgetJson.visibleToUser === false) return false
  if (args.includeClickableOnly === true && widgetJson.clickable !== true) return false
  let content = [widgetJson.text, widgetJson.desc, widgetJson.id].join(' ')
  if (args.textFilter && content.indexOf(args.textFilter) < 0) return false
  if (!widgetJson.text && !widgetJson.desc && !widgetJson.id && widgetJson.clickable !== true) return false
  return true
}

function findAllWidgetsFallback () {
  if (typeof selector === 'function') {
    return selector().find()
  }
  if (typeof classNameMatches === 'function') {
    return classNameMatches(/.*/).find()
  }
  return []
}

module.exports = [{
  name: 'accessibility.find',
  description: '通过无障碍查找文本、描述或 id 对应控件。',
  schema: {
    type: 'object',
    properties: {
      text: { type: ['string', 'null'] },
      desc: { type: ['string', 'null'] },
      id: { type: ['string', 'null'] },
      timeout: { type: 'number' },
      all: { type: 'boolean' }
    }
  },
  executor: function (args) {
    let widgetUtils = getWidgetUtils()
    let timeout = args.timeout || 1000
    let widgets = []
    if (args.id) {
      let target = widgetUtils.widgetGetById(args.id, timeout)
      if (target) widgets.push(widgetToJson(target, false))
    } else {
      let content = args.text || args.desc
      if (!content) {
        throw new Error('text、desc、id 至少提供一个')
      }
      if (args.all) {
        let result = widgetUtils.widgetGetAll(content, timeout, true)
        let targetList = result && result.target ? result.target : result
        if (targetList) {
          for (let i = 0; i < targetList.length; i++) {
            widgets.push(widgetToJson(targetList[i], result && result.isDesc))
          }
        }
      } else {
        let result = widgetUtils.widgetGetOne(content, timeout, true, true)
        if (result && result.target) widgets.push(widgetToJson(result.target, result.isDesc))
      }
    }
    return { widgets: widgets }
  }
}, {
  name: 'accessibility.snapshot',
  description: '获取当前页面有限数量的无障碍控件摘要。',
  schema: {
    type: 'object',
    properties: {
      maxItems: { type: 'number' },
      includeInvisible: { type: 'boolean' },
      includeBounds: { type: 'boolean' },
      includeClickableOnly: { type: 'boolean' },
      textFilter: { type: 'string' }
    }
  },
  executor: function (args) {
    args = args || {}
    let maxItems = Math.floor(args.maxItems || 120)
    if (maxItems < 1) maxItems = 1
    if (maxItems > 300) maxItems = 300
    let rawWidgets = findAllWidgetsFallback()
    let widgets = []
    let scanned = 0
    if (rawWidgets) {
      for (let i = 0; i < rawWidgets.length && widgets.length < maxItems; i++) {
        scanned++
        let widgetJson = widgetToJson(rawWidgets[i], false, { includeBounds: args.includeBounds })
        if (shouldKeepWidget(widgetJson, args)) widgets.push(widgetJson)
      }
    }
    return {
      widgets: widgets,
      count: widgets.length,
      scanned: scanned,
      truncated: rawWidgets ? rawWidgets.length > scanned : false
    }
  }
}]
