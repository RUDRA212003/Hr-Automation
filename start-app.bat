@echo off
setlocal
title HR Email Automation Launcher

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

echo ============================================
echo   Starting Smart HR Email Automation...
echo ============================================

REM Free ports 8000 and 5173 if previous instances are still running
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":8000 " ^| findstr "LISTENING"') do (
    taskkill /F /PID %%a >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":5173 " ^| findstr "LISTENING"') do (
    taskkill /F /PID %%a >nul 2>&1
)

REM Ensure backend\.env exists
if not exist "%ROOT_DIR%\backend\.env" (
    if exist "%ROOT_DIR%\backend\.env.example" (
        copy "%ROOT_DIR%\backend\.env.example" "%ROOT_DIR%\backend\.env" >nul
        echo Created backend\.env from .env.example. Add your Gmail credentials in backend\.env or Settings.
    )
)

REM Choose Python from venv if present, else system python
set "PYTHON_EXE=python"
if exist "%ROOT_DIR%\backend\.venv\Scripts\python.exe" (
    set "PYTHON_EXE=%ROOT_DIR%\backend\.venv\Scripts\python.exe"
)

REM Install frontend dependencies if missing
if not exist "%ROOT_DIR%\frontend\node_modules" (
    echo Installing frontend dependencies...
    pushd "%ROOT_DIR%\frontend"
    call npm install
    popd
)

echo Launching Backend on http://localhost:8000 ...
start "HR Automation - Backend" /D "%ROOT_DIR%\backend" cmd /k ""%PYTHON_EXE%" -m uvicorn main:app --reload --port 8000"

echo Launching Frontend on http://localhost:5173 ...
start "HR Automation - Frontend" /D "%ROOT_DIR%\frontend" cmd /k "npm run dev"

timeout /t 3 /nobreak >nul
start "" "http://localhost:5173"

echo.
echo Both Backend (port 8000) and Frontend (port 5173) are starting!
echo Keep those two terminal windows open while using the application.
timeout /t 2 /nobreak >nul
