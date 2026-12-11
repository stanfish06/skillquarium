# Verification Runbook for network policy and secret commands

These commands mutate persistent daemon state and the credential store. This
runbook is an unexecuted, user-run procedure. Use an isolated, unique
`--app-name` (≤20 characters) on **every** `sbx` invocation, and NEVER use
real production secret values while testing — use the random throwaway
value the shell generates below, which no command prints. This
runbook never runs `sbx policy reset` against the default daemon; where it
needs a policy store, it initializes one from scratch on its own isolated
`--app-name`.

Require an existing Docker login and a supported local runtime. Login is
shared authentication, not scoped by the isolated app. Run in one shell.
Every `sbx` call passes `--app-name "${APP:?}"`: with an empty `--app-name`,
`sbx` falls back to the default app and its real policies and secrets, so the
guard makes the shell refuse the command when `APP` is unset (for example in
a new terminal) instead of running it against the real store.

```bash
APP="p-$(date +%s)-$$"  # fresh suffix, at most 20 characters
WORK=$(mktemp -d)
TEST_SECRET=$(openssl rand -hex 16)  # throwaway value, never echoed
```

## 1. Initialize and inspect the global policy

```bash
sbx --app-name "${APP:?}" policy init balanced
sbx --app-name "${APP:?}" policy ls --wide
```
Pass: `sbx policy ls --wide` shows the balanced preset's rules with resource,
decision, and rule metadata columns.

## 2. Confirm deny-over-allow precedence

Create the sandbox used for the scoped checks, then put the allow and deny
in different scopes: the local CLI refuses an opposite rule for the same
resource in the same scope.

```bash
sbx --app-name "${APP:?}" run --name policy-check -d shell "$WORK"
sbx --app-name "${APP:?}" policy allow network example.com
sbx --app-name "${APP:?}" policy deny network --sandbox policy-check example.com
sbx --app-name "${APP:?}" policy check network --sandbox policy-check example.com --verbose
sbx --app-name "${APP:?}" policy check network example.com --verbose
```
Pass: the sandbox-context check reports **denied** because the sandbox-scoped
deny narrows the global allow, while the global check (no `--sandbox`) still
reports **allowed**. An allow and deny for the same resource in the same
scope would be refused, so do not test precedence that way.

## 3. Confirm a per-sandbox deny only narrows, never widens

```bash
sbx --app-name "${APP:?}" policy allow network internal.example.com               # globally allowed
sbx --app-name "${APP:?}" policy check network internal.example.com                # confirm: allowed globally
sbx --app-name "${APP:?}" policy deny network --sandbox policy-check internal.example.com
sbx --app-name "${APP:?}" policy check network --sandbox policy-check internal.example.com
sbx --app-name "${APP:?}" policy check network internal.example.com
```
Pass: the sandbox-context check reports **denied**, while the final global
check (no `--sandbox`) still reports **allowed** for
`internal.example.com` — the sandbox-scoped deny narrows access for
`policy-check` alone without widening or otherwise changing the global
policy that every other sandbox still sees.

Remove only the sandbox-scoped deny, then check both scopes again:
```bash
sbx --app-name "${APP:?}" policy rm network --sandbox policy-check --resource internal.example.com
sbx --app-name "${APP:?}" policy check network --sandbox policy-check internal.example.com
sbx --app-name "${APP:?}" policy check network internal.example.com
```
Pass: both checks report **allowed**; the global allow rule is unchanged.

## 4. Confirm secret listing redaction and the shell agent sentinel

```bash
printf '%s' "$TEST_SECRET" | sbx --app-name "${APP:?}" secret set anthropic --sandbox policy-check
sbx --app-name "${APP:?}" secret ls --sandbox policy-check --json
if listing=$(sbx --app-name "${APP:?}" secret ls --sandbox policy-check --service anthropic --json) \
    && printf '%s' "$listing" | grep -q anthropic; then
  printf '%s' "$listing" | grep -qF "$TEST_SECRET" && echo "FAIL: value listed" || echo "value redacted"
else
  echo "FAIL: could not list the anthropic secret"
fi
sbx --app-name "${APP:?}" exec policy-check sh -c 'test "$(printenv ANTHROPIC_API_KEY; echo x)" = "$(printf "proxy-managed\nx")"'
```
Pass: `secret ls` lists metadata without the value, and the redaction check
prints `value redacted` (it lists the `anthropic` entry first, so a failed or
empty listing prints a `FAIL` line instead of passing, and it never prints the
value). The shell agent's Anthropic environment variable is exactly the
sentinel (the `x` marker keeps
trailing newlines, which command substitution would otherwise drop). This does not test
outbound header substitution or OAuth response masking. In particular, it
does not establish a no-exposure guarantee for OAuth passthrough agents.

## 5. Confirm registry credential storage scopes

```bash
printf '%s' "$TEST_SECRET" | sbx --app-name "${APP:?}" secret set --registry ghcr.io --password-stdin
printf '%s' "$TEST_SECRET" | sbx --app-name "${APP:?}" secret set --sandbox policy-check --registry ghcr.io --password-stdin
sbx --app-name "${APP:?}" secret ls --json
```
Pass: two distinct registry entries are listed — one host-only (no
`--all-sandboxes`/`--sandbox`), one scoped to `policy-check`. This checks
stored scope metadata only, not registry authentication, runtime injection,
or the absence of credentials from the sandbox filesystem. A live pull
check would need a disposable registry and short-lived test credentials.

Remove the sandbox-scoped test entry without touching the host-only entry:
```bash
sbx --app-name "${APP:?}" secret rm --registry ghcr.io --sandbox policy-check --force
sbx --app-name "${APP:?}" secret ls --json
```
Pass: only the host-only registry entry remains. The forced removal is
consented cleanup of the throwaway credential just created above.

## 6. Confirm targeted rule removal, not a full reset, is the routine fix

```bash
sbx --app-name "${APP:?}" policy rm network --resource example.com
sbx --app-name "${APP:?}" policy ls --wide
```
Pass: only the targeted rule is gone; every other rule and every other
running sandbox under this isolated app is untouched. Contrast with
`sbx policy reset`, which this runbook never runs against a shared/default
daemon because it deletes the whole policy store and restarts the daemon
immediately, stopping every running sandbox — reserve it for genuinely
rebuilding the store from scratch, on an isolated app you are prepared to
lose state on.

## 7. Clean up (consented removal of this runbook's own isolated app and sandbox)

Run this in the same shell as the setup block. The `${APP:?}` guard stops
every command if `APP` is unset, so the forced removals below can only ever
target the isolated app created above, never the default store.

```bash
sbx --app-name "${APP:?}" secret rm --all --force
sbx --app-name "${APP:?}" rm --force policy-check
sbx --app-name "${APP:?}" daemon stop
rm -rf "$WORK"
unset TEST_SECRET
```
