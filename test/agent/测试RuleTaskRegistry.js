const fs = require('fs')
const path = require('path')
const RuleTaskRegistry = require('../../lib/agent/rule/BrowseTaskList.js').Registry
function ok (value, message) { if (!value) throw new Error(message) }
const root = path.resolve(__dirname, '..', '..')
const ruleDir = path.join(__dirname, '.tmp-rule-registry')
fs.rmSync(ruleDir, { recursive: true, force: true })
fs.mkdirSync(ruleDir, { recursive: true })
const ruleFixtures = {
  "default": {
    "taskId": "default",
    "name": "默认规则任务",
    "enabled": true,
    "runtime": {
      "maxRounds": 10,
      "maxNoProgressRounds": 5
    },
    "maxRounds": 10,
    "tools": [
      "state.observe",
      "accessibility.find",
      "ocr.recognize",
      "vision.recognize",
      "action.tap",
      "action.swipe",
      "action.back",
      "action.home"
    ],
    "observe": {
      "includeOcr": true,
      "includeAccessibility": true,
      "includeVision": false
    },
    "perception": {
      "mode": "local_first",
      "primary": "local",
      "fallback": "vlm",
      "minConfidence": 0.55,
      "vlmFallbackMinConfidence": 0.55,
      "timeout": 45000,
      "fallbackWhen": [
        "local_unknown",
        "local_no_actionable_target",
        "local_conflict"
      ]
    },
    "stages": [
      {
        "id": "default",
        "name": "默认阶段",
        "allowedTools": [
          "state.observe",
          "accessibility.find",
          "ocr.recognize",
          "vision.recognize",
          "action.tap",
          "action.swipe",
          "action.back",
          "action.home"
        ],
        "expectedPageTypes": [
          "unknown"
        ],
        "expectedEffects": {
          "anyOf": [
            {
              "type": "pageTypeChanged"
            }
          ]
        }
      }
    ],
    "guardrails": {
      "maxRounds": 10,
      "maxRecoveryAttempts": 3,
      "maxSameActionRepeats": 2,
      "maxSameCoordinateRepeats": 2,
      "maxConsecutiveNoTask": 3,
      "forbidden": []
    },
    "recovery": {},
    "completion": {
      "successWhen": [
        "pageType == all_done"
      ],
      "failWhen": [
        "round >= maxRounds"
      ]
    }
  },
  "browse_task_list": {
    "taskId": "browse_task_list",
    "name": "看一看任务列表",
    "enabled": true,
    "taskFamily": "task_browsing",
    "runtime": {
      "maxRounds": 160,
      "maxNoProgressRounds": 5
    },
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
      }
    },
    "completion": {
      "successWhen": [
        "pageType == all_done",
        "consecutiveNoTask >= maxConsecutiveNoTask"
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
  },
  "magic_sea": {
    "taskId": "magic_sea",
    "name": "神奇海洋任务执行",
    "enabled": true,
    "taskFamily": "magic_sea_browsing",
    "runtime": {
      "maxRounds": 120,
      "maxNoProgressRounds": 5
    },
    "maxRounds": 120,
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
      "action.open_magic_sea_task_list",
      "action.claim_magic_sea_reward",
      "action.scroll_browse",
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
      "prompt": "请识别当前神奇海洋任务列表页面类型和可见元素，只输出 JSON。",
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
          "立即领取"
        ],
        "taskEntryKeywords": [
          "去看看",
          "去逛逛"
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
          "浏览中",
          "倒计时",
          "滑动浏览"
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
          "返回",
          "收下"
        ],
        "taskListAnchorKeywords": [
          "做任务领奖励"
        ],
        "taskListAnchorMatchMode": "any",
        "taskTitleBlacklistKeywords": [],
        "thirdPartyPackagePolicy": "non_alipay_as_third_party"
      }
    },
    "rewardAction": {
      "tool": "action.claim_magic_sea_reward",
      "arguments": {
        "claimText": "立即领取",
        "confirmText": "收下",
        "claimTimeout": 1000,
        "confirmRetry": 3,
        "confirmRetryInterval": 500,
        "confirmDelay": 500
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
        "name": "确认神奇海洋任务列表",
        "allowedTools": [
          "state.observe",
          "vision.recognize",
          "action.back",
          "action.back_until",
          "action.tap",
          "action.open_magic_sea_task_list"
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
        "name": "寻找神奇海洋可执行任务",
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
          "action.open_magic_sea_task_list"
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
          "action.scroll_browse",
          "action.back",
          "action.open_magic_sea_task_list"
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
        "name": "返回神奇海洋任务列表",
        "allowedTools": [
          "state.observe",
          "vision.recognize",
          "action.back",
          "action.back_until",
          "action.open_magic_sea_task_list",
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
        "name": "领取神奇海洋奖励",
        "allowedTools": [
          "state.observe",
          "vision.recognize",
          "ocr.recognize",
          "action.tap",
          "action.sleep",
          "action.claim_magic_sea_reward"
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
    "contentActions": [
      {
        "id": "magic_sea_scroll_browse_puzzle",
        "name": "滑动浏览得拼图",
        "match": {
          "pageTypes": [
            "content_page"
          ],
          "textAny": [
            "滑动浏览得拼图"
          ],
          "source": "accessibility"
        },
        "action": {
          "tool": "action.scroll_browse",
          "arguments": {
            "duration": 15000,
            "interval": 1000,
            "directionPattern": "alternating",
            "reason": "滑动浏览得拼图"
          }
        }
      }
    ],
    "guardrails": {
      "maxRounds": 120,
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
        "action.open_magic_sea_task_list"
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
        "strategy": "open_magic_sea_task_list",
        "maxAttempts": 4
      },
      "reopenTaskList": {
        "tool": "action.open_magic_sea_task_list",
        "arguments": {
          "appId": "2021003115672468",
          "openDialogText": "打开",
          "rewardButtonOcrText": "奖励",
          "rewardButtonRegion": [
            720,
            1450,
            360,
            500
          ],
          "seaInfoText": "神奇海洋",
          "taskDrawerOcrText": "做任务领奖励",
          "drawerVerifyRetry": 3,
          "drawerVerifyInterval": 500,
          "waitAfterOpen": 1000,
          "waitBeforeRewardOcr": 1000
        }
      }
    },
    "completion": {
      "successWhen": [
        "pageType == all_done",
        "consecutiveNoTask >= maxConsecutiveNoTask"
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
    "runtimeHints": {
      "defaultStaySeconds": 15,
      "defaultStayMilliseconds": 15000,
      "listReloadWaitSeconds": 2,
      "maxConsecutiveNoTask": 3,
      "maxBrowseTaskRounds": 120,
      "returnListMaxBack": 5,
      "returnListBackInterval": 1000,
      "returnListTimeoutPerCheck": 1200,
      "maxReturnListVerifyAttempts": 2,
      "maxTaskListVerifyAttempts": 2,
      "maxUnknownBackAttempts": 1
    }
  }
}
Object.keys(ruleFixtures).forEach(function (name) {
  fs.writeFileSync(path.join(ruleDir, name + '.json'), JSON.stringify(ruleFixtures[name]))
})
const registry = new RuleTaskRegistry({ baseDir: ruleDir })
const browse = registry.get('browse_task_list', { baseDir: ruleDir })
const sea = registry.get('magic_sea', { baseDir: ruleDir })
ok(browse && browse.taskId === 'browse_task_list' && browse.maxRounds === 160, '应加载并合并活力值规则配置')
ok(sea && sea.taskId === 'magic_sea' && sea.maxRounds === 120, '应加载并合并神奇海洋规则配置')
ok(registry.get('../agent_profiles/default', { baseDir: ruleDir }) === null, '非法 taskId 必须拒绝')
ok(registry.get('missing', { baseDir: ruleDir }) === null, '缺失规则配置应返回 null')
for (const profile of [browse, sea]) {
  const text = JSON.stringify(profile)
  ok(!profile.experience && !profile.prompts && !profile.goal, '规则配置不得携带 Agent 专属字段')
  ok(text.indexOf('agent_profiles') < 0 && text.indexOf('agent_brain') < 0, '规则配置不得引用 Agent Profile 或 Brain 开关')
}
const temp = path.join(__dirname, '.tmp-tmp_rule_profiles')
fs.rmSync(temp, { recursive: true, force: true }); fs.mkdirSync(temp, { recursive: true })
fs.writeFileSync(path.join(temp, 'default.json'), JSON.stringify({ enabled: true, observe: { includeOcr: false }, runtimeHints: { value: 1 } }))
fs.writeFileSync(path.join(temp, 'custom.json'), JSON.stringify({ taskId: 'custom', enabled: true, observe: { includeAccessibility: false } }))
fs.writeFileSync(path.join(temp, 'disabled.json'), JSON.stringify({ taskId: 'disabled', enabled: false }))
const customRegistry = new RuleTaskRegistry({ baseDir: temp })
const custom = customRegistry.get('custom')
ok(custom.observe.includeOcr === false && custom.observe.includeAccessibility === false, '应深度合并独立默认配置')
ok(customRegistry.get('disabled') === null, '禁用规则配置应不可用')
ok(customRegistry.listCandidates().some(function (item) { return item.taskId === 'custom' }), '应发现自定义规则配置')
const agentDefault = { maxRounds: 20, experience: { enabled: true } }
agentDefault.maxRounds = 999
ok(registry.get('browse_task_list', { baseDir: ruleDir }).maxRounds === 160, 'Agent Profile 修改不得影响规则 Registry 输出')
for (const script of ['自动执行活力值任务.js', '自动执行神奇海洋任务.js']) {
  const source = fs.readFileSync(path.join(root, '独立工具', script), 'utf8')
  ok(source.indexOf('rule/BrowseTaskList.js') >= 0 && source.indexOf('.Registry') >= 0, '规则入口应使用 BrowseTaskList.Registry')
  ok(source.indexOf('AgentTaskRegistry') < 0 && source.indexOf('agent_profiles') < 0 && source.indexOf('AgentChatClient') < 0, '规则入口必须与 Agent 配置和 Chat Client 隔离')
}
fs.rmSync(temp, { recursive: true, force: true })
fs.rmSync(ruleDir, { recursive: true, force: true })
console.log('RuleTaskRegistry 测试通过')
