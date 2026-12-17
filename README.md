# Skillquarium

[![Upstream sync](https://github.com/stanfish06/skillquarium/actions/workflows/update-skills.yml/badge.svg?branch=master)](https://github.com/stanfish06/skillquarium/actions/workflows/update-skills.yml)

A library of 2,200+ AI agent skills, installed at `~/.agents` and linked into each agent's skills folder. The `skillquarium` CLI searches them, turns them on or off per agent, and keeps them in sync with upstream.

<table width="100%">
  <tr>
    <th>Obsidian graph</th>
    <th>Skillquarium TUI, default and c64 themes</th>
  </tr>
  <tr>
    <td width="35%">
      <img src="./screenshot.png" width="300" alt="Obsidian graph view of the skill vault" />
    </td>
    <td width="65%">
      <img src="./skill-toggle.png" width="560" alt="Skillquarium TUI: skill list with toggles and Tier 1 grades, detail pane with lock status and linked source" />
      <img src="./skill-toggle-c64.png" width="560" alt="Skillquarium TUI in the black and white c64 theme" />
    </td>
  </tr>
</table>

---

### Installation

You need git, Node.js (for `npx`) and [Bun](https://bun.sh) 1.4 or later. The launcher is a POSIX shell script.

The repository has to live at `~/.agents`, because that is where the [skills CLI](https://github.com/vercel-labs/skills) keeps global skills. The checkout below overwrites files in `~/.agents` that have the same path as a file in this repository.

```bash
mkdir -p ~/.agents && cd ~/.agents
git init
git remote add origin https://github.com/stanfish06/skillquarium.git
git fetch origin
git checkout -f master
./skillquarium install
```

`install` skips three larger bundles unless you ask for them: `./skillquarium install --extras gstack career ui-ux`, or `--extras all`. Add `--dry-run` to print the commands without running them.

### Usage

```bash
./skillquarium                                          # open the TUI
./skillquarium query "raw fastq to enriched pathways"   # find skills for a task
./skillquarium grep "AnnData"                           # search the text of every skill
./skillquarium disable scanpy                           # stop a skill loading on its own
./skillquarium update                                   # pull upstream and rebuild
```

- [Finding and using skills](./docs/skills-using.md)
- [The TUI and skill toggles](./docs/cli-tui.md)
- [Search](./docs/cli-search.md)
- [Browse all skills by domain](./vault/index.md), or open the repository as an Obsidian vault

### Development

- [Architecture](./docs/architecture.md)
- [Design decisions](./docs/design.md)
- [Adding and editing skills](./docs/skills-editing.md)
- [Upstream sync and vendored bundles](./docs/cli-sync.md)
- [Testing](./docs/testing.md)
- [Skill eval suite](./eval/README.md)
