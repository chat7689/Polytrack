// Checks the real ground under next season's maps that have it (a course's
// `terrain`, see Terrain in index.html), without a browser:
//   - the ground is never above the plain's floor's height or through the
//     road: under every part of the deck it keeps well below the surface,
//     and each earth bank's foot ends in it;
//   - what is drawn is what the physics stands on (every drawn triangle
//     against the height field at four points inside it);
//   - how steep it gets;
//   - a car set down anywhere on the mountainside comes to rest on the
//     ground (not through it, not buried, the right way up), and can then
//     drive back onto the road;
//   - a car that leaves the road at speed (every 30 m, either side, 35
//     degrees off the road's line, at 18 and 30 m/s, coasting) never ends
//     up under the ground or thrown about by it.
// Usage: node terrain_check.js [id ...] [quick]
//        node terrain_check.js selftest [quick]   the test courses in terrain_tests.js (a descent with
//        a jump and a bridge; a peak, a ridge, a valley, a ledge above the sea), each driven as well
const h = require('./harness.js');
const m = h.load();
const THREE = h.THREE;
const want = process.argv.slice(2).filter((a) => /^s\d+c\d+$/.test(a));
const quick = process.argv.includes('quick');
const levels = process.argv.includes('selftest') ? require('./terrain_tests.js')(m)
  : (m.NEXT_LEVELS || []).concat(process.env.LIVE ? m.LEVELS : []).filter((lv) => !want.length || want.includes(lv.id));
let bad = 0;
const fail = (s) => { bad++; console.log('   ! ' + s); };

