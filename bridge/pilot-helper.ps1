# pilot-helper.cs dosyasini derleyip calistirir. pilot.mjs baslatir.
$ErrorActionPreference = 'Stop'
$source = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'pilot-helper.cs'), [Text.Encoding]::UTF8)
Add-Type -TypeDefinition $source -ReferencedAssemblies System.Windows.Forms, System.Drawing, System.Web.Extensions, UIAutomationClient, UIAutomationTypes, WindowsBase
[CadorPilot.Program]::Main()
