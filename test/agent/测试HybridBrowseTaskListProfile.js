// Synthetic snapshot of the browse profile; never read live configuration.
let profile = {
  "taskId": "browse_task_list",
  "name": "看一看任务列表",
  "enabled": true,
  "taskFamily": "task_browsing",
  "experience": {
    "enabled": true,
    "maxResults": 3,
    "minScore": 60
  },
  "runtime": {
    "mode": "hybrid",
    "maxRounds": 160,
    "maxNoProgressRounds": 5
  },
  "goal": "完成当前任务列表中的所有可执行看一看任务",
  "maxRounds": 160,
  "tools": [
    "state.observe",
    "accessibility.find",
    "accessibility.snapshot",
    "ocr.recognize",
    "vision.recognize",
    "action.tap",
    "action.swipe",
    "action.back",
    "action.back_until",
    "action.open_alipay_ant_forest_reward",
    "action.claim_alipay_ant_forest_reward",
    "action.sleep",
    "action.wait_until"
  ],
  "observe": {
    "includeOcr": true,
    "includeAccessibility": true,
    "includeVision": false
  },
  "perception": {
    "mode": "local_first",
    "primary": "local",
    "fallback": "none",
    "enableVlmFallback": false,
    "provider": "bigmodel",
    "promptCode": "browse_task_page_perception",
    "prompt": "请识别当前页面类型和可见元素，只输出 JSON。字段：pageType(task_list/content_page/reward_ready/all_done/popup/third_party/unknown), confidence(0-1，仅表示 VLM 模型置信度), rawText, visibleElements(type,text,bounds,center,confidence), warnings。不要输出下一步动作。",
    "outputSchema": "hybrid_page_perception",
    "minConfidence": 0.55,
    "vlmFallbackMinConfidence": 0.55,
    "timeout": 45000,
    "refreshPolicy": "stage_or_page_change",
    "fallbackWhen": [
      "local_unknown",
      "local_no_actionable_target",
      "local_conflict",
      "accessibility_unavailable",
      "ocr_unavailable",
      "last_tool_failed"
    ],
    "localDecision": {
      "certainty": [
        "deterministic",
        "actionable",
        "informational",
        "unknown",
        "conflict",
        "risk"
      ],
      "riskLevel": [
        "safe",
        "caution",
        "danger"
      ],
      "actionability": [
        "direct",
        "indirect",
        "readonly",
        "unsafe"
      ]
    },
    "localRules": {
      "rewardKeywords": [
        "领取奖励",
        "立即领取"
      ],
      "taskEntryKeywords": [
        "看一看",
        "浏览",
        "去完成",
        "去看看",
        "逛一逛",
        "去守护"
      ],
      "doneKeywords": [
        "全部完成",
        "暂无任务",
        "已完成",
        "没有更多",
        "今日已完成"
      ],
      "contentKeywords": [
        "继续浏览",
        "阅读",
        "倒计时",
        "浏览中"
      ],
      "popupRiskKeywords": [
        "授权",
        "允许",
        "同意",
        "支付",
        "安装",
        "登录",
        "打开外部应用",
        "打开第三方应用",
        "授权登录",
        "确认授权",
        "同意协议"
      ],
      "safeCloseKeywords": [
        "关闭",
        "取消",
        "稍后",
        "返回"
      ],
      "taskListAnchorKeywords": [
        "我的活力值",
        "限时挑战"
      ],
      "taskListAnchorMatchMode": "all",
      "taskTitleBlacklistKeywords": [
        "蚂蚁阿福",
        "看病保障",
        "旧衣回收"
      ],
      "thirdPartyPackagePolicy": "non_alipay_as_third_party"
    }
  },
  "rewardAction": {
    "tool": "action.claim_alipay_ant_forest_reward",
    "arguments": {
      "claimTexts": [
        "领取奖励",
        "立即领取"
      ],
      "immediateLotteryRegex": "立即抽奖",
      "immediateLotteryPopupDelay": 1200,
      "immediateLotteryRewardKeywords": [
        "抽奖",
        "机会"
      ],
      "immediateLotteryFallbackRepeatThreshold": 2
    }
  },
  "logging": {
    "includeCodeLocation": true,
    "rawTextPreviewLength": 80,
    "argumentPreviewLength": 120,
    "promptPreview": false,
    "observationPreview": true
  },
  "stages": [
    {
      "id": "confirm_list",
      "name": "确认任务列表",
      "allowedTools": [
        "state.observe",
        "vision.recognize",
        "action.back",
        "action.back_until",
        "action.tap",
        "action.open_alipay_ant_forest_reward"
      ],
      "expectedPageTypes": [
        "task_list",
        "popup",
        "unknown"
      ],
      "expectedEffects": {
        "anyOf": [
          {
            "type": "pageTypeChanged"
          },
          {
            "type": "pageTypeIs",
            "value": "task_list"
          }
        ]
      }
    },
    {
      "id": "find_task",
      "name": "寻找可执行任务",
      "allowedTools": [
        "state.observe",
        "vision.recognize",
        "action.tap",
        "action.swipe",
        "action.sleep"
      ],
      "expectedPageTypes": [
        "task_list",
        "reward_ready",
        "all_done"
      ],
      "expectedEffects": {
        "anyOf": [
          {
            "type": "pageTypeChanged"
          },
          {
            "type": "completionMatched"
          }
        ]
      },
      "actionEffects": {
        "action.tap:task_entry": {
          "anyOf": [
            {
              "type": "pageTypeIs",
              "value": "content_page"
            },
            {
              "type": "packageChanged",
              "allowedPackages": [
                "com.eg.android.AlipayGphone"
              ]
            }
          ]
        }
      }
    },
    {
      "id": "enter_content",
      "name": "进入内容页",
      "allowedTools": [
        "state.observe",
        "vision.recognize",
        "action.sleep",
        "action.back",
        "action.back_until",
        "action.open_alipay_ant_forest_reward"
      ],
      "expectedPageTypes": [
        "content_page",
        "third_party",
        "popup",
        "unknown"
      ],
      "expectedEffects": {
        "anyOf": [
          {
            "type": "pageTypeIs",
            "value": "content_page"
          },
          {
            "type": "packageChanged"
          }
        ]
      }
    },
    {
      "id": "wait_content",
      "name": "浏览停留",
      "allowedTools": [
        "state.observe",
        "vision.recognize",
        "action.sleep",
        "action.wait_until",
        "action.back",
        "action.open_alipay_ant_forest_reward"
      ],
      "expectedPageTypes": [
        "content_page",
        "third_party",
        "reward_ready"
      ],
      "expectedEffects": {
        "anyOf": [
          {
            "type": "pageTypeChanged"
          },
          {
            "type": "targetStateIs",
            "targetRole": "browse_status",
            "value": "completed"
          }
        ]
      }
    },
    {
      "id": "return_list",
      "name": "返回任务列表",
      "allowedTools": [
        "state.observe",
        "vision.recognize",
        "action.back",
        "action.back_until",
        "action.open_alipay_ant_forest_reward",
        "action.tap",
        "action.sleep"
      ],
      "expectedPageTypes": [
        "task_list",
        "popup",
        "unknown",
        "third_party"
      ],
      "expectedEffects": {
        "anyOf": [
          {
            "type": "pageTypeIs",
            "value": "task_list"
          },
          {
            "type": "packageIs",
            "value": "com.eg.android.AlipayGphone"
          }
        ]
      }
    },
    {
      "id": "claim_reward",
      "name": "领取奖励",
      "allowedTools": [
        "state.observe",
        "vision.recognize",
        "ocr.recognize",
        "action.tap",
        "action.sleep",
        "action.claim_alipay_ant_forest_reward"
      ],
      "expectedPageTypes": [
        "task_list",
        "reward_ready",
        "popup"
      ],
      "expectedEffects": {
        "anyOf": [
          {
            "type": "pageTypeChanged"
          },
          {
            "type": "targetStateIs",
            "targetRole": "reward",
            "value": "claimed"
          }
        ]
      }
    }
  ],
  "guardrails": {
    "maxRounds": 160,
    "maxRecoveryAttempts": 8,
    "maxSameActionRepeats": 2,
    "maxSameCoordinateRepeats": 2,
    "maxConsecutiveNoTask": 3,
    "tapBounds": {
      "minX": 0,
      "minY": 0,
      "maxXFromScreen": true,
      "maxYFromScreen": true
    },
    "riskyPageRecoveryTools": [
      "action.open_alipay_ant_forest_reward"
    ],
    "forbidden": [
      "不要点击支付、授权登录、打开外部 App 的确认按钮",
      "不要执行未在 tools 中声明的工具",
      "不要在模型低置信度或本地不确定状态下连续点击同一坐标",
      "不要点击安装、允许、同意协议等高风险按钮"
    ]
  },
  "recovery": {
    "unknownPage": {
      "maxAttempts": 3,
      "sequence": [
        "observe",
        "close_popup_if_visible",
        "back",
        "observe"
      ]
    },
    "popup": {
      "strategy": "close_or_back_then_observe",
      "maxAttempts": 3
    },
    "thirdParty": {
      "strategy": "open_ant_forest_then_ocr_reward",
      "maxAttempts": 4
    },
    "reopenTaskList": {
      "tool": "action.open_alipay_ant_forest_reward",
      "arguments": {
        "rewardRegex": "领奖励|领取奖励",
        "waitAfterOpen": 3000,
        "retry": 3,
        "retryInterval": 1000,
        "homeBeforeOpen": true,
        "homeWait": 800
      }
    },
    "lowConfidence": {
      "strategy": "refresh_vlm_perception_then_llm_decide",
      "maxAttempts": 2
    },
    "parseError": {
      "strategy": "retry_with_error_feedback",
      "maxAttempts": 1
    }
  },
  "completion": {
    "successWhen": [
      "pageType == all_done",
      "consecutiveNoTask >= maxConsecutiveNoTask",
      "LLM finish.success == true 且 Guard 认可"
    ],
    "failWhen": [
      "round >= maxRounds",
      "用户取消"
    ],
    "recoverWhen": [
      "recoveryAttempts > maxRecoveryAttempts 时重新打开任务界面并继续，直到 round >= maxRounds",
      "重复动作或重复坐标由 Guard 拒绝并进入 recovery/reopen，直到 round >= maxRounds"
    ]
  },
  "prompts": {
    "system": "你是移动端自动化任务规划大脑。你必须优先结合本地无障碍/OCR 感知、当前阶段和历史结果逐轮决策；本地感知使用 certainty、riskLevel、evidence、actionableElements 表示确定性和证据，不使用 confidence；VLM confidence 仅表示模型置信度。你只能输出可解析 JSON。",
    "role": "你正在执行任务列表型移动端任务，需要反复从列表进入任务页、等待完成、返回列表、优先领取奖励并继续处理下一个任务。",
    "workflow": [
      "本地无障碍/OCR 感知是默认判断来源；VLM fallback 只表示补充页面感知，不代表必须执行的动作。",
      "如果本地感知给出 certainty=actionable 的奖励或任务入口，优先使用 actionableElements 中的控件信息或坐标。",
      "如果本地感知给出 certainty=risk 或 riskLevel=danger，优先保守处理：返回、关闭弹窗或重新观察，不要用 VLM 结果覆盖风险判断。",
      "如果本地感知与 VLM 后备结果冲突，优先保守处理：重新观察、返回或关闭弹窗，不要直接点击高风险入口。",
      "先确认当前页面是否为任务列表、内容页、弹窗、第三方页或异常页。",
      "任何开始检查可领取奖励或可执行任务之前，都必须先通过任务列表强锚点确认当前处于任务列表界面。",
      "每次回到任务列表后，必须先检查是否存在领取、去领取、领奖、立即领取、领取奖励等按钮。",
      "如果存在可领取奖励，优先点击可信的奖励按钮，然后等待并验证奖励是否已领取。",
      "如果没有可领取奖励，再查找未完成的看一看、浏览、去完成、去看看等任务入口。",
      "点击一个任务入口后，等待目标页面加载完成，并确认是否进入内容页、小程序页、WebView 或第三方页。",
      "进入内容页、小程序页、WebView 或第三方页后，不要立即返回，应等待配置的停留时间。",
      "等待结束后，如需重新打开任务入口，调用 action.open_alipay_ant_forest_reward：先通过 Scheme 打开支付宝蚂蚁森林，再用 OCR 识别并点击领奖励。",
      "多次返回失败、验证失败、解析失败、Guard 拒绝、低置信度、观察失败、重开动作失败时，不要求用户介入，优先重新打开任务界面或进入下一轮观察，最终停止边界仍为 maxRounds 或用户取消。",
      "弹窗只能关闭或返回，禁止点击授权、支付、安装、允许、打开、同意协议等按钮。",
      "连续多次没有发现新任务和可领取奖励时，输出 finish.success=true。"
    ],
    "success": "当任务列表中没有未完成的看一看、浏览类任务、没有可领取奖励，或页面明确显示全部完成、暂无任务时，判断任务完成。",
    "retry": "如果返回后页面未加载完整，先等待并重新观察；如果找不到任务入口，可尝试下滑列表后再次观察。连续多次没有新任务入口和可领取奖励时再结束。",
    "forbidden": "不要重复点击已完成、已领取、已失效的任务。不要在内容页未等待足够时间时提前返回。不要点击明显与浏览任务无关的广告、授权、支付、安装、打开第三方应用等入口。不要在第三方应用深层页面继续随机点击。"
  },
  "runtimeHints": {
    "defaultStaySeconds": 15,
    "defaultStayMilliseconds": 15000,
    "listReloadWaitSeconds": 2,
    "maxConsecutiveNoTask": 3,
    "maxBrowseTaskRounds": 160,
    "returnListMaxBack": 5,
    "returnListBackInterval": 1000,
    "returnListTimeoutPerCheck": 1200,
    "maxReturnListVerifyAttempts": 2,
    "maxTaskListVerifyAttempts": 2,
    "maxUnknownBackAttempts": 1,
    "immediateLotteryRegex": "立即抽奖",
    "immediateLotteryPopupDelay": 1200,
    "immediateLotteryRewardKeywords": [
      "抽奖",
      "机会"
    ],
    "immediateLotteryFallbackRepeatThreshold": 2
  }
}

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

