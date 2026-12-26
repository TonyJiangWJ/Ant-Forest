// Agent 任务定义的唯一入口：原始 Profile 存取、默认继承和纯 Hybrid 校验。
// 模块加载及构造仅接线；文件访问只发生在显式读取、枚举或保存时。

function isValidTaskId (taskId) {
  return typeof taskId === 'string' && /^[A-Za-z0-9_-]+$/.test(taskId)
}

function joinPath (basePath, fileName) {
  return basePath.replace(/\/$/, '') + '/' + fileName
}

let ProfilePaths = require('../storage/FileStore.js').Paths

function cloneValue (value) {
  if (Array.isArray(value)) return value.map(cloneValue)
  if (value && typeof value === 'object') {
    let result = {}
    Object.keys(value).forEach(function (key) {
      Object.defineProperty(result, key, {
        value: cloneValue(value[key]), enumerable: true, writable: true, configurable: true
      })
    })
    return result
  }
  return value
}

// 嵌套对象逐层覆盖，数组整体替换；返回独立副本，不共享阶段/工具等可变状态。
function mergeProfile (base, override) {
  let result = cloneValue(base || {})
  Object.keys(override || {}).forEach(function (key) {
    let value = override[key]
    let ownBase = Object.prototype.hasOwnProperty.call(result, key) ? result[key] : undefined
    let merged = isPlainObject(value) && isPlainObject(ownBase)
      ? mergeProfile(ownBase, value)
      : cloneValue(value)
    Object.defineProperty(result, key, {
      value: merged, enumerable: true, writable: true, configurable: true
    })
  })
  return result
}

// AutoJS 使用原生 files；Node 离线测试可显式注入 fileAccess，或使用 fs 回退。
// 这里不缓存 JSON，也不在构造时获取文件适配器。
function fileAccess () {
  if (typeof files !== 'undefined') {
    return {
      exists: function (file) {
        return files.exists(file)
      },
      read: function (file) {
        return files.read(file)
      },
      list: function (dir) {
        return files.listDir(dir) || []
      },
      write: function (file, text) {
        return files.write(file, text)
      },
      copy: function (from, to) {
        return files.copy(from, to)
      }
    }
  }
  let fs = require('fs')
  return {
    exists: function (file) {
      return fs.existsSync(file)
    },
    read: function (file) {
      return fs.readFileSync(file, 'utf8')
    },
    list: function (dir) {
      return fs.existsSync(dir) ? fs.readdirSync(dir) : []
    },
    write: function (file, text) {
      return fs.writeFileSync(file, text)
    },
    copy: function (from, to) {
      return fs.copyFileSync(from, to)
    }
  }
}

/** options.baseDir 是 Profile 目录；所有存取及默认继承固定使用同一个根目录。 */
function ProfileStore (options) {
  options = options || {}
  ProfilePaths.defineLazyPath(this, 'baseDir', function () {
    return options.baseDir || ProfilePaths.projectPath('config_data/agent_profiles')
  })
  this.fileAccess = options.fileAccess || null
}

ProfileStore.prototype.getPath = function (taskId) {
  if (!isValidTaskId(taskId)) throw new Error('非法 taskId：' + taskId)
  return joinPath(this.baseDir, taskId + '.json')
}

/** 返回原始文档副本，供编辑器保留未知字段；读取失败明确抛错。 */
ProfileStore.prototype.read = function (taskId) {
  let profilePath = this.getPath(taskId)
  let io = this.fileAccess || fileAccess()
  if (!io.exists(profilePath)) throw new Error('Profile 不存在：' + taskId)
  return JSON.parse(io.read(profilePath))
}

/** 枚举当前目录中的可用定义；损坏、禁用和身份不一致的文档不成为候选。 */
ProfileStore.prototype.list = function () {
  let io = this.fileAccess || fileAccess()
  let self = this
  return io.list(this.baseDir).map(function (fileName) {
    if (!/\.json$/.test(fileName)) return null
    let taskId = fileName.slice(0, -5)
    if (!isValidTaskId(taskId)) return null
    try {
      let profile = self.read(taskId)
      if (!isPlainObject(profile) || profile.enabled === false) return null
      if (profile.taskId && profile.taskId !== taskId) return null
      return {
        taskId: taskId,
        name: profile.name || taskId,
        path: self.getPath(taskId),
        enabled: true
      }
    } catch (error) {
      // 单个坏文件不能隐藏其余合法任务；直接 read 仍保留明确错误。
      return null
    }
  }).filter(function (profile) {
    return !!profile
  })
}

