# Skillquarium

A library of 2,200+ agent skills, installed at `~/.agents`, with a Bun CLI that searches, toggles, syncs and validates them. A skill is a folder `skills/<name>/` whose `SKILL.md` holds instructions for one tool, library or workflow.

## Before every task

1. Look for a skill. Match the task against the skills your agent already loaded. If nothing fits, or the task spans several steps, run `./skillquarium query "<task in plain words>"` from `~/.agents`. Read the chosen `SKILL.md` in full and follow it.
2. Read the real source of any dependency or unfamiliar repo before coding against it: `rg "createServer" $(opensrc path express)`.

If no skill fits, say so and go on. `docs/skills-using.md` covers the other ways to search, the skills worth knowing by name and the default loop for a coding task. For any Word, Excel or PowerPoint file, read its Office files section first.

## Working on this repo

Read `docs/architecture.md` for how the parts connect, `docs/design.md` for design decisions, `docs/testing.md` for the checks and `docs/AGENTS.md` for the documentation standard. Read a module's `AGENTS.md` before editing in it.

- `.skill-vault/AGENTS.md`: the `skillquarium` CLI and the data it reads (Bun, TypeScript).
- `eval/AGENTS.md`: the skill eval suite (Bun, TypeScript, mise, Nix).

Two folders hold content and have no `AGENTS.md`:

- `skills/`: the skills. Read `docs/skills-editing.md` before adding, editing, renaming or removing one.
- `vault/`: `./skillquarium build` generates the notes, maps, index and graph. Do not edit those by hand. `vault/recipes/` is written by hand.

## Rules

- Work in a clean checkout or a separate worktree, so personal skill toggles and unrelated changes stay out of the commit.
- Record every local edit to an upstream skill as a patch, or the next sync reverts it (D4 in `docs/design.md`).
- Check API and scientific claims in a skill against primary sources.
- Run the checks in `docs/testing.md` that match what you changed. Report the orphan-rate, broken-link and stale-vector warnings from `./skillquarium validate` separately from failures.
## Commits and pull requests

Commits use Git's configured author and committer identities, with no `Co-authored-by:` trailers for AI agents or models. Pull request descriptions do not end with a `Generated with ...` line. In the pull request, record each command you ran, the expected and actual result, and any external service you could not reach.
