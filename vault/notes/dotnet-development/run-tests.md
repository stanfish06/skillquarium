---
title: run-tests
aliases:
  - run tests
tags:
  - skill
  - domain/dotnet-development
domain: dotnet-development
status: untried
source: skills/run-tests/SKILL.md
created: 2026-07-21
---

# run-tests

> [!info] What it does
> Chooses .NET test commands when running tests is the task. For routine reproduction and verification during application fixes, use the usual repo command or `dotnet test`; choosing your own filter does not by itself warrant loading this skill. Use when asked for exact commands, subsets or flags (TFM, traits, TRX, coverage, diagnostics, dumps), or when execution needs runner-specific help: classic net4x/packages.config, VSTest vs. bridged or native MTP, repo overlays, rejected options or unexplained zero tests. Not for detection alone, writing tests, coverage analysis, migration, or hot-reload.

**Source:** [skills/run-tests/SKILL.md](../../../skills/run-tests/SKILL.md)  ·  **Domain:** [.NET & C# Development](../../maps/dotnet-development.md)  ·  **Table:** [skills.base](../../skills.base)  ·  **Index:** [Skills Index](../../index.md)

## Related skills

- [dotnet-coverage-analysis](../../notes/dotnet-development/dotnet-coverage-analysis.md) — Activation requires either supplied .NET coverage reports/percentages/line, branch, or condition metrics, or an explicit request to collect .NET coverage for analysis
- [filter-syntax](../../notes/dotnet-development/filter-syntax.md) — Reference-only filter syntax for VSTest and MTP with MSTest, NUnit, xUnit v3, and TUnit
- [mtp-hot-reload](../../notes/dotnet-development/mtp-hot-reload.md) — Set up or recover MTP hot reload for a long-lived console-host edit/re-run loop in a Microsoft Testing Platform project
- [platform-detection](../../notes/dotnet-development/platform-detection.md) — Identify a .NET project's test platform, framework, command mode, and SDK-style vs classic project system
- [test-anti-patterns](../../notes/dotnet-development/test-anti-patterns.md) — Audit a test file or suite; produce a severity-ranked diagnostic report
- [verification](../../notes/software-dev/verification.md) — Full-story verification — infers what the user is building, then verifies the complete flow end-to-end: browser → API → data → response

%% ---8<--- personal notes below are preserved on re-run ---8<--- %%

## Notes
