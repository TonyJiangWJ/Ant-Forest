# Hybrid ReAct Agent 运行时设计与业务流程维护文档

> 适用范围：当前 `Agent自动化助手`、`HybridAgentRuntime`、`browse_task_list` 任务 Profile、VLM 感知链路、ReAct 决策链路和 Action Guard/Recovery 维护。

## 1. 背景

当前 Agent 仅支持 Hybrid Profile，并按完整业务流程组织到 33 个领域模块。旧 Workflow 执行器、校验端点与迁移入口已删除。

核心目标：

- `LLM/ReAct` 作为逐轮决策大脑。
- `VLM` 只负责页面感知，不直接决定下一步动作。
- `Profile` 只声明任务目标、阶段、工具、安全边界、恢复策略和完成条件。
- 所有动作在执行前必须经过 `HybridActionGuard`。
- 运行时统一使用 `runtime/Runtime`，不提供旧 Workflow 分流。

## 2. 总体架构

```mermaid
flowchart TD
  A[Agent自动化助手] --> B[RuntimeFactory]
  B --> C[HybridAgentRuntime]
  C --> D[ObservationBuilder]
  D --> E[state.observe]
  D --> F[vision.recognize]
  F --> G[normalizeVlm]
  C --> H[BrainClient.buildPrompt]
  H --> I[BrainClient / LLM Brain]
  I --> J[BrainClient.parseOutput]
  J --> K{decision type}
  K -->|action| L[HybridActionGuard]
  L -->|allowed| M[ToolRegistry.invoke]
  L -->|denied| N[HybridRecoveryPolicy]
  K -->|finish| O[Finish]
  K -->|invalid| N
  M --> P[AgentMemory]
  N --> P
  P --> C
```

职责拆分：

| 模块 | 职责 |
|---|---|
| `HybridAgentRuntime` | 主循环编排：观察、确定性预检、构建 Prompt、调用 LLM、解析决策、Guard、执行工具、恢复、记忆 |
| `Observation.ObservationBuilder` | 聚合 `state.observe` 与可选 VLM 感知 |
| `Observation.normalizeVlm` | 将视觉工具标准结果规范化为页面感知结构 |
| `RuntimePolicy.CompletionEvaluator` | 执行 `all_done`、连续无任务、恢复超限等确定性完成/失败判断 |
| `RuntimePolicy.StageManager` | 查找阶段、校验阶段迁移、校验阶段期望页面类型 |
| `BrainClient.buildPrompt` | 构建决策 Prompt，并注入 `runtimeHints` 与阶段期望页面 |
| `BrainClient.parseOutput` | 解析 LLM 输出的 `action` / `finish` / `invalid` |
| `HybridActionGuard` | 执行动作前做授权、阶段、页面风险、坐标边界、重复动作和 forbidden 关键词校验 |
| `HybridRecoveryPolicy` | 处理解析失败、Guard 拒绝、工具失败、VLM 低置信度、本地风险页面和无任务恢复 |
| `AgentMemory` | 保存观察、动作、失败和轮次摘要 |
| `ToolRegistry` | 注册并调用实际工具 |

## 3. 运行时入口

运行时装配位于 `lib/agent/RuntimeFactory.js`：

- `createRuntime({ settings, profile, dependencies })` 是唯一外层组装契约，不读取全局配置或旧平铺键。
- `config.loadAgentSettings()` 在入口重载 `agent_settings`，工厂通过 `Settings.resolve()` 校验并补全 `enabled/runtime/observe/brain/vision` 设置。
- `dependencies` 中 `undefined` 表示使用默认依赖，可选 `null` 表示显式关闭；执行必需依赖传 `null` 会拒绝创建。
- 每次 `Runtime.run()` 先检查全局开关和 Profile 门禁；禁用时不发生观察、模型、执行或持久化。每次运行重建策略与控制器，并在 `finally` 释放并发标记。
- `buildRuntimeTask()` 只封装本次任务、回调和控制器，不承载设置存储。

历史与分析查询由 Bridge 显式组装。`SummaryJobs.Scheduler` 接收 `queryService`，`SessionAnalysis.Service` 接收 `historyQuery`；查询构造与纯读操作不恢复事务、不重建索引、不写摘要。治理 Command 与候选 Generation 共享同一事务实例。

UI 侧回调入口：

