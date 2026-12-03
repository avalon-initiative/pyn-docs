// The headers on every response (scripts/serve.mjs).

// The only inline scripts a build has: VitePress's colour mode and Mac checks and the folder slash fix in
// .vitepress/config.mts, each as minified. scripts/security.test.mjs fails when a build has another.
export const INLINE_SCRIPT_HASHES = [
  'sha256-DQUgNM9X0iH2019NkUxeBvnBoEoRKkHBc/I0iLqPNPA=',
  'sha256-La1r0VSk0Po4KFI0duEKhmPu+u0I416JW3oONqtdf4M=',
  'sha256-LYe6z+GErqtnr09xVc0p5PNeE+c9Bqe00Aukhf24uQ0=',
]

// Styles stay inline-capable for code highlighting and the API reference; scripts do not.
const CSP = [
  "default-src 'self'",
  `script-src 'self' ${INLINE_SCRIPT_HASHES.map((h) => `'${h}'`).join(' ')}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

// An SVG opened directly is a document of its own.
export const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox"

export const SECURITY_HEADERS = {
  'content-security-policy': CSP,
  'x-frame-options': 'DENY',
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
}
