#!/usr/bin/env bash
set -eu
cd /workspaces/novel-maker
mkdir -p private
nohup /opt/novel/bin/python -u wiki.py --serve >private/wiki.log 2>&1 </dev/null &
