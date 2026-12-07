# Map tools (run with Node; not part of the game)

`npm i three@0.128.0` in this folder first. Everything loads the real physics,
track builder and maps straight out of `../../index.html`.

- `node check_next.js [s3c1 ...] [quick]` — next season's maps: layout problems
  (roads touching, a road buried under another's earth bank, crossings without
  a bridge) and the test driver at several levels (finish, time, checkpoints,
  roll, scraping, landings).
- `node plan.js s3c7` — where a map's road goes, and where it crosses itself.
- `node dbg.js s3c6 600 800` — the test driver's trace between two distances.
- `node gen_rules2.js [seasonOnly]` — the server's map rules (start, finish,
  checkpoints, fastest believable time) for `supabase/schema.sql`. Run it when
  maps are released or changed; dailies are generated through 2027-12-31.
- `node walls.js [s3c5 ...]` — maps with steep banks: off-centre, weaving and
  slow test drivers through them, counting pops (the car leaving the deck on a
  bank), scrapes and failures.
- `NEXT=1 node edges.js` — every map with drivers hugging either edge (compare
  with `node edges.js`, the live season, for a baseline).
- `node run.js s3c6 '[{"aggr":1.15,"lane":0.8}]'` — one map, chosen drivers.
- `node trace.js s3c5 '{"aggr":1,"lane":0.6}' 560 640` — a trace (speed,
  height, lane, wheel compression and loads) between two distances.
