"""Shared paths and limits for the local NOCTIS application."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATABASE = ROOT / "data" / "noctis.db"
DEFAULT_PORT = 8001
MAX_BYTES = 16 * 1024 * 1024
