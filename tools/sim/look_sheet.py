"""The before-and-after sheet of the open world's look.

  python tools/sim/look_sheet.py <shots folder> <out.jpg> [2]

Reads the pictures city_look.js saved (CL.run with the tags before, after on
Medium, and beforeL, afterL on Low: look_<tag>_<k>.jpg) and lays them out in
pairs, the map as it was on the left and the new one on the right. With 2 it
reads city_look2.js's pictures instead (look2_<tag>_<k>.jpg: nine views, and
views 0, 1, 4 and 7 on Low).
"""
import os, sys
from PIL import Image, ImageDraw, ImageFont

src, out = sys.argv[1], sys.argv[2]
NAMES = ['a residential street', 'conifers', 'the high school', 'shops', 'a house wall, close', 'the ground at a kerb', 'a street of trees']
PRE, LOW = 'look', (0, 1)
if len(sys.argv) > 3 and sys.argv[3] == '2':
    PRE, LOW = 'look2', (0, 1, 4, 7)
    NAMES = ['conifers, close', 'a fir from 60 m', 'under a broadleaf crown', 'the high school, front', 'a shop street', 'a block of flats', 'a pole and wires', 'a wide view, the sky', 'a porch on a slope']
rows = [(k, 'before', 'after', 'Medium') for k in range(len(NAMES))] + [(k, 'beforeL', 'afterL', 'Low') for k in LOW]
rows = [r for r in rows if all(os.path.exists(os.path.join(src, '%s_%s_%d.jpg' % (PRE, t, r[0]))) for t in r[1:3])]
W, H, PAD, HEAD = 960, 540, 6, 30
try:
    font = ImageFont.truetype('arial.ttf', 20)
except Exception:
    font = ImageFont.load_default()
sheet = Image.new('RGB', (W * 2 + PAD * 3, (H + HEAD + PAD) * len(rows) + PAD), (24, 24, 26))
d = ImageDraw.Draw(sheet)
for i, (k, a, b, preset) in enumerate(rows):
    y = PAD + i * (H + HEAD + PAD)
    d.text((PAD + 4, y + 4), '%s  (%s)  before' % (NAMES[k], preset), fill=(230, 230, 230), font=font)
    d.text((PAD * 2 + W + 4, y + 4), 'after', fill=(230, 230, 230), font=font)
    for j, t in enumerate((a, b)):
        im = Image.open(os.path.join(src, '%s_%s_%d.jpg' % (PRE, t, k))).convert('RGB').resize((W, H), Image.LANCZOS)
        sheet.paste(im, (PAD + j * (W + PAD), y + HEAD))
sheet.save(out, quality=88)
print('wrote', out, sheet.size, len(rows), 'pairs')
