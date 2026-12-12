# Wrappers for the checks in docs/testing.md. `make help` lists targets.
.DEFAULT_GOAL := help
.PHONY: help docs check

help: ## List targets
	@awk 'BEGIN {FS = ":.*## "} /^[a-z-]+:.*## / {printf "  %-8s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

docs: ## Check doc structure, links and decision references (needs agentdoc)
	agentdoc check --walk

check: ## Types, lint, tests, local patches and the knowledge graph
	bun install --frozen-lockfile --cwd .skill-vault
	bun run --cwd .skill-vault typecheck
	bun run --cwd .skill-vault lint
	bun test --cwd .skill-vault
	./skillquarium overrides --check
	./skillquarium validate
