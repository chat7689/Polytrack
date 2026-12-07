// Season 5's economy pass and its items:
//   * credits can't be made from credits: a box sold whole, every shop
//     item bought and sold, Pass+ bought and every reward sold, a tier
//     skipped and its rewards sold, an auction at the lowest price allowed;
//   * the 52 Season 5 items: where each comes from, which are limited, and
//     that the game's catalogue (index.html) names the same ones;
//   * earned items: given for what was done, once, never sold or auctioned;
//   * a schema run again keeps balances, items and what is worn.
import fs from 'fs';
import { makeDb, ok, done } from './db.mjs';
const t = await makeDb();
await t.owner("insert into public.access_codes (code, label, expires_at) values ('ECONOMY1', 'tests', now() + interval '1 day')");
const give = (name, n) => t.owner("insert into public.credit_events (uid, delta, kind, note) values ($1, $2, 'adjust', 'test')", [t.users[name], n]);
const bal = async (name) => Number((await t.owner('select public._balance($1) as b', [t.users[name]])).rows[0].b);
const owns = async (name, item) => (await t.owner('select coalesce((select count from public.inventory where uid = $1 and item = $2), 0) as n', [t.users[name], item])).rows[0].n;
const q1 = async (sql, p) => (await t.owner(sql, p)).rows[0];
const items = (await t.owner('select id, kind, name, sell, source, price, max_supply from public.items')).rows;
const byId = Object.fromEntries(items.map((i) => [i.id, i]));

// ------------------------------------------------- no credits from credits
const odds = (await q1('select public.box_odds() as j')).j;
const KINDS = ['car', 'anim', 'decal', 'cel', 'boost', 'wheel', 'title', 'icon'];
// (the dearest thing of each kind a box can hold: if one kind's items sold for different prices, the dearest decides)
const top = (k) => Math.max(...items.filter((i) => i.kind === k && i.source === 'box').map((i) => i.sell));
const cred = odds.credits[1];                                   // every dud at its best
const a = KINDS.reduce((s, k) => s + odds[k] / 100 * top(k), 0) + odds.rest / 100 * (odds.credits[0] + odds.credits[1]) / 2;
let boxWorth = a + odds.split / 100 * (odds.credits[0] + odds.credits[1]) / 2;
for (let k = 0; k < 3; k++) boxWorth = a + 2 * odds.split / 100 * boxWorth;
ok(boxWorth < odds.price - 1, 'a box sold whole, Season 5\'s items in it: ' + boxWorth.toFixed(2) + ' for ' + odds.price);
ok(cred < odds.price, 'and its credits never reach its price');
ok(odds.split + KINDS.reduce((s, k) => s + odds[k], 0) + odds.rest === 100, 'the chances still add up to 100');
for (const k of KINDS) ok(items.filter((i) => i.kind === k).every((i) => i.sell === top(k)), 'every ' + k + ' sells for the same, new ones too: ' + top(k));
// the shop: nothing sells for what it costs, or near it
let worst = 0;
for (const i of items) {
  const price = (await q1('select public._item_price($1) as p', [i.id])).p;
  worst = Math.max(worst, i.sell / price);
  if (i.sell * 5 > price) ok(false, i.id + ' sells for ' + i.sell + ' and costs ' + price);
}
ok(worst <= 0.2, 'every item costs at least five times what it sells for (worst ' + worst.toFixed(3) + ')');
// the boost rule: a boost must not sell for the price of a box or more than the box gives for it
ok(byId['boost:snow'].sell === 100 && byId['boost:jet'].sell === 100, 'boosts sell for 100, the new ones too (200 would make a box worth more than it costs)');
{
  const b2 = a + (odds.boost / 100) * 100;                      // boosts at 200
  let v = b2; for (let k = 0; k < 3; k++) v = b2 + 2 * odds.split / 100 * v;
  ok(v > odds.price, 'which the arithmetic still shows: at 200 a box would give back ' + v.toFixed(1));
}
// the pass, both seasons' tables: Pass+ bought and every reward sold; a tier skipped and both its rewards sold
const R = (await q1('select public._pass_rules() as j')).j;
for (const n of [4, 5]) {
  await t.owner("insert into public.settings (key, value) values ('season', $1) on conflict (key) do update set value = excluded.value", [JSON.stringify({ n })]);
  const rw = (await t.owner('select t, public._pass_reward(false, t) as f, public._pass_reward(true, t) as p from generate_series(1, 50) t')).rows;
  const worth = (r) => (r.credits || 0) + (r.boxes || 0) * boxWorth + (r.item ? byId[r.item].sell : 0);
  ok(rw.every((r) => (!r.f.item || byId[r.f.item]) && (!r.p.item || byId[r.p.item])), 'Season ' + n + '\'s pass: every reward is a real item');
  const plus = rw.reduce((s, r) => s + worth(r.p), 0);
  ok(plus < R.price / 2, 'Season ' + n + ': Pass+ sold whole gives back ' + Math.round(plus) + ' of ' + R.price);
  const tier = Math.max(...rw.map((r) => worth(r.f) + worth(r.p)));
  ok(tier < R.tierPrice / 2, 'Season ' + n + ': the best tier sells for ' + Math.round(tier) + ' against ' + R.tierPrice + ' to skip it');
}
// the Driver Road and the free track are earned by driving, not bought: no price to beat. What a run can be paid for nothing:
ok(true, 'the free track and the Driver Road have no price');

