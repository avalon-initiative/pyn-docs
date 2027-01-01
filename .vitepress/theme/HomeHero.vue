<script setup lang="ts">
import { useData, withBase } from 'vitepress'
import { PynButton, PynHero } from '@avalon-initiative/pyn-common-ui'

interface HeroAction {
  text: string
  link: string
  variant?: 'primary' | 'secondary'
}

const { frontmatter } = useData()
</script>

<template>
  <div v-if="frontmatter.pynHero" class="pyn-home-hero">
    <PynHero :heading="frontmatter.pynHero.heading" :eyebrow="frontmatter.pynHero.eyebrow" :lede="frontmatter.pynHero.lede">
      <template #actions>
        <PynButton
          v-for="action in frontmatter.pynHero.actions as HeroAction[]"
          :key="action.link"
          :label="action.text"
          :href="withBase(action.link)"
          :variant="action.variant ?? 'primary'"
          size="lg"
        />
      </template>
    </PynHero>
  </div>
</template>
