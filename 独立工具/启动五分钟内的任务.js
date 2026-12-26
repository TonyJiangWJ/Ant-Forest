;(function fiveMinuteTaskLauncherEntry () {
let singletonRequire = require('../lib/SingletonRequirer.js')(runtime, global)
let fiveMinuteTimers = singletonRequire('Timers')
let fiveMinuteTasks = fiveMinuteTimers.queryTimedTasks({}) || []
let fiveMinuteNow = new Date().getTime()
let fiveMinuteDeadline = fiveMinuteNow + 5 * 60 * 1000

fiveMinuteTasks.filter(function (task) {
  let executeMillis = getFiveMinuteTaskMillis(task)
  return executeMillis > fiveMinuteNow && executeMillis <= fiveMinuteDeadline
}).forEach(function (task) {
  let sourceValue = task.getScriptPath ? task.getScriptPath() : task.scriptPath
  let source = sourceValue ? sourceValue + '' : ''
  if (!source) {
    console.warn('定时任务缺少脚本路径，已跳过')
    return
  }
  let executeMillis = getFiveMinuteTaskMillis(task)
  console.log('任务：', source, '目标执行时间', new Date(executeMillis).toISOString())
  engines.execScriptFile(source, {
    path: source.substring(0, Math.max(0, source.lastIndexOf('/')))
  })
})

function getFiveMinuteTaskMillis (task) {
  return Number(task.getMillis ? task.getMillis() : task.millis)
}
})()