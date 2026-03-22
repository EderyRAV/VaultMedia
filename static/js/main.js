import { api, startHeartbeat, LS, getTags, saveTags } from './api.js';
import { loadFiles, render, resetRender, playById, openInOS, copyPath, setView, renderCatList, catSelect, catToggleChk, toggleCatSelAll, clearCatSelection, catRename, catApplyTag } from './ui.js';
import { togglePlay, cleanupPlayer, vidEl } from './player.js';

// Exponer funciones al HTML global (window)
window.playById = playById;
window.openInOS = openInOS;
window.copyPath = copyPath;
window.togglePlay = togglePlay;
window.render = render;
window.resetRender = resetRender;
window.setView = setView;

// Catálogo
window.renderCatList = renderCatList;
window.catSelect = catSelect;
window.catToggleChk = catToggleChk;
window.toggleCatSelAll = toggleCatSelAll;
window.clearCatSelection = clearCatSelection;
window.catRename = catRename;
window.catApplyTag = catApplyTag;

let serverStatus = {};

window.doUnlock = async () => {
    const pwd = document.getElementById('pwd').value;
    if (!pwd) return;
    const btn = document.getElementById('unlock-btn');
    btn.disabled = true; btn.textContent = 'VERIFICANDO...';

    const r = await api('/api/unlock', { method: 'POST', body: JSON.stringify({ password: pwd }) });
    if (!r.ok) {
        document.getElementById('lock-msg').textContent = r.msg;
        document.getElementById('lock-msg').style.color = '#e63946';
        btn.disabled = false; btn.textContent = 'DESBLOQUEAR';
        return;
    }

    document.getElementById('prog-wrap').style.display = 'block';
    const pollTimer = setInterval(async () => {
        const p = await api('/api/progress/' + r.task_id);
        document.getElementById('prog-bar').style.width = p.pct + '%';
        document.getElementById('prog-lbl').textContent = p.msg;
        if (p.done) {
            clearInterval(pollTimer);
            if (p.error) {
                document.getElementById('lock-msg').textContent = p.msg;
                document.getElementById('lock-msg').style.color = '#e63946';
                btn.disabled = false; btn.textContent = 'DESBLOQUEAR';
            } else {
                document.getElementById('lock').style.display = 'none';
                document.getElementById('app').style.display = 'block';
                if (serverStatus.enable_encryption || serverStatus.require_auth) startHeartbeat();
                loadFiles();
            }
        }
    }, 300);
};

window.doSetup = async () => {
    const pwd = document.getElementById('pwd').value;
    if (!pwd) { alert("Ingresa una contraseña para proteger la colección."); return; }
    const r = await api('/api/set_password', { method: 'POST', body: JSON.stringify({ password: pwd }) });
    if (r.ok) {
        document.getElementById('lock').style.display = 'none';
        document.getElementById('app').style.display = 'block';
        if (serverStatus.enable_encryption || serverStatus.require_auth) startHeartbeat();
        loadFiles();
    } else {
        alert(r.msg);
    }
};

window.doLock = async () => {
    if (!confirm('¿Bloquear y asegurar la colección?')) return;
    const r = await api('/api/lock', { method: 'POST' });
    if (r.ok) location.reload();
};

window.closeModal = () => {
    document.getElementById('modal').classList.remove('show');
    cleanupPlayer();
};

window.setLayout = (l, btn) => {
    const s = LS.get('vm_settings', {});
    s.layout = l;
    LS.set('vm_settings', s);
    document.querySelectorAll('.vsw').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    resetRender();
};

// Controles del Reproductor Modal
window.skipTime = (s) => {
    if (!vidEl) return;
    vidEl.currentTime = Math.max(0, Math.min(vidEl.duration || 0, vidEl.currentTime + s));
};
window.toggleMute = () => {
    if (!vidEl) return;
    vidEl.muted = !vidEl.muted;
    document.getElementById('vol-fill').style.width = vidEl.muted ? '0%' : (vidEl.volume * 100) + '%';
};
window.volSeek = (e) => {
    const r = document.getElementById('vol-track').getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    if (vidEl) { vidEl.volume = p; vidEl.muted = false; }
    document.getElementById('vol-fill').style.width = (p * 100) + '%';
    LS.set('vm_volume', p);
};
window.seekStart = (e) => {
    if (!vidEl) return;
    const seek = ev => {
        const r = document.getElementById('prog-track').getBoundingClientRect();
        const p = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
        vidEl.currentTime = p * vidEl.duration;
        document.getElementById('prog-fill').style.width = (p * 100) + '%';
    };
    seek(e);
    const up = () => { document.removeEventListener('mousemove', seek); document.removeEventListener('mouseup', up); };
    document.addEventListener('mousemove', seek);
    document.addEventListener('mouseup', up);
};
window.seekHover = (e) => {
    if (!vidEl || !vidEl.duration) return;
    const r = document.getElementById('prog-track').getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const t = document.getElementById('time-tip');
    t.style.display = 'block';
    t.style.left = (p * 100) + '%';

    const s = p * vidEl.duration;
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sc = Math.floor(s % 60);
    t.textContent = h > 0 ? h + ':' + String(m).padStart(2, '0') + ':' + String(sc).padStart(2, '0') : m + ':' + String(sc).padStart(2, '0');
};
window.hideTooltip = () => { document.getElementById('time-tip').style.display = 'none'; };
window.toggleFS = () => {
    const el = document.getElementById('modal-wrap');
    if (!document.fullscreenElement) el.requestFullscreen?.();
    else document.exitFullscreen?.();
};

