// Several pictures of one preview map in one call, for checking its scenery
// by eye. In a test copy of the game (CLAUDE.md, "Test copies"; window.T as
// for terrain_view.js, plus Prefs), after terrain_view.js:
//   await SH(0, 'a1_', [{ n: 'over', over: [-1.2, 520, 260], far: 1 }, { n: 'd200', at: 200 }, { n: 'x', from: [x, y, z], look: [x, y, z] }])
// over: [angle, distance, height] as TV.over; far: the haze pushed back for
// that picture; at: metres along the road (o: TV.at's options). Pictures land
// in tools/shots/<prefix><n>.jpg; it returns each one's triangles/draw calls
// (the Low graphics setting).
//   ZF5(0)      the flicker scan for a map's Scene5 mesh (zfight.js reads only
//               Landmarks' pieces): pairs of faces of different colours lying
//               in one plane (within 4 cm, either way round: the mesh is drawn
//               double-sided) and overlapping. Returns how many, and where.
window.ZF5 = (k) => {
  TV.open(k);
  let mesh = null;
  T.Game.course.root.traverse((m) => { if (m.isMesh && m.material === T.Scene5.mat) mesh = m; });
  if (!mesh) return 'no Scene5 mesh';
  const P = mesh.geometry.attributes.position.array, C = mesh.geometry.attributes.color.array, n = P.length / 9, tris = [], cells = new Map();
  for (let i = 0; i < n; i++) {
    const a = [P[i * 9], P[i * 9 + 1], P[i * 9 + 2]], b = [P[i * 9 + 3], P[i * 9 + 4], P[i * 9 + 5]], c = [P[i * 9 + 6], P[i * 9 + 7], P[i * 9 + 8]];
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-4) continue;
    nx /= l; ny /= l; nz /= l;
    const t = { a, b, c, n: [nx, ny, nz], m: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], col: [C[i * 9], C[i * 9 + 1], C[i * 9 + 2]], area: l / 2 };
    tris.push(t);
    const key = Math.floor(t.m[0] / 6) + ',' + Math.floor(t.m[1] / 6) + ',' + Math.floor(t.m[2] / 6);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(t);
  }
  const inTri = (p, t) => {
    // p inside triangle t, both taken in t's plane
    const v0 = [t.c[0] - t.a[0], t.c[1] - t.a[1], t.c[2] - t.a[2]], v1 = [t.b[0] - t.a[0], t.b[1] - t.a[1], t.b[2] - t.a[2]], v2 = [p[0] - t.a[0], p[1] - t.a[1], p[2] - t.a[2]];
    const d = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], d00 = d(v0, v0), d01 = d(v0, v1), d02 = d(v0, v2), d11 = d(v1, v1), d12 = d(v1, v2), inv = 1 / (d00 * d11 - d01 * d01 || 1e-9);
    const u = (d11 * d02 - d01 * d12) * inv, v = (d00 * d12 - d01 * d02) * inv;
    return u > 0.02 && v > 0.02 && u + v < 0.98;
  };
  const hits = [];
  for (const t of tris) {
    const ci = Math.floor(t.m[0] / 6), cj = Math.floor(t.m[1] / 6), ck = Math.floor(t.m[2] / 6);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (let kk = ck - 1; kk <= ck + 1; kk++) {
      for (const u of cells.get(i + ',' + j + ',' + kk) || []) {
        if (u === t || Math.abs(t.col[0] - u.col[0]) + Math.abs(t.col[1] - u.col[1]) + Math.abs(t.col[2] - u.col[2]) < 0.03) continue;
        if (Math.abs(t.n[0] * u.n[0] + t.n[1] * u.n[1] + t.n[2] * u.n[2]) < 0.999) continue;
        if (Math.abs(t.n[0] * (u.m[0] - t.a[0]) + t.n[1] * (u.m[1] - t.a[1]) + t.n[2] * (u.m[2] - t.a[2])) > 0.04) continue;
        if (inTri(u.m, t) || inTri(u.a, t) || inTri(u.b, t) || inTri(u.c, t)) { hits.push(t.m.map((v) => Math.round(v)).join(',')); if (window.ZF5_detail && window.ZF5_detail.length < 8) window.ZF5_detail.push({ at: t.m.map((v) => +v.toFixed(2)), n: t.n.map((v) => +v.toFixed(2)), col: t.col.map((v) => +v.toFixed(2)), other: u.m.map((v) => +v.toFixed(2)), ocol: u.col.map((v) => +v.toFixed(2)), area: +t.area.toFixed(2), oarea: +u.area.toFixed(2) }); }
      }
    }
  }
  return { tris: n, pairs: hits.length, where: [...new Set(hits)].slice(0, 12) };
};
//   await SHEET(0, 3, 'sceneA.jpg')   maps 0 to 3, each from the air and at 15, 40, 65 and 90% of its length
//               (f_<id>_over.jpg, f_<id>_d15.jpg ...), all on one sheet; returns each map's most
//               triangles and draw calls among its driving pictures (the Low setting)
window.SHEET = async (from, to, sheet) => {
  T.Prefs.set('gfx', 'low');
  const out = [], thumbs = [], fog = T.App.scene.fog;
  const grab = async (fn) => {
    // (the thumbnail is copied at the moment TV sends its picture off: later the frame may be gone from the canvas, or the game's own loop may have drawn another view over it)
    const r = T.App.renderer, send = window.fetch, c = document.createElement('canvas'), g2 = c.getContext('2d');
    c.width = 512; c.height = 288;
    window.fetch = function (u) { if (String(u).indexOf('/shot') >= 0) g2.drawImage(r.domElement, 0, 0, 512, 288); return send.apply(this, arguments); };
    let res;
    try { res = await fn(); } finally { window.fetch = send; }
    thumbs.push(c);
    return res;
  };
  // (from may be a list of maps instead: SHEET([2, 8, 10], 0, 'x.jpg'))
  const list = Array.isArray(from) ? from : Array.from({ length: to - from + 1 }, (v, i) => from + i);
  for (const k of list) {
    const lv = T.NEXT_LEVELS[k], o = TV.open(k), fn = fog.near, ff = fog.far, cf = T.App.camera.far;
    fog.near = 2000; fog.far = 6000; T.App.camera.far = 6000; T.App.camera.updateProjectionMatrix();
    await grab(() => TV.over('f_' + lv.id + '_over.jpg'));
    fog.near = fn; fog.far = ff; T.App.camera.far = cf; T.App.camera.updateProjectionMatrix();
    let mt = 0, mc = 0;
    for (const p of [15, 40, 65, 90]) { const r = await grab(() => TV.at(o.length * p / 100, 'f_' + lv.id + '_d' + p + '.jpg')); mt = Math.max(mt, r.tris); mc = Math.max(mc, r.calls); }
    out.push(lv.id + ' ' + mt + ' tris ' + mc + ' calls');
  }
  const c = document.createElement('canvas'); c.width = 512 * 5; c.height = 288 * list.length;
  const g = c.getContext('2d');
  thumbs.forEach((t, i) => g.drawImage(t, (i % 5) * 512, Math.floor(i / 5) * 288));
  await fetch('/shot?name=' + encodeURIComponent(sheet), { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return out.join('\n');
};
window.SH = async (k, pre, list) => {
  T.Prefs.set('gfx', 'low');
  const o = TV.open(k), out = [JSON.stringify(o)];
  const fog = T.App.scene.fog, fn = fog.near, ff = fog.far, cf = T.App.camera.far;
  for (const it of list) {
    if (it.far) { fog.near = 2000; fog.far = 6000; T.App.camera.far = 6000; T.App.camera.updateProjectionMatrix(); }
    let r;
    if (it.over) r = await TV.over(pre + it.n + '.jpg', it.over[0], it.over[1], it.over[2]);
    else if (it.from) r = await TV.from(it.from, it.look, pre + it.n + '.jpg', it.fov);
    else r = await TV.at(it.at, pre + it.n + '.jpg', it.o);
    fog.near = fn; fog.far = ff; T.App.camera.far = cf; T.App.camera.updateProjectionMatrix();
    out.push(it.n + ' ' + r.tris + '/' + r.calls);
  }
  return out.join(' | ');
};
