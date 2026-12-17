# Inspect unsigned Windows x64 bundles produced by this repository.
# Read-only. This catches packaging errors and does not validate a publisher.
[CmdletBinding()]
param([string]$Target = $env:CARGO_TARGET_DIR)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (!$Target) { $Target = Join-Path $root 'src-tauri\target' }
$release = Join-Path (Resolve-Path -LiteralPath $Target).Path 'release'
$config = Get-Content -Raw -LiteralPath (Join-Path $root 'src-tauri\tauri.conf.json') | ConvertFrom-Json
$version = $config.version
$product = $config.productName
$bin = Get-Item -LiteralPath (Join-Path $release 'relay.exe')
if ($bin.VersionInfo.ProductName -ne $product -or $bin.VersionInfo.ProductVersion -ne $version) {
    throw "Rebuild the release executable for $product $version."
}
$nsis = Join-Path $release "bundle\nsis\$($product)_$($version)_x64-setup.exe"
$msi = Join-Path $release "bundle\msi\$($product)_$($version)_x64_en-US.msi"
@'
const data = require('node:fs').readFileSync(process.argv[2])
const checksum = require('node:zlib').crc32(data.subarray(512, data.length-4))
require('node:assert/strict').equal(checksum,data.readUInt32LE(data.length-4))
'@ | node - $nsis
if ($LASTEXITCODE) { throw 'Invalid NSIS checksum or unsupported version of Node.' }

$installer = New-Object -ComObject WindowsInstaller.Installer
$db = $installer.OpenDatabase($msi, 0)
$view = $db.OpenView('SELECT Property, Value FROM Property')
$view.Execute()
$meta = @{}
try {
    while ($null -ne ($row = $view.Fetch())) { $meta[$row.StringData(1)] = $row.StringData(2) }
} finally { $view.Close() }
if ($meta.ProductName -ne $product -or $meta.ProductVersion -notin @($version, "$version.0")) {
    throw 'MSI name or version differs from the desktop app.'
}
$view = $db.OpenView('SELECT FileName, FileSize FROM File')
$view.Execute()
$sizes = @{}
try {
    while ($null -ne ($row = $view.Fetch())) {
        $sizes[$row.StringData(1).Split('|')[-1]] = $row.IntegerData(2)
    }
} finally { $view.Close() }
if ($sizes['relay.exe'] -ne $bin.Length) { throw 'Unexpected application size in MSI.' }
"Checked $product $version, NSIS checksum, MSI product information and executable size."
Get-FileHash -LiteralPath $nsis,$msi -Algorithm SHA256
