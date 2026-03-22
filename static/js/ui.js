import { api, LS, getTags, saveTags } from './api.js';
import { setupPlayer, cleanupPlayer } from './player.js';
import { Playlist } from './playlist.js';

export let allFiles =[];
export let fileMap = new Map();
export let currentFile = null;
export let activeView = 'all';

let renderLimit = 50;
let observer = null;
let scrollObserver = null; // Previene duplicación del scroll infinito
let imageViewTimer = null;

export function formatTag(name) {
    if (name.includes(':')) {
        const parts = name.split(':');
        return `<b style="opacity:0.8; font-weight:700;">${parts[0]}:</b> ${parts.slice(1).join(':')}`;
    }
    return name;
}

export function loadFiles() {
    const loader = document.getElementById('loader-overlay');
    if (loader) {
        loader.style.opacity = '1';
        loader.style.pointerEvents = 'all';
    }

    allFiles =[];
    fileMap.clear();
    const c = document.getElementById('content');
    if(c) c.innerHTML = '';

    const hideLoader = () => {
        if (loader && loader.style.opacity === '1') {
            loader.style.opacity = '0';
            loader.style.pointerEvents = 'none';
            resetRender();
        }
    };

    const evtSource = new EventSource('/api/files_stream');

    evtSource.onmessage = function(event) {
        try {
            const batch = JSON.parse(event.data);
            batch.forEach(f => {
                allFiles.push(f);
                fileMap.set(f.id, f);
            });

            if (loader && loader.style.opacity === '1') {
                hideLoader();
            } else {
                const lbl = document.getElementById('cnt-lbl');
                if (lbl) lbl.textContent = getFilteredFiles().length + ' archivos';

                if (c && c.innerHTML.includes('Bóveda vacía') && allFiles.length > 0) {
                    resetRender();
                }
            }
        } catch (e) {
            console.error("Error parseando el bloque en tiempo real:", e);
        }
    };

    evtSource.addEventListener('done', function() {
        evtSource.close();
        hideLoader();
    });

    evtSource.addEventListener('error', async function(e) {
        console.warn("Conexión en tiempo real fallida, usando carga clásica en segundo plano...");
        evtSource.close();

        const r = await api('/api/files');
        if (r && r.ok) {
            allFiles = r.files ||[];
            fileMap.clear();
            allFiles.forEach(f => fileMap.set(f.id, f));
        }
        hideLoader();
    });
}

export function incrementPlayCount(fid) {
    const plays = LS.get('vm_plays', {});
    plays[fid] = (plays[fid] || 0) + 1;
    LS.set('vm_plays', plays);
}

export function setView(v, btn) {
    activeView = v;
    document.querySelectorAll('.tnb').forEach(b => b.classList.remove('active'));
    if(btn) btn.classList.add('active');
    resetRender();
}

export function getFilteredFiles() {
    const search = (document.getElementById('search')?.value || '').toLowerCase();
    const sort = document.getElementById('sort')?.value || 'name';
    const plays = LS.get('vm_plays', {});

    let files = allFiles.filter(f => {
        if (activeView === 'video' && f.type !== 'video') return false;
        if (activeView === 'image' && f.type !== 'image') return false;
        if (activeView === 'audio' && f.type !== 'audio') return false;
        if (activeView === 'top' && (plays[f.id] || 0) < 1) return false;
        if (search && !f.name.toLowerCase().includes(search)) return false;
        return true;
    });

    files.sort((a, b) => {
        if (sort === 'name') return a.name.localeCompare(b.name);
        if (sort === 'name_d') return b.name.localeCompare(a.name);
        if (sort === 'size_d') return b.size - a.size;
        if (sort === 'size_a') return a.size - b.size;
        if (sort === 'date_d') return b.modified - a.modified;
        if (sort === 'date_a') return a.modified - b.modified;
        if (sort === 'plays_d') return (plays[b.id] || 0) - (plays[a.id] || 0);
        return 0;
    });

    return files;
}

export function resetRender() {
    renderLimit = 50;
    const c = document.getElementById('content');
    if(!c) return;
    c.innerHTML = '';

    // SOLUCIÓN: Iniciar observer PRIMERO para que al inyectar el HTML lo reconozca de inmediato
    setupIntersectionObserver();
    renderChunk();
}

// Exportamos render igual a resetRender para evitar el SyntaxError
export const render = resetRender;

