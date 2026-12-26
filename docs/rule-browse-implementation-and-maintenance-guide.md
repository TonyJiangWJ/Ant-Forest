# 规则浏览实现原理与维护指南

日期：2026-06-23

## 1. 定位

规则浏览用于处理“任务列表型”移动端任务：从任务列表中识别可领取奖励或可执行入口，进入内容页，等待完成，再返回任务列表继续处理。

当前首个业务 Profile 是：

- `config_data/agent_profiles/browse_task_list.json`：活力值“看一看任务列表”
- `独立工具/自动执行活力值任务.js`：活力值专用入口脚本

后续新增任务列表时，不应把 `自动执行活力值任务.js` 改成通用脚本。正确方式是：新增对应业务入口脚本 + 新增 Profile，底层复用 `lib/agent/**` 的规则浏览能力。

## 2. 总体架构

```mermaid
flowchart TD
  Entry[业务入口脚本] --> Registry[AgentTaskRegistry]
  Registry --> Profile[config_data/agent_profiles/taskId.json]
  Entry --> Runner[BrowseTaskListRuleRunner]
  Runner --> Observe[HybridObservationBuilder]
  Observe --> Local[LocalPagePerceptionBuilder]
  Runner --> Stage[HybridStageManager]
  Runner --> Guard[HybridActionGuard]
  Runner --> Recovery[HybridRecoveryPolicy]
  Runner --> Completion[HybridCompletionEvaluator]
  Runner --> Tools[ToolRegistry]
  Tools --> AutoJS[Auto.js 工具能力]
```

核心分层：

| 层级 | 主要文件 | 职责 |
|---|---|---|
| 入口脚本 | `独立工具/*.js` | 业务启动、浮窗、队列、解锁、参数解析、加载 Profile |
| Profile 注册 | `lib/agent/AgentTaskRegistry.js`、`AgentProfileStore.js` | 发现、加载、合并、列出 Profile |
| 规则 Runner | `lib/agent/rule/BrowseTaskListRuleRunner.js` | 规则状态机，不依赖 LLM 主决策 |
| 感知 | `HybridObservationBuilder.js`、`LocalPagePerceptionBuilder.js` | 无障碍/OCR 观察，本地页面类型判断，必要时 VLM fallback |
| 安全 | `HybridActionGuard.js` | 工具授权、阶段授权、风险页限制、坐标和重复动作限制 |
| 恢复 | `HybridRecoveryPolicy.js` | 弹窗、第三方页、未知页、工具失败等恢复动作 |
| 工具 | `lib/mcp/**` | 封装点击、返回、等待、OCR、打开入口等 Auto.js 能力 |

## 3. 执行流程

```mermaid
sequenceDiagram
  participant Entry as 入口脚本
  participant Registry as AgentTaskRegistry
  participant Runner as BrowseTaskListRuleRunner
  participant Observe as HybridObservationBuilder
  participant Local as LocalPagePerceptionBuilder
  participant Guard as HybridActionGuard
  participant Recovery as HybridRecoveryPolicy
  participant Tools as ToolRegistry

  Entry->>Registry: get(taskId)
  Registry-->>Entry: merged profile
  Entry->>Runner: run({ profile })
  loop 每轮直到完成或 maxRounds
    Runner->>Observe: observe(task, state)
    Observe->>Local: build(profile, observeResult)
    Local-->>Runner: perception
    Runner->>Runner: 根据 pageType 和 stage 选择动作
    Runner->>Guard: validate(action, context)
    alt allowed
      Runner->>Tools: invoke(action.tool, action.arguments)
      Tools-->>Runner: result
    else denied
      Runner->>Recovery: onGuardRejected / onPageRisk / onToolFailure
      Recovery-->>Runner: recovery action / finish / fail
    end
  end
```

Runner 每轮决策流程：

