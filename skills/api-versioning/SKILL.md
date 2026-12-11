---
name: api-versioning
description: Use when designing or changing versioning for an HTTP API you own - choosing a version scheme, deciding whether a change is breaking, shipping a field rename, removal, or type change without breaking existing clients, versioning webhook/event payloads or SDKs, planning a release cadence, or retiring old API versions. Modeled on Stripe's date-based versioning. Not for upgrading your own integration against a third-party API (for Stripe, use upgrade-stripe).
---

# API versioning, Stripe model

Run one current schema internally and serve every older version as a transformation of it at
the edge. Each client is pinned to a dated version, so a breaking change ships to new clients
immediately and reaches existing clients only when they upgrade. Core code never branches on
version; a registry of version change modules does all the translating.

This is the model Stripe describes in [Leach, 2017](https://stripe.com/blog/api-versioning) and
still documents today.
It fits `api-and-interface-design`'s One-Version Rule: there is one implementation, and old
versions are projections of it, not forks.

**Reference implementation:** [`references/version-layer.ts`](references/version-layer.ts) is a
dependency-free TypeScript version of the layer described below, with its own checks
(from this skill's folder: `bun references/version-layer.ts`). Port it rather than designing
from scratch.

## The model

```
request ──► resolve version ──► upgrade request params ──► core code (current shape only)
            (header > app > account pin)   (oldest change first)            │
                                                                            ▼
response ◄── downgrade response, newest change first, down to the resolved version
events   ◄── stored with the version they were built at, rendered down to each destination's version
```

## 1. Version identifiers

- Name versions by release date: `2025-03-01`. Stripe appends the major release name:
  `2024-09-30.acacia`. Compare versions by the date part.
- A version lists only the breaking changes that took effect on that date. Additive releases
  are versions with an empty change list.
- Treat versioning as first-class: the version registry drives the changelog, the API
  reference, and the SDK pins. It is not a header you parse in a few handlers.

## 2. Choosing the version for each request

Resolve once, at the edge, in this order:

1. An explicit version header (Stripe: `Stripe-Version`). SDKs send their pinned version
   here.
2. The version of the app or platform acting for the account (Stripe: the OAuth/Connect
   application's version).
3. The account's pinned default version.

Rules:

- **Pin on first request.** The first call an account makes pins it to the latest version.
  Without a pin, every breaking release silently breaks clients that send no header.
- **Reject unknown versions** with a 400 error. Don't round to the nearest known version.
- **Return the resolved version** in a response header, and log it per request. You need
  per-account version usage to plan upgrades and retirements.
- **Let callers test before they upgrade.** The per-request header lets a client try a newer
  version on a few calls (or in a sandbox) before moving its pin.
- If you have org-wide or multi-account keys, require the header on them. Stripe requires
  `Stripe-Version` on organization API keys.

## 3. Is this change breaking?

Stripe publishes the left column as its backward-compatible list; those changes ship in any
release. The right column is everything else, with common examples:

| Backward-compatible | Breaking: needs a version change module |
| --- | --- |
| New resources or endpoints | Removing or renaming a field or parameter |
| New optional request parameters | Changing a field's type (bool → enum, string → object) |
| New response properties | Making an optional parameter required |
| Reordering response properties | Changing the meaning of an existing value |
| Changing length or format of opaque strings (IDs, messages), including ID prefixes | Changing a default or a side effect (e.g. stops sending emails) |
| New event types | Changing an error code or status code that clients branch on |

Publish the compatible list as a contract and tell clients to rely on it: ignore unknown
fields and event types, and store IDs in columns wide enough for any opaque string (Stripe
says IDs can reach 255 characters). Your additive changes are only safe if clients follow it.

New enum values are a judgment call. Stripe's list doesn't include them, and a client with an
exhaustive `switch` will break. Either document that enums may grow, or gate the new value
behind a version.

## 4. Version change modules

Each breaking change is one module with:

- `description`: the changelog entry, written for API users.
- `resources`: the resource types it touches, so it runs only where it applies.
- `downgradeResponse`: turns the shape right after the change into the shape right before it.
- `upgradeRequest` (optional): turns old-version request params into the current shape.
  Stripe's post covers response transforms. Request upgrades are the same idea applied in the
  other direction, and they keep core code free of old parameter names.

The registry maps each version to its modules. To render a response at version V, apply every
module newer than V, newest first. To accept a request at V, apply the same modules' request
upgrades, oldest first.

Rules:

- **Each transform assumes exactly one input shape.** A response downgrade receives the shape
  right after its change. A request upgrade receives the shape right before it (the email
  upgrade reads `email_address`, not `email`). Never make a module defensive about other
  changes; ordering takes care of them.
- **Lossy downgrades pick the least-wrong old value.** If you replace `verified: boolean` with
  a `status` enum that has a new `pending` value, the old shape gets `verified: false` for
  `pending`. Put that mapping in the description, which is what users read in the changelog.
- **Side effects get a flag, not a transform.** When a change alters behavior, mark it
  `has_side_effects` and branch in core code with `isActive(change, version)`. Every such
  check is permanent maintenance cost, so keep them rare. Stripe calls these the hard case.
- **Nested resources:** make the renderer recurse into embedded and expanded objects with
  their own resource type, so a change to `customer` also applies inside an
  `invoice.customer` expansion. The reference implementation renders one level only.
- **Generate the changelog and docs from the registry.** Stripe's changelog and its "breaking
  changes since your version" warnings in the API reference come from the module descriptions.
- **Review every outgoing API change.** Stripe runs a lightweight review on API changes; most
  changes can be made additive and never need a module.

## 5. Webhooks and events

- Store each event with the version its payload was built at (`data_version`, the latest
  version when the event was created). Render it for a destination by applying the same
  modules used for responses, from `data_version` down to the destination's version. Never
  render from "latest": an event queued or retried across a breaking release would go through
  a module written for a shape it doesn't have, and lose fields.
- A destination newer than a stored payload can't be served by downgrades. Destination
  versions are fixed at creation and events are built at the latest version, so this happens
  only for events created before the destination existed. Either skip those, or migrate stored
  payloads when a breaking change ships.
- An event destination's version is set when the destination is created and can't change
  afterward. To move to a new version, create a second endpoint at the new version, run both,
  then disable the old one. Without an explicit version, use the account's default.
- The version covers everything a client receives, not only REST responses. Stripe's also
  sets the shape of Stripe.js objects and of Billing operations run on the account's behalf.
- Stripe renders an event fetched later through the API at the account's default version at
  the time the event occurred. Pick one rule and document it.
- Consider **thin events** as well: a version-stable notification (`id`, `type`, related object
  ID) that the receiver follows with a fetch at its own pinned version. Stripe recommends thin
  events because their payloads don't change across versions, which removes webhook upgrades.
- Rolling back an upgrade must cover webhooks too. After a Stripe rollback, failed webhooks
  sent in the new shape are retried in the old shape.

## 6. SDKs

- Each SDK release pins the API version that was current when the SDK shipped, and sends it on
  every request. SDK code and types then always match the responses they get.
- Map SDK semver onto the release cadence. Stripe ships a new minor SDK version with each
  monthly API version and a new major SDK version with each major release. A breaking SDK
  change, such as renamed exception classes, can force a major SDK version off-cycle.
- Strongly typed SDKs (Java, Go, .NET at Stripe) are fixed to their pinned version. Dynamic
  SDKs may allow a per-client or per-request override, and the response is then returned in
  that version.
- Tell users to create webhook endpoints at the version their SDK pins.
- New features and fixes go only into the latest major SDK version. Old majors stay
  installable but get no updates.

## 7. Release cadence

Stripe's process since 2024-09-30.acacia
([announcement](https://stripe.com/blog/introducing-stripes-new-api-release-process)):

- **Monthly releases are additive only** and keep the current major's name
  (`2024-10-28.acacia`). Upgrading to one never needs code changes.
- **Twice a year, a major release** starts a new named line (Acacia, Basil, Clover, …) with
  the version that carries the breaking changes.
- **Out-of-cycle breaking changes** are an exception for severe problems, and they get a new
  release name.
- **Preview channel:** features in preview use separate versions (`2025-04-30.preview`), which
  beta SDKs send.

Batching breaking changes into announced dates lets clients plan upgrades. The module layer
works the same at any cadence.

## 8. Upgrades, rollback, retirement

- Let accounts move their pin themselves (dashboard or API). Show each account the versions it
  used recently and the breaking changes between its pin and the latest version.
- **Offer a rollback window.** Stripe allows a rollback to the previous version for 72 hours
  after an upgrade.
- **Retiring old versions is your own policy.** Stripe's guidance doesn't cover it. The model
  makes old versions cheap but not free: Stripe expects to retire them eventually and
  reserves `/v1/` path versioning for a full break. The modules make the cost of each old
  version visible. To retire a version:
  1. Find every consumer of it: accounts pinned to it, request logs naming it, and event
     destinations created at it. A destination can receive events for months without its
     account making an API call, so request logs alone miss it.
  2. Notify those accounts, then move their pins and migrate or disable their destinations.
  3. For each side-effect change you are about to delete, remove its `isActive()` branches
     from core code first and keep only the new behavior. The reference `isActive()` throws on
     an unknown change ID, so a missed branch fails tests instead of shipping.
  4. Delete modules from the oldest end.

## Workflows

**Adding versioning to an existing API**

1. Name today's behavior as the first version, pin every existing account to it, and pin new
   accounts on first request.
2. Add version resolution and the response version header at the edge, plus per-request
   version logging.
3. Add the empty registry and renderer (port `references/version-layer.ts`), and route every
   response and event payload through it.
4. Publish the backward-compatible contract from section 3.

**Shipping a breaking change**

1. Check whether an additive design works instead, such as a new field next to the old one.
2. Write the module: description, resources, `downgradeResponse`, `upgradeRequest` if
   parameters change, and a side-effect flag only if a transform can't express it.
3. Add it under the next version: the next major release, or a new version if you don't batch.
4. Write tests that render one fixture object at the latest version, at the version just
   before the change, and at the oldest version. Write the same tests for an event payload.
5. Let the generated changelog and the SDK version follow from the registry.

**Adding a field or endpoint:** no module and no new breaking version. Confirm it is on the
backward-compatible list, and ship it in the next additive release.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| `if (version < X)` checks in handlers | Move the difference into a module. Only side-effect changes branch in core code. |
| Unpinned accounts default to "latest" | Pin on first request. |
| Webhooks rendered at the account's current default after it upgrades | Each destination keeps its own version. |
| Modules that look at the raw database row | Modules transform API shapes only, so they stay pure and testable. |
| One module handling several unrelated changes | One change per module, so the changelog and retirement stay granular. |
| Path versions (`/v2/`) for every breaking change | Use dated versions. Keep path versions for a complete redesign. |
| Treating a new enum value as additive without saying so | Document that enums may grow, or gate the value behind a version. |

## Sources

- Brandur Leach, [APIs as infrastructure: future-proofing Stripe with versioning](https://stripe.com/blog/api-versioning), 2017-08-05: version change modules, precedence, side effects, generated changelog.
- Stripe, [Introducing Stripe's new API release process](https://stripe.com/blog/introducing-stripes-new-api-release-process), 2024-10-01: monthly and twice-yearly cadence, release names.
- Stripe docs: [How API versioning works](https://docs.stripe.com/api-versions) (compatible-change list, resolution order, version scope), [Versioning](https://docs.stripe.com/api/versioning), [Upgrades](https://docs.stripe.com/upgrades) (72-hour rollback, webhook endpoint migration, thin events), [SDK versioning](https://docs.stripe.com/sdks/versioning) (SDK pins, semver mapping, preview channel).
