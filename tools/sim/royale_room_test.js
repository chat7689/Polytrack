// Storm Royale: whole rounds played by script between test copies of the game
// in one page (see royale_room.js, which makes the page). In the page's console:
//   await runAll()     scenario(), defences() and fit(), each in a fresh room; returns PASS/FAIL lines
// scenario(): three games in a room; the countdown in step; a stopped car is caught
//   and is out everywhere within a second, then watches; messages that are not from
//   the game they name are refused; the last car wins with the same order everywhere;
//   Again; a late joiner watches; a game that goes silent is dropped; the host leaves
//   mid-round; the new host starts the next round; alone in the room is a practice.
// defences(): a game changed so that it never says it is out is put out by the others.
//   (How long a game that lies about its place can keep a round going is a sum:
//   node tools/sim/royale_check.js prints it.)
// fit(): the room's screen with eight drivers, the Race screen and the strip of names
//   on the road, measured at 1366x768, 1280x720 and 1024x768.
window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
window.errs = [];
window.W = [];
window.NAMES = ['Ana', 'Ben<b>x', 'Cy', 'Dee', 'Eli'];          // (one with markup in it: names must be shown as text)
window.SKEW = [0, 1700, -900, 400, -2500];                      // how wrong each game's own date is, ms
window.tick = (n, each) => {
  for (let k = 0; k < n; k++) {
    SRV.t += 1000 / 30; HUB.pump();
    for (const w of W) { if (w.DEAD) continue; drive(w); w.T.Game.frame(1 / 30); }
    if (each) each(k);
  }
};
// a simple driver: full throttle, steering at a point ahead on the road (mode 'stop': hands off)
window.drive = (w) => {
  const T = w.T, g = T.Game, I = T.Input;
  I.down.clear();
  if (!w.mode || w.mode === 'stop' || g.state !== 'play' || !g.course || g.runKind !== 'royale' || T.Royale.watching) return;
  const P = g.course.path, cum = g.course.cum;
  let j = g.pathIdx;
  while (j < P.length - 1 && cum[j] - cum[g.pathIdx] < 24) j++;
  const car = g.car;
  let e = Math.atan2(P[j].x - car.pos.x, P[j].z - car.pos.z) - car.heading;
  while (e > Math.PI) e -= 2 * Math.PI;
  while (e < -Math.PI) e += 2 * Math.PI;
  const v = car.vel.length();
  if (!(v > 46 || (Math.abs(e) > 0.2 && v > 30))) I.down.add('KeyW');
  if (e > 0.03) I.down.add('KeyA'); else if (e < -0.03) I.down.add('KeyD');
};
window.addClient = async () => {
  const i = W.length, f = add(i);
  await new Promise((r) => { f.onload = r; });
  for (let k = 0; k < 100 && !(f.contentWindow.T && f.contentWindow.BOOTED !== undefined); k++) await sleep(100);
  const w = f.contentWindow;
  w.addEventListener('error', (e) => errs.push(i + ': ' + e.message));
  const ce = w.console.error;
  w.console.error = (...a) => { errs.push(i + ' console: ' + a.map(String).join(' ').slice(0, 300)); ce.apply(w.console, a); };
  w.T.stub(NAMES[i], 'uid0000' + i + 'abcdef', SKEW[i]);
  W.push(w);
  return w;
};
window.settle = async (n) => { for (let k = 0; k < (n || 3); k++) { await sleep(40); tick(4); } };
window.room = async (n) => {
  for (let i = 0; i < n; i++) await addClient();
  W[0].T.Multi.open('sr'); await W[0].T.Multi.create(); await settle();
  const code = W[0].T.Multi.code;
  for (let i = 1; i < n; i++) { W[i].T.Multi.open('sr'); await W[i].T.Multi.join(code); await settle(); }
  await settle(4);
  return code;
};
window.join = async (w) => { w.T.Multi.open('sr'); await w.T.Multi.join(W.find((x) => x.T.Multi.code).T.Multi.code); await settle(4); };
window.key = (i) => W[i].T.Multi.key;
window.fakeX = () => Array.from({ length: 64 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
window.outs = (w) => { const R = w.T.Royale.R; return Object.values(R.racers).map((r) => r.n + ':' + (r.out ? r.out.why + '@' + r.out.t.toFixed(1) + '/' + r.out.d : 'in')).join(' '); };
window.runUntil = (cond, max) => { let n = 0; while (n < (max || 6000) && !cond()) { tick(15); n += 15; } return n; };
window.reset = () => { for (const f of F) f.remove(); F.length = 0; W.length = 0; HUB.rooms = {}; HUB.q = []; SRV.hosts = {}; errs.length = 0; for (const k in CALLS) delete CALLS[k]; };
const reporter = () => { const rep = []; return { rep, ok: (name, pass, detail) => rep.push((pass ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? ' :: ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')) }; };
const text = (w, id) => w.document.getElementById(id).textContent;
const prompt = (w) => (w.document.getElementById('hPrompt').classList.contains('on') ? text(w, 'hPrompt') : '');

window.scenario = async () => {
  const { rep, ok } = reporter();
  const code = await room(3), topic = 'mp-' + code;
  ok('room: three in, host Ana, set to Storm Royale', W.every((w) => w.T.Multi.list().length === 3 && w.T.Multi.host().n === 'Ana' && w.T.Multi.kind() === 'sr'));
  ok('each game measured how far its date is from the server\'s', W.every((w, i) => Math.abs(w.T.Royale.off + SKEW[i]) < 5), W.map((w) => w.T.Royale.off));
  // ---------------- round 1
  W[0].mode = 'go'; W[1].mode = 'stop'; W[2].mode = 'go';
  await W[0].T.Multi.start(); tick(4);
  ok('r1: same road on every game', new Set(W.map((w) => w.T.Royale.R.seed)).size === 1, W[0].T.Royale.R.seed);
  ok('r1: GO at the same instant on every game', new Set(W.map((w) => Math.round(w.T.Royale.R.go))).size === 1, W.map((w) => +(w.T.Royale.R.go - SRV.t).toFixed(1)));
  const seen = W.map(() => []);
  tick(170, () => W.forEach((w, i) => { const t = prompt(w), L = seen[i]; if (!L.length || L[L.length - 1][1] !== t) L.push([Math.round(SRV.t), t]); }));
  ok('r1: countdown 3, 2, 1, GO on the same frames everywhere', JSON.stringify(seen[0].slice(1)) === JSON.stringify(seen[1].slice(1)) && JSON.stringify(seen[0].slice(1)) === JSON.stringify(seen[2].slice(1)) && /3\|2\|1\|\|GO!/.test(seen[0].map((x) => x[1]).join('|')),
    seen[0].map((x) => x[1]).join('|'));
  tick(150);
  // messages that are not from the game they name
  const r = W[0].T.Royale.R.r;
  const allIn = () => W.every((w) => Object.values(w.T.Royale.R.racers).every((x) => !x.out));
  HUB.inject(topic, 'ro', { r, k: key(0), t: W[0].T.Royale.T(), d: 100, why: 'storm', x: fakeX() }, W[0].T.ch);
  ok('an "out" for another player with a made-up code is refused', allIn());
  HUB.inject(topic, 'ro', { r, k: key(0), t: W[0].T.Royale.T(), d: 100, why: 'storm', x: W[1].T.Royale.chain[W[1].T.Royale.ci - 1] }, W[0].T.ch);
  ok('an "out" for another player with the sender\'s own code is refused', allIn());
  HUB.inject(topic, 'rb', { r, k: key(0), t: W[0].T.Royale.T(), d: -500, f: 0, x: fakeX() }, W[0].T.ch);
  ok('a beat putting another player behind the storm is refused', allIn());
  HUB.inject(topic, 'rp', { r, k: key(0), t: W[0].T.Royale.T(), p: [0, 1, -400], q: [0, 0, 0, 1], v: [0, 0, 0], d: -400, b: 0 }, W[0].T.ch); tick(3);
  ok('an unsigned position behind the storm moves a ghost and nothing else', allIn());
  HUB.inject(topic, 'rf', { r, k: key(0), j: 1, x: fakeX() }, W[0].T.ch);
  ok('a flare in another player\'s name is refused', W.every((w) => w.T.Royale.R.nf === 0));
  HUB.inject(topic, 'rs', { r: 'zzzz9999', at: SRV.now() + 5000, ks: [key(1)], k: key(1), x: fakeX(), w: { [key(1)]: 50 } }, null);
  HUB.inject(topic, 'rw', { r, k: key(1), x: fakeX() }, null);
  ok('a start from someone who is not the host, and a made-up "win", change nothing', W.every((w) => w.T.Royale.R.r === r && !w.T.Royale.R.done && !Object.keys(w.T.Royale.wins).length));
  // Ben never moved: the storm takes him
  let tOwn = 0;
  const tSeen = [0, 0];
  let n = 0;
  while (n++ < 900 && !(tOwn && tSeen[0] && tSeen[1])) { tick(1); const o = (i) => W[i].T.Royale.R.racers[key(1)].out; if (o(1) && !tOwn) tOwn = SRV.t; if (o(0) && !tSeen[0]) tSeen[0] = SRV.t; if (o(2) && !tSeen[1]) tSeen[1] = SRV.t; }
  ok('r1: a stopped car is caught, and is out on every game within a second', tOwn && tSeen.every((t) => t && t - tOwn < 1000), { caughtAtT: +W[1].T.Royale.R.racers[key(1)].out.t.toFixed(2), msLaterOnTheOthers: tSeen.map((t) => Math.round(t - tOwn)) });
  ok('r1: the OUT moment', /OUT · 3rd of 3/.test(prompt(W[1])), prompt(W[1]));
  tick(120);
  const lead = W[1].T.Royale.target();
  ok('r1: the car that is out watches the leader (camera on its ghost, its own car hidden)', W[1].T.Royale.watching && /^Watching /.test(prompt(W[1])) && W[1].T.Game.car.pos.distanceTo(W[1].T.Game.extraSpecMeshes[lead.slot].mesh.position) < 0.5 && !W[1].T.Game.car.mesh.visible,
    { prompt: prompt(W[1]), strip: text(W[1], 'mpStand') });
  ok('r1: names are shown as text on the strip', W[0].document.getElementById('mpStand').innerHTML.includes('Ben&lt;b&gt;x') && !W[0].document.getElementById('mpStand').querySelector('li b'));
  W[1].T.Input.taps.add('Space'); tick(2);
  ok('r1: Space goes to the next car', W[1].T.Royale.target().k !== lead.k, prompt(W[1]));
  runUntil(() => W[0].T.Royale.T() > 30); W[2].mode = 'stop';
  runUntil(() => W.every((w) => w.T.Royale.R.done), 3000);
  ok('r1: the last car wins, with the same order on every game', new Set(W.map((w) => w.T.Royale.last.rows.map((x) => x.n).join('>') + '|' + w.T.Royale.last.win)).size === 1 && W[0].T.Royale.last.win === key(0), W[0].T.Royale.last.rows.map((x) => x.n).join(' > '));
  tick(3);
  ok('r1: the winner sees YOU WIN, the others the winner\'s name', prompt(W[0]) === 'YOU WIN' && prompt(W[1]) === 'ANA WINS', W.map(prompt));
  ok('r1: one storm: the same flares taken on every game', new Set(W.map((w) => w.T.Royale.R.nf)).size === 1, { flares: W[0].T.Royale.R.nf, outs: outs(W[0]) });
  runUntil(() => W.every((w) => w.T.Game.state === 'multi'), 600); await settle(3);
  ok('r1: back in the room: the tally beside the name, "Again" for the host, "Ready" for the others', W.every((w) => w.T.Game.state === 'multi' && /Ana.*1 win/.test(w.document.getElementById('mpPlayers').children[0].textContent)) && /^Again/.test(text(W[0], 'bMpStart')) && !W[1].document.getElementById('bSrReady').hidden,
    { results: text(W[1], 'mpResList'), start: text(W[0], 'bMpStart') });
  ok('r1: nothing of the round left on the road screen', W.every((w) => w.document.getElementById('mpStand').hidden && w.document.getElementById('hEscape').hidden && !w.T.Escape.on && !w.T.Escape.royale));
  // ---------------- round 2: Again, a late joiner, a dead connection, the host leaving
  const dee = await addClient();
  W[1].T.Royale.ready(); await settle(2);
  ok('ready shows in the room', /1 of 2 ready/.test(text(W[0], 'srReadyN')), text(W[0], 'srReadyN'));
  const seed1 = W[0].T.Royale.R.seed;
  W[0].mode = W[1].mode = W[2].mode = W[3].mode = 'go';
  await W[0].T.Multi.start(); tick(4);
  ok('r2 (Again): a clean round on a new road', W.slice(0, 3).every((w) => { const R = w.T.Royale.R; return R.seed !== seed1 && R.nf === 0 && !Object.values(R.racers).some((x) => x.out) && w.T.Escape.flares === 0 && w.T.Royale.T() < -4; }), { seed: W[0].T.Royale.R.seed });
  runUntil(() => W[0].T.Royale.T() > 8);
  await join(dee); tick(90);
  ok('r2: someone who joins mid-round watches it', dee.T.Game.state === 'play' && dee.T.Royale.watching && dee.T.Royale.R.late && !dee.T.Royale.R.mine && !dee.T.Game.car.mesh.visible, prompt(dee));
  W[2].DEAD = true; W[2].T.ch.mute = true; W[2].T.ch.deaf = true;        // Cy's connection dies: nothing more from it, its room entry stays
  const deadT = W[0].T.Royale.T();
  runUntil(() => [0, 1, 3].every((i) => W[i].T.Royale.R.racers[key(2)].out), 600);
  ok('r2: a game that goes silent is dropped (and only it), on every game, the late joiner\'s too', [0, 1, 3].every((i) => { const R = W[i].T.Royale.R; return R.racers[key(2)].out && R.racers[key(2)].out.why === 'gone' && !R.racers[key(0)].out && !R.racers[key(1)].out; }),
    { silentFromT: +deadT.toFixed(1), droppedByT: +W[0].T.Royale.T().toFixed(1), lateJoinerSees: outs(dee) });
  runUntil(() => W[0].T.Royale.T() > 25);
  await W[0].T.Multi.leave(); tick(6); await settle(2);
  ok('r2: the host leaves mid-round: they are out, the room passes on, the round ends cleanly', [1, 3].every((i) => W[i].T.Royale.R.done && W[i].T.Royale.last.win === key(1) && W[i].T.Multi.host().n === NAMES[1]) && W[1].T.Multi.kind() === 'sr',
    { ben: outs(W[1]), dee: outs(dee) });
  ok('r2: the game that left is at the room entry with nothing running', W[0].T.Game.state === 'multi' && !W[0].T.Escape.on && !W[0].T.Royale.R && !W[0].document.getElementById('mpEntry').hidden);
  runUntil(() => [1, 3].every((i) => W[i].T.Game.state === 'multi'), 600); await settle(3);
  ok('r2: the late joiner saw the same result', dee.T.Royale.last.rows.map((x) => x.n).join('>') === W[1].T.Royale.last.rows.map((x) => x.n).join('>'), text(dee, 'mpResList'));
  // ---------------- round 3: the new host starts it; the late joiner is in
  W[1].mode = 'go'; W[3].mode = 'stop';
  HUB.leave(W[2].T.ch); tick(4); await settle(2);                         // (the real server drops a dead connection's room entry)
  await W[1].T.Multi.start(); tick(4);
  ok('r3: the new host starts a round with the late joiner in it', [1, 3].every((i) => W[i].T.Royale.R && !W[i].T.Royale.R.done && W[i].T.Royale.R.mine && W[i].T.Royale.R.n === 2), { n: W[1].T.Royale.R.n });
  runUntil(() => [1, 3].every((i) => W[i].T.Royale.R.done), 1500);
  ok('r3: the same winner on both, and the tally counts on', [1, 3].every((i) => W[i].T.Royale.last.win === key(1)) && W[1].T.Royale.wins[key(1)] === 2, { tally: W[1].T.Royale.wins[key(1)], dee: outs(dee) });
  runUntil(() => [1, 3].every((i) => W[i].T.Game.state === 'multi'), 600); await settle(3);
  // ---------------- alone: a practice
  await dee.T.Multi.leave(); tick(6); await settle(2);
  const lab = text(W[1], 'bMpStart');
  W[1].mode = 'stop';
  await W[1].T.Multi.start(); tick(4);
  runUntil(() => W[1].T.Royale.R.done, 1500);
  ok('alone in the room: a practice, which adds nothing to the tally', /^Practice/.test(lab) && W[1].T.Royale.last.practice && W[1].T.Royale.wins[key(1)] === 2, lab);
  // ---------------- the room set back to an ordinary race still races
  runUntil(() => W[1].T.Game.state === 'multi', 600); await settle(2);
  W[1].T.Multi.setKind(''); await settle(2);
  W[1].T.Multi.start(); tick(10);
  ok('a room set back to Race runs an ordinary race', W[1].T.Game.state === 'play' && W[1].T.Game.runKind === 'multi' && W[1].T.Multi.racing && !W[1].T.Escape.on, text(W[1], 'mpTitle'));
  W[1].T.Multi.forfeit(); tick(5); await settle(2);
  ok('no errors in any game', !errs.length, errs);
  // (get_notice is the game's own look for an owner's notice, whatever the screen)
  ok('the only calls to the server: the clock and the room\'s host (nothing that pays or saves)', Object.keys(CALLS).every((k) => ['play_status', 'room_host', 'room_close', 'get_notice'].includes(k)), CALLS);
  return rep;
};

window.defences = async () => {
  const { rep, ok } = reporter();
  await room(3);
  // Cy's game is changed so that it never says it is out (it sits still, and its beats say where it is)
  W[2].T.Escape.caught = () => {}; W[2].T.Royale.myOut = () => {};
  W[0].mode = 'go'; W[1].mode = 'stop'; W[2].mode = 'stop';
  await W[0].T.Multi.start(); tick(4);
  runUntil(() => [0, 1].every((i) => W[i].T.Royale.R.racers[key(2)].out), 1200);
  const o = W[0].T.Royale.R.racers[key(2)].out, ob = W[0].T.Royale.R.racers[key(1)].out;
  ok('a game that never says it is out is put out by the others at its next beat behind the storm', !!o && o.why === 'storm' && o.t < ob.t + SR_BEAT() + 2 && [0, 1].every((i) => W[i].T.Royale.R.racers[key(2)].out),
    { honestCarCaughtAtT: ob && +ob.t.toFixed(1), putOutAtT: o && +o.t.toFixed(1) });
  runUntil(() => [0, 1].every((i) => W[i].T.Royale.R.done), 300);
  ok('and the round ends with the honest winner', [0, 1].every((i) => W[i].T.Royale.last.win === key(0)), outs(W[0]));
  ok('no errors', !errs.length, errs);
  return rep;
};
const SR_BEAT = () => W[0].T.SR.beat;

window.fit = async () => {
  const { rep, ok } = reporter();
  await room(3);
  const w = W[0], f = F[0], d = w.document, T = w.T, topic = 'mp-' + T.Multi.code;
  // five more room entries, with the widest names
  const mine = JSON.parse(HUB.room(topic).pres[T.Multi.key]);
  for (let k = 0; k < 5; k++) HUB.room(topic).pres['fakeuser' + k + 'abc'] = JSON.stringify(Object.assign({}, mine, { k: 'fakeuser' + k + 'abc', n: 'WWWWWWWWWWWWWWW' + k, j: mine.j + 1000 + k, rd: 1, st: 'lobby', sr: null }));
  HUB.syncAll(topic); tick(4); await settle(2);
  const keys = T.Multi.list().map((p) => p.k);
  keys.forEach((k, n) => { T.Royale.wins[k] = 8 - n; });
  T.Royale.last = { r: 'x', n: 8, win: keys[0], practice: false, T: 120, rows: T.Multi.list().map((p, n) => ({ k: p.k, n: p.n, c1: p.c1, d: 5000, out: n ? { t: 130 - n * 9, d: 6000 - n * 500, why: n === 7 ? 'gone' : n === 6 ? 'quit' : 'storm' } : null })) };
  const SIZES = [[1366, 768], [1280, 720], [1024, 768]];
  for (const [vw, vh] of SIZES) {
    f.style.width = vw + 'px'; f.style.height = vh + 'px';
    await sleep(60);
    const measure = (name, layerId) => {
      const L = d.getElementById(layerId), P = L.querySelector('.panel'), r = P.getBoundingClientRect(), de = d.documentElement;
      ok(name + ' fits ' + vw + 'x' + vh + ' without scrolling', r.bottom <= w.innerHeight + 0.5 && r.top >= -0.5 && r.right <= w.innerWidth + 0.5 && r.left >= -0.5 && P.scrollHeight <= P.clientHeight + 1 && L.scrollHeight <= L.clientHeight + 1 && de.scrollHeight <= w.innerHeight + 1,
        'panel ' + Math.round(r.top) + ' to ' + Math.round(r.bottom) + ' of ' + w.innerHeight);
    };
    T.Game.state = 'multi'; T.UI.show('multi'); T.Multi.render();
    measure('the room (eight drivers, results, tallies)', 'multi');
    ok('  no driver row is cut off at ' + vw, Math.max(...[...d.querySelectorAll('#mpPlayers li')].map((li) => li.scrollWidth - li.clientWidth)) <= 0 && d.getElementById('mpPlayers').children.length === 8 && d.getElementById('mpResList').children.length === 8);
    T.Modes.open();
    await sleep(30);
    measure('the Race screen (four cards; without the server\'s Pot and Escape cards)', 'modes');
    ok('  the four cards are in one row, no taller than the three were (150 px) at ' + vw, new Set([...d.querySelectorAll('.modeCard')].map((c) => Math.round(c.getBoundingClientRect().top))).size === 1 && d.querySelector('.modeGrid').getBoundingClientRect().height <= 150.5,
      Math.round(d.querySelector('.modeGrid').getBoundingClientRect().height) + ' px');
  }
  // the road screen during a round, with eight names on the strip
  T.Game.state = 'multi'; T.UI.show('multi'); T.Multi.render();
  for (const k of Object.keys(HUB.room(topic).pres)) if (/^fakeuser/.test(k)) delete HUB.room(topic).pres[k];
  HUB.syncAll(topic); tick(4); await settle(2);
  T.Royale.wins = {}; T.Royale.last = null;
  W.forEach((x) => { x.mode = 'go'; });
  await T.Multi.start(); tick(260);
  const R = T.Royale.R;
  for (let n = 3; n < 8; n++) { const k = 'fakeuser' + n + 'abc'; R.racers[k] = { k, n: 'WWWWWWWWWWWWWWW' + n, c1: 0x33aa66, c2: 0x222222, buf: [], d: 300, pd: 300, t: 5, beat: T.Royale.clock() + 1e9, out: n % 3 ? null : { t: 4, d: 100, why: 'storm' }, slot: -1 }; }
  R.n = 8;
  for (const [vw, vh] of SIZES) {
    f.style.width = vw + 'px'; f.style.height = vh + 'px';
    await sleep(60);
    w.dispatchEvent(new w.Event('resize'));
    T.Escape.mapSize(); T.Royale.hud(true);
    d.getElementById('hEscCard').hidden = false; d.getElementById('hEscCard').classList.add('on');
    const rect = (id) => { const e = d.getElementById(id); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width && r.height ? r : null; };
    const A = rect('mpStand'), hits = [];
    for (const id of ['hEscape', 'escMap', 'hEscCard', 'hEscMis', 'hPrompt', 'hKeys', 'tele', 'hNum', 'hName']) {
      const B = rect(id);
      if (B && !(B.right <= A.left || B.left >= A.right || B.bottom <= A.top || B.top >= A.bottom)) hits.push(id);
    }
    ok('on the road at ' + vw + 'x' + vh + ': the strip of eight names is on screen, clear of the rest of the HUD, no name cut', A.bottom <= w.innerHeight && A.right <= w.innerWidth && !hits.length && d.querySelectorAll('#mpStand li').length === 8 &&
      Math.max(...[...d.querySelectorAll('#mpStand li')].map((li) => li.scrollWidth)) <= d.querySelector('#mpStand ol').clientWidth, { strip: [A.left, A.top, A.right, A.bottom].map(Math.round), overlaps: hits });
  }
  ok('no errors', !errs.length, errs);
  return rep;
};

window.runAll = async () => {
  let all = [];
  for (const [name, fn] of [['scenario', scenario], ['defences', defences], ['fit', fit]]) {
    reset();
    try { all = all.concat((await fn()).map((x) => x.replace(/^(PASS|FAIL) /, '$1 ' + name + ': '))); } catch (e) { all.push('FAIL ' + name + ' threw: ' + e.message + ' ' + String(e.stack || '').slice(0, 300)); }
  }
  reset();
  all.push(all.filter((x) => /^PASS/.test(x)).length + ' passed, ' + all.filter((x) => /^FAIL/.test(x)).length + ' failed');
  return all;
};
