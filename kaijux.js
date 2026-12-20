/* Batalla de Kaijus, extras: a dense city on the ground, a gas station, hydrants, fighter jets, tanks,
   a news helicopter with a ticker, a UFO, raining chicks and air strikes paid by spectators.
   The stage authority simulates all of it; everyone else draws what it publishes in kpos.x */
const KX = {
  ROWS: [[430, 130, 210], [575, 90, 150], [725, 60, 105], [868, 35, 65]],
  LANES: [505, 655, 805],
  O: 22,            // depth of the little isometric boxes
  AIR_COST: 10,     // what a spectator pays for an air strike (the coins rain on the field)
  BOOM_RY: 80       // explosions never grow taller than a kaiju's waist
};

/* News headlines: defaults, editable by the host in Ajustes (one option per line).
   Placeholders: {A} and {B} are the two fighters, {X} and {Y} depend on the event, {N} is a number */
const KX_NEWS = [
  { k: 'filler', label: 'Titulares al azar (salen cuando no pasa nada)', vars: '{A} y {B} son los dos peleadores', def: [
    '{A} y {B} no se ponen de acuerdo, la ciudad paga los platos rotos',
    'Alcaldía confirma: el seguro no cubre kaijus',
    'Vecinos piden que la próxima pelea sea en otro cantón',
    'Fuentes cercanas aseguran que {A} entrena desde las 4 de la mañana',
    '{B} niega que su kaiju haya pasado por el drive thru antes de la pelea',
    'Ministerio de Salud recomienda no recoger monedas con las manos sucias',
    'Tránsito reporta presas por dinosaurio en la vía',
    'Se recomienda a la población no tocar al kaiju, muerde',
    'Edificios caídos: la Municipalidad promete arreglarlos en 2045'] },
  { k: 'jet', label: 'Alguien derriba un jet', vars: '{X} es quien lo derribó', def: ['{X} derriba un jet con el dedo, la Fuerza Aérea no da declaraciones'] },
  { k: 'sponsor', label: 'Alguien paga un ataque aéreo', vars: '{X} es quien pagó, {Y} es el atacado', def: ['Escuadrón patrocinado por {X} bombardea a {Y}'] },
  { k: 'gas', label: 'Explota la gasolinera', vars: '', def: ['Explota la gasolinera, el litro de súper vuelve a subir'] },
  { k: 'tank', label: 'Un kaiju aplasta un tanque', vars: '', def: ['Tanque del ejército queda como lata de atún'] },
  { k: 'fallen', label: 'Cada 10 edificios caídos', vars: '{N} es la cantidad de edificios', def: ['Van {N} edificios en el suelo y el MOPT dice que no es su culpa'] },
  { k: 'chicks', label: 'La gallina pierde la cabeza y llueven pollitos', vars: '{X} es el dueño de la gallina', def: ['Llueven pollitos del cielo, la gallina sin cabeza sigue peleando y los expertos no se lo explican'] },
  { k: 'ufoIn', label: 'Llega el ovni', vars: '', def: ['Confirmado: los ovnis existen y vinieron por algo de la ciudad'] },
  { k: 'ufoTook', label: 'El ovni se lleva algo', vars: '{X} es lo que se llevó', def: ['Ovni se lleva {X} y nadie hizo nada'] },
  { k: 'ufoBeaten', label: 'Espantan al ovni', vars: '', def: ['El pueblo espanta a un ovni a punta de toques, cayeron monedas del cielo'] }
];
function newsLines(k) {
  const d = KX_NEWS.find(n => n.k === k), raw = String((S.config || {})['news_' + k] || '').split('\n').map(x => x.trim()).filter(Boolean);
  return raw.length ? raw : d.def;
}