- `独立工具/Agent自动化助手.js`：`createUiController()`
  - 展示观察、LLM 响应、解析结果、工具执行结果。
  - Hybrid 日志：`onHybridPerception`、`onHybridGuard`、`onHybridRecovery`、`onHybridStageChange`。

Hybrid 日志格式化：

- `独立工具/Agent自动化助手.js`
  - `formatHybridPerceptionLog()` 输出 `pageType / certainty / riskLevel / status / actionableElements / warnings / rawText`；仅 `source=vlm/vlm_fallback` 输出 `confidence`。
  - `formatHybridGuardLog()` 输出 Guard 通过或拒绝原因、risk 和代码定位。
  - `formatHybridRecoveryLog()` 输出恢复意图、恢复动作、失败原因和代码定位。

## 4. HybridAgentRuntime 主循环

主循环位于：

- `lib/agent/runtime/Runtime.js`

每轮执行流程：

1. 检查取消/暂停控制器。
2. 确定当前阶段。
3. 调用 `Observation.ObservationBuilder` 实例的 `observe()` 获取观察，并在观察后重置 `pageMayChanged`。
4. 写入 `RuntimePolicy.Memory`。
5. 调用确定性预检：完成条件、VLM 低置信度、本地风险页、弹窗、第三方页、阶段期望页面不匹配、连续无任务。
6. 预检命中恢复动作或完成结果时，通过 `applyRecovery()` 统一处理。
7. 未命中预检时，调用 `BrainClient.buildPrompt()` 构建消息。
8. 调用 `BrainClient.BrainClient` 实例的 `chat()` 获取 LLM 决策。
9. 调用 `BrainClient.parseOutput()` 解析。
10. 如果解析失败，进入 `RuntimePolicy.RecoveryPolicy` 实例的 `onParseError()` 并通过 `applyRecovery()` 处理。
11. 如果是 `finish`，直接结束。
12. 如果是 `action`，通过 `invokeRuntimeAction()` 执行 Guard、工具调用、记忆和状态更新。
13. Guard 拒绝或工具失败时进入恢复策略，并统一执行恢复动作或完成结果。
14. 根据 `stageUpdate.nextStage` 做合法性校验后更新阶段；非法阶段写入失败记忆。
15. 达到最大轮数后失败退出。

关键代码索引：

| 功能 | 代码位置 |
|---|---|
| 构造依赖 | `lib/agent/runtime/Runtime.js` |
| 获取授权工具 | `lib/agent/runtime/Runtime.js` |
| 阶段查找 | `lib/agent/runtime/Runtime.js` |
| Profile 恢复阈值接入 | `lib/agent/runtime/Runtime.js` |
| 控制器取消/暂停 | `lib/agent/runtime/Runtime.js` |
| 恢复 finish 处理 | `lib/agent/runtime/Runtime.js` |
| 统一动作执行与 Guard | `lib/agent/runtime/Runtime.js` |
| 恢复动作/完成应用 | `lib/agent/runtime/Runtime.js` |
| 连续无任务统计 | `lib/agent/runtime/Runtime.js` |
| LLM 前确定性预检 | `lib/agent/runtime/Runtime.js` |
| 观察与感知 | `lib/agent/runtime/Runtime.js` |
| 预检恢复短路 | `lib/agent/runtime/Runtime.js` |
| Prompt 构建与 LLM 调用 | `lib/agent/runtime/Runtime.js` |
| 解析失败恢复 | `lib/agent/runtime/Runtime.js` |
| finish 结束 | `lib/agent/runtime/Runtime.js` |
| 普通动作执行 | `lib/agent/runtime/Runtime.js` |
| 阶段迁移校验 | `lib/agent/runtime/Runtime.js` |
| 工具失败恢复 | `lib/agent/runtime/Runtime.js` |
| 最大轮数失败 | `lib/agent/runtime/Runtime.js` |

## 5. 观察、本地感知与 VLM 后备

观察聚合位于：

- `lib/agent/perception/Observation.js`
- `lib/agent/perception/Observation.js`

`browse_task_list` 使用 `local_first` 策略：先调用 `state.observe` 获取无障碍与 OCR 信息，再由 `LocalPagePerceptionBuilder` 根据 `browse_task_list localRules` 识别页面类型、奖励入口、任务入口、完成态和风险弹窗。本地无障碍优先是维护约束，不能让 `browse_task_list` 回到首轮默认 VLM 判断。