// Modales Panel
window.openCatalog = () => {
    document.getElementById('catalog-view').classList.add('show');
    renderCatList();
};
window.closeCatalog = () => { document.getElementById('catalog-view').classList.remove('show'); resetRender(); };

window.openSettings = () => { document.getElementById('settings-panel').classList.add('show'); };
window.closeSettings = () => { document.getElementById('settings-panel').classList.remove('show'); };

window.openTagManager = () => {
    document.getElementById('tag-panel').classList.add('show');
    renderTags();
};
window.closeTagManager = () => { document.getElementById('tag-panel').classList.remove('show'); resetRender(); };

// Gestión Básica Etiquetas
function renderTags() {
    const tags = getTags();
    const list = document.getElementById('tag-list');
    list.innerHTML = Object.entries(tags).map(([id, t]) => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:10px; background:var(--s1); margin-bottom:8px; border-radius:8px;">
            <div style="font-weight:600; color:${t.color};">${t.name}</div>
            <button onclick="window.deleteTag('${id}')" style="background:transparent; border:none; color:red; cursor:pointer;">&#x2715;</button>
        </div>
    `).join('') || '<div style="color:var(--muted); font-size:12px;">Sin etiquetas creadas.</div>';
}
window.createTag = () => {
    const inp = document.getElementById('new-tag-name');
    const name = inp.value.trim();
    if(!name) return;
    const tags = getTags();
    const colors =['#C5A059', '#D4AF37', '#8a6d3b', '#6b5322']; // Paleta dorada
    tags['tag_'+Date.now()] = { name, color: colors[Math.floor(Math.random()*colors.length)] };
    saveTags(tags);
    inp.value = '';
    renderTags();
};
window.deleteTag = (id) => {
    if(!confirm("¿Eliminar etiqueta?")) return;
    const tags = getTags();
    delete tags[id];
    saveTags(tags);
    renderTags();
};

async function init() {
    const s = await api('/api/status');
    if (!s) return;
    serverStatus = s;

    document.getElementById('st-h').textContent = s.hidden_count;
    document.getElementById('st-d').textContent = s.vault_dir.split(/[\\\/]/).pop() || s.vault_dir;
    document.getElementById('stat-row').style.display = 'flex';

    if (!s.enable_encryption) {
        document.getElementById('lock-btn').style.display = 'none';
    }

    if (!s.has_map && s.hidden_count === 0 && s.visible_count === 0 && (s.require_auth || s.enable_encryption)) {
        document.getElementById('setup-btn').style.display = 'block';
        document.getElementById('unlock-btn').style.display = 'none';
    }

    if (s.unlocked || (!s.require_auth && !s.needs_decryption)) {
        document.getElementById('lock').style.display = 'none';
        document.getElementById('app').style.display = 'block';
        if (s.enable_encryption || s.require_auth) startHeartbeat();

        const layout = LS.get('vm_settings', {}).layout || 'grid';
        document.querySelectorAll('.vsw').forEach(b => b.classList.remove('active'));
        document.getElementById('vsw-' + layout)?.classList.add('active');

        loadFiles();
    } else {
        document.getElementById('lock').style.display = 'flex';
        // Remover overlay de carga inicial si se bloquea
        document.getElementById('loader-overlay').style.opacity = '0';
        document.getElementById('loader-overlay').style.pointerEvents = 'none';

        if (s.needs_decryption) {
            const msg = document.getElementById('lock-msg');
            msg.textContent = "Modo sin encriptación activo. Ingresa la clave para desencriptar y liberar archivos.";
            msg.style.color = "var(--acc)";
        }
    }
}

document.addEventListener('DOMContentLoaded', init);