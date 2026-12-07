// Escape in a test copy of the game, with a stand-in for the server, for
// checking it by eye and by number. Load it into a test copy in the browser
// (it needs window.T with Game, App, UI, Escape, EscTime, ESC, Modes, Cloud,
// Records, Autopilot, Daily, CAR, THREE: see CLAUDE.md, "Test copies"; the
// copy must have SUPABASE.enabled false so nothing reaches the real server),
// served by tools/serve.js:
//   const s = document.createElement('script'); s.src = '/tools/sim/escape_view.js'; document.head.appendChild(s);
//   EV.stub({ day: '20270104' })   a signed-in player and a server that answers escape_today,
//                                  start_escape and finish_escape (the real rules are tested in
//                                  tools/db/escape.test.mjs: this one only feeds the screens)
//   await EV.start()               the day's road, loaded; EV.launch() sets the test driver off
//   EV.drive(20)                   20 s of game time by hand (the pane hardly runs frames itself)
//   EV.until((e) => e.me > 1500)   drive until something is true (or 240 s)
//   EV.shot('a.jpg')               the view with the storm's streaks and the map drawn over it
//   EV.at(1480, 'b.jpg', { back: 30, up: 12 })   the car set d metres along, seen from behind
//   EV.state()                     the run's numbers and what the HUD says
// Pictures are saved into tools/shots/.
window.EV = {
  W: 1280, H: 720, S: null,
  missions(seed, off) {
    const h = (k) => T.EscTime.h(seed, k);
    return [{ k: 'reach', n: [2000, 2500, 3000][h(101) % 3], pay: 30 },
      [{ k: 'refills', n: 3, pay: 30 }, { k: 'flares', n: 2, pay: 30 }, { k: 'shields', n: 1, pay: 30 }][h(102) % 3],
      { k: 'clean', n: ((h(103) % 2) + off) % 4, pay: 40 }];
  },
  stub(o) {
    o = o || {};
    // (the page's own frame loop stops here: every step is taken by hand, so the numbers repeat)
    this.q = [];
    window.requestAnimationFrame = (fn) => { this.q.push(fn); return this.q.length; };
    // (in a pane that is not in front, CSS animations stand still: the flashes are left out, and
    // EV.card(true) holds the region card on screen for a picture)
    const st = document.createElement('style');
    st.textContent = '#flash,.boostFlash{animation:none!important;opacity:0!important}.toast{display:none!important}body.evCard .heCard.on{animation:none!important;opacity:1!important}body:not(.evCard) .heCard{display:none!important}';
    document.head.appendChild(st);
    const C = T.Cloud, E = T.EscTime, day = o.day || T.Daily.clock().day, seed = E.seedOf(day), off = E.off(seed);
    const S = this.S = { day, seed, off, credits: 0, bits: 0, best: o.best || 0, mine: o.mine || 0, balance: 500, xp: 120, pass: 7, calls: [], run: 0, open: 0, legacy: !!o.legacy,
      top: o.top || [{ uid: 'u1', name: 'tobe', m: 2040 }, { uid: 'u2', name: 'Sam', m: 1180 }, { uid: 'u3', name: '<b>Zed</b>&co', m: 760 }],
      ms: this.missions(seed, off) };
    const board = () => {
      const rows = S.top.filter((r) => r.uid !== 'me').concat(S.mine ? [{ uid: 'me', name: 'Tester', m: S.mine }] : []).sort((a, b) => b.m - a.m);
      return { rows, rank: S.mine ? rows.findIndex((r) => r.uid === 'me') + 1 : rows.length + 1 };
    };
    const missing = (name) => Object.assign(new Error('Could not find the function public.' + name), { code: 'PGRST202' });
    C.on = true; C.user = { uid: 'me', email: 'tester@x' }; C.profile = { display_name: 'Tester' };
    T.Records.credits = S.balance;
    C.rpc = async (name, a) => {
      S.calls.push([name, a ? JSON.parse(JSON.stringify(a)) : null]);
      if (name === 'escape_today' && !S.legacy) {
        const b = board();
        return { day, seed, off, missions: S.ms.map((m, k) => Object.assign({}, m, { done: !!((S.bits >> k) & 1) })), top: b.rows.slice(0, 10), mine: S.mine || null, rank: b.rank,
          all: b.rows.slice(0, 10), best: S.best || null, credits: S.credits, cap: 60, km: 3 };
      }
      if (name === 'start_escape') {
        if (!S.legacy && a.p_day !== day) return { ok: false, error: 'day', day };
        S.open = ++S.run;
        return { ok: true, run: 'run-' + S.run, day, seed };
      }
      if (name === 'finish_escape') {
        if (a.p_run !== 'run-' + S.open) return { ok: false, message: 'That run wasn\'t registered.' };
        S.open = 0;
        const m = a.p_meters | 0, st = a.p_stats || {}, xp = Math.floor(m / 100);
        if (S.legacy) { const old = S.best; S.best = Math.max(S.best, m); return { ok: true, best: S.best, improved: m > old, xp: Math.min(xp, 50) }; }
        for (const k of ['refill', 'flare', 'shield']) if ((st[k + 's'] | 0) > E.slots(k, m)) return { ok: false, message: 'That run\'s pickups don\'t fit its distance.' };
        let cl = st.clean | 0;
        for (let i = 0; i < 16; i++) if (((cl >> i) & 1) && m < (i + 1) * T.ESC.region) cl -= 1 << i;
        const kc = Math.min(3 * Math.floor(m / 1000), Math.max(0, 60 - S.credits));
        S.credits += kc;
        let mc = 0;
        const ms = S.ms.map((q, k) => {
          const hit = q.k === 'reach' ? m >= q.n : q.k === 'clean' ? [...Array(16).keys()].some((i) => ((cl >> i) & 1) && (i + off) % 4 === q.n) : (st[q.k] | 0) >= q.n;
          const now = hit && !((S.bits >> k) & 1);
          if (now) { S.bits |= 1 << k; mc += q.pay; }
          return Object.assign({}, q, { done: !!((S.bits >> k) & 1), now });
        });
        const oldBest = S.best, oldMine = S.mine;
        S.best = Math.max(S.best, m); S.mine = Math.max(S.mine, m); S.xp += xp; S.balance += kc + mc;
        if (m >= 1000) S.pass++;
        return { ok: true, day, best: S.best, improved: m > oldBest, day_best: S.mine, day_improved: m > oldMine, rank: board().rank, xp, xp_total: S.xp, credits: kc, credits_today: S.credits,
          cap: 60, missions: ms, mission_credits: mc, earns: true, counted: m >= 1000, pass_runs: m >= 1000 ? S.pass : null, streak: 0, streak_bonus: 0, streak_box: false, balance: S.balance };
      }
      throw missing(name);
    };
    return { day, seed, off, first: T.ESC.REGIONS[off].name, missions: S.ms, surges: E.sched(seed).slice(0, 4) };
  },
  async start() {
    await T.Escape.start();
    const g = T.Game;
    return { state: g.state, length: Math.round(g.course.length), pickups: T.Escape.pickups.map((p) => p.kind[0] + Math.round(p.d)).join(' '), flags: T.Escape.flags.map((f) => f.name + '@' + f.m) };
  },
  /** the test driver sets off (the game's own launch is a key held down) */
  launch() {
    const g = T.Game;
    T.Autopilot.on = true; T.Autopilot.prepare(g.data[g.levelIndex]);
    g.frame(1 / 60);
    if (!T.Escape.live) T.Escape.begin();
    return this.state();
  },
  /** the game stepped by hand; draw: false skips the drawing (much faster for long stretches) */
  drive(sec, draw) {
    const g = T.Game, A = T.App, real = A.render;
    if (draw === false) A.render = () => {};
    try {
      for (let k = 0; k < Math.round(sec * 60); k++) {
        const offs = T.Escape.offs;
        g.frame(1 / 60);
        if (T.Escape.offs !== offs) this.resync();
        if (g.state !== 'play') break;
      }
    } finally { A.render = real; }
    return this.state();
  },
  until(test, max, draw) {
    const g = T.Game, A = T.App, real = A.render;
    if (draw === false) A.render = () => {};
    try {
      for (let k = 0; k < (max || 240) * 60 && g.state === 'play' && !test(T.Escape); k++) {
        const offs = T.Escape.offs;
        g.frame(1 / 60);
        if (T.Escape.offs !== offs) this.resync();
      }
    } finally { A.render = real; }
    return this.state();
  },
  /** (put back on the road: the test driver finds its place again) */
  resync() {
    const F = T.Autopilot.F, p = T.Game.car.pos;
    let b = 0, bd = Infinity;
    for (let k = 0; k < F.length; k++) { const d = F[k].p.distanceToSquared(p); if (d < bd) { bd = d; b = k; } }
    T.Autopilot.idx = b;
  },
  card(on) { document.body.classList.toggle('evCard', !!on); },
  /** lets the page's own frames run for a while (a result screen counts its number up frame by frame) */
  async settle(ms) {
    const end = performance.now() + (ms || 1500);
    while (performance.now() < end) {
      const q = this.q; this.q = [];
      for (const fn of q) { try { fn(performance.now()); } catch (e) { console.warn(e); } }
      await new Promise((r) => setTimeout(r, 16));
    }
  },
  txt(id) { const el = document.getElementById(id); return !el || el.hidden ? null : el.textContent.replace(/\s+/g, ' ').trim(); },
  state() {
    const e = T.Escape, g = T.Game;
    return { state: g.state, t: +e.t.toFixed(1), me: Math.round(e.me), far: Math.round(e.far), storm: Math.round(e.storm), gap: Math.round(e.me - e.storm), speed: +g.car.speed.toFixed(1),
      region: this.txt('hEscRegion'), surge: this.txt('hEscSurge'), msg: this.txt('hEscMsg'), shield: e.shield, refills: e.refills, flares: e.flares, shields: e.shields,
      clean: e.clean, offs: e.offs, look: e.lookKey, card: this.txt('hEscCard'), missions: this.txt('hEscMis') };
  },
  /** the view as the player has it: the 3D picture, the storm's streaks and the map on the right (the HUD's words are in EV.state()) */
  async shot(name, hud) {
    const A = T.App, r = A.renderer;
    r.setPixelRatio(1); r.setSize(this.W, this.H, false);
    A.camera.aspect = this.W / this.H; A.camera.updateProjectionMatrix();
    A.render();
    const c = document.createElement('canvas'); c.width = this.W; c.height = this.H;
    const x = c.getContext('2d');
    x.drawImage(r.domElement, 0, 0);
    if (hud !== false) {
      const ink = document.getElementById('stormInk'), map = document.getElementById('escMap');
      if (ink && !ink.hidden && ink.width) x.drawImage(ink, 0, 0, this.W, this.H);
      if (map && !map.hidden && map.width) { const h = Math.min(600, this.H * 0.76); x.drawImage(map, this.W - 16 - 230, (this.H - h) / 2, 230, h); }
      const e = T.Escape, s = this.state();
      x.font = '800 44px monospace'; x.fillStyle = '#fff'; x.textAlign = 'center';
      x.fillText(s.me + ' m', this.W / 2, 110);
      x.font = '800 20px monospace';
      x.fillText('STORM ' + s.gap + ' m' + (s.region ? '   ' + s.region.toUpperCase() : '') + (e.shield ? '   SHIELD' : ''), this.W / 2, 142);
      if (s.surge) { x.fillStyle = '#ffcf5c'; x.fillText(s.surge, this.W / 2, 172); }
      if (s.msg) { x.fillStyle = '#ffcf5c'; x.fillText(s.msg, this.W / 2, 200); }
    }
    await fetch('/shot?name=' + encodeURIComponent(name), { method: 'POST', body: c.toDataURL('image/jpeg', 0.9) });
    return { calls: r.info.render.calls, tris: r.info.render.triangles };
  },
  /** the car set on the road d metres along, seen from back metres behind, up above and side to its left (no HUD) */
  at(d, name, o) {
    o = Object.assign({ back: 9, up: 3.6, side: 0, ahead: 16, fov: 62 }, o);
    const e = T.Escape, g = T.Game;
    // (the deck itself, from the road's frames: the course path runs a little off it in height)
    let cum = 0, prev = null, P = null;
    for (const st of g.data[g.levelIndex].strips) for (const f of st.frames) {
      if (prev) cum += Math.hypot(f.p[0] - prev[0], f.p[2] - prev[2]);
      prev = f.p;
      if (!P || Math.abs(cum - d) < P.e) P = { x: f.p[0], y: f.p[1], z: f.p[2], h: f.y, e: Math.abs(cum - d) };
    }
    const fx = Math.sin(P.h), fz = Math.cos(P.h), lx = Math.cos(P.h), lz = -Math.sin(P.h);
    g.car.place(new T.THREE.Vector3(P.x, P.y + T.CAR.comHeight + 0.02, P.z), P.h);
    g.car.syncMesh(0);
    e.me = d; e.regionStep();
    const cam = T.App.camera;
    cam.position.set(P.x - fx * o.back + lx * o.side, P.y + o.up, P.z - fz * o.back + lz * o.side); cam.fov = o.fov;
    cam.lookAt(P.x + fx * o.ahead, P.y + 1, P.z + fz * o.ahead);
    T.App.aimLight(new T.THREE.Vector3(P.x, P.y, P.z));
    return this.shot(name, false);
  }
};
