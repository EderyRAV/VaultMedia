export const api = async (url, options = {}) => {
    try {
        const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
        return await res.json();
    } catch (err) {
        console.error("API Error:", err);
        return { ok: false, msg: err.message };
    }
};

export const startHeartbeat = () => { setInterval(() => { api('/api/heartbeat', { method: 'POST' }); }, 5000); };

export const LS = {
    get(k, d = null) { try { const v = localStorage.getItem(k); return v !== null ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } }
};

export const getTags = () => LS.get('vm_tags', {});
export const saveTags = (t) => LS.set('vm_tags', t);