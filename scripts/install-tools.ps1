# Optional local pack for the Windows x64 desktop build.
[CmdletBinding()]
param([switch]$WithCloud,[switch]$WithSpeech,[switch]$WithAI,[switch]$OnlyExtras)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$profileDir=Join-Path $env:LOCALAPPDATA 'app.relay.drive'
$tools=Join-Path $profileDir 'tools'
$models=Join-Path $profileDir 'models'
$downloads=Join-Path $profileDir 'pack-downloads'
foreach($p in $tools,$models,$downloads){[void][IO.Directory]::CreateDirectory($p)}
function Save-RelayComponent([string]$uri,[string]$file,[string]$hash){
 if(!(Test-Path -LiteralPath $file) -or (Get-FileHash -LiteralPath $file).Hash -ne $hash){
  Invoke-WebRequest -Uri $uri -OutFile $file -TimeoutSec 600 -UseBasicParsing
 }
 if((Get-FileHash -LiteralPath $file).Hash -ne $hash){throw 'The downloaded component failed SHA-256 verification.'}
}
function Install-RelayBinaries([string]$archive,[string]$folder,[string]$pattern){
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 [void][IO.Directory]::CreateDirectory($folder)
 $zip=[IO.Compression.ZipFile]::OpenRead($archive)
 try{
  foreach($entry in $zip.Entries){
   if($entry.Name -match $pattern){
    [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,(Join-Path $folder $entry.Name),$true)
   }
  }
 }finally{$zip.Dispose()}
}
if(!$OnlyExtras){
 if(!(Get-Command uv -ErrorAction SilentlyContinue)){throw 'Install uv first, then reopen PowerShell.'}
 $python=Join-Path $tools 'Scripts\python.exe'
 if(!(Test-Path -LiteralPath $python)){uv venv --python 3.12 --allow-existing $tools;if($LASTEXITCODE){throw 'Could not prepare Python 3.12'}}
 uv pip install --python $python -r (Join-Path $PSScriptRoot 'tools-requirements.txt')
 if($LASTEXITCODE){throw 'Local dependencies could not be installed.'}
 Save-RelayComponent 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx' (Join-Path $models 'u2netp.onnx') '309C8469258DDA742793DCE0EBEA8E6DD393174F89934733ECC8B14C76F4DDD8'
}
if($WithCloud){
 $file=Join-Path $downloads 'rclone-1.76.1.zip'
 Save-RelayComponent 'https://github.com/rclone/rclone/releases/download/v1.76.1/rclone-v1.76.1-windows-amd64.zip' $file 'dd427474e0cdb8bf1461c742340c893f153ec7bede92e5c1c80659248ec1dfa8'
 Install-RelayBinaries $file $tools '^rclone\.exe$'
}
if($WithSpeech){
 $file=Join-Path $downloads 'whisper-b5907.zip'
 Save-RelayComponent 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip' $file 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b'
 Install-RelayBinaries $file (Join-Path $tools 'whisper') '^(whisper-cli\.exe|[\w.-]+\.dll)$'
 Save-RelayComponent 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin' (Join-Path $models 'ggml-base.bin') '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe'
}
if($WithAI){
 $clip='https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523'
 $mini='https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9'
 Save-RelayComponent "$mini/tokenizer.json" (Join-Path $models 'minilm.json') 'DA0E79933B9ED51798A3AE27893D3C5FA4A201126CEF75586296DF9B4D2C62A0'
 Save-RelayComponent "$clip/tokenizer.json" (Join-Path $models 'clip.json') 'F7F3B7AF117D467B58374797691A6438D3E6B9E9CEF800DFD5DCED7F697A90CD'
 Save-RelayComponent "$mini/onnx/model_quantized.onnx" (Join-Path $models 'minilm.onnx') 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1'
 Save-RelayComponent "$clip/onnx/text_model_quantized.onnx" (Join-Path $models 'clip-text.onnx') '73baab855d406190da9faa498cfedf65f15cf309f4cc7385b7b032e6d08e5c3a'
 Save-RelayComponent "$clip/onnx/vision_model_quantized.onnx" (Join-Path $models 'clip-vision.onnx') '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299'
}
'Rivlea local components are ready.'
