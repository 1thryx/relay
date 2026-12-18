# Run in a dedicated PowerShell process. Never writes to a remote service.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$ClientJson,
    [Parameter(Mandatory)][string]$UpdateKey,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$')][string]$SupportEmail,
    [uri]$UpdateUrl,
    [ValidatePattern('^[a-fA-F0-9]{40}$')][string]$CertificateThumbprint,
    [uri]$TimestampUrl,
    [switch]$VerifyAndSignOnly
)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
function Get-ExternalReleaseFile([string]$Path) {
    $file=Get-Item -LiteralPath $Path
    if($file.PSIsContainer -or $file.FullName.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)){
        throw 'Store Google and update credentials outside the checkout.'
    }
    return $file.FullName
}
$client=Get-ExternalReleaseFile $ClientJson
$key=Get-ExternalReleaseFile $UpdateKey
if($UpdateUrl -and (!$UpdateUrl.IsAbsoluteUri -or $UpdateUrl.Scheme -ne 'https' -or
    $UpdateUrl.UserInfo -or $UpdateUrl.Fragment -or $UpdateUrl.Query -or
    $UpdateUrl.HostNameType -ne 'Dns' -or !$UpdateUrl.AbsolutePath.EndsWith('.json'))){
    throw 'Use a clean HTTPS URL for the .json feed.'
}
if($CertificateThumbprint -and (!$TimestampUrl -or $TimestampUrl.Scheme -notin 'http','https')){ throw 'Supply your signing service timestamp URL.' }
if($SupportEmail.Length -ge 150){throw 'Invalid support address.'}
$names='RIVLEA_REQUIRE_GOOGLE','RIVLEA_DESKTOP_CLIENT','RIVLEA_SUPPORT_EMAIL','RIVLEA_UPDATE_URL','CI','TAURI_SIGNING_PRIVATE_KEY','TAURI_SIGNING_PRIVATE_KEY_PATH'
$previous=@{}
foreach($name in $names){$previous[$name]=[Environment]::GetEnvironmentVariable($name)}
$override=$null
Push-Location $root
try {
    $config=Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json
    $version=$config.version
    if((Get-Content -Raw -LiteralPath "$key.pub").Trim() -cne $config.plugins.updater.pubkey -or !$config.plugins.updater.requireSignedVersion){
        throw 'Update key or signature policy mismatch.'
    }
    $env:RIVLEA_REQUIRE_GOOGLE='1'
    $env:RIVLEA_DESKTOP_CLIENT=$client
    $env:RIVLEA_SUPPORT_EMAIL=$SupportEmail
    $env:RIVLEA_UPDATE_URL=if($UpdateUrl){$UpdateUrl.AbsoluteUri}else{$null}
    $env:TAURI_SIGNING_PRIVATE_KEY=$null
    $env:TAURI_SIGNING_PRIVATE_KEY_PATH=$null
    $env:CI='true'
    $target=if($env:CARGO_TARGET_DIR){$env:CARGO_TARGET_DIR}else{Join-Path $root 'src-tauri\target'}
    if(![IO.Path]::IsPathRooted($target)){throw 'Use an absolute CARGO_TARGET_DIR.'}
    $cli='.\node_modules\@tauri-apps\cli\tauri.js'
    if(!$VerifyAndSignOnly){
        $opts=@('build')
        if($CertificateThumbprint){
            $override=Join-Path ([IO.Path]::GetTempPath()) ("rivlea-"+[guid]::NewGuid()+".json")
            $win=@{certificateThumbprint=$CertificateThumbprint;digestAlgorithm='sha256';timestampUrl=$TimestampUrl.AbsoluteUri}
            [IO.File]::WriteAllText($override,(@{bundle=@{windows=$win}} | ConvertTo-Json -Depth 4))
            $opts+=@('--config',$override)
        }
        & node $cli @opts
        if($LASTEXITCODE){throw 'Build failed.'}
    }
    $app=Join-Path $target 'release\relay.exe'
    $nsis=Join-Path $target "release\bundle\nsis\Rivlea_$($version)_x64-setup.exe"
    $msi=Join-Path $target "release\bundle\msi\Rivlea_$($version)_x64_en-US.msi"
    if($CertificateThumbprint){
        foreach($path in $app,$nsis,$msi){
            $signature=Get-AuthenticodeSignature -LiteralPath $path
            if($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Thumbprint -ne $CertificateThumbprint -or !$signature.TimeStamperCertificate){
                throw 'Check Windows publisher and timestamp.'
            }
        }
    }else{
        & "$PSScriptRoot\verify-release.ps1" -Target $target
        Write-Warning 'Unsigned Windows candidate. Update signing is separate from Windows publisher verification.'
    }
    # Do not echo client values, even on mismatch.
    @'
const fs=require('node:fs'), env=process.env
const client=JSON.parse(fs.readFileSync(env.RIVLEA_DESKTOP_CLIENT,'utf8')).installed
const exe=fs.readFileSync(process.argv[2])
for(const value of [client?.client_id,client?.client_secret,env.RIVLEA_SUPPORT_EMAIL,...(env.RIVLEA_UPDATE_URL?[env.RIVLEA_UPDATE_URL]:[])]){
  if(!value || !exe.includes(Buffer.from(value))) throw new Error('Missing candidate configuration')
}
console.log('Verified built-in desktop client and support configuration.')
'@ | node - $app
    if($LASTEXITCODE){throw 'Candidate verification failed.'}
    & node $cli signer sign --private-key-path $key --app-version $version $nsis | Out-Null
    if($LASTEXITCODE){throw 'Update signing failed.'}
    & node scripts/verify-update.mjs $nsis
    if($LASTEXITCODE){throw 'Update verification failed.'}
    if($UpdateUrl){
        $artifact=[uri]::new($UpdateUrl,[IO.Path]::GetFileName($nsis))
        $platform=@{url=$artifact.AbsoluteUri;signature=(Get-Content -LiteralPath "$nsis.sig" -Raw).Trim()}
        $manifest=@{version=$version;platforms=@{'windows-x86_64'=$platform}}
        [IO.File]::WriteAllText((Join-Path $target 'release\bundle\feed.json'),($manifest | ConvertTo-Json -Depth 5))
    }
    "Prepared $nsis and $msi. No files published."
} finally {
    if($override -and (Test-Path -LiteralPath $override)){Remove-Item -LiteralPath $override}
    foreach($name in $names){[Environment]::SetEnvironmentVariable($name,$previous[$name])}
    Pop-Location
}
