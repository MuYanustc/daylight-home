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

$Updater = Join-Path $Root 'Update-Windows.cmd'
$Manifest = Join-Path $Plugin 'manifest.json'
Set-Content -LiteralPath $Manifest -Value '{"id":"other","version":"0.1.1"}'
& $Updater $Vault
if ($LASTEXITCODE -eq 0) { throw 'Unrelated plugin updated' }
Set-Content -LiteralPath $Manifest -Value '{"id":"daylight-home","version":"0.1.1"}'
Set-Content -LiteralPath (Join-Path $Plugin 'main.js') -Value 'older version'
$Old = (Get-FileHash (Join-Path $Plugin 'main.js')).Hash
& $Updater $Vault
if ($LASTEXITCODE -ne 0) { throw 'Update failed' }
foreach ($File in 'manifest.json', 'styles.css', 'main.js') {
  if ((Get-FileHash (Join-Path $Plugin $File)).Hash -ne (Get-FileHash (Join-Path $Root "daylight-home\$File")).Hash) { throw "Update mismatch $File" }
}
if ((Get-FileHash (Join-Path $Plugin 'data.json')).Hash -ne $Before) { throw 'User data changed' }
$Backups=Get-ChildItem $Root -Directory -Filter 'Daylight-backup-*'
if (-not ($Backups | Where-Object { (Get-FileHash (Join-Path $_.FullName 'main.js')).Hash -eq $Old })) { throw 'No matching backup' }
Write-Output 'Verified upgrade, backup, wrong plugin rejection and data preservation.'
