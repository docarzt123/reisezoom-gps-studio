#!/usr/bin/env python3
"""Symbol „Expeditionsmobil“ (23.12.2026): geländegängiger Expeditions-Lkw mit Wohnkoffer in Draufsicht, Richtung nach oben, in den drei Symbolfarben gezeichnet.

Wie scripts/rollstuhl_symbol.py von Hand aus einfachen Formen gebaut (nicht aus einem Bogen).

  python3 scripts/expeditionsmobil_symbol.py /tmp/expeditionsmobil.png
  python3 -c "import sys; sys.path.insert(0, 'scripts'); import bewegungsarten_svg as B; from PIL import Image; \\
      open('ui/img/bewegung/expeditionsmobil.svg', 'w').write(B.symbol_svg(Image.open('/tmp/expeditionsmobil.png')))"
  python3 scripts/bewegungsarten_svg.py js
"""
import sys
from PIL import Image, ImageDraw
D, A, H = "#2b3a40", "#4fc9ab", "#ffffff"
S = 2; W = 1024 * S
b = Image.new("RGB", (W, W), H); g = ImageDraw.Draw(b)
def P(*xy): return [v * S for v in xy]
def ell(cx, cy, rx, ry, f): g.ellipse(P(cx - rx, cy - ry, cx + rx, cy + ry), fill=f)
def rr(x0, y0, x1, y1, r, f): g.rounded_rectangle(P(x0, y0, x1, y1), radius=r * S, fill=f)
def poly(pts, f): g.polygon([c * S for p in pts for c in p], fill=f)
M = 512
# große Räder, stehen seitlich heraus
for s in (1, -1):
    for y in (150, 640):
        x0, x1 = sorted((M + s * 150, M + s * 262)); rr(x0, y, x1, y + 200, 34, D)
rr(M - 206, 44, M + 206, 100, 22, D)                                 # Stoßfänger
rr(M - 150, 78, M + 150, 300, 40, D)                                 # Haube
rr(M - 96, 118, M + 96, 236, 22, A)                                  # Haubenbuckel
rr(M - 196, 262, M + 196, 452, 34, D)                                # Fahrerhaus
poly([(M - 160, 336), (M - 176, 282), (M + 176, 282), (M + 160, 336)], H)   # Windschutzscheibe
rr(M - 146, 362, M + 146, 430, 16, A)                                # Dachträger
for s in (1, -1):
    x0, x1 = sorted((M + s * 190, M + s * 250)); rr(x0, 286, x1, 316, 12, D)   # Spiegel
rr(M - 60, 440, M + 60, 480, 6, D)                                   # Durchstieg
rr(M - 224, 468, M + 224, 936, 30, D)                                # Wohnkoffer
rr(M - 190, 502, M + 190, 902, 18, A)                                # Kofferdach
rr(M - 66, 526, M + 66, 606, 14, H)                                  # Dachluke
for y in (636, 770): rr(M - 156, y, M + 156, y + 108, 10, D)         # Solarmodule
rr(M - 150, 926, M + 70, 986, 26, D)                                 # Reserverad
b.resize((1024, 1024), Image.LANCZOS).save(sys.argv[1])
