@echo off
title MiniMax H3 Turbo Studio [SwarmUI]

:: Set base project directory
set "PROJECT_ROOT=%~dp0"
if "%PROJECT_ROOT:~-1%"=="\" set "PROJECT_ROOT=%PROJECT_ROOT:~0,-1%"

:: Check if SwarmUI is already running on port 7801 (Single Instance)
netstat -ano | findstr 127.0.0.1:7801 | findstr LISTENING >nul 2>&1
if not errorlevel 1 (
    echo.
    echo ======================================================================
    echo   SwarmUI is ALREADY RUNNING at http://localhost:7801!
    echo   Opening browser and bringing up interface...
    echo ======================================================================
    echo.
    start http://localhost:7801
    exit /b 0
)

:: Force all caches, temporary files and downloads strictly into project folder
set "FREEVIDEO_HOME=%PROJECT_ROOT%"
set "FREEVIDEO_BOOTSTRAP_ROOT=%PROJECT_ROOT%\.freevideo\bootstrap"
set "FREEVIDEO_OUTPUT=%PROJECT_ROOT%\output"
set "HF_HOME=%PROJECT_ROOT%\cache\huggingface"
set "HUGGINGFACE_HUB_CACHE=%PROJECT_ROOT%\cache\huggingface\hub"
set "TORCH_HOME=%PROJECT_ROOT%\cache\torch"
set "TRITON_CACHE_DIR=%PROJECT_ROOT%\cache\triton"
set "MODELSCOPE_CACHE=%PROJECT_ROOT%\cache\modelscope"
set "PIP_CACHE_DIR=%PROJECT_ROOT%\cache\pip"
set "UV_CACHE_DIR=%PROJECT_ROOT%\cache\uv"
set "TEMP=%PROJECT_ROOT%\tmp"
set "TMP=%PROJECT_ROOT%\tmp"
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"

:: Ensure local cache and tmp folders exist
if not exist "%PROJECT_ROOT%\tmp" mkdir "%PROJECT_ROOT%\tmp"
if not exist "%PROJECT_ROOT%\cache" mkdir "%PROJECT_ROOT%\cache"
if not exist "%PROJECT_ROOT%\output" mkdir "%PROJECT_ROOT%\output"

:: Auto-clean safe caches on startup (vdn-online-lora-*, ComfyUI\input\freevideo, tmp, etc.)
if exist "%PROJECT_ROOT%\scripts\clean_cache.ps1" (
    chcp 65001 >nul
    pushd "%PROJECT_ROOT%"
    powershell -NoProfile -ExecutionPolicy Bypass -File "%PROJECT_ROOT%\scripts\clean_cache.ps1" -Startup
    popd
)

:: Add dotnet to PATH
set "PATH=C:\Program Files\dotnet;%PATH%"

echo ======================================================================
echo   MiniMax H3 Turbo Studio (FreeVideo + SwarmUI)
echo ======================================================================
echo   Project Root   : %PROJECT_ROOT%
echo   Isolated Cache : %PROJECT_ROOT%\cache
echo   Temp Directory : %PROJECT_ROOT%\tmp
echo   Web Interface  : http://localhost:7801
echo ======================================================================
echo.

:: Launch browser quietly in background with pythonw (zero console window) once ComfyUI is up
if exist "%PROJECT_ROOT%\envs\unified\Scripts\pythonw.exe" (
    start "" "%PROJECT_ROOT%\envs\unified\Scripts\pythonw.exe" "%PROJECT_ROOT%\tools\wait_comfy.py"
) else (
    start http://localhost:7801
)

cd /d "%PROJECT_ROOT%\SwarmUI"
call launch-windows.bat --launch_mode none %*

if %ERRORLEVEL% neq 0 (
    echo.
    echo [ERROR] SwarmUI stopped with exit code %ERRORLEVEL%
    pause
)
