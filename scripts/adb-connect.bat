@echo off
chcp 65001 >nul
set PORT=%1
if "%PORT%"=="" set PORT=3780
echo 正在检查 USB 连接的小爱 LX04 (ADB)...
adb devices
echo 建立反向代理 tcp:%PORT% -^> tcp:%PORT%...
adb reverse tcp:%PORT% tcp:%PORT%
echo 完成！现在可以在 LX04 的浏览器 / Fully Kiosk 中打开：
echo   http://127.0.0.1:%PORT%/
pause
