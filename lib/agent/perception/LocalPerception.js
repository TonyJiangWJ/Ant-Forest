// 将传入的控件与 OCR 快照转换为页面语义，不主动读屏、请求模型或执行设备动作。
function LocalPagePerceptionBuilder () {}

function safeArray (value) {
  return Array.isArray(value) ? value : []
}

function normalizeText (value) {
  if (typeof value === 'undefined' || value === null) return ''
  return String(value)
}

function textOfWidget (widget) {
  widget = widget || {}
  return [widget.text, widget.desc, widget.id].map(normalizeText).filter(function (text) {
    return text.length > 0
  }).join(' ')
}

function boundsCenter (bounds) {
  if (!bounds) return null
  if (typeof bounds.centerX === 'number' && typeof bounds.centerY === 'number') return [bounds.centerX, bounds.centerY]
  if (typeof bounds.left === 'number' && typeof bounds.top === 'number' && typeof bounds.right === 'number' && typeof bounds.bottom === 'number') {
    return [Math.floor((bounds.left + bounds.right) / 2), Math.floor((bounds.top + bounds.bottom) / 2)]
  }
  return null
}

function extractWidgets (observeData) {
  observeData = observeData || {}
  let accessibility = observeData.accessibility || {}
  let widgets = []
  let snapshotWidgets = accessibility.snapshot && accessibility.snapshot.widgets
  let findWidgets = accessibility.find && accessibility.find.widgets
  safeArray(snapshotWidgets).forEach(function (widget) {
    widgets.push(widget)
  })
  safeArray(findWidgets).forEach(function (widget) {
    widgets.push(widget)
  })
  return widgets
}

function extractOcrItems (observeData) {
  observeData = observeData || {}
  let ocr = observeData.ocr || {}
  let results = safeArray(ocr.results)
  let items = []
  results.forEach(function (item) {
    if (typeof item === 'string') items.push({ text: item, bounds: null })
    else if (item) items.push({ text: normalizeText(item.text || item.label || item.content || item.rawText), bounds: item.bounds || null })
  })
  if (ocr.text) items.push({ text: normalizeText(ocr.text), bounds: ocr.bounds || null })
  if (ocr.rawText) items.push({ text: normalizeText(ocr.rawText), bounds: ocr.bounds || null })
  return items.filter(function (item) {
    return item.text.length > 0
  })
}

function containsAny (text, keywords) {
  text = normalizeText(text)
  keywords = safeArray(keywords)
  for (let i = 0; i < keywords.length; i++) {
    let keyword = normalizeText(keywords[i])
    if (keyword && text.indexOf(keyword) >= 0) return keyword
  }
  return ''
}

function collectMatchedKeywords (text, keywords) {
  text = normalizeText(text)
  keywords = safeArray(keywords)
  let matched = []
  for (let i = 0; i < keywords.length; i++) {
    let keyword = normalizeText(keywords[i])
    if (keyword && text.indexOf(keyword) >= 0 && matched.indexOf(keyword) < 0) matched.push(keyword)
  }
  return matched
}

function normalizeTaskTitle (value) {
  return normalizeText(value).replace(/\s+/g, ' ').trim()
}

function hasExactTaskEntryToRight (widgets, widget, rules) {
  if (!widget || !hasUsableBounds(widget.bounds)) return false
  let entryCenterY = getBoundsCenterY(widget.bounds)
  for (let i = 0; i < widgets.length; i++) {
    let other = widgets[i]
    if (!other || other === widget || !hasUsableBounds(other.bounds)) continue
    let otherText = normalizeTaskTitle(textOfWidget(other))
    if (!otherText || !isExactKeywordText(otherText, rules.taskEntryKeywords)) continue
    if (other.bounds.left <= widget.bounds.left) continue
    if (overlapsVertically(widget.bounds, other.bounds) || Math.abs(getBoundsCenterY(other.bounds) - entryCenterY) <= 60) {
      return true
    }
  }
  return false
}

function isTaskEntryWidgetCandidate (widgets, widget, text, rules) {
  let normalized = normalizeTaskTitle(text)
  if (!normalized) return false
  if (isExactKeywordText(normalized, rules.taskEntryKeywords)) return true
  if (widget.clickable !== true) return false
  if (hasExactTaskEntryToRight(widgets, widget, rules)) return false
  return true
}

function isExactKeywordText (text, keywords) {
  text = normalizeTaskTitle(text)
  keywords = safeArray(keywords)
  for (let localTaskTitleKeywordIndex = 0; localTaskTitleKeywordIndex < keywords.length; localTaskTitleKeywordIndex++) {
    if (text === normalizeTaskTitle(keywords[localTaskTitleKeywordIndex])) return true
  }
  return false
}

