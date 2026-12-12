@echo off
setlocal EnableExtensions DisableDelayedExpansion
if "%~1"=="" (
  echo Drag your Obsidian vault folder onto this script.
  pause
  exit /b 1
)
if not "%~1"=="" set "VAULT=%~f1"
set "SRC=%~dp0daylight-home"
set "DEST=%VAULT%\.obsidian\plugins\daylight-home"
if not exist "%VAULT%\.obsidian\" (
  echo Obsidian vault not found. Check the location or copy the plugin manually.
  goto :fail
)
for %%F in (manifest.json main.js styles.css) do if not exist "%SRC%\%%F" (
  echo Missing %%F. Extract the entire ZIP before running this installer.
  goto :fail
)
if exist "%DEST%\manifest.json" (
  echo Daylight is already installed. No files were changed.
  echo To update, back up the folder, then copy the three plugin files manually.
  goto :end
)
if exist "%DEST%\" (
  echo There is already a folder at "%DEST%". No files were changed.
  goto :fail
)
mkdir "%DEST%" || goto :fail
for %%F in (main.js styles.css manifest.json) do (
  copy /b "%SRC%\%%F" "%DEST%\%%F" >nul || goto :fail
  fc /b "%SRC%\%%F" "%DEST%\%%F" >nul || goto :fail
)
echo Installed Daylight in "%DEST%".
echo Restart Obsidian. Enable Daylight in Settings - Community plugins.
:end
if "%~1"=="" pause
exit /b 0
:fail
echo Installation could not finish. Check the destination folder and permissions.
if "%~1"=="" pause
exit /b 1
