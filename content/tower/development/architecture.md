---
title: "Architecture"
source: "docs/architecture.md"
aliases: ["/tower/docs/development/architecture/"]
---

Tower is a Rust binary (`tower`) exposing a virtual file system, text processing, mass-refactoring,
and AST analysis over a JSON-RPC 2.0 stdio interface (MCP). Its internal structure follows
**Domain-Driven Design + Hexagonal (Ports and Adapters) + Microkernel**, where the extension host
is the kernel extension point.

> **Extensibility model.** Tower extends the headless engine through **out-of-process native
> extensions** (sidecars): standalone binaries the host spawns as child processes and drives over a
> JSON-RPC 2.0 protocol on stdio. Isolation is the **OS process boundary**. (Previously this was an
> embedded `wasmtime` WASM sandbox; it was replaced in spec 20. See [extensions.md](/tower/reference/extensions.md).)
> The engine itself is a single static binary — no WASM, no WASI SDK, no JVM, no Node.

## Layer overview

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  INBOUND DRIVERS  (stdin / future: CLI, LSP)                                │
│                                                                             │
│   MCP transport (JSON-RPC 2.0, newline-delimited, no Content-Length)        │
│   serve(reader, writer, &mut dyn ToolRegistry)                              │
└──────────────────────────────┬──────────────────────────────────────────────┘
                               │  calls ToolRegistry::call / list
┌──────────────────────────────▼──────────────────────────────────────────────┐
│  ADAPTERS LAYER  (adapters/)                                                │
│                                                                             │
│   MCP / Native           Extension              Storage     FS     Watcher  │
│   ─────────────────      ───────────────────    ───────     ────   ──────── │
│   NativeToolRegistry     SidecarHostAdapter     Sled        RealFs Notify   │
│   ExtensionMergedRegistry  ExtensionSupervisor  Adapter            Adapter  │
│   Workspace event history: SledWorkspaceEventStore / in-memory store       │
│   serve() transport      discovery / manifest                               │
└──────┬─────────────────────────┬───────────────────┬────────────────────────┘
       │ SearchUseCase           │ ExtensionHostPort  │ StoragePort
       │ FileMutationUseCase     │ FormatQueuePort    │ FileSystemPort
       │ WorkspaceEventUseCase   │ WorkspaceEventStorePort
       │                         │ AstIndexPort       │
┌──────▼─────────────────────────▼───────────────────▼────────────────────────┐
│  PORTS (traits)                                                             │
│                                                                             │
│   Inbound (driving)          Outbound (driven)                              │
│   ─────────────────          ─────────────────                              │
│   SearchUseCase              StoragePort      (get/put/put_batch/delete/     │
│   FileMutationUseCase         blobs/scan-complete marker)                   │
│   WorkspaceEventUseCase      WorkspaceEventStorePort (append/replay/        │
│                              checkpoints/retention)                        │
│                              FileSystemPort   (read/write/rename/delete/    │
│                               mkdir/scan)                                   │
│                              AstIndexPort     (index cache get/put)         │
│                              FormatQueuePort  (enqueue format request)      │
│                              ExtensionHostPort (on_file_indexed/changed/    │
│                               deleted, declared_tools, invoke)              │
└──────────────────────────────┬──────────────────────────────────────────────┘
                               │ no I/O imports — only port traits
┌──────────────────────────────▼──────────────────────────────────────────────┐
│  DOMAIN (domain/)   #![forbid(unsafe_code)]                                 │
│                                                                             │
│   ProjectWorkspace   FileId (generational)   VirtualFile   RelativePath     │
│   InvertedIndex      SearchService           FileMutationService            │
│   GlobalReplaceService   ExtensionRegistry   ExtensionInstance (trait)      │
│   WorkspaceEventService  WorkspaceEvent / SubscriberCheckpoint             │
└─────────────────────────────────────────────────────────────────────────────┘
```

## The golden rule

The `agent_memory` sidecar owns record validation, privacy, and retrieval rules. Physical storage
stays in the host behind a dedicated `AgentMemoryStoragePort`, separate from the VFS `StoragePort`.
The host derives a project-and-extension-private namespace for the active `agent_memory` manifest
when it declares the storage capability. The durable adapter commits canonical records and baseline lexical
projections atomically under `.tower/agent_memory/`; the in-memory adapter follows the same port
contract. See [ADR 0011](/tower/adr/0011-host-owned-agent-memory-storage.md) for the storage decision.
During extension discovery, the host checks the storage declaration, extension identity, and
canonical workspace root before spawning a sidecar that needs storage. On denial it registers a
placeholder instance for the manifest's tools. The MCP adapter maps the internal error `-32008`
to a tool error with a typed reason in `structuredContent`. The placeholder does not enter the sidecar supervisor or accumulate
quarantine faults. The host logs the denial once when it discovers the extension.

Workspace event replay has a separate domain use case and store port. The production store shares
the VFS Sled database so a committed file projection and event can be flushed before success;
the in-memory store passes the same behavioral contract. The existing extension publisher remains
responsible for live generation-local delivery. See the
[workspace event replay reference](/tower/reference/workspace-event-replay.md) for the application
contract and [ADR 0013](/tower/adr/0013-persistent-workspace-event-replay.md) for the decision.

The `domain/` module contains `#![forbid(unsafe_code)]` and imports **zero** infrastructure
crates. There is no `sled`, `std::process`, `notify`, or `std::fs` anywhere under `domain/`.
Domain services receive port trait objects through their constructors and talk exclusively
through those interfaces. Violation = hexagonal boundary crossed.

