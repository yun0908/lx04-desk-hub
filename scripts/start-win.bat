@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo 启动 LX04 Desk Hub...
start "" "http://127.0.0.1:3780/settings"
node server\index.js
pause
