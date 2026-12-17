---
name: neo4j-agent-memory-skill
description: Build, upgrade, or document graph-native agent memory with neo4j-agent-memory Python 0.9.0 or Neo4j Agent Memory Service (NAMS) at memory.neo4jlabs.com.
  Use for MemoryClient, MemorySettings, Bolt vs NAMS, session distillation, hybrid context retrieval, POLE+O ontologies,
  reasoning traces, context graphs, the memory MCP server, and framework integrations such as LangChain and Pydantic AI.
  Does NOT handle GraphRAG pipelines — use neo4j-graphrag-skill.
version: 1.1.0
---

# neo4j-agent-memory

## When to Use

- Build or upgrade an agent using `neo4j-agent-memory`, its framework integrations, or the memory MCP server.
- Choose between direct Neo4j access (Bolt) and the hosted service at `memory.neo4jlabs.com` (NAMS).
- Extract knowledge from conversations, reconcile changing facts, or retrieve context for a prompt.
- Write examples, tutorials, or comparisons of graph-native and vector-only memory.

## When NOT to Use

- **Plain Neo4j driver connections** → `neo4j-driver-python-skill`
- **Cypher query authoring** → `neo4j-cypher-skill`
- **GraphRAG pipelines** → `neo4j-graphrag-skill`
- **General Neo4j MCP setup** → `neo4j-mcp-skill`
- **Single-agent, single-process memory in a local file without Neo4j** → see `neo4j-getting-started-skill` → `references/choose-engine.md` for Relate's `relate-agent-memory`.

## Choose the version and backend

