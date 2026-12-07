---
title: fetch-and-send-data
aliases:
  - fetch and send data
tags:
  - skill
  - domain/dotnet-development
domain: dotnet-development
status: untried
source: skills/fetch-and-send-data/SKILL.md
created: 2026-07-21
---

# fetch-and-send-data

> [!info] What it does
> Implement API calls and async request lifecycles in Blazor components. DO NOT USE FOR: EditForm field validation, ValidationMessageStore, or showing and clearing field errors such as duplicate email (use collect-user-input), even when an existing API or submission handler supplies the error. USE FOR: fetching or submitting data when the request itself needs work, cancellation, loading and retry states, HttpClient registration, and shared API client abstractions for server and WebAssembly execution. Also exclude Aspire orchestration, service discovery, same-origin proxying, and browser telemetry integration (use add-aspire-to-blazor), prerendering persistence (use support-prerendering), and scaffolding (use create-blazor-project).

**Source:** [skills/fetch-and-send-data/SKILL.md](../../../skills/fetch-and-send-data/SKILL.md)  ·  **Domain:** [.NET & C# Development](../../maps/dotnet-development.md)  ·  **Table:** [skills.base](../../skills.base)  ·  **Index:** [Skills Index](../../index.md)

## Related skills

- [author-component](../../notes/dotnet-development/author-component.md) — Create or review Blazor components (.razor files) with correct architecture
- [collect-user-input](../../notes/dotnet-development/collect-user-input.md) — Build forms, validate data, and react to user input in Blazor
- [coordinate-components](../../notes/dotnet-development/coordinate-components.md) — Share state between components that don't have a direct parent-child parameter relationship, using cascading values, scoped services with change events, or CascadingValueSource via DI
- [create-blazor-project](../../notes/dotnet-development/create-blazor-project.md) — Create a new ASP.NET Core web application or web site using Blazor
- [email](../../notes/comms-productivity/email.md) — Email sending integration guidance — Resend (native Vercel Marketplace) with React Email templates
- [implement](../../notes/software-dev/implement.md) — Implement a piece of work based on a spec or set of tickets
- [support-prerendering](../../notes/dotnet-development/support-prerendering.md) — Make interactive Blazor components work correctly with prerendering
- [telemetry](../../notes/hosting-edge-platforms/telemetry.md) — Add and verify lightweight macOS runtime telemetry
- [validation](../../notes/software-dev/validation.md) — Use when Codex is already in the validation phase of a security scan or the user explicitly asks to determine whether one or more candidate security findings are valid

%% ---8<--- personal notes below are preserved on re-run ---8<--- %%

## Notes
