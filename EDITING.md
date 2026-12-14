# Editing the documentation

## Where the pages live

This repository holds the site, not the documentation. Each product keeps its own Markdown in its own repository, next to
the code it describes, and the site pulls it in over git.

| What you want to change | Where to change it |
| --- | --- |
| Server, CLI, concepts, self-hosting, HTTP API | [`pyn`](https://github.com/avalon-initiative/pyn), `docs/` |
| Web app pages, web image | [`pyn-web`](https://github.com/avalon-initiative/pyn-web), `docs/` |
| Front page, theme, top bar, search, build | this repository (`site/`, `.vitepress/`, `scripts/`) |

A change in behaviour updates its page in the same pull request as the code.

## When a change appears

| Change | Where it shows | When |
| --- | --- | --- |
| Merged to `main` in `pyn` or `pyn-web` | the `main` version (`/server/main/`, `/web/main/`) | within about 5 minutes, no deploy |
| A release tag in that repository | its own version (`/server/0.4.7/`); the newest release is what visitors see by default | when the site next refreshes |
| A `-hotfix` tag of a release | replaces that release's version under the same number | when the site next refreshes |
| Merged to `main` here | the whole site | after the new image is deployed |

**A fix merged to `main` does not change the version people see by default. That needs a release of the product.** Server
and web versions are independent, so release only the one whose pages changed.

## Writing a page

Every Markdown file under `docs/` starts with all three front matter keys:

```yaml
---
title: "Locking files"
description: "Take, renew and release a lock."
audience: user
---
```

- `audience` is `user`, `operator` or `maintainer`. Maintainer pages are not published.
- Every published page is also listed in `docs/_nav.yml`, which is the sidebar.
- Links between pages are relative and stay inside `docs/`. Link anything else with its full repository address.
- Anchors are the heading in lowercase with punctuation removed and spaces turned into hyphens. Hyphens and underscores
  stay: `## The repo_tool marker` is `#the-repo_tool-marker`.
- Plain Markdown only: HTML shows as text.
- Images go in `docs/images/` and need alt text that says what the picture shows. Use invented names in screenshots, and
  retake them when the screen they show changes.
- The product is PYN in prose (the site renders it in bold); `pyn` is for commands, paths and package names.

## Generated pages

Do not edit these by hand.

| Page | Source | Regenerate in `pyn` |
| --- | --- | --- |
| `docs/cli/*.md` | the command help text in `crates/pyn-cli` | `make cli-docs` |
| `docs/generated/openapi.json` (the HTTP API reference) | the server's routes and types | `make openapi` |

## Checking before a pull request

In `pyn` or `pyn-web`:

```bash
make docs-check    # front matter, sidebar entries, relative links and anchors
make fmt-check     # pyn-web only: Markdown formatting
```

To see the pages as the site renders them, run this repository next to your checkout (setup is in the
[README](README.md#run-it-locally)):

```bash
npm run dev          # server docs from ../pyn/docs
npm run dev -- web   # web docs from ../pyn-web/docs
npm run build        # everything; fails on dead links
```

Then open a pull request in the repository that owns the page.
