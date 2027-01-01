# pyn-docs

The documentation site for pyn: version control that merges what can be merged and locks what shouldn't be.

This repository holds the site only: its theme, navigation, search and build. The documentation itself stays in each
product's repository (`docs/` in [pyn](https://github.com/avalon-initiative/pyn) and
[pyn-web](https://github.com/avalon-initiative/pyn-web)), and the site pulls it in over plain git; a change to a page is
made there, never here. The site is built with [VitePress](https://vitepress.dev) and themed with
[`@avalon-initiative/pyn-common-ui`](https://github.com/avalon-initiative/pyn-common-ui), so it looks like the web app in
light and dark.

To change a page, see [Editing the documentation](EDITING.md).

## Run it locally

Needs Node 22 or later, git, and checkouts of `pyn` and `pyn-web` next to this one (`../pyn`, `../pyn-web`). The
component library installs from the public npm registry, with no token:

```bash
npm ci
npm run dev            # the server docs from ../pyn/docs at http://localhost:5173/server/main/
npm run dev -- web     # another product; `landing` for the landing page
npm run build          # every product's local docs as `main`, plus the landing page, into .data/; fails on dead links
npm run preview        # serve .data/site on http://localhost:8080
npm run typecheck
npm test               # a hostile docs source builds to text, and the security headers; needs no checkouts
```

To read a product's docs from somewhere else, point its variable from `sources.yml` at a `docs/` directory
(`PYN_DOCS_SOURCE` for the server, `PYN_DOCS_WEB_SOURCE` for the web app):

```bash
PYN_DOCS_SOURCE=~/src/pyn/docs npm run dev
```

`npm run a11y` runs axe (WCAG 2 A and AA) over a few representative pages in light and dark and fails on any violation.
It serves `.data/site` itself and needs a Playwright Chromium (`npx playwright install chromium`; CI installs it) and a
build that includes the fixture page, `site/a11y-fixture.md`, which holds every callout and code style:

```bash
PYN_DOCS_FIXTURES=1 npm run build && npm run a11y
```

## Versions and the refresher

Each product is published per version under `/<product>/<version>/`: the newest release tags from `minVersion` up, named by their
full number (`/server/0.4.7/`), and `main` for unreleased work. A tag suffix of `-hotfix` or `-hotfix.N` replaces the
plain tag of the same number (the highest wins); any other suffix (`-alpha`, `-testing`) is only part of a release's
name, and the version is still `X.Y.Z`. `keep` on a source sets how many of the newest releases are published, 3 for now; without it, all are. `/<product>/`
redirects to the newest release, `/<product>/<X.Y>/<page>` to the newest release of that line (keeping the path and
query), and `/<product>/latest/<page>` to the newest release that has that page, else to `main`, so a link to a page
added since the last release works before the next one. Every product version is its own VitePress build with its own
search index, so search covers the selected product and version only; the landing page at `/` is a build of its own. A
version picker in the top bar lists the product's versions, read at runtime from `/versions.json` (the panel scrolls
when the list is long), so a page built for an old release still lists the newer ones.

`npm run refresh` (`scripts/refresh.mjs`) keeps the site up to date over plain git, with no code host API:

1. `git ls-remote --tags --heads` on each product's git URL, keeping the tags that match its `tags` pattern from
   `minVersion` up, and its branch.
2. For each version whose commit (or this site's own code) changed since the last build, a shallow fetch of that ref
   into a cache, a build into a new directory, and an atomic switch of the served link to it. A release is built once
   and kept; a hotfix tag replaces the build of its number.
3. A failed build is logged and the last good build stays; the same commit is not retried until it or the site changes.
   A failed fetch is retried on the next pass. A build that stopped the process twice counts as failed.
4. `/versions.json` lists only versions that are built, and the landing page is rebuilt when a newest release changed.

The order matters on a cold start: `main` and the newest release of every product build first, then `/versions.json`
and the landing page (which makes `/healthz` ready), then the older releases, newest first, each listed once built. The
refs are listed again after every build, so a new commit on `main` or a new tag goes ahead of the rest of the backfill.
A site built with `X.Y` versions migrates by itself: an old `X.Y` build is removed once a release of its line is served.

`--once` runs one pass and exits 1 if anything failed; otherwise it runs a pass every `PYN_DOCS_REFRESH_INTERVAL`
seconds (default 300). A product whose variable (`PYN_DOCS_SOURCE`, ...) is set is read from that directory as `main`
instead of git; `--local` does this for every product, using the paths from `sources.yml`. Local builds fail on dead
links; builds from git only warn, since a released page cannot be fixed (`PYN_DOCS_STRICT=1` or `0` overrides).

| Variable | Default | What it sets |
| --- | --- | --- |
| `PYN_DOCS_DATA` | `.data` | Where the builds, the git cache, `state.json` and the served `site/` live |
| `PYN_DOCS_REFRESH_INTERVAL` | `300` | Seconds between refresh passes |
| `PYN_DOCS_SOURCES` | `sources.yml` | Another sources file |
| `PYN_DOCS_BASE_URL` | none | The public address (for example `https://docs.example.org`); turns on each build's `sitemap.xml` |
| `PYN_DOCS_HOST`, `PYN_DOCS_PORT` | `0.0.0.0`, `8080` | Where `npm run preview` and `npm start` listen |

`npm start` (`scripts/serve.mjs --refresh`) serves the site and runs the refresher in one process: last good builds are
served at once, with clean URLs, each version's 404 page, hashed assets cached for a year and HTML revalidated on every
request, and `/healthz` for health checks.

Every response carries a Content-Security-Policy (no framing, no scripts but the site's own files and VitePress's three
fixed inline ones), `X-Frame-Options`, `Strict-Transport-Security`, `nosniff` and a referrer policy, from
`scripts/headers.mjs`. A VitePress upgrade that changes an inline script fails `npm test` until its hash is updated.

## Image

`ghcr.io/avalon-initiative/pyn-docs` runs `npm start`: one Node process that serves the site on port 8080 and runs the
refresher. It holds the site code and its dependencies and needs no registry token at runtime. It runs as a non-root
user and works with a read-only root filesystem: everything it writes goes to the `/data` volume (builds, the git cache
and `state.json`) and `/tmp`. On start it serves the last good builds from `/data` at once, then refreshes. `/healthz`
answers while the server is up (`"ready": true` once a landing page is built) and backs the image's health check.

CI builds and smoke-tests the image on every pull request without pushing it; nothing is published per commit. Pushing a
`v*` tag (the owner's go) publishes `:v<version>` for `linux/amd64`, with no attestation copies. Images are built by CI only. To build one by hand:

```bash
docker build -t pyn-docs .
```

Run the "Dev image" workflow by hand on any branch to publish `:<login>-dev` (the lowercased GitHub login of whoever
starts the run; there is no name input) for `linux/amd64`. Every dev image is described on its registry page as "Development image for <login>. Not for hosting; use a vX.Y.Z release." (an image label and a manifest annotation set by the dev-image workflow). Each developer has exactly one dev image: a build moves the tag,
then deletes the previous image with its untagged children and any older `<login>-dev-<commit>` image. Opening or pushing
to a pull request builds nothing, a failed build deletes nothing, and only versions tagged solely with that developer's dev
tags are ever deleted. One contributor's runs go one at a time. The run summary names `<tag>@<digest>`; nothing is deployed.

To try it against local checkouts instead of git, mount their `docs/` read-only and set the source variables:

```bash
docker run --rm --read-only --tmpfs /tmp --cap-drop ALL --volume pyn-docs:/data \
  --volume "$PWD/../pyn/docs:/src/pyn/docs:ro" --env PYN_DOCS_SOURCE=/src/pyn/docs \
  --publish 127.0.0.1:8080:8080 pyn-docs
```

On Kubernetes, `deploy/helm/pyn-docs` runs it as a Deployment with an Ingress. The image tag is required and there is no
moving tag, so a deploy is a version bump (a release tag in `pyn-releases`, such as `v0.1.0`):

```bash
helm upgrade --install docs deploy/helm/pyn-docs --namespace docs --create-namespace \
  --set image.tag=v<version> --set baseUrl=https://docs.example.com \
  --set ingress.enabled=true --set ingress.className=traefik --set ingress.host=docs.example.com
```

Every pod builds the site itself into an `emptyDir` after a start, which takes about two and a half minutes, and is ready
only once the landing page exists (`/healthz` answers `"ready":true`). The build needs about 1.5 GiB, so the default memory
request is 1.5Gi and the limit 2Gi, with the Node heap set below the limit (`nodeMaxOldSpaceMB`); a lower limit makes the build run out of memory.

The chart adds a NetworkPolicy: the pods accept the site port only and reach DNS and public HTTPS, nothing on private
networks (`networkPolicy` in `values.yaml`; `ingressFrom` narrows who may connect). A source served from a private
address or another port needs that changed.

`deploy/compose.yaml` runs it next to other services: read-only, a tmpfs `/tmp`, all capabilities dropped, no new
privileges, a named volume for `/data`, a health check and capped logs. It publishes no ports; it joins the external
network named by `PYN_DOCS_NETWORK` (default `pyn-docs`), which only the proxy or tunnel should also join and where it
reaches the site as `http://pyn-docs:8080`. Set `PYN_DOCS_VERSION` (an image tag such as `v0.1.0`) and, optionally, `PYN_DOCS_BASE_URL`,
`PYN_DOCS_REFRESH_INTERVAL` and `PYN_DOCS_SOURCES` in `.env` next to it.

## Layout

| Path | What it is |
| --- | --- |
| `sources.yml` | The products the site publishes: id (the URL prefix), name, repository and git URL, the code host's issue and file link templates, branch, release tag pattern and oldest version, docs path, local checkout, fallback nav, pages to leave out |
| `nav/` | Fallback sidebars, in the `_nav.yml` format, for a source that has no `docs/_nav.yml` (yet, or at an older tag) |
| `scripts/prepare-content.mjs` | Copies one product's docs into a build's source directory and builds its sidebar |
| `scripts/api-page.mjs` | Writes the HTTP API pages for a source that has an `openapi` file: the API reference and a searchable list of operations, both added to the Reference section |
| `scripts/builder.mjs` | Runs one VitePress build (a product version or the landing page) in a work directory |
| `scripts/refresh.mjs` | The refresher |
| `scripts/serve.mjs` | The static server (and, with `--refresh`, the refresher) |
| `scripts/headers.mjs` | The security headers the server sends |
| `scripts/dev.mjs` | The dev server for one product or the landing page |
| `scripts/a11y.mjs` | The accessibility check |
| `scripts/dev-images.mjs` | Dev image tag and pruning, for `.github/workflows/dev-image.yml` |
| `Dockerfile`, `deploy/compose.yaml` | The image and a compose example |
| `deploy/helm/pyn-docs/` | A Helm chart for the image |
| `site/` | The landing page (`index.md`), the site's own pages and their `public/` files |
| `.vitepress/config.mts` | Site configuration, read per build from the descriptor the builder writes (`PYN_DOCS_BUILD`) |
| `.vitepress/markdown.ts` | Build-time Markdown fixes for the sources |
| `.vitepress/sanitize.ts` | The HTML allowlist for source pages |
| `.vitepress/site.yml` | Site-wide settings: the header's GitHub link and the top bar's quick links (`quickLinks`) |
| `.vitepress/products.ts` | Reads a build's descriptor (`PYN_DOCS_BUILD`): its product, version and the product list; fills the issue and file link templates and resolves quick-link page references |
| `.vitepress/brand.ts` | The rule that turns the product name into PYN in prose, leaving code, paths and package names as written |
| `.vitepress/bite.ts` | Which word of a page heading gets the bitten pixel effect (`.pyn-bite` in `theme/pyn.css`) |
| `.vitepress/slug.ts` | The heading anchor rule, the code hosts' own, which the source repositories check their links against |
| `.vitepress/env.d.ts` | The TypeScript declaration for `.vue` imports |
| `.vitepress/theme/` | The default theme extended with the pyn tokens (`pyn.css`), the landing hero (`HomeHero.vue`) and the version picker (`VersionPicker.vue`) |
| `.vitepress/theme/index.ts`, `.vitepress/theme/Layout.vue` | The theme's entry and layout: the pyn styles, the version picker, quick links, landing hero and API reference in the default layout's slots; a link into another product's build loads as a full page |
| `.vitepress/theme/QuickLinks.vue` | The top bar's quick links, from `site.yml` |
| `.vitepress/theme/ApiReference.vue` | The HTTP API reference (Scalar), on a page whose front matter names an `apiSpec` |
| `.vitepress/theme/VPSidebarItem.vue` | An override of VitePress's sidebar item: a section header without a link is one button that announces whether it is open, toggles on Space too and remembers open sections; swapped in by `config.mts` |
| `.vitepress/theme/site.ts` | The theme data and `/versions.json` types, and the rule for when a link leaves the build |

Served layout, under `$PYN_DOCS_DATA/site`: `versions.json`, `_root` (the landing build) and `<product>/<version>`, each
a link to a build in `$PYN_DOCS_DATA/builds`.

## How a source becomes pages

- A version without `docs/README.md` gets a home page listing its sidebar.
- Source pages are plain CommonMark and are never run: HTML in them shows as text (comments are dropped), `{{ }}` is
  not evaluated, `{...}` attributes, `<<<` snippets and `@include` are off, and only the `title` and `description` front
  matter keys are read. The rendered HTML passes an allowlist (`.vitepress/sanitize.ts`); images must be files in
  `docs/` or `https` addresses. Of other files only data files (JSON, YAML, TOML, text, CSV, PDF) are published, and
  symlinks and unusual file names are skipped.
- Every Markdown file in the source `docs/` is published, except files and folders starting with `.` or `_`, pages with
  `audience: maintainer` in their front matter, and the source's `skip` list in `sources.yml`. A folder's `README.md`
  is served as its index.
- The sidebar comes from the source's `docs/_nav.yml` when it has one, otherwise from the fallback in `nav/`. The format
  is a list of sections, each with ordered pages; a page is a path relative to `docs/` or `{ path, title }`, and an entry
  can also be a nested section (`{ section, pages }`). Every section is collapsible and starts closed (`collapsed: false`
  keeps one open); the section holding the current page opens itself, and a section the reader opens or closes keeps
  that state for the browser session. Page titles
  come from the `title` front matter, else the first heading. A listed page that is missing, and a published page that
  is not listed, are reported as warnings.
- In prose the product name renders as bold **PYN**; code, paths and package names (`pyn commit`, `pyn.toml`,
  `pyn-web`) stay as written. Titles, descriptions and the sidebar use PYN too.
- At build time a bare issue reference (`#245`, `decision #1137`) becomes a link to the source repository's issue, and a
  relative link that leaves `docs/`, or points at a page that is not published, becomes a link to that file in the
  source repository at the version's branch or tag. Both links come from the source's `issueUrl` and `fileUrl`
  templates in `sources.yml`, so no code host's URL shape is built into the site.

## Landing page

`site/index.md` names sections or product pages rather than URLs. A `section` entry links to the first page of the
sidebar section with that name in a product's newest release; a `page` entry (`server/downloads`: product id and path)
links to `/<id>/latest/<path>` when the newest release or `main` publishes that page. An entry whose section or page
does not exist yet reads "Coming later" (a hero action is left out).

The top bar's quick links, `quickLinks` in `.vitepress/site.yml`, name pages the same way and link to
`/<id>/latest/<path>`, so every build, old releases included, leads to the newest version of the page.

## Contributing

Not sure where to start? The [PYN Contributor Board](https://github.com/orgs/avalon-initiative/projects/4) lists the open work across all public PYN
repositories. Begin with its [good first issues](https://github.com/orgs/avalon-initiative/projects/4/views/1), and comment `/claim` to reserve an issue in its Ready column (`status: ready`); only those can be claimed.
Ask questions in [Discussions](https://github.com/orgs/avalon-initiative/discussions) or on [Discord](https://discord.gg/FFDsFw9F4g).

## License

Apache-2.0. See `LICENSE`.
