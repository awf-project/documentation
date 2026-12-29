---
title: "Project Initialization"
description: "Initialize the ZPM project directory and its knowledge base structure before starting the MCP server or managing project memories."
source: "docs/user-guide/project-init.md"
aliases: ["/zpm/docs/user-guide/project-initialization/"]
---



Before using `zpm serve`, you must initialize a project directory with the `.zpm/` structure.

## Check Before Adding Knowledge

For a new project, [run `zpm init`](#quick-start) first. From an initialized project, run the read-only diagnostic to decide what knowledge to add.

```bash
zpm check-kb-initialized
zpm check-kb-initialized --project-root /path/to/your/project
```

In a new directory with only a `README.md` before `zpm init`, the first command reports both the README and the generated `AGENTS.md`. Even without a README, that instruction file alone triggers `brownfield_init_recommended` while the knowledge base is empty.

```json
{
  "kb_state": {
    "empty": true,
    "predicates_count": 0,
    "facts_count": 0,
    "assumptions_count": 0,
    "last_snapshot": null,
    "last_snapshot_at": null
  },
  "detected_artifacts": {
    "adrs": [],
    "agent_instructions": ["AGENTS.md"],
    "readme": ["README.md"],
    "manifests": [],
    "ci": []
  },
  "recommendation": "brownfield_init_recommended"
}
```

`kb_populated_no_action` means the active knowledge base has facts or assumptions. If it is empty, `brownfield_init_recommended` means recognized project artifacts were found; `greenfield_ready` means none were found. These are recommendations only: the diagnostic does not initialize a project, import files, or change knowledge. Use `zpm init` to create the `.zpm/` structure where needed, then add knowledge through the usual tools.

The knowledge-base counts come from the active ZPM engine. `--project-root` changes only which directory is scanned for artifacts; it does not load a different project's knowledge base. Without it, the scan starts in the process's current working directory. Artifact results are sorted paths relative to that directory, and artifact file contents are not read. See the [MCP tool contract](/zpm/reference/mcp-tools.md#check-kb-initialized-tool) for the exact artifact categories, state fields, and errors.

## Quick Start

Initialize your project:

```bash
cd /path/to/your/project
zpm init
```

Verify the structure was created:

```bash
ls -la .zpm/
# Output:
# drwxr-xr-x  kb/
# drwxr-xr-x  data/
# -rw-r--r--  .gitignore
```

Then configure your MCP client to spawn `zpm serve` — see [Configure in Your MCP Client](/zpm/getting-started/mcp-server.md#3-configure-in-your-mcp-client) in the Getting Started guide.

`zpm init` also writes MCP tool guidance into one instruction file in the current directory. If `AGENTS.md` exists, ZPM updates it. Otherwise, it updates an existing `CLAUDE.md`; if neither exists, it creates `AGENTS.md`. When both exist, `CLAUDE.md` is left untouched. The generated `## ZPM MCP Usage` section contains an intent-to-tool table derived from the same registry used by MCP `tools/list`. Tool names appear without client-specific prefixes.

## What `.zpm/` Contains

The `.zpm/` directory is divided into two parts:

| Directory | Purpose | Version Control |
|-----------|---------|-----------------|
| `.zpm/kb/` | Knowledge base: Prolog files and snapshots | ✓ Commit to Git |
| `.zpm/data/` | Runtime data: write-ahead journal and locks | ✗ Ignored by `.gitignore` |

### `.zpm/kb/` (Versionable)

Store your project's Prolog knowledge in this directory:

```
.zpm/kb/
  rules.pl              # Your custom rules
  domain.pl             # Domain-specific facts
  snapshot_001.pl       # Auto-generated snapshot
```

Files are automatically loaded on startup. Commit this directory to version control so team members have the same knowledge base.

### `.zpm/data/` (Ephemeral)

Contains runtime-only files that should not be committed:

```
.zpm/data/
  journal.wal           # Write-ahead log of all mutations
  memory-transaction.lock  # Coordinates predicate renames
```

The `.gitignore` file automatically excludes this directory.

## Idempotent Initialization

Run `zpm init` again after upgrading ZPM to refresh its MCP tool table. An existing `.zpm/` knowledge base is preserved, while the selected instruction file may change:

```bash
zpm init    # Prints "Initialized .zpm/ project directory" on first run
zpm init    # Prints ".zpm/ project directory already initialized" on later runs
```

ZPM appends the guidance to an instruction file without a generated section, adding a newline first if needed. If the file contains exactly one `<!-- zpm:mcp:start -->` and one later `<!-- zpm:mcp:end -->`, ZPM replaces that delimited block; content before and after it stays intact. A rerun with current guidance leaves the file unchanged. When a change is needed, ZPM replaces the file atomically and preserves its permissions.

Previously, rerunning `zpm init` on an initialized project returned without editing instructions. If your workflow depends on that behavior, review the selected instruction file before rerunning: any text inside the ZPM markers is managed by ZPM. Put custom instructions outside the markers. No new flag is needed to refresh guidance.

## Per-Project Isolation

Each project has a fully independent knowledge base. Run multiple instances of `zpm serve` in different projects without cross-contamination:

```bash
# Terminal 1: Project A
cd ~/projects/project-a
zpm init
zpm serve

# Terminal 2: Project B
cd ~/projects/project-b
zpm init
zpm serve

# Facts asserted in project-a do not appear in project-b
```

## Automatic Discovery

Once initialized, `zpm serve` automatically finds `.zpm/` by walking up the directory tree. You can run `zpm serve` from any subdirectory:

```bash
cd ~/.local/share/project-a/src/components
zpm serve     # Finds .zpm/ in ~/.local/share/project-a/
```

If no `.zpm/` is found in the directory ancestry, `zpm serve` exits with a clear error:

```
error: no project directory found
hint: run 'zpm init' to initialize a project
```

## Team Workflow

1. **Initialize once per project:**
   ```bash
   git clone https://github.com/example/my-project.git
   cd my-project
   zpm init
   ```

2. **Commit the knowledge base:**
   ```bash
   # Add your Prolog rules
   echo "parent(alice, bob)." > .zpm/kb/facts.pl
   
   git add .zpm/kb/
   git commit -m "Add initial knowledge base"
   ```

3. **Clone and use in another environment:**
   ```bash
   git clone https://github.com/example/my-project.git
   cd my-project
   ```
   Open the project in your MCP client — it spawns `zpm serve`, which loads `facts.pl` automatically on startup.

## Troubleshooting

**"no project directory found"**
- Run `zpm init` in your project root
- Ensure you're running `zpm serve` from within the project tree, not from an unrelated directory

**"Permission denied" during init**
- Check write permissions in the current directory: `ls -ld .`
- Ensure the filesystem is writable

**Instruction synchronization fails during init**
- If the diagnostic names `marker validation: AmbiguousInstructionMarkers`, fix unmatched, reversed, nested, or duplicate `<!-- zpm:mcp:start -->` / `<!-- zpm:mcp:end -->` markers in the selected instruction file, then rerun `zpm init`. ZPM leaves that file unchanged when marker validation fails.
- For a write or rename failure, check the selected file and its parent directory permissions. The diagnostic identifies the file and failing stage. ZPM leaves the existing instruction file intact if replacement fails; on a first run, `.zpm/` may already have been created before this error. Rerun after fixing the problem.

**Degraded mode (in-memory only persistence)**
- `.zpm/data/` exists but is read-only
- Snapshots and journal operations fall back to in-memory storage (no persistence)
- Check directory permissions: `ls -ld .zpm/data/`

## See Also

- [CLI Reference](/zpm/reference/cli.md) — `zpm init` command details
- [Knowledge Base Persistence](/zpm/user-guide/persistence.md) — How snapshots and journals work
