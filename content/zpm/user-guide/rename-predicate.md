---
title: "Rename Predicates Safely"
description: "Preview and atomically rename a Prolog predicate across writable ZPM memories."
source: "docs/user-guide/rename-predicate.md"
aliases: ["/zpm/docs/user-guide/rename-predicates-safely/"]
---

Use `rename_predicate` to change a predicate's name in facts, rule heads and bodies, and TMS justifications. It preserves assumption names. With propagation enabled, it also rewrites qualified calls such as `default:task_status(X, done)` in other writable, mounted memories.

## Preview and apply

The MCP tool requires `old_functor` and `new_functor`. `memory` defaults to `default`; `dry_run` and `propagate_cross_memory_refs` default to `false`. Specify `arity` when the source name exists at multiple arities. CLI flags use kebab case:

```bash
zpm remember-fact --fact "task_status(f024, done)"
zpm define-rule "completed(X)" --body "task_status(X, done)"

zpm rename-predicate --old-functor task_status --new-functor feature_status --arity 2 --dry-run true
zpm rename-predicate --old-functor task_status --new-functor feature_status --arity 2
zpm query-logic --goal "feature_status(X, done)"
zpm query-logic --goal "completed(X)"  # Also returns [{"X":"f024"}]
```

The preview reports the same planned counts and `diff` as the apply call. With no pending recovery, it does not change the knowledge base or journal. Each `diff` entry identifies a kind, owning memory, before and after terms, and reference count. Check it before applying, especially when rules contain nested or qualified calls. A missing source is a successful no-op with zero counts and an empty `diff`.

For MCP clients, pass booleans as JSON booleans. The CLI accepts the exact values `true` and `false` for these two flags; other strings and numeric values are invalid.

## Rename across memories

Start with the original `task_status/2` fact, before applying the local rename above. Suppose `audit` contains `audit_status(X) :- default:task_status(X, done).` A rename in `default` changes the source facts and local references. The qualified call in `audit` is left untouched by default. The response's top-level `warnings` reports its reference count and the reason `cross-memory propagation disabled`.

To update qualified calls in mounted writable memories in the same operation:

```bash
zpm rename-predicate --old-functor task_status --new-functor feature_status --arity 2 --propagate-cross-memory-refs true
```

`cross_memory_impact.rewritten` then lists each updated memory with `reference_count` and `rewritten_rule_count`. A read-only memory is never rewritten; with propagation enabled, it appears in `cross_memory_impact.skipped_readonly` with reason `memory is read-only`. Review these entries because its old qualified calls remain. A dry run may inspect a read-only target memory, but applying a rename to that target returns `Memory is read-only`.

The apply operation coordinates all writable participants as one durable transaction. If a participant's write fails, ZPM restores their previous state. On restart, ZPM recovers an interrupted transaction before serving requests. Concurrent servers refresh stale mounted memories from durable state before planning another rename. If recovery cannot finish because a participant is unavailable, preview and apply return `Atomic rename recovery pending: memory=<name>; state=<state>` until recovery can complete.

## Validation and compatibility

| Condition | Result |
| --- | --- |
| Source has several arities and `arity` is omitted | Error listing the arities; supply `--arity` |
| Destination already has clauses at the selected arity in the target memory | Collision error; rename or remove that destination first |
| Target memory is not mounted | `Memory not mounted: <name>` |
| Old and new names are identical | Self-rename error |
| Protected ISO operator is used as source or destination | Operator error |
| Missing or invalid name, negative or noninteger arity, invalid boolean | `InvalidArguments` |

The tool retains its six MCP arguments. If you previously parsed `rewritten_rule_bodies` as a number, use `rewritten_rule_bodies_count`; `rewritten_rule_bodies` is now an array of body changes. `renamed_rule_heads`, `preserved_assumption_names`, and `diff` provide additional detail. Cross-memory warnings are top-level, and rewritten entries use `rewritten_rule_count` rather than `rules_updated`. Update CLI calls to use kebab-case flags, such as `--old-functor` and `--dry-run`.

See [Find Predicate References](/zpm/user-guide/predicate-references.md) for impact discovery and the [MCP tools reference](/zpm/reference/mcp-tools.md#rename-predicate-tool) for the response fields.
