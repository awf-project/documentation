---
title: "Develop an External Extension"
slug: "develop-external-extension"
description: "Scaffold, validate, and link a sidecar from outside the Tower workspace."
---

Use `tower extension` to develop a Rust sidecar in its own Cargo project. A package is a directory containing `extension.toml` and the executable named by its `command` field. The generated starter uses the Tower extension SDK and includes a `hello` tool and a test.

## Create and check a package

Use Rust 1.100.1 or later. The generated project pins the SDK to a Git revision, so the first build needs access to GitHub unless Cargo has already cached that revision.

```bash
tower extension new weather ./weather
cd weather
cargo test
cargo build
tower extension check .
```

`new` accepts a missing or empty destination directory. It creates `Cargo.toml`, `extension.toml`, `src/lib.rs`, `src/main.rs`, and `tests/starter_tool.rs`. The package name starts with an ASCII letter or `_` and contains only ASCII letters, digits, `_`, or `-`. Tower lowercases the name and replaces `-` with `_` for the Cargo package, binary and manifest. It rejects `_` alone and reserved names such as `async` and `gen`. An existing file or nonempty directory is rejected. Tower publishes the generated project as a unit, without replacing an occupied destination.

The starter manifest declares `protocol_version = 1`, `activation = "eager"`, and `command = ["target/debug/weather"]`. Build before checking: `new` creates source files, not the executable. `check` validates the package without starting its executable or a daemon. A successful check prints `tower: extension package is valid`.

## Link it to a workspace

From the package directory, pass the target workspace explicitly:

```bash
tower extension link . --workspace-dir /absolute/path/to/workspace
```

The workspace must already have a real `.tower` directory; run `tower init` in the workspace first if needed. `link` also checks the built package and rejects an extension identity or public tool name that conflicts with an installed extension or another valid link. It records the package's canonical absolute directory in the workspace's `.tower/config.toml`:

```toml
[extensions]
linked = ["/absolute/path/to/weather"]
```

Repeated links to the same canonical directory leave the configuration unchanged. Tower preserves other configuration entries when adding a link. Restart the **workspace daemon** after linking; the generated eager extension then contributes `tower_weather_hello`. Its starter handler accepts `{"name":"Tower"}` and returns `{"message":"Hello, Tower!"}`. The [Rust extension guide](/tower/user-guide/author-rust-extension.md) explains how to replace that starter behavior.

`linked` belongs in the workspace configuration only. A user-level `[extensions].linked` is a configuration error, even if the workspace supplies its own array. At startup, Tower rechecks each linked package. A missing, noncanonical, unsafe, or invalid link is skipped with a warning that identifies its array position and reason (`stale-path`, `unsafe-path`, `invalid-package`, `identity-conflict`, or `tool-conflict`); other extensions can still load. Installed extensions are considered first, then links in configuration order. An explicit `--extensions-dir` or nonempty `TOWER_EXTENSIONS_DIR` replaces the default discovery sources, including links. See [extension discovery](/tower/reference/extensions.md#discovery-and-activation).

## Diagnose failures

Extension commands return exit status 1 on validation or write failure and print a stable `E_EXT_*` code to stderr without echoing package paths or private configuration. Common cases are:

| Code | Action |
| --- | --- |
| `E_EXT_NEW_NAME` | Choose a valid Rust package name. |
| `E_EXT_NEW_DESTINATION` | Choose a missing or empty directory. |
| `E_EXT_PACKAGE_EXECUTABLE` | Build the package, then check that `command[0]` names an executable file. |
| `E_EXT_PACKAGE_EXECUTABLE_PATH` | Use a path inside the package, relative to its root, without `..` components. |
| `E_EXT_PACKAGE_PROTOCOL` | Set the top-level integer `protocol_version = 1`. |
| `E_EXT_PACKAGE_DECLARATION` | Fix the manifest identity, SemVer version, tool declarations, activation, or capabilities. |
| `E_EXT_LINK_WORKSPACE` | Select a workspace with a real `.tower` directory and valid configuration. |
| `E_EXT_LINK_CONFLICT` | Choose an extension name and public tool names that do not collide. |
| `E_EXT_LINK_WRITE` | Check workspace configuration permissions and retry; the command did not commit a link. |

`new` can also return `E_EXT_NEW_WRITE` for a publication failure. `check` and `link` can report package-root or manifest read and parse errors. A successful link prints `tower: extension linked; restart the workspace daemon to apply changes`. If a parent-directory sync fails after the configuration rename, the link still succeeds but prints a durability warning; inspect the configuration before relying on it after a crash.

Existing installed extensions remain discoverable through their usual search paths. Existing installed manifests without `protocol_version` remain compatible with discovery, but `check` and `link` require it for an external package. See the [package manifest reference](/tower/reference/extensions.md#the-extensiontoml-manifest) for the full declaration contract.
