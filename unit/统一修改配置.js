// 覆写配置信息
function overwrite (config_storage, key, value) {
  let storage_name = config_storage
  if (key.indexOf('.') > -1) {
    let keyPair = key.split('.')
    storage_name = config_storage + '_' + keyPair[0]
    key = keyPair[1]
  }
  console.verbose('覆写配置', storage_name, key, typeof value == 'string' && value.length > 20 ? value.substring(0, 20) : value)
  storages.create(storage_name).put(key, value)
}

// 蚂蚁森林，聚合签到，蚂蚁庄园
let configStorages = ['ant_forest_config_fork_version', 'unify_sign', 'chick_config_version']
let overriteConfigs = [
  {
    // 佛系模式开启
    key: 'buddha_like_mode',
    value: true,
    enable: () => {
      // 九点-晚上10点 开启佛系模式
      let hour = new Date().getHours()
      return hour >= 9 && hour < 23
    },
    desc: '开启佛系模式'
  },
  {
    // 佛系模式关闭
    key: 'buddha_like_mode',
    value: false,
    enable: () => {
      // 晚上11点 - 次日9点之间 关闭佛系模式
      let hour = new Date().getHours()
      return hour < 9 || hour >= 23
    },
    desc: '关闭佛系模式'
  },
]

configStorages.forEach(storage_name => {
  // 修改配置
  overriteConfigs.forEach(config => {
    if (!config.enable()) {
      return
    }
    console.info(storage_name, '执行覆盖配置：', config.desc)
    overwrite(storage_name, config.key, config.value)
  })
})