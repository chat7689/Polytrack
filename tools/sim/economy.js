// The credit economy over one season (ten school days), for four kinds of
// player, under two rule sets: BEFORE (Season 4's numbers, with Season 5's
// medals, pots and modes as first built) and AFTER (the Season 5 economy
// pass). Every number is copied from supabase/schema.sql by hand: when a
// rule there changes, change it here. No player data: the mix of players is
// a guess from the usage notes (46 players, median driver level 2, 2 593
// boxes in two weeks, half of all sittings 12 runs long).
//   node tools/sim/economy.js            both rule sets, side by side
//   node tools/sim/economy.js after      one of them, in full
const KINDS = ['car', 'anim', 'decal', 'cel', 'boost', 'wheel', 'title', 'icon'];
const SELL = { car: 1000, anim: 500, decal: 300, cel: 200, boost: 100, wheel: 200, title: 100, icon: 100, finish: 400 };
const ODDS = { price: 100, split: 10, car: 1, anim: 2, decal: 3, cel: 4, boost: 5, wheel: 5, title: 10, icon: 10, rest: 50, credits: [1, 25], freeEvery: 50 };

const BEFORE = {
  name: 'before',
  passSteps: [[50, 25]],                              // [up to tier, runs a tier]
  passFree: (t) => (t === 25 || t === 50 ? { item: 1 } : t % 5 === 0 ? { boxes: 1 } : { credits: 100 }),
  passPlus: (t) => ([1, 8, 15, 22, 26, 30, 35, 40, 45, 50].includes(t) ? { item: 1 } : { boxes: t % 10 === 0 ? 3 : 1 }),
  passPrice: 30000, tierPrice: 2500,
  shop: { car: 12000, finish: 6000, anim: 5000, decal: 2500, wheel: 2500, cel: 2500, boost: 1500, title: 1000, icon: 1000 },
  special: null,                                      // the seventh shop slot: [cheapest, dearest]
  escape: { km: 3, cap: 60, missions: [30, 30, 40] }, eye: { eye: 3, cap: 60 },
  medal: [50, 100, 200, 400], firstFinish: 100, run: 1, dayBonus: 300, streak: 25,
  pots: { seasonBase: 2500, seasonRun: 1, sectionBase: 1000, sectionRun: 2, perPlayerDay: 200, ceiling: 20000 }
};
const AFTER = Object.assign({}, BEFORE, {
  name: 'after',
  passSteps: [[10, 10], [30, 20], [50, 30]],
  passFree: (t) => ([3, 10, 20, 25, 30, 40, 50].includes(t) ? { item: 1 } : [1, 5, 15, 35, 45].includes(t) ? { boxes: 1 }
    : { credits: t <= 10 ? 100 : t <= 30 ? 150 : 250 }),
  shop: { car: 12000, finish: 6000, anim: 5000, decal: 2000, wheel: 2000, cel: 1500, boost: 1000, title: 500, icon: 500 },
  special: [2500, 4000],
  dayBox: 1
});

// --- a box: what it is worth sold, and what it holds on average
function box(allHues) {
  const cred = (ODDS.credits[0] + ODDS.credits[1]) / 2, dud = 0.5 * cred + 0.5 * (allHues ? cred : 0);
  const a = KINDS.reduce((s, k) => s + ODDS[k] / 100 * SELL[k], 0) + ODDS.rest / 100 * dud;
  let v = a + ODDS.split / 100 * dud, n = 1;          // the deepest box can't split
  for (let k = 0; k < 3; k++) { v = a + 2 * ODDS.split / 100 * v; n = (1 - ODDS.split / 100) + 2 * ODDS.split / 100 * n; }
  return { sellValue: v, rolled: n };                 // rolled: boxes that give one thing, from one box opened
}
const perBox = (n) => { const b = box(false), o = {}; for (const k of KINDS) o[k] = n * b.rolled * ODDS[k] / 100; o.credits = n * b.rolled * 0.5 * 0.5 * 13; o.hues = n * b.rolled * 0.25; return o; };

// --- the pass: the tier a number of counted runs reaches
function passTier(R, runs) { let t = 0, need = 0, from = 0; for (const [upto, per] of R.passSteps) { while (t < upto) { if (need + per > runs) return t; need += per; t++; } from = upto; } return t; }
function passRuns(R, tier) { let need = 0, t = 0; for (const [upto, per] of R.passSteps) while (t < upto && t < tier) { need += per; t++; } return need; }
const level = (xp) => Math.floor((1 + Math.sqrt(1 + 0.08 * xp)) / 2);
const road = (l) => ([5, 10, 15, 20, 25, 30, 40, 50].includes(l) ? { item: 1 } : l > 50 ? { boxes: 2 } : l % 5 === 0 ? { boxes: 3 } : l % 2 === 1 ? { boxes: 1 } : { credits: Math.min(1000, 50 * l) });