```mermaid
flowchart TD
  Start([开始一轮]) --> Cancel{用户取消?}
  Cancel -- 是 --> CancelEnd([结束: 用户取消])
  Cancel -- 否 --> Observe[state.observe 观察页面]
  Observe --> Local[LocalPagePerceptionBuilder 本地感知]
  Local --> Completion{命中完成条件?}
  Completion -- 是 --> Success([结束: 成功])
  Completion -- 否 --> Risk{popup / third_party / risk / danger?}
  Risk -- 是 --> PageRecovery[HybridRecoveryPolicy.onPageRisk]
  PageRecovery --> RecoveryAction{有恢复动作?}
  RecoveryAction -- 是 --> GuardRecovery[HybridActionGuard 校验恢复动作]
  RecoveryAction -- 否 --> NextRound[进入下一轮]
  GuardRecovery --> RecoveryAllowed{允许执行?}
  RecoveryAllowed -- 是 --> InvokeRecovery[ToolRegistry 执行恢复动作]
  RecoveryAllowed -- 否 --> GuardDeniedRecovery[onGuardRejected]
  InvokeRecovery --> NextRound
  GuardDeniedRecovery --> NextRound

  Risk -- 否 --> PageType{pageType}
  PageType -- task_list / reward_ready --> VerifyList{任务列表锚点验证通过?}
  VerifyList -- 否 --> Unknown[未知页处理: 返回或重开入口]
  VerifyList -- 是 --> Reward{存在可领取奖励?}
  Reward -- 是 --> Claim[构造点击奖励动作]
  Reward -- 否 --> TaskEntry{存在未尝试任务入口?}
  TaskEntry -- 是 --> EnterTask[构造点击任务入口动作]
  TaskEntry -- 否 --> NoTask[consecutiveNoTask + 1]
  NoTask --> NoTaskLimit{达到无任务阈值?}
  NoTaskLimit -- 是 --> Success
  NoTaskLimit -- 否 --> Swipe[滑动列表或重新观察]

  PageType -- content_page --> Stay[等待 defaultStayMilliseconds]
  Stay --> BackUntil[action.back_until 返回任务列表]
  BackUntil --> VerifyReturn{返回列表验证通过?}
  VerifyReturn -- 是 --> NextRound
  VerifyReturn -- 否 --> ReopenReturn[重开任务入口或继续返回]

  PageType -- all_done --> Success
  PageType -- unknown --> Unknown

  Claim --> Guard[HybridActionGuard 校验动作]
  EnterTask --> Guard
  Swipe --> Guard
  Unknown --> Guard
  ReopenReturn --> Guard
  Guard --> Allowed{允许执行?}
  Allowed -- 是 --> Invoke[ToolRegistry 执行动作]
  Allowed -- 否 --> GuardDenied[HybridRecoveryPolicy.onGuardRejected]
  Invoke --> ToolOk{工具成功?}
  ToolOk -- 是 --> NextRound
  ToolOk -- 否 --> ToolRecovery[HybridRecoveryPolicy.onToolFailure]
  GuardDenied --> NextRound
  ToolRecovery --> NextRound
  NextRound --> Start
```

每轮主要步骤：

1. 调用 `state.observe` 获取页面信息。
2. 通过 `LocalPagePerceptionBuilder` 读取 Profile 中的 `perception.localRules`，判断页面类型。
3. Runner 根据 `pageType` 执行固定规则：
   - `task_list` / `reward_ready`：优先领取奖励，其次点击未尝试过的任务入口。
   - `content_page`：等待 `runtimeHints.defaultStayMilliseconds`，再 `back_until` 返回任务列表。
   - `popup` / `third_party` / 风险页：进入恢复策略。
   - `all_done`：结束成功。
   - `unknown`：返回或重开任务入口。
4. 所有动作执行前必须经过 `HybridActionGuard`。
5. 工具失败、返回验证失败、任务列表验证失败时由 `HybridRecoveryPolicy` 生成恢复动作。

## 4. Profile 发现与加载规则

Profile 目录：

```text
config_data/agent_profiles/
```

Profile 文件命名：

```text
<taskId>.json
```

`taskId` 规则：

