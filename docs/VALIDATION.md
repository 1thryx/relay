# Release checks and limitations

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
