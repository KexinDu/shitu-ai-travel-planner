
@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo 正在启动拾途工作台。默认地址 http://127.0.0.1:4174/
call npm start

pause
