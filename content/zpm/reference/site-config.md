---
title: "Documentation Site Configuration"
slug: "site-configuration-reference"
description: "Preview, build, and publish ZPM documentation in the shared AWF portal."
source: "docs/reference/site-config.md"
aliases: ["/zpm/docs/reference/site-configuration-reference/"]
---

ZPM documentation is maintained in the shared AWF documentation repository under `content/zpm/`. ZPM's former `docs/` tree, `site/` directory, and Pages workflow were removed. The ZPM repository still builds, tests, and releases the product; documentation builds run in the portal repository.

## Edit and preview

Install Hugo 0.167.0, then run these commands from the **AWF documentation repository root**:

```bash
make serve
```

The preview is available at `http://localhost:1313/`. Edit the relevant Markdown page under `content/zpm/`; Hugo reloads it during the preview. `make build` writes the production site to `public/`. `make check` builds the site and checks internal links, anchors, redirects, and search using Python 3.9 or later.

```bash
make check
```

These commands replace the former ZPM repository's `make docs`, `make docs-serve`, `make docs-clean`, and `site/` npm commands. Run `make quality` in the ZPM checkout to check formatting and run its unit and functional tests. ZPM's former `make check` target was removed; `make check` now refers to the portal command in this guide.

ZPM's `.awf/workflows/project-documentation.yaml` delegates guide and ADR updates to the shared portal workflow. Its `kind` input accepts `guides` or `adr`; its required `issue` input accepts a numeric issue ID or an uppercase `F`, `B`, `C`, or `D` followed by three digits (for example, `F123`). Other values fail input validation. See the [ZPM contributor guide](https://github.com/awf-project/zpm/blob/main/CONTRIBUTING.md) for the code review process.

## Files and URLs

| Location in the portal | Purpose |
| --- | --- |
| `content/zpm/` | ZPM guides, reference pages, indexes, and architecture decisions |
| `hugo.toml` | Site URL, product permalinks, and Hugo markup settings |
| `assets/docs.css` | Shared portal styles |
| `layouts/` | Shared page layouts, links, search, and navigation |
| `scripts/check_site.py` | Generated site link and search checks |
| `.github/workflows/pages.yml` | Portal build and GitHub Pages deployment |

The portal's base URL is `https://docs.awf-project.ai/`; ZPM pages are published under `/zpm/`. Link to another portal page using its content path, for example `[CLI Reference](/zpm/reference/cli.md)`. Hugo resolves that path to the page's public URL. Give new pages a `title` and stable `slug`, and link them from the relevant `_index.md`. Keep a page's existing slug when editing it; if a URL must change, retain the previous URL in `aliases`.

Imported pages retain their `source` field to identify the original ZPM file. This field records provenance even though the original `docs/` tree was removed from the current ZPM checkout. Architecture decision records remain historical documents; update their index for new decisions instead of rewriting past decisions.

## Publishing

The portal's Pages workflow runs `make check` for pull requests and pushes to `main`. A push to `main` also uploads `public/` and deploys it through GitHub Pages. Publication at the custom domain depends on the domain being assigned to the shared documentation repository. During the cutover from ZPM's former Pages site, verify the [ZPM entry point](/zpm/_index.md) and its deep links after deployment.

## See also

- [ZPM overview](/zpm/overview.md)
- [Architecture decisions](/zpm/adr/_index.md)
