// Paint finishes, the daily shop and the Race Pass: what boxes can hold,
// the shop's six items and prices, buying (once, with enough credits, only
// today's), the pass's tiers and both tracks, buying Pass+, claiming once,
// a new season starting the pass again, and that nothing pays more to sell
// than it cost.
import { makeDb, ok, done } from './db.mjs';
const t = await makeDb();
await t.owner("insert into public.access_codes (code, label, expires_at) values ('OPENOPEN', 'tests', now() + interval '1 day')");
const bal = async (name) => Number((await t.owner('select public._balance($1) as b', [t.users[name]])).rows[0].b);
const give = (name, n) => t.owner("insert into public.credit_events (uid, delta, kind, note) values ($1, $2, 'admin', 'test')", [t.users[name], n]);
const owns = async (name, item) => (await t.owner('select coalesce((select count from public.inventory where uid = $1 and item = $2), 0) as n', [t.users[name], item])).rows[0].n;
const boxes = async (name) => (await t.owner('select coalesce((select free_boxes from public.garage where uid = $1), 0) as n', [t.users[name]])).rows[0].n;

// --- items
const items = (await t.owner('select id, kind, source, sell from public.items')).rows;
ok(items.length === 175, '123 from before Season 5 and its 52: ' + items.length);
ok(items.filter((i) => i.kind === 'finish').length === 12 && items.filter((i) => i.source === 'pass').length === 23, 'finishes, and pass-only items (12 and Season 5\'s 11)');
ok(items.filter((i) => i.source === 'box').length === 118, 'boxes hold the 97 from before and Season 5\'s 21');
ok(items.filter((i) => i.source === 'earned').length === 17 && items.filter((i) => i.source === 'shop' && i.kind !== 'finish').length === 3, '17 earned, 3 shop specials');
await t.mkUser('Box');
await t.one('Box', "select public.redeem_access('OPENOPEN') as j");
await give('Box', 100 * 400);
for (let k = 0; k < 400; k++) await t.one('Box', 'select public.open_box(false) as j');
const got = (await t.owner("select i.source, count(*)::int n from public.inventory v join public.items i on i.id = v.item where v.uid = $1 group by i.source", [t.users.Box])).rows;
ok(got.length === 1 && got[0].source === 'box', 'no box ever holds a shop or pass item (400 boxes) ' + JSON.stringify(got));

// --- the shop
await t.mkUser('Sam');
const shop = (await t.one('Sam', 'select public.shop_today() as j')).j;
ok(shop.items.length === 7, 'seven items today ' + shop.items.map((i) => i.item).join(', '));
const special = shop.items[6], spRow = (await t.owner('select source, price, max_supply from public.items where id = $1', [special.item])).rows[0];
ok(spRow.source === 'shop' && special.kind !== 'finish' && special.price === spRow.price && spRow.price >= 2500 && spRow.max_supply === 100,
  'the seventh is a Season 5 special at its own price, 100 copies at most ' + JSON.stringify(special));
