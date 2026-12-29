---
title: "Workflow Packs"
source: "docs/user-guide/workflow-packs.md"
aliases: ["/cli/docs/user-guide/workflow-packs/"]
---


Workflow packs are distributable bundles of YAML workflows, prompt files, and scripts that can be installed from GitHub Releases. They enable sharing reusable workflow collections across projects and teams.

## Overview

A workflow pack contains:
- **Workflows** — YAML workflow definitions (`.yaml` files)
- **Prompts** — Prompt files referenced by workflows
- **Scripts** — Script files referenced by workflows
- **Manifest** — `manifest.yaml` describing the pack metadata and contents

Packs are installed via `awf workflow install` and executed via `awf run pack/workflow` namespace syntax.

## Quick Start

```bash
# Install a workflow pack
awf workflow install myorg/awf-workflow-speckit

# List installed packs
awf workflow list

# Run a workflow from the pack
awf run speckit/specify --input file=main.go

# View pack details
awf workflow info speckit

# Update to latest version
awf workflow update speckit
```

## Searching for Packs

Discover available workflow packs on GitHub:

```bash
# Browse all packs (tagged with awf-workflow topic)
awf workflow search

# Search by keyword
awf workflow search speckit

# JSON output for scripting
awf workflow search --output=json
```

Results show the repository name, star count, and description. Set `GITHUB_TOKEN` for higher API rate limits.

## Installing Packs

Install packs from GitHub Releases:

```bash
# Install latest version
awf workflow install myorg/awf-workflow-speckit

# Install specific version
awf workflow install myorg/awf-workflow-speckit@v1.2.0

# Install globally (available to all projects)
awf workflow install myorg/awf-workflow-speckit --global

# Force reinstall
awf workflow install myorg/awf-workflow-speckit --force
```

AWF downloads the release archive, verifies the SHA-256 checksum, validates the manifest (including AWF version compatibility), and installs atomically.

Explicit versions use `owner/repo@version` syntax and must be exact SemVer values. Both `1.2.0` and `v1.2.0` are accepted; ranges such as `>=1.0.0` are rejected.

### Installation Locations

| Scope | Directory | Flag |
|-------|-----------|------|
| Local (default) | `.awf/workflow-packs/<name>/` | — |
| Global | `~/.local/share/awf/workflow-packs/<name>/` | `--global` |

Local packs are project-specific. Global packs are available to all projects.

### Plugin Dependencies

After installation, AWF reports the status of dependencies declared in the pack manifest and in each listed workflow's `requires` block. In normal text mode, satisfied dependencies appear on stdout. Other statuses appear as warnings on stderr. For example:

```text
Dependency compatible (pack) requested: >=1.0.0 installed: 1.1.0: satisfied
Warning: Dependency missing (workflow: review) requested: >=1.0.0: absent — awf plugin install <owner>/missing
```

A pack-level entry is labeled `pack`; a workflow-level entry names the workflow. AWF reports an AWF plugin as `satisfied`, `absent`, `disabled`, `incompatible`, or `unverifiable`. Agent plugin entries include their provider, such as `claude/helper@market`. An empty version constraint accepts any installed version. `requires.plugins` takes precedence over legacy `plugins` for the same pack-level plugin name, so it appears only once.

Only absent plugins receive installation commands. A disabled AWF plugin receives `awf plugin enable <name>`; an incompatible external plugin calls for a compatible plugin version, while an incompatible built-in calls for a compatible AWF version. An unsupported agent provider, an unreadable Claude registry, invalid plugin metadata, or a version that cannot be compared is `unverifiable` and receives no install command. If a listed workflow cannot be inspected, AWF warns that its dependencies cannot be read. These diagnostics do not block installation or change plugin state. In quiet or non-text output modes, satisfied dependency lines are omitted; warnings still go to stderr.

Previously, installation warned about every declared AWF plugin, including installed built-ins. Treat the new `satisfied` lines as confirmation, and follow the action on each warning instead of installing every named plugin.

## Listing Packs

View all installed packs:

```bash
awf workflow list
```

This discovers packs from local and global directories, deduplicating by name (local takes precedence over global). A `(local)` pseudo-entry appears when `.awf/workflows/` contains local workflow files.

## Viewing Pack Details

Inspect an installed pack:

```bash
awf workflow info speckit
```

Displays:
- Pack name, version, description, author, license
- List of available workflows
- Pack-level and workflow-level dependency status, with advice for unmet requirements
- Embedded README content (if present)

