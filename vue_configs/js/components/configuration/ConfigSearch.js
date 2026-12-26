const ConfigSearchDrawer = {
  name: 'ConfigSearchDrawer',
  props: {
    busy: { type: Boolean, default: false }
  },
  data () {
    return { query: '' }
  },
  computed: {
    normalizedQuery: function () {
      return normalizeConfigSearchText(this.query)
    },
    results: function () {
      return searchConfigIndex(this.query)
    }
  },
  methods: {
    selectResult: function (item) {
      if (this.busy) return
      this.$emit('select', item)
    },
    close: function () {
      this.$emit('close')
    },
    getInputElement: function () {
      let search = this.$refs.search
      return search && search.$el ? search.$el.querySelector('input') : null
    },
    focusInput: function () {
      let input = this.getInputElement()
      if (input) input.focus()
    },
    blurInput: function () {
      let input = this.getInputElement()
      if (input) input.blur()
    }
  },
  template: `<div class="config-search-drawer">
    <div class="config-search-drawer-header">
      <strong>搜索配置</strong>
      <button type="button" class="config-search-close" aria-label="关闭搜索" @click="close">
        <van-icon name="cross" />
      </button>
    </div>
    <van-search ref="search" v-model="query" clearable placeholder="搜索配置名称、配置键或常用说法" />
    <div class="config-search-drawer-results">
      <van-cell-group v-if="results.length" class="config-search-results">
        <van-cell v-for="item in results" :key="item.id" clickable is-link :class="{ 'config-search-result-busy': busy }" @click="selectResult(item)">
          <template #title><span class="config-search-result-title">{{item.label}}</span></template>
          <template #label><span>{{item.pageTitle}}</span><code v-if="item.key">{{item.key}}</code></template>
        </van-cell>
      </van-cell-group>
      <van-empty v-else-if="normalizedQuery" description="没有找到相关配置" />
      <van-empty v-else description="请输入配置名称、配置键或常用说法" />
    </div>
  </div>`
}

Vue.component('config-search-drawer', ConfigSearchDrawer)
