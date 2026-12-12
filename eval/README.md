# Skill eval suite

Generates code with and without a skill in the system prompt, gates it, scores traits, benchmarks.

```bash
./skillquarium eval selftest     # offline: fixtures, config ids, reference solutions through every gate
./skillquarium eval              # run
./skillquarium eval replay       # re-score the last run offline
./skillquarium eval report [id]
./skillquarium eval runs
```

`runs/` is gitignored; a round worth keeping is copied into `archive/`.

## Report columns

| Column | Meaning |
| --- | --- |
| `compiled` | Compiled and passed the tests, out of the total |
| `skill%` | Share of the traits the skill prescribes that the code has |
| `full%` | Share of all the task's traits that the code has |
| `trunc` | Generations that hit the output cap |
| `err` | Gateway or tool failures |
| `think` | Median reasoning tokens |

`delta` is the score with the skill minus the score without it, in percentage points.

## Tier 1 static checks

`./skillquarium eval tier1` runs [SkillEvaluator](https://github.com/NVIDIA/SkillEvaluator)
Tier 1 (`skillevaluator tier1 --no-llm`) on skills under `skills/`, pinned in
`.skill-vault/src/eval/tier1.ts` to NVIDIA main at `c6e2d020` until the PII-scan hang fix
from NVIDIA/SkillEvaluator#684 ships in a release after 0.9.0. It needs uv and git, but
not this suite's mise toolchain or an API key. The evaluator fetches its pinned SkillSpector
and Gitleaks on first use.

```bash
./skillquarium eval tier1 opensrc scanpy          # named skills
./skillquarium eval tier1 --changed origin/master # skills changed since the merge base
./skillquarium eval tier1 --all --jobs 8          # every skill, about 17 s each per job
```

Each run writes full JSON/HTML reports to `eval/tier1/reports/<timestamp>/` (gitignored) and
merges one line per skill into `eval/tier1/results.jsonl`, which the TUI's Tier 1 column reads.
A line records the skill's git tree hash. The TUI marks a result stale when that hash matches
neither the committed skill folder nor the working tree, so uncommitted invocation toggles do
not mark CI results stale. Pass `--no-record` to leave the results file alone.

The checks are advisory. A failing skill exits 0, and only an evaluator that writes no
report exits 1. `.github/workflows/skill-tier1.yml` runs the same command:

- On pull requests it scans changed skills and writes the summary table to the job summary.
  Reports go to the `tier1-reports` artifact.
- Run it manually from the Actions tab to sweep every skill in 16 shards. The `record` job
  merges the shards with `--merge` and commits `results.jsonl` to master.
