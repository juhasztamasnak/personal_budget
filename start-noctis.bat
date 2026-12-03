@echo off
setlocal
cd /d "%~dp0" || exit /b 1

py -3 -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>&1
if not errorlevel 1 (
    py -3 server.py serve --open-browser
    goto finish
)

python -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>&1
if not errorlevel 1 (
    python server.py serve --open-browser
    goto finish
)

powershell.exe -NoProfile -Command "$runtime = Get-ChildItem 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime*/dependencies/python/python.exe' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if (-not $runtime) { Write-Host 'Install Python 3.10 or newer, then run this file again.'; exit 1 }; & $runtime.FullName server.py serve --open-browser; exit $LASTEXITCODE"

:finish
if errorlevel 1 (
    pause
    exit /b 1
)
