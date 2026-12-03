<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { useData } from 'vitepress'
import DefaultTheme from 'vitepress/theme-without-fonts'
import HomeHero from './HomeHero.vue'
import QuickLinks from './QuickLinks.vue'
import VersionPicker from './VersionPicker.vue'

// Async, so Scalar stays out of every other page's bundle.
const ApiReference = defineAsyncComponent(() => import('./ApiReference.vue'))
const { frontmatter } = useData()
</script>

<template>
  <DefaultTheme.Layout>
    <template #nav-bar-title-after>
      <span class="pyn-sep" aria-hidden="true">|</span>
      <span class="pyn-docs-label">{{ " " }}Docs</span>
    </template>
    <template #nav-bar-content-before>
      <VersionPicker />
      <QuickLinks />
    </template>
    <template #nav-screen-content-before>
      <QuickLinks screen />
    </template>
    <template #page-top>
      <ApiReference v-if="frontmatter.apiSpec" :key="frontmatter.apiSpec" :spec="frontmatter.apiSpec" />
    </template>
    <template #home-hero-before>
      <HomeHero />
    </template>
  </DefaultTheme.Layout>
</template>
