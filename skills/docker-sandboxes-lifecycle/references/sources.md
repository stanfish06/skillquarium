# Sources

## Local pinned source (repository docker/sandboxes, commit df5c96ba60484fa2c375469dbac912c205da6c37)

Paths below are relative to the repository root.

- `AGENTS.md` — repository-level agent instructions, isolated `--app-name` testing rule.
- `README.md` — `sbx login` / `sbx run claude` quick-start; pointer to docs.docker.com/ai/sandboxes/.
- `cli-plugin/commands/run.go` — `resolveCloneWorkdirForExistingSandbox` (reattach `--clone`: no-op only on an existing clone-mode sandbox; errors on a plain/bind-mounted sandbox or a legacy worktree sandbox missing its label), `warnDeprecatedRunPositionalName` (bare `sbx run NAME` prints a deprecation warning but is still accepted — `legacyPositionalAttach`), `directLookupCandidate`/`legacyPositionalAttach` wiring in `executeRun`.
- `cli-plugin/commands/create.go` — `validateCloneOptions` (the four `--clone` preconditions: explicit workspace path, inside a Git repository, not a Git worktree, `.git` a real directory not a file/submodule pointer), `addCreateAgentSubcommand` (`:ro` semantics: "holds that one path out of reach inside a workspace the sandbox can otherwise write" — a write restriction, not a read restriction).
- `cli-plugin/commands/rm.go` — `warnUnsavedCloneChanges` (the exact `git fetch sandbox-<name>` / `refs/remotes/sandbox-<name>/*` vs. survivor `refs/sandboxes/<name>/*` / `git branch <local> refs/sandboxes/<name>/<branch>` recovery text), `removeAll`/`removeByNameConfirmedWithSecretRemoval` (confirmation-prompt and `--force` semantics for `sbx rm`/`sbx rm --all`), `errRemovalDeclined`.
- `cli-plugin/commands/root.go` — `rootFlags` (`--app-name`, hidden persistent flag, "Storagekit application name for isolated daemon instance"), `commandsWithoutDaemon`/`needDaemonAutoStart` (daemon-free commands).
- `docs/yml/sbx_ls.yaml` — agent/status/published-ports/workspace listing,
  `--json`, and `-q`/`--quiet` (sandbox names only).
- `docs/yml/sbx_stop.yaml` — stops one or more sandboxes without removing
  them; retains state for restart with `sbx run`.
- `docs/yml/sbx_exec.yaml` — starts a stopped sandbox before execution;
  local exec flags `-i`, `-t`, `-u`, `-w`, `-e`, and `--env-file`.
- `docs/yml/sbx_cp.yaml` — exactly one of SRC/DST must be `SANDBOX:PATH`;
  the other is local, and sandbox-to-sandbox copies are unsupported.
- `docs/yml/sbx_port.yaml` — `sbx port ls`, `sbx port publish`, and
  `sbx port unpublish` manage existing bindings. The older `sbx ports`
  command is deprecated.
- `docs/yml/sbx_create.yaml` / `docs/yml/sbx_run.yaml` — `-p`/`--publish`
  applies at creation only; run's flag explicitly says reattach ignores it
  and directs users to `sbx port publish`.
- `docs/yml/sbx_prune.yaml` — current, pinned-source usage text: `--filter until=TIMESTAMP` ("stopped before TIMESTAMP... RFC 3339 timestamp, Unix timestamp, or Go duration relative to now, e.g. until=168h"), not `since=`.

## Captured standalone CLI help, cross-checked against v0.57.0

The v0.57.0 release binary's `sbx <cmd> --help` output was checked without
starting a daemon. It differs from the older pinned source in several
user-facing details, so current v0.57.0 help takes precedence here:

- `sbx run --help` lists `-d, --detach`; `--detached` is rejected.
- The built-in agent list is `claude`, `codex`, `copilot`, `cursor`, `devin`,
  `docker-agent`, `droid`, `kiro`, `opencode`, and `shell`; `gemini` is no
  longer built in.
- `sbx prune --help` supports only `--filter until=TIMESTAMP`; `since=` is
  not a current spelling.
- `sbx exec --help` lists `-i`, `-t`, `-u`, `-w`, `-e`, `--env-file`, and
  `--no-progress`; it explicitly says exec sessions cannot detach and does
  not list `--privileged`.
- `sbx port ls`, `sbx port publish`, and `sbx port unpublish` are the current
  port-management commands. `sbx ports` remains as a deprecated alias-like
  command whose help directs users to `sbx port` subcommands.
- `sbx create --help` and `sbx run --help` both state that `-p`/`--publish`
  applies only at creation and is ignored on reattach.
- The v0.57.0 release notes (github.com/docker/sbx-releases, tag v0.57.0)
  state that local sandboxes now reject a new mount that overlaps the
  credentials bindings directory, read-only or not, including through a
  parent directory. They also mark sandbox kit formats v1 and v2 deprecated
  in favor of v3.

## Not verified / explicitly excluded

- `sbx --cloud` (Docker Cloud Sandboxes) flags appear in the generated
  reference as inherited options but are out of scope for this skill, which
  covers the local daemon only; not exercised or asserted beyond noting
  their existence.
- No docs.docker.com URL beyond the canonical product page
  (https://docs.docker.com/ai/sandboxes/) is cited here: this review did not
  independently fetch any deeper docs.docker.com page, so no more specific
  URL is asserted as a source for any rule above. Every rule above traces to
  a repository path and/or a captured `--help` output, not to a fetched
  docs page.
