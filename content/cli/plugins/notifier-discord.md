---
title: "Discord Notifier Adapter"
slug: "notifier-discord"
source: "plugins/notifier-discord/README.md"
---

The optional `notifier-discord` plugin implements the [Notifier](/cli/plugins/notifier.md) operations for Discord. Use `notifier.*` for portable bot workflows. Direct operations also provide webhook delivery and thread creation.

## Install and configure

Build the CLI, Notifier router, and adapter from the same source revision. From the CLI source checkout, set the path to your AWF project:

```bash
project_dir=/absolute/path/to/your/awf-project
plugin_dir="${AWF_PLUGINS_PATH:-$project_dir/.awf/plugins}/notifier-discord"
mkdir -p "$plugin_dir"
go build -o "$plugin_dir/awf-plugin-notifier-discord" ./plugins/notifier-discord/cmd
cp plugins/notifier-discord/plugin.yaml "$plugin_dir/plugin.yaml"
```

Install the [Notifier router](/cli/plugins/notifier.md#install-and-authorize) for portable calls. For direct calls, only this adapter is needed. Enable the adapter with `awf plugin enable notifier-discord` after installation. Merge its configuration into `${XDG_DATA_HOME:-$HOME/.local/share}/awf/plugins/plugins.json`, or `<storage>/plugins/plugins.json` when using `--storage`:

```json
{
  "notifier-discord": {
    "enabled": true,
    "config": {
      "bot_token": "REPLACE_WITH_BOT_TOKEN"
    }
  }
}
```

`bot_token` enables the bot operations. For webhook-only delivery, use `webhook_url` instead; both values may be configured. At least one must be a nonblank string. A webhook URL cannot authorize bot operations. Keep both credentials out of workflow files and source control.

## Portable workflow

In the installed Notifier manifest, allow `notifier-discord.send` under `delegation.allow`. Set the backend to `notifier-discord` and use a Discord channel ID:

```yaml
name: notify-team
version: "1.0.0"
states:
  initial: notify_team
  notify_team:
    type: operation
    operation: notifier.send
    inputs:
      backend: notifier-discord
      channel: "123456789012345678"
      text: "Build completed"
    on_success: done
  done:
    type: terminal
    status: success
```

Run `awf validate notify-team` and `awf run notify-team` after both plugins are enabled. Quote Discord IDs in YAML so they remain strings. The adapter uses Discord REST v10. `rich.embeds` accepts an array of embed objects, and `thread_id` on `send` targets that thread. The same backend implements `update`, `react`, and `upload`; authorize each target separately. An upload sends optional `title` in attachment metadata and returns `file_id` and `permalink`. Attachment URLs may expire, so retain `file_id` if you need to identify the file later.

## Direct operations

| Operation | Inputs | Result |
| --- | --- | --- |
| `notifier-discord.send` | `channel`, `text`; optional `thread_id`, `rich` | `message_id`, `channel` |
| `notifier-discord.update` | `channel`, `message_id`, `text`; optional `rich` | `message_id` |
| `notifier-discord.react` | `channel`, `message_id`, `emoji` | `ok` (boolean) |
| `notifier-discord.upload` | `channel`, `filename`, `content`; optional `title` | `file_id`, `permalink` |
| `notifier-discord.thread_create` | `channel`, `message_id`, `name` | `thread_id` |
| `notifier-discord.webhook` | `text`; optional `rich` | `message_id` |

For a webhook-only workflow, configure `webhook_url` and call `notifier-discord.webhook` directly:

```yaml
name: direct-discord
version: "1.0.0"
states:
  initial: invoke
  invoke:
    type: operation
    operation: notifier-discord.webhook
    inputs:
      text: "Build completed"
    on_success: done
  done:
    type: terminal
    status: success
```

The webhook request uses `wait=true` and returns `message_id`. It does not send the bot token. Optional `rich.embeds` must be an array of objects. `thread_create` uses the bot token and creates a thread from the specified message.

## Rate limits and failures

The adapter retries HTTP 429 up to twice. It reads `retry_after` from the response body, then `Retry-After` or `X-RateLimit-Reset-After` headers. A missing or invalid delay uses one- and two-second fallback waits; an unrepresentable positive delay ends the request. Cancellation interrupts a pending wait. Portable calls return a generic adapter failure; direct calls report adapter errors.
