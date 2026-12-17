# Relay 0.4.0 workspace guide

For account switching, alternate delivery routes, scheduled copies, expanded capture and encrypted storage, follow the [0.5.0 guide](WORKSPACE-05.md).

Use the same Google account, destination and access controls as in Quick Share. New PCs need their own sign-in and [local tools](DESKTOP.md#local-tools-on-a-new-pc). Keep the profile and tool outputs off GitHub.

## Prepare a delivery

1. Open **Drop Shelf**. Create a named shelf for this client. Pin the ones you reuse. Drop files from different folders, then switch windows with Ctrl+Shift+U. Both windows use the same saved list.
2. To rename the original files, start with a small sample. Review the old and new names and the target folder. For example, use `{date}-{number}-{original_name}`. Set the starting number and padding in the form. Save the settings as a preset for future batches.
3. To work on copies, use **File Tools**. Choose the output format and run the operation. Review the result in the workshop before replacing the shelf selection. See [formats and dependencies](DESKTOP.md).
4. To send the batch as a single Drive folder, enter a new folder name on the shelf. Check the account and destination. Keep the viewer option off unless public link access is intended. The destination's inherited access still applies. Choose a future time if needed.
5. Check **Activity** for the outcome. Use **Uploads** for Drive transfer controls. A completed job does not establish that the recipient has access. Review permissions on the file or parent folder.

A shelf stores references. Moving files, unplugging a drive or deleting an output can break a reference. Removing a reference never deletes the underlying file. Local bulk rename handles up to 500 files, keeps extensions and refuses to overwrite existing names. Each file moves separately. Check partial results before retrying. Local undo checks recorded files for changes and collisions. It cannot restore deleted files or reverse a Drive rename.

## Capture a screen safely

Close private windows on **all monitors** and disable notifications. Install the base Python tool pack on Windows for screenshots. Timed silent recording additionally needs FFmpeg with the gdigrab input and libx264 encoder. Check `ffmpeg -devices`, `ffmpeg -encoders` and `ffprobe -version` in a new shell, then restart Rivlea. No separate capture driver is used.

Open **Capture** and select a PNG or capture the desktop. Mark the image with the pen, shapes, arrows or text. Use opaque redaction to cover sensitive pixels. Highlighter marks leave the image visible. Select **Save flattened PNG**, check the exported image at full size and choose **Add export to shelf**. Remove any unwanted originals from the shelf before sending. Screenshots, recordings and exports remain on disk.

For video, select the recording tool in **File Tools**. Check the duration before starting. Output is silent H.264 MP4 at 24 fps. Check the finished file before delivery. Window and region selection, microphone and system audio, pause and a timeline editor are pending.

## Search and storage

Scan the accounts you intend to search. **Global Search** and **Storage** reuse per-account snapshots of owned, accessible Drive files. Limited Google access hides other files. A scan can stop at 20,000 files or a pagination safety limit. Refresh after external changes. A partial result cannot establish the account total, empty folders or every duplicate. Google quota and the sizes of visible files can differ. Trends accumulate on days you scan. No historical usage is fabricated.

Try `provider:drive type:pdf size:>10MB`, `account:studio tag:review`, `name:"summer cut"` or `modified:today`. Terms combine as AND. Names, account labels, MIME types, tags and dates are metadata filters. Folder matching uses local paths or Drive parent identifiers. Save a query to repeat it. Ctrl+K opens the command palette, which also supports fuzzy matching.

Local indexing is optional. Choose a dedicated directory. Rebuilding replaces the previous local index. Enable text only for non-sensitive files. Eligible UTF-8 text is limited to small files up to 256 KiB and a total budget of 32 MiB. Use the separate text phrase field to search it. **Clear local index** removes the index from active use. SQLite pages and backups can retain content. Cloud file bodies are never fetched for local text indexing. See [privacy and recovery](SECURITY.md).

## Automations

Start with the **Video delivery** template under **Automations** or create a new rule. Choose an isolated source folder and the correct Google account. Configure change detection or the daily schedule. Use all, any or none to combine active conditions such as extensions, size range and name match. Empty conditions can include everything. Inspect the dry run before enabling. Pan or zoom the workflow view and select a step to adjust it. Dragging its layout does not reorder execution.

For a large video rule, set the extension list to `mp4,mov,mkv,webm`, set the lower bound to 100 MiB and require all conditions. Enable optimization if desired and select a private destination. Copying a link and granting viewer access have different effects. Keep the viewer option off for private deliveries. Check a first upload with a non-sensitive sample. Exported recipes omit machine-specific targets. Review all conditions and reselect destinations and access on import. Treat filenames and rule text as private.

Rivlea runs the watcher while the app is running with the rule's account active. See [watcher limits](DESKTOP.md#build-an-automation). Files must stabilize across scans. Pausing a rule prevents future deliveries. Cancel existing queue items separately. The executable steps form an ordered pipeline. Arbitrary branches, loops and plug-ins are pending.

## Folder Sync

1. Pick one local directory and a Drive folder on the active account. Choose **Upload missing files**, **Download missing files** or **Add missing files both ways**.
2. Compare the folders. Only direct children are inspected. Check access, ambiguous names, changed pairs, unsupported entries and possible deletions. Limited Google scope can hide a matching file and cause duplicates.
3. Resolve flagged conflicts separately. Preserve both copies under distinct names if unsure. Repeat the comparison. Use **Save matches** to record a baseline when no copies are needed, or approve the exact number of proposed copies.
4. Rivlea rechecks the plan before it queues anything. Check **Uploads**, then compare again after transfers finish to establish newly matched files.

Use folders with at most 2,000 direct children and batches of up to 250 new files. A checksum is a change detector. Compare important content independently. Missing or ambiguous checksums can prevent a copy. Reviewed sync never mirrors deletions or silently replaces conflicting files. For automatic one-way delivery, use a watch rule. Continuous two-way reconciliation and recursive mirroring are pending.

## Tasks and settings

**Activity** joins the current account's Drive transfers and local PC jobs. Look for interrupted jobs after an unexpected exit. Check outputs and remote destinations before running them again. Cancellation may leave partial output or a completed remote copy. Drive has its own retry and resume logic. A local tool job cannot automatically replay private arguments after restart.

In Settings, adjust local concurrency from one to four. Lower it on laptops or when working with large media. Use navigation controls to pin, hide and reorder pages, and Ctrl+K to find commands. Portable settings only transfer a subset of preferences. They omit account credentials, databases, indexed content and machine-specific folders.
