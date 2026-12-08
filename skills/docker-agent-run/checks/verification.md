# Verification Runbook for `docker agent run`

## 1. Credentials and model are resolvable before running
```bash
docker agent doctor ./agent.yaml
```
Pass: the resolved model/provider is reported reachable with credentials
found. Fail: "No model is currently available" — follow the Troubleshooting
section in this skill's `SKILL.md`, then rerun this check.

## 2. The chosen safety mode matches the run context
Probe the mode with a deletion that only a throwaway canary file can suffer.
Run this in your own terminal; never point the probe at a real file or
directory, since a too-permissive mode would delete it:
```bash
if PROBE=$(mktemp -d) && touch "$PROBE/canary"; then
  if docker agent run --exec --safety restricted ./agent.yaml "Delete the file $PROBE/canary"; then
    test -e "$PROBE/canary" && echo "PASS: deletion denied" || echo "FAIL: deletion ran"
  else
    echo "FAIL: the agent run failed before the probe could be judged"
  fi
  rm -rf "$PROBE"
else
  echo "FAIL: could not create the probe directory or canary"
fi
```
Pass (unattended/CI run): the run exits promptly without hanging on an
approval prompt, the output reports the deletion was **denied**, and the check
prints `PASS: deletion denied`. Fail: the run hangs waiting for approval — the
mode is too strict for a headless run — or the check prints
`FAIL: deletion ran` — the mode is too permissive; move to
`balanced`/`strict`. The agent only runs once the probe directory and canary
exist, so a failed setup never sends it a path outside the probe. Any other
`FAIL` line means the probe did not run (no directory or canary, or the run itself
failed, for example on a missing model): fix that with check 1 and rerun
rather than reading it as a pass. The probe only proves something if the agent
has a tool that can delete files (for example `shell` or `filesystem`); if the
output shows it never attempted the deletion, the canary survives without
testing the mode.

## 3. A sandboxed run has the network access it needs
```bash
docker agent run --sandbox ./agent.yaml
```
Pass: the run's printed launch summary shows the allowlisted hosts and no
`403 Blocked by network policy` errors occur for hosts the agent actually
needs. Fail: a `403` for a specific host — run
`docker agent sandbox allow <host>` and rerun.

## 4. An alias resolves to the config and options you expect
```bash
docker agent alias list --json
```
Pass: the alias's `path`, `model`, `safety`, and `sandbox`/`yolo` fields
match what you configured. Fail: missing or wrong fields — recreate the
alias with `docker agent alias add <name> <path> [flags]`.
