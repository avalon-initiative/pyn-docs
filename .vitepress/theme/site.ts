export interface SiteVersion {
  id: string
  label: string
  unreleased?: boolean
}

export interface SiteProduct {
  id: string
  name: string
  latest: string | null
  versions: SiteVersion[]
}

/** /versions.json, written by the builder after every refresh; older builds read it to list newer versions. */
export interface SiteIndex {
  products: SiteProduct[]
}

export interface PynThemeData {
  product: { id: string; name: string } | null
  version: SiteVersion | null
  products: { id: string; name: string }[]
  quickLinks: QuickLink[]
}

export interface QuickLink {
  text: string
  id: string
  path: string
  link: string
}

// A path in another product's tree is another build, so it needs a full page load.
export function leavesBuild(pathname: string, base: string, productIds: string[]): boolean {
  if (base !== '/') return !pathname.startsWith(base)
  return productIds.includes(pathname.split('/')[1] ?? '')
}
