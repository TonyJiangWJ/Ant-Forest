/**
 * 白名单设置
 */
const WhiteListConfig = {
  mixins: [mixin_common],
  data() {
    return {
      showAddWhiteDialog: false,
      newWhite: '',
      configs: {
        white_list: ['1', '2', '3'],
      }
    }
  },
  methods: {
    saveConfigs: function () {
      this.doSaveConfigs()
      $app.invoke('updateProtectList', { protectList: this.protectList })
    },
    addWhite: function () {
      this.newWhite = ''
      this.showAddWhiteDialog = true
    },
    doAddWhite: function () {
      if (this.isNotEmpty(this.newWhite) && this.configs.white_list.indexOf(this.newWhite) < 0) {
        this.configs.white_list.push(this.newWhite)
      }
    },
    deleteWhite: function (idx) {
      this.$dialog.confirm({
        message: '确认要删除' + this.configs.white_list[idx] + '吗？'
      }).then(() => {
        this.configs.white_list.splice(idx, 1)
      }).catch(() => { })
    },
  },
  template: `
  <div>
    <van-divider content-position="left">
      白名单设置（左滑可删除）
      <van-button data-config-anchor="cfg-white-addwhite" style="margin-left: 0.4rem" plain hairline type="primary" size="mini" @click="addWhite">增加</van-button>
    </van-divider>
    <tip-block>配置不收取的好友</tip-block>
    <van-cell-group>
      <div style="overflow:scroll;padding:1rem;background:#f1f1f1;">
      <van-swipe-cell v-for="(white,idx) in configs.white_list" :key="white" stop-propagation>
        <van-cell :title="white" />
        <template #right>
          <van-button square type="danger" text="删除" @click="deleteWhite(idx)" />
        </template>
      </van-swipe-cell>
      </div>
    </van-cell-group>
    <van-dialog v-model="showAddWhiteDialog" title="增加白名单" show-cancel-button @confirm="doAddWhite" :get-container="getContainer">
      <van-field data-config-anchor="cfg-white-newwhite" v-model="newWhite" placeholder="请输入好友昵称" label="好友昵称" />
    </van-dialog>
  </div>
  `
}
/**
 * 浇水设置
 */
