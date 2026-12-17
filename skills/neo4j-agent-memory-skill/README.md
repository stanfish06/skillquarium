# neo4j-agent-memory-skill

Build and upgrade Neo4j-backed agents with [neo4j-agent-memory 0.9.0](https://pypi.org/project/neo4j-agent-memory/0.9.0/). The skill covers direct Neo4j connections over Bolt and the early-access Neo4j Agent Memory Service (NAMS).

## Install the skill

```bash
npx skills add https://github.com/neo4j/agent-skills --skill neo4j-agent-memory-skill
```

Or give your coding assistant the [skill directory](https://github.com/neo4j/agent-skills/tree/main/neo4j-agent-memory-skill).

## Choose a backend

Use Python 3.11 or later. Install the package separately from the skill.

| Backend | Install for the examples | Capabilities |
|---------|--------------------------|--------------|
| Bolt with AuraDB or self-managed Neo4j 5.26+ | `python -m pip install 'neo4j-agent-memory[openai]==0.9.0'` | Direct graph access, configurable extraction, session distillation and hybrid context retrieval |
| Hosted NAMS | `python -m pip install 'neo4j-agent-memory[nams]==0.9.0'` | Managed workspaces, conversations, server-side extraction, REST and hosted MCP |

## What's covered

- [MemoryClient and MemorySettings](SKILL.md#python-api-bolt) for conversation history, POLE+O knowledge and reasoning traces.
- [Upgrading to 0.9.0](SKILL.md#entity-extraction-and-ontology-upgrades) with reserved-label checks, GLiNER2.5 extraction and diagnostics for dropped entities and relationships.
- [Session distillation and hybrid retrieval](references/session-distillation.md) for facts, instructions, decisions, contradictions and source messages. Judges are optional. Only community detection requires Neo4j Graph Data Science.
- [NAMS](SKILL.md#hosted-service-nams), the [memory MCP server](SKILL.md#mcp-server) and [framework integrations](SKILL.md#framework-integrations) including LangChain, Pydantic AI, CrewAI, AWS Strands, Google ADK, Microsoft Agent Framework, OpenAI Agents and LlamaIndex.
- Writing documentation and comparing graph-native memory with vector-only approaches.

For general vector search, GraphRAG pipelines or Neo4j MCP setup, use `neo4j-vector-index-skill`, `neo4j-graphrag-skill` or `neo4j-mcp-skill` respectively.
