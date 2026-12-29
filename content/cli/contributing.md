---
title: "Contributing to AWF"
slug: "contributing"
source: "CONTRIBUTING.md"
---

Thank you for considering contributing to AWF (AI Workflow Framework CLI). This document explains how to contribute.

## Code of Conduct

This project follows the [Contributor Covenant](/cli/code-of-conduct.md). By participating, you agree to uphold this code.

## How Can I Contribute?

### Reporting Bugs

Before creating bug reports, check existing issues.

**Bug Report Template:**
- **Description**: Clear description of the bug
- **Steps to Reproduce**: Numbered steps
- **Expected Behavior**: What should happen
- **Actual Behavior**: What actually happens
- **Environment**: OS, Go version, AWF version

### Suggesting Features

Open an issue with:
- **Problem**: What problem does this solve?
- **Solution**: Proposed solution
- **Alternatives**: Other solutions considered

### Pull Requests

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Make your changes
4. Run tests (`make test`)
5. Run linter (`make lint`)
6. Commit with conventional commits (`feat: add amazing feature`)
7. Push to your fork (`git push origin feature/amazing-feature`)
8. Open a Pull Request

## Development Setup

```bash
# Clone your fork
git clone https://github.com/your-username/cli.git
cd cli

# Install dependencies
go mod download

# Build
make build

# Run tests
make test

# Format code
make format

# Run linter
make lint
```

### Prerequisites

- Go 1.23+
- golangci-lint (for linting)
- Make

## Style Guide

### Code Style

- Follow standard Go conventions (`gofmt`, `go vet`)
- Run `make lint` before committing
- Follow existing patterns in codebase
- Variable names should be complete words, concise but specific

### Architecture

This project follows Hexagonal/Clean Architecture:

```
Domain → Application → Infrastructure → Interfaces
```

- Domain layer has no external dependencies
- All other layers depend inward toward domain
- Use ports (interfaces) for external dependencies

### Code Quality Requirements

All pull requests must pass code quality checks before merge. See [Code Quality Documentation](/cli/development/code-quality.md) for detailed explanations.

**Required checks:**

1. **Linting**: `make lint` must pass with zero issues
   - 17 linters enforce Go best practices, security, and architecture rules
   - Use `make fix` to auto-fix issues where possible

2. **Formatting**: Run `make format` before committing
   - Runs `golangci-lint fmt` with the configured gofumpt and goimports rules

3. **Vetting**: `make vet` must pass
   - Official Go analyzer catches suspicious constructs

4. **Testing**: `make test` must pass
   - All unit tests pass with no failures

**PR Expectations:**
- CI pipeline shows all checks passing (green checkmarks)
- No linter warnings or errors
- Code formatted with gofumpt
- New code includes tests

If a linter rule is legitimately inappropriate for specific code, use `//nolint:lintername` with a comment explaining why.

### Commit Messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <subject>
```

**Types**: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `perf`

**Examples:**
- `feat(cli): add interactive mode`
- `fix(executor): handle timeout correctly`
- `docs(readme): update installation steps`

**Rules:**
- Max 50 characters for subject
- Imperative mood ("add" not "added")
- No period at the end

### Testing

- Write tests for new features
- Table-driven tests preferred
- Integration tests go in `tests/integration/`
- Run `make test-coverage` to check coverage

```go
func TestFeature(t *testing.T) {
    tests := []struct {
        name    string
        input   string
        want    string
        wantErr bool
    }{
        // test cases
    }
    for _, tt := range tests {
        t.Run(tt.name, func(t *testing.T) {
            // test implementation
        })
    }
}
```

## Project Structure

```
cmd/awf/           # CLI entry point
internal/
├── domain/        # Business logic, no external deps
├── application/   # Services orchestrating domain
├── infrastructure/# Concrete implementations
└── interfaces/    # CLI handlers
pkg/               # Public packages
tests/             # Integration tests
```

## Dependency Updates

AWF uses [Renovate](https://www.renovatebot.com/) for automated dependency updates. The repository extends `config:recommended` without local package grouping, scheduling, automerge, or pull request concurrency overrides. When reviewing Renovate pull requests:

1. **Version updates**: Review the changelog and test locally before approving
2. **CI failures**: Investigate whether the failure is dependency-related or a flaky test
3. **Configuration**: See [Renovate configuration](https://github.com/awf-project/cli/blob/main/renovate.json) for the current preset

To temporarily stop updates, comment `@renovatebot stop` on a Renovate PR. To resume, comment `@renovatebot start`.

## CLI Documentation Workflow

Guide and ADR changes for the CLI belong in the shared [AWF documentation portal](https://github.com/awf-project/documentation), under `content/cli/`. The CLI repository's `.awf/workflows/project-documentation.yaml` delegates this work to `hugo-product-documentation` with `product: cli`.

The workflow requires `issue` (a numeric ID or an uppercase `F`, `B`, `C`, or `D` followed by three digits, such as `F123`) and `kind` (`guides` or `adr`). Invalid values fail input validation. The optional `feature_state` input defaults to an empty string; the delegation does not pass it to the shared workflow. A successful call ends in `done`; a failed call ends in `failed`.

The repository's `.awf.yaml` sets `log_level: info` for its AWF runs. If you previously relied on this checkout's `debug` setting, set the log level explicitly when you need debug output.

## Review Process

1. Maintainers review within 1-2 weeks
2. Address feedback in new commits
3. Squash commits before merge (if requested)
4. Celebrate your contribution!

## Questions?

Open an issue with the `question` label.