const WaterBackConfig = {
  mixins: [mixin_common],
  data() {
    return {
      showAddWateringBlackDialog: false,
      showTargetWateringAmount: false,
      wateringAmountColumns: [10, 18, 33, 66],
      newBlack: '',
      configs: {
        wateringBack: true,
        wateringThreshold: null,
        targetWateringAmount: null,
        wateringBlackList: [],
      },
      validations: {
        wateringThreshold: VALIDATOR.P_INT
      }
    }
  },
  methods: {
    addBlack: function () {
      this.newBlack = ''
      this.showAddWateringBlackDialog = true
    },
    doAddBlack: function () {
      if (this.isNotEmpty(this.newBlack) && this.configs.wateringBlackList.indexOf(this.newBlack) < 0) {
        this.configs.wateringBlackList.push(this.newBlack)
      }
    },
    deleteWaterBlack: function (idx) {
      this.$dialog.confirm({
        message: '确认要删除' + this.configs.wateringBlackList[idx] + '吗？'
      }).then(() => {
        this.configs.wateringBlackList.splice(idx, 1)
      }).catch(() => { })
    },
    selectedTargetAmount: function (val) {
      console.log(val)
      if (parseInt(val) > this.configs.wateringThreshold) {
        this.$toast('回馈数量大于浇水阈值，请重新选择')
      } else {
        this.showTargetWateringAmount = false
        this.configs.targetWateringAmount = val
      }
    },
  },
  template: `
  <div>
    <van-divider content-position="left">浇水设置</van-divider>
    <van-cell-group>
      <switch-cell data-config-anchor="cfg-water-wateringback" :title="getLabelByConfigKey('wateringBack')" v-model="configs.wateringBack" />
      <template v-if="configs.wateringBack">
        <van-field data-config-anchor="cfg-water-wateringthreshold" v-model="configs.wateringThreshold" :label="getLabelByConfigKey('wateringThreshold')" placeholder="请输入浇水阈值" label-width="8em" type="text" input-align="right" />
        <van-cell center :title="getLabelByConfigKey('targetWateringAmount')" :value="configs.targetWateringAmount" @click="showTargetWateringAmount=true" />
        <van-popup v-model="showTargetWateringAmount" position="bottom" :style="{ height: '30%' }">
          <van-picker show-toolbar :title="getLabelByConfigKey('wateringBlackList')" :columns="wateringAmountColumns" :default-index="0" @confirm="selectedTargetAmount" />
        </van-popup>
        <van-divider content-position="left">
          浇水黑名单设置
          <van-button data-config-anchor="cfg-water-addblack" style="margin-left: 0.4rem" plain hairline type="primary" size="mini" @click="addBlack">增加</van-button>
        </van-divider>
        <van-cell-group>
          <div style="overflow:scroll;padding:1rem;background:#f1f1f1;">
          <van-swipe-cell v-for="(black,idx) in configs.wateringBlackList" :key="black" stop-propagation>
            <van-cell :title="black" />
            <template #right>
              <van-button square type="danger" text="删除" @click="deleteWaterBlack(idx)" />
            </template>
          </van-swipe-cell>
          </div>
        </van-cell-group>
      </template>
    </van-cell-group>
    <van-dialog v-model="showAddWateringBlackDialog" title="增加浇水黑名单" show-cancel-button @confirm="doAddBlack" :get-container="getContainer">
      <van-field data-config-anchor="cfg-water-newblack" v-model="newBlack" placeholder="请输入好友昵称" label="好友昵称" />
    </van-dialog>
  </div>
  `
}
/**
 * 保护罩设置
 */