/** 先纯校验，再备份和写入；没有可绕过校验的替代 validator。 */
ProfileStore.prototype.save = function (taskId, profile) {
  let profilePath = this.getPath(taskId)
  let validation = validate(profile, taskId)
  if (!validation.success) throw new Error(validation.errors.join('；') || 'Hybrid Profile 校验失败')
  let io = this.fileAccess || fileAccess()
  let backupPath = profilePath + '.bak'
  if (io.exists(profilePath) && io.copy(profilePath, backupPath) === false) {
    throw new Error('Profile 备份失败：' + taskId)
  }
  if (io.write(profilePath, JSON.stringify(validation.normalized, null, 2) + '\n') === false) {
    throw new Error('Profile 保存失败：' + taskId)
  }
  return { success: true, path: profilePath, backupPath: backupPath }
}

/** 注册表只解释当前 Hybrid 定义，不创建 Runtime，也不补造历史格式或内置任务策略。 */
function TaskRegistry (options) {
  options = options || {}
  this.store = options.store || new ProfileStore(options)
}

/** 不存在、禁用、身份不一致或无效的任务返回 null，不回退成另一个任务。 */
TaskRegistry.prototype.get = function (taskId) {
  taskId = taskId || 'default'
  if (!isValidTaskId(taskId)) return null
  try {
    let profile = this.store.read(taskId)
    if (!isPlainObject(profile) || profile.enabled === false) return null
    if (profile.taskId && profile.taskId !== taskId) return null
    if (taskId !== 'default') {
      let defaults = this.store.read('default')
      if (!isPlainObject(defaults) || defaults.enabled === false) return null
      if (defaults.taskId && defaults.taskId !== 'default') return null
      profile = mergeProfile(defaults, profile)
    }
    profile.taskId = taskId
    profile.name = profile.name || taskId
    let validation = validate(profile, taskId)
    return validation.success ? validation.normalized : null
  } catch (error) {
    // 默认继承或指定任务读取失败都拒绝，不返回未验证的部分 Profile。
    return null
  }
}

TaskRegistry.prototype.listCandidates = function () {
  let self = this
  return this.store.list().map(function (item) {
    return self.get(item.taskId)
  }).filter(function (profile) {
    return !!profile
  })
}

// 下方校验只处理传入值，保持 Hybrid 的工具授权、阶段、效果及完成条件约束。

