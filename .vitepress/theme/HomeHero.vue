<script setup lang="ts">
import { useData, withBase } from 'vitepress'
import { PynButton, PynHero } from '@avalon-initiative/pyn-common-ui'
import { splitBite } from '../bite'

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
      <template v-if="splitBite(frontmatter.pynHero.heading)" #heading>
        <template v-for="(part, i) in splitBite(frontmatter.pynHero.heading)" :key="i">
          <span v-if="i === 1" class="pyn-bite">{{ part }}</span>
          <template v-else>{{ part }}</template>
        </template>
      </template>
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
