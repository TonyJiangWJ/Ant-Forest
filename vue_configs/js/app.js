/*
 * @Author: TonyJiangWJ
 * @Date: 2020-11-29 13:24:38
 * @Last Modified by: TonyJiangWJ
 * @Last Modified time: 2023-06-13 16:51:41
 * @Description: 
 */

function parseAllowLongPressCopyValue (value) {
  return value === 'true'
}
function readAllowLongPressCopySetting () {
  try { return parseAllowLongPressCopyValue(window.localStorage.getItem('allowLongPressCopy')) } catch (e) { return false }
}
function writeAllowLongPressCopySetting (enabled) {
  try { window.localStorage.setItem('allowLongPressCopy', enabled ? 'true' : 'false') } catch (e) { /* WebView may disable storage. */ }
}

Vue.use(vant);
let app = new Vue({
  router,
  store,
  el: '#app',
  data () {
    return {
      resourcePath: 'unknown',
      message: '',
      transitionName: 'view-pop',
      false: true,
      showBack: this.$route.path != '/',
      showMenuDialog: false,
      allowLongPressCopy: readAllowLongPressCopySetting(),
      showConfigSearch: false,
      configSearchScrollLocked: false,
      pendingSearchTarget: null,
      configSearchBusy: false,
      configSearchConsuming: false,
      configBackPending: false,
      routeTrail: [],
    }
  },
  beforeCreate: function () {
    // 页面实例不是 UI 状态，禁止 Vue 递归观测组件及其 $root 引用。
    ;['explicitConfigPage', 'aiConfigPage', 'configFieldsOwner'].forEach(key => {
      Object.defineProperty(this, key, { value: null, writable: true, configurable: true })
    })
    ;['push', 'replace'].forEach(method => {
      let original = this.$router[method].bind(this.$router)
      this.$router[method] = (...args) => {
        let navigation = { method: method }
        this._configNavigation = navigation
        let result
        try { result = original(...args) } catch (error) { this._configNavigation = null; throw error }
        if (result && result.then) result.then(() => {
          if (this._configNavigation === navigation) this._configNavigation = null
        }, () => { if (this._configNavigation === navigation) this._configNavigation = null })
        return result
      }
    })
  },
  methods: {
    invokeAutojsToast: function () {
      this.message = '点击触发toast'
      console.log('点击触发 toast')
      $app.invoke('toastLog', { message: 'Hello, this is from H5.' })
      this.message = '点击触发toast'
    },
    invokeAutojsCallback: function () {
      $app.invoke('callback', { message: 'invoke callback' }, (data) => {
        this.message = data.message
      })
    },
    clickedMenu: function (e) {
      e.stopPropagation()
      this.showMenuDialog = true
    },
    onAllowLongPressCopyChange: function (enabled) {
      this.allowLongPressCopy = enabled === true
      writeAllowLongPressCopySetting(this.allowLongPressCopy)
      window.__allowLongPressCopy = this.allowLongPressCopy
    },
    openConfigSearch: function (e) {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation()
      if (this.configSearchBusy) return
      this.configSearchScrollLocked = true
      this.showConfigSearch = true
    },
    closeConfigSearch: function () {
      if (this.configSearchBusy) return
      this.showConfigSearch = false
    },
    selectConfigSearchResult: function (item) {
      if (this.configSearchBusy || this.pendingSearchTarget || !item) return
      this.pendingSearchTarget = item
      this.configSearchBusy = true
      this.showConfigSearch = false
    },
    onConfigSearchOpened: function () {
      let drawer = this.$refs.configSearchDrawer
      if (drawer && typeof drawer.focusInput === 'function') drawer.focusInput()
    },
    onConfigSearchClosed: function () {
      let drawer = this.$refs.configSearchDrawer
      if (drawer && typeof drawer.blurInput === 'function') drawer.blurInput()
      this.configSearchScrollLocked = false
      if (this.configSearchConsuming) return Promise.resolve()
      let item = this.pendingSearchTarget
      this.pendingSearchTarget = null
      if (!item) {
        this.configSearchBusy = false
        return Promise.resolve()
      }
      this.configSearchConsuming = true
      let currentRoute = this.$route
      let navigation
      try {
        if (currentRoute.path !== item.route) {
          navigation = this.$router.push({ path: item.route, query: { focus: item.id } })
        } else if (String(currentRoute.query.focus || '') !== String(item.id)) {
          navigation = this.$router.replace({
            path: item.route,
            query: Object.assign({}, currentRoute.query, { focus: item.id })
          })
        } else {
          this.relocateCurrentConfigSearchTarget()
          navigation = Promise.resolve()
        }
      } catch (error) {
        navigation = Promise.reject(error)
      }
      let self = this
      return Promise.resolve(navigation).catch(function (error) {
        if (!error || error.name !== 'NavigationDuplicated') {
          if (self.$toast) self.$toast('暂时无法打开配置页面，请稍后重试')
          console.log('配置搜索导航失败', error)
        }
      }).then(function () {
        self.pendingSearchTarget = null
        self.configSearchBusy = false
        self.configSearchConsuming = false
      })
    },
    relocateCurrentConfigSearchTarget: function () {
      let view = this.$refs.configRouterView
      if (view && typeof view.relocateConfigSearchTarget === 'function') view.relocateConfigSearchTarget()
    },
    handleAndroidBack: function () {
      if (this.showConfigSearch) {
        this.closeConfigSearch()
        return true
      }
      if (this.showMenuDialog) {
        this.showMenuDialog = false
        return true
      }
      let page = this.explicitConfigPage || this.aiConfigPage
      if (page) {
        if (page.handleEditorBack && page.handleEditorBack()) return true
        this.requestConfigBack(page)
        return true
      }
      return false
    },
    navigateConfigBack: function () {
      if (this.routeTrail && this.routeTrail.length) this.$router.back()
      else if (this.$route.path !== '/') return this.$router.replace('/')
    },
    requestConfigBack: function (page) {
      if (this.configBackPending) return
      this.configBackPending = true
      let route = this.$route
      // 仅同步决定消费；等待用户选择不延迟原生桥接的 true 回执。
      return Promise.resolve().then(() => page.confirmLeave()).then(ok => {
        if (!ok || this.$route !== route || (this.explicitConfigPage !== page && this.aiConfigPage !== page)) return
        this._configBackNavigating = true
        let navigation = this.navigateConfigBack()
        if (navigation && navigation.then) return navigation
      }).catch(() => { this._configBackNavigating = false }).then(() => {
        if (!this._configBackNavigating) this.configBackPending = false
      })
    },
    onClickBack: function () {
      if (this.handleAndroidBack()) return
      this.navigateConfigBack()
    },
    resetDefaultConfigs: function () {
      let page = this.explicitConfigPage || this.aiConfigPage
      let route = this.$route
      let aiResetPermission = page ? page.confirmLeave() : Promise.resolve(true)
      return aiResetPermission.then(ok => {
        if (this.$route !== route) return
        if (!ok) {
          return
        }
        return $nativeApi.request('resetConfigs').then(resp => {
          if (resp && resp.success) {
            this.$store.commit('configChanged')
          } else if (!resp || !resp.cancelled) {
            this.$toast(resp && resp.error || '重置失败，请重新加载配置')
          }
        }).catch(() => this.$toast('重置失败，请重新加载配置'))
      })
    },
    resetPageConfigs: function () {
      let currentFields = this.$store.getters.getCurrentFields
      if (currentFields && currentFields.length > 0) {
        let page = this.explicitConfigPage || this.aiConfigPage
        let route = this.$route
        let aiPageResetPermission = page ? page.confirmLeave() : Promise.resolve(true)
        return aiPageResetPermission.then(ok => {
          if (this.$route !== route) return
          if (!ok) {
            return
          }
          return $nativeApi.request('resetPageConfigs', {
            resetFields: currentFields,
            prepend: this.$store.getters.getExtendPrepend
          }).then(resp => {
            if (resp && resp.success) {
              this.$store.commit('configChanged')
            } else if (!resp || !resp.cancelled) {
              this.$toast(resp && resp.error || '页面重置失败，请重新加载配置')
            }
          }).catch(() => this.$toast('页面重置失败，请重新加载配置'))
        })
      }
    },
    exportConfigs: function () {
      $app.invoke('exportConfigs')
    },
    restoreConfigs: function () {
      $app.invoke('restoreConfigs')
    },
    exportRuntimeStorage: function () {
      $app.invoke('exportRuntimeStorage')
    },
    restoreRuntimeStorage: function () {
      $app.invoke('restoreRuntimeStorage')
    },
    doUpdate: function () {
      $app.invoke('downloadUpdate')
    },
    getDialogContainer: function () {
      return document.querySelector('html')
    },
    registerResizeWindow: function () {
      $app.registerFunction('resizeWindow', ({ height, width }) => {
        let newHeight = window.innerWidth / width * height
        if (newHeight > currentHeight) {
          currentHeight = newHeight
          console.log('设置高度为：' + newHeight)
          document.getElementById('app').style.height = currentHeight + 'px'
        }
      })
    },
    registerAndroidBackHandler: function () {
      let self = this
      $app.registerFunction('onAndroidBack', function (request) {
        if (!request || !Number.isFinite(request.requestId) || !Number.isFinite(request.deadline) ||
            request.requestId <= (self._androidBackSerial || 0) || Date.now() >= request.deadline) return false
        self._androidBackSerial = request.requestId
        let route = self.$route
        let handled = !!(self.showConfigSearch || self.showMenuDialog || self.explicitConfigPage || self.aiConfigPage || route.path !== '/')
        let completed = false
        // 先取得原生一次消费回执，才允许关闭弹层、确认离开或导航。
        // accepted 后即归 H5 所有，回执迟到也不能再走原生超时路径。
        try {
          $app.invoke('claimAndroidBack', {
            requestId: request.requestId, deadline: request.deadline, handled: handled
          }, function (receipt) {
            if (completed || !receipt || receipt.requestId !== request.requestId) return
            completed = true
            if (receipt.accepted !== true || !handled || self.$route !== route) return
            if (!self.handleAndroidBack() && route.path !== '/') self.navigateConfigBack()
          })
        } catch (error) {
          completed = true
          console.log('返回桥接失败，等待原生降级', error)
        }
        return handled
      }, true)
    },
    delayRegisterIfBridgeNotReady: function () {
      if ($app.mock && !$app.delay_off) {
        console.log('bridge 未完成注册 等待')
        let self = this
        setTimeout(() => {
          self.delayRegisterIfBridgeNotReady()
        }, 10)
      }
      this.registerResizeWindow()
      this.registerAndroidBackHandler()
    }
  },
  computed: {
    menuTitle: function () {
      return this.$store.getters.getTitle || '配置管理'
    }
  },
  watch: {
    '$route': function (to, from) {
      let navigation = this._configNavigation
      this._configNavigation = null
      let previous = this.routeTrail[this.routeTrail.length - 1]
      if (navigation && navigation.method === 'replace') {
        // 替换当前项不产生新的来源，尤其是深链回首页的 fallback。
      } else if (navigation && navigation.method === 'push') {
        if (from.matched && from.matched.length) this.routeTrail.push(from.fullPath)
      } else if (previous === to.fullPath) this.routeTrail.pop()
      else this.routeTrail = [] // 未知历史不猜测为 push，避免回到外部或构造循环。
      this._configBackNavigating = false
      this.configBackPending = false
      if (this.showConfigSearch) this.showConfigSearch = false
      let drawer = this.$refs.configSearchDrawer
      if (drawer && typeof drawer.blurInput === 'function') drawer.blurInput()
      console.log('router changed from:', from.path, from.meta.index)
      console.log('router changed to:', to.path, to.meta.index)
      this.$store.commit('setIndex', to.meta.index)
      this.$store.commit('setTitle', to.meta.title || this.$store.getters.getTitleByPath(to.path))
      // this.transitionName = to.meta.index > from.meta.index ? 'view-push' : 'view-pop'
      this.transitionName = to.meta.index > from.meta.index ? 'slide-left' : 'slide-right'
      console.log('transitionName', this.transitionName)
      this.showBack = to.meta.index > 0
    },
  },
  mounted () {
    window.__allowLongPressCopy = this.allowLongPressCopy
    window.isLongPressCopyAllowed = function () { return window.__allowLongPressCopy === true }
    this.$store.commit('setIndex', 1)
    setTimeout(function () {
      console.log('mounted currentHeight:', currentHeight, 'window height:', window.innerHeight)
      if (window.innerHeight > currentHeight) {
        currentHeight = window.innerHeight
        document.getElementById('app').style.height = currentHeight + 'px'
      }
    }, 1200)
    console.log('准备注册 resizeWindow ' + (typeof $app) + ' ' + (typeof $app.registerFunction) + ' is mock?' + $app.mock)
    this.delayRegisterIfBridgeNotReady()
  }
})