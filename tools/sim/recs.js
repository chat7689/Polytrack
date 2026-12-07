// Recordings of test-driver runs on every live map, in the game's upload
// format, as JSON for tools/db/ghost.test.mjs (does the server's recording
// check pass real drives?). Usage: node recs.js > ../db/recs.json
const h = require('./harness.js'); const B = require('./bot.js');
const m = require.main === module ? h.load() : null;
const drivers = [{ aggr: 1.3, boost: 1 }, { aggr: 1 }, { aggr: 0.85, lane: -0.1 }];
/** the three test drivers' recordings of one map: [{ id, ms, samples } | { id, dnf }] */
function record(mod, id, data) {
  const out = [];
  for (const o of drivers) {
    const r = B.run(mod, data, Object.assign({ full: true }, o));
    if (!r.finished) { out.push({ id, dnf: true }); continue; }
    const rec = r.rec.map((x, j, all) => x.length === 8 ? x : x.slice(0, 3).concat((all[j + 1] && all[j + 1].length === 8 ? all[j + 1] : all[j - 1]).slice(3, 7), [x[3]]));
    const s = rec.map((x) => x.map((v, j) => j < 3 ? +v.toFixed(2) : j < 7 ? +v.toFixed(4) : v | 0).join(',')).join(',');
    out.push({ id, ms: Math.round(r.time * 1000), samples: s });
  }
  return out;
}
module.exports = { record };
if (require.main !== module) return;       // (season_sql.js records maps that are not in LEVELS)
let out = [];
for (const lv of m.LEVELS) out = out.concat(record(m, lv.id, m.validateCourse(lv.build())));
process.stdout.write(JSON.stringify(out));
