# Read-only version comparison. Applies no update, runs no downloaded code.
[CmdletBinding()]
param(
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_][A-Za-z0-9_.-]*$')]
    [string]$Repository,
    [string]$Executable
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Read-RivleaVersion([string]$Raw) {
    if ($Raw -notmatch '^\d{1,5}\.\d{1,5}\.\d{1,5}(\.0)?$') { throw 'Expected a numeric desktop release version.' }
    return ([version]$Raw).ToString(3)
}

if (!$Executable) {
    $locations = @(
        "$env:LOCALAPPDATA\Relay\relay.exe",
        "$env:LOCALAPPDATA\Rivlea\relay.exe",
        "$env:ProgramFiles\Rivlea\relay.exe"
    )
    $candidates = @($locations | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })
    if ($candidates.Count -ne 1) { throw 'Supply -Executable with the full path to your installed relay.exe.' }
    $Executable = $candidates[0]
}
$installedFile = Get-Item -LiteralPath $Executable
if ($installedFile.PSIsContainer -or $installedFile.VersionInfo.ProductName -notin @('Rivlea','Relay')) {
    throw 'The selected file has no Rivlea or Relay application metadata.'
}
$installed = Read-RivleaVersion $installedFile.VersionInfo.ProductVersion

function Read-PrivateGitHub([string]$Endpoint) {
    $response = gh api --hostname github.com --method GET $Endpoint
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read the private repository. Check GitHub CLI access.' }
    return ($response -join [Environment]::NewLine) | ConvertFrom-Json
}

$commit = ''
if ($Repository) {
    $repo = Read-PrivateGitHub "repos/$Repository"
    if ($repo.full_name -ne $Repository -or $repo.private -ne $true -or $repo.visibility -ne 'private') {
        throw 'Expected the specified private GitHub repository.'
    }
    $head = Read-PrivateGitHub "repos/$Repository/commits/main"
    $commit = $head.sha
    if ($commit -notmatch '^[0-9a-f]{40}$') { throw 'Invalid commit identifier.' }
    $file = Read-PrivateGitHub "repos/$Repository/contents/src-tauri/tauri.conf.json?ref=$commit"
    if ($file.encoding -ne 'base64' -or $file.type -ne 'file' -or $file.size -gt 65536) {
        throw 'Unexpected application metadata on GitHub.'
    }
    $json = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($file.content))
    $source = "https://github.com/$Repository/tree/$commit"
} else {
    $source = Join-Path (Split-Path -Parent $PSScriptRoot) 'src-tauri\tauri.conf.json'
    $json = Get-Content -LiteralPath $source -Raw -Encoding UTF8
}
$config = $json | ConvertFrom-Json
if ($config.identifier -ne 'app.relay.drive' -or $config.productName -notin @('Rivlea','Relay')) {
    throw 'The source is for a different application.'
}
$available = Read-RivleaVersion $config.version
$result = if ([version]$available -gt [version]$installed) { 'Newer source available' }
    elseif ([version]$available -lt [version]$installed) { 'Installed version is newer' }
    else { 'Version numbers match' }
[pscustomobject]@{
    Status = $result
    Installed = $installed
    Available = $available
    Source = $source
    Commit = $commit
}
