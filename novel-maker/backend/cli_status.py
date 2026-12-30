"""Report local CLI health without exposing credentials or prompt contents."""
import asyncio
import re
import subprocess

MODEL = "gpt-6-luna"


def check(root):
    from backend.mcp_client import fetch_context

    info = dict(model=MODEL, version="未検出", auth="未確認", mcp="未確認")
    try:
        version = subprocess.run(["codex", "--version"], capture_output=True, text=True, timeout=5)
        match = re.search(r"\d+\.\d+\.\d+", version.stdout)
        info["version"] = match[0] if match else "バージョン不明"
        login = subprocess.run(["codex", "login", "status"], capture_output=True, text=True, timeout=8)
        info["auth"] = "ログイン済み" if login.returncode == 0 else "ログインを確認できません"
    except (OSError, subprocess.TimeoutExpired):
        info["auth"] = "CLIを起動できないか時間切れです"
    try:
        asyncio.run(asyncio.wait_for(fetch_context(root), 12))
        info["mcp"] = "接続成功"
    except Exception:
        info["mcp"] = "接続失敗"
    return info


def probe(ask):
    try:
        reply = ask("接続確認です。ツールを使わず OK の2文字だけを返してください。")
    except (ValueError, OSError, subprocess.TimeoutExpired):
        return {"result": "応答なし。ログイン状態・モデルの利用権限・通信を確認してください。"}
    return {"result": "応答確認済み" if reply.strip() else "応答が空です"}
