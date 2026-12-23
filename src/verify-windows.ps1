param([switch]$Gpu,[switch]$Pressure,[string]$GpuPython,[string]$TestRoot=$env:TEMP)
$ErrorActionPreference='Stop'
$source=Split-Path -Parent $PSScriptRoot
$path=Join-Path (Resolve-Path -LiteralPath $TestRoot).Path ("DeskTouch-verify-"+[Guid]::NewGuid().ToString('N').Substring(0,10))
$null=New-Item -ItemType Directory -Path $path
$src=Join-Path $path 'src'
$null=New-Item -ItemType Directory -Path $src
Write-Output $path
foreach($file in @('DeskTouch.cs','HostServices.cs','LandingReview.cs','HostChecks.cs','Output.cs','ImeTrial.cs','DeskTouch.ico','build.ps1')){
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $src
}
Get-ChildItem -LiteralPath $source -File -Filter '*.dll' | Copy-Item -Destination $path
Copy-Item -LiteralPath (Join-Path $source 'app') -Destination $path -Recurse
$mode=''
$testPressure='0'
if($Pressure){
    if(-not $Gpu){throw 'Use -Pressure together with -Gpu'}
    $testPressure='1'
}
if($Gpu){
    Copy-Item -LiteralPath (Join-Path $source 'gpu-sidecar') -Destination $path -Recurse
    $mode='gpu,depth,d405'
    if(-not $GpuPython){$GpuPython=Join-Path $source 'gpu-venv\Scripts\python.exe'}
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'verify-host.js') -Destination (Join-Path $path 'app')
$index=Join-Path $path 'app\index.html'
$page=[IO.File]::ReadAllText($index)
[IO.File]::WriteAllText($index,$page.Replace('<title>',('<script src="verify-host.js" data-gpu="'+$mode+'" data-pressure="'+$testPressure+'"></script><title>')))
$backup=Join-Path $path 'saved-v300.json'
$legacy='{"v":300,"settings":{"guard":5},"offsets":{}}'
[IO.File]::WriteAllText($backup,$legacy)
[IO.File]::WriteAllText((Join-Path $path 'saved-v410.json'),'{"v":410,"settings":{"guard":9},"offsets":{}}')
$fixture=Join-Path $path 'saved-v400.json'
$old='{"v":400,"settings":{"guard":7},"offsets":{}}'
[IO.File]::WriteAllText($fixture,$old)
& (Join-Path $src 'build.ps1') -Verify
$prev=$env:DESKTOUCH_GPU_PYTHON
try {
    if($Gpu){$env:DESKTOUCH_GPU_PYTHON=(Resolve-Path -LiteralPath $GpuPython).Path}
    $child=Start-Process -FilePath (Join-Path $path 'DeskTouch.exe') -WorkingDirectory $path -PassThru -WindowStyle Hidden
    if(-not $child.WaitForExit(94000)){throw 'Test time limit'}
}finally{
    $env:DESKTOUCH_GPU_PYTHON=$prev
}
$result=[IO.File]::ReadAllText((Join-Path $path 'verification.txt'))
Write-Output $result
if($result -notmatch 'done offline' -or $result -match 'error ' -or [IO.File]::ReadAllText($fixture) -ne $old -or [IO.File]::ReadAllText($backup) -ne $legacy){throw 'Native verification failed'}