function renderChunk() {
    const c = document.getElementById('content');
    const layout = LS.get('vm_settings', {}).layout || 'grid';
    const files = getFilteredFiles();

    const lbl = document.getElementById('cnt-lbl');
    if(lbl) lbl.textContent = files.length + ' archivos';

    if (!files.length) {
        c.innerHTML = '<div style="text-align:center;padding:100px 20px;color:var(--muted);"><div style="font-size:60px;margin-bottom:20px;">📭</div><div style="font-family:var(--font-head);font-size:28px;color:var(--txt);">Bóveda vacía o sin resultados</div></div>';
        return;
    }

    const chunk = files.slice(0, renderLimit);
    const wc = layout === 'list' ? 'list-view' : 'grid-view';

    let container = c.querySelector(`.${wc}`);
    if (!container) {
        c.innerHTML = `<div class="${wc}"></div>`;
        container = c.querySelector(`.${wc}`);
    }

    const prevLimit = Math.max(0, renderLimit - 50);
    const newItems = chunk.slice(prevLimit);

    const html = newItems.map(f => buildCard(f, layout)).join('');
    container.insertAdjacentHTML('beforeend', html);

    // Como el observer ya fue creado en resetRender(), esto enganchará la imagen al instante
    const lazyImages = container.querySelectorAll('img.lazy:not(.observed)');
    lazyImages.forEach(img => {
        img.classList.add('observed');
        if (observer) observer.observe(img);
    });
}

function setupIntersectionObserver() {
    if(observer) observer.disconnect();
    if(scrollObserver) scrollObserver.disconnect();

    observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                const img = entry.target;
                if(img.dataset.src) {
                    img.src = img.dataset.src;
                    img.removeAttribute('data-src');
                    img.onload = () => img.classList.add('loaded');
                }
                observer.unobserve(img);
            }
        });
    }, { rootMargin: "300px" });

    const sentinel = document.getElementById('scroll-sentinel');
    scrollObserver = new IntersectionObserver((entries) => {
        if(entries[0].isIntersecting) {
            const files = getFilteredFiles();
            if (renderLimit < files.length) {
                renderLimit += 50;
                renderChunk();
            }
        }
    }, { rootMargin: "100px" });

    if(sentinel) scrollObserver.observe(sentinel);
}

function buildCard(f, layout) {
    const isGrid = layout === 'grid';
    const plays = LS.get('vm_plays', {})[f.id] || 0;
    const thumbUrl = `/thumb/${f.id}`;

    if (isGrid) {
        return `<div class="card" onclick="window.playById('${f.id}')">
            <img class="card-img lazy" data-src="${thumbUrl}" onerror="this.style.display='none'">
            <div class="card-ov">
                <div class="ov-name">${f.name}</div>
                <div style="font-size:11px; color:var(--muted); margin-top:4px; font-weight:600;">${f.size_str} • ${f.ext.toUpperCase()}</div>
            </div>
            ${plays > 0 ? `<div style="position:absolute;top:10px;left:10px;background:rgba(212,175,55,0.9);color:#fff;font-size:10px;font-weight:700;padding:4px 8px;border-radius:6px;box-shadow:0 2px 5px rgba(0,0,0,0.2);">▶ ${plays}</div>` : ''}
        </div>`;
    } else {
        return `<div class="list-card" onclick="window.playById('${f.id}')">
            <img class="lazy" data-src="${thumbUrl}" style="width:110px;height:70px;object-fit:cover;border-radius:10px;background:var(--s1)">
            <div style="flex:1;min-width:0;">
                <div style="font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${f.name}</div>
                <div style="font-size:12px;color:var(--muted);margin-top:6px;font-weight:500;">${f.size_str} • ${f.ext.toUpperCase()} ${plays > 0 ? `• ▶ ${plays}` : ''}</div>
            </div>
        </div>`;
    }
}

