import subprocess
import threading
import time
import secrets
from pathlib import Path
from config import Config
from core.state import state
from core.vault import do_lock

def has_ffmpeg():
    try:
        subprocess.run(['ffmpeg', '-version'], capture_output=True, timeout=5)
        return True
    except Exception: return False

FFMPEG = has_ffmpeg()

def make_thumb(file_path: Path, fid: str, ftype: str) -> Path | None:
    out = Config.DATA_DIR / "thumbs" / f"{fid}.jpg"
    if out.exists(): return out
    if not FFMPEG: return None
    try:
        if ftype == 'video':
            for ss in ['00:00:03', '00:00:00']:
                subprocess.run(['ffmpeg', '-y', '-ss', ss, '-i', str(file_path), '-vframes', '1',
                                '-vf', 'scale=320:-2', '-q:v', '5', str(out)], capture_output=True, timeout=Config.FFMPEG_TIMEOUT)
                if out.exists(): return out
        elif ftype == 'image':
            subprocess.run(['ffmpeg', '-y', '-i', str(file_path), '-vf', 'scale=320:-2',
                            '-q:v', '5', str(out)], capture_output=True, timeout=Config.FFMPEG_TIMEOUT)
            if out.exists(): return out
    except Exception: pass
    return None

def make_preview(file_path: Path, fid: str) -> Path | None:
    out = Config.DATA_DIR / "previews" / f"{fid}.webm"
    if out.exists(): return out
    if not FFMPEG: return None
    dur = 20
    try:
        r = subprocess.run(['ffprobe', '-v', 'quiet', '-show_entries', 'format=duration',
                            '-of', 'csv=p=0', str(file_path)], capture_output=True, text=True, timeout=Config.FFMPEG_TIMEOUT)
        dur = min(float(r.stdout.strip()), 60) if r.stdout.strip() else 20
    except Exception: pass
    seg = dur / 6
    pts =[(i * seg) for i in range(6)]
    tmp = Config.DATA_DIR / "previews" / f"{fid}_tmp.webm"
    try:
        filt = "+".join([f"between(t,{p:.1f},{p+2.5:.1f})" for p in pts])
        subprocess.run(['ffmpeg', '-y', '-i', str(file_path), '-vf',
                        f"select='{filt}',setpts=N/FRAME_RATE/TB,scale=320:-2",
                        '-an', '-c:v', 'libvpx', '-b:v', '150k', '-r', '12', str(tmp)],
                       capture_output=True, timeout=Config.FFMPEG_TIMEOUT * 2)
        if tmp.exists():
            tmp.rename(out)
            return out
    except Exception: pass
    finally:
        if tmp.exists():
            try: tmp.unlink()
            except Exception: pass
    return None

def _task_id(): return secrets.token_hex(8)

def _prog(tid, pct, msg, done=False, error=False):
    state.progress[tid] = {"pct": pct, "msg": msg, "done": done, "error": error}

def run_task(fn, *args):
    tid = _task_id()
    _prog(tid, 0, "Iniciando...")
    def run():
        try: fn(tid, *args, prog_cb=_prog)
        except Exception as e: _prog(tid, 100, str(e), True, True)
    threading.Thread(target=run, daemon=True).start()
    return tid

def heartbeat_monitor():
    while True:
        time.sleep(5)
        # Solo auto-bloquea si la autenticación Y la encriptación están activas
        if Config.REQUIRE_AUTH and Config.ENABLE_ENCRYPTION:
            if state.unlocked and (time.time() - state.last_heartbeat > Config.HEARTBEAT_TIMEOUT):
                print("[Seguridad] Latido perdido. Bloqueando la bóveda automáticamente...")
                do_lock("auto_lock", prog_cb=None)

threading.Thread(target=heartbeat_monitor, daemon=True).start()