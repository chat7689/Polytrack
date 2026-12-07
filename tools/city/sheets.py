# Puts two contact sheets of the city (tools/sim/city_sheet.js) on one picture,
# the first over the second, each with a label: the same eight views before
# and after a piece of work.
#
#   python -I tools/city/sheets.py <before.jpg> <after.jpg> <out.jpg> [label-1 label-2]
import sys
from PIL import Image, ImageDraw

def main():
    a, b, out = Image.open(sys.argv[1]).convert('RGB'), Image.open(sys.argv[2]).convert('RGB'), sys.argv[3]
    la, lb = (sys.argv[4], sys.argv[5]) if len(sys.argv) > 5 else ('before', 'after')
    if b.size != a.size: b = b.resize(a.size, Image.LANCZOS)
    w, h = a.size
    bar = 34
    sheet = Image.new('RGB', (w, 2 * (h + bar)), (24, 26, 30))
    d = ImageDraw.Draw(sheet)
    for k, (im, label) in enumerate(((a, la), (b, lb))):
        y = k * (h + bar)
        d.text((12, y + 10), label.upper(), fill=(240, 240, 236))
        sheet.paste(im, (0, y + bar))
    sheet.save(out, quality=88)
    print('wrote', out, sheet.size)

main()
