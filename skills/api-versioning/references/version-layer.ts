// Reference version-change layer distilled from Stripe's API versioning model.
// No dependencies. Run `bun version-layer.ts` (or `deno run version-layer.ts`) to execute the demo checks.
//
// Core code only ever builds the current shape. This layer is the one place that
// knows older versions: it upgrades old-version requests on the way in and
// downgrades current-version responses and event payloads on the way out.

import assert from "node:assert/strict";

type Json = Record<string, unknown>;

/** "YYYY-MM-DD" or "YYYY-MM-DD.<release-name>"; the date orders versions. */
type Version = string;

interface VersionChange {
  id: string;
  /** Changelog text, written for API users. */
  description: string;
  /** Resource types whose shape this change touches. */
  resources: string[];
  /** Shape right after this change -> shape right before it. */
  downgradeResponse?: (resource: string, obj: Json) => Json;
  /** Request params in the shape right before this change -> shape right after it. */
  upgradeRequest?: (resource: string, params: Json) => Json;
  /** Behaviour that a payload transform can't express; core code branches on isActive(). Keep these rare. */
  hasSideEffects?: boolean;
}

// Newest first. A version lists the breaking changes that took effect in it;
// additive monthly versions have an empty list.
const VERSIONS: [Version, VersionChange[]][] = [
  [
    "2025-09-01.birch",
    [
      {
        id: "rename_email_address",
        description: "Customer `email_address` is renamed to `email`, in requests and responses.",
        resources: ["customer"],
        downgradeResponse: (_r, { email, ...rest }) => ({ ...rest, email_address: email }),
        upgradeRequest: (_r, { email_address, ...rest }) =>
          email_address === undefined ? rest : { ...rest, email: email_address },
      },
      {
        id: "no_auto_receipts",
        description: "Creating a charge no longer emails a receipt unless `receipt_email` is set.",
        resources: ["charge"],
        hasSideEffects: true,
      },
    ],
  ],
  ["2025-04-01.alder", []], // additive only: new fields and endpoints need no module
  [
    "2025-03-01.alder",
    [
      {
        id: "customer_status_enum",
        description:
          "Customer `verified` (boolean) is replaced by `status`: `verified`, `unverified`, or `pending`. Older versions render `pending` as `verified: false`.",
        resources: ["customer"],
        // `pending` has no old equivalent: pick the least-wrong old value and state it in the description
        downgradeResponse: (_r, { status, ...rest }) => ({ ...rest, verified: status === "verified" }),
      },
    ],
  ],
  ["2024-09-01.acorn", []], // the first version: no changes before it
];

const dateOf = (v: Version) => v.slice(0, 10);
const known = new Set(VERSIONS.map(([v]) => v));
export const LATEST = VERSIONS[0][0];

/** Version precedence: explicit header (SDKs send their pinned version here), then the acting platform/app's version, then the account's pin. */
export function resolveVersion(ctx: { header?: string; appVersion?: Version; accountVersion: Version }): Version {
  const v = ctx.header ?? ctx.appVersion ?? ctx.accountVersion;
  // reject unknown versions instead of guessing the nearest one
  if (!known.has(v)) throw new Error(`unknown API version ${v}`);
  return v;
}

/** Pin an account on its first request so later breaking changes never reach it implicitly. */
export function pinOnFirstRequest(account: { version?: Version }): Version {
  account.version ??= LATEST;
  return account.version;
}

/** Changes newer than `target` and no newer than `upTo`, newest first. */
function changesAfter(target: Version, upTo: Version = LATEST): VersionChange[] {
  return VERSIONS.filter(([v]) => dateOf(v) > dateOf(target) && dateOf(v) <= dateOf(upTo)).flatMap(([, cs]) => cs);
}

/**
 * Render an object built at version `from` (default: the current shape) at `target`
 * by walking back through every change between them.
 */
export function renderResponse(resource: string, obj: Json, target: Version, from: Version = LATEST): Json {
  // downgrades only go backward; a payload older than its destination needs a migration, not a render
  if (dateOf(target) > dateOf(from)) throw new Error(`cannot render a ${from} payload at newer version ${target}`);
  let out = obj;
  for (const c of changesAfter(target, from)) {
    if (c.downgradeResponse && c.resources.includes(resource)) out = c.downgradeResponse(resource, out);
  }
  return out;
}