export function playById(fid) {
    const f = fileMap.get(fid);
    if (!f) return;
    currentFile = f;
    Playlist.addToHistory(f);
    clearTimeout(imageViewTimer);

    const url = '/media/' + f.path.replace(/\\/g, '/');
    const wrap = document.getElementById('modal-vid-wrap');
    document.getElementById('modal-title').textContent = f.name;

    wrap.querySelectorAll('video,img,.audio-player-ui').forEach(el => el.remove());
    cleanupPlayer();

    if (f.type === 'video') {
        const v = document.createElement('video');
        v.className = 'media-target';
        v.autoplay = true;
        v.appendChild(Object.assign(document.createElement('source'), { src: url }));
        wrap.insertBefore(v, document.getElementById('ctrl-bar'));
        setupPlayer(v, f, allFiles);
        document.getElementById('ctrl-bar').style.display = '';
    } else if (f.type === 'image') {
        const img = document.createElement('img');
        img.className = 'media-target';
        img.src = url;
        wrap.insertBefore(img, document.getElementById('ctrl-bar'));
        document.getElementById('ctrl-bar').style.display = 'none';

        imageViewTimer = setTimeout(() => {
            if (currentFile && currentFile.id === f.id) incrementPlayCount(f.id);
        }, 3000);

    } else if (f.type === 'audio') {
        const audioUi = document.createElement('div');
        audioUi.className = 'audio-player-ui';
        audioUi.innerHTML = `
            <div class="audio-icon">&#x1F3B5;</div>
            <div class="audio-title">${f.name}</div>
            <div style="color:var(--muted); font-size:14px; margin-bottom:20px;">${f.size_str} • ${f.ext.toUpperCase()}</div>
        `;
        const a = document.createElement('audio');
        a.autoplay = true;
        a.src = url;
        audioUi.appendChild(a);
        wrap.insertBefore(audioUi, document.getElementById('ctrl-bar'));
        setupPlayer(a, f, allFiles);
        document.getElementById('ctrl-bar').style.display = '';
    }

    renderModalFooter(f);
    document.getElementById('modal').classList.add('show');
}

function renderModalFooter(f) {
    const tagsH = f.tags ? Object.entries(f.tags).map(([id, t]) =>
        `<div class="tag-pill on" style="background:${t.color};border-color:${t.color}">${formatTag(t.name)}</div>`
    ).join('') : '';

    let extraBtns = `<button class="tag-add-btn" onclick="window.openInOS('${f.id}')">📂 Abrir en SO</button>`;
    if (f.type === 'video') {
        extraBtns += `<button class="tag-add-btn" style="color:var(--acc2);border-color:var(--acc2)" onclick="window.copyPath('${f.abs_path.replace(/\\/g, '\\\\')}')">⎘ Copiar Ruta de Video</button>`;
    }

    document.getElementById('modal-tags').innerHTML = tagsH + extraBtns;
    document.getElementById('modal-meta').innerHTML = `<span>${f.size_str}</span><span>${f.ext.toUpperCase()}</span>`;
}

export async function openInOS(fid) {
    const r = await api('/api/open_folder', { method: 'POST', body: JSON.stringify({ fid }) });
    if (!r.ok) alert("Error: " + r.msg);
}

export function copyPath(path) {
    navigator.clipboard.writeText(path).then(() => alert("Ruta copiada al portapapeles para procesar."));
}

/* ════════ CATÁLOGO REESCRITO DESDE CERO ════════ */
let catSelected = new Set();
let catActiveId = null;

export function renderCatList() {
    // SOLUCIÓN: Blindar la lectura de variables por si el HTML no ha cargado
    const searchEl = document.getElementById('cat-search');
    const typeEl = document.getElementById('cat-type-f');

    const search = searchEl ? searchEl.value.toLowerCase() : '';
    const type = typeEl ? typeEl.value : '';

    let files = allFiles.filter(f => {
        if(type && f.type !== type) return false;
        if(search && !f.name.toLowerCase().includes(search)) return false;
        return true;
    });

    const progEl = document.getElementById('cat-prog');
    if(progEl) progEl.textContent = `${files.length} archivos`;

    const html = files.map(f => `
        <div class="cat-item ${catActiveId === f.id ? 'active' : ''} ${catSelected.has(f.id) ? 'selected' : ''}"
             onclick="window.catSelect('${f.id}', event)">
            <input type="checkbox" style="width:16px; height:16px; accent-color:var(--acc);"
                   ${catSelected.has(f.id) ? 'checked' : ''}
                   onclick="event.stopPropagation(); window.catToggleChk('${f.id}')">
            <img src="/thumb/${f.id}" style="width:60px; height:40px; border-radius:6px; object-fit:cover;">
            <div style="flex:1; overflow:hidden;">
                <div style="font-size:12px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${f.name}</div>
                <div style="font-size:10px; color:var(--muted);">${f.size_str}</div>
            </div>
        </div>
    `).join('');

    const cf = document.getElementById('cat-files');
    if(cf) cf.innerHTML = html;
}

export function catSelect(fid, e) {
    if (e && e.shiftKey && catActiveId) {
        catSelected.add(fid);
    } else {
        catActiveId = fid;
    }
    renderCatList();
    renderCatWorkspace();
}

export function catToggleChk(fid) {
    if (catSelected.has(fid)) catSelected.delete(fid);
    else catSelected.add(fid);
    renderCatList();
    renderCatWorkspace();
}

