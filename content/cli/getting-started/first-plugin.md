---
title: "Build Your First Plugin"
source: "docs/getting-started/first-plugin.md"
aliases: ["/cli/docs/getting-started/build-your-first-plugin/"]
---

This tutorial walks through the F111 plugin developer kit flow:

1. Scaffold a new plugin repository with `awf plugin init`
2. Run the generated tests
3. Install the plugin locally
4. Enable it in AWF
5. Run the generated demo workflow

The main path uses the default `operation` scaffold. A second example below covers the `canonical-port` scaffold.

## Before You Start

You need:

- AWF installed and available on your `PATH`
- Go installed (the `canonical-port` scaffold declares Go 1.26.10 in its generated `go.mod`)
- `make` installed

Check your environment:

```bash
awf --version
go version
make --version
```

## 1. Scaffold the Plugin Repository

Create a new plugin distribution named `awf-plugin-example`:

```bash
awf plugin init awf-plugin-example --kind operation
cd awf-plugin-example
```

The generated repository includes:

- `main.go` - plugin entry point and example operation
- `main_test.go` - operation and manifest validation tests
- `plugin.yaml` - runtime manifest consumed by AWF
- `Makefile` - local development, packaging, and checksum targets
- `examples/demo.yaml` - runnable example workflow
- `.github/workflows/release.yml` - GitHub Releases packaging workflow
- `README.md` - generated authoring reference for the scaffold

## 2. Understand the Two Names

F111 distinguishes the installable distribution name from the runtime plugin id:

- Distribution name: `awf-plugin-example`
- Runtime plugin id: `example`

You install and enable the distribution, but workflows call the runtime operation name:

```yaml
operation: example.echo
```

The runtime id lives in `plugin.yaml` as the manifest `name`.

## 3. Run the Generated Checks

Run the generated test and build loop:

```bash
make test
make build
```

Optional local quality checks:

```bash
make lint
```

## 4. Install and Enable the Plugin Locally

Copy the generated binary and manifest into your local AWF plugin directory:

```bash
make install-local
awf plugin enable awf-plugin-example
```

Verify that AWF can see the generated operation:

```bash
awf plugin list --operations
```

You should see an `example.echo` operation owned by the `example` plugin.

## 5. Run the Demo Workflow

Execute the generated workflow:

```bash
awf run examples/demo.yaml
```

The demo calls `example.echo` and should complete successfully.

## 6. Package the Plugin for Releases

Build an installer-compatible archive and checksum file:

```bash
make package
make checksums
```

The generated GitHub Actions workflow publishes release assets using the naming convention AWF expects for `awf plugin install owner/repo[@version]`.

## Try the Canonical Port Scaffold

Generate a portable notification operation with an offline mock. Choose an unused name. The generated `make install-local` writes to `$HOME/.local/share/awf/plugins/alerts/` and replaces any binary and manifest with the same names. If you set `AWF_PLUGINS_PATH` or use another data directory, make sure AWF can discover the installed plugin.

```bash
awf plugin init awf-plugin-alerts --kind canonical-port
cd awf-plugin-alerts
make test
make build
make install-local
awf plugin enable awf-plugin-alerts
awf plugin list --operations
awf run examples/demo.yaml
```

The manifest's runtime ID is `alerts`. The SDK and manifest declare the local operation `send`; AWF lists and runs it as `alerts.send`. The demo sends `channel: general` and `text: Hello from AWF`. The mock returns `message_id: mock-message-id` and `channel: general`.

`send` requires non-empty string `channel` and `text` inputs. Optional `rich` must be an object with at most 32 top-level properties. The generated mock accepts plain text only: supplying `rich`, even an empty object, fails with guidance to implement rich content in an adapter or omit it. Input validation happens before the adapter call. An adapter failure, missing adapter, or empty `message_id` or `channel` output returns the sanitized `notification adapter failed` operation error without partial result data. Implement `NotifierAdapter.Send` and inject it with `NewCanonicalPortPlugin(adapter)` to connect a backend; the scaffold does not select one automatically.

Existing `awf plugin init <name>` commands still generate the `operation` scaffold. The `canonical-port` kind is opt-in. The generated port is distinct from the optional [Notifier plugin](/cli/plugins/notifier.md), which delegates `notifier.*` operations to installed adapters.

## Next Steps

- Read [Plugins](/cli/user-guide/plugins.md) for manifest fields, SDK APIs, packaging rules, and advanced authoring topics.
- Read [CLI Commands](/cli/user-guide/commands.md#awf-plugin-init) for the exact `awf plugin init` flags.
- Read the generated `README.md` in your scaffolded repository for the command sequence and release workflow that ships with the template.
