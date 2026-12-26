let normalizeVlm = require('../../lib/agent/perception/Observation.js').normalizeVlm

function assertTrue (condition, message) {
  if (!condition) throw new Error(message)
}

let jsonTextResult = normalizeVlm({
  success: true,
  data: {
    text: '{"pageType":"task_list","confidence":0.8,"visibleElements":[{"type":"button","text":"去完成","center":[100,200]}]}'
  }
})
assertTrue(jsonTextResult.success === true, 'JSON 文本应规范化成功')
assertTrue(jsonTextResult.pageType === 'task_list', '应解析 pageType')
assertTrue(jsonTextResult.visibleElements.length === 1, '应保留 visibleElements')

let coordinateResult = normalizeVlm({
  success: true,
  data: { coordinate: { x: 11, y: 22 }, content: '坐标结果' }
})
assertTrue(coordinateResult.success === true, '坐标结果应成功')
assertTrue(coordinateResult.visibleElements[0].center[0] === 11, '坐标应转为 visibleElements.center')

let textOnlyResult = normalizeVlm({
  success: false,
  error: '未识别到坐标',
  data: { rawText: '页面显示全部完成' }
})
assertTrue(textOnlyResult.rawText === '页面显示全部完成', '无坐标但有文本应透传 rawText')
assertTrue(textOnlyResult.warnings.indexOf('tool_failed') >= 0, '工具失败应记录 warning')

let parseFailedResult = normalizeVlm({ success: true, data: { text: '{bad json', confidence: 0.7, status: 'parse_failed', parseError: 'Unexpected token' } })
assertTrue(!!parseFailedResult.parseError, 'JSON 解析失败应记录 parseError')
assertTrue(parseFailedResult.rawText === '{bad json', '解析失败应保留 rawText')
assertTrue(parseFailedResult.status === 'parse_failed', '解析失败应保留 status')
assertTrue(parseFailedResult.success === true, '有 rawText 的 parse_failed 不应等同工具失败')

let apiFailedResult = normalizeVlm({ success: false, error: 'api failed', data: { status: 'api_failed', error: 'api failed' } })
assertTrue(apiFailedResult.success === false, 'api_failed 应规范化为失败')
assertTrue(apiFailedResult.status === 'api_failed', 'api_failed 应保留 status')

let noSignalResult = normalizeVlm({ success: false, data: { status: 'no_signal' } })
assertTrue(noSignalResult.success === false, 'no_signal 应规范化为失败')
assertTrue(noSignalResult.status === 'no_signal', 'no_signal 应保留 status')

let missingConfidenceResult = normalizeVlm({ success: true, data: { parsed: { pageType: 'unknown' } } })
assertTrue(missingConfidenceResult.warnings.indexOf('missing_confidence') >= 0, '缺少 confidence 应 warning')

console.log('VlmPerceptionAdapter 测试通过')
