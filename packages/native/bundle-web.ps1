$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$installed = rustup target list --installed
if (-not ($installed -contains "wasm32-unknown-unknown")) {
  rustup target add wasm32-unknown-unknown
}

if (-not (Get-Command wasm-bindgen -ErrorAction SilentlyContinue)) {
  Write-Host "Installing wasm-bindgen-cli..."
  cargo install wasm-bindgen-cli --locked
}

Write-Host "Building triathlon-web (wasm32-unknown-unknown, release)..."
cargo build -p triathlon-web --target wasm32-unknown-unknown --release

$OutDir = Join-Path $PSScriptRoot "target\web-rune"
if (Test-Path $OutDir) { Remove-Item -Recurse -Force $OutDir }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$WasmPath = Join-Path $PSScriptRoot "target\wasm32-unknown-unknown\release\triathlon_web.wasm"
wasm-bindgen $WasmPath --target web --no-typescript --out-dir $OutDir
Copy-Item -Force (Join-Path $PSScriptRoot "apps\web\index.html") (Join-Path $OutDir "index.html")

Write-Host "Built Rune web bundle in $OutDir"
Get-ChildItem $OutDir | Format-Table Name, Length
