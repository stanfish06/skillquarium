---
title: databricks-apps
aliases:
  - databricks apps
tags:
  - skill
  - domain/analytics-engineering
domain: analytics-engineering
status: untried
source: skills/databricks-apps/SKILL.md
created: 2026-08-23
---

# databricks-apps

> [!info] What it does
> Build and change apps on the Databricks Apps platform (AppKit). Use when asked to create data apps, analytics tools, or custom interactive visualizations, and when changing an existing AppKit app (its package.json uses @databricks/appkit): adding or changing a page, form, chart, table or query, fixing a page, keeping it type-checking, reviewing it, or deploying it. For a Python app (FastAPI, Flask, Dash, Streamlit, Gradio), use databricks-apps-python. A plain "create a dashboard" request means a managed AI/BI (Lakeview) dashboard → use databricks-aibi-dashboards, not this skill. Evaluates data access patterns (analytics vs Lakebase synced tables) before scaffolding. Invoke BEFORE starting implementation.

**Source:** [skills/databricks-apps/SKILL.md](../../../skills/databricks-apps/SKILL.md)  ·  **Domain:** [Analytics Engineering & LLM Operations](../../maps/analytics-engineering.md)  ·  **Table:** [skills.base](../../skills.base)  ·  **Index:** [Skills Index](../../index.md)

## Related skills

- [databricks-aibi-dashboards](../../notes/analytics-engineering/databricks-aibi-dashboards.md) — Create Databricks AI/BI dashboards. Use when creating, updating, or deploying Lakeview dashboards as Databricks Dashboard have a unique json structure
- [databricks-app-design](../../notes/analytics-engineering/databricks-app-design.md) — Design the UX of custom-code Databricks Apps (AppKit/React) data screens — KPI/overview pages, reports, charts, tables, and Genie/chat data assistants — mapped to concrete AppKit...
- [databricks-apps-python](../../notes/analytics-engineering/databricks-apps-python.md) — Python backend for Databricks Apps — FastAPI (default), Flask, Dash, Streamlit, Gradio, Reflex
- [fastapi](../../notes/software-dev/fastapi.md) — Building HTTP/JSON APIs in Python with FastAPI — path/query/body params, Pydantic v2 models, async endpoints, dependency injection, the lifespan startup/shutdown pattern, error...
- [gradio](../../notes/ml-ai/gradio.md) — Building ML demos and web UIs in Python with Gradio 6 — gr.Interface for wrapping a function, gr.Blocks for custom layouts with event listeners, gr.ChatInterface for LLM chat...
- [streamlit](../../notes/data-science-compute/streamlit.md) — Building data apps and dashboards in Python with Streamlit — the top-to-bottom rerun model, st.session_state, caching with st.cache_data/st.cache_resource, forms and st.fragment to...

%% ---8<--- personal notes below are preserved on re-run ---8<--- %%

## Notes
