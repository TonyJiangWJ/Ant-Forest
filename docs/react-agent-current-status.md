# ReAct Agent 当前功能总结

日期：2026-05-19

## 1. 文档目的

本文档独立总结当前代码库中已经实现的 ReAct Agent 相关功能，聚焦“已完成能力”“当前运行方式”“限制与待补项”，不讨论 Rhino 语法兼容性。

适用范围：

- `lib/agent/*`
- `lib/mcp/*`
- `config_data/agent_profiles/*`
- `独立工具/Agent自动化助手.js`
- `vue_configs/js/components/configuration/AgentConfig.js`
- `test/agent/*`

---

## 2. 当前整体架构

当前实现已经形成一个可运行的最小 ReAct 闭环：

1. 用户输入自然语言任务目标。
2. `ReActAgentRuntime` 先调用 `state.observe` 获取当前页面状态。
3. `AgentPromptBuilder` 把目标、工具列表、观察结果和历史摘要组装成 Prompt。
4. `AgentChatClient` 根据配置选择 Brain Provider。
5. Brain LLM 输出 JSON 格式的 `action` 或 `finish`。
6. `AgentOutputParser` 解析模型输出。
7. 如果是 `action`，则通过 `ToolRegistry` 调用具体工具。
8. `AgentMemory` 记录观察、动作、失败。
9. 进入下一轮，直到成功完成或超过最大轮次。

```mermaid
flowchart TD
  U[用户目标] --> R[ReActAgentRuntime.run]
  R --> O[state.observe]
  O --> P[AgentPromptBuilder]
  P --> C[AgentChatClient]
  C --> L[LLM Provider]
  L --> X[AgentOutputParser]
  X -->|action| T[ToolRegistry.invoke]
  T --> M[AgentMemory]
  M --> R
  X -->|finish| F[返回结果]
  X -->|invalid| E[记录失败]
  E --> R
```

---

## 3. 已实现模块

### 3.1 Agent Runtime 核心

已实现文件：

- `lib/agent/ReActAgentRuntime.js`
- `lib/agent/AgentPromptBuilder.js`
- `lib/agent/AgentOutputParser.js`
- `lib/agent/AgentMemory.js`
- `lib/agent/AgentChatClient.js`
- `lib/agent/AgentTaskRegistry.js`

当前具备能力：

- 最小 ReAct 循环执行。
- 每轮自动观察页面状态。
- 按 Profile 过滤允许暴露给模型的工具。
- 对模型输出进行结构校验。
- 工具失败后按 `agent_max_retry_per_action` 重试。
- 记录执行历史并输出 Memory 摘要。
- 最大轮次失败退出。

当前返回结果结构：

```javascript
{
  success: true | false,
  message: '...',
  memory: { ... },
  lastObservation: { ... }
}
```

其中：

- 成功时返回 `success: true` 与 `message`
- 失败时返回 `success: false`
- `memory` 为摘要信息，不是完整原始上下文转储

---

### 3.2 LLM 调用层

已实现文件：

- `lib/agent/providers/OpenAICompatibleProvider.js`
- `lib/agent/providers/DeepSeekProvider.js`
- `lib/agent/providers/CustomProvider.js`
- `lib/agent/AgentChatClient.js`

当前具备能力：

- 支持 OpenAI-compatible Chat Completions 接口。
- 默认可按 `agent_brain_llm_provider` 选择 Provider。
- 已有 `deepseek` 和 `custom` 两种显式 Provider 分支。
- 其余 Provider 当前仍复用 OpenAI-compatible 基类。
- 使用 OkHttp 发起请求。
- 已处理非 2xx HTTP 返回。
- 已确保 `response.close()` 关闭。
- 支持 `mockResponse`，便于测试时不发真实请求。

当前配置来源：

- `agent_brain_llm_base_url`
- `agent_brain_llm_api_key`
- `agent_brain_llm_model`
- `agent_brain_llm_timeout`
- `agent_brain_llm_temperature`
- `agent_brain_llm_max_tokens`

---

### 3.3 输出解析

已实现文件：

- `lib/agent/AgentOutputParser.js`

当前支持：

- 裸 JSON 输出
- fenced JSON 输出
- `action` 输出
- `finish` 输出
- 非法 JSON / 畸形结构返回 `invalid`

支持格式：

```json
{
  "thought": "点击下一步",
  "action": {
    "tool": "action.tap",
    "arguments": { "x": 100, "y": 200 }
  },
  "expectation": "进入下一页"
}
```

```json
{
  "thought": "已完成",
  "finish": {
    "success": true,
    "message": "任务完成"
  }
}
```

已做校验：

- `finish.success` 必须是 boolean
- `action.tool` 必须是 string
- `action.arguments` 必须是 object

---

### 3.4 Memory 记录

已实现文件：

- `lib/agent/AgentMemory.js`

当前记录项：

- `sessionId`
- `taskId`
- `goal`
- `round`
- `status`
- `observations`
- `actions`
- `failures`

当前策略：

