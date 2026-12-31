/* Comic Squeezer: finds comics, sends them to worker.js, saves CBZ files. */
{
const $ = id => document.getElementById(id);
const PRESET = { small: [65, 2048], screen: [75, 2400], full: [85, 0], grainy: [50, 2400, true] }; // quality, tallest page, soften grain
const OUT = 'WebP', COMIC = /\.(cbr|cbz|pdf)$/i, IMG = /\.(jpe?g|png|webp|gif|bmp|tiff?)$/i;
const CHUNK = 8 << 20;
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const base = p => p.slice(p.lastIndexOf('/') + 1);
const size = n => n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
const store = { get(k) { try { return localStorage.getItem(k) } catch { return null } }, set(k, v) { try { localStorage.setItem(k, v) } catch {} } };

// iPhones, iPads (which call themselves Macs) and Android phones have little memory to spare.
const phone = /iPhone|iPad|Android/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
// A canvas above this many pixels comes out blank on an iPhone.
const MAXAREA = phone ? 1 << 24 : Infinity;
let noWebp = false, blocked = false, desk = null, books = [], root = '', running = false, stop = false;

/* ---- workers ---- */
const pool = [], idle = [], wait = [];
let seq = 0;
const calls = new Map();
function hire() {
  const n = phone ? 2 : Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
  while (pool.length < n) {
    const w = new Worker('worker.js');
    w.onmessage = e => {
      const c = calls.get(e.data.id); calls.delete(e.data.id);
      const next = wait.shift(); next ? next(w) : idle.push(w);
      e.data.err ? c.no(new Error(e.data.err)) : c.ok(e.data.r);
    };
    w.onerror = e => { for (const [k, c] of calls) if (c.w === w) { calls.delete(k); c.no(new Error(e.message || 'The converter could not start')) } };
    pool.push(w); idle.push(w);
  }
}
async function work(op, arg, move) {
  hire();
  const w = idle.pop() || await new Promise(r => wait.push(r));
  return new Promise((ok, no) => { const id = ++seq; calls.set(id, { ok, no, w }); w.postMessage({ id, op, arg }, move) });
}

/* ---- disk, in the installed app ---- */
const q = s => "'" + s.replace(/'/g, "'\\''") + "'";
async function readBig(path, bytes) {
  if (desk.read) return desk.read(path);
  if (bytes <= CHUNK) return (await desk.fs.readFile(path)).slice().buffer;
  try { const d = await desk.fs.readFile(path); if (d.byteLength === bytes) return d.slice().buffer; } catch (e) { if (!/^EFBIG/.test(e.message)) throw e }
  // Too large to read in one go: cut a temporary copy into parts and join them here.
  const tmp = (await desk.os.tmpdir()).replace(/\/$/, '') + '/comic-squeezer-' + Date.now();
  await desk.fs.mkdir(tmp, { recursive: true });
  try {
    const r = await desk.childProcess.exec(`split -a 4 -b ${CHUNK} ${q(path)} ${q(tmp + '/p')}`);
    if (r.code) throw new Error(r.stderr || 'Could not read this large file');
    const all = new Uint8Array(bytes); let at = 0;
    for (const f of (await desk.fs.readdir(tmp)).map(f => f.name).sort()) { const d = await desk.fs.readFile(tmp + '/' + f); all.set(d, at); at += d.byteLength }
    if (at !== bytes) throw new Error('Only part of this file could be read');
    return all.buffer;
  } finally { desk.fs.rm(tmp, { recursive: true, force: true }).catch(() => {}) }
}
async function writeBig(path, buf) {
  if (desk.save) return desk.save(path, buf);
  const part = path + '.part', d = new Uint8Array(buf);
  await desk.fs.mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true });
  await desk.fs.writeFile(part, d.slice(0, CHUNK));
  for (let i = CHUNK; i < d.length; i += CHUNK) await desk.fs.appendFile(part, d.slice(i, i + CHUNK));
  if ((await desk.fs.stat(part)).size !== d.length) throw new Error('The saved file is incomplete. Is the disk full?');
  await desk.fs.rename(part, path);
}

