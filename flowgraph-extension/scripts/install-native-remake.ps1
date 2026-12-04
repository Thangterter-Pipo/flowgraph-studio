$ErrorActionPreference = 'Stop'
$hostName = 'com.flowgraph.remake'
$script = Join-Path $PSScriptRoot 'native_remake_host.py'
$python = (Get-Command python.exe -ErrorAction Stop).Source
$ffmpeg = (Get-Command ffmpeg.exe -ErrorAction Stop).Source
$ffprobe = (Get-Command ffprobe.exe -ErrorAction Stop).Source
$node = (Get-Command node.exe -ErrorAction Stop).Source
$dir = Join-Path $env:LOCALAPPDATA 'FlowGraph\NativeRemake'
New-Item -Force -ItemType Directory $dir | Out-Null
$ytDir = Join-Path $dir 'yt-dlp'
New-Item -Force -ItemType Directory $ytDir | Out-Null
$ytDlp = Join-Path $ytDir 'yt-dlp.exe'
Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' -OutFile $ytDlp
& $ytDlp --version
$config = Join-Path $dir 'remake_config.json'
@{yt_dlp=$ytDlp;ffmpeg=$ffmpeg;ffprobe=$ffprobe;node=$node} | ConvertTo-Json | Set-Content -Encoding ASCII $config
$launcher = Join-Path $dir 'launch.cmd'
@('@echo off', ('"{0}" "{1}" "{2}"' -f $python,$script,$config)) | Set-Content -Encoding ASCII $launcher
$manifest = Join-Path $dir 'manifest.json'
@{name=$hostName;description='FlowGraph local YouTube shot breakdown host';path=$launcher;type='stdio';allowed_origins=@('chrome-extension://doibgbebcgbecadimjcclbbhpaodijdp/')} | ConvertTo-Json | Set-Content -Encoding ASCII $manifest
$key="HKCU:\Software\Google\Chrome\NativeMessagingHosts\$hostName"
New-Item -Force $key | Out-Null
Set-Item -Path $key -Value $manifest
Write-Output "Native Remake host registered: $hostName"
