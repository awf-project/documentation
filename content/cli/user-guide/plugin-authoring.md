---
title: "Plugin Authoring Metadata"
slug: "plugin-authoring"
---

Plugins can publish static forms for workflow editors in the optional top-level `authoring` field of `plugin.yaml`. This field is a literal JSON string; it does not change the plugin's execution contract. An older plugin without it can still run, but `awf schema catalog 1.2.0 --installed -f json` cannot offer its forms.

```yaml
authoring: |
  {"protocol":1,"workflow_versions":["1.2.0"],"capabilities":{"operations":[{"name":"echo","description":"Echo text","inputs":{"text":{"type":"string","required":true,"allow_expression":true}},"outputs":{"output":{"type":"string"}},"examples":[{"text":"Hello"}]}]}}
```

Declare only capabilities the plugin implements, and match operation or step names to its runtime methods. Keep secrets, resolved configuration, and environment values out of the descriptor; mark secret fields rather than supplying values. Plugin descriptions and examples are publisher-controlled text that editors should treat as untrusted. The SDK provides `sdk.ParseAuthoringMetadata` and `Forms(capability)` to validate the public descriptor. Keep `GetOperationSchema` for clients requesting live operation metadata.

The static inventory reports each provider's manifest name and version, enablement, status, metadata protocol, supported workflow versions, and capability forms. Forms are projected only for the requested schema version. `metadata_missing`, `metadata_invalid`, `unsupported_protocol`, `schema_incompatible`, disabled, incompatible, and unavailable providers should be shown with their diagnostics; retain existing YAML when a form is unavailable. Validators are configuration forms, not executable workflow states. For a live fallback, `--environment` starts enabled plugins and may return operation names or metadata, but legacy live step discovery does not supply a configuration form.

See [workflow schema discovery](/cli/user-guide/workflow-schemas.md#discover-schemas-and-authoring-metadata) for commands, [plugin management](/cli/user-guide/plugins.md), and the [workflow step syntax](/cli/user-guide/workflow-syntax.md#custom-step-type-state).