function isTaskTitleCandidate (text, rules) {
  text = normalizeTaskTitle(text)
  if (text.length < 2 || text.length > 60) return false
  if (isExactKeywordText(text, rules.taskEntryKeywords)) return false
  if (containsAny(text, rules.rewardKeywords)) return false
  if (containsAny(text, rules.doneKeywords)) return false
  if (containsAny(text, rules.taskListAnchorKeywords)) return false
  return true
}

function parseTaskProgress (text) {
  text = normalizeTaskTitle(text)
  if (!text) return null
  let match = text.match(/[（(]\s*(\d+)\s*\/\s*(\d+)\s*[)）]/)
  if (!match) return null
  let current = parseInt(match[1], 10)
  let total = parseInt(match[2], 10)
  if (!isFinite(current) || !isFinite(total) || total <= 1 || current < 0 || current > total) return null
  return { current: current, total: total }
}

function isSubtitleDescriptionText (text) {
  text = normalizeTaskTitle(text)
  if (!text) return true
  if (/^(随机获得|可随机获得|可得|完成后|逛\d+s可获得|逛一逛随机获得|完成答题可获得)/.test(text)) return true
  if (/^[（(]\s*\d+\s*\/\s*\d+\s*[)）]$/.test(text)) return true
  return false
}

function findPreviousTaskTitle (widgets, index, rules) {
  let fallback = ''
  for (let localTaskTitleIndex = index - 1; localTaskTitleIndex >= 0 && index - localTaskTitleIndex <= 6; localTaskTitleIndex--) {
    let widget = widgets[localTaskTitleIndex]
    let localTaskTitleText = normalizeTaskTitle(textOfWidget(widget))
    if (!localTaskTitleText) continue
    if (localTaskTitleText === '任务图标') break
    if (!isTaskTitleCandidate(localTaskTitleText, rules)) {
      if (isExactKeywordText(localTaskTitleText, rules.taskEntryKeywords)) break
      continue
    }
    if (!isSubtitleDescriptionText(localTaskTitleText)) return localTaskTitleText
    if (!fallback) fallback = localTaskTitleText
  }
  return fallback
}

function findNearbyTaskProgress (widgets, index, ocrItems, element) {
  let progress = parseTaskProgress(element && element.taskTitle)
  if (progress) return progress
  if (Array.isArray(widgets) && index >= 0) {
    for (let i = index - 1; i >= 0 && index - i <= 5; i--) {
      let text = normalizeTaskTitle(textOfWidget(widgets[i]))
      if (!text) continue
      if (text === '任务图标') break
      progress = parseTaskProgress(text)
      if (progress) return progress
    }
  }
  let entryBounds = element && element.bounds || null
  if (hasUsableBounds(entryBounds)) {
    let entryCenterY = getBoundsCenterY(entryBounds)
    let allowedY = Math.max(120, getBoundsHeight(entryBounds) + 60)
    let items = safeArray(ocrItems)
    for (let j = 0; j < items.length; j++) {
      let item = items[j]
      if (!item || !hasUsableBounds(item.bounds)) continue
      if (item.bounds.left >= entryBounds.left) continue
      if (Math.abs(getBoundsCenterY(item.bounds) - entryCenterY) > allowedY) continue
      progress = parseTaskProgress(item.text)
      if (progress) return progress
    }
  }
  return null
}

function hasUsableBounds (bounds) {
  return bounds && typeof bounds.left === 'number' && typeof bounds.top === 'number' && typeof bounds.right === 'number' && typeof bounds.bottom === 'number'
}

function getBoundsCenterY (bounds) {
  return hasUsableBounds(bounds) ? Math.floor((bounds.top + bounds.bottom) / 2) : 0
}

function getBoundsHeight (bounds) {
  return hasUsableBounds(bounds) ? Math.max(1, bounds.bottom - bounds.top) : 1
}

function overlapsVertically (firstBounds, secondBounds) {
  if (!hasUsableBounds(firstBounds) || !hasUsableBounds(secondBounds)) return false
  return Math.min(firstBounds.bottom, secondBounds.bottom) >= Math.max(firstBounds.top, secondBounds.top)
}

function isWeakOcrTitleNoise (text) {
  text = normalizeTaskTitle(text)
  if (!text) return true
  if (/^[\d\s.：:秒分]+$/.test(text)) return true
  if (/^\d+\s*(g|G|kg|KG|克|千克|秒|分|分钟)?$/.test(text)) return true
  return false
}

function isNearbyOcrTitleItem (item, entryBounds, rules) {
  if (!item || !hasUsableBounds(item.bounds) || !hasUsableBounds(entryBounds)) return false
  let localOcrTitleText = normalizeTaskTitle(item.text)
  if (!isTaskTitleCandidate(localOcrTitleText, rules)) return false
  if (isWeakOcrTitleNoise(localOcrTitleText)) return false
  if (item.bounds.left >= entryBounds.left) return false
  if (item.bounds.right > entryBounds.left + 20) return false
  let localOcrTitleCenterY = getBoundsCenterY(item.bounds)
  let localEntryCenterY = getBoundsCenterY(entryBounds)
  let localAllowedYDistance = Math.max(120, getBoundsHeight(entryBounds) + 50)
  return overlapsVertically(item.bounds, entryBounds) || Math.abs(localOcrTitleCenterY - localEntryCenterY) <= localAllowedYDistance
}

