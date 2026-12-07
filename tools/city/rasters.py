# Turns the downloaded pictures (tools/city/fetch_src.py) into what the map is
# made from, all laid out in the game's own metres:
#
#   python -I tools/city/rasters.py <private/eugene_src> <out-dir for the textures>
#
# Written to <out-dir> (the map's folder):
#   q00.jpg q10.jpg q01.jpg q11.jpg   the ground: four 2048 x 2048 quarters of
#       the 1536 m square round the origin (q<i><j>: i 0 = the WEST half, j 0 =
#       the SOUTH half), 0.375 m a pixel, north up, west on the left
#   all.jpg                           the whole square, 2048 x 2048 (slow computers)
#   h00.jpg .. h22.jpg                the sharp tier: nine 2048 x 2048 tiles of
#       512 m (h<i><j>: i from the WEST, j from the SOUTH), 0.25 m a pixel
# Written to <private/eugene_src>/work (read by tools/city/enrich.js):
#   photo_1m.rgb   the box at 1 m a pixel, raw RGB, as the photo looks
#   ndvi_1m.u8     how green-and-growing each metre is (near infrared against red), 0..255 = -1..1
#   ndsm_50.f32    height above the ground (lidar: highest hit minus bare earth), metres, 0.5 m a pixel
#   grid.json      where each of those lies
# Rows run north to south, columns west to east (x falls along a row).
# The textures are stored as PAINT, not as the photo looks: the game lights
# them and tone-maps the result (ACES); the curve is the one city.js uses.
import sys, os, json, math
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

Image.MAX_IMAGE_PIXELS = None
BOX = dict(s=44.02893, n=44.04095, w=-123.0979, e=-123.0806)
ORIGIN = dict(lat=44.0347, lon=-123.0890)
M_LAT = 111132.0
M_LON = 111320.0 * math.cos(math.radians(ORIGIN['lat']))
R = 6378137.0
SQ = 768.0
LREF = 2.05
GREEN = (88, 140, 68)
FT = 0.3048
X0, X1 = (ORIGIN['lon'] - BOX['e']) * M_LON, (ORIGIN['lon'] - BOX['w']) * M_LON       # east edge (most negative), west edge
Z0, Z1 = (BOX['s'] - ORIGIN['lat']) * M_LAT, (BOX['n'] - ORIGIN['lat']) * M_LAT

def aces(v):
    return max(0.0, min(1.0, (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081)))

def tone_lut():
    lut = []
    for v8 in range(256):
        s = v8 / 255.0
        target = s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4
        lo, hi = 0.0, 8.0
        for _ in range(26):
            m = (lo + hi) / 2
            if aces(m) < target: lo = m
            else: hi = m
        a = lo * 0.6 / LREF
        e = a * 12.92 if a <= 0.0031308 else 1.055 * a ** (1 / 2.4) - 0.055
        lut.append(max(0, min(255, round(e * 255))))
    return np.array(lut, dtype=np.uint8)

def mosaic(folder, prefix, ext, as_float=False):
    """the nine tiles of one picture as one array, and the Web Mercator box it covers"""
    with open(os.path.join(folder, 'tiles.json')) as f: t = json.load(f)
    rows = []
    for j in range(t['ny']):
        row = []
        for i in range(t['nx']):
            im = Image.open(os.path.join(folder, '%s_%d_%d.%s' % (prefix, i, j, ext)))
            a = np.asarray(im, dtype=np.float32) if as_float else np.asarray(im.convert('RGB'))
            row.append(a)
        h = min(a.shape[0] for a in row)
        rows.append(np.concatenate([a[:h] for a in row], axis=1))
    w = min(r.shape[1] for r in rows)
    return np.concatenate([r[:, :w] for r in rows], axis=0), t

def sampler(t, shape):
    """game (x, z) arrays -> the mosaic's (row, column), fractional"""
    H, W = shape[0], shape[1]
    def rc(x, z):
        lon = np.radians(ORIGIN['lon'] - x / M_LON); lat = np.radians(ORIGIN['lat'] + z / M_LAT)
        wx = lon * R; wy = R * np.log(np.tan(math.pi / 4 + lat / 2))
        return (t['y1'] - wy) / (t['y1'] - t['y0']) * H - 0.5, (wx - t['x0']) / (t['x1'] - t['x0']) * W - 0.5
    return rc

def cut(src, rc, x_west, z_north, span_x, span_z, w, h, order=1):
    """the part of `src` that lies over the given rectangle of the map, as w x h pixels"""
    xs = x_west - (np.arange(w) + 0.5) * span_x / w
    zs = z_north - (np.arange(h) + 0.5) * span_z / h
    X, Z = np.meshgrid(xs, zs)
    r, c = rc(X, Z)
    if src.ndim == 2:
        return ndimage.map_coordinates(src, [r, c], order=order, mode='nearest')
    return np.stack([ndimage.map_coordinates(src[:, :, k], [r, c], order=order, mode='nearest') for k in range(src.shape[2])], axis=2)

