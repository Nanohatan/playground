"""Run one Codex rewrite in the Dev Container without changing previous drafts."""
import argparse
from backend import project, truths, directions
from backend import cli_status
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


async def fetch_context(root, episode=None):
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    params = StdioServerParameters(
        command=sys.executable,
        args=[str(ROOT / "server.py"), "--read-only"],
        env={"STORY_ROOT": str(root.resolve())},
    )
    async with stdio_client(params) as streams, ClientSession(*streams) as session:
        await session.initialize()
        result = await session.call_tool("context", {} if episode is None else {"episode": episode})
    data = parse_context(result)
    # The original settings and brief are already included separately.
    return {key: value for key, value in data.items() if key != "source"}


def load_context(root, episode=None):
    try:
        return asyncio.run(asyncio.wait_for(fetch_context(root, episode), timeout=30))
    except Exception as exc:
        detail = str(exc) if isinstance(exc, RuntimeError) else type(exc).__name__
        raise SystemExit(
            f"story/context の取得失敗（{detail}）。Codex は未実行です。"
            " コンテナ内で python -m unittest -v tests.test_story を確認してください。"
        ) from exc


def rewrite(root, model, episode, use_outline=False):
    directory = project.files(root)
    source = directory / "source"
    files = [source / "settings.txt", source / "rewrite.md"]
    if (source / "style.md").is_file():
        files.append(source / "style.md")
    materials = []
    for path in files:
        if directory != root and not path.is_file():
            continue
        if not path.is_file() or not path.stat().st_size:
            raise SystemExit(f"資料がありません {path}")
        materials.append(f"【{path.name}】\n{path.read_text(encoding='utf-8')}")
    if use_outline:
        from backend.outline import for_writing
        materials.append(for_writing(root, episode))
    context = load_context(root, episode)
    if directory != root and not materials and not context["facts"] and not context.get("truths"):
        raise SystemExit("先に新作の設定を登録してください。")
    print(f"story/context 取得済み（事実 {len(context['facts'])} 件）。{model} で執筆中…", flush=True)
    materials.append("【取得済みの物語情報】\n" + json.dumps(context, ensure_ascii=False))
    prompt = truths.guidance(context.get("truths")) + directions.guidance(context.get("directions")) + (
        f"第{episode}話を一から書き直す。必要な資料と知識ベースは取得済み。"
        "ツールは呼ばず、以下の資料だけで執筆する。"
        "絶対の真実を守り、次にWikiで確定した編集を優先し、settings.txt と rewrite.md に従う。style.md は表現だけの参考とし、出来事や人物を採用しない。"
        "保存は呼び出し元が行う。最終回答は見出しから始まるMarkdownの小説本文のみ。\n\n"
        + "\n\n".join(materials)
    )
    with tempfile.TemporaryDirectory() as tmp:
        result = Path(tmp) / "result.md"
        process = subprocess.run(
            ["codex", "exec", "--skip-git-repo-check", "--sandbox", "read-only",
             "-c", "mcp_servers.story.enabled=false", "--json",
             "-m", model, "-o", str(result), "-"],
            cwd=tmp, input=prompt, text=True, stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        if process.returncode or not result.is_file():
            raise SystemExit(
                f"Codex が原稿を返しませんでした（終了コード {process.returncode}）。"
                "codex login status と指定モデルを確認してください。"
            )
        draft = result.read_text().strip()
    return save_draft(directory, episode, draft)


def save_draft(directory, episode, draft):
    if not draft.startswith("#") or not draft.partition("\n")[2].strip():
        raise SystemExit(f"原稿を保存できませんでした。{draft[:160]}")
    folder = directory / "manuscript/rewrite"
    folder.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S%fZ")
    path = folder / f"episode-{episode:03}-{stamp}.md"
    with path.open("x", encoding="utf-8") as out:
        out.write(draft + "\n")
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default=cli_status.MODEL)
    parser.add_argument("--episode", type=int, default=1)
    parser.add_argument("--outline", action="store_true", help="指定話の保存済みアウトラインを使う")
    args = parser.parse_args()
    if args.episode < 1:
        parser.error("話数は1以上にしてください")
    print(rewrite(ROOT, args.model, args.episode, args.outline))
