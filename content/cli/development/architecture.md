---
title: "Architecture"
description: "Explore AWF's hexagonal architecture, domain ports, application services, and infrastructure adapters, with strict dependency inversion across layers."
source: "docs/development/architecture.md"
aliases: ["/cli/docs/development/architecture/"]
---


AWF follows Hexagonal (Ports and Adapters) / Clean Architecture with strict dependency inversion.

Workflow schema discovery and migration follow these layers. `internal/domain/schema/` owns schema references, compatibility epochs (`1.0.0` through `1.2.0`), diagnostics, and ordered migration rules. `internal/domain/ports/schema.go` defines catalog, interpreter, raw repository, plugin metadata, and migration interfaces. `internal/application/schema_service.go` resolves a declared or inferred source, validates with the selected artifact, plans and previews edits, and checks the target before saving. Repository adapters load frozen historical JSON artifacts, generate the current artifact from YAML types and built-in operations, and preserve raw YAML while comparing source revisions for writes. The CLI exposes these services through `awf schema` and `awf migrate`; the catalog and static plugin inventory support editors. See [workflow schemas and migration](/cli/user-guide/workflow-schemas.md).

## Overview

```
┌─────────────────────────────────────────────────────────────┐
│                     INTERFACES LAYER                        │
│      CLI (current)  │  API   │  ACP  │  TUI                 │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────┴─────────────────────────────────┐
│                   APPLICATION LAYER                         │
│                    WorkflowFacade                           │
│   WorkflowService │ ExecutionService │ HistoryService       │
│                 Resolver │ InputBridge                      │
│   PluginService │ StateManager │ TemplateService            │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────┴─────────────────────────────────┐
│                      DOMAIN LAYER                           │
│   Workflow │ Step │ Plugin │ Operation │ Ports (Interfaces) │
│                  Recorder (Transcript)                      │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────┴─────────────────────────────────┐
│                  INFRASTRUCTURE LAYER                       │
│ YAMLRepository │ JSONStateStore │ AgentProviders │ Agents   │
│ MCP │ Transcript Record │ Plugin Manager                     │
└─────────────────────────────────────────────────────────────┘
        Built-in providers: plugins/github, plugins/http, plugins/notify
        External Notifier source: plugins/notifier
```

## Dependency Rule

**Domain layer depends on nothing. All other layers depend inward toward domain.**

```
Interfaces → Application → Domain ← Infrastructure
```

- Domain defines interfaces (Ports)
- Infrastructure implements those interfaces (Adapters)
- Application orchestrates domain logic
- Interfaces handle external communication

## Layers

### Domain Layer

The core business logic. No external dependencies.

**Location:** `internal/domain/`

**Components:**
- `workflow/` - Workflow, Step, State, Context entities
- `pluginmodel/` - Plugin manifest, operation schema, state entities
- `operation/` - Operation interface, OperationRegistry, input validation (ValidateInputs)
- `ports/` - Repository, StateStore, Executor, PluginManager, OperationProvider interfaces

**Key Entities:**
```go
type Workflow struct {
    ID          string
    Name        string
    Version     string
    Description string
    Inputs      []InputDef
    States      map[string]State
    Initial     string
}

type State interface {
    GetName() string
    GetType() StateType
}

type ExecutionContext struct {
    WorkflowID string
    Inputs     map[string]interface{}
    States     map[string]StateResult
}
```

**Operation Interface and Registry (F057):**
```go
// Operation defines the contract for executable operations.
type Operation interface {
    Name() string
    Execute(ctx context.Context, inputs map[string]any) (*plugin.OperationResult, error)
    Schema() *plugin.OperationSchema
}

// OperationRegistry manages operation lifecycle with thread-safe access.
// Implements ports.OperationProvider for seamless ExecutionService integration.
type OperationRegistry struct {
    operations map[string]Operation
    mu         sync.RWMutex
}
```

The `Operation` interface is distinct from `OperationProvider`: an `Operation` is a single executable operation (e.g., `http.get`), while `OperationProvider` manages a collection. The registry bridges the two by implementing `OperationProvider` using registered `Operation` instances.

`ValidateInputs(schema, inputs)` is a standalone function that checks required fields, type correctness (`string`, `integer`, `boolean`, `array`, `object`), and applies defaults for optional inputs. It handles JSON float64→int coercion.

