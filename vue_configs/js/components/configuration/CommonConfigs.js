
/**
 * 锁屏相关配置
 */
const LockConfig = {
  mixins: [mixin_common],
  data () {
    return {
      configs: {
        password: '',
        infinite_retry_unlock: false,
        mute_exec: false,
        start_alipay_by_url: false,
        is_alipay_locked: true,
        multi_device_login: false,
        alipay_lock_password: '',
        auto_set_brightness: true,
        dismiss_dialog_if_locked: true,
        check_device_posture: true,
        check_distance: true,
        posture_threshold_z: 6,
        battery_keep_threshold: 20,
        auto_lock: true,
        hasRootPermission: false,
        lock_x: 150,
        lock_y: 970,
        timeout_unlock: 1000,
        buddha_like_mode: false,
      },
      device: {
        pos_x: 0,
        pos_y: 0,
        pos_z: 0,
        distance: 0
      },
    }
  },
  computed: {
    alipay_support: function () {
      return typeof this.configs.is_alipay_locked != 'undefined'
    }
  },
  filters: {
    toFixed3: function (v) {
      if (v) {
        return v.toFixed(3)
      }
      return v
    }
  },
  methods: {
    gravitySensorChange: function (data) {
      this.device.pos_x = data.x
      this.device.pos_y = data.y
      this.device.pos_z = data.z
    },
    distanceSensorChange: function (data) {
      this.device.distance = data.distance
    },
  },
  mounted () {
    $app.registerFunction('gravitySensorChange', this.gravitySensorChange, true)
    $app.registerFunction('distanceSensorChange', this.distanceSensorChange, true)
  },
  unmounted () {
    $app.unregisterFunction('gravitySensorChange')
    $app.unregisterFunction('distanceSensorChange')
  },
  template: `
  <div>
    <van-cell-group>
      <van-field data-config-anchor="cfg-lock-password" v-model="configs.password" label="锁屏密码" type="password" placeholder="请输入锁屏密码" input-align="right" />
      <switch-cell data-config-anchor="cfg-lock-infinite_retry_unlock" title="无限尝试解锁" v-model="configs.infinite_retry_unlock" />
      <tip-block>静音执行需要赋予AutoJS修改媒体音量的权限，否则无法正常执行</tip-block>
      <switch-cell data-config-anchor="cfg-lock-mute_exec" title="静音执行" v-model="configs.mute_exec" />
      <number-field data-config-anchor="cfg-lock-timeout_unlock" v-model="configs.timeout_unlock" label="解锁超时时间" placeholder="请输入解锁超时时间">
        <template #right-icon><span>毫秒</span></template>
      </number-field>
      <template v-if="alipay_support">
        <switch-cell data-config-anchor="cfg-lock-start_alipay_by_url" title="通过url方式打开森林" v-model="configs.start_alipay_by_url" />
        <tip-block>仅限在支付宝账号管理-登录设置-开启可信设备自动登录后才有效，否则需要密码登录，无法使用此功能自动登录</tip-block>
        <switch-cell data-config-anchor="cfg-lock-multi_device_login" title="多设备自动登录" v-model="configs.multi_device_login" />
        <switch-cell data-config-anchor="cfg-lock-is_alipay_locked" title="支付宝是否锁定" v-model="configs.is_alipay_locked" />
        <van-field data-config-anchor="cfg-lock-alipay_lock_password" v-if="configs.is_alipay_locked" v-model="configs.alipay_lock_password" label="手势密码" placeholder="请输入手势密码对应的九宫格数字" type="password" input-align="right" />
      </template>
      <switch-cell data-config-anchor="cfg-lock-auto_set_brightness" title="锁屏启动设置最低亮度" v-model="configs.auto_set_brightness" />
      <tip-block>启用佛系模式之后，如果屏幕未锁定，则认定手机正在使用中，自动延迟五分钟，等待下次运行时状态为已锁屏才继续运行。由其他脚本触发的不受此模式限制</tip-block>
      <switch-cell data-config-anchor="cfg-lock-buddha_like_mode" title="启用佛系模式" v-model="configs.buddha_like_mode" />
      <switch-cell data-config-anchor="cfg-lock-dismiss_dialog_if_locked" title="锁屏启动关闭弹窗提示" v-model="configs.dismiss_dialog_if_locked" />
      <switch-cell data-config-anchor="cfg-lock-check_device_posture" title="锁屏启动时检测设备传感器" label="检测是否在裤兜内，防止误触" v-model="configs.check_device_posture" />
      <template  v-if="configs.check_device_posture">
        <switch-cell data-config-anchor="cfg-lock-check_distance" title="同时校验距离传感器" label="部分设备数值不准默认关闭" v-model="configs.check_distance" />
        <tip-block>z轴重力加速度阈值（绝对值小于该值时判定为在兜里）</tip-block>
        <tip-block>x: {{device.pos_x | toFixed3}} y: {{device.pos_y | toFixed3}} z: {{device.pos_z | toFixed3}} 距离传感器：{{device.distance}}</tip-block>
        <number-field data-config-anchor="cfg-lock-posture_threshold_z" v-if="configs.check_device_posture" v-model="configs.posture_threshold_z" error-message-align="right" :error-message="validationError.posture_threshold_z" label="加速度阈值" placeholder="请输入加速度阈值" />
      </template>
      <switch-cell data-config-anchor="cfg-lock-auto_lock" title="自动锁屏" label="脚本执行完毕后自动锁定屏幕" v-model="configs.auto_lock" />
      <template v-if="configs.auto_lock && !configs.hasRootPermission">
        <tip-block>安卓9以上支持通过无障碍服务直接锁屏；低版本的需要通过模拟点击的方式自动锁屏，默认仅支持MIUI12+（在控制中心下拉放置锁屏快捷按钮然后配置坐标），其他系统需要自行扩展实现：extends/LockScreen.js</tip-block>
        <number-field data-config-anchor="cfg-lock-lock_x" v-model="configs.lock_x" label="横坐标位置" placeholder="请输入横坐标位置" />
        <number-field data-config-anchor="cfg-lock-lock_y" v-model="configs.lock_y" label="纵坐标位置" placeholder="请输入纵坐标位置" />
      </template>
      <tip-block>设置脚本运行的最低电量(充电时不受限制)，防止早晨低电量持续运行导致自动关机，发生意外情况，比如闹钟歇菜导致上班迟到等情况。如不需要设置为0即可</tip-block>
      <number-field data-config-anchor="cfg-lock-battery_keep_threshold" v-model="configs.battery_keep_threshold" label="脚本可运行的最低电量" label-width="12em" placeholder="请输入最低电量" />
    </van-cell-group>
  </div>`
}

