# Changelog

## 0.8.0 • Private Windows beta

- Added first-run Google sign-in, cancel and local-only startup, with the desktop client provided by the build. Existing profiles retain schema 3.
- Added on-demand local tool installation with pinned packages, FFmpeg discovery and optional AI, speech and cloud components.
- Added a local incident summary, a feedback preview, an optional mail draft, version-bound update verification and opt-in publisher signing at build time. This candidate ships without a hosted update channel.
- See the [guide](docs/WORKSPACE-08.md) and [verification record](docs/VALIDATION.md) for setup, release checks and outstanding work.


## 0.7.0 • Desktop preview

- Added optional Office and PDF text extraction, exact phrase search, offline MiniLM and CLIP similarity queries and reuse of unchanged local entries. Added a menu for managing active-account Drive results.
- Added incremental refresh of the owned Drive catalog, a folder map, separate name and possible-copy groups and adjustable storage thresholds.
- Added six ordered conditional routes with per-route destinations, rename and media options, an optional filename regex, keyboard step navigation, a clickable overview and local workflow run history.
- Added a manual mirror with individual Drive Trash review. Added shared speed limits for uploads and downloads within each sync run. Existing schedules default to unlimited pair speed and have no deletion authority.
- Added settings for automation delays, storage analysis, search, sync intervals and Vault lock duration. Migrated the profile to SQLite schema 3 with a checked backup for earlier databases.
- See the [guide](docs/WORKSPACE-07.md) and [verification record](docs/VALIDATION.md) for setup and outstanding work.

## 0.6.0 • Desktop preview

- Added opt-in recursion, filename and subfolder filters, reviewed conflict resolution and versioned backup for Google Drive. Fixed comparisons failing on excluded items and subfolders.
- Added an app-launch trigger, recent modification and relative path restrictions and delayed queue starts on both automation routes. Kept earlier recipes compatible.
- Added provider search, quota checks, multi-selection and optional content checks for Cloud Bridge copies.
- Added local restore from an encrypted Vault backup using the original passphrase or recovery code. Restore generates a fresh key wrapper and recovery code.
- Added Activity grouping, progress and selected cancellation, along with account-specific recent commands in Spotlight.
- Kept existing Windows identifiers, OAuth setup and schema version 2. See [validation](docs/VALIDATION.md) for test coverage and limits.

## 0.5.1 • Rivlea

- Renamed Relay to Rivlea in the workspace, system tray, menus and new Windows packages. Preserved the application identifier, profile, credential names and saved preferences.
- Removed the bottom status strip. The task button reports active work and the Storage navigation item shows quota usage.
- Reduced the height of Quick Share and adapted its actions to the available width. Fixed the collapsed account avatar, space for the email address, floating window title and capture controls covering content.
- Expanded layout checks to cover long destinations, large text, collapsed and expanded navigation and the floating uploader.

## 0.5.0 • Windows desktop preview

- Added the account chooser, local account names and colors, startup preference, reconnect identity check and account-specific command palette entries. Switching clears the old selection and reloads Drive defaults.
- Added saved folder pairs with interval checks, extension and size filters, two scans before scheduled copies, conflict pauses and review controls.
- Added manual and interval triggers and an alternate extension route to Automations. Exported recipes leave both destinations unbound.
- Added an experimental Vault with local or Cloud Bridge storage, encrypted file and folder names, protected key backups, password changes, recovery codes, timed locking and optional Drive backup transfers.
- Added monitor, rectangle and window capture options, optional audio input, pause and resume, MP4, WebM and GIF output. Added crop, resize, blur, pixelation and clipboard export for screenshots.
- Kept profile schema 2. See [release checks and limits](docs/VALIDATION.md) before using the preview.

## 0.4.0 • Windows workspace preview

- Added a configurable navigation rail, command shortcuts, portable preferences and shared Activity view for Drive transfers and cancellable local work.
- Added a transactional version 2 SQLite migration with a verified backup of version 1 profiles.
- Persisted named shelves across restarts. Added reusable bulk rename rules, collision checks and guarded local undo.
- Added conversion formats, text encoding controls, TAR and GZIP tools, and screenshot annotation with flattened PNG exports.
- Connected Global Search and Storage to shared Drive snapshots. Added optional local text indexing, saved queries, quota history and a storage map.
- Added visual watch rule editing and reviewed Folder Sync for missing copies. Integrated the provider setup wizard and encrypted remote handling.
- Tightened filename checks, archive handling and credential exclusions. Updated the PDF renderer.

See [validation](docs/VALIDATION.md) for known gaps. This preview is one milestone on the Relay 2.0 roadmap.

## 0.3.0

Introduced the floating shelf, local tools, watch rules, storage analysis, Cloud Bridge, Spotlight, QR codes, Drive revisions and file replacement.
