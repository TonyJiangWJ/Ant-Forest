// 轻量路径基础能力：延迟解析项目根目录，构造期不做任何 I/O。

function storageError (code) {
  let error = new Error(code)
  error.errorCode = code
  return error
}

// 默认根仅在显式访问时加载。直接 require 保留可恢复错误，不进入单例加载器的 exit 分支。
function projectPath (relativePath) {
  let root
  try {
    let fileUtils = require('../../prototype/FileUtils.js')
    if (!fileUtils || typeof fileUtils.getCurrentWorkPath !== 'function') {
      throw storageError('PROJECT_ROOT_SERVICE_MISSING')
    }
    root = fileUtils.getCurrentWorkPath()
  } catch (cause) {
    let error = storageError('PROJECT_ROOT_UNAVAILABLE')
    error.reason = 'SERVICE_FAILED'
    throw error
  }
  if (typeof root !== 'string' || !/^\//.test(root) || /[\u0000\r\n]/.test(root)) {
    let error = storageError('PROJECT_ROOT_UNAVAILABLE')
    error.reason = 'INVALID_ROOT'
    throw error
  }
  return root.replace(/\/+$/, '') + '/' + relativePath
}

function defineLazyPath (target, key, resolver) {
  let resolved = false
  let value
  Object.defineProperty(target, key, {
    enumerable: true,
    configurable: true,
    get: function () {
      if (!resolved) {
        let next = resolver.call(target)
        if (typeof next !== 'string' || !next) throw storageError('PROJECT_ROOT_UNAVAILABLE')
        value = next
        resolved = true
      }
      return value
    },
    set: function (next) {
      value = next
      resolved = true
    }
  })
  return target
}

// 延迟读取 accessor，并保留原 options 的 receiver；副本字段仍可独立覆盖。
function copyPathOptions (source) {
  let target = {}
  Object.keys(source || {}).forEach(function (key) {
    let descriptor = Object.getOwnPropertyDescriptor(source, key)
    if (Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
      Object.defineProperty(target, key, {
        value: descriptor.value, writable: true, enumerable: true, configurable: true
      })
    } else {
      Object.defineProperty(target, key, {
        enumerable: true,
        configurable: true,
        get: function () {
          return descriptor.get ? descriptor.get.call(source) : undefined
        },
        set: function (value) {
          Object.defineProperty(target, key, {
            value: value, writable: true, enumerable: true, configurable: true
          })
        }
      })
    }
  })
  return target
}

let Paths = {
  projectPath: projectPath,
  defineLazyPath: defineLazyPath,
  copyOptions: copyPathOptions
}

module.exports = {
  Paths: Paths,
  storageError: storageError
}