/**
 * 悬浮窗设置
 */
const FloatyConfig = {
  mixins: [mixin_common],
  data () {
    return {
      configs: {
        bang_offset: -90,
        auto_set_bang_offset: true,
        min_floaty_color: '',
        min_floaty_text_size: '',
        min_floaty_x: '',
        min_floaty_y: '',
        not_lingering_float_window: true,
        release_screen_capture_when_waiting: false,
        not_setup_auto_start: true,
        disable_all_auto_start: true,
      },
      validations: {
        min_floaty_color: VALIDATOR.COLOR,
      }
    }
  },
  computed: {
    computedFloatyTextColor: function () {
      if (/#[\dabcdef]{6}/i.test(this.configs.min_floaty_color)) {
        return this.configs.min_floaty_color
      } else {
        return ''
      }
    },
  },
  template: `
  <div>
    <van-cell-group>
      <swipe-color-input-field data-config-anchor="cfg-floaty-min_floaty_color" label="悬浮窗颜色" :error-message="validationError.min_floaty_color" v-model="configs.min_floaty_color" placeholder="悬浮窗颜色值 #FFFFFF"/>
      <number-field data-config-anchor="cfg-floaty-min_floaty_text_size" v-model="configs.min_floaty_text_size" label-width="8em" label="悬浮窗字体大小" placeholder="请输入悬浮窗字体大小" >
        <template #right-icon><span>sp</span></template>
      </number-field>
      <number-field data-config-anchor="cfg-floaty-min_floaty_x" v-model="configs.min_floaty_x" label="悬浮窗位置X" placeholder="请输入悬浮窗横坐标位置" />
      <number-field data-config-anchor="cfg-floaty-min_floaty_y" v-model="configs.min_floaty_y" label="悬浮窗位置Y" placeholder="请输入悬浮窗纵坐标位置" />
      <tip-block>刘海屏或者挖孔屏悬浮窗显示位置和实际目测位置不同，需要施加一个偏移量，一般是负值，脚本运行时会自动设置，非异形屏请自行修改为0</tip-block>
      <switch-cell data-config-anchor="cfg-floaty-auto_set_bang_offset" title="下次执行时重新识别" v-model="configs.auto_set_bang_offset" />
      <number-field data-config-anchor="cfg-floaty-bang_offset" v-if="!configs.auto_set_bang_offset" v-model="configs.bang_offset" label="偏移量" label-width="12em" />
      <van-cell center title="偏移量" v-else>
        <span>下次执行时重新识别</span>
      </van-cell>
      <switch-cell data-config-anchor="cfg-floaty-not_setup_auto_start" title="不自动设置定时任务" label="是否在脚本执行完成后不自动设置定时任务，仅保留倒计时悬浮窗" title-style="flex:3;" v-model="configs.not_setup_auto_start" />
      <switch-cell data-config-anchor="cfg-floaty-disable_all_auto_start" v-if="configs.not_setup_auto_start" title="完全关闭定时任务功能" label="完全禁止脚本设置定时任务，只保留部分延迟机制的定时任务" title-style="flex:3;" v-model="configs.disable_all_auto_start" />
      <switch-cell data-config-anchor="cfg-floaty-not_lingering_float_window" v-if="!configs.not_setup_auto_start" title="不驻留前台" label="是否在脚本执行完成后不驻留前台，关闭倒计时悬浮窗" title-style="flex:3;" v-model="configs.not_lingering_float_window" />
      <switch-cell data-config-anchor="cfg-floaty-release_screen_capture_when_waiting" v-if="!configs.not_setup_auto_start && !configs.not_lingering_float_window" title="释放截图权限"
        label="是否在脚本显示悬浮窗倒计时等待时释放截图权限，可以降低等待时的CPU占用率，启用后等待时间大于5分钟才会释放"
        title-style="flex:3;" v-model="configs.release_screen_capture_when_waiting" />
    </van-cell-group>
  </div>`
}

