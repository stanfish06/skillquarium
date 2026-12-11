# AGENTS.md — operating guide for agents

You have access to a curated library of **2,100+ agent skills** at `~/.agents/skills/`
(the `skills/` subtree of this repo, which is rooted at `~/.agents`). A *skill* is a folder with a `SKILL.md` holding battle-tested instructions for
a specific tool, library, or workflow. **Using a relevant skill is faster and more reliable
than improvising.** This file tells you how to find and use them.

## How skills reach you vs. what this vault is for

- **Loading is your agent's job.** Most agents surface skills through their own native
  mechanism (e.g. Claude Code loads every skill's name + description into context and matches
  on it). You usually don't need to look anywhere to *know a skill exists* — it's already
  available to invoke.
- **`./skillquarium install` wires them in.** It runs `npx skills add . -s '*' -g`, symlinking
  every skill in this repo into each agent's own skills folder so your native loader picks
  them up. The skill folders here are the single source of truth.
- **This vault is the query layer.** `~/.agents/` adds an Obsidian navigation layer on top of
  the raw skills — wrapper notes, per-domain maps, an index, a filterable table, aliases,
  tags — plus a knowledge graph and an embedding index that `./skillquarium query` searches.
  Reach for it when you want **comprehensive discovery** beyond your agent's built-in
  matching: searching by concept/synonym, browsing a whole domain, or finding every skill a
  multi-step workflow touches. For a quick single-skill match, your native mechanism is
  enough; for "what do we have across X?", query the vault.

---

## The two things to do before every task

1. **Look for a skill first.** Before writing code or running commands, check whether a
   skill already covers the task (see *Finding a skill* below). If one exists, read its
   `SKILL.md` and follow it — do not reinvent it from memory.
2. **Establish context before editing.** Don't code against a dependency, framework, or
   unfamiliar repo from assumptions. Pull the **real source** with `opensrc` and work from
   what's actually there (see *Establishing context*).

These two steps are cheap and prevent most wasted work. Do them at the start of a task and
again whenever you hit something unfamiliar.

---

## Finding a skill

Try these in order; stop when you have a match.

1. **Use what's already loaded.** Your agent's native skill mechanism has every installed
   skill's name + description available — match the task to one and invoke it (Skill tool /
   `/name`). This covers most cases. The skill's full instructions live at
   `~/.agents/skills/<name>/SKILL.md`.

2. **Query the vault** — when native matching isn't enough, when you need a *complete set* of
   skills rather than the single best match, or when you want everything related to a concept:

   ```bash
   cd ~/.agents
   ./skillquarium query "batch correct single cell data and find markers"
   ./skillquarium query "raw fastq to enriched pathways" --k 10 --json
   ```

   This is usually the right call for **multi-step work**. Native description matching ranks
   skills independently, so it reliably finds `scanpy` and just as reliably misses
   `harmonypy` and `pathway-enrichment` — high recall, incomplete answer. `query` fuses BM25
   over the skill graph, typo-tolerant filename matching, and semantic vectors from a local
   embedding model, then expands the fused hits along the graph's `chains_to` /
   `co_occurs_with` edges — so a query naming one step of a workflow surfaces the neighbouring
   steps too. Each result is tagged with the signals that found it, or with the edge that
   pulled it in, so you can judge it. `--explain` adds the per-signal ranks.

   For literal text — a function name, a flag, an error string — search the skill bodies
   instead:

   ```bash
   ./skillquarium grep "AnnData"      # ripgrep over skills/, grouped by skill
   ```

   Other query paths, still available:

   ```bash
   obsidian-cli search query="single cell batch correction" limit=8
   rg -li "batch correction|integration|harmony" ~/.agents/vault/notes
   ```

   The `*.md` files under `vault/notes/<domain>/` are one-line "wrapper" notes (description + domain +
   aliases) — the fast index. Read the underlying `<name>/SKILL.md` once you've picked one.

3. **Browse by domain.** [`vault/index.md`](vault/index.md) groups all skills into
   30-odd domains; [`vault/maps/`](vault/maps) has one note per domain and
   [`vault/notes/<domain>/`](vault/notes) holds the wrapper notes themselves;
   [`vault/skills.base`](vault/skills.base) is a filterable table. Coding work lives
   mostly in [`vault/maps/software-dev.md`](vault/maps/software-dev.md),
   [`vault/maps/cloud-devops.md`](vault/maps/cloud-devops.md), and
   [`vault/maps/security-auditing.md`](vault/maps/security-auditing.md).

