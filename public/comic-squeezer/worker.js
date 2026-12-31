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

// Safari shows WebP but can't make it, so there a bundled encoder does the work.
let native;
async function toWebp(c, g, quality, soft) {
  if (native === undefined) {
    const t = new OffscreenCanvas(1, 1); t.getContext('2d'); // without a context, exporting always fails
    native = (await t.convertToBlob({ type: 'image/webp' })).type === 'image/webp';
  }
  if (soft) {
    const image = soften(g.getImageData(0, 0, c.width, c.height));
    if (!native) return encode({ image, quality });
    g.putImageData(image, 0, 0);
  }
  if (native) return (await c.convertToBlob({ type: 'image/webp', quality: quality / 100 })).arrayBuffer();
  return encode({ image: g.getImageData(0, 0, c.width, c.height), quality });
}
// A very light blur (radius 0.6) that calms paper grain and printing dots but keeps ink lines.
// Done by hand because Safari has no canvas filters.
function soften(image) {
  const { data: d, width: w, height: h } = image, row = w * 4, t = new Uint8ClampedArray(d.length);
  for (let y = 0; y < h; y++) for (let x = 0, i = y * row; x < w; x++) {
    const l = x ? 4 : 0, r = x < w - 1 ? 4 : 0;
    for (const end = i + 4; i < end; i++) t[i] = d[i] * .666 + (d[i - l] + d[i + r]) * .167;
  }
  for (let y = 0, i = 0; y < h; y++) {
    const u = y ? row : 0, v = y < h - 1 ? row : 0;
    for (const end = i + row; i < end; i++) d[i] = t[i] * .666 + (t[i - u] + t[i + v]) * .167;
  }
  return image;
}
async function encode({ image, quality, soft }) {
  if (soft) soften(image);
  if (!self.Webp) importScripts('webp-lib.js');
  return Webp.encode(image, quality);
}

async function page({ name, data, quality, maxH, maxArea, soft }) {
  if (/\.gif$/i.test(name)) return { data, ext: null, why: 'gif' };
  let bmp;
  try { bmp = await createImageBitmap(new Blob([data])); }
  catch (e) { return { data, ext: null, why: 'unreadable' }; }
  let w = bmp.width, h = bmp.height;
  // Very tall strips are left at full size, because shrinking them would make them unreadable.
  if (maxH && h > maxH && h < 2.5 * w) { w = Math.round(w * maxH / h); h = maxH; }
  if (w > 16383 || h > 16383 || w * h > maxArea) return { data, ext: null, why: 'huge' };
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const webp = await toWebp(c, g, quality, soft);
  c.width = c.height = 0; // Safari holds on to canvas memory until told otherwise
  if (webp.byteLength >= data.byteLength) return { data, ext: null, why: 'smaller' };
  const check = await createImageBitmap(new Blob([webp], { type: 'image/webp' }));
  if (check.width !== w || check.height !== h) throw new Error('A page did not survive compression: ' + name);
  check.close();
  return { data: webp, ext: '.webp', why: 'ok' };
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
    const r = await (op === 'open' ? open(arg) : op === 'page' ? page(arg) : op === 'encode' ? encode(arg).then(data => ({ data })) : pack(arg));
    const move = r.files ? r.files.map(f => f.data) : [r.data];
    postMessage({ id, r }, move);
  } catch (x) { postMessage({ id, err: String(x && x.message || x) }); }
};
