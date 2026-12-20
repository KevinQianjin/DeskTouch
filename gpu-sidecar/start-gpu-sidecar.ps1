# Compatibility entry. DeskTouch 3.0 owns its child process and its two
# private pipes. This command is only a local static-image diagnostic.
param([ValidateSet('gpu','depth','d405','mesh')][string]$Mode='gpu',[string]$Python)
$ErrorActionPreference='Stop'
$base=Split-Path -Parent $PSScriptRoot
$choices=@($Python,$env:DESKTOUCH_GPU_PYTHON,(Join-Path $base 'gpu-venv\Scripts\python.exe'))
$parent=Split-Path -Parent $base
if((Split-Path $parent -Leaf) -eq 'outputs' -and (Test-Path -LiteralPath (Join-Path $parent '..\work\desk300') -PathType Container)){
    $choices+=(Join-Path $parent '..\work\gpu-venv\Scripts\python.exe')
}
$py=$choices|Where-Object {$_ -and (Test-Path -LiteralPath $_ -PathType Leaf)}|Select-Object -First 1
if(-not $py){throw 'No local GPU Python. See GPU.md. CPU mode needs no Python.'}
& $py -I -B -u (Join-Path $PSScriptRoot 'check_models.py') --mode $Mode
if($LASTEXITCODE){throw 'GPU diagnostic failed. DeskTouch can still run in CPU mode.'}
