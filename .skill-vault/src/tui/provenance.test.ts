import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { RenamedEntry } from "../update/renamed";
import type { SkillRecord } from "./backend";
import { folderUrl, lockFolder, ProvenanceIndex, provenanceDetail, repoUrl } from "./provenance";

function skill(key: string): SkillRecord {
  return {
    key,
    name: key,
    description: "",
    directory: `/skills/${key}`,
    category: "software-dev",
    claude_enabled: true,
    codex_enabled: true,
    state: "enabled",
    error: null,
  };
}

const lockEntry = {
  source: "owner/repo",
  sourceType: "github",
  sourceUrl: "https://github.com/owner/repo.git",
  skillPath: "skills/alpha/SKILL.md",
  skillFolderHash: "d849ea618ba9a4e49843794c75c14d8d5245687e",
  installedAt: "2026-05-20T16:00:52.584Z",
  updatedAt: "2026-10-10T12:27:41.786Z",
};

const renamedEntry: RenamedEntry = {
  upstreamName: "animate",
  source: "emil/skills",
  sourceType: "github",
  sourceUrl: "https://github.com/emil/skills.git",
  ref: "v2",
  skillPath: "skills/animate/SKILL.md",
  skillFolderHash: "6a0393c04fe65ec31746b67956c5d7775a8b9dec",
  installedAt: "2026-07-21T05:40:00.000Z",
  updatedAt: "2026-11-25T17:10:54.560Z",
};

const profile = [
  "---",
  "name: optical-physicist",
  "metadata:",
  "  source-repo: K-Dense-AI/scientific-agents",
  "  source-commit: 896ed6ed1e1a6686572db06ca59fd1c1b0055ca7",
  "  source-path: optical-physicist/AGENTS.md",
  "---",
  "",
].join("\n");

describe("lockFolder", () => {
  test("maps a lock key to the folder the skills CLI installs it under", () => {
    expect(lockFolder("Zotero")).toBe("zotero");
    expect(lockFolder("My Skill/v2")).toBe("my-skill-v2");
    expect(lockFolder("-.edge.-")).toBe("edge");
  });
});