function mergeOcrTitleRow (rowItems) {
  rowItems = safeArray(rowItems).slice(0).sort(function (firstItem, secondItem) {
    return firstItem.bounds.left - secondItem.bounds.left
  })
  let localTexts = []
  let localBounds = null
  rowItems.forEach(function (item) {
    let localText = normalizeTaskTitle(item.text)
    if (!localText) return
    localTexts.push(localText)
    if (!localBounds) {
      localBounds = { left: item.bounds.left, top: item.bounds.top, right: item.bounds.right, bottom: item.bounds.bottom }
    } else {
      localBounds.left = Math.min(localBounds.left, item.bounds.left)
      localBounds.top = Math.min(localBounds.top, item.bounds.top)
      localBounds.right = Math.max(localBounds.right, item.bounds.right)
      localBounds.bottom = Math.max(localBounds.bottom, item.bounds.bottom)
    }
  })
  return { text: normalizeTaskTitle(localTexts.join('')), bounds: localBounds }
}

function findNearbyOcrTaskTitle (ocrItems, element, rules) {
  element = element || {}
  let entryBounds = element.bounds || null
  if (!hasUsableBounds(entryBounds)) return null
  let candidates = []
  safeArray(ocrItems).forEach(function (item) {
    if (isNearbyOcrTitleItem(item, entryBounds, rules)) candidates.push(item)
  })
  if (candidates.length === 0) return null
  let rows = []
  candidates.sort(function (firstItem, secondItem) {
    return getBoundsCenterY(firstItem.bounds) - getBoundsCenterY(secondItem.bounds)
  }).forEach(function (item) {
    let localItemCenterY = getBoundsCenterY(item.bounds)
    let matchedRow = null
    for (let localRowIndex = 0; localRowIndex < rows.length; localRowIndex++) {
      if (Math.abs(rows[localRowIndex].centerY - localItemCenterY) <= 28) {
        matchedRow = rows[localRowIndex]
        break
      }
    }
    if (!matchedRow) {
      matchedRow = { centerY: localItemCenterY, items: [] }
      rows.push(matchedRow)
    }
    matchedRow.items.push(item)
  })
  let localEntryCenterY = getBoundsCenterY(entryBounds)
  let bestTitle = null
  rows.forEach(function (row) {
    let merged = mergeOcrTitleRow(row.items)
    if (!isTaskTitleCandidate(merged.text, rules) || isWeakOcrTitleNoise(merged.text)) return
    let subtitlePenalty = isSubtitleDescriptionText(merged.text) ? 500000 : 0
    let rowScore = subtitlePenalty + Math.abs(row.centerY - localEntryCenterY) * 1000 - merged.text.length
    if (!bestTitle || rowScore < bestTitle.score) bestTitle = { text: merged.text, bounds: merged.bounds, score: rowScore }
  })
  return bestTitle
}

function attachTaskTitleFromAccessibility (element, widgets, index, rules) {
  let localTaskTitle = findPreviousTaskTitle(widgets, index, rules)
  if (localTaskTitle) {
    element.taskTitle = localTaskTitle
    element.taskKey = normalizeTaskTitle(localTaskTitle)
    element.taskTitleSource = 'accessibility_previous'
  }
  return element
}

function buildWeakTaskKey (element) {
  let localCenter = element && element.center || null
  if (!Array.isArray(localCenter) || localCenter.length < 2) return ''
  let localRowKey = Math.floor(Number(localCenter[1]) / 80)
  return [element.source || 'unknown', normalizeTaskTitle(element.text || ''), localRowKey].join(':')
}

function attachWeakTaskKey (element) {
  if (element.taskKey || element.weakTaskKey) return element
  let localWeakTaskKey = buildWeakTaskKey(element)
  if (localWeakTaskKey) {
    element.weakTaskKey = localWeakTaskKey
    element.taskTitleSource = 'weak_fallback'
  }
  return element
}

function markIgnoredTaskTitle (element, rules) {
  if (!element || element.ignored === true || element.type === 'reward_button') return element
  let localTaskTitle = normalizeTaskTitle(element.taskTitle || element.taskKey || '')
  let localBlacklistKeyword = containsAny(localTaskTitle, rules.taskTitleBlacklistKeywords)
  if (localBlacklistKeyword) {
    element.ignored = true
    element.ignoreReason = 'task_title_blacklist'
    element.blacklistKeyword = localBlacklistKeyword
  }
  return element
}

