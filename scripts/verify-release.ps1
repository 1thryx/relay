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
$package = Get-Content -Raw -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json
$crate = Get-Content -Raw -LiteralPath (Join-Path $root 'src-tauri\Cargo.toml')
if ($config.identifier -ne 'app.relay.drive' -or $package.version -ne $version -or
    $crate -notmatch ('(?m)^version\s*=\s*"' + [regex]::Escape($version) + '"\s*$')) {
    throw 'Check the Windows identifier and versions in Tauri, Cargo and package.json.'
}
$bin = Get-Item -LiteralPath (Join-Path $release 'relay.exe')
if ($bin.VersionInfo.ProductName -ne $product -or $bin.VersionInfo.ProductVersion -ne $version) {
    throw "Rebuild the release executable for $product $version."
}
$nsis = Join-Path $release "bundle\nsis\$($product)_$($version)_x64-setup.exe"
$msi = Join-Path $release "bundle\msi\$($product)_$($version)_x64_en-US.msi"
@'
const data = require('node:fs').readFileSync(process.argv[2])
const app = require('node:fs').readFileSync(process.argv[3])
const assert = require('node:assert/strict')
const pe = app.readUInt32LE(60)
assert.equal(app.toString('ascii', 0, 2), 'MZ')
assert.equal(app.readUInt32LE(pe), 0x4550, 'Expected PE header')
assert.equal(app.readUInt16LE(pe+4), 0x8664, 'Expected x64 application')
assert.equal(app.readUInt16LE(pe+24+68), 2, 'Expected Windows graphical subsystem')
assert.equal(data.toString('ascii', 0, 2), 'MZ')
const checksum = require('node:zlib').crc32(data.subarray(512, data.length-4))
require('node:assert/strict').equal(checksum,data.readUInt32LE(data.length-4))
'@ | node - $nsis $bin.FullName
if ($LASTEXITCODE) { throw 'Invalid desktop executable, NSIS checksum or unsupported version of Node.' }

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
"Checked $product $version, x64 GUI header, NSIS checksum, MSI product information and executable size."
Get-FileHash -LiteralPath $nsis,$msi -Algorithm SHA256
