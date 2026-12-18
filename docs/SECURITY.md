# Privacy, storage and recovery

## Trust boundaries

Rivlea runs as the signed-in Windows user. Google OAuth uses browser consent, state, PKCE and a loopback callback. The Rust backend holds credentials. Imported desktop client details, Google refresh credentials and resumable upload endpoints use Windows Credential Manager. Disconnect a Google account from Rivlea and revoke external access in the account's security settings if necessary. Cloud Bridge uses a separate rclone configuration. [Provider setup](PROVIDERS.md) describes that boundary.

File pickers and drops authorize local paths for operations. Review the effect of a scheduled action before enabling it. Use dedicated inputs. Hidden entries and common credential filenames are filtered in automated scans, but file contents can still be sensitive. Folder sharing can expose newly uploaded files. Never point a rule at a browser profile, key store, application data, or a folder containing client secrets.

Tool processes run outside the UI. Windows job containment supports cancellation of child processes. It does not sandbox a decoder against hostile inputs. Update local tools before processing untrusted archives or media. Job history records status, labels, sizes and references to outputs. Avoid sensitive names. The queue does not save a replayable copy of local tool passwords, command arguments or extracted text.

## Local data

Treat `%LOCALAPPDATA%\app.relay.drive` and its backups as private. The unencrypted SQLite database includes account metadata, transfer locations, shelves, rename records, settings, Drive snapshots and optional local search text. Workshop files, capture originals and exported PNGs are ordinary files. Keep the Windows account and disk protected. Clearing a shelf, history or an index cannot guarantee forensic erasure. Do not put these directories, credentials or configuration files in source control.

## Profile recovery

1. Finish transfers and quit Rivlea from the tray. Back up the whole private profile to protected storage, including any SQLite journal, WAL and SHM files. Confirm available space and the backup before upgrading. Credential Manager entries are separate and may require sign-in on a different machine.
2. Opening a version 1 database with this build creates and checks a standalone `before-workspace-*.sqlite` backup before applying the version 2 migration. A newer unknown database version stops startup. The migration adds tables without removing prior account or transfer records.
3. To recover, quit Rivlea and preserve the current profile separately. Restore a consistent backup of the profile with the matching application version. To use a standalone SQLite backup, restore a **copy** as `relay.sqlite` in a separate clean profile directory. Keep old WAL and SHM files with the original database. Never mix snapshots or replace a live database. If the profile path is a junction, preserve the junction and verify its target.
4. Start offline first. Check accounts, rules, paths and queued transfers before reconnecting. Reauthorize providers if needed. A database restore cannot reverse uploads, shares, remote changes or file renames.

## Encrypted remotes

For Rivlea's experimental Vault, read the [format, risks and recovery instructions](VAULT.md). Losing both credentials or the protected key records can make all content unreadable. Back up encrypted objects, protected keys and the recovery code as described there. Account switching is a convenience inside one Windows profile. The shelves, local files, vault catalog and Cloud Bridge connections are shared by people using that Windows login.

The following instructions cover separately managed [rclone crypt](https://rclone.org/crypt/) remotes in Cloud Bridge.

1. Configure an ordinary remote, then create a second remote of type `crypt`. Point it at an empty private subfolder of the first. Choose standard filename encryption and directory name encryption. Generate strong independent secrets for the password and optional salt and keep both in an offline password manager.
2. Record the exact underlying remote and path, filename encoding and encryption modes, and keep an encrypted backup of the configuration. Use [rclone configuration encryption](https://rclone.org/docs/#configuration-encryption) where supported. Password obscuring by itself provides little protection. The config can grant decryption access.
3. Use only the crypt remote in Rivlea to send private files. Inspect a throwaway file on the underlying remote, then retrieve it through crypt and compare SHA-256 with the original. Confirm recovery on a separate profile before relying on it. Plaintext exports are sensitive.
4. To recover, reconnect the underlying storage and recreate the crypt connection using the identical path, settings, password and salt. Restore to an empty directory and verify copies before touching originals. Lost secrets cannot be reset by Rivlea.

The format and key derivation belong to rclone. Its standard format uses scrypt and authenticated blocks. Object sizes, counts, timing and parts of the directory structure can still be observable. Sending to the plain remote bypasses crypt. A local AES ZIP is a separate workflow and can expose member names.

## Release status

The private 0.8 installer includes the native OAuth client and a support contact. Neither is confidential in a distributed application. Personal grants stay in the local credential store. Only the last incident type, timestamp and version are recorded for optional feedback. The user can review a draft before sending it in their own mail application. The private build has no update endpoint and no Windows publisher signature. See [candidate checks](WORKSPACE-08.md) for version-bound update verification. Verify a trusted release checksum before manual installation. The project has no independent security audit or commercial distribution approval. Back up data and test recoverability before using it for sensitive work.

## Local discovery and workflow history

The Windows profile has a single local index across Google accounts. Full text and model indexing are opt-in. The search database contains paths and metadata, plus extracted text and embeddings if selected. Treat these as readable, sensitive data. Disconnecting a Google account removes its cached scan and run history. It leaves the local index intact. Clear the local index separately. SQLite backups, external backups and system caches can retain earlier values.

Only select trusted local inputs. Office and PDF processing runs through the optional worker with bounded batches, a process memory limit and a timeout. This limits resource use. It cannot make an untrusted document safe to parse. Similarity models work locally after installation. Downloading models and using cloud features require network access.

Schema 3 stores a per-account Drive change cursor, model vectors and queued workflow run references. Keep the entire profile out of shared repositories, including automatic pre-upgrade snapshots. Recipe exports strip access and destination bindings. Inspect filenames, labels, filters and other text before sharing a recipe.

Manual mirrors require a separate confirmation and new verification of each proposed move to Drive Trash. Concurrent remote edits can race a final request. Keep independent backups. No schedule can mirror deletions. The application does not automatically empty Trash.
