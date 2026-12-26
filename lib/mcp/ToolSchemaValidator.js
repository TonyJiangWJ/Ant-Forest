function typeOf (value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function normalizeTypes (type) {
  if (!type) return []
  return Array.isArray(type) ? type : [type]
}

function validateValue (schema, value, path, errors) {
  schema = schema || {}
  path = path || 'args'
  errors = errors || []

  let expectedTypes = normalizeTypes(schema.type)
  if (schema.nullable && expectedTypes.indexOf('null') < 0) {
    expectedTypes.push('null')
  }
  if (expectedTypes.length > 0 && expectedTypes.indexOf(typeOf(value)) < 0) {
    errors.push(path + ' 类型错误，期望 ' + expectedTypes.join('|') + '，实际 ' + typeOf(value))
    return errors
  }

  if (typeOf(value) === 'object') {
    let required = schema.required || []
    required.forEach(function (key) {
      if (typeof value[key] === 'undefined') {
        errors.push(path + '.' + key + ' 为必填参数')
      }
    })
    let properties = schema.properties || {}
    Object.keys(properties).forEach(function (key) {
      if (typeof value[key] !== 'undefined') {
        validateValue(properties[key], value[key], path + '.' + key, errors)
      }
    })
  }

  if (typeOf(value) === 'array' && schema.items) {
    value.forEach(function (item, index) {
      validateValue(schema.items, item, path + '[' + index + ']', errors)
    })
  }

  return errors
}

module.exports = {
  validate: function (schema, args) {
    let errors = validateValue(schema || { type: 'object' }, args || {}, 'args', [])
    return {
      valid: errors.length === 0,
      errors: errors
    }
  }
}
