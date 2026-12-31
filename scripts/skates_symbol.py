#!/usr/bin/env python3
"""Symbol „Skates“ (28.12.2026): Inlineskater in der Draufsicht, Richtung nach oben, in den drei Symbolfarben.

Wie scripts/rollstuhl_symbol.py von Hand aus einfachen Formen gebaut (nicht aus einem Bogen).

  python3 scripts/skates_symbol.py /tmp/skates.png
  python3 -c "import sys; sys.path.insert(0, 'scripts'); import bewegungsarten_svg as B; from PIL import Image; \\
      open('ui/img/bewegung/skates.svg', 'w').write(B.symbol_svg(Image.open('/tmp/skates.png')))"
  python3 scripts/bewegungsarten_svg.py js
"""
import math
import sys
from PIL import Image, ImageDraw
D, A, H = "#2b3a40", "#4fc9ab", "#ffffff"
S = 2
W = 1024 * S
b = Image.new("RGB", (W, W), H)
g = ImageDraw.Draw(b)


def linie(pts, w, f):
    g.line([c * S for p in pts for c in p], fill=f, width=int(w * S), joint="curve")
    for x, y in pts:
        ell(x, y, w / 2, w / 2, f)


def ell(cx, cy, rx, ry, f):
    g.ellipse([v * S for v in (cx - rx, cy - ry, cx + rx, cy + ry)], fill=f)


def skate(cx, cy, winkel):
    """Schuh mit vier Rollen, `winkel` in Grad im Uhrzeigersinn"""
    s, c = math.sin(math.radians(winkel)), math.cos(math.radians(winkel))
    def p(x, y): return (cx + x * c - y * s, cy + x * s + y * c)
    linie([p(0, -120), p(0, 120)], 44, D)                  # Schiene
    for y in (-132, -46, 46, 132):
        linie([p(0, y - 16), p(0, y + 16)], 62, D)         # Rollen
    linie([p(0, -62), p(0, 66)], 84, A)                    # Schuh


skate(360, 800, 28)                                        # Abstoßbein hinten links
skate(640, 260, -14)                                       # Gleitbein vorn rechts
linie([(455, 590), (372, 760)], 88, D)                     # Beine
linie([(575, 560), (632, 310)], 88, D)
linie([(395, 520), (250, 430), (300, 290)], 64, A)         # Arm vorn
linie([(640, 540), (790, 640), (840, 780)], 64, A)         # Arm hinten
ell(516, 540, 176, 96, A)                                  # Schultern
ell(520, 506, 98, 108, H)
ell(520, 506, 80, 90, D)                                   # Helm
linie([(520, 446), (520, 566)], 20, A)                     # Helmstreifen
b.resize((1024, 1024), Image.LANCZOS).save(sys.argv[1])
