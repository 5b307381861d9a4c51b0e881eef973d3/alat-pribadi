// RE:HINE — TikTok Statistics (dipakai popup).
// Alur: tempel link video -> SCAN -> panggil API tikwm (data video, hd=1), lalu baca Resolusi/FPS langsung dari link videonya,
// lalu tampilkan ringkasan. Semua teks dari API dipasang lewat textContent (aman dari injeksi HTML).
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  if (!$('statsBtn')) return;

  const TIKWM_API = (link) => 'https://www.tikwm.com/api/?url=' + encodeURIComponent(link) + '&hd=1';   // sumber data video
  const MEDIA_URL = (id) => 'https://www.tikwm.com/video/media/play/' + id + '.mp4';
  const TIMEOUT_MS = 25000;

  const TXT = {
    id: {
      button: 'STATISTIK TIKTOK', back: 'KEMBALI', sub: 'Penganalisis Metadata & Stream',
      placeholder: 'Tempel link video TikTok', scan: 'PINDAI', paste: 'TEMPEL', clear: 'HAPUS', pasteFail: 'Tidak bisa membaca clipboard. Tempel manual (Ctrl+V).', scanning: 'MEMINDAI…',
      badUrl: 'Masukkan link video TikTok yang valid.', failed: 'Gagal memindai: ', partial: 'Sebagian data tidak tersedia dari sumber ini.',
      creator: 'Kreator', uploaded: 'Tanggal Upload', region: 'Wilayah', shadowban: 'Shadowban',
      safe: 'Aman', banned: 'Dibatasi',
      resolution: 'Resolusi', fps: 'Frame Rate (FPS)', bitrate: 'Bitrate', duration: 'Durasi', size: 'Ukuran File', hdr: 'Format', method: 'Metode', undetected: 'Tidak terdeteksi',
      views: 'Tayangan', likes: 'Suka', comments: 'Komentar', shares: 'Dibagikan', saves: 'Disimpan', engagement: 'Interaksi'
    },
    en: {
      button: 'TIKTOK STATISTICS', back: 'BACK', sub: 'Metadata & Stream Analyser',
      placeholder: 'Paste a TikTok video link', scan: 'SCAN', paste: 'PASTE', clear: 'CLEAR', pasteFail: 'Cannot read the clipboard. Paste manually (Ctrl+V).', scanning: 'SCANNING…',
      badUrl: 'Enter a valid TikTok video link.', failed: 'Scan failed: ', partial: 'Some data is not available from this source.',
      creator: 'Creator', uploaded: 'Upload Date', region: 'Region', shadowban: 'Shadowban',
      safe: 'Safe', banned: 'Restricted',
      resolution: 'Resolution', fps: 'Frame Rate (FPS)', bitrate: 'Bitrate', duration: 'Duration', size: 'File Size', hdr: 'Format', method: 'Method', undetected: 'Undetected',
      views: 'Views', likes: 'Likes', comments: 'Comments', shares: 'Shares', saves: 'Saves', engagement: 'Engagement'
    }
  };
  let lang = /^id/i.test(navigator.language || '') ? 'id' : 'en';
  const T = (k) => TXT[lang][k] || TXT.en[k] || k;
  const DASH = '—';

  /* ---------- baca field dari respons (nama field bisa berbeda antar sumber) ---------- */
  const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  function pick(roots, paths) {
    for (const root of roots) {
      if (!root || typeof root !== 'object') continue;
      for (const p of paths) {
        const v = get(root, p);
        if (v !== undefined && v !== null && v !== '') return v;
      }
    }
    return undefined;
  }
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : undefined; };

  /* ---------- format ---------- */
  const fmtInt = (n) => (n === undefined ? DASH : n.toLocaleString(lang === 'id' ? 'id-ID' : 'en-US'));
  function fmtSize(b) {
    if (!b) return DASH;
    const u = ['B', 'KB', 'MB', 'GB']; let i = 0, x = b;
    while (x >= 1024 && i < 3) { x /= 1024; i++; }
    return x.toFixed(i ? 2 : 0) + ' ' + u[i];
  }
  function fmtBitrate(bps) {
    if (!bps) return DASH;
    return bps >= 1e6 ? (bps / 1e6).toFixed(2) + ' Mbps' : Math.round(bps / 1e3) + ' kbps';
  }
  function fmtDuration(s) {
    if (!s) return DASH;
    const m = Math.floor(s / 60), r = Math.round(s % 60);
    return m + ':' + String(r).padStart(2, '0');
  }
  function fmtDate(unix) {
    if (!unix) return DASH;
    return new Date(unix * 1000).toLocaleString(lang === 'id' ? 'id-ID' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
  }
  // ID video TikTok menyimpan waktu upload (detik unix) di 32 bit teratasnya.
  function uploadTimeFromId(id) {
    try { return Number(BigInt(id) >> 32n); } catch (_) { return undefined; }
  }

  // Kode negara -> nama (Indonesia memakai daftar sendiri; selain itu Intl.DisplayNames, terakhir kode aslinya)
  const REGION_ID = {
    ID: 'Indonesia', MY: 'Malaysia', SG: 'Singapura', US: 'Amerika Serikat',
    TH: 'Thailand', VN: 'Vietnam', PH: 'Filipina', JP: 'Jepang',
    KR: 'Korea Selatan', GB: 'Inggris', AU: 'Australia', BR: 'Brasil',
    DE: 'Jerman', FR: 'Prancis', IN: 'India', RU: 'Rusia',
    CA: 'Kanada', MX: 'Meksiko', IT: 'Italia', ES: 'Spanyol',
    NL: 'Belanda', TR: 'Turki', SA: 'Arab Saudi', AE: 'UEA',
    CN: 'Tiongkok', TW: 'Taiwan', HK: 'Hong Kong'
  };
  function regionName(code) {
    const c = String(code || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(c)) return String(code || DASH);
    if (lang === 'id' && REGION_ID[c]) return REGION_ID[c];
    try { const n = new Intl.DisplayNames([lang === 'id' ? 'id' : 'en'], { type: 'region' }).of(c); if (n && n !== c) return n; } catch (_) {}
    return c;
  }

  /* ---------- jaringan ---------- */
  async function getJson(url, timeoutMs) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs || TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: ctl.signal, cache: 'no-store', headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally { clearTimeout(timer); }
  }

  const isTikTokUrl = (s) => {
    try { const u = new URL(s); return u.protocol.startsWith('http') && /(^|\.)tiktok\.com$/i.test(u.hostname); }
    catch (_) { return false; }
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const isEmpty = (v) => v === undefined || v === null || v === '' || v === 0 || v === '0';

  // Isi nilai yang kosong di `base` dari `extra` (tanpa menimpa nilai yang sudah ada).
  function fillGaps(base, extra) {
    if (!extra || typeof extra !== 'object') return base;
    for (const k of Object.keys(extra)) {
      const v = extra[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (!base[k] || typeof base[k] !== 'object') base[k] = {};
        fillGaps(base[k], v);
      } else if (isEmpty(base[k]) && !isEmpty(v)) base[k] = v;
    }
    return base;
  }

  // Respons dianggap lengkap bila statistik dan data creator ada.
  function isComplete(r, latest) {
    const roots = [r, r && r.data, r && r.stats, r && r.statistics];
    const hasStats = pick(roots, ['play_count', 'playCount', 'views']) !== undefined;
    const hasCreator = !!pick(roots, ['author_unique_id', 'author.unique_id', 'author.uniqueId', 'unique_id']);
    return hasStats && hasCreator && !(latest && latest.is_fallback);
  }

  // Data video dari tikwm (hd=1). Batas tikwm ~1 permintaan/detik, jadi ulang dengan jeda; bila tetap gagal,
  // gabungkan hasil yang ada.
  async function resolveWithRetry(link) {
    const merged = {};
    let lastErr = null;
    for (let i = 0; i < 3; i++) {
      try {
        const r = await getJson(TIKWM_API(link));
        if (r && r.code !== undefined && Number(r.code) !== 0) throw new Error(String(r.msg || 'tikwm error'));
        fillGaps(merged, r);
        if (isComplete(merged, r)) return merged;
      } catch (err) { lastErr = err; }
      if (i < 2) await sleep(1300);
    }
    if (!Object.keys(merged).length) throw lastErr || new Error('respons kosong');
    return merged;
  }

  // Resolusi + FPS dibaca langsung dari link video tikwm (play, lalu hdplay, lalu link tikwm berdasarkan ID):
  // 1) metadata MP4 lewat Range seperti ffprobe (puluhan KB, bukan unduh penuh), 2) cadangan: elemen <video> tersembunyi.
  async function readStream(resolved, id) {
    const roots = [resolved, resolved && resolved.data];
    const candidates = [pick(roots, ['play']), pick(roots, ['hdplay']), id ? MEDIA_URL(id) : null]
      .filter((u, i, a) => typeof u === 'string' && /^https?:\/\//.test(u) && a.indexOf(u) === i);
    const ok = (b) => b && b.width && b.height && b.fps;
    let best = null, err = '';
    if (globalThis.RehineMp4Probe) {
      for (const u of candidates) {
        const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 15000);
        try {
          const p = await RehineMp4Probe.probe(u, { signal: ac.signal });
          if (p && p.width) best = fillGaps(best || {}, { width: p.width, height: p.height, fps: p.fps, duration: p.duration, size: p.size, hdr: p.hdr });
          if (ok(best)) return best;
        } catch (e) { err = (e && e.name === 'AbortError') ? 'timeout' : String((e && e.message) || e); console.warn('[RE:HINE] baca MP4 langsung gagal:', err); } finally { clearTimeout(tm); }
      }
    }
    for (const u of candidates.slice(0, 2)) {
      const p = await probeVideo(u);
      if (p) return fillGaps(best || {}, p);
    }
    return best || { _err: err || 'tidak ada respons' };
  }

  // Cadangan tanpa server: muat video ke <video> tersembunyi, ambil videoWidth/Height dan ukur FPS dari jarak antar-frame.
  function probeVideo(url) {
    return new Promise((resolve) => {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
      v.style.cssText = 'position:fixed;left:-9999px;width:2px;height:2px;opacity:0;pointer-events:none';
      let done = false, w = 0, h = 0, minDt = Infinity, last = null, frames = 0;
      const finish = (ok) => {
        if (done) return; done = true; clearTimeout(timer);
        try { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); } catch (_) {}
        if (!ok || !w || !h) return resolve(null);
        let fps = Number.isFinite(minDt) && minDt > 0 ? 1 / minDt : 0;
        const std = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120];
        const near = std.reduce((b, x) => (Math.abs(x - fps) < Math.abs(b - fps) ? x : b), std[0]);
        const close = fps && Math.abs(near - fps) / near < 0.03;
        fps = close ? near : (fps ? Math.round(fps * 100) / 100 : 0);
        resolve({ width: w, height: h, fps: fps || undefined });
      };
      const timer = setTimeout(() => finish(true), 12000);
      v.addEventListener('error', () => finish(false));
      v.addEventListener('loadedmetadata', () => { w = v.videoWidth; h = v.videoHeight; });
      const tick = (_, md) => {
        if (done) return;
        if (last !== null && md.mediaTime > last) { minDt = Math.min(minDt, md.mediaTime - last); }
        last = md.mediaTime; frames++;
        if (frames >= 12) return finish(true);
        v.requestVideoFrameCallback(tick);
      };
      document.body.appendChild(v);
      v.src = url;
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick);
      v.play().catch(() => { if (w && h) finish(true); });
    });
  }

  async function scan(link) {
    // Pastikan header tikwm terpasang; service worker di HP sering tidak aktif.
    try { if (globalThis.RehineApiHeaders) await RehineApiHeaders.ensure(); } catch (_) {}
    const resolved = await resolveWithRetry(link);
    const roots = [resolved, resolved && resolved.data, resolved && resolved.stats, resolved && resolved.statistics];
    const id = String(pick(roots, ['id', 'aweme_id', 'video_id']) || (link.match(/\/(?:video|photo)\/(\d+)/) || [])[1] || '');
    const stream = await readStream(resolved, id);

    const duration = num(pick(roots, ['duration']));
    const size = num(stream && stream.size) || num(pick(roots, ['size']));
    const w = num(stream && stream.width) || num(pick(roots, ['w', 'width']));
    const h = num(stream && stream.height) || num(pick(roots, ['h', 'height']));
    const views = num(pick(roots, ['play_count', 'playCount', 'views']));
    const likes = num(pick(roots, ['digg_count', 'diggCount', 'like_count', 'likes']));
    const comments = num(pick(roots, ['comment_count', 'commentCount']));
    const shares = num(pick(roots, ['share_count', 'shareCount']));
    const saves = num(pick(roots, ['collect_count', 'collectCount', 'favorite_count']));
    const nff = pick(roots, ['is_nff_or_nr', 'isNffOrNr']);

    let engagement;
    if (views) engagement = ((likes || 0) + (comments || 0) + (shares || 0) + (saves || 0)) / views * 100;

    const username = pick(roots, ['author_unique_id', 'author.unique_id', 'author.uniqueId', 'unique_id']);
    return {
      username: username ? '@' + String(username).replace(/^@/, '') : DASH,
      nickname: pick(roots, ['author_nickname', 'author.nickname', 'nickname']) || '',
      title: pick(roots, ['title', 'desc']) || '',
      uploaded: num(pick(roots, ['create_time', 'createTime'])) || uploadTimeFromId(id),
      region: pick(roots, ['region']) || DASH,
      shadowban: nff === undefined ? DASH : (nff === true || nff === 'true' ? 'banned' : 'safe'),
      resolution: w && h ? w + '×' + h : DASH,
      fps: stream && stream.fps ? String(Math.round(stream.fps * 100) / 100) : DASH,
      bitrate: size && duration ? size * 8 / duration : 0,
      duration, size,
      hdr: stream && stream.hdr ? stream.hdr : null,
      views, likes, comments, shares, saves, engagement
    };
  }

  /* ---------- tampilan ---------- */
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  let last = null;

  function cell(label, value, extraClass) {
    const c = el('div', 'stats-cell' + (extraClass ? ' ' + extraClass : ''));
    c.append(el('span', '', label), el('b', '', value));
    return c;
  }

  function render() {
    $('statsSub').textContent = T('sub');
    $('statsUrl').placeholder = T('placeholder');
    if (!$('statsScan').disabled) $('statsScan').textContent = T('scan');
    $('statsPaste').textContent = T('paste');
    $('statsClear').textContent = T('clear');
    $('statsText').textContent = $('statsPanel').hidden ? T('button') : T('back');
    $('statsBtn').classList.toggle('is-back', !$('statsPanel').hidden);

    const box = $('statsResult');
    box.replaceChildren();
    if (!last) { box.hidden = true; return; }
    const d = last;

    const creator = el('div', 'stats-creator');
    creator.append(el('span', '', T('creator')), el('b', '', d.username));
    if (d.nickname) creator.append(el('em', '', d.nickname));
    if (d.title) creator.append(el('small', '', d.title));

    const shadow = d.shadowban === 'safe' ? T('safe') : d.shadowban === 'banned' ? T('banned') : DASH;
    const info = el('div', 'stats-grid');
    info.append(
      cell(T('uploaded'), fmtDate(d.uploaded), 'wide'),
      cell(T('region'), regionName(d.region)),
      cell(T('shadowban'), shadow, 'shadow-' + d.shadowban)
    );

    const stream = el('div', 'stats-grid');
    stream.append(
      cell(T('resolution'), d.resolution), cell(T('fps'), d.fps), cell(T('bitrate'), fmtBitrate(d.bitrate)),
      cell(T('duration'), fmtDuration(d.duration)), cell(T('size'), fmtSize(d.size))
    );
    { const hd = globalThis.RehineMp4Probe && RehineMp4Probe.describeHdr(d.hdr); if (hd) { const c = cell(T('hdr'), hd.main, ['sdr', 'unk'].includes(d.hdr.kind) ? '' : 'hdr-on'); if (hd.sub) c.append(el('small', '', hd.sub)); stream.append(c); } }

    const eng = el('div', 'stats-grid');
    eng.append(
      cell(T('views'), fmtInt(d.views)), cell(T('likes'), fmtInt(d.likes)), cell(T('comments'), fmtInt(d.comments)),
      cell(T('shares'), fmtInt(d.shares)), cell(T('saves'), fmtInt(d.saves)),
      cell(T('engagement'), d.engagement === undefined ? DASH : d.engagement.toFixed(2) + '%')
    );

    box.append(creator, info, stream, eng);
    if (d.views === undefined) box.append(el('div', 'stats-note', T('partial')));
    box.hidden = false;
  }

  function message(text, isError) {
    const m = $('statsMsg');
    m.textContent = text || '';
    m.classList.toggle('error', !!isError);
  }

  /* ---------- event ---------- */
  $('statsBtn').addEventListener('click', () => {
    const panel = $('statsPanel');
    panel.hidden = !panel.hidden;
    $('statsBtn').setAttribute('aria-expanded', String(!panel.hidden));
    // Saat TIKTOK STATISTICS terbuka, kartu pengaturan uploader disembunyikan supaya tampilan bersih.
    const ctrl = $('ctrlCard'); if (ctrl) ctrl.hidden = !panel.hidden;
    if (!panel.hidden) $('statsUrl').focus();
    render();
  });

  $('statsPaste').addEventListener('click', async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) { $('statsUrl').value = text; message(''); }
    } catch (_) { message(T('pasteFail'), true); }
  });

  $('statsClear').addEventListener('click', () => {
    $('statsUrl').value = '';
    last = null;
    message('');
    render();
    $('statsUrl').focus();
  });

  $('statsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const link = $('statsUrl').value.trim();
    if (!isTikTokUrl(link)) { message(T('badUrl'), true); return; }

    message('');
    const btn = $('statsScan');
    btn.disabled = true; btn.textContent = T('scanning');
    try {
      last = await scan(link);
    } catch (err) {
      last = null;
      message(T('failed') + (err && err.name === 'AbortError' ? 'timeout' : (err && err.message) || err), true);
    } finally {
      btn.disabled = false;
      render();
    }
  });

  try {
    chrome.storage.local.get({ rehineLang: null }, (r) => { if (r && r.rehineLang) lang = r.rehineLang; render(); });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area === 'local' && ch.rehineLang && ch.rehineLang.newValue) { lang = ch.rehineLang.newValue; render(); }
    });
  } catch (_) {}
  render();
})();
