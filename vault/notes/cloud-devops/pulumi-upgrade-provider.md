---
title: pulumi-upgrade-provider
aliases:
  - pulumi upgrade provider
tags:
  - skill
  - domain/cloud-devops
domain: cloud-devops
status: untried
source: skills/pulumi-upgrade-provider/SKILL.md
created: 2026-08-23
---

# pulumi-upgrade-provider

> [!info] What it does
> Automate Pulumi bridged provider repository upgrades with `upgrade-provider`, review the local result, and submit the upgrade PR. Use when bumping a Pulumi provider repo to a new upstream Terraform provider release or Terraform bridge version, running or retrying `upgrade-provider`, or fixing upgrade blockers such as upstream patch conflicts, interrupted `pulumi/patch-checkout` state, SDKv2-to-Plugin-Framework migrations, missing resource/module mappings in `tfgen`, `go get` / ignored `replace` directive errors (`unknown revision v0.0.0`), duplicate `.NET` SDK files, or `TODO` placeholders in `provider/replacements.json`. Do NOT use for upgrading a provider SDK dependency inside a user's Pulumi IaC program (use skill `provider-upgrade`), or for general Go dependency updates, SDK-only changes, or provider bug fixes unrelated to an upstream or bridge upgrade.

**Source:** [skills/pulumi-upgrade-provider/SKILL.md](../../../skills/pulumi-upgrade-provider/SKILL.md)  ·  **Domain:** [Cloud, Infra & MLOps](../../maps/cloud-devops.md)  ·  **Table:** [skills.base](../../skills.base)  ·  **Index:** [Skills Index](../../index.md)

## Related skills

- [terraform](../../notes/cloud-devops/terraform.md) — Terraform and OpenTofu infrastructure-as-code (IaC) — declare cloud/SaaS resources in HCL, manage state with remote backends and locking, author and consume modules, and run the...

%% ---8<--- personal notes below are preserved on re-run ---8<--- %%

## Notes
