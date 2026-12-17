# Rivlea 0.6.0 for Windows

This desktop preview adds reviewed synchronization, versioned backups, more automation controls, multi-provider search and local Vault recovery. Start with a non-sensitive test folder. No new schedule, public link or cloud connection is enabled on upgrade. Keep the original data until you have checked a restored copy.

## Compare folders and resolve changes

1. Select the Google account in the title bar. Open the target folder in My Drive and pin it if necessary. Choose **Folder Sync** and **Browse** for a local folder. Select the Drive destination. New uploads inherit the destination’s access.
2. Choose a direction. **Include subfolders** is optional. Under **File and folder filters**, enter comma-separated extensions or folder names, a case-insensitive filename fragment and a size limit. Enter zero for no size limit. An excluded folder name applies at any depth. Existing pairs continue to compare just the top level.
3. Choose **Preview changes**. Check the relative paths, then filter the report by action or text. Matching MD5 checksums establish a baseline when you apply the plan. Google-native documents, ambiguous case variants, duplicate names, invalid Windows names, hidden and temporary items, junctions and common credential filenames can be skipped. These filters cannot identify all secrets. A limited Drive account may miss existing items created by other apps.
4. Choose the outcome of each conflict. Leaving **Skip** selected makes no change. The choices depend on direction. If one side of a previous match disappears, only restoration of the missing side is offered. No deletion propagates.
5. Choose **Queue** and approve the reviewed batch. Rivlea repeats the comparison and checks affected files again before starting. If anything changed, wait for transfers to finish and preview again. Track completion in **Transfers** and recompare after delivery. A successful preview or queued task does not establish delivery.

| Decision | Result |
| --- | --- |
| Use local | Updates the current Drive file by ID. Its sharing settings and link remain. An empty local file cannot replace an existing revision. |
| Use Drive | Preserves the previous local file under `.rivlea-versions` beside the destination and replaces the working copy with the verified download. |
| Keep both | Downloads to the original name and keeps the local version alongside it with a unique suffix. A later upload can include that adjacent copy. |
| Restore on Drive or Restore locally | Copies the remaining version back to the missing side. Review the destination’s inherited access. |

Use a local volume supporting hard links, such as NTFS. Keep free space for previous versions. Sync stops if it cannot preserve the original. Avoid editing a file during an active transfer. Provider changes can race the last check. This is a polling system with manual conflict resolution. Renames may appear as a missing path and a new file.

## Keep versions on Drive

Choose **Back up changed versions** and a dedicated private Drive folder. Rivlea adds a short checksum suffix before the extension and checks the full MD5 on repeat scans. If the content is unchanged it skips the upload. Returning to a previously backed-up version can reuse that copy. A name collision with different contents requires review. Old backups stay until you remove them. This consumes Drive space and does not encrypt files. Download a version through My Drive and restore it to a separate folder first.

**Enable schedule** checks an eligible pair while Rivlea is running and the matching account is active. Scheduled copies require two stable scans. Resolve outstanding differences first. Overlapping watch and sync folders are restricted. Keep destinations separate. A schedule pauses for a conflict, a possible deletion or a large batch. Choose **Review** to inspect it. **Pause** stops future checks. Manage already queued transfers separately.

A comparison supports 200 folders, 24 nested levels, 10,000 entries overall and up to 2,000 entries per local directory. A batch includes up to 250 operations initially and 50 on subsequent scheduled runs. Creating a Drive folder counts as an operation. Only folders needed for eligible transfers are created. Empty directory trees are not replicated.

## Automations

Open a recipe in **Automations**. **On app launch** checks for matching files once per run when the selected account becomes active, starting with the next launch. **Run now** requests an earlier check. Enabling this trigger does not change Windows startup settings.

Use **Modified in last days** for a rolling window. With recursion on, **Subfolder path contains** checks the path relative to the selected folder. Both restrictions always apply before the remaining match logic. A delay of 1 to 10,080 minutes queues both routes for a later start. Changing the source during the delay can cause the queued transfer to fail safely. The optional alternate destination uses its own inherited access. Use the preview before enabling a recipe. Import still requires choosing the source and destinations and reviewing any sharing options.

## Find and transfer files

Use **Global Search** for connected Google accounts. Open **Cloud Bridge** and choose **Find connections** for [rclone connections](PROVIDERS.md). Search filenames and relative paths on one connection or opt into all connections. Open a result to locate its parent. **Storage** requests available quota data. Some providers omit figures.

Select up to 50 different names within one folder. Choose a different destination and an optional folder. Folders keep their names and internal file paths. Existing names are skipped. **Verify contents after copying** reads both sides through this PC and can incur bandwidth or provider charges. Files use SHA-256 and directories use a one-way downloaded comparison. An existing file with different contents fails verification. Stop a batch from Activity and check for partial results before retrying. Originals remain on the source.

## Activity and shortcuts

Group the visible results by status, task type or Drive batch. **Select unfinished** selects eligible visible rows only. Review the count before cancelling. Check outputs after cancelling local work. Transfers shows bulk pause, resume and retry controls. **Ctrl+K** offers recent commands for the current account, search across Google accounts, pause or resume eligible transfers and check all active folder schedules. **Ctrl+Shift+A** opens the account switcher.

See [Vault recovery](VAULT.md), [previous desktop features](WORKSPACE-05.md), [setup](../README.md), [troubleshooting](TROUBLESHOOTING.md) and [validation and remaining work](VALIDATION.md).
