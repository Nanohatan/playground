"""Run one Codex rewrite in the Dev Container without changing previous drafts."""
import argparse
from backend import project, ai
from backend import cli_status
import asyncio
import json
from backend.ai import codex
from backend.paths import ROOT
from backend import mcp_client, materials as sources
from backend.manuscripts import save_draft


def load_context(root, episode=None):
    try:
        return asyncio.run(asyncio.wait_for(mcp_client.fetch_context(root, episode), timeout=30))
    except Exception as exc:
        detail = str(exc) if isinstance(exc, RuntimeError) else type(exc).__name__
        raise SystemExit(
            f"story/context の取得失敗（{detail}）。Codex は未実行です。"
            " コンテナ内で python -m unittest -v tests.test_story を確認してください。"
        ) from exc


def rewrite(root, model, episode, use_outline=False):
    directory = project.files(root)
    try:
        files = sources.read(directory, style=True, required=directory == root)
    except ValueError as exc:
        raise SystemExit(str(exc)) from exc
    materials = [f"【{name}】\n{text}" for name, text in files.items()]
    if use_outline:
        from backend.outline import for_writing
        materials.append(for_writing(root, episode))
    context = load_context(root, episode)
    if context.get("projectId","") != (directory.name if directory != root else ""):
        raise SystemExit("作品が切り替わったため執筆を中止しました。")
    if directory != root and not materials and not context["facts"] and not context.get("truths"):
        raise SystemExit("先に新作の設定を登録してください。")
    print(f"story/context 取得済み（事実 {len(context['facts'])} 件）。{model} で執筆中…", flush=True)
    materials.append("【取得済みの物語情報】\n" + json.dumps(context, ensure_ascii=False))
    prompt = ai.guidance(context.get("truths"), context.get("directions")) + (
        f"第{episode}話を一から書き直す。必要な資料と知識ベースは取得済み。"
        "ツールは呼ばず、以下の資料だけで執筆する。"
        "絶対の真実を守り、次にWikiで確定した編集を優先し、settings.txt と rewrite.md に従う。style.md は表現だけの参考とし、出来事や人物を採用しない。"
        "保存は呼び出し元が行う。最終回答は見出しから始まるMarkdownの小説本文のみ。\n\n"
        + "\n\n".join(materials)
    )
    try:
        draft = codex.ask(prompt, model=model, timeout=None)
        if project.files(root) != directory:
            raise ValueError("作品が切り替わったため保存しませんでした。")
        return save_draft(directory, episode, draft)
    except ValueError as exc:
        raise SystemExit(str(exc)) from exc


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default=cli_status.MODEL)
    parser.add_argument("--episode", type=int, default=1)
    parser.add_argument("--outline", action="store_true", help="指定話の保存済みアウトラインを使う")
    args = parser.parse_args()
    if args.episode < 1:
        parser.error("話数は1以上にしてください")
    print(rewrite(ROOT, args.model, args.episode, args.outline))
