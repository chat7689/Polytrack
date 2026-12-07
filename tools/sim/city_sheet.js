// A contact sheet of the open-world city: the same eight views every time, on
// one picture, so one stage of work can be compared with the last. Load it
// into a test copy after city_view.js (node tools/sim/testcopy.js; the copy is
// served by tools/serve.js):
//
//   await CV.open();                       // (CV.dir = '/private/maps_next/' first, to look at another folder)
//   await CS.sheet('eug_stage_sheet.jpg'); // -> tools/shots/, and the draw calls and triangles of each view
//   await CS.one(3, 'x.jpg')               // one of the views, full size
//
// The views: 0 the high school's front from East 19th Avenue, 1 the track and
// field, 2 Amazon Pool, 3 a College Hill street looking downhill (east),
// 4 Willamette Street's shops, 5 Hilyard Street, 6 south towards Spencer
// Butte from over the school's fields, 7 the whole map from above.
window.CS = {
  views() {
    const c = T.City.cur, B = c.box, H = (x, z) => c.Hs(x, z);
    const place = (re) => c.places.find((p) => re.test(p.name)) || { x: 0, z: 0 };
    const spot = (re, f, byZ) => { const L = c.spots.filter((s) => re.test(s.name)).sort((a, b) => (byZ ? a.z - b.z : b.x - a.x)); return L[Math.max(0, Math.min(L.length - 1, Math.round(f * (L.length - 1))))] || c.spots[0]; };
    const eye = (s, back, up, ahead, side) => { const sx = Math.sin(s.heading), sz = Math.cos(s.heading), x = s.x - sx * back + sz * (side || 0), z = s.z - sz * back - sx * (side || 0); return { pos: [x, H(x, z) + up, z], look: [s.x + sx * ahead, H(s.x + sx * ahead, s.z + sz * ahead) + 1.5, s.z + sz * ahead] }; };
    const sch = place(/^South Eugene High School$/), pool = place(/Amazon Pool/);
    const track = c.areas.filter((a) => a.k === 'track').sort((a, b) => b.P.length - a.P.length)[0];
    let tx = 0, tz = 0; if (track) { for (const p of track.P) { tx += p.x; tz += p.z; } tx /= track.P.length; tz /= track.P.length; }
    const s19 = c.spawn;
    const v = [];
    v.push({ name: 'school front (E 19th)', pos: [s19.x + 28, H(s19.x + 28, s19.z + 6) + 2.4, s19.z + 6], look: [sch.x, H(sch.x, sch.z) + 5, sch.z], fov: 62 });
    v.push({ name: 'track and field', pos: [tx + 60, H(tx, tz) + 38, tz + 95], look: [tx, H(tx, tz), tz], fov: 55 });
    v.push({ name: 'Amazon Pool', pos: [pool.x + 45, H(pool.x, pool.z) + 16, pool.z + 60], look: [pool.x, H(pool.x, pool.z) + 2, pool.z], fov: 55 });
    { const s = spot(/23rd Avenue/, 0.06); const h = Math.PI * 1.5; v.push(Object.assign({ name: 'College Hill, looking east' }, eye({ x: s.x, z: s.z, heading: h }, 7, 2.6, 60), { fov: 62 })); }
    { const s = spot(/^Willamette Street/, 0.45, true); v.push(Object.assign({ name: 'Willamette Street' }, eye({ x: s.x, z: s.z, heading: 0 }, 7, 2.6, 60, -2), { fov: 62 })); }
    { const s = spot(/^Hilyard Street/, 0.6, true); v.push(Object.assign({ name: 'Hilyard Street' }, eye({ x: s.x, z: s.z, heading: Math.PI }, 7, 2.6, 60, 2), { fov: 62 })); }
    v.push({ name: 'south to Spencer Butte', pos: [tx, H(tx, tz) + 9, tz + 120], look: [tx - 250, H(tx, tz) + 30, tz - 2000], fov: 50 });
    v.push({ name: 'from above', top: true });
    return v;
  },
  render(v, w, h) {
    const A = T.App, cam = A.camera, sc = A.scene, c = T.City.cur;
    A.renderer.setPixelRatio(1); A.renderer.setSize(w, h, false);
    const keep = { near: sc.fog.near, far: sc.fog.far, cfar: cam.far, fov: cam.fov, aspect: cam.aspect, pos: cam.position.clone(), q: cam.quaternion.clone(), up: cam.up.clone() };
    cam.aspect = w / h;
    if (v.top) {
      const B = c.box, cx = (B.x0 + B.x1) / 2, cz = (B.z0 + B.z1) / 2;
      sc.fog.near = 1e5; sc.fog.far = 2e5; cam.far = 6000; cam.fov = 50; cam.up.set(0, 0, 1);
      cam.position.set(cx, 1750, cz); cam.lookAt(cx, 0, cz);
      cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      c.cull(cam.position, 1e5, 1e5);
    } else {
      cam.fov = v.fov || 55; cam.up.set(0, 1, 0);
      cam.position.set(v.pos[0], v.pos[1], v.pos[2]); cam.lookAt(v.look[0], v.look[1], v.look[2]);
      cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      c.cull(cam.position, sc.fog.far, [180, 300, 440][T.Gfx.get('dist')] || 300);
    }
    if (c.frame) c.frame(cam);
    if (A.sky) A.sky.position.copy(cam.position);
    if (A.floor) A.floor.position.set(cam.position.x, A.floor.position.y, cam.position.z);
    A.aimLight(new T.THREE.Vector3(v.top ? cam.position.x : v.look[0], 0, v.top ? cam.position.z : v.look[2]));
    A.renderer.render(sc, cam);
    const i = A.renderer.info.render, out = { name: v.name, calls: i.calls, tris: i.triangles };
    sc.fog.near = keep.near; sc.fog.far = keep.far; cam.far = keep.cfar; cam.fov = keep.fov; cam.aspect = keep.aspect; cam.up.copy(keep.up); cam.position.copy(keep.pos); cam.quaternion.copy(keep.q); cam.updateProjectionMatrix();
    return out;
  },
  async post(cv, name, q) { const r = await fetch('/shot?name=' + name, { method: 'POST', body: cv.toDataURL('image/jpeg', q || 0.86) }); return r.ok; },
  /** all eight on one picture (4 x 2), each cw x ch */
  async sheet(name, cw, ch) {
    cw = cw || 640; ch = ch || 360;
    const V = this.views(), sheet = document.createElement('canvas'), g = sheet.getContext('2d'), stats = [];
    sheet.width = cw * 4; sheet.height = ch * 2;
    for (let k = 0; k < V.length; k++) {
      stats.push(this.render(V[k], cw, ch));
      g.drawImage(T.App.renderer.domElement, 0, 0, cw, ch, (k % 4) * cw, Math.floor(k / 4) * ch, cw, ch);
      g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect((k % 4) * cw, Math.floor(k / 4) * ch, 8 + V[k].name.length * 7.2, 20);
      g.fillStyle = '#fff'; g.font = '13px sans-serif'; g.fillText(V[k].name, (k % 4) * cw + 5, Math.floor(k / 4) * ch + 14);
    }
    const ok = await this.post(sheet, name);
    return { ok, stats };
  },
  async one(k, name, w, h) {
    const V = this.views(), out = this.render(V[k], w || 1280, h || 720), c2 = document.createElement('canvas');
    c2.width = w || 1280; c2.height = h || 720; c2.getContext('2d').drawImage(T.App.renderer.domElement, 0, 0);
    out.ok = await this.post(c2, name, 0.9);
    return out;
  },
  /** the frame's cost at each street-level view, as the game would draw it (the scenery setting as it is now) */
  cost() { return this.views().filter((v) => !v.top).map((v) => this.render(v, 1280, 720)); },
  /** how much texture memory the city's pictures take, in MB (with their smaller copies) */
  texMB() { const seen = new Set(); let b = 0; T.City.cur.root.traverse((o) => { const m = o.material && o.material.map; if (m && m.image && !seen.has(m.uuid)) { seen.add(m.uuid); b += (m.image.width || 0) * (m.image.height || 0) * 4 * 1.333; } }); return +(b / 1048576).toFixed(1); }
};
