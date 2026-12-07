// Storm Royale's rounds, without a browser. Runs the game's own numbers (ESC,
// EscTime, EscapeGen, SR, SrTime: between the ESC-BEGIN and ESC-END marks in
// index.html) on the harness.
//   node royale_check.js [rounds] [drives]
// For `rounds` rooms (codes and start times made up here): the round's road
// builds and is valid, and is not any day's road; on the first `drives` of them
// three test drivers (a quick one, a steady one, a careless one) run from the
// ROOM's storm (Escape's with SR.acc more), sharing the flares as a room does:
// how long each lasts, so how long the round is (it ends when the second-last
// car is caught). And the bound: how long a game that lies about where it is
// can keep a round going (SrTime.bound).
const fs = require('fs');
const path = require('path');
const h = require('./harness.js');
const B = require('./bot.js');
const m = h.load();
const SRC = process.env.SRC || path.join(__dirname, '..', '..', 'index.html');

const src = fs.readFileSync(SRC, 'utf8');
const a = src.indexOf('/*ESC-BEGIN'), b = src.indexOf('/*ESC-END*/');
if (a < 0 || b < 0) throw new Error('ESC marks not found');
const deg = (d) => (d * Math.PI) / 180;
const { ESC, EscTime, EscapeGen, SR, SrTime } = new Function('DailyGen', 'TrackBuilder', 'TrackKit', 'validateCourse', 'deg',
  src.slice(a, b) + '\nreturn { ESC, EscTime, EscapeGen, SR, SrTime };')(m.DailyGen, m.TrackBuilder, m.TrackKit, m.validateCourse, deg);

const rounds = +(process.argv[2] || 12), drives = +(process.argv[3] || 3);
let bad = 0;
const note = (ok, msg) => { if (!ok) { bad++; console.log('  FAIL: ' + msg); } };
const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const codeOf = (n) => [0, 1, 2, 3].map((k) => L[(n * 7 + k * 11 + n * n) % 24]).join('');

// the seed: the same for the same room and second, different a second later, never a day's
{
  const at = Date.UTC(2027, 0, 11, 17, 30, 0);
  note(SrTime.seedOf('ABCD', at) === SrTime.seedOf('ABCD', at + 999), 'one second, one seed');
  note(SrTime.seedOf('ABCD', at) !== SrTime.seedOf('ABCD', at + 1000), 'the next second is another road');
  note(SrTime.seedOf('ABCD', at) !== SrTime.seedOf('ABCE', at), 'another room is another road');
  note(SrTime.seedOf('ABCD', at) > EscTime.seedOf(20991231), 'a round\'s seed is no day\'s seed');
  note(SrTime.storm(1, 0, 0) === -ESC.d0 && SrTime.extra(-3) === 0, 'the storm waits ' + ESC.d0 + ' m back until GO');
}

const ends = [];
for (let n = 0; n < rounds; n++) {
  const code = codeOf(n), at = Date.UTC(2027, 0, 11 + n, 17, 30, n * 7), seed = SrTime.seedOf(code, at);
  const t0 = Date.now();
  const d = EscapeGen.day(seed);
  const ms = Date.now() - t0;
  if (!d) { note(false, code + ': no layout passes'); continue; }
  const F = B.frameList(d.data), len = F[F.length - 1].cum, bound = SrTime.bound(seed);
  note(len >= ESC.len, code + ': the road is ' + Math.round(len) + ' m');
  note(bound < 240, code + ': a lying game could keep the round going ' + bound + ' s');
  note(SrTime.far(bound) < len - 300, code + ': the road ends before the storm must win (' + Math.round(SrTime.far(bound)) + ' m of ' + Math.round(len) + ')');
  console.log(code + ' seed ' + seed + ': ' + Math.round(len) + ' m, built in ' + ms + ' ms, starts in ' + ESC.REGIONS[EscTime.off(seed)].name +
    '; a game lying about its place is out by ' + bound + ' s');
  if (n >= drives) continue;
  // three drivers, one after another; the flares a room shares are those its leader has reached. First the
  // leader alone (which flares, and when), then the others against the storm those flares push back
  const run = (aggr, boost, shared) => {
    let slot = 0, caughtAt = null, time = 0;
    const took = [];
    const tick = (t, cum, car) => {
      while (ESC.slot0 + ESC.slotGap * slot <= cum) {
        const k = EscTime.slotKind(slot++);
        if (k === 'refill') car.boostLeft = m.CAR.boostTotal; else if (k === 'flare' && !shared) took.push(t);
      }
      const fl = shared ? shared.filter((x) => x <= t).length : took.length;
      if (SrTime.storm(seed, t, fl) >= cum) { caughtAt = cum; time = t; return true; }
      return false;
    };
    const r = B.run(m, d.data, { aggr, boost, maxT: 400, tick, onFail: () => {} });
    return { t: caughtAt === null ? r.time : time, m: caughtAt === null ? (r.finished ? len : F[r.at || 0].cum) : caughtAt, took, caught: caughtAt !== null };
  };
  const lead = run(1.0, 1, null), two = run(1.3, 1, lead.took), three = run(1.3, 0, lead.took);
  const sorted = [lead.t, two.t, three.t].sort((x, y) => y - x);
  ends.push(sorted[1]);
  console.log('  steady driver: caught at ' + Math.round(lead.m) + ' m after ' + lead.t.toFixed(1) + ' s (flares at ' + lead.took.map((x) => x.toFixed(0) + 's').join(' ') + '); quick: ' +
    Math.round(two.m) + ' m, ' + two.t.toFixed(1) + ' s; no boost: ' + Math.round(three.m) + ' m, ' + three.t.toFixed(1) + ' s; the round is over at ' + sorted[1].toFixed(1) + ' s');
  note(lead.caught && two.caught && three.caught, code + ': a test driver was never caught');
  note(sorted[0] > 60 && sorted[0] < 200, code + ': the best test driver lasts ' + sorted[0].toFixed(1) + ' s (a round should be two minutes or so)');
}
if (ends.length) console.log('rounds end after ' + ends.map((x) => x.toFixed(0)).join(', ') + ' s with the test drivers');
console.log(bad ? bad + ' problem(s)' : 'all good');
process.exit(bad ? 1 : 0);
