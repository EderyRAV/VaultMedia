export const Playlist = {
    history:[],
    getNext(currentFile, allFiles) {
        if (!currentFile) return null;
        const ft = currentFile.tags ? Object.keys(currentFile.tags) :[];
        const media = allFiles.filter(f => (f.type === 'video' || f.type === 'audio') && f.id !== currentFile.id);
        if (!media.length) return null;
        const scored = media.map(f => {
            const fileTags = f.tags ? Object.keys(f.tags) :[];
            const shared = fileTags.filter(t => ft.includes(t)).length;
            return { f, score: shared + Math.random() * 0.1 };
        });
        scored.sort((a, b) => b.score - a.score);
        return scored[0].f;
    },
    addToHistory(file) {
        this.history.push(file);
        if (this.history.length > 50) this.history.shift();
    }
};