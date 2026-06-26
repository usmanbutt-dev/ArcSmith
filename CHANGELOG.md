# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.0.2] - 2026-06-27

### Added
- **API Schema & Discovery Endpoints:** Added `GET /api/schema` for runtime endpoint self-documentation and `GET /api/actions` for allowed editor action lookup.
- **Sub-Resource Detail Endpoints:** Added `GET /api/:resource/:id` and `PATCH /api/:resource/:id` for granular reading and partial updating of individual assets.
- **CI Dependency Provisioning:** Added automatic Linux system dependency installation step to GitHub Actions workflows.

### Fixed
- **React Hook Violations:** Fixed conditional hook calls in custom nodes (`DialogueNode`, `MonologueNode`, `ConditionNode`, `SetNode`, `JumpNode`) to strictly follow the Rules of Hooks.
- **API Thread Exhaustion & Reliability:** Rewrote the background Rust HTTP server to use a connection-guarded pool limit of 32 concurrent requests.
- **State Synchronization & Debouncing:** Introduced a 50ms state-sync debounce to prevent IPC flooding and an atomic transaction suppressor to avoid infinite write/sync echo-backs.
- **State Cascading Deletions:** Ensured deleting entities correctly cleans up dangling references (e.g. active scene fallback, entryNodeId reset).
- **Collisions & Batching:** Resolved ID collisions during rapid creation. Batched multiple entity deletions into a single undo step.
- **UI & Accessibility Details:** Clamped context menu coordinates to prevent off-screen rendering. Added `Escape` key menu dismissal listener. Replaced UI-blocking `alert()` calls with auto-expiring inline toast notifications.

---

## [1.0.0] - 2026-06-26

### Added
- **Narrative Graph Editor Canvas:** Built with `@xyflow/react` supporting custom styled nodes for Dialogue, Monologue, Hub, Condition, Set State, and Jump Portal blocks.
- **Embedded REST API Server:** Spawns a background multi-threaded Rust TCP HTTP server on port `14230` to sync canvas state with external LLM agents and tools.
- **Dynamic Cast & Assets Database:** Supports importing storyboard concept art, audio cue attachments, and characters with avatar portraits.
- **Solid Theme & Port Coloring:** Applied curated dark theme styles across all nodes, styled connection paths, and made connection handles solid colored matching their respective routes.
- **Improved Hitbox Targets:** Implemented custom transparent handle pseudo-elements providing `12px` of click leverage for starting/ending connecting lines.
- **MDN-Style Documentation Site:** Implemented a responsive developer documentation portal with a built-in AI Assistant `SKILL.md` instruction block.
- **Tauri Desktop Packager:** Configured Tauri v2 build workflow to bundle binaries into standalone installable packages for Windows, macOS, and Linux.
- **State Undo/Redo:** Zustand-backed history stacks tracking all canvas mutations, including actions triggered via REST endpoint calls.