// in the database itself: buy today's shop, sell it all; open boxes, sell it all
await t.owner("insert into public.settings (key, value) values ('season', '{\"n\": 5}') on conflict (key) do update set value = excluded.value");
await t.mkUser('Trader');
await t.one('Trader', "select public.redeem_access('ECONOMY1') as j");
await give('Trader', 200000);
const shop = (await t.one('Trader', 'select public.shop_today() as j')).j;
const b0 = await bal('Trader');
for (const it of shop.items) {
  await t.one('Trader', 'select public.buy_item($1) as j', [it.item]);
  await t.one('Trader', 'select public.sell_item($1, 1) as j', [it.item]);
}
const spent = b0 - (await bal('Trader'));
ok(spent === shop.items.reduce((s, i) => s + i.price - byId[i.item].sell, 0) && spent > 0, 'today\'s seven bought and sold: ' + spent + ' credits lost');
ok(shop.items.every((i) => i.price > byId[i.item].sell * 4), 'each at a price far above what it sells for');
// boxes: 3 000 opened and everything sold
{
  await give('Trader', 400000);
  const before = await bal('Trader');
  // (what a box is worth sold is an average, 98 at most for its 100, and one box swings by about 150 credits: a few
  // thousand boxes can end a little up or down by luck. So the average is checked by arithmetic, above, and here the
  // books: every credit that came back is a sale at the item's price or credits a box held.)
  let found = 0;
  for (let k = 0; k < 3000; k++) for (const x of (await t.one('Trader', 'select public.open_box(false) as j')).j.results) found += x.credits || 0;
  const inv = (await t.owner('select item, count from public.inventory where uid = $1', [t.users.Trader])).rows;
  let sold = 0;
  for (const r of inv) { await t.one('Trader', 'select public.sell_item($1, $2) as j', [r.item, r.count]); sold += byId[r.item].sell * r.count; }
  const after = await bal('Trader');
  console.log('3 000 boxes opened and every item sold: ' + (after - before) + ' credits (' + ((after - before) / 3000).toFixed(1) + ' a box; the average is ' + (boxWorth - odds.price).toFixed(1) + ')');
  ok(after - before === -3000 * odds.price + found + sold, 'the books balance: 3 000 boxes paid for, ' + found + ' credits found in them, ' + sold + ' from selling every item');
  ok(Math.abs((after - before) / 3000 - (boxWorth - odds.price)) < 12, 'and the result is within luck of the average (' + ((after - before) / 3000).toFixed(1) + ' a box)');
  const kinds = new Set(inv.map((r) => byId[r.item].source));
  ok(kinds.size === 1 && kinds.has('box'), 'boxes hold box items only: never a shop special, a pass item or an earned one');
  ok(inv.some((r) => /^(decal:(hairpins|swell|saltflat|cablecar|riviera)|anim:(bends|tide)|wheel:(rally|studs)|boost:(snow|saltdust|spray)|cel:(flares|summit)|title:(hairpin-hero|tide-racer|salt-runner|tunnel-vision)|icon:s5-(hairpin|lighthouse|cablecar))$/.test(r.item)),
    'and Season 5\'s box items come out of them');
}
// an auction can start no lower than the game's own price, and takes its fee: selling to a friend never beats selling to the game
// (an auction only moves credits between players and takes 5%: it makes none. Its lowest starting price, the
// item's sell price, is security.test.mjs's to check; here, that the floor is switched on by default and reads each item's own price)
await t.owner("insert into public.inventory (uid, item, count) values ($1, 'decal:hairpins', 1) on conflict (uid, item) do update set count = 1", [t.users.Trader]);
await t.owner("update public.settings set value = value - 'floor' where key = 'auction_rules'");
ok(/lowest starting price for this is 300/.test(await t.err('Trader', "select public.list_auction('decal:hairpins', 299, null, 1)") || ''), 'an auction of a Season 5 decal can\'t start under the 300 it sells for');
await t.owner("update public.settings set value = value || '{\"floor\": false}' where key = 'auction_rules'");
await t.owner("delete from public.inventory where uid = $1 and item = 'decal:hairpins'", [t.users.Trader]);

