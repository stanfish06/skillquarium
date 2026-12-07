// Relative markdown links inside skills/: does each one name a file that exists? Offline and
// cheap (one pass over skills/**/*.md), so validate can report the broken-reference class that
// otherwise only turns up when someone follows a link by hand (#1449).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { isInstallableExtra } from "../catalog";

export interface BrokenLink {
  /** Vault-relative path of the file holding the link, `/`-separated. */
  file: string;
  line: number;
  target: string;
}

export interface LinkState {
  /** Relative links that were resolved; skipped ones (URLs, anchors, placeholders) are not counted. */
  checked: number;
  broken: BrokenLink[];
}

// [text](target) and ![alt](target), with an optional "title". The text may hold one level of
// nested brackets, as badge links do.
const LINK = /!?\[(?:[^[\]]|\[[^\]]*\])*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
// Template text rather than a path: {name}, ${VAR}, <placeholder>, globs.
const PLACEHOLDER = /[{}$<>*]/;

/** The path part of a link target to resolve, or null when the target is not a local file path. */
export function localTarget(raw: string): string | null {
  let target = raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1) : raw;
  if (target === "" || target.startsWith("#") || SCHEME.test(target)) return null;
  if (target.startsWith("/") || target.startsWith("~") || PLACEHOLDER.test(target)) return null;
  target = target.replace(/[#?].*$/, "");
  if (target === "") return null;
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

/** Links in one markdown text, outside fenced code blocks and inline code spans. */
export function linksIn(text: string): { line: number; target: string }[] {
  const found: { line: number; target: string }[] = [];
  let fence: string | null = null;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const row = lines[i] ?? "";
    const opener = FENCE.exec(row)?.[1];
    if (fence !== null) {
      // A fence closes on the same character, at least as long as the one that opened it.
      if (opener && opener[0] === fence[0] && opener.length >= fence.length) fence = null;
      continue;
    }
    if (opener) {
      fence = opener;
      continue;
    }
    // Code in backticks is not a link: `compensations[i](compCtx)`.
    const prose = row.replace(/(`+)[^`]*?\1/g, "");
    for (const match of prose.matchAll(LINK)) {
      const target = localTarget(match[1] ?? "");
      if (target !== null) found.push({ line: i + 1, target });
    }
  }
  return found;
}

const SKIP_DIRS = new Set(["node_modules", "__pycache__"]);

function markdownUnder(dir: string, out: string[]): void {
  let entries: import("node:fs").Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) markdownUnder(path, out);
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      out.push(path);
    }
  }
}

/**
 * Every relative link in skills/<id>/**.md, resolved against the directory of the file that holds
 * it (not the skill root: a reference file's links are relative to that file). Locally installed
 * extras are skipped, as embed and validate skip them elsewhere, since they are not committed.
 */
export function scanSkillLinks(root: string): LinkState {
  const skillsDir = join(root, "skills");
  const files: string[] = [];
  let ids: string[] = [];
  try {
    ids = readdirSync(skillsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !isInstallableExtra(e.name))
      .map((e) => e.name)
      .sort();
  } catch {
    return { checked: 0, broken: [] };
  }
  for (const id of ids) markdownUnder(join(skillsDir, id), files);
  let checked = 0;
  const broken: BrokenLink[] = [];
  for (const file of files.sort()) {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const link of linksIn(text)) {
      checked += 1;
      if (!existsSync(resolve(dirname(file), link.target))) {
        broken.push({
          file: relative(root, file).split("\\").join("/"),
          line: link.line,
          target: link.target,
        });
      }
    }
  }
  return { checked, broken };
}

/** skills/<id>/... -> <id>. */
export function skillOfLink(link: BrokenLink): string {
  return link.file.split("/")[1] ?? link.file;
}
