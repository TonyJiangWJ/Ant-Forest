// 纯 API 脱敏策略：不加载配置、业务 Store、文件或设备能力。

function _agentCredentialKey (key) {
  let normalized = String(key || '').replace(/[^a-z0-9]/gi, '').toLowerCase()
  return [
    'authorization', 'proxyauthorization', 'auth',
    'key', 'apikey', 'xapikey', 'accesstoken', 'refreshtoken',
    'cookie', 'cookies', 'setcookie'
  ].indexOf(normalized) >= 0
}

// API：值深度/片段重扫分别限 8，残留键扫描单独计预算；先脱敏再裁剪。
function _agentApiSessionTokenNumber (value) {
  if (value === null || typeof value === 'undefined' || value === '' || typeof value === 'boolean') return null
  let number = Number(value)
  return isFinite(number) && number >= 0 && Math.floor(number) === number ? number : null
}

// known 表示至少一个主用量字段已记录，不代表 total 完整；缓存字段不决定调用分类。
function _agentApiSessionUsageKnown (usage) {
  return !!usage && ['promptTokens', 'completionTokens', 'totalTokens'].some(function (key) {
    let value = usage[key]
    return typeof value === 'number' && isFinite(value) && value >= 0 && Math.floor(value) === value
  })
}

function _agentApiSessionSensitiveKey (key) {
  let normalized = String(key || '').replace(/[^a-z0-9]/gi, '').toLowerCase()
  return _agentCredentialKey(key) ||
    /password|secret|token|headers?|image|screenshot|base64|dataurl|credential|rawtext|ocr/.test(normalized)
}

// 从敏感键后的局部值开始扫描，不继承不可信正文的引号/括号状态。
function _agentApiSessionSensitiveValueEnd (text, start) {
  let stack = []
  let quoted = false
  let escaped = false
  let end = start
  for (; end < text.length; end++) {
    let character = text.charAt(end)
    if (quoted) {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') {
        quoted = false
        if (stack.length === 0) {
          end += 1
          break
        }
      }
    } else if (character === '"') quoted = true
    else if (character === '{' || character === '[') {
      stack.push(character === '{' ? '}' : ']')
      if (stack.length > 64) return -1
    } else if (character === '}' || character === ']') {
      if (stack.length === 0) break
      if (stack.pop() !== character) return -1
      if (stack.length === 0) {
        end += 1
        break
      }
    } else if (stack.length === 0 && /[\s,]/.test(character)) break
  }
  if (quoted || stack.length || end === start) return -1
  let next = end
  while (next < text.length && /\s/.test(text.charAt(next))) next += 1
  if (next < text.length && !/[,}\]]/.test(text.charAt(next))) return -1
  try {
    JSON.parse(text.substring(start, end))
  } catch (ignored) {
    return -1
  }
  return end
}

function _agentApiSessionMaskResidualKeys (text) {
  let parts = []
  let cursor = 0
  // 总候选扫描预算与正文长度成正比；不跳过非敏感候选，避免外围引号吞掉真键。
  // 成功遮蔽的值整体跳过；无法确定值边界时遮蔽余文，不以片段数增加递归。
  let budget = text.length * 4
  for (let index = 0; index < text.length; index++) {
    if (text.charAt(index) !== '"') continue
    let escapedWrapper = index > 0 && text.charAt(index - 1) === '\\'
    let end = index + 1
    for (; end < text.length; end++) {
      if (--budget < 0) return '[REDACTED]'
      let character = text.charAt(end)
      if (character === '"') break
      if (character === '\\') {
        if (escapedWrapper && text.charAt(end + 1) === '"') break
        end += 1
      }
    }
    let quoteEnd = escapedWrapper && text.charAt(end) === '\\' ? end + 1 : end
    if (text.charAt(quoteEnd) !== '"') continue
    let colon = quoteEnd + 1
    while (colon < text.length && /\s/.test(text.charAt(colon))) colon += 1
    if (text.charAt(colon) !== ':') continue
    let key
    try {
      key = JSON.parse('"' + text.substring(index + 1, end) + '"')
    } catch (ignoredKey) {
      continue
    }
    // 裸露的编码 JSON 可能额外转义了 Unicode 键；只解码键，不信任外围语法。
    if (escapedWrapper) key = key.replace(/\\u([0-9a-f]{4})/gi, function (match, hex) {
      return String.fromCharCode(parseInt(hex, 16))
    })
    if (!_agentApiSessionSensitiveKey(key)) continue
    let start = colon + 1
    while (start < text.length && /\s/.test(text.charAt(start))) start += 1
    // 完整内层 JSON 已遮蔽的编码值无需重复处理，也不能因此丢失后续正文。
    if (escapedWrapper && /^\\+"\[REDACTED\]\\+"\s*[,}\]]/.test(text.substring(start, start + 128))) continue
    let valueEnd = escapedWrapper ? -1 : _agentApiSessionSensitiveValueEnd(text, start)
    parts.push(text.substring(cursor, start), '"[REDACTED]"')
    if (valueEnd < 0) return parts.join('')
    cursor = valueEnd
    index = valueEnd - 1
  }
  return parts.length ? parts.join('') + text.substring(cursor) : text
}