/**
 * 日志配置
 */
const LogConfig = {
  mixins: [mixin_common],
  data () {
    return {
      configs: {
        is_pro: false,
        show_debug_log: true,
        show_engine_id: true,
        save_log_file: true,
        // 日志保留天数
        log_saved_days: 3,
        back_size: '1024',
        async_save_log_file: true,
        console_log_maximum_size: 1500,
        // 不显示悬浮窗日志
        do_not_show_floaty_log: true,
      }
    }
  },
  methods: {
    showLogs: function () {
      $app.invoke('showLogs', {})
    },
    showAutoJSLogs: function () {
      $app.invoke('openConsole', {})
    }
  },
  template: `
  <div>
    <tip-block>
      <van-button data-config-anchor="cfg-log-showlogs" style="margin-left: 0.4rem;margin-right:0.4rem" plain hairline type="primary" size="mini" @click="showLogs">查看脚本日志</van-button>
      仅提供脚本所维护的日志信息，如遇报错请查看AutoJS软件自带日志
      <van-button data-config-anchor="cfg-log-showautojslogs" style="margin-left: 0.4rem;margin-right:0.4rem" plain hairline type="primary" size="mini" @click="showAutoJSLogs">查看AutoJS日志</van-button>
    </tip-block>
    <van-cell-group>
      <tip-block v-if="!configs.is_pro">控制台保留的日志行数，避免运行时间长后保留太多的无用日志，导致内存浪费</tip-block>
      <number-field data-config-anchor="cfg-log-console_log_maximum_size" v-if="!configs.is_pro" v-model="configs.console_log_maximum_size" label="控制台日志最大保留行数" label-width="12em" />
      <tip-block>日志悬浮窗会有一定的性能影响，如果手机发热卡顿，或者不需要显示，可以选择开启隐藏日志悬浮窗</tip-block>
      <switch-cell data-config-anchor="cfg-log-do_not_show_floaty_log" title="是否隐藏日志悬浮窗" v-model="configs.do_not_show_floaty_log" />
      <switch-cell data-config-anchor="cfg-log-show_debug_log" title="是否显示debug日志" v-model="configs.show_debug_log" />
      <switch-cell data-config-anchor="cfg-log-show_engine_id" title="是否显示脚本引擎id" v-model="configs.show_engine_id" />
      <switch-cell data-config-anchor="cfg-log-save_log_file" title="是否保存日志到文件" v-model="configs.save_log_file" />
      <number-field data-config-anchor="cfg-log-back_size" v-if="configs.save_log_file" v-model="configs.back_size" label="日志文件滚动大小" label-width="8em" placeholder="请输入单个文件最大大小" >
        <template #right-icon><span>KB</span></template>
      </number-field>
      <number-field data-config-anchor="cfg-log-log_saved_days" v-if="configs.save_log_file" v-model="configs.log_saved_days" label="日志文件保留天数" label-width="8em" placeholder="请输入日志文件保留天数" >
        <template #right-icon><span>天</span></template>
      </number-field>
      <switch-cell data-config-anchor="cfg-log-async_save_log_file" title="是否异步保存日志到文件" v-model="configs.async_save_log_file" />
    </van-cell-group>
  </div>`
}


