# Relay 2.0 roadmap and baseline

## Phase 0 audit

Baseline 0c155dd uses Tauri 2 and a single managed Rust state. The React renderer has a Zustand snapshot shared through events, lazy pages, a virtualized Drive browser, eight themes plus system mode, keyboard bindings, splitters and a second quick window. Keep the existing Quick Share flow, command palette, preview, folder browser, collections, tags, share and rename dialogs. Reuse the native path grants from the picker and drops. Keep provider credentials out of the renderer.

The native Google adapter uses a loopback OAuth flow with state and PKCE. Refresh credentials and resumable session URLs use Windows Credential Manager. The default scope only covers files available to Relay. A separate rclone integration enumerates configured providers. The Drive queue understands dependency barriers, scheduled starts, retries, partial files and recovery. Watch rules use two stable observations, an account-specific ledger and transactional queue insertion. The Python pack runs embedded source in a separate process. Screen capture, FFmpeg, document handling, OCR and models run locally.

Version 1 of the SQLite database stores preferences and rules, account profiles, transfer JSON, history and cache. Preserve those tables. Use forward-only transactional migrations with pre-upgrade backups and reject unknown future versions. Keep backups private. Never apply downgrade SQL to live data.

## Gaps and order of work

1. Task history, cancellation and recovery for operations outside the Drive queue. Typed provider capabilities, settings and navigation. The original global shelf vanished on restart. The cloud upload confirmation could race a shelf change. A folder reveal was rejected as a missing download.
2. Persistent named shelves, rename validation, conversion formats and capture tools. Use the same selected references in all workspaces.
3. Search and storage over real, scoped metadata. Explicit local indexing only. Keep provider quota separate.
4. Extend the existing Rust watcher and add reviewed folder reconciliation. Never silently propagate removals or enable public access.
5. Assess a compatible established encrypted format and recovery. Avoid inventing crypto or presenting ZIP as a vault.
6. Package a development milestone, document tests and known limits. A release number is independent of roadmap completion.

## Interface direction

Keep Inter Variable, Relay violet #635bee, ink #f4f4f5, canvas #101114, rail #15161a, and separators #2a2b32. Respect the existing light palette and theme tokens. Align file names to the left and sizes to the right. Keep the file list central, with persistent task status and a single shared left rail. Avoid adding a separate dashboard per feature.

    Relay     | back   search and commands    upload  activity  account
    Pinned    | current workspace                     details
    Workspace |                                       inspector
    Tools     | file selection and actions
    Settings  | connectivity   work in progress   selection   free space