// 明文赋值先于 JSON 片段扫描，避免引号内的空格、括号或转义拆出秘密后缀。
function _agentApiSessionMaskAssignments (text) {
  // 候选键统一交给对象/残缺 JSON 使用的识别器，避免各文本规则的键集合漂移。
  let pattern = /\b([a-z0-9_][a-z0-9_.-]*(?:[ \t]+key)?)\s*[:=]\s*/gi
  let parts = []
  let cursor = 0
  let match
  while ((match = pattern.exec(text))) {
    if (!_agentApiSessionSensitiveKey(match[1])) continue
    let normalizedKey = match[1].replace(/[^a-z0-9]/gi, '').toLowerCase()
    let start = pattern.lastIndex
    let end = start
    let quote = text.charAt(start)
    if (quote === '"' || quote === "'") {
      end++
      while (end < text.length) {
        if (text.charAt(end) === '\\') {
          end += 2
          continue
        }
        if (text.charAt(end++) === quote) break
      }
      // 闭合后的粘连字符不是可信边界，宁可丢弃余文。
      if (end < text.length && !/[\s,;\]}]/.test(text.charAt(end))) end = text.length
    } else if (quote === '\\') end = text.length
    else if (quote === '{' || quote === '[') {
      end = _agentApiSessionSensitiveValueEnd(text, start)
      if (end < 0) end = text.length
    } else {
      // 保留旧的无引号 Authorization/Cookie 整段语义；引号值始终先完整扫描。
      let boundary = /cookie/.test(normalizedKey) ? /[\r\n]/ : /authorization/.test(normalizedKey) ? /[\r\n,;]/ : /[\s,;]/
      while (end < text.length && !boundary.test(text.charAt(end))) end++
    }
    parts.push(text.substring(cursor, match.index), '[REDACTED]')
    cursor = Math.min(end, text.length)
    pattern.lastIndex = cursor
  }
  return parts.length ? parts.join('') + text.substring(cursor) : text
}

