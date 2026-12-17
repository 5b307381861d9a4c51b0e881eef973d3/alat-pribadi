// RE:HINE — pengunduh media sosial (Instagram, Facebook, YouTube, Threads, X). Penyedia diambil dari "Social Media Downloader" v2.5.0.
// Dibungkus IIFE supaya fungsi-fungsinya (normalize, pick, getText, ...) tidak bentrok dengan skrip popup lain.
(() => {
'use strict';
/* ===== Utilitas ===== */
function normalize(text) {
  return text
    .replace(/\\\\u0026/g, "&").replace(/\\u0026/g, "&")
    .replace(/\\\\u0025/g, "%").replace(/\\u0025/g, "%")
    .replace(/\\\\\//g, "/").replace(/\\\//g, "/")
    .replace(/&amp;/g, "&");
}

function pick(text, patterns) {
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return m[1];
  }
  return null;
}

async function getText(url, opts = {}) {
  const r = await fetch(url, { credentials: "include", ...opts });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return { text: await r.text(), url: r.url };
}

const decodeEnt = (s) => String(s || '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const cleanTxt = (s) => decodeEnt(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 140);
const ogMeta = (t, prop) => {
  const m = t.match(new RegExp('property="og:' + prop + '"\\s+content="([^"]*)"')) || t.match(new RegExp('content="([^"]*)"\\s+property="og:' + prop + '"'));
  return m ? cleanTxt(m[1]) : '';
};

const OG_VIDEO = [
  /property="og:video(?::secure_url)?"\s+content="([^"]+)"/,
  /content="([^"]+)"\s+property="og:video(?::secure_url)?"/
];
const OG_IMAGE = [
  /property="og:image"\s+content="([^"]+)"/,
  /content="([^"]+)"\s+property="og:image"/
];

/* ===== Instagram ===== */
const IG_APP_ID = "936619743392459";
const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function igShortcodeToId(code) {
  let id = 0n;
  for (const ch of code.slice(0, 11)) id = id * 64n + BigInt(ALPHA.indexOf(ch));
  return id.toString();
}

