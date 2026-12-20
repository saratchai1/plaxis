[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('local','input','output','compare')][string]$Action,
    [Parameter(Mandatory)][string]$Destination,
    [string]$Python = "python",
    [string]$Fixture = "$PSScriptRoot\strip.json",
    [string]$Source,
    [string]$Version,
    [int]$Port,
    [switch]$EmptyInput
)
$ErrorActionPreference = "Stop"
$Arguments = @("$PSScriptRoot\strip.py", $Action, $Destination, "--fixture", $Fixture)
if ($Source) { $Arguments += @("--source",$Source) }
if ($Port) { $Arguments += @("--port",$Port) }
if ($Version) { $Arguments += @("--version",$Version) }
if ($EmptyInput) { $Arguments += "--empty-input" }
& $Python @Arguments
if ($LASTEXITCODE -ne 0) { throw "Workstation adapter failed" }
