---
title: "Distributed Tracing"
source: "docs/user-guide/tracing.md"
aliases: ["/cli/docs/user-guide/distributed-tracing/"]
---


AWF integrates with OpenTelemetry to provide visibility into workflow execution. Enable distributed tracing to export spans to any OTLP-compatible backend (Jaeger, Grafana Tempo, Honeycomb, Datadog, or any other observability platform) and visualize workflow execution flow, identify slow steps, and diagnose failures.

## How It Works

When tracing is enabled, AWF emits spans for:

- **Workflow execution** — Root span capturing the entire workflow run
- **Individual steps** — Child spans for each step with duration and status
- **Agent calls** — LLM invocations with provider, model, and token usage
- **Parallel/loop blocks** — Nested spans showing concurrent or iterative execution
- **Shell commands** — Low-level system execution with exit codes
- **Plugin operations** — gRPC calls to external plugins

All spans are automatically propagated through context and exported to your configured backend without blocking workflow execution.

The default profile keeps the existing span export. For `awf run` and `awf resume`, select the opt-in `minimal` profile when the collector should receive only the fields listed in [Minimal profile export](#minimal-profile-export).

## Quick Start

### 1. Start Jaeger

The project includes a `compose.yaml` with a pre-configured Jaeger instance:

```bash
docker compose up -d
```

This exposes:
- **Jaeger UI:** http://localhost:16686 (view traces)
- **OTLP gRPC Endpoint:** localhost:4317 (receive spans)

### 2. Enable Tracing

**Option A: Project configuration (recommended)**

Add to `.awf/config.yaml`:

```yaml
telemetry:
  exporter: "localhost:4317"
  service_name: "my-app"
```

Then run workflows as usual — tracing is automatic:

```bash
awf run my-workflow
```

**Option B: CLI flags**

```bash
awf run my-workflow --otel-exporter=localhost:4317 --otel-service-name=my-app
```

**Option C: Environment variables**

```bash
export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317
export OTEL_SERVICE_NAME=my-app
awf run my-workflow
```

This enables tracing without a project telemetry section or CLI flags. An endpoint in `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` takes precedence over `OTEL_EXPORTER_OTLP_ENDPOINT`.

### 3. View Traces

Open http://localhost:16686, select your service (`my-app`), and inspect the trace waterfall.

## Configuration

### Project Configuration (recommended)

Add a `telemetry` section to `.awf/config.yaml` to enable tracing for all workflows in the project:

```yaml
telemetry:
  exporter: "localhost:4317"
  service_name: "my-app"
```

| Key | Default | Description |
|-----|---------|-------------|
| `exporter` | Environment endpoint, or *(empty)* | OTLP gRPC endpoint. An empty or omitted value falls back to the environment. Tracing is disabled only when no endpoint is resolved. |
| `service_name` | `OTEL_SERVICE_NAME`, or `awf` | Service name for resource attributes in your observability backend. |
| `profile` | Existing export (`""`) | `minimal` limits exported spans and fields for `awf run` and `awf resume`. |

This is the recommended approach for development — the configuration is committed with the project and applies to every `awf run` without additional flags.

### CLI Flags

CLI flags override the project configuration:

```bash
awf run <workflow> \
  --otel-exporter=localhost:4317 \
  --otel-service-name=my-service
```

**`--otel-exporter`** — OTLP gRPC endpoint
- Omitted — Uses a non-empty project config value, then the environment endpoint
- Explicitly empty — Skips the project config value, then uses the environment endpoint if set
- `localhost:4317` — Local Jaeger or OTLP collector
- `collector.example.com:4317` — Remote collector
- Prefix with `https://` for TLS; `http://` or bare host defaults to insecure

AWF uses the transport of the selected endpoint: `https://` connects with TLS, while `http://` and a bare `host:port` connect without TLS. This applies whether the endpoint comes from the flag, `telemetry.exporter`, or an endpoint environment variable. A trailing `/` on a collector root URL is accepted (for example, `http://localhost:4317/`); AWF removes that root slash before connecting. It does not remove a slash from a URL with a path, query, or fragment.

**`--otel-service-name`** — Service name for resource attributes (effective default: `awf`)
- Used to identify your service in observability backends
- When omitted, uses `telemetry.service_name`, then `OTEL_SERVICE_NAME`, then `awf`
- Example: `staging-workflows`, `prod-executor`, `ml-pipeline`

**`--otel-profile`** — Export profile for `awf run` and `awf resume`
- Omitted — Uses `telemetry.profile` from `.awf/config.yaml`; absent or empty means the existing export
- `minimal` — Applies the reviewed span and attribute allowlist at the OTLP export boundary
- Explicitly empty (`--otel-profile=""`) — Uses the existing export for this invocation, even when the project selects `minimal`
- Any other value — Fails before execution with `USER.INPUT.INVALID_FORMAT` (exit code 1): `invalid telemetry profile (valid: minimal)`. The rejected value is not printed.

### Priority Order

Endpoint and service name are resolved independently:

```
Explicit CLI flag > telemetry in .awf/config.yaml > OpenTelemetry environment > fallback
```

For the endpoint, the environment order is `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, then `OTEL_EXPORTER_OTLP_ENDPOINT`; there is no endpoint fallback after these. For the service name, the final fallback is `awf`. The `--otel-service-name` flag displays `awf` as its default, but an omitted flag does not override the project or environment value. Explicitly empty flags skip their project values and allow the environment fallback.

The selected endpoint also determines the connection transport. For example, with `--otel-exporter=https://collector.example.com:4317` and `OTEL_EXPORTER_OTLP_ENDPOINT=http://other.example.com:4317`, AWF connects to `collector.example.com` using TLS. Previously, the exporter could use an ambient endpoint variable's transport even when the flag or project selected a different endpoint. If a collector requires plaintext, set its selected endpoint to `http://host:4317` or `host:4317`; if it requires TLS, use `https://host:4317` and configure trust for its certificate. Check both endpoint environment variables when migrating a setup that relied on their transport overriding the selected endpoint.

Profile selection is separate: an explicitly set `--otel-profile` overrides `telemetry.profile`, including when the flag is empty. No OpenTelemetry environment variable selects the profile. A resume resolves the profile from the current project configuration or its flag; it is not saved with the workflow attempt.

To temporarily disable tracing configured in the project, clear both endpoint environment variables and pass an empty exporter:

```bash
unset OTEL_EXPORTER_OTLP_TRACES_ENDPOINT OTEL_EXPORTER_OTLP_ENDPOINT
awf run my-workflow --otel-exporter=""
```

### Environment Variables

The tracer factory reads these variables when the corresponding CLI flag and project setting do not supply a value:

```bash
export OTEL_EXPORTER_OTLP_ENDPOINT=http://collector.example.com:4317
export OTEL_SERVICE_NAME=my-app

awf run my-workflow
```

Previously, setting only these variables did not enable tracing; an exporter flag or project setting was required. Existing non-empty flags and project values keep precedence. With neither endpoint variable set, tracing remains disabled by default.

### Minimal profile export

To limit data sent to the collector, keep the endpoint configured and add `profile: minimal`:

```yaml
telemetry:
  exporter: "localhost:4317"
  profile: minimal
```

Or select it for one invocation: `awf run my-workflow --otel-profile=minimal`. The same flag works with `awf resume <workflow-id>`. An endpoint is still required; the profile alone does not enable tracing. The default, empty profile retains the existing span set and attributes except for the removed root `user` field and newly available failure classification. Dashboards that use those fields should be updated.

The exporter retains only `workflow.run`, `parallel`, `loop.for_each`, `loop.while`, `shell.execute`, `plugin.rpc`, and `agent.call` spans. It drops dynamic step and iteration spans, among others. Retained spans keep their trace relationships and timing, but only these attributes can be exported:

| Type | Attribute keys |
|------|----------------|
| String | `workflow_id`, `attempt_id`, `parent_attempt_id`, `project_reference`, `workflow.outcome`, `step_occurrence_id`, `error.code`, `error.category`, `step.name`, `provider`, `model` |
| Integer | `workflow_attempt`, `attempt_ordinal`, `exit_code`, `tokens_input`, `tokens_output`, `tokens_cached_input`, `tokens_total`, `tokens_used` |
| Boolean | `tokens_estimated` |

An attribute is exported only when present with the listed type; blank strings are omitted. For example, `workflow_id` and `attempt_id` let you join a resumed span to its audit entry, while an `agent.call` span can retain known token counts. `project_reference`, step names, provider names, and model names remain visible if set, so choose non-secret values for them. The exporter removes all other attributes, span events and links, and status descriptions. It replaces the resource with `service.name=awf` and the instrumentation scope with name `awf`, even if `telemetry.service_name` names a different service. Only a failed root `workflow.run` span retains OpenTelemetry `Error` status; other statuses become unset. Use the existing export profile if a dashboard depends on step spans, detailed attributes, or the configured service name.

The root span no longer includes a `user` attribute in either profile. On failure, it may include `error.code` and `error.category` when the error has a recognized catalog code, including an unhandled non-zero command exit (`EXECUTION.COMMAND.FAILED`, category `EXECUTION`). Plain or unrecognized errors have no classification. Error messages and details are not part of this classification.

## Span Structure

### Root Span: `workflow.run`

The root span represents the entire workflow execution.

**Attributes:**
- `workflow.name` — Workflow name
- `workflow.version` — Workflow version (if defined in YAML)
- `execution_id` — Unique execution ID
- `workflow_id` — Stable workflow identity across resumes
- `attempt_id` — Unique identity for this run or resume
- `parent_attempt_id` — Immediate previous attempt on resumed runs; absent on initial runs
- `workflow_attempt` — Integer run ordinal: 1 for the initial run, 2 for its first resume, and so on
- `project_reference` — Exact project configuration value when set; absent when empty
- `workflow.outcome` — Terminal `success`, `failure`, or `cancellation` on the root span
- `error.code`, `error.category` — Recognized failure classification, when available

**Example:**
```json
{
  "traceID": "4bf92f3577b34da6...",
  "spanID": "3aa7e3a476d566f6",
  "name": "workflow.run",
  "attributes": {
    "workflow.name": "data-pipeline",
    "workflow.version": "1.2.0",
    "execution_id": "550e8400-e29b-41d4-a716-446655440000",
    "workflow_id": "11111111-1111-4111-8111-111111111111",
    "attempt_id": "550e8400-e29b-41d4-a716-446655440000",
    "workflow_attempt": 1,
    "project_reference": "team/payments",
    "workflow.outcome": "success"
  },
  "startTime": "2026-02-20T15:30:00Z",
  "endTime": "2026-02-20T15:30:45Z",
  "status": "OK"
}
```

Only the root span receives `workflow.outcome`. A failed workflow also sets its root span status to OpenTelemetry `Error`. Success and cancellation do not set an error status for the root span.

The same attempt correlation attributes are attached to child spans. `awf resume` uses the project's telemetry configuration and standard OpenTelemetry environment settings; a resumed attempt gets a new `attempt_id` and increments `workflow_attempt` while retaining `workflow_id`. Join spans with [plugin events](/cli/user-guide/plugin-events.md) and [audit entries](/cli/reference/audit-trail-schema.md) by `(workflow_id, attempt_id)`. Audit entries do not contain `workflow_attempt`. Older telemetry is not backfilled.

The optional `project_reference` is also attached to execution child spans and isolated plugin RPC spans. It comes from the execution's saved state on resume, even if the current project configuration differs. It groups telemetry from one project but does not affect execution or authorization. See [project configuration](/cli/user-guide/configuration.md#project-reference-for-telemetry).

### Step Spans: `step.<name>`

Each step produces a child span.

**Attributes:**
- `step.name` — Step name from workflow YAML
- `step.type` — Step type (`step`, `parallel`, `loop`, `agent`, `operation`, etc.)

**Example:**
```json
{
  "name": "step.validate_input",
  "attributes": {
    "step.name": "validate_input",
    "step.type": "step"
  },
  "parentSpanID": "3aa7e3a476d566f6",
  "status": "OK"
}
```

### Agent Call Spans: `agent.call`

Each agent step produces a child span under the step, including when provider resolution or execution fails. Ordinary, session-tracked (`conversation: {}`), and interactive (`mode: conversation`) steps use the same attributes.

**Attributes:**
- `step.name` — Step name from the workflow YAML, even if the provider cannot be resolved
- `provider` — Resolved provider name, when resolution succeeds (for example, `claude` or `openai_compatible`)
- `model` — Effective model from the provider result, when available. For `openai_compatible`, the requested model is used if no response supplies one.
- `tokens_input` — Known input token count
- `tokens_output` — Known output token count
- `tokens_cached_input` — Known cached input token count, when reported
- `tokens_total` — Known total token count
- `tokens_used` — The same value as `tokens_total`, retained for consumers of the earlier aggregate attribute
- `tokens_estimated` — `true` for an estimated count, `false` for a provider-reported count; present whenever at least one count is known

Each count is independent: an absent count has no attribute, while a reported zero appears as `0`. If no count is known, all token attributes, including `tokens_estimated`, are absent. A partial result can supply known counts even if the step later fails. These attributes contain counts and identifiers, not prompts or completion text. See [token tracking](/cli/user-guide/agent-steps.md#token-tracking) for the corresponding workflow state fields.

**Example:**
```json
{
  "name": "agent.call",
  "attributes": {
    "step.name": "analyze",
    "provider": "openai_compatible",
    "model": "effective-model",
    "tokens_input": 11,
    "tokens_cached_input": 3,
    "tokens_output": 6,
    "tokens_total": 17,
    "tokens_used": 17,
    "tokens_estimated": false
  },
  "parentSpanID": "...",
  "status": "OK"
}
```

### Parallel Block Spans: `parallel`

Concurrent steps produce a parent span with overlapping child spans.

**Attributes:**
- `parallel.strategy` — Execution strategy (`all_succeed`, `any_succeed`, `best_effort`)
- `parallel.branches` — Number of concurrent branches

**Example:**
```json
{
  "name": "parallel",
  "attributes": {
    "step.name": "process_shards",
    "parallel.strategy": "all_succeed",
    "parallel.branches": 4
  },
  "startTime": "2026-02-20T15:30:10Z",
  "endTime": "2026-02-20T15:30:25Z",
  "children": [
    { "name": "step.process_shard_0" },
    { "name": "step.process_shard_1" },
    { "name": "step.process_shard_2" },
    { "name": "step.process_shard_3" }
  ]
}
```

### Loop Spans: `loop.for_each` / `loop.while`

Loops produce a parent span with child spans for each iteration.

**Attributes:**
- `loop.type` — Loop type (`for_each`, `while`)
- `loop.iterations` — Total number of iterations (for completed loops)

**Example:**
```json
{
  "name": "loop.for_each",
  "attributes": {
    "step.name": "process_items",
    "loop.type": "for_each",
    "loop.iterations": 10
  },
  "children": [
    { "name": "loop.for_each.iteration", "attributes": { "iteration.index": 0 } },
    { "name": "loop.for_each.iteration", "attributes": { "iteration.index": 1 } },
    ...
  ]
}
```

### Shell Command Spans: `shell.execute`

Each command invocation produces its own span, including the first attempt and every retry. A non-retrying command has one span.

Previously, a retrying command step had one `shell.execute` span around the entire retry sequence. Dashboards that counted those spans as command steps must now group them by `(workflow_id, attempt_id, step_occurrence_id)` to count step executions, or count spans directly to measure command invocations. Older spans do not have `step_occurrence_id` or attempt ordinals.

**Attributes:**
- `step_occurrence_id` — Opaque UUID shared by this step execution's command attempts and `step.retrying` events; a separate execution gets a new ID
- `attempt_ordinal` — Integer command attempt number, starting at 1 for each step occurrence
- `workflow_attempt` — Integer run or resume number, shared with the enclosing workflow span
- `exit_code` — Command result exit code when a result is available; absent if execution returns only an error

The span records an executor error when one is returned. Correlation fields contain identifiers and ordinals, not command text, inputs, prompts, output, or credentials. Plugin event metadata uses the string key `retry_ordinal` for the completed attempt that triggered a retry, while spans use the integer key `attempt_ordinal`. Join them by `(workflow_id, attempt_id, step_occurrence_id)`; a retry event with `retry_ordinal: "1"` follows span `attempt_ordinal: 1` and precedes span `attempt_ordinal: 2` after backoff. Cancellation during backoff produces no retry event or subsequent command span. See [Plugin Events](/cli/user-guide/plugin-events.md#step-events).

**Example:**
```json
{
  "name": "shell.execute",
  "attributes": {
    "workflow_id": "11111111-1111-4111-8111-111111111111",
    "attempt_id": "550e8400-e29b-41d4-a716-446655440000",
    "workflow_attempt": 1,
    "step_occurrence_id": "b449d377-9ded-49bb-a2a5-a59bc441ae99",
    "attempt_ordinal": 2,
    "exit_code": 0
  }
}
```

### Plugin RPC Spans: `plugin.rpc`

Plugin operations produce a span capturing the gRPC call.

**Attributes:**
- `plugin.name` — Plugin name
- `rpc.method` — gRPC method name

**Example:**
```json
{
  "name": "plugin.rpc",
  "attributes": {
    "plugin.name": "github",
    "step.name": "create_issue"
  }
}
```

## Backends

### Jaeger (Local Development)

**Setup with compose.yaml (included in this project):**

```bash
docker compose up -d
```

Or standalone:

```bash
docker run -d \
  --name jaeger \
  -p 16686:16686 \
  -p 4317:4317 \
  jaegertracing/all-in-one:latest
```

Then enable tracing in `.awf/config.yaml`:

```yaml
telemetry:
  exporter: "localhost:4317"
```

**View traces:** http://localhost:16686

### Grafana Tempo

**Setup:**

```bash
awf run my-workflow \
  --otel-exporter=https://tempo.example.com:4317 \
  --otel-service-name=my-app
```

Traces appear in Grafana under the specified service name.

### Honeycomb

**Setup:**

```bash
export OTEL_EXPORTER_OTLP_HEADERS=x-honeycomb-team=<your-api-key>

awf run my-workflow \
  --otel-exporter=https://api.honeycomb.io:443 \
  --otel-service-name=my-app
```

### Datadog

**Setup:**

```bash
export OTEL_EXPORTER_OTLP_HEADERS=dd-api-key=<your-api-key>
export DD_ENV=production
export DD_VERSION=1.0.0

awf run my-workflow \
  --otel-exporter=https://opentelemetry-collector-http.datadoghq.com:443 \
  --otel-service-name=my-app
```

## Real-World Example

**Workflow YAML:**

```yaml
name: data-pipeline
version: "1.0.0"

inputs:
  - name: data_source
    type: string
    default: production

states:
  initial: validate
  validate:
    type: step
    command: echo "Validating {{.inputs.data_source}}"
    on_success: fetch_data
  fetch_data:
    type: step
    command: curl https://data.example.com/{{.inputs.data_source}}
    on_success: process
  process:
    type: parallel
    strategy: all_succeed
    steps:
      - name: parse
        command: jq . > parsed.json
      - name: compress
        command: gzip parsed.json
    on_success: done
  done:
    type: terminal
    status: success
```

**Enable tracing in `.awf/config.yaml`:**

```yaml
telemetry:
  exporter: "localhost:4317"
  service_name: "etl-pipeline"
```

**Run:**

```bash
awf run data-pipeline --input data_source=sales
```

**Expected trace structure in Jaeger:**

```
workflow.run [data-pipeline]
├── step.validate [0.5s]
├── step.fetch_data [2.3s]
├── parallel [1.8s]
│   ├── step.parse [1.2s]
│   └── step.compress [1.8s]
```

## Troubleshooting

### Traces not appearing

1. **Verify exporter is running:** Check that your OTLP gRPC collector listens on the configured host and port (for the bundled Jaeger setup, `localhost:4317`).

2. **Check endpoint configuration:**
   ```bash
   export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317
   awf run my-workflow --verbose
   ```

   A non-empty project exporter or explicit `--otel-exporter` value takes precedence over this variable. Check `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` too: it takes precedence over `OTEL_EXPORTER_OTLP_ENDPOINT`.

3. **Verify service name:**
   - In Jaeger UI, the service dropdown lists all services that sent spans
   - If your service doesn't appear, the endpoint may not be receiving spans

### Network issues

If the OTLP endpoint is unreachable:
- Tracing failures are logged as warnings
- Workflow execution continues normally (NFR-003 graceful degradation)
- Spans are dropped silently to avoid blocking the workflow

Exporter initialization failures disable tracing and let the workflow continue. An invalid profile is a user error and stops the command before workflow execution.

### Too many spans

Large workflows (100+ steps) can generate thousands of spans. Most backends handle this efficiently, but if you experience performance issues:

1. Filter steps using `--dry-run` to verify the execution plan
2. Export to a local Jaeger instance first for development
3. Use backend sampling rules to reduce ingestion volume in production

## Performance

- **Overhead:** < 5% for workflows under 100 steps when tracing is enabled
- **Disabled (default):** No exporter is initialized when the flag, project config, and both endpoint environment variables provide no endpoint
- **Shutdown:** Pending spans are flushed within 5 seconds on process exit

## See Also

- [Audit Trail](/cli/user-guide/audit-trail.md) — Structured JSONL execution logs (complementary to tracing)
- [Commands Reference](/cli/user-guide/commands.md) — Full CLI flag documentation
- [OpenTelemetry Documentation](https://opentelemetry.io/docs/) — Advanced configuration and custom instrumentation