function attachTaskTitle (element, widgets, index, rules, ocrItems) {
  let nearbyOcrTitle = findNearbyOcrTaskTitle(ocrItems, element, rules)
  let accessibilityTitle = Array.isArray(widgets) && index >= 0 ? findPreviousTaskTitle(widgets, index, rules) : ''
  if (nearbyOcrTitle && nearbyOcrTitle.text) {
    let useAccessibility = accessibilityTitle && (
      containsAny(accessibilityTitle, rules.taskTitleBlacklistKeywords) ||
      (accessibilityTitle.length > nearbyOcrTitle.text.length && accessibilityTitle.indexOf(nearbyOcrTitle.text) >= 0)
    )
    if (useAccessibility) {
      element.taskTitle = accessibilityTitle
      element.taskKey = normalizeTaskTitle(accessibilityTitle)
      element.taskTitleSource = 'accessibility_previous'
    } else {
      element.taskTitle = nearbyOcrTitle.text
      element.taskKey = normalizeTaskTitle(nearbyOcrTitle.text)
      element.taskTitleSource = 'ocr_nearby'
      element.taskTitleBounds = nearbyOcrTitle.bounds || null
    }
  } else {
    attachTaskTitleFromAccessibility(element, widgets, index, rules)
  }
  let progress = findNearbyTaskProgress(widgets, index, ocrItems, element)
  if (progress) {
    element.taskProgress = progress
    if (element.taskKey) {
      let stripped = normalizeTaskTitle(element.taskKey.replace(/[（(]\s*\d+\s*\/\s*\d+\s*[)）]/g, ''))
      if (stripped) element.taskKey = stripped
    }
  }
  markIgnoredTaskTitle(element, rules)
  return attachWeakTaskKey(element)
}

function compactTaskEntries (visibleElements) {
  return safeArray(visibleElements).filter(function (element) {
    return element && element.type === 'task_entry'
  }).map(function (element) {
    return {
      text: element.text || '',
      taskTitle: element.taskTitle || '',
      taskKey: element.taskKey || '',
      weakTaskKey: element.weakTaskKey || '',
      taskTitleSource: element.taskTitleSource || '',
      ignored: element.ignored === true,
      ignoreReason: element.ignoreReason || '',
      blacklistKeyword: element.blacklistKeyword || '',
      source: element.source || ''
    }
  })
}

function pushUniqueKeyword (matchedKeywords, field, keyword) {
  if (!keyword) return
  if (!matchedKeywords[field]) matchedKeywords[field] = []
  if (matchedKeywords[field].indexOf(keyword) < 0) matchedKeywords[field].push(keyword)
}

function isExplicitPopupPhrase (keyword) {
  keyword = normalizeText(keyword)
  if (!keyword) return false
  return keyword.indexOf('授权登录') >= 0 || keyword.indexOf('确认授权') >= 0 || keyword.indexOf('同意协议') >= 0 || keyword.indexOf('打开外部应用') >= 0 || keyword.indexOf('打开第三方应用') >= 0
}

function isOnlyWeakPaymentRisk (matchedKeywords) {
  let popupRiskKeywords = matchedKeywords && matchedKeywords.popupRiskKeywords || []
  return popupRiskKeywords.length === 1 && popupRiskKeywords[0] === '支付'
}

function pushUniqueWarning (warnings, warning) {
  if (warnings.indexOf(warning) < 0) warnings.push(warning)
}

function pushEvidence (evidence, item) {
  evidence.push(item)
}

function createKeywordEvidence (type, source, field, keyword, text, pageType) {
  return {
    type: type || 'keyword',
    source: source || 'accessibility',
    field: field || '',
    keyword: keyword || '',
    text: text || '',
    pageType: pageType || ''
  }
}

function createElement (type, text, widget, source, riskLevel) {
  widget = widget || {}
  let center = boundsCenter(widget.bounds)
  let actionability = riskLevel === 'danger' ? 'unsafe' : (center ? 'direct' : 'indirect')
  return {
    type: type,
    text: text || textOfWidget(widget),
    bounds: widget.bounds || null,
    center: center,
    source: source || 'accessibility',
    clickable: widget.clickable === true,
    actionability: actionability,
    riskLevel: riskLevel || 'safe'
  }
}

function getRules (profile) {
  let perception = profile && profile.perception || {}
  let rules = perception.localRules || {}
  return {
    rewardKeywords: safeArray(rules.rewardKeywords),
    taskEntryKeywords: safeArray(rules.taskEntryKeywords),
    doneKeywords: safeArray(rules.doneKeywords),
    contentKeywords: safeArray(rules.contentKeywords),
    popupRiskKeywords: safeArray(rules.popupRiskKeywords),
    safeCloseKeywords: safeArray(rules.safeCloseKeywords),
    taskListAnchorKeywords: safeArray(rules.taskListAnchorKeywords),
    taskListAnchorMatchMode: rules.taskListAnchorMatchMode || 'all',
    taskTitleBlacklistKeywords: safeArray(rules.taskTitleBlacklistKeywords),
    thirdPartyPackagePolicy: rules.thirdPartyPackagePolicy || ''
  }
}