VLM 后备只在本地感知无法可靠处理时触发，例如：

- `local_unknown`：本地无法识别页面类型。
- `local_no_actionable_target`：本地识别到任务/奖励页，但没有可直接执行目标。
- `local_conflict`：同时命中完成态和可执行入口等冲突信号。
- `accessibility_unavailable` / `ocr_unavailable`：本地信号不足。
- `last_tool_failed`：上次工具失败且本地状态无法解释。

本地感知不再输出 `confidence`；本地可靠性由 `certainty`、`riskLevel`、`status`、`evidence`、`actionableElements` 和 `decisionReason` 表达。VLM/模型结果仍可保留 `confidence`。

`decisionReason` 用于排查本地页面类型判定，包含 `pageType`、`priority`、`hits`、`matchedKeywords` 和 `warnings`。`browse_task_list` 中风险词不会单独决定 `popup`；只有风险词结合关闭按钮、无任务/奖励目标或明确弹窗短语时，才按真实弹窗处理。
- `last_tool_failed`：上次动作失败且本地无法解释。

统一观察对象包含：

```json
{
  "stateObserve": {},
  "perception": {},
  "localPerception": {},
  "vlmPerception": null,
  "perceptionSource": "local",
  "fallbackReason": ""
}
```

维护关键词：`local_first`、`VLM 后备`、`LocalPagePerceptionBuilder`、`本地无障碍优先`、`browse_task_list localRules`。

代码索引：

| 功能 | 代码位置 |
|---|---|
| 调用 `state.observe` | `lib/agent/perception/Observation.js` |
| 构造本地感知 | `lib/agent/perception/Observation.js` |
| 判断 VLM fallback 条件 | `lib/agent/perception/Observation.js` |
| 调用 `vision.recognize` 后备 | `lib/agent/perception/Observation.js` |
| 返回统一观察对象 | `lib/agent/perception/Observation.js` |

VLM 感知规范化位于：

- `lib/agent/perception/Observation.js`

标准输出结构：

```json
{
  "success": true,
  "provider": "bigmodel",
  "model": "autoglm-phone",
  "pageType": "task_list",
  "confidence": 0.8,
  "rawText": "...",
  "visibleElements": [],
  "warnings": [],
  "rawResponse": {},
  "parsed": {},
  "parseError": "",
  "status": "perception_ok"
}
```

`status` 语义：

- `perception_ok`：视觉工具调用成功，且存在文本、JSON 或坐标信号。
- `parse_failed`：有 `rawText` 但 JSON 解析失败，保留文本并交给 Runtime 判断。
- `api_failed`：API 或 Provider 明确失败，且没有可用信号。
- `no_signal`：没有文本、JSON 和坐标。

代码索引：

| 功能 | 代码位置 |
|---|---|
| 提取文本 | `lib/agent/perception/Observation.js` |
| 尝试解析 JSON | `lib/agent/perception/Observation.js` |
| 坐标规范化 | `lib/agent/perception/Observation.js` |
| 可见元素规范化 | `lib/agent/perception/Observation.js` |
| 标准结果规范化入口 | `lib/agent/perception/Observation.js` |
| 合并 parsed 与原始数据 | `lib/agent/perception/Observation.js` |
| status 与 success 语义 | `lib/agent/perception/Observation.js` |
| 输出页面感知对象 | `lib/agent/perception/Observation.js` |

## 6. VLM 工具链路

`vision.recognize` 不再要求必须识别到坐标。只要 VLM 返回文本、JSON 或坐标，均可作为感知结果透传。

代码索引：

| 功能 | 代码位置 |
|---|---|
| 视觉工具定义 | `lib/mcp/tools/VisionTools.js:25-40` |
| 调用视觉 Provider | `lib/mcp/tools/VisionTools.js:48-52` |
| 判断文本/JSON/坐标是否存在 | `lib/mcp/tools/VisionTools.js:53-55` |
| 标准状态判定 | `lib/mcp/tools/VisionTools.js:56-69` |
| 透传 `rawText / parsed / rawResponse / confidence / coordinate / status` | `lib/mcp/tools/VisionTools.js:70-87` |
| BigModel Provider 透传结构 | `lib/agent/model/VisionClient.js` 中的 `BigModelVision.recognizeWithBounds` |
| BigModel API 响应解析 | `lib/BigModelVisionUtil.js:317-342` |
| BigModel HTTP 调用 | `lib/BigModelVisionUtil.js:344-380` |
| BigModel 完整结果返回 | `lib/BigModelVisionUtil.js:419-475` |
| `recognizeWithBounds()` 入口 | `lib/BigModelVisionUtil.js:481-485` |

