# Relay 0.4.0 desktop guide

See [workspace instructions](WORKSPACE-GUIDE.md) for the shelf manager, annotation editor, Activity, search and reviewed folder sync.

## Start with the Drop Shelf

Press **Ctrl+Shift+U** from another app, then choose **Shelf**. The main window and floating uploader share the active named shelf. Add a few files from Explorer, paste a screenshot with Ctrl+V, and use the arrows to put them in order. **Clear shelf** leaves originals alone. The shelf survives restarts.

- **Send now** by leaving the start time blank. The account’s upload optimization settings apply.
- **Schedule delivery** by choosing a future local time. Keep the original files available and unchanged. The queue persists across restarts. If the PC is off at the start time, the queue becomes eligible when Rivlea runs again.
- **Get one link** by typing a new folder name in **One link for the batch**. Leave the name blank to upload separately. The default adds no permissions. A shared destination can still give other people access.
- **Reuse a link** from Recent upload links. This history comes from completed transfers. Rivlea only reads your system clipboard when you paste.

Pin a Drive folder to make it available as a destination. To upload from the Explorer context menu, enable the Explorer integration in Settings and review the account defaults before using it.

## Build an automation

Open **Automations → Video delivery**. Choose a dedicated local exports folder. The template watches MP4, MOV, MKV and WebM files of at least 100 MiB. It can optimize supported video files to MP4 up to 1920 pixels wide, upload them to the chosen folder and copy links. The viewer switch grants access to anyone with the link. Leave it off for private work.

1. Choose on-change or daily delivery. Daily schedules use the local clock. An enabled daily rule can run after the scheduled time on the same day.
2. Choose extensions, a name fragment, and a minimum file size. All configured conditions must match. Add more rules to route other types to different pinned folders.
3. Review **Preview matches**. By default existing files are skipped until they change. Enable **Include existing matches** for the first backup.
4. Choose whether to create a separate dated folder per batch. Confirm the account, destination and access before enabling.
5. Check Uploads for progress or retries. Pause or delete the rule to stop future scans. Cancel any already queued work separately.

Rivlea polls about every 12 seconds while running with the rule’s account active. It waits for consecutive matching size and modification-time readings. Hidden and system entries, links, temporary downloads and several credential patterns are skipped. A scan supports up to 10,000 matching files and 32 levels, in batches of up to 100 files. Use dedicated folders without secrets. Filter rules cannot detect all sensitive information.

This is one-way delivery. Each changed file makes a new upload. Subfolder inputs go into a single destination per batch. Local deletions never propagate to Drive. A completed scan records what it queued, so retry a failed transfer in Uploads. Disconnecting an account removes its rules.

## Local tools on a new PC

The installed desktop app can use Drop Shelf, Google Drive, scheduling, QR codes, and automations without the Python pack. Install [uv](https://docs.astral.sh/uv/getting-started/installation/) and use PowerShell from the cloned project for the local pack. The installer creates a separate Python 3.12 environment, downloads pinned components and checks model and binary hashes. Keep FFmpeg and ffprobe on PATH for video, audio and upload optimization.

```powershell
.\scripts\install-tools.ps1 -WithCloud -WithAI -WithSpeech
```

Omit extra flags to install the base pack only. The base pack includes OCR, U²-Net background removal, images, text, PDF and archive support. The optional packs add [rclone](https://rclone.org/downloads/), [CLIP](https://huggingface.co/Xenova/clip-vit-base-patch32), [MiniLM](https://huggingface.co/Xenova/all-MiniLM-L6-v2) and [whisper.cpp](https://github.com/ggml-org/whisper.cpp) with the [multilingual base model](https://huggingface.co/ggerganov/whisper.cpp).

Choose **File Tools** and add files. Outputs are created in separate run folders under `%LOCALAPPDATA%\app.relay.drive\workshop`. Choose **Show files** to locate the result or **Use only results on shelf** to stage it for delivery. The latter replaces the current list of references. Keep space available and remove old outputs manually when finished. Outputs, including extracted and captured content, remain on disk.

| Tool group | Available operations |
| --- | --- |
| Archive | ZIP, AES-256 ZIP, TAR, GZIP, extraction, SHA-256 report, duplicate detection |
| PDF | Merge in shelf order, split into pages, extract ranges, combine images into PDF |
| Images | Convert and resize, remove backgrounds, add text watermarks, clean metadata, compare two images, find similar images, rank scenes, suggest category labels |
| Media | Trim and crop, convert video and audio, extract audio, strip container tags, transcribe to SRT |
| Capture | Screenshot or timed silent recording of all displays, after a three-second delay |
| Text | Encoding conversion, OCR, extractive summary, phrase search, semantic ranking, filename suggestions, private-data pattern checks |

AES ZIP encrypts file contents. Archive entry names remain visible. Keep the passphrase separately. Archive extraction flattens paths, handles name collisions and caps output at 2 GiB and 1,000 files. RAR and 7z require Windows archive support. Password input for extraction applies to ZIP. Review untrusted files before opening. Cleaning metadata does not remove sensitive pixels, visible text or spoken audio.

Search models run locally and work best with English descriptions. Relative scores are useful for ranking. Review results, captions and labels. Text summaries select sentences by word frequency and filename suggestions use common terms. Scanned PDFs require OCR on page images. Privacy checks look for patterns and can miss secrets. Screen capture is explicit and never uploads automatically.

## Storage and sharing

**Storage** groups accessible owned files by type. Select a category, review folder totals, or switch to **All Google accounts** and filter the results by name. Totals include only files visible under the account’s granted scope. They can differ from Google’s quota. The app warns at 90% usage. The 90-day inactivity estimate uses available modification and last-viewed dates.

Duplicate groups require matching sizes and Drive MD5 values. Potential savings count extra copies. Review the active account’s copy individually before moving it to Trash. Rivlea checks the active file and one surviving match again first. A removed file’s links can stop working. Use Drive Trash to recover a file.

In **Manage sharing**, choose **QR code** to display a scannable link without changing access. **Versions** lists [Drive revisions](https://developers.google.com/workspace/drive/api/reference/rest/v3/revisions/list) for regular files. **Replace file** accepts one nonempty file with the same extension and [updates the original file](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/update). Review existing viewers before confirming replacement. Google-native documents and folders are excluded.

Turn on **Rivlea Spotlight** in **Settings → General** for Ctrl+Shift+Space. Use Ctrl+K inside Rivlea. Search for a Drive file, open a pinned folder, run a command or change pages.

## Other providers

Run `.\scripts\connect-cloud.ps1` interactively and connect the providers you want to use. The helper opens rclone’s own configuration flow. Its connections and permissions are independent of Google accounts in Rivlea. Keep the rclone config private. Then open **Cloud Bridge → Find connections**. Browse an attached remote, send individual shelf files, or [copy](https://rclone.org/commands/rclone_copy/) a file or folder’s contents to a different provider. An existing filename is skipped. Folder browsing displays up to 500 matches. Keep Rivlea open while transferring. The provider’s destination permissions apply.

## Scope of this release

Rivlea stays local and uses direct provider links. Hosted branded pages, client requests, server-enforced passwords and download limits, link expiry, visitor analytics and approval workflows are outside this build. Encrypted archives are a separate local tool. Continuous two-way sync, drive mounting, a managed vault, full clipboard history and general conversational commands remain future work.
