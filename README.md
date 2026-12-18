# Rivlea for Windows

**Your cloud. Without the friction.**

Rivlea is a Windows x64 Tauri application for Google Drive. It talks directly to Google, uses your current account's storage, and has no hosted Rivlea account or storage plan. The 0.8 candidate is a private Windows beta without a publisher certificate. See [validation and remaining work](docs/VALIDATION.md) for the limits of this build.

## Rivlea 0.8.0

[Install the private beta](docs/WORKSPACE-08.md) and select **Sign in with Google** using an invited account. The candidate includes the Google desktop client. Optional file, media, cloud and AI components install from Settings. The public update channel is disabled.

## Rivlea 0.7.0

Start with the [new desktop guide](docs/WORKSPACE-07.md) for offline document and photo search, conditional workflow routes, a folder map, per-run transfer limits and reviewed mirroring. Use **Global Search → Local folder** to opt in. File contents, paths and model vectors in the local index are outside Vault encryption. See [local tools](docs/DESKTOP.md#local-tools-on-a-new-pc) for installation on another PC.

This preview upgrades the profile database to schema 3. Keep backups private and use a matching database when rolling back. Only the source code belongs in the Git repository. Other devices need separate provider authorization and local tool setup.

## Check another Windows PC

From the project folder run `./scripts/check-update.ps1` to compare the installed version with this checkout. To read the current main branch of your private repository, use `./scripts/check-update.ps1 -Repository OWNER/REPOSITORY` in PowerShell with an authenticated GitHub CLI. Use `-Executable 'E:\Relay\App\relay.exe'` to specify a custom installation. The remote option reads the private repository identity, commit and application metadata. It sends no local files or installed version. It compares version numbers, without downloading or starting an installer. Review the reported source and build with the documented commands. Credentials, local settings, models and user data remain on each PC.

## Rivlea 0.6.0

See the [desktop guide](docs/WORKSPACE-06.md) for nested folder comparisons, per-file conflict choices, versioned backups, launch rules, transfer delays, Cloud Bridge search and verified batch copies. [Vault](docs/VAULT.md) can restore an encrypted export into a separate local vault. A limited Drive account still sees only the files Google makes available to Rivlea. The 0.6.0 update retained schema 2.

## Rivlea 0.5.1

Relay is now **Rivlea**. Quick Share puts the upload controls beside the illustration when space permits and stacks them in smaller windows. Storage usage is available from **Storage** and the account chooser. The task button in the title bar shows active work. The workspace extends to the bottom edge.

The Windows profile, credential identifiers, executable name and repository URL retain their original internal names to keep upgrades compatible. An existing Google consent screen can still show Relay. Reuse your current OAuth project. Choose only one installation per PC and back up the profile before updating.

## Introduced in Relay 0.5.0

Click the avatar or press **Ctrl+Shift+A** to select a Google account, add another account or manage local labels, colors and startup behavior. This release also adds scheduled folder copies, alternate workflow destinations, screen recording controls, image editing and an experimental encrypted Vault. The SQLite schema stays at version 2.

Start with the [0.5 guide](docs/WORKSPACE-05.md), [Vault recovery guide](docs/VAULT.md) and [test results and open work](docs/VALIDATION.md). Back up your profile before updating. Keep an independent copy of any file used with Vault.

## Relay 0.4.0 workspace preview

This desktop milestone adds persistent named shelves, local bulk rename with undo, an annotation editor, more conversion formats, global search, storage snapshots, visual workflow editing and reviewed folder copies. Activity brings together local work and Drive transfers.

See the [workspace guide](docs/WORKSPACE-GUIDE.md), [provider setup](docs/PROVIDERS.md), [security and recovery](docs/SECURITY.md), [dependency inventory](docs/DEPENDENCIES.md) and [changelog](CHANGELOG.md). Before upgrading, quit from the tray and back up your profile. This version adds database schema 2. Use a matching backup when reverting to an older version.

## Introduced in Relay 0.3.0

See the [desktop guide](docs/DESKTOP.md) for the new workspaces, setup commands and limits.

- **Drop Shelf** collects files across folders, keeps them in order and schedules uploads. The floating window shares the same shelf.
- **File Tools** processes documents, images, archives, video and audio locally. Install the [local tools pack](docs/DESKTOP.md#local-tools-on-a-new-pc) on each new PC for these features.
- **Automations** watches folders and routes matching files to Drive on change or on a daily schedule. No rules are enabled by default.
- **Storage** analyzes accessible Drive files across Google accounts. **Cloud Bridge** supports other providers through separately configured rclone connections.
- **Manage sharing** adds QR codes, Drive revision listings and file replacement with the existing link. **Spotlight** brings command search to a global shortcut.

## Work on another Windows PC

Sign in to GitHub with access to this private repository. Install the [development prerequisites](#development) before running the desktop app. Choose a folder on a drive with space for the build, open PowerShell there and run the following commands.

```powershell
git clone https://github.com/1thryx/relay.git
Set-Location -LiteralPath .\relay
npm ci
npm test
npm run tauri dev
```

Use **Quit Rivlea** in the tray before starting a development build on a PC with Rivlea installed. Both builds use the same local profile. To test the interface alone, run `npm run dev`.

- Start each session with `git pull --ff-only` on a clean working tree. Run `npm ci` again if `package-lock.json` changes.
- Before switching PCs, review `git status`, stage the files you changed, review `git diff --cached`, then commit and push. Uncommitted changes stay on the current PC.
- Each PC needs its own Drive sign-in. Use the same Google Cloud project for access to previously uploaded Rivlea files. Import the desktop client JSON privately using [Google setup](docs/GOOGLE_SETUP.md). Keep the JSON, tokens, local database, upload history and personal files out of Git.
- Windows installers are local build outputs. Run `npm run tauri build` to create them on a development PC. See [Development](#development) for output locations.

## Getting started

If you have the Windows packages, install either the NSIS setup or the MSI. The NSIS setup is per user. An MSI is provided for Windows Installer deployments. Choose one format on a given PC. No Node.js or Rust installation is required by end users. Rivlea uses Microsoft Edge WebView2. The installers use the WebView2 download bootstrapper if the runtime is missing. Internet access is required for Drive and for downloading a missing runtime.

1. In the private beta choose **Sign in with Google** and select your invited account. Use **Use local tools instead** to skip sign-in. Source builds without a client still use [developer setup](docs/GOOGLE_SETUP.md).
2. Approve access in your system browser. New beta connections use **Rivlea files only**. Add optional components from **Settings → Local tools**.
3. Open **Quick Share**, choose a destination and link access, then drop files or folders, use the Windows picker or press Ctrl+V. With more than one selected path, choose separate links or one new folder. Private is the initial setting. It preserves inherited permissions. Copying a link never grants access by itself. Click **Manage sharing** beside a completed transfer to change access or revoke the link.
4. Open **Uploads** for status, pause, retry, cancellation, download history and copied links. Closing Rivlea normally keeps the tray process running. Use **Quit Rivlea** in the tray to stop it completely.
5. Use Ctrl+Shift+U for the compact uploader, Ctrl+K for commands, Ctrl+F for search, and the question mark for other shortcuts. Set account-specific defaults under **Settings → Sharing**. Turning on Explorer integration uses those defaults immediately for the active account, including public access if you explicitly chose it.

### Working with the file browser

Select a file to see its preview, current access and folder path. Use the Details button at the right end of the toolbar to hide or show that panel. Resize either divider by dragging it, or focus it with Tab and use the arrow keys. Double-click or press Home to restore its default width. In narrow windows, use the filter and sort icons to open their menus.

### Features introduced in 0.2.0

- **Pinned folders**. In My Drive, open a folder and click the pin beside its name. You can also pin a folder from its file menu. Open a pin on Home or in Ctrl+K. In Quick Share click the destination in the **Upload to** row. Selecting a destination does not change link access or saved defaults. Pins are shortcuts stored locally per account. If a folder moves or changes names, re-pin it to update its path.
- **Saved searches**. Start a name search in My Drive and click the bookmark. Open the search from Home or Ctrl+K. Only the search text is saved. The type and sort menus remain independent.
- **Batch rename**. Ctrl-click or Shift-click several items. Press F2 or choose **Batch rename** under Details. Apply a prefix, suffix, literal replacement or sequence. Check all names before choosing **Rename in Drive**. Rivlea keeps file extensions, uses list order, and checks for repeated names inside the selection. Google applies each change separately. If an item changes, previously completed changes remain in Drive. Closing the dialog stops subsequent requests. A request already in progress may still finish.
- **Faster navigation**. Press Alt+Up to go up a folder or leave search. Press Space in the file list to open a preview, then use the arrow keys. Preview includes Copy link and Manage sharing. The file count covers loaded items.
- **Transfer history**. Open Uploads and choose a direction. Search by filename, filter by status, and order results by time, name or size. The action row applies to every matching transfer, including matches beyond the first 60. Pause active matches or confirm a resume or retry. Bulk copying includes unique completed upload links. It leaves permissions unchanged.
- **Small windows**. The toolbar keeps one row when you open Details. At narrower widths, filters, layout and Upload files use icons. The folder path scrolls horizontally. Windows that were minimized or positioned outside the usable display reopen inside the work area.

### Local media optimization

Conversion is off by default. To enable it, provide a trusted [FFmpeg Windows build](https://ffmpeg.org/download.html) containing both `ffmpeg.exe` and `ffprobe.exe` on **PATH** and restart Rivlea. The build needs the chosen codecs, including libx264 and AAC for video. Rivlea does not bundle FFmpeg. Check the license of any build you redistribute. Optimized files use a separate application directory. Leave disk space for the full converted output and preserve the original until the transfer finishes. Estimated output size is calculated from input duration and the selected bitrate, and can differ from the final result.

## Development

Use Windows x64, a current Node.js version with built-in TypeScript stripping and SQLite for tests (tested with Node 26), npm, stable Rust and a Windows C++ toolchain. The standard Tauri setup uses Microsoft C++ Build Tools and Windows SDK. This build was also compiled using Rust's x86_64-pc-windows-gnu toolchain and WinLibs MinGW-w64. Use a recent Windows 10 or Windows 11 system with WebView2. Allow several GB of working space on the build volume.

From the project root run these commands in PowerShell.

```powershell
npm install
npm run tauri dev
```

For reproducible dependency installation use `npm ci`. In a low-space environment set a build location before running Tauri. The current build uses the first setting below. Use a writable location on your machine.

```powershell
$env:CARGO_TARGET_DIR = 'E:\Relay-build\target'
npm run build
npm test
node scripts/check-drive.mjs
cargo test --release --manifest-path src-tauri/Cargo.toml
npm run tauri build
.\scripts\verify-release.ps1
```

The optional read-only verification script checks the unsigned Windows x64 bundles and prints SHA-256 hashes. Run it from the same PowerShell session so it finds the build directory. It requires Node 22.2 or later. A checksum does not verify a publisher.

The contract test fetches Google's published Drive discovery document without authorization. Other tests use local fixtures, a random loopback port, temporary SQLite files, and a disposable Credential Manager entry. They do not use a real Google account. The build puts the NSIS and MSI bundles in `$env:CARGO_TARGET_DIR\release\bundle` or, by default, `src-tauri\target\release\bundle`. Tauri fetches the NSIS and WiX toolsets during the first build. MSI packaging requires Windows Installer tooling and VBScript support. See [Tauri's Windows installer guide](https://v2.tauri.app/distribute/windows-installer/). Stop any copy running directly from the target directory before packaging. For GNU builds, keep WebView2Loader.dll beside the EXE when testing a raw binary.

`npm run dev` starts only the Vite renderer for layout work. Native operations require `npm run tauri dev` or the Windows app. Credentials belong in the native importer. For development, the two environment variables in [.env.example](.env.example) override the saved desktop client when both are present. They must match the client that issued any saved grants. No credentials are distributed.

## Source map

Workspace features live in src alongside their view models. The native tasks, worker, shelf, rename, capture, catalog, sync and providers modules live under src-tauri/src. Schema changes are in src-tauri/migrations. See [audit and plan](docs/WORKSPACE.md).

| Area | Source |
| --- | --- |
| Window shell, sidebar, settings, themes | `src/main.tsx`, `Layout.tsx`, `Settings.tsx`, `style.css`, `panels.css` |
| Quick Share, transfer controls and preview | `src/Quick.tsx`, `Transfers.tsx`, `Preview.tsx`, `Thumb.tsx` |
| Drive navigation, sharing and inspector | `src/Browser.tsx`, `Dialogs.tsx`, `Accounts.tsx` |
| Typed actions, React state and shortcuts | `src/store.ts`, `shortcuts.ts` |
| OAuth, protected credentials, HTTPS and file operations | `src-tauri/src/auth.rs`, `security.rs`, `drive.rs` |
| Durable scheduling, downloads, uploads and optimization | `src-tauri/src/queue.rs`, `download.rs`, `upload.rs`, `media.rs` |
| SQLite, cache, preview ranges and Windows integration | `src-tauri/src/db.rs`, `preview.rs`, `native.rs`, `main.rs` |
| SQL migration, permissions and distribution | `src-tauri/migrations`, `capabilities`, `tauri.conf.json`, `hooks.nsh` |

## Local data and cleanup

Rivlea uses `%LOCALAPPDATA%\app.relay.drive`. The SQLite database contains settings, account profiles, cached metadata, thumbnails, recent references, tags, collections, permissions history and local transfer paths. The log contains dates and coarse error categories. Treat the database and temporary screenshot or media files as private. SQLite itself is not encrypted. Refresh tokens, imported OAuth configuration and resumable session URLs are stored separately in Windows Credential Manager under `RelayDrive/`. Tokens are never sent to React. Rivlea includes no analytics client.

Clear cached data or completed history from Storage and Cache without touching Drive. Cancelling does not undo files or permissions already accepted by Google. Inspect Drive after a cancellation during finalization. Disconnect removes the local refresh credential, not the Google grant. Revoke that separately under [Google connections](https://myaccount.google.com/connections).

To uninstall, finish or cancel transfers, turn off Explorer integration and startup in Settings, disconnect accounts, quit from the tray, and uninstall via Windows Settings. The NSIS uninstaller also removes Rivlea's current-user shell and startup entries. MSI users should turn off both first. See [troubleshooting](docs/TROUBLESHOOTING.md) for current-user cleanup. Shared Drive content is independent of the installation.

See [validation and remaining work](docs/VALIDATION.md) before distributing this build.
