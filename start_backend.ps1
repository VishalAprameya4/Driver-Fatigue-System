$ErrorActionPreference = "Stop"
Set-Location "$PSScriptRoot\backend"

if (Test-Path "..\SEE\.venv\Scripts\python.exe") {
    Write-Host "Using existing virtual environment or creating backend\.venv..."
}

if (-Not (Test-Path ".venv\Scripts\python.exe")) {
    python -m venv .venv
}

.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn server:app --host 0.0.0.0 --port 8000
