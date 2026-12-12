// The game's own handling of season maps served by the database, under
// Node: SeasonData (is a row sound?) and SeasonMaps (taking the server's
// answer), lifted out of index.html and run against a stand-in for the
// server, the clock and the rest of the game. No real map is needed: the
// rows here are made-up roads.
//   node tools/sim/season_client_test.js
// What it checks:
//   * the path stays OFF, and LEVELS exactly as the file has them, when the
//     server has no such function, can't be reached, answers for another
//     season, with no maps, or with the wrong number of them;
//   * 4 open + 12 closed: the open ones are built and playable, a closed one
//     can't be built, has no data and says when it opens; COURSE_IDS holds
//     the open ones only;
//   * the game asks again just after the next opening time BY THE SERVER'S
//     CLOCK (this computer's is set five minutes wrong here), not during a
//     run, and maps already open are not built again;
//   * a row wrong in any of thirty ways is a place that can't be played, and
//     nothing throws.
const fs = require('fs');
const path = require('path');
const h = require('./harness.js');
const m = h.load();
const SRC = process.env.SRC || path.join(__dirname, '..', '..', 'index.html');
const src = fs.readFileSync(SRC, 'utf8').replace(/\r\n/g, '\n');
const a = src.indexOf('const SeasonMaps = {'), b = src.indexOf("document.addEventListener('visibilitychange', () => {\n  // a tab left in the background");
if (a < 0 || b < 0) throw new Error('SeasonMaps not found in ' + SRC);
const code = src.slice(a, b);

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL: ' + msg); } };

// sixteen made-up roads, four a section
const road = (k) => [['S', 40 + k], ['T', 40, k % 2 ? 60 : -60, 6], ['S', 30], ['B', 20], ['T', 50, k % 2 ? -45 : 45, 4], ['S', 40]];
const ROWS = Array.from({ length: 16 }, (_, k) => ({ id: 's9c' + (k + 1), section: k >> 2, pos: k & 3, name: 'Test Road ' + (k + 1),
  data: { w: 12, steps: road(k), look: k % 4, blurb: 'A made-up road, number ' + (k + 1) + '.' } }));