- 只允许字母、数字、下划线、中划线：`/^[A-Za-z0-9_-]+$/`
- JSON 内 `taskId` 必须与文件名一致。
- `enabled: false` 的 Profile 不会作为候选任务出现。
- 非 `.json` 文件、备份文件、非法文件名会被忽略。

`AgentTaskRegistry.get(taskId)` 会将 `default` Profile 与业务 Profile 深度合并。业务 Profile 只需要覆盖差异，但建议任务列表型 Profile 明确声明关键字段，避免继承默认值后行为不清晰。

## 5. Profile 关键字段

### 5.1 基本信息

```json
{
  "taskId": "example_task_list",
  "name": "示例任务列表",
  "enabled": true,
  "runtime": {
    "mode": "hybrid",
    "maxRounds": 120
  },
  "goal": "完成示例任务列表中的可执行任务"
}
```

### 5.2 工具授权

`tools` 是 Profile 级授权。未出现在 `tools` 中的工具会被 Guard 拒绝。

阶段内还需要在 `stages[].allowedTools` 中再次授权。即：工具必须同时满足 Profile 授权和当前阶段授权。

### 5.3 本地感知规则

`perception.localRules` 是新增任务列表最重要的配置：

| 字段 | 作用 |
|---|---|
| `rewardKeywords` | 奖励按钮关键词，如“领取奖励”“立即领取” |
| `taskEntryKeywords` | 可执行任务入口关键词，如“去完成”“去浏览” |
| `doneKeywords` | 完成态关键词，如“全部完成”“暂无任务” |
| `contentKeywords` | 内容页关键词，如“继续浏览”“倒计时” |
| `popupRiskKeywords` | 风险弹窗关键词，如“授权”“支付”“安装” |
| `safeCloseKeywords` | 可安全关闭弹窗关键词，如“关闭”“取消” |
| `taskListAnchorKeywords` | 任务列表强锚点，用于确认真的回到任务列表 |
| `taskListAnchorMatchMode` | 锚点匹配方式，常用 `all` |
| `taskTitleBlacklistKeywords` | 不应执行的任务标题黑名单 |
| `thirdPartyPackagePolicy` | 第三方包名策略，常用 `non_alipay_as_third_party` |

维护要点：

- 新任务列表必须先找稳定的 `taskListAnchorKeywords`，否则返回列表验证容易失败。
- `taskListAnchorKeywords` 必须指向“任务列表/任务抽屉已打开”的强锚点，不要使用业务首页标题、底部 Tab、入口按钮等弱锚点；否则脚本可能误以为已在任务列表，导致不会主动调用 `recovery.reopenTaskList.tool` 打开任务列表。
- 如果业务需要先通过 Scheme/入口打开任务抽屉，应在 `recovery.reopenTaskList` 配置专属打开工具，并确保初始页面未命中强锚点时会走重开流程。
- `taskEntryKeywords` 不宜过宽，避免点击广告、授权、支付等无关入口。
- 业务黑名单应放在 Profile 的 `taskTitleBlacklistKeywords`，不要写死到 `LocalPagePerceptionBuilder.js`。
- 泛化风险词只用于风险判断，不应作为任务入口词。

### 5.4 阶段配置

规则浏览常见阶段：

| 阶段 | 说明 |
|---|---|
| `confirm_list` | 确认任务列表页 |
| `find_task` | 查找奖励或任务入口 |
| `enter_content` | 等待进入内容页 |
| `wait_content` | 内容页停留 |
| `return_list` | 返回任务列表 |
| `claim_reward` | 领取奖励 |

维护要点：

- `allowedTools` 应最小化授权。
- 只有确实需要在该阶段执行的工具才加入。
- `expectedPageTypes` 用于表达该阶段允许出现的页面类型，便于排查日志。
- `contentActions` 使用的工具也必须同时出现在 Profile `tools` 和 `wait_content.allowedTools` 中。

### 5.5 Guard 配置

`guardrails` 控制安全边界：

