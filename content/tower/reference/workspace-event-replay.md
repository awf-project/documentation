---
title: "Workspace event replay"
slug: "workspace-event-replay"
description: "The durable workspace file-event contract, replay cursors, and gap recovery."
---

Tower records committed file creates, updates, and deletes in a workspace-local event history.
The host exposes that history to its internal `WorkspaceEventUseCase` in
`crates/core_engine/src/ports/workspace_event.rs`. There is currently no MCP replay tool or push
delivery API; MCP clients cannot subscribe to this history directly.

## Event records and commit boundary

Each event has a stable ID, an increasing workspace-local cursor, a kind (`Created`, `Updated`, or
`Deleted`), a normalized workspace-relative path, an optional content version, a UTC timestamp,
and an origin (`TowerMutation`, `ExternalWatcher`, or `StartupReconciliation`). Deletes have no
version. Create and update events carry the committed version when available. Event records do not
include file contents, diffs, credentials, or arbitrary extension payloads. Cursor order, not the
timestamp, defines replay order. A rename is represented by delete and create events.

Tower records a successful mutation or watcher reconciliation under the workspace commit gate and
flushes the file projection and event history in the shared Sled database before reporting success.
An application-rejected mutation records no event. A matching watcher echo of a Tower write does
not allocate a second cursor; distinct edits and delete/recreate transitions remain separate.
If the process stops after a durable file rename but before the matching event is stored, startup
reconciliation records the missing change with `StartupReconciliation` origin. Events that
completed the commit boundary retain their IDs and metadata after restart.

## Replay and acknowledgement

The application use case requires explicit subscriber registration. A checkpoint belongs to one
subscriber in one workspace and tracks both the last delivered and acknowledged cursors. Replay
returns a bounded page in ascending cursor order, with `next_cursor` and `has_more`. Ordinary
replay starts **after** the supplied cursor; `None` starts before the first event. A page at the
head is empty. Reading a page advances the delivered bound, but never acknowledges the events.

Delivery is **at least once**. A caller must explicitly acknowledge a delivered cursor after
processing it. Acknowledgements are monotonic and idempotent; a cursor beyond that subscriber's
delivered bound is rejected. One subscriber's replay and acknowledgement never advance another's
checkpoint. Consumers should use stable event IDs to make repeated processing idempotent.

## Retention and recovery

By default, Tower retains at most 10,000 events and 256 subscriber checkpoints per workspace,
and expires checkpoints after 30 days of inactivity. These limits are configurable in
[`[workspace_events]`](/tower/user-guide/configuration.md#canonical-sections). Retention keeps
the latest cursor and per-path state needed for reconciliation even when older events are pruned.
Slow subscribers do not block indexing or retention. At subscriber capacity, Tower first removes
inactive checkpoints, then evicts the least recently active checkpoint if needed.

Replay returns `ReplayOutcome::Gap` when the requested history has been pruned or the subscriber
checkpoint is missing. The gap identifies `HistoryPruned` or `SubscriberStateMissing` and includes
`oldest_available` and `recovery_cursor` when an event remains. The recovery cursor is **inclusive**:
after rebuilding workspace state and deliberately registering a checkpoint, call
`replay_from_recovery` with that cursor to include the oldest retained event. Continue later pages
with ordinary exclusive replay from each page's `next_cursor`. A missing checkpoint is never
silently recreated by replay.

See [ADR 0013](/tower/adr/0013-persistent-workspace-event-replay.md) for the storage and commit
design.
