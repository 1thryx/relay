# Rivlea 0.8 for Windows

## For invited testers

1. Install the per-user x64 setup from the beta organizer. Use the MSI only if you need a Windows Installer deployment. Avoid mixing installers. Compare the SHA-256 with a trusted copy. This private candidate has no Windows publisher certificate.
2. Choose **Sign in with Google**. Select the invited account in your browser and review the Google permissions. Return to Rivlea after the browser confirms the connection. There is no separate Rivlea password. Never send OAuth credentials or verification codes to support.
3. Try **Quick Share** with a disposable file in a private destination. Upload, download and compare the result. Copying a link keeps existing permissions. To test public viewing, use a harmless file, choose viewer access for anyone with the link, verify in a signed-out browser, restore restricted access and verify again. An inherited folder permission can still grant access.
4. Press **Ctrl+Shift+A** to add or switch accounts. The organizer must invite each Google address in the project's test audience. [Google Testing authorizations](https://support.google.com/cloud/answer/15549945?hl=en) for Drive expire after seven days. Reconnect when prompted.

Rivlea requests access to files it creates and those you explicitly open with the app. Files already in Drive may be missing from this view. Signing in authorizes your account on this PC. Your Windows profile holds local data and Credential Manager stores refresh credentials. Existing profiles keep their settings and client override. See [privacy and recovery](SECURITY.md).

## Local use and feedback

Choose **Use local tools instead** to skip sign-in. Open **Settings → Local tools** to add optional components. They download separately on demand and can take significant space. The installer checks pinned binary and model hashes and a locked Python package list. Windows PowerShell, an internet connection and permission to run downloaded tools are required. Check local policy if setup fails. Cloud Bridge still needs separate authorization for each provider.

**Settings → Feedback** shows exactly what you can copy or open in your mail app. Review the text before sending. The last recorded error contains only category, app version and time. Some failures, including power loss and forced termination, produce no record. You can omit or delete the local incident.

**Settings → Updates** reports when there is no hosted feed. Obtain the next private installer directly from the organizer. Never share a private installer or sign-in client without the project owner's approval.

## Build and release checklist for maintainers

Use a clean Windows checkout, the prerequisites in the [README](../README.md), npm ci, npm test and the Rust tests. A default development build has manual client setup. Build the installer for testers in a dedicated PowerShell process. Supply absolute paths outside the repository, with the matching public key beside the private key under the same name plus .pub. Provide any signing password through a protected process environment. The path variables below represent your own local files.

```powershell
.\scripts\build-candidate.ps1 -ClientJson $desktopClient -UpdateKey $keyFile -SupportEmail $contact
```

- The client must be a Google **Desktop app**. The build embeds only the native app ID and its token-exchange parameter. [Installed OAuth apps](https://developers.google.com/identity/protocols/oauth2/native-app) cannot hide distributed client values. Never use a web client, service account, user token or signing key as the client input. Protect the build directory, including Cargo outputs. Keep the update private key separately backed up and offline.
- The script checks version, package contents and included configuration. It signs the final setup with the update key and verifies the signature, including negative tests for a modified file and version. Run `node scripts/verify-update.mjs <setup-path>` with the adjacent .sig to repeat. To validate and sign an existing matching build use `-VerifyAndSignOnly`. No command in this process publishes a release.
- For [Windows signing](https://v2.tauri.app/distribute/sign/windows/) add `-CertificateThumbprint` and `-TimestampUrl` with a trusted code-signing certificate installed for the build user. Verify the publisher and timestamp on the app, setup and MSI. The updater signature alone cannot establish Windows publisher identity.
- For [signed updates](https://v2.tauri.app/plugin/updater/) set `-UpdateUrl` at build time to a clean HTTPS JSON URL under your control. This produces release/bundle/feed.json and expects the signed NSIS installer beside the hosted manifest. Keep the version-bound signature in the manifest. A build without a feed requires manual replacement. Test an upgrade between two real versions, tamper rejection, offline recovery and rollback in a disposable environment before enabling a channel. Do not publish local artifacts automatically.
- Keep the test audience separate from the [production OAuth project](https://developers.google.com/identity/protocols/oauth2/policies). Before a public release, prepare a production desktop client, public home and privacy information, verified domains, user support, accurate permissions and any Google review required. Confirm new accounts can sign in and reconnect. Existing testing grants are tied to their client. Plan migration and check access to earlier files before changing projects.
- Validate on a new Windows user and a clean Windows 10/11 x64 VM. Include WebView2 bootstrap, first sign-in, denied and canceled consent, upload and readback, link revocation, optional tools, reboot, uninstall, backup restore and upgrade from 0.7. Review [other outstanding coverage](VALIDATION.md) and third-party licenses before release.
