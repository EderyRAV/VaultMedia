import { LS } from './api.js';
import { Playlist } from './playlist.js';
import { playById, currentFile, allFiles, incrementPlayCount } from './ui.js';

export let vidEl = null;
export let isRepeat = false;
let hideCtrlT = null;
let isSeeking = false;
let nextUpShown = false;
let playCounted = false; // Variable para saber si ya contamos esta vista

let scale = 1;
let initialDist = 0;

export function setupPlayer(v, cFile, aFiles) {
    vidEl = v;
    nextUpShown = false;
    playCounted = false; // Resetear en cada nuevo video
    document.getElementById('prog-fill').style.width = '0%';
    document.getElementById('prog-buf').style.width = '0%';
    scale = 1;

    const savedVol = LS.get('vm_volume', 1);
    v.volume = savedVol;
    document.getElementById('vol-fill').style.width = (savedVol * 100) + '%';

    v.addEventListener('timeupdate', () => {
        if (!vidEl || isSeeking) return;
        const p = vidEl.duration ? vidEl.currentTime / vidEl.duration : 0;
        document.getElementById('prog-fill').style.width = (p * 100) + '%';
        document.getElementById('time-disp').textContent = fmtT(vidEl.currentTime) + ' / ' + fmtT(vidEl.duration || 0);

        // Lógica: Solo contar la vista si se ha reproducido el 70% del video o audio
        if (p >= 0.7 && !playCounted && vidEl.duration > 0) {
            playCounted = true;
            incrementPlayCount(cFile.id);
        }

        if (vidEl.duration && (vidEl.duration - vidEl.currentTime <= 10) && !nextUpShown) {
            nextUpShown = true;
            const next = Playlist.getNext(cFile, aFiles);
            if (next) {
                const toast = document.getElementById('next-up-toast');
                document.getElementById('next-up-title').textContent = next.name;
                toast.classList.add('show');
                setTimeout(() => toast.classList.remove('show'), 8000);
            }
        }
    });

    v.addEventListener('volumechange', () => { LS.set('vm_volume', v.volume); });

    v.addEventListener('ended', () => {
        showCtrls();
        document.getElementById('next-up-toast').classList.remove('show');
        if (isRepeat) { v.currentTime = 0; v.play().catch(() => {}); }
        else { const next = Playlist.getNext(cFile, aFiles); if (next) playById(next.id); }
    });

    if (v.tagName === 'VIDEO' || v.tagName === 'IMG') {
        v.addEventListener('touchstart', e => {
            if(e.touches.length === 2) {
                initialDist = Math.hypot(e.touches[0].pageX - e.touches[1].pageX, e.touches[0].pageY - e.touches[1].pageY);
            }
        });
        v.addEventListener('touchmove', e => {
            if(e.touches.length === 2) {
                e.preventDefault();
                let dist = Math.hypot(e.touches[0].pageX - e.touches[1].pageX, e.touches[0].pageY - e.touches[1].pageY);
                scale = Math.min(Math.max(1, scale * (dist / initialDist)), 5);
                initialDist = dist;
                v.style.transform = `scale(${scale})`;
            }
        });
        let lastTap = 0;
        v.addEventListener('touchend', e => {
            const currentTime = new Date().getTime();
            const tapLength = currentTime - lastTap;
            if (tapLength < 500 && tapLength > 0) {
                scale = scale > 1 ? 1 : 2;
                v.style.transform = `scale(${scale})`;
            }
            lastTap = currentTime;
        });
    }

    if(v.tagName === 'VIDEO') v.addEventListener('click', togglePlay);
    document.getElementById('modal-vid-wrap').onmousemove = showCtrls;
    document.getElementById('modal-vid-wrap').ontouchstart = showCtrls;
}

export function showCtrls() {
    const mw = document.getElementById('modal-vid-wrap');
    mw.classList.add('ctrl-visible');
    clearTimeout(hideCtrlT);
    if (vidEl && !vidEl.paused) {
        const delay = LS.get('vm_settings', {}).hideDelay || 3000;
        hideCtrlT = setTimeout(() => mw.classList.remove('ctrl-visible'), delay);
    }
}

export function togglePlay() {
    if (!vidEl) return;
    const ind = document.getElementById('vid-ind');
    if (vidEl.paused) {
        vidEl.play();
        ind.innerHTML = '&#x25B6;';
    } else {
        vidEl.pause();
        ind.innerHTML = '&#x23F8;';
    }
    ind.classList.remove('flash');
    requestAnimationFrame(() => {
        ind.classList.add('flash');
        setTimeout(() => ind.classList.remove('flash'), 500);
    });
    showCtrls();
}

function fmtT(s) {
    if (isNaN(s)) return '0:00';
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sc = Math.floor(s % 60);
    return h > 0 ? h + ':' + String(m).padStart(2, '0') + ':' + String(sc).padStart(2, '0') : m + ':' + String(sc).padStart(2, '0');
}

export function cleanupPlayer() {
    if (vidEl) { vidEl.pause(); vidEl = null; }
    document.getElementById('next-up-toast').classList.remove('show');
    clearTimeout(hideCtrlT);
}