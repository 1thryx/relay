# Vault and recovery

**Experimental. Keep an independent copy of your files.** Use a disposable file to test encryption, export and recovery before relying on a vault. Rivlea has no password reset service. This integration has not had an independent security review.

## Create and use a vault

1. Install the optional rclone tool following [Cloud Bridge setup](PROVIDERS.md). In **Vault** choose **This PC** or **Find connections** and select a configured remote. For a remote, choose a parent path. Rivlea adds a separate folder with a generated identifier. Your Google sign-in in Rivlea and your rclone connections are configured separately.
2. Choose the lock interval and enter a unique passphrase of at least 14 characters. Save the generated recovery code in a password manager, separately from the backups. It is displayed once.
3. Use **Encrypt files** to add copies. The originals remain where they were. Use **New folder** and the move or rename control to organize encrypted contents. To read a file outside Rivlea, export a decrypted copy to a private local NTFS folder. Anyone with access to the exported file can read it. Keep exports outside watched, indexed or shared locations.
4. Select **Lock now** when finished. Rivlea closes the vault when leaving this view or changing accounts. The native process checks the Windows session and detects long gaps between checks, including typical sleep and resume. Checks are periodic. Active vault operations reset the lock timer when started. An operation can be interrupted when the timer expires.
5. To change the passphrase, supply the old passphrase and a new one. If the old passphrase is missing, use **Use recovery code** and set a new one. Both operations protect the same file keys under the new passphrase. The recovery code and old backup keys remain valid. To retire a compromised file key, create a fresh vault and transfer verified files.

## Backup and recovery

**Export backup** creates a new folder with an `objects` directory and two encrypted databases, `Keys.kdbx` and `Recovery.kdbx`. Rivlea compares the copied encrypted objects with the source using rclone. Keep the entire folder together. A local vault can stage a snapshot inside the private Rivlea profile and queue an upload to Google Drive. Allow space for the staged copy and check every transfer. Check inherited sharing on the destination. Verify the downloaded backup separately.

With the original profile, open the vault and use the passphrase or recovery flow above. Back up the entire profile and any remote configuration privately. Git contains neither. If the profile is lost, Rivlea 0.6.0 can import an intact copy of an exported backup.

### Restore from backup

1. Download the complete backup without changing filenames. Keep the original unchanged. Choose a private local folder outside Rivlea’s profile. Verify that the objects directory and at least one matching encrypted key database are present. Use only your own trusted backups.
2. Lock any open vault. Open **Vault → Restore from backup** and select the folder containing the objects directory. Enter a new display name. Choose the passphrase used for Keys.kdbx at backup time or the code for Recovery.kdbx. Enter and confirm a new passphrase.
3. Choose **Restore and verify**. Stay on this page with Windows unlocked. Rivlea copies ciphertext to a new local vault, checks it against the source, reads each restored file through rclone crypt and checks the count before registering the vault. Save the new recovery code separately. Check key documents and create a fresh backup. The source is unchanged.

Restore supports Rivlea’s original KDBX4 settings, one to 10,000 encrypted files and a maximum depth of 128. The new copy locks after five minutes. Verification can detect unreadable objects. It cannot identify files missing from the supplied backup. A cancelled operation can leave unregistered ciphertext in the profile. The restored copy uses the same underlying file keys. Keep the original password or code for old exports. To rotate file keys, transfer verified copies into a new vault.

### Manual recovery

1. Work on a private copy. Preserve the unmodified backup. Download all encrypted objects without changing their names or directory layout.
2. On a trusted PC use a compatible KeePass reader to open **Keys.kdbx** with the passphrase used for that backup, or **Recovery.kdbx** with the saved recovery code. Locate the Rivlea entry (Relay in older backups). Its **Password** and **password2** fields hold the two rclone configuration values. Treat them as keys even though rclone obscures their representation.
3. In an isolated, protected rclone configuration, create a crypt remote over the copied `objects` directory. Set `type` to `crypt`, `remote` to that absolute directory, `filename_encryption` to `standard` and `directory_name_encryption` to `true`. Use the two stored values directly for `password` and `password2`. Do not obscure them again or paste them into shell history or chat. See [rclone crypt configuration](https://rclone.org/crypt/).
4. List the crypt remote and copy a small file into an empty private directory. Verify its contents. Restore the rest to a separate directory and investigate any authentication or size errors. Keep the original backup until fully verified. There is no in-app snapshot import wizard yet.

## Format and limits

- Rivlea generates independent random rclone secrets and a recovery code. Two [KDBX 4](https://keepass.info/help/kb/kdbx_4.html) databases protect the secrets under separate credentials. The KDF uses Argon2id v1.3, 64 MiB, three iterations and two lanes. Rivlea reopens and checks a newly sealed database before saving it. The [Rust KeePass library](https://docs.rs/keepass/0.18.9/keepass/) describes its writer as experimental.
- [rclone crypt](https://rclone.org/crypt/) handles streaming file encryption, authenticated content and encrypted file and directory names. The KDBX derivation settings apply to the small key databases. File encryption follows rclone's own format. A successful content check does not establish that every object is present, current or in its original location.
- Vault labels, identifiers, remote names, paths and timers are visible in local profile metadata. Protected key databases are stored in the profile. Object counts, directory structure, approximate sizes, timing and repeated access can be observed by the provider. Other Rivlea metadata and normal uploads are outside Vault.
- Keys must be available to the running application and the rclone child process during use. Sensitive Rust buffers are cleared on a best-effort basis. Browser memory, the clipboard, process inspection, crash dumps, paging and interrupted exports can expose data. No secure erasure guarantee applies to temporary files or SSDs. Lock the vault before sleep or leaving this PC unattended.