// Bersihkan URL dari escape berlapis (\\/ , \\u0026, ...) yang muncul pada JSON di dalam JSON.
const igUnesc = (u) => String(u || "").replace(/\\+u0026/gi, "&").replace(/\\+u0025/gi, "%").replace(/\\+\//g, "/").replace(/&amp;/g, "&").replace(/\\+$/, "");
// Penanda isi halaman (untuk pesan diagnosa): kata kunci video mana yang ada.
const igFlags = (raw) => ["video_url", "video_versions", "og:video", "playable_url", "dash_manifest", "is_video"].filter((k) => String(raw).includes(k)).join("+") || "tanpa-video";

function igExtract(raw) {
  const t = normalize(raw);
  const v = pick(t, [
    /"video_url\\*"\s*:\s*\\*"(https:.+?)\\*"/,
    /"video_versions\\*"\s*:\s*\[\s*\{.{0,400}?"url\\*"\s*:\s*\\*"(https:.+?)\\*"/,
    /"playable_url\\*"\s*:\s*\\*"(https:.+?)\\*"/,
    ...OG_VIDEO
  ]);
  if (v) return { type: "video", url: igUnesc(v) };
  const i = pick(t, [/"display_url\\?"\s*:\s*\\?"(https:[^"\\]+)/, ...OG_IMAGE]);
  return i ? { type: "image", url: i } : null;
}

async function igEmbed(code) {
  const { text } = await getText(`https://www.instagram.com/p/${code}/embed/captioned/`);
  const f = igExtract(text);
  if (!f) throw new Error("embed: media tidak ditemukan [" + igFlags(text) + "]");
  f.dbg = igFlags(text);
  f.author = cleanTxt((text.match(/class="UsernameText"[^>]*>([^<]+)</) || [])[1]);
  let cap = cleanTxt((text.match(/class="Caption"[^>]*>([\s\S]*?)<div class="CaptionComments"/) || [])[1]);
  if (f.author && cap.toLowerCase().startsWith(f.author.toLowerCase())) cap = cap.slice(f.author.length).trim();
  f.title = cap || ogMeta(text, "description");
  return f;
}

async function igApi(code) {
  const r = await fetch(`https://www.instagram.com/api/v1/media/${igShortcodeToId(code)}/info/`, {
    credentials: "include",
    headers: { "X-IG-App-ID": IG_APP_ID, "X-Requested-With": "XMLHttpRequest" }
  });
  if (!r.ok) throw new Error("api " + r.status);
  const item = (await r.json()).items?.[0];
  if (!item) throw new Error("api: kosong");
  const one = (it) => {
    if (it.video_versions?.length) return { type: "video", url: it.video_versions[0].url, versions: it.video_versions.filter((v) => v && v.url).map((v) => ({ url: v.url, w: v.width || 0, h: v.height || 0 })) };
    if (it.image_versions2?.candidates?.length) return { type: "image", url: it.image_versions2.candidates[0].url };
    return null;
  };
  if (item.carousel_media?.length) {
    const vid = item.carousel_media.find((c) => c.video_versions?.length);
    const res = one(vid || item.carousel_media[0]);
    if (res) { res.title = cleanTxt(item.caption && item.caption.text); res.author = (item.user && item.user.username) || ""; res.duration = Number(vid && vid.video_duration) || 0; return res; }
  }
  const res = one(item);
  if (!res) throw new Error("api: media tidak ditemukan");
  res.title = cleanTxt(item.caption && item.caption.text);
  res.author = (item.user && item.user.username) || "";
  res.duration = Number(item.video_duration) || 0;
  return res;
}

const IG_CRAWLER_UA = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";
async function igCrawler(code, kind) {
  const dnr = chrome.declarativeNetRequest;
  try {
    if (dnr?.updateSessionRules) await dnr.updateSessionRules({ removeRuleIds: [4], addRules: [{ id: 4, priority: 1,
      action: { type: "modifyHeaders", requestHeaders: [{ header: "User-Agent", operation: "set", value: IG_CRAWLER_UA }, { header: "Accept-Language", operation: "set", value: "en-US,en;q=0.9" }] },
      condition: { urlFilter: "||www.instagram.com/", resourceTypes: ["xmlhttprequest", "other"] } }] });
    const { text } = await getText(`https://www.instagram.com/${kind}/${code}/`, { credentials: "omit" });
    const f = igExtract(text);
    if (!f) throw new Error("crawler: media tidak ditemukan [" + igFlags(text) + "]");
    f.dbg = igFlags(text);
    f.title = ogMeta(text, "description") || ogMeta(text, "title");
    return f;
  } finally { try { await dnr.updateSessionRules({ removeRuleIds: [4] }); } catch (_) {} }
}

async function igPage(code) {
  const { text } = await getText(`https://www.instagram.com/reel/${code}/`);
  const f = igExtract(text);
  if (!f) throw new Error("page: media tidak ditemukan [" + igFlags(text) + "]");
  f.dbg = igFlags(text);
  f.title = ogMeta(text, "description") || ogMeta(text, "title");
  return f;
}

// Susun pilihan kualitas dari daftar versi video Instagram (resolusi dari sisi terpendek), terbaik di atas.
function igOptions(versions) {
  const seen = new Set(), list = [];
  for (const v of versions || []) {
    const q = Math.min(v.w || 0, v.h || 0) || Math.max(v.w || 0, v.h || 0);
    const key = q || v.url;
    if (seen.has(key)) continue; seen.add(key);
    list.push({ q, url: v.url, w: v.w || 0, h: v.h || 0 });
  }
  if (list.length < 2) return null;
  list.sort((a, b) => b.q - a.q);
  return list.map((v) => ({ label: v.q ? v.q + "p" : "Video", w: v.w, h: v.h, size: 0, items: [{ type: "video", url: v.url, ext: "mp4" }] }));
}

/* ----- Instagram multi-kualitas (port dari "Instagram Video Quality Downloader" no-mux) ----- */
const IG_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";

// Header seperti browser biasa untuk instagram.com / cdninstagram.com / fbcdn.net, tanpa cookie (aturan sesi id 5, dibuang di akhir).
async function setIgRule() {
  const dnr = chrome.declarativeNetRequest;
  if (!dnr?.updateSessionRules) return;
  await dnr.updateSessionRules({ removeRuleIds: [5], addRules: [{ id: 5, priority: 1,
    action: { type: "modifyHeaders", requestHeaders: [
      { header: "User-Agent", operation: "set", value: IG_UA },
      { header: "Accept", operation: "set", value: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8" },
      { header: "X-IG-App-ID", operation: "set", value: IG_APP_ID },
      { header: "Sec-Fetch-Site", operation: "set", value: "none" },
      { header: "Sec-Fetch-Mode", operation: "set", value: "navigate" },
      { header: "Sec-Fetch-User", operation: "set", value: "?1" },
      { header: "Sec-Fetch-Dest", operation: "set", value: "document" }
    ] },
    condition: { regexFilter: "^https://([^./]+\\.)?(instagram\\.com|cdninstagram\\.com|fbcdn\\.net)/", resourceTypes: ["xmlhttprequest", "other", "media"] } }] });
}
const igDecodeHtml = (v) => String(v).replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\\u0026/g, "&");
function igWalk(v, visit) {
  visit(v);
  if (!v || typeof v !== "object") return;
  if (Array.isArray(v)) v.forEach((x) => igWalk(x, visit)); else Object.values(v).forEach((x) => igWalk(x, visit));
}
// Resolusi / jenis (audio) dari URL: pola WxH, atau tag di parameter efg (base64).
function igInfer(url) {
  const value = String(url);
  const direct = value.match(/(?:^|[^0-9])(\d{3,4})x(\d{3,4})(?:[^0-9]|$)/i);
  if (direct) return { w: Number(direct[1]), h: Number(direct[2]), audio: false };
  try {
    const enc = new URL(value).searchParams.get("efg");
    if (enc) {
      const bin = atob(enc.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (enc.length % 4)) % 4));
      const mk = bin.match(/(?:^|[._-])(\d{3,4})(?:p|[._-])/i);
      const audio = /audio/i.test(bin);
      if (mk || audio) return { w: 0, h: mk ? Number(mk[1]) : 0, audio };
    }
  } catch (_) { /* abaikan */ }
  return { w: 0, h: 0, audio: false };
}
function igDash(manifest) {
  const xml = typeof manifest === "string" ? igDecodeHtml(manifest) : JSON.stringify(manifest);
  const out = [], re = /<BaseURL[^>]*>([^<]+)<\/BaseURL>/gi; let m;
  while ((m = re.exec(xml))) {
    const url = igDecodeHtml(m[1]).trim();
    if (/^https?:/i.test(url) && !/[{$]/.test(url)) out.push({ url, dash: true, slide: 1 });
  }
  return out;
}
function igNodeMedia(node) {
  const media = [];
  const add = (it, slide, dash) => {
    if (!it || typeof it !== "object") return;
    const url = it.url || it.video_url || it.src;
    if (!url || !/^https?:/i.test(url)) return;
    const w = Number(it.width || it.config_width || it.original_width || it.video_width || 0);
    const h = Number(it.height || it.config_height || it.original_height || it.video_height || 0);
    media.push({ url, w, h, slide, dash: !!dash });
  };
  const slides = Array.isArray(node.carousel_media) ? node.carousel_media : [node];
  slides.forEach((sl, i) => {
    const vers = sl.video_versions || sl.videoVersions || [];
    if (Array.isArray(vers)) vers.forEach((v) => add(v, i + 1, false));
    if (sl.video_url) add(sl, i + 1, false);
    const man = sl.video_dash_manifest || sl.videoDashManifest;
    if (man) igDash(man).forEach((d) => media.push({ ...d, w: 0, h: 0, slide: i + 1 }));
  });
  const man = node.video_dash_manifest || node.videoDashManifest;
  if (man && !Array.isArray(node.carousel_media)) { /* sudah dihitung di atas untuk slide tunggal */ }
  const uniq = [...new Map(media.map((x) => [x.url, x])).values()];
  if (!uniq.length) return null;
  return { media: uniq, node, slides: slides.length };
}
function igParsePayload(text, code) {
  const decoded = igDecodeHtml(text);
  const roots = [];
  try { roots.push(JSON.parse(decoded)); } catch (_) { /* bukan JSON murni */ }
  for (const re of [/<script[^>]+type="application\/json"[^>]*>([\s\S]*?)<\/script>/gi, /window\._sharedData\s*=\s*({[\s\S]*?});<\/script>/gi, /window\.__additionalDataLoaded\([^,]+,\s*({[\s\S]*?})\);/gi]) {
    let m; while ((m = re.exec(decoded))) { try { roots.push(JSON.parse(m[1])); } catch (_) { /* lewati */ } }
  }
  const exact = [];
  for (const r of roots) igWalk(r, (n) => { if (!n || typeof n !== "object") return; const c = n.code || n.shortcode || n.short_code; if (c && String(c) === String(code)) exact.push(n); });
  const nodes = exact.length ? exact : roots.flatMap((r) => { const o = []; igWalk(r, (n) => { if (n && typeof n === "object" && (n.video_versions || n.video_url || n.video_dash_manifest || n.carousel_media)) o.push(n); }); return o; });
  const res = nodes.map(igNodeMedia).filter(Boolean);
  res.sort((a, b) => b.media.reduce((n, x) => n + (x.w && x.h ? 100 : 0), 0) - a.media.reduce((n, x) => n + (x.w && x.h ? 100 : 0), 0));
  return res[0] || null;
}
// Susun pilihan: video progresif (sudah ada suara), video DASH (digabung dengan audio DASH), dan Audio saja.
function igBuildOptions(parsed) {
  const multiSlide = parsed.slides > 1;
  const bySlide = new Map();
  for (const m of parsed.media) { if (!bySlide.has(m.slide)) bySlide.set(m.slide, []); bySlide.get(m.slide).push(m); }
  const options = [];
  let audioOnly = null;
  for (const [slide, list] of [...bySlide.entries()].sort((a, b) => a[0] - b[0])) {
    const vids = [], audios = [];
    for (const m of list) {
      let { w, h } = m, audio = false;
      if (!(w && h)) { const inf = igInfer(m.url); audio = inf.audio; w = inf.w; h = inf.h; }
      if (audio) audios.push(m); else if (h || w) vids.push({ ...m, w, h });
      // DASH tanpa resolusi/tanda audio tidak bisa dibedakan: dilewati.
    }
    const audio = audios[0] || null;
    if (audio && !audioOnly) audioOnly = audio;
    // Urut dari kualitas tertinggi menurut sisi terpendek (video vertikal 720x1280 = 720p), bukan tinggi piksel.
    const qv = (x) => (x.w && x.h ? Math.min(x.w, x.h) : x.h || x.w);
    vids.sort((a, b) => (qv(b) - qv(a)) || (b.h - a.h));
    for (const v of vids) {
      const vi = { type: "video", url: v.url, ext: "mp4" };
      const tag = multiSlide ? "Slide " + slide : "";
      const o = { label: (v.h || v.w) + "p", w: v.w, h: v.h, size: 0, items: [vi] };
      if (tag) o.tag = tag;
      if (v.dash && audio) { o.merge = true; o.items = [vi, { type: "audio", url: audio.url, ext: "m4a" }]; }
      options.push(o);
    }
  }
  if (audioOnly) options.push({ label: "Audio (m4a)", size: 0, items: [{ type: "audio", url: audioOnly.url, ext: "m4a" }] });
  return options;
}
async function igMulti(code, input) {
  await setIgRule();
  const get = (url, extra) => getText(url, { credentials: "omit", cache: "no-store", headers: extra || {} });
  const enc = encodeURIComponent(code);
  const tries = [
    [input, null],
    ["https://www.instagram.com/p/" + enc + "/?__a=1&__d=dis", { Accept: "application/json,text/plain,*/*", "X-Requested-With": "XMLHttpRequest", "X-IG-App-ID": IG_APP_ID }],
    ["https://www.instagram.com/reel/" + enc + "/?__a=1&__d=dis", { Accept: "application/json,text/plain,*/*", "X-Requested-With": "XMLHttpRequest", "X-IG-App-ID": IG_APP_ID }],
    ["https://www.instagram.com/p/" + enc + "/embed/captioned/", null],
    ["https://www.instagram.com/reel/" + enc + "/embed/captioned/", null],
    ["https://www.instagram.com/p/" + enc + "/", null],
    ["https://www.instagram.com/reel/" + enc + "/", null]
  ];
  const seen = new Set(), notes = [], dbg = [];
  let best = null;
  for (const [u, h] of tries) {
    if (seen.has(u)) continue; seen.add(u);
    const tag = (u.match(/\/(p|reel)\/[^/?]+\/(embed\/captioned\/|\?__a=1)?/) || [u.slice(-12)])[0].replace(/\/[^/]{6,}\//, "/").replace(/\?__a=1/, "?json");
    try {
      const r = await get(u, h);
      const parsed = igParsePayload(r.text, code);
      const options = parsed ? igBuildOptions(parsed) : [];
      dbg.push(tag + "=" + options.length);
      if (options.length) {
        const nd = parsed.node || {};
        const cand = { options, title: cleanTxt((nd.caption && nd.caption.text) || (nd.edge_media_to_caption && nd.edge_media_to_caption.edges && nd.edge_media_to_caption.edges[0] && nd.edge_media_to_caption.edges[0].node && nd.edge_media_to_caption.edges[0].node.text) || ""),
          author: (nd.user && nd.user.username) || (nd.owner && nd.owner.username) || "", duration: Number(nd.video_duration) || 0 };
        // Ambil halaman dengan pilihan paling banyak (halaman embed sering hanya memberi 1 versi).
        if (!best || cand.options.length > best.options.length) {
          if (best) { cand.title = cand.title || best.title; cand.author = cand.author || best.author; cand.duration = cand.duration || best.duration; }
          best = cand;
        } else { best.title = best.title || cand.title; best.author = best.author || cand.author; best.duration = best.duration || cand.duration; }
        if (best.options.length >= 4) break;
      } else notes.push("tanpa-video");
    } catch (e) { dbg.push(tag + "=x"); notes.push(String(e.message || e).slice(0, 18)); }
  }
  if (best) { best.dbg = dbg.join(" "); return best; }
  throw new Error("multi: " + [...new Set(notes)].join(",") + " x" + notes.length);
}

async function resolveInstagram(input) {
  let code = new URL(input).pathname.match(/\/(?:reels?|p|tv)\/([A-Za-z0-9_-]+)/)?.[1];
  if (!code && /\/share\//.test(new URL(input).pathname)) {
    // instagram.com/share/reel/XXXX: ikuti pengalihan untuk mendapat shortcode asli
    try { const r = await getText(input, { credentials: "omit" }); code = new URL(r.url).pathname.match(/\/(?:reels?|p|tv)\/([A-Za-z0-9_-]+)/)?.[1]; if (code) input = r.url; } catch (_) { /* tetap tanpa kode */ }
  }
  if (!code) throw new Error("Link Instagram tidak dikenali. Contoh: instagram.com/reel/XXXX/");
  const errors = [];
  // Jalur utama: banyak kualitas (video progresif + DASH + audio), tanpa cookie.
  let multiErr = "";
  try {
    const mm = await igMulti(code, input);
    return { id: code, title: mm.title, author: mm.author, duration: mm.duration, items: mm.options[0].items, options: mm.options, note: mm.options.length <= 2 ? "Halaman: " + mm.dbg : "" };
  } catch (e) { errors.push(e.message); multiErr = e.message; }
  // Reel/TV selalu video. Hasil berupa gambar (thumbnail) dari satu jalur tidak langsung dipakai: coba jalur lain dulu,
  // gambar hanya jadi pilihan terakhir (untuk post foto).
  const mustVideo = /\/(?:reels?|tv)\//.test(new URL(input).pathname);
  let imageFallback = null;
  const kind = new URL(input).pathname.match(/\/(reels?|p|tv)\//)?.[1] === "p" ? "p" : "reel";
  const crawler = (c) => igCrawler(c, kind);
  for (const fn of [igEmbed, igApi, crawler, igPage]) {
    try {
      const m = await fn(code);
      if (m.type !== "video") {
        if (!mustVideo && !imageFallback) imageFallback = m;
        errors.push((fn === crawler ? "crawler" : (fn.name || "jalur")) + ": hanya gambar" + (m.dbg ? " [" + m.dbg + "]" : ""));
        continue;
      }
      let options = m.type === "video" ? igOptions(m.versions) : null, dur = m.duration || 0, title = m.title || "", author = m.author || "";
      // Jalur embed hanya memberi satu link. Coba API (opsional, maks 8 dtk) supaya ada beberapa pilihan kualitas.
      if (!options && m.type === "video" && fn !== igApi) {
        try {
          const a = await Promise.race([igApi(code), new Promise((_, rj) => setTimeout(() => rj(new Error("timeout")), 8000))]);
          options = a.type === "video" ? igOptions(a.versions) : null;
          if (options) { dur = dur || a.duration || 0; title = title || a.title || ""; author = author || a.author || ""; }
        } catch (_) { /* tetap satu pilihan */ }
      }
      const out = { id: code, title, author, duration: dur, items: [{ type: m.type, url: m.url, ext: m.type === "video" ? "mp4" : "jpg" }] };
      if (options) out.options = options;
      if (multiErr) out.note = "Mode cadangan (" + multiErr + ")";
      return out;
    } catch (e) { errors.push(e.message); }
  }
  if (imageFallback) {
    const m = imageFallback;
    return { id: code, title: m.title || "", author: m.author || "", duration: 0, items: [{ type: "image", url: m.url, ext: "jpg" }] };
  }
  throw new Error("Gagal mengambil media Instagram (" + errors.join(" | ") + "). Pastikan post publik atau login Instagram dulu di Kiwi lalu coba lagi.");
}

/* ===== Facebook ===== */
// Parser banyak kualitas diambil dari "FB Video Downloader" v2.1.1 (progressive HD/SD + DASH 1080p/2K/4K bila ada).
const FB_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const FB_MUA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

// Header seperti browser desktop biasa untuk halaman facebook.com / fb.watch (aturan sesi id 3, dibuang setelah selesai).
async function setFbRule(ua) {
  const dnr = chrome.declarativeNetRequest;
  if (!dnr?.updateSessionRules) return;
  await dnr.updateSessionRules({
    removeRuleIds: [3],
    addRules: [{ id: 3, priority: 1,
      action: { type: "modifyHeaders", requestHeaders: [
        { header: "User-Agent", operation: "set", value: ua },
        { header: "Accept-Language", operation: "set", value: "en-US,en;q=0.9,id;q=0.8" },
        { header: "Sec-Fetch-Dest", operation: "set", value: "document" },
        { header: "Sec-Fetch-Mode", operation: "set", value: "navigate" },
        { header: "Sec-Fetch-Site", operation: "set", value: "none" },
        { header: "Sec-Fetch-User", operation: "set", value: "?1" }
      ] },
      condition: { urlFilter: "||facebook.com", resourceTypes: ["xmlhttprequest", "other"] } }]
  });
}

function fbClean(url) {
  if (!url) return url;
  let u = String(url).replace(/\\u0025/g, "%").replace(/\\u0026/g, "&").replace(/\\u002F/g, "/").replace(/\\\//g, "/").replace(/\\"/g, '"');
  try { u = decodeURIComponent(u); } catch (_) {}
  return u.split("&bytestart=")[0].split("&byteend=")[0];
}
function fbIsVideoUrl(url) {
  if (!url) return false;
  const l = url.toLowerCase();
  if (l.includes(".mpd") || l.includes("dash_manifest") || l.includes("rsrc.php")) return false;
  return l.includes("fbcdn") || l.includes("fbsbx") || l.includes(".mp4") || l.includes("video");
}
const fbUnesc = (x) => String(x || "").replace(/\\u003C/gi, "<").replace(/\\u003E/gi, ">").replace(/\\u0026/gi, "&").replace(/\\u0025/gi, "%").replace(/\\u002F/gi, "/").replace(/\\\//g, "/").replace(/\\"/g, '"').replace(/\\n/g, "\n");

// -> { list: [{url,height,dash,label}], audio: url|null }. list sudah diurutkan dari resolusi tertinggi; satu URL per resolusi.
function fbQualities(html) {
  const found = [], seen = new Set();
  let audio = null, audioBw = -1;
  const add = (url, hint, fbLabel, dash, width) => {
    url = fbClean(url);
    if (!fbIsVideoUrl(url) || seen.has(url)) return;
    seen.add(url);
    let height = hint || 0;
    if (!height) {
      const m = url.match(/[_-](\d{3,4})[pP]/) || url.match(/[?&]height=(\d+)/i) || url.match(/\/(\d{3,4})x\d+/);
      if (m) height = Number(m[1]);
    }
    found.push({ url, height, width: width || 0, dash: !!dash, label: fbLabel || "" });
  };
  const keyMap = [
    ["browser_native_hd_url", "HD"], ["playable_url_quality_hd", "HD"], ["hd_src_no_ratelimit", "HD"], ["hd_src", "HD"],
    ["browser_native_sd_url", "SD"], ["playable_url", "SD"], ["sd_src_no_ratelimit", "SD"], ["sd_src", "SD"]
  ];
  for (const [k, lb] of keyMap) {
    const re = new RegExp('"' + k + '"\\s*:\\s*"([^"]+)"', "gi"); let m;
    while ((m = re.exec(html)) !== null) add(m[1], 0, lb, false);
  }
  const manifests = [];
  for (const key of ["dash_manifest", "dash_manifest_xml_string", "manifest_xml", "playlist"]) {
    const re = new RegExp('"' + key + '"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"', "gi"); let m;
    while ((m = re.exec(html)) !== null) manifests.push(fbUnesc(m[1]));
  }
  for (const b of html.match(/<MPD[\s\S]{50,50000}?<\/MPD>/gi) || []) manifests.push(fbUnesc(b));
  for (const man of manifests) {
    const repRe = /<Representation\b([^>]*)>([\s\S]*?)<\/Representation>/gi; let rm;
    while ((rm = repRe.exec(man)) !== null) {
      const attrs = rm[1], body = rm[2];
      const bum = body.match(/<BaseURL[^>]*>([^<]+)<\/BaseURL>/i);
      if (/mimeType\s*=\s*["']audio/i.test(attrs) || /contentType\s*=\s*["']audio/i.test(attrs)) {
        const bw = Number((attrs.match(/\bbandwidth\s*=\s*["']?(\d+)/i) || [])[1]) || 0;
        if (bum) { const au = fbClean(fbUnesc(bum[1].trim())); if (fbIsVideoUrl(au) && bw >= audioBw) { audio = au; audioBw = bw; } }
        continue;
      }
      const hm = attrs.match(/\bheight\s*=\s*["']?(\d+)/i);
      const wm = attrs.match(/\bwidth\s*=\s*["']?(\d+)/i);
      if (bum) add(fbUnesc(bum[1].trim()), hm ? Number(hm[1]) : 0, "", true, wm ? Number(wm[1]) : 0);
    }
    const qlRe = /FBQualityLabel\s*=\s*["']?(\d+)p["']?[\s\S]{0,800}?BaseURL[^>]*>([^<]+)/gi; let qm;
    while ((qm = qlRe.exec(man)) !== null) add(fbUnesc(qm[2].trim()), Number(qm[1]), "", true);
  }
  let qm;
  const qlHtml = /FBQualityLabel\\?[="' ]+(\d+)p[\s\S]{0,600}?BaseURL[^>]*>\\?(https?:[^"'\\<\s]+)/gi;
  while ((qm = qlHtml.exec(html)) !== null) add(fbUnesc(qm[2]), Number(qm[1]), "", true);
  const pair1 = /"height"\s*:\s*(\d{3,4})[\s\S]{0,400}?"(?:base_url|BaseURL|url|playable_url)"\s*:\s*"(https:[^"]+)"/gi;
  while ((qm = pair1.exec(html)) !== null) if (/\.mp4|fbcdn|video/i.test(qm[2])) add(qm[2], Number(qm[1]), "", true);
  const pair2 = /"(?:base_url|BaseURL|url)"\s*:\s*"(https:[^"]+)"[\s\S]{0,400}?"height"\s*:\s*(\d{3,4})/gi;
  while ((qm = pair2.exec(html)) !== null) if (/\.mp4|fbcdn|video/i.test(qm[1])) add(qm[1], Number(qm[2]), "", true);
  const mp4Re = /"(https:[^"]*(?:fbcdn\.net|fbsbx\.com)[^"]*\.mp4[^"]*)"/gi;
  while ((qm = mp4Re.exec(html)) !== null) {
    const ctx = html.slice(Math.max(0, qm.index - 300), qm.index + 80);
    const hm = ctx.match(/"height"\s*:\s*(\d{3,4})/) || ctx.match(/FBQualityLabel\\?[= "' ]+(\d+)p/i) || ctx.match(/height[=:\\"]+(\d{3,4})/i);
    add(qm[1], hm ? Number(hm[1]) : 0, "", true);
  }
  // Satu URL per resolusi (progressive ditemukan lebih dulu sehingga menang atas DASH untuk tinggi yang sama).
  const byH = new Map();
  for (const r of found) {
    const key = r.height || r.label || r.url;
    if (!byH.has(key)) byH.set(key, r);
  }
  const list = [...byH.values()].sort((a, b) => (b.height || 0) - (a.height || 0));
  return { list, audio };
}

async function resolveFacebook(input) {
  await setFbRule(FB_UA);
  const first = await getText(input);   // jalur lama: judul, id, dan cadangan bila parser baru tidak menemukan apa pun
  const t = normalize(first.text), finalUrl = first.url;
  const id = (finalUrl.match(/(?:videos\/|reel\/|[?&]v=)(\d+)/) || [])[1] || String(Date.now());
  const fbTitle = ogMeta(first.text, "description") || ogMeta(first.text, "title");

  let best = [], audio = null;
  const pages = [first.text];
  const take = (html) => {
    const q = fbQualities(html);
    if (q.audio && !audio) audio = q.audio;
    const byKey = new Map();
    for (const r of [...best, ...q.list]) {
      const k = r.height ? "h" + r.height : r.url;
      const prev = byKey.get(k);
      if (!prev || (prev.dash && !r.dash)) byKey.set(k, r);   // progressive (ada audio) lebih disukai daripada DASH
    }
    best = [...byKey.values()].sort((a, b) => (b.height || 0) - (a.height || 0));
  };
  take(first.text);
  const has1080 = () => best.some((r) => (r.height || 0) >= 1080);
  // Coba beberapa kombinasi UA / cookie seperti ekstensi sumber (maks 4 permintaan tambahan), berhenti bila sudah ada >=1080p.
  const attempts = [{ ua: FB_UA, cred: "omit" }, { ua: FB_MUA, cred: "include" }, { ua: FB_MUA, cred: "omit" }];
  for (const a of attempts) {
    if (has1080()) break;
    try { await setFbRule(a.ua); const r = await getText(input, { credentials: a.cred }); pages.push(r.text); take(r.text); } catch (_) {}
  }
  // share/v/ sering tanpa DASH: coba halaman /reel/{id}/ dan /watch/?v={id} (maks 2 permintaan lagi).
  if (!has1080()) {
    const ids = [];
    for (const h of pages) for (const m of h.matchAll(/"(?:video_id|videoId)"\s*:\s*"(\d{8,})"/g)) if (!ids.includes(m[1])) ids.push(m[1]);
    if (/^\d{8,}$/.test(id) && !ids.includes(id)) ids.unshift(id);
    for (const vid of ids.slice(0, 1)) {
      for (const u of ["https://www.facebook.com/reel/" + vid + "/", "https://www.facebook.com/watch/?v=" + vid]) {
        if (has1080()) break;
        try { await setFbRule(FB_UA); const r = await getText(u, { credentials: "omit" }); take(r.text); } catch (_) {}
      }
    }
  }

  if (best.length) {
    const q = (r) => (r.height ? r.height + "p" : (r.label || "Video"));
    const options = best.map((r) => {
      const vi = { type: "video", url: r.url, ext: "mp4" };
      // Stream DASH hanya berisi gambar: gabungkan dengan audio DASH (tanpa encode ulang) bila ada.
      const dim = r.width && r.height ? { w: r.width, h: r.height } : {};
      if (r.dash && audio) return { label: q(r), ...dim, size: 0, merge: true, items: [vi, { type: "audio", url: audio, ext: "m4a" }] };
      return { label: q(r), ...dim, size: 0, items: [vi] };
    });
    const out = { id, title: fbTitle, items: options[0].items };
    if (options.length > 1) out.options = options;
    return out;
  }

  // Cadangan lama: satu link dari meta og:video, atau foto.
  const video = pick(t, OG_VIDEO);
  if (video) return { id, title: fbTitle, items: [{ type: "video", url: video, ext: "mp4" }] };
  const img = pick(t, OG_IMAGE);
  if (img && /\/(photo|posts)/.test(finalUrl)) return { id, title: fbTitle, items: [{ type: "image", url: img, ext: "jpg" }] };
  throw new Error("Video Facebook tidak ditemukan. Hanya konten publik, atau yang bisa dilihat akun Facebook yang sedang login di Chrome.");
}

/* ===== Threads ===== */
async function resolveThreads(input) {
  const u = new URL(input);
  const id = u.pathname.match(/\/post\/([A-Za-z0-9_-]+)/)?.[1];
  if (!id) throw new Error("Link Threads tidak dikenali. Contoh: threads.com/@user/post/XXXX");
  const { text } = await getText(input);
  const t = normalize(text);
  const thTitle = ogMeta(text, "description") || ogMeta(text, "title");
  const video = pick(t, [
    /"video_versions"\s*:\s*\[\s*\{[^\]]*?"url"\s*:\s*"(https:[^"\\]+)/,
    ...OG_VIDEO
  ]);
  if (video) return { id, title: thTitle, items: [{ type: "video", url: video, ext: "mp4" }] };
  const img = pick(t, [
    /"image_versions2"\s*:\s*\{\s*"candidates"\s*:\s*\[\s*\{[^\]]*?"url"\s*:\s*"(https:[^"\\]+)/,
    ...OG_IMAGE
  ]);
  if (img) return { id, title: thTitle, items: [{ type: "image", url: img, ext: "jpg" }] };
  throw new Error("Media Threads tidak ditemukan. Pastikan post publik / kamu login di Threads.");
}

/* ===== X (Twitter) ===== */
async function resolveX(input) {
  const id = new URL(input).pathname.match(/\/status(?:es)?\/(\d+)/)?.[1];
  if (!id) throw new Error("Link X tidak dikenali. Contoh: x.com/user/status/123456");
  const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
  const r = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=${token}&lang=en`);
  if (!r.ok) throw new Error("Tweet tidak bisa diambil (HTTP " + r.status + ")");
  const j = await r.json();
  if (j.__typename === "TweetTombstone") throw new Error("Tweet tidak tersedia (dihapus / dibatasi).");
  const media = j.mediaDetails || [];
  const xTitle = cleanTxt(String(j.text || "").replace(/https:\/\/t\.co\/\S+/g, ""));
  const xAuthor = (j.user && j.user.screen_name) || "";
  const xDur = ((media.find((m) => m.type === "video" || m.type === "animated_gif") || {}).video_info || {}).duration_millis / 1000 || 0;
  const xSize = (bitrate) => (bitrate && xDur ? Math.round(bitrate * xDur / 8) : 0);   // perkiraan: bitrate x durasi
  const items = [];
  media.forEach((m, i) => {
    const suffix = media.length > 1 ? "_" + (i + 1) : "";
    if (m.type === "video" || m.type === "animated_gif") {
      const v = (m.video_info?.variants || [])
        .filter((x) => x.content_type === "video/mp4")
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
      if (v) items.push({ type: "video", url: v.url, ext: "mp4", suffix });
    } else if (m.type === "photo") {
      items.push({ type: "image", url: m.media_url_https + "?name=orig", ext: "jpg", suffix });
    }
  });
  if (!items.length && j.video?.variants) {
    const v = j.video.variants.filter((x) => x.type === "video/mp4")[0];
    if (v) items.push({ type: "video", url: v.src, ext: "mp4" });
  }
  if (!items.length) throw new Error("Tweet ini tidak berisi video/gambar.");
  if (media.length === 1 && media[0].type === "video") {
    const vs = (media[0].video_info?.variants || [])
      .filter((x) => x.content_type === "video/mp4")
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
    if (vs.length > 1) {
      return { id, title: xTitle, author: xAuthor, duration: xDur, items, options: vs.map((v) => ({
        label: (v.url.match(/\/(\d+x\d+)\//) || [])[1] || "mp4",
        w: Number((v.url.match(/\/(\d+)x\d+\//) || [])[1]) || 0, h: Number((v.url.match(/\/\d+x(\d+)\//) || [])[1]) || 0,
        size: xSize(v.bitrate), approx: true,
        items: [{ type: "video", url: v.url, ext: "mp4" }]
      })) };
    }
  }
  const one = (media.find((m) => m.type === "video") || {}).video_info;
  const oneV = one && (one.variants || []).filter((x) => x.content_type === "video/mp4").sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
  return { id, title: xTitle, author: xAuthor, duration: xDur, size: oneV ? xSize(oneV.bitrate) : 0, approx: true, items };
}

/* ===== YouTube ===== */
const YT_API_KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";
const YT_CLIENTS = [
  { num: 101, web: true, ctx: { clientName: "VISIONOS", clientVersion: "1.02", deviceMake: "Apple", deviceModel: "RealityDevice17,1", osName: "visionOS", osVersion: "26.5.23O471",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15" } },
  { num: 28, ctx: { clientName: "ANDROID_VR", clientVersion: "1.65.10", deviceMake: "Oculus", deviceModel: "Quest 3", androidSdkVersion: 32, osName: "Android", osVersion: "12L",
      userAgent: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip" } },
  { num: 3, ctx: { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30, osName: "Android", osVersion: "11",
      userAgent: "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip" } },
  { num: 5, ctx: { clientName: "IOS", clientVersion: "20.10.4", deviceMake: "Apple", deviceModel: "iPhone16,2", osName: "iPhone", osVersion: "18.3.2.22D82",
      userAgent: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)" } }
];

/* Tulis ulang header Origin/Referer/User-Agent supaya request dari extension
   tidak terlihat seperti "kiwi-extension://..." / "chrome-extension://..." (penyebab 403). */
async function setYtRules(c) {
  const dnr = chrome.declarativeNetRequest;
  if (!dnr?.updateSessionRules) return;
  const ua = c?.ctx.userAgent;
  const web = [
    { header: "Origin", operation: "set", value: "https://www.youtube.com" },
    { header: "Referer", operation: "set", value: "https://www.youtube.com/" }
  ];
  const uaHdr = ua ? [{ header: "User-Agent", operation: "set", value: ua }] : [];
  // Client native (Android) tidak mengirim Origin/Referer; client berbasis web (VISIONOS) mengirimnya.
  const fileHeaders = !c || c.web
    ? [...web, ...uaHdr]
    : [...uaHdr, { header: "Origin", operation: "remove" }, { header: "Referer", operation: "remove" }];
  await dnr.updateSessionRules({
    removeRuleIds: [1, 2],
    addRules: [
      { id: 1, priority: 1,
        action: { type: "modifyHeaders", requestHeaders: [...web, ...uaHdr] },
        condition: { urlFilter: "||www.youtube.com/youtubei/", resourceTypes: ["xmlhttprequest"] } },
      { id: 2, priority: 1,
        action: { type: "modifyHeaders", requestHeaders: fileHeaders },
        condition: { urlFilter: "||googlevideo.com/", resourceTypes: ["xmlhttprequest", "media", "other"] } }
    ]
  });
}
async function clearYtApiRule() {
  try { await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1] }); } catch {}
}

function ytVideoId(input) {
  const u = new URL(input);
  if (u.hostname === "youtu.be") return u.pathname.slice(1).split("/")[0];
  if (u.searchParams.get("v")) return u.searchParams.get("v");
  return u.pathname.match(/\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/)?.[1] || null;
}

const ytExt = (mime) => (mime.startsWith("audio/mp4") ? "m4a" : mime.includes("webm") ? "webm" : "mp4");
const best = (arr, key) => arr.slice().sort((a, b) => (b[key] || 0) - (a[key] || 0))[0];


function ytFromPlayer(j, tag, id) {
  if (j.playabilityStatus?.status !== "OK") {
    throw new Error(tag + ": " + (j.playabilityStatus?.reason || j.playabilityStatus?.status || "tidak diketahui"));
  }
  const sd = j.streamingData || {};
  const title = (j.videoDetails?.title || id).replace(/[\\/:*?"<>|]/g, "").trim().slice(0, 80) || id;
  const dur = Number(j.videoDetails?.lengthSeconds) || 0;
  // ukuran berkas: contentLength bila ada, kalau tidak diperkirakan dari bitrate x durasi
  const szOf = (f) => Number(f.contentLength) || (((f.averageBitrate || f.bitrate) && dur) ? Math.round((f.averageBitrate || f.bitrate) * dur / 8) : 0);

  // Resolusi sebenarnya: dari label ("360p60" -> 360) atau sisi terpendek. Video vertikal (Shorts) punya height lebih besar dari labelnya (360p = 640 tinggi).
  const qh = (f) => parseInt(f.qualityLabel, 10) || Math.min(f.width || f.height || 0, f.height || f.width || 0);
  const combinedAll = (sd.formats || []).filter((f) => f.url).sort((a, b) => qh(b) - qh(a));
  const adaptive = (sd.adaptiveFormats || []).filter((f) => f.url);
  const audio = best(adaptive.filter((f) => f.mimeType.startsWith("audio/mp4")), "bitrate");
  let vids = adaptive.filter((f) => f.mimeType.startsWith("video/mp4"));
  const avc = vids.filter((f) => /avc1/.test(f.mimeType));
  const av1 = vids.filter((f) => /av01/.test(f.mimeType));   // AV1 dalam MP4 (resolusi tinggi); VP9/WebM tidak bisa digabung ke MP4
  if (avc.length) vids = avc;

  // minH: resolusi 144p-360p tidak ditampilkan (bila tidak ada yang lebih tinggi, semuanya dipakai agar tidak buntu)
  const build = (minH) => {
    const options = [];
    const combined = combinedAll.filter((f) => qh(f) > minH);
    for (const f of combined) {
      options.push({ label: f.qualityLabel || (qh(f) + "p"), w: f.width || 0, h: f.height || 0, size: szOf(f), items: [{ type: "video", url: f.url, ext: ytExt(f.mimeType), size: szOf(f) }] });
    }
    const haveHeights = new Set(combined.map((f) => qh(f)));
    const byHeight = new Map();
    for (const f of vids) {
      if (qh(f) <= minH) continue;
      const cur = byHeight.get(qh(f));
      if (!cur || (f.bitrate || 0) > (cur.bitrate || 0)) byHeight.set(qh(f), f);
    }
    [...byHeight.values()].sort((a, b) => qh(b) - qh(a)).forEach((f) => {
      if (haveHeights.has(qh(f))) return;
      const items = [{ type: "video", url: f.url, ext: "mp4", suffix: "_video", size: szOf(f) }];
      if (audio) items.push({ type: "audio", url: audio.url, ext: "m4a", suffix: "_audio", size: szOf(audio) });
      options.push({ label: f.qualityLabel || (qh(f) + "p"), w: f.width || 0, h: f.height || 0, size: items.reduce((n, i) => n + (i.size || 0), 0), items, merge: !!audio });
    });
    // Resolusi di atas H.264 yang ada (mis. 1440p, 2160p): tawarkan versi AV1 bila tersedia, diberi label (AV1).
    const topH = Math.max(0, ...[...combined, ...vids].map(qh));
    const hiAv1 = new Map();
    for (const f of av1) {
      if (qh(f) <= Math.max(topH, minH)) continue;
      const cur = hiAv1.get(qh(f));
      if (!cur || (f.bitrate || 0) > (cur.bitrate || 0)) hiAv1.set(qh(f), f);
    }
    const extra = [...hiAv1.values()].sort((a, b) => qh(b) - qh(a)).map((f) => {
      const items = [{ type: "video", url: f.url, ext: "mp4", suffix: "_video", size: szOf(f) }];
      if (audio) items.push({ type: "audio", url: audio.url, ext: "m4a", suffix: "_audio", size: szOf(audio) });
      return { label: (f.qualityLabel || (qh(f) + "p")) + " (AV1)", tag: "AV1", w: f.width || 0, h: f.height || 0, size: items.reduce((n, i) => n + (i.size || 0), 0), items, merge: !!audio };
    });
    return [...extra, ...options];
  };
  let options = build(360);
  if (!options.length) options = build(0);
  if (audio) options.push({ label: "Audio (m4a)", size: szOf(audio), items: [{ type: "audio", url: audio.url, ext: "m4a", size: szOf(audio) }] });

  if (!options.length) throw new Error(tag + ": tidak ada URL langsung (format terenkripsi)");
  // googlevideo untuk ANDROID_VR hanya melayani permintaan kecil (~1 MiB); client lain boleh ~9 MiB.
  const chunk = tag === "ANDROID_VR" ? 512 * 1024 : 9 * 1024 * 1024;
  options.forEach((o) => o.items.forEach((i) => { i.chunk = chunk; }));
  return { id: title, title, author: cleanTxt(j.videoDetails && j.videoDetails.author), duration: dur, vid: id, client: tag, options };
}

async function ytProbe(res, tag) {
  const it = res.options[0].items[0];
  const u = it.url;
  const r = await fetch(u + (u.includes("?") ? "&" : "?") + `range=0-${(it.chunk || 9437184) - 1}`, { credentials: "omit" });
  try { await r.body?.cancel(); } catch {}
  if (!r.ok) throw new Error(tag + ": link file ditolak server (HTTP " + r.status + ")");
}

async function ytViaInnertube(c, id, visitorData) {
  await setYtRules(c);
  const headers = {
    "Content-Type": "application/json",
    "X-YouTube-Client-Name": String(c.num),
    "X-YouTube-Client-Version": c.ctx.clientVersion
  };
  if (visitorData) headers["X-Goog-Visitor-Id"] = visitorData;
  const r = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${YT_API_KEY}&prettyPrint=false`, {
    method: "POST",
    credentials: "omit",
    headers,
    body: JSON.stringify({
      context: { client: { ...c.ctx, hl: "en", gl: "US", ...(visitorData ? { visitorData } : {}) } },
      videoId: id, contentCheckOk: true, racyCheckOk: true
    })
  });
  if (!r.ok) throw new Error(c.ctx.clientName + " HTTP " + r.status);
  const res = ytFromPlayer(await r.json(), c.ctx.clientName, id);
  await ytProbe(res, c.ctx.clientName);
  return res;
}

async function ytViaWatchPage(id) {
  const { text } = await getText(`https://www.youtube.com/watch?v=${id}&bpctr=9999999999&has_verified=1`);
  const m = text.match(/ytInitialPlayerResponse\s*=\s*(\{.+?\})\s*;\s*(?:var\s|<\/script>)/s);
  if (!m) throw new Error("watch-page: data pemutar tidak ditemukan");
  await setYtRules(null);
  const res = ytFromPlayer(JSON.parse(m[1]), "watch-page", id);
  await ytProbe(res, "watch-page");
  return res;
}

async function resolveYouTube(input) {
  const id = ytVideoId(input);
  if (!id) throw new Error("Link YouTube tidak dikenali.");
  const errors = [];

  // Panggilan API anonim tanpa visitorData sering dijawab "Sign in to confirm you're not a bot".
  let visitorData = null;
  try {
    const { text } = await getText(`https://www.youtube.com/watch?v=${id}`, { credentials: "omit" });
    visitorData = (text.match(/"visitorData"\s*:\s*"([^"]+)"/) || [])[1] || null;
  } catch (e) { errors.push("visitorData: " + e.message); }

  try {
    for (const c of YT_CLIENTS) {
      try { return await ytViaInnertube(c, id, visitorData); } catch (e) { errors.push(e.message); }
    }
  } finally { await clearYtApiRule(); }
  try { return await ytViaWatchPage(id); } catch (e) { errors.push(e.message); }
  throw new Error("Gagal mengambil video YouTube:\n" + errors.join("\n") +
    "\nYouTube sering mengubah proteksinya (client lama diblokir atau butuh PO token), jadi ini yang paling rawan gagal.");
}

/* ===== Deteksi platform ===== */
const PLATFORMS = {
  instagram: { test: /(^|\.)instagram\.com$/, resolve: resolveInstagram },
  facebook:  { test: /(^|\.)(facebook\.com|fb\.watch|fb\.com)$/, resolve: resolveFacebook },
  youtube:   { test: /(^|\.)(youtube\.com|youtu\.be)$/, resolve: resolveYouTube },
  threads:   { test: /(^|\.)threads\.(net|com)$/, resolve: resolveThreads },
  x:         { test: /(^|\.)(x\.com|twitter\.com)$/, resolve: resolveX }
};

function detectPlatform(input) {
  try {
    const host = new URL(input.trim()).hostname;
    return Object.keys(PLATFORMS).find((k) => PLATFORMS[k].test.test(host)) || null;
  } catch { return null; }
}

/* ===== Pengambil berkas (dipakai popup) ===== */
const MIME = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4a: 'audio/mp4', mp3: 'audio/mpeg', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const mimeFor = (ext) => MIME[String(ext || '').toLowerCase()] || 'application/octet-stream';

// googlevideo hanya melayani permintaan per potongan (&range=)
async function fetchChunks(url, size, onProgress, CH, mime) {
  CH = CH || 9 * 1024 * 1024;
  const parts = [];
  let start = 0;
  for (;;) {
    if (size && start >= size) break;
    const r = await fetch(`${url}&range=${start}-${start + CH - 1}`, { credentials: 'omit' });
    if (!r.ok) throw new Error(`potongan HTTP ${r.status} (byte ${start})`);
    const buf = await r.arrayBuffer();
    if (!buf.byteLength) break;
    parts.push(buf);
    start += buf.byteLength;
    onProgress(size ? Math.min(99, Math.round(start * 100 / size)) : null, start);
    if (buf.byteLength < CH) break;
  }
  if (!parts.length) throw new Error('data kosong');
  return new Blob(parts, { type: mime });
}

async function fetchStream(url, mime, onProgress, signal) {
  const res = await fetch(url, { credentials: 'omit', cache: 'no-store', signal });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const total = Number(res.headers.get('content-length')) || 0, parts = [];
  let got = 0;
  const rd = res.body && res.body.getReader();
  if (rd) {
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      parts.push(value); got += value.length;
      onProgress(total ? Math.min(99, Math.round(got * 100 / total)) : null, got);
    }
  } else parts.push(new Uint8Array(await res.arrayBuffer()));
  return new Blob(parts, { type: mime });
}

// item: { url | urls[], ext, size, chunk, min } -> Blob. Beberapa link cadangan dicoba berurutan.
async function fetchItem(it, onProgress, signal) {
  const urls = it.urls || [it.url];
  const mime = mimeFor(it.ext);
  const cb = (pct, bytes) => onProgress && onProgress(pct !== null ? pct + '%' : (bytes / 1048576).toFixed(1) + ' MB');
  let lastErr = '';
  for (const u of urls) {
    try {
      const blob = /googlevideo\.com/.test(u)
        ? await fetchChunks(u, it.size, cb, it.chunk || undefined, mime)
        : await fetchStream(u, mime, cb, signal);
      if (blob.size < (it.min || 200)) throw new Error('berkas terlalu kecil');
      return blob;
    } catch (e) { lastErr = (e && e.name === 'AbortError') ? 'timeout' : String((e && e.message) || e); }
  }
  throw new Error(lastErr || 'gagal');
}

async function resolve(link) {
  const platform = detectPlatform(link);
  if (!platform) return null;
  try {
    const res = await PLATFORMS[platform].resolve(link);
    if (!res.options) res.options = [{ label: 'Terbaik', size: res.size || 0, approx: !!res.approx, items: res.items }];
    return { platform, id: res.id, title: res.title || '', author: res.author || '', duration: res.duration || 0, vid: res.vid || null, client: res.client || null, options: res.options, note: res.note || '' };
  } finally {
    try { await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1, 2, 3, 4, 5] }); } catch (_) {}
  }
}

globalThis.RehineSocial = { detectPlatform, resolve, fetchItem, mimeFor };
})();
