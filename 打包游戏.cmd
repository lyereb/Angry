@echo off
setlocal
cd /d "%~dp0"
call npm run build
if errorlevel 1 exit /b 1
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; [void](New-Item -ItemType Directory -Path 'release' -Force); Compress-Archive -Path 'dist\*' -DestinationPath 'release\Angry-solo.zip' -Force"
if errorlevel 1 exit /b 1
echo release\Angry-solo.zip
if /i not "%~1"=="--no-pause" pause
