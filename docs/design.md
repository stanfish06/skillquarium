# Design decisions

Each record states the context, the decision, the alternatives considered and the consequences. `docs/architecture.md` shows how the pieces fit together. To change a decision, edit its record and say what replaced what. `agentdoc index` rebuilds the table below from the records.

| ID | Decision | Instead of |
| --- | --- | --- |
| D1 | The repo root is the skills CLI home | A repo elsewhere, synced by copying |
| D2 | Skill folders stay flat and the vault is generated | Links and domain folders inside `skills/` |
| D3 | One Bun and TypeScript CLI | Python and shell scripts |
| D4 | Local fixes to upstream skills are recorded as patches | Editing the skill alone |
| D5 | Renamed skills are synced outside the lock file | Entries in `.skill-lock.json` |
| D6 | One bad skill does not block the daily sync | Failing at the first error |
| D7 | Queries never call a model | Embedding the query text |
| D8 | BPE matches are appended, not fused | Fusing BPE into the ranking |
| D9 | Embeddings are committed and refreshed by hand | An `embed` step in CI |
| D10 | Toggles are personal state | Committing toggles |
| D11 | Tier 1 checks are advisory | Gating pull requests on the score |
| D12 | The knowledge graph is one JSON file with sourced edges | An OWL ontology with a reasoner |
| D13 | Project docs live in docs/ | Everything in the README and root `AGENTS.md` |

## D1. The repo root is the skills CLI home

Context: The Vercel skills CLI installs global skills in `~/.agents/skills` and records their sources in `~/.agents/.skill-lock.json`.

Decision: This repo is `~/.agents`. The CLI updates tracked files in place, and CI links `$HOME/.agents` to its checkout.

Alternatives:

- A repo elsewhere, synced by copying: every update would need a snapshot copied in and back out.

Consequences: A personal checkout holds live state, so repo work belongs in a separate worktree. The skills CLI will not link skills that already sit in its own store, so `install` links them into Claude Code itself.

## D2. Skill folders stay flat and the vault is generated

Context: Upstream owns most skill folders and replaces them on update. People and agents still need domains, links and search.

Decision: `skills/` is a flat list with nothing added for navigation. `build` generates `vault/` from it.

Alternatives:

- Links and domain folders inside `skills/`: the skills CLI expects a flat store, and a sync would overwrite the additions.

Consequences: A description change also changes generated files. `build` must be repeatable to the byte, and CI checks that it is.

## D3. One Bun and TypeScript CLI

Context: Until September 2026 the tooling was a set of Python and shell scripts, such as `build.py`, `skill_toggle.py` and `install-skills.sh`.

Decision: `./skillquarium` is the only entry point, written in TypeScript and run by Bun.

Alternatives:

- Python and shell scripts: `2c2ee30d3` removed them. It records that the port's output matched and does not say why the port was made.

Consequences: Bun 1.4 or later is required, because the lockfile is version 2. Some code keeps Python's output format so that generated files stayed identical.

## D4. Local fixes to upstream skills are recorded as patches

