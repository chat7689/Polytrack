// Eye of the Storm: the places table for supabase/schema.sql.
//   node tools/sim/eye_places.js > tools/sim/eye_places.sql      (about two minutes)
// then paste eye_places.sql over the block between "-- EYE-PLACES-BEGIN" and
// "-- EYE-PLACES-END" in schema.sql. Needs the map (private/maps).
// For every pair of places it gives the distance by street and the time the
// careful street driver of eye_lib.js takes from rest (the yardstick a leg's
// allowed time is set from). Redo it whenever the map or the places change.
//   node tools/sim/eye_places.js list      just the places and where their eyes stand
const lib = require('./eye_lib.js');
const W = lib.make();
const P = W.places;
if (process.argv[2] === 'list') {
  for (const p of P) console.log(String(p.id).padStart(2), p.name.padEnd(30), 'eye at', String(p.x).padStart(5), String(p.z).padStart(5), 'on', (p.street || '(unnamed street)').padEnd(22), p.off + ' m from the place', p.on ? '' : '(off)');
  process.exit(0);
}
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const out = [];
out.push('-- EYE-PLACES-BEGIN (made by tools/sim/eye_places.js: do not edit by hand)');
out.push('insert into public.eye_places (id, name, x, z, start, active) values');
out.push(P.map((p) => '  (' + [p.id, q(p.name), p.x, p.z, p.start, p.on].join(', ') + ')').join(',\n'));
out.push('on conflict (id) do update set name = excluded.name, x = excluded.x, z = excluded.z, start = excluded.start;');
out.push('delete from public.eye_places where id > ' + P.length + ';');
const rows = [];
let n = 0, fails = 0;
for (const a of P) for (const b of P) {
  if (a === b) continue;
  const rt = W.route(a, b);
  let ms = 0;
  if (rt.len >= 300) {
    const r = W.drive(rt, { pace: 0.85, r: 15 });
    n++;
    if (!r.ok || r.putBacks) { fails++; process.stderr.write('  ' + a.name + ' -> ' + b.name + ': ' + (r.bad || r.putBacks + ' put-backs') + '\n'); }
    if (r.ok) ms = Math.round(r.t * 1000);
  }
  rows.push('(' + a.id + ',' + b.id + ',' + Math.round(rt.len) + ',' + ms + ')');
}
out.push('delete from public.eye_legs;');
out.push('insert into public.eye_legs (a, b, street_m, bot_ms) values');
const lines = [];
for (let k = 0; k < rows.length; k += 8) lines.push('  ' + rows.slice(k, k + 8).join(', '));
out.push(lines.join(',\n') + ';');
out.push('-- EYE-PLACES-END');
console.log(out.join('\n'));
process.stderr.write(n + ' legs driven, ' + fails + ' with trouble\n');