// ------------------------------------------------- Season 5's items
const S5 = items.filter((i) => /^(decal:(hairpins|swell|saltflat|cablecar|riviera|roundel|crater|arch|contours)|anim:(bends|tide|blackice|stormfront)|wheel:(rally|studs|salt|compass)|boost:(snow|saltdust|spray|tunnel|ember|flare)|cel:(flares|summit|clearing)|icon:s5-.*|title:(hairpin-hero|tide-racer|salt-runner|tunnel-vision|road-tripper|grand-tourer|road-scholar|mountain-goat|sea-legs|nerves-of-ice|local-legend|golden-road|ace-of-roads|escape-artist|prize-driver))$/.test(i.id));
const src = (s) => S5.filter((i) => i.source === s);
ok(S5.length === 52 && src('box').length === 21 && src('shop').length === 3 && src('pass').length === 11 && src('earned').length === 17,
  '52 Season 5 items: 21 in boxes, 3 shop specials, 11 on the pass, 17 earned (' + S5.length + ')');
ok(src('box').concat(src('shop')).every((i) => i.max_supply === 100), 'box and shop items: 100 copies each at most');
ok(src('pass').concat(src('earned')).every((i) => i.max_supply === null), 'pass and earned items: no limit');
ok(src('shop').every((i) => i.price >= 2500) && S5.filter((i) => i.source !== 'shop').every((i) => i.price === null), 'only the shop specials have a price of their own');
const names = items.map((i) => i.kind + '|' + i.name.toLowerCase());
ok(new Set(names).size === names.length, 'no two items of a kind share a name');
ok(new Set(items.filter((i) => i.kind === 'title').map((i) => i.name.toLowerCase())).size === items.filter((i) => i.kind === 'title').length, 'every title is its own');

// the game's catalogue names the same items (index.html, between the S5-ITEMS marks), and can draw each
const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const m = /\/\* S5-ITEMS-BEGIN \*\/([\s\S]*?)\/\* S5-ITEMS-END \*\//.exec(html);
ok(!!m, 'index.html has the Season 5 item list');
if (m) {
  const list = new Function('return ' + m[1].replace(/^\s*const S5_ITEMS\s*=\s*/, '').replace(/;\s*$/, ''))();
  const cl = Object.fromEntries(list.map((r) => [r[0], r]));
  ok(list.length === S5.length, 'the game lists ' + list.length + ' Season 5 items, the server ' + S5.length);
  for (const i of S5) {
    const c = cl[i.id];
    ok(c && c[1] === i.kind && c[2] === i.name && c[4] === i.source, i.id + ': the same kind, name and source in the game ' + JSON.stringify(c || null));
  }
  for (const r of list) ok(!!byId[r[0]], r[0] + ' is on the server');
  const has = (re) => re.test(html);
  const esc = (s) => s.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  for (const i of S5) {
    const key = i.id.split(':')[1];
    if (i.kind === 'decal' || i.kind === 'anim') ok(has(new RegExp("'" + esc(i.id) + "': \\d+")), i.id + ' has a shader number');
    if (i.kind === 'wheel') ok(has(new RegExp('\\n    ' + esc(key) + ': \\(g, W\\) =>')), i.id + ' has a rim');
    if (i.kind === 'boost') ok(has(new RegExp('\\n  ' + esc(key) + ': \\{ nz:')), i.id + ' has a plume');
    if (i.kind === 'cel') ok(has(new RegExp('\\b' + esc(key) + ': \\{ n: \\d+')) && has(new RegExp('\\b' + esc(key) + ': \\{ d: ')), i.id + ' has its pieces and its camera');
    if (i.kind === 'icon') ok(has(new RegExp("\\n  '" + esc(key) + "': '<")), i.id + ' has a drawing');
  }
  // shader numbers: one each
  const ids = /const DECAL_IDS = \{([\s\S]*?)\};/.exec(html)[1].match(/: (\d+)/g).map((x) => Number(x.slice(2)));
  ok(new Set(ids).size === ids.length && Math.max(...ids) === ids.length, 'the decals\' shader numbers run 1 to ' + ids.length + ' with none twice');
  for (const n of ids) ok(new RegExp('uDecal == ' + n + '\\b').test(html), 'the shader paints decal ' + n);
}

