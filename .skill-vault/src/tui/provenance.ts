import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { folderOf, type ProfilePin, profilePin } from "../update/drift";
import { loadRenamed, type Renamed, renamedPath } from "../update/renamed";
import type { SkillRecord } from "./backend";

const LockEntrySchema = z.looseObject({
  source: z.string().optional(),
  sourceType: z.string().optional(),
  sourceUrl: z.string().optional(),
  ref: z.string().optional(),
  skillPath: z.string().optional(),
  skillFolderHash: z.string().optional(),
  updatedAt: z.string().optional(),
});
type LockEntry = z.infer<typeof LockEntrySchema>;

const LockSchema = z.looseObject({ skills: z.record(z.string(), LockEntrySchema) });

/** Where a skill's upstream copy is recorded, if anywhere. */
export type Provenance =
  | { kind: "lock"; entry: LockEntry }
  | { kind: "renamed"; upstreamName: string; entry: LockEntry }
  | { kind: "pinned"; pin: ProfilePin }
  | { kind: "untracked" };

/**
 * The folder name the skills CLI installs a lock key under (vercel-labs/skills sanitizeName),
 * so the lock key `Zotero` finds `skills/zotero`. Its non-ASCII fallback is left out: every
 * key in this vault is ASCII.
 */
export function lockFolder(key: string): string {
  return key
    .toLowerCase()
    .normalize("NFC")
    .replace(/[^a-z0-9._]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");
}

/**
 * Skill key -> provenance. The lock and renamed files are read once; a profile pin is read
 * from the skill's own SKILL.md the first time that skill is asked for.
 */
export class ProvenanceIndex {
  private readonly lock = new Map<string, LockEntry>();
  private readonly cache = new Map<string, Provenance>();

  constructor(
    lock: Record<string, LockEntry>,
    private readonly renamed: Renamed,
    /** Why .skill-lock.json or renamed-skills.json could not be read; shown in the detail pane. */
    readonly error: string | null = null,
    private readonly readSkill: (directory: string) => string = (directory) =>
      readFileSync(join(directory, "SKILL.md"), "utf8"),
  ) {
    for (const [key, entry] of Object.entries(lock)) this.lock.set(lockFolder(key), entry);
  }

  /** Never throws: an unreadable file leaves its source empty and lands in `error`. */
  static load(root: string): ProvenanceIndex {
    const errors: string[] = [];
    let lock: Record<string, LockEntry> = {};
    let renamed: Renamed = {};
    try {
      lock = LockSchema.parse(JSON.parse(readFileSync(join(root, ".skill-lock.json"), "utf8"))).skills;
    } catch (e) {
      errors.push(`.skill-lock.json: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      renamed = loadRenamed(renamedPath(root));
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
    return new ProvenanceIndex(lock, renamed, errors.length ? errors.join("; ") : null);
  }

  get(skill: SkillRecord): Provenance {
    const cached = this.cache.get(skill.key);
    if (cached) return cached;
    const provenance = this.resolve(skill);
    this.cache.set(skill.key, provenance);
    return provenance;
  }

  private resolve(skill: SkillRecord): Provenance {
    const locked = this.lock.get(skill.key);
    if (locked) return { kind: "lock", entry: locked };
    const renamed = this.renamed[skill.key];
    if (renamed) return { kind: "renamed", upstreamName: renamed.upstreamName, entry: renamed };
    let text: string;
    try {
      text = this.readSkill(skill.directory);
    } catch {
      // the catalog already reports an unreadable SKILL.md as the skill's error
      return { kind: "untracked" };
    }
    const pin = profilePin(text);
    return pin ? { kind: "pinned", pin } : { kind: "untracked" };
  }
}

/** A detail line whose `text` is a link to `url`, after an unlinked `prefix`. */
export interface LinkedLine {
  prefix: string;
  text: string;
  url: string;
}

export type DetailLine = string | LinkedLine;

const short = (sha: string | undefined) => sha?.slice(0, 7) ?? "";

const GITHUB_REPO = /^[\w.-]+\/[\w.-]+$/;

/** The repository's web page: GitHub for an `owner/repo` source, else an http(s) sourceUrl without `.git`. */
export function repoUrl(entry: LockEntry): string | null {
  if (entry.source && GITHUB_REPO.test(entry.source) && (entry.sourceType ?? "github") === "github") {
    return `https://github.com/${entry.source}`;
  }
  if (entry.sourceUrl && /^https?:\/\//.test(entry.sourceUrl)) return entry.sourceUrl.replace(/\.git$/, "");
  return null;
}

/** The skill's folder upstream at the tracked ref; GitHub sources only. */
export function folderUrl(entry: LockEntry): string | null {
  const repo = repoUrl(entry);
  if (!repo?.startsWith("https://github.com/") || !entry.skillPath) return null;
  return `${repo}/tree/${entry.ref ?? "HEAD"}/${encodeURI(folderOf(entry.skillPath))}`;
}

const PAD = " ".repeat(10);

/** `prefix` then `text`, linked when there is a URL. */
function line(prefix: string, text: string, url: string | null): DetailLine {
  return url ? { prefix, text, url } : prefix + text;
}

/** Lock and Source lines for the detail pane, label column padded like the rest of it. */
export function provenanceDetail(provenance: Provenance, error: string | null): DetailLine[] {
  const lockLines = (file: string, entry: LockEntry, upstreamName?: string): DetailLine[] => {
    const tree = entry.skillFolderHash ? `tree ${short(entry.skillFolderHash)}` : "";
    const updated = entry.updatedAt ? `updated ${entry.updatedAt.slice(0, 10)}` : "";
    const stamp = [tree, updated].filter(Boolean).join(", ");
    const source = `${entry.source ?? entry.sourceUrl ?? "unknown"}${entry.ref ? `#${entry.ref}` : ""}`;
    return [
      `Lock      locked in ${file}`,
      upstreamName ? `${PAD}upstream name ${upstreamName}` : null,
      stamp ? `${PAD}${stamp}` : null,
      line("Source    ", source, repoUrl(entry)),
      entry.skillPath ? line(PAD, entry.skillPath, folderUrl(entry)) : null,
    ].filter((detail): detail is DetailLine => detail !== null);
  };
  switch (provenance.kind) {
    case "lock":
      return lockLines(".skill-lock.json", provenance.entry);
    case "renamed":
      return lockLines("renamed-skills.json", provenance.entry, provenance.upstreamName);
    case "pinned": {
      const { repo, commit, path } = provenance.pin;
      const github = GITHUB_REPO.test(repo) ? `https://github.com/${repo}` : null;
      return [
        `Lock      pinned to commit ${short(commit)} in frontmatter`,
        line("Source    ", repo, github),
        ...(path ? [line(PAD, path, github && `${github}/blob/${commit}/${encodeURI(path)}`)] : []),
      ];
    }
    case "untracked":
      // with a lock file unreadable, "not locked" may be wrong; say why instead
      return error ? [`Lock      unknown: ${error}`] : ["Lock      not locked", "Source    none recorded"];
  }
}
