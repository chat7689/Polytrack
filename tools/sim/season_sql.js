// A season's maps as SQL for the server (from Season 5 they are not in the
// game's public file: see SeasonData and SeasonMaps in index.html, and
// "season maps that open by the clock" in supabase/schema.sql).
//
//   node tools/sim/season_sql.js <season number> <file to write> [json]
//   node tools/sim/season_sql.js 5 C:\Users\malon\skyframe\private\season5_maps.sql
//
// THE FILE DESCRIBES ROADS NOBODY HAS SEEN YET. Write it into private/ (which
// git ignores) and nowhere in the repo; this tool refuses a path inside the
// repo that git would take. `json` also writes the rows beside it as
// <file>.json (season_roundtrip.js and the browser tests read that).
//
// It takes NEXT_LEVELS from this checkout's index.html, and for each map:
//   * catches what its build() hands S4.build (width, steps, options) and
//     adds the entry's own look, blurb, decor and `by`: that is the row's
//     data, checked to be plain JSON, to pass the game's own check
//     (SeasonData.check) and to fit the table (60 000 characters);
//   * builds the map again FROM THAT DATA, the way the game will, and takes
//     the server's rules from it (as gen_rules2.js does), the test driver's
//     recordings (recs.js) and their lines (bot_lines.js).
// The SQL can be run again: a map's row is replaced, its opening time is
// left as it is (set_season_opening sets those), and so are the times
// players have set. The last statement sets every map's medal times to the
// usual percentages of the test driver's time: take it out before running
// the file again if you have tuned them by hand.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const G = require('./gen_rules2.js');
const R = require('./recs.js');
const BL = require('./bot_lines.js');
const m = G.m;

/** what a level entry hands S4.build, without touching the entry */
function capture(lv) {
  const real = m.S4.build;
  let got = null;
  m.S4.build = function (id, w, steps, o) { got = { id, w, steps, o }; return real.apply(this, arguments); };
  try { lv.build(); } finally { m.S4.build = real; }
  if (!got) throw new Error(lv.id + ': its build() never called S4.build, so it can\'t be stored as data');
  if (got.id !== lv.id) throw new Error(lv.id + ': it builds under another id (' + got.id + ')');
  return got;
}
/** the season's rows, in order: [{ id, season, section, pos, name, data }] */
function rows(season) {
  const levels = m.NEXT_LEVELS || [];
  if (!levels.length) throw new Error('NEXT_LEVELS is empty in this index.html: there is nothing to export');
  const out = [], pos = {};
  for (const lv of levels) {
    const c = capture(lv);
    const data = { w: c.w, steps: c.steps };
    if (c.o !== undefined) data.o = c.o;
    for (const k of Object.keys(lv)) {
      if (k === 'id' || k === 'section' || k === 'name' || typeof lv[k] === 'function') continue;
      if (!['look', 'blurb', 'decor', 'by', 'real'].includes(k)) throw new Error(lv.id + ': the entry has "' + k + '", which a stored map doesn\'t carry (add it to SeasonData and to this tool)');
      data[k] = lv[k];
    }
    const text = JSON.stringify(data);
    if (JSON.stringify(JSON.parse(text)) !== text || !same(JSON.parse(text), data)) throw new Error(lv.id + ': its data isn\'t plain JSON (a function, undefined, NaN or the like somewhere in it)');
    if (text.length > 60000) throw new Error(lv.id + ': its data is ' + text.length + ' characters; the table takes 60 000');
    const row = { id: lv.id, season, section: lv.section, pos: pos[lv.section] = (lv.section in pos ? pos[lv.section] + 1 : 0), name: lv.name, data: JSON.parse(text) };
    const bad = m.SeasonData.check(row);
    if (bad) throw new Error(lv.id + ': the game would refuse this row (' + bad + ')');
    out.push(row);
  }
  if (new Set(out.map((r) => r.id)).size !== out.length) throw new Error('two maps share an id');
  return out;
}
function same(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]));
}
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

