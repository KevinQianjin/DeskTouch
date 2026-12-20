param([switch]$Verify)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$wpf=Join-Path (Split-Path $compiler -Parent) 'WPF'
$switches=@('/nologo','/optimize+','/target:winexe','/platform:x64','/codepage:65001',
    '/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',
    '/reference:System.Net.Http.dll','/reference:System.Web.Extensions.dll',
    "/reference:$wpf\UIAutomationClient.dll","/reference:$wpf\UIAutomationTypes.dll","/reference:$wpf\WindowsBase.dll",
    "/reference:$root\Microsoft.Web.WebView2.Core.dll","/reference:$root\Microsoft.Web.WebView2.WinForms.dll",
    "/out:$root\DeskTouch.exe")
if(Test-Path -LiteralPath "$PSScriptRoot\DeskTouch.ico"){ $switches+="/win32icon:$PSScriptRoot\DeskTouch.ico" }
if($Verify){ $switches+='/define:VERIFY'; $switches+="$PSScriptRoot\HostChecks.cs" }
& $compiler @switches "$PSScriptRoot\DeskTouch.cs" "$PSScriptRoot\HostServices.cs" "$PSScriptRoot\LandingReview.cs" "$PSScriptRoot\Output.cs" "$PSScriptRoot\ImeTrial.cs"
if($LASTEXITCODE -ne 0){throw 'DeskTouch build failed'}
