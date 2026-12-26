const CONFIG_LABELS = {
  aiServiceConfig: {
    ai_request_config: 'AI服务配置',
    provider: '提供商标识',
    baseUrl: 'API根地址',
    model: '模型ID',
    apiKey: 'API Key'
  },
  about: {
    version: '版本',
    qq_group: 'QQ交流群',
  },
  accountManage: {
    enable_multi_account: '是否启用多账号切换',
    main_account: '当前主账号',
    watering_main_account: '循环小号执行时对大号浇水',
    to_main_by_user_id: '使用userid跳转大号',
    main_userid: '主账号USERID',
    watering_main_at: '大号浇水时机',
  },
  waterBack: {
    wateringBack: '是否浇水回馈',
    wateringThreshold: '浇水阈值',
    targetWateringAmount: '浇水回馈数量',
    wateringBlackList: '浇水数量',
  },
  regionConfig: {
    
  },
  agentConfig: {
    'agent_settings.enabled': '启用Agent自动化',
    'agent_settings.runtime.maxRounds': '最大执行轮数',
    'agent_settings.observe.ocr': '观测时启用OCR',
    'agent_settings.observe.accessibility': '观测时启用无障碍',
    'agent_settings.observe.vision': '观测时启用视觉识别',
    'agent_settings.brain.enabled': '启用大脑LLM',
    'agent_settings.brain.provider': '大脑模型服务商',
    'agent_settings.brain.baseUrl': '大脑API Base URL',
    'agent_settings.brain.apiKey': '大脑API Key',
    'agent_settings.brain.model': '大脑模型名称',
    'agent_settings.brain.timeoutSeconds': '大脑请求超时',
    'agent_settings.brain.temperature': 'Temperature',
    'agent_settings.brain.maxTokens': 'Max Tokens',
    'agent_settings.brain.contextTokens': '上下文Token预算',
    'agent_settings.brain.providerOptions': '大脑扩展参数 JSON',
    'agent_settings.vision.enabled': '启用视觉模型',
    'agent_settings.vision.provider': '视觉模型服务商',
    'agent_settings.vision.baseUrl': '视觉API Base URL',
    'agent_settings.vision.model': '视觉模型名称',
    'agent_settings.vision.apiKey': '视觉API Key',
    'agent_settings.vision.timeoutSeconds': '视觉请求超时',
    'agent_settings.vision.providerOptions': '视觉扩展参数 JSON'
  }
}

const PAGES = Object.keys(CONFIG_LABELS)

function getLabelByConfigKey(key) {
  for (let page of PAGES) {
    if (CONFIG_LABELS[page][key]) {
      return CONFIG_LABELS[page][key]
    }
  }
  return key
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CONFIG_LABELS: CONFIG_LABELS,
    getLabelByConfigKey: getLabelByConfigKey
  }
}

/**
 * getLabelByConfigKey 简化写法
 * @param {String} key 
 * @returns 
 */
function $t(key) {
  return getLabelByConfigKey(key)
}