# Provider setup on Windows

## Google Drive

Follow [Google OAuth setup](GOOGLE_SETUP.md). Prefer limited access unless the task requires broader access. Use the native adapter for permissions, revisions, global search, automation and folder comparison. A second Google connection in Cloud Bridge has its own grant.

## Cloud Bridge

Run `.\scripts\install-tools.ps1 -WithCloud` as described in [local setup](DESKTOP.md#local-tools-on-a-new-pc) or make rclone available on PATH. Open **Cloud Bridge → Configure providers**, confirm the terminal launch and create a new connection in the rclone wizard. Alternatively run `.\scripts\connect-cloud.ps1` from the source checkout. Give the connection a simple unique name. Save after reviewing the account and scope. Exit the wizard and choose **Find connections**. Repeat on each PC.

Credentials and tokens for these connections belong to rclone. Enter secrets only into the trusted local configuration wizard or the provider's sign-in page. Keep the configuration file private and review [configuration encryption](https://rclone.org/docs/#configuration-encryption). Rivlea runs transfers with password prompting disabled. If an encrypted config cannot be unlocked in the process environment, connection discovery will fail. Rivlea has no password store or unlock prompt for these configurations.

### Microsoft OneDrive OAuth

Choose the `onedrive` backend. For the shared rclone client leave the app ID and secret blank when offered. Choose the correct cloud region. Use the browser on this PC, sign in to the intended Microsoft tenant and check requested permissions. Return to the wizard, select the personal or business drive or SharePoint library and verify its URL. If an organization requires its own application, follow the [OneDrive client registration instructions](https://rclone.org/onedrive/) and use the registered client details in the wizard. A tenant administrator may have to approve access.

### Dropbox OAuth

Select `dropbox`. Use the built-in app if permitted, or create a scoped Dropbox app using the [Dropbox backend instructions](https://rclone.org/dropbox/) and enter its key and secret locally. Check whether app-folder or full access matches your intended destination. Authorize in the browser with the intended account and return to the terminal. Confirm the result. An app-folder connection may show only its own folder.

### S3 and compatible object stores

Select `s3`, choose the provider, then configure its supported credential source. Prefer short-lived credentials and a policy limited to the necessary bucket and prefix. Supply the actual region and HTTPS endpoint for that service. Use a private default ACL. Check your provider's [S3 settings](https://rclone.org/s3/) before enabling advanced options. List access can be restricted independently of read and write. Requests and data transfer can incur provider fees.

### WebDAV

Choose `webdav`, enter the full HTTPS DAV endpoint from your server and select the matching vendor. Use the server username and an app-specific password when available. Verify the certificate and root folder before saving. Check the [WebDAV backend guide](https://rclone.org/webdav/) for Nextcloud, ownCloud and other endpoint formats.

### SFTP

Choose `sftp` in rclone. Use the server host, port and account supplied by its administrator. Set `known_hosts_file` in the advanced options to a trusted OpenSSH known-hosts file and confirm the expected host fingerprint with the server administrator. Select the authentication method your server supports. Keep private keys local. Use an isolated directory for testing. See the [SFTP connection options](https://rclone.org/sftp/).

## Check a connection

Browse the remote. Send a non-sensitive test file into a private test folder. Check the file in the provider's own interface. For cross-provider copy, choose the source entry and a distinct destination. Existing names are skipped. Batch copies preserve each selected folder name and nested file paths. Rivlea must stay open. Data may travel through this PC. Check the destination before retrying an interrupted job.

Use Show more for longer directory listings. Bridge search returns up to 500 matching paths from up to 12 levels, with a 16 MiB listing limit and a 90-second timeout per connection. Failed connections are reported. Quota figures require provider support. Batch copy accepts up to 50 names in one folder. Optional verification downloads both sides, so check charges before enabling it. See [copy instructions](WORKSPACE-06.md#find-and-transfer-files). Permission editing, native Google account search, Folder Sync and version history remain Google-specific. See [encrypted remotes](SECURITY.md#encrypted-remotes) for crypt setup and recovery.
