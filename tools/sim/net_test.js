// The game's guard against a server that stalls (Net) and the run notes sent
// together (Cloud.logRun / flushLog), lifted out of index.html and run under
// Node against a stand-in for the network and the clock.
//   node tools/sim/net_test.js
// What it checks:
//   * a read (a table GET, or a server function on the read-only list) that
//     gets no answer is given up after the time limit and asked ONCE more;
//     a 502/503/504 is asked once more too; any other answer is passed on;
//   * a write is never touched: no time limit, no second try;
//   * after three failures in half a minute nothing is asked twice;
//   * a request the game itself cancelled is not asked again;
//   * run notes: restarts wait and go as one request, a finish sends at
//     once, a refusal is dropped, no answer means one more try and no more,
//     nothing of another player's is ever sent, and no extra field reaches
//     the server.
const fs = require('fs');
const path = require('path');
const SRC = process.env.SRC || path.join(__dirname, '..', '..', 'index.html');
const src = fs.readFileSync(SRC, 'utf8').replace(/\r\n/g, '\n');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a.slice(0, 40)); return src.slice(i, j); };

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL: ' + msg); } };
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

const netCode = cut('const Net = {', '/** a Supabase or network failure as an Error the rest of the game reads:');
const makeNet = () => { const N = new Function(netCode + '\nreturn Net;')(); N.TIMEOUT = 60; N.WAIT = 5; return N; };
const U = 'https://x.supabase.co/rest/v1/';
const res = (status) => ({ status, ok: status < 400 });
/** a network that answers each call with the next of `plan`: a status, 'hang' (never, until cancelled) or 'drop' */
const network = (N, plan) => {
  const calls = [];
  N.raw = (input, init) => {
    const step = plan[Math.min(calls.length, plan.length - 1)];
    calls.push({ input, init });
    if (step === 'drop') return Promise.reject(new TypeError('Failed to fetch'));
    if (step === 'hang') return new Promise((_, rej) => { const s = init && init.signal; if (s) s.addEventListener('abort', () => rej(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }))); });
    return Promise.resolve(res(step));
  };
  return calls;
};

