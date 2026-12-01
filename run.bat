@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ==================================================
echo   ESP32 AI 指揮官 (GPT-6.2-Sol) 啟動中...
echo ==================================================

set "PY_CMD="
if exist "..\maker-esp32\.venv\Scripts\python.exe" (
    set "PY_CMD=..\maker-esp32\.venv\Scripts\python.exe"
) else if exist "..\fps-game\.venv\Scripts\python.exe" (
    set "PY_CMD=..\fps-game\.venv\Scripts\python.exe"
) else (
    where python >nul 2>nul
    if %errorlevel%==0 (
        set "PY_CMD=python"
    ) else (
        where py >nul 2>nul
        if %errorlevel%==0 (
            set "PY_CMD=py -3"
        )
    )
)

if "%PY_CMD%"=="" (
    echo [錯誤] 找不到 Python 3，請先安裝 Python 或建立虛擬環境。
    pause
    exit /b 1
)

echo 使用 Python：%PY_CMD%
if "%~1"=="--check" (
    %PY_CMD% server.py --help >nul
    exit /b %errorlevel%
)
echo 伺服器啟動後會自動開啟瀏覽器，按 Ctrl+C 可停止伺服器。
echo.
%PY_CMD% server.py --open
set "EC=%errorlevel%"
if not "%EC%"=="0" (
    echo.
    echo [提示] 伺服器已停止或發生錯誤，結束代碼：%EC%
    pause
)
exit /b %EC%
