/* ---------- Batalla de Kaijus ----------
   The two richest players each drive a giant, slow, clumsy kaiju. Every hit knocks coins out of them (up to 70% of
   what they had), everyone else taps the coins on the ground to collect them, the city in the background gets
   wrecked, and the fight ends with a 10 second button mashing beam clash. The settlement is tuned to spread the
   wealth: the poorest get a bigger pickup radius and most of the leftover coins.

   One stage tab is the authority: it runs the simulation and writes positions, coins and payouts. Everyone else
   (phones, other stage tabs) only renders what the authority publishes. Nodes:
     kaiju   meta: who fights, start time, settlement
     kpos    fighter positions, flashes, beam (authority, ~8 Hz)
     kcoins  coins resting on the ground (authority)
     kctl    fighter controls (each fighter)
     ktap    spectator taps to pick coins (each spectator)
     kmash   button mashing counts in the final clash (everyone)
     kstat   coins collected by each player (authority) */
const KAIJU_EMOJI = ['🐉', '🦕', '🦑', '🦍', '🦖', '🐓'];
const KAIJU_CARS = ['🚗', '🚕', '🚙', '🚌', '🚚', '🚓', '🚑', '🛻', '🏎️', '🚒'];
const CHICKEN = '🐓'; // drawn by hand so it can lose its head (a nod to Headless Chicken)
const KJ = { W: 1600, H: 900, HORIZON: 330, FLOOR: 870, SIZE: 360, REACH: 250, INTRO: 6000, FIGHT: 120000, COUNT: 3500, MASH: 10000, RES: 11000, CAP: 0.7 };
const KAIJU_TAB = Math.random().toString(36).slice(2, 10);
const KAIJU_FONT = "'Noto Color Emoji','Apple Color Emoji','Segoe UI Emoji',sans-serif";