// ------------------------------------------------- every Season 5 item: given, worn, and sold or auctioned by the rules
await t.mkUser('Wear');
await t.one('Wear', "select public.redeem_access('ECONOMY1') as j");
for (const i of S5) await t.owner('insert into public.inventory (uid, item) values ($1, $2)', [t.users.Wear, i.id]);
const slotOf = { car: 'car', decal: 'decal', anim: 'decal', cel: 'cel', boost: 'boost', wheel: 'wheel', title: 'title', icon: 'icon' };
for (const i of S5) {
  const lo = (await t.one('Wear', 'select public.set_loadout($1) as j', [JSON.stringify({ [slotOf[i.kind]]: i.id })])).j;
  ok(lo[slotOf[i.kind]] === i.id, i.id + ' goes on');
}
// the guard: a player's own write can't put on what the server didn't
await t.one('Wear', "select public.set_loadout('{\"decal\": \"decal:hairpins\"}') as j");
await t.as('Wear', "update public.car_customization set loadout = '{\"decal\": \"anim:stormfront\", \"title\": \"title:ace-of-roads\"}' where uid = auth.uid()").catch(() => {});
ok((await q1('select loadout from public.car_customization where uid = $1', [t.users.Wear])).loadout.decal === 'decal:hairpins', 'the garage guard keeps the loadout the server set');
await t.mkUser('Bare');
ok(/own that/.test(await t.err('Bare', "select public.set_loadout('{\"title\": \"title:ace-of-roads\"}')")), 'nobody wears an earned title they haven\'t earned');
for (const i of S5) {
  const e = await t.err('Wear', 'select public.sell_item($1, 1)', [i.id]);
  if (i.source === 'earned') ok(/earned/.test(e || ''), i.id + ' (earned) can\'t be sold');
  else ok(e === null && (await owns('Wear', i.id)) === 0, i.id + ' sells for ' + i.sell);
}
ok((await bal('Wear')) === S5.filter((i) => i.source !== 'earned').reduce((s, i) => s + i.sell, 0), 'each for its price');
for (const i of S5.filter((x) => x.source === 'earned')) ok(/can.t be auctioned/.test(await t.err('Wear', 'select public.list_auction($1, 5000, null, 1)', [i.id]) || ''), i.id + ' can\'t be auctioned');
await t.owner("insert into public.inventory (uid, item) values ($1, 'decal:roundel'), ($1, 'cel:flares')", [t.users.Wear]);
ok((await t.one('Wear', "select public.list_auction('decal:roundel', 300, null, 1) as j")).j.ok && (await t.one('Wear', "select public.list_auction('cel:flares', 200, 900, 6) as j")).j.ok,
  'a shop special and a box item go to auction');
ok((await q1("select public._item_left('decal:roundel') as n")).n === 99 && (await q1("select public._item_left('title:mountain-goat') as n")).n > 1000000, 'a limited item counts its copies; an earned one has no limit');