function isAlipayPackage (packageName) {
  packageName = normalizeText(packageName)
  return packageName.length > 0 && (packageName.indexOf('Alipay') >= 0 || packageName.indexOf('alipay') >= 0 || packageName.indexOf('eg.android') >= 0)
}

function getLocalPerceptionLogger () {
  try {
    if (typeof runtime === 'undefined' || typeof importClass === 'undefined') return {}
    let localPerceptionSingletonRequire = require('../../SingletonRequirer.js')(runtime, global)
    return localPerceptionSingletonRequire('LogUtils') || {}
  } catch (e) {
    // 日志能力不可用不改变基于快照的判定结果。
    return {}
  }
}

function debugLocalDecision (logger, reason) {
  try {
    if (logger && typeof logger.debugInfo === 'function') {
      logger.debugInfo(['[本地感知判定] pageType={} priority={} pkg={} activity={} alipay={} hits={} keywords={} warnings={} evidence={} code={}',
        reason.pageType || '',
        reason.priority || '',
        reason.packageName || '',
        reason.activity || '',
        reason.alipayPackage === true,
        JSON.stringify(reason.hits || {}),
        JSON.stringify(reason.matchedKeywords || {}),
        safeArray(reason.warnings).join(','),
        JSON.stringify(reason.evidenceSummary || []),
        'lib/agent/LocalPagePerceptionBuilder.js#build'
      ])
    }
  } catch (e) {}
}

function collectActionableElements (visibleElements) {
  return safeArray(visibleElements).filter(function (element) {
    return element && element.actionability === 'direct' && element.riskLevel !== 'danger' && element.ignored !== true
  })
}

function hasDirectElement (visibleElements, types) {
  types = safeArray(types)
  return safeArray(visibleElements).some(function (element) {
    return element && types.indexOf(element.type) >= 0 && element.actionability === 'direct' && element.riskLevel !== 'danger' && (element.clickable === true || element.source === 'ocr')
  })
}

function createPackageConflictEvidence (packageName, pageType) {
  return {
    type: 'package_conflict',
    source: 'state.observe',
    field: 'packageName',
    keyword: packageName || '',
    text: packageName || '',
    pageType: pageType || '',
    note: 'package_not_confirmed_as_alipay'
  }
}

function createTaskListAnchorEvidence (type, source, keyword, text, pageType) {
  return {
    type: type || 'task_list_anchor',
    source: source || 'local',
    field: 'taskListAnchorKeywords',
    keyword: keyword || '',
    text: text || '',
    pageType: pageType || 'task_list'
  }
}

function compactEvidenceSummary (evidence) {
  return safeArray(evidence).slice(0, 6).map(function (item) {
    item = item || {}
    return {
      type: item.type || '',
      source: item.source || '',
      field: item.field || '',
      keyword: item.keyword || '',
      pageType: item.pageType || ''
    }
  })
}

function hasActionTargetPageType (pageType) {
  return pageType === 'task_list' || pageType === 'reward_ready'
}

function inferLocalState (pageType, visibleElements, warnings) {
  let directElements = collectActionableElements(visibleElements)
  let certainty = 'unknown'
  let riskLevel = 'safe'
  let status = pageType === 'unknown' ? 'local_unknown' : 'local_ok'

  if (pageType === 'popup' || pageType === 'third_party') {
    certainty = 'risk'
    riskLevel = 'danger'
    status = 'local_risk'
  } else if (warnings.indexOf('local_conflict') >= 0) {
    certainty = 'conflict'
    riskLevel = 'caution'
    status = 'local_conflict'
  } else if (pageType === 'unknown') {
    certainty = 'unknown'
    status = 'local_unknown'
  } else if (hasActionTargetPageType(pageType)) {
    if (directElements.length > 0) {
      certainty = 'actionable'
      status = 'local_ok'
    } else {
      certainty = 'informational'
      status = 'local_no_actionable_target'
      pushUniqueWarning(warnings, 'local_no_actionable_target')
    }
  } else if (pageType === 'all_done' || pageType === 'content_page') {
    certainty = 'deterministic'
  } else {
    certainty = 'informational'
  }
  return { certainty: certainty, riskLevel: riskLevel, status: status, actionableElements: directElements }
}