function isPlainObject (value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isNonEmptyString (value) {
  return typeof value === 'string' && value.trim().length > 0
}

function isPositiveNumber (value) {
  return typeof value === 'number' && isFinite(value) && value > 0
}

function isConfidenceNumber (value) {
  return typeof value === 'number' && isFinite(value) && value >= 0 && value <= 1
}

function addError (errors, message) {
  errors.push(message)
}

function validateArray (errors, value, fieldName, required) {
  if (!Array.isArray(value)) {
    if (required) {
      addError(errors, fieldName + ' 必须是数组')
    }
    return false
  }
  if (required && value.length === 0) {
    addError(errors, fieldName + ' 不能为空')
  }
  return true
}

function validateProfileTaskId (errors, profile, taskId) {
  if (!isNonEmptyString(profile.taskId)) {
    addError(errors, 'profile.taskId 必须是非空字符串')
    return
  }
  if (!isValidTaskId(profile.taskId)) {
    addError(errors, 'profile.taskId 包含非法字符')
    return
  }
  if (taskId && profile.taskId !== taskId) {
    addError(errors, 'profile.taskId 与保存目标不一致：' + profile.taskId + ' != ' + taskId)
  }
}

function validateRuntime (errors, profile) {
  if (!isPlainObject(profile.runtime)) {
    addError(errors, 'runtime 必须是对象')
    return
  }
  if (profile.runtime.mode !== 'hybrid') {
    addError(errors, 'runtime.mode 必须为 hybrid')
  }
  if (typeof profile.runtime.maxRounds !== 'undefined' && !isPositiveNumber(profile.runtime.maxRounds)) {
    addError(errors, 'runtime.maxRounds 必须是正数')
  }
  if (typeof profile.runtime.maxNoProgressRounds !== 'undefined' && !isPositiveNumber(profile.runtime.maxNoProgressRounds)) {
    addError(errors, 'runtime.maxNoProgressRounds 必须是正数')
  }
}

function validateToolsAndObserve (errors, profile) {
  if (!validateArray(errors, profile.tools, 'tools', true)) return
  profile.tools.forEach(function (tool, index) {
    if (!isNonEmptyString(tool)) {
      addError(errors, 'tools[' + index + '] 必须是非空字符串')
    }
  })
  if (profile.observe && profile.observe.includeVision === true && profile.tools.indexOf('vision.recognize') < 0) {
    addError(errors, 'observe.includeVision=true 时 tools 必须包含 vision.recognize')
  }
}

function validatePerception (errors, warnings, profile) {
  if (!isPlainObject(profile.perception)) {
    addError(errors, 'perception 必须是对象')
    return
  }
  let perception = profile.perception
  if (typeof perception.mode !== 'undefined' && ['local_first', 'vlm_first', ''].indexOf(perception.mode) < 0) {
    addError(errors, 'perception.mode 必须是 local_first/vlm_first/空值')
  }
  if (typeof perception.primary !== 'undefined' && ['local', 'vlm', ''].indexOf(perception.primary) < 0) {
    addError(errors, 'perception.primary 必须是 local/vlm/空值')
  }
  if (typeof perception.fallback !== 'undefined' && ['vlm', 'none', ''].indexOf(perception.fallback) < 0) {
    addError(errors, 'perception.fallback 必须是 vlm/none/空值')
  }
  if (typeof perception.minConfidence !== 'undefined' && !isConfidenceNumber(perception.minConfidence)) {
    addError(errors, 'perception.minConfidence 必须在 0-1 之间')
  }
  if (typeof perception.localMinConfidence !== 'undefined') {
    warnings.push('perception.localMinConfidence 已弃用：本地感知不再使用 confidence')
  }
  if (typeof perception.vlmFallbackMinConfidence !== 'undefined' && !isConfidenceNumber(perception.vlmFallbackMinConfidence)) {
    addError(errors, 'perception.vlmFallbackMinConfidence 必须在 0-1 之间')
  }
  if (typeof perception.timeout !== 'undefined' && !isPositiveNumber(perception.timeout)) {
    addError(errors, 'perception.timeout 必须是正数')
  }
  if (typeof perception.fallbackWhen !== 'undefined') {
    if (!Array.isArray(perception.fallbackWhen)) {
      addError(errors, 'perception.fallbackWhen 必须是数组')
    }
    else perception.fallbackWhen.forEach(function (item, index) {
      if (!isNonEmptyString(item)) {
        addError(errors, 'perception.fallbackWhen[' + index + '] 必须是非空字符串')
      }
      if (item === 'local_low_confidence') {
        warnings.push('perception.fallbackWhen.local_low_confidence 已弃用：请使用 local_unknown/local_no_actionable_target/local_conflict')
      }
    })
  }
  if (perception.localDecision) {
    if (!isPlainObject(perception.localDecision)) {
      addError(errors, 'perception.localDecision 必须是对象')
    }
    else ['certainty', 'riskLevel', 'actionability'].forEach(function (fieldName) {
      if (typeof perception.localDecision[fieldName] !== 'undefined' && !Array.isArray(perception.localDecision[fieldName])) {
        addError(errors, 'perception.localDecision.' + fieldName + ' 必须是数组')
      }
    })
  }
  if (perception.localRules) {
    if (!isPlainObject(perception.localRules)) {
      addError(errors, 'perception.localRules 必须是对象')
    }
    else ['rewardKeywords', 'taskEntryKeywords', 'doneKeywords', 'contentKeywords', 'popupRiskKeywords', 'safeCloseKeywords'].forEach(function (fieldName) {
      if (typeof perception.localRules[fieldName] !== 'undefined' && !Array.isArray(perception.localRules[fieldName])) {
        addError(errors, 'perception.localRules.' + fieldName + ' 必须是数组')
      }
    })
  }
  if (perception.mode === 'local_first' && (!profile.observe || profile.observe.includeAccessibility !== true)) {
    addError(errors, 'perception.mode=local_first 时 observe.includeAccessibility 必须为 true')
  }
  if (perception.mode === 'local_first' && (!profile.observe || profile.observe.includeOcr !== true)) {
    addError(errors, 'perception.mode=local_first 时 observe.includeOcr 必须为 true')
  }
  if (perception.fallback === 'vlm' && (!Array.isArray(profile.tools) || profile.tools.indexOf('vision.recognize') < 0)) {
    addError(errors, 'perception.fallback=vlm 时 tools 必须包含 vision.recognize')
  }
}

function validateEffectCondition (errors, condition, fieldName) {
  let allowedTypes = ['stageChanged', 'stageIs', 'pageTypeChanged', 'pageTypeIs', 'targetStateIs', 'packageChanged', 'packageIs', 'completionMatched']
  if (!isPlainObject(condition) || !isNonEmptyString(condition.type)) {
    addError(errors, fieldName + '.type 必须是非空字符串')
    return
  }
  if (allowedTypes.indexOf(condition.type) < 0) {
    addError(errors, fieldName + '.type 不受支持：' + condition.type)
  }
  if (['stageIs', 'pageTypeIs', 'packageIs'].indexOf(condition.type) >= 0 && !isNonEmptyString(condition.value)) {
    addError(errors, fieldName + '.value 必须是非空字符串')
  }
  if (condition.type === 'targetStateIs') {
    if (!isNonEmptyString(condition.targetRole || condition.target)) {
      addError(errors, fieldName + '.targetRole 必须是非空字符串')
    }
    if (typeof condition.value === 'undefined') {
      addError(errors, fieldName + '.value 不能为空')
    }
  }
  if (condition.type === 'packageChanged' && typeof condition.allowedPackages !== 'undefined') {
    if (!Array.isArray(condition.allowedPackages) || condition.allowedPackages.length === 0) {
      addError(errors, fieldName + '.allowedPackages 必须是非空数组')
    }
  }
}

function validateEffectContract (errors, contract, fieldName) {
  if (!isPlainObject(contract)) {
    addError(errors, fieldName + ' 必须是对象')
    return
  }
  let hasConditions = false
  ;['anyOf', 'allOf'].forEach(function (groupName) {
    if (typeof contract[groupName] === 'undefined') return
    hasConditions = true
    if (!Array.isArray(contract[groupName]) || contract[groupName].length === 0) {
      addError(errors, fieldName + '.' + groupName + ' 必须是非空数组')
      return
    }
    contract[groupName].forEach(function (condition, index) {
      validateEffectCondition(errors, condition, fieldName + '.' + groupName + '[' + index + ']')
    })
  })
  if (!hasConditions) {
    addError(errors, fieldName + ' 必须声明 anyOf 或 allOf')
  }
}

function validateLearningContract (errors, profile) {
  if (typeof profile.taskFamily !== 'undefined' && !isNonEmptyString(profile.taskFamily)) {
    addError(errors, 'taskFamily 必须是非空字符串')
  }
  if (typeof profile.experience === 'undefined') return
  if (!isPlainObject(profile.experience)) {
    addError(errors, 'experience 必须是对象')
    return
  }
  if (typeof profile.experience.enabled !== 'boolean') {
    addError(errors, 'experience.enabled 必须是 boolean')
  }
  if (!isPositiveNumber(profile.experience.maxResults) || profile.experience.maxResults > 3 || Math.floor(profile.experience.maxResults) !== profile.experience.maxResults) {
    addError(errors, 'experience.maxResults 必须是 1-3 的整数')
  }
  if (typeof profile.experience.minScore !== 'number' || !isFinite(profile.experience.minScore) || profile.experience.minScore < 0 || profile.experience.minScore > 100) {
    addError(errors, 'experience.minScore 必须在 0-100 之间')
  }
}

function validateStages (errors, warnings, profile) {
  if (!validateArray(errors, profile.stages, 'stages', true)) return
  let ids = {}
  let tools = Array.isArray(profile.tools) ? profile.tools : []
  profile.stages.forEach(function (stage, index) {
    let prefix = 'stages[' + index + ']'
    if (!isPlainObject(stage)) {
      addError(errors, prefix + ' 必须是对象')
      return
    }
    if (!isNonEmptyString(stage.id)) {
      addError(errors, prefix + '.id 必须是非空字符串')
    } else if (ids[stage.id]) {
      addError(errors, 'stages[].id 不得重复：' + stage.id)
    } else {
      ids[stage.id] = true
    }
    if (validateArray(errors, stage.allowedTools, prefix + '.allowedTools', true)) {
      stage.allowedTools.forEach(function (tool) {
        if (tools.indexOf(tool) < 0) {
          addError(errors, prefix + '.allowedTools 使用未授权工具：' + tool)
        }
      })
    }
    validateArray(errors, stage.expectedPageTypes, prefix + '.expectedPageTypes', true)
    if (typeof stage.expectedEffects === 'undefined') {
      warnings.push(prefix + '.expectedEffects 缺失：动作成功将记为 unverified_success')
    }
    else validateEffectContract(errors, stage.expectedEffects, prefix + '.expectedEffects')
    if (typeof stage.actionEffects !== 'undefined') {
      if (!isPlainObject(stage.actionEffects)) {
        addError(errors, prefix + '.actionEffects 必须是对象')
      }
      else Object.keys(stage.actionEffects).forEach(function (actionKey) {
        if (!isNonEmptyString(actionKey)) {
          addError(errors, prefix + '.actionEffects 的动作键不能为空')
        }
        validateEffectContract(errors, stage.actionEffects[actionKey], prefix + '.actionEffects[' + actionKey + ']')
      })
    }
  })
}

function validateGuardrails (errors, profile) {
  if (!isPlainObject(profile.guardrails)) {
    addError(errors, 'guardrails 必须是对象')
    return
  }
  ;['maxRounds', 'maxRecoveryAttempts', 'maxSameActionRepeats', 'maxSameCoordinateRepeats', 'maxConsecutiveNoTask'].forEach(function (fieldName) {
    if (typeof profile.guardrails[fieldName] !== 'undefined' && !isPositiveNumber(profile.guardrails[fieldName])) {
      addError(errors, 'guardrails.' + fieldName + ' 必须是正数')
    }
  })
  if (profile.guardrails.forbidden && !Array.isArray(profile.guardrails.forbidden)) {
    addError(errors, 'guardrails.forbidden 必须是数组')
  }
}

function validateCompletionAndPrompts (errors, profile) {
  if (!isPlainObject(profile.completion)) {
    addError(errors, 'completion 必须是对象')
  } else {
    validateArray(errors, profile.completion.successWhen, 'completion.successWhen', true)
    validateArray(errors, profile.completion.failWhen, 'completion.failWhen', true)
  }
  if (profile.prompts && typeof profile.prompts.workflow !== 'undefined' && !Array.isArray(profile.prompts.workflow)) {
    addError(errors, 'prompts.workflow 必须是数组')
  }
}

function validateLogging (errors, profile) {
  if (typeof profile.logging === 'undefined') return
  if (!isPlainObject(profile.logging)) {
    addError(errors, 'logging 必须是对象')
    return
  }
  ;['rawTextPreviewLength', 'argumentPreviewLength'].forEach(function (fieldName) {
    if (typeof profile.logging[fieldName] !== 'undefined' && !isPositiveNumber(profile.logging[fieldName])) {
      addError(errors, 'logging.' + fieldName + ' 必须是正数')
    }
  })
  ;['includeCodeLocation', 'promptPreview', 'observationPreview'].forEach(function (fieldName) {
    if (typeof profile.logging[fieldName] !== 'undefined' && typeof profile.logging[fieldName] !== 'boolean') {
      addError(errors, 'logging.' + fieldName + ' 必须是 boolean')
    }
  })
}

function normalizeHybridProfile (profile) {
  if (!isPlainObject(profile)) return profile
  return JSON.parse(JSON.stringify(profile))
}

function validate (profile, taskId) {
  let errors = []
  let warnings = []
  if (!isPlainObject(profile)) {
    return { success: false, errors: ['profile 必须是对象'], warnings: warnings, normalized: profile }
  }
  profile = normalizeHybridProfile(profile)
  if (typeof profile.workflowV2 !== 'undefined') {
    addError(errors, 'workflowV2 已废弃，不允许出现在 Hybrid Profile 中')
  }
  validateProfileTaskId(errors, profile, taskId)
  validateLearningContract(errors, profile)
  validateRuntime(errors, profile)
  validateToolsAndObserve(errors, profile)
  validatePerception(errors, warnings, profile)
  validateStages(errors, warnings, profile)
  validateGuardrails(errors, profile)
  validateCompletionAndPrompts(errors, profile)
  validateLogging(errors, profile)
  return { success: errors.length === 0, errors: errors, warnings: warnings, normalized: profile }
}


module.exports = {
  ProfileStore: ProfileStore,
  TaskRegistry: TaskRegistry,
  validate: validate,
  normalize: normalizeHybridProfile,
  mergeProfile: mergeProfile,
  isValidTaskId: isValidTaskId
}