(async () => {
  // ------------------------------------------------------------ which requests are reads
  let N = makeNet();
  ok(N.isRead(U + 'bests?select=uid', 'GET') && N.isRead(U + 'run_hides', 'HEAD'), 'a table GET or HEAD is a read');
  ok(!N.isRead(U + 'run_log', 'POST') && !N.isRead(U + 'car_customization', 'PATCH') && !N.isRead(U + 'x', 'DELETE'), 'a table POST, PATCH or DELETE is not');
  ok(N.isRead(U + 'rpc/season_maps', 'POST') && N.isRead(U + 'rpc/play_status', 'POST') && N.isRead(U + 'rpc/my_balance', 'POST'), 'the read-only functions are reads');
  for (const f of ['start_run', 'finish_run', 'partial_run', 'submit_best', 'open_box', 'sell_item', 'bid_auction', 'touch_device', 'settle_daily', 'earned_check', 'set_loadout', 'claim_road_level', 'enter_pot', 'buy_color', 'claim_profile', 'my_garage', 'my_podium_pass', 'pot_today'])
    ok(!N.isRead(U + 'rpc/' + f, 'POST'), f + ' is never asked twice');
  ok(!N.isRead('https://x.supabase.co/auth/v1/token?grant_type=password', 'POST') && !N.isRead('https://x.supabase.co/realtime/v1/x', 'GET'), 'sign-in and realtime are left alone');
  // every name on the list is a function the schema calls stable (it changes nothing)
  const schema = fs.readFileSync(path.join(__dirname, '..', '..', 'supabase', 'schema.sql'), 'utf8').replace(/\r\n/g, '\n');
  for (const f of N.READS) {
    const m = new RegExp('create or replace function public\\.' + f + '\\([^)]*\\)[^$]*?language (?:sql|plpgsql) (\\w+)').exec(schema);
    ok(m && m[1] === 'stable', f + ' is declared stable in schema.sql (' + (m ? m[1] : 'not found') + ')');
  }

  // ------------------------------------------------------------ reads
  N = makeNet(); let calls = network(N, [200]);
  let r = await N.fetch(U + 'bests', { method: 'GET' });
  ok(r.status === 200 && calls.length === 1, 'a read that answers is passed on, asked once');
  for (const st of [400, 401, 403, 404, 409, 500]) {
    N = makeNet(); calls = network(N, [st, 200]);
    r = await N.fetch(U + 'rpc/season_maps', { method: 'POST', body: '{}' });
    ok(r.status === st && calls.length === 1, 'an answer of ' + st + ' is final');
  }
  for (const st of [502, 503, 504]) {
    N = makeNet(); calls = network(N, [st, 200]);
    r = await N.fetch(U + 'rpc/season_maps', { method: 'POST', body: '{"a":1}' });
    ok(r.status === 200 && calls.length === 2 && calls[1].init.body === '{"a":1}' && calls[1].init.method === 'POST', 'a ' + st + ' is asked once more, the same question');
  }
  N = makeNet(); calls = network(N, [504, 504, 200]);
  r = await N.fetch(U + 'bests', { method: 'GET' });
  ok(r.status === 504 && calls.length === 2, 'and only once more: the second failure is the answer');
  N = makeNet(); calls = network(N, ['hang', 200]);
  let t0 = Date.now();
  r = await N.fetch(U + 'bests', { method: 'GET' });
  ok(r.status === 200 && calls.length === 2 && Date.now() - t0 >= 55, 'no answer: given up after the time limit and asked again');
  N = makeNet(); calls = network(N, ['hang', 'hang']);
  let err = null; try { await N.fetch(U + 'bests', { method: 'GET' }); } catch (e) { err = e; }
  ok(err instanceof TypeError && /failed to fetch/i.test(err.message) && calls.length === 2, 'no answer twice: reported the way a dropped connection is');
  N = makeNet(); calls = network(N, ['drop', 200]);
  r = await N.fetch(U + 'bests', { method: 'GET' });
  ok(r.status === 200 && calls.length === 2, 'a dropped connection is asked once more');
  // a request with no method named is a GET; one that is not a text address is left alone
  N = makeNet(); calls = network(N, [504, 200]);
  r = await N.fetch(U + 'bests');
  ok(r.status === 200 && calls.length === 2, 'no method named: a GET');
  N = makeNet(); calls = network(N, [504, 200]);
  r = await N.fetch({ url: U + 'bests' }, { method: 'GET' });
  ok(r.status === 504 && calls.length === 1, 'a request object is passed straight through');

  // ------------------------------------------------------------ writes
  for (const [url, method] of [[U + 'rpc/start_run', 'POST'], [U + 'rpc/finish_run', 'POST'], [U + 'run_log', 'POST'], [U + 'car_customization', 'PATCH']]) {
    N = makeNet(); calls = network(N, [504, 200]);
    const init = { method, body: '{}' };
    r = await N.fetch(url, init);
    ok(r.status === 504 && calls.length === 1 && calls[0].init === init, method + ' ' + url.slice(U.length) + ': one try, untouched');
  }
  N = makeNet(); calls = network(N, ['hang']);
  let done = false; N.fetch(U + 'rpc/finish_run', { method: 'POST' }).then(() => { done = true; }, () => { done = true; });
  await tick(150);
  ok(!done && calls.length === 1 && !calls[0].init.signal, 'a write that gets no answer is not given up by the game');

  // ------------------------------------------------------------ a server in trouble
  N = makeNet(); calls = network(N, [504]);
  await N.fetch(U + 'a', { method: 'GET' });           // 2 tries, 2 failures
  await N.fetch(U + 'b', { method: 'GET' });           // third failure: trouble
  ok(N.trouble(), 'three failures in half a minute: the server is in trouble');
  const before = calls.length;
  await N.fetch(U + 'c', { method: 'GET' }); await N.fetch(U + 'd', { method: 'GET' });
  ok(calls.length === before + 2, 'and then nothing is asked twice');
  N.bad = N.bad.map((x) => x - 31000);
  ok(!N.trouble(), 'half a minute later it is trusted again');

  // ------------------------------------------------------------ cancelled by the game
  N = makeNet(); calls = network(N, ['hang', 200]);
  const ctl = new AbortController();
  err = null; const p = N.fetch(U + 'bests', { method: 'GET', signal: ctl.signal }).catch((e) => { err = e; });
  await tick(10); ctl.abort(); await p;
  ok(err && err.name === 'AbortError' && calls.length === 1 && N.bad.length === 0, 'a request the game cancelled is not asked again and is no sign of trouble');

  // ------------------------------------------------------------ run notes
  const logCode = cut('  _log: [], _logT: 0, _logN: new WeakMap(),', "\n};\ndocument.addEventListener('visibilitychange', () => { if (document.hidden && Cloud._log.length)");
  const timers = [];
  const env = {
    setTimeout(fn, ms) { const t = { fn, ms, live: true }; timers.push(t); return timers.length; },
    clearTimeout(id) { if (timers[id - 1]) timers[id - 1].live = false; },
    cloudError(e) { return { code: /failed to fetch/i.test(String(e && e.message)) ? 'db/unavailable' : 'db/refused' }; }
  };
  const fire = async () => { const t = timers.filter((x) => x.live).pop(); if (!t) return 0; t.live = false; t.fn(); await tick(5); return t.ms; };
  const waiting = () => timers.filter((x) => x.live).map((x) => x.ms);
  const makeCloud = () => {
    const C = new Function('setTimeout', 'clearTimeout', 'cloudError', 'console', 'return {\n' + logCode + '\n};')(env.setTimeout, env.clearTimeout, env.cloudError, { warn() {} });
    C.on = true; C.user = { uid: 'u1' }; C.name = () => 'Ann'; C.sent = []; C.answer = null;
    C.sb = { from: (t) => ({ insert: async (rows) => { C.sent.push({ t, rows: JSON.parse(JSON.stringify(rows)) }); if (C.answer === 'drop') throw new TypeError('Failed to fetch'); return { error: C.answer }; } }) };
    timers.length = 0;
    return C;
  };
  const att = (outcome, n) => ({ kind: 'campaign', courseId: 's6c1', courseName: 'Stelvio', season: 5, outcome, reason: outcome, timeMs: 1000 * n, progress: 0.4, attempt: n });

  let C = makeCloud();
  for (let n = 1; n <= 5; n++) C.logRun(att('restarted', n));
  ok(C.sent.length === 0 && waiting().join() === '40000', 'five restarts: nothing sent yet, one timer of 40 s');
  await fire();
  ok(C.sent.length === 1 && C.sent[0].t === 'run_log' && C.sent[0].rows.length === 5, 'then all five in one request');
  const row = C.sent[0].rows[2];
  ok(JSON.stringify(Object.keys(row).sort()) === JSON.stringify(['course_id', 'data', 'display_name', 'kind', 'outcome', 'time_ms', 'uid']), 'a row has exactly the table\'s columns');
  ok(row.uid === 'u1' && row.display_name === 'Ann' && row.kind === 'campaign' && row.course_id === 's6c1' && row.outcome === 'restarted' && row.time_ms === 3000
    && row.data.attempt === 3 && row.data.courseName === 'Stelvio' && row.data.progress === 0.4 && typeof row.data.at === 'number', 'with what the single row used to hold, and when it happened');
  ok(C._log.length === 0 && waiting().length === 0, 'and nothing is left waiting');

  C = makeCloud();
  C.logRun(att('restarted', 1)); C.logRun(att('finished', 2));
  ok(waiting().join() === '1500', 'a finish sends in a moment');
  await fire();
  ok(C.sent.length === 1 && C.sent[0].rows.length === 2 && C.sent[0].rows[1].outcome === 'finished', 'with the restarts before it');

  C = makeCloud();
  for (let n = 1; n <= 8; n++) C.logRun(att('restarted', n));
  ok(waiting().join() === '1500', 'eight waiting: sent in a moment');
  await fire();
  ok(C.sent[0].rows.length === 8, 'all eight');

  C = makeCloud();
  C.logRun(Object.assign(att('restarted', 1), { timeMs: 9e9 })); C.logRun(Object.assign(att('restarted', 2), { timeMs: 0 })); C.logRun(Object.assign(att(undefined, 3), {}));
  await fire();
  ok(C.sent[0].rows[0].time_ms === 599999 && C.sent[0].rows[1].time_ms === 1 && C.sent[0].rows[2].outcome === null, 'times stay inside the table\'s limits, no outcome is null');

  C = makeCloud(); C.answer = { message: 'new row violates row-level security policy', code: '42501' };
  C.logRun(att('finished', 1)); await fire();
  ok(C.sent.length === 1 && C._log.length === 0 && waiting().length === 0, 'a refusal is final: dropped, not sent again');

  C = makeCloud(); C.answer = 'drop';
  C.logRun(att('finished', 1)); await fire();
  ok(C.sent.length === 1 && C._log.length === 1 && waiting().join() === '40000', 'no answer: kept for one more try, 40 s on');
  C.logRun(att('restarted', 2));
  await fire();
  ok(C.sent.length === 2 && C.sent[1].rows.length === 2 && C._log.length === 1 && C._log[0].data.attempt === 2, 'the second try carries the new one too; the old one is then let go');
  ok(Object.keys(C.sent[1].rows[0]).length === 7, 'and the row sent again has no extra field');
  C.answer = null; await fire();
  ok(C.sent.length === 3 && C.sent[2].rows.length === 1 && C._log.length === 0, 'when the server answers the rest goes');

  C = makeCloud();
  C.logRun(att('restarted', 1)); C.user = { uid: 'u2' }; C.logRun(att('restarted', 2));
  await fire();
  ok(C.sent.length === 1 && C.sent[0].rows.length === 1 && C.sent[0].rows[0].uid === 'u2', 'after a change of player only the new player\'s rows go');
  C = makeCloud();
  C.logRun(att('restarted', 1)); C.user = null; await fire();
  ok(C.sent.length === 0 && C._log.length === 0, 'signed out: nothing is sent');
  C = makeCloud(); C.user = null; C.logRun(att('finished', 1));
  ok(C._log.length === 0 && waiting().length === 0, 'not signed in: nothing is noted');
  C = makeCloud(); C.answer = 'drop';
  for (let n = 1; n <= 200; n++) C.logRun(att('restarted', n));
  ok(C._log.length <= 60, 'never more than sixty waiting');
  C = makeCloud();
  C.logRun(att('restarted', 1)); await C.flushLog();
  ok(C.sent.length === 1 && waiting().length === 0, 'sent at once when the tab is hidden (flushLog), and the timer is gone');
  await C.flushLog();
  ok(C.sent.length === 1, 'nothing to send: no request');

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
