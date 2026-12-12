---
title: esm
aliases:
  - ESMFold
  - ESM3
tags:
  - skill
  - domain/drug-discovery-chem
domain: drug-discovery-chem
status: untried
source: skills/esm/SKILL.md
created: 2026-06-09
---

# esm

> [!info] What it does
> Uses the Biohub esm Python SDK for ESM3 protein generation, ESMC embeddings, and ESMFold2 all-atom folding. Applies to local model inference and Biohub hosted clients, including former Forge workflows; distinguishes the separate legacy fair-esm distribution.

**Source:** [skills/esm/SKILL.md](../../../skills/esm/SKILL.md)  ·  **Domain:** [Drug Discovery, Cheminformatics & Structural Biology](../../maps/drug-discovery-chem.md)  ·  **Table:** [skills.base](../../skills.base)  ·  **Index:** [Skills Index](../../index.md)

## Related skills

- [modern-typescript](../../notes/software-dev/modern-typescript.md) — Modern TypeScript (7.0 / 6.0) idioms — strict tsconfig (strict, noUncheckedIndexedAccess), the type system (unions/intersections, generics + constraints, narrowing, discriminated...

%% ---8<--- personal notes below are preserved on re-run ---8<--- %%

## Notes

> [!note] Vault audit 2026-07-24 — USE-11
> Use this when working directly with the `esm` SDK (ESM3/ESMC, Forge/Biohub clients, ESMFold folding); for AlphaFold-family folding use `colabfold` (local) or the OpenFold NIMs, and to retrieve deposited structures use `structural-biology`. ESM-native SDK vs AlphaFold-family predictors vs retrieve is the routing axis.
