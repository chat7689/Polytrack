# The open world's map data

The map is PRIVATE until it is released: its files live in `private/maps/`
(`city.js` the builder, `eugene.js` the data, five `.jpg` pictures of the
ground), which is not in the repo and so never on the site. The game cannot
fetch them; the owner picks that folder by hand from the preview screen.
(They were on the site at first, behind nothing but a hidden button, and a
player opened the map from the browser's console.) To release the map, put the
files back on the site and give `City` in index.html a loader for them.

`eugene.js` and the pictures are made from four downloads, which are not in
the repo either.

    python tools/city/photo.py <north.jpg> <south.jpg> private/maps <work-dir>
    node tools/city/osm2city.js <eugene_raw.json> <dem.tif> <chm.tif> <work-dir>/photo_1m.rgb

(`photo.py` first: it writes the small copy of the photo that `osm2city.js`
reads roof and tree colours from. It needs Pillow. Without the last two
arguments `osm2city.js` still works: no real heights, colours or trees.)

## The downloads

Every box below is `west,south,east,north` in degrees.

1. **OpenStreetMap**, through the Overpass API (about 3.6 MB of JSON). POST
   this query to `https://overpass-api.de/api/interpreter` as `data=`:

       [out:json][timeout:90][bbox:44.0290,-123.0980,44.0430,-123.0770];
       ( way[highway]; way[building]; way[leisure]; way[landuse]; way[natural];
         way[waterway]; way[amenity]; way[barrier]; way[man_made];
         relation[building]; relation[leisure]; relation[landuse]; relation[natural];
         node[natural=tree]; node[amenity]; node[shop]; node[leisure]; node[highway]; );
       out body; >; out skel qt;

2. **Ground heights**, U.S. Geological Survey 3D Elevation Program (1 MB):

       https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=-123.0996,44.0275,-123.0796,44.0419&bboxSR=4326&imageSR=4326&size=400,400&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image

3. **Height above the ground** (buildings and trees), the Oregon Department of
   Geology and Mineral Industries' lidar, 3 ft cells, values in feet (9.4 MB):

       https://gis.dogami.oregon.gov/arcgis/rest/services/lidar/CANOPY_HEIGHT_MODEL_MOSAIC/ImageServer/exportImage?bbox=-123.0979,44.02893,-123.0806,44.04095&bboxSR=4326&imageSR=4326&size=1514,1461&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image

4. **The aerial photo**, Oregon Statewide Imagery Program 2022, 1 ft pixels,
   as two halves (2.4 MB each): the same request with the box's north half
   (`-123.0979,44.03494,-123.0806,44.04095`) and its south half
   (`-123.0979,44.02893,-123.0806,44.03494`):

       https://gis.odf.oregon.gov/ags3/rest/services/Basemaps/Ortho_2022_NAIP_1ft_3857/ImageServer/exportImage?bbox=<half>&bboxSR=4326&imageSR=4326&size=4541,2192&format=jpg&compressionQuality=88&bandIds=0,1,2&interpolation=RSP_BilinearInterpolation&f=image

## The trap in those requests

These servers keep a pixel square **in degrees**. Ask for a size whose shape is
not the box's shape in degrees and the picture comes back covering MORE than
the box: widened north and south about its middle. So never place a picture by
the box that was asked for:

- `tiff.js` reads where a TIFF really lies from the file's own tags (`geo`),
  and `osm2city.js` uses that;
- a JPEG says nothing, so `photo.py` works each half's real extent out from its
  width (it assumes the two requests above: same width, the box's two halves).

The first version of the map placed the ground heights by the box asked for,
and its hills were squeezed north to south by a quarter.

## What the tools do

- `osm2city.js` cuts everything to `BOX` (to move or grow the map, change it
  and download all four again). Streets become junctions and the stretches
  between them; alleys, service roads and paths are kept as lanes. Building
  outlines keep their kind; a name is kept only on public buildings (houses
  and flats carry no name, number or address). Ground heights: the creek's
  channel is filled and the ground smoothed (about 14 m), stored every 10 m.
- From the lidar: each building's height (the lower quarter and the top tenth
  of its roof), the taller parts of big buildings as boxes, and every tree
  (a top in the canopy, its height and width).
- From the photo: each roof's colour, each tree's colour.
- `photo.py` writes the ground's textures: four 2048-pixel quarters of the
  1536 m square round the origin and one small picture of all of it, cut to
  the box, and stored as paint (the game's lighting and tone mapping undone).

## The second pass: the real place (December 2026)

The first map (above) had real streets, outlines, heights and a 2022 photo.
The second pass adds what stands in the streets and what the roofs and the
horizon really look like, all from open data, and lives in its own folders
until the owner swaps it in:

- `private/eugene_src/`: every download, one folder a source, each with a
  `SOURCE.txt` (the exact requests, the date, the licence, the credit line),
  and `work/` (rasters cut to the map). About 150 MB. `SURVEY.md` there lists
  every source looked at, used or not, and why.
- `private/maps_next/`: the new map as the game loads it (`city.js`,
  `eugene.js`, fourteen `.jpg`). `private/maps/` is the old one, untouched.

Three steps, in this order (nothing downloaded is ever run; the Python
scripts need Pillow and numpy and are run with `-I`):

    python -I tools/city/fetch_src.py private/eugene_src
    python -I tools/city/rasters.py   private/eugene_src private/maps_next
    node tools/city/enrich.js private/maps/eugene.js private/eugene_src private/maps_next/eugene.js

`enrich.js` reads the FIRST map's `eugene.js` and adds to it: the streets,
the box and the origin are not touched (the Eye of the Storm's places and the
street network are in map metres). The builder for the result is
`private/maps_next/city.js`.

### The sources (`fetch_src.py`; no account, no key, a generic client name)

The box is west -123.0979, south 44.02893, east -123.0806, north 44.04095,
padded by 0.0012 degrees; pictures are asked for in Web Mercator (EPSG:3857)
as 3 x 3 tiles, and each folder's `tiles.json` says where the tiles lie.

1. **Aerial photo, 2024** (`osip2024/`, 18 JPEGs, 24 MB): the Oregon
   Statewide Imagery Program's one-foot, four-band survey of summer 2024.
   `https://imagery.oregonexplorer.info/arcgis/rest/services/OSIP_2024/OSIP_2024_WM/ImageServer/exportImage`
   with `bbox=<tile>&bboxSR=3857&imageSR=3857&size=<w,h at 0.3 m>&format=jpg&compressionQuality=92&bandIds=0,1,2&interpolation=RSP_BilinearInterpolation&f=image`,
   and again with `bandIds=3,0,1` (near infrared, red, green).
2. **Lidar** (`dogami_lidar/`, 18 TIFFs, 73 MB): DOGAMI's mosaics, 3 ft
   cells, heights in feet.
   `https://gis.dogami.oregon.gov/arcgis/rest/services/lidar/DIGITAL_SURFACE_MODEL_MOSAIC/ImageServer/exportImage`
   and `.../DIGITAL_TERRAIN_MODEL_MOSAIC/...` with
   `bbox=<tile>&bboxSR=3857&imageSR=3857&size=<w,h at 0.7 m>&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image`
   (the server fails on one big picture: nine small ones).
3. **The land for 30 km round** (`usgs_3dep/wide.tif`, 2 MB): USGS 3DEP,
   `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=-123.42,43.84,-122.76,44.26&bboxSR=4326&imageSR=4326&size=900,573&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image`
4. **The City of Eugene's public GIS** (`eugene_gis/`, 28 JSON files, 12 MB):
   `https://gis.eugene-or.gov/arcgis/rest/services/<layer>/query?where=1=1&geometry=<box>&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&outSR=4326&f=json`
   (paged with `resultOffset`). The layers are the `LAYERS` list in
   `fetch_src.py`: street lights, signs, signals, bus stops, overhead power,
   sidewalks, pavement, bikeways, traffic calming, city trees, hydrants,
   building outlines, creeks. Fields that name a person or an address
   (the tree layer's site address, inspectors, editors) are dropped as each
   file arrives (`drop` in `fetch_src.py`). No taxlot, owner or address layer
   is asked for, ever.
5. **OpenStreetMap again** (`osm/eugene_raw.json`, 2.8 MB): the same Overpass
   query as the first download, for what has been mapped since.

### What is made from them

- `rasters.py`: the ground's pictures from the 2024 photo, stored as paint
  (the game's light and ACES curve undone, as before): `all.jpg` (the whole
  1536 m square, 2048 px), `q00..q11.jpg` (four quarters, 0.375 m a pixel) and
  `h00..h22.jpg` (nine tiles of 512 m, 0.25 m a pixel: the photo's own
  sharpness). Also the working rasters `enrich.js` reads: the photo and the
  near infrared at 1 m, height above ground at 0.5 m.
- `enrich.js`:
  - buildings mapped since the first extract (OpenStreetMap, then the city's
    outlines where nothing stood yet);
  - each roof as the lidar has it: the outline cut into rectangles, each
    with its own shape (flat, a ridge along either axis, a hip, one slope),
    eave and ridge height (`b.rf`, `b.ro`);
  - trees: crown width from the lidar, colour from the 2024 photo, conifer or
    broadleaf from the city's species list where a city tree stands there,
    and the city's small street trees the lidar is too coarse to find;
  - `data.furn`: street lights, signals, every sign by its post (kind and
    text), bus stops, power poles and the spans between them, the real
    sidewalks, bike lanes, painted crossings, speed humps, hydrants;
  - `data.horizon`: how high the land stands on each half degree of the
    compass, in three belts of distance (the South Hills, Spencer Butte, the
    far ranges);
  - `data.credit` (the line on screen) and `data.credits` (every source and
    licence, shown from that line).

### What a player fetches (the three tiers)

| Scenery setting | Files | Download |
|---|---|---|
| lightest (Minimal, Low) | `city.js`, `eugene.js`, `all.jpg` | about 1.8 MB |
| Medium, and Auto | the same, then `q00..q11.jpg` | about 5.3 MB |
| High or Ultra, chosen by hand | the same as lightest, then `h00..h22.jpg` | about 8.1 MB |

The small picture comes first on every tier and the ground is drawn with it
at once; each sharper picture takes its place as it arrives. The nine sharp
tiles are about 200 MB in the graphics card (the quarters: 90 MB, the small
picture: 22 MB), which is why Auto never asks for them: only a player who
picks High or Ultra gets them (`City.build` in index.html).

## The third pass: what no source shows (December 2026)

Nothing was downloaded for this pass. Everything below is drawn in code, in
`city.js` (the map's private builder), from what the data already says:

- **Trees.** Two families, chosen from the lidar and the photo: a conifer is a
  tree the city's list calls one, or a tall, narrow, dark crown (15 m or more,
  crown radius under a fifth of the height); the rest are broadleaves. A
  conifer is tiers of ragged skirts on a bark trunk; a broadleaf is a trunk,
  limbs (Medium and up) and clumps of crossed leaf cards round a dark core.
  One 512 px picture (`foliage()`: two leaf clumps, a fir skirt, bark, the far
  lump's leaf mass) with a cut-out alpha, never blended, so nothing sorts or
  flickers; its small copies keep their coverage, so a far crown does not thin.
  Place, height, crown width and the photo's colour are the real tree's, as
  before; the trunk's post for the physics is the same formula as before.
  Far chunks draw the old lumps with the leaf picture on them.
- **Walls.** The facade picture has 32 rows (512 px wide; 256 px a row on
  Medium and up where the card takes an 8192 px texture, else 128): lap
  siding, shingles, brick and stucco, each plain and with windows (casings,
  sills, glazing bars, blinds), three doors, a concrete footing with vents,
  the shops' and the public buildings' rows as before. A house's material is
  picked by a hash of its outline (nothing in the open data says which house
  is brick), its colour as before. The window glass reflects the sky, a tree
  line and the ground (in the shader, no cube map), and each bay draws its
  blind to its own height. Gable ends carry the wall's material where the
  roof is one piece, and there too fascia boards and (Medium and up) rake
  boards; awnings on
  small shops. No name, number or address on any house, no photograph.
- **The ground, close to.** A 256 px noise picture (grain, blotches, specks,
  cracks, one per channel) is laid over the tarmac (stones, old repairs,
  hairline cracks), the pavements (slab joints every five feet), the paint
  (worn through in specks) and the photo (blades and mottling where it is
  green). All of it fades out within 25 to 260 m and averages to nothing, so
  the photo's and the streets' colours are unchanged from a distance. The
  lightest setting keeps only the grain and the joints.

`index.html` passes the card's largest texture size to the builder
(`maxTex`). Looking at it: `tools/sim/city_look.js` in a test copy
(`CL.run(tag, folder, preset)` saves seven street-level views; `CL.cost()`
gives the frame's draw calls and triangles), then
`python tools/sim/look_sheet.py tools/shots out.jpg` for the before-and-after
sheet. `tools/serve.js` takes a fourth argument, the folder to serve as
`/private/`, so a worktree's test copy can read the private maps; and
`CITY_MAPS=<folder>` points `city_check.js` and `eye_check.js` at another
copy of the map.

Cost at street level (14 views, the same before and after):

| Setting | Draw calls (avg / worst) | Triangles before | Triangles after | Textures |
|---|---|---|---|---|
| Low | 52 / 82 | 61 599 avg, 95 726 worst | 61 251 avg, 95 507 worst | 26.7 to 33.3 MB |
| Medium | 70 / 123 | 96 195 avg, 149 616 worst | 105 680 avg, 161 650 worst | 90.6 to 108 MB |
| High | 78 / 163 | 129 741 avg, 203 714 worst | 152 667 avg, 229 226 worst | 197 to 215 MB |

## The fourth pass: trees, big buildings, sky, poles (December 2026)

Again everything is drawn in code (`city.js`, in `private/maps_next3`; the
sky in `index.html`): nothing was downloaded, no photograph is used, and no
house carries a name or a number. What the car can touch is unchanged: the
posts, the walls' solids and the physics triangles hash the same before and
after on Low, Medium and High (`CL2.physHash()` in `tools/sim/city_look2.js`).

- **Conifers.** A dense, layered, dark mass: a trunk in furrowed bark to the
  top, a dark solid heart round it (a gap between boughs shows shaded green,
  not sky), and tier on tier of wide boughs that droop over the tier below
  (the bough picture: stem, side shoots, needles). On Medium and High a
  bough is a ridge with a half hanging to each side, so one half faces the
  eye from anywhere; on Low it is one wide tilted panel, with fewer, larger
  tiers. Reach, droop and turn differ bough by bough and tier by tier, so
  the outline is an uneven taper. Three kinds by the tree's own place and
  height: a grown Douglas fir (trunk bare for its lowest sixth to quarter, a
  bough or two lost low down), a young fir or spruce (in boughs nearly to
  the ground, narrower), a cedar (broader, its fans hanging). High adds
  hanging sprays. (The first version of this pass, thin whorls with no
  heart, read as a pole with tufts and was replaced.) A
  bough seen from underneath is in its own shade. The tree picture is now
  1024 square (it was 512), still alpha-tested, never blended.
- **Broadleaf crowns from underneath**: a layer of thin, nearly flat clumps
  of leaves on twigs inside the crown, facing down, so the crown is closed
  when looked up into.
- **Big buildings.** Parapets and the lidar's taller parts (`b.up`) take the
  building's own wall material and a coping (the taller parts stand 7 cm
  inside the outline, so no face lies in a wall's plane; the school's have a
  band of high windows). Shop fronts: piers, a tiled riser, transom lights,
  metal frames and a glazed door, no name or sign. Flats have an entrance.
  The high school keeps its purple block: a white coping, a glazed entrance
  screen, a deeper canopy on four columns; its classroom wings have a brick
  apron under a mullioned band of windows.
- **Houses of several parts**: every gable end is in the wall's material and
  has its rake and eave boards, except where a board would lie in the plane
  of another part's end or of the building's own wall (`clashOf`,
  `outlineIn`): there it is left out.
- **Porches**: the landing sits on the lowest ground under it, steps go down
  to the lawn, and nothing is drawn where it would stand inside the house.
- **Poles and wires**: weathered wood, a crossarm, insulators and now and
  then a transformer (Medium and High); a wire sags and is a ribbon the
  shader keeps at least 1.3 pixels wide and fades toward the sky's
  colour when thinner, so it does not shimmer.
- **Sky and light** (look 8 only; `cloud: 1` in `Looks.LIST`, `Looks.clouds()`):
  haze on the horizon, a deeper zenith, fair-weather clouds from one 512
  picture made in code, a slightly stronger sun and a weaker, bluer sky
  light. A look without `cloud` gets the sky exactly as before
  (`live_sum.js` and every course map are untouched).

Looking at it: `tools/sim/city_look2.js` (`CL2.run(tag, folder, preset)`:
nine views; `CL2.texMB()`; `CL2.physHash()`), then
`python tools/sim/look_sheet.py tools/shots out.jpg 2`.

Cost at street level (the same 14 views; textures by `CL2.texMB()`):

| Setting | Draw calls (avg / worst) | Triangles before | Triangles after | Textures |
|---|---|---|---|---|
| Low | 52 / 82, unchanged | 61 251 avg, 95 507 worst | 65 206 avg, 103 408 worst | 33.3 to 38.7 MB |
| Medium | 70 / 123, unchanged | 105 680 avg, 161 650 worst | 120 528 avg, 188 762 worst | 108 to 113.3 MB |
| High | 78 / 163, unchanged | 152 667 avg, 229 226 worst | 176 889 avg, 274 506 worst | 214.7 to 220 MB |

Not done: contact shade under trees and eaves, the backs and brackets of
street signs, wall materials chosen from the photo. Weak still: a conifer on
Low is full but spiky close to (single flat panels), the clouds are one soft
flat layer, and the school is a dressed outline, not a model of the real
building.

## Credit and licence

- Map data © OpenStreetMap contributors, Open Database License
  (https://www.openstreetmap.org/copyright). The game shows the credit line
  while the map is open, and `eugene.js` carries it.
- Aerial photo: Oregon Statewide Imagery Program (2022 in the first map, 2024
  in the second), State of Oregon (public).
- Heights: U.S. Geological Survey 3D Elevation Program (public domain) and the
  Oregon Department of Geology and Mineral Industries' lidar (Oregon Lidar
  Consortium).
- Street furniture, sidewalks, bike lanes, city trees: City of Eugene public
  GIS.
- The game shows the short line under the map, and the whole list (source,
  what it gives, licence) opens from it (`City.credits`).

## Giving the map to players (Eye of the Storm, the beta)

Until the release the map is on nobody's site. The game opens it in two ways
only: the owner picks the folder by hand (`City.pick`, free driving, as
before), or, for players, BOTH of these are true: the server's `eye_today()`
says the mode is on, and the files answer at the site's own path
`maps/eugene/`. With the mode off the game never asks for the files; with the
files missing the Race screen simply has no card ("not open yet", no error).
The files themselves are readable by anyone who knows the path once they are
on the site, so they go up on the day and not before.

The steps, in this order:

1. Run `supabase/schema.sql` (the `eye_*` tables, the places, the functions).
   The mode stays closed: no `eye` row in `settings` means off.
2. Copy these seven files from `private/maps/` to `maps/eugene/` in the repo,
   commit and push (about 3.5 MB in all; nothing else from `private/`):
   - `city.js` (120 KB) and `eugene.js` (389 KB): the builder and the data;
   - `q00.jpg`, `q01.jpg`, `q10.jpg`, `q11.jpg` (2.2 MB together): the ground;
   - `all.jpg` (0.77 MB): the ground on the lightest scenery setting.
   A player fetches the two scripts and either the four quarters or `all.jpg`:
   2.7 MB or 1.3 MB, once (the browser keeps them).
   With the second-pass map (once the owner has made `private/maps_next`
   the map): all sixteen files of that folder instead, about 12 MB (`city.js`,
   `eugene.js`, `all.jpg`, `q00..q11.jpg`, `h00..h22.jpg`); what a player
   fetches is in "What a player fetches" above. The Eye's places need not be
   made again: the streets did not move (`eye_check.js` passes on it).
3. A trial with named players first, if wanted:
   `insert into settings (key, value) values ('eye', '{"on": false, "testers": ["Name"]}') on conflict (key) do update set value = excluded.value;`
4. Open it for everyone: the same statement with `'{"on": true}'`. To close it
   again: `'{"on": false}'` (runs in flight are not saved; the card goes
   within two minutes).

Nothing changes in the Content-Security-Policy: the scripts are fetched from
the site itself and run as inline scripts, the pictures are the site's own.
No new host.

Other switches, all in `settings`: `eye_rules` `{"eye": 3, "cap": 60}` (credits
an eye and a day); a place can be taken out of the draw with
`update eye_places set active = false where id = n` (the three places of
worship, ids 15 to 17, start that way: the owner's call; change it outside
opening hours, because the day's eyes are drawn from the active places). `select
admin_eye_perf()` (admin token) gives the beta's frame rates by graphics
preset.

After the map itself changes (streets, trees), the places and the measured
leg times must be made again, as the eyes stand on its streets:
`node tools/sim/eye_places.js > tools/sim/eye_places.sql` (about two
minutes), paste it over the block between `EYE-PLACES-BEGIN` and
`EYE-PLACES-END` in `supabase/schema.sql`, then `node tools/sim/eye_check.js`
and `node tools/db/eye.test.mjs` (run from `tools/db`).
