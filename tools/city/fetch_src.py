# Fetches the open data the map of South Eugene is enriched from, each source
# into its own folder with a SOURCE.txt (the exact requests, the date, the
# licence, the credit line).
#
#   python -I tools/city/fetch_src.py <private/eugene_src> [only ...]
#
# `only` names the sources to (re)fetch: osip dogami usgs eugene osm.
# Files already there are kept (delete one to fetch it again). Nothing fetched
# is ever run: the other tools here only parse it.
import sys, os, json, math, time, urllib.request, urllib.parse

UA = 'map-research-client/1.0'
BOX = dict(s=44.02893, n=44.04095, w=-123.0979, e=-123.0806)        # the map's box (tools/city/osm2city.js)
PAD = 0.0006                                                          # about 50 m more each way
TODAY = time.strftime('%Y-%m-%d')
R = 6378137.0
def mx(lon): return math.radians(lon) * R
def my(lat): return R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))

def get(url, dest, data=None, tries=3):
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return False
    for k in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=180) as r:
                body = r.read()
            with open(dest, 'wb') as f:
                f.write(body)
            print('  got', os.path.basename(dest), len(body) // 1024, 'KB')
            time.sleep(1.0)                                           # (one request a second at most)
            return True
        except Exception as e:
            print('  retry', os.path.basename(dest), e)
            time.sleep(4 + 4 * k)
    raise SystemExit('could not fetch ' + url)

def note(folder, text):
    with open(os.path.join(folder, 'SOURCE.txt'), 'w', encoding='utf-8') as f:
        f.write(text.strip() + '\n')

def osip(root):
    """Oregon Statewide Imagery Program 2024: 1 ft colour + near infrared, summer 2024."""
    d = os.path.join(root, 'osip2024'); os.makedirs(d, exist_ok=True)
    base = 'https://imagery.oregonexplorer.info/arcgis/rest/services/OSIP_2024/OSIP_2024_WM/ImageServer/exportImage'
    x0, x1, y0, y1 = mx(BOX['w'] - PAD), mx(BOX['e'] + PAD), my(BOX['s'] - PAD), my(BOX['n'] + PAD)
    PX = 0.3                                                          # Web Mercator metres a pixel (0.216 m on the ground here; the survey is 1 ft)
    nx, ny = 3, 3
    reqs = []
    for j in range(ny):
        for i in range(nx):
            bx0, bx1 = x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx
            by1, by0 = y1 - (y1 - y0) * j / ny, y1 - (y1 - y0) * (j + 1) / ny
            w, h = round((bx1 - bx0) / PX), round((by1 - by0) / PX)
            for name, bands in (('rgb', '0,1,2'), ('nir', '3,0,1')):
                q = dict(bbox='%.3f,%.3f,%.3f,%.3f' % (bx0, by0, bx1, by1), bboxSR=3857, imageSR=3857, size='%d,%d' % (w, h), format='jpg',
                         compressionQuality=92, bandIds=bands, interpolation='RSP_BilinearInterpolation', f='image')
                url = base + '?' + urllib.parse.urlencode(q)
                reqs.append(url)
                get(url, os.path.join(d, '%s_%d_%d.jpg' % (name, i, j)))
    with open(os.path.join(d, 'tiles.json'), 'w') as f:
        json.dump(dict(x0=x0, x1=x1, y0=y0, y1=y1, nx=nx, ny=ny, sr=3857, note='tile i (west to east), j (north to south); nir_* holds bands NIR,R,G'), f)
    note(d, '''
Oregon Statewide Imagery Program (OSIP) 2024, one-foot colour and near-infrared orthoimagery, flown June to August 2024.
Fetched %s from the State of Oregon's public image service:
  %s
Requests (nine tiles, colour bands 0,1,2 and again with bands 3,0,1 = near infrared, red, green):
%s
Licence: public; the service's own text says it exists "to provide public access to high resolution 4 band orthoimagery" (Oregon Geospatial Enterprise Office). No sign-in.
Credit line: Aerial imagery: Oregon Statewide Imagery Program (OSIP) 2024, State of Oregon.
''' % (TODAY, base, '\n'.join('  ' + u for u in reqs)))

def dogami(root):
    """Oregon lidar: the highest-hit surface (roofs, tree tops) and the bare earth, 3 ft cells, heights in feet."""
    d = os.path.join(root, 'dogami_lidar'); os.makedirs(d, exist_ok=True)
    x0, x1, y0, y1 = mx(BOX['w'] - PAD), mx(BOX['e'] + PAD), my(BOX['s'] - PAD), my(BOX['n'] + PAD)
    PX = 0.7                                                          # Web Mercator metres (0.5 m on the ground; the cells are 0.91 m)
    nx, ny = 3, 3                                                     # (the server fails on one big picture: nine small ones)
    reqs = []
    for name, svc in (('dsm', 'DIGITAL_SURFACE_MODEL_MOSAIC'), ('dtm', 'DIGITAL_TERRAIN_MODEL_MOSAIC')):
        for j in range(ny):
            for i in range(nx):
                bx0, bx1 = x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx
                by1, by0 = y1 - (y1 - y0) * j / ny, y1 - (y1 - y0) * (j + 1) / ny
                w, h = round((bx1 - bx0) / PX), round((by1 - by0) / PX)
                q = dict(bbox='%.3f,%.3f,%.3f,%.3f' % (bx0, by0, bx1, by1), bboxSR=3857, imageSR=3857, size='%d,%d' % (w, h), format='tiff', pixelType='F32',
                         interpolation='RSP_BilinearInterpolation', f='image')
                url = 'https://gis.dogami.oregon.gov/arcgis/rest/services/lidar/%s/ImageServer/exportImage?' % svc + urllib.parse.urlencode(q)
                reqs.append(url)
                get(url, os.path.join(d, '%s_%d_%d.tif' % (name, i, j)))
    with open(os.path.join(d, 'tiles.json'), 'w') as f:
        json.dump(dict(x0=x0, x1=x1, y0=y0, y1=y1, nx=nx, ny=ny, sr=3857, units='feet', note='tile i (west to east), j (north to south)'), f)
    note(d, '''
Oregon Department of Geology and Mineral Industries (DOGAMI) lidar mosaics: the digital surface model (highest hit: roofs and tree tops) and the digital terrain model (bare earth). 3 ft cells, heights in international feet.
Fetched %s:
%s
Licence: public data of the State of Oregon (Oregon Lidar Consortium), free to use with credit. No sign-in.
Credit line: Lidar: Oregon Department of Geology and Mineral Industries (DOGAMI), Oregon Lidar Consortium.
''' % (TODAY, '\n'.join('  ' + u for u in reqs)))

def usgs(root):
    """USGS 3DEP: the land for 30 km round, for the hills on the horizon."""
    d = os.path.join(root, 'usgs_3dep'); os.makedirs(d, exist_ok=True)
    box = (-123.42, 43.84, -122.76, 44.26)
    q = dict(bbox='%f,%f,%f,%f' % box, bboxSR=4326, imageSR=4326, size='900,573', format='tiff', pixelType='F32', interpolation='RSP_BilinearInterpolation', f='image')
    url = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?' + urllib.parse.urlencode(q)
    get(url, os.path.join(d, 'wide.tif'))
    note(d, '''
U.S. Geological Survey 3D Elevation Program (3DEP): ground heights in metres for the country round Eugene (%s west,south,east,north), about 60 m a pixel.
Fetched %s:
  %s
Licence: public domain (U.S. Government work).
Credit line: Elevation: U.S. Geological Survey 3D Elevation Program.
''' % (box, TODAY, url))

EUG = 'https://gis.eugene-or.gov/arcgis/rest/services/'
LAYERS = [
    ('light_poles', 'PWM/Light_Poles_Features/FeatureServer/1'), ('park_lights', 'PWM/Light_Poles_Features/FeatureServer/9'),
    ('signs_school', 'PWM/Traffic_Signs/FeatureServer/0'), ('signs_info', 'PWM/Traffic_Signs/FeatureServer/1'), ('signs_guide', 'PWM/Traffic_Signs/FeatureServer/2'),
    ('signs_warning', 'PWM/Traffic_Signs/FeatureServer/3'), ('signs_regulatory', 'PWM/Traffic_Signs/FeatureServer/4'), ('signs_other', 'PWM/Traffic_Signs/FeatureServer/5'),
    ('sign_supports', 'PWM/SignSupports/MapServer/0'), ('signals', 'PWM/TrafficSignals/MapServer/0'), ('traffic_fixtures', 'PWM/Traffic_Fixtures/FeatureServer/1'),
    ('bus_stops', 'PWM/LTDBusStops/MapServer/0'),
    ('power_primary', 'PWM/Eweb_Overhead_Power/MapServer/1'), ('power_secondary', 'PWM/Eweb_Overhead_Power/MapServer/2'), ('power_transmission', 'PWM/Eweb_Overhead_Power/MapServer/0'),
    ('sidewalks', 'PWE/Transportation/MapServer/31'), ('pavement', 'PWE/Transportation/MapServer/9'), ('pavement_alleys', 'PWE/Transportation/MapServer/10'),
    ('bikeways', 'PWE/Transportation/MapServer/19'), ('bike_lanes', 'PWM/BikeLanes/MapServer/1'), ('bike_lanes2', 'PWM/BikeLanes/MapServer/2'),
    ('traffic_calming', 'PWE/Transportation/MapServer/41'), ('ramps', 'PWE/Transportation/MapServer/29'),
    ('city_trees', 'PWM/MMSInfrastructure/MapServer/12'), ('hydrants', 'PWM/Hydrants/MapServer/0'),
    ('buildings', 'PDD/PDDBuildings/MapServer/12'), ('creeks', 'PWE/NaturalFeatures/MapServer/7'), ('water_bodies', 'PWE/NaturalFeatures/MapServer/24'),
]

def eugene(root):
    """City of Eugene public GIS: street furniture, sidewalks, pavement, trees, building outlines."""
    d = os.path.join(root, 'eugene_gis'); os.makedirs(d, exist_ok=True)
    env = '%f,%f,%f,%f' % (BOX['w'] - PAD, BOX['s'] - PAD, BOX['e'] + PAD, BOX['n'] + PAD)
    reqs = []
    for name, layer in LAYERS:
        dest = os.path.join(d, name + '.json')
        # (no personal data is kept: anything that names a person, an owner or an address is dropped on arrival)
        drop = lambda k: any(s in k.lower() for s in ('owner', 'ownname', 'cityownedn', 'editor', 'updatedby', 'mailing', 'taxpayer', 'addr', 'add_num', 'add_str', 'situs', 'maplot', 'taxlot', 'phone', 'email',
                                                      'inspectr', 'collector', 'createdby', 'modifiedby', 'created_us', 'last_edite', 'edited_user', 'house_number', 'street_name',
                                                      'street_dir', 'street_type', 'notes', 'comment', 'l_ladd', 'l_hadd', 'r_ladd', 'r_hadd'))
        if os.path.exists(dest):
            with open(dest, encoding='utf-8') as f: old = json.load(f)
            for ft in old['features']: ft['attributes'] = {k: v for k, v in ft.get('attributes', {}).items() if not drop(k)}
            old['fields'] = [k for k in old['fields'] if not drop(k)]
            with open(dest, 'w', encoding='utf-8') as f: json.dump(old, f)
            continue
        feats, off, fields = [], 0, None
        while True:
            q = dict(where='1=1', geometry=env, geometryType='esriGeometryEnvelope', inSR=4326, spatialRel='esriSpatialRelIntersects', outFields='*', outSR=4326,
                     returnGeometry='true', resultOffset=off, resultRecordCount=1000, f='json')
            url = EUG + layer + '/query?' + urllib.parse.urlencode(q)
            if off == 0: reqs.append(url)
            tmp = dest + '.part'
            if os.path.exists(tmp): os.remove(tmp)
            get(url, tmp)
            with open(tmp, encoding='utf-8') as f: page = json.load(f)
            os.remove(tmp)
            if 'error' in page:
                print('  ', name, 'ERROR', page['error'].get('message')); break
            fields = fields or [x['name'] for x in page.get('fields', [])]
            feats += page.get('features', [])
            if not page.get('exceededTransferLimit') or not page.get('features'): break
            off += len(page['features'])
        for ft in feats:
            ft['attributes'] = {k: v for k, v in ft.get('attributes', {}).items() if not drop(k)}
        with open(dest, 'w', encoding='utf-8') as f:
            json.dump(dict(layer=layer, fields=[k for k in (fields or []) if not drop(k)], features=feats), f)
        print(' ', name, len(feats))
    note(d, '''
City of Eugene (Oregon) public GIS services, %s: street lights, traffic signs and signals, bus stops (Lane Transit District), overhead power lines (Eugene Water & Electric Board, as published by the city), sidewalks, pavement, bikeways, city trees, building outlines, creeks.
Fetched %s, each layer by the map's box (%s), all fields except any that names a person, an owner or an address (dropped on arrival: tree-site addresses, inspectors' and editors' names; no taxlot or owner layer is fetched at all):
%s
Licence: public records of the City of Eugene, published without sign-in on its own map server; the city's layers carry the notice that they are "for informational purposes and may not have been prepared for, or be suitable for legal, engineering, or surveying purposes". No licence fee, no agreement. Credit the city.
Credit line: Street furniture, sidewalks and trees: City of Eugene GIS.
''' % (EUG, TODAY, env, '\n'.join('  ' + u for u in reqs)))

def osm(root):
    """OpenStreetMap again, read more fully (the map's streets stay as they are: this only adds detail)."""
    d = os.path.join(root, 'osm'); os.makedirs(d, exist_ok=True)
    query = '''[out:json][timeout:120][bbox:44.0284,-123.0986,44.0416,-123.0799];
( way[highway]; way[building]; way[leisure]; way[landuse]; way[natural]; way[waterway]; way[amenity]; way[barrier]; way[man_made]; way[power]; way[railway];
  relation[building]; relation[leisure]; relation[landuse]; relation[natural];
  node[natural=tree]; node[amenity]; node[shop]; node[leisure]; node[highway]; node[barrier]; node[power]; node[man_made]; node[tourism]; node[emergency]; node[traffic_sign]; );
out body; >; out skel qt;'''
    url = 'https://overpass-api.de/api/interpreter'
    get(url, os.path.join(d, 'eugene_raw.json'), data=urllib.parse.urlencode({'data': query}).encode())
    note(d, '''
OpenStreetMap, through the Overpass API. Fetched %s by POST to %s with data=
%s
Licence: Open Database License (ODbL) 1.0, https://www.openstreetmap.org/copyright
Credit line: Map data (c) OpenStreetMap contributors.
''' % (TODAY, url, query))

# (Wikimedia Commons was tried for photos of the public buildings: its API
# answers an anonymous client with HTTP 429 and asks for one that names a
# contact. That would be the owner's, so it is left to the owner.)

def main():
    root = sys.argv[1]
    only = sys.argv[2:]
    os.makedirs(root, exist_ok=True)
    for name, fn in (('osip', osip), ('dogami', dogami), ('usgs', usgs), ('eugene', eugene), ('osm', osm)):
        if only and name not in only: continue
        print(name)
        fn(root)

main()
