---
title: "Project Structure"
source: "docs/development/project-structure.md"
aliases: ["/cli/docs/development/project-structure/"]
---


AWF follows a standard Go project layout aligned with hexagonal architecture.

## Directory Tree

```
awf/
├── .github/
│   └── workflows/
│       ├── ci.yaml              # Build, lint, test pipeline
│       ├── release.yaml         # Release automation
│       └── quality.yml          # Architecture lint enforcement
│
├── cmd/
│   └── awf/
│       └── main.go              # CLI entry point
│
├── internal/                    # Private application code
│   ├── domain/                  # Core business logic
│   │   ├── workflow/            # Workflow entities
│   │   │   ├── workflow.go      # Workflow struct
│   │   │   ├── state.go         # State types
│   │   │   ├── step.go          # Step execution
│   │   │   ├── context.go       # Execution context
│   │   │   ├── hooks.go         # Pre/post hooks
│   │   │   ├── template.go      # Workflow templates
│   │   │   └── validation.go    # Input validation
│   │   ├── operation/           # Operation interface and registry (F057)
│   │   │   ├── doc.go           # Package documentation
│   │   │   ├── operation.go     # Operation interface and sentinel errors
│   │   │   ├── validate.go      # ValidateInputs function
│   │   │   └── registry.go      # OperationRegistry (implements ports.OperationProvider)
│   │   └── ports/               # Port interfaces
│   │       ├── repository.go    # Workflow repository
│   │       ├── skill_repository.go # Skill repository (F096)
│   │       ├── store.go         # State store
│   │       ├── executor.go      # Command executor
│   │       └── logger.go        # Logger interface
│   │
│   ├── application/             # Application services
│   │   ├── workflow_service.go  # Workflow loading/validation
│   │   ├── execution_service.go # Workflow execution
│   │   ├── state_manager.go     # State persistence
│   │   └── template_service.go  # Template resolution
│   │
│   ├── infrastructure/          # External adapters (each with doc.go)
│   │   ├── agents/              # AI agent providers (Claude, Gemini, Codex)
│   │   ├── config/              # Configuration file loading
│   │   ├── diagram/             # Workflow diagram generation (DOT)
│   │   ├── errors/              # Error formatting adapters
│   │   ├── executor/            # Shell command executor
│   │   ├── expression/          # Expression evaluator adapter
│   │   ├── logger/              # Zap logger adapter
│   │   ├── pluginmgr/           # RPC plugin manager, composite provider
│   │   ├── repository/          # YAML workflow loaders
│   │   ├── skills/              # Filesystem skill repository (F096)
│   │   ├── store/               # SQLite history, JSON state store
│   │   ├── tokenizer/           # Token counting (ports.Tokenizer implementations)
│   │   └── xdg/                 # XDG directory discovery
│   │
│   └── interfaces/              # External interfaces
│       └── cli/                 # CLI commands (with doc.go)
│           ├── root.go          # Root command
│           ├── run.go           # run command
│           ├── execution_wiring.go  # Shared run, serve and resume setup
│           ├── schema.go        # Schema discovery
│           ├── catalog.go       # Step catalog
│           ├── migrate.go       # Migration preview and write
│           ├── validate.go      # validate command
│           ├── list.go          # list command
│           ├── status.go        # status command
│           ├── init.go          # init command
│           ├── resume.go        # resume command
│           ├── history.go       # history command
│           ├── version.go       # version command
│           └── ui/              # UI components (with doc.go)
│               ├── colors.go    # Color output
│               ├── output.go    # Output formatting
│               └── formatter.go # Field formatting
│
├── plugins/                     # Official operation provider source
│   ├── github/                  # Built-in GitHub operations
│   ├── http/                    # Built-in HTTP operation
│   ├── notify/                  # Built-in desktop and webhook notifications
│   ├── notifier/                # Separately installed RPC router and manifest
│   │   └── contract/            # Standard-library-only operation contract
│   ├── notifier-slack/          # Separately installed Slack RPC adapter
│   ├── notifier-discord/        # Separately installed Discord RPC adapter
│   ├── docker/                  # Docker operations and step types
│   ├── tracker/                 # Issue tracker router
│   ├── tracker-jira/            # Jira adapter
│   └── tracker-linear/          # Linear adapter
│
├── pkg/                         # Public packages
│   ├── expression/              # Expression evaluation utilities
│   ├── httpx/                   # HTTP client helpers (HTTPDoer, size-limited reads)
│   ├── interpolation/           # Template interpolation
│   │   ├── interpolate.go       # Variable substitution
│   │   ├── escape.go            # Shell escaping
│   │   └── interpolate_test.go
│   ├── output/                  # Output formatting utilities
│   ├── plugin/                  # Plugin SDK for plugin authors
│   │   └── sdk/                 # sdk.Serve(), BasePlugin, helpers
│   ├── registry/                # Shared registry transport (C070)
│   │   ├── version.go           # Semantic versioning
│   │   ├── github_client.go     # GitHub Releases API client
│   │   └── downloader.go        # Download, checksum, extraction
│   ├── retry/                   # Retry logic
│   │   ├── backoff.go           # Backoff strategies
│   │   └── backoff_test.go
│   ├── stringutil/              # String manipulation utilities
│   └── validation/              # Validation utilities
│       ├── input.go             # Input validation
│       └── input_test.go
│
├── tests/                       # Integration tests
│   ├── integration/             # End-to-end tests
│   │   ├── cli_test.go          # CLI integration tests
│   │   └── workflow_test.go     # Workflow execution tests
│   └── fixtures/                # Test fixtures
│       └── workflows/           # Test workflow files
│
├── docs/                        # Plugin and editor integration contracts
│   ├── plugin-authoring.md
│   ├── step-catalog.md
│   └── plugins/                 # Jira and Linear adapter guides
│
├── .awf/                        # AWF configuration (example)
│   ├── workflows/               # Workflow definitions
│   ├── templates/               # Workflow templates
│   ├── prompts/                 # Prompt templates
│   ├── scripts/                 # Script files
│   └── skills/                  # Agent skill definitions (SKILL.md per directory)
│
├── bin/                         # Built binaries (gitignored)
│
├── Makefile                     # Build commands
├── go.mod                       # Go module definition
├── go.sum                       # Dependency checksums
├── .golangci.yml                # Linter configuration (golangci-lint)
├── .go-arch-lint.yml            # Architecture constraint rules (go-arch-lint)
├── .awf.yaml                    # AWF configuration file
│
├── README.md                    # Project overview
├── CHANGELOG.md                 # Version history
├── CONTRIBUTING.md              # Contributing guide
├── SECURITY.md                  # Security policy
├── CODE_OF_CONDUCT.md           # Code of conduct
└── LICENSE                      # MIT License
```

