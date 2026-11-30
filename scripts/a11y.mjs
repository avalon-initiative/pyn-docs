// Serves the local build (npm run build) on 127.0.0.1 and runs axe (WCAG 2 A and AA) on each page in light and dark.
// Exits 1 on any violation. Needs a build with PYN_DOCS_FIXTURES=1 and a Playwright Chromium.
// Usage: node scripts/a11y.mjs [/path ...]
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { chromium } from 'playwright'
import { dataDir } from './refresh.mjs'
import { createHandler } from './serve.mjs'

const siteDir = path.join(dataDir, 'site')
const pages = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [
      '/',
      '/server/main/quickstart',
      '/server/main/concepts/branches',
      '/server/main/concepts/git-compatibility',
      '/server/main/api',
      '/server/main/api-operations',
      '/web/main/image',
      '/a11y-fixture',
    ]
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

if (!existsSync(path.join(siteDir, 'versions.json'))) {
  console.error(`No build in ${siteDir}; run PYN_DOCS_FIXTURES=1 npm run build first.`)
  process.exit(1)
}

const server = createServer(createHandler(siteDir))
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
