// Serves the built site: /<product>/<version>/ from that version's build, everything else from the landing build.
// Usage: node scripts/serve.mjs [--refresh [--local]]
//   --refresh  also run the refresher loop (scripts/refresh.mjs) in this process
// Listens on PYN_DOCS_HOST (0.0.0.0) and PYN_DOCS_PORT (8080); serves PYN_DOCS_DATA/site.
import { createReadStream, existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SECURITY_HEADERS, SVG_CSP } from './headers.mjs'
import { landingLink } from './builder.mjs'
import { lineTarget } from './versions.mjs'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
}

function cacheControl(urlPath, file) {
  // VitePress puts content-hashed files under assets/.
  if (/\/assets\//.test(urlPath)) return 'public, max-age=31536000, immutable'
  if (/\.(html|json|xml)$/.test(file)) return 'no-cache'
  return 'public, max-age=3600'
}

async function isFile(f) {
  try {
    return (await stat(f)).isFile()
  } catch {
    return false
  }
}

// Clean URLs: /a/b is a/b.html, /a/b/ and /a/b (when a/b is a folder) are a/b/index.html. Returns the file or null.
// A folder is served without a redirect, since a proxy may strip the slash such a redirect adds.
async function resolve(dir, rel) {
  const base = path.join(dir, rel)
  if (!base.startsWith(dir)) return null
  if (rel === '' || rel.endsWith('/')) return (await isFile(path.join(base, 'index.html'))) ? { file: path.join(base, 'index.html') } : null
  if (await isFile(base)) return { file: base }
  if (await isFile(`${base}.html`)) return { file: `${base}.html` }
  if (await isFile(path.join(base, 'index.html'))) return { file: path.join(base, 'index.html') }
  return null
}

export function createHandler(siteDir) {
  let index = { products: [] }
  let indexRead = 0
  let reading

  async function products() {
    if (Date.now() - indexRead > 2000) {
      indexRead = Date.now()
      // Before the first build there is no index.
      reading = readFile(path.join(siteDir, 'versions.json'), 'utf8')
        .then((text) => {
          index = JSON.parse(text)
        })
        .catch(() => {})
    }
    await reading
    return index.products ?? []
  }

  async function send(req, res, code, file, urlPath) {
    const info = await stat(file)
    const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`
    const headers = {
      'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': code === 200 ? cacheControl(urlPath, file) : 'no-cache',
    }
    if (path.extname(file).toLowerCase() === '.svg') headers['content-security-policy'] = SVG_CSP
    if (code === 200) headers.etag = etag
    if (code === 200 && req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers)
      return res.end()
    }
    res.writeHead(code, { ...headers, 'content-length': info.size })
    if (req.method === 'HEAD') return res.end()
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res)
  }

  // /<product>/latest/<page> goes to the newest release that has the page, else to an unreleased version that has it.
  async function latestWith(product, rel) {
    if (!rel) return product.latest
    const order = [product.latest, ...product.versions.filter((v) => v.unreleased && v.id !== product.latest).map((v) => v.id)]
    for (const id of order) if (await resolve(path.join(siteDir, product.id, id), rel)) return id
    return product.latest
  }

  function redirect(res, location) {
    res.writeHead(302, { location, 'cache-control': 'no-cache' })
    res.end()
  }

  async function notFound(req, res, dir) {
    const page = dir && path.join(dir, '404.html')
    if (page && (await isFile(page))) return send(req, res, 404, page, '')
    const landing = path.join(siteDir, landingLink, '404.html')
    if (await isFile(landing)) return send(req, res, 404, landing, '')
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' })
    res.end('Not found\n')
  }

  return async (req, res) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value)
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' })
        return res.end()
      }
      const url = new URL(req.url ?? '/', 'http://site')
      let urlPath
      try {
        urlPath = decodeURIComponent(url.pathname)
      } catch {
        return notFound(req, res)
      }
      if (urlPath.includes('\0') || urlPath.split('/').includes('..')) return notFound(req, res)
      if (urlPath === '/healthz') {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        return res.end(JSON.stringify({ status: 'ok', ready: existsSync(path.join(siteDir, landingLink)) }))
      }
      if (urlPath === '/versions.json') return send(req, res, 200, path.join(siteDir, 'versions.json'), urlPath).catch(() => notFound(req, res))

      const [, first = '', second, ...rest] = urlPath.split('/')
      const product = (await products()).find((p) => p.id === first)
      let dir = path.join(siteDir, landingLink)
      let rel = urlPath.slice(1)
      if (product) {
        const tail = rest.map(encodeURIComponent).join('/')
        // /<product>/ and /<product>/latest/... lead to the newest release.
        if (!second) return redirect(res, `/${product.id}/${product.latest}/${url.search}`)
        if (second === 'latest') return redirect(res, `/${product.id}/${await latestWith(product, rest.join('/'))}/${tail}${url.search}`)
        // An old /<product>/<X.Y>/ link goes to the newest release of that line.
        const line = lineTarget(product.versions, second)
        if (line) return redirect(res, `/${product.id}/${line}/${tail}${url.search}`)
        if (!product.versions.some((v) => v.id === second)) return notFound(req, res)
        dir = path.join(siteDir, product.id, second)
        rel = rest.join('/')
      }
      const found = await resolve(dir, rel)
      if (!found) return notFound(req, res, product ? dir : undefined)
      return send(req, res, 200, found.file, urlPath)
    } catch (err) {
      console.error(`serve: ${req.url}: ${err.message}`)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
      res.end()
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { dataDir, refreshLoop } = await import('./refresh.mjs')
  const args = process.argv.slice(2)
  const siteDir = path.join(dataDir, 'site')
  const host = process.env.PYN_DOCS_HOST || '0.0.0.0'
  const port = Number(process.env.PYN_DOCS_PORT || 8080)
  const server = createServer(createHandler(siteDir))
  server.listen(port, host, () => console.log(`serving ${siteDir} on http://${host}:${port}`))
  const stop = () => {
    server.close()
    process.exit(0)
  }
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
  // The last good builds are served at once; the first pass runs after listening.
  if (args.includes('--refresh')) refreshLoop({ local: args.includes('--local') })
}
