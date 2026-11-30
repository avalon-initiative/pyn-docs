<script setup lang="ts">
import DefaultTheme from 'vitepress/theme-without-fonts'
import HomeHero from './HomeHero.vue'
import VersionPicker from './VersionPicker.vue'
</script>

<template>
  <DefaultTheme.Layout>
    <template #nav-bar-title-after>
      <span class="pyn-sep" aria-hidden="true">|</span>
      <span class="pyn-docs-label">{{ " " }}Docs</span>
    </template>
    <template #nav-bar-content-before>
      <VersionPicker />
    </template>
    <template #home-hero-before>
      <HomeHero />
    </template>
  </DefaultTheme.Layout>
</template>
