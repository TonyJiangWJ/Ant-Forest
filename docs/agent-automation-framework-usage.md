# Agent 自动化框架使用说明

日期：2026-05-18

## 1. 简介

Agent 自动化框架用于把自然语言任务转换为移动端自动化操作。它采用双模型架构：

- 大脑 LLM：负责理解目标、规划步骤、选择工具、判断是否完成。
- 视觉模型：负责屏幕图像感知，通过 `lib/agent/model/VisionClient.js` 接收显式 Settings，支持 `bigmodel`、`openai_compatible`。
- MCP 工具层：把截图、OCR、无障碍查找、点击、滑动等 AutoJS 能力封装为可调用工具。

默认入口：`独立工具/Agent自动化助手.js`。

## 2. 总体流程

```mermaid
flowchart TD
  U[用户输入自然语言目标] --> R[HybridAgentRuntime]
  R --> O[state.observe 获取页面状态]
  O --> P[BrainClient.buildPrompt 构造 Prompt]
  P --> L[Brain LLM]
  L --> X{输出类型}
  X -->|action| T[ToolRegistry 调用工具]
  T --> M[RuntimePolicy.Memory 记录动作结果]
  M --> R
  X -->|finish| F[返回执行结果]
  X -->|invalid| E[记录失败并进入下一轮]
```

## 3. 配置入口

打开可视化配置页后进入：

`高级设置` → `Agent配置`

建议先配置：

| 配置项 | 说明 | 建议 |
|---|---|---|
| `agent_settings.enabled` | 全局 Agent 开关 | 默认关闭 |
| `agent_settings.runtime.maxRounds` | 最大执行轮数 | 5-15 |
| `agent_settings.observe.ocr` | OCR 观察 | 开启 |
| `agent_settings.observe.accessibility` | 无障碍观察 | 开启 |
| `agent_settings.observe.vision` | 视觉观察 | 默认关闭 |
| `agent_settings.brain.enabled` | 大脑模型调用开关 | 配置模型后开启 |
| `agent_settings.brain` | `provider/model/apiKey/baseUrl/timeoutSeconds/providerOptions` | 配置独立大脑模型 |
| `agent_settings.vision` | `enabled/provider/model/apiKey/baseUrl/timeoutSeconds/providerOptions` | 配置独立视觉模型 |

`agent_settings` 是唯一 Agent 设置对象，不读取或迁移旧平铺键。API Key 加密持久化，Bridge 加载配置时剥离密钥；保存失败不更新内存、不发送成功广播。

## 4. 推荐配置流程

```mermaid
sequenceDiagram
  participant User as 用户
  participant UI as 可视化配置
  participant Config as config.js/config_ex.js
  participant Runtime as ReAct Runtime
  participant LLM as Brain LLM

  User->>UI: 填写 Agent 配置
  UI->>Config: 保存配置和敏感字段
  User->>Runtime: 启动独立工具并打开目标页面
  User->>Runtime: 点击悬浮按钮并输入目标
  Runtime->>Config: 重载 agent_settings 并校验
  Runtime->>LLM: 请求下一步 action/finish
  LLM-->>Runtime: 返回 JSON 指令
```

## 5. 任务 Profile

任务 Profile 位于：

```text
config_data/agent_profiles/
```

已有示例：

- `default.json`
- `browse_task_list.json`
- `magic_sea.json`
- `magic_species_card.json`

Profile 主要控制：

```json
{
  "taskId": "default",
  "name": "默认 Agent 任务",
  "goal": "根据用户输入完成移动端自动化任务",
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
  "prompts": {
    "system": "你是移动端自动化任务规划大脑。输出必须是可解析 JSON。",
    "success": "如果页面状态表明目标已完成，则输出 finish.success=true。",
    "retry": "如果动作后页面无变化，先重新观察，再更换查找方式。"
  }
}
```

## 6. 工具调用模型

```mermaid
flowchart TD
  Factory[RuntimeFactory.createRuntime] --> Runtime[HybridAgentRuntime]
  Runtime --> Observation[Observation.ObservationBuilder]
  Runtime --> Brain[BrainClient]
  Brain --> Prompt[BrainClient.buildPrompt]
  Brain --> Parse[BrainClient.parseOutput]
  Runtime --> Guard[ActionGuard]
  Guard --> Registry[ToolRegistry]
  Runtime --> Policy[RuntimePolicy]
  Runtime --> Memory[RuntimePolicy.Memory]
```

