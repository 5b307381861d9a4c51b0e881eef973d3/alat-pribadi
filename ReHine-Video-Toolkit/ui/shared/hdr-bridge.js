/* Jembatan ke aplikasi SDR2HDR (APK) lewat server lokal 127.0.0.1:8788.
   API: GET /health · POST /convert?mode=&name= · GET /job/<id> · GET /result/<id> · DELETE /job/<id> */
(function () {
  'use strict';
  const BASE = 'http://127.0.0.1:8788';
  const MODES = ['hlg', 'hdr10plus', 'dv84', 'dv81'];
  const fail = (code, msg) => { const e = new Error(msg || code); e.code = code; return e; };

  async function health(ms) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms || 2500);
    try {
      const r = await fetch(BASE + '/health', { cache: 'no-store', signal: ctl.signal });
      if (!r.ok) return null;
      const d = await r.json();
      return d && d.app === 'sdr2hdr' ? d : null;
    } catch (_) { return null; } finally { clearTimeout(tm); }
  }

  // Menyalakan Bridge di aplikasi lewat tautan intent (APK harus sudah terpasang).
  function activate() {
    const u = 'intent://bridge/start#Intent;scheme=rehinesdr2hdr;package=com.rehine.sdrtohdr;component=com.rehine.sdrtohdr/com.rehine.sdrtohdr.bridge.BridgeEntryActivity;end';
    try { window.location.href = u; } catch (_) {}
  }

  async function ensure(wait) {
    let h = await health();
    if (h) return h;
    activate();
    const end = Date.now() + (wait || 9000);
    while (Date.now() < end) { await new Promise((r) => setTimeout(r, 900)); h = await health(1500); if (h) return h; }
    return null;
  }

  /** Kirim file, tunggu konversi, kembalikan Blob hasil. */
  async function convert(file, mode, o) {
    o = o || {};
    const sig = o.signal, say = o.onStatus || function () {}, prog = o.onProgress || function () {};
    if (MODES.indexOf(mode) < 0) throw fail('mode', 'mode tidak dikenal');
    const h = await health(4000);
    if (!h) throw fail('off', 'APK SDR2HDR tidak terhubung');
    if (h.licensed === false) throw fail('license', 'lisensi APK tidak aktif');
    if (h.busy) throw fail('busy', 'APK sedang memproses video lain');
    let job = null;
    const cleanup = () => { if (job) fetch(BASE + '/job/' + encodeURIComponent(job), { method: 'DELETE' }).catch(() => {}); };
    try {
      say('send');
      const r = await fetch(BASE + '/convert?mode=' + encodeURIComponent(mode) + '&name=' + encodeURIComponent(file.name || 'video.mp4'),
        { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file, signal: sig });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.job) throw fail('send', d.error || ('HTTP ' + r.status));
      job = d.job;
      for (;;) {
        if (sig && sig.aborted) throw fail('abort', 'dibatalkan');
        const sr = await fetch(BASE + '/job/' + encodeURIComponent(job), { cache: 'no-store', signal: sig });
        const s = await sr.json().catch(() => ({}));
        if (!sr.ok) throw fail('job', s.error || ('HTTP ' + sr.status));
        if (s.state === 'error') throw fail('conv', s.error || 'konversi gagal');
        if (s.state === 'done') break;
        const p = Math.max(0, Math.min(100, Number(s.progress) || 0));
        say(s.state === 'queued' ? 'queue' : 'run', p); prog(p / 100);
        await new Promise((res) => setTimeout(res, 900));
      }
      say('get');
      const rr = await fetch(BASE + '/result/' + encodeURIComponent(job), { signal: sig });
      if (!rr.ok) { const e = await rr.json().catch(() => ({})); throw fail('result', e.error || ('HTTP ' + rr.status)); }
      const blob = await rr.blob();
      if (!blob.size) throw fail('result', 'hasil kosong');
      return blob;
    } catch (e) {
      if (sig && sig.aborted) { const a = fail('abort', 'dibatalkan'); a.name = 'AbortError'; throw a; }
      throw e;
    } finally { cleanup(); }
  }

  window.RehineHdrBridge = { BASE, MODES, health, activate, ensure, convert };
})();
