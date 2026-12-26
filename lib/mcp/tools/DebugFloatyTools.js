function isFiniteNumber (value) {
  return typeof value === 'number' && isFinite(value)
}

function normalizeText (value, defaultValue) {
  if (typeof value === 'undefined' || value === null) return defaultValue || ''
  return String(value)
}

function normalizeColor (color, defaultColor) {
  color = normalizeText(color, defaultColor || '#00FF00')
  return /^#[0-9A-Fa-f]{6}$/.test(color) ? color : (defaultColor || '#00FF00')
}

function normalizeDrawType (drawType) {
  return normalizeText(drawType, 'debug_floaty')
}

function validateRect (rect) {
  if (!Array.isArray(rect) || rect.length !== 4) throw new Error('rect 必须为 [x, y, width, height]')
  for (let i = 0; i < rect.length; i++) {
    if (!isFiniteNumber(rect[i])) throw new Error('rect[' + i + '] 必须为数字')
  }
  if (rect[0] < 0 || rect[1] < 0) throw new Error('rect x/y 不能小于 0')
  if (rect[2] <= 0 || rect[3] <= 0) throw new Error('rect width/height 必须大于 0')
}

function validatePoint (x, y) {
  if (!isFiniteNumber(x)) throw new Error('x 必须为数字')
  if (!isFiniteNumber(y)) throw new Error('y 必须为数字')
  if (x < 0 || y < 0) throw new Error('x/y 不能小于 0')
}

function validateRadius (radius) {
  if (!isFiniteNumber(radius)) throw new Error('radius 必须为数字')
  if (radius <= 0) throw new Error('radius 必须大于 0')
}

function getWarningFloaty (ctx) {
  ctx = ctx || {}
  if (ctx.warningFloaty) return ctx.warningFloaty
  if (typeof ctx.getWarningFloaty === 'function') return ctx.getWarningFloaty()
  if (typeof runtime === 'undefined') throw new Error('当前环境未提供 WarningFloaty')
  let debugFloatySingletonRequire = require('../../SingletonRequirer.js')(runtime, global)
  return debugFloatySingletonRequire('WarningFloaty')
}

module.exports = [{
  name: 'debug.floaty.rectangle',
  description: '调试绘图：使用 WarningFloaty 绘制矩形和说明文本。',
  schema: {
    type: 'object',
    required: ['rect'],
    properties: {
      text: { type: 'string' },
      rect: { type: 'array', items: { type: 'number' } },
      color: { type: 'string' },
      drawType: { type: 'string' }
    }
  },
  executor: function (args, ctx) {
    validateRect(args.rect)
    let drawType = normalizeDrawType(args.drawType)
    getWarningFloaty(ctx).addRectangle(normalizeText(args.text, ''), args.rect, normalizeColor(args.color, '#00FF00'), drawType)
    return { drawn: true, type: 'rectangle', drawType: drawType, rect: args.rect }
  }
}, {
  name: 'debug.floaty.circle',
  description: '调试绘图：使用 WarningFloaty 绘制圆形点击点和说明文本。',
  schema: {
    type: 'object',
    required: ['x', 'y'],
    properties: {
      text: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
      radius: { type: 'number' },
      color: { type: 'string' },
      drawType: { type: 'string' }
    }
  },
  executor: function (args, ctx) {
    validatePoint(args.x, args.y)
    let radius = typeof args.radius === 'number' ? args.radius : 12
    validateRadius(radius)
    let drawType = normalizeDrawType(args.drawType)
    let circleInfo = { x: args.x, y: args.y, radius: radius }
    getWarningFloaty(ctx).addCircle(normalizeText(args.text, ''), circleInfo, normalizeColor(args.color, '#F44336'), drawType)
    return { drawn: true, type: 'circle', drawType: drawType, x: args.x, y: args.y, radius: radius }
  }
}, {
  name: 'debug.floaty.text',
  description: '调试绘图：使用 WarningFloaty 绘制说明文字。',
  schema: {
    type: 'object',
    required: ['text', 'x', 'y'],
    properties: {
      text: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
      color: { type: 'string' },
      textSize: { type: 'number' },
      drawType: { type: 'string' }
    }
  },
  executor: function (args, ctx) {
    validatePoint(args.x, args.y)
    let textSize = typeof args.textSize === 'number' && args.textSize > 0 ? args.textSize : 30
    let drawType = normalizeDrawType(args.drawType)
    getWarningFloaty(ctx).addText(normalizeText(args.text, ''), { x: args.x, y: args.y }, normalizeColor(args.color, '#F44336'), textSize, drawType)
    return { drawn: true, type: 'text', drawType: drawType, x: args.x, y: args.y, text: args.text }
  }
}, {
  name: 'debug.floaty.clear',
  description: '调试绘图：按 drawType 清理 WarningFloaty 绘制内容。',
  schema: {
    type: 'object',
    properties: {
      drawType: { type: 'string' }
    }
  },
  executor: function (args, ctx) {
    let drawType = normalizeDrawType(args.drawType)
    getWarningFloaty(ctx).clearAll(drawType)
    return { cleared: true, type: 'clear', drawType: drawType }
  }
}, {
  name: 'debug.floaty.close',
  description: '调试绘图：关闭 WarningFloaty。仅供本地脚本或测试使用，不建议加入 LLM 白名单。',
  schema: { type: 'object' },
  executor: function (args, ctx) {
    getWarningFloaty(ctx).closeFloaty()
    return { closed: true, type: 'close' }
  }
}]
