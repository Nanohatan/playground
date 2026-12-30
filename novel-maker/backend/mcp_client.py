"""Read-only story queries and explicit author-confirmed MCP edits."""
import json
import sys
from backend.paths import ROOT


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


async def save(root, token, changes):
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    params = StdioServerParameters(command=sys.executable,
        args=[str(ROOT / "server.py"), "--editor"], env={"STORY_ROOT": str(root)})
    async with stdio_client(params) as streams, ClientSession(*streams) as client:
        await client.initialize()
        result = await client.call_tool("apply_edits", {"snapshot": token, "changes": changes})
    if result.isError:
        raise ValueError("保存できません。設定の更新や名前の重複を確認し、再提案してください。")
