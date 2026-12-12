---
name: neo4j-aura-provisioning-skill
description: Connects to and manages Neo4j Aura with neo4j-cli. Use before importing Aura
  API credentials, selecting a project/workspace, creating AuraDB Free/Professional/Business
  Critical/VDC instances, verifying database access, or pausing, resuming, resizing and
  deleting instances. Covers file-based credential handoff, Free-tier configuration,
  approval boundaries, async status and CI/CD provisioning; links REST and Terraform
  alternatives. Does NOT author Cypher or import datasets — use neo4j-cypher-skill or
  neo4j-import-skill. Does NOT cover Graph Data Science — use neo4j-gds-skill or
  neo4j-aura-graph-analytics-skill. Does NOT cover neo4j-admin/cypher-shell — use neo4j-cli-tools-skill.
version: 1.0.7
allowed-tools: Bash WebFetch
---

## When to Use
- Importing Aura API credentials or selecting an Aura project before other setup work
- Creating an Aura instance and verifying its database connection
- Pausing, resuming, resizing or deleting an existing instance
- Planning a Free versus paid configuration
- Preparing CI/CD provisioning with scoped credentials and explicit cleanup

## When NOT to Use
- **Cypher authoring** → `neo4j-cypher-skill`
- **Loading CSV, JSON or sample datasets into an existing database** → `neo4j-import-skill`
- **Aura Agents** → `neo4j-aura-agent-skill`
- **GDS algorithms** → `neo4j-gds-skill` or `neo4j-aura-graph-analytics-skill`
- **neo4j-admin / cypher-shell** → `neo4j-cli-tools-skill`
- **Application drivers** → the relevant language driver skill

## Entry criteria