/* ---- finding comics ---- */
function name(list) {
  const seen = new Set();
  for (const b of list) {
    let o = b.kind === 'folder' ? b.rel + '.cbz' : b.rel.replace(/\.[^.]+$/, '.cbz');
    if (seen.has(o.toLowerCase())) o = b.rel + '.cbz';
    seen.add(o.toLowerCase()); b.out = o;
  }
  return list;
}
async function scan() {
  root = desk.root || $('path').value.trim().replace(/(.)\/+$/, '$1');
  if (!root) return say('Choose the folder that holds your comics.');
  if (/^~(\/|$)/.test(root)) { try { root = await desk.os.homedir() + root.slice(1) } catch (e) { return say('The app needs permission to read your files: ' + e.message) } }
  if (!desk.root) store.set('path', root); say('Looking for comics…'); books = []; draw();
  const found = [];
  const walk = async (dir, rel) => {
    const list = await desk.fs.readdir(dir), pics = [];
    for (const f of list) {
      if (f.name.startsWith('.') || f.isSymbolicLink) continue;
      const p = dir + '/' + f.name, r = rel ? rel + '/' + f.name : f.name;
      if (f.isDirectory) { if (!(rel === '' && f.name === OUT)) await walk(p, r) }
      else if (COMIC.test(f.name)) found.push({ rel: r, path: p, size: (await desk.fs.stat(p)).size, kind: /\.pdf$/i.test(f.name) ? 'pdf' : 'archive' });
      else if (IMG.test(f.name)) pics.push(p);
    }
    // A folder with several loose pictures counts as one book.
    if (pics.length > 2) {
      let n = 0; for (const p of pics) n += (await desk.fs.stat(p)).size;
      found.push({ rel: rel || base(root), path: dir, pics: pics.sort(byName), size: n, kind: 'folder' });
    }
  };
  try {
    await walk(root, '');
    found.sort((a, b) => byName(a.rel, b.rel)); name(found);
    for (const b of found) {
      const o = root + '/' + OUT + '/' + b.out;
      if (await desk.fs.exists(o)) { b.state = 'had'; b.now = (await desk.fs.stat(o)).size }
      else if (/\.cbz$/i.test(b.path)) {
        // Lists the names inside without unpacking. Any WebP page means it was squeezed before.
        const seen = desk.hasWebp ? await desk.hasWebp(b.path)
          : /\.webp\s*$/im.test((await desk.childProcess.exec(`unzip -Z1 ${q(b.path)}`).catch(() => ({ stdout: '' }))).stdout);
        if (seen) { b.state = 'webp'; b.now = b.size }
      }
    }
    books = found;
    say(books.length ? '' : 'No CBR, CBZ, PDF or picture folders here. Try another folder.');
  } catch (e) { say(/^EPERM/.test(e.message) ? 'The app needs permission to read your files. Turn it on in the app’s Permissions menu.' : /^ENOENT/.test(e.message) ? 'That folder doesn’t exist. Check the path.' : 'Could not read that folder: ' + e.message) }
  draw();
}
function pick(files) {
  if (desk) { desk = null; books = [] } // switching from a folder to single files
  const all = [...files], comics = all.filter(f => COMIC.test(f.name)), pics = all.filter(f => IMG.test(f.name)).sort((a, b) => byName(a.name, b.name));
  const list = comics.map(f => ({ rel: f.name, file: f, size: f.size, kind: /\.pdf$/i.test(f.name) ? 'pdf' : 'archive' }));
  if (pics.length) list.push({ rel: 'Pictures ' + new Date().toLocaleDateString('en-CA'), pics, size: pics.reduce((n, f) => n + f.size, 0), kind: 'folder' });
  books = name([...books.filter(b => !list.some(l => l.rel === b.rel)), ...list]);
  say(list.length ? '' : 'Those aren’t CBR, CBZ, PDF or picture files.'); draw();
}