/**
 * 高级设置
 */
const AdvanceCommonConfig = {
  mixins: [mixin_common],
  data () {
    return {
      activeNames: [],
      enabledServices: 'com.taobao.idlefishs.modify.opencv4/org.autojs.autojs.timing.work.AlarmManagerProvider:com.taobao.idlefishs.modify.opencv4/org.autojs.autojs.timing.work.AlarmManagerProvider:com.taobao.idlefishs.modify.opencv4/org.autojs.autojs.timing.work.AlarmManagerProvider',
      configs: {
        show_summary_notice: true,
        auto_set_bang_offset: false,
        single_script: true,
        auto_restart_when_crashed: true,
        useCustomScrollDown: true,
        bottomHeight: null,
        other_accessisibility_services: '',
        // 截图相关
        async_waiting_capture: true,
        capture_waiting_time: 500,
        capture_screen_gap: 10,
        request_capture_permission: true,
        capture_permission_button: 'START NOW|立即开始|允许',
        is_pro: false,
        enable_call_state_control: true,
      }
    }
  },
  computed: {
    accessibilityServices: function () {
      if (!this.configs.other_accessisibility_services || this.configs.other_accessisibility_services.length == 0) {
        return []
      }
      return this.configs.other_accessisibility_services.split(':')
    },
    enabledAccessibilityServices: function () {
      if (!this.enabledServices || this.enabledServices.length == 0) {
        return []
      }
      return this.enabledServices.split(':')
    },
  },
  methods: {
    doAuthADB: function () {
      $app.invoke('doAuthADB', {})
      let _this = this
      setTimeout(() => {
        _this.getEnabledServices()
      }, 2000)
    },
    copyText: function (text) {
      console.log('复制文本：', text)
      $app.invoke('copyText', { text })
    },
    getEnabledServices: function () {
      $nativeApi.request('getEnabledServices', {}).then(resp => {
        this.enabledServices = resp.enabledServices
      })
    }
  },
  mounted() {
    this.getEnabledServices()
  },
  template: `
  <div>
    <van-cell-group>
      <tip-block>脚本执行完毕显示一个通知，展示当前执行次数，总收集能量值等信息</tip-block>
      <switch-cell data-config-anchor="cfg-common-show_summary_notice" title="执行完毕后显示通知" v-model="configs.show_summary_notice" />
      <tip-block>当需要使用多个脚本时不要勾选（如同时使用我写的蚂蚁庄园脚本），避免抢占前台</tip-block>
      <switch-cell data-config-anchor="cfg-common-single_script" title="是否单脚本运行" v-model="configs.single_script" />
      <tip-block>刘海屏或者挖孔屏悬浮窗显示位置和实际目测位置不同，需要施加一个偏移量，一般是负值，脚本运行时会自动设置，非异形屏请自行修改为0</tip-block>
      <switch-cell data-config-anchor="cfg-common-auto_set_bang_offset" title="下次执行时重新识别" v-model="configs.auto_set_bang_offset" />
      <number-field data-config-anchor="cfg-common-bang_offset" v-if="!configs.auto_set_bang_offset" v-model="configs.bang_offset" label="偏移量" label-width="12em" />
      <van-cell center title="偏移量" v-else>
        <span>下次执行时重新识别</span>
      </van-cell>
      <tip-block>AutoJS有时候会莫名其妙的崩溃，但是授权了自启动权限之后又会自动启动。开启该选项之后会创建一个广播事件的定时任务，
        当脚本执行过程中AutoJS崩溃自启，将重新开始执行脚本。如果脚本执行完毕，则不会触发执行</tip-block>
      <switch-cell data-config-anchor="cfg-common-auto_restart_when_crashed" title="AutoJS崩溃自启后重启脚本" title-style="flex:2;" v-model="configs.auto_restart_when_crashed" />
      <tip-block>拥有ADB权限时，授权AutoJS无障碍权限的同时授权其他应用无障碍服务权限 多个服务用:分隔
        <van-button data-config-anchor="cfg-common-doauthadb" style="margin-left: 0.4rem" plain hairline type="primary" size="mini" @click="doAuthADB">触发授权</van-button>
      </tip-block>
      <van-field data-config-anchor="cfg-common-other_accessisibility_services" v-model="configs.other_accessisibility_services" label="无障碍服务service" label-width="10em" type="text" placeholder="请输入" input-align="right" stop-propagation />
      <van-collapse v-model="activeNames">
        <van-collapse-item title="查看无障碍服务列表" name="1">
          <van-divider content-position="left">当前设置的无障碍服务</van-divider>
          <van-cell v-if="accessibilityServices.length==0" title="无"/>
          <van-cell v-else v-for="service in accessibilityServices" :title="service" :key="service" style="overflow:auto;" />
          <van-divider content-position="left">当前已启用的无障碍服务</van-divider>
          <van-cell v-if="enabledAccessibilityServices.length==0" title="无"/>
          <van-cell v-else v-for="service in enabledAccessibilityServices" :title="service" :key="service" style="overflow:auto;">
            <template #right-icon>
              <van-button plain hairline type="primary" size="mini" style="margin-left: 0.3rem;width: 2rem;" @click="copyText(service)">复制</van-button>
            </template>
          </van-cell>
        </van-collapse-item>
      </van-collapse>
      <switch-cell data-config-anchor="cfg-common-usecustomscrolldown" title="是否使用模拟滑动" v-model="configs.useCustomScrollDown" />
      <template v-if="configs.useCustomScrollDown">
        <number-field data-config-anchor="cfg-common-bottomheight" v-model="configs.bottomHeight" label="模拟底部起始高度" label-width="8em" />
      </template>
      <tip-block>建议通过ADB授权自动获取截图权限，具体见常见问题，特别是高版本Android需要授权单个应用，目前没有做适配</tip-block>
      <switch-cell data-config-anchor="cfg-common-request_capture_permission" title="是否通过无障碍自动授权截图权限" title-style="width: 10em;flex:2;" v-model="configs.request_capture_permission" />
      <van-field data-config-anchor="cfg-common-capture_permission_button" v-if="configs.request_capture_permission" v-model="configs.capture_permission_button" label="确定按钮文本" type="text" placeholder="请输入确定按钮文本" input-align="right" />
      <tip-block>偶尔通过captureScreen获取截图需要等待很久，或者一直阻塞无法进行下一步操作，建议开启异步等待，然后设置截图等待时间</tip-block>
      <switch-cell data-config-anchor="cfg-common-async_waiting_capture" title="是否异步等待截图" v-model="configs.async_waiting_capture" />
      <number-field data-config-anchor="cfg-common-capture_waiting_time" v-if="configs.async_waiting_capture" v-model="configs.capture_waiting_time" label="获取截图超时时间" label-width="8em" placeholder="请输入超时时间" >
        <template #right-icon><span>毫秒</span></template>
      </number-field>
      <tip-block>两次截图之间如果时间太短，会经常性导致截图超时，需要自行调试修改最小间隔时间，如果不需要间隔，则设置为0即可</tip-block>
      <number-field data-config-anchor="cfg-common-capture_screen_gap" v-model="configs.capture_screen_gap" label="获取截图最小间隔时间" label-width="12em" placeholder="请输入间隔时间" >
        <template #right-icon><span>毫秒</span></template>
      </number-field>
      <switch-cell data-config-anchor="cfg-common-enable_call_state_control" v-if="!configs.is_pro" title="是否通话时暂停脚本" title-style="width: 10em;flex:2;" label="需要授权AutoJS获取通话状态，Pro版暂时无法使用" v-model="configs.enable_call_state_control" />
    </van-cell-group>
  </div>`
}
/**
 * 前台应用白名单
 */
