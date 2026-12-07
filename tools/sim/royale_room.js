// Storm Royale with several games in one room, with no server and no network.
//
//   node tools/sim/royale_room.js          writes _t_royale.html and _t_royale_room.html beside index.html
//   node tools/sim/royale_room.js clean    deletes them (do this before committing)
//
// Then serve the folder (node tools/serve.js <folder> 8935), open
// http://localhost:8935/_t_royale_room.html and, in the page's console:
//   await runAll()        every check below, a PASS/FAIL line each
//   await scenario()      or one part at a time, on a fresh page: scenario(), defences(), fit()
//
// _t_royale.html is a test copy of the game: every address of the real backend
// is replaced by one that goes nowhere, the updater and the frame loop are
// off, and T.stub() gives it a pretend sign-in, a pretend play_status /
// room_host, and a room channel that lives in the parent page (HUB: presence
// and broadcast with a delay, like the real one). _t_royale_room.html holds
// one such game per iframe, one clock for all of them (SRV), and steps them by
// hand (tick), so three minutes of play take a few seconds and the result
// does not depend on the browser's frame rate. Each game's own date is set a
// different amount wrong (SKEW) to prove the round's clock does not care.
// The checks themselves are in royale_room_test.js.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const GAME = path.join(ROOT, '_t_royale.html'), HOST = path.join(ROOT, '_t_royale_room.html');

if (process.argv[2] === 'clean') {
  for (const f of [GAME, HOST]) if (fs.existsSync(f)) { fs.unlinkSync(f); console.log('deleted ' + path.basename(f)); }
  process.exit(0);
}

let s = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
// never the real backend
const host = (s.match(/https:\/\/([a-z0-9]+)\.supabase\.co/) || [])[1];
if (!host) throw new Error('the backend address was not found in index.html');
s = s.split('https://' + host + '.supabase.co').join('http://127.0.0.1:9').split('wss://' + host + '.supabase.co').join('ws://127.0.0.1:9');
if (s.includes(host)) throw new Error('an address of the real backend is still in the test copy');
const once = (a, b) => { if (s.split(a).length !== 2) throw new Error('expected once: ' + a); s = s.replace(a, () => b); };
once('Updater.start();', '');

const STUB = `
window.T = { Game, UI, App, Multi, Royale, Escape, EscTime, ESC, SR, SrTime, Cloud, Hours, Input, Sound, Modes, LEVELS, THREE, Keys, Prefs };
Hours.canPlay = () => true; Hours.guard = () => true;
// the room channel: presence and broadcast through the parent page, like the real one (no echo to the sender)
class FakeCh {
  constructor(topic, cfg) { this.topic = topic; this.key = cfg.config.presence.key; this.h = { presence: [], broadcast: {} }; this.open = false; }
  on(type, f, cb) { if (type === 'presence') this.h.presence.push(cb); else (this.h.broadcast[f.event] = this.h.broadcast[f.event] || []).push(cb); return this; }
  subscribe(cb) { this.open = true; parent.HUB.join(this); setTimeout(() => cb('SUBSCRIBED'), 0); return this; }
  async track(meta) { if (this.open) parent.HUB.track(this, JSON.stringify(meta)); }
  async untrack() { parent.HUB.untrack(this); }
  presenceState() { return JSON.parse(parent.HUB.state(this.topic)); }
  send(m) { if (this.open && !this.mute) parent.HUB.send(this, m.event, JSON.stringify(m.payload)); }
  close() { this.open = false; parent.HUB.leave(this); }
  _sync() { if (this.open && !this.deaf) for (const cb of this.h.presence) cb(); }
  _msg(ev, json) { if (this.open && !this.deaf) for (const cb of (this.h.broadcast[ev] || [])) cb({ payload: JSON.parse(json) }); }
}
T.stub = (name, uid, skew) => {
  Cloud.on = true; Cloud.user = { uid }; Cloud.profile = { displayName: name };
  Cloud.rpc = async (fn, a) => {
    parent.CALLS[fn] = (parent.CALLS[fn] || 0) + 1;
    if (fn === 'play_status') return { now: parent.SRV.now(), granted: 0, hours: false };
    if (fn === 'room_host') return parent.SRV.host(a.p_code, a.p_key);
    if (fn === 'room_close') return parent.SRV.close(a.p_code);
    const e = new Error('Could not find the function public.' + fn); e.code = 'PGRST202'; throw e;
  };
  Cloud.sb = { channel: (topic, cfg) => (T.ch = new FakeCh(topic, cfg)), removeChannel: async (ch) => ch.close() };
  Royale.clock = () => parent.SRV.clock();
  Royale.wall = () => parent.SRV.now() + skew;          // this computer's date is skew ms off the server's
  Royale.take({ on: true });                            // (the mode's day has come: the server's switch, see Royale.sw)
  T.render0 = App.render; App.render = () => {};        // (T.render0.call(T.App) draws a frame when a picture is wanted)
  Sound.on = false;
};
`;
once('if (Game.boot()) requestAnimationFrame(loop);', STUB + '\nwindow.BOOTED = Game.boot();');
fs.writeFileSync(GAME, s);

