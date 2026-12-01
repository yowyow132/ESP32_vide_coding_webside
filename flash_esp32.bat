@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ==================================================
echo   燒錄 ai_controller.py 到 EZ Start Kit+ (ESP32)
echo ==================================================
echo 提示：現在在網頁上方直接點「一鍵燒錄 AI 韌體」就能燒錄，通常不用開這支檔案。
echo 若同時開著網頁或 Thonny 佔用 COM 埠，請先關閉或中斷連線。
echo.

if "%~1"=="--check" goto :find_mp
pause

:find_mp
set "MP_EXE="
if exist "..\maker-esp32\.venv\Scripts\mpremote.exe" set "MP_EXE=..\maker-esp32\.venv\Scripts\mpremote.exe"
if "%MP_EXE%"=="" if exist "..\fps-game\esp32-firmware\.venv\Scripts\mpremote.exe" set "MP_EXE=..\fps-game\esp32-firmware\.venv\Scripts\mpremote.exe"
if "%MP_EXE%"=="" if exist ".venv\Scripts\mpremote.exe" set "MP_EXE=.venv\Scripts\mpremote.exe"
if not "%MP_EXE%"=="" goto :got_mp

where mpremote >nul 2>nul
if %errorlevel%==0 (
    set "MP_EXE=mpremote"
    goto :got_mp
)

where uv >nul 2>nul
if %errorlevel%==0 if exist "..\maker-esp32\pyproject.toml" (
    if "%~1"=="--check" (
        echo 找到燒錄工具：uv run mpremote
        exit /b 0
    )
    echo 正在透過 uv run mpremote 上傳 ai_controller.py 為 :main.py ...
    uv run --project ..\maker-esp32 mpremote cp esp32-firmware/ai_controller.py :main.py
    if errorlevel 1 goto :fail
    uv run --project ..\maker-esp32 mpremote reset
    if errorlevel 1 goto :fail
    goto :ok
)

:setup_local_venv
set "PY_CMD="
where python >nul 2>nul
if %errorlevel%==0 set "PY_CMD=python"
if "%PY_CMD%"=="" (
    where py >nul 2>nul
    if %errorlevel%==0 set "PY_CMD=py -3"
)
if "%PY_CMD%"=="" goto :no_tools

if "%~1"=="--check" (
    echo 找到 Python，可自動建立 mpremote 環境
    exit /b 0
)

echo 找不到現成的 mpremote，正在自動建立本機 .venv 並安裝 mpremote...
%PY_CMD% -m venv .venv
if errorlevel 1 goto :fail
".venv\Scripts\python.exe" -m pip install -q mpremote pyserial
if errorlevel 1 goto :fail
set "MP_EXE=.venv\Scripts\mpremote.exe"

:got_mp
if "%~1"=="--check" (
    echo 找到燒錄工具：%MP_EXE%
    exit /b 0
)
echo 正在透過 %MP_EXE% 上傳 ai_controller.py 為 :main.py ...
"%MP_EXE%" cp esp32-firmware/ai_controller.py :main.py
if errorlevel 1 goto :fail
"%MP_EXE%" reset
if errorlevel 1 goto :fail
goto :ok

:no_tools
echo [錯誤] 找不到 mpremote 與 Python，請先安裝 Python 3 或直接用網頁的「一鍵燒錄 AI 韌體」。
pause
exit /b 1

:ok
echo.
echo [完成] 已成功燒錄 ai_controller.py 並重啟 ESP32！
echo 請打開 run.bat 或 GitHub Pages 網頁，點「連接 ESP32 (USB)」即可開始對話控制。
pause
exit /b 0

:fail
echo.
echo [失敗] 燒錄失敗，請檢查 USB 連接線或是否被其他軟體佔用 COM 埠。
pause
exit /b 1