`info` uses the same [dependency report](#plugin-dependencies) as installation. It does not change plugin state.

## Updating Packs

Update a pack to the latest release from its source repository:

```bash
# Update a specific pack
awf workflow update speckit

# Update all installed packs
awf workflow update --all
```

The update checks `state.json` for the source repository, queries GitHub Releases for newer versions, and performs an atomic replacement. User overrides in `.awf/prompts/<pack>/` and `.awf/scripts/<pack>/` are preserved.

After an update, or when the pack is already at the latest version, AWF reports only unmet or unverifiable dependencies on stderr. `update --all` prefixes each warning with its pack name. Satisfied dependencies are omitted; dependency warnings do not change plugin state or prevent a successful update.

## Removing Packs

Remove an installed pack:

```bash
awf workflow remove speckit
```

This removes the pack directory and all its contents. The command searches local then global directories.

## Running Pack Workflows

Pack workflows use `pack/workflow` namespace syntax:

```bash
# Run a workflow from an installed pack
awf run speckit/specify --input file=main.go

# Dry-run to preview
awf run speckit/specify --dry-run

# Interactive mode
awf run speckit/specify --interactive
```

Local workflows (without a `/` separator) are unaffected.

The same pack syntax works through the [HTTP API](/cli/user-guide/api.md#run-workflow-pack). A pack workflow started by `awf serve` keeps its pack context for nested `call_workflow` steps and for prompt and script directory resolution.

When multiple enabled installations have the same pack name, the pack loader selects the first installation in search order whose manifest declares the requested workflow. For an HTTP run, a bare child call then loads from that installation, even if an earlier installation also contains a child with the same name. An explicit `other-pack/helper` call selects the named pack separately. If the selected installation declares a workflow but its file cannot be loaded, loading fails instead of trying a later copy.

### Resource Resolution Order

Pack workflows resolve prompts and scripts using a 3-tier hierarchy:

1. `.awf/prompts/<pack>/...` — user override (highest priority)
2. `.awf/workflow-packs/<pack>/prompts/...` — pack embedded
3. `~/.config/awf/prompts/...` — global XDG (lowest priority)

This allows customizing pack behavior without modifying pack files directly.

## Pack Workflows in `awf list`

The `awf list` command includes pack workflows alongside local and global workflows:

```bash
awf list
```

Pack workflows appear with `pack/workflow` namespace prefix and `pack` source label. The `awf list` and `awf workflow list` commands show the same packs and versions.

## Reserved Pack Names

⚠️ **Pack names must not use the reserved scope tokens:** `local` or `global`.

These tokens are reserved by the HTTP API for URL routing:
- `local` identifies non-pack workflows in URLs like `GET /api/workflows/local/{name}`
- `global` is reserved for future use (global workflow directory feature)

If you attempt to install or list a pack named `local` or `global`, AWF will reject it with a validation error:

```
Error: failed to load pack "local": pack name is reserved — use a different name
```

**Examples of allowed pack names:**
- ✅ `speckit` — simple alphanumeric name
- ✅ `my-workflows` — hyphens allowed (snake_case style)
- ✅ `localpack` — `local` as a prefix is fine, only the exact match is reserved
- ✅ `global-lib` — `global` as a prefix is fine

This protection applies at the pack loader level, so it's enforced uniformly across CLI commands, HTTP API, and any future interfaces.

## Manifest Format

Pack authors create a `manifest.yaml` at the pack root:

```yaml
name: speckit
version: "1.0.0"
description: "Specification-driven development workflows"
author: "Your Name"
license: "MIT"
awf_version: ">=0.5.0"
workflows:
  - specify
  - implement
  - review
requires:
  plugins:
    jira: ">=1.0.0"
```

### Manifest Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Pack identifier (lowercase, hyphens: `^[a-z][a-z0-9-]*$`) |
| `version` | string | Yes | Semantic version |
| `description` | string | No | Brief description |
| `author` | string | No | Pack author |
| `license` | string | No | License identifier |
| `awf_version` | string | Yes | AWF CLI version constraint (semver range) |
| `workflows` | array | Yes | List of workflow names (must have corresponding `.yaml` files) |
| `plugins` | object | No | Legacy pack-level AWF plugin names and version constraints; `requires.plugins` wins for duplicate names |
| `requires` | object | No | Pack-level `plugins` (name → version constraint) and `agent_plugins` (provider → plugin names, for example `claude: ["egm@egm"]`). Pack commands inspect these and each listed workflow's own `requires` block. To have `awf validate` and `awf run` check a requirement, declare it in the workflow that needs it ([Requirements](/cli/user-guide/workflow-syntax.md#requirements)). |

### Pack Directory Structure

```
awf-workflow-speckit/
├── manifest.yaml          # Pack metadata
├── README.md              # Optional documentation
├── workflows/
│   ├── specify.yaml       # Workflow definitions
│   └── implement.yaml
├── prompts/
│   └── system.md          # Prompt files
└── scripts/
    └── setup.sh           # Script files
```

## Distributing Packs via GitHub Releases

Pack authors publish `.tar.gz` archives to GitHub Releases. Workflow packs are platform-independent (no OS/architecture suffix needed).

### Release Assets

Each release must include:
- A `.tar.gz` archive (e.g., `awf-workflow-speckit_1.0.0.tar.gz`)
- A `checksums.txt` file with SHA-256 hashes

### GoReleaser Configuration

```yaml
project_name: awf-workflow-speckit

archives:
  - format: tar.gz
    name_template: "{{ .ProjectName }}_{{ .Version }}"
    files:
      - manifest.yaml
      - README.md
      - workflows/*
      - prompts/*
      - scripts/*

checksum:
  name_template: checksums.txt
  algorithm: sha256

release:
  github:
    owner: your-org
    name: awf-workflow-speckit
```

### Authentication

AWF uses the same authentication chain as plugin installation:

1. `GITHUB_TOKEN` environment variable
2. `gh auth token` output
3. Unauthenticated requests (lower rate limits)

## See Also

- [Commands](/cli/user-guide/commands.md) — CLI command reference for all workflow subcommands
- [Plugins](/cli/user-guide/plugins.md) — Plugin system documentation
- [Workflow Syntax](/cli/user-guide/workflow-syntax.md) — YAML workflow definition reference