The extension host is part of this: `domain/extension_host/` (the `ExtensionRegistry`) holds the
routing, event-fan-out, and quarantine **policy** and imports only the pure `extension_protocol`
types — never `std::process`. The process spawn/stdio/kill lives in `adapters/extension/`.

```
// Enforced in domain/mod.rs:
//! Invariant: no `sled`, `fs`, `std::process`, or `notify` imports here. Everything
//! in this module is constructible and assertable without any I/O.
```

## Crate layout

```
crates/
├── core_engine/           Host binary (tower) + lib
│   └── src/
│       ├── domain/        Pure business logic; no I/O
│       │   ├── extension_host/  ExtensionRegistry, ExtensionInstance trait (policy only)
│       │   └── workspace_event/ WorkspaceEventService, event and replay model
│       ├── ports/         Trait contracts (inbound + outbound)
│       └── adapters/      Concrete infrastructure wiring
│           ├── fs/        RealFs (std::fs), workspace_scan (ignore crate)
│           ├── storage/   SledStorageAdapter (sled 0.34)
│           ├── workspace_event/ Sled and in-memory event stores
│           ├── watcher/   NotifyWatcherAdapter (notify 9)
│           ├── mcp/       JSON-RPC transport, NativeToolRegistry, ExtensionMergedRegistry
│           ├── config/    .tower/config.toml parser
│           └── extension/ SidecarHostAdapter, ExtensionSupervisor, discovery,
│                          host_deps, path_validation (the only std::process code)
│
├── extension_sdk/         Rust plugin API, dispatch, HostCalls and in-memory test host
├── extension_sidecar_harness/  Multiplexed stdio transport for sidecars
└── extension_protocol/    Shared wire contract (types + serde only; no I/O)
                           Request/Response/Event/HostCall, ExtensionManifest,
                           Capability, ToolDecl, PROTOCOL_VERSION = 1

extensions/                Native sidecar extensions (separate binaries)
├── ast/                   Reference Tree-sitter AST extension (eager)
│                          Tools: get_outline, find_symbols, search_symbols,
│                                 reindex, read_symbol, replace_symbol_body,
│                                 insert_before_symbol, insert_after_symbol,
│                                 delete_symbol
│                          Languages: Rust (.rs), Go (.go), PHP (.php)
├── hello/                 Minimal example extension (lazy; greet tool)
├── lsp/                   Language-server bridge extension (eager)
│                          Tools: diagnostics, definition, references, hover,
│                                 implementations, rename
│                          Matches watched-file registrations against indexed
│                          workspace events for active language servers
├── lint/                  Standalone linter extension (lazy)
│                          Tools: check, fix; runs configured external linters
│                                 read-only and applies structured fixes through
│                                 manifest-gated host apply-edits
├── debug/                 Debug Adapter Protocol bridge extension (lazy, opt-in)
│                          Tools: launch, set_breakpoints, continue, step, pause,
│                                 threads, stack, variables, evaluate, terminate,
│                                 disconnect, sessions
│                          Owns adapter/debuggee processes and ephemeral sessions
├── semantic_context/      Opt-in embedding retrieval sidecar (eager)
│                          Pure chunking/retrieval domain, embedding/workspace/index ports,
│                          HTTP provider and private SQLite index adapters
│                          Tools: semantic_reindex, semantic_search,
│                                 semantic_related_files, semantic_context_for_task
└── fixtures/              Test-only fault-isolation fixtures
```

The reference extensions are ordinary native binaries. `cargo build --workspace --bins`
builds them under `target/debug/` before tests that spawn them. There is no WASM build
step and no WASI SDK.

## Ports in detail

### Inbound ports (driving — callers inject the domain)

Defined in `crates/core_engine/src/ports/inbound.rs`.