4. **Not in the vault?** Search the open ecosystem with the `find-skills` skill or
   `npx skills find "<query>"`, then install with `npx skills add <owner/repo> -s <skill>`.

If nothing fits, proceed unaided — but say so, and consider whether the work is worth
capturing as a new skill (`skill-builder` / `writing-skills`).

---

## Establishing context

- **Read a dependency's real code** instead of guessing its API or behavior:

  ```bash
  rg "createServer" $(opensrc path express)        # npm
  cat $(opensrc path pypi:fastapi)/fastapi/routing.py   # PyPI; also crates:, owner/repo
  ```

  Pin a version with `pkg@1.2.3` when it must match what's installed. See
  [`skills/opensrc/SKILL.md`](skills/opensrc/SKILL.md).
- **Always read the chosen skill's full `SKILL.md`** before acting — the wrapper note is only
  a summary.

---

## Most important skills for coding tasks

Know these by name so you reach for them automatically.

### Context & grounding

- `opensrc` — read the actual source of any npm/PyPI/crate/GitHub dependency.
- `gh-cli` — authenticated GitHub access (PRs, issues, raw files) over ad-hoc curl.
- `find-skills` — discover & install skills you don't have yet.

### Plan & methodology

The Superpowers suite. Use these proactively, not just on request.

- `brainstorming` — before any feature/component/behavior change, to pin down intent.
- `writing-plans` → `executing-plans` — turn a spec into a reviewed, checkpointed plan.
- `test-driven-development` — write the failing test first; let it drive the code.
- `systematic-debugging` — for any bug, test failure, or surprise, before proposing a fix.
- `verification-before-completion` — run the checks and show evidence before claiming done.
- `using-git-worktrees` — isolate feature work from the current workspace.
- `requesting-code-review` / `receiving-code-review` — review discipline, both directions.
- `subagent-driven-development` / `dispatching-parallel-agents` — split independent work.

### Build, test & ship

- `modern-python` — project setup with uv/ruff/ty (pure-Python).
- `conda-bioconda` — reproducible Conda/Bioconda environments (compiled / bio tools).
- `pytest` — Python testing (fixtures, parametrize, coverage).
- `docker` — Dockerfiles, multi-stage builds, compose.
- `fastapi` — Python HTTP/JSON APIs.
- `github-actions-ci` — CI/CD workflows.

### Review, PR & security

- `check-pr` — resolve unresolved comments / failing checks / weak descriptions on a PR.
- `greploop` — iterate a PR through Greptile review until it's clean.
- `semgrep`, `codeql` — static analysis for bugs and vulnerabilities.
- `agentic-actions-auditor` — audit CI workflows that invoke AI agents for injection risks.

### Authoring skills

- `skill-builder` / `writing-skills` — when creating or editing a skill.

### Office files

- For any Word (`.docx`), Excel (`.xlsx`/`.csv`), or PowerPoint (`.pptx`) task,
  invoke `officecli-docx`, `officecli-xlsx`, or `officecli-pptx` before acting;
  use `officecli` for general or cross-format work.
- Also load the matching specialized skill when applicable:
  `officecli-academic-paper`, `officecli-data-dashboard`,
  `officecli-financial-model`, `officecli-pitch-deck`,
  `officecli-word-form`, `morph-ppt`, or `morph-ppt-3d`. Read inherited base
  skills when the scene-layer skill requires them.
- Follow the OfficeCLI skill's help-first and delivery/visual-validation rules;
  run `officecli help` rather than guessing command syntax or properties.

---

## Default loop for a coding task

1. **Skill check** — is there a skill for this? If yes, read its `SKILL.md` and follow it.
2. **Context** — `opensrc` the relevant dependency; read its real code.
3. **Plan** — for anything multi-step, `brainstorming` → `writing-plans`.
4. **Implement** — `test-driven-development`; isolate with `using-git-worktrees` if risky.
5. **Verify** — `verification-before-completion`: run tests/lint, show the output.
6. **Review** — `requesting-code-review`, or `check-pr`/`greploop` on the PR.

