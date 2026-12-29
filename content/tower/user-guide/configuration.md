---
title: "Workspace configuration"
source: "docs/user-guide/configuration.md"
aliases: ["/tower/docs/user-guide/workspace-configuration/"]
---

Tower reads optional settings from a user-level file and then from
`<workspace>/.tower/config.toml`. The workspace file overrides user defaults.
The parser is strict: malformed TOML and unknown keys fail startup rather than being ignored.
If neither file exists, Tower uses its built-in defaults.

## Language-server lifetime

To retire resident language servers after inactivity, configure an idle
timeout in the effective configuration:

```toml
[lsp]
idle_timeout_secs = 300
```

This timeout applies to language-server sessions, not the workspace daemon.
An active operation keeps its server leased. Expired sessions are swept when
the LSP pool next handles activity; expiry does not require a separate timer.
Dead sessions are also removed on pool activity. See
[resident language-server sessions](/tower/reference/mcp-tools.md#resident-language-server-sessions)
for the workspace ownership rules that determine which files share a server.

## User and workspace configuration

The user-level ignore file uses the same config directory as `config.toml` but
is a separate file: `$XDG_CONFIG_HOME/tower/.towerignore`, or
`$HOME/.config/tower/.towerignore` when XDG is unset, empty, or relative. Its
rules apply to every workspace before workspace `.towerignore` files. A
workspace rule can override a user rule with `!` negation. See the
[ignore reference](/tower/reference/towerignore.md) for precedence, examples,
and malformed-file behavior. `tower init` creates the workspace ignore file
when absent; it does not create the user-level file.

Tower finds the user-level file at `$XDG_CONFIG_HOME/tower/config.toml` when
`XDG_CONFIG_HOME` is an absolute, nonempty path. If it is unset, empty, or relative,
Tower uses `$HOME/.config/tower/config.toml` instead. If neither location can be
determined, Tower reads only the workspace file. A missing file at either location
is allowed. `tower init` creates the workspace file when absent; it does not create
the user-level file. Existing workspaces behave as before when no user-level
file exists.

Tables merge recursively by key. A workspace value replaces the same user-level
value, including an entire array; keys present only in the user-level file remain.
For example, with this user-level file:

```toml
[daemon]
idle_timeout_secs = 5
connection_timeout_secs = 99

[extensions]
disabled = ["lint", "debug"]
```

and this workspace file:

```toml
[daemon]
connection_timeout_secs = 7

[extensions]
disabled = ["debug"]
```

the effective daemon values are `idle_timeout_secs = 5` and
`connection_timeout_secs = 7`. Only `debug` is disabled: the workspace array
replaces the user-level `disabled` array. The same key-by-key rule applies to
nested tables such as `[lsp.rust]` and `[lint.rust]`, so a workspace can override
one field while inheriting the other required fields. Restart the workspace
daemon after changing either file to load the new settings.

Each file is parsed before the merge. Malformed TOML, unknown keys, and legacy
`[plugins]` settings fail startup even if a workspace override would replace
them. Parse errors name the file containing the invalid setting. The merged
configuration is then validated for constraints involving multiple settings,
such as dependency roots and the LSP supervision margin. Errors from that
validation can name the workspace path even when a value came from the user
file. `agent_memory.provider.timeout_ms = null` retains its specific invalid
timeout error in either file. Relative `[[dependencies.roots]]` paths resolve
from the workspace root, including roots declared in the user-level file.

## Initialize without overwriting files

```bash
tower init
```

Initialization creates `.tower/config.toml` and `.towerignore` only when the corresponding file
does not already exist. It preserves existing bytes and does not create an index-completion marker
or start formatters. For each existing file, Tower prints a note and
continues. For example, a workspace with a hand-written `.towerignore` but no configuration
gets a new `.tower/config.toml` while keeping its ignore rules unchanged. Repeating `tower init`
when both files already exist succeeds, reports both notes, and still synchronizes the agent
instructions. Previously, an existing `.towerignore` stopped initialization before Tower could
create a missing configuration or update the instructions; rerun `tower init` to finish setup.

If `.towerignore` exists but is not a regular file, such as a directory, initialization fails
with `failed to write <path>: <path> exists but is not a regular file`. In that case Tower does
not create the configuration or synchronize instructions. Replace the non-file entry with a
regular `.towerignore`, then rerun the command.

After successful scaffolding, `tower init` also writes a Tower MCP guidance block in one instruction
file at the resolved workspace root. It selects `AGENTS.md` if present, otherwise `CLAUDE.md` if
present, otherwise creates `AGENTS.md`. If both files exist, only `AGENTS.md` is selected. Tower
reports the selected path as `created`, `updated`, or `unchanged`. A scaffolding failure leaves both
instruction files untouched.

To refresh guidance after upgrading Tower, or recover from a guidance update failure, run:

```bash
tower init --sync-instructions
```

This command uses the same workspace root resolution as `tower init`. When running it elsewhere,
use `tower --workspace-dir /path/to/project init --sync-instructions`. It changes only the selected
root instruction file, leaving configuration, `.towerignore`, and index data untouched. It never
falls back to the other instruction file if the selected one cannot be updated.

Tower appends a block between `<!-- tower:mcp:start -->` and `<!-- tower:mcp:end -->` when neither
marker exists. Later runs replace only that block and preserve surrounding text, newline style,
and permissions. A current block is left byte-identical. If a marker is missing, reversed, nested,
or repeated, fix the markers in the reported file and rerun the refresh command. Symlinks,
non-regular files, unreadable files, and invalid UTF-8 also cause a nonzero exit without changing
the selected file. If guidance synchronization fails after scaffolding, the completed scaffold
files remain in place; correct the reported cause and use the refresh command to finish.

The generated list covers eligible native tools and installed, enabled bundled extensions known
without starting the daemon or sidecars. It omits tools whose availability depends on runtime
configuration or discovery. Agents should consult the connected server's live `tools/list` for
the current tool inventory. See the [MCP tool reference](/tower/reference/mcp-tools.md) for tool
arguments and results.

## Canonical sections

Workspace event history is enabled by default. To change its per-workspace bounds, set:

```toml
[workspace_events]
max_retained_events = 10000
max_subscribers = 256
subscriber_inactivity_secs = 2592000 # 30 days
```

Each value must be a positive integer no greater than 4,294,967,295. An omitted field uses its
default; an invalid value fails startup. Retention can remove events before a disconnected
subscriber returns, and inactive or capacity-evicted subscribers lose their checkpoints. Callers
of the internal replay use case receive an explicit gap in either case. See the
[workspace event replay reference](/tower/reference/workspace-event-replay.md) for recovery and
delivery semantics. This release does not expose replay through an MCP tool.

Agent memory uses the first-party `agent_memory` sidecar. With the sidecar installed, the omitted
`[agent_memory]` section uses durable storage and lexical retrieval. To set a startup fallback or
filter sensitive text before it is stored, add:

```toml
[agent_memory.storage]
startup_policy = "fail" # fail, read_only, or in_memory

[[agent_memory.privacy.rules]]
id = "credential"
pattern = "(?i)api[_-]?key\\s*[:=]\\s*\\S+"
action = "reject" # or redact, with a required replacement string
```

The default `fail` policy does not silently switch stores. `read_only` requires a compatible,
consistent existing store; `in_memory` permits volatile operation and reports when durable data is
unavailable. Responses identify the selected `persistence_mode`; mutations report `durable` only
after a durable commit. Privacy rules are prospective: changing a rule does not scrub existing
records or external backups. The host owns `.tower/agent_memory/` and chooses its storage namespace.
See [agent memory](/tower/user-guide/agent-memory.md) for the tool workflow and
[the MCP reference](/tower/reference/mcp-tools.md#agent-memory-extension-tools) for limits and result codes.

Cross-project read-only queries use the strict `[projects]` section. Each
`[[projects.queryable]]` entry must declare a unique stable `id`, display `name`,
and configured workspace `path`. Tower never discovers additional projects.

```toml
[projects]
# Bounds locating, spawning, and initializing a configured target daemon.
# Defaults to 10 seconds; it must be a positive integer.
external_availability_timeout_secs = 10

[[projects.queryable]]
id = "api"
name = "API service"
path = "../api"
```

Configured projects remain read-only targets. Duplicate IDs, names, or resolved
workspace paths fail configuration loading. A temporarily unavailable configured
path remains listed but a query against it returns a bounded, project-attributed
error; it does not impair local workspace queries. See [cross-project
queries](/tower/user-guide/project-queries.md) for the tool workflow and selector rules.

Command execution is opt-in under `[shell]`. When disabled or absent, the
`tower_run_command` tool is not exposed. Each command is a direct argv entry;
Tower does not interpret request input as shell syntax, pipelines, redirections,
or background jobs.

```toml
[shell]
enabled = true
timeout_secs = 30
stdout_max_bytes = 65536
stderr_max_bytes = 65536

[[shell.commands]]
name = "check"
argv = ["cargo", "check", "--workspace"]
```

Command names must be unique identifiers beginning with a letter or digit. The
configured executable and its fixed arguments are combined with request
arguments. Requests may supply an optional workspace-relative `cwd`; absolute
paths, traversal, missing directories, files, and symlink escapes are rejected
before spawning a process. See [running configured commands](/tower/user-guide/shell-commands.md)
for the MCP request and result contract.

`timeout_secs` must be between 1 and 86,400 seconds. Each output limit must be
between 1 and 16,777,216 bytes. Unknown fields and invalid values fail startup.

Dependency search roots use the strict `[dependencies]` section. They are indexed
as a separate, bounded read-only snapshot and are included only when a search
request explicitly sets `scope.dependencies = true`.

```toml
[dependencies]
ignore = ["target/", "*.generated.rs"]
max_files = 10000
max_file_bytes = 1048576
max_total_bytes = 67108864

[[dependencies.roots]]
id = "library"
path = "../library-src"
```

Root paths resolve relative to the workspace, and each root requires a unique
validated `id`. The limits must be positive. Missing or temporarily unavailable
roots remain non-fatal and are reported by scoped search results; invalid TOML,
unknown fields, unsafe roots, invalid ignore rules, duplicate IDs, and invalid
limits fail startup. See [dependency search](/tower/user-guide/dependency-search.md) for the
request and result contract.

Native sidecars are controlled by `[extensions]`:

```toml
[extensions]
disabled = ["hello"]
# Optional: request_timeout_secs = 30
```

The workspace file can also list independently built package roots:

```toml
[extensions]
linked = ["/absolute/path/to/weather"]
```

Use `tower extension link <package> --workspace-dir <workspace>` to validate a package and
record its canonical path. `linked` defaults to an empty array. It is workspace-only: placing
it in the user-level configuration fails loading, even when the workspace overrides it.
Tower revalidates links when the daemon starts; see [Develop an external extension](/tower/user-guide/develop-external-extension.md)
for the build, link, discovery, and error workflow.

`request_timeout_secs` is optional. When omitted, Tower does not apply a finite host-side budget to
sidecar initialization, requests, or events. When LSP is enabled and this value is present, it must
be at least two seconds so one second remains for the host response; Tower passes the remaining budget to resident LSP
sessions for diagnostics. Reference lookup has no implicit index-settling deadline: servers that
signal readiness are awaited after a new document sync; servers without optional readiness signals
complete through their LSP response. A diagnostics timeout is returned as `server_timeout` and leaves the
sidecar available for subsequent calls. The internal `diagnostics_timeout_secs` initialization field
is generated by Tower; it is not a TOML setting.

To enable explicit reload of an eligible running extension, configure every positive bound below:

```toml
[extensions.reload]
operation_timeout_secs = 30
initialize_timeout_secs = 10
drain_timeout_secs = 5
event_buffer_capacity = 1024
```

Omitting the section or any value leaves reload unconfigured; `tower_extension_reload` returns `reload_not_configured` without starting a candidate. These values have no implicit defaults and do not inherit `request_timeout_secs`. See [Reload a running extension](/tower/user-guide/reload-running-extension.md) for the manifest opt-in and activation rules.

For `tower extension watch`, the effective configuration also accepts:

```toml
[extension_watch]
dedicated_workspace = true
grouping_interval_ms = 200
restart_attempt_limit = 3
```

`dedicated_workspace` defaults to `false`: a validated build is staged, but Tower does not
automatically restart the daemon. Set it to `true` only for a workspace reserved for extension
development. Tower still defers activation if the daemon is not ready, another client is connected,
or a tool dispatch is active. `grouping_interval_ms` defaults to 200 and must be a positive integer.
`restart_attempt_limit` defaults to 3 and must be an integer from 1 through 4,294,967,295; it is
one shared budget for candidate startup and rollback recovery. Invalid values or unknown fields
fail configuration loading. See [Watch a local extension](/tower/user-guide/watch-local-extension.md)
for the command and recovery workflow.

Semantic code retrieval is opt-in under `[semantic_context]`:

```toml
[semantic_context]
enabled = true

[semantic_context.embedding]
provider = "openai_compatible"
base_url = "http://127.0.0.1:11434/v1"
model = "nomic-embed-text"
timeout_ms = 30000
batch_size = 32
allow_remote = false

[semantic_context.timeouts]
search_ms = 30000
# reindex_ms = 900000

[semantic_context.chunking]
target_bytes = 4096
overlap_bytes = 512
max_file_bytes = 2097152

[semantic_context.store]
backend = "sqlite"
```

Omitting the section or setting `enabled = false` keeps semantic tools discoverable but returns
`{"status":"unsupported","reason":"provider_not_configured"}`; no semantic database is opened.
When enabled, omitted fields use the defaults shown. The service and model must already be available.
`timeout_ms` bounds each embedding call; `search_ms` bounds a complete interactive operation.
`reindex_ms` optionally bounds a complete rebuild and startup catch-up; without it, there is no
semantic rebuild deadline. An explicit `[extensions].request_timeout_secs` can still cap host
supervision. `embedding.batch_size` defaults to 32 and caps the number of chunk snippets in each
provider request during catch-up and explicit reindex. Batches can span files. Catch-up sends
complete batches as events arrive and sends any remainder at its fence. The provider timeout applies
to each request; the catch-up or reindex deadline still bounds the whole operation. Changing the
model, dimensions, or chunking can require a semantic rebuild.

The only supported store backend is SQLite at `.tower/semantic_context/index.sqlite3`. The optional
`embedding.dimensions` sets a positive expected vector size; `embedding.api_key_env` names an
environment variable containing a bearer token. Set `embedding.allow_remote = true` together with
an explicit HTTPS `base_url` to send workspace code to a non-loopback service. Redirects and URL
credentials are rejected. See [semantic retrieval](/tower/user-guide/semantic-retrieval.md) for the workflow and
[MCP tool reference](/tower/reference/mcp-tools.md#semantic-context-extension-tools) for request fields.

Host-owned formatters are configured under `[formatter.tools.<id>]`:

```toml
[formatter.tools.rustfmt]
argv = ["rustfmt", "--edition", "{rust_edition}"]
extensions = ["rs"]
# Optional: timeout_secs = 30

[formatter.tools.php-cs-fixer]
mode = "inplace"
argv = ["php-cs-fixer", "fix", "{path}"]
extensions = ["php"]
```

Formatter modes are `filter` (the default; stdin to stdout) and `inplace` (the host-managed
temporary file is passed to the command). Use `{path}` where the command needs the file path.
The generated configuration includes the standard formatter mappings; edit or remove them for a
project's toolchain.

For Rust files, `{rust_edition}` resolves to the edition of the crate or target that owns the
source file. Tower queries `cargo metadata --no-deps --offline` using the nearest `Cargo.toml`;
this handles inherited workspace editions, target-specific editions, legacy `[project]` manifests,
and target sources outside their package directory. If Cargo cannot provide metadata, Tower reads
the nearest package manifest and its inherited workspace edition. This fallback does not resolve
target-specific editions. A file with no owning package uses edition `2015`. Tower refreshes cached
Cargo metadata when a manifest used by that metadata changes.

New configurations created by `tower init` use `{rust_edition}`. Initialization preserves an
existing `.tower/config.toml`, so a previous `argv = ["rustfmt", "--edition", "2021"]` keeps using
2021 until you replace `"2021"` with `"{rust_edition}"`. The placeholder is substituted in
formatter arguments only when present; other formatter commands are unaffected.

Linters are configured per language under `[lint.<language>]`. `timeout_secs` is an optional positive
integer. When omitted, the lint command has no Tower-controlled duration limit. When present, it is
the maximum time allowed for each lint command, including commands used to prepare or verify a lint
fix:

```toml
[lint.rust]
command = "cargo"
args = ["clippy", "--message-format=json"]
timeout_secs = 10
extensions = ["rs"]
format = "rustc-json"
target = "none"
```

Zero, negative, fractional, non-integer, and unrepresentable values fail configuration loading.
Tower derives the lint-specific host budget as
the maximum of any explicitly configured `[extensions].request_timeout_secs` and
`2 * timeout_secs + 1` seconds for each explicitly limited lint entry. This allows both fix passes
and response handling. If neither host nor lint limit is configured, lint host supervision has no
duration limit. The global extension deadline and unrelated extensions are unchanged.
Set an external MCP client's request deadline above this budget, with room for daemon preparation
and transport. A workspace-wide lint request can run commands for several files and may need a
larger client deadline.

Formatter tools use the optional `timeout_secs` field under `[formatter.tools.<id>]`. If omitted,
Tower does not impose a formatter operation deadline. If set, the explicit budget applies to the
formatter subprocess and its filter or inplace commit path; process termination and reaping remain
bounded cleanup safeguards.

Debug language entries may set optional `default_timeout_secs`, and rr recording may set optional
`record_timeout_secs`. Omitting either leaves that operation without a Tower-controlled duration
limit; `idle_ttl_secs`, shutdown, and process cleanup remain separate lifecycle controls.

## Operation timeout migration

**BREAKING:** absent operation timeout settings no longer impose finite Tower deadlines. To retain
previous implicit limits, set the relevant positive values explicitly:

| Operation                                         | Previous implicit limit | Configuration                                                    |
| ------------------------------------------------- | ----------------------- | ---------------------------------------------------------------- |
| Host sidecar initialization, requests, and events | 30 seconds              | `request_timeout_secs = 30` under `[extensions]`                 |
| Lint commands                                     | 2 seconds               | `timeout_secs = 2` under each affected `[lint.<language>]`       |
| External formatter                                | 30 seconds              | `timeout_secs = 30` under each affected `[formatter.tools.<id>]` |
| rr recording                                      | 60 seconds              | `record_timeout_secs = 60` under `[debug.record]`                |

LSP also had separate internal 10-second request and 60-second diagnostics limits. These implicit
limits are removed. Set `[extensions].request_timeout_secs` to bound LSP operations; diagnostics
receive one second less than that host budget. Debug adapter operations have no implicit default;
set `[debug.<language>].default_timeout_secs` or a tool-level timeout if needed. Tool-level debug
and rr timeouts override their configured defaults.

Tower's operation limits are separate from daemon connection and preparation deadlines, debug
session idle TTL, shutdown escalation, cancellation, crash detection, and process cleanup. External
clients, language servers, operating systems, and tools may enforce their own limits.

The daemon has separate connection and preparation deadlines. The connection deadline only covers
locating or spawning the workspace daemon; it does not cancel preparation already owned by that
daemon. The preparation deadline bounds a workspace-dependent request while reconciliation or
capability catch-up is still running.

```toml
[daemon]
idle_timeout_secs = 30
connection_timeout_secs = 10
preparation_timeout_secs = 10
```

The built-in `ast` and `lsp` sidecars already have readiness families. Additional sidecars can be
mapped by manifest name to `ast` or `lsp`:

```toml
[extensions.readiness]
my_ast_extension = "ast"
```

`readiness_controls` is for an extension that implements a non-exhaustive public control callable
while catch-up is in progress. It cannot be configured for the built-in `ast` or `lsp` sidecars.

Other supported top-level sections configure language servers, linters, and debugging. See the
relevant reference pages and generated comments for their fields. Configuration is strict: unknown
keys and zero-valued daemon deadlines fail startup.

## Migrate legacy configuration manually

**BREAKING:** the old top-level `[plugins]` schema is no longer accepted. This includes an empty
table, its `disabled` setting, formatter entries, and files mixing legacy and canonical sections. Startup
fails before the engine or any sidecar starts, and the file is left unchanged.

Replace extension settings with `[extensions]` (including `disabled`) and formatter entries with
`[formatter.tools.<id>]`. Do not rely on automatic rewriting: Tower intentionally requires the
user to review and edit the configuration. After replacing the legacy sections, rerun the daemon;
malformed TOML and unknown keys remain errors.

## Startup and recovery

The daemon acquires workspace lifetime ownership and binds its local transport before opening the
index or preparing extensions. This lets `tower mcp` initialize promptly while preparation continues;
a client timeout does not release daemon ownership or start a competing Sled owner. Use
`tower status` to inspect the current generation and readiness of the workspace, AST, and LSP
families.

Workspace-dependent calls are gated independently. During preparation they either wait up to
`preparation_timeout_secs` or return structured readiness errors. A configured capability that fails
is reported as degraded or failed; an absent or disabled capability is reported as unavailable.

The daemon reconciles the eligible filesystem inventory with the persisted index on every startup,
even if a previous scan-completion marker exists. It uses `.towerignore` and the same eligibility
rules as `tower_reindex`, preserves surviving identities, and reports added, removed, and unchanged
counts on `stderr`. A failed reconciliation does not expose a partial service; the next startup
retries the repair.

See [`.towerignore`](/tower/reference/towerignore.md) for visibility rules and
[the MCP reference](/tower/reference/mcp-tools.md) for the explicit reindex operation.