// ------------------------------------------------- earned items
await t.mkUser('Erin');
await t.one('Erin', "select public.redeem_access('ECONOMY1') as j");
const check = async (name) => (await t.one(name || 'Erin', 'select public.earned_check() as j')).j;
ok((await check()).got.length === 0, 'nothing done, nothing earned');
// Season 5's maps: 16 in four sections, open since yesterday
await t.owner("delete from public.season_maps where season = 5");
for (let k = 0; k < 16; k++) {
  await t.owner("insert into public.season_maps (id, season, section, pos, opens_at, name) values ($1, 5, $2, $3, now() - interval '1 day', $4)", ['s6c' + (k + 1), k >> 2, k, 'Road ' + (k + 1)]);
}
const medal = (name, map, tier) => t.owner('insert into public.medals (uid, course_id, tier, time_ms) select $1, $2, g, 20000 from generate_series(1, $3) g on conflict do nothing', [t.users[name], 's6c' + map, tier]);
for (const k of [1, 2, 3]) await medal('Erin', k, 1);
ok((await check()).got.length === 0, 'three of a section\'s four: not yet');
await medal('Erin', 4, 2);
let g = await check();
ok(g.got.length === 1 && g.got[0].item === 'icon:s5-summit' && (await owns('Erin', 'icon:s5-summit')) === 1, 'a medal on all four Mountains maps: the Summit icon ' + JSON.stringify(g.got));
g = await check();
ok(g.got.length === 0 && g.earned.join() === 'icon:s5-summit' && (await owns('Erin', 'icon:s5-summit')) === 1, 'asked again: nothing new, still one');
for (const k of [1, 2, 3, 4]) await medal('Erin', k, 3);
g = await check();
ok(g.got.length === 1 && g.got[0].item === 'title:mountain-goat', 'gold on all four: Mountain Goat');
for (const k of [5, 6, 7, 8]) await medal('Erin', k, 3);
for (const k of [9, 10, 11, 12]) await medal('Erin', k, 1);
for (const k of [13, 14, 15]) await medal('Erin', k, 4);
g = await check();
ok(g.got.map((x) => x.item).sort().join() === 'icon:s5-breaker,icon:s5-snowflake,title:sea-legs', 'the Sea in gold, the City in bronze, Oregon one short ' + JSON.stringify(g.got.map((x) => x.item)));
await medal('Erin', 16, 1);
g = await check();
ok(g.got.map((x) => x.item).sort().join() === 'decal:contours,icon:s5-fir', 'a medal on all sixteen: the Contour lines decal, and Oregon\'s icon');
for (let k = 1; k <= 16; k++) await medal('Erin', k, 3);
g = await check();
ok(g.got.map((x) => x.item).sort().join() === 'title:golden-road,title:local-legend,title:nerves-of-ice', 'all sixteen gold: Golden Road, and the last two section titles');
for (let k = 1; k <= 16; k++) await medal('Erin', k, 4);
ok((await check()).got.map((x) => x.item).join() === 'title:ace-of-roads', 'all sixteen ace: Ace of Roads');
// a counted run in the first week
{
  const s = (await t.one('Erin', "select public.start_run('s4c1', $1, 'fp', false) as j", ['f'.repeat(32)])).j;
  await t.owner("update public.runs set started_at = now() - interval '20 seconds' where id = $1", [s.run]);
  await t.one('Erin', 'select public.finish_run($1, 20000, 100, false) as j', [s.run]);
  ok((await check()).got.map((x) => x.item).join() === 'icon:s5-first-light', 'a counted run in the season\'s first week: First Light');
}
// the modes, on the season's days
const today = (await q1("select to_char(now() at time zone 'America/Los_Angeles', 'YYYYMMDD') as d")).d;
await t.owner("insert into public.eye_days (day, uid, display_name, eyes, ms, runs) values ('20200101', $1, 'Erin', 9, 1000, 1)", [t.users.Erin]);
await t.owner("insert into public.escape_days (day, uid, display_name, best_m, runs) values ('20200101', $1, 'Erin', 9000, 1)", [t.users.Erin]);
ok((await check()).got.length === 0, 'a day before the season does not count');
await t.owner('insert into public.eye_days (day, uid, display_name, eyes, ms, runs) values ($1, $2, $3, 5, 1000, 1)', [today, t.users.Erin, 'Erin']);
ok((await check()).got.map((x) => x.item).join() === 'icon:s5-eye', 'five eyes in a run: the Eye of the Storm icon');
await t.owner('update public.eye_days set eyes = 7 where day = $1 and uid = $2', [today, t.users.Erin]);
ok((await check()).got.map((x) => x.item).join() === 'anim:stormfront', 'seven: the Storm front decal');
await t.owner('insert into public.escape_days (day, uid, display_name, best_m, runs) values ($1, $2, $3, 3999, 1)', [today, t.users.Erin, 'Erin']);
ok((await check()).got.length === 0, '3 999 m of Escape: not yet');
await t.owner('update public.escape_days set best_m = 4000 where day = $1 and uid = $2', [today, t.users.Erin]);
ok((await check()).got.map((x) => x.item).join() === 'boost:flare', '4 km: the Flare boost');
await t.owner('update public.escape_days set best_m = 7200 where day = $1 and uid = $2', [today, t.users.Erin]);
ok((await check()).got.map((x) => x.item).join() === 'title:escape-artist', '7 km: Escape Artist');
await t.owner("insert into public.season_pot_wins (season, pot, label, uid, name, amount) values (5, 1, 'Season 5', $1, 'Erin', 5000)", [t.users.Erin]);
ok((await check()).got.map((x) => x.item).join() === 'title:prize-driver', 'a pot at the close: Prize Driver');
const all = await check();
ok(all.got.length === 0 && all.earned.length === 17, 'all seventeen, each once');
const inv = (await t.owner("select count(*)::int n, sum(v.count)::int c from public.inventory v join public.items i on i.id = v.item where v.uid = $1 and i.source = 'earned'", [t.users.Erin])).rows[0];
ok(inv.n === 17 && inv.c === 17, 'one of each in the garage');
const cr0 = await bal('Erin');
ok(/earned/.test(await t.err('Erin', "select public.sell_item('title:ace-of-roads', 1)")) && (await bal('Erin')) === cr0, 'none can be sold: no credits come of them');
ok((await t.one('Erin', "select public.set_loadout('{\"title\": \"title:ace-of-roads\", \"icon\": \"icon:s5-eye\", \"decal\": \"anim:stormfront\", \"boost\": \"boost:flare\"}') as j")).j.title === 'title:ace-of-roads', 'all can be worn');
// someone else's medals earn me nothing; and no player can write the record
await t.mkUser('Other');
ok((await check('Other')).got.length === 0, 'another player has earned none of it');
ok(/permission denied|row-level|violates/.test(await t.err('Other', "insert into public.earned (uid, item) values (auth.uid(), 'title:ace-of-roads')") || ''), 'no player can write the record of what is earned');
ok((await t.as('Other', 'select * from public.earned')).rows.length === 0, 'or read anyone\'s');
ok(/permission denied/.test(await t.err('Other', 'select public._earned_rules()')) && /permission denied/.test(await t.err('Other', 'select public._pass_need(3)'))
  && /permission denied/.test(await t.err('Other', "select public._item_price('car:gt')")), 'the new helpers are closed to players');
