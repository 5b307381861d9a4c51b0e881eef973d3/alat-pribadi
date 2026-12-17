// Pemulihan metadata HDR / Dolby Vision pada sample entry video.
// Beberapa pemroses audio (Nova, ffmpeg) membangun ulang container dan membuang kotak konfigurasi DV (dvcC/dvvC/dvwC/hvcE)
// walau sampel video tetap sama persis. Modul ini menyalin kotak-kotak itu dari file sumber ke hasil, tanpa menyentuh mdat.
// Lokal saja: hanya membaca header dan moov lewat Blob.slice, tidak memuat seluruh file.
const WANT = ['dvcC', 'dvvC', 'dvwC', 'hvcE', 'colr', 'mdcv', 'clli'];
const MAX_MOOV = 256 * 1024 * 1024;
const tag = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const rd = async (blob, o, n) => new Uint8Array(await blob.slice(o, o + n).arrayBuffer());

async function topBoxes(blob) {
  const out = [], L = blob.size; let o = 0;
  while (o + 8 <= L) {
    const h = await rd(blob, o, 16), dv = new DataView(h.buffer);
    let size = dv.getUint32(0), hdr = 8; const type = tag(h, 4);
    if (size === 1) { if (o + 16 > L) break; size = Number(dv.getBigUint64(8)); hdr = 16; } else if (size === 0) size = L - o;
    if (size < hdr || o + size > L) break;
    out.push({ type, start: o, size, hdr }); o += size;
  }
  return out;
}
function kids(b, s, e) {
  const out = []; let o = s; const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (o + 8 <= e) {
    const size = dv.getUint32(o); if (size < 8 || o + size > e) break;   // 64-bit/size-0 di dalam moov tidak didukung → berhenti
    out.push({ type: tag(b, o + 4), start: o, size }); o += size;
  }
  return out;
}
const find = (list, t) => list.find((x) => x.type === t);
// moov → trak video → ... → entri pertama stsd. Mengembalikan rantai kotak (untuk membesarkan ukuran) dan anak-anak entri.
function videoEntry(b, moov) {
  for (const trak of kids(b, moov.start + 8, moov.start + moov.size).filter((x) => x.type === 'trak')) {
    const mdia = find(kids(b, trak.start + 8, trak.start + trak.size), 'mdia'); if (!mdia) continue;
    const mk = kids(b, mdia.start + 8, mdia.start + mdia.size), hdlr = find(mk, 'hdlr');
    if (!hdlr || tag(b, hdlr.start + 16) !== 'vide') continue;
    const minf = find(mk, 'minf'); if (!minf) continue;
    const stbl = find(kids(b, minf.start + 8, minf.start + minf.size), 'stbl'); if (!stbl) continue;
    const stsd = find(kids(b, stbl.start + 8, stbl.start + stbl.size), 'stsd'); if (!stsd) continue;
    const eo = stsd.start + 16; if (eo + 8 > stsd.start + stsd.size) continue;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), es = dv.getUint32(eo);
    if (es < 86 || eo + es > stsd.start + stsd.size) continue;
    const entry = { type: tag(b, eo + 4), start: eo, size: es };
    return { chain: [moov, trak, mdia, minf, stbl, stsd, entry], entry, kids: kids(b, eo + 86, eo + es) };
  }
  return null;
}
async function loadMoov(blob) {
  const top = await topBoxes(blob), moov = find(top, 'moov');
  if (!moov || moov.size > MAX_MOOV || moov.hdr !== 8) return null;
  return { moov, bytes: await rd(blob, moov.start, moov.size) };
}

// src: File sumber (HDR/DV asli). out: Blob hasil pemrosesan audio. Mengembalikan Blob (baru bila ada yang dipulihkan) dan daftar tipe yang ditambahkan.
export async function restoreVideoEntry(src, out) {
  try {
    const s = await loadMoov(src), d = await loadMoov(out); if (!s || !d) return { blob: out, added: [] };
    const sm = { start: 0, size: s.bytes.length }, dm = { start: 0, size: d.bytes.length };
    const sv = videoEntry(s.bytes, sm), dv = videoEntry(d.bytes, dm); if (!sv || !dv) return { blob: out, added: [] };
    const have = new Set(dv.kids.map((k) => k.type)), add = [], added = [];
    for (const k of sv.kids) if (WANT.includes(k.type) && !have.has(k.type)) { add.push(s.bytes.subarray(k.start, k.start + k.size)); added.push(k.type); }
    if (!add.length) return { blob: out, added: [] };
    const extra = add.reduce((n, a) => n + a.length, 0), at = dv.entry.start + dv.entry.size;
    const nb = new Uint8Array(d.bytes.length + extra), view = new DataView(nb.buffer);
    nb.set(d.bytes.subarray(0, at), 0); let p = at; for (const a of add) { nb.set(a, p); p += a.length; } nb.set(d.bytes.subarray(at), p);
    for (const c of dv.chain) { const o = c.start, cur = view.getUint32(o) + extra; if (cur > 0xFFFFFFFF) return { blob: out, added: [] }; view.setUint32(o, cur); }
    // chunk offset: bila moov berada sebelum mdat, semua offset yang menunjuk ke setelah moov ikut bergeser
    const moovStart = d.moov.start, nm = { start: 0, size: nb.length };
    for (const trak of kids(nb, 8, nm.size).filter((x) => x.type === 'trak')) {
      const mdia = find(kids(nb, trak.start + 8, trak.start + trak.size), 'mdia'); if (!mdia) continue;
      const minf = find(kids(nb, mdia.start + 8, mdia.start + mdia.size), 'minf'); if (!minf) continue;
      const stbl = find(kids(nb, minf.start + 8, minf.start + minf.size), 'stbl'); if (!stbl) continue;
      for (const box of kids(nb, stbl.start + 8, stbl.start + stbl.size)) {
        if (box.type === 'stco') {
          const n = view.getUint32(box.start + 12);
          for (let i = 0; i < n; i++) { const o = box.start + 16 + 4 * i, v = view.getUint32(o); if (v > moovStart) { if (v + extra > 0xFFFFFFFF) return { blob: out, added: [] }; view.setUint32(o, v + extra); } }
        } else if (box.type === 'co64') {
          const n = view.getUint32(box.start + 12);
          for (let i = 0; i < n; i++) { const o = box.start + 16 + 8 * i, v = view.getBigUint64(o); if (v > BigInt(moovStart)) view.setBigUint64(o, v + BigInt(extra)); }
        }
      }
    }
    const blob = new Blob([out.slice(0, moovStart), nb, out.slice(moovStart + d.moov.size)], { type: 'video/mp4' });
    return { blob, added };
  } catch (_) { return { blob: out, added: [] }; }
}
