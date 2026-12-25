#!/usr/bin/env python3
"""Symbol „Rollstuhl“ (23.12.2026): Draufsicht, Richtung nach oben, in den drei Symbolfarben gezeichnet.

Wie scripts/schlitten_symbol.py von Hand aus einfachen Formen gebaut (nicht aus einem Bogen).

  python3 scripts/rollstuhl_symbol.py /tmp/rollstuhl.png
  python3 -c "import sys; sys.path.insert(0, 'scripts'); import bewegungsarten_svg as B; from PIL import Image; \\
      open('ui/img/bewegung/rollstuhl.svg', 'w').write(B.symbol_svg(Image.open('/tmp/rollstuhl.png')))"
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
# ── Rollstuhl ──
linie([(M - 270, 668), (M + 270, 668)], 34, D)                       # Achse
for s in (1, -1):
    linie([(M + s * 158, 800), (M + s * 158, 420), (M + s * 112, 300), (M + s * 104, 190)], 30, D)   # Rahmen bis zur Fußraste
    x0, x1 = sorted((M + s * 150, M + s * 206)); rr(x0, 300, x1, 408, 24, D)     # Lenkrad
    linie([(M + s * 158, 830), (M + s * 158, 916)], 40, D)           # Schiebegriff
    x0, x1 = sorted((M + s * 250, M + s * 318)); rr(x0, 430, x1, 906, 34, D)     # großes Rad
    x0, x1 = sorted((M + s * 336, M + s * 362)); rr(x0, 482, x1, 854, 13, A)     # Greifreifen
rr(M - 128, 138, M + 128, 236, 22, D)                                # Fußplatte
rr(M - 182, 806, M + 182, 858, 20, D)                                # Rückenlehne
# ── Mensch ──
for s in (1, -1):
    ell(M + s * 58, 168, 36, 66, A)                                  # Schuh
    linie([(M + s * 74, 610), (M + s * 64, 270)], 92, D)             # Bein
ell(M, 692, 172, 92, A)                                              # Schultern
for s in (1, -1): linie([(M + s * 138, 676), (M + s * 236, 628), (M + s * 318, 548)], 62, A)   # Arm zum Greifreifen
ell(M, 672, 92, 100, H)                                              # Haaransatz als heller Rand
ell(M, 672, 74, 82, D)                                               # Kopf
b.resize((1024, 1024), Image.LANCZOS).save(sys.argv[1])
