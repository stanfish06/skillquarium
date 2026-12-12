# Documentation standard

Rules for document naming, structure and style in this repo. They do not apply inside `skills/` or `vault/`, which the skills CLI and `./skillquarium build` own.

Name documents in kebab-case. A document about one part starts with that part's name: `cli-` for the code in `.skill-vault/`, `skills-` for the content of `skills/`. Documents about the whole system (`architecture`, `design`, `testing`) have no prefix. `AGENTS.md` files are written for agents, `README.md` files for people.

Every module has an `AGENTS.md` with only what an agent needs before editing that module: purpose, the decision records and architecture sections to read, layout and rules. It stays under 60 lines. Longer material goes in `docs/`, routed by section: "Read docs/architecture.md (Storage, Flows)" loads two sections, not the whole file. `CLAUDE.md` is a symlink to the `AGENTS.md` beside it.

Decisions live in `docs/design.md`, one record per decision, cited by ID (`D` and a number). To change a decision, edit its record and say what replaced what. `agentdoc add decision` adds a record; `agentdoc index` rebuilds the table from the records. `agentdoc skill` prints the full instructions; they are not installed in this repo because `./skillquarium install` deletes `.agents/` at its root.

Be concise and explicit: say what it does, not how it feels. Use `mermaid` diagrams alongside words for architecture, lifecycles, state and workflows.

Do not add status or date lines such as "Draft, 2026-11-29" or "Last updated"; git history records when a document changed.

`agentdoc check` enforces these rules and `make docs` runs it. CI does not.
