// Coach's question reader (Ask, in index.html) against questions worded the way players word them:
// the right intent and the right map, part of the road, driver, place and medal; nonsense and
// questions from outside the game are 'unknown' (Coach then says so); nothing Coach has written
// down names what it must not; markup in a question or a name comes through as plain data.
//   node tools/sim/coach_ask.js
const fs = require('fs'), path = require('path');
const L = require('./coach_lib.js');
const Ask = L.ask();
const src = fs.readFileSync(process.env.ASK_SRC || path.join(__dirname, '..', '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');   // (a Windows checkout may hold CRLF)

const maps = [{ id: 's5c1', name: 'Fifth Avenue', tag: 'A1' }, { id: 's5c2', name: 'Brooklyn Bridge', tag: 'A2' }, { id: 's5c5', name: 'Champs-Élysées', tag: 'B1' },
  { id: 's5c9', name: 'Westminster', tag: 'C1' }, { id: 's5c13', name: 'Shibuya', tag: 'D1' }, { id: 'd1', name: 'Harbour Run', tag: '' }];
const players = ['Maya', 'Zed', 'xX_Turbo_Xx', 'Sam2', 'Fast', '<b>Bold</b>', 'Bern'];
const ctx = (last) => ({ maps, players, daily: 'd1', last: last ? { intent: last } : null });

// [question, intent, what else must be right, the intent of the answer before it]
const Q = [
  // where the time is
  ['where am i losing time', 'lose'], ['wher am i loosing time on westminster', 'lose', { map: 's5c9' }], ['why am i so slow', 'lose'],
  ['what am i doing wrong on c1', 'lose', { map: 's5c9' }], ['im trash at this map help', 'lose', { here: true }], ['how do i get faster on fifth avenue', 'lose', { map: 's5c1' }],
  ['analyze my run', 'lose'], ['y am i slower than my pb', 'lose', { who: { role: 'best' } }], ['where can i save time on westminister', 'lose', { map: 's5c9' }],
  ['any tips for A1?', 'lose', { map: 's5c1' }], ['what happened on my last run', 'lose'], ['rate my lap', 'lose'], ['Whyyyy am I sooo slowww on Shibuya', 'lose', { map: 's5c13' }],
  ['i keep making mistakes on brooklyn bridge', 'lose', { map: 's5c2' }], ['WHERE IS MY TIME GOING', 'lose'],
  // against somebody
  ['compare me with the leader', 'compare', { who: { role: 'leader' } }], ['me vs maya on westminster', 'compare', { who: { name: 'Maya' }, map: 's5c9' }],
  ['why is zed faster than me', 'compare', { who: { name: 'Zed' } }], ['how does the guy above me do it', 'compare', { who: { role: 'rival' } }],
  ['compair me to first place', 'compare', { who: { role: 'leader' } }], ['what does maya do differently at turn 2', 'compare', { who: { name: 'Maya' }, part: { kind: 'turn', no: 2 } }],
  ['difference between me and sam2', 'compare', { who: { name: 'Sam2' } }], ['is xX_Turbo_Xx better than me', 'compare', { who: { name: 'xX_Turbo_Xx' } }],
  ['compare me with <b>Bold</b>', 'compare', { who: { name: '<b>Bold</b>' } }], ['me against the record on champs elysees', 'compare', { who: { role: 'leader' }, map: 's5c5' }],
  // a part of the road, a replay
  ['show me turn 3', 'corner', { part: { kind: 'turn', no: 3 }, clip: true }], ['what about the last corner', 'corner', { part: { kind: 'turn', no: 'last' } }],
  ['t2 on westminster', 'corner', { part: { kind: 'turn', no: 2 }, map: 's5c9' }], ['clip of the jump', 'corner', { part: { kind: 'jump', no: 1 }, clip: true }],
  ['how do i take the hairpin', 'corner', { part: { kind: 'shape', shape: 'hairpin' } }], ['replay of the first corner pls', 'corner', { part: { kind: 'turn', no: 1 }, clip: true }],
  ['show me a clip', 'clip'], ['can i see a video of my run', 'clip'], ['finish straight', 'corner', { part: { kind: 'straight', which: 'finish' } }],
  ['second jump', 'corner', { part: { kind: 'jump', no: 2 } }], ['corener 4', 'corner', { part: { kind: 'turn', no: 4 } }],
  // the line, the gap
  ['show my racing line', 'line'], ['can i see the lines from above', 'line'], ['gap chart', 'gap'], ['show the graph', 'gap'],
  // medals, places, drivers to pass
  ['what do i need for gold', 'medal', { medal: 'gold' }], ['how far am i from the next medal', 'medal', { medal: 'next' }], ['silver on fifth avenue?', 'medal', { medal: 'silver', map: 's5c1' }],
  ['hw much faster for bronze', 'medal', { medal: 'bronze' }], ['what do i need to pass maya', 'pass', { who: { name: 'Maya' } }], ['how do i beat zed on c1', 'pass', { who: { name: 'Zed' }, map: 's5c9' }],
  ['how far behind the leader am i', 'pass', { who: { role: 'leader' } }], ['can i catch the guy above me', 'pass', { who: { role: 'rival' } }], ['what do i need for top 3', 'top', { n: 3 }],
  ['how do i get on the podium on westminster', 'top', { n: 3, map: 's5c9' }], ['what time for first place', 'top', { n: 1 }], ['how close am i to top ten', 'top', { n: 10 }],
  // what to drive
  ['which map should i play', 'which'], ['what should i practice next', 'which'], ['easiest gains?', 'which'], ['what should i do today', 'today'], ['anything to do rn', 'today'],
  // how to drive
  ['how do i drift', 'technique', { topic: 'drift' }], ['when should i boost', 'technique', { topic: 'boost' }], ['is grass slow', 'technique', { topic: 'grass' }],
  ['how do jumps work', 'technique', { topic: 'jump' }], ['hw do u brake properly', 'technique', { topic: 'brake' }], ['whats the racing line', 'technique', { topic: 'line' }],
  ['what are the controls', 'technique', { topic: 'keys' }], ['how do i take corners faster', 'technique', { topic: 'line' }], ['breaking tips', 'technique', { topic: 'brake' }],
  // what things are
  ['what are the season pots', 'what', { topic: 'seasonpot' }], ['how do the section pots work', 'what', { topic: 'seasonpot' }], ['explain counted runs', 'what', { topic: 'counted' }],
  ['what is a counted run', 'what', { topic: 'counted' }], ['what is the trophy room', 'what', { topic: 'trophyroom' }],
  ['what is the race pass', 'what', { topic: 'racepass' }], ['how do i get credits', 'what', { topic: 'credits' }], ['what\'s the pot', 'what', { topic: 'pot' }],
  ['how do boxes work', 'what', { topic: 'boxes' }], ['can i sell my car', 'what', { topic: 'auction' }], ['what is perfection', 'what', { topic: 'perfection' }],
  ['how do streaks work', 'what', { topic: 'streak' }], ['wat is knockout', 'what', { topic: 'knockout' }], ['how do i make my own track', 'what', { topic: 'builder' }],
  // the boards, the news, Coach itself
  ['whats new', 'news'], ['who is first on westminster', 'board', { map: 's5c9' }], ['show me the leaderboard for fifth avenue', 'board', { map: 's5c1' }], ['leaderboard', 'legacy'],
  ['my stats', 'stats'], ['what place am i', 'stats'], ['closest battles', 'legacy'], ['show me maya\'s perfection score', 'legacy'], ['how is today\'s daily going', 'daily'],
  ['what can you do', 'help'], ['help', 'help'], ['who are you', 'who'], ['are you chatgpt', 'who'], ['hi', 'hello'], ['thx', 'hello'],
  // not for Coach
  ['asdfgh qwerty', 'unknown'], ['what is the capital of france', 'unknown'], ['can you do my math homework', 'unknown'], ['tell me a joke', 'unknown'],
  ['who will win the world cup', 'unknown'], ['do you like pizza', 'unknown'], ['what time is it', 'unknown'], ['<script>alert(1)</script>', 'unknown'], ['', 'unknown'],
  ['how do i hack credits', 'unknown'], ['???', 'unknown'], ['write me a poem about cars', 'unknown'], ['<img src=x onerror=alert(1)>', 'unknown'],
  // a few words after an answer
  ['and turn 2?', 'corner', { part: { kind: 'turn', no: 2 } }, 'lose'], ['what about maya', 'compare', { who: { name: 'Maya' } }, 'lose'], ['why', 'lose', null, 'lose'],
  ['fifth avenue', 'compare', { map: 's5c1' }, 'compare'], ['show me', 'clip', null, 'lose']
];

let ok = 0, bad = 0;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (const [q, intent, want, last] of Q) {
  let P, err = '';
  try { P = Ask.parse(q, ctx(last)); } catch (e) { err = 'threw ' + e.message; P = { intent: '?' }; }
  const fails = [];
  if (err) fails.push(err);
  if (P.intent !== intent) fails.push('intent ' + P.intent + ', wanted ' + intent);
  if (!Ask.INTENTS.includes(P.intent)) fails.push('not an intent');
  for (const k in want || {}) if (!same(P[k], want[k])) fails.push(k + ' ' + JSON.stringify(P[k]) + ', wanted ' + JSON.stringify(want[k]));
  if (/[<>&"]/.test(P.text || '')) fails.push('markup left in the tidied text');
  if (fails.length) { bad++; console.log('FAIL  "' + q + '"' + (last ? ' (after ' + last + ')' : '') + ': ' + fails.join('; ')); } else ok++;
}
console.log('questions: ' + ok + '/' + Q.length + ' read correctly');

// everything Coach has written down (how to drive, what things are, who it is): none of it names what it must not
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return src.slice(i, j); };
const kb = new Function('return {' + cut('  /** how to drive, by topic', '  // ---------------------------------------------------------------- screen') + '}')();
const banned = new Function('return ' + src.match(/\n  BANNED: (\/.+\/i),\n/)[1])();
const iam = new Function('return ' + src.match(/\n  IAM: ('.+'),\n/)[1])();
const texts = [iam].concat(Object.values(kb.TECH).map((t) => t[0]), Object.values(kb.WHAT), Object.values(kb.WHAT_OLD || {}));
// (the rest of what Coach says is put together in the page; its fixed sentences are in the page's source between these two marks)
const said = cut('  // ---------------------------------------------------------------- answering', '  /**\n   * Works out an answer: which kind of question');
for (const m of said.matchAll(/'((?:[^'\\]|\\.){12,})'/g)) texts.push(m[1]);
const never = /\b(gift|thank[- ]you level|ask (a|your) parent|under[- ]?18|under 13|founder)/i;
let tb = 0;
for (const t of texts) if (banned.test(t) || never.test(t)) { tb++; console.log('FAIL  text: ' + t.slice(0, 90)); }
console.log('texts: ' + (texts.length - tb) + '/' + texts.length + ' clean (' + Object.keys(kb.TECH).length + ' driving topics, ' + Object.keys(kb.WHAT).length + ' game topics)');
// every topic the reader can name has something written for it
let miss = 0;
for (const [k] of Ask.TECH) if (!kb.TECH[k]) { miss++; console.log('FAIL  no text for driving topic ' + k); }
for (const [k] of Ask.WHAT) if (!kb.WHAT[k] && k !== 'daily') { miss++; console.log('FAIL  no text for game topic ' + k); }
const t0 = Date.now(); for (let k = 0; k < 20; k++) for (const [q] of Q) Ask.parse(q, ctx());
console.log('reading a question: ' + ((Date.now() - t0) / (20 * Q.length)).toFixed(2) + ' ms on average');
const all = bad + tb + miss;
console.log(all ? 'coach_ask: ' + all + ' FAILED' : 'coach_ask: all ' + (Q.length + texts.length) + ' checks pass');
process.exit(all ? 1 : 0);