维护原则：

- `VLM` 只回答“当前页面上看见了什么”。
- 不让 `VLM` 输出最终动作。
- `VLM` 的 `parseError`、原始文本和原始响应用于后续排查，不应吞掉。

## 7. ReAct 决策协议

Prompt 构建位于：

- `lib/agent/model/BrainClient.js`

LLM 输入包含：

- 任务目标。
- 当前阶段。
- 阶段约束。
- 可用工具。
- 当前观察。
- `observation.perception` 统一页面感知，本地感知优先，VLM 后备感知只作补充。
- 历史摘要。
- 成功条件、恢复策略和禁止行为。
- `runtimeHints` 和当前阶段 `expectedPageTypes`。

LLM 只能输出 JSON。

动作输出：

```json
{
  "thought": "当前在任务列表，发现可领取奖励",
  "action": {
    "tool": "action.tap",
    "arguments": {
      "x": 540,
      "y": 1320
    }
  },
  "expectation": "点击领取奖励后刷新任务列表",
  "stageUpdate": {
    "nextStage": "claim_reward",
    "reason": "发现奖励按钮"
  }
}
```

完成输出：

```json
{
  "thought": "列表中无可执行任务，也没有可领取奖励",
  "finish": {
    "success": true,
    "message": "任务已完成"
  }
}
```

解析器位于：

- `lib/agent/model/BrainClient.js`

代码索引：

| 功能 | 代码位置 |
|---|---|
| 去除 Markdown JSON fence | `lib/agent/model/BrainClient.js` |
| JSON 解析和截取 | `lib/agent/model/BrainClient.js` |
| invalid 结果 | `lib/agent/model/BrainClient.js` |
| finish 校验 | `lib/agent/model/BrainClient.js` |
| action 校验 | `lib/agent/model/BrainClient.js` |
| recoveryIntent 非可执行时拒绝 | `lib/agent/model/BrainClient.js` |
| 异常转 invalid | `lib/agent/model/BrainClient.js` |

## 8. Action Guard

`HybridActionGuard` 是执行前最后一道安全边界。

代码位置：

- `lib/agent/runtime/ActionGuard.js`

校验规则：

1. 必须存在 `action.tool`。
2. 工具必须在 `profile.tools` 中授权。
3. 如果阶段声明 `allowedTools`，工具必须在当前阶段允许列表中。
4. 弹窗或第三方页只允许观察、识别、等待或返回类动作。
5. 动作参数不能命中 `guardrails.forbidden` 关键词。
6. `action.tap` 的坐标必须在 `guardrails.tapBounds` 或屏幕范围内。
7. 连续重复点击同一坐标超过阈值时拒绝。

代码索引：

| 功能 | 代码位置 |
|---|---|
| 拒绝结果结构 | `lib/agent/runtime/ActionGuard.js` |
| 通过结果结构 | `lib/agent/runtime/ActionGuard.js` |
| 重复坐标判断 | `lib/agent/runtime/ActionGuard.js` |
| forbidden 关键词匹配 | `lib/agent/runtime/ActionGuard.js` |
| tapBounds 解析 | `lib/agent/runtime/ActionGuard.js` |
| 工具授权校验 | `lib/agent/runtime/ActionGuard.js` |
| 阶段工具校验 | `lib/agent/runtime/ActionGuard.js` |
| 页面风险动作限制 | `lib/agent/runtime/ActionGuard.js` |
| forbidden 动作拒绝 | `lib/agent/runtime/ActionGuard.js` |
| 坐标范围校验 | `lib/agent/runtime/ActionGuard.js` |
| 重复点击校验 | `lib/agent/runtime/ActionGuard.js` |

## 9. Recovery Policy

恢复策略位于：

- `lib/agent/runtime/RuntimePolicy.js`

当前恢复点：

