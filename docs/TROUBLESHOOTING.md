# Troubleshooting

## Copy and recovery checks in 0.6.0

- **A copy cannot be verified.** Check the first reported item. A different file with the same name is left intact. Use a separate empty destination, check bandwidth and provider access, and retry with verification enabled.
- **A provider is missing from search.** Choose Find connections, then select All connections. A listing over 16 MiB, a timeout or limited access can prevent results. Search covers the first 12 levels. Use the folder browser for deeper paths.
- **A local version cannot be preserved.** Use a dedicated NTFS folder. Close editors, check folder permissions and available space, then preview again. Resolve failed jobs in Transfers first.
- **A restored backup fails verification.** Keep the source untouched. Confirm that the key file and objects belong to the same export. Use the password from export time or the corresponding recovery code. Check for files renamed during download. See [recovery](VAULT.md).
- **A launch rule has not run.** It starts on the next app launch when the right account is active. Check exclusions and the modification window. New files must be stable across two scans. Delayed tasks are visible in Transfers.

## Account, automation and Vault checks

- **The wrong Drive appears after restart.** Open the avatar menu, select the settings button beside the starred account and clear its startup preference. Save. If Google asks for the wrong login on reconnect, cancel and choose the original email.
- **The other account cannot sign in.** Check that the OAuth test user list includes that address. Use **Add Google account**. Grant only the access needed. See [Google setup](GOOGLE_SETUP.md).
- **A folder pair is paused.** Review changed names, exclusions and potential deletions. Finish queued transfers before comparing again. Check the active account and avoid overlapping rules or sync folders.
- **A recording lacks sound.** Use MP4 or WebM, choose an available input and test a short clip. System mix requires a compatible recording device. Minimized, protected and hardware-accelerated windows can produce blank frames.
- **Vault cannot start.** Check the optional tools, the Windows session and access to the exact remote used when creating the vault. Avoid changing the remote mapping. Preserve all copies on authentication errors and follow [Vault recovery](VAULT.md). Closing the workspace or a long operation reaching the lock deadline can interrupt a job.

## Workspace preview

- **Upgrade stops**. Quit from the tray and check disk space and permissions. Preserve the profile and see [recovery](SECURITY.md#profile-recovery). Never lower the SQLite version manually.
- **A shelf entry is missing**. Reconnect its drive or add the current path. Shelves store references.
- **Results are missing**. Refresh Drive snapshots, check the scope and selected accounts, or rebuild the local index. A new local index replaces the old one.
- **Comparison went stale**. Finish writing files and compare again. Resolve duplicate names, changed files and unsupported Google documents separately.
- **A job is interrupted**. Check partial outputs and the remote location before retrying. Local tasks require fresh input.
- **Cloud Bridge is empty**. Complete the rclone wizard using this Windows account, check config access, then select Find connections. See [provider setup](PROVIDERS.md).
- **Recording fails**. Check FFmpeg, ffprobe, gdigrab, libx264 and available disk space. Test in a normal interactive desktop session.

## Drive and installation

| Symptom | What to check |
| --- | --- |
| Setup keeps appearing | Use a Google OAuth **Desktop app** JSON with an installed client ID and secret. Check Windows Credential Manager availability. See [setup](GOOGLE_SETUP.md). |
| Empty Drive or unavailable parent | Confirm the account and scope. Limited mode will hide files Rivlea cannot access. Organization policies can further restrict visibility. |
| Browser authorization expires | Return within ten minutes. Check the test-user list and loopback access. Reauthorize if the refresh grant was revoked or expired. |
| Upload stuck or rate limited | Check the source is still accessible, account storage and the network. Rivlea backs off temporary failures. Resume or retry from Uploads. An expired session can restart from zero. If the source changed, cancel and queue it again. |
| Sharing failed after upload | Open the file in Drive first. A file can exist even if a policy blocks the permission or link. Retry after adjusting policy or apply a supported permission in Shared Files. |
| No preview or export | Try Open in Google. Local image and PDF previews are limited to 32 MiB, text to 1 MiB. Browser codecs vary. Google Workspace exports have a [10 MB API limit](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/export). |
| ZIP failed | Check free space, folder access and unsupported shortcut or Workspace entries. Archives are streamed to a partial file and restart on retry. Download unsupported entries individually from Google. |
| Missing image or video conversion | Verify both FFmpeg executables are on PATH, restart from the tray and check that the selected codec is included. Disable conversion to send the original file. |
| Shortcut did not register | Another app may own the shortcut. Select a different modified key combination in Keyboard Shortcuts. |
| Explorer item missing | Check Windows Integration and the active account. On Windows 11 look in Show more options. Disable and re-enable after relocating the executable. |
| No notifications | Check system notification permissions for the installed app, Do not disturb, and Rivlea General settings. |
| Installer cannot find WebView2 | Install Microsoft's [Evergreen WebView2 runtime](https://developer.microsoft.com/microsoft-edge/webview2/) and retry. A raw GNU executable also needs WebView2Loader.dll. |
| Packaging reports a file lock | Quit Rivlea in the tray, then repeat the build. Test a separate copy of the EXE and loader while packaging. |

## Remove optional Windows integration

Use Settings → Windows Integration while the app is installed. In case of a broken or removed installation, **scripts/remove-integration.ps1** removes only Rivlea's per-user Explorer verbs and startup value after checking their command targets. It does not remove Drive content, histories or credentials. If reinstalling later, toggle the settings again to keep their stored values synchronized.

For a full local reset after disconnecting and quitting, back up any local collections you need. Remove only Rivlea's application data folder and its own RelayDrive entries from Credential Manager. This loses unpublished screenshot data and queue state. It does not remove Google files. Never share client JSON, credential values, upload sessions, database dumps or personal file paths in bug reports.
