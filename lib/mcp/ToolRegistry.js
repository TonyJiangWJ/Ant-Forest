let validator = require('./ToolSchemaValidator.js')

function now () {
  return new Date().getTime()
}

function redactSensitive (value) {
  if (Array.isArray(value)) {
    return value.map(redactSensitive)
  }
  if (value && typeof value === 'object') {
    let result = {}
    Object.keys(value).forEach(function (key) {
      if (/apiKey|api_key|authorization|imageBase64/i.test(key)) {
        result[key] = value[key] ? '******' : value[key]
      } else {
        result[key] = redactSensitive(value[key])
      }
    })
    return result
  }
  return value
}

function wrapResult (success, data, error, cost) {
  return {
    success: success,
    data: typeof data === 'undefined' ? {} : redactSensitive(data),
    error: error || '',
    cost: cost || 0
  }
}

function ToolRegistry () {
  this.tools = {}
}

ToolRegistry.prototype.register = function (tool) {
  if (!tool || !tool.name || typeof tool.executor !== 'function') {
    throw new Error('无效工具定义')
  }
  this.tools[tool.name] = tool
  return this
}

ToolRegistry.prototype.registerAll = function (tools) {
  let self = this
  ;(tools || []).forEach(function (tool) {
    self.register(tool)
  })
  return this
}

ToolRegistry.prototype.list = function () {
  return Object.keys(this.tools).map(function (name) {
    let tool = this.tools[name]
    return {
      name: tool.name,
      description: tool.description || '',
      schema: tool.schema || { type: 'object' }
    }
  }, this)
}

ToolRegistry.prototype.invoke = function (name, args, ctx) {
  let start = now()
  let tool = this.tools[name]
  if (!tool) {
    return wrapResult(false, {}, '工具不存在：' + name, now() - start)
  }
  args = args || {}
  let validateResult = validator.validate(tool.schema || { type: 'object' }, args)
  if (!validateResult.valid) {
    return wrapResult(false, { errors: validateResult.errors }, validateResult.errors.join('; '), now() - start)
  }
  try {
    let data = tool.executor(args, ctx || {})
    if (data && typeof data.success === 'boolean' && typeof data.cost !== 'undefined') {
      return wrapResult(data.success, data.data, data.error, data.cost)
    }
    return wrapResult(true, data, '', now() - start)
  } catch (e) {
    return wrapResult(false, {}, e && e.message ? e.message : String(e), now() - start)
  }
}

let registry = new ToolRegistry()
registry.registerAll(require('./tools/ScreenTools.js'))
registry.registerAll(require('./tools/AccessibilityTools.js'))
registry.registerAll(require('./tools/OcrTools.js'))
registry.registerAll(require('./tools/VisionTools.js'))
registry.registerAll(require('./tools/ActionTools.js'))
registry.registerAll(require('./tools/StateTools.js'))
registry.registerAll(require('./tools/DebugFloatyTools.js'))

registry.ToolRegistry = ToolRegistry
registry.wrapResult = wrapResult
module.exports = registry
