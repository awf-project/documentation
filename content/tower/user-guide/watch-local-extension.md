---
title: "Watch a local extension"
slug: "watch-local-extension"
description: "Rebuild, validate, and activate one development extension in a foreground session."
---

Use `tower extension watch` while developing one extension for one workspace. The command watches its inputs, runs your build command, validates a staged candidate, and may restart that workspace's daemon to activate it. Keep the command running in the foreground; stop it with Ctrl-C.

## Prepare the workspace

The extension source directory must contain `extension.toml`, and the selected name must match the manifest name. Choose an artifact path where the build command will write the executable named by the manifest's `command[0]`. The source, artifact, and every explicit watch path must stay inside the selected workspace. The artifact does not need to exist before the first build. Parent-directory (`..`) components and symlinks that escape the workspace are rejected; explicit watch paths must already exist.

Automatic activation requires an explicitly dedicated development workspace. In that workspace's `.tower/config.toml`, set:

```toml
[extension_watch]
dedicated_workspace = true
grouping_interval_ms = 200
restart_attempt_limit = 3
```

Without `dedicated_workspace = true`, Tower still builds and stages a valid candidate, then gives manual activation instructions. The grouping interval defaults to 200 milliseconds and must be positive. The restart attempt limit defaults to three, must be positive, and is shared by activation and rollback recovery.

## Start a watch session

Start the workspace daemon first. Run `tower status` from the workspace
root to confirm it is available. If necessary, run `tower daemon` in a
separate terminal. Even manual activation requires a running daemon because
Tower checks its status after validating the candidate.

For a reproducible example, create the
[external extension starter](/tower/user-guide/develop-external-extension.md)
with `tower extension new weather ./weather` inside the workspace. Skip the
link step. The starter uses `target/debug/weather` relative to its package,
but watch stages the binary alongside the manifest. Prepare a separate
manifest for staging so that the original still works with `extension check`:

```sh
mkdir -p dev
sed 's@target/debug/weather@weather@' weather/extension.toml > dev/extension.toml
tower extension watch weather ./dev \
  --artifact ./weather/target/debug/weather \
  --watch ./weather/src -- cargo build --manifest-path ./weather/Cargo.toml
```

Pass the extension's manifest name and source directory first. Use `--artifact` for the build output and repeat `--watch PATH` for custom inputs. If Cargo uses a custom target directory, adjust `--artifact` accordingly. Everything after `--` is the build program and its arguments, executed directly without a shell. Use the global `--workspace-dir PATH` option to select a workspace when needed.

Tower watches the extension tree and manifest, plus workspace `Cargo.toml` and `Cargo.lock` when present. Declare additional inputs for custom build steps with `--watch`. Generated build output, installed binaries, staging files, temporary files, and Tower runtime files are excluded from rebuild triggers. Foreground status reports the watched paths, extension and workspace labels, build executable name, numbered argument labels, and daemon target. It does not print the full build arguments or sensitive build output.

## Understand activation and recovery

Rapid saves within the grouping interval produce one build. If an input changes during a build or before activation, Tower rejects the stale candidate and schedules a build from the latest inputs. A failed build or invalid candidate leaves the installed extension and running daemon alone.

A valid candidate is staged under `.tower/extension-watch/staging/`; `.tower/extension-watch/<name>/` holds rollback and failed installations. Tower checks daemon readiness, other connected clients, and active tool dispatches before activation and again immediately before shutdown. If either check finds a conflict, or the workspace is not marked dedicated, Tower retains the stage and prints instructions for manual activation. Wait for clients and active work to finish, stop the workspace daemon, install the retained stage for the named extension, then restart the daemon. The status identifies the extension and workspace but does not name the specific stage directory. Inspect the retained candidate and check that it still matches your latest source before installing it.

After an automatic swap, Tower restarts only the selected workspace daemon and verifies that the new extension advertises the tool names declared by its staged manifest. MCP clients connected to that daemon must reconnect. If startup or tool verification fails, Tower attempts to restore the previous installation and daemon within the configured retry limit. Read the reported recovery location and terminal status before trying again.

Ctrl-C cancels pending grouping and build work and removes an uncommitted stage. A candidate already verified and activated stays installed.

If required arguments are missing, the CLI reports the missing positional argument, `--artifact`, or build argument. Other invalid paths fail before the watcher or build starts with `invalid extension watch input; inspect paths and arguments`. Invalid TOML or `[extension_watch]` values fail with `invalid Tower configuration; inspect configuration files and retry`. Build and candidate validation failures appear in the foreground status; correct the input or build, then save an input to trigger another pass.

For the extension manifest and installation contract, see the [extension reference](/tower/reference/extensions.md). For initial Rust extension development, see [Author a Rust extension](/tower/user-guide/author-rust-extension.md).
