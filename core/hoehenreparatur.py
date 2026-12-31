"""Fehler in den Höhenkacheln (Terrarium) ausbessern (28.12.2026).

Wo zwei Datenquellen aneinanderstoßen (Landesgrenzen, Rand von Laserscan-Gebieten), klafft in den AWS-Kacheln oft ein 1–2 Pixel
breiter Graben: z14/7964/5034 (Schottland) liest 887 · 657 · 676 · 891 m. Im Gelände sieht das aus wie eine Steilwand.
  1. Gräben (beidseitig steiler als ~63°, tiefer als 6 m, höchstens 5 Pixel breit) aus der Umgebung auffüllen,
  2. einzelne Stufen zwischen sonst flachen Nachbarn zu einer Rampe verschleifen — nicht am Meer (≤ 0 m): Steilküsten sind echt.
  0. Löcher in der Quelle (z14/4869/10779, Patagonien: −14 445 m) werden wie Gräben gefüllt.
Alles andere bleibt unverändert. NUR für AWS-Kacheln ab Zoom 11 (`tileproxy`): Mapterhorn hat diese Fehler nicht, dort träfe die Suche
echte Schluchten und Felswände (Masca, Dolomiten, Chamonix gemessen). Gleiche Rechnung und Schwellen wie in der iOS-App (HoehenReparatur.swift) — beide pflegen.
"""
from __future__ import annotations

import math

import numpy as np

UMFANG = 40075016.686
AB_ZOOM = 11            # darunter liegen echte Meerestiefen in den Kacheln
UNMOEGLICH_M = -500.0   # ab Zoom 11 ist das Meer 0 m, das tiefste Land liegt bei −430 m


def meter_je_pixel(z: int, y: int, px: int = 256) -> float:
    lat = math.atan(math.sinh(math.pi * (1 - 2 * (y + 0.5) / (1 << z))))
    return UMFANG * math.cos(lat) / (1 << z) / px


def lesen(rgb) -> np.ndarray:
    a = np.asarray(rgb, np.float32)
    return a[..., 0] * 256.0 + a[..., 1] + a[..., 2] / 256.0 - 32768.0


def schreiben(h: np.ndarray) -> np.ndarray:
    v = np.clip(np.floor((h.astype(np.float64) + 32768.0) * 256.0), 0, 256 ** 3 - 1).astype(np.int64)
    return np.stack([v >> 16, (v >> 8) & 255, v & 255], -1).astype(np.uint8)


def _v(h, dx, dy):
    """Werte bei (x+dx, y+dy) für alle Pixel außer dem 3-px-Rand"""
    b, w = h.shape
    return h[3 + dy:b - 3 + dy, 3 + dx:w - 3 + dx]


def _springt(h):
    """Vorprüfung: ohne einen Sprung über 3 m zu einem direkten Nachbarn kann hier nichts sein"""
    v = _v(h, 0, 0)
    t = np.zeros(v.shape, bool)
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        t |= np.abs(_v(h, dx, dy) - v) > 3
    return t


def finden(h: np.ndarray, m: float) -> tuple[np.ndarray, np.ndarray]:
    """(Gräben, Stufen) als Masken in Kachelgröße; m = Meter je Pixel"""
    graben, stufe = np.zeros(h.shape, bool), np.zeros(h.shape, bool)
    # Gräben bis an den Kachelrand (Rand fortgesetzt): sonst bleibt an jeder Kachelgrenze ein Loch von 6 Pixeln
    # (die iOS-App lässt den 3-Pixel-Rand aus)
    p = np.pad(h, 3, mode="edge")
    sprung = _springt(p)
    if not sprung.any():
        return graben, stufe
    v = _v(p, 0, 0)
    for dx, dy, lang in ((1, 0, 1.0), (0, 1, 1.0), (1, 1, 1.4142), (1, -1, 1.4142)):
        seiten = []
        for s in (1, -1):
            t = np.zeros(v.shape, bool)
            for a in (1, 2, 3):
                t |= _v(p, s * a * dx, s * a * dy) - v > max(6.0, 2 * m * lang * a)
            seiten.append(t)
        graben |= seiten[0] & seiten[1]
    graben &= sprung
    v = _v(h, 0, 0)
    st = np.zeros(v.shape, bool)
    for dx, dy in ((1, 0), (0, 1)):
        n = _v(h, dx, dy); j = np.abs(n - v)
        st |= (np.minimum(n, v) > 0.5) & (j > max(6.0, 1.7 * m)) & (np.abs(v - _v(h, -dx, -dy)) < j * 0.25) & (np.abs(_v(h, 2 * dx, 2 * dy) - n) < j * 0.25)
    stufe[3:-3, 3:-3] = st & _springt(h)
    return graben, stufe


def _summe(a: np.ndarray, r: int) -> np.ndarray:
    """Summe über das (2r+1)²-Fenster, am Rand abgeschnitten"""
    c = np.pad(np.pad(a.astype(np.float64), r).cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    k = 2 * r + 1
    return c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]


def _glaetten(h, gewicht, r):
    return (h + (_summe(h, r) / _summe(np.ones(h.shape), r) - h) * gewicht).astype(np.float32)


def ausbessern(h: np.ndarray, m: float) -> tuple[np.ndarray, int, int]:
    """Höhen einer Kachel → (ausgebesserte Höhen, Grabenpixel, Stufenpixel). Ohne Fund dieselbe Matrix."""
    if min(h.shape) <= 16 or not m > 0:
        return h, 0, 0
    graben, stufe = finden(h, m)
    graben |= h < UNMOEGLICH_M
    ng = int(graben.sum())
    if ng:
        offen = _summe(graben, 1) > 0.5          # eine Pixelreihe dazu: der Grabenrand ist oft schon halb abgesunken
        alle = offen.astype(np.float32)
        h = h.copy()
        while offen.any():
            zu = ~offen
            n = _summe(zu, 1); s = _summe(np.where(zu, h, 0), 1)
            neu = offen & (n > 0.5)
            if not neu.any():
                break
            h[neu] = (s[neu] / n[neu])
            offen &= ~neu
        for _ in range(4):
            h = _glaetten(h, alle, 1)
        _, stufe = finden(h, m)
    ns = int(stufe.sum())
    if ns:
        g = np.zeros(h.shape, np.float32)
        for r in range(5, -1, -1):
            g[_summe(stufe, r) > 0.5] = 1 - r / 6
        for _ in range(2):
            h = _glaetten(h, g, 3)
    return h, ng, ns
