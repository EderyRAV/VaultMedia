import hashlib
import subprocess
import time
from pathlib import Path
from config import Config
from core.crypt import load_map

class ScannerCache:
    files =[]
    last_update = 0

def fmt_size(n):
    for u in['B', 'KB', 'MB', 'GB', 'TB']:
        if n < 1024:
            return f"{n:.1f} {u}"
        n /= 1024
    return f"{n:.1f} PB"

def scan_media_generator():
    """Generador que devuelve archivos uno a uno para streaming en tiempo real y seguro."""
    try:
        m = load_map()
        tags_map = {v["orig"]: v.get("tags", {}) for v in m.values()}
    except Exception:
        tags_map = {}

    try:
        # Exploración segura del directorio
        for f in Config.VAULT_DIR.rglob("*"):
            if not f.is_file(): continue
            ext = f.suffix.lower()
            if ext not in Config.ALL_EXT: continue

            ftype = next((k for k, v in Config.MEDIA_EXT.items() if ext in v), "other")
            try:
                stat = f.stat()
            except Exception:
                continue

            rel = str(f.relative_to(Config.VAULT_DIR)).replace("\\", "/")
            fid = hashlib.md5(rel.encode()).hexdigest()
            file_tags = tags_map.get(rel, {})

            yield {
                "id": fid, "path": rel, "name": f.name, "stem": f.stem,
                "ext": ext, "type": ftype, "size": stat.st_size,
                "modified": stat.st_mtime, "size_str": fmt_size(stat.st_size),
                "is_high_res": False, # Desactivado temporalmente para extrema rapidez
                "tags": file_tags,
                "abs_path": str(f.resolve())
            }
    except Exception as e:
        print(f"[Scanner Error] Problema al leer directorio: {e}")

def scan_media(force=False):
    """Escaneo clásico para operaciones asíncronas"""
    if not force and ScannerCache.files and (time.time() - ScannerCache.last_update < Config.CACHE_TTL):
        return ScannerCache.files

    result = list(scan_media_generator())
    ScannerCache.files = result
    ScannerCache.last_update = time.time()
    return result