const SkipPackageConfig = {
  mixins: [mixin_common],
  data () {
    return {
      newSkipRunningPackage: '',
      newSkipRunningAppName: '',
      showAddSkipRunningDialog: false,
      configs: {
        warn_skipped_ignore_package: true,
        warn_skipped_too_much: true,
        skip_running_packages: [{ packageName: 'com.tony.test', appName: 'test' }, { packageName: 'com.tony.test2', appName: 'test2' }],
      }
    }
  },
  methods: {
    addSkipPackage: function () {
      this.newSkipRunningPackage = ''
      this.newSkipRunningAppName = ''
      this.showAddSkipRunningDialog = true
    },
    doAddSkipPackage: function () {
      if (!this.isNotEmpty(this.newSkipRunningAppName)) {
        vant.Toast('请输入应用名称')
        return
      }
      if (!this.isNotEmpty(this.newSkipRunningPackage)) {
        vant.Toast('请输入应用包名')
        return
      }
      if (this.addedSkipPackageNames.indexOf(this.newSkipRunningPackage) < 0) {
        this.configs.skip_running_packages.push({ packageName: this.newSkipRunningPackage, appName: this.newSkipRunningAppName })
      }
    },
    deleteSkipPackage: function (idx) {
      this.$dialog.confirm({
        message: '确认要删除' + this.configs.skip_running_packages[idx].packageName + '吗？'
      }).then(() => {
        this.configs.skip_running_packages.splice(idx, 1)
      }).catch(() => { })
    },
    handlePackageChange: function (payload) {
      this.newSkipRunningAppName = payload.appName
      this.newSkipRunningPackage = payload.packageName
    },
    syncSkipPackage: function () {
      $nativeApi.request('syncSkipPackages', { skip_running_packages: this.configs.skip_running_packages }).then(resp => {
        this.configs.skip_running_packages = resp.skip_running_packages
      })
    }
  },
  computed: {
    addedSkipPackageNames: function () {
      return this.configs.skip_running_packages.map(v => v.packageName)
    }
  },
  template: `
  <div>
    <van-divider content-position="left">
      前台应用白名单设置
      <van-button data-config-anchor="cfg-skip-package-addskippackage" style="margin-left: 0.4rem" plain hairline type="primary" size="mini" @click="addSkipPackage">增加</van-button>
      <van-button data-config-anchor="cfg-skip-package-syncskippackage" style="margin-left: 0.4rem" plain hairline type="primary" size="mini" @click="syncSkipPackage">从其他脚本同步</van-button>
    </van-divider>
    <van-cell-group>
      <switch-cell data-config-anchor="cfg-skip-package-warn_skipped_too_much" title="当前台白名单跳过次数过多时提醒" label="当白名单跳过3次之后会toast提醒，按音量下可以直接执行" title-style="width: 12em;flex:2;" v-model="configs.warn_skipped_too_much" />
      <switch-cell data-config-anchor="cfg-skip-package-warn_skipped_ignore_package" v-if="configs.warn_skipped_too_much" title="是否无视前台包名" title-style="width: 10em;flex:2;" label="默认情况下包名相同且重复多次时才提醒，开启后连续白名单跳过三次即提醒（左滑可删除）" v-model="configs.warn_skipped_ignore_package" />
      <div style="min-height:10rem;overflow:scroll;padding:1rem;background:#f1f1f1;">
        <van-swipe-cell v-for="(skip,idx) in configs.skip_running_packages" :key="skip.packageName" stop-propagation>
          <van-cell :title="skip.appName" :label="skip.packageName" />
          <template #right>
            <van-button square type="danger" text="删除" @click="deleteSkipPackage(idx)" style="height: 100%"/>
          </template>
        </van-swipe-cell>
      </div>
    </van-cell-group>
    <van-dialog v-model="showAddSkipRunningDialog" show-cancel-button @confirm="doAddSkipPackage" :get-container="getContainer">
      <template #title>
        <installed-package-selector @value-change="handlePackageChange" :added-package-names="addedSkipPackageNames"/>
      </template>
      <van-field data-config-anchor="cfg-skip-package-newskiprunningappname" v-model="newSkipRunningAppName" placeholder="请输入应用名称" label="应用名称" />
      <van-field data-config-anchor="cfg-skip-package-newskiprunningpackage" v-model="newSkipRunningPackage" placeholder="请输入应用包名" label="应用包名" />
    </van-dialog>
  </div>`
}


