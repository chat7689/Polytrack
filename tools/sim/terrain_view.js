// Pictures of a map on real ground, for checking it by eye. Load it into a
// test copy of the game in the browser (it needs window.T with Game, App,
// Preview, CAR, THREE, Gfx: see CLAUDE.md, "Test copies"), served by
// tools/serve.js:
//   const s = document.createElement('script'); s.src = '/tools/sim/terrain_view.js'; document.head.appendChild(s);
//   TV.open(0)                       preview map 0, loaded and ready
//   TV.at(300, 'a.jpg')              the car set on the road 300 m along, seen from the chase camera's place
//   TV.at(300, 'b.jpg', { back: 30, up: 14, side: -20 })   from further off
//   TV.from([x, y, z], [x, y, z], 'c.jpg')                 any eye and target
//   TV.over('d.jpg')                 the whole mountain from the air
//   TV.drive(5)                      the test driver for 5 s of game time (TV.auto(true) first)
// Each picture is saved into tools/shots/ and the call returns the frame's
// draw calls and triangles.
window.TV = {
  W: 1280, H: 720,
  open(k) {
    T.Preview.ensure(k || 0);
    T.Game.startLevel(T.Preview.index(k || 0));
    this.F = [];
    let cum = 0, prev = null;
    for (const st of T.Game.data[T.Preview.index(k || 0)].strips) for (const f of st.frames) {
      if (prev) cum += Math.hypot(f.p[0] - prev[0], f.p[1] - prev[1], f.p[2] - prev[2]);
      prev = f.p;
      this.F.push({ p: f.p, y: f.y, cum });
    }
    return { length: Math.round(cum), course: T.Game.course.groundTris, props: T.Game.course.props };
  },
  frameAt(d) { let b = this.F[0]; for (const f of this.F) if (Math.abs(f.cum - d) < Math.abs(b.cum - d)) b = f; return b; },
  async save(name) {
    const A = T.App, r = A.renderer;
    r.setPixelRatio(1); r.setSize(this.W, this.H, false);
    A.camera.aspect = this.W / this.H; A.camera.updateProjectionMatrix();
    r.info.autoReset = true;
    A.render();
    const info = { calls: r.info.render.calls, tris: r.info.render.triangles };
    const c = document.createElement('canvas'); c.width = this.W; c.height = this.H;
    c.getContext('2d').drawImage(r.domElement, 0, 0);
    await fetch('/shot?name=' + encodeURIComponent(name), { method: 'POST', body: c.toDataURL('image/jpeg', 0.9) });
    return info;
  },
  from(eye, look, name, fov) {
    const cam = T.App.camera;
    cam.position.set(eye[0], eye[1], eye[2]); cam.fov = fov || 62; cam.lookAt(look[0], look[1], look[2]);
    T.App.aimLight(new T.THREE.Vector3(look[0], look[1], look[2]));
    return this.save(name);
  },
  /** the car on the road d metres along; the camera back metres behind it, up above it, side to its left */
  at(d, name, o) {
    o = Object.assign({ back: 8.5, up: 3.4, side: 0, ahead: 14, fov: 62 }, o);
    const f = this.frameAt(d), g = T.Game, fx = Math.sin(f.y), fz = Math.cos(f.y), lx = Math.cos(f.y), lz = -Math.sin(f.y);
    g.car.place(new T.THREE.Vector3(f.p[0], f.p[1] + T.CAR.comHeight + 0.02, f.p[2]), f.y);
    g.car.syncMesh(0);
    return this.from([f.p[0] - fx * o.back + lx * o.side, f.p[1] + o.up, f.p[2] - fz * o.back + lz * o.side], [f.p[0] + fx * o.ahead, f.p[1] + 1, f.p[2] + fz * o.ahead], name, o.fov);
  },
  over(name, ang, dist, height) {
    const c = T.Game.course, a = ang === undefined ? 0.6 : ang, r = dist || c.extent * 1.5;
    let y = 0; for (const f of this.F) y += f.p[1] / this.F.length;
    return this.from([c.center.x + Math.sin(a) * r, y + (height || r * 0.55), c.center.z + Math.cos(a) * r], [c.center.x, y, c.center.z], name, 50);
  },
  auto(on) { T.Autopilot.on = !!on; if (on) T.Autopilot.prepare(T.Game.data[T.Game.levelIndex]); },
  /** the game stepped by hand for sec seconds (the browser pane hardly runs frames by itself) */
  drive(sec) {
    const g = T.Game;
    for (let k = 0; k < Math.round(sec * 60); k++) g.frame(1 / 60);
    return { state: g.state, time: +(g.time || 0).toFixed(2), speed: +g.car.speed.toFixed(1), pos: g.car.pos.toArray().map((v) => +v.toFixed(1)) };
  }
};
