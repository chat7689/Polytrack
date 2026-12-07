// Matched street-level views of the open-world city, for a before/after sheet
// of how it LOOKS (trees, walls, the ground close up). Load into a test copy
// after city_view.js (node tools/sim/testcopy.js; served by tools/serve.js
// with the private folder as its fourth argument):
//
//   await CL.run('before', '/private/maps/', 'medium');        // -> tools/shots/look_before_<k>.jpg
//   (a fresh page, then)  await CL.run('after', '/private/maps_next2/', 'medium');
//   python -I tools/sim/look_sheet.py tools/shots out.jpg      // the pairs side by side
//
// The views stand at fixed map coordinates (the streets do not move between
// two builds of the map): 0 a residential street under trees, 1 a stand of
// conifers, 2 the high school, 3 the shops on Willamette, 4 a house wall close
// up, 5 the ground at a kerb, 6 a street of houses seen across a lawn.
window.CL = {
  W: 1280, H: 720,
  views() {
    const c = T.City.cur, H = (x, z) => c.Hs(x, z);
    const eye = (x, z, heading, back, up, ahead, side, lookUp) => { const sx = Math.sin(heading), sz = Math.cos(heading), ex = x - sx * back + sz * (side || 0), ez = z - sz * back - sx * (side || 0); return { pos: [ex, H(ex, ez) + up, ez], look: [x + sx * ahead, H(x + sx * ahead, z + sz * ahead) + (lookUp === undefined ? 1.5 : lookUp), z + sz * ahead] }; };
    const near = (x, z) => { let b = null, bd = 1e9; for (const s of c.spots) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; b = s; } } return b; };
    const place = (re) => c.places.find((p) => re.test(p.name)) || { x: 0, z: 0 };
    const v = [];
    { const s = near(543, 92); v.push(Object.assign({ name: 'a residential street (W 22nd Ave)' }, eye(s.x, s.z, Math.PI / 2, 6, 1.9, 50), { fov: 62 })); }
    { const s = near(531, -568); v.push(Object.assign({ name: 'conifers (Charnelton St)' }, eye(s.x, s.z, Math.PI, 6, 1.9, 50, 0, 6), { fov: 66 })); }
    v.push({ name: 'the high school', pos: [-190, H(-190, 455) + 2.2, 455], look: [-150, H(-150, 380) + 6, 380], fov: 62 });
    { const s = near(150, -460); v.push({ name: 'shops (Willamette St)', pos: [s.x, H(s.x, s.z - 6) + 2.2, s.z - 6], look: [170, H(170, -430) + 3, -430], fov: 62 }); }
    {
      // a house's front wall, from the garden: the house whose front is nearest (31, -125)
      let b = null, bd = 1e9; for (const q of c.buildings) { if (q.k !== 'h' || !(q.front >= 0)) continue; const d = Math.hypot(q.cx - 31, q.cz + 119); if (d < bd) { bd = d; b = q; } }
      const P = b.P, p = P[b.front], q = P[(b.front + 1) % P.length], L = Math.hypot(q.x - p.x, q.z - p.z), mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2;
      let nx = (q.z - p.z) / L, nz = -(q.x - p.x) / L; if ((mx - b.cx) * nx + (mz - b.cz) * nz < 0) { nx = -nx; nz = -nz; }
      const ex = mx + nx * 7.5 - nz * 4.5, ez = mz + nz * 7.5 + nx * 4.5;
      v.push({ name: 'a house wall, close', pos: [ex, H(ex, ez) + 1.7, ez], look: [mx, b.yf + 1.9, mz], fov: 58 });
    }
    { const s = near(543, 92), hw = (s.E && s.E.hw) || 4.75; v.push({ name: 'the ground at a kerb', pos: [s.x, H(s.x, s.z - hw + 1.3) + 0.55, s.z - hw + 1.3], look: [s.x + 6, H(s.x + 6, s.z - hw - 0.9) + 0.05, s.z - hw - 0.9], fov: 58 }); }
    { const s = near(418, -331); v.push(Object.assign({ name: 'houses and gardens (Olive St)' }, eye(s.x, s.z, Math.PI, 6, 1.9, 50), { fov: 62 })); }
    return v;
  },
  render(v, w, h) {
    const A = T.App, cam = A.camera, sc = A.scene, c = T.City.cur;
    A.renderer.setPixelRatio(1); A.renderer.setSize(w, h, false);
    const keep = { fov: cam.fov, aspect: cam.aspect, pos: cam.position.clone(), q: cam.quaternion.clone() };
    cam.aspect = w / h; cam.fov = v.fov || 55; cam.up.set(0, 1, 0);
    cam.position.set(v.pos[0], v.pos[1], v.pos[2]); cam.lookAt(v.look[0], v.look[1], v.look[2]);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    c.cull(cam.position, sc.fog.far, [180, 300, 440][T.Gfx.get('dist')] || 300);
    if (c.frame) c.frame(cam);
    if (A.sky) A.sky.position.copy(cam.position);
    if (A.floor) A.floor.position.set(cam.position.x, A.floor.position.y, cam.position.z);
    A.aimLight(new T.THREE.Vector3(v.look[0], 0, v.look[2]));
    A.renderer.render(sc, cam);
    const i = A.renderer.info.render, out = { name: v.name, calls: i.calls, tris: i.triangles };
    cam.fov = keep.fov; cam.aspect = keep.aspect; cam.position.copy(keep.pos); cam.quaternion.copy(keep.q); cam.updateProjectionMatrix();
    return out;
  },
  async save(name, w, h) {
    const c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
    c2.getContext('2d').drawImage(T.App.renderer.domElement, 0, 0, w, h);
    return (await fetch('/shot?name=' + name, { method: 'POST', body: c2.toDataURL('image/jpeg', 0.9) })).ok;
  },
  async open(dir, preset) {
    if (!T.City.cur) { T.Gfx.setPreset(preset || 'medium'); CV.dir = dir; await CV.open(); }
    // (the ground's sharper pictures arrive after the build: wait for them)
    const c = T.City.cur, n = c.tier ? c.tier.n * c.tier.n : 0;
    for (let k = 0; k < 100 && c.photoLoaded !== undefined && c.photoLoaded < n; k++) await new Promise((r) => setTimeout(r, 200));
    return c.stats;
  },
  /** every view, saved as look_<tag>_<k>.jpg; `only` (a list of view numbers) to draw some */
  async run(tag, dir, preset, only) {
    await this.open(dir, preset);
    const V = this.views(), out = [];
    for (let k = 0; k < V.length; k++) {
      if (only && only.indexOf(k) < 0) continue;
      for (let q = 0; q < 2; q++) this.render(V[k], this.W, this.H);        // (twice: the shadow map follows the light's new aim)
      const o = this.render(V[k], this.W, this.H);
      o.ok = await this.save('look_' + tag + '_' + k + '.jpg', this.W, this.H);
      out.push(o);
    }
    return out;
  },
  /** the frame's cost at the street-level views of the contact sheet (city_sheet.js) and of this one */
  cost() {
    const V = (window.CS ? CS.views().filter((v) => !v.top) : []).concat(this.views());
    const L = V.map((v) => this.render(v, 1280, 720));
    const avg = (f) => Math.round(L.reduce((s, o) => s + f(o), 0) / L.length);
    return { n: L.length, calls: avg((o) => o.calls), tris: avg((o) => o.tris), maxCalls: Math.max.apply(null, L.map((o) => o.calls)), maxTris: Math.max.apply(null, L.map((o) => o.tris)), each: L.map((o) => [o.name, o.calls, o.tris]) };
  }
};
