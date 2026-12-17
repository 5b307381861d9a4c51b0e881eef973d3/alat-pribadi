// RE:HINE - pembaca metadata MP4 langsung dari URL (tanpa server, tanpa mengunduh seluruh video).
// Meniru cara ffprobe membaca URL HTTP: minta potongan byte (Range) hanya untuk bagian yang perlu:
// kepala berkas -> (lompati mdat) -> kotak 'moov' -> resolusi, FPS, durasi, codec.
// Biasanya 1-3 permintaan kecil (puluhan KB). Hanya MP4/MOV non-fragmen; selain itu mengembalikan null.
// Juga membaca info HDR dari wadah: colr (HLG/PQ), dvcC/dvvC (Dolby Vision), hvcC (10-bit), mdcv/clli.
// HDR10+ (metadata dinamis) ada di dalam aliran video, bukan di wadah, jadi TIDAK dideteksi di sini.
(function (g) {
  'use strict';
  const HEAD = 64 * 1024, MOOV_MAX = 8 * 1024 * 1024, MAX_STEPS = 12;
  const STD = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 90, 120];
  const fcc = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

  async function fetchRange(url, start, end, signal) {
    if (typeof url !== 'string') {   // File/Blob lokal: potong langsung, tanpa jaringan
      const total = url.size, buf = new Uint8Array(await url.slice(start, Math.min(end + 1, total)).arrayBuffer());
      return { start, buf, total };
    }
    const r = await fetch(url, { headers: { Range: 'bytes=' + start + '-' + end }, credentials: 'omit', signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    if (r.status === 200 && start > 0) { try { r.body && r.body.cancel(); } catch (_) {} throw new Error('Range tidak didukung'); }
    let total = null;
    const cr = r.headers.get('content-range'), m = cr && /\/(\d+)\s*$/.exec(cr);
    if (m) total = Number(m[1]); else if (r.status === 200) total = Number(r.headers.get('content-length')) || null;
    const want = end - start + 1, parts = []; let got = 0;
    if (r.body && r.body.getReader) {
      const rd = r.body.getReader();
      while (got < want) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; }
      try { await rd.cancel(); } catch (_) {}
    } else { const ab = new Uint8Array(await r.arrayBuffer()); parts.push(ab); got = ab.length; }
    const buf = new Uint8Array(Math.min(got, want)); let o = 0;
    for (const p of parts) { if (o >= buf.length) break; const n = Math.min(p.length, buf.length - o); buf.set(p.subarray(0, n), o); o += n; }
    return { start, buf, total };
  }

  function kids(b, from, to) {   // kotak anak di dalam b[from,to)
    const out = []; let p = from;
    while (p + 8 <= to) {
      let size = dv(b).getUint32(p), hdr = 8; const type = fcc(b, p + 4);
      if (size === 1) { if (p + 16 > to) break; const d = dv(b); size = d.getUint32(p + 8) * 4294967296 + d.getUint32(p + 12); hdr = 16; }
      else if (size === 0) size = to - p;
      if (size < hdr) break;
      out.push({ type, start: p, body: p + hdr, end: Math.min(p + size, to) });
      p += size;
    }
    return out;
  }
  const child = (b, box, t) => kids(b, box.body, box.end).find((k) => k.type === t);

  const GAMUT = { 1: 'BT.709', 5: 'BT.601', 6: 'BT.601', 9: 'BT.2020', 12: 'P3' };
  // Penanda warna dari SPS HEVC (VUI): dipakai bila kotak 'colr' tidak ada (mis. HLG/PQ hanya tertulis di SPS, seperti dibaca ffprobe).
  function spsVui(u8) {
    const r = []; for (let i = 0; i < u8.length; i++) { if (i >= 2 && u8[i] === 3 && u8[i - 1] === 0 && u8[i - 2] === 0) continue; r.push(u8[i]); }
    let pos = 0;   // posisi bit; mulai setelah header NAL 2 byte
    const rb = Uint8Array.from(r).subarray(2);
    const bit = () => { if ((pos >> 3) >= rb.length) throw new Error('eof'); const v = (rb[pos >> 3] >> (7 - (pos & 7))) & 1; pos++; return v; };
    const u = (n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 2 + bit(); return v; };
    const ue = () => { let z = 0; while (bit() === 0) { if (++z > 32) throw new Error('ue'); } return z ? (2 ** z - 1) + u(z) : 0; };
    u(4); const maxSub = u(3); u(1);
    u(96);   // profile_tier_level umum: 2+1+5 + 32 + 48 + level 8
    const pp = [], lp = [];
    for (let i = 0; i < maxSub; i++) { pp.push(bit()); lp.push(bit()); }
    if (maxSub > 0) for (let i = maxSub; i < 8; i++) u(2);
    for (let i = 0; i < maxSub; i++) { if (pp[i]) u(88); if (lp[i]) u(8); }
    ue();   // sps id
    const chroma = ue(); if (chroma === 3) u(1);
    ue(); ue();   // lebar, tinggi
    if (bit()) { ue(); ue(); ue(); ue(); }   // conformance window
    const bd = ue() + 8; ue();
    const log2poc = ue() + 4;
    const subInfo = bit(); for (let i = subInfo ? 0 : maxSub; i <= maxSub; i++) { ue(); ue(); ue(); }
    ue(); ue(); ue(); ue(); ue(); ue();
    if (bit()) { if (bit()) throw new Error('scaling list'); }   // scaling_list_data tidak diurai
    bit(); bit();   // amp, sao
    if (bit()) { u(8); ue(); ue(); bit(); }   // pcm
    const nrps = ue(), nd = [];
    for (let i = 0; i < nrps; i++) {
      let inter = i !== 0 ? bit() : 0;
      if (inter) {
        if (i === nrps) ue();
        const ref = i - 1 - 0;   // delta_idx_minus1 hanya ada di slice header; di SPS selalu RefRpsIdx = i-1
        u(1); ue();
        let n = 0; for (let j = 0; j <= nd[ref]; j++) { const used = bit(); let use = 1; if (!used) use = bit(); if (used || use) n++; }
        nd.push(n);
      } else {
        const neg = ue(), posn = ue();
        for (let j = 0; j < neg + posn; j++) { ue(); bit(); }
        nd.push(neg + posn);
      }
    }
    if (bit()) { const n = ue(); for (let i = 0; i < n; i++) { u(log2poc); bit(); } }
    bit(); bit();   // temporal mvp, strong intra smoothing
    if (!bit()) return null;   // tidak ada VUI
    if (bit()) { if (u(8) === 255) u(32); }
    if (bit()) bit();
    if (bit()) {
      u(3); const full = bit();
      if (bit()) return { primaries: u(8), transfer: u(8), matrix: u(8), fullRange: !!full, bitDepth: bd };
    }
    return null;
  }
  function hvcSps(b, p, end) {   // SPS pertama (NAL tipe 33) dari larik hvcC
    let q = p + 22; const n = b[q++];
    for (let a = 0; a < n && q + 3 <= end; a++) {
      const type = b[q] & 0x3f, cnt = (b[q + 1] << 8) | b[q + 2]; q += 3;
      for (let i = 0; i < cnt && q + 2 <= end; i++) { const len = (b[q] << 8) | b[q + 1]; q += 2; if (type === 33 && q + len <= end) return b.subarray(q, q + len); q += len; }
    }
    return null;
  }

  function visualInfo(b, e, end) {   // kotak anak di dalam sample entry video (setelah 78 byte bidang visual)
    const d = dv(b), o = {};
    for (const k of kids(b, e + 86, end)) {
      const p = k.body;
      if (k.type === 'colr' && p + 11 <= k.end && fcc(b, p) === 'nclx') { o.primaries = d.getUint16(p + 4); o.transfer = d.getUint16(p + 6); o.matrix = d.getUint16(p + 8); o.fullRange = !!(b[p + 10] & 0x80); }
      else if (k.type === 'hvcC' && p + 22 <= k.end) { o.bitDepth = (b[p + 17] & 7) + 8; o.lenSize = (b[p + 21] & 3) + 1; o._sps = hvcSps(b, p, k.end); }
      else if (k.type === 'avcC' && p + 2 <= k.end && [66, 77, 88, 100].includes(b[p + 1])) o.bitDepth = 8;
      else if ((k.type === 'dvcC' || k.type === 'dvvC') && p + 5 <= k.end) o.dv = { profile: b[p + 2] >> 1, level: ((b[p + 2] & 1) << 5) | (b[p + 3] >> 3), compat: b[p + 4] >> 4 };
      else if (k.type === 'mdcv' && p + 24 <= k.end) { o.maxNits = d.getUint32(p + 16) / 10000; o.hasStatic = true; }
      else if (k.type === 'clli' && p + 4 <= k.end) { o.maxCll = d.getUint16(p); o.hasStatic = true; }
    }
    if ((!o.transfer || o.transfer === 2) && o._sps) {   // tidak ada colr -> baca VUI di SPS
      try { const v = spsVui(o._sps); if (v && v.transfer) { o.primaries = v.primaries; o.transfer = v.transfer; o.matrix = v.matrix; o.fullRange = v.fullRange; o.fromSps = true; } } catch (_) {}
    }
    delete o._sps;
    let kind = '';
    if (o.dv) kind = 'dv'; else if (o.transfer === 18) kind = 'hlg'; else if (o.transfer === 16) kind = 'pq'; else if (o.transfer || o.bitDepth === 8) kind = 'sdr'; else if (o.bitDepth > 8) kind = 'unk';
    return kind ? Object.assign(o, { kind }) : null;
  }
  // {main, sub, chip} untuk tampilan; null jika tidak diketahui
  function describeHdr(h) {
    if (!h || !h.kind) return null;
    const gamut = GAMUT[h.primaries] || '', bits = h.bitDepth ? h.bitDepth + '-bit' : '', peak = h.maxNits ? Math.round(h.maxNits) + ' nits' : (h.maxCll ? h.maxCll + ' nits' : '');
    if (h.kind === 'unk') return { main: h.bitDepth + '-bit', chip: '', sub: GAMUT[h.primaries] || '' };
    let main = 'SDR', chip = '', base = '';
    if (h.kind === 'dv') { const v = h.dv.profile + (h.dv.compat ? '.' + h.dv.compat : ''); main = 'Dolby Vision ' + v; chip = 'DV ' + v; base = { 1: 'HDR10', 2: 'SDR', 4: 'HDR (HLG)' }[h.dv.compat] || ({ 16: 'HDR (PQ)', 18: 'HDR (HLG)' }[h.transfer] || ''); }
    else if (h.kind === 'hlg') { main = h.dyn === 'vivid' ? 'HDR Vivid (HLG)' : 'HDR (HLG)'; chip = h.dyn === 'vivid' ? 'HDR Vivid' : 'HDR (HLG)'; }
    else if (h.kind === 'pq') { main = h.dyn === 'hdr10plus' ? 'HDR10+' : h.dyn === 'vivid' ? 'HDR Vivid' : (h.hasStatic || h.maxNits || h.maxCll) ? 'HDR10' : 'HDR (PQ)'; chip = main; }
    return { main, chip, sub: [base, [gamut, bits, peak].filter(Boolean).join(' · ')].filter(Boolean).join('\n') };
  }

  // Cari metadata HDR di NAL awal sampel pertama (HEVC): SEI 137/144 = metadata statis HDR10, T.35 Samsung 0x003C/0x0001 = HDR10+,
  // T.35 CUVA 0x26/0x0004 = HDR Vivid, NAL 62 = RPU Dolby Vision. Hanya bukti 'ada'; tidak adanya di sampel pertama bukan bukti mutlak.
  function scanNals(u8, lenSize) {
    const out = { static: false, hdr10plus: false, vivid: false, rpu: false }; let p = 0;
    while (p + lenSize + 2 <= u8.length) {
      let n = 0; for (let i = 0; i < lenSize; i++) n = n * 256 + u8[p + i];
      const s = p + lenSize, type = (u8[s] >> 1) & 0x3f;
      if (type === 62) out.rpu = true;
      if (type === 39 || type === 40) {   // SEI prefix / suffix
        let q = s + 2; const end = Math.min(s + n, u8.length);
        while (q + 2 < end) {
          let pt = 0, ps = 0; while (q < end && u8[q] === 0xff) { pt += 255; q++; } pt += u8[q++];
          while (q < end && u8[q] === 0xff) { ps += 255; q++; } ps += u8[q++];
          if (pt === 137 || pt === 144) out.static = true;
          if (pt === 4 && q + 6 <= end) {
            const cc = u8[q], prov = (u8[q + 1] << 8) | u8[q + 2], ori = (u8[q + 3] << 8) | u8[q + 4];
            if (cc === 0xb5 && prov === 0x003c && ori === 0x0001) out.hdr10plus = true;
            if (cc === 0x26 && prov === 0x0004) out.vivid = true;
          }
          q += ps;
        }
      }
      if (n <= 0) break;
      p = s + n;
    }
    return out;
  }

  function parseMoov(b, moov) {
    const d = dv(b);
    for (const trak of kids(b, moov.body, moov.end).filter((k) => k.type === 'trak')) {
      const mdia = child(b, trak, 'mdia'); if (!mdia) continue;
      const hdlr = child(b, mdia, 'hdlr'); if (!hdlr || fcc(b, hdlr.body + 8) !== 'vide') continue;
      const mdhd = child(b, mdia, 'mdhd'), minf = child(b, mdia, 'minf'), stbl = minf && child(b, minf, 'stbl');
      if (!mdhd || !stbl) continue;
      const v1 = b[mdhd.body] === 1;
      const timescale = d.getUint32(mdhd.body + (v1 ? 20 : 12));
      const mdur = v1 ? d.getUint32(mdhd.body + 24) * 4294967296 + d.getUint32(mdhd.body + 28) : d.getUint32(mdhd.body + 16);
      let width = 0, height = 0, codec = '', hdr = null;
      const stsd = child(b, stbl, 'stsd');
      if (stsd && stsd.body + 8 + 36 <= stsd.end) { const e = stsd.body + 8; codec = fcc(b, e + 4); width = d.getUint16(e + 32); height = d.getUint16(e + 34); try { hdr = visualInfo(b, e, Math.min(e + d.getUint32(e), stsd.end)); } catch (_) {} }
      const tkhd = child(b, trak, 'tkhd');
      if (tkhd) {   // rotasi 90/270 -> tukar lebar/tinggi
        const t1 = b[tkhd.body] === 1, m = tkhd.body + (t1 ? 52 : 40);
        if (m + 8 <= tkhd.end && d.getInt32(m) === 0 && d.getInt32(m + 4) !== 0) { const x = width; width = height; height = x; }
      }
      const stts = child(b, stbl, 'stts');
      let samples = 0, ticks = 0;
      if (stts) { const n = d.getUint32(stts.body + 4); for (let i = 0; i < n && stts.body + 8 + i * 8 + 8 <= stts.end; i++) { const c = d.getUint32(stts.body + 8 + i * 8), dl = d.getUint32(stts.body + 12 + i * 8); samples += c; ticks += c * dl; } }
      let sample0 = null;
      try {
        const stsz = child(b, stbl, 'stsz'), co = child(b, stbl, 'stco') || child(b, stbl, 'co64');
        if (stsz && co && d.getUint32(co.body + 4) > 0) {
          const fixed = d.getUint32(stsz.body + 4), size = fixed || d.getUint32(stsz.body + 12);
          const off = co.type === 'co64' ? d.getUint32(co.body + 8) * 4294967296 + d.getUint32(co.body + 12) : d.getUint32(co.body + 8);
          if (size > 0) sample0 = { off, size };
        }
      } catch (_) {}
      if (!timescale || !samples || !ticks) return null;   // fMP4 / tabel kosong
      let fps = samples / (ticks / timescale);
      const near = STD.reduce((a, x) => (Math.abs(x - fps) < Math.abs(a - fps) ? x : a), STD[0]);
      fps = Math.abs(near - fps) / near < 0.015 ? near : Math.round(fps * 100) / 100;
      return { width, height, fps, duration: mdur && timescale ? mdur / timescale : ticks / timescale, codec, hdr, sample0 };
    }
    return null;
  }

  // probe(url, {signal}) -> {width,height,fps,duration,codec,size,bytes,requests} | null
  async function probe(url, opts) {
    const signal = opts && opts.signal; const segs = []; let total = null, reqs = 0, bytes = 0;
    const have = (pos, len) => segs.find((s) => pos >= s.start && pos + len <= s.start + s.buf.length);
    async function window(pos, len) {
      let s = have(pos, len); if (s) return s;
      const want = Math.max(len, HEAD), end = (total != null ? Math.min(total - 1, pos + want - 1) : pos + want - 1);
      s = await fetchRange(url, pos, end, signal); reqs++; bytes += s.buf.length;
      if (s.total != null) total = s.total;
      segs.push(s); return have(pos, len) || null;
    }
    let pos = 0;
    for (let step = 0; step < MAX_STEPS; step++) {
      if (total != null && pos >= total) return null;
      const w = await window(pos, 16); if (!w) return null;
      const off = pos - w.start, d = dv(w.buf);
      if (off + 8 > w.buf.length) return null;
      let size = d.getUint32(off), hdr = 8; const type = fcc(w.buf, off + 4);
      if (size === 1) { if (off + 16 > w.buf.length) return null; size = d.getUint32(off + 8) * 4294967296 + d.getUint32(off + 12); hdr = 16; }
      else if (size === 0) size = (total != null ? total : 0) - pos;
      if (size < hdr) return null;
      if (type === 'moov') {
        if (size > MOOV_MAX) return null;
        const mw = await window(pos, size); if (!mw) return null;
        const info = parseMoov(mw.buf, { body: pos - mw.start + hdr, end: pos - mw.start + size });
        if (info && info.hdr && info.sample0 && /^(hvc1|hev1|dvh1|dvhe)$/.test(info.codec) && info.hdr.lenSize && !(opts && opts.noScan)) {
          try {
            const want = Math.min(info.sample0.size, 64 * 1024), sw = await window(info.sample0.off, want);
            if (sw) {
              const o = info.sample0.off - sw.start, sc = scanNals(sw.buf.subarray(o, o + want), info.hdr.lenSize);
              info.hdr.hasStatic = info.hdr.hasStatic || sc.static;
              if (sc.hdr10plus) info.hdr.dyn = 'hdr10plus'; else if (sc.vivid) info.hdr.dyn = 'vivid';
              if (sc.rpu) info.hdr.rpu = true;
            }
          } catch (e) { /* pemindaian opsional; abaikan */ }
        }
        return info ? Object.assign(info, { size: total || undefined, bytes, requests: reqs }) : null;
      }
      pos += size;
    }
    return null;
  }

  g.RehineMp4Probe = { probe, describeHdr, _parseMoov: parseMoov };
})(typeof window !== 'undefined' ? window : globalThis);
