// Coach's own code, taken out of index.html so Node can run it: the analysis
// engine (Pace, between the PACE-ENGINE marks) and the question reader (Ask,
// between the ASK-ENGINE marks). Both are plain functions with no page.
// PACE_SRC / ASK_SRC: a file to read one from instead (while writing it).
const fs = require('fs');
const path = require('path');
const SRC = process.env.SRC || path.join(__dirname, '..', '..', 'index.html');

function cut(name, obj, envFile) {
  let text;
  if (envFile && fs.existsSync(envFile)) text = fs.readFileSync(envFile, 'utf8');
  else {
    const src = fs.readFileSync(SRC, 'utf8');
    const a = src.indexOf('/* ' + name + ':BEGIN'), b = src.indexOf('/* ' + name + ':END */');
    if (a < 0 || b < 0) throw new Error(name + ': marks not found in ' + SRC);
    text = src.slice(a, b);
  }
  return new Function(text + '\nreturn ' + obj + ';')();
}
const pace = () => cut('PACE-ENGINE', 'Pace', process.env.PACE_SRC);
const ask = () => cut('ASK-ENGINE', 'Ask', process.env.ASK_SRC);

/** a test driver's run as the game stores one: {s: flat samples (8 a sample), t} */
function ghost(r) {
  const rec = r.rec.map((x, j, all) => x.length === 8 ? x : x.slice(0, 3).concat((all[j + 1] && all[j + 1].length === 8 ? all[j + 1] : all[j - 1]).slice(3, 7), [x[3]]));
  const s = [];
  for (const x of rec) for (let j = 0; j < 8; j++) s.push(j < 3 ? +x[j].toFixed(2) : j < 7 ? +x[j].toFixed(4) : x[j] | 0);
  return { s, t: Math.round(r.time * 1000) / 1000 };
}
module.exports = { pace, ask, ghost };
