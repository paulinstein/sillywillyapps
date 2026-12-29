/* Lets app.js work on a folder in Chrome and Edge, through the browser's File System Access API.
   It offers the same calls as the desktop app's file access, limited to the one folder the person picked. */
self.pickFolder = async () => {
  const top = await showDirectoryPicker({ id: 'comics', mode: 'readwrite' });
  const parts = p => p.split('/').filter(Boolean).slice(1); // the first part is the picked folder itself
  const dir = async (list, create) => { let d = top; for (const n of list) d = await d.getDirectoryHandle(n, { create }); return d };
  const file = async p => { const l = parts(p), n = l.pop(); return (await (await dir(l)).getFileHandle(n)).getFile() };
  return {
    root: '/' + top.name,
    fs: {
      async readdir(p) {
        const out = [];
        for await (const h of (await dir(parts(p))).values()) out.push({ name: h.name, isFile: h.kind === 'file', isDirectory: h.kind === 'directory', isSymbolicLink: false });
        return out;
      },
      stat: async p => ({ size: (await file(p)).size }),
      exists: p => file(p).then(() => true, e => { if (e.name === 'NotFoundError') return false; throw e }),
    },
    read: async p => (await file(p)).arrayBuffer(),
    // The list of names sits at the end of a CBZ, so the last part is enough to look for WebP pages.
    async hasWebp(p) { const f = await file(p); return /\.webp/i.test(new TextDecoder('latin1').decode(await f.slice(-262144).arrayBuffer())) },
    async save(p, buf) {
      const l = parts(p), n = l.pop(), h = await (await dir(l, true)).getFileHandle(n, { create: true });
      const w = await h.createWritable();
      try { await w.write(buf); await w.close() } // the real file changes only when this closes
      catch (e) { await w.abort().catch(() => {}); await (await dir(l)).removeEntry(n).catch(() => {}); throw e }
      if ((await h.getFile()).size !== buf.byteLength) throw new Error('The saved file is incomplete. Is the disk full?');
    },
  };
};
