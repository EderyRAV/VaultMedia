import os
import re
import threading
import subprocess
import platform
import time
import json
from flask import Blueprint, request, jsonify, send_file, Response, abort, make_response
from config import Config
from core.state import state
from core.scanner import scan_media, scan_media_generator, ScannerCache
from core.jobs import make_thumb, make_preview

media_bp = Blueprint('media', __name__)


@media_bp.route('/api/files_stream')
def api_files_stream():
    """Envía los archivos al frontend en tiempo real por lotes (Server-Sent Events)"""
    if not state.unlocked:
        return Response("event: error\ndata: locked\n\n", mimetype="text/event-stream")

    def generate():
        try:
            # Si ya hay caché reciente, enviarla en pequeños lotes de 50 para no ahogar al navegador
            if ScannerCache.files and (time.time() - ScannerCache.last_update < Config.CACHE_TTL):
                files_to_send = ScannerCache.files
                for i in range(0, len(files_to_send), 50):
                    batch = files_to_send[i:i + 50]
                    yield f"data: {json.dumps(batch)}\n\n"
            else:
                # Si no hay caché, escanear en tiempo real y enviar en bloques de 50
                batch = []
                all_files = []
                for f in scan_media_generator():
                    batch.append(f)
                    all_files.append(f)
                    if len(batch) >= 50:
                        yield f"data: {json.dumps(batch)}\n\n"
                        batch = []

                if batch:
                    yield f"data: {json.dumps(batch)}\n\n"

                # Guardar en caché al finalizar el escaneo profundo
                ScannerCache.files = all_files
                ScannerCache.last_update = time.time()

            yield "event: done\ndata: {}\n\n"
        except Exception as e:
            print(f"[Error de Streaming] {e}")
            yield "event: error\ndata: {}\n\n"

    # Cabeceras CRÍTICAS para evitar que Flask o el SO retengan el flujo
    return Response(generate(), mimetype="text/event-stream", headers={
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no"
    })


@media_bp.route('/api/files')
def api_files():
    """Endpoint clásico de respaldo en caso de que el navegador bloquee el EventSource"""
    if not state.unlocked:
        return jsonify({"ok": False, "files": []})
    return jsonify({"ok": True, "files": scan_media()})


@media_bp.route('/api/rename', methods=['POST'])
def api_rename():
    if not state.unlocked: return jsonify({"ok": False, "msg": "No autorizado"})
    data = request.json or {}
    fid = data.get("fid", "")
    new_name = data.get("name", "").strip()

    if not fid or not new_name: return jsonify({"ok": False, "msg": "Datos incompletos"})
    if not re.match(r'^[\w\s.\-_()\[\]]+$', new_name, re.UNICODE): return jsonify(
        {"ok": False, "msg": "Nombre contiene caracteres no permitidos"})

    files = scan_media()
    match = next((f for f in files if f["id"] == fid), None)
    if not match: return jsonify({"ok": False, "msg": "Archivo no encontrado"})

    old_path = Config.VAULT_DIR / match["path"].replace("/", os.sep)
    if '.' not in new_name: new_name += match["ext"]
    new_path = old_path.parent / new_name

    if new_path.exists() and new_path != old_path: return jsonify(
        {"ok": False, "msg": "Ya existe un archivo con ese nombre"})

    try:
        old_path.rename(new_path)
        scan_media(force=True)
        for d, ext in [("thumbs", ".jpg"), ("previews", ".webm")]:
            p = Config.DATA_DIR / d / f"{fid}{ext}"
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "msg": str(e)})


