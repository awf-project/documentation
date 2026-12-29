---
title: "Architecture decisions"
source: "docs/ADR/README.md"
description: "Documented architecture decisions for the AWF project."
weight: 5
aliases: ["/tower/docs/adr/"]
---

This section contains Tower's Architecture Decision Records (ADRs). New ADRs are
maintained in this documentation portal; existing records retain their original
source attribution.

## Format

Each ADR follows this structure:

```markdown
# NNNN: Title

**Status**: Proposed | Accepted | Superseded | Deprecated
**Date**: YYYY-MM-DD

## Context — What is the issue motivating this decision?

## Candidates — Options considered with trade-offs

## Decision — What we chose and why

## Consequences — What becomes easier/harder

## Constitution Compliance — Mapping to project principles
```

## Numbering Convention

ADRs are numbered sequentially: `0001`, `0002`, etc.
Numbers are never reused. If a decision is reversed, the original ADR is marked "Superseded" and a new ADR is created with a reference.

## Index

| ADR                                                           | Title                                                   | Status   |
| ------------------------------------------------------------- | ------------------------------------------------------- | -------- |
| [0001](/tower/adr/0001-domain-hexagon-boundary.md)                       | Keep the Domain Behind Hexagonal Ports                  | Proposed |
| [0002](/tower/adr/0002-sled-vfs-index-source.md)                         | Use Sled as the Persisted VFS Index Source              | Proposed |
| [0003](/tower/adr/0003-cas-shadow-file-mutations.md)                     | Use CAS-Guarded Shadow-File Mutations                   | Proposed |
| [0004](/tower/adr/0004-workspace-daemon-mcp-clients.md)                  | Use One Shared Workspace Daemon for MCP Clients         | Proposed |
| [0005](/tower/adr/0005-native-sidecar-extensions.md)                     | Use Native Out-of-Process Sidecar Extensions            | Proposed |
| [0006](/tower/adr/0006-extension-registry-read-paths.md)                 | Keep Extension Registry Writes Out of MCP Serving Paths | Proposed |
| [0007](/tower/adr/0007-sidecar-multiplexed-frame-queue.md)               | Queue Inbound Sidecar Frames During HostCalls           | Proposed |
| [0008](/tower/adr/0008-mcp-mutations-real-extension-host.md)             | Notify the Real Extension Host After MCP Mutations      | Proposed |
| [0009](/tower/adr/0009-defer-apply-edits-extension-callbacks.md)         | Defer Extension Callbacks After Workspace Apply-Edits   | Proposed |
| [0010](/tower/adr/0010-stage-daemon-startup-and-capability-readiness.md) | Stage Daemon Startup and Capability Readiness           | Proposed |
| [0011](/tower/adr/0011-host-owned-agent-memory-storage.md)               | Use Host-Owned Namespaced Storage for Agent Memory      | Proposed |
| [0012](/tower/adr/0012-per-extension-generation-reload.md)                | Reload Stateless Extensions Through Per-Extension Generations | Proposed |
| [0013](/tower/adr/0013-persistent-workspace-event-replay.md)                | Persist Workspace Events for Independent Replay | Proposed |

<!--
  Update this table as ADRs are added. Format:
  | [0001](/tower/adr/decision-template.md) | Decision Title | Accepted |
-->

## Creating a New ADR

1. Choose the next unused number in this index and `content/tower/adr/`.
2. Copy `content/tower/adr/decision-template.md` to `content/tower/adr/NNNN-short-name.md`.
3. Give the new page a `title` and stable `slug`, then fill in its sections.
4. Link it from this index and check cross-references with `make check` at the portal root.
5. Submit the documentation change for review and link its pull request to the Tower change.

## Pre-Merge Checklist

Before merging any new or modified ADR:

- [ ] **Cross-references**: All `[ADR-NNNN]` links resolve to existing files
- [ ] **Supersession**: If changing a prior decision, both ADRs have `Supersedes`/`Superseded by` metadata
- [ ] **Constitution**: Compliance section maps to current constitution version
- [ ] **Candidates**: At least 2 alternatives documented with trade-offs
