#!/usr/bin/env bash
# AI Filter (Spicetify) 一键安装 - macOS / Linux
# 用法：curl -fsSL https://raw.githubusercontent.com/susanli92/spicetify-ai-filter/main/install.sh | bash
set -e
URL="https://raw.githubusercontent.com/susanli92/spicetify-ai-filter/main/ai-filter.js"
if ! command -v spicetify >/dev/null 2>&1; then
  echo "没找到 spicetify，请先安装 Spicetify：https://spicetify.app"; exit 1
fi
USERDATA="$(spicetify path userdata 2>/dev/null | tail -n1 || true)"
[ -d "$USERDATA" ] || USERDATA="$HOME/.config/spicetify"
mkdir -p "$USERDATA/Extensions"
echo "下载 ai-filter.js ..."
curl -fsSL "$URL" -o "$USERDATA/Extensions/ai-filter.js"
spicetify config extensions ai-filter.js
spicetify apply
echo "安装完成！打开任意歌单，排序按钮旁边就有「AI 筛选」按钮。"
