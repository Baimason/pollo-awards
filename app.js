'use strict';
/* =====================================================================
   Pollo Awards
   Views: ?view=play (default, players) | ?view=stage (screen to share in Meet) | ?view=host (control panel)
   Data: Firebase Realtime Database, or a local demo backend (localStorage + BroadcastChannel) for rehearsals.
   ===================================================================== */

/* ---------- utils ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const range = n => Array.from({ length: Math.max(0, n) }, (_, i) => i);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const params = new URLSearchParams(location.search);
const VIEW = ['stage', 'host', 'propose'].includes(params.get('view')) ? params.get('view') : 'play';
// ?evento=nombre keeps a whole separate event (its own categories, players, coins, hall) next to the main one
function eventSlug(v) { return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); }
const EVENT = eventSlug(params.get('evento'));
function eventLabel() { return EVENT ? EVENT.replace(/-/g, ' ') : ''; }
const CFG = window.POLLO_CONFIG || {};
const DEMO = params.has('demo') || !(CFG.firebase && CFG.firebase.apiKey);
const app = document.getElementById('app');

function uidColor(uid) { let x = 7; for (const c of String(uid)) x = (x * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${x % 360} 85% 62%)`; }
function initials(name) { return (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?'; }
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
function toast(msg, ms = 2800) {
  let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms);
}
function avatarHTML(uid, size = 48, extraClass = '') {
  const p = S.players && S.players[uid];
  const title = esc(p ? p.name : '');
  const base = p && p.avatar
    ? `<img class="av ${extraClass}" title="${title}" style="width:${size}px;height:${size}px" src="${p.avatar}" alt="">`
    : `<span class="av av-txt ${extraClass}" title="${title}" style="width:${size}px;height:${size}px;background:${uidColor(uid)};font-size:${Math.round(size * 0.4)}px">${esc(initials(p && p.name))}</span>`;
  const ef = (S.effects && S.effects[uid]) || {};
  const hats = hatsOf(uid), flip = isFlipped(uid), van = vandalsOf(uid);
  if (!hats.length && !ef.rubber && !flip && !van.length) return base;
  const hp = Math.round(size * 0.62);
  // vandalism is a transparent layer that fades out on its own (a CSS animation with a negative delay picks up where it is)
  const vl = van.map(v => v.until ? `<img class="vandal keep" src="${v.img}" style="width:${size}px;height:${size}px" alt="">` : `<img class="vandal" src="${v.img}" style="width:${size}px;height:${size}px;animation-duration:${VANDAL_MS / 1000}s;animation-delay:-${((DB.now() - v.t) / 1000).toFixed(1)}s" alt="">`).join('');
  return `<span class="avw${flip ? ' flipped' : ''}">${base}${vl}${ef.rubber ? `<img class="rubber" src="${rubberChickenURL()}" style="width:${hp}px" alt="">` : ''}${hats.slice(0, size >= 80 ? 30 : 20).map((h, i) => hatHTML(h, hp, i)).join('')}</span>`;
}
const VANDAL_MS = 12 * 60 * 1000;
function vandalsOf(uid) {
  const v = S.players && S.players[uid] && S.players[uid].vandal; if (!v) return []; const now = DB.now(), done = votesDone(), all = Object.values(v).filter(x => x && x.img);
  const timed = all.filter(x => !x.until && now - x.t < VANDAL_MS).sort((a, b) => a.t - b.t).slice(-4);
  const group = all.filter(x => x.until && done < x.until).sort((a, b) => a.t - b.t).slice(-16);
  return group.concat(timed);
}
function vandalAlpha(v) { return v.until ? 1 : Math.max(0, 1 - (DB.now() - v.t) / VANDAL_MS); }
// closed votes so far: group vandalism lasts a number of them
function votesDone() { return Object.keys(S.results || {}).length; }
const GVAN_MS = 30000, GVAN_VOTES = 3;
async function fileToDataURL(file, max = 640, q = 0.78, png = false) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const x = c.getContext('2d');
    if (!png) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
    x.drawImage(img, 0, 0, c.width, c.height);
    return png ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', q);
  } finally { URL.revokeObjectURL(url); }
}
function download(name, text, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(text instanceof Blob ? text : new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function throttle(fn, ms) { let last = 0, timer = null, lastArgs; return (...a) => { lastArgs = a; const now = Date.now(); if (now - last >= ms) { last = now; fn(...a); } else if (!timer) { timer = setTimeout(() => { timer = null; last = Date.now(); fn(...lastArgs); }, ms - (now - last)); } }; }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function logoSVG(size = 40) {
  return `<span class="logo-wrap" data-logo="${size}">${logoInner(size)}</span>`;
}
function logoInner(size) {
  const custom = S && S.config && S.config.logo;
  if (custom) return `<img class="logo" src="${esc(custom)}" width="${size}" height="${size}" style="width:${size}px;height:${size}px;object-fit:contain" alt="">`;
  return `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
  <circle cx="39" cy="17" r="7" fill="#ff5a36"/><circle cx="50" cy="12" r="8.5" fill="#ff5a36"/><circle cx="61" cy="17" r="7" fill="#ff5a36"/>
  <path d="M16 28h9M75 28h9" stroke="#f5c518" stroke-width="5" stroke-linecap="round"/>
  <path d="M16 28c0 12 6 18 12 20M84 28c0 12-6 18-12 20" stroke="#f5c518" stroke-width="5" fill="none" stroke-linecap="round"/>
  <path d="M24 21h52v18c0 16-12 27-26 27S24 55 24 39z" fill="#f5c518"/>
  <path d="M73 33l15 6-15 6z" fill="#ff8c1a"/><circle cx="61" cy="34" r="4.2" fill="#1a1200"/>
  <rect x="44" y="65" width="12" height="13" fill="#d9a90e"/><rect x="31" y="78" width="38" height="10" rx="3" fill="#f5c518"/></svg>`;
}
function joinURL() { const c = S && S.config && S.config.joinUrl; if (c && c.trim()) return c.trim(); const q = [EVENT ? 'evento=' + EVENT : '', DEMO ? 'demo=1' : ''].filter(Boolean).join('&'); return location.origin + location.pathname + (q ? '?' + q : ''); }
function displayURL() { return joinURL().replace(/^https?:\/\//, '').replace(/\/(index\.html)?$/, ''); }
/* ---------- fonts ----------
   Curated Google Fonts. Each entry lists only weights the family really has (asking for a missing weight breaks the request). */
const FONTS_DISPLAY = {
  'Bungee': '', 'Luckiest Guy': '', 'Bangers': '', 'Lilita One': '', 'Titan One': '', 'Rubik Mono One': '', 'Press Start 2P': '',
  'Black Ops One': '', 'Permanent Marker': '', 'Creepster': '', 'Fredoka': ':wght@700', 'Anton': '', 'Bebas Neue': '', 'Righteous': '', 'Bowlby One': ''
};
const FONTS_BODY = {
  'Outfit': ':wght@400;600;800', 'Nunito': ':wght@400;600;800', 'Poppins': ':wght@400;600;800', 'Rubik': ':wght@400;600;800', 'Inter': ':wght@400;600;800',
  'Montserrat': ':wght@400;600;800', 'Quicksand': ':wght@400;600;700', 'Comic Neue': ':wght@400;700', 'Space Grotesk': ':wght@400;600;700', 'Baloo 2': ':wght@400;600;800'
};
const fontLoaded = new Set(['Bungee', 'Outfit']);
function loadFont(name, axes) {
  if (!name || fontLoaded.has(name)) return; fontLoaded.add(name);
  const l = document.createElement('link'); l.rel = 'stylesheet';
  l.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}${axes || ''}&display=swap`;
  document.head.appendChild(l);
}
function FD() { const f = (S.config && S.config.fonts && S.config.fonts.display) || 'Bungee'; return `'${f}', Impact, sans-serif`; }
function FB() { const f = (S.config && S.config.fonts && S.config.fonts.body) || 'Outfit'; return `'${f}', system-ui, sans-serif`; }
let fontKey = null;
function refreshFonts() {
  const f = (S.config && S.config.fonts) || {};
  const k = JSON.stringify(f); if (k === fontKey) return; fontKey = k;
  const d = f.display || 'Bungee', b = f.body || 'Outfit';
  loadFont(d, FONTS_DISPLAY[d]); loadFont(b, FONTS_BODY[b]);
  const r = document.documentElement.style;
  r.setProperty('--display', `'${d}', 'Impact', system-ui, sans-serif`);
  r.setProperty('--body', `'${b}', system-ui, -apple-system, 'Segoe UI', sans-serif`);
  document.body.classList.toggle('custom-display', d !== 'Bungee');
  document.body.classList.toggle('caps-titles', f.caps !== false);
}
/* Color themes: each one overrides the CSS variables of styles.css; the host can also pick the title and accent colors */
const THEMES = {
  clasico: { name: 'Clásico (morado y dorado)', dim: '11,7,20' },
  plata: { name: 'Plata y negro', dim: '8,9,11', v: { bg: '#0d0e11', bg2: '#16181d', panel: '#1f2229', line: '#3b404b', gold: '#e6ebf1', gold2: '#ffffff', goldsh: '#5d6573', ongold: '#101216', comb: '#9fb4cc', oncomb: '#0d0e11', blue: '#7cc7ff', text: '#f2f4f7', muted: '#9aa3b1', field: '#0b0c0f', deep: '#111317', deeper: '#07080a', panel2: '#191b20', glow: '#2b2f38' } },
  dorado: { name: 'Negro y oro', dim: '10,8,4', v: { bg: '#0c0a06', bg2: '#17130b', panel: '#221c10', line: '#4a3c1c', gold: '#f2c14e', gold2: '#ffe08a', goldsh: '#7a5a12', ongold: '#1a1200', comb: '#e8e2d0', oncomb: '#1a1408', blue: '#e9c46a', text: '#fbf5e6', muted: '#c2b48f', field: '#0a0805', deep: '#110e08', deeper: '#070604', panel2: '#1a150c', glow: '#3a2a0e' } },
  navidad: { name: 'Navidad (verde y rojo)', dim: '6,14,10', v: { bg: '#0b1410', bg2: '#13211a', panel: '#1b2e24', line: '#2f4a3b', gold: '#f4d35e', gold2: '#fff0a8', goldsh: '#8a6d10', ongold: '#1a1200', comb: '#e63946', blue: '#8ecae6', text: '#f7f3e8', muted: '#a9c2b4', field: '#08110c', deep: '#0e1a14', deeper: '#060c09', panel2: '#15251d', glow: '#1f3d2c' } },
  medianoche: { name: 'Azul medianoche', dim: '5,8,18', v: { bg: '#070b18', bg2: '#0f1630', panel: '#16203f', line: '#2a3a68', gold: '#7fd8ff', gold2: '#c4efff', goldsh: '#2b5f86', ongold: '#04101c', comb: '#ff6fb1', oncomb: '#1a0612', blue: '#a78bfa', text: '#eef4ff', muted: '#97a6cc', field: '#060a16', deep: '#0b1124', deeper: '#04070f', panel2: '#111a36', glow: '#1c2c5c' } }
};
const THEME_VARS = ['bg', 'bg2', 'panel', 'line', 'gold', 'gold2', 'goldsh', 'ongold', 'comb', 'oncomb', 'blue', 'text', 'muted', 'field', 'deep', 'deeper', 'panel2', 'glow'];
function themeOf() { const t = (S.config && S.config.theme) || {}; return { t, P: THEMES[t.name] || THEMES.clasico }; }
let themeKey = null;
function refreshTheme() {
  const { t, P } = themeOf(); const k = JSON.stringify(t); if (k === themeKey) return; themeKey = k;
  const r = document.documentElement.style;
  THEME_VARS.forEach(v => r.removeProperty('--' + v));
  for (const [v, c] of Object.entries(P.v || {})) r.setProperty('--' + v, c);
  if (t.title) { r.setProperty('--gold', t.title); r.setProperty('--gold2', t.title); }
  if (t.accent) { r.setProperty('--comb', t.accent); const h = t.accent.replace('#', ''), lum = (parseInt(h.slice(0, 2), 16) * 299 + parseInt(h.slice(2, 4), 16) * 587 + parseInt(h.slice(4, 6), 16) * 114) / 1000; r.setProperty('--oncomb', lum > 150 ? '#111' : '#fff'); }
  r.setProperty('--dim', P.dim);
  document.querySelectorAll('.stage-canvas').forEach(sc => { sc._bg = null; applyStageBg(sc.parentNode || document); });
}
let logoKey = null;
function refreshLogos() {
  const k = (S.config && S.config.logo) || '';
  if (k === logoKey) return; logoKey = k;
  document.querySelectorAll('[data-logo]').forEach(el => { el.innerHTML = logoInner(+el.dataset.logo); });
}
function stageBgCSS() {
  const c = S.config || {}; if (!c.bg) return '';
  const d = Math.min(0.9, Math.max(0, (c.bgDim ?? 45) / 100));
  const dm = themeOf().P.dim;
  return `linear-gradient(rgba(${dm},${d}),rgba(${dm},${d})), url("${c.bg}") center / cover no-repeat`;
}
function applyStageBg(root) {
  const sc = root.classList && root.classList.contains('stage-canvas') ? root : root.querySelector && root.querySelector('.stage-canvas');
  if (!sc) return; const css = stageBgCSS();
  if (sc._bg !== css) { sc._bg = css; sc.style.background = css; }
}
function viewURL(v, ev = EVENT) { const u = new URL(location.href); u.search = ''; u.hash = ''; if (ev) u.searchParams.set('evento', ev); if (v) u.searchParams.set('view', v); if (DEMO) u.searchParams.set('demo', '1'); return u.toString(); }

/* ---------- data layer ---------- */
const DB = {
  mode: DEMO ? 'demo' : 'firebase', uid: null, offset: 0, impl: null,
  now() { return Date.now() + this.offset; },
  on(p, cb) { return this.impl.on(p, cb); },
  get(p) { return this.impl.get(p); },
  set(p, v) { return this.impl.set(p, v); },
  update(p, o) { return this.impl.update(p, o); },
  remove(p) { return this.impl.set(p, null); },
  txn(p, fn) { return this.impl.txn(p, fn); },
  // read another event's data, and the list of events that have been opened as host
  getEv(slug, p) { return this.impl.getEv(slug, p); },
  listEv() { return this.impl.listEv(); },
  regEv(v) { return this.impl.regEv(v); },
  async init() { this.impl = DEMO ? demoBackend() : await firebaseBackend(); }
};

async function firebaseBackend() {
  const v = '10.12.2';
  await loadScript(`https://www.gstatic.com/firebasejs/${v}/firebase-app-compat.js`);
  await loadScript(`https://www.gstatic.com/firebasejs/${v}/firebase-auth-compat.js`);
  await loadScript(`https://www.gstatic.com/firebasejs/${v}/firebase-database-compat.js`);
  firebase.initializeApp(CFG.firebase);
  const cred = await firebase.auth().signInAnonymously();
  DB.uid = cred.user.uid;
  const ROOT = EVENT ? 'ev-' + EVENT : (CFG.showId || 'pollo-awards');
  const root = firebase.database().ref(ROOT);
  firebase.database().ref('.info/serverTimeOffset').on('value', s => { DB.offset = s.val() || 0; });
  const ref = p => (p ? root.child(p) : root);
  firebase.database().ref(`${ROOT}/cursors/${DB.uid}`).onDisconnect().remove();
  return {
    on(p, cb) { const r = ref(p); const f = s => { try { cb(s.val()); } catch (e) { console.error(e); } }; r.on('value', f); return () => r.off('value', f); },
    async get(p) { return (await ref(p).get()).val(); },
    set(p, v) { return ref(p).set(v); },
    update(p, o) { return ref(p).update(o); },
    txn(p, fn) { return ref(p).transaction(fn); },
    async getEv(slug, p) { const r = slug ? 'ev-' + slug : (CFG.showId || 'pollo-awards'); return (await firebase.database().ref(r + (p ? '/' + p : '')).get()).val(); },
    async listEv() { return (await firebase.database().ref('pollo-events').get()).val() || {}; },
    regEv(v) { return firebase.database().ref('pollo-events/' + (EVENT || '_main')).set(v); }
  };
}

function demoBackend() {
  const KEY = 'pollo_demo_db' + (EVENT ? '_' + EVENT : '');
  let uid = sessionStorage.getItem('pollo_uid');
  if (!uid) { uid = 'u' + newId(); sessionStorage.setItem('pollo_uid', uid); }
  DB.uid = uid;
  let tree = {};
  const load = () => { try { tree = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { tree = {}; } };
  load();
  const bc = new BroadcastChannel('pollo_demo' + (EVENT ? '_' + EVENT : ''));
  const listeners = new Set();
  const split = p => String(p || '').split('/').filter(Boolean);
  const getAt = p => { let n = tree; for (const k of split(p)) { if (n == null || typeof n !== 'object') return null; n = n[k]; } return n === undefined ? null : n; };
  const prune = n => { if (n && typeof n === 'object' && !Array.isArray(n)) { for (const k of Object.keys(n)) { if (n[k] && typeof n[k] === 'object') { prune(n[k]); if (!Array.isArray(n[k]) && !Object.keys(n[k]).length) delete n[k]; } else if (n[k] == null) delete n[k]; } } };
  // Firebase refuses any write that contains undefined; the demo does the same so tests catch it
  const noUndef = (v, p) => { if (v === undefined) throw new Error('DB write contains undefined at ' + p); if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) noUndef(x, p + '/' + k); };
  const setAt = (p, v) => {
    const ks = split(p); const val = v == null ? null : JSON.parse(JSON.stringify(v));
    if (!ks.length) { tree = val || {}; prune(tree); return; }
    let n = tree;
    for (let i = 0; i < ks.length - 1; i++) { if (n[ks[i]] == null || typeof n[ks[i]] !== 'object') n[ks[i]] = {}; n = n[ks[i]]; }
    if (val == null) delete n[ks[ks.length - 1]]; else n[ks[ks.length - 1]] = val;
    prune(tree);
  };
  const notify = () => { for (const l of listeners) fire(l); };
  const fire = l => { const j = JSON.stringify(getAt(l.path)); if (j !== l.last) { l.last = j; try { l.cb(JSON.parse(j)); } catch (e) { console.error(e); } } };
  // Changes travel through the channel itself; localStorage is only a snapshot for tabs opened later.
  const persist = debounce(() => { try { localStorage.setItem(KEY, JSON.stringify(tree)); } catch (e) { console.warn('demo storage full', e); } }, 150);
  const commit = ops => { ops.forEach(([p, v]) => setAt(p, v)); persist(); bc.postMessage(ops); setTimeout(notify, 0); };
  bc.onmessage = e => { (e.data || []).forEach(([p, v]) => setAt(p, v)); persist(); notify(); };
  return {
    on(p, cb) { const l = { path: p, cb, last: undefined }; listeners.add(l); setTimeout(() => fire(l), 0); return () => listeners.delete(l); },
    async get(p) { const v = getAt(p); return v == null ? null : JSON.parse(JSON.stringify(v)); },
    async set(p, v) { noUndef(v, p); commit([[p, v]]); },
    async update(p, o) { Object.entries(o).forEach(([k, v]) => noUndef(v, (p ? p + '/' : '') + k)); commit(Object.entries(o).map(([k, v]) => [(p ? p + '/' : '') + k, v])); },
    async txn(p, fn) { const cur = getAt(p); const r = fn(cur == null ? null : JSON.parse(JSON.stringify(cur))); if (r === undefined) return { committed: false }; commit([[p, r]]); return { committed: true }; },
    async getEv(slug, p) {
      let t = {}; try { t = JSON.parse(localStorage.getItem('pollo_demo_db' + (slug ? '_' + slug : '')) || '{}') || {}; } catch { t = {}; }
      if ((slug || '') === (EVENT || '')) t = JSON.parse(JSON.stringify(tree));
      let n = t; for (const k of split(p)) { if (n == null || typeof n !== 'object') return null; n = n[k]; } return n === undefined ? null : n;
    },
    async listEv() { try { return JSON.parse(localStorage.getItem('pollo_demo_events') || '{}') || {}; } catch { return {}; } },
    async regEv(v) { const all = await this.listEv(); all[EVENT || '_main'] = v; localStorage.setItem('pollo_demo_events', JSON.stringify(all)); }
  };
}

/* ---------- image store ----------
   Nominee, slide and hall images are saved as images/{id} and referenced as "ref:{id}",
   so a phone only downloads the pictures currently on screen instead of every category's. */
const IMG_CACHE = {}, IMG_SUBS = {};
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
function isRef(v) { return typeof v === 'string' && v.startsWith('ref:'); }
function imgURL(v) {
  if (!v) return '';
  if (!isRef(v)) return v;
  const id = v.slice(4);
  if (!(id in IMG_SUBS)) IMG_SUBS[id] = DB.on('images/' + id, val => {
    IMG_CACHE[id] = val || '';
    document.querySelectorAll(`img[data-ref="${id}"]`).forEach(el => { el.src = val || BLANK; });
  });
  return IMG_CACHE[id] || '';
}
function srcAttr(v) {
  if (!v) return `src="${BLANK}"`;
  return `src="${esc(imgURL(v) || BLANK)}"${isRef(v) ? ` data-ref="${esc(v.slice(4))}"` : ''}`;
}
async function storeImage(dataURL) { const id = newId(); IMG_CACHE[id] = dataURL; await DB.set('images/' + id, dataURL); return 'ref:' + id; }
function prefetchCat(cat) { if (!cat) return; imgURL(cat.img); nomineesOf(cat).forEach(n => { imgURL(n.img); imgURL(n.imgV); }); }

/* ---------- store ---------- */
const S = { config: {}, cats: {}, stage: { phase: 'lobby' }, players: {}, votes: {}, guesses: {}, results: {}, hall: {}, respects: {}, appeals: 0, drawings: {}, collab: {}, ink: {}, cursors: {}, reactions: {} };
const V = {};
let ready = false;
const collabListeners = new Set();
function bump(k) { V[k] = (V[k] || 0) + 1; }
function sub(path, key, def, opts = {}) {
  return DB.on(path, v => {
    S[key] = v == null ? def : v; bump(key);
    if (opts.after) opts.after(v);
    if (!opts.silent) scheduleRender();
  });
}
let catSubs = { cat: undefined, un: [] };
function ensureCatSubs() {
  const c = S.stage && S.stage.cat || null;
  if (c === catSubs.cat) return;
  catSubs.un.forEach(f => f());
  catSubs = { cat: c, un: [] };
  S.drawings = {}; S.collab = {}; bump('drawings');
  if (c) {
    catSubs.un.push(sub('drawings/' + c, 'drawings', {}));
    catSubs.un.push(DB.on('collab/' + c, v => { S.collab = v || {}; collabListeners.forEach(f => f()); }));
  }
}
let renderQueued = false;
function scheduleRender() {
  if (!ready || renderQueued) return;
  renderQueued = true;
  setTimeout(() => { renderQueued = false; try { refreshFonts(); refreshTheme(); VIEWS[VIEW].render(); renderGVanStage(); if (VIEW === 'host') refreshCreditsEditor(); refreshLogos(); if (typeof Kaiju !== 'undefined') Kaiju.sync(); if (typeof MG !== 'undefined') MG.sync(); } catch (e) { console.error(e); } }, 16);
}

/* ---------- domain helpers ---------- */
const TYPE_LABEL = {
  classic: 'Nominados y votación',
  draw: 'En vivo: todos dibujan',
  guess: 'En vivo: adiviná quién dibujó',
  collab: 'En vivo: pizarra colaborativa',
  memoriam: 'In Memoriam',
  slide: 'Diapositiva libre',
  auction: 'Subasta de monedas',
  pool: 'En vivo: billar de avatares',
  shopdrop: 'Tanda de tienda',
  kaiju: 'Batalla de Kaijus',
  pinata: 'Piñata del Millonario',
  raid: 'Raid contra el Kaiju',
  race: 'Carrera de animales',
  ranking: 'Ranking de monedas',
  countdown: 'Cuenta regresiva',
  credits: 'Créditos'
};
const TYPE_SHORT = { pool: 'Billar', auction: 'Subasta', classic: 'Votación', draw: 'Dibujo', guess: 'Adiviná', collab: 'Pizarra', memoriam: 'Memoriam', slide: 'Diapositiva', shopdrop: 'Tienda', ranking: 'Ranking', kaiju: 'Kaijus', pinata: 'Piñata', raid: 'Raid', race: 'Carrera', countdown: 'Cuenta', credits: 'Créditos' };
const KIND_OF = { classic: 'award', draw: 'game', guess: 'game', collab: 'game', pool: 'game', auction: 'shop', shopdrop: 'shop', ranking: 'shop', kaiju: 'game', pinata: 'game', raid: 'game', race: 'game', slide: 'slide', countdown: 'slide', credits: 'game', memoriam: 'memo' };
const KIND_INFO = {
  award: { label: 'Premio', plural: 'premios', icon: '<path d="M7 3h10v5a5 5 0 0 1-10 0V3z"/><path d="M7 5H4v1a3 3 0 0 0 3 3M17 5h3v1a3 3 0 0 1-3 3"/><path d="M12 13v4M8 21h8M9 17h6v4H9z"/>' },
  game: { label: 'Actividad', plural: 'actividades', icon: '<rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M7.5 10.5v4M5.5 12.5h4"/><circle cx="15.5" cy="11.5" r=".9" fill="currentColor"/><circle cx="18" cy="13.8" r=".9" fill="currentColor"/>' },
  shop: { label: 'Monedas', plural: 'de monedas', icon: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><path d="M12 9.5v5"/>' },
  slide: { label: 'Diapositiva', plural: 'diapositivas', icon: '<rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M12 16.5v3.5M8 20h8M7 9h10M7 12.5h6"/>' },
  memo: { label: 'Homenaje', plural: 'homenajes', icon: '<path d="M9.5 10h5v11h-5z"/><path d="M12 10V8"/><path d="M12 2.5c1.6 1.8 2 3 2 3.6a2 2 0 0 1-4 0c0-.6.4-1.8 2-3.6z"/>' }
};
function kindOf(c) { return KIND_OF[c && c.type] || 'slide'; }
function kindIcon(k) { return `<svg class="kico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${KIND_INFO[k].icon}</svg>`; }
function catsSorted() { return Object.entries(S.cats || {}).map(([id, c]) => ({ ...c, id })).sort((a, b) => (a.order || 0) - (b.order || 0)); }
function getCat(id) { return id && S.cats && S.cats[id] ? { ...S.cats[id], id } : null; }
function curCat() { return getCat(S.stage && S.stage.cat); }
function nomineesOf(cat) { return Object.entries((cat && cat.nominees) || {}).map(([id, n]) => ({ ...n, id })).sort((a, b) => (a.order || 0) - (b.order || 0)); }
function realName(uid) { return (S.players && S.players[uid] && S.players[uid].name) || 'Alguien'; }
// a sabotage nickname replaces the name everywhere while it lasts
function playerName(uid) { const n = S.effects && S.effects[uid] && S.effects[uid].nick; return n && n.until > DB.now() && n.txt ? n.txt : realName(uid); }
function isFlipped(uid) { const f = S.effects && S.effects[uid] && S.effects[uid].flip; return !!(f && f.until > DB.now()); }
function drawingsList(dr) {
  return Object.entries(dr || {}).map(([uid, d]) => ({ id: uid, uid, img: d.img, t: d.t || 0, name: playerName(uid) }))
    .sort((a, b) => a.t - b.t).map((d, i) => ({ ...d, n: i + 1 }));
}
function candidates(cat, dr = S.drawings) { return cat.type === 'draw' ? drawingsList(dr) : nomineesOf(cat); }
function isOnline(uid) { const p = S.players && S.players[uid]; return !!(p && p.seen && DB.now() - p.seen < 60000); }
function onlineUids() { return Object.keys(S.players || {}).filter(isOnline); }
function revealCount(cat) { return cat.type === 'draw' ? 3 : Math.max(1, Math.min(3, nomineesOf(cat).length)); }

function catSteps(cat) {
  const s = (phase, idx = 0) => ({ cat: cat.id, phase, idx });
  const n = nomineesOf(cat).length;
  switch (cat.type) {
    case 'classic': return [s('intro'), ...range(n).map(i => s('nominee', i)), s('summary'), s('voting'), s('closed'), ...range(revealCount(cat)).map(i => s('reveal', i + 1))];
    case 'draw': return [s('intro'), s('drawing'), s('gallery'), s('voting'), s('closed'), s('reveal', 1), s('reveal', 2), s('reveal', 3)];
    case 'guess': {
      const m = S.stage && S.stage.cat === cat.id ? Object.keys(S.drawings || {}).length : 0;
      return [s('intro'), s('drawing'), s('guessing'), ...range(m).map(i => s('guessReveal', i)), s('guessScores')];
    }
    case 'collab': return [s('intro'), s('collab'), s('collabDone')];
    case 'memoriam': return [s('intro'), ...range(n).map(i => s('memoriam', i))];
    case 'auction': return [s('intro'), ...range(n).flatMap(i => [s('auctionBid', i), s('auctionReveal', i)])];
    case 'pool': return [s('intro'), ...range(Math.max(1, cat.rounds || 3)).flatMap(i => [s('poolAim', i + 1), s('poolShot', i + 1)]), s('poolScores')];
    case 'shopdrop': return [s('shopDrop')];
    case 'ranking': return [s('ranking')];
    case 'kaiju': return [s('kaiju')];
    case 'pinata': case 'raid': case 'race': return [s('mg')];
    case 'countdown': return [s('countdown')];
    case 'credits': return [s('credits')];
    default: return [s('slide')];
  }
}
function allSteps() {
  const g = phase => ({ cat: null, phase, idx: 0 });
  return [g('lobby'), ...catsSorted().flatMap(catSteps), g('oracle'), g('hall'), g('end')];
}
function sameStep(a, b) { return (a.cat || null) === (b.cat || null) && a.phase === b.phase && (a.idx || 0) === (b.idx || 0); }
function stepLabel(st) {
  const cat = getCat(st.cat);
  switch (st.phase) {
    case 'lobby': return 'Sala de espera';
    case 'oracle': return 'Tabla del Oráculo';
    case 'hall': return 'Salón de la Fama';
    case 'end': return 'Cierre';
    case 'intro': return 'Presentar categoría';
    case 'nominee': { const n = nomineesOf(cat)[st.idx]; return `Nominado ${st.idx + 1}: ${n ? n.name : ''}`; }
    case 'summary': return 'Resumen de nominados';
    case 'voting': return 'Abrir votación';
    case 'closed': return 'Cerrar votación y abrir el sobre';
    case 'reveal': { const R = revealCount(cat); const place = R - st.idx + 1; return place <= 1 ? 'Revelar GANADOR' : `Revelar ${place}° lugar`; }
    case 'drawing': return 'A dibujar (arranca el tiempo)';
    case 'gallery': return 'Galería de dibujos';
    case 'guessing': return 'Adivinar autores';
    case 'guessReveal': return `Revelar autor del dibujo ${st.idx + 1}`;
    case 'guessScores': return 'Mejor camuflaje y detectives';
    case 'collab': return 'Pizarra abierta (arranca el tiempo)';
    case 'collabDone': return 'Mostrar la obra final';
    case 'memoriam': { const n = nomineesOf(cat)[st.idx]; return `En memoria de: ${n ? n.name : ''}`; }
    case 'slide': return 'Mostrar diapositiva';
    case 'countdown': return 'Mostrar la cuenta regresiva';
    case 'credits': return 'Pasar los créditos';
    case 'auctionBid': { const n = nomineesOf(cat)[st.idx]; return `Abrir ofertas: ${n ? n.name : ''}`; }
    case 'poolAim': return `Ronda ${st.idx}: a apuntar (arranca el tiempo)`;
    case 'poolShot': return `Ronda ${st.idx}: disparar`;
    case 'poolScores': return 'Resultados del billar';
    case 'shopDrop': return 'Soltar la tanda en la tienda';
    case 'ranking': return 'Mostrar el ranking de monedas';
    case 'kaiju': return 'Soltar la Batalla de Kaijus';
    case 'mg': return 'Arrancar el minijuego';
    case 'auctionReveal': { const n = nomineesOf(cat)[st.idx]; return `Revelar ganador: ${n ? n.name : ''}`; }
  }
  return st.phase;
}
function isFinalReveal(st) {
  const cat = getCat(st.cat); if (!cat || st.phase !== 'reveal') return false;
  return st.idx >= revealCount(cat);
}

async function computeResults(catId) {
  const cat = getCat(catId); if (!cat) return null;
  const dr = cat.type === 'draw' ? (await DB.get('drawings/' + catId)) : null;
  const cands = candidates(cat, dr);
  const votes = (await DB.get('votes/' + catId)) || {};
  const effects = (await DB.get('effects')) || {};
  const counts = Object.fromEntries(cands.map(c => [c.id, 0]));
  Object.entries(votes).forEach(([u, v]) => { if (v && v.pick && v.pick in counts) counts[v.pick] += voteWeight(effects[u], catId); });
  const ranking = cands.map(c => ({ id: c.id, name: c.name, votes: counts[c.id] })).sort((a, b) => b.votes - a.votes);
  const groups = [];
  ranking.forEach(r => { const g = groups[groups.length - 1]; if (g && g.votes === r.votes) g.ids.push(r.id); else groups.push({ votes: r.votes, ids: [r.id] }); });
  const res = { ranking, groups: groups.slice(0, 3), winners: groups.length ? groups[0].ids : [], total: Object.values(votes).filter(v => v && v.pick).length, at: DB.now(), kind: 'vote' };
  await DB.set('results/' + catId, res);
  return res;
}
async function computeGuessResults(catId) {
  const dr = (await DB.get('drawings/' + catId)) || {};
  const gs = (await DB.get('guesses/' + catId)) || {};
  const owners = Object.keys(dr);
  const correct = Object.fromEntries(owners.map(o => [o, 0]));
  Object.entries(gs).forEach(([g, m]) => Object.entries(m || {}).forEach(([o, ans]) => { if (o !== g && ans === o && o in correct) correct[o]++; }));
  const ranking = owners.map(o => ({ id: o, name: playerName(o), votes: correct[o] })).sort((a, b) => a.votes - b.votes);
  const min = ranking.length ? ranking[0].votes : 0;
  const winners = ranking.filter(r => r.votes === min).map(r => r.id);
  const res = { ranking, winners, groups: [{ votes: min, ids: winners }], total: Object.keys(gs).length, at: DB.now(), kind: 'guess' };
  await DB.set('results/' + catId, res);
  return res;
}
async function writeHallFor(catId) {
  const cat = getCat(catId); if (!cat) return;
  const res = await DB.get('results/' + catId); if (!res) return;
  const year = S.config.year || new Date().getFullYear();
  const cands = (cat.type === 'draw' || cat.type === 'guess') ? drawingsList(await DB.get('drawings/' + catId)) : nomineesOf(cat);
  const win = cands.filter(c => (res.winners || []).includes(c.id));
  await DB.set(`hall/${year}/${catId}`, {
    title: cat.title || 'Sin título', nominees: cands.map(c => c.name), winner: win.map(w => w.name).join(' y ') || 'Nadie',
    img: win.length === 1 ? (win[0].img || win[0].imgV || '') : '', order: cat.order || 0, live: true
  });
}
function oracleScores() {
  const sc = {};
  for (const [cid, res] of Object.entries(S.results || {})) {
    if (!res || res.kind === 'guess' || !S.cats[cid]) continue;
    for (const [u, v] of Object.entries((S.votes && S.votes[cid]) || {})) if (v && v.predict && (res.winners || []).includes(v.predict)) sc[u] = (sc[u] || 0) + 1;
  }
  return sc;
}
function detectiveScores(onlyCat) {
  const sc = {};
  for (const [cid, m] of Object.entries(S.guesses || {})) {
    if (onlyCat && cid !== onlyCat) continue;
    for (const [g, ans] of Object.entries(m || {})) for (const [o, a] of Object.entries(ans || {})) if (o !== g && a === o) sc[g] = (sc[g] || 0) + 1;
  }
  return sc;
}

/* ---------- Pollo Monedas ----------
   Balance = 100 + what the night pays out (quiniela, drawings, detectives) + ledger (auction payments, robberies, prizes). */
const START_COINS = 100;
const EFFECTS = {
  double: 'Voto doble en la próxima votación',
  shield: 'Escudo contra robos',
  triple: 'Voto triple (solo subasta)',
  steal: 'Robar 30 monedas',
  steal_p: 'Atraco del 25%',
  steal_p50: 'Gran atraco del 50%',
  vandal: 'Vandalizar un avatar',
  mystery: 'Caja misteriosa',
  patron: 'Mecenas del Salón de la Fama',
  hat: 'Sombrero para tu avatar',
  emoji: 'Emoji exclusivo',
  gift: 'Regalo físico (se entrega en persona)',
  custom: 'Premio libre'
};
const HATS = ['🎩', '👑', 'svg:cowboy', '🎓', '🧢', 'svg:party', '👒', '⛑️'];
const HAT_SVG = {
  cowboy: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><path d="M2 34 Q12 54 50 54 Q88 54 98 34 Q84 46 50 46 Q16 46 2 34Z" fill="#7a4a22"/><path d="M27 44 C25 24 32 8 41 11 C45 12 47 17 50 17 C53 17 55 12 59 11 C68 8 75 24 73 44 Q50 50 27 44Z" fill="#a8702f"/><path d="M27.4 37 Q50 43 72.6 37 L73 44 Q50 50 27 44Z" fill="#4a2c12"/><path d="M38 16 C42 14 44 20 50 21" stroke="#c98d4a" stroke-width="2" fill="none"/></svg>',
  party: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 80"><path d="M30 8 L55 74 Q30 82 5 74Z" fill="#ff5fa2"/><path d="M22 30 L40 30 M16 48 L46 48 M11 64 L50 64" stroke="#f5c518" stroke-width="6" stroke-linecap="round"/><circle cx="30" cy="8" r="7" fill="#4cc9f0"/></svg>'
};
const HAT_NAMES = { 'svg:cowboy': 'sombrero vaquero', 'svg:party': 'gorrito de fiesta' };
// earlier versions offered face emojis as hats; show them as the matching drawing
function normHat(h) { return h === '🤠' ? 'svg:cowboy' : h === '🎉' ? 'svg:party' : h; }
function hatURL(h) { const k = h.slice(4); return 'data:image/svg+xml;utf8,' + encodeURIComponent(HAT_SVG[k] || ''); }
// Hats stack like a tower: each one sits on top of the previous, tilting a little left and right
function hatsOf(uid) {
  const ef = (S.effects && S.effects[uid]) || {};
  const list = ef.hat ? [ef.hat] : [];
  Object.entries(ef.hats || {}).sort((a, b) => ((a[1] && a[1].t) || 0) - ((b[1] && b[1].t) || 0) || (a[0] < b[0] ? -1 : 1)).forEach(([, v]) => { if (v && v.h) list.push(v.h); });
  return list.slice(0, 30);
}
function hatHTML(h, px, i = 0) {
  h = normHat(h);
  const lift = i ? `top:${-Math.round(i * px * 0.46)}px;` : '';
  const tilt = i ? `--tilt:${i % 2 ? 9 : -14}deg;` : '';
  if (h.startsWith('svg:')) return `<img class="hat hat-img" src="${hatURL(h)}" style="${lift}${tilt}width:${Math.round(px * (h === 'svg:party' ? 0.62 : 1.15))}px" alt="">`;
  return `<span class="hat" style="${lift}${tilt}font-size:${px}px">${esc(h)}</span>`;
}
const HAT_IMGS = {};
function hatImg(h) { if (!HAT_IMGS[h]) { HAT_IMGS[h] = new Image(); HAT_IMGS[h].src = hatURL(h); } return HAT_IMGS[h]; }
/* Emojis: the exclusive ones (bought in the shop) and everyone's reactions, both editable in Ajustes,
   each one with an optional sound that plays on the stage when it flies */
const EMOJI_SOUNDS = { '': 'Sin sonido', quack: 'Cuac (pato)', honk: 'Graznido (ganso)', cluck: 'Cacareo (gallina)', ribbit: 'Croac (rana)', roar: 'Rugido', toot: 'Trompeta', boing: 'Boing', pop: 'Pop', alien: 'Ovni', spooky: 'Fantasma', fart: 'Pedorreta', moo: 'Muu (vaca)', meow: 'Miau (gato)', bark: 'Guau (perro)' };
const DEFAULT_EXCLUSIVE = [['🍗', 'cluck'], ['🦄', 'boing'], ['💀', 'spooky'], ['🥚', 'pop'], ['🌮', ''], ['🦖', 'roar'], ['👽', 'alien'], ['🍍', ''], ['🎺', 'toot'], ['🐸', 'ribbit'], ['🦆', 'quack'], ['🧀', ''], ['🪿', 'honk'], ['🫠', ''], ['🗿', ''], ['🦩', '']].map(([e, s]) => ({ e, s }));
const DEFAULT_REACTIONS = [['😂', ''], ['👏', ''], ['🔥', ''], ['😮', ''], ['😭', ''], ['❤️', ''], ['🐔', 'cluck'], ['🤡', 'boing']].map(([e, s]) => ({ e, s }));
function emojiSet(kind) { const v = S.config && S.config.emojiSet && S.config.emojiSet[kind]; const list = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : null; return (list && list.length ? list : kind === 'reactions' ? DEFAULT_REACTIONS : DEFAULT_EXCLUSIVE).filter(x => x && x.e); }
function exclusiveEmojis() { return emojiSet('exclusive').map(x => x.e); }
function reactionEmojis() { return emojiSet('reactions').map(x => x.e); }
function emojiSoundOf(e, exclusive) { const L = exclusive ? [...emojiSet('exclusive'), ...emojiSet('reactions')] : [...emojiSet('reactions'), ...emojiSet('exclusive')]; const f = L.find(x => x.e === e); return f ? f.s || '' : ''; }
function firstEmoji(t) { t = String(t || '').trim(); if (!t) return ''; try { return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)][0].segment; } catch { return [...t][0]; } }
function takenEmojis() { return Object.values(S.effects || {}).map(e => e && e.emoji).filter(Boolean); }
// A rubber chicken drawn on the fly: it replaces the profile picture of whoever gets it
let RUBBER_URL = null;
function rubberChickenURL() {
  if (RUBBER_URL) return RUBBER_URL;
  const c = document.createElement('canvas'); c.width = c.height = 200; const x = c.getContext('2d');
  x.fillStyle = '#ffd21f'; x.strokeStyle = '#c99a00'; x.lineWidth = 4;
  x.beginPath(); x.ellipse(118, 140, 62, 40, -0.15, 0, Math.PI * 2); x.fill(); x.stroke();
  x.beginPath(); x.moveTo(70, 128); x.quadraticCurveTo(52, 90, 62, 62); x.lineTo(84, 64); x.quadraticCurveTo(80, 96, 96, 120); x.closePath(); x.fill(); x.stroke();
  x.beginPath(); x.arc(70, 54, 26, 0, Math.PI * 2); x.fill(); x.stroke();
  x.fillStyle = '#e63946'; [[56, 26, 9], [70, 22, 10], [84, 28, 9]].forEach(([a, b, r]) => { x.beginPath(); x.arc(a, b, r, 0, Math.PI * 2); x.fill(); });
  x.beginPath(); x.ellipse(60, 84, 6, 11, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#ff8c1a'; x.beginPath(); x.moveTo(44, 52); x.lineTo(16, 44); x.lineTo(44, 62); x.closePath(); x.fill();
  x.beginPath(); x.moveTo(44, 62); x.lineTo(20, 72); x.lineTo(46, 66); x.closePath(); x.fill();
  x.fillStyle = '#fff'; x.beginPath(); x.arc(66, 48, 8, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#120c1e'; x.beginPath(); x.arc(64, 48, 4, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#c99a00'; x.lineWidth = 3; x.beginPath(); x.moveTo(150, 128); x.lineTo(176, 112); x.moveTo(152, 140); x.lineTo(182, 136); x.stroke();
  RUBBER_URL = c.toDataURL('image/png');
  return RUBBER_URL;
}
let RUBBER_IMG = null;
function rubberChickenImg() { if (!RUBBER_IMG) { RUBBER_IMG = new Image(); RUBBER_IMG.src = rubberChickenURL(); } return RUBBER_IMG; }
function coinBalances() {
  const bal = {};
  const add = (u, n) => { bal[u] = (bal[u] ?? START_COINS) + n; };
  Object.keys(S.players || {}).forEach(u => add(u, 0));
  Object.entries(oracleScores()).forEach(([u, n]) => add(u, n * oracleCoins()));
  Object.entries(detectiveScores()).forEach(([u, n]) => add(u, n * 10));
  for (const [cid, res] of Object.entries(S.results || {})) {
    const c = S.cats && S.cats[cid]; if (!c || !res) continue;
    if ((c.type === 'draw' && res.kind === 'vote') || (c.type === 'guess' && res.kind === 'guess')) (res.winners || []).forEach(u => add(u, 30));
    if (res.kind !== 'guess') placeVoters({ ...c, id: cid }, res).forEach(p => add(p.u, p.coins));
  }
  Object.values(S.ledger || {}).forEach(l => { if (l && l.u) add(l.u, l.amt || 0); });
  return bal;
}
// coins paid for each correct quiniela pick (editable in Ajustes)
function oracleCoins() { const v = Number(S.config && S.config.oracleCoins); return Number.isFinite(v) && S.config.oracleCoins !== '' && S.config.oracleCoins != null ? Math.max(0, Math.round(v)) : 20; }
// voting for an option on the podium pays, based on the quiniela prize: 1st place double, 2nd the same, 3rd half
// (once per category, whatever the vote weight; tied options share the place)
const PLACE_MULT = [2, 1, 0.5];
function winCoins() { return oracleCoins() * 2; }
function placeCoins(i) { return Math.round(oracleCoins() * (PLACE_MULT[i] || 0)); }
function placeVoters(c, res) {
  if (!c || !res || !['classic', 'draw'].includes(c.type)) return [];
  const groups = (res.groups && res.groups.length ? res.groups : [{ votes: 1, ids: res.winners || [] }]).slice(0, 3), out = [];
  for (const [u, v] of Object.entries((S.votes && S.votes[c.id]) || {})) {
    if (!v || !v.pick) continue;
    const i = groups.findIndex(g => g && g.votes > 0 && (g.ids || []).includes(v.pick));
    if (i >= 0 && placeCoins(i)) out.push({ u, place: i + 1, coins: placeCoins(i) });
  }
  return out;
}
function winVoters(c, res, ids) {
  if (!c || !res || !['classic', 'draw'].includes(c.type)) return [];
  const w = ids || res.winners || [];
  return Object.entries((S.votes && S.votes[c.id]) || {}).filter(([, v]) => v && v.pick && w.includes(v.pick)).map(([u]) => u);
}
function coinsOf(u) { const b = coinBalances(); return b[u] ?? START_COINS; }
// the coins' name and the letter on them can be changed per event in Ajustes
function COIN() { return String((S.config && S.config.coinName) || '').trim() || 'Pollo Monedas'; }
function COIN_SYM() { return String((S.config && S.config.coinSymbol) || '').trim().slice(0, 2) || COIN().charAt(0).toUpperCase(); }
function coinHTML(n, size = 'm') { const y = COIN_SYM(); return `<span class="coin coin-${size}"><i${y.length > 1 ? ' class="two"' : ''}>${esc(y)}</i>${n}</span>`; }
function voteWeight(ef, catId) { if (!ef) return 1; return Math.max(1, ef.double === catId ? 2 : 1, ef.mult && ef.mult.cat === catId ? ef.mult.x || 1 : 1); }
// an activated double or triple vote that still has not been counted
function activeMult(u) {
  const ef = (S.effects && S.effects[u]) || {}, done = c => S.results && S.results[c];
  if (ef.mult && ef.mult.cat && getCat(ef.mult.cat) && !done(ef.mult.cat)) return ef.mult;
  if (ef.double && getCat(ef.double) && !done(ef.double)) return { x: 2, cat: ef.double };
  return null;
}
function multText(m) { const open = curCat(); return `Voto ${m.x === 3 ? 'triple' : 'doble'} activo ${open && open.id === m.cat ? 'en esta votación' : 'para la próxima votación'}`; }
function nextVoteCatAfter(catId) {
  const list = catsSorted(); const i = list.findIndex(c => c.id === catId);
  const n = list.slice(i + 1).find(c => c.type === 'classic' || c.type === 'draw');
  return n ? n.id : null;
}
function announce(txt) { return DB.set('announce', { txt, t: DB.now() }); }
async function resolveAuction(catId, idx) {
  const cat = getCat(catId); const it = nomineesOf(cat)[idx]; if (!it) return;
  if (await DB.get(`auction/${catId}/${it.id}`)) return;
  const raw = (await DB.get(`bids/${catId}/${it.id}`)) || {};
  const bal = coinBalances();
  const bids = Object.entries(raw).map(([u, b]) => ({ u, a: Math.max(0, Math.floor((b && b.a) || 0)), t: (b && b.t) || 0 })).filter(b => b.a > 0)
    .sort((x, y) => y.a - x.a || x.t - y.t);
  const win = bids.find(b => b.a <= (bal[b.u] ?? START_COINS));
  const res = { bids: bids.slice().reverse(), winner: win ? win.u : null, amt: win ? win.a : 0, effect: it.effect || 'custom', item: it.name || '', note: '', at: DB.now() };
  const o = {};
  if (win) {
    o['ledger/' + newId()] = { u: win.u, amt: -win.a, why: 'Subasta: ' + (it.name || ''), t: DB.now() };
    let eff = res.effect;
    if (eff === 'mystery') { o[`effects/${win.u}/inv/${newId()}`] = { k: 'mystery', paid: win.a, t: DB.now() }; res.note = 'Se la guarda cerrada en su inventario. La abre cuando quiera.'; eff = null; }
    const toInv = { double: ['double', 'Voto doble guardado en su inventario. Lo activa cuando quiera.'], triple: ['triple', 'Voto triple guardado en su inventario. Lo activa cuando quiera.'], shield: ['shield', `Escudo con ${SHOP.shield.ch} cargas en su inventario.`], steal: ['steal_a', 'Robo de 30 monedas guardado en su inventario.'], steal_p: ['steal_p', 'Atraco del 25% guardado en su inventario.'], steal_p50: ['steal_p50', 'Gran atraco del 50% guardado en su inventario.'], vandal: ['vandal', 'Vandalismo guardado en su inventario. Lo usa cuando quiera.'] };
    if (toInv[eff]) { const [k, note] = toInv[eff]; o[`effects/${win.u}/inv/${newId()}`] = { k, ...(k === 'shield' ? { ch: SHOP.shield.ch } : {}), t: DB.now() }; res.note = note; }
    if (eff === 'hat') { o[`effects/${win.u}/pending/hat`] = { type: 'hat' }; res.note = 'Ahora elige su sombrero.'; }
    if (eff === 'emoji') { o[`effects/${win.u}/pending/emoji`] = { type: 'emoji' }; res.note = 'Ahora elige su emoji exclusivo.'; }
    if (eff === 'patron') { o[`hall/${S.config.year || new Date().getFullYear()}/patron`] = { title: 'Mecenas de los Pollo Awards', nominees: [], winner: playerName(win.u), img: '', order: 99999 }; res.note = 'Su nombre queda para siempre en el Salón de la Fama.'; }
    if (eff === 'custom') res.note = it.comment || '';
    if (eff === 'gift') { o['giftlog/' + newId()] = { u: win.u, name: it.name || 'Regalo', img: it.img || '', src: 'subasta', t: DB.now() }; res.note = 'Es un regalo de verdad: se lo entregan en persona.'; }
  }
  o[`auction/${catId}/${it.id}`] = res;
  await DB.update('', o);
}
async function doSteal(target) {
  const me = DB.uid;
  await DB.remove(`effects/${me}/pending/steal`);
  const sh = await tryShield(target);
  if (sh) { await logItem({ u: me, k: 'steal_m', a: 'block', to: target }); await announce(`${playerName(me)} intentó robarle a ${playerName(target)}, pero rebotó en su escudo${sh.left == null ? '' : sh.left ? ` (le quedan ${sh.left})` : ' (se rompió)'}`); return 0; }
  const amt = Math.min(30, Math.max(0, coinsOf(target)));
  const t = DB.now();
  await DB.update('ledger', { [newId() + 'a']: { u: target, amt: -amt, why: 'Le robó ' + playerName(me), t }, [newId() + 'b']: { u: me, amt, why: 'Le robó a ' + playerName(target), t } });
  await announce(`${playerName(me)} le robó ${amt} monedas a ${playerName(target)}`);
  return amt;
}

/* ---------- Tienda, inventario y robos ----------
   The shop is open all night. The host drops "tandas" (restocks) from the show flow; stock and prices scale with
   how many of each item are already in play and how rich the room is. Slot items live in a 2 slot inventory. */
const INV_SLOTS = 2;
const SHOP = {
  shield: { name: 'Escudo', desc: 'Bloquea 3 robos o sabotajes. Cuando bloquea, el atacante pierde lo que pagó.', base: 50, per: 0.3, slot: true, ch: 3 },
  steal_s: { name: 'Carterista', desc: 'Roba el 10% de las monedas de quien elijas.', base: 20, per: 0.45, slot: true, pct: 10 },
  steal_m: { name: 'Asalto', desc: 'Roba el 20% de las monedas de quien elijas.', base: 45, per: 0.3, slot: true, pct: 20 },
  gsteal: { name: 'Robo de regalo', desc: 'Le quitás a alguien un regalo de verdad que todavía no le entregaron. El escudo lo protege.', base: 70, per: 0.3, slot: true },
  gswap: { name: 'Regalo cruzado', desc: 'Elegís el regalo de alguien y a quién se lo das (no a vos). Puro caos. El escudo lo protege.', base: 35, per: 0.3, slot: true },
  double: { name: 'Voto doble', desc: 'Guardalo y activalo cuando quieras: tu voto vale doble en la votación abierta o en la próxima.', base: 35, per: 0.25, slot: true },
  hat: { name: 'Sombrero', desc: 'Se apila encima de tu torre de sombreros. Se puede comprar varias veces.', base: 15, per: 1, keep: true },
  emoji: { name: 'Emoji exclusivo', desc: 'Un emoji de reacción que nadie más puede usar.', base: 40, per: 0.12 },
  sab_hat: { name: 'Sombrero ridículo', desc: 'Le ponés a alguien un sombrero ridículo encima de su torre. No se lo puede quitar.', base: 15, per: 0.6, sab: true },
  sab_flip: { name: 'De cabeza', desc: 'Le volteás el avatar a alguien durante 8 minutos.', base: 20, per: 0.4, sab: true },
  kaiju: { name: 'Colecta: Batalla de Kaijus', desc: 'Pozo entre todos. Cuando se llena, los dos más ricos pelean con kaijus y sueltan monedas.', base: 0, per: 1, pool: true },
  gvandal: { name: 'Vandalismo grupal', desc: 'Elegís a alguien y durante 30 segundos todos le dibujan encima del avatar desde sus teléfonos. Le queda así por 3 votaciones.', base: 60, per: 0.3, slot: true },
  sab_nick: { name: 'Apodo', desc: 'Le cambiás el nombre a alguien durante 8 minutos. Sale así en todas partes.', base: 25, per: 0.3, sab: true },
  // only won in auctions: they go to the inventory like the rest and are used whenever the owner wants (the mystery box is sold too)
  triple: { name: 'Voto triple', desc: 'Activalo cuando quieras: tu voto vale triple en la votación abierta o en la próxima.', slot: true, auction: true },
  steal_p: { name: 'Atraco', desc: 'Roba el 25% de las monedas de quien elijas. Nadie sabe cuánto se llevó.', slot: true, pct: 25, auction: true },
  steal_p50: { name: 'Gran atraco', desc: 'Roba el 50% de las monedas de quien elijas. Nadie sabe cuánto se llevó.', slot: true, pct: 50, auction: true },
  steal_a: { name: 'Robo', desc: 'Roba 30 monedas a quien elijas.', slot: true, amt: 30, auction: true },
  vandal: { name: 'Vandalismo', desc: 'Le dibujás encima del avatar a quien elijas. Se va borrando solo.', slot: true, auction: true },
  mystery: { name: 'Caja misteriosa', desc: 'Ábrela cuando quieras. Nadie sabe qué hay adentro, pero a veces trae un regalo de verdad.', base: 50, per: 0.3, slot: true }
};
// what the shop can sell (auction exclusives never show up there)
const SHOP_SALE = Object.keys(SHOP).filter(k => !SHOP[k].auction);
const GIFT_ITEMS = ['gsteal', 'gswap'];
const SILLY_HATS = ['🪣', '🍉', '🐔', '🍝', '🧻', '🥫', '🪴', '🦆'];
const SAB_MS = 8 * 60 * 1000;
const SHOP_ICON = { shield: 'ESC', steal_s: '10%', steal_m: '20%', steal_p: '25%', double: 'x2', hat: 'SOM', emoji: 'EMO', sab_hat: 'RID', sab_flip: 'INV', sab_nick: 'APO', kaiju: 'KJ', gsteal: 'R🎁', gswap: '🔀', gvandal: 'VG', triple: 'x3', steal_p50: '50%', steal_a: 'R30', vandal: 'VAN', mystery: '?' };
const isSteal = k => String(k).startsWith('steal');
function invOf(uid) { const inv = (S.effects && S.effects[uid] && S.effects[uid].inv) || {}; return Object.entries(inv).filter(([, v]) => v && v.k).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.t || 0) - (b.t || 0)); }
function inPlay(k) {
  if (k === 'hat') return Object.keys(S.players || {}).reduce((n, u) => n + hatsOf(u).length, 0);
  if (k === 'emoji') return takenEmojis().length;
  if (k === 'sab_flip') return Object.keys(S.players || {}).filter(isFlipped).length;
  if (k === 'sab_nick') return Object.keys(S.players || {}).filter(u => playerName(u) !== realName(u)).length;
  if (k === 'sab_hat') return Object.values(S.itemlog || {}).filter(l => l && l.k === 'sab_hat' && l.a === 'use').length;
  return Object.keys(S.effects || {}).reduce((n, u) => n + invOf(u).filter(i => i.k === k).length, 0);
}
function roomSize() { return Math.max(1, Object.keys(S.players || {}).length); }
function wealthFactor() { const v = Object.values(coinBalances()); if (!v.length) return 1; return Math.min(3, Math.max(1, v.reduce((a, b) => a + b, 0) / v.length / START_COINS)); }
function shopPrice(k) {
  if (k === 'kaiju') return typeof Kaiju !== 'undefined' ? Kaiju.goal() : 60;
  const it = SHOP[k], sold = (S.shop && S.shop.sold && S.shop.sold[k]) || 0;
  const raw = it.base * wealthFactor() * (1 + 0.6 * inPlay(k) / roomSize()) * (1 + 0.05 * sold);
  return Math.max(5, Math.round(raw / 5) * 5);
}
function tandaStock(k) {
  const it = SHOP[k], want = Math.max(1, Math.round(roomSize() * it.per));
  return it.keep ? want : Math.max(1, want - Math.floor(inPlay(k) / 2));
}
function shopStock(k) { return (S.shop && S.shop.items && S.shop.items[k] && S.shop.items[k].stock) || 0; }
function logItem(e) { return DB.set('itemlog/' + newId(), { ...e, t: DB.now() }); }
async function dropTanda(cat) {
  if (S.shop && S.shop.cat === cat.id) return; // already dropped for this step
  const pick = cat.items && Object.keys(cat.items).filter(k => cat.items[k] && SHOP_SALE.includes(k)).length ? Object.keys(cat.items).filter(k => cat.items[k] && SHOP_SALE.includes(k)) : SHOP_SALE;
  const o = { cat: cat.id, t: DB.now(), tanda: ((S.shop && S.shop.tanda) || 0) + 1, list: pick };
  pick.forEach(k => { const add = tandaStock(k); o[`items/${k}/stock`] = shopStock(k) + add; o[`items/${k}/last`] = add; });
  await DB.update('shop', o);
}
// a tanda whenever the host wants, from the Show tab: same restock math as the slides, with the items the host ticks
async function manualTanda(pick) {
  if (!pick.length) return toast('Elige al menos un objeto');
  // items from earlier tandas that still have stock stay on sale next to the new ones
  const keep = ((S.shop && S.shop.list) || []).filter(k => !pick.includes(k) && shopStock(k) > 0);
  const o = { cat: 'manual-' + newId(), t: DB.now(), tanda: ((S.shop && S.shop.tanda) || 0) + 1, list: [...pick, ...keep] };
  pick.forEach(k => { const add = tandaStock(k); o[`items/${k}/stock`] = shopStock(k) + add; o[`items/${k}/last`] = add; });
  await DB.update('shop', o);
  await announce(`Llegó la tanda ${o.tanda} a la tienda`);
  toast(`Tanda ${o.tanda} soltada`);
}
function manualTandaModal() {
  const hasGifts = typeof giftList === 'function' && giftList().length > 0;
  const keys = SHOP_SALE.filter(k => !GIFT_ITEMS.includes(k) || hasGifts);
  let saved = null; try { saved = JSON.parse(localStorage.getItem('pollo_tanda_pick') || 'null'); } catch {}
  const on = k => saved ? saved.includes(k) : true;
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" style="max-width:560px"><div class="display" style="color:var(--gold);font-size:22px">Nueva tanda en la tienda</div>
    <p class="muted" style="font-size:13.5px">Se suma stock a lo que marques, igual que en las diapositivas de tienda: la cantidad y el precio se calculan solos según cuánta gente hay y cuánto ya está en juego.</p>
    <div class="tanda-pick">${keys.map(k => `<label class="tanda-it"><input type="checkbox" value="${k}" ${on(k) ? 'checked' : ''}><span class="grow">${esc(SHOP[k].name)}</span><span class="muted">+${tandaStock(k)} unid.</span>${k === 'kaiju' ? '<span class="muted">pozo</span>' : coinHTML(shopPrice(k), 's')}<span class="muted" style="min-width:64px;text-align:right">quedan ${shopStock(k)}</span></label>`).join('')}</div>
    <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap"><button class="mini-btn" id="tdAll">Marcar todo</button><button class="mini-btn" id="tdNone">Desmarcar todo</button><span class="grow"></span><button class="btn small" id="tdX">Cancelar</button><button class="btn small gold" id="tdGo">Soltar tanda</button></div></div>`;
  document.body.appendChild(bg);
  const boxes = () => [...bg.querySelectorAll('.tanda-pick input')];
  bg.onclick = e => { if (e.target === bg) bg.remove(); };
  $('#tdX', bg).onclick = () => bg.remove();
  $('#tdAll', bg).onclick = () => boxes().forEach(b => b.checked = true);
  $('#tdNone', bg).onclick = () => boxes().forEach(b => b.checked = false);
  $('#tdGo', bg).onclick = async () => { const pick = boxes().filter(b => b.checked).map(b => b.value); try { localStorage.setItem('pollo_tanda_pick', JSON.stringify(pick)); } catch {} if (!pick.length) return toast('Elige al menos un objeto'); bg.remove(); await manualTanda(pick); };
}
// returns null when there is no shield, otherwise { left } (null left = the old unlimited auction shield)
async function tryShield(target) {
  const ef = (S.effects && S.effects[target]) || {};
  if (ef.shield) return { left: null };
  const sh = invOf(target).find(i => i.k === 'shield'); if (!sh) return null;
  const left = Math.max(0, (sh.ch || 1) - 1);
  await DB.set(`effects/${target}/inv/${sh.id}`, left ? { ...sh, id: null, ch: left } : null);
  return { left };
}
async function buyItem(k, choice) {
  const it = SHOP[k], me = DB.uid;
  if (it.slot && invOf(me).length >= INV_SLOTS) return toast('Tu inventario está lleno. Usá o tirá algo primero.', 3500);
  if (k === 'emoji' && (!choice || takenEmojis().includes(choice))) return toast('Ese emoji ya tiene dueño. Elegí otro.');
  if (k === 'hat' && !choice) return toast('Elegí un sombrero');
  if (it.sab && (!choice || !choice.to)) return toast('Elegí a quién');
  if (k === 'sab_nick' && !(choice.txt || '').trim()) return toast('Escribí el apodo');
  const price = shopPrice(k);
  if (coinsOf(me) < price) return toast(`No te alcanza: cuesta ${price} y tenés ${coinsOf(me)}.`, 3500);
  const r = await DB.txn(`shop/items/${k}/stock`, n => (n || 0) > 0 ? n - 1 : undefined);
  if (!r || !r.committed) return toast('Se agotó. Esperá la próxima tanda.', 3500);
  const t = DB.now(), o = {};
  o['ledger/' + newId()] = { u: me, amt: -price, why: 'Tienda: ' + it.name, t };
  if (it.slot) o[`effects/${me}/inv/${newId()}`] = { k, t, ...(it.ch ? { ch: it.ch } : {}), ...(k === 'mystery' ? { paid: price } : {}) };
  if (k === 'hat') o[`effects/${me}/hats/${newId()}`] = { h: choice, t };
  if (k === 'emoji') o[`effects/${me}/emoji`] = choice;
  o['itemlog/' + newId()] = { u: me, k, a: 'buy', p: price, t };
  await DB.update('', o);
  if (it.sab) { DB.txn(`shop/sold/${k}`, n => (n || 0) + 1); return sabotage(k, choice); }
  DB.txn(`shop/sold/${k}`, n => (n || 0) + 1);
  if (k === 'hat') announce(`${playerName(me)} ya lleva ${hatsOf(me).length + 1} sombreros en la cabeza`);
  else if (k !== 'emoji') announce(`Alguien compró un ${it.name}`);
  toast(`Compraste ${it.name} por ${price}`, 2500);
}
async function sabotage(k, c) {
  const me = DB.uid, to = c.to, it = SHOP[k];
  const sh = await tryShield(to);
  if (sh) { await logItem({ u: me, k, a: 'block', to }); return announce(`${playerName(me)} intentó un ${it.name} contra ${playerName(to)}, pero rebotó en su escudo${sh.left == null ? '' : sh.left ? ` (le quedan ${sh.left})` : ' (se rompió)'}`); }
  const victim = playerName(to), t = DB.now(), o = { ['itemlog/' + newId()]: { u: me, k, a: 'use', to, t } };
  if (k === 'sab_hat') o[`effects/${to}/hats/${newId()}`] = { h: c.h || SILLY_HATS[Math.floor(Math.random() * SILLY_HATS.length)], t, by: me };
  if (k === 'sab_flip') o[`effects/${to}/flip`] = { until: t + SAB_MS, by: me };
  if (k === 'sab_nick') { const txt = c.txt.trim().slice(0, 22); o[`effects/${to}/nick`] = { txt, until: t + SAB_MS, by: me }; o['itemlog/' + newId() + 'n'] = { u: me, k, a: 'nick', to, txt, t }; }
  await DB.update('', o);
  announce(k === 'sab_hat' ? `${playerName(me)} le puso un sombrero ridículo a ${victim}` : k === 'sab_flip' ? `${playerName(me)} puso de cabeza a ${victim}` : `Desde ahora ${victim} se llama "${c.txt.trim().slice(0, 22)}"`);
}
async function dropItem(slotId) {
  const it = invOf(DB.uid).find(i => i.id === slotId); if (!it) return;
  await DB.remove(`effects/${DB.uid}/inv/${slotId}`); await logItem({ u: DB.uid, k: it.k, a: 'drop' });
}
async function useDouble(slotId) {
  const it = invOf(DB.uid).find(i => i.id === slotId); if (!it) return;
  if (activeMult(DB.uid)) return toast('Ya tenés un voto doble o triple activo. No se combinan.', 3500);
  const st = S.stage || {}, cat = curCat(), x = it.k === 'triple' ? 3 : 2;
  const open = cat && (cat.type === 'classic' || cat.type === 'draw') && !(S.results && S.results[cat.id]) ? cat.id : null;
  const target = open || nextVoteCatAfter(st.cat || (catsSorted()[0] || {}).id) || ((catsSorted().find(c => (c.type === 'classic' || c.type === 'draw') && !(S.results && S.results[c.id])) || {}).id);
  if (!target) return toast('Ya no quedan votaciones');
  await DB.update(`effects/${DB.uid}`, { mult: { x, cat: target, t: DB.now() }, [`inv/${slotId}`]: null });
  await logItem({ u: DB.uid, k: it.k, a: 'use', cat: target });
  // the next category is never named, so nobody learns what comes next
  toast(`Tu voto vale ${x === 3 ? 'triple' : 'doble'} ${open ? 'en esta votación' : 'en la próxima votación'}`, 3500);
}
async function useVandal(slotId) {
  const it = invOf(DB.uid).find(i => i.id === slotId); if (!it) return;
  await DB.update(`effects/${DB.uid}`, { [`inv/${slotId}`]: null, 'pending/vandal': { type: 'vandal', item: 'Vandalismo' } });
  toast('Elegí a quién le dibujás encima, arriba de todo');
}
async function useGVandal(slotId) {
  const it = invOf(DB.uid).find(i => i.id === slotId); if (!it) return;
  if (gvanActive()) return toast('Ya hay un vandalismo grupal en curso. Esperá a que termine.');
  await DB.update(`effects/${DB.uid}`, { [`inv/${slotId}`]: null, 'pending/gvandal': { type: 'gvandal', item: 'Vandalismo grupal' } });
  toast('Elegí a quién le van a dibujar todos, arriba de todo');
}
function gvanActive() { const g = S.gvandal; return g && g.id && DB.now() < g.end ? g : null; }
async function startGVandal(t) {
  const now = DB.now(), g = { id: newId(), t, by: DB.uid, t0: now, end: now + GVAN_MS, until: votesDone() + GVAN_VOTES };
  const r = await DB.txn('gvandal', cur => cur && cur.id && DB.now() < cur.end ? undefined : g);
  if (!r || !r.committed) return toast('Ya hay un vandalismo grupal en curso. Probá cuando termine.');
  await DB.remove(`effects/${DB.uid}/pending/gvandal`);
  await logItem({ u: DB.uid, k: 'gvandal', a: 'use', to: t });
  await announce(`Vandalismo grupal: todos a dibujarle encima a ${playerName(t)}. Tienen 30 segundos`);
}
/* Everyone except the victim gets a pad over the victim's avatar for 30 s. Each phone uploads its own layer
   every couple of seconds, so the drawing shows up live on the big screen, and once more when time is up. */
let gvanKey = null;
function renderGVanCard() {
  let box = $('#pgvan'); if (!box) { const pp = $('#ppending'); if (!pp) return; box = document.createElement('div'); box.id = 'pgvan'; pp.parentNode.insertBefore(box, pp); }
  const g = gvanActive(), me = DB.uid, k = g ? g.id + (g.t === me ? 'v' : 'd') : '';
  if (k === gvanKey) return;
  if (box._pad) { gvanSave(box, true); clearInterval(box._iv); box._pad.destroy(); box._pad = null; }
  gvanKey = k;
  if (!g) { box.innerHTML = ''; return; }
  if (g.t === me) { box.innerHTML = `<div class="card pend gvan"><div class="p-title">Te están vandalizando</div><div class="p-sub">${esc(playerName(g.by))} pagó para que todos te dibujen encima. Quedan <b data-gvcd>30</b> s. Te va a quedar así por ${GVAN_VOTES} votaciones.</div></div>`; return; }
  box.innerHTML = `<div class="card pend gvan"><div class="p-title">Vandalismo grupal a ${esc(playerName(g.t))}</div><div class="p-sub">Dibujale encima lo que quieras. Quedan <b data-gvcd>30</b> s. Le queda por ${GVAN_VOTES} votaciones.</div>
    <div class="pad-wrap" style="width:240px;margin:12px auto 0"><canvas style="aspect-ratio:1"></canvas></div><div id="gvTb"></div></div>`;
  const pad = new Pad($('canvas', box), { size: 12, color: '#e63946' }); box._pad = pad; box._g = g; box._sent = '';
  $('#gvTb', box).appendChild(padToolbar(pad, { clearLabel: 'Borrar' }));
  let av = S.players[g.t] && S.players[g.t].avatar;
  if (!av) { const c = document.createElement('canvas'); c.width = c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 200, 200); x.fillStyle = uidColor(g.t); x.beginPath(); x.arc(100, 100, 96, 0, Math.PI * 2); x.fill(); x.fillStyle = '#120c1e'; x.font = `800 80px ${FB()}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(initials(playerName(g.t)), 100, 106); av = c.toDataURL('image/png'); }
  const img = new Image(); img.onload = () => { pad.bgImg = img; pad.render(); }; img.src = av;
  // clearing wipes only my strokes, the victim's face stays underneath
  const clr = pad.clear.bind(pad); pad.clear = () => { clr(); pad.bgImg = img; pad.render(); };
  box._iv = setInterval(() => gvanSave(box), 2500);
}
function gvanSave(box, final) {
  const pad = box._pad, g = box._g; if (!pad || !g || !pad.local.length) return;
  const sig = pad.local.length + ':' + pad.local.reduce((n, s) => n + s.p.length, 0);
  if (sig === box._sent) return; box._sent = sig;
  const bg = pad.bgImg, fill = pad.o.bg; pad.bgImg = null; pad.o.bg = null;
  const layer = pad.toDataURL(200, 200, 'image/png'); pad.bgImg = bg; pad.o.bg = fill;
  DB.set(`players/${g.t}/vandal/${g.id}_${DB.uid}`, { img: layer, by: DB.uid, t: g.t0, until: g.until, g: g.id }).catch(() => {});
  if (final) toast('Tu vandalismo quedó guardado');
}
// the big screen shows the victim huge while everybody draws on them
let gvanStageKey = null;
function renderGVanStage() {
  const el = $('#gvanLayer'); if (!el) return;
  const g = gvanActive();
  const v = g && S.players && S.players[g.t] && S.players[g.t].vandal, k = g ? g.id + ':' + (v ? Object.values(v).map(x => (x.img || '').length).join(',') : '') + ':' + ((S.players[g.t] || {}).avatar || '').length : '';
  if (k === gvanStageKey) return; gvanStageKey = k;
  el.innerHTML = g ? `<div class="gvan-stage"><div class="gvan-t">Vandalismo grupal</div><div class="gvan-av">${avatarHTML(g.t, 340)}</div><div class="gvan-n">${esc(playerName(g.t))}</div><div class="gvan-sub">¡Dibújenle encima desde sus teléfonos! Quedan <b data-gvcd>30</b> s</div></div>` : '';
}
setInterval(() => {
  const g = S.gvandal; if (!g || !g.end) return;
  const left = Math.max(0, Math.ceil((g.end - DB.now()) / 1000));
  $$('[data-gvcd]').forEach(e => { if (e.textContent !== String(left)) e.textContent = left; });
  if ((left === 0) !== !!renderGVanCard._ended) { renderGVanCard._ended = left === 0; scheduleRender(); }
}, 400);
// the mystery box stays closed in the inventory until its owner opens it
function boxGiftPct() { const v = Number(S.config && S.config.boxGiftPct); return S.config && S.config.boxGiftPct != null && S.config.boxGiftPct !== '' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 60; }
async function openMystery(slotId) {
  const me = DB.uid, it = invOf(me).find(i => i.id === slotId); if (!it) return;
  const pool = [
    { k: 'coins', note: 'tenía 60 monedas' }, { k: 'refund', note: 'le devolvió todo lo que pagó' },
    { k: 'double', note: 'tenía un voto doble' }, { k: 'triple', note: 'tenía un voto triple' }, { k: 'shield', note: 'tenía un escudo' },
    { k: 'steal_a', note: 'tenía un robo de 30 monedas' }, { k: 'rubber', note: 'tenía un pollo de hule que va a cargar debajo del avatar' },
    { k: 'hat', note: 'tenía un sombrero' }, { k: 'emoji', note: 'tenía un emoji exclusivo' }, { k: 'none', note: 'tenía una nota que dice "gracias por participar"' }
  ];
  // physical gifts come out with the chance the host sets in Regalos (60% unless changed), while there are any left
  const pick = giftsFor('box').length && Math.random() * 100 < boxGiftPct() ? { k: 'gift' } : pool[Math.floor(Math.random() * pool.length)], o = { [`effects/${me}/inv/${slotId}`]: null };
  let note = pick.note;
  if (pick.k === 'gift') {
    const g = await takeGift(giftsFor('box'));
    if (g) { o['giftlog/' + newId()] = { u: me, gift: g.id, name: g.name, img: g.img || '', src: 'caja', t: DB.now() }; note = `tenía un regalo de verdad: ${g.name}`; }
    else { o['ledger/' + newId()] = { u: me, amt: 60, why: 'Caja misteriosa', t: DB.now() }; note = 'tenía 60 monedas'; }
  }
  if (pick.k === 'coins') o['ledger/' + newId()] = { u: me, amt: 60, why: 'Caja misteriosa', t: DB.now() };
  if (pick.k === 'refund') o['ledger/' + newId()] = { u: me, amt: it.paid || 0, why: 'Caja misteriosa: reembolso', t: DB.now() };
  if (['double', 'triple', 'shield', 'steal_a'].includes(pick.k)) o[`effects/${me}/inv/${newId()}`] = { k: pick.k, ...(pick.k === 'shield' ? { ch: SHOP.shield.ch } : {}), t: DB.now() };
  if (pick.k === 'rubber') o[`effects/${me}/rubber`] = true;
  if (pick.k === 'hat') { const h = HATS[Math.floor(Math.random() * HATS.length)]; o[`effects/${me}/hats/${newId()}`] = { h, t: DB.now() }; }
  if (pick.k === 'emoji') {
    const free = exclusiveEmojis().filter(e => !takenEmojis().includes(e));
    if (free.length) { const e = free[Math.floor(Math.random() * free.length)]; o[`effects/${me}/emoji`] = e; note = `tenía un emoji exclusivo: ${e}`; }
    else { o['ledger/' + newId()] = { u: me, amt: 30, why: 'Caja misteriosa', t: DB.now() }; note = 'tenía 30 monedas'; }
  }
  await DB.update('', o);
  await logItem({ u: me, k: 'mystery', a: 'use' });
  announce(`${playerName(me)} abrió su caja misteriosa: ${note}`);
  toast(`Tu caja ${note}`, 4500);
}
async function useSteal(slotId, target) {
  const me = DB.uid; const it0 = invOf(me).find(i => i.id === slotId); if (!it0 || !target || target === me) return;
  const it = SHOP[it0.k];
  await DB.remove(`effects/${me}/inv/${slotId}`);
  const sh = await tryShield(target);
  if (sh) {
    await logItem({ u: me, k: it0.k, a: 'block', to: target });
    return announce(`${playerName(me)} le lanzó un ${it.name} a ${playerName(target)}, pero rebotó en su escudo${sh.left == null ? '' : sh.left ? ` (le quedan ${sh.left})` : ' (se rompió)'}`);
  }
  const bal = Math.max(0, coinsOf(target));
  const amt = it.pct ? Math.floor(bal * it.pct / 100) : Math.min(it.amt, bal);
  if (amt <= 0) { await logItem({ u: me, k: it0.k, a: 'fail', to: target }); return announce(`${playerName(me)} intentó robarle a ${playerName(target)}, pero no tenía ni una moneda`); }
  const t = DB.now();
  await DB.update('', { ['ledger/' + newId() + 'a']: { u: target, amt: -amt, why: 'Le robó ' + playerName(me), t }, ['ledger/' + newId() + 'b']: { u: me, amt, why: 'Le robó a ' + playerName(target), t }, ['itemlog/' + newId()]: { u: me, k: it0.k, a: 'use', to: target, amt, t } });
  announce(it.pct ? `${playerName(me)} le hizo un atraco a ${playerName(target)}. Nadie sabe cuánto se llevó.` : `${playerName(me)} le robó ${amt} monedas a ${playerName(target)}`);
}
/* Bets: the stake is charged right away as a ledger row (cancelling deletes that row). At the final reveal
   the whole pot is split among the people who bet on a winner, in proportion to what each one bet. */
function betsOf(catId) { return (S.bets && S.bets[catId]) || {}; }
function betPot(catId) { return Object.values(betsOf(catId)).reduce((n, b) => n + ((b && b.a) || 0), 0); }
async function placeBet(cat, pick, amt) {
  const me = DB.uid; amt = Math.floor(+amt || 0);
  const prev = betsOf(cat.id)[me];
  const have = coinsOf(me) + (prev ? prev.a : 0);
  if (amt < 5) return toast('La apuesta mínima es 5');
  if (amt > have) return toast(`No te alcanza: tenés ${have}`);
  const lid = newId(), t = DB.now(), c = candidates(cat).find(x => x.id === pick);
  const o = { [`bets/${cat.id}/${me}`]: { pick, a: amt, lid, t }, ['ledger/' + lid]: { u: me, amt: -amt, why: 'Apuesta: ' + (cat.title || ''), t }, ['itemlog/' + newId()]: { u: me, k: 'bet', a: 'bet', amt, cat: cat.id, pick: c ? c.name : pick, t } };
  if (prev && prev.lid) o['ledger/' + prev.lid] = null;
  await DB.update('', o);
  toast(`Apostaste ${amt} a ${c ? c.name : 'tu elegido'}`);
}
async function cancelBet(cat) {
  const b = betsOf(cat.id)[DB.uid]; if (!b) return;
  await DB.update('', { [`bets/${cat.id}/${DB.uid}`]: null, ['ledger/' + b.lid]: null });
}
async function settleBets(catId) {
  const bets = (await DB.get('bets/' + catId)) || {}; const res = (await DB.get('results/' + catId)) || {};
  if (!Object.keys(bets).length || (await DB.get('betres/' + catId))) return null;
  const pot = Object.values(bets).reduce((n, b) => n + ((b && b.a) || 0), 0);
  const win = Object.entries(bets).filter(([, b]) => b && (res.winners || []).includes(b.pick));
  const wsum = win.reduce((n, [, b]) => n + b.a, 0), pay = {}, t = DB.now(), o = {};
  win.forEach(([u, b]) => { pay[u] = Math.floor(pot * b.a / wsum); o['ledger/' + newId() + 'w'] = { u, amt: pay[u], why: 'Ganó la apuesta', t }; });
  o['betres/' + catId] = { pot, pay, t };
  await DB.update('', o);
  const cat = getCat(catId);
  const top = Object.entries(pay).sort((a, b) => b[1] - a[1]);
  await announce(top.length ? `Pozo de ${pot}: ${top.slice(0, 3).map(([u, n]) => `${playerName(u)} +${n}`).join(', ')}${top.length > 3 ? ` y ${top.length - 3} más` : ''}` : `Nadie le atinó. La casa se queda el pozo de ${pot}${cat ? '' : ''}`);
  return { pot, pay };
}

/* Duels: rock paper scissors for an equal stake. The challenge waits for an answer, both pick in secret,
   and whoever completes the pair resolves it inside a transaction so it can only be paid once. */
const RPS = { r: 'Piedra', p: 'Papel', s: 'Tijera' };
const RPS_BEATS = { r: 's', p: 'r', s: 'p' };
function myDuel() { return Object.entries(S.duels || {}).map(([id, d]) => ({ id, ...d })).find(d => d && (d.a === DB.uid || d.b === DB.uid) && ['open', 'fight'].includes(d.st) && DB.now() - (d.t || 0) < 5 * 60 * 1000); }
async function challenge(to, amt) {
  amt = Math.floor(+amt || 0);
  if (!to) return toast('Elegí a quién retar');
  if (amt < 10) return toast('El duelo mínimo es de 10');
  if (amt > coinsOf(DB.uid)) return toast('No te alcanza para ese duelo');
  if (myDuel()) return toast('Ya tenés un duelo en curso');
  if (Object.values(S.duels || {}).some(d => d && (d.a === to || d.b === to) && ['open', 'fight'].includes(d.st) && DB.now() - (d.t || 0) < 5 * 60 * 1000)) return toast(`${playerName(to)} ya está en otro duelo`);
  await DB.set('duels/' + newId(), { a: DB.uid, b: to, amt, st: 'open', t: DB.now() });
  announce(`${playerName(DB.uid)} retó a ${playerName(to)} a un duelo por ${amt} monedas`);
}
async function answerDuel(id, yes) {
  const d = S.duels[id]; if (!d || d.st !== 'open') return;
  if (yes && coinsOf(DB.uid) < d.amt) return toast('No te alcanza para aceptar');
  await DB.update('duels/' + id, yes ? { st: 'fight', ft: DB.now(), round: 1 } : { st: 'no' });
  if (!yes) announce(`${playerName(DB.uid)} le sacó el cuerpo al duelo de ${playerName(d.a)}`);
}
async function pickDuel(id, m) {
  const d = S.duels[id]; if (!d || d.st !== 'fight') return;
  const side = d.a === DB.uid ? 'pa' : 'pb';
  await DB.update('duels/' + id, { [side]: m });
  await resolveDuel(id);
}
async function resolveDuel(id, claim) {
  let out = null;
  const r = await DB.txn('duels/' + id, d => {
    if (!d || d.st !== 'fight') return undefined;
    if (claim) { // the rival never picked: whoever did pick takes it
      const mine = d.a === DB.uid ? d.pa : d.pb, theirs = d.a === DB.uid ? d.pb : d.pa;
      if (!mine || theirs || DB.now() - (d.ft || 0) < 25000) return undefined;
      out = { w: DB.uid, l: d.a === DB.uid ? d.b : d.a, why: 'forfeit' }; return { ...d, st: 'done', w: out.w };
    }
    if (!d.pa || !d.pb) return undefined;
    if (d.pa === d.pb) {
      if ((d.round || 1) >= 3) { out = { tie: true }; return { ...d, st: 'tie' }; }
      out = { again: true, m: d.pa }; return { ...d, pa: null, pb: null, round: (d.round || 1) + 1, ft: DB.now() };
    }
    const aw = RPS_BEATS[d.pa] === d.pb;
    out = { w: aw ? d.a : d.b, l: aw ? d.b : d.a, mw: aw ? d.pa : d.pb, ml: aw ? d.pb : d.pa };
    return { ...d, st: 'done', w: out.w };
  });
  if (!r || !r.committed || !out) return;
  const d = S.duels[id] || (await DB.get('duels/' + id)) || {};
  if (out.again) return announce(`Empate en el duelo (${RPS[out.m]} contra ${RPS[out.m]}). Otra vez`);
  if (out.tie) return announce(`Tres empates seguidos entre ${playerName(d.a)} y ${playerName(d.b)}. Nadie pierde nada`);
  const amt = Math.min(d.amt || 0, Math.max(0, coinsOf(out.l))), t = DB.now();
  await DB.update('', { ['ledger/' + newId() + 'l']: { u: out.l, amt: -amt, why: 'Perdió un duelo', t }, ['ledger/' + newId() + 'w']: { u: out.w, amt, why: 'Ganó un duelo', t }, ['itemlog/' + newId()]: { u: out.w, k: 'duel', a: 'duel', to: out.l, amt, t } });
  announce(out.why === 'forfeit' ? `${playerName(out.l)} no eligió a tiempo. ${playerName(out.w)} gana el duelo y se lleva ${amt}` : `${playerName(out.w)} le ganó el duelo a ${playerName(out.l)} (${RPS[out.mw]} contra ${RPS[out.ml]}) y se lleva ${amt}`);
}
function itemLogText(l) {
  const n = SHOP[l.k] ? SHOP[l.k].name : l.k, who = realName(l.u), to = l.to ? realName(l.to) : '';
  switch (l.a) {
    case 'buy': return `${who} compró ${n} por ${l.p}`;
    case 'use': return l.to ? `${who} usó ${n} contra ${to}${l.amt != null ? ` (+${l.amt})` : ''}` : `${who} usó ${n}${l.cat && getCat(l.cat) ? ` en "${getCat(l.cat).title}"` : ''}`;
    case 'block': return `El escudo de ${to} bloqueó el ${n} de ${who}`;
    case 'fail': return `${who} usó ${n} contra ${to}, pero no tenía monedas`;
    case 'drop': return `${who} tiró su ${n}`;
    case 'toss': return l.k === 'hat' ? `${who} tiró ${l.amt} sombrero${l.amt === 1 ? '' : 's'} a la montaña` : `${who} tiró su ${n} a la montaña`;
    case 'nick': return `${who} le puso de apodo "${l.txt}" a ${realName(l.to)}`;
    case 'bet': return `${who} apostó ${l.amt} a ${l.pick}${l.cat && getCat(l.cat) ? ` en "${getCat(l.cat).title}"` : ''}`;
    case 'duel': return `${who} le ganó un duelo a ${to} (+${l.amt})`;
    case 'pool': return `${who} puso ${l.amt} en la colecta de Kaijus`;
    case 'kaiju': return `Batalla de Kaijus: ganó ${who} contra ${to} (${l.amt} monedas soltadas)`;
    case 'mg': return l.k === 'pinata' ? `Piñata de ${who} con ${l.amt} monedas` : l.k === 'raid' ? `Raid contra el Kaiju: bono de ${l.amt}` : `${raceTitle()}: pozo de ${l.amt}`;
  }
  return `${who}: ${l.a} ${n}`;
}
function itemsInPlaySummary() {
  const c = k => inPlay(k);
  const robos = c('steal_s') + c('steal_m') + c('steal_p');
  return [[c('shield'), 'escudo', 'escudos'], [robos, 'robo guardado', 'robos guardados'], [c('sab_flip'), 'avatar de cabeza', 'avatares de cabeza'], [c('double'), 'voto doble', 'votos dobles'], [c('hat'), 'sombrero', 'sombreros']].filter(([n]) => n).map(([n, one, many]) => `<span class="inplay"><b>${n}</b> ${n === 1 ? one : many}</span>`).join('');
}
function rankingHTML(sub) {
  const rows = Object.entries(coinBalances()).filter(([u]) => S.players && S.players[u]).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const half = Math.ceil(rows.length / 2);
  const col = list => list.map(([u, n], i) => `<div class="lbr rkrow"><span class="rk">${i + 1}</span>${avatarHTML(u, 54)}<span class="grow">${esc(playerName(u))}</span><span class="sc2">${coinHTML(n)}</span></div>`).join('');
  return `<div class="sc sc-rank"><div class="kicker">${esc(sub || COIN())}</div><div class="sc-title-sm" style="font-size:70px">Ranking de monedas</div>
    ${rows.length ? `<div class="rank-cols"><div class="lb">${col(rows.slice(0, half))}</div><div class="lb">${col(rows.slice(half)).replace(/<span class="rk">(\d+)<\/span>/g, (m, d) => `<span class="rk">${+d + half}</span>`)}</div></div>` : '<div class="lb" style="width:760px;text-align:center"><div class="lbs" style="font-size:22px;padding:18px">Todavía no hay jugadores. Cuando entren, aparecen aquí.</div></div>'}
    <div class="inplay-row"><span class="kicker" style="font-size:20px">En juego ahora</span>${itemsInPlaySummary() || '<span class="inplay">Nada todavía</span>'}</div></div>`;
}
function shopDropHTML(cat) {
  const list = (S.shop && S.shop.list) || SHOP_SALE;
  const all = SHOP_SALE.filter(k => list.includes(k) || shopStock(k) > 0);
  const feed = Object.values(S.itemlog || {}).filter(l => l && l.a === 'buy' && S.shop && l.t >= S.shop.t).sort((a, b) => b.t - a.t).slice(0, 5)
    .map(l => `<div class="feed-row">${l.k === 'hat' || l.k === 'emoji' ? esc(playerName(l.u)) : 'Alguien'} compró <b>${esc(SHOP[l.k].name)}</b></div>`).join('');
  return `<div class="sc sc-shop"><div class="kicker">Tanda ${(S.shop && S.shop.tanda) || 1} en la tienda</div><h1 class="cat-title" style="font-size:72px">${esc(cat.title || 'Llegó mercancía')}</h1>${cat.subtitle ? `<p class="cat-sub">${esc(cat.subtitle)}</p>` : ''}
    <div class="shop-grid">${all.map(k => { const n = shopStock(k); if (k === 'kaiju') { const pot = (S.kaijuPot && S.kaijuPot.sum) || 0; return `<div class="shop-card kj"><div class="sico" style="background:#ff5a36">KJ</div><div class="sn">Colecta: Batalla de Kaijus</div><div class="sd">${esc(SHOP[k].desc)}</div><div class="sp">${coinHTML(pot)}<span class="ss">de ${shopPrice(k)}</span></div></div>`; }
    return `<div class="shop-card ${n ? '' : 'out'}"><div class="sico">${SHOP_ICON[k]}</div><div class="sn">${esc(SHOP[k].name)}</div><div class="sd">${esc(SHOP[k].desc)}</div><div class="sp">${coinHTML(shopPrice(k))}<span class="ss">${n ? `quedan ${n}` : 'AGOTADO'}</span></div></div>`; }).join('')}</div>
    <div class="shop-feed">${feed || '<div class="feed-row">La tienda está abierta en tu teléfono, pestaña Tienda</div>'}</div></div>`;
}

/* ---------- Lluvia de monedas ----------
   At the closing screen every tap on a phone spends one coin and drops it on the shared screen. Taps are batched
   into one ledger row plus one rain entry every few hundred ms. The screen piles the coins up at the bottom. */
const Rain = {
  pending: 0, timer: null,
  tap(n = 1) {
    const left = coinsOf(DB.uid) - this.pending;
    n = Math.min(n, left); if (n <= 0) return toast('Ya no te quedan monedas');
    this.pending += n; SFX.clink && SFX.clink();
    if (!this.timer) this.timer = setTimeout(() => this.flush(), 350);
  },
  async flush() {
    this.timer = null; const n = this.pending; if (!n) return;
    this.pending = 0; const t = DB.now(), id = newId();
    await DB.update('', { ['ledger/' + id]: { u: DB.uid, amt: -n, why: 'Lluvia de monedas', t }, ['rain/' + id]: { u: DB.uid, n, t } });
  }
};
function rainTotals() { const o = {}; Object.values(S.rain || {}).forEach(r => { if (r && r.u) o[r.u] = (o[r.u] || 0) + (r.n || 0); }); return o; }
function laneOf(uid) { let h = 0; for (const ch of String(uid)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return 120 + (h % 1360); }
// Everything that falls (coins, hats, items) becomes an object stacked in a column. Doodle strokes at the closing
// screen act as a broom: they pop the objects they touch off the top of each column and send them flying.
const RAIN_ITEM_COLOR = { shield: '#4cc9f0', steal_s: '#ff5a36', steal_m: '#ff5a36', steal_p: '#ff5a36', double: '#f5c518' };
const RainFx = {
  W: 1600, H: 900, col: 16, cap: 2600, maxH: 430,
  cv: null, ctx: null, seen: null, fly: [], stacks: null, height: null, raf: 0, last: 0, sprites: {}, strokes: {},
  ensure() {
    if (this.cv && document.body.contains(this.cv)) return true;
    const host = $('#rainLayer'); if (!host) return false;
    host.innerHTML = `<canvas width="${this.W}" height="${this.H}"></canvas>`;
    this.cv = host.firstChild; this.ctx = this.cv.getContext('2d');
    const n = Math.ceil(this.W / this.col) + 1;
    this.stacks = Array.from({ length: n }, () => []); this.height = new Float32Array(n); this.fly = []; this.seen = null; this.strokes = {};
    return true;
  },
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; const h = $('#rainLayer'); if (h) h.innerHTML = ''; this.cv = null; this.seen = null; },
  settledCount() { return this.stacks.reduce((n, st) => n + st.length, 0); },
  sync() {
    if ((S.stage || {}).phase !== 'end') { if (this.cv) this.stop(); return; }
    if (!this.ensure()) return;
    const all = Object.entries(S.rain || {}).filter(([, r]) => r && r.u).sort((a, b) => a[1].t - b[1].t);
    const objs = (r, instant) => {
      const out = [];
      for (let i = 0; i < Math.min(r.n || 0, 400); i++) out.push(this.make('coin', r.u, null, instant, i));
      (r.hats || []).forEach((h, i) => out.push(this.make('hat', r.u, h, instant, i + 2)));
      (r.items || []).forEach((k, i) => out.push(this.make('item', r.u, k, instant, i + 2)));
      if (out[0] && !instant) out[0].label = true;
      return out;
    };
    if (!this.seen) { this.seen = new Set(); all.forEach(([id, r]) => { this.seen.add(id); objs(r, true).forEach(o => this.land(o, true)); }); }
    all.forEach(([id, r]) => { if (this.seen.has(id)) return; this.seen.add(id); this.fly.push(...objs(r, false)); });
    if (!this.raf) this.loop();
  },
  make(kind, u, data, instant, i) {
    const x = laneOf(u) + (Math.random() - 0.5) * 160;
    const size = kind === 'coin' ? 13 + Math.random() * 3 : kind === 'hat' ? 30 : 24;
    return { kind, u, data, x, y: instant ? 0 : -30 - i * 26 - Math.random() * 20, vx: (Math.random() - 0.5) * 120, vy: 40 + Math.random() * 120, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10, r: size, h: kind === 'coin' ? 7 : kind === 'hat' ? 26 : 22 };
  },
  colOf(x) { return Math.max(0, Math.min(this.stacks.length - 1, Math.round(x / this.col))); },
  topAt(x) { return this.H - this.height[this.colOf(x)]; },
  // big objects also raise the neighbouring columns a bit
  spread(o) { if (o.kind === 'coin') return [[0, 1]]; const w = Math.max(1, Math.round(o.r / this.col)); const out = []; for (let d = -w; d <= w; d++) out.push([d, d ? 0.6 : 1]); return out; },
  land(o, quiet) {
    let at = this.colOf(o.x);
    for (let k = 0; k < 6; k++) { const l = Math.max(0, at - 1), r = Math.min(this.stacks.length - 1, at + 1); const lo = this.height[l] < this.height[r] ? l : r; if (this.height[lo] < this.height[at] - 10) at = lo; else break; }
    if (this.height[at] > this.maxH || this.settledCount() >= this.cap) return;
    o.x = at * this.col + (Math.random() - 0.5) * 6; o.y = this.H - this.height[at] - o.h * 0.5; o.rot = o.kind === 'coin' ? (o.rot % 0.6) - 0.3 : (Math.random() - 0.5) * 0.5;
    o.cols = this.spread(o).map(([d, f]) => [Math.max(0, Math.min(this.stacks.length - 1, at + d)), o.h * f]);
    o.cols.forEach(([c, h]) => { this.height[c] += h; });
    o.col = at; this.stacks[at].push(o);
    if (!quiet && performance.now() - this.last > 45) { this.last = performance.now(); SFX.clink && SFX.clink(o.x); }
  },
  unland(o) { o.cols.forEach(([c, h]) => { this.height[c] = Math.max(0, this.height[c] - h); }); o.cols = null; },
  // a broom segment from (ax,ay) to (bx,by) in stage pixels
  sweep(ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy); if (len < 1) return 0;
    const ux = dx / len, uy = dy / len, R = 34; let hit = 0;
    for (let d = 0; d <= len; d += 8) {
      const px = ax + ux * d, py = ay + uy * d;
      const c0 = this.colOf(px - R), c1 = this.colOf(px + R);
      for (let c = c0; c <= c1; c++) {
        const st = this.stacks[c]; let n = 0;
        while (st.length && n < 6) {
          const o = st[st.length - 1];
          if (py < o.y - 14) break; // the finger is above the pile here: nothing to push
          st.pop(); this.unland(o); n++; hit++;
          const power = Math.min(2600, 420 + len * 14);
          o.vx = ux * power * (0.6 + Math.random() * 0.6) + (Math.random() - 0.5) * 300;
          o.vy = -Math.abs(uy * power * 0.5) - 350 - Math.random() * 650;
          o.vr = (Math.random() - 0.5) * 30; o.y -= 6; this.fly.push(o);
        }
      }
    }
    if (hit && performance.now() - this.last > 60) { this.last = performance.now(); SFX.clink && SFX.clink(bx); SFX.clink && SFX.clink(bx + 40); }
    return hit;
  },
  readBrooms() {
    if (S.config.allowDoodle === false) return;
    const live = new Set();
    for (const [id, st] of Object.entries(S.ink || {})) {
      if (!st || !st.p) continue; live.add(id);
      const p = st.p, from = this.strokes[id] || 0;
      for (let i = Math.max(2, from); i + 1 < p.length; i += 2) this.sweep(p[i - 2] / 1000 * this.W, p[i - 1] / 1000 * this.H, p[i] / 1000 * this.W, p[i + 1] / 1000 * this.H);
      this.strokes[id] = p.length;
    }
    for (const id of Object.keys(this.strokes)) if (!live.has(id)) delete this.strokes[id];
  },
  sprite(kind, data) {
    const key = kind + ':' + (data || '') + (kind === 'coin' ? COIN_SYM() : ''); if (this.sprites[key]) return this.sprites[key];
    const c = document.createElement('canvas'), g = c.getContext('2d');
    if (kind === 'coin') {
      c.width = c.height = 40; g.translate(20, 20);
      g.beginPath(); g.arc(0, 0, 16, 0, Math.PI * 2); g.fillStyle = '#b8860b'; g.fill();
      g.beginPath(); g.arc(0, 0, 13.4, 0, Math.PI * 2); g.fillStyle = '#f5c518'; g.fill();
      g.fillStyle = '#b8860b'; g.font = `900 ${COIN_SYM().length > 1 ? 12 : 18}px ${FD()}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(COIN_SYM(), 0, 1);
    } else if (kind === 'item') {
      c.width = c.height = 56; const col = RAIN_ITEM_COLOR[data] || '#c79bff';
      g.fillStyle = '#000a'; g.fillRect(4, 6, 48, 48); g.fillStyle = col; g.beginPath(); g.roundRect ? g.roundRect(2, 2, 48, 48, 10) : g.rect(2, 2, 48, 48); g.fill();
      g.fillStyle = '#140d20'; g.font = `900 17px ${FB()}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(SHOP_ICON[data] || '?', 26, 27);
    } else {
      const h = normHat(data);
      if (h.startsWith('svg:')) { const im = hatImg(h); if (!im.complete) return null; c.width = 76; c.height = Math.round(76 * im.naturalHeight / (im.naturalWidth || 1)); g.drawImage(im, 0, 0, c.width, c.height); }
      else { c.width = c.height = 64; g.font = `52px 'Noto Color Emoji','Apple Color Emoji','Segoe UI Emoji',sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(h, 32, 36); }
    }
    return (this.sprites[key] = c);
  },
  draw(g, o, flying) {
    const sp = this.sprite(o.kind, o.data); if (!sp) return;
    g.save(); g.translate(o.x, o.y); g.rotate(o.kind === 'coin' && !flying ? o.rot : o.rot);
    if (o.kind === 'coin') { const s = o.r / 16; g.scale(s, s * (flying ? Math.max(0.15, Math.abs(Math.cos(o.rot * 2))) : 0.45)); }
    else { const s = (o.r * 2) / Math.max(sp.width, sp.height); g.scale(s, s); }
    g.drawImage(sp, -sp.width / 2, -sp.height / 2); g.restore();
  },
  loop() {
    let t0 = performance.now();
    const step = () => {
      if (!this.cv) return;
      const now = performance.now(), dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
      this.readBrooms();
      const g = this.ctx; g.clearRect(0, 0, this.W, this.H);
      for (const st of this.stacks) for (const o of st) this.draw(g, o, false);
      this.fly = this.fly.filter(o => {
        o.vy += 1500 * dt; o.vx *= 0.995; o.x += o.vx * dt; o.y += o.vy * dt; o.rot += o.vr * dt;
        if (o.x < 12) { o.x = 12; o.vx = Math.abs(o.vx) * 0.6; } else if (o.x > this.W - 12) { o.x = this.W - 12; o.vx = -Math.abs(o.vx) * 0.6; }
        if (o.vy > 0 && o.y >= this.topAt(o.x) - o.h * 0.5) { this.land(o); return false; }
        if (o.y > -60) {
          this.draw(g, o, true);
          if (o.label && o.y < 260) { g.save(); g.font = `800 26px ${FB()}`; g.textAlign = 'center'; g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 5; g.strokeText(playerName(o.u), o.x, o.y - 30); g.fillText(playerName(o.u), o.x, o.y - 30); g.restore(); }
        }
        return true;
      });
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
};
// Hats and inventory items can be thrown into the pile too
function hatEntries(uid) {
  const ef = (S.effects && S.effects[uid]) || {};
  const list = ef.hat ? [{ legacy: true, h: ef.hat }] : [];
  Object.entries(ef.hats || {}).sort((a, b) => ((a[1] && a[1].t) || 0) - ((b[1] && b[1].t) || 0) || (a[0] < b[0] ? -1 : 1)).forEach(([id, v]) => { if (v && v.h) list.push({ id, h: v.h }); });
  return list;
}
async function tossHats(n) {
  const me = DB.uid, list = hatEntries(me); if (!list.length) return toast('Ya no tenés sombreros');
  const go = list.slice(-Math.min(n, list.length)).reverse(), o = {}, t = DB.now(), id = newId();
  go.forEach(e => { if (e.legacy) o[`effects/${me}/hat`] = null; else o[`effects/${me}/hats/${e.id}`] = null; });
  o['rain/' + id] = { u: me, n: 0, hats: go.map(e => e.h), t };
  o['itemlog/' + newId()] = { u: me, k: 'hat', a: 'toss', amt: go.length, t };
  await DB.update('', o);
}
async function tossItem(slotId) {
  const me = DB.uid, it = invOf(me).find(i => i.id === slotId); if (!it) return;
  const t = DB.now();
  await DB.update('', { [`effects/${me}/inv/${slotId}`]: null, ['rain/' + newId()]: { u: me, n: 0, items: [it.k], t }, ['itemlog/' + newId()]: { u: me, k: it.k, a: 'toss', t } });
}
function generousHTML() {
  const top = Object.entries(rainTotals()).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (!top.length) return '<div class="gen-box"><div class="kicker" style="font-size:18px">Tirá tus monedas desde el teléfono</div></div>';
  return `<div class="gen-box"><div class="kicker" style="font-size:18px">Los más generosos</div>${top.map(([u, n], i) => `<div class="gen-row"><span class="rk">${i + 1}</span>${avatarHTML(u, 40)}<span class="grow">${esc(playerName(u))}</span>${coinHTML(n, 's')}</div>`).join('')}</div>`;
}

/* ---------- Billar de avatares ----------
   Everyone aims at the same time, then all shots fire together. The simulation only uses + - * / and sqrt
   with a fixed step and a fixed order, so every screen computes exactly the same game from the same data. */
const POOL = { W: 1000, H: 500, VMAX: 1400, DT: 1 / 120, DAMP: 0.9905, MAXT: 10 };
const POCKETS = [[0, 0], [500, -6], [1000, 0], [0, 500], [500, 506], [1000, 500]];
function poolRadius(n) { return Math.max(13, Math.min(26, 30 - n * 0.45)); }
function poolSimInit(start, shots) {
  const pos = (start && start.pos) || {}; const ids = Object.keys(pos).sort();
  const n = ids.length + (start && start.gold ? 1 : 0);
  const R = poolRadius(n);
  const balls = ids.map(u => {
    const sh = shots && shots[u];
    const vx = sh ? +sh.vx || 0 : 0, vy = sh ? +sh.vy || 0 : 0;
    return { u, x: pos[u][0], y: pos[u][1], vx, vy, out: false, owner: (vx || vy) ? u : null };
  });
  if (start && start.gold) balls.push({ u: '__gold', gold: true, x: start.gold[0], y: start.gold[1], vx: 0, vy: 0, out: false, owner: null });
  return { balls, R, PR: R * 1.9, t: 0, steps: 0, done: false, events: [], pts: {}, combo: {}, pairs: {}, out: [], goldOut: false };
}
function poolStep(sim) {
  if (sim.done) return;
  const { balls, R, PR } = sim; const dt = POOL.DT; const add = (u, n) => { sim.pts[u] = (sim.pts[u] || 0) + n; };
  for (const b of balls) { if (b.out) continue; b.x += b.vx * dt; b.y += b.vy * dt; }
  for (const b of balls) {
    if (b.out) continue;
    for (const [px, py] of POCKETS) {
      const dx = b.x - px, dy = b.y - py;
      if (dx * dx + dy * dy < PR * PR) {
        if (sim.snd) sim.snd.push({ k: 'drop', v: Math.sqrt(b.vx * b.vx + b.vy * b.vy), x: px, g: b.gold }); b.out = true; b.vx = b.vy = 0;
        if (b.gold) { sim.goldOut = true; if (b.owner) { add(b.owner, 10); sim.events.push({ s: sim.steps, k: 'gold', x: px, y: py, u: b.owner }); } }
        else {
          sim.out.push(b.u);
          if (b.owner && b.owner !== b.u) { add(b.owner, 5); sim.events.push({ s: sim.steps, k: 'pocket', x: px, y: py, u: b.owner, v: b.u }); }
          else { add(b.u, -3); sim.events.push({ s: sim.steps, k: 'auto', x: px, y: py, u: b.u }); }
        }
        break;
      }
    }
    if (b.out) continue;
    if (sim.snd && (b.x < R || b.x > POOL.W - R || b.y < R || b.y > POOL.H - R)) sim.snd.push({ k: 'rail', v: Math.abs(b.x < R || b.x > POOL.W - R ? b.vx : b.vy), x: b.x });
    if (b.x < R) { b.x = R; b.vx = -b.vx * 0.9; } else if (b.x > POOL.W - R) { b.x = POOL.W - R; b.vx = -b.vx * 0.9; }
    if (b.y < R) { b.y = R; b.vy = -b.vy * 0.9; } else if (b.y > POOL.H - R) { b.y = POOL.H - R; b.vy = -b.vy * 0.9; }
  }
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i]; if (a.out) continue;
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j]; if (b.out) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy, min = 2 * R;
      if (d2 >= min * min || d2 === 0) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, ov = (min - d) / 2;
      a.x -= nx * ov; a.y -= ny * ov; b.x += nx * ov; b.y += ny * ov;
      const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (rel <= 0) continue;
      if (sim.snd) sim.snd.push({ k: 'clack', v: rel, x: (a.x + b.x) / 2, g: a.gold || b.gold });
      const sa = a.vx * a.vx + a.vy * a.vy, sb = b.vx * b.vx + b.vy * b.vy;
      const hit = sa >= sb ? a : b, vic = hit === a ? b : a;
      const imp = rel * 0.97;
      a.vx -= imp * nx; a.vy -= imp * ny; b.vx += imp * nx; b.vy += imp * ny;
      if (hit.owner) {
        const key = hit.owner + '|' + (vic.u < hit.u ? vic.u + hit.u : hit.u + vic.u);
        if (!sim.pairs[key]) { sim.pairs[key] = 1; add(hit.owner, 1); sim.combo[hit.owner] = (sim.combo[hit.owner] || 0) + 1; sim.events.push({ s: sim.steps, k: 'hit', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, u: hit.owner, c: sim.combo[hit.owner] }); }
        vic.owner = hit.owner;
      }
    }
  }
  let moving = false;
  for (const b of balls) {
    if (b.out) continue;
    b.vx *= POOL.DAMP; b.vy *= POOL.DAMP;
    if (b.vx * b.vx + b.vy * b.vy < 9) { b.vx = 0; b.vy = 0; } else moving = true;
  }
  sim.steps++; sim.t = sim.steps * dt;
  if (!moving || sim.t >= POOL.MAXT) {
    sim.done = true;
    for (const [u, c] of Object.entries(sim.combo)) { const bonus = c >= 5 ? 5 : c >= 3 ? 2 : 0; if (bonus) { add(u, bonus); sim.events.push({ s: sim.steps, k: 'combo', u, c, b: bonus }); } }
  }
}
function poolRun(start, shots) { const sim = poolSimInit(start, shots); while (!sim.done) poolStep(sim); return sim; }
function poolData(catId) { return (S.pool && S.pool[catId]) || {}; }
function poolTotals(catId) {
  const t = {}; for (const r of Object.values(poolData(catId).res || {})) for (const [u, n] of Object.entries((r && r.pts) || {})) t[u] = (t[u] || 0) + n; return t;
}
async function preparePoolRound(catId, r) {
  if (await DB.get(`pool/${catId}/start/${r}`)) return;
  const prevRes = r > 1 ? await DB.get(`pool/${catId}/res/${r - 1}`) : null;
  const prevStart = r > 1 ? await DB.get(`pool/${catId}/start/${r - 1}`) : null;
  const keep = (prevRes && prevRes.pos) || {};
  const ids = [...new Set([...Object.keys((prevStart && prevStart.pos) || {}), ...onlineUids()])].sort();
  const R = poolRadius(ids.length + 1);
  const pos = {}; const taken = [];
  const free = (x, y) => taken.every(([a, b]) => (a - x) * (a - x) + (b - y) * (b - y) > (2.4 * R) * (2.4 * R));
  const spawn = () => { for (let k = 0; k < 400; k++) { const x = 80 + Math.random() * (POOL.W - 160), y = 70 + Math.random() * (POOL.H - 140); if (free(x, y)) return [Math.round(x), Math.round(y)]; } return [500, 250]; };
  for (const u of ids) if (keep[u]) { pos[u] = keep[u]; taken.push(keep[u]); }
  let gold = prevRes && !prevRes.goldOut && prevRes.gold ? prevRes.gold : null;
  if (gold) taken.push(gold);
  for (const u of ids) if (!pos[u]) { pos[u] = spawn(); taken.push(pos[u]); }
  if (!gold) gold = spawn();
  await DB.set(`pool/${catId}/start/${r}`, { pos, gold });
}
async function simulatePoolRound(catId, r) {
  if (await DB.get(`pool/${catId}/res/${r}`)) return;
  const start = await DB.get(`pool/${catId}/start/${r}`); if (!start) return;
  const shots = (await DB.get(`pool/${catId}/shots/${r}`)) || {};
  const sim = poolRun(start, shots);
  const pos = {}; let gold = null;
  for (const b of sim.balls) { if (b.out) continue; if (b.gold) gold = [Math.round(b.x), Math.round(b.y)]; else pos[b.u] = [Math.round(b.x), Math.round(b.y)]; }
  await DB.set(`pool/${catId}/res/${r}`, { pts: sim.pts, pos, gold, goldOut: sim.goldOut, out: sim.out, shots });
}
async function payPool(catId) {
  if (await DB.get(`pool/${catId}/paid`)) return;
  const tot = Object.entries(poolTotals(catId)).sort((a, b) => b[1] - a[1]);
  const o = {}; const t = DB.now(); const bonus = [50, 30, 20];
  tot.forEach(([u, n], i) => { const coins = Math.max(0, n) * 3 + (n > 0 && i < 3 ? bonus[i] : 0); if (coins) o[newId() + i] = { u, amt: coins, why: 'Billar: ' + n + ' puntos', t }; });
  if (Object.keys(o).length) await DB.update('ledger', o);
  await DB.set(`pool/${catId}/paid`, true);
}
// drawing
const AV_IMG = {};
function avatarImage(u) {
  const src = (S.players && S.players[u] && S.players[u].avatar) || '';
  const c = AV_IMG[u];
  if (c && c.src0 === src) return c.img;
  if (!src) { AV_IMG[u] = { src0: src, img: null }; return null; }
  const img = new Image(); img.src = src; AV_IMG[u] = { src0: src, img }; return img;
}
const VAN_IMG = {};
function vandalImage(src) { if (!VAN_IMG[src]) { const im = new Image(); im.src = src; VAN_IMG[src] = im; } return VAN_IMG[src]; }
function drawPoolTable(ctx, W, H, balls, R, o = {}) {
  const k = W / POOL.W;
  ctx.clearRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W * 0.6); g.addColorStop(0, '#1f8a4c'); g.addColorStop(1, '#0f5a30');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#ffffff14'; ctx.lineWidth = 2 * k; ctx.beginPath(); ctx.moveTo(250 * k, 0); ctx.lineTo(250 * k, H); ctx.stroke();
  for (const [px, py] of POCKETS) { ctx.fillStyle = '#050505'; ctx.beginPath(); ctx.arc(px * k, py * k, R * 1.9 * k, 0, Math.PI * 2); ctx.fill(); }
  for (const b of balls) {
    if (b.out) continue;
    const x = b.x * k, y = b.y * k, r = R * k;
    ctx.save(); ctx.fillStyle = '#0006'; ctx.beginPath(); ctx.arc(x + 3 * k, y + 4 * k, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    if (b.gold) {
      const gg = ctx.createRadialGradient(x - r * .3, y - r * .3, 1, x, y, r); gg.addColorStop(0, '#fff3b0'); gg.addColorStop(.5, '#f5c518'); gg.addColorStop(1, '#b8860b');
      ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#6b4a00'; ctx.font = `${Math.round(r * (COIN_SYM().length > 1 ? 0.75 : 1.1))}px ${FD()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(COIN_SYM(), x, y + r * .08);
      continue;
    }
    const img = avatarImage(b.u);
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.closePath();
    ctx.fillStyle = uidColor(b.u); ctx.fill(); ctx.clip();
    if (img && img.complete && img.naturalWidth) ctx.drawImage(img, x - r, y - r, 2 * r, 2 * r);
    else { ctx.fillStyle = '#120c1e'; ctx.font = `800 ${Math.round(r * .9)}px ${FB()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(initials(playerName(b.u)), x, y + r * .05); }
    for (const v of vandalsOf(b.u)) { const vi = vandalImage(v.img); if (vi.complete && vi.naturalWidth) { ctx.save(); ctx.globalAlpha = vandalAlpha(v); ctx.drawImage(vi, x - r, y - r, 2 * r, 2 * r); ctx.restore(); } }
    ctx.restore();
    const ring = o.me === b.u ? '#ffffff' : (o.ready && o.ready[b.u]) ? '#2ec27e' : uidColor(b.u);
    ctx.lineWidth = (o.me === b.u ? 4 : 3) * k; ctx.strokeStyle = ring; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    if (S.effects && S.effects[b.u] && S.effects[b.u].rubber) { const rc = rubberChickenImg(); if (rc.complete) ctx.drawImage(rc, x - r * 0.9, y + r * 0.35, r * 1.8, r * 1.8); }
    hatsOf(b.u).slice(0, 20).forEach((hat, hi_) => {
      const hn = normHat(hat), up = hi_ * r * 0.62, rot = hi_ % 2 ? 0.15 : -0.2;
      if (hn.startsWith('svg:')) { const hi = hatImg(hn); if (hi.complete) { ctx.save(); ctx.translate(x, y - r * 1.05 - up); ctx.rotate(rot); const hw = r * (hn === 'svg:party' ? 0.85 : 1.5), hh = hw * hi.naturalHeight / (hi.naturalWidth || 1); ctx.drawImage(hi, -hw / 2, -hh / 2, hw, hh); ctx.restore(); } }
      else { ctx.save(); ctx.translate(x, y - r * 0.95 - up); ctx.rotate(rot); ctx.font = `${Math.round(r * 1.25)}px 'Noto Color Emoji','Apple Color Emoji','Segoe UI Emoji',sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(hat, 0, 0); ctx.restore(); }
    });
    if (o.names) { ctx.font = `700 ${Math.max(10, Math.round(12 * k * 1.3))}px ${FB()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#fff'; ctx.shadowColor = '#000'; ctx.shadowBlur = 4; ctx.fillText(playerName(b.u), x, y + r + 3 * k); ctx.shadowBlur = 0; }
  }
}
const POP_TXT = e => e.k === 'hit' ? (e.c >= 3 ? `COMBO x${e.c}` : '+1') : e.k === 'pocket' ? '+5 ¡A LA BUCHACA!' : e.k === 'gold' ? '+10 ¡ORO!' : e.k === 'auto' ? '-3 AUTOGOL' : `+${e.b} COMBO`;
const POOL_SND = { key: null, step: -1 }; // survives canvas re-creation so no sound plays twice
// every .pool-cv canvas on the page draws the current round: static while aiming, animated after the shot
function poolTick() {
  const st = S.stage || {}; const cat = curCat();
  document.querySelectorAll('canvas.pool-cv').forEach(cv => {
    if (!cat || cat.type !== 'pool') return;
    const W = cv.width, H = cv.height, ctx = cv.getContext('2d'), k = W / POOL.W;
    const pd = poolData(cat.id), r = st.idx;
    const start = pd.start && pd.start[r];
    if (st.phase === 'poolAim' || st.phase === 'intro') {
      cv._sim = null; if (!start) { ctx.fillStyle = '#0f5a30'; ctx.fillRect(0, 0, W, H); return; }
      const sim = poolSimInit(start, null);
      drawPoolTable(ctx, W, H, sim.balls, sim.R, { ready: (pd.shots && pd.shots[r]) || {}, names: W > 700 && sim.balls.length <= 24, me: cv.dataset.me });
      return;
    }
    if (st.phase !== 'poolShot' || !start) return;
    // a replay request from the host restarts the same deterministic shot, optionally slowed down
    const rp = pd.replay && pd.replay.r === r ? pd.replay : null, speed = rp ? rp.sp : 1;
    const key = cat.id + ':' + r + (rp ? ':rp' + rp.t : '');
    if (!cv._sim || cv._key !== key) { const used = pd.res && pd.res[r] && pd.res[r].shots; cv._sim = poolSimInit(start, used || (pd.shots && pd.shots[r]) || {}); cv._sim.snd = []; cv._key = key; cv._t0 = performance.now(); cv._pops = []; cv._ev = 0; if (cv.dataset.sfx && POOL_SND.key !== key) { POOL_SND.key = key; POOL_SND.step = -1; SFX.poolBreak(cv._sim.balls.filter(b => b.vx || b.vy).length); } }
    const sim = cv._sim; const target = Math.floor((performance.now() - cv._t0) * speed / 1000 / POOL.DT);
    while (!sim.done && sim.steps < target) poolStep(sim);
    while (cv._ev < sim.events.length) { const e = sim.events[cv._ev++]; cv._pops.push({ e, born: performance.now() }); if (cv.dataset.sfx && e.s > POOL_SND.step) SFX.poolScore(e); }
    if (sim.snd.length) { if (cv.dataset.sfx && sim.steps > POOL_SND.step) SFX.poolBatch(sim.snd); sim.snd.length = 0; }
    if (cv.dataset.sfx) POOL_SND.step = Math.max(POOL_SND.step, sim.steps - 1);
    drawPoolTable(ctx, W, H, sim.balls, sim.R, { names: W > 700 && sim.balls.length <= 24, me: cv.dataset.me });
    const now = performance.now(), life = 1600 / speed;
    if (rp) { ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.font = `${Math.round(22 * k * 1.4)}px ${FD()}`; ctx.fillStyle = '#ffdf6b'; ctx.strokeStyle = '#000'; ctx.lineWidth = 5; const lb = speed < 1 ? `REPETICIÓN EN CÁMARA LENTA x${speed}` : 'REPETICIÓN'; ctx.strokeText(lb, 40 * k, 60 * k); ctx.fillText(lb, 40 * k, 60 * k); ctx.restore(); }
    cv._pops = cv._pops.filter(pp => now - pp.born < life);
    for (const pp of cv._pops) {
      const a = 1 - (now - pp.born) / life; const e = pp.e; if (e.x === undefined) continue;
      ctx.save(); ctx.globalAlpha = a; ctx.font = `${Math.round((e.k === 'hit' && e.c < 3 ? 22 : 30) * k * 1.4)}px ${FD()}`; ctx.textAlign = 'center';
      ctx.fillStyle = e.k === 'auto' ? '#ff5a36' : e.k === 'gold' ? '#ffdf6b' : '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 4;
      const ty = e.y * k - 30 * k - (1 - a) * 40 * k; const txt = POP_TXT(e) + (e.k !== 'auto' ? ' ' + playerName(e.u) : '');
      ctx.strokeText(txt, e.x * k, ty); ctx.fillText(txt, e.x * k, ty); ctx.restore();
    }
    if (sim.done && now - cv._t0 > (sim.t * 1000 + 600)) {
      const rows = Object.entries(sim.pts).sort((a, b) => b[1] - a[1]).slice(0, 6);
      if (rows.length) {
        ctx.save(); ctx.fillStyle = '#000b'; const bw = 330 * k * 1.3, bh = (50 + rows.length * 34) * k * 1.3; ctx.fillRect(W - bw - 14 * k, 14 * k, bw, bh);
        ctx.fillStyle = '#f5c518'; ctx.font = `${Math.round(22 * k * 1.3)}px ${FD()}`; ctx.textAlign = 'left'; ctx.fillText('Esta ronda', W - bw, 46 * k * 1.3);
        ctx.font = `700 ${Math.round(18 * k * 1.3)}px ${FB()}`;
        rows.forEach(([u, n], i) => { ctx.fillStyle = '#fff'; ctx.fillText(playerName(u), W - bw, (80 + i * 34) * k * 1.3); ctx.fillStyle = n < 0 ? '#ff5a36' : '#f5c518'; ctx.textAlign = 'right'; ctx.fillText((n > 0 ? '+' : '') + n, W - 30 * k, (80 + i * 34) * k * 1.3); ctx.textAlign = 'left'; });
        ctx.restore();
      }
    }
  });
  requestAnimationFrame(poolTick);
}

/* ---------- host actions ---------- */
async function goTo(step) {
  const st = { cat: step.cat || null, phase: step.phase, idx: step.idx || 0, t: DB.now(), endsAt: null };
  const cat = getCat(st.cat);
  if (st.phase === 'drawing' || st.phase === 'collab') st.endsAt = DB.now() + ((cat && cat.seconds) || 90) * 1000;
  if (st.phase === 'auctionBid') st.endsAt = DB.now() + ((cat && cat.seconds) || 20) * 1000;
  if (cat && st.phase === 'auctionReveal') await resolveAuction(cat.id, st.idx);
  if (cat && st.phase === 'poolAim') { await preparePoolRound(cat.id, st.idx); st.endsAt = DB.now() + ((cat && cat.seconds) || 15) * 1000; }
  if (cat && st.phase === 'poolShot') await simulatePoolRound(cat.id, st.idx);
  if (cat && st.phase === 'poolScores') await payPool(cat.id);
  if (cat && st.phase === 'shopDrop') await dropTanda(cat);
  if (cat && st.phase === 'kaiju' && typeof Kaiju !== 'undefined' && !Kaiju.meta()) await Kaiju.start('host');
  if (cat && st.phase === 'mg' && typeof MG !== 'undefined' && !MG.busy()) await MG.start(cat.type);
  if (cat && cat.type !== 'guess' && (st.phase === 'closed' || (st.phase === 'reveal' && !S.results[cat.id]))) await computeResults(cat.id);
  if (cat && st.phase === 'guessScores') await computeGuessResults(cat.id);
  await DB.set('stage', st);
  if (cat && ((st.phase === 'reveal' && isFinalReveal(st)) || st.phase === 'guessScores')) await writeHallFor(cat.id);
  if (cat && st.phase === 'reveal' && isFinalReveal(st)) await settleBets(cat.id);
}
function stepNav(delta) {
  const list = allSteps();
  let i = list.findIndex(s => sameStep(s, S.stage || {}));
  if (i < 0) i = 0; else i = Math.min(list.length - 1, Math.max(0, i + delta));
  return goTo(list[i]);
}

/* ---------- drawing pad ---------- */
const PALETTE = ['#1b1b1f', '#ffffff', '#e63946', '#ff8c1a', '#f5c518', '#2ec27e', '#3a86ff', '#8338ec', '#ff5fa2', '#8d5524'];
function drawStroke(ctx, s, W, H, alpha = 1) {
  const p = s.p || []; if (p.length < 2) return;
  ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = s.c || '#000'; ctx.lineWidth = Math.max(1, (s.w || 8) / 1000 * W);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
  const X = i => p[i] / 1000 * W, Y = i => p[i + 1] / 1000 * H;
  ctx.moveTo(X(0), Y(0));
  if (p.length === 2) ctx.lineTo(X(0) + 0.1, Y(0));
  for (let i = 2; i < p.length - 2; i += 2) ctx.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 2)) / 2, (Y(i) + Y(i + 2)) / 2);
  if (p.length >= 4) ctx.lineTo(X(p.length - 2), Y(p.length - 2));
  ctx.stroke(); ctx.restore();
}
function strokeAlpha(s, now) { if (!s.e) return 1; return Math.max(0, 1 - (now - s.e) / 3500); }

class Pad {
  constructor(canvas, opts = {}) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.o = Object.assign({ bg: '#ffffff', color: '#1b1b1f', size: 14, synced: false, fade: false }, opts);
    this.local = []; this.remote = {}; this.pending = {}; this.cur = null; this.eraser = false; this.bgImg = null;
    this.resize(); this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas);
    this.bind();
  }
  destroy() { this.ro.disconnect(); this.dead = true; }
  resize() {
    const r = this.cv.getBoundingClientRect(); const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (w !== this.cv.width || h !== this.cv.height) { this.cv.width = w; this.cv.height = h; this.render(); }
  }
  pt(e) { const r = this.cv.getBoundingClientRect(); const cl = v => Math.min(1, Math.max(0, v)); return [Math.round(cl((e.clientX - r.left) / r.width) * 1000), Math.round(cl((e.clientY - r.top) / r.height) * 1000)]; }
  bind() {
    const cv = this.cv; cv.style.touchAction = 'none';
    cv.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      cv.setPointerCapture(e.pointerId);
      const [x, y] = this.pt(e);
      this.cur = { id: newId(), c: this.eraser ? (this.o.bg || '#000') : this.o.color, w: this.eraser ? this.o.size * 2.5 : this.o.size, p: [x, y] };
      if (this.eraser) this.cur.x = 1;
      this.o.onStart && this.o.onStart(this.cur); this.render(); e.preventDefault();
    });
    cv.addEventListener('pointermove', e => {
      const [x, y] = this.pt(e);
      this.o.onMove && this.o.onMove(x, y);
      if (!this.cur) return;
      const p = this.cur.p; const dx = x - p[p.length - 2], dy = y - p[p.length - 1];
      if (dx * dx + dy * dy < 9) return;
      p.push(x, y); this.o.onUpdate && this.o.onUpdate(this.cur); this.render();
    });
    const end = () => {
      if (!this.cur) return; const s = this.cur; this.cur = null;
      if (s.p.length === 2) s.p.push(s.p[0] + 1, s.p[1]);
      if (this.o.synced) this.pending[s.id] = s; else this.local.push(s);
      this.o.onEnd && this.o.onEnd(s); this.render();
    };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  }
  setRemote(map) { this.remote = map || {}; for (const id of Object.keys(this.pending)) if (this.remote[id] && this.remote[id].e) delete this.pending[id]; this.render(); }
  drawAll(ctx, W, H, now) {
    if (this.o.bg) { ctx.fillStyle = this.o.bg; ctx.fillRect(0, 0, W, H); } else ctx.clearRect(0, 0, W, H);
    if (this.bgImg) {
      // cover: fill the square, crop the overflow from the center
      const iw = this.bgImg.naturalWidth || this.bgImg.width, ih = this.bgImg.naturalHeight || this.bgImg.height;
      const k = Math.max(W / iw, H / ih); const dw = iw * k, dh = ih * k;
      ctx.drawImage(this.bgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }
    // strokes go on their own layer so the eraser removes paint and leaves the picture intact
    const L = this._layer || (this._layer = document.createElement('canvas'));
    if (L.width !== W || L.height !== H) { L.width = W; L.height = H; }
    const lc = L.getContext('2d'); lc.clearRect(0, 0, W, H);
    const draw = (st, a = 1) => { lc.globalCompositeOperation = st.x ? 'destination-out' : 'source-over'; drawStroke(lc, st, W, H, a); };
    const rem = Object.entries(this.remote).map(([id, st]) => ({ ...st, id })).sort((a, b) => (a.t || 0) - (b.t || 0));
    for (const st of rem) { if (this.cur && st.id === this.cur.id) continue; const a = this.o.fade ? strokeAlpha(st, now) : 1; if (a > 0) draw(st, a); }
    for (const st of Object.values(this.pending)) if (!this.remote[st.id] || !this.remote[st.id].e) draw(st);
    for (const st of this.local) draw(st);
    if (this.cur) draw(this.cur);
    lc.globalCompositeOperation = 'source-over';
    ctx.drawImage(L, 0, 0);
  }
  render() { if (!this.dead) this.drawAll(this.ctx, this.cv.width, this.cv.height, DB.now()); }
  undo() { if (this.o.synced) { this.o.onUndo && this.o.onUndo(); } else { this.local.pop(); this.render(); } }
  clear() { if (this.o.synced) { this.o.onClear && this.o.onClear(); } else { this.local = []; this.bgImg = null; this.render(); } }
  isEmpty() { return !this.local.length && !this.bgImg; }
  toDataURL(w, h, type = 'image/jpeg', q = 0.82) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    this.drawAll(c.getContext('2d'), w, h, DB.now()); return c.toDataURL(type, q);
  }
}
function padToolbar(pad, opts = {}) {
  const el = document.createElement('div'); el.className = 'toolbar';
  const sizes = [6, 14, 30];
  el.innerHTML = (opts.colors || PALETTE).map(c => `<button class="sw" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')
    + sizes.map(s => `<button class="sz" data-s="${s}" title="Grosor"><i style="width:${5 + s / 2.4}px;height:${5 + s / 2.4}px"></i></button>`).join('')
    + (opts.eraser === false ? '' : '<button class="btn small" data-t="eraser">Borrador</button>')
    + '<button class="btn small" data-t="undo">Deshacer</button>'
    + (opts.clear === false ? '' : `<button class="btn small" data-t="clear">${opts.clearLabel || 'Limpiar'}</button>`);
  const sync = () => {
    $$('.sw', el).forEach(b => b.classList.toggle('on', !pad.eraser && b.dataset.c === pad.o.color));
    $$('.sz', el).forEach(b => b.classList.toggle('on', +b.dataset.s === pad.o.size));
    const er = $('[data-t=eraser]', el); if (er) er.classList.toggle('gold', pad.eraser);
  };
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.c) { pad.o.color = b.dataset.c; pad.eraser = false; }
    else if (b.dataset.s) pad.o.size = +b.dataset.s;
    else if (b.dataset.t === 'eraser') pad.eraser = !pad.eraser;
    else if (b.dataset.t === 'undo') pad.undo();
    else if (b.dataset.t === 'clear') pad.clear();
    sync();
  });
  sync(); return el;
}
// Strokes that live in the database (doodles over the shared screen, collaborative board)
function syncedPad(canvas, path, extra = {}) {
  const mine = [];
  const write = (s, done) => DB.set(`${path}/${s.id}`, { c: s.c, w: s.w, p: s.p, u: DB.uid, t: s.t || (s.t = DB.now()), e: done ? DB.now() : 0 });
  const live = throttle(s => { if (!s.e) write(s, false); }, 90);
  const cursor = throttle((x, y) => DB.set('cursors/' + DB.uid, { x, y, k: extra.cursorKind || 'd', t: DB.now() }), 80);
  const pad = new Pad(canvas, Object.assign({
    synced: true,
    onStart: s => { s.t = DB.now(); write(s, false); },
    onUpdate: s => live(s),
    onEnd: s => { s.e = 1; mine.push(s.id); write(s, true); },
    onMove: (x, y) => cursor(x, y),
    onUndo: () => { const id = mine.pop(); if (id) DB.remove(`${path}/${id}`); },
    onClear: () => { const o = {}; mine.splice(0).forEach(id => { o[id] = null; }); if (Object.keys(o).length) DB.update(path, o); }
  }, extra));
  return pad;
}

/* ---------- sound (stage only) ---------- */
const SFX = {
  ctx: null, on: false,
  enable() { this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)(); this.ctx.resume(); this.on = true; },
  tone(freq, start, dur, type = 'triangle', vol = 0.2) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, start); g.gain.exponentialRampToValueAtTime(vol, start + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g).connect(c.destination); o.start(start); o.stop(start + dur + 0.05);
  },
  noise(start, dur, vol = 0.3, hp = 1200) {
    const c = this.ctx, len = Math.max(1, Math.floor(c.sampleRate * dur)), b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
    const g = c.createGain(); g.gain.value = vol; s.connect(f).connect(g).connect(c.destination); s.start(start);
  },
  drum(dur = 2.6) { if (!this.on) return; const t = this.ctx.currentTime, n = Math.floor(dur * 22); for (let i = 0; i < n; i++) this.noise(t + i / 22, 0.07, 0.06 + 0.32 * (i / n), 900); this.noise(t + dur, 0.6, 0.5, 300); this.tone(65, t + dur, 0.7, 'sine', 0.7); },
  fanfare() { if (!this.on) return; const t = this.ctx.currentTime; [523, 659, 784].forEach((f, i) => { this.tone(f, t + i * 0.14, 0.2, 'square', 0.07); this.tone(f, t + i * 0.14, 0.25, 'triangle', 0.15); }); [523, 659, 784, 1047].forEach(f => { this.tone(f, t + 0.45, 1.3, 'square', 0.05); this.tone(f, t + 0.45, 1.4, 'triangle', 0.12); }); this.noise(t + 0.45, 1.2, 0.18, 5000); },
  hit() { if (!this.on) return; const t = this.ctx.currentTime; this.tone(98, t, 0.5, 'sine', 0.6); this.noise(t, 0.8, 0.2, 4000); },
  whoosh() { if (!this.on) return; const t = this.ctx.currentTime; this.noise(t, 0.35, 0.12, 2500); this.tone(660, t + 0.05, 0.15, 'triangle', 0.08); },
  sad() { if (!this.on) return; const t = this.ctx.currentTime; [220, 261.6, 329.6, 293.7, 246.9].forEach((f, i) => this.tone(f, t + i * 0.55, 1.4, 'sine', 0.14)); },
  tick() { if (!this.on) return; this.tone(1200, this.ctx.currentTime, 0.06, 'square', 0.05); },
  go() { if (!this.on) return; const t = this.ctx.currentTime; this.tone(880, t, 0.15, 'square', 0.06); this.tone(1320, t + 0.18, 0.3, 'square', 0.06); },
  // emoji sounds, all synthesized
  emoji(name, pan = 0) {
    if (!this.on || !this.ctx) return; const c = this.ctx, t = c.currentTime + 0.01, out = this._out(pan);
    const osc = (type, f0, f1, t0, dur, vol, filt) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t0); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); let n = o.connect(g); if (filt) { const fl = c.createBiquadFilter(); fl.type = filt[0]; fl.frequency.value = filt[1]; fl.Q.value = filt[2] || 1; n = n.connect(fl); } n.connect(out); o.start(t0); o.stop(t0 + dur + 0.05); return o; };
    const lfo = (o, rate, depth, t0, dur) => { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = rate; lg.gain.value = depth; l.connect(lg).connect(o.frequency); l.start(t0); l.stop(t0 + dur + 0.05); };
    switch (name) {
      case 'quack': for (let i = 0; i < 2; i++) osc('sawtooth', 620, 360, t + i * 0.2, 0.16, 0.35, ['bandpass', 1300, 3]); break;
      case 'honk': for (let i = 0; i < 2; i++) { const o = osc('square', 340, 290, t + i * 0.32, 0.26, 0.3, ['bandpass', 950, 2.5]); lfo(o, 28, 12, t + i * 0.32, 0.26); } break;
      case 'cluck': for (let i = 0; i < 3; i++) osc('square', 800 - i * 60, 380, t + i * 0.09, 0.07, 0.22, ['bandpass', 1400, 2]); osc('square', 950, 500, t + 0.32, 0.22, 0.25, ['bandpass', 1500, 2]); break;
      case 'ribbit': for (let i = 0; i < 2; i++) { const o = osc('sawtooth', 190, 150, t + i * 0.18, 0.14, 0.35, ['lowpass', 900]); lfo(o, 45, 40, t + i * 0.18, 0.14); } break;
      case 'roar': { const o = osc('sawtooth', 120, 60, t, 0.9, 0.45, ['lowpass', 700]); lfo(o, 18, 20, t, 0.9); this._burst(t, 0.8, 0.3, out, 'lowpass', 500); break; }
      case 'toot': { const o = osc('square', 466, 0, t, 0.5, 0.2, ['lowpass', 2400]); lfo(o, 6, 8, t, 0.5); osc('square', 349, 0, t + 0.52, 0.3, 0.18, ['lowpass', 2400]); break; }
      case 'boing': { const o = osc('sine', 180, 620, t, 0.45, 0.4); lfo(o, 22, 60, t, 0.45); break; }
      case 'pop': osc('sine', 900, 160, t, 0.12, 0.5); break;
      case 'alien': { const o = osc('sine', 700, 1100, t, 0.8, 0.25); lfo(o, 9, 180, t, 0.8); break; }
      case 'spooky': { const o = osc('sine', 330, 220, t, 1.1, 0.25); lfo(o, 5, 25, t, 1.1); osc('triangle', 495, 330, t + 0.05, 1, 0.1); break; }
      case 'fart': { const o = osc('sawtooth', 95, 70, t, 0.55, 0.45, ['lowpass', 380]); lfo(o, 32, 25, t, 0.55); break; }
      case 'moo': { const o = osc('sawtooth', 150, 110, t, 0.9, 0.35, ['lowpass', 600]); lfo(o, 5, 6, t, 0.9); break; }
      case 'meow': osc('triangle', 600, 900, t, 0.18, 0.3, ['bandpass', 1600, 1.5]); osc('triangle', 900, 520, t + 0.18, 0.3, 0.3, ['bandpass', 1400, 1.5]); break;
      case 'bark': for (let i = 0; i < 2; i++) { osc('sawtooth', 420, 220, t + i * 0.22, 0.12, 0.4, ['bandpass', 900, 1.5]); this._burst(t + i * 0.22, 0.08, 0.2, out, 'bandpass', 1200, 2); } break;
    }
  },
  // billiards: everything is synthesized, panned by table position and scaled by impact speed
  _out(pan) {
    const c = this.ctx; if (!this.bus) { this.bus = c.createDynamicsCompressor(); this.bus.threshold.value = -18; this.bus.ratio.value = 6; const mg = c.createGain(); mg.gain.value = 0.75; this.bus.connect(mg).connect(c.destination); }
    if (!c.createStereoPanner) return this.bus;
    const p = c.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan)); p.connect(this.bus); return p;
  },
  _ping(f, t, dur, vol, out, type = 'sine') { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02); },
  _burst(t, dur, vol, out, type, freq, q = 1) {
    const c = this.ctx, len = Math.max(1, Math.floor(c.sampleRate * dur)), b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const sN = c.createBufferSource(); sN.buffer = b; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.value = vol; sN.connect(f).connect(g).connect(out); sN.start(t);
  },
  clack(v, x = 500, gold) {
    if (!this.on) return; const t = this.ctx.currentTime + Math.random() * 0.006, out = this._out(x / 500 - 1);
    const a = Math.min(1, v / 900), vol = 0.05 + 0.5 * a * a, p = 1 + (Math.random() - 0.5) * 0.12;
    this._ping(2650 * p, t, 0.05 + 0.05 * a, vol, out); this._ping(4100 * p, t, 0.035, vol * 0.6, out); this._ping(1350 * p, t, 0.03, vol * 0.4, out, 'triangle');
    this._burst(t, 0.012, vol * 0.9, out, 'bandpass', 3200, 2);
    if (gold) { this._ping(1760, t + 0.01, 0.5, vol * 0.25, out); this._ping(2637, t + 0.01, 0.6, vol * 0.18, out); }
  },
  rail(v, x = 500) {
    if (!this.on) return; const t = this.ctx.currentTime, out = this._out(x / 500 - 1), a = Math.min(1, v / 900), vol = 0.05 + 0.35 * a;
    this._burst(t, 0.09, vol, out, 'lowpass', 520); this._ping(150, t, 0.12, vol * 0.7, out);
  },
  drop(x = 500, gold) {
    if (!this.on) return; const t = this.ctx.currentTime, out = this._out(x / 500 - 1);
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(320, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.25);
    g.gain.setValueAtTime(0.45, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3); o.connect(g).connect(out); o.start(t); o.stop(t + 0.32);
    [0.05, 0.11, 0.16, 0.2].forEach((d, i) => this._burst(t + d, 0.02, 0.22 - i * 0.04, out, 'bandpass', 1800 - i * 250, 3));
    this._burst(t + 0.24, 0.15, 0.3, out, 'lowpass', 300);
  },
  poolBreak(n) {
    if (!this.on) return; const t = this.ctx.currentTime, out = this._out(0);
    this._burst(t, 0.03, 0.7, out, 'bandpass', 2400, 1.5); this._ping(2200, t, 0.06, 0.4, out); this._ping(110, t, 0.25, 0.5, out);
    this._burst(t, 0.5, 0.06 + Math.min(0.12, n * 0.01), out, 'highpass', 3000);
  },
  poolScore(e) {
    if (!this.on) return; const t = this.ctx.currentTime + 0.12, out = this._out(0);
    if (e.k === 'pocket') [784, 988, 1175].forEach((f, i) => { this._ping(f, t + i * 0.07, 0.35, 0.16, out, 'triangle'); });
    else if (e.k === 'gold') { [1047, 1319, 1568, 2093].forEach((f, i) => { this._ping(f, t + i * 0.06, 0.6, 0.14, out, 'triangle'); this._ping(f * 2, t + i * 0.06, 0.4, 0.04, out); }); this._burst(t, 0.9, 0.12, out, 'highpass', 6000); }
    else if (e.k === 'auto') [392, 370, 349, 294].forEach((f, i) => this._ping(f, t + i * 0.16, i === 3 ? 0.6 : 0.18, 0.12, out, 'sawtooth'));
    else if (e.k === 'hit' && e.c >= 3) this._ping(660 * Math.pow(1.122, Math.min(e.c, 12) - 3), t - 0.1, 0.25, 0.1, out, 'triangle');
    else if (e.k === 'combo') { [523, 659, 784, 1047].forEach((f, i) => this._ping(f, t + i * 0.05, 0.3, 0.12, out, 'square')); }
  },
  clink(x = 800) {
    if (!this.on || !this.ctx) return; const t = this.ctx.currentTime, out = this._out(x / 800 - 1), f = 2600 + Math.random() * 1600;
    this._ping(f, t, 0.12, 0.08, out); this._ping(f * 1.5, t, 0.08, 0.04, out);
  },
  // many contacts can land on one frame: play the loudest few
  poolBatch(list) {
    const now = this.ctx ? this.ctx.currentTime : 0; this._last = this._last || 0;
    const drops = list.filter(s => s.k === 'drop'); drops.forEach(s => this.drop(s.x, s.g));
    const rest = list.filter(s => s.k !== 'drop' && s.v > 40).sort((a, b) => b.v - a.v).slice(0, 4);
    if (!rest.length || now - this._last < 0.018) return; this._last = now;
    rest.forEach(s => s.k === 'clack' ? this.clack(s.v, s.x, s.g) : this.rail(s.v, s.x));
  },
  buzz() { if (!this.on) return; this.tone(110, this.ctx.currentTime, 0.35, 'sawtooth', 0.07); }
};

/* ---------- stage content (shared by stage view and the small mirrors) ---------- */
function fitStyle(f) {
  if (!f) return '';
  const x = f.x ?? 50, y = f.y ?? 50, z = f.z || 1;
  return `object-fit:${f.m === 'contain' ? 'contain' : 'cover'};object-position:${x}% ${y}%;transform:scale(${z});transform-origin:${x}% ${y}%`;
}
function imgBox(img, label, fit) { return img ? `<img ${srcAttr(img)} alt="" style="${fitStyle(fit)}">` : `<div class="ph">${esc(initials(label))}</div>`; }
// horizontal picture first (with its framing), else the vertical one; and the reverse for "everyone together" cards
function cardFit(f) { return f ? { ...f, m: 'cover' } : f; }
// YouTube: accepts watch, youtu.be, shorts and embed links; reads t= / start= as the start second
function ytParse(url) {
  if (!url) return null; url = String(url).trim();
  const m = url.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([A-Za-z0-9_-]{11})/);
  if (!m) return null;
  let start = 0; const t = url.match(/[?&](?:t|start)=(\d+h)?(\d+m)?(\d+)s?/);
  if (t) start = (parseInt(t[1]) || 0) * 3600 + (parseInt(t[2]) || 0) * 60 + (parseInt(t[3]) || 0);
  return { id: m[1], start };
}
function ytThumb(url) { const y = ytParse(url); return y ? `https://i.ytimg.com/vi/${y.id}/hqdefault.jpg` : ''; }
// a frame that the stage covers with the playing video; elsewhere it shows the picture or the video cover
function vidSlot(cls, url, inner, extra = '') { const y = ytParse(url); return `<div class="${cls} vid-slot" data-vid="${y.id}" data-start="${y.start}" ${extra}>${inner}<div class="vid-badge">VIDEO</div></div>`; }
function himg(n) { return n && n.img ? [n.img, n.imgFit] : n && n.imgV ? [n.imgV, n.imgVFit] : [n && ytThumb(n.video), null]; }
function vimg(n) { return n && n.imgV ? [n.imgV, n.imgVFit] : n && n.img ? [n.img, n.imgFit] : [n && ytThumb(n.video), null]; }
function gridCols(n) { return n <= 2 ? n || 1 : n <= 4 ? n : n <= 6 ? 3 : n <= 8 ? 4 : 5; }
// Card grid sized to fit the available stage area (cards are 4:3 image + caption)
function gridStyle(n, availH, availW = 1440, gap = 20, caption = 52, ratio = 4 / 3, maxW = 420) {
  n = Math.max(1, n); let best = null;
  for (let cols = 1; cols <= Math.min(n, 6); cols++) {
    const rows = Math.ceil(n / cols);
    const wByW = (availW - gap * (cols - 1)) / cols;
    const wByH = ((availH - gap * (rows - 1)) / rows - caption) * ratio;
    const w = Math.min(wByW, wByH, maxW);
    if (!best || w > best.w) best = { cols, w };
  }
  const w = Math.floor(best.w);
  return `grid-template-columns:repeat(${best.cols},${w}px);gap:${gap}px;justify-content:center;max-width:none;width:auto;--cap:${w < 220 ? 16 : 22}px`;
}
// "Everyone together" cards: vertical image plus their own short name and comment when the nominee has them
function groupGrid(noms, availH, gap = 20) {
  const portrait = noms.some(n => n.imgV);
  const hasSub = noms.some(n => n.commentV);
  if (!portrait) return `<div class="sc-grid" style="${gridStyle(noms.length, availH, 1440, gap, hasSub ? 84 : 52)}">${noms.map(n => gcard(himg(n)[0], n.nameV || n.name, n.commentV ? `<div class="gc">${esc(n.commentV)}</div>` : '', '', cardFit(himg(n)[1]))).join('')}</div>`;
  return `<div class="sc-grid portrait" style="${gridStyle(noms.length, availH, 1500, gap, hasSub ? 96 : 56, 2 / 3, 300)}">${noms.map(n => `<div class="gcard vcard"><div class="gi">${imgBox(vimg(n)[0], n.name, vimg(n)[1])}</div>
    <div class="gn"><span class="gname${(n.nameV || n.name || '').length > 34 ? ' long' : ''}">${esc(n.nameV || n.name)}</span>${n.commentV ? `<div class="gc">${esc(n.commentV)}</div>` : ''}</div></div>`).join('')}</div>`;
}
function gcard(img, label, extra = '', cls = '', fit) { return `<div class="gcard ${cls}"><div class="gi">${imgBox(img, label, fit)}</div><div class="gn">${esc(label)}${extra}</div></div>`; }
function candLabel(cat, c, revealNames) { return cat.type === 'draw' ? (revealNames ? `Dibujo de ${c.name}` : `Dibujo ${c.n}`) : c.name; }

function currentVideo() {
  const st = S.stage || {}; const cat = curCat(); if (!cat) return null;
  if (st.phase === 'slide') return ytParse(cat.video);
  if (st.phase === 'nominee' || st.phase === 'memoriam') { const n = nomineesOf(cat)[st.idx]; return n ? ytParse(n.video) : null; }
  return null;
}
function stageContent() {
  const st = S.stage || { phase: 'lobby' };
  const cat = curCat();
  const year = S.config.year || new Date().getFullYear();
  const title = S.config.title || 'Pollo Awards';
  if (!cat && !['lobby', 'oracle', 'hall', 'end'].includes(st.phase)) return `<div class="sc"><div class="mega">${esc(title)}</div></div>`;
  switch (st.phase) {
    case 'lobby':
      return `<div class="sc sc-lobby">${logoSVG(150)}<h1 class="mega" style="margin-top:10px">${esc(title)}</h1><div class="year">${esc(S.config.subtitle || year)}</div>
        <div class="join"><div class="qr" data-qr="1">Escaneá</div><div><div class="kicker">Entrá desde tu compu o teléfono</div><div class="url">${esc(displayURL())}</div></div></div>
        <div class="crowd" data-bind="crowd"></div></div>`;
    case 'intro': {
      if (cat.type === 'memoriam') return `<div class="sc sc-memoriam"><div class="candle"></div><div class="mem-title">${esc(cat.title || 'In Memoriam')}</div>${cat.subtitle ? `<div class="mem-sub">${esc(cat.subtitle)}</div>` : ''}</div>`;
      if (cat.type === 'pool') return `<div class="sc sc-intro"><div class="kicker">Billar de avatares</div><h1 class="cat-title">${esc(cat.title)}</h1>${cat.subtitle ? `<p class="cat-sub">${esc(cat.subtitle)}</p>` : ''}
        <div class="rules"><div>Apuntá desde tu teléfono estirando tu bola como resortera. Todos tiran a la vez</div><div>+1 por bola golpeada, combos de cadena, +5 por meter a alguien, +10 la bola de oro</div><div>Meterte solo resta 3. Los puntos se pagan en ${esc(COIN())}</div></div></div>`;
      if (cat.type === 'auction') return `<div class="sc sc-intro"><div class="kicker">Subasta de ${esc(COIN())}</div><h1 class="cat-title">${esc(cat.title)}</h1>${cat.subtitle ? `<p class="cat-sub">${esc(cat.subtitle)}</p>` : ''}
        <div class="rules"><div>Oferta secreta desde tu teléfono</div><div>Gana la oferta más alta. Si empatan, gana quien ofertó primero</div><div>Las monedas que no gastes no valen nada al final</div></div></div>`;
      const live = ['draw', 'guess', 'collab'].includes(cat.type) ? `<div class="badge">${esc(TYPE_LABEL[cat.type])}</div>` : '';
      return `<div class="sc sc-intro"><div class="kicker">${cat.type === 'slide' ? '' : 'Categoría'}</div><h1 class="cat-title">${esc(cat.title)}</h1>
        ${cat.subtitle ? `<p class="cat-sub">${esc(cat.subtitle)}</p>` : ''}${cat.proposer ? `<div class="byline">Propuesta por <b>${esc(cat.proposer)}</b></div>` : ''}${live}</div>`;
    }
    case 'auctionBid': case 'auctionReveal': return auctionHTML(cat, st);
    case 'shopDrop': return shopDropHTML(cat);
    case 'ranking': return rankingHTML(cat.title);
    case 'mg': return `<div class="sc"><div class="kicker">Minijuego</div><h1 class="cat-title">${esc(cat.title || MG_NAMES[cat.type] || '')}</h1></div>`;
    case 'kaiju': return `<div class="sc"><div class="kicker">Evento</div><h1 class="cat-title">${esc(cat.title || 'Batalla de Kaijus')}</h1><p class="cat-sub">Los dos más ricos se van a los golpes. Los demás, a recoger monedas.</p></div>`;
    case 'poolAim': case 'poolShot':
      return `<div class="sc" style="justify-content:flex-start;padding-top:26px"><div class="row" style="width:1360px;justify-content:space-between">
        <div style="text-align:left"><div class="kicker">${esc(cat.title)}</div><div class="sc-title-sm" style="font-size:44px">Ronda ${st.idx} de ${cat.rounds || 3}${st.phase === 'poolAim' ? ': a apuntar' : ''}</div></div>
        ${st.phase === 'poolAim' ? '<div style="text-align:right"><div class="timer-big" data-bind="timer" style="font-size:70px;margin:0"></div><div class="vote-meter" style="margin:0;font-size:24px"><b data-bind="aimCount">0</b> listos</div></div>' : ''}</div>
        <canvas class="pool-cv" data-sfx="1" width="1360" height="680" style="margin-top:14px"></canvas></div>`;
    case 'poolScores': {
      const tot = Object.entries(poolTotals(cat.id)).sort((a, b) => b[1] - a[1]).slice(0, 10);
      return `<div class="sc"><div class="kicker">${esc(cat.title)}</div><div class="sc-title-sm" style="font-size:72px">Resultados del billar</div>
        <div class="board"><div class="lb" style="width:760px">${tot.map(([u, n], i) => `<div class="lbr"><span class="rk">${i + 1}</span>${avatarHTML(u, 48)}<span>${esc(playerName(u))}</span><span class="sc2">${n} pts</span></div>`).join('') || '<div class="lbs">Nadie tiró</div>'}
        <div class="lbs" style="margin-top:12px">Cada punto vale 3 ${esc(COIN())}. Bonus de 50, 30 y 20 para el podio.</div></div></div></div>`;
    }
    case 'countdown': return countdownHTML(cat);
    case 'credits': return creditsStageHTML(cat);
    case 'slide':
      if (ytParse(cat.video)) return `<div class="sc sc-intro" style="padding-top:30px">${vidSlot('slide-vid', cat.video, cat.img ? `<img ${srcAttr(cat.img)} alt="">` : `<img src="${ytThumb(cat.video)}" alt="">`)}
        <h1 class="cat-title" style="font-size:54px;margin-top:18px">${esc(cat.title)}</h1>${cat.subtitle ? `<p class="cat-sub" style="font-size:28px;margin-top:8px">${esc(cat.subtitle)}</p>` : ''}</div>`;
      return `<div class="sc sc-intro">${cat.img ? `<img ${srcAttr(cat.img)} style="max-width:900px;max-height:430px;border-radius:20px;margin-bottom:30px;box-shadow:0 20px 60px #000c" alt="">` : ''}
        <h1 class="cat-title" style="font-size:${cat.img ? 70 : 96}px">${esc(cat.title)}</h1>${cat.subtitle ? `<p class="cat-sub">${esc(cat.subtitle)}</p>` : ''}</div>`;
    case 'nominee': {
      const noms = nomineesOf(cat); const n = noms[st.idx]; if (!n) return '<div class="sc"></div>';
      return `<div class="sc sc-nominee"><div class="kicker">${esc(cat.title)} <span style="color:var(--gold)">/ Nominado ${st.idx + 1} de ${noms.length}</span></div>
        ${ytParse(n.video) ? vidSlot('nom-hero', n.video, imgBox(himg(n)[0], n.name, himg(n)[1])) : `<div class="nom-hero">${imgBox(himg(n)[0], n.name, himg(n)[1])}</div>`}
        <div class="nom-cap"><h2${n.font ? ` style="font-family:'${esc(n.font).replace(/'/g, '')}', var(--display);text-transform:none;font-size-adjust:none"` : ''}>${esc(n.name)}</h2>${n.comment ? `<p>${esc(n.comment)}</p>` : ''}</div></div>`;
    }
    case 'summary': {
      const noms = nomineesOf(cat);
      return `<div class="sc"><div class="kicker">Los nominados son</div><div class="sc-title-sm">${esc(cat.title)}</div>${groupGrid(noms, 660)}</div>`;
    }
    case 'voting': {
      const cs = candidates(cat);
      return `<div class="sc"><div class="kicker">${esc(cat.title)}</div><div class="sc-title-sm" style="font-size:72px">Votación abierta</div>
        ${cat.type === 'draw' ? `<div class="sc-grid" style="${gridStyle(cs.length, 440, 1440, 14)}">${cs.map(c => gcard(c.img, candLabel(cat, c, false))).join('')}</div>` : groupGrid(cs, 450, 14)}
        <div class="vote-box"><div class="vote-meter"><b data-bind="votedCount">0</b> de <span data-bind="onlineCount">0</span> ya votaron<span data-bind="betpot"></span></div><div class="voters named" data-bind="voters"></div></div></div>`;
    }
    case 'closed': {
      const res = S.results[cat.id];
      return `<div class="sc"><div class="envelope"></div><div class="sc-title-sm" style="font-size:80px">Abriendo el sobre</div>
        <div class="cat-sub">${esc(cat.title)}${res ? `<br><span class="muted" style="font-size:28px">Votación cerrada con ${res.total} votos</span>` : ''}</div></div>`;
    }
    case 'reveal': return revealHTML(cat, st);
    case 'drawing':
      return `<div class="sc"><div class="kicker">${esc(cat.title)}</div><div class="badge" style="margin:18px 0 0">${esc(TYPE_LABEL[cat.type])}</div>
        <div class="prompt-big" style="margin-top:26px">${esc(cat.prompt || cat.title)}</div><div class="timer-big" data-bind="timer"></div>
        <div class="vote-meter" style="margin-top:0"><b data-bind="subCount">0</b> dibujos entregados</div><div class="voters" data-bind="submitted"></div></div>`;
    case 'gallery': case 'guessing': {
      const ds = drawingsList(S.drawings);
      const head = st.phase === 'gallery' ? 'La galería' : '¿Quién dibujó cada uno?';
      return `<div class="sc"><div class="kicker">${esc(cat.title)}</div><div class="sc-title-sm">${head}</div>
        <div class="sc-grid" style="${gridStyle(ds.length, st.phase === 'guessing' ? 600 : 660, 1440, 16)}">${ds.map(d => gcard(d.img, `Dibujo ${d.n}`)).join('') || '<div class="cat-sub">Nadie entregó nada. Vergonzoso.</div>'}</div>
        ${st.phase === 'guessing' ? '<div class="vote-meter"><b data-bind="guessDone">0</b> detectives terminaron</div>' : ''}</div>`;
    }
    case 'guessReveal': return guessRevealHTML(cat, st);
    case 'guessScores': return guessScoresHTML(cat);
    case 'collab': case 'collabDone':
      return `<div class="sc" style="justify-content:flex-start;padding-top:40px"><div class="kicker">${esc(cat.title)}</div>
        <div class="sc-title-sm" style="font-size:44px">${esc(st.phase === 'collab' ? (cat.prompt || cat.title) : 'Obra maestra colectiva')}</div>
        <canvas class="collab-stage" width="1120" height="630"></canvas>
        ${st.phase === 'collab' ? '<div class="timer-big" data-bind="timer" style="position:absolute;left:50px;bottom:24px;font-size:80px;margin:0"></div>' : ''}</div>`;
    case 'memoriam': {
      const n = nomineesOf(cat)[st.idx]; if (!n) return '<div class="sc sc-memoriam"></div>';
      return `<div class="sc sc-memoriam">${ytParse(n.video) ? vidSlot('mem-frame', n.video, imgBox(himg(n)[0], n.name, himg(n)[1])) : `<div class="mem-frame">${imgBox(himg(n)[0], n.name, himg(n)[1])}</div>`}<div class="mem-name">${esc(n.name)}</div>
        ${n.comment ? `<div class="mem-ep">${esc(n.comment)}</div>` : ''}<div class="mem-f"><b data-bind="respects">0</b> presentaron sus respetos</div></div>`;
    }
    case 'oracle': return oracleHTML();
    case 'hall': return hallStageHTML();
    case 'end':
      return `<div class="sc">${logoSVG(170)}<h1 class="mega" style="margin-top:20px">${esc(S.config.endTitle || 'Gracias por venir')}</h1><div class="year" style="font-size:48px">${esc(S.config.endSubtitle || `Nos vemos en ${year + 1}`)}</div></div>`;
  }
  return '<div class="sc"></div>';
}

function auctionHTML(cat, st) {
  const items = nomineesOf(cat); const it = items[st.idx]; if (!it) return '<div class="sc"></div>';
  const left = `<div class="nom-img auc-img">${it.img ? imgBox(it.img, it.name, it.imgFit) : `<div class="big-coin">P</div>`}</div>`;
  const head = `<div class="kicker">${esc(cat.title)} / Artículo ${st.idx + 1} de ${items.length}</div><h2 class="auc-name">${esc(it.name)}</h2>
    <div class="badge" style="margin-top:4px">${esc(EFFECTS[it.effect || 'custom'])}</div>${it.comment ? `<p class="nom-comment" style="font-size:26px;margin:14px 0 0">${esc(it.comment)}</p>` : ''}`;
  if (st.phase === 'auctionBid') {
    return `<div class="sc sc-winner">${left}<div class="nom-info">${head}<div class="timer-big" data-bind="timer" style="font-size:110px;margin:16px 0 4px"></div>
      <div class="vote-meter" style="margin-top:0;font-size:32px"><b data-bind="bidCount">0</b> ofertas secretas</div><div class="voters" data-bind="bidders" style="justify-content:flex-start"></div></div></div>`;
  }
  const res = S.auction && S.auction[cat.id] && S.auction[cat.id][it.id];
  if (!res) return `<div class="sc">${left}<div class="sc-title-sm">Abriendo ofertas...</div></div>`;
  const bids = (res.bids || []).slice(-8);
  const rows = bids.map((b, i) => { const w = b.u === res.winner; return `<div class="bidrow ${w ? 'win' : ''}" style="animation-delay:${(i * 0.45).toFixed(2)}s">${avatarHTML(b.u, w ? 56 : 40)}<span class="bn">${esc(playerName(b.u))}</span>${w ? '<span class="tagw">GANA</span>' : ''}${coinHTML(b.a, w ? 'l' : 'm')}</div>`; }).join('');
  const after = (bids.length * 0.45 + 0.2).toFixed(2);
  return `<div class="sc sc-winner">${left}<div class="nom-info">${head}
    <div class="bids">${rows || '<div class="cat-sub">Nadie ofertó. El pollo se queda en la bodega.</div>'}</div>
    ${res.winner && res.note ? `<div class="auc-note" style="animation-delay:${after}s">${esc(res.note)}</div>` : ''}
    ${res.winner && (res.bids || []).length > 8 ? `<div class="muted" style="margin-top:8px">y ${(res.bids.length - 8)} ofertas más bajas</div>` : ''}</div></div>`;
}
function magnateRows(n = 8) { return Object.entries(coinBalances()).sort((a, b) => b[1] - a[1]).slice(0, n); }
function revealHTML(cat, st) {
  const res = S.results[cat.id];
  if (!res) return `<div class="sc"><div class="envelope"></div><div class="sc-title-sm">Contando votos...</div></div>`;
  const cands = candidates(cat); const byId = Object.fromEntries(cands.map(c => [c.id, c]));
  const R = revealCount(cat); const groups = res.groups || [];
  const final = st.idx >= R;
  const card = (id, votes, revealNames) => { const c = byId[id]; if (!c) return ''; return `<div class="gcard pcard">${`<div class="gi">${imgBox(himg(c)[0], c.name, cardFit(himg(c)[1]))}</div>`}<div class="gn">${esc(candLabel(cat, c, revealNames))}</div><div class="votes">${votes} voto${votes === 1 ? '' : 's'}</div></div>`; };
  if (!final) {
    const firstShown = R - st.idx + 1;
    const slot = p => {
      if (p > R) return '';
      const shown = p >= firstShown; const g = groups[p - 1];
      let inner;
      if (!shown) inner = '<div class="hidden-card">?</div>';
      else if (!g) inner = '<div class="hidden-card" style="font-size:40px">Nadie</div>';
      else if (g.ids.length === 1) inner = card(g.ids[0], g.votes, true);
      else inner = `<div class="tiebox"><div class="tl">Empate a ${g.votes} voto${g.votes === 1 ? '' : 's'}</div>${g.ids.slice(0, 5).map(id => { const c = byId[id]; return c ? `<div class="tr"><span class="tt">${imgBox(c.img || c.imgV, c.name)}</span><span>${esc(candLabel(cat, c, true))}</span></div>` : ''; }).join('')}${g.ids.length > 5 ? `<div class="tl">y ${g.ids.length - 5} más</div>` : ''}</div>`;
      return `<div class="pslot p${p}">${inner}<div class="base">${p}</div></div>`;
    };
    return `<div class="sc"><div class="kicker">${esc(cat.title)}</div><div class="sc-title-sm">Y los lugares son...</div><div class="podium">${slot(2)}${slot(1)}${slot(3)}</div></div>`;
  }
  const win = (groups[0] || { ids: [], votes: 0 });
  const winners = win.ids.map(id => byId[id]).filter(Boolean);
  const predictors = Object.entries((S.votes && S.votes[cat.id]) || {}).filter(([, v]) => v && v.predict && win.ids.includes(v.predict)).map(([u]) => u);
  const oracle = `<div class="oracle-line">${predictors.length ? `Le atinaron en la quiniela${oracleCoins() ? ` (ganan ${coinHTML(oracleCoins(), 's')} cada uno)` : ''}: ${predictors.map(u => avatarHTML(u, 38)).join('')}` : 'Nadie le atinó en la quiniela'}</div>`;
  const pv = placeVoters(cat, res), byPlace = p => pv.filter(x => x.place === p);
  const prize = winCoins() ? [1, 2, 3].map(p => { const l = byPlace(p); if (!l.length) return p === 1 ? '<div class="oracle-line">Nadie votó por el ganador</div>' : '';
    return `<div class="oracle-line">${p === 1 ? 'Votaron por el ganador' : `Votaron por el ${p}° lugar`} (ganan ${coinHTML(l[0].coins, 's')} cada uno): ${l.map(x => avatarHTML(x.u, p === 1 ? 38 : 30)).join('')}</div>`; }).join('') : '';
  const maxV = Math.max(1, ...(res.ranking || []).map(r => r.votes));
  const bars = `<div class="bars">${(res.ranking || []).slice(0, 6).map(r => { const c = byId[r.id]; const nm = c ? candLabel(cat, c, true) : r.name; return `<div class="bar"><span class="bn">${esc(nm)}</span><span class="bt"><i style="width:${r.votes / maxV * 100}%"></i></span><span class="bv">${r.votes}</span></div>`; }).join('')}</div>`;
  if (winners.length === 1) {
    const w = winners[0];
    return `<div class="sc sc-winner"><div class="nom-img">${imgBox(himg(w)[0], w.name, himg(w)[1])}</div><div class="nom-info"><div class="kicker">${esc(cat.title)}</div>
      <div class="winner-label" style="margin-top:10px">Y el Pollo de Oro es para</div><div class="winner-name">${esc(candLabel(cat, w, true))}</div>
      ${w.comment ? `<p class="nom-comment" style="font-size:26px;margin:0">${esc(w.comment)}</p>` : ''}${bars}${prize}${oracle}</div></div>`;
  }
  return `<div class="sc"><div class="kicker">${esc(cat.title)}</div><div class="winner-label" style="font-size:80px">EMPATE</div>
    <div class="sc-grid" style="${gridStyle(winners.length, 560)}">${winners.map(w => gcard(himg(w)[0], candLabel(cat, w, true), '', 'win', cardFit(himg(w)[1]))).join('') || '<div class="cat-sub">Nadie votó. Nadie gana. Así es la vida.</div>'}</div>${prize}${oracle.replace('oracle-line', 'oracle-line" style="justify-content:center')}</div>`;
}
function guessRevealHTML(cat, st) {
  const ds = drawingsList(S.drawings); const d = ds[st.idx]; if (!d) return '<div class="sc"></div>';
  const gs = (S.guesses && S.guesses[cat.id]) || {};
  const right = [], tally = {};
  for (const [g, m] of Object.entries(gs)) { if (g === d.uid || !m || !m[d.uid]) continue; const a = m[d.uid]; tally[a] = (tally[a] || 0) + 1; if (a === d.uid) right.push(g); }
  const total = Object.values(tally).reduce((a, b) => a + b, 0);
  const top = Object.entries(tally).filter(([u]) => u !== d.uid).sort((a, b) => b[1] - a[1])[0];
  return `<div class="sc sc-winner"><div class="nom-img" style="width:700px;height:525px;background:#fff">${imgBox(d.img, 'Dibujo')}</div><div class="nom-info">
    <div class="kicker">Dibujo ${d.n}</div><div class="winner-label" style="margin-top:10px">Lo dibujó</div>
    <div class="row" style="gap:20px;margin:14px 0">${avatarHTML(d.uid, 110)}<div class="winner-name" style="margin:0">${esc(d.name)}</div></div>
    <div class="vote-meter" style="font-size:34px"><b>${right.length}</b> de ${total} le atinaron</div>
    <div class="voters" style="justify-content:flex-start">${right.map(u => avatarHTML(u, 44)).join('')}</div>
    ${top ? `<div class="oracle-line">La mayoría equivocada dijo: <b style="color:var(--text)">${esc(playerName(top[0]))}</b> (${top[1]})</div>` : ''}</div></div>`;
}
function guessScoresHTML(cat) {
  const res = S.results[cat.id]; const ds = drawingsList(S.drawings); const byId = Object.fromEntries(ds.map(d => [d.id, d]));
  const det = Object.entries(detectiveScores(cat.id)).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const camo = res ? (res.winners || []).map(id => byId[id]).filter(Boolean) : [];
  return `<div class="sc"><div class="kicker">${esc(cat.title)}</div><div class="board">
    <div class="lb"><h3>Mejor camuflaje</h3><div class="lbs">El dibujo que menos gente adivinó</div>
      ${camo.map(d => `<div class="lbr">${avatarHTML(d.uid, 56)}<span>${esc(d.name)}</span><span class="sc2">${res.groups[0].votes}</span></div>`).join('') || '<div class="lbs">Sin dibujos</div>'}
      ${camo.length === 1 ? `<img ${srcAttr(camo[0].img)} style="width:100%;border-radius:12px;margin-top:10px;background:#fff" alt="">` : ''}</div>
    <div class="lb"><h3>Detectives</h3><div class="lbs">Más autores adivinados en esta ronda</div>
      ${det.map(([u, n], i) => `<div class="lbr"><span class="rk">${i + 1}</span>${avatarHTML(u, 44)}<span>${esc(playerName(u))}</span><span class="sc2">${n}</span></div>`).join('') || '<div class="lbs">Nadie le atinó a nada</div>'}</div></div></div>`;
}
function oracleHTML() {
  const row = ([u, n], i) => `<div class="lbr"><span class="rk">${i + 1}</span>${avatarHTML(u, 48)}<span>${esc(playerName(u))}</span><span class="sc2">${n}</span></div>`;
  const ora = Object.entries(oracleScores()).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const det = Object.entries(detectiveScores()).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return `<div class="sc"><div class="kicker">Premios especiales</div><div class="sc-title-sm" style="font-size:72px">El Oráculo Pollo</div><div class="board">
    <div class="lb"><h3>Quiniela</h3><div class="lbs">Ganadores adivinados durante la noche</div>${ora.map(row).join('') || '<div class="lbs">Nadie predijo nada</div>'}</div>
    ${det.length ? `<div class="lb"><h3>Detectives</h3><div class="lbs">Autores de dibujos adivinados</div>${det.map(row).join('')}</div>` : ''}
    <div class="lb"><h3>${COIN() === 'Pollo Monedas' ? 'Magnate Pollo' : 'Gran Magnate'}</h3><div class="lbs">Más ${esc(COIN())} al final de la noche</div>${magnateRows().map(([u, n], i) => `<div class="lbr"><span class="rk">${i + 1}</span>${avatarHTML(u, 48)}<span>${esc(playerName(u))}</span><span class="sc2">${coinHTML(n)}</span></div>`).join('') || '<div class="lbs">Nadie</div>'}</div></div></div>`;
}
function hallEntries() {
  const out = [];
  for (const [y, m] of Object.entries(S.hall || {})) for (const [id, e] of Object.entries(m || {})) out.push({ ...e, id, year: +y });
  return out.sort((a, b) => b.year - a.year || (a.order || 0) - (b.order || 0));
}
function hallStageHTML() {
  const es = hallEntries();
  const item = e => `<div class="hall-item">${e.img ? `<img ${srcAttr(e.img)} alt="">` : ''}<div><div class="hy">${e.year}</div><div class="ht">${esc(e.title)}</div><div class="hw">${esc(e.winner || 'Por definir')}</div></div></div>`;
  const list = es.map(item).join('');
  return `<div class="sc" style="justify-content:flex-start;padding-top:50px"><div class="sc-title-sm" style="font-size:72px">Salón de la Fama</div>
    <div class="hall-scroll"><div class="hall-track" style="animation-duration:${Math.max(20, es.length * 2.4)}s">${list}${list}</div></div></div>`;
}
function stageKey() {
  const st = S.stage || {}; const p = st.phase;
  return JSON.stringify([p, st.cat, st.idx, st.t, V.cats, V.results, V.config,
    ['gallery', 'guessing', 'guessReveal', 'guessScores', 'voting', 'reveal', 'closed'].includes(p) ? V.drawings : 0,
    p === 'hall' ? V.hall : 0, p === 'oracle' || p === 'guessScores' || p === 'guessReveal' ? [V.votes, V.guesses, V.players] : 0,
    p === 'reveal' ? V.votes : 0, p === 'auctionReveal' ? V.auction : 0, ['poolAim', 'poolShot', 'collab'].includes(p) ? 0 : V.effects, p === 'oracle' ? V.ledger : 0, p === 'poolScores' ? V.pool : 0,
    p === 'shopDrop' ? [V.shop, V.itemlog, V.effects, V.ledger] : 0, p === 'ranking' ? [V.ledger, V.effects, V.players] : 0]);
}
function setBind(root, k, html) {
  root.querySelectorAll(`[data-bind="${k}"]`).forEach(el => { if (el._h !== html) { el._h = html; el.innerHTML = html; } });
}
function patchStage(root) {
  const st = S.stage || {}; const cat = curCat();
  applyStageBg(root);
  if (cat && cat.type === 'credits' && root.querySelector('[data-bind="crlist"]')) setBind(root, 'crlist', creditsListHTML(cat, st.t));
  if (root.querySelector('[data-bind="crowd"]')) {
    const uids = Object.keys(S.players || {}).sort((a, b) => (S.players[a].t || 0) - (S.players[b].t || 0));
    setBind(root, 'crowd', uids.map(u => `<div class="who ${isOnline(u) ? '' : 'off'}">${avatarHTML(u, 64)}<span>${esc(playerName(u))}</span></div>`).join(''));
  }
  if (cat && st.phase === 'voting') {
    const voted = Object.entries((S.votes && S.votes[cat.id]) || {}).filter(([, v]) => v && v.pick).map(([u]) => u);
    const pool = [...new Set([...onlineUids(), ...voted])];
    setBind(root, 'votedCount', String(voted.length)); setBind(root, 'onlineCount', String(pool.length));
    { const pot = betPot(cat.id); setBind(root, 'betpot', pot ? `<span class="pot">Pozo de apuestas ${coinHTML(pot)}</span>` : ''); }
    setBind(root, 'voters', pool.slice().sort((a, b) => (voted.includes(b) - voted.includes(a)) || playerName(a).localeCompare(playerName(b))).map(u => `<span class="vchip ${voted.includes(u) ? 'on' : 'off'}">${avatarHTML(u, 44)}<i>${esc(playerName(u))}</i></span>`).join(''));
  }
  if (cat && st.phase === 'drawing') {
    const subs = Object.keys(S.drawings || {});
    setBind(root, 'subCount', String(subs.length));
    setBind(root, 'submitted', [...new Set([...onlineUids(), ...subs])].map(u => `<span class="${subs.includes(u) ? 'on' : 'off'}" style="border-radius:50%;display:inline-flex">${avatarHTML(u, 44)}</span>`).join(''));
  }
  if (cat && st.phase === 'guessing') {
    const ds = Object.keys(S.drawings || {});
    const done = Object.entries((S.guesses && S.guesses[cat.id]) || {}).filter(([g, m]) => ds.filter(o => o !== g).every(o => m && m[o])).length;
    setBind(root, 'guessDone', String(done));
  }
  if (cat && st.phase === 'auctionBid') {
    const it = nomineesOf(cat)[st.idx];
    const who = it ? Object.keys((S.bids && S.bids[cat.id] && S.bids[cat.id][it.id]) || {}) : [];
    setBind(root, 'bidCount', String(who.length));
    setBind(root, 'bidders', who.map(u => avatarHTML(u, 44)).join(''));
  }
  if (cat && st.phase === 'poolAim') setBind(root, 'aimCount', String(Object.keys((poolData(cat.id).shots || {})[st.idx] || {}).length));
  const an = S.announce;
  setBind(root, 'announce', an && an.t && DB.now() - an.t < 7000 ? `<div class="announce">${esc(an.txt)}</div>` : '');
  if (cat && st.phase === 'memoriam') setBind(root, 'respects', String((S.respects && S.respects[cat.id] && S.respects[cat.id][st.idx]) || 0));
  setBind(root, 'appeals', S.appeals ? `Apelaciones rechazadas esta noche: <b>${S.appeals}</b>` : '');
}
function updateTimers() {
  const st = S.stage || {};
  const left = st.endsAt ? Math.max(0, Math.ceil((st.endsAt - DB.now()) / 1000)) : null;
  const txt = left == null ? '' : left === 0 ? 'Tiempo' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $$('[data-bind="timer"]').forEach(el => { if (el.textContent !== txt) el.textContent = txt; el.classList.toggle('low', left != null && left <= 10); });
  return left;
}
// Mirror: a scaled down copy of the stage inside any container
function makeMirror(container) {
  container.innerHTML = '<div class="mirror"><div class="stage-canvas"></div></div>';
  const box = $('.mirror', container), inner = $('.stage-canvas', container);
  const scale = () => { inner.style.transform = `scale(${box.clientWidth / 1600})`; };
  new ResizeObserver(scale).observe(box); scale();
  let key = null;
  return {
    update() { const k = stageKey(); if (k !== key) { key = k; inner.innerHTML = stageContent(); drawStaticCollab(inner); } patchStage(inner); },
    inner
  };
}
/* Collaborative board as an animated GIF: replays every stroke in the order people drew it.
   Points get a time between the stroke's start (t) and end (e); idle gaps are skipped because
   frames are spread over the drawing activity, not over the clock. */
async function collabGif(cat, opts = {}) {
  const strokes = Object.values((await DB.get('collab/' + cat.id)) || {}).filter(s => s && Array.isArray(s.p) && s.p.length >= 2).sort((a, b) => (a.t || 0) - (b.t || 0));
  if (!strokes.length) { toast('Esa pizarra está vacía'); return null; }
  toast('Armando el GIF, puede tardar unos segundos...', 4000);
  const { GIFEncoder, quantize, applyPalette } = await import('./vendor/gifenc.esm.js');
  const W = opts.w || 640, H = Math.round(W * 9 / 16);
  const span = s => { const n = s.p.length / 2, t0 = s.t || 0; return [n, t0, Math.max(t0 + 1, s.e || t0 + n * 16)]; };
  const times = []; for (const s of strokes) { const [n, t0, t1] = span(s); for (let i = 0; i < n; i++) times.push(t0 + (t1 - t0) * (n > 1 ? i / (n - 1) : 1)); }
  times.sort((a, b) => a - b);
  const N = Math.min(opts.frames || 100, Math.max(12, Math.ceil(times.length / 3)));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true });
  const frameAt = cut => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    for (const s of strokes) {
      const [n, t0, t1] = span(s); if (cut < t0) continue;
      const k = cut >= t1 ? n : Math.min(n, Math.floor((cut - t0) / (t1 - t0) * (n - 1)) + 1);
      drawStroke(g, k >= n ? s : { ...s, p: s.p.slice(0, Math.max(2, k * 2)) }, W, H);
    }
    return g.getImageData(0, 0, W, H).data;
  };
  // one palette for the whole GIF, taken from a few moments of the drawing
  const samples = [0.25, 0.5, 0.75, 1].map(q => frameAt(times[Math.max(0, Math.ceil(q * times.length) - 1)]));
  const all = new Uint8ClampedArray(samples.reduce((a, x) => a + x.length, 0)); let o = 0; for (const x of samples) { all.set(x, o); o += x.length; }
  const palette = quantize(all, 256);
  const gif = GIFEncoder();
  gif.writeFrame(applyPalette(frameAt(-Infinity), palette), W, H, { palette, delay: 500 });
  for (let f = 1; f <= N; f++) {
    const cut = times[Math.max(0, Math.ceil(f / N * times.length) - 1)];
    gif.writeFrame(applyPalette(frameAt(cut), palette), W, H, { delay: f === N ? 3500 : 90 });
    if (f % 8 === 0) await sleep(0);
  }
  gif.finish();
  const blob = new Blob([gif.bytes()], { type: 'image/gif' });
  if (!opts.noDownload) download(`${(cat.title || 'obra-colectiva').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim() || 'obra-colectiva'}.gif`, blob);
  toast(`GIF listo: ${strokes.length} trazos, ${(blob.size / 1024 / 1024).toFixed(1)} MB`);
  return blob;
}
async function collabPng(cat) {
  const strokes = Object.values((await DB.get('collab/' + cat.id)) || {}).filter(s => s && Array.isArray(s.p)).sort((a, b) => (a.t || 0) - (b.t || 0));
  if (!strokes.length) return toast('Esa pizarra está vacía');
  const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); strokes.forEach(s => drawStroke(g, s, cv.width, cv.height));
  cv.toBlob(b => download(`${(cat.title || 'obra-colectiva').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim() || 'obra-colectiva'}.png`, b), 'image/png');
}
function drawStaticCollab(root) {
  const cv = root.querySelector('.collab-stage'); if (!cv) return;
  const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  Object.values(S.collab || {}).sort((a, b) => (a.t || 0) - (b.t || 0)).forEach(s => drawStroke(ctx, s, cv.width, cv.height));
}

/* ---------- presenter camera ----------
   Runs only in the stage tab (the computer sharing to Meet). The video never leaves that browser.
   Background removal uses MediaPipe's selfie segmenter, loaded from a CDN the first time it is needed. */
const MP_VER = '0.10.14';
const Cam = {
  box: null, cv: null, ctx: null, video: null, stream: null, seg: null, segState: 'none', maskCv: null, maskCtx: null, maskData: null,
  cfg: {}, raf: 0, lastTs: 0, err: '',
  ensureDom() {
    if (this.box) return;
    const sc = $('#scaler'); if (!sc) return;
    this.box = document.createElement('div'); this.box.className = 'cam-box hidden';
    this.cv = document.createElement('canvas'); this.box.appendChild(this.cv); sc.appendChild(this.box);
    this.ctx = this.cv.getContext('2d');
    this.video = document.createElement('video'); this.video.muted = true; this.video.playsInline = true;
    this.maskCv = document.createElement('canvas'); this.maskCtx = this.maskCv.getContext('2d');
  },
  async apply(cfg) {
    cfg = cfg || {}; this.cfg = cfg; this.ensureDom(); if (!this.box) return;
    if (!cfg.on) { this.stop(); return; }
    if (this.stream && (this.usedLabel || '') !== (cfg.label || '') && !this.opening) this.stop();
    if (!this.stream) {
      if (this.opening) return; this.opening = true;
      try { this.stream = await this.open(cfg.label); this.usedLabel = cfg.label || ''; this.video.srcObject = this.stream; await this.video.play(); this.err = ''; }
      catch (e) { this.err = this.explain(e); toast(this.err, 9000); this.stream = null; return; }
      finally { this.opening = false; this.report(); }
      if (!this.cfg.on) { this.stop(); return; }
    }
    if ((cfg.mode || 'remove') !== 'none' && this.segState === 'none') this.loadSeg();
    this.layout();
    this.box.classList.remove('hidden');
    if (!this.raf) { const loop = () => { this.raf = requestAnimationFrame(loop); this.frame(); }; this.raf = requestAnimationFrame(loop); }
  },
  // Windows refuses a camera that another app holds or that cannot do the asked size, so step down until one opens
  async open(label) {
    const md = navigator.mediaDevices; let last;
    const tryOpen = async c => { try { return await md.getUserMedia({ video: c, audio: false }); } catch (e) { last = e; if (e.name === 'NotAllowedError' || e.name === 'SecurityError') throw e; return null; } };
    if (label) {
      const d = (await md.enumerateDevices().catch(() => [])).find(x => x.kind === 'videoinput' && x.label === label);
      if (d) { for (const c of [{ deviceId: { exact: d.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }, { deviceId: { exact: d.deviceId } }]) { const st = await tryOpen(c); if (st) return st; } }
    }
    for (const c of [{ width: { ideal: 1280 }, height: { ideal: 720 } }, true, { width: { ideal: 640 }, height: { ideal: 480 } }]) { const st = await tryOpen(c); if (st) return st; }
    // try every camera, normal ones first (laptop infrared and virtual cameras often refuse)
    const cams = (await md.enumerateDevices().catch(() => [])).filter(d => d.kind === 'videoinput');
    cams.sort((a, b) => (/\bIR\b|infrared/i.test(a.label) ? 1 : 0) - (/\bIR\b|infrared/i.test(b.label) ? 1 : 0));
    for (const d of cams) { const st = await tryOpen({ deviceId: { exact: d.deviceId } }); if (st) return st; }
    throw last || new Error('Sin cámara');
  },
  async report() {
    const labels = ((await navigator.mediaDevices.enumerateDevices().catch(() => [])) || []).filter(d => d.kind === 'videoinput' && d.label).map(d => d.label);
    if (labels.length && JSON.stringify(labels) !== JSON.stringify(S.config.camDevs || [])) DB.update('config', { camDevs: labels });
  },
  explain(e) {
    const n = e && e.name;
    if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return 'La cámara está ocupada por otra app (Meet en otro navegador, Teams, Zoom, OBS o la app de la cámara). Cerrala, apagá la cámara en Meet, o elegí otra cámara en Ajustes (por ejemplo la virtual de Elgato) y volvé a marcar "Mostrar mi cámara".';
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'El navegador bloqueó la cámara en la pestaña de la pantalla. Dale permiso con el candado junto a la dirección y volvé a marcar "Mostrar mi cámara".';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No encontré ninguna cámara conectada en esta compu.';
    return 'No se pudo abrir la cámara: ' + ((e && (e.message || e.name)) || 'error desconocido');
  },
  stop() {
    if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0;
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    if (this.box) this.box.classList.add('hidden');
  },
  async loadSeg() {
    this.segState = 'loading';
    try {
      const vision = await import(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}/vision_bundle.mjs`);
      const files = await vision.FilesetResolver.forVisionTasks(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}/wasm`);
      const opts = d => ({ baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite', delegate: d }, runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true });
      try { this.seg = await vision.ImageSegmenter.createFromOptions(files, opts('GPU')); }
      catch (e) { this.seg = await vision.ImageSegmenter.createFromOptions(files, opts('CPU')); }
      this.segState = 'ready';
    } catch (e) { console.error(e); this.segState = 'failed'; toast('No se pudo cargar el borrado de fondo. La cámara sigue sin borrarlo.', 5000); }
  },
  layout() {
    const c = this.cfg; const v = this.video;
    const vw = v.videoWidth || 1280, vh = v.videoHeight || 720;
    const h = { s: 230, m: 320, l: 440 }[c.size || 'm'];
    const round = (c.mode || 'remove') === 'none' && (c.shape || 'circle') === 'circle';
    const w = round ? h : Math.round(h * vw / vh);
    if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
    const st = this.box.style; st.width = w + 'px'; st.height = h + 'px';
    const m = 22, corner = c.corner || 'br';
    st.left = corner.includes('l') ? m + 'px' : ''; st.right = corner.includes('r') ? m + 'px' : '';
    st.top = corner.includes('t') ? m + 'px' : ''; st.bottom = corner.includes('b') ? m + 'px' : '';
    this.box.classList.toggle('round', round);
    this.box.classList.toggle('framed', (c.mode || 'remove') === 'none' && !round);
  },
  frame() {
    const v = this.video; if (!v || v.readyState < 2) return;
    this.layout();
    const W = this.cv.width, H = this.cv.height, ctx = this.ctx, c = this.cfg;
    const mode = c.mode || 'remove';
    const vw = v.videoWidth, vh = v.videoHeight;
    // source crop that fills the canvas (center)
    const k = Math.max(W / vw, H / vh), sw = W / k, sh = H / k, sx = (vw - sw) / 2, sy = (vh - sh) / 2;
    ctx.save(); ctx.clearRect(0, 0, W, H);
    if (c.mirror !== false) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    const useSeg = mode !== 'none' && this.segState === 'ready';
    if (useSeg) {
      const ts = performance.now(); if (ts <= this.lastTs) { ctx.restore(); return; } this.lastTs = ts;
      // segment a small copy: about 14x less work per frame than the full 720p video
      const sm = this._small || (this._small = document.createElement('canvas'));
      const smh = Math.max(1, Math.round(256 * vh / vw));
      if (sm.width !== 256 || sm.height !== smh) { sm.width = 256; sm.height = smh; }
      sm.getContext('2d').drawImage(v, 0, 0, 256, smh);
      this.seg.segmentForVideo(sm, ts, res => {
        const mask = res.confidenceMasks && res.confidenceMasks[0]; if (!mask) return;
        const mw = mask.width, mh = mask.height, arr = mask.getAsFloat32Array();
        if (this.maskCv.width !== mw || this.maskCv.height !== mh) { this.maskCv.width = mw; this.maskCv.height = mh; this.maskData = this.maskCtx.createImageData(mw, mh); }
        const d = this.maskData.data;
        for (let i = 0; i < arr.length; i++) { const a = Math.max(0, Math.min(1, (arr[i] - 0.35) / 0.4)); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = a * 255; }
        this.maskCtx.putImageData(this.maskData, 0, 0);
      });
      if (!this.maskCv.width) { ctx.restore(); return; }
      if (mode === 'blur') { ctx.filter = 'blur(14px)'; ctx.drawImage(v, sx, sy, sw, sh, 0, 0, W, H); ctx.filter = 'none'; }
      // person layer: video cut by the mask, drawn over the (blurred or transparent) background
      const L = this._layer || (this._layer = document.createElement('canvas'));
      if (L.width !== W || L.height !== H) { L.width = W; L.height = H; }
      const lc = L.getContext('2d'); lc.globalCompositeOperation = 'source-over'; lc.clearRect(0, 0, W, H);
      lc.drawImage(v, sx, sy, sw, sh, 0, 0, W, H);
      lc.globalCompositeOperation = 'destination-in';
      const mk = Math.max(W / this.maskCv.width, H / this.maskCv.height) || 1;
      const msw = W / mk, msh = H / mk; lc.drawImage(this.maskCv, (this.maskCv.width - msw) / 2, (this.maskCv.height - msh) / 2, msw, msh, 0, 0, W, H);
      lc.globalCompositeOperation = 'source-over';
      ctx.drawImage(L, 0, 0);
    } else {
      ctx.drawImage(v, sx, sy, sw, sh, 0, 0, W, H);
    }
    ctx.restore();
    this.box.classList.toggle('loading', mode !== 'none' && this.segState === 'loading');
  }
};

/* =====================================================================
   STAGE VIEW
   ===================================================================== */
const StageView = {
  built: false, key: null, lastT: null, lastAppeals: null, seenReact: new Set(), confetti: [], lastLeft: null,
  build() {
    document.body.classList.add('stage-view');
    app.innerHTML = `<div class="stage-holder"><div class="stage-scaler" id="scaler">
      <div class="stage-canvas" id="stageRoot"></div>
      <canvas class="stage-overlay" id="ov" width="1600" height="900"></canvas>
      <div id="vidLayer"></div>
      <div class="stage-overlay" id="reactLayer"></div>
      <div class="stage-corner" data-bind="appeals"></div><div id="rainLayer"></div><div id="kaijuLayer"></div><div id="mgLayer"></div><div data-bind="generous"></div><div id="rankLayer"></div><div id="gvanLayer"></div><div class="announce-slot" data-bind="announce"></div></div></div>
      <button class="btn gold sound-btn" id="soundBtn">Activar sonido</button>
      <div class="stage-toolbar"><button class="btn small" id="fsBtn">Pantalla completa</button></div>`;
    const fit = () => { $('#scaler').style.transform = `scale(${Math.min(innerWidth / 1600, innerHeight / 900)})`; };
    addEventListener('resize', fit); fit();
    $('#soundBtn').onclick = () => { SFX.enable(); SFX.go(); $('#soundBtn').remove(); };
    $('#fsBtn').onclick = () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); };
    sub('ink', 'ink', {}, { silent: true });
    sub('cursors', 'cursors', {}, { silent: true });
    sub('reactions', 'reactions', {}, { silent: true, after: () => this.spawnReactions() });
    collabListeners.add(() => { this.collabDirty = true; });
    setInterval(() => this.cleanup(), 4000);
    const loop = () => { this.drawOverlay(); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
    this.built = true;
  },
  render() {
    if (!this.built) this.build();
    const camKey = JSON.stringify(S.config.cam || {});
    if (camKey !== this.camKey) { this.camKey = camKey; Cam.apply(S.config.cam); }
    const st = S.stage || {};
    if (this.lastT !== null && st.t && st.t !== this.lastT) this.onStep(st);
    this.lastT = st.t || 0;
    if (this.lastAppeals !== null && S.appeals > this.lastAppeals) SFX.buzz();
    this.lastAppeals = S.appeals || 0;
    const root = $('#stageRoot'); const k = stageKey();
    if (k !== this.key) {
      this.key = k; root.innerHTML = stageContent(); this.collabDirty = true;
      const q = root.querySelector('[data-qr]');
      if (q && window.QRCode) { q.innerHTML = ''; try { new QRCode(q, { text: joinURL(), width: 180, height: 180, correctLevel: QRCode.CorrectLevel.M }); } catch (e) { q.textContent = 'QR no disponible'; } }
    }
    patchStage($('#scaler'));
    this.syncVideo();
    RainFx.sync();
    setBind($('#scaler'), 'generous', (S.stage || {}).phase === 'end' ? generousHTML() : '');
    const ov = S.overlay && S.overlay.on, rk = ov ? JSON.stringify([V.ledger, V.effects, V.players, S.overlay.t, S.config.bg ? S.config.bg.length : 0, S.config.bgDim, S.config.theme]) : '';
    const rl = $('#rankLayer'); if (rl._k !== rk) { rl._k = rk; rl.className = ov ? 'rank-ov' : ''; rl.innerHTML = ov ? rankingHTML('Ranking en vivo') : ''; rl.style.background = ov ? stageBgCSS() : ''; if (ov && !this.rankSfx) SFX.go(); this.rankSfx = ov; }
  },
  syncVideo() {
    const layer = $('#vidLayer'); if (!layer) return;
    const slot = $('#stageRoot .vid-slot');
    const st = S.stage || {};
    const key = slot ? `${st.t}|${slot.dataset.vid}|${slot.dataset.start}` : '';
    if (key !== this.vidKey) {
      this.vidKey = key; layer.innerHTML = '';
      if (slot) {
        const f = document.createElement('iframe');
        f.src = `https://www.youtube-nocookie.com/embed/${slot.dataset.vid}?autoplay=1&controls=0&rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&disablekb=1&enablejsapi=1&start=${slot.dataset.start || 0}`;
        f.allow = 'autoplay; encrypted-media; picture-in-picture'; f.setAttribute('frameborder', '0');
        layer.appendChild(f);
      }
    }
    const f = layer.querySelector('iframe');
    if (f && slot) {
      // place the player exactly over the slot (stage coordinates, before scaling)
      let x = 0, y = 0, el = slot; while (el && el.id !== 'stageRoot') { x += el.offsetLeft; y += el.offsetTop; el = el.offsetParent; }
      // inside the frame's border, so the gold frame stays visible
      Object.assign(f.style, { left: (x + slot.clientLeft) + 'px', top: (y + slot.clientTop) + 'px', width: slot.clientWidth + 'px', height: slot.clientHeight + 'px' });
      f.className = slot.classList.contains('mem-frame') ? 'vid-mem' : '';
    }
    const cmd = st.vcmd;
    if (f && cmd && cmd.t !== this.vcmdT) {
      this.vcmdT = cmd.t;
      const send = (func, args = []) => f.contentWindow && f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
      if (cmd.c === 'pause') send('pauseVideo');
      if (cmd.c === 'play') send('playVideo');
      if (cmd.c === 'restart') { send('seekTo', [+slot.dataset.start || 0, true]); send('playVideo'); }
      if (cmd.c === 'mute') send('mute');
      if (cmd.c === 'unmute') send('unMute');
    } else if (cmd) this.vcmdT = cmd.t;
  },
  onStep(st) {
    const cat = getCat(st.cat);
    switch (st.phase) {
      case 'closed': SFX.drum(); break;
      case 'reveal': if (isFinalReveal(st)) { SFX.fanfare(); this.burst(); } else SFX.hit(); break;
      case 'guessReveal': SFX.hit(); break;
      case 'guessScores': SFX.fanfare(); this.burst(); break;
      case 'memoriam': SFX.sad(); break;
      case 'intro': if (cat && cat.type === 'memoriam') SFX.sad(); else SFX.whoosh(); break;
      case 'drawing': case 'collab': case 'voting': SFX.go(); break;
      case 'end': SFX.fanfare(); this.burst(); break;
      case 'auctionBid': case 'poolAim': case 'shopDrop': case 'ranking': SFX.go(); break;
      case 'poolShot': break;
      case 'poolScores': SFX.fanfare(); this.burst(); break;
      case 'auctionReveal': {
        const it = cat && nomineesOf(cat)[st.idx]; const res = it && S.auction && S.auction[cat.id] && S.auction[cat.id][it.id];
        const n = res ? Math.min(8, (res.bids || []).length) : 0;
        SFX.drum(Math.max(1, n * 0.45));
        if (res && res.winner) setTimeout(() => { SFX.fanfare(); this.burst(); }, n * 450 + 300);
        break;
      }
      default: SFX.whoosh();
    }
  },
  burst() {
    const cols = ['#f5c518', '#ff5a36', '#4cc9f0', '#2ec27e', '#ff5fa2', '#ffffff'];
    for (let i = 0; i < 220; i++) this.confetti.push({ x: 800 + (Math.random() - 0.5) * 300, y: 300, vx: (Math.random() - 0.5) * 22, vy: -Math.random() * 18 - 6, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4, c: cols[i % cols.length], w: 8 + Math.random() * 10, h: 5 + Math.random() * 6, life: 260 });
  },
  spawnReactions() {
    const layer = $('#reactLayer'); if (!layer) return;
    const now = DB.now(); this.rx = this.rx || {};
    const fresh = Object.entries(S.reactions || {}).filter(([id, r]) => !this.seenReact.has(id) && r && now - (r.t || 0) < 6000).sort((a, b) => a[1].t - b[1].t);
    for (const id of Object.keys(S.reactions || {})) this.seenReact.add(id);
    for (const [, r] of fresh) {
      // The same emoji within 4 s grows with how many were sent and by how many different people
      const win = (this.rx[r.txt] = (this.rx[r.txt] || []).filter(e => now - e.t < 4000)); win.push({ t: now, u: r.u });
      const count = win.length, people = new Set(win.map(e => e.u)).size;
      const exclusive = S.effects && S.effects[r.u] && S.effects[r.u].emoji === r.txt;
      const scale = Math.min(3.4, (exclusive ? 1.5 : 1) + (count - 1) * 0.1 + (people - 1) * 0.35);
      const el = document.createElement('div'); el.className = 'rx' + (scale >= 2 ? ' big' : '') + (exclusive ? ' rx-ex' : '');
      const dur = 3.4 + Math.random() * 1.2 + (scale - 1) * 0.4;
      el.style.left = (40 + Math.random() * 1460) + 'px'; el.style.setProperty('--s', scale.toFixed(2)); el.style.animationDuration = dur + 's';
      el.innerHTML = `<div class="rx-w" style="animation-duration:${(0.9 + Math.random() * 0.6).toFixed(2)}s"><div class="rx-e">${esc(r.txt)}</div>
        ${count >= 3 ? `<div class="rx-n">x${count}</div>` : `<div class="rx-name" style="background:${uidColor(r.u)}">${esc(playerName(r.u))}</div>`}</div>`;
      layer.appendChild(el); setTimeout(() => el.remove(), dur * 1000 + 200);
      // sounds are throttled per emoji and overall so a reaction storm never turns into noise
      const snd = emojiSoundOf(r.txt, exclusive);
      if (snd && SFX.on) { this.sndAt = this.sndAt || {}; this.sndWin = (this.sndWin || []).filter(x => now - x < 1000);
        if (now - (this.sndAt[r.txt] || 0) > (exclusive ? 250 : 500) && this.sndWin.length < 5) { this.sndAt[r.txt] = now; this.sndWin.push(now); SFX.emoji(snd, parseFloat(el.style.left) / 780 - 1); } }
    }
  },
  cleanup() {
    const now = DB.now(); const o = {};
    for (const [id, s] of Object.entries(S.ink || {})) if (now - (s.e || s.t || 0) > 9000) o['ink/' + id] = null;
    for (const [id, r] of Object.entries(S.reactions || {})) if (now - (r.t || 0) > 15000) o['reactions/' + id] = null;
    if (Object.keys(o).length) DB.update('', o);
  },
  drawOverlay() {
    const cv = $('#ov'); if (!cv) return; const ctx = cv.getContext('2d'); const now = DB.now();
    ctx.clearRect(0, 0, 1600, 900);
    if (S.config.allowDoodle !== false) {
      const broom = (S.stage || {}).phase === 'end';
      for (const s of Object.values(S.ink || {})) { const a = strokeAlpha(s, now) * (broom ? 0.12 : 1); if (a > 0) { ctx.save(); ctx.shadowColor = '#000a'; ctx.shadowBlur = 6; drawStroke(ctx, s, 1600, 900, a); ctx.restore(); } }
    }
    const collab = $('#stageRoot .collab-stage');
    if (collab && this.collabDirty) { this.collabDirty = false; drawStaticCollab($('#stageRoot')); }
    for (const [u, c] of Object.entries(S.cursors || {})) {
      if (!c || now - (c.t || 0) > 2500) continue;
      let x, y;
      if (c.k === 'c') { if (!collab) continue; const ox = collab.offsetLeft + collab.offsetParent.offsetLeft, oy = collab.offsetTop + collab.offsetParent.offsetTop; x = ox + c.x / 1000 * collab.offsetWidth; y = oy + c.y / 1000 * collab.offsetHeight; }
      else { if (S.config.allowDoodle === false) continue; x = c.x / 1000 * 1600; y = c.y / 1000 * 900; }
      const col = uidColor(u); const name = playerName(u);
      ctx.save(); ctx.fillStyle = col; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 4, y + 22); ctx.lineTo(x + 10, y + 15); ctx.lineTo(x + 19, y + 16); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.font = `700 18px ${FB()}`; const w = ctx.measureText(name).width + 16;
      ctx.fillRect(x + 14, y + 20, w, 26); ctx.fillStyle = '#120c1e'; ctx.fillText(name, x + 22, y + 39); ctx.restore();
    }
    if (this.confetti.length) {
      this.confetti = this.confetti.filter(p => p.life-- > 0 && p.y < 950);
      for (const p of this.confetti) { p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore(); }
    }
    const left = updateTimers();
    if (left != null && left <= 5 && left > 0 && left !== this.lastLeft) SFX.tick();
    this.lastLeft = left;
  }
};

/* =====================================================================
   PLAYER VIEW
   ===================================================================== */
const REACTIONS = ['😂', '👏', '🔥', '😮', '😭', '❤️', '🐔', '🤡'];
const APPEAL_REPLIES = [
  'Apelación recibida. Un comité de pollos la revisó y la rechazó.',
  'Tu apelación fue enviada al departamento de QA. Estado: Won\'t fix.',
  'Apelación rechazada por falta de pruebas. Y de ganas.',
  'El jurado se reunió durante 0.3 segundos. Rechazada.',
  'Apelación marcada como duplicada de la del año pasado.',
  'Tu reclamo fue escalado a gerencia. Gerencia es un pollo. Rechazado.'
];
const PlayerView = {
  tab: 'live', built: false, key: null, editingProfile: false, doodleOn: false, pad: null, doodlePad: null, autoSent: false, mirror: null,
  render() {
    if (!S.config.pin) { app.innerHTML = '<div class="boot" style="text-align:center;padding:20px">La ceremonia todavía no está configurada.<br>El host tiene que abrir el panel primero.</div>'; this.built = false; this.key = null; return; }
    const me = S.players[DB.uid];
    if (!me || this.editingProfile) { if (this.key !== 'join') { this.key = 'join'; this.built = false; this.destroyPads(); buildJoin(app, !!me); } return; }
    if (!this.built) this.buildShell();
    this.renderMain();
    this.renderBar();
  },
  destroyPads() { if (this.pad) { this.pad.destroy(); this.pad = null; } },
  buildShell() {
    this.built = true; this.key = null;
    if (this.doodlePad) { this.doodlePad.destroy(); this.doodlePad = null; }
    this.doodleMirror = null;
    app.innerHTML = `<div class="p-wrap"><div class="p-head">${logoSVG(40)}<div class="ttl">${esc(S.config.title || 'Pollo Awards')}</div><button class="chip" id="meChip"></button></div>
      ${DEMO ? '<div class="demo-banner">Modo demo: solo funciona en este navegador</div>' : ''}
      <div class="p-tabs"><button data-tab="live">En vivo</button><button data-tab="shop">Tienda<i class="tab-dot hidden" id="shopDot"></i></button><button data-tab="hall">Salón de la Fama</button></div>
      <div id="ppending"></div><div id="pmain"></div><div class="doodle-box hidden" id="doodleBox"><div class="hint">Dibujá encima de la vista previa y aparece en la pantalla compartida. Se borra solo.</div>
        <div class="doodle-stage"><div id="doodleMirror"></div><canvas id="doodleCv"></canvas></div><div id="doodleTb"></div></div></div>
      <div class="bottom-bar"><div class="inner" id="pbar"></div></div>`;
    $('#meChip').onclick = () => { this.editingProfile = true; this.render(); };
    $$('.p-tabs button').forEach(b => b.onclick = () => { this.tab = b.dataset.tab; this.key = null; this.shopUse = null; this.shopPick = null; if (this.tab === 'shop') this.seenTanda = (S.shop && S.shop.t) || 0; this.render(); });
  },
  renderBar() {
    const me = S.players[DB.uid];
    const chip = `${avatarHTML(DB.uid, 30)}<span>${esc(me.name)}</span>${coinHTML(coinsOf(DB.uid), 's')}`;
    if ($('#meChip')._h !== chip) { $('#meChip')._h = chip; $('#meChip').innerHTML = chip; }
    renderPending(); renderDuelCard(); renderGVanCard();
    $$('.p-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === this.tab));
    const tt = (S.shop && S.shop.t) || 0;
    if (this.seenTanda == null) this.seenTanda = tt;
    if (tt > this.seenTanda && this.tab === 'shop') this.seenTanda = tt;
    if (tt && tt !== this.toastTanda) { if (this.toastTanda != null && this.tab !== 'shop') toast('Llegó una tanda nueva a la tienda', 3500); this.toastTanda = tt; }
    $('#shopDot').classList.toggle('hidden', !(tt > this.seenTanda));
    if (this.logSeen == null) this.logSeen = DB.now();
    const hits = Object.values(S.itemlog || {}).filter(l => l && l.to === DB.uid && l.t > this.logSeen && l.a !== 'nick');
    if (hits.length) {
      this.logSeen = Math.max(...hits.map(l => l.t));
      const l = hits.sort((a, b) => b.t - a.t)[0];
      toast(l.a === 'block' ? `Tu escudo bloqueó un ${SHOP[l.k].name} de ${playerName(l.u)}` : l.a === 'use' && SHOP[l.k] && SHOP[l.k].sab ? `${realName(l.u)} te saboteó: ${SHOP[l.k].name}` : l.a === 'use' ? `${playerName(l.u)} te robó ${l.amt} monedas` : l.a === 'fail' ? `${playerName(l.u)} intentó robarte` : '', 4500);
    }
    const ph = (S.stage || {}).phase;
    const appeal = ['closed', 'reveal', 'guessReveal', 'guessScores'].includes(ph);
    const doodle = S.config.allowDoodle !== false;
    const k = JSON.stringify([appeal, doodle, this.doodleOn, S.effects && S.effects[DB.uid] && S.effects[DB.uid].emoji, reactionEmojis()]);
    const bar = $('#pbar');
    if (bar._k !== k) {
      bar._k = k;
      const mine = S.effects && S.effects[DB.uid] && S.effects[DB.uid].emoji;
      bar.innerHTML = `<div class="emo-row">${mine ? `<button class="react emo exclusive" data-r="${esc(mine)}" title="Tu emoji exclusivo">${esc(mine)}</button>` : ''}${reactionEmojis().map(r => `<button class="react emo" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div>`
        + (appeal ? '<button class="btn red small" data-a="appeal">Apelar resultado</button>' : '')
        + (doodle ? `<button class="btn small ${this.doodleOn ? 'gold' : ''}" data-a="doodle">Garabatear</button>` : '');
      bar.onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.r) { this.react(b.dataset.r); b.classList.remove('tap'); void b.offsetWidth; b.classList.add('tap'); }
        if (b.dataset.a === 'appeal') { DB.txn('appeals', n => (n || 0) + 1); toast(APPEAL_REPLIES[Math.floor(Math.random() * APPEAL_REPLIES.length)], 3600); }
        if (b.dataset.a === 'doodle') { this.doodleOn = !this.doodleOn; this.render(); }
      };
    }
    const box = $('#doodleBox'); const show = doodle && this.doodleOn;
    box.classList.toggle('hidden', !show);
    if (show && !this.doodleMirror) this.doodleMirror = makeMirror($('#doodleMirror'));
    if (show && this.doodleMirror) this.doodleMirror.update();
    if (show && !this.doodlePad) {
      this.doodlePad = syncedPad($('#doodleCv'), 'ink', { bg: null, fade: true, color: '#f5c518', size: 8, cursorKind: 'd' });
      $('#doodleTb').appendChild(padToolbar(this.doodlePad, { eraser: false, clear: false }));
      this.doodlePad.setRemote(S.ink);
      if (!this.inkSub) {
        this.inkSub = sub('ink', 'ink', {}, { silent: true, after: () => this.doodlePad && this.doodlePad.setRemote(S.ink) });
        const loop = () => { const b = $('#doodleBox'); if (this.doodlePad && b && !b.classList.contains('hidden')) this.doodlePad.render(); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
      }
    }
  },
  react: (() => { let last = 0; return txt => { const n = Date.now(); if (n - last < 250) return; last = n; DB.set('reactions/' + newId(), { u: DB.uid, txt, t: DB.now() }); }; })(),
  liveKey() {
    const st = S.stage || {}; const p = st.phase;
    if (p === 'drawing' || p === 'collab') return JSON.stringify([p, st.cat]);
    if (p === 'auctionBid' || p === 'poolAim' || p === 'poolShot') return JSON.stringify([p, st.cat, st.idx]);
    return JSON.stringify([p, st.cat, st.idx, st.t, V.cats, V.results,
      ['gallery', 'guessing', 'guessReveal', 'guessScores', 'voting', 'reveal'].includes(p) ? V.drawings : 0,
      p === 'hall' ? V.hall : 0, p === 'oracle' ? [V.votes, V.guesses] : 0]);
  },
  renderMain() {
    const el = $('#pmain');
    if (this.tab === 'shop') {
      if (this.key !== 'shop') { this.key = 'shop'; this.destroyPads(); this.mirror = null; el._shopH = null; }
      buildShop(el, this);
      return;
    }
    if (this.tab === 'hall') {
      const k = 'hall' + V.hall;
      if (this.key !== k) { this.key = k; this.destroyPads(); el.innerHTML = playerHallHTML(); }
      return;
    }
    const k = this.liveKey();
    if (k !== this.key) { this.key = k; this.destroyPads(); this.mirror = null; this.buildLive(el); }
    this.patchLive(el);
  },
  buildLive(el) {
    const st = S.stage || {}; const cat = curCat(); const p = st.phase;
    this.autoSent = false;
    if (cat && p === 'voting') return buildVoting(el, cat);
    if (cat && p === 'drawing') return buildDrawing(el, cat, this);
    if (cat && p === 'guessing') return buildGuessing(el, cat);
    if (cat && p === 'collab') return buildCollab(el, cat, this);
    if (cat && p === 'auctionBid') return buildBid(el, cat, st.idx);
    if (cat && p === 'poolAim') return buildPoolAim(el, cat, st.idx);
    if (p === 'end') {
      el.innerHTML = `<div class="p-title">Lluvia de monedas</div><div class="p-sub">Cada toque tira una de tus monedas a la pantalla. Que se vea quién es el más generoso.</div>
        <button class="rain-btn" id="rainTap"><span>Tirar moneda</span></button>
        <div class="row" style="gap:8px;margin-top:10px"><button class="btn grow" data-rn="10">Tirar 10</button><button class="btn grow" data-rn="all">Tirarlas todas</button></div>
        <div class="muted" style="margin-top:12px;text-align:center" data-bind="rainme"></div>
        <div data-bind="tossbox"></div>
        <div class="hint" style="margin-top:14px">Tocá <b>Garabatear</b> abajo y barré la montaña con el dedo: lo que toques sale volando.</div>`;
      el.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.th) tossHats(b.dataset.th === 'all' ? 999 : 1); if (b.dataset.ti) tossItem(b.dataset.ti); };
      $('#rainTap').onpointerdown = e => { e.preventDefault(); Rain.tap(1); const b = e.currentTarget; b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); };
      $$('[data-rn]', el).forEach(b => b.onclick = () => Rain.tap(b.dataset.rn === 'all' ? Math.max(0, coinsOf(DB.uid) - Rain.pending) : 10));
      return;
    }
    if (cat && p === 'shopDrop') {
      el.innerHTML = `<div class="p-title">Tanda nueva en la tienda</div><div class="p-sub">Hay stock limitado. Lo que no se compre se queda para después.</div><button class="btn gold big" style="width:100%;margin-top:12px" id="goShop">Abrir la tienda</button>`;
      $('#goShop').onclick = () => { this.tab = 'shop'; this.key = null; this.seenTanda = (S.shop && S.shop.t) || 0; this.render(); };
      return;
    }
    if (cat && p === 'poolShot') {
      el.innerHTML = `<div class="p-title">Ronda ${st.idx}</div><div class="p-sub">Los tiros salieron. Mirá la pantalla o seguilo aquí.</div>
        <canvas class="pool-cv pool-phone" width="1000" height="500" data-me="${esc(DB.uid)}"></canvas><div data-bind="poolme"></div>`;
      return;
    }
    const hints = {
      lobby: 'Ya estás dentro. Esperá a que arranque la ceremonia.',
      intro: 'Nueva categoría', nominee: 'Conociendo a los nominados', summary: 'Ya casi se vota...',
      closed: 'Votación cerrada. <b>Mirá la pantalla.</b>', reveal: 'Revelando resultados', gallery: 'La galería',
      guessReveal: '¿Le atinaste?', guessScores: 'Resultados de la ronda', collabDone: 'Obra terminada',
      memoriam: 'Un momento de silencio', countdown: '', credits: 'Mirá la pantalla. En la tienda podés comprar tu lugar en los créditos.', poolScores: 'Resultados del billar', ranking: '¿Cómo vas? Tu saldo lo ves solo vos, en tu chip de arriba.', auctionReveal: 'Abriendo las ofertas', intro: 'Nueva categoría', slide: '', oracle: 'Premios especiales', hall: 'Salón de la Fama', end: 'Fin de la ceremonia'
    };
    el.innerHTML = `<div class="hint">${hints[p] || ''}</div><div id="pmirror"></div><div id="pextra"></div>`;
    this.mirror = makeMirror($('#pmirror'));
    const extra = $('#pextra');
    if (cat && p === 'memoriam') {
      extra.innerHTML = '<button class="btn big" style="width:100%;margin-top:14px;font-family:Georgia,serif" id="fBtn">Presentar respetos (F)</button>';
      let last = 0;
      $('#fBtn').onclick = () => { if (Date.now() - last < 300) return; last = Date.now(); DB.txn(`respects/${cat.id}/${st.idx}`, n => (n || 0) + 1); };
    }
    if (cat && p === 'auctionReveal') extra.innerHTML = '<div data-bind="aucme"></div>';
    if (cat && p === 'reveal' && isFinalReveal(st)) {
      const v = S.votes && S.votes[cat.id] && S.votes[cat.id][DB.uid]; const res = S.results[cat.id];
      const mine = placeVoters(cat, res).find(x => x.u === DB.uid);
      const won = mine ? `<div class="status-ok">${mine.place === 1 ? 'Tu voto ganó' : `Tu voto quedó en ${mine.place}° lugar`}. Te llevas ${coinHTML(mine.coins, 's')}.</div>` : '';
      if (won) extra.innerHTML = won;
      if (v && v.predict && res) extra.innerHTML = won + `<div class="status-ok" style="${(res.winners || []).includes(v.predict) ? '' : 'border-color:var(--comb);background:#ff5a3622;color:#ffd0c4'}">${(res.winners || []).includes(v.predict) ? `Le atinaste en la quiniela. Ganaste ${coinHTML(oracleCoins(), 's')} y +1 para el Oráculo.` : 'No le atinaste en la quiniela esta vez.'}</div>`;
    }
    if (p === 'oracle' || p === 'end') {
      const o = oracleScores()[DB.uid] || 0, d = detectiveScores()[DB.uid] || 0;
      extra.innerHTML = `<div class="status-ok">Tus puntos: ${o} de quiniela${d ? ` y ${d} de detective` : ''}.</div>`;
    }
  },
  patchLive(el) {
    if (this.mirror) this.mirror.update();
    if ((S.stage || {}).phase === 'end') {
      const hs = hatsOf(DB.uid).length, inv = invOf(DB.uid);
      setBind(el, 'tossbox', hs || inv.length ? `<div class="section-label">Tirá también tus cosas</div>
        ${hs ? `<div class="row" style="gap:8px;align-items:center"><span class="grow">Tu torre: <b>${hs}</b> sombrero${hs === 1 ? '' : 's'}</span><button class="btn small" data-th="1">Tirar el de arriba</button><button class="btn small" data-th="all">Tirar todos</button></div>` : ''}
        ${inv.map(i => `<div class="row" style="gap:8px;align-items:center;margin-top:8px"><span class="sico k-${isSteal(i.k) ? 'steal' : i.k}" style="width:34px;height:34px;font-size:11px;background:var(--sk)">${SHOP_ICON[i.k]}</span><span class="grow">${esc(SHOP[i.k].name)}</span><button class="btn small" data-ti="${i.id}">Tirar</button></div>`).join('')}` : '');
    }
    if ((S.stage || {}).phase === 'end') setBind(el, 'rainme', `Te quedan ${Math.max(0, coinsOf(DB.uid) - Rain.pending)} monedas. Tiraste ${rainTotals()[DB.uid] || 0}.`);
    const st = S.stage || {}; const cat = curCat(); if (!cat) return;
    if (st.phase === 'voting') patchVoting(el, cat);
    if (st.phase === 'drawing') {
      const mine = S.drawings && S.drawings[DB.uid];
      setBind(el, 'dstatus', mine ? '<div class="status-ok">Dibujo entregado. Podés volver a entregarlo mientras quede tiempo.</div>' : '');
      const b = $('[data-act=submit]', el); if (b) b.textContent = mine ? 'Volver a entregar' : 'Entregar dibujo';
    }
    if (st.phase === 'guessing') patchGuessing(el, cat);
    if (st.phase === 'auctionBid') patchBid(el, cat, st.idx);
    if (st.phase === 'poolAim') { const mine = ((poolData(cat.id).shots || {})[st.idx] || {})[DB.uid]; setBind(el, 'aimstatus', mine ? '<div class="status-ok">Tiro guardado. Podés volver a apuntar mientras corra el tiempo.</div>' : ''); }
    if (st.phase === 'poolShot') { const res = (poolData(cat.id).res || {})[st.idx]; const n = res && res.pts ? (res.pts[DB.uid] || 0) : null; const tot = poolTotals(cat.id)[DB.uid] || 0; setBind(el, 'poolme', n === null ? '' : `<div class="status-ok">Esta ronda: ${n > 0 ? '+' : ''}${n}. Total: ${tot} puntos.</div>`); }
    if (st.phase === 'auctionReveal') {
      const it = nomineesOf(cat)[st.idx]; const res = it && S.auction && S.auction[cat.id] && S.auction[cat.id][it.id];
      setBind(el, 'aucme', res && res.winner === DB.uid ? `<div class="status-ok">Ganaste "${esc(it.name)}" por ${res.amt} monedas. ${esc(res.note || '')}</div>` : '');
    }
  }
};

function buildPoolAim(el, cat, r) {
  el.innerHTML = `<div class="p-title">Ronda ${r}: apuntá</div><div class="p-sub">Tocá y arrastrá hacia atrás, como una resortera. Más lejos, más fuerza. Tu bola tiene borde blanco.</div>
    <div class="timer-pill" data-bind="timer"></div><canvas class="pool-aim" width="1000" height="500"></canvas>
    <div class="row" style="margin-top:8px"><button class="btn small" id="aimClear">Borrar tiro</button></div><div data-bind="aimstatus"></div>`;
  const cv = $('canvas', el), ctx = cv.getContext('2d');
  let drag = null, shot = null;
  const tp = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * POOL.W, (e.clientY - b.top) / b.height * POOL.H]; };
  const draw = () => {
    if (!cv.isConnected) return;
    const pd = poolData(cat.id); const start = pd.start && pd.start[r];
    if (start) {
      const sim = poolSimInit(start, null);
      drawPoolTable(ctx, 1000, 500, sim.balls, sim.R, { me: DB.uid, names: true });
      const mineSaved = ((pd.shots || {})[r] || {})[DB.uid];
      const me = sim.balls.find(b => b.u === DB.uid);
      const v = drag ? drag.v : (shot || mineSaved);
      if (me && v) {
        const L = Math.sqrt(v.vx * v.vx + v.vy * v.vy) / POOL.VMAX * 420;
        const sp = Math.sqrt(v.vx * v.vx + v.vy * v.vy) || 1;
        ctx.save(); ctx.setLineDash([10, 10]); ctx.lineWidth = 5; ctx.strokeStyle = '#ffffffcc';
        ctx.beginPath(); ctx.moveTo(me.x, me.y); ctx.lineTo(me.x + v.vx / sp * L, me.y + v.vy / sp * L); ctx.stroke(); ctx.restore();
        if (drag) { ctx.save(); ctx.lineWidth = 4; ctx.strokeStyle = '#ff5a36'; ctx.beginPath(); ctx.moveTo(me.x, me.y); ctx.lineTo(drag.x, drag.y); ctx.stroke(); ctx.restore(); }
      }
      if (!me) { ctx.fillStyle = '#000a'; ctx.fillRect(0, 200, 1000, 100); ctx.fillStyle = '#fff'; ctx.font = `700 34px ${FB()}`; ctx.textAlign = 'center'; ctx.fillText('Entrás en la próxima ronda', 500, 262); }
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  const myBall = () => { const pd = poolData(cat.id); const start = pd.start && pd.start[r]; return start && start.pos && start.pos[DB.uid]; };
  cv.style.touchAction = 'none';
  cv.addEventListener('pointerdown', e => { if (!myBall()) return; cv.setPointerCapture(e.pointerId); const [x, y] = tp(e); drag = { x, y, v: null }; });
  cv.addEventListener('pointermove', e => {
    if (!drag) return; const [x, y] = tp(e); const b = myBall(); if (!b) return;
    const dx = b[0] - x, dy = b[1] - y; const d = Math.sqrt(dx * dx + dy * dy) || 1; const pw = Math.min(1, d / 300);
    drag = { x, y, v: { vx: Math.round(dx / d * pw * POOL.VMAX), vy: Math.round(dy / d * pw * POOL.VMAX) } };
  });
  const end = async () => {
    if (!drag) return; const v = drag.v; drag = null;
    const st = S.stage || {};
    if (st.endsAt && DB.now() > st.endsAt + 1500) { toast('Ya se acabó el tiempo'); return; }
    if (!v || (Math.abs(v.vx) + Math.abs(v.vy) < 40)) return;
    shot = v; await DB.set(`pool/${cat.id}/shots/${r}/${DB.uid}`, v);
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  $('#aimClear', el).onclick = async () => { shot = null; await DB.remove(`pool/${cat.id}/shots/${r}/${DB.uid}`); };
}
function buildBid(el, cat, idx) {
  const it = nomineesOf(cat)[idx]; if (!it) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="p-title">${esc(it.name)}</div><div class="badge" style="font-size:14px;margin:4px 0 8px">${esc(EFFECTS[it.effect || 'custom'])}</div>
    ${it.comment ? `<div class="p-sub">${esc(it.comment)}</div>` : ''}${it.img ? `<div class="mirror" style="aspect-ratio:16/9;margin-bottom:10px"><img ${srcAttr(it.img)} style="width:100%;height:100%;object-fit:contain" alt=""></div>` : ''}
    <div class="timer-pill" data-bind="timer"></div>
    <div class="card" style="margin-top:8px"><div class="row"><div class="grow">Tenés <b data-bind="mycoins"></b></div></div>
      <div class="row" style="margin-top:10px"><input type="number" id="bidAmt" min="0" step="1" inputmode="numeric" class="grow" style="font-size:22px;font-weight:800"></div>
      <div class="row" style="margin-top:8px"><button class="btn small" data-q="10">+10</button><button class="btn small" data-q="25">+25</button><button class="btn small" data-q="50">+50</button><button class="btn small" data-q="all">Todo</button><button class="btn small" data-q="0">0</button></div>
      <button class="btn gold big" style="width:100%;margin-top:12px" id="bidGo">Ofertar</button><div data-bind="bidstatus"></div></div>
    <div class="hint">Nadie ve tu oferta hasta el final. Podés cambiarla mientras corra el tiempo.</div>`;
  const inp = $('#bidAmt', el);
  const mine = S.bids && S.bids[cat.id] && S.bids[cat.id][it.id] && S.bids[cat.id][it.id][DB.uid];
  inp.value = mine ? mine.a : '';
  $$('[data-q]', el).forEach(b => b.onclick = () => {
    const have = coinsOf(DB.uid); const q = b.dataset.q;
    inp.value = q === 'all' ? have : q === '0' ? 0 : Math.min(have, (+inp.value || 0) + (+q));
  });
  $('#bidGo', el).onclick = async () => {
    const st = S.stage || {};
    if (st.endsAt && DB.now() > st.endsAt + 1500) { toast('Ya se cerraron las ofertas'); return; }
    const have = coinsOf(DB.uid); let a = Math.floor(+inp.value || 0);
    if (a < 0) a = 0;
    if (a > have) { toast(`Solo tenés ${have} monedas`); inp.value = have; return; }
    if (a === 0) await DB.remove(`bids/${cat.id}/${it.id}/${DB.uid}`);
    else await DB.set(`bids/${cat.id}/${it.id}/${DB.uid}`, { a, t: DB.now() });
    toast(a ? `Oferta secreta: ${a}` : 'Oferta retirada');
  };
}
function patchBid(el, cat, idx) {
  const it = nomineesOf(cat)[idx]; if (!it) return;
  setBind(el, 'mycoins', `${coinsOf(DB.uid)} monedas`);
  const mine = S.bids && S.bids[cat.id] && S.bids[cat.id][it.id] && S.bids[cat.id][it.id][DB.uid];
  const st = S.stage || {}; const closed = st.endsAt && DB.now() > st.endsAt;
  setBind(el, 'bidstatus', mine ? `<div class="status-ok">Tu oferta secreta: ${mine.a} monedas${closed ? '' : '. Podés cambiarla.'}</div>` : (closed ? '<div class="status-ok" style="border-color:var(--comb);color:#ffd0c4;background:#ff5a3622">Se acabó el tiempo</div>' : ''));
}
// The shop tab: inventory with 2 slots on top, then what is for sale
function buildShop(el, view) {
  const me = DB.uid, inv = invOf(me), coins = coinsOf(me);
  const others = Object.keys(S.players || {}).filter(u => u !== me).sort((a, b) => playerName(a).localeCompare(playerName(b)));
  const slots = range(Math.max(INV_SLOTS, inv.length)).map(i => {
    const it = inv[i];
    if (!it) return '<div class="slot empty"><span>Espacio vacío</span></div>';
    const d = SHOP[it.k], using = view.shopUse === it.id;
    const action = isSteal(it.k) ? `<button class="btn small red" data-use="${it.id}">Usar</button>` : it.k === 'double' || it.k === 'triple' ? `<button class="btn small gold" data-dbl="${it.id}">Activar</button>` : it.k === 'mystery' ? `<button class="btn small gold" data-box="${it.id}">Abrir</button>` : it.k === 'vandal' ? `<button class="btn small red" data-vd="${it.id}">Usar</button>` : it.k === 'gvandal' ? `<button class="btn small red" data-gvd="${it.id}">Usar</button>` : it.k === 'gsteal' || it.k === 'gswap' ? `<button class="btn small red" data-gs="${it.id}">Usar</button>` : '<span class="muted" style="font-size:12px">Activo</span>';
    return `<div class="slot k-${isSteal(it.k) ? 'steal' : it.k}"><div class="sico">${SHOP_ICON[it.k]}</div><div class="grow"><b>${esc(d.name)}</b>${it.ch ? `<div class="muted" style="font-size:12px">${it.ch} carga${it.ch === 1 ? '' : 's'}</div>` : ''}</div>${action}<button class="mini-btn" data-drop="${it.id}">Tirar</button>
      ${using ? `<div class="use-box"><select id="useT"><option value="">Elegí a tu víctima</option>${others.map(u => `<option value="${u}">${esc(playerName(u))}</option>`).join('')}</select><button class="btn red" id="useGo">${esc(d.name)}</button><button class="mini-btn" id="useX">Cancelar</button></div>` : ''}</div>`;
  }).join('');
  // the gift robberies only show up when the event has physical gifts
  const sale = SHOP_SALE.filter(k => (shopStock(k) > 0 || (S.shop && (S.shop.list || []).includes(k))) && (!GIFT_ITEMS.includes(k) || giftList().length));
  const extra = k => {
    if (view.shopPick !== k) return '';
    if (k === 'hat') return `<div class="pick-row">${HATS.map(h => `<button class="pick" data-pk="${esc(h)}">${normHat(h).startsWith('svg:') ? `<img src="${hatURL(normHat(h))}" style="width:34px" alt="">` : esc(h)}</button>`).join('')}</div>`;
    if (SHOP[k].sab) return `<div class="use-box"><select id="sabT"><option value="">Elegí a tu víctima</option>${others.map(u => `<option value="${u}">${esc(playerName(u))}</option>`).join('')}</select>${k === 'sab_nick' ? '<input type="text" id="sabTxt" maxlength="22" placeholder="El apodo">' : ''}<button class="btn red" id="sabGo">${esc(SHOP[k].name)}</button></div>${k === 'sab_hat' ? `<div class="pick-row">${SILLY_HATS.map(h => `<button class="pick ${view.sabHat === h ? 'on' : ''}" data-sh="${esc(h)}">${esc(h)}</button>`).join('')}</div>` : ''}`;
    if (k === 'emoji') { const free = exclusiveEmojis().filter(e => !takenEmojis().includes(e)); return `<div class="pick-row">${free.map(e => `<button class="pick" data-pk="${esc(e)}">${esc(e)}</button>`).join('') || '<span class="muted">Ya no quedan emojis libres</span>'}</div>`; }
    return '';
  };
  const kjCard = sale.includes('kaiju') && typeof Kaiju !== 'undefined' ? Kaiju.shopCard() : '';
  const cards = kjCard + sale.filter(k => k !== 'kaiju').map(k => {
    const n = shopStock(k), pr = shopPrice(k), d = SHOP[k];
    const blocked = !n ? 'Agotado' : pr > coins ? 'No te alcanza' : d.slot && inv.length >= INV_SLOTS ? 'Inventario lleno' : '';
    return `<div class="shop-item ${n ? '' : 'out'}"><div class="sico">${SHOP_ICON[k]}</div><div class="grow"><b>${esc(d.name)}</b><div class="muted" style="font-size:12.5px">${esc(d.desc)}</div><div class="si-meta">${coinHTML(pr, 's')}<span>${n ? `quedan ${n}` : 'agotado'}</span>${d.slot ? '<span>usa 1 espacio</span>' : ''}</div></div>
      <button class="btn small ${blocked ? '' : 'gold'}" data-buy="${k}" ${blocked ? 'disabled' : ''}>${blocked || 'Comprar'}</button>${extra(k)}</div>`;
  }).join('');
  const ef = (S.effects && S.effects[me]) || {};
  const html = `<div class="shop-head"><div>${avatarHTML(me, 54)}</div><div class="grow"><div class="p-title" style="margin:0">Tienda</div><div class="muted">Tenés ${coinHTML(coins, 's')} (solo vos lo ves)</div></div></div>
    <div class="section-label">Tu inventario (${inv.length}/${INV_SLOTS})</div>${inv.length > INV_SLOTS ? '<div class="hint">Te pasaste de espacios por lo que ganaste en la subasta. No podés comprar objetos que ocupen espacio hasta que uses o tires algo.</div>' : ''}<div class="slots">${slots}</div>
    ${activeMult(me) ? `<div class="status-ok">${multText(activeMult(me))}</div>` : ''}
    ${giftShopHTML(coins)}
    ${catsSorted().some(c => c.type === 'credits') ? `<div class="section-label">Salí en los créditos</div><div class="duel-box"><input type="text" id="crRole" maxlength="40" placeholder="Cargo (por ejemplo: Aguatero oficial)">
      <input type="text" id="crName" maxlength="40" placeholder="Nombre" style="margin-top:6px"><button class="btn gold" id="crGo" style="width:100%;margin-top:8px" ${coins < creditPrice() ? 'disabled' : ''}>${coins < creditPrice() ? 'No te alcanza' : `Comprar por ${creditPrice()}`}</button>
      <div class="muted" style="font-size:12px;margin-top:6px">Sin límite: cada crédito cuesta ${creditPrice()}. Sale mezclado con los oficiales.</div></div>` : ''}
    <div class="section-label">Duelo de piedra, papel o tijera</div>
    ${myDuel() ? '<div class="hint">Tenés un duelo en curso arriba.</div>' : `<div class="duel-box"><div class="row" style="gap:6px"><select id="duelT" class="grow"><option value="">A quién retás</option>${others.map(u => `<option value="${u}">${esc(playerName(u))}</option>`).join('')}</select><input type="number" id="duelAmt" min="10" step="5" value="20" style="width:84px"></div><button class="btn red small" style="width:100%;margin-top:8px" id="duelGo">Retar a duelo</button><div class="muted" style="font-size:12px;margin-top:6px">Los dos ponen lo mismo y el que gana se lleva todo. Tres empates seguidos y nadie pierde.</div></div>`}
    <div class="section-label">A la venta${S.shop && S.shop.tanda ? ` (tanda ${S.shop.tanda})` : ''}</div>
    ${sale.length ? `<div class="shop-list">${cards}</div>` : '<div class="hint">La tienda abre con la primera tanda. Atento a la pantalla.</div>'}
    <p class="muted" style="font-size:12.5px;margin-top:12px">Los precios suben mientras más objetos de ese tipo haya en juego y más monedas tenga la gente.</p>`;
  if (el._shopH === html) return; // nothing visible changed: keep the DOM so taps never land on a node being replaced
  el._shopH = html; el.innerHTML = html;
  const sel = $('#useT', el); if (sel) { sel.value = view.useT || ''; sel.onchange = () => { view.useT = sel.value; }; }
  const dt = $('#duelT', el); if (dt) { dt.value = view.duelT || ''; dt.onchange = () => { view.duelT = dt.value; }; }
  const st_ = $('#sabT', el); if (st_) { st_.value = view.sabT || ''; st_.onchange = () => { view.sabT = st_.value; }; }
  const sx = $('#sabTxt', el); if (sx) { sx.value = view.sabTxt || ''; sx.oninput = () => { view.sabTxt = sx.value; }; }
  for (const k of ['crRole', 'crName']) { const i = $('#' + k, el); if (i) { i.value = view[k] || ''; i.oninput = () => { view[k] = i.value; }; } }
  let busy = false;
  el.onclick = async e => {
    const b = e.target.closest('button'); if (!b || busy) return;
    const run = async f => { busy = true; b.disabled = true; try { await f(); } finally { busy = false; el._shopH = null; scheduleRender(); } };
    if (b.dataset.kpot) return run(() => Kaiju.contribute(+b.dataset.kpot));
    if (b.dataset.gift) return run(() => buyGift(b.dataset.gift));
    if (b.id === 'crGo') return run(async () => { if (await buyCredit(view.crRole, view.crName)) { view.crRole = ''; view.crName = ''; } });
    if (b.id === 'duelGo') { const to = $('#duelT').value, a = $('#duelAmt').value; view.duelT = ''; return run(() => challenge(to, a)); }
    if (b.dataset.sh) { view.sabHat = b.dataset.sh; el._shopH = null; return scheduleRender(); }
    if (b.id === 'sabGo') { const to = $('#sabT').value; if (!to) return toast('Elegí a alguien'); const k = view.shopPick, txt = ($('#sabTxt') || {}).value || ''; view.shopPick = null; view.sabT = ''; view.sabTxt = ''; return run(() => buyItem(k, { to, txt, h: view.sabHat })); }
    if (b.dataset.buy) { const k = b.dataset.buy; if (k === 'hat' || k === 'emoji' || SHOP[k].sab) { view.shopPick = view.shopPick === k ? null : k; el._shopH = null; return scheduleRender(); } return run(() => buyItem(k)); }
    if (b.dataset.pk) { const k = view.shopPick; view.shopPick = null; return run(() => buyItem(k, b.dataset.pk)); }
    if (b.dataset.drop) { if (!confirm('¿Tirar este objeto? No te devuelven nada.')) return; return run(() => dropItem(b.dataset.drop)); }
    if (b.dataset.dbl) return run(() => useDouble(b.dataset.dbl));
    if (b.dataset.box) return run(() => openMystery(b.dataset.box));
    if (b.dataset.vd) return run(() => useVandal(b.dataset.vd));
    if (b.dataset.gvd) return run(() => useGVandal(b.dataset.gvd));
    if (b.dataset.gs) return giftStealModal(b.dataset.gs);
    if (b.dataset.use) { view.shopUse = b.dataset.use; el._shopH = null; return scheduleRender(); }
    if (b.id === 'useX') { view.shopUse = null; el._shopH = null; return scheduleRender(); }
    if (b.id === 'useGo') { const t = $('#useT').value; view.useT = ''; if (!t) return toast('Elegí a alguien'); const id = view.shopUse; view.shopUse = null; return run(() => useSteal(id, t)); }
  };
}
// A duel in progress stays pinned at the top of the phone, whatever tab is open
function renderDuelCard() {
  let box = $('#pduel'); if (!box) { const pp = $('#ppending'); if (!pp) return; box = document.createElement('div'); box.id = 'pduel'; pp.parentNode.insertBefore(box, pp); }
  const d = myDuel();
  const iAmA = d && d.a === DB.uid, rival = d && (iAmA ? d.b : d.a), mine = d && (iAmA ? d.pa : d.pb);
  const late = d && d.st === 'fight' && mine && !(iAmA ? d.pb : d.pa) && DB.now() - (d.ft || 0) > 25000;
  const k = d ? JSON.stringify([d.id, d.st, d.round, mine, late, playerName(rival)]) : '';
  if (box._k === k) return; box._k = k;
  if (!d) { box.innerHTML = ''; return; }
  if (d.st === 'open' && !iAmA && box._toasted !== d.id) { box._toasted = d.id; toast(`${playerName(rival)} te retó a duelo`, 3000); try { navigator.vibrate && navigator.vibrate(200); } catch (e) { /* no vibration */ } }
  if (d.st === 'open') box.innerHTML = iAmA ? `<div class="card pend duel"><b>Retaste a ${esc(playerName(rival))}</b> por ${d.amt} monedas. Esperando respuesta...</div>`
    : `<div class="card pend duel"><b>${esc(playerName(rival))} te retó a duelo</b> por ${d.amt} monedas. Piedra, papel o tijera.<div class="row" style="gap:8px;margin-top:10px"><button class="btn red grow" data-dy="1">Aceptar</button><button class="btn grow" data-dy="0">Sacarle el cuerpo</button></div></div>`;
  else box.innerHTML = `<div class="card pend duel"><b>Duelo contra ${esc(playerName(rival))}</b> por ${d.amt}${(d.round || 1) > 1 ? ` (desempate ${d.round})` : ''}<div class="rps">${Object.entries(RPS).map(([m, n]) => `<button class="btn ${mine === m ? 'gold' : ''}" data-rps="${m}" ${mine ? 'disabled' : ''}>${n}</button>`).join('')}</div>
    <div class="muted" style="font-size:13px">${mine ? `Elegiste ${RPS[mine]}. Esperando a ${esc(playerName(rival))}...` : 'Elegí rápido. Tu rival no ve tu jugada.'}</div>${late ? '<button class="btn gold small" style="margin-top:8px" data-claim="1">No eligió a tiempo: reclamar victoria</button>' : ''}</div>`;
  box.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.dy) answerDuel(d.id, b.dataset.dy === '1');
    if (b.dataset.rps) pickDuel(d.id, b.dataset.rps);
    if (b.dataset.claim) resolveDuel(d.id, true);
  };
}
// A prize that needs a choice from the winner (robbery, vandalism) stays pinned on their phone until done
let pendingKey = null;
function renderPending() {
  const box = $('#ppending'); if (!box) return;
  const all = (S.effects && S.effects[DB.uid] && S.effects[DB.uid].pending) || null;
  const pend = all ? (all.type ? all : all[['steal', 'vandal', 'gvandal', 'hat', 'emoji'].find(t => all[t])]) : null;
  const k = pend ? JSON.stringify(pend) + (pend.type === 'emoji' ? takenEmojis().join('') : '') : '';
  if (k === pendingKey) return; pendingKey = k;
  if (box._pad) { box._pad.destroy(); box._pad = null; }
  if (!pend) { box.innerHTML = ''; return; }
  const others = Object.keys(S.players || {}).filter(u => u !== DB.uid).sort((a, b) => playerName(a).localeCompare(playerName(b)));
  const opts = others.map(u => `<option value="${esc(u)}">${esc(playerName(u))}</option>`).join('');
  if (pend.type === 'hat' || pend.type === 'emoji') {
    const isHat = pend.type === 'hat';
    const list = isHat ? HATS : exclusiveEmojis().filter(e => !takenEmojis().includes(e));
    box.innerHTML = `<div class="card pend"><div class="p-title">${isHat ? 'Elegí tu sombrero' : 'Elegí tu emoji exclusivo'}</div>
      <div class="p-sub">${isHat ? 'Lo vas a llevar encima de tu avatar toda la noche, en todas las pantallas.' : 'Solo vos lo vas a poder mandar como reacción. Los que ya tienen dueño no aparecen.'}</div>
      <div class="pick-grid">${list.map(e => `<button class="react emo" data-pick="${esc(e)}">${e.startsWith('svg:') ? `<img src="${hatURL(e)}" style="height:36px;pointer-events:none" alt="">` : esc(e)}</button>`).join('')}</div></div>`;
    $$('[data-pick]', box).forEach(b => b.onclick = async () => {
      const v = b.closest('[data-pick]').dataset.pick;
      if (!isHat && takenEmojis().includes(v)) return toast('Alguien te lo ganó. Elegí otro.');
      await DB.update(`effects/${DB.uid}`, isHat ? { [`hats/${newId()}`]: { h: v, t: DB.now() }, [`pending/${pend.type}`]: null } : { [pend.type]: v, [`pending/${pend.type}`]: null });
      await announce(isHat ? `${playerName(DB.uid)} estrena ${HAT_NAMES[v] || 'sombrero: ' + v}` : `${playerName(DB.uid)} ahora tiene su emoji exclusivo: ${v}`);
      toast(isHat ? 'Sombrero puesto' : 'Emoji exclusivo activado');
    });
    return;
  }
  if (pend.type === 'steal') {
    box.innerHTML = `<div class="card pend"><div class="p-title">Ganaste un robo</div><div class="p-sub">Elegí a quién robarle 30 monedas. Si tiene escudo, te quedás sin nada.</div>
      <select id="stealT"><option value="">Elegí a tu víctima</option>${opts}</select><button class="btn red big" style="width:100%;margin-top:10px" id="stealGo">Robar</button></div>`;
    $('#stealGo').onclick = async () => {
      const t = $('#stealT').value; if (!t) return toast('Elegí a alguien');
      const got = await doSteal(t); toast(got ? `Le robaste ${got} monedas a ${playerName(t)}` : `${playerName(t)} tenía escudo. Nada.`, 3500);
    };
  }
  if (pend.type === 'gvandal') {
    box.innerHTML = `<div class="card pend"><div class="p-title">Vandalismo grupal</div><div class="p-sub">Elegí a la víctima. Cuando empiece, todos van a tener 30 segundos para dibujarle encima y le va a quedar así por ${GVAN_VOTES} votaciones.</div>
      <select id="gvT"><option value="">Elegí a tu víctima</option>${opts}</select><button class="btn red big" style="width:100%;margin-top:10px" id="gvGo">Empezar (30 s)</button></div>`;
    $('#gvGo').onclick = async () => { const t = $('#gvT').value; if (!t) return toast('Elegí a alguien'); await startGVandal(t); };
    return;
  }
  if (pend.type === 'vandal') {
    box.innerHTML = `<div class="card pend"><div class="p-title">Vandalizá un avatar</div><div class="p-sub">Elegí a alguien y dibujale encima. Se le va a ir borrando solo en unos 12 minutos.</div>
      <select id="vanT"><option value="">Elegí a tu víctima</option>${opts}</select>
      <div class="pad-wrap" style="width:240px;margin:12px auto 0"><canvas style="aspect-ratio:1"></canvas></div><div id="vanTb"></div>
      <button class="btn red big" style="width:100%;margin-top:10px" id="vanGo">Guardar el vandalismo</button></div>`;
    const pad = new Pad($('canvas', box), { size: 14, color: '#e63946' }); box._pad = pad;
    $('#vanTb').appendChild(padToolbar(pad, { clearLabel: 'Borrar' }));
    $('#vanT').onchange = () => {
      const t = $('#vanT').value; pad.local = []; pad.bgImg = null; pad.render();
      if (!t) return;
      let av = S.players[t] && S.players[t].avatar;
      if (!av) { // no drawn avatar: vandalize their initials circle instead
        const c = document.createElement('canvas'); c.width = c.height = 200; const x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, 200, 200); x.fillStyle = uidColor(t); x.beginPath(); x.arc(100, 100, 96, 0, Math.PI * 2); x.fill();
        x.fillStyle = '#120c1e'; x.font = `800 80px ${FB()}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(initials(playerName(t)), 100, 106);
        av = c.toDataURL('image/png');
      }
      const img = new Image(); img.onload = () => { pad.bgImg = img; pad.render(); }; img.src = av;
    };
    $('#vanGo').onclick = async () => {
      const t = $('#vanT').value; if (!t) return toast('Elegí a alguien');
      if (!pad.local.length) return toast('Dibujale algo primero');
      const bg = pad.bgImg, fill = pad.o.bg; pad.bgImg = null; pad.o.bg = null;
      const layer = pad.toDataURL(200, 200, 'image/png'); pad.bgImg = bg; pad.o.bg = fill;
      await DB.set(`players/${t}/vandal/${newId()}`, { img: layer, by: DB.uid, t: DB.now() });
      await DB.remove(`effects/${DB.uid}/pending/vandal`);
      await announce(`${playerName(DB.uid)} vandalizó el avatar de ${playerName(t)}`);
      toast('Vandalismo guardado');
    };
  }
}
function buildJoin(el, editing) {
  const prev = S.players[DB.uid] || (() => { try { return JSON.parse(localStorage.getItem('pollo_profile') || 'null'); } catch { return null; } })() || {};
  el.innerHTML = `<div class="p-wrap"><div class="join-card card"><div class="row">${logoSVG(56)}<div><div class="display" style="color:var(--gold);font-size:24px">${esc(S.config.title || 'Pollo Awards')}</div>
    <div class="muted">${editing ? 'Editá tu perfil' : 'Armá tu perfil para votar y jugar'}</div></div></div>
    ${DEMO ? '<div class="demo-banner" style="margin-top:12px">Modo demo: solo funciona en este navegador</div>' : ''}
    <label class="field"><span>Nombre o apodo</span><input type="text" id="jName" maxlength="24" placeholder="Como querés que te llamen"></label>
    <div class="section-label">Tu avatar (opcional)</div><p class="muted" style="font-size:14px;margin:0 0 8px">Dibujalo, o subí una imagen y dibujale encima. Un PNG con fondo transparente queda sobre blanco.</p>
    <div class="pad-wrap" id="jPadWrap"><canvas></canvas></div>
    <div class="row" style="margin-top:8px"><button class="btn small" id="jImg">Subir imagen</button><button class="btn small" id="jImgX">Quitar imagen</button></div><div id="jTb"></div>
    <div class="row" style="margin-top:12px">${editing ? '<button class="btn" id="jCancel">Cancelar</button>' : ''}<button class="btn gold big grow" id="jGo">${editing ? 'Guardar' : 'Entrar'}</button></div></div></div>`;
  $('#jName').value = prev.name || '';
  const cv = $('.pad-wrap canvas', el); cv.style.aspectRatio = '1';
  const pad = new Pad(cv, { size: 30, color: '#1b1b1f' });
  if (prev.avatar) { const img = new Image(); img.onload = () => { pad.bgImg = img; pad.render(); }; img.src = prev.avatar; }
  $('#jTb').appendChild(padToolbar(pad, { clearLabel: 'Borrar todo' }));
  const useFile = async f => {
    if (!f || !f.type.startsWith('image/')) return;
    const url = await fileToDataURL(f, 480, 0.9, f.type !== 'image/jpeg');
    const img = new Image(); img.onload = () => { pad.bgImg = img; pad.render(); }; img.src = url;
  };
  $('#jImg').onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => useFile(i.files[0]); i.click(); };
  $('#jImgX').onclick = () => { pad.bgImg = null; pad.render(); };
  const wrap = $('#jPadWrap');
  wrap.addEventListener('dragover', e => e.preventDefault());
  wrap.addEventListener('drop', e => { e.preventDefault(); useFile(e.dataTransfer.files[0]); });
  const onPaste = e => {
    if (pad.dead) { document.removeEventListener('paste', onPaste); return; }
    const it = [...(e.clipboardData && e.clipboardData.items || [])].find(i => i.type.startsWith('image/'));
    if (it) { e.preventDefault(); useFile(it.getAsFile()); }
  };
  document.addEventListener('paste', onPaste);
  const go = async () => {
    const name = $('#jName').value.trim();
    if (!name) { toast('Poné tu nombre'); $('#jName').focus(); return; }
    const avatar = pad.isEmpty() ? '' : pad.toDataURL(200, 200, 'image/jpeg', 0.85);
    const data = { name, avatar, seen: DB.now(), t: (S.players[DB.uid] && S.players[DB.uid].t) || DB.now() };
    localStorage.setItem('pollo_profile', JSON.stringify({ name, avatar }));
    await DB.set('players/' + DB.uid, data);
    PlayerView.editingProfile = false; PlayerView.key = null; PlayerView.built = false;
    pad.destroy();
  };
  $('#jGo').onclick = go;
  $('#jName').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  if (editing) $('#jCancel').onclick = () => { PlayerView.editingProfile = false; PlayerView.key = null; PlayerView.built = false; pad.destroy(); PlayerView.render(); };
}

function buildVoting(el, cat) {
  const cs = candidates(cat);
  el.innerHTML = `<div class="p-title">${esc(cat.title)}</div><div class="p-sub">Elige tu voto y quién crees que va a ganar (quiniela). Pueden ser la misma opción: usa "Las dos".</div>
    <div class="cands">${cs.map(c => {
      const own = cat.type === 'draw' && c.id === DB.uid;
      return `<div class="cand" data-id="${esc(c.id)}"><div class="ci">${imgBox(himg(c)[0], c.name, cardFit(himg(c)[1]))}</div><div class="cn">${esc(own ? 'Tu dibujo' : candLabel(cat, c, false))}</div>
        <div class="cb"><button data-act="pick" ${own ? 'disabled' : ''}>Mi voto</button><button data-act="predict">Va a ganar</button><button data-act="both" ${own ? 'disabled' : ''} title="Votar por esta opción y ponerla en la quiniela a la vez">Las dos</button></div></div>`;
    }).join('') || '<div class="muted">No hay nominados.</div>'}</div><div data-bind="vstatus"></div><div data-bind="vmult"></div>
    <div class="bet-box"><div class="section-label" style="margin-top:0">Apuesta de monedas (opcional)</div>
      <div class="muted" style="font-size:12.5px">El pozo se lo reparten los que le atinen al ganador, según cuánto apostó cada uno. Mientras menos gente le apueste al ganador, más paga.</div>
      <div class="row" style="gap:6px;margin-top:8px"><select id="betPick" class="grow">${cs.map(c => `<option value="${esc(c.id)}">${esc(cat.type === 'draw' && c.id === DB.uid ? 'Tu dibujo' : candLabel(cat, c, false))}</option>`).join('')}</select><input type="number" id="betAmt" min="5" step="5" value="10" style="width:84px"></div>
      <div class="row" style="gap:6px;margin-top:8px"><button class="btn gold small grow" id="betGo">Apostar</button><button class="btn small" id="betX">Quitar apuesta</button></div><div data-bind="betstatus"></div></div>`;
  el.addEventListener('click', e => { const b = e.target.closest('[data-vm]'); if (b && !b.disabled) { b.disabled = true; useDouble(b.dataset.vm).finally(() => { b.disabled = false; }); } });
  $('#betGo', el).onclick = () => placeBet(cat, $('#betPick', el).value, $('#betAmt', el).value);
  $('#betX', el).onclick = () => cancelBet(cat);
  $('.cands', el).onclick = e => {
    const b = e.target.closest('button[data-act]'); if (!b || b.disabled) return;
    const id = b.closest('.cand').dataset.id;
    DB.update(`votes/${cat.id}/${DB.uid}`, b.dataset.act === 'both' ? { pick: id, predict: id, t: DB.now() } : { [b.dataset.act]: id, t: DB.now() });
  };
}
function patchVoting(el, cat) {
  const v = (S.votes && S.votes[cat.id] && S.votes[cat.id][DB.uid]) || {};
  $$('.cand', el).forEach(c => {
    const id = c.dataset.id;
    c.classList.toggle('pick', v.pick === id); c.classList.toggle('pred', v.predict === id);
    $('[data-act=pick]', c).classList.toggle('on', v.pick === id); $('[data-act=predict]', c).classList.toggle('on', v.predict === id); $('[data-act=both]', c).classList.toggle('on', v.pick === id && v.predict === id);
  });
  const msg = v.pick && v.predict ? 'Listo. Voto y quiniela guardados. Puedes cambiarlos hasta que cierre.' : v.pick ? 'Voto guardado. Te falta la quiniela.' : v.predict ? 'Quiniela guardada. Te falta votar.' : '';
  setBind(el, 'vstatus', msg ? `<div class="status-ok">${msg}</div>` : '');
  { const m = activeMult(DB.uid), mine = invOf(DB.uid).filter(i => i.k === 'double' || i.k === 'triple');
    setBind(el, 'vmult', m ? `<div class="status-ok">${multText(m)}</div>` : mine.length ? `<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">${mine.map(i => `<button class="btn small gold grow" data-vm="${i.id}">Usar ${i.k === 'triple' ? 'voto triple' : 'voto doble'} aquí</button>`).join('')}</div>` : ''); }
  const bt = betsOf(cat.id)[DB.uid], bc = bt && candidates(cat).find(c => c.id === bt.pick);
  setBind(el, 'betstatus', `<div class="muted" style="margin-top:8px;font-size:13px">${bt ? `Apostaste <b>${bt.a}</b> a <b>${esc(bc ? bc.name : '')}</b>. ` : ''}Pozo actual: <b>${betPot(cat.id)}</b> monedas de ${Object.keys(betsOf(cat.id)).length} apostadores.</div>`);
}
function buildDrawing(el, cat, view) {
  el.innerHTML = `<div class="p-title">${esc(cat.title)}</div><div class="p-sub" style="font-size:18px;color:var(--text)">${esc(cat.prompt || '')}</div>
    <div class="timer-pill" data-bind="timer"></div><div class="pad-wrap"><canvas style="aspect-ratio:4/3"></canvas></div><div id="dTb"></div>
    <button class="btn gold big" style="width:100%;margin-top:6px" data-act="submit">Entregar dibujo</button><div data-bind="dstatus"></div>
    ${cat.type === 'guess' ? '<div class="hint">Nadie va a saber que es tuyo. O eso creés.</div>' : ''}`;
  const pad = new Pad($('canvas', el), { size: 14 });
  view.pad = pad;
  $('#dTb').appendChild(padToolbar(pad));
  const submit = async (auto) => {
    if (pad.isEmpty()) { if (!auto) toast('El lienzo está vacío'); return; }
    await DB.set(`drawings/${cat.id}/${DB.uid}`, { img: pad.toDataURL(800, 600, 'image/jpeg', 0.8), t: (S.drawings[DB.uid] && S.drawings[DB.uid].t) || DB.now() });
    toast(auto ? 'Se acabó el tiempo. Entregamos lo que tenías.' : 'Dibujo entregado');
  };
  $('[data-act=submit]', el).onclick = () => submit(false);
  const timer = setInterval(() => {
    if (pad.dead) { clearInterval(timer); return; }
    const st = S.stage || {};
    if (st.endsAt && DB.now() >= st.endsAt && !view.autoSent) { view.autoSent = true; if (!(S.drawings && S.drawings[DB.uid]) || !pad.isEmpty()) submit(true); }
  }, 500);
}
function buildGuessing(el, cat) {
  const ds = drawingsList(S.drawings).filter(d => d.uid !== DB.uid);
  const opts = drawingsList(S.drawings).map(d => d.uid).filter(u => u !== DB.uid);
  el.innerHTML = `<div class="p-title">${esc(cat.title)}</div><div class="p-sub">¿Quién dibujó cada uno? Tu propio dibujo no aparece.</div>
    <div class="cands" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">${ds.map(d => `<div class="cand"><div class="ci" style="background:#fff">${imgBox(d.img, 'Dibujo')}</div>
      <div class="cn">Dibujo ${d.n}</div><div style="padding:0 8px 8px"><select data-owner="${esc(d.uid)}"><option value="">Elegí sospechoso</option>${opts.map(u => `<option value="${esc(u)}">${esc(playerName(u))}</option>`).join('')}</select></div></div>`).join('') || '<div class="muted">No hay dibujos para adivinar.</div>'}</div>
    <div data-bind="gstatus"></div>`;
  $$('select', el).forEach(s => s.onchange = () => DB.set(`guesses/${cat.id}/${DB.uid}/${s.dataset.owner}`, s.value || null));
}
function patchGuessing(el, cat) {
  const mine = (S.guesses && S.guesses[cat.id] && S.guesses[cat.id][DB.uid]) || {};
  let n = 0; const sel = $$('select[data-owner]', el);
  sel.forEach(s => { const v = mine[s.dataset.owner] || ''; if (document.activeElement !== s && s.value !== v) s.value = v; if (v) n++; });
  setBind(el, 'gstatus', sel.length ? `<div class="status-ok">${n} de ${sel.length} sospechosos asignados</div>` : '');
}
function buildCollab(el, cat, view) {
  el.innerHTML = `<div class="p-title">${esc(cat.title)}</div><div class="p-sub" style="font-size:18px;color:var(--text)">${esc(cat.prompt || '')}</div>
    <div class="timer-pill" data-bind="timer"></div><div class="pad-wrap"><canvas style="aspect-ratio:16/9"></canvas></div><div id="cTb"></div>
    <div class="hint">Todos dibujan en el mismo lienzo. Limpiar solo borra lo tuyo.</div>`;
  const pad = syncedPad($('canvas', el), 'collab/' + cat.id, { cursorKind: 'c', size: 14 });
  view.pad = pad; pad.setRemote(S.collab);
  const upd = () => { if (pad.dead) collabListeners.delete(upd); else pad.setRemote(S.collab); };
  collabListeners.add(upd);
  $('#cTb').appendChild(padToolbar(pad, { clearLabel: 'Borrar lo mío' }));
}
function playerHallHTML() {
  const by = {};
  hallEntries().forEach(e => { (by[e.year] = by[e.year] || []).push(e); });
  const years = Object.keys(by).sort((a, b) => b - a);
  if (!years.length) return '<div class="hint">El Salón de la Fama está vacío.</div>';
  return years.map(y => `<div class="section-label" style="color:var(--comb);font-size:18px">${y}</div>${by[y].map(e => `<div class="card" style="padding:12px 14px;margin-bottom:8px;display:flex;gap:12px;align-items:center">
    ${e.img ? `<img ${srcAttr(e.img)} style="width:64px;height:52px;object-fit:cover;border-radius:8px" alt="">` : ''}<div><div class="muted" style="font-weight:600">${esc(e.title)}</div>
    <div style="font-weight:800;color:var(--gold);font-size:18px">${esc(e.winner || 'Por definir')}</div></div></div>`).join('')}`).join('');
}

/* =====================================================================
   PHYSICAL GIFTS: real presents handed out in person. They can be sold in the shop,
   come out of the mystery box, or be an auction item (effect "Regalo físico").
   ===================================================================== */
function giftList() { return Object.entries(S.gifts || {}).filter(([, g]) => g && g.name).map(([id, g]) => ({ id, ...g, left: g.left == null ? +g.qty || 0 : +g.left })).sort((a, b) => (a.t || 0) - (b.t || 0)); }
function giftsFor(where) { return giftList().filter(g => g.left > 0 && (where === 'box' ? g.box : +g.price > 0)); }
// takes one unit with a transaction so two people never get the last one
async function takeGift(cands) {
  for (const g of cands.slice().sort(() => Math.random() - 0.5)) {
    const r = await DB.txn(`gifts/${g.id}/left`, v => { const n = v == null ? +g.qty || 0 : +v; return n > 0 ? n - 1 : undefined; });
    if (r && r.committed) return g;
  }
  return null;
}
async function buyGift(id) {
  const g = giftList().find(x => x.id === id); if (!g || !(+g.price > 0)) return;
  if (coinsOf(DB.uid) < +g.price) return toast('No te alcanza');
  if (!confirm(`¿Comprar "${g.name}" por ${g.price} monedas? Es un regalo de verdad y te lo entregan en persona.`)) return;
  const got = await takeGift([g]); if (!got) return toast('Se acabó, alguien te ganó el último');
  await DB.update('', { ['ledger/' + newId()]: { u: DB.uid, amt: -(+g.price), why: 'Regalo: ' + g.name, t: DB.now() }, ['giftlog/' + newId()]: { u: DB.uid, gift: g.id, name: g.name, img: g.img || '', src: 'tienda', t: DB.now() } });
  announce(`${playerName(DB.uid)} compró un regalo de verdad: ${g.name}`);
  toast('¡Es tuyo! Reclamalo con el host');
}
// gifts that can still be stolen: won but not handed out yet
function stealableGifts() { return Object.entries(S.giftlog || {}).filter(([, x]) => x && !x.done && x.u).map(([id, x]) => ({ id, ...x })); }
function giftStealModal(slotId) {
  const me = DB.uid, it = invOf(me).find(i => i.id === slotId); if (!it) return;
  const swap = it.k === 'gswap', list = stealableGifts().filter(g => g.u !== me);
  if (!list.length) return toast('Nadie tiene regalos sin entregar para robar. Guardalo para después.', 4000);
  const others = Object.keys(S.players || {}).filter(u => u !== me);
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" style="max-width:440px"><div class="display" style="color:var(--gold);font-size:22px">${swap ? 'Regalo cruzado' : 'Robo de regalo'}</div>
    <p class="muted">${swap ? 'Elegí qué regalo se mueve y quién se lo queda.' : 'Elegí qué regalo te llevás.'}</p>
    <label class="field"><span>Regalo</span><select id="gsGift">${list.map(g => `<option value="${g.id}">${esc(g.name)}, de ${esc(realName(g.u))}</option>`).join('')}</select></label>
    ${swap ? `<label class="field"><span>Se lo das a</span><select id="gsTo"></select></label>` : ''}
    <div class="row" style="justify-content:flex-end;gap:8px;margin-top:10px"><button class="btn" data-x>Cancelar</button><button class="btn red" data-ok>${swap ? 'Cruzar regalo' : 'Robarlo'}</button></div></div>`;
  document.body.appendChild(bg);
  const fillTo = () => { const sel = $('#gsTo', bg); if (!sel) return; const g = list.find(x => x.id === $('#gsGift', bg).value); sel.innerHTML = others.filter(u => u !== g.u).map(u => `<option value="${u}">${esc(realName(u))}</option>`).join(''); };
  fillTo(); $('#gsGift', bg).onchange = fillTo;
  bg.onclick = async e => {
    if (e.target === bg || e.target.dataset.x !== undefined) return bg.remove();
    if (e.target.dataset.ok === undefined) return;
    const gid = $('#gsGift', bg).value, to = swap ? $('#gsTo', bg).value : me;
    if (!to) return toast('Elegí a quién se lo das');
    e.target.disabled = true; bg.remove();
    await useGiftSteal(slotId, gid, to);
  };
}
async function useGiftSteal(slotId, gid, to) {
  const me = DB.uid, it = invOf(me).find(i => i.id === slotId); if (!it) return;
  const g = (S.giftlog || {})[gid]; if (!g || g.done) return toast('Ese regalo ya no se puede robar');
  const from = g.u; if (from === to) return;
  await DB.remove(`effects/${me}/inv/${slotId}`);
  const sh = await tryShield(from);
  if (sh) {
    await logItem({ u: me, k: it.k, a: 'block', to: from });
    return announce(`${playerName(me)} quiso ${it.k === 'gswap' ? 'cruzar' : 'robarse'} el regalo de ${playerName(from)}, pero su escudo lo protegió${sh.left == null ? '' : sh.left ? ` (le quedan ${sh.left})` : ' (se rompió)'}`);
  }
  // a transaction on the owner, so two thieves at once never both get it
  const r = await DB.txn(`giftlog/${gid}/u`, cur => cur === from ? to : undefined);
  if (!(r && r.committed)) return toast('Alguien se te adelantó con ese regalo');
  await logItem({ u: me, k: it.k, a: 'use', to: from });
  announce(it.k === 'gswap' ? `¡Caos! ${playerName(me)} le quitó "${g.name}" a ${playerName(from)} y se lo dio a ${playerName(to)}` : `${playerName(me)} le robó "${g.name}" a ${playerName(from)}`);
  toast(it.k === 'gswap' ? 'Regalo cruzado' : '¡Ahora el regalo es tuyo!');
}
function giftShopHTML(coins) {
  const sale = giftsFor('shop'), mine = Object.values(S.giftlog || {}).filter(x => x && x.u === DB.uid);
  if (!sale.length && !mine.length) return '';
  return `${mine.length ? `<div class="section-label">Tus regalos</div>${mine.map(x => `<div class="gift-mine">${x.img ? `<img ${srcAttr(x.img)} alt="">` : '<span class="gift-ico">🎁</span>'}<div class="grow"><b>${esc(x.name)}</b><div class="muted" style="font-size:12.5px">${x.done ? 'Ya te lo entregaron' : 'Pendiente: reclamalo con el host'}</div></div></div>`).join('')}` : ''}
    ${sale.length ? `<div class="section-label">Regalos de verdad</div><div class="gift-grid">${sale.map(g => `<div class="gift-item">${g.img ? `<img class="gift-img" ${srcAttr(g.img)} alt="">` : '<div class="gift-ico big">🎁</div>'}<b>${esc(g.name)}</b>${g.desc ? `<div class="muted" style="font-size:12.5px">${esc(g.desc)}</div>` : ''}
      <div class="muted" style="font-size:12px">${g.left === 1 ? 'Queda 1' : `Quedan ${g.left}`}</div><button class="btn small gold" data-gift="${g.id}" ${coins < +g.price ? 'disabled' : ''}>${coinHTML(g.price, 's')}</button></div>`).join('')}</div>` : ''}`;
}
function renderGiftsTab(el, fresh) {
  const k = JSON.stringify([V.gifts, V.giftlog, V.players]);
  if (!fresh && el._k === k) return;
  if (!fresh && el.contains(document.activeElement) && document.activeElement.matches('input[type=text],input[type=number],textarea')) return;
  el._k = k;
  const L = giftList(), log = Object.entries(S.giftlog || {}).filter(([, x]) => x).map(([id, x]) => ({ id, ...x })).sort((a, b) => (a.t || 0) - (b.t || 0));
  const src = { tienda: 'Tienda', subasta: 'Subasta', caja: 'Caja misteriosa' };
  el.innerHTML = `<div class="card"><div class="now-label">Regalos físicos</div>
      <p class="muted" style="font-size:13px">Regalos de verdad que se entregan en persona. Si les ponés precio aparecen en la tienda del teléfono; si marcás "Caja misteriosa", pueden salir ahí mientras queden. Para subastar uno, en la subasta elegí el efecto "Regalo físico" en ese objeto.</p>
      <label class="field" style="max-width:420px"><span>Probabilidad de que una caja misteriosa traiga un regalo (%)</span><input type="number" min="0" max="100" id="boxPct" placeholder="60" value="${S.config.boxGiftPct != null ? esc(String(S.config.boxGiftPct)) : ''}"></label>
      <p class="muted" style="font-size:12.5px;margin-top:-6px">Solo cuenta mientras queden regalos marcados para la caja. Si no sale regalo, trae otra cosa al azar (monedas, votos, escudo, sombrero...). La caja se vende en la tienda y también se puede subastar.</p>
      <div id="giftCat">${L.map(g => `<div class="gift-ed" data-id="${g.id}">
        <label class="gift-ph">${g.img ? `<img ${srcAttr(g.img)} alt="">` : '<span>Foto</span>'}<input type="file" accept="image/*" data-gph hidden></label>
        <div class="grow"><div class="row" style="gap:8px;flex-wrap:wrap"><input type="text" data-gf="name" value="${esc(g.name)}" placeholder="Nombre del regalo" class="grow">
          <label class="gift-num">Cantidad<input type="number" min="0" data-gf="qty" value="${+g.qty || 0}"></label><label class="gift-num">Precio en tienda<input type="number" min="0" data-gf="price" value="${+g.price || ''}" placeholder="No se vende"></label></div>
          <input type="text" data-gf="desc" value="${esc(g.desc || '')}" placeholder="Descripción (opcional)" style="margin-top:6px">
          <div class="row" style="gap:12px;margin-top:6px;flex-wrap:wrap;align-items:center"><label class="row" style="gap:6px"><input type="checkbox" data-gf="box" ${g.box ? 'checked' : ''}> Puede salir en la caja misteriosa</label>
          <span class="muted" style="font-size:13px">Quedan ${g.left} de ${+g.qty || 0}</span><button class="mini-btn" data-gdel>Quitar</button></div></div></div>`).join('') || '<p class="muted">Todavía no hay regalos.</p>'}</div>
      <button class="btn small gold" id="giftAdd" style="margin-top:8px">Agregar regalo</button></div>
    <div class="card"><div class="now-label">Por entregar (${log.filter(x => !x.done).length})</div>
      ${log.length ? log.map(x => `<div class="gift-log ${x.done ? 'done' : ''}"><div class="grow"><b>${esc(x.name)}</b> para <b>${esc(realName(x.u))}</b> <span class="muted">(${src[x.src] || x.src}, ${new Date(x.t || 0).toLocaleTimeString('es-CR', { hour: 'numeric', minute: '2-digit' })})</span></div>
        <label class="row" style="gap:6px"><input type="checkbox" data-gdone="${x.id}" ${x.done ? 'checked' : ''}> Entregado</label></div>`).join('') : '<p class="muted">Nadie ganó regalos todavía.</p>'}</div>`;
  // one pending save per field, so typing in several boxes quickly never loses one
  const timers = el._gt || (el._gt = {}), save = (id, f, v) => { clearTimeout(timers[id + f]); timers[id + f] = setTimeout(() => DB.update('gifts/' + id, { [f]: v }), 400); };
  el.oninput = e => {
    if (e.target.id === 'boxPct') { clearTimeout(timers.boxPct); const v = e.target.value.trim(); timers.boxPct = setTimeout(() => DB.update('config', { boxGiftPct: v === '' ? null : Math.max(0, Math.min(100, Math.round(+v) || 0)) }), 500); return; }
    const r = e.target.closest('.gift-ed'), f = e.target.dataset.gf; if (!r || !f || e.target.type === 'checkbox') return;
    const g = (S.gifts || {})[r.dataset.id] || {};
    if (f === 'qty') { const q = Math.max(0, Math.floor(+e.target.value || 0)), used = Math.max(0, (+g.qty || 0) - (g.left == null ? +g.qty || 0 : +g.left)), id = r.dataset.id; clearTimeout(timers[id + 'qty']); timers[id + 'qty'] = setTimeout(() => DB.update('gifts/' + id, { qty: q, left: Math.max(0, q - used) }), 400); return; }
    save(r.dataset.id, f, f === 'price' ? Math.max(0, Math.floor(+e.target.value || 0)) : e.target.value);
  };
  el.onchange = async e => {
    const r = e.target.closest('.gift-ed');
    if (e.target.dataset.gdone) return DB.update('giftlog/' + e.target.dataset.gdone, { done: e.target.checked });
    if (r && e.target.dataset.gf === 'box') return DB.update('gifts/' + r.dataset.id, { box: e.target.checked });
    if (r && e.target.dataset.gph !== undefined && e.target.files[0]) { const img = await storeImage(await fileToDataURL(e.target.files[0], 640, 0.8)); await DB.update('gifts/' + r.dataset.id, { img }); el._k = null; }
  };
  el.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'giftAdd') { await DB.set('gifts/' + newId(), { name: 'Regalo nuevo', desc: '', qty: 1, left: 1, price: 0, box: false, img: '', t: DB.now() }); el._k = null; return; }
    if (b.dataset.gdel !== undefined && confirm('¿Quitar este regalo del catálogo? Los que ya se ganaron siguen en la lista de entregas.')) { await DB.remove('gifts/' + b.closest('.gift-ed').dataset.id); el._k = null; }
  };
}
/* =====================================================================
   PROPOSALS: a public form where anyone sends a category with its nominees and photos;
   the host accepts (it becomes a category) or rejects each one
   ===================================================================== */
const PROP_MIN = 4, PROP_MAX = 12;
const ProposeView = {
  built: false, rows: [],
  render() {
    const open = S.config.proposalsOpen !== false, st = open ? 'open' : 'closed';
    if (this.done || this.built === st) return;
    this.built = st;
    app.innerHTML = `<div class="prop-page"><div class="prop-head"><div class="kicker">${esc(S.config.title || 'Pollo Awards')}</div><h1 class="display">Proponé una categoría</h1>
      <p class="muted">Poné el nombre de la categoría y al menos ${PROP_MIN} nominados, con foto si podés. El host revisa todas las propuestas y elige cuáles entran a la premiación.</p></div>
      ${open ? `<div class="card prop-form">
        <label class="field"><span>Nombre de la categoría</span><input type="text" id="pTitle" maxlength="80" placeholder="Por ejemplo: Mejor excusa para no prender la cámara"></label>
        <label class="field"><span>Descripción o chiste (opcional)</span><input type="text" id="pSub" maxlength="140"></label>
        <label class="field"><span>Tu nombre (opcional)</span><input type="text" id="pBy" maxlength="40" placeholder="Si no lo ponés, queda como anónimo"></label>
        <div class="section-label">Nominados</div><div id="pRows"></div>
        <button class="btn small" id="pAdd" style="width:100%">Agregar otro nominado</button>
        <button class="btn gold" id="pSend" style="width:100%;margin-top:14px">Mandar propuesta</button></div>`
      : '<div class="card" style="text-align:center"><b>Las propuestas están cerradas por ahora.</b></div>'}</div>`;
    if (!open) return;
    if (!this.rows.length) this.rows = range(PROP_MIN).map(() => ({ name: '', img: '' }));
    this.drawRows();
    $('#pAdd').onclick = () => { if (this.rows.length >= PROP_MAX) return toast(`Máximo ${PROP_MAX} nominados`); this.rows.push({ name: '', img: '' }); this.drawRows(); };
    $('#pSend').onclick = () => this.send();
  },
  drawRows() {
    $('#pRows').innerHTML = this.rows.map((r, i) => `<div class="prop-row" data-i="${i}">
      <label class="prop-ph">${r.img ? `<img src="${esc(r.img)}">` : '<span>Foto</span>'}<input type="file" accept="image/*" data-ph="${i}" hidden></label>
      <input type="text" data-nm="${i}" maxlength="60" placeholder="Nominado ${i + 1}" value="${esc(r.name)}">
      ${this.rows.length > PROP_MIN ? `<button class="mini-btn" data-rm="${i}">Quitar</button>` : ''}</div>`).join('');
    const box = $('#pRows');
    box.oninput = e => { const i = e.target.dataset.nm; if (i !== undefined) this.rows[+i].name = e.target.value; };
    box.onchange = async e => {
      const i = e.target.dataset.ph; if (i === undefined || !e.target.files[0]) return;
      try { this.rows[+i].img = await fileToDataURL(e.target.files[0], 640, 0.8); this.drawRows(); } catch { toast('No se pudo leer esa imagen'); }
    };
    box.onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { this.rows.splice(+b.dataset.rm, 1); this.drawRows(); } };
  },
  async send() {
    const title = $('#pTitle').value.trim(), sub = $('#pSub').value.trim(), by = $('#pBy').value.trim();
    const noms = this.rows.filter(r => r.name.trim());
    if (!title) return toast('Ponele nombre a la categoría');
    if (noms.length < PROP_MIN) return toast(`Faltan nominados: tienen que ser al menos ${PROP_MIN}`);
    const btn = $('#pSend'); btn.disabled = true; btn.textContent = 'Mandando...';
    try {
      const nominees = {};
      for (const [k, r] of noms.entries()) nominees['n' + newId()] = { name: r.name.trim().slice(0, 60), img: r.img ? await storeImage(r.img) : '', order: (k + 1) * 10 };
      await DB.set('proposals/' + newId(), { title: title.slice(0, 80), sub: sub.slice(0, 140), by: by.slice(0, 40), nominees, status: 'pending', u: DB.uid, t: DB.now() });
      this.done = true; this.rows = [];
      app.innerHTML = `<div class="prop-page"><div class="card" style="text-align:center;margin-top:40px"><div class="display" style="font-size:34px;color:var(--gold)">¡Propuesta enviada!</div>
        <p class="muted">El host la va a revisar. Si entra, la vas a ver en la premiación.</p><button class="btn gold" id="pMore">Mandar otra</button></div></div>`;
      $('#pMore').onclick = () => { this.done = false; this.built = null; this.render(); };
    } catch (err) { console.error(err); toast('No se pudo mandar. Probá otra vez.'); btn.disabled = false; btn.textContent = 'Mandar propuesta'; }
  }
};
function renderPropsTab(el, fresh) {
  const k = JSON.stringify([V.proposals, S.config.proposalsOpen]);
  if (!fresh && el._k === k) return; el._k = k;
  const all = Object.entries(S.proposals || {}).filter(([, p]) => p && p.title).map(([id, p]) => ({ id, ...p })).sort((a, b) => (b.t || 0) - (a.t || 0));
  const by = st => all.filter(p => (p.status || 'pending') === st);
  const open = S.config.proposalsOpen !== false, url = viewURL('propose');
  const card = p => `<div class="card prop-card ${p.status || 'pending'}"><div class="row" style="justify-content:space-between;align-items:flex-start;gap:10px">
      <div><div style="font-weight:800;font-size:18px">${esc(p.title)}</div>${p.sub ? `<div class="muted">${esc(p.sub)}</div>` : ''}<div class="muted" style="font-size:12.5px">De ${esc(p.by || 'anónimo')}, ${new Date(p.t || 0).toLocaleString('es-CR', { dateStyle: 'short', timeStyle: 'short' })}</div></div>
      <div class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">${(p.status || 'pending') === 'pending'
        ? `<button class="btn small gold" data-pa="${p.id}">Aceptar</button><button class="btn small" data-pr="${p.id}">Rechazar</button>`
        : `<span class="muted" style="font-size:13px">${p.status === 'accepted' ? 'Aceptada' : 'Rechazada'}</span>${p.status === 'rejected' ? `<button class="mini-btn" data-pu="${p.id}">Volver a pendiente</button>` : ''}`}<button class="mini-btn" data-pd="${p.id}">Borrar</button></div></div>
    <div class="prop-noms">${nomineesOf(p).map(n => `<div class="prop-nom"><img ${srcAttr(n.img)} alt=""><span>${esc(n.name)}</span></div>`).join('')}</div></div>`;
  el.innerHTML = `<div class="card"><div class="now-label">Recibir propuestas de categorías</div>
      <p class="muted" style="font-size:13px">Compartí este link para que cualquiera mande categorías con sus nominados y fotos. Las que aceptes se agregan al final de Categorías como premio de votación, y ahí las podés editar y acomodar.</p>
      <div class="row" style="gap:14px;align-items:center;flex-wrap:wrap"><div id="propQR" class="prop-qr"></div><div class="grow"><input type="text" readonly value="${esc(url)}" id="propUrl">
      <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn small" id="propCopy">Copiar link</button><a class="btn small" href="${esc(url)}" target="_blank">Abrir el formulario</a>
      <label class="row" style="gap:6px"><input type="checkbox" id="propOpen" ${open ? 'checked' : ''}> Recibiendo propuestas</label></div></div></div></div>
    <div class="section-label">Pendientes (${by('pending').length})</div>${by('pending').map(card).join('') || '<p class="muted">No hay propuestas nuevas.</p>'}
    ${by('accepted').length ? `<div class="section-label">Aceptadas (${by('accepted').length})</div>${by('accepted').map(card).join('')}` : ''}
    ${by('rejected').length ? `<div class="section-label">Rechazadas (${by('rejected').length})</div>${by('rejected').map(card).join('')}` : ''}`;
  const q = $('#propQR', el); if (q && window.QRCode) { try { new QRCode(q, { text: url, width: 120, height: 120, correctLevel: QRCode.CorrectLevel.M }); } catch { q.textContent = ''; } }
  $('#propCopy', el).onclick = () => { navigator.clipboard && navigator.clipboard.writeText(url).then(() => toast('Link copiado'), () => { $('#propUrl', el).select(); }); };
  $('#propOpen', el).onchange = e => DB.update('config', { proposalsOpen: e.target.checked });
  el.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pa) return acceptProposal(b.dataset.pa);
    if (b.dataset.pr) return DB.update('proposals/' + b.dataset.pr, { status: 'rejected' });
    if (b.dataset.pu) return DB.update('proposals/' + b.dataset.pu, { status: 'pending' });
    if (b.dataset.pd && confirm('¿Borrar esta propuesta? No se puede deshacer.')) return DB.remove('proposals/' + b.dataset.pd);
  };
}
async function acceptProposal(id) {
  const p = (S.proposals || {})[id]; if (!p) return;
  const max = Math.max(0, ...catsSorted().map(c => c.order || 0)), cid = newId(), nominees = {};
  for (const n of nomineesOf(p)) nominees['n' + newId()] = { name: n.name, img: n.img || '', comment: '', order: n.order || 0 };
  await DB.update('', { ['cats/' + cid]: { type: 'classic', title: p.title, subtitle: p.sub || '', by: p.by || '', nominees, order: max + 10 }, [`proposals/${id}/status`]: 'accepted', [`proposals/${id}/cat`]: cid });
  toast(`"${p.title}" agregada al final de Categorías`);
}
/* =====================================================================
   HOST VIEW
   ===================================================================== */
const HostView = {
  tab: 'show', built: false, mirror: null, showKey: null, edSel: null,
  render() {
    if (!S.config.pin) return;
    if (sessionStorage.getItem('pollo_host' + (EVENT ? '_' + EVENT : '')) !== String(S.config.pin)) return this.renderGate();
    if (!this._reg) { this._reg = 1; DB.regEv({ name: EVENT ? eventLabel() : 'Evento principal', t: DB.now() }).catch(() => {}); }
    if (!this.built) this.buildShell();
    { const n = Object.values(S.proposals || {}).filter(p => p && (p.status || 'pending') === 'pending').length, b = $('#propN'); if (b) b.textContent = n ? ` (${n})` : ''; const g = Object.values(S.giftlog || {}).filter(x => x && !x.done).length, gb = $('#giftN'); if (gb) gb.textContent = g ? ` (${g})` : ''; }
    this.renderTab(false);
  },
  renderGate() {
    if ($('#gate')) return;
    this.built = false;
    app.innerHTML = `<div class="p-wrap"><div class="join-card card" id="gate"><div class="row">${logoSVG(56)}<div class="display" style="color:var(--gold);font-size:24px">Panel del host</div></div>
      <label class="field"><span>PIN</span><input type="password" id="pin" inputmode="numeric" autocomplete="off"></label>
      <button class="btn gold big" style="width:100%" id="pinGo">Entrar</button>
      ${S.config.pin === '1234' ? '<p class="muted">El PIN por defecto es 1234. Cambialo en Ajustes.</p>' : ''}</div></div>`;
    const go = () => { if ($('#pin').value === String(S.config.pin)) { sessionStorage.setItem('pollo_host' + (EVENT ? '_' + EVENT : ''), String(S.config.pin)); this.render(); } else toast('PIN incorrecto'); };
    $('#pinGo').onclick = go; $('#pin').addEventListener('keydown', e => { if (e.key === 'Enter') go(); }); $('#pin').focus();
  },
  buildShell() {
    this.built = true;
    app.innerHTML = `<div class="h-wrap"><div class="h-head">${logoSVG(46)}<h1>${esc(S.config.title || 'Pollo Awards')}</h1><span class="ev-badge ${EVENT ? 'side' : ''}">${EVENT ? 'Evento: ' + esc(eventLabel()) : 'Evento principal'}</span><div class="grow"></div>
      <a class="btn small" href="${viewURL('stage')}" target="_blank">Abrir pantalla para compartir</a><a class="btn small ghost" href="${viewURL('')}" target="_blank">Abrir vista de jugador</a></div>
      ${DEMO ? '<div class="demo-banner">MODO DEMO: los datos viven solo en este navegador. Para el evento real configurá Firebase en config.js (ver README).</div>' : ''}
      <div class="h-tabs" style="margin-bottom:14px"><button data-t="show">Show</button><button data-t="cats">Categorías</button><button data-t="hall">Salón de la Fama</button><button data-t="players">Jugadores</button><button data-t="gifts">Regalos<span class="tab-n" id="giftN"></span></button><button data-t="props">Propuestas<span class="tab-n" id="propN"></span></button><button data-t="settings">Ajustes</button></div>
      <div id="htab"></div></div>`;
    $$('.h-tabs button').forEach(b => b.onclick = () => { this.tab = b.dataset.t; this.renderTab(true); });
    this.renderTab(true);
  },
  renderTab(fresh) {
    $$('.h-tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === this.tab));
    const el = $('#htab');
    if (fresh) { this.showKey = null; this.mirror = null; el.innerHTML = ''; }
    if (this.tab === 'show') return this.renderShow(el);
    if (this.tab === 'cats') { if (fresh) buildCatsTab(el); else renderCatList(); return; }
    if (this.tab === 'hall') { if (fresh) buildHallEditor(el); return; }
    if (this.tab === 'players') return renderPlayersTab(el);
    if (this.tab === 'props') return renderPropsTab(el, fresh);
    if (this.tab === 'gifts') return renderGiftsTab(el, fresh);
    if (this.tab === 'settings') { if (fresh) buildSettings(el); }
  },
  renderShow(el) {
    const st = S.stage || {}; const list = allSteps();
    const i = list.findIndex(s => sameStep(s, st)); const next = list[i + 1];
    const k = JSON.stringify([st.phase, st.cat, st.idx, st.t, V.cats, V.results, list.length]);
    if (k !== this.showKey) {
      this.showKey = k;
      const cat = curCat();
      let html = '';
      let curGroup = undefined;
      list.forEach((s, j) => {
        if (s.cat !== curGroup) {
          if (curGroup !== undefined) html += '</div>';
          curGroup = s.cat; const c = getCat(s.cat);
          html += `<div class="grp ${c ? 'k-' + kindOf(c) : ''}"><div class="gt">${c ? `<span class="kchip">${kindIcon(kindOf(c))}</span><span class="tp">${esc(TYPE_SHORT[c.type] || '')}</span>${esc(c.title)}` : 'General'}</div>`;
        }
        html += `<button class="st ${j === i ? 'cur' : j < i ? 'past' : ''}" data-j="${j}">${esc(stepLabel(s))}</button>`;
      });
      html += '</div>';
      el.innerHTML = `<div class="h-grid"><div>
        <div class="card now-card"><div class="now-label">Ahora en pantalla</div><div class="now-step">${esc(stepLabel(st))}</div><div class="now-cat">${cat ? esc(cat.title) : ''}</div>
          <div class="row" style="margin-top:14px"><button class="btn big" id="prevB">Anterior</button><button class="btn gold big grow" id="nextB" ${next ? '' : 'disabled'}>Siguiente</button></div>
          <div class="next-line">Siguiente: <b>${next ? esc(stepLabel(next)) + (next.cat && next.cat !== st.cat ? ` (${esc(getCat(next.cat).title)})` : '') : 'nada, se terminó'}</b></div>
          <div class="stats" id="hstats"></div>
          <div class="row" style="margin-top:12px" id="hquick"></div></div>
        <div class="h-mirror" id="hmirror"></div></div>
        <div class="card"><div class="now-label" style="margin-bottom:8px">Guion completo (clic para saltar)</div><div class="steps">${html}</div></div></div>`;
      $('#prevB').onclick = () => stepNav(-1);
      $('#nextB').onclick = () => stepNav(1);
      $$('.steps .st', el).forEach(b => b.onclick = () => goTo(list[+b.dataset.j]));
      const cur = $('.steps .st.cur', el); if (cur) cur.scrollIntoView({ block: 'center' });
      this.mirror = makeMirror($('#hmirror'));
      this.renderQuick();
    }
    this.mirror.update();
    this.renderStats();
  },
  renderQuick() {
    const st = S.stage || {}; const q = $('#hquick'); if (!q) return;
    const timed = st.phase === 'drawing' || st.phase === 'collab' || st.phase === 'auctionBid' || st.phase === 'poolAim';
    q.innerHTML = (timed ? '<button class="btn small" data-q="plus">+30 s</button><button class="btn small" data-q="stop">Terminar tiempo</button>' : '')
      + (st.cat && st.phase === 'voting' ? '<button class="btn small" data-q="resetv">Reiniciar votos de esta categoría</button>' : '')
      + (st.cat && st.phase === 'collab' ? '<button class="btn small" data-q="clearc">Limpiar pizarra</button>' : '')
      + (st.cat && st.phase === 'collabDone' ? '<button class="btn small gold" data-q="cgif">Descargar GIF de la obra</button>' : '')
      + (st.cat && st.phase === 'credits' ? `<button class="btn small" data-q="crrev">Revisar créditos comprados (${Object.values(S.credits || {}).filter(e => e && crFlagged(e) && !e.cens).length} marcados)</button>` : '')
      + (typeof MG !== 'undefined' && MG.meta() ? raceControlsHTML() + '<button class="btn small gold" data-q="mg-skip">Minijuego: saltar al final</button><button class="btn small" data-q="mg-cancel">Cancelar minijuego</button>' : `<button class="btn small" data-q="mg-pinata">Piñata</button><button class="btn small" data-q="mg-raid">Raid</button><button class="btn small" data-q="mg-race">${esc(raceTitle())}</button>` + raceNextHTML())
      + (typeof Kaiju !== 'undefined' && Kaiju.meta() ? '<button class="btn small gold" data-q="kj-final">Kaijus: ir al choque final</button><button class="btn small" data-q="kj-cancel">Cancelar la batalla</button>' : '<button class="btn small" data-q="kj-start">Batalla de Kaijus</button>')
      + (st.cat && st.phase === 'poolShot' ? '<button class="btn small gold" data-q="rp-slow">Repetir en cámara lenta</button><button class="btn small" data-q="rp-norm">Repetir a velocidad normal</button>' : '')
      + (currentVideo() ? '<button class="btn small" data-q="v-play">Reproducir</button><button class="btn small" data-q="v-pause">Pausar</button><button class="btn small" data-q="v-restart">Desde el inicio</button>' : '')
      + `<button class="btn small" data-q="doodle">${S.config.allowDoodle === false ? 'Permitir garabatos' : 'Bloquear garabatos'}</button><button class="btn small" data-q="clearink">Borrar garabatos</button>`
      + `<button class="btn small" data-q="tanda">Nueva tanda en la tienda</button>`
      + `<button class="btn small ${S.overlay && S.overlay.on ? 'gold' : ''}" data-q="rank">${S.overlay && S.overlay.on ? 'Quitar ranking' : 'Ranking en pantalla'}</button>`
      + `<button class="btn small ${S.config.cam && S.config.cam.on ? 'gold' : ''}" data-q="cam">${S.config.cam && S.config.cam.on ? 'Apagar mi cámara' : 'Prender mi cámara'}</button>`;
    q.onchange = e => { if (e.target.id === 'rcDur') MG.raceDur(+e.target.value); };
    q.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return; const s = S.stage || {};
      if (b.dataset.q === 'tanda') return manualTandaModal();
      if (b.dataset.q === 'rc-go') return MG.raceGo();
      if (b.dataset.q === 'rc-next') return MG.nextRace();
      if (b.dataset.q === 'rc-pres') return MG.racePresent();
      if (b.dataset.q === 'rc-pi') return MG.racePresShow(b.dataset.i === 'off' ? null : b.dataset.i === 'all' ? 'all' : +b.dataset.i);
      if (b.dataset.q === 'rc-mus') return MG.raceMusic(!(S.mg || {}).music);
      if (b.dataset.q === 'plus') DB.update('stage', { endsAt: Math.max(s.endsAt || 0, DB.now()) + 30000 });
      if (b.dataset.q === 'stop') DB.update('stage', { endsAt: DB.now() });
      if (b.dataset.q === 'resetv' && confirm('¿Borrar todos los votos de esta categoría?')) DB.remove('votes/' + s.cat);
      if (b.dataset.q === 'crrev') { const c = getCat(s.cat); const tb = document.querySelector('.h-tabs button[data-t=cats]'); if (tb) tb.click(); if (c) { HostView.edSel = c.id; renderCatList(); buildCatEditor(); } }
      if (b.dataset.q === 'cgif') { const c = getCat(s.cat); if (c) collabGif(c).catch(err => { console.error(err); toast('No se pudo armar el GIF'); }); }
      if (b.dataset.q === 'clearc' && confirm('¿Borrar todo lo dibujado en la pizarra?')) DB.remove('collab/' + s.cat);
      if (b.dataset.q === 'doodle') { await DB.update('config', { allowDoodle: S.config.allowDoodle === false }); }
      if (b.dataset.q === 'clearink') DB.remove('ink');
      if (b.dataset.q === 'cam') DB.update('config/cam', { on: !(S.config.cam && S.config.cam.on) });
      if (b.dataset.q === 'rp-slow' || b.dataset.q === 'rp-norm') DB.set(`pool/${s.cat}/replay`, { r: s.idx, sp: b.dataset.q === 'rp-slow' ? 0.3 : 1, t: DB.now() });
      if (b.dataset.q === 'kj-start') Kaiju.start('host');
      if (b.dataset.q && b.dataset.q.startsWith('mg-') && ['pinata', 'raid', 'race'].includes(b.dataset.q.slice(3))) MG.start(b.dataset.q.slice(3));
      if (b.dataset.q === 'mg-skip') MG.skipToEnd();
      if (b.dataset.q === 'mg-cancel' && confirm('¿Cancelar el minijuego? Se devuelve lo que corresponda.')) MG.cancel();
      if (b.dataset.q === 'kj-final') Kaiju.toFinal();
      if (b.dataset.q === 'kj-cancel' && confirm('¿Cancelar la batalla? Las monedas que estén en el suelo vuelven a sus dueños.')) Kaiju.cancel();
      if (b.dataset.q === 'rank') DB.set('overlay', S.overlay && S.overlay.on ? null : { on: true, t: DB.now() });
      if (b.dataset.q && b.dataset.q.startsWith('v-')) DB.update('stage', { vcmd: { c: b.dataset.q.slice(2), t: DB.now() } });
    };
  },
  renderStats() {
    const s = $('#hstats'); if (!s) return; const st = S.stage || {};
    const on = onlineUids().length, total = Object.keys(S.players || {}).length;
    let html = `<div class="stat">Conectados <b>${on}</b> / ${total}</div>`;
    if (st.cat) {
      const vs = Object.values((S.votes && S.votes[st.cat]) || {});
      if (['voting', 'closed', 'reveal'].includes(st.phase)) html += `<div class="stat">Votos <b>${vs.filter(v => v && v.pick).length}</b></div><div class="stat">Quinielas <b>${vs.filter(v => v && v.predict).length}</b></div>`;
      if (['drawing', 'gallery', 'guessing'].includes(st.phase)) html += `<div class="stat">Dibujos <b>${Object.keys(S.drawings || {}).length}</b></div>`;
    }
    if (st.endsAt) html += '<div class="stat">Tiempo <b data-bind="timer"></b></div>';
    if (S.appeals) html += `<div class="stat">Apelaciones <b>${S.appeals}</b></div>`;
    if (s._h !== html) { s._h = html; s.innerHTML = html; }
    const qk = JSON.stringify([st.phase, st.cat, st.idx, S.config.allowDoodle, S.config.cam && S.config.cam.on, !!currentVideo(), !!(S.overlay && S.overlay.on), !!(S.kaiju && S.kaiju.id && !S.kaiju.over), !!(S.mg && S.mg.id && !S.mg.over), typeof MG !== 'undefined' && S.mg && S.mg.kind === 'race' ? [S.mg.id, S.mg.over, MG.phase(S.mg), S.mg.music, S.mg.dur, racePresenting(S.mg) >= 0, S.mg.presI] : 0, S.config.race && S.config.race.animal]);
    if ($('#hquick')._k !== qk) { $('#hquick')._k = qk; this.renderQuick(); }
  }
};

/* ---------- host: categories editor ---------- */
function buildCatsTab(el) {
  el.innerHTML = `<div class="ed-grid"><div><div class="card" style="padding:12px"><div class="row" style="margin-bottom:10px"><select id="newType" class="grow">${Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}<optgroup label="Plantillas"><option value="tpl:fonts">Mejor Font (fonts meme)</option></optgroup></select>
    <button class="btn gold small" id="addCat">Agregar</button></div><button class="btn small" id="importCats" style="width:100%;margin-bottom:10px">Traer categorías de otro evento</button><div class="cat-list" id="catList"></div></div></div><div class="card" id="catEd"></div></div>`;
  $('#addCat').onclick = async () => {
    const type = $('#newType').value; const id = newId();
    const max = Math.max(0, ...catsSorted().map(c => c.order || 0));
    if (type === 'tpl:fonts') { toast('Creando la categoría y dibujando cada letra...'); const nid = await addFontTemplate(max + 10); HostView.edSel = nid; renderCatList(); buildCatEditor(); return; }
    const base = { type, title: { pool: 'Billar de avatares', auction: 'Subasta de ' + COIN(), classic: 'Nueva categoría', draw: 'Dibujá...', guess: 'Adiviná quién dibujó', collab: 'Pizarra colaborativa', memoriam: 'In Memoriam', slide: 'Categoría patrocinada por' }[type] || TYPE_LABEL[type] || 'Nueva categoría', subtitle: '', proposer: '', order: max + 10 };
    if (['draw', 'guess', 'collab'].includes(type)) { base.prompt = ''; base.seconds = type === 'collab' ? 120 : 90; }
    if (type === 'pool') { base.rounds = 3; base.seconds = 15; }
    if (type === 'credits') Object.assign(base, { title: 'Créditos', creditLines: CREDITS_TEMPLATE, price: 10, speed: 's', loop: true, autoCensor: true });
    if (type === 'countdown') {
      const ny = new Date(new Date().getFullYear() + 1, 0, 1, 0, 0, 0), pad = n => String(n).padStart(2, '0');
      Object.assign(base, { title: 'Cuenta regresiva para el año nuevo', target: `${ny.getFullYear()}-01-01T00:00`, targetTs: ny.getTime(), endText: '¡Feliz año nuevo!', font: '', color: '', size: 'l', showSec: true }); void pad;
    }
    if (type === 'auction') {
      base.seconds = 20; base.nominees = {};
      [['Voto triple', 'Tu voto vale triple en la votación que elijas', 'triple'], ['Gran atraco', 'Le robás el 50% de las monedas a quien quieras', 'steal_p50'], ['Caja misteriosa', 'Nadie sabe qué hay adentro. Ni nosotros.', 'mystery'], ['Escudo', 'Nadie te puede robar el resto de la noche', 'shield'],
       ['Sombrero', 'Un sombrero sobre tu avatar el resto de la noche, en todas las pantallas', 'hat'], ['Emoji exclusivo', 'Una reacción que solo vos podés mandar', 'emoji']]
        .forEach(([name, comment, effect], k) => { base.nominees['i' + k + newId()] = { name, comment, effect, img: '', order: (k + 1) * 10 }; });
    }
    await DB.set('cats/' + id, base); await sleep(60);
    HostView.edSel = id; renderCatList(); buildCatEditor();
  };
  $('#importCats').onclick = () => importCatsModal();
  $('#catList').onclick = e => {
    if (e.target.closest('.grip')) return;
    const it = e.target.closest('.ci, .seg'); if (!it) return;
    HostView.edSel = it.dataset.id; renderCatList(); buildCatEditor();
    if (it.classList.contains('seg')) { const row = $(`#catList .ci[data-id="${it.dataset.id}"]`); if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  };
  makeSortable($('#catList'), '.ci', ids => { const o = {}; ids.forEach((id, k) => { o[`${id}/order`] = (k + 1) * 10; }); DB.update('cats', o); });
  if (!HostView.edSel || !S.cats[HostView.edSel]) HostView.edSel = (catsSorted()[0] || {}).id || null;
  renderCatList(); buildCatEditor();
}
// Drag handle sorting (mouse and touch). onDrop gets the ids in their new order.
function makeSortable(container, itemSel, onDrop) {
  container.addEventListener('pointerdown', e => {
    const h = e.target.closest('.grip'); if (!h || !container.contains(h)) return;
    const item = h.closest(itemSel); if (!item) return;
    e.preventDefault();
    const items = () => [...container.querySelectorAll(itemSel)];
    const start = e.clientY, rect = item.getBoundingClientRect();
    const ph = document.createElement('div'); ph.className = 'sort-ph'; ph.style.height = rect.height + 'px';
    item.after(ph); item.classList.add('dragging');
    Object.assign(item.style, { position: 'fixed', left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', zIndex: 300, pointerEvents: 'none' });
    let lastY = e.clientY, scrolled = 0, alive = true;
    const place = y => {
      item.style.top = (rect.top + y - start) + 'px';
      const others = items().filter(x => x !== item);
      let placed = false;
      for (const o of others) { const r = o.getBoundingClientRect(); if (y < r.top + r.height / 2) { o.before(ph); placed = true; break; } }
      if (!placed && others.length) others[others.length - 1].after(ph);
    };
    // scroll the page while the pointer rests near the top or bottom edge
    const edge = () => { if (!alive) return; const d = lastY < 70 ? -16 : lastY > innerHeight - 70 ? 16 : 0; if (d) { scrollBy(0, d); scrolled += d; place(lastY); } requestAnimationFrame(edge); };
    requestAnimationFrame(edge);
    const move = ev => {
      lastY = ev.clientY;
      item.style.top = (rect.top + ev.clientY - start) + 'px';
      const others = items().filter(x => x !== item);
      let placed = false;
      for (const o of others) { const r = o.getBoundingClientRect(); if (ev.clientY < r.top + r.height / 2) { o.before(ph); placed = true; break; } }
      if (!placed && others.length) others[others.length - 1].after(ph);
    };
    const up = () => {
      alive = false;
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      ph.replaceWith(item); item.classList.remove('dragging'); item.removeAttribute('style');
      onDrop(items().map(x => x.dataset.id));
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
}
const GRIP = '<span class="grip" title="Arrastrar para ordenar"><i></i><i></i><i></i><i></i><i></i><i></i></span>';
function renderCatList() {
  const el = $('#catList'); if (!el) return;
  const cats = catsSorted();
  const awards = cats.filter(c => kindOf(c) === 'award').length;
  let an = 0;
  const rows = cats.map((c, i) => {
    const k = kindOf(c); const tag = k === 'award' ? `${KIND_INFO[k].label} ${++an} de ${awards}` : KIND_INFO[k].label;
    const done = S.results[c.id] ? '<span class="cdone">listo</span>' : '';
    return `<div class="ci k-${k} ${c.id === HostView.edSel ? 'on' : ''}" data-id="${c.id}">${GRIP}<span class="kchip">${kindIcon(k)}</span><div class="cn"><span class="ctitle">${i + 1}. ${esc(c.title || 'Sin título')}</span><span class="ct"><b class="ktag">${esc(tag)}</b>${esc(TYPE_LABEL[c.type] || '')}${done}</span></div></div>`;
  }).join('');
  /* flow strip + counts + long award streak warnings */
  const counts = {}; cats.forEach(c => { const k = kindOf(c); counts[k] = (counts[k] || 0) + 1; });
  const legend = Object.keys(KIND_INFO).filter(k => counts[k]).map(k => `<span class="lg k-${k}"><i></i>${counts[k]} ${counts[k] === 1 ? KIND_INFO[k].label.toLowerCase() : KIND_INFO[k].plural}</span>`).join('');
  const strip = cats.map((c, i) => `<span class="seg k-${kindOf(c)} ${c.id === HostView.edSel ? 'on' : ''}" data-id="${c.id}" title="${i + 1}. ${esc(c.title || '')}"></span>`).join('');
  const streaks = []; let run = [];
  cats.concat([null]).forEach((c, i) => { if (c && kindOf(c) === 'award') run.push(i + 1); else { if (run.length >= 4) streaks.push(run); run = []; } });
  const warn = streaks.map(r => `<div class="flow-warn">${r.length} premios seguidos (${r[0]} a ${r[r.length - 1]}): quizá meter una actividad en medio</div>`).join('');
  const html = cats.length ? `<div class="flow"><div class="flow-strip">${strip}</div><div class="flow-legend">${legend}</div>${warn}</div><div class="flow-rows">${rows}</div>` : '<div class="muted">Todavía no hay categorías.</div>';
  if (el._h !== html && !el.querySelector('.dragging')) { el._h = html; el.innerHTML = html; }
}
function imgDrop(current, onChange, label = 'Clic, arrastrar o pegar imagen', opts = {}) {
  const d = document.createElement('div'); d.className = 'img-drop'; d.tabIndex = 0;
  const paint = v => { d.innerHTML = v ? `<img ${srcAttr(v)} alt="" style="${opts.png ? 'object-fit:contain' : ''}">` : esc(label); };
  paint(current);
  const set = async v => {
    if (v && v.startsWith('data:') && opts.ref !== false) { paint(v); v = await storeImage(v); }
    paint(v); await onChange(v);
  };
  const fromFile = async f => { if (f && f.type.startsWith('image/')) set(await fileToDataURL(f, opts.max || 640, opts.q || 0.78, !!opts.png && f.type !== 'image/jpeg')); };
  d.onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => fromFile(i.files[0]); i.click(); };
  d.addEventListener('dragover', e => { e.preventDefault(); d.style.borderColor = 'var(--gold)'; });
  d.addEventListener('dragleave', () => { d.style.borderColor = ''; });
  d.addEventListener('drop', e => { e.preventDefault(); d.style.borderColor = ''; fromFile(e.dataTransfer.files[0]); });
  d.addEventListener('paste', e => {
    const items = [...(e.clipboardData && e.clipboardData.items || [])];
    const f = items.find(i => i.type.startsWith('image/')); if (f) { e.preventDefault(); fromFile(f.getAsFile()); return; }
    const t = e.clipboardData.getData('text'); if (/^https?:\/\//i.test(t.trim())) { e.preventDefault(); set(t.trim()); }
  });
  d.clear = () => set('');
  return d;
}
function buildCatEditor() {
  const el = $('#catEd'); if (!el) return;
  const cat = getCat(HostView.edSel);
  if (!cat) { el.innerHTML = '<div class="muted">Elegí o agregá una categoría.</div>'; return; }
  const live = ['draw', 'guess', 'collab'].includes(cat.type);
  const hasNoms = ['classic', 'memoriam', 'auction'].includes(cat.type);
  el.innerHTML = `<div class="row"><div class="display grow" style="color:var(--gold);font-size:20px">${esc(TYPE_LABEL[cat.type])}</div><button class="btn small red" id="delCat">Eliminar categoría</button></div>
    <label class="field"><span>Título</span><input type="text" data-f="title"></label>
    <label class="field"><span>${cat.type === 'memoriam' ? 'Subtítulo solemne' : cat.type === 'countdown' ? 'Texto debajo de la cuenta (opcional)' : 'Comentario o chiste de la categoría'}</span><input type="text" data-f="subtitle"></label>
    ${!['slide', 'countdown', 'credits'].includes(cat.type) ? '<label class="field"><span>Propuesta por</span><input type="text" data-f="proposer" placeholder="Quién se inventó esto"></label>' : ''}
    ${live ? `<label class="field"><span>${cat.type === 'collab' ? 'Tema de la pizarra' : 'Qué hay que dibujar'}</span><input type="text" data-f="prompt"></label>
      <label class="field" style="max-width:200px"><span>Segundos</span><input type="number" min="15" max="900" data-f="seconds"></label>` : ''}
    ${cat.type === 'pool' ? '<div class="row"><label class="field" style="max-width:200px"><span>Rondas</span><input type="number" min="1" max="10" data-f="rounds"></label><label class="field" style="max-width:220px"><span>Segundos para apuntar</span><input type="number" min="5" max="120" data-f="seconds"></label></div>' : ''}
    ${cat.type === 'shopdrop' ? `<div class="section-label">Qué trae esta tanda</div><p class="muted" style="font-size:13px;margin:0 0 8px">El stock y el precio se calculan solos según cuánta gente hay, cuántos de cada objeto ya están en juego y qué tan ricos andan todos. Si no marcás nada, trae de todo.</p>
      <div class="row" style="flex-wrap:wrap;gap:8px">${SHOP_SALE.map(k => `<label class="row ichk"><input type="checkbox" data-item="${k}" ${cat.items && cat.items[k] ? 'checked' : ''}> ${esc(SHOP[k].name)}</label>`).join('')}</div>` : ''}
    ${cat.type === 'collab' ? `<div class="section-label">La obra</div><div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn small gold" id="cGif">Descargar GIF del proceso</button><button class="btn small" id="cPng">Descargar imagen final</button></div>
      <p class="muted" style="font-size:13px">El GIF repite todo lo que se fue dibujando, en orden. Se guarda mientras no uses "Limpiar pizarra" ni "Reiniciar show".</p>` : ''}
    ${cat.type === 'auction' ? '<label class="field" style="max-width:220px"><span>Segundos para ofertar</span><input type="number" min="5" max="300" data-f="seconds"></label>' : ''}
    ${cat.type === 'credits' ? `<label class="field"><span>Créditos oficiales (uno por línea: Cargo | Nombre)</span><textarea data-f="creditLines" rows="10"></textarea></label>
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end"><label class="field" style="max-width:200px"><span>Precio por crédito</span><input type="number" min="1" data-f="price"></label>
      <label class="field"><span>Velocidad</span><select data-f="speed"><option value="xs">Muy lenta</option><option value="s">Lenta</option><option value="m">Normal</option><option value="f">Rápida</option></select></label>
      <label class="field"><span>Al llegar al final</span><select id="crLoop"><option value="1" ${cat.loop === false ? '' : 'selected'}>Volver a empezar</option><option value="0" ${cat.loop === false ? 'selected' : ''}>Quedarse en FIN</option></select></label></div>
      <p class="muted" style="font-size:13px;margin-top:-4px">Con "Volver a empezar" los créditos se repiten hasta que pases al siguiente paso, así da tiempo de que la gente compre y se vea.</p>
      <label class="field"><span>Censura automática de posibles groserías</span><select id="crAuto"><option value="emoji" ${crAuto(cat) === 'emoji' ? 'selected' : ''}>Cambiar las palabras por emojis</option><option value="phrase" ${crAuto(cat) === 'rand' ? 'selected' : ''}>Cambiar todo por una frase al azar</option><option value="off" ${crAuto(cat) === 'off' ? 'selected' : ''}>Apagada (las reviso yo)</option></select></label>
      <label class="field"><span>Frases de censura (una por línea: Cargo | Nombre)</span><textarea data-f="censorLines" data-def="${esc(CENSOR_TEMPLATE)}" rows="6"></textarea></label>
      <div class="section-label">Créditos comprados</div><p class="muted" style="font-size:13px">Se compran en la tienda del teléfono y salen mezclados al azar con los oficiales. Los que se compran mientras pasan los créditos aparecen al final.</p>
      <div id="crRev" data-cat="${cat.id}">${creditsReviewHTML(cat)}</div>
      <div class="section-label">Vista previa y orden</div>
      <p class="muted" style="font-size:13px">Así se van a ver en la pantalla compartida. Arrastra de la manijita para acomodar el orden; lo que se compre después se sigue mezclando solo.</p>
      <div class="cr-prev-wrap"><div class="cr-prev" id="crPrev"><div class="stage-scaler cr-prev-scale"><div class="sc sc-cr" style="animation:none"><div class="cr-track" data-crt="${DB.now()}" data-sp="${CR_SPEED[cat.speed] || CR_SPEED.s}" data-loop="1"><div class="cr-head">${esc(cat.title || 'Créditos')}</div><div data-bind="crprev">${creditsListHTML(cat)}</div><div class="cr-fin">FIN</div></div></div></div></div>
        <div class="row" style="gap:6px;margin-top:6px"><button class="mini-btn" id="crPrevRe">Ver desde el inicio</button><button class="mini-btn" id="crPrevBig">Ver en grande</button></div></div>
      <div id="crOrd" data-cat="${cat.id}">${creditsOrderHTML(cat)}</div>` : ''}
    ${cat.type === 'countdown' ? `<div class="row" style="gap:10px;flex-wrap:wrap"><label class="field"><span>Fecha y hora</span><input type="datetime-local" data-f="target"></label>
      <label class="field grow"><span>Mensaje al llegar a cero</span><input type="text" data-f="endText" placeholder="¡Feliz año nuevo!"></label></div>
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end"><label class="field grow"><span>Letra de los números</span><select data-f="font"><option value="">La del tema (títulos)</option>${Object.keys(FONTS_DISPLAY).map(f => `<option value="${esc(f)}">${esc(f)}</option>`).join('')}</select></label>
      <label class="field"><span>Tamaño</span><select data-f="size"><option value="m">Mediano</option><option value="l">Grande</option><option value="xl">Enorme</option></select></label>
      <label class="field"><span>Color</span><input type="color" data-f="color" style="width:80px;height:44px;padding:2px"></label><button class="mini-btn" id="cdColReset" style="margin-bottom:14px">Color del tema</button></div>
      <label class="row" style="margin:4px 0 10px"><input type="checkbox" id="cdSec" ${cat.showSec === false ? '' : 'checked'}> Mostrar segundos</label>
      <p class="muted" style="font-size:13px">La hora es la de esta compu. Los días solo aparecen si falta más de un día. Al llegar a cero, la pantalla muestra el mensaje con confeti y fanfarria.</p>` : ''}
    ${cat.type === 'slide' ? '<label class="field"><span>Video de YouTube (opcional)</span><input type="text" data-f="video" placeholder="https://www.youtube.com/watch?v=..."></label><div class="section-label">Imagen (opcional)</div><div id="slideImg"></div>' : ''}
    ${hasNoms ? `<div class="row" style="margin-top:16px"><div class="section-label grow" style="margin:0">${cat.type === 'memoriam' ? 'En memoria de' : cat.type === 'auction' ? 'Artículos a subastar' : 'Nominados'}</div>
      ${cat.type === 'classic' ? '<button class="btn small" id="champs">Traer campeones del Salón de la Fama</button>' : ''}<button class="btn small gold" id="addNom">Agregar</button></div>
      <p class="muted" style="font-size:13px;margin:6px 0 10px">Imagen: clic para subir, arrastrá un archivo, o seleccioná el cuadro y pegá (Ctrl+V) una imagen o un link.</p><div id="noms"></div>` : ''}`;
  $$('[data-f]', el).forEach(inp => {
    const f = inp.dataset.f; inp.value = cat[f] ?? (inp.dataset.def || '');
    if (f === 'color' && !cat.color) inp.value = (getComputedStyle(document.documentElement).getPropertyValue('--gold').trim() || '#f5c518');
    if (f === 'target') { inp.addEventListener('input', debounce(() => { const ts = new Date(inp.value).getTime(); if (ts) DB.update('cats/' + cat.id, { target: inp.value, targetTs: ts }); }, 350)); return; }
    const save = debounce(() => DB.update('cats/' + cat.id, { [f]: inp.type !== 'number' ? inp.value : f === 'rounds' ? Math.min(10, Math.max(1, +inp.value || 3)) : f === 'price' ? Math.max(1, Math.round(+inp.value) || 10) : Math.max(['auction', 'pool'].includes(cat.type) ? 5 : 15, +inp.value || (cat.type === 'auction' ? 20 : cat.type === 'pool' ? 15 : 90)) }), 350);
    inp.addEventListener('input', () => { save(); if (f === 'title') setTimeout(renderCatList, 500); });
  });
  if (cat.type === 'credits') {
    $('#crAuto').onchange = e => DB.update('cats/' + cat.id, { autoCensor: e.target.value === 'off' ? false : e.target.value === 'phrase' ? 'phrase' : true });
    $('#crLoop').onchange = e => DB.update('cats/' + cat.id, { loop: e.target.value === '1' });
    $('#crRev').onchange = e => { const sl = e.target.closest('select[data-crp]'); if (sl) DB.update('credits/' + sl.dataset.crp, { cens: sl.value }); };
    $('#crPrevRe').onclick = () => { const t = $('#crPrev [data-crt]'); if (t) t.dataset.crt = DB.now(); };
    $('#crPrevBig').onclick = e => { const w = $('#crPrev').closest('.cr-prev-wrap'); w.classList.toggle('big'); e.target.textContent = w.classList.contains('big') ? 'Ver en chiquito' : 'Ver en grande'; refreshCreditsEditor(); };
    refreshCreditsEditor();
    $('#crOrd').onclick = e => {
      const b = e.target.closest('button'); if (!b) return; const c = getCat(cat.id); if (!c) return;
      if (b.dataset.crmix !== undefined) return DB.update('cats/' + cat.id, { crOrder: null });
    };
    makeSortable($('#crOrd'), '.cr-ord-it', keys => DB.update('cats/' + cat.id, { crOrder: keys }));
    $('#crRev').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.crc) DB.update('credits/' + b.dataset.crc, { cens: b.dataset.m });
      if (b.dataset.crd && confirm('¿Borrar este crédito? No se devuelven las monedas.')) DB.remove('credits/' + b.dataset.crd);
    };
  }
  if (cat.type === 'collab') { $('#cGif').onclick = async e => { e.target.disabled = true; try { await collabGif(cat); } catch (err) { console.error(err); toast('No se pudo armar el GIF'); } e.target.disabled = false; }; $('#cPng').onclick = () => collabPng(cat); }
  if (cat.type === 'countdown') {
    $('#cdSec').onchange = e => DB.update('cats/' + cat.id, { showSec: e.target.checked });
    $('#cdColReset').onclick = () => DB.update('cats/' + cat.id, { color: '' }).then(() => setTimeout(buildCatEditor, 60));
  }
  $$('[data-item]', el).forEach(c => c.onchange = () => DB.update(`cats/${cat.id}/items`, { [c.dataset.item]: c.checked || null }));
  $('#delCat').onclick = async () => { if (!confirm(`¿Eliminar "${cat.title}"?`)) return; await DB.remove('cats/' + cat.id); await sleep(60); HostView.edSel = (catsSorted()[0] || {}).id || null; renderCatList(); buildCatEditor(); };
  if (cat.type === 'slide') $('#slideImg').appendChild(imgDrop(cat.img, v => DB.update('cats/' + cat.id, { img: v }), 'Clic, arrastrar o pegar imagen', { max: 1280, q: 0.8 }));
  if (hasNoms) {
    const box = $('#noms');
    if (cat.fontMode && !$('#fontList')) { const dl = document.createElement('datalist'); dl.id = 'fontList'; dl.innerHTML = ['Comic Sans MS', 'Jokerman', 'Papyrus', 'Impact', 'Wingdings', 'Curlz MT', 'Chiller', 'Times New Roman', 'Arial', 'Calibri', 'Brush Script MT', 'Algerian', 'Old English Text MT', 'Courier New', 'Webdings', 'Bradley Hand ITC', 'Showcard Gothic', 'Snap ITC', 'Ravie', 'Stencil'].map(f => `<option value="${f}">`).join(''); document.body.appendChild(dl); }
    nomineesOf(cat).forEach((n, i, arr) => {
      const row = document.createElement('div'); row.className = 'nom-ed'; row.dataset.id = n.id;
      const two = cat.type === 'classic';
      row.innerHTML = `${GRIP}<div class="img-col"><div class="img-lbl">${two ? 'Sola (horizontal)' : 'Imagen'}</div><div class="slot-h"></div><button class="mini-btn" data-m="frameh">Encuadrar${n.imgFit ? ' (ajustada)' : ''}</button>
          ${two ? `<div class="img-lbl">Todos juntos (vertical)</div><div class="slot-v"></div><button class="mini-btn" data-m="framev">Encuadrar${n.imgVFit ? ' (ajustada)' : ''}</button>` : ''}</div>
        <div class="col"><input type="text" data-n="name" placeholder="Nombre"><textarea data-n="comment" placeholder="${cat.type === 'memoriam' ? 'Epitafio' : 'Comentario en broma'}" rows="2"></textarea>
          ${cat.type !== 'auction' ? `<input type="text" data-n="video" placeholder="Video de YouTube (opcional): se reproduce al presentarlo solo"><span class="yt-ok" style="font-size:12px"></span>` : ''}
          ${cat.type === 'auction' ? `<div class="img-lbl" style="margin-top:6px">Efecto al ganarlo</div><select data-n="effect">${Object.entries(EFFECTS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>` : ''}
          ${two && cat.fontMode ? `<div class="img-lbl" style="margin-top:6px">Letra instalada en la compu</div><div class="row" style="gap:6px"><input type="text" data-n="font" class="grow" placeholder="Ej: Comic Sans MS" list="fontList"><button class="mini-btn" data-m="fontimg">Dibujar con su letra</button></div>
            <span class="font-ok" style="font-size:12px"></span>` : ''}
          ${two ? `<div class="img-lbl" style="margin-top:6px">Vista de todos juntos (opcional)</div><input type="text" data-n="nameV" placeholder="Nombre corto. Vacío = el mismo nombre"><input type="text" data-n="commentV" placeholder="Comentario corto, ej: (Super Mario Movie 1993)">` : ''}</div>
        <div class="col"><button class="mini-btn" data-m="noimg">${two ? 'Sin horizontal' : 'Sin imagen'}</button>${two ? '<button class="mini-btn" data-m="noimgv">Sin vertical</button>' : ''}<button class="mini-btn" data-m="del">Quitar</button></div>`;
      const drop = imgDrop(n.img, v => DB.update(`cats/${cat.id}/nominees/${n.id}`, { img: v }), 'Horizontal 16:9', { max: 1280, q: 0.8 });
      drop.classList.add('h');
      $('.slot-h', row).appendChild(drop);
      let dropV = null;
      if (two) { dropV = imgDrop(n.imgV, v => DB.update(`cats/${cat.id}/nominees/${n.id}`, { imgV: v }), 'Vertical 2:3', { max: 900, q: 0.8 }); dropV.classList.add('v'); $('.slot-v', row).appendChild(dropV); }
      const fok = row.querySelector('.font-ok');
      const checkFont = v => { if (!fok) return; v = (v || '').trim(); fok.textContent = !v ? '' : fontInstalled(v) ? 'Instalada en esta compu' : 'No está instalada en esta compu'; fok.style.color = v && fontInstalled(v) ? 'var(--ok)' : 'var(--comb)'; };
      checkFont(n.font);
      const fin = row.querySelector('[data-n=font]'); if (fin) fin.addEventListener('input', () => checkFont(fin.value));
      const ytin = row.querySelector('[data-n=video]'), ytok = row.querySelector('.yt-ok');
      const checkYt = v => { if (!ytok) return; const y = ytParse(v); ytok.textContent = !v ? '' : y ? `Video listo${y.start ? `, empieza en el segundo ${y.start}` : ''}` : 'Ese link no parece de YouTube'; ytok.style.color = y ? 'var(--ok)' : 'var(--comb)'; };
      if (ytin) { checkYt(n.video); ytin.addEventListener('input', () => checkYt(ytin.value)); }
      $$('[data-n]', row).forEach(inp => {
        inp.value = n[inp.dataset.n] || (inp.tagName === 'SELECT' && inp.dataset.n === 'effect' ? 'custom' : '');
        if (inp.tagName === 'SELECT') inp.addEventListener('change', () => DB.update(`cats/${cat.id}/nominees/${n.id}`, { [inp.dataset.n]: inp.value }));
        const save = debounce(() => DB.update(`cats/${cat.id}/nominees/${n.id}`, { [inp.dataset.n]: inp.value }), 350);
        inp.addEventListener('input', save);
      });
      row.addEventListener('click', async e => {
        const m = e.target.dataset.m; if (!m) return;
        if (m === 'noimg') return drop.clear();
        if (m === 'noimgv') return dropV && dropV.clear();
        if (m === 'fontimg') {
          await sleep(400); // let the font field save first
          const r = await makeFontImages(cat.id, n.id);
          if (r === 'missing') return toast(`"${getCat(cat.id).nominees[n.id].font}" no está instalada en esta compu`, 5000);
          if (r === 'nofont') return toast('Escribí el nombre de la letra');
          await sleep(60); return buildCatEditor();
        }
        if (m === 'frameh' || m === 'framev') {
          const cur = getCat(cat.id) && getCat(cat.id).nominees && getCat(cat.id).nominees[n.id] || n;
          const vert = m === 'framev'; const src = vert ? cur.imgV : cur.img;
          if (!src) return toast('Primero subí la imagen');
          const aspect = vert ? 2 / 3 : cat.type === 'memoriam' ? 520 / 420 : cat.type === 'auction' ? 1 : 1040 / 560;
          return framingModal(src, aspect, vert ? cur.imgVFit : cur.imgFit, cur.name || '', async fit => {
            await DB.update(`cats/${cat.id}/nominees/${n.id}`, { [vert ? 'imgVFit' : 'imgFit']: fit });
            await sleep(60); buildCatEditor();
          }, vert ? 'cover' : 'contain');
        }
        if (m === 'del') { if (!confirm(`¿Quitar "${n.name}"?`)) return; await DB.remove(`cats/${cat.id}/nominees/${n.id}`); }
        await sleep(60); buildCatEditor();
      });
      box.appendChild(row);
    });
    makeSortable(box, '.nom-ed', async ids => { const o = {}; ids.forEach((id, k) => { o[`${id}/order`] = (k + 1) * 10; }); await DB.update(`cats/${cat.id}/nominees`, o); await sleep(60); buildCatEditor(); });
    $('#addNom').onclick = async () => {
      const max = Math.max(0, ...nomineesOf(cat).map(n => n.order || 0));
      await DB.set(`cats/${cat.id}/nominees/${newId()}`, { name: cat.type === 'memoriam' ? 'Algo que murió' : cat.type === 'auction' ? 'Nuevo artículo' : 'Nuevo nominado', comment: '', img: '', order: max + 10, ...(cat.type === 'auction' ? { effect: 'custom' } : {}) });
      await sleep(60); buildCatEditor();
      const last = $$('#noms .nom-ed input[data-n=name]').pop(); if (last) { last.focus(); last.select(); }
    };
    if ($('#champs')) $('#champs').onclick = () => champsModal(cat);
  }
}
// Framing editor: the frame has the real proportions of where the picture is shown
function framingModal(src, aspect, fit, title, onSave, defMode = 'cover') {
  let f = Object.assign({ m: defMode, x: 50, y: 50, z: 1 }, fit || {});
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" style="max-width:820px"><div class="display" style="color:var(--gold);font-size:22px">Encuadrar: ${esc(title)}</div>
    <p class="muted" style="margin:6px 0 12px">Arrastrá la imagen para elegir qué parte se ve. Así se va a ver en la pantalla.</p>
    <div class="frame-prev" style="aspect-ratio:${aspect};${aspect < 1 ? 'width:300px' : 'width:100%'}"><img ${srcAttr(src)} alt="" draggable="false"></div>
    <div class="row" style="margin-top:12px"><button class="btn small" data-m="cover">Llenar el marco</button><button class="btn small" data-m="contain">Mostrarla completa</button><button class="btn small" data-m="center">Centrar</button></div>
    <label class="field"><span>Zoom: <b id="zv"></b></span><input type="range" id="zoom" min="1" max="3" step="0.05" style="width:100%"></label>
    <div class="row" style="justify-content:flex-end"><button class="btn" data-x>Cancelar</button><button class="btn" data-reset>Quitar ajuste</button><button class="btn gold" data-ok>Guardar</button></div></div>`;
  document.body.appendChild(bg);
  const fr = $('.frame-prev', bg), im = $('img', fr), zoom = $('#zoom', bg);
  const paint = () => { im.setAttribute('style', fitStyle(f)); zoom.value = f.z; $('#zv', bg).textContent = Math.round(f.z * 100) + '%'; $$('[data-m]', bg).forEach(b => b.classList.toggle('gold', b.dataset.m === f.m)); };
  paint();
  let drag = null;
  fr.addEventListener('pointerdown', e => { fr.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, fx: f.x, fy: f.y }; });
  fr.addEventListener('pointermove', e => {
    if (!drag) return; const r = fr.getBoundingClientRect();
    const k = 100 / Math.max(0.35, f.z * 0.6);
    f.x = Math.round(Math.max(0, Math.min(100, drag.fx - (e.clientX - drag.x) / r.width * k)));
    f.y = Math.round(Math.max(0, Math.min(100, drag.fy - (e.clientY - drag.y) / r.height * k)));
    paint();
  });
  fr.addEventListener('pointerup', () => { drag = null; });
  zoom.oninput = () => { f.z = +zoom.value; paint(); };
  bg.onclick = async e => {
    const t = e.target;
    if (t === bg || t.dataset.x !== undefined) return bg.remove();
    if (t.dataset.m === 'center') { f.x = 50; f.y = 50; f.z = 1; return paint(); }
    if (t.dataset.m) { f.m = t.dataset.m; return paint(); }
    if (t.dataset.reset !== undefined) { await onSave(null); return bg.remove(); }
    if (t.dataset.ok !== undefined) { await onSave(f); bg.remove(); }
  };
}
const FONT_TEMPLATE = {
  title: 'Mejor Font', subtitle: 'Porque el diseño gráfico también merece justicia',
  nominees: [
    ['Comic Sans MS', 'Rotulación oficial de todo bazar y de todo profe de primaria', '(La del rótulo del bazar)'],
    ['Jokerman', 'Para cuando el WordArt no era suficiente', '(Office 2003 en su máximo esplendor)'],
    ['Papyrus', 'Avatar costó 237 millones de dólares y usó esta', '(Gracias, James Cameron)'],
    ['Impact', 'Sin ella no existirían los memes de 2010', '(TEXTO ARRIBA, TEXTO ABAJO)'],
    ['Wingdings', 'Nadie sabe qué dice, pero suena a amenaza', '(Mensaje cifrado)'],
    ['Curlz MT', 'Invitación de quince años, edición 2004', '(Con brillitos)']
  ]
};
// true when the computer really has the font (the text measures differently than the fallback)
function fontInstalled(font) {
  const c = document.createElement('canvas').getContext('2d'); const t = 'mmmmmmmmmmlli1WQ@#Pollo';
  return ['monospace', 'serif', 'sans-serif'].some(b => { c.font = `72px ${b}`; const w0 = c.measureText(t).width; c.font = `72px "${font}", ${b}`; return Math.abs(c.measureText(t).width - w0) > 0.5; });
}
function fontCardURL(font, text, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  let hue = 0; for (const ch of font) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, `hsl(${hue} 70% 32%)`); g.addColorStop(1, `hsl(${(hue + 50) % 360} 75% 16%)`);
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.globalAlpha = 0.08; x.fillStyle = '#fff'; for (let i = -h; i < w; i += 60) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 30, 0); x.lineTo(i + 30 + h, h); x.lineTo(i + h, h); x.fill(); } x.globalAlpha = 1;
  // break the text into lines that fit, then pick the biggest size that fits
  const words = text.split(/\s+/); const maxW = w * 0.86, maxH = h * 0.62;
  let size = Math.round(h * 0.5), lines = [text];
  for (; size > 16; size -= 4) {
    x.font = `${size}px "${font}"`; lines = []; let cur = '';
    for (const wd of words) { const t = cur ? cur + ' ' + wd : wd; if (x.measureText(t).width > maxW && cur) { lines.push(cur); cur = wd; } else cur = t; }
    lines.push(cur);
    if (lines.every(l => x.measureText(l).width <= maxW) && lines.length * size * 1.15 <= maxH) break;
  }
  x.font = `${size}px "${font}"`; x.textAlign = 'center'; x.textBaseline = 'middle';
  const lh = size * 1.15, top = h * 0.44 - (lines.length - 1) * lh / 2;
  lines.forEach((l, i) => { x.fillStyle = '#0008'; x.fillText(l, w / 2 + size * 0.04, top + i * lh + size * 0.05); x.fillStyle = '#fff6e0'; x.fillText(l, w / 2, top + i * lh); });
  x.font = `600 ${Math.round(Math.min(w, h) * 0.055)}px ${FB()}`; x.fillStyle = '#ffffffb0'; x.fillText(font, w / 2, h * 0.88);
  return c.toDataURL('image/jpeg', 0.86);
}
async function makeFontImages(catId, nid) {
  const n = getCat(catId).nominees[nid]; const font = (n.font || '').trim();
  if (!font) return 'nofont';
  if (!fontInstalled(font)) return 'missing';
  const label = n.name || font;
  const img = await storeImage(fontCardURL(font, label, 1300, 700));
  const imgV = await storeImage(fontCardURL(font, label, 800, 1200));
  await DB.update(`cats/${catId}/nominees/${nid}`, { img, imgV, imgFit: null, imgVFit: null });
  return 'ok';
}
async function addFontTemplate(order) {
  const id = newId(); const nominees = {};
  FONT_TEMPLATE.nominees.forEach(([font, comment, commentV], k) => { nominees['f' + k + newId()] = { name: font, font, comment, commentV, img: '', order: (k + 1) * 10 }; });
  await DB.set('cats/' + id, { type: 'classic', fontMode: true, title: FONT_TEMPLATE.title, subtitle: FONT_TEMPLATE.subtitle, proposer: '', order, nominees });
  await sleep(80);
  const missing = [];
  for (const nid of Object.keys(nominees)) { if ((await makeFontImages(id, nid)) === 'missing') missing.push(nominees[nid].font); }
  toast(missing.length ? `Listo. En esta compu no están instaladas: ${missing.join(', ')}. Generá esas imágenes desde una compu con Windows y Office.` : 'Categoría Mejor Font creada con sus imágenes', 7000);
  return id;
}
/* Copy whole categories (with nominees and their pictures) from another event, or duplicate them inside this one */
async function importCatsModal() {
  const evs = await DB.listEv().catch(() => ({}));
  const opts = Object.entries(evs).map(([k, v]) => ({ slug: k === '_main' ? '' : k, name: (v && v.name) || (k === '_main' ? 'Evento principal' : k.replace(/-/g, ' ')), t: (v && v.t) || 0 }))
    .sort((a, b) => b.t - a.t);
  if (!opts.some(o => o.slug === (EVENT || ''))) opts.unshift({ slug: EVENT || '', name: 'Este evento' });
  if (!opts.some(o => o.slug === '')) opts.push({ slug: '', name: 'Evento principal' });
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" style="max-width:640px"><div class="display" style="color:var(--gold);font-size:22px">Traer categorías</div>
    <p class="muted">Copia categorías completas, con sus nominados, comentarios e imágenes, desde otro evento. Elegir este mismo evento sirve para duplicar categorías. No se copian votos ni resultados.</p>
    <div class="row" style="gap:8px;align-items:flex-end"><label class="field grow"><span>Evento de origen</span><select id="icEv">${opts.map(o => `<option value="${esc(o.slug)}">${esc(o.slug === (EVENT || '') ? o.name + ' (duplicar)' : o.name)}</option>`).join('')}<option value="__other">Otro (escribir el nombre)</option></select></label>
      <label class="field grow hidden" id="icOtherW"><span>Nombre del evento</span><input type="text" id="icOther" placeholder="Por ejemplo: navidad 2027"></label><button class="btn small" id="icLoad" style="margin-bottom:10px">Ver categorías</button></div>
    <div id="icList" style="max-height:46vh;overflow:auto"></div>
    <div class="row" style="margin-top:14px;justify-content:space-between"><label class="row"><input type="checkbox" id="icAll"> Todas</label><div class="row"><button class="btn" data-x>Cancelar</button><button class="btn gold" data-ok>Traer seleccionadas</button></div></div></div>`;
  document.body.appendChild(bg);
  let src = null, cats = [];
  const srcSlug = () => $('#icEv', bg).value === '__other' ? eventSlug($('#icOther', bg).value) : $('#icEv', bg).value;
  const load = async () => {
    src = srcSlug(); $('#icList', bg).innerHTML = '<p class="muted">Cargando...</p>';
    const all = (await DB.getEv(src, 'cats').catch(() => null)) || {};
    cats = Object.entries(all).filter(([, c]) => c && c.type).map(([id, c]) => ({ id, ...c })).sort((a, b) => (a.order || 0) - (b.order || 0));
    $('#icList', bg).innerHTML = cats.map((c, i) => { const n = Object.keys(c.nominees || {}).length; return `<label class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><input type="checkbox" data-i="${i}"><span class="grow"><b>${esc(c.title || TYPE_LABEL[c.type] || c.type)}</b> <span class="muted">${esc(TYPE_SHORT[c.type] || c.type)}${n ? `, ${n} ${c.type === 'auction' ? 'objetos' : 'nominados'}` : ''}</span></span></label>`; }).join('') || '<p class="muted">Ese evento no tiene categorías. Revisá el nombre.</p>';
    $('#icAll', bg).checked = false;
  };
  $('#icEv', bg).onchange = () => { $('#icOtherW', bg).classList.toggle('hidden', $('#icEv', bg).value !== '__other'); if ($('#icEv', bg).value !== '__other') load(); };
  $('#icLoad', bg).onclick = load;
  $('#icAll', bg).onchange = e => $$('#icList input[type=checkbox]', bg).forEach(c => { c.checked = e.target.checked; });
  bg.onclick = async e => {
    if (e.target === bg || e.target.dataset.x !== undefined) return bg.remove();
    if (e.target.dataset.ok === undefined) return;
    const picked = $$('#icList input:checked', bg).map(c => cats[+c.dataset.i]);
    if (!picked.length) return toast('Marcá al menos una categoría');
    e.target.disabled = true; toast('Copiando...');
    // pictures are stored apart as images/{id}; bring the ones these categories use
    const refs = new Set(); const walk = v => { if (isRef(v)) refs.add(v.slice(4)); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    picked.forEach(walk);
    const upd = {};
    if (src !== (EVENT || '')) for (const id of refs) { const im = await DB.getEv(src, 'images/' + id).catch(() => null); if (im != null) upd['images/' + id] = im; }
    let max = Math.max(0, ...catsSorted().map(c => c.order || 0)), last = null;
    for (const c of picked) {
      const { id, ...data } = JSON.parse(JSON.stringify(c)); max += 10; last = newId();
      const nom = {}; for (const n of Object.values(data.nominees || {})) nom['n' + newId()] = n;
      if (data.nominees) data.nominees = nom;
      if (src === (EVENT || '')) data.title = (data.title || '') + ' (copia)';
      data.order = max; upd['cats/' + last] = data; void id;
    }
    await DB.update('', upd);
    bg.remove(); await sleep(80);
    toast(`${picked.length} ${picked.length === 1 ? 'categoría copiada' : 'categorías copiadas'}`);
    HostView.edSel = last; renderCatList(); buildCatEditor();
  };
  load();
}
/* ---------- countdown step ---------- */
const CD_SIZE = { m: 130, l: 180, xl: 240 };
function cdInner(ts, sec, end) {
  const rem = ts - DB.now();
  if (!(rem > 0)) return `<div class="cd-end">${esc(end || '¡Llegó la hora!')}</div>`;
  const t = Math.ceil(rem / 1000), d = Math.floor(t / 86400), h = Math.floor(t % 86400 / 3600), m = Math.floor(t % 3600 / 60), s2 = t % 60, p = n => String(n).padStart(2, '0');
  const u = (v, l) => `<div class="cd-u"><b>${v}</b><span>${l}</span></div>`, sep = '<div class="cd-sep">:</div>';
  return [d > 0 ? u(d, d === 1 ? 'día' : 'días') : '', u(p(h), 'horas'), u(p(m), 'minutos'), sec ? u(p(s2), 'segundos') : ''].filter(Boolean).join(sep);
}
function countdownHTML(cat) {
  const font = cat.font ? (loadFont(cat.font, FONTS_DISPLAY[cat.font]), `'${cat.font}', var(--display)`) : 'var(--display)';
  const ts = cat.targetTs || new Date(cat.target || 0).getTime() || 0, sec = cat.showSec !== false;
  return `<div class="sc sc-cd" style="--cdc:${esc(cat.color || 'var(--gold)')};--cdf:${esc(font)};--cds:${CD_SIZE[cat.size] || CD_SIZE.l}px">
    ${cat.title ? `<h1 class="cat-title cd-title">${esc(cat.title)}</h1>` : ''}
    <div class="cd" data-cd="${ts}" data-sec="${sec ? 1 : 0}" data-end="${esc(cat.endText || '')}">${cdInner(ts, sec, cat.endText)}</div>
    ${cat.subtitle ? `<p class="cat-sub">${esc(cat.subtitle)}</p>` : ''}</div>`;
}
setInterval(() => {
  document.querySelectorAll('[data-cd]').forEach(el => {
    const ts = +el.dataset.cd, html = cdInner(ts, el.dataset.sec === '1', el.dataset.end);
    if (el._h === html) return; el._h = html; el.innerHTML = html;
    const done = !(ts - DB.now() > 0);
    if (done && el._live && !el._done && VIEW === 'stage' && !el.closest('.mirror, #pmirror')) { el._done = 1; SFX.fanfare(); StageView.burst(); }
    el._live = 1; if (done) el._done = 1;
  });
}, 250);
/* ---------- credits: a movie-style roll; players buy their own lines in the shop ---------- */
const CREDITS_TEMPLATE = [
  'Dirección general | Javier Baimason', 'Desarrollado por | Baimason', 'Producción ejecutiva | El café de la oficina',
  'Guion | Nadie, todo fue improvisado', 'Catering | Las galletas de la reunión de las 3', 'Departamento legal | Un primo que vio Suits',
  'Control de calidad | El que siempre encuentra el bug el viernes', 'Efectos especiales | La conexión a internet',
  'Seguridad | Un pollo sin cabeza', 'Coordinación de memes | Todo el equipo',
  'Ningún pollo fue lastimado en esta producción | Bueno, uno', 'Agradecimiento especial | A vos, por quedarte hasta el final'
].join('\n');
const CR_SPEED = { xs: 28, s: 40, m: 55, f: 85 };
const CENSOR_TEMPLATE = ['Censurado por la gerencia | No seas cochino 🐷', 'Recursos Humanos | Ya te estamos buscando', 'El departamento legal | Prefiere no comentar', 'Este crédito | Fue lavado con jabón 🧼', 'Tu mamá | Vos no hablás así', 'Aviso | Este es un programa familiar 🐔'].join('\n');
function censorPhrases(cat) { const L = String(!String(cat.censorLines || '').trim() ? CENSOR_TEMPLATE : cat.censorLines).split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [r, ...n] = l.split('|'); return { role: (r || '').trim(), name: n.join('|').trim() }; }); return L.length ? L : [{ role: 'Censurado por la gerencia', name: 'No seas cochino 🐷' }]; }
const CR_EMOJI = ['🐔', '🙈', '🤐', '🧼', '🐷', '🌶️', '🚫'];
// light profanity check (Spanish, Costa Rican and English); the host decides what to do with flagged lines
const crNorm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[0@4]/g, m => ({ 0: 'o', '@': 'a', 4: 'a' })[m]).replace(/[1!]/g, 'i').replace(/3/g, 'e').replace(/\$/g, 's').replace(/[^a-zñ ]/g, '').replace(/(.)\1+/g, '$1');
const CR_BAD_PART = ['hijueput', 'hijodeput', 'putamadre', 'mierd', 'verga', 'pichaz', 'malparid', 'cabron', 'pendej', 'joput', 'maricon', 'folar', 'fuck', 'shit', 'bitch', 'pusy', 'ashole', 'nig', 'chucha', 'carepicha', 'comemierd'].map(crNorm);
const CR_BAD_WORD = ['hp', 'puta', 'puto', 'putas', 'putos', 'culo', 'culos', 'cono', 'polla', 'playo', 'zora', 'pera', 'pene', 'tetas', 'mamon', 'picha', 'ass', 'cock', 'dick', 'mierda'].map(crNorm);
function crBadWord(w) { const n = crNorm(w); if (!n) return false; return CR_BAD_WORD.includes(n) || CR_BAD_PART.some(p => p.length >= 4 && n.includes(p)); }
function crFlagged(e) { return [e.role, e.name].some(t => String(t || '').split(/\s+/).some(crBadWord)); }
function crCensorText(t, seed) { let i = 0; return String(t || '').split(/(\s+)/).map(w => crBadWord(w) ? CR_EMOJI[(seed + i++) % CR_EMOJI.length] : w).join(''); }
function crAuto(cat) { return cat.autoCensor === false ? 'off' : cat.autoCensor === 'phrase' ? 'rand' : 'emoji'; }
function crMode(e, cat) { return e.cens === 'cochino' ? 'rand' : e.cens || (crFlagged(e) && crAuto(cat) !== 'off' ? crAuto(cat) : 'none'); }
function crShown(e, id, cat) {
  const mode = crMode(e, cat);
  // a phrase picked by the host, or one chosen at random (always the same one for the same credit)
  if (mode === 'rand' || String(mode).startsWith('p:')) { const P = censorPhrases(cat), i = mode === 'rand' ? crHash(id) % P.length : Math.min(P.length - 1, +mode.slice(2) || 0); return P[i]; }
  if (mode === 'emoji') { const sd = [...id].reduce((a, c) => a + c.charCodeAt(0), 0); return { role: crCensorText(e.role, sd), name: crCensorText(e.name, sd + 3) }; }
  return { role: e.role, name: e.name };
}
function crHash(id) { let h = 2166136261; for (const c of String(id)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
// official lines with the bought ones mixed in; lines bought after the roll started go at the end, so people see them appear
function creditsEntries(cat, t0) {
  const seen = {};
  const off = String(cat.creditLines || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [r, ...n] = l.split('|'); const role = (r || '').trim(), name = n.join('|').trim(), b = 'o:' + role + '|' + name; seen[b] = (seen[b] || 0) + 1; return { role, name, key: b + (seen[b] > 1 ? '#' + seen[b] : '') }; });
  const bought = Object.entries(S.credits || {}).filter(([, e]) => e && (e.role || e.name)).sort((a, b) => (a[1].t || 0) - (b[1].t || 0));
  const order = Array.isArray(cat.crOrder) ? cat.crOrder : null, pos = {}; if (order) order.forEach((k, i) => pos[k] = i);
  // with a manual order (arranged in the editor), listed entries follow it; anything new still mixes in like before
  let out = order ? off.filter(e => pos[e.key] != null) : off.slice(); const late = [];
  for (const [id, e] of bought) {
    const sh = { ...crShown(e, id, cat), bought: true, censBy: crMode(e, cat) !== 'none' ? e.u : null, key: 'b:' + id, id };
    if (order && pos[sh.key] != null) out.push(sh);
    else if (t0 && (e.t || 0) > t0) late.push(sh); else if (!order) out.splice(crHash(id) % (out.length + 1), 0, sh); else sh.fresh = true, late.unshift(sh);
  }
  if (order) {
    out.sort((a, b) => pos[a.key] - pos[b.key]);
    for (const e of off) if (pos[e.key] == null) out.push(e);                       // new official lines go at the end
    for (const e of late.filter(x => x.fresh)) out.splice(crHash(e.id) % (out.length + 1), 0, e); // new purchases mix in
    return out.concat(late.filter(x => !x.fresh));
  }
  return out.concat(late);
}
function creditsListHTML(cat, t0) {
  return creditsEntries(cat, t0).map(e => `<div class="cr-it">${e.censBy ? `<div class="cr-cens">(Se le censuró este crédito a ${esc(realName(e.censBy))})</div>` : ''}${e.role ? `<div class="cr-role">${esc(e.role)}</div>` : ''}${e.name ? `<div class="cr-name">${esc(e.name)}</div>` : ''}</div>`).join('');
}
function creditsStageHTML(cat) {
  const st = S.stage || {};
  return `<div class="sc sc-cr"><div class="cr-track" data-crt="${st.t || DB.now()}" data-sp="${CR_SPEED[cat.speed] || CR_SPEED.s}" data-loop="${cat.loop === false ? 0 : 1}">
    <div class="cr-head">${esc(cat.title || 'Créditos')}</div><div data-bind="crlist"></div><div class="cr-fin">FIN</div></div>
    <div class="cr-buy">Compra tu lugar en los créditos en la tienda: ${coinHTML(creditPrice(), 's')}</div></div>`;
}
function creditPrice() { const c = catsSorted().find(x => x.type === 'credits'); return Math.max(1, +(c && c.price) || 10); }
// the roll moves with the clock, so a re-render or a late joiner lands exactly where everyone else is
(function crLoop() {
  document.querySelectorAll('[data-crt]').forEach(tr => {
    const box = tr.parentElement, H = box.offsetHeight || 1080, el = (DB.now() - +tr.dataset.crt) / 1000;
    const fin = tr.querySelector('.cr-fin'), stop = fin ? -(fin.offsetTop - H / 2 + fin.offsetHeight / 2) : -tr.offsetHeight, sp = +tr.dataset.sp || 40;
    // with "volver a empezar" the roll holds FIN for 6 seconds and starts again, so people keep buying until the host moves on
    const run = (H - stop) / sp, tt = tr.dataset.loop === '1' ? el % (run + 6) : el;
    tr.style.transform = `translateY(${Math.max(stop, H - tt * sp)}px)`;
  });
  requestAnimationFrame(crLoop);
})();
async function buyCredit(role, name) {
  role = String(role || '').trim().slice(0, 40); name = String(name || '').trim().slice(0, 40);
  if (!role || !name) return toast('Poné el cargo y el nombre');
  const price = creditPrice(); if (coinsOf(DB.uid) < price) return toast('No te alcanza');
  const id = newId();
  await DB.update('', { ['ledger/' + newId()]: { u: DB.uid, amt: -price, why: 'Créditos: ' + role, t: DB.now() }, ['credits/' + id]: { role, name, u: DB.uid, t: DB.now() } });
  announce(`${playerName(DB.uid)} compró un lugar en los créditos`);
  toast('Listo, salís en los créditos');
  return true;
}
function creditsOrderHTML(cat) {
  const list = creditsEntries(cat); if (!list.length) return '<p class="muted">Todavía no hay créditos.</p>';
  return `<div class="cr-ord">${list.map((e, i) => `<div class="cr-ord-it ${e.bought ? 'b' : ''}" data-id="${esc(e.key)}">${GRIP}<span class="cr-ord-n">${i + 1}</span><span class="grow"><span class="muted">${esc(e.role || '')}</span> ${esc(e.name || '')}${e.bought ? ` <span class="cr-tag">${e.censBy ? 'Comprado, censurado' : 'Comprado'}</span>` : ''}</span></div>`).join('')}</div>
    ${Array.isArray(cat.crOrder) ? '<button class="mini-btn" data-crmix style="margin-top:6px">Volver a mezclar al azar</button>' : ''}`;
}
// keeps the review list, the preview and the order list current while the editor stays open
function refreshCreditsEditor() {
  const rv = $('#crRev'); if (!rv) return; const cat = getCat(rv.dataset.cat); if (!cat) return;
  if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#crRev select')) return;
  const set = (el, h) => { if (el && el._h !== h) { el._h = h; el.innerHTML = h; } };
  set(rv, creditsReviewHTML(cat)); if (!$('#crOrd .dragging')) set($('#crOrd'), creditsOrderHTML(cat)); set($('#crPrev [data-bind="crprev"]'), creditsListHTML(cat));
  const pv = $('#crPrev'), sc = pv && $('.cr-prev-scale', pv); if (sc) sc.style.transform = `scale(${pv.clientWidth / 1600})`;
}
function creditsReviewHTML(cat) {
  const list = Object.entries(S.credits || {}).filter(([, e]) => e).sort((a, b) => (b[1].t || 0) - (a[1].t || 0));
  if (!list.length) return '<p class="muted">Todavía nadie compró créditos.</p>';
  const lab = { none: 'Tal cual', emoji: 'Con emojis' };
  return list.map(([id, e]) => {
    const fl = crFlagged(e), sh = crShown(e, id, cat), mode = crMode(e, cat), P = censorPhrases(cat), isP = mode === 'rand' || String(mode).startsWith('p:');
    return `<div class="cr-rev ${fl ? 'flag' : ''}"><div class="grow"><div><b>${esc(e.role)}</b>: ${esc(e.name)} <span class="muted">(${esc(playerName(e.u))})</span>${fl ? ' <span class="cr-flag">Posible grosería</span>' : ''}</div>
      ${mode !== 'none' ? `<div class="muted" style="font-size:12.5px">En pantalla: ${esc(sh.role)}: ${esc(sh.name)}</div>` : ''}</div>
      <div class="cr-ctl">${['none', 'emoji'].map(m => `<button class="mini-btn ${mode === m ? 'on' : ''}" data-crc="${id}" data-m="${m}">${lab[m]}</button>`).join('')}
        <select class="cr-psel ${isP ? 'on' : ''}" data-crp="${id}"><option value="" disabled ${isP ? '' : 'selected'}>Frase de censura</option><option value="rand" ${mode === 'rand' ? 'selected' : ''}>Una al azar</option>${P.map((x, i) => `<option value="p:${i}" ${mode === 'p:' + i ? 'selected' : ''}>${esc(x.name || x.role)}</option>`).join('')}</select>
        <button class="mini-btn" data-crd="${id}">Borrar</button></div></div>`;
  }).join('');
}
function buildMgEditor() {
  const box = $('#mgEd'); if (!box || typeof MG_CFG === 'undefined') return;
  box.innerHTML = `<p class="muted" style="font-size:13px">Aplican al próximo minijuego que arranque. Si dejás un campo vacío vuelve a su valor normal.</p>` + Object.entries(MG_CFG).map(([kind, def]) => `<div class="mg-ed"><div class="now-label" style="margin:10px 0 6px">${esc(def._t)}</div><div class="mg-ed-grid">${Object.entries(def).filter(([k]) => k !== '_t').map(([k, f]) => {
    const v = S.config.mg && S.config.mg[kind] && S.config.mg[kind][k];
    return `<label class="field"><span>${esc(f.l)}</span><input type="number" data-mk="${kind}" data-mf="${k}" min="${f.min}" max="${f.max}" placeholder="${f.d}" value="${v != null && v !== '' ? esc(String(v)) : ''}"></label>`;
  }).join('')}</div></div>`).join('') + `<button class="mini-btn" data-mgreset>Volver todo a los valores normales</button>`;
  const timers = {};
  box.oninput = e => {
    const i = e.target.closest('[data-mk]'); if (!i) return;
    const key = i.dataset.mk + '/' + i.dataset.mf; clearTimeout(timers[key]);
    timers[key] = setTimeout(() => { const f = MG_CFG[i.dataset.mk][i.dataset.mf], raw = i.value.trim(); DB.set('config/mg/' + key, raw === '' ? null : Math.max(f.min, Math.min(f.max, Math.round(Number(raw))))); }, 500);
  };
  box.onchange = e => { const i = e.target.closest('[data-mk]'); if (i && i.value !== '') { const f = MG_CFG[i.dataset.mk][i.dataset.mf]; i.value = Math.max(f.min, Math.min(f.max, Math.round(Number(i.value)))); } };
  box.onclick = e => { if (e.target.closest('[data-mgreset]') && confirm('¿Volver todos los minijuegos a sus valores normales?')) DB.set('config/mg', null).then(() => setTimeout(buildMgEditor, 60)); };
}
// race controls on the Show tab: start the race, music on or off, and how long it lasts while bets are still open
// after a race of a series has closed, the next one is one tap away
// the Show tab re-renders when the race changes phase on its own (betting, running, result)
setInterval(() => { if (VIEW !== 'host' || typeof MG === 'undefined') return; const m = S.mg, k = m && m.kind === 'race' ? m.id + MG.phase(m) + (racePresenting(m) >= 0) : ''; if (k !== setInterval.raceK) { setInterval.raceK = k; scheduleRender(); } }, 700);
function raceNextHTML() {
  const p = S.mg; if (!p || p.kind !== 'race' || !p.over) return '';
  const mus = p.music && !p.cancel ? '<button class="btn small gold" data-q="rc-mus">Parar música</button>' : '';
  return ((p.round || 1) < (p.rounds || 1) ? `<button class="btn small gold" data-q="rc-next">Siguiente carrera (${(p.round || 1) + 1} de ${p.rounds})</button>` : '') + mus;
}
// manual showcase: tap a racer to put their card on the big screen, it stays until you pick another
function racePresPickHTML(m) {
  const R = Array.isArray(m.racers) ? m.racers : [], cur = m.presI == null ? null : String(m.presI);
  return `<div class="rc-pres"><span class="muted" style="font-size:12.5px;width:100%">Presentar a mano (se queda en pantalla hasta que elijas otro):</span>${R.map((r, i) => `<button class="btn small ${cur === String(i) ? 'gold' : ''}" data-q="rc-pi" data-i="${i}"><span class="rc-dot" style="background:${esc(r.col)}"></span>${i + 1}. ${esc(r.name)}</button>`).join('')}
    <button class="btn small ${cur === 'all' ? 'gold' : ''}" data-q="rc-pi" data-i="all">Todos juntos</button>${cur != null ? '<button class="btn small" data-q="rc-pi" data-i="off">Ocultar</button>' : ''}</div>`;
}
function raceControlsHTML() {
  const m = MG.meta(); if (!m || m.kind !== 'race') return '';
  const ph = MG.phase(m), opts = [6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 75, 90], dur = m.dur || 15;
  if (!opts.includes(dur)) opts.push(dur), opts.sort((a, b) => a - b);
  const mus = (S.config.race || {}).music === 'none' ? '' : `<button class="btn small ${m.music ? 'gold' : ''}" data-q="rc-mus">${m.music ? 'Parar música' : 'Empezar música'}</button>`;
  const next = ph === 'res' && (m.round || 1) < (m.rounds || 1) ? `<button class="btn small gold" data-q="rc-next">Siguiente carrera (${(m.round || 1) + 1} de ${m.rounds})</button>` : '';
  return `<div class="rc-ctl"><span class="rc-lbl">${m.rounds > 1 ? `Carrera ${m.round} de ${m.rounds}` : 'Carrera'}</span>${next}${ph === 'intro' ? `<button class="btn small red" data-q="rc-go">Arrancar carrera</button><button class="btn small" data-q="rc-pres">${racePresenting(m) >= 0 && m.presI == null ? 'Presentando...' : 'Presentación automática'}</button>
    <label class="rc-dur">Duración <select id="rcDur">${opts.map(o => `<option value="${o}" ${o === dur ? 'selected' : ''}>${o} s</option>`).join('')}</select></label>` : `<span class="muted" style="font-size:13px">${ph === 'main' ? 'Corriendo (' + dur + ' s aprox.)' : 'Terminó'}</span>`}${mus}${ph === 'intro' ? racePresPickHTML(m) : ''}</div>`;
}
function buildRaceEditor() {
  const box = $('#raceEd'); if (!box || typeof raceRoster !== 'function') return;
  const c = S.config.race || {}, R = raceRoster(), mode = c.music || 'cancan';
  box.innerHTML = `<div class="row" style="gap:10px;flex-wrap:wrap"><label class="field grow"><span>Qué corre (en plural, sale en el título)</span><input type="text" id="raceAnimal" maxlength="24" placeholder="pollos" value="${esc(c.animal || '')}"></label>
      <label class="field" style="width:170px"><span>Carreras seguidas</span><input type="number" id="raceRounds" min="1" max="10" placeholder="3" value="${c.rounds != null ? esc(String(c.rounds)) : ''}"></label></div>
    <p class="muted" style="font-size:13px;margin-top:-6px">El título queda como "Carrera de ${esc(c.animal || 'pollos')}". En cada carrera se apuesta de nuevo y los talentos secretos se vuelven a repartir.</p>
    <p class="muted" style="font-size:13px">De 3 a 8 corredores. Cada uno puede ser un emoji o una foto. Los cambios aplican a la próxima carrera que arranque.</p>
    ${R.map((r, i) => `<div class="race-ed" data-i="${i}"><label class="race-ph" title="Subir foto">${r.img ? `<img ${srcAttr(r.img)} alt="" ${r.flip ? 'style="transform:scaleX(-1)"' : ''}>` : `<span>${esc(r.e || '🐔')}</span>`}<input type="file" accept="image/*" data-rph hidden></label>
      <input type="text" class="race-e" value="${esc(r.e || '🐔')}" maxlength="16" title="Emoji" ${r.img ? 'disabled' : ''}>
      <input type="text" class="race-n grow" value="${esc(r.name)}" maxlength="24" placeholder="Nombre">
      <input type="color" class="race-c" value="${esc(/^#[0-9a-f]{6}$/i.test(r.col || '') ? r.col : '#ffffff')}">
      <button class="mini-btn ${r.flip ? 'on' : ''}" data-rflip title="Voltear para que mire hacia la meta">Voltear</button>${r.img ? '<button class="mini-btn" data-rnoimg>Quitar foto</button>' : ''}<button class="mini-btn" data-rdel>Quitar</button></div>`).join('')}
    <div class="row" style="gap:6px;margin:6px 0 14px"><button class="mini-btn" data-radd>Agregar corredor</button><button class="mini-btn" data-rreset>Volver a los 5 pollos de fábrica</button></div>
    <div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end"><label class="field grow"><span>Música durante la carrera</span><select id="raceMus">
      <option value="cancan" ${mode === 'cancan' ? 'selected' : ''}>Galop de carrera (chiptune, viene incluida)</option><option value="custom" ${mode === 'custom' ? 'selected' : ''}>Un archivo de audio mío</option><option value="none" ${mode === 'none' ? 'selected' : ''}>Sin música</option></select></label>
      ${mode === 'custom' ? `<label class="btn small" style="margin-bottom:14px">${c.musicRef ? 'Cambiar archivo' : 'Subir archivo'}<input type="file" accept="audio/*" id="raceMusFile" hidden></label>` : ''}
      <button class="mini-btn" id="raceMusTest" style="margin-bottom:14px">Probar 5 segundos</button></div>
    ${mode === 'custom' ? `<p class="muted" style="font-size:12.5px;margin-top:-6px">${c.musicRef ? 'Archivo cargado. ' : 'Todavía no subiste ningún archivo. '}Máximo 4 MB (un MP3 de unos 3 minutos). Suena solo en la pantalla compartida.</p>` : ''}
    <label class="row" style="gap:6px"><input type="checkbox" id="raceSlow" ${c.slowmo === false ? '' : 'checked'}> Cámara lenta en la llegada (con zoom a la meta)</label>
    <label class="row" style="gap:6px"><input type="checkbox" id="racePres" ${c.present === false ? '' : 'checked'}> Presentar a los corredores uno por uno antes de la primera carrera</label>
    <label class="row" style="gap:6px"><input type="checkbox" id="raceHold" ${c.hold === false ? '' : 'checked'}> La carrera espera a que yo toque "Arrancar carrera" en el Show</label>
    <label class="row" style="gap:6px"><input type="checkbox" id="raceAuto" ${c.autoMusic ? 'checked' : ''}> La música arranca sola al abrir la carrera</label>`;
  const read = () => [...box.querySelectorAll('.race-ed')].map(r => { const i = +r.dataset.i, o = R[i] || {}; return { name: $('.race-n', r).value.trim() || o.name || 'Pollo', e: firstEmoji($('.race-e', r).value) || '🐔', col: $('.race-c', r).value, img: o.img || '', flip: !!o.flip }; });
  const save = list => DB.update('config/race', { racers: list }).then(() => setTimeout(buildRaceEditor, 60));
  box.oninput = debounce(e => {
    if (e.target.id === 'raceAnimal') return DB.update('config/race', { animal: e.target.value.trim() || null });
    if (e.target.id === 'raceRounds') { const v = e.target.value.trim(); return DB.update('config/race', { rounds: v === '' ? null : Math.max(1, Math.min(10, Math.round(+v) || 1)) }); }
    if (e.target.closest('.race-ed') && e.target.type !== 'file') DB.update('config/race', { racers: read() });
  }, 500);
  box.onchange = async e => {
    const r = e.target.closest('.race-ed');
    if (r && e.target.dataset.rph !== undefined && e.target.files[0]) {
      // PNG, WebP and GIF keep their transparency; plain photos stay as JPEG to weigh less
      const f = e.target.files[0], alpha = /png|webp|gif/i.test(f.type); const list = read();
      list[+r.dataset.i].img = await storeImage(await fileToDataURL(f, 400, 0.85, alpha)); return save(list);
    }
    if (e.target.id === 'raceMus') return DB.update('config/race', { music: e.target.value }).then(() => setTimeout(buildRaceEditor, 60));
    if (e.target.id === 'raceSlow') return DB.update('config/race', { slowmo: e.target.checked });
    if (e.target.id === 'racePres') return DB.update('config/race', { present: e.target.checked });
    if (e.target.id === 'raceHold') return DB.update('config/race', { hold: e.target.checked });
    if (e.target.id === 'raceAuto') return DB.update('config/race', { autoMusic: e.target.checked });
    if (e.target.id === 'raceMusFile' && e.target.files[0]) {
      const f = e.target.files[0]; if (f.size > 4 * 1024 * 1024) return toast('Ese archivo pesa más de 4 MB');
      const data = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(f); });
      toast('Subiendo la música...'); const ref = await storeImage(data); await DB.update('config/race', { musicRef: ref }); toast('Música lista'); return setTimeout(buildRaceEditor, 60);
    }
  };
  box.onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const r = b.closest('.race-ed');
    if (b.dataset.radd !== undefined) { const list = read(); if (list.length >= 8) return toast('Máximo 8 corredores'); list.push({ name: 'Pollo ' + (list.length + 1), e: '🐔', col: '#ffffff', img: '' }); return save(list); }
    if (b.dataset.rdel !== undefined) { const list = read(); if (list.length <= 3) return toast('Tienen que ser al menos 3'); list.splice(+r.dataset.i, 1); return save(list); }
    if (b.dataset.rflip !== undefined) { const list = read(); list[+r.dataset.i].flip = !list[+r.dataset.i].flip; return save(list); }
    if (b.dataset.rnoimg !== undefined) { const list = read(); list[+r.dataset.i].img = ''; return save(list); }
    if (b.dataset.rreset !== undefined && confirm('¿Volver a los 5 pollos de fábrica?')) return DB.update('config/race', { racers: null }).then(() => setTimeout(buildRaceEditor, 60));
    if (b.id === 'raceMusTest') { SFX.enable(); RaceMusic.update(true, 1); clearTimeout(RaceMusic.testT); RaceMusic.testT = setTimeout(() => RaceMusic.update(false), 5000); }
  };
}
function buildEmojiEditor() {
  const box = $('#emoEd'); if (!box) return;
  const opts = sel => Object.entries(EMOJI_SOUNDS).map(([k, v]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${esc(v)}</option>`).join('');
  const sec = (kind, title, hint) => `<div class="section-label">${title}</div><p class="muted" style="font-size:12.5px;margin-top:-4px">${hint}</p>
    <div class="emo-list">${emojiSet(kind).map((x, i) => `<div class="emo-ed" data-k="${kind}" data-i="${i}"><input type="text" class="emo-in" value="${esc(x.e)}" maxlength="16"><select class="emo-snd">${opts(x.s || '')}</select><button class="mini-btn" data-play="${i}" title="Escuchar">Escuchar</button><button class="mini-btn" data-del="${i}">Quitar</button></div>`).join('')}</div>
    <div class="row" style="gap:6px;margin:6px 0 14px"><button class="mini-btn" data-add="${kind}">Agregar emoji</button><button class="mini-btn" data-reset="${kind}">Volver a los de fábrica</button></div>`;
  box.innerHTML = sec('exclusive', 'Emojis exclusivos', 'Se compran en la tienda o salen en la caja misteriosa. Cada uno lo puede tener una sola persona.')
    + sec('reactions', 'Reacciones de todos', 'Los botones que todos tienen en el teléfono para reaccionar.');
  const read = kind => [...box.querySelectorAll(`.emo-ed[data-k="${kind}"]`)].map(r => ({ e: firstEmoji($('.emo-in', r).value), s: $('.emo-snd', r).value })).filter(x => x.e);
  const save = kind => DB.update('config/emojiSet', { [kind]: read(kind) });
  box.oninput = debounce(e => { const r = e.target.closest('.emo-ed'); if (r && e.target.classList.contains('emo-in')) save(r.dataset.k); }, 500);
  box.onchange = e => { const r = e.target.closest('.emo-ed'); if (!r) return; if (e.target.classList.contains('emo-in')) e.target.value = firstEmoji(e.target.value); save(r.dataset.k); if (e.target.classList.contains('emo-snd')) { SFX.enable(); SFX.emoji(e.target.value); } };
  box.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return; const r = b.closest('.emo-ed');
    if (b.dataset.play !== undefined) { SFX.enable(); return SFX.emoji($('.emo-snd', r).value); }
    if (b.dataset.del !== undefined) { const k = r.dataset.k, list = read(k); list.splice(+r.dataset.i, 1); if (!list.length) return toast('Dejá al menos uno'); await DB.update('config/emojiSet', { [k]: list }); return setTimeout(buildEmojiEditor, 80); }
    if (b.dataset.add) { const k = b.dataset.add, list = read(k); list.push({ e: k === 'reactions' ? '🎉' : '🐙', s: '' }); await DB.update('config/emojiSet', { [k]: list }); return setTimeout(buildEmojiEditor, 80); }
    if (b.dataset.reset && confirm('¿Volver a los emojis y sonidos de fábrica en esta lista?')) { await DB.update('config/emojiSet', { [b.dataset.reset]: null }); return setTimeout(buildEmojiEditor, 80); }
  };
}
function champsModal(cat) {
  const es = hallEntries().filter(e => e.winner && e.winner !== 'Nadie');
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal"><div class="display" style="color:var(--gold);font-size:22px">Batalla de campeones</div><p class="muted">Elegí ganadores de años anteriores para que compitan en "${esc(cat.title)}".</p>
    ${es.map((e, i) => `<label class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><input type="checkbox" data-i="${i}"><span class="grow"><b>${esc(e.winner)}</b> <span class="muted">${esc(e.title)} (${e.year})</span></span></label>`).join('') || '<p class="muted">Todavía no hay ganadores marcados en el Salón de la Fama.</p>'}
    <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn" data-x>Cancelar</button><button class="btn gold" data-ok>Agregar seleccionados</button></div></div>`;
  document.body.appendChild(bg);
  bg.onclick = async e => {
    if (e.target === bg || e.target.dataset.x !== undefined) return bg.remove();
    if (e.target.dataset.ok !== undefined) {
      let max = Math.max(0, ...nomineesOf(cat).map(n => n.order || 0)); const o = {};
      $$('input:checked', bg).forEach(c => { const en = es[+c.dataset.i]; max += 10; o[newId()] = { name: en.winner, comment: `Ganador de "${en.title}" en ${en.year}`, img: en.img || '', order: max }; });
      if (Object.keys(o).length) await DB.update(`cats/${cat.id}/nominees`, o);
      bg.remove(); await sleep(60); buildCatEditor();
    }
  };
}

/* ---------- host: hall of fame editor ---------- */
function buildHallEditor(el) {
  const by = {};
  hallEntries().forEach(e => { (by[e.year] = by[e.year] || []).push(e); });
  const years = Object.keys(by).sort((a, b) => b - a);
  el.innerHTML = `<div class="card hall-ed"><div class="row"><div class="grow muted">Hacé clic en un nominado para marcarlo como ganador. Las categorías que se votan en vivo se agregan solas al año actual.</div>
    <button class="btn small" id="addYear">Agregar año</button>${!(S.hall[2023] || S.hall[2024]) ? '<button class="btn small gold" id="seedHall">Cargar 2023 y 2024</button>' : ''}</div>
    ${years.map(y => `<div class="row"><div class="yr grow">${y}</div><button class="btn small" data-addentry="${y}">Agregar categoría</button></div>${by[y].map(e => `
      <div class="he" data-y="${y}" data-id="${e.id}"><div class="row"><input type="text" data-h="title" value="${esc(e.title)}" class="grow" style="font-weight:700"><div class="hi"></div><button class="mini-btn" data-hx="edit">Editar nominados</button><button class="mini-btn" data-hx="del">Eliminar</button></div>
      <div class="nl">${(e.nominees || []).map(n => `<button data-win="${esc(n)}" class="${e.winner === n ? 'w' : ''}">${esc(n)}</button>`).join('')}${e.winner && !(e.nominees || []).includes(e.winner) ? `<button class="w" disabled>${esc(e.winner)}</button>` : ''}</div>
      <textarea class="hidden" data-h="nominees" rows="4" style="margin-top:8px" placeholder="Un nominado por línea">${esc((e.nominees || []).join('\n'))}</textarea></div>`).join('')}`).join('') || '<p class="muted">Vacío.</p>'}</div>`;
  $$('.he', el).forEach(he => {
    const y = he.dataset.y, id = he.dataset.id, path = `hall/${y}/${id}`; const e = S.hall[y][id];
    $('.hi', he).appendChild(Object.assign(imgDrop(e.img, v => DB.update(path, { img: v }), 'Imagen ganador'), { style: 'width:70px;height:50px;font-size:10px' }));
    $('[data-h=title]', he).addEventListener('input', debounce(ev => DB.update(path, { title: ev.target.value }), 400));
    const ta = $('[data-h=nominees]', he);
    ta.addEventListener('input', debounce(() => DB.update(path, { nominees: ta.value.split('\n').map(s => s.trim()).filter(Boolean) }), 500));
    he.addEventListener('click', async ev => {
      const t = ev.target;
      if (t.dataset.win !== undefined) { const cur = S.hall[y][id].winner; await DB.update(path, { winner: cur === t.dataset.win ? '' : t.dataset.win }); await sleep(60); buildHallEditor(el); }
      if (t.dataset.hx === 'edit') { if (!ta.classList.toggle('hidden')) ta.focus(); else { await sleep(600); buildHallEditor(el); } }
      if (t.dataset.hx === 'del' && confirm('¿Eliminar esta entrada del Salón de la Fama?')) { await DB.remove(path); await sleep(60); buildHallEditor(el); }
    });
  });
  $$('[data-addentry]', el).forEach(b => b.onclick = async () => { await DB.set(`hall/${b.dataset.addentry}/${newId()}`, { title: 'Nueva categoría', nominees: [], winner: '', img: '', order: 999 }); await sleep(60); buildHallEditor(el); });
  $('#addYear').onclick = async () => { const y = prompt('¿Qué año?', String((S.config.year || new Date().getFullYear()) - 1)); if (!y || !/^\d{4}$/.test(y)) return; await DB.set(`hall/${y}/${newId()}`, { title: 'Nueva categoría', nominees: [], winner: '', img: '', order: 999 }); await sleep(60); buildHallEditor(el); };
  if ($('#seedHall')) $('#seedHall').onclick = async () => { await seedHall(); await sleep(80); buildHallEditor(el); };
}
async function optimizeImages() {
  const all = (await DB.get('')) || {}; const o = {}; const used = new Set(); let moved = 0, removed = 0;
  const visit = (path, v) => {
    if (!v || typeof v !== 'string') return;
    if (isRef(v)) { used.add(v.slice(4)); return; }
    if (v.startsWith('data:')) { const id = newId() + moved; o['images/' + id] = v; o[path] = 'ref:' + id; used.add(id); moved++; }
  };
  for (const [cid, c] of Object.entries(all.cats || {})) {
    visit(`cats/${cid}/img`, c.img);
    for (const [nid, n] of Object.entries(c.nominees || {})) { visit(`cats/${cid}/nominees/${nid}/img`, n.img); visit(`cats/${cid}/nominees/${nid}/imgV`, n.imgV); }
  }
  for (const [y, m] of Object.entries(all.hall || {})) for (const [id, e] of Object.entries(m || {})) visit(`hall/${y}/${id}/img`, e.img);
  for (const [gid, g] of Object.entries(all.gifts || {})) visit(`gifts/${gid}/img`, g && g.img);
  for (const [gl, x] of Object.entries(all.giftlog || {})) visit(`giftlog/${gl}/img`, x && x.img);
  for (const [pid, pr] of Object.entries(all.proposals || {})) for (const [nid, n] of Object.entries((pr && pr.nominees) || {})) visit(`proposals/${pid}/nominees/${nid}/img`, n && n.img);
  for (const id of Object.keys(all.images || {})) if (!used.has(id)) { o['images/' + id] = null; removed++; }
  if (Object.keys(o).length) await DB.update('', o);
  return { moved, removed };
}
async function seedHall() {
  const o = {};
  for (const [y, list] of Object.entries(window.POLLO_SEED_HALL || {})) list.forEach(([title, noms], i) => { o[`${y}/seed${i}`] = { title, nominees: noms, winner: '', img: '', order: i * 10 }; });
  await DB.update('hall', o);
}
async function seedShow() {
  const o = {};
  (window.POLLO_SEED_SHOW || []).forEach((c, i) => {
    const id = newId() + i; const cat = { type: c.type, title: c.title, subtitle: c.subtitle || '', proposer: c.proposer || '', order: (i + 1) * 10 };
    if (c.prompt) cat.prompt = c.prompt; if (c.seconds) cat.seconds = c.seconds; if (c.rounds) cat.rounds = c.rounds;
    if (c.nominees) { cat.nominees = {}; c.nominees.forEach(([name, comment, effect], k) => { cat.nominees['n' + k + newId()] = { name, comment, img: '', order: (k + 1) * 10, ...(effect ? { effect } : {}) }; }); }
    o[id] = cat;
  });
  await DB.update('cats', o);
}

/* ---------- host: players & settings ---------- */
function renderPlayersTab(el) {
  const uids = Object.keys(S.players || {}).sort((a, b) => playerName(a).localeCompare(playerName(b)));
  const html = `<div class="card"><div class="now-label" style="margin-bottom:8px">${uids.length} perfiles, ${onlineUids().length} conectados</div>${uids.map(u => `<div class="pl-row"><span class="dot ${isOnline(u) ? 'on' : ''}"></span>${avatarHTML(u, 40)}<b class="grow">${esc(playerName(u))}</b>
    <span class="inv-mini">${invOf(u).map(i => `<span class="ichip k-${isSteal(i.k) ? 'steal' : i.k}" title="${esc(SHOP[i.k].name)}">${esc(SHOP[i.k].name)}${i.ch ? ` ${i.ch}` : ''}</span>`).join('')}${hatsOf(u).length ? `<span class="ichip">${hatsOf(u).length} sombr.</span>` : ''}</span>
    <span class="muted">Quiniela ${oracleScores()[u] || 0} / Detective ${detectiveScores()[u] || 0}</span>${coinHTML(coinsOf(u), 's')}<button class="mini-btn" data-kick="${u}">Quitar</button></div>`).join('') || '<p class="muted">Nadie ha entrado todavía.</p>'}</div>
    <div class="card" style="margin-top:14px"><div class="now-label" style="margin-bottom:8px">Tienda y objetos</div>
      <div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:10px">${SHOP_SALE.map(k => `<span class="ichip">${esc(SHOP[k].name)}: ${shopStock(k)} en tienda, ${inPlay(k)} en juego, ${shopPrice(k)} c/u</span>`).join('')}</div>
      <div class="itemlog">${Object.values(S.itemlog || {}).filter(Boolean).sort((a, b) => b.t - a.t).slice(0, 60).map(l => `<div><span class="muted">${new Date(l.t).toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' })}</span> ${esc(itemLogText(l))}</div>`).join('') || '<p class="muted">Todavía nadie ha comprado nada.</p>'}</div></div>`;
  if (el._h !== html) { el._h = html; el.innerHTML = html; $$('[data-kick]', el).forEach(b => b.onclick = () => { if (confirm(`¿Quitar a ${playerName(b.dataset.kick)}? Puede volver a entrar.`)) DB.remove('players/' + b.dataset.kick); }); }
}
function buildSettings(el) {
  const c = S.config;
  el.innerHTML = `<div class="h-grid"><div class="card"><div class="now-label">Evento</div>
    <label class="field"><span>Nombre del evento</span><input type="text" data-c="title"></label>
    <label class="field"><span>Subtítulo de la portada (opcional, reemplaza al año)</span><input type="text" data-c="subtitle" placeholder="Ej: Powered by AI"></label>
    <label class="field"><span>Mensaje de cierre (pantalla final)</span><input type="text" data-c="endTitle" placeholder="Gracias por venir"></label>
    <label class="field"><span>Subtítulo del cierre</span><input type="text" data-c="endSubtitle" placeholder="Nos vemos en el próximo año"></label>
    <label class="field"><span>Año (para guardar los ganadores en el Salón de la Fama)</span><input type="number" data-c="year"></label>
    <div class="row" style="gap:10px"><label class="field grow"><span>Nombre de las monedas</span><input type="text" data-c="coinName" placeholder="Pollo Monedas"></label>
      <label class="field" style="max-width:170px"><span>Letra en la moneda</span><input type="text" data-c="coinSymbol" maxlength="2" placeholder="P"></label>
      <label class="field" style="max-width:200px"><span>Premio por atinarle a la quiniela</span><input type="number" min="0" max="500" data-c="oracleCoins" placeholder="20"></label></div>
    <p class="muted" style="font-size:12.5px;margin-top:-6px">Votar por una opción del podio también paga: el 1° lugar el doble de ese premio, el 2° lo mismo y el 3° la mitad. La quiniela y el voto se cobran por aparte.</p>
    <label class="field"><span>PIN del host</span><input type="text" data-c="pin"></label>
    <label class="row" style="margin-top:12px"><input type="checkbox" id="allowDoodle" ${c.allowDoodle === false ? '' : 'checked'}> Permitir garabatos sobre la pantalla compartida</label>
    <div class="now-label" style="margin-top:20px">Cámara del presentador</div>
    <p class="muted" style="font-size:14px;margin:6px 0">Sale en una esquina de la pantalla compartida. La cámara se abre en la pestaña de la pantalla (la primera vez te pide permiso ahí) y el video no sale de esa compu.</p>
    <label class="row"><input type="checkbox" id="camOn" ${c.cam && c.cam.on ? 'checked' : ''}> Mostrar mi cámara</label>
    <div class="row" style="margin-top:8px;align-items:flex-end">
      <label class="field grow"><span>Cámara</span><select id="camDev"></select></label><button class="btn small" id="camScan" type="button" style="margin-bottom:10px">Buscar cámaras</button></div>
    <div class="row" style="align-items:flex-end">
      <label class="field grow"><span>Fondo</span><select data-cam="mode"><option value="remove">Borrar fondo</option><option value="blur">Desenfocar fondo</option><option value="none">Sin cambios</option></select></label>
      <label class="field grow"><span>Forma (sin borrar fondo)</span><select data-cam="shape"><option value="circle">Círculo</option><option value="rect">Rectángulo</option></select></label></div>
    <div class="row" style="align-items:flex-end">
      <label class="field grow"><span>Esquina</span><select data-cam="corner"><option value="br">Abajo a la derecha</option><option value="bl">Abajo a la izquierda</option><option value="tr">Arriba a la derecha</option><option value="tl">Arriba a la izquierda</option></select></label>
      <label class="field grow"><span>Tamaño</span><select data-cam="size"><option value="s">Chico</option><option value="m">Mediano</option><option value="l">Grande</option></select></label>
      <label class="field grow"><span>Espejo</span><select data-cam="mirror"><option value="1">Sí</option><option value="0">No</option></select></label></div>
    <div class="now-label" style="margin-top:20px">Apariencia</div>
    <div class="row" style="align-items:flex-end;margin-top:8px">
      <label class="field grow"><span>Letra de los títulos</span><select id="fontD">${Object.keys(FONTS_DISPLAY).map(f => `<option value="${esc(f)}">${esc(f)}${f === 'Bungee' ? ' (original)' : ''}</option>`).join('')}</select></label>
      <label class="field grow"><span>Letra del texto</span><select id="fontB">${Object.keys(FONTS_BODY).map(f => `<option value="${esc(f)}">${esc(f)}${f === 'Outfit' ? ' (original)' : ''}</option>`).join('')}</select></label></div>
    <label class="row" style="margin:-4px 0 10px"><input type="checkbox" id="fontCaps" ${(c.fonts && c.fonts.caps === false) ? '' : 'checked'}> Títulos en mayúsculas</label>
    <div class="row" style="align-items:flex-end;gap:10px;flex-wrap:wrap">
      <label class="field grow"><span>Tema de colores</span><select id="themeSel">${Object.entries(THEMES).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Color de títulos</span><input type="color" id="thTitle" style="width:80px;height:44px;padding:2px"></label>
      <label class="field"><span>Color secundario</span><input type="color" id="thAcc" style="width:80px;height:44px;padding:2px"></label>
      <button class="mini-btn" id="thReset" style="margin-bottom:14px">Usar los colores del tema</button></div>
    <div class="font-preview"><div class="fp-d">Pollo Awards ${esc(c.year || '')}</div><div class="fp-b">Mejor Frescoleche: la revancha. Porque el año pasado hubo fraude.</div></div>
    <div class="row" style="align-items:flex-start;gap:18px;margin-top:8px">
      <div><div class="muted" style="font-size:13px;font-weight:600;margin-bottom:4px">TROFEO (PNG transparente, 512 x 512)</div><div id="logoDrop"></div><button class="mini-btn" id="logoReset" style="margin-top:6px">Usar el trofeo original</button></div>
      <div class="grow"><div class="muted" style="font-size:13px;font-weight:600;margin-bottom:4px">FONDO DE LA PANTALLA (JPG o PNG, 1920 x 1080)</div><div id="bgDrop"></div><button class="mini-btn" id="bgReset" style="margin-top:6px">Quitar fondo</button>
        <label class="field"><span>Oscurecer fondo: <b id="dimVal">${c.bgDim ?? 45}</b>%</span><input type="range" min="0" max="85" id="bgDim" value="${c.bgDim ?? 45}" style="width:100%"></label></div></div>
    <div class="now-label" style="margin-top:20px">Links</div>
    <label class="field"><span>Link para entrar que se muestra en pantalla y en el QR (opcional)</span><input type="text" data-c="joinUrl" placeholder="Vacío = el link de esta página"></label>
    <p>Jugadores: <b>${esc(joinURL())}</b></p><p>Pantalla para compartir en Meet: <b>${esc(viewURL('stage'))}</b></p>
    <p class="muted">Tip: en Meet compartí la <b>pestaña</b> de la pantalla (no la ventana) y marcá "Compartir también el audio de la pestaña" para que suenen el redoble y la fanfarria. Tocá "Activar sonido" una vez.</p></div>
    <details class="card fold" id="emoCard"><summary class="now-label">Emojis y sonidos <span class="muted fold-hint">tocá para abrir</span></summary>
      <p class="muted" style="font-size:13px">Los sonidos suenan en la pantalla compartida cuando alguien manda ese emoji (con el sonido activado). Para cambiar un emoji, borrá el que está y pegá otro.</p>
      <div id="emoEd"></div>
    </details>
    <details class="card fold" id="mgCard"><summary class="now-label">Tiempos y números de los minijuegos <span class="muted fold-hint">tocá para abrir</span></summary>
      <div id="mgEd"></div>
    </details>
    <details class="card fold" id="raceCard"><summary class="now-label">Carrera de animales <span class="muted fold-hint">tocá para abrir</span></summary>
      <div id="raceEd"></div>
    </details>
    <details class="card fold"><summary class="now-label">Noticias de la Batalla de Kaijus <span class="muted fold-hint">tocá para abrir</span></summary>
      <p class="muted" style="font-size:13px">Lo que sale en la barra de ÚLTIMA HORA. Una opción por línea: si hay varias, sale una al azar. Si borrás todo el texto de una caja, vuelven las de fábrica.</p>
      ${typeof KX_NEWS !== 'undefined' ? KX_NEWS.map(n => `<label class="field"><span>${esc(n.label)}${n.vars ? ` <span class="muted">(${esc(n.vars)})</span>` : ''}</span><textarea data-c="news_${n.k}" data-def="${esc(n.def.join('\n'))}" rows="${Math.min(9, Math.max(2, n.def.length))}"></textarea></label>`).join('') : ''}
    </details>
    <div class="card"><div class="now-label">Datos</div>
    <div class="section-label">Eventos</div>
    <p class="muted" style="font-size:13px;margin:0 0 8px">Cada evento tiene sus propias categorías, jugadores, monedas, tienda y Salón de la Fama. Estás en: <b>${EVENT ? esc(eventLabel()) : 'el evento principal'}</b>.</p>
    <div class="row" style="gap:8px;align-items:flex-end"><label class="field grow"><span>Abrir o crear otro evento</span><input type="text" id="evName" placeholder="Por ejemplo: navidad 2027"></label><button class="btn small gold" id="evGo" style="margin-bottom:10px">Abrir su host</button>${EVENT ? `<a class="btn small" style="margin-bottom:10px" href="${viewURL('host', '')}">Volver al principal</a>` : ''}</div>
    <div class="muted" style="font-size:12.5px" id="evPrev"></div>
    <div class="row" style="margin-top:10px"><button class="btn" id="exp">Exportar respaldo</button><button class="btn" id="imp">Importar respaldo</button></div>
    <div class="row" style="margin-top:10px"><button class="btn" id="optImg">Optimizar imágenes</button><button class="btn" id="restoreAv">Restaurar avatares vandalizados</button><button class="btn" id="seedS">Agregar categorías de ejemplo</button>${!(S.hall[2023] || S.hall[2024]) ? '<button class="btn" id="seedH">Cargar historial 2023 y 2024</button>' : ''}</div>
    <div class="row" style="margin-top:22px"><button class="btn red" id="resetShow">Reiniciar show</button></div><p class="muted" style="font-size:14px">Borra votos, quinielas, dibujos, resultados y garabatos, y vuelve a la sala de espera. Mantiene categorías, jugadores y Salón de la Fama.</p>
    <div class="row" style="margin-top:12px"><button class="btn red" id="wipe">Borrar TODO</button></div></div></div>`;
  $$('[data-c]', el).forEach(inp => {
    const f = inp.dataset.c; inp.value = (c[f] ?? '') || (inp.dataset.def || '');
    inp.addEventListener('input', debounce(async () => {
      const v = f === 'year' ? (+inp.value || new Date().getFullYear()) : f === 'oracleCoins' ? (inp.value.trim() === '' ? null : Math.max(0, Math.min(500, Math.round(+inp.value) || 0))) : inp.value;
      if (f === 'pin' && !String(v).trim()) return;
      await DB.update('config', { [f]: v }); if (f === 'pin') sessionStorage.setItem('pollo_host' + (EVENT ? '_' + EVENT : ''), String(v));
    }, 500));
  });
  $('#allowDoodle').onchange = e => DB.update('config', { allowDoodle: e.target.checked });
  const fonts = c.fonts || {};
  $('#fontD').value = fonts.display || 'Bungee'; $('#fontB').value = fonts.body || 'Outfit';
  $('#fontD').onchange = e => DB.update('config/fonts', { display: e.target.value });
  $('#fontB').onchange = e => DB.update('config/fonts', { body: e.target.value });
  $('#fontCaps').onchange = e => DB.update('config/fonts', { caps: e.target.checked });
  const cam = c.cam || {};
  $('#camOn').onchange = e => DB.update('config/cam', { on: e.target.checked });
  const fillCams = async ask => {
    let mine = [];
    try {
      if (ask) { const st = await navigator.mediaDevices.getUserMedia({ video: true }).catch(() => null); if (st) st.getTracks().forEach(t => t.stop()); }
      mine = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.label).map(d => d.label);
    } catch (e) { /* no camera access in this tab */ }
    const cur = (S.config.cam || {}).label || '';
    const list = [...new Set([...(S.config.camDevs || []), ...mine, ...(cur ? [cur] : [])])];
    $('#camDev').innerHTML = `<option value="">Automática</option>` + list.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
    $('#camDev').value = cur;
    if (ask) toast(list.length ? `${list.length} cámara(s) encontradas` : 'No vi cámaras desde esta pestaña. Abrí la pantalla con la cámara activada y volvé a buscar.', 4000);
  };
  fillCams(false);
  $('#camScan').onclick = () => fillCams(true);
  $('#camDev').onchange = e => DB.update('config/cam', { label: e.target.value || null });
  $$('[data-cam]', el).forEach(sel => {
    const f = sel.dataset.cam; const def = { mode: 'remove', shape: 'circle', corner: 'br', size: 'm', mirror: '1' }[f];
    sel.value = f === 'mirror' ? (cam.mirror === false ? '0' : '1') : (cam[f] || def);
    sel.onchange = () => DB.update('config/cam', { [f]: f === 'mirror' ? sel.value === '1' : sel.value });
  });
  const logoDrop = imgDrop(c.logo, v => DB.update('config', { logo: v || null }), 'Trofeo', { max: 512, png: true, ref: false });
  logoDrop.style.cssText = 'width:120px;height:120px;background:#1e1631'; $('#logoDrop').appendChild(logoDrop);
  $('#logoReset').onclick = () => logoDrop.clear();
  const bgDrop = imgDrop(c.bg, v => DB.update('config', { bg: v || null }), 'Fondo 16:9', { max: 1920, q: 0.8, ref: false });
  bgDrop.style.cssText = 'width:100%;height:auto;aspect-ratio:16/9'; $('#bgDrop').appendChild(bgDrop);
  $('#bgReset').onclick = () => bgDrop.clear();
  { const th = () => (S.config.theme || {}), cur = getComputedStyle(document.documentElement);
    const hex = v => { const x = String(v || '').trim(); return /^#[0-9a-f]{6}$/i.test(x) ? x : '#ffffff'; };
    const fill = () => { $('#themeSel').value = th().name || 'clasico'; $('#thTitle').value = hex(th().title || (THEMES[th().name] || THEMES.clasico).v?.gold || '#f5c518'); $('#thAcc').value = hex(th().accent || (THEMES[th().name] || THEMES.clasico).v?.comb || '#ff5a36'); };
    fill(); void cur;
    $('#themeSel').onchange = async e => { await DB.update('config', { theme: { name: e.target.value } }); setTimeout(fill, 80); };
    const saveCol = debounce((k, v) => DB.update('config/theme', { [k]: v, name: th().name || 'clasico' }), 200);
    $('#thTitle').oninput = e => saveCol('title', e.target.value);
    $('#thAcc').oninput = e => saveCol('accent', e.target.value);
    $('#thReset').onclick = async () => { await DB.update('config', { theme: { name: th().name || 'clasico' } }); setTimeout(fill, 80); }; }
  buildEmojiEditor();
  buildRaceEditor();
  buildMgEditor();
  const dimSave = debounce(v => DB.update('config', { bgDim: v }), 250);
  $('#bgDim').oninput = e => { $('#dimVal').textContent = e.target.value; dimSave(+e.target.value); };
  { const prev = () => { const sl = eventSlug($('#evName').value); $('#evPrev').innerHTML = sl ? `Link de jugadores: <b>${esc(viewURL('', sl))}</b>` : ''; };
    $('#evName').oninput = prev;
    $('#evGo').onclick = () => { const sl = eventSlug($('#evName').value); if (!sl) return toast('Escribí un nombre para el evento'); if (sl === EVENT) return toast('Ya estás en ese evento'); window.open(viewURL('host', sl), '_blank'); }; }
  $('#exp').onclick = async () => { const all = (await DB.get('')) || {}; delete all.ink; delete all.cursors; delete all.reactions; download(`pollo-awards-${EVENT || 'principal'}-${S.config.year || ''}.json`, JSON.stringify(all, null, 1)); };
  $('#imp').onclick = () => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = 'application/json';
    i.onchange = async () => { try { const data = JSON.parse(await i.files[0].text()); if (!confirm('Esto reemplaza TODO lo que hay ahora. ¿Seguro?')) return; await DB.set('', data); toast('Respaldo importado'); } catch (e) { toast('Ese archivo no es un respaldo válido'); } };
    i.click();
  };
  $('#seedS').onclick = async () => { await seedShow(); toast('Categorías de ejemplo agregadas'); };
  $('#restoreAv').onclick = async () => {
    const o = {}; let n = 0;
    for (const [u, pl] of Object.entries(S.players || {})) { if (pl && pl.avatarOrig !== undefined) { o[`${u}/avatar`] = pl.avatarOrig === 'none' ? '' : pl.avatarOrig; o[`${u}/avatarOrig`] = null; n++; } if (pl && pl.vandal) { o[`${u}/vandal`] = null; n++; } }
    if (n) await DB.update('players', o); toast(n ? `${n} avatares restaurados` : 'No hay avatares vandalizados');
  };
  $('#optImg').onclick = async () => { const r = await optimizeImages(); toast(`Listo: ${r.moved} imágenes movidas, ${r.removed} sin usar borradas`, 4000); };
  if ($('#seedH')) $('#seedH').onclick = async () => { await seedHall(); toast('Historial cargado'); };
  $('#resetShow').onclick = async () => {
    if (!confirm('¿Reiniciar el show? Se borran votos, dibujos y resultados.')) return;
    await DB.update('', { votes: null, drawings: null, guesses: null, results: null, collab: null, respects: null, ink: null, cursors: null, reactions: null, appeals: null, bids: null, auction: null, ledger: null, effects: null, announce: null, pool: null, shop: null, itemlog: null, overlay: null, bets: null, betres: null, duels: null, rain: null, kaiju: null, kpos: null, kcoins: null, kctl: null, ktap: null, kmash: null, kstat: null, kair: null, kaijuPot: null, credits: null, giftlog: null, ...Object.fromEntries(Object.entries(S.gifts || {}).map(([id, g]) => [`gifts/${id}/left`, +(g && g.qty) || 0])), mg: null, mgpos: null, mgin: null, mgcoins: null, mgstat: null, mgbet: null, mgmash: null, stage: { phase: 'lobby', cat: null, idx: 0, t: DB.now(), endsAt: null } });
    toast('Show reiniciado');
  };
  $('#wipe').onclick = async () => {
    if (prompt('Escribí BORRAR para eliminar absolutamente todo') !== 'BORRAR') return;
    await DB.set('', { config: { title: 'Pollo Awards', year: new Date().getFullYear(), pin: String(S.config.pin || '1234'), allowDoodle: true, seeded: true }, stage: { phase: 'lobby', cat: null, idx: 0, t: DB.now() } });
    toast('Todo borrado');
  };
}

/* =====================================================================
   boot
   ===================================================================== */
const VIEWS = { stage: StageView, play: PlayerView, host: HostView, propose: ProposeView };
async function main() {
  try { await DB.init(); }
  catch (e) { console.error(e); app.innerHTML = `<div class="boot" style="flex-direction:column;text-align:center;padding:20px">No se pudo conectar a Firebase.<br><span class="muted" style="font-family:var(--body);font-size:16px">${esc(e.message || e)}</span></div>`; return; }
  const need = new Set(['config', 'cats', 'stage', 'players', 'results', 'hall']);
  const mark = k => { need.delete(k); if (!need.size && !ready) { ready = true; onReady(); } };
  const s = (path, key, def, opts = {}) => sub(path, key, def, { ...opts, after: v => { if (opts.after) opts.after(v); mark(key); } });
  s('config', 'config', {});
  s('cats', 'cats', {});
  s('stage', 'stage', { phase: 'lobby' }, { after: () => {
    ensureCatSubs();
    if (VIEW !== 'play') { const list = catsSorted(); const i = list.findIndex(c => c.id === (S.stage && S.stage.cat)); prefetchCat(list[i]); prefetchCat(list[i + 1]); }
  } });
  s('players', 'players', {});
  s('results', 'results', {});
  s('hall', 'hall', {});
  sub('votes', 'votes', {});
  sub('guesses', 'guesses', {});
  sub('respects', 'respects', {});
  sub('appeals', 'appeals', 0);
  sub('ledger', 'ledger', {});
  sub('effects', 'effects', {});
  sub('gvandal', 'gvandal', null);
  sub('auction', 'auction', {});
  sub('bids', 'bids', {});
  sub('announce', 'announce', null, { after: () => setTimeout(scheduleRender, 7100) });
  sub('pool', 'pool', {});
  sub('shop', 'shop', {});
  sub('itemlog', 'itemlog', {});
  sub('overlay', 'overlay', null);
  sub('bets', 'bets', {});
  sub('betres', 'betres', {});
  sub('duels', 'duels', {});
  sub('rain', 'rain', {});
  sub('kaiju', 'kaiju', null);
  sub('kpos', 'kpos', null);
  sub('kcoins', 'kcoins', {});
  sub('kctl', 'kctl', {});
  sub('ktap', 'ktap', {});
  sub('kmash', 'kmash', {});
  sub('kair', 'kair', {});
  sub('proposals', 'proposals', {});
  sub('gifts', 'gifts', {});
  sub('giftlog', 'giftlog', {});
  sub('credits', 'credits', {});
  sub('kstat', 'kstat', {});
  sub('kaijuPot', 'kaijuPot', null);
  sub('mg', 'mg', null);
  sub('mgpos', 'mgpos', null);
  sub('mgin', 'mgin', {});
  sub('mgcoins', 'mgcoins', {});
  sub('mgstat', 'mgstat', {});
  sub('mgbet', 'mgbet', {});
  sub('mgmash', 'mgmash', {});
  requestAnimationFrame(poolTick);
  setInterval(() => { updateTimers(); }, 250);
  setInterval(() => { if (S.players[DB.uid] && VIEW === 'play') DB.update('players/' + DB.uid, { seen: DB.now() }); scheduleRender(); }, 20000);
  setInterval(() => { if (VIEW === 'play' && myDuel()) scheduleRender(); }, 5000);
}
async function onReady() {
  if (EVENT) document.title = `${S.config.title || eventLabel()} | Pollo Awards`;
  if (VIEW === 'host' && !S.config.seeded) {
    await DB.update('config', { title: S.config.title || (EVENT ? eventLabel().replace(/\b\w/g, c => c.toUpperCase()) : 'Pollo Awards'), year: S.config.year || new Date().getFullYear(), pin: S.config.pin || '1234', allowDoodle: true, seeded: true });
    if (!Object.keys(S.cats).length) await seedShow();
    if (!EVENT && !Object.keys(S.hall).length) await seedHall();
    if (!S.stage || !S.stage.t) await DB.set('stage', { phase: 'lobby', cat: null, idx: 0, t: DB.now() });
  }
  if (VIEW === 'play' && S.players[DB.uid]) DB.update('players/' + DB.uid, { seen: DB.now() });
  scheduleRender();
}
main();
