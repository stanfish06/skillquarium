# .skill-vault

The `skillquarium` CLI and the data it reads. Read `docs/architecture.md` (Modules, Contracts, Storage) and record D3 in `docs/design.md`, then the row for your task:

| Task | Read |
| --- | --- |
| `query`, `grep`, `embed`, `tokenizer` | `docs/cli-search.md`, records D7 to D9 |
| TUI, toggles, snapshots | `docs/cli-tui.md`, record D10 |
| `update`, `renamed`, `overrides`, `import` | `docs/cli-sync.md`, records D4 to D6 |
| `build`, `validate`, the knowledge graph | records D2 and D12 |
| `eval tier1` | `eval/README.md` (Tier 1 static checks), record D11 |

## Layout

- `src/cli.ts`: parses `--root` and `--json`, then loads one command module.
- `src/config.ts`: config schema and layers.
- `src/catalog/`: finds skills and reads their frontmatter; the other folders build on it.
- `src/build/`, `src/kg/`: navigation notes, knowledge graph, `validate`.
- `src/search/`, `src/embed/`, `src/tokenizer/`: `query`, `grep`, vectors, the BPE model.
- `src/update/`, `src/import/`, `src/install/`: upstream sync, profile import, linking into agents.
- `src/toggle/`, `src/tui/`: invocation states and the OpenTUI interface.
- `data/`, `ontology/`, `observations/`: inputs, described in `docs/architecture.md` (Storage).

## Rules

- `./skillquarium build` on an unchanged tree must change no bytes. CI fails if it does.
- Output that gets committed must not depend on local toggles or installed extras (D10).
- A new skill id goes in `extraAssignments` in `src/build/categories.json`, else it lands in Uncategorized.
- Run `bun run typecheck`, `bun run lint` and `bun test` from this folder. `docs/testing.md` (Environment) covers the macOS case-sensitivity problem.
