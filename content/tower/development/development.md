---
title: "Development & Contributing"
source: "docs/development.md"
aliases: ["/tower/docs/development/development-contributing/"]
---

This document covers: spec-driven workflow, quality gate, testing conventions,
CI pipeline, hexagonal boundary rules, and the TDD-based build process used to
construct tower.

> Since the extension-system migration (spec 20) the engine is a **single static
> binary** with out-of-process **native** sidecar extensions (`extensions/*`).
> There is **no WASM build step and no WASI SDK**. Run
> `cargo build --workspace --bins` before `cargo test --workspace` so the host
> can locate native extension binaries under `target/debug/`. The author-facing
> extension guide is [extensions.md](/tower/reference/extensions.md).

---

## Spec-driven workflow

The feature backlog lives in the `tower` Airlock project configured in
[.airlock.toml](https://github.com/awf-project/tower/blob/main/.airlock.toml). Each spec covers one responsibility and uses
**EARS + Given/When/Then** with an explicit TDD sequence. The **Core Engine —
Spec Roadmap** note records the dependency order and holds the authoritative
ASCII architecture wireframe.

The contract for merging any spec:

> **Every spec must leave the tree in a stable state** — all quality gates green
> before moving to the next spec.

Specs are not versioned in the repository. If you need to understand why a decision was made, check
[architecture.md](/tower/development/architecture.md), the [ADR index](/tower/adr/_index.md), and the decision comments
embedded in the relevant source files.

---

## Quality gate

Every commit — and every spec — must pass all four checks. Run them individually
when working on a specific failure, or use `make quality` to run them together.
The checks are separate CI jobs, with no required order between them. If you used
`make gate` before, replace it with `make quality`; the old target was removed.

```sh
# Formatting
cargo fmt --all --check            # make fmt-check

# Linting (warnings are hard errors)
cargo clippy --workspace --all-targets -- -D warnings    # make clippy

# Build native extension binaries, then run the full workspace test suite.
#    Host integration tests locate sidecars under target/debug/.
cargo build --workspace --bins
cargo test --workspace             # make test

# License and advisory policy
cargo deny check                   # make deny
```

`cargo-deny` must be installed once: `cargo install cargo-deny --locked`.

### Makefile targets

The `Makefile` is the developer task runner. Running `make` without a target
shows the same categorized help as `make help`.

| Target                    | Command                                                                                                         |
| ------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `make build`              | `cargo build --workspace` (host + native extensions, debug)                                                     |
| `make release`            | `cargo build --release -p core_engine`                                                                          |
| `make run`                | `cargo run -p core_engine` (MCP server over stdio)                                                              |
| `make fmt`                | `cargo fmt --all`                                                                                               |
| `make fmt-check`          | `cargo fmt --all --check`                                                                                       |
| `make clippy`             | `cargo clippy --workspace --all-targets -- -D warnings`                                                         |
| `make test`               | `cargo build --workspace --bins` then `cargo test --workspace`                                                  |
| `make text-search-benchmark` | run the ignored release text-search benchmark with Cargo's locked dependencies                               |
| `make deny`               | `cargo deny check`                                                                                              |
| `make quality`            | run fmt-check, clippy, test, and deny locally                                                                    |
| `make dist`               | package a release tarball + sha256 for the host target                                                          |
| `make install`            | build release and install `tower` to `$INSTALL_DIR` (default `~/.local/bin`)                                    |
| `make install-extensions` | build and install extensions locally; `GLOBAL=1` selects the global scope, `EXT_DEST` overrides the destination |
| `make clean`              | `cargo clean` + remove `dist/`                                                                                  |

### Release text-search benchmark

The opt-in `make text-search-benchmark` target runs the ignored
`release_text_search_preserves_results_and_meets_performance_limits` test in
`crates/core_engine/tests/text_search_benchmark.rs`. Set all three environment
variables to absolute Tower checkout paths before running it from the candidate
checkout:

```sh
TOWER_TEXT_SEARCH_BASELINE_CHECKOUT=/path/to/baseline \
TOWER_TEXT_SEARCH_PR108_CHECKOUT=/path/to/pr108 \
TOWER_TEXT_SEARCH_CANDIDATE_CHECKOUT=/path/to/candidate \
make text-search-benchmark
```

The baseline checkout must be at commit
`a92a06764d78636ce88ad8043e207435abdad65a` and the PR 108 checkout at
`79ef9ba5bc13e964f978191da3df036ad30f2d9e`. The harness records the
candidate's commit and dirty state. It builds each release in a separate
temporary target directory, then runs each search scenario in its own temporary
workspace and daemon. It checks full result parity before reporting nine
latency samples and daemon memory readings per scenario. The scenarios cover a
dense file containing invalid UTF-8, an absent pattern, and a rare match.
The target needs `/tmp` and a `ps` command that reports resident memory with
`ps -o rss=`. A missing checkout, mismatched historical commit, failed build,
result mismatch, incomplete measurement, or exceeded performance threshold
fails the benchmark. This ignored release test is separate from `make quality`.

---

## Toolchain and prerequisites

The toolchain is pinned in `rust-toolchain.toml` at the workspace root:

```toml
[toolchain]
channel = "1.100.1"
components = ["rustfmt", "clippy", "rust-analyzer"]
profile = "minimal"
```

`rustup` installs this automatically on first use. No extra build target is
required: the engine and the native extensions all build for the host target.
(The previous WASM model pinned `wasm32-wasip1` and required a WASI SDK; neither
is needed any more.)

---

## Contributing and documentation updates

Install Make, the Rust toolchain selected by `rust-toolchain.toml`, and
`cargo-deny`. Fork Tower, then replace `your-username` with your GitHub account:

```sh
git clone https://github.com/your-username/tower.git
cd tower
make build
```

Before opening a pull request, add tests for changed behavior and run
`make quality`. Use a short imperative [Conventional Commit](https://www.conventionalcommits.org/)
subject; describe the change, related issue, and checks in the pull request.
For issue reports and the full contribution checklist, see Tower's
[CONTRIBUTING.md](https://github.com/awf-project/tower/blob/main/CONTRIBUTING.md).

When behavior changes, update the English guide in this portal's `content/tower/`
directory. Architecture decisions also live here under `content/tower/adr/`.
Run `make check` from the [documentation repository](https://github.com/awf-project/documentation)
root, then link its pull request to the Tower code change. README and changelog
changes remain in the Tower repository.

Tower's `.awf/workflows/project-documentation.yaml` delegates documentation
tasks to the shared `hugo-product-documentation` workflow with `product: tower`.
It accepts a required `issue` (a numeric ID or `F`, `B`, `C`, or `D` followed by
three digits) and a required `kind` (`guides` or `adr`). The optional
`feature_state` defaults to an empty string; this override does not forward it
to the shared workflow. A failed delegated task ends in the workflow's failed
state.

---

## CI pipeline

`.github/workflows/ci.yml` runs for pull requests, pushes to `main`, and pushes
of tags matching `v*`. A push to another branch does not trigger a separate CI
run. Five independent jobs run on each trigger. The scaffolding job runs on
`macos-latest` and the other four run on `ubuntu-latest`.

| Job | Check |
| --- | --- |
| Format (`fmt`) | `cargo fmt --all --check` |
| Clippy (`clippy`) | `cargo clippy --workspace --all-targets -- -D warnings` |
| Workspace tests (`test`) | `cargo build --workspace --bins`, then `cargo test --workspace` |
| Licenses and advisories (`deny`) | `EmbarkStudios/cargo-deny-action@v2` |

The macOS job (`macos-scaffold`) checks extension project creation with
`cargo test --locked -p core_engine --lib adapters::cli::extension::new::tests`.

Each job checks out the repository. All except `deny` set up the Rust toolchain.
The format job disables toolchain caching. The test job builds native extension
binaries before running tests so host integration tests can find sidecars under
`target/debug/`. There is no WASI SDK or separate WASM build step.

---

## Hexagonal boundary rules

The architecture enforces a hard boundary between the domain and infrastructure.
Violating it is not a style issue — it breaks testability and couples business
logic to runtime choices.

**The domain imports no infrastructure.** Code under `crates/core_engine/src/domain/`
carries `#![forbid(unsafe_code)]` and must not import `sled`, `std::fs`,
`std::process`, `notify`, or any transport. The domain depends only on port traits
defined in `crates/core_engine/src/ports/` and the pure `extension_protocol` types.

```
domain/            # Pure business logic. No I/O. #![forbid(unsafe_code)].
  workspace.rs     # ProjectWorkspace — the aggregate root
  file_id.rs       # FileId { index: u32, generation: u32 } — generational
  extension_host/  # ExtensionRegistry, ExtensionInstance trait, quarantine policy
  grep/            # Text search
  mutation/        # File write operations
  refactor/        # Global replace
  ...

ports/             # Trait definitions only. No concrete types.
  inbound.rs       # SearchUseCase, FileMutationUseCase (driving ports)
  storage.rs       # StoragePort (driven)
  filesystem.rs    # FileSystemPort (driven)
  ast_index.rs     # AstIndexPort (driven)
  extension_host.rs # ExtensionHostPort (driven)

adapters/          # Concrete implementations. Imports sled, std::process, notify, std::fs.
  storage/         # SledStorageAdapter
  fs/              # RealFs
  watcher/         # NotifyWatcherAdapter
  mcp/             # JSON-RPC 2.0 stdio transport, ExtensionMergedRegistry
  config/          # .tower/config.toml parser
  extension/       # SidecarHostAdapter, ExtensionSupervisor, discovery,
                   #   host_deps, path_validation — the only std::process code
  in_memory_fs.rs       # Test double for FileSystemPort
  in_memory_storage.rs  # Test double for StoragePort
```

If you reach for an infrastructure crate inside `domain/`, stop — you are
crossing the boundary.

---

## Testing conventions

### Domain unit tests

Domain tests live inside their modules under `#[cfg(test)]` and use only
in-memory test doubles. No real disk, no sled, no subprocess.

```rust
// Correct: wire up fakes through trait objects
let mut storage = InMemoryStorage::new();
let mut fs = InMemoryFs::new();
index_file(&mut storage as &mut dyn StoragePort, &mut fs as &mut dyn FileSystemPort, ...);
```

`InMemoryFs` provides atomic rename (single HashMap operation, no observable gap)
and filters `.tmp_write` artifacts from `scan`, matching the contract of `RealFs`.

### Contract tests for adapters

Every outbound port has a reusable contract test suite defined as a declarative
macro in `crates/core_engine/src/test_support/`. Any new adapter must be wired
through the same macro to guarantee behavioral equivalence with the in-memory
fake:

```rust
// crates/core_engine/src/adapters/contract_tests.rs
storage_contract_tests!(InMemoryStorage::new);
filesystem_contract_tests!(InMemoryFs::new);
```

When adding `SledStorageAdapter` or `RealFs` tests, expand the same macros
against those concrete types. This is enforced by the spec: "every real adapter
must pass the same contract test suite as its in-memory fake."

### Integration tests

Integration tests live in `crates/core_engine/tests/` and exercise full
adapter-wired scenarios:

| File                              | Covers                                                                      |
| --------------------------------- | --------------------------------------------------------------------------- |
| `integration_mcp_native_tools.rs` | JSON-RPC over stdio, the native VFS tools                                   |
| `integration_global_replace.rs`   | Parallel mass find-and-replace, error cases                                 |
| `integration_mutation.rs`         | Shadow-file atomic writes                                                   |
| `ast_e2e.rs`                      | AST outline + symbol search via MCP, end-to-end through the `ast` extension |

Native extension binaries are located either through `CARGO_BIN_EXE_<name>` env vars
for package integration tests or through the workspace `target/debug/` convention
for host-side tests that spawn sibling sidecars. `make test` builds workspace bins
first, then runs `cargo test --workspace`; no non-Cargo build step or `build.rs`
artifact-locating dance is needed.

### Extension logic tested on the host

The `ast` extension's outline/symbol parsing is plain native Rust, so its unit
tests run as ordinary `cargo test` — no sandbox, no WASI SDK. This keeps the
Tree-sitter logic fast to iterate on, and the extension binary is exercised
end-to-end via `ast_e2e.rs`.

For SDK plugin handlers, `extension_sdk::InMemoryTestHost` runs tools and event hooks against
seeded files and explicitly granted capabilities without spawning a sidecar. Its read log and edit
proposal log let tests assert call order and failures. It does not apply edits, so verify actual
workspace mutation through the adapter or an integration test. The SDK's
`crates/extension_sdk/tests/in_memory_host.rs` covers reads, capability denials, proposals, and
event delivery. See [Test a plugin without starting Tower](/tower/user-guide/author-rust-extension.md#test-a-plugin-without-starting-tower)
for an author-facing example.

### Fault isolation tests

Extension fault isolation is exercised through the sidecar adapter and supervisor
(`adapters/extension/`): a child that crashes, exceeds a configured per-call timeout, or
violates the protocol yields the corresponding `ExtensionFault`
(`Crashed` / `Timeout` / `ProtocolError`). Repeated crash and protocol faults drive the
`ExtensionRegistry` quarantine policy (`MAX_CONSECUTIVE_FAILURES = 3`). The
test-only fault fixtures live under `extensions/fixtures/`.

---

## Non-negotiable invariants

These hold at every commit:

- **Domain purity**: `domain/` is 100% testable with in-memory doubles. No real
  disk, DB, subprocess, or runtime in domain unit tests.
- **`FileId` is generational**: `struct FileId { index: u32, generation: u32 }`.
  A reused slot increments `generation` so a stale `FileId` can never silently
  resolve to a different file.
- **Atomic file writes**: all content writes use the shadow-file pattern —
  write to `<path>.tmp_write`, flush, then OS-atomic `fs::rename`. No torn
  writes on crash. `.tmp_write` artifacts are never indexed by the VFS.
- **Zero lock contention**: `EngineState` is behind `Arc<RwLock<EngineState>>`;
  critical sections are short and contain no blocking I/O. The fs watcher
  (writer) must not starve MCP handlers (readers).
- **Extension fault isolation**: a child crash, configured timeout, or
  protocol violation must not crash the host process or sever the MCP link.
  Enforced by the OS process boundary plus `SidecarHostAdapter` (configured timeout/kill)
  mapping faults to `ExtensionFault`.
- **Capability security**: extensions reach the workspace only through declared
  capability callbacks routed to outbound ports; an undeclared `HostCall` is
  rejected, and path arguments are validated (no `..` traversal, no absolute or
  empty paths).
- **Protocol version guard**: the host rejects an extension whose
  `protocol_version` does not match `extension_protocol::PROTOCOL_VERSION`
  (currently `1`) at the `initialize` handshake.
- **Quarantine**: an extension is quarantined after `MAX_CONSECUTIVE_FAILURES`
  (= 3) consecutive faults; a single success resets the counter.
- **No panic in `ToolRegistry` implementations**: all runtime failures must be
  returned as `ToolError::ExecutionFailed`. Panics inside tool handlers would
  cross the fault isolation boundary.

---

## How the project was built

Tower was constructed through an orchestrated TDD workflow applied spec by spec:

1. **Implement (TDD)**: RED — write the test. GREEN — make it pass with the
   minimal implementation. REFACTOR — clean up without breaking the gate.
2. **Adversarial review**: each implementation was reviewed through multiple
   lenses (architecture, security, performance, correctness) before the next
   spec began.
3. **Remediate**: review findings were addressed before the spec was considered
   done.
4. **Gate check**: `fmt + clippy + test` green — only then move to the next spec.

No spec left the tree in a broken state: the full quality gate
(`fmt + clippy + test + deny`) was green at every step.

The hexagonal architecture ensured that specs could be developed in isolation:
domain specs never touched adapters, and adapter specs never touched domain logic
beyond port traits. The most recent slice (specs 20–29) replaced the embedded WASM
plugin host with the out-of-process native extension model described in
[extensions.md](/tower/reference/extensions.md), without changing the external MCP tool contract.

---

## Related docs

- [docs/ADR/](/tower/adr/_index.md) — architectural decision records
- [AGENTS.md](https://github.com/awf-project/tower/blob/main/AGENTS.md) — crate layout, port/adapter names, invariants (the authoritative quick-reference for contributors)
- [.github/workflows/ci.yml](https://github.com/awf-project/tower/blob/main/.github/workflows/ci.yml) — canonical CI definition
