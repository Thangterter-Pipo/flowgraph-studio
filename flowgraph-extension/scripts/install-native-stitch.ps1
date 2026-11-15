$ErrorActionPreference = 'Stop'
$hostName = 'com.flowgraph.stitch'
$script = Join-Path $PSScriptRoot 'native_stitch_host.py'
$python = (Get-Command python.exe -ErrorAction Stop).Source
$dir = Join-Path $env:LOCALAPPDATA 'FlowGraph\NativeStitch'
New-Item -Force -ItemType Directory $dir | Out-Null
$launcher = Join-Path $dir 'launch.cmd'
@('@echo off', ('"{0}" "{1}"' -f $python,$script)) | Set-Content -Encoding ASCII $launcher
$manifest = Join-Path $dir 'manifest.json'
@{name=$hostName;description='FlowGraph local verified FFmpeg stitch';path=$launcher;type='stdio';allowed_origins=@('chrome-extension://doibgbebcgbecadimjcclbbhpaodijdp/')} | ConvertTo-Json | Set-Content -Encoding ASCII $manifest
$key="HKCU:\Software\Google\Chrome\NativeMessagingHosts\$hostName"
New-Item -Force $key | Out-Null
Set-Item -Path $key -Value $manifest
Write-Output "Native Stitch host registered: $hostName"
