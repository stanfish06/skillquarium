# Verification Runbook

Use these checks to verify a generated Dockerfile meets quality standards.

## Scripted verification

When the skill includes `scripts/`, run the bundled script from the project root (the directory that contains the `Dockerfile`), with the script path resolved under the skill directory:

```bash
bash "<skill-dir>/scripts/verify-build.sh" [--help] [IMAGE_NAME]
```

Replace `<skill-dir>` with the absolute path of this skill's directory, the folder that contains `SKILL.md` and this `checks/` folder. Do not change into the skill directory to run it; the script builds the current directory.

The image name defaults to `verify-build-test`. Exit status is `0` when the build and inspection commands succeed or help is requested, the failing Docker command's non-zero status when verification fails, and `2` for invalid arguments.

## 1. Build succeeds

```bash
docker buildx build -t test-image .
```

The build must complete without errors. Use `--progress=plain` to inspect each step if debugging is needed (avoid this flag in CI where build logs are persisted, since it may expose the content of any secret that a `RUN` step accidentally echoes).

## 2. Image size is reasonable

```bash
docker images test-image --format "{{.Size}}"
```

Expected baselines for a minimal application:

| Language | Reasonable upper bound |
|---|---|
| Go (distroless/scratch) | < 30 MB |
| Node.js (Alpine) | < 200 MB |
| Python (slim) | < 250 MB |
| Java (JRE Alpine) | < 300 MB |

If the image exceeds these bounds, check for:

- Missing multi-stage build (build tools included in runtime image)
- Large unnecessary files copied into the image
- Missing `.dockerignore`
- OS package caches baked into a layer instead of a BuildKit cache mount (`apt-get`/`apk`)

Use `docker history test-image` to identify which layers are largest.

## 3. Runs as non-root

```bash
docker run --rm test-image whoami
```

Expected output: `appuser`, `nonroot`, or another non-root username. Must not return `root`.

If the image does not have `whoami` (e.g., distroless), verify with:

```bash
docker inspect test-image --format '{{.Config.User}}'
```

The output must be non-empty and must not be `0` or `root`.

## 4. No secrets in image

### 4a. Static check of the Dockerfile pattern (primary)

Before building, verify the Dockerfile does not `COPY` credential files or pass credentials through `ARG`/`ENV`. Any match below is a leak. The `ARG` and `ENV` checks print only line numbers, never the matching line, so a credential value already written into the Dockerfile does not end up in the check output:

```bash
# Credential files copied into the build context
grep -nE "^(COPY|ADD) .*(\.npmrc|\.pypirc|\.netrc|pip\.conf|settings\.xml|\.env|\.aws/credentials|\.config/gcloud|\.azure/|\.vault-token|\.cargo/credentials|id_(rsa|dsa|ed25519|ecdsa)|service.account.*\.json|\.pem([[:space:]]|$)|\.p12([[:space:]]|$)|kubeconfig)" Dockerfile

# Credentials passed as build args (visible in docker history) — case-insensitive, line numbers only
grep -inE "^ARG .*(TOKEN|KEY|SECRET|PASSWORD)" Dockerfile | cut -d: -f1

# Credentials baked into image env (visible to anyone with the image) — case-insensitive, line numbers only
grep -inE "^ENV .*(TOKEN|KEY|SECRET|PASSWORD)=" Dockerfile | cut -d: -f1
```

For each reported line number, replace the `ARG` or `ENV` with a `RUN --mount=type=secret` (below) without printing or copying the current value anywhere.

If the project needs registry credentials, the Dockerfile must use `RUN --mount=type=secret` and the build invocation must pass the secret:

```bash
docker buildx build --secret id=<id>,src=<host-path> --progress=plain .
```

The `--progress=plain` output should show the secret being consumed inside the right `RUN` step **without printing its value**. If you see the secret content in the log, the `RUN` is leaking it (e.g., via `echo`, `cat`, or shell substitution into a logged command) — that is a build-log leak even when the layer itself is clean. For private Git access, use `--mount=type=ssh` and `docker buildx build --ssh default .`, then run the SSH checks in 4c.

### 4b. Backstop: scan the built image

Read the image history once, then report three things from it without printing any value: a count of layers that assign a credential-like variable or embed a password in a URL, the names of the image's `ENV` variables, and any layer that copies a credential file. This includes layers inherited from the base image, which the Dockerfile check in 4a does not see:

