import { afterEach, describe, expect, test } from "bun:test"
import { type BoxRenderable, type ScrollBoxRenderable, StyledText, TextRenderable } from "@opentui/core"
import { createTestRenderer, type TestRendererSetup } from "@opentui/core/testing"

import type { Tier1View } from "../eval/tier1Results"
import { SkillquariumApp, buildBenchItems, filterSkills, fuzzyScore, linkAt, tier1Label } from "./app"
import type { Catalog, Product, SkillBackend, SkillRecord } from "./backend"
import type { ArmStats, EvalRun, EvalSource } from "./evalruns"
import { ProvenanceIndex } from "./provenance"

function makeSkill(
  key: string,
  category = "software-dev",
  claude = true,
  codex = true,
): SkillRecord {
  return {
    key,
    name: key,
    description: `${key} description`,
    directory: `/skills/${key}`,
    category,
    claude_enabled: claude,
    codex_enabled: codex,
    state: claude && codex ? "enabled" : !claude && !codex ? "disabled" : "mixed",
    error: null,
  }
}

class FakeBackend implements SkillBackend {
  calls: Array<{ keys: string[]; product: Product; enabled: boolean }> = []

  constructor(readonly data: Catalog) {}

  async catalog(): Promise<Catalog> {
    return structuredClone(this.data)
  }

  async setProducts(keys: string[], product: Product, enabled: boolean): Promise<void> {
    this.calls.push({ keys, product, enabled })
    for (const key of keys) {
      const skill = this.data.skills.find((candidate) => candidate.key === key)
      if (!skill) throw new Error(`unknown skill ${key}`)
      if (product === "both" || product === "claude") skill.claude_enabled = enabled
      if (product === "both" || product === "codex") skill.codex_enabled = enabled
      skill.state =
        skill.claude_enabled && skill.codex_enabled
          ? "enabled"
          : !skill.claude_enabled && !skill.codex_enabled
            ? "disabled"
            : "mixed"
    }
  }

  async saveSnapshot(): Promise<string> {
    return "saved"
  }

  async loadSnapshot(): Promise<string> {
    return "loaded"
  }

  async preCommitReset(): Promise<string> {
    return "reset"
  }
}

let setup: TestRendererSetup | undefined

afterEach(() => {
  setup?.renderer.destroy()
  setup = undefined
})

describe("catalog filtering", () => {
  const skills = [
    makeSkill("academic-paper", "academic-pipelines", true, false),
    makeSkill("atac-seq", "single-cell-omics", false, false),
    makeSkill("playwright", "software-dev", true, true),
  ]

  test("fuzzy search matches non-contiguous names", () => {
    expect(fuzzyScore("acppr", skills[0]!)).toBeNumber()
    expect(fuzzyScore("zzzz", skills[0]!)).toBeNull()
  })

  test("combines status and category filters", () => {
    expect(filterSkills(skills, "", "mixed", "academic-pipelines").map((skill) => skill.key)).toEqual([
      "academic-paper",
    ])
    expect(filterSkills(skills, "", "codex:off", "all").map((skill) => skill.key)).toEqual([
      "academic-paper",
      "atac-seq",
    ])
  })
})

