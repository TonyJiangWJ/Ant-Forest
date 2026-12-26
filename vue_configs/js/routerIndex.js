
const router = new VueRouter({
  scrollBehavior (to, from, savedPosition) {
    console.log('savedPosition', savedPosition)
    if (savedPosition) {
      return savedPosition
    }
    return { x: 0, y: 0 }
  },
  routes: [
    { path: '/', component: Index, meta: { index: 0 } },
    { path: '/config/ai-service', component: AIServiceConfig, meta: { index: 1, title: 'AI服务配置' } },
    { path: '/basic/rain', component: RainConfig, meta: { index: 1, title: '能量雨设置' } },
    { path: '/basic/magic_sea', component: MagicSeaConfig, meta: { index: 1, title: '神奇海洋设置' } },
    { path: '/basic/collect', component: CollectConfig, meta: { index: 1, title: '收集设置' } },
    { path: '/basic/patrol/walker', component: PatrolWalkerConfig, meta: { index: 1, title: '巡护设置' } },
    { path: '/advance/accounts', component: AlipayAccountManage, meta: { index: 1, title: '多账号管理' } },
    { path: '/advance/agent', component: AgentConfig, meta: { index: 1, title: 'Agent配置' } },
    { path: '/advance/agent/workflow', component: AgentWorkflowConfig, meta: { index: 2, title: 'Agent Hybrid Profile 配置' } },
    { path: '/advance/region', component: RegionConfig, meta: { index: 1, title: '图像识别相关设置' } },
    { path: '/advance/imageConfig', component: ImageConfig, meta: { index: 1, title: '查找图片设置' } },
    { path: '/advance/region/ocr', component: OcrConfig, meta: { index: 2, title: 'OCR设置' } },
    { path: '/advance/region/threadPool', component: ThreadPoolConfig, meta: { index: 2, title: '线程池配置' } },
    { path: '/advance/protect', component: ProtectedListConfig, meta: { index: 1, title: '好友保护罩使用记录' } },
    { path: '/advance/white', component: WhiteListConfig, meta: { index: 1, title: '白名单设置' } },
    { path: '/advance/water', component: WaterBackConfig, meta: { index: 1, title: '浇水回馈设置' } },
    { path: '/advance/mutualHelp', component: MutualHelp, meta: { index: 1, title: '寻宝助力' } },
    { path: '/basic/lock', component: LockConfig, meta: { index: 1, title: '锁屏设置' } },
    { path: '/basic/floaty', component: FloatyConfig, meta: { index: 1, title: '悬浮窗设置' } },
    { path: '/basic/log', component: LogConfig, meta: { index: 1, title: '日志设置' } },
    { path: '/advance/skipPackage', component: SkipPackageConfig, meta: { index: 1, title: '前台应用白名单设置' } },
    { path: '/advance/videoPackage', component: VideoPackageConfig, meta: { index: 1, title: '视频应用设置' } },
    { path: '/advance/common', component: AdvanceCommonConfig, meta: { index: 1, title: '高级设置' } },
    { path: '/content_widget_config', component: WidgetConfigs, meta: { index: 1, title: '控件文本设置' } },
    { path: '/about', component: About, meta: { index: 1, title: '关于项目' } },
    { path: '/sponsor', component: Sponsor, meta: { index: 1, title: '支持作者' } },
    { path: '/about/develop', component: DevelopConfig, meta: { index: 2, title: '开发模式' } },
    { path: '/about/releases', component: HistoryRelease, meta: { index: 3, title: '更新历史' } },
    { path: '/QA', component: QuestionAnswer, meta: { index: 1, title: '常见问题' } },
    { path: '/readme', component: Readme, meta: { index: 1, title: '脚本说明README' } },
    { path: '/view/collectSummary', component: CollectSummary, meta: { index: 1, title: '收集统计', keepAlive: true } },
    { path: '/view/collectChart', component: CollectChart, meta: { index: 2, title: '统计图表' } },
    { path: '/view/dailyChart', component: DailyChart, meta: { index: 2, title: '按日统计图表' } },
  ]
})

