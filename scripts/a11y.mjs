// Serves .vitepress/dist on 127.0.0.1 and runs axe (WCAG 2 A and AA) on each page in light and dark.
// Exits 1 on any violation. Needs a build with PYN_DOCS_FIXTURES=1 and a Playwright Chromium.
// Usage: node scripts/a11y.mjs [/path ...]
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import AxeBuilder from '@axe-core/playwright'
import { chromium } from 'playwright'

const dist = fileURLToPath(new URL('../.vitepress/dist', import.meta.url))
const pages = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['/', '/server/quickstart', '/server/concepts/branches', '/server/concepts/git-compatibility', '/server/api', '/server/api-operations', '/a11y-fixture']
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }

// The clean URL /a/b is served from a/b.html, /a/ from a/index.html.
function resolveFile(urlPath) {
  const rel = decodeURIComponent(urlPath.split('?')[0]).replace(/^\/+/, '')
  const base = path.join(dist, path.normalize(rel))
  if (!base.startsWith(dist)) return null
  for (const f of [base, `${base}.html`, path.join(base, 'index.html')]) {
    if (existsSync(f) && statSync(f).isFile()) return f
  }
  return null
}

if (!existsSync(path.join(dist, 'index.html'))) {
  console.error(`No build in ${dist}; run PYN_DOCS_FIXTURES=1 npm run build first.`)
  process.exit(1)
}

const server = createServer((req, res) => {
  const file = resolveFile(req.url ?? '/')
  res.writeHead(file ? 200 : 404, { 'content-type': (file && TYPES[path.extname(file)]) || 'application/octet-stream' })
  if (file) createReadStream(file).pipe(res)
  else res.end('not found')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`

let failures = 0
let checked = 0
const browser = await chromium.launch()
try {
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ colorScheme: theme })
    await context.addInitScript((t) => localStorage.setItem('vitepress-theme-appearance', t), theme)
    const page = await context.newPage()
    for (const p of pages) {
      const label = `${theme} ${p}`
      const response = await page.goto(origin + p, { waitUntil: 'networkidle' })
      if (response?.status() !== 200) {
        console.error(`FAIL ${label}: HTTP ${response?.status()}`)
        failures++
        continue
      }
      // A page left in the other theme would pass without testing this one.
      const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
      if (dark !== (theme === 'dark')) {
        console.error(`FAIL ${label}: page is not in ${theme} mode`)
        failures++
        continue
      }
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
      checked++
      if (violations.length === 0) {
        console.log(`ok   ${label}`)
        continue
      }
      failures += violations.length
      console.error(`FAIL ${label}: ${violations.length} violation(s)`)
      for (const v of violations) {
        console.error(`  ${v.id} (${v.impact}): ${v.help} ${v.helpUrl}`)
        for (const node of v.nodes.slice(0, 5)) console.error(`    ${node.target.join(' ')}: ${node.failureSummary?.split('\n').join(' ')}`)
        if (v.nodes.length > 5) console.error(`    ...and ${v.nodes.length - 5} more`)
      }
    }
    await context.close()
  }
} finally {
  await browser.close()
  server.close()
}

console.log(`${checked} page checks, ${failures} failure(s)`)
if (failures > 0 || checked !== pages.length * 2) process.exit(1)