- 只保留最近若干条摘要：
  - 最近 5 条观察
  - 最近 10 条动作
  - 最近 5 条失败
- 用于 PromptBuilder 历史摘要与调试

---

## 4. MCP 工具层现状

已实现文件：

- `lib/mcp/ToolRegistry.js`
- `lib/mcp/ToolSchemaValidator.js`
- `lib/mcp/tools/ScreenTools.js`
- `lib/mcp/tools/AccessibilityTools.js`
- `lib/mcp/tools/OcrTools.js`
- `lib/mcp/tools/VisionTools.js`
- `lib/mcp/tools/ActionTools.js`
- `lib/mcp/tools/StateTools.js`

### 4.1 ToolRegistry

当前能力：

- 注册工具定义 `{ name, description, schema, executor }`
- 列出工具元信息
- 调用前进行参数校验
- 统一包装输出：

```javascript
{
  success: boolean,
  data: {},
  error: '',
  cost: 0
}
```

- 自动对敏感字段脱敏：
  - `apiKey`
  - `api_key`
  - `Authorization`
  - `imageBase64`

### 4.2 ToolSchemaValidator

当前支持：

- `type`
- `required`
- `properties`
- `items`
- `nullable`

适合作为轻量参数校验器。

### 4.3 已有工具列表

| 工具名 | 功能 |
|---|---|
| `screen.capture` | 截图，按需返回 base64 |
| `accessibility.find` | 基于无障碍查找控件 |
| `ocr.recognize` | OCR 识别文字及坐标 |
| `vision.recognize` | 调用视觉模型定位目标 |
| `action.tap` | 点击坐标 |
| `action.swipe` | 滑动 |
| `action.back` | 返回 |
| `action.home` | 回桌面 |
| `state.observe` | 聚合当前页面状态 |

### 4.4 工具封装特点

当前工具层已遵循：

- 不直接暴露 `UiObject`、`Rect`、`ImageWrapper` 等 AutoJS 对象
- 输出普通 JSON
- 统一通过 `ToolRegistry` 进入
- `state.observe` 可聚合：
  - 屏幕信息
  - 当前包名 / Activity
  - OCR 结果
  - 无障碍结果
  - 视觉结果

---

## 5. 入口与使用方式

已实现入口：

- `独立工具/Agent自动化助手.js`

当前行为：

1. 初始化日志与任务队列。
2. 检查无障碍权限。
3. 弹窗输入任务目标。
4. 构造 `ReActAgentRuntime`。
5. 按配置传入观察开关：
   - `agent_observe_with_ocr`
   - `agent_observe_with_accessibility`
   - `agent_observe_with_vision`
6. 执行 Runtime。
7. 仅输出执行结果摘要，不打印完整 Memory。

适合当前阶段作为调试入口和体验入口。

---

## 6. 配置与可视化页面

已实现配置项位于：

- `config.js`
- `vue_configs/js/components/configuration/AgentConfig.js`
- `vue_configs/js/routerIndex.js`
- `vue_configs/js/jsLoader.js`
- `vue_configs/js/components/Index.js`
- `vue_configs/js/configLabels.js`

当前已加入的核心配置：

### 6.1 Agent 基础配置

- `agent_enabled`
- `agent_max_rounds`
- `agent_max_retry_per_action`
- `agent_observe_with_ocr`
- `agent_observe_with_accessibility`
- `agent_observe_with_vision`
- `agent_log_detail`

### 6.2 Brain LLM 配置

- `agent_brain_llm_enabled`
- `agent_brain_llm_provider`
- `agent_brain_llm_base_url`
- `agent_brain_llm_api_key`
- `agent_brain_llm_model`
- `agent_brain_llm_timeout`
- `agent_brain_llm_temperature`
- `agent_brain_llm_max_tokens`
- `agent_brain_llm_stream`
- `agent_brain_llm_native_tool_call`

### 6.3 Vision LLM 配置

- `agent_vision_llm_enabled`
- `agent_vision_llm_provider`
- `agent_vision_llm_base_url`
- `agent_vision_llm_model`
- `agent_vision_llm_api_key`
- `agent_vision_llm_timeout`

### 6.4 敏感字段处理

当前已被加入安全字段：

- `agent_brain_llm_api_key`
- `agent_vision_llm_api_key`
- `kimi_api_key`
- `chatglm_api_key`
- `chatgml_api_key`

并且配置导出日志已做脱敏处理。

---

## 7. Profile 现状

已实现目录：

- `config_data/agent_profiles/default.json`
- `config_data/agent_profiles/magic_sea.json`
- `config_data/agent_profiles/magic_species_card.json`

当前 Profile 用途：

- 任务名称
- 默认目标描述
- 最大轮次
- 工具白名单
- Prompt 片段

当前 Runtime 已使用：

- `taskId`
- `goal`
- `maxRounds`
- `tools`

当前尚未完全落地：

- `prompts.system / success / retry` 注入 PromptBuilder
- `default.json` 优先覆盖内置默认 Profile
- Profile 驱动默认 observe 策略

---

## 8. 测试现状

已实现测试：