const ProtectedListConfig = {
  mixins: [mixin_common],
  data() {
    return {
      protectList: [{ name: 'friendName', timeout: '2021-01-25 23:23:23' }],
      newProtectedName: '',
      expireTime: '',
      currentDate: new Date(),
      showAddProtectedDialog: false,
      editProtected: false,
      editProtectedIdx: -1
    }
  },
  methods: {
    saveConfigs: function () {
      $app.invoke('updateProtectList', { protectList: this.protectList })
    },
    addProtected: function () {
      this.newProtectedName = ''
      this.expireTime = new Date()
      this.showAddProtectedDialog = true
      this.editProtected = false
    },
    changeProtect: function (idx) {
      this.newProtectedName = this.protectList[idx].name
      this.expireTime = new Date(this.protectList[idx].timeout.replace(/-/g,'/'))
      this.showAddProtectedDialog = true
      this.editProtected = true
      this.editProtectedIdx = idx
    },
    doAddProtected: function () {
      if (this.newProtectedName && this.expireTime) {
        console.log('name:', this.newProtectedName, 'time:', this.expireTime)
        if (this.editProtected) {
          this.editProtected = false
          this.protectList[this.editProtectedIdx].timeout = formatDate(this.expireTime)
          return
        }
        if (this.protectList.filter(v => v.name === this.newProtectedName).length > 0) {
          this.$notify({ message: '该好友已在白名单中', type: 'warning'})
          return
        }
        this.protectList.push({
          name: this.newProtectedName,
          timeout: formatDate(this.expireTime)
        })
      } else {
        this.showAddProtectedDialog = true
      }
    },
    beforeProtectedClose: function (action, done) {
      if (action === 'confirm') {
        let pass = true
        if (!(this.newProtectedName && this.expireTime)) {
          this.$notify({ message: '请输入好友昵称和过期时间', type: 'warning'})
          pass = false
        }
        done(pass)
      } else {
        done()
      }
    },
    deleteProtect: function (idx) {
      this.$dialog.confirm({
        message: '确认要删除' + this.protectList[idx].name + '吗？'
      }).then(() => {
        $nativeApi.request('removeFromProtectList', { name: this.protectList[idx].name }).then(resp => {
          if (resp.success) {
            this.loadProtectedList()
          }
        })
      }).catch(() => { })
    },
    loadProtectedList: function () {
      $nativeApi.request('loadProtectedList', {}).then(resp => {
        this.protectList = (resp.protectList || [])
        this.sortProtectList()
      })
    },
    sortProtectList: function () {
      this.protectList = this.protectList.sort((a,b)=> a.timeout > b.timeout ? 1 : -1)
    }
  },
  watch: {
    showAddProtectedDialog: {
      handler: function (v) {
        // 关闭弹窗时进行排序
        if (!v && this.protectList && this.protectList.length > 0) {
          this.sortProtectList()
        }
      }
    }
  },
  mounted() {
    this.loadProtectedList()
  },
  template: `
  <div>
    <van-divider content-position="left">
      好友保护罩使用记录
      <van-button data-config-anchor="cfg-protect-addprotected" style="margin-left: 0.4rem" plain hairline type="primary" size="mini" @click="addProtected">增加</van-button>
    </van-divider>
    <van-cell-group>
      <div style="overflow:scroll;padding:1rem;background:#f1f1f1;">
        <van-swipe-cell v-for="(protectInfo,idx) in protectList" :key="protectInfo.name" stop-propagation>
          <van-cell :title="protectInfo.name" :label="'超时时间:' + protectInfo.timeout" />
          <template #right>
            <div style="display: flex;height: 100%;">
              <van-button square type="primary" text="修改" @click="changeProtect(idx)" style="height: 100%" />
              <van-button square type="danger" text="删除" @click="deleteProtect(idx)" style="height: 100%" />
            </div>
          </template>
        </van-swipe-cell>
      </div>
    </van-cell-group>
    <van-dialog v-model="showAddProtectedDialog" show-cancel-button @confirm="doAddProtected" :get-container="getContainer" title="增加保护罩使用好友" :before-close="beforeProtectedClose">
      <van-field data-config-anchor="cfg-protect-newprotectedname" v-model="newProtectedName" placeholder="请输入好友昵称" label="好友昵称" :readonly="editProtected" />
      <van-datetime-picker v-model="expireTime" type="datetime" title="请选择保护罩到期时间" :min-date="currentDate" :show-toolbar="false"/>
    </van-dialog>
  </div>
  `
}

/**
 * 区域信息配置以及图像识别相关配置
 */
