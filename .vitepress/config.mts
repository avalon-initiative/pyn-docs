import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createCssVariablesTheme } from 'shiki/core'
import { parse } from 'yaml'
import { defineConfig, type DefaultTheme, type HeadConfig } from 'vitepress'
import { BRAND, brandText } from './brand'
import { sourceMarkdown } from './markdown'
import { loadBuild, pageRef } from './products'
import { slugify } from './slug'

// One build is one product version, or the landing page (scripts/builder.mjs).
const build = loadBuild()
const { product, version, products } = build
const baseUrl = process.env.PYN_DOCS_BASE_URL?.replace(/\/+$/, '')
const site = parse(readFileSync(new URL('./site.yml', import.meta.url), 'utf8')) as {
  social: { icon: string; link: string; label: string }
  quickLinks?: { text: string; page: string }[]
}
const quickLinks = (site.quickLinks ?? []).map((q) => {
  const ref = pageRef(q.page)
  if (!ref) throw new Error(`site.yml: quick link page ${q.page} is not <product id>/<path>`)
  return { text: q.text, ...ref }
})

type NavItem = { link?: string; items?: NavItem[] }
const firstLink = (items: NavItem[]): string | undefined => {
  for (const i of items) {
    const link = i.link ?? firstLink(i.items ?? [])
    if (link) return link
  }
}

// The first page of the sidebar section with this name, in any product's newest release.
function sectionLink(name: unknown): string | undefined {
  for (const p of products) {
    const link = firstLink(p.sidebar.find((s) => s.text === name)?.items ?? [])
    if (link) return link
  }
}

// A page by product id and path, when the newest release or an unreleased version publishes it.
function pageLink(page: unknown): string | undefined {
  const ref = typeof page === 'string' ? pageRef(page) : undefined
  if (ref && products.find((p) => p.id === ref.id)?.pages?.includes(ref.path)) return ref.link
}

const entryLink = (entry: Record<string, unknown>) => (entry.page ? pageLink(entry.page) : sectionLink(entry.section))

// Landing entries name a section or a product page instead of a URL, so they follow the source's nav.
function resolveFeature(input: Record<string, unknown>) {
  const feature = { ...input }
  for (const key of ['title', 'details'] as const)
    if (typeof feature[key] === 'string') feature[key] = (feature[key] as string).replace(BRAND, '<strong>PYN</strong>')
  if (!feature.section && !feature.page) return feature
  const link = entryLink(feature)
  return link
    ? { ...feature, link, linkText: feature.linkText ?? 'Read more' }
    : { ...feature, details: `${feature.details ?? ''} Coming later.`.trim() }
}

function resolveAction(action: Record<string, unknown>) {
  return action.section || action.page ? { ...action, link: entryLink(action) } : action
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
  title: 'PYN Docs',
  titleTemplate: product ? `:title | ${product.name} ${version?.label ?? ''}`.trimEnd() : ':title | PYN Docs',
  description: 'Documentation for PYN: merge what can be merged, lock what shouldn\'t be.',
  lang: 'en',
  base: build.base,
  srcDir: build.srcDir,
  outDir: build.outDir,
  // The fixture page exists only for the accessibility check (scripts/a11y.mjs).
  srcExclude: process.env.PYN_DOCS_FIXTURES ? [] : ['a11y-fixture.md'],
  cleanUrls: true,
  lastUpdated: false,
  // Served from the site root by the landing build, so every product version shares them.
  head: [
    ['link', { rel: 'icon', type: 'image/png', href: '/favicon.png' }],
    ['link', { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' }],
    // Link previews need an absolute address, so there are none without a public base URL.
    ...(baseUrl
      ? ([
          ['meta', { property: 'og:type', content: 'website' }],
          ['meta', { property: 'og:image', content: `${baseUrl}/link-preview.png` }],
          ['meta', { property: 'og:image:width', content: '1200' }],
          ['meta', { property: 'og:image:height', content: '630' }],
          ['meta', { property: 'og:image:alt', content: "PYN: merge what can be merged, lock what shouldn't be." }],
          ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
        ] satisfies HeadConfig[])
      : []),
  ],
  ignoreDeadLinks,
  ...(baseUrl ? { sitemap: { hostname: `${baseUrl}${build.base}` } } : {}),
  vite: {
    resolve: {
      alias: [{ find: /^.*\/VPSidebarItem\.vue$/, replacement: fileURLToPath(new URL('./theme/VPSidebarItem.vue', import.meta.url)) }],
    },
  },
  markdown: {
    // One theme of CSS variables, mapped onto the library's syntax tokens in theme/pyn.css.
    theme: createCssVariablesTheme({ name: 'pyn', variablePrefix: '--shiki-' }),
    config: sourceMarkdown(product),
    anchor: { slugify },
    // `{...}` after an element would add attributes, event handlers among them.
    ...(product ? { attrs: { disable: true } } : {}),
  },
  // Site data goes in a script file, so the inline scripts are the fixed ones the CSP allows (scripts/headers.mjs).
  metaChunk: true,
  // A proxy may drop a folder URL's trailing slash; put it back before the router resolves the page.
  transformHead({ pageData, title, description }) {
    const head: HeadConfig[] = []
    if (baseUrl) head.push(['meta', { property: 'og:title', content: title }], ['meta', { property: 'og:description', content: description }])
    if (pageData.relativePath === 'index.md' || pageData.relativePath.endsWith('/index.md')) {
      const fix = "if(!location.pathname.endsWith('/'))history.replaceState(history.state,'',location.pathname+'/'+location.search+location.hash)"
      head.push(['script', {}, fix])
    }
    return head
  },
  transformPageData(page) {
    const fm = page.frontmatter
    page.title = brandText(page.title)
    page.description = brandText(page.description)
    if (typeof fm.title === 'string') fm.title = brandText(fm.title)
    if (typeof fm.description === 'string') fm.description = brandText(fm.description)
    if (fm.pynHero) for (const key of ['eyebrow', 'heading', 'lede'] as const) if (typeof fm.pynHero[key] === 'string') fm.pynHero[key] = brandText(fm.pynHero[key])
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
    siteTitle: 'PYN',
    socialLinks: [{ icon: site.social.icon, link: site.social.link, ariaLabel: site.social.label }],
    docFooter: { prev: 'Previous', next: 'Next' },
    pyn: {
      product: product ? { id: product.id, name: product.name } : null,
      version: version ?? null,
      products: products.map((p) => ({ id: p.id, name: p.name })),
      quickLinks,
    },
  } as DefaultTheme.Config & { pyn: unknown },
})
