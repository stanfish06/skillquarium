# Session distillation and hybrid context in neo4j-agent-memory 0.9.0

Use with a connected **Bolt** `MemoryClient` and a stored session. For NAMS use [hosted conversation context](../SKILL.md#hosted-service-nams).

## 1. Prepare the session

- Use the [Bolt setup](../SKILL.md#python-api-bolt) with a structured-output `llm` for distillation and an `embedding` provider for hybrid retrieval. Use the same `session_id` for writes and reads.
- Decide whether to send conversation content to the configured providers. For offline tests, supply scripted providers. A judge and Graph Data Science (GDS) are optional.
- Store user and assistant messages in exchange order. Extract entities if you need graph expansion or community threads. Ordinary message retrieval can run before distillation.

## 2. Distill after ingestion

Run this write job when conversations change. Keep it out of the query path.

```python
from neo4j_agent_memory import MemoryClient
from neo4j_agent_memory.llm import usage


async def distill(client: MemoryClient, session_id: str):
    before = usage.snapshot()
    result = await client.distillation.distill_session(
        session_id,
        decisions=True,
        reply_context=True,
        exchange_outline=True,
    )
    failed = {
        stage: counts["failures"]
        for stage, counts in result.items()
        if counts.get("failures")
    }
    return result, failed, usage.since(before)
```

`result` contains per-stage counts. Inspect `failed` even when the call returns normally. Fix provider errors before resuming. `usage.since(before)` counts OpenAI chat and embedding requests and tokens per model across the process, including concurrent jobs.

For GPT-5 and o-series reasoning models, let `OpenAIProvider` handle sampling and limits. It omits temperature, reserves reasoning space in `max_completion_tokens` and allows at least ten minutes per request. Reasoning tokens are included in output tokens.

| Stage | Behavior and individual calls on `client.distillation` |
|-------|-------------------------------------------------------|
| `statements` | `extract_statements(session_id)` extracts user facts, preferences and standing instructions with source links. `reply_context=True` includes the preceding assistant reply to interpret “I'll take that one”. `decisions=True` adds choices, alternatives, reasons, status and effective dates. |
| `reconciliation` | `reconcile(session_id)` identifies updates, restatements, denials, contradictions, reversed decisions and superseded preferences. Preserve source links when explaining a change. |
| `summaries` | `summarize_session(session_id)` creates a stretch outline, by default a few bullets per 10 messages. Use `summary_span` on `distill_session` or `span` on `summarize_session`. |
| `exchange_outline` (optional) | `summarize_session(session_id, detail="exchange")` adds one bullet per exchange, including the assistant's contribution. Both outlines can coexist. |

Set `decisions` and `reply_context` on the first pass. `extract_statements` skips previously processed messages by default. Changing flags on a later `distill_session` call won't reprocess those messages. Review existing records before explicitly re-extracting with `skip_existing=False`.

If entities arrived later, run `await client.distillation.link_statements_to_entities(session_id)`. If older outlines lack embeddings, run `await client.distillation.embed_summaries(session_id)` with an embedder configured.

## 3. Retrieve or inspect

Pass `session_id` explicitly. A missing ID raises `ValueError` for hybrid `get_context`. Start with a question that has a known answer in that session.

```python
async def inspect_answer(client, session_id: str, question: str):
    assembled = await client.assemble_context(
        question,
        session_id=session_id,
        token_budget=4000,
        keyword=True,
        summary_search=3,
    )
    if not assembled.text:
        raise ValueError("Check the session ID, stored messages and embedder")
    return assembled.text, assembled.details
```

After the train example's two writes, call `result, failed, spent = await distill(client, session_id)`. Check `failed`, then try `text, details = await inspect_answer(client, session_id, "Why did I choose the train?")`. Verify the cited user message supports the stated reason.

Inspect `details["pairs"]` for selected exchanges and rankings, `decision_messages` for sources, `conflicts` for contradictions, `outline_detail` for the chosen outline, and `estimated_tokens` for size. The default `token_budget=16000` assumes four characters per token. Reserve space for the rest of the prompt and the answer.

For text alone, use the same options with `await client.get_context(question, session_id=session_id, strategy="hybrid", keyword=True, summary_search=3, token_budget=4000)`. Choose one call per query to avoid repeating retrieval and judge work.

### Tune only the missing evidence

| Symptom | Hybrid option | Prerequisite or effect |
|---------|---------------|------------------------|
| Missing exact names, numbers or identifiers | `keyword=True` | Fuse full-text message and fact hits with vector results. |
| Missing exchanges behind a summary | `summary_search=3` | Rank source exchanges of the nearest embedded outline stretches. |
| Missing source of a preference or instruction | `preference_search=3` | Rank messages behind similar distilled preferences and instructions. |
| Summary omits assistant replies | `outline_detail="exchange"`, `outline_share=0.5` | Store an exchange outline first. Default `"auto"` selects it for summary questions when available and otherwise uses stretch detail. |
| Missing messages connected by entities | `feedback_entities=5` | Find further messages mentioning prominent entities from high-ranked exchanges. |
| Missing relationships around excerpts | `chunk_entities=3` | Follow relationships from entities mentioned in retrieved exchanges. Bound output with `max_graph_relations`. |
| Missing neighbors or facts about named entities | `entity_neighbours=5`, `entity_statements=3` | Expand from query entities and follow `ABOUT` links to statements. |
| Need indirect graph matches | `graph_walk="walk"` | Replace default `"hop"` scoring with a random walk over mentions and relationships. |

These extra ranking and graph expansion paths are opt-in. Set `max_entities=0` to skip the entity vector query.

If a search returns fewer results than expected, check schema setup warnings and index readiness. Bolt setup adds uniqueness constraints and vector indexes for `Decision`, `Summary` and `Community`, plus full-text indexes for messages, facts and community summaries. Missing optional indexes can skip the affected search. Avoid `SchemaManager.drop_all()` for troubleshooting. In 0.9.0 it also drops schema objects matching `summary_*`, `decision_*` and `community_*`.

## Optional judges

Set `MemorySettings.judge` when building the Bolt client. Omit it for the default unjudged path.

- `judge="llm"` uses `LLMJudge` with the configured `llm`. A custom `Judge` instance can implement `neo4j_agent_memory.judge.Judge`.
- `judge="typesafe"` or `"typesafe/<model>"` uses `TypeSafeJudge`. Install the `typesafe` extra and supply `TYPESAFE_API_KEY`. This sends conversation content to TypeSafe's hosted Jev service.
- With a judge, `verify=True` checks extracted claims and `complete=True` recovers missed dates and numbers. Both default to true. Judges can score reconciliation links, rerank exchanges, select relevant instructions, decisions and conflicts, and identify dates for elapsed-time calculations. Use `judge_entities=True` or `enumerate_entities=True` for entity selection or list/count questions.
- `JudgeUnavailable` stops distillation. Resolve the provider issue before resuming. Context assembly logs the failure and continues without the unavailable judgement.

## Optional community threads

1. Confirm the session has extracted entities and the Neo4j server provides GDS. Run `await client.distillation.detect_communities(session_id, links="both")` after distillation, or include `communities=True` in the original distillation job. Choose `"cooccurrence"` for shared exchanges or `"relations"` for entity relationships alone.
2. Check `communities` and `summaries` counts. Detection replaces earlier communities for this session. `GraphDataScienceUnavailable` occurs before community writes if GDS is missing. Earlier distillation stages can already have written results. Continue without threads or enable GDS before running detection separately.
3. Retrieve up to three threads with `communities=3` in hybrid retrieval. Default `thread_scope="summary"` targets summaries, `"broad"` adds order questions, `"all"` includes every query. Use `entity_communities=2` to retrieve threads through query entities independently of `thread_scope`. Inspect `details["threads"]`.

See the tagged [distillation guide](https://github.com/neo4j-labs/agent-memory/blob/python-v0.9.0/docs/modules/ROOT/pages/how-to/session-distillation.adoc) and [hybrid options](https://github.com/neo4j-labs/agent-memory/blob/python-v0.9.0/src/neo4j_agent_memory/memory/context.py).
