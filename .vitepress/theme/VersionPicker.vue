<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useData } from 'vitepress'
import type { PynThemeData, SiteIndex, SiteProduct } from './site'

const { theme } = useData()
const pyn = computed(() => theme.value.pyn as PynThemeData)
const index = ref<SiteIndex | null>(null)
const menu = ref<HTMLDetailsElement | null>(null)

// Until /versions.json loads (or if it cannot), the build's own product and version are all there is.
const current = computed<SiteProduct | null>(() => {
  const { product, version } = pyn.value
  if (!product) return null
  const live = index.value?.products.find((p) => p.id === product.id)
  if (live?.versions.length) return live
  return { ...product, latest: null, versions: version ? [version] : [] }
})
const others = computed(() => {
  const list = index.value?.products ?? pyn.value.products
  return list.filter((p) => p.id !== pyn.value.product?.id)
})

function close(focus: boolean) {
  if (!menu.value?.open) return
  menu.value.open = false
  if (focus) menu.value.querySelector('summary')?.focus()
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') close(true)
}
function onClick(e: MouseEvent) {
  if (menu.value && !menu.value.contains(e.target as Node)) close(false)
}

onMounted(async () => {
  document.addEventListener('click', onClick)
  try {
    const res = await fetch('/versions.json', { cache: 'no-cache' })
    if (res.ok) index.value = (await res.json()) as SiteIndex
  } catch {
    // The build's own data stays in place.
  }
})
onBeforeUnmount(() => document.removeEventListener('click', onClick))
</script>

<template>
  <nav class="pyn-picker" aria-label="Product and version">
    <span class="pyn-sep" aria-hidden="true">|</span>
    <details v-if="current" ref="menu" class="pyn-picker-menu" @keydown="onKey">
      <summary>
        <span class="pyn-picker-product">{{ current.name }}</span>
        <span class="pyn-picker-version"><span class="visually-hidden">version </span>{{ pyn.version?.label }}</span>
      </summary>
      <div class="pyn-picker-panel">
        <p :id="`pyn-picker-versions-${current.id}`" class="pyn-picker-heading">{{ current.name }} versions</p>
        <ul :aria-labelledby="`pyn-picker-versions-${current.id}`">
          <li v-for="v in current.versions" :key="v.id">
            <a :href="`/${current.id}/${v.id}/`" target="_self" :aria-current="v.id === pyn.version?.id ? 'true' : undefined">
              {{ v.label }}<span v-if="v.unreleased" class="pyn-picker-note"> (unreleased)</span>
            </a>
          </li>
        </ul>
        <template v-if="others.length">
          <p id="pyn-picker-others" class="pyn-picker-heading pyn-picker-narrow">Other docs</p>
          <ul class="pyn-picker-narrow" aria-labelledby="pyn-picker-others">
            <li v-for="p in others" :key="p.id">
              <a :href="`/${p.id}/`" target="_self">{{ p.name }}</a>
            </li>
          </ul>
        </template>
        <template v-if="pyn.quickLinks.length">
          <p id="pyn-picker-quick" class="pyn-picker-heading pyn-picker-quick">Quick links</p>
          <ul class="pyn-picker-quick" aria-labelledby="pyn-picker-quick">
            <li v-for="l in pyn.quickLinks" :key="l.link">
              <a :href="l.link" target="_self">{{ l.text }}</a>
            </li>
          </ul>
        </template>
      </div>
    </details>
    <ul class="pyn-picker-links" :class="{ 'pyn-picker-wide': current }">
      <li v-for="(p, i) in others" :key="p.id">
        <span v-if="current || i > 0" class="pyn-sep" aria-hidden="true">|</span>
        <a :href="`/${p.id}/`" target="_self">{{ p.name }}</a>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.pyn-picker {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-right: 8px;
  font-size: 14px;
}

.pyn-picker ul {
  list-style: none;
  margin: 0;
  padding: 0;
}

.pyn-picker-menu {
  position: relative;
}

.pyn-picker-menu summary {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 10px;
  border: 1px solid var(--vp-c-border);
  border-radius: 6px;
  color: var(--vp-c-text-1);
  cursor: pointer;
  list-style: none;
  white-space: nowrap;
}

.pyn-picker-menu summary::-webkit-details-marker {
  display: none;
}

.pyn-picker-menu summary::after {
  content: '';
  width: 6px;
  height: 6px;
  margin-left: 2px;
  border-right: 2px solid currentColor;
  border-bottom: 2px solid currentColor;
  transform: translateY(-2px) rotate(45deg);
}

.pyn-picker-menu[open] summary::after {
  transform: translateY(2px) rotate(-135deg);
}

.pyn-picker-menu summary:hover {
  background: var(--vp-c-default-soft);
}

.pyn-picker-menu summary:focus-visible,
.pyn-picker a:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.pyn-picker-version {
  font-weight: 600;
}

.pyn-picker-panel {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 40;
  min-width: 220px;
  max-height: calc(100vh - 80px);
  overflow-y: auto;
  padding: 8px;
  border: 1px solid var(--vp-c-border);
  border-radius: 8px;
  background: var(--vp-c-bg-elv);
  box-shadow: var(--vp-shadow-3);
}

.pyn-picker-heading {
  margin: 4px 8px;
  color: var(--vp-c-text-2);
  font-size: 12px;
  font-weight: 600;
}

.pyn-picker-panel a {
  display: block;
  padding: 6px 8px;
  border-radius: 4px;
  color: var(--vp-c-text-1);
  white-space: nowrap;
}

.pyn-picker-panel a:hover {
  background: var(--vp-c-default-soft);
}

.pyn-picker-panel a[aria-current] {
  color: var(--vp-c-brand-1);
  font-weight: 600;
}

.pyn-picker-note {
  color: var(--vp-c-text-2);
  font-weight: 400;
}

.pyn-picker-links {
  display: flex;
  gap: 16px;
}

.pyn-picker-links li {
  display: flex;
  align-items: center;
  gap: 16px;
}

.pyn-picker-links a {
  color: var(--vp-c-text-1);
  font-weight: 500;
  white-space: nowrap;
}

.pyn-picker-links a:hover {
  color: var(--vp-c-brand-1);
}

@media (max-width: 767px) {
  .pyn-picker-wide {
    display: none;
  }

  .pyn-picker-product {
    max-width: 7em;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

@media (min-width: 768px) {
  .pyn-picker-narrow {
    display: none;
  }
}

/* From 960px the header shows the quick links (QuickLinks.vue, pyn.css). */
@media (min-width: 960px) {
  .pyn-picker-quick {
    display: none;
  }
}
</style>
