# Release checks and limitations

## 0.8.0 Private Windows beta

This is an unsigned private beta candidate for Rivlea on Windows x64. [Rivlea 0.8 for Windows](WORKSPACE-08.md) covers tester setup, local tools, feedback, and maintainer build checks. Earlier sections below are historical records.

### Verified with local fixtures

- **Build and checks**. TypeScript (`tsc --noEmit`) and Vite production builds completed from the checkout root (`E:\Relay\Source`). All 43 Node tests passed with zero skips, including update signature verification, updater configuration checks, hash-pinned Python lockfile checks, and the optional WebDAV, document, and model fixtures. `npm audit` returned zero known vulnerabilities in the npm dependency tree. `cargo fmt --check` passed. The Rust release suite passed 57 tests (1 child-process helper marked ignored for direct execution and spawned by its parent containment test), including native client validation, allowlisted pack switches, HTTPS update endpoint checks, and bounded incident records.
- **Update signature and Drive schema**. `node scripts/verify-update.mjs` verified the signed `Rivlea_0.8.0_x64-setup.exe` against its adjacent `.sig` and pinned `src-tauri/updater.pub` key (`requireSignedVersion: true`), rejecting both a modified installer byte and an incorrect version string. `node scripts/check-drive.mjs` matched 14 Drive API methods, fields, and scopes against revision 20261215 without account credentials.
- **Optional local tools**. A clean-profile run of `scripts/install-tools.ps1` (`-WithMedia -WithCloud -WithAI -WithSpeech`) bootstrapped pinned `uv` 0.13.7, provisioned CPython 3.12.16, installed 44 hash-verified wheels from `scripts/tools-windows.lock`, verified SHA-256 hashes for FFmpeg 9.1, rclone 1.76.1, whisper.cpp b5907, U²-Net, MiniLM, CLIP, and Whisper base models, and passed core Python imports (`PIL`, `pypdf`, `onnxruntime`, `numpy`, `tokenizers`, `py7zr`, `rapidocr_onnxruntime`).
- **Interface**. All 157 simulated browser cases passed with 0 issues across desktop widths from 760 to 1540 pixels and 380-pixel floating windows, including light mode with enlarged type and the 25 new cases covering first-run Welcome, privacy disclosure, and **Settings → Local tools**, **Updates**, and **Feedback**. These checks use synthetic state.

### Windows package and in-place upgrade

The 0.8.0 candidate produced NSIS (`Rivlea_0.8.0_x64-setup.exe`, 8.42 MiB, with Minisign `.sig`) and MSI (`Rivlea_0.8.0_x64_en-US.msi`, 11.93 MiB) x64 installers with the native Google Desktop client packaged at build time and no public update feed (`endpoints: []`). `scripts/verify-release.ps1` passed for application version (`0.8.0`), x64 Windows GUI header, NSIS CRC32 checksum, MSI product metadata, and executable size. WiX extraction confirmed the MSI `relay.exe` differed from the raw release binary only by the expected 3-byte Tauri bundle marker (`UNK` → `MSI`). The GNU linker repeated the multiple non-default manifests warning and WiX `dark` repeated the omitted dialog relationship warnings; neither blocked packaging or launch. This candidate has no Windows publisher certificate; the Minisign updater signature is separate from Authenticode.

The installed application was upgraded in place after backing up the 0.7.0 executable, uninstall metadata, and SQLite database. The running `relay.exe` matched the built binary by SHA-256. Desktop and Start menu shortcuts and Windows uninstall registration resolved to `0.8.0`. SQLite schema remained version 3, `PRAGMA integrity_check` passed, and all 18 profile tables matched the pre-upgrade 0.7.0 backup with zero discrepancies.

### Release boundaries

