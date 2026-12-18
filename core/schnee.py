"""Winter-Luftbild: Schnee ab einer Höhe auf den Luftbild-Kacheln (28.11.2026).

Marc: „könnte man die karten irgendwie mit schnee einfärben!? schnee ab höhe X … Wobei das bestimmt blöd aussieht, weil
die bäume dann weiß sind. schlag mir was vor“ → Vorschlag mit Bildprobe (Ischgl), Marc: „ja, bau genau so“.

Je Luftbild-Kachel in der Kachel-Weiche (wie die Farbkorrektur, core/farbkorrektur.py; Vorschau und Video holen dieselben
Kacheln, das Ergebnis liegt im Zwischenspeicher). Dazu die Geländehöhe derselben Kachel (AWS-Terrarium, ab z15 aus der
Elternkachel geschnitten):

- **Schneegrenze** mit weichem Übergang ±150 m (keine harte Kante); darunter ab 0 m, Meer (≤ 0 m) bleibt frei (17.12.2026).
- **Fels:** ab 38° Neigung weniger, ab 58° kein Schnee — Felswände bleiben grau.
- **Wald wird nicht weiß:** dunkel UND körnig (Baumkronen) = Wald; Schnee im Schatten wäre glatt. Verschneiter Wald
  bleibt von oben dunkel — entsättigt, etwas heller, die Körnung bleibt.
- **Schnee behält das Licht des Luftbilds** (Relief, Schatten); im Schatten bläulich.
- **Unterhalb der Grenze** eine Winterwiese: entsättigt, etwas kühler.

Ohne Höhendaten (Netz weg) bleibt die Kachel unverändert.
"""
from __future__ import annotations

import logging
import math
from io import BytesIO

import numpy as np

log = logging.getLogger(__name__)

VERSION = "w1"            # Formel — ändert sie sich, neue Zwischenspeicher-Schlüssel (tileproxy)
UEBERGANG_M = 150.0       # ± um die Schneegrenze
FELS_AB, FELS_VOLL = 38.0, 58.0
DEM_MAXZOOM = 15          # AWS-Terrarium


def _glatt(a: float, b: float, v):
    t = np.clip((v - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _kasten(v: np.ndarray, r: int) -> np.ndarray:
    """Mittelwert im (2r+1)²-Kasten, Rand gespiegelt (sonst dunkle Kachelkanten). Über Summen, ohne scipy."""
    p = np.pad(v, r, mode="reflect").astype(np.float64)
    c = np.cumsum(np.cumsum(p, axis=0), axis=1)
    c = np.pad(c, ((1, 0), (1, 0)))
    n = 2 * r + 1
    s = c[n:, n:] - c[:-n, n:] - c[n:, :-n] + c[:-n, :-n]
    return (s / (n * n)).astype(np.float32)


def _breite(z: int, y: int) -> float:
    n = 2 ** z
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 0.5) / n))))


def hoehen(z: int, x: int, y: int, groesse: int, cache_dir) -> np.ndarray | None:
    """Geländehöhe (m) als groesse×groesse für die Kachel z/x/y, oder None."""
    from PIL import Image
    from . import tileproxy as _tp
    zz, xx, yy, crop = z, x, y, None
    if z > DEM_MAXZOOM:
        d = z - DEM_MAXZOOM
        zz, xx, yy = DEM_MAXZOOM, x >> d, y >> d
        teil = 256 // (2 ** d)
        if teil < 1:
            teil = 1
        crop = ((x - (xx << d)) * teil, (y - (yy << d)) * teil, teil)
    im = _tp._terrarium_raw(zz, xx, yy, cache_dir)
    if im is None:
        return None
    a = np.asarray(im, dtype=np.float32)
    h = a[..., 0] * 256.0 + a[..., 1] + a[..., 2] / 256.0 - 32768.0
    if crop:
        cx, cy, t = crop
        h = h[cy:cy + t, cx:cx + t]
    return np.asarray(Image.fromarray(np.ascontiguousarray(h, dtype=np.float32)).resize((groesse, groesse), Image.BILINEAR), dtype=np.float32)


def _band(grenze: float) -> tuple[float, float]:
    """Übergang (unten, oben) in m. Ab 150 m ±150 m um die Grenze; darunter beginnt er bei 0 m und bleibt
    mindestens 20 m breit (17.12.2026, Marc: „warum kann man die schneegrenze nicht auf 0 setzen?“). Gleich gerechnet
    wie die iOS-App. Die App schickt „0 m“ als 1 an die Weiche (0 heißt dort „aus“)."""
    lo = max(grenze - UEBERGANG_M, 0.0)
    hi = max(grenze + UEBERGANG_M - 2.0 * (lo - (grenze - UEBERGANG_M)), lo + 20.0)
    return lo, hi


