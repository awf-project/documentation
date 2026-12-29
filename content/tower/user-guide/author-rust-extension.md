---
title: "Author a Rust Extension"
slug: "author-rust-extension"
description: "Build a native Tower sidecar using the Rust extension SDK."
---

The `extension_sdk` crate lets a Rust extension implement tools and lifecycle hooks without writing a
JSON-RPC loop. This guide follows the repository's `extensions/hello` example. The SDK and example
are part of the Tower Cargo workspace. The seven bundled extensions also use this public SDK and
the shared `extension_protocol` types.
For the full manifest and sidecar contracts, see the [extension reference](/tower/reference/extensions.md).

## Declare the extension

Put `extension.toml` beside your crate's `src/` directory. The host reads this file before starting
the sidecar, including when activation is `lazy`. The plugin embeds these same bytes for runtime
initialization, so there is one source for each tool's name, description, and input schema.

```toml
name       = "hello"
version    = "0.1.0"
protocol_version = 1
command    = ["hello_extension"]
activation = "lazy"

[[tools]]
name        = "greet"
description = "Return a greeting string. Minimal hello-world example for the extension system."
schema_json = '{"type":"object","properties":{"name":{"type":"string","description":"Name to greet (optional, defaults to World)"}}}'
```

Each tool needs a non-empty name and description and a `schema_json` value that parses to a JSON
object. Tool names must be unique within the manifest. Invalid declarations are rejected during
discovery, before a lazy sidecar starts. An extension that subscribes to workspace events must use
`activation = "eager"` and declare the methods under `[events] subscribe`.

`version` is the package's SemVer version. The separate, top level integer `protocol_version`
declares the wire contract; the current value is `1`. A new package needs it to pass
`tower extension check`. Older installed manifests can still be discovered without it.

## Implement the plugin

Add the workspace SDK dependency to the extension's `Cargo.toml`. This path matches
`extensions/hello`; adjust it if your crate is elsewhere.

```toml
[dependencies]
extension_sdk = { path = "../../crates/extension_sdk" }
```

In `src/lib.rs`, implement `Plugin`. `tool_bindings` lists the manifest tools for which the plugin
provides behavior. The SDK rejects unknown, duplicate, or missing bindings before initialization
succeeds. The `name` passed to `invoke_tool` identifies the requested binding when there are several.

```rust
use extension_sdk::{HostContext, Plugin, PluginError, ProtocolError, Value};

#[derive(Default)]
pub struct HelloPlugin;

impl Plugin for HelloPlugin {
    fn manifest_toml(&self) -> &'static str {
        include_str!("../extension.toml")
    }

    fn tool_bindings(&self) -> &'static [&'static str] {
        &["greet"]
    }

    fn invoke_tool(
        &mut self,
        _name: &str,
        params: Value,
        _host: &mut dyn HostContext,
    ) -> Result<Value, PluginError> {
        let Value::Object(fields) = params else {
            return Err(invalid_params());
        };
        if fields.keys().any(|field| field != "name") {
            return Err(invalid_params());
        }
        let name = match fields.get("name") {
            Some(Value::String(name)) => name.as_str(),
            Some(_) => return Err(invalid_params()),
            None => "World",
        };
        Ok(Value::String(format!("Hello, {name}!")))
    }
}

fn invalid_params() -> PluginError {
    PluginError::Protocol {
        error: ProtocolError {
            code: -32_602,
            message: "Invalid params".to_owned(),
            data: None,
        },
    }
}
```

`initialize`, `deliver_event`, and `shutdown` are optional `Plugin` hooks. Override them to prepare
state, handle subscribed events, or release resources. Each hook receives `&mut dyn HostContext`;
`host.read_file(path)` makes a typed workspace read when `read_file` is declared in
`[capabilities] required`. The SDK also exposes typed methods for listing files, index get/put,
format requests, structured edits, logging, resource-update notifications, and bounded agent-memory
storage operations. Declare the matching capability in the manifest; the host rejects undeclared
calls. A file read during `initialize` finishes before the SDK acknowledges initialization. While
any HostCall awaits its reply, the SDK preserves inbound host requests and replays them in arrival
order afterward. For background resource updates, obtain the cloneable `notification_sink()` from
`HostContext`; it can only send `notify_resource_updated` and does not provide general HostCalls.

## Run and install it

In `src/main.rs`, start the plugin through the SDK. Keep stdout reserved for protocol frames.

```rust
use hello_extension::HelloPlugin;

fn main() {
    if extension_sdk::run(HelloPlugin).is_err() {
        eprintln!("hello extension failed");
        std::process::exit(1);
    }
}
```

From the Tower checkout, build the binary and copy it together with its manifest into one of the
[extension search paths](/tower/reference/extensions.md#search-path-highest-precedence-first).
For a workspace-local installation, set `workspace_dir` to the absolute path of the workspace you
want Tower to index:

```bash
cargo build -p hello_extension --bin hello_extension
cargo build -p core_engine --bin tower
workspace_dir=/absolute/path/to/workspace
mkdir -p "$workspace_dir/.tower/extensions/hello"
cp target/debug/hello_extension "$workspace_dir/.tower/extensions/hello/"
# The checked-in hello manifest predates strict package checking. Add the
# top level protocol version when copying it into a package.
awk '/^version / { print; print "protocol_version = 1"; next } { print }' \
  extensions/hello/extension.toml > "$workspace_dir/.tower/extensions/hello/extension.toml"
target/debug/tower extension check "$workspace_dir/.tower/extensions/hello"
```

The installed directory contains:

```text
<workspace>/.tower/extensions/hello/
├── extension.toml
└── hello_extension
```

Restart the Tower daemon to rediscover the manifest. `tools/list` then exposes
`tower_hello_greet`. Because `hello` is lazy, Tower starts its process on the first invocation;
calling it with `{"name":"Tower"}` returns `"Hello, Tower!"`, and omitting `name` returns
`"Hello, World!"`.

`extension check` validates the manifest, supported protocol version, capabilities, and contained
executable without starting the sidecar or daemon. Run it against the assembled directory, with
the manifest and executable together, rather than the unbuilt source directory.

The SDK reports unknown tools and invalid parameters as JSON-RPC errors without terminating its
loop. It also handles protocol shutdown and exits after acknowledging it. Existing native sidecars
that implement the [wire protocol](/tower/reference/extensions.md#wire-protocol) continue to work.
