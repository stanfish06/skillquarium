# Chunk CLI Reference

Use this reference when the user asks for terminal-driven Chunk workflows.

## What `chunk-cli` Is For

- Initialize local projects for agent hooks and validation.
- Run configured validations before pushing.
- Plan changes and have them built through to a pull request with `chunk factory`.
- Manage Chunk authentication, sidecar environments (cloud microVMs for remote validation), and task execution from CLI.

## Requirements

- macOS, Linux, or Windows (arm64/x86_64).
- CircleCI personal API token available for cloud task and sidecar commands.

## Installation Steps

1. Install with Homebrew (macOS/Linux):
```bash
brew install CircleCI-Public/circleci/chunk
```
On Windows, download `chunk-cli_Windows_x86_64.zip` or `chunk-cli_Windows_arm64.zip` from [GitHub Releases](https://github.com/CircleCI-Public/chunk-cli/releases), extract it, and put `chunk.exe` on your `PATH`.
2. Verify install:
```bash
chunk --help
```
3. (Optional) Install shell completion:
```bash
chunk completion install
```
4. Authenticate dependencies you plan to use:
```bash
gh auth status
chunk auth login
```

## Quick-Start Commands

```bash
chunk init
chunk validate
chunk validate tests
chunk validate --list
chunk skill install
chunk sidecar create --name my-sidecar
chunk sidecar sync
chunk validate --remote
```

## Command Families

- `chunk auth login|signup|set|status|remove`
- `chunk config show|set`
- `chunk sidecar list|create|use|current|forget|exec|logs|add-ssh-key|ssh|sync|env|build|setup`
- `chunk sidecar snapshot create|get|list`
- `chunk init`
- `chunk validate [name]` (`--remote` runs on the active sidecar)
- `chunk skill install|list`
- `chunk task config|run`
- `chunk factory plan|bootstrap`
- `chunk completion install|uninstall`
- `chunk upgrade`

## Configure Cloud Tasks (`chunk task config`)

Use this flow when users want to run Chunk tasks in CircleCI cloud environments from CLI.

1. Export CircleCI token:
```bash
export CIRCLE_TOKEN=your-token-here
```
2. Collect required IDs:
- `org_id`: CircleCI app -> Organization Settings -> Overview
- `project_id`: CircleCI app -> Project Settings -> Overview
- `definition_id`: UUID from the target Chunk pipeline definition page
3. From repository root, run setup wizard:
```bash
chunk task config
```
4. Provide org/project IDs and at least one named definition (for example `dev` or `prod`).
5. Confirm `.chunk/run.json` is created.

Example `.chunk/run.json`:
```json
{
  "org_id": "<circleci-org-uuid>",
  "project_id": "<circleci-project-uuid>",
  "org_type": "github",
  "definitions": {
    "dev": {
      "definition_id": "<pipeline-definition-uuid>",
      "default_branch": "main"
    }
  }
}
```

Run cloud tasks after config:
```bash
# Use a named definition
chunk task run --definition dev --prompt "Fix the flaky test in auth.spec.ts"

# Override branch
chunk task run --definition dev --prompt "Refactor payment retries" --branch my-feature-branch

# Create a new branch
chunk task run --definition dev --prompt "Add type annotations" --new-branch

# Or use a raw definition UUID directly
chunk task run --definition 550e8400-e29b-41d4-a716-446655440000 --prompt "Fix flaky test"
```

## Environment Variables

- `ANTHROPIC_API_KEY`: optional for `init`; used by `factory` (or set `CLAUDE_CODE_OAUTH_TOKEN`).
- `GITHUB_TOKEN`: GitHub PAT (`repo` scope), optional; lets the chunk daemon follow your branches' pull requests.
- `CIRCLECI_TOKEN` (or `CIRCLE_TOKEN`): CircleCI personal API token for `sidecar` and `task`.
- `CIRCLECI_ORG_ID`: CircleCI organization ID, used instead of `--org-id`.

## Sidecar Notes

- Sidecars (formerly `chunk sandbox`) are available to all CircleCI customers, including free plans.
- When using sidecar commands, confirm auth and required tokens before execution.
- Prefer read-first commands (`list`, `current`, `auth status`) before mutating actions (`create`, `snapshot create`, task runs). `sidecar snapshot create` deletes the source sidecar after snapshotting it.

## Sources

- [Chunk CLI README](https://github.com/CircleCI-Public/chunk-cli/blob/main/README.md)
- [Chunk CLI command tree](https://github.com/CircleCI-Public/chunk-cli/blob/main/docs/CLI.md)
