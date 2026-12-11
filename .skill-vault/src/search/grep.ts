// Content search across skills/: ripgrep when it is installed, the fff index when it is not.
import type { GrepCursor } from "@ff-labs/fff-bun";
import { finderFor } from "./fff";

export interface GrepHit {
  skill: string;
  /** Path relative to the vault root, so `skills/<id>/...` either way. */
  file: string;
  line: number;
  text: string;
}

export interface GrepOptions {
  /** Extra ripgrep flags, passed through before the pattern. Ignored by the fff fallback. */
  rgArgs?: string[];
  rgPath?: string;
}

const RG_FLAGS = ["--with-filename", "--line-number", "--no-heading", "-S"];
const FFF_PAGE_SIZE = 500;

/**
 * rg flags that change its output away from `path:line:text` rows: listing files or counts,
 * dropping the path or line number, JSON, headings, quiet mode, and context rows. parseRg would discard
 * every such row, so a real match would read as "no matches".
 */
const SHAPE_LONG = new Set([
  "--files-with-matches",
  "--files-without-match",
  "--count",
  "--count-matches",
  "--json",
  "--no-line-number",
  "--no-filename",
  "--null",
  "--heading",
  "--files",
  "--type-list",
  "--passthru",
  "--pretty",
  "--quiet",
  "--after-context",
  "--before-context",
  "--context",
]);
// -p is --pretty (implies --heading); -q prints nothing, which would read as "no matches".
const SHAPE_SHORT = new Set(["l", "L", "c", "N", "I", "0", "p", "q", "A", "B", "C"]);
/** Short rg flags that take a value: the rest of a cluster after one of these is that value. */
const VALUED_SHORT = new Set(["A", "B", "C", "d", "e", "E", "f", "g", "j", "m", "M", "r", "t", "T"]);
/** Long rg flags that take a value; written `--flag value`, the value is the next argument. */
const VALUED_LONG = new Set([
  "--after-context",
  "--before-context",
  "--color",
  "--colors",
  "--context",
  "--context-separator",
  "--dfa-size-limit",
  "--encoding",
  "--engine",
  "--field-context-separator",
  "--field-match-separator",
  "--file",
  "--glob",
  "--hostname-bin",
  "--hyperlink-format",
  "--iglob",
  "--ignore-file",
  "--max-columns",
  "--max-count",
  "--max-depth",
  "--max-filesize",
  "--path-separator",
  "--pre",
  "--pre-glob",
  "--regex-size-limit",
  "--regexp",
  "--replace",
  "--sort",
  "--sortr",
  "--threads",
  "--type",
  "--type-add",
  "--type-clear",
  "--type-not",
]);

/** The first rg flag in `rgArgs` that changes the output shape, as written, or undefined. */
export function outputShapeFlag(rgArgs: string[]): string | undefined {
  for (let i = 0; i < rgArgs.length; i++) {
    const arg = rgArgs[i] ?? "";
    if (arg.startsWith("--")) {
      if (SHAPE_LONG.has(arg.split("=")[0] ?? "")) return arg;
      if (!arg.includes("=") && VALUED_LONG.has(arg)) i++; // `--replace -c`: -c is the value
      continue;
    }
    if (!arg.startsWith("-") || arg.length < 2) continue;
    // A short cluster such as -il: letters until one that takes a value.
    for (let j = 1; j < arg.length; j++) {
      const flag = arg[j] ?? "";
      if (SHAPE_SHORT.has(flag)) return arg === `-${flag}` ? arg : `-${flag} (in ${arg})`;
      if (VALUED_SHORT.has(flag)) {
        if (j === arg.length - 1) i++; // its value is the next argument
        break;
      }
    }
  }
  return undefined;
}

/** `skills/<id>/<rest>` -> `<id>`; anything outside skills/ is not a skill hit. */
function skillOf(file: string): string | null {
  const parts = file.split("/");
  return parts[0] === "skills" && parts[1] ? parts[1] : null;
}

// `path:line:text`, splitting on the first two colons only so a colon in the text survives.
function parseRg(stdout: string): GrepHit[] {
  const hits: GrepHit[] = [];
  for (const row of stdout.split("\n")) {
    const first = row.indexOf(":");
    if (first < 0) continue;
    const second = row.indexOf(":", first + 1);
    if (second < 0) continue;
    const line = Number(row.slice(first + 1, second));
    if (!Number.isInteger(line)) continue;
    const file = row.slice(0, first);
    const skill = skillOf(file);
    if (skill === null) continue;
    hits.push({ skill, file, line, text: row.slice(second + 1) });
  }
  return hits;
}

async function fffGrep(root: string, pattern: string): Promise<GrepHit[]> {
  const finder = await finderFor(root);
  if (finder.api === null) throw new Error(`no ripgrep and no file index: ${finder.problem}`);
  const hits: GrepHit[] = [];
  // Each call returns one page; follow nextCursor so totals and --limit 0 see every match.
  let cursor: GrepCursor | null = null;
  do {
    const found = finder.api.grep(pattern, { mode: "regex", pageSize: FFF_PAGE_SIZE, cursor });
    if (!found.ok) throw new Error(found.error);
    for (const match of found.value.items) {
      const file = `skills/${match.relativePath}`;
      const skill = skillOf(file);
      if (skill === null) continue;
      hits.push({ skill, file, line: match.lineNumber, text: match.lineContent });
    }
    cursor = found.value.nextCursor;
  } while (cursor);
  return hits;
}

/** rg walks files in parallel, so the order it prints in is not stable; sort before returning. */
function ordered(hits: GrepHit[]): GrepHit[] {
  return hits.sort(
    (a, b) =>
      (a.skill < b.skill ? -1 : a.skill > b.skill ? 1 : 0) ||
      (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) ||
      a.line - b.line,
  );
}

/** The pattern is an argv element, never a shell word, so no quoting rule applies to it. */
export async function grepSkills(root: string, pattern: string, opts: GrepOptions = {}): Promise<GrepHit[]> {
  const rg = opts.rgPath ?? "rg";
  let proc: Bun.Subprocess<"ignore", "pipe", "pipe">;
  try {
    proc = Bun.spawn([rg, ...RG_FLAGS, ...(opts.rgArgs ?? []), "--", pattern, "skills"], {
      cwd: root,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
  } catch {
    return ordered(await fffGrep(root, pattern));
  }
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  // rg exits 1 for no matches and 2 for a real failure; 127 is the shell-less spawn of a missing rg.
  if (code === 127) return ordered(await fffGrep(root, pattern));
  if (code >= 2) throw new Error(`rg exited ${code}: ${stderr.trim().split("\n")[0] ?? ""}`);
  const hits = parseRg(stdout);
  // rg found something that is not a path:line:text row under skills/; never call that "no matches".
  if (code === 0 && hits.length === 0 && stdout.trim()) {
    const flags = opts.rgArgs?.length ? ` (rg flags: ${opts.rgArgs.join(" ")})` : "";
    throw new Error(`rg matched, but its output could not be read as path:line:text rows${flags}`);
  }
  return ordered(hits);
}
