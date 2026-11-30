import DefaultTheme from 'vitepress/theme-without-fonts'
import type { Theme } from 'vitepress'
import { defineAsyncComponent } from 'vue'
import '@avalon-initiative/pyn-common-ui/tokens.css'
import '@avalon-initiative/pyn-common-ui/fonts.css'
import '@avalon-initiative/pyn-common-ui/style.css'
import './pyn.css'
import Layout from './Layout.vue'

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    // Async, so Scalar stays out of every other page's bundle.
    app.component('ApiReference', defineAsyncComponent(() => import('./ApiReference.vue')))
  },
} satisfies Theme
