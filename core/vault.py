import hashlib
import secrets
from config import Config
from core.state import state
from core.crypt import load_map, save_map, get_pwd_hash, set_pwd_hash
from core.scanner import scan_media


def do_unlock(tid: str, pwd: str, prog_cb=None):
    h = hashlib.sha256(pwd.encode()).hexdigest()
    stored = get_pwd_hash()

    if stored and stored != h:
        if prog_cb: prog_cb(tid, 100, "Contraseña incorrecta", True, True)
        return

    state.pwd_hash = h
    if not stored: set_pwd_hash(h)

    if prog_cb: prog_cb(tid, 20, "Cargando mapa...")

    m = load_map()
    files = list(Config.VAULT_DIR.rglob(f"*{Config.HIDDEN_EXT}"))
    total = len(files)

    for i, f in enumerate(files):
        if prog_cb: prog_cb(tid, 20 + int(70 * i / max(total, 1)), f"Restaurando {i + 1}/{total}...")
        info = m.get(f.name)
        if not info: continue
        orig = Config.VAULT_DIR / info["orig"]
        orig.parent.mkdir(parents=True, exist_ok=True)
        try:
            f.rename(orig)
        except Exception:
            pass

    scan_media(force=True)  # Actualizar caché tras mover archivos
    if prog_cb: prog_cb(tid, 100, "Desbloqueado", True, False)
    state.unlocked = True


def do_lock(tid: str, prog_cb=None):
    if not Config.ENABLE_ENCRYPTION:
        if prog_cb: prog_cb(tid, 100, "Encriptación deshabilitada en config", True, False)
        state.unlocked = False
        return

    files = [f for f in Config.VAULT_DIR.rglob("*") if f.is_file() and f.suffix.lower() in Config.ALL_EXT]
    m = load_map()
    total = len(files)
    new_map = {}

    for i, f in enumerate(files):
        if prog_cb: prog_cb(tid, int(90 * i / max(total, 1)), f"Ocultando {i + 1}/{total}...")

        hidden = secrets.token_hex(12) + Config.HIDDEN_EXT
        rel_path = str(f.relative_to(Config.VAULT_DIR)).replace("\\", "/")

        existing_tags = {}
        for k, v in m.items():
            if v.get("orig") == rel_path and "tags" in v:
                existing_tags = v["tags"]
                break

        info = {"orig": rel_path, "tags": existing_tags}
        try:
            f.rename(Config.VAULT_DIR / hidden)
            new_map[hidden] = info
        except Exception:
            pass

    save_map(new_map)
    scan_media(force=True)
    if prog_cb: prog_cb(tid, 100, "Bloqueado", True, False)
    state.unlocked = False
    state.pwd_hash = None