# Connect Google Drive

## Invited beta users

Choose **Sign in with Google** and complete permission review in your normal browser. Use the address invited by the organizer. No Cloud project, client file, Python installation or billing is required. Rivlea requests access to files created or explicitly opened with it. Existing profiles retain their local configuration. [Testing limits and troubleshooting](WORKSPACE-08.md) apply.

## One-time Google Cloud setup for developers only

The steps below apply to a development build without an embedded client. Maintainers can instead [prepare the private installer](WORKSPACE-08.md#build-and-release-checklist-for-maintainers).

1. Open [Create project](https://console.cloud.google.com/projectcreate). Name the project, create it and select it in the project switcher. Check the project selection each time you open another Console link.
2. Open the [Google Drive API library page](https://console.cloud.google.com/apis/library/drive.googleapis.com) and click **Enable**.
3. Visit [Google Auth Platform](https://console.cloud.google.com/auth/overview). Select **Get started** if prompted. Set the app name, user support email and developer contact email. Configure **Branding**, **Audience** and **Data Access**. For a personal Google account select **External**. Internal is for eligible organization users.
4. Under **Audience**, while the app is in Testing, add the exact Google email(s) you will use under **Test users**. Save. A Workspace administrator can limit the available scopes or block an external app.
5. Under **Data Access**, add the Drive permission(s) you intend to request. For personal uploading and sharing, begin with `https://www.googleapis.com/auth/drive.file`. To manage your existing library, also configure `https://www.googleapis.com/auth/drive`. The app requests one scope for each connection.
6. Open [Clients](https://console.cloud.google.com/auth/clients), click **Create client**, choose **Desktop app**, give it a name and create it. Download its JSON immediately. Keep this file private and out of the repository. A web application credential, service account or API key cannot replace this file. Desktop clients use a dynamic localhost port. You do not register a hosted redirect URL.
7. Open **Connect Drive**. If the project ID shown matches your project, click **Use this client and sign in**. This starts sign-in with **Rivlea files only**. Rivlea checks Downloads for a Google desktop client named `client_secret_*.json` from the past 24 hours. If needed, click **Check Downloads again** or **Choose desktop JSON** to select the file manually. Rivlea stores the client in Windows Credential Manager. Keep the original download private. Never upload the JSON to Drive or send it in chat.
8. If you selected a file manually, choose **Rivlea files only** and click **Continue with Google**. Complete sign-in within ten minutes. Check the account, project identity and requested access in your default browser. Continue only for a project you own or trust. Google redirects to a temporary 127.0.0.1 listener. Return to Rivlea. The sidebar should show your account and the usage Google reports. Accounts without a numeric quota show usage only.
9. To add a second account, click the account name, choose the mode and continue with Google. The app uses one desktop client for the connected accounts. To replace the client, disconnect the accounts first.

## Decide which scope to grant

**Rivlea files only** uses drive.file. The Drive API limits this view to files the app has created or that have been explicitly authorized for this OAuth app. Empty folders or missing older files can be normal. This build does not include a Google Picker flow to grant additional individual files.

**Full Google Drive** uses the restricted drive scope. It can read, create, change, share and delete accessible Drive files, including existing ones. Use this for your existing library only if you trust the app and project. Drive roles and organization policies still apply. If you need to reduce a prior broad grant, disconnect locally, [remove the Google authorization](https://myaccount.google.com/connections), then sign in with the smaller scope. Removing a Google grant can affect other clients of that Cloud project.

The system browser handles passwords and two-step verification. Rivlea generates a random verifier, S256 challenge and single-use state and checks the callback. The desktop client secret identifies an installed app and cannot serve as a confidential server secret. Access tokens live in memory. Refresh tokens and active resumable session URLs use Windows Credential Manager.

## Verify a transfer

Use a disposable, non-confidential test file and a destination with no inherited access.

1. Compare sidebar usage with the same Google account. Record the connected account and mode.
2. Select **Quick Share**, choose **My Drive**, **Private** and enable **Auto-copy link**. Drag in the file. Inspect the queue until it finishes.
3. Paste the link into a browser signed into the owner account. Check the file content. In a separate signed-out browser profile, verify that it is restricted. Private adds no permissions. A shared destination can still grant inherited access.
4. Select the test file in **My Drive**, open **Manage sharing**, and grant **Anyone with the link → Viewer**. Open the resulting link signed out and verify viewing works and editing is unavailable. An administrator may block this. Do not weaken a policy to make the test pass.
5. Select the file in **Shared Files**, choose **Manage sharing**, remove the anyone permission and confirm. Recheck access in a fresh signed-out session. Try a recipient only with their consent. Rivlea does not send invitation emails.
6. Test a large file, pause, quit from the tray, restart and resume. Confirm a completed file downloads with the same checksum and that **Uploads** and settings survive the restart. Verify duplicate filenames produce numbered downloads.
7. Remove test files through Trash if desired. Permanent deletion needs a second confirmation.

## Distribution and troubleshooting

For an external app in Testing with Drive access, [Google expires the refresh token after seven days](https://developers.google.com/identity/protocols/oauth2#expiration). Reconnect in Rivlea when prompted. Reuse the existing desktop client. If access is denied, check the active Cloud project, Drive API enablement, audience, test users and Workspace policies. For an invalid client, create a fresh Desktop app JSON and reimport it. A callback timeout can indicate the browser was closed, the wrong client type was used, or loopback traffic is blocked.

An external app for other users needs its own production OAuth project and branding, accurate application information, scope justification and the disclosures required by Google. Complete the relevant verification before public distribution. Full Drive access is restricted and can require additional verification and a security assessment depending on how data is handled. A private test project does not establish distribution approval. Windows code signing is independent of Google verification.

See Google's [consent configuration](https://developers.google.com/workspace/guides/configure-oauth-consent), [desktop credential creation](https://developers.google.com/workspace/guides/create-credentials), [desktop OAuth protocol](https://developers.google.com/identity/protocols/oauth2/native-app), [Drive scope classifications](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) and [sharing rules](https://developers.google.com/workspace/drive/api/guides/manage-sharing).
