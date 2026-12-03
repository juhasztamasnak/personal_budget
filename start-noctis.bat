@echo off
setlocal
cd /d "%~dp0"
py -3 -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>&1
if not errorlevel 1 (
    py -3 server.py serve
) else (
    python -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>&1
    if errorlevel 1 (
        echo Install Python 3.10 or newer, then run this file again.
        pause
        exit /b 1
    )
    python server.py serve
)
if errorlevel 1 (
    pause
    exit /b 1
)
