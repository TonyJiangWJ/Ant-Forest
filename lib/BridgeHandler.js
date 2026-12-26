let { config, default_config, storage_name, securityFields } = require('../config.js')(runtime, global)
let singletonRequire = require('./SingletonRequirer.js')(runtime, global)
let FileUtils = singletonRequire('FileUtils')
let commonFunctions = singletonRequire('CommonFunction')
let myEngines = singletonRequire('MyEngines')
let timers = singletonRequire('Timers')
let { updateDownloader } = require('./UpdateChecker')
let AesUtil = require('./AesUtil.js')
let ProcessShare = singletonRequire('ProcessShare')
let ProjectBridgeHandler = require('./ProjectBridgeHandler.js')
let AgentProfiles = require('./agent/profiles/AgentProfiles.js')

module.exports = (postMessageToWebView) => {

  let rootPath = FileUtils.getCurrentWorkPath()
  let agentProfileStore = new AgentProfiles.ProfileStore({ baseDir: rootPath + '/config_data/agent_profiles' })
  let local_config_path = files.cwd() + '/local_config.cfg'
  let runtime_store_path = files.cwd() + '/runtime_store.cfg'
  let aesKey = device.getAndroidId()
  let bridgeHandler = {
    toast: data => {
      toast(data.message)
    },
    toastLog: data => {
      toastLog(data.message)
    },
    loadConfigs: (data, callbackId) => {
      // 配置页只获得无密钥快照；省略 apiKey 表示保存时未编辑，不用掩码冒充凭证。
      let aiSafeConfig = Object.assign({}, config)
      let agentSettingsRules = require('./agent/Settings.js')
      try {
        aiSafeConfig.agent_settings = agentSettingsRules.resolve(config.agent_settings)
      } catch (agentLoadFailure) {
        aiSafeConfig.agent_settings = agentSettingsRules.resolve()
        aiSafeConfig.agentSettingsLoadError = true
      }
      delete aiSafeConfig.agent_settings.brain.apiKey
      delete aiSafeConfig.agent_settings.vision.apiKey
      let aiRules = require('./AIRequestConfig.js')
      try {
        aiSafeConfig.ai_request_config = aiRules.toPublicView(config.loadAIRequestConfig()).config
      } catch (aiGenericLoadFailure) {
        aiSafeConfig.ai_request_config = aiRules.toPublicView(aiRules.getDefaults()).config
      }
      postMessageToWebView({ callbackId: callbackId, data: aiSafeConfig })
    },
    listAgentProfiles: (data, callbackId) => {
      postBridgeResult(callbackId, function () {
        return agentProfileStore.list()
      })
    },
    readAgentProfile: (data, callbackId) => {
      postBridgeResult(callbackId, function () {
        return agentProfileStore.read(data.taskId)
      })
    },
    saveAgentProfile: (data, callbackId) => {
      postBridgeResult(callbackId, function () {
        return agentProfileStore.save(data.taskId, data.profile)
      })
    },
    validateAgentProfile: (data, callbackId) => {
      postBridgeResult(callbackId, function () {
        return AgentProfiles.validate(data.profile || {}, data.taskId)
      })
    },
    saveConfigs: (data, callbackId) => {
      let agentSettings
      if (Object.prototype.hasOwnProperty.call(data, 'agent_settings')) {
        try {
          let rules = require('./agent/Settings.js')
          agentSettings = rules.resolve(data.agent_settings)
          let current = rules.resolve(config.agent_settings)
          ;['brain', 'vision'].forEach(section => {
            let incoming = data.agent_settings[section]
            // 只有同一服务目标下省略密钥才保留；显式空串清除，目标变化绝不继承旧凭证。
            if (!incoming || !Object.prototype.hasOwnProperty.call(incoming, 'apiKey')) {
              let sameTarget = incoming && ['provider', 'baseUrl', 'model'].every(field => {
                return agentSettings[section][field] === current[section][field]
              })
              agentSettings[section].apiKey = sameTarget ? current[section].apiKey : ''
            }
          })
          if (config.overwrite('agent_settings', agentSettings) === false) {
            throw new Error('Agent 配置保存失败')
          }
        } catch (agentSaveFailure) {
          // 不转发底层异常文本或请求对象，避免凭证进入日志和回调。
          if (callbackId) postMessageToWebView({ callbackId: callbackId, data: {
            success: false, errorCode: 'AGENT_SETTINGS_SAVE_FAILED', message: 'Agent 配置保存失败，请检查输入或重新加载'
          } })
          return
        }
      }
      let newVal = undefined
      let changedConfig = {}
      let changed = false
      if (agentSettings) {
        changed = true
        changedConfig.agent_settings = true
      }
      Object.keys(data).forEach(key => {
        if (key === 'agent_settings') return
        newVal = data[key]
        if (typeof config[key] !== 'undefined' && typeof newVal !== 'undefined' && newVal !== config[key]) {
          if (key === 'ai_request_config') {
            throw new Error('请使用 AI 服务配置的专用保存入口')
          }
          config.overwrite(key, newVal)
          changed = true
          changedConfig[key] = true
        }
      })
      changed && sendConfigChangedBroadcast(changedConfig)
      if (callbackId) postMessageToWebView({ callbackId: callbackId, data: { success: true } })
    },
    saveExtendConfigs: data => {
      // 针对旧版本AutoJS兼容
      let { configs, prepend } = data
      if (/^ai_request(?:_config)?$/.test(prepend)) {
        throw new Error('AI 配置不可拆分保存')
      }
      Object.keys(configs).forEach(key => {
        config.overwrite(prepend + '.' + key, configs[key])
      })
    },
    // 加载已安装的应用
    loadInstalledPackages: (data, callbackId) => {
      let pm = context.getPackageManager()
      // Return a List of all packages that are installed on the device.
      let packages = pm.getInstalledPackages(0)
      let installedPackage = []
      for (let i = 0; i < packages.size(); i++) {
        let packageInfo = packages.get(i)
        // 判断系统/非系统应用
        if ((packageInfo.applicationInfo.flags & android.content.pm.ApplicationInfo.FLAG_SYSTEM) == 0) {
          // 非系统应用
          let appInfo = pm.getApplicationInfo(packageInfo.packageName, android.content.pm.PackageManager.GET_META_DATA)
          let appName = appInfo.loadLabel(pm) + ""
          installedPackage.push({ packageName: packageInfo.packageName, appName: appName })
        } else {
          // 系统应用
          // console.verbose("system packageInfo: " + packageInfo.packageName)
        }
      }
      postMessageToWebView({ callbackId: callbackId, data: installedPackage })
    },
    // 重置配置为默认
    resetConfigs: (data, callbackId) => {
      ui.run(function () {
        confirm('确定要将所有配置重置为默认值吗？').then(ok => {
          if (!ok) {
            postMessageToWebView({ callbackId: callbackId, data: { success: false, cancelled: true } })
            return
          }
          try {
            Object.keys(default_config).forEach(key => {
              let defaultValue = default_config[key]
              config.overwrite(key, defaultValue)
            })
            toastLog('重置默认值')
            sendConfigChangedBroadcast(config)
            postMessageToWebView({ callbackId: callbackId, data: { success: true } })
          } catch (aiResetError) {
            postMessageToWebView({ callbackId: callbackId, data: { success: false, error: '重置失败，部分配置可能已更改，请重新加载' } })
          }
        })
      })
    },
    resetPageConfigs: (data, callbackId) => {
      ui.run(function () {
        confirm('确定重置当前页配置为默认值吗？').then(ok => {
          if (!ok) {
            postMessageToWebView({ callbackId: callbackId, data: { success: false, cancelled: true } })
            return
          }
          try {
            let prepend = data.prepend
            if (/^ai_request(?:_config)?$/.test(prepend || '')) {
              throw new Error('AI configuration cannot be split')
            }
            let current_default = prepend ? default_config[prepend + '_config'] : default_config
            data.resetFields.forEach(key => {
              let defaultValue = current_default[key]
              if (typeof defaultValue != 'undefined') {
                config.overwrite(prepend ? prepend + '.' + key : key, defaultValue)
              }
            })
            toastLog('重置默认值')
            sendConfigChangedBroadcast(config)
            postMessageToWebView({ callbackId: callbackId, data: { success: true } })
          } catch (aiPageResetError) {
            postMessageToWebView({ callbackId: callbackId, data: { success: false, error: '页面重置失败，请重新加载' } })
          }
        })
      })
    },
    exportConfigs: () => {
      ui.run(function () {
        confirm('确定要将配置导出到local_config.cfg吗？此操作会覆盖已有的local_config数据').then(ok => {
          if (ok) {
            doAsyncOperationWithDialog('导出', () => {
              console.verbose('导出加密配置，不记录字段值')
              let configString = AesUtil.encrypt(JSON.stringify(config.exportLogicalConfig()), aesKey)
              if (!configString) {
                throw new Error('配置备份加密失败')
              }
              files.write(local_config_path, configString)
              return true
            },
              '配置信息导出成功，刷新目录即可，local_config.cfg内容已加密仅本机可用，除非告知秘钥')
          }
        })
      })
    },
    restoreConfigs: () => {
      ui.run(function () {
        confirm('确定要从local_config.cfg中读取配置吗？').then(ok => {
          if (ok) {
            doAsyncOperationWithDialog('导入', (dialog) => {
              if (files.exists(local_config_path)) {
                let configStr = AesUtil.decrypt(files.read(local_config_path), aesKey)
                if (!configStr) {
                  toastLog('local_config.cfg解密失败, 请尝试输入秘钥')
                  let key = rawInput('请输入秘钥，可通过device.getAndroidId()获取')
                  if (key) {
                    key = key.trim()
                    configStr = AesUtil.decrypt(files.read(local_config_path), key)
                    if (configStr) {
                      refillConfigs(configStr, key)
                      return true
                    } else {
                      toastLog('秘钥不正确，无法解析')
                      dialog.setContent('秘钥不正确，无法解析')
                    }
                  }
                } else {
                  refillConfigs(configStr, aesKey)
                  return true
                }
              } else {
                toastLog('local_config.cfg不存在无法导入')
                dialog.setContent('local_config.cfg不存在无法导入')
              }
              // ...
              function refillConfigs (configStr, sourceKey) {
                config.importLogicalConfig(JSON.parse(configStr), sourceKey)
                sendConfigChangedBroadcast(config)
                toastLog('重新导入配置成功')
              }
            }, '执行完毕')
          }
        })
      })
    },
    exportRuntimeStorage: function () {
      ui.run(function () {
        confirm('确定要将运行时数据导出到runtime_store.cfg吗？此操作会覆盖已有的数据').then(ok => {
          if (ok) {
            doAsyncOperationWithDialog('导出运行时数据', () => {
              let runtimeStorageStr = AesUtil.encrypt(commonFunctions.exportRuntimeStorage(), aesKey)
              files.write(runtime_store_path, runtimeStorageStr)
              return true
            }, '导出完成')
          }
        })
      })
    },
    restoreRuntimeStorage: function () {
      ui.run(function () {
        confirm('确定要将从runtime_store.cfg导入运行时数据吗？此操作会覆盖已有的数据').then(ok => {
          if (ok) {
            doAsyncOperationWithDialog('导入运行时数据', (dialog) => {
              if (files.exists(runtime_store_path)) {
                let encrypt_content = files.read(runtime_store_path)
                try {
                  let decrypt = AesUtil.decrypt(encrypt_content, aesKey)
                  if (!decrypt) {
                    toastLog('runtime_store.cfg解密失败, 请尝试输入秘钥')
                    let key = rawInput('请输入秘钥，可通过device.getAndroidId()获取')
                    if (key) {
                      key = key.trim()
                      decrypt = AesUtil.decrypt(encrypt_content, key)
                      if (decrypt) {
                        resetRuntimeStore(decrypt)
                        return true
                      } else {
                        toastLog('秘钥不正确，无法解析')
                        dialog.setContent('秘钥不正确，无法解析')
                      }
                    }
                  } else {
                    resetRuntimeStore(decrypt)
                    return true
                  }
                } catch (e) {
                  toastLog(e)
                  dialog.setContent(e + '')
                }
              } else {
                toastLog('配置信息不存在，无法导入')
                dialog.setContent('配置信息不存在，无法导入')
              }
              // ...
              function resetRuntimeStore (runtimeStorageStr) {
                if (commonFunctions.importRuntimeStorage(runtimeStorageStr)) {
                  toastLog('导入运行配置成功')
                  return true
                }
                toastLog('导入运行配置失败，无法读取正确信息')
                return false
              }
            }, '执行完毕')
          }
        })
      })
    },
    downloadUpdate: () => {
      threads.start(function () {
        updateDownloader.downloadUpdate()
      })
    },
    hasAdbPermission: (data, callbackId) => {
      postMessageToWebView({ callbackId: callbackId, data: { hasPermission: commonFunctions.hasAdbPermission() } })
    },
    getLocalVersion: (data, callbackId) => {
      let mainPath = FileUtils.getCurrentWorkPath()
      let versionFile = files.join(mainPath, 'version.json')
      let projectFile = files.join(mainPath, 'project.json')
      let versionName = ''
      if (files.exists(versionFile)) {
        versionName = JSON.parse(files.read(versionFile)).version
      } else if (files.exists(projectFile)) {
        versionName = JSON.parse(files.read(projectFile)).versionName
      }
      postMessageToWebView({ callbackId: callbackId, data: { versionName: versionName } })
    },
    openUrl: (data, callbackId) => {
      app.openUrl(data.url)
    },
    showLogs: () => {
      ui.run(function () {
        myEngines.execScriptFile(FileUtils.getCurrentWorkPath() + '/查看日志.js', { path: FileUtils.getCurrentWorkPath() })
      })
    },
    openGrayDetector: () => {
      ui.run(function () {
        engines.execScriptFile(FileUtils.getCurrentWorkPath() + '/独立工具/灰度取色.js', { path: FileUtils.getCurrentWorkPath() + '/独立工具/' })
      })
    },
    getEnabledServices: (data, callbackId) => {
      postMessageToWebView({ callbackId: callbackId, data: { enabledServices: commonFunctions.getEnabledAccessibilityServices() } })
    },
    copyText: data => {
      setClip(data.text)
      toast('内容已经复制到剪切板')
    },
    doAuthADB: () => {
      if (!commonFunctions.hasAdbPermission()) {
        toastLog('无ADB授权 无法执行')
        return
      }
      ui.run(function () {
        engines.execScriptFile(FileUtils.getCurrentWorkPath() + '/unit/授权无障碍权限.js', { path: FileUtils.getCurrentWorkPath() + '/unit/' })
      })
    },
    openConsole: () => {
      app.startActivity('console')
    },
    // 测试回调
    callback: (data, callbackId) => {
      log('callback invoked')
      postMessageToWebView({ callbackId: callbackId, data: { message: 'hello,' + callbackId } })
    },
    executeTargetScript: (path) => {
      executeScript(path)
    },
    queryTargetTimedTaskInfo: (data, callbackId) => {
      postMessageToWebView({ callbackId: callbackId, data: queryTargetTimedTaskInfo(rootPath + data.path) })
    },
    listLogFiles: (data, callbackId) => {
      let logFileMatcher = new RegExp(data.logFileMatcher || /\.(log|txt)(\.\d+)?$/)
      let fileResult = FileUtils.listDirs(data.filePath || rootPath + '/logs', (file) => {
        return file.isDirectory() || logFileMatcher.test(file.getName())
      })
      console.verbose('加载文件列表：' + JSON.stringify(fileResult))
      postMessageToWebView({ callbackId: callbackId, data: { fileResult: fileResult, currentPath: data.filePath } })
    },
    loadFileContent: (data, callbackId) => {
      if (data.filePath && files.exists(data.filePath)) {
        console.verbose('加载文件内容：' + data.filePath)
        let fileContent = files.read(data.filePath)
        postMessageToWebView({ callbackId: callbackId, data: { fileContent: fileContent } })
      }
    },
    syncVideoPackages: (data, callbackId) => {
      let currentVideoPackages = data.video_packages
      config.syncConfig('video_packages', (otherStorageValues) => {
        if (otherStorageValues && otherStorageValues.length > 0) {
          otherStorageValues.forEach(storageInfo => {
            let storageKey = storageInfo.storageKey
            let storageDesc = storageInfo.storageDesc
            console.log('从其他存储同步视频包名：' + storageKey + ':' + storageDesc + ' => ' + storageInfo.value)
            try {
              if (storageInfo.value && storageInfo.value.length > 0) {
                currentVideoPackages = currentVideoPackages.concat(storageInfo.value.filter(pkg => !currentVideoPackages.find(v => v.packageName == pkg.packageName)))
              }
            } catch (e) {
              // do nothing
              console.error('解析失败', e)
            }
          })
        }
      })
      console.log('同步后的视频包名：' + JSON.stringify(currentVideoPackages))
      postMessageToWebView({ callbackId: callbackId, data: { video_packages: currentVideoPackages } })
    },
    syncSkipPackages: (data, callbackId) => {
      let currentPackages = data.skip_running_packages
      config.syncConfig('skip_running_packages', (otherStorageValues) => {
        if (otherStorageValues && otherStorageValues.length > 0) {
          otherStorageValues.forEach(storageInfo => {
            let storageKey = storageInfo.storageKey
            let storageDesc = storageInfo.storageDesc
            console.log('从其他存储同步包名：' + storageKey + ':' + storageDesc + ' => ' + storageInfo.value)
            try {
              if (storageInfo.value && storageInfo.value.length > 0) {
                currentPackages = currentPackages.concat(storageInfo.value.filter(pkg => !currentPackages.find(v => v.packageName == pkg.packageName)))
              }
            } catch (e) {
              // do nothing
              console.error('解析失败', e)
            }
          })
        }
      })
      console.log('同步后的包名：' + JSON.stringify(currentPackages))
      postMessageToWebView({ callbackId: callbackId, data: { skip_running_packages: currentPackages } })
    },
    getDeviceId: (data, callbackId) => {
      postMessageToWebView({ callbackId: callbackId, data: { deviceId: device.getAndroidId() } })
    },
    copyAndOpen: data => {
      setClip(data.text)
      app.startActivity({
        action: 'VIEW',
        data: data.urlSchema,
        packageName: data.packageName
      })
    },
  }
  return ProjectBridgeHandler(bridgeHandler, postMessageToWebView)


  function postBridgeResult (callbackId, action) {
    try {
      postMessageToWebView({ callbackId: callbackId, data: action() })
    } catch (e) {
      postMessageToWebView({ callbackId: callbackId, data: { success: false, error: e.message || String(e) } })
    }
  }

  function executeScript (subPath) {
    // 不在ui线程启动的话会丢失线程上下文，导致执行异常
    ui.run(function () {
      let source = rootPath + subPath
      engines.execScriptFile(source, { path: source.substring(0, source.lastIndexOf('/')) })
    })
  }


  function queryTargetTimedTaskInfo (targetScriptPath) {
    console.log('查找目标：' + targetScriptPath)
    let resultList = timers.queryTimedTasks({ path: targetScriptPath })
    console.log('result: ' + JSON.stringify(resultList))
    if (resultList && resultList.length > 0) {
      return resultList.map(task => {
        let desc = checkAll(task.getTimeFlag())
        let time = format(Math.floor(task.getMillis() / 3600000)) + ':' + format(task.getMillis() % 3600000 / 60000)
        if (0x0 == task.getTimeFlag()) {
          time = new java.text.SimpleDateFormat('yyyy-MM-dd HH:mm:ss').format(new java.util.Date(task.getMillis()))
        }
        return desc + ' ' + time
      }).join(';')
    }
    return ''
  }

  function format (val) {
    if (val.length < 2) {
      return '0' + val
    }
    return val
  }

  function checkAll (timeFlag) {

    let flagMap = {
      '_0': { code: 'FLAG_DISPOSABLE', desc: '执行一次' },
      '1': { code: 'FLAG_SUNDAY', desc: '每周日' },
      '2': { code: 'FLAG_MONDAY', desc: '每周日一' },
      '4': { code: 'FLAG_TUESDAY', desc: '每周二' },
      '8': { code: 'FLAG_WEDNESDAY', desc: '每周三' },
      '16': { code: 'FLAG_THURSDAY', desc: '每周四' },
      '32': { code: 'FLAG_FRIDAY', desc: '每周五' },
      '64': { code: 'FLAG_SATURDAY', desc: '每周六' },
      '_127': { code: 'FLAG_EVERYDAY', desc: '每天' }
    }
    let result = []
    if (0x0 === timeFlag || 0x7F === timeFlag) {
      timeFlag = '_' + timeFlag
      result = [flagMap[timeFlag]]
    } else {
      result.push(flagMap[0x01 & timeFlag])
      result.push(flagMap[0x02 & timeFlag])
      result.push(flagMap[0x04 & timeFlag])
      result.push(flagMap[0x08 & timeFlag])
      result.push(flagMap[0x10 & timeFlag])
      result.push(flagMap[0x20 & timeFlag])
      result.push(flagMap[0x40 & timeFlag])
    }
    result = result.filter(v => typeof v !== 'undefined').map(v => v.desc).join(',')
    if (/(每(\S+,)){2,}/.test(result)) {
      result = '每' + result.replace(/每/g, '')
    }
    return result
  }

  // 内部方法
  function sendConfigChangedBroadcast (changedConfig) {
    console.verbose(engines.myEngine().id + ' 发送广播 通知配置变更')
    ProcessShare
      // 设置缓冲区大小为2MB
      .setBufferSize(2048 * 1024)
      .postInfo(JSON.stringify(Object.keys(changedConfig).reduce((aiChangedKeys, aiChangedKey) => {
        if (typeof changedConfig[aiChangedKey] !== 'function') {
          aiChangedKeys[aiChangedKey] = true
        }
        return aiChangedKeys
      }, {})), '.configShare')
  }

  function doAsyncOperationWithDialog (desc, operation, operateSuccessContent) {
    let executingDialog = dialogs.build({
      title: desc + '执行中',
      content: '请稍等',
      cancelable: false,
    })
    let executing = true
    threads.start(function () {
      let count = 1
      while (executing) {
        executingDialog.setTitle(desc + '执行中' + (new Array(count++ % 4 + 1).join('.')))
        sleep(1000)
      }
    })
    threads.start(function () {
      executingDialog.show()
      try {
        if (operation(executingDialog)) {
          executingDialog.setContent(operateSuccessContent)
        }
        executing = false
        sleep(1000)
        executingDialog.dismiss()
      } catch (e) {
        toastLog(e)
        executingDialog.setContent(desc + '异常:' + e)
        executing = false
        sleep(1000)
        executingDialog.dismiss()
      }
    })

  }
}
