import {
  BoxRenderable,
  fg,
  InputRenderable,
  InputRenderableEvents,
  LinearScrollAccel,
  link,
  ScrollBoxRenderable,
  StyledText,
  TextAttributes,
  TextRenderable,
  type CliRenderer,
  type KeyEvent,
  type LineInfo,
  type MouseEvent,
  type TextChunk,
  underline,
} from "@opentui/core"

import type { Tier1View } from "../eval/tier1Results"
import type { Catalog, Product, SkillBackend, SkillRecord } from "./backend"
import type { ArmStats, BenchRow, EvalRun, EvalSource } from "./evalruns"
import { type DetailLine, ProvenanceIndex, provenanceDetail } from "./provenance"
import { nextTheme, type Palette, type Theme, type ThemeName, THEMES } from "./theme"

const NAME_COLUMN_GROW = 3
const CATEGORY_COLUMN_GROW = 2
const NAME_COLUMN_MIN_WIDTH = 14
const CATEGORY_COLUMN_MIN_WIDTH = 12
const MARK_COLUMN_WIDTH = 5
const PRODUCT_COLUMN_WIDTH = 9
const TIER1_COLUMN_WIDTH = 9

const BENCH_SKILL_GROW = 4
const BENCH_TEXT_GROW = 3
const BENCH_TEXT_MIN_WIDTH = 16
const BENCH_MODEL_GROW = 2
const BENCH_MODEL_MIN_WIDTH = 14
const BENCH_GATE_WIDTH = 11
const BENCH_PCT_WIDTH = 13
const BENCH_DELTA_WIDTH = 8

export const STATUS_FILTERS = [
  "all",
  "enabled",
  "disabled",
  "mixed",
  "error",
  "claude:on",
  "claude:off",
  "codex:on",
  "codex:off",
] as const

export type StatusFilter = (typeof STATUS_FILTERS)[number]

export type Tab = "skills" | "bench"

export interface Tier1State {
  views: ReadonlyMap<string, Tier1View>
  /** Why eval/tier1/results.jsonl could not be read, shown in the detail pane. */
  error: string | null
}

// "77 C", "*" when the skill changed since the scan, "-" when never scanned
export function tier1Label(view: Tier1View | undefined): string {
  if (!view) return "-"
  const base = view.status === "error" ? "err" : `${view.score === null ? "?" : Math.round(view.score)} ${view.grade ?? ""}`.trim()
  return view.stale ? `${base}*` : base
}

function tier1Color(view: Tier1View | undefined, c: Palette): string {
  if (!view || view.stale) return c.muted
  switch (view.status) {
    case "passed":
      return c.enabled
    case "failed":
      return c.disabled
    case "incomplete":
      return c.mixed
    case "error":
      return c.error
  }
}

export function tier1Detail(key: string, tier1: Tier1State): string[] {
  const pad = "          "
  const rerun = `./skillquarium eval tier1 ${key}`
  const view = tier1.views.get(key)
  if (!view) return [`Tier 1    ${tier1.error ? `unreadable: ${tier1.error}` : `not scanned   ${rerun}`}`]
  const score = view.score === null ? "" : `  ${view.score.toFixed(1)}/${view.grade ?? "?"}`
  const counts = Object.entries(view.severity)
    .filter(([, n]) => n > 0)
    .map(([severity, n]) => `${severity} ${n}`)
    .join(" · ")
  return [
    `Tier 1    ${view.status}${score}`,
    `${pad}skillevaluator ${view.evaluator}, ${view.scannedAt.slice(0, 10)}`,
    view.stale ? `${pad}stale: skill changed since the scan; ${rerun}` : null,
    view.failedChecks.length ? `${pad}failed: ${view.failedChecks.join(", ")}` : null,
    view.incompleteChecks.length ? `${pad}incomplete: ${view.incompleteChecks.join(", ")}` : null,
    counts ? `${pad}${counts}` : null,
    view.error ? `${pad}${view.error}` : null,
    ...view.issues.map((issue) => `  ${issue.severity.toUpperCase()} ${issue.category}: ${issue.message}`),
  ].filter((line): line is string => line !== null)
}

function fuzzyTokenScore(token: string, value: string): number | null {
  const direct = value.indexOf(token)
  if (direct >= 0) return 200 - direct - Math.max(0, value.length - token.length) * 0.01

  let cursor = 0
  let first = -1
  let previous = -1
  let gaps = 0
  for (const character of token) {
    const index = value.indexOf(character, cursor)
    if (index < 0) return null
    if (first < 0) first = index
    if (previous >= 0) gaps += index - previous - 1
    previous = index
    cursor = index + 1
  }
  return 100 - first - gaps * 2
}

// lowercased search text per record; a catalog refresh yields new records
const searchText = new WeakMap<SkillRecord, { identity: string; description: string }>()

export function fuzzyScore(query: string, skill: SkillRecord): number | null {
  const tokens = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return 0
  let text = searchText.get(skill)
  if (!text) {
    text = {
      identity: `${skill.name} ${skill.key} ${skill.category}`.toLocaleLowerCase(),
      description: skill.description.toLocaleLowerCase(),
    }
    searchText.set(skill, text)
  }
  const { identity, description } = text
  let score = 0
  for (const token of tokens) {
    const identityScore = fuzzyTokenScore(token, identity)
    const descriptionIndex = description.indexOf(token)
    const tokenScore = identityScore ?? (descriptionIndex >= 0 ? 75 - descriptionIndex * 0.01 : null)
    if (tokenScore === null) return null
    score += tokenScore
  }
  return score
}

function matchesStatus(skill: SkillRecord, filter: StatusFilter): boolean {
  switch (filter) {
    case "all":
      return true
    case "enabled":
    case "disabled":
    case "mixed":
    case "error":
      return skill.state === filter
    case "claude:on":
      return skill.claude_enabled === true
    case "claude:off":
      return skill.claude_enabled === false
    case "codex:on":
      return skill.codex_enabled === true
    case "codex:off":
      return skill.codex_enabled === false
  }
}

export function filterSkills(
  skills: SkillRecord[],
  query: string,
  statusFilter: StatusFilter,
  categoryFilter: string,
): SkillRecord[] {
  return skills
    .map((skill) => ({ skill, score: fuzzyScore(query, skill) }))
    .filter(
      (entry): entry is { skill: SkillRecord; score: number } =>
        entry.score !== null &&
        matchesStatus(entry.skill, statusFilter) &&
        (categoryFilter === "all" || entry.skill.category === categoryFilter),
    )
    .sort((left, right) => right.score - left.score || left.skill.name.localeCompare(right.skill.name))
    .map((entry) => entry.skill)
}

function stateColor(skill: SkillRecord, c: Palette): string {
  return c[skill.state]
}

function productLabel(enabled: boolean | null): string {
  if (enabled === null) return "! error"
  return enabled ? "● on" : "○ off"
}

function productColor(enabled: boolean | null, c: Palette): string {
  if (enabled === null) return c.error
  return enabled ? c.enabled : c.disabled
}

export interface BenchItem {
  key: string
  skill: string
  task: string
  model: string
  row: BenchRow | null
}

/** One item per report row, plus one placeholder per benchmarked skill the run has no row for. */
export function buildBenchItems(run: EvalRun | null, benchmarkedSkills: string[]): BenchItem[] {
  const items: BenchItem[] = []
  const seen = new Set<string>()
  for (const row of run?.rows ?? []) {
    const skill = row.skill ?? "(none)"
    if (row.skill) seen.add(row.skill)
    items.push({ key: `${skill}|${row.task}|${row.model}`, skill, task: row.task, model: row.model, row })
  }
  for (const skill of benchmarkedSkills) {
    if (!seen.has(skill)) items.push({ key: `${skill}|-|-`, skill, task: "-", model: "-", row: null })
  }
  return items.sort(
    (left, right) =>
      left.skill.localeCompare(right.skill) || left.task.localeCompare(right.task) || left.model.localeCompare(right.model),
  )
}

