let is_pro = !!Object.prototype.toString.call(com.stardust.autojs.core.timing.TimedTask.Companion).match(/Java(Class|Object)/)
let commonDefaultConfig = {
  is_pro: is_pro,
  // 开启websocket实时监控
  enable_websocket_hijack: false,
  // 记录解锁设备标志
  unlock_device_flag: 'normal',
  // 解锁密码
  password: '',
  // 是否无限尝试解锁，默认false，解锁失败三次直接退出执行
  infinite_retry_unlock: false,
  // 静音执行
  mute_exec: false,
  // 当等待时是否释放截图权限
  release_screen_capture_when_waiting: false,
  // 是否不设置自动启动
  not_setup_auto_start: false,
  disable_all_auto_start: false,
  // 解锁控件查找超时时间
  timeout_unlock: 1000,
  // 查找控件默认超时时间
  timeout_findOne: 1000,
  // 校验控件是否存在的默认超时时间
  timeout_existing: 8000,
  // 异步等待截图，当截图超时后重新获取截图 默认开启
  async_waiting_capture: true,
  // 异步截图等待超时时间
  capture_waiting_time: 500,
  // 截图最小间隔时间 避免连续截图失败 默认10ms
  capture_screen_gap: 10,
  // 显示调试日志
  show_debug_log: true,
  // 调试日志中是否显示引擎ID
  show_engine_id: false,
  // 日志保留天数
  log_saved_days: 3,
  // 开发模式
  develop_mode: false,
  // 开发保存模式 是否保存一些开发用的数据
  develop_saving_mode: false,
  // 是否保存YOLO训练用的图片数据
  save_yolo_train_data: false,
  // 是否开启YOLO识别
  detect_by_yolo: false,
  // 是否使用YOLO26 端到端模型
  using_yolo_end2end: false,
  // 解锁时是否校验设备姿态
  check_device_posture: false,
  // 是否同时校验距离传感器
  check_distance: false,
  // 姿态z轴加速度阈值
  posture_threshold_z: 6,
  // 电量保护，低于该值延迟60分钟执行脚本
  battery_keep_threshold: 20,
  // 开发用开关，截图并保存一些图片
  auto_lock: device.sdkInt >= 28,
  // 自动锁屏时下拉状态栏工具中锁屏按钮位置
  lock_x: 150,
  lock_y: 970,
  // 设备宽高
  device_width: device.width,
  device_height: device.height,
  // 是否根据当前锁屏状态来设置屏幕亮度，当锁屏状态下启动时 设置为最低亮度，结束后设置成自动亮度
  auto_set_brightness: false,
  // 锁屏启动关闭提示框
  dismiss_dialog_if_locked: true,
  // 佛系模式 亮屏时自动设置5分钟的倒计时任务
  buddha_like_mode: false,
  // 是否自动允许截图权限
  request_capture_permission: true,
  // 自动允许时，查找的按钮控件文本
  capture_permission_button: 'START NOW|立即开始|允许',
  // 是否保存日志文件，如果设置为保存，则日志文件会按时间分片备份在logback/文件夹下
  save_log_file: true,
  // 异步写入日志文件
  async_save_log_file: true,
  // 默认单日志文件大小单位kb
  back_size: '100',
  // 控制台最大日志长度，仅免费版有用
  console_log_maximum_size: 1500,
  // 是否开启通话状态监听
  enable_call_state_control: false,
  // 单脚本模式 是否只运行一个脚本 不会同时使用其他的 开启单脚本模式 会取消任务队列的功能。
  // 比如同时使用蚂蚁庄园 则保持默认 false 否则设置为true 无视其他运行中的脚本
  single_script: false,
  // 滑动起始底部高度
  bottomHeight: 200,
  // 是否使用模拟的滑动，如果滑动有问题开启这个 当前默认关闭 经常有人手机上有虚拟按键 然后又不看文档注释的
  useCustomScrollDown: false,
  // 排行榜列表下滑速度 200毫秒 不要太低否则滑动不生效 仅仅针对useCustomScrollDown=true的情况
  scrollDownSpeed: 200,
  // 延迟启动时延 5秒 悬浮窗中进行的倒计时时间
  delayStartTime: 5,
  // 本地ocr优先级
  local_ocr_priority: 'auto',
  // 是否自动设置状态栏高度
  auto_set_bang_offset: true,
  // 当前状态栏偏移量
  bang_offset: 0,
  // 视频app，当前app前台时先退出到桌面再打开支付宝 避免小窗执行
  video_packages: [{ packageName: 'tv.danmaku.bili', appName: '哔哩哔哩' }],
  // 当以下包正在前台运行时，延迟执行
  skip_running_packages: [],
  // 默认情况下包名相同且重复多次时才提醒，开启后连续白名单跳过三次即提醒
  warn_skipped_ignore_package: false,
  // 当白名单跳过多次时 是否提示
  warn_skipped_too_much: false,
  // 开启可视化工具
  enable_visual_helper: false,
  // 当AutoJS崩溃时是否自动重启
  auto_restart_when_crashed: true,
  // 是否校验版本更新
  auto_check_update: true,
  // 设置无障碍权限时开启其他的无障碍权限
  other_accessisibility_services: '',
  // 不需要执行resolver
  noneed_resolve_dex: false,
  // 标记是否清除webview缓存
  clear_webview_cache: false,
  // 配置界面webview打印日志
  webview_loging: false,
  // 论坛地址
  forum_url: 'https://autoscripts.flarum.cloud/',
  // 是否在脚本执行完毕后发送通知
  show_summary_notice: true,
  // 使用手势杀死APP
  killAppWithGesture: true,
  // 不显示悬浮窗日志，避免性能消耗
  do_not_show_floaty_log: false,
}


