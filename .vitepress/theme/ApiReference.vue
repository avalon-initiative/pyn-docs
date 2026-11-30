<script setup lang="ts">
import { computed, onMounted, onUnmounted, shallowRef, watch, type Component } from 'vue'
import { useData, withBase } from 'vitepress'
import { useColorMode } from '@scalar/use-hooks/useColorMode'

// `spec` is relative to the product's root, the directory of this page (public files mirror the pages).
const props = defineProps<{ spec: string }>()
const { isDark, page } = useData()
const specUrl = computed(() => {
  const dir = page.value.relativePath.split('/').slice(0, -1).join('/')
  return withBase(`/${dir ? `${dir}/` : ''}${props.spec}`)
})

// Scalar keeps its mode in a module-level ref shared with this hook; follow VitePress's toggle.
const { setColorMode } = useColorMode()
watch(isDark, (dark) => setColorMode(dark ? 'dark' : 'light'), { immediate: true })

const scalar = shallowRef<Component>()
const configuration = {
  url: specUrl.value,
  slug: 'api',
  darkMode: isDark.value,
  hideDarkModeToggle: true,
  hideSearch: true,
  hideClientButton: true,
  hideTestRequestButton: true,
  showDeveloperTools: 'never',
  showToolbar: 'never',
  documentDownloadType: 'direct',
  withDefaultFonts: false,
  telemetry: false,
  agent: { disabled: true },
  mcp: { disabled: true },
}
let stylesheet: HTMLStyleElement | undefined
let unmounted = false

onMounted(async () => {
  // VitePress merges imported CSS into the site stylesheet (and takes the first emitted .css as it), so
  // Scalar's comes in as a string with this chunk and lives only while the page does.
  const [mod, css] = await Promise.all([import('@scalar/api-reference'), import('@scalar/api-reference/style.css?inline')])
  if (unmounted) return
  stylesheet = document.createElement('style')
  stylesheet.textContent = css.default
  document.head.append(stylesheet)
  scalar.value = mod.ApiReference
})

// Scalar's stylesheet and the mode classes it puts on <body> must not outlive the page.
onUnmounted(() => {
  unmounted = true
  stylesheet?.remove()
  document.body.classList.remove('dark-mode', 'light-mode')
})
</script>

<template>
  <div class="pyn-api vp-raw">
    <component :is="scalar" v-if="scalar" :configuration="configuration" />
    <p v-else class="pyn-api-loading">
      Loading the API reference. The OpenAPI document is also available as
      <a :href="specUrl">JSON</a>.
    </p>
  </div>
</template>

<style>
/* Unlayered, so these win over Scalar's layered theme; light-dark() tokens follow color-scheme. */
.light-mode,
.dark-mode {
  --scalar-background-1: var(--pyn-bg);
  --scalar-background-2: var(--pyn-bg-subtle);
  --scalar-background-3: var(--pyn-control-bg);
  --scalar-background-accent: var(--pyn-accent-bg);
  --scalar-background-danger: var(--pyn-danger-bg);
  --scalar-background-alert: var(--pyn-attention-bg);
  --scalar-color-1: var(--pyn-text);
  --scalar-color-2: var(--pyn-text-muted);
  --scalar-color-3: var(--pyn-text-muted);
  --scalar-color-accent: var(--pyn-accent);
  --scalar-color-danger: var(--pyn-danger);
  --scalar-color-alert: var(--pyn-attention);
  --scalar-color-green: var(--pyn-success);
  --scalar-color-red: var(--pyn-danger);
  --scalar-color-yellow: var(--pyn-attention);
  --scalar-color-orange: var(--pyn-attention);
  --scalar-color-blue: var(--pyn-accent);
  --scalar-color-purple: var(--pyn-done);
  --scalar-border-color: var(--pyn-border);
  --scalar-link-color: var(--pyn-accent);
  --scalar-link-color-hover: var(--pyn-accent);
  --scalar-link-color-visited: var(--pyn-accent);
  --scalar-button-1: var(--pyn-accent-fill);
  --scalar-button-1-hover: var(--pyn-accent-fill);
  --scalar-button-1-color: var(--pyn-on-accent);
  --scalar-shadow-1: var(--pyn-shadow-resting);
  --scalar-shadow-2: var(--pyn-shadow-floating);
  --scalar-sidebar-item-active-background: var(--pyn-selected);
  --scalar-sidebar-color-active: var(--pyn-text);
  --scalar-font: var(--pyn-font);
  --scalar-font-code: var(--pyn-font-mono);
  --scalar-radius: var(--pyn-radius-sm);
}

/* <body> follows VitePress, whatever mode class Scalar has put on it. */
:root.dark body {
  color-scheme: dark;
}

:root:not(.dark) body {
  color-scheme: light;
}

/* Scalar's sticky sidebar sits below VitePress's top bar, which is fixed from 960px. */
.pyn-api {
  --scalar-custom-header-height: 0px;
}

@media (min-width: 960px) {
  .pyn-api {
    --scalar-custom-header-height: var(--vp-nav-height);
  }
}

.pyn-api-loading {
  max-width: 688px;
  margin: 0 auto;
  padding: 48px 24px;
  color: var(--pyn-text-muted);
}

.pyn-api-loading a {
  color: var(--pyn-accent);
  text-decoration: underline;
}
</style>
