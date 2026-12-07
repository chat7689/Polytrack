// Escape's daily roads, without a browser. Runs the game's own Escape block
// (ESC, EscTime, EscapeGen: between the ESC-BEGIN and ESC-END marks in
// index.html) on the harness.
//   node escape_check.js [days] [drives] [firstDay]
// For `days` days from firstDay (YYYYMMDD, default 20270104): builds the day's
// road and checks it (valid, long enough, never under the ground, how narrow,
// which regions, how many pickup slots found a safe stretch). On the first
// `drives` of them the test driver runs from the storm, with the day's surges,
// the refills and flares it meets: how far it gets and where it left the road.
// Also: the old fixed road still builds (an older server plays it).
const fs = require('fs');
const path = require('path');
const h = require('./harness.js');
const B = require('./bot.js');
const m = h.load();
const SRC = process.env.SRC || path.join(__dirname, '..', '..', 'index.html');

function escBlock() {
  const src = fs.readFileSync(SRC, 'utf8');
  const a = src.indexOf('/*ESC-BEGIN'), b = src.indexOf('/*ESC-END*/');
  if (a < 0 || b < 0) throw new Error('ESC marks not found');
  const deg = (d) => (d * Math.PI) / 180;
  return new Function('DailyGen', 'TrackBuilder', 'TrackKit', 'validateCourse', 'deg',
    src.slice(a, b) + '\nreturn { ESC, EscTime, EscapeGen };')(m.DailyGen, m.TrackBuilder, m.TrackKit, m.validateCourse, deg);
}
const { ESC, EscTime, EscapeGen } = escBlock();
module.exports = { ESC, EscTime, EscapeGen, m };
if (require.main !== module) return;

const days = +(process.argv[2] || 12), drives = +(process.argv[3] || 2);
let day = process.argv[4] || '20270104';
const nextDay = (d) => {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) + 86400000);
  return t.toISOString().slice(0, 10).replace(/-/g, '');
};
const NAMES = ESC.REGIONS.map((r) => r.name);
let bad = 0;
const note = (ok, msg) => { if (!ok) { bad++; console.log('  FAIL: ' + msg); } };

// the old road
{
  const t0 = Date.now();
  const data = m.validateCourse(m.DailyGen.run(EscapeGen.plan(ESC.seed)));
  note(data.valid, 'the old fixed road builds');
  console.log('old road: valid ' + data.valid + ', ' + (Date.now() - t0) + ' ms');
}

for (let n = 0; n < days; n++, day = nextDay(day)) {
  const seed = EscTime.seedOf(day), off = EscTime.off(seed);
  const t0 = Date.now();
  const d = EscapeGen.day(seed);
  const ms = Date.now() - t0;
  if (!d) { note(false, day + ': no layout passes'); continue; }
  const F = B.frameList(d.data);
  let minY = Infinity, maxY = -Infinity, minW = Infinity;
  for (const st of d.data.strips) for (const f of st.frames) {
    const edge = f.p[1] - (f.w / 2) * Math.abs(Math.sin(f.r));
    minY = Math.min(minY, edge); maxY = Math.max(maxY, f.p[1]); minW = Math.min(minW, f.w);
  }
  const len = F[F.length - 1].cum;
  // pickup slots with a level, unbanked frame within reach (as Escape.makePickups looks for one)
  let slots = 0, found = 0;
  for (let j = 0; ESC.slot0 + ESC.slotGap * j < len - 300; j++) {
    slots++;
    const want = ESC.slot0 + ESC.slotGap * j;
    if (F.some((f) => Math.abs(f.cum - want) < ESC.slotReach && Math.abs(f.r) < 0.18 && Math.abs(f.fwd.y) < 0.12 && !f.first && !f.last)) found++;
  }
  note(len >= ESC.len, day + ': the road is ' + Math.round(len) + ' m');
  note(minY > -0.35, day + ': a deck edge is ' + minY.toFixed(2) + ' m under the grass');
  note(found >= slots - 2, day + ': only ' + found + ' of ' + slots + ' pickup slots have a safe stretch');
  const sur = EscTime.sched(seed).slice(0, 5).map((g) => g.at + 's+' + g.gain).join(' ');
  console.log(day + ' seed ' + seed + ' starts in ' + NAMES[off] + ': ' + Math.round(len) + ' m, built in ' + ms + ' ms, heights ' + minY.toFixed(1) + '..' + maxY.toFixed(1) +
    ', narrowest ' + minW.toFixed(1) + ' m, pickups ' + found + '/' + slots + ', surges ' + sur);
  if (n >= drives) continue;
  for (const aggr of [1.3, 1.0]) {
    // the test driver against the storm; where it leaves the road it is put back as the game would (the last safe spot behind)
    let flares = 0, refills = 0, slot = 0, caughtAt = null, time = 0;
    const offs = [];
    const tick = (t, cum, car) => {
      while (ESC.slot0 + ESC.slotGap * slot <= cum) {
        const k = EscTime.slotKind(slot++);
        if (k === 'refill') { car.boostLeft = m.CAR.boostTotal; refills++; } else if (k === 'flare') flares++;
      }
      if (EscTime.storm(seed, t, flares) >= cum) { caughtAt = cum; time = t; return true; }
      return false;
    };
    const r = B.run(m, d.data, { aggr, boost: 1, maxT: 400, tick, onFail: (st, cum, t) => { offs.push(Math.round(cum) + 'm(' + NAMES[EscTime.region(cum, off).kind] + ',' + st.fail + ')'); } });
    const end = caughtAt === null ? (r.finished ? len : F[r.at || 0].cum) : caughtAt;
    console.log('  driver ' + aggr + ': ' + (caughtAt === null ? (r.finished ? 'reached the end' : 'stopped (' + r.fail + ')') : 'caught') + ' at ' + Math.round(end) + ' m after ' +
      (time || r.time).toFixed(1) + ' s; refills ' + refills + ', flares ' + flares + (offs.length ? '; left the road at ' + offs.join(' ') : ''));
    if (aggr === 1.3) note(end > 3000, day + ': the test driver only reached ' + Math.round(end) + ' m');
  }
}
console.log(bad ? bad + ' problem(s)' : 'all good');
process.exit(bad ? 1 : 0);
