<#
.SYNOPSIS
    Start, restart or probe the isolated demo instance on :8010.

.DESCRIPTION
    The owner's working instance is :8000 and this script refuses to touch it.
    The demo instance runs from the repository with DATA_ROOT=%TEMP%\pdb-baseline,
    DB_ENGINE=sqlite and PORT=8010, so browser and e2e work never mutates real
    data. The script never seeds: if the data root is missing it exits 3.

    Exit codes: 0 healthy/started, 1 failed, 3 demo data root missing.

.EXAMPLE
    python scripts/demo_instance.ps1 -Status
    python scripts/demo_instance.ps1 -Start
    python scripts/demo_instance.ps1 -Restart
#>
[CmdletBinding()]
param(
    [switch]$Status,
    [switch]$Start,
    [switch]$Restart,
    [int]$Port = 8010,
    [string]$Python = 'python',
    [int]$TimeoutSeconds = 45
)

$ErrorActionPreference = 'Stop'

if ($Port -eq 8000) {
    Write-Output 'refusing to manage :8000 - that is the owner''s instance'
    exit 1
}
if ($Port -ne 8010) {
    Write-Output "refusing port $Port - the pipeline only manages the isolated :8010 instance"
    exit 1
}

$Root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$DataRoot = Join-Path $env:TEMP 'pdb-baseline'
$HealthUrl = "http://127.0.0.1:$Port/api/health"
$LogDir = Join-Path $DataRoot 'logs'
$LogFile = Join-Path $LogDir "demo-$Port.log"

function Test-Health {
    try {
        $response = Invoke-WebRequest -Uri $HealthUrl -UseBasicParsing -TimeoutSec 3
        return $response.StatusCode -eq 200
    } catch {
        return $false
    }
}

function Get-ListenerPid {
    if (-not (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) {
        return 0
    }
    $connection = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($connection) { return [int]$connection.OwningProcess }
    return 0
}

function Wait-Health {
    param([int]$Seconds)
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-Health) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

function Start-Demo {
    if (-not (Test-Path $DataRoot)) {
        Write-Output "demo data root missing: $DataRoot"
        Write-Output 'seed it first; the pipeline must not invent demo data. Exit 3.'
        exit 3
    }
    if (Test-Health) {
        Write-Output "demo :$Port is already healthy; not starting a second process"
        return
    }
    New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
    $env:DATA_ROOT = $DataRoot
    $env:DB_ENGINE = 'sqlite'
    $env:PORT = "$Port"
    $env:DEBUG = '0'
    Start-Process -FilePath $Python -ArgumentList 'run.py' -WorkingDirectory $Root `
        -WindowStyle Hidden `
        -RedirectStandardOutput $LogFile `
        -RedirectStandardError "$LogFile.err"
    if (Wait-Health -Seconds $TimeoutSeconds) {
        Write-Output "demo :$Port started (DATA_ROOT=$DataRoot, log=$LogFile)"
    } else {
        Write-Output "demo :$Port did not answer /api/health within $TimeoutSeconds s; see $LogFile"
        exit 1
    }
}

function Stop-Demo {
    $ownerPid = Get-ListenerPid
    if ($ownerPid -eq 0) {
        Write-Output "demo :$Port has no listener"
        return
    }
    $process = Get-Process -Id $ownerPid -ErrorAction SilentlyContinue
    if (-not $process) {
        Write-Output "demo :$Port listener $ownerPid is gone"
        return
    }
    if ($process.ProcessName -notlike 'python*') {
        Write-Output "port :$Port belongs to $($process.ProcessName) (pid $ownerPid); refusing to stop it"
        exit 1
    }
    Stop-Process -Id $ownerPid -Force
    $deadline = (Get-Date).AddSeconds(15)
    while ((Get-Date) -lt $deadline) {
        if (-not (Test-Health) -and (Get-ListenerPid) -eq 0) {
            Write-Output "demo :$Port stopped (pid $ownerPid)"
            return
        }
        Start-Sleep -Milliseconds 300
    }
    Write-Output "demo :$Port did not stop cleanly (pid $ownerPid)"
    exit 1
}

if ($Restart) {
    Stop-Demo
    Start-Demo
    exit 0
}
if ($Start) {
    Start-Demo
    exit 0
}
if (Test-Health) {
    Write-Output "demo :$Port healthy (DATA_ROOT=$DataRoot)"
    exit 0
}
Write-Output "demo :$Port is down"
exit 1
