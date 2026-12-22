"""Run one Codex rewrite in the Dev Container without changing previous drafts."""
import argparse
import asyncio
import json
import sys
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def parse_context(result):
    """Accept structured MCP responses and the equivalent JSON text response."""
    if result.isError:
        raise RuntimeError("story サーバーが context の実行に失敗しました")
    data = getattr(result, "structuredContent", None)
    if data is None:
        texts = [part.text for part in result.content if part.type == "text"]
        if len(texts) != 1:
            raise RuntimeError("context の JSON 本文を特定できません")
        try:
            data = json.loads(texts[0])
        except json.JSONDecodeError as exc:
            raise RuntimeError("context の本文が JSON ではありません") from exc
    if not isinstance(data, dict) or not isinstance(data.get("facts"), list):
        raise RuntimeError("context に facts の配列がありません")
    return data


async def fetch_context(root):
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    params = StdioServerParameters(
        command=sys.executable,
        args=[str(ROOT / "server.py"), "--read-only"],
        env={"STORY_ROOT": str(root.resolve())},
    )
    async with stdio_client(params) as streams, ClientSession(*streams) as session:
        await session.initialize()
        result = await session.call_tool("context", {})
    data = parse_context(result)
    # The original settings and brief are already included separately.
    return {key: value for key, value in data.items() if key != "source"}


def load_context(root):
    try:
        return asyncio.run(asyncio.wait_for(fetch_context(root), timeout=30))
    except Exception as exc:
        detail = str(exc) if isinstance(exc, RuntimeError) else type(exc).__name__
        raise SystemExit(
            f"story/context の取得失敗（{detail}）。Codex は未実行です。"
            " コンテナ内で python -m unittest -v test_story を確認してください。"
        ) from exc


def rewrite(root, model, episode):
    source = root / "source"
    originals = sorted(p for p in source.glob("*.txt") if p.name != "settings.txt")
    if len(originals) != 1:
        raise SystemExit("source/ に設定以外の旧稿 txt を1点置いてください。")
    files = [source / "settings.txt", source / "rewrite.md", originals[0]]
    materials = []
    for path in files:
        if not path.is_file() or not path.stat().st_size:
            raise SystemExit(f"資料がありません {path}")
        materials.append(f"【{path.name}】\n{path.read_text(encoding='utf-8')}")
    context = load_context(root)
    print(f"story/context 取得済み（事実 {len(context['facts'])} 件）。{model} で執筆中…", flush=True)
    materials.insert(2, "【取得済みの物語情報】\n" + json.dumps(context, ensure_ascii=False))
    prompt = (
        f"第{episode}話を一から書き直す。必要な資料と知識ベースは取得済み。"
        "ツールは呼ばず、以下の資料だけで執筆する。"
        "settings.txt を最優先に、rewrite.md の方針に従う。旧稿は参考資料として扱う。"
        "保存は呼び出し元が行う。最終回答は見出しから始まるMarkdownの小説本文のみ。\n\n"
        + "\n\n".join(materials)
    )
    with tempfile.TemporaryDirectory() as tmp:
        result = Path(tmp) / "result.md"
        process = subprocess.run(
            ["codex", "exec", "--skip-git-repo-check", "--sandbox", "read-only",
             "-c", "mcp_servers.story.enabled=false", "--json",
             "-m", model, "-o", str(result), "-"],
            cwd=root, input=prompt, text=True, stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        if process.returncode or not result.is_file():
            raise SystemExit(
                f"Codex が原稿を返しませんでした（終了コード {process.returncode}）。"
                "codex login status と指定モデルを確認してください。"
            )
        draft = result.read_text().strip()
    if not draft.startswith("#") or "\n" not in draft:
        raise SystemExit(f"原稿を保存できませんでした。{draft[:160]}")
    folder = root / "manuscript/rewrite"
    folder.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%SZ")
    path = folder / f"episode-{episode:03}-{stamp}.md"
    with path.open("x", encoding="utf-8") as out:
        out.write(draft + "\n")
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="gpt-6-luna")
    parser.add_argument("--episode", type=int, default=1)
    args = parser.parse_args()
    if args.episode < 1:
        parser.error("話数は1以上にしてください")
    print(rewrite(ROOT, args.model, args.episode))
