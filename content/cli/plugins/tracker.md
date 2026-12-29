---
title: "Tracker Plugin Reference"
slug: "tracker"
source: "plugins/tracker/README.md"
---

The optional `tracker` plugin provides six issue-tracking operations to AWF workflows. It runs as a standalone plugin and delegates each call through the AWF host to an installed, enabled adapter. Its manifest requires AWF 0.13.0 or later. No Jira or Linear adapter is installed by building Tracker.

## Install and configure

From an AWF CLI source checkout, build the plugin into your project's plugin directory and copy its manifest:

```sh
project_dir=/absolute/path/to/your/awf-project
plugin_dir="${AWF_PLUGINS_PATH:-$project_dir/.awf/plugins}/tracker"
mkdir -p "$plugin_dir"
go build -o "$plugin_dir/awf-plugin-tracker" ./plugins/tracker
cp plugins/tracker/plugin.yaml "$plugin_dir/plugin.yaml"
(cd "$project_dir" && awf plugin enable tracker)
```

Install and enable a compatible adapter separately. The supplied manifest permits the six Tracker operations on `tracker-jira` and `tracker-linear`. The backend value `jira` selects `tracker-jira.<operation>`; `linear` selects `tracker-linear.<operation>`. The host checks both the exact target in `delegation.allow` and whether the adapter exposes it. Another backend needs matching allow entries in the installed Tracker manifest. See [plugin operation delegation](/cli/user-guide/plugins.md#calling-another-plugin-operation).

For provider credentials, setup, and provider-specific inputs, see the [Jira adapter](/cli/plugins/tracker-jira.md) or [Linear adapter](/cli/plugins/tracker-linear.md). Install and enable the chosen adapter alongside Tracker; direct adapter operations can be used without the Tracker router.

Set a default backend in Tracker's plugin state entry under `<storage>/plugins/plugins.json`:

```json
{
  "tracker": {
    "enabled": true,
    "config": {
      "backend": "jira"
    }
  }
}
```

With `--storage /path/to/awf-state`, use `/path/to/awf-state/plugins/plugins.json`. Without a custom storage path, use `$XDG_DATA_HOME/awf/plugins/plugins.json` (normally `~/.local/share/awf/plugins/plugins.json`). Merge the Tracker entry into an existing file without discarding other plugin settings. A step's `inputs.backend` overrides a configured default when it is a nonempty string. If neither supplies a backend, execution fails with `tracker backend is required`. Backend names containing a dot or whitespace fail with `invalid tracker backend`.

## Operation contract

All six operations accept an optional string `backend` input. `id` is the provider's issue identifier; `key` is its human-readable issue key. Operations on an existing issue require at least one nonblank `id` or `key`, and accept both.

| Operation | Required inputs | Other optional inputs | Outputs |
| --- | --- | --- | --- |
| `tracker.create_issue` | `title` | `project`, `team`, `type`, `description`, `priority`, `assignee`, `labels` | `id`, `key`, `url` |
| `tracker.get_issue` | `id` or `key` | — | `id`, `key`, `title`, `status`, `description`, `assignee`, `url` |
| `tracker.update_issue` | `id` or `key` | `title`, `description`, `priority`, `assignee`, `state`, `labels` | `id`, `key` |
| `tracker.transition` | `id` or `key`, `transition` | — | `id`, `key`, `status` |
| `tracker.add_comment` | `id` or `key`, `body` | — | `comment_id` |
| `tracker.search` | `query` | `project`, `team`, `state`, `max_results` | `issues`, `total` |

`labels` must be an array and `max_results` an integer; the other listed inputs must be strings. Required strings cannot be blank. Tracker rejects unknown inputs. Query and transition values depend on the adapter.

Every scalar output listed above must be a string, except `total`, which must be an integer. `issues` must be an array of objects, each with string `id`, `key`, `title`, `status`, `description`, `assignee`, and `url`. An adapter can return empty strings for unavailable details, but omitted or `null` fields fail the result check. Tracker exposes only these canonical output fields; adapter-only fields are discarded.

## Workflow example

With an enabled `tracker-jira` adapter, this workflow uses the explicit backend. After `create` succeeds, a later state can read the issue key as `{{states.create.Response.key}}`:

```yaml
name: create-tracker-issue
version: "1.0.0"
states:
  initial: create
  create:
    type: operation
    operation: tracker.create_issue
    inputs:
      backend: jira
      project: PLATFORM
      title: "Investigate missing export"
    on_success: done
    on_failure: failed
  done:
    type: terminal
    status: success
  failed:
    type: terminal
    status: failure
```

Save the workflow as `.awf/workflows/create-tracker-issue.yaml`. Then run `awf validate create-tracker-issue` and `awf run create-tracker-issue` from the project directory.

## Validation and failures

`awf validate` reads operation schemas from the installed, enabled Tracker plugin. Validation does not execute the adapter. With `--skip-plugins`, or without the enabled Tracker plugin, `tracker.*` operations are unknown; there is no built-in schema. At execution, invalid input types, missing required values, and unknown inputs return Tracker errors. A missing or disabled adapter reports `tracker adapter unavailable for <target>`; an adapter that does not advertise the operation reports `tracker adapter does not expose <target>`. Other delegation failures report `tracker adapter execution failed`. An unsuccessful adapter result reports `tracker adapter reported failure`, and missing or wrongly typed canonical outputs report `malformed tracker adapter result`. These errors do not include private adapter details.

See [CLI validation](/cli/user-guide/commands.md#awf-validate) and [external plugin setup](/cli/user-guide/plugins.md#external-rpc-plugins).
