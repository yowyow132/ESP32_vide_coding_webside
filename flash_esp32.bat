@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ==================================================
echo   燒錄 ai_controller.py 到 EZ Start Kit+ (ESP32)
echo ==================================================
echo 注意：這會覆蓋目前 ESP32 上的 main.py。
echo 若你的 ESP32 目前正在使用 fps_gun.py 玩遊戲，請確認後再繼續。
echo 若同時開著網頁或 Thonny 佔用 COM 埠，請先關閉或中斷連線。
echo.
if not "%~1"=="--check" pause

set "MP_CMD="
if exist "..\maker-esp32\.venv\Scripts\mpremote.exe" (
    set "MP_CMD=..\maker-esp32\.venv\Scripts\mpremote.exe"
) else if exist "..\fps-game\esp32-firmware\.venv\Scripts\mpremote.exe" (
    set "MP_CMD=..\fps-game\esp32-firmware\.venv\Scripts\mpremote.exe"
)

if not "%MP_CMD%"=="" (
    if "%~1"=="--check" (
        echo 找到燒錄工具：%MP_CMD%
        exit /b 0
    )
    echo 正在透過 %MP_CMD% 上傳 ai_controller.py 為 :main.py ...
    "%MP_CMD%" cp esp32-firmware/ai_controller.py :main.py
    if errorlevel 1 goto :fail
    "%MP_CMD%" reset
    if errorlevel 1 goto :fail
    goto :ok
)

where uv >nul 2>nul
if %errorlevel%==0 (
    if exist "..\maker-esp32\pyproject.toml" (
        echo 正在透過 uv run mpremote 上傳 ai_controller.py 為 :main.py ...
        uv run --project ..\maker-esp32 mpremote cp esp32-firmware/ai_controller.py :main.py
        if errorlevel 1 goto :fail
        uv run --project ..\maker-esp32 mpremote reset
        if errorlevel 1 goto :fail
        goto :ok
    )
)

echo [錯誤] 找不到 mpremote.exe，請確認 ..\maker-esp32\.venv 已建立。
pause
exit /b 1

:ok
echo.
echo [完成] 已成功燒錄 ai_controller.py 並重啟 ESP32！
echo 請打開 run.bat，在網頁點「連接 ESP32 (USB)」即可開始對話控制。
pause
exit /b 0

:fail
echo.
echo [失敗] 燒錄失敗，請檢查 USB 連接線或是否被其他軟體佔用 COM 埠。
pause
exit /b 1
