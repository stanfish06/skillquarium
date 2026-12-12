> **Status: Draft / WIP**

# neo4j-aura-provisioning-skill

Guides agents through Neo4j Aura setup and instance management with `neo4j-cli`: import credential files, select a workspace, choose a supported Free or paid configuration, and verify database access. Read this skill before importing credentials or managing Aura resources—not only after provisioning.

Covers existing-database access without an Aura API credential, approval and retry boundaries, and asynchronous lifecycle operations. Direct REST/Python automation is an opt-in [reference](references/rest-provisioning.md); Terraform users are directed to the current provider documentation. Database imports and application development are handed to their relevant skills.

**Install:**
```bash
npx skills add https://github.com/neo4j/agent-skills --skill neo4j-aura-provisioning-skill
```

Or paste this link into your coding assistant:
https://github.com/neo4j/agent-skills/tree/main/neo4j-aura-provisioning-skill