```json
{
  "guardrails": {
    "maxRounds": 120,
    "maxRecoveryAttempts": 6,
    "maxSameCoordinateRepeats": 2,
    "maxConsecutiveNoTask": 3,
    "tapBounds": {
      "minX": 0,
      "minY": 0,
      "maxXFromScreen": true,
      "maxYFromScreen": true
    },
    "riskyPageRecoveryTools": ["action.open_example_task_list"],
    "forbidden": [
      "不要点击支付、授权登录、安装、允许、同意协议等高风险按钮"
    ]
  }
}
```

风险页默认只允许观察、识别、等待、返回类工具。业务专属恢复工具必须由 `profile.guardrails.riskyPageRecoveryTools` 显式授权。

不要通过运行时 `context.guardrails` 临时放开风险页专属工具，避免绕过 Profile 安全边界。

### 5.6 领取操作配置

不同任务列表的领取奖励流程可能差异很大，例如直接点击、领取后确认、领取后抽奖、领取后弹窗关闭等。通用 Runner 不应写死具体领取细节。

推荐将领取操作配置为 Profile 驱动的 MCP 工具：

```json
{
  "rewardAction": {
    "tool": "action.claim_example_reward",
    "arguments": {
      "claimText": "立即领取",
      "confirmText": "收下",
      "confirmTimeout": 2000
    }
  }
}
```

维护要点：

- `perception.localRules.rewardKeywords` 只负责让 Runner 判断“当前存在奖励”。
- 真正领取动作由 `rewardAction.tool` 完成。
- `rewardAction.arguments` 原样透传给工具。
- 工具需要在 Profile 的 `tools` 和 `claim_reward` 阶段 `allowedTools` 中显式授权。
- 不要把某个业务的领取后弹窗、抽奖、确认按钮写死在 `BrowseTaskListRuleRunner.js`。
- 历史活力值相关的 `immediateLottery` 行为也应逐步迁移到活力值专属领取工具或显式 Profile 配置中。

### 5.7 内容页动作配置

`contentActions` 用于在内容页根据当前感知结果触发 Profile 声明的特化动作。Runner 只做通用匹配与调度，不写入具体业务词。

```json
{
  "contentActions": [
    {
      "id": "example_scroll_browse",
      "name": "示例滑动浏览",
      "match": {
        "pageTypes": ["content_page"],
        "textAny": ["滑动浏览"],
        "source": "accessibility"
      },
      "action": {
        "tool": "action.scroll_browse",
        "arguments": {
          "duration": 15000,
          "interval": 1000,
          "directionPattern": "alternating",
          "reason": "滑动浏览任务"
        }
      }
    }
  ]
}
```

维护要点：

- `match.pageTypes` 用于限制页面类型，通常为 `content_page`。
- `match.textAny` 会匹配当前感知中的可见元素、可操作元素、`rawText` 和已命中关键词。
- 命中第一条规则后执行 `action`，未命中则保留默认 `action.sleep` 停留逻辑。
- 动作执行后仍沿用 `action.back_until` 返回任务列表和既有恢复链路。
- 业务触发词应只放在业务 Profile，不要写入 `BrowseTaskListRuleRunner.js`。

### 5.8 Recovery 配置

`recovery.reopenTaskList` 用于“重新打开任务入口”：

```json
{
  "recovery": {
    "reopenTaskList": {
      "tool": "action.open_example_task_list",
      "arguments": {
        "entryRegex": "任务中心",
        "waitAfterOpen": 3000,
        "homeBeforeOpen": true,
        "homeWait": 800
      }
    }
  }
}
```

维护要点：

- `arguments` 会原样透传给工具。
- 非活力值 Profile 不会自动继承 `rewardRegex: "领奖励|领取奖励"`。
- 如果使用业务专属重开工具，需要同时配置：
  1. `tools` 包含该工具。
  2. 相关 `stages[].allowedTools` 包含该工具。
  3. `guardrails.riskyPageRecoveryTools` 显式授权该工具。
  4. `recovery.reopenTaskList.tool` 指向该工具。

