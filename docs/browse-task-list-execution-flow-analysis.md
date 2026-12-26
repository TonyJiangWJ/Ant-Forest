# browse_task_list 当前执行流程分析

## 1. Profile 总体配置

`browse_task_list` 使用 Hybrid Runtime：

- `runtime.mode = hybrid`
- `maxRounds = 80`
- 默认开启无障碍与 OCR：`observe.includeAccessibility = true`、`observe.includeOcr = true`
- 默认关闭 `state.observe` 中的视觉：`observe.includeVision = false`
- 保留 `vision.recognize` 工具，仅作为 VLM fallback

核心感知配置：

- `perception.mode = local_first`
- `perception.primary = local`
- `perception.fallback = vlm`
- 本地感知不输出 `confidence`
- VLM fallback 使用 `vlmFallbackMinConfidence`

## 2. 页面感知流程

每一轮先执行 `state.observe`，再进入本地感知流程。

流程入口：

- `lib/agent/HybridObservationBuilder.js`
- `lib/agent/LocalPagePerceptionBuilder.js`

执行顺序：

1. 调用 `state.observe` 获取页面状态。
2. 读取无障碍控件、OCR 文本、OCR 坐标、包名和 Activity。
3. 通过 `LocalPagePerceptionBuilder` 根据本地规则识别页面类型。
4. 输出本地确定性结构：`certainty`、`riskLevel`、`status`、`evidence`、`actionableElements`。
5. 生成统一 `observation.perception`。
6. 只有本地 `unknown`、`conflict`、无可执行目标、OCR/无障碍不可用等明确原因才调用 `vision.recognize`。

## 3. 本地规则判断页面

本地识别主要依赖 `config_data/agent_profiles/browse_task_list.json` 中的 `perception.localRules`。

本地感知输出重点字段：

| 字段 | 说明 |
|---|---|
| `pageType` | 页面类型 |
| `certainty` | 本地确定性：`deterministic/actionable/informational/unknown/conflict/risk` |
| `riskLevel` | 风险等级：`safe/caution/danger` |
| `status` | 机器可读状态，例如 `local_ok`、`local_unknown`、`local_no_actionable_target` |
| `evidence` | 页面判断证据 |
| `visibleElements` | 可见候选元素 |
| `actionableElements` | 可直接执行的候选元素 |
| `warnings` | 异常、冲突、信息不足等警告 |
| `decisionReason` | 页面类型判定原因，包含 `priority`、关键命中状态、命中关键词和 warnings |

本地页面类型判断优先级：

1. 非支付宝包名，并启用 `non_alipay_as_third_party` → `third_party`
2. 风险词命中且弹窗结构成立 → `popup`
3. 命中奖励关键词 → `reward_ready`
4. 命中任务入口关键词 → `task_list`
5. 命中完成关键词 → `all_done`
6. 命中内容页关键词 → `content_page`
7. 无命中 → `unknown`

风险词不会单独决定 `popup`。当任务/奖励入口与泛化风险词同时出现时，优先保留 `task_list` / `reward_ready`，并通过 `popup_risk`、`local_conflict` 和 `decisionReason` 保留排查线索。

## 4. VLM fallback 触发条件

VLM 不默认调用，只在本地无法确定或无法行动时触发。

当前 fallback reason：

| reason | 含义 |
|---|---|
| `local_unknown` | 本地无法识别页面类型 |
| `local_no_actionable_target` | 本地识别到任务/奖励页，但没有可直接执行目标 |
| `local_conflict` | 本地信号冲突，例如完成态和任务入口同时存在 |
| `accessibility_unavailable` | 无障碍文本不可用或信息不足 |
| `ocr_unavailable` | OCR 不可用 |
| `last_tool_failed` | 上次工具失败且本地无法解释 |

VLM 结果只有满足以下条件才会覆盖本地结果：

1. `vision.recognize` 调用成功。
2. VLM `confidence >= vlmFallbackMinConfidence`。
3. VLM `pageType` 不与本地 `pageType` 冲突。
4. 本地不是 `certainty=risk` 或 `riskLevel=danger`。

