// 视觉离线白名单：只读源码，配置/截图/图像/OkHttp 全为合成桩；未知依赖立即失败。
let fs = require('fs')
let path = require('path')
let vm = require('vm')
let assert = require('assert')
let Settings = require('../../lib/agent/Settings.js')
let OpenAIProvider = require('../../lib/agent/model/OpenAIProvider.js')
let root = path.resolve(__dirname, '../..')

module.exports = function (options) {
  options = options || {}
  let cache = {}
  let calls = { config: 0, capture: 0, nativeTransport: 0, clip: 0, recycle: 0, close: 0 }
  let requests = []
  let config = options.config || { chatglm_api_key: 'synthetic-general-key' }
  let sources = ['lib/agent/model/VisionClient.js', 'lib/mcp/tools/VisionTools.js', 'lib/BigModelVisionUtil.js']
  let screen = { getWidth: function () { return 1000 }, getHeight: function () { return 2000 } }
  let imageApi = {
    toBase64: function () { return 'synthetic-image' },
    clip: function (image, x, y, width, height) {
      calls.clip++
      return {
        getWidth: function () { return width },
        getHeight: function () { return height },
        recycle: function () { calls.recycle++ }
      }
    }
  }
  function load (name) {
    if (cache[name]) return cache[name].exports
    assert(sources.indexOf(name) >= 0, '禁止加载未审查依赖：' + name)
    let module = { exports: {} }
    cache[name] = module
    let sandbox = {
      module: module, exports: module.exports, runtime: {}, global: {},
      images: imageApi,
      require: function (request) {
        let resolved = path.relative(root, path.resolve(root, path.dirname(name), request))
        if (resolved === 'lib/agent/Settings.js') return Settings
        if (resolved === 'lib/agent/model/OpenAIProvider.js') return OpenAIProvider
        if (resolved === 'config.js') {
          calls.config++
          return function () { return { config: config } }
        }
        if (resolved === 'lib/SingletonRequirer.js') {
          return function () {
            return function (service) {
              assert.strictEqual(service, 'LogUtils', '禁止加载设备服务')
              return { debugInfo: function () {}, warnInfo: function () {}, errorInfo: function () {}, debugForDev: function () {} }
            }
          }
        }
        return load(resolved)
      },
      MediaType: { parse: function (type) { return type } },
      RequestBody: { create: function (type, body) { return body } },
      Request: { Builder: function () {
        let request = { headers: {} }
        this.url = function (url) { request.url = url; return this }
        this.method = function (method, body) { request.payload = JSON.parse(body); return this }
        this.addHeader = function (name, value) { request.headers[name] = value; return this }
        this.build = function () { return request }
      } },
      java: { util: { concurrent: { TimeUnit: { SECONDS: 'seconds' } } } },
      OkHttpClient: { Builder: function () {
        this.callTimeout = function (timeout, unit) { calls.timeout = timeout; calls.timeoutUnit = unit; return this }
        this.build = function () {
          return { newCall: function (request) {
            requests.push(request)
            return { execute: function () {
              calls.nativeTransport++
              return {
                isSuccessful: function () { return true },
                body: function () { return { string: function () {
                  return JSON.stringify({ choices: [{ message: { content: 'element=[500,500]' } }] })
                } } },
                close: function () { calls.close++ }
              }
            } }
          } }
        }
      } }
    }
    // 与真实纯校验器共享普通对象原型；运行依赖仍全部由白名单参数注入。
    let names = Object.keys(sandbox)
    vm.compileFunction(fs.readFileSync(path.join(root, name), 'utf8'), names, { filename: name })
      .apply(null, names.map(function (key) { return sandbox[key] }))
    return module.exports
  }
  return {
    load: load, calls: calls, requests: requests, screen: screen,
    captureScreen: function () { calls.capture++; return screen },
    loaded: function (name) { return !!cache[name] }
  }
}
