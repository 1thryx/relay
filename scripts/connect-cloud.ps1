# Run interactively when you want to add or manage rclone connections.
$ErrorActionPreference='Stop'
$exe=Join-Path $env:LOCALAPPDATA 'app.relay.drive\tools\rclone.exe'
if(!(Test-Path -LiteralPath $exe -PathType Leaf)){
 $command=Get-Command rclone.exe -CommandType Application -ErrorAction SilentlyContinue
 if(!$command){throw 'Install the cloud tools pack first. See docs/DESKTOP.md.'}
 $exe=$command.Source
}
& $exe config
if($LASTEXITCODE){throw 'rclone configuration was not completed.'}
'In Rivlea, open Cloud Bridge and choose Find connections.'