module.exports = (default_config, options) => {
  let { CONFIG_STORAGE_NAME, PROJECT_NAME, no_cache_configs, securityFields } = options
  let config = {}
  let currentEngine = engines.myEngine().getSource() + ''
  let isRunningMode = currentEngine.endsWith('/config.js') && typeof module === 'undefined'
  // 文件更新后直接生效，不使用缓存的值
  no_cache_configs = ['release_access_token', 'code_version'].concat(no_cache_configs || [])
  securityFields = ['password', 'alipay_lock_password'].concat(securityFields || [])
  if (securityFields.indexOf('agent_settings') < 0) {
    securityFields.push('agent_settings')
  }
  let storageConfig = storages.create(CONFIG_STORAGE_NAME)
  let AesUtil = require('./lib/AesUtil.js')
  let aesKey = device.getAndroidId()
  let aiConfigRules = require('./lib/AIRequestConfig.js')
  let agentSettingsRules = require('./lib/agent/Settings.js')
  let agentSettingsPrefix = 'AGENT_SETTINGS_V1:'
  let ambiguousSecurityFields = {}

  function agentStorageError () {
    return aiConfigRules.error('agent_settings', 'Agent 配置读写失败或版本不支持，请重新加载或恢复有效备份', 'AGENT_SETTINGS_STORAGE_ERROR')
  }

  // 缺记录只补新结构默认值；损坏时清除内存凭证，不沿用旧对象或旧平铺字段。
  function reloadAgentSettings () {
    try {
      storageConfig = storages.create(CONFIG_STORAGE_NAME)
      let storedSettings = storageConfig.get('agent_settings')
      config.agent_settings = typeof storedSettings === 'undefined'
        ? agentSettingsRules.resolve()
        : getConfigValue(storedSettings, 'agent_settings')
      return agentSettingsRules.resolve(config.agent_settings)
    } catch (agentReadError) {
      config.agent_settings = agentSettingsRules.resolve()
      throw agentStorageError()
    }
  }

  // 整对象先校验、加密、持久化并回读；确认完成前不更新内存配置。
  function writeAgentSettings (value) {
    let settings = agentSettingsRules.resolve(value)
    let encoded = encodeConfigValue(settings, 'agent_settings')
    try {
      let targetStorage = storages.create(CONFIG_STORAGE_NAME)
      if (targetStorage.put('agent_settings', encoded) === false ||
        targetStorage.get('agent_settings') !== encoded) {
          throw agentStorageError()
        }
    } catch (agentWriteError) {
      // 写入结果不确定时不继续使用旧凭证，也不盲目回写旧记录。
      config.agent_settings = agentSettingsRules.resolve()
      throw agentStorageError()
    }
    config.agent_settings = settings
    return agentSettingsRules.resolve(settings)
  }

  // AI 记录读改写共用文件锁，revision 比较本身不能替代互斥。
  // 锁文件保留稳定路径，只释放句柄；同 JVM 重叠锁按竞争限时等待。
  function withAIRecordLock (aiLockedAction) {
    let aiLockFile = null
    let aiLockChannel = null
    let aiFileLock = null
    try {
      let aiLockPath = new java.io.File(context.getFilesDir(), CONFIG_STORAGE_NAME + '.ai-request.lock')
      aiLockFile = new java.io.RandomAccessFile(aiLockPath, 'rw')
      aiLockChannel = aiLockFile.getChannel()
      let aiLockDeadline = Number(java.lang.System.nanoTime()) + 5000000000
      while (!aiFileLock) {
        try {
          aiFileLock = aiLockChannel.tryLock()
        } catch (aiLockException) {
          let aiJavaException = aiLockException.javaException || aiLockException
          if (!(aiJavaException instanceof java.nio.channels.OverlappingFileLockException)) {
            throw aiConfigRules.error('', 'AI 配置锁不可用', 'AI_STORAGE_ERROR')
          }
        }
        if (!aiFileLock) {
          if (java.lang.System.nanoTime() >= aiLockDeadline) {
            throw aiConfigRules.error('', 'AI 配置正在被修改，请稍后重试', 'AI_CONFIG_BUSY')
          }
          sleep(25)
        }
      }
      // 获锁后再刷新本引擎的存储包装，锁内操作不沿用锁前读取的记录。
      storageConfig = storages.create(CONFIG_STORAGE_NAME)
      return aiLockedAction()
    } finally {
      try {
        if (aiFileLock) {
          aiFileLock.release()
        }
      } finally {
        try {
          if (aiLockChannel) {
            aiLockChannel.close()
          }
        } finally {
          if (aiLockFile) {
            aiLockFile.close()
          }
        }
      }
    }
  }
  // 持久化边界接收逻辑值：结构化敏感配置整对象序列化，不能拆分凭证。
  // 加密后须能还原原值；调用方不能预先加密，也不能把密文发布到运行时。
  function encodeConfigValue (aiLogicalValue, aiEncodeField) {
    if (aiEncodeField === 'agent_settings') {
      let agentPlaintext = JSON.stringify(agentSettingsRules.resolve(aiLogicalValue))
      try {
        let agentCiphertext = AesUtil.encrypt(agentPlaintext, aesKey)
        if (!agentCiphertext || AesUtil.decrypt(agentCiphertext, aesKey) !== agentPlaintext) {
          throw agentStorageError()
        }
        return agentSettingsPrefix + agentCiphertext
      } catch (agentEncryptError) {
        throw agentStorageError()
      }
    }
    if (securityFields.indexOf(aiEncodeField) < 0) {
      return aiLogicalValue
    }
    let aiPlaintext = aiEncodeField === 'ai_request_config' ? JSON.stringify(aiLogicalValue) : aiLogicalValue
    if (typeof aiPlaintext !== 'string') {
      throw aiConfigRules.error('', '敏感配置必须为文本', 'AI_STORAGE_ERROR')
    }
    let aiCiphertext = AesUtil.encrypt(aiPlaintext, aesKey)
    if (!aiCiphertext || AesUtil.decrypt(aiCiphertext, aesKey) !== aiPlaintext) {
      throw aiConfigRules.error('', '配置加密失败，未保存', 'AI_STORAGE_ERROR')
    }
    return (aiEncodeField === 'ai_request_config' ? 'AI_REQUEST_V1:' : 'SECRET_V1:') + aiCiphertext
  }
  function readAIRecordLocked () {
    try {
      let aiStoredRecord = storageConfig.get('ai_request_config')
      // 缺新记录仅返回未配置状态，不读取旧答题字段，也不在加载时补写。
      if (typeof aiStoredRecord === 'undefined') {
        return aiConfigRules.getDefaults()
      }
      let aiReadRecord = getConfigValue(aiStoredRecord, 'ai_request_config')
      if (aiReadRecord.timeoutMigrationVersion === 0) {
        migrateAIRecordTimeout(aiReadRecord)
        aiReadRecord.revision += 1
        aiConfigRules.validateForSave(aiReadRecord, { allowEmpty: true, allowCleared: true })
        return writeAIRecordLocked(aiReadRecord)
      }
      return aiReadRecord
    } catch (aiMigrationError) {
      config.ai_request_config = aiConfigRules.getDefaults()
      throw aiConfigRules.error('', 'AI 配置读取或迁移失败，请重新加载', 'AI_STORAGE_ERROR')
    }
  }
  function migrateAIRecordTimeout (aiMigrationRecord) {
    if (aiMigrationRecord.timeoutMigrationVersion === 0) {
      if (aiMigrationRecord.timeoutSeconds === 60) {
        aiMigrationRecord.timeoutSeconds = 300
      }
      aiMigrationRecord.timeoutMigrationVersion = 1
    }
    return aiMigrationRecord
  }
  function writeAIRecordLocked (aiRecord) {
    let aiOldStoredRecord
    let aiEncodedRecord
    try {
      // reset/import/overwrite 也必须校验最终 revision；加密失败同样停用缓存凭据。
      aiRecord = aiConfigRules.validateForSave(aiRecord, { allowEmpty: true, allowCleared: true })
      aiOldStoredRecord = storageConfig.get('ai_request_config')
      aiEncodedRecord = encodeConfigValue(aiRecord, 'ai_request_config')
      if (storageConfig.put('ai_request_config', aiEncodedRecord) === false) {
        throw new Error('commit')
      }
      if (storageConfig.get('ai_request_config') !== aiEncodedRecord) {
        throw new Error('readback')
      }
    } catch (aiWriteFailure) {
      // 仍持有锁且存储等于本次尝试值时才恢复旧值，避免覆盖不同记录。
      // 恢复只作尽力处理；写入失败仍停用内存配置并报错，不宣称回滚成功。
      try {
        if (typeof aiEncodedRecord === 'string' && storageConfig.get('ai_request_config') === aiEncodedRecord) {
          if (typeof aiOldStoredRecord === 'undefined') {
            storageConfig.remove('ai_request_config')
          } else {
            storageConfig.put('ai_request_config', aiOldStoredRecord)
          }
        }
      } catch (aiRestoreFailure) {}
      config.ai_request_config = aiConfigRules.getDefaults()
      throw aiConfigRules.error('', 'AI 配置写入失败，请重新加载', 'AI_STORAGE_ERROR')
    }
    config.ai_request_config = aiConfigRules.normalize(aiRecord)
    return aiConfigRules.normalize(aiRecord)
  }

  // 复制公共配置
  default_config = Object.assign({}, commonDefaultConfig, default_config)
  Object.keys(default_config).forEach(key => {
    if (key === 'agent_settings') {
      try {
        reloadAgentSettings()
      } catch (agentLoadError) {
        console.error('Agent 配置读取失败，请恢复有效备份')
      }
      return
    }
    let storedVal = storageConfig.get(key)
    if (typeof storedVal !== 'undefined' && no_cache_configs.indexOf(key) < 0) {
      try {
        config[key] = getConfigValue(storedVal, key)
      } catch (aiLoadError) {
        config[key] = default_config[key]
        console.error('配置读取失败：', key)
      }
    } else {
      config[key] = default_config[key]
    }
  })


  config.scaleRate = (() => {
    let width = config.device_width
    if (width >= 1440) {
      return 1440 / 1080
    } else if (width < 1000) {
      return 720 / 1080
    } else {
      if (config.device_width * config.device_height > 3000000) {
        // K50U 1.5k屏幕
        return config.device_width / 1080
      }
      return 1
    }
  })()

  config.loadAgentSettings = reloadAgentSettings

  config.loadAIRequestConfig = function () {
    return withAIRecordLock(function () {
      let aiLoadedRecord = readAIRecordLocked()
      config.ai_request_config = aiLoadedRecord
      return aiConfigRules.normalize(aiLoadedRecord)
    })
  }
  config.saveAIRequestConfig = function (aiSaveInput) {
    return withAIRecordLock(function () {
      let aiCurrentRecord = readAIRecordLocked()
      return writeAIRecordLocked(aiConfigRules.prepareSave(aiCurrentRecord, aiSaveInput))
    })
  }
  config.resetAIRequestConfig = function () {
    return withAIRecordLock(function () {
      let aiResetCurrent = readAIRecordLocked()
      let aiResetRecord = aiConfigRules.getDefaults()
      aiResetRecord.revision = aiResetCurrent.revision + 1
      return writeAIRecordLocked(aiResetRecord)
    })
  }
  config.exportLogicalConfig = function () {
    let aiExportConfig = {}
    Object.keys(default_config).forEach(aiExportKey => {
      if (aiExportKey === 'ai_request_config') {
        aiExportConfig[aiExportKey] = config.loadAIRequestConfig()
      } else if (aiExportKey === 'agent_settings') {
        // 返回逻辑快照供外层备份整体加密，不导出设备绑定的内层密文。
        aiExportConfig[aiExportKey] = reloadAgentSettings()
      } else {
        let aiExportStored = storageConfig.get(aiExportKey)
        aiExportConfig[aiExportKey] = typeof aiExportStored === 'undefined'
          ? config[aiExportKey]
          : getConfigValue(aiExportStored, aiExportKey)
        if (ambiguousSecurityFields[aiExportKey]) {
          throw aiConfigRules.error(aiExportKey, '旧敏感字段需要重新输入：' + aiExportKey, 'AI_LEGACY_SECRET_AMBIGUOUS')
        }
      }
    })
    return { formatVersion: 1, config: aiExportConfig }
  }
  config.importLogicalConfig = function (aiBackup, aiSourceKey) {
    let aiVersionedBackup = aiBackup && aiBackup.formatVersion === 1
    if (aiBackup && typeof aiBackup.formatVersion !== 'undefined' && !aiVersionedBackup) {
      throw aiConfigRules.error('', '不支持的备份版本')
    }
    let aiImportConfig = aiVersionedBackup ? aiBackup.config : aiBackup
    if (!aiImportConfig || typeof aiImportConfig !== 'object') {
      throw aiConfigRules.error('', '备份格式无效')
    }
    Object.keys(aiImportConfig).forEach(function (key) {
      if (/^agent_settings\./.test(key)) {
        throw aiConfigRules.error('agent_settings', 'Agent 配置必须整对象导入', 'AGENT_SETTINGS_INVALID')
      }
    })
    let aiImportPrepared = {}
    Object.keys(default_config).forEach(aiImportKey => {
      if (!Object.prototype.hasOwnProperty.call(aiImportConfig, aiImportKey)) {
        return
      }
      let aiImportValue = aiImportConfig[aiImportKey]
      if (aiImportKey === 'agent_settings') {
        // 仅接受新逻辑对象或带明确版本的源设备密文，不猜测旧格式。
        aiImportValue = typeof aiImportValue === 'string'
          ? decodeAgentSettings(aiImportValue, aiSourceKey || aesKey)
          : agentSettingsRules.resolve(aiImportValue)
      } else if (securityFields.indexOf(aiImportKey) >= 0 && aiImportKey !== 'ai_request_config') {
        if (typeof aiImportValue !== 'string') {
          throw aiConfigRules.error(aiImportKey, '敏感字段格式无效')
        }
        if (!aiVersionedBackup && aiImportValue) {
          let aiDecodedLegacy = AesUtil.decrypt(aiImportValue.replace(/^SECRET_V1:/, ''), aiSourceKey || aesKey)
          if (!aiDecodedLegacy) {
            throw aiConfigRules.error(aiImportKey, '旧备份凭据来源不明，请重新输入：' + aiImportKey, 'AI_LEGACY_SECRET_AMBIGUOUS')
          }
          aiImportValue = aiDecodedLegacy
        }
      }
      if (aiImportKey === 'ai_request_config') {
        aiImportValue = migrateAIRecordTimeout(aiConfigRules.validateForSave(aiImportValue, { allowEmpty: true, allowCleared: true }))
      }
      encodeConfigValue(aiImportValue, aiImportKey)
      aiImportPrepared[aiImportKey] = aiImportValue
    })
    // 先校验整批再开始写入，但这不是全局多字段事务。
    // AI 必须先按单记录加锁保存，不能落入下方 _config 扩展字段拆写分支。
    if (aiImportPrepared.ai_request_config) {
      withAIRecordLock(function () {
        let aiImportRevision = 0
        try {
          aiImportRevision = readAIRecordLocked().revision
        } catch (aiImportReadError) {
          // 仅允许已校验的备份修复损坏 V1 记录；可识别的未来版本仍拒绝覆盖。
          let aiDamagedRecord = storageConfig.get('ai_request_config')
          if (aiImportReadError.code !== 'AI_STORAGE_ERROR' || typeof aiDamagedRecord !== 'string' ||
            aiDamagedRecord.indexOf('AI_REQUEST_V1:') !== 0) {
              throw aiImportReadError
            }
          let aiDamagedLogical = null
          try {
            aiDamagedLogical = JSON.parse(AesUtil.decrypt(aiDamagedRecord.substring(14), aesKey))
          } catch (aiDamagedParseError) {}
          if (aiDamagedLogical && ((typeof aiDamagedLogical.schemaVersion !== 'undefined' &&
            aiDamagedLogical.schemaVersion !== 1) || (typeof aiDamagedLogical.timeoutMigrationVersion !== 'undefined' &&
            [0, 1].indexOf(aiDamagedLogical.timeoutMigrationVersion) < 0))) {
              throw aiImportReadError
            }
          // 有效旧记录的迁移失败不是损坏备份修复场景，不能吞错后继续覆盖。
          let aiDamagedValid = false
          try {
            aiConfigRules.validateForSave(aiDamagedLogical, { allowEmpty: true, allowCleared: true })
            aiDamagedValid = true
          } catch (aiDamagedValidationError) {}
          if (aiDamagedValid) throw aiImportReadError
          aiImportRevision = aiImportPrepared.ai_request_config.revision
        }
        let aiImportRecord = aiImportPrepared.ai_request_config
        aiImportRecord.revision = aiImportRevision + 1
        writeAIRecordLocked(aiImportRecord)
      })
    }
    Object.keys(aiImportPrepared).forEach(aiApplyKey => {
      if (aiApplyKey === 'ai_request_config') {
        return
      }
      let aiApplyValue = aiImportPrepared[aiApplyKey]
      if (/_config$/.test(aiApplyKey) && aiApplyValue && typeof aiApplyValue === 'object') {
        Object.keys(default_config[aiApplyKey]).forEach(aiExtensionKey => {
          if (typeof aiApplyValue[aiExtensionKey] !== 'undefined') {
            config.overwrite(aiApplyKey.replace(/_config$/, '') + '.' + aiExtensionKey, aiApplyValue[aiExtensionKey])
          }
        })
      } else {
        config.overwrite(aiApplyKey, aiApplyValue)
      }
    })
    return true
  }
  try {
    config.loadAIRequestConfig()
  } catch (aiInitialFailure) {
    console.error('AI 配置未就绪，请打开 AI 服务配置')
  }

  // 覆写配置信息
  config.overwrite = (key, value) => {
    if (/^agent_settings\./.test(key)) {
      throw aiConfigRules.error('agent_settings', 'Agent 配置必须整对象保存', 'AGENT_SETTINGS_INVALID')
    }
    if (key === 'agent_settings') {
      return writeAgentSettings(value)
    }
    if (/^ai_request(?:_config)?\./.test(key)) {
      throw aiConfigRules.error('', 'AI 配置必须整记录保存')
    }
    // 通用覆写也必须整记录校验；凭据或其目标变更交给专用确认入口，
    // 不能通过直接写对象绕过 revision 与凭据归属检查。
    if (key === 'ai_request_config') {
      if (value === default_config.ai_request_config) {
        return config.resetAIRequestConfig()
      }
      return withAIRecordLock(function () {
        let aiOverwriteCurrent = readAIRecordLocked()
        if (!value || value.revision !== aiOverwriteCurrent.revision) {
          throw aiConfigRules.error('', '配置已变更，请重新加载', 'AI_CONFIG_CONFLICT')
        }
        let aiOverwriteValue = aiConfigRules.validateForSave(value, { allowEmpty: true, allowCleared: true })
        if (aiOverwriteValue.apiKey && (
          aiOverwriteValue.baseUrl !== aiOverwriteCurrent.baseUrl ||
          aiOverwriteValue.provider !== aiOverwriteCurrent.provider ||
          aiOverwriteValue.authMode !== aiOverwriteCurrent.authMode ||
          aiOverwriteValue.apiKey !== aiOverwriteCurrent.apiKey)) {
            throw aiConfigRules.error('', '凭据变更请使用专用 AI 保存入口')
          }
        aiOverwriteValue.timeoutMigrationVersion = aiOverwriteCurrent.timeoutMigrationVersion
        aiOverwriteValue.revision = aiOverwriteCurrent.revision + 1
        return writeAIRecordLocked(aiOverwriteValue)
      })
    }
    let storage_name = CONFIG_STORAGE_NAME
    let config_key = key
    if (key.indexOf('.') > -1) {
      let keyPair = key.split('.')
      storage_name = CONFIG_STORAGE_NAME + '_' + keyPair[0]
      key = keyPair[1]
      config_key = keyPair[0] + '_config'
      if (!config.hasOwnProperty(config_key) || !config[config_key].hasOwnProperty(key)) {
        return
      }
    } else {
      if (!config.hasOwnProperty(config_key)) {
        return
      }
    }
    let aiEncodedValue = encodeConfigValue(value, config_key)
    let aiTargetStorage = storages.create(storage_name)
    if (aiTargetStorage.put(key, aiEncodedValue) === false) {
      throw aiConfigRules.error('', '配置保存失败', 'AI_STORAGE_ERROR')
    }
    if (JSON.stringify(aiTargetStorage.get(key)) !== JSON.stringify(aiEncodedValue)) {
      throw aiConfigRules.error('', '配置保存失败', 'AI_STORAGE_ERROR')
    }
    if (config_key !== key) {
      config[config_key][key] = value
    } else {
      config[config_key] = value
    }
    delete ambiguousSecurityFields[config_key]
    console.verbose('覆写配置', storage_name, key)
  }

  config.persistCurrentScriptInfo = () => {
    let PUB_INFO_STORAGE = storages.create('PUB_INFO_STORAGE')
    let allStorage = PUB_INFO_STORAGE.get("all_storage") || []
    if (!allStorage.find(v => v.key == CONFIG_STORAGE_NAME)) {
      allStorage.push({ key: CONFIG_STORAGE_NAME, value: PROJECT_NAME })
      PUB_INFO_STORAGE.put("all_storage", allStorage)
      console.info('保存当前脚本配置信息', CONFIG_STORAGE_NAME, PROJECT_NAME)
    }
  }
  config.persistCurrentScriptInfo()

  config.getAllStorages = () => {
    let PUB_INFO_STORAGE = storages.create('PUB_INFO_STORAGE')
    return PUB_INFO_STORAGE.get("all_storage")
  }

  config.syncConfig = (key, syncFunc) => {
    let storage_name = CONFIG_STORAGE_NAME
    allStorage = config.getAllStorages()
    let otherStorageKeys = allStorage.filter(v => v.key != CONFIG_STORAGE_NAME)
    if (otherStorageKeys.length <= 0) {
      return
    }
    let otherStorageValues = otherStorageKeys.map((storageInfo) => {
      let storageKey = storageInfo.key
      let storageDesc = storageInfo.value
      if (key.indexOf('.') > -1) {
        let keyPair = key.split('.')
        storage_name = storageKey + '_' + keyPair[0]
        key = keyPair[1]
        return { storageKey, storageDesc, value: storages.create(storage_name).get(key) }
      }
      return { storageKey, storageDesc, value: storages.create(storageKey).get(key) }
    })
    syncFunc(otherStorageValues)
  }



  /**
   * 脚本更新后自动恢复一些不太稳定的配置
   */
  config.resetConfigsIfNeeded = function (resetFlag, resetFields) {
    if (config[resetFlag]) {
      resetFields.forEach(key => {
        config.overwrite(key, default_config[key])
      })
      storageConfig.put(resetFlag, false)
    }
  }

  config.prepareImageConfig = function (imageFields) {
    if (!imageFields || imageFields.length <= 0) {
      return
    }
    // 扩展配置
    let workpath = getCurrentWorkPath()
    let configDataPath = workpath + '/config_data/'
    let default_image_config = {};
    imageFields.forEach(key => {
      if (!files.exists(configDataPath + key + '.data')) {
        default_image_config[key] = ''
        return
      }
      default_image_config[key] = files.read(configDataPath + key + '.data')
    })
    default_config.image_config = default_image_config
    config.image_config = convertDefaultData(default_image_config, CONFIG_STORAGE_NAME + '_image')
  }

  config.exportIfNeeded = function (_module, dataChangeCallback) {
    if (!isRunningMode) {
      _module.exports = function (__runtime__, scope) {
        if (typeof scope.config_instance === 'undefined') {
          console.verbose('config未实例化，准备实例化config.js')

          scope.config_instance = {
            config: config,
            default_config: default_config,
            storage_name: CONFIG_STORAGE_NAME,
            securityFields: securityFields,
            project_name: PROJECT_NAME
          }
          config.subscribe_changes = function () {
            if (config._subscribed) {
              return
            }
            // 运行main.js时监听配置是否变更 实现动态更新配置
            let processShare = require('./lib/prototype/ProcessShare.js')
            processShare
              // 设置缓冲区大小为2MB
              .setBufferSize(2048 * 1024)
              .loop().setInterval(scope.subscribe_interval).subscribe(function (newConfigInfos) {
                try {
                  newConfigInfos = JSON.parse(newConfigInfos)
                  storageConfig = storages.create(CONFIG_STORAGE_NAME)
                  // 通知只用于定位变更字段，值从各自存储重读并解码，
                  // 不信任广播中的配置值，也不把 AI 整记录当成扩展命名空间。
                  Object.keys(newConfigInfos).forEach(key => {
                    if (/^agent_settings\./.test(key)) {
                      throw agentStorageError()
                    }
                    if (key === 'ai_request_config') {
                      scope.config_instance.config[key] = config.loadAIRequestConfig()
                    } else if (key === 'agent_settings') {
                      scope.config_instance.config[key] = reloadAgentSettings()
                    } else if (/_config$/.test(key) && default_config[key] &&
                      typeof default_config[key] === 'object') {
                        scope.config_instance.config[key] = convertDefaultData(
                        default_config[key],
                        CONFIG_STORAGE_NAME + '_' + key.replace(/_config$/, '')
                      )
                      } else {
                        scope.config_instance.config[key] = getConfigValue(storageConfig.get(key, config[key]), key)
                      }
                    typeof dataChangeCallback == 'function' && dataChangeCallback(key, scope.config_instance.config[key])
                  })
                  if (scope.subscribe_callback) {
                    scope.subscribe_callback(scope.config_instance.config)
                  }
                } catch (e) {
                  console.error('接收到config变更消息，但是处理发生异常，请重新加载配置')
                }
              }, -1, scope.subscribe_file_name || '.configShare')
            config._subscribed = true
          }
        }
        return scope.config_instance
      }
    } else {
      toastLog('可视化配置工具已经迁移，下次请直接运行`可视化配置.js`, 三秒后将自动启动')
      setTimeout(function () {
        engines.execScriptFile(files.cwd() + "/可视化配置.js", { path: files.cwd() })
      }, 3000)
    }
  }

  /**
   * 深拷贝解析引擎执行参数 对engines.myEngine().execArgv进行序列化和反序列化处理，自动将Boolean转换成基本类型
   * 主要作用，避免engines.myEngine().execArgv传参时类型不匹配导致的歧义
   * @returns {object} 解析后的结果，移除了intent字段值，如需要则需要通过engines.myEngine().execArgv.intent获取
   */
  config.parseExecArgv = function () {
    // 浅拷贝执行入参对象
    let executeArguments = Object.assign({}, engines.myEngine().execArgv)
    // 部分设备中intent参数有脏东西 可能导致JSON序列化异常
    delete executeArguments.intent
    if (Object.keys(executeArguments).length > 0) {
      console.log('已读取启动参数，不记录参数值')
    }
    // 深拷贝，进行简单的JSON序列化和反序列化处理，特别针对Java中的Boolean对象，将其转换成js中的基本类型
    // 当然这一步其实有点浪费性能，但是如果按字段判断的话会有额外的嵌套处理
    return JSON.parse(JSON.stringify(executeArguments))
  }

  config.convertDefaultData = convertDefaultData
  config.getCurrentWorkPath = getCurrentWorkPath

  return config

  function convertDefaultData (default_config, config_storage_name) {
    let config_storage = storages.create(config_storage_name)
    let configData = {}
    Object.keys(default_config).forEach(key => {
      configData[key] = config_storage.get(key, default_config[key])
    })
    return configData
  }
  function resetImgDefault (default_config, config_storage_name) {
    let config_storage = storages.create(config_storage_name)
    let configData = {}
    Object.keys(default_config).forEach(key => {
      configData[key] = default_config[key]
      config_storage.put(key, default_config[key])
    })
    return configData
  }

  function getCurrentWorkPath () {
    let currentPath = files.cwd()
    if (files.exists(currentPath + '/main.js')) {
      return currentPath
    }
    let paths = currentPath.split('/')

    do {
      paths = paths.slice(0, paths.length - 1)
      currentPath = paths.reduce((a, b) => a += '/' + b)
    } while (!files.exists(currentPath + '/main.js') && paths.length > 0)
    if (paths.length > 0) {
      return currentPath
    }
  }

  function decodeAgentSettings (storedSettings, sourceKey) {
    try {
      if (typeof storedSettings !== 'string' || storedSettings.indexOf(agentSettingsPrefix) !== 0) {
        throw agentStorageError()
      }
      let plaintext = AesUtil.decrypt(storedSettings.substring(agentSettingsPrefix.length), sourceKey)
      if (!plaintext) throw agentStorageError()
      return agentSettingsRules.resolve(JSON.parse(plaintext))
    } catch (agentDecodeError) {
      throw agentStorageError()
    }
  }

  function getConfigValue (configValue, key) {
    if (key === 'agent_settings') {
      return decodeAgentSettings(configValue, aesKey)
    }
    if (key === 'ai_request_config') {
      try {
        if (typeof configValue !== 'string' || configValue.indexOf('AI_REQUEST_V1:') !== 0) {
          throw new Error('version')
        }
        let aiDecodedRecord = AesUtil.decrypt(configValue.substring(14), aesKey)
        if (!aiDecodedRecord) {
          throw new Error('decrypt')
        }
        let aiParsedRecord = aiConfigRules.validateForSave(JSON.parse(aiDecodedRecord), {
          allowEmpty: true,
          allowCleared: true
        })
        // validateForSave 已校验整数和上界，持久化记录还必须至少保存过一次。
        if (aiParsedRecord.revision < 1) {
          throw new Error('revision')
        }
        return aiParsedRecord
      } catch (aiRecordDecodeError) {
        throw aiConfigRules.error('', 'AI 配置损坏或版本不支持，请恢复有效备份', 'AI_STORAGE_ERROR')
      }
    }
    if (securityFields.indexOf(key) > -1 && configValue) {
      let aiMarkedSecret = typeof configValue === 'string' && configValue.indexOf('SECRET_V1:') === 0
      let aiDecodedSecret = AesUtil.decrypt(aiMarkedSecret ? configValue.substring(10) : configValue, aesKey)
      if (aiDecodedSecret === null || typeof aiDecodedSecret === 'undefined' || (
        !aiMarkedSecret && !aiDecodedSecret)) {
          ambiguousSecurityFields[key] = true
        // 仅为仍在用的视觉/Brain 等敏感字段保留既有读取方式，不用于答题迁移。
        // 无法判断明密文时标记歧义，导出拒绝把未解密值当作明文再次加密。
          if (aiMarkedSecret) {
            throw aiConfigRules.error(key, '敏感字段解密失败', 'AI_STORAGE_ERROR')
          }
          return configValue
        }
      delete ambiguousSecurityFields[key]
      return aiDecodedSecret
    }
    return configValue
  }


}
