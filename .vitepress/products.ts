import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DefaultTheme } from 'vitepress'

export interface Product {
  id: string
  name: string
  web: string
  /** Templates with {web}, {n}, {ref} and {path}. */
  issueUrl: string
  fileUrl: string
  icon: string
  branch: string
  docs: string
  skipped: string[]
  sidebar: DefaultTheme.SidebarItem[]
}

export const siteDir = fileURLToPath(new URL('../site', import.meta.url))

export function fillUrl(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => vars[key] ?? whole)
}

// Manifests written by scripts/prepare-content.mjs, one per prepared product directory.
export function loadProducts(): Product[] {
  return readdirSync(siteDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(siteDir, d.name, '.source.json')))
    .map((d) => JSON.parse(readFileSync(path.join(siteDir, d.name, '.source.json'), 'utf8')) as Product)
}