| 场景 | 策略 |
|---|---|
| LLM 输出解析失败 | `retry_decision`，下一轮重新决策 |
| VLM 低置信度 | 请求刷新感知 |
| 弹窗页面 | 返回关闭弹窗 |
| 第三方页 | `back_until` 回到任务列表 |
| 暂无任务 | 滑动或观察；连续无任务达到阈值后成功结束 |
| Guard 拒绝 | 写入失败并进入下一轮决策 |
| 工具失败 | 写入失败并进入下一轮决策 |
| 恢复次数超限 | 失败退出 |

代码索引：

| 功能 | 代码位置 |
|---|---|
| Profile 恢复阈值读取 | `lib/agent/runtime/RuntimePolicy.js` |
| 构造与 `fromProfile` | `lib/agent/runtime/RuntimePolicy.js` |
| 运行时刷新 Profile 配置 | `lib/agent/runtime/RuntimePolicy.js` |
| 恢复次数超限判断 | `lib/agent/runtime/RuntimePolicy.js` |
| 解析失败恢复 | `lib/agent/runtime/RuntimePolicy.js` |
| 低置信度恢复 | `lib/agent/runtime/RuntimePolicy.js` |
| 页面风险恢复 | `lib/agent/runtime/RuntimePolicy.js` |
| 无任务恢复/完成 | `lib/agent/runtime/RuntimePolicy.js` |
| Guard 拒绝恢复 | `lib/agent/runtime/RuntimePolicy.js` |
| 工具失败恢复 | `lib/agent/runtime/RuntimePolicy.js` |

## 10. Completion 与 Stage 管理

`HybridCompletionEvaluator` 负责在 LLM 前执行最小确定性完成/失败判断。

代码索引：

| 功能 | 代码位置 |
|---|---|
| 页面类型提取 | `lib/agent/runtime/RuntimePolicy.js` |
| 阈值读取 | `lib/agent/runtime/RuntimePolicy.js` |
| 完成结果结构 | `lib/agent/runtime/RuntimePolicy.js` |
| `all_done` 成功判断 | `lib/agent/runtime/RuntimePolicy.js` |
| 连续无任务成功判断 | `lib/agent/runtime/RuntimePolicy.js` |
| 恢复超限失败判断 | `lib/agent/runtime/RuntimePolicy.js` |
| 最大轮数失败判断 | `lib/agent/runtime/RuntimePolicy.js` |

`HybridStageManager` 负责阶段存在性、迁移合法性和阶段期望页面判断。

代码索引：

| 功能 | 代码位置 |
|---|---|
| 阶段查找 | `lib/agent/runtime/RuntimePolicy.js` |
| 初始阶段 | `lib/agent/runtime/RuntimePolicy.js` |
| 阶段迁移校验 | `lib/agent/runtime/RuntimePolicy.js` |
| `expectedPageTypes` 校验 | `lib/agent/runtime/RuntimePolicy.js` |

## 11. `browse_task_list` 业务流程

配置文件：

- `config_data/agent_profiles/browse_task_list.json:1-156`

业务目标：

- 完成当前任务列表中的所有可执行“看一看/浏览”任务。
- 优先领取奖励。
- 没有任务和奖励后结束。

阶段定义：

| 阶段 | 语义 | 代码位置 |
|---|---|---|
| `confirm_list` | 确认当前是否位于任务列表 | `config_data/agent_profiles/browse_task_list.json:40-45` |
| `find_task` | 查找可领取奖励或可执行任务 | `config_data/agent_profiles/browse_task_list.json:46-51` |
| `enter_content` | 点击任务后确认进入内容页 | `config_data/agent_profiles/browse_task_list.json:52-57` |
| `wait_content` | 内容页停留浏览 | `config_data/agent_profiles/browse_task_list.json:58-63` |
| `return_list` | 返回任务列表 | `config_data/agent_profiles/browse_task_list.json:64-69` |
| `claim_reward` | 领取奖励 | `config_data/agent_profiles/browse_task_list.json:70-75` |

业务流程：

```mermaid
flowchart TD
  A[确认任务列表] --> B{是否有奖励可领取}
  B -->|是| C[点击领取奖励]
  C --> A
  B -->|否| D{是否有可执行任务}
  D -->|是| E[点击任务入口]
  E --> F[进入内容页]
  F --> G[等待浏览]
  G --> H[返回任务列表]
  H --> A
  D -->|否| I{是否可继续滑动查找}
  I -->|是| J[下滑列表]
  J --> A
  I -->|否| K[finish success]
```

