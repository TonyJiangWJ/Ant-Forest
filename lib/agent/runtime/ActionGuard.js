// 动作授权的纯判定入口：校验任务与阶段工具、风险页面及坐标，不执行设备动作。
function HybridActionGuard (options) {
  options = options || {}
  this.defaultScreen = options.defaultScreen || { width: 1080, height: 2400 }
}

function denied (risk, reason, suggestion, diagnostics) {
  let result = { allowed: false, risk: risk, reason: reason, recoverySuggestion: suggestion || '' }
  if (diagnostics) result.diagnostics = diagnostics
  return result
}

function allowed () {
  return { allowed: true, risk: '', reason: '', recoverySuggestion: '' }
}

function sameCoordinate (action, previous) {
  if (!action || !previous || action.tool !== previous.tool || action.tool !== 'action.tap') return false
  let args = action.arguments || {}
  let prevArgs = previous.arguments || {}
  return Number(args.x) === Number(prevArgs.x) && Number(args.y) === Number(prevArgs.y)
}

function containsForbiddenText (action, forbidden) {
  forbidden = Array.isArray(forbidden) ? forbidden : []
  let argsText = JSON.stringify(action && action.arguments || {})
  for (let i = 0; i < forbidden.length; i++) {
    let text = String(forbidden[i] || '')
    let keywords = text.match(/[\u4e00-\u9fa5A-Za-z0-9_]+/g) || []
    for (let j = 0; j < keywords.length; j++) {
      if (keywords[j].length >= 2 && argsText.indexOf(keywords[j]) >= 0) return keywords[j]
    }
  }
  return ''
}

function getTapBounds (context, screen) {
  let guardrails = context.guardrails || {}
  let tapBounds = guardrails.tapBounds || {}
  return {
    minX: typeof tapBounds.minX === 'number' ? tapBounds.minX : 0,
    minY: typeof tapBounds.minY === 'number' ? tapBounds.minY : 0,
    maxX: typeof tapBounds.maxX === 'number' ? tapBounds.maxX : screen.width,
    maxY: typeof tapBounds.maxY === 'number' ? tapBounds.maxY : screen.height
  }
}

function appendRiskyAllowedTools (target, tools) {
  tools = Array.isArray(tools) ? tools : []
  tools.forEach(function (tool) {
    if (target.indexOf(tool) < 0) target.push(tool)
  })
}

function getRiskyPageAllowedTools (context) {
  let allowedTools = ['action.back', 'action.back_until', 'action.sleep', 'state.observe', 'vision.recognize']
  let profileGuardrails = context.profile && context.profile.guardrails || {}
  appendRiskyAllowedTools(allowedTools, profileGuardrails.riskyPageAllowedTools)
  appendRiskyAllowedTools(allowedTools, profileGuardrails.riskyPageRecoveryTools)
  let reopenTool = context.profile && context.profile.recovery && context.profile.recovery.reopenTaskList && context.profile.recovery.reopenTaskList.tool
  if (reopenTool) appendRiskyAllowedTools(allowedTools, [reopenTool])
  return allowedTools
}

HybridActionGuard.prototype.validate = function (action, context) {
  context = context || {}
  if (!action || !action.tool) return denied('invalid_action', '缺少 action.tool')
  let profileTools = context.profile && context.profile.tools ? context.profile.tools : []
  if (profileTools.indexOf(action.tool) === -1) return denied('tool_not_authorized', '工具未授权：' + action.tool)
  let stage = context.stage || {}
  if (stage.allowedTools && stage.allowedTools.indexOf(action.tool) === -1) return denied('stage_tool_denied', '当前阶段 ' + (stage.id || '') + ' 不允许 ' + action.tool)
  let args = action.arguments || {}
  let perception = context.perception || {}
  let riskyPage = perception.pageType === 'popup' || perception.pageType === 'third_party' || perception.certainty === 'risk' || perception.riskLevel === 'danger'
  // 风险页面的恢复白名单只收窄执行范围，不绕过前面的任务与阶段授权。
  if (riskyPage && getRiskyPageAllowedTools(context).indexOf(action.tool) === -1) return denied('risky_page_action_denied', '高风险页面只允许观察、识别、等待、返回或 Profile 授权的恢复工具')
  let forbiddenHit = containsForbiddenText(action, context.guardrails && context.guardrails.forbidden)
  if (forbiddenHit) return denied('forbidden_action', '动作参数命中禁止关键词：' + forbiddenHit)
  if (action.tool === 'action.tap') {
    let screen = context.screen || this.defaultScreen
    let tapBounds = getTapBounds(context, screen)
    let x = Number(args.x)
    let y = Number(args.y)
    if (!(x >= tapBounds.minX && y >= tapBounds.minY && x <= tapBounds.maxX && y <= tapBounds.maxY)) return denied('coordinate_out_of_bounds', '点击坐标超出允许范围', '', {
      actionTool: action.tool,
      arguments: args,
      x: x,
      y: y,
      tapBounds: tapBounds,
      screen: screen
    })
    let memoryActions = context.memorySummary && context.memorySummary.actions ? context.memorySummary.actions : []
    let maxRepeats = context.guardrails &&
      (context.guardrails.maxSameCoordinateRepeats || context.guardrails.maxSameActionRepeats)
      ? (context.guardrails.maxSameCoordinateRepeats || context.guardrails.maxSameActionRepeats)
      : 2
    let repeatCount = 0
    for (let i = memoryActions.length - 1; i >= 0; i--) {
      if (sameCoordinate(action, memoryActions[i].action)) repeatCount++
      else break
    }
    if (repeatCount >= maxRepeats) return denied('same_coordinate_repeated', '连续重复点击同一坐标')
  }
  return allowed()
}

module.exports = HybridActionGuard