| Area | Current behavior | Remaining work |
| --- | --- | --- |
| First-run sign-in and OAuth | Embedded native Desktop client for invited beta testers, cancelable browser flow, local-only mode, existing local overrides retained | Public OAuth verification, separate production Cloud project, and live consent, denial, cancellation, and 7-day expiry tests on clean user accounts remain open. |
| Optional local tools | On-demand Settings installer with hash-pinned `uv`, Python lockfile, FFmpeg, rclone, whisper.cpp, and models | Clean Windows 10/11 VM checks under restricted PowerShell policies, proxy/offline interruption recovery, and third-party redistribution review remain open. |
| Updates and signing | Version-bound Minisign verification and opt-in build-time Windows signing script; no public feed enabled | Windows Authenticode publisher certificate and end-to-end hosted HTTPS feed testing (real version-to-version upgrade, tamper rejection, rollback) remain open. |
| Feedback and incidents | Bounded local incident note (category, version, timestamp), copyable preview, and optional mailto draft | Automatic telemetry is intentionally absent; power loss and forced termination produce no incident record. |
| Core workspace, sync, providers, and Vault | Preserves 0.7.0 capabilities and SQLite schema 3 without migration | Clean-machine install/uninstall, WebView2 bootstrap, live multi-provider and Vault security review, and hosted sharing services remain open. |

## 0.7.0 Windows desktop preview

This is a desktop milestone for the Rivlea 2.0 project. [Using the new features](WORKSPACE-07.md) covers the defaults, limitations, database changes and rollback. Earlier sections below are historical records.

### Verified with local fixtures

