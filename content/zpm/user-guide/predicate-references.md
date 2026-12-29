---
title: "Find Predicate References: Safe Refactoring"
description: "Find facts, rules, assumptions, and cross-memory references to a Prolog predicate before safely refactoring your ZPM knowledge base."
source: "docs/user-guide/predicate-references.md"
aliases: ["/zpm/docs/user-guide/find-predicate-references-safe-refactoring/"]
---


Before a rename, use `find_predicate_references` to count direct facts and locate rule bodies, assumptions, and qualified calls that depend on the predicate. The finder and `rename_predicate` share an inventory of predicate occurrences. The finder reports matching rule bodies. A rename preview also shows changes to rule heads.

## Find All References to a Predicate

Run these examples in a new directory with ZPM on your path.

### Basic Usage

```bash
zpm init
zpm remember-fact --fact 'task_status(f024, in_progress)'
zpm remember-fact --fact 'task_status(f025, done)'
zpm define-rule 'active_work(X)' --body 'task_status(X, in_progress)'
zpm define-rule 'completed(X)' --body 'task_status(X, done)'
zpm find-predicate-references --functor task_status
```

By default, the search covers all arities in the `default` memory. The MCP tool requires `functor` and accepts optional `arity`, `memory`, and `include_cross_memory_refs` arguments.

## Search by Functor and Arity

### Exact Arity Match

```bash
zpm find-predicate-references --functor task_status --arity 2
```

### Multiple Arities Example

```bash
zpm remember-fact --fact 'status(f024)'
zpm remember-fact --fact 'status(f024, done)'
zpm find-predicate-references --functor status --arity 1
zpm find-predicate-references --functor status
```

The first search counts one fact. The second counts both. For a rename, specify the arity whenever more than one exists.

## Understand the Response

| Field | What to check |
| --- | --- |
| `rules` | Rule heads and bodies where the body calls the predicate |
| `direct_facts_count` | Number of matching facts |
| `facts_referenced_in_assumptions` | Named assumptions supporting matching facts |
| `cross_memory_refs` | Qualified calls, with the owning memory and qualifier |

### Example Response

For `task_status/2` above, the result contains `"target":"task_status/2"`, `"memory":"default"`, and `"direct_facts_count":2`. The two entries in `rules` identify `active_work/1` and `completed/1`. ZPM may normalize variable names in the returned terms.

## Workflow: Safe Refactoring

Check the source, preview the rename, then apply it and search both names. This example uses `status/1` so `status/2` remains unchanged.

```bash
zpm find-predicate-references --functor status --arity 1
zpm rename-predicate --old-functor status --new-functor tracked --arity 1 --dry-run true
zpm rename-predicate --old-functor status --new-functor tracked --arity 1
zpm find-predicate-references --functor status --arity 1
zpm find-predicate-references --functor tracked --arity 1
```

Expect zero direct facts for `status/1` and one for `tracked/1`. See [Rename Predicates Safely](/zpm/user-guide/rename-predicate.md) for collision checks and propagation.

## Search Assumptions

### Example with Assumptions

```bash
zpm assume-fact 'task_status(f026, planned)' --assumption sprint_planning
zpm find-predicate-references --functor task_status
```

Look for `sprint_planning` in `facts_referenced_in_assumptions`.

## Cross-Memory References

### Example with Multiple Memories

```bash
zpm memory create --name audit_log
zpm define-rule 'verify_task(X)' --body 'default:task_status(X, done)' --memory audit_log
zpm find-predicate-references --functor task_status --memory __all__
```

The special selector `__all__` searches every mounted memory. The qualified call appears in `cross_memory_refs` with `memory` set to `audit_log` and `qualifier` set to `default`.

## Skip Cross-Memory References

```bash
zpm find-predicate-references --functor task_status --memory __all__ --include-cross-memory-refs false
```

This leaves `cross_memory_refs` empty. Matching bodies still appear in `rules`.

## Search a Specific Memory Segment

```bash
zpm find-predicate-references --functor task_status --memory audit_log
```

This searches only the rules and facts owned by `audit_log`, including its qualified call to `default`.

## Error Handling

### Predicate Not Found

A missing predicate returns zero facts and empty arrays.

### Memory Not Mounted

For `Memory not mounted: unknown_segment`, check the mounted segments with `zpm memory list`.

### Invalid Functor

Use an ASCII lowercase letter followed by letters, digits, or underscores. Invalid identifiers return `InvalidArguments`.

## See Also

- [Schema Discovery](/zpm/user-guide/schema-discovery.md) — Explore all predicates in the knowledge base
- [Memory Segments](/zpm/user-guide/memory-segments.md) — Work with isolated knowledge domains
- [Quality Checks](/zpm/user-guide/quality-checks.md) — Verify consistency and explain reasoning chains
- [MCP Tools Reference](/zpm/reference/mcp-tools.md) — Full tool specifications
- [Prolog Engine Reference](/zpm/reference/prolog-engine.md) — Query syntax and semantics