关键配置索引：

| 功能 | 代码位置 |
|---|---|
| Hybrid runtime 开关 | `config_data/agent_profiles/browse_task_list.json:5-9` |
| 任务目标 | `config_data/agent_profiles/browse_task_list.json:10-11` |
| 工具白名单 | `config_data/agent_profiles/browse_task_list.json:12-24` |
| 基础观察配置 | `config_data/agent_profiles/browse_task_list.json:25-29` |
| local_first 本地感知与 VLM 后备配置 | `config_data/agent_profiles/browse_task_list.json:30-60` |
| 阶段列表 | `config_data/agent_profiles/browse_task_list.json:39-76` |
| Guardrails | `config_data/agent_profiles/browse_task_list.json:77-95` |
| Recovery | `config_data/agent_profiles/browse_task_list.json:96-117` |
| Completion | `config_data/agent_profiles/browse_task_list.json:118-130` |
| LLM 业务 Prompt | `config_data/agent_profiles/browse_task_list.json:131-149` |
| 运行提示 | `config_data/agent_profiles/browse_task_list.json:150-155` |

## 12. 可视化配置维护

`AgentWorkflowConfig` 已转为纯 Hybrid Profile 配置页，入口仍复用 `/advance/agent/workflow`，但页面语义是 `Agent Hybrid Profile 配置`。`workflowV2` 已废弃，不得再由 UI 创建、展示、编辑、校验或保存。

维护索引：

| 能力 | 代码位置 | 维护约束 |
|---|---|---|
| 可视化配置页 | `vue_configs/js/components/configuration/AgentWorkflowConfig.js` | 唯一编辑源是 `profileDraft`，预览使用 `buildProfilePreview()` |
| 配置入口 | `vue_configs/js/components/configuration/AgentConfig.js`、`vue_configs/js/routerIndex.js`、`vue_configs/js/components/Index.js` | 标题使用 `Agent Hybrid Profile 配置`，不要恢复旧 Workflow 编排文案 |
| Profile 校验 | `lib/agent/profiles/AgentProfiles.js` | 校验 `runtime/tools/perception/stages/guardrails/completion/prompts`，并拒绝任何 `workflowV2` |
| Bridge 校验入口 | `lib/BridgeHandler.js` | UI 调用 `validateAgentProfile`，不再调用 `validateAgentWorkflow` |
| 保存链路 | `lib/BridgeHandler.js`、`lib/agent/profiles/AgentProfiles.js` | 保存前通过 `AgentProfiles.validate`，含 `workflowV2` 的 Profile 必须失败 |

UI 字段映射：

| UI 分区 | Profile 字段 |
|---|---|
| Profile 基础信息 | `taskId`、`name`、`enabled`、`goal`、`maxRounds`、`runtime.mode`、`runtime.maxRounds`、`runtime.maxNoProgressRounds` |
| Tools / Observe | `tools[]`、`observe.includeOcr`、`observe.includeAccessibility`、`observe.includeVision` |
| Perception | `perception.provider`、`promptCode`、`prompt`、`outputSchema`、`minConfidence`、`vlmFallbackMinConfidence`、`timeout`、`refreshPolicy`、`fallbackWhen`、`localDecision`、`localRules` |
| Stages | `stages[].id`、`name`、`allowedTools[]`、`expectedPageTypes[]` |
| Guardrails | `guardrails.maxRounds`、`maxRecoveryAttempts`、`maxSameActionRepeats`、`maxSameCoordinateRepeats`、`maxConsecutiveNoTask`、`tapBounds`、`forbidden[]` |
| Advanced JSON | `recovery`、`completion`、`prompts`、`runtimeHints` |
| Preview / Validate / Save | 完整 Hybrid Profile 预览、`validateAgentProfile` 校验、`saveAgentProfile` 保存 |

校验链路：

```mermaid
flowchart LR
  A[AgentWorkflowConfig.validateProfile] --> B[BridgeHandler.validateAgentProfile]
  B --> C[AgentProfiles.validate]
  D[AgentWorkflowConfig.saveProfile] --> E[BridgeHandler.saveAgentProfile]
  E --> F[AgentProfiles.ProfileStore.save]
  F --> C
```

测试索引：

