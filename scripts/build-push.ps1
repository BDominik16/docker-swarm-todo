# Image-ek építése és feltöltése Docker Hubra
# Használat:  .\scripts\build-push.ps1            (alapértelmezett: 1.0.0)
#             .\scripts\build-push.ps1 -Version 1.0.1
param(
    [string]$User = "bdominik16",
    [string]$Version = "1.0.0"
)
$ErrorActionPreference = "Stop"

foreach ($svc in @("backend", "frontend")) {
    $image = "$User/todo-${svc}:$Version"

    Write-Host "==> Építés: $image" -ForegroundColor Cyan
    docker build -t $image "./$svc"
    if ($LASTEXITCODE -ne 0) { throw "Hiba az építésnél: $svc" }

    Write-Host "==> Feltöltés: $image" -ForegroundColor Cyan
    docker push $image
    if ($LASTEXITCODE -ne 0) { throw "Hiba a feltöltésnél: $svc" }
}

Write-Host "Kész: minden image fent van a Docker Hubon." -ForegroundColor Green