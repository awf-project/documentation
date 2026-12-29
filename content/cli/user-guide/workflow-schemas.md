---
title: "Workflow Schemas and Migration"
slug: "workflow-schemas"
---

AWF identifies a workflow's YAML grammar with `schema.id` and `schema.version`. The top-level `version` is the workflow author's version and does not select a schema.

```yaml
schema: {id: awf.workflow, version: 1.2.0}
name: example
version: "1.0.0"
states:
  initial: greet
  greet: {type: command, command: "echo hello", on_success: done}
  done: {type: terminal, status: success}
```

The built-in schema versions are `1.0.0`, `1.1.0`, and `1.2.0`. A declared version must be supported by the installed CLI; an unknown future version is an error. When `schema` is absent, AWF checks the document against the supported versions. If more than one matches, migration requires an explicit source version. A partial or malformed `schema` reference is an error. Add both fields after confirming which historical grammar the workflow uses; the migration target does not determine the source.

The compatibility policy associates CLI releases `0.4.0`–`0.6.0` with schema `1.0.0`, `0.7.0`–`0.11.6` with `1.1.0`, and `0.11.7`–`0.14.0` with `1.2.0`. These ranges describe the schema used by those releases; the installed CLI still decides which artifacts it can read.

## Discover schemas and authoring metadata

Run these commands from the workflow project:

```sh
awf schema list -f json
awf schema get 1.2.0 -f json
awf schema catalog 1.2.0 -f json
awf schema catalog 1.2.0 --installed -f json
awf schema catalog 1.2.0 --environment -f json
```

`schema list` returns each `id`, `version`, SHA-256 `digest`, and associated `cli_version`. `schema get` returns the exact core artifact in `core.schema` plus live plugin operation metadata and diagnostics. The plugin part can depend on locally running plugins. The core artifact for each historical version is embedded and immutable; the current artifact is generated from this CLI build.

`schema catalog` returns JSON with `catalog_version` (`1.1.0` in this implementation), `schema_id`, `schema_version`, `schema_digest`, `cli_version`, `core`, and `diagnostics`. For `1.2.0`, `core` describes built-in steps, fields, routes, refinements, operation inputs and outputs, and templates. Use `core.steps[].type` as the YAML discriminator, `fields` for form inputs, and `routes` for graph connections. `core.internal` describes synthesized states and is not an authoring choice. Validate saved YAML with `awf validate` even when an editor uses the catalog. For `1.0.0` and `1.1.0`, `core` is `null` with a `catalog_unavailable` diagnostic; use the exact `schema get` artifact or a raw YAML editor for those versions.

Without either opt-in flag, `schema catalog` reads the embedded core catalog. `--installed` adds `inventory` from installed plugin manifests without starting plugin binaries. `--environment` also initializes enabled plugins and checks local provider availability; use it only in a trusted project. Live availability does not establish authentication or network access. Keep the static inventory and live environment separate when caching. The inventory fingerprint changes with its public metadata and diagnostics; refresh it after plugin or configuration changes. See [plugin authoring metadata](/cli/user-guide/plugin-authoring.md).

## Preview and save a migration

```sh
awf migrate .awf/workflows/example.yaml --to 1.2.0 -f json
```

Without `--to`, AWF selects the newest bundled workflow schema. Preview does not modify or execute the workflow. The JSON result contains `source`, `target`, `migration_path`, `source_revision`, `draft`, `diff`, and `diagnostics`. Review the draft, diff, and every diagnostic. A preview can succeed while reporting manual work that blocks saving.

```sh
awf migrate .awf/workflows/example.yaml --to 1.2.0 --write --source-revision <source_revision> -f json
```

Use the revision returned by a fresh preview. `--write` requires `--source-revision`; the CLI recalculates the preview and rejects a changed source with `USER.SCHEMA.STALE_REVISION`. It validates the target draft before replacing the file. Comments and presentation in unaffected YAML are preserved. Save a copy or review the diff before writing.

For machine-readable failure details on preview, add `--diagnostics-json`. It writes `candidate_versions` and `diagnostics` to stdout while retaining the nonzero exit status. An ambiguous source lists matching versions; an empty list means no version matched. Choose the correct source, add `{id: awf.workflow, version: ...}` to a temporary copy, and preview again.

### Historical behavior to review

| Migration | Change | Manual action |
| --- | --- | --- |
| `1.0.0` → `1.1.0` | Renames `states.<name>.initial_prompt` to `prompt`; removes the old field when both prompts are equal. | Reconcile conflicting prompts. Legacy `conversation.max_turns`, `max_context_tokens`, `strategy`, `stop_condition`, and `inject_context` have no direct replacement and block saving until revised. |
| `1.1.0` → `1.2.0` | Adds `timeout: 300` to agent and `call_workflow` states that omitted it, preserving the historical 300 second default. | An explicit timeout must be a nonnegative YAML integer in seconds for migration. If the source uses `timeout: 120s`, confirm it means 120 seconds, change it to `timeout: 120`, and preview again. |

Migration follows each intermediate version. An existing explicit timeout, including zero, is not replaced. The runtime loader accepts Go duration strings, but the migration rule requires whole integer seconds to avoid changing behavior silently. A missing migration path, unsupported version, unresolved manual diagnostic, or missing required plugin metadata prevents a write. See [workflow syntax](/cli/user-guide/workflow-syntax.md) and [schema error codes](/cli/reference/error-codes.md#schema-errors).
