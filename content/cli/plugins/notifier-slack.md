---
title: "Slack Notifier Adapter"
slug: "notifier-slack"
source: "plugins/notifier-slack/README.md"
---

The optional `notifier-slack` plugin implements the [Notifier](/cli/plugins/notifier.md) operations for Slack. Use `notifier.*` for portable workflows. Call `notifier-slack.*` directly for Slack-specific operations or upload metadata.

## Install and configure

Build the CLI, Notifier router, and adapter from the same source revision. From the CLI source checkout, set the path to your AWF project:

```bash
project_dir=/absolute/path/to/your/awf-project
plugin_dir="${AWF_PLUGINS_PATH:-$project_dir/.awf/plugins}/notifier-slack"
mkdir -p "$plugin_dir"
go build -o "$plugin_dir/awf-plugin-notifier-slack" ./plugins/notifier-slack/cmd
cp plugins/notifier-slack/plugin.yaml "$plugin_dir/plugin.yaml"
```

Install the [Notifier router](/cli/plugins/notifier.md#install-and-authorize) for portable calls. For direct calls, only this adapter is needed. Enable the adapter in the project with `awf plugin enable notifier-slack` after installation. Merge its configuration into `${XDG_DATA_HOME:-$HOME/.local/share}/awf/plugins/plugins.json`, or `<storage>/plugins/plugins.json` when using `--storage`:

```json
{
  "notifier-slack": {
    "enabled": true,
    "config": {
      "token": "REPLACE_WITH_BOT_OAUTH_TOKEN",
      "default_channel": "C01234567"
    }
  }
}
```

`token` must be a nonblank Slack bot OAuth token. `default_channel` is optional for direct adapter calls. A portable `notifier.*` call still needs its own `channel` input or a default in the router's configuration. Keep the token out of workflow files and source control. The bot needs access to the target channel. Uploads require `files:write`; retrieving a missing permalink via `files.info` also requires `files:read`.

## Portable workflow

In the installed Notifier manifest, allow `notifier-slack.send` under `delegation.allow`. Set the backend to `notifier-slack` and use a Slack channel ID:

```yaml
name: notify-team
version: "1.0.0"
states:
  initial: notify_team
  notify_team:
    type: operation
    operation: notifier.send
    inputs:
      backend: notifier-slack
      channel: "C01234567"
      text: "Build completed"
    on_success: done
  done:
    type: terminal
    status: success
```

Run `awf validate notify-team` and `awf run notify-team` after both plugins are enabled. The adapter returns the Slack message timestamp as `message_id`. `thread_id` on `send` replies in a thread; `rich.blocks` accepts Slack Block Kit blocks. Message text is truncated to 4,000 Unicode code points. The same backend also implements `update`, `react`, and `upload`; authorize each target separately in the router. A portable upload returns `file_id` and `permalink`.

## Direct operations

| Operation | Inputs | Result |
| --- | --- | --- |
| `notifier-slack.send` | `channel`, `text`; optional `thread_id`, `rich` | `message_id`, `channel` |
| `notifier-slack.update` | `channel`, `message_id`, `text`; optional `rich` | `message_id` |
| `notifier-slack.react` | `channel`, `message_id`, `emoji` | `ok` (boolean) |
| `notifier-slack.upload` | `channel`, `filename`, `content`; optional `title`, `initial_comment`, `thread_id` | `file_id`, `permalink`; optional `name`, `title` |
| `notifier-slack.thread_replies` | `channel`, `thread_id` | `replies` (array) |

For `thread_replies`, use the parent message timestamp as `thread_id`. The adapter requests up to 200 messages per page, follows Slack cursors, and excludes the parent from `replies`. Each reply has `message_id`, `thread_id`, `text`, and `user`. It fails without a partial result if a response exceeds 1 MiB, the combined message and pagination JSON exceeds 4 MiB, pagination exceeds 100 pages, or Slack indicates more results without a usable cursor. Give the bot the history permission appropriate to the conversation type.

For a direct upload, `content` is a string whose bytes become the file. The adapter obtains an upload URL, transfers the bytes without the bot token, and completes the upload. Slack's returned `name` and `title` take precedence over submitted values. If completion omits a permalink, the adapter requests `files.info`. A failed lookup can occur after Slack has published the file; check the channel or thread before retrying to avoid a duplicate.

## Rate limits and failures

The adapter retries HTTP 429 and Slack `ratelimited` responses up to twice. It uses `Retry-After` when valid, including delays above 30 seconds; without a valid hint, it waits one second and then two seconds. An unrepresentable delay ends the request, and cancellation interrupts a pending wait. A rate-limited binary upload is not finalized before the transfer succeeds. Portable calls return a generic adapter failure; direct calls report adapter errors.