Object.assign(Kaiju, {
  // picks one option for an event and fills its placeholders
  newsT(k, vars = {}) {
    const m = this.st.m, L = newsLines(k), t = L[Math.floor(Math.random() * L.length)];
    const all = { A: playerName(m.a.u), B: playerName(m.b.u), ...vars };
    return t.replace(/\{([ABXYN])\}/g, (_, v) => all[v] ?? '');
  },
  /* ---------- city generation, deterministic from the battle seed so phones can rebuild it ---------- */
  genGround(seed) {
    const r = mulberry(seed * 7 + 3), out = [];
    KX.ROWS.forEach(([y, h0, h1], ri) => {
      let x = -10 + r() * 30;
      while (x < KJ.W) {
        if (r() < 0.12) { x += 80 + r() * 40; continue; } // a cross street
        const w = 70 + r() * 65, h = h0 + r() * (h1 - h0);
        out.push({ x, y: y + (r() - 0.5) * 10, w, h, row: ri, hue: Math.floor(r() * 50) + 200, win: Math.floor(r() * 1e6), hp: 1, fall: 0, lift: 0 });
        x += w + 10 + r() * 22;
      }
    });
    const cand = out.filter(b => b.row === 1 && b.x > 300 && b.x < KJ.W - 450), gs = cand[Math.floor(r() * cand.length)];
    if (gs) { gs.gas = true; gs.w = 170; gs.h = 78; gs.hp = 1; }
    const list = gs ? out.filter(b => b === gs || b.row !== 1 || b.x + b.w < gs.x - 4 || b.x > gs.x + gs.w + 4) : out;
    list.forEach((b, i) => b.i = i);
    return list;
  },
  xInit(st, m) {
    const f0 = m.t0 + KJ.INTRO;
    Object.assign(st, {
      ground: this.genGround(m.seed || 1), jets: [], missiles: [], tanks: [], shells: [], chicks: [], puds: [], chain: [], pops: [],
      heli: { x: KJ.W / 2, y: 95, dir: 1 }, news: { txt: '', t: 0 }, newsQ: [], ufo: null, ufoDone: false, airSeen: {}, fallen: 0,
      nextJet: f0 + 15000, nextTank: f0 + 22000, ufoAt: f0 + 60000 + Math.random() * 110000
    });
    for (const id of Object.keys(S.kair || {})) st.airSeen[id] = 1;
  },
  spectators() { const m = this.st.m; return Object.keys(S.players || {}).filter(u => !this.side(m, u)); },
  news(txt) { const st = this.st; if (st && st.auth) st.newsQ.push(txt); },
  leader() { const st = this.st, m = st.m; return st.a.left / (m.cap.a || 1) >= st.b.left / (m.cap.b || 1) ? 'a' : 'b'; },
  inPuddle(k) { return (this.st.puds || []).some(p => Math.hypot(k.x - p.x, (k.y - p.y) * 1.6) < p.r); },
  pop(x, y, txt) { this.st.pops.push({ x, y, t: 1, txt }); },

  /* ---------- explosions ---------- */
  lowDebris(x, y, n) {
    const st = this.st;
    for (let i = 0; i < n; i++) {
      const sides = 4 + Math.floor(Math.random() * 3), rr = 5 + Math.random() * 12, poly = [];
      for (let j = 0; j < sides; j++) { const a = j / sides * Math.PI * 2 + Math.random() * 0.5; poly.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
      st.debris.push({ x: x + (Math.random() - 0.5) * 40, y: y - 10, vx: (Math.random() - 0.5) * 600, vy: -150 - Math.random() * 280, rot: 0, vr: (Math.random() - 0.5) * 8, poly, life: 1.6 });
    }
  },
  blast(x, y, R, pct, u, label) {
    const st = this.st; if (!st) return;
    st.booms.push({ id: newId(), x, y, r: R, t: 0.7 });
    this.lowDebris(x, y, Math.round(R / 22));
    st.shake = Math.min(1, st.shake + R / 900); SFX.kaijuHit && SFX.kaijuHit(x, R * 2.5);
    let hit = 0;
    if (pct) for (const k of [st.a, st.b]) if (Math.hypot(k.x - x, (k.y - y) * 1.5) < R * 0.55 + 110) {
      this.drop(k, Math.max(1, Math.round(st.m.cap[k.side] * pct / (st.m.denom || 1)))); k.flash = 1; k.squash = 0.8; hit++;
      st.damage = Math.min(1, st.damage + 0.01);
    }
    for (const b of st.ground) if (b.hp > 0 && !b.gone && Math.hypot(b.x + b.w / 2 - x, (b.y - y) * 1.4) < R * 0.7 + b.w / 2) { b.hp -= b.gas ? 1 : 0.7; if (b.hp <= 0) this.collapseG(b, u); }
    if (y < KJ.HORIZON + 230) for (const bd of st.buildings) if (bd.hp > 0 && Math.abs(bd.x + bd.w / 2 - x) < R) { bd.hp -= 0.6; if (bd.hp <= 0) this.collapse(bd); }
    const now = DB.now();
    for (const c of st.cars) if (!c.flat && !c.doomed && Math.hypot(c.x - x, (c.y - y) * 1.4) < R * 0.6) { c.doomed = true; st.chain.push({ at: now + 160, f: () => { if (st.cars.includes(c)) this.explodeCar(c, u); } }); }
    for (const t of st.tanks) if (!t.flat && !t.doomed && Math.hypot(t.x - x, (t.y - y) * 1.4) < R * 0.6) { t.doomed = true; st.chain.push({ at: now + 200, f: () => { if (st.tanks.includes(t)) this.destroyTank(t, u); } }); }
    for (const h of st.props || []) if (!h.ufo && Math.hypot(h.gx - x, (h.gy - y) * 1.4) < R * 0.6) this.headKick(h, x, y, 650);
    if (hit && label) st.fxTxt = { x, y: y - 150, t: 1, txt: label };
  },
  explodeCar(c, u) {
    const st = this.st, big = c.e === '🚒';
    st.cars = st.cars.filter(x => x !== c);
    this.stat(u);
    this.blast(c.x, c.y, big ? 280 : 200, big ? 0.04 : 0.025, u, big ? '¡BOOM GIGANTE!' : '¡BOOM!');
    // a fire truck breaks a hydrant: the water makes kaijus slip
    if (big) st.puds.push({ x: c.x, y: c.y, r: 170, t: 30 });
  },
  collapseG(b, u) {
    const st = this.st; b.hp = 0; b.fall = 0.001;
    this.lowDebris(b.x + b.w / 2, b.y, 8); st.shake = Math.min(1, st.shake + 0.12);
    SFX.kaijuCrumble && SFX.kaijuCrumble(b.x);
    st.fallen++;
    if (st.fallen % 10 === 0) this.news(this.newsT('fallen', { N: st.fallen }));
    if (b.gas) {
      st.chain.push({ at: DB.now() + 250, f: () => { this.blast(b.x + b.w / 2, b.y, 430, 0.07, u, '¡LA GASOLINERA!'); st.puds.push({ x: b.x + b.w / 2, y: b.y + 20, r: 120, t: 6, fire: 1 }); } });
      this.news(this.newsT('gas'));
    }
  },
  xShock(x, y, R) {
    const st = this.st; if (!st || !st.ground) return;
    for (const b of st.ground) if (b.hp > 0 && !b.gone && Math.hypot(b.x + b.w / 2 - x, (b.y - y) * 1.6) < R + b.w / 2) { b.hp -= 0.5; if (b.hp <= 0) this.collapseG(b, null); }
  },

  /* ---------- authority step ---------- */
  xStep(dt, tnow, ph) {
    const st = this.st, m = st.m; if (!st.ground) return;
    st.chain = st.chain.filter(q => { if (tnow >= q.at) { q.f(); return false; } return true; });
    st.puds = st.puds.filter(p => (p.t -= dt) > 0);
    st.pops = st.pops.filter(p => (p.t -= dt) > 0);
    if (ph !== 'fight') {
      // nothing new appears outside the fight; whatever is flying leaves
      st.jets = []; st.missiles = []; st.shells = []; st.tanks = []; st.chicks = [];
      if (st.ufo) { st.ufo = null; st.ufoDone = true; }
      return;
    }
    const F = [st.a, st.b];
    // kaijus flatten the buildings they walk through
    for (const k of F) for (const b of st.ground) if (b.hp > 0 && !b.gone && !b.lift && Math.abs(k.x - (b.x + b.w / 2)) < b.w / 2 + 85 && Math.abs(k.y - b.y) < 45) { b.hp -= dt * 2.2; if (b.hp <= 0) this.collapseG(b, null); }

    /* news helicopter and ticker */
    const tx = (st.a.x + st.b.x) / 2, h = st.heli; h.dir = tx > h.x + 5 ? 1 : tx < h.x - 5 ? -1 : h.dir; h.x += (tx - h.x) * Math.min(1, dt * 0.6);
    if (st.newsQ.length && tnow - st.news.t > 6500) st.news = { txt: st.newsQ.shift(), t: tnow };
    else if (tnow - st.news.t > 15000) st.news = { txt: this.filler(), t: tnow };

    /* fighter jets: they shoot at whoever is winning, so the fight stays close */
    if (tnow > st.nextJet) { st.nextJet = tnow + 30000 + Math.random() * 15000; this.spawnJet(this.leader(), null, 0); }
    for (const [id, v] of Object.entries(S.kair || {})) {
      if (!v || st.airSeen[id]) continue; st.airSeen[id] = 1;
      if (v.t < m.t0 || !m[v.to]) continue;
      this.spawnJet(v.to, v.u, v.amt || 0);
      this.news(this.newsT('sponsor', { X: playerName(v.u), Y: playerName(m[v.to].u) }));
    }
    for (const j of st.jets) {
      if (j.fall) {
        j.vy += 900 * dt; j.y += j.vy * dt; j.x += j.dir * j.v * 0.45 * dt; j.rot += dt * 2.6 * j.dir;
        if (j.y >= j.landY) { j.dead = 1; this.blast(j.x, j.landY, 280, 0.05, j.shooter, '¡JET DERRIBADO!'); }
        continue;
      }
      j.x += j.dir * j.v * dt;
      const k = st[j.target];
      if (j.shots > 0 && tnow > j.next && (j.dir > 0 ? j.x > k.x - 430 && j.x < k.x + 80 : j.x < k.x + 430 && j.x > k.x - 80)) {
        j.shots--; j.next = tnow + 230;
        st.missiles.push({ sx: j.x, sy: j.y + 12, x: j.x, y: j.y, tx: k.x + k.vx * 0.6, ty: k.y + k.vy * 0.6, t: 0, dur: 0.75, u: j.sponsor, pct: j.sponsor ? 0.04 : 0.03, ang: 0 });
        SFX.kaijuDash && SFX.kaijuDash(j.x);
      }
      // a paid strike also drops the coins it cost over the field
      if (j.pay > 0 && Math.abs(j.x - KJ.W / 2) < 300) {
        const den = m.denom || 1;
        while (j.pay >= den) { j.pay -= den; const gy = KJ.HORIZON + 120 + Math.random() * 400; st.flying.push({ id: newId(), o: 'u', gx: j.x, gy, z: gy - j.y, vgx: (Math.random() - 0.5) * 600, vgy: (Math.random() - 0.5) * 200, vz: 100 + Math.random() * 200, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 20, bounce: 0 }); }
      }
      if (j.x < -260 || j.x > KJ.W + 260) j.dead = 1;
    }
    st.jets = st.jets.filter(j => !j.dead);
    for (const mi of st.missiles) {
      mi.t += dt / mi.dur; const p = Math.min(1, mi.t), ox = mi.x, oy = mi.y;
      mi.x = mi.sx + (mi.tx - mi.sx) * p; mi.y = mi.sy + (mi.ty - mi.sy) * p - Math.sin(Math.PI * p) * 60; mi.ang = Math.atan2(mi.y - oy, mi.x - ox);
      if (mi.t >= 1) { mi.dead = 1; this.blast(mi.tx, mi.ty, 170, mi.pct, mi.u, '¡MISIL!'); }
    }
    st.missiles = st.missiles.filter(x => !x.dead);

    /* tanks: slow, they park and shell the nearest kaiju; a kaiju stepping on one crushes it */
    if (tnow > st.nextTank && st.tanks.filter(t => !t.flat).length < 2) {
      st.nextTank = tnow + 22000 + Math.random() * 18000; const dir = Math.random() < 0.5 ? 1 : -1;
      st.tanks.push({ id: newId(), x: dir > 0 ? -90 : KJ.W + 90, y: KX.LANES[Math.floor(Math.random() * 3)] + (Math.random() - 0.5) * 20, dir, flat: 0, cd: tnow + 4000, ang: -0.4 });
    }
    for (const t of st.tanks) {
      if (t.flat) { t.flat -= dt; if (t.flat <= 0) t.dead = 1; continue; }
      const k = Math.abs(st.a.x - t.x) + Math.abs(st.a.y - t.y) < Math.abs(st.b.x - t.x) + Math.abs(st.b.y - t.y) ? st.a : st.b, dx = k.x - t.x;
      if (Math.abs(dx) > 380) t.x += Math.sign(dx) * 45 * dt;
      t.dir = Math.sign(dx) || t.dir; t.ang = Math.max(-1.1, Math.min(-0.15, Math.atan2(k.y - 220 - t.y, Math.abs(dx))));
      if (tnow > t.cd) { t.cd = tnow + 3200; st.shells.push({ sx: t.x + t.dir * 45, sy: t.y - 34, x: t.x, y: t.y, tx: k.x + (Math.random() - 0.5) * 90, ty: k.y, t: 0, dur: 1 }); SFX.kaijuHit && SFX.kaijuHit(t.x, 150); }
      for (const kk of F) if (Math.abs(t.x - kk.x) < 120 && Math.abs(t.y - kk.y) * 1.5 < 70) {
        t.flat = 3; SFX.kaijuCrumble && SFX.kaijuCrumble(t.x); this.lowDebris(t.x, t.y, 6);
        if (Math.random() < 0.5) this.news(this.newsT('tank'));
      }
    }
    st.tanks = st.tanks.filter(t => !t.dead);
    for (const s of st.shells) {
      s.t += dt / s.dur; const p = Math.min(1, s.t);
      s.x = s.sx + (s.tx - s.sx) * p; s.y = s.sy + (s.ty - s.sy) * p - Math.sin(Math.PI * p) * 150;
      if (s.t >= 1) { s.dead = 1; this.blast(s.tx, s.ty, 110, 0.012, null, null); }
    }
    st.shells = st.shells.filter(s => !s.dead);

    /* chicks raining after the chicken loses its head */
    for (const c of st.chicks) {
      if (c.y < c.ty) { c.vy += 700 * dt; c.y = Math.min(c.ty, c.y + c.vy * dt); continue; }
      c.x += c.dir * 38 * dt; if (Math.random() < dt * 0.5 || c.x < 40 || c.x > KJ.W - 40) c.dir = c.x < 40 ? 1 : c.x > KJ.W - 40 ? -1 : -c.dir;
      if ((c.life -= dt) <= 0) c.dead = 1;
    }
    st.chicks = st.chicks.filter(c => !c.dead);

    /* the UFO, once per fight */
    if (!st.ufo && !st.ufoDone && tnow > st.ufoAt) this.startUfo();
    if (st.ufo) this.ufoStep(dt, tnow);
  },
  filler() { return this.newsT('filler'); },
  spawnJet(target, sponsor, pay) {
    const st = this.st, dir = Math.random() < 0.5 ? 1 : -1;
    st.jets.push({ id: newId(), x: dir > 0 ? -160 : KJ.W + 160, y: 125 + Math.random() * 80, dir, v: 560, shots: sponsor ? 3 : 2, next: 0, target, sponsor, pay: pay || 0, fall: 0, vy: 0, rot: 0, landY: 0, shooter: null });
    SFX.kaijuDash && SFX.kaijuDash(dir > 0 ? 0 : KJ.W);
  },
  destroyTank(t, u) {
    const st = this.st; st.tanks = st.tanks.filter(x => x !== t); this.stat(u);
    this.blast(t.x, t.y, 200, 0.02, u, '¡TANQUE!');
  },
  chickRain(st) {
    for (let i = 0; i < 10; i++) st.chicks.push({ id: newId(), x: 150 + Math.random() * (KJ.W - 300), y: -40 - i * 70, ty: KJ.HORIZON + 130 + Math.random() * 390, vy: 0, dir: Math.random() < 0.5 ? 1 : -1, life: 30 });
    this.news(this.newsT('chicks', { X: playerName(this.st.m.a.e === CHICKEN ? this.st.m.a.u : this.st.m.b.u) }));
  },
  startUfo() {
    const st = this.st, heads = st.props || [];
    let tgt = null;
    if (heads.length && Math.random() < 0.6) tgt = { kind: 'head', i: 0 };
    else { const g = st.ground.filter(b => b.row === 0 && b.hp > 0 && !b.gone && !b.gas); if (g.length) tgt = { kind: 'gb', i: g[Math.floor(Math.random() * g.length)].i }; }
    if (!tgt) { const s = st.buildings.map((b, i) => [b, i]).filter(([b]) => b.hp > 0); if (s.length) tgt = { kind: 'bd', i: s[Math.floor(Math.random() * s.length)][1] }; }
    if (!tgt) { st.ufoDone = true; return; }
    const p = this.ufoTargetPt(tgt);
    st.ufo = { state: 'in', x: p[0], y: -130, tgt, lift: 0, taps: 0, need: Math.max(8, this.spectators().length * 3) };
    this.news(this.newsT('ufoIn'));
    announce('¡Llegó un ovni! Tóquenlo entre todos en el teléfono para espantarlo');
  },
  ufoTargetPt(tgt) {
    const st = this.st;
    if (tgt.kind === 'head') { const h = (st.props || [])[tgt.i]; return h ? [h.gx, h.gy - h.z - 60] : null; }
    if (tgt.kind === 'gb') { const b = st.ground[tgt.i]; return b ? [b.x + b.w / 2, b.y - b.h] : null; }
    const b = st.buildings[tgt.i]; return b ? [b.x + b.w / 2, KJ.HORIZON - b.h] : null;
  },
  ufoTarget(u) {
    const st = this.st, t = u.tgt;
    return t.kind === 'head' ? (st.props || [])[t.i] : t.kind === 'gb' ? st.ground[t.i] : st.buildings[t.i];
  },
  ufoStep(dt, tnow) {
    const st = this.st, u = st.ufo, obj = this.ufoTarget(u);
    if (u.state === 'in' || u.state === 'beam') {
      const p = this.ufoTargetPt(u.tgt);
      if (!obj || !p || (u.tgt.kind !== 'head' && obj.hp <= 0)) { u.state = 'leave'; this.releaseUfo(u, obj); return; }
      u.x += (p[0] - u.x) * Math.min(1, dt * 1.5); u.y += (150 - u.y) * Math.min(1, dt * 1.4);
      if (u.state === 'in' && u.y > 138) { u.state = 'beam'; SFX.ufo && SFX.ufo(); }
      if (u.state === 'beam') {
        u.lift = Math.min(1, u.lift + dt / 12);
        if (u.tgt.kind === 'head') { obj.ufo = true; obj.gx += (u.x - obj.gx) * Math.min(1, dt * 1.2); obj.vgx = obj.vgy = obj.vz = 0; obj.z = u.lift * (obj.gy - 230); obj.rot += dt * 2; }
        else obj.lift = u.lift;
        if (u.lift >= 1) {
          u.state = 'leave';
          if (u.tgt.kind === 'head') st.props.splice(u.tgt.i, 1); else { obj.hp = 0; obj.gone = true; obj.lift = 0; }
          const what = u.tgt.kind === 'head' ? 'la cabeza de la gallina' : 'un edificio entero';
          this.news(this.newsT('ufoTook', { X: what })); this.pop(u.x, u.y + 90, '¡SE LO LLEVÓ!');
        }
      }
    } else if (u.state === 'leave') { u.y -= 320 * dt; if (u.y < -160) { st.ufo = null; st.ufoDone = true; } }
    else if (u.state === 'flee') { u.x += 760 * dt; u.y -= 120 * dt; if (u.x > KJ.W + 200) { st.ufo = null; st.ufoDone = true; } }
  },
  releaseUfo(u, obj) {
    if (!obj) return;
    if (u.tgt.kind === 'head') { obj.ufo = false; obj.vz = 0; }
    else if (obj.lift) { obj.lift = 0; if (obj.hp > 0 && u.tgt.kind === 'gb') this.collapseG(obj, null); else if (obj.hp > 0) this.collapse(obj), obj.hp = 0; }
  },
  beatUfo() {
    const st = this.st, u = st.ufo, m = st.m, den = m.denom || 1;
    u.state = 'flee'; this.releaseUfo(u, this.ufoTarget(u));
    // the scared UFO drops a rain of brand new coins for everyone
    const n = Math.min(40, Math.max(8, Object.keys(S.players || {}).length * 3));
    for (let i = 0; i < n; i++) { const gy = KJ.HORIZON + 120 + Math.random() * 400; st.flying.push({ id: newId(), o: 'u', gx: u.x + (Math.random() - 0.5) * 500, gy, z: gy - u.y, vgx: (Math.random() - 0.5) * 400, vgy: (Math.random() - 0.5) * 200, vz: Math.random() * 300, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 20, bounce: 0 }); }
    this.pop(u.x, u.y + 90, '¡LO ESPANTARON!'); SFX.go && SFX.go();
    this.news(this.newsT('ufoBeaten'));
    void den;
  },

  /* ---------- spectator taps: returns true when the tap was used ---------- */
  xTap(u, t, tnow) {
    const st = this.st; if (!st.ground) return false;
    for (const j of st.jets) if (!j.fall && Math.hypot(t.x - j.x, t.y - j.y) < 115) {
      j.fall = 1; j.vy = -80; j.shooter = u; this.stat(u);
      const k = [st.a, st.b].sort((a, b) => Math.abs(a.x - j.x - j.dir * 200) - Math.abs(b.x - j.x - j.dir * 200))[0];
      j.landY = Math.abs(k.x - j.x - j.dir * 200) < 450 ? k.y : KJ.HORIZON + 120 + Math.random() * 380;
      this.news(this.newsT('jet', { X: playerName(u) }));
      SFX.kaijuDash && SFX.kaijuDash(j.x); return true;
    }
    const uf = st.ufo;
    if (uf && (uf.state === 'in' || uf.state === 'beam') && Math.hypot(t.x - uf.x, t.y - uf.y) < 135) {
      uf.taps++; this.pop(uf.x + (Math.random() - 0.5) * 80, uf.y - 50, `${uf.taps}/${uf.need}`);
      if (uf.taps >= uf.need) this.beatUfo(); return true;
    }
    const tk = st.tanks.find(x => !x.flat && !x.doomed && Math.hypot(t.x - x.x, (t.y - (x.y - 22)) * 1.2) < 80);
    if (tk) { this.destroyTank(tk, u); return true; }
    const car = st.cars.filter(c => !c.flat && !c.doomed).find(c => Math.hypot(t.x - c.x, (t.y - (c.y - 30)) * 1.2) < 75);
    if (car) { this.explodeCar(car, u); return true; }
    const gs = st.ground.find(b => b.gas && b.hp > 0 && t.x > b.x - 10 && t.x < b.x + b.w + 10 && t.y > b.y - b.h - 30 && t.y < b.y + 15);
    if (gs) { gs.hp -= 0.34; this.pop(t.x, t.y - 30, gs.hp > 0 ? '¡CUIDADO!' : '¡BOOM!'); if (gs.hp <= 0) { this.stat(u); this.collapseG(gs, u); } return true; }
    const ck = st.chicks.find(c => c.y >= c.ty && Math.hypot(t.x - c.x, t.y - (c.y - 20)) < 60);
    if (ck) {
      ck.dead = 1; st.chicks = st.chicks.filter(c => c !== ck);
      const v = st.m.denom || 1; st.pend.got[u] = (st.pend.got[u] || 0) + v; st.stats[u] = (st.stats[u] || 0) + v;
      this.pop(ck.x, ck.y - 50, `+${v}`); SFX.cluck && SFX.cluck(ck.x); return true;
    }
    return false;
  },

  /* ---------- publishing and mirroring ---------- */
  xView() {
    const st = this.st, r = Math.round, r2 = v => Math.round(v * 100) / 100, u = st.ufo;
    return {
      gb: st.ground.map(b => b.gone ? 2 : b.hp > 0 ? 1 : 0).join(''),
      cars: st.cars.map(c => [r(c.x), r(c.y), KAIJU_CARS.indexOf(c.e), c.dir, c.flat > 0 ? 1 : 0]),
      tanks: st.tanks.map(t => [r(t.x), r(t.y), t.dir, t.flat > 0 ? 1 : 0, r2(t.ang)]),
      jets: st.jets.map(j => [r(j.x), r(j.y), j.dir, j.fall, r2(j.rot), j.sponsor ? 1 : 0]),
      mis: st.missiles.map(x => [r(x.x), r(x.y), r2(x.ang)]),
      sh: st.shells.map(s => [r(s.x), r(s.y)]),
      heli: [r(st.heli.x), r(st.heli.y), st.heli.dir],
      ufo: u ? [r(u.x), r(u.y), ['in', 'beam', 'leave', 'flee'].indexOf(u.state), r2(u.lift), u.taps, u.need, u.tgt.kind, u.tgt.i] : null,
      ch: st.chicks.map(c => [r(c.x), r(c.y), c.dir]),
      pud: st.puds.map(p => [r(p.x), r(p.y), p.r, Math.ceil(p.t), p.fire ? 1 : 0]),
      pops: st.pops.map(p => [r(p.x), r(p.y), p.txt, r2(p.t)]),
      nw: [st.news.txt, st.news.t], t: DB.now()
    };
  },
  xMirror(p) {
    const st = this.st; if (!st.ground) return;
    const x = p.x || {}; st.xp = { ...x, cars: p.cars || [] };
    this.applyGb(st.ground, x.gb);
    for (const b of st.ground) b.lift = 0; for (const b of st.buildings) b.lift = 0;
    const u = x.ufo; if (u && u[2] === 1) { const o = u[6] === 'gb' ? st.ground[u[7]] : u[6] === 'bd' ? st.buildings[u[7]] : null; if (o) o.lift = u[3]; }
  },
  applyGb(list, gb) {
    (gb || '').split('').forEach((v, i) => { const b = list[i]; if (!b) return; if (v === '2') { b.gone = true; b.hp = 0; } else if (v === '0' && b.hp > 0) { b.hp = 0; b.fall = 0.001; } });
  },

  /* ---------- drawing ---------- */
  gbSprite(b) {
    if (b._sp) return b._sp;
    const O = KX.O, c = document.createElement('canvas'); c.width = Math.ceil(b.w + O + 4); c.height = Math.ceil(b.h + O * 0.6 + 40); const g = c.getContext('2d');
    const top = 40 + O * 0.6; // room above for signs
    if (b.gas) {
      // gas station: slab, pumps, red canopy and a sign
      g.fillStyle = '#4a4a52'; g.fillRect(0, top + b.h - 14, b.w, 14);
      g.fillStyle = '#e8e8ea'; for (const px of [0.25, 0.55]) { g.fillRect(b.w * px, top + b.h - 46, 18, 32); g.fillStyle = '#d62828'; g.fillRect(b.w * px + 3, top + b.h - 42, 12, 8); g.fillStyle = '#e8e8ea'; }
      g.fillStyle = '#bbb'; for (const px of [0.08, 0.86]) g.fillRect(b.w * px, top + b.h - 64, 8, 50);
      g.fillStyle = '#d62828'; g.fillRect(-2, top + b.h - 78, b.w + 4, 16); g.fillStyle = '#fff'; g.fillRect(-2, top + b.h - 66, b.w + 4, 4);
      g.fillStyle = '#ffdd33'; g.fillRect(b.w - 30, top + b.h - 118, 8, 40);
      g.font = `40px ${KAIJU_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('⛽', b.w - 26, top + b.h - 130);
      return (b._sp = c);
    }
    const fy = top, fh = b.h, L = (l) => `hsl(${b.hue} 22% ${l}%)`;
    g.fillStyle = L(38); g.beginPath(); g.moveTo(0, fy); g.lineTo(O, fy - O * 0.6); g.lineTo(b.w + O, fy - O * 0.6); g.lineTo(b.w, fy); g.closePath(); g.fill();
    g.fillStyle = L(18); g.beginPath(); g.moveTo(b.w, fy); g.lineTo(b.w + O, fy - O * 0.6); g.lineTo(b.w + O, fy + fh - O * 0.6); g.lineTo(b.w, fy + fh); g.closePath(); g.fill();
    g.fillStyle = L(27); g.fillRect(0, fy, b.w, fh);
    g.fillStyle = '#ffe48a99';
    for (let yy = fy + 10; yy < fy + fh - 14; yy += 20) for (let xx = 8; xx < b.w - 10; xx += 16) if (((xx * 7 + yy * 13 + b.win) % 5) > 1) g.fillRect(xx, yy, 7, 10);
    return (b._sp = c);
  },
  rubbleSprite(b) {
    if (b._rb) return b._rb;
    const c = document.createElement('canvas'); c.width = Math.ceil(b.w + KX.O + 20); c.height = 60; const g = c.getContext('2d'), r = mulberry(b.win + 1);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(c.width / 2, 48, c.width / 2 - 4, 10, 0, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 9; i++) { const x = 10 + r() * (c.width - 20), y = 30 + r() * 20, s = 6 + r() * 12; g.fillStyle = `hsl(${b.hue} 15% ${15 + r() * 18}%)`; g.beginPath(); g.moveTo(x - s, y + s / 2); g.lineTo(x - s / 3, y - s); g.lineTo(x + s, y - s / 3); g.lineTo(x + s / 2, y + s / 2); g.closePath(); g.fill(); }
    return (b._rb = c);
  },
  drawGB(g, b, dt) {
    if (b.gone) return;
    const sp = this.gbSprite(b), top = 40 + KX.O * 0.6, dx = b.x, dy = b.y - b.h - top;
    if (b.fall >= 1) { const rb = this.rubbleSprite(b); g.drawImage(rb, b.x - 8, b.y - 48); return; }
    if (b.lift) { g.save(); g.translate(0, -b.lift * Math.max(0, b.y - b.h - 190)); g.translate(b.x + b.w / 2, b.y); g.rotate(Math.sin(performance.now() / 400) * 0.06 * b.lift); g.translate(-(b.x + b.w / 2), -b.y); g.drawImage(sp, dx, dy); g.restore(); return; }
    if (b.fall > 0) {
      b.fall = Math.min(1, b.fall + dt * 1.6);
      g.save(); g.beginPath(); g.rect(b.x - 10, 0, b.w + KX.O + 20, b.y + 2); g.clip();
      g.translate(b.x + b.w / 2, b.y); g.rotate(b.fall * (b.win % 2 ? 0.25 : -0.25)); g.translate(-(b.x + b.w / 2), -b.y);
      g.drawImage(sp, dx, dy + b.fall * b.h); g.restore();
      g.fillStyle = `rgba(160,140,120,${0.5 * (1 - b.fall)})`; g.beginPath(); g.ellipse(b.x + b.w / 2, b.y - 10, b.w * 0.8, 26, 0, 0, Math.PI * 2); g.fill();
      return;
    }
    g.drawImage(sp, dx, dy);
  },
  drawPuddles(g, list) {
    const t = performance.now() / 1000;
    for (const p of list) {
      const a = Math.min(1, p[3] / 3);
      if (p[4]) { g.fillStyle = `rgba(255,120,30,${0.35 * a})`; g.beginPath(); g.ellipse(p[0], p[1], p[2], p[2] * 0.3, 0, 0, Math.PI * 2); g.fill(); continue; }
      g.fillStyle = `rgba(90,170,255,${0.35 * a})`; g.beginPath(); g.ellipse(p[0], p[1], p[2], p[2] * 0.32, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = `rgba(200,235,255,${0.7 * a})`; g.lineWidth = 3;
      for (let i = 0; i < 5; i++) { const ph = (t * 1.6 + i / 5) % 1, hgt = 70 * Math.sin(ph * Math.PI); g.beginPath(); g.moveTo(p[0] - 10 + i * 5, p[1]); g.quadraticCurveTo(p[0] + (i - 2) * 18, p[1] - hgt * 1.6, p[0] + (i - 2) * 34, p[1] - 4); g.stroke(); }
    }
  },
  drawTank(g, t) {
    g.save(); g.translate(t[0], t[1]);
    g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.ellipse(0, 0, 58, 12, 0, 0, Math.PI * 2); g.fill();
    g.scale(1.4, 1.4); if (t[3]) { g.scale(1, 0.3); }
    g.scale(t[2] < 0 ? -1 : 1, 1);
    g.fillStyle = '#2c2f25'; g.beginPath(); g.roundRect(-52, -20, 104, 20, 10); g.fill();
    g.fillStyle = '#596a3a'; g.fillRect(-46, -40, 92, 22);
    g.save(); g.translate(6, -44); g.rotate(t[4]); g.fillStyle = '#4a5a2f'; g.fillRect(0, -5, 58, 10); g.restore();
    g.fillStyle = '#6b7d45'; g.beginPath(); g.ellipse(4, -42, 26, 15, 0, Math.PI, 0); g.fill();
    g.fillStyle = '#1b1d17'; for (let i = -40; i <= 40; i += 16) { g.beginPath(); g.arc(i, -10, 6, 0, Math.PI * 2); g.fill(); }
    g.restore();
  },
  drawJet(g, j) {
    g.save(); g.translate(j[0], j[1]); g.rotate(j[4] || 0); g.scale(j[2] < 0 ? -1.35 : 1.35, 1.35);
    if (j[3]) { g.fillStyle = 'rgba(80,80,80,.5)'; for (let i = 1; i < 6; i++) { g.beginPath(); g.arc(-20 - i * 18, -4 + Math.sin(i) * 6, 8 + i * 2, 0, Math.PI * 2); g.fill(); } }
    g.fillStyle = j[3] ? '#ff7a1a' : '#ffd36b'; g.beginPath(); g.moveTo(-58, -5); g.lineTo(-82 - Math.random() * 14, 0); g.lineTo(-58, 5); g.fill();
    g.fillStyle = j[5] ? '#c9a227' : '#8e9aa6';
    g.beginPath(); g.moveTo(62, 0); g.lineTo(30, -9); g.lineTo(-58, -8); g.lineTo(-58, 8); g.lineTo(30, 9); g.closePath(); g.fill();
    g.fillStyle = j[5] ? '#a7861c' : '#6f7b86'; g.beginPath(); g.moveTo(14, 0); g.lineTo(-26, -40); g.lineTo(-40, -40); g.lineTo(-24, 0); g.lineTo(-40, 40); g.lineTo(-26, 40); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(-40, -6); g.lineTo(-56, -26); g.lineTo(-62, -26); g.lineTo(-56, -6); g.closePath(); g.fill();
    g.fillStyle = '#7fd4ff'; g.beginPath(); g.ellipse(30, -6, 14, 5, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  },
  drawUfo(g, u, st) {
    const [x, y, state, lift, taps, need] = u;
    if (state === 1) {
      // tractor beam: translucent so it never hides the fight
      const p = st && st.auth && st.ufo ? this.ufoTargetPt(st.ufo.tgt) : null, by = p ? p[1] + 60 : y + 300;
      const gr = g.createLinearGradient(0, y, 0, by); gr.addColorStop(0, 'rgba(140,255,170,.35)'); gr.addColorStop(1, 'rgba(140,255,170,.05)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(x - 30, y + 14); g.lineTo(x + 30, y + 14); g.lineTo(x + 110, by); g.lineTo(x - 110, by); g.closePath(); g.fill();
    }
    g.save(); g.translate(x, y); g.rotate(Math.sin(performance.now() / 300) * 0.06);
    g.fillStyle = 'rgba(160,230,255,.85)'; g.beginPath(); g.ellipse(0, -16, 36, 30, 0, Math.PI, 0); g.fill();
    g.fillStyle = '#9aa3ad'; g.beginPath(); g.ellipse(0, 0, 90, 24, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#6c757e'; g.beginPath(); g.ellipse(0, 8, 58, 12, 0, 0, Math.PI * 2); g.fill();
    const t = performance.now() / 150; for (let i = 0; i < 7; i++) { g.fillStyle = (Math.floor(t) + i) % 2 ? '#ffe45c' : '#ff5ca8'; g.beginPath(); g.arc(-72 + i * 24, 2, 6, 0, Math.PI * 2); g.fill(); }
    g.restore();
    if (state <= 1 && need) {
      g.save(); g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.arc(x, y - 4, 112, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = '#8bff9e'; g.beginPath(); g.arc(x, y - 4, 112, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, taps / need)); g.stroke();
      g.font = `900 30px ${FD()}`; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = '#000'; g.fillStyle = '#fff'; const txt = `¡Tóquenlo! ${taps}/${need}`; const tx = Math.max(190, Math.min(KJ.W - 190, x)); g.strokeText(txt, tx, y + 150); g.fillText(txt, tx, y + 150);
      g.restore();
    }
    void lift;
  },
  drawChick(g, c, px = 46) { const sp = this.sprite('🐤', px); g.save(); g.translate(c[0], c[1]); g.scale(c[2] > 0 ? -1 : 1, 1); g.drawImage(sp, -sp.width / 2, -sp.height * 0.85); g.restore(); },
  drawBooms(g, booms) {
    for (const b of booms) {
      const a = b.t / 0.7, rx = b.r * (1.1 - a * 0.55), ry = Math.min(KX.BOOM_RY, rx * 0.45), cy = b.y - ry * 0.7;
      const gg = g.createRadialGradient(b.x, cy, 4, b.x, cy, rx);
      gg.addColorStop(0, `rgba(255,255,220,${a})`); gg.addColorStop(0.35, `rgba(255,170,40,${a * 0.9})`); gg.addColorStop(1, 'rgba(255,60,20,0)');
      g.save(); g.translate(b.x, cy); g.scale(1, ry / rx); g.translate(-b.x, -cy); g.fillStyle = gg; g.beginPath(); g.arc(b.x, cy, rx, 0, Math.PI * 2); g.fill(); g.restore();
    }
  },
  drawPops(g, pops) {
    for (const p of pops) { g.save(); g.globalAlpha = Math.min(1, p[3] * 2); g.font = `900 34px ${FD()}`; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = '#000'; g.fillStyle = '#8bff9e'; const yy = p[1] - (1 - p[3]) * 40; g.strokeText(p[2], p[0], yy); g.fillText(p[2], p[0], yy); g.restore(); }
  },
  // everything on the stage between the ground and the debris
  xDraw(g, st, m, ph, dt) {
    const V = st.auth ? this.xView() : (st.xp || {});
    this.drawPuddles(g, V.pud || []);
    this.drawCoins(g, st.coins, []);
    const items = [];
    for (const b of st.ground || []) items.push({ y: b.y, d: () => this.drawGB(g, b, dt) });
    for (const c of V.cars || []) items.push({ y: c[1], d: () => this.drawCar(g, c, 1) });
    for (const t of V.tanks || []) items.push({ y: t[1], d: () => this.drawTank(g, t) });
    for (const c of V.ch || []) items.push({ y: c[1], d: () => this.drawChick(g, c) });
    for (const k of [st.a, st.b]) items.push({ y: k.y + 1, d: () => this.drawKaiju(g, k, m[k.side].e, playerName(m[k.side].u), 1, ph) });
    items.sort((x, y) => x.y - y.y).forEach(it => it.d());
    // coins also show faintly through the buildings so nobody loses track of them
    g.save(); g.globalAlpha = 0.45; this.drawCoins(g, st.coins, []); g.restore();
    this.drawBooms(g, st.booms);
    for (const s of V.sh || []) { g.fillStyle = '#222'; g.beginPath(); g.arc(s[0], s[1], 7, 0, Math.PI * 2); g.fill(); }
    for (const mi of V.mis || []) { g.save(); g.translate(mi[0], mi[1]); g.rotate(mi[2]); g.fillStyle = '#ffb347'; g.beginPath(); g.moveTo(-14, -4); g.lineTo(-30 - Math.random() * 10, 0); g.lineTo(-14, 4); g.fill(); g.scale(1.5, 1.5); g.fillStyle = '#dfe4ea'; g.fillRect(-14, -4, 28, 8); g.fillStyle = '#d62828'; g.beginPath(); g.moveTo(14, -4); g.lineTo(22, 0); g.lineTo(14, 4); g.fill(); g.restore(); }
    if (ph === 'fight' && V.heli) {
      const [hx, hy, hd] = V.heli, mx = (st.a.x + st.b.x) / 2, my = (st.a.y + st.b.y) / 2;
      g.fillStyle = 'rgba(255,255,200,.07)'; g.beginPath(); g.moveTo(hx - 10, hy + 20); g.lineTo(hx + 10, hy + 20); g.lineTo(mx + 260, my); g.lineTo(mx - 260, my); g.closePath(); g.fill();
      const sp = this.sprite('🚁', 100); g.save(); g.translate(hx, hy + Math.sin(performance.now() / 300) * 6); g.scale(hd > 0 ? -1 : 1, 1); g.drawImage(sp, -sp.width / 2, -sp.height / 2); g.restore();
    }
    for (const j of V.jets || []) this.drawJet(g, j);
    if (V.ufo) this.drawUfo(g, V.ufo, st);
    if (st.fxTxt) { g.save(); g.globalAlpha = Math.min(1, st.fxTxt.t * 2); g.font = `900 52px ${FD()}`; g.textAlign = 'center'; g.lineWidth = 8; g.strokeStyle = '#000'; g.fillStyle = '#ffb02e'; g.strokeText(st.fxTxt.txt, st.fxTxt.x, st.fxTxt.y); g.fillText(st.fxTxt.txt, st.fxTxt.x, st.fxTxt.y); g.restore(); }
    this.drawPops(g, V.pops || []);
  },
  xTicker(g, tnow) {
    const st = this.st, V = st.auth ? { nw: [st.news.txt, st.news.t] } : (st.xp || {}), nw = V.nw; if (!nw || !nw[0]) return;
    const H = 44, y = KJ.H - H;
    g.save(); g.fillStyle = 'rgba(10,10,20,.85)'; g.fillRect(0, y, KJ.W, H);
    g.font = `800 24px ${FB()}`; g.textBaseline = 'middle';
    const lw = 210; g.save(); g.beginPath(); g.rect(lw, y, KJ.W - lw, H); g.clip();
    const tw = g.measureText(nw[0]).width, span = KJ.W - lw + tw + 60, off = ((tnow - nw[1]) / 1000 * 170) % span;
    g.fillStyle = '#fff'; g.fillText(nw[0], KJ.W - off, y + H / 2 + 1); g.restore();
    g.fillStyle = '#d62828'; g.fillRect(0, y, lw, H); g.fillStyle = '#fff'; g.font = `900 24px ${FD()}`; g.textAlign = 'center'; g.fillText('ÚLTIMA HORA', lw / 2, y + H / 2 + 1);
    g.restore();
  },

  /* ---------- phone ---------- */
  phoneGround(seed) { if (!this._pg || this._pg.seed !== seed) this._pg = { seed, list: this.genGround(seed) }; return this._pg.list; },
  xPhoneGround(g, m, x) {
    const list = this.phoneGround(m.seed || 1); this.applyGb(list, x.gb);
    for (const b of list) b.lift = 0;
    if (x.ufo && x.ufo[2] === 1 && x.ufo[6] === 'gb' && list[x.ufo[7]]) list[x.ufo[7]].lift = x.ufo[3];
    this.drawPuddles(g, x.pud || []);
    for (const b of list.slice().sort((a, c) => a.y - c.y)) this.drawGB(g, b, 1 / 30);
  },
  xPhoneAir(g, x) {
    for (const t of x.tanks || []) this.drawTank(g, t);
    for (const c of x.ch || []) this.drawChick(g, c, 70);
    for (const s of x.sh || []) { g.fillStyle = '#222'; g.beginPath(); g.arc(s[0], s[1], 10, 0, Math.PI * 2); g.fill(); }
    // jets move fast, so the phone extrapolates them from the last update
    const age = x.t ? Math.min(0.4, Math.max(0, (DB.now() - x.t) / 1000)) : 0;
    for (const j of x.jets || []) this.drawJet(g, j[3] ? j : [j[0] + j[2] * 560 * age, j[1], j[2], 0, 0, j[5]]);
    if (x.ufo) this.drawUfo(g, x.ufo, null);
    this.drawPops(g, x.pops || []);
  },
  async buyAir(to) {
    const m = this.meta(); if (!m || this.phase(m) !== 'fight' || this.side(m, DB.uid)) return;
    const P = this.ph; if (P && P.airAt && performance.now() - P.airAt < 20000) return toast('Los jets todavía están cargando combustible');
    const cost = KX.AIR_COST; if (coinsOf(DB.uid) < cost) return toast('No te alcanza para los jets');
    if (P) P.airAt = performance.now();
    await DB.set('ledger/' + newId(), { u: DB.uid, amt: -cost, why: 'Batalla de Kaijus: apoyo aéreo', t: DB.now() });
    await DB.set('kair/' + newId(), { u: DB.uid, to, amt: cost, t: DB.now() });
    toast(`Jets en camino contra ${playerName(m[to].u)}. Tus ${cost} monedas caen sobre la ciudad`);
  }
});

Object.assign(SFX, {
  ufo() { if (!this.on || !this.ctx) return; const t = this.ctx.currentTime, out = this._out(0); for (let i = 0; i < 6; i++) this._ping(500 + (i % 2) * 260, t + i * 0.09, 0.12, 0.18, out); }
});