```bash
if layers=$(docker history test-image --no-trunc --format '{{.CreatedBy}}'); then
  # Legacy-builder layers start with "/bin/sh -c #(nop)"; strip it so instructions start the line
  layers=$(printf '%s\n' "$layers" | sed -E 's|^/bin/sh -c #\(nop\) +||')
  # Layers assigning a credential-like variable, or a URL with an embedded password: count only
  printf '%s\n' "$layers" | grep -ciE "(TOKEN|KEY|SECRET|PASSWORD)[A-Za-z0-9_]*=|://[^/@[:space:]]*:[^/@[:space:]]+@"
  # Names of the image's ENV variables, without their values
  printf '%s\n' "$layers" | sed -nE 's/^ENV +//p' | grep -oE '(^|[[:space:]])[A-Za-z_][A-Za-z0-9_]*=' | tr -d ' =' | sort -u
  # Layers copying a credential file: prints the instruction, which holds file paths, not values
  printf '%s\n' "$layers" | grep -iE "^(COPY|ADD) .*(\.npmrc|\.pypirc|\.netrc|pip\.conf|settings\.xml|\.env|\.aws/credentials|\.config/gcloud|\.azure/|\.vault-token|\.cargo/credentials|id_(rsa|dsa|ed25519|ecdsa)|service.account.*\.json|\.pem([[:space:]]|$)|\.p12([[:space:]]|$)|kubeconfig)"
else
  echo "FAIL: could not read the history of test-image"
fi
```

Pass: the count is `0`, no listed `ENV` name holds a credential, no `COPY`/`ADD` line is printed, and no `FAIL` line appears. A `FAIL` line means the check did not run: fix the image name or Docker access and run it again, rather than treating it as a pass. (`RUN --mount=type=secret,id=...` does not match: the secret is passed by id, not assigned.) A non-zero count means a value is baked into a layer: fix the Dockerfile as in 4a and rebuild. Do not print the unfiltered `docker history --no-trunc` output to locate it, since that would expose the value. Review the `ENV` names for credentials the count can miss, such as a `DATABASE_URL` or `*_DSN` connection string. Check where such a variable is set (the Dockerfile or the base image's documentation), not its value. A printed `COPY`/`ADD` line names a credential file baked into the image (legacy-built layers show the destination path, for example `COPY file:<hash> in /app/.env`): remove it from the Dockerfile, or switch to a base image that does not ship it. If the count is non-zero only because of the base image (for example, a public `GPG_KEY` signing-key fingerprint), run the same check against the base image and compare the two counts.

**Note:** `docker history` shows layers of the final exported image only. It will **not** reveal credentials that were `COPY`-ed in an intermediate stage but not carried forward — those files still exist in BuildKit's build cache on the builder host. The static Dockerfile check in 4a is the only way to catch that class of leak. This step is a backstop.

### 4c. SSH forwarding for private Git access

If the Dockerfile uses `RUN --mount=type=ssh`, check what the build can reach before running it:

```bash
# Every key listed here can be used by the RUN --mount=type=ssh step
ssh-add -l

# Host-key checking stays enabled (must return nothing)
grep -nE 'StrictHostKeyChecking[[:space:]=]+no' Dockerfile
```

- `ssh-add -l` should list only the key this build needs. If it lists more, run the build from a dedicated agent (in an interactive terminal, `ssh-agent bash`, then `ssh-add <key-file>`) instead of removing keys from the user's agent.
- The `RUN` that fetches over SSH populates `/root/.ssh/known_hosts` in the same step (for example with `ssh-keyscan`) instead of disabling host-key checking.
- `--ssh default=<key-file>` works only with an unencrypted key file. BuildKit rejects passphrase-protected keys in this form (`this private key is passphrase protected`), so load those into an agent and pass `--ssh default`.

## 5. Layer count

```bash
docker history test-image --format "{{.CreatedBy}}" | wc -l
```

A well-structured image typically has 8-15 layers. Significantly more may indicate missing command consolidation.

## 6. Correct WORKDIR, EXPOSE, and ENTRYPOINT

```bash
docker inspect test-image --format '{{.Config.WorkingDir}}'
docker inspect test-image --format '{{.Config.ExposedPorts}}'
docker inspect test-image --format '{{.Config.Entrypoint}}'
```

Verify:

- `WorkingDir` is set (not empty or `/`)
- `ExposedPorts` documents the expected port
- `Entrypoint` uses exec form (JSON array), not shell form

## 7. .dockerignore exists

Verify a `.dockerignore` file is present alongside the Dockerfile and excludes at minimum:

- `.git/`
- `node_modules/`, `__pycache__/`, or equivalent language artifacts
- `.env` and secret files
- IDE configuration directories

## 8. BuildKit syntax directive

The first line of the Dockerfile must be:

```dockerfile
# syntax=docker/dockerfile:1
```

This enables BuildKit features like cache mounts and `COPY --link`.
