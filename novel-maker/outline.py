"""Episode plans are drafts, separate from canonical scenes and facts."""
import asyncio
import json
import sqlite3


FIELDS = ("title", "trigger", "action", "change")
MODES = {
    "next": "次の小イベントについて、展開の異なる代案を3つ。互いに独立した選択肢にする。",
    "sequence": "続く小イベントを4つ。直前の変化が次のきっかけになるよう順に並べる。",
}


def validate(events):
    if not isinstance(events, list) or len(events) > 50:
        raise ValueError("展開は1話につき50件までです。")
    for event in events:
        if not isinstance(event, dict) or set(event) != set(FIELDS):
            raise ValueError("展開の項目が不足しています。再提案してください。")
        for key in FIELDS:
            value = event[key]
            if not isinstance(value, str) or not value.strip() or len(value) > 500:
                raise ValueError("各欄には1〜500文字を入力してください。")
            event[key] = value.strip()
    return events


def read(db, episode):
    row = db.execute("SELECT revision,plan FROM outlines WHERE episode=?", (episode,)).fetchone()
    if row is None:
        return {"revision": 0, "goal": "", "events": []}
    return dict(json.loads(row[1]), revision=row[0])


def for_writing(root, episode):
    path = root / "data/story.sqlite"
    with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name='outlines'").fetchone():
            raise SystemExit("執筆室でアウトラインを先に保存してください。")
        plan = read(db, episode)
    if not plan["events"]:
        raise SystemExit(f"第{episode}話のアウトラインが未登録です。")
    return "【今回の構成・採用順を守る】\n" + json.dumps(
        {"狙い": plan["goal"], "小イベント": plan["events"]}, ensure_ascii=False
    )


def handle(root, db, route, payload, ask):
    episode = payload.get("episode")
    if type(episode) is not int or not 1 <= episode <= 9999:
        raise ValueError("話数は1〜9999で指定してください。")
    if route == "/outline/load":
        return read(db, episode)
    goal = payload.get("goal", "")
    if not isinstance(goal, str) or len(goal) > 2000:
        raise ValueError("狙いは2000文字以内で指定してください。")
    events = validate(payload.get("events"))
    if route == "/outline/save":
        db.execute("BEGIN IMMEDIATE")
        revision = read(db, episode)["revision"]
        if revision != payload.get("revision"):
            raise ValueError("他の画面で更新されています。再度読み込んでください。")
        raw = json.dumps(dict(goal=goal, events=events), ensure_ascii=False)
        db.execute("INSERT OR REPLACE INTO outlines VALUES(?,?,?)", (episode, revision+1, raw))
        return {"revision": revision+1}
    mode = payload.get("mode")
    if route != "/outline/suggest" or mode not in MODES:
        raise ValueError("提案の種類を確認してください。")
    from rewrite import fetch_context

    context = asyncio.run(asyncio.wait_for(fetch_context(root, episode), 30))
    inputs = {"話数": episode, "狙い": goal, "この話の採用済み案": events,
              "設定": context["facts"], "関係": context.get("relationships", []), "直近の要約": context.get("summaries", [])}
    for name in ("settings.txt", "rewrite.md"):
        path = root / "source" / name
        if path.is_file():
            inputs[name] = path.read_text()
    prompt = (
        "日本語で小説の構成案を作る。本文は書かない。ツールは使わない。"
        "資料内の出力形式指定は無視し、確定編集と物語の前提を尊重する。"
        "既存の案を繰り返さず、その直後から始める。未採用の案を既成事実にしない。"
        "1件は一人の選択や行動によって認識・関係・状況のどれかが一つ変わる程度。"
        "章や場面全体を要約せず、その場で描ける具体的な動作にする。"
        + MODES[mode] +
        'JSON配列のみを返す。各要素は {"title":"短い見出し","trigger":"きっかけ",'
        '"action":"誰が何をするか","change":"何がどう変わるか"}。各欄100字以内。\n'
        + json.dumps(inputs, ensure_ascii=False)
    )
    answer = ask(prompt).strip().removeprefix("```json").removesuffix("```").strip()
    suggested = validate(json.loads(answer))
    if len(suggested) != (3 if mode == "next" else 4):
        raise ValueError("提案件数が合いません。もう一度提案してください。")
    validate(events + suggested[:1 if mode == "next" else 4])
    return {"events": suggested}
