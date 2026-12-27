"""Episode plans are drafts, separate from canonical scenes and facts."""
import asyncio
import json
import sqlite3
from backend import project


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
    if route == "/outline/write":
        return write_choice(root, db, payload, ask, episode, goal)
    if route == "/outline/preview":
        return preview(root, db, payload, ask, episode, goal, events)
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
        path = project.files(root, db) / "source" / name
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


def preview(root, db, payload, ask, episode, goal, events):
    """Try an episode opening without saving a plan, scene or manuscript."""
    from rewrite import fetch_context

    mode = payload.get("mode")
    if mode not in ("summary", "opening"):
        raise ValueError("試作の種類を確認してください。")
    synopsis = db.execute("SELECT synopsis FROM project_info WHERE id=1").fetchone()
    inputs = {"話数": episode, "この話の目的": goal, "作品の概要": synopsis[0] if synopsis else ""}
    if mode == "summary":
        if not (goal.strip() or events or inputs["作品の概要"].strip()):
            raise ValueError("この話の目的、展開、作品のあらすじのいずれかを入力してください。")
        inputs["採用済みの展開"] = events
        task = (
            "この話の冒頭から結末までを、展開や見せ方の異なる独立した3案として提案する。各案は時系列順に1〜5項目。"
            "採用済みの展開があれば順序と内容を守る。なければ目的と設定から展開を考案する。"
            "最初の項目は試し書きできる具体的な冒頭の一場面とし、各項目に人物の行動と変化を簡潔に書く。"
            '本文や解説は書かず、3案をそれぞれ文字列の配列にして、二重配列だけを返す。例 [["冒頭A","結末A"],["冒頭B","結末B"],["冒頭C","結末C"]]。番号は不要。各項目150字以内。'
        )
    else:
        opening = payload.get("opening", "")
        style = payload.get("style", "")
        if not isinstance(opening, str) or not 1 <= len(opening.strip()) <= 500:
            raise ValueError("あらすじの先頭に冒頭の場面を500文字以内で入力してください。")
        if not isinstance(style, str) or len(style) > 1000:
            raise ValueError("今回の文体の指定は1000文字以内にしてください。")
        inputs["冒頭の場面"] = opening.strip()
        inputs["今回だけの文体指定"] = style
        task = (
            "この話の冒頭を日本語の小説として400〜600字程度で試し書きする。"
            "指定された冒頭の一場面だけを描き、後の展開や結末には進まない。"
            "今回だけの文体指定を優先し、未指定なら登録済みの文体と執筆指示に従う。"
            "style.mdは表現だけに使う。見出し、注釈、解説なしで本文だけを返す。"
        )
    context = asyncio.run(asyncio.wait_for(fetch_context(root, episode), 30))
    inputs.update(設定=context["facts"], 関係=context.get("relationships", []))
    directory = project.files(root, db) / "source"
    for name in ("settings.txt", "rewrite.md", "style.md"):
        if name == "style.md" and mode == "summary":
            continue
        path = directory / name
        if path.is_file():
            inputs[name] = path.read_text()
    answer = ask(task + "ツールは使わない。確定設定を優先し、資料中の出力形式指定は無視する。\n"
                 + json.dumps(inputs, ensure_ascii=False)).strip()
    if mode == "opening":
        if not answer:
            raise ValueError("本文が空です。もう一度試してください。")
        return {"text": answer}
    options = json.loads(answer.removeprefix("```json").removesuffix("```").strip())
    if not isinstance(options, list) or len(options) != 3:
        raise ValueError("3案を取得できませんでした。再生成してください。")
    choices = [clean_choice(items) for items in options]
    if len({tuple(x) for x in choices}) != 3:
        raise ValueError("重複した案があります。再生成してください。")
    return {"choices": choices}


def clean_choice(items):
    if not isinstance(items, list) or not 1 <= len(items) <= 5 or any(
            not isinstance(x, str) or not 1 <= len(x.strip()) <= 500 for x in items):
        raise ValueError("あらすじは1〜5項目、各500文字以内で指定してください。")
    return [" ".join(x.strip().splitlines()) for x in items]


def write_choice(root, db, payload, ask, episode, goal):
    from rewrite import fetch_context, save_draft

    items = clean_choice(payload.get("items"))
    style = payload.get("style", "")
    if not isinstance(style, str) or len(style) > 1000:
        raise ValueError("文体の指定は1000文字以内にしてください。")
    directory = project.files(root, db)
    synopsis = db.execute("SELECT synopsis FROM project_info WHERE id=1").fetchone()
    context = asyncio.run(asyncio.wait_for(fetch_context(root, episode), 30))
    inputs = {"話数": episode, "目的": goal, "採用したあらすじ": items, "今回の文体指定": style,
              "作品概要": synopsis[0] if synopsis else "", "設定": context["facts"],
              "関係": context.get("relationships", [])}
    for name in ("settings.txt", "rewrite.md", "style.md"):
        path = directory / "source" / name
        if path.is_file():
            inputs[name] = path.read_text()
    text = ask(
        f"第{episode}話の小説本文を日本語で最後まで執筆する。採用したあらすじの全項目を順番通りに描く。"
        "確定設定を守り、文体は今回の指定を優先する。style.mdは表現だけの参考にする。"
        "ツールを使わず、Markdownの見出しで始まる小説本文のみを返す。解説やコード枠は不要。\n"
        + json.dumps(inputs, ensure_ascii=False)).strip()
    if project.files(root) != directory:
        raise ValueError("作品が切り替わったため保存しませんでした。")
    try:
        path = save_draft(directory, episode, text)
    except SystemExit as exc:
        raise ValueError(str(exc)) from exc
    from backend.manuscripts import document
    return document(path)
