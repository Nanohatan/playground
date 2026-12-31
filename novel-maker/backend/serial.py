"""Plan an empty project once, then write one resumable episode per request."""
import json
from backend import relations, project, structure, knowledge, outline, manuscripts


def dump(value):
    return json.dumps(value, ensure_ascii=False)


def state(root, db):
    folder = project.files(root, db)
    meta = folder / "serial.json"
    if not meta.exists():
        if (not project.identifier(db) or structure.read(db)["revision"]
                or db.execute("SELECT 1 FROM outlines UNION ALL SELECT 1 FROM facts UNION ALL SELECT 1 FROM scenes WHERE id>0").fetchone()
                or any((folder/"manuscript/rewrite").glob("episode-*.md"))):
            raise ValueError("作品メニューから新しい作品を作成して、原稿一覧で開いてください。")
        return dict(done=0,total=0)
    info = json.loads(meta.read_text())
    if structure.read(db)["total"] != info["total"]:
        raise ValueError("予定話数が変わりました。プロットを確認してください。")
    paths = sorted((folder/"manuscript/rewrite").glob("episode-*.md"))
    for i, path in enumerate(paths,1):
        if path.is_symlink() or not path.name.startswith(f"episode-{i:03}-") or i>info["total"]:
            raise ValueError("別稿または欠番があります。各話1件ずつ生成順に揃えてください。")
    return dict(info,done=len(paths))


def step(root, db, body, engines):
    folder = project.files(root, db)
    info = state(root,db)
    title = db.execute("SELECT title FROM work LIMIT 1").fetchone()[0]
    done = info["done"]
    if done != body.get("done") or body.get("planned") != bool(info["total"]):
        raise ValueError("進捗が変わりました。開き直してください。")
    token, rows = knowledge.snapshot(db)
    if not info["total"]:
        theme, count, size = (body.get(k) for k in ("theme","count","size"))
        if not (isinstance(theme,str) and 1<=len(theme.strip())<=3000 and type(count)==int
                and 0<=count<=30 and type(size)==int and 500<=size<=8000):
            raise ValueError("テーマは3000文字以内、話数は0〜30、字数は500〜8000で指定してください。")
        prompt = f"""日本語の完結小説『{title}』を設計。1話約{size}字、全{count or '適切な話数（5〜15）'}話。
人物は1〜15人。coreは{structure.CORE}の順。beatsは{[b[0] for b in structure.BEATS]}の順で15件、startとendは1始まりの話数。
episodesは各話1件、各値は100文字以内。truthsは作中で不変の事実・制約を3〜6件。将来の展開や開示予定はdirectionsに分ける。worldは場所・世界・物を各1件程度。linksは人物間のみ、castの名前を厳密に使用し、1人の場合だけ空配列可。次の形式のJSONのみ返す。
{{"synopsis":"結末を伏せたあらすじ","truths":[{{"statement":"不変の設定"}}],"world":[{{"name":"地名","kind":"場所","description":"概要"}}],"directions":[{{"title":"転機","kind":"人物関係","goal":"到達点","timing":"第3話"}}],"links":[{{"source":"人物名","target":"相手の名前","label":"友人","description":"関係の説明","start":1}}],"cast":[{{"name":"氏名","性格":"人物像と役割","一人称":"私","口調":"特徴"}}],"core":["","","",""],"beats":[{{"start":1,"end":1,"text":"内容"}}],"episodes":[{{"title":"副題","trigger":"発端","action":"行動","change":"結果"}}]}}
希望条件：{theme}"""
        raw = engines.story(db,"/structure/suggest",None,prompt)
        try:
            plan = json.loads(raw[raw.index("{"):raw.rindex("}")+1])
            episodes = plan["episodes"]
            total = len(episodes)
            if not isinstance(episodes,list) or not 1<=total<=30 or (count and total!=count) or not 1<=len(plan["cast"])<=15:
                raise ValueError()
            outline.validate(episodes)
            changes = [dict(subject=p["name"],kind="人物",predicate=k,value=p[k],target=None)
                       for p in plan["cast"] for k in ("性格","一人称","口調")]
            sheet = structure.validate(dict(core=plan["core"],beats=plan["beats"],total=total))
        except (ValueError,KeyError,TypeError,AttributeError) as exc:
            raise ValueError("構成案の形式か話数が不正です。再試行してください。") from exc
        with db:
            structure.handle(root,db,"/structure/save",dict(sheet,revision=0),None)
            if state_before_save_changed(db,folder):
                raise ValueError("別の原稿かプロットが追加されました。")
            knowledge.validate(rows,changes,limit=45)
            for offset in range(0,len(changes),30):
                knowledge.commit(db,token,changes[offset:offset+30])
                token = knowledge.snapshot(db)[0]
            save_settings(db,plan,total)
            for i,event in enumerate(episodes,1):
                db.execute("INSERT INTO outlines VALUES(?,1,?)",(i,dump(dict(goal=event["title"],events=[event],people=[]))))
            with (folder/"serial.json").open("x") as f:
                f.write(dump(dict(theme=theme,size=size,total=total)))
    elif done < info["total"]:
        n = done+1
        plans = [outline.read(db,i) for i in range(1,info["total"]+1)]
        prev = sorted((folder/"manuscript/rewrite").glob("episode-*.md"))
        context = "".join(p.read_text() for p in prev[-2:])[-6500:]
        prompt = f"""『{title}』全{info['total']}話の第{n}話を約{info['size']}字の日本語で執筆。
冒頭は「# 第{n}話　副題」、以下は本文のみ。直前の文章を繰り返さず今回の展開を描く。最終話で完結。
希望条件：{info['theme']}
人物相関：{dump(relations.read(db,episode=n))}
人物・世界設定：{dump([(r['subject'],r['predicate'],r['value']) for r in rows])}
全話プロット：{dump(plans)}
今回の構成：{dump(structure.for_episode(db,n))}
直前の本文：{context}"""
        text = engines.story(db,"/outline/write",None,prompt).strip()
        if not text.startswith(f"# 第{n}話") or len(text)<100:
            raise ValueError("本文の長さか話数表記が不正です。再開してください。")
        if state(root,db)!=info or knowledge.snapshot(db)[0]!=token:
            raise ValueError("執筆中に設定か原稿が変更されました。")
        manuscripts.save_draft(folder,n,text)
    return state(root,db)


