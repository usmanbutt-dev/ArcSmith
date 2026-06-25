# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
