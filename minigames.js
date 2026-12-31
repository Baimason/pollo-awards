/* ---------- Minijuegos: Piñata del Millonario, Raid contra el Kaiju, Carrera de pollos ----------
   Same pattern as the kaiju battle: one stage tab is the authority (runs the game, publishes state, pays out),
   phones send inputs and draw what the authority publishes. Only one minigame runs at a time. Nodes:
     mg      meta: kind, start time, end time, settlement
     mgpos   published game state (authority, ~10 Hz)
     mgin    inputs per player (and per host for the raid boss)
     mgcoins coins on the ground (authority)
     mgstat  per player stats (collected, damage)
     mgbet   race bets
     mgmash  final mash counts (raid) */
const MGK = { W: 1600, H: 900 };
const MG_TAB = Math.random().toString(36).slice(2, 10);
const CHICKENS = [
  { name: 'Pechuga', col: '#ff5a36' }, { name: 'Alita', col: '#f5c518' }, { name: 'Muslo', col: '#4ee28a' },
  { name: 'Nugget', col: '#4cc9f0' }, { name: 'Caldo', col: '#c79bff' }
];
const RACE_NAT = 12.8;
// what runs in the race, as the host names it in Ajustes ("pollos", "caballos", "chicas"...)
function raceAnimal(m) { const a = (m && m.animal) || (S.config && S.config.race && S.config.race.animal) || 'pollos'; return String(a).trim().slice(0, 24) || 'pollos'; }
function raceTitle(m) { return 'Carrera de ' + raceAnimal(m); }
/* presentation before the race: every racer gets a showcase card with joke stats and a silly line */
const RACE_EPITHETS = ['La Leyenda del Patio', 'Terror de los Charcos', 'El Rayo Dormilón', 'Promesa Eterna', 'Favorito de Nadie', 'Bestia de la Pista', 'El Que Nunca Calienta', 'Corazón de Maicena', 'Huracán en Pantuflas', 'Campeón Moral', 'Sombra Veloz (a veces)', 'Orgullo del Barrio', 'El Misterio', 'Fuerza Bruta, Cero Técnica', 'Elegancia Pura', 'Caos Andante', 'El Elegido (por descarte)', 'Puro Talento Desperdiciado'];
const RACE_LINES = ['{n} desayunó gallo pinto doble y viene con todo.', '{n} dice que no entrenó, pero entrenó.', 'Sus fans dicen que {n} es favorito. Sus fans son su mamá.', '{n} perdió la última carrera y todavía no lo supera.', '{n} viene de una lesión emocional.', '{n} juró que esta vez no se para a picotear.', '{n} tiene patrocinio de una pulpería.', '{n} no sabe qué es una carrera, pero aquí está.', '{n} entrenó viendo videos de motivación a las 3 de la mañana.', '{n} pidió que no le miren a los ojos.', '{n} vino solo por la merienda.', 'Según los expertos, {n} es "una opción".', '{n} corre por la gloria y por un taco.', '{n} calentó tanto que ya está cansado.', '{n} tiene un plan. Nadie sabe cuál.', 'Si {n} gana, invita los helados. Ojo.', '{n} lleva tres cafés encima y ningún arrepentimiento.', '{n} dice que la meta es un estado mental.', 'A {n} lo descalificaron de su propia fiesta de cumpleaños.', '{n} sale tarde pero con estilo.', '{n} cree que esto es un desfile.', 'La abuela de {n} apostó la casa. Sin presión.', '{n} no corre, fluye.', '{n} prometió no llorar esta vez.', '{n} viene de ganar un torneo de vencidas contra una puerta.'];
const RACE_STATS = ['Velocidad', 'Aguante', 'Potencia', 'Agallas', 'Ingenio'];
const RACE_GRADES = ['G', 'F', 'E', 'D', 'C', 'B', 'A', 'S'];
// one shuffle per race, so within a presentation no line or nickname repeats (there are more of them than racers)
function racePresDeck(m) {
  const seed = (m && m.seed) || 7; if (racePresDeck.k === seed) return racePresDeck.d;
  const R = mulberry(seed), shuf = a => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
  racePresDeck.k = seed; return (racePresDeck.d = { ep: shuf(RACE_EPITHETS), line: shuf(RACE_LINES) });
}
function racePresInfo(m, i) {
  const d = racePresDeck(m), R = mulberry(((m && m.seed) || 7) + i * 977);
  return { ep: d.ep[i % d.ep.length], line: d.line[i % d.line.length], stats: RACE_STATS.map(() => RACE_GRADES[Math.floor(R() * RACE_GRADES.length)]) };
}
const RACE_PRES_EACH = 4200, RACE_PRES_END = 3500;
function racePresLen(m) { return (m.racers || []).length * RACE_PRES_EACH + RACE_PRES_END; }
function racePresenting(m, now = DB.now()) {
  if (!m || m.kind !== 'race') return -1;
  if (m.presI != null && m.presI !== '') return Math.max(0, now - (m.presAt || now)); // the host is presenting by hand
  return m.pres && now - m.pres < racePresLen(m) ? now - m.pres : -1;
}
const RACE_TRAITS = ['veloz', 'remate', 'saltador', 'arrancada', 'loco'];
/* racers: editable in Ajustes (name, color, emoji or photo); each race takes a snapshot when it starts */
function raceRoster() {
  const L = S.config && S.config.race && S.config.race.racers;
  const list = (Array.isArray(L) ? L : L && typeof L === 'object' ? Object.values(L) : []).filter(r => r && r.name);
  return (list.length >= 3 ? list : CHICKENS.map(c => ({ ...c, e: '🐔', img: '' }))).slice(0, 8);
}
function RACERS() { const m = S.mg; return m && m.kind === 'race' && Array.isArray(m.racers) && m.racers.length ? m.racers : raceRoster(); }
const RACE_IMGS = {};
// emoji racers face left like the chicken emoji, so they get mirrored; photos are drawn as they are
function racerSprite(r, sz = 150) {
  if (r && r.img) { const u = imgURL(r.img); if (u) { let im = RACE_IMGS[r.img]; if (!im || im.src !== u) { im = RACE_IMGS[r.img] = new Image(); im.src = u; } if (im.complete && im.naturalWidth) return { img: im, photo: true }; } }
  return { img: Kaiju.sprite((r && r.e) || '🐔', sz > 180 ? 420 : 150), photo: false };
}
function drawRacer(g, r, x, y, sz) {
  const s = racerSprite(r, sz); g.save(); g.translate(x, y);
  // photos keep their own shape (PNG transparency included), fitted in the box and standing on the same baseline as emojis
  if (s.photo) { const im = s.img, k = Math.min(sz / im.naturalWidth, sz / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k; if (r.flip) g.scale(-1, 1); g.drawImage(im, -w / 2, sz / 2 - 20 - h, w, h); }
  else { if (!r.flip) g.scale(-1, 1); g.drawImage(s.img, -sz / 2, -sz / 2 - 20, sz, sz); }
  g.restore();
}
const RACE_TRAIT_TXT = { veloz: 'era el más veloz', remate: 'tenía remate al final', saltador: 'saltaba los obstáculos', arrancada: 'arrancaba como cohete', loco: 'era impredecible' };
/* host editable numbers for every minigame (seconds, or plain amounts); each game snapshots them when it starts */
const MG_CFG = {
  kaiju: { _t: 'Batalla de Kaijus', fight: { l: 'Duración de la pelea (segundos)', d: 300, min: 30, max: 1200 }, mash: { l: 'Choque final a machacar (segundos)', d: 10, min: 3, max: 40 } },
  raid: { _t: 'Raid contra el Kaiju', main: { l: 'Duración de la raid (segundos)', d: 120, min: 20, max: 600 }, mash: { l: 'Golpe final a machacar (segundos)', d: 10, min: 3, max: 40 }, hp: { l: 'Vida del Kaiju por jugador', d: 45, min: 5, max: 500 }, reward: { l: 'Premio por jugador si ganan', d: 12, min: 0, max: 500 } },
  pinata: { _t: 'Piñata del Millonario', main: { l: 'Tiempo para romperla (segundos)', d: 60, min: 15, max: 300 }, collect: { l: 'Tiempo para recoger monedas (segundos)', d: 15, min: 5, max: 60 }, hp: { l: 'Golpes que aguanta por jugador', d: 4, min: 1, max: 50 }, tax: { l: 'Impuesto a los 3 más ricos (%)', d: 15, min: 1, max: 60 } },
  race: { _t: 'Carrera (tiempos)', intro: { l: 'Tiempo mínimo para apostar (segundos)', d: 30, min: 5, max: 180 }, dur: { l: 'Duración aproximada de la carrera (segundos)', d: 15, min: 6, max: 90 } }
};
function mgCfg(kind, key) {
  const def = MG_CFG[kind][key], v = S.config && S.config.mg && S.config.mg[kind] && S.config.mg[kind][key];
  const n = Number(v); return Number.isFinite(n) && v !== '' && v != null ? Math.max(def.min, Math.min(def.max, n)) : def.d;
}
const MG_NAMES = { pinata: 'Piñata del Millonario', raid: 'Raid contra el Kaiju', get race() { return raceTitle(); } };

const MG = {
  /* ----- timeline ----- */
  T: {
    pinata: { intro: 5000, main: 60000, collect: 15000, res: 9000 },
    raid: { intro: 5000, main: 120000, count: 3500, mash: 10000, collect: 10000, res: 9000 },
    race: { intro: 30000, main: 70000, res: 11000 }
  },
  Tof(m) { return (m && m.T) || this.T[m.kind]; },
  meta() { const m = S.mg; return m && m.id && !m.over ? m : null; },
  phase(m, now = DB.now()) {
    if (!m) return 'off';
    const T = this.Tof(m), t = now - m.t0;
    if (m.cancel) return now - (m.endAt || now) < 6000 ? 'res' : 'over';
    if (m.endAt) { const e = now - m.endAt; if (T.collect && e < T.collect) return 'collect'; return e < (T.collect || 0) + T.res ? 'res' : 'over'; }
    if (t < T.intro || m.hold) return 'intro';
    if (t < T.intro + T.main) return 'main';
    if (m.kind === 'raid') { const r = t - T.intro - T.main; return r < T.count ? 'count' : 'mash'; }
    return 'main';
  },
  busy() { return !!this.meta() || (typeof Kaiju !== 'undefined' && !!Kaiju.meta()); },
  players() { return Object.keys(S.players || {}); },
  povertyOf(uid, exclude = []) {
    const bal = coinBalances(), list = this.players().filter(u => !exclude.includes(u)).sort((x, y) => (bal[x] || 0) - (bal[y] || 0));
    if (list.length < 2) return 1; const i = list.indexOf(uid); return i < 0 ? 0 : 1 - i / (list.length - 1);
  },
  async start(kind, opt = {}) {
    if (this.busy()) { toast('Ya hay un minijuego o una batalla en curso'); return false; }
    const ps = this.players(), bal = coinBalances();
    if (ps.length < 3) { toast('Hacen falta al menos 3 personas'); return false; }
    const m = { id: newId(), kind, t0: DB.now(), seed: Math.floor(Math.random() * 1e9) }, o = {};
    m.T = { ...this.T[kind] }; for (const k of Object.keys(MG_CFG[kind])) if (k in m.T) m.T[k] = mgCfg(kind, k) * 1000;
    if (kind === 'race') {
      const rc = S.config.race || {};
      m.dur = mgCfg('race', 'dur'); m.T.main = Math.max(this.T.race.main, m.dur * 2500 + 10000);
      m.hold = rc.hold !== false;          // the race waits for the host to press start
      m.music = rc.autoMusic ? 1 : 0;       // music plays only once the host turns it on, unless set to start by itself
      m.animal = raceAnimal(null);
      m.rounds = Math.max(1, Math.min(10, opt.rounds || +rc.rounds || 3)); m.round = opt.round || 1;
      if (opt.music) m.music = DB.now();    // the music keeps going between races of the same series
      if (m.round === 1 && rc.present !== false) m.pres = m.t0; // first race of a series opens with the racer showcase
    }
    if (kind === 'pinata') {
      const top = ps.slice().sort((a, b) => (bal[b] || 0) - (bal[a] || 0));
      m.u = top[0]; m.hp = Math.max(4, ps.length * mgCfg('pinata', 'hp')); m.tax = {};
      for (const u of top.slice(0, 3)) { const n = Math.floor(Math.max(0, bal[u] || 0) * mgCfg('pinata', 'tax') / 100); if (n > 0) { m.tax[u] = n; o['ledger/' + newId() + 't'] = { u, amt: -n, why: 'Piñata del Millonario: impuesto', t: m.t0 }; } }
      m.pot = Object.values(m.tax).reduce((a, b) => a + b, 0);
      if (m.pot < 10) { toast('Los ricos no tienen suficientes monedas para llenar la piñata'); return false; }
      m.e = '🪅';
    }
    if (kind === 'raid') { m.e = KAIJU_EMOJI[Math.floor(Math.random() * KAIJU_EMOJI.length)]; m.hp = Math.max(20, ps.length * mgCfg('raid', 'hp')); m.reward = mgCfg('raid', 'reward') * ps.length; }
    if (kind === 'race') {
      const R = raceRoster(), base = RACE_TRAITS.slice().sort(() => Math.random() - 0.5);
      m.racers = R.map(r => ({ name: String(r.name).slice(0, 24), col: r.col || '#ffffff', e: r.e || '', img: r.img || '', flip: !!r.flip }));
      // every talent shows up once before any repeats, so with 5 racers it stays exactly as tuned
      m.traits = R.map((_, i) => i < base.length ? base[i] : RACE_TRAITS[Math.floor(Math.random() * RACE_TRAITS.length)]); // hidden until the end
    }
    const r = await DB.txn('mg', cur => (cur && cur.id && !cur.over && DB.now() - cur.t0 < 15 * 60 * 1000) ? undefined : m);
    if (!r || !r.committed) { toast('Ya hay un minijuego en curso'); return false; }
    o.mgpos = null; o.mgin = null; o.mgcoins = null; o.mgstat = null; o.mgbet = null; o.mgmash = null;
    await DB.update('', o);
    announce(kind === 'pinata' ? `Piñata del Millonario: ${playerName(m.u)} es la piñata` : kind === 'raid' ? 'Raid: todos contra el Kaiju del host' : `${raceTitle(m)}${m.rounds > 1 ? ` (${m.round} de ${m.rounds})` : ''}: ¡hagan sus apuestas!`);
    return true;
  },
  // host controls for the race: start now, toggle the music, change how long it lasts while still betting
  // the next race of a series: closes the current one and opens a new one with fresh secret talents
  async nextRace() {
    const prev = S.mg; if (!prev || prev.kind !== 'race') return;
    const round = (prev.round || 1) + 1, rounds = prev.rounds || 1, music = !!prev.music;
    if (!prev.over) await DB.update('', { 'mg/over': true, mgpos: null });
    for (let i = 0; i < 40 && S.mg && S.mg.id === prev.id && !S.mg.over; i++) await new Promise(r => setTimeout(r, 50)); // wait for our own write to land
    return this.start('race', { round, rounds, music });
  },
  async racePresent() { const m = this.meta(); if (m && m.kind === 'race' && this.phase(m) === 'intro') await DB.update('mg', { pres: DB.now(), presI: null }); },
  // manual showcase: i is a racer index, 'all' for everyone together, or null to hide it
  async racePresShow(i) { const m = this.meta(); if (m && m.kind === 'race' && this.phase(m) === 'intro') await DB.update('mg', { presI: i == null ? null : i, presAt: DB.now(), pres: null }); },
  async raceGo() { const m = this.meta(); if (!m) return; const T = this.Tof(m); await DB.update('mg', { t0: DB.now() - T.intro, hold: null, presI: null, pres: null }); },
  async raceMusic(on) { const m = S.mg; if (m && m.id && m.kind === 'race' && !m.cancel) await DB.update('mg', { music: on ? DB.now() : 0 }); },
  async raceDur(sec) { const m = this.meta(); if (!m || m.kind !== 'race' || this.phase(m) !== 'intro') return; const d = Math.max(6, Math.min(90, Math.round(sec) || 15)); await DB.update('mg', { dur: d, 'T/main': Math.max(this.T.race.main, d * 2500 + 10000) }); },
  async cancel() { const m = this.meta(); if (!m) return; await DB.update('mg', { cancel: true, endAt: DB.now() }); },
  async skipToEnd() { const m = this.meta(); if (!m) return; const T = this.Tof(m); if (this.phase(m) === 'intro') return this.raceGo(); await DB.update('mg', { t0: DB.now() - T.intro - T.main }); },

  sync() {
    const m = this.meta(), ph = this.phase(m);
    if (VIEW === 'stage') this.stageSync(m, ph);
    if (VIEW === 'play') this.phoneSync(m, ph);
    if (VIEW === 'host') this.hostSync(m, ph);
  },

  /* ================= STAGE / AUTHORITY ================= */
  st: null,
  stageSync(m, ph) {
    if (!$('#mgLayer')) return;
    if (!m || ph === 'over') { if (this.st) this.stageStop(); return; }
    if (!this.st || this.st.id !== m.id) this.stageStart(m);
  },
  stageStart(m) {
    this.stageStop();
    const host = $('#mgLayer'); host.className = 'on'; host.innerHTML = `<canvas width="${MGK.W}" height="${MGK.H}"></canvas><div class="kj-hud mg-hud"></div>`;
    const cv = host.firstChild;
    this.st = { id: m.id, m, cv, ctx: cv.getContext('2d'), auth: false, raf: 0, last: performance.now(), lastPos: 0, lastFlush: 0, lastHb: 0, settled: false, ended: false,
      coins: [], flying: [], fx: [], seen: {}, stats: {}, pend: { got: {}, add: {}, del: {} }, shake: 0, rnd: mulberry(m.seed || 1) };
    this['init_' + m.kind](this.st, m);
    this.claim();
    const loop = () => { if (!this.st) return; try { this.stageFrame(); } catch (e) { console.error(e); } if (this.st) this.st.raf = requestAnimationFrame(loop); };
    this.st.raf = requestAnimationFrame(loop);
  },
  stageStop() { if (this.st) cancelAnimationFrame(this.st.raf); this.st = null; const h = $('#mgLayer'); if (h) { h.className = ''; h.innerHTML = ''; } },
  async claim() {
    const st = this.st; if (!st) return;
    const r = await DB.txn('mg/auth', cur => (!cur || cur.id === MG_TAB || DB.now() - (cur.hb || 0) > 4000) ? { id: MG_TAB, hb: DB.now() } : undefined);
    if (this.st === st) st.auth = !!(r && r.committed);
  },
  stageFrame() {
    const st = this.st, m = this.meta(); if (!m || m.id !== st.id) return this.stageStop();
    st.m = m; const now = performance.now(), dt = Math.min(0.05, (now - st.last) / 1000); st.last = now;
    const ph = this.phase(m), tnow = DB.now();
    if (ph !== st.ph) { this.onPhase(st, ph, st.ph); st.ph = ph; }
    if (now - st.lastHb > 1000) { st.lastHb = now; if (st.auth) DB.set('mg/auth', { id: MG_TAB, hb: tnow }); else this.claim(); }
    if (st.auth) {
      this['sim_' + m.kind](st, dt, ph, tnow);
      this.coinPhysics(st, dt);
      if (now - st.lastPos > 100) { st.lastPos = now; DB.set('mgpos', this['pub_' + m.kind](st, ph)); }
      if (now - st.lastFlush > 1000) { st.lastFlush = now; this.flush(st); }
    } else this['mirror_' + m.kind](st);
    st.shake = Math.max(0, st.shake - dt * 2);
    st.fx = st.fx.filter(f => { f.t -= dt; if (f.vy != null) { f.vy += 1400 * dt; f.x += f.vx * dt; f.y += f.vy * dt; } return f.t > 0; });
    const g = st.ctx; g.save(); g.clearRect(0, 0, MGK.W, MGK.H); g.translate((Math.random() - 0.5) * 22 * st.shake, (Math.random() - 0.5) * 22 * st.shake);
    this['draw_' + m.kind](g, st, ph, tnow);
    this.drawCoins(g, st);
    this.drawFx(g, st);
    g.restore();
    if (m.kind === 'race' && (st.zoom || 1) > 1.01) {
      // movie style slow motion: dark edges, letterbox bars and a blinking label
      const k = Math.min(1, ((st.zoom || 1) - 1) / 0.2), W = MGK.W, H = MGK.H;
      const vg = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(0,0,0,${0.6 * k})`);
      g.fillStyle = vg; g.fillRect(0, 0, W, H);
      g.fillStyle = '#000'; g.fillRect(0, 0, W, 70 * k); g.fillRect(0, H - 70 * k, W, 70 * k);
      if (st.slow && Math.floor(performance.now() / 450) % 2 === 0) { g.font = `900 40px ${FD()}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffdf6b'; g.fillText('CÁMARA LENTA', W / 2, H - 35 * k); }
    }
    this.hud(st, ph, tnow);
  },
  onPhase(st, ph, prev) {
    if (ph === 'intro' || (ph === 'main' && st.m.kind === 'raid')) SFX.kaijuRoar && SFX.kaijuRoar(st.m.kind === 'raid' ? 0.8 : 1.6);
    if (ph === 'main' && st.m.kind !== 'raid') SFX.go();
    if (ph === 'count') SFX.go();
    if (ph === 'res' && st.auth && !st.m.cancel) this.settle(st);
    if (ph === 'res' && st.auth && st.m.cancel) this.settleCancel(st);
  },
  /* ----- coins on the ground, shared by all games ----- */
  spawnCoin(st, x, y, z, v, src) {
    const a = Math.random() * Math.PI * 2, s = v * (0.4 + Math.random() * 0.6);
    st.flying.push({ id: newId(), x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.4, vz: 300 + Math.random() * 500, rot: Math.random() * 6, src: src || '' });
  },
  coinPhysics(st, dt) {
    const top = st.groundTop || 380;
    st.flying = st.flying.filter(c => {
      c.vz -= 1700 * dt; c.z += c.vz * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += dt * 12;
      if (c.x < 30 || c.x > MGK.W - 30) c.vx = -c.vx; if (c.y < top || c.y > MGK.H - 30) c.vy = -c.vy;
      c.x = Math.max(30, Math.min(MGK.W - 30, c.x)); c.y = Math.max(top, Math.min(MGK.H - 30, c.y));
      if (c.z <= 0) { const r = { id: c.id, x: Math.round(c.x), y: Math.round(c.y), src: c.src }; st.coins.push(r); st.pend.add[c.id] = [r.x, r.y]; if (Math.random() < 0.3) SFX.clink && SFX.clink(c.x); return false; }
      return true;
    });
  },
  // pick up every coin within R of (x,y), at most `max`
  pickup(st, u, x, y, R, max = 6) {
    let got = 0;
    st.coins = st.coins.filter(c => { if (got < max && Math.hypot(c.x - x, (c.y - y) * 1.3) < R) { got++; st.pend.del[c.id] = true; return false; } return true; });
    if (got) { st.pend.got[u] = (st.pend.got[u] || 0) + got; this.stat(st, u, 'got', got); SFX.clink && SFX.clink(x); }
    return got;
  },
  stat(st, u, k, n) { st.stats[u] = st.stats[u] || {}; st.stats[u][k] = (st.stats[u][k] || 0) + n; },
  async flush(st) {
    const p = st.pend, t = DB.now(), o = {}, why = MG_NAMES[st.m.kind] + ': recogió monedas';
    for (const [u, n] of Object.entries(p.got)) o['ledger/' + newId() + 'g'] = { u, amt: n, why, t };
    for (const [id, v] of Object.entries(p.add)) if (!p.del[id]) o['mgcoins/' + id] = v;
    for (const id of Object.keys(p.del)) o['mgcoins/' + id] = null;
    st.pend = { got: {}, add: {}, del: {} };
    if (Object.keys(st.stats).length) o.mgstat = JSON.parse(JSON.stringify(st.stats));
    if (Object.keys(o).length) await DB.update('', o);
  },
  // coins nobody picked up go to everyone except `exclude`, weighted towards the poorest
  spreadPoor(amount, exclude, why, t, o, res) {
    const bal = coinBalances(), ps = this.players().filter(u => !exclude.includes(u));
    if (!ps.length || amount <= 0) return;
    // progressive but not winner takes all: the poorest get the most, everyone gets something
    const w = ps.map(u => 1 / Math.sqrt(10 + Math.max(0, bal[u] || 0))), sw = w.reduce((a, b) => a + b, 0); let given = 0;
    ps.forEach((u, i) => { const n = Math.floor(amount * w[i] / sw); if (n) { given += n; res[u] = (res[u] || 0) + n; } });
    const poorest = ps.slice().sort((a, b) => (bal[a] || 0) - (bal[b] || 0))[0];
    if (amount - given > 0) res[poorest] = (res[poorest] || 0) + amount - given;
    for (const [u, n] of Object.entries(res)) if (n > 0) o['ledger/' + newId() + 'r'] = { u, amt: n, why, t };
  },
  async settle(st) {
    if (st.settled) return; st.settled = true;
    for (const c of st.flying) st.coins.push({ id: c.id, x: c.x, y: c.y, src: c.src }); st.flying = [];
    await this.flush(st);
    const r = await DB.txn('mg/settled', v => v ? undefined : true); if (!r || !r.committed) return;
    const o = {}, res = await this['settle_' + st.m.kind](st, o);
    o['mg/res'] = res; o.mgcoins = null;
    await DB.update('', o); st.coins = [];
    setTimeout(() => { const m = this.meta(); if (m && m.id === st.id) DB.update('', { 'mg/over': true, mgpos: null, mgin: null, mgmash: null }); }, this.T[st.m.kind].res - 400);
  },
  async settleCancel(st) {
    if (st.settled) return; st.settled = true;
    const r = await DB.txn('mg/settled', v => v ? undefined : true); if (!r || !r.committed) return;
    const m = st.m, o = {}, t = DB.now();
    if (m.kind === 'pinata') { const left = st.potLeft != null ? st.potLeft : m.pot; const sum = Object.values(m.tax || {}).reduce((a, b) => a + b, 0) || 1; for (const [u, n] of Object.entries(m.tax || {})) { const back = Math.floor(left * n / sum); if (back) o['ledger/' + newId() + 'c'] = { u, amt: back, why: 'Piñata cancelada: devolución', t }; } }
    if (m.kind === 'race') { for (const [u, b] of Object.entries(S.mgbet || {})) if (b && ((b.a || 0) + (b.boost || 0)) > 0) o['ledger/' + newId() + 'c'] = { u, amt: (b.a || 0) + (b.boost || 0), why: 'Carrera cancelada: devolución', t }; }
    o['mg/res'] = { cancel: true }; o.mgcoins = null;
    await DB.update('', o);
    setTimeout(() => { const mm = this.meta(); if (mm && mm.id === st.id) DB.update('', { 'mg/over': true, mgpos: null, mgin: null, mgmash: null }); }, 5000);
  },
  /* ----- shared drawing ----- */
  drawCoins(g, st) {
    const sp = RainFx.sprite('coin');
    const ground = st.auth ? st.coins : Object.values(S.mgcoins || {}).map(v => ({ x: v[0], y: v[1] }));
    for (const c of ground) { g.save(); g.translate(c.x, c.y); g.scale(0.9, 0.45); g.drawImage(sp, -20, -20); g.restore(); }
    const fly = st.auth ? st.flying.map(c => [c.x, c.y - c.z, c.rot]) : ((S.mgpos && S.mgpos.fly) || []);
    for (const c of fly) { g.save(); g.translate(c[0], c[1]); g.scale(0.9, Math.max(0.2, Math.abs(Math.cos(c[2] || 0)))); g.drawImage(sp, -20, -20); g.restore(); }
  },
  drawFx(g, st) {
    for (const f of st.fx) {
      g.save(); g.globalAlpha = Math.min(1, f.t * 2);
      if (f.k === 'txt') { g.font = `900 ${f.s || 40}px ${FD()}`; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = '#000'; g.fillStyle = f.c || '#fff'; g.strokeText(f.txt, f.x, f.y - (1 - f.t) * 40); g.fillText(f.txt, f.x, f.y - (1 - f.t) * 40); }
      if (f.k === 'conf') { g.translate(f.x, f.y); g.rotate(f.t * 10); g.fillStyle = f.c; g.fillRect(-6, -3, 12, 6); }
      if (f.k === 'bat') { g.translate(f.x, f.y); g.rotate(-1.2 + (1 - f.t / 0.35) * 2.2); g.fillStyle = '#8a5a2b'; g.fillRect(-8, -150, 16, 150); g.fillStyle = '#5a3a1b'; g.fillRect(-11, -40, 22, 40); }
      if (f.k === 'head') { g.translate(f.x, f.y); g.rotate(f.t * 6); Kaiju.drawChickenHead(g, KJ.SIZE * 1.3, 0, 0); }
      if (f.k === 'pow' && f.t < 0.32 - (f.delay || 0) + 0.0001) {
        // comic impact: a jagged burst that pops in and shrinks away
        const life = 1 - f.t / (0.32 - (f.delay || 0)), sc = life < 0.3 ? 0.5 + life / 0.3 * 0.7 : 1.2 - (life - 0.3) * 0.6;
        g.globalAlpha = Math.min(1, f.t * 6); g.translate(f.x, f.y); g.scale(sc, sc); g.rotate(f.rot || (f.rot = (Math.random() - 0.5) * 0.5));
        g.beginPath(); for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2, rr = i % 2 ? 42 : 76; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.8); } g.closePath();
        g.fillStyle = '#ffdf2e'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#000'; g.stroke();
        g.font = `900 30px ${FD()}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 6; g.strokeStyle = '#fff'; g.strokeText(f.txt || '¡PAM!', 0, 2); g.fillStyle = '#c0180f'; g.fillText(f.txt || '¡PAM!', 0, 2);
      }
      if (f.k === 'ring') { g.strokeStyle = f.c || '#ff5a36'; g.lineWidth = 8; g.beginPath(); g.ellipse(f.x, f.y, f.r * (1.4 - f.t), f.r * (1.4 - f.t) / 2.6, 0, 0, Math.PI * 2); g.stroke(); }
      g.restore();
    }
  },
  ground(g, top) {
    const sky = g.createLinearGradient(0, 0, 0, top); sky.addColorStop(0, 'rgba(14,8,30,.88)'); sky.addColorStop(1, 'rgba(60,24,60,.82)');
    g.fillStyle = sky; g.fillRect(-30, -30, MGK.W + 60, top + 30);
    const gr = g.createLinearGradient(0, top, 0, MGK.H); gr.addColorStop(0, 'rgba(62,44,30,.94)'); gr.addColorStop(1, 'rgba(28,18,12,.97)');
    g.fillStyle = gr; g.fillRect(-30, top, MGK.W + 60, MGK.H - top + 30);
  },
  avatarDisc(g, u, x, y, r, opts = {}) {
    const img = avatarImage(u);
    g.save(); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.closePath(); g.fillStyle = uidColor(u); g.fill(); g.clip();
    if (img && img.complete && img.naturalWidth) g.drawImage(img, x - r, y - r, 2 * r, 2 * r);
    else { g.fillStyle = '#120c1e'; g.font = `800 ${Math.round(r * 0.9)}px ${FB()}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(initials(realName(u)), x, y + r * 0.05); }
    if (opts.grey) { g.fillStyle = 'rgba(40,40,40,.6)'; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    g.restore();
    g.strokeStyle = opts.ring || '#000'; g.lineWidth = opts.ring ? 5 : 3; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
    if (opts.label) { g.save(); g.font = `800 ${Math.round(r * 0.6)}px ${FB()}`; g.textAlign = 'center'; g.lineWidth = 5; g.strokeStyle = '#000'; g.fillStyle = '#fff'; g.strokeText(opts.label, x, y + r + r * 0.75); g.fillText(opts.label, x, y + r + r * 0.75); g.restore(); }
  },
  hud(st, ph, tnow) {
    const el = $('#mgLayer .mg-hud'); if (!el) return;
    const html = this['hud_' + st.m.kind](st, ph, tnow);
    if (el._h !== html) { el._h = html; el.innerHTML = html; }
  },
  secs(ms) { return Math.max(0, Math.ceil(ms / 1000)); },

  /* ================= PIÑATA ================= */
  init_pinata(st, m) { st.groundTop = 560; st.p = { x: 800, tx: 800, vx: 0, ang: 0, va: 0, y: 330, hp: m.hp, flash: 0 }; st.potLeft = m.pot; st.hitCd = {}; },
  sim_pinata(st, dt, ph, tnow) {
    const p = st.p, m = st.m, inp = S.mgin || {};
    if (ph === 'main' || ph === 'intro') {
      const c = inp[m.u]; if (c && c.x != null && tnow - (c.t || 0) < 5000) p.tx = Math.max(220, Math.min(MGK.W - 220, c.x));
      else if (!st.wander || tnow > st.wander) { st.wander = tnow + 1200 + Math.random() * 1500; p.tx = 260 + Math.random() * (MGK.W - 520); }
      const acc = (p.tx - p.x) * 6 - p.vx * 3.2; p.vx += acc * dt; p.vx = Math.max(-620, Math.min(620, p.vx)); p.x += p.vx * dt;
      p.va += (-p.ang * 12 - p.va * 2.2 - p.vx * 0.004) * dt; p.ang += p.va * dt;
    }
    p.flash = Math.max(0, p.flash - dt * 3);
    if (ph === 'main') {
      for (const [u, c] of Object.entries(inp)) {
        if (!c || u === m.u || c.ht == null || st.seen[u] === c.ht) continue;
        st.seen[u] = c.ht;
        if (tnow < (st.hitCd[u] || 0)) continue; st.hitCd[u] = tnow + 1200;
        st.fx.push({ k: 'bat', x: c.hx, y: p.y + 180, t: 0.35 });
        const hit = Math.abs(c.hx - p.x) < 120 && Math.abs((c.hy != null ? c.hy : p.y) - p.y) < 220;
        if (hit) {
          p.hp--; p.flash = 1; p.va += (c.hx < p.x ? 1 : -1) * 4; p.vx += (c.hx < p.x ? 1 : -1) * 180; st.shake = Math.min(1, st.shake + 0.3);
          this.stat(st, u, 'hits', 1); st.fx.push({ k: 'txt', txt: '¡PUM!', x: p.x, y: p.y - 120, t: 0.8, c: '#ffdf6b', s: 50 });
          for (let i = 0; i < 6; i++) st.fx.push({ k: 'conf', x: p.x, y: p.y, vx: (Math.random() - 0.5) * 600, vy: -200 - Math.random() * 400, t: 1.2, c: CHICKENS[i % 5].col });
          const drop = Math.min(st.potLeft, Math.max(1, Math.round(m.pot * 0.04)));
          for (let i = 0; i < drop; i++) this.spawnCoin(st, p.x, 640, 0, 500); st.potLeft -= drop;
          SFX.kaijuHit && SFX.kaijuHit(p.x, 300);
          if (p.hp <= 0) return this.pinataBreak(st, tnow, true);
        } else { st.fx.push({ k: 'txt', txt: 'aire', x: c.hx, y: p.y + 40, t: 0.6, c: '#aaa', s: 30 }); SFX.kaijuDash && SFX.kaijuDash(c.hx); }
      }
      if (tnow - m.t0 > this.Tof(m).intro + this.Tof(m).main) this.pinataBreak(st, tnow, false);
    }
    if (ph === 'collect') this.tapsPickup(st, tnow, [m.u]);
  },
  tapsPickup(st, tnow, exclude) {
    for (const [u, c] of Object.entries(S.mgin || {})) {
      if (!c || exclude.includes(u) || c.ht == null || st.seen[u] === c.ht) continue;
      st.seen[u] = c.ht; this.pickup(st, u, c.hx, c.hy, 75 * (1 + 0.9 * this.povertyOf(u, exclude)));
    }
  },
  async pinataBreak(st, tnow, broken) {
    if (st.ended) return; st.ended = true; const m = st.m, p = st.p;
    // if it survived, the pinata keeps half of what is left as a prize for dodging; the other half rains anyway
    let rain = st.potLeft;
    if (!broken) { st.keep = Math.floor(st.potLeft / 2); rain = st.potLeft - st.keep; }
    st.potLeft = 0;
    for (let i = 0; i < rain; i++) this.spawnCoin(st, p.x, 620, 120 + Math.random() * 200, 900);
    for (let i = 0; i < 60; i++) st.fx.push({ k: 'conf', x: p.x, y: p.y, vx: (Math.random() - 0.5) * 1400, vy: -300 - Math.random() * 700, t: 2, c: CHICKENS[i % 5].col });
    if (broken) { p.dead = true; st.shake = 1; SFX.kaijuBoom && SFX.kaijuBoom(); }
    await DB.update('mg', { endAt: DB.now(), broken, keep: st.keep || 0 });
    announce(broken ? `¡Reventó la piñata de ${playerName(m.u)}!` : `La piñata de ${playerName(m.u)} aguantó: se queda con ${st.keep}`);
  },
  async settle_pinata(st, o) {
    const m = st.m, t = DB.now(), left = st.coins.length, res = { broken: !!m.broken, keep: m.keep || 0, pueblo: {}, got: {} };
    for (const [u, s] of Object.entries(st.stats)) if (s.got) res.got[u] = s.got;
    if (m.keep) o['ledger/' + newId() + 'k'] = { u: m.u, amt: m.keep, why: 'Piñata: premio por esquivar', t };
    this.spreadPoor(left, Object.keys(m.tax || {}), 'Piñata: reparto de lo que quedó', t, o, res.pueblo);
    o['itemlog/' + newId()] = { u: m.u, k: 'pinata', a: 'mg', amt: m.pot, t };
    return res;
  },
  pub_pinata(st) { const p = st.p; return { x: Math.round(p.x), a: Math.round(p.ang * 100) / 100, hp: p.hp, f: Math.round(p.flash * 10) / 10, d: p.dead ? 1 : 0, pot: st.potLeft, fly: st.flying.slice(0, 50).map(c => [Math.round(c.x), Math.round(c.y - c.z), Math.round(c.rot * 10) / 10]) }; },
  mirror_pinata(st) { const q = S.mgpos; if (!q) return; st.p.x += (q.x - st.p.x) * 0.3; st.p.ang = q.a; st.p.hp = q.hp; st.p.flash = q.f; st.p.dead = !!q.d; st.potLeft = q.pot; },
  pinataSprite(u) {
    const c = document.createElement('canvas'); c.width = c.height = 380; const g = c.getContext('2d'); g.translate(190, 190);
    const cols = ['#ff5a36', '#f5c518', '#4ee28a', '#4cc9f0', '#c79bff', '#ff8fd0'];
    for (let i = 0; i < 12; i++) { g.save(); g.rotate(i / 12 * Math.PI * 2); g.fillStyle = cols[i % cols.length]; g.beginPath(); g.moveTo(-34, -70); g.lineTo(0, -180); g.lineTo(34, -70); g.closePath(); g.fill(); g.strokeStyle = '#0005'; g.lineWidth = 3; g.stroke(); g.restore(); }
    g.beginPath(); g.arc(0, 0, 96, 0, Math.PI * 2); g.fillStyle = '#fff4d6'; g.fill();
    for (let i = 0; i < 8; i++) { g.strokeStyle = cols[i % cols.length]; g.lineWidth = 10; g.beginPath(); g.arc(0, 0, 96 - i * 2, i * 0.8, i * 0.8 + 0.6); g.stroke(); }
    return c;
  },
  draw_pinata(g, st, ph) {
    const p = st.p, m = st.m; this.ground(g, 560);
    if (!st.spr) st.spr = this.pinataSprite(m.u);
    // rope
    g.strokeStyle = '#d9c7a0'; g.lineWidth = 6; g.beginPath(); g.moveTo(p.x - Math.sin(p.ang) * 0, 0); g.lineTo(p.x, p.y - 150); g.stroke();
    if (!p.dead) {
      g.save(); g.translate(p.x, p.y); g.rotate(p.ang); const dmg = 1 - p.hp / m.hp;
      g.drawImage(st.spr, -190, -190);
      this.avatarDisc(g, m.u, 0, 0, 82);
      g.strokeStyle = 'rgba(40,20,10,.85)'; g.lineWidth = 4; const rnd = mulberry(7);
      for (let i = 0; i < Math.floor(dmg * 14); i++) { const a = rnd() * 6.28, r0 = 20 + rnd() * 60; g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a + 0.3) * (r0 + 50), Math.sin(a + 0.3) * (r0 + 50)); g.stroke(); }
      if (p.flash > 0) { g.globalAlpha = p.flash * 0.6; g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 180, 0, Math.PI * 2); g.fill(); }
      g.restore();
      g.save(); g.font = `800 34px ${FB()}`; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = '#000'; g.fillStyle = '#ffdf6b'; g.strokeText(playerName(m.u), p.x, p.y + 230); g.fillText(playerName(m.u), p.x, p.y + 230); g.restore();
    }
  },
  hud_pinata(st, ph, tnow) {
    const m = st.m, T = this.Tof(m), hp = st.p.hp;
    if (ph === 'intro') return `<div class="kj-title">Piñata del Millonario</div><div class="kj-sub">${esc(playerName(m.u))} es la piñata. Adentro hay ${m.pot} monedas de los más ricos.</div><div class="kj-sub">Toca la piñata en tu teléfono para pegarle. Un golpe cada segundo y algo.</div>`;
    if (ph === 'main') return `<div class="kj-timer">${this.secs(m.t0 + T.intro + T.main - tnow)}</div><div class="mg-bar"><i style="width:${Math.max(0, hp / m.hp * 100)}%"></i></div><div class="kj-sub">Quedan ${st.potLeft} monedas adentro</div>`;
    if (ph === 'collect') return `<div class="kj-title">${m.broken ? '¡Reventó!' : '¡Aguantó!'}</div><div class="kj-sub">Toca las monedas del suelo en tu teléfono (${this.secs(m.endAt + T.collect - tnow)} s)</div>`;
    return this.resHTML(st, m.res, r => r.cancel ? '<div class="kj-title">Piñata cancelada</div>' : `<div class="kj-title">${r.broken ? 'Reventada' : 'Sobrevivió'}</div>${r.keep ? `<div class="kj-sub">${esc(playerName(m.u))} se queda ${r.keep} por esquivar</div>` : ''}`);
  },
  resHTML(st, r, head) {
    if (!r) return '<div class="kj-title">...</div>';
    const got = Object.entries(r.got || {}).sort((a, b) => b[1] - a[1]).slice(0, 4), pueblo = Object.values(r.pueblo || {}).reduce((a, b) => a + b, 0);
    return head(r) + (r.cancel ? '' : `<div class="kj-res">${got.length ? `<div><div class="kicker" style="font-size:18px">Los que más recogieron</div>${got.map(([u, n]) => `<div class="gen-row">${avatarHTML(u, 36)}<span class="grow">${esc(playerName(u))}</span>${coinHTML(n, 's')}</div>`).join('')}</div>` : ''}${pueblo ? `<div><div class="kicker" style="font-size:18px">Reparto</div><div class="gen-row">Lo que quedó en el suelo (${pueblo}) se repartió entre los que menos tienen</div></div>` : ''}</div>`);
  },

  /* ================= RAID ================= */
  init_raid(st, m) {
    st.groundTop = 380; st.b = { x: 800, y: 600, vx: 0, vy: 0, face: 1, flash: 0, hp: m.hp, cdStomp: 0, cdRoar: 0, cdDash: 0, tele: null, seenK: {} };
    st.ps = {}; st.raidCoins = 0;
  },
  sim_raid(st, dt, ph, tnow) {
    const b = st.b, m = st.m, inp = S.mgin || {}, hc = inp.host || {};
    const T = this.Tof(m);
    // players move towards where they touch; stunned ones cannot
    for (const u of this.players()) {
      const c = inp[u]; let p = st.ps[u];
      if (!p) { const a = Math.random() * 6.28; p = st.ps[u] = { x: 800 + Math.cos(a) * 520, y: 640 + Math.sin(a) * 180, stun: 0, cd: 0, atkSeen: 0 }; }
      if ((ph === 'main' || ph === 'collect') && c && c.x != null && tnow > p.stun) { const dx = c.x - p.x, dy = c.y - p.y, d = Math.hypot(dx, dy); if (d > 6) { const sp = Math.min(d, 380 * dt); p.x += dx / d * sp; p.y += dy / d * sp; } }
      p.x = Math.max(40, Math.min(MGK.W - 40, p.x)); p.y = Math.max(410, Math.min(MGK.H - 40, p.y));
      // attack: only when close to the boss
      if (ph === 'main' && c && c.atk && c.atk !== p.atkSeen) {
        p.atkSeen = c.atk;
        if (tnow > p.stun && tnow > p.cd) {
          p.cd = tnow + 700; p.hitN = (p.hitN || 0) + 1;
          if (Math.hypot(p.x - b.x, (p.y - b.y) * 1.6) < 260) {
            this.raidDamage(st, u, 1, p.x, p.y);
            const dir = b.x > p.x ? 1 : -1; st.fx.push({ k: 'pow', x: p.x + dir * 70, y: p.y - 40, t: 0.32, txt: ['¡PAM!', '¡POW!', '¡TOC!', '¡ZAS!', '¡PUM!'][Math.floor(Math.random() * 5)], delay: 0.08 });
          }
          else st.fx.push({ k: 'txt', txt: 'muy lejos', x: p.x, y: p.y - 50, t: 0.6, c: '#aaa', s: 24 });
        }
      }
      // walking over coins picks them up
      if (ph !== 'intro' && tnow > p.stun) this.pickup(st, u, p.x, p.y, 48 * (1 + 0.6 * this.povertyOf(u)), 3);
    }
    if (ph === 'main') {
      // the host drives the boss
      if (hc.x != null) { const dx = hc.x - b.x, dy = hc.y - b.y, d = Math.hypot(dx, dy); if (d > 10) { b.vx += dx / d * 300 * dt; b.vy += dy / d * 240 * dt; } }
      for (const k of ['stomp', 'roar', 'dash']) if (hc[k] && hc[k] !== b.seenK[k]) { b.seenK[k] = hc[k]; this.raidAbility(st, k, tnow, hc); }
      if (b.tele && tnow >= b.tele.at) this.raidStomp(st, tnow);
    }
    const sp = Math.hypot(b.vx, b.vy), max = tnow < b.dashUntil ? 900 : 190; if (sp > max) { b.vx *= max / sp; b.vy *= max / sp; }
    b.vx *= Math.pow(0.3, dt); b.vy *= Math.pow(0.3, dt); b.x += b.vx * dt; b.y += b.vy * dt;
    b.x = Math.max(180, Math.min(MGK.W - 180, b.x)); b.y = Math.max(480, Math.min(MGK.H - 60, b.y));
    if (Math.abs(b.vx) > 20) b.face = b.vx > 0 ? -1 : 1; b.flash = Math.max(0, b.flash - dt * 3);
    // dash runs people over
    if (tnow < b.dashUntil) for (const [u, p] of Object.entries(st.ps)) if (tnow > p.stun && Math.hypot(p.x - b.x, (p.y - b.y) * 1.6) < 200) { p.stun = tnow + 2500; p.x += (p.x - b.x > 0 ? 1 : -1) * 160; st.fx.push({ k: 'txt', txt: '¡Aplastado!', x: p.x, y: p.y - 40, t: 0.9, c: '#ff5a36', s: 30 }); }
    // the loose chicken head: players walking into it kick it and it drops a coin (new coins, capped)
    if (st.head) {
      const h = st.head; Kaiju.headStep(h, dt, 420);
      for (const [u, p] of Object.entries(st.ps)) if (h.z < 50 && tnow > h.cd && tnow > p.stun && Math.hypot(h.gx - p.x, (h.gy - p.y) * 1.4) < 70) {
        Kaiju.headKick(h, p.x, p.y, 650); h.cd = tnow + 600;
        if (h.coins < 30) { h.coins++; this.spawnCoin(st, h.gx, h.gy, 60, 400, 'raid'); }
      }
    }
    // final mash: every tap is one point of damage
    if (ph === 'mash') {
      let total = 0; for (const v of Object.values(S.mgmash || {})) total += (v && v.n) || 0;
      const add = total - (st.mashApplied || 0);
      if (add > 0) { st.mashApplied = total; for (const [u, v] of Object.entries(S.mgmash || {})) { const prev = (st.mashBy || {})[u] || 0, n = ((v && v.n) || 0) - prev; if (n > 0) { st.mashBy = st.mashBy || {}; st.mashBy[u] = (v.n || 0); this.raidDamage(st, u, n, b.x + (Math.random() - 0.5) * 200, b.y - 150, true); } } }
      if (tnow - m.t0 > T.intro + T.main + T.count + T.mash) this.raidEnd(st, false);
    }
  },
  raidDamage(st, u, n, x, y, quiet) {
    const b = st.b; if (st.ended) return;
    b.hp = Math.max(0, b.hp - n); b.flash = 1; this.stat(st, u, 'dmg', n);
    if (!quiet || Math.random() < 0.3) { st.fx.push({ k: 'txt', txt: '-' + n, x: x, y: y - 60, t: 0.7, c: '#ffdf6b', s: 34 }); SFX.kaijuHit && SFX.kaijuHit(x, 200); }
    // the boss sheds coins as it takes damage (new coins: the raid is a bonus for everyone)
    if (Math.random() < 0.35 * n) { this.spawnCoin(st, b.x, b.y, 200, 600, 'raid'); st.raidCoins++; }
    if (b.hp <= 0) this.raidEnd(st, true);
  },
  raidAbility(st, k, tnow, hc) {
    const b = st.b;
    if (k === 'stomp' && tnow > b.cdStomp) { b.cdStomp = tnow + 4000; b.tele = { at: tnow + 900 }; st.fx.push({ k: 'ring', x: b.x, y: b.y, r: 300, t: 0.9, c: '#ff5a36' }); }
    if (k === 'roar' && tnow > b.cdRoar) { b.cdRoar = tnow + 6000; SFX.kaijuRoar && SFX.kaijuRoar(1.1); st.shake = 0.6; for (const p of Object.values(st.ps)) { const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy) || 1; if (d < 650) { p.x += dx / d * (650 - d) * 0.8; p.y += dy / d * (650 - d) * 0.4; } } st.fx.push({ k: 'ring', x: b.x, y: b.y, r: 650, t: 0.6, c: '#c79bff' }); }
    if (k === 'dash' && tnow > b.cdDash) { b.cdDash = tnow + 3000; const tx = hc.x != null ? hc.x : 800, ty = hc.y != null ? hc.y : 600, dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy) || 1; b.vx = dx / d * 900; b.vy = dy / d * 600; b.dashUntil = tnow + 600; SFX.kaijuDash && SFX.kaijuDash(b.x); }
  },
  raidStomp(st, tnow) {
    const b = st.b; b.tele = null; st.shake = 1; SFX.kaijuHit && SFX.kaijuHit(b.x, 900);
    for (const [u, p] of Object.entries(st.ps)) if (Math.hypot(p.x - b.x, (p.y - b.y) * 2.6) < 300 && tnow > p.stun) { p.stun = tnow + 3000; st.fx.push({ k: 'txt', txt: '¡Aplastado!', x: p.x, y: p.y - 40, t: 0.9, c: '#ff5a36', s: 30 }); }
  },
  async raidEnd(st, win) {
    if (st.ended) return; st.ended = true;
    if (win) { st.shake = 1; SFX.kaijuBoom && SFX.kaijuBoom(); for (let i = 0; i < 40; i++) this.spawnCoin(st, st.b.x, st.b.y, 250, 900, 'raid'); st.raidCoins += 40; }
    await DB.update('mg', { endAt: DB.now(), win });
    announce(win ? '¡El pueblo derrotó al Kaiju del host!' : 'El Kaiju del host sobrevivió a la raid');
  },
  async settle_raid(st, o) {
    const m = st.m, t = DB.now(), res = { win: !!m.win, got: {}, bonus: {}, dmg: {} };
    for (const [u, s] of Object.entries(st.stats)) { if (s.got) res.got[u] = s.got; if (s.dmg) res.dmg[u] = s.dmg; }
    // a reward pool for everyone: shared by damage, with a boost for the poorest, smaller if the boss survived
    const pool = Math.round(m.reward * (m.win ? 1 : 0.4)), ps = this.players();
    const w = ps.map(u => (2 + (res.dmg[u] || 0)) * (1 + this.povertyOf(u))), sw = w.reduce((a, b) => a + b, 0) || 1;
    ps.forEach((u, i) => { const n = Math.max(2, Math.floor(pool * w[i] / sw)); res.bonus[u] = n; o['ledger/' + newId() + 'b'] = { u, amt: n, why: 'Raid: bono para todos', t }; });
    // coins still on the ground go to the poorest
    const left = st.coins.length; res.pueblo = {}; this.spreadPoor(left, [], 'Raid: monedas del suelo', t, o, res.pueblo);
    o['itemlog/' + newId()] = { u: ps[0], k: 'raid', a: 'mg', amt: pool, t };
    return res;
  },
  pub_raid(st) {
    const b = st.b, now = DB.now();
    return { head: st.head ? [Math.round(st.head.gx), Math.round(st.head.gy), Math.round(st.head.z), Math.round(st.head.rot * 100) / 100] : null, b: [Math.round(b.x), Math.round(b.y), b.face, Math.round(b.flash * 10) / 10, b.hp, b.tele ? 1 : 0], ps: Object.fromEntries(Object.entries(st.ps).map(([u, p]) => [u, [Math.round(p.x), Math.round(p.y), now < p.stun ? 1 : 0, p.hitN || 0]])), fly: st.flying.slice(0, 50).map(c => [Math.round(c.x), Math.round(c.y - c.z), Math.round(c.rot * 10) / 10]), cd: { stomp: Math.max(0, b.cdStomp - now), roar: Math.max(0, b.cdRoar - now), dash: Math.max(0, b.cdDash - now) } };
  },
  mirror_raid(st) { const q = S.mgpos; if (!q) return; const b = st.b; b.x += (q.b[0] - b.x) * 0.3; b.y += (q.b[1] - b.y) * 0.3; b.face = q.b[2]; b.flash = q.b[3]; b.hp = q.b[4]; st.ps = {}; for (const [u, p] of Object.entries(q.ps || {})) st.ps[u] = { x: p[0], y: p[1], stun: p[2] ? Infinity : 0, hitN: p[3] || 0 }; },
  draw_raid(g, st, ph, tnow) {
    const b = st.b, m = st.m; this.cityGround(g, 380);
    const items = [], nowS = performance.now() / 1000, dt = Math.min(0.1, nowS - (st.lastDraw || nowS)); st.lastDraw = nowS; st.an = st.an || {};
    for (const [u, p] of Object.entries(st.ps)) items.push({ y: p.y, d: () => this.raidPlayer(g, st, u, p, tnow, nowS, dt) });
    items.push({ y: b.y, d: () => {
      const hl = m.e === CHICKEN && b.hp < m.hp / 2, sz = 520, sp = Kaiju.sprite(m.e, KJ.SIZE, hl);
      if (hl && !st.headPopped) { st.headPopped = true; if (st.auth) st.head = { gx: b.x + 80, gy: b.y + 30, z: 380, vgx: 350, vgy: 60, vz: 600, rot: 0, vr: 8, cd: 0, coins: 0 }; st.fx.push({ k: 'txt', txt: '¡PLOP!', x: b.x, y: b.y - 260, t: 1.2, s: 80 }); SFX.cluck && SFX.cluck(b.x, true); }
      g.save(); g.translate(b.x, b.y); g.fillStyle = '#0009'; g.beginPath(); g.ellipse(0, 0, 200, 46, 0, 0, Math.PI * 2); g.fill();
      if (b.tele || (S.mgpos && S.mgpos.b && S.mgpos.b[5])) { g.strokeStyle = '#ff5a36'; g.lineWidth = 6; g.setLineDash([18, 12]); g.beginPath(); g.ellipse(0, 0, 300, 115, 0, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
      g.translate(0, -sz * 0.42 + Math.sin(performance.now() / 200) * 6); g.scale(-b.face, 1); g.drawImage(sp, -sz / 2, -sz / 2, sz, sz);
      if (b.flash > 0) { g.globalCompositeOperation = 'source-atop'; g.globalAlpha = b.flash; g.drawImage(Kaiju.whiteSprite(m.e, hl), -sz / 2, -sz / 2, sz, sz); }
      g.restore();
    } });
    const hd = st.auth ? (st.head ? [st.head.gx, st.head.gy, st.head.z, st.head.rot] : null) : (S.mgpos && S.mgpos.head);
    if (hd) items.push({ y: hd[1], d: () => Kaiju.drawHeadAt(g, hd[0], hd[1], hd[2], hd[3]) });
    items.sort((a, c) => a.y - c.y).forEach(it => it.d());
  },
  /* a player in the raid: hops while walking, breathes while idle, winds up and lunges to hit,
     goes flat as a pancake when stomped and springs back up afterwards */
  raidPlayer(g, st, u, p, tnow, now, dt) {
    const b = st.b, r = 30, a = st.an[u] || (st.an[u] = { lx: p.x, ly: p.y, spd: 0, hitSeen: p.hitN || 0, hitT: -9, stun: false, stunT: -9, upT: -9, ph: Math.random() * 6 });
    const v = Math.hypot(p.x - a.lx, p.y - a.ly) / Math.max(dt, 0.001); a.spd += (Math.min(1, v / 260) - a.spd) * 0.25; a.lx = p.x; a.ly = p.y;
    const stunned = tnow < p.stun || p.stun === Infinity;
    if (stunned && !a.stun) a.stunT = now; if (!stunned && a.stun) a.upT = now; a.stun = stunned;
    if ((p.hitN || 0) !== a.hitSeen) { a.hitSeen = p.hitN || 0; a.hitT = now; }
    const dir = b.x > p.x ? 1 : -1;
    let sx = 1, sy = 1, ox = 0, oy = 0;
    if (stunned) {
      const t = now - a.stunT, k = Math.min(1, t / 0.1), wob = Math.sin(t * 26) * 0.08 * Math.exp(-t * 4);
      sx = 1 + 0.75 * k + wob; sy = 1 - 0.62 * k - wob * 0.5;
    } else {
      const up = now - a.upT;
      if (up < 0.7) { const e = Math.exp(-up * 6) * Math.cos(up * 20); sy = 1 + 0.5 * e; sx = 1 - 0.32 * e; oy = -46 * Math.sin(Math.PI * Math.min(1, up / 0.45)) * (up < 0.45 ? 1 : 0); }
      // walking hops: stretched in the air, squashed when landing
      const hop = Math.abs(Math.sin(now * 12 + a.ph)), w = a.spd;
      oy -= hop * 22 * w; sy *= 1 + (hop - 0.35) * 0.4 * w; sx *= 1 - (hop - 0.35) * 0.28 * w;
      // idle breathing
      const br = Math.sin(now * 3.2 + a.ph) * (1 - w); sy *= 1 + br * 0.06; sx *= 1 - br * 0.045;
      // attack: wind up, lunge stretched towards the kaiju, bounce back
      const h = now - a.hitT;
      if (h < 0.07) { const k = h / 0.07; sx *= 1 - 0.18 * k; sy *= 1 + 0.2 * k; ox = -dir * 14 * k; }
      else if (h < 0.18) { const k = (h - 0.07) / 0.11; sx *= 1 + 0.5 * Math.sin(k * Math.PI / 2) ; sy *= 1 - 0.28 * Math.sin(k * Math.PI / 2); ox = dir * (-14 + 74 * k); }
      else if (h < 0.42) { const k = (h - 0.18) / 0.24, e = Math.exp(-k * 4) * Math.cos(k * 14); sx *= 1 + 0.5 * e * (1 - k); sy *= 1 - 0.28 * e * (1 - k); ox = dir * 60 * (1 - k) * (1 - k); }
    }
    // shadow shrinks while airborne
    g.save(); g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(p.x + ox, p.y, r * sx * (1 + oy / 160), r * 0.32, 0, 0, Math.PI * 2); g.fill(); g.restore();
    g.save(); g.translate(p.x + ox, p.y + oy); g.scale(sx, sy); this.avatarDisc(g, u, 0, -r, r, {}); g.restore();
    if (stunned) { // little stars spinning over the pancake
      for (let i = 0; i < 3; i++) { const an = now * 4 + i * 2.1; g.save(); g.font = `20px ${FB()}`; g.textAlign = 'center'; g.fillText('⭐', p.x + Math.cos(an) * 34, p.y - 24 + Math.sin(an) * 9); g.restore(); }
    }
    g.save(); g.font = `800 18px ${FB()}`; g.textAlign = 'center'; g.lineWidth = 5; g.strokeStyle = '#000'; g.fillStyle = stunned ? '#ffb0a0' : '#fff'; const ly = p.y + (stunned ? 26 : 30); g.strokeText(playerName(u), p.x, ly); g.fillText(playerName(u), p.x, ly); g.restore();
  },
  /* sunset city behind the raid, drawn once into an offscreen canvas */
  cityGround(g, top) {
    const key = 'city' + top;
    if (!this[key]) {
      const c = document.createElement('canvas'); c.width = MGK.W; c.height = MGK.H; const x = c.getContext('2d'), R = mulberry(4242);
      const sky = x.createLinearGradient(0, 0, 0, top); sky.addColorStop(0, '#1d1240'); sky.addColorStop(0.5, '#5a2c6e'); sky.addColorStop(0.85, '#e0625a'); sky.addColorStop(1, '#ff9a5c');
      x.fillStyle = sky; x.fillRect(0, 0, MGK.W, top);
      for (let i = 0; i < 70; i++) { x.fillStyle = `rgba(255,255,255,${0.3 + R() * 0.6})`; const s = R() < 0.15 ? 3 : 2; x.fillRect(R() * MGK.W, R() * top * 0.45, s, s); }
      // warm clouds
      for (let i = 0; i < 6; i++) { const cx = R() * MGK.W, cy = top * (0.45 + R() * 0.25); for (let j = 0; j < 7; j++) { x.fillStyle = j < 3 ? '#f08a5e' : '#ffc48a'; x.beginPath(); x.arc(cx + (j - 3) * 26 + R() * 10, cy - (j % 3) * 14 - (j >= 3 ? 8 : 0), 26 + R() * 18, 0, Math.PI * 2); x.fill(); } }
      // far skyline silhouette
      let px = 0; x.fillStyle = '#4a3366'; while (px < MGK.W) { const w = 50 + R() * 80, h = 110 + R() * 170; x.fillRect(px, top - 40 - h, w, h + 40); if (R() < 0.3) x.fillRect(px + w / 2 - 2, top - 40 - h - 30, 4, 30); px += w + R() * 8; }
      // mid buildings with lit windows and rooftop bits
      const cols = ['#454b78', '#566091', '#62558a', '#71596e', '#3d5872', '#4f6a85'];
      px = -10; while (px < MGK.W) {
        const w = 80 + R() * 90, h = 80 + R() * 150, col = cols[Math.floor(R() * cols.length)], y0 = top - 34 - h;
        x.fillStyle = col; x.fillRect(px, y0, w, h + 34); x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(px + w - 10, y0, 10, h + 34); x.fillStyle = 'rgba(255,255,255,.12)'; x.fillRect(px, y0, w, 5);
        for (let wy = y0 + 14; wy < top - 46; wy += 22) for (let wx = px + 10; wx < px + w - 20; wx += 17) { x.fillStyle = R() < 0.55 ? '#ffd86b' : '#2a2c4a'; x.fillRect(wx, wy, 9, 12); }
        if (R() < 0.3) { x.fillStyle = '#8a4a3a'; x.fillRect(px + 14, y0 - 22, 26, 22); x.fillRect(px + 18, y0 - 26, 18, 4); }
        if (R() < 0.2) { x.fillStyle = '#e8445a'; x.fillRect(px + w / 2 - 24, y0 - 16, 48, 14); }
        px += w + 6 + R() * 22;
      }
      // elevated road and a row of trees along the sidewalk
      x.fillStyle = '#6c6f92'; x.fillRect(0, top - 40, MGK.W, 12); x.fillStyle = '#3c3e5a'; x.fillRect(0, top - 28, MGK.W, 5);
      for (let i = 0; i < MGK.W; i += 140) x.fillRect(i + 30, top - 28, 12, 28);
      for (let i = 10; i < MGK.W; i += 46 + R() * 30) { x.fillStyle = '#2f6a45'; x.beginPath(); x.arc(i, top - 8, 14 + R() * 6, 0, Math.PI * 2); x.fill(); x.fillStyle = '#4c9a5c'; x.beginPath(); x.arc(i - 3, top - 12, 8, 0, Math.PI * 2); x.fill(); }
      // street
      x.fillStyle = '#7a7288'; x.fillRect(0, top, MGK.W, 24); x.fillStyle = '#5c556a'; x.fillRect(0, top + 24, MGK.W, 6);
      const st = x.createLinearGradient(0, top + 30, 0, MGK.H); st.addColorStop(0, '#33303f'); st.addColorStop(1, '#1b1922'); x.fillStyle = st; x.fillRect(0, top + 30, MGK.W, MGK.H - top - 30);
      x.fillStyle = 'rgba(255,230,140,.28)'; for (const ly of [top + 200, top + 380]) for (let i = 0; i < MGK.W; i += 120) x.fillRect(i, ly, 64, 7);
      this[key] = c;
    }
    g.drawImage(this[key], 0, 0);
  },
  hud_raid(st, ph, tnow) {
    const m = st.m, T = this.Tof(m), hp = st.b.hp;
    const bar = `<div class="mg-bar boss"><i style="width:${Math.max(0, hp / m.hp * 100)}%"></i><span>${hp} / ${m.hp}</span></div>`;
    if (ph === 'intro') return `<div class="kj-title">Raid contra el Kaiju</div><div class="kj-sub">El host maneja al monstruo. Todos contra él.</div><div class="kj-sub">Muévete arrastrando en tu teléfono, acércate y pégale. Cuidado con el pisotón.</div>`;
    if (ph === 'main') return `<div class="kj-timer">${this.secs(m.t0 + T.intro + T.main - tnow)}</div>${bar}`;
    if (ph === 'count') return `<div class="kj-title">Golpe final</div><div class="kj-count">${this.secs(m.t0 + T.intro + T.main + T.count - tnow) || '¡YA!'}</div><div class="kj-sub">Machaca el botón en tu teléfono: cada toque es un golpe</div>`;
    if (ph === 'mash') return `<div class="kj-timer">${this.secs(m.t0 + T.intro + T.main + T.count + T.mash - tnow)}</div>${bar}`;
    if (ph === 'collect') return `<div class="kj-title">${m.win ? '¡Lo derrotaron!' : 'El Kaiju sobrevivió'}</div><div class="kj-sub">Camina sobre las monedas para recogerlas</div>`;
    return this.resHTML(st, m.res, r => r.cancel ? '<div class="kj-title">Raid cancelada</div>' : `<div class="kj-title">${r.win ? 'Victoria del pueblo' : 'Ganó el Kaiju'}</div><div class="kj-sub">Bono para todos según el daño que hizo cada uno${r.win ? '' : ' (más chico porque sobrevivió)'}</div>`);
  },

  /* ================= CARRERA ================= */
  init_race(st, m) {
    st.groundTop = 900; const rnd = mulberry(m.seed || 3);
    st.finish = 1450; st.start = 300; st.n = RACERS().length;
    // lane i: 0 is the far one. Heights grow toward the camera, x squeezes toward the vanishing point for far lanes
    const n = st.n, Y0 = 395, Y1 = 885, sc = i => n > 1 ? 0.66 + 0.34 * i / (n - 1) : 1, tot = Array.from({ length: n }, (_, i) => sc(i)).reduce((a, b) => a + b, 0);
    st.ls = sc; st.lh = i => (Y1 - Y0) * sc(i) / tot; st.ly = []; let acc = Y0; for (let i = 0; i < n; i++) { st.ly.push(acc + st.lh(i) / 2); acc += st.lh(i); }
    st.lane = i => st.ly[i]; st.px = (x, i) => 800 + (x - 800) * (0.8 + 0.2 * (n > 1 ? i / (n - 1) : 1));
    st.gap = st.lh(n - 1); st.sz = Math.min(130, st.lh(n - 1) * 1.15);
    st.obs = [420, 640, 880, 1120, 1300].map((x, i) => ({ x: x + Math.round(rnd() * 40), k: i % 2 ? 'charco' : 'valla' }));
    st.ch = RACERS().map((c, i) => ({ i, x: st.start, v: 0, boost: 0, stopUntil: 0, jump: 0, done: 0, trait: m.traits[i], passed: {} }));
    st.boostSeen = {}; st.order = [];
  },
  traitSpeed(c, prog, rnd) {
    const base = 150;
    switch (c.trait) {
      // tuned with 3000 simulated races so each talent wins roughly 16 to 23% of the time
      case 'veloz': return base * 1.05;
      case 'remate': return base * (prog > 0.72 ? 1.58 : 0.95);
      case 'saltador': return base * 0.9;
      case 'arrancada': return base * (prog < 0.3 ? 1.36 : 0.98);
      case 'loco': return base * (0.62 + rnd() * 1.15);
    }
    return base;
  },
  sim_race(st, dt, ph, tnow) {
    if (ph !== 'main') return;
    const m = st.m;
    // slow motion at the very end: from the moment the leader is 7% from the line until shortly after it crosses
    const lead = Math.max(...st.ch.map(c => c.x)), useSlow = !(S.config.race && S.config.race.slowmo === false);
    if (useSlow && !st.slowDone && !st.slow && !st.order.length && lead > st.finish - (st.finish - st.start) * 0.07) { st.slow = true; }
    if (st.slow && st.slowEndAt && tnow > st.slowEndAt) { st.slow = false; st.slowDone = true; }
    if (st.slow) dt *= 0.28;
    // paid boosts: each phone reports how many it bought for each chicken
    for (const [u, c] of Object.entries(S.mgin || {})) {
      if (!c || !c.b) continue; const seen = st.boostSeen[u] = st.boostSeen[u] || {};
      (Array.isArray(c.b) ? c.b : Object.values(c.b)).forEach((n, i) => { const add = (n || 0) - (seen[i] || 0); if (add > 0) { seen[i] = n; st.ch[i].boost = Math.min(70, st.ch[i].boost + add * 9); this.stat(st, u, 'boost', add); st.fx.push({ k: 'txt', txt: '+', x: st.px(st.ch[i].x, i), y: st.lane(i) - 60, t: 0.5, c: RACERS()[i].col, s: 40 }); } });
    }
    for (const c of st.ch) {
      if (c.done) continue;
      const prog = (c.x - st.start) / (st.finish - st.start);
      if (tnow < c.stopUntil) { c.v = 0; }
      else {
        const target = this.traitSpeed(c, prog, st.rnd) + c.boost;
        c.v += (target - c.v) * Math.min(1, dt * 3);
        // random distractions: stop to peck at the ground (the crazy one more often)
        if (st.rnd() < dt * (c.trait === 'loco' ? 0.2 : 0.09)) { c.stopUntil = tnow + 500 + st.rnd() * 900; st.fx.push({ k: 'txt', txt: 'pic pic', x: st.px(c.x, c.i), y: st.lane(c.i) - 50, t: 0.8, c: '#fff', s: 22 }); }
      }
      c.boost = Math.max(0, c.boost - dt * 18);
      c.x += c.v * dt * (RACE_NAT / Math.max(6, m.dur || RACE_NAT)); c.jump = Math.max(0, c.jump - dt * 3);
      for (const ob of st.obs) if (!c.passed[ob.x] && c.x >= ob.x - 30) {
        c.passed[ob.x] = true;
        const good = c.trait === 'saltador' || st.rnd() < 0.6;
        if (good) { c.jump = 1; } else { c.stopUntil = tnow + (ob.k === 'valla' ? 560 : 360); c.v *= 0.4; st.fx.push({ k: 'txt', txt: ob.k === 'valla' ? '¡Plaf!' : '¡Splash!', x: st.px(c.x, c.i), y: st.lane(c.i) - 50, t: 0.8, c: '#7fe3ff', s: 26 }); }
      }
      if (c.x >= st.finish) { c.done = tnow; st.order.push(c.i); if (st.order.length === 1) { if (st.slow) st.slowEndAt = tnow + 1800; SFX.go(); announce(`¡Ganó ${RACERS()[c.i].name}!`); } }
    }
    const allDone = st.ch.every(c => c.done), last = st.order.length ? st.ch[st.order[0]].done : 0;
    if (!st.ended && (allDone || (last && tnow - last > 4000) || tnow - m.t0 > this.Tof(m).intro + this.Tof(m).main - 500)) this.raceEnd(st);
  },
  async raceEnd(st) {
    if (st.ended) return; st.ended = true; st.endedAt = performance.now();
    // chickens that did not finish are ranked by distance
    const rest = st.ch.filter(c => !st.order.includes(c.i)).sort((a, b) => b.x - a.x).map(c => c.i);
    st.order = st.order.concat(rest);
    await DB.update('mg', { endAt: DB.now(), order: st.order });
  },
  async settle_race(st, o) {
    const m = st.m, t = DB.now(), bets = S.mgbet || {}, order = m.order || st.order, w = order[0];
    let pot = 0; for (const b of Object.values(bets)) if (b) pot += (b.a || 0) + (b.boost || 0);
    const house = Math.round(pot * 0.1); const total = pot + house;
    const winners = Object.entries(bets).filter(([, b]) => b && b.c === w && b.a > 0), ws = winners.reduce((a, [, b]) => a + b.a, 0);
    const res = { order, traits: m.traits, pot, house, pay: {}, pueblo: {} };
    if (ws > 0) winners.forEach(([u, b]) => { const n = Math.floor(total * b.a / ws); res.pay[u] = n; o['ledger/' + newId() + 'w'] = { u, amt: n, why: `Carrera: ganó ${RACERS()[w].name}`, t }; });
    else this.spreadPoor(total, [], 'Carrera: nadie le atinó, reparto', t, o, res.pueblo);
    o['itemlog/' + newId()] = { u: Object.keys(bets)[0] || this.players()[0], k: 'race', a: 'mg', amt: pot, t };
    return res;
  },
  pub_race(st) { return { slow: st.slow ? 1 : 0, ch: st.ch.map(c => [Math.round(c.x), Math.round(c.jump * 10) / 10, DB.now() < c.stopUntil ? 1 : 0, Math.round(c.boost)]) }; },
  mirror_race(st) { const q = S.mgpos; if (!q || !q.ch) return; st.slow = !!q.slow; q.ch.forEach((v, i) => { const c = st.ch[i]; c.x += (v[0] - c.x) * 0.35; c.jump = v[1]; c.boost = v[3]; }); },
  draw_race(g, st, ph, tnow) {
    const m = st.m, R = RACERS(), n = st.n, nowp = performance.now();
    st.zoom = (st.zoom || 1) + ((st.slow ? 1.22 : 1) - (st.zoom || 1)) * 0.06;
    const fx0 = st.px(st.finish, n - 1);
    if (st.zoom > 1.001) { g.translate(fx0 - 120, 640); g.scale(st.zoom, st.zoom); g.translate(-(fx0 - 120), -640); }
    this.raceBackdrop(g);
    // turf lanes with white dividers
    for (let i = 0; i < n; i++) { const y = st.lane(i), h = st.lh(i); g.fillStyle = i % 2 ? '#4f9a46' : '#468c3e'; g.fillRect(-60, y - h / 2, MGK.W + 120, h + 1); }
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; for (let i = 0; i <= n; i++) { const y = i < n ? st.lane(i) - st.lh(i) / 2 : st.lane(n - 1) + st.lh(n - 1) / 2; g.beginPath(); g.moveTo(-60, y); g.lineTo(MGK.W + 60, y); g.stroke(); }
    // start line and finish line follow the perspective
    const edge = (x, w, colA, colB) => { for (let i = 0; i < n; i++) { const y = st.lane(i), h = st.lh(i), px = st.px(x, i), cells = Math.max(2, Math.round(h / 18)); for (let j = 0; j < cells; j++) for (let k = 0; k < 2; k++) { g.fillStyle = (j + k) % 2 ? colA : colB; g.fillRect(px + k * w / 2, y - h / 2 + j * h / cells, w / 2, h / cells + 0.5); } } };
    edge(st.start - 40, 10, 'rgba(255,255,255,.8)', 'rgba(255,255,255,.8)');
    edge(st.finish, 28, '#fff', '#111');
    for (const ob of st.obs) for (let i = 0; i < n; i++) { const y = st.lane(i), s = st.ls(i), x = st.px(ob.x, i);
      if (ob.k === 'valla') { g.fillStyle = '#f4f4f4'; g.fillRect(x - 4 * s, y - 40 * s, 8 * s, 50 * s); g.fillStyle = '#ff5a36'; g.fillRect(x - 18 * s, y - 36 * s, 36 * s, 9 * s); }
      else { g.fillStyle = 'rgba(90,160,230,.8)'; g.beginPath(); g.ellipse(x, y + 12 * s, 44 * s, 12 * s, 0, 0, Math.PI * 2); g.fill(); } }
    const order = (m.res && m.res.order) || m.order, bets = this.raceBets(), showBets = ph === 'intro' || ph === 'res';
    // lane plates: name, and the betting totals while bets are open (they live in the lane, not on top of the track)
    for (let i = 0; i < n; i++) {
      const y = st.lane(i), s = st.ls(i), w = Math.max(150, st.px(st.start, i) - st.sz * s * 0.55 - 24);
      g.save(); g.fillStyle = 'rgba(0,0,0,.42)'; g.beginPath(); g.roundRect ? g.roundRect(10, y - st.lh(i) * 0.42, w, st.lh(i) * 0.84, 10) : g.rect(10, y - st.lh(i) * 0.42, w, st.lh(i) * 0.84); g.fill();
      g.fillStyle = R[i].col; g.fillRect(10, y - st.lh(i) * 0.42, 7, st.lh(i) * 0.84);
      const fs = Math.max(15, Math.min(28, st.lh(i) * 0.34)); g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = '#000';
      g.font = `800 ${fs}px ${FB()}`; g.fillStyle = '#fff'; const ny = showBets ? y - fs * 0.45 : y;
      g.strokeText(`${i + 1}. ${R[i].name}`, 26, ny, w - 26); g.fillText(`${i + 1}. ${R[i].name}`, 26, ny, w - 26);
      if (showBets) { g.font = `700 ${Math.round(fs * 0.75)}px ${FB()}`; g.fillStyle = '#ffdf6b'; const t = `${bets.n[i]} apuesta${bets.n[i] === 1 ? '' : 's'}  ·  ${bets.a[i]} monedas`; g.strokeText(t, 26, y + fs * 0.55, w - 26); g.fillText(t, 26, y + fs * 0.55, w - 26); }
      g.restore();
    }
    st.ch.forEach((c, i) => {
      const y = st.lane(i), s = st.ls(i), sz = st.sz * s, x = st.px(c.x, i), hop = (Math.sin(nowp / 70 + i) * (c.v > 10 || ph === 'main' ? 6 : 0) - c.jump * 60) * s;
      g.save(); g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.ellipse(x, y + sz * 0.3, sz * 0.38, sz * 0.09, 0, 0, Math.PI * 2); g.fill(); g.restore();
      drawRacer(g, R[i], x, y + hop, sz);
      if (c.boost > 5) { g.save(); g.globalAlpha = Math.min(1, c.boost / 40); g.strokeStyle = R[i].col; g.lineWidth = 6 * s; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x - sz * 0.55 - k * 18 * s, y - sz * 0.25 + k * sz * 0.17); g.lineTo(x - sz * 0.95 - k * 18 * s, y - sz * 0.25 + k * sz * 0.17); g.stroke(); } g.restore(); }
      const br = Math.max(10, sz * 0.16), by = y + sz * 0.22 + hop;
      g.fillStyle = R[i].col; g.beginPath(); g.arc(x - sz * 0.36, by, br, 0, Math.PI * 2); g.fill(); g.lineWidth = 3; g.strokeStyle = '#000'; g.stroke();
      g.fillStyle = '#140d20'; g.font = `900 ${Math.round(br * 1.1)}px ${FD()}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), x - sz * 0.36, by + 1);
      if (order && ph === 'res') { const pos = order.indexOf(i) + 1; g.textBaseline = 'middle'; g.lineWidth = 5; g.strokeStyle = '#000'; g.font = `900 ${Math.round(40 * s)}px ${FD()}`; g.fillStyle = pos === 1 ? '#ffdf6b' : '#fff'; g.strokeText(pos + '°', st.px(st.finish, i) + 60 * s, y); g.fillText(pos + '°', st.px(st.finish, i) + 60 * s, y); }
    });
    const pt = racePresenting(m); if (pt >= 0 && ph === 'intro') this.racePresDraw(g, m, pt);
  },
  raceBets() { const R = RACERS(), n = R.map(() => 0), a = R.map(() => 0); for (const b of Object.values(S.mgbet || {})) if (b && b.c != null && n[b.c] != null) { n[b.c]++; a[b.c] += b.a || 0; } return { n, a }; },
  // racetrack scenery: sky, grandstand with a crowd, trees and the rail, cached once
  raceBackdrop(g) {
    if (!this.raceBg) {
      const c = document.createElement('canvas'); c.width = MGK.W; c.height = MGK.H; const x = c.getContext('2d'), R = mulberry(77);
      const sky = x.createLinearGradient(0, 0, 0, 395); sky.addColorStop(0, '#5fb8f0'); sky.addColorStop(1, '#bfe6ff'); x.fillStyle = sky; x.fillRect(0, 0, MGK.W, 395);
      for (let i = 0; i < 5; i++) { const cx = R() * MGK.W, cy = 60 + R() * 120; x.fillStyle = 'rgba(255,255,255,.9)'; for (let j = 0; j < 5; j++) { x.beginPath(); x.arc(cx + j * 30, cy - (j % 2) * 14, 26 + R() * 12, 0, Math.PI * 2); x.fill(); } }
      for (let i = -20; i < MGK.W + 40; i += 38 + R() * 20) { x.fillStyle = '#3f8a4e'; x.beginPath(); x.arc(i, 300 - R() * 20, 34 + R() * 14, 0, Math.PI * 2); x.fill(); x.fillStyle = '#56a862'; x.beginPath(); x.arc(i - 8, 292 - R() * 20, 20, 0, Math.PI * 2); x.fill(); }
      // grandstand
      x.fillStyle = '#e9edf2'; x.fillRect(380, 170, 840, 150); x.fillStyle = '#9aa8b8'; x.fillRect(360, 150, 880, 26); x.fillStyle = '#c7d0da'; x.fillRect(380, 176, 840, 18);
      for (let r = 0; r < 5; r++) for (let k = 0; k < 60; k++) { x.fillStyle = ['#ff5a36', '#f5c518', '#4cc9f0', '#c79bff', '#4ee28a', '#fff', '#ff8fb1'][Math.floor(R() * 7)]; x.beginPath(); x.arc(396 + k * 13.6 + (r % 2) * 6, 210 + r * 21, 5.5, 0, Math.PI * 2); x.fill(); }
      for (let k = 0; k < 9; k++) { x.fillStyle = '#7d8a99'; x.fillRect(390 + k * 102, 194, 6, 126); }
      // dirt strip and the white rail
      x.fillStyle = '#c99a62'; x.fillRect(0, 330, MGK.W, 65); x.fillStyle = '#b5874f'; x.fillRect(0, 388, MGK.W, 7);
      x.fillStyle = '#fff'; x.fillRect(0, 336, MGK.W, 7); for (let i = 0; i < MGK.W; i += 46) x.fillRect(i, 336, 5, 40);
      x.fillStyle = '#2f6e2a'; x.fillRect(0, 885, MGK.W, 15);
      this.raceBg = c;
    }
    g.drawImage(this.raceBg, 0, 0);
  },
  // showcase card for one racer, like a character select screen, then everyone together
  racePresDraw(g, m, t) {
    const R = RACERS(), n = R.length, W = MGK.W, H = MGK.H, manual = m.presI != null && m.presI !== '';
    // by hand: the chosen racer (or everyone) stays on screen until the host picks another or hides it
    const i = manual ? (m.presI === 'all' ? n : Math.min(n - 1, +m.presI)) : Math.floor(t / RACE_PRES_EACH);
    g.save();
    if (i < n) {
      const r = R[i], inf = racePresInfo(m, i), lt = manual ? t : t - i * RACE_PRES_EACH, ease = k => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);
      const inK = ease(lt / 450), outK = !manual && lt > RACE_PRES_EACH - 350 ? ease((lt - RACE_PRES_EACH + 350) / 350) : 0;
      // background: diagonal stripes in the racer's color
      g.fillStyle = '#140d20'; g.fillRect(0, 0, W, H);
      g.save(); g.globalAlpha = 0.9; g.fillStyle = r.col; g.beginPath(); g.moveTo(0, 0); g.lineTo(W * 0.55, 0); g.lineTo(W * 0.38, H); g.lineTo(0, H); g.closePath(); g.fill();
      g.globalAlpha = 0.18; g.fillStyle = '#fff'; for (let k = -4; k < 30; k++) { g.beginPath(); g.moveTo(k * 70 + (lt / 20) % 70, 0); g.lineTo(k * 70 + 30 + (lt / 20) % 70, 0); g.lineTo(k * 70 - 220 + (lt / 20) % 70, H); g.lineTo(k * 70 - 250 + (lt / 20) % 70, H); g.fill(); } g.restore();
      // the racer, big, sliding in
      const px = 360 - (1 - inK) * 500 - outK * 600, bob = Math.sin(lt / 260) * 10;
      g.save(); g.globalAlpha = 1 - outK; drawRacer(g, r, px, 470 + bob, 470); g.restore();
      // card on the right
      const cx = 760 + (1 - inK) * 700 + outK * 900; g.save(); g.globalAlpha = 1 - outK;
      g.fillStyle = 'rgba(255,255,255,.96)'; g.beginPath(); g.roundRect ? g.roundRect(cx, 150, 780, 520, 24) : g.rect(cx, 150, 780, 520); g.fill();
      g.fillStyle = r.col; g.fillRect(cx, 150, 780, 14);
      g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = '#d6271c'; g.font = `800 30px ${FB()}`; g.fillText(`[${inf.ep}]`, cx + 40, 225);
      g.fillStyle = '#140d20'; g.font = `900 64px ${FD()}`; g.fillText(r.name, cx + 40, 300, 700);
      g.font = `700 22px ${FB()}`; g.fillStyle = '#6a6478'; g.fillText(`Corredor ${i + 1} de ${n}`, cx + 40, 335);
      RACE_STATS.forEach((st, k) => { const sx = cx + 40 + k * 146; g.fillStyle = '#4caf50'; g.fillRect(sx, 365, 136, 34); g.fillStyle = '#fff'; g.font = `800 20px ${FB()}`; g.textAlign = 'center'; g.fillText(st, sx + 68, 389); g.fillStyle = '#f1f3f5'; g.fillRect(sx, 399, 136, 66); const gr = inf.stats[k]; g.fillStyle = { S: '#e0a100', A: '#ff7a00', B: '#ff4f8b', C: '#2fb84f', D: '#3b8eea', E: '#8a6bd8', F: '#7a8a99', G: '#9aa5b1' }[gr]; g.font = `900 50px ${FD()}`; g.fillText(gr, sx + 68, 452); });
      // the silly line in a speech bubble
      g.textAlign = 'left'; g.fillStyle = '#fff6d6'; g.beginPath(); g.roundRect ? g.roundRect(cx + 30, 490, 720, 150, 18) : g.rect(cx + 30, 490, 720, 150); g.fill(); g.strokeStyle = '#e8c96a'; g.lineWidth = 3; g.stroke();
      g.fillStyle = '#2a2236'; g.font = `700 30px ${FB()}`; const words = inf.line.replace('{n}', r.name).split(' '); let line = '', ly = 540;
      for (const w of words) { if (g.measureText(line + w).width > 670) { g.fillText(line, cx + 55, ly); line = ''; ly += 40; } line += w + ' '; } g.fillText(line, cx + 55, ly);
      g.restore();
      // thumbnails strip
      const tw = Math.min(110, (W - 200) / n); for (let k = 0; k < n; k++) { const tx = W / 2 - n * tw / 2 + k * tw + tw / 2; g.save(); g.globalAlpha = k === i ? 1 : 0.45; g.fillStyle = k === i ? R[k].col : 'rgba(255,255,255,.15)'; g.beginPath(); g.arc(tx, 790, tw * 0.42, 0, Math.PI * 2); g.fill(); drawRacer(g, R[k], tx, 806, tw * 0.7); g.restore(); }
    } else {
      // everyone together, then the overlay fades into the track
      const lt = manual ? t : t - n * RACE_PRES_EACH, fade = !manual && lt > RACE_PRES_END - 600 ? (lt - RACE_PRES_END + 600) / 600 : 0;
      g.globalAlpha = 1 - fade; g.fillStyle = '#140d20'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#ffdf6b'; g.font = `900 70px ${FD()}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('¡Hagan sus apuestas!', W / 2, 140);
      const cols = Math.min(n, 4), rows = Math.ceil(n / cols), cw = 330, ch = rows > 1 ? 280 : 420;
      R.forEach((r, k) => { const col = k % cols, row = Math.floor(k / cols), inRow = Math.min(cols, n - row * cols), x = W / 2 - inRow * cw / 2 + col * cw + cw / 2, y = 330 + row * ch + (rows > 1 ? 0 : 60), pop = Math.min(1, Math.max(0, (lt - k * 120) / 300));
        g.save(); g.translate(x, y); g.scale(pop, pop); g.fillStyle = r.col; g.globalAlpha *= 0.25; g.beginPath(); g.arc(0, 0, ch * 0.36, 0, Math.PI * 2); g.fill(); g.globalAlpha = (1 - fade); drawRacer(g, r, 0, 10, ch * 0.62);
        g.fillStyle = '#fff'; g.font = `800 28px ${FB()}`; g.lineWidth = 5; g.strokeStyle = '#000'; g.strokeText(`${k + 1}. ${r.name}`, 0, ch * 0.42, cw - 20); g.fillText(`${k + 1}. ${r.name}`, 0, ch * 0.42, cw - 20); g.restore(); });
    }
    g.restore();
  },
  betPot() { let n = 0; for (const b of Object.values(S.mgbet || {})) if (b) n += (b.a || 0) + (b.boost || 0); return n; },
  hud_race(st, ph, tnow) {
    const m = st.m, T = this.Tof(m), pot = this.betPot();
    const rnd = m.rounds > 1 ? `<span class="race-round">Carrera ${m.round} de ${m.rounds}</span>` : '';
    if (ph === 'intro') {
      if (racePresenting(m) >= 0) return '';
      return `<div class="race-hud"><div class="kj-title" style="font-size:58px">${esc(raceTitle(m))}</div>${rnd}<div class="race-hud-row"><span class="kj-timer" style="font-size:46px">${m.hold && tnow - m.t0 >= T.intro ? 'En sus marcas...' : this.secs(m.t0 + T.intro - tnow)}</span><span class="kj-sub" style="margin:0">Pozo: ${pot}. Apuesta en tu teléfono, cada uno tiene un talento secreto.</span></div></div>`;
    }
    if (ph === 'main') return `<div class="race-hud">${rnd}<div class="kj-sub" style="margin-top:0">Pozo ${pot}. Paga 2 monedas en tu teléfono para darle impulso a tu favorito.</div></div>`;
    const r = m.res; if (!r) return '<div class="kj-title">...</div>';
    if (r.cancel) return '<div class="kj-title">Carrera cancelada</div>';
    const w = r.order[0], top = Object.entries(r.pay || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
    return `${rnd}<div class="kj-title" style="font-size:72px;color:${RACERS()[w].col}">Ganó ${RACERS()[w].name}</div>
      <div class="kj-res"><div><div class="kicker" style="font-size:18px">Los talentos secretos</div>${r.traits.map((t, i) => `<div class="gen-row"><span class="race-chip" style="border-color:${RACERS()[i].col}">${esc(RACERS()[i].name)}</span> ${RACE_TRAIT_TXT[t]}</div>`).join('')}</div>
      <div><div class="kicker" style="font-size:18px">Pozo ${r.pot + r.house}</div>${top.length ? top.map(([u, n]) => `<div class="gen-row">${avatarHTML(u, 36)}<span class="grow">${esc(playerName(u))}</span>${coinHTML(n, 's')}</div>`).join('') : '<div class="gen-row">Nadie le atinó: se repartió entre los que menos tienen</div>'}</div></div>`;
  },

  /* ================= PHONE ================= */
  pv: null,
  phoneSync(m, ph) {
    let box = $('#mgPhone');
    if (!m || ph === 'over' || !S.players[DB.uid]) { if (box) { box.remove(); this.pv = null; document.body.classList.remove('kj-open'); } return; }
    if (!box) { box = document.createElement('div'); box.id = 'mgPhone'; box.className = 'kj-phone'; document.body.appendChild(box); document.body.classList.add('kj-open'); }
    if (!this.pv || this.pv.id !== m.id) this.phoneBuild(box, m);
    this.phoneHud(box, m, ph);
  },
  phoneBuild(box, m) {
    box.innerHTML = `<div class="kjp-head"><div class="kjp-title">${MG_NAMES[m.kind]}</div><div class="kjp-info"></div></div>
      <div class="kjp-arena"><canvas width="800" height="450"></canvas></div><div class="kjp-ctl"></div>`;
    const cv = $('canvas', box);
    const P = this.pv = { id: m.id, cv, ctx: cv.getContext('2d'), lastSend: 0, ctlKey: '', raf: 0, boosts: RACERS().map(() => 0), mash: 0, tapAt: 0, cd: 0 };
    const toArena = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * MGK.W, (e.clientY - r.top) / r.height * MGK.H]; };
    let down = false;
    const send = (e, force) => {
      const mm = this.meta(), ph = this.phase(mm), [x, y] = toArena(e), now = performance.now(), me = DB.uid;
      if (!force && now - P.lastSend < 110) return; P.lastSend = now;
      const cur = (S.mgin && S.mgin[me]) || {};
      if (mm.kind === 'pinata') {
        if (me === mm.u) { if (ph === 'main' || ph === 'intro') DB.set('mgin/' + me, { ...cur, x: Math.round(x), t: DB.now() }); return; }
        if (ph === 'main') { if (now < P.cd) return; P.cd = now + 1200; }
        if (ph === 'main' || ph === 'collect') { P.tap = { x, y, at: now }; DB.set('mgin/' + me, { hx: Math.round(x), hy: Math.round(y), ht: DB.now() }); }
      }
      if (mm.kind === 'raid' && (ph === 'main' || ph === 'collect')) { P.target = [x, y]; DB.set('mgin/' + me, { ...cur, x: Math.round(x), y: Math.round(y), t: DB.now() }); }
    };
    cv.onpointerdown = e => { e.preventDefault(); down = true; cv.setPointerCapture(e.pointerId); send(e, true); };
    cv.onpointermove = e => { const mm = this.meta(); if (down && mm && (mm.kind === 'raid' || mm.u === DB.uid)) send(e); };
    cv.onpointerup = cv.onpointercancel = () => { down = false; };
    box.onpointerdown = e => {
      const b = e.target.closest('button'); if (!b) return;
      const mm = this.meta(), ph = this.phase(mm), me = DB.uid, cur = (S.mgin && S.mgin[me]) || {};
      if (b.dataset.atk && ph === 'main') { e.preventDefault(); const now = performance.now(); if (now < P.cd) return; P.cd = now + 700; DB.set('mgin/' + me, { ...cur, atk: DB.now() }); this.press(b); }
      if (b.dataset.mash && ph === 'mash') { e.preventDefault(); P.mash++; this.press(b); clearTimeout(P.mt); P.mt = setTimeout(() => DB.set('mgmash/' + me, { n: this.pv.mash }), 150); }
      if (b.dataset.boost != null && ph === 'main') { e.preventDefault(); this.buyBoost(+b.dataset.boost, b); }
    };
    box.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.bet != null) this.placeBet(+b.dataset.bet); };
    const loop = () => { if (!this.pv || !document.body.contains(cv)) return; try { this.phoneDraw(); } catch (er) { console.error(er); } this.pv.raf = requestAnimationFrame(loop); };
    P.raf = requestAnimationFrame(loop);
  },
  press(b) { b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); },
  async buyBoost(i, btn) {
    const P = this.pv, now = performance.now(); if (now < (P.bcd || 0)) return; P.bcd = now + 350;
    if (coinsOf(DB.uid) < 2) return toast('No te quedan monedas para impulsos');
    P.boosts[i]++; this.press(btn);
    const me = DB.uid, bet = (S.mgbet && S.mgbet[me]) || {};
    await DB.update('', { ['ledger/' + newId()]: { u: me, amt: -2, why: 'Carrera: impulso a ' + RACERS()[i].name, t: DB.now() }, ['mgin/' + me]: { b: P.boosts.slice() }, ['mgbet/' + me]: { c: bet.c != null ? bet.c : -1, a: bet.a || 0, boost: (bet.boost || 0) + 2, lid: bet.lid || null } });
  },
  async placeBet(i) {
    const m = this.meta(); if (!m || this.phase(m) !== 'intro') return;
    const amt = Math.floor(+($('#mgBetAmt') || {}).value || 0), me = DB.uid, prev = (S.mgbet && S.mgbet[me]) || null;
    const have = coinsOf(me) + (prev && prev.a ? prev.a : 0);
    if (amt < 5) return toast('La apuesta mínima es 5'); if (amt > have) return toast(`No te alcanza: tienes ${have}`);
    const lid = newId(), o = { ['ledger/' + lid]: { u: me, amt: -amt, why: 'Carrera: apuesta a ' + RACERS()[i].name, t: DB.now() }, ['mgbet/' + me]: { c: i, a: amt, lid, boost: (prev && prev.boost) || 0 } };
    if (prev && prev.lid) o['ledger/' + prev.lid] = null;
    await DB.update('', o); toast(`Apostaste ${amt} a ${RACERS()[i].name}`);
  },
  phoneHud(box, m, ph) {
    const P = this.pv; if (!P) return;
    const T = this.Tof(m), now = DB.now(), me = DB.uid, st = (S.mgstat && S.mgstat[me]) || {};
    let info = '', ctl = '';
    if (m.kind === 'pinata') {
      const isP = me === m.u;
      info = ph === 'intro' ? 'Prepárate' : ph === 'main' ? `Quedan ${this.secs(m.t0 + T.intro + T.main - now)} s` : ph === 'collect' ? `Recoge: ${this.secs(m.endAt + T.collect - now)} s` : 'Resultado';
      if (ph === 'intro' || ph === 'main') ctl = isP ? `<div class="kjp-big">Eres la piñata</div><div class="muted">Arrastra de lado a lado en la arena para esquivar los palazos. Si aguantas el minuto te quedas con la mitad de lo que no se rompió.</div>` : `<div class="kjp-big">Toca la piñata para pegarle</div><div class="muted">Un golpe cada 1.2 segundos. Si fallas, le das al aire.</div><div class="kjp-big">Golpes: ${st.hits || 0}</div>`;
      if (ph === 'collect') ctl = isP ? '<div class="kjp-big">Mira cómo se reparten tus monedas</div>' : `<div class="kjp-big">Recogiste ${coinHTML(st.got || 0, 's')}</div><div class="muted">Toca las monedas del suelo. Mientras menos tengas, más grande tu alcance.</div>`;
    }
    if (m.kind === 'raid') {
      info = ph === 'intro' ? 'Prepárate' : ph === 'main' ? `Quedan ${this.secs(m.t0 + T.intro + T.main - now)} s` : ph === 'count' || ph === 'mash' ? 'Golpe final' : ph === 'collect' ? 'Recoge monedas' : 'Resultado';
      if (ph === 'intro') ctl = '<div class="kjp-big">Todos contra el Kaiju</div><div class="muted">Arrastra en la arena para moverte. Acércate y toca Atacar. Si aparece un círculo rojo, sal corriendo: viene un pisotón.</div>';
      if (ph === 'main') ctl = `<button class="btn red big kjp-dash" data-atk="1">Atacar</button><div class="muted">Daño hecho: ${st.dmg || 0}. Camina sobre las monedas para recogerlas (${st.got || 0}).</div>`;
      if (ph === 'count') ctl = `<div class="kjp-count">${this.secs(m.t0 + T.intro + T.main + T.count - now) || '¡YA!'}</div><div class="muted">Machaca el botón: cada toque es un golpe</div>`;
      if (ph === 'mash') ctl = 'MASH';
      if (ph === 'collect') ctl = `<div class="kjp-big">${m.win ? '¡Ganamos!' : 'Sobrevivió'}</div><div class="muted">Camina sobre las monedas antes de que se acabe el tiempo</div>`;
    }
    if (m.kind === 'race') {
      const bet = (S.mgbet && S.mgbet[me]) || null;
      info = ph === 'intro' ? (m.hold && now - m.t0 >= T.intro ? 'Apuestas abiertas hasta la salida' : `Apuestas: ${this.secs(m.t0 + T.intro - now)} s`) : ph === 'main' ? '¡Corren!' : 'Resultado';
      if (ph === 'intro') ctl = `<div class="kjp-big">Elige tu favorito${m.rounds > 1 ? ` (carrera ${m.round} de ${m.rounds})` : ''}</div><div class="muted">Todos tienen un talento secreto distinto en cada carrera. Nadie sabe cuál es cuál.</div>
        <div class="row" style="gap:8px;justify-content:center;margin:6px 0"><span>Monto</span><input type="number" id="mgBetAmt" min="5" step="5" value="${bet && bet.a ? bet.a : 10}" style="width:90px"></div>
        <div class="mg-chicks">${RACERS().map((c, i) => `<button data-bet="${i}" style="--cc:${c.col}" class="${bet && bet.c === i ? 'on' : ''}"><b>${i + 1}</b>${c.name}</button>`).join('')}</div>
        ${bet && bet.a ? `<div class="status-ok">Apostaste ${bet.a} a ${RACERS()[bet.c].name}</div>` : ''}`;
      if (ph === 'main') ctl = 'BOOST';
    }
    if (ph === 'res') {
      const r = m.res;
      if (!r) ctl = '<div class="kjp-big">...</div>';
      else if (r.cancel) ctl = '<div class="kjp-big">Cancelado</div><div class="muted">Se devolvió lo que correspondía.</div>';
      else {
        const mine = ((r.pueblo && r.pueblo[me]) || 0) + ((r.bonus && r.bonus[me]) || 0) + ((r.pay && r.pay[me]) || 0);
        const head = m.kind === 'race' ? `Ganó ${RACERS()[r.order[0]].name}` : m.kind === 'raid' ? (r.win ? 'Victoria del pueblo' : 'Ganó el Kaiju') : (r.broken ? 'Reventó la piñata' : 'La piñata aguantó');
        ctl = `<div class="kjp-big">${head}</div>${mine ? `<div class="status-ok">Te tocaron ${mine} monedas</div>` : ''}${st.got ? `<div class="muted">Recogiste ${st.got} durante el juego</div>` : ''}`;
      }
    }
    const ie = $('.kjp-info', box); if (ie.textContent !== info) ie.textContent = info;
    const key = JSON.stringify([ph, ctl === 'MASH' || ctl === 'BOOST' ? ctl : ctl]);
    if (P.ctlKey !== key) {
      const keepAmt = $('#mgBetAmt', box) && $('#mgBetAmt', box).value;
      P.ctlKey = key;
      $('.kjp-ctl', box).innerHTML = ctl === 'MASH' ? '<div class="kjp-mash one"><button data-mash="1"><span>💥</span>Golpe final</button></div><div class="muted kjp-mine"></div>'
        : ctl === 'BOOST' ? `<div class="mg-chicks boost">${RACERS().map((c, i) => `<button data-boost="${i}" style="--cc:${c.col}"><b>${i + 1}</b>${c.name}<small>impulso: 2</small></button>`).join('')}</div><div class="muted kjp-mine"></div>` : ctl;
      if (keepAmt && $('#mgBetAmt', box)) $('#mgBetAmt', box).value = keepAmt;
    }
    const mine = $('.kjp-mine', box);
    if (mine && ctl === 'MASH') mine.textContent = `Tus golpes: ${P.mash}`;
    if (mine && ctl === 'BOOST') mine.textContent = `Te quedan ${coinsOf(me)} monedas. Pozo: ${this.betPot()}`;
  },
  phoneDraw() {
    const P = this.pv, g = P.ctx, m = this.meta(); if (!m) return;
    const sx = 800 / MGK.W, ph = this.phase(m), q = S.mgpos || {};
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 800, 450); g.scale(sx, sx);
    const sp = RainFx.sprite('coin');
    const coins = () => { for (const v of Object.values(S.mgcoins || {})) { g.save(); g.translate(v[0], v[1]); g.scale(1.6, 0.8); g.drawImage(sp, -20, -20); g.restore(); } for (const c of q.fly || []) { g.save(); g.translate(c[0], c[1]); g.scale(1.3, 1.3); g.drawImage(sp, -20, -20); g.restore(); } };
    if (m.kind === 'pinata') {
      g.fillStyle = '#1a1030'; g.fillRect(0, 0, MGK.W, 560); g.fillStyle = '#3c2a1e'; g.fillRect(0, 560, MGK.W, 340);
      P.px = P.px == null ? (q.x || 800) : P.px + ((q.x || 800) - P.px) * 0.3;
      if (!q.d) { if (!P.spr) P.spr = this.pinataSprite(m.u); g.strokeStyle = '#d9c7a0'; g.lineWidth = 8; g.beginPath(); g.moveTo(P.px, 0); g.lineTo(P.px, 180); g.stroke(); g.save(); g.translate(P.px, 330); g.rotate(q.a || 0); g.drawImage(P.spr, -190, -190); this.avatarDisc(g, m.u, 0, 0, 82); g.restore(); }
      coins();
      if (P.tap && performance.now() - P.tap.at < 350) { g.strokeStyle = '#ffdf6b'; g.lineWidth = 8; g.beginPath(); g.arc(P.tap.x, P.tap.y, ph === 'collect' ? 75 * (1 + 0.9 * this.povertyOf(DB.uid, Object.keys(m.tax || {}))) : 60, 0, Math.PI * 2); g.stroke(); }
      if (ph === 'main' && DB.uid !== m.u && performance.now() < P.cd) { g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, 0, MGK.W, MGK.H); g.fillStyle = '#fff'; g.font = `900 90px ${FD()}`; g.textAlign = 'center'; g.fillText('recargando...', 800, 470); }
    }
    if (m.kind === 'raid') {
      g.fillStyle = '#1a1030'; g.fillRect(0, 0, MGK.W, 380); g.fillStyle = '#3c2a1e'; g.fillRect(0, 380, MGK.W, 520);
      coins();
      const items = [];
      for (const [u, p] of Object.entries(q.ps || {})) items.push({ y: p[1], d: () => this.avatarDisc(g, u, p[0], p[1] - 30, u === DB.uid ? 44 : 30, { grey: p[2], ring: u === DB.uid ? '#ffdf6b' : null, label: u === DB.uid ? 'VOS' : '' }) });
      if (q.b) items.push({ y: q.b[1], d: () => { const sz = 520, spr = Kaiju.sprite(m.e, 200, m.e === CHICKEN && q.b[4] < m.hp / 2); g.save(); g.translate(q.b[0], q.b[1]); if (q.b[5]) { g.strokeStyle = '#ff5a36'; g.lineWidth = 10; g.setLineDash([24, 14]); g.beginPath(); g.ellipse(0, 0, 300, 115, 0, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); } g.translate(0, -sz * 0.42); g.scale(-q.b[2], 1); g.drawImage(spr, -sz / 2, -sz / 2, sz, sz); g.restore(); } });
      if (q.head) items.push({ y: q.head[1], d: () => Kaiju.drawHeadAt(g, q.head[0], q.head[1], q.head[2], q.head[3]) });
      items.sort((a, c) => a.y - c.y).forEach(it => it.d());
      if (P.target && ph === 'main') { g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.arc(P.target[0], P.target[1], 26, 0, Math.PI * 2); g.stroke(); }
      if (q.b) { g.fillStyle = '#0009'; g.fillRect(400, 20, 800, 40); g.fillStyle = '#ff5a36'; g.fillRect(404, 24, 792 * Math.max(0, q.b[4] / m.hp), 32); }
    }
    if (m.kind === 'race') {
      g.fillStyle = '#284a22'; g.fillRect(0, 0, MGK.W, MGK.H);
      const bet = (S.mgbet && S.mgbet[DB.uid]) || {};
      RACERS().forEach((c, i) => {
        const N = RACERS().length, lh = Math.min(165, 840 / N), y = 30 + lh * (i + 0.5), x = q.ch && q.ch[i] ? q.ch[i][0] : 150;
        g.fillStyle = i % 2 ? '#3a6a32' : '#335e2c'; g.fillRect(0, y - lh / 2, MGK.W, lh);
        if (bet.c === i) { g.strokeStyle = '#ffdf6b'; g.lineWidth = 10; g.strokeRect(5, y - lh / 2 + 5, MGK.W - 10, lh - 10); }
        g.fillStyle = '#fff'; g.fillRect(1450, y - lh / 2, 20, lh);
        drawRacer(g, c, x, y + 10 - (q.ch && q.ch[i] ? q.ch[i][1] * 60 : 0), Math.min(150, lh * 0.95));
        g.fillStyle = c.col; g.beginPath(); g.arc(x - 10, y + 40, 26, 0, Math.PI * 2); g.fill(); g.fillStyle = '#140d20'; g.font = `900 30px ${FD()}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), x - 10, y + 42); g.textBaseline = 'alphabetic';
      });
    }
  },

  /* ================= HOST (raid boss controls) ================= */
  hv: null,
  hostSync(m, ph) {
    let box = $('#mgHost');
    const want = m && m.kind === 'raid' && ['intro', 'main'].includes(ph);
    if (!want) { if (box) { box.remove(); this.hv = null; } return; }
    if (!box) {
      box = document.createElement('div'); box.id = 'mgHost'; document.body.appendChild(box);
      box.innerHTML = `<div class="kjp-head"><div class="kjp-title">Eres el Kaiju</div><div class="kjp-info">Arrastra para moverte. Pisa, ruge y embiste.</div></div>
        <div class="kjp-arena"><canvas width="800" height="450"></canvas></div>
        <div class="mg-abil"><button class="btn red" data-ab="stomp">Pisotón</button><button class="btn" data-ab="roar">Rugido</button><button class="btn gold" data-ab="dash">Embestida</button></div>
        <div class="row" style="gap:8px"><button class="btn small grow" data-hx="skip">Saltar al golpe final</button><button class="btn small grow" data-hx="cancel">Cancelar la raid</button><button class="btn small grow" data-hx="min">Minimizar</button></div>`;
      const cv = $('canvas', box); this.hv = { cv, ctx: cv.getContext('2d'), last: 0 };
      const toArena = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * MGK.W, (e.clientY - r.top) / r.height * MGK.H]; };
      let down = false;
      const send = (e, f) => { const now = performance.now(); if (!f && now - this.hv.last < 100) return; this.hv.last = now; const [x, y] = toArena(e); const cur = (S.mgin && S.mgin.host) || {}; this.hv.target = [x, y]; DB.set('mgin/host', { ...cur, x: Math.round(x), y: Math.round(y), t: DB.now() }); };
      cv.onpointerdown = e => { e.preventDefault(); down = true; cv.setPointerCapture(e.pointerId); send(e, true); };
      cv.onpointermove = e => { if (down) send(e); };
      cv.onpointerup = cv.onpointercancel = () => { down = false; };
      box.onclick = e => {
        const x = e.target.closest('[data-hx]');
        if (x) { if (x.dataset.hx === 'skip') this.skipToEnd(); if (x.dataset.hx === 'cancel' && confirm('¿Cancelar la raid?')) this.cancel(); if (x.dataset.hx === 'min') box.classList.toggle('min'); return; }
        const b = e.target.closest('[data-ab]'); if (!b) return; const cur = (S.mgin && S.mgin.host) || {}; DB.set('mgin/host', { ...cur, [b.dataset.ab]: DB.now() });
      };
      const loop = () => { if (!this.hv || !document.body.contains(cv)) return; try { this.hostDraw(); } catch (er) { console.error(er); } requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    const cd = (S.mgpos && S.mgpos.cd) || {};
    $$('[data-ab]', box).forEach(b => { const left = cd[b.dataset.ab] || 0; b.disabled = left > 0; b.dataset.cd = left > 0 ? Math.ceil(left / 1000) + ' s' : ''; });
  },
  hostDraw() {
    const H = this.hv, g = H.ctx, m = this.meta(), q = S.mgpos || {}; if (!m) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 800, 450); g.scale(0.5, 0.5);
    g.fillStyle = '#1a1030'; g.fillRect(0, 0, MGK.W, 380); g.fillStyle = '#3c2a1e'; g.fillRect(0, 380, MGK.W, 520);
    for (const [u, p] of Object.entries(q.ps || {})) this.avatarDisc(g, u, p[0], p[1] - 30, 30, { grey: p[2] });
    if (q.b) { const sz = 480, spr = Kaiju.sprite(m.e, 200, m.e === CHICKEN && q.b[4] < m.hp / 2); g.save(); g.translate(q.b[0], q.b[1]); g.translate(0, -sz * 0.42); g.scale(-q.b[2], 1); g.drawImage(spr, -sz / 2, -sz / 2, sz, sz); g.restore(); }
    if (H.target) { g.strokeStyle = '#ff5a36'; g.lineWidth = 8; g.beginPath(); g.arc(H.target[0], H.target[1], 30, 0, Math.PI * 2); g.stroke(); }
  }
};
// timers keep ticking on phones and the host even when no data changes
setInterval(() => { try { if (typeof ready !== 'undefined' && ready && MG.meta()) MG.sync(); } catch (e) { console.error(e); } }, 400);

/* Race music: a chiptune galop (Offenbach's can-can, public domain) synthesized live, or an audio file the host uploads.
   In slow motion the synth slows its tempo and the file slows down with its pitch, like a movie. */
const RaceMusic = {
  on: false, rate: 1, audio: null, timer: 0, next: 0, step: 0,
  NOTE: n => 440 * Math.pow(2, (n - 69) / 12),
  // melody in eighth notes (MIDI numbers, 0 = hold), with a bass note every quarter
  MEL: [72, 0, 0, 0, 74, 77, 76, 74, 79, 0, 79, 0, 79, 81, 76, 77, 74, 0, 74, 0, 74, 77, 76, 74, 72, 84, 83, 81, 79, 77, 76, 74,
        72, 0, 0, 0, 74, 77, 76, 74, 79, 0, 79, 0, 79, 81, 76, 77, 74, 0, 74, 0, 74, 77, 76, 74, 72, 79, 74, 76, 72, 0, 0, 0],
  BASS: [48, 55, 48, 55, 48, 55, 53, 55, 43, 50, 43, 50, 48, 55, 43, 50, 48, 55, 48, 55, 48, 55, 53, 55, 43, 50, 43, 50, 48, 43, 48, 0],
  cfg() { return (S.config && S.config.race) || {}; },
  update(play, rate = 1) {
    const c = this.cfg(), mode = c.music || 'cancan';
    if (!play || mode === 'none' || !SFX.on) { if (this.on) this.stop(); return; }
    this.rate = rate;
    if (!this.on) this.start(mode, c);
    if (this.audio) { this.audio.playbackRate = rate; }
  },
  start(mode, c) {
    this.on = true;
    if (mode === 'custom' && c.musicRef) {
      const u = imgURL(c.musicRef); if (!u) { this.on = false; return; }
      this.audio = new Audio(u); this.audio.loop = true; this.audio.volume = 0.7; try { this.audio.preservesPitch = false; } catch {}
      this.audio.play().catch(() => {}); return;
    }
    const ctx = SFX.ctx; if (!ctx) { this.on = false; return; }
    this.out = ctx.createGain(); this.out.gain.value = 0.22; this.out.connect(ctx.destination);
    this.next = ctx.currentTime + 0.05; this.step = 0;
    this.timer = setInterval(() => this.schedule(), 40);
  },
  schedule() {
    const ctx = SFX.ctx; if (!ctx || !this.on) return;
    const eighth = 0.105 / this.rate;
    while (this.next < ctx.currentTime + 0.15) {
      const i = this.step % this.MEL.length, n = this.MEL[i];
      if (n) { let len = 1; while (len < 4 && this.MEL[(i + len) % this.MEL.length] === 0) len++; this.tone('square', this.NOTE(n), this.next, eighth * len * 0.9, 0.5); }
      if (i % 2 === 0) { const b = this.BASS[(i / 2) % this.BASS.length]; if (b) this.tone('triangle', this.NOTE(b), this.next, eighth * 0.9, 0.9); }
      else this.hat(this.next);
      this.next += eighth; this.step++;
    }
  },
  tone(type, f, t, d, v) { const ctx = SFX.ctx, o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(this.out); o.start(t); o.stop(t + d + 0.02); },
  hat(t) { const ctx = SFX.ctx, len = Math.floor(ctx.sampleRate * 0.03), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len); const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'highpass'; f.frequency.value = 7000; g.gain.value = 0.25; s.buffer = b; s.connect(f).connect(g).connect(this.out); s.start(t); },
  stop() {
    this.on = false; clearInterval(this.timer); this.timer = 0;
    if (this.audio) { const a = this.audio, v0 = a.volume; this.audio = null; let k = 0; const iv = setInterval(() => { k++; a.volume = Math.max(0, v0 * (1 - k / 15)); if (k >= 15) { clearInterval(iv); a.pause(); } }, 60); }
    if (this.out) { try { this.out.gain.setTargetAtTime(0.0001, SFX.ctx.currentTime, 0.3); const o = this.out; setTimeout(() => o.disconnect(), 1800); } catch {} this.out = null; }
  }
};

// the race music keeps playing after the finish (results, between races) until the host stops it or a cancel/other game takes over
setInterval(() => {
  if (VIEW !== 'stage') return;
  const m = S.mg, kj = typeof Kaiju !== 'undefined' && Kaiju.meta();
  RaceMusic.update(!!(m && m.id && m.kind === 'race' && m.music && !m.cancel && !kj), MG.st && MG.st.m && MG.st.m.id === (m && m.id) && MG.st.slow ? 0.45 : 1);
}, 250);
