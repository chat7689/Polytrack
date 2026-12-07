// Does a season map come back from the server's row exactly as it was
// written in NEXT_LEVELS? For every map of NEXT_LEVELS: its row (as
// season_sql.js makes it), through JSON text and back (what the database
// and the network do to it), into a level entry by the game's own
// SeasonData; then the test driver drives the map built in the file and the
// map built from the row. Every time must be the same to the step, and the
// two roads the same point for point.
//   node tools/sim/season_roundtrip.js [quick]
// After the release NEXT_LEVELS is empty in the file, so there is nothing to
// compare with: with MAPS=<the .json season_sql.js wrote> the rows alone are
// driven, and the total must be the one this tool printed before the maps
// left the file (Season 5: 1565.211 s over 64 runs).
// (quick: one test driver a map instead of four)
const S = require('./season_sql.js');
const G = require('./gen_rules2.js');
const B = require('./bot.js');
const m = G.m;
const quick = process.argv.includes('quick');
const configs = quick ? [{ aggr: 1.3, boost: 1 }] : [{ aggr: 0.8 }, { aggr: 1 }, { aggr: 1.3, boost: 1 }, { aggr: 1.3, boost: 1, handbrake: 1 }];
const only = !m.NEXT_LEVELS.length && !!process.env.MAPS;
const rows = only ? JSON.parse(require('fs').readFileSync(process.env.MAPS, 'utf8')).maps : JSON.parse(JSON.stringify(S.rows(5)));
let bad = 0, sumA = 0, sumB = 0, runs = 0;
const shape = (d) => JSON.stringify([d.strips.map((st) => [st.frames.map((f) => [f.p, f.w, f.y, f.r, f.t]), st.segs]), d.gates, d.start, d.terrain || null, d.s5 || null]);
rows.forEach((row, k) => {
  const lv = only ? null : m.NEXT_LEVELS[k];
  const err = m.SeasonData.check(row);
  if (err) { console.log(row.id, 'REFUSED by SeasonData.check:', err); bad++; return; }
  const made = m.SeasonData.level(row);
  if (only) {
    const b = m.validateCourse(made.build()), t = [];
    for (const o of configs) { const r = B.run(m, b, o); runs++; if (r.finished) sumB += r.time; else bad++; t.push(r.finished ? r.time.toFixed(3) : 'DNF'); }
    console.log('rows  ' + row.id + ' ' + row.name.padEnd(20) + t.join('  '));
    return;
  }
  const a = m.validateCourse(lv.build()), b = m.validateCourse(made.build());
  const sameRoad = shape(a) === shape(b);
  const sameEntry = made.id === lv.id && made.section === lv.section && made.name === lv.name && made.blurb === (lv.blurb || '') && made.look === lv.look
    && JSON.stringify(made.decor || null) === JSON.stringify(lv.decor || null) && (made.by || '') === (lv.by || '');
  const times = [];
  let ok = sameRoad && sameEntry;
  for (const o of configs) {
    const ra = B.run(m, a, o), rb = B.run(m, b, o);
    runs++;
    if (ra.finished !== rb.finished || ra.time !== rb.time) ok = false;
    if (ra.finished && rb.finished) { sumA += ra.time; sumB += rb.time; }
    times.push((ra.finished ? ra.time.toFixed(3) : 'DNF') + (ra.time === rb.time && ra.finished === rb.finished ? '' : ' != ' + (rb.finished ? rb.time.toFixed(3) : 'DNF')));
  }
  if (!ok) bad++;
  console.log((ok ? 'same  ' : 'DIFFERS ') + row.id + ' ' + row.name.padEnd(20) + times.join('  ') + (sameRoad ? '' : '  (road differs)') + (sameEntry ? '' : '  (entry differs)'));
});
if (only) { console.log(rows.length + ' maps, ' + runs + ' runs from the rows alone: ' + sumB.toFixed(3) + ' s, ' + bad + ' not finished'); process.exit(bad ? 1 : 0); }
console.log(rows.length + ' maps, ' + runs + ' pairs of runs: built-in ' + sumA.toFixed(3) + ' s, from the rows ' + sumB.toFixed(3) + ' s, ' + bad + ' different');
process.exit(bad ? 1 : 0);