```rust
pub trait SearchUseCase {
    fn find_file(&self, query: &str) -> Result<Vec<RelativePath>, DomainError>;
    fn find_file_ranked(&self, query: &FileQuery, limit: Option<NonZeroUsize>) -> Result<RankedFiles, DomainError>;
    fn find_file_scoped(&self, query: &FileQuery, scope: SearchScope, limit: Option<NonZeroUsize>) -> Result<ScopedFileSearchResult, DomainError>;
    fn search_text(&self, pattern: &str) -> Result<Vec<Match>, DomainError>;
    fn search_text_capped(&self, pattern: &str, cap: usize) -> Result<Vec<Match>, DomainError>;
}

pub trait FileMutationUseCase {
    fn create_file(&mut self, path: RelativePath, content: Vec<u8>) -> Result<(), DomainError>;
    fn create_directory(&mut self, path: RelativePath) -> Result<(), DomainError>;
    fn delete_file(&mut self, path: &RelativePath) -> Result<(), DomainError>;
    fn global_replace(&mut self, target: &str, replacement: &str) -> Result<TxReport, DomainError>;
    fn global_replace_dry_run(&mut self, target: &str, replacement: &str) -> Result<TxReport, DomainError>;
    fn apply_edits_cas(&mut self, request: ApplyEditsRequest) -> Result<ApplyEditsFileResult, DomainError>;
    fn apply_edits_dry_run(&self, request: ApplyEditsRequest) -> Result<ApplyEditsFileResult, DomainError>;
    fn apply_batch_edits(&mut self, request: WorkspaceApplyEditsRequest) -> Result<WorkspaceApplyEditsResult, DomainError>;
}
```

Both traits are object-safe by design so adapters can hold `&dyn SearchUseCase` without
monomorphisation.

