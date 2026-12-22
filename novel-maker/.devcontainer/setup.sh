#!/usr/bin/env bash
set -euo pipefail
cd /workspaces/novel-maker
sudo chown "$(id -u):$(id -g)" "$HOME/.codex"
chmod 700 "$HOME/.codex"
codex --version
codex mcp add story -- /opt/novel/bin/python "$PWD/server.py" --read-only
codex mcp get story
/opt/novel/bin/python -m unittest -v
