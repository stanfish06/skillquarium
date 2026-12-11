---
name: ios-debugger-agent
description: Build, run, and debug iOS apps on Simulator with MobileBuildMCP (formerly XcodeBuildMCP). Use when launching an app, inspecting simulator UI or logs, or diagnosing runtime behavior.
---

# iOS Debugger Agent

## Overview
Use MobileBuildMCP (renamed from XcodeBuildMCP in v2.7.1) to build and run the current project scheme on a booted iOS simulator, interact with the UI, and read runtime logs. Prefer the MCP tools for simulator control, logs, and view inspection.

Tool names below follow the MobileBuildMCP 2.7.x tool manifests and assume the server is registered as `MobileBuildMCP`, as in the upstream client setup docs. If your client registered it under another name (for example `XcodeBuildMCP` from an older setup), use that prefix instead.

## Core Workflow
Follow this sequence unless the user asks for a narrower action.

### 1) Discover the booted simulator
- Call `mcp__MobileBuildMCP__list_sims` and select the simulator with state `Booted`.
- If none are booted, ask the user to boot one (do not boot automatically unless asked).

### 2) Set session defaults
- Call `mcp__MobileBuildMCP__session_set_defaults` with:
  - `projectPath` or `workspacePath` (whichever the repo uses)
  - `scheme` for the current app
  - `simulatorId` from the booted device
  - Optional: `configuration: "Debug"`, `useLatestOS: true`

### 3) Build + run (when requested)
- Call `mcp__MobileBuildMCP__build_run_sim`.
- **If the build fails**, check the error output and retry (optionally with `preferXcodebuild: true`) or escalate to the user before attempting any UI interaction.
- **After a successful build**, note the runtime log file path in the response, then verify the app launched by calling `mcp__MobileBuildMCP__snapshot_ui` or `mcp__MobileBuildMCP__screenshot` before proceeding to UI interaction.
- If the app is already built and only launch is requested, use `mcp__MobileBuildMCP__launch_app_sim`; its response also includes the runtime log file path.
- If bundle id is unknown:
  1) `mcp__MobileBuildMCP__get_sim_app_path`
  2) `mcp__MobileBuildMCP__get_app_bundle_id`

## UI Interaction & Debugging
Use these when asked to inspect or interact with the running app.

- **Snapshot UI**: `mcp__MobileBuildMCP__snapshot_ui` before tapping, typing, or swiping. It returns element references (`elementRef`) for the controls on screen.
- **Tap**: `mcp__MobileBuildMCP__tap` with an `elementRef` from the latest `snapshot_ui` (or `wait_for_ui`) output.
- **Type**: `mcp__MobileBuildMCP__type_text` with the text field's `elementRef` and `text` (set `replaceExisting: true` to replace the current value).
- **Gestures**: `mcp__MobileBuildMCP__gesture` with a `preset` such as `scroll-down` or `swipe-from-left-edge`.
- **Screenshot**: `mcp__MobileBuildMCP__screenshot` for visual confirmation.

## Logs & Console Output
- Runtime logs are captured automatically by `build_run_sim` and `launch_app_sim`; read the log file path returned in their response and summarize important lines.
- The standalone log-capture tools (`start_sim_log_cap`, `stop_sim_log_cap`) were removed in v2.5.0; do not call them.
- To capture logs for a fresh run, relaunch with `launch_app_sim` (or rebuild with `build_run_sim`) and read the new log path.

## Troubleshooting
- If build fails, ask whether to retry with `preferXcodebuild: true`.
- If the wrong app launches, confirm the scheme and bundle id.
- If a tap or type fails or the screen has changed, re-run `snapshot_ui` and use the fresh `elementRef` values after navigation, scrolling, sheet changes, or layout changes.
