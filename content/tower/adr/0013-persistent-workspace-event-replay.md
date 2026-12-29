---
title: "0013: Persist Workspace Events for Independent Replay"
slug: "0013-persistent-workspace-event-replay"
description: "Give committed file changes durable, workspace-local history and independent subscriber progress."
---

**Status**: Proposed
**Date**: 2026-12-27
**Supersedes**: N/A
**Superseded by**: N/A

## Context

[ADR 0010](/tower/adr/0010-stage-daemon-startup-and-capability-readiness.md) orders committed file events for extension startup and live delivery. Its publisher holds generation-local state; it does not preserve event identities or subscriber progress across daemon restarts. Issue 213 calls for replay of committed changes after a disconnect or restart, with independent acknowledgements for agents sharing a workspace. That requires a durable history whose ordering and retention rules remain consistent across the daemon, watcher, and mutation paths.

The file write and Sled index cannot join one transaction. A process can stop after an atomic filesystem rename but before the matching event is persisted. The design must define when a mutation is acknowledged as committed and how startup repairs that window.

## Candidates

| Option | Benefit | Cost |
| ------ | ------- | ---- |
| Persist the existing extension publication batches | Reuses live delivery code | Batches have generation-local sequence numbers and lack stable event identity, subscriber state, and replay metadata |
| Extend the VFS `StoragePort` to own event history | Can coordinate file and event data in one storage contract | Couples every VFS adapter to subscriber and retention behavior |
| Add a dedicated workspace-event port and store, sharing the VFS Sled database | Keeps replay rules separate while allowing one durable flush for index and event writes | Requires commit-path integration, crash reconciliation, and a new adapter contract |

## Decision

We propose a transport-neutral workspace-event use case with I/O-free event, replay, acknowledgement, and retention rules in the domain. A dedicated store port will have equivalent in-memory and Sled adapters verified by the same behavioral contract. The Sled adapter will share the VFS database. The existing committed-event publisher will continue to handle generation-local extension fan-out and fencing; it will not become a second persistent history.

Each committed logical create, update, or delete will receive a stable event ID and a strictly increasing cursor within a host-derived workspace identity. An event will contain only its kind, normalized relative path, optional committed version, UTC timestamp, and origin. Cursor order, rather than timestamps or live publication sequence numbers, will determine replay order. A known-version watcher echo or repeated delete will reuse the logical event without collapsing distinct edits or delete-and-recreate transitions.

Mutation and watcher commit paths will append events under their existing ordering gate. Successful application commits will synchronously flush the shared database after the index projection and event are written, before reporting success or fanning out the event. Startup reconciliation will compare durable file state with the journal's latest path state and record a missing change if the process stopped between filesystem rename and journal flush. A rejected mutation will produce no event.

Subscriber checkpoints will track delivered and acknowledged cursors independently per workspace and subscriber. Replay will be ordered and bounded; acknowledgement will be explicit, monotonic, and no greater than what that subscriber received. Retention and subscriber inactivity limits will bound storage without waiting for slow subscribers. Requests that have lost event history or subscriber state will return an explicit gap so the caller can rebuild state before resuming. This decision establishes an application contract; a replay MCP tool and push delivery are deferred.

This decision extends ADR 0010's live publication model and [ADR 0002](/tower/adr/0002-sled-vfs-index-source.md)'s persisted VFS model. It does not supersede either decision.

## Consequences

- Agents can replay stable event identities after restart without sharing acknowledgement progress.
- Successful commits gain a durable event boundary, while startup reconciliation handles the filesystem-to-journal crash window.
- The domain remains independent of Sled, filesystem, watcher, and transport code; both stores must satisfy one contract suite.
- The host must coordinate event append, projection persistence, retention, deduplication, and live fan-out in commit order.
- Bounded history can expire before a slow subscriber returns, so clients must handle explicit gaps and rebuild workspace state.
- Synchronous flushing adds work to successful mutation and watcher commits.

## Constitution Compliance

| Principle | Status | Justification |
| --------- | ------ | ------------- |
| Domain purity | Compliant | Replay and retention rules use ports; storage, clocks, watchers, and transport remain adapters. |
| Hexagonal architecture | Compliant | A dedicated event-store port separates subscriber history from the VFS storage contract. |
| Atomic mutation and recovery | Compliant | Durable acknowledgement follows the shared database flush; reconciliation repairs a rename-to-journal interruption. |
| Multi-agent model | Compliant | Workspace-local history is shared while subscriber checkpoints remain independent. |
| Extension fault isolation | Compliant | Persistent history does not depend on a sidecar process or its generation-local publisher. |
