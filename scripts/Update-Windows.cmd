@echo off
setlocal EnableExtensions DisableDelayedExpansion
if "%~1"=="" (
  echo Close Obsidian, then drag the vault folder onto Update-Windows.cmd.
  pause
  exit /b 1
)
set "SRC=%~dp0daylight-home"
set "DEST=%~f1\.obsidian\plugins\daylight-home"
set "BACKUP=%~dp0Daylight-backup-%RANDOM%-%RANDOM%"
for %%F in (manifest.json main.js styles.css) do (
  if not exist "%SRC%\%%F" goto :fail
  if not exist "%DEST%\%%F" goto :fail
)
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $old=Get-Content -LiteralPath (Join-Path $env:DEST 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json; $new=Get-Content -LiteralPath (Join-Path $env:SRC 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json; if ($old.id -cne 'daylight-home' -or $new.id -cne $old.id -or [version]$old.version -gt [version]$new.version) {exit 1}"
if errorlevel 1 goto :fail
mkdir "%BACKUP%" || goto :fail
for %%F in (main.js styles.css manifest.json) do (
  copy /b /y "%DEST%\%%F" "%BACKUP%\%%F" >nul || goto :fail
  fc /b "%DEST%\%%F" "%BACKUP%\%%F" >nul || goto :fail
)
echo Backup saved in "%BACKUP%".
for %%F in (main.js styles.css manifest.json) do (
  copy /b /y "%SRC%\%%F" "%DEST%\%%F" >nul || goto :restore
  fc /b "%SRC%\%%F" "%DEST%\%%F" >nul || goto :restore
)
echo Updated Daylight. Your data.json was left untouched. Reopen Obsidian.
exit /b 0
:restore
echo Update failed. Restoring original files.
for %%F in (main.js styles.css manifest.json) do (
  copy /b /y "%BACKUP%\%%F" "%DEST%\%%F" >nul
  fc /b "%DEST%\%%F" "%BACKUP%\%%F" >nul || echo Restore %%F manually from the backup.
)
exit /b 1
:fail
echo No plugin files changed. Check your vault, versions and permissions.
exit /b 1
