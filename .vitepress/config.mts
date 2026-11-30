import { createCssVariablesTheme } from 'shiki/core'
import { defineConfig, type DefaultTheme } from 'vitepress'
import { sourceMarkdown } from './markdown'
import { loadProducts } from './products'

const products = loadProducts()
const baseUrl = process.env.PYN_DOCS_BASE_URL

// The first page of the sidebar section with this name, in any product.
function sectionLink(name: unknown): string | undefined {
  for (const product of products) {
    const link = product.sidebar.find((s) => s.text === name)?.items?.[0]?.link
    if (link) return link
  }
}

// Landing entries name a section instead of a page, so they follow the source's nav.
function resolveFeature(feature: Record<string, unknown>) {
  if (!feature.section) return feature
  const link = sectionLink(feature.section)
  return link
    ? { ...feature, link, linkText: feature.linkText ?? 'Read more' }
    : { ...feature, details: `${feature.details ?? ''} Coming later.`.trim() }
}

function resolveAction(action: Record<string, unknown>) {
  return action.section ? { ...action, link: sectionLink(action.section) } : action
}

export default defineConfig({
  title: 'pyn docs',
  description: 'Documentation for pyn: merge what can be merged, lock what shouldn\'t be.',
  lang: 'en',
  srcDir: 'site',
  // The fixture page exists only for the accessibility check (scripts/a11y.mjs).
  srcExclude: process.env.PYN_DOCS_FIXTURES ? [] : ['a11y-fixture.md'],
  cleanUrls: true,
  lastUpdated: false,
  ...(baseUrl ? { sitemap: { hostname: baseUrl } } : {}),
  markdown: {
    // One theme of CSS variables, mapped onto the library's syntax tokens in theme/pyn.css.
    theme: createCssVariablesTheme({ name: 'pyn', variablePrefix: '--shiki-' }),
    config: sourceMarkdown(products),
  },
  transformPageData(page) {
    const fm = page.frontmatter
    if (Array.isArray(fm.features)) fm.features = fm.features.map(resolveFeature)
    if (Array.isArray(fm.pynHero?.actions)) fm.pynHero.actions = fm.pynHero.actions.map(resolveAction).filter((a: Record<string, unknown>) => a.link)
  },
  themeConfig: {
    nav: products.map((p) => ({ text: p.name, link: `/${p.id}/`, activeMatch: `^/${p.id}/` })),
    sidebar: Object.fromEntries(products.map((p) => [`/${p.id}/`, p.sidebar])) as DefaultTheme.SidebarMulti,
    outline: { level: [2, 3], label: 'On this page' },
    search: { provider: 'local' },
    socialLinks: products.map((p) => ({ icon: p.icon, link: p.web, ariaLabel: `${p.name} source` })),
    docFooter: { prev: 'Previous', next: 'Next' },
  },
})
