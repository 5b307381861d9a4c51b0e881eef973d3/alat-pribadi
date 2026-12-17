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
      durLbl: 'Durasi',
      listBtn: 'PLATFORM', listTitle: 'Platform yang didukung',
      pTiktok: 'Video + statistik lengkap', pInstagram: 'Reel, post, dan foto', pFacebook: 'Video dan Reel', pYoutube: 'Video dan Shorts', pThreads: 'Video dan foto post', pX: 'Video dan foto, pilihan kualitas',
      quality: 'Kualitas', source: 'Sumber', merging: 'MENGGABUNGKAN…', audioWord: 'audio', videoWord: 'video',
      audioOnly: 'Pilihan audio saja tidak bisa dikirim ke Status WhatsApp.', noMedia: 'Media tidak ditemukan.', waLong2: 'Durasi video {d} melebihi batas: Status WhatsApp maksimal 1 menit 30 detik.', dlSplit: 'Digabung gagal, disimpan sebagai 2 berkas.',
      button: 'STATISTIK & UNDUH', back: 'KEMBALI', sub: 'Penganalisis Metadata & Stream',
      placeholder: 'Tempel URL', scan: 'PINDAI', paste: 'TEMPEL', clear: 'HAPUS', pasteFail: 'Tidak bisa membaca clipboard. Tempel manual (Ctrl+V).', scanning: 'MEMINDAI…',
      wa: 'KIRIM KE STATUS WHATSAPP', waCap: 'Keterangan status (opsional)', waFetch: 'MENGAMBIL VIDEO', waSending: 'MENGIRIM…', waLong: 'Durasi video melebihi batas: Status WhatsApp maksimal 1 menit 30 detik.', dl: 'UNDUH VIDEO', dlBusy: 'MENGUNDUH', dlDone: 'Video tersimpan.', dlFail: 'Gagal mengunduh video: ', dlNone: 'Link video tidak tersedia dari sumber ini.',
      badUrl: 'Masukkan link yang valid: TikTok, Instagram, Facebook, YouTube, Threads, atau X.', failed: 'Gagal memindai: ', partial: 'Sebagian data tidak tersedia dari sumber ini.',
      creator: 'Kreator', uploaded: 'Tanggal Upload', region: 'Wilayah', shadowban: 'Shadowban',
      safe: 'Aman', banned: 'Dibatasi',
      resolution: 'Resolusi', fps: 'Frame Rate (FPS)', bitrate: 'Bitrate', duration: 'Durasi', size: 'Ukuran File', hdr: 'Format', method: 'Metode', undetected: 'Tidak terdeteksi',
      views: 'Tayangan', likes: 'Suka', comments: 'Komentar', shares: 'Dibagikan', saves: 'Disimpan', engagement: 'Interaksi'
    },
    en: {
      durLbl: 'Duration',
      listBtn: 'PLATFORMS', listTitle: 'Supported platforms',
      pTiktok: 'Video + full statistics', pInstagram: 'Reels, posts and photos', pFacebook: 'Videos and Reels', pYoutube: 'Videos and Shorts', pThreads: 'Post videos and photos', pX: 'Videos and photos, quality choice',
      quality: 'Quality', source: 'Source', merging: 'MERGING…', audioWord: 'audio', videoWord: 'video',
      audioOnly: 'Audio-only options cannot be sent to WhatsApp Status.', noMedia: 'No media found.', waLong2: 'Video length {d} is over the limit: WhatsApp Status allows 1 minute 30 seconds at most.', dlSplit: 'Merging failed; saved as 2 files.',
      button: 'STATS & DOWNLOAD', back: 'BACK', sub: 'Metadata & Stream Analyser',
      placeholder: 'Paste URL', scan: 'SCAN', paste: 'PASTE', clear: 'CLEAR', pasteFail: 'Cannot read the clipboard. Paste manually (Ctrl+V).', scanning: 'SCANNING…',
      wa: 'SEND TO WHATSAPP STATUS', waCap: 'Status caption (optional)', waFetch: 'FETCHING VIDEO', waSending: 'SENDING…', waLong: 'Video is too long: WhatsApp Status allows 1 minute 30 seconds at most.', dl: 'DOWNLOAD VIDEO', dlBusy: 'DOWNLOADING', dlDone: 'Video saved.', dlFail: 'Download failed: ', dlNone: 'No video link available from this source.',
      badUrl: 'Enter a valid link: TikTok, Instagram, Facebook, YouTube, Threads or X.', failed: 'Scan failed: ', partial: 'Some data is not available from this source.',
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
  const fmtMB = (b, approx) => (approx ? '~' : '') + (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');   // MB; di bawah 1 MB ditulis KB
  // Nama pilihan: resolusi piksel (mis. 720x1280) bila diketahui, kalau tidak label biasa.
  const dimOf = (o) => (o && o.w > 0 && o.h > 0 ? o.w + 'x' + o.h : '');
  const optName = (o) => (dimOf(o) ? dimOf(o) + (o.tag ? ' (' + o.tag + ')' : '') : o.label);
  // Buang pilihan kualitas yang ukurannya tidak diketahui (selama masih ada pilihan lain yang punya ukuran).
  const pruneNoSize = (c) => {
    if (c && c.options && c.options.length > 1 && c.options.some((o) => o.size > 0)) {
      const before = c.options.length; c.options = c.options.filter((o) => o.size > 0);
      if (c.options.length < before) c.note = [c.note, (before - c.options.length) + ' pilihan tanpa ukuran disembunyikan'].filter(Boolean).join(' · ');
    }
  };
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

    const media = [pick(roots, ['hdplay']), pick(roots, ['play']), id ? MEDIA_URL(id) : null].filter((u, i, a) => typeof u === 'string' && /^https?:\/\//.test(u) && a.indexOf(u) === i);
    const username = pick(roots, ['author_unique_id', 'author.unique_id', 'author.uniqueId', 'unique_id']);
    return {
      id, media,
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
  const Social = globalThis.RehineSocial;
  const PNAME = { tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube', threads: 'Threads', x: 'X' };
  const WA_MAX = 90.5;                 // Status WhatsApp: maksimal 1 menit 30 detik
  let last = null;                     // hasil pindai TikTok (statistik)
  let cur = null;                      // sumber unduhan: { platform, base, name, duration, options:[{label,items,merge}] }
  let qIdx = 0;                        // pilihan kualitas
  let busy = false;                    // unduh / kirim sedang berjalan

  const safeName = (x) => String(x).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80) || 'media';
  const fileNameTikTok = (d) => (String(d.username || 'tiktok').replace(/[^\w.@-]+/g, '_') + (d.id ? '_' + d.id : '')).replace(/^@/, '');

  function cell(label, value, extraClass) {
    const c = el('div', 'stats-cell' + (extraClass ? ' ' + extraClass : ''));
    c.append(el('span', '', label), el('b', '', value));
    return c;
  }

  /* ---------- daftar platform: tahan tombol untuk melihat, lepas untuk menutup (ketuk sebentar = tetap terbuka) ---------- */
  const PLIST = [['tiktok', 'pTiktok'], ['instagram', 'pInstagram'], ['facebook', 'pFacebook'], ['youtube', 'pYoutube'], ['threads', 'pThreads'], ['x', 'pX']];
  function renderPop() {
    const pop = $('statsListPop');
    pop.replaceChildren(el('b', 'stats-pop-t', T('listTitle')));
    const ul = el('ul', 'stats-pop-l');
    for (const [k, t] of PLIST) { const li = el('li'); li.append(el('strong', '', PNAME[k]), el('span', '', T(t))); ul.append(li); }
    pop.append(ul);
  }
  { const btn = $('statsList'), pop = $('statsListPop');   // hanya tahan: muncul saat ditekan, hilang saat dilepas
    const show = (on) => { pop.hidden = !on; btn.setAttribute('aria-expanded', String(on)); btn.classList.toggle('is-on', on); };
    let tm = 0;   // harus ditahan sebentar; ketukan singkat tidak memunculkan apa pun
    btn.addEventListener('pointerdown', () => { clearTimeout(tm); tm = setTimeout(() => show(true), 350); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, () => { clearTimeout(tm); show(false); });
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(true); } });
    btn.addEventListener('keyup', () => show(false)); btn.addEventListener('blur', () => show(false)); }

  /* ---------- hasil pindai (statistik TikTok) ---------- */
  function renderResult() {
    const box = $('statsResult');
    box.replaceChildren();
    if (!last) { box.hidden = true; return; }
    if (last) {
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
    }
    box.hidden = false;
  }

  /* ---------- unduh + keterangan + WhatsApp ---------- */
  const curOpt = () => (cur && cur.options[Math.min(qIdx, cur.options.length - 1)]) || null;
  const isAudioOnly = (opt) => !!opt && opt.items.every((i) => i.type === 'audio');

  function renderDl() {
    if (busy) return;
    const box = $('statsDlBox');
    const oldCap = $('statsWaCap') ? $('statsWaCap').value : '';
    box.replaceChildren();
    if (!cur) return;
    const opt = curOpt();

    if (cur.platform !== 'tiktok') {   // TikTok: pembuat dan judul sudah tampil di statistik di bawah
      const head = el('div', 'stats-creator');
      head.append(el('span', '', T('source')), el('b', '', PNAME[cur.platform] || cur.platform));
      if (cur.name) head.append(el('small', '', cur.name));
      box.append(head);
    }

    if (cur.options.length > 1) {
      const lab = el('label', 'stats-wa-cap'); lab.append(el('span', '', T('quality')));
      const sel = el('select', 'stats-q'); sel.id = 'statsQ';
      cur.options.forEach((o, i) => { const op = el('option', '', optName(o) + (o.size ? ' · ' + fmtMB(o.size, o.approx) : '')); op.value = String(i); sel.append(op); });
      sel.value = String(Math.min(qIdx, cur.options.length - 1));
      sel.addEventListener('change', () => { qIdx = Number(sel.value) || 0; renderDl(); });
      lab.append(sel); box.append(lab);
    }

    { const bits = [];
      if (cur.options.length === 1 && dimOf(opt)) bits.push(dimOf(opt));
      if (cur.duration) bits.push(T('durLbl') + ' ' + fmtDuration(cur.duration));
      if (opt && opt.size) bits.push(fmtMB(opt.size, opt.approx));
      if (bits.length) box.append(el('div', 'stats-infoline', bits.join(' · '))); }
    if (cur.note) box.append(el('div', 'stats-dlnote', cur.note));
    const out = el('div', 'stats-msg'); out.id = 'statsDlMsg';
    const dl = el('button', 'stats-dl', T('dl')); dl.type = 'button'; dl.id = 'statsDl';
    dl.addEventListener('click', () => download(dl, out));
    box.append(dl);

    if (typeof globalThis.rehineWaSend === 'function' && !(cur.duration && cur.duration > WA_MAX)) {   // > 1:30: tombol WhatsApp tidak ditampilkan
      if (isAudioOnly(opt)) { /* audio saja: tidak bisa jadi status */ }
      else {
        const lab = el('label', 'stats-wa-cap'); lab.append(el('span', '', T('waCap')));
        const cap = el('textarea'); cap.id = 'statsWaCap'; cap.rows = 3; cap.maxLength = 700; cap.value = oldCap; lab.append(cap);   // keterangan kosong: diisi sendiri oleh pengguna
        const w = el('button', 'stats-dl stats-wa', T('wa')); w.type = 'button'; w.id = 'statsWa';
        w.addEventListener('click', () => sendWa(w, cap, out));
        box.append(lab, w);
      }
    }
    box.append(out);
  }

  // Tombol di dalam kolom: TEMPEL saat kolom belum berisi URL yang valid, otomatis jadi PINDAI saat URL valid.
  const isValidLink = (v) => isTikTokUrl(v) || !!(Social && Social.detectPlatform(v));
  function updateAct() {
    const b = $('statsScan'); if (b.disabled) return;
    const ok = isValidLink($('statsUrl').value.trim());
    b.dataset.mode = ok ? 'scan' : 'paste';
    b.classList.toggle('is-scan', ok);
    b.textContent = T(ok ? 'scan' : 'paste');
  }
  $('statsUrl').addEventListener('input', updateAct);

  function render() {
    $('statsSub').textContent = T('sub');
    $('statsUrl').placeholder = T('placeholder');
    updateAct();
    $('statsClear').setAttribute('aria-label', T('clear')); $('statsClear').title = T('clear');
    $('statsListTxt').textContent = T('listBtn'); renderPop();
    $('statsText').textContent = $('statsPanel').hidden ? T('button') : T('back');
    $('statsBtn').classList.toggle('is-back', !$('statsPanel').hidden);
    renderResult();
    renderDl();
  }

  /* ---------- ambil berkas ---------- */
  // Durasi dan ukuran yang belum diberikan penyedia dibaca dari header MP4 (Range, puluhan KB saja).
  async function enrich(c) {
    const o0 = c.options[0];
    // Beberapa pilihan kualitas (IG/FB): ukuran tiap pilihan = jumlah ukuran berkasnya, dibaca dari tiap berkas (bersamaan).
    if (c.options.length > 1 && globalThis.RehineMp4Probe) {
      // Ukuran total dari header server (Range 0-0 -> Content-Range, cadangan Content-Length); tidak bergantung pada isi berkas.
      const headerSize = async (url, signal) => {
        try {
          const r = await fetch(url, { headers: { Range: 'bytes=0-0' }, signal });
          try {
            if (r.ok) {   // hanya respons sukses (200/206); 403/404 tidak dihitung
              const m = (r.headers.get('Content-Range') || '').match(/\/(\d+)\s*$/);
              if (m) return Number(m[1]);
              if (r.status === 200) return Number(r.headers.get('Content-Length')) || 0;
            }
          } finally { try { r.body && r.body.cancel(); } catch (_) {} }
        } catch (_) { /* coba HEAD */ }
        const h = await fetch(url, { method: 'HEAD', signal });   // cadangan: Content-Length lewat HEAD
        return h.ok ? (Number(h.headers.get('Content-Length')) || 0) : 0;
      };
      const probeSize = async (it, o) => {
        if (it.size) return it.size;
        if (!it.url || /googlevideo\.com/.test(it.url)) return 0;
        const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 15000);
        try {
          let size = 0;
          try {
            const p = await RehineMp4Probe.probe(it.url, { signal: ac.signal });
            if (p) { size = p.size || 0; if (!c.duration && p.duration && it.type === 'video') c.duration = p.duration; if (it.type === 'video' && o && !(o.w > 0) && p.width && p.height) { o.w = p.width; o.h = p.height; } }
          } catch (_) { /* lanjut ke ukuran dari header */ }
          if (!size) { try { size = await headerSize(it.url, ac.signal); } catch (_) {} }
          return size;
        } finally { clearTimeout(tm); }
      };
      await Promise.all(c.options.map(async (o) => {
        if (o.size) return;
        const sizes = await Promise.all((o.items || []).map((it) => probeSize(it, o)));
        if (sizes.length && sizes.every((n) => n > 0)) o.size = sizes.reduce((x, y) => x + y, 0);
      }));
    }
    const it = c.options.flatMap((o) => o.items).find((i) => i.type === 'video' && i.url && !/googlevideo\.com/.test(i.url));
    const needDur = !c.duration, needSize = c.options.length === 1 && !o0.size, needDim = c.options.length === 1 && !(o0.w > 0);
    if (!it || !globalThis.RehineMp4Probe || (!needDur && !needSize && !needDim)) return;
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 15000);
    try {
      const p = await RehineMp4Probe.probe(it.url, { signal: ac.signal });
      if (p) { if (needDur && p.duration) c.duration = p.duration; if (needSize && p.size) o0.size = p.size; if (needDim && p.width && p.height) { o0.w = p.width; o0.h = p.height; } }
    } catch (_) { /* tetap lanjut tanpa info ini */ } finally { clearTimeout(tm); }
  }
  async function prepare() { try { if (globalThis.RehineApiHeaders) await RehineApiHeaders.ensure(); } catch (_) {} }
  const withTimeout = (fn, ms) => { const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), ms); return fn(ac.signal).finally(() => clearTimeout(tm)); };
  const fetchOne = (it, setLabel) => withTimeout((sig) => Social.fetchItem(it, setLabel, sig), 180000);

  // Ambil semua berkas satu pilihan kualitas ke memori. Video+audio terpisah digabung jadi 1 MP4 (tanpa encode ulang).
  async function fetchOpt(opt, setLabel) {
    const its = opt.items;
    if (opt.merge && its.length === 2 && typeof globalThis.muxFragmentedMp4 === 'function') {
      const a = await fetchOne(its[1], (p) => setLabel(T('audioWord') + ' ' + p));
      const v = await fetchOne(its[0], (p) => setLabel(T('videoWord') + ' ' + p));
      setLabel(T('merging'));
      try { return { files: [{ blob: await globalThis.muxFragmentedMp4(v, a), ext: 'mp4', suffix: '' }], split: false }; }
      catch (_) { return { files: [{ blob: v, ext: 'mp4', suffix: '_video' }, { blob: a, ext: 'm4a', suffix: '_audio' }], split: true }; }
    }
    const files = [];
    for (let i = 0; i < its.length; i++) {
      const it = its[i], tag = its.length > 1 ? (i + 1) + '/' + its.length + ' ' : '';
      files.push({ blob: await fetchOne(it, (p) => setLabel(tag + p)), ext: it.ext, suffix: its.length > 1 ? (it.suffix || '_' + (i + 1)) : (it.suffix || '') });
    }
    return { files, split: false };
  }

  // Untuk WhatsApp cukup satu berkas yang bisa jadi status (video atau foto).
  async function fetchForWa(opt, setLabel) {
    if (opt.merge && opt.items.length === 2) { const r = await fetchOpt(opt, setLabel); return r.files[0]; }
    const it = opt.items.find((i) => i.type === 'video') || opt.items.find((i) => i.type === 'image');
    if (!it) throw new Error(T('audioOnly'));
    return { blob: await fetchOne(it, setLabel), ext: it.ext, suffix: '' };
  }

  const fnameOf = (f) => cur.base + f.suffix + '.' + f.ext;
  function saveBlob(blob, name) {
    const a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function blobDuration(blob) {
    return new Promise((resolve) => {
      const v = document.createElement('video'), u = URL.createObjectURL(blob);
      let done = false;
      const fin = (d) => { if (done) return; done = true; clearTimeout(tm); URL.revokeObjectURL(u); v.removeAttribute('src'); v.load(); resolve(d); };
      const tm = setTimeout(() => fin(0), 8000);
      v.preload = 'metadata'; v.muted = true;
      v.onloadedmetadata = () => fin(Number.isFinite(v.duration) ? v.duration : 0);
      v.onerror = () => fin(0);
      v.src = u;
    });
  }

  async function download(btn, out) {
    if (busy || !cur) return;
    busy = true; btn.disabled = true; out.classList.remove('error'); out.textContent = '';
    try {
      if (cur.platform === 'tiktok') await prepare();
      const r = await fetchOpt(curOpt(), (x) => { btn.textContent = T('dlBusy') + ' ' + x; });
      for (let i = 0; i < r.files.length; i++) { saveBlob(r.files[i].blob, fnameOf(r.files[i])); if (i < r.files.length - 1) await new Promise((ok) => setTimeout(ok, 450)); }
      out.textContent = r.split ? T('dlSplit') : T('dlDone');
    } catch (e) { out.textContent = T('dlFail') + ((e && e.message) || e); out.classList.add('error'); }
    finally { busy = false; btn.disabled = false; btn.textContent = T('dl'); }
  }

  // Kirim ke Status WhatsApp lewat alur WhatsApp Web yang sudah ada (foto 1x1 → berkas → keterangan → kirim).
  async function sendWa(btn, cap, out) {
    if (busy || !cur) return;
    busy = true; btn.disabled = true; out.classList.remove('error'); out.textContent = '';
    try {
      if (cur.platform === 'tiktok') await prepare();
      const f = await fetchForWa(curOpt(), (x) => { btn.textContent = T('waFetch') + ' ' + x; });
      if (!cur.duration && /^video\//.test(f.blob.type)) {
        const d = await blobDuration(f.blob);
        if (d > WA_MAX) { out.textContent = T('waLong2').replace('{d}', fmtDuration(d)); out.classList.add('error'); return; }
      }
      btn.textContent = T('waSending');
      await globalThis.rehineWaSend(f.blob, fnameOf(f), cap.value, (m) => { out.textContent = m; out.classList.toggle('error', /^(Error|Gagal|Keterangan)/.test(m)); });
    } catch (e) { out.textContent = T('dlFail') + ((e && e.message) || e); out.classList.add('error'); }
    finally { busy = false; btn.disabled = false; btn.textContent = T('wa'); }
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
    // Saat panel terbuka, kartu pengaturan uploader disembunyikan supaya tampilan bersih.
    const ctrl = $('ctrlCard'); if (ctrl) ctrl.hidden = !panel.hidden;
    if (!panel.hidden) $('statsUrl').focus();
    render();
  });

  $('statsScan').addEventListener('click', async () => {
    if ($('statsScan').dataset.mode === 'scan') { $('statsForm').requestSubmit(); return; }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) { $('statsUrl').value = text; message(''); updateAct(); }
    } catch (_) { message(T('pasteFail'), true); }
  });

  $('statsClear').addEventListener('click', () => {
    $('statsUrl').value = '';
    last = null; cur = null; qIdx = 0;
    message('');
    render();
    $('statsUrl').focus();
  });

  $('statsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const link = $('statsUrl').value.trim();
    const plat = isTikTokUrl(link) ? 'tiktok' : (Social && Social.detectPlatform(link));
    if (!plat) { message(T('badUrl'), true); return; }

    message('');
    const btn = $('statsScan');
    btn.disabled = true; btn.textContent = T('scanning');
    last = null; cur = null; qIdx = 0;
    try {
      if (plat === 'tiktok') {
        last = await scan(link);
        cur = {
          platform: 'tiktok', base: fileNameTikTok(last), name: last.title || '', duration: last.duration || 0,
          options: [{ label: 'MP4', size: last.size || 0, items: [{ type: 'video', urls: last.media, ext: 'mp4', min: 10000 }] }]
        };
        if (!last.media.length) cur = null;
      } else {
        const r = await withTimeout(() => Social.resolve(link), 60000);
        if (!r || !r.options || !r.options.length) throw new Error(T('noMedia'));
        const who = r.author ? String(r.author).replace(/^@/, '') : '';
        const ttl = r.title || '';
        cur = {
          platform: r.platform, duration: 0, options: r.options,
          base: r.platform + '_' + safeName([who, ttl || r.id].filter(Boolean).join('_')),
          name: [who ? '@' + who : '', ttl].filter(Boolean).join(' · ') || r.id
        };
        cur.duration = r.duration || 0; cur.note = r.note || '';
        await enrich(cur); pruneNoSize(cur);
      }
    } catch (err) {
      last = null; cur = null;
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