/* ---- converting ---- */
let pdfjs;
function loadPdf() {
  return pdfjs ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'pdf.js';
    s.onload = () => { pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.js'; ok(pdfjsLib) };
    s.onerror = () => { pdfjs = null; no(new Error('The PDF reader could not load. Reload the page and try again.')) };
    document.head.append(s);
  });
}
async function fromPdf(b, buf, [quality, maxH, soft]) {
  const doc = await (await loadPdf()).getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise, out = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      if (stop) throw new Error('Stopped');
      const p = await doc.getPage(i), v1 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: Math.min((maxH || 3000) / v1.height, Math.sqrt(MAXAREA / (v1.width * v1.height)) * .999) });
      const c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
      const g = c.getContext('2d');
      await p.render({ canvasContext: g, viewport: v }).promise;
      let data;
      if (noWebp || soft) {
        const image = g.getImageData(0, 0, c.width, c.height);
        ({ data } = await work('encode', { image, quality, soft }, [image.data.buffer]));
      } else {
        const blob = await new Promise(r => c.toBlob(r, 'image/webp', quality / 100));
        if (!blob || blob.type !== 'image/webp') throw new Error('A page could not be compressed');
        data = await blob.arrayBuffer();
      }
      c.width = c.height = 0; p.cleanup();
      out.push({ name: `page_${String(i).padStart(4, '0')}.webp`, data });
      b.part = i / doc.numPages; tick(b);
    }
  } finally { doc.destroy() }
  return out;
}
async function convert(b, preset) {
  let files, bad = [];
  if (b.kind === 'folder') {
    files = [];
    for (const p of b.pics) files.push({ name: base(p.name || p), data: p.name ? await p.arrayBuffer() : await readBig(p, (await desk.fs.stat(p)).size), image: true });
  } else {
    const buf = b.file ? await b.file.arrayBuffer() : await readBig(b.path, b.size);
    if (b.kind === 'pdf') files = await fromPdf(b, buf, preset);
    else ({ files, bad } = await work('open', buf, [buf]));
  }
  const imgs = files.filter(f => f.image), stems = {};
  if (b.kind === 'archive' && imgs.some(f => /\.webp$/i.test(f.name))) { b.now = b.size; return 'webp' }
  if (b.kind !== 'pdf') {
    if (!imgs.length) throw new Error('No pages found inside');
    for (const f of imgs) { const s = f.name.replace(/\.[^.]+$/, '').toLowerCase(); stems[s] = (stems[s] || 0) + 1 }
    let done = 0;
    await Promise.all(imgs.map(async f => {
      const r = await work('page', { name: f.name, data: f.data, quality: preset[0], maxH: preset[1], maxArea: MAXAREA, soft: preset[2] }, [f.data]);
      f.data = r.data;
      if (r.why === 'unreadable') b.odd = (b.odd || 0) + 1;
      if (r.ext) { const s = f.name.replace(/\.[^.]+$/, ''); f.name = (stems[s.toLowerCase()] > 1 ? f.name : s) + r.ext }
      b.part = ++done / imgs.length; tick(b);
    }));
  }
  b.pages = b.kind === 'pdf' ? files.length : imgs.length; b.bad = bad;
  const out = (await work('pack', { files }, files.map(f => f.data))).data;
  b.now = out.byteLength;
  if (desk) await writeBig(root + '/' + OUT + '/' + b.out, out); else b.blob = new Blob([out], { type: 'application/octet-stream' });
}
async function run() {
  if (running) { stop = true; $('go').textContent = 'Stopping…'; $('go').disabled = true; return }
  running = true; stop = false; draw();
  const preset = PRESET[$('quality').value];
  for (const b of books) {
    if (stop) break;
    if (isDone(b)) continue;
    Object.assign(b, { state: 'busy', part: 0, err: '', odd: 0 }); draw();
    try { b.state = await convert(b, preset) || 'done'; b.soft = preset[2] }
    catch (e) { b.state = stop && e.message === 'Stopped' ? '' : 'fail'; b.err = e.message; b.now = 0 }
    draw();
  }
  running = false; $('go').disabled = false; draw();
}

/* ---- screen ---- */
const isDone = b => ['done', 'had', 'webp'].includes(b.state);
const say = t => { $('msg').textContent = t };
const note = b => b.state === 'fail' ? 'Not converted: ' + b.err
  : b.state === 'busy' ? Math.round(b.part * 100) + '%'
  : b.state === 'had' ? 'Already converted'
  : b.state === 'webp' ? 'Already WebP, skipped'
  : b.state === 'done' ? b.pages + ' pages' + (b.now > b.size * .9 ? '. Already compact, so there was little to save' + (b.soft || desk ? '' : '. For an old scan, choose it again with “Old, grainy scans”') : '') + (b.bad.length ? `. Original is damaged, ${b.bad.length} item${b.bad.length > 1 ? 's' : ''} missing: ${b.bad.join(', ')}` : '') + (b.odd ? `. ${b.odd} unreadable image${b.odd > 1 ? 's' : ''} kept as is` : '')
  : 'Waiting';
