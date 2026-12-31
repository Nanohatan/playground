"""EPUB 3 export of the active work. Only server-discovered manuscripts are readable."""
from datetime import datetime, timezone
from html import escape
from io import BytesIO
import re
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from backend import manuscripts, project

STAMP = re.compile(r"episode-\d+-(\d{8}-\d{12}Z)(?:-[0-9a-f]+)?\.md")
CONTAINER = '''<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="EPUB/book.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>'''
CSS = """body{font-family:serif;line-height:1.85;margin:4%;overflow-wrap:anywhere}
h1{font-size:1.4em;line-height:1.5;margin:1em 0 2em}
h2,h3,h4,h5,h6{line-height:1.5}p{margin:0;white-space:pre-wrap}
.title{text-align:center;margin-top:25%}.break{text-align:center;margin:1.3em 0}
li{margin:.5em 0}"""


def clean(text):
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]", "", text)


def timestamp(path):
    match = STAMP.fullmatch(path.name)
    if match:
        try:
            return datetime.strptime(match[1], "%Y%m%d-%H%M%S%fZ").replace(tzinfo=timezone.utc), False
        except ValueError:
            pass
    stat = path.stat()
    return datetime.fromtimestamp(getattr(stat, "st_birthtime", stat.st_mtime), timezone.utc), True


def chapters(root, db):
    folder = project.files(root, db) / "manuscript"
    drafts = folder / "rewrite"
    if folder.is_symlink() or drafts.is_symlink():
        raise ValueError("原稿フォルダーを確認してください。")
    entries = []
    for path in drafts.glob("episode-*.md"):
        match = manuscripts.NAME.fullmatch(path.name)
        if match and not path.is_symlink() and path.is_file():
            entries.append((path.name, f"第{int(match[1])}話", path.read_text(encoding="utf-8"), *timestamp(path)))
    for number, body in db.execute("SELECT id,body FROM scenes WHERE id>0 ORDER BY id"):
        path = folder / f"scene-{number:03}.md"
        date = timestamp(path)[0] if not path.is_symlink() and path.is_file() else None
        entries.append((f"scene-{number}",f"シーン {number}",body,date,True))
    result = []
    for key, fallback, raw, date, estimated in sorted(entries, key=lambda e: (
            e[3] or datetime.min.replace(tzinfo=timezone.utc), e[0] if e[3] else "")):
        text = clean(raw).lstrip("\ufeff\r\n")
        first, _, rest = text.partition("\n")
        heading = re.fullmatch(r"#{1,6}\s+(.+)", first.strip())
        label = heading[1].strip() if heading else fallback
        body = rest if heading else text
        if not body.strip():
            continue
        result.append(dict(id=key,title=label,body=body,version=manuscripts.version(raw),
                           date=date.isoformat() if date else None,estimated=estimated))
    return result


def page(title, body):
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ja" lang="ja">
<head><title>{escape(title)}</title><link rel="stylesheet" type="text/css" href="book.css"/></head>
<body>{body}</body></html>'''


def prose(text):
    parts = []
    for line in text.splitlines():
        if not line.strip():
            continue
        heading = re.fullmatch(r"(#{1,6})\s+(.+)",line.strip())
        if heading:
            n = max(2, len(heading[1]))
            parts.append(f"<h{n}>{escape(heading[2])}</h{n}>")
        elif line.strip() in ("＊", "* * *", "***", "---"):
            parts.append('<p class="break">＊</p>')
        else:
            parts.append(f"<p>{escape(line)}</p>")
    return "\n".join(parts)


def build(title, author, items):
    identifier = "urn:uuid:" + str(uuid4())
    modified = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    creator = f"<dc:creator>{escape(author)}</dc:creator>" if author else ""
    byline = f"<p>{escape(author)}</p>" if author else ""
    docs = [("title",page(title,f'<div class="title"><h1>{escape(title)}</h1>{byline}</div>'))]
    links = []
    for i, item in enumerate(items,1):
        name = f"chapter-{i:03}"
        label = escape(item["title"])
        links.append(f'<li><a href="{name}.xhtml">{label}</a></li>')
        docs.append((name,page(item["title"],f'<h1>{label}</h1>'+prose(item["body"]))))
    nav = '<nav epub:type="toc" id="toc"><h1>目次</h1><ol>'+''.join(links)+'</ol></nav>'
    docs.insert(1,("nav",page("目次",nav)))
    manifest, spine = [], []
    out = BytesIO()
    with ZipFile(out,"w",compression=ZIP_DEFLATED) as book:
        book.writestr("mimetype","application/epub+zip",compress_type=ZIP_STORED)
        book.writestr("META-INF/container.xml",CONTAINER)
        book.writestr("EPUB/book.css",CSS)
        for name, content in docs:
            extra = ' properties="nav"' if name=="nav" else ""
            manifest.append(f'<item id="{name}" href="{name}.xhtml" media-type="application/xhtml+xml"{extra}/>')
            spine.append(f'<itemref idref="{name}"/>')
            book.writestr("EPUB/"+name+".xhtml",content)
        book.writestr("EPUB/book.opf",f'''<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="ja">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">{identifier}</dc:identifier><dc:title>{escape(title)}</dc:title>
<dc:language>ja</dc:language>{creator}<meta property="dcterms:modified">{modified}</meta></metadata>
<manifest><item id="css" href="book.css" media-type="text/css"/>{''.join(manifest)}</manifest>
<spine>{''.join(spine)}</spine></package>''')
    return out.getvalue()


def handle(root, db, route, payload):
    items = chapters(root, db)
    if route == "/epub/contents":
        row = db.execute("SELECT title FROM work LIMIT 1").fetchone()
        return dict(title=row[0] if row else "無題の作品",
                    items=[{k:v for k,v in c.items() if k!="body"} for c in items])
    title, author, selected = payload.get("title"), payload.get("author",""), payload.get("items")
    if not all(isinstance(s,str) and len(s)<=200 for s in (title,author)) or not clean(title).strip():
        raise ValueError("書名は必須です。書名と著者名は各200字以内です。")
    available = {item["id"]:item for item in items}
    if not isinstance(selected,list) or not selected:
        raise ValueError("収録する原稿を選んでください。")
    ordered = []
    for choice in selected:
        key = choice.get("id") if isinstance(choice,dict) else None
        item = available.pop(key,None) if isinstance(key,str) else None
        if not item or choice.get("version")!=item["version"]:
            raise ValueError("原稿が変更されています。出力画面を開き直してください。")
        ordered.append(item)
    return build(clean(title).strip(),clean(author).strip(),ordered)