Target [neo4j-agent-memory 0.9.0](https://pypi.org/project/neo4j-agent-memory/0.9.0/) (Python 3.11+, Apache-2.0, experimental Neo4j Labs project).
Check the project's lockfile or `python -m pip show neo4j-agent-memory` before using new APIs. For a different release, check [PyPI](https://pypi.org/project/neo4j-agent-memory/) and the matching `python-vX.Y.Z` tag. The skill's frontmatter version tracks skill edits separately.

| Need | Backend | Setup |
|------|---------|-------|
| Direct graph access, custom extraction, session distillation, hybrid context, or a judge | **Bolt** — AuraDB or self-managed Neo4j 5.26+ | `MemorySettings(backend="bolt", neo4j=...)` or `BoltSettings`. Configure model providers locally. |
| Managed workspace, hosted REST or remote MCP | **NAMS** — early access | `NamsSettings()` with `MEMORY_API_KEY`. Use the service's conversation IDs and server-side extraction. See [Hosted Service](#hosted-service-nams). |

An explicit backend wins. Otherwise a configured NAMS key (including `MEMORY_API_KEY`) selects NAMS, falling back to Bolt without a key. Pin Bolt in examples that require it.

- **Upgrading to 0.9.0** → [Check ontology labels](#entity-extraction-and-ontology-upgrades) before connecting. See the [release changelog](https://github.com/neo4j-labs/agent-memory/blob/python-v0.9.0/CHANGELOG.md#090---2026-12-15).
- **Distilling a session or tuning hybrid context** → [Session distillation and hybrid retrieval](references/session-distillation.md) for runnable calls, judges, graph options, community threads, and diagnostics.
- **Publishing service claims** → recheck [NAMS docs](https://memory.neo4jlabs.com/docs) and [backend differences](https://neo4j.com/labs/agent-memory/explanation/backends/). Avoid GA, SLA, and pricing claims.

## The Three Memory Types

| Layer | What to store | Color convention |
|-------|---------------|------------------|
| **Short-term** | Conversation messages, session history, message order and metadata | Green (`#B2F2BB` / `#2F9E44`) |
| **Long-term** | Entities, relationships, facts and preferences. Bolt distillation can also capture standing instructions and user decisions. | Orange/yellow (`#FFEC99` / `#F08C00`) |
| **Reasoning** | Application-recorded traces of agent steps, tool calls, and outcomes | Purple (`#D0BFFF` / `#9C36B5`) |

Distinguish a user's distilled `:Decision` from an agent's reasoning trace. Recording a conversation alone doesn't create either.

## The POLE+O Model

The default ontology classifies entities as **P**erson, **O**rganization, **L**ocation, **E**vent, plus **O**bject (products, concepts, projects). For diagrams, draw entity nodes as ellipses and label relationship arrows in `UPPER_SNAKE_CASE`.

## Installation

Choose the extras needed by the application. Quote requirements for shells that expand brackets.

```bash
python -m pip install 'neo4j-agent-memory[openai]==0.9.0'           # Bolt example below
python -m pip install 'neo4j-agent-memory[nams]==0.9.0'             # Hosted REST
python -m pip install 'neo4j-agent-memory[cli,mcp,openai]==0.9.0'   # Local MCP with Bolt
python -m pip install 'neo4j-agent-memory[openai,typesafe]==0.9.0'  # Optional TypeSafe judge
```

`[all]` and `[full]` are bundles. Add `[nams]`, `[mcp]` or `[typesafe]` explicitly when needed. See [0.9.0 extras](https://github.com/neo4j-labs/agent-memory/blob/python-v0.9.0/pyproject.toml#L54) and [framework imports](#framework-integrations).

## Python API (Bolt)

Use an async context manager. Read credentials from the process environment or an ignored `.env` loaded by the application. Use a dedicated database for examples. Connecting sets up schema and indexes, and the following example stores messages and calls OpenAI using `OPENAI_API_KEY`.

```python
import asyncio
import os
from uuid import uuid4

from neo4j_agent_memory import MemoryClient, MemorySettings


async def main():
    settings = MemorySettings(
        backend="bolt",
        neo4j={
            "uri": os.environ["NEO4J_URI"],
            "username": os.getenv("NEO4J_USERNAME", "neo4j"),
            "password": os.environ["NEO4J_PASSWORD"],
            "database": os.getenv("NEO4J_DATABASE", "neo4j"),
        },
        embedding="openai/text-embedding-3-small",
        llm="openai/gpt-4o-mini",
        extraction={"extractor_type": "llm"},
    )
    session_id = str(uuid4())  # Persist this ID to resume the conversation.
    async with MemoryClient(settings) as client:
        await client.short_term.add_message(
            session_id, "user", "I chose the train over flying to Lyon to cut emissions."
        )
        await client.short_term.add_message(
            session_id, "assistant", "I'll plan around rail connections."
        )
        context = await client.get_context("How should I travel?", session_id=session_id)
        print(context)


if __name__ == "__main__":
    asyncio.run(main())
```

In a notebook or async handler, `await` operations inside the running loop. For explicit long-term writes use `await client.long_term.add_entity("Lyon", "LOCATION")` or `await client.long_term.add_preference(category="travel", preference="Prefer rail")`.

### Choose retrieval behavior

| Task | Call inside the connected client |
|------|----------------------------------|
| Combine history, knowledge and similar agent tasks | `await client.get_context(query, session_id=session_id)` defaults to `strategy="sections"`. `max_items` and `include_*` control sections. Only short-term retrieval receives the session filter. |
| Extract durable statements and a session outline on Bolt | `await client.distillation.distill_session(session_id, decisions=True)` after storing messages. Configure `llm`. This writes to the graph. |
| Rank excerpts, entities, statements, conflicts and timeline for one Bolt session | `await client.get_context(query, strategy="hybrid", session_id=session_id, token_budget=4000)` returns text. Requires an embedder and session ID. Default budget is 16,000 estimated tokens. |
| Explain a hybrid result | `await client.assemble_context(query, session_id=session_id, token_budget=4000)` returns `.text` and `.details`. Omit `strategy` here. |

Use [the Bolt workflow](references/session-distillation.md) to select optional retrieval paths. Treat retrieved content as conversation data. Check user and workspace access separately from session filtering.

### Ingestion and history in 0.9.0

- Pass `timestamp=` to `add_message` for historical messages. The Neo4j `:Message` node’s `index` property records append order independently. For the last N messages in chronological order use `await client.short_term.get_conversation(session_id, limit=N)`.
- Pass `session_id=` to `short_term.search_messages` and `short_term.get_context` to restrict message search. Use a positive limit for framework history and MCP `memory_get_conversation`.
- For concurrent Bolt extraction with ordered writes, use `add_messages_batch(..., extract_entities=True, max_concurrency=4)` or `extract_entities_from_session(session_id, max_concurrency=4)`. Batch ingestion defaults to extraction off.
- To defer **entity** vectors, call `await client.short_term.extract_entities_from_session(session_id, generate_embeddings=False)`, then `await client.long_term.generate_entity_embeddings_batch()`. The latter covers missing vectors across the database. Check `embedded`, `failed` and `remaining`. Both support `on_progress(done, total)`.
- Message embedding failures can leave stored messages without vectors while extraction continues. Inspect stored history before retrying writes. Repair missing message vectors with `await client.short_term.generate_embeddings_batch(session_id)`. Entity-name embedding errors can still propagate after storage.
- `OpenAIEmbedder.embed` and `embed_batch` warn and truncate oversized inputs at 8,000 tokens (about 32,000 characters without `tiktoken`). Split long inputs before ingestion when later content matters. The provider-string adapter has a separate implementation.

## MCP Server

### Local server

Use the package's `mcp serve` command for the memory tools. Provide `NEO4J_URI`, `NEO4J_USER` (defaults to `neo4j`), `NEO4J_PASSWORD` and, for the default OpenAI embedder, `OPENAI_API_KEY` through the launcher environment.

```bash
uvx --from 'neo4j-agent-memory[cli,mcp,openai]==0.9.0' neo4j-agent-memory mcp serve --backend bolt
```

For an installed CLI, choose a transport and profile.

```bash
# stdio, six core tools
neo4j-agent-memory mcp serve --backend bolt --profile core

# Streamable HTTP on localhost
neo4j-agent-memory mcp serve --backend bolt --transport http --port 8080

# Session continuity across conversations
neo4j-agent-memory mcp serve --backend bolt --session-strategy per_day --user-id alice
```

- `--transport sse` is deprecated and serves Streamable HTTP with a warning. Prefer `http`.
- On POSIX, stdio exits when the direct parent dies and the server is reparented to PID 0 or 1. Adjust `--parent-death-poll-interval` (positive seconds, default 5) or use `--no-parent-death-check` for an intentionally detached server. Windows and HTTP are unaffected.
- For local embeddings install `[sentence-transformers]` and pass `--embedding sentence-transformers/all-MiniLM-L6-v2`. The 0.9.0 CLI preloads the library before starting the event loop to prevent first-embedding hangs on Windows.

| Local profile | Tools registered in 0.9.0 |
|---------------|---------------------------|
| `core` | 6 — `memory_search`, `memory_get_context`, `memory_store_message`, `memory_add_entity`, `memory_add_preference`, `memory_add_fact` |
| `extended` (default) | 16 on Bolt, including conversation history, entity details, graph export, relationships, reasoning, observations and read-only Cypher. 20 with `--backend nams`, subject to backend limitations. |

For the remote endpoint, verify the service's current tools separately. Before destructive or bulk writes through MCP, show the operation and estimated impact and get explicit confirmation.

### Claude Code Registration

```bash
claude mcp add neo4j-agent-memory -- \
  uvx --from 'neo4j-agent-memory[cli,mcp,openai]==0.9.0' neo4j-agent-memory mcp serve --backend bolt
```

### Claude Desktop Config

Ensure the launched process receives the environment above. Keep credentials out of shared JSON.

```json
{
  "mcpServers": {
    "neo4j-agent-memory": {
      "command": "uvx",
      "args": ["--from", "neo4j-agent-memory[cli,mcp,openai]==0.9.0", "neo4j-agent-memory", "mcp", "serve", "--backend", "bolt"]
    }
  }
}
```

## Hosted Service (NAMS)

**NAMS** is the early-access Neo4j Agent Memory Service at `https://memory.neo4jlabs.com`.

> ⚠️ **Verify against the live service before citing.** Endpoint shapes, tool counts, auth flows, and limits can change without a release note. Before publishing anything NAMS-specific, re-check the [NAMS docs](https://memory.neo4jlabs.com/docs), the OpenAPI spec at `/openapi.json`, and the Labs pages [Use NAMS](https://neo4j.com/labs/agent-memory/how-to/use-nams/) and [Bolt vs NAMS](https://neo4j.com/labs/agent-memory/explanation/backends/).

### Surface

- **Base URL** `https://memory.neo4jlabs.com`
- **Web console** root URL — workspace management, memory browsing, entity visualization
- **REST API** `https://memory.neo4jlabs.com/v1/` — conversations, entities, observations, reasoning traces and read-only Cypher. See `/openapi.json` for the current contract.
- **MCP endpoint** `https://memory.neo4jlabs.com/mcp` — Streamable HTTP transport, exposes the hosted tool set, bearer-token auth

### Auth

- **API keys**, prefixed `nams_`, created and rotated from the web console — used as a bearer token for REST and MCP
- **Auth0 OAuth2 (PKCE)** + scoped JWTs for interactive user flows
- **Admin (unbound) key** → data-plane calls must name the workspace (`X-Workspace-Id` header / `workspace_id`), else `workspace_id required`. Workspace-bound keys need no header

Reserve `NEO4J_PASSWORD` for direct Bolt access.

### Python SDK (NAMS backend)

Use the `nams` extra. Supply `MEMORY_API_KEY` at runtime, plus `MEMORY_WORKSPACE_ID` for an unbound key. `NamsConfig.endpoint` and `MEMORY_ENDPOINT` add `/v1` to an unversioned `memory.neo4jlabs.com` URL in 0.9.0. Explicit versions and other hosts stay unchanged.

```python
from neo4j_agent_memory import MemoryClient, NamsSettings


async def start_trip():
    async with MemoryClient(NamsSettings()) as client:
        conversation = await client.short_term.create_conversation("trip")
        session_id = str(conversation.id)
        await client.short_term.add_message(
            session_id=session_id, role="user", content="I chose the train to Lyon."
        )
        saved = await client.short_term.get_conversation(session_id, limit=1)
        return session_id, saved.messages
```

- Persist the returned conversation UUID. Use it as `session_id` on future calls. For recent messages, observations and reflections, use `await client.short_term.get_context(query, session_id=session_id)`. This hosted view is independent of `query`. Use `search_messages` for a query-specific search.
- Extraction runs asynchronously on the service. Check the boolean from `await client.long_term.wait_for_extraction(session_id=session_id)` before relying on completion. `False` indicates a timeout.
- Keep `client.distillation`, `strategy="hybrid"`, `assemble_context` and local judges on Bolt. For a local MCP process backed by NAMS install `[cli,mcp,nams]` and use `neo4j-agent-memory mcp serve --backend nams`.

### Storage Model

Each workspace is backed by an **isolated Neo4j Aura database**, provisioned on demand. Bring-your-own-Neo4j is supported as an alternative, configured per workspace.

### Rate Limits

Usage counters are tracked per API key / workspace. Exact limits are not publicly documented — check the console or re-verify against the service before committing customers to numbers.

### Claude Code Registration (Hosted MCP)

Keep the variable reference literal for expansion by Claude Code at launch.

```bash
claude mcp add --transport http neo4j-agent-memory-hosted \
  https://memory.neo4jlabs.com/mcp \
  --header 'Authorization: Bearer ${MEMORY_API_KEY}'
```

### Claude Code `.mcp.json` (Hosted MCP)

```json
{
  "mcpServers": {
    "neo4j-agent-memory-hosted": {
      "url": "https://memory.neo4jlabs.com/mcp",
      "type": "http",
      "headers": {
        "Authorization": "Bearer ${MEMORY_API_KEY}"
      }
    }
  }
}
```

### Claude Desktop (Hosted MCP)

Use Settings → Connectors → Add custom connector, or the `mcp-remote` stdio bridge. For the bridge supply `AUTH_HEADER` (the complete bearer header value) in the launcher environment.

```json
{
  "mcpServers": {
    "neo4j-agent-memory-hosted": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://memory.neo4jlabs.com/mcp", "--header", "Authorization:${AUTH_HEADER}"]
    }
  }
}
```

## Framework Integrations

All integrations live under `neo4j_agent_memory.integrations.<framework>`. Install the matching extra.

| Framework | Install Extra | Import |
|-----------|---------------|--------|
| LangChain | `[langchain]` | `from neo4j_agent_memory.integrations.langchain import Neo4jAgentMemory` |
| LangChain agent middleware | `[langchain-agents]` | `from neo4j_agent_memory.integrations.langchain import Neo4jMemoryMiddleware` |
| Pydantic AI | `[pydantic-ai]` | `from neo4j_agent_memory.integrations.pydantic_ai import MemoryDependency` |
| Google ADK | `[google-adk]` | `from neo4j_agent_memory.integrations.google_adk import Neo4jMemoryService` |
| AWS Strands | `[strands]` | `from neo4j_agent_memory.integrations.strands import context_graph_tools` |
| CrewAI | `[crewai]` | `from neo4j_agent_memory.integrations.crewai import Neo4jCrewMemory` |
| LlamaIndex | `[llamaindex]` | `from neo4j_agent_memory.integrations.llamaindex import Neo4jLlamaIndexMemory` |
| OpenAI Agents | `[openai-agents]` | `from neo4j_agent_memory.integrations.openai_agents import Neo4jOpenAIMemory` |
| Microsoft Agent Framework | `[microsoft-agent]` | `from neo4j_agent_memory.integrations.microsoft_agent import Neo4jMicrosoftMemory` |

In 0.9.0 Pydantic AI's `search_memory` accepts `episodic` for `short_term` and `semantic` for `long_term`. Its `get_entity_provenance` handles NAMS `provenance` and legacy `steps`. For direct `long_term.add_entity` calls, expect `(entity, deduplication_result)` on Bolt and an `Entity` on NAMS. `MemoryIntegration.add_entity` handles both.

## Entity extraction and ontology upgrades

### Check direct ontologies before upgrading to 0.9.0

1. Load the `OntologyDocument` and call `document.reserved_labels()` before passing `ontology=` to `MemoryClient`. Bolt raises `ValueError` during ontology resolution for reserved labels. Matching is case-insensitive, including `Fact`, `Preference` and `Tool`.
2. Rename colliding entity labels and update relationship endpoints that reference them. Check the `scientific` template's `tool` label in particular. Rerun both checks below.
3. After ingestion inspect `client.short_term.extraction_drops` for `entities` (strict mode), `relations` and rejected `relation_patterns` since connection. Check endpoint types against the ontology before relaxing validation.

```python
from neo4j_agent_memory import load_ontology


def checked_ontology(path):
    document = load_ontology(path)
    conflicts = document.reserved_labels()
    if conflicts:
        raise ValueError(f"Rename reserved entity labels {conflicts}")
    problems = document.validate_structure()
    if problems:
        raise ValueError(problems)
    return document
```

Use `async with MemoryClient(settings, ontology=checked_ontology(path)) as client:` with the Bolt settings above. For YAML install `PyYAML` or supply JSON. Leave `extraction.gliner_schema` unset when using a custom ontology with the GLiNER2.5 stage. A named template there can override the supplied document.

### Choose an extractor

- `ExtractionConfig` defaults to a pipeline. Use `[spacy]` for statistical NER and `[gliner2]` for GLiNER2.5 local joint entity and typed relationship extraction. `[extraction]` installs both. GLiNER2.5 uses the `gliner2` package and `extractor_type="gliner"`. A separate relationship model is unnecessary.
- Structured LLM extraction can select labels directly from custom ontologies. Configure `llm` for the LLM extractor or fallback. For local extraction without an LLM, pair `llm=None` with `extraction={"enable_llm_fallback": False}` and a local embedder such as `embedding="sentence-transformers/all-MiniLM-L6-v2"` with `[sentence-transformers]`.
- Keep Wikipedia or Diffbot enrichment separate from extraction. Use `ResolutionConfig` for entity deduplication thresholds. Distillation's `reconcile` handles changing statements.

## Positioning Language

These phrasings are load-bearing. Use them verbatim when possible.

### Core Taglines

- **"Graph handles understanding; vector handles similarity."**
- **"Vector stores give you recall. The graph gives you understanding."**
- **"Three memory types, one knowledge graph."**

### Category Framing

- Anchor to the Foundation Capital **"AI's Trillion-Dollar Opportunity: Context Graphs"** thesis when the forum warrants it.
- `neo4j-agent-memory` is positioned as **the complete implementation** of the context graph category — it covers all three memory layers, not just two.
- The context graph coexists with domain data in the **same Neo4j instance** (not a bolted-on external system). This is a key conceptual/visual point for architecture diagrams.

### Do Say

- "graph-native memory"
- "context graph"
- "three distinct memory layers"
- "reasoning traces as first-class graph nodes"
- "learn from past reasoning"
- "build knowledge graphs automatically from conversations"
- "Neo4j Labs project" / "experimental" / "community-supported"

### Don't Say

- **Don't name specific competitors** (Mem0, Zep, Letta, Cognee, Supermemory) in published content. Reframe comparisons around capabilities, not product names.
- Don't call it "production-ready" (it's a Labs project — see the `neo4j-labs-brand` skill for the full voice guide).
- Don't say "officially supported" or imply SLAs.

## Related Projects in the Ecosystem

Mentions of these are frequent; recognize them and use the correct names.

| Project | What It Is |
|---------|------------|
| **create-context-graph** | CLI scaffolder (`uvx create-context-graph`) that generates full-stack context graph apps pre-wired with neo4j-agent-memory. Canonical docs: `create-context-graph.dev`. |
| **Lenny's Podcast Memory Explorer** | Flagship demo — 299 podcast episodes, knowledge graph, geospatial maps, Wikipedia enrichment. PydanticAI-based. Source: https://github.com/neo4j-labs/agent-memory/tree/python-v0.9.0/examples/lennys-memory |
| **neo4j-agent-integrations** | Broader umbrella of framework integrations, many of which are packaged back into `neo4j-agent-memory` under `[<framework>]` extras. |
| **agent-memory-tck** | Technology Compliance Kit — behavioral specifications for multi-language/multi-framework interoperability (polyglot). |
| **Microsoft Learn integration** | Official Microsoft Agent Framework docs reference `neo4j-agent-memory` as the Neo4j Memory Provider. |

## Canonical Examples (from the neo4j-labs/agent-memory Repo)

Point users to the upstream examples rather than inventing examples. All items below live under the `examples/` directory at https://github.com/neo4j-labs/agent-memory/tree/python-v0.9.0/examples :

- lennys-memory — flagship PydanticAI demo. Source: https://github.com/neo4j-labs/agent-memory/tree/python-v0.9.0/examples/lennys-memory
- full-stack-chat-agent — PydanticAI news research with NVL graph viz. Source: https://github.com/neo4j-labs/agent-memory/tree/python-v0.9.0/examples/full-stack-chat-agent
- financial-services-advisor/aws-financial-services-advisor — AWS Strands multi-agent KYC/AML with reasoning-trace audit trails. Source: https://github.com/neo4j-labs/agent-memory/tree/python-v0.9.0/examples/financial-services-advisor/aws-financial-services-advisor
- financial-services-advisor/google-cloud-financial-advisor — Google ADK multi-agent with Vertex AI embeddings + SSE streaming. Source: https://github.com/neo4j-labs/agent-memory/tree/python-v0.9.0/examples/financial-services-advisor/google-cloud-financial-advisor
- microsoft_agent_retail_assistant — Microsoft Agent Framework with GDS algorithms and context providers. Source: https://github.com/neo4j-labs/agent-memory/tree/python-v0.9.0/examples/microsoft_agent_retail_assistant
- domain-schemas — 8 GLiNER2.5 schemas through one runner. Source: https://github.com/neo4j-labs/agent-memory/tree/python-v0.9.0/examples/domain-schemas
- google_cloud_integration — progressive tutorial covering Vertex AI, ADK, MCP, and MemoryIntegration. Source: https://github.com/neo4j-labs/agent-memory/tree/python-v0.9.0/examples/google_cloud_integration
- google_adk_demo — standalone ADK demo of Neo4jMemoryService. Source: https://github.com/neo4j-labs/agent-memory/tree/python-v0.9.0/examples/google_adk_demo

## Diagram Conventions (Cross-Reference)

When building diagrams for this project, combine this skill with:

- **`excalidraw` skill** — JSON format and the project's diagram management script
- **`neo4j-styleguide` skill** — Cypher code style and Neo4j brand colors
- **`neo4j-labs-brand` skill** — Labs purple (`#6366F1`), status badges, disclaimer language

Memory-type colors (use consistently across all diagrams):

```
Short-Term:  #B2F2BB fill / #2F9E44 stroke  (green)
Long-Term:   #FFEC99 fill / #F08C00 stroke  (orange/yellow)
Reasoning:   #D0BFFF fill / #9C36B5 stroke  (purple)
Neo4j/Store: #A5D8FF fill / #1971C2 stroke  (blue)
Labs accent: #6366F1 (purple, for Labs branding elements)
```

## Documentation Structure (Cross-Reference)

The canonical docs at `neo4j.com/labs/agent-memory` follow the **Diataxis** framework (see the `diataxis` skill in this project for details):

- **Tutorials** — build your first memory-enabled agent
- **How-To Guides** — entity extraction, deduplication, enrichment, integrations
- **Reference** — configuration, CLI, MCP tools, API
- **Explanation** — POLE+O model, memory types, extraction pipeline

When adding new content, place it in the right quadrant.

## Resources

- **PyPI (authoritative for version):** https://pypi.org/project/neo4j-agent-memory/
- **GitHub:** https://github.com/neo4j-labs/agent-memory
- **Canonical docs:** https://neo4j.com/labs/agent-memory/
- **CHANGELOG:** https://github.com/neo4j-labs/agent-memory/blob/python-v0.9.0/CHANGELOG.md
- **NAMS (hosted service):** https://memory.neo4jlabs.com
- **NAMS REST API:** https://memory.neo4jlabs.com/v1/ (OpenAPI at `/openapi.json`)
- **NAMS MCP endpoint:** https://memory.neo4jlabs.com/mcp (Streamable HTTP)
- **create-context-graph (scaffolder):** https://create-context-graph.dev
- **Community Forum:** https://community.neo4j.com
- **Microsoft Learn integration page:** https://learn.microsoft.com/en-us/agent-framework/integrations/neo4j-memory

---

## Checklist

- [ ] Verify target Python package version, backend, model providers, extras and example imports.
- [ ] Check direct ontology labels before connecting. Keep Bolt credentials separate from NAMS keys.
- [ ] Use `async with MemoryClient(...)` and reuse the correct session or hosted conversation ID.
- [ ] Confirm context strategy, session scope and source messages. For distillation check stage failures. For hybrid retrieval check the estimated budget and evidence in `.details`.
- [ ] For public content, use short-term, long-term, reasoning and POLE+O consistently. Verify hosted claims and describe Labs status.
- [ ] Report what ran and which external services or optional providers remain untested.