1. Identify the requested outcome. Setup alone does not authorize provisioning. Ask if no task is stated.
2. Verify `neo4j-cli --version`. If missing, ask before installing from [the official CLI](https://github.com/neo4j-labs/neo4j-cli). Use the installed executable's full path if it is not on PATH; verify before continuing.
3. Read the installed `neo4j-cli` skill's credential/Aura references, or use `neo4j-cli skill print self` and the relevant command's `--help`. Use this CLI, not commands copied from the older `aura-cli`.
4. For an existing database with a working database credential file and no management task, skip Aura API authentication and provisioning; go to Step 4.

Shell variables in examples hold file paths, local profile names and IDs obtained from the user or command results. Set them locally from that context; do not ask users to paste secret values or invent identifiers.

## Instance Tier Decision Table

| Tier | `neo4j-cli --type` | Configuration decision |
|---|---|---|
| AuraDB Free | `free` | Fixed configuration; Aura chooses region. Omit provider, region and memory flags. |
| AuraDB Professional | `professional` | Confirm allowed provider, region, memory and paid cost before creation. |
| AuraDB Business Critical | `business-critical` | Confirm availability and paid configuration for the selected project. |
| AuraDB VDC | `virtual-dedicated-cloud` | Confirm the project's dedicated-cloud configuration. |

The CLI also accepts legacy aliases such as `free-db`, `professional-db` and `enterprise-db`. API payloads may use these names; do not mix API field requirements with CLI flag requirements.

**Free via `neo4j-cli`: `--cloud-provider`, `--region` and `--memory` are rejected, not merely optional.** A project configuration response may list multiple Free regions; that does not make them selectable through this command. Do not offer a region choice the CLI cannot honor. If the user requires a specific region, explain this limitation and agree on another path before creating anything.

Use live [tier/pricing information](https://neo4j.com/pricing/) and the selected project's allowed configurations rather than fixed size or region lists.

## Auth Setup

### CLI — import a credential file

Aura API access manages instances; database access runs queries. One does not replace the other.

- Aura API credential file: `CLIENT_ID` and `CLIENT_SECRET`.
- Database credential file: `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD`, optionally `NEO4J_DATABASE`.
- Use the supplied path. For a filename, check Downloads; if missing or ambiguous, ask for the path. Inspect key names only, never values.

Set `AURA_CREDENTIAL_FILE` to the supplied path and `AURA_CREDENTIAL_NAME` to an unused local profile name. Import without manually parsing secrets into command arguments:

```bash
neo4j-cli credential aura-client add --name "$AURA_CREDENTIAL_NAME" --env "$AURA_CREDENTIAL_FILE" --rw
```

The first imported credential becomes the default; adding another does not switch it. Preserve existing profiles. If a different default is active, ask before switching it, then verify authentication:

```bash
neo4j-cli credential aura-client use "$AURA_CREDENTIAL_NAME" --rw
neo4j-cli aura organization list --format toon
```

A successful import is not proof of successful authentication. If authentication fails, report the error before proceeding to project selection. If the CLI reports plaintext storage because the OS keyring is unavailable, tell the user; do not silently change machine-wide storage settings.

### REST API alternative

For an explicitly requested REST/Python integration, use [REST and CI/CD guidance](references/rest-provisioning.md). Keep the normal onboarding path on `neo4j-cli`; it handles tokens and stores generated database credentials. Do not switch to REST just to bypass a rejected flag or permission.

## Step 1 — Select the Project (Workspace)

```bash
neo4j-cli aura workspace list --format toon
```

A workspace is an organization/project pair. The legacy v1 API calls a project a tenant: `tenant_id` is the project ID, not the organization ID. Organization and project IDs can happen to be identical; use the labeled fields in the response.

- User supplied an ID: match exactly.
- User supplied only a name: accept a unique exact match; ask if ambiguous or absent.
- No project supplied: use the sole visible project, otherwise ask which to use.

Set `ORG_ID` and `PROJECT_ID` from the selected workspace. Select and verify it; an empty command response is not a status confirmation:

```bash
neo4j-cli aura workspace use "$ORG_ID/$PROJECT_ID" --rw
neo4j-cli aura workspace list --format toon
neo4j-cli aura instance list --organization-id "$ORG_ID" --project-id "$PROJECT_ID" --format toon
```

Confirm the selected row is the default. Distinguish a successful empty instance list from an access error. Existing instances are not permission to change them.

## Step 2 — Create Instance

Check the selected project's allowed configurations with `neo4j-cli aura api "v1/tenants/$PROJECT_ID" --format json`. The response can be large: save it to a new local file and inspect only `instance_configurations` matching the proposed tier/provider, rather than dumping the full response into the conversation.

Before creation, confirm the project, instance name, tier and any selectable configuration/cost. For Free, explain that Aura selects the location. If Free is unavailable, stop and ask; do not switch to a paid tier or delete another instance to make space.

### Free — after approval

Set `INSTANCE_NAME` to the agreed name, or omit `--name` if the user accepts the CLI-generated name.

```bash
neo4j-cli aura instance create --name "$INSTANCE_NAME" --type free --organization-id "$ORG_ID" --project-id "$PROJECT_ID" --no-credential-print --wait --rw
```

### Paid — after approval of this configuration

Set `CLOUD_PROVIDER`, `REGION` and `MEMORY` to values confirmed for the selected project. Example for an approved Professional configuration:

```bash
neo4j-cli aura instance create --name "$INSTANCE_NAME" --type professional --cloud-provider "$CLOUD_PROVIDER" --region "$REGION" --memory "$MEMORY" --organization-id "$ORG_ID" --project-id "$PROJECT_ID" --no-credential-print --wait --rw
```

Record the returned instance ID as `INSTANCE_ID` and credential name as `DB_CREDENTIAL`. By default the CLI stores the database credential as `<instance-id>-default`. Keep `--no-credential-print`; do not use `--no-credential-storage` when the next step needs that profile. If storage fails, report it without claiming the connection is ready.

A local flag-validation error is different from an uncertain server result. Correct a rejected flag only within the approved configuration; if removing it changes the user's chosen region or cost, ask again. If creation times out or its outcome is unclear, reconcile using read-only instance checks before considering another create request.

## Step 3 — Wait for the Requested State

Creation and lifecycle changes are asynchronous. `--wait` on create/resume does not prove database connectivity. Inspect the reported state and verify the exact instance:

```bash
neo4j-cli aura instance get "$INSTANCE_ID" --organization-id "$ORG_ID" --project-id "$PROJECT_ID" --format toon
```

For creation/resume, require `running` before Step 4. If still transitioning, poll read-only status at 10–15-second intervals with a bounded timeout; honor `Retry-After`. Stop on a failed operation or expired timeout and report the ID and last state. Do not issue another create to resolve a connection delay.

Typical transitions: `creating → running`, `running → pausing → paused`, `paused → resuming → running`, and `destroying → absent`. An accepted delete is not completed deletion.

## Step 4 — Verify Database Access

### Newly created instance

Use `DB_CREDENTIAL` from the create result. Do not assume a username, database name or connection URL; Aura Free may use values different from a paid instance.

```bash
neo4j-cli query "RETURN 1" --credential "$DB_CREDENTIAL"
```

### Existing instance

Aura API credentials are not required for direct database access. Set `DB_CREDENTIAL_FILE` to the supplied database file; verify with its URI and credentials:

```bash
neo4j-cli query "RETURN 1" --env "$DB_CREDENTIAL_FILE"
```

If a saved profile is needed, choose an unused `DB_CREDENTIAL` name and reuse that exact name:

```bash
neo4j-cli credential dbms add --name "$DB_CREDENTIAL" --env "$DB_CREDENTIAL_FILE" --rw
neo4j-cli query "RETURN 1" --credential "$DB_CREDENTIAL"
```

If access is missing, ask for a working file or direct the user/project admin to [credential recovery options](https://neo4j.com/docs/aura/getting-started/connect-instance/#_instance_credentials). Do not recommend deleting a database just because its original password is unavailable. Without API access, ask the user to check instance status in Console when needed; do not infer that a connection failure means the instance is paused.

Report **connected** only after the read-only query succeeds. Report CLI availability, API access/project selection and database connectivity separately; API access may be unnecessary for the existing-database path.



## Step 5 — Lifecycle Operations

Read the exact instance's project, name, tier and status before proposing changes. Ask before pause, resume, resize or deletion; approval must cover the target and requested change. Use the selected workspace, or pass explicit organization/project flags as in Step 3. Preserve CLI confirmation prompts; if a non-interactive command requires additional confirmation, stop and ask the user rather than suppressing the check.

| Operation | Command after approval | Completion evidence |
|---|---|---|
| Pause a supported paid instance | `neo4j-cli aura instance pause "$INSTANCE_ID" --rw` | Status reaches `paused`; Free cannot be manually paused. |
| Resume | `neo4j-cli aura instance resume "$INSTANCE_ID" --wait --rw` | `running`, then a read-only query if connection is needed. |
| Resize a paid instance | `neo4j-cli aura instance update "$INSTANCE_ID" --memory "$MEMORY" --rw` | Requested memory and completed state; Free cannot be resized. |
| Delete | `neo4j-cli aura instance delete "$INSTANCE_ID" --rw` | Complete the CLI confirmation, then verify the ID is absent with scoped read-only checks. Acceptance alone is insufficient. |

Deletion is irreversible. Confirm whether data must be retained and the exact target before executing. Authentication, network or permission errors are not evidence that an instance is absent. If cleanup cannot be verified, report the remaining ID rather than claiming the environment is clean.

## Python / REST CI/CD Provisioning

Use [references/rest-provisioning.md](references/rest-provisioning.md) only when the user requests direct API automation. It covers token handling, private creation-response capture and bounded readiness polling. Do not print response bodies containing generated passwords. Record resource IDs early, and make cleanup specific to the approved resources rather than deleting whatever an account contains.

## Region Codes

For paid instances, discover allowed combinations for the selected project and consult [current region availability](https://neo4j.com/docs/aura/managing-instances/regions/). Availability differs by tier and project. For Free through `neo4j-cli`, the region is selected by Aura even if the discovery response lists multiple regions.

## Terraform Provider

For existing Terraform workflows, use provider [`neo4j-labs/neo4jaura`](https://registry.terraform.io/providers/neo4j-labs/neo4jaura/latest/docs), resource `neo4jaura_instance`, and its `project_id` field. Pin a reviewed provider version; inspect its schema rather than translating CLI flags into provider arguments.

Review `terraform plan` and obtain approval before `apply`. Keep credentials in the configured secret store/environment, not committed `.tf` files. Generated passwords can be present in Terraform state even when outputs are marked `sensitive`; protect state and avoid printing those outputs. Follow the provider's readiness/timeout behavior, then verify database connectivity before claiming the application can connect.

## Common Errors

| Symptom | Response |
|---|---|
| CLI installed but not on PATH | Use the verified full path or update PATH for that command; do not reinstall a working CLI. |
| Wrong credential type | API access needs `CLIENT_ID`/`CLIENT_SECRET`; query access needs the database credential file. |
| A new API credential was imported, but old account is still active | Select the intended credential; ask before changing an existing default. |
| Unknown/ambiguous workspace | List workspaces and confirm the project; do not switch to another project to continue. |
| Free rejects region/provider/memory flags | Omit those flags; reconfirm if the user's approved configuration cannot be honored. |
| Instance limit reached | Explain the limit; ask for a decision. Do not delete unrelated resources or upgrade to paid. |
| Create outcome uncertain | Check existing instances before any retry; do not create a duplicate. |
| Instance operation already in progress | Poll current state before another write; stop if it does not settle within the timeout. |
| Authentication/authorization rejected | Distinguish expired/invalid credentials from insufficient permissions; do not retry every denial as token expiry. |
| Credentials unavailable after creation | Use the stored CLI profile if present, otherwise the documented recovery options; do not delete/recreate as recovery. |
| Rate limited or temporarily unavailable | Honor `Retry-After`; retry only safe operations. |
| Skills unavailable | Use CLI `--help` and official docs; report the missing skills separately from Aura status. |

## Security Rules

- Import credential files with `--env`; pass paths or stored profile names, not secret values in command arguments.
- Never print tokens, passwords, credential-file contents or a raw create response. `--no-credential-print` suppresses the generated database password.
- Keep credential files and Terraform state out of Git; use private permissions. Do not delete or overwrite the user's credential files.
- `--rw` acknowledges a write to the CLI; it does not replace user approval for the actual resource change or the CLI's own confirmation checks.
- On failure, preserve completed setup, report the blocked step, and continue only work that does not depend on it.

## Current Docs

| Need | Source |
|---|---|
| CLI commands and matching skill | Installed `neo4j-cli` skill / command `--help`; [CLI repository](https://github.com/neo4j-labs/neo4j-cli) |
| REST API | [Specification](https://neo4j.com/docs/aura/platform/api/specification/) |
| Authentication | [Aura API authentication](https://neo4j.com/docs/aura/api/authentication/) |
| Region availability | [Regions](https://neo4j.com/docs/aura/managing-instances/regions/) |
| Instance lifecycle | [Instance actions](https://neo4j.com/docs/aura/managing-instances/instance-actions/) |
| Database credential recovery | [Instance credentials](https://neo4j.com/docs/aura/getting-started/connect-instance/#_instance_credentials) |

## Checklist

- [ ] Working CLI verified; relevant guidance read before commands.
- [ ] Correct credential type used; values not exposed.
- [ ] API credential and workspace verified when management access is required.
- [ ] User approved the actual target, tier, cost and supported configuration before a resource change.
- [ ] Free creation omitted provider, region and memory flags; no region promise was invented.
- [ ] Created instance ID and stored database credential recorded; readiness verified.
- [ ] Database connection backed by a successful read-only query, not API sign-in alone.
- [ ] Existing-database path did not require unnecessary API access or a second instance.
- [ ] Any requested deletion or other lifecycle operation was independently verified before reporting completion.