| 测试 | 覆盖内容 |
|---|---|
| `test/agent/测试AgentWorkflowConfig数据结构.js` | UI 只暴露 Hybrid Profile 编辑/预览，不再出现旧 `workflow.version / vlm_decide / stateWrite / 图谱视图` |
| `test/agent/测试HybridProfileValidator.js` | 合法 Profile、工具白名单、阶段工具、置信度、重复阶段、`workflowV2 已废弃` |
| `test/agent/测试AgentWorkflowBridge.js` | `validateAgentProfile` 委托校验，`saveAgentProfile` 拒绝残留 `workflowV2` 并保持 `taskId` 安全约束 |

文档检索关键词：`AgentWorkflowConfig`、`validateAgentProfile`、`AgentProfiles.validate`、`workflowV2 已废弃`、`可视化配置`。

## 13. 日志与可观测性

运行日志从 UI 侧回调输出，主要用于真机排查。

建议排查顺序：

1. `[观察]`：确认 `state.observe` 是否获取到 OCR/无障碍信息。
2. `[感知]`：确认 `source / fallback / pageType / certainty / risk / status / actionable / warnings / rawText` 是否合理；本地感知不输出 `confidence`，只有 `source=vlm/vlm_fallback` 才输出 VLM `confidence`。如怀疑本地误判，继续查看 `[本地感知判定]` 中的 `priority / hits / keywords / warnings`。
3. `[思考]`：确认 LLM 的 `thought` 是否理解当前阶段。
4. `[动作]`：确认输出工具和参数是否合理。
5. `[守卫]`：如果拒绝，查看是否工具未授权、阶段不允许或坐标越界。
6. `[执行] / [结果]`：确认工具是否成功。
7. `[阶段]`：确认 `stageUpdate.nextStage` 是否按预期迁移。
8. `[恢复]`：确认解析失败、工具失败或 Guard 拒绝后的恢复路径。

代码索引：

| 日志 | 代码位置 |
|---|---|
| 观察日志 | `独立工具/Agent自动化助手.js`：`onObservation` 回调 |
| LLM 响应日志 | `独立工具/Agent自动化助手.js`：`onLlmResponse` 回调 |
| 解析结果日志 | `独立工具/Agent自动化助手.js`：`onParsedResponse` 回调 |
| 工具执行日志 | `独立工具/Agent自动化助手.js`：`onToolInvoke` / `onToolResult` 回调 |
| 解析失败日志 | `独立工具/Agent自动化助手.js`：`onParseError` 回调 |
| 感知日志 | `独立工具/Agent自动化助手.js`：`onHybridPerception` 回调 |
| Guard 日志 | `独立工具/Agent自动化助手.js`：`onHybridGuard` 回调 |
| 恢复日志 | `独立工具/Agent自动化助手.js`：`onHybridRecovery` 回调 |
| 阶段日志 | `独立工具/Agent自动化助手.js`：`onHybridStageChange` 回调 |

## 14. 测试索引

| 测试 | 覆盖内容 |
|---|---|
| `test/agent/测试AgentWorkflowConfig数据结构.js` | 可视化配置页只维护 Hybrid Profile，预览和模板不回写旧 `workflowV2` |
| `test/agent/测试HybridProfileValidator.js` | Hybrid Profile 结构校验和 `workflowV2 已废弃` 拦截 |
| `test/agent/测试AgentWorkflowBridge.js` | `validateAgentProfile` 和保存前 Hybrid Profile 校验链路 |
| `test/agent/测试HybridOutputParser.js` | LLM JSON 输出解析、`action`、`finish`、`invalid` |
| `test/agent/测试VlmPerceptionAdapter.js` | VLM 文本、JSON、坐标、`status`、解析失败、失败语义、置信度规范化 |
| `test/agent/测试VisionToolsHybridContract.js` | `vision.recognize` 标准 `{ success, data, error, cost }` 协议与状态语义 |
| `test/agent/测试HybridActionGuard.js` | 工具授权、阶段工具、页面风险、tapBounds、forbidden、重复点击 |
| `test/agent/测试HybridRecoveryPolicy.js` | 解析失败、低置信度、弹窗、第三方页、无任务、超限 |
| `test/agent/测试HybridCompletionEvaluator.js` | `all_done`、连续无任务、恢复超限、最大轮数完成/失败判断 |
| `test/agent/测试HybridAgentRuntime.js` | 主循环、动作执行、finish、Guard 拒绝、取消 |
| `test/agent/测试HybridAgentRuntimeRecovery.js` | Runtime 低置信度、页面风险、all_done、非法阶段迁移闭环 |
| `test/agent/测试HybridProfileConsumption.js` | Profile 恢复阈值、`runtimeHints`、`expectedPageTypes` 消费 |
| `test/agent/测试AgentRuntimeFactory.js` | 工厂统一创建 Hybrid 运行时 |
| `test/agent/测试AgentTaskRegistry.js` | Profile 加载、合并、候选列表与 Hybrid 主路径结构 |
| `test/agent/测试HybridBrowseTaskListProfile.js` | Profile 结构、Hybrid mode、无旧 `workflowV2.nodes` |