for (const [k, want] of [['car', 12000], ['finish', 6000], ['anim', 5000], ['decal', 2000], ['wheel', 2000], ['cel', 1500], ['boost', 1000], ['title', 500], ['icon', 500]]) {
  ok((await t.owner('select public._shop_price($1) as p', [k])).rows[0].p === want, 'the shop price of a ' + k + ': ' + want);
}
ok(shop.items[0].kind === 'car' && shop.items[1].kind === 'finish' && shop.items[2].kind === 'anim', 'a car, a paint finish and an animated decal first');
ok(!shop.items.some((i) => /pass|neon|chrome/.test(i.item)), 'never a pass-only item');
const days = new Set();
for (const d of ['20261112', '20261113', '20261114', '20261115']) days.add((await t.owner('select public._shop_items($1) as a', [d])).rows[0].a.join());
ok(days.size >= 3, 'it changes from day to day');
ok((await t.owner("select public._shop_items('20261112') = public._shop_items('20261112') as s")).rows[0].s, 'and is the same for everyone on a day');
const car = shop.items[0];
ok(car.price === 12000 && !car.owned, 'a car costs 12 000');
ok(/costs 12000/.test(await t.err('Sam', 'select public.buy_item($1)', [car.item])), 'not without the credits');
await give('Sam', 20000);
const b1 = (await t.one('Sam', 'select public.buy_item($1) as j', [car.item])).j;
ok(b1.ok && b1.price === 12000 && (await bal('Sam')) === 8000 && (await owns('Sam', car.item)) === 1, 'bought: 12 000 off, the car owned');
ok(/already own/.test(await t.err('Sam', 'select public.buy_item($1)', [car.item])), 'not twice');
ok((await t.one('Sam', 'select public.shop_today() as j')).j.items[0].owned === true, 'the shop shows it owned');
ok(/isn't in the shop today/.test(await t.err('Sam', "select public.buy_item('finish:chrome')")), 'pass items can\'t be bought');
const notToday = items.find((i) => i.source === 'box' && i.kind === 'car' && i.id !== car.item);
ok(/isn't in the shop today/.test(await t.err('Sam', 'select public.buy_item($1)', [notToday.id])), 'nor anything not in today\'s six');
const fin = shop.items[1];
await t.one('Sam', 'select public.buy_item($1) as j', [fin.item]);
const lo = (await t.one('Sam', 'select public.set_loadout($1) as j', [JSON.stringify({ finish: fin.item })])).j;
ok(lo.finish === fin.item, 'a paint finish goes on the car');
ok(/own that/.test(await t.err('Sam', 'select public.set_loadout($1)', [JSON.stringify({ finish: 'finish:chrome' })])), 'only one you own');
// nothing sells for more than it costs
const worst = (await t.owner('select max(sell::float / public._shop_price(kind)) as r from public.items')).rows[0].r;
ok(worst <= 0.2, 'every item sells back for a fifth of its shop price at most (' + worst.toFixed(3) + ')');
const worstOwn = (await t.owner('select max(sell::float / public._item_price(id)) as r from public.items')).rows[0].r;
ok(worstOwn <= 0.2, 'and of its own price, where it has one (' + worstOwn.toFixed(3) + ')');

// --- the pass
await t.mkUser('Pia');
await t.one('Pia', "select public.redeem_access('OPENOPEN') as j");
let pass = (await t.one('Pia', 'select public.my_pass() as j')).j;
ok((await t.owner('select public._pass_season() as s, public._pass_stepped() as st')).rows.every((r) => r.s === 'P3' && r.st === false), 'Season 4 still running: its pass, at its pace');
ok(pass.tier === 0 && pass.tiers === 50 && pass.perTier === 25 && pass.runs === 0 && pass.done === 0 && pass.marks.length === 50 && pass.marks[0] === 25 && pass.marks[9] === 250
  && pass.marks[49] === 1250 && pass.price === 30000 && !pass.plus && pass.rewards.length === 50, 'a fresh pass ' + JSON.stringify({ ...pass, rewards: pass.rewards.length }));