**Ports (Interfaces):**
```go
type Repository interface {
    Load(name string) (*Workflow, error)
    List() ([]WorkflowInfo, error)
}

type StateStore interface {
    Save(ctx *ExecutionContext) error
    Load(id string) (*ExecutionContext, error)
    Delete(id string) error
}

type Executor interface {
    Execute(ctx context.Context, cmd Command) (Result, error)
}

type PluginManager interface {
    // Discover finds plugins in the plugins directory.
    Discover(ctx context.Context) ([]*plugin.PluginInfo, error)
    // Load loads a plugin by name.
    Load(ctx context.Context, name string) error
    // Init initializes a loaded plugin.
    Init(ctx context.Context, name string, config map[string]any) error
    // Shutdown stops a running plugin.
    Shutdown(ctx context.Context, name string) error
    // ShutdownAll stops all running plugins.
    ShutdownAll(ctx context.Context) error
    // Get returns plugin info by name.
    Get(name string) (*plugin.PluginInfo, bool)
    // List returns all known plugins.
    List() []*plugin.PluginInfo
}

// Interactive mode ports follow ISP with focused interfaces:
type StepPresenter interface {
    ShowHeader(workflowName string)
    ShowStepDetails(info *workflow.InteractiveStepInfo)
    ShowExecuting(stepName string)
    ShowStepResult(state *workflow.StepState, nextStep string)
}

type StatusPresenter interface {
    ShowAborted()
    ShowSkipped(stepName string, nextStep string)
    ShowCompleted(status workflow.ExecutionStatus)
    ShowError(err error)
}

type UserInteraction interface {
    PromptAction(hasRetry bool) (workflow.InteractiveAction, error)
    EditInput(name string, current any) (any, error)
    ShowContext(ctx *workflow.RuntimeContext)
}

// Composite for backward compatibility (io.ReadWriter pattern):
type InteractivePrompt interface {
    StepPresenter
    StatusPresenter
    UserInteraction
}

// EventPublisher delivers domain events to subscribed plugins (F090).
type EventPublisher interface {
    Publish(ctx context.Context, event *pluginmodel.DomainEvent) error
    Close() error
}
```

### Application Layer

Orchestrates use cases using domain entities and ports.

**Location:** `internal/application/`

**Core Services:**
- `WorkflowService` - Workflow loading, validation, listing
- `ExecutionService` - Workflow execution engine
- `HistoryService` - Execution history and resumable workflow management
- `StateManager` - State persistence management
- `TemplateService` - Template loading and resolution
- `PluginService` - Plugin lifecycle orchestration
- `PluginOperationDelegator` - Wraps the active operation provider with host-owned scope, authorization, availability, and cycle checks for plugin-to-plugin calls

`ExecutionService` allocates and persists each history attempt before projecting its workflow ID, attempt ID, and immediate resume parent ID into audit events, plugin event metadata, and execution spans. Nested workflows inherit the caller's trace but allocate their own attempt correlation. The CLI's resume setup injects the configured tracer into `ExecutionSetup` and flushes it after execution, plugin, audit, and transcript cleanup.

The execution service sets root span workflow identity, outcome, and recognized catalog failure codes without attaching the audit user or error text. An unhandled non-zero command result receives the catalog code `EXECUTION.COMMAND.FAILED`; plain and unknown errors remain unclassified. CLI `run` and `resume` resolve `--otel-profile` over the current project `telemetry.profile` before creating a tracer. The profile is not stored in execution state. The OTLP adapter's `minimal` exporter filters spans and typed attributes at export, normalizes resource and instrumentation scope, and drops events, links, and status descriptions. A tracer initialization error replaces the tracer with a no-op implementation while execution continues. See [minimal profile export](/cli/user-guide/tracing.md#minimal-profile-export).

Attempt correlation also carries the persisted workflow attempt number. `ExecutionService` projects it as `workflow_attempt` to execution spans (integer) and plugin event metadata (decimal string); audit events keep their existing schema. For a command step, `executeStepCommand` creates one opaque step occurrence ID and routes both single attempts and retries through `executeCommandAttempt`. That helper starts a separate `shell.execute` span per invocation and adds the occurrence ID, one-based `attempt_ordinal`, a result exit code when present, and an executor error when returned. The retry loop waits before publishing `step.retrying`, so cancellation during backoff cannot announce a command that never starts. Each retry event carries the same occurrence ID and the completed attempt's one-based `retry_ordinal`. The ID is scoped to the step execution, not shared across concurrent workflows.

