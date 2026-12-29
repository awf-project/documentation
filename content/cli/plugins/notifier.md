---
title: "Notifier Plugin Reference"
source: "docs/plugins/notifier.md"
aliases: ["/cli/docs/plugins/notifier-plugin-reference/"]
---

The optional `notifier` plugin provides four workflow operations that delegate to an installed adapter plugin. The workflow names stay `notifier.send`, `notifier.update`, `notifier.react`, and `notifier.upload`; the plugin sends each call to the selected `<backend>.<operation>`. The adapter must advertise that operation, and the Notifier manifest must permit the exact target.

The built-in `notify.send` operation is separate and remains available. See [Notification Operations](/cli/user-guide/workflow-syntax.md#notification-operations) for its desktop and webhook backends.

## Install and authorize

Use an AWF CLI build that includes the standalone Notifier change. Versions 0.13.0 and 0.13.1 still bundle Notifier. The standalone plugin requires a later CLI build. Build the CLI and plugin from the same source revision. From the CLI source checkout, set the path to your AWF project and run:

```bash
project_dir=/absolute/path/to/your/awf-project
plugin_dir="${AWF_PLUGINS_PATH:-$project_dir/.awf/plugins}/notifier"
make build
awf_bin="$PWD/bin/awf"
mkdir -p "$plugin_dir"
go build -o "$plugin_dir/awf-plugin-notifier" ./plugins/notifier
cp plugins/notifier/plugin.yaml "$plugin_dir/plugin.yaml"
(cd "$project_dir" && "$awf_bin" plugin enable notifier)
```

If `AWF_PLUGINS_PATH` is set, install into its `notifier` subdirectory instead. Install and enable an adapter separately. The [Slack](/cli/plugins/notifier-slack.md) and [Discord](/cli/plugins/notifier-discord.md) adapters are available in the CLI source tree, but are not bundled into the Notifier binary.

The Notifier source manifest starts with an empty `delegation.allow` list. Edit the installed `plugin.yaml` to allow each adapter operation you intend to call. For an adapter with runtime ID `recording`:

```yaml
name: notifier
version: 1.0.0
awf_version: ">=0.13.0"
capabilities:
  - operations
  - delegation
delegation:
  allow:
    - recording.send
    - recording.update
    - recording.react
    - recording.upload
```

Only include operations the adapter advertises. Each allow entry grants one exact operation; changing `backend` in a workflow requires a matching entry for the new target. See [Calling Another Plugin Operation](/cli/user-guide/plugins.md#calling-another-plugin-operation) for the delegation contract.

For Slack, use backend `notifier-slack` and allow only the `notifier-slack.send`, `.update`, `.react`, or `.upload` targets your workflow calls. For Discord, use `notifier-discord` with the corresponding targets. Direct adapter operations such as `notifier-slack.thread_replies` and `notifier-discord.webhook` do not go through the router and need no router allow entry.

## Configure defaults and migrate

Earlier versions read `notifier.backend` and `notifier.default_channel` from `.awf/config.yaml`. The standalone plugin reads `backend` and `default_channel` from its plugin configuration at initialization. The old project keys may still parse, but they no longer supply Notifier defaults. Move their values to the `notifier` entry in the plugin state file. With default storage, this is `${XDG_DATA_HOME:-$HOME/.local/share}/awf/plugins/plugins.json`; with `--storage`, use `<storage>/plugins/plugins.json`. Merge the entry into any existing state:

```json
{
  "notifier": {
    "enabled": true,
    "config": {
      "backend": "recording",
      "default_channel": "alerts"
    }
  }
}
```

Configuration values must be strings. The plugin applies a default only when the corresponding workflow input is omitted; an explicit `backend` or `channel` takes precedence. Remove the old `notifier:` section from `.awf/config.yaml` after moving its values. Existing workflow YAML can keep its `notifier.*` operation names. The `notify.send` configuration is independent.

## Operation contract

| Operation | Required payload inputs | Outputs |
|-----------|-------------------------|---------|
| `notifier.send` | `text` | `message_id`, `channel` |
| `notifier.update` | `message_id`, `text` | `message_id` |
| `notifier.react` | `message_id`, `emoji` | `ok` |
| `notifier.upload` | `filename`, `content` | `file_id`, `permalink` |

Every operation also requires `backend` and `channel` unless the corresponding plugin default is configured. `send` accepts optional `rich` (object) and `thread_id` (string); `update` accepts `rich`; `upload` accepts `title` (string). The plugin forwards `rich` without translation. Adapter-specific translation belongs in the adapter.

`backend` must be a nonblank plugin runtime ID without dots and cannot be `notifier`. Explicit blank or non-string `backend` and `channel` values are invalid, even when defaults exist. At execution, the plugin also checks required strings and the type of `rich`. It removes `backend` from the delegated inputs and supplies the resolved `channel`.

The router declares `ok` as a boolean output and the other listed outputs as strings. It preserves successful results from other adapters. For `notifier-slack.upload`, it returns only `file_id` and `permalink`; call `notifier-slack.upload` directly for Slack's optional `name` and `title` metadata.

## Workflow example

With the `recording` adapter and defaults above, this workflow calls `recording.send` with channel `alerts`:

```yaml
name: notify-team
version: "1.0.0"
states:
  initial: notify_team
  notify_team:
    type: operation
    operation: notifier.send
    inputs:
      text: "Build completed"
    on_success: done
  done:
    type: terminal
    status: success
```

Save it as `.awf/workflows/notify-team.yaml`, then run `awf validate notify-team` and `awf run notify-team` after installing and configuring both plugins. An operation input such as `backend: webhook` selects `webhook.send` for that call only; authorize `webhook.send` in the Notifier manifest and install an adapter that provides it.

## Validation and failures

Normal `awf validate` uses the installed, enabled Notifier plugin's operation schema and its configured defaults. It checks required fields and statically known backend names. Interpolated backend values are checked when the operation executes. AWF checks target availability and manifest permission during delegation. With `--skip-plugins`, `notifier.*` operations are unknown because no built-in fallback schema exists.

The CLI accepts the `delegation-target` validation rule in plugin operation input schemas, which the Notifier uses for its `backend` input. Existing `url`, `email`, and `nonblank` schema rules remain valid.

If the plugin is missing or disabled, validation cannot resolve its operations. Missing, disabled, or unauthorized adapter operations fail at delegation; AWF does not choose another adapter. The Notifier preserves successful adapter results. For an unsuccessful adapter result, it reports `notification adapter operation failed` rather than forwarding adapter details; delegation failures use sanitized diagnostics.

Slack and Discord retry rate-limited requests up to two times after the first attempt. They wait for the provider's delay when it can be represented, including delays above 30 seconds; otherwise they use one- and two-second fallback waits when no valid delay is supplied. Cancellation interrupts a pending wait. An unrepresentable delay ends the request with an error.

For example, an absent target reports `plugin delegation target is unavailable`, a disabled target reports `plugin delegation target is disabled`, an unadvertised operation reports `plugin delegation operation is unknown`, and a missing allow entry reports `plugin delegation is denied`. These execution failures use the [plugin delegation error codes](/cli/reference/error-codes.md#plugin-operation-delegation). Validation of a missing `backend` reports `required field "backend" is missing or empty` before any adapter runs.

## Related documentation

- [Plugin configuration](/cli/user-guide/configuration.md#plugin-configuration)
- [CLI validation](/cli/user-guide/commands.md#awf-validate)
- [Plugin operation delegation](/cli/user-guide/plugins.md#calling-another-plugin-operation)