const ratio = b => b.now ? Math.min(1, b.now / b.size) : 1;
function tick(b) {
  const r = document.querySelector(`[data-i="${books.indexOf(b)}"] .note`); if (r) r.textContent = note(b);
  const s = $('shelf').children[books.indexOf(b)]; if (s) s.style.setProperty('--p', b.part);
}
function draw() {
  const ready = books.filter(isDone), left = books.length - ready.length;
  const was = ready.reduce((n, b) => n + b.size, 0), now = ready.reduce((n, b) => n + b.now, 0), all = books.reduce((n, b) => n + b.size, 0);
  document.body.classList.toggle('empty', !books.length);
  if (books.length) $('shelf').replaceChildren(...books.map(b => {
    const s = document.createElement('i'); s.className = b.state || ''; s.title = b.rel;
    s.style.cssText = `flex-grow:${Math.max(b.size, all / 200)};--h:${ratio(b)};--p:${b.part || 0}`; return s;
  }));
  $('sum').textContent = !books.length ? '' : ready.length ? `${was > now ? size(was) + ' is now ' + size(now) : size(all) + ' of comics'}` : `${books.length} ${books.length > 1 ? 'books' : 'book'}, ${size(all)}`;
  $('sub').textContent = !books.length ? '' : ready.length ? `${ready.length} of ${books.length} converted. ${was > now ? size(was - now) + ' smaller.' : ''}` : 'Ready to convert';
  $('list').replaceChildren(...books.map((b, i) => {
    const li = document.createElement('li'); li.dataset.i = i; li.className = b.state || '';
    const t = document.createElement('div'), h = document.createElement('b'), n = document.createElement('span'), z = document.createElement('span');
    h.textContent = b.rel; n.className = 'note'; n.textContent = note(b); t.append(h, n);
    z.className = 'size'; z.textContent = b.now && b.state !== 'webp' ? `${size(b.size)} → ${size(b.now)}` : size(b.size); li.append(t, z);
    if (b.blob) {
      const s = document.createElement('button'); s.textContent = 'Save'; s.onclick = () => save(b); li.append(s);
    }
    return li;
  }));
  $('go').hidden = !running && !left; if (!stop || !running) $('go').textContent = running ? 'Stop' : `Convert ${left} ${left === 1 ? 'book' : 'books'}`;
  $('go').className = running ? '' : 'main';
  $('show').hidden = !desk?.shell || running || !books.some(b => b.state === 'done' || b.state === 'had');
  $('trash').hidden = !desk?.shell || running || !safe().length; $('ask').hidden = true;
  if (blocked) return;
  for (const id of ['choose', 'scan', 'path', 'quality', 'pickbtn', 'pickdir']) $(id).disabled = running;
}
async function save(b) {
  if (!window.claude) { // Opened from a local web server: an ordinary download works.
    const a = document.createElement('a'); a.href = URL.createObjectURL(b.blob); a.download = base(b.out); a.click();
    return setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  try {
    const d = await window.claude?.use('downloads');
    if (!d) return say('Saving isn’t available here. Install the desktop app instead.');
    await d.save({ filename: base(b.out).replace(/\.cbz$/, '.zip'), data: b.blob });
    say('Saved as .zip. Rename the ending to .cbz and your comic reader will open it.');
  } catch (e) { if (e.code !== 'declined') say('Could not save: ' + (e.message || e.code)) }
}

/* ---- originals ---- */
// Only books that this run converted completely, never damaged ones or picture folders.
const safe = () => books.filter(b => b.state === 'done' && b.now < b.size && !b.bad?.length && !b.odd && b.kind !== 'folder' && !b.gone);
async function trash() {
  $('ask').hidden = true; let n = 0;
  for (const b of safe()) {
    const o = root + '/' + OUT + '/' + b.out;
    try {
      if ((await desk.fs.stat(o)).size !== b.now) continue;
      await desk.shell.trashItem(b.path); b.gone = true; n++;
    } catch (e) { say('Stopped after ' + n + ': ' + e.message); break }
  }
  books = books.filter(b => !b.gone); draw(); if (n) say(`Moved ${n} original${n > 1 ? 's' : ''} to the Trash. Empty the Trash to get the space back.`);
}

function icon() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#ffd91f'; g.beginPath(); g.roundRect(8, 8, 240, 240, 54); g.fill();
  [['#e6127d', 150], ['#0095d9', 118], ['#141210', 84], ['#e6127d', 54]].forEach(([k, h], i) => { g.fillStyle = k; g.fillRect(44 + i * 44, 206 - h, 36, h) });
  g.fillStyle = '#141210'; g.fillRect(36, 206, 184, 10); return c.toDataURL('image/png');
}