assertTrue(profile.runtime && profile.runtime.mode === 'hybrid', 'browse_task_list 应使用 hybrid runtime')
assertTrue(profile.taskFamily === 'task_browsing', 'browse_task_list 应显式声明 taskFamily')
assertTrue(profile.experience && profile.experience.enabled === true, 'browse_task_list 应启用经验召回')
assertTrue(profile.experience.maxResults >= 1 && profile.experience.maxResults <= 3, 'experience.maxResults 应限制为 1-3')
assertTrue(profile.experience.minScore >= 0 && profile.experience.minScore <= 100, 'experience.minScore 应限制为 0-100')
assertTrue(profile.taskFamily === 'task_browsing', 'browse_task_list 应显式声明 taskFamily')
assertTrue(profile.experience && profile.experience.enabled === true && profile.experience.maxResults <= 3, 'browse_task_list 应配置受限经验召回')
assertTrue(Array.isArray(profile.stages) && profile.stages.length > 0, '应声明 stages')
profile.stages.forEach(function (stage) {
  assertTrue(!!stage.id, 'stage 应包含 id')
  assertTrue(Array.isArray(stage.allowedTools), 'stage 应包含 allowedTools')
  assertTrue(stage.expectedEffects && (Array.isArray(stage.expectedEffects.anyOf) || Array.isArray(stage.expectedEffects.allOf)), '试点 stage 应声明 expectedEffects')
  assertTrue(stage.expectedEffects && (Array.isArray(stage.expectedEffects.anyOf) || Array.isArray(stage.expectedEffects.allOf)), '试点 stage 应声明 expectedEffects')
})
assertTrue(!!profile.perception, '应声明 perception')
assertTrue(profile.perception.mode === 'local_first', 'browse_task_list 应启用 local_first 感知')
assertTrue(profile.perception.fallback === 'none', 'browse_task_list 默认应关闭 VLM fallback')
assertTrue(profile.perception.enableVlmFallback === false, 'browse_task_list 默认不应启用 VLM fallback 开关')
assertTrue(typeof profile.perception.localMinConfidence === 'undefined', '本地感知不应配置 localMinConfidence')
assertTrue(profile.perception.vlmFallbackMinConfidence >= 0 && profile.perception.vlmFallbackMinConfidence <= 1, 'VLM fallback 应保留置信度阈值')
assertTrue(Array.isArray(profile.perception.fallbackWhen), '应声明 fallbackWhen')
assertTrue(profile.perception.fallbackWhen.indexOf('local_low_confidence') === -1, 'fallbackWhen 不应包含 local_low_confidence')
assertTrue(profile.perception.fallbackWhen.indexOf('local_unknown') >= 0, 'fallbackWhen 应包含 local_unknown')
assertTrue(profile.perception.fallbackWhen.indexOf('local_conflict') >= 0, 'fallbackWhen 应包含 local_conflict')
assertTrue(profile.perception.fallbackWhen.indexOf('local_no_actionable_target') >= 0, 'fallbackWhen 应包含 local_no_actionable_target')
assertTrue(profile.perception.localDecision && Array.isArray(profile.perception.localDecision.certainty), '应声明 localDecision.certainty')
assertTrue(profile.logging && profile.logging.includeCodeLocation === true, '应声明 logging.includeCodeLocation')
assertTrue(profile.observe && profile.observe.includeAccessibility === true, 'browse_task_list 应启用无障碍观察')
assertTrue(profile.observe && profile.observe.includeVision === false, 'browse_task_list 默认不应在 state.observe 中启用视觉')
assertTrue(profile.tools.indexOf('action.open_alipay_ant_forest_reward') >= 0, 'browse_task_list 应授权重新打开蚂蚁森林并 OCR 打开奖励入口工具')
assertTrue(profile.tools.indexOf('action.claim_alipay_ant_forest_reward') >= 0, 'browse_task_list 应授权活力值领取奖励工具')
assertTrue(profile.rewardAction && profile.rewardAction.tool === 'action.claim_alipay_ant_forest_reward', 'browse_task_list 应通过 rewardAction 显式配置活力值领取工具')
assertTrue(profile.rewardAction.arguments && profile.rewardAction.arguments.immediateLotteryRegex === '立即抽奖', '活力值 rewardAction 应保留立即抽奖 OCR 参数')
assertTrue(Array.isArray(profile.rewardAction.arguments.immediateLotteryRewardKeywords), '活力值 rewardAction 应保留立即抽奖候选关键词')
let findTaskStage = profile.stages.filter(function (stage) { return stage.id === 'find_task' })[0]
assertTrue(findTaskStage && findTaskStage.actionEffects && findTaskStage.actionEffects['action.tap:task_entry'], 'find_task 应声明任务入口动作级效果契约')
let claimRewardStage = profile.stages.filter(function (stage) { return stage.id === 'claim_reward' })[0]
assertTrue(claimRewardStage && claimRewardStage.allowedTools.indexOf('action.claim_alipay_ant_forest_reward') >= 0, 'claim_reward 阶段应授权活力值领取工具')
assertTrue(profile.guardrails && Array.isArray(profile.guardrails.riskyPageRecoveryTools) && profile.guardrails.riskyPageRecoveryTools.indexOf('action.open_alipay_ant_forest_reward') >= 0, 'browse_task_list 应显式授权活力值专属风险页恢复工具')
assertTrue(profile.recovery && profile.recovery.reopenTaskList && profile.recovery.reopenTaskList.tool === 'action.open_alipay_ant_forest_reward', '应配置 reopenTaskList 使用蚂蚁森林领奖励工具')
assertTrue(profile.recovery.reopenTaskList.arguments && String(profile.recovery.reopenTaskList.arguments.rewardRegex || '').indexOf('领奖励') >= 0, 'reopenTaskList 应通过 arguments 配置 OCR 识别领奖励')
assertTrue(profile.recovery.reopenTaskList.arguments.homeBeforeOpen === true, 'reopenTaskList 默认应在重开前回到桌面')
assertTrue(profile.recovery.reopenTaskList.arguments.homeWait === 800, 'reopenTaskList 应配置回桌面后的等待时间')
assertTrue(profile.perception.localRules && Array.isArray(profile.perception.localRules.rewardKeywords) && profile.perception.localRules.rewardKeywords.length > 0, '应配置奖励关键词')
assertTrue(profile.perception.localRules && Array.isArray(profile.perception.localRules.taskEntryKeywords) && profile.perception.localRules.taskEntryKeywords.length > 0, '应配置任务入口关键词')
assertTrue(profile.perception.localRules && Array.isArray(profile.perception.localRules.doneKeywords) && profile.perception.localRules.doneKeywords.length > 0, '应配置完成态关键词')
assertTrue(!!profile.guardrails, '应声明 guardrails')
assertTrue(!!profile.recovery, '应声明 recovery')
assertTrue(!!profile.completion, '应声明 completion')
let failWhenText = Array.isArray(profile.completion.failWhen) ? profile.completion.failWhen.join('\n') : ''
assertTrue(failWhenText.indexOf('recoveryAttempts > maxRecoveryAttempts') === -1, 'completion.failWhen 不应把恢复超限描述为直接失败')
assertTrue(failWhenText.indexOf('sameActionRepeats > maxSameActionRepeats') === -1, 'completion.failWhen 不应把重复动作描述为直接失败')
let promptText = JSON.stringify(profile.prompts || {})
assertTrue(promptText.indexOf('重新打开任务界面') >= 0 || promptText.indexOf('重开任务界面') >= 0, '提示词应说明可恢复失败优先重开任务界面')
assertTrue(promptText.indexOf('最大轮次') >= 0 || promptText.indexOf('maxRounds') >= 0, '提示词应说明最终停止边界仍为最大轮次')
assertTrue(!(profile.workflowV2 && profile.workflowV2.nodes), '不应保留旧 workflowV2.nodes')

console.log('Hybrid browse_task_list Profile 测试通过')
