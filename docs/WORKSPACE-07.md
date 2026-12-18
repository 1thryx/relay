# Rivlea 0.7.0 desktop guide

This release continues the Rivlea 2.0 desktop roadmap on Windows x64. New indexing and mirroring options start off. The upgrade retains the current account, shortcuts, pins and transfer history. No extra Google permissions are requested.

## Find a document or photo

1. Open **Global Search → Local folder**. Choose the kinds of search you want before selecting a folder. Leaving everything off indexes metadata only.
2. Turn on **Extract document text** for phrase search. **Search by meaning** uses filenames and, if text extraction is enabled, a short excerpt. **Describe images** uses the contents of supported images. Install the [local tools and AI pack](DESKTOP.md#local-tools-on-a-new-pc) on each device for Office documents, PDFs and model features.
3. Click **Choose folder**. Review the folder and confirm. One local index is shared across the Google accounts in this Windows profile. Selecting another folder replaces it. Start with a small test directory.
4. Select **Exact phrase**, **By meaning** or **Describe a photo**. Try a phrase such as “red circle on a white background” in image mode, then click **Search locally**. Clear other filters if the list is unexpectedly short. Similarity scores rank candidates and can include unrelated results.
5. To refresh, choose the same folder and options again. Rivlea checks size and modification time to reuse unchanged entries. If you replaced a file while preserving both, clear the index first. **Clear local index** removes the active search data and keeps the originals.

The profile database stores paths, metadata, optional readable text and model vectors locally, outside Vault encryption. The index can outlive a source file until you refresh it. Backups can also contain these records. Avoid confidential or untrusted folders. Indexing never uploads document or model input. Drive metadata refresh is a separate network operation.

| Mode | Coverage |
| --- | --- |
| Text | Supported UTF-8 text and source files up to 256 KiB. Extraction is limited to 32 MiB in total including reused entries. |
| Documents | PDF, DOCX, PPTX and XLSX up to 16 MiB per file. Up to 65,536 characters per document, the first 32 PDF pages and bounded Office XML. Scanned or password-protected documents may have no usable text. |
| Similarity | Up to 1,500 eligible files per index. MiniLM uses the name and up to 4,096 excerpt characters before model truncation. CLIP handles eligible JPEG, PNG, WebP and BMP images up to 32 MiB and 32 megapixels. When both options are enabled, supported photos use the photo model. |

## Search Drive and inspect storage

Select **Refresh Drive** for updated results. After a complete scan, Rivlea can apply additions, updates and removals from the [Drive change feed](https://developers.google.com/workspace/drive/api/guides/manage-changes). Unusable cursors require a full scan. The [change list](https://developers.google.com/workspace/drive/api/reference/rest/v3/changes/list) updates the catalog on refresh. Scheduled sync still compares individual folders. Large or incomplete scans are marked partial. Limited Google access means only owned items visible to Rivlea are searchable. It can also hide other files with matching names.

Open the **…** menu on a Drive result for the active account. You can manage sharing, rename, move, tag, favorite or add the item to a collection. Rivlea fetches the item again before acting. Switch accounts to manage an item on a different account. Refresh the catalog after editing.

In **Storage → Storage map and quota history**, select **Folder map**. Open a large folder to inspect its contents and use the path buttons to return. Areas describe visible items, so totals can differ from Google’s quota. **Similar names** groups naming patterns. **Possible copies** also checks size and type when checksums are incomplete. Neither group is proof that a file can be discarded. Check the originals even for a matching checksum. Change the minimum file size and inactivity period in **Settings → Storage Analysis**.

## Route files from one folder

For a test, create a manual rule in **Automations** and choose a disposable source folder. Keep sharing off and select private destinations. A file can inherit sharing from its destination.

1. Set the common conditions. An optional filename regex must always match. For example, `(?i)^invoice-.*\.pdf$` accepts invoice PDFs regardless of case.
2. Under **Conditional routes**, select **Add route**. As an example, send PDF files to an invoices folder, then images to a design folder. Choose each destination and any rename or media settings separately. A route requires all its conditions to match.
3. Check the order. An existing alternate extension route runs first, then up to six additional routes in order. The first match wins. The main destination handles the remaining files. Only the main route can request a public viewer link.
4. Preview the rule before enabling it. Use **Find a step** and Enter to locate a step. Double-click its node to edit the settings. Click the small overview or use its arrow keys to pan. Dragging a node changes its position. Use the route order controls to change execution order.
5. Check **Run history** and **Activity** after running. Rivlea retains the most recent 200 queued workflow batches per account. A queued batch can still fail, so check the final transfer status.

Transferring a recipe omits account bindings, folders, existing-file inclusion and public access. Review filters and rename patterns for sensitive text before copying. Reassign destinations and preview the imported recipe.

## Control transfer speed

Open **Folder Sync → Filters and transfer speed**. Set a limit from 64 to 1,000,000 KiB/s or leave it at 0 for no extra limit. Enter 1024 for about 1 MiB/s. Uploads and downloads in the same run share a budget. Global upload limits still apply. Pacing works in chunks, so short bursts and network overhead can affect measured speed. Reopen and preview a saved pair to check its settings. Older schedules default to zero.

## Review a one-way mirror

1. Pin a dedicated private Drive folder and choose a local folder. Use disposable files first. Keep an independent backup. The Drive root is excluded.
2. Choose mirror mode and preview changes. Review each proposed copy or conflict before continuing. Wait for transfers to finish. Compare again and **Save matches** to establish the baseline.
3. To investigate a file removed locally, enable **Review local deletions for Drive Trash** and preview again. Only a previously matched, unchanged private Drive file owned by the selected account can qualify. Folders, changed files and new Drive-only files stay protected.
4. **Move to Trash…** asks for confirmation for one file and checks the plan again. Review changes in Drive and preview again before another move. Concurrent remote edits are still possible. Restore an accidental move from Google Drive Trash promptly.

Mirroring is manual and never purges Trash. The [scheduled sync and conflict guide](WORKSPACE-06.md) covers automatic copies and versioned backups. Only enable a schedule for a folder you trust.

## Upgrade and recovery

The app upgrades SQLite to schema 3. A version 1 or 2 database gets a verified local snapshot named `before-workspace-<id>.sqlite` in the profile before migration. The snapshot can contain filenames and search content. Keep the profile and backups private. They belong outside source control. A snapshot does not include cloud file bytes, Vault keys or Windows credentials.

To roll back, stop transfers and schedules, exit the app from the tray, and preserve the entire current profile separately. Restore the previous executable with its matching database while the app is closed. Keep SQLite sidecar files with their own database. Reconcile any changes made in Drive before restarting schedules. See [validation](VALIDATION.md) for tested boundaries.