fs.writeFileSync(HOST, `<!doctype html><meta charset="utf-8"><title>Storm Royale: a room of test copies</title>
<body style="margin:0;background:#111">
<script>
// the pretend server: one clock for everything, the room's host, the room channel, and a count of every call made
window.CALLS = {};
window.SRV = { t: 1000000, base: 1796200000000, clock() { return this.t; }, now() { return this.base + this.t; }, hosts: {},
  host(code, key) { if (key && !this.hosts[code]) this.hosts[code] = key; return this.hosts[code] || null; }, close(code) { delete this.hosts[code]; return null; } };
window.HUB = { rooms: {}, q: [], lag: 60,
  room(t) { return this.rooms[t] || (this.rooms[t] = { chs: [], pres: {} }); },
  join(ch) { this.room(ch.topic).chs.push(ch); },
  track(ch, json) { this.room(ch.topic).pres[ch.key] = json; this.syncAll(ch.topic); },
  untrack(ch) { delete this.room(ch.topic).pres[ch.key]; this.syncAll(ch.topic); },
  leave(ch) { const r = this.room(ch.topic); r.chs = r.chs.filter((c) => c !== ch); delete r.pres[ch.key]; this.syncAll(ch.topic); },
  state(t) { const r = this.room(t), o = {}; for (const k in r.pres) o[k] = [JSON.parse(r.pres[k])]; return JSON.stringify(o); },
  syncAll(t) { this.q.push({ due: SRV.t + this.lag, f: () => { for (const c of this.room(t).chs.slice()) c._sync(); } }); },
  send(ch, ev, json) { for (const c of this.room(ch.topic).chs) if (c !== ch) this.q.push({ due: SRV.t + this.lag, f: () => c._msg(ev, json) }); },
  // a message that is not from the game it names, as a meddling room member could send (to all but one channel)
  inject(topic, ev, payload, except) { for (const c of this.room(topic).chs) if (c !== except) c._msg(ev, JSON.stringify(payload)); },
  pump() { const now = SRV.t, due = this.q.filter((m) => m.due <= now); this.q = this.q.filter((m) => m.due > now); for (const m of due) m.f(); }
};
window.F = [];
window.add = (n) => { const f = document.createElement('iframe'); f.src = '_t_royale.html?c=' + n + '&' + Date.now(); f.style.cssText = 'width:640px;height:400px;border:0'; document.body.appendChild(f); F.push(f); return f; };
</script>
<script src="tools/sim/royale_room_test.js"></script>
`);
console.log('wrote _t_royale.html and _t_royale_room.html: serve the folder, open _t_royale_room.html, then: await runAll()');
