#!/usr/bin/env bash
set -euo pipefail

mkdir -p ../repos
git clone --depth 1 --filter=blob:none --sparse https://github.com/mycard/ygopro-database ../repos/ygopro-database
git -C ../repos/ygopro-database sparse-checkout set locales
if [[ -n "${YGO_ART_FALLBACK_IDS:-}" && ! -f _work/hd-arts/upstream.txt ]]; then
  mkdir -p ../repos/hd-arts/arts
else
  revision=$(cat _work/hd-arts/upstream.txt)
  [[ "$revision" =~ ^[a-f0-9]{40}$ ]]
  compgen -G '_work/hd-arts/arts/*.jpg' >/dev/null
  echo "YGO_ARTS_ROOT=$PWD/_work/hd-arts/arts" >> "$GITHUB_ENV"
  echo "YGO_ARTS_REVISION=$revision" >> "$GITHUB_ENV"
fi
git clone --depth 1 https://github.com/Fluorohydride/ygopro-scripts ../repos/upstream-scripts
git init -q ../repos/yugioh-card
git -C ../repos/yugioh-card fetch --depth 1 https://github.com/Abosulte/yugioh-card 4e44dc8ca46c02f434cc8965b0e05e574a02b958
git -C ../repos/yugioh-card checkout --detach FETCH_HEAD

# file: 链接的外部 TS 包必须在自身目录能解析运行依赖。
npm install --prefix ../repos/yugioh-card/packages --ignore-scripts --no-audit --no-fund --package-lock=false
npm ci