/* ---- start ---- */
$('path').value = store.get('path') || '';
if (PRESET[store.get('quality')]) $('quality').value = store.get('quality');
$('quality').onchange = e => store.set('quality', e.target.value);
$('go').onclick = run; $('scan').onclick = scan;
$('path').onkeydown = e => { if (e.key === 'Enter') scan() };
$('choose').onclick = async () => {
  try {
    const r = await desk.childProcess.exec(`osascript -e 'POSIX path of (choose folder with prompt "Choose your comics folder")'`);
    if (r.stdout.trim()) { $('path').value = r.stdout.trim(); scan() }
  } catch (e) { say('Could not open the folder picker. Type the path instead.') }
};
$('show').onclick = () => desk.shell.openPath(root + '/' + OUT).catch(e => say(e.message));
$('trash').onclick = () => {
  const s = safe(); $('asktext').textContent = `Move ${s.length} original${s.length > 1 ? 's' : ''} (${size(s.reduce((n, b) => n + b.size, 0))}) to the Trash? The converted copies stay. Damaged books and picture folders are left alone.`;
  $('ask').hidden = false; $('yes').focus();
};
$('yes').onclick = trash; $('no').onclick = () => { $('ask').hidden = true };
$('pickbtn').onclick = () => $('files').click();
$('files').onchange = e => { pick(e.target.files); e.target.value = '' };
$('pickdir').onclick = async () => {
  try { desk = await pickFolder(); await scan() }
  catch (e) { if (e.name !== 'AbortError') say('Could not open that folder: ' + e.message) }
};
$('pickdir').hidden = !!window.claude || !self.showDirectoryPicker;
if ((!window.claude || phone) && $('hint')) $('hint').hidden = true;
{
  // Safari can show WebP but can't make it, so the workers use webp-lib.js there.
  const c = document.createElement('canvas'); c.width = c.height = 1;
  if (!c.toDataURL('image/webp').startsWith('data:image/webp')) noWebp = true;
  let ok = false; try { ok = !!new OffscreenCanvas(1, 1).getContext('2d') } catch {}
  if (!ok) { blocked = true; say('This browser is too old for Comic Squeezer. On an iPhone or iPad, update to iOS 16.4 or later.'); $('pickbtn').disabled = $('pickdir').disabled = true }
  // The iPhone file picker can gray out CBR and CBZ files when a list of types is given.
  if (phone) $('files').removeAttribute('accept');
}
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); if (!desk?.shell && !running) pick(e.dataTransfer.files) });
draw();
(async () => {
  const d = await window.claude?.use('desktop').catch(() => null);
  if (d?.fs) {
    desk = d; document.body.classList.add('desk'); d.app.dock.setIcon(icon()).catch(() => {});
    if (await d.os.platform().catch(() => '') !== 'darwin') $('choose').hidden = true;
    draw(); return;
  }
  const show = s => {
    const open = s === 'installed' && d.install.open;
    $('install').hidden = !(open || s === 'available'); $('install').textContent = open ? 'Open the app' : 'Install as app';
    $('install').onclick = () => d.install[open ? 'open' : 'request']().then(r => { if (r === 'installed') show(r) }, e => say(e.message));
  };
  if (d?.install) show(await d.install.state());
})();
}
