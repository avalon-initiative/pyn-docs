import { createCssVariablesTheme } from 'shiki/core'
import { defineConfig, type DefaultTheme } from 'vitepress'
import { sourceMarkdown } from './markdown'
import { loadBuild } from './products'

// One build is one product version, or the landing page (scripts/builder.mjs).
const build = loadBuild()
const { product, version, products } = build
const baseUrl = process.env.PYN_DOCS_BASE_URL?.replace(/\/+$/, '')

// The first page of the sidebar section with this name, in any product's newest release.
function sectionLink(name: unknown): string | undefined {
  for (const p of products) {
    const link = p.sidebar.find((s) => s.text === name)?.items?.[0]?.link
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

// Old releases keep their pages as tagged, so a link that has since broken is reported, not fatal.
const ignoreDeadLinks = build.strict
  ? false
  : [
      (url: string) => {
        console.warn(`dead link ${url}`)
        return true
      },
    ]

export default defineConfig({
  title: 'pyn docs',
  titleTemplate: product ? `:title | ${product.name} ${version?.label ?? ''}`.trimEnd() : ':title | pyn docs',
  description: 'Documentation for pyn: merge what can be merged, lock what shouldn\'t be.',
  lang: 'en',
  base: build.base,
  srcDir: build.srcDir,
  outDir: build.outDir,
  // The fixture page exists only for the accessibility check (scripts/a11y.mjs).
  srcExclude: process.env.PYN_DOCS_FIXTURES ? [] : ['a11y-fixture.md'],
  cleanUrls: true,
  lastUpdated: false,
  ignoreDeadLinks,
  ...(baseUrl ? { sitemap: { hostname: `${baseUrl}${build.base}` } } : {}),
  markdown: {
    // One theme of CSS variables, mapped onto the library's syntax tokens in theme/pyn.css.
    theme: createCssVariablesTheme({ name: 'pyn', variablePrefix: '--shiki-' }),
    config: sourceMarkdown(product),
  },
  // A proxy may drop a folder URL's trailing slash; put it back before the router resolves the page.
  transformHead({ pageData }) {
    if (pageData.relativePath !== 'index.md' && !pageData.relativePath.endsWith('/index.md')) return
    const fix = "if(!location.pathname.endsWith('/'))history.replaceState(history.state,'',location.pathname+'/'+location.search+location.hash)"
    return [['script', {}, fix]]
  },
  transformPageData(page) {
    const fm = page.frontmatter
    if (Array.isArray(fm.features)) fm.features = fm.features.map(resolveFeature)
    if (Array.isArray(fm.pynHero?.actions)) fm.pynHero.actions = fm.pynHero.actions.map(resolveAction).filter((a: Record<string, unknown>) => a.link)
  },
  themeConfig: {
    // Product and version navigation is the picker (theme/VersionPicker.vue).
    nav: [],
    // The site title leads to the landing page, outside this build's base.
    logoLink: { link: '/', target: '_self' },
    sidebar: product ? ({ '/': product.sidebar } as DefaultTheme.SidebarMulti) : undefined,
    outline: { level: [2, 3], label: 'On this page' },
    // Each product version has its own index; the landing page has nothing to search.
    ...(product ? { search: { provider: 'local' as const } } : {}),
    socialLinks: (product ? [product] : products).map((p) => ({ icon: p.icon, link: p.web, ariaLabel: `${p.name} source` })),
    docFooter: { prev: 'Previous', next: 'Next' },
    pyn: {
      product: product ? { id: product.id, name: product.name } : null,
      version: version ?? null,
      products: products.map((p) => ({ id: p.id, name: p.name })),
    },
  } as DefaultTheme.Config & { pyn: unknown },
})
