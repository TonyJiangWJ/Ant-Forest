/* 单文件 AutoJS Modify / AutoJS.fake 工具。定时启动仅识别 execArgv.intent。 */
function createStandaloneActionsCore() {
  var secrets = []
  var secretBudgetExceeded = false

  // 只用于脱敏，不序列化异常或 Java 对象。预算不足时宁可隐藏自由文本。
  function remember(value, depth) {
    if (value === undefined || value === null || value === '') return
    depth = depth || 0
    if (depth >= 8) { secretBudgetExceeded = true; return }
    if (typeof value === 'object') {
      Object.keys(value).forEach(function (key) { remember(value[key], depth + 1) })
      return
    }
    // inputs 数值、密文版本等元数据不是秘密；字符串 token（含纯数字）仍须保护。
    if (typeof value !== 'string') return
    var text = value
    var encoded = encodeURIComponent(text.replace(/[\uD800-\uDFFF]/g, ''))
    ;[text, encoded, JSON.stringify(text).slice(1, -1)].forEach(function (item) {
      if (secrets.indexOf(item) >= 0) return
      if (secrets.length >= 512 || item.length > 131072) { secretBudgetExceeded = true; return }
      secrets.push(item)
    })
  }

  function redact(value, limit) {
    var text = String(value === undefined || value === null ? '' : value)
    if (secretBudgetExceeded || text.length > 131072) return '[诊断文本超出安全预算，已隐藏]'
    secrets.slice().sort(function (a, b) { return b.length - a.length }).forEach(function (secret) {
      text = text.split(secret).join('[REDACTED]')
    })
    text = text.replace(/(?:github_pat_|gh[pousr]_)[A-Za-z0-9_]+/g, '[REDACTED]')
      .replace(/\bBearer\s+[^\r\n]+/gi, 'Bearer [REDACTED]')
      .replace(/\b(?:Authorization|token(?:Envelope)?|inputs|android[_ -]?id|ciphertext|nonce)\b["'\s]*[:=][\s\S]*/gi, '[敏感字段及后文已隐藏]')
      .replace(/\b[a-f0-9]{16,}\b/gi, '[REDACTED]')
      .replace(/[A-Za-z0-9+/=_-]{40,}/g, '[REDACTED]')
      .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '[引用内容已隐藏]')
    return text.length > limit ? text.slice(0, limit) + '…[截断]' : text
  }

  function failure(code, cause) {
    var error = new Error(code)
    error.cause = cause
    return error
  }

  function diagnostic(stage, error) {
    var lines = ['[Actions] stage=' + redact(stage, 160)]
    var seen = []
    // Rhino 包装可能同时提供 JS cause、javaException 和 rhinoException。
    function field(object, key, invoke) {
      try {
        var value = object[key]
        return invoke && typeof value === 'function' ? value.call(object) : invoke ? undefined : value
      } catch (accessError) {
        // 不递归读取同一个失败桥接属性，也不输出原始 Java 对象。
        lines.push('诊断字段不可读: ' + key + ' ' +
          (accessError instanceof Error ? redact(accessError.name + ': ' + accessError.message, 300) : '[桥接读取异常]'))
        return undefined
      }
    }
    function visit(current, label, depth) {
      if (!current) return
      if (seen.indexOf(current) >= 0) { lines.push(label + ': [循环引用]'); return }
      if (depth >= 5 || seen.length >= 10) { lines.push(label + ': [错误链已截断]'); return }
      seen.push(current)
      var name = field(current, 'name')
      var javaClass = field(current, 'getClass', true)
      var type = javaClass ? field(javaClass, 'getName', true) : name
      var message = field(current, 'message')
      if (message === undefined) message = field(current, 'getMessage', true)
      lines.push(label + ' type=' + redact(type || typeof current, 200) + ' message=' +
        redact(message === undefined && typeof current === 'string' ? current : message, 1200))
      var stack = field(current, 'stack')
      if (stack) lines.push('JS stack:\n' + redact(stack, 4000))
      var javaStack = field(current, 'getStackTrace', true)
      if (javaStack) {
        var frames = []
        for (var i = 0; i < Math.min(javaStack.length, 24); i++) frames.push(redact(String(javaStack[i]), 240))
        lines.push('Java stack:\n' + frames.join('\n'))
      }
      visit(field(current, 'cause'), label + '.cause', depth + 1)
      visit(field(current, 'getCause', true), label + '.javaCause', depth + 1)
      visit(field(current, 'javaException'), label + '.javaException', depth + 1)
      visit(field(current, 'rhinoException'), label + '.rhinoException', depth + 1)
      visit(field(current, 'writeError'), label + '.writeError', depth + 1)
    }
    visit(error, 'error', 0)
    return lines.join('\n').slice(0, 16000)
  }

  var limits = {
    retries: [3, 0, 10], baseDelaySeconds: [2, 1, 60],
    budgetSeconds: [300, 10, 1800], retentionDays: [7, 1, 365],
    logLimitMB: [5, 1, 50], responseLimitKB: [8, 1, 64], pageSize: [50, 1, 100]
  }

  function target(value) {
    var match = /^https:\/\/github\.com\/([^/?#]+)\/([^/?#]+)\/actions\/workflows\/([^/?#]+)(?:[?#].*)?$/.exec(String(value).trim())
    if (!match) throw new Error('WORKFLOW_URL_INVALID')
    var parts = match.slice(1).map(function (part, index) {
      try { part = decodeURIComponent(part) } catch (e) { throw failure('WORKFLOW_URL_INVALID', e) }
      if (!/^[A-Za-z0-9_.-]+$/.test(part) || part === '.' || part === '..' ||
          (index === 2 && !/\.ya?ml$/i.test(part))) throw new Error('WORKFLOW_URL_INVALID')
      return part
    })
    return {
      url: 'https://github.com/' + parts[0] + '/' + parts[1] + '/actions/workflows/' + parts[2],
      api: 'https://api.github.com/repos/' + parts.map(encodeURIComponent).join('/').replace(/\/([^/]+)$/, '/actions/workflows/$1') + '/dispatches'
    }
  }

  function validate(input) {
    remember(input.inputs)
    var result = { schemaVersion: 1, workflowUrl: target(input.workflowUrl).url }
    result.ref = typeof input.ref === 'string' ? input.ref.trim() : ''
    if (!result.ref || result.ref.length > 1024 || /[\r\n\x00]/.test(result.ref)) throw new Error('REF_INVALID')
    var inputs = input.inputs
    if (typeof inputs === 'string') {
      if (inputs.length > 65536) throw new Error('INPUTS_TOO_LARGE')
      try { inputs = inputs.trim() ? JSON.parse(inputs) : undefined } catch (e) { throw failure('INPUTS_INVALID', e) }
    }
    if (inputs !== undefined) {
      remember(inputs)
      if (!inputs || Object.prototype.toString.call(inputs) !== '[object Object]') throw new Error('INPUTS_INVALID')
      if (JSON.stringify(inputs).length > 65536) throw new Error('INPUTS_TOO_LARGE')
      result.inputs = JSON.parse(JSON.stringify(inputs))
    }
    Object.keys(limits).forEach(function (key) {
      var bounds = limits[key]
      var number = input[key] === undefined ? bounds[0] : input[key]
      if (typeof number !== 'number' || !isFinite(number) || Math.floor(number) !== number ||
          number < bounds[1] || number > bounds[2]) throw new Error('SETTING_INVALID_' + key)
      result[key] = number
    })
    return result
  }

  function retry(status, headers, body, index, config, wallTime) {
    headers = headers || {}
    var secondary = status === 403 && /secondary rate limit|abuse detection/i.test(body || '')
    var limited = status === 429 || (status === 403 && (secondary ||
      headers['retry-after'] !== undefined || headers['x-ratelimit-remaining'] === '0'))
    if (!limited && status !== 0 && status !== 408 && !(status >= 500 && status <= 599)) return null
    var wait = config.baseDelaySeconds * Math.pow(2, index) * 1000
    if (limited) {
      var after = headers['retry-after']
      var parsed = /^\d+$/.test(String(after)) ? Number(after) * 1000 : Date.parse(after) - wallTime
      if (isFinite(parsed)) wait = Math.max(wait, parsed)
      if (/^\d+$/.test(String(headers['x-ratelimit-reset']))) {
        wait = Math.max(wait, Number(headers['x-ratelimit-reset']) * 1000 - wallTime)
      }
      if (secondary && !isFinite(parsed)) wait = Math.max(wait, 60000)
    }
    return wait
  }

  function outcome(previousRisk, status, cancelled) {
    var risk = previousRisk || status === 0 || status === 408 || status >= 500 ||
      (status >= 200 && status < 300 && status !== 200 && status !== 204)
    return {
      state: cancelled ? 'cancelled' : status === 200 || status === 204 ? 'accepted' : risk ? 'unknown' : 'rejected',
      remoteMayHaveRun: risk
    }
  }

  function historySummary(record) {
    var states = {
      accepted: 'API 已接受（不代表工作流成功）', rejected: '请求被拒绝',
      unknown: '结果未知', interrupted_unknown: '中断 / 结果未知',
      running: '中断 / 结果未知', not_sent: '未发送', cancelled: '已取消'
    }
    var time = '未知'
    if (typeof record.startedAt === 'number' && isFinite(record.startedAt)) {
      var date = new Date(record.startedAt)
      if (isFinite(date.getTime())) {
        function pad(value) { return value < 10 ? '0' + value : String(value) }
        time = date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
          ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
      }
    }
    var attempts = Array.isArray(record.attempts) ? record.attempts : null
    var duration = typeof record.durationMs === 'number' && isFinite(record.durationMs) && record.durationMs >= 0
      ? record.durationMs + ' 毫秒' : '未知（未记录）'
    var last = attempts && attempts.length ? attempts[attempts.length - 1] : null
    var status = last && typeof last.status === 'number' && last.status >= 100 && last.status <= 599
      ? '；最后 HTTP：' + last.status : ''
    return '时间：' + time + '；来源：' + (record.source === 'manual' ? '手动' : record.source === 'timer' ? '定时' : '未知') +
      '\n请求结果：' + (states[record.state] || '结果未知') +
      '\n执行次数（已记录）：' + (attempts ? attempts.length : '未知') + '；耗时：' + duration + status +
      (record.remoteMayHaveRun ? '\n提示：远端可能已运行 / 重复运行' : '')
  }

  // 只保留 GitHub 文档链接；远端自由文本可能回显 inputs 中的秘密，不直接持久化。
  function responseSummary(text, truncated) {
    if (truncated) return { response: '[响应已截断并隐藏]', redacted: true, truncated: true }
    var value
    try { value = JSON.parse(text) } catch (e) {
      // 非 JSON 是受支持的响应形态；解析异常可能含未登记的远端秘密，仅保留安全分类。
      return { response: text ? '[非 JSON 响应已隐藏：JSON_PARSE_FAILED]' : '', redacted: !!text, truncated: false }
    }
    var doc = value && value.documentation_url
    return {
      response: typeof doc === 'string' && /^https:\/\/docs\.github\.com\/[a-zA-Z0-9_./#-]*$/.test(doc) ? doc : '[响应内容已隐藏]',
      redacted: true, truncated: false
    }
  }

  return {
    limits: limits, target: target, validate: validate, retry: retry, outcome: outcome,
    responseSummary: responseSummary, historySummary: historySummary, remember: remember, redact: redact,
    failure: failure, diagnostic: diagnostic
  }
}

function runStandaloneActions() {
  var core = createStandaloneActionsCore()
  var window = null
  var keeper = null
  var worker = null
  var activeCall = null
  var watchdog = null
  var stopped = false
  var busy = false
  var operationLabel = ''
  var nextClickAt = 0
  var ownedLocks = []
  var cancelFlag = null
  var startupStage = 'startup.begin'
  var root = null
  var historyDir = null
  var page = 0
  var closing = false
  var TimeUnit
  var UTF8
  var AtomicFile
  var defaults = core.validate({ workflowUrl: 'https://github.com/owner/repo/actions/workflows/build.yml', ref: 'main' })

  function message(code) {
    var summary = core.redact(code, 200).split(/[\r\n]/)[0]
    console.log('[Actions] ' + summary)
    if (window && !stopped) ui.post(function () { if (window) window.status.setText(summary) })
  }

  function report(stage, error, level) {
    var detail = core.diagnostic(stage, error)
    if (level === 'debug') console.log(detail)
    else if (level === 'warn') console.warn(detail)
    else console.error(detail)
    // 完整诊断放在现有滚动内容区，不占用标题/状态及底部按钮空间。
    if (level !== 'debug' && window && !stopped) ui.post(function () {
      if (window) window.history.setText(detail)
    })
    return detail
  }

  function safely(stage, action, level) {
    try { action() } catch (e) { report(stage, e, level || 'warn') }
  }

  function release(handle) {
    if (!handle || handle.closed) return
    handle.closed = true
    try { if (handle.lock) handle.lock.release() } catch (e) { report('cleanup.lock.release', e, 'warn') }
    try { if (handle.channel) handle.channel.close() } catch (e) { report('cleanup.channel.close', e, 'warn') }
    try { if (handle.file) handle.file.close() } catch (e) { report('cleanup.file.close', e, 'warn') }
    var position = ownedLocks.indexOf(handle)
    if (position >= 0) ownedLocks.splice(position, 1)
  }

  function acquire(name) {
    var handle = { closed: false }
    try {
      handle.file = new java.io.RandomAccessFile(new java.io.File(root, name + '.lock'), 'rw')
      handle.channel = handle.file.getChannel()
      handle.lock = handle.channel.tryLock()
      if (!handle.lock) throw new Error('BUSY')
      ownedLocks.push(handle)
      return handle
    } catch (e) {
      release(handle)
      throw core.failure('BUSY_OR_LOCK_UNAVAILABLE', e)
    }
  }

  function storage(action) {
    var handle = acquire('storage')
    try { return action() } finally { release(handle) }
  }

  function cancel() {
    if (cancelFlag) cancelFlag.set(true)
    if (activeCall) safely('cancel.call', function () { activeCall.cancel() }, 'debug')
  }

  function cleanup() {
    if (stopped) return
    stopped = true
    cancel()
    if (watchdog) { safely('cleanup.watchdog', function () { watchdog.interrupt() }, 'debug'); watchdog = null }
    // 锁须等工作线程结束后再释放，避免关闭与新引擎交叉发送。
    if (worker && worker.isAlive()) {
      safely('cleanup.worker.interrupt', function () { worker.interrupt() }, 'debug')
      try { worker.join(1500) } catch (e) { report('cleanup.worker.join', e, 'debug') }
    }
    if (!worker || !worker.isAlive()) ownedLocks.slice().reverse().forEach(release)
    if (keeper !== null) safely('cleanup.timer', function () { clearInterval(keeper) })
    if (window) { safely('cleanup.window', function () { window.close() }); window = null }
  }


  function bytes(text) { return new java.lang.String(String(text)).getBytes(UTF8) }

  function readDocument(file, maxBytes) {
    var atomic = new AtomicFile(file)
    var stream = null
    try {
      stream = atomic.openRead()
      var output = new java.io.ByteArrayOutputStream()
      var buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 4096)
      var count
      while ((count = stream.read(buffer)) !== -1) {
        if (output.size() + count > maxBytes) throw new Error('DOCUMENT_TOO_LARGE')
        output.write(buffer, 0, count)
      }
      return JSON.parse(String(output.toString('UTF-8')))
    } finally { if (stream) safely('storage.read.close', function () { stream.close() }) }
  }

  function atomicWrite(file, document) {
    if (document.tokenEnvelope) core.remember(document.tokenEnvelope)
    var text = JSON.stringify(document)
    var atomic = new AtomicFile(file)
    var stream = null
    var writeError = null
    try {
      stream = atomic.startWrite()
      stream.write(bytes(text))
      atomic.finishWrite(stream)
      stream = null
    } catch (e) {
      writeError = e
      report('storage.atomicWrite', e, 'warn')
      if (stream) safely('storage.atomicWrite.rollback', function () { atomic.failWrite(stream) })
      // 某些替换失败发生在实际提交之后，以下完整回读判定结果。
    }
    try {
      if (JSON.stringify(readDocument(file, Math.max(bytes(text).length + 1024, 262144))) !== text) {
        throw new Error('SAVE_READBACK_FAILED')
      }
    } catch (readError) {
      var failure = core.failure('SAVE_READBACK_FAILED', readError)
      if (writeError) failure.writeError = writeError
      throw failure
    }
  }

  function crypt(mode, value) {
    try {
      var id = device.getAndroidId()
      if (!id || String(id) === 'null') throw new Error('ANDROID_ID_UNAVAILABLE')
      core.remember(String(id))
      core.remember(value)
      if (mode === 'encrypt') core.remember(String(android.util.Base64.encodeToString(bytes(value), 2)))
      var digest = java.security.MessageDigest.getInstance('SHA-256')
      var key = new javax.crypto.spec.SecretKeySpec(digest.digest(bytes('standalone-actions-v1:' + id)), 'AES')
      var cipher = javax.crypto.Cipher.getInstance('AES/GCM/NoPadding')
      var nonce
      if (mode === 'encrypt') {
        nonce = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 12)
        new java.security.SecureRandom().nextBytes(nonce)
      } else {
        if (!value || value.version !== 1) throw new Error('CREDENTIAL_INVALID')
        nonce = android.util.Base64.decode(String(value.nonce), 2)
        if (nonce.length !== 12) throw new Error('CREDENTIAL_INVALID')
      }
      cipher.init(mode === 'encrypt' ? 1 : 2, key, new javax.crypto.spec.GCMParameterSpec(128, nonce))
      cipher.updateAAD(bytes('standalone-actions:config:1'))
      if (mode === 'encrypt') return {
        version: 1, nonce: String(android.util.Base64.encodeToString(nonce, 2)),
        ciphertext: String(android.util.Base64.encodeToString(cipher.doFinal(bytes(value)), 2))
      }
      return String(new java.lang.String(cipher.doFinal(android.util.Base64.decode(String(value.ciphertext), 2)), UTF8))
    } catch (e) { throw core.failure('CREDENTIAL_CRYPTO_FAILED：请检查设备标识或重新填写 token', e) }
  }

  function loadConfig() {
    var file = new java.io.File(root, 'config.json')
    if (!file.exists() && !new java.io.File(root, 'config.json.bak').exists()) return null
    var saved = readDocument(file, 1048576)
    if (saved.schemaVersion !== 1) throw new Error('CONFIG_VERSION_UNSUPPORTED')
    core.remember(saved.tokenEnvelope)
    var config = core.validate(saved)
    config.tokenEnvelope = saved.tokenEnvelope
    return config
  }

  function historyFiles() {
    var result = []
    var entries = historyDir.listFiles()
    if (entries === null) throw new Error('HISTORY_READ_FAILED')
    for (var i = 0; i < entries.length; i++) {
      var name = String(entries[i].getName())
      if (entries[i].isFile() && /^run-\d{13}-[a-f0-9]{32}\.json(?:\.bak|\.new)?$/.test(name)) result.push(entries[i])
    }
    result.sort(function (a, b) { return String(a.getName()).localeCompare(String(b.getName())) })
    return result
  }

  function prune(config, protectedName, reserve) {
    var entries = historyFiles()
    var total = 0
    var threshold = Date.now() - config.retentionDays * 86400000
    entries = entries.filter(function (file) {
      var name = String(file.getName())
      if (name.indexOf(protectedName || '\u0000') !== 0 && Number(name.slice(4, 17)) < threshold) {
        if (!file.delete()) throw new Error('LOG_CLEANUP_FAILED')
        return false
      }
      total += Number(file.length())
      return true
    })
    var limit = config.logLimitMB * 1024 * 1024 - (reserve || 0)
    entries.forEach(function (file) {
      if (total <= limit || String(file.getName()).indexOf(protectedName || '\u0000') === 0) return
      var length = Number(file.length())
      if (!file.delete()) throw new Error('LOG_CLEANUP_FAILED')
      total -= length
    })
    if (total > limit) throw new Error('LOG_CAPACITY_EXCEEDED')
  }

  function writeHistory(record, config) {
    storage(function () {
      var name = record.id + '.json'
      var size = bytes(JSON.stringify(record)).length
      // AtomicFile 写入期间新旧文档可能同时存在。
      prune(config, name, size * 2)
      atomicWrite(new java.io.File(historyDir, name), record)
      prune(config, name, 0)
    })
  }

  function safeWriteHistory(record, config) {
    try { writeHistory(record, config); return true } catch (e) { report('history.write', e); message('LOG_WRITE_FAILED'); return false }
  }

  function execute(config, token, source) {
    core.remember(token)
    core.remember(String(android.util.Base64.encodeToString(bytes(token), 2)))
    core.remember(config.inputs)
    var start = Number(android.os.SystemClock.elapsedRealtime())
    var deadline = start + config.budgetSeconds * 1000
    var record = {
      schemaVersion: 1,
      id: 'run-' + Date.now() + '-' + String(java.util.UUID.randomUUID()).replace(/-/g, ''),
      startedAt: Date.now(), source: source, target: config.workflowUrl,
      state: 'running', remoteMayHaveRun: false, attempts: []
    }
    if (!safeWriteHistory(record, config)) return
    var okhttp3 = Packages['okhttp3']
    var client = new okhttp3.OkHttpClient.Builder()
      .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
      .connectTimeout(10, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS)
      .writeTimeout(30, TimeUnit.SECONDS).build()
    try {
      for (var index = 0; index <= config.retries; index++) {
        if (cancelFlag.get() || remaining() <= 0) {
          record.state = cancelFlag.get() ? 'cancelled' : record.remoteMayHaveRun ? 'unknown' : 'not_sent'
          break
        }
        var response = null
        var status = 0
        var raw = ''
        var headers = {}
        var truncated = false
        var attemptedAt = Number(android.os.SystemClock.elapsedRealtime())
        var attempt = { attemptIndex: index + 1, status: 0, error: '', headers: {} }
        try {
          var payload = { ref: config.ref }
          if (config.inputs !== undefined) payload.inputs = config.inputs
          var request = new okhttp3.Request.Builder().url(core.target(config.workflowUrl).api)
            .header('Accept', 'application/vnd.github+json')
            .header('Authorization', 'Bearer ' + token)
            .header('User-Agent', 'Standalone-Actions-Trigger')
            .header('X-GitHub-Api-Version', '2022-11-28')
            .post(okhttp3.RequestBody.create(okhttp3.MediaType.parse('application/json'), JSON.stringify(payload))).build()
          activeCall = client.newCall(request)
          var call = activeCall
          var done = new java.util.concurrent.CountDownLatch(1)
          watchdog = threads.start(function () {
            try { if (!done.await(Math.max(1, remaining()), TimeUnit.MILLISECONDS)) call.cancel() } catch (e) { report('request.watchdog', e, cancelFlag.get() ? 'debug' : 'warn') }
          })
          // 每次发送前留下 running，重试中强停也不能误报为上次拒绝。
          record.state = 'running'
          if (!safeWriteHistory(record, config)) {
            record.state = record.remoteMayHaveRun ? 'unknown' : 'not_sent'
            break
          }
          if (cancelFlag.get() || remaining() <= 0) {
            call.cancel()
            record.state = cancelFlag.get() ? 'cancelled' : record.remoteMayHaveRun ? 'unknown' : 'not_sent'
            break
          }
          response = call.execute()
          status = Number(response.code())
          ;['retry-after', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'x-github-request-id'].forEach(function (key) {
            var value = response.header(key)
            if (value !== null) headers[key] = String(value).slice(0, 128)
          })
          var body = response.body()
          if (body) {
            var stream = body.byteStream()
            var output = new java.io.ByteArrayOutputStream()
            var buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 1024)
            var cap = config.responseLimitKB * 1024
            var count
            while (output.size() <= cap && (count = stream.read(buffer, 0, Math.min(1024, cap + 1 - output.size()))) !== -1) {
              output.write(buffer, 0, count)
            }
            truncated = output.size() > cap
            raw = String(output.toString('UTF-8'))
          }
        } catch (e) {
          attempt.error = report('request.attempt.' + (index + 1), e, cancelFlag.get() ? 'debug' : 'error')
          // 保留已收到的状态和限流头，响应体失败不能将 429/401 转为普通网络重试。
          // 仅持久化有界脱敏后的诊断，不输出原始 Java 对象。
        } finally {
          if (typeof done !== 'undefined' && done) done.countDown()
          if (watchdog) { safely('cleanup.watchdog', function () { watchdog.interrupt() }, 'debug'); watchdog = null }
          if (response) safely('request.response.close', function () { response.close() })
          activeCall = null
        }
        var final = core.outcome(record.remoteMayHaveRun, status, cancelFlag.get())
        record.state = final.state
        record.remoteMayHaveRun = final.remoteMayHaveRun
        attempt.status = status
        attempt.durationMs = Number(android.os.SystemClock.elapsedRealtime()) - attemptedAt
        // 所有自由文本头均隐藏；仅保存约束严格的诊断值。
        Object.keys(headers).forEach(function (key) {
          if (/^[0-9a-fA-F:-]{1,128}$/.test(headers[key])) attempt.headers[key] = headers[key]
        })
        var summary = core.responseSummary(raw, truncated)
        if (summary.diagnostic) attempt.responseDiagnostic = summary.diagnostic
        attempt.response = summary.response
        attempt.redacted = summary.redacted
        attempt.truncated = summary.truncated
        record.attempts.push(attempt)
        var wait = core.retry(status, headers, raw, index, config, Date.now())
        var again = !cancelFlag.get() && index < config.retries && wait !== null && wait < remaining()
        attempt.retryReason = again ? 'retryable_response_or_unknown' : ''
        if (!safeWriteHistory(record, config)) break
        if (!again) break
        var until = Number(android.os.SystemClock.elapsedRealtime()) + wait
        while (!cancelFlag.get() && Number(android.os.SystemClock.elapsedRealtime()) < until) {
          sleep(Math.min(200, until - Number(android.os.SystemClock.elapsedRealtime())))
        }
      }
    } finally {
      record.finishedAt = Date.now()
      record.durationMs = Number(android.os.SystemClock.elapsedRealtime()) - start
      if (record.state === 'running') record.state = record.remoteMayHaveRun ? 'unknown' : 'not_sent'
      if (cancelFlag.get()) record.state = 'cancelled'
      safeWriteHistory(record, config)
      message(record.state + (record.remoteMayHaveRun ? '；远端可能已运行/重复运行' : '') + '（API 接受不代表工作流成功）')
    }
    function remaining() { return deadline - Number(android.os.SystemClock.elapsedRealtime()) }
  }

  function updateOperationButtons() {
    if (!window || stopped) return
    window.save.setEnabled(!busy)
    window.run.setEnabled(!busy)
    window.save.setText(busy && operationLabel === 'save' ? '保存中…' : '保存')
    window.run.setText(busy && operationLabel === 'run' ? '执行中…' : '保存并执行')
  }

  function operation(action, stage, label) {
    stage = stage || 'operation'
    if (busy || stopped || closing) return
    busy = true
    operationLabel = label || ''
    function finish() {
      busy = false
      operationLabel = ''
      if (window && !stopped) ui.post(updateOperationButtons)
      if (closing) exit()
    }
    try {
      cancelFlag.set(false)
      if (window && !stopped) ui.run(updateOperationButtons)
      worker = threads.start(function () {
        var runLock = null
        try {
          runLock = acquire('run')
          action()
        } catch (e) {
          report(stage, e, cancelFlag.get() ? 'debug' : 'error')
          var known = /^(BUSY_OR_LOCK_UNAVAILABLE|CONFIG_VERSION_UNSUPPORTED|WORKFLOW_URL_INVALID|REF_INVALID|INPUTS_INVALID|INPUTS_TOO_LARGE|SETTING_INVALID_\w+|CREDENTIAL_CRYPTO_FAILED[^\r\n]*|TOKEN_REQUIRED|TARGET_CONFIRM_REQUIRED|CONFIG_MISSING|SAVE_READBACK_FAILED)$/
          message(known.test(String(e.message)) ? e.message : '操作失败：' + (e.name || 'Error') + '；详情见下方日志/控制台')
        } finally {
          release(runLock)
          finish()
        }
      })
    } catch (e) {
      finish()
      report(stage + '.start', e)
      message('操作启动失败；详情见下方日志/控制台')
    }
  }

  function fill(config) {
    ui.post(function () {
      if (!window || stopped) return
      window.workflowUrl.setText(config ? config.workflowUrl : '')
      window.ref.setText(config ? config.ref : '')
      window.inputs.setText(config && config.inputs !== undefined ? JSON.stringify(config.inputs, null, 2) : '')
      window.token.setText('')
      window.status.setText(config && config.tokenEnvelope ? 'token 已保存（留空保留）；请求超时重试可能重复运行' : '请填写配置；workflow 须支持 workflow_dispatch')
      Object.keys(core.limits).forEach(function (key) { window[key].setText(String((config || defaults)[key])) })
    })
  }

  function snapshot() {
    var input = {
      workflowUrl: String(window.workflowUrl.text()), ref: String(window.ref.text()),
      inputs: String(window.inputs.text()), token: String(window.token.text()).trim(),
      confirmTarget: window.confirmTarget.isChecked()
    }
    Object.keys(core.limits).forEach(function (key) {
      var text = String(window[key].text()).trim()
      input[key] = text ? Number(text) : NaN
    })
    return input
  }

  function save(input, run) {
    core.remember(input.token)
    core.remember(input.inputs)
    operation(function () {
      var config = core.validate(input)
      storage(function () {
        var old = loadConfig()
        if (old && old.workflowUrl !== config.workflowUrl && !input.token && !input.confirmTarget) {
          throw new Error('TARGET_CONFIRM_REQUIRED')
        }
        if (input.token) {
          if (!/^[\x21-\x7e]{1,1024}$/.test(input.token)) throw new Error('TOKEN_REQUIRED')
          config.tokenEnvelope = crypt('encrypt', input.token)
        } else config.tokenEnvelope = old && old.tokenEnvelope
        if (!config.tokenEnvelope) throw new Error('TOKEN_REQUIRED')
        crypt('decrypt', config.tokenEnvelope)
        atomicWrite(new java.io.File(root, 'config.json'), config)
        prune(config, null, 0)
      })
      fill(config)
      message('已保存')
      if (run) execute(config, crypt('decrypt', config.tokenEnvelope), 'manual')
    }, 'save', run ? 'run' : 'save')
  }

  function renderHistory(result) {
    if (!window || stopped) return
    window.historyPage.setText('第 ' + (result.page + 1) + ' 页 / ' + result.total + ' 条' +
      (result.total ? '' : '（暂无记录）'))
    window.historyList.removeAllViews()
    result.records.forEach(function (item) {
      var card = ui.inflate('<vertical bg="#FFFFFF" padding="12dp" marginBottom="8dp">' +
        '<text id="summary" textIsSelectable="true" />' +
        '<button id="detailsButton" text="查看详情 JSON" />' +
        '<text id="detailsJson" textIsSelectable="true" visibility="gone" />' +
        '</vertical>', window.historyList, false)
      card.summary.setText(item.record ? core.historySummary(item.record) : '记录损坏 / 无法读取；详情见下方日志')
      card.detailsButton.setEnabled(!!item.record)
      var expanded = false
      card.detailsButton.click(function () {
        expanded = !expanded
        card.detailsJson.setText(expanded ? JSON.stringify(item.record, null, 2) : '')
        card.detailsJson.setVisibility(expanded ? 0 : 8)
        card.detailsButton.setText(expanded ? '收起详情 JSON' : '查看详情 JSON')
      })
      window.historyList.addView(card)
    })
  }

  function showHistory() {
    operation(function () {
      var result = storage(function () {
        var config = loadConfig() || defaults
        prune(config, null, 0)
        var files = historyFiles().filter(function (file) { return /\.json$/.test(String(file.getName())) }).reverse()
        page = Math.max(0, Math.min(page, Math.ceil(files.length / config.pageSize) - 1))
        var records = files.slice(page * config.pageSize, (page + 1) * config.pageSize).map(function (file) {
          try {
            var record = readDocument(file, 1048576)
            if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('HISTORY_RECORD_INVALID')
            if (record.state === 'running') { record.state = 'interrupted_unknown'; record.remoteMayHaveRun = true }
            return { record: record }
          } catch (e) {
            report('history.read', e, 'warn')
            return { record: null }
          }
        })
        return { page: page, total: files.length, records: records }
      })
      ui.post(function () { renderHistory(result) })
    })
  }

  try {
    startupStage = 'startup.exitListener'
    events.on('exit', cleanup)
    startupStage = 'startup.java.atomicBoolean'
    cancelFlag = new java.util.concurrent.atomic.AtomicBoolean(false)
    startupStage = 'startup.java.classes'
    TimeUnit = java.util.concurrent.TimeUnit
    UTF8 = java.nio.charset.StandardCharsets.UTF_8
    AtomicFile = android.util.AtomicFile
    startupStage = 'startup.storage.root'
    root = new java.io.File(context.getFilesDir(), 'standalone_github_actions_v1')
    if ((!root.exists() && !root.mkdirs()) || !root.isDirectory()) throw new Error('PRIVATE_STORAGE_UNAVAILABLE')
    startupStage = 'startup.storage.history'
    historyDir = new java.io.File(root, 'history')
    if ((!historyDir.exists() && !historyDir.mkdirs()) || !historyDir.isDirectory()) throw new Error('PRIVATE_STORAGE_UNAVAILABLE')
    startupStage = 'startup.engine.arguments'
    var args = engines.myEngine().execArgv
    if (args && args.intent) {
      startupStage = 'startup.timer.operation'
      operation(function () {
        var config = storage(function () {
          var loaded = loadConfig()
          if (!loaded) throw new Error('CONFIG_MISSING')
          prune(loaded, null, 0)
          return loaded
        })
        execute(config, crypt('decrypt', config.tokenEnvelope), 'timer')
      }, 'startup.timer.execute')
      startupStage = 'startup.timer.join'
      worker.join()
      cleanup()
      return
    }
    startupStage = 'startup.ui.xml'
    var xml = '<vertical w="*" h="*" bg="#F5F7FC" padding="16dp">' +
      '<text id="title" text="GitHub Actions（拖动标题）" textColor="#172B4D" textSize="17sp" paddingBottom="8dp" />' +
      '<text id="status" text="加载中" textColor="#344563" maxLines="2" ellipsize="end" paddingBottom="8dp" />' +
      '<scroll h="0" layout_weight="1"><vertical padding="4dp">' +
      '<input id="workflowUrl" hint="https://github.com/owner/repo/actions/workflows/file.yml" singleLine="true" padding="12dp" marginBottom="8dp" />' +
      '<input id="ref" hint="必填：分支或标签 ref" singleLine="true" padding="12dp" marginBottom="8dp" />' +
      '<input id="token" hint="Token（留空保留已保存值）" inputType="textPassword" singleLine="true" padding="12dp" marginBottom="8dp" />' +
      '<checkbox id="confirmTarget" text="确认将已有 token 用于更改后的目标" marginBottom="8dp" />' +
      '<input id="inputs" hint="可选 inputs JSON 对象" minLines="2" padding="12dp" marginBottom="12dp" />' +
      '<text text="高级设置" textColor="#172B4D" textSize="16sp" paddingBottom="8dp" />'
    var labels = {
      retries: '最多重试次数（0–10）', baseDelaySeconds: '基础退避秒（1–60）',
      budgetSeconds: '总预算秒（10–1800）', retentionDays: '历史保留天（1–365）',
      logLimitMB: '历史容量 MiB（1–50）', responseLimitKB: '响应上限 KiB（1–64）', pageSize: '每页条数（1–100）'
    }
    Object.keys(labels).forEach(function (key) {
      xml += '<text text="' + labels[key] + '" paddingBottom="4dp" /><input id="' + key + '" inputType="number" singleLine="true" padding="12dp" marginBottom="12dp" />'
    })
    xml += '<text text="本地响应自由文本默认隐藏，避免 inputs/凭据回显。" paddingTop="8dp" paddingBottom="12dp" />' +
      '<text id="historyPage" text="点击历史查看本地记录" paddingBottom="8dp" />' +
      '<vertical id="historyList" />' +
      '<text text="日志诊断" paddingTop="8dp" paddingBottom="8dp" />' +
      '<text id="history" text="暂无诊断" textIsSelectable="true" bg="#FFFFFF" padding="12dp" marginBottom="8dp" />' +
      '</vertical></scroll>' +
      '<horizontal paddingTop="8dp"><button id="save" text="保存" w="0" layout_weight="1" /><button id="run" text="保存并执行" w="0" layout_weight="1" /></horizontal>' +
      '<horizontal><button id="previous" text="上页" w="0" layout_weight="1" /><button id="refresh" text="历史" w="0" layout_weight="1" /><button id="next" text="下页" w="0" layout_weight="1" /></horizontal>' +
      '<horizontal><button id="cancel" text="取消请求" w="0" layout_weight="1" /><button id="closeButton" text="关闭" w="0" layout_weight="1" /></horizontal></vertical>'
    startupStage = 'startup.floaty.rawWindow'
    window = floaty.rawWindow(xml)
    ui.run(function () {
      startupStage = 'startup.floaty.size'
      var density = context.getResources().getDisplayMetrics().density
      var windowWidth = device.width - 2 * Math.round(12 * density)
      window.setSize(windowWidth, Math.floor(device.height * 0.82))
      startupStage = 'startup.floaty.position'
      window.setPosition(Math.floor((device.width - windowWidth) / 2), Math.floor(device.height * 0.06))
      startupStage = 'startup.floaty.focus'
      window.requestFocus()
      startupStage = 'startup.ui.listeners'
      window.token.setTransformationMethod(android.text.method.PasswordTransformationMethod.getInstance())
      // 长按替换 token，避免悬浮窗 ActionMode 菜单不可用。
      window.token.setOnLongClickListener(function (view) {
        view.requestFocus()
        view.selectAll()
        view.onTextContextMenuItem(android.R.id.paste)
        return true
      })
      var drag = {}
      window.title.setOnTouchListener(function (view, event) {
        if (event.getAction() === 0) {
          drag.x = event.getRawX(); drag.y = event.getRawY()
          drag.left = window.getX(); drag.top = window.getY()
        } else if (event.getAction() === 2) {
          window.setPosition(drag.left + event.getRawX() - drag.x, drag.top + event.getRawY() - drag.y)
        }
        return true
      })
      function hideKeyboard() {
        context.getSystemService(android.content.Context.INPUT_METHOD_SERVICE).hideSoftInputFromWindow(window.token.getWindowToken(), 0)
      }
      function saveClicked(run) {
        if (busy || stopped || closing) return
        var now = Number(android.os.SystemClock.elapsedRealtime())
        if (now < nextClickAt) return
        // 仅限制用户点击；快速完成或校验失败也不能立即再次提交。
        nextClickAt = now + 1000
        var input = snapshot()
        hideKeyboard()
        save(input, run)
      }
      window.save.click(function () { saveClicked(false) })
      window.run.click(function () { saveClicked(true) })
      window.cancel.click(cancel)
      window.refresh.click(showHistory)
      window.previous.click(function () { if (!busy) { page = Math.max(0, page - 1); showHistory() } })
      window.next.click(function () { if (!busy) { page++; showHistory() } })
      window.closeButton.click(function () {
        closing = true
        cancel()
        if (window) { safely('cleanup.window', function () { window.close() }); window = null }
        if (!busy) exit()
      })
    })
    startupStage = 'startup.keeper'
    keeper = setInterval(function () {}, 1000)
    startupStage = 'startup.config.load'
    operation(function () {
      var config = storage(function () { var saved = loadConfig(); prune(saved || defaults, null, 0); return saved })
      fill(config)
    }, 'startup.config.load')
  } catch (e) {
    report(startupStage, e)
    safely('startup.cleanup', cleanup)
    throw core.failure('STARTUP_FAILED stage=' + startupStage + '\n' + core.diagnostic(startupStage, e), e)
  }
}

// Node 仅可导入纯逻辑；AutoJS 直接运行普通引擎入口。
if (typeof device === 'undefined' && typeof module !== 'undefined') {
  module.exports = createStandaloneActionsCore
} else {
  runStandaloneActions()
}
