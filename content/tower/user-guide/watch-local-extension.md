---
title: "Watch a local extension"
slug: "watch-local-extension"
description: "Rebuild, validate, and activate one development extension in a foreground session."
---

Use `tower watch-extension` while developing one extension for one workspace. The command watches its inputs, runs your build command, validates a staged candidate, and may restart that workspace's daemon to activate it. Keep the command running in the foreground; stop it with Ctrl-C.

## Prepare the workspace

The extension source directory must contain `extension.toml`, and the selected name must match the manifest name. Choose an artifact path where the build command will write the executable named by the manifest's `command[0]`. The source, artifact, and every explicit watch path must stay inside the selected workspace. The artifact does not need to exist before the first build.

Automatic activation requires an explicitly dedicated development workspace. In that workspace's `.tower/config.toml`, set:

```toml
[extension_watch]
dedicated_workspace = true
grouping_interval_ms = 200
restart_attempt_limit = 3
```

Without `dedicated_workspace = true`, Tower still builds and stages a valid candidate, then gives manual activation instructions. The grouping interval defaults to 200 milliseconds and must be positive. The restart attempt limit defaults to three, must be positive, and is shared by activation and rollback recovery.

## Start a watch session

From the workspace, run:

```sh
tower watch-extension weather ./weather \
  --artifact ./target/debug/weather_extension \
  --watch ./weather/src -- cargo build --manifest-path ./weather/Cargo.toml
```

Pass the extension's manifest name and source directory first. Use `--artifact` for the build output and repeat `--watch PATH` for custom inputs. Everything after `--` is the build program and its arguments, executed directly without a shell. Use `--workspace-dir PATH` to select a workspace when needed.

Tower watches the extension tree and manifest, plus workspace `Cargo.toml` and `Cargo.lock` when present. Declare additional inputs for custom build steps with `--watch`. Generated build output, installed binaries, staging files, temporary files, and Tower runtime files are excluded from rebuild triggers. The session reports its resolved watched and ignored paths, build command, and daemon target before the first build.

## Understand activation and recovery

Rapid saves within the grouping interval produce one build. If an input changes during a build or before activation, Tower rejects the stale candidate and schedules a build from the latest inputs. A failed build or invalid candidate leaves the installed extension and running daemon alone.

A valid candidate is staged under `.tower/extension-watch/<name>/`. Tower checks daemon readiness, other connected clients, and active tool dispatches before activation and again immediately before shutdown. If either check finds a conflict, or the workspace is not marked dedicated, Tower retains the stage and prints instructions for manual activation. Wait for clients and active work to finish, stop the workspace daemon, install the retained stage for the named extension, then restart the daemon. Use the reported stage and workspace paths; do not activate a stale build after further source edits.

After an automatic swap, Tower restarts only the selected workspace daemon and verifies that the new extension advertises the tool names declared by its staged manifest. MCP clients connected to that daemon must reconnect. If startup or tool verification fails, Tower attempts to restore the previous installation and daemon within the configured retry limit. Read the reported recovery location and terminal status before trying again.

Ctrl-C cancels pending grouping and build work and removes an uncommitted stage. A candidate already verified and activated stays installed.

For the extension manifest and installation contract, see the [extension reference](/tower/reference/extensions.md). For initial Rust extension development, see [Author a Rust extension](/tower/user-guide/author-rust-extension.md).
