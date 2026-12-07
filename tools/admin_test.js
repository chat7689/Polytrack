// A test copy of the admin page that talks to nothing: the Supabase client is
// replaced by a stand-in that answers every request with made-up data, an
// admin session is already "signed in" (no password, no request leaves the
// page), and window.AT holds the checks.
//
//   node tools/admin_test.js                 writes _t_admin.html next to admin.html
//   node tools/admin_test.js old.html out    the same stand-in around another copy of the page
//                                            (an older admin.html, to compare what its buttons send)
//   node tools/serve.js . 8949               then open http://localhost:8949/_t_admin.html
//   in the page:  await AT.all()             every check; an object of {name: true | 'what went wrong'}
//                 await AT.actions()         presses the page's buttons; answers what they sent
//
// Delete _t_admin*.html before committing. Nothing here signs in anywhere.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const src = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'admin.html');
const out = process.argv[3] ? path.resolve(process.argv[3]) : path.join(root, '_t_admin.html');
let s = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n');

function stub() {
  /* eslint-disable */
  const EVIL = ['<img src=x onerror="window.__xss=(window.__xss||0)+1">', '"><svg onload="window.__xss=1"><b class="xssb">x</b>',
    '<script>window.__xss=1<\/script>', "'><b class=xssb onmouseover=window.__xss=1>y</b>", '</td><td class="xssb">z', '&lt;b class=xssb&gt;'];
  let evilN = 0;
  const STUB = window.STUB = { mode: 'data', calls: [], fail: {}, evilCount: 0 };
  // ?nomaps: a season whose maps are not in the database (Season 4); ?oldschema: a database from before season_maps() and the figures
  if (/nomaps/.test(location.search)) STUB.noSeasonMaps = true;
  if (/oldschema/.test(location.search)) ['season_maps', 'admin_activity', 'admin_stats'].forEach((f) => { STUB.fail[f] = 'Could not find the function public.' + f + ' in the schema cache (PGRST202)'; });
  /** a string as the server would send it; in 'evil' mode, markup instead */
  const S = (v) => { if (STUB.mode !== 'evil') return v; STUB.evilCount++; return EVIL[evilN++ % EVIL.length] + v; };
  const now = () => Date.now();
  const day = (back) => { const d = new Date(now() - back * 86400000); return d.toISOString().slice(0, 10); };
  const uid = (i) => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
  const NAMES = ['Ada', 'Ben', 'Cal', 'Dee', 'Eli', 'Fay'];
  const rnd = (i, m) => (i * 7919 + 13) % m;
  function activity() {
    const z = STUB.mode === 'empty';
    const w = (p, r) => ({ players: z ? 0 : p, runs: z ? 0 : r, day_ago: { players: z ? 0 : p - 1, runs: z ? 0 : r - 3 }, maps: { players: z ? 0 : p - 1, runs: z ? 0 : r - 2 },
      week_ago: { players: z ? 0 : Math.max(1, p - 3), runs: z ? 0 : r } });
    return { m5: w(3, 9), m15: w(7, 31), h1: w(19, 140), h3: w(41, 520), h24: w(88, 2140),
      d7: { players: z ? 0 : 212, runs: z ? 0 : 9120, before: { players: z ? 0 : 180, runs: z ? 0 : 8000 } },
      d30: { players: z ? 0 : 301, runs: z ? 0 : 30100, before: { players: 0, runs: 0 } },
      at: now(), tz: 'America/Los_Angeles', today: day(0), first_day: z ? null : day(13), history_days: z ? 0 : 14, open_now: true, hours_on: true,
      today_span: { players: z ? 0 : 60, runs: z ? 0 : 1500 }, yesterday_span: { players: z ? 0 : 50, runs: z ? 0 : 1200 },
      today_maps: { players: z ? 0 : 58, runs: z ? 0 : 1400 }, week_ago_span: { players: z ? 0 : 61, runs: z ? 0 : 1600 },
      accounts: z ? 0 : 412, new_today: z ? 0 : 6, new_yesterday: z ? 0 : 4, new_7d: z ? 0 : 23, new_7d_before: z ? 0 : 30, returning_7d: z ? 0 : 170 };
  }
  function stats(range) {
    const z = STUB.mode === 'empty', nd = range === 'season' ? 60 : Number(range) || 14;
    const days = [];
    for (let i = nd - 1; i >= 0; i--) {
      const d = day(i), dow = new Date(d + 'T00:00:00Z').getUTCDay(), on = !z && dow > 0 && dow < 6;
      const k = { season: on ? 300 + rnd(i, 200) : 0, daily: on ? 40 + rnd(i, 30) : 0, pot: on ? 10 + rnd(i, 9) : 0, track: on ? 20 + rnd(i, 25) : 0, escape: on ? 15 + rnd(i, 12) : 0, eye: on ? rnd(i, 6) : 0 };
      const runs = k.season + k.daily + k.pot + k.track + k.escape + k.eye;
      days.push(Object.assign({ d, dow: dow || 7, runs, fin: Math.round(runs * 0.6), part: Math.round(runs * 0.1), players: on ? 60 + rnd(i, 40) : 0, new: on ? rnd(i, 5) : 0, signups: on ? rnd(i, 7) : 0, src: on ? (i > 13 ? 'log' : 'runs') : null }, k));
    }
    const weeks = {};
    days.forEach((d) => { const dt = new Date(d.d + 'T00:00:00Z'); dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7)); const w = dt.toISOString().slice(0, 10);
      const o = weeks[w] || (weeks[w] = { w, season: 0, daily: 0, pot: 0, track: 0, escape: 0, eye: 0, runs: 0, fin: 0, part: 0, players: 0 });
      ['season', 'daily', 'pot', 'track', 'escape', 'eye', 'runs', 'fin', 'part'].forEach((key) => { o[key] += d[key]; }); o.players = Math.max(o.players, d.players + 20); });
    const hours24 = [];
    for (let i = 23; i >= 0; i--) {
      const t = Math.floor(now() / 3600000) * 3600000 - i * 3600000, hour = (new Date(t).getUTCHours() + 16) % 24, on = !z && hour >= 8 && hour <= 15;
      const k = { season: on ? 60 + rnd(i, 50) : 0, daily: on ? 8 : 0, pot: on ? 3 : 0, track: on ? 5 : 0, escape: on ? 4 : 0, eye: 0 };
      hours24.push(Object.assign({ t, hour, d: day(i > hour ? 1 : 0), open: hour >= 8 && hour <= 15, runs: k.season + k.daily + k.pot + k.track + k.escape, fin: 40, part: 5, players: on ? 20 + rnd(i, 15) : 0 }, k));
    }
    const hod = Array.from({ length: 24 }, (_, hh) => ({ hour: hh, runs7: !z && hh >= 8 && hh <= 15 ? 55.5 + hh : 0, players7: 0, runs14: !z && hh >= 8 && hh <= 15 ? 44.2 + hh : 0, players14: 0, days7: z ? 0 : 5, days14: z ? 0 : 10 }));
    const maps = z ? [] : Array.from({ length: 16 }, (_, i) => ({ id: 's9z' + (i + 1), name: S('Map ' + (i + 1)), section: Math.floor(i / 4), pos: i % 4, opens_at: now() - 86400000, open: i < 12,
      starts: 400 - i * 11, finishes: 240 - i * 9, partials: 30, players: 80 - i, median_ms: 21000 + i * 500, best_ms: 18000 + i * 400, board: 70 - i, medals: [50 - i, 30, 12, 2] }));
    return { at: now(), tz: 'America/Los_Angeles', range, from: day(nd - 1), to: day(0), season: 5, first_day: z ? null : day(Math.min(nd - 1, 40)),
      players: z ? 0 : 240, days, weeks: Object.values(weeks).filter((w) => !z), hours24, hod, maps,
      sittings: z ? { sittings: 0, players: 0, runs_avg: null, runs_median: null, mins_avg: null, mins_median: null, hist: [] }
        : { sittings: 1840, players: 201, runs_avg: 11.3, runs_median: 7, mins_avg: 9.4, mins_median: 6.1, hist: [] },
      retention: z ? [] : [0, 1, 2, 8].map((b) => ({ d: day(b), signups: 5 + b, d0: 4, d1: b ? 3 : 0, d7: b > 7 ? 2 : 0, wk: 3, d1_known: b >= 1, d7_known: b >= 7 })),
      economy: { credit_days: z ? [] : days.slice(-7).map((d) => ({ d: d.d, made: 9000 + d.runs, spent: 4000 + d.fin })),
        credit_kinds: z ? [] : [{ kind: S('run'), n: 9000, made: 9000, spent: 0 }, { kind: S('box'), n: 300, made: 0, spent: 30000 }, { kind: S('first_finish'), n: 90, made: 9000, spent: 0 }],
        in_pockets: z ? 0 : 4812345, box_days: z ? [] : days.slice(-7).map((d) => ({ d: d.d, opens: 30, boxes: 44, free: 9 })),
        auctions: { open: z ? 0 : 4, sold: z ? 0 : 11, unsold: 2, cancelled: 1, listed: z ? 0 : 18, volume: z ? 0 : 52000, fees: 2600 },
        pass: { season: 'P4', players: z ? 0 : 150, plus: z ? 0 : 12, free_tiers: 900, plus_tiers: 80 }, pots_on: true,
        pots: z ? [] : [0, 1, 2, 3, 4].map((k) => ({ pot: k, open: k !== 3, amount: 1000 + k * 700, added: k * 700, holder: k === 3 ? null : S(NAMES[k]), holder_maps: k === 3 ? null : 4 })),
        pot_wins: z ? [] : [{ season: 4, pot: 4, label: S('Season 4'), name: S('Ada'), amount: 9000 }],
        purchases: { n: z ? 0 : 3, cents: z ? 0 : 700, refunded: 1, all_n: z ? 0 : 40, all_cents: z ? 0 : 9100 },
        purchase_days: z ? [] : [{ d: day(1), n: 2, cents: 600 }, { d: day(3), n: 1, cents: 100 }] },
      modes: { escape_best: z ? [] : [{ name: S('Ada'), meters: 18200 }, { name: S('Ben'), meters: 12000 }], escape_players: z ? 0 : 90, eye_on: false,
        eye_best: z ? [] : [{ name: S('Cal'), eyes: 7, ms: 301000, day: S('20261204') }], eye_players: z ? 0 : 6,
        eye_perf: { runs: z ? 0 : 20, players: z ? 0 : 6, players_under_30fps: 1, presets: z ? [] : [{ preset: S('low'), runs: 12, players: 4, median_fps: 48.1, slowest_tenth_fps: 31.2, median_worst_ms: 44.5, median_tris: 49000, runs_under_30fps: 1 }] } },
      medals: { tiers: [400, 200, 80, 5], days: [] },
      security: { events: z ? [] : [{ d: day(1), kind: S('slow motion'), n: 3 }, { d: day(1), kind: S('blocked sign-in'), n: 2 }, { d: day(2), kind: S('bad name'), n: 1 }],
        account_bans: z ? 0 : 3, blocks: z ? 0 : 5, signups_paused: false, open_signups: true } };
  }
  const players = () => NAMES.map((n, i) => ({ id: uid(i), display_name: S(n), banned: i === 4, legacy: false, real_name: S('Real ' + n), credits: 1000 * (i + 1) }));
  const RPC = {
    is_admin: () => true,
    admin_logout: () => null,
    season_maps: (a) => ({ season: a && a.p_season ? a.p_season : 5, now: now(), preview: true,
      maps: STUB.noSeasonMaps ? [] : Array.from({ length: 16 }, (_, i) => ({ id: 's' + (a && a.p_season ? '10' : '9') + 'z' + (i + 1), section: Math.floor(i / 4), pos: i % 4,
        opens_at: a && a.p_season ? null : now() + (Math.floor(i / 4) - 2) * 86400000, open: !(a && a.p_season) && i < 8, name: S((a && a.p_season ? 'Next ' : 'Map ') + (i + 1)), data: {} })) }),
    admin_activity: activity,
    admin_stats: (a) => stats(a.p_range),
    admin_players: players,
    admin_credit_totals: () => ({ earned: 123456, spent: 65432 }),
    admin_blocked_players: () => [{ uid: uid(3), kinds: ['device'] }],
    admin_security: () => ({ stats: { signups24h: 4, runs1h: 100, devices: 30, bans: 2 },
      flagged: [{ name: S('Ben'), uid: uid(1), banned: false, course: S('s9z1'), time_ms: 15000, next_ms: 19000, flags: [S('fast')], at: new Date().toISOString(), device: S('devAAAAAAAA1') }],
      held: [{ day: S('20261204'), name: S('Cal'), uid: uid(2), time_ms: 20000, flags: [S('speed')] }],
      devices: [{ id: S('devAAAAAAAA1'), fp: S('fpBBBBBBBB'), names: [S('Ben'), S('Cal')], created: 2, same_fp: 3, fp_banned: false, banned: false, last_ip: S('10.1.2.3'), first_ip: S('10.1.2.3'), runs_24h: 40, last_seen: new Date().toISOString() },
        { id: S('devCCCCCCCC2'), fp: S('fpDDDD'), names: [S('Eli')], created: 1, same_fp: 1, fp_banned: true, banned: true, last_ip: S('10.9.9.9'), first_ip: '', runs_24h: 0, last_seen: new Date().toISOString() }],
      bans: [{ kind: 'device', value: S('devCCCCCCCC2'), note: S('cheating'), created_at: new Date().toISOString(), until: null }] }),
    admin_security_events: () => [{ at: now() - 60000, kind: S('look-alike'), name: S('Ben'), detail: S('detail'), device: S('devZZZZZZZZ'), ip: S('10.4.4.4') },
      { at: now() - 90000, kind: 'bad name', name: S('Zed'), detail: S('rude'), device: '', ip: '' }],
    admin_evaders: () => [{ name: S('Fay'), uid: uid(5), banned: false, flag: S('same fingerprint'), at: now() - 3600000 }],
    admin_actions: () => [{ at: now() - 1000, action: S('ban'), target: S('Eli'), detail: S('7 days') }],
    admin_player_links: () => ({ ban: { until: null, reason: S('rude') }, signup: { at: now() - 86400000, device: S('devAAAAAAAA1'), ip: S('10.1.2.3'), flag: S('look-alike') },
      devices: [{ id: S('devAAAAAAAA1'), fp: S('fpBBBBBBBB'), blocked: false, fpBlocked: false, sameFp: 2, ip: S('10.1.2.3'), seen: now() - 5000 }], alts: [{ name: S('Cal'), uid: uid(2), banned: false }] }),
    admin_access_codes: () => [{ code: S('ABCD1234'), label: S('Mr Smith'), until: now() + 3600000, live: true, players: 2, made: now() - 60000 }],
    admin_hours: () => true,
    admin_open_signups: () => false,
    admin_tracks: () => [{ id: 12, name: S('Loop de loop'), author: S('Dee'), uid: uid(3), pub: true, len: 1234, pieces: ['S', 'T'], drivers: 5, record: { n: S('Ada'), t: 30123 }, updated: now() - 7200000 }],
    admin_track_limits: () => [{ name: S('Dee'), uid: uid(3), max: 5, has: 3 }],
    admin_shop_stats: () => ({ shopToday: 3, shopCredits: 9000, passPlayers: 150, plus: 12, auctionsOpen: 4, auctionsSold: 2, auctionFees: 300, podiumActive: 1, podiumPaid: 500 }),
    shop_links: () => ({ one: 'https://buy.stripe.com/test1', five: 'https://buy.stripe.com/test5', limit: 10, money: { holo: 'https://buy.stripe.com/testh' } }),
    admin_purchases: () => [{ at: now() - 5000, name: S('Ada'), uid: uid(0), cents: 500, currency: S('usd'), credits: 180000, refunded: false }],
    admin_invite_stats: () => ({ total: 9, paid: 4, same: 1, top: [{ name: S('Ada'), n: 3, paid: 2 }], streaks: [{ name: S('Ben'), streak: 6, best: 9 }] }),
    get_notice: () => ({ menu: S('Welcome'), login: S('Hello'), captcha: '' }),
    admin_make_access_code: (a) => ({ code: 'WXYZ9876', until: Date.parse(a.p_until) || now() }),
    admin_ban_player: () => ({ devices: 1, fps: 0, ips: 0, alts: 0 }),
    admin_set_credits: () => 500, admin_delete_player: () => 12, admin_unblock_player: () => 1, admin_set_captcha: () => ({}), admin_set_notice: () => ({}),
    admin_import: () => ({})
  };
  const TABLES = {
    settings: (ops) => {
      const eq = ops.find((o) => o[0] === 'eq' && o[1] === 'key');
      if (eq && eq[2] === 'invite') return { value: { code: S('INVITE77') } };
      if (eq && eq[2] === 'signups') return { value: { on: true } };
      if (eq) return null;
      return [{ key: 'eye', value: { on: false, testers: [S('Ada')] } }, { key: 'daily_box', value: { n: 1 } }, { key: 'partial_runs', value: { on: true, pct: 70, note: S('x') } }];
    },
    bests: () => NAMES.flatMap((n, i) => [1, 2, 3].map((k) => ({ uid: uid(i), course_id: 's9z' + k, display_name: S(n), banned: i === 4, time_ms: 20000 + i * 300 + k, updated_ms: now() - 100000 })))
      .concat([{ uid: uid(0), course_id: 's5c1', display_name: S('Ada'), banned: false, time_ms: 21000, updated_ms: now() - 100000 }]),
    run_log: () => NAMES.flatMap((n, i) => [0, 1, 2].map((k) => ({ id: i * 10 + k, legacy_id: null, uid: uid(i), display_name: S(n), kind: k ? S('campaign') : 'campaign', course_id: k === 2 ? S('s9z2') : 's9z1',
      outcome: k === 1 ? S('restarted') : 'finished', time_ms: 20000, created_at: new Date(now() - (i * 3 + k) * 60000).toISOString(),
      data: { reason: S('restart'), progress: 0.5, topKmh: S('210'), boostUsed: S('2'), grassSec: S('1'), attempt: S('3'), vs: S('Ben'), raceId: S('r1'), fps: S('60'), season: S('5'), airSec: S('1') } }))),
    admin_notes: () => [], season_awards: () => [], ghosts: () => [], car_customization: () => [], credit_events: () => [], profiles: () => []
  };
  const answer = (make) => new Promise((res) => setTimeout(() => { try { res({ data: make(), error: null }); } catch (e) { res({ data: null, error: { message: e.message } }); } }, 0));
  function client() {
    return {
      rpc(name, args) {
        STUB.calls.push({ rpc: name, args: args || {} });
        if (STUB.fail[name] || (STUB.mode === 'error' && /^admin_(activity|stats)$/.test(name))) return Promise.resolve({ data: null, error: { message: STUB.fail[name] || 'Could not find the function public.' + name + ' in the schema cache (PGRST202)' } });
        if (!RPC[name]) return Promise.resolve({ data: null, error: null });
        return answer(() => RPC[name](args || {}));
      },
      from(table) {
        const ops = [], b = {};
        ['select', 'eq', 'in', 'order', 'range', 'limit', 'gte', 'lte', 'gt', 'lt', 'neq', 'like', 'ilike', 'or', 'is', 'not', 'upsert', 'insert', 'update', 'delete', 'maybeSingle', 'single'].forEach((m) => {
          b[m] = (...a) => { ops.push([m].concat(a)); return b; };
        });
        b.then = (ok, bad) => {
          STUB.calls.push({ from: table, ops });
          return answer(() => {
            if (ops.some((o) => /upsert|insert|update|delete/.test(o[0]))) return null;
            const d = (TABLES[table] || (() => []))(ops);
            const one = ops.some((o) => /single/i.test(o[0]));
            const rg = ops.find((o) => o[0] === 'range');
            if (Array.isArray(d)) return one ? (d[0] || null) : (rg ? d.slice(rg[1], rg[2] + 1) : d);
            return d;
          }).then(ok, bad);
        };
        return b;
      }
    };
  }
  window.supabase = { createClient: () => client() };
  try { sessionStorage.setItem('aipolytrack-admin-token', 'stub-session'); } catch (e) {}
  window.confirm = () => true; window.alert = (m) => { STUB.alerts = (STUB.alerts || []).concat(String(m)); }; window.prompt = () => 'test value 123';

  /* ------------------------------------------------------------ the checks */
  const wait = (ms) => new Promise((r) => setTimeout(r, ms || 30));
  const $ = (id) => document.getElementById(id);
  const go = async (page) => { location.hash = '#' + page; await wait(120); };
  const setHidden = (v) => { Object.defineProperty(document, 'hidden', { get: () => v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
  const sumOf = (root, key) => [...root.querySelectorAll('[data-s="' + key + '"]')].reduce((a, e) => a + Number(e.getAttribute('data-v')), 0);
  const AT = window.AT = {
    /** every chart: its bars add up to its table */
    async charts() {
      const T = window.T, bad = [];
      for (const page of ['dash', 'maps', 'modes', 'economy', 'security']) {
        await go(page);
        for (const host of document.querySelectorAll('#page-' + page + ' [data-chart]')) {
          const id = host.dataset.chart, st = T.chartState[id];
          if (!host.querySelector('svg')) { bad.push(id + ': no drawing'); continue; }
          const keys = [...new Set([...host.querySelectorAll('svg [data-s]')].map((e) => e.getAttribute('data-s')))];
          const bars = {}; keys.forEach((k) => { bars[k] = sumOf(host, k); });
          const hits = host.querySelectorAll('svg .hit').length;
          // and each bar is drawn as tall as it says (a stylesheet rule can squash an SVG bar)
          const svg = host.querySelector('svg'), k = svg.getBoundingClientRect().height / Number(svg.getAttribute('viewBox').split(' ')[3]);
          const squashed = [...svg.querySelectorAll('rect[data-s]')].filter((e) => Math.abs(e.getBoundingClientRect().height - Number(e.getAttribute('height')) * k) > 1.5).length;
          if (squashed) bad.push(id + ': ' + squashed + ' bars are not drawn at their height');
          st.table = true; T.Dash.render();
          const h2 = document.querySelector('[data-chart="' + id + '"]');
          const rows = h2.querySelectorAll('tbody tr').length;
          keys.forEach((k) => { if (Math.abs(bars[k] - sumOf(h2, k)) > 1e-6) bad.push(id + '/' + k + ': bars ' + bars[k] + ', table ' + sumOf(h2, k)); });
          if (rows !== hits) bad.push(id + ': ' + hits + ' bars but ' + rows + ' table rows');
          if (!h2.querySelector('h4').textContent || !h2.querySelector('.sub').textContent) bad.push(id + ': no title');
          st.table = false; T.Dash.render();
        }
      }
      return bad.length ? bad.join('; ') : true;
    },
    async dashboard() {
      await go('dash'); STUB.mode = 'data'; await window.T.Dash.refresh(true); await wait(50);
      const tiles = [...document.querySelectorAll('#dashTiles .tile .n')].map((e) => e.textContent);
      if (tiles.length !== 7 || tiles[0] !== '7' || tiles[1] !== '19' || tiles[2] !== '41' || tiles[3] !== '88' || tiles[4] !== '212') return 'tiles: ' + tiles.join(',');
      if (!/%/.test(document.querySelector('#dashTiles .tile .t').textContent)) return 'no trend on the first tile';
      if (document.querySelectorAll('#page-dash [data-chart] svg').length !== 6) return 'six charts expected, got ' + document.querySelectorAll('#page-dash [data-chart] svg').length;
      if (!document.querySelector('#chHours svg rect[fill^="rgba(255,255,255,.04"]')) return 'school hours are not shaded';
      // a legend entry hides its series
      const before = document.querySelectorAll('#chDays svg [data-s="season"]').length;
      document.querySelector('#chDays .legend button').click(); await wait();
      const after = document.querySelectorAll('#chDays svg [data-s="season"]').length;
      document.querySelector('#chDays .legend button').click(); await wait();
      if (!before || after) return 'the legend does not hide a series (' + before + ' -> ' + after + ')';
      // hover and focus show the numbers
      const hit = document.querySelector('#chDays svg .hit:nth-last-of-type(2)');
      hit.dispatchEvent(new Event('focus')); const shown = !$('tip2').hidden && /Total/.test($('tip2').textContent);
      hit.dispatchEvent(new Event('blur'));
      if (!shown || !$('tip2').hidden) return 'focus on a bar does not show its numbers';
      if (!hit.getAttribute('aria-label') || hit.getAttribute('tabindex') !== '0') return 'bars are not reachable by keyboard';
      return true;
    },
    async ranges() {
      await go('dash');
      const bad = [];
      for (const r of ['7', '30', 'season', '14']) {
        STUB.calls.length = 0;
        document.querySelector('#rangeSeg [data-range="' + r + '"]').click(); await wait(150);
        const c = STUB.calls.find((x) => x.rpc === 'admin_stats');
        if (!c || c.args.p_range !== r) bad.push(r + ': asked for ' + (c && c.args.p_range));
        const n = document.querySelectorAll('#chNew svg .hit').length;
        if (n !== (r === 'season' ? 60 : Number(r))) bad.push(r + ': ' + n + ' days drawn');
        if (!document.querySelector('#rangeSeg [data-range="' + r + '"]').classList.contains('on')) bad.push(r + ': not marked');
        if (r === 'season' && !/per week/.test(document.querySelector('#chDays h4').textContent)) bad.push('a season is not drawn by the week');
      }
      document.querySelector('#chHod [data-hod="14"]').click(); await wait();
      if (!/last 14/.test(document.querySelector('#chHod .sub').textContent)) bad.push('the hour-of-day switch');
      document.querySelector('#chHod [data-hod="7"]').click();
      return bad.length ? bad.join('; ') : true;
    },
    async refresh() {
      const D = window.T.Dash;
      await go('dash'); setHidden(false); await wait(80);
      if (!D.timer) return 'no timer while the tab shows';
      setHidden(true); await wait(20);
      if (D.timer) return 'the timer runs while the tab is hidden';
      if (!/paused/.test($('dashLive').textContent)) return 'the page does not say it is paused';
      D.actAt = 0; STUB.calls.length = 0;
      setHidden(false); await wait(120);
      if (!D.timer || !STUB.calls.some((c) => c.rpc === 'admin_activity')) return 'coming back does not refresh';
      await go('players');
      if (D.timer) return 'the timer runs on a page with no figures';
      await go('dash');
      return D.timer ? true : 'no timer after coming back to the dashboard';
    },
    async empty() {
      STUB.mode = 'empty'; await go('dash'); await window.T.Dash.refresh(true); await wait(50);
      const n = document.querySelectorAll('#page-dash [data-chart] .empty').length, t = document.querySelector('#dashTiles .tile .n').textContent;
      let out = n === 6 && t === '0' ? true : n + ' of 6 charts say "No data yet", first tile ' + t;
      for (const p of ['maps', 'modes', 'economy', 'security']) { await go(p); if (!document.querySelector('#page-' + p + ' .empty')) out = p + ': no empty state'; }
      STUB.mode = 'data'; await go('dash'); await window.T.Dash.refresh(true);
      return out;
    },
    async error() {
      STUB.mode = 'error'; await go('dash'); await window.T.Dash.refresh(true); await wait(50);
      const msg = $('dashErr').textContent, shown = !$('dashErr').classList.contains('hide');
      await go('players'); await wait(50);
      const rows = document.querySelectorAll('#players tr').length;
      await go('access'); await wait(80);
      const codes = document.querySelectorAll('#accList tr').length;
      STUB.mode = 'data'; await go('dash'); await window.T.Dash.refresh(true); await wait(50);
      if (!shown || !/schema\.sql/.test(msg)) return 'no clear message: ' + msg;
      if (rows < 6 || codes < 1) return 'the rest of the page stopped (' + rows + ' players, ' + codes + ' codes)';
      return $('dashErr').classList.contains('hide') ? true : 'the message stays after the figures are back';
    },
    /** markup in every string the stand-in sends: nothing may become an element or run */
    async markup() {
      const scripts = document.scripts.length;
      STUB.mode = 'evil'; STUB.evilCount = 0; window.__xss = undefined;
      document.getElementById('btnReload').click(); await wait(250);
      await window.T.loadSeasonMaps(); window.T.fillCourseSelects();
      await window.T.Dash.refresh(true); await wait(80);
      const seen = [];
      for (const p of ['dash', 'players', 'runs', 'overview', 'maps', 'times', 'seasons', 'tracks', 'modes', 'economy', 'security', 'access', 'settings']) {
        await go(p); await wait(200);
        if (p === 'players') { const b = document.querySelector('#players tr'); if (b) { b.click(); await wait(150); } document.querySelectorAll('#players tr button').forEach((x) => { if (/detail|view|open/i.test(x.textContent)) x.click(); }); await wait(150); }
        if (p === 'runs') { const r = document.querySelector('#runRows tr'); if (r) { r.click(); await wait(60); } }
        document.querySelectorAll('#page-' + p + ' svg .hit').forEach((x, i) => { if (i % 5 === 0) { x.dispatchEvent(new Event('mouseenter')); x.dispatchEvent(new Event('mouseleave')); } });
        document.querySelectorAll('#page-' + p + ' [data-chart]').forEach((x) => { window.T.chartState[x.dataset.chart].table = true; });
        if (document.querySelector('#page-' + p + ' [data-chart]')) { window.T.Dash.render(); await wait(30); }
        const made = document.querySelectorAll('.xssb, img, svg[onload]').length + (document.scripts.length - scripts);
        const handlers = [...document.querySelectorAll('*')].filter((e) => [...e.attributes].some((a) => /^on/i.test(a.name))).length;
        if (made || handlers || window.__xss) seen.push(p + ': ' + made + ' elements, ' + handlers + ' handlers, ran ' + window.__xss);
        document.querySelectorAll('#page-' + p + ' [data-chart]').forEach((x) => { window.T.chartState[x.dataset.chart].table = false; });
      }
      const text = /<img src=x/.test(document.body.textContent) || /&lt;img/.test(document.body.innerHTML);
      const count = STUB.evilCount;
      STUB.mode = 'data'; document.getElementById('btnReload').click(); await wait(250);
      await window.T.loadSeasonMaps(); window.T.fillCourseSelects(); await go('dash'); await window.T.Dash.refresh(true);
      if (seen.length) return seen.join('; ');
      if (count < 60) return 'only ' + count + ' strings were sent as markup';
      return text ? true : 'the markup was not shown as text anywhere';
    },
    /** the widest thing on each page, against the window */
    async fit() {
      const out = {};
      for (const p of ['dash', 'players', 'maps', 'modes', 'economy', 'security', 'access', 'settings']) {
        await go(p); await wait(60);
        if (window.T && window.T.Dash.PAGES.includes(p)) { window.T.Dash.render(); await wait(20); }
        out[p] = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      }
      out.width = innerWidth;
      return out;
    },
    /** press the page's buttons; answer every write they sent (an old copy of the page must answer the same) */
    async actions() {
      const click = async (sel, root) => { const e = typeof sel === 'string' ? (root || document).querySelector(sel) : sel; if (e) { e.click(); await wait(90); } return !!e; };
      const byText = (root, re) => [...root.querySelectorAll('button')].find((b) => re.test(b.textContent));
      const set = (id, v) => { const e = $(id); if (e) { e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); } };
      const log = [];
      const mark = (what) => { log.push('# ' + what); };
      const start = STUB.calls.length;
      STUB.mode = 'data';
      const settingsPages = $('page-economy') ? ['economy', 'settings'] : ['settings'];
      await go('access'); await wait(150);
      mark('hours'); await click('#btnHours');
      mark('code'); set('accLabel', 'for a test'); await click('#page-access [data-until="1h"]'); await click('#btnAccMake');
      mark('code delete'); await click('#accList [data-act="accdel"]');
      await go('security'); await wait(250);
      mark('signups'); await click('#btnSignups');
      mark('block'); set('banKind', 'fp'); set('banValue', 'fp-test-value'); set('banNote', 'a note'); await click('#btnBan');
      mark('unblock'); await click('#secBans [data-act="unblock"]');
      mark('flag ok'); await click('#secFlagged [data-act="ok"]');
      mark('flag remove'); await click('#secFlagged [data-act="remove"]');
      mark('flag block'); await click('#secFlagged [data-act="block"]');
      mark('held pay'); await click('#secHeld [data-act="pay"]');
      mark('held refuse'); await click('#secHeld [data-act="refuse"]');
      mark('device block'); await click('#secDevices button');
      mark('event block'); await click('#secEvents [data-act="block"]');
      await go('tracks'); await wait(200);
      mark('limit'); set('limName', 'Dee'); set('limMax', '7'); await click('#btnLimSet');
      mark('limit row'); await click('#limList button');
      mark('track delete'); await click('#trkList [data-act="trkdel"]');
      for (const p of settingsPages) { await go(p); await wait(250); }
      await go('settings'); await wait(100);
      mark('notice'); set('noticeMenu', 'menu words'); set('noticeLogin', 'login words'); await click('#btnNotice');
      mark('captcha'); set('capSite', '0x4AAAAtest'); await click('#btnCap');
      mark('invite'); await click('#btnRandom'); set('newCode', 'CODE1234'); await click('#btnSaveCode');
      mark('open signups'); await click('#btnOpen');
      mark('passcode'); set('pcNew', 'passcode-1'); set('pcNew2', 'passcode-1'); await click('#btnPcSave'); await wait(200);
      if ($('page-economy')) { await go('economy'); await wait(250); }
      mark('shop'); set('shopLink', 'https://buy.stripe.com/aaa'); set('shopLink5', 'https://buy.stripe.com/bbb'); await click('#btnShop');
      mark('shop limit'); set('shopLimit', '25'); await click('#btnShopLimit');
      mark('money link'); set('ml_holo', 'https://buy.stripe.com/ccc'); await click('[data-ml="holo"]');
      await go('times'); await wait(120);
      mark('time delete'); await click('#times button');
      await go('players'); await wait(200);
      const row = () => document.querySelector('#players tr');
      for (const [what, re] of [['credits', /^Credits/], ['password', /^Password/], ['name', /name/i]]) { mark('player ' + what); const b = row() && byText(row(), re); if (b) await click(b); await wait(120); }
      mark('player ban'); let b = row() && byText(row(), /^Ban/);
      if (b) { await click(b); await wait(200); set('banReason', 'a reason'); await click('#banLens [data-days="7"]'); await click('#btnBanGo'); await wait(200); }
      mark('player unban'); b = [...document.querySelectorAll('#players tr button')].find((x) => /^Unban/.test(x.textContent));
      if (b) { await click(b); await wait(200); await click('#btnUnbanGo'); await wait(200); }
      mark('player delete'); b = row() && byText(row(), /^Delete/);
      if (b) { await click(b); await wait(120); set('delPass', 'passcode-1'); await click('#btnDelGo'); await wait(300); await click('#btnDelCancel'); }
      mark('sign out'); await click('#btnOut');
      const WRITE = /^(admin_(set|make|delete|ban|unban|clear|remove|release|unblock|import|logout)|admin_ban$|admin_unban$)/;
      const clean = (v) => JSON.stringify(v).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'TIME').replace(/"(salt|passHash)":"[0-9a-f]+"/g, '"$1":"HEX"').replace(/"updatedAt":\d+/g, '"updatedAt":0')
        .replace(/"code":"[A-Z0-9]{6,}"/g, '"code":"CODE"');
      const sent = STUB.calls.slice(start).filter((c) => (c.rpc ? WRITE.test(c.rpc) : c.ops.some((o) => /upsert|insert|update|delete/.test(o[0]))))
        .map((c) => (c.rpc ? c.rpc + ' ' + clean(c.args) : c.from + ' ' + clean(c.ops)));
      return sent;
    },
    async all() {
      const out = {};
      for (const k of ['dashboard', 'charts', 'ranges', 'refresh', 'empty', 'error', 'markup']) { try { out[k] = await AT[k](); } catch (e) { out[k] = 'threw: ' + e.message; } }
      return out;
    }
  };
}

const a = '<script src="vendor/supabase.js"></script>';
if (!s.includes(a)) throw new Error('the page does not load vendor/supabase.js where expected');
s = s.replace(a, '<script>(' + stub.toString() + ')();</script>');
// no request leaves the test copy: not even for the font
s = s.replace(/<link [^>]*fonts\.g[^>]*>\n?/g, '');
const end = s.lastIndexOf('</script>');
if (/const Dash = \{/.test(s)) s = s.slice(0, end) + '\nwindow.T = { Dash, chartState, Seasons, route, loadSeasonMaps, fillCourseSelects };\n' + s.slice(end);
fs.writeFileSync(out, s);
console.log('wrote ' + out);