function _agentApiSessionSanitizeString (value, depth, fragmentDepth) {
  fragmentDepth = fragmentDepth || 0
  if (fragmentDepth > 8) return '[REDACTED]'
  let text = String(value || '')
  // 先解码完整 JSON，复用敏感键递归；标量不反复解析同一文本。
  try {
    let parsed = JSON.parse(text)
    if (parsed !== null && (typeof parsed === 'object' || typeof parsed === 'string')) {
      return JSON.stringify(_agentApiSessionSanitizeValue(parsed, depth + 1))
    }
  } catch (ignored) {
    // 非完整 JSON 继续扫描文本赋值与局部片段，不直接放行原文。
  }
  text = _agentApiSessionMaskAssignments(text)
  // 模型正文可能包含代码围栏或多个 JSON 片段，按括号配对提取并忽略字符串内的括号。
  let start = -1
  let nesting = 0
  let quoted = false
  let escaped = false
  let cursor = 0
  let parts = []
  for (let index = 0; index < text.length; index++) {
    let character = text.charAt(index)
    if (start < 0) {
      if (character !== '{' && character !== '[') continue
      start = index
      nesting = 0
      quoted = false
      escaped = false
    }
    if (quoted) {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') quoted = false
      continue
    }
    if (character === '"') quoted = true
    else if (character === '{' || character === '[') nesting += 1
    else if (character === '}' || character === ']') nesting -= 1
    if (nesting !== 0) continue
    parts.push(text.substring(cursor, start))
    try {
      let fragment = JSON.parse(text.substring(start, index + 1))
      parts.push(JSON.stringify(_agentApiSessionSanitizeValue(fragment, depth + 1)))
    } catch (ignoredFragment) {
      // 配对括号不一定是 JSON；去掉外围后有界重扫，不能跳过内部合法片段。
      parts.push(text.charAt(start) + _agentApiSessionSanitizeString(text.substring(start + 1, index), depth, fragmentDepth + 1) + character)
    }
    cursor = index + 1
    start = -1
  }
  if (start >= 0) {
    // 未闭合外围同样可能包含完整 JSON；沿用深度上限，避免反复扫描失控。
    parts.push(text.substring(cursor, start + 1))
    parts.push(_agentApiSessionSanitizeString(text.substring(start + 1), depth, fragmentDepth + 1))
    cursor = text.length
  }
  if (parts.length > 0) text = parts.join('') + text.substring(cursor)
  if (fragmentDepth === 0) text = _agentApiSessionMaskResidualKeys(text)
  text = text.replace(/data:[^,\s]+;base64,[a-z0-9+/=_-]+/gi, '[REDACTED]')
  text = text.replace(/\b(?:bearer|basic)\s+[a-z0-9._~+/=-]+/gi, '[REDACTED]')
  text = text.replace(/\bapi[-_ ]?key\s+[a-z0-9._~+/=-]+/gi, '[REDACTED]')
  text = text.replace(/\b[A-Za-z0-9+/_-]{160,}={0,2}\b/g, '[REDACTED]')
  return text
}

function _agentApiSessionSanitizeValue (value, depth) {
  if (depth > 8) {
    return '[REDACTED]'
  }
  if (typeof value === 'string') {
    return _agentApiSessionSanitizeString(value, depth)
  }
  if (value === null || typeof value === 'undefined' ||
    typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  if (Array.isArray(value)) {
    return value.map(function (item) {
      return _agentApiSessionSanitizeValue(item, depth + 1)
    })
  }
  if (typeof value === 'object') {
    let result = {}
    Object.keys(value).forEach(function (key) {
      result[key] = _agentApiSessionSensitiveKey(key) ? '[REDACTED]' : _agentApiSessionSanitizeValue(value[key], depth + 1)
    })
    return result
  }
  return String(value)
}

function _agentApiSessionLimitedBody (value, maxChars) {
  let sanitized = _agentApiSessionSanitizeValue(value, 0)
  let serialized = typeof sanitized === 'string' ? sanitized : JSON.stringify(sanitized)
  let originalLength = serialized.length
  let truncated = originalLength > maxChars
  let limited = truncated ? serialized.substring(0, maxChars) : serialized
  return { content: limited, truncated: truncated, originalLength: originalLength }
}

function _agentApiSessionNormalizeUsage (usage) {
  if (!usage || typeof usage !== 'object') return null
  let promptTokens = _agentApiSessionTokenNumber(usage.promptTokens)
  let completionTokens = _agentApiSessionTokenNumber(usage.completionTokens)
  let totalTokens = _agentApiSessionTokenNumber(usage.totalTokens)
  let cachedPromptTokens = _agentApiSessionTokenNumber(usage.cachedPromptTokens)
  let derived = usage.totalTokensDerived === true
  if (totalTokens === null && promptTokens !== null && completionTokens !== null) {
    totalTokens = promptTokens + completionTokens
    derived = true
  }
  return {
    promptTokens: promptTokens,
    completionTokens: completionTokens,
    totalTokens: totalTokens,
    cachedPromptTokens: cachedPromptTokens,
    totalTokensDerived: derived
  }
}

module.exports = {
  api: {
    sanitize: function (value) {
      return _agentApiSessionSanitizeValue(value, 0)
    },
    isSensitiveKey: _agentApiSessionSensitiveKey,
    limitedBody: _agentApiSessionLimitedBody,
    normalizeUsage: _agentApiSessionNormalizeUsage,
    isUsageKnown: _agentApiSessionUsageKnown
  }
}
