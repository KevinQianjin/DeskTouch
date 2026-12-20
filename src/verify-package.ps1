# Read-only local verification for the unpacked distribution.
$ErrorActionPreference='Stop'
$root=[System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot)).TrimEnd('\')+'\'
$manifest=Join-Path $root 'CHECKSUMS.sha256'
$checked=0
$seen=@{}
foreach($record in [System.IO.File]::ReadAllLines($manifest,[System.Text.Encoding]::UTF8)){
    if($record -cnotmatch '^([0-9a-f]{64})  ([^:\\]+)$'){throw 'Malformed checksum list.'}
    $digest=$Matches[1]
    $name=$Matches[2]
    $path=[System.IO.Path]::GetFullPath((Join-Path $root $name))
    if(-not $path.StartsWith($root,[System.StringComparison]::OrdinalIgnoreCase) -or $seen.ContainsKey($path)){
        throw 'Invalid or repeated filename.'
    }
    $seen[$path]=$true
    if((Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash -ne $digest){throw "Mismatch in $name"}
    $checked++
}
if(-not $seen.ContainsKey((Join-Path $root 'DeskTouch.exe'))){throw 'Application checksum missing.'}
Write-Output "Verified $checked files against CHECKSUMS.sha256."