def main():
    root, out_dir = sys.argv[1], sys.argv[2]
    work = os.path.join(root, 'work'); os.makedirs(work, exist_ok=True); os.makedirs(out_dir, exist_ok=True)
    rgb, t = mosaic(os.path.join(root, 'osip2024'), 'rgb', 'jpg')
    rc = sampler(t, rgb.shape)
    print('photo', rgb.shape, 'pixel on the ground %.3f m' % ((t['x1'] - t['x0']) / rgb.shape[1] * math.cos(math.radians(ORIGIN['lat']))))
    lut = tone_lut()

    def texture(x_west, z_north, span, size, name, sharpen):
        a = cut(rgb, rc, x_west, z_north, span, span, size, size, order=3 if span / size < 0.5 else 1).astype(np.uint8)
        im = Image.fromarray(a)
        if span / size > 0.5:                                  # (made smaller: averaged, not picked)
            big = cut(rgb, rc, x_west, z_north, span, span, size * 2, size * 2, order=1).astype(np.uint8)
            im = Image.fromarray(big).resize((size, size), Image.LANCZOS)
        if sharpen: im = im.filter(ImageFilter.UnsharpMask(radius=1.6, percent=sharpen, threshold=2))
        # beyond the box: plain green, the photo fading into it over a few metres
        k = span / size
        xs = x_west - (np.arange(size) + 0.5) * k; zs = z_north - (np.arange(size) + 0.5) * k
        dx = np.maximum(np.maximum(X0 - 8 - xs, xs - X1 - 8), 0)[None, :]; dz = np.maximum(np.maximum(Z0 - 8 - zs, zs - Z1 - 8), 0)[:, None]
        m = np.clip(1 - np.hypot(dx, dz) / 9.0, 0, 1)[:, :, None]
        a = np.asarray(im, dtype=np.float32) * m + np.array(GREEN, dtype=np.float32)[None, None, :] * (1 - m)
        a = lut[np.clip(np.rint(a), 0, 255).astype(np.uint8)]
        p = os.path.join(out_dir, name)
        Image.fromarray(a).save(p, quality=84, optimize=True)
        print(' ', name, os.path.getsize(p) // 1024, 'KB')

    for i in (0, 1):
        for j in (0, 1):
            texture(SQ - i * SQ, (j + 1) * SQ - SQ, SQ, 2048, 'q%d%d.jpg' % (i, j), 60)
    texture(SQ, SQ, 2 * SQ, 2048, 'all.jpg', 40)
    T3 = 2 * SQ / 3
    for i in range(3):
        for j in range(3):
            texture(SQ - i * T3, -SQ + (j + 1) * T3, T3, 2048, 'h%d%d.jpg' % (i, j), 70)

    # ---- the working pictures
    w1, h1 = round(X1 - X0), round(Z1 - Z0)
    big = cut(rgb, rc, X1, Z1, X1 - X0, Z1 - Z0, w1 * 2, h1 * 2, order=1).astype(np.float32)
    small = big.reshape(h1, 2, w1, 2, 3).mean(axis=(1, 3))
    np.clip(np.rint(small), 0, 255).astype(np.uint8).tofile(os.path.join(work, 'photo_1m.rgb'))
    nir, tn = mosaic(os.path.join(root, 'osip2024'), 'nir', 'jpg')
    nb = cut(nir, sampler(tn, nir.shape), X1, Z1, X1 - X0, Z1 - Z0, w1 * 2, h1 * 2, order=1).astype(np.float32).reshape(h1, 2, w1, 2, 3).mean(axis=(1, 3))
    ndvi = (nb[:, :, 0] - nb[:, :, 1]) / np.maximum(nb[:, :, 0] + nb[:, :, 1], 1)
    np.clip(np.rint((ndvi + 1) * 127.5), 0, 255).astype(np.uint8).tofile(os.path.join(work, 'ndvi_1m.u8'))
    np.clip(np.rint(nb[:, :, 0]), 0, 255).astype(np.uint8).tofile(os.path.join(work, 'nir_1m.u8'))
    print('ndvi: share of the box that is growing green (> 0.25): %.2f' % float((ndvi > 0.25).mean()))

    dsm, td = mosaic(os.path.join(root, 'dogami_lidar'), 'dsm', 'tif', True)
    dtm, tt = mosaic(os.path.join(root, 'dogami_lidar'), 'dtm', 'tif', True)
    PAD = 30.0
    PX = 0.5
    wn, hn = round((X1 - X0 + 2 * PAD) / PX), round((Z1 - Z0 + 2 * PAD) / PX)
    a = cut(dsm, sampler(td, dsm.shape), X1 + PAD, Z1 + PAD, wn * PX, hn * PX, wn, hn, order=1)
    b = cut(dtm, sampler(tt, dtm.shape), X1 + PAD, Z1 + PAD, wn * PX, hn * PX, wn, hn, order=1)
    bad = (a < -1000) | (a > 30000) | (b < -1000) | (b > 30000) | ~np.isfinite(a) | ~np.isfinite(b)
    nd = np.where(bad, 0, (a - b) * FT).astype(np.float32)
    nd[nd < 0] = 0
    nd.tofile(os.path.join(work, 'ndsm_50.f32'))
    print('lidar: ground %.1f..%.1f m, tallest thing %.1f m, cells with no reading %d' % (float(b[~bad].min() * FT), float(b[~bad].max() * FT), float(nd.max()), int(bad.sum())))
    with open(os.path.join(work, 'grid.json'), 'w') as f:
        json.dump(dict(box=dict(x0=X0, x1=X1, z0=Z0, z1=Z1),
                       photo_1m=dict(xw=X1, zn=Z1, px=1, w=w1, h=h1), ndvi_1m=dict(xw=X1, zn=Z1, px=1, w=w1, h=h1), nir_1m=dict(xw=X1, zn=Z1, px=1, w=w1, h=h1),
                       ndsm_50=dict(xw=X1 + PAD, zn=Z1 + PAD, px=PX, w=wn, h=hn)), f)
    print('wrote', work)

main()