function sql(season, list, log) {
  const maps = [], rules = [];
  let recs = [], total = 0;
  for (const row of list) {
    if (row.data && JSON.stringify(row.data).includes('$map$')) throw new Error(row.id + ': its data holds the text $map$');
    maps.push('  (' + q(row.id) + ', ' + season + ', ' + row.section + ', ' + row.pos + ', ' + q(row.name) + ', $map$' + JSON.stringify(row.data) + '$map$::jsonb)');
    // from here on the map is the one the game will build from the row
    const data = m.validateCourse(m.SeasonData.level(row).build());
    if (!data.valid) throw new Error(row.id + ': the map built from its row has no finish or no road');
    const x = G.seasonRow(row.id, data);
    if (!x.best) throw new Error(row.id + ': the test driver can\'t finish it, so it has no reference time');
    rules.push(x.sql);
    const rr = R.record(m, row.id, data);
    if (rr.some((r) => r.dnf)) throw new Error(row.id + ': one of the three test drivers did not finish');
    recs = recs.concat(rr);
    total += x.best;
    log('ABCD'.charAt(row.section) + (row.pos + 1) + ' ' + row.id + ' ' + row.name + ': ' + JSON.stringify(row.data).length + ' characters, test driver ' + x.best.toFixed(2) + ' s');
  }
  log('total ' + total.toFixed(1) + ' s over ' + list.length + ' maps');
  const ids = list.map((r) => q(r.id)).join(', ');
  return { recs, total, text: [
    '-- Season ' + season + ': its maps, their rules and the test driver\'s lines.',
    '-- PRIVATE: these roads are not out yet. Keep this file out of the repo and off the site.',
    '-- Made by tools/sim/season_sql.js. Run it in Supabase > SQL Editor (after supabase/schema.sql);',
    '-- it can be run again. Then: select * from public.set_season_opening(' + season + ', date \'YYYY-MM-DD\');',
    '',
    'insert into public.season_maps (id, season, section, pos, name, data) values',
    maps.join(',\n'),
    'on conflict (id) do update set season = excluded.season, section = excluded.section, pos = excluded.pos,',
    '  name = excluded.name, data = excluded.data;',
    '',
    G.rulesSql(rules),
    BL.lines(recs),
    '',
    '-- medal times: bronze 135%, silver 115%, gold 104% and the hidden one 98% of the test driver\'s time',
    '-- (take this out before running the file again if you have set any by hand)',
    'select t.* from unnest(array[' + ids + ']) u(id), lateral public.set_medal_times(u.id) t;',
    ''
  ].join('\n') };
}

/** true when git would take the file (it is inside this repo and not ignored) */
function inRepo(file) {
  const top = path.resolve(__dirname, '..', '..');
  const rel = path.relative(top, path.resolve(file));
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
  try { execFileSync('git', ['check-ignore', '-q', rel], { cwd: top, stdio: 'ignore' }); return false; } catch (e) { return true; }
}

if (require.main === module) {
  const season = Number(process.argv[2]), file = process.argv[3];
  if (!Number.isInteger(season) || season < 1 || !file) {
    console.error('usage: node tools/sim/season_sql.js <season number> <file to write, outside the repo> [json]');
    process.exit(2);
  }
  if (inRepo(file)) {
    console.error('Refused: ' + path.resolve(file) + ' is inside the repo and git would take it. Write it into private/ (C:\\Users\\malon\\skyframe\\private\\).');
    process.exit(2);
  }
  const list = rows(season);
  const out = sql(season, list, (s) => console.log(s));
  fs.writeFileSync(file, out.text);
  console.log('wrote ' + path.resolve(file) + ' (' + out.text.length + ' bytes)');
  if (process.argv.includes('json')) {
    fs.writeFileSync(file + '.json', JSON.stringify({ season, maps: list, recs: out.recs }));
    console.log('wrote ' + path.resolve(file) + '.json');
  }
}
module.exports = { rows, sql, capture };