const RegionConfig = {
  mixins: [mixin_common],
  data() {
    return {
      mounted: false,
      hough_config: false,
      configs: {
        // 排行榜校验区域
        rank_check_left: null,
        rank_check_top: null,
        rank_check_width: null,
        rank_check_height: null,
        // 能量球所在范围
        auto_detect_tree_collect_region: true,
        tree_collect_left: null,
        tree_collect_top: null,
        tree_collect_width: null,
        tree_collect_height: null,
        // 底部校验区域
        checkBottomBaseImg: true,
        friendListScrollTime: 15,
        bottom_check_left: 200,
        bottom_check_top: 200,
        bottom_check_width: 20,
        bottom_check_height: 20,
        bottom_check_gray_color: '#999999',
        // 逛一逛按钮区域
        stroll_button_regenerate: true,
        regenerate_stroll_button_every_loop: false,
        stroll_button_left: null,
        stroll_button_top: null,
        stroll_button_width: null,
        stroll_button_height: null,
        // 区域信息字符串
        stroll_button_region: '',
        rank_check_region: '',
        bottom_check_region: '',
        tree_collect_region: '',
        skip_own_watering_ball: true,
        hough_param1: null,
        hough_param2: null,
        hough_min_radius: null,
        hough_max_radius: null,
        hough_min_dst: null,
        // 取色识别配置
        can_collect_color_lower: '#12905F',
        can_collect_color_upper: '#2EA178',
        collectable_lower: '#89d600',
        collectable_upper: '#ffff14',
        water_lower: '#caa50e',
        water_upper: '#ffede2',
      },
      validations: {
        stroll_button_region: VALIDATOR.REGION,
        rank_check_region: VALIDATOR.REGION,
        bottom_check_region: VALIDATOR.REGION,
        tree_collect_region: VALIDATOR.REGION,
        bottom_check_gray_color: VALIDATOR.COLOR,
        can_collect_color_lower: VALIDATOR.COLOR,
        can_collect_color_upper: VALIDATOR.COLOR,
        collectable_lower: VALIDATOR.COLOR,
        collectable_upper: VALIDATOR.COLOR,
        helpable_lower: VALIDATOR.COLOR,
        helpable_upper: VALIDATOR.COLOR,
      }
    }
  },
  methods: {
    loadConfigs: function () {
      // 浏览器测试时使用
      this.configs.stroll_button_region = this.configs.stroll_button_left + ',' + this.configs.stroll_button_top + ',' + this.configs.stroll_button_width + ',' + this.configs.stroll_button_height
      this.configs.rank_check_region = this.configs.rank_check_left + ',' + this.configs.rank_check_top + ',' + this.configs.rank_check_width + ',' + this.configs.rank_check_height
      this.configs.bottom_check_region = this.configs.bottom_check_left + ',' + this.configs.bottom_check_top + ',' + this.configs.bottom_check_width + ',' + this.configs.bottom_check_height
      this.configs.tree_collect_region = this.configs.tree_collect_left + ',' + this.configs.tree_collect_top + ',' + this.configs.tree_collect_width + ',' + this.configs.tree_collect_height

      $app.invoke('loadConfigs', {}, config => {
        Object.keys(this.configs).forEach(key => {
          console.log('child load config key:[' + key + '] value: [' + config[key] + ']')
          this.$set(this.configs, key, config[key])
        })
        this.device.width = config.device_width
        this.device.height = config.device_height
        this.configs.stroll_button_region = this.configs.stroll_button_left + ',' + this.configs.stroll_button_top + ',' + this.configs.stroll_button_width + ',' + this.configs.stroll_button_height
        this.configs.rank_check_region = this.configs.rank_check_left + ',' + this.configs.rank_check_top + ',' + this.configs.rank_check_width + ',' + this.configs.rank_check_height
        this.configs.bottom_check_region = this.configs.bottom_check_left + ',' + this.configs.bottom_check_top + ',' + this.configs.bottom_check_width + ',' + this.configs.bottom_check_height
        this.configs.tree_collect_region = this.configs.tree_collect_left + ',' + this.configs.tree_collect_top + ',' + this.configs.tree_collect_width + ',' + this.configs.tree_collect_height
        this.mounted = true
      })
    },
    showRealVisual: function () {
      $app.invoke('showRealtimeVisualConfig', {})
    },
    openGrayDetector: function () {
      $app.invoke('openGrayDetector', {})
    },
  },
  computed: {
    strollButtonRegion: function () {
      return this.configs.stroll_button_region
    },
    rankCheckRegion: function () {
      return this.configs.rank_check_region
    },
    bottomCheckRegion: function () {
      return this.configs.bottom_check_region
    },
    treeCollectRegion: function () {
      return this.configs.tree_collect_region
    },
    visualConfigs: function () {
      return {
        // 排行榜校验区域
        rank_check_left: this.configs.rank_check_left,
        rank_check_top: this.configs.rank_check_top,
        rank_check_width: this.configs.rank_check_width,
        rank_check_height: this.configs.rank_check_height,
        // 能量球所在范围
        tree_collect_left: this.configs.tree_collect_left,
        tree_collect_top: this.configs.tree_collect_top,
        tree_collect_width: this.configs.tree_collect_width,
        tree_collect_height: this.configs.tree_collect_height,
        // 底部校验区域
        bottom_check_left: this.configs.bottom_check_left,
        bottom_check_top: this.configs.bottom_check_top,
        bottom_check_width: this.configs.bottom_check_width,
        bottom_check_height: this.configs.bottom_check_height,
        // 逛一逛按钮区域
        stroll_button_left: this.configs.stroll_button_left,
        stroll_button_top: this.configs.stroll_button_top,
        stroll_button_width: this.configs.stroll_button_width,
        stroll_button_height: this.configs.stroll_button_height,
      }
    },
  },
  watch: {
    strollButtonRegion: function () {
      if (this.mounted && this.validations.stroll_button_region.validate(this.strollButtonRegion)) {
        let match = /^(\d+)\s*,(\d+)\s*,(\d+)\s*,(\d+)\s*$/.exec(this.strollButtonRegion)
        this.configs.stroll_button_left = parseInt(match[1])
        this.configs.stroll_button_top = parseInt(match[2])
        this.configs.stroll_button_width = parseInt(match[3])
        this.configs.stroll_button_height = parseInt(match[4])
      }
    },
    rankCheckRegion: function () {
      if (this.mounted && this.validations.rank_check_region.validate(this.rankCheckRegion)) {
        let match = /^(\d+)\s*,(\d+)\s*,(\d+)\s*,(\d+)\s*$/.exec(this.rankCheckRegion)
        this.configs.rank_check_left = parseInt(match[1])
        this.configs.rank_check_top = parseInt(match[2])
        this.configs.rank_check_width = parseInt(match[3])
        this.configs.rank_check_height = parseInt(match[4])
      }
    },
    bottomCheckRegion: function () {
      if (this.mounted && this.validations.bottom_check_region.validate(this.bottomCheckRegion)) {
        let match = /^(\d+)\s*,(\d+)\s*,(\d+)\s*,(\d+)\s*$/.exec(this.bottomCheckRegion)
        this.configs.bottom_check_left = parseInt(match[1])
        this.configs.bottom_check_top = parseInt(match[2])
        this.configs.bottom_check_width = parseInt(match[3])
        this.configs.bottom_check_height = parseInt(match[4])
      }
    },
    treeCollectRegion: function () {
      if (this.mounted && this.validations.tree_collect_region.validate(this.treeCollectRegion)) {
        let match = /^(\d+)\s*,(\d+)\s*,(\d+)\s*,(\d+)\s*$/.exec(this.treeCollectRegion)
        this.configs.tree_collect_left = parseInt(match[1])
        this.configs.tree_collect_top = parseInt(match[2])
        this.configs.tree_collect_width = parseInt(match[3])
        this.configs.tree_collect_height = parseInt(match[4])
      }
    },
    // 变更区域信息，用于实时展示
    visualConfigs: {
      handler: function (v) {
        console.log('区域信息变更 触发消息')
        $app.invoke('saveConfigs', v)
      },
      deep: true
    },
  },
  template: `
  <div>
    <div ref="top-block"></div>
    <tip-block>在收集设置中打开YOLO检测，则可以不用再配置以下区域信息数据</tip-block>
    <van-divider content-position="left">
      图像分析相关
      <van-button data-config-anchor="cfg-region-showrealvisual" style="margin-left: 0.4rem" plain hairline type="primary" size="mini" @click="showRealVisual">实时查看区域配置</van-button>
    </van-divider>
    <tip-block>区域输入框左滑可以通过滑块输入数值，也可以通过取色工具获取目标区域信息：<van-button data-config-anchor="cfg-region-opengraydetector" style="margin-left: 0.4rem" plain hairline type="primary" size="mini" @click="openGrayDetector">打开取色工具</van-button></tip-block>
    <region-input-field data-config-anchor="cfg-region-stroll_button_region" v-if="!configs.stroll_button_regenerate"
      :device-height="device.height" :device-width="device.width"
      :error-message="validationError.stroll_button_region"
      v-model="configs.stroll_button_region" label="逛一逛按钮区域" label-width="10em" />
    <van-field :readonly="true" v-else value="下次运行时重新识别" label="逛一逛按钮区域" label-width="10em" type="text" input-align="right" />
    <tip-block v-if="configs.stroll_button_regenerate">重新识别逛一逛按钮需要基于图片查找，默认图片为1080P，其他分辨率请自行在【查找图片设置】中修改逛一逛按钮的图片</tip-block>
    <switch-cell data-config-anchor="cfg-region-stroll_button_regenerate" title="下次运行时重新识别" v-model="configs.stroll_button_regenerate" />
    <switch-cell data-config-anchor="cfg-region-regenerate_stroll_button_every_loop" title="每次运行时都重新识别" v-model="configs.regenerate_stroll_button_every_loop" />
    <van-cell-group>
      <switch-cell data-config-anchor="cfg-region-skip_own_watering_ball" title="跳过好友浇水能量球" label="开启后自己手动收取" v-model="configs.skip_own_watering_ball" />
      <region-input-field data-config-anchor="cfg-region-tree_collect_region" v-if="!configs.auto_detect_tree_collect_region"
        :device-height="device.height" :device-width="device.width"
        :error-message="validationError.tree_collect_region"
        v-model="configs.tree_collect_region" label="能量球所在区域" label-width="10em" />
      <van-field :readonly="true" v-else value="下次运行时重新识别" label="能量球所在区域" label-width="10em" type="text" input-align="right" />
      <switch-cell data-config-anchor="cfg-region-auto_detect_tree_collect_region" title="下次运行时重新识别" v-model="configs.auto_detect_tree_collect_region" />
      <switch-cell data-config-anchor="cfg-region-hough_config" title="霍夫变换进阶配置" label="如非必要请不要随意修改" v-model="hough_config" />
      <template v-if="hough_config">
        <number-field data-config-anchor="cfg-region-hough_param1" v-model="configs.hough_param1" label="param1" placeholder="留空使用默认配置" label-width="8em" />
        <number-field data-config-anchor="cfg-region-hough_param2" v-model="configs.hough_param2" label="param2" placeholder="留空使用默认配置" label-width="8em" />
        <number-field data-config-anchor="cfg-region-hough_min_radius" v-model="configs.hough_min_radius" label="最小球半径" placeholder="留空使用默认配置" label-width="8em" />
        <number-field data-config-anchor="cfg-region-hough_max_radius" v-model="configs.hough_max_radius" label="最大球半径" placeholder="留空使用默认配置" label-width="8em" />
        <number-field data-config-anchor="cfg-region-hough_min_dst" v-model="configs.hough_min_dst" label="球心最小距离" placeholder="留空使用默认配置" label-width="8em" />
      </template>
      <!--
      <region-input-field data-config-anchor="cfg-region-rank_check_region"
          :device-height="device.height" :device-width="device.width"
          :error-message="validationError.rank_check_region"
          v-model="configs.rank_check_region" label="排行榜校验区域" label-width="10em" />
      <switch-cell data-config-anchor="cfg-region-checkbottombaseimg" title="基于图像判断列表底部" v-model="configs.checkBottomBaseImg" />
      <template v-if="configs.checkBottomBaseImg">
        <region-input-field data-config-anchor="cfg-region-bottom_check_region"
          :device-height="device.height" :device-width="device.width"
          :error-message="validationError.bottom_check_region"
          v-model="configs.bottom_check_region" label="底部校验区域" label-width="10em" />
        <color-input-field data-config-anchor="cfg-region-bottom_check_gray_color" label="底部判断的灰度颜色值" label-width="10em"
          placeholder="可收取颜色值 #FFFFFF" :error-message="validationError.bottom_check_gray_color" v-model="configs.bottom_check_gray_color"/>
      </template>
      <template v-else>
        <tip-block>排行榜下拉的最大次数，使得所有数据都加载完，如果基于图像判断无效只能如此</tip-block>
        <van-field data-config-anchor="cfg-region-friendlistscrolltime" v-model="configs.friendListScrollTime" label="排行榜下拉次数" label-width="10em" type="text" placeholder="请输入排行榜下拉次数" input-align="right" />
      </template>
      <color-input-field data-config-anchor="cfg-region-can_collect_color_lower" label="列表中可收取的颜色起始值" label-width="12em"
            placeholder="可收取颜色值 #FFFFFF" :error-message="validationError.can_collect_color_lower" v-model="configs.can_collect_color_lower"/>
      <color-input-field data-config-anchor="cfg-region-can_collect_color_upper" label="列表中可收取的颜色结束值" label-width="12em"
            placeholder="可帮助颜色值 #FFFFFF" :error-message="validationError.can_collect_color_upper" v-model="configs.can_collect_color_upper"/>
      -->
      <tip-block>以下配置为执行优化使用，尽量不要修改除非出问题了</tip-block>
      <color-input-field data-config-anchor="cfg-region-collectable_lower" label="可收取颜色值起始值" label-width="10em" :error-message="validationError.collectable_lower" placeholder="颜色值 #FFFFFF" v-model="configs.collectable_lower"/>
      <color-input-field data-config-anchor="cfg-region-collectable_upper" label="可收取颜色值结束值" label-width="10em" :error-message="validationError.collectable_upper" placeholder="颜色值 #FFFFFF" v-model="configs.collectable_upper"/>
      <color-input-field data-config-anchor="cfg-region-water_lower" label="浇水球颜色值起始值" label-width="10em" :error-message="validationError.water_lower" placeholder="颜色值 #FFFFFF" v-model="configs.water_lower"/>
      <color-input-field data-config-anchor="cfg-region-water_upper" label="浇水球颜色值结束值" label-width="10em" :error-message="validationError.water_upper" placeholder="颜色值 #FFFFFF" v-model="configs.water_upper"/>
      <van-divider content-position="left">
        进阶配置
      </van-divider>
      <van-cell data-config-anchor="cfg-region-routerto" title="ocr配置" is-link @click="routerTo('/advance/region/ocr')" />
      <van-cell data-config-anchor="cfg-region-routerto-2" title="线程池配置" is-link @click="routerTo('/advance/region/threadPool')" />
    </van-cell-group>
  </div>
  `
}

