# pyn-docs

The documentation site for pyn: version control that merges what can be merged and locks what shouldn't be.

This repository holds the site only: its theme, navigation, search and build. The documentation itself stays in each
product's repository (`docs/` in [pyn](https://github.com/avalon-initiative/pyn) first), and the site pulls it in at
build time; a change to a page is made there, never here. The site is built with [VitePress](https://vitepress.dev) and
themed with [`@avalon-initiative/pyn-common-ui`](https://github.com/avalon-initiative/pyn-common-ui), so it looks like
the web app in light and dark.

## Run it locally

Needs Node 22 or later and a checkout of `pyn` next to this one (`../pyn`). The component library is published to
GitHub Packages, which needs a token with `read:packages` even to install a public package:

```bash
export NODE_AUTH_TOKEN=$(gh auth token)   # after `gh auth refresh -s read:packages`
npm ci
npm run dev        # http://localhost:5173
npm run build      # static site in .vitepress/dist, fails on dead internal links
npm run preview    # serve the build
npm run typecheck
```

`npm run a11y` runs axe (WCAG 2 A and AA) over a few representative pages in light and dark and fails on any violation.
It serves `.vitepress/dist` itself and needs a Playwright Chromium (`npx playwright install chromium`; CI installs it)
and a build that includes the fixture page, `site/a11y-fixture.md`, which holds every callout and code style:

```bash
PYN_DOCS_FIXTURES=1 npm run build && npm run a11y
```

`dev` and `build` run `npm run prepare-content` first, which copies the docs source into `site/`. To read the docs from
somewhere else, point `PYN_DOCS_SOURCE` at a `docs/` directory:

```bash
PYN_DOCS_SOURCE=~/src/pyn/docs npm run dev
```

`PYN_DOCS_BASE_URL` (for example `https://docs.example.org`) turns on `sitemap.xml` with that address; without it no
sitemap is written.

## Layout

| Path | What it is |
| --- | --- |
| `sources.yml` | The products the site publishes: id (the URL prefix), name, repository and git URL, the code host's issue and file link templates, branch, docs path, local checkout, fallback nav, pages to leave out |
| `nav/` | Fallback sidebars, in the `_nav.yml` format, for a source that has no `docs/_nav.yml` yet |
| `scripts/prepare-content.mjs` | Copies each source into `site/<id>/` and builds its sidebar |
| `scripts/a11y.mjs` | The accessibility check |
| `site/index.md` | The landing page; the site's own pages live at the top of `site/` |
| `site/<id>/`, `site/public/<id>/` | Generated, ignored by git: the product's pages and images, and its other files (such as `generated/openapi.json`) |
| `.vitepress/config.mts` | Site configuration: navigation, sidebar, local search, landing links |
| `.vitepress/markdown.ts` | Build-time Markdown fixes for the sources |
| `.vitepress/theme/` | The default theme extended with the pyn tokens (`pyn.css`) and the landing hero |

## How a source becomes pages

- Every Markdown file in the source `docs/` is published, except files and folders starting with `.` or `_`, pages with
  `audience: maintainer` in their front matter, and the source's `skip` list in `sources.yml`. A folder's `README.md`
  is served as its index.
- The sidebar comes from the source's `docs/_nav.yml` when it has one, otherwise from the fallback in `nav/`. The format
  is a list of sections, each with ordered pages; a page is a path relative to `docs/` or `{ path, title }`. Page titles
  come from the `title` front matter, else the first heading. A listed page that is missing, and a published page that
  is not listed, are reported as warnings.
- At build time a bare issue reference (`#245`, `decision #1137`) becomes a link to the source repository's issue, and a
  relative link that leaves `docs/`, or points at a page that is not published, becomes a link to that file in the
  source repository on its branch. Both links come from the source's `issueUrl` and `fileUrl` templates in `sources.yml`,
  so no code host's URL shape is built into the site.
- Sources are written for CommonMark renderers, so a tag at the start of a wrapped line does not end a paragraph and an
  unknown inline tag (`<path>` outside a code span) is shown as text.

## Landing page

`site/index.md` names sections rather than pages: each entry's link is the first page of the sidebar section with that
name, and an entry whose section does not exist yet reads "Coming later".

## License

Apache-2.0. See `LICENSE`.
