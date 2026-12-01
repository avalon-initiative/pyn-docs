<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'
import type { PynThemeData } from './site'

defineProps<{ screen?: boolean }>()

const { theme, page } = useData()
const pyn = computed(() => theme.value.pyn as PynThemeData)
const here = computed(() => page.value.relativePath.replace(/\.md$/, '').replace(/(^|\/)index$/, '$1'))
const isCurrent = (id: string, path: string) => pyn.value.product?.id === id && here.value === path
</script>

<template>
  <nav v-if="pyn.quickLinks.length" :class="screen ? 'pyn-quick-screen' : 'pyn-quick-bar'" aria-label="Quick links">
    <ul>
      <li v-for="l in pyn.quickLinks" :key="l.link">
        <span v-if="!screen" class="pyn-sep" aria-hidden="true">|</span>
        <a :href="l.link" target="_self" :aria-current="isCurrent(l.id, l.path) ? 'page' : undefined">{{ l.text }}</a>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
ul {
  list-style: none;
  margin: 0;
  padding: 0;
}

.pyn-quick-bar ul,
.pyn-quick-bar li {
  display: flex;
  align-items: center;
  gap: 16px;
}

.pyn-quick-bar {
  margin: 0 16px 0 8px;
  font-size: 14px;
}

.pyn-quick-bar a {
  color: var(--vp-c-text-1);
  font-weight: 500;
  white-space: nowrap;
}

.pyn-quick-bar a:hover,
.pyn-quick-bar a[aria-current] {
  color: var(--vp-c-brand-1);
}

.pyn-quick-bar a:focus-visible,
.pyn-quick-screen a:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.pyn-quick-screen a {
  display: block;
  padding: 12px 0 11px;
  border-bottom: 1px solid var(--vp-c-divider);
  color: var(--vp-c-text-1);
  font-size: 14px;
  font-weight: 500;
  line-height: 24px;
}

.pyn-quick-screen a:hover,
.pyn-quick-screen a[aria-current] {
  color: var(--vp-c-brand-1);
}

@media (max-width: 767px) {
  .pyn-quick-bar {
    display: none;
  }
}
</style>
