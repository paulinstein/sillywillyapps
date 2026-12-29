/* Runs off the main thread: unpacks archives, re-encodes pages, packs CBZ files. */
importScripts('archive-lib.js');

const IMG = /\.(jpe?g|png|webp|gif|bmp|tiff?)$/i;
const JUNK = /(^|\/)(thumbs\.db|\.ds_store|\._[^/]*)$|__MACOSX/i;

async function open(buf) {
  const d = new Uint8Array(buf);
  const files = [], bad = [];
  if (d[0] === 0x50 && d[1] === 0x4b) {
    const z = Archive.unzipSync(d);
    for (const n in z) if (!n.endsWith('/')) files.push({ name: n, data: z[n] });
  } else if (d[0] === 0x52 && d[1] === 0x61 && d[2] === 0x72) {
    // First pass reads only the list of names, so a page that fails to unpack is noticed.
    const names = [];
    try {
      for (const h of (await Archive.rar(buf)).getFileList().fileHeaders) if (!h.flags.directory) names.push(h.name);
    } catch (e) { bad.push('end of archive'); }
    const got = new Set();
    try {
      for (const f of (await Archive.rar(buf)).extract().files) {
        if (f.fileHeader.flags.directory || !f.extraction) continue;
        got.add(f.fileHeader.name);
        files.push({ name: f.fileHeader.name, data: f.extraction });
      }
    } catch (e) {
      // One damaged entry stops the pass above. Fetch the remaining ones one at a time.
      for (const n of names) {
        if (got.has(n)) continue;
        try {
          const [f] = [...(await Archive.rar(buf)).extract({ files: [n] }).files];
          if (!f || !f.extraction) throw 0;
          files.push({ name: n, data: f.extraction });
        } catch (e) { bad.push(n); }
      }
    }
  } else throw new Error('This is not a CBR or CBZ file inside, whatever its name says');
  const keep = files.filter(f => !JUNK.test(f.name)).map(f => {
    // Give each entry its own buffer so that it can be moved, not copied, between threads.
    const own = f.data.byteLength === f.data.buffer.byteLength ? f.data : f.data.slice();
    return { name: f.name.replace(/\\/g, '/'), data: own.buffer, image: IMG.test(f.name) };
  });
  return { files: keep, bad: bad.filter(n => !JUNK.test(n)) };
}

async function page({ name, data, quality, maxH }) {
  if (/\.gif$/i.test(name)) return { data, ext: null, why: 'gif' };
  let bmp;
  try { bmp = await createImageBitmap(new Blob([data])); }
  catch (e) { return { data, ext: null, why: 'unreadable' }; }
  let w = bmp.width, h = bmp.height;
  // Very tall strips are left at full size, because shrinking them would make them unreadable.
  if (maxH && h > maxH && h < 2.5 * w) { w = Math.round(w * maxH / h); h = maxH; }
  if (w > 16383 || h > 16383) return { data, ext: null, why: 'huge' };
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await c.convertToBlob({ type: 'image/webp', quality: quality / 100 });
  if (blob.type !== 'image/webp') throw new Error('This browser cannot make WebP images. Use the desktop app or Chrome.');
  if (blob.size >= data.byteLength) return { data, ext: null, why: 'smaller' };
  const check = await createImageBitmap(blob);
  if (check.width !== w || check.height !== h) throw new Error('A page did not survive compression: ' + name);
  check.close();
  return { data: await blob.arrayBuffer(), ext: '.webp', why: 'ok' };
}

function pack({ files }) {
  const z = {};
  for (const f of files) z[f.name] = [new Uint8Array(f.data), { level: 0 }];
  if (Object.keys(z).length !== files.length) throw new Error('Two pages ended up with the same name');
  const out = Archive.zipSync(z);
  let n = 0;
  Archive.unzipSync(out, { filter: () => (n++, false) });
  if (n !== files.length) throw new Error('The finished file failed its check');
  return { data: out.buffer };
}

onmessage = async e => {
  const { id, op, arg } = e.data;
  try {
    const r = await (op === 'open' ? open(arg) : op === 'page' ? page(arg) : pack(arg));
    const move = r.files ? r.files.map(f => f.data) : [r.data];
    postMessage({ id, r }, move);
  } catch (x) { postMessage({ id, err: String(x && x.message || x) }); }
};