- `node where.js s3c6 x,y,z` — which part of the road a world position is
  next to; `node frames.js s3c6 400 470` — the road's frames between two
  distances; `node high_corners.js` — tight corners high above the ground;
  `node crossings.js` — any road passing over or under another (the user
  doesn't want any).
- `node live_sum.js` — the live season's test-driver total, for comparison.
- `node economy.js [before|after]` — the credit economy over a ten-day season for four kinds of
  player (a casual, a regular, a grinder, a top-three driver who wins a pot): what each earns and
  from where, free boxes and what they hold, Race Pass tier, driver level, what the credits buy,
  and whether any way of buying and selling makes credits (exit code 1 if one does). The numbers
  are copied from `supabase/schema.sql` by hand: change them here when a rule changes there.
  `cd ../db && node economy.test.mjs` checks the same rules in the database, and that the game's
  list of Season 5 items (`S5_ITEMS` in index.html) matches the server's.
- `node jumpwall.js [s5c10]` — falls short of every jump on purpose (coasting
  off each takeoff at speeds from far too slow to just enough, middle and both
  sides) and checks the car never travels inside the landing deck or its beam.
  Maps with `legacyHull` (the live season, until it closes) are skipped unless
  named.
- `VARIANT=... node variant.js s4m1,s4m12` with `SRC=` pointing at a copy of
  index.html — the test driver on chosen maps against a changed copy, to find
  which change moves a time.
- `node eye_check.js [days]` — Eye of the Storm (needs the private map files):
  the places table in schema.sql is this map's, every eye stands on a street
  clear of buildings and trees, whole runs driven by a careful and a brisk
  driver for today's and the following days' eyes (how many eyes each
  reaches), the server's bounds on those runs, and the put-back rule (never
  nearer the eye). Writes `tools/db/eye_runs.json` for `eye.test.mjs`.
  `eye_places.js` makes the places and leg times (`eye_places.sql`, pasted
  into schema.sql); `eye_lib.js` and `eye_seq.js` are their shared parts (the
  driver; the day's draw, the same sums as the SQL).
- `node city_check.js [quick]` — the open-world city (`private/maps/city.js`
  with `private/maps/eugene.js`: private files, not in the repo), without a
  browser: builds it; checks every flat layer
  stands clear of the ground, every street can be reached from the start, the
  real car drives every street both ways at two speeds without falling
  through, getting stuck or ending up inside a building, head-on hits on walls
  stay outside them, crashes into trees (dead centre, half way out and just
  clipping, at three speeds) never end inside a trunk or wedged, wild drives
  from spots all over the map never end inside a building, under the ground
  or wedged, and no two differently coloured faces share a plane (flicker).
  `quick` drives one street in six and far fewer crashes (about a minute; the
  full run takes a good quarter of an hour).
- `city_view.js` — load it into a test copy of the game in the browser (it
  needs `window.T` with `City`, `Game`, `App`, `Gfx`, `CAR`, `Input`, `THREE`):
  `await CV.open()` (it reads the map's files from `private/maps` through
  `tools/serve.js`), then `CV.at(x, z, heading, 'name.jpg')`, `CV.over(...)`,
  `CV.top('name.jpg')` save pictures to `tools/shots/` with the frame's draw
  calls and triangles; `CV.breakdown()` splits those by kind; `CV.drive(sec,
  input)` steps the real game.
- `node terrain_check.js [s6c1 ...] [quick]` — next season's maps on real
  ground (a course's `terrain`, see `Terrain` in index.html): the ground never
  comes through the road or leaves a bank's foot in the air, what is drawn is
  what the physics stands on, how steep it gets, cars set down all over the
  mountainside rest on the ground and drive back onto the road, and cars
  leaving the road at speed never end up under it. About ten minutes
  (`quick`: one).
- `terrain_view.js` — load it into a test copy of the game in the browser (it
  needs `window.T` with `Game`, `App`, `Preview`, `CAR`, `THREE`, `Autopilot`):
  `TV.open(0)`, then `TV.at(300, 'name.jpg')`, `TV.over('name.jpg')`,
  `TV.from(eye, look, 'name.jpg')` save pictures to `tools/shots/` and return
  the frame's draw calls and triangles; `TV.drive(sec)` steps the real game.
- `s5_scene_view.js` — after `terrain_view.js`, in the same test copy (`window.T` also needs `Prefs`,
  `NEXT_LEVELS`, `Scene5`): `await SH(k, 'prefix_', [{ n: 'over', over: [angle, distance, height], far: 1 },
  { n: 'd200', at: 200 }, { n: 'x', from: [x, y, z], look: [x, y, z] }])` saves several pictures of
  preview map k in one call and returns each one's triangles and draw calls at the Low setting;
  `await SHEET(0, 3, 'sceneA.jpg')` does maps 0 to 3 from the air and at four places along the road, on
  one sheet (`SHEET([2, 8, 10], 0, 'x.jpg')`: those maps only); `ZF5(k)` is the flicker scan for the map's `Scene5` mesh (the real places beside Season 5's
  roads: `zfight.js` reads only `Landmarks`' pieces): pairs of differently coloured faces in one plane
  (within 4 cm, either way round) that overlap. Set `window.ZF5_detail = []` first to get the first few
  pairs' places, normals and colours. It scans the map as the current graphics setting builds it
  (`T.Prefs.set('gfx', 'high')` first for everything that grows: Low plants three in ten).
- `node escape_check.js [days] [drives] [firstDay]` — Escape's daily roads
  (the game's own `ESC`, `EscTime` and `EscapeGen`, read from between the
  ESC-BEGIN and ESC-END marks in index.html): each day's road builds, is long
  enough, never dips under the grass, and has a safe stretch for its pickups;
  on the first `drives` days the test driver runs from the storm (surges,
  refills and flares included) and reports how far it gets and where it left
  the road. The old fixed road (played against an older server) must still
  build. The storm's timetable against the server's is checked in
  `tools/db/escape.test.mjs`.
- `escape_view.js` — load it into a test copy of the game in the browser (it
  needs `window.T` with `Game`, `App`, `UI`, `Escape`, `EscTime`, `ESC`,
  `Modes`, `Cloud`, `Records`, `Autopilot`, `Daily`, `CAR`, `THREE`, and
  `SUPABASE.enabled` false so nothing reaches the real server): `EV.stub({ day })`
  signs a player in to a stand-in server, `await EV.start()`, `EV.launch()`,
  `EV.drive(sec)`, `EV.until((e) => e.me > 1500)`, `EV.state()`, and
  `EV.shot('a.jpg')` / `EV.at(1480, 'b.jpg')` save pictures to `tools/shots/`.
- `node royale_check.js [rounds] [drives]` — Storm Royale's numbers (`SR` and
  `SrTime`, in the same ESC block): each round's road builds from its room
  seed and is no day's road; three test drivers run from the ROOM's storm,
  sharing the flares, and it reports how long the round lasts; and the bound
  on a game that lies about where it is (`SrTime.bound`) must stay under four
  minutes and short of the road's end.
- `node royale_room.js` — writes two test pages beside index.html
  (`_t_royale.html`, a test copy of the game that cannot reach the real
  server, and `_t_royale_room.html`, which holds several of them in one room
  with a pretend server and one clock). Serve the folder, open
  `_t_royale_room.html`, and `await runAll()` in the console: whole rounds
  played by script (`royale_room_test.js`: the countdown in step, out and
  watching, the winner and the order on every game, messages in another
  player's name refused, a silent game dropped, the host leaving, a late
  joiner, Again, a practice), a changed game that never says it is out, and
  how the screens fit at 1366x768, 1280x720 and 1024x768. About half a
  minute. `node royale_room.js clean` deletes the two pages: do it before
  committing.
- `zfight.js` — paste into a test copy of the game in the browser (it needs
  `window.T`): `ZF.scan(k)` lists faces in preview map k's scenery that would
  flicker (two surfaces facing the same way in the same place), pieces built
  inside out, and faces lying on the ground plane.
- `terrain_check.js selftest` and `jumpwall.js selftest` — the same checks on the test courses in
  `terrain_tests.js` (a descent with a jump and a bridge under a peak; a ridge; a valley; a ledge
  above the sea; islets), each also driven by the test driver.
- `cut_check.js` — on the maps that set a checkpoint tolerance (`S4.build`'s `cpSide`: stacked
  hairpins), tries cuts across every hairpin's infield against the game's rule and the server's
  (`course_rules.cp_side`): every cut must be refused and every honest run pass.
- `s5_shots.js` — after `terrain_view.js` in a test copy: `await S5S.run(0, 3, 'sheetA.jpg')` saves
  an overview and a driving picture of preview maps 0 to 3 (`<id>_over.jpg`, `<id>_drive.jpg`) and
  one sheet of all eight, with each view's triangles and draw calls on the Low setting.

## A season whose maps come from the server (from Season 5)

A map that isn't out yet must not be in `index.html` at all, so a season's maps are rows of
the server's `season_maps` table and the game asks `season_maps()` for them (`SeasonData` and
`SeasonMaps` in index.html; "season maps that open by the clock" in supabase/schema.sql).

