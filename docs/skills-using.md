# Finding and using skills

How an agent or a person finds the right skill in this library.

Your agent loads skills through its own mechanism: it reads each enabled skill's name and description and matches them against the task. `./skillquarium install` links the skills into each agent's folder so that this works. The search commands below are for when that match is missing or incomplete.

## Search order

Stop at the first match.

1. Use what your agent already loaded. Its full instructions are in `~/.agents/skills/<name>/SKILL.md`.
2. Run `query` when nothing matched, when a task has several steps, or when you want every skill on a topic:

   ```bash
   cd ~/.agents
   ./skillquarium query "batch correct single cell data and find markers"
   ```

   An agent's own matching ranks each skill on its own. It finds `scanpy` and misses `harmonypy`, which the next step needs. `query` also follows the links between skills.
3. Run `./skillquarium grep "AnnData"` for literal text: a function name, a flag or an error string.
4. Browse. [The index](../vault/index.md) groups skills by domain, [the maps](../vault/maps) cover one domain each, [the recipes](../vault/recipes/index.md) chain skills toward a goal, and `vault/skills.base` is a sortable table in Obsidian. The [expert profiles](../vault/maps/scientific-expert-profiles.md) are grouped by scientific discipline.
5. Search outside the library with `npx skills find "<query>"`. [Adding a skill](skills-editing.md#adding-a-skill) covers installing one.

The notes under `vault/notes/` are one-line summaries. Read the skill's `SKILL.md` before acting on it. If nothing fits, go on without a skill and say so.

## Reading a dependency's source

`opensrc` downloads a package's source and prints the path:

```bash
rg "createServer" $(opensrc path express)
cat $(opensrc path pypi:fastapi)/fastapi/routing.py   # also crates: and owner/repo
```

Use `pkg@1.2.3` when the version must match the installed one.

## Skills for coding tasks

| For | Skills |
| --- | --- |
| Context | `opensrc`, `gh-cli`, `find-skills` |
| Planning | `brainstorming`, `writing-plans`, `executing-plans` |
| Working method | `test-driven-development`, `systematic-debugging`, `using-git-worktrees`, `subagent-driven-development`, `dispatching-parallel-agents`, `verification-before-completion` |
| Build and ship | `modern-python`, `conda-bioconda`, `pytest`, `docker`, `fastapi`, `github-actions-ci` |
| Review | `requesting-code-review`, `receiving-code-review`, `check-pr`, `greploop` |
| Security | `semgrep`, `codeql`, `agentic-actions-auditor` |
| Writing skills | `skill-builder`, `writing-skills` |

## Default loop for a coding task

1. Find a skill and read its `SKILL.md`.
2. Read the source of the dependencies involved with `opensrc`.
3. Plan anything with several steps: `brainstorming`, then `writing-plans`.
4. Implement with `test-driven-development`. Use `using-git-worktrees` if the change is risky.
5. Verify with `verification-before-completion`: run the tests and lint, and show the output.
6. Review with `requesting-code-review`, or `check-pr` and `greploop` on the pull request.

## Office files

Before working on a Word, Excel, CSV or PowerPoint file, load `officecli-docx`, `officecli-xlsx` or `officecli-pptx`. Use `officecli` for work across formats.

Also load the specialized skill when one matches: `officecli-academic-paper`, `officecli-data-dashboard`, `officecli-financial-model`, `officecli-pitch-deck`, `officecli-word-form`, `morph-ppt` or `morph-ppt-3d`. Read the base skills it builds on when it says so. Run `officecli help` instead of guessing command syntax, and follow its rules for checking the result visually.
