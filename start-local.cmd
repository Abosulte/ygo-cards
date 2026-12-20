@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if not errorlevel 1 (
  node.exe pipeline/dev-server.js --site
) else (
  powershell.exe -NoProfile -Command "$node = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | ForEach-Object { Join-Path $_.InstallLocation 'dependencies\node\bin\node.exe' } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1; if (-not $node) { Write-Host 'Please install Node.js 24 from https://nodejs.org/'; exit 1 }; & $node pipeline/dev-server.js --site; exit $LASTEXITCODE"
)
if errorlevel 1 pause