## 7. 可用工具

| 工具 | 作用 | 典型参数 |
|---|---|---|
| `state.observe` | 获取页面状态摘要 | `includeOcr`, `includeAccessibility`, `includeVision` |
| `screen.capture` | 截图 | `base64`, `errorLimit`, `captureGap` |
| `accessibility.find` | 查找控件 | `text`, `desc`, `id`, `timeout`, `all` |
| `ocr.recognize` | OCR 识别 | `region`, `regex`, `showDetail` |
| `vision.recognize` | 视觉定位 | `prompt`, `region`, `provider`, `model`, `timeout`, `apiKey`, `baseUrl` |
| `action.tap` | 点击坐标 | `x`, `y`, `randomOffset` |
| `action.swipe` | 滑动 | `start`, `end`, `duration` |
| `action.back` | 返回 | 无 |
| `action.sleep` | 等待页面加载或浏览任务停留 | `duration`, `reason`，最大 `60000ms` |
| `action.home` | 回桌面 | 无 |

## 8. LLM 输出格式

大脑 LLM 必须只输出 JSON。

执行工具：

```json
{
  "thought": "需要点击确认按钮",
  "action": {
    "tool": "action.tap",
    "arguments": {
      "x": 540,
      "y": 1280,
      "randomOffset": 8
    }
  },
  "expectation": "进入下一页或弹窗消失"
}
```

任务完成：

```json
{
  "thought": "页面已显示完成状态",
  "finish": {
    "success": true,
    "message": "任务完成"
  }
}
```

## 9. 启动方式

在 AutoJS 中运行：

```text
独立工具/Agent自动化助手.js
```

启动后不会立即弹出任务输入框。请先手动打开目标 App 或目标页面，再点击悬浮面板中的“开始任务”。

点击“开始任务”后先选择任务 Profile，再输入本次补充目标，例如：

```text
Profile: 看一看任务列表
目标: 完成当前页面所有看一看任务
```

对于 `browse_task_list`，Agent 会按 Profile 提示词执行：查找未完成浏览任务 → 进入任务页 → 使用 `action.sleep` 等待 → 返回任务列表 → 确认列表加载 → 继续查找下一个任务。

悬浮面板提供：

- `开始任务`：输入目标并在后台启动 Agent；运行中会阻止重复开始。
- `暂停任务/继续任务`：协作式暂停或恢复，正在执行的单次工具调用不会被强行打断。
- `退出脚本`：请求取消当前任务并退出脚本。

框架会进入：观察页面 → 请求大脑 LLM → 调用工具 → 再观察 → 判断完成 的循环。

## 10. 调试建议

1. 先关闭 `agent_settings.observe.vision`，优先使用无障碍和 OCR。
2. 先用小任务验证，例如“点击页面上的返回按钮”。
3. 大脑模型必须输出 JSON，否则 Runtime 会记录失败并进入下一轮。
4. 视觉识别成本较高，只有无障碍和 OCR 不足时再开启。
5. 如果任务反复失败，优先检查 Profile 的工具白名单和 prompt。

## 11. 安全与日志

框架已按设计避免以下内容直接暴露：

- `agent_settings.brain.apiKey`
- `agent_settings.vision.apiKey`
- `Authorization`
- `imageBase64`

独立入口只输出最终摘要，不打印完整 `memory`。

## 12. 推荐执行路径

```mermaid
flowchart LR
  A[配置 Brain LLM] --> B[运行测试脚本]
  B --> C[运行独立工具]
  C --> D{任务成功?}
  D -->|是| E[固化 Profile]
  D -->|否| F[查看失败摘要]
  F --> G[调整 prompt / tools / maxRounds]
  G --> C
```

## 13. 验证命令

通过隔离 runner 执行白名单用例，不直接启动设备入口。完整回归应同时检查边界统计 `network/device=0 forbidden=0`，不能把静态语法通过当作真机验证。

```bash
node test/agent/historyClosureRegression.js --all
```

仅验证工厂：

```bash
node test/agent/historyClosureRegression.js test/agent/测试AgentRuntimeFactory.js
```
