"""Explicit source allowlist shared by planning, sample prose and full drafts."""
import asyncio

from backend import mcp_client, project


def read(directory, *, style=False, required=False):
    files = {}
    for name in ("settings.txt", "rewrite.md", "style.md"):
        if name == "style.md" and not style:
            continue
        path = directory / "source" / name
        if not path.is_file():
            if required and name != "style.md":
                raise ValueError(f"資料がありません {path}")
            continue
        if required and not path.stat().st_size:
            raise ValueError(f"資料がありません {path}")
        files[name] = path.read_text(encoding="utf-8")
    return files


def episode_inputs(root, db, episode, *, style=False, summaries=False):
    context = asyncio.run(asyncio.wait_for(mcp_client.fetch_context(root, episode), 30))
    if context.get("projectId","") != project.identifier(db):
        raise ValueError("作品が切り替わりました。再読み込みしてください。")
    inputs = read(project.files(root, db), style=style)
    inputs.update(設定=context["facts"], 関係=context.get("relationships", []))
    if summaries:
        inputs["直近の要約"] = context.get("summaries", [])
    return inputs