def state_before_save_changed(db,folder):
    return db.execute("SELECT 1 FROM outlines").fetchone() or any((folder/"manuscript/rewrite").glob("episode-*.md"))


def save_settings(db, plan, total):
    """Append validated planning data inside the caller's transaction."""
    from backend import truths, directions, relations
    intro = plan.get("synopsis")
    if not isinstance(intro,str) or not 1 <= len(intro.strip()) <= 5000:
        raise ValueError("あらすじを確認してください。")
    db.execute("INSERT OR IGNORE INTO project_info VALUES(1,?)",(intro.strip(),))
    for key in ("truths","world","directions","links"):
        items = plan.get(key)
        if not isinstance(items,list) or len(items)>20 or any(not isinstance(x,dict) for x in items):
            raise ValueError("設定の形式を確認してください。")
        if not items and (key!="links" or db.execute("SELECT count(*) FROM entities WHERE kind='人物'").fetchone()[0]>1):
            raise ValueError("構成案に設定が不足しています。再試行してください。")
    existing = {t["statement"] for t in truths.read(db)}
    for item in plan["truths"]:
        text = item.get("statement")
        if not isinstance(text,str):
            raise ValueError("真実の内容を確認してください。")
        if text.strip() not in existing:
            truths.handle(db,"/truths/save",dict(statement=text,secret=False))
            existing.add(text.strip())
    changes = [dict(subject=w.get("name"),kind=w.get("kind"),predicate="概要",
                    value=w.get("description"),target=None) for w in plan["world"]]
    if any(c["kind"] not in ("場所","世界","物") for c in changes):
        raise ValueError("世界設定の種類を確認してください。")
    knowledge.commit(db,knowledge.snapshot(db)[0],changes)
    ids = dict(db.execute("SELECT name,id FROM entities WHERE kind='人物'"))
    for item in plan["directions"]:
        directions.handle(db,"/directions/save",{k:item[k] for k in
            ("title","kind","goal","timing","status") if k in item})
    for link in plan["links"]:
        source,target,label = (link.get(k) for k in ("source","target","label"))
        if not all(isinstance(v,str) and 1<=len(v.strip())<=150 for v in (source,target,label)) or source not in ids or target not in ids:
            raise ValueError("人物相関の名前を確認してください。")
        db.execute("INSERT OR IGNORE INTO relation_types(name,category) VALUES(?,?)",(label,"家族" if label in ("母","父","親子","息子","娘","親友の子","姉","弟") else "感情"))
        tid = db.execute("SELECT id FROM relation_types WHERE name=?",(label,)).fetchone()[0]
        start = link.get("start",1)
        if type(start)!=int or not 1<=start<=total:
            raise ValueError("人物相関の開始話を確認してください。")
        relations.save(db,ids[source],ids[target],tid,link.get("description",""),start)