通过隔离回归入口验证，不直接执行生产工具。单项入口必须在 runner 白名单内；完整结果还需检查 `BOUNDARY network/device=0 forbidden=0`，静态语法通过不等于 AutoJS 真机验证。

```bash
node test/agent/historyClosureRegression.js --all
```

单项示例：

```bash
node test/agent/historyClosureRegression.js test/agent/测试AgentRuntimeFactory.js
```

## 15. 维护约束

后续维护应遵循：

1. `workflowV2` 已废弃，不恢复旧 `workflowV2.nodes / edges / vlm_decide` 执行语义。
2. `AgentWorkflowConfig` 只能维护 Hybrid Profile，不得重新创建旧节点图谱、`workflow.version`、`stateWrite` 或 `validateAgentWorkflow` 主入口。
3. 不让 VLM 决定最终动作；动作必须由 LLM/ReAct 决策。
3. 新增工具必须同时更新：
   - `profile.tools`
   - 对应阶段 `allowedTools`
   - 必要的 `HybridActionGuard` 规则
   - 测试用例
4. 新增业务阶段必须更新：
   - `stages`
   - `prompts.workflow`
   - `completion`
   - 真机验收路径
5. LLM 输出协议变更时，必须先更新 `BrainClient.parseOutput` 对应的 `test/agent/测试HybridOutputParser.js` 测试。
6. VLM 输出协议变更时，必须先更新 `Observation.normalizeVlm` 对应的 `test/agent/测试VlmPerceptionAdapter.js` 测试。
7. Guard 放宽规则必须谨慎，避免误点授权、支付、安装、打开第三方应用等风险按钮。
8. 真机问题优先从日志链路排查，不要直接改 Prompt 或绕过 Guard。

## 16. 常见问题排查

| 现象 | 优先检查 |
|---|---|
| 一直解析失败 | `BrainClient.buildPrompt` 输出约束、`BrainClient.parseOutput` 支持格式、LLM 原文日志 |
| VLM 有文字但感知失败 | `lib/mcp/tools/VisionTools.js` 是否透传文本/status，`lib/agent/perception/Observation.js` 的 `normalizeVlm` 是否解析 |
| 动作被拒绝 | `profile.tools`、当前 `stage.allowedTools`、坐标范围、重复点击计数 |
| 能点击但业务不推进 | LLM 是否输出 `stageUpdate.nextStage`，阶段定义是否允许下一步工具 |
| 页面识别不稳定 | 本地看 `certainty`、`riskLevel`、`status`、`evidence`、`actionableElements`；VLM 看 `perception.prompt`、`minConfidence`、`confidence`、`rawText`、`visibleElements` |
| 频繁恢复后失败 | `recoveryAttempts`、`RuntimePolicy.RecoveryPolicy` 对应分支、工具失败原因 |
| 找不到任务但不结束 | `completion.successWhen`、`prompts.workflow`、`consecutiveNoTask` 更新逻辑 |

## 17. 后续扩展建议

可优先补强：

- 增加更精细的 `sameActionRepeats` 统计，不只检测相同坐标。
- 将 `completion.successWhen/failWhen` 从最小规则扩展为受控 DSL，但不要引入通用表达式引擎。
- 将 `profile.recovery.*.maxAttempts` 接入各恢复分支的分场景计数。
- 为真机日志增加 `roundId` 和结构化导出，便于回放。
- 不恢复已删除的旧 `WorkflowRuntime`、旧节点图执行链或平铺配置兼容入口。
