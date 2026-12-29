---
title: ".towerignore — the index ignore source"
slug: "towerignore"
source: "docs/towerignore.md"
aliases: ["/tower/docs/reference/towerignore/"]
---

Tower's file index is **authoritative and independent of git**. The walker no
longer consults `.gitignore`, `.git/info/exclude`, or the global gitignore. The
user-level `.towerignore` applies before `.towerignore` files at the workspace
root and in eligible subdirectories. These are the only index ignore-rule sources.

This decouples what the agent/LLM can see from what git tracks: build output and
secrets you keep out of the index are governed by tower, not inherited from
whatever happens to be in `.gitignore`.

---

## Behaviour

- **Ignore sources.** Only user and workspace `.towerignore` files are read. Git
  ignore files are ignored entirely (`git_ignore`, `git_exclude`, `git_global`
  are all off).
- **User-level defaults.** Tower reads `$XDG_CONFIG_HOME/tower/.towerignore` when
  `XDG_CONFIG_HOME` is absolute and nonempty. Otherwise it reads
  `$HOME/.config/tower/.towerignore` when `HOME` is available. If no path can be
  determined or the file is absent, there are no user-level rules. The file's
  patterns are rooted at each workspace root and apply to every workspace.
- **Same syntax as `.gitignore`.** Glob patterns, directory patterns (`logs/`),
  prefix patterns (`logs/*`), and `!` negation to re-include a previously excluded
  path all work identically.
- **Cascading per-directory.** Workspace rules take precedence over user-level
  rules; a later match wins, including `!` negation. A `.towerignore` may live in
  any subdirectory and applies to that subtree, exactly like nested `.gitignore`
  files. Startup reconciliation, `tower_reindex`, and Linux directory
  subscriptions use these rules.
- **Hidden files and `.git/` are always skipped**, independent of any
  `.towerignore` content. Symlinks are never followed.
- **Honored outside a git repo.** Rules apply even when the workspace is not a git
  repository.
- **The live watcher honours `.towerignore` and the hidden-file rule**, consistent
  with startup reconciliation. A file created or modified _after_ startup that matches an
  ignore pattern (or is hidden) is **never indexed** — a secret dropped in while the
  engine runs stays out of the index, exactly as it would on a cold scan. If an
  existing indexed file _becomes_ ignored (its path starts matching a pattern), the
  watcher **drops it from the index** on the next event for that path.

### When `.towerignore` is absent

If the workspace file is absent, Tower uses the user-level rules alone. If both
files are absent, Tower does not fail: it warns on stderr and indexes everything
except `.git/` and hidden files:

```
tower: warning — no .towerignore found at <workspace>; indexing all non-hidden
files. Run `tower init` to scaffold one.
```

The warning fires once per boot when neither file exists. A present user-level
file suppresses the warning even when the workspace file is absent.

### When `.towerignore` is invalid

A malformed user-level file causes path classification to return
`PathExclusionError::PolicyEvaluation`. Filesystem walks warn and skip that
file as a whole; they do not apply its valid lines. Correct the file before
relying on its exclusions. Workspace `.towerignore` parse failures also cause
policy evaluation errors during classification.

### Compatibility with earlier versions

If no user file exists, existing workspaces retain their previous ignore
behavior. If you already have a file at the user-level path, its rules now
apply to every workspace. Add `!` overrides in a workspace file where those
defaults should not apply, or remove the shared rule from the user file.

---

## ⚠️ BREAKING CHANGE

**Existing workspaces that relied on `.gitignore` to keep files out of the index
will see their index grow.** Anything previously excluded only by `.gitignore`
(for example `target/`, `node_modules/`, `dist/`, build caches, and crucially any
secrets) is now indexed and therefore visible to the agent/LLM — until you add an
applicable `.towerignore`.

