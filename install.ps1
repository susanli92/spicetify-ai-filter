# AI Filter (Spicetify) 一键安装 - Windows
# 用法：iwr -useb https://raw.githubusercontent.com/susanli92/spicetify-ai-filter/main/install.ps1 | iex
$ErrorActionPreference = "Stop"
$url = "https://raw.githubusercontent.com/susanli92/spicetify-ai-filter/main/ai-filter.js"

if (-not (Get-Command spicetify -ErrorAction SilentlyContinue)) {
  Write-Host "没找到 spicetify，请先安装 Spicetify：https://spicetify.app" -ForegroundColor Red
  return
}
$userData = $null
try { $userData = (spicetify path userdata 2>$null | Select-Object -Last 1).Trim() } catch {}
if (-not $userData -or -not (Test-Path $userData)) { $userData = Join-Path $env:APPDATA "spicetify" }
$extDir = Join-Path $userData "Extensions"
New-Item -ItemType Directory -Force -Path $extDir | Out-Null

Write-Host "下载 ai-filter.js ..."
Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile (Join-Path $extDir "ai-filter.js")

spicetify config extensions ai-filter.js
spicetify apply
Write-Host "安装完成！打开任意歌单，排序按钮旁边就有「AI 筛选」按钮。" -ForegroundColor Green
