import DefaultTheme from 'vitepress/theme-without-fonts'
import type { Theme } from 'vitepress'
import { defineAsyncComponent } from 'vue'
import '@avalon-initiative/pyn-common-ui/tokens.css'
import '@avalon-initiative/pyn-common-ui/fonts.css'
import '@avalon-initiative/pyn-common-ui/style.css'
import './pyn.css'
import Layout from './Layout.vue'
import { leavesBuild, type PynThemeData } from './site'

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app, router, siteData }) {
    // Async, so Scalar stays out of every other page's bundle.
    app.component('ApiReference', defineAsyncComponent(() => import('./ApiReference.vue')))
    if (typeof window === 'undefined') return
    router.onBeforeRouteChange = (href) => {
      const url = new URL(href, window.location.href)
      const pyn = (siteData.value.themeConfig as { pyn?: PynThemeData }).pyn
      const ids = pyn?.products.map((p) => p.id) ?? []
      if (url.origin !== window.location.origin || !leavesBuild(url.pathname, siteData.value.base, ids)) return
      window.location.assign(url.href)
      return false
    }
  },
} satisfies Theme
