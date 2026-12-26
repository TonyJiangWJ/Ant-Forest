#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const vm = require('vm')
function ok (value, message) { if (!value) throw new Error(message) }

const appSource = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8')
const helpersSource = appSource.slice(0, appSource.indexOf('Vue.use(vant);'))
let stored = null
const sandbox = { window: { localStorage: { getItem: function () { return stored }, setItem: function (key, value) { stored = value } } } }
vm.runInNewContext(helpersSource, sandbox)
ok(sandbox.parseAllowLongPressCopyValue('true') === true, '仅字符串 true 应开启')
;[true, 'TRUE', '1', null, undefined].forEach(function (value) { ok(sandbox.parseAllowLongPressCopyValue(value) === false, '其他值应关闭') })
stored = 'true'; ok(sandbox.readAllowLongPressCopySetting() === true, '应读取持久化状态')
sandbox.writeAllowLongPressCopySetting(false); ok(stored === 'false', '应持久化关闭状态')
sandbox.window.localStorage.getItem = function () { throw new Error('blocked') }
ok(sandbox.readAllowLongPressCopySetting() === false, 'localStorage 异常应回退关闭')

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8')
ok(html.indexOf('允许长按复制') >= 0 && html.indexOf('isLongPressCopyAllowed()') >= 0, '菜单与 contextmenu 应消费统一状态')
ok(html.indexOf('isPasswordInputContextMenuTarget') >= 0, '密码输入应保持白名单')
const css = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8')
ok(css.indexOf('.root-container.allow-long-press-copy') >= 0, '根 class 应恢复文本选择')
console.log('longPressCopyLogic 测试通过')
