"""Ask Claude for a proposal, then require local approval before each commit."""
import argparse
from contextlib import closing
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from backend import scenes
from backend.paths import ROOT


def confirm(proposal):
    print(json.dumps(proposal, ensure_ascii=False, indent=2))
    return input("この内容を作品に登録しますか？ [yes/N] ").strip() == "yes"


def generate(root, count):
    with closing(scenes.connect(root)) as db:
        scenes.export(root, db)
        initial = scenes.context(root, db)
    if not initial["source"].strip() and not initial["facts"]:
        raise SystemExit("source に設定資料を用意してください")
    for index in range(count + int(initial["revision"] == -1)):
        with closing(scenes.connect(root)) as db:
            db.execute("BEGIN")
            current = scenes.context(root, db)
            expected = scenes.stamp(root, db)
        if (current["projectId"] != initial["projectId"]
                or current["revision"] != initial["revision"] + index):
            raise SystemExit("対象作品または場面が変わったため停止しました。")
        prompt = "初期設定" if current["revision"] == -1 else "次の一場面"
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "proposal.json"
            config = {"mcpServers":{"story":{"command":sys.executable,
                      "args":[str(root/"server.py"),"--propose",str(path)]}}}
            subprocess.run([
                "claude","-p",prompt+"を提案してください。CLAUDE.md に従い、propose_scene を一度呼んで終了してください。",
                "--strict-mcp-config","--mcp-config",json.dumps(config),
                "--tools","","--allowedTools","mcp__story__context,mcp__story__propose_scene",
                "--no-session-persistence",
            ],cwd=root,check=True,timeout=600,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL)
            if not path.is_file():
                raise SystemExit("提案が届かなかったため停止しました。")
            packet = json.loads(path.read_text())
        if packet["stamp"] != expected:
            raise SystemExit("生成中に作品が変更されました。再生成してください。")
        number = scenes.review(root, packet, confirm)
        if number is None:
            print("提案を破棄し、生成を停止しました。")
            break
        print("設定登録完了" if number == 0 else f"scene-{number:03}.md 保存完了")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("count",type=int,nargs="?",default=1,choices=range(1,11))
    args = parser.parse_args()
    if not sys.stdin.isatty():
        raise SystemExit("作者の承認が必要です。対話端末で実行してください。")
    generate(ROOT, args.count)
