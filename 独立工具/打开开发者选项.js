;(function developerOptionsOpenerEntry () {
importClass(android.content.Intent)
importClass(android.provider.Settings)

let developerOptionsEnabled = Settings.Global.getInt(context.getContentResolver(), Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) !== 0
toastLog('开发者选项启用状态：' + developerOptionsEnabled)
if (developerOptionsEnabled) {
  app.startActivity(new Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS))
} else {
  auto()
  app.startActivity(new Intent(Settings.ACTION_DEVICE_INFO_SETTINGS))
  sleep(2000)
  let versionPattern = '.*(OS版本|系统版本|软件版本|版本号).*'
  let versionTarget = selector().textMatches(versionPattern).findOne(3000)
  if (!versionTarget) {
    versionTarget = selector().descMatches(versionPattern).findOne(2000)
  }
  if (versionTarget) {
    let versionBounds = versionTarget.bounds()
    console.log('找到版本入口：', versionBounds.centerX(), versionBounds.centerY())
    for (let clickCount = 0; clickCount < 7; clickCount++) {
      click(versionBounds.centerX(), versionBounds.centerY())
      sleep(150)
    }
    sleep(1500)
    developerOptionsEnabled = Settings.Global.getInt(context.getContentResolver(), Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) !== 0
    if (developerOptionsEnabled) {
      toastLog('打开开发者模式成功')
      app.startActivity(new Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS))
    } else {
      toastLog('连续点击版本入口后仍未启用开发者选项，请手动确认页面提示')
    }
  } else {
    toastLog('未找到“OS版本/系统版本/软件版本/版本号”入口')
  }
}
})()
