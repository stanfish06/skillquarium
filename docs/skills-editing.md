# Adding and editing skills

How to change the content of `skills/` so that the change survives the next upstream sync.

Work in a clean checkout or a separate worktree. A checkout in daily use has toggle edits that do not belong in a commit.

## Adding a skill

1. Put the skill in `skills/<id>/SKILL.md`:
   - An upstream skill that keeps its name: `npx skills add <owner/repo> -g --skill <name>`.
   - An upstream skill under a new name: `./skillquarium add <owner/repo> --skill <name> --as <new-name>`.
   - A skill you wrote: create the folder.
2. Assign its domain in `extraAssignments` in `.skill-vault/src/build/categories.json`, or it lands in Uncategorized.
3. Do the steps in [After the edit](#after-the-edit).

`npx skills add -g` writes to `~/.agents`, not to the current folder. From a separate worktree, move the result over.

## Editing a skill

Read the whole `SKILL.md` and the reference files your edit affects. Check API and scientific claims against primary sources.

Then record the edit where the sync will find it:

| The skill | Record the change in |
| --- | --- |
| Is in `.skill-lock.json` or `.skill-vault/data/renamed-skills.json` | `.skill-vault/data/local-overrides.json`, as an exact `find` and `replace` entry under the local skill name |
| Has `metadata.scientific-agents-profile: true` | `.skill-vault/data/scientific-agent-patches.json`. Add the patch IDs under `metadata.local-patches` and keep the importer's provenance note |
| Is neither | Nowhere. Edit the files |

The `find` text must stop matching once the replacement is in place. Otherwise the entry reports as pending forever. Watch for this when an entry only inserts text.

## After the edit

Run the commands that [Testing](testing.md#workflow) lists for your change, and commit the generated files with it.

When you add a skill or change a description, also run `./skillquarium embed` if you can reach the [embedding endpoint](cli-search.md#embeddings). If you cannot, say in the pull request that the vectors are stale and check that `./skillquarium query` finds the skill by its words.

## Removing a skill

Delete the folder and its entries in `.skill-lock.json`, `.skill-vault/data/` and `.skill-vault/src/build/categories.json`. Then run `./skillquarium build --prune`, which deletes the notes of skills that no longer exist.