/** a game with these LEVELS, a server that answers with `server.answer()`, and timers that run when told to */
function world(levels, season, store) {
  const timers = [];
  const kept = store || {};
  const storage = { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { if (storage.full) throw new Error('full'); kept[k] = String(v); }, full: false };
  const W = {
    LEVELS: levels, COURSE_IDS: levels.filter((l) => !l.closed).map((l) => l.id), toasts: [], built: 0, loads: [], asks: 0,
    server: { mode: 'ok', off: 300000, opens: [null, null, null, null], rows: ROWS, season, hold: -1, whole: false },
    Game: { data: [], playable: [], state: 'menu', levelIndex: 0, course: {}, selView: 'list', courseDetailIndex: -1,
      loadLevel(i) { W.loads.push(i); this.levelIndex = i; return true; }, menuNext() {}, onBoardsChanged() {} },
    Cloud: { on: true, user: { uid: 'u1' }, boardsReload: null,
      async rpc(name) {
        if (name !== 'season_maps') return {};
        W.asks++;
        if (W.server.mode === 'missing') throw Object.assign(new Error('Could not find the function public.season_maps(p_season) in the schema cache'), { code: 'PGRST202' });
        if (W.server.mode === 'down') throw Object.assign(new Error('Failed to fetch'), { code: 'db/unavailable' });
        return JSON.parse(JSON.stringify(W.server.answer()));
      } },
    Medals: { at: 0, load() {}, missing(e) { return /PGRST202|42883|could not find the function|does not exist/i.test(String((e && e.code) || '') + ' ' + String((e && e.message) || '')); } },
    MiniMap: { cache: new Map() },
    UI: { toast(t) { W.toasts.push(t); } },
    setTimeout(fn, ms) { const t = { fn, ms, id: timers.length + 1, live: true }; timers.push(t); return t.id; },
    clearTimeout(id) { const t = timers.find((x) => x.id === id); if (t) t.live = false; },
    timer() { return timers.filter((t) => t.live).pop() || null; },
    async fire() { const t = W.timer(); if (!t) return false; t.live = false; t.fn(); await W.settle(); return true; }
  };
  W.now = () => Date.now() + W.server.off;
  W.server.answer = () => {
    const now = W.now(), S = W.server;
    return { season: S.season, now, preview: false, maps: S.rows.map((r) => {
      // (hold: a section the server still calls closed though its time has come; whole: every row handed over as it is)
      const o = S.opens[r.section], open = S.whole || (o !== null && o !== undefined && o <= now && r.section !== S.hold);
      return Object.assign({ id: r.id, section: r.section, pos: r.pos, opens_at: o === undefined ? null : o, open }, open ? { name: r.name, data: r.data } : {});
    }) };
  };
  const validate = (d) => { W.built++; return m.validateCourse(d); };
  levels.forEach((lv, i) => { let d = null; if (!lv.closed) { try { d = m.validateCourse(lv.build()); } catch (e) { d = null; } } W.Game.data[i] = d; W.Game.playable[i] = !!d; });
  const quiet = { warn() {}, log() {}, error() {} };
  W.SM = new Function('SEASON', 'LEVELS', 'COURSE_IDS', 'Game', 'Cloud', 'Medals', 'MiniMap', 'UI', 'SECTIONS', 'S4', 'SeasonData', 'validateCourse', 'LOBBY_I', 'setTimeout', 'clearTimeout', 'localStorage', 'console', 'Royale',
    code + '\nreturn SeasonMaps;')(season, W.LEVELS, W.COURSE_IDS, W.Game, W.Cloud, W.Medals, W.MiniMap, W.UI, m.SECTIONS, m.S4, m.SeasonData, validate, 999, W.setTimeout, W.clearTimeout, storage, quiet, W.Royale = { sw: undefined, take(v) { this.sw = v; } });
  W.SM.bare = levels.every((l) => l.closed);
  W.storage = storage; W.kept = kept;
  W.settle = async () => { for (let k = 0; k < 6; k++) await new Promise((r) => setImmediate(r)); };
  W.snap = () => JSON.stringify([W.LEVELS.map((l) => [l.id, l.name, !!l.closed]), W.COURSE_IDS, W.Game.playable.slice(0, 16)]);
  return W;
}
const ownLevels = () => ROWS.map((r) => m.SeasonData.level(r)).map((lv, k) => Object.assign(lv, { id: 's8c' + (k + 1), name: 'Own ' + (k + 1) }));

