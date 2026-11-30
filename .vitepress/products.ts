import { readFileSync } from 'node:fs'
import type { DefaultTheme } from 'vitepress'

export interface Product {
  id: string
  name: string
  web: string
  /** Templates with {web}, {n}, {ref} and {path}. */
  issueUrl: string
  fileUrl: string
  icon: string
  /** The branch or tag the pages were taken from. */
  ref: string
  docs: string
  skipped: string[]
  sidebar: DefaultTheme.SidebarItem[]
}

export interface Version {
  id: string
  label: string
}

/** A product as the landing page and the picker see it; sidebar links include /<id>/<version>. */
export interface ProductLink {
  id: string
  name: string
  web: string
  icon: string
  sidebar: DefaultTheme.SidebarItem[]
}

/** Written by scripts/builder.mjs for each VitePress build. */
export interface Build {
  kind: 'product' | 'landing'
  srcDir: string
  outDir: string
  base: string
  strict: boolean
  product?: Product
  version?: Version
  products: ProductLink[]
}

export function fillUrl(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => vars[key] ?? whole)
}

export function loadBuild(): Build {
  const file = process.env.PYN_DOCS_BUILD
  if (!file) throw new Error('PYN_DOCS_BUILD is not set; build with npm run build or npm run dev')
  return JSON.parse(readFileSync(file, 'utf8')) as Build
}