The project configuration loader accepts an optional opaque `project_reference`. CLI, HTTP, ACP, and TUI setup pass it to the application layer, which captures it in each new `ExecutionContext` and its persisted snapshot. Resume uses that saved value rather than the current configuration; legacy snapshots stay unset. The application projects non-empty references into audit events, plugin event metadata, and tracing attributes, including nested executions and isolated plugin RPC spans. The reference does not enter workflow inputs, agent options, validation, or authorization. See [project configuration](/cli/user-guide/configuration.md#project-reference-for-telemetry).

**Unified Execution Port (F107):**
- `WorkflowFacade` - Unified entry point across all interfaces (CLI, HTTP API, ACP, TUI)
  - **Async methods:** `Run(ctx, RunRequest) RunSession`, `Resume(ctx, id) RunSession` — return `RunSession` for streaming event consumption
  - **Sync methods:** `List()`, `Validate(name)`, `Status(id)`, `History(filter)` — for querying workflows and execution state
  - **RunSession:** Bidirectional session with `Events()` channel for real-time execution events, `Respond(InputResponse)` for mid-execution input collection, `Err()` for terminal error, and idempotent `Close()`
  - **Event Projection:** Maps canonical `transcript.ExchangeEvent` (from F106 Recorder) to provider-agnostic `facade.Event` with `EventKind` enum; reuses F106's `Seq` for coherent SSE replay-from-Seq
  - **Canonical Resolver:** Single `Resolver` consolidating three divergent implementations (`pack_resolver.go`, `resolvePackWorkflow`, `SplitCallWorkflowName`); handles pack/workflow parsing, manifest validation, and load via `PackDiscoverer` or `Repository`
  - **Error Mapping:** Single exhaustive `StructuredError → ErrorCode` table with pure per-interface translators (`exitCode`, `httpStatus`, `rpcCode`)
  - **Input Bridge:** Bidirectional `UserInputReader` synthesizing `EventInputRequired` and accepting `Respond()` to unify interactive input collection across all interfaces
  - **Session Registry:** In-process `map[ID]*RunSession` for HTTP/cloud consumers and `Drain(sess)` helper for CLI synchronous use

**Key Responsibilities:**
- Coordinate domain operations
- Handle transactions/rollbacks
- Implement use case logic
- No direct infrastructure access (only through ports)
- F107 adapter composes services via delegation (no business logic rewrite)

### Infrastructure Layer

Implements domain ports with concrete technologies.

**Location:** `internal/infrastructure/`

**Adapters:**
- `agents/` - AI agent providers (Claude, Gemini, Codex, GitHub Copilot, Mistral Vibe, OpenCode, pi, OpenAI-Compatible) implementing `AgentProvider`; CLI-based providers delegate to a shared `baseCLIProvider` with per-provider hooks (arg building, session ID extraction, output transformation, option validation). pi also implements `AgentPreflighter` for `pi auth check --json`; its hooks parse JSONL output, extract the leading session ID and sum usage across assistant messages. It has no MCP proxy injector and rejects enabled `mcp_proxy` configuration.
- `config/` - Configuration file loading
- `diagram/` - Workflow diagram generation (DOT/Graphviz)
- `errors/` - Error formatting adapters implementing `ErrorFormatter`
- `executor/` - Shell executor implementing `Executor`
- `expression/` - Expression evaluator implementing `ExpressionEvaluator` and `ExpressionValidator`
- `logger/` - Zap logger implementation (console, JSON, multi-logger, secret masking)
- `otel/` - Tracer factory that validates the selected profile, resolves endpoint and service name from caller settings and standard OpenTelemetry environment variables, and normalizes a terminal collector root slash. The provider constructs a scheme-aware OTLP gRPC endpoint from the resolved configuration, preserving its HTTP plaintext or HTTPS TLS choice without letting exporter endpoint environment variables change it. With no endpoint the factory returns a no-op tracer; the opt-in minimal profile projects a restricted span shape at export
- `mcp/` - MCP server adapter wrapping the official `github.com/modelcontextprotocol/go-sdk` with provider registration, deduplication, and stdio transport; exposes `RegisterProvider(ports.ToolProvider)` and `ServeStdio(ctx)` (F104)
- `pluginmgr/` - Plugin lifecycle (manifest, state, gRPC connections); delegates transport to `pkg/registry/`
- `repository/` - YAML file loader implementing `Repository`
- `store/` - JSON state store implementing `StateStore`, SQLite history storage
- `tokenizer/` - Token counting implementations (`ApproximationTokenizer`, `TiktokenTokenizer`) implementing `ports.Tokenizer`; injected into `baseCLIProvider` for unified token counting across all CLI agent providers
- `xdg/` - XDG directory discovery

**Official plugin source (`plugins/`):** `github/`, `http/`, and `notify/` implement the in-process `OperationProvider` interface. `ExecutionSetup` composes them with the external plugin provider according to the enabled plugin state; their source location does not make them separately installed RPC plugins. `notifier/` contains the separately installed Notifier binary, manifest, and standard-library-only `contract/` package. Its operations reach adapters through host delegation. `notifier-slack/` and `notifier-discord/` are separately installed RPC adapters. Each owns its provider requests, response translation, and rate-limit retries; the Notifier router selects the target and preserves the portable result shape for Slack uploads.

**Agent working directory:** `ExecutionService` resolves a single-turn agent step's `dir` and places it in the domain `working_dir` option; `ConversationManager` applies the same rule for conversation steps. The step value takes precedence over an existing option value. The shared `baseCLIProvider` passes it to `ExecCLIExecutor`, which sets the child process directory. With no directory set, the child inherits AWF's process directory. OpenCode's MCP injector also writes its workspace configuration in the selected directory when the proxy is enabled. Provider preflight remains in AWF's process directory; the workflow's `requires.agent_plugins` check also runs there before step interpolation.

**Agent option resolution and OpenCode permissions:** `ExecutionService` and `ConversationManager` use the same recursive option resolver before calling a provider, so templates inside option maps and lists resolve in both single-turn and conversation steps without changing the step definition. The OpenCode adapter validates its options, then serializes ordered permission rules into `OPENCODE_CONFIG_CONTENT` for both the global and selected agent permission blocks. It retains unrelated inline configuration and starts `opencode run --standalone` for a step with permissions. `ExecCLIExecutor` sets the child `PWD` to the resolved working directory when it constructs an environment with these overrides, so OpenCode sees the same directory as the process.

**Session ID interpolation:** `buildInterpolationContext` copies each execution step state's `Conversation.SessionID` into `interpolation.StepStateData.SessionID`, using an empty string when `Conversation` is nil. The interactive executor's failure path also copies the ID into its interpolation context. Both workflow and interpolation state-property validation maps accept `SessionID`, so a later step can resolve `{{.states.<step>.SessionID}}` in a template. The expression context does not include this field.

**Agent execution metadata:** Claude's `extractModel` hook reads the reported model from a valid `system/init` stream event independently of the usage hook. The shared `baseCLIProvider` carries it through `AgentResult` or `ConversationResult`, including on a failed command with partial output. Claude sets `discardFailureUsage`, so a failed CLI command contributes no token counts or cost even if its output contains usage. `ExecutionService` writes the result model to `StepState.Model` for ordinary, session-tracked, and interactive agent steps; it also copies conversation input/output token counts and `TokensEstimated` to step state. An empty model is omitted from persisted JSON. The model is not exposed through interpolation, transcript payloads, or HTTP event frames.

**Agent usage telemetry:** `workflow.TokenUsage` carries optional input, output, cached input, and total counts through `AgentResult` and `ConversationResult`. A nil count is unknown; a pointer to zero is a known zero. The CLI adapter synchronizes tokenizer counts with this structure and marks estimates. The OpenAI-compatible adapter decodes optional response usage and merges tool-call responses field by field, retaining a count only when every response reports it. `ExecutionService` projects the resolved provider, effective result model, and known counts onto the `agent.call` span for ordinary and conversation paths, including partial results. The legacy aggregate state fields and `tokens_used` span attribute remain available; detailed usage does not enter workflow interpolation. See [agent call spans](/cli/user-guide/tracing.md#agent-call-spans-agentcall).

**Shared Packages (`pkg/`):**
- `pkg/registry/` - Shared GitHub Releases transport (versioning, downloads, checksum verification) used by plugin system and workflow pack system
- `pkg/httpx/` - HTTP client abstractions (`HTTPDoer` interface, size-limited reads)
- `pkg/plugin/sdk/` - Plugin author SDK (`Serve()`, `BasePlugin`, input helpers)

**Implementation Details:**

```go
// YAML Repository
type YAMLRepository struct {
    paths []string  // Search paths for workflows
}

func (r *YAMLRepository) Load(name string) (*Workflow, error) {
    // Find and parse YAML file
}

// JSON State Store
type JSONStateStore struct {
    dir string  // Storage directory
}

func (s *JSONStateStore) Save(ctx *ExecutionContext) error {
    // Atomic write via temp file + rename
}

// Shell Executor
type ShellExecutor struct{}

func (e *ShellExecutor) Execute(ctx context.Context, cmd Command) (Result, error) {
    // Execute via detected shell ($SHELL or /bin/sh fallback)
}

// RPC Plugin Manager (gRPC transport via HashiCorp go-plugin, C067)
type RPCPluginManager struct {
    pluginsDir  string
    plugins     map[string]*PluginInfo
    connections map[string]*pluginConnection  // gRPC connections protected by mu RWMutex
    mu          sync.RWMutex
}

func (m *RPCPluginManager) Init(ctx context.Context, name string) error {
    // 1. Discover binary in the configured, local, or global plugin root
    // 2. Verify version compatibility from plugin.yaml
    // 3. Start plugin process via HashiCorp go-plugin
    // 4. Establish gRPC connection with 5s timeout (NFR-002)
    // 5. Call PluginService.Init RPC
}

func (m *RPCPluginManager) Execute(ctx context.Context, op string, inputs map[string]any) (*OperationResult, error) {
    // 1. Route operation to correct plugin based on op name
    // 2. Call OperationService.Execute via gRPC
    // 3. Convert proto OperationResult to domain type
    // 4. Inject PluginName from connection context
}

func (m *RPCPluginManager) Shutdown(ctx context.Context, name string) error {
    // 1. Call PluginService.Shutdown RPC
    // 2. Kill process via go-plugin
    // 3. Clean up connection from map
}

func (m *RPCPluginManager) ShutdownAll(ctx context.Context) error {
    // 1. For each running plugin, set 5s deadline
    // 2. Call Shutdown on each
    // 3. Kill all processes unconditionally
    // 4. Accumulate errors with errors.Join()
}
```

**Plugin System Architecture:**

AWF uses HashiCorp go-plugin with gRPC for external plugin transport (ADR 015). Plugins are separate processes that communicate with the host via typed gRPC services:

```go
// PluginService: plugin lifecycle management
service PluginService {
    rpc GetInfo(GetInfoRequest) returns (PluginInfo) {}
    rpc Init(InitRequest) returns (InitResponse) {}
    rpc Shutdown(ShutdownRequest) returns (ShutdownResponse) {}
}

// OperationService: operation dispatch
service OperationService {
    rpc ListOperations(ListRequest) returns (ListResponse) {}
    rpc GetOperation(GetRequest) returns (OperationSchema) {}
    rpc Execute(ExecuteRequest) returns (ExecuteResponse) {}
}

// HostOperationService: caller-bound plugin operation delegation
service HostOperationService {
    rpc DelegateOperation(DelegateOperationRequest) returns (DelegateOperationResponse) {}
}

// ValidatorService: custom workflow validation rules
service ValidatorService {
    rpc ValidateWorkflow(ValidateWorkflowRequest) returns (ValidateWorkflowResponse) {}
    rpc ValidateStep(ValidateStepRequest) returns (ValidateStepResponse) {}
}

// StepTypeService: custom step type execution
service StepTypeService {
    rpc ListStepTypes(ListStepTypesRequest) returns (ListStepTypesResponse) {}
    rpc ExecuteStep(ExecuteStepRequest) returns (ExecuteStepResponse) {}
}

// Optional live output for operations and custom step types
service ExecutionStreamService {
    rpc ExecuteStream(ExecuteRequest) returns (stream ExecuteStreamResponse) {}
    rpc ExecuteStepStream(ExecuteStepRequest) returns (stream ExecuteStepStreamResponse) {}
}

// EventService: real-time event delivery (F090)
service EventService {
    rpc HandleEvent(HandleEventRequest) returns (HandleEventResponse) {}
}
```

**Key Features:**
- **Process Isolation** — Plugin crashes don't affect host workflow execution
- **Version Compatibility** — Manifest version checked before Init; incompatible plugins fail with exit code 1
- **Thread-Safe** — connections map protected by RWMutex; concurrent Execute calls validated with `-race`
- **Timeout Protection** — Plugin startup enforced with 5s deadline via goroutine+select pattern
- **Error Handling** — Binary not found (exit 4), version mismatch (exit 1), plugin crash (exit 3)

**Plugin output path:**

For CLI runs with `--output streaming` or `--output buffered`, `ExecutionService` places per-step stdout and stderr writers in the execution context. The plugin manager uses the optional `ExecutionStreamService` for operations and custom step types, forwarding output chunks to those writers before receiving the final result. The CLI renders complete prefixed lines and bounds long lines and buffered output. When a plugin does not implement the streaming RPC, the SDK client falls back to the existing unary `Execute` or `ExecuteStep` call. Silent runs and callers without output writers use unary execution directly. Streaming handlers send output chunks followed by one result; a stream ending without a result is an error. The [Docker plugin](/cli/plugins/docker.md) implements both streaming interfaces for builds and runs.

**Plugin Discovery:**

Plugins are discovered from `.awf/plugins/` before `$XDG_DATA_HOME/awf/plugins/` (default: `~/.local/share/awf/plugins/`), unless `AWF_PLUGINS_PATH` overrides discovery. Each plugin requires:
- Plugin directory under a discovery root (the standalone Notifier example uses `notifier/`)
- Executable binary `awf-plugin-<name>` in that directory
- Manifest `plugin.yaml` with version and capability declarations

**Plugin installation and state:** The CLI chooses one destination before downloading: `--global` selects the XDG data root; otherwise a configured directory wins, followed by the first existing local or global root. The installer stages and validates the download, then serializes publication by destination. It retains the previous directory until publication and plugin state finalization succeed, and uses a transaction record to recover interrupted replacements. The CLI passes a rendering-neutral result to the UI with the selected scope, destination, version, and enabled state.

The JSON plugin state store records source information and binary checksums. Checksums are keyed by installation path, so local and global copies can have different trusted hashes; runtime verification uses the discovered copy's path. Historical name-only checksums and the older `plugins.json` location under the storage root remain readable. State updates use a lock across load, modify, and save to preserve concurrent changes. See [Managing Plugins](/cli/user-guide/plugins.md#managing-plugins) for command behavior.

**SDK for Plugin Authors:**

`awf plugin init` selects a template set in the CLI for `operation` or `canonical-port`; omission selects `operation`. The canonical-port template generates an SDK `send` operation, a `NotifierAdapter` interface, and an injected mock. The handler validates inputs before calling the adapter and returns sanitized operation results for adapter failures. Backend selection remains the generated plugin author's responsibility; the host still routes operations by the manifest runtime ID and local operation name. See [the scaffold tutorial](/cli/getting-started/first-plugin.md#try-the-canonical-port-scaffold).

Plugin authors implement the SDK interface and call `sdk.Serve()` from main:

```go
type MyPlugin struct {
    sdk.BasePlugin
}

func (p *MyPlugin) Operations() []string {
    return []string{"my_op"}
}

func (p *MyPlugin) HandleOperation(ctx context.Context, name string, inputs map[string]any) (*sdk.OperationResult, error) {
    return sdk.NewSuccessResult(output, data), nil
}

func main() {
    sdk.Serve(&MyPlugin{
        BasePlugin: sdk.BasePlugin{
            PluginName:    "awf-plugin-myplugin",
            PluginVersion: "1.0.0",
        },
    })
}
```

The SDK handles:
- go-plugin handshake and lifecycle
- gRPC server setup and method delegation
- JSON serialization for `map[string]any` fields
- Input validation helpers (GetStringDefault, GetIntDefault, etc.)
- Result construction (NewSuccessResult, NewErrorResult)

**Plugin operation delegation:** The plugin manager wraps its active `OperationProvider` with the application-layer `PluginOperationDelegator`. A root external operation receives an opaque host-owned scope ID in `ExecuteRequest`. The SDK places that ID on the operation handler's context. A plugin using `BrokerAwarePlugin` can call the host's `HostOperationService` through the same broker connection used for events.

The host binds the request to that connection's caller identity, checks the active scope and the caller manifest's exact allow list, and verifies that the target is enabled and advertises the operation. It routes the call through the existing provider with a child scope, removes scopes after each call, rejects a plugin repeated in the chain, and propagates context cancellation and deadlines. Built-in operations and legacy external operations retain their existing execution path. See [Calling Another Plugin Operation](/cli/user-guide/plugins.md#calling-another-plugin-operation) for the author-facing contract.

The optional [Notifier plugin](/cli/plugins/notifier.md) uses this path for `notifier.*` operations. Its operation schemas and defaults come from the installed plugin, and its broker-aware handler chooses an adapter operation. The host checks availability and the Notifier manifest's exact delegation permission. CLI, interactive, single-step, resume, HTTP, ACP, and TUI execution use the shared plugin system; validation discovers Notifier schemas through the same external provider. AWF no longer registers an in-process Notifier operation provider or fallback validation schema.

The standalone [Tracker plugin](/cli/plugins/tracker.md) also uses the host delegation path. Its handler validates canonical issue inputs, resolves the configured or per-operation backend, and delegates to `tracker-<backend>.<operation>`. The host enforces the manifest's exact allow list and adapter availability. Tracker then checks and narrows adapter results to its canonical output fields; adapter-specific fields and private failure details do not pass through to workflows. Validation loads Tracker's schemas from the enabled plugin, while CLI, resume, HTTP, ACP, and TUI execution share the existing plugin system.

The standalone [Jira](/cli/plugins/tracker-jira.md) and [Linear](/cli/plugins/tracker-linear.md) adapters implement that contract through provider APIs and also expose direct operations. Each adapter owns its credential configuration, provider requests, issue mapping, and provider-specific validation. Jira discovers the deployment before choosing Cloud REST v3 or Server/Data Center REST v2; Linear uses GraphQL and resolves team keys to IDs for creation. Tracker retains the portable issue contract and does not handle provider credentials or provider-specific project and JQL operations.

**Built-in Providers:**

AWF ships with 3 built-in operation providers:
- `github.*` — Issue/PR operations (`plugins/github`, in-process, zero IPC overhead)
- `http.request` — REST API calls (`plugins/http`, in-process)
- `notify.send` — Workflow completion alerts (`plugins/notify`, in-process)

Built-in providers are synthesized as PluginInfo entries and appear in `awf plugin list` with type `builtin`. They can be disabled/enabled like external plugins.

**Error Handling:**

Plugin errors map to domain error codes:
- Binary not found → SYSTEM.IO (exit 4)
- Version incompatible → USER.VALIDATION (exit 1)
- Plugin crash during Execute → EXECUTION.PLUGIN (exit 3)
- Connection timeout → EXECUTION.TIMEOUT (exit 3)

See [ADR-015](/cli/adr/015-grpc-go-plugin-transport-for-external-plugins.md) for design rationale and trade-offs.

### Interfaces Layer

External communication adapters.

**Location:** `internal/interfaces/`

**Components:**
- `cli/` - Cobra command handlers
- `cli/ui/` - Terminal UI components (colors, progress bars)

**Run setup and prerequisite flow:** `internal/interfaces/cli/run.go` uses one `runSetup` per full, targeted, or interactive command. It owns the history store until `ExecutionSetup.Build` succeeds, then transfers store ownership to the setup result. It also owns one plugin initialization and cleanup for the command. Interactive execution starts plugins lazily when the workflow declares AWF plugin prerequisites or a confirmed operation needs them; both paths reuse the same plugin system.

`internal/interfaces/cli/execution_wiring.go` assembles the shared `ExecutionSetup` options for `run`, `resume`, and `serve`: agent aliases and roles, tool proxy, pack loader, plugin providers and events, transcript factory and directory, history, templates, notifications, and project reference. Each command adds its own resources and behavior; root-injected setup options are applied last. The assembler makes successful setup cleanup idempotent. `resume` takes the pack name from saved state and supplies its own input reader and recorder. `serve` shares the setup across HTTP executions while passing pack identity per run and creating a recorder per run. It uses the root configuration's storage path and command executor. On server shutdown, HTTP handling stops, active executions are cancelled, remaining active runs are recorded as interrupted, and execution resources are closed before tracer, audit, and plugin cleanup.

`ExecutionService` records a failed `call_workflow` step with the parent run's transcript context before applying its failure route. This covers child execution failures, rejected child prerequisites, and structural call errors. When recording is available, a child that starts has its own recorder and transcript; its recorder closes when the child finishes, and the parent's call events link the two run IDs. The HTTP facade creates a recorder per run and continues execution if that recorder cannot be initialized.

The application layer checks workflow requirements after loading the workflow. `ExecutionService.ExecuteSingleStepWithOptions` checks them before template expansion, interpolation, or step execution; the facade passes `RunStepRequest.ValidateOpts` through to that method. `InteractiveExecutor.RunWithOptions` checks them before creating execution state or prompting for a step. Both default entry points use enabled checks, while the CLI passes `SkipPlugins` when requested. A failed check returns requirement validation errors without running steps.

**Pack dependency reporting:** The workflow pack CLI reads the installed manifest and the `requires` metadata from each listed workflow. It merges legacy manifest `plugins` with `requires.plugins`, with the latter taking precedence for duplicate names, then passes the requirements to the application layer's `AssessPluginRequirements`. That assessment checks AWF plugin discovery, enabled state, and version constraints through `PluginService`, and agent plugin installation through `AgentPluginRegistry`. The CLI renders satisfied entries for `workflow info` and `workflow install` in normal text mode, and warnings for unmet or unverifiable entries; `workflow update` renders only warnings. Plugin discovery is read-only for these commands. A failed metadata read or plugin status check produces an unverifiable report without blocking pack installation or update.

**Future:**
- REST API adapter
- gRPC adapter
- Message queue adapter

### Public Packages

Reusable utilities safe for external consumption.

**Location:** `pkg/`

**Packages:**
- `interpolation/` - Template variable substitution and shell escaping
- `registry/` - Package/plugin registry transport layer (C070) — GitHub Releases API client, semantic versioning, download & extraction utilities
- `validation/` - Input validation rule evaluation
- `retry/` - Backoff strategies (exponential, linear, constant)

These packages have no domain/infrastructure dependencies and can be imported by external projects.

## Key Patterns

### Dependency Injection

Services receive dependencies through constructors:

```go
func NewWorkflowService(
    repo ports.Repository,
    store ports.StateStore,
    executor ports.Executor,
    logger ports.Logger,
    validator ports.ExpressionValidator,
) *WorkflowService {
    return &WorkflowService{
        repo:      repo,
        store:     store,
        executor:  executor,
        logger:    logger,
        validator: validator,
    }
}
```

All dependencies are domain port interfaces, never infrastructure implementations. The interfaces layer (CLI) wires concrete adapters at the composition root.

### State Machine

Workflow execution follows a state machine pattern:

`ExecutionService.executeLoopStep` sends each loop body step through `dispatchStep`, the same dispatcher used for top-level steps. The dispatcher selects command, nested loop, plugin operation, and other step executors. Loop iteration and body transitions remain in `executeLoopStep`; plugin operation execution remains in the operation path. See the [loop reference](/cli/reference/loop.md#plugin-operations-in-loop-bodies) for the user-facing behavior.

1. Load initial state
2. Execute state (step/parallel/loop)
3. Evaluate transitions
4. Move to next state
5. Repeat until terminal state

### Atomic Operations

State persistence uses atomic writes:

```go
// Write to temp file
tmpFile := fmt.Sprintf("%s.%d.%d.tmp", path, os.Getpid(), time.Now().UnixNano())
// Write content
// Rename to target (atomic on POSIX)
os.Rename(tmpFile, path)
```

### Context Propagation

Go contexts are used for cancellation and timeouts:

```go
ctx, cancel := context.WithTimeout(parentCtx, timeout)
defer cancel()

result, err := executor.Execute(ctx, cmd)
```

### Unified Execution Facade

The `WorkflowFacade` provides a single async-first entry point across all interfaces (CLI, HTTP, ACP, TUI):

**Event Streaming Architecture:**
1. Each `Run()` / `Resume()` call returns a `RunSession` with `Events() <-chan facade.Event`
2. The adapter subscribes once to the F106 `Recorder.Subscribe()` per session for back-pressure isolation
3. Events are projected from three sources into one ordered stream:
   - **Primary:** `transcript.ExchangeEvent` from `Recorder` (normalized agent output, masking applied)
   - **Bridge-synthesized:** `EventInputRequired` when user input is needed mid-execution
   - **Terminal outcome:** `workflow_completed`/`workflow_failed` derived from synchronous `StructuredError`
4. All events preserve the F106 `Seq` monotonic ordering for coherent SSE replay-from-Seq
5. RunSession provides bounded replay buffer (default 256 events) keyed by `Seq` for reconnect windows

**Canonical Resolution:**
- One `Resolver` consolidates three divergent implementations
- Parses canonical `pack/workflow` format
- Per-interface wire adapters handle format conversions (CLI identity, HTTP, ACP `:` ↔ `/`, MCP `_` ↔ `/`)
- Validates pack manifest and loads via `PackDiscoverer` or `Repository`
- For an HTTP run, the resolver returns the loaded pack name and installation directory to the facade. `ExecutionService` receives that context per run because `awf serve` shares one service across packs; the CLI wires a pack loader into the service at startup.
- The HTTP execution context retains the installation directory for child calls and resume. Bare and same-pack `call_workflow` references use the parent's installation; cross-pack references select their own installation. A local fallback clears the pack context. The same per-run pack name enables pack-tier prompt and script path resolution.

**Directory Validation:**
- The facade's batch validator enumerates direct `.yaml` files and loads each workflow once from a repository scoped to the requested directory. It does not resolve those names through the project-wide repository.
- Each loaded workflow passes to the configured `WorkflowService` with the caller's validation options. This reuses the same AWF and agent plugin registries, plugin validator provider, and non-plugin checks as named-workflow validation. `SkipPlugins` bypasses both classes of plugin requirements and plugin validators; `ValidatorTimeout` bounds plugin validation in directory mode too.
- Loading and validation failures become per-file results, so one bad file does not prevent validation of its neighbors. The CLI renders the results before returning an aggregate failure. Prerequisite diagnostics retain their requirement paths and remediation guidance without exposing unrelated plugin configuration.

**Error Mapping:**
- Single exhaustive `StructuredError → ErrorCode` table
- Pure per-interface translators convert codes to exit codes, HTTP status, RPC codes
- Unmapped errors fail closed to `ErrInternal` with original error preserved for logging

**Input Collection:**
- Bidirectional `UserInputReader` bridge replaces CLI stdin, TUI, and ACP input readers
- Synthesizes `EventInputRequired` on `Events()` channel
- Consumer calls `RunSession.Respond(InputResponse)` to resume blocked executor
- Handles edge cases: respond after close (non-fatal error), duplicate respond (dropped), close before respond (terminal event)
- The HTTP facade installs a session input capability before validation. Its preflight accepts an active context, allowing conversation workflows to validate without a terminal; a read outside a bound run returns `HTTP session input is unbound` immediately. During a run, the bridge waits for a response on that execution's session, which keeps concurrent conversations separate.
- `WorkflowService.LastValidationWarnings()` returns a copied snapshot of the latest completed MCP proxy validation check. Access is synchronized, but the snapshot is service-wide: concurrent callers cannot assume the warnings belong to their own run.

### Parallel Execution

Uses `errgroup` with semaphore for controlled concurrency:

```go
g, ctx := errgroup.WithContext(ctx)
sem := make(chan struct{}, maxConcurrent)

for _, step := range steps {
    g.Go(func() error {
        sem <- struct{}{}
        defer func() { <-sem }()
        return executeStep(ctx, step)
    })
}

return g.Wait()
```

## Data Flow

### Workflow Execution

```
CLI Command
    │
    ▼
WorkflowService.Load()
    │
    ▼
ExecutionService.Execute()
    │
    ├──► StateStore.Save() (persist state)
    │
    ├──► Executor.Execute() (run commands)
    │
    └──► StateStore.Load() (resume if interrupted)
```

### Signal Handling

```
SIGINT/SIGTERM
    │
    ▼
Context Cancellation
    │
    ├──► Executor stops command
    │
    ├──► StateStore saves checkpoint
    │
    └──► Clean exit with state preserved
```

## Testing Strategy

- **Domain:** Pure unit tests, no mocks needed
- **Application:** Mock ports for isolation
- **Infrastructure:** Integration tests with real resources
- **Interfaces:** End-to-end CLI tests

See [Testing](/cli/development/testing.md) for details.

## Interface Design Decisions

### ExpressionValidator: Constructor Injection (C051)

The `WorkflowService` previously instantiated `expression.NewExprValidator()` directly, violating the Dependency Inversion Principle by importing infrastructure from the application layer. This was fixed by:

1. Adding `validator ports.ExpressionValidator` as a constructor parameter
2. Removing the `internal/infrastructure/expression` import from `service.go`
3. Wiring the concrete `ExpressionValidator` adapter at CLI call sites (composition root)

The `ExpressionValidator` port interface was already defined in `internal/domain/ports/expression_validator.go`. The fix makes the application layer depend only on the port abstraction.

### Architecture Enforcement (C051)

Architecture constraints are enforced automatically using [go-arch-lint](https://github.com/fe3dback/go-arch-lint), configured in `.go-arch-lint.yml`. Its scan starts at the repository root so the official `plugins/` packages are included alongside `internal/`.

**Usage**:
```bash
make lint-arch       # Check architecture constraints
make lint-arch-map   # Show component-to-package mapping
```

**Integration**:
- `lint-arch` target is integrated into `make quality` gate
- Runs in CI via `.github/workflows/quality.yml` on every push
- Blocks merge if violations detected
- Component dependencies checked by the architecture linter

**Configuration Structure** (`.go-arch-lint.yml`):

| Section | Purpose |
|---------|---------|
| `version: 3` | Configuration version |
| `workdir: .` | Scan from the repository root, including `internal/` and `plugins/` |
| `commonVendors` | Shared libraries (all components) |
| `commonComponents` | Shared packages (all components) |
| `vendors` | Vendor library definitions |
| `components` | Domain, application, infrastructure, interface, test utility, and official plugin packages |
| `deps` | Dependency rules per component |

**Validation Rules by Layer**:

| Layer | Count | Max Dependencies | Rationale |
|-------|-------|---------|-----------|
| Domain | 5 | stdlib + sync only | Pure business logic |
| Application | 1 | domain only + stdlib | Orchestration, no infra |
| Infrastructure | 12 | domain + vendors + stdlib | Concrete implementations |
| Interfaces | 2 | all layers + stdlib | Delivery/wiring |
| Testutil | 1 | domain + selected infra | Test helpers |

**Example: Application Layer Rule**:
```yaml
application:
  mayDependOn:
    - domain-workflow
    - domain-ports
    - domain-errors
    - domain-plugin
  canUse:
    - go-stdlib
    - go-sync
```

This means the application layer **can** depend on domain components and stdlib only — any attempt to import from infrastructure, vendor libraries, or other layers will fail the build.

**Debugging Component Mapping**:
```bash
$ make lint-arch-map
Component mapping:
  domain-workflow     → internal/domain/workflow
  domain-ports        → internal/domain/ports
  application         → internal/application
  infra-expression    → internal/infrastructure/expression
  interfaces-cli      → internal/interfaces/cli
  ... (14 more)
```

**C042 + C051 Alignment**:
- **C042** tests verify DIP compliance at runtime via integration tests
- **C051** enforces DIP compliance at build time via static analysis
- Together they provide defense-in-depth: testing catches logic errors, linting catches architectural violations

### PluginManager: Keep Unified (C050)

The PluginManager interface (7 methods) was evaluated for ISP compliance and kept unified.

**Rationale:**
- Single consumer: Only PluginService uses PluginManager, calling all 7 methods
- Cross-concern coupling: DisablePlugin uses both Get() (query) and Shutdown() (lifecycle) together
- 7 methods is within acceptable threshold (Go stdlib net.Conn has 8)
- Plugin subsystem already has 8 focused interfaces averaging 3.75 methods each

**Contrast with C049:** InteractivePrompt (11 methods, 3 consumers) was split into focused interfaces because different consumers needed distinct method subsets.

## See Also

- [Project Structure](/cli/development/project-structure.md) - Directory organization
- [Plugin Event System Architecture](/cli/development/plugin-event-architecture.md) - EventBus, gRPC adapter, and wiring details
- [Testing](/cli/development/testing.md) - Testing conventions
- [Contributing](/cli/contributing.md) - Development workflow
