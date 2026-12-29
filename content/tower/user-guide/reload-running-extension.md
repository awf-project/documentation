---
title: "Reload a running extension"
slug: "reload-running-extension"
description: "Replace one compatible stateless sidecar without restarting the Tower daemon."
---

Use the native `tower_extension_reload` MCP tool to replace one running sidecar after installing a new build at the selected extension source. Tower keeps the daemon, connected MCP clients, workspace index, and unrelated extensions available during the attempt. Reload is explicit: Tower does not watch or build the extension for this operation.

## Make the extension eligible

Add `reload = "stateless"` as a top-level field in the extension's `extension.toml` before starting the daemon:

```toml
name = "weather"
version = "0.1.0"
protocol_version = 1
command = ["weather_extension"]
activation = "eager"
reload = "stateless"
```

The default is `unsupported`. Declare `stateless` only when replacing the process loses no extension-owned session, language server, background job, or other state that requires migration. The extension must already be enabled and running. Tower rereads the manifest from the selected installation and takes the executable currently found there as the candidate; the request cannot select a new extension directory.

In the workspace's `.tower/config.toml`, set all four positive bounds:

```toml
[extensions.reload]
operation_timeout_secs = 30
initialize_timeout_secs = 10
drain_timeout_secs = 5
event_buffer_capacity = 1024
```

The operation and phase deadlines are in seconds. `event_buffer_capacity` limits committed events retained for candidate catch-up. If the section or any value is missing, the tool returns `reload_not_configured` before it reads or starts a candidate. Tower does not borrow `extensions.request_timeout_secs` for these bounds. See [workspace configuration](/tower/user-guide/configuration.md).

## Replace the build and request reload

Build and install the new executable and manifest at the extension source already selected by the running daemon. Keep the extension name, protocol, reload policy, permissions, capabilities, event subscriptions, tool names, descriptions, and input schemas compatible with the active process. A change to that contract requires a daemon restart. A package version or implementation change can accompany a compatible reload.

Call `tower_extension_reload` from an MCP client connected through `tower mcp`:

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "method": "tools/call",
  "params": {
    "name": "tower_extension_reload",
    "arguments": { "extension": "weather" }
  }
}
```

Tower prepares and validates the candidate while calls continue on the active process. It then briefly pauses new calls to that extension, lets calls already executing finish, and switches request and event routing to the new process. Calls waiting during the pause continue on the new process after activation, or on the original process if the attempt aborts. The old process is retired with bounded cleanup. No request that already began is replayed.

## Read the outcome

The tool returns `outcome`, `extension`, `active_build`, `previous_build`, `active_generation`, `previous_generation`, `reason`, and `restart_required`. Build IDs identify executable content; generation IDs identify process instances. A successful reload reports `outcome: "activated"` and the new active build. Fields without an applicable value are `null`.

`rejected` means the candidate or target was ineligible or incompatible. `aborted` means an attempt could not complete, for example because active calls exceeded the drain deadline or the event buffer filled. In either case Tower keeps or resumes the original route when activation has not committed. `reload_not_configured` means a reload bound is absent. Inspect `reason.code`; a contract mismatch also supplies `reason.field` and sets `restart_required: true`. See the [MCP tool reference](/tower/reference/mcp-tools.md#tower_extension_reload) for the exact result shape and reason codes.

For a workflow that builds, stages, and activates a local extension, see [Watch a local extension](/tower/user-guide/watch-local-extension.md). That command has its own activation and recovery rules.