否则继续保留本地感知，并写入 warning，例如：

- `local_vlm_conflict`
- `vlm_fallback_low_confidence`
- `vlm_fallback_failed`

## 5. Runtime 每轮执行流程

```mermaid
flowchart TD
  A[开始一轮] --> B[state.observe]
  B --> C[LocalPagePerceptionBuilder 本地感知]
  C --> D{本地 certainty/status 是否需要 fallback}
  D -- 否 --> E[observation.perception = local]
  D -- 是 --> F[调用 vision.recognize]
  F --> G{VLM confidence 达标且不冲突}
  G -- 是 --> H[observation.perception = vlm_fallback]
  G -- 否 --> E
  E --> I[完成/风险/恢复预检]
  H --> I
  I --> J{是否需要 recovery 或 finish}
  J -- 是 --> K[执行 recovery 或结束]
  J -- 否 --> L[构造 Prompt 给 LLM]
  L --> M[LLM 输出 action 或 finish]
  M --> N[ActionGuard 校验]
  N --> O[执行工具 action]
  O --> P[记录 memory，进入下一轮]
```

Runtime 低置信恢复只适用于 `source=vlm` 或 `source=vlm_fallback` 的感知结果。本地感知通过 `certainty`、`riskLevel`、`status` 和 `warnings` 控制 fallback/recovery。

## 6. 日志排查

日志复用 `lib/prototype/LogUtils.js`，不新增日志框架。核心日志包含 `code=文件#函数`，便于定位实现。

常见日志类型：

| 类型 | 作用 |
|---|---|
| `[轮次]` | 当前 round、stage、expectedPageTypes、上次动作、恢复计数 |
| `[本地感知]` | 当前 pageType、certainty、riskLevel、status、fallback、warnings |
| `[本地感知判定]` | 本地判定原因，包含 pageType、priority、hits、keywords、warnings 和 code 定位 |
| `[LLM]` | LLM 是否启用、消息数量、响应长度 |
| `[决策]` | action/finish/invalid、tool、nextStage、parse error |
| `[Guard]` | allowed、risk、reason、tool |
| `[工具]` | tool、success、cost、error |
| `[恢复]` | recovery type、action、reason |
| `[阶段]` | from/to/reason |

本地日志不输出 `confidence`；只有 `source=vlm` 或 `source=vlm_fallback` 时才输出 VLM `confidence`。

## 7. 安全与恢复

动作执行前会经过 `HybridActionGuard`。

主要防护：

- 禁止点击支付、授权登录、安装、允许、同意协议等高风险按钮。
- 本地 `certainty=risk` 或 `riskLevel=danger` 时，只允许观察、等待或返回类动作。
- 限制重复动作和重复坐标。
- 限制点击区域不能越界。
- 只允许使用当前阶段声明的工具。

主要恢复策略：

| 场景 | 策略 |
|---|---|
| unknown page | observe、关闭弹窗、返回、重新 observe |
| popup | 关闭或返回后重新观察 |
| third_party | back_until 回到任务列表 |
| VLM low confidence | 刷新 VLM 感知后再决策 |
| local risk/danger | 返回或关闭弹窗 |
| parse error | 带错误反馈重试 |

## 8. 完成判断

当前完成条件包括：

1. 页面类型为 `all_done`。
2. `consecutiveNoTask >= maxConsecutiveNoTask`。
3. LLM 输出 `finish.success = true`，且 Runtime 校验通过。

失败条件包括：

1. 达到最大轮次。
2. 恢复次数超过限制。
3. 同一动作重复超过限制。
4. 用户取消。

## 9. 后续优化方向

1. 细化风险关键词上下文，避免 `打开` 等词误伤。
2. 对 `actionableElements` 增加排序策略：奖励优先、可点击优先、坐标完整优先。
3. OCR 不可用但无障碍证据充分时，减少 VLM fallback。
4. 完成判断结合滑动次数、到底信号和完成态文本。
5. 内容页停留判断结合倒计时、浏览完成等信号。
6. 第三方页识别增加 Activity 白名单，区分支付宝 WebView、小程序容器和真实外部 App。
