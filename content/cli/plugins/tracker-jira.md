---
title: "Jira Tracker Adapter"
slug: "tracker-jira"
source: "docs/plugins/tracker-jira.md"
---

The optional `tracker-jira` plugin implements the six [Tracker](/cli/plugins/tracker.md) issue operations for Jira Cloud and Jira Server/Data Center. Use `tracker.*` with `backend: jira` for portable workflows. Call `tracker-jira.*` directly for native JQL searches or issue links.

## Install and configure

Build the adapter from an AWF CLI source checkout. For portable calls, install the [Tracker router](/cli/plugins/tracker.md#install-and-configure) as well. Tracker requires AWF 0.13.0 or later.

```sh
project_dir=/absolute/path/to/your/awf-project
plugin_dir="${AWF_PLUGINS_PATH:-$project_dir/.awf/plugins}/tracker-jira"
mkdir -p "$plugin_dir"
go build -o "$plugin_dir/awf-plugin-tracker-jira" ./plugins/tracker-jira
cp plugins/tracker-jira/plugin.yaml "$plugin_dir/plugin.yaml"
```

Enable `tracker-jira` from the AWF project directory. Merge its entry into `${XDG_DATA_HOME:-$HOME/.local/share}/awf/plugins/plugins.json`, or `<storage>/plugins/plugins.json` when using `--storage`:

```sh
(cd "$project_dir" && awf plugin enable tracker-jira)
```

```json
{
  "tracker-jira": {
    "enabled": true,
    "config": {
      "base_url": "https://example.atlassian.net",
      "email": "developer@example.com",
      "api_token": "REPLACE_WITH_JIRA_API_TOKEN",
      "default_project": "ENG"
    }
  }
}
```

`base_url` and `api_token` are required. The URL must use HTTPS, except that HTTP is accepted for a numeric loopback address such as `127.0.0.1` or `[::1]`. It cannot contain user information, a query, or a fragment. Keep credentials out of workflows and source control.

`auth_mode` defaults to `basic`, which requires `email` and sends Basic authentication on every request, including the initial server information request. For a native Jira Server/Data Center personal access token, set `"auth_mode": "bearer"`, supply the raw PAT as `api_token`, and omit `email`. The adapter adds the Bearer prefix and does not fall back to Basic. `default_project` is optional; issue creation needs either this setting or an explicit `project` input. Unknown configuration keys and invalid values prevent adapter initialization.

The adapter reads server information before using Cloud REST v3 or Server/Data Center REST v2. Cloud issue descriptions are sent as Atlassian Document Format; Server/Data Center descriptions are sent as plain text. Reads return description text. An absent description becomes an empty string.

## Portable issue operations

Set `backend: jira` in the inputs of `tracker.create_issue`, `tracker.get_issue`, `tracker.update_issue`, `tracker.transition`, `tracker.add_comment`, or `tracker.search`. See the [Tracker contract](/cli/plugins/tracker.md#operation-contract) for their shared inputs and outputs. Existing issues accept an `id` or a key such as `ENG-123`.

| Input | Jira behavior |
| --- | --- |
| `project` | Jira project key for creation; overrides `default_project`. The `team` input is rejected. |
| `type` | Issue type name on creation; defaults to `Task`. |
| `assignee` | Jira account ID on Cloud; Jira username on Server/Data Center. |
| `priority` | `low`, `medium`, `high`, and `urgent` map to Low, Medium, High, and Highest. Omit it to leave priority unchanged on updates. |
| `description` | Plain text input. Omit it on update to retain the current description; blank input is rejected, so clearing it is unsupported. |
| `state` | On `update_issue`, matches the destination status first, then a transition name. `transition` prefers a transition name before a destination status. |
| `query` | `tracker.search` treats it as text, with optional `project` and `state` filters. It is not raw JQL. |
| `max_results` | Positive integer; defaults to 50. `total` is the number of issues returned, up to this limit. |

When `tracker.update_issue` includes both `state` and other edits, the adapter requests the transition's field list and sends one transition request only if every edited field is allowed. A missing field list, an absent requested field, or `hasScreen: false` rejects the request before any write. For example, a title edit needs `summary` on the transition screen. Through Tracker, this appears as `tracker adapter reported failure`; a direct call reports `jira transition does not allow the requested fields`. Jira can still reject an allowed request due to permissions or workflow rules.

If the workflow can tolerate partial completion, put the edit and transition in separate states and handle failure of the second state. The first edit may persist. The adapter does not split a combined update into two writes.

## Direct Jira operations

| Operation | Inputs | Outputs |
| --- | --- | --- |
| `tracker-jira.jql_search` | Required `jql`; optional positive `max_results` (default 50) | `issues`, `total` |
| `tracker-jira.link_issues` | `inward_key`, `outward_key`, `link_type` | `linked` (boolean) |

`jql_search` sends the supplied JQL expression to Jira. It paginates results up to `max_results`; `total` counts returned issues. `link_issues` creates a Jira issue link using the specified link type, such as `Blocks`. These operations bypass Tracker's canonical operation list, so call the adapter directly:

```yaml
name: search-jira-issues
version: "1.0.0"
states:
  initial: find
  find:
    type: operation
    operation: tracker-jira.jql_search
    inputs:
      jql: 'project = ENG AND status = "Open"'
      max_results: 10
    on_success: done
    on_failure: failed
  done:
    type: terminal
    status: success
  failed:
    type: terminal
    status: failure
```

Save this as `.awf/workflows/search-jira-issues.yaml`, then run `awf validate search-jira-issues` and `awf run search-jira-issues`. The result is available as `{{states.find.Response.issues}}` and `{{states.find.Response.total}}` in later states. Invalid inputs and rejected provider operations fail the state; direct adapter errors do not expose credentials or provider response bodies.
