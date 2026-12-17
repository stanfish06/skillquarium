# Direct REST / Python provisioning

Use only when the user requests API automation. Normal onboarding uses `neo4j-cli` for token handling and database credential storage. This reference does not authorize provisioning or bypass a CLI permission check.

## Select one API version

Read the [current specification](https://neo4j.com/docs/aura/platform/api/specification/) before composing requests.

| Surface | Scope / shape |
|---|---|
| v2beta1 | `/organizations/{organization_id}/projects/{project_id}/instances`; identifiers are in the path. Read [the OpenAPI schema](https://api.neo4j.io/v2beta1/spec.json). |
| Existing v1 integration | `/instances`, with `tenant_id` in create bodies and `tenantId` in list filters. A tenant is an Aura project. Read the v1 schema instead of copying v2 fields. |
| Responses | Instance records are wrapped in `data`; validate the envelope and required fields. |

API create fields and CLI flags are different contracts. In particular, the v2beta1 create schema requires provider and region, whereas `neo4j-cli --type free` rejects those flags. Verify API eligibility and obtain approval for the actual configuration; do not promise that a region will be honored just because it appears in a catalog.

## Authentication

Use credentials already supplied through a protected environment or secret store. Request `POST https://api.neo4j.io/oauth/token` with HTTP Basic client ID/secret and form field `grant_type=client_credentials`. Use the returned token as a Bearer header for API calls. Keep both token and credential values out of logs and command arguments.

```python
import os
import requests

response = requests.post(
    "https://api.neo4j.io/oauth/token",
    auth=(os.environ["AURA_CLIENT_ID"], os.environ["AURA_CLIENT_SECRET"]),
    data={"grant_type": "client_credentials"},
    timeout=30,
)
response.raise_for_status()
grant = response.json()
if not grant.get("access_token"):
    raise RuntimeError("Aura authentication returned no access token")

session = requests.Session()
session.headers["Authorization"] = f"Bearer {grant['access_token']}"
# Do not print grant, session headers, or credential values.
```

Use the reported expiry, not a permanent cached token. Inspect authentication/authorization errors: insufficient permissions are not repaired by repeatedly minting another token. Never print raw error bodies that might include request or credential details.

## Create once and capture credentials privately

Before writing: verify the project, inspect existing instances, and get approval for the selected tier/configuration and cost. Prepare a fresh private output path outside version control. Creation returns the initial password once; do not echo the response or pipe it through `tee`.

The following helper illustrates private response capture for an already-reviewed API URL and body. It creates the local file exclusively before making the request, so an existing file is never overwritten. A failed/uncertain create may leave an empty file; reconcile Aura state before any retry.

```python
import json
import os
from pathlib import Path


def create_and_capture(session, approved_url, approved_body, credentials_path: Path):
    descriptor = os.open(
        credentials_path,
        os.O_WRONLY | os.O_CREAT | os.O_EXCL,
        0o600,
    )
    with os.fdopen(descriptor, "w", encoding="utf-8") as destination:
        response = session.post(approved_url, json=approved_body, timeout=60)
        response.raise_for_status()
        instance = response.json()["data"]
        # Persist the complete result privately before inspecting returned fields.
        json.dump(instance, destination)
        destination.flush()
        os.fsync(destination.fileno())
        if not isinstance(instance, dict) or not instance.get("id"):
            raise RuntimeError("Create returned no instance ID; inspect private state and reconcile")
        if not instance.get("password") or not instance.get("connection_url"):
            raise RuntimeError("Create response lacks connection details; do not create a replacement")
    return instance["id"]  # Only the nonsecret ID is suitable for status logs.
```

Use the returned connection fields; do not construct a URI or assume the database username is `neo4j`. Share only the credential file location with the user or follow the approved secret-store handoff. Missing access after creation is a recovery problem, not permission to delete/recreate a database.

## Poll and verify

Creation, pause/resume, resize and deletion are asynchronous. Use the matching version's exact-instance GET, with request timeouts and an overall deadline. A successful create response means accepted, not necessarily connected. Example readiness polling for an already-created ID:

```python
import time


def wait_running(session, instance_url, timeout_seconds=900):
    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        remaining = deadline - time.monotonic()
        response = session.get(instance_url, timeout=max(1, min(30, remaining)))
        response.raise_for_status()
        instance = response.json()["data"]
        status = instance.get("legacy_status") or instance.get("status")
        if status == "running":
            return
        if status not in {"creating", "resuming", "updating", "resizing"}:
            raise RuntimeError(f"Instance is not becoming ready: {status}")
        time.sleep(min(15, max(0, deadline - time.monotonic())))
    raise TimeoutError("Instance did not become running; do not issue another create")
```

This minimal loop fails on HTTP errors rather than retrying writes. For production integrations, handle rate limiting and service-unavailable responses by honoring `Retry-After`, within the same deadline. Do not treat a failed GET as proof that a resource is absent.

After `running`, verify the database with a read-only query using its saved credentials. API authentication and status do not establish database connectivity.

## Cleanup

Record IDs early. Cleanup targets must be identified and explicitly authorized; retain data if the user needs it. After a permitted deletion, verify absence through successful scoped reads rather than treating `202 Accepted` as completed cleanup. If cleanup cannot be confirmed, report the resource ID and uncertainty. Do not broaden cleanup to other resources after an error.