## 6. 新增任务列表开发流程

### 步骤 1：确认业务边界

先确认：

- 任务列表入口如何打开。
- 任务列表页有哪些稳定锚点。
- 可执行入口、奖励入口、完成态、内容页、弹窗分别有哪些文本特征。
- 是否会跳第三方 App、WebView、小程序或广告页。
- 是否需要业务专属恢复工具。

### 步骤 2：新增 Profile

创建：

```text
config_data/agent_profiles/<taskId>.json
```

建议从 `browse_task_list.json` 复制后改造，但必须替换业务字段：

- `taskId`
- `name`
- `goal`
- `perception.localRules`
- `rewardAction`
- `guardrails.riskyPageRecoveryTools`
- `recovery.reopenTaskList`
- `prompts.workflow` 中的业务描述
- `runtimeHints` 中的停留时间、返回参数、完成阈值

不要保留活力值专属内容，例如：

- `我的活力值`
- `限时挑战`
- `action.open_alipay_ant_forest_reward`
- `领奖励|领取奖励`
- 活力值专属黑名单，除非新业务确实需要

### 步骤 3：新增入口脚本

在 `独立工具/` 下创建新的业务入口脚本，例如：

```text
独立工具/自动执行示例任务列表.js
```

职责建议保持“薄入口”：

- 解析调度参数和 `taskId`。
- 加载 `AgentTaskRegistry.get(taskId)`。
- 创建并运行 `BrowseTaskListRuleRunner`。
- 处理浮窗、暂停、取消、运行队列、解锁和超时。

注意：Auto.js `require` 作用域可能存在隔离/污染问题。新增脚本时避免重复定义容易冲突的 `const` 名称，优先使用业务前缀或 `let/var`。

### 步骤 4：必要时新增打开入口工具

如果新任务列表无法通过通用返回或 Scheme 打开，需要在工具层新增业务专属工具，例如：

```text
action.open_example_task_list
```

维护要求：

- 工具只做“打开对应任务入口”，不要在工具里实现完整任务流程。
- 工具参数通过 `recovery.reopenTaskList.arguments` 透传。
- 工具必须在 Profile 的 `tools`、阶段 `allowedTools`、`guardrails.riskyPageRecoveryTools` 中显式声明。
- 为工具补充独立测试。

### 步骤 5：补测试

至少补充或更新：

| 测试 | 目的 |
|---|---|
| `测试AgentTaskRegistry.js` | Profile 可发现、可加载、非法 taskId 被拒绝 |
| `测试HybridBrowseTaskListProfile.js` 或新 Profile 测试 | Profile 结构、工具授权、恢复参数正确 |
| `测试LocalPagePerceptionBuilder.js` | 本地规则能识别新任务列表、奖励、完成态、风险页 |
| `测试HybridActionGuard.js` | 风险页工具必须由 Profile 显式授权 |
| `测试HybridRecoveryPolicy.js` | `reopenTaskList.arguments` 正确透传 |
| `测试BrowseTaskListRuleRunner.js` | 任务列表、内容页、返回、无任务、恢复流程 |
| 新入口脚本静态测试 | 不硬编码错误 Profile，taskId 校验存在 |

## 7. 常用验证命令

针对规则浏览核心改动：

```bash
node test/agent/测试规则浏览任务列表自动启动脚本.js && node test/agent/测试AgentTaskRegistry.js && node test/agent/测试AgentWorkflowBridge.js && node test/agent/测试HybridActionGuard.js && node test/agent/测试HybridRecoveryPolicy.js && node test/agent/测试HybridBrowseTaskListProfile.js && node test/agent/测试BrowseTaskListRuleRunner.js && node test/agent/测试LocalPagePerceptionBuilder.js
```

语法和 JSON 检查：