`FileQuery` in `domain/index/file_query.rs` parses text or glob syntax and classifies
path matches. `FileSearch` ranks live workspace paths by match kind, shared whole
query words, and path. The MCP adapter validates the optional `limit`, parses the
query, and returns ranked workspace results with match kinds and a pre-limit
total. Scoped filename search merges workspace and dependency hits before the
final limit, so either origin can supply the best hit. The legacy `find_file(&str)`
port remains available for internal callers; the public `tower_find_file` tool
uses the parsed, ranked path. See the [filename search reference](/tower/reference/mcp-tools.md#tower_find_file).

`FileSearch` delegates `search_text_capped` to the domain `TextSearch` with the
requested cap. `TextSearch` scans indexed files in parallel. For each file, it
checks for the pattern before validating the whole file as UTF-8; files with no
occurrence avoid that validation, and files with invalid UTF-8 are skipped before
matching lines are enumerated. A candidate-line iterator supplies matches only
as needed. An atomic counter enforces the shared cap across workers before
results are collected, and the final matches are sorted by path and line
number. The public `tower_search_text` tool uses the uncapped path; the cap is
an internal `SearchUseCase` operation, not an MCP request field. See the
[text-search tool reference](/tower/reference/mcp-tools.md#tower_search_text).

### Outbound ports (driven — domain requires these)

**`StoragePort`** (`ports/storage.rs`): persistence for `VirtualFile` entities and raw content
blobs. Key contract guarantees: `put_batch` is all-or-nothing; `mark_scan_complete` / `is_scan_complete`
survive process restart on sled. Implemented by `SledStorageAdapter` (production) and
`InMemoryStorage` (tests).

**`FileSystemPort`** (`ports/filesystem.rs`): raw byte I/O — `read`, `write`, `rename`, `delete`,
`mkdir`, `scan`. `rename` must be atomic with respect to concurrent readers (shadow-file invariant).
Implemented by `RealFs` (production) and `InMemoryFs` (tests).

**`AstIndexPort`** (`ports/ast_index.rs`): a small get/put cache for serialized AST artifacts, keyed
by string (e.g. `ast/<relative-path>`). Backs the `index/get` and `index/put` capability callbacks.

**`FormatQueuePort`** (`adapters/formatter`): enqueues a workspace file for formatting. Backs the
`workspace/requestFormat` capability callback.

**`ExtensionHostPort`** (`ports/extension_host.rs`): the bridge to the extension subsystem —
`on_file_indexed`, `on_file_changed`, `on_file_deleted` (event fan-out), `declared_tools` (the tools
each extension contributes, consumed by the MCP merge), and `invoke` (route a tool call to its owning
extension). The signatures take `&self` (object-safe); interior mutability bridges to the `&mut self`
that each `ExtensionInstance` requires for its subprocess I/O. A no-op default implementation satisfies
the trait for configurations with no extensions.

Every real adapter passes the same contract test suite as its in-memory fake, enforcing behavioral
equivalence at the port boundary.

## Data flow

```
Startup
───────
workspace root
  └─ SledStorageAdapter::open(.tower/db)
       ├─ reconstructs ProjectWorkspace + InvertedIndex from sled
       └─ reconcile_workspace(root, persisted state)
            authoritative eligible walk (user, root and nested .towerignore; no .gitignore)
            compare path inventory with persisted records
            atomic add/remove/update of coupled projections
            publish repaired file events after commit and lock release
            report added/removed/unchanged counts to stderr

Runtime (Arc<RwLock<EngineState>> shared by all handlers)
──────────────────────────────────────────────────────────

stdin (newline-delimited JSON-RPC 2.0)
  │
  ▼ serve() [transport.rs]
  │  parse JSON → JsonRpcRequest
  │  dispatch on method:
  │    "initialize"  → { protocolVersion, serverInfo.name="tower", capabilities }
  │    "tools/list"  → ExtensionMergedRegistry::list()
  │    "tools/call"  → ExtensionMergedRegistry::call(name, args)
  │  notification (no id) → silently dropped, no response
  │  malformed frame      → -32700 ParseError, loop continues
  │
  ├─ native tool path (tower_* names):
  │    NativeToolRegistry::call(name, args)
  │      acquires RwLock::write (mutations) or RwLock::read (reads)
  │      delegates to SearchUseCase / FileMutationUseCase
  │        FileMutationService: write/applyEdits → <path>.tmp_write → flush → fs::rename
  │        GlobalReplaceService: parallel (Rayon) per-file rewrite → TxReport
  │        FileSearch: classify and rank indexed paths (find_file); parallel grep (search_text)
  │      StoragePort::put / put_batch → sled
  │      ExtensionHostPort::on_file_indexed / on_file_changed → extension event fan-out
  │
  └─ extension tool path ("tower_<ext>_<tool_name>" names):
       ExtensionMergedRegistry::call → ExtensionHostPort::invoke(tool_name, args)
         ExtensionRegistry routes by tool name → owning instance
           Mutex<Box<dyn ExtensionInstance>>::lock [per-instance, not global]
             SidecarHostAdapter::call_tool
               JSON-RPC invokeTool over stdio to the child process
               optional per-call timeout; capability callbacks routed to outbound ports
               ExtensionFault (Timeout/Crashed/ProtocolError/Quarantined)
                 → InvokeError → -32603; host process and MCP link survive any fault
  │
stdout (newline-delimited JSON-RPC 2.0)

Watcher (background, spec 06)
──────────────────────────────
OS inotify/kqueue/FSEvents
  └─ notify::recommended_watcher
       ├─ DirectoryWatches: on Linux, one nonrecursive subscription per
          index-eligible directory; other backends watch the root recursively
       └─ debounce_events (coalesce bursts)
            └─ Sender<WatchEvent> ──channel──► worker thread
                                                update directory subscriptions
                                                EventProcessor::process_event
                                                  acquires RwLock::write briefly
                                                  re-indexes changed file
                                                  calls ExtensionHostPort::on_file_changed
```

`DirectoryWatches` uses the index's `WorkspacePathExclusion` walk to choose
Linux subscriptions. The watcher worker owns the native watcher and releases
it on shutdown. When a directory arrives, disappears, or crosses an ignore
boundary, the worker updates subscriptions and reconciles the workspace if
files may have changed while unwatched. Changes to an applicable workspace or
user-level `.towerignore` also trigger subscription reconciliation. For the
user file, the manager watches its existing parent directories and symlink
targets to catch creation, replacement, and edits. External policy events
reconcile the workspace without indexing the policy path. See the
[`.towerignore` reference](/tower/reference/towerignore.md#linux-watcher-subscriptions).

Startup is staged so client connection is independent of workspace preparation:

The daemon socket adapter resolves the workspace identity before transport selection. It
canonicalizes the workspace once, then checks the canonical `.tower/daemon.sock` path against the
Unix socket path limit. If that path is too long and an absolute `XDG_RUNTIME_DIR` is available,
it hashes the same canonical identity for a socket under the runtime directory. This keeps local
versus runtime selection and the runtime filename consistent across relative and symlinked
spellings of one workspace. If canonicalization fails, the adapter retains the supplied path.
See [daemon socket selection](/tower/reference/mcp-tools.md#daemon-socket-selection).

```
daemon start
  ├─ acquire workspace lifetime ownership
  ├─ bind transport and accept MCP/control clients
  └─ prepare in the joined daemon worker
       ├─ open Sled and reconcile the eligible filesystem inventory
       ├─ catch up the watcher and publish committed events in order
       ├─ discover extensions and complete their snapshot/live handoff
       └─ publish workspace, AST, LSP, and semantic-context readiness independently
```

Startup reconciliation runs regardless of any historical scan-completion marker. It preserves
surviving `FileId` generations, removes only paths confirmed absent or newly excluded, and leaves
unverified records intact when enumeration or metadata access fails. Watcher activation is ordered
with reconciliation so events observed during startup are replayed and converge the index with the
filesystem before the affected capability reports `ready`. A client disconnect does not cancel the
joined preparation worker; ownership and cleanup remain daemon-scoped.

The daemon exposes explicit `starting`, `ready`, `degraded`, `failed`, and `stopping` lifecycle
states. Workspace, AST, LSP, and semantic-context dependencies have independent readiness states, so a slow or failed
extension does not make unrelated native tools unavailable. Calls that require a preparing family
use the configured bounded preparation deadline and return stable application errors when the family
is pending, failed, stopping, or unavailable.

The semantic sidecar catches up from an ordered workspace snapshot and subsequent file events before
its readiness gate admits retrieval calls. Its application and domain code depend on
`EmbeddingProviderPort`, `SemanticIndexPort`, and `WorkspaceReadPort`. The host permits workspace
reads through declared read-only capabilities; the trusted sidecar writes only its private derived
SQLite index at `.tower/semantic_context/index.sqlite3`. A rebuild publishes a complete index
generation, while file events replace or delete only the affected path. The index can be rebuilt
from the workspace. See [semantic retrieval](/tower/user-guide/semantic-retrieval.md) for operation.

During catch-up, the sidecar reads each path through `WorkspaceReadPort`, chunks it, and asks
`SemanticIndexPort` for the published path's chunks and embedding origin. It stages a replacement
with stored vectors only when the chunks, embedding space, and normalized provider endpoint match.
Otherwise it queues the path for `EmbeddingProviderPort`. Pending chunks are packed across paths
up to `embedding.batch_size`; events send complete batches and the catch-up fence sends the
remainder. Before publishing, the sidecar checks vector widths across fresh and reused paths.
Without configured dimensions, it probes the provider if no fresh vector established the width,
then re-embeds stale-width paths. The index rejects a replacement from a different embedding space.
An explicit `semantic_reindex` bypasses reuse but uses the same batching and publication checks.
Older SQLite indexes gain an endpoint column on open; existing rows have no endpoint, so they
cannot be reused until re-embedded.

For `semantic_context_for_task`, the sidecar's application layer plans queries from the task.
Short tasks and long tasks with fewer than two usable segments follow the existing single-query
search path. For a task split into multiple segments, `EmbeddingProviderPort` embeds up to eight
queries in one batch; the retrieval domain scans the index once, keeping each chunk's best cosine
similarity across those vectors and blending it with matches for named paths and identifiers.
The resulting hits pass to the existing token-budget context packer. This planning and ranking
stay inside `semantic_context`; the host's read-only workspace capabilities and the index port
contract do not change. See [assemble task context](/tower/user-guide/semantic-retrieval.md#assemble-task-context)
for the caller-visible behavior.

The eager AST sidecar subscribes to the same indexed, changed, and deleted file
events. It parses supported files on index or change events and removes the
deleted path and its content hash on deletion, without reading the filesystem.
After startup replay reaches its catch-up fence, it prunes paths restored from
its persisted symbol index that were not observed in that replay. The pruned
index is persisted, so stale symbols from files removed while Tower was stopped
do not return after another restart. See
[`tower_ast_search_symbols`](/tower/reference/mcp-tools.md#tower_ast_search_symbols).

The eager LSP sidecar also subscribes to `fileIndexed`, `fileChanged`, and
`fileDeleted`. Its initial indexed-file snapshot seeds path membership without
opening documents or starting language servers. Subsequent workspace events
become created, changed, or deleted notifications for matching LSP
`workspace/didChangeWatchedFiles` registrations in existing sessions, including
manifest files outside the server's source-file extensions. Document sync for
served source files remains separate. These registrations select events from
Tower's index stream; they do not install another native filesystem watcher.

The LSP session pool keys a process by language and a discovered project root.
Discovery first finds the nearest language-specific project marker, then
adopts an ancestor only when its Cargo, Go, TypeScript, or package workspace
declaration verifies ownership of that project. Non-owning or invalid
declarations leave the local root in place. Queries and document updates use
the same key; passive indexing and deletion do not create sessions. Pool
operations sweep dead and expired idle entries while leases protect active
operations. Releasing a retired session shuts down its server process group,
including descendants, with bounded escalation on Unix.

### Configuration boundary

The config adapter also resolves the user-level `.towerignore` from the same
config directory. The path exclusion adapter applies it before root and nested
workspace rules, and rereads it for classification. The walker validates the
file before adding it; a malformed user file is skipped with a warning during
walks and returns `PathExclusionError::PolicyEvaluation` during classification.
The user file is optional. See the [ignore reference](/tower/reference/towerignore.md).

The config adapter loads `$XDG_CONFIG_HOME/tower/config.toml` (or
`$HOME/.config/tower/config.toml` when XDG is unset, empty, or relative) and
`<workspace>/.tower/config.toml` before engine construction. It parses each
source to attribute syntax and schema errors, overlays the workspace document
on the user document recursively by table key, then validates the effective
configuration. Arrays are replaced. Dependency root paths still resolve from
the workspace. The canonical runtime schema keeps native extension controls in
`[extensions]` and host-owned formatter commands in
`[formatter.tools.<id>]`. Any top-level `[plugins]` table is rejected, including empty or mixed
forms, before the engine or sidecars start. The error names the config path, rejected section, and
the applicable canonical replacement; Tower never rewrites the rejected file automatically.

The host's `FormatWorker` expands `{rust_edition}` in formatter arguments before launching a tool.
Its formatter adapter resolves the source file's edition from Cargo metadata, including target
editions and files outside a package directory, and caches metadata until an input manifest changes.
If Cargo metadata is unavailable, the adapter reads package and workspace manifests directly.
This lookup runs only for commands containing the placeholder. See
[workspace configuration](/tower/user-guide/configuration.md) for the generated rustfmt command
and fallback behavior.

## Extension host runtime (Microkernel)

The bundled AST, LSP, formatting, lint, debug, semantic retrieval and agent memory
extensions use the public Rust `extension_sdk`. The SDK handles protocol dispatch
and host calls. Each extension implements its own tool and event handlers. The
host still owns discovery, capability checks and process supervision. A sidecar
in another language can implement the same version 1 wire protocol directly.
See [Author a Rust extension](/tower/user-guide/author-rust-extension.md).

Extensions are native sidecar binaries discovered at startup and spawned as child processes. Their
tools appear in `tools/list` under `tower_<ext>_<tool_name>`. The host ↔ extension wire contract is
JSON-RPC 2.0 over stdio (the `extension_protocol` crate). For the full author-facing description see
[extensions.md](/tower/reference/extensions.md).

The foreground `tower extension watch` workflow uses a pure reducer in `domain/extension_watch.rs`
for change grouping, build revisions, activation, rollback, and cancellation transitions.
`ports/extension_watch.rs` defines the watcher, supervised build, staged installation, daemon
control, clock, and status contracts. `adapters/extension_watch.rs` implements filesystem and
process effects. The adapter copies the manifest and executable into isolated staging, validates
them, and promotes the candidate while retaining the previous installation for recovery. A failed
build or validation never reaches promotion.

Activation uses the existing daemon startup discovery boundary. Before stopping the selected
workspace daemon, the watcher checks the dedicated-workspace policy, daemon readiness, other
client count, and active tool dispatch count twice; the final clear check must be no more than 500
milliseconds old. If a check conflicts, it retains the stage and reports manual activation
guidance. After promotion it restarts that daemon and verifies the new generation and the selected
extension's exact public tool-name set. Daemon status now reports active dispatch counts and public
tools by extension for these checks; older status payloads without those fields decode as zero and
absent ownership data. Candidate startup and rollback recovery share a finite retry budget. See
[Watch a local extension](/tower/user-guide/watch-local-extension.md) for the developer workflow.

```
Protocol crate (crates/extension_protocol/)   [pure types, no I/O]
  Request  { Initialize, InvokeTool, DeliverEvent, Shutdown }
  Response { Initialized(tools/events/capabilities), ToolResult, Ack, Error }
  Event    { FileIndexed, FileChanged, FileDeleted }
  HostCall { ReadFile, ListFiles, IndexGet, IndexPut, RequestFormat, Log, NotifyResourceUpdated }
  ExtensionManifest (extension.toml), Capability, ToolDecl, PROTOCOL_VERSION = 1

Discovery (adapters/extension/discovery.rs)
  search path (resolve_extension_dirs):
    --extensions-dir / $TOWER_EXTENSIONS_DIR → single dir (replaces path and links)
    else: [global XDG <data>/tower/extensions, local <ws>/.tower/extensions]  (local wins)
  read <dir>/<name>/extension.toml manifests
  admit installed winners, reserving their identities and public tool names
  then revalidate workspace [extensions].linked package roots in array order
  skip stale, unsafe, invalid, or conflicting links independently
  validate: activation=lazy + event subscriptions → rejected (no event replay)
  disabled (config [extensions] disabled) → never spawned
  activate:
    eager → SidecarHostAdapter::spawn now (required for event subscribers)
    lazy  → ExtensionSupervisor created; child spawned on first call

External package validation (adapters/extension/package.rs) checks the manifest declaration,
protocol version, package identity, SemVer version, capabilities, and contained executable without spawning it.
The `tower extension check` command uses this validator; `link` also checks conflicts against
installed winners and other valid links. The workspace link writer in
`adapters/config/links.rs` locks `.tower`, rereads and validates configuration, appends the
canonical package root, writes and syncs a staging file, and atomically renames it to
`config.toml`. Discovery repeats package validation on daemon startup, so a link does not
authorize an invalid package indefinitely. See the [external extension workflow](/tower/user-guide/develop-external-extension.md).

Sidecar adapter (adapters/extension/ — SidecarHostAdapter : ExtensionInstance)
  spawn child process; send Initialize, read Initialized (tools/events/capabilities)
  call_tool(name, params)  → JSON-RPC invokeTool over stdio, optionally bounded by request_timeout
  deliver_event(Event)     → JSON-RPC deliverEvent notification
  capability callbacks (HostCall) routed to existing outbound ports — no privileged path:
    ReadFile / ListFiles    → FileSystemPort
    IndexGet / IndexPut     → AstIndexPort
    RequestFormat           → FormatQueuePort
    NotifyResourceUpdated   → MCP push channel
    Log                     → host logging
  capability gating: a HostCall not declared in the manifest → rejected (ProtocolError)
  path validation: empty / absolute / `..`-traversal paths → rejected

Supervisor (adapters/extension/supervisor.rs — ExtensionSupervisor)
  lazy respawn with exponential backoff: min(2^n · 100 ms, 30 s)
  Timeout / Crashed → drop instance, enter backoff; respawn on next call after delay
  success → clear backoff

Registry (domain/extension_host/ — ExtensionRegistry : ExtensionHostPort)  [policy only]
  stores: per-extension Mutex<Box<dyn ExtensionInstance>>
  on_file_indexed / on_file_changed / on_file_deleted:
    fan-out only to instances subscribed to that event kind
    per-extension error isolation: one bad extension blocks no others
  invoke(tool, params): route by tool name → owning instance; map fault → caller error
  declared_tools() → Vec<(ExtensionId, ToolDecl)>
  quarantine: per-ext consecutive-fault counter; ≥ MAX_CONSECUTIVE_FAILURES (=3)
    ⇒ Quarantined: stop routing/delivery, return Quarantined to callers (a success resets)

MCP tool merging (adapters/mcp/extension_merged_registry.rs — ExtensionMergedRegistry)
  list()  = NativeToolRegistry::list() ++ extension tools namespaced as "tower_<ext>_<name>"
  call(name):
    native name ("tower_find_file", …)? → NativeToolRegistry::call(name, args)
    else "tower_<ext>_<tool>"           → ExtensionHostPort::invoke(name, args)
  extension names beginning with "tower" are reserved for host tools; no collision possible.
```

Event kinds: `event/fileIndexed`, `event/fileChanged`, `event/fileDeleted`. Unsubscribed extensions
incur zero overhead. A delivery error from one extension does not block others. Isolation is the OS
process boundary — a crash, configured timeout, or protocol violation in a child never crashes the host or
severs the MCP link.

## Non-negotiable invariants

| Invariant                                                                                                                                                                                   | Where enforced                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Domain purity**: `domain/` imports no sled, std::process, notify, or std::fs                                                                                                              | `#![forbid(unsafe_code)]` + module-level doc comment; compile-time                                        |
| **Generational FileId**: `struct FileId { index: u32, generation: u32 }`. A reused slot bumps generation; stale id never silently resolves to a different file                              | `domain/file_id.rs`; only `ProjectWorkspace` mints ids                                                    |
| **Atomic file writes**: write to `<path>.tmp_write` → flush → `fs::rename`. No torn files on crash. `.tmp_write` files are never indexed                                                    | `FileMutationService`, `GlobalReplaceService`; `FileSystemPort::rename` contract                          |
| **Zero lock contention**: `EngineState` behind `Arc<RwLock<EngineState>>`; critical sections are short and contain no blocking I/O; watcher (writer) must not starve MCP handlers (readers) | `main.rs` wiring; per-extension `Mutex` so one slow extension stalls only itself                          |
| **Extension fault isolation**: a child crash, configured timeout, or protocol violation must not crash the host or sever the MCP link                                                       | OS process boundary + `SidecarHostAdapter` (optional per-call timeout/kill) → `ExtensionFault` → `-32603` |
| **Capability security**: extensions reach the workspace only via declared capability callbacks routed to outbound ports; an undeclared `HostCall` is rejected                               | `SidecarHostAdapter` capability gating + `path_validation` (rejects `..`/absolute/empty paths)            |
| **Protocol version guard**: the host compares the extension's `protocol_version` against `PROTOCOL_VERSION` (currently 1) at `initialize`                                                   | `extension_protocol::PROTOCOL_VERSION`; sidecar `initialize` handshake                                    |
| **Quarantine**: an extension is quarantined after `MAX_CONSECUTIVE_FAILURES` (=3) consecutive faults; a success resets the counter                                                          | `ExtensionRegistry` (domain policy)                                                                       |
| **Extension tool namespacing**: tools are always merged as `tower_<ext>_<tool_name>`; no un-namespaced extension tool is possible                                                           | `ExtensionMergedRegistry::list`                                                                           |
| **Reserved host prefix**: extension names beginning with `tower` are reserved for native host tools; no collision possible                                                                  | `ExtensionMergedRegistry`                                                                                 |
| **Single static binary**: `cargo build -p core_engine` produces a self-contained `tower` binary; no WASM, WASI SDK, JVM, Node, or container required                                        | Cargo workspace; no runtime dynamic linking                                                               |

## JSON-RPC error codes

| Code   | Constant         | When                                               |
| ------ | ---------------- | -------------------------------------------------- |
| -32700 | ParseError       | Malformed JSON or invalid UTF-8 frame              |
| -32600 | InvalidRequest   | `jsonrpc` field is not `"2.0"`                     |
| -32601 | MethodNotFound   | Unknown RPC method name                            |
| -32602 | InvalidParams    | Missing required field in tool arguments           |
| -32603 | InternalError    | Tool execution failed (including extension faults) |
| -32001 | ToolNotFound     | Named tool not in registry                         |
| -32002 | ResourceNotFound | Domain entity not found                            |

Success shape:

```json
{
  "jsonrpc": "2.0",
  "result": { "content": [{ "type": "text", "text": "<json-string>" }] },
  "id": 1
}
```

## Key design decisions

**`Arc<RwLock<EngineState>>`** — wiring choice at startup. `Arc` provides shared ownership
between the MCP handler and the future watcher thread without copying. `RwLock` allows
concurrent `tower_find_file` / `tower_search_text` readers while serialising mutating calls
(`create_file`, `delete_file`, `global_replace`). Critical sections hold no blocking I/O.

**Out-of-process sidecars over in-process WASM** — extensions are separate native binaries, not
embedded WASM modules. The earlier `wasmtime` model conflated a _security sandbox_ with an
_extensibility unit_; tower wants the latter, and rich extensions need subprocesses, sockets,
long-lived state, and threads that WASI deliberately removes. The OS process boundary provides
isolation; native code regains full performance (notably for the Tree-sitter `ast` extension, which
no longer needs a WASI sysroot) and extensions can be authored in any language.

**JSON-RPC 2.0 over stdio, not MCP-as-protocol** — the host ↔ extension protocol is tower-specific
because the engine needs native event subscription and host capability callbacks that MCP's
client→server shape does not give cleanly. The _external_ MCP contract is unchanged.

**`Mutex` per extension instance, not one global lock** — `ExtensionRegistry` wraps each instance in
`Mutex<Box<dyn ExtensionInstance>>`. `ExtensionHostPort` methods take `&self` for object safety, while
`ExtensionInstance` methods take `&mut self` for exclusive subprocess I/O. A `Mutex` per instance
bridges these and means a slow or blocked extension only stalls itself, never the others.

**Quarantine policy in the domain, process control in the adapter** — the consecutive-fault counter
and quarantine decision live in the runtime-agnostic `ExtensionRegistry` (domain), so they are
unit-testable with no I/O. The actual spawn/timeout/kill/respawn lives in `SidecarHostAdapter` +
`ExtensionSupervisor` (adapter). This keeps the golden rule intact.

## Contract testing

Every real adapter shares the same behavioral contract test suite as its in-memory fake
(defined in `adapters/contract_tests.rs`). This ensures that swapping `InMemoryStorage`
for `SledStorageAdapter` in production does not change observable semantics. Domain unit
tests use only in-memory doubles — zero disk I/O.

The public `extension_sdk::InMemoryTestHost` serves a different boundary: it invokes a Rust
`Plugin`'s tool and event hooks directly with an instance-local `HostContext`. It validates the
plugin descriptor, serves seeded workspace reads, enforces the capabilities passed to its
constructor, and records edit proposals. Production sidecars still use the SDK's stdio context
for JSON-RPC host calls; the test host does not run that transport or apply edits. See the
[Rust extension test example](/tower/user-guide/author-rust-extension.md#test-a-plugin-without-starting-tower).

## Related pages

- [getting-started.md](/tower/getting-started/installation.md) — prerequisites, build commands, first run
- [mcp-tools.md](/tower/reference/mcp-tools.md) — the native `tower_*` tools and the extension tools
- [extensions.md](/tower/reference/extensions.md) — authoring an extension, the protocol, capabilities, fault model
- [development.md](/tower/development/development.md) — quality gate, CI, test strategy, contributing