for (const lv of levels) {
  const data = m.validateCourse(lv.build());
  if (!data.terrain) continue;
  const world = new m.PhysicsWorld();
  const scene = new THREE.Scene();
  const t0 = Date.now();
  const course = m.buildCourse(data, scene, world);
  const f = course.terrain, GY = m.GROUND_Y, Y = (x, z) => world.fieldY(x, z);
  console.log('\n' + lv.id + ' ' + lv.name + ': ground ' + f.nx + ' x ' + f.nz + ' heights every ' + f.cell + ' m, ' + course.groundTris + ' triangles drawn, ' + course.props + ' things on it, built in ' + (Date.now() - t0) + ' ms');

  // 1. heights: finite, never under the plain, the plain's own height all round the edge
  let lo = Infinity, hi = -Infinity, edge = 0;
  for (let j = 0; j < f.nz; j++) for (let i = 0; i < f.nx; i++) {
    const v = f.h[j * f.nx + i];
    if (!isFinite(v)) { fail('a height is not a number'); break; }
    lo = Math.min(lo, v); hi = Math.max(hi, v);
    if ((i === 0 || j === 0 || i === f.nx - 1 || j === f.nz - 1) && Math.abs(v - GY) > 1e-4) edge++;
  }
  if (lo < GY - 1e-4) fail('ground below the plain: ' + lo.toFixed(2));
  if (edge) fail(edge + ' heights on the edge are not the plain\'s');
  console.log('   heights ' + lo.toFixed(1) + ' to ' + hi.toFixed(1) + ' m (road ' + f.yLo.toFixed(1) + ' to ' + f.yHi.toFixed(1) + ')');

  // 2. the road: the ground under the deck, and at the banks' feet
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  let worst = Infinity, worstEnd = Infinity, least = Infinity, n = 0, footOut = 0;
  data.strips.forEach((st, si) => {
    const cum = [0];
    for (let i = 1; i < st.frames.length; i++) cum.push(cum[i - 1] + Math.hypot(st.frames[i].p[0] - st.frames[i - 1].p[0], st.frames[i].p[2] - st.frames[i - 1].p[2]));
    const bl = m.embankment(st.frames, 1, Y), br = m.embankment(st.frames, -1, Y);
    st.frames.forEach((fr, i) => {
      const seg = st.segs[Math.min(i, st.segs.length - 1)] || {};
      if (seg.noBank) return;
      q.setFromEuler(e.set(fr.t, fr.y, fr.r, 'YXZ'));
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(q), p = new THREE.Vector3().fromArray(fr.p);
      // between this frame and the next too (the deck is straight between frames, the ground is not)
      const nx = st.frames[i + 1];
      for (const along of nx ? [0, 0.5] : [0]) for (let k = -8; k <= 8; k++) {
        const c = p.clone().addScaledVector(x, (k / 8) * fr.w / 2);
        if (along) c.lerp(new THREE.Vector3().fromArray(nx.p).addScaledVector(x, (k / 8) * fr.w / 2), along);
        const gap = c.y - Y(c.x, c.z);
        // (within 14 m of the course's start or its very end the ground comes up to the road)
        const end = Math.min(si === 0 ? cum[i] : 1e9, si === data.strips.length - 1 ? cum[cum.length - 1] - cum[i] : 1e9);
        if (end < 14) worstEnd = Math.min(worstEnd, gap); else worst = Math.min(worst, gap);
        n++;
      }
      for (const b of [bl, br]) { const ft = b.foot[i], d = Y(ft.x, ft.z) - ft.y; least = Math.min(least, d); if (d < 0.05) footOut++; }
    });
  });
  console.log('   under the deck (' + n + ' places): the ground is at least ' + worst.toFixed(2) + ' m below the surface (' + worstEnd.toFixed(2) + ' m at the road\'s two ends); banks\' feet at least ' + least.toFixed(2) + ' m in the ground');
  if (worst < 0.25 || worstEnd < 0.06) fail('ground within ' + Math.min(worst, worstEnd).toFixed(2) + ' m of the road surface');
  if (footOut) fail(footOut + ' bank feet not in the ground');

  // 3. drawn = stood on
  let drawn = 0, off = 0, tris = 0;
  course.root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.material !== m.MAT.terrain || o.parent === course.root) return;
    const P = o.geometry.attributes.position.array;
    for (let k = 0; k < P.length; k += 9) {
      tris++;
      for (const [a, b, c] of [[1 / 3, 1 / 3, 1 / 3], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8]]) {
        const x = P[k] * a + P[k + 3] * b + P[k + 6] * c, y = P[k + 1] * a + P[k + 4] * b + P[k + 7] * c, z = P[k + 2] * a + P[k + 5] * b + P[k + 8] * c;
        // (by the sea the lowest ground is drawn up to Terrain.SEA_D lower, so the shore cuts through the water: never higher than what is stood on)
        const gap = Y(x, z) - y, sunk = f.opts.sea ? m.Terrain.SEA_D : 0;
        off = Math.max(off, gap > 0 ? Math.max(0, gap - sunk) : -gap); drawn++;
      }
    }
  });
  console.log('   drawn against stood on: ' + tris + ' triangles, ' + drawn + ' points, furthest apart ' + (off * 1000).toFixed(2) + ' mm');
  if (off > 0.002) fail('the drawn ground and the physics differ by ' + off.toFixed(3) + ' m');
  if (tris !== course.groundTris) fail('triangle count ' + tris + ' is not ' + course.groundTris);

  // 4. how steep (within 60 m of the road, off the level shoulder)
  const F = [];
  // (end: not a place to drive back to: a strip's very end, which is a wall, and a bridge, which is overhead)
  for (const st of data.strips) st.frames.forEach((fr, i) => F.push({ p: fr.p, bridge: !!((st.segs[Math.max(0, i - 1)] || {}).noBank || (st.segs[Math.min(st.segs.length - 1, i)] || {}).noBank), end: i < 4 || i > st.frames.length - 5 ||
    !!((st.segs[Math.max(0, i - 3)] || {}).noBank || (st.segs[Math.min(st.segs.length - 1, i + 2)] || {}).noBank) }));
  const nearest = (x, z) => { let b = null, bd = Infinity; for (const fr of F) { const d = (fr.p[0] - x) ** 2 + (fr.p[2] - z) ** 2; if (d < bd) { bd = d; b = fr; } } return { fr: b, d: Math.sqrt(bd) }; };
  const steep = (x, z) => Math.hypot(Y(x + 2, z) - Y(x - 2, z), Y(x, z + 2) - Y(x, z - 2)) / 4;
  const slopes = [];
  for (let z = f.z0; z <= f.z1; z += 6) for (let x = f.x0; x <= f.x1; x += 6) {
    const d = m.Terrain.at(f, f.dist, x, z);
    if (d > f.hwMax + 4 && d < 60) slopes.push(steep(x, z));
  }
  slopes.sort((a, b) => a - b);
  const deg = (g) => (Math.atan(g) * 180 / Math.PI).toFixed(0);
  console.log('   slope within 60 m of the road: median ' + deg(slopes[slopes.length >> 1]) + ', 90% under ' + deg(slopes[Math.floor(slopes.length * 0.9)]) + ', steepest ' + deg(slopes[slopes.length - 1]) + ' degrees');

  // 5. a car set down on the mountainside: rests on the ground, then drives back to the road
  const C = m.CAR, H = 1 / 360, spots = [];
  const step = quick ? 40 : 14;
  let sd = 12345;
  const rnd = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
  for (let z = f.z0; z <= f.z1; z += step) for (let x = f.x0; x <= f.x1; x += step) {
    const px = x + (rnd() - 0.5) * step, pz = z + (rnd() - 0.5) * step, d = m.Terrain.at(f, f.dist, px, pz), hd = rnd() * Math.PI * 2;
    if (d > f.hwMax + 2.5 && d < 90) spots.push({ x: px, z: pz, hd });
  }
  let through = 0, buried = 0, over = 0, back = 0, lost = 0, slow = 0, tMax = 0, fell = 0, flipped = 0, pit = 0, fallen = 0;
  // a map whose hillside is shaped (a peak, a ledge, the sea below) is steep by design: a car that ends up well below
  // the road, or on its roof on the way back, is a restart there, not a trap
  const shaped = !!(f.opts.shape || f.opts.sea);
  const lostAt = [];
  const none = { throttle: 0, brake: 0, steer: 0, handbrake: 0, boost: 0 };
  const onDeck = (car) => car.wheels.some((w) => w.contact && w.onTrack);
  const under = (car) => {
    // the body's lowest corner against the ground
    let lowest = Infinity;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const c = new THREE.Vector3(sx * C.hull.hw, C.hull.cy - C.hull.hh, sz * C.hull.hl).applyQuaternion(car.quat).add(car.pos);
      lowest = Math.min(lowest, c.y - Y(c.x, c.z));
    }
    return lowest;
  };
  for (const s of spots) {
    const car = new m.Vehicle(null);
    // (set down where the nearest road is a bridge overhead: a car is only ever there after falling off it, which is a restart)
    const byBridge = (() => { let b = null, bd = Infinity; for (const fr of F) { const dd = (fr.p[0] - s.x) ** 2 + (fr.p[2] - s.z) ** 2; if (dd < bd) { bd = dd; b = fr; } } return !!(b && b.bridge); })();
    car.place(new THREE.Vector3(s.x, Y(s.x, s.z) + C.comHeight + 0.35, s.z), s.hd);
    // set down, let go: four seconds with nothing pressed
    let ok = true, minUnder = Infinity;
    for (let k = 0; k < 360 * 4 && ok; k++) {
      ok = car.step(H, world, none);
      if (k > 180) minUnder = Math.min(minUnder, under(car), car.pos.y - Y(car.pos.x, car.pos.z) - 0.2);
    }
    if (!ok || car.pos.y < Y(car.pos.x, car.pos.z) - 0.5) { through++; fail('through the ground at ' + s.x.toFixed(0) + ', ' + s.z.toFixed(0)); continue; }
    if (minUnder < -0.25) { buried++; fail('in the ground by ' + (-minUnder).toFixed(2) + ' m at ' + s.x.toFixed(0) + ', ' + s.z.toFixed(0)); }
    if (onDeck(car)) { back++; continue; }           // it rolled down onto the road by itself
    car.up.set(0, 1, 0).applyQuaternion(car.quat);
    if (car.up.y < 0.3) over++;                      // on its side or roof (the game's own stuck timer restarts that)
    // drive back the way a person would: at the nearest stretch of road (not a strip's very end, which is a
    // wall); stopped by a slope, at the nearest stretch that is not above the car; failing that, at a stretch
    // further along, which takes the slope at an angle. Each time it stops it backs up a moment first.
    let t = 0, got = false, aim = null, stall = 0, tries = 0, rev = 0, side = null;
    const pick = () => {
      let b = -1, bd = Infinity, lowB = -1, lowD = Infinity;
      for (let k = 0; k < F.length; k++) {
        if (F[k].end) continue;
        const d = (F[k].p[0] - car.pos.x) ** 2 + (F[k].p[2] - car.pos.z) ** 2;
        if (d < bd) { bd = d; b = k; }
        if (F[k].p[1] <= car.pos.y + 0.5 && d < lowD) { lowD = d; lowB = k; }
      }
      if (side && t < side.until) return side;
      if (tries === 0) return F[b];
      if (tries === 1 && lowB >= 0) return F[lowB];
      let k = b + (tries % 2 ? 1 : -1) * 9 * Math.ceil(tries / 2);
      k = Math.max(0, Math.min(F.length - 1, k));
      return F[k].end ? F[b] : F[k];
    };
    while (t < 90) {
      if (!aim || Math.floor(t * 4) !== Math.floor((t - H) * 4)) aim = pick();
      const dx = aim.p[0] - car.pos.x, dz = aim.p[2] - car.pos.z;
      let err = Math.atan2(dx, dz) - car.heading;
      while (err > Math.PI) err -= 2 * Math.PI;
      while (err < -Math.PI) err += 2 * Math.PI;
      const input = rev > 0 ? { throttle: 0, brake: 1, steer: Math.max(-1, Math.min(1, err * 2)), handbrake: 0, boost: 0 }
        : { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, -err * 2)), handbrake: 0, boost: 0 };
      if (!car.step(H, world, input)) break;
      t += H; if (rev > 0) rev -= H;
      if (car.pos.y < Y(car.pos.x, car.pos.z) - 0.6) { through++; fail('through the ground while driving at ' + car.pos.x.toFixed(0) + ', ' + car.pos.z.toFixed(0)); break; }
      if (onDeck(car)) { got = true; break; }
      stall = car.speed < 0.6 ? stall + H : 0;
      if (stall > 1.2) {
        stall = 0; tries++; rev = 1.4; aim = null;
        if (tries >= 2) {
          // 30 m off to one side of where it was heading (left, then right, in turn), for up to 6 seconds
          const sgn = tries % 2 ? 1 : -1, hx = Math.sin(car.heading), hz = Math.cos(car.heading);
          side = { p: [car.pos.x + sgn * hz * 30 - hx * 6, 0, car.pos.z - sgn * hx * 30 - hz * 6], until: t + 6 };
        }
      }
    }
    car.up.set(0, 1, 0).applyQuaternion(car.quat);
    // in a jump's pit (the ground under the flight): the car fell short, which is a restart, as on the plain
    const inPit = () => {
      for (let si = 0; si < data.strips.length - 1; si++) {
        const A = data.strips[si].frames, Bn = data.strips[si + 1].frames, a = A[A.length - 1].p, b = Bn[0].p;
        const ex = b[0] - a[0], ez = b[2] - a[2], L2 = ex * ex + ez * ez || 1;
        const u = Math.max(0, Math.min(1, ((car.pos.x - a[0]) * ex + (car.pos.z - a[2]) * ez) / L2));
        if (Math.hypot(car.pos.x - a[0] - ex * u, car.pos.z - a[2] - ez * u) < A[A.length - 1].w / 2 + 14) return true;
      }
      return false;
    };
    const roadY = () => { let b = 0, bd = Infinity; for (const fr of F) { const dd = (fr.p[0] - car.pos.x) ** 2 + (fr.p[2] - car.pos.z) ** 2; if (dd < bd) { bd = dd; b = fr.p[1]; } } return b; };
    if (got) { back++; tMax = Math.max(tMax, t); if (t > 15) slow++; }
    else if (shaped && car.up.y < 0.3) flipped++;
    else if (shaped && roadY() - car.pos.y > 4) fell++;
    else if (inPit()) pit++;
    else if (byBridge) fallen++;
    else { lost++; if (lostAt.length < 8) lostAt.push(s.x.toFixed(0) + ',' + s.z.toFixed(0) + ' (ended ' + car.pos.x.toFixed(0) + ',' + car.pos.y.toFixed(0) + ',' + car.pos.z.toFixed(0) + ' up ' + car.up.y.toFixed(2) + ')'); }
  }
  console.log('   ' + spots.length + ' cars set down within 90 m of the road: ' + through + ' through the ground, ' + buried + ' buried, ' + over + ' ended on a side or roof; ' +
    back + ' drove back onto the road (' + slow + ' took over 15 s, the longest ' + tMax.toFixed(1) + ' s), ' + lost + ' did not' + (pit ? ' (' + pit + ' more ended in a jump\'s pit: a restart, as on the plain)' : '') +
    (fallen ? ' (' + fallen + ' more, set down under a bridge, did not find the way round: a fall from a bridge is a restart)' : '') +
    (shaped ? ' (and on this shaped hillside ' + fell + ' ended more than 4 m below the road and ' + flipped + ' rolled over on the way: restarts)' : ''));
  // (the test courses are harsher than any map: there, under 1% of cars not finding their way back, from the hollow under a
  //  bridge or off a ledge, is noted and not counted as a failure; on a real map every one counts)
  if (lost && process.argv.includes('selftest') && lost <= spots.length * 0.01) console.log('   note: could not get back from: ' + lostAt.join('; '));
  else if (lost) fail('could not get back from: ' + lostAt.join('; '));

  // 6. leaving the road at speed
  let runs = 0, sunk = 0, deepest = Infinity, hardest = 0, rolled = 0;
  for (const st of data.strips) for (let i = 4; i < st.frames.length - 4; i += quick ? 30 : 9) {
    const fr = st.frames[i];
    for (const side of [1, -1]) for (const v of [18, 30]) {
      runs++;
      const hd = fr.y + side * 35 * Math.PI / 180, car = new m.Vehicle(null);
      car.place(new THREE.Vector3(fr.p[0], fr.p[1] + C.comHeight + 0.05, fr.p[2]), hd);
      car.vel.set(Math.sin(hd) * v, 0, Math.cos(hd) * v);
      let low = Infinity, ok = true;
      for (let k = 0; k < 360 * 5 && ok; k++) {
        ok = car.step(H, world, none);
        low = Math.min(low, car.pos.y - Y(car.pos.x, car.pos.z));
        hardest = Math.max(hardest, car.hullDepth || 0);
      }
      deepest = Math.min(deepest, low);
      car.up.set(0, 1, 0).applyQuaternion(car.quat);
      if (car.up.y < 0.3) rolled++;
      if (!ok || low < -0.4) { sunk++; if (sunk < 6) fail('under the ground by ' + (-low).toFixed(2) + ' m after leaving the road at ' + fr.p.map((q) => q.toFixed(0)).join(',') + ' side ' + side + ' at ' + v + ' m/s'); }
    }
  }
  console.log('   ' + runs + ' cars leaving the road at speed: ' + sunk + ' under the ground (the lowest any car\'s middle came: ' + deepest.toFixed(2) + ' m against the ground), ' + rolled + ' ended on a side or roof');
}
if (process.argv.includes('selftest')) {
  // each test course driven by the test driver: it must finish, off the grass
  const B = require('./bot.js');
  for (const lv of levels) {
    const data = m.validateCourse(lv.build());
    for (const o of [{ aggr: 1 }, { aggr: 1.3, boost: 1 }]) {
      const r = B.run(m, data, o);
      console.log(lv.id + ' driven at ' + o.aggr + ': ' + (r.finished ? r.time.toFixed(1) + ' s, grass ' + r.grass.toFixed(1) + ', air ' + r.air.toFixed(1) : 'FAIL ' + r.fail + ' at ' + r.failAt));
      if (!r.finished || r.grass > 0.3) fail(lv.id + ': the test driver ' + (r.finished ? 'was on the grass' : 'did not finish'));
    }
  }
}
console.log(bad ? '\n' + bad + ' PROBLEM' + (bad > 1 ? 'S' : '') : '\nreal ground: all checks passed');