const Kaiju = {
  /* ----- shared helpers ----- */
  meta() { const m = S.kaiju; return m && m.id && !m.over ? m : null; },
  fightLen(m) { return m.fightLen != null ? m.fightLen : KJ.FIGHT; },
  phase(m, now = DB.now()) {
    if (!m) return 'off';
    const t = now - m.t0, f = KJ.INTRO + this.fightLen(m);
    if (m.cancel) return 'res';
    if (t < KJ.INTRO) return 'intro';
    if (t < f) return 'fight';
    if (t < f + KJ.COUNT) return 'count';
    if (t < f + KJ.COUNT + KJ.MASH) return 'mash';
    if (t < f + KJ.COUNT + KJ.MASH + KJ.RES) return 'res';
    return 'over';
  },
  times(m) { const f = m.t0 + KJ.INTRO + this.fightLen(m); return { fightEnd: f, mashStart: f + KJ.COUNT, mashEnd: f + KJ.COUNT + KJ.MASH, resEnd: f + KJ.COUNT + KJ.MASH + KJ.RES }; },
  side(m, uid) { return m && m.a && m.a.u === uid ? 'a' : m && m.b && m.b.u === uid ? 'b' : null; },
  mashTotals() { let a = 0, b = 0; for (const v of Object.values(S.kmash || {})) { if (v) { a += v.a || 0; b += v.b || 0; } } return { a, b }; },
  // the poorer you are, the bigger your pickup radius (0 = richest spectator, 1 = poorest)
  poverty(uid) {
    const m = this.meta(), bal = coinBalances();
    const list = Object.keys(S.players || {}).filter(u => !this.side(m, u)).sort((x, y) => (bal[x] || 0) - (bal[y] || 0));
    if (list.length < 2) return 1;
    const i = list.indexOf(uid); return i < 0 ? 0 : 1 - i / (list.length - 1);
  },
  // the goal is frozen with the first contribution, otherwise it would drop as contributors get poorer
  goal() {
    const pot = S.kaijuPot; if (pot && pot.sum > 0 && pot.goal) return pot.goal;
    return this.liveGoal();
  },
  liveGoal() {
    const v = Object.keys(S.players || {}).map(u => coinsOf(u)).sort((a, b) => b - a);
    return Math.max(60, v[Math.min(3, v.length - 1)] || 0);
  },
  canStart() {
    const bal = coinBalances(), top = Object.keys(S.players || {}).filter(u => (bal[u] || 0) > 0).sort((a, b) => (bal[b] || 0) - (bal[a] || 0));
    return Object.keys(S.players || {}).length >= 3 && top.length >= 2 ? top : null;
  },
  async start(by) {
    if (typeof MG !== 'undefined' && MG.meta()) { toast('Hay un minijuego en curso'); return false; }
    const top = this.canStart(); if (!top) { toast('Hacen falta al menos 3 personas y 2 con monedas'); return false; }
    const bal = coinBalances(), pool = KAIJU_EMOJI.slice().sort(() => Math.random() - 0.5);
    if (Math.random() < 0.45 && pool.indexOf(CHICKEN) > 1) { const i = pool.indexOf(CHICKEN); pool[i] = pool[0]; pool[0] = CHICKEN; if (Math.random() < 0.5) [pool[0], pool[1]] = [pool[1], pool[0]]; }
    const ca = Math.floor((bal[top[0]] || 0) * KJ.CAP), cb = Math.floor((bal[top[1]] || 0) * KJ.CAP);
    const m = { id: newId(), t0: DB.now(), by: by || '', a: { u: top[0], e: pool[0] }, b: { u: top[1], e: pool[1] }, cap: { a: ca, b: cb }, denom: Math.max(1, Math.ceil((ca + cb) / 500)), seed: Math.floor(Math.random() * 1e6) };
    const r = await DB.txn('kaiju', cur => (cur && cur.id && !cur.over && DB.now() - cur.t0 < 10 * 60 * 1000) ? undefined : m);
    if (!r || !r.committed) { toast('Ya hay una batalla en curso'); return false; }
    await DB.update('', { kpos: null, kcoins: null, kctl: null, ktap: null, kmash: null, kstat: null });
    announce(`Batalla de Kaijus: ${playerName(top[0])} contra ${playerName(top[1])}`);
    return true;
  },
  async contribute(n) {
    if (this.meta()) return toast('Ya hay una batalla en curso');
    n = Math.floor(n); const have = coinsOf(DB.uid); if (n > have) n = have; if (n <= 0) return toast('No tenés monedas para aportar');
    const live = this.liveGoal(), me = DB.uid; let fired = false;
    const r = await DB.txn('kaijuPot', cur => {
      cur = cur || { sum: 0, by: {} }; const by = { ...(cur.by || {}) }; by[me] = (by[me] || 0) + n;
      const goal = cur.sum > 0 && cur.goal ? cur.goal : live, sum = (cur.sum || 0) + n;
      if (sum >= goal) { fired = true; return { sum: 0, by: null, goal: null, fired: DB.now(), last: by, lastGoal: goal }; }
      fired = false; return { sum, by, goal };
    });
    if (!r || !r.committed) return toast('No se pudo aportar, probá otra vez');
    await DB.set('ledger/' + newId(), { u: me, amt: -n, why: 'Colecta: Batalla de Kaijus', t: DB.now() });
    await logItem({ u: me, k: 'kaiju', a: 'pool', amt: n });
    if (fired) await this.start('colecta'); else toast(`Aportaste ${n} a la colecta`);
  },
  shopCard() {
    const pot = S.kaijuPot || {}, goal = this.goal(), sum = pot.sum || 0, pct = Math.min(100, Math.round(sum / goal * 100));
    const mine = (pot.by && pot.by[DB.uid]) || 0, ok = !!this.canStart(), busy = !!this.meta();
    return `<div class="shop-item kaiju-card"><div class="sico" style="background:#ff5a36;font-size:24px">${KAIJU_EMOJI[4]}</div><div class="grow"><b>Colecta: Batalla de Kaijus</b>
      <div class="muted" style="font-size:12.5px">Cuando el pozo se llena, los dos más ricos se agarran a golpes con kaijus gigantes y sueltan monedas para todos. Se puede pagar entre varios.</div>
      <div class="kpot"><i style="width:${pct}%"></i></div><div class="si-meta"><span>${coinHTML(sum, 's')} de ${goal}</span>${mine ? `<span>vos pusiste ${mine}</span>` : ''}</div></div>
      <div class="row" style="flex-basis:100%;gap:6px">${busy ? '<span class="muted">Hay una batalla en curso</span>' : !ok ? '<span class="muted">Hacen falta al menos 3 personas</span>' : [10, 25, 50].map(n => `<button class="btn small gold grow" data-kpot="${n}">Poner ${n}</button>`).join('') + `<button class="btn small grow" data-kpot="${Math.max(0, goal - sum)}">Lo que falta</button>`}</div></div>`;
  },
  // host controls
  async toFinal() { const m = this.meta(); if (!m) return; await DB.update('kaiju', { fightLen: Math.max(0, DB.now() - m.t0 - KJ.INTRO) }); },
  async cancel() { const m = this.meta(); if (!m) return; await DB.update('kaiju', { cancel: true }); },

  /* ----- per view sync, called on every render ----- */
  sync() {
    const m = this.meta(), ph = this.phase(m);
    if (VIEW === 'stage') return this.stageSync(m, ph);
    if (VIEW === 'play') return this.phoneSync(m, ph);
  },

  /* ================= STAGE ================= */
  st: null,
  stageSync(m, ph) {
    const host = $('#kaijuLayer'); if (!host) return;
    if (!m || ph === 'over') { if (this.st) this.stageStop(); return; }
    if (!this.st || this.st.id !== m.id) this.stageStart(m);
  },
  stageStart(m) {
    this.stageStop();
    const host = $('#kaijuLayer'); host.className = 'on'; host.innerHTML = `<canvas width="${KJ.W}" height="${KJ.H}"></canvas><div class="kj-hud"></div>`;
    const cv = host.firstChild;
    const rnd = mulberry(m.seed || 1);
    const buildings = []; let x = -20;
    while (x < KJ.W + 20) { const w = 60 + rnd() * 90, h = 90 + rnd() * 190; buildings.push({ x, w, h, hp: 1, fall: 0, hue: Math.floor(rnd() * 40) + 220, win: Math.floor(rnd() * 1e6) }); x += w + 4 + rnd() * 18; }
    const f = (side, x0) => ({ side, x: x0, y: 640, vx: 0, vy: 0, face: side === 'a' ? -1 : 1, flash: 0, hitCd: 0, dashCd: 0, lastDash: 0, wander: { x: x0, y: 640, t: 0 }, squash: 0, left: m.cap[side] });
    this.st = { id: m.id, m, cv, ctx: cv.getContext('2d'), a: f('a', 380), b: f('b', 1220), coins: [], flying: [], debris: [], cracks: [], buildings, damage: 0, shake: 0,
      pend: { drop: { a: 0, b: 0 }, got: {}, coinsAdd: {}, coinsDel: {} }, stats: {}, cars: [], nextCar: 0, booms: [], boomSeen: {}, lastFlush: 0, lastPos: 0, lastHb: 0, tapsSeen: {}, auth: false, settled: false, raf: 0, last: performance.now(), roar: false, phaseSeen: '' };
    this.claim();
    const loop = () => { if (!this.st) return; try { this.stageFrame(); } catch (e) { console.error(e); } if (this.st) this.st.raf = requestAnimationFrame(loop); };
    this.st.raf = requestAnimationFrame(loop);
  },
  stageStop() {
    if (this.st) cancelAnimationFrame(this.st.raf);
    this.st = null; const host = $('#kaijuLayer'); if (host) { host.className = ''; host.innerHTML = ''; }
    const root = $('#stageRoot'); if (root) { root.style.transform = ''; root.style.filter = ''; }
  },
  async claim() {
    const st = this.st; if (!st) return;
    const r = await DB.txn('kaiju/auth', cur => (!cur || cur.id === KAIJU_TAB || DB.now() - (cur.hb || 0) > 4000) ? { id: KAIJU_TAB, hb: DB.now() } : undefined);
    if (this.st === st) st.auth = !!(r && r.committed);
  },
  stageFrame() {
    const st = this.st, m = this.meta(); if (!m || m.id !== st.id) return this.stageStop();
    st.m = m;
    const now = performance.now(), dt = Math.min(0.05, (now - st.last) / 1000); st.last = now;
    const ph = this.phase(m), tnow = DB.now();
    if (ph !== st.phaseSeen) { this.onPhase(ph, st.phaseSeen); st.phaseSeen = ph; }
    if (now - st.lastHb > 1000) { st.lastHb = now; if (st.auth) DB.set('kaiju/auth', { id: KAIJU_TAB, hb: tnow }); else this.claim(); }
    if (st.auth) this.simulate(dt, ph, tnow); else this.mirrorFromDB();
    this.drawStage(dt, ph, tnow);
  },
  onPhase(ph, prev) {
    if (ph === 'intro') SFX.kaijuRoar && SFX.kaijuRoar();
    if (ph === 'fight') SFX.kaijuRoar && SFX.kaijuRoar(1.3);
    if (ph === 'count') SFX.go();
    if (ph === 'res' && this.st && this.st.auth) this.settle();
  },
  /* ----- authority simulation ----- */
  simulate(dt, ph, tnow) {
    const st = this.st, m = st.m, F = [st.a, st.b];
    const ctl = S.kctl || {};
    if (ph === 'fight' || ph === 'intro') {
      for (const k of F) {
        const other = k === st.a ? st.b : st.a, u = m[k.side].u, c = ctl[u];
        let tx, ty;
        if (ph === 'fight' && c && tnow - (c.t || 0) < 4000) { tx = c.x; ty = c.y; }
        else { if (tnow > k.wander.t) { k.wander = { x: other.x + (Math.random() - 0.5) * 500, y: KJ.HORIZON + 120 + Math.random() * 380, t: tnow + 1500 + Math.random() * 2000 }; } tx = k.wander.x; ty = k.wander.y; }
        if (ph === 'intro') { tx = k.x; ty = k.y; }
        const dx = tx - k.x, dy = ty - k.y, d = Math.hypot(dx, dy);
        if (d > 12) { const acc = 260; k.vx += dx / d * acc * dt; k.vy += dy / d * acc * dt * 0.8; }
        // dash: a short clumsy lunge towards the rival
        if (ph === 'fight' && c && c.dash && c.dash > k.lastDash) { k.lastDash = c.dash; if (tnow > k.dashCd) { k.dashCd = tnow + 2500; const ox = other.x - k.x, oy = other.y - k.y, od = Math.hypot(ox, oy) || 1; k.vx += ox / od * 700; k.vy += oy / od * 350; k.squash = 1; SFX.kaijuDash && SFX.kaijuDash(k.x); } }
        const sp = Math.hypot(k.vx, k.vy), max = tnow < k.dashCd - 2000 ? 760 : 170;
        if (sp > max) { k.vx *= max / sp; k.vy *= max / sp; }
        k.vx *= Math.pow(0.25, dt); k.vy *= Math.pow(0.25, dt);
        k.x += k.vx * dt; k.y += k.vy * dt;
        k.x = Math.max(150, Math.min(KJ.W - 150, k.x)); k.y = Math.max(KJ.HORIZON + 90, Math.min(KJ.FLOOR - 10, k.y));
        k.face = other.x > k.x ? -1 : 1;
        k.flash = Math.max(0, k.flash - dt * 3); k.squash = Math.max(0, k.squash - dt * 2.5);
        // walking near the skyline knocks buildings down
        if (k.y < KJ.HORIZON + 170) for (const bd of st.buildings) if (bd.hp > 0 && k.x + 110 > bd.x && k.x - 110 < bd.x + bd.w) { bd.hp -= dt * 1.4; if (bd.hp <= 0) this.collapse(bd); }
      }
      if (ph === 'fight') this.collide(st.a, st.b, tnow);
      if (ph === 'fight') this.traffic(dt, tnow);
      if (ph === 'fight') for (const k of F) {
        if (m[k.side].e !== CHICKEN) continue;
        if (!k.headless && (k.left <= m.cap[k.side] * 0.5 || tnow - m.t0 - KJ.INTRO > 60000)) this.loseHead(st, k);
        // running around like a headless chicken
        if (k.headless) { k.vx += (Math.random() - 0.5) * 900 * dt; k.vy += (Math.random() - 0.5) * 500 * dt; if (Math.random() < dt * 0.4) SFX.cluck && SFX.cluck(k.x); }
      }
    } else {
      // for the beam clash each kaiju steps back to its own side of the screen
      for (const k of F) {
        const hx = k.side === 'a' ? 330 : KJ.W - 330, hy = 700;
        k.x += (hx - k.x) * Math.min(1, dt * 2.2); k.y += (hy - k.y) * Math.min(1, dt * 2.2);
        k.vx = k.vy = 0; k.face = k.side === 'a' ? -1 : 1; k.flash = Math.max(0, k.flash - dt * 3); k.squash = Math.max(0, k.squash - dt * 2.5);
      }
    }
    this.physics(dt);
    this.processTaps(tnow);
    if (performance.now() - st.lastPos > 120) { st.lastPos = performance.now(); this.publishPos(ph); }
    if (performance.now() - st.lastFlush > 1000) { st.lastFlush = performance.now(); this.flush(); }
  },
  collide(a, b, tnow) {
    const st = this.st;
    const dx = b.x - a.x, dy = (b.y - a.y) * 1.6, d = Math.hypot(dx, dy) || 1;
    if (d > KJ.REACH) return;
    const nx = dx / d, ny = dy / d, over = KJ.REACH - d;
    a.x -= nx * over / 2; b.x += nx * over / 2; a.y -= ny * over / 3.2; b.y += ny * over / 3.2;
    const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny; // > 0 when closing in
    if (rel < 80 || tnow < Math.max(a.hitCd, b.hitCd)) { if (rel > 0) { a.vx -= nx * rel * 0.5; b.vx += nx * rel * 0.5; } return; }
    a.hitCd = b.hitCd = tnow + 450;
    const sa = a.vx * nx + a.vy * ny, sb = -(b.vx * nx + b.vy * ny);
    const att = sa >= sb ? a : b, def = att === a ? b : a;
    const kick = 320 + rel * 0.9;
    a.vx -= nx * kick; a.vy -= ny * kick * 0.4; b.vx += nx * kick; b.vy += ny * kick * 0.4;
    def.flash = 1; att.flash = 0.4; def.squash = 1; st.shake = Math.min(1, st.shake + 0.35 + rel / 1600);
    // each hit takes at most ~6% of what that kaiju can lose, so the coins last the whole fight
    const per = k => Math.max(1, Math.round(st.m.cap[k.side] * 0.06 / (st.m.denom || 1)));
    const force = Math.min(1, rel / 700);
    this.drop(def, Math.max(2, Math.round(per(def) * (0.35 + 0.65 * force)))); this.drop(att, Math.max(1, Math.round(per(att) * 0.2 * (0.35 + 0.65 * force))));
    const hx = (a.x + b.x) / 2, hy = (a.y + b.y) / 2 - 170;
    this.crack(hx, hy, rel); for (let i = 0; i < 6 + force * 10; i++) this.debrisAt(hx, hy, 1);
    st.damage = Math.min(1, st.damage + 0.025 + rel / 12000);
    // the shockwave of every hit shakes the skyline behind them
    for (const bd of st.buildings) if (bd.hp > 0 && Math.abs(bd.x + bd.w / 2 - hx) < 220 + rel / 3) { bd.hp -= 0.3 + force * 0.5; if (bd.hp <= 0) this.collapse(bd); }
    SFX.kaijuHit && SFX.kaijuHit(hx, rel);
  },
  /* little vehicles cross the street; spectators blow them up by tapping, kaijus flatten them */
  traffic(dt, tnow) {
    const st = this.st;
    if (tnow > st.nextCar && st.cars.length < 7) {
      st.nextCar = tnow + 1600 + Math.random() * 2200;
      const dir = Math.random() < 0.5 ? 1 : -1, e = KAIJU_CARS[Math.floor(Math.random() * KAIJU_CARS.length)];
      st.cars.push({ id: newId(), e, dir, x: dir > 0 ? -60 : KJ.W + 60, y: KJ.HORIZON + 110 + Math.random() * (KJ.FLOOR - KJ.HORIZON - 130), v: (e === '🏎️' ? 330 : e === '🚌' || e === '🚚' ? 120 : 170) + Math.random() * 70, flat: 0 });
    }
    for (const c of st.cars) {
      if (c.flat) { c.flat -= dt; continue; }
      c.x += c.dir * c.v * dt;
      for (const k of [st.a, st.b]) if (Math.abs(c.x - k.x) < 120 && Math.abs(c.y - k.y) * 1.5 < 70) { c.flat = 2.5; SFX.kaijuCrumble && SFX.kaijuCrumble(c.x); for (let i = 0; i < 4; i++) this.debrisAt(c.x, c.y - 20, 0.5); }
    }
    st.cars = st.cars.filter(c => (c.flat === 0 || c.flat > 0) && c.x > -120 && c.x < KJ.W + 120 && !(c.flat < 0));
  },
  explodeCar(c, u) {
    const st = this.st, big = c.e === '🚒', R = big ? 330 : 230, tnow = DB.now();
    st.cars = st.cars.filter(x => x !== c);
    const b = { id: newId(), x: c.x, y: c.y, r: R, t: 0.7 }; st.booms.push(b);
    for (let i = 0; i < (big ? 18 : 10); i++) this.debrisAt(c.x, c.y - 20, 0.7);
    st.shake = Math.min(1, st.shake + (big ? 0.5 : 0.3)); SFX.kaijuHit && SFX.kaijuHit(c.x, big ? 900 : 500);
    this.stat(u, 'cars');
    // a blast next to a kaiju hurts it: it drops coins for everyone
    let hit = 0;
    for (const k of [st.a, st.b]) if (Math.hypot(k.x - c.x, (k.y - c.y) * 1.5) < R + 120) {
      const per = Math.max(1, Math.round(st.m.cap[k.side] * (big ? 0.05 : 0.03) / (st.m.denom || 1)));
      this.drop(k, per); k.flash = 1; k.squash = 0.8; hit++;
      st.damage = Math.min(1, st.damage + 0.01);
    }
    if (hit) st.fxTxt = { x: c.x, y: c.y - 120, t: 1, txt: big ? '¡BOOM GIGANTE!' : '¡BOOM!' };
    // a blast also shakes nearby buildings
    for (const bd of st.buildings) if (bd.hp > 0 && c.y < KJ.HORIZON + 200 && Math.abs(bd.x + bd.w / 2 - c.x) < R) { bd.hp -= 0.6; if (bd.hp <= 0) this.collapse(bd); }
  },
  stat(u, k) { this.st.carStats = this.st.carStats || {}; this.st.carStats[u] = (this.st.carStats[u] || 0) + 1; },
  // every kick shakes a couple of coins out of the head, paid from what its owner can still lose
  headCoins(h, tnow) {
    const st = this.st; h.cd = tnow + 650; const k = st[h.side], den = st.m.denom || 1;
    for (let i = 0; i < 2; i++) {
      if (k.left < den) break; k.left -= den; st.pend.drop[k.side] += den;
      st.flying.push({ id: newId(), o: k.side, gx: h.gx, gy: h.gy, z: h.z + 40, vgx: (Math.random() - 0.5) * 500, vgy: (Math.random() - 0.5) * 220, vz: 450 + Math.random() * 350, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 20, bounce: 0 });
    }
  },
  loseHead(st, k) {
    k.headless = true; const S0 = KJ.SIZE * 1.3;
    st.props = st.props || [];
    if (st.auth) st.props.push({ side: k.side, gx: k.x + (k.face === -1 ? 1 : -1) * 0.24 * S0, gy: k.y + 20, z: S0 * 0.72, vgx: (Math.random() - 0.5) * 500, vgy: (Math.random() - 0.5) * 200, vz: 650, rot: 0, vr: (Math.random() - 0.5) * 14, cd: 0 });
    for (let i = 0; i < 14; i++) st.debris.push({ x: k.x, y: k.y - S0 * 0.7, vx: (Math.random() - 0.5) * 700, vy: -200 - Math.random() * 500, rot: 0, vr: (Math.random() - 0.5) * 6, poly: [[-6, -16], [6, -16], [3, 16], [-3, 16]], life: 2, feather: true });
    st.popTxt = { x: k.x, y: k.y - S0 * 0.8, t: 1.2 };
    SFX.cluck && SFX.cluck(k.x, true);
    if (st.auth) announce(`¡A la gallina de ${playerName(st.m[k.side].u)} se le voló la cabeza! Sigue peleando igual`);
  },
  drop(k, n) {
    const st = this.st, den = st.m.denom || 1;
    for (let i = 0; i < n; i++) {
      if (k.left < den) break;
      k.left -= den; st.pend.drop[k.side] += den;
      st.flying.push({ id: newId(), o: k.side, gx: k.x, gy: k.y, z: 170 + Math.random() * 60, vgx: (Math.random() - 0.5) * 700, vgy: (Math.random() - 0.5) * 300, vz: 300 + Math.random() * 500, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 20, bounce: 0 });
    }
  },
  crack(x, y, rel) {
    const pts = [], n = 5 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) { const ang = Math.random() * Math.PI * 2, len = 60 + Math.random() * (120 + rel / 4); let px = x, py = y; const seg = [[px, py]]; for (let j = 0; j < 4; j++) { px += Math.cos(ang + (Math.random() - 0.5) * 0.9) * len / 4; py += Math.sin(ang + (Math.random() - 0.5) * 0.9) * len / 4; seg.push([px, py]); } pts.push(seg); }
    this.st.cracks.push(pts); if (this.st.cracks.length > 40) this.st.cracks.shift();
  },
  debrisAt(x, y, k = 1) {
    const sides = 4 + Math.floor(Math.random() * 3), r = (8 + Math.random() * 26) * k, poly = [];
    for (let i = 0; i < sides; i++) { const a = i / sides * Math.PI * 2 + Math.random() * 0.5; poly.push([Math.cos(a) * r * (0.6 + Math.random() * 0.5), Math.sin(a) * r * (0.6 + Math.random() * 0.5)]); }
    this.st.debris.push({ x, y, vx: (Math.random() - 0.5) * 900, vy: -300 - Math.random() * 700, rot: 0, vr: (Math.random() - 0.5) * 8, poly, life: 3 });
  },
  collapse(bd) {
    bd.fall = 0.001; this.st.shake = Math.min(1, this.st.shake + 0.25); this.st.damage = Math.min(1, this.st.damage + 0.02);
    for (let i = 0; i < 10; i++) this.debrisAt(bd.x + Math.random() * bd.w, KJ.HORIZON - bd.h * Math.random(), 0.8);
    SFX.kaijuCrumble && SFX.kaijuCrumble(bd.x);
  },
  physics(dt) {
    const st = this.st;
    st.flying = st.flying.filter(c => {
      c.vz -= 1700 * dt; c.z += c.vz * dt; c.gx += c.vgx * dt; c.gy += c.vgy * dt; c.rot += c.vr * dt;
      if (c.gx < 30 || c.gx > KJ.W - 30) c.vgx = -c.vgx; if (c.gy < KJ.HORIZON + 30 || c.gy > KJ.FLOOR) c.vgy = -c.vgy;
      c.gx = Math.max(30, Math.min(KJ.W - 30, c.gx)); c.gy = Math.max(KJ.HORIZON + 30, Math.min(KJ.FLOOR, c.gy));
      if (c.z <= 0) {
        if (c.bounce < 1 && c.vz < -250) { c.z = 0; c.vz = -c.vz * 0.35; c.vgx *= 0.5; c.vgy *= 0.5; c.bounce++; SFX.clink && SFX.clink(c.gx); return true; }
        const rest = { id: c.id, o: c.o, x: Math.round(c.gx), y: Math.round(c.gy), rot: c.rot };
        st.coins.push(rest); st.pend.coinsAdd[c.id] = [rest.x, rest.y, c.o === 'a' ? 0 : 1]; return false;
      }
      return true;
    });
    st.debris = st.debris.filter(d => { d.vy += 1400 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.rot += d.vr * dt; d.life -= dt; return d.life > 0 && d.y < KJ.H + 80; });
    for (const bd of st.buildings) if (bd.fall > 0 && bd.fall < 1) bd.fall = Math.min(1, bd.fall + dt * 0.9);
    const tnow = DB.now();
    for (const h of st.props || []) {
      this.headStep(h, dt);
      // kaijus walking over the head kick it around
      for (const k of [st.a, st.b]) { const sp = Math.hypot(k.vx, k.vy); if (h.z < 60 && sp > 60 && tnow > h.cd && Math.hypot(h.gx - k.x, (h.gy - k.y) * 1.5) < 150) { this.headKick(h, k.x, k.y, 300 + sp * 1.4); this.headCoins(h, tnow); } }
    }
    if (st.popTxt) { st.popTxt.t -= dt; if (st.popTxt.t <= 0) st.popTxt = null; }
    st.booms = st.booms.filter(b => (b.t -= dt) > 0); if (st.fxTxt && (st.fxTxt.t -= dt) <= 0) st.fxTxt = null;
    st.shake = Math.max(0, st.shake - dt * 1.8);
  },
  processTaps(tnow) {
    const st = this.st, m = st.m;
    for (const [u, t] of Object.entries(S.ktap || {})) {
      if (!t || this.side(m, u) || st.tapsSeen[u] === t.t) continue;
      st.tapsSeen[u] = t.t;
      const tnow = DB.now(); let kicked = false;
      const car = (st.cars || []).filter(c => !c.flat).find(c => Math.hypot(t.x - c.x, (t.y - (c.y - 30)) * 1.2) < 75);
      if (car) { this.explodeCar(car, u); continue; }
      for (const h of st.props || []) if (tnow > h.cd && Math.hypot(t.x - h.gx, t.y - (h.gy - h.z - 47)) < 95) { this.headKick(h, t.x, t.y + 40, 700); this.headCoins(h, tnow); kicked = true; break; }
      if (kicked) continue;
      const R = 70 * (1 + 0.9 * this.poverty(u));
      let got = 0;
      st.coins = st.coins.filter(c => { if (got < 6 && Math.hypot(c.x - t.x, (c.y - t.y) * 1.3) < R) { got++; st.pend.coinsDel[c.id] = true; return false; } return true; });
      if (got) { const v = got * (m.denom || 1); st.pend.got[u] = (st.pend.got[u] || 0) + v; st.stats[u] = (st.stats[u] || 0) + v; SFX.clink && SFX.clink(t.x); }
    }
  },
  publishPos(ph) {
    const st = this.st, f = k => [Math.round(k.x), Math.round(k.y), k.face, Math.round(k.flash * 10) / 10, Math.round(k.squash * 10) / 10, k.headless ? 1 : 0];
    DB.set('kpos', { a: f(st.a), b: f(st.b), dmg: Math.round(st.damage * 100) / 100, bd: st.buildings.map(b => b.hp > 0 ? 1 : 0).join(''), fly: st.flying.slice(0, 40).map(c => [Math.round(c.gx), Math.round(c.gy - c.z)]), cars: (st.cars || []).map(c => [Math.round(c.x), Math.round(c.y), KAIJU_CARS.indexOf(c.e), c.dir, c.flat > 0 ? 1 : 0]), booms: st.booms.map(b => [Math.round(b.x), Math.round(b.y), b.r, b.id]), heads: (st.props || []).map(h => [Math.round(h.gx), Math.round(h.gy), Math.round(h.z), Math.round(h.rot * 100) / 100]) });
  },
  async flush() {
    const st = this.st, p = st.pend, m = st.m, t = DB.now(), o = {};
    for (const s of ['a', 'b']) if (p.drop[s]) { o['ledger/' + newId() + s] = { u: m[s].u, amt: -p.drop[s], why: 'Batalla de Kaijus: monedas perdidas', t }; p.drop[s] = 0; }
    for (const [u, n] of Object.entries(p.got)) o['ledger/' + newId() + 'g'] = { u, amt: n, why: 'Batalla de Kaijus: recogió monedas', t };
    p.got = {};
    for (const [id, v] of Object.entries(p.coinsAdd)) if (!p.coinsDel[id]) o['kcoins/' + id] = v;
    for (const id of Object.keys(p.coinsDel)) o['kcoins/' + id] = null;
    p.coinsAdd = {}; p.coinsDel = {};
    if (Object.keys(st.stats).length) o.kstat = { ...st.stats };
    if (Object.keys(o).length) await DB.update('', o);
  },
  async settle() {
    const st = this.st; if (!st || st.settled) return; st.settled = true;
    // coins still in the air land where they are
    for (const c of st.flying) st.coins.push({ id: c.id, o: c.o, x: c.gx, y: c.gy }); st.flying = [];
    await this.flush();
    const m = this.meta(); if (!m) return;
    const r = await DB.txn('kaiju/settled', v => v ? undefined : true); if (!r || !r.committed) return;
    const mash = this.mashTotals(), bal = coinBalances(), den = m.denom || 1, t = DB.now(), o = {};
    const left = { a: 0, b: 0 }; for (const c of st.coins) left[c.o] += den;
    let w = null; const res = { mashA: mash.a, mashB: mash.b, refund: 0, toWinner: 0, pueblo: {}, bonus: {}, got: { ...st.stats } };
    if (m.cancel) {
      for (const s of ['a', 'b']) if (left[s]) o['ledger/' + newId() + s] = { u: m[s].u, amt: left[s], why: 'Batalla de Kaijus cancelada: devolución', t };
      res.cancel = true;
    } else {
      w = mash.a > mash.b ? 'a' : mash.b > mash.a ? 'b' : (st.a.left >= st.b.left ? 'a' : 'b');
      const l = w === 'a' ? 'b' : 'a';
      // the winner gets back what nobody picked up of theirs, plus a fifth of the loser's leftovers
      res.refund = left[w]; res.toWinner = Math.floor(left[l] * 0.2);
      if (res.refund + res.toWinner) o['ledger/' + newId() + 'w'] = { u: m[w].u, amt: res.refund + res.toWinner, why: 'Ganó la Batalla de Kaijus', t };
      // the rest of the loser's leftovers rain on the spectators, weighted towards the poorest
      const pueblo = Object.keys(S.players || {}).filter(u => !this.side(m, u));
      let rest = left[l] - res.toWinner;
      if (pueblo.length && rest > 0) {
        const wts = pueblo.map(u => 1 / (1 + Math.max(0, bal[u] || 0))), sw = wts.reduce((x, y) => x + y, 0);
        pueblo.forEach((u, i) => { const n = Math.floor(rest * wts[i] / sw); if (n) res.pueblo[u] = n; });
        const given = Object.values(res.pueblo).reduce((x, y) => x + y, 0), poorest = pueblo.slice().sort((x, y) => (bal[x] || 0) - (bal[y] || 0))[0];
        if (rest - given > 0) res.pueblo[poorest] = (res.pueblo[poorest] || 0) + rest - given;
      }
      // fans who mashed more for the winner get +50% of what they collected (at least 3 for showing up)
      for (const [u, v] of Object.entries(S.kmash || {})) {
        if (!v || this.side(m, u)) continue;
        if ((v[w] || 0) > (v[l] || 0)) res.bonus[u] = Math.max(3, Math.ceil((st.stats[u] || 0) * 0.5));
      }
      const pay = {}; for (const [u, n] of Object.entries(res.pueblo)) pay[u] = (pay[u] || 0) + n; for (const [u, n] of Object.entries(res.bonus)) pay[u] = (pay[u] || 0) + n;
      for (const [u, n] of Object.entries(pay)) if (n > 0) o['ledger/' + newId() + 'p'] = { u, amt: n, why: 'Batalla de Kaijus: reparto', t };
    }
    res.w = w; res.lost = { a: m.cap.a - st.a.left, b: m.cap.b - st.b.left };
    res.cars = st.carStats || {};
    o['kaiju/res'] = res; o.kcoins = null;
    o['itemlog/' + newId()] = { u: w ? m[w].u : m.a.u, k: 'kaiju', a: 'kaiju', to: w ? m[w === 'a' ? 'b' : 'a'].u : m.b.u, amt: (res.lost.a || 0) + (res.lost.b || 0), t };
    await DB.update('', o);
    st.coins = [];
    if (w) { const l = w === 'a' ? 'b' : 'a'; const k = st[l]; for (let i = 0; i < 40; i++) this.debrisAt(k.x, k.y - 180, 1.4); st.shake = 1; SFX.kaijuBoom && SFX.kaijuBoom(); announce(`${playerName(m[w].u)} reventó a ${playerName(m[l].u)} en la Batalla de Kaijus`); }
    setTimeout(() => { if (this.meta() && this.meta().id === m.id) DB.update('', { 'kaiju/over': true, kpos: null, kctl: null, ktap: null, kmash: null }); }, KJ.RES - 500);
  },
  physicsMirror(dt) {
    const st = this.st;
    st.booms = st.booms.filter(b => (b.t -= dt) > 0);
    st.debris = st.debris.filter(d => { d.vy += 1400 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.rot += d.vr * dt; d.life -= dt; return d.life > 0; });
    if (st.popTxt) { st.popTxt.t -= dt; if (st.popTxt.t <= 0) st.popTxt = null; }
  },
  // a stage tab that is not the authority draws what the authority publishes
  mirrorFromDB() {
    const st = this.st, p = S.kpos; if (!p) return;
    for (const s of ['a', 'b']) if (p[s]) { const k = st[s]; k.x += (p[s][0] - k.x) * 0.3; k.y += (p[s][1] - k.y) * 0.3; k.face = p[s][2]; k.flash = p[s][3]; k.squash = p[s][4]; if (p[s][5] && !k.headless) this.loseHead(st, k); }
    st.damage = p.dmg || 0;
    (p.bd || '').split('').forEach((v, i) => { const bd = st.buildings[i]; if (bd && v === '0' && bd.hp > 0) { bd.hp = 0; bd.fall = 0.001; } });
    st.coins = Object.entries(S.kcoins || {}).map(([id, v]) => ({ id, x: v[0], y: v[1], o: v[2] ? 'b' : 'a', rot: 0 }));
    st.flyMirror = p.fly || [];
    st.mirrorHeads = p.heads || [];
    st.mirrorCars = p.cars || [];
    for (const b of p.booms || []) if (!st.boomSeen[b[3]]) { st.boomSeen[b[3]] = 1; st.booms.push({ x: b[0], y: b[1], r: b[2], t: 0.7 }); st.shake = Math.min(1, st.shake + 0.3); for (let i = 0; i < 8; i++) this.debrisAt(b[0], b[1] - 20, 0.7); }
    for (const bd of st.buildings) if (bd.fall > 0 && bd.fall < 1) bd.fall = Math.min(1, bd.fall + 0.02);
  },
  /* ----- drawing (stage) ----- */
  sprite(e, px, headless) {
    const key = e + px + (headless ? 'h' : ''); this._sp = this._sp || {}; if (this._sp[key]) return this._sp[key];
    const c = document.createElement('canvas'); c.width = c.height = Math.round(px * 1.3); const g = c.getContext('2d');
    if (e === CHICKEN) { g.translate(c.width / 2, c.height / 2); this.drawChicken(g, px, headless); return (this._sp[key] = c); }
    g.font = `${px}px ${KAIJU_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, c.width / 2, c.height / 2 + px * 0.05);
    return (this._sp[key] = c);
  },
  // a cartoon chicken facing right, centered on (0,0) inside a box of size S; feet near the bottom
  drawChicken(g, S, headless) {
    const L = (w, c) => { g.lineWidth = w; g.strokeStyle = c; };
    g.lineCap = 'round'; g.lineJoin = 'round';
    // legs
    L(S * 0.035, '#f29e1f');
    for (const lx of [-0.06, 0.06]) { g.beginPath(); g.moveTo(lx * S, 0.2 * S); g.lineTo(lx * S, 0.42 * S); g.stroke(); for (const tx of [-0.06, 0, 0.07]) { g.beginPath(); g.moveTo(lx * S, 0.42 * S); g.lineTo((lx + tx) * S, 0.46 * S); g.stroke(); } }
    // tail feathers
    const tail = ['#e9e2d0', '#f6f1e4', '#ddd4bd'];
    tail.forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.ellipse(-0.3 * S, (-0.08 - i * 0.06) * S, 0.07 * S, 0.17 * S, -0.7 - i * 0.25, 0, Math.PI * 2); g.fill(); L(S * 0.008, '#0003'); g.stroke(); });
    // body
    g.fillStyle = '#fbf7ee'; g.beginPath(); g.ellipse(-0.04 * S, 0.06 * S, 0.3 * S, 0.22 * S, 0, 0, Math.PI * 2); g.fill(); L(S * 0.012, '#0002'); g.stroke();
    // wing
    g.fillStyle = '#ece4d2'; g.beginPath(); g.ellipse(-0.06 * S, 0.06 * S, 0.15 * S, 0.1 * S, -0.25, 0, Math.PI * 2); g.fill(); L(S * 0.008, '#0002'); g.stroke();
    // neck
    g.fillStyle = '#fbf7ee'; g.beginPath(); g.moveTo(0.08 * S, -0.06 * S); g.quadraticCurveTo(0.12 * S, -0.22 * S, 0.17 * S, -0.27 * S); g.lineTo(0.29 * S, -0.24 * S); g.quadraticCurveTo(0.27 * S, -0.08 * S, 0.24 * S, 0.0); g.closePath(); g.fill();
    if (headless) {
      // a clean cartoon stump with a few loose feathers
      g.fillStyle = '#d9cdb5'; g.beginPath(); g.ellipse(0.23 * S, -0.26 * S, 0.065 * S, 0.028 * S, -0.25, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff'; for (const [fx, fy, a] of [[0.17, -0.33, -0.6], [0.24, -0.36, 0], [0.31, -0.32, 0.6]]) { g.beginPath(); g.ellipse(fx * S, fy * S, 0.014 * S, 0.04 * S, a, 0, Math.PI * 2); g.fill(); }
      return;
    }
    this.drawChickenHead(g, S, 0.24 * S, -0.33 * S);
  },
  /* the loose chicken head: ground position (gx, gy), height z, bounces and rolls */
  headStep(h, dt, top = KJ.HORIZON + 40) {
    h.vz -= 1800 * dt; h.z += h.vz * dt; h.gx += h.vgx * dt; h.gy += h.vgy * dt; h.rot += h.vr * dt;
    if (h.z <= 0) { h.z = 0; if (h.vz < -220) { h.vz = -h.vz * 0.45; SFX.kaijuDash && Math.random() < 0.5 && SFX.kaijuDash(h.gx); } else h.vz = 0; const f = Math.pow(0.15, dt); h.vgx *= f; h.vgy *= f; h.vr = h.vgx / 45; }
    if (h.gx < 40) { h.gx = 40; h.vgx = Math.abs(h.vgx) * 0.7; } else if (h.gx > KJ.W - 40) { h.gx = KJ.W - 40; h.vgx = -Math.abs(h.vgx) * 0.7; }
    if (h.gy < top) { h.gy = top; h.vgy = Math.abs(h.vgy) * 0.7; } else if (h.gy > KJ.H - 30) { h.gy = KJ.H - 30; h.vgy = -Math.abs(h.vgy) * 0.7; }
  },
  headKick(h, fx, fy, power) {
    let dx = h.gx - fx, dy = (h.gy - fy) * 1.5; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    h.vgx = dx * power + (Math.random() - 0.5) * 200; h.vgy = dy * power * 0.45; h.vz = 500 + power * 0.35; h.vr = (Math.random() - 0.5) * 24;
    SFX.cluck && SFX.cluck(h.gx);
  },
  drawHeadAt(g, gx, gy, z, rot, S = KJ.SIZE * 1.3) {
    g.save(); g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.ellipse(gx, gy, 0.09 * S * (1 - Math.min(0.6, z / 600)), 0.03 * S, 0, 0, Math.PI * 2); g.fill(); g.restore();
    g.save(); g.translate(gx, gy - z - 0.1 * S); g.rotate(rot); this.drawChickenHead(g, S, 0, 0); g.restore();
  },
  drawChickenHead(g, S, x, y) {
    g.save(); g.translate(x, y);
    g.fillStyle = '#e63946'; for (const [cx, cy, r] of [[-0.05, -0.1, 0.035], [0, -0.115, 0.04], [0.05, -0.1, 0.035]]) { g.beginPath(); g.arc(cx * S, cy * S, r * S, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#fbf7ee'; g.beginPath(); g.arc(0, 0, 0.1 * S, 0, Math.PI * 2); g.fill(); g.lineWidth = S * 0.01; g.strokeStyle = '#0002'; g.stroke();
    g.fillStyle = '#f29e1f'; g.beginPath(); g.moveTo(0.08 * S, -0.02 * S); g.lineTo(0.17 * S, 0.01 * S); g.lineTo(0.08 * S, 0.04 * S); g.closePath(); g.fill();
    g.fillStyle = '#e63946'; g.beginPath(); g.ellipse(0.07 * S, 0.08 * S, 0.025 * S, 0.04 * S, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1b1b1f'; g.beginPath(); g.arc(0.03 * S, -0.025 * S, 0.022 * S, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(0.037 * S, -0.032 * S, 0.008 * S, 0, Math.PI * 2); g.fill();
    g.restore();
  },
  drawKaiju(g, k, e, name, scale = 1, phase) {
    const sp = this.sprite(e, KJ.SIZE, k.headless), sz = KJ.SIZE * 1.3 * scale, t = performance.now() / 1000;
    const bob = Math.sin(t * 5 + (k.side === 'a' ? 0 : 2)) * 6 * scale, sq = k.squash || 0;
    g.save(); g.translate(k.x * scale / scale, k.y);
    g.fillStyle = '#0008'; g.beginPath(); g.ellipse(0, 0, 150 * scale, 34 * scale, 0, 0, Math.PI * 2); g.fill();
    g.translate(0, -sz * 0.42 + bob); g.rotate(Math.sin(t * 3 + (k.side === 'a' ? 1 : 0)) * 0.06);
    g.scale(-k.face * (1 + sq * 0.15), 1 - sq * 0.12);
    g.drawImage(sp, -sz / 2, -sz / 2, sz, sz);
    if (k.flash > 0) { g.globalCompositeOperation = 'source-atop'; g.globalAlpha = Math.min(1, k.flash); g.drawImage(this.whiteSprite(e, k.headless), -sz / 2, -sz / 2, sz, sz); }
    g.restore();
    g.save(); g.font = `800 ${Math.round(30 * scale)}px ${FB()}`; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = '#000'; g.fillStyle = k.side === 'a' ? '#ffdf6b' : '#7fe3ff';
    g.strokeText(name, k.x, k.y + 52 * scale); g.fillText(name, k.x, k.y + 52 * scale); g.restore();
  },
  whiteSprite(e, headless) {
    const key = 'w' + e + (headless ? 'h' : ''); this._sp = this._sp || {}; if (this._sp[key]) return this._sp[key];
    const base = this.sprite(e, KJ.SIZE, headless), c = document.createElement('canvas'); c.width = base.width; c.height = base.height; const g = c.getContext('2d');
    g.drawImage(base, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    return (this._sp[key] = c);
  },
  drawCity(g, st) {
    for (const bd of st.buildings) {
      const sink = bd.fall > 0 ? bd.fall * bd.h : 0, h = bd.h - sink; if (h <= 2) continue;
      g.save(); if (bd.fall > 0) { g.translate(bd.x + bd.w / 2, KJ.HORIZON); g.rotate(bd.fall * (bd.win % 2 ? 0.5 : -0.5)); g.translate(-(bd.x + bd.w / 2), -KJ.HORIZON); }
      g.fillStyle = `hsl(${bd.hue} 30% ${bd.fall > 0 ? 18 : 24}%)`; g.fillRect(bd.x, KJ.HORIZON - h, bd.w, h);
      g.fillStyle = bd.fall > 0 ? '#ff8a3c55' : '#ffe48a88';
      for (let yy = KJ.HORIZON - h + 12; yy < KJ.HORIZON - 14; yy += 22) for (let xx = bd.x + 10; xx < bd.x + bd.w - 12; xx += 18) if (((xx * 7 + yy * 13 + bd.win) % 5) > 1) g.fillRect(xx, yy, 8, 11);
      g.restore();
    }
  },
  drawCar(g, c, k) {
    const e = KAIJU_CARS[c[2]] || '🚗', big = e === '🚌' || e === '🚚' || e === '🚒', px = big ? 92 : 72, sp = this.sprite(e, px);
    g.save(); g.translate(c[0], c[1]);
    g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.ellipse(0, 0, px * 0.55, px * 0.14, 0, 0, Math.PI * 2); g.fill();
    // vehicle emojis face left: flip the ones going right; flattened ones get squashed
    g.scale(c[3] > 0 ? -1 : 1, c[4] ? 0.25 : 1); g.drawImage(sp, -sp.width / 2, -sp.height * (c[4] ? 0.6 : 0.78), sp.width, sp.height);
    g.restore();
  },
  drawCoins(g, list, flyList) {
    const sp = RainFx.sprite('coin');
    for (const c of list) { g.save(); g.translate(c.x, c.y); g.scale(0.9, 0.45); g.drawImage(sp, -20, -20); g.restore(); }
    for (const c of flyList) { g.save(); g.translate(c[0], c[1]); g.rotate(c[2] || 0); g.scale(0.9, Math.max(0.2, Math.abs(Math.cos(c[3] || 0)))); g.drawImage(sp, -20, -20); g.restore(); }
  },
  drawStage(dt, ph, tnow) {
    const st = this.st, g = st.ctx, m = st.m, T = this.times(m);
    const root = $('#stageRoot'); if (root) { root.style.transform = `rotate(${st.damage * -3}deg) translateY(${st.damage * 60}px) scale(${1 - st.damage * 0.06})`; root.style.filter = `grayscale(${st.damage * 0.8}) brightness(${1 - st.damage * 0.35})`; }
    g.save(); g.clearRect(0, 0, KJ.W, KJ.H);
    const sx = (Math.random() - 0.5) * 26 * st.shake, sy = (Math.random() - 0.5) * 26 * st.shake; g.translate(sx, sy);
    // sky tint, city, ground
    const sky = g.createLinearGradient(0, 0, 0, KJ.HORIZON); sky.addColorStop(0, `rgba(20,8,40,${0.35 + st.damage * 0.4})`); sky.addColorStop(1, `rgba(120,40,30,${0.25 + st.damage * 0.4})`);
    g.fillStyle = sky; g.fillRect(-30, -30, KJ.W + 60, KJ.HORIZON + 30);
    this.drawCity(g, st);
    const gr = g.createLinearGradient(0, KJ.HORIZON, 0, KJ.H); gr.addColorStop(0, 'rgba(60,40,30,.92)'); gr.addColorStop(1, 'rgba(25,16,12,.97)');
    g.fillStyle = gr; g.fillRect(-30, KJ.HORIZON, KJ.W + 60, KJ.H - KJ.HORIZON + 30);
    // coins and kaijus sorted by depth
    const fly = st.auth ? st.flying.map(c => [c.gx, c.gy - c.z, c.rot, c.rot]) : (st.flyMirror || []);
    this.drawCoins(g, st.coins, []);
    const cars = st.auth ? st.cars.map(c => [c.x, c.y, KAIJU_CARS.indexOf(c.e), c.dir, c.flat > 0 ? 1 : 0]) : (st.mirrorCars || []);
    const items = cars.map(c => ({ y: c[1], d: () => this.drawCar(g, c, 1) }));
    for (const k of [st.a, st.b]) items.push({ y: k.y, d: () => this.drawKaiju(g, k, m[k.side].e, playerName(m[k.side].u), 1, ph) });
    items.sort((x, y) => x.y - y.y).forEach(it => it.d());
    for (const b of st.booms) { const a = b.t / 0.7, rr = b.r * (1.15 - a * 0.6); const gg = g.createRadialGradient(b.x, b.y - 30, 4, b.x, b.y - 30, rr); gg.addColorStop(0, `rgba(255,255,220,${a})`); gg.addColorStop(0.35, `rgba(255,170,40,${a * 0.9})`); gg.addColorStop(1, 'rgba(255,60,20,0)'); g.fillStyle = gg; g.beginPath(); g.arc(b.x, b.y - 30, rr, 0, Math.PI * 2); g.fill(); }
    if (st.fxTxt) { g.save(); g.globalAlpha = Math.min(1, st.fxTxt.t * 2); g.font = `900 64px ${FD()}`; g.textAlign = 'center'; g.lineWidth = 8; g.strokeStyle = '#000'; g.fillStyle = '#ffb02e'; g.strokeText(st.fxTxt.txt, st.fxTxt.x, st.fxTxt.y); g.fillText(st.fxTxt.txt, st.fxTxt.x, st.fxTxt.y); g.restore(); }
    this.drawCoins(g, [], fly);
    if (!st.auth) this.physicsMirror(dt);
    const heads = st.auth ? (st.props || []).map(h => [h.gx, h.gy, h.z, h.rot]) : (st.mirrorHeads || []);
    for (const h of heads) this.drawHeadAt(g, h[0], h[1], h[2], h[3]);
    if (st.popTxt) { g.save(); g.globalAlpha = Math.min(1, st.popTxt.t * 2); g.font = `900 90px ${FD()}`; g.textAlign = 'center'; g.lineWidth = 9; g.strokeStyle = '#000'; g.fillStyle = '#fff'; const yy = st.popTxt.y - (1.2 - st.popTxt.t) * 60; g.strokeText('¡PLOP!', st.popTxt.x, yy); g.fillText('¡PLOP!', st.popTxt.x, yy); g.restore(); }
    // debris
    for (const d of st.debris) { g.save(); g.translate(d.x, d.y); g.rotate(d.rot); g.beginPath(); d.poly.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fillStyle = d.feather ? '#ffffff' : '#8b2a2a'; g.fill(); g.strokeStyle = d.feather ? '#0003' : '#e8f4f4'; g.lineWidth = 3; g.stroke(); g.restore(); }
    // screen cracks
    g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 2.2;
    for (const cr of st.cracks) for (const seg of cr) { g.beginPath(); seg.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); }
    // final clash beam
    if (ph === 'count' || ph === 'mash' || ph === 'res') this.drawBeam(g, st, ph, tnow, T);
    g.restore();
    this.hud(ph, tnow, T);
  },
  drawBeam(g, st, ph, tnow, T) {
    const mt = this.mashTotals(); const want = 0.5 + (mt.a - mt.b) / (mt.a + mt.b + 30) * 0.45;
    st.beam = st.beam == null ? 0.5 : st.beam + (want - st.beam) * 0.08;
    if (ph === 'count') return;
    const ax = st.a.x, ay = st.a.y - 240, bx = st.b.x, by = st.b.y - 240;
    let k = st.beam; if (ph === 'res' && st.m.res && st.m.res.w) k = st.m.res.w === 'a' ? 1 : 0;
    const cx = ax + (bx - ax) * k, cy = ay + (by - ay) * k, t = performance.now() / 1000;
    const ray = (x0, y0, col) => { g.save(); g.lineCap = 'round'; for (const [w, a] of [[70, 0.25], [40, 0.5], [16, 1]]) { g.strokeStyle = col.replace('A', a); g.lineWidth = w + Math.sin(t * 30) * 4; g.beginPath(); g.moveTo(x0, y0); g.lineTo(cx, cy); g.stroke(); } g.restore(); };
    ray(ax, ay, 'rgba(255,220,90,A)'); ray(bx, by, 'rgba(150,210,255,A)');
    g.save(); g.translate(cx, cy); const r = 90 + Math.sin(t * 25) * 14;
    const glow = g.createRadialGradient(0, 0, 4, 0, 0, r * 1.8); glow.addColorStop(0, '#fff'); glow.addColorStop(0.35, 'rgba(255,240,255,.9)'); glow.addColorStop(1, 'rgba(200,120,255,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(0, 0, r * 1.8, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(230,180,255,.8)'; g.lineWidth = 4; for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2 + t * 2, l = r * (1.2 + ((i * 37) % 10) / 6); g.beginPath(); g.moveTo(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5); g.lineTo(Math.cos(a) * l, Math.sin(a) * l); g.stroke(); }
    g.restore();
    if (ph === 'mash' && Math.random() < 0.3) this.debrisAt(cx, cy, 0.5);
  },
  hud(ph, tnow, T) {
    const st = this.st, m = st.m, el = $('#kaijuLayer .kj-hud'); if (!el) return;
    const mt = this.mashTotals(), secs = n => Math.max(0, Math.ceil(n / 1000));
    let html = '';
    const vs = `<div class="kj-vs"><span class="ka">${esc(playerName(m.a.u))}</span><b>contra</b><span class="kb">${esc(playerName(m.b.u))}</span></div>`;
    if (ph === 'intro') html = `<div class="kj-title">Batalla de Kaijus</div>${vs}<div class="kj-sub">Los demás: tocá las monedas que suelten en tu teléfono para quedártelas</div>`;
    else if (ph === 'fight') html = `<div class="kj-timer">${secs(T.fightEnd - tnow)}</div><div class="kj-loss"><span class="ka">${esc(playerName(m.a.u))} soltó ${m.cap.a - st.a.left}</span><span class="kb">${esc(playerName(m.b.u))} soltó ${m.cap.b - st.b.left}</span></div>`;
    else if (ph === 'count') html = `<div class="kj-title">Choque final</div><div class="kj-count">${secs(T.mashStart - tnow) || '¡YA!'}</div><div class="kj-sub">Prepárate: machacá en tu teléfono el botón de tu favorito</div>`;
    else if (ph === 'mash') html = `<div class="kj-timer">${secs(T.mashEnd - tnow)}</div><div class="kj-mash"><span class="ka">${esc(playerName(m.a.u))}: ${mt.a}</span><span class="kb">${esc(playerName(m.b.u))}: ${mt.b}</span></div>`;
    else if (ph === 'res') {
      const r = m.res;
      if (!r) html = `<div class="kj-title">...</div>`;
      else if (r.cancel) html = `<div class="kj-title">Batalla cancelada</div><div class="kj-sub">Las monedas que quedaron en el suelo volvieron a sus dueños</div>`;
      else {
        const wn = playerName(m[r.w].u), got = Object.entries(r.got || {}).sort((a, b) => b[1] - a[1]).slice(0, 4);
        const pueblo = Object.values(r.pueblo || {}).reduce((a, b) => a + b, 0), fans = Object.keys(r.bonus || {}).length;
        html = `<div class="kj-title">Ganó ${esc(wn)}</div><div class="kj-sub">${r.mashA} contra ${r.mashB} toques</div>
          <div class="kj-res">${got.length ? `<div><div class="kicker" style="font-size:18px">Los que más recogieron</div>${got.map(([u, n]) => `<div class="gen-row">${avatarHTML(u, 36)}<span class="grow">${esc(playerName(u))}</span>${coinHTML(n, 's')}</div>`).join('')}</div>` : ''}
          <div><div class="kicker" style="font-size:18px">Reparto</div><div class="gen-row">${esc(wn)} recupera ${r.refund + r.toWinner}</div>${pueblo ? `<div class="gen-row">El pueblo se reparte ${pueblo}</div>` : ''}${fans ? `<div class="gen-row">${fans} fans del ganador con bono</div>` : ''}${(() => { const c = Object.entries(r.cars || {}).sort((a, b) => b[1] - a[1])[0]; return c ? `<div class="gen-row">Más destructivo: ${esc(playerName(c[0]))} (${c[1]} carros)</div>` : ''; })()}</div></div>`;
      }
    }
    if (el._h !== html) { el._h = html; el.innerHTML = html; }
  },

  /* ================= PHONE ================= */
  ph: null,
  phoneSync(m, ph) {
    let box = $('#kaijuPhone');
    if (!m || ph === 'over' || !S.players[DB.uid]) { if (box) { box.remove(); this.ph = null; document.body.classList.remove('kj-open'); } return; }
    if (!box) { box = document.createElement('div'); box.id = 'kaijuPhone'; document.body.appendChild(box); document.body.classList.add('kj-open'); }
    if (!this.ph || this.ph.id !== m.id) this.phoneBuild(box, m);
    this.phoneHud(m, ph);
  },
  phoneBuild(box, m) {
    const side = this.side(m, DB.uid);
    box.innerHTML = `<div class="kjp-head"><div class="kjp-title">Batalla de Kaijus</div><div class="kjp-info"></div></div>
      <div class="kjp-arena"><canvas width="800" height="450"></canvas></div>
      <div class="kjp-ctl"></div>`;
    const cv = $('canvas', box);
    this.ph = { id: m.id, cv, ctx: cv.getContext('2d'), side, mash: { a: 0, b: 0 }, sentMash: '', lastSend: 0, target: null, raf: 0, pa: null, pb: null, ctlKey: '' };
    const toArena = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * KJ.W, (e.clientY - r.top) / r.height * KJ.H]; };
    let down = false;
    const send = (e, force) => {
      const [x, y] = toArena(e), now = performance.now(), P = this.ph;
      if (!force && now - P.lastSend < 110) return; P.lastSend = now;
      const mm = this.meta(), phs = this.phase(mm); if (phs !== 'fight') return;
      if (P.side) { P.target = [x, y]; DB.set('kctl/' + DB.uid, { x: Math.round(x), y: Math.round(y), t: DB.now(), dash: (S.kctl && S.kctl[DB.uid] && S.kctl[DB.uid].dash) || 0 }); }
      else { P.tap = { x, y, at: performance.now() }; DB.set('ktap/' + DB.uid, { x: Math.round(x), y: Math.round(y), t: DB.now() }); }
    };
    cv.onpointerdown = e => { e.preventDefault(); down = true; cv.setPointerCapture(e.pointerId); send(e, true); };
    cv.onpointermove = e => { if (down && this.ph.side) send(e); };
    cv.onpointerup = cv.onpointercancel = () => { down = false; };
    const loop = () => { if (!this.ph || !document.body.contains(cv)) return; try { this.phoneDraw(); } catch (e) { console.error(e); } this.ph.raf = requestAnimationFrame(loop); };
    this.ph.raf = requestAnimationFrame(loop);
    box.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.dash) { const c = (S.kctl && S.kctl[DB.uid]) || {}; DB.set('kctl/' + DB.uid, { ...c, t: DB.now(), dash: DB.now() }); try { navigator.vibrate && navigator.vibrate(60); } catch (er) { /* none */ } }
    };
    box.onpointerdown = e => {
      const b = e.target.closest('[data-mash]'); if (!b) return; e.preventDefault();
      const mm = this.meta(); if (this.phase(mm) !== 'mash') return;
      this.ph.mash[b.dataset.mash]++; b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit');
      const P = this.ph, now = performance.now();
      if (now - P.lastSend > 200) { P.lastSend = now; DB.set('kmash/' + DB.uid, { ...P.mash }); }
      clearTimeout(P.mt); P.mt = setTimeout(() => DB.set('kmash/' + DB.uid, { ...this.ph.mash }), 220);
    };
  },
  phoneHud(m, ph) {
    const P = this.ph, box = $('#kaijuPhone'); if (!P || !box) return;
    const T = this.times(m), now = DB.now(), secs = n => Math.max(0, Math.ceil(n / 1000));
    const me = DB.uid, mine = (S.kstat && S.kstat[me]) || 0;
    const info = ph === 'intro' ? `${esc(playerName(m.a.u))} contra ${esc(playerName(m.b.u))}` : ph === 'fight' ? `Quedan ${secs(T.fightEnd - now)} s` : ph === 'count' ? 'Choque final' : ph === 'mash' ? `¡Machacá! ${secs(T.mashEnd - now)} s` : 'Resultado';
    let ctl = '';
    if (ph === 'intro') ctl = P.side ? `<div class="kjp-big">Sos el kaiju ${m[P.side].e}</div><div class="muted">Tocá o arrastrá en la arena para moverlo. Es lento y torpe. Para pegar, embestí al otro.</div>` : `<div class="kjp-big">Preparate</div><div class="muted">Cuando suelten monedas, tocalas en la arena para recogerlas. Mientras menos monedas tengás, más fácil te queda agarrarlas. Si pasa un carro cerca de un kaiju, tocalo para que explote.</div>`;
    else if (ph === 'fight') ctl = P.side ? `<button class="btn red big kjp-dash" data-dash="1">Embestida</button><div class="muted">Arrastrá en la arena para mover a tu kaiju. La embestida se recarga en 2.5 s.</div>` : `<div class="kjp-big">Recogiste ${coinHTML(mine, 's')}</div><div class="muted">Tocá las monedas del suelo. Tocá los carros para reventarlos: si explotan cerca de un kaiju le sacan monedas.${S.kpos && S.kpos.heads && S.kpos.heads.length ? ' Si tocás la cabeza de la gallina la pateás y suelta monedas.' : ''}</div>`;
    else if (ph === 'count') ctl = `<div class="kjp-count">${secs(T.mashStart - now) || '¡YA!'}</div><div class="muted">Machacá el botón de tu favorito. Podés cambiar cuando querás: gana el que más toques junte entre todos.</div>`;
    else if (ph === 'mash') ctl = 'MASH';
    else if (ph === 'res') { const r = m.res; ctl = !r ? '<div class="kjp-big">...</div>' : r.cancel ? '<div class="kjp-big">Batalla cancelada</div>' : `<div class="kjp-big">Ganó ${esc(playerName(m[r.w].u))}</div>${(r.pueblo && r.pueblo[me]) || (r.bonus && r.bonus[me]) ? `<div class="status-ok">Te tocaron ${(r.pueblo && r.pueblo[me] || 0) + (r.bonus && r.bonus[me] || 0)} monedas del reparto</div>` : ''}${mine ? `<div class="muted">Recogiste ${mine} durante la pelea</div>` : ''}`; }
    const ie = $('.kjp-info', box), itxt = info.replace(/&quot;/g, '"'); if (ie.textContent !== itxt) ie.textContent = itxt;
    // the controls are rebuilt only when they really change, so taps never land on a button being replaced
    const key = JSON.stringify([ph, ph === 'mash' || ph === 'count' ? '' : ctl, ph === 'count' ? secs(T.mashStart - now) : 0]);
    if (P.ctlKey !== key) {
      P.ctlKey = key;
      $('.kjp-ctl', box).innerHTML = ph === 'mash' ? `<div class="kjp-mash"><button data-mash="a"><span>${m.a.e}</span>${esc(playerName(m.a.u))}</button><button data-mash="b"><span>${m.b.e}</span>${esc(playerName(m.b.u))}</button></div><div class="muted kjp-mine"></div>` : ctl;
    }
    if (ph === 'mash') { const c = $('.kjp-mine', box); if (c) c.textContent = `Tus toques: ${playerName(m.a.u)} ${P.mash.a}, ${playerName(m.b.u)} ${P.mash.b}`; }
  },
  phoneDraw() {
    const P = this.ph, g = P.ctx, m = this.meta(); if (!m) return;
    const sx = 800 / KJ.W, ph = this.phase(m);
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 800, 450); g.scale(sx, sx);
    g.fillStyle = '#1a1030'; g.fillRect(0, 0, KJ.W, KJ.HORIZON);
    g.fillStyle = '#3c2a1e'; g.fillRect(0, KJ.HORIZON, KJ.W, KJ.H - KJ.HORIZON);
    const pos = S.kpos || {};
    const smooth = (cur, p) => !p ? cur : !cur ? { x: p[0], y: p[1], face: p[2], flash: p[3], squash: p[4], headless: p[5] } : { x: cur.x + (p[0] - cur.x) * 0.25, y: cur.y + (p[1] - cur.y) * 0.25, face: p[2], flash: p[3], squash: p[4], headless: p[5] };
    P.pa = smooth(P.pa, pos.a); P.pb = smooth(P.pb, pos.b);
    const sp = RainFx.sprite('coin');
    for (const v of Object.values(S.kcoins || {})) { g.save(); g.translate(v[0], v[1]); g.scale(1.6, 0.8); g.drawImage(sp, -20, -20); g.restore(); }
    for (const c of pos.fly || []) { g.save(); g.translate(c[0], c[1]); g.scale(1.3, 1.3); g.drawImage(sp, -20, -20); g.restore(); }
    for (const h of pos.heads || []) this.drawHeadAt(g, h[0], h[1], h[2], h[3]);
    for (const c of pos.cars || []) this.drawCar(g, c, 1);
    // my pickup radius, so poor players see their advantage
    if (!P.side && ph === 'fight' && P.tap && performance.now() - P.tap.at < 400) { const R = 70 * (1 + 0.9 * this.poverty(DB.uid)); g.strokeStyle = '#ffdf6b'; g.lineWidth = 5; g.beginPath(); g.ellipse(P.tap.x, P.tap.y, R, R / 1.3, 0, 0, Math.PI * 2); g.stroke(); }
    const ks = [['a', P.pa], ['b', P.pb]].filter(([, k]) => k).sort((x, y) => x[1].y - y[1].y);
    for (const [s, k] of ks) {
      const spr = this.sprite(m[s].e, 200, k.headless), sz = 380;
      g.save(); g.translate(k.x, k.y); g.fillStyle = '#0008'; g.beginPath(); g.ellipse(0, 0, 150, 34, 0, 0, Math.PI * 2); g.fill();
      g.translate(0, -sz * 0.42); g.scale(-k.face * (1 + (k.squash || 0) * 0.15), 1 - (k.squash || 0) * 0.12); g.drawImage(spr, -sz / 2, -sz / 2, sz, sz); g.restore();
      g.save(); g.font = `800 48px ${FB()}`; g.textAlign = 'center'; g.lineWidth = 8; g.strokeStyle = '#000'; g.fillStyle = s === 'a' ? '#ffdf6b' : '#7fe3ff';
      const lb = s === P.side ? 'VOS' : playerName(m[s].u); g.strokeText(lb, k.x, k.y + 70); g.fillText(lb, k.x, k.y + 70); g.restore();
    }
    if (P.side && P.target && ph === 'fight') { g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.arc(P.target[0], P.target[1], 30, 0, Math.PI * 2); g.stroke(); }
  }
};
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ----- sounds ----- */
Object.assign(SFX, {
  kaijuRoar(p = 1) {
    if (!this.on || !this.ctx) return; const c = this.ctx, t = c.currentTime, out = this._out(0);
    const o = c.createOscillator(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(95 * p, t); o.frequency.exponentialRampToValueAtTime(55 * p, t + 1.4);
    lfo.frequency.value = 22; lg.gain.value = 18; lfo.connect(lg).connect(o.frequency);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    o.connect(f).connect(g).connect(out); o.start(t); lfo.start(t); o.stop(t + 1.6); lfo.stop(t + 1.6);
    this._burst(t, 1.2, 0.25, out, 'bandpass', 500, 0.8);
  },
  kaijuHit(x = 800, rel = 300) { if (!this.on || !this.ctx) return; const t = this.ctx.currentTime, out = this._out(x / 800 - 1), a = Math.min(1, rel / 900); this._burst(t, 0.25, 0.5 + a * 0.4, out, 'lowpass', 380); this._ping(70, t, 0.35, 0.6, out); this._ping(140, t, 0.15, 0.3, out, 'square'); },
  kaijuDash(x = 800) { if (!this.on || !this.ctx) return; const t = this.ctx.currentTime, out = this._out(x / 800 - 1); this._burst(t, 0.35, 0.25, out, 'bandpass', 900, 1.2); },
  kaijuCrumble(x = 800) { if (!this.on || !this.ctx) return; const t = this.ctx.currentTime, out = this._out(x / 800 - 1); for (let i = 0; i < 6; i++) this._burst(t + i * 0.07, 0.18, 0.18, out, 'lowpass', 300 + i * 80); },
  cluck(x = 800, big) {
    if (!this.on || !this.ctx) return; const t = this.ctx.currentTime, out = this._out(x / 800 - 1);
    for (let i = 0; i < (big ? 4 : 2); i++) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t0 = t + i * 0.09; o.type = 'square'; o.frequency.setValueAtTime(big ? 900 : 700, t0); o.frequency.exponentialRampToValueAtTime(380, t0 + 0.07); g.gain.setValueAtTime(0.12, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08); o.connect(g).connect(out); o.start(t0); o.stop(t0 + 0.1); }
    if (big) this._burst(t, 0.12, 0.4, out, 'bandpass', 1200, 2);
  },
  kaijuBoom() { if (!this.on || !this.ctx) return; const t = this.ctx.currentTime, out = this._out(0); this._burst(t, 1.4, 0.8, out, 'lowpass', 260); this._ping(48, t, 1.2, 0.7, out); this._burst(t + 0.05, 0.6, 0.3, out, 'highpass', 2500); }
});
// timers on the phone and the stage HUD tick even when no data changes
setInterval(() => { try { if (typeof ready !== 'undefined' && ready && Kaiju.meta()) Kaiju.sync(); } catch (e) { console.error(e); } }, 400);
