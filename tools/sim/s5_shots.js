// One overview and one driving picture of every preview map, for checking
// them by eye, with the triangles each view draws. In a test copy of the
// game served by tools/serve.js (CLAUDE.md, "Test copies"; window.T needs
// Game, App, Preview, NEXT_LEVELS, CAR, THREE, Gfx, Autopilot, Prefs), after
// terrain_view.js:
//   for (const f of ['terrain_view.js', 's5_shots.js']) { const s = document.createElement('script'); s.src = '/tools/sim/' + f; document.head.appendChild(s); }
//   await S5S.run(0, 3, 'sheetA.jpg')     maps 0 to 3: <id>_over.jpg and <id>_drive.jpg each, and all eight on one sheet
//   await S5S.one(5, [0.2, 0.6, 0.8])     map 5 at those shares of its length: <id>_d20.jpg ...
// Pictures land in tools/shots/. The numbers are for the Low graphics
// setting (the scenery is thinned as it is there).
window.S5S = {
  // where each map's driving picture is taken, as a share of its length (a corner coming up, a surface, the roof)
  AT: { s6c1: 0.3, s6c2: 0.42, s6c3: 0.74, s6c4: 0.4, s6c5: 0.62, s6c6: 0.47, s6c7: 0.38, s6c8: 0.6, s6c9: 0.2, s6c10: 0.52, s6c11: 0.6, s6c12: 0.55, s6c13: 0.3, s6c14: 0.72, s6c15: 0.42, s6c16: 0.16 },
  /** the picture TV has just saved, small (TV.save keeps its own copy: drawing the game's canvas again later can show another frame) */
  grab(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(TV.last, 0, 0, w, h);
    return c;
  },
  hook() {
    if (TV.hooked) return;
    TV.hooked = true;
    TV.save = async function (name) {
      const A = T.App, r = A.renderer;
      r.setPixelRatio(1); r.setSize(this.W, this.H, false);
      A.camera.aspect = this.W / this.H; A.camera.updateProjectionMatrix();
      r.info.autoReset = true;
      A.render();
      const info = { calls: r.info.render.calls, tris: r.info.render.triangles };
      const c = document.createElement('canvas'); c.width = this.W; c.height = this.H;
      c.getContext('2d').drawImage(r.domElement, 0, 0);
      this.last = c;
      await fetch('/shot?name=' + encodeURIComponent(name), { method: 'POST', body: c.toDataURL('image/jpeg', 0.9) });
      return info;
    };
  },
  async run(from, to, sheet) {
    this.hook();
    T.Prefs.set('gfx', 'low');
    const out = [], thumbs = [];
    for (let k = from; k <= to; k++) {
      const lv = T.NEXT_LEVELS[k], o = TV.open(k);
      // (the overview from the air is taken with the haze pushed back: at the Low setting's distance it hides a long map)
      const fog = T.App.scene.fog, fn = fog.near, ff = fog.far;
      fog.near = 3000; fog.far = 9000;
      const a = await TV.over(lv.id + '_over.jpg'); thumbs.push(this.grab(640, 360));
      fog.near = fn; fog.far = ff;
      const b = await TV.at(o.length * (this.AT[lv.id] || 0.45), lv.id + '_drive.jpg'); thumbs.push(this.grab(640, 360));
      out.push(lv.id + ' len ' + o.length + ' over ' + a.tris + '/' + a.calls + ' drive ' + b.tris + '/' + b.calls);
    }
    if (sheet) {
      const c = document.createElement('canvas'); c.width = 1280; c.height = 360 * Math.ceil(thumbs.length / 2);
      const g = c.getContext('2d');
      thumbs.forEach((t, i) => g.drawImage(t, (i % 2) * 640, Math.floor(i / 2) * 360));
      await fetch('/shot?name=' + encodeURIComponent(sheet), { method: 'POST', body: c.toDataURL('image/jpeg', 0.88) });
    }
    return out;
  },
  async one(k, shares, opts) {
    this.hook();
    T.Prefs.set('gfx', 'low');
    const lv = T.NEXT_LEVELS[k], o = TV.open(k), out = [], thumbs = [];
    for (const s of shares) {
      const r = await TV.at(o.length * s, lv.id + '_d' + Math.round(s * 100) + '.jpg', opts); thumbs.push(this.grab(640, 360));
      out.push(Math.round(o.length * s) + ' m: ' + r.tris + '/' + r.calls);
    }
    const c = document.createElement('canvas'); c.width = 1280; c.height = 360 * Math.ceil(thumbs.length / 2);
    thumbs.forEach((t, i) => c.getContext('2d').drawImage(t, (i % 2) * 640, Math.floor(i / 2) * 360));
    await fetch('/shot?name=' + lv.id + '_views.jpg', { method: 'POST', body: c.toDataURL('image/jpeg', 0.88) });
    return out;
  }
};