const OcrConfig = {
  mixins: [mixin_common],
  data() {
    return {
      ocr_invoke_count: '已使用10次剩余490次',
      ocrPriorityOptions: [
        { text: '自动', value: 'auto' },
        { text: 'mlkit优先', value: 'mlkit' },
        { text: 'paddle优先', value: 'paddle' },
      ],
      configs: {
        // ocr相关
        useBaiduOcr: true,
        // 倒计时使用模拟OCR
        countdown_mock_ocr: true,
        ocrThreshold: null,
        autoSetThreshold: true,
        apiKey: '',
        secretKey: '',
        // 排行榜识别配置
        check_finger_by_pixels_amount: true,
        finger_img_pixels: 1800,
        local_ocr_priority: 'auto',
      }
    }
  },
  mounted() {
    $nativeApi.request('ocrInvokeCount', {}).then(resp => {
      this.ocr_invoke_count = resp
    })
  },
  template: `
  <div>
    <van-cell-group>
      <tip-block>默认使用多点找色方式识别列表中的小手，失效后请打开基于像素点个数判断是否可收取，这是一个阈值当像素点个数小于给定的值之后就判定为可收取</tip-block>
      <switch-cell data-config-anchor="cfg-ocr-check_finger_by_pixels_amount" title="基于像素点个数判断是否可收取" title-style="flex:2;" v-model="configs.check_finger_by_pixels_amount" />
      <number-field data-config-anchor="cfg-ocr-finger_img_pixels" v-if="configs.check_finger_by_pixels_amount" v-model="configs.finger_img_pixels" label="小手像素点个数" placeholder="小手像素点个数" label-width="8em" />
      <tip-block>本地OCR支持，目前主要为神奇海洋和排行榜倒计时使用。如果已安装mlkitOcr插件则自动使用mlkit，未安装则尝试PaddleOCR（需要修改版AutoJS支持）</tip-block>
      <van-cell title="本地OCR优先级">
        <template #right-icon>
          <van-dropdown-menu active-color="#1989fa" class="cell-dropdown">
            <van-dropdown-item v-model="configs.local_ocr_priority" :options="ocrPriorityOptions" />
          </van-dropdown-menu>
        </template>
      </van-cell>
      <tip-block>经过测试发现mlkitOcr识别倒计时并不太准确，可以选择Paddle优先或开启多点找色模拟OCR或百度OCR，这样排行榜中倒计时会获取的比较准确。神奇海洋不受此开关影响继续使用本地OCR</tip-block>
      <tip-block>倒计时识别准确性 百度OCR > Paddle > 模拟OCR > MlKit</tip-block>
      <tip-block>倒计时识别速度 模拟OCR > MlKit > Paddle > 百度OCR</tip-block>
      <switch-cell data-config-anchor="cfg-ocr-countdown_mock_ocr" title="是否启用模拟OCR倒计时" label-width="12em" v-model="configs.countdown_mock_ocr" />
      <tip-block>如果模拟识别不准确时可以看情况选择开启百度OCR方式（开启后模拟OCR自动失效），需要注意默认每天的免费次数是500次</tip-block>
      <switch-cell data-config-anchor="cfg-ocr-usebaiduocr" title="是否启用百度OCR倒计时" v-model="configs.useBaiduOcr" />
      <tip-block v-if="configs.useBaiduOcr">{{ocr_invoke_count}}</tip-block>
      <template v-if="configs.useBaiduOcr">
        <tip-block>请填写百度AI平台申请的API_KEY和SECRET_KEY</tip-block>
        <van-field data-config-anchor="cfg-ocr-apikey" v-model="configs.apiKey" label="" placeholder="apiKey" label-width="8em" type="text" input-align="right" />
        <van-field data-config-anchor="cfg-ocr-secretkey" v-model="configs.secretKey" label="" placeholder="secretKey" label-width="8em" type="password" input-align="right" />
      </template>
      <template v-if="configs.useBaiduOcr">
        <tip-block>通过图片中非白色的像素点阈值筛选当前图片是否进行OCR请求 理论上像素点越多数值越小 越有必要进行OCR识别 从而节省识别次数</tip-block>
        <switch-cell data-config-anchor="cfg-ocr-autosetthreshold" title="是否自动判断OCR像素阈值" v-model="configs.autoSetThreshold"/>
        <number-field data-config-anchor="cfg-ocr-ocrthreshold" v-model="configs.ocrThreshold" label="OCR像素阈值" placeholder="留空使用默认配置" label-width="8em" />
      </template>
    </van-cell-group>
  </div>`
}

