# TUI and toggles

How to choose which skills an agent may load on its own.

A disabled skill stays installed and you can still invoke it by name. The agent no longer loads its description automatically, so it takes no context.

## States

| State | Meaning |
| --- | --- |
| `enabled` | Claude Code and Codex may both invoke the skill on their own |
| `disabled` | Both need an explicit invocation |
| `mixed` | The two settings differ. Toggling turns both on |
| `error` | The metadata is malformed. Repair it before toggling |

A toggle writes `disable-model-invocation` in `SKILL.md` for Claude Code and `policy.allow_implicit_invocation` in `agents/openai.yaml` for Codex. When last tested, on 2026-08-09, Claude Code and Pi followed the setting and Codex did not do so reliably. Running GPT models through Pi works around that.

## TUI

`./skillquarium` opens the interface. Switch tabs with Tab, `1` and `2`, or a click.

- **Skills.** Lists every skill with its state and Tier 1 score. In the score column, green passed, red failed and yellow is incomplete. `*` means the skill changed after the scan and `-` means it was never scanned.
- **Benchmarks.** Shows the results of [eval runs](../eval/README.md).

| Key, in the Skills tab | Action |
| --- | --- |
| `/` | Search |
| Arrows, `J`, `K` | Move |
| `M` | Mark or unmark the row |
| `C`, `X`, Space | Toggle Claude Code, Codex, or both, for the marked rows or the current one |
| Enter | Open the details. `Q`, Esc or Enter closes them |
| `F`, `G` | Next status filter, next category. Shift goes back |
| Ctrl-S, Ctrl-R | Save all states, reload them |
| Ctrl-P | Reset before a commit |
| `Q`, Esc | Quit |

When the marked rows have different states, toggling turns them all on. If all are on, it turns them all off.

## Commands

```bash
./skillquarium list
./skillquarium preview scanpy
./skillquarium disable academic-paper atac-seq
./skillquarium enable --product claude academic-paper   # or --product codex
./skillquarium toggle academic-paper
./skillquarium tui --query "single cell"
```

## Saving states and committing

`save` writes every state to `.skill-vault/data/skill-toggle-state.json`. `load` applies that file again.

Committed skills are always on. Before you commit from a checkout with toggles, run `./skillquarium pre-commit-reset`. It saves your states, then turns every skill on. Run `./skillquarium load` afterwards to get them back. The snapshot file is tracked, so leave it out of the commit.