**Migration:** run `tower init` at the workspace root to scaffold a default
`.towerignore`, then add any project-specific patterns. Put rules shared by all
workspaces in the user-level file; keep project-specific rules in the workspace
file. If you previously curated a `.gitignore` for index hygiene, copy the
relevant exclusion patterns across — they use the same syntax.

Exclude non-hidden credentials and generated files before starting Tower.
Hidden paths such as `.env` are already excluded by the hidden-file rule.

---

## Scaffolding with `tower init`

```bash
tower init
```

Creates `.towerignore` at the resolved workspace root when absent. If a regular
`.towerignore` already exists, Tower leaves it unchanged, prints a note, creates a missing
`.tower/config.toml`, synchronizes the agent instructions, and exits successfully. A second
run with both files present also succeeds. If the existing `.towerignore` is a directory or
another non-regular file, initialization fails before creating the configuration or
synchronizing instructions. See [initialization](/tower/user-guide/configuration.md#initialize-without-overwriting-files)
for the diagnostic and recovery steps.

### Default template

```gitignore
# tower index ignore — authoritative, independent of .gitignore.
# Same syntax as .gitignore. Negate with ! to re-include a path.

# Build artifacts
target/
node_modules/
dist/
vendor/

# Secrets (must never be fed to the agent/LLM)
*.key
*.pem
.env
.env.*
secrets/
```

---

## Examples

Exclude a directory's contents but keep one file:

```gitignore
logs/*
!logs/keep.log
```

Per-directory override — a `.towerignore` inside `crates/ast/` applies only to
that subtree:

```
workspace/
├── .towerignore          # root rules (cascade everywhere)
└── crates/ast/
    └── .towerignore      # additional rules scoped to crates/ast/
```

For example, if the user file contains `*.log` and the workspace root file
contains `!keep.log`, `keep.log` is eligible while `debug.log` remains excluded.
To reopen a directory excluded by a user rule such as `node_modules/`, negate
the directory in the workspace file with `!node_modules/`.

---

## Linux watcher subscriptions

On Linux, Tower places a nonrecursive inotify watch on the workspace root and
each directory eligible for indexing. It does not subscribe to excluded
directory trees, including trees excluded by a nested `.towerignore`. This
reduces inotify watch use for ignored build output such as `target/`. A watched
directory can still contain ignored files; the event processor filters those
events before indexing. `.gitignore` alone does not exclude a directory.

For example, with `target/` in the root `.towerignore`, `target/project/` has no
watch. Moving `target/project/` to `project/` makes Tower subscribe to the
eligible tree and reconcile its existing files. Moving it back removes its
subscriptions and indexed files. New directories and changes to an applicable
workspace or user-level `.towerignore` also update subscriptions and reconcile
the index. Tower watches the user file and its existing parent directories so
creation, replacement, and edits can be observed. Other watcher backends retain a
recursive watch on the workspace root.

---

## Implementation notes

- Walker: `WorkspacePathExclusion::walk_builder` in
  `crates/core_engine/src/adapters/fs/path_exclusion.rs` configures the `ignore`
  crate's `WalkBuilder` (git off, user ignore file before cascading workspace
  files). Classification seeds its matcher with user rules and rereads the file
  on each classification. Startup reconciliation, forced reindex, and the Linux
  directory-watch manager use this eligibility walk.
- Live watcher: `DirectoryWatches` in
  `crates/core_engine/src/adapters/watcher/directory_watches.rs` manages Linux
  subscriptions. `EventProcessor` filters ignored events within watched
  directories. The watcher worker reconciles the index when a directory moves
  across the eligibility boundary or an ignore file changes. Events from user
  ignore paths outside the workspace trigger reconciliation without staging
  those paths as workspace files.
- Constants: `TOWERIGNORE_FILE_NAME` (`.towerignore`) and `DEFAULT_TOWERIGNORE`
  (the template above).
- The absent-file warning (`warn_if_towerignore_absent`) lives in the public entry
  points, not in the shared walker, and checks for both user and workspace files.
