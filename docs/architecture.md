# Architecture

How the parts of Skillquarium fit together. The reasons behind each choice are records in `docs/design.md`; this file says what exists and how it connects.

## Scope

The repo stores agent skills, links them into each agent's skills folder, and generates a navigation layer and a search index from them. Agents load and run the skills; nothing here runs a skill, and no server is part of the system.

```mermaid
flowchart LR
    upstream["upstream GitHub repos"] -->|"update-skills.yml, daily"| skills["skills/"]
    local["local edits and patches"] --> skills
    skills -->|"skillquarium build"| vault["vault/"]
    skills -->|"skillquarium install"| agents["agents' skills folders"]
    vault -->|"skillquarium query"| agent["agent or person"]
    vault -->|"Obsidian"| agent
```

## Modules

| Module | Stack | Owns |
| --- | --- | --- |
| `skills/` | Markdown, plus scripts some skills ship | One folder per skill. The source of truth for everything generated |
| `.skill-vault/` | Bun, TypeScript | The `skillquarium` CLI, the TUI and their input data |
| `vault/` | Generated Markdown and JSON, hand-written recipes | Notes, domain maps, index, graph, vectors, tokenizer |
| `eval/` | Bun, TypeScript, mise, Nix | Code-generation evals, and the recorded Tier 1 results |
| `.github/workflows/` | GitHub Actions | Upstream sync, rebuilds and pull request checks |

`./skillquarium` is a shell launcher. It installs the CLI's dependencies when `bun.lock` changes, then runs `.skill-vault/src/cli.ts`. `./skillquarium eval` starts `eval/src/cli.ts` through mise, except `eval tier1`, which runs inside the CLI.

## Contracts

| Boundary | Defined in |
| --- | --- |
| Skill metadata | YAML frontmatter of each `SKILL.md`, read by `.skill-vault/src/catalog/frontmatter.ts` |
| Automatic invocation, Claude Code | `disable-model-invocation` in `SKILL.md` |
| Automatic invocation, Codex | `policy.allow_implicit_invocation` in the skill's `agents/openai.yaml` |
| Upstream source of a skill | `.skill-lock.json`, or `.skill-vault/data/renamed-skills.json` for a renamed skill |
| Knowledge graph | `.skill-vault/src/kg/types.ts`, with relations in `.skill-vault/ontology/schema.json` |
| Embedding server | The llama.cpp `/v1/embeddings` API, called only by `embed` |
| CLI configuration | `.skill-vault/src/config.ts` |

Configuration layers, lowest to highest: schema defaults, `.skill-vault/config.json`, the git-ignored `.skill-vault/config.local.json`, then environment variables. A misspelled key is an error.

## Storage

Everything is a file in git.

| Path | Written by |
| --- | --- |
| `skills/` | The skills CLI, `renamed`, `overrides`, `soften`, toggles, people |
| `.skill-lock.json` | The skills CLI |
| `.skill-vault/data/local-overrides.json`, `.skill-vault/data/scientific-agent-patches.json` | People, when they fix an upstream skill |
| `.skill-vault/data/renamed-skills.json` | `add`, `renamed` |
| `.skill-vault/data/skill-toggle-state.json` | `save`, `pre-commit-reset` |
| `.skill-vault/ontology/`, `.skill-vault/observations/` | People. Graph vocabulary, and logged usage episodes |
| `vault/notes/`, `vault/maps/`, `vault/index.md`, `vault/graph/graph.json` | `build` |
| `vault/embeddings/` | `embed`, on a machine that can reach the endpoint |
| `vault/tokenizer/tokenizer.json` | `tokenizer`, normally from `retrain-tokenizer.yml` |
| `vault/recipes/` | People. The graph reads its ordered steps from here |
| `eval/tier1/results.jsonl` | `eval tier1`, normally from `skill-tier1.yml` |

## Flows

### Upstream sync

`update-skills.yml` runs every day at 06:17 UTC. `./skillquarium update` runs a similar chain locally; it stops at the first failed step after the fetch and does not quarantine.

```mermaid
sequenceDiagram
    participant CI as update-skills.yml
    participant U as upstream repos
    participant S as skills/
    participant V as vault/
    CI->>U: npx skills update -g, then skillquarium renamed
    U-->>S: changed skill folders
    CI->>S: overrides --quarantine, soften
    CI->>V: build --prune, validate
    CI->>CI: regenerate fixtures, bun test
    CI->>CI: commit to master, dispatch skill-tier1.yml
    CI->>CI: drift report, fail if a skill did not update or was quarantined
```

### Push to master

`rebuild-index.yml` runs `build`, `validate`, the fixtures step and the tests, then commits what changed. `retrain-tokenizer.yml` retrains the BPE model and `skill-tier1.yml` scans the changed skills. The workflows that commit share the `vault-write` concurrency group, except the tokenizer, whose one output file no other workflow writes.

### Query

`query` ranks skills with BM25 over the graph and with fuzzy path matching, then fuses the two rankings. It expands the result along graph edges and to skills whose stored vectors are close, then appends BPE matches. `docs/cli-search.md` has the options.

## Failure handling

| Failure | What happens |
| --- | --- |
| One upstream skill fails to update | The rest of the sync commits, then the job turns red |
| A recorded fix no longer applies | That skill is restored to its committed version and named in the job output |
| A skill cannot be restored | The sync stops before committing |
| The embedding endpoint is unreachable | `embed` fails. `query` is unaffected and `validate` warns about stale vectors |
| Vectors or the tokenizer model are missing | `query` drops that signal and says so on stderr |
| `install` finds uncommitted edits | It restores them after the skills CLI runs. It warns about files too large to copy |
