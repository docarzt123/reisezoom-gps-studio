#!/usr/bin/env python3
"""Symbol „Rentierschlitten“ (20.12.2026): Draufsicht, Richtung nach oben, in den drei Symbolfarben gezeichnet.

Die anderen Symbole stammen aus Bögen (scripts/bewegungsarten_svg.py); dieses ist von Hand aus einfachen Formen gebaut.

  python3 scripts/schlitten_symbol.py /tmp/schlitten.png
  python3 -c "import sys; sys.path.insert(0, 'scripts'); import bewegungsarten_svg as B; from PIL import Image; \\
      open('ui/img/bewegung/schlitten.svg', 'w').write(B.symbol_svg(Image.open('/tmp/schlitten.png')))"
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
def linie(pts, w, f):
    g.line([c * S for p in pts for c in p], fill=f, width=int(w * S), joint="curve")
    for x, y in pts: ell(x, y, w / 2, w / 2, f)
M = 512
# ── Rentier ──
for s in (1, -1):   # Geweih: Stange mit drei Sprossen
    linie([(M + s * 26, 150), (M + s * 78, 118), (M + s * 112, 62)], 20, D)
    linie([(M + s * 60, 130), (M + s * 60, 78)], 18, D)
    linie([(M + s * 92, 96), (M + s * 138, 104)], 18, D)
    linie([(M + s * 30, 168), (M + s * 74, 190)], 22, D)   # Ohr
    linie([(M + s * 96, 372), (M + s * 148, 548)], 22, D)  # Deichsel
ell(M, 322, 78, 150, D)            # Rumpf
ell(M, 150, 46, 74, D)             # Kopf
linie([(M, 196), (M, 236)], 62, D)  # Hals
ell(M, 84, 22, 22, A)              # Nase
rr(M - 86, 232, M + 86, 268, 14, A)  # Geschirr
ell(M, 474, 20, 24, H)             # heller Stummelschwanz
# ── Schlitten ──
for s in (1, -1):   # Kufen, vorn nach innen hochgebogen
    linie([(M + s * 196, 968), (M + s * 196, 548), (M + s * 176, 508), (M + s * 138, 496)], 30, A)
g.polygon(P(M - 150, 560, M - 118, 528, M + 118, 528, M + 150, 560, M + 158, 930, M + 132, 960, M - 132, 960, M - 158, 930), fill=D)   # Kasten
rr(M - 118, 590, M + 118, 918, 26, H)   # Innenraum
rr(M - 118, 590, M + 118, 628, 14, D)   # Spritzwand
ell(M - 44, 838, 62, 66, A)        # Sack
rr(M + 30, 800, M + 104, 880, 8, A)  # Geschenk
g.rectangle(P(M + 60, 800, M + 74, 880), fill=H); g.rectangle(P(M + 30, 833, M + 104, 847), fill=H)   # Schleifenband
ell(M, 706, 78, 62, A)             # Weihnachtsmann: Schultern
ell(M, 700, 44, 44, H)             # Mützenrand
ell(M, 700, 30, 30, A)             # Mütze
ell(M + 6, 742, 14, 14, H)         # Bommel
for s in (1, -1): linie([(M + s * 60, 680), (M + s * 40, 630)], 22, A)   # Arme an den Zügeln
b.resize((1024, 1024), Image.LANCZOS).save(sys.argv[1])
