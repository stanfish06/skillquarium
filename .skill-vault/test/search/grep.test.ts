import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { destroyFinder } from "../../src/search/fff";
import { grepSkills, outputShapeFlag } from "../../src/search/grep";

const root = mkdtempSync(join(tmpdir(), "sq-grep-"));

function skill(id: string, text: string): void {
  mkdirSync(join(root, "skills", id), { recursive: true });
  writeFileSync(join(root, "skills", id, "SKILL.md"), text);
}

skill("harmonypy", "---\nname: harmonypy\n---\n\nHarmony batch correction.\nRun harmonize() on PCA.\n");
skill(
  "htmx",
  "---\nname: htmx\n---\n\nSet the response header:\n\n    Vary: HX-Request\n\nand cache per target.\n",
);
skill("scanpy", "---\nname: scanpy\n---\n\nCall sc.pp.harmony_integrate to run Harmony.\n");

afterAll(async () => {
  await destroyFinder(root);
  rmSync(root, { recursive: true, force: true });
});

test("hits carry the skill id, the vault-relative path, the line number and the text", async () => {
  const hits = await grepSkills(root, "Harmony");
  expect(hits.map((h) => h.skill)).toEqual(["harmonypy", "scanpy"]);
  expect(hits[0]).toEqual({
    skill: "harmonypy",
    file: "skills/harmonypy/SKILL.md",
    line: 5,
    text: "Harmony batch correction.",
  });
  expect(hits[1]?.line).toBe(5);
});

test("a pattern with a colon survives the path:line:text split", async () => {
  const hits = await grepSkills(root, "Vary: HX-Request");
  expect(hits.length).toBe(1);
  expect(hits[0]?.skill).toBe("htmx");
  expect(hits[0]?.text.trim()).toBe("Vary: HX-Request");
});

// rgArgs reach ripgrep itself, so without it the fff fallback answers and ignores them.
test.skipIf(!Bun.which("rg"))("extra ripgrep flags are passed through", async () => {
  // -w makes `run` a whole word, which the line "Run harmonize() on PCA." only matches case-folded.
  expect((await grepSkills(root, "run", { rgArgs: ["-w"] })).length).toBe(2);
  expect((await grepSkills(root, "run", { rgArgs: ["-w", "--case-sensitive"] })).length).toBe(1);
});

test("no match is an empty list, not an error", async () => {
  expect(await grepSkills(root, "nothing-matches-this")).toEqual([]);
});

test("without ripgrep the fff index answers with the same skills", async () => {
  const rg = await grepSkills(root, "Harmony");
  const fff = await grepSkills(root, "Harmony", { rgPath: "/nonexistent/rg" });
  expect(fff.map((h) => h.skill)).toEqual(rg.map((h) => h.skill));
  expect(fff.map((h) => `${h.file}:${h.line}`)).toEqual(rg.map((h) => `${h.file}:${h.line}`));
});

// fff pages by file, 500 matches a page: 300 files of 2 matches each need two pages.
test("the fff fallback follows its cursor past the first page", async () => {
  const paged = mkdtempSync(join(tmpdir(), "sq-grep-paged-"));
  try {
    for (let i = 0; i < 300; i++) {
      mkdirSync(join(paged, "skills", `s${i}`), { recursive: true });
      writeFileSync(join(paged, "skills", `s${i}`, "SKILL.md"), "pagedterm one\npagedterm two\n");
    }
    const fff = await grepSkills(paged, "pagedterm", { rgPath: "/nonexistent/rg" });
    expect(fff.length).toBe(600);
    expect(new Set(fff.map((h) => h.skill)).size).toBe(300);
  } finally {
    await destroyFinder(paged);
    rmSync(paged, { recursive: true, force: true });
  }
});

test("outputShapeFlag finds shape flags, alone or in a short cluster, and skips flag values", () => {
  expect(outputShapeFlag(["-w", "-i"])).toBeUndefined();
  expect(outputShapeFlag(["-l"])).toBe("-l");
  expect(outputShapeFlag(["-il"])).toBe("-l (in -il)");
  expect(outputShapeFlag(["--count=1"])).toBe("--count=1");
  expect(outputShapeFlag(["--no-line-number"])).toBe("--no-line-number");
  expect(outputShapeFlag(["--json"])).toBe("--json");
  // -g takes a value, so the l in "-gl" and the "-l"-looking glob are not flags.
  expect(outputShapeFlag(["-g", "-l*"])).toBeUndefined();
  expect(outputShapeFlag(["-glob"])).toBeUndefined();
  expect(outputShapeFlag(["-m", "1", "-c"])).toBe("-c");
  // A long flag's separate value is not a flag either, but the flag after it still counts.
  expect(outputShapeFlag(["--replace", "-c"])).toBeUndefined();
  expect(outputShapeFlag(["--glob", "-l*", "--count"])).toBe("--count");
  expect(outputShapeFlag(["--replace=-c", "-l"])).toBe("-l");
  expect(outputShapeFlag(["-p"])).toBe("-p");
  expect(outputShapeFlag(["--quiet"])).toBe("--quiet");
  expect(outputShapeFlag(["-iq"])).toBe("-q (in -iq)");
});

// The library path, when a caller skips the command's flag check.
test.skipIf(!Bun.which("rg"))(
  "rg output that parses to no rows is an error, not an empty result",
  async () => {
    await expect(grepSkills(root, "Harmony", { rgArgs: ["-l"] })).rejects.toThrow(
      "rg matched, but its output could not be read as path:line:text rows (rg flags: -l)",
    );
  },
);