ok(pass.rewards[4].free.boxes === 1 && pass.rewards[3].free.credits === 100 && pass.rewards[29].plus.item === 'finish:chrome', 'the rewards');
// 3 finishes count
for (let k = 0; k < 3; k++) {
  const s = (await t.one('Pia', "select public.start_run('s4c1', $1, 'fp', false) as j", ['e'.repeat(32)])).j;
  await t.owner("update public.runs set started_at = now() - interval '20 seconds' where id = $1", [s.run]);
  const f = (await t.one('Pia', 'select public.finish_run($1, 20000, 100, false) as j', [s.run])).j;
  if (k === 2) ok(f.pass_runs === 3 && f.pass_done === 3, 'finishes count toward the pass ' + f.pass_runs);
}
// the pace until Season 5 begins: 25 runs a tier, as the page that is live then says
const paceIs = async (table) => {
  for (const [runs, tier] of table) ok((await t.owner('select public._pass_tier($1) as t', [runs])).rows[0].t === tier, runs + ' counted runs: tier ' + tier);
};
await paceIs([[0, 0], [24, 0], [25, 1], [249, 9], [250, 10], [274, 10], [275, 11], [750, 30], [1249, 49], [1250, 50], [99999, 50]]);
/* Both pages against this server, at several places on the pass.
   The page from before Season 5 (main's index.html; Garage.onFinish and Garage.renderPass) knows no `marks`:
     after a finish   pass.runs = f.pass_runs; pass.tier = Math.min(pass.tiers, Math.floor(f.pass_runs / pass.perTier));
     the line         into = P.tier >= P.tiers ? P.perTier : P.runs - P.tier * P.perTier;
                      'Tier ' + P.tier + ' of ' + P.tiers + ' · ' + into + ' / ' + P.perTier + ' finished runs to the next'
     the bar          into / P.perTier * 100 %
   Season 5's page (Garage.load, passTierOf, passInto) reads `done` and `marks`. */