/** Bring old-version params up to the current shape, oldest change first. */
export function upgradeRequest(resource: string, params: Json, from: Version): Json {
  let out = params;
  for (const c of changesAfter(from).reverse()) {
    if (c.upgradeRequest && c.resources.includes(resource)) out = c.upgradeRequest(resource, out);
  }
  return out;
}

/**
 * True when `version` includes change `id`; core code uses this only for hasSideEffects changes.
 * Throws for an unknown id, so a gate left behind after its module is retired fails loudly in tests.
 */
export function isActive(id: string, version: Version): boolean {
  const entry = VERSIONS.find(([, cs]) => cs.some((c) => c.id === id));
  if (!entry) throw new Error(`unknown version change ${id}`);
  return dateOf(version) >= dateOf(entry[0]);
}

/**
 * Events store the version their payload was built at (`data_version`) and render down from it,
 * so an event queued before a breaking release still renders correctly after it.
 */
export function renderEvent(
  event: { type: string; object: string; data: Json; data_version: Version },
  endpointVersion: Version,
): Json {
  const data = renderResponse(event.object, event.data, endpointVersion, event.data_version);
  return { type: event.type, object: event.object, api_version: endpointVersion, data };
}

/** The changelog is generated from the registry, so it can't drift from behaviour. */
export function changelog(): string {
  const oldest = VERSIONS[VERSIONS.length - 1][0];
  return VERSIONS.map(([v, cs]) => {
    const empty = v === oldest ? "First version." : "Additive changes only.";
    return [`## ${v}`, ...(cs.length ? cs.map((c) => `- ${c.description}`) : [`- ${empty}`])].join("\n");
  }).join("\n\n");
}

if (import.meta.main) {
  const current = { id: "cus_123", email: "a@example.com", status: "pending" };

  // latest sees the current shape unchanged
  assert.deepEqual(renderResponse("customer", current, LATEST), current);
  // one change back: email renamed, status kept
  assert.deepEqual(renderResponse("customer", current, "2025-04-01.alder"), {
    id: "cus_123",
    status: "pending",
    email_address: "a@example.com",
  });
  // both changes back, applied newest first
  assert.deepEqual(renderResponse("customer", current, "2024-09-01.acorn"), {
    id: "cus_123",
    email_address: "a@example.com",
    verified: false,
  });
  // an old client's request is upgraded before core code sees it
  assert.deepEqual(upgradeRequest("customer", { email_address: "b@example.com" }, "2024-09-01.acorn"), {
    email: "b@example.com",
  });
  // resolution order and pinning
  const account: { version?: Version } = {};
  assert.equal(pinOnFirstRequest(account), LATEST);
  assert.equal(resolveVersion({ accountVersion: "2024-09-01.acorn" }), "2024-09-01.acorn");
  assert.equal(resolveVersion({ header: LATEST, accountVersion: "2024-09-01.acorn" }), LATEST);
  assert.throws(() => resolveVersion({ header: "2023-01-01", accountVersion: LATEST }), /unknown API version/);
  // side-effect gate
  assert.equal(isActive("no_auto_receipts", "2025-04-01.alder"), false);
  assert.equal(isActive("no_auto_receipts", LATEST), true);
  // events render at the endpoint's pinned version
  const evt = renderEvent(
    { type: "customer.updated", object: "customer", data: current, data_version: LATEST },
    "2025-03-01.alder",
  );
  assert.deepEqual(evt.data, { id: "cus_123", status: "pending", email_address: "a@example.com" });
  // an event stored before the email rename keeps its fields when retried after the rename ships
  const queued = { id: "cus_9", email_address: "c@example.com", status: "verified" };
  const retried = renderEvent(
    { type: "customer.created", object: "customer", data: queued, data_version: "2025-04-01.alder" },
    "2024-09-01.acorn",
  );
  assert.deepEqual(retried.data, { id: "cus_9", email_address: "c@example.com", verified: true });
  // a destination newer than the stored payload can't be served by downgrades
  assert.throws(
    () => renderEvent({ type: "customer.created", object: "customer", data: queued, data_version: "2025-04-01.alder" }, LATEST),
    /cannot render/,
  );

  console.log(changelog());
  console.log("\nall checks passed");
}
