# Rebuild packaged assets. Install the pinned packages in src\ui first.
# No installs or web requests are performed by this script.
[CmdletBinding()]
param([switch]$SkipUi,[switch]$SkipTests)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$ui=Join-Path $PSScriptRoot 'ui'
if(-not $SkipUi) {
    Push-Location -LiteralPath $ui
    try {
        $cli=Join-Path $ui 'node_modules\.bin\tailwindcss.cmd'
        if(-not (Test-Path -LiteralPath $cli -PathType Leaf)) {
            throw 'Install the UI dependencies in src\ui with pnpm install --frozen-lockfile first.'
        }
        & node.exe '.\build.mjs'
        if($LASTEXITCODE -ne 0){throw 'DeskTouch JavaScript build failed'}
        & $cli -i studio.css -o dist/style.css --minify
        if($LASTEXITCODE -ne 0){throw 'DeskTouch CSS build failed'}
        foreach($asset in @('dist\desk.js','dist\style.css','index.html','measure.css')) {
            Copy-Item -LiteralPath (Join-Path $ui $asset) -Destination (Join-Path $root 'app') -Force
        }
    } finally { Pop-Location }
}
& (Join-Path $PSScriptRoot 'build.ps1')
if(-not $SkipTests) {
    Push-Location -LiteralPath $PSScriptRoot
    try {
        $suite=Get-ChildItem -File -Filter '*.test.cjs' | Sort-Object Name | Select-Object -ExpandProperty FullName
        & node.exe --test --test-reporter=spec @suite
        if($LASTEXITCODE -ne 0){throw 'DeskTouch local tests failed'}
    } finally { Pop-Location }
}
Write-Output ((Get-Item -LiteralPath (Join-Path $root 'DeskTouch.exe')).VersionInfo.FileVersion)