- `node season_sql.js 5 C:\Users\malon\skyframe\private\season5_maps.sql json` — this checkout's
  `NEXT_LEVELS` as SQL: the sixteen rows, their `course_rules`, the test driver's lines and the
  medal times. **The file describes roads nobody has seen: keep it in `private\` (git-ignored),
  never in the repo.** The tool refuses a path git would take. `json` also writes
  `<file>.json` (the rows and the test driver's recordings) for the two checks below.
- `node season_roundtrip.js [quick]` — every map built from its exported row against the one
  in the file: same road point for point, same test-driver time to the step.
- `cd ../db && node season_sql.test.mjs [path]` — the private file against the real schema
  (PGlite): it loads, loads twice, leaks nothing while closed, the admin preview gets every
  map back as exported, and every map takes the test driver's recordings as runs.
- `node season_client_test.js` — the game's own side (`SeasonData`, `SeasonMaps`) under Node,
  with made-up roads and a stand-in server and clock: it stays off (the file's own maps) on an
  older server, no connection, another season or no maps; 4 open + 12 closed; the next section
  arrives just after its time by the server's clock, never during a run; thirty kinds of wrong
  row are places that can't be played. Needs no private file, so it runs on `main` too.

### Releasing a season this way

Before the day (Season N-1 still live; nothing here shows to players):

1. On the branch that has the maps in `NEXT_LEVELS`: `node tools/sim/season_roundtrip.js`,
   then `season_sql.js` as above, then `season_sql.test.mjs`.
2. `main` gets the game's code with `NEXT_LEVELS` **empty** (the maps never go into the pushed
   file). Push it whenever: it changes nothing while the server has no maps for the page's season.
   **The repo is public and a push sends history too.** The local season branch has the maps in
   `index.html` in every one of its commits, so it must never be pushed or merged into `main`
   as it is: bring its work over as ONE new commit whose `index.html` already has `NEXT_LEVELS`
   empty (`git merge --squash <branch>`, empty `NEXT_LEVELS`, check with
   `git grep -n "s6c1" -- index.html` that only `SeasonData.slots` or nothing is left, commit).
   The looks, terrain and landmark code that stay in the file name the places (see the report
   of 2026-12-02): rename or hold back whatever should stay a surprise.
3. In Supabase > SQL Editor: run `supabase/schema.sql`, then the private file.
4. Check it in the admin preview: sign in on the admin page, "Preview next season". The page
   has no maps of its own any more, so the preview is the sixteen from the server, with each
   section's opening time (or "no opening date yet") in its heading.
5. Set the days: `select * from public.set_season_opening(5, date '2027-01-04');` (a Monday to
   Friday; section A opens at 8:30 AM Pacific that day and the next three on the next three
   school days). It answers with the four times. **The date is what begins the season**: when the
   first section's time comes the server's season is 5 by the clock, and the first sign-in or run
   after it closes the season before (`_season_roll` in schema.sql: awards, pots, a new Race
   Pass), once. Until that minute the date can be moved, or taken away with
   `set_season_opening(5, null)`. A date whose 8:30 has already passed is refused.

On the day (outside school hours is easiest), in `index.html`:

6. `const SEASON = 5;` and `const NEXT_SEASON = 6;`
7. Replace the whole `const LEVELS = [ ... ];` (last season's sixteen entries) with
   `const LEVELS = SeasonData.slots('s6c');` — sixteen empty places with the new ids. Leave
   `NEXT_LEVELS` empty.
8. The rest of the usual checklist (What's New, the "Season N" texts, the trailer, admin.html;
   no `course_rules` for the new maps go into schema.sql, they are in the private file). The
   old season needs no block of its own in schema.sql any more: from Season 5 on a season is
   closed from its rows in `season_maps` when the next one begins.
9. Push before the first section's time. Nothing has to be run that morning. A page whose
   season isn't the server's keeps its own maps (the old page: last season's; the new page,
   before the time: sixteen "Opens soon" cards), so the push can go out the evening before.
   Storm Royale and Eye of the Storm have their own switches (`settings` `royale` and `eye`).
   `tools/db/release.test.mjs` plays all of this through, and checks the page that is live
   (`git show main:index.html`) against this schema.

After that players get sixteen cards: an open map whole, a closed one as "Opens Tuesday 8:30"
(their own time zone). At each opening time the game asks again by itself and the cards come
alive without a reload. The admin preview now shows this season's sixteen, closed sections
included, until the next season's rows are loaded; then it shows those.

To change a map after release, change `NEXT_LEVELS` on the private branch, export and run the
file again (opening times and players' times are kept; take the last statement out if medal
times were set by hand). A physics-changing edit to an open map breaks its board: don't.

After the release `LEVELS` in the file is sixteen empty places, so the tools that drive the live
maps (`live_sum.js`, `recs.js`, `gen_rules2.js`, `jumpwall.js`...) take them from the private rows:
`MAPS=C:\Users\malon\skyframe\private\season5_maps.sql.json node tools/sim/live_sum.js`.
