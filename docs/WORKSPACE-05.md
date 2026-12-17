# Rivlea 0.5.0 for Windows

## Switch Google Drive accounts

1. Open the account menu from the top bar, click your name in the sidebar or press **Ctrl+Shift+A** in Rivlea. The checkmark identifies the current account.
2. Choose **Add Google account**. For ordinary uploads, select **Rivlea files only**. **Full Google Drive** allows much broader access to existing files. Click **Continue with Google** and pick the other account in the browser. With a Google project in testing, first add that address as a test user. See [Google setup](GOOGLE_SETUP.md).
3. Click an account to switch without signing out. The menu shows a search box with three or more connected accounts. Search by name, local label or email. Press Enter when only one result matches. You can also use **Ctrl+K** and search for the account.
4. Open the settings button beside an account to set its local name, color and startup preference. **Save preferences** changes only this PC. A star marks the startup account. Without a star Rivlea opens the last active account. Check the default before starting an upload from Explorer.
5. **Reconnect** expects the same Google identity. Use **Add Google account** for a different identity. **Disconnect** removes the local connection. Review queued work, saved automations and sync pairs first. Revoke authorization separately in your Google account if needed.

Both Rivlea windows use the selected account. Switching clears the current Drive listing, selection, history of visited folders and unsubmitted upload selection. It reloads the destination and sharing preferences for the chosen account. Files already queued retain their original owner. Account usage figures may reflect the last refresh. Activity on this PC, Drop Shelf references and vaults belong to the Windows profile. Check the destination and access level before sending anything from a shelf.

## Route files with Automations

Start with a dedicated test directory. Choose your Google account and pin any target folders in My Drive first. Avoid overlapping a source with sync folders or output directories.

1. Open **Automations**. Choose a template or **New rule** and pick the local source.
2. Select a trigger. You can monitor changes while Rivlea is running, use a daily local time, set an interval or run manually. Decide explicitly whether to include subfolders and existing files.
3. Combine extension, name and size filters using all, any or none. Choose your primary Drive folder.
4. For a second route, select a different pinned destination and enter comma-separated extensions. For example, accept PDF and MP4, route PDF to Documents and send MP4 to Deliveries. The alternative route receives original files. It skips optimization, renaming, grouping, viewer access and clipboard actions. The primary route keeps your chosen actions.
5. Use **Preview matches** to inspect the counts and sample filenames. Check inherited access on both Drive folders. Enabling a viewer link on the main route can make future matching files public. **Enable rule** saves the configuration. **Run now** uses the saved settings and file history.

Rivlea looks for stable files across scans. Only the active account runs its rules. Intervals require Rivlea to be running. The workflow diagram shows the supported sequence and one extension branch. Exported recipes omit source and destination bindings, the branch, public access and permission to include existing files. Select those again after import. See [earlier workflow controls](WORKSPACE-GUIDE.md#automations).

## Schedule folder copies

Choose **Folder Sync** and select one dedicated local directory and a pinned Drive directory in the correct account. Choose upload, download or both. Optional filters include allowed extensions, excluded extensions and maximum size. **Preview changes** compares the immediate children by checksum. Review each side and any conflicts before applying a single comparison or selecting an interval and **Enable schedule**.

- The schedule adds eligible missing files. Existing files stay intact. A changed counterpart or possible deletion pauses scheduled copies for review. Resolve the files outside the schedule, review the comparison and resume. **Check now** requests another pass. Removing a schedule leaves data and queued work in place.
- A second comparison after about 12 seconds checks the plan before a scheduled copy. A changed plan is deferred. A schedule pauses for review above 250 initial copies or 50 subsequent copies. Limits are 16 pairs per account and 2,000 direct local entries per directory.
- Rivlea skips unsupported entries and common temporary or credential names. Use a dedicated folder without secrets. Files inherit existing Drive folder access. A limited Google scope can miss files created elsewhere.
- The schedule runs while Rivlea is open and that Google account is active. Watch **Transfers** for completion and **Activity** for checks. A successful comparison alone does not prove delivery. This version leaves subfolders, replacement and deletion to the user.

## Capture and edit

Install the [local tools](DESKTOP.md) including FFmpeg on this PC. Open **Capture** and expand **Screen recorder and screenshot options**. Pick all displays, a display, a rectangle or a window by exact title. Review cursor, countdown and output options. Test a short clip first.

- Select MP4, WebM or GIF. Use **Find audio inputs** to select an available microphone or system mix input. Audio starts off. GIF has no audio. Confirm you have permission to record and avoid displaying sensitive information.
- Choose **Start recording** and use the on-screen pause, resume and stop controls. Allow encoding to finish. **Show recording** locates the output and **Add recording to shelf** prepares it for review. Upload and sharing are separate decisions.
- Open a screenshot or shelf PNG. Use crop, size and annotation controls. Choose opaque redaction for private information. Blur and pixelation may leave text recognizable. Review the flattened exported image before copying or sharing it. Source images remain unchanged.

See [Vault and recovery](VAULT.md), [Cloud Bridge connections](PROVIDERS.md), [previous workspace tools](WORKSPACE-GUIDE.md) and [validation status](VALIDATION.md).
