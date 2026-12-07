// The second sheet of matched views of the open-world city (after
// city_look.js): what the fourth pass worked on. Load it into a test copy
// after city_view.js, city_sheet.js and city_look.js:
//
//   await CL2.run('before', '/private/maps/', 'medium');       // -> tools/shots/look2_before_<k>.jpg
//   (a fresh page, then)  await CL2.run('after', '/private/maps_next3/', 'medium');
//   (and 'beforeL' / 'afterL' on 'low', views 0, 1, 4 and 7)
//   python -I tools/sim/look_sheet.py tools/shots out.jpg 2   // the pairs side by side
//
// The views stand at fixed map coordinates (heights are read from the ground):
// 0 a stand of conifers close to, 1 a fir from 60 m, 2 under a broadleaf
// crown looking up, 3 the high school's front, 4 a shop street (Willamette),
// 5 a block of flats, 6 a pole and its wires against the sky, 7 a wide view
// with the sky, 8 a porch on a slope.
window.CL2 = {
  W: 1280, H: 720,
  NAMES: ['conifers, close', 'a fir from 60 m', 'under a broadleaf crown', 'the high school, front', 'a shop street', 'a block of flats', 'a pole and wires', 'a wide view, the sky', 'a porch on a slope'],
  // [camera x, z, height over the ground there, look x, z, height over the ground there, field of view]
  AT: [
    [531, -562, 1.9, 531, -618, 7, 66],
    [558, 342, 1.9, 538, 399, 16, 50],
    [349.6, -135.6, 1.5, 347.2, -138.6, 12, 75],
    [-178, 440, 1.9, -184, 411, 4.2, 70],
    [135.2, -295, 1.8, 148.1, -285.9, 2.5, 66],
    [-466, 580, 1.9, -461, 620, 6, 66],
    [181, -233, 1.7, 186.1, -240.2, 10.5, 62],
    [-120, 250, 2.2, -300, -700, 60, 62],
    [649, -536, 1.7, 662, -542.5, 2.2, 60]
  ],
  views() {
    const c = T.City.cur, H = (x, z) => c.Hs(x, z);
    return this.AT.map((a, k) => ({ name: this.NAMES[k], pos: [a[0], H(a[0], a[1]) + a[2], a[1]], look: [a[3], H(a[3], a[4]) + a[5], a[4]], fov: a[6] }));
  },
  /** every view, saved as look2_<tag>_<k>.jpg; `only` (a list of view numbers) to draw some; `at` (a list like AT's rows) to try other views */
  async run(tag, dir, preset, only, at) {
    await CL.open(dir, preset);
    const keep = this.AT; if (at) this.AT = at;
    const V = this.views(), out = []; this.AT = keep;
    for (let k = 0; k < V.length; k++) {
      if (only && only.indexOf(k) < 0) continue;
      for (let q = 0; q < 2; q++) CL.render(V[k], this.W, this.H);        // (twice: the shadow map follows the light's new aim)
      const o = CL.render(V[k], this.W, this.H);
      o.ok = await CL.save('look2_' + tag + '_' + k + '.jpg', this.W, this.H);
      out.push(o);
    }
    return out;
  },
  /** the frame's cost over the fourteen street-level views the README's table uses (city_sheet's seven and city_look's seven) */
  cost() { return CL.cost(); },
  /** megabytes of texture the scene holds on the card (every picture any material in the scene uses, 4 bytes a pixel, a third more with mipmaps) */
  texMB() {
    const seen = new Set(); let b = 0;
    const take = (t) => { if (!t || !t.isTexture || seen.has(t.uuid) || !t.image) return; seen.add(t.uuid); const w = t.image.width || t.image.videoWidth || 0, h = t.image.height || 0; b += w * h * 4 * (t.generateMipmaps || (t.mipmaps && t.mipmaps.length > 1) ? 4 / 3 : 1); };
    T.App.scene.traverse((o) => { for (const m of [].concat(o.material || [], o.customDepthMaterial || [])) { for (const k in m) take(m[k]); if (m.uniforms) for (const k in m.uniforms) take(m.uniforms[k].value); } });
    return { textures: seen.size, mb: +(b / 1048576).toFixed(1) };
  },
  /** a hash of everything the car can touch: the round posts, the walls' solids, the physics triangles (the same before and after a change of looks) */
  physHash() {
    const c = T.City.cur; let h = 2166136261 >>> 0, n = 0;
    const add = (v) => { const q = Math.round(v * 1000) | 0; h ^= q & 255; h = Math.imul(h, 16777619) >>> 0; h ^= (q >> 8) & 255; h = Math.imul(h, 16777619) >>> 0; h ^= (q >> 16) & 255; h = Math.imul(h, 16777619) >>> 0; n++; };
    for (const p of c.posts) { add(p.x); add(p.z); add(p.r); add(p.y0); add(p.y1); }
    const walk = (o) => { if (typeof o === 'number') add(o); else if (o && typeof o === 'object') { if (ArrayBuffer.isView(o) || Array.isArray(o)) for (let k = 0; k < o.length; k++) walk(o[k]); else for (const k of Object.keys(o).sort()) walk(o[k]); } };
    walk(c.solids); walk(c.phys);
    return { posts: c.posts.length, solids: c.solids.length, numbers: n, hash: h.toString(16) };
  }
};