const oldTier = (P, passRuns) => Math.min(P.tiers, Math.floor(passRuns / P.perTier));
const oldInto = (P) => (P.tier >= P.tiers ? P.perTier : P.runs - P.tier * P.perTier);
const newTier = (P, runs) => { let k = 0; while (k < P.tiers && P.marks[k] <= runs) k++; return k; };
const newInto = (P) => { if (P.tier >= P.tiers) return [1, 1]; const from = P.tier ? P.marks[P.tier - 1] : 0; return [Math.max(0, P.done - from), P.marks[P.tier] - from]; };
await t.mkUser('Old');
await t.one('Old', "select public.redeem_access('OPENOPEN') as j");
const pages = async (when, sizes, places, edge) => {
  // sizes: [up to tier, runs a tier]; the truth worked out here, not asked of the server
  const need = (tier) => sizes.reduce((a, [upto, per], i) => a + per * Math.max(0, Math.min(tier, upto) - (i ? sizes[i - 1][0] : 0)), 0);
  const tierOf = (runs) => { let k = 0; while (k < 50 && need(k + 1) <= runs) k++; return k; };
  const setRuns = (runs) => t.owner('insert into public.garage (uid, pass_season, pass_runs) values ($1, public._pass_season(), $2) on conflict (uid) do update set pass_season = excluded.pass_season, pass_runs = $2', [t.users.Old, runs]);
  let bad = [];
  for (const runs of places) {
    await setRuns(runs);
    const P = (await t.one('Old', 'select public.my_pass() as j')).j;
    const tier = tierOf(runs), size = tier < 50 ? need(tier + 1) - need(tier) : 0, into = runs - need(tier);
    const o = oldInto(P), [ni, nn] = newInto(P);
    // the old page: the server's tier is the one its own sum gives, the line is never negative nor past the tier's size, the bar is as full as the tier really is
    if (P.tier !== tier || P.perTier !== 25 || oldTier(P, P.runs) !== tier || o < 0 || o > P.perTier || (tier < 50 && (o >= P.perTier || o !== Math.floor(into * 25 / size)))) bad.push('old page at ' + runs + ': ' + JSON.stringify([P.tier, P.runs, P.perTier, o]));
    // the new page: the real count, the real marks, the real line
    if (P.done !== runs || newTier(P, P.done) !== tier || P.marks.some((m, k) => m !== need(k + 1)) || (tier < 50 && (ni !== into || nn !== size))) bad.push('new page at ' + runs + ': ' + JSON.stringify([P.tier, P.done, ni, nn]));
  }
  ok(bad.length === 0, when + ': at ' + places.join(', ') + ' runs the old page\'s line is within its tier and the new page\'s is exact ' + bad.join(' | '));
  // a finish that reaches a tier: both pages work the new tier out of the answer
  await setRuns(edge - 1);
  const P = (await t.one('Old', 'select public.my_pass() as j')).j;
  const s = (await t.one('Old', "select public.start_run('s4c1', $1, 'fp', false) as j", ['f'.repeat(32)])).j;
  await t.owner("update public.runs set started_at = now() - interval '20 seconds' where id = $1", [s.run]);
  const f = (await t.one('Old', 'select public.finish_run($1, 20000, 100, false) as j', [s.run])).j;
  ok(f.pass_done === edge && oldTier(P, f.pass_runs) === tierOf(edge) && newTier(P, f.pass_done) === tierOf(edge) && tierOf(edge) === tierOf(edge - 1) + 1
    && f.pass_runs - tierOf(edge) * P.perTier === 0, when + ': the finish that makes ' + edge + ' runs shows tier ' + tierOf(edge) + ' on both pages ' + JSON.stringify([f.pass_runs, f.pass_done]));
  return P;
};
const flat = await pages('before Season 5', [[50, 25]], [0, 1, 12, 24, 25, 60, 250, 251, 750, 774, 1249, 1250, 3000], 250);
ok(flat.runs === 249 && flat.done === 249, 'and until then the old page is given the runs themselves: nothing it shows changes when this file is run');
// jump to tier 6
await t.owner('update public.garage set pass_runs = 150 where uid = $1', [t.users.Pia]);
pass = (await t.one('Pia', 'select public.my_pass() as j')).j;
ok(pass.tier === 6 && pass.perTier === 25, '150 counted runs: tier 6');
const c0 = await bal('Pia'), bx0 = await boxes('Pia');
const cl = (await t.one('Pia', 'select public.claim_pass() as j')).j;
ok(cl.got.length === 6 && (await bal('Pia')) === c0 + 500 && (await boxes('Pia')) === bx0 + 1, 'the free track: 5 x 100 credits and a box ' + JSON.stringify(cl.got));
ok((await t.one('Pia', 'select public.claim_pass() as j')).j.got.length === 0, 'collected once');
ok(/Pass\+ costs 30000/.test(await t.err('Pia', 'select public.buy_pass()')), 'Pass+ needs 30 000 credits');
await give('Pia', 40000);
const c1 = await bal('Pia'), bx1 = await boxes('Pia');
const bp = (await t.one('Pia', 'select public.buy_pass() as j')).j;
ok(bp.ok && (await bal('Pia')) === c1 - 30000 && (await boxes('Pia')) === bx1, 'Pass+ costs 30 000 and collects nothing by itself');
// the player clicks each reward
const one = (tier, plus) => t.one('Pia', 'select public.claim_pass_reward($1, $2) as j', [tier, plus]).then((r) => r.j);
const c3 = await one(3, true);
ok(c3.got.boxes === 1 && c3.got.tier === 3 && (await boxes('Pia')) === bx1 + 1, 'clicking Pass+ tier 3 collects its box (out of order is fine)');
ok(/Already collected/.test(await t.err('Pia', 'select public.claim_pass_reward(3, true)')), 'once');
ok(/haven.t reached/.test(await t.err('Pia', 'select public.claim_pass_reward(7, true)')), 'not a tier not reached yet');
await one(1, true); await one(2, true);
let pc = (await t.one('Pia', 'select public.my_pass() as j')).j;
ok(pc.plus_upto === 3 && pc.plus_got.length === 0, 'tiers 1 to 3 collected: kept as "up to 3" ' + JSON.stringify([pc.plus_upto, pc.plus_got]));
await one(5, true);
pc = (await t.one('Pia', 'select public.my_pass() as j')).j;
ok(pc.plus_upto === 3 && pc.plus_got.join() === '5', 'tier 5 alone: listed separately');
await one(4, true); await one(6, true);
ok((await t.one('Pia', 'select public.my_pass() as j')).j.plus_upto === 6, 'then 4 and 6: up to 6');
ok((await boxes('Pia')) === bx1 + 5 && (await owns('Pia', 'title:pass-holder')) === 1, '5 boxes and the Pass Holder title in all');
ok(/already have Pass\+/.test(await t.err('Pia', 'select public.buy_pass()')), 'bought once a season');
await t.owner('update public.garage set pass_runs = 10000 where uid = $1', [t.users.Pia]);
const all = (await t.one('Pia', 'select public.claim_pass() as j')).j;
ok(all.got.length === 88, 'the top of the pass: 44 more tiers on both tracks ' + all.got.length);
// skipping tiers lands on the start of a tier, whatever its size
await t.mkUser('Skip');
await give('Skip', 100000);
await t.owner('insert into public.garage (uid, pass_season, pass_runs) values ($1, public._pass_season(), 95) on conflict (uid) do update set pass_season = excluded.pass_season, pass_runs = 95', [t.users.Skip]);
await t.one('Skip', 'select public.buy_tiers(3) as j');
const sk = (await t.one('Skip', 'select public.my_pass() as j')).j;
ok(sk.tier === 6 && sk.done === 150 && (await bal('Skip')) === 100000 - 7500, 'tier 3 and 3 skipped: tier 6, at its first run (150), for 7 500');
await t.owner('update public.garage set pass_runs = 1200 where uid = $1', [t.users.Skip]);
ok(/past the last tier/.test(await t.err('Skip', 'select public.buy_tiers(3)')), 'never past tier 50');
ok((await owns('Pia', 'finish:chrome')) === 1 && (await owns('Pia', 'finish:neon')) === 1 && (await owns('Pia', 'icon:pass-gem')) === 1, 'Chrome, Neon and the pass icons');
ok((await t.one('Pia', 'select public.my_pass() as j')).j.tier === 50, 'and it stops at tier 50');
ok(/permission denied/.test(await t.err('Pia', "select public._pass_give(auth.uid(), '{\"boxes\": 99}', 'x')")), 'no player can hand out rewards');
// a new season: the pass starts again
await t.owner("insert into public.season_awards (season, data) values ('final:Test season', '{}')");
pass = (await t.one('Pia', 'select public.my_pass() as j')).j;
ok(pass.tier === 0 && !pass.plus && pass.free_upto === 0, 'a season closes: a fresh pass, Pass+ to buy again');
const s = (await t.one('Pia', "select public.start_run('s4c1', $1, 'fp', false) as j", ['e'.repeat(32)])).j;
await t.owner("update public.runs set started_at = now() - interval '20 seconds' where id = $1", [s.run]);
const f1 = (await t.one('Pia', 'select public.finish_run($1, 20000, 100, false) as j', [s.run])).j;
ok(f1.pass_done === 1 && f1.pass_runs === 2, 'and counts from 1 (a tenth of a tier: 2 of 25 to the old page) ' + JSON.stringify([f1.pass_done, f1.pass_runs]));
// --- Season 5's pace, which begins with Season 5's pass: 10 runs a tier to tier 10, 20 to tier 30, 30 to tier 50
ok((await t.owner('select public._pass_season() as s, public._pass_stepped() as st, public._season_now() as n')).rows.every((r) => r.s !== 'P3' && r.st === true && r.n >= 5), 'Season 4 closed (the first finish after the test season rolled it over) and a later season begun: a new pass, at Season 5\'s pace');
await paceIs([[0, 0], [9, 0], [10, 1], [99, 9], [100, 10], [119, 10], [120, 11], [500, 30], [529, 30], [530, 31], [1099, 49], [1100, 50], [99999, 50]]);
ok((await t.owner('select bool_and(public._pass_need(t) <= 25 * t) as s from generate_series(0, 50) t')).rows[0].s, 'no tier needs more runs than it did at 25 a tier');
const p4 = (await t.one('Pia', 'select public.my_pass() as j')).j;
ok(p4.perTier === 25 && p4.marks[0] === 10 && p4.marks[9] === 100 && p4.marks[29] === 500 && p4.marks[49] === 1100, 'the marks are the stepped ones');
await pages('Season 5', [[10, 10], [30, 20], [50, 30]], [0, 1, 5, 9, 10, 55, 100, 107, 119, 120, 500, 501, 515, 529, 1099, 1100, 3000], 100);
await pages('Season 5, into the last twenty', [[10, 10], [30, 20], [50, 30]], [499, 500, 530], 500);
// skipping tiers lands on the start of a tier, whatever its size
await t.owner('insert into public.garage (uid, pass_season, pass_runs) values ($1, public._pass_season(), 95) on conflict (uid) do update set pass_season = excluded.pass_season, pass_runs = 95', [t.users.Skip]);
const skBal = await bal('Skip');
await t.one('Skip', 'select public.buy_tiers(3) as j');
const sk5 = (await t.one('Skip', 'select public.my_pass() as j')).j;
ok(sk5.tier === 12 && sk5.done === 140 && sk5.runs === 300 && (await bal('Skip')) === skBal - 7500, 'Season 5: tier 9 and 3 skipped: tier 12, at its first run (140), for 7 500');
await t.owner('update public.garage set pass_runs = 1050 where uid = $1', [t.users.Skip]);
ok(/past the last tier/.test(await t.err('Skip', 'select public.buy_tiers(3)')), 'never past tier 50');
// --- Season 5's pass: its own rewards on both tracks, every one a real item, and what the free track pays
await t.owner("insert into public.settings (key, value) values ('season', '{\"n\": 5}') on conflict (key) do update set value = excluded.value");
const p5 = (await t.one('Pia', 'select public.my_pass() as j')).j;
const rw5 = p5.rewards, ids = new Set(items.map((i) => i.id));
ok(rw5.every((r) => (!r.free.item || ids.has(r.free.item)) && (!r.plus.item || ids.has(r.plus.item))), 'every item on Season 5\'s pass exists');
ok(rw5.every((r) => [r.free.item, r.plus.item].every((id) => !id || ['pass'].includes(items.find((i) => i.id === id).source))), 'and is a pass item (never a box, shop, money or earned one)');
const freeItems = rw5.filter((r) => r.free.item).map((r) => r.tier + ':' + r.free.item).join(' ');
ok(freeItems === '3:icon:s5-milestone 10:title:road-tripper 20:decal:crater 25:title:grinder 30:wheel:compass 40:boost:ember 50:icon:pass-medal', 'the free track\'s seven items ' + freeItems);
ok(rw5.filter((r) => r.plus.item).length === 10 && rw5[21].plus.item === 'decal:arch' && rw5[39].plus.item === 'anim:blackice' && rw5[34].plus.item === 'cel:clearing', 'Pass+: ten items, the season\'s among them');
const freeCr = rw5.reduce((a, r) => a + (r.free.credits || 0), 0), freeBx = rw5.reduce((a, r) => a + (r.free.boxes || 0), 0);
ok(freeCr === 7000 && freeBx === 5 && rw5[1].free.credits === 100 && rw5[10].free.credits === 150 && rw5[30].free.credits === 250, 'the free track pays 7 000 credits and 5 boxes in all (100, 150, 250 a tier)');
await t.owner("update public.settings set value = '{\"n\": 4}' where key = 'season'");
ok((await t.one('Pia', 'select public.my_pass() as j')).j.rewards[0].plus.item === 'title:pass-holder', 'a season before the fifth keeps the pass it had');
await t.owner("delete from public.settings where key = 'season'");
const st = (await t.admin('select public.admin_shop_stats() as j')).rows[0].j;
ok(st.shopCredits === 18000 && st.plus === 0, 'the admin sees shop takings ' + JSON.stringify(st));
done();
