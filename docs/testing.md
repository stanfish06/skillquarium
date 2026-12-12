# Testing

Which checks to run for a change, and what CI runs. Run commands from the repo root.

## Workflow

| You changed | Run |
| --- | --- |
| A skill's text | `./skillquarium overrides --check`, `./skillquarium build`, `./skillquarium validate` |
| A skill's `name:` or `description:`, or added, removed or renamed a skill | The row above, then `bun run --cwd .skill-vault fixtures` and `bun test --cwd .skill-vault` |
| Anything in `.skill-vault/`, its data included | `make check` |
| A task, trait or gate in `eval/` | `./skillquarium eval selftest` |
| A document or an `AGENTS.md` | `make docs` |

Also run `git diff --check -- ':!skills/'`. It leaves out `skills/` because skill markdown often ends a line with two spaces on purpose: that is a Markdown line break. Keep those spaces on lines you edit and add no other trailing whitespace.

Commit what `build` and `fixtures` change together with the edit. If the fixtures conflict on a rebase, take either side and run `fixtures` again instead of merging by hand.

## Layers

| Layer | Tool | Covers | Command |
| --- | --- | --- | --- |
| Types | tsc | `.skill-vault/` | `bun run --cwd .skill-vault typecheck` |
| Lint | Biome | `.skill-vault/src`, `.skill-vault/test` | `bun run --cwd .skill-vault lint` |
| Unit and golden | bun test | The CLI, the TUI, and Python shipped in a few skills | `bun test --cwd .skill-vault` |
| Patches | `overrides` | Every recorded local fix still applies | `./skillquarium overrides --check` |
| Graph | `validate` | Graph shape, competency questions, stale vectors, broken links | `./skillquarium validate` |
| Retrieval | `query --eval` | Search quality on 40 labelled queries | `./skillquarium query --eval` |
| Static skill checks | SkillEvaluator | One skill's structure and risk findings | `./skillquarium eval tier1 <skill>` |
| Docs | agentdoc | Links, paths, section and decision references | `make docs` |

`validate` must report no FAIL rows. WARN and NOT_YET rows pass. The golden fixtures hold the output of `catalog` and `list`, which includes every description, so `bun test` fails on a changed description while the other checks stay green.

## Continuous integration

| Workflow | Runs on | Checks |
| --- | --- | --- |
| `ci.yml` | Changes to `.skill-vault/` or the launcher, outside master | Types, tests, `build` leaves the vault unchanged, `validate` |
| `overrides.yml` | Pull requests that touch skills or the CLI | `overrides --check` |
| `skill-tier1.yml` | Pull requests that touch skills | Tier 1, advisory |
| `rebuild-index.yml` | Pushes to master | `build`, `validate`, tests, then commits |

Lint and the docs check do not run in CI, so run them locally.

## Environment

- The launcher installs the CLI's dependencies on first use. To install them directly, run `bun install --frozen-lockfile --cwd .skill-vault`.
- The tests need a case-sensitive temporary folder. On a case-insensitive macOS volume, set `TMPDIR` to the canonical absolute path of a writable folder on a case-sensitive volume.
- Install ripgrep. Without it, the `grep` tests cover only the fallback.
- `eval` needs mise, and Nix for the C, C++ and C# tasks. A real run also needs `AI_GATEWAY_API_KEY`.

## Rules

- A bug fix comes with a test that fails before the fix.
- Regenerate fixtures only when the output was meant to change, and read the diff.
- Try changed scripts and documented commands with realistic local input before opening a pull request.