---

## Maintaining this library

- Skills are managed by the Vercel `skills` CLI; folders live in `skills/` and are never
  hand-edited by the navigation layer.
- Run `./skillquarium install` to symlink every skill here into each agent's skills folder so
  their native loaders pick them up. gstack, career-ops, and UI/UX Pro Max are optional
  extras: pass `--extras gstack`, `--extras career`, `--extras ui-ux`, or `--extras all` to
  install them (skipped by default).
- After adding/removing a skill, regenerate the wrappers, maps, index, and knowledge graph:
  `./skillquarium build` (see [`README.md`](README.md)).
- After a description changes, refresh the vectors `query` searches: `./skillquarium embed`.
  It needs the llama.cpp endpoint named in `.skill-vault/config.local.json`; without it
  `query` still runs on BM25, fuzzy matching, and the graph.
- `query` appends up to 5 skills found by BM25 over a trained BPE model's word pieces, after
  the regular results and tagged `[bpe #N]`. CI retrains that model when skills change; to do it
  locally, `./skillquarium tokenizer` needs the `skill-tokenizer` binary. Queries need neither.
- This `AGENTS.md` is the canonical guide; symlink or copy it to wherever each tool looks
  (e.g. a project root, or alongside your tool's global instructions).

### Editing and verifying a skill

Work in a clean checkout or isolated worktree so personal invocation toggles and unrelated
changes do not enter the PR. Read the complete `skills/<name>/SKILL.md` and the references
affected by the edit, then verify API and scientific claims against primary sources.

Keep fixes across the next upstream sync:

- For a skill in `.skill-lock.json` or `.skill-vault/data/renamed-skills.json`, record each
  local change as an exact `find`/`replace` entry in `.skill-vault/data/local-overrides.json`.
  The `find` text must stop matching after replacement so repeated applications remain
  unchanged.
- For a profile with `metadata.scientific-agents-profile: true`, use
  `.skill-vault/data/scientific-agent-patches.json` instead. Add its patch IDs under
  `metadata.local-patches` and preserve the importer's local-overlay provenance note.
- A locally authored skill without either source mechanism needs no import patch.

Run from the repository root after the edit:

```bash
git diff --check -- ':!skills/'
./skillquarium overrides --check
./skillquarium build
./skillquarium validate
```

`git diff --check` excludes `skills/` because skill markdown often ends lines with two
trailing spaces on purpose: that is a Markdown hard line break. Keep those spaces on lines you
edit rather than reformatting around them, and add no other trailing whitespace.

If the edit changes a skill's `name:` or `description:`, or adds, removes or renames a skill,
also regenerate the catalog/list test fixtures and run the tests, even when nothing else under
`.skill-vault/` changed. `bun test` compares every description against those fixtures, and the
gates above stay green while it fails:

```bash
bun run --cwd .skill-vault fixtures
bun test --cwd .skill-vault
```

Commit the regenerated `.skill-vault/test/fixtures/` files with the edit. If they conflict on a
rebase, take either side and run `fixtures` again rather than merging by hand.

Commit any navigation changes produced by `build` (a test checks that rebuilding the committed
vault changes nothing); do not edit generated `vault/` files by hand. Validation must report
zero violations. Its orphan-rate and stale-vector warnings are separate from violations; report
them rather than treating them as test results.
The CLI is Bun/TypeScript: `.skill-vault/build.py` is not a validation entry point.

If `.skill-vault/` changes, including its patch data or categories, also run the CI checks:

```bash
bun install --frozen-lockfile --cwd .skill-vault
bun run --cwd .skill-vault typecheck
bun run --cwd .skill-vault lint
bun test --cwd .skill-vault
```

The tests need case-sensitive temporary filenames. On a case-insensitive macOS volume,
set `TMPDIR` to a writable case-sensitive volume and use its canonical absolute path.
Exercise changed scripts and documented commands with representative local inputs; record
the command, expected result, actual result, and any unavailable external service in the PR.
When a new skill or description changes, run `./skillquarium embed` if the configured
endpoint is reachable; otherwise disclose stale vectors and verify lexical discovery.