describe("OpenTUI interaction", () => {
  test("renders the table and mouse-clicks Claude independently", async () => {
    const catalog: Catalog = {
      skills: [makeSkill("alpha"), makeSkill("beta", "science", true, false)],
      categories: ["science", "software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const frame = setup.captureCharFrame()
    expect(frame).toContain("Skillquarium")
    expect(frame).toContain("alpha")
    expect(frame).toContain("Claude")
    expect(frame).toContain("Codex")

    const cell = setup.renderer.root.findDescendantById("claude-alpha") as BoxRenderable
    expect(cell).toBeDefined()
    await setup.mockMouse.click(cell.screenX + 1, cell.screenY)
    await setup.waitFor(() => backend.calls.length === 1)

    expect(backend.calls).toEqual([{ keys: ["alpha"], product: "claude", enabled: false }])
  })

  test("scrolls a long skill list with the mouse wheel", async () => {
    const catalog: Catalog = {
      skills: Array.from({ length: 80 }, (_, index) => makeSkill(`skill-${String(index).padStart(2, "0")}`)),
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 24 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const list = setup.renderer.root.findDescendantById("skill-list") as ScrollBoxRenderable
    const firstRow = setup.renderer.root.findDescendantById("skill-skill-00") as BoxRenderable
    expect(list.scrollTop).toBe(0)
    expect(list.scrollHeight).toBeGreaterThan(list.height)
    for (let index = 0; index < 20; index++) {
      await setup.mockMouse.scroll(firstRow.screenX + 5, firstRow.screenY, "down")
    }
    await setup.renderOnce()

    expect(list.scrollTop).toBeGreaterThan(0)
  })

  test("keeps keyboard focus in sync with mouse wheel scrolling", async () => {
    const catalog: Catalog = {
      skills: [
        makeSkill("agent-browser"),
        makeSkill("ai-elements"),
        ...Array.from({ length: 78 }, (_, index) =>
          makeSkill(`skill-${String(index).padStart(2, "0")}`),
        ),
      ],
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 24 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const focusedRow = setup.renderer.root.findDescendantById("skill-agent-browser") as BoxRenderable
    const detail = setup.renderer.root.findDescendantById("detail-text") as TextRenderable

    expect(detail.content.chunks.map((chunk) => chunk.text).join("")).toStartWith("agent-browser")
    await setup.mockMouse.scroll(focusedRow.screenX + 5, focusedRow.screenY, "down")
    await setup.renderOnce()

    expect(detail.content.chunks.map((chunk) => chunk.text).join("")).toStartWith("ai-elements")

    const nextRow = setup.renderer.root.findDescendantById("skill-ai-elements") as BoxRenderable
    await setup.mockMouse.scroll(nextRow.screenX + 5, nextRow.screenY, "up")
    await setup.renderOnce()

    expect(detail.content.chunks.map((chunk) => chunk.text).join("")).toStartWith("agent-browser")
  })

  test("keeps pane widths stable and table columns aligned across detail lengths", async () => {
    const short = makeSkill("a-short-skill")
    short.description = "Short description."
    const long = makeSkill("z-long-skill")
    long.description = "Long detail content that wraps without changing pane geometry. ".repeat(20)
    const catalog: Catalog = {
      skills: [short, long],
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const listPanel = setup.renderer.root.findDescendantById("list-panel") as BoxRenderable
    const detailPanel = setup.renderer.root.findDescendantById("detail-panel") as BoxRenderable
    const initialWidths = [listPanel.width, detailPanel.width]

    expect(Math.abs(listPanel.width - detailPanel.width * 2)).toBeLessThanOrEqual(1)

    const frame = setup.captureCharFrame()
    expect(frame).not.toContain("▲")
    expect(frame).not.toContain("▼")
    expect(frame).toContain("[ ]")

    for (const [headerId, rowId] of [
      ["column-mark", "mark-a-short-skill"],
      ["column-name", "name-a-short-skill"],
      ["column-category", "category-a-short-skill"],
      ["column-claude", "claude-a-short-skill"],
      ["column-codex", "codex-a-short-skill"],
      ["column-tier1", "tier1-a-short-skill"],
    ]) {
      const header = setup.renderer.root.findDescendantById(headerId!)!
      const row = setup.renderer.root.findDescendantById(rowId!)!
      expect([header.screenX, header.width]).toEqual([row.screenX, row.width])
    }

    const longRow = setup.renderer.root.findDescendantById("skill-z-long-skill") as BoxRenderable
    await setup.mockMouse.click(longRow.screenX + 1, longRow.screenY)
    setup.mockInput.pressKey("m")
    await setup.renderOnce()

    expect(setup.captureCharFrame()).toContain("[x]")
    expect([listPanel.width, detailPanel.width]).toEqual(initialWidths)
  })

  test("Ctrl-click cycles filters backward and Reset returns both to all", async () => {
    const catalog: Catalog = {
      skills: [makeSkill("alpha", "science"), makeSkill("beta", "software-dev", false, false)],
      categories: ["science", "software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const status = setup.renderer.root.findDescendantById("button-status-filter") as BoxRenderable
    const category = setup.renderer.root.findDescendantById("button-category-filter") as BoxRenderable

    await setup.mockMouse.click(status.screenX + 1, status.screenY)
    expect(setup.captureCharFrame()).toContain("Status: enabled")
    await setup.mockMouse.click(status.screenX + 1, status.screenY, 0, { modifiers: { ctrl: true } })
    expect(setup.captureCharFrame()).toContain("Status: all")

    await setup.mockMouse.click(status.screenX + 1, status.screenY)
    await setup.mockMouse.click(category.screenX + 1, category.screenY)
    expect(setup.captureCharFrame()).toContain("Category: science")

    const reset = setup.renderer.root.findDescendantById("button-reset-filters") as BoxRenderable
    expect(reset).toBeDefined()
    await setup.mockMouse.click(reset.screenX + 1, reset.screenY)

    const resetFrame = setup.captureCharFrame()
    expect(resetFrame).toContain("Status: all")
    expect(resetFrame).toContain("Category: all")
  })

  test("marks rows with M and normalizes a mixed Claude batch", async () => {
    const catalog: Catalog = {
      skills: [
        makeSkill("alpha", "software-dev", true, true),
        makeSkill("beta", "science", false, true),
      ],
      categories: ["science", "software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    setup.mockInput.pressEnter()
    setup.mockInput.pressKey("m")
    setup.mockInput.pressArrow("down")
    setup.mockInput.pressKey("m")
    setup.mockInput.pressKey("c")
    await setup.waitFor(() => backend.calls.length === 1)

    expect(backend.calls).toEqual([
      { keys: ["alpha", "beta"], product: "claude", enabled: true },
    ])
  })

  test("normalizes a fully enabled marked group off for both products", async () => {
    const catalog: Catalog = {
      skills: [makeSkill("alpha"), makeSkill("beta")],
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    setup.mockInput.pressEnter()
    setup.mockInput.pressKey("m")
    setup.mockInput.pressArrow("down")
    setup.mockInput.pressKey("m")
    setup.mockInput.pressKey(" ")
    await setup.waitFor(() => backend.calls.length === 1)

    expect(backend.calls).toEqual([
      { keys: ["alpha", "beta"], product: "both", enabled: false },
    ])
  })

  test("normalizes a mixed Codex batch on", async () => {
    const catalog: Catalog = {
      skills: [
        makeSkill("alpha", "software-dev", true, true),
        makeSkill("beta", "software-dev", true, false),
      ],
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    setup.mockInput.pressEnter()
    setup.mockInput.pressKey("m")
    setup.mockInput.pressArrow("down")
    setup.mockInput.pressKey("m")
    setup.mockInput.pressKey("x")
    await setup.waitFor(() => backend.calls.length === 1)

    expect(backend.calls).toEqual([
      { keys: ["alpha", "beta"], product: "codex", enabled: true },
    ])
  })

  test("drops marks hidden by a filter before batch toggling", async () => {
    const catalog: Catalog = {
      skills: [makeSkill("alpha"), makeSkill("beta", "software-dev", false, false)],
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    setup.mockInput.pressEnter()
    setup.mockInput.pressKey("m")
    setup.mockInput.pressArrow("down")
    setup.mockInput.pressKey("m")
    setup.mockInput.pressKey("f")
    setup.mockInput.pressKey("c")
    await setup.waitFor(() => backend.calls.length === 1)

    expect(backend.calls).toEqual([
      { keys: ["alpha"], product: "claude", enabled: false },
    ])
  })

  test("clicking a row does not let the scrollbox swallow movement keys", async () => {
    const catalog: Catalog = {
      skills: Array.from({ length: 80 }, (_, index) => makeSkill(`skill-${String(index).padStart(2, "0")}`)),
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 24 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const list = setup.renderer.root.findDescendantById("skill-list") as ScrollBoxRenderable
    const firstRow = setup.renderer.root.findDescendantById("skill-skill-00") as BoxRenderable
    await setup.mockMouse.click(firstRow.screenX + 8, firstRow.screenY)
    await setup.renderOnce()

    // A focused scrollbox would consume ↓ and scroll on its own; the second
    // row is already visible, so selecting it must not scroll at all.
    setup.mockInput.pressArrow("down")
    await setup.renderOnce()
    expect(list.scrollTop).toBe(0)
  })

  test("page down moves the selection and keeps it visible", async () => {
    const catalog: Catalog = {
      skills: Array.from({ length: 80 }, (_, index) => makeSkill(`skill-${String(index).padStart(2, "0")}`)),
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 24 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const list = setup.renderer.root.findDescendantById("skill-list") as ScrollBoxRenderable
    const firstRow = setup.renderer.root.findDescendantById("skill-skill-00") as BoxRenderable
    await setup.mockMouse.click(firstRow.screenX + 8, firstRow.screenY)
    await setup.renderOnce()

    setup.mockInput.pressKey("\u001b[6~")
    await setup.renderOnce()
    setup.mockInput.pressKey("\u001b[6~")
    await setup.renderOnce()

    const detail = setup.renderer.root.findDescendantById("detail-text") as TextRenderable
    expect(detail.content.chunks.map((chunk) => chunk.text).join("")).toStartWith("skill-20")

    const selected = setup.renderer.root.findDescendantById("skill-skill-20") as BoxRenderable
    const viewport = list.viewport
    expect(selected.y).toBeGreaterThanOrEqual(viewport.y)
    expect(selected.y).toBeLessThan(viewport.y + viewport.height)
  })

  test("marking with M keeps the scroll position stable", async () => {
    const catalog: Catalog = {
      skills: Array.from({ length: 80 }, (_, index) => makeSkill(`skill-${String(index).padStart(2, "0")}`)),
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 24 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const list = setup.renderer.root.findDescendantById("skill-list") as ScrollBoxRenderable
    const firstRow = setup.renderer.root.findDescendantById("skill-skill-00") as BoxRenderable
    setup.mockInput.pressEnter()
    for (let index = 0; index < 30; index++) {
      await setup.mockMouse.scroll(firstRow.screenX + 5, firstRow.screenY + 3, "down")
    }
    await setup.renderOnce()
    const before = list.scrollTop
    expect(before).toBeGreaterThan(0)

    setup.mockInput.pressKey("m")
    await setup.renderOnce()
    expect(list.scrollTop).toBe(before)
    expect(setup.captureCharFrame()).toContain("[x]")
  })

  test("toggling a product keeps the scroll position stable", async () => {
    const catalog: Catalog = {
      skills: Array.from({ length: 80 }, (_, index) => makeSkill(`skill-${String(index).padStart(2, "0")}`)),
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 24 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const list = setup.renderer.root.findDescendantById("skill-list") as ScrollBoxRenderable
    const firstRow = setup.renderer.root.findDescendantById("skill-skill-00") as BoxRenderable
    setup.mockInput.pressEnter()
    for (let index = 0; index < 30; index++) {
      await setup.mockMouse.scroll(firstRow.screenX + 5, firstRow.screenY + 3, "down")
    }
    await setup.renderOnce()
    const before = list.scrollTop
    expect(before).toBeGreaterThan(0)

    setup.mockInput.pressKey("c")
    await setup.waitFor(() => backend.calls.length === 1)
    await setup.renderOnce()
    expect(list.scrollTop).toBe(before)
  })

  test("drags the scrollbar thumb with the mouse", async () => {
    const catalog: Catalog = {
      skills: Array.from({ length: 80 }, (_, index) => makeSkill(`skill-${String(index).padStart(2, "0")}`)),
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 24 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const list = setup.renderer.root.findDescendantById("skill-list") as ScrollBoxRenderable
    const slider = list.verticalScrollBar.slider
    const thumb = (slider as unknown as { getThumbRect(): { x: number; y: number } }).getThumbRect()
    expect(list.scrollTop).toBe(0)

    await setup.mockMouse.pressDown(thumb.x, thumb.y)
    await setup.mockMouse.emitMouseEvent("drag", thumb.x, thumb.y + 2)
    await setup.mockMouse.release(thumb.x, thumb.y + 2)
    await setup.renderOnce()
    expect(list.scrollTop).toBeGreaterThan(0)
  })

  test("scrollbar drag keeps following when the pointer drifts off the column", async () => {
    const catalog: Catalog = {
      skills: Array.from({ length: 80 }, (_, index) => makeSkill(`skill-${String(index).padStart(2, "0")}`)),
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 24 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const list = setup.renderer.root.findDescendantById("skill-list") as ScrollBoxRenderable
    const slider = list.verticalScrollBar.slider
    const thumb = (slider as unknown as { getThumbRect(): { x: number; y: number } }).getThumbRect()

    await setup.mockMouse.pressDown(thumb.x, thumb.y)
    // pointer immediately drifts off the 1-cell scrollbar column, as real
    // mice do; the drag must keep driving the thumb anyway
    await setup.mockMouse.emitMouseEvent("drag", thumb.x - 4, thumb.y + 2)
    await setup.mockMouse.emitMouseEvent("drag", thumb.x - 4, thumb.y + 4)
    await setup.mockMouse.release(thumb.x - 4, thumb.y + 4)
    await setup.renderOnce()
    expect(list.scrollTop).toBeGreaterThan(0)
  })

  test("reused rows repaint after a toggle and drop marks a filter hid", async () => {
    const catalog: Catalog = {
      skills: [makeSkill("alpha"), makeSkill("beta", "software-dev", false, false)],
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    const claudeLabel = () => detailText("claude-alpha-label")
    expect(claudeLabel()).toBe("● on")
    setup.mockInput.pressEnter()
    setup.mockInput.pressKey("c")
    await setup.waitFor(() => claudeLabel() === "○ off")

    setup.mockInput.pressKey("m")
    expect(detailText("mark-alpha-label")).toBe("[x]")
    setup.mockInput.pressKey("/")
    await setup.mockInput.typeText("beta")
    setup.mockInput.pressBackspace()
    setup.mockInput.pressBackspace()
    setup.mockInput.pressBackspace()
    setup.mockInput.pressBackspace()
    await setup.renderOnce()
    expect(detailText("mark-alpha-label")).toBe("[ ]")
  })

  test("does not mark skills with catalog errors", async () => {
    const broken = makeSkill("broken")
    broken.claude_enabled = null
    broken.codex_enabled = null
    broken.state = "error"
    broken.error = "invalid metadata"
    const catalog: Catalog = { skills: [broken], categories: ["software-dev"] }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()

    setup.mockInput.pressEnter()
    setup.mockInput.pressKey("m")
    await setup.renderOnce()

    expect(setup.captureCharFrame()).toContain("0 marked")
    expect(backend.calls).toEqual([])
  })
})

function arm(overrides: Partial<ArmStats> = {}): ArmStats {
  return {
    n: 3,
    ok: 3,
    gated: 3,
    empty: 0,
    errors: 0,
    benchFailures: 0,
    subset: 0.5,
    full: 0.6,
    bench: null,
    reasoning: 1000,
    toolCalls: 0,
    ...overrides,
  }
}

function makeRun(runId: string, subsetWithSkill: number): EvalRun {
  return {
    runId,
    startedAt: "2026-09-13T12:00:00Z",
    configId: "smoke",
    models: ["deepseek/deepseek-v4-flash"],
    reps: 3,
    cells: 6,
    provenance: { "skill:modern-typescript": "8936df5f3be477f8" },
    skills: { "modern-typescript": { injection: "prose", version: null } },
    rows: [
      {
        model: "deepseek/deepseek-v4-flash",
        task: "ts-settings-parser",
        skill: "modern-typescript",
        baseline: arm({ subset: 0.778, full: 0.867 }),
        withSkill: arm({ ok: 2, gated: 2, errors: 1, subset: subsetWithSkill, full: 1, bench: { ns: 100, bytes: 2048, allocs: null } }),
      },
      {
        model: "deepseek/deepseek-v4-flash",
        task: "c-run-length",
        skill: null,
        baseline: arm({ subset: null, full: 1, bench: { ns: 51273, bytes: 0, allocs: 0 } }),
        withSkill: null,
      },
    ],
  }
}

class FakeEvalSource implements EvalSource {
  constructor(readonly runs: EvalRun[], readonly skills = ["modern-typescript", "zz-prefix"]) {}
  async benchmarkedSkills() {
    return this.skills
  }
  async runIds() {
    return this.runs.map((run) => run.runId)
  }
  async loadRun(runId: string) {
    const run = this.runs.find((candidate) => candidate.runId === runId)
    if (!run) throw new Error(`no run ${runId}`)
    return structuredClone(run)
  }
}

const detailText = (id: string) =>
  (setup!.renderer.root.findDescendantById(id) as TextRenderable).content.chunks.map((chunk) => chunk.text).join("")

describe("benchmark items", () => {
  test("adds a placeholder for every benchmarked skill the run lacks", () => {
    const items = buildBenchItems(makeRun("run-a", 1), ["modern-typescript", "zz-prefix"])
    expect(items.map((item) => [item.skill, item.task])).toEqual([
      ["(none)", "c-run-length"],
      ["modern-typescript", "ts-settings-parser"],
      ["zz-prefix", "-"],
    ])
    expect(buildBenchItems(null, ["zz-prefix"])[0]?.row).toBeNull()
  })
})

describe("benchmarks tab", () => {
  test("Tab and 2 switch views; the table shows arms, deltas and placeholders", async () => {
    const catalog: Catalog = { skills: [makeSkill("alpha")], categories: ["software-dev"] }
    const backend = new FakeBackend(catalog)
    const evalSource = new FakeEvalSource([makeRun("run-a", 0.9), makeRun("run-b", 1)])
    setup = await createTestRenderer({ width: 160, height: 30 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog(), { evalSource })
    await setup.waitFor(() => setup!.renderer.root.findDescendantById("bench-modern-typescript|ts-settings-parser|deepseek/deepseek-v4-flash") !== null)
    await setup.renderOnce()

    let frame = setup.captureCharFrame()
    expect(frame).toContain("Skillquarium")
    expect(frame).toContain("[ ]")
    expect(frame).not.toContain("Benchmarked skills")

    setup.mockInput.pressKey("TAB")
    await setup.renderOnce()
    frame = setup.captureCharFrame()
    expect(frame).toContain("Benchmarked skills")
    expect(frame).not.toContain("Category:")
    expect(frame).toContain("run-b")
    expect(frame).toContain("77.8→100.0")
    expect(frame).toContain("+22.2")
    expect(frame).toContain("3/3|2/2")
    expect(frame).toContain("zz-prefix")
    expect(frame).toContain("no run")
    expect(frame).toContain("c-run-length")

    const detail = detailText("bench-detail-panel-text")
    expect(detail).toStartWith("c-run-length (baseline only)")

    setup.mockInput.pressKey("ARROW_DOWN")
    await setup.renderOnce()
    expect(detailText("bench-detail-panel-text")).toStartWith("modern-typescript on ts-settings-parser")
    expect(detailText("bench-detail-panel-text")).toContain("bytes")
    expect(detailText("bench-detail-panel-text")).toContain("skill dir hash 8936df5f3be477f8")

    setup.mockInput.pressKey("[")
    await setup.waitFor(() => setup!.captureCharFrame().includes("run-a"))
    expect(setup.captureCharFrame()).toContain("77.8→90.0")

    setup.mockInput.pressKey("?")
    await setup.renderOnce()
    frame = setup.captureCharFrame()
    expect(frame).toContain("Benchmark columns")
    expect(frame).toContain("percent of all specified traits")
    setup.mockInput.pressKey("ARROW_DOWN")
    await setup.renderOnce()
    expect(detailText("bench-detail-panel-text")).toStartWith("modern-typescript on ts-settings-parser")
    setup.mockInput.pressKey("?")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).not.toContain("Benchmark columns")

    setup.mockInput.pressKey("1")
    await setup.renderOnce()
    frame = setup.captureCharFrame()
    expect(frame).toContain("Category:")
    expect(frame).not.toContain("Benchmarked skills")
    setup.mockInput.pressKey("2")
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Benchmarked skills")
  })

  test("without an eval source the tab explains itself and movement keys stay on skills", async () => {
    const catalog: Catalog = { skills: [makeSkill("alpha"), makeSkill("beta")], categories: ["software-dev"] }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog())
    await setup.renderOnce()
    setup.mockInput.pressKey("TAB")
    setup.mockInput.pressKey("TAB")
    await setup.renderOnce()
    setup.mockInput.pressKey("ARROW_DOWN")
    await setup.renderOnce()
    expect(detailText("detail-text")).toStartWith("beta")

    const tab = setup.renderer.root.findDescendantById("button-tab-bench") as BoxRenderable
    await setup.mockMouse.click(tab.screenX + 1, tab.screenY)
    await setup.renderOnce()
    expect(detailText("bench-detail-panel-text")).toContain("No eval source configured")
    setup.mockInput.pressKey("ARROW_DOWN")
    await setup.renderOnce()
    expect(detailText("detail-text")).toStartWith("beta")
  })
})

function tier1View(skill: string, overrides: Partial<Tier1View> = {}): Tier1View {
  return {
    skill,
    tree: "t",
    scannedAt: "2026-11-16T07:41:41+00:00",
    evaluator: "0.9.0",
    status: "failed",
    score: 77.5,
    grade: "C",
    failedChecks: ["Semantic Version Validation"],
    incompleteChecks: [],
    severity: { critical: 0, high: 1, medium: 2, low: 0, info: 0 },
    issues: [{ severity: "high", category: "VERSION", message: "Version '1.8' is not strict semantic version x.y.z" }],
    stale: false,
    ...overrides,
  }
}

describe("tier 1 column", () => {
  test("labels score and grade, marks stale scans, and dashes unscanned skills", () => {
    expect(tier1Label(tier1View("a"))).toBe("78 C")
    expect(tier1Label(tier1View("a", { stale: true }))).toBe("78 C*")
    expect(tier1Label(tier1View("a", { status: "error", score: null, grade: null }))).toBe("err")
    expect(tier1Label(undefined)).toBe("-")
  })

  test("shows the result in the table and its findings in the detail pane", async () => {
    const catalog: Catalog = {
      skills: [makeSkill("alpha"), makeSkill("beta"), makeSkill("gamma")],
      categories: ["software-dev"],
    }
    const backend = new FakeBackend(catalog)
    const views = new Map([
      ["alpha", tier1View("alpha")],
      ["beta", tier1View("beta", { status: "passed", score: 96, grade: "A", failedChecks: [], issues: [], stale: true })],
    ])
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog(), { tier1: { views, error: null } })
    await setup.renderOnce()

    const frame = setup.captureCharFrame()
    expect(frame).toContain("Tier 1")
    expect(frame).toContain("78 C")
    expect(frame).toContain("96 A*")
    expect(detailText("detail-text")).toContain("Tier 1    failed  77.5/C")
    expect(detailText("detail-text")).toContain("failed: Semantic Version Validation")
    expect(detailText("detail-text")).toContain("HIGH VERSION: Version '1.8'")

    const betaRow = setup.renderer.root.findDescendantById("skill-beta") as BoxRenderable
    await setup.mockMouse.click(betaRow.screenX + 1, betaRow.screenY)
    await setup.renderOnce()
    expect(detailText("detail-text")).toContain("stale: skill changed since the scan; ./skillquarium eval tier1 beta")

    const gammaRow = setup.renderer.root.findDescendantById("skill-gamma") as BoxRenderable
    await setup.mockMouse.click(gammaRow.screenX + 1, gammaRow.screenY)
    await setup.renderOnce()
    expect(detailText("detail-text")).toContain("Tier 1    not scanned   ./skillquarium eval tier1 gamma")
  })

  test("Enter opens the selected skill in an overlay; q and Esc close it without quitting", async () => {
    const catalog: Catalog = { skills: [makeSkill("alpha"), makeSkill("beta")], categories: ["software-dev"] }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog(), {
      tier1: { views: new Map([["beta", tier1View("beta")]]), error: null },
    })
    await setup.renderOnce()
    const overlay = setup.renderer.root.findDescendantById("skill-overlay") as BoxRenderable
    const betaRow = setup.renderer.root.findDescendantById("skill-beta") as BoxRenderable
    await setup.mockMouse.click(betaRow.screenX + 1, betaRow.screenY)

    for (const close of [() => setup!.mockInput.pressKey("q"), () => setup!.mockInput.pressEscape()]) {
      setup.mockInput.pressEnter()
      await setup.renderOnce()
      expect(overlay.visible).toBe(true)
      expect(overlay.title).toBe(" beta ")
      expect(detailText("skill-overlay-text")).toContain("HIGH VERSION: Version '1.8'")
      expect(setup.captureCharFrame()).toContain("Q/Esc/Enter close")

      close()
      // a lone Esc is delivered after the escape-sequence timeout
      await setup.waitFor(() => !overlay.visible)
      expect(setup.renderer.isDestroyed).toBe(false)
    }
  })

  test("an unreadable results file is reported instead of 'not scanned'", async () => {
    const catalog: Catalog = { skills: [makeSkill("alpha")], categories: ["software-dev"] }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 28 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog(), {
      tier1: { views: new Map(), error: "results.jsonl: line 2: bad" },
    })
    await setup.renderOnce()
    expect(detailText("detail-text")).toContain("Tier 1    unreadable: results.jsonl: line 2: bad")
  })
})

describe("provenance in the detail pane", () => {
  test("shows each selected skill's lock status and source", async () => {
    const catalog: Catalog = { skills: [makeSkill("alpha"), makeSkill("beta")], categories: ["software-dev"] }
    const backend = new FakeBackend(catalog)
    const provenance = new ProvenanceIndex(
      {
        alpha: {
          source: "owner/repo",
          skillPath: "skills/alpha/SKILL.md",
          skillFolderHash: "d849ea618ba9a4e4",
          updatedAt: "2026-10-10T12:27:41.786Z",
        },
      },
      {},
      null,
      () => "---\nname: beta\n---\n",
    )
    setup = await createTestRenderer({ width: 140, height: 36 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog(), { provenance })
    await setup.renderOnce()

    expect(detailText("detail-text")).toContain("Lock      locked in .skill-lock.json\n          tree d849ea6, updated 2026-10-10")
    expect(detailText("detail-text")).toContain("Source    owner/repo\n          skills/alpha/SKILL.md")
    expect(setup.captureCharFrame()).toContain("Source    owner/repo")

    setup.mockInput.pressEnter()
    setup.mockInput.pressArrow("down")
    await setup.renderOnce()
    expect(detailText("detail-text")).toStartWith("beta")
    expect(detailText("detail-text")).toContain("Lock      not locked\nSource    none recorded")
  })
})

describe("links", () => {
  test("linkAt maps a cell of wrapped text to its chunk's URL", async () => {
    setup = await createTestRenderer({ width: 30, height: 8 })
    const text = new TextRenderable(setup.renderer, {
      id: "probe",
      width: 24,
      content: new StyledText([
        { __isChunk: true, text: "Source    " },
        { __isChunk: true, text: "owner/repo", link: { url: "https://github.com/owner/repo" } },
        { __isChunk: true, text: "\n          " },
        { __isChunk: true, text: "a-very-long-path/that/wraps/SKILL.md", link: { url: "https://x/folder" } },
      ]),
    })
    setup.renderer.root.add(text)
    await setup.renderOnce()
    const at = (col: number, row: number) => linkAt(text.content.chunks, text.lineInfo, col, row)
    expect(at(0, 0)).toBeNull()
    expect(at(10, 0)).toBe("https://github.com/owner/repo")
    expect(at(19, 0)).toBe("https://github.com/owner/repo")
    expect(at(20, 0)).toBeNull()
    // the long path wraps; both of its visual lines resolve to the same link
    expect(at(12, 1)).toBe("https://x/folder")
    expect(at(0, 2)).toBe("https://x/folder")
  })

  test("clicking the Source link in the detail pane opens it; plain text does not", async () => {
    const catalog: Catalog = { skills: [makeSkill("alpha")], categories: ["software-dev"] }
    const backend = new FakeBackend(catalog)
    const opened: string[] = []
    const provenance = new ProvenanceIndex({ alpha: { source: "owner/repo", sourceType: "github" } }, {}, null, () => "")
    setup = await createTestRenderer({ width: 140, height: 36 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog(), {
      provenance,
      openUrl: (url) => opened.push(url),
    })
    await setup.renderOnce()

    const detail = setup.renderer.root.findDescendantById("detail-text") as TextRenderable
    const row = detail.plainText.split("\n").findIndex((line) => line.startsWith("Source"))
    await setup.mockMouse.click(detail.screenX + 2, detail.screenY + row)
    expect(opened).toEqual([])
    await setup.mockMouse.click(detail.screenX + 12, detail.screenY + row)
    expect(opened).toEqual(["https://github.com/owner/repo"])
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Opened https://github.com/owner/repo")
  })
})

describe("themes", () => {
  test("T rebuilds the UI in the next theme and keeps query, selection, marks, and tab", async () => {
    const catalog: Catalog = {
      skills: [makeSkill("alpha"), makeSkill("beta"), makeSkill("gamma", "data")],
      categories: ["data", "software-dev"],
    }
    const backend = new FakeBackend(catalog)
    const saved: string[] = []
    setup = await createTestRenderer({ width: 140, height: 36 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog(), {
      initialQuery: "a",
      saveTheme: (name) => saved.push(name),
    })
    await setup.renderOnce()
    setup.mockInput.pressEnter()
    setup.mockInput.pressArrow("down")
    setup.mockInput.pressKey("m")
    await setup.renderOnce()
    const before = detailText("detail-text")
    const marked = ["alpha", "beta", "gamma"].filter((key) => detailText(`mark-${key}-label`) === "[x]")
    expect(marked).toHaveLength(1)

    setup.mockInput.pressKey("t")
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(saved).toEqual(["c64"])
    expect(frame).toContain("**** SKILLQUARIUM ****")
    expect(frame).toContain("THEME: C64")
    expect(frame).not.toContain("╭")
    expect((setup.renderer.root.findDescendantById("search-input") as unknown as { value: string }).value).toBe("a")
    expect(detailText("detail-text")).toBe(before)
    expect(detailText(`mark-${marked[0]}-label`)).toBe("[x]")
    expect(frame).toContain("1 marked")
    expect(setup.renderer.root.findDescendantById("skill-alpha")).toBeDefined()

    setup.mockInput.pressKey("t")
    await setup.renderOnce()
    expect(saved).toEqual(["c64", "default"])
    expect(setup.captureCharFrame()).toContain("Skillquarium")
    expect(detailText(`mark-${marked[0]}-label`)).toBe("[x]")
  })

  test("a failed save is reported and the theme still switches", async () => {
    const catalog: Catalog = { skills: [makeSkill("alpha")], categories: ["software-dev"] }
    const backend = new FakeBackend(catalog)
    setup = await createTestRenderer({ width: 140, height: 36 })
    new SkillquariumApp(setup.renderer, backend, await backend.catalog(), {
      theme: "c64",
      saveTheme: () => {
        throw new Error("read-only")
      },
    })
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("READY.")
    setup.mockInput.pressEnter()
    setup.mockInput.pressKey("t")
    await setup.renderOnce()
    const frame = setup.captureCharFrame()
    expect(frame).toContain("Theme default; not saved: read-only")
    expect(frame).toContain("Skillquarium")
  })
})
