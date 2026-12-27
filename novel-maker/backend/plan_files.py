"""Back up affected manuscript files together with the SQLite snapshot."""
from contextlib import closing
from pathlib import Path
import os
import re
import sqlite3
import tempfile

from backend import manuscripts


def location(directory, name):
    if Path(name).name != name:
        raise ValueError("原稿名を確認してください。")
    base = directory / "manuscript"
    if manuscripts.NAME.fullmatch(name):
        base = base / "rewrite"
    elif not re.fullmatch(r"scene-\d+\.md", name):
        raise ValueError("対象外のファイルです。")
    path = base / name
    if any(p.is_symlink() for p in (directory/"manuscript",base,path)):
        raise ValueError("原稿のリンクは変更できません。")
    return path


def write(path, content):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        temp = Path(tmp.name)
    try:
        temp.write_bytes(content)
        os.replace(temp,path)
    finally:
        temp.unlink(missing_ok=True)


def attach(snapshot, files):
    if not files:
        return
    with closing(sqlite3.connect(snapshot)) as archive, archive:
        archive.execute("CREATE TABLE plan_files(name TEXT PRIMARY KEY, original BLOB, expected BLOB, modified INTEGER)")
        archive.executemany("INSERT INTO plan_files VALUES(?,?,?,?)",
                            [(path.name,*entry[:3]) for path,entry in files.items()])


def restore(source, directory):
    files = {}
    if source.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='plan_files'").fetchone():
        for name, original, expected, modified in source.execute("SELECT * FROM plan_files"):
            path=location(directory,name)
            if not path.is_file() or path.read_bytes()!=expected:
                raise ValueError(f"{name} が変更されています。上書きを防ぐため復元を中止しました。")
            files[path]=(expected,original,path.stat().st_mtime_ns,modified)
    return files


def finish(db, files, check=None):
    changed=[]
    try:
        for path,entry in files.items():
            old,new,stamp=entry[:3]
            if path.is_symlink() or path.read_bytes()!=old:
                raise ValueError("原稿が更新されたため適用を中止しました。")
            write(path,new)
            changed.append((path,old,stamp))
            if len(entry)==4:
                os.utime(path,ns=(entry[3],entry[3]))
        if check:
            check()
        db.commit()
    except BaseException:
        db.rollback()
        for path,old,stamp in reversed(changed):
            write(path,old)
            os.utime(path,ns=(stamp,stamp))
        raise
