import argparse
import os
import subprocess
from pathlib import Path

from server import context, export

parser = argparse.ArgumentParser()
parser.add_argument("count", type=int, nargs="?", default=1, choices=range(1, 11))
args = parser.parse_args()
os.chdir(Path(__file__).resolve().parent)
export()
if not context()["source"].strip() and not context()["facts"]:
    raise SystemExit("source に設定資料を用意してください")
for _ in range(args.count + int(context()["revision"] == -1)):
    rev = context()["revision"]
    prompt = "設定を取り込む" if rev == -1 else "次の一場面を書く"
    tools = "mcp__story__context,mcp__story__submit"
    subprocess.run(
        ["claude", "-p", prompt + "。CLAUDE.md に従い、登録まで行う。",
         "--strict-mcp-config", "--mcp-config", ".mcp.json",
         "--tools", "", "--allowedTools", tools, "--no-session-persistence"],
        env=dict(os.environ, STORY_EXPECTED=str(rev)), check=True, timeout=600,
    )
    export()
    if context()["revision"] != rev + 1:
        raise SystemExit("登録件数が想定と異なるため停止しました")
    print("設定登録完了" if rev == -1 else f"scene-{rev + 1:03}.md 保存完了")
