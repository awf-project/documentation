---
title: "0012: Reload Stateless Extensions Through Per-Extension Generations"
slug: "0012-per-extension-generation-reload"
description: "Keep the daemon and other extensions available during an explicit, bounded sidecar handover."
---

**Status**: Proposed
**Date**: 2026-12-27
**Supersedes**: N/A
**Superseded by**: N/A

## Context

The shared workspace daemon owns the extension registry, watcher, index, and connected MCP sessions. [ADR 0006](/tower/adr/0006-extension-registry-read-paths.md) keeps extension registration at startup and avoids registry write locks on MCP serving paths. Issue 171 needs to replace one running sidecar without restarting that daemon or interrupting other extensions. A direct process replacement would risk in-flight calls, event gaps, and messages from a retired process reaching the new one.

## Candidates

| Option | Benefit | Cost |
| ------ | ------- | ---- |
| Restart the workspace daemon after installing a build | Reuses the existing startup path | Disconnects clients and restarts unrelated state |
| Swap the whole extension registry at once | One publication point | Couples unrelated extensions and risks blocking shared routing |
| Keep startup registration and swap one extension's process generation | Isolates admission, draining, and routing to the target extension | Requires per-extension synchronization, event fencing, and process ownership |

## Decision

Tower keeps the registry's startup-owned extension identities and tool declarations, with a routing slot for each extension. A native `tower_extension_reload` MCP request names one already enabled, running, explicitly stateless extension. Reload rereads its selected manifest source, pins candidate executable bytes, and prepares the candidate under sidecar supervision. It compares the initialized identity, protocol, reload policy, permissions, capabilities, events, and canonical tool definitions with the active contract. A changed public contract requires a daemon restart.

The host fences committed events, denies candidate workspace mutations before activation, and validates the replacement while existing calls continue. It then pauses admission only for the target slot, drains active calls under configured deadlines, and atomically switches request and event routing to an immutable process generation. Waiting calls resolve against the committed or restored generation exactly once. Post-fence events reach the activated candidate in order; an abort restores the original route. The previous process is retired through bounded supervision after publication. A crash after publication follows normal supervision for the replacement build.

The operation requires explicit positive overall, initialization, drain, and event-buffer bounds. It returns a typed `reload_not_configured` outcome when any are absent. This decision extends ADR 0006's startup-only registration rule: runtime reload changes a process generation inside an existing slot, not the registered extension set or MCP tool list.

## Consequences

- Connected clients, the workspace index, and unrelated extension processes remain available during a compatible reload.
- Tool, permission, and capability changes still require a daemon restart; extensions that own sessions or other unmigrated state are ineligible.
- The host must maintain per-slot admission, one-time activation, ordered event catch-up, generation-safe message ownership, and bounded cleanup.
- Operators must explicitly configure reload bounds and opt eligible manifests in. Build and install remain separate from the reload request.

## Constitution Compliance

| Principle | Status | Justification |
| --------- | ------ | ------------- |
| Domain purity | Compliant | Routing and handover policy use domain and application contracts; process, filesystem, and MCP work remain in adapters. |
| Zero lock contention | Compliant | Serving paths clone the target slot and release the registry guard before sidecar work; a reload pauses only its target. |
| Extension fault isolation | Compliant | Candidates and retired processes use supervised, bounded cleanup without changing unrelated routes. |
| Capability security | Compliant | Candidate HostCalls cannot mutate the workspace before activation, and the active capability contract is preserved. |
