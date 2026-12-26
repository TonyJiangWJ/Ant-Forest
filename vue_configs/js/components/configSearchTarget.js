/* 全局配置搜索定位器：只操作 DOM 和页面本地折叠状态，绝不修改 configs。 */
Vue.mixin({
  beforeCreate () {
    this._configSearchLocation = {
      observer: null,
      timeout: null,
      raf: null,
      highlightTimer: null,
      highlightedElement: null
    }
  },
  watch: {
    '$route.query.focus': function () {
      this.locateConfigSearchTarget()
    }
  },
  mounted () {
    this.locateConfigSearchTarget()
  },
  beforeDestroy () {
    this.clearConfigSearchLocation()
  },
  methods: {
    clearConfigSearchLocation: function () {
      if (this._configSearchLocation.observer) this._configSearchLocation.observer.disconnect()
      if (this._configSearchLocation.timeout) clearTimeout(this._configSearchLocation.timeout)
      if (this._configSearchLocation.raf) cancelAnimationFrame(this._configSearchLocation.raf)
      if (this._configSearchLocation.highlightTimer) clearTimeout(this._configSearchLocation.highlightTimer)
      if (this._configSearchLocation.highlightedElement) this._configSearchLocation.highlightedElement.classList.remove('config-search-highlight')
      this._configSearchLocation.observer = null
      this._configSearchLocation.timeout = null
      this._configSearchLocation.raf = null
      this._configSearchLocation.highlightTimer = null
      this._configSearchLocation.highlightedElement = null
    },
    revealConfigSearchTarget: function (item) {
      let self = this
      ;(item.reveal || []).forEach(function (action) {
        if (action.type !== 'collapse' || !Object.prototype.hasOwnProperty.call(self.$data, action.state)) return
        let names = self[action.state]
        if (Array.isArray(names) && names.indexOf(action.name) < 0) self[action.state] = names.concat([action.name])
        else if (!Array.isArray(names)) self[action.state] = action.name
      })
    },
    relocateConfigSearchTarget: function () {
      this.locateConfigSearchTarget()
    },
    locateConfigSearchTarget: function () {
      this.clearConfigSearchLocation()
      if (!this.$route || !this.$route.query || !this.$route.query.focus) return
      // Vue Router 会扩展原始组件配置，不能用 matched.components.default 与 this.$options 做引用比较。
      if (!this.$vnode || !this.$vnode.data || !this.$vnode.data.routerView) return
      let item = findConfigSearchItem(String(this.$route.query.focus))
      if (!item || item.route !== this.$route.path) return
      this.revealConfigSearchTarget(item)
      let self = this
      this.$nextTick(function () {
        let container = self.$el && self.$el.nodeType === 1 ? self.$el : document.querySelector('.router-view')
        if (!container) return
        let completed = false
        let tryLocate = function () {
          if (completed) return
          let target = container.querySelector('[data-config-anchor="' + item.anchor + '"]')
          let fallback = !target && item.fallbackAnchor ? container.querySelector('[data-config-anchor="' + item.fallbackAnchor + '"]') : null
          if (!target && !fallback) return
          completed = true
          self.clearConfigSearchLocation()
          self._configSearchLocation.raf = requestAnimationFrame(function () {
            let element = target || fallback
            let scrollContainer = document.querySelector('.root-container')
            let baseTop = scrollContainer ? scrollContainer.scrollTop : (window.pageYOffset || document.documentElement.scrollTop || 0)
            let top = element.getBoundingClientRect().top + baseTop - 56
            if (scrollContainer && typeof scrollContainer.scrollTo === 'function') scrollContainer.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
            else window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
            element.classList.add('config-search-highlight')
            self._configSearchLocation.highlightedElement = element
            self._configSearchLocation.highlightTimer = setTimeout(function () {
              element.classList.remove('config-search-highlight')
              self._configSearchLocation.highlightedElement = null
            }, 1800)
            if (!target && fallback && self.$toast) self.$toast('请先开启相关配置后查看该项')
          })
        }
        tryLocate()
        if (completed) return
        self._configSearchLocation.observer = new MutationObserver(tryLocate)
        self._configSearchLocation.observer.observe(container, { childList: true, subtree: true })
        self._configSearchLocation.timeout = setTimeout(function () {
          if (completed) return
          self.clearConfigSearchLocation()
          if (self.$toast) self.$toast('暂未找到配置项，已为您打开对应页面')
        }, 2500)
      })
    }
  }
})
