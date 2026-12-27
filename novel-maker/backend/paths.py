"""Installed application resources, independent of the active story directory."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = ROOT / "sql/schema.sql"
IMPORT_SQL = ROOT / "sql/import.sql"
PORTAL = ROOT / "portal"