(async () => {
  // ------------------------------------------------ SeasonData: sound rows and wrong ones
  ok(ROWS.every((r) => m.SeasonData.check(r) === ''), 'the sixteen test rows are sound');
  const wrong = (name, change) => { const r = JSON.parse(JSON.stringify(ROWS[0])); change(r); return [name, r]; };
  const WRONG = [
    wrong('no data', (r) => { delete r.data; }), wrong('data a text', (r) => { r.data = 'x'; }), wrong('data a list', (r) => { r.data = [1]; }),
    wrong('an id that is no map id', (r) => { r.id = '"><img src=x onerror=alert(1)>'; }), wrong('a daily\'s id', (r) => { r.id = 'd20270104'; }),
    wrong('section 7', (r) => { r.section = 7; }), wrong('section "0"', (r) => { r.section = '0'; }),
    wrong('no name', (r) => { r.name = ''; }), wrong('a name of 61 characters', (r) => { r.name = 'x'.repeat(61); }), wrong('a name that is a number', (r) => { r.name = 5; }),
    wrong('width 2', (r) => { r.data.w = 2; }), wrong('width 9999', (r) => { r.data.w = 9999; }), wrong('width "12"', (r) => { r.data.w = '12'; }),
    wrong('no steps', (r) => { r.data.steps = []; }), wrong('201 steps', (r) => { r.data.steps = new Array(201).fill(['S', 10]); }),
    wrong('an unknown piece', (r) => { r.data.steps[1] = ['ZZ', 10]; }), wrong('a piece with no size', (r) => { r.data.steps[1] = ['S']; }),
    wrong('a piece sized by a word', (r) => { r.data.steps[1] = ['S', 'long']; }), wrong('a piece sized Infinity', (r) => { r.data.steps[1] = ['S', 1e999]; }),
    wrong('a piece holding a list', (r) => { r.data.steps[1] = ['S', [10]]; }), wrong('a piece of nine parts', (r) => { r.data.steps[1] = ['T', 1, 2, 3, 4, 5, 6, 7, 8]; }),
    wrong('a surface name with markup', (r) => { r.data.steps[1] = ['surf', '<b>']; }), wrong('a step that is a text', (r) => { r.data.steps[1] = 'S'; }),
    wrong('options a list', (r) => { r.data.o = [1]; }), wrong('options with a constructor key', (r) => { r.data.o = { constructor: { prototype: { x: 1 } } }; }),
    wrong('options ten deep', (r) => { let o = {}; r.data.o = o; for (let k = 0; k < 10; k++) { o.a = {}; o = o.a; } }),
    wrong('a look that is no look', (r) => { r.data.look = 1.5; }), wrong('look -1', (r) => { r.data.look = -1; }),
    wrong('a blurb of 401 characters', (r) => { r.data.blurb = 'x'.repeat(401); }), wrong('decor a text', (r) => { r.data.decor = 'x'; }),
    wrong('data over the table\'s size', (r) => { r.data.decor = { set: new Array(500).fill('x'.repeat(390)) }; })
  ];
  for (const [name, r] of WRONG) ok(m.SeasonData.check(r) !== '', 'a row with ' + name + ' is refused (' + m.SeasonData.check(r) + ')');
  ok(m.SeasonData.check(null) !== '' && m.SeasonData.check(5) !== '' && m.SeasonData.check(undefined) !== '', 'and so is no row at all');
  const lvA = m.SeasonData.level(ROWS[0]);
  const dA = m.validateCourse(lvA.build());
  ok(dA.valid && lvA.id === 's9c1' && lvA.section === 0 && lvA.name === 'Test Road 1' && lvA.look === 0 && lvA.blurb === ROWS[0].data.blurb && typeof lvA.build === 'function', 'a sound row becomes a level entry that builds');
  const copy = JSON.stringify(ROWS[0]); lvA.build();
  ok(JSON.stringify(ROWS[0]) === copy, 'building it leaves the row as it was');
  const slot = m.SeasonData.slot('s9c5', 1, 123, false);
  let threw = false; try { slot.build(); } catch (e) { threw = true; }
  ok(slot.closed === true && slot.opens === 123 && threw && m.SeasonData.slots('s6c').length === 16 && m.SeasonData.slots('s6c').every((l, k) => l.closed && l.id === 's6c' + (k + 1) && l.section === k >> 2), 'a closed place can\'t be built; slots() is sixteen of them');

  // ------------------------------------------------ today's file: its own maps, the server path off
  let W = world(ownLevels(), 9);
  const base = W.snap();
  W.Cloud.user = null; ok(await W.SM.load(true) === false && W.asks === 0, 'nobody signed in: the server isn\'t asked');
  W.Cloud.user = { uid: 'u1' };
  W.server.mode = 'missing'; ok(await W.SM.load(true) === false && W.snap() === base && !W.timer(), 'an older server (no such function): the file\'s own maps, nothing scheduled');
  const asked = W.asks; await W.SM.load(true); await W.SM.load();
  ok(W.asks === asked, 'and it isn\'t asked again for a while');
  W.SM.offAt = 0;
  W.server.mode = 'down'; ok(await W.SM.load(true) === false && W.snap() === base && W.timer() && W.timer().ms === 30000, 'no connection: the file\'s own maps, another try in half a minute');
  await W.SM.load(true); ok(W.timer().ms === 60000, 'then in a minute (twice as long each time)');
  W.server.mode = 'ok'; W.server.rows = [];
  ok(await W.SM.load(true) === false && W.snap() === base && W.SM.on === false, 'the server has no maps for this season: the file\'s own');
  W.server.rows = ROWS; W.server.season = 8; W.server.opens = [1, 1, 1, 1];
  ok(await W.SM.load(true) === false && W.snap() === base, 'the server is on another season: the file\'s own');
  W.server.season = 9; W.server.rows = ROWS.slice(0, 15);
  ok(await W.SM.load(true) === false && W.snap() === base, 'fifteen maps for sixteen places: the file\'s own');
  W.server.rows = ROWS;
  ok(await W.SM.load(true) === true && W.SM.on && W.COURSE_IDS.join() === ROWS.map((r) => r.id).join() && W.LEVELS[0].name === 'Test Road 1', 'this season, sixteen maps: they are the season\'s maps');
  W.server.rows = [];
  ok(await W.SM.load(true) === false && W.snap() === base, 'and when the server takes them away again the file\'s own are back, as they were');

  // ------------------------------------------------ the released form: no map in the file
  W = world(m.SeasonData.slots('s9c'), 9);
  ok(W.SM.bare && W.COURSE_IDS.length === 0 && W.Game.playable.every((p) => !p), 'a file with sixteen empty places has nothing to play before the server answers');
  const day = 86400000, hour = 3600000;
  W.server.opens = [W.now() - hour, W.now() + hour, W.now() + 2 * day, null];
  ok(await W.SM.load(true) === true, 'the server\'s maps are taken');
  ok(W.COURSE_IDS.join() === 's9c1,s9c2,s9c3,s9c4' && W.Game.playable.slice(0, 16).map(Number).join('') === '1111000000000000', 'four open: COURSE_IDS and playable say so');
  ok(W.LEVELS.length === 16 && W.LEVELS.slice(0, 4).every((l) => !l.closed && l.served) && W.LEVELS.slice(4).every((l) => l.closed && !l.bad && l.name === 'Not open yet' && l.blurb === ''), 'sixteen entries: four maps and twelve closed places');
  let builds = 0; for (const l of W.LEVELS.slice(4)) { try { l.build(); builds++; } catch (e) { /* as it should */ } }
  ok(builds === 0 && W.Game.data.slice(4, 16).every((d) => d === null), 'a closed place can\'t be built and has no data');
  ok(!/Test Road ([5-9]|1[0-6])\b|made-up road, number ([5-9]|1[0-6])\b/.test(JSON.stringify(W.LEVELS) + JSON.stringify(W.SM.sig)), 'and the game holds nothing of a closed map');
  ok(/^Opens (today|Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) \d{1,2}:\d\d( pm)?$/.test(W.SM.label(W.LEVELS[4])) && W.SM.label(W.LEVELS[12]) === 'Opens soon', 'its card says when it opens: "' + W.SM.label(W.LEVELS[4]) + '", or "Opens soon" with no date');
  ok(Math.abs(W.SM.skew - 300000) < 2000, 'the server\'s clock is taken from the answer (this computer is five minutes behind it)');
  ok(W.loads.join() === '0', 'the first open map goes behind the menu');
  let t = W.timer();
  ok(t && t.ms > hour - 1000 && t.ms < hour + 3000, 'the next ask is set for just after the next opening time by the server\'s clock, not this computer\'s (' + Math.round((t.ms - hour)) + ' ms after)');
  // nothing changed: nothing rebuilt
  let built = W.built; const first = W.LEVELS[0];
  await W.SM.load(true);
  ok(W.built === built && W.LEVELS[0] === first && W.toasts.length === 0, 'the same answer again builds nothing and says nothing');
  // Section B's time comes, in the middle of a run
  W.server.opens[1] = W.now() - 10;
  W.Game.state = 'play'; let n = W.asks;
  await W.fire();
  ok(W.asks === n && W.COURSE_IDS.length === 4 && W.timer() && W.timer().ms === 4000, 'at the opening time, in the middle of a run: not asked, tried again in 4 s');
  W.Game.state = 'result'; built = W.built;
  await W.fire();
  ok(W.asks === n + 1 && W.COURSE_IDS.length === 8 && W.Game.playable.slice(0, 16).map(Number).join('') === '1111111100000000', 'once the run is over: asked, and Section B is open without a reload');
  ok(W.built - built === 4 && W.LEVELS[0] === first, 'only the four new maps were built');
  ok(W.toasts.length === 1 && /Section B is open: 4 new maps/.test(W.toasts[0]), 'and the player is told: ' + W.toasts[0]);
  // the clocks a moment apart: due here, not yet there
  W.Game.state = 'menu';
  W.server.opens[2] = W.now() + 50; await W.SM.load(true);
  ok(W.timer().ms > 500 && W.timer().ms < 2600, 'an opening 50 ms away: asked half a second to two and a half seconds after it');
  W.server.hold = 2;                                    // (the server keeps saying "closed")
  await new Promise((r) => setTimeout(r, 90));
  n = W.asks; await W.fire(); await W.fire(); await W.fire();
  ok(W.asks === n + 3 && W.COURSE_IDS.length === 8 && W.timer().ms === 2000, 'due here but the server says not yet: asked again every 2 s (' + (W.asks - n) + ' asks, ' + W.COURSE_IDS.length + ' open, next in ' + W.timer().ms + ')');
  await W.fire(); await W.fire(); await W.fire();
  ok(W.timer().ms === 30000, 'and after a few of those, every half minute');
  W.server.hold = -1; await W.fire();
  ok(W.COURSE_IDS.length === 12, 'until the server agrees');

  // ------------------------------------------------ rows that come wrong
  W = world(m.SeasonData.slots('s9c'), 9);
  W.server.opens = [1, 1, 1, 1];
  const bad = JSON.parse(JSON.stringify(ROWS));
  WRONG.slice(0, 15).forEach(([, r], k) => { bad[k] = Object.assign({}, r, { section: [0, 1, 2, 3].includes(r.section) ? k >> 2 : r.section, pos: k & 3 }); if (m.SeasonData.ID.test(String(r.id))) bad[k].id = 's9c' + (k + 1); });
  W.server.rows = bad; W.server.whole = true;
  let crashed = '';
  try { await W.SM.load(true); } catch (e) { crashed = e.message; }
  ok(!crashed && W.SM.on, 'fifteen wrong rows and one good one: nothing throws' + crashed);
  ok(W.COURSE_IDS.join() === 's9c16' && W.Game.playable.slice(0, 16).map(Number).join('') === '0000000000000001', 'only the good one can be played');
  ok(W.LEVELS.slice(0, 15).every((l) => l.closed && l.bad && W.SM.label(l) === 'Unavailable') && W.LEVELS.every((l) => /^(s9c\d+|x\d+)$/.test(l.id)), 'the others are "Unavailable" places, under ids that are safe to show: ' + W.LEVELS.map((l) => l.id + (l.bad ? '!' : '') + (l.closed ? '' : '+')).join(' '));
  ok(new Set(W.LEVELS.map((l) => l.id)).size === 16, 'and no two places share an id');
  // a sound row whose road can't be built (a turn too tight for its width) is a place too
  W = world(m.SeasonData.slots('s9c'), 9);
  W.server.opens = [1, 1, 1, 1];
  const odd = JSON.parse(JSON.stringify(ROWS)); odd[2].data.steps = [['gap', 5, 5]]; odd[3].data.steps = [['bland', 0, 0]];
  W.server.rows = odd; crashed = '';
  try { await W.SM.load(true); } catch (e) { crashed = e.message; }
  ok(!crashed && W.LEVELS.filter((l) => !l.closed).every((l, k) => W.Game.data[W.LEVELS.indexOf(l)] && W.Game.data[W.LEVELS.indexOf(l)].valid), 'a row that passes the check but builds no road: no error, and every map left open is a real one (' + W.COURSE_IDS.length + ' of 16 open)' + crashed);

  // ------------------------------------------------ the kept answer (a server that does not answer: 2026-12-11)
  const shelf = {};
  W = world(m.SeasonData.slots('s9c'), 9, shelf);
  W.server.opens = [1, 1, null, null];
  ok(await W.SM.load(true) === true && W.COURSE_IDS.length === 8, 'kept: the server answers, eight maps open');
  const keptRaw = shelf['aipolytrack.seasonMaps'];
  ok(typeof keptRaw === 'string' && JSON.parse(keptRaw).season === 9 && JSON.parse(keptRaw).maps.length === 16, 'kept: the answer is put away in this browser');
  ok(JSON.parse(keptRaw).maps.filter((r) => r.data).length === 8 && !/Test Road (9|1[0-6])\b/.test(keptRaw), 'kept: a closed section has no road and no name in it');
  const live = W.snap();
  // the page is opened again while the server does not answer
  W = world(m.SeasonData.slots('s9c'), 9, shelf);
  W.server.mode = 'down';
  ok(await W.SM.load(true) === true && W.snap() === live && W.COURSE_IDS.length === 8, 'kept: no answer on a fresh page: the maps as they last were');
  ok(W.SM.failed && W.timer() && W.timer().ms === 30000, 'kept: and the server is still asked again in half a minute');
  ok(shelf['aipolytrack.seasonMaps'] === keptRaw, 'kept: using the kept answer does not write it again');
  // the server comes back with a third section open: its answer replaces the kept one
  W.server.mode = 'ok'; W.server.opens = [1, 1, 1, null];
  await W.fire();
  ok(W.COURSE_IDS.length === 12 && !W.SM.failed && JSON.parse(shelf['aipolytrack.seasonMaps']).maps.filter((r) => r.data).length === 12, 'kept: the server\'s next answer takes over, and is the one kept');
  // the boot path: nothing arrived in time, so the kept maps are shown, then the answer lands
  W = world(m.SeasonData.slots('s9c'), 9, shelf);
  ok(W.SM.fromKept() === true && W.COURSE_IDS.length === 12 && W.SM.on, 'kept: asked for directly (the menu came up before the server answered)');
  W.server.opens = [1, 1, 1, 1];
  ok(await W.SM.load(true) === true && W.COURSE_IDS.length === 16, 'kept: then the real answer');
  ok(W.SM.fromKept() === false, 'kept: never used once the server\'s maps are in');
  // what must not be used
  const use = (change) => { const sh = {}; const k = JSON.parse(shelf['aipolytrack.seasonMaps']); change(k); sh['aipolytrack.seasonMaps'] = typeof k === 'string' ? k : JSON.stringify(k); const w = world(m.SeasonData.slots('s9c'), 9, sh); let r = 'threw'; try { r = w.SM.fromKept(); } catch (e) { r = 'threw'; } return [r, w]; };
  ok(use((k) => { k.season = 8; })[0] === false, 'kept: another season\'s maps are not used');
  ok(use((k) => { k.at = Date.now() - 4 * 86400000; })[0] === false, 'kept: nor an answer four days old');
  ok(use((k) => { delete k.at; })[0] === false && use((k) => { k.maps = 'x'; })[0] === false, 'kept: nor one with no date or no list');
  ok(use((k) => { k.maps = k.maps.slice(0, 5); })[0] === false, 'kept: nor one with the wrong number of maps');
  let odd2 = use((k) => { k.maps[0].data = { w: 12, steps: [['ZZ', 1]] }; k.maps[1] = null; k.maps[2].id = '<img>'; });
  ok(odd2[0] === true && !odd2[1].Game.playable[0] && !odd2[1].Game.playable[1] && !odd2[1].Game.playable[2] && odd2[1].Game.playable[3], 'kept: a spoiled row is a place that cannot be played, the rest are fine');
  { const sh = { 'aipolytrack.seasonMaps': '{not json' }; const w = world(m.SeasonData.slots('s9c'), 9, sh); let r = 'threw'; try { r = w.SM.fromKept(); } catch (e) { r = 'threw'; } ok(r === false, 'kept: text that is not an answer is ignored'); }
  // a page with its own maps never uses it, and a full storage harms nothing
  W = world(ownLevels(), 9, shelf);
  ok(W.SM.fromKept() === false, 'kept: a file with its own maps does not use it');
  W = world(m.SeasonData.slots('s9c'), 9, {});
  W.storage.full = true; W.server.opens = [1, null, null, null];
  ok(await W.SM.load(true) === true && W.COURSE_IDS.length === 4, 'kept: storage that refuses to write changes nothing');
  // the kept clock is never used: opening times go by the server's own answer
  W = world(m.SeasonData.slots('s9c'), 9, shelf);
  W.SM.fromKept();
  ok(W.SM.skew === 0, 'kept: the kept answer does not set the clock');

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