/**
 * 视频应用设置
 */
const VideoPackageConfig = {
  mixins: [mixin_common],
  data () {
    return {
      newVideoPackage: '',
      newVideoAppName: '',
      showAddVideoPkgDialog: false,
      configs: {
        video_packages: [{ packageName: 'tv.danmaku.bili', appName: '哔哩哔哩' }],
      }
    }
  },
  methods: {
    addSkipPackage: function () {
      this.newVideoPackage = ''
      this.newVideoAppName = ''
      this.showAddVideoPkgDialog = true
    },
    doAddSkipPackage: function () {
      if (!this.isNotEmpty(this.newVideoAppName)) {
        vant.Toast('请输入应用名称')
        return
      }
      if (!this.isNotEmpty(this.newVideoPackage)) {
        vant.Toast('请输入应用包名')
        return
      }
      if (this.addedVideoPackageNames.indexOf(this.newVideoPackage) < 0) {
        this.configs.video_packages.push({ packageName: this.newVideoPackage, appName: this.newVideoAppName })
      }
    },
    deleteSkipPackage: function (idx) {
      this.$dialog.confirm({
        message: '确认要删除' + this.configs.video_packages[idx].packageName + '吗？'
      }).then(() => {
        this.configs.video_packages.splice(idx, 1)
      }).catch(() => { })
    },
    handlePackageChange: function (payload) {
      this.newVideoAppName = payload.appName
      this.newVideoPackage = payload.packageName
    },
    syncSkipPackage: function () {
      $nativeApi.request('syncVideoPackages', { video_packages: this.configs.video_packages }).then(resp => {
        this.configs.video_packages = resp.video_packages
      })
    }
  },
  computed: {
    addedVideoPackageNames: function () {
      return this.configs.video_packages.map(v => v.packageName)
    }
  },
  template: `
  <div>
    <van-divider content-position="left">
      视频应用设置
      <van-button data-config-anchor="cfg-video-package-addskippackage" style="margin-left: 0.4rem" plain hairline type="primary" size="mini" @click="addSkipPackage">增加</van-button>
      <van-button data-config-anchor="cfg-video-package-syncskippackage" style="margin-left: 0.4rem" plain hairline type="primary" size="mini" @click="syncSkipPackage">从其他脚本同步</van-button>
    </van-divider>
    <tip-block>在HyperOS下，如果视频应用在前台时会在小窗中打开应用，导致脚本执行异常，通过在下面设置视频应用包名，脚本将在判断包名后先打开手机首页再打开应用，避免在小窗中打开。</tip-block>
    <van-cell-group>
      <div style="min-height:10rem;overflow:scroll;padding:1rem;background:#f1f1f1;">
        <van-swipe-cell v-for="(skip,idx) in configs.video_packages" :key="skip.packageName" stop-propagation>
          <van-cell :title="skip.appName" :label="skip.packageName" />
          <template #right>
            <van-button square type="danger" text="删除" @click="deleteSkipPackage(idx)" style="height: 100%"/>
          </template>
        </van-swipe-cell>
      </div>
    </van-cell-group>
    <van-dialog v-model="showAddVideoPkgDialog" show-cancel-button @confirm="doAddSkipPackage" :get-container="getContainer">
      <template #title>
        <installed-package-selector @value-change="handlePackageChange" :added-package-names="addedVideoPackageNames"/>
      </template>
      <van-field data-config-anchor="cfg-video-package-newvideoappname" v-model="newVideoAppName" placeholder="请输入应用名称" label="应用名称" />
      <van-field data-config-anchor="cfg-video-package-newvideopackage" v-model="newVideoPackage" placeholder="请输入应用包名" label="应用包名" />
    </van-dialog>
  </div>`
}