const ThreadPoolConfig = {
  mixins: [mixin_common],
  data() {
    return {
      configs: {
        thread_pool_size: '5',
        thread_pool_max_size: '5',
        thread_pool_queue_size: '16',
        thread_pool_waiting_time: '5',
      }
    }
  },
  template: `
  <div>
    <van-cell-group>
      <tip-block>图像识别的线程池配置，如果过于卡顿，请调低线程池大小，同时增加线程池等待时间。</tip-block>
      <number-field data-config-anchor="cfg-thread-pool-thread_pool_size" v-model="configs.thread_pool_size" label="线程池大小" placeholder="留空使用默认配置" label-width="8em" />
      <number-field data-config-anchor="cfg-thread-pool-thread_pool_max_size" v-model="configs.thread_pool_max_size" label="线程池最大大小" placeholder="留空使用默认配置" label-width="8em" />
      <number-field data-config-anchor="cfg-thread-pool-thread_pool_queue_size" v-model="configs.thread_pool_queue_size" label="线程池等待队列大小" label-width="10em" placeholder="留空使用默认配置" />
      <number-field data-config-anchor="cfg-thread-pool-thread_pool_waiting_time" v-model="configs.thread_pool_waiting_time" label="线程池等待时间" placeholder="留空使用默认配置" label-width="8em" >
        <template #right-icon><span>秒</span></template>
      </number-field>
    </van-cell-group>
  </div>`
}