const pct = (value: number | null | undefined) => (value === null || value === undefined ? "-" : (value * 100).toFixed(1))
const pctPair = (base: ArmStats, skill: ArmStats | null, field: "subset" | "full") =>
  skill ? `${pct(base[field])}→${pct(skill[field])}` : pct(base[field])
const delta = (base: ArmStats, skill: ArmStats | null, field: "subset" | "full") => {
  if (!skill || base[field] === null || skill[field] === null) return "-"
  const value = (skill[field] - base[field]) * 100
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}`
}
const deltaColor = (text: string, c: Palette) =>
  text.startsWith("+") && text !== "+0.0" ? c.enabled : text.startsWith("-") && text !== "-" ? c.disabled : c.muted
const gate = (stats: ArmStats) => `${stats.ok}/${stats.gated}`
const num = (value: number | null | undefined) => (value === null || value === undefined ? "-" : String(Math.round(value)))
const modelName = (model: string) => model.split("/").pop() ?? model

interface ButtonParts {
  box: BoxRenderable
  label: TextRenderable
}

interface SkillRow {
  skill: SkillRecord
  marked: boolean
  row: BoxRenderable
  mark: TextRenderable
  name: TextRenderable
  category: TextRenderable
  claude: TextRenderable
  codex: TextRenderable
  tier1: TextRenderable
}

export interface AppOptions {
  initialQuery?: string
  evalSource?: EvalSource
  tier1?: Tier1State
  provenance?: ProvenanceIndex
  theme?: ThemeName
  /** Opens a clicked link; defaults to the platform opener. */
  openUrl?: (url: string) => void
  /** Persists the theme chosen with T; throws to report a failed save. */
  saveTheme?: (name: ThemeName) => void
}

/** Hand a URL to the desktop opener without waiting for it. */
export function openExternal(url: string): void {
  const command =
    process.platform === "darwin"
      ? ["open", url]
      : process.platform === "win32"
        ? ["cmd", "/c", "start", "", url]
        : ["xdg-open", url]
  Bun.spawn(command, { stdio: ["ignore", "ignore", "ignore"] }).unref()
}

/**
 * The link under a cell of a wrapped text renderable. `lineStartCols` holds each visual line's
 * column offset into the whole text, a newline counting as one column, so the offset is matched
 * against the chunks' cumulative display widths.
 */
export function linkAt(chunks: readonly TextChunk[], info: LineInfo, col: number, row: number): string | null {
  const start = info.lineStartCols[row]
  const width = info.lineWidthCols[row]
  if (start === undefined || width === undefined || col < 0 || col >= width) return null
  const target = start + col
  let offset = 0
  for (const chunk of chunks) {
    const span = Bun.stringWidth(chunk.text.replaceAll("\n", " "))
    if (target < offset + span) return chunk.link?.url ?? null
    offset += span
  }
  return null
}

const plain = (text: string): TextChunk => ({ __isChunk: true, text })

export class SkillquariumApp {
  private catalogData: Catalog
  private query = ""
  private statusFilter: StatusFilter = "all"
  private categoryFilter = "all"
  private categories: string[]
  private filtered: SkillRecord[] = []
  private selectedKey: string | null = null
  private readonly markedKeys = new Set<string>()
  private busy = false
  private resetArmedAt = 0
  private activeTab: Tab = "skills"

  private root!: BoxRenderable
  private search!: InputRenderable
  private summary!: TextRenderable
  private statusButton!: ButtonParts
  private categoryButton!: ButtonParts
  private tabButtons!: Record<Tab, ButtonParts>
  private skillsView!: BoxRenderable
  private list!: ScrollBoxRenderable
  private detail!: TextRenderable
  private shortcuts!: TextRenderable
  private message!: TextRenderable
  private rows: BoxRenderable[] = []
  // one row per skill, built once and re-parented when the filter changes
  private readonly skillRows = new Map<string, SkillRow>()

  private benchView!: BoxRenderable
  private benchRunButton!: ButtonParts
  private benchList!: ScrollBoxRenderable
  private benchDetail!: TextRenderable
  private benchRows: BoxRenderable[] = []
  private benchRowByKey = new Map<string, BoxRenderable>()
  private benchItems: BenchItem[] = []
  private benchSelectedKey: string | null = null
  private benchmarkedSkills: string[] = []
  private runIds: string[] = []
  private runIndex = -1
  private run: EvalRun | null = null
  private benchError: string | null = null
  private help!: BoxRenderable
  private overlay!: BoxRenderable
  private overlayScroll!: ScrollBoxRenderable
  private overlayText!: TextRenderable

  private theme: Theme
  private readonly evalSource?: EvalSource
  private readonly tier1: Tier1State
  private readonly provenance: ProvenanceIndex
  private readonly openUrl: (url: string) => void
  private readonly saveTheme?: (name: ThemeName) => void

  constructor(
    private readonly renderer: CliRenderer,
    private readonly backend: SkillBackend,
    catalog: Catalog,
    options: AppOptions = {},
  ) {
    this.catalogData = catalog
    this.categories = ["all", ...catalog.categories]
    this.query = options.initialQuery ?? ""
    this.evalSource = options.evalSource
    this.tier1 = options.tier1 ?? { views: new Map(), error: null }
    this.provenance = options.provenance ?? new ProvenanceIndex({}, {})
    this.theme = THEMES[options.theme ?? "default"]
    this.openUrl = options.openUrl ?? openExternal
    this.saveTheme = options.saveTheme

    this.build()
    this.renderer.keyInput.on("keypress", this.handleKey)
    this.applyFilters()
    this.updateTabChrome()
    this.search.focus()
    void this.loadBench()
  }

  private get c(): Palette {
    return this.theme.colors
  }

  /** Text the app draws itself, cased for the theme. */
  private label(text: string): string {
    return this.theme.upper ? text.toUpperCase() : text
  }

  /** Every renderable, colored from `this.theme`; `switchTheme` tears this tree down and calls it again. */
  private build(): void {
    const renderer = this.renderer
    // the frame shows around the screen only when its color differs from the background
    this.root = new BoxRenderable(renderer, {
      id: "skillquarium-app",
      width: "100%",
      height: "100%",
      flexDirection: "column",
      backgroundColor: this.c.frame,
      paddingX: this.theme.frameX,
      paddingY: this.theme.frameY,
    })
    const screen = new BoxRenderable(renderer, {
      id: "screen",
      width: "100%",
      flexGrow: 1,
      flexDirection: "column",
      backgroundColor: this.c.background,
      gap: 1,
    })
    this.root.add(screen)

    const heading = new BoxRenderable(renderer, {
      id: "heading",
      width: "100%",
      height: 1,
      flexDirection: "row",
      justifyContent: "space-between",
    })
    heading.add(
      new TextRenderable(renderer, {
        id: "title",
        content: this.theme.title,
        fg: this.c.accent,
        attributes: TextAttributes.BOLD,
        height: 1,
      }),
    )
    this.summary = new TextRenderable(renderer, {
      id: "summary",
      content: "",
      fg: this.c.muted,
      height: 1,
    })
    heading.add(this.summary)
    screen.add(heading)

    const tabs = new BoxRenderable(renderer, {
      id: "tabs",
      width: "100%",
      height: 1,
      flexDirection: "row",
      gap: 1,
    })
    const tabResting = (tab: Tab) => () => (tab === this.activeTab ? this.c.tabActive : this.c.button)
    this.tabButtons = {
      skills: this.createButton("tab-skills", "1 Skills", 12, () => this.showTab("skills"), tabResting("skills")),
      bench: this.createButton("tab-bench", "2 Benchmarks", 15, () => this.showTab("bench"), tabResting("bench")),
    }
    tabs.add(this.tabButtons.skills.box)
    tabs.add(this.tabButtons.bench.box)
    tabs.add(
      new TextRenderable(renderer, {
        id: "tabs-help",
        content: this.label("Tab switches"),
        fg: this.c.muted,
        flexGrow: 1,
        height: 1,
      }),
    )
    tabs.add(this.createButton("theme", `Theme: ${this.theme.name}`, 16, () => this.switchTheme()).box)
    screen.add(tabs)

    this.skillsView = new BoxRenderable(renderer, {
      id: "skills-view",
      width: "100%",
      flexGrow: 1,
      flexDirection: "column",
      gap: 1,
    })

    const searchBar = new BoxRenderable(renderer, {
      id: "search-bar",
      width: "100%",
      height: 3,
      borderStyle: this.theme.border,
      borderColor: this.c.border,
      backgroundColor: this.c.panel,
      paddingX: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 1,
    })
    searchBar.add(
      new TextRenderable(renderer, {
        id: "search-label",
        content: this.label("Search"),
        fg: this.c.muted,
        width: 7,
        height: 1,
      }),
    )
    this.search = new InputRenderable(renderer, {
      id: "search-input",
      value: this.query,
      placeholder: this.label("fuzzy find by name, description, or category…"),
      flexGrow: 1,
      backgroundColor: this.c.panelAlt,
      focusedBackgroundColor: this.c.selected,
      textColor: this.c.text,
      cursorColor: this.c.accent,
    })
    this.search.on(InputRenderableEvents.INPUT, (value: string) => {
      this.query = value
      this.applyFilters()
    })
    searchBar.add(this.search)
    searchBar.add(this.createButton("save", "Save", 9, () => void this.saveSnapshot()).box)
    searchBar.add(this.createButton("reload", "Reload", 10, () => void this.loadSnapshot()).box)
    searchBar.add(this.createButton("reset", "Activate all", 14, () => void this.armOrReset()).box)
    this.skillsView.add(searchBar)

    const filters = new BoxRenderable(renderer, {
      id: "filters",
      width: "100%",
      height: 3,
      borderStyle: this.theme.border,
      borderColor: this.c.border,
      backgroundColor: this.c.panel,
      paddingX: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 1,
    })
    filters.add(
      new TextRenderable(renderer, {
        id: "filter-label",
        content: this.label("Filters"),
        fg: this.c.muted,
        width: 7,
        height: 1,
      }),
    )
    this.statusButton = this.createButton("status-filter", "", 20, (event) =>
      this.cycleStatus(event.modifiers.ctrl ? -1 : 1),
    )
    this.categoryButton = this.createButton("category-filter", "", 30, (event) =>
      this.cycleCategory(event.modifiers.ctrl ? -1 : 1),
    )
    filters.add(this.statusButton.box)
    filters.add(this.categoryButton.box)
    filters.add(this.createButton("reset-filters", "Reset", 9, () => this.resetFilters()).box)
    filters.add(
      new TextRenderable(renderer, {
        id: "filter-help",
        content: this.label("click / Ctrl-click to cycle"),
        fg: this.c.muted,
        flexGrow: 1,
        flexBasis: 0,
        minWidth: 0,
        overflow: "hidden",
        height: 1,
      }),
    )
    this.skillsView.add(filters)

    const content = new BoxRenderable(renderer, {
      id: "content",
      width: "100%",
      flexGrow: 1,
      flexDirection: "row",
      gap: 1,
      overflow: "hidden",
    })
    const listPanel = new BoxRenderable(renderer, {
      id: "list-panel",
      flexGrow: 2,
      flexBasis: 0,
      // minimums in the same 2:1 ratio as flex growth keeps the pane ratio stable
      minWidth: 56,
      flexShrink: 1,
      height: "100%",
      borderStyle: this.theme.border,
      borderColor: this.c.border,
      title: this.label(" Skills "),
      titleColor: this.c.accent,
      backgroundColor: this.c.panel,
      flexDirection: "column",
      // no overflow: "hidden": OpenTUI 0.5.1 offsets a bordered box's hit-grid
      // scissor by its border and the scrollbar column loses mouse events
    })
    const columns = new BoxRenderable(renderer, {
      id: "columns",
      width: "100%",
      height: 1,
      flexDirection: "row",
      backgroundColor: this.c.panelAlt,
      // match the scrollbox's 1-cell scrollbar inset
      paddingRight: 1,
    })
    columns.add(this.tableCell("column-mark", this.label("Mark"), this.c.muted, undefined, undefined, MARK_COLUMN_WIDTH))
    columns.add(
      this.tableCell("column-name", this.label("Skill"), this.c.muted, NAME_COLUMN_GROW, NAME_COLUMN_MIN_WIDTH, undefined, 2),
    )
    columns.add(
      this.tableCell("column-category", this.label("Category"), this.c.muted, CATEGORY_COLUMN_GROW, CATEGORY_COLUMN_MIN_WIDTH),
    )
    columns.add(this.tableCell("column-claude", this.label("Claude"), this.c.muted, undefined, undefined, PRODUCT_COLUMN_WIDTH))
    columns.add(this.tableCell("column-codex", this.label("Codex"), this.c.muted, undefined, undefined, PRODUCT_COLUMN_WIDTH))
    columns.add(this.tableCell("column-tier1", this.label("Tier 1"), this.c.muted, undefined, undefined, TIER1_COLUMN_WIDTH))
    listPanel.add(columns)
    this.list = this.createScrollList("skill-list")
    this.installScrollbarDrag(this.list)
    listPanel.add(this.list)
    content.add(listPanel)

    const detailPanel = this.createDetailPanel("detail-panel", this.label(" Details "))
    this.detail = detailPanel.text
    content.add(detailPanel.box)
    this.skillsView.add(content)
    screen.add(this.skillsView)

    this.benchView = new BoxRenderable(renderer, {
      id: "bench-view",
      width: "100%",
      flexGrow: 1,
      flexDirection: "column",
      gap: 1,
      visible: false,
    })
    const benchBar = new BoxRenderable(renderer, {
      id: "bench-bar",
      width: "100%",
      height: 3,
      borderStyle: this.theme.border,
      borderColor: this.c.border,
      backgroundColor: this.c.panel,
      paddingX: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 1,
    })
    benchBar.add(new TextRenderable(renderer, { id: "bench-run-label", content: this.label("Run"), fg: this.c.muted, width: 4, height: 1 }))
    benchBar.add(this.createButton("bench-prev", "‹", 3, () => void this.cycleRun(-1)).box)
    this.benchRunButton = this.createButton("bench-run", "", 44, () => void this.cycleRun(1))
    benchBar.add(this.benchRunButton.box)
    benchBar.add(this.createButton("bench-next", "›", 3, () => void this.cycleRun(1)).box)
    benchBar.add(this.createButton("bench-refresh", "Refresh", 10, () => void this.loadBench(true)).box)
    benchBar.add(
      new TextRenderable(renderer, {
        id: "bench-help",
        content: this.label("[ ] switch run   eval/README.md explains the columns"),
        fg: this.c.muted,
        flexGrow: 1,
        flexBasis: 0,
        minWidth: 0,
        overflow: "hidden",
        height: 1,
      }),
    )
    this.benchView.add(benchBar)

    const benchContent = new BoxRenderable(renderer, {
      id: "bench-content",
      width: "100%",
      flexGrow: 1,
      flexDirection: "row",
      gap: 1,
      overflow: "hidden",
    })
    const benchPanel = new BoxRenderable(renderer, {
      id: "bench-panel",
      flexGrow: 2,
      flexBasis: 0,
      minWidth: 56,
      flexShrink: 1,
      height: "100%",
      borderStyle: this.theme.border,
      borderColor: this.c.border,
      title: this.label(" Benchmarked skills "),
      titleColor: this.c.accent,
      backgroundColor: this.c.panel,
      flexDirection: "column",
    })
    const benchColumns = new BoxRenderable(renderer, {
      id: "bench-columns",
      width: "100%",
      height: 1,
      flexDirection: "row",
      backgroundColor: this.c.panelAlt,
      paddingRight: 1,
    })
    for (const cell of this.benchCells("bench-column", {
      skill: "Skill",
      task: "Task",
      model: "Model",
      gate: "compiled",
      subset: "skill% b→s",
      full: "full% b→s",
      dSubset: "Δskill",
      dFull: "Δfull",
    }, undefined, true)) {
      benchColumns.add(cell)
    }
    benchPanel.add(benchColumns)
    this.benchList = this.createScrollList("bench-list")
    this.installScrollbarDrag(this.benchList)
    benchPanel.add(this.benchList)
    benchContent.add(benchPanel)
    const benchDetailPanel = this.createDetailPanel("bench-detail-panel", this.label(" Result "))
    this.benchDetail = benchDetailPanel.text
    benchContent.add(benchDetailPanel.box)
    this.benchView.add(benchContent)
    screen.add(this.benchView)

    this.help = new BoxRenderable(renderer, {
      id: "bench-help-overlay",
      position: "absolute",
      left: "10%",
      top: 4,
      width: "80%",
      zIndex: 10,
      visible: false,
      borderStyle: this.theme.border,
      borderColor: this.c.accent,
      title: this.label(" Benchmark columns "),
      titleColor: this.c.accent,
      backgroundColor: this.c.panelAlt,
      padding: 1,
      onMouseDown: (event) => {
        event.stopPropagation()
        this.toggleHelp()
      },
    })
    this.help.add(
      new TextRenderable(renderer, {
        id: "bench-help-text",
        fg: this.c.text,
        width: "100%",
        content: [
          "skill%     percent of the traits specified in the skill that the code implements",
          "full%      percent of all specified traits that the code implements",
          "b→s        without the skill → with the skill",
          "Δskill     skill% with minus without, percentage points",
          "Δfull      same for full%",
          "compiled   compiled and passed tests / total, without | with",
          "trunc      hit the output token cap",
          "err        gateway or tool failure",
          "think      median reasoning tokens",
          "time       ns per call of the benchmark body, median",
          "bytes      heap bytes allocated per call, median",
          "allocs     heap allocations per call, median; none for .NET",
          "",
          "? or Esc closes",
        ].join("\n"),
      }),
    )
    screen.add(this.help)

    // Enter on the Skills tab: the selected skill's full detail, scrollable, above both panes
    this.overlay = new BoxRenderable(renderer, {
      id: "skill-overlay",
      position: "absolute",
      left: "5%",
      width: "90%",
      top: 2,
      bottom: 3,
      zIndex: 20,
      visible: false,
      borderStyle: this.theme.border,
      borderColor: this.c.accent,
      titleColor: this.c.accent,
      bottomTitle: this.label(" ↑↓ scroll   Q/Esc close "),
      bottomTitleAlignment: "right",
      backgroundColor: this.c.panelAlt,
      flexDirection: "column",
      paddingLeft: 1,
      // keep clicks off the rows underneath
      onMouseDown: (event) => event.stopPropagation(),
    })
    this.overlayScroll = this.createScrollList("skill-overlay-scroll")
    this.overlayText = new TextRenderable(renderer, {
      id: "skill-overlay-text",
      fg: this.c.text,
      width: "100%",
      content: "",
    })
    const overlayText = this.overlayText
    overlayText.onMouseDown = (event) => this.openLinkAt(overlayText, event)
    this.overlayScroll.add(this.overlayText)
    this.overlay.add(this.overlayScroll)
    screen.add(this.overlay)

    const footer = new BoxRenderable(renderer, {
      id: "footer",
      width: "100%",
      height: 2,
      flexDirection: "column",
    })
    this.shortcuts = new TextRenderable(renderer, {
      id: "shortcuts",
      content: "",
      fg: this.c.muted,
      height: 1,
    })
    footer.add(this.shortcuts)
    this.message = new TextRenderable(renderer, {
      id: "message",
      content: this.theme.ready,
      fg: this.c.accent,
      height: 1,
    })
    footer.add(this.message)
    screen.add(footer)

    this.renderer.root.add(this.root)
  }

  private cellText(
    id: string,
    content: string,
    width: number | "auto" | `${number}%`,
    color: string,
  ): TextRenderable {
    return new TextRenderable(this.renderer, {
      id,
      content,
      width,
      height: 1,
      fg: color,
      selectable: false,
    })
  }

  private tableCell(
    id: string,
    content: string,
    color: string,
    flexGrow?: number,
    minWidth?: number,
    width?: number,
    paddingLeft = 1,
  ): BoxRenderable {
    const cell = new BoxRenderable(this.renderer, {
      id,
      flexGrow,
      flexBasis: flexGrow === undefined ? undefined : 0,
      minWidth,
      width,
      height: 1,
      paddingLeft,
      paddingRight: 1,
      overflow: "hidden",
    })
    cell.add(
      new TextRenderable(this.renderer, {
        id: `${id}-label`,
        content,
        width: "100%",
        height: 1,
        fg: color,
        selectable: false,
      }),
    )
    return cell
  }

  private createButton(
    id: string,
    content: string,
    width: number,
    action: (event: MouseEvent) => void,
    // tabs rest on the selected color while active
    resting: () => string = () => this.c.button,
  ): ButtonParts {
    const box = new BoxRenderable(this.renderer, {
      id: `button-${id}`,
      width,
      height: 1,
      backgroundColor: resting(),
      onMouseDown: (event) => {
        event.stopPropagation()
        this.search?.blur()
        action(event)
      },
      onMouseOver: () => {
        box.backgroundColor = this.c.buttonHover
        label.fg = this.c.buttonHoverText
      },
      onMouseOut: () => {
        box.backgroundColor = resting()
        this.updateTabChrome()
      },
    })
    const label = this.cellText(`button-${id}-label`, ` ${this.label(content)}`, "100%", this.c.buttonText)
    box.add(label)
    return { box, label }
  }

  private createScrollList(id: string): ScrollBoxRenderable {
    const list = new ScrollBoxRenderable(this.renderer, {
      id,
      width: "100%",
      flexGrow: 1,
      scrollY: true,
      scrollAcceleration: new LinearScrollAccel(),
      viewportCulling: true,
      scrollbarOptions: {
        showArrows: false,
        trackOptions: {
          foregroundColor: this.c.accent,
          backgroundColor: this.c.panelAlt,
        },
      },
      contentOptions: {
        flexDirection: "column",
      },
    })
    // a focused scrollbox consumes movement keys; selection movement owns scrolling
    list.focusable = false
    return list
  }

  private createDetailPanel(id: string, title: string): { box: BoxRenderable; text: TextRenderable } {
    const box = new BoxRenderable(this.renderer, {
      id,
      flexGrow: 1,
      flexBasis: 0,
      flexShrink: 1,
      minWidth: 28,
      height: "100%",
      borderStyle: this.theme.border,
      borderColor: this.c.border,
      title,
      titleColor: this.c.accent,
      backgroundColor: this.c.panel,
      overflow: "hidden",
    })
    const inner = new BoxRenderable(this.renderer, {
      id: `${id}-content`,
      width: "100%",
      height: "100%",
      padding: 1,
      overflow: "hidden",
    })
    const text = new TextRenderable(this.renderer, {
      id: id === "detail-panel" ? "detail-text" : `${id}-text`,
      content: "",
      fg: this.c.text,
      width: "100%",
      height: "100%",
    })
    text.onMouseDown = (event) => this.openLinkAt(text, event)
    inner.add(text)
    box.add(inner)
    return { box, text }
  }

  private installScrollbarDrag(list: ScrollBoxRenderable): void {
    // the renderer only captures a drag target once a drag event fires over the
    // 1-cell scrollbar; track thumb presses here and forward bubbled drag/up
    const slider = list.verticalScrollBar.slider
    const listeners = (slider as unknown as {
      _mouseListeners: Record<string, (event: MouseEvent) => void>
    })._mouseListeners
    const sliderDown = listeners["down"]
    const sliderDrag = listeners["drag"]
    const sliderUp = listeners["up"]
    if (!sliderDown || !sliderDrag || !sliderUp) return
    let dragging = false
    slider.onMouseDown = (event: MouseEvent) => {
      dragging = true
      sliderDown.call(slider, event)
    }
    list.onMouse = (event: MouseEvent) => {
      if (!dragging) return
      if (event.type === "drag") {
        sliderDrag.call(slider, event)
      } else if (event.type === "up") {
        dragging = false
        sliderUp.call(slider, event)
      } else if (event.type === "down" && event.target !== slider) {
        dragging = false
      }
    }
  }

  private listRow(
    id: string,
    isSelected: () => boolean,
    onSelect: () => void,
    onScroll: (amount: number) => void,
  ): BoxRenderable {
    const row = new BoxRenderable(this.renderer, {
      id,
      width: "100%",
      height: 1,
      flexDirection: "row",
      backgroundColor: isSelected() ? this.c.selected : this.c.panel,
      onMouseDown: (event) => {
        event.stopPropagation()
        this.search.blur()
        onSelect()
      },
      onMouseOver: () => {
        if (!isSelected()) row.backgroundColor = this.c.hover
      },
      onMouseOut: () => {
        if (!isSelected()) row.backgroundColor = this.c.panel
      },
      onMouseScroll: (event) => {
        const direction = event.scroll?.direction
        if (direction !== "up" && direction !== "down") return
        event.stopPropagation()
        const distance = Math.max(1, Math.round(event.scroll?.delta ?? 1))
        onScroll(direction === "down" ? distance : -distance)
      },
    })
    return row
  }

  // ---- tabs ----

  private showTab(tab: Tab): void {
    this.activeTab = tab
    this.search.blur()
    this.skillsView.visible = tab === "skills"
    this.benchView.visible = tab === "bench"
    if (tab !== "bench") this.toggleHelp(false)
    this.overlay.visible = false
    this.updateTabChrome()
  }

  private toggleHelp(force?: boolean): void {
    this.help.visible = force ?? !this.help.visible
  }

  private showOverlay(open: boolean): void {
    this.overlay.visible = open && this.updateOverlay()
    this.overlayScroll.scrollTo(0)
    this.updateTabChrome()
  }

  /** Refresh the overlay from the selected skill; false when nothing is selected. */
  private updateOverlay(): boolean {
    const skill = this.selectedSkill()
    if (!skill) return false
    this.overlay.title = ` ${skill.name} `
    this.overlayText.content = this.styled(this.detailLines(skill).slice(2))
    return true
  }

  private updateTabChrome(): void {
    for (const [tab, parts] of Object.entries(this.tabButtons) as [Tab, ButtonParts][]) {
      const active = tab === this.activeTab
      parts.box.backgroundColor = active ? this.c.tabActive : this.c.button
      parts.label.fg = active ? this.c.tabActiveText : this.c.buttonText
    }
    this.shortcuts.content = this.label(
      this.overlay.visible
        ? "↑↓ PgUp PgDn Home End scroll   Q/Esc/Enter close   click a link to open it"
        : this.activeTab === "skills"
          ? "/ search   ↑↓ move   Enter details   M mark   C Claude   X Codex   Space both   F status   G category   Ctrl-S/R/P   T theme   Tab benchmarks   Q quit"
          : "↑↓ move   [ ] switch run   ? columns   T theme   Tab skills   Q quit",
    )
    this.updateSummary()
  }

  // ---- skills tab ----

  private applyFilters(preserveScroll = false): void {
    this.filtered = filterSkills(
      this.catalogData.skills,
      this.query,
      this.statusFilter,
      this.categoryFilter,
    )
    this.retainVisibleMarks()
    if (!this.selectedKey || !this.filtered.some((skill) => skill.key === this.selectedKey)) {
      this.selectedKey = this.filtered[0]?.key ?? null
    }
    this.rebuildRows(preserveScroll)
    this.updateFilterLabels()
    this.updateSummary()
    this.updateDetail()
  }

  private retainVisibleMarks(): void {
    const visible = new Set(this.filtered.map((skill) => skill.key))
    for (const key of this.markedKeys) {
      if (!visible.has(key)) this.markedKeys.delete(key)
    }
  }

  private rebuildRows(preserveScroll = false): void {
    const previousScrollTop = this.list.scrollTop
    for (const row of this.rows) this.list.remove(row)
    this.rows = []

    for (const skill of this.filtered) {
      const entry = this.skillRow(skill)
      this.setMarkCell(entry, this.markedKeys.has(skill.key))
      entry.row.backgroundColor = skill.key === this.selectedKey ? this.c.selected : this.c.panel
      this.list.add(entry.row)
      this.rows.push(entry.row)
    }
    this.list.scrollTo(preserveScroll ? previousScrollTop : 0)
  }

  private skillRow(skill: SkillRecord): SkillRow {
    const cached = this.skillRows.get(skill.key)
    if (cached) {
      // a catalog refresh replaces the records; repaint the cells from the new one
      if (cached.skill !== skill) {
        cached.skill = skill
        cached.name.content = skill.name
        cached.category.content = skill.category
        this.paintRow(cached)
      }
      return cached
    }

    const key = skill.key
    const row = this.listRow(
      `skill-${key}`,
      () => key === this.selectedKey,
      () => this.selectKey(key),
      (amount) => this.moveSelection(amount),
    )
    const cells = [
      this.tableCell(`mark-${key}`, "[ ]", this.c.muted, undefined, undefined, MARK_COLUMN_WIDTH),
      this.tableCell(`name-${key}`, skill.name, stateColor(skill, this.c), NAME_COLUMN_GROW, NAME_COLUMN_MIN_WIDTH, undefined, 2),
      this.tableCell(`category-${key}`, skill.category, this.c.muted, CATEGORY_COLUMN_GROW, CATEGORY_COLUMN_MIN_WIDTH),
      this.productCell(skill, "claude", PRODUCT_COLUMN_WIDTH),
      this.productCell(skill, "codex", PRODUCT_COLUMN_WIDTH),
      this.tableCell(
        `tier1-${key}`,
        tier1Label(this.tier1.views.get(key)),
        tier1Color(this.tier1.views.get(key), this.c),
        undefined,
        undefined,
        TIER1_COLUMN_WIDTH,
      ),
    ]
    for (const cell of cells) row.add(cell)
    const label = (cell: BoxRenderable) => cell.getChildren()[0] as TextRenderable
    const entry: SkillRow = {
      skill,
      marked: false,
      row,
      mark: label(cells[0]!),
      name: label(cells[1]!),
      category: label(cells[2]!),
      claude: label(cells[3]!),
      codex: label(cells[4]!),
      tier1: label(cells[5]!),
    }
    this.skillRows.set(key, entry)
    return entry
  }

  /** Every theme-dependent color of a cached row; the row background is set where it is placed. */
  private paintRow(entry: SkillRow): void {
    const { skill } = entry
    entry.name.fg = stateColor(skill, this.c)
    entry.category.fg = this.c.muted
    this.setProductCell(entry.claude, skill.claude_enabled)
    this.setProductCell(entry.codex, skill.codex_enabled)
    entry.tier1.fg = tier1Color(this.tier1.views.get(skill.key), this.c)
    entry.mark.fg = entry.marked ? this.c.accent : this.c.muted
  }

  private setMarkCell(entry: SkillRow, marked: boolean): void {
    if (entry.marked === marked) return
    entry.marked = marked
    entry.mark.content = marked ? "[x]" : "[ ]"
    entry.mark.fg = marked ? this.c.accent : this.c.muted
  }

  private setProductCell(label: TextRenderable, enabled: boolean | null): void {
    label.content = productLabel(enabled)
    label.fg = productColor(enabled, this.c)
  }

  private productCell(skill: SkillRecord, product: Exclude<Product, "both">, width: number): BoxRenderable {
    const enabled = product === "claude" ? skill.claude_enabled : skill.codex_enabled
    const box = new BoxRenderable(this.renderer, {
      id: `${product}-${skill.key}`,
      width,
      height: 1,
      paddingLeft: 1,
      paddingRight: 1,
      backgroundColor: "transparent",
      onMouseDown: (event) => {
        event.stopPropagation()
        this.search.blur()
        this.selectKey(skill.key)
        void this.toggleProduct(product, skill.key)
      },
      onMouseOver: () => {
        box.backgroundColor = this.c.selected
      },
      onMouseOut: () => {
        box.backgroundColor = "transparent"
      },
    })
    box.add(this.cellText(`${product}-${skill.key}-label`, productLabel(enabled), "100%", productColor(enabled, this.c)))
    return box
  }

  private selectKey(key: string): void {
    const previous = this.selectedKey
    this.selectedKey = key
    if (previous) {
      const previousRow = this.skillRows.get(previous)?.row
      if (previousRow) previousRow.backgroundColor = this.c.panel
    }
    const row = this.skillRows.get(key)?.row
    if (row) row.backgroundColor = this.c.selected
    this.updateDetail()
  }

  private updateDetail(): void {
    const skill = this.selectedSkill()
    if (this.overlay.visible && !this.updateOverlay()) this.showOverlay(false)
    if (!skill) {
      this.detail.content = "No skills match the active filters."
      return
    }
    this.detail.content = this.styled(this.detailLines(skill))
  }

  private styled(lines: DetailLine[]): StyledText {
    const chunks: TextChunk[] = []
    lines.forEach((line, index) => {
      const end = index < lines.length - 1 ? "\n" : ""
      if (typeof line === "string") {
        chunks.push(plain(line + end))
        return
      }
      chunks.push(plain(line.prefix), link(line.url)(underline(fg(this.c.link)(line.text))), plain(end))
    })
    return new StyledText(chunks)
  }

  private openLinkAt(text: TextRenderable, event: MouseEvent): void {
    const url = linkAt(text.content.chunks, text.lineInfo, event.x - text.screenX, event.y - text.screenY)
    if (!url) return
    event.stopPropagation()
    try {
      this.openUrl(url)
      this.setMessage(`Opened ${url}`)
    } catch (error) {
      this.setMessage(`Error opening ${url}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /**
   * Rebuild the layout in the next theme; query, filters, selection, marks, tab, and run carry over.
   * The cached skill rows (one per skill, about 18k renderables) are detached, repainted, and reused:
   * destroying and recreating them took about 900 ms on a 2,274-skill vault.
   */
  private switchTheme(): void {
    const name = nextTheme(this.theme.name)
    const searchFocused = this.renderer.currentFocusedRenderable === this.search
    const overlayOpen = this.overlay.visible
    const helpOpen = this.help.visible
    for (const row of this.rows) this.list.remove(row)
    this.rows = []
    this.benchRows = []
    this.benchRowByKey.clear()
    this.root.destroyRecursively()

    this.theme = THEMES[name]
    for (const entry of this.skillRows.values()) this.paintRow(entry)
    this.build()
    this.applyFilters()
    this.rebuildBenchRows()
    this.showTab(this.activeTab)
    if (helpOpen) this.toggleHelp(true)
    if (overlayOpen) this.showOverlay(true)
    if (searchFocused) this.search.focus()
    if (this.selectedKey) this.list.scrollChildIntoView(`skill-${this.selectedKey}`)
    try {
      this.saveTheme?.(name)
      this.setMessage(`Theme ${name}`)
    } catch (error) {
      this.setMessage(`Theme ${name}; not saved: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // first two lines are the name and a blank; the overlay shows the name in its title
  private detailLines(skill: SkillRecord): DetailLine[] {
    return [
      skill.name,
      "",
      `Category  ${skill.category}`,
      `State     ${skill.state}`,
      `Claude    ${productLabel(skill.claude_enabled)}`,
      `Codex     ${productLabel(skill.codex_enabled)}`,
      ...provenanceDetail(this.provenance.get(skill), this.provenance.error),
      // above the description, which can run past the bottom of the pane
      ...tier1Detail(skill.key, this.tier1),
      "",
      skill.description,
      "",
      { prefix: "", text: skill.directory, url: `file://${encodeURI(skill.directory)}` },
      skill.error ? `\nError: ${skill.error}` : "",
    ]
  }

  private updateSummary(): void {
    if (this.activeTab === "bench") {
      const runs = this.runIds.length
      const latest = this.runIds.at(-1)
      this.summary.content = runs
        ? `${this.benchmarkedSkills.length} skills under eval   ${runs} run${runs === 1 ? "" : "s"}   latest ${latest}`
        : `${this.benchmarkedSkills.length} skills under eval   no saved runs`
      return
    }
    const total = this.catalogData.skills.length
    const enabled = this.catalogData.skills.filter((skill) => skill.state === "enabled").length
    const disabled = this.catalogData.skills.filter((skill) => skill.state === "disabled").length
    const mixed = this.catalogData.skills.filter((skill) => skill.state === "mixed").length
    this.summary.content = `${this.filtered.length}/${total} shown   ${enabled} enabled   ${disabled} disabled   ${mixed} mixed   ${this.markedKeys.size} marked`
  }

  private updateFilterLabels(): void {
    this.statusButton.label.content = ` ${this.label(`Status: ${this.statusFilter}`)}`
    this.categoryButton.label.content = ` ${this.label(`Category: ${this.categoryFilter}`)}`
  }

  private cycleStatus(direction: number): void {
    this.search.blur()
    const index = STATUS_FILTERS.indexOf(this.statusFilter)
    this.statusFilter = STATUS_FILTERS[(index + direction + STATUS_FILTERS.length) % STATUS_FILTERS.length]!
    this.applyFilters()
  }

  private cycleCategory(direction: number): void {
    this.search.blur()
    const index = Math.max(0, this.categories.indexOf(this.categoryFilter))
    this.categoryFilter = this.categories[(index + direction + this.categories.length) % this.categories.length]!
    this.applyFilters()
  }

  private resetFilters(): void {
    this.search.blur()
    this.statusFilter = "all"
    this.categoryFilter = "all"
    this.applyFilters()
    this.setMessage("Filters reset")
  }

  private moveSelection(amount: number): void {
    if (this.filtered.length === 0) return
    const current = this.filtered.findIndex((skill) => skill.key === this.selectedKey)
    const next = Math.max(0, Math.min(this.filtered.length - 1, (current < 0 ? 0 : current) + amount))
    const skill = this.filtered[next]!
    this.selectKey(skill.key)
    this.list.scrollChildIntoView(`skill-${skill.key}`)
  }

  private selectedSkill(): SkillRecord | undefined {
    return this.catalogData.skills.find((skill) => skill.key === this.selectedKey)
  }

  private toggleMark(): void {
    const skill = this.selectedSkill()
    if (!skill || skill.error) {
      this.setMessage(skill?.error || "Cannot mark this skill")
      return
    }
    if (this.markedKeys.has(skill.key)) this.markedKeys.delete(skill.key)
    else this.markedKeys.add(skill.key)
    // update the cell in place; a rebuild would reset the scroll position
    const entry = this.skillRows.get(skill.key)
    if (entry) this.setMarkCell(entry, this.markedKeys.has(skill.key))
    this.updateSummary()
  }

  private toggleTargets(): SkillRecord[] {
    const keys =
      this.markedKeys.size > 0
        ? this.markedKeys
        : new Set(this.selectedKey ? [this.selectedKey] : [])
    return this.catalogData.skills.filter((skill) => keys.has(skill.key) && !skill.error)
  }

  private productIsEnabled(skill: SkillRecord, product: Product): boolean {
    if (product === "both") {
      return skill.claude_enabled === true && skill.codex_enabled === true
    }
    return product === "claude"
      ? skill.claude_enabled === true
      : skill.codex_enabled === true
  }

  private async toggleProduct(product: Product, singleKey?: string): Promise<void> {
    if (this.busy) return
    const targets = singleKey
      ? this.catalogData.skills.filter((skill) => skill.key === singleKey && !skill.error)
      : this.toggleTargets()
    if (targets.length === 0) {
      const selected = this.selectedSkill()
      this.setMessage(selected?.error || "No changeable skills selected")
      return
    }
    const enabled = !targets.every((skill) => this.productIsEnabled(skill, product))
    const keys = targets.map((skill) => skill.key)
    const noun = keys.length === 1 ? "skill" : "skills"
    this.busy = true
    this.setMessage(`Updating ${keys.length} ${noun} for ${product}…`)
    try {
      await this.backend.setProducts(keys, product, enabled)
      await this.refreshCatalog()
      this.setMessage(`${product} ${enabled ? "enabled" : "disabled"} for ${keys.length} ${noun}`)
    } catch (error) {
      this.setMessage(`Error: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.busy = false
    }
  }

  private async refreshCatalog(): Promise<void> {
    this.catalogData = await this.backend.catalog()
    this.categories = ["all", ...this.catalogData.categories]
    if (!this.categories.includes(this.categoryFilter)) this.categoryFilter = "all"
    this.applyFilters(true)
    // drop cached rows for skills the new catalog no longer has
    const keys = new Set(this.catalogData.skills.map((skill) => skill.key))
    for (const [key, entry] of this.skillRows) {
      if (keys.has(key)) continue
      entry.row.destroyRecursively()
      this.skillRows.delete(key)
    }
  }

  private async saveSnapshot(): Promise<void> {
    if (this.busy) return
    this.busy = true
    this.setMessage("Saving invocation states…")
    try {
      this.setMessage(await this.backend.saveSnapshot())
    } catch (error) {
      this.setMessage(`Error: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.busy = false
    }
  }

  private async loadSnapshot(): Promise<void> {
    if (this.busy) return
    this.busy = true
    this.setMessage("Reloading saved invocation states…")
    try {
      this.setMessage(await this.backend.loadSnapshot())
      await this.refreshCatalog()
    } catch (error) {
      this.setMessage(`Error: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.busy = false
    }
  }

  private async armOrReset(): Promise<void> {
    const now = Date.now()
    if (now - this.resetArmedAt > 5_000) {
      this.resetArmedAt = now
      this.setMessage("Pre-commit reset armed: click Activate all or press Ctrl-P again within 5 seconds")
      return
    }
    if (this.busy) return
    this.resetArmedAt = 0
    this.busy = true
    this.setMessage("Saving current state and activating every skill for both products…")
    try {
      this.setMessage(await this.backend.preCommitReset())
      await this.refreshCatalog()
    } catch (error) {
      this.setMessage(`Error: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.busy = false
    }
  }

  // ---- benchmarks tab ----

  private async loadBench(announce = false): Promise<void> {
    if (!this.evalSource) {
      this.benchError = "No eval source configured."
      this.rebuildBenchRows()
      return
    }
    try {
      const [skills, runIds] = await Promise.all([this.evalSource.benchmarkedSkills(), this.evalSource.runIds()])
      this.benchmarkedSkills = skills
      this.runIds = runIds
      const current = this.run?.runId
      const keep = current ? runIds.indexOf(current) : -1
      this.runIndex = keep >= 0 ? keep : runIds.length - 1
      this.run = this.runIndex >= 0 ? await this.evalSource.loadRun(runIds[this.runIndex]!) : null
      this.benchError = null
      if (announce) this.setMessage(`Loaded ${runIds.length} run${runIds.length === 1 ? "" : "s"}`)
    } catch (error) {
      this.benchError = error instanceof Error ? error.message : String(error)
      this.setMessage(`Error: ${this.benchError}`)
    }
    this.benchItems = buildBenchItems(this.run, this.benchmarkedSkills)
    if (!this.benchSelectedKey || !this.benchItems.some((item) => item.key === this.benchSelectedKey)) {
      this.benchSelectedKey = this.benchItems[0]?.key ?? null
    }
    this.rebuildBenchRows()
    this.updateSummary()
  }

  private async cycleRun(direction: number): Promise<void> {
    if (!this.evalSource || this.runIds.length === 0) return
    const next = (this.runIndex + direction + this.runIds.length) % this.runIds.length
    if (next === this.runIndex) return
    try {
      this.run = await this.evalSource.loadRun(this.runIds[next]!)
      this.runIndex = next
      this.benchError = null
    } catch (error) {
      this.benchError = error instanceof Error ? error.message : String(error)
      this.setMessage(`Error: ${this.benchError}`)
    }
    this.benchItems = buildBenchItems(this.run, this.benchmarkedSkills)
    if (!this.benchSelectedKey || !this.benchItems.some((item) => item.key === this.benchSelectedKey)) {
      this.benchSelectedKey = this.benchItems[0]?.key ?? null
    }
    this.rebuildBenchRows()
    this.updateSummary()
  }

  private benchCells(
    prefix: string,
    labels: Record<"skill" | "task" | "model" | "gate" | "subset" | "full" | "dSubset" | "dFull", string>,
    colors?: Partial<Record<keyof typeof labels, string>>,
    header = false,
  ): BoxRenderable[] {
    const text = header
      ? (Object.fromEntries(Object.entries(labels).map(([field, value]) => [field, this.label(value)])) as typeof labels)
      : labels
    const color = (field: keyof typeof text) => colors?.[field] ?? this.c.muted
    return [
      this.tableCell(`${prefix}-skill`, text.skill, color("skill"), BENCH_SKILL_GROW, BENCH_TEXT_MIN_WIDTH, undefined, 2),
      this.tableCell(`${prefix}-task`, text.task, color("task"), BENCH_TEXT_GROW, BENCH_TEXT_MIN_WIDTH),
      this.tableCell(`${prefix}-model`, text.model, color("model"), BENCH_MODEL_GROW, BENCH_MODEL_MIN_WIDTH),
      this.tableCell(`${prefix}-gate`, text.gate, color("gate"), undefined, undefined, BENCH_GATE_WIDTH),
      this.tableCell(`${prefix}-subset`, text.subset, color("subset"), undefined, undefined, BENCH_PCT_WIDTH),
      this.tableCell(`${prefix}-full`, text.full, color("full"), undefined, undefined, BENCH_PCT_WIDTH),
      this.tableCell(`${prefix}-dsubset`, text.dSubset, color("dSubset"), undefined, undefined, BENCH_DELTA_WIDTH),
      this.tableCell(`${prefix}-dfull`, text.dFull, color("dFull"), undefined, undefined, BENCH_DELTA_WIDTH),
    ]
  }

  private rebuildBenchRows(): void {
    for (const row of this.benchRows) row.destroyRecursively()
    this.benchRows = []
    this.benchRowByKey.clear()
    this.benchRunButton.label.content = ` ${this.run ? `${this.run.runId}  (${this.runIndex + 1}/${this.runIds.length})` : "no saved runs"}`

    for (const item of this.benchItems) {
      const row = this.listRow(
        `bench-${item.key}`,
        () => item.key === this.benchSelectedKey,
        () => this.selectBench(item.key),
        (amount) => this.moveBenchSelection(amount),
      )
      const r = item.row
      const dSubset = r ? delta(r.baseline, r.withSkill, "subset") : "-"
      const dFull = r ? delta(r.baseline, r.withSkill, "full") : "-"
      const cells = this.benchCells(
        `bench-cell-${item.key}`,
        {
          skill: item.skill,
          task: item.task,
          model: r ? modelName(r.model) : "-",
          gate: r ? (r.withSkill ? `${gate(r.baseline)}|${gate(r.withSkill)}` : gate(r.baseline)) : "no run",
          subset: r ? pctPair(r.baseline, r.withSkill, "subset") : "-",
          full: r ? pctPair(r.baseline, r.withSkill, "full") : "-",
          dSubset,
          dFull,
        },
        {
          skill: r ? this.c.text : this.c.muted,
          task: this.c.text,
          model: this.c.muted,
          gate: r && r.withSkill && r.withSkill.ok === 0 ? this.c.disabled : this.c.text,
          subset: this.c.text,
          full: this.c.text,
          dSubset: deltaColor(dSubset, this.c),
          dFull: deltaColor(dFull, this.c),
        },
      )
      for (const cell of cells) row.add(cell)
      this.benchList.add(row)
      this.benchRows.push(row)
      this.benchRowByKey.set(item.key, row)
    }
    this.benchList.scrollTo(0)
    this.updateBenchDetail()
  }

  private selectBench(key: string): void {
    const previous = this.benchSelectedKey
    this.benchSelectedKey = key
    if (previous) {
      const previousRow = this.benchRowByKey.get(previous)
      if (previousRow) previousRow.backgroundColor = this.c.panel
    }
    const row = this.benchRowByKey.get(key)
    if (row) row.backgroundColor = this.c.selected
    this.updateBenchDetail()
  }

  private moveBenchSelection(amount: number): void {
    if (this.benchItems.length === 0) return
    const current = this.benchItems.findIndex((item) => item.key === this.benchSelectedKey)
    const next = Math.max(0, Math.min(this.benchItems.length - 1, (current < 0 ? 0 : current) + amount))
    const item = this.benchItems[next]!
    this.selectBench(item.key)
    this.benchList.scrollChildIntoView(`bench-${item.key}`)
  }

  private updateBenchDetail(): void {
    if (this.benchError) {
      this.benchDetail.content = `Error reading eval results:\n${this.benchError}`
      return
    }
    const item = this.benchItems.find((candidate) => candidate.key === this.benchSelectedKey)
    if (!item) {
      this.benchDetail.content = this.run
        ? "This run has no rows."
        : "No saved runs.\n\nRun ./skillquarium eval from the vault root, then Refresh."
      return
    }
    const run = this.run
    if (!item.row || !run) {
      const info = run?.skills[item.skill]
      this.benchDetail.content = [
        item.skill,
        "",
        run ? `Not in run ${run.runId}.` : "No saved runs yet.",
        info ? `injection ${info.injection}` : "",
        "",
        "Pair it with a task in eval/src/config.ts and run ./skillquarium eval.",
      ].join("\n")
      return
    }
    const r = item.row
    const b = r.baseline
    const s = r.withSkill
    const col = (value: string) => value.padEnd(12)
    const line = (label: string, base: string, skill: string, extra = "") =>
      `${label.padEnd(17)}${col(base)}${s ? col(skill) : ""}${extra}`
    const bench = (stats: ArmStats | null, field: "ns" | "bytes" | "allocs") => (stats?.bench ? num(stats.bench[field]) : "-")
    const info = run.skills[item.skill]
    const hash = run.provenance[`skill:${item.skill}`]
    const lines = [
      s ? `${item.skill} on ${item.task}` : `${item.task} (baseline only)`,
      `${r.model}   run ${run.runId}`,
      `config ${run.configId}   reps ${run.reps}   cells ${run.cells}`,
      "",
      line("", "baseline", "skill"),
      line("n", String(b.n), s ? String(s.n) : ""),
      line("compiled", gate(b), s ? gate(s) : ""),
      line("trunc / err", `${b.empty}/${b.errors}`, s ? `${s.empty}/${s.errors}` : ""),
      line("skill%", pct(b.subset), s ? pct(s.subset) : "", s ? `Δ ${delta(b, s, "subset")}` : ""),
      line("full%", pct(b.full), s ? pct(s.full) : "", s ? `Δ ${delta(b, s, "full")}` : ""),
      line("think", num(b.reasoning), s ? num(s.reasoning) : ""),
      line("tool calls", num(b.toolCalls), s ? num(s.toolCalls) : ""),
      "",
      line("time, ns", bench(b, "ns"), bench(s, "ns")),
      line("bytes", bench(b, "bytes"), bench(s, "bytes")),
      line("allocs", bench(b, "allocs"), bench(s, "allocs")),
      line("bench failed", String(b.benchFailures), s ? String(s.benchFailures) : ""),
      "",
      info ? `injection ${info.injection}${info.version ? `   version ${info.version}` : ""}` : "",
      hash ? `skill dir hash ${hash}` : "",
      run.startedAt ? `started ${run.startedAt}` : "",
    ]
    this.benchDetail.content = lines.filter((text, index) => text !== "" || lines[index - 1] !== "").join("\n")
  }

  private setMessage(value: string): void {
    this.message.content = value
  }

  private readonly handleKey = (key: KeyEvent): void => {
    if (key.eventType === "release") return
    if (key.ctrl && key.name === "s") {
      void this.saveSnapshot()
      return
    }
    if (key.ctrl && key.name === "r") {
      void this.loadSnapshot()
      return
    }
    if (key.ctrl && key.name === "p") {
      void this.armOrReset()
      return
    }

    if (this.overlay.visible) {
      const scroll = this.overlayScroll
      switch (key.name) {
        case "q":
        case "escape":
        case "return":
          this.showOverlay(false)
          return
        case "up":
        case "k":
          scroll.scrollBy(-1)
          return
        case "down":
        case "j":
          scroll.scrollBy(1)
          return
        case "pageup":
          scroll.scrollBy(-10)
          return
        case "pagedown":
          scroll.scrollBy(10)
          return
        case "home":
          scroll.scrollTo(0)
          return
        case "end":
          scroll.scrollTo(scroll.scrollHeight)
          return
      }
      return
    }

    const searchFocused = this.renderer.currentFocusedRenderable === this.search
    if (key.name === "tab") {
      this.showTab(this.activeTab === "skills" ? "bench" : "skills")
      return
    }
    if (searchFocused) {
      if (key.name === "escape" || key.name === "return") this.search.blur()
      return
    }
    if (key.name === "1") {
      this.showTab("skills")
      return
    }
    if (key.name === "2") {
      this.showTab("bench")
      return
    }
    if (key.name === "t" && !this.help.visible) {
      this.switchTheme()
      return
    }
    if (this.help.visible) {
      if (key.name === "?" || key.name === "escape" || key.name === "q") this.toggleHelp(false)
      return
    }
    if (key.name === "q" || key.name === "escape") {
      this.renderer.destroy()
      return
    }

    if (this.activeTab === "bench") {
      switch (key.name) {
        case "?":
          this.toggleHelp(true)
          return
        case "up":
        case "k":
          this.moveBenchSelection(-1)
          return
        case "down":
        case "j":
          this.moveBenchSelection(1)
          return
        case "pageup":
          this.moveBenchSelection(-10)
          return
        case "pagedown":
          this.moveBenchSelection(10)
          return
        case "home":
          this.moveBenchSelection(-this.benchItems.length)
          return
        case "end":
          this.moveBenchSelection(this.benchItems.length)
          return
        case "[":
          void this.cycleRun(-1)
          return
        case "]":
          void this.cycleRun(1)
          return
      }
      return
    }

    switch (key.name) {
      case "/":
        // keep the focusing keystroke out of the input
        key.preventDefault()
        this.search.focus()
        return
      case "return":
        this.showOverlay(true)
        return
      case "up":
      case "k":
        this.moveSelection(-1)
        return
      case "down":
      case "j":
        this.moveSelection(1)
        return
      case "pageup":
        this.moveSelection(-10)
        return
      case "pagedown":
        this.moveSelection(10)
        return
      case "home":
        this.moveSelection(-this.filtered.length)
        return
      case "end":
        this.moveSelection(this.filtered.length)
        return
      case "space": {
        void this.toggleProduct("both")
        return
      }
      case "c": {
        void this.toggleProduct("claude")
        return
      }
      case "x": {
        void this.toggleProduct("codex")
        return
      }
      case "m": {
        this.toggleMark()
        return
      }
      case "f":
        this.cycleStatus(key.shift ? -1 : 1)
        return
      case "g":
        this.cycleCategory(key.shift ? -1 : 1)
        return
    }
  }
}
