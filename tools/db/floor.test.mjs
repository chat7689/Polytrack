// Season 5's floors (2026-12-09): a Season 5 map's floor is no more than its
// length at 75 m/s; whoever lost a time to the old floor (70% of the test
// driver's time) gets 5 000 credits once, however often the schema is run.
import { makeDb, ok, done } from './db.mjs';
import fs from 'fs';
const t = await makeDb();
const schema = fs.readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const a = schema.indexOf("-- ------------------------------------------- Season 5's floors"), b = schema.indexOf('-- ------------------------------------------------------------- live updates');
const block = schema.slice(schema.indexOf('do $$', a), b);
ok(a > 0 && b > a && /end \$\$;\s*$/.test(block), 'the block is found in the schema');

const uid = {};
for (const n of ['Ana', 'Ben', 'Cy', 'Dee', 'Eve']) { await t.mkUser(n); uid[n] = (await t.owner('select id from public.profiles where display_name = $1', [n])).rows[0].id; }
// (a Season 5 map as its private file stores it: floor 70% of the test driver's 26.111 s, 808 m)
await t.owner(`insert into public.course_rules (course_id, sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m, cps)
  values ('s6c11', 0, 0, 7, 0, 0, 800, 12, 18278, 26111, 808, '{0,0,9,0,400,7,0,800,7}')
  on conflict (course_id) do update set floor_ms = excluded.floor_ms, ref_ms = excluded.ref_ms, len_m = excluded.len_m`);
const old = (await t.owner("select floor_ms from public.course_rules where course_id = 's2c1'")).rows[0].floor_ms;
const run = (n, course, ms, wall, status, at) => t.owner(
  `insert into public.runs (uid, course_id, started_at, ended_at, time_ms, wall_ms, status) values ($1, $2, $6::timestamptz, $6::timestamptz, $3, $4, $5)`,
  [uid[n], course, ms, wall, status || 'void', at || '2026-12-09 10:00:00-08']);
await run('Ana', 's6c11', 15000, null);          // refused by the old floor: an honest time
await run('Ana', 's6c11', 16000, null);          // twice: still one payment
await run('Ben', 's6c11', 5000, null);           // under even the new floor (808 m in 5 s)
await run('Cy', 's6c11', 15000, 31000);          // refused for slow motion (wall_ms kept), not for the floor
await run('Dee', 's6c11', 20000, null);          // void for another reason, over the old floor
await run('Eve', 's2c1', 9000, null);            // an old map: its floor stands
const bal = async (n) => Number((await t.owner('select coalesce(sum(delta), 0) as s from public.credit_events where uid = $1', [uid[n]])).rows[0].s);
const before = {}; for (const n in uid) before[n] = await bal(n);

await t.owner(block);
ok((await bal('Ana')) - before.Ana === 5000, 'a time the old floor refused is made up for with 5 000 credits, once for two runs');
for (const n of ['Ben', 'Cy', 'Dee', 'Eve']) ok((await bal(n)) === before[n], n + ' gets nothing');
const ev = (await t.owner("select kind, note, delta from public.credit_events where uid = $1 and kind = 'comp'", [uid.Ana])).rows;
ok(ev.length === 1 && Number(ev[0].delta) === 5000, "one 'comp' line for the game to show");
ok((await t.owner("select floor_ms from public.course_rules where course_id = 's6c11'")).rows[0].floor_ms === 10773, 'the floor is the length at 75 m/s');
ok((await t.owner("select floor_ms from public.course_rules where course_id = 's2c1'")).rows[0].floor_ms === old, "an older map's floor is untouched");

await t.owner(block);
await t.owner(block);
ok((await bal('Ana')) - before.Ana === 5000, 'running the schema again pays nothing more');
ok((await t.owner("select floor_ms from public.course_rules where course_id = 's6c11'")).rows[0].floor_ms === 10773, 'and leaves the floor');
// a later run void for another reason in the same band (a scripted browser) is not paid after the day
await run('Dee', 's6c11', 15000, null, 'void', '2026-12-12 10:00:00-08');
await t.owner(block);
ok((await bal('Dee')) === before.Dee, 'nothing for a run after the fix');
// the player reads their own line (the game's screen), nobody else's
const mine = await t.one('Ana', "select count(*)::int as n from public.credit_events where kind = 'comp'");
const theirs = await t.one('Ben', "select count(*)::int as n from public.credit_events where kind = 'comp'");
ok(mine.n === 1 && theirs.n === 0, 'the line is read by its own player only');
done();