Context: An update replaces the whole skill folder, which silently reverted fixes that had been merged here (#665).

Decision: Each fix is an exact find and replace entry in `.skill-vault/data/local-overrides.json`, or in `.skill-vault/data/scientific-agent-patches.json` for an imported expert profile. Every sync applies them again.

Alternatives:

- Editing the skill alone: the next sync reverts it.

Consequences: The find text must stop matching once the fix is applied. When upstream rewrites that text, someone has to derive the entry again. `overrides.yml` checks the entries on every pull request that touches a skill.

## D5. Renamed skills are synced outside the lock file

Context: The skills CLI matches a lock entry's name against upstream's `name:` field, so a skill installed under another name never updated (#827).

Decision: Renamed skills live in `.skill-vault/data/renamed-skills.json`. `./skillquarium renamed` copies each changed upstream folder over the local one and sets its name.

Alternatives:

- Entries in `.skill-lock.json`: the CLI cannot update them.

Consequences: Use `./skillquarium add` for a skill that gets a new name, and `npx skills add` for one that keeps its own.

## D6. One bad skill does not block the daily sync

Context: The sync makes one commit. From 2026-08-30 to 2026-10-05, problems in a few skills stopped every update from landing.

Decision: CI runs `overrides --quarantine`. A skill whose patch no longer applies goes back to its committed folder and lock entry, the rest commits, and the job then fails with that skill named.

Alternatives:

- Failing at the first error: it discarded hundreds of good updates because of a few bad ones.

Consequences: A red sync job can still have committed. Quarantine discards uncommitted edits in those skills, so the local `update` command does not use it.

## D7. Queries never call a model

Context: The embedding endpoint is on a private network and is often unreachable.

Decision: `query` ranks with BM25 and fuzzy matching. It uses vectors only to find skills close to ones it already found, reading them from the committed index. The query text is never embedded.

Alternatives:

- Embedding the query text: search would fail or wait whenever the endpoint is down.

Consequences: Search works offline and in CI. A query worded differently from every skill description gets only weak word-piece matches.

## D8. BPE matches are appended, not fused

Context: Word pieces match forms that whole words miss, such as binary and binaries. They also give false hits: rowbinary shares a piece with them.

Decision: `query` adds up to `query.bpeExtra` skills after the regular list, tagged `[bpe #N]`.

Alternatives:

- Fusing BPE into the ranking: its false hits would push better results down.

Consequences: The regular results do not change when BPE is on. On the 40-query eval set, recall was 0.904 with BPE and 0.871 for the regular list at the same length (`c3450203e`). The vocabulary size was chosen on that set, so it is not a held-out result. At its introduction the addon cost about 190 ms per query.

## D9. Embeddings are committed and refreshed by hand

Context: GitHub-hosted runners cannot reach the embedding endpoint, and skills change every day.

Decision: `vault/embeddings/` is in git. Someone with access runs `./skillquarium embed`, and `validate` reports stale vectors as a warning.

Alternatives:

- An `embed` step in CI: it would fail on every run.

Consequences: New skills have no vector until the next refresh. Do not add an embed step to a workflow.

## D10. Toggles are personal state

Context: Turning a skill off edits tracked files, because Claude Code and Codex read the setting from the skill folder.

Decision: Committed skills are always on. `pre-commit-reset` saves your states and removes the fields, and `load` puts them back. The graph, the vectors and their hashes ignore the toggle fields.

Alternatives:

- Committing toggles: one person's choices would apply to everyone who pulls.

Consequences: A checkout in daily use has many modified files. Switching a skill off does not make its vector stale or change the graph.

## D11. Tier 1 checks are advisory

Context: Most skills come from upstream and miss SkillEvaluator's conventions, such as `metadata.author` and strict semantic versions.

Decision: A failing skill leaves the job green. The job fails only when the evaluator produces no report.

Alternatives:

- Gating pull requests on the score: it would block them on content that nobody here owns.

Consequences: The results are only useful if someone reads them, in the job summary or the TUI's Tier 1 column.

## D12. The knowledge graph is one JSON file with sourced edges

Context: An earlier graph linked two skills only when one description contained the other's name. That left 920 of 1,818 skills with no link.

Decision: `build` writes `vault/graph/graph.json`. Edges have a type and a provenance: asserted, observed, extracted, inferred or proposed. Search follows only the levels that `.skill-vault/ontology/schema.json` marks retrievable.

Alternatives:

- An OWL ontology with a reasoner: it needs a Java toolchain, and the graph needs only simple forward rules.

Consequences: The direction of a workflow step comes from people, mainly through `vault/recipes/`, because extracting it with patterns gave wrong answers. The RDF export was removed in `2c2ee30d3`.

## D13. Project docs live in docs/

Context: `40588c29d` deleted the planning documents and git-ignored `docs/`. The README and root `AGENTS.md` then grew to 156 and 268 lines.

Decision: Root `docs/` is tracked again and follows the agentdoc layout. This replaces the rule that kept it out of git.

Alternatives:

- Everything in the README and root `AGENTS.md`: an agent loads all of it for any task.

Consequences: `docs/` inside skill folders is still ignored unless it was already tracked. Plans and working notes stay out; only the current state and its reasons belong here.