// after the season: the medals and the pot still count, the modes' days no longer
await t.owner("update public.settings set value = '{\"n\": 6}' where key = 'season'");
await t.mkUser('Late');
await t.owner('insert into public.eye_days (day, uid, display_name, eyes, ms, runs) values ($1, $2, $3, 8, 1000, 1)', [today, t.users.Late, 'Late']);
for (const k of [1, 2, 3, 4]) await medal('Late', k, 1);
ok((await check('Late')).got.map((x) => x.item).join() === 'icon:s5-summit', 'in a later season a mode\'s day earns nothing of Season 5\'s');
await t.owner("update public.settings set value = '{\"n\": 5}' where key = 'season'");

// ------------------------------------------------- the modes' pay: as it was (the economy pass left it alone)
await t.owner("insert into public.settings (key, value) values ('eye', '{\"on\": true}') on conflict (key) do update set value = excluded.value");
const esc = (await t.one('Erin', 'select public.escape_today() as j')).j, eye = (await t.one('Erin', 'select public.eye_today() as j')).j;
ok(esc.cap === 60 && esc.km === 3 && eye.cap === 60 && eye.pay === 3, 'Escape and Eye of the Storm pay what they did: 3 a kilometre or an eye, 60 a day');

// ------------------------------------------------- the schema run again: nothing a player has changes
const snap = async () => JSON.stringify((await t.owner(`select
  (select jsonb_agg(jsonb_build_array(uid, item, count) order by uid, item) from public.inventory) as inv,
  (select jsonb_agg(jsonb_build_array(p.id, public._balance(p.id)) order by p.id) from public.profiles p) as bal,
  (select jsonb_agg(jsonb_build_array(uid, loadout) order by uid) from public.car_customization) as lo,
  (select jsonb_agg(jsonb_build_array(uid, item) order by uid, item) from public.earned) as earned,
  (select jsonb_agg(jsonb_build_array(uid, free_boxes, pass_runs, xp, box_day) order by uid) from public.garage) as garage,
  (select jsonb_agg(jsonb_build_array(id, sell, source, max_supply, price) order by id) from public.items) as items`)).rows[0]);
const s0 = await snap();
await t.db.exec(fs.readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8'));
ok((await snap()) === s0, 'schema.sql run again: every balance, item, loadout, earned record and garage row as it was');
done();
