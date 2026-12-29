---
title: "Validate Bundled Extension Packages"
slug: "release-extension-validation"
description: "Build a Tower release archive and check every bundled extension from its extracted contents."
---

Tower's release archive contains the `tower` executable and the bundled extension packages under
`extensions/<name>/`. The root `Makefile` variable `EXTENSIONS` selects the packages: currently
`ast`, `debug`, `fmt`, `lint`, `lsp`, `semantic_context`, and `agent_memory`. Each package contains its
original `extension.toml` and a compiled, executable `<name>_extension` beside it.

## Build and validate an archive

From the Tower source checkout, run `make dist`. It builds the release binaries, creates a tarball,
extracts that tarball into a temporary directory, and runs the archive's own `tower extension check`
against every selected package before writing the checksum. The same target is used for development
and stable releases.

```sh
make dist VERSION=local
```

To inspect or repeat the check against the produced archive, run:

```sh
archive="dist/tower-local-$(rustc -vV | sed -n 's/^host: //p').tar.gz"
check_root=$(mktemp -d)
trap 'rm -rf "$check_root"' EXIT
tar -xzf "$archive" -C "$check_root"
extensions=$(awk '$1 == "EXTENSIONS" && $2 == "?=" { $1 = $2 = ""; sub(/^[[:space:]]+/, ""); print; exit }' Makefile)
scripts/verify_release_extensions.sh "$check_root" $extensions
```

The verifier uses only `"$check_root/tower"` and packages under
`"$check_root/extensions/"`. `extension check` is static: it validates the manifest, supported
protocol version, declared capabilities, and contained executable without starting a sidecar or
daemon. An installed Tower binary or unbuilt source directory is not a substitute for the extracted
archive.

## Diagnose a failed check

The verifier exits at the first failed selected package and names that extension. It reports a
missing package directory, missing `extension.toml`, missing or non-executable
`<name>_extension`, or a failed static check. To see the detailed package error, run the archived
checker directly:

```sh
"$check_root/tower" extension check "$check_root/extensions/ast"
```

The package manifest needs a top level integer `protocol_version = 1` alongside its separate SemVer
`version` field. Missing, non-integer, zero, or unsupported protocol versions fail static checking.
An extra package directory does not affect the selected set; a new name added to `EXTENSIONS` must
be present and valid in the archive.

See the [extension reference](/tower/reference/extensions.md) for the
manifest contract and [Author a Rust extension](/tower/user-guide/author-rust-extension.md) for a
package assembly example.
