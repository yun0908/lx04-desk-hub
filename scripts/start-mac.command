#!/bin/bash
cd "$(dirname "$0")/.."
echo "启动 LX04 Desk Hub..."
open "http://127.0.0.1:3780/settings" >/dev/null 2>&1 &
node server/index.js
