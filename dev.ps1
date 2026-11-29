# Starts the Minchu engine (FastAPI :8000) and web app (Next.js :3000) together.
# Usage (PowerShell, from the repo root):   .\dev.ps1
# First run installs dependencies automatically.

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$engine = Join-Path $root "engine"
$web = Join-Path $root "web"

if (-not (Test-Path (Join-Path $engine ".venv"))) {
    Write-Host "Creating Python virtualenv..." -ForegroundColor Yellow
    python -m venv (Join-Path $engine ".venv")
    & (Join-Path $engine ".venv\Scripts\pip.exe") install -r (Join-Path $engine "requirements.txt")
}
if (-not (Test-Path (Join-Path $web "node_modules"))) {
    Write-Host "Installing web dependencies..." -ForegroundColor Yellow
    Push-Location $web; npm install; Pop-Location
}

# The LAN IP phones can reach: the adapter that has the default gateway (skips WSL/Docker/VPN virtual adapters)
$lan = (Get-NetIPConfiguration -ErrorAction SilentlyContinue | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq "Up" } | Select-Object -First 1).IPv4Address.IPAddress
if (-not $lan) { $lan = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -like "192.168.*" -or $_.IPAddress -like "10.*" } | Select-Object -First 1).IPAddress }

Write-Host "Starting engine on http://localhost:8000 ..." -ForegroundColor Cyan
$engineProc = Start-Process -PassThru -WorkingDirectory $engine -FilePath (Join-Path $engine ".venv\Scripts\python.exe") -ArgumentList "-m", "uvicorn", "minchu.main:app", "--host", "0.0.0.0", "--port", "8000"

if ($lan) { $env:NEXT_PUBLIC_ENGINE_URL = "http://${lan}:8000" }
Write-Host "Starting web on http://localhost:3000 (engine URL: $($env:NEXT_PUBLIC_ENGINE_URL)) ..." -ForegroundColor Cyan
Write-Host "Phones on the same Wi-Fi: http://${lan}:3000/phone" -ForegroundColor Green
Push-Location $web
try { npm run dev -- --hostname 0.0.0.0 }
finally {
    Pop-Location
    if ($engineProc -and -not $engineProc.HasExited) { Stop-Process -Id $engineProc.Id }
}