def rechnen(rgb: np.ndarray, h: np.ndarray, grenze: float, m_px: float) -> np.ndarray:
    """rgb float 0…1 (H×W×3), h Höhe in m (H×W) → rgb mit Schnee."""
    L = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    f_h = _glatt(*_band(grenze), h) * (h > 0)   # 17.12.2026 — Meer (Höhe ≤ 0) bleibt frei
    hp = np.pad(h, 1, mode="edge")
    gy, gx = np.gradient(hp, max(m_px, 0.01))
    neigung = np.degrees(np.arctan(np.hypot(gx[1:-1, 1:-1], gy[1:-1, 1:-1])))
    f_s = 1.0 - _glatt(FELS_AB, FELS_VOLL, neigung)
    # Wald = dunkel + körnig; Körnung = örtliche Streuung der Helligkeit (Radius nach Kachelgröße: ~3 px bei 512)
    r = max(1, int(round(rgb.shape[0] / 170)))
    m = _kasten(L, r)
    streu = np.sqrt(np.maximum(_kasten(L * L, r) - m * m, 0.0))
    wald = _glatt(0.34, 0.20, _kasten(L, r + 1)) * _glatt(0.025, 0.06, streu)
    wald = np.clip(_kasten(wald, r + 1) * 1.6, 0.0, 1.0)
    Ln = np.clip((L - 0.08) / 0.6, 0.0, 1.0)[..., None]
    schneefarbe = np.array([0.60, 0.66, 0.78], np.float32) * (1 - Ln) + np.array([0.97, 0.97, 0.99], np.float32) * Ln
    k = f_h * f_s
    kk = (k * (1.0 - wald))[..., None]
    aus = rgb * (1.0 - kk) + schneefarbe * kk
    wk = (k * wald)[..., None]
    waldfarbe = (rgb * 0.45 + L[..., None] * 0.55) * 0.9 + 0.12 * np.clip(streu[..., None] * 6.0, 0.0, 1.0)
    aus = aus * (1.0 - wk) + waldfarbe * wk
    winter = (rgb * 0.55 + L[..., None] * 0.45) * np.array([0.97, 0.99, 1.03], np.float32)
    unten = ((1.0 - f_h) * 0.7)[..., None]
    aus = aus * (1.0 - unten) + (winter * 0.85 + aus * 0.15) * unten
    return np.clip(aus, 0.0, 1.0)


def kachel(body: bytes, ct: str, z: int, x: int, y: int, grenze: float, cache_dir) -> tuple[bytes, str]:
    """Luftbild-Kachel mit Schnee ab `grenze` m; unverändert bei grenze ≤ 0, unlesbarem Bild oder fehlender Höhe."""
    if not body or grenze <= 0:
        return body, ct
    from PIL import Image
    try:
        im = Image.open(BytesIO(body))
        im.load()
    except Exception:  # noqa: BLE001
        return body, ct
    alpha = None
    if im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info):
        a = np.asarray(im.convert("RGBA"))
        alpha, rgb8 = a[..., 3], a[..., :3]
    else:
        rgb8 = np.asarray(im.convert("RGB"))
    hgt, wid = rgb8.shape[:2]
    h = hoehen(z, x, y, max(hgt, wid), cache_dir)
    if h is None:
        return body, ct
    if h.shape != (hgt, wid):
        h = np.asarray(Image.fromarray(np.ascontiguousarray(h, dtype=np.float32)).resize((wid, hgt), Image.BILINEAR), dtype=np.float32)
    m_px = 40075016.7 * math.cos(math.radians(_breite(z, y))) / (2 ** z) / wid
    neu = (rechnen(rgb8.astype(np.float32) / 255.0, h, float(grenze), m_px) * 255.0 + 0.5).astype(np.uint8)
    out = BytesIO()
    if alpha is not None:
        Image.fromarray(np.dstack([neu, alpha]), "RGBA").save(out, "PNG", compress_level=1)
        return out.getvalue(), "image/png"
    Image.fromarray(neu, "RGB").save(out, "JPEG", quality=90)
    return out.getvalue(), "image/jpeg"
