<#
.SYNOPSIS
  Starts a dedicated Chrome profile with remote debugging enabled for
  chrome-devtools-mcp and the Impeccable browser overlay.

.DESCRIPTION
  Chrome refuses --remote-debugging-port on the default profile since
  Chrome 136. This launcher uses a separate persistent profile so you can
  sign in to DatasetBuilder once and keep that session for agent-driven
  checks.

  After Chrome is up, either:
    * keep the MCP configured with the default isolated profile, or
    * add these two args to the chrome-devtools server in
      ~/.config/opencode/opencode.jsonc:
        "--browserUrl", "http://127.0.0.1:9222"

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/chrome-debug.ps1
#>
param(
  [int]$Port = 9222,
  [string]$ProfileDir = "$env:LOCALAPPDATA\pdb-chrome-debug",
  [string]$StartUrl = "http://127.0.0.1:8000"
)

$chrome = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $chrome) {
  Write-Error "Google Chrome not found. Install Chrome or adjust this script."
  exit 1
}

New-Item -ItemType Directory -Force -Path $ProfileDir | Out-Null

Write-Host "Chrome:   $chrome"
Write-Host "Profile:  $ProfileDir"
Write-Host "DevTools: http://127.0.0.1:$Port"
Write-Host "URL:      $StartUrl"

Start-Process -FilePath $chrome -ArgumentList @(
  "--remote-debugging-port=$Port",
  "--user-data-dir=$ProfileDir",
  "--no-first-run",
  "--no-default-browser-check",
  $StartUrl
)
