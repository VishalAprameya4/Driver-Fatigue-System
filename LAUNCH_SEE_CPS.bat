@echo off
setlocal enableextensions
cd /d "%~dp0"

title SEE CPS Launcher
echo ============================================================
echo   SEE - Cyber-Physical Driver Safety System Launcher
echo ============================================================
echo.

REM --- 1. Ensure Backend Python Virtual Environment ---
if not exist "backend\.venv\Scripts\python.exe" (
    echo [1/4] Creating Python virtual environment in backend\.venv...
    where py >nul 2>&1
    if not errorlevel 1 (
        py -3.11 -m venv "backend\.venv" 2>nul
    )
    if not exist "backend\.venv\Scripts\python.exe" (
        if exist "%LOCALAPPDATA%\Programs\Python\Python311\python.exe" (
            "%LOCALAPPDATA%\Programs\Python\Python311\python.exe" -m venv "backend\.venv"
        ) else (
            python -m venv "backend\.venv"
        )
    )
    if not exist "backend\.venv\Scripts\python.exe" (
        echo [ERROR] Could not create Python venv. Please install 64-bit Python 3.11.
        pause
        exit /b 1
    )
)

"backend\.venv\Scripts\python.exe" -c "import fastapi, uvicorn, websockets, serial, cv2, mediapipe, numpy, requests; assert hasattr(mediapipe, 'solutions')" >nul 2>&1
if errorlevel 1 (
    echo [2/4] Installing backend Python dependencies...
    "backend\.venv\Scripts\python.exe" -m pip install --upgrade pip
    "backend\.venv\Scripts\python.exe" -m pip install -r "backend\requirements.txt"
    if errorlevel 1 (
        echo [ERROR] Backend dependency installation failed.
        pause
        exit /b 1
    )
) else (
    echo [1/4] Backend environment ready.
)

REM --- 2. Ensure Frontend Node Modules (Windows native binaries) ---
where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js / npm not found in PATH. Please install Node.js 22 LTS.
    pause
    exit /b 1
)

if not exist "frontend\node_modules\@esbuild\win32-x64" (
    echo [2/4] Installing frontend dependencies for Windows...
    pushd "frontend"
    call npm ci
    if errorlevel 1 (
        popd
        echo [ERROR] Frontend npm install failed.
        pause
        exit /b 1
    )
    popd
) else (
    echo [2/4] Frontend dependencies ready.
)

REM --- 3. Launch Backend (FastAPI + CV + Arduino Serial) ---
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
    echo [3/4] Starting Backend Server on port 8000...
    start "SEE CPS Backend" cmd /k "cd backend && .venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8000"
) else (
    echo [3/4] Backend already running on port 8000.
)

REM --- 4. Launch Frontend (Vite + React + Three.js) ---
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5173' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
    set "BUILT="
    echo [4/4] Building the dashboard for full speed...
    pushd "frontend"
    call npm run build && set "BUILT=1"
    popd
    call :start_frontend
) else (
    echo [4/4] Frontend already running on port 5173.
)

echo.
echo Waiting for backend and dashboard to come online...
powershell -NoProfile -Command "$deadline = (Get-Date).AddSeconds(60); while ((Get-Date) -lt $deadline) { $okB=$false; $okF=$false; try { if ((Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:8000/api/health' -TimeoutSec 1).StatusCode -eq 200) { $okB=$true } } catch {}; try { if ((Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:5173' -TimeoutSec 1).StatusCode -eq 200) { $okF=$true } } catch {}; if ($okB -and $okF) { exit 0 }; Start-Sleep -Milliseconds 600 }; exit 1"

if errorlevel 1 (
    echo [ERROR] Backend or dashboard did not start. Check the server windows for details.
    pause
    exit /b 1
)

REM Open in its own window on the fastest graphics chip. Laptops otherwise run
REM the browser on the slower built-in graphics.
set "BROWSER="
for %%P in (
    "%ProgramFiles%\Google\Chrome\Application\chrome.exe"
    "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
    "%LocalAppData%\Google\Chrome\Application\chrome.exe"
    "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
    "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
) do if not defined BROWSER if exist %%P set "BROWSER=%%~P"

echo Opening SEE Dashboard...
if defined BROWSER (
    start "" "%BROWSER%" --app=http://localhost:5173 --start-maximized --force_high_performance_gpu --user-data-dir="%~dp0.browser" --no-first-run --no-default-browser-check
) else (
    start "" "http://localhost:5173"
)

echo.
echo System launched! Keep the Backend and Frontend windows open while running.
timeout /t 4 >nul
exit /b 0

:start_frontend
if defined BUILT (
    start "SEE CPS Frontend" cmd /k "cd frontend && npm run preview"
) else (
    echo Build failed, using the slower development server instead.
    start "SEE CPS Frontend" cmd /k "cd frontend && npm run dev"
)
exit /b 0
