# eval

Measures whether a skill changes the code a model writes: it generates code with and without the skill, compiles and tests it, scores traits and benchmarks it. Read `eval/README.md` for the commands and `docs/architecture.md` (Modules) for how `./skillquarium eval` calls this folder. Tier 1 static checks run from `.skill-vault/src/eval/`, not from here; record D11 in `docs/design.md` covers them.

## Layout

- `src/config.ts`: the model, the repetitions and the skill and task pairs of a run.
- `src/run.ts`, `src/score.ts`, `src/report.ts`: generate and gate, score traits, write the report.
- `bench/`: one module per language that compiles, tests and benchmarks generated code.
- `skills/`: one `skill.ts` per skill under evaluation. The folder name must equal its `id`.
- `tasks/`: one `task.ts` and `prompt.md` per task, under the same naming rule.
- `archive/`: runs worth keeping. `runs/` is git-ignored.
- `tier1/results.jsonl`: Tier 1 results, recorded by CI.

## Rules

- `./skillquarium eval` with no subcommand starts a run and spends API credits. Confirm the cost first.
- Run `./skillquarium eval selftest` after changing a task, trait or gate. It calls no model.
- Every trait needs a `fixture` with one sample that satisfies it and one that violates it. Scoring refuses to start if either is misclassified.
