// Writes a TEST COPY of the game next to index.html (see CLAUDE.md "Test copies
// of the game"): the backend switched off before anything starts, the opening
// hours and the updater out of the way, and the game's parts on window.T for
// the view tools (city_view.js, zfight.js...).
//
//   node tools/sim/testcopy.js [name]        -> _t_<name>.html  (default: city)
//
// Delete the copy before committing (`_t_*.html` must never be in the repo).
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..');
let s = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const rep = (a, b) => { const n = s.split(a).length - 1; if (n !== 1) throw new Error('expected one match, found ' + n + ': ' + a.slice(0, 60)); s = s.replace(a, () => b); };
// nothing may reach the real server: off, and pointed nowhere
rep("const SUPABASE = {\n  enabled: true,\n  url: 'https://tkjiivodmmjeruhxspcz.supabase.co',", "const SUPABASE = {\n  enabled: false,\n  url: 'http://127.0.0.1:9',");
rep('    Updater.start();', '');
rep('    if (Game.boot()) requestAnimationFrame(loop);',
  '    Hours.canPlay = () => true; Hours.guard = () => true;\n' +
  '    window.T = { Game, UI, App, Landmarks, Preview, LEVELS, City, Eye, Gfx, CAR, Input, THREE, Prefs, Looks: (typeof Looks !== "undefined" ? Looks : null) };\n' +
  '    if (Game.boot()) requestAnimationFrame(loop);');
const out = path.join(root, '_t_' + (process.argv[2] || 'city') + '.html');
fs.writeFileSync(out, s);
console.log('wrote', out);
