---
title: migrate-vstest-to-mtp
aliases:
  - migrate vstest to mtp
  - MTP
tags:
  - skill
  - domain/dotnet-development
domain: dotnet-development
status: untried
source: skills/migrate-vstest-to-mtp/SKILL.md
created: 2026-07-21
---

# migrate-vstest-to-mtp

> [!info] What it does
> Use this skill before answering, planning, or editing whenever .NET tests or CI are switching from VSTest to Microsoft.Testing.Platform (MTP), or an MTP migration behaves differently. Triggers include "switch from VSTest"; MSTest/NUnit/xUnit MTP enablement; OutputType=Exe only for test projects in Directory.Build.props; EnableMSTestRunner, EnableNUnitRunner, UseMicrosoftTestingPlatformRunner, or YTest.MTP.XUnit2; .NET 10 global.json test.runner and TestingPlatformDotnetTestSupport; translating VSTest filters, logger, coverage, blame, or dump arguments; replacing VSTest@3; and exit code 8 or zero tests. Also use for xUnit v3 MTP filters during a v2-to-v3 upgrade. Do not use for framework conversion, TFM, UWP, or WinUI, or for moving .runsettings content into testconfig.json (use migrate-runsettings-to-testconfig).

**Source:** [skills/migrate-vstest-to-mtp/SKILL.md](../../../skills/migrate-vstest-to-mtp/SKILL.md)  ·  **Domain:** [.NET & C# Development](../../maps/dotnet-development.md)  ·  **Table:** [skills.base](../../skills.base)  ·  **Index:** [Skills Index](../../index.md)

## Related skills

- [migrate-xunit-to-xunit-v3](../../notes/dotnet-development/migrate-xunit-to-xunit-v3.md) — Migrate .NET test projects from xUnit.net v2 to xunit.v3 and fix v3 breaks

%% ---8<--- personal notes below are preserved on re-run ---8<--- %%

## Notes
