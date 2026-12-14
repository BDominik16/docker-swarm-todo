# Teljes telepítés egy paranccsal: Swarm + secret + stack
# Használat:  .\scripts\deploy.ps1
param(
    [string]$StackName = "todo"
)
$ErrorActionPreference = "Stop"

# A projekt gyökeréből dolgozunk, bárhonnan indítják a scriptet
Set-Location (Split-Path $PSScriptRoot -Parent)

# 1) Swarm létrehozása, ha még nincs
$state = docker info --format '{{.Swarm.LocalNodeState}}'
if ($state -ne "active") {
    Write-Host "==> Swarm inicializálása" -ForegroundColor Cyan
    docker swarm init | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Nem sikerült a Swarm létrehozása." }
}

# 2) Az adatbázis-jelszó secret létrehozása, ha még nincs
$secret = docker secret ls --filter "name=db_password" --format '{{.Name}}'
if (-not $secret) {
    if (-not (Test-Path "secrets\db_password.txt")) {
        Write-Host "==> Új, véletlenszerű adatbázis-jelszó generálása" -ForegroundColor Cyan
        New-Item -ItemType Directory -Force "secrets" | Out-Null
        $pw = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ })
        Set-Content -Path "secrets\db_password.txt" -Value $pw -NoNewline -Encoding ascii
    }
    Write-Host "==> db_password secret létrehozása" -ForegroundColor Cyan
    docker secret create db_password "secrets\db_password.txt" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Nem sikerült a secret létrehozása." }
}

# 3) A stack telepítése vagy frissítése
Write-Host "==> Stack telepítése: $StackName" -ForegroundColor Cyan
docker stack deploy -c stack.yml $StackName
if ($LASTEXITCODE -ne 0) { throw "Hiba a stack telepítésénél." }

Start-Sleep -Seconds 5
docker stack services $StackName
Write-Host "Kész. Az alkalmazás címe: http://localhost:8080" -ForegroundColor Green