// --- the four players. medals: maps at [bronze, silver, gold, ace] as their best tier.
const PLAYERS = {
  casual: { note: '15 counted runs a day on 4 days (not in a row)', days: [1, 2, 5, 8], runs: 15, maps: 6, medals: [4, 2, 0, 0], pbs: 12, big: 0, esc: 0, eye: 0, n: 30 },
  regular: { note: '50 a day, every day', days: 10, runs: 50, maps: 16, medals: [4, 8, 4, 0], pbs: 60, big: 0, esc: { days: 3, km: 4, missions: 2 }, eye: { days: 2, eyes: 5 }, n: 12 },
  grinder: { note: '250 a day, every day', days: 10, runs: 250, maps: 16, medals: [0, 2, 10, 4], pbs: 150, big: 2, esc: { days: 10, km: 20, missions: 3 }, eye: { days: 5, eyes: 20 }, n: 3 },
  top: { note: '150 a day, top three, wins one section pot', days: 10, runs: 150, maps: 16, medals: [0, 0, 4, 12], pbs: 200, big: 0, esc: { days: 5, km: 8, missions: 3 }, eye: { days: 5, eyes: 12 }, n: 1, pot: true }
};

function season(R, P) {
  const days = Array.isArray(P.days) ? P.days : Array.from({ length: P.days }, (_, i) => i + 1);
  const total = P.runs * days.length, c = {}, boxes = {};
  c.runs = total * R.run;
  c.firstFinish = P.maps * R.firstFinish;
  c.medals = P.medals.reduce((s, n, tier) => s + n * R.medal.slice(0, tier + 1).reduce((a, b) => a + b, 0), 0);
  let streak = 0, last = -9; c.streak = 0;
  for (const d of days) { streak = d === last + 1 ? streak + 1 : 1; last = d; c.streak += R.streak * Math.min(streak, 7); if (streak % 7 === 0) boxes.streak = (boxes.streak || 0) + 1; }
  c.dayBonus = P.big * R.dayBonus;
  if (P.esc) c.escape = P.esc.days * (Math.min(R.escape.cap, R.escape.km * P.esc.km) + R.escape.missions.slice(0, P.esc.missions).reduce((a, b) => a + b, 0));
  if (P.eye) c.eye = P.eye.days * Math.min(R.eye.cap, R.eye.eye * P.eye.eyes);
  // (a mode's run of 1 km or two eyes counts for the pass too: left out, it is small)
  const tier = passTier(R, total);
  c.pass = 0; boxes.pass = 0; let passItems = 0;
  for (let t = 1; t <= tier; t++) { const r = R.passFree(t); c.pass += r.credits || 0; boxes.pass += r.boxes || 0; passItems += r.item || 0; }
  const xp = total * 10 + P.pbs * 25 + days.length * 20 + P.big * 100 + (P.esc ? P.esc.days * P.esc.km * 10 : 0), lv = level(xp);
  c.road = 0; boxes.road = 0; let roadItems = 0;
  for (let l = 2; l <= lv; l++) { const r = road(l); c.road += r.credits || 0; boxes.road += r.boxes || 0; roadItems += r.item || 0; }
  boxes.runs = Math.floor(total / ODDS.freeEvery);
  if (R.dayBox) boxes.daily = R.dayBox * days.length;       // the day's first counted run
  if (P.pot) c.pot = Math.min(R.pots.ceiling, R.pots.sectionBase + R.pots.sectionRun * school(R).section);
  const credits = Object.values(c).reduce((a, b) => a + b, 0), free = Object.values(boxes).reduce((a, b) => a + b, 0);
  return { total, days: days.length, c, credits, boxes, free, tier, passItems, lv, roadItems, xp };
}
// counted runs the whole school puts into one section's pot (each player's runs feed the pots at most perPlayerDay times a day)
function school(R) {
  let all = 0;
  for (const k in PLAYERS) { const P = PLAYERS[k], d = Array.isArray(P.days) ? P.days.length : P.days; all += P.n * d * Math.min(P.runs, R.pots.perPlayerDay); }
  return { all, section: all / 4 };
}
function buys(R, credits) {
  const s = R.shop, out = [];
  out.push(Math.floor(credits / ODDS.price) + ' boxes');
  for (const k of ['title', 'boost', 'cel', 'decal', 'anim', 'finish', 'car']) out.push(Math.floor(credits / s[k]) + ' ' + k);
  out.push('Pass+ ' + (credits >= R.passPrice ? 'yes' : 'no (' + Math.round(100 * credits / R.passPrice) + '%)'));
  return out.join(', ');
}
function report(R, full) {
  const b = box(true), b0 = box(false);
  console.log('\n=== ' + R.name.toUpperCase() + ' ===');
  console.log('a box sold whole: ' + b0.sellValue.toFixed(1) + ' credits (' + b.sellValue.toFixed(1) + ' with every hue owned) for ' + ODDS.price + '; it rolls ' + b.rolled.toFixed(3) + ' boxes on average');
  console.log('the free pass, every tier: ' + passRuns(R, 50) + ' counted runs; tier 10 at ' + passRuns(R, 10) + ', tier 30 at ' + passRuns(R, 30));
  const sc = school(R);
  console.log('pots at the close (this mix of players): each section about ' + Math.round(Math.min(R.pots.ceiling, R.pots.sectionBase + R.pots.sectionRun * sc.section)) +
    ', the season ' + Math.round(Math.min(R.pots.ceiling, R.pots.seasonBase + R.pots.seasonRun * sc.all)));
  for (const k in PLAYERS) {
    const P = PLAYERS[k], s = season(R, P), it = perBox(s.free);
    console.log('\n' + k + ' (' + P.note + '): ' + s.total + ' counted runs');
    console.log('  credits ' + Math.round(s.credits) + '  = ' + Object.entries(s.c).filter(([, v]) => v).map(([n, v]) => n + ' ' + Math.round(v)).join(' + '));
    console.log('  free boxes ' + s.free + ' (' + Object.entries(s.boxes).filter(([, v]) => v).map(([n, v]) => n + ' ' + v).join(', ') + '); free pass tier ' + s.tier + '/50 (' + s.passItems + ' items); driver level ' + s.lv + ' (' + s.roadItems + ' items)');
    console.log('  from the free boxes, on average: ' + KINDS.map((q) => it[q].toFixed(2) + ' ' + q).join(', ') + ', ' + it.hues.toFixed(1) + ' hues, ' + Math.round(it.credits) + ' credits');
    const all = s.credits + it.credits;
    console.log('  with ' + Math.round(all) + ' credits it could buy any ONE of: ' + buys(R, all));
    console.log('  selling every drop too: ' + Math.round(s.credits + s.free * b0.sellValue) + ' credits');
    if (full) {
      // owned at the end if every credit goes on boxes (the casual player's real sink)
      const nb = s.free + Math.floor(all / ODDS.price), o = perBox(nb);
      console.log('  every credit on boxes: ' + nb + ' boxes, about ' + KINDS.reduce((a, q) => a + o[q], 0).toFixed(1) + ' items (' + (o.car).toFixed(2) + ' cars) and ' + o.hues.toFixed(0) + ' hues');
    }
  }
}
// --- can credits be made from credits? Every way to turn credits into an item and back.
function loops(R) {
  const bad = [];
  if (box(true).sellValue >= ODDS.price) bad.push('a box sells for more than it costs');
  for (const k in R.shop) if (SELL[k] >= R.shop[k]) bad.push('the shop sells a ' + k + ' for no more than the game pays for it');
  if (R.special && R.special[0] <= Math.max(...Object.values(SELL))) bad.push('a shop special costs no more than an item sells for');
  // Pass+ bought and every reward sold: 40 tiers of boxes and 10 items
  let plus = 0; for (let t = 1; t <= 50; t++) { const r = R.passPlus(t); plus += (r.boxes || 0) * box(true).sellValue + (r.item ? SELL.finish : 0); }
  if (plus >= R.passPrice) bad.push('Pass+ sold whole (' + Math.round(plus) + ') beats its price');
  // a tier skipped with credits and its two rewards sold (the dearest a tier holds: 3 boxes, or a finish, plus the free track's)
  const tierBest = 3 * box(true).sellValue + SELL.finish + 250;
  if (tierBest >= R.tierPrice) bad.push('a skipped tier sells for more than the skip');
  console.log('\n' + R.name + ': Pass+ with every reward sold gives back ' + Math.round(plus) + ' of ' + R.passPrice + '; the best tier sells for ' + Math.round(tierBest) + ' against ' + R.tierPrice + ' to skip it');
  console.log(bad.length ? 'LOOPS: ' + bad.join('; ') : 'no way to make credits from credits');
  return bad.length;
}
const which = process.argv[2];
let bad = 0;
for (const R of [BEFORE, AFTER]) if (!which || which === R.name) { report(R, !!which); bad += loops(R); }
process.exit(bad ? 1 : 0);