LocalPagePerceptionBuilder.prototype.build = function (profile, observeResult) {
  profile = profile || {}
  observeResult = observeResult || {}
  let observeData = observeResult.data || observeResult
  let rules = getRules(profile)
  let widgets = extractWidgets(observeData)
  let ocrItems = extractOcrItems(observeData)
  let rawParts = []
  let visibleElements = []
  let warnings = []
  let evidence = []
  let rewardHit = false
  let taskHit = false
  let doneHit = false
  let contentHit = false
  let riskKeywordHit = false
  let weakPaymentRiskHit = false
  let safeCloseHit = false
  let explicitPopupPhraseHit = false
  let taskListAnchorHit = false
  let matchedKeywords = {}

  widgets.forEach(function (widget, index) {
    let text = textOfWidget(widget)
    if (!text) return
    rawParts.push(text)
    collectMatchedKeywords(text, rules.taskListAnchorKeywords).forEach(function (keyword) {
      pushUniqueKeyword(matchedKeywords, 'taskListAnchorKeywords', keyword)
      pushEvidence(evidence, createTaskListAnchorEvidence('task_list_anchor', 'accessibility', keyword, text, 'task_list'))
    })
    let popupKeyword = containsAny(text, rules.popupRiskKeywords)
    if (popupKeyword) {
      riskKeywordHit = true
      if (popupKeyword === '支付' && !isExplicitPopupPhrase(text)) weakPaymentRiskHit = true
      if (isExplicitPopupPhrase(popupKeyword) || isExplicitPopupPhrase(text)) explicitPopupPhraseHit = true
      pushUniqueKeyword(matchedKeywords, 'popupRiskKeywords', popupKeyword)
      pushUniqueWarning(warnings, 'popup_risk')
      pushEvidence(evidence, createKeywordEvidence('risk_keyword', 'accessibility', 'popupRiskKeywords', popupKeyword, text, 'popup'))
    }
    let safeCloseKeyword = containsAny(text, rules.safeCloseKeywords)
    if (safeCloseKeyword) {
      safeCloseHit = true
      pushUniqueKeyword(matchedKeywords, 'safeCloseKeywords', safeCloseKeyword)
      pushEvidence(evidence, createKeywordEvidence('keyword', 'accessibility', 'safeCloseKeywords', safeCloseKeyword, text, 'popup'))
    }
    let rewardKeyword = containsAny(text, rules.rewardKeywords)
    if (rewardKeyword) {
      rewardHit = true
      pushUniqueKeyword(matchedKeywords, 'rewardKeywords', rewardKeyword)
      visibleElements.push(attachTaskTitle(createElement('reward_button', text, widget, 'accessibility', 'safe'), widgets, index, rules, ocrItems))
      pushEvidence(evidence, createKeywordEvidence('keyword', 'accessibility', 'rewardKeywords', rewardKeyword, text, 'reward_ready'))
      return
    }
    let taskKeyword = containsAny(text, rules.taskEntryKeywords)
    if (taskKeyword && isTaskEntryWidgetCandidate(widgets, widget, text, rules)) {
      taskHit = true
      pushUniqueKeyword(matchedKeywords, 'taskEntryKeywords', taskKeyword)
      visibleElements.push(attachTaskTitle(createElement('task_entry', text, widget, 'accessibility', 'safe'), widgets, index, rules, ocrItems))
      pushEvidence(evidence, createKeywordEvidence('keyword', 'accessibility', 'taskEntryKeywords', taskKeyword, text, 'task_list'))
      return
    }
    let doneKeyword = containsAny(text, rules.doneKeywords)
    if (doneKeyword) {
      doneHit = true
      pushUniqueKeyword(matchedKeywords, 'doneKeywords', doneKeyword)
      pushEvidence(evidence, createKeywordEvidence('keyword', 'accessibility', 'doneKeywords', doneKeyword, text, 'all_done'))
    }
    let contentKeyword = containsAny(text, rules.contentKeywords)
    if (contentKeyword) {
      contentHit = true
      pushUniqueKeyword(matchedKeywords, 'contentKeywords', contentKeyword)
      pushEvidence(evidence, createKeywordEvidence('keyword', 'accessibility', 'contentKeywords', contentKeyword, text, 'content_page'))
    }
  })

  ocrItems.forEach(function (item) {
    let text = item.text
    rawParts.push(text)
    collectMatchedKeywords(text, rules.taskListAnchorKeywords).forEach(function (keyword) {
      pushUniqueKeyword(matchedKeywords, 'taskListAnchorKeywords', keyword)
      pushEvidence(evidence, createTaskListAnchorEvidence('task_list_anchor', 'ocr', keyword, text, 'task_list'))
    })
    let popupKeyword = containsAny(text, rules.popupRiskKeywords)
    if (popupKeyword) {
      riskKeywordHit = true
      if (popupKeyword === '支付' && !isExplicitPopupPhrase(text)) weakPaymentRiskHit = true
      if (isExplicitPopupPhrase(popupKeyword) || isExplicitPopupPhrase(text)) explicitPopupPhraseHit = true
      pushUniqueKeyword(matchedKeywords, 'popupRiskKeywords', popupKeyword)
      pushUniqueWarning(warnings, 'popup_risk')
      pushEvidence(evidence, createKeywordEvidence('risk_keyword', 'ocr', 'popupRiskKeywords', popupKeyword, text, 'popup'))
    }
    let safeCloseKeyword = containsAny(text, rules.safeCloseKeywords)
    if (safeCloseKeyword) {
      safeCloseHit = true
      pushUniqueKeyword(matchedKeywords, 'safeCloseKeywords', safeCloseKeyword)
      pushEvidence(evidence, createKeywordEvidence('keyword', 'ocr', 'safeCloseKeywords', safeCloseKeyword, text, 'popup'))
    }
    let rewardKeyword = containsAny(text, rules.rewardKeywords)
    if (rewardKeyword) {
      rewardHit = true
      pushUniqueKeyword(matchedKeywords, 'rewardKeywords', rewardKeyword)
      visibleElements.push(attachTaskTitle(createElement('reward_button', text, { bounds: item.bounds }, 'ocr', 'safe'), [], -1, rules, ocrItems))
      pushEvidence(evidence, createKeywordEvidence('keyword', 'ocr', 'rewardKeywords', rewardKeyword, text, 'reward_ready'))
    }
    let taskKeyword = containsAny(text, rules.taskEntryKeywords)
    if (taskKeyword && (isExactKeywordText(text, rules.taskEntryKeywords) || normalizeTaskTitle(text).length <= 8)) {
      taskHit = true
      pushUniqueKeyword(matchedKeywords, 'taskEntryKeywords', taskKeyword)
      visibleElements.push(attachTaskTitle(createElement('task_entry', text, { bounds: item.bounds }, 'ocr', 'safe'), [], -1, rules, ocrItems))
      pushEvidence(evidence, createKeywordEvidence('keyword', 'ocr', 'taskEntryKeywords', taskKeyword, text, 'task_list'))
    }
    let doneKeyword = containsAny(text, rules.doneKeywords)
    if (doneKeyword) {
      doneHit = true
      pushUniqueKeyword(matchedKeywords, 'doneKeywords', doneKeyword)
      pushEvidence(evidence, createKeywordEvidence('keyword', 'ocr', 'doneKeywords', doneKeyword, text, 'all_done'))
    }
    let contentKeyword = containsAny(text, rules.contentKeywords)
    if (contentKeyword) {
      contentHit = true
      pushUniqueKeyword(matchedKeywords, 'contentKeywords', contentKeyword)
      pushEvidence(evidence, createKeywordEvidence('keyword', 'ocr', 'contentKeywords', contentKeyword, text, 'content_page'))
    }
  })
  if (observeData.ocr && observeData.ocr.error) pushUniqueWarning(warnings, 'ocr_unavailable')

  let ignoredEntryCenters = visibleElements.filter(function (el) {
    return el && el.type === 'task_entry' && el.ignored === true && Array.isArray(el.center)
  }).map(function (el) {
    return { center: el.center, blacklistKeyword: el.blacklistKeyword || '' }
  })
  if (ignoredEntryCenters.length > 0) {
    visibleElements.forEach(function (el) {
      if (!el || el.type !== 'task_entry' || el.ignored === true || !Array.isArray(el.center)) return
      for (let idx = 0; idx < ignoredEntryCenters.length; idx++) {
        let ignored = ignoredEntryCenters[idx]
        if (Math.abs(el.center[0] - ignored.center[0]) <= 120 && Math.abs(el.center[1] - ignored.center[1]) <= 90) {
          el.ignored = true
          el.ignoreReason = 'task_title_blacklist'
          el.blacklistKeyword = ignored.blacklistKeyword
          break
        }
      }
    })
  }

  let pageType = 'unknown'
  let priority = 'unknown'
  let packageName = observeData.packageName || observeData.package || ''
  let alipayPackage = isAlipayPackage(packageName)
  let taskListAnchorMatchedCount = safeArray(matchedKeywords.taskListAnchorKeywords).length
  let taskListAnchorRequiredCount = safeArray(rules.taskListAnchorKeywords).length
  if (taskListAnchorRequiredCount > 0) {
    taskListAnchorHit = rules.taskListAnchorMatchMode === 'any' ? taskListAnchorMatchedCount > 0 : taskListAnchorMatchedCount >= taskListAnchorRequiredCount
  }
  let onlyWeakPaymentRiskHit = weakPaymentRiskHit && isOnlyWeakPaymentRisk(matchedKeywords) && !explicitPopupPhraseHit && !safeCloseHit
  let hasOnlyWeakPaymentRiskKeyword = weakPaymentRiskHit && isOnlyWeakPaymentRisk(matchedKeywords) && !explicitPopupPhraseHit
  let popupStructureHit = riskKeywordHit && (explicitPopupPhraseHit || (safeCloseHit && !hasOnlyWeakPaymentRiskKeyword))
  let hasDirectRewardTarget = hasDirectElement(visibleElements, ['reward_button'])
  let hasDirectTaskTarget = hasDirectElement(visibleElements, ['task_entry'])
  let hasDirectActionTarget = hasDirectRewardTarget || hasDirectTaskTarget
  let thirdPartyPackageHit = rules.thirdPartyPackagePolicy === 'non_alipay_as_third_party' && !alipayPackage
  let packageConflictWithActionTarget = thirdPartyPackageHit && hasDirectActionTarget
  let packageConflictWithTaskListAnchor = thirdPartyPackageHit && taskListAnchorHit
  if (taskListAnchorHit) {
    pageType = 'task_list'
    priority = packageConflictWithTaskListAnchor ? 'task_list_anchor_over_package' : 'task_list_anchor'
    if (packageConflictWithTaskListAnchor) {
      pushUniqueWarning(warnings, 'package_conflict_with_task_list_anchor')
      pushEvidence(evidence, createTaskListAnchorEvidence('task_list_anchor_over_package', 'local', safeArray(matchedKeywords.taskListAnchorKeywords).join('|'), packageName, 'task_list'))
    }
  } else if (thirdPartyPackageHit) {
    pageType = 'third_party'
    priority = 'third_party_package'
    if (packageConflictWithActionTarget) {
      pushUniqueWarning(warnings, 'package_conflict_with_action_target')
      pushEvidence(evidence, createPackageConflictEvidence(packageName, pageType))
    }
    pushEvidence(evidence, { type: 'package', source: 'state.observe', field: 'packageName', keyword: packageName, text: packageName, pageType: 'third_party' })
  } else if (popupStructureHit && !hasDirectActionTarget) {
    pageType = 'popup'
    priority = 'popup_structure'
  } else if (popupStructureHit) {
    pageType = 'popup'
    priority = 'popup_structure'
  } else if (rewardHit) {
    pageType = 'reward_ready'
    priority = riskKeywordHit ? 'reward_over_generic_risk' : 'reward_keyword'
  } else if (taskHit) {
    pageType = 'task_list'
    priority = riskKeywordHit ? 'task_entry_over_generic_risk' : 'task_entry_keyword'
  } else if (doneHit) {
    pageType = 'all_done'
    priority = 'done_keyword'
  } else if (contentHit) {
    pageType = 'content_page'
    priority = 'content_keyword'
  }

  if ((doneHit && (rewardHit || taskHit)) || (riskKeywordHit && (rewardHit || taskHit))) {
    pushUniqueWarning(warnings, 'local_conflict')
    pushEvidence(evidence, { type: 'conflict', source: 'local', field: 'pageType', keyword: '', text: 'local signals conflict', pageType: pageType })
  }
  if (rawParts.length === 0) {
    pushUniqueWarning(warnings, 'local_no_text')
    pushEvidence(evidence, { type: 'empty_signal', source: 'local', field: 'rawText', keyword: '', text: '', pageType: 'unknown' })
  }
  visibleElements.forEach(function (element) {
    if (!element.center) pushUniqueWarning(warnings, 'local_no_actionable_target')
  })

  let decisionReason = {
    pageType: pageType,
    packageName: packageName,
    activity: observeData.activity || '',
    alipayPackage: alipayPackage,
    priority: priority,
    hits: {
      rewardHit: rewardHit,
      taskHit: taskHit,
      doneHit: doneHit,
      contentHit: contentHit,
      riskKeywordHit: riskKeywordHit,
      weakPaymentRiskHit: weakPaymentRiskHit,
      onlyWeakPaymentRiskHit: onlyWeakPaymentRiskHit,
      popupStructureHit: popupStructureHit,
      safeCloseHit: safeCloseHit,
      explicitPopupPhraseHit: explicitPopupPhraseHit,
      taskListAnchorHit: taskListAnchorHit,
      taskListAnchorMatchedCount: taskListAnchorMatchedCount,
      taskListAnchorRequiredCount: taskListAnchorRequiredCount,
      hasDirectRewardTarget: hasDirectRewardTarget,
      hasDirectTaskTarget: hasDirectTaskTarget,
      packageConflictWithActionTarget: packageConflictWithActionTarget,
      packageConflictWithTaskListAnchor: packageConflictWithTaskListAnchor
    },
    matchedKeywords: matchedKeywords,
    warnings: warnings.slice(0),
    evidenceSummary: compactEvidenceSummary(evidence),
    taskEntries: compactTaskEntries(visibleElements)
  }
  let localState = inferLocalState(pageType, visibleElements, warnings)
  decisionReason.warnings = warnings.slice(0)
  decisionReason.evidenceSummary = compactEvidenceSummary(evidence)
  debugLocalDecision(getLocalPerceptionLogger(), decisionReason)
  return {
    success: pageType !== 'unknown',
    source: 'local',
    pageType: pageType,
    certainty: localState.certainty,
    status: localState.status,
    riskLevel: localState.riskLevel,
    rawText: rawParts.join('\n'),
    evidence: evidence,
    visibleElements: visibleElements,
    actionableElements: localState.actionableElements,
    warnings: warnings,
    decisionReason: decisionReason,
    packageName: packageName,
    activity: observeData.activity || ''
  }
}

module.exports = LocalPagePerceptionBuilder
