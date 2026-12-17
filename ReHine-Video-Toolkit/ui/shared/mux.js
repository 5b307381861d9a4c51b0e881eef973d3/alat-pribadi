/* mux.js — menggabungkan MP4 video-saja + audio-saja (fragmented MP4 / DASH seperti dari YouTube)
   menjadi satu file MP4 berisi dua track. Tanpa ffmpeg, tanpa re-encode: hanya menyusun ulang box. */
(function (root) {
  const u32 = (u, o) => ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0;
  const w32 = (u, o, v) => { u[o] = (v >>> 24) & 255; u[o + 1] = (v >>> 16) & 255; u[o + 2] = (v >>> 8) & 255; u[o + 3] = v & 255; };
  const typeAt = (u, o) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);

  function kids(u, start, end) {
    const out = [];
    let p = start;
    while (p + 8 <= end) {
      let size = u32(u, p), hdr = 8;
      const type = typeAt(u, p + 4);
      if (size === 1) { size = u32(u, p + 8) * 4294967296 + u32(u, p + 12); hdr = 16; }
      else if (size === 0) size = end - p;
      if (size < hdr || p + size > end) throw new Error("box rusak: " + type);
      out.push({ type, start: p, end: p + size, hdr });
      p += size;
    }
    return out;
  }
  const find = (l, t) => l.find((b) => b.type === t);
  const findAll = (l, t) => l.filter((b) => b.type === t);

  function mk(type, ...parts) {
    let len = 8;
    for (const p of parts) len += p.length;
    const o = new Uint8Array(len);
    w32(o, 0, len);
    for (let i = 0; i < 4; i++) o[4 + i] = type.charCodeAt(i);
    let p = 8;
    for (const x of parts) { o.set(x, p); p += x.length; }
    return o;
  }

  async function readTop(blob) {
    const boxes = [];
    let pos = 0;
    while (pos + 8 <= blob.size) {
      const h = new Uint8Array(await blob.slice(pos, pos + 16).arrayBuffer());
      let size = u32(h, 0), hdr = 8;
      const type = typeAt(h, 4);
      if (size === 1) { size = u32(h, 8) * 4294967296 + u32(h, 12); hdr = 16; }
      else if (size === 0) size = blob.size - pos;
      if (size < hdr || pos + size > blob.size) break;
      boxes.push({ type, pos, size, hdr });
      pos += size;
    }
    return boxes;
  }

  async function readInit(blob, top) {
    const mb = find(top, "moov");
    if (!mb) throw new Error("moov tidak ditemukan");
    const u = new Uint8Array(await blob.slice(mb.pos, mb.pos + mb.size).arrayBuffer());
    const moov = kids(u, 0, u.length)[0];
    const ch = kids(u, moov.start + moov.hdr, moov.end);
    const mvhd = find(ch, "mvhd"), mvex = find(ch, "mvex"), traks = findAll(ch, "trak");
    if (!mvhd || !mvex || !traks.length) throw new Error("bukan fragmented MP4 (tidak ada mvex)");
    const trak = traks[0];
    const tch = kids(u, trak.start + trak.hdr, trak.end);
    const tkhd = find(tch, "tkhd"), mdia = find(tch, "mdia");
    const mch = kids(u, mdia.start + mdia.hdr, mdia.end);
    const mdhd = find(mch, "mdhd");
    const mv = u[mdhd.start + mdhd.hdr];
    const timescale = u32(u, mdhd.start + mdhd.hdr + (mv === 1 ? 20 : 12));
    const tv = u[tkhd.start + tkhd.hdr];
    const tidOff = tkhd.start + tkhd.hdr + (tv === 1 ? 20 : 12);
    const xch = kids(u, mvex.start + mvex.hdr, mvex.end);
    const trex = find(xch, "trex");
    if (!trex) throw new Error("trex tidak ditemukan");
    const mvv = u[mvhd.start + mvhd.hdr];
    return {
      u, mvhd, trak, trex, timescale, tidOff,
      trexTidOff: trex.start + trex.hdr + 4,
      defDur: u32(u, trex.start + trex.hdr + 12),
      movieTimescale: u32(u, mvhd.start + mvhd.hdr + (mvv === 1 ? 20 : 12))
    };
  }

  function trunDuration(b, trun, defDur) {
    const p = trun.start + trun.hdr;
    const flags = u32(b, p) & 0xffffff;
    const n = u32(b, p + 4);
    if (!(flags & 0x100)) return n * defDur;
    let o = p + 8;
    if (flags & 1) o += 4;
    if (flags & 4) o += 4;
    const per = 4 + ((flags & 0x200) ? 4 : 0) + ((flags & 0x400) ? 4 : 0) + ((flags & 0x800) ? 4 : 0);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += u32(b, o + i * per);
    return sum;
  }

  async function readFragments(blob, top, info) {
    const frags = [];
    let running = 0;
    for (let i = 0; i < top.length; i++) {
      const mb = top[i];
      if (mb.type !== "moof") continue;
      const md = top[i + 1];
      if (!md || md.type !== "mdat") throw new Error("moof tanpa mdat");
      const bytes = new Uint8Array(await blob.slice(mb.pos, mb.pos + mb.size).arrayBuffer());
      const moof = kids(bytes, 0, bytes.length)[0];
      const ch = kids(bytes, moof.start + moof.hdr, moof.end);
      const mfhd = find(ch, "mfhd");
      const trafs = findAll(ch, "traf");
      if (!mfhd || trafs.length !== 1) throw new Error("moof dengan banyak track tidak didukung");
      const tch = kids(bytes, trafs[0].start + trafs[0].hdr, trafs[0].end);
      const tfhd = find(tch, "tfhd"), tfdt = find(tch, "tfdt");
      const truns = findAll(tch, "trun");
      const tfp = tfhd.start + tfhd.hdr;
      const tfFlags = u32(bytes, tfp) & 0xffffff;
      if (tfFlags & 1) throw new Error("base-data-offset tidak didukung");
      let defDur = info.defDur;
      let o = tfp + 8;
      if (tfFlags & 2) o += 4;
      if (tfFlags & 8) defDur = u32(bytes, o);
      let dur = 0;
      for (const t of truns) dur += trunDuration(bytes, t, defDur);
      let ticks = running;
      if (tfdt) {
        const p = tfdt.start + tfdt.hdr;
        ticks = bytes[p] === 1 ? u32(bytes, p + 4) * 4294967296 + u32(bytes, p + 8) : u32(bytes, p + 4);
      }
      running = ticks + dur;
      frags.push({
        bytes, mdat: md,
        seqOff: mfhd.start + mfhd.hdr + 4,
        tidOff: tfp + 4,
        t: ticks / info.timescale,
        end: (ticks + dur) / info.timescale
      });
      i++;
    }
    return frags;
  }

  function buildMoov(v, a, totalSec) {
    const vtrak = v.u.slice(v.trak.start, v.trak.end);
    const atrak = a.u.slice(a.trak.start, a.trak.end);
    w32(vtrak, v.tidOff - v.trak.start, 1);
    w32(atrak, a.tidOff - a.trak.start, 2);
    const vtrex = v.u.slice(v.trex.start, v.trex.end);
    const atrex = a.u.slice(a.trex.start, a.trex.end);
    w32(vtrex, v.trexTidOff - v.trex.start, 1);
    w32(atrex, a.trexTidOff - a.trex.start, 2);
    const mvhd = v.u.slice(v.mvhd.start, v.mvhd.end);
    w32(mvhd, mvhd.length - 4, 3); // next_track_ID
    const fd = Math.round(totalSec * v.movieTimescale);
    const mp = new Uint8Array(12); // mehd versi 1: [versi+flags 4][fragment_duration 8]
    mp[0] = 1;
    w32(mp, 4, Math.floor(fd / 4294967296));
    w32(mp, 8, fd >>> 0);
    const mehd = mk("mehd", mp);
    return mk("moov", mvhd, vtrak, atrak, mk("mvex", mehd, vtrex, atrex));
  }

  function ftypBox() {
    const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    const parts = [enc("isom"), new Uint8Array([0, 0, 2, 0]), enc("isom"), enc("iso5"), enc("iso6"), enc("avc1"), enc("mp41")];
    return mk("ftyp", ...parts);
  }

  async function muxFragmentedMp4(videoBlob, audioBlob) {
    const [vt, at] = await Promise.all([readTop(videoBlob), readTop(audioBlob)]);
    const v = await readInit(videoBlob, vt);
    const a = await readInit(audioBlob, at);
    const vf = await readFragments(videoBlob, vt, v);
    const af = await readFragments(audioBlob, at, a);
    if (!vf.length || !af.length) throw new Error("tidak ada fragmen (bukan fragmented MP4)");
    const total = Math.max(vf[vf.length - 1].end, af[af.length - 1].end);
    const all = [
      ...vf.map((f) => ({ ...f, tid: 1, blob: videoBlob })),
      ...af.map((f) => ({ ...f, tid: 2, blob: audioBlob }))
    ].sort((x, y) => x.t - y.t || x.tid - y.tid);
    const parts = [ftypBox(), buildMoov(v, a, total)];
    all.forEach((f, i) => {
      w32(f.bytes, f.seqOff, i + 1);
      w32(f.bytes, f.tidOff, f.tid);
      parts.push(f.bytes, f.blob.slice(f.mdat.pos, f.mdat.pos + f.mdat.size));
    });
    return new Blob(parts, { type: "video/mp4" });
  }

  root.muxFragmentedMp4 = muxFragmentedMp4;
})(typeof globalThis !== "undefined" ? globalThis : this);
