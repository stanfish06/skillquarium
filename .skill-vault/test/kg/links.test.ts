import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linksIn, localTarget, scanSkillLinks } from "../../src/kg/links";

const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

function vault(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "sq-links-"));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

test("localTarget keeps file paths and drops URLs, anchors, absolute paths and placeholders", () => {
  expect(localTarget("references/a.md")).toBe("references/a.md");
  expect(localTarget("../b.md#section")).toBe("../b.md");
  expect(localTarget("<with space.md>")).toBe("with space.md");
  expect(localTarget("a%20b.md")).toBe("a b.md");
  for (const skip of [
    "https://x.dev/a",
    "mailto:a@b.c",
    "#top",
    "/etc/x",
    "~/x",
    "{name}.md",
    "$DIR/a",
    "*.md",
  ]) {
    expect(localTarget(skip)).toBeNull();
  }
});

test("linksIn skips fenced blocks and inline code, and keeps line numbers", () => {
  const text = [
    "See [ref](references/a.md) and ![img](assets/b.png 'title').",
    "```go",
    "compensations[i](compCtx)",
    "```",
    "Inline `arr[i](x)` is code; [badge [x]](c.md) is a link.",
    "~~~~",
    "[not](inside.md)",
    "~~~~",
  ].join("\n");
  expect(linksIn(text)).toEqual([
    { line: 1, target: "references/a.md" },
    { line: 1, target: "assets/b.png" },
    { line: 5, target: "c.md" },
  ]);
});

// The containing file's directory, not the skill root: the mistake behind 67 false positives in #1449.
test("scanSkillLinks resolves each link against the file that holds it", () => {
  const root = vault({
    "skills/s/SKILL.md": "[ok](references/a.md) [bad](references/missing.md) [web](https://x.dev)",
    "skills/s/references/a.md": "[up](../SKILL.md) [root-relative](references/a.md)",
    "skills/t/SKILL.md": "[sibling skill](../s/SKILL.md)",
  });
  const state = scanSkillLinks(root);
  expect(state.checked).toBe(5);
  expect(state.broken).toEqual([
    { file: "skills/s/SKILL.md", line: 1, target: "references/missing.md" },
    { file: "skills/s/references/a.md", line: 1, target: "references/a.md" },
  ]);
});

test("a vault without skills/ has nothing to check", () => {
  expect(scanSkillLinks(vault({ "README.md": "[x](y.md)" }))).toEqual({ checked: 0, broken: [] });
});
