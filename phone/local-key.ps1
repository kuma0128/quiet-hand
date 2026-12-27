$ErrorActionPreference='Stop'
try {
 $path=Join-Path $env:LOCALAPPDATA 'QuietHand\Presage\developer.clixml'
 if(![Console]::IsOutputRedirected -or !(Test-Path -LiteralPath $path)) {exit 2}
 $auth=Import-Clixml -LiteralPath $path
 if($auth.UserName -cne 'Quiet Hand' -or $auth.Password.Length -lt 12 -or $auth.Password.Length -gt 512){exit 3}
 [Console]::Out.Write($auth.GetNetworkCredential().Password)
} catch {exit 4}