- **Build and checks**. TypeScript and Vite completed. All 40 Node tests passed, including the optional WebDAV, document and model checks. The npm audit returned no known vulnerabilities in its dependency tree. The Rust release suite passed 52 tests. The containment test launches one helper marked ignored for direct execution.
- **Search**. Generated Office files and a PDF exercised text extraction. A description of a dog chasing toys ranked a puppy description above an unrelated report. CLIP ranked a red circle over a blue circle for the matching phrase. The isolated Python JSON interface returned a normalized 384-element vector for a UTF-8 query. These small fixtures exercise the processing path, without measuring real-world search accuracy. Rust verified reuse, changes, removals, content opt-out, the combined text limit and preservation of the prior index after a failed rebuild.
- **Database**. Migration tests retained existing transfers, accounts and searchable text. An artificial table-name collision rolled back both the new cursor and vector table. The new schema version is 3. Keep a matching pre-upgrade database when reverting to an older app.
- **Drive and storage**. The discovery script checked 14 Drive API methods, fields and scopes against revision 20261215 without account credentials. Fixtures covered change merging, account separation, folder totals and distinct treatment of possible duplicates. The [Google change feed](https://developers.google.com/workspace/drive/api/guides/manage-changes) applies to catalog refresh. It does not replace scheduled folder comparisons.
- **Automations and sync**. Local fixtures exercised ordered routing, bounded regex, graph validation and recipe imports. Tests covered shared speed reservations, separate batches and the exclusion of changed, unowned or shared files from mirror removal. WebDAV tests used two authenticated loopback servers. Vault used disposable local data.
- **Interface**. All 132 simulated browser cases passed at desktop widths from 760 to 1540 pixels and in 380-pixel floating windows. The tests covered new search actions, photo query controls, conditional route editing, the diagram overview, mirror review, speed limit, storage map and settings. These checks use synthetic state.
- **Version check**. The optional PowerShell command compared a local build and a private GitHub commit. It rejected invalid executable metadata and a malformed repository argument. It reads version numbers only.

### Windows package and in-place upgrade

The final 0.7.0 build produced NSIS and MSI installers. Both passed the release checks for application version, x64 Windows GUI header, installer checksum, MSI metadata and payload size. The GNU linker reported multiple non-default manifests. Both embedded manifest entries matched the previous build, including the asInvoker execution level. This is an unsigned preview.

The installed application was updated in place after checking for pending work and backing up the executable and database. The running executable matched the built file by SHA-256. The Desktop and Start menu shortcuts resolved to the updated version. About displayed 0.7.0. Quick Share retained private access and the connected account. The new Search and Indexing and Storage Analysis settings opened in the desktop window. SQLite integrity checks passed before and after migration. Accounts, transfers, settings, shelves, existing scan fields, work and the local text index matched the pre-upgrade snapshot. No account files or permissions were changed to exercise the new Drive operations.

### Release boundaries

| Area | Current behavior | Remaining work |
| --- | --- | --- |
| Google Drive | Existing OAuth and account switcher, scoped catalog updates, and actions on active-account results | Live change-feed pagination, permission changes, transfers and mirror recovery need isolated test accounts. Limited Drive access can hide names and files. |
| Search and storage | Manual refresh of visible Drive metadata and one opt-in local index | No semantic indexing of entire cloud libraries or automatic local reindexing. Similarity can miss relevant files. |
| Automations | Ordered first-match routes, conditions and history | Arbitrary graphs, general replay, additional triggers and a common execution engine for all local and remote actions remain open. |
| Folder Sync | Scheduled comparison, per-run pacing, backup mode, reviewed conflicts and a manual one-way mirror | Test rates and interruptions on live providers. No automatic deletion, backup retention policy or reliable rename tracking. |
| Additional providers | Optional rclone bridge for browsing, search and copies | Native sign-in parity, a unified resumable provider queue and real-provider validation remain open. |
| Vault and media | Local recovery and generated capture data tested | An independent security review and live device, multi-display and codec checks are still needed. |
| Distribution | Unsigned Windows x64 preview, read-only version comparison | A clean Windows installation test, a publisher certificate, signed updates and licensing infrastructure remain open. A matching version number does not authenticate an installer. |
| Hosted services | Deferred under the desktop-first scope | Branded, password-protected pages, file requests, analytics and server-enforced download limits require a separately configured service. |

## 0.6.0 Windows desktop preview

This milestone covers Folder Sync, Automations, Cloud Bridge, Activity, Spotlight and Vault recovery. [Using the new features](WORKSPACE-06.md) describes how to preview them. The sections below this release are historical.

### Tested on Windows x64

- The TypeScript check passed. All 33 Node tests passed. The npm audit returned zero known vulnerabilities for the npm tree. No dependency versions changed.
- Rust release tests passed 45 cases. The child process helper is marked ignored as a standalone test and is invoked by its parent. Local fixtures exercised nested file checks, filters, stable backup naming, stale reviews and preservation of old and new bytes. Workflow tests covered launch, date filtering, path scope and delayed graphs. Invalid choices and conflicting triggers are rejected.
- Two isolated authenticated WebDAV servers on loopback exercised rclone listing, recursive path search, file and folder identification, copying and verification. SHA-256 and downloaded comparisons detected a changed source. The existing destination was preserved. These tests exercise provider commands, independently of the desktop interface.
- The read-only Drive discovery check matched the requested fields, scopes and 12 methods against published revision 20261215. It did not transfer account data.
- A local Vault fixture used rclone crypt, an encrypted KDBX recovery file and a separate destination. The restored data matched the original. Damaged ciphertext, wrong passphrase and an altered KDF cost were rejected. These are integration checks, not an independent security audit.
- All 107 browser layout cases passed. The matrix includes desktop widths from 760 to 1540 pixels, 380-pixel floating windows, light mode, large type, narrow navigation and synthetic conflict review, batch selection, restore and grouped activity. Run the commands in **Checks to reproduce** below. Fixture records exist only in the loopback test harness.

- The production build produced unsigned NSIS and MSI packages. The NSIS checksum, MSI name, product version and executable size passed. The linker repeated the multiple non-default manifests warning. The in-place app launched and reported 0.6.0. The active account, Quick Share, Folder Sync, Vault, Activity and shortcut targets were checked. The seven profile tables and SQLite integrity matched an online pre-upgrade backup.

### Scope and remaining work

| Area | Status | Remaining verification or work |
| --- | --- | --- |
| Windows workspace | Implemented and tested locally | Test clean install and removal on an independent Windows image. |
| Google accounts and Drive | Existing OAuth, account switching, transfers and sharing preserved | The new recursive and replacement paths need dedicated live account tests, including permission changes during transfer. Restricted scopes can hide duplicate names. |
| Sync and backup | Reviewed copying, stable polling, versioned uploads and manual conflicts implemented | Provider change tokens, reliable rename tracking, automated retention, configurable per-pair bandwidth and opt-in mirror deletion remain open. |
| Automations | Defined ordered workflows, optional alternate route and new triggers tested with fixtures | Arbitrary branching, general replay and more event sources remain open. Test unattended delivery separately with dedicated destinations. |
| Additional providers | Search, quota lookup and batch copy via rclone | Live provider credentials and quota support vary. The bridge has no cross-provider resumable queue or native unified sign-in. Validate each provider with its own test account. |
| Vault | Experimental export and local restore | Keep independent backups. Verify downloaded snapshots separately. Persistent unlock, independent review and interruption testing remain open. |
| Activity and search | Grouping, selection, Drive progress, command history and metadata search | Local workers and Drive continue to use separate execution engines. Semantic search and a unified remote history are pending. |
| Media and local utilities | Existing conversion, shelf, rename, annotation and recording tools | Device capture and codec availability vary. Test display layouts, microphones and system audio on target hardware. |
| Distribution and online services | Unsigned Windows preview | Signing and signed updates require publisher infrastructure. Hosted sharing pages, file requests and paid license services are outside this desktop release. |

No database migration is needed. New fields on saved pairs, workflows and jobs have backward-compatible defaults. Existing pairs remain nonrecursive. Before rolling back, stop scheduled work and preserve the current profile. An older build cannot interpret new queue guards, backup mode or launch rules. Recover the original build with its matching pre-upgrade database and review outstanding remote actions before reconnecting.

## 0.5.1 Rivlea interface update

The application name changed from Relay to Rivlea. The Windows application identifier, internal executable name, profile location, saved theme keys and credential identifiers remain compatible. No data migration is required.

- Ran 87 browser layout cases, including minimum-size desktop and floating windows, wide and collapsed navigation, enlarged type, long filenames, a long destination and light mode. The checks verify the workspace reaches the bottom, the status strip is absent and the uploader title fits. All passed. Run `node tests/layout.mjs` and open `http://127.0.0.1:14928/checks` to reproduce.
- The Node suite passed 31 tests and Rust passed 40 tests. One child-process helper is excluded from direct execution. TypeScript and production builds passed. No dependencies changed.
- Checked NSIS integrity and MSI product metadata and payload size. The GNU linker repeated the duplicate manifest warning from 0.5.0. Verified the running Windows app, the account display, both shortcut targets and the absence of the old footer. Seven profile tables matched the online backup after the upgrade.
- The Windows on-screen keyboard in the original screenshot is a separate operating-system window. Rivlea does not control its size, location or visibility.
- The earlier reports below describe prior builds. The installer and Vault remain subject to the limitations listed below.

## 0.5.0 Windows desktop preview

Tested on Windows x64 on December 17, 2026. This is an unsigned development milestone toward Relay 2.0. See [how to use this build](WORKSPACE-05.md), [Vault recovery](VAULT.md) and [provider configuration](PROVIDERS.md).

### Implemented and checked

- **Accounts.** Verified the installed keyboard shortcut and title bar switcher, local preference controls, setup screen and the existing account's live Drive permissions. The earlier test upload was still owner-only. No sharing or scope changes were applied. A separate disposable SQLite database with two profiles exercised switching, transfer ownership, default selection, identity validation and disconnection fallback. Frontend tests cover label fallback and search with duplicate Google names.
- **Automation and sync.** Tested interval, daily and manual timing, graph validation, secondary routing, rule import restrictions, sensitive filename filtering, stability checks, comparison decisions and conflict guards. No live rules or schedules were enabled.
- **Vault.** Tested protected key records, password changes, recovery, incorrect passwords, invalid paths, session cancellation and a file round trip through the installed rclone with a disposable local destination. Tampering caused decryption to fail. Opened the live setup view without creating a vault in the user's profile.
- **Capture.** Exercised rectangle validation, consent checks and real FFmpeg export of generated segments as MP4, WebM and GIF. The browser tests check PNG redaction and crop bounds. Verified the installed options and silent initial state. Tests did not record the desktop or microphone.
- **Cloud Bridge.** Two temporary authenticated WebDAV endpoints confined to IPv4 loopback exercised the rclone operations used by the bridge. Anonymous access was rejected. A nested file survived upload, listing, folder copy, content verification, skip-existing and download. This test exercises the command layer separately from the desktop UI.
- **Installation.** Built both NSIS and MSI, checked the NSIS checksum, MSI product version and executable payload size. GNU ld reported duplicate non-default manifests. Both embedded manifest entries matched the previous installed build. Verified a pre-update online database backup, launched the new executable in the previous installation, checked its hash against the build, and compared accounts, transfers, settings, shelves, scans, work and local index with the backup. Integrity and all seven comparisons passed. No schema changes.

### Checks to reproduce

Run on Windows with the [development prerequisites](../README.md#development). Install FFmpeg and the rclone tool to exercise the optional media and provider fixtures. These tests conditionally skip work if dependencies are missing.

```powershell
npm ci
npm test
npm audit
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --manifest-path src-tauri/Cargo.toml --release --locked
npm run tauri build
node tests/layout.mjs
```

- 31 Node tests passed with no skips. The npm audit reported zero known vulnerabilities in the npm dependency tree. TypeScript and Rust formatting checks passed.
- 40 Rust tests passed. One process-containment helper is marked ignored for direct execution and spawned by its parent test.
- Visit `http://127.0.0.1:14928/checks` during the last command. The run passed all 71 cases with zero reported issues at 760, 890, 1040, 1200 and 1540 pixel workspace widths plus the 380 pixel floating shelf. It includes a light theme with larger text and a two-profile account dialog. The synthetic data stays in the test harness.

### Implemented features awaiting broader validation

- A second real Google login, external OneDrive, Dropbox, WebDAV, S3 and other Cloud Bridge services require credentials and consent. Multi-account tests used isolated records. Live external-provider transfers, scheduled file copies, background sharing actions, Drive vault backup and recovery from downloaded copies need dedicated test accounts and files.
- Monitor layouts, protected windows, actual audio devices, recording across suspend, Windows session locking, interrupted exports and independent backup recovery need hardware and failure testing. Vault remains experimental pending security review.
- The executable was upgraded in place. Clean-machine installation and uninstall of each installer still need testing. Code signing requires a signing identity.

### Partial or outstanding work

- **Folder Sync** uses checksum comparison, stable polling and additive copies of direct children. Recursive synchronization, change feeds, automatic version replacement, mirror deletion, version retention and per-conflict actions are pending.
- **Automations** supports a defined sequence with an optional alternative destination. Arbitrary multi-branch graphs, additional trigger and action types, and general workflow replay are pending.
- **Cloud support** uses native Google Drive and optional rclone remotes. The unified picker manages Google accounts. Other providers still use Cloud Bridge and their separate credential configuration. Full provider parity, unified remote histories and cross-provider resumable queues are pending.
- **Desktop tools** have format and hardware limits. Search does not provide a general semantic model. Capture does not guarantee system audio on devices without a compatible input. Local tasks and Drive transfers retain separate execution engines.
- **Vault** requires the installed rclone tool. Backup recovery after profile loss uses standard tools and manual steps. In-app snapshot import and optional persistent unlock are pending.
- **Outside this desktop milestone** are hosted sharing controls and file requests, commercial licensing services and signed automatic updates.

## 0.4.0 Windows workspace preview

Tested on Windows x64 on December 17, 2026. The bundles are unsigned. The roadmap in [WORKSPACE.md](WORKSPACE.md) extends beyond the scope of this preview. The historical reports below concern earlier builds.

| Area | Evidence and status |
| --- | --- |
| Profile | Verified a version 1 online backup, rehearsed migration on a copy, then opened the installed profile with the version 2 app. Integrity checks passed. All original transfer records matched. The active account, original preferences and previous temporary shelf reference were retained. |
| Navigation and activity | Implemented configurable rail, saved preferences and local task history. Tested restoration, interrupted state, child-process containment and responsive navigation. Drive jobs still have a separate scheduler. Local jobs do not support arbitrary pause, automatic replay or durable progress by byte. |
| Local productivity | Tested rename rules and collisions, persistent shelves, file format fixtures and flattened redaction pixels. Tested opening a synthetic PDF at 125% after upgrading PDF.js. End-to-end multi-monitor capture and live video recording need hardware checks. |
| Search and storage | Real Google account with limited access returned a complete scoped snapshot. A filtered search found the earlier test file. Its live sharing panel listed only its owner. Storage reused the snapshot. Local indexing remained off on the user's desktop. Tested FTS5 with fixtures. No multi-account live run or full Drive crawl. |
| Other providers | Configuration, discovery, browsing and copy use the optional rclone executable. Tested crypt with a disposable local target including tamper rejection. Live OneDrive, Dropbox, S3, WebDAV and cross-provider transfers need provider credentials. |
| Workflows | Tested rule matching, schedule checks, stable scans, dependencies, recipe import and the visual editor. Linear execution only. No new live rules were enabled. |
| Folder Sync | Tested checksum decisions and conflict detection. Verified the desktop review screen. Actual remote copy and conflict races require a dedicated test folder. Continuous bidirectional sync, recursive mirroring and automatic conflict resolution are pending. |
| Security | Google credentials use the OS store. Encrypted remotes use rclone crypt. Native vault, recovery keys, auto-lock and a formal security review are pending. SQLite metadata and local tool outputs are unencrypted. |
| Release | Windows NSIS and MSI configuration built locally. Native app launch and profile upgrade checked in place. GNU ld warned about multiple non-default manifests. No clean-machine install/uninstall pass. Code signing needs a signing identity. Automatic updates and commercial licensing infrastructure are pending. Development entitlements enable every implemented feature. |

### Test commands and results

Follow the [development prerequisites](../README.md#development). Use PowerShell from the repo root.

```powershell
npm test
cargo test --release --locked --manifest-path src-tauri/Cargo.toml
node scripts/check-drive.mjs
npm audit
node tests/bench.mjs
$python = "$env:LOCALAPPDATA\app.relay.drive\tools\Scripts\python.exe"
& $python -B tests/tools_test.py
& $python -B tests/bench_tools.py
node tests/layout.mjs
```

- 27 Node tests passed. The optional encrypted remote test skips if the local cloud pack is absent. The two migration fixtures check binary cache preservation and rollback after an injected schema conflict.
- 30 Rust tests passed. One additional entry is a sleep helper run as a separate process by the containment test.
- The Python fixture suite passed on the installed local tools. It covers outputs, invalid passwords, archive traversal, links and media conversion. Optional model checks depend on locally installed weights. Speech accuracy is unmeasured.
- Visit `http://127.0.0.1:14928/checks` while the last command runs. Expect 56 cases and zero reported issues. Fixtures use 760, 890, 1040, 1200 and 1540 pixel desktop widths plus a 380 pixel quick window. They include light mode with enlarged type, a navigation visibility check and an exported PNG pixel check. The server is test-only and binds to loopback. Stop it with Ctrl+C. Simulated records are excluded from release builds.
- Google Drive discovery revision 20261214 matched the checked method definitions. The earlier end-to-end private upload, temporary public Viewer link and subsequent revocation are recorded below. This upgrade only read the existing file and its permissions.
- npm reported no known dependency vulnerabilities after the PDF renderer update. This check covers the npm dependency tree. Rust, optional tools and model distributions need separate review before release.

### Measurements

Single-machine observations during development, with concurrent workloads. These figures are indicative. The UI checks and timings cover different parts of the workflow.

| Operation | Observation |
| --- | --- |
| Metadata filter | 7.12 ms median over 25 runs of four filters across 20,000 synthetic records. Excludes disk, network and rendering. |
| Storage grouping | 58.28 ms median over 25 runs on the same in-memory fixture. Duplicate rows now share a lookup table and empty-folder parent sets are computed only for that view. |
| Scoped Google scan | 638 ms recorded by local task history for 31 metadata entries on one account. The storage chart counted 29 files after excluding folders. |
| PNG to JPEG | 12 generated 1920×1080 simple graphics in 0.86 s including worker startup, about 14 images/s. No photographic complexity or network overhead. |
| Open idle shelf | 15.15 s sample after viewing several screens. Main process working set 84.5 MiB, 0.14 CPU seconds. Including six WebView2 descendants, summed working sets were 509 MiB and CPU time was 0.66 s, about 4.3% of one core. Shared pages can be counted more than once. |

A true cold boot, memory during a large transfer, end-to-end sync performance, prolonged idle monitoring and recovery under network, permission, quota and rate-limit failures still need controlled testing. Preserve independent backups.

## 0.3.0 desktop release

Windows x64 private test build. The app and packages are unsigned.

- 18 Node tests and 21 Rust tests passed, including duplicate grouping, account-isolated folder totals, cycle handling, daily scheduling, stable file scans, sensitive filename filtering and restoration of delayed jobs.
- The local tool suite uses disposable generated fixtures. It checks PDF and encrypted ZIP round trips, incorrect passwords, archive path rejection, 7z, OCR, image conversion, background removal, semantic ranking, image labels, video, audio and subtitle output. Subtitle testing verifies the SRT pipeline using a tone. Speech accuracy is unmeasured.
- The renderer was checked with synthetic account metadata across 31 desktop and floating window layouts. This included the automation editor, storage visualization, tool list and delivery options.
- The installed 0.3.0 executable opened through the existing profile and displayed the saved account. Read-only checks loaded a real test file's QR code and 172-byte revision, confirmed owner-only access, and displayed a limited-scope storage scan. Local selection, the shelf, and the installed SHA-256 worker produced the known digest for the test input. No test file content or account identifiers are included in Git.
- Both Windows packages built. NSIS payload length and CRC matched. The MSI loader matched the installed loader, and the extracted executable differed from the raw build only by the three-byte Tauri bundle marker. The GNU linker again warned about multiple non-default manifests. The executable launched on the development PC. A clean-machine install and uninstall are still unverified.
- Additional providers were tested with fixture configuration only. Real cross-provider copies, unattended public sharing, duplicate trash, live file replacement, RAR variants and capture of the user’s screen were not exercised. Release testing does not modify the user’s remote files.
- Run the local tools suite with the Python interpreter installed by the [desktop guide](DESKTOP.md) and the script at tests/tools_test.py. The full set needs the AI and speech packs and FFmpeg.

## 0.2.0 archive

Relay 0.2.0 is an unsigned Windows x64 build for private testing.

- 16 Rust tests passed, including window placement on high-DPI monitors and recovery from minimized coordinates.
- 14 frontend and local storage tests passed. These include rename collisions and filename safety, literal replacements, selection order, transfer sorting, owner restrictions, navigation and copying unique completed links.
- A browser fixture with synthetic records exercised file selection, size totals, pinning, search bookmarks, destination switching, filtering, keyboard previews and two-file rename preview. The fixture was separate from the production bundle. No real user files were renamed. Toggling numbering and pressing Enter left the preview open with no rename dispatched.
- Checked 18 layout combinations across nine widths from 760 to 1600 CSS pixels with standard and expanded panels and fonts. Checks covered toolbar height, search width, divider hit area and panel overlap.
- Installed the 0.2.0 NSIS update over 0.1.1. Both the registered version and installed executable reported 0.2.0. Verified the connected Drive account, file list, single-row toolbar and separated Details panel. Filtering Uploads to the test file produced one completed transfer. Its new sharing button fetched only the owner permission. No permission changes were made in this check.
- Batch rename is sequential and can partially complete. Live changes to existing files and retries on a live queue were deliberately excluded from the UI checks.

## Checks executed on Windows

- Built the TypeScript frontend with strict checking and Vite. Reviewed Quick Share at 1200 × 800, the light theme at 830 × 610, the floating uploader at 414 × 510, the setup screen and settings.
- Ran the compiled Tauri application in WebView2 at 125% scaling. Opened the credential import screen, Ctrl+K commands, link options and floating uploader. Changed the theme to Forest, ended the test process, relaunched, checked the persisted theme and restored Relay Dark.
- Rust tests cover S256, state mismatch, an actual local TCP callback, a random disposable Windows Credential Manager entry, path safety, resumable host and range checks, default access, Drive search escaping, export types, folder dependencies, and database and queue recovery. Run with `cargo test --release --manifest-path src-tauri/Cargo.toml`.
- Node tests cover empty startup, navigation, types and sizes, migration persistence on disk, and the restricted desktop capability configuration. Run with `npm test`.
- `node scripts/check-drive.mjs` fetched the [Google Drive discovery document](https://www.googleapis.com/discovery/v1/apis/drive/v3/rest) and checked twelve method definitions, requested fields, limited-scope availability and resumable path. This schema check uses no credentials or file data.
- Independently exercised the local FFmpeg commands against disposable 960 × 540 inputs. FFprobe reported 640 × 360 H.264 and WebP outputs. Both input hashes remained unchanged. This checks codec availability and command arguments, outside the connected queue.

## Live Google Drive verification

On December 17, 2026, Relay 0.1.1 detected a downloaded Desktop app client and completed OAuth with the per-file Drive scope. Google returned account storage information. Quick Share uploaded a 172-byte disposable text file into the root of My Drive with Private selected. Drive's MD5 checksum matched the local file.

| Check from a client without Google credentials or cookies | Drive viewer | Download |
| --- | --- | --- |
| Before sharing | HTTP 401 | Sign-in required |
| Anyone with the link, Viewer | HTTP 200, expected filename | HTTP 200, same length and SHA-256 as the local file |
| After revoking the link grant | HTTP 401 | Sign-in required |

The file remained in Drive with only the owner listed. No recipient invitations were sent. Repeating the [transfer check](GOOGLE_SETUP.md#verify-a-transfer) requires a connected Google account. The result applies to this account and test file. Tests of account switching, interrupted large uploads, enterprise sharing, recipient grants, and native document exports remain outstanding.

Do not rely on this build as the only copy of irreplaceable files. Test on disposable content first. This run did not exercise a multi-gigabyte upload, an enterprise shared drive, a complete installer/uninstaller cycle on a clean PC, or sustained CPU and memory use under load. Neither speed nor throughput is guaranteed.

## Partial support

- Google access is per granted scope. Limited mode has no embedded Google Picker. The full scope is required here for arbitrary pre-existing files. The UI does not enumerate organization shared drives separately. File search uses Drive name matching. Type sorting applies to loaded results. Recent uses Google's viewed-time ordering. Favorites are Drive stars. Local tags are searchable inside collections.
- Shared by me filters each page of owned files using Drive's shared flag. Some pages can be empty. For sharing dates, Relay shows incoming share timestamps or locally recorded events when available. It does not infer an original date for externally granted permissions. The permission editor displays the first 100 grants, and shared-drive roles and inherited access can be immutable. Native Drive remains the fallback. Sharing history shows the latest 1,000 local changes.
- Folders are recreated before file uploads. A batch folder link waits for all its dependencies. A failure or cancellation can leave partial content in Drive. Check the destination before retrying. A failed child can require a separate retry on the folder link. Duplicate detection covers a source already in the local queue. There is no cloud-wide content deduplication or exactly-once guarantee after a lost final response.
- The upload limit paces chunks across workers. Speed and ETA use confirmed bytes. Acknowledgements can be infrequent on slower links. The resumable session is reusable only while Google accepts it. Binary downloads use HTTP ranges where supported. Exports, FFmpeg work and streamed ZIP downloads can restart on resume. Passwords and custom sharing pages are outside this build.
- Text, Markdown and source previews are read-only source views. Large previews are bounded. Office files can show Drive thumbnails and open in Google. Browser media playback depends on WebView2 codecs and range support. Google Workspace items can export selected formats. A folder containing an unsupported shortcut or native file can prevent ZIP creation.
- Optimization handles selected still images and MP4 conversion through an optional system FFmpeg. A size estimate is for video only. Supported FFmpeg filters and encoders depend on the installed build. A paused conversion can leave a temporary output until retry or cancellation.
- The floating uploader and full app share persisted defaults. Session overrides are window-local. The Explorer command submits each invocation to the running instance. A multi-select Explorer action can generate separate batches. Startup, Explorer verbs, shortcut conflicts and notification delivery depend on Windows policy. Turn off Explorer and startup before an MSI uninstall or run the provided current-user cleanup script.

## Remaining distribution work

An integrated Google Picker for individual existing files, native Office rendering, adjustable window transparency, expanded shared-drive administration and broader shortcut handling inside ZIPs are not included. Public release still needs live Google acceptance testing, a clean-machine installer test, code signing, publisher-specific legal and privacy review, a dependency and security review, and applicable Google verification. No client secret or signing key is bundled.


## Packaging and observations on this machine

The final Tauri release command produced both NSIS and MSI x64 installers. The NSIS payload length and CRC matched the embedded data. The MSI file table includes relay.exe and WebView2Loader.dll. WiX extraction produced a matching loader and an executable identical to the release build except for the expected three-byte MSI bundle marker. The extracted app passed the same two-window and theme-restart test. The GNU linker warned about merging multiple non-default Windows manifests. WiX decompilation also warned about omitted dialog relationships. Neither blocked packaging or launch tests. Installation and uninstall on a separate clean Windows image remain unverified.

In one unscripted-renderer launch measurement with an existing WebView2 profile, the main window title appeared after 1.94 seconds. The Relay host process used a 30.84 MiB working set after settling. This excludes separate WebView2 subprocesses, so it is not total application memory. In the extracted MSI UI automation run, the Quick Share content was visible after 2.68 seconds and 2.36 seconds on relaunch. The measured times are observations on this workstation and include test overhead. They are not performance guarantees.

[Main window](Quick-Share.png) · [Floating uploader](Floating.png)