The CLI repository no longer builds a standalone Hugo site. Edit the guides and architecture decisions in the shared portal under `content/cli/`. See [Previewing the CLI documentation locally](/cli/_index.md#previewing-the-cli-documentation-locally).

## Key Files

### Entry Point

**`cmd/awf/main.go`**

```go
package main

import (
    "github.com/awf-project/cli/internal/interfaces/cli"
)

func main() {
    cli.Execute()
}
```

### Package Documentation

Every major package includes a `doc.go` file providing package-level documentation accessible via `go doc`:

```bash
go doc ./internal/domain/workflow
go doc ./internal/infrastructure/agents
go doc ./internal/interfaces/cli
# ... and 18 other documented packages
```

**Documentation coverage**: 21 packages (100% of domain, application, infrastructure, and interface layers)

Each `doc.go` file includes:
- Package purpose and architecture role
- Key types with brief descriptions
- Port implementations (which domain interfaces are satisfied)
- Usage examples
- Links to related packages

See [Package Documentation Guide](/cli/reference/package-documentation.md) for details on discovering and maintaining package docs.

### Domain Entities

**`internal/domain/workflow/workflow.go`** - Core workflow struct

**`internal/domain/ports/`** - Interface definitions that adapters implement

### Application Services

**`internal/application/execution_service.go`** - Main execution engine

### Infrastructure Adapters

**`internal/infrastructure/repository/yaml_repository.go`** - YAML workflow loader

**`internal/infrastructure/store/json_store.go`** - JSON state persistence

**`internal/infrastructure/store/sqlite_history_store.go`** - SQLite execution history

**`internal/infrastructure/executor/shell.go`** - Shell command execution

### Official Plugin Source

**`plugins/github/`, `plugins/http/`, `plugins/notify/`** - Built into the AWF CLI and registered as in-process operation providers.

**`plugins/notifier/`** - Source and manifest for the separately installed Notifier plugin. Build it from the same source revision as the CLI; see [Notifier installation](/cli/plugins/notifier.md#install-and-authorize). The `contract/` subpackage uses only the Go standard library.

**`plugins/notifier-slack/`, `plugins/notifier-discord/`** - Separately installed provider adapters. Their `cmd/` packages contain the plugin entry points; each adapter handles provider-specific operations and HTTP calls. See the [Slack](/cli/plugins/notifier-slack.md) and [Discord](/cli/plugins/notifier-discord.md) guides.

**`plugins/docker/`** provides [Docker operations and custom step types](/cli/plugins/docker.md).

**`plugins/tracker/`** routes [issue operations](/cli/plugins/tracker.md) to separately installed adapters in [`plugins/tracker-jira/`](/cli/plugins/tracker-jira.md) and [`plugins/tracker-linear/`](/cli/plugins/tracker-linear.md).

### Public Packages

**`pkg/registry/`** - Shared transport layer for GitHub Releases (versioning, downloads, checksum verification). Used by the plugin system and workflow pack system.

**`pkg/interpolation/`** - Variable interpolation (safe to import externally)

## Naming Conventions

| Pattern | Location | Example |
|---------|----------|---------|
| `doc.go` | Every major package | `infrastructure/agents/doc.go` |
| `*_service.go` | Application layer | `workflow_service.go` |
| `*_test.go` | Same directory as tested file | `yaml_test.go` |
| Interfaces | `ports/` directory | `repository.go` |
| Adapters | Infrastructure subdirectories | `repository/yaml_repository.go` |

## Import Paths

```go
// Domain (no external imports)
import "github.com/awf-project/cli/internal/domain/workflow"
import "github.com/awf-project/cli/internal/domain/ports"

// Application (imports domain only)
import "github.com/awf-project/cli/internal/application"

// Infrastructure (imports domain ports)
import "github.com/awf-project/cli/internal/infrastructure/repository"

// Official in-process operation providers
import "github.com/awf-project/cli/plugins/http"

// CLI (imports application and infrastructure)
import "github.com/awf-project/cli/internal/interfaces/cli"

// Public packages (safe for external use)
import "github.com/awf-project/cli/pkg/interpolation"
```

## Build Artifacts

| Artifact | Location | Description |
|----------|----------|-------------|
| Binary | `bin/awf` | Compiled binary |
| Coverage | `coverage.html` | Test coverage report |
| State | `$XDG_DATA_HOME/awf/states/` or `~/.local/share/awf/states/` | Workflow state files |
| History | `$XDG_DATA_HOME/awf/history.db` or `~/.local/share/awf/history.db` | SQLite history database |

**Note:** Logs are written to stdout/stderr only. Use the root `--storage` flag to override the default state location.

## See Also

- [Architecture](/cli/development/architecture.md) - Hexagonal architecture details
- [Testing](/cli/development/testing.md) - Testing conventions
