$ErrorActionPreference = 'Stop'
$Root = Join-Path $PSScriptRoot '..\dist'
$Vault = Join-Path $Root ('test-vault-' + [guid]::NewGuid().ToString('N'))
$Plugin = Join-Path $Vault '.obsidian\plugins\daylight-home'
$Installer = Join-Path $Root 'Install-Windows.cmd'
New-Item -Path (Join-Path $Vault '.obsidian') -ItemType Directory | Out-Null
& $Installer $Vault
if ($LASTEXITCODE -ne 0) { throw 'Installation failed' }
foreach ($File in 'manifest.json', 'styles.css', 'main.js') {
  if ((Get-FileHash (Join-Path $Plugin $File)).Hash -ne (Get-FileHash (Join-Path $Root "daylight-home\$File")).Hash) { throw "File mismatch $File" }
}
Set-Content -LiteralPath (Join-Path $Plugin 'data.json') -Value '{"sentinel":true}'
$Before = (Get-FileHash (Join-Path $Plugin 'data.json')).Hash
& $Installer $Vault
if ($LASTEXITCODE -ne 0 -or (Get-FileHash (Join-Path $Plugin 'data.json')).Hash -ne $Before) { throw 'Data changed on second installation' }
Write-Output 'Installation verified. Existing plugin and data preserved.'