@media_bp.route('/api/open_folder', methods=['POST'])
def api_open_folder():
    if not state.unlocked: return jsonify({"ok": False, "msg": "No autorizado"})
    fid = request.json.get("fid")
    if not fid: return jsonify({"ok": False, "msg": "ID no proporcionado"})

    files = scan_media()
    match = next((f for f in files if f["id"] == fid), None)
    if not match: return jsonify({"ok": False, "msg": "Archivo no encontrado"})

    abs_path = match["abs_path"]
    try:
        if platform.system() == "Windows":
            subprocess.Popen(f'explorer /select,"{abs_path}"')
        elif platform.system() == "Darwin":
            subprocess.Popen(["open", "-R", abs_path])
        else:
            subprocess.Popen(["xdg-open", os.path.dirname(abs_path)])
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "msg": str(e)})


@media_bp.route('/media/<path:filepath>')
def serve_media(filepath):
    if not state.unlocked: abort(403)
    full = Config.VAULT_DIR / filepath.replace("/", os.sep)
    try:
        full.resolve().relative_to(Config.VAULT_DIR.resolve())
    except ValueError:
        abort(403)
    if not full.is_file(): abort(404)

    ext = full.suffix.lower()
    mime = Config.MIME.get(ext, 'application/octet-stream')
    size = full.stat().st_size
    rng = request.headers.get('Range')

    if rng:
        try:
            r = rng.replace('bytes=', '').split('-')
            start = int(r[0])
            end = int(r[1]) if r[1] else size - 1
            end = min(end, size - 1)
            length = end - start + 1

            def gen():
                with open(full, 'rb') as f:
                    f.seek(start)
                    rem = length
                    while rem > 0:
                        c = f.read(min(Config.CHUNK_READ, rem))
                        if not c: break
                        yield c
                        rem -= len(c)

            resp = Response(gen(), 206, mimetype=mime, direct_passthrough=True)
            resp.headers.update({'Content-Range': f'bytes {start}-{end}/{size}', 'Accept-Ranges': 'bytes',
                                 'Content-Length': str(length), 'Content-Type': mime})
            return resp
        except Exception:
            pass

    resp = send_file(str(full), mimetype=mime)
    resp.headers['Accept-Ranges'] = 'bytes'
    resp.headers['Content-Length'] = str(size)
    return resp


@media_bp.route('/thumb/<fid>')
def serve_thumb(fid):
    if not state.unlocked: abort(403)
    if not all(c in '0123456789abcdef' for c in fid): abort(400)
    tp = Config.DATA_DIR / "thumbs" / f"{fid}.jpg"
    if not tp.exists():
        files = scan_media()
        match = next((f for f in files if f["id"] == fid), None)
        if not match: abort(404)
        fp = Config.VAULT_DIR / match["path"].replace("/", os.sep)
        tp = make_thumb(fp, fid, match["type"])
        if not tp: abort(404)
    return send_file(str(tp), mimetype='image/jpeg')


@media_bp.route('/preview/<fid>')
def serve_preview(fid):
    if not state.unlocked: abort(403)
    if not all(c in '0123456789abcdef' for c in fid): abort(400)
    pp = Config.DATA_DIR / "previews" / f"{fid}.webm"
    if pp.exists(): return send_file(str(pp), mimetype='video/webm')
    if fid in state.preview_generating: return make_response(jsonify({"status": "generating"}), 202)

    files = scan_media()
    match = next((f for f in files if f["id"] == fid), None)
    if not match or match["type"] != "video": abort(404)

    def gen_bg():
        state.preview_generating.add(fid)
        try:
            make_preview(Config.VAULT_DIR / match["path"].replace("/", os.sep), fid)
        finally:
            state.preview_generating.discard(fid)

    threading.Thread(target=gen_bg, daemon=True).start()
    return make_response(jsonify({"status": "generating"}), 202)


@media_bp.route('/preview/status/<fid>')
def preview_status(fid):
    if not state.unlocked: abort(403)
    if not all(c in '0123456789abcdef' for c in fid): abort(400)
    pp = Config.DATA_DIR / "previews" / f"{fid}.webm"
    return jsonify({"ready": pp.exists(), "generating": fid in state.preview_generating})