import time
import hashlib
from flask import Blueprint, request, jsonify
from config import Config
from core.state import state
from core.crypt import set_pwd_hash, get_pwd_hash
from core.vault import do_unlock, do_lock
from core.jobs import run_task

auth_bp = Blueprint('auth', __name__)


@auth_bp.route('/api/status')
def api_status():
    hidden = sum(1 for f in Config.VAULT_DIR.rglob(f"*{Config.HIDDEN_EXT}") if f.is_file())
    visible = sum(1 for f in Config.VAULT_DIR.rglob("*") if f.is_file() and f.suffix.lower() in Config.ALL_EXT)

    # Lógica de transición: Si no hay encriptación activada, pero hay archivos ocultos, forzar auth una vez.
    needs_decryption = (not Config.ENABLE_ENCRYPTION) and (hidden > 0)
    require_auth = Config.REQUIRE_AUTH or needs_decryption

    # Si no requiere auth ni desencriptar, desbloquear automáticamente
    if not require_auth and hidden == 0:
        state.unlocked = True

    return jsonify({
        "unlocked": state.unlocked,
        "hidden_count": hidden,
        "visible_count": visible,
        "has_map": Config.MAP_FILE.exists(),
        "vault_dir": str(Config.VAULT_DIR),
        "require_auth": require_auth,
        "needs_decryption": needs_decryption,
        "enable_encryption": Config.ENABLE_ENCRYPTION
    })


@auth_bp.route('/api/heartbeat', methods=['POST'])
def api_heartbeat():
    if state.unlocked:
        state.last_heartbeat = time.time()
    return jsonify({"ok": True})


@auth_bp.route('/api/unlock', methods=['POST'])
def api_unlock():
    pwd = request.json.get("password", "")
    if not pwd: return jsonify({"ok": False, "msg": "Sin contraseña"})
    state.last_heartbeat = time.time()
    tid = run_task(do_unlock, pwd)
    return jsonify({"ok": True, "task_id": tid})


@auth_bp.route('/api/lock', methods=['POST'])
def api_lock():
    if not state.unlocked: return jsonify({"ok": False, "msg": "No desbloqueado"})
    tid = run_task(do_lock)
    return jsonify({"ok": True, "task_id": tid})


@auth_bp.route('/api/set_password', methods=['POST'])
def api_set_password():
    pwd = request.json.get("password", "")
    if not pwd: return jsonify({"ok": False, "msg": "Sin contraseña"})
    h = hashlib.sha256(pwd.encode()).hexdigest()
    set_pwd_hash(h)
    state.pwd_hash = h
    state.unlocked = True
    state.last_heartbeat = time.time()
    return jsonify({"ok": True})


@auth_bp.route('/api/progress/<task_id>')
def api_progress(task_id):
    p = state.progress.get(task_id, {"pct": 0, "msg": "...", "done": False, "error": False})
    return jsonify(p)