# Search

How `query` and `grep` work and how to refresh the data they read. Records D7 to D9 in [design.md](design.md) give the reasons.

`query` finds skills for a task. `grep` finds literal text inside skills.

## Query

```bash
./skillquarium query "raw fastq to enriched pathways" --k 10
./skillquarium query "harmonpy" --no-semantic       # a name you half remember
./skillquarium --json query "variant annotation"
```

The tag on each result says why it is there:

| Tag | Reason |
| --- | --- |
| `[lexical #3]` | Matched your words |
| `[fuzzy #1]` | Matched a misspelled or partial name |
| `[similar to harmonypy (cosine 0.88)]` | Its vector is close to that result |
| `[produces input for pydeseq2]` | Linked to that result in the graph |
| `[bpe #2]` | Shares a word piece with your query. Always after the regular list |

`--explain` prints the rank from each signal. `--no-fuzzy`, `--no-semantic` and `--no-bpe` each turn one off. Defaults are in `.skill-vault/config.json`.

## Grep

```bash
./skillquarium grep "AnnData"
./skillquarium grep 'def main' -- -t py      # flags after -- go to ripgrep
```

It prints at most 200 matches. `--limit 0` prints all of them.

## Embeddings

`./skillquarium embed` refreshes `vault/embeddings/` for the skills that changed, and `embed --check` lists them without contacting the server. It needs a llama.cpp server that offers `/v1/embeddings`. Set the URL in the git-ignored `.skill-vault/config.local.json`:

```json
{ "embed": { "url": "http://127.0.0.1:8080" } }
```

`query` never contacts this server. `doctor` only checks that it answers.

## Tokenizer

`./skillquarium tokenizer` trains `vault/tokenizer/tokenizer.json` from the skill markdown. It needs the [skill-tokenizer](https://github.com/stanfish06/skill-tokenizer) binary on `PATH` or at `tokenizer.bin` in the config. You rarely need it: `retrain-tokenizer.yml` does this when skill markdown changes on master. Queries use the committed model and not the binary.