export function toggleCatSelAll(chk) {
    if(chk.checked) {
        const typeEl = document.getElementById('cat-type-f');
        const type = typeEl ? typeEl.value : '';
        allFiles.forEach(f => { if(!type || f.type === type) catSelected.add(f.id); });
    } else {
        catSelected.clear();
    }
    renderCatList();
    renderCatWorkspace();
}

function renderCatWorkspace() {
    const empty = document.getElementById('cat-ws-empty');
    const content = document.getElementById('cat-ws-content');

    if(!empty || !content) return;

    if (catSelected.size > 1) {
        empty.style.display = 'none';
        content.style.display = 'block';
        content.innerHTML = `
            <div style="font-family:var(--font-head); font-size:24px; color:var(--acc); margin-bottom:20px;">
                Operación Múltiple (${catSelected.size} seleccionados)
            </div>
            <div style="margin-bottom:20px;">
                <button class="btn" style="width:auto; padding:10px 20px;" onclick="window.clearCatSelection()">Limpiar Selección</button>
            </div>
            ${renderTagOptions(null)}
        `;
        return;
    }

    if (!catActiveId) {
        empty.style.display = 'flex';
        content.style.display = 'none';
        return;
    }

    const f = fileMap.get(catActiveId);
    if (!f) return;

    empty.style.display = 'none';
    content.style.display = 'block';

    content.innerHTML = `
        <div style="font-family:var(--font-head); font-size:24px; color:var(--acc); margin-bottom:10px; word-break:break-all;">
            ${f.name}
        </div>
        <div style="display:flex; gap:20px; margin-bottom:30px; align-items:flex-start; flex-wrap:wrap;">
            <img src="/thumb/${f.id}" style="width:250px; border-radius:12px; box-shadow:0 10px 20px rgba(0,0,0,0.1);">
            <div>
                <div style="font-size:13px; color:var(--muted); margin-bottom:15px;">
                    <strong>Tipo:</strong> ${f.type.toUpperCase()}<br>
                    <strong>Formato:</strong> ${f.ext}<br>
                    <strong>Tamaño:</strong> ${f.size_str}
                </div>
                <div style="margin-bottom:10px;">
                    <label style="font-size:11px; font-weight:600; color:var(--muted); text-transform:uppercase;">Renombrar Archivo</label>
                    <div style="display:flex; gap:10px; margin-top:5px;">
                        <input type="text" id="cat-rename-input" value="${f.stem}" style="width:250px;">
                        <button class="btn" style="width:auto; padding:10px 20px;" onclick="window.catRename('${f.id}', '${f.ext}')">Guardar</button>
                    </div>
                </div>
            </div>
        </div>
        ${renderTagOptions(f)}
    `;
}

function renderTagOptions(f) {
    const allTags = getTags();
    const fileTags = f && f.tags ? Object.keys(f.tags) :[];

    let html = `<div><h3 style="font-size:14px; text-transform:uppercase; color:var(--muted); margin-bottom:15px; border-bottom:1px solid var(--bdr-light); padding-bottom:8px;">Etiquetas</h3><div style="display:flex; flex-wrap:wrap; gap:10px;">`;

    if(Object.keys(allTags).length === 0) {
        html += `<div style="font-size:12px; color:var(--muted);">No hay etiquetas creadas. Usa el Gestor de Etiquetas.</div>`;
    } else {
        Object.entries(allTags).forEach(([tid, tag]) => {
            const hasTag = f ? fileTags.includes(tid) : false;
            html += `<button class="tag-pill ${hasTag ? 'on' : 'off'}"
                             style="${hasTag ? `background:${tag.color}; border-color:${tag.color};` : ''}"
                             onclick="window.catApplyTag('${tid}')">${formatTag(tag.name)}</button>`;
        });
    }
    html += `</div></div>`;
    return html;
}

export async function catRename(fid, ext) {
    const inp = document.getElementById('cat-rename-input');
    const newName = inp.value.trim();
    if(!newName) return;

    const r = await api('/api/rename', { method: 'POST', body: JSON.stringify({ fid, name: newName + ext }) });
    if(r.ok) {
        catActiveId = null;
        loadFiles(); // Refrescará todo automáticamente cerrando modal de carga rápido
    } else {
        alert(r.msg);
    }
}

export function clearCatSelection() {
    catSelected.clear();
    catActiveId = null;
    renderCatList();
    renderCatWorkspace();
}

export function catApplyTag(tid) {
    alert("Para persistir etiquetas se requiere actualizar core/vault.py en el backend para un endpoint /api/tags. ¡Pero la UI está lista!");
}