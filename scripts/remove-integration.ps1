[CmdletBinding(SupportsShouldProcess)]
param()
$root = [Microsoft.Win32.Registry]::CurrentUser
foreach ($item in @('*', 'Directory')) {
    $path = "Software\Classes\$item\shell\RelayUpload"
    $key = $root.OpenSubKey("$path\command")
    if ($null -eq $key) { continue }
    try { $command = [string]$key.GetValue('') } finally { $key.Dispose() }
    if ($command -match '^"[^"]+\\relay\.exe" --share "%1"$' -and $PSCmdlet.ShouldProcess($path, 'Remove Rivlea Explorer command')) {
        $root.DeleteSubKeyTree($path, $false)
    }
}
$run = $root.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Run', $true)
if ($null -ne $run) {
    try {
        $command = [string]$run.GetValue('RelayDrive')
        if ($command -match '^"[^"]+\\relay\.exe" --background$' -and $PSCmdlet.ShouldProcess('RelayDrive', 'Remove Rivlea startup value')) {
            $run.DeleteValue('RelayDrive', $false)
        }
    } finally { $run.Dispose() }
}
