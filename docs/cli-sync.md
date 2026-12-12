# Upstream sync and vendored bundles

How skills from other repositories stay current, and what to do when one does not.

`update-skills.yml` syncs every day and commits to master. [Architecture](architecture.md#upstream-sync) shows its steps. To run the chain yourself:

```bash
./skillquarium update --skip-embed     # drop the flag if you can reach the embedding endpoint
```

## What gets updated

| Skill | Updated by |
| --- | --- |
| In `.skill-lock.json` with `sourceType: github` | `npx skills update` |
| In `.skill-vault/data/renamed-skills.json` | `./skillquarium renamed` |
| In a vendored bundle below | Hand |
| In the detached list below | Nothing |
| Written here | Nothing |

`npx skills update` skips an entry whose `skillPath` no longer exists upstream. `./skillquarium drift` compares every entry with upstream and reports what is behind or missing.

## When the sync job is red

The job commits what worked before it fails, so check its output for the cause:

- **A quarantined skill.** Upstream rewrote text that a local fix depends on. The skill stays at its old version until you update its entry in `.skill-vault/data/local-overrides.json` against the new upstream text.
- **A failed update.** The skills CLI could not reinstall a lock entry. Check whether the skill moved or was renamed upstream. If the source repository is gone, [detach the skill](#detached-skills).
- **A failed rename sync.** The source could not be cloned or the folder could not be copied. The `renamed` step has the `FAILED` lines.

## Vendored bundles

| Bundle | Upstream | Vendored |
| --- | --- | --- |
| MATLAB Agentic Toolkit, 6 base groups, 30 skills | [matlab/matlab-agentic-toolkit](https://github.com/matlab/matlab-agentic-toolkit) @ `9556aee` | 2026-07-26 |
| 503 scientific expert profiles and `scientific-agents` | [K-Dense-AI/scientific-agents](https://github.com/K-Dense-AI/scientific-agents) @ `896ed6ed` | 2026-06 |

To update the expert profiles, import a local checkout. This applies `.skill-vault/data/scientific-agent-patches.json` again:

```bash
git clone https://github.com/K-Dense-AI/scientific-agents /tmp/scientific-agents
./skillquarium import scientific-agents /tmp/scientific-agents
```

To update the MATLAB toolkit, copy its group folders over `skills/matlab-*/` and keep each `LICENSE.md`.

## Detached skills

The source repository of these skills no longer exists. They have no `.skill-lock.json` entry, so the sync skips them, and they are edited here directly.

| Skill | Came from | License in `SKILL.md` | Detached |
| --- | --- | --- | --- |
| `cellpose-cell-segmentation` | `jaechang-hits/sciagent-skills` | BSD-3-Clause | 2026-12-12 |
| `snakemake-workflow-engine` | `jaechang-hits/sciagent-skills` | MIT | 2026-12-12 |

To detach another skill, delete its lock entry and add a row here. Keep its folder.
