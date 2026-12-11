---
title: databricks-ml-training
aliases:
  - databricks ml training
tags:
  - skill
  - domain/analytics-engineering
domain: analytics-engineering
status: untried
source: skills/databricks-ml-training/SKILL.md
created: 2026-08-23
---

# databricks-ml-training

> [!info] What it does
> Train ML models on Databricks, and build real-time ML end to end. Use for: real-time / online predictions served from an endpoint (Feature Views -> online feature store -> Model Serving with automatic feature lookup; see references/realtime-serving.md); classification/regression/deep-learning (XGBoost, scikit-learn, LightGBM, PyTorch) with Optuna, @prod/@challenger aliases, batch scoring (spark_udf for plain models, fe.score_batch for Feature Views-backed), custom PyFunc, custom ResponsesAgent (LangGraph + UC Function/Vector Search); Databricks Feature Store work: feature engineering with Feature Views (Feature, create_feature, DeltaTableSource/SdpSource/StreamSource/RequestSource, RollingWindow/SawtoothWindow/SlidingWindow/TumblingWindow, compute_features, point-in-time create_training_set, materialize_features to offline Delta + Lakebase online store, streaming features, Feature Serving). NOT for: endpoint ops (databricks-model-serving), MLflow evaluation (databricks-mlflow-evaluation).

**Source:** [skills/databricks-ml-training/SKILL.md](../../../skills/databricks-ml-training/SKILL.md)  ·  **Domain:** [Analytics Engineering & LLM Operations](../../maps/analytics-engineering.md)  ·  **Table:** [skills.base](../../skills.base)  ·  **Index:** [Skills Index](../../index.md)

## Related skills

- [databricks-mlflow-evaluation](../../notes/analytics-engineering/databricks-mlflow-evaluation.md) — MLflow GenAI evaluation and agent improvement on Databricks
- [databricks-model-serving](../../notes/analytics-engineering/databricks-model-serving.md) — Databricks Model Serving endpoint lifecycle and ops
- [databricks-vector-search](../../notes/analytics-engineering/databricks-vector-search.md) — Databricks AI Search (formerly Vector Search) endpoints and indexes for RAG and semantic search
- [langgraph](../../notes/ml-ai/langgraph.md) — LangGraph is a low-level orchestration framework for building stateful LLM agents and workflows as explicit graphs — typed state with reducers, nodes/edges/conditional routing...
- [optuna](../../notes/ml-ai/optuna.md) — Hyperparameter optimization (HPO) for ML models using Optuna
- [scikit-learn](../../notes/ml-ai/scikit-learn.md) — Supports machine learning in Python with scikit-learn

%% ---8<--- personal notes below are preserved on re-run ---8<--- %%

## Notes
