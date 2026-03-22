import json
from config import Config
from core.state import state

def _xor(data: bytes, key: bytes) -> bytes:
    if not key:
        key = b"novault"
    return bytes(b ^ key[i % len(key)] for i, b in enumerate(data))

def load_map() -> dict:
    if not Config.MAP_FILE.exists():
        return {}
    raw = Config.MAP_FILE.read_bytes()
    key = state.pwd_hash.encode() if state.pwd_hash else b"novault"
    try:
        return json.loads(_xor(raw, key).decode('utf-8'))
    except Exception:
        return {}

def save_map(m: dict):
    key = state.pwd_hash.encode() if state.pwd_hash else b"novault"
    Config.MAP_FILE.write_bytes(_xor(json.dumps(m).encode('utf-8'), key))

def get_pwd_hash() -> str | None:
    ph = Config.DATA_DIR / "pwd_hash.txt"
    return ph.read_text().strip() if ph.exists() else None

def set_pwd_hash(h: str):
    Config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    (Config.DATA_DIR / "pwd_hash.txt").write_text(h)