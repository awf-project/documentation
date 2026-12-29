---
title: "Linear Tracker Adapter"
slug: "tracker-linear"
source: "docs/plugins/tracker-linear.md"
---

The optional `tracker-linear` plugin implements the six [Tracker](/cli/plugins/tracker.md) issue operations for Linear. Use `tracker.*` with `backend: linear` for portable workflows. Call `tracker-linear.*` directly to create a project or assign an issue to a project.

## Install and configure

Build the adapter from an AWF CLI source checkout. For portable calls, install the [Tracker router](/cli/plugins/tracker.md#install-and-configure) as well. Tracker requires AWF 0.13.0 or later.

```sh
project_dir=/absolute/path/to/your/awf-project
plugin_dir="${AWF_PLUGINS_PATH:-$project_dir/.awf/plugins}/tracker-linear"
mkdir -p "$plugin_dir"
go build -o "$plugin_dir/awf-plugin-tracker-linear" ./plugins/tracker-linear
cp plugins/tracker-linear/plugin.yaml "$plugin_dir/plugin.yaml"
```

Enable `tracker-linear` from the AWF project directory. Merge its entry into `${XDG_DATA_HOME:-$HOME/.local/share}/awf/plugins/plugins.json`, or `<storage>/plugins/plugins.json` when using `--storage`:

```sh
(cd "$project_dir" && awf plugin enable tracker-linear)
```

```json
{
  "tracker-linear": {
    "enabled": true,
    "config": {
      "api_key": "REPLACE_WITH_LINEAR_PERSONAL_API_KEY",
      "default_team": "ENG"
    }
  }
}
```

`api_key` is a required, nonblank Linear personal API key. Requests go to `https://api.linear.app/graphql`. Keep the key out of workflows and source control. `default_team` is an optional team key; an explicit `team` input takes precedence. Creating an issue or project requires one of them. Unknown configuration keys and invalid values prevent adapter initialization.

## Portable issue operations

Set `backend: linear` in the inputs of `tracker.create_issue`, `tracker.get_issue`, `tracker.update_issue`, `tracker.transition`, `tracker.add_comment`, or `tracker.search`. See the [Tracker contract](/cli/plugins/tracker.md#operation-contract) for shared inputs and outputs. Existing issues accept an `id` or a key such as `ENG-123`. Descriptions remain Markdown.

| Input | Linear behavior |
| --- | --- |
| `team` | Team key for issue creation; overrides `default_team`. The adapter resolves the key to a team ID. |
| `project` | Project ID on issue creation; on search, a project ID or exact project name. |
| `type` | Unsupported on issue creation. |
| `assignee`, `labels` | User UUID and an array of label UUIDs. |
| `priority` | `low`, `medium`, `high`, and `urgent` map to Linear priorities 4, 3, 2, and 1. Omit it to leave priority unchanged on updates. |
| `state`, `transition` | State name resolved within the issue's team. |
| `query` | Text search; optional `project`, `team`, and `state` filters are applied to returned issues. |
| `max_results` | Positive integer; defaults to 50. Search follows cursors, requesting at most 250 issues per page. `total` counts returned issues, up to this limit. |

An unknown team or invalid input fails the operation. Through Tracker, adapter failures appear as `tracker adapter reported failure`; direct calls report adapter errors without provider response bodies or credentials.

## Direct Linear operations

| Operation | Inputs | Outputs |
| --- | --- | --- |
| `tracker-linear.create_project` | Required `name`; optional team key `team` (or configured `default_team`) | `id`, `name` |
| `tracker-linear.move_to_project` | Issue `id` or `key`, and required project UUID `project_id` | `id`, `key` |

`create_project` resolves the team key before creating the project. `move_to_project` updates the specified issue with the project ID. These operations bypass Tracker's canonical operation list, so call the adapter directly:

```yaml
name: create-linear-project
version: "1.0.0"
states:
  initial: create
  create:
    type: operation
    operation: tracker-linear.create_project
    inputs:
      name: Export reliability
      team: ENG
    on_success: done
    on_failure: failed
  done:
    type: terminal
    status: success
  failed:
    type: terminal
    status: failure
```

Save this as `.awf/workflows/create-linear-project.yaml`, then run `awf validate create-linear-project` and `awf run create-linear-project`. A later state can use `{{states.create.Response.id}}` as the `project_id` input to `tracker-linear.move_to_project`.