```bash
node --check lib/agent/AgentTaskRegistry.js && node --check lib/agent/AgentProfileStore.js && node --check lib/agent/HybridActionGuard.js && node --check lib/agent/HybridRecoveryPolicy.js && node --check '独立工具/自动执行活力值任务.js' && python3 -m json.tool config_data/agent_profiles/browse_task_list.json >/dev/null
```

提交前检查：

```bash
git --no-pager diff --check
```

## 8. 日志排查思路

优先看以下日志字段：

| 日志/字段 | 排查方向 |
|---|---|
| `stageId` | 当前处于哪个阶段 |
| `pageType` | 本地判断的页面类型是否正确 |
| `certainty` / `riskLevel` | 是否被识别为风险或不确定 |
| `decisionReason` | 命中了哪些关键词、锚点、风险词 |
| `actionableElements` | 是否找到了可点击奖励或任务入口 |
| `guardResult` | 是否被工具授权、阶段授权、风险页策略拒绝 |
| `recoveryIntent` | 当前为什么进入恢复 |
| `returnListVerifyAttempts` | 返回任务列表验证是否频繁失败 |
| `consecutiveNoTask` | 是否因连续无任务而结束 |

常见问题：

| 现象 | 优先检查 |
|---|---|
| 明明在任务列表却反复重开 | `taskListAnchorKeywords` 是否稳定、是否太严格 |
| 点击了不该点的入口 | `taskEntryKeywords` 是否过宽，是否缺少 `taskTitleBlacklistKeywords` |
| 风险页恢复工具被拒绝 | `tools`、`stages[].allowedTools`、`guardrails.riskyPageRecoveryTools` 是否都声明 |
| 新 Profile 不显示 | 文件名是否合法、`taskId` 是否一致、`enabled` 是否为 `false` |
| 非活力值任务用了活力值入口 | `recovery.reopenTaskList.tool` 或 prompts 是否残留 `action.open_alipay_ant_forest_reward` |
| 返回后无法确认列表 | `taskListAnchorKeywords`、`returnListMaxBack`、`returnListTimeoutPerCheck` 是否适配 |

## 9. 维护原则

1. **业务差异放 Profile**：关键词、锚点、黑名单、停留时间、恢复工具参数优先放 Profile。
2. **入口脚本保持薄**：入口只处理启动、浮窗、队列和生命周期，不沉淀页面判断规则。
3. **工具保持单一职责**：工具负责一个可复用动作，不承载完整业务流程。
4. **风险页默认保守**：新增业务恢复工具必须显式授权，禁止默认放开。
5. **先本地规则，后模型 fallback**：能用无障碍/OCR 稳定判断的，不依赖 VLM。
6. **新增任务先写测试**：Profile、感知、Guard、Recovery、Runner、入口脚本至少覆盖关键路径。
7. **不要把活力值脚本通用化**：新增任务列表通过新入口脚本和新 Profile 扩展。
8. **避免硬编码业务词到 `lib`**：`lib/agent/**` 应保持通用，业务词进入 `config_data/agent_profiles/*.json`。

## 10. 新任务列表最小交付清单

- [ ] `config_data/agent_profiles/<taskId>.json`
- [ ] `taskId` 合法，且文件名与 JSON `taskId` 一致
- [ ] `perception.localRules` 已按新业务配置
- [ ] `taskListAnchorKeywords` 已配置并实机验证
- [ ] `tools` 和 `stages[].allowedTools` 最小授权
- [ ] 如配置 `contentActions`，触发词只存在于业务 Profile，且工具授权完整
- [ ] 如有专属领取流程，已配置 `rewardAction.tool`，且工具授权完整
- [ ] 如有专属重开工具，已配置 `guardrails.riskyPageRecoveryTools`
- [ ] `recovery.reopenTaskList.arguments` 不残留其他业务参数
- [ ] 新业务入口脚本位于 `独立工具/`
- [ ] 新入口脚本不硬编码错误 Profile，不复用活力值业务文案
- [ ] 已补充 Profile、感知、Guard、Recovery、Runner、入口相关测试
- [ ] 已运行核心验证命令和 `git --no-pager diff --check`