- `test/agent/测试Agent工具调用.js`
- `test/agent/测试Agent输出解析.js`
- `test/agent/测试ReAct循环.js`

### 8.1 工具测试

覆盖：

- 工具注册
- 参数校验失败
- 脱敏结果
- `state.observe` 安全调用

### 8.2 输出解析测试

覆盖：

- action JSON
- fenced finish JSON
- 非法 JSON
- 非法 `action.arguments`

### 8.3 ReAct 循环测试

覆盖：

- mock 工具调用
- mock 模型先 action 后 finish
- Prompt 中只暴露 allowlist 工具

当前测试定位：

- 以 Node 下的轻量逻辑验证为主
- 不依赖真实设备、真实 UI、真实 LLM

---

## 9. 当前已完成的价值

从“是否已经具备最小可用能力”看，当前实现已经达到：

1. 有独立的 ReAct Runtime，不侵入既有主流程。
2. 有统一工具调用层，可复用当前项目 AutoJS 能力。
3. 有 Brain LLM 抽象层，可接 OpenAI-compatible 服务。
4. 有任务 Profile、独立入口和可视化配置页。
5. 有基础测试，能保障最小闭环不回退。
6. 有敏感字段脱敏和日志收敛处理。

换句话说，当前代码已经不是纯设计稿，而是“可调试、可扩展、可继续补齐”的第一版实现。

---

## 10. 当前主要限制

结合当前代码与整改 Spec，仍存在以下限制：

### 10.1 配置生效范围不完整

- `agent_brain_llm_enabled` 尚未在 Provider 层彻底拦截真实请求。
- `vision.recognize` 已强制尊重 `agent_vision_llm_enabled`，并通过视觉 Provider 工厂校验 Provider 与必填参数。

### 10.2 Profile 驱动能力未完全打通

- `default.json` 未优先覆盖内置默认值。
- `profile.prompts` 尚未注入 `AgentPromptBuilder`。
- `state.observe` 仍是 Runtime 固定调用，而非完整由 Profile 策略控制。

### 10.3 异常兜底仍偏弱

- `chatClient.chat()` 抛错时 Runtime 还缺少统一兜底与失败摘要。
- 独立入口在网络错误 / 模型错误时的用户体验还可加强。

### 10.4 Provider 生态仍是最小集

- 当前仅显式实现 `DeepSeekProvider`、`CustomProvider`
- 其它 Provider 名称仍未形成独立默认配置策略

### 10.5 真机级验证还不够多

- 目前测试主要为 mock / Node 逻辑测试
- 缺少更多 AutoJS 真机场景回归脚本

---

## 11. 推荐下一步

建议后续按以下顺序推进：

### P0：把配置与运行时真正接通

- Provider 层强制尊重 `agent_brain_llm_enabled`
- 继续扩展视觉 Provider 的厂商别名与 Profile 级策略
- Runtime 兜底 LLM 异常

### P1：把 Profile 变成真正的一等入口

- `default.json` 优先加载
- `profile.prompts` 注入 PromptBuilder
- 明确 `state.observe` 与 allowlist 的关系

### P2：增强体验和可扩展性

- 增加更多 Provider 默认实现
- 增加任务级示例 Profile
- 增加真机调试脚本与回归用例

---

## 12. 关键文件清单

### Agent 核心

- `lib/agent/AgentChatClient.js`
- `lib/agent/AgentMemory.js`
- `lib/agent/AgentOutputParser.js`
- `lib/agent/AgentPromptBuilder.js`
- `lib/agent/AgentTaskRegistry.js`
- `lib/agent/ReActAgentRuntime.js`

### Provider

- `lib/agent/providers/OpenAICompatibleProvider.js`
- `lib/agent/providers/DeepSeekProvider.js`
- `lib/agent/providers/CustomProvider.js`

### MCP 工具层

- `lib/mcp/ToolRegistry.js`
- `lib/mcp/ToolSchemaValidator.js`
- `lib/mcp/tools/ScreenTools.js`
- `lib/mcp/tools/AccessibilityTools.js`
- `lib/mcp/tools/OcrTools.js`
- `lib/mcp/tools/VisionTools.js`
- `lib/mcp/tools/ActionTools.js`
- `lib/mcp/tools/StateTools.js`

### 入口 / 配置 / Profile / 测试

- `独立工具/Agent自动化助手.js`
- `vue_configs/js/components/configuration/AgentConfig.js`
- `config_data/agent_profiles/default.json`
- `config_data/agent_profiles/magic_sea.json`
- `config_data/agent_profiles/magic_species_card.json`
- `test/agent/测试Agent工具调用.js`
- `test/agent/测试Agent输出解析.js`
- `test/agent/测试ReAct循环.js`

---

## 13. 一句话结论

当前 ReAct Agent 相关功能已经完成“最小闭环 + 工具层 + 配置入口 + 测试基线”的第一版实现，具备继续演进为任务级自动化框架的基础，但在配置真实生效、Profile 完整驱动、异常兜底和 Provider 丰富度上仍有明确待补项。