describe("ProvenanceIndex", () => {
  const files: Record<string, string> = {
    "/skills/profile": profile,
    "/skills/local": "---\nname: local\n---\n",
  };
  const read = (directory: string) => {
    const text = files[directory];
    if (text === undefined) throw new Error(`ENOENT ${directory}`);
    return text;
  };

  test("resolves lock, case-folded lock key, renamed, pinned, and untracked skills", () => {
    const index = new ProvenanceIndex(
      { alpha: lockEntry, Zotero: lockEntry },
      { "emil-animate": renamedEntry },
      null,
      read,
    );
    expect(index.get(skill("alpha")).kind).toBe("lock");
    expect(index.get(skill("zotero")).kind).toBe("lock");
    expect(index.get(skill("emil-animate"))).toEqual({
      kind: "renamed",
      upstreamName: "animate",
      entry: renamedEntry,
    });
    expect(index.get(skill("profile"))).toEqual({
      kind: "pinned",
      pin: {
        repo: "K-Dense-AI/scientific-agents",
        commit: "896ed6ed1e1a6686572db06ca59fd1c1b0055ca7",
        path: "optical-physicist/AGENTS.md",
      },
    });
    expect(index.get(skill("local")).kind).toBe("untracked");
    // an unreadable SKILL.md is the catalog's error to report
    expect(index.get(skill("missing")).kind).toBe("untracked");
  });

  test("reads each skill's SKILL.md once", () => {
    let reads = 0;
    const index = new ProvenanceIndex({}, {}, null, (directory) => {
      reads++;
      return read(directory);
    });
    index.get(skill("profile"));
    index.get(skill("profile"));
    expect(reads).toBe(1);
  });

  test("load reads the vault files and reports an unreadable lock", () => {
    const root = mkdtempSync(join(tmpdir(), "provenance-"));
    try {
      mkdirSync(join(root, ".skill-vault/data"), { recursive: true });
      writeFileSync(
        join(root, ".skill-lock.json"),
        JSON.stringify({ version: 3, skills: { alpha: lockEntry } }),
      );
      writeFileSync(
        join(root, ".skill-vault/data/renamed-skills.json"),
        JSON.stringify({ skills: { "emil-animate": renamedEntry } }),
      );
      const index = ProvenanceIndex.load(root);
      expect(index.error).toBeNull();
      expect(index.get(skill("alpha")).kind).toBe("lock");
      expect(index.get(skill("emil-animate")).kind).toBe("renamed");

      writeFileSync(join(root, ".skill-lock.json"), "{ not json");
      const broken = ProvenanceIndex.load(root);
      expect(broken.error).toStartWith(".skill-lock.json: ");
      expect(broken.get(skill("emil-animate")).kind).toBe("renamed");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("provenanceDetail", () => {
  test("lock entry links the repo and the skill folder", () => {
    expect(provenanceDetail({ kind: "lock", entry: lockEntry }, null)).toEqual([
      "Lock      locked in .skill-lock.json",
      "          tree d849ea6, updated 2026-10-10",
      { prefix: "Source    ", text: "owner/repo", url: "https://github.com/owner/repo" },
      {
        prefix: "          ",
        text: "skills/alpha/SKILL.md",
        url: "https://github.com/owner/repo/tree/HEAD/skills/alpha",
      },
    ]);
  });

  test("renamed entry shows the upstream name and links at its ref", () => {
    expect(provenanceDetail({ kind: "renamed", upstreamName: "animate", entry: renamedEntry }, null)).toEqual(
      [
        "Lock      locked in renamed-skills.json",
        "          upstream name animate",
        "          tree 6a0393c, updated 2026-11-25",
        { prefix: "Source    ", text: "emil/skills#v2", url: "https://github.com/emil/skills" },
        {
          prefix: "          ",
          text: "skills/animate/SKILL.md",
          url: "https://github.com/emil/skills/tree/v2/skills/animate",
        },
      ],
    );
  });

  test("pinned profile links the file at its pinned commit", () => {
    const pin = {
      repo: "K-Dense-AI/scientific-agents",
      commit: "896ed6ed1e1a",
      path: "optical-physicist/AGENTS.md",
    };
    expect(provenanceDetail({ kind: "pinned", pin }, null)).toEqual([
      "Lock      pinned to commit 896ed6e in frontmatter",
      {
        prefix: "Source    ",
        text: "K-Dense-AI/scientific-agents",
        url: "https://github.com/K-Dense-AI/scientific-agents",
      },
      {
        prefix: "          ",
        text: "optical-physicist/AGENTS.md",
        url: "https://github.com/K-Dense-AI/scientific-agents/blob/896ed6ed1e1a/optical-physicist/AGENTS.md",
      },
    ]);
  });

  test("untracked, and untracked while a lock file is unreadable", () => {
    expect(provenanceDetail({ kind: "untracked" }, null)).toEqual([
      "Lock      not locked",
      "Source    none recorded",
    ]);
    expect(provenanceDetail({ kind: "untracked" }, ".skill-lock.json: bad")).toEqual([
      "Lock      unknown: .skill-lock.json: bad",
    ]);
  });
});

describe("source URLs", () => {
  test("a git source links its https URL without .git and has no folder link", () => {
    const entry = {
      source: "https://gitlab.com/a/b.git",
      sourceType: "git",
      sourceUrl: "https://gitlab.com/a/b.git",
      skillPath: "x/SKILL.md",
    };
    expect(repoUrl(entry)).toBe("https://gitlab.com/a/b");
    expect(folderUrl(entry)).toBeNull();
  });

  test("an ssh source has no link", () => {
    expect(
      repoUrl({ source: "git@host:a/b.git", sourceType: "git", sourceUrl: "git@host:a/b.git" }),
    ).toBeNull();
  });
});
