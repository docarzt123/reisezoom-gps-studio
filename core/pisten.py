"""Pisten und Lifte aus OpenStreetMap als eigene Kartenebene (28.11.2026).

Nutzerwunsch: Skitouren auf einer Karte wie OpenSnowMap/OpenSkiMap — Abfahrten nach Schwierigkeit gefärbt,
dazu die Lifte. Beim Skifahren helfen die Straßen der Grundkarte nicht bei der Orientierung.

Quelle: OpenStreetMap über Overpass (ODbL, „© OpenStreetMap“). Fremde Pistenkacheln scheiden aus: OpenSnowMap
verbietet das Laden vieler Kacheln durch Apps, OpenSkiMap die direkte Nutzung seiner Vektorkacheln, und die
OpenMapTiles-Daten unserer Grundkarte kennen keine Pisten (nur Lifte ab z12).

Abgefragt wird nicht ein großes Rechteck, sondern ein Raster aus Feldern von 0,1° (≈ 11 × 7 km), die der Track
berührt. Jedes Feld liegt einzeln im Zwischenspeicher (`pisten_cache/`, 30 Tage) — eine zweite Tour im selben
Skigebiet fragt nichts mehr ab, und eine lange Anreise holt nicht die halben Alpen.
"""
from __future__ import annotations

import json
import logging
import math
import os
import threading
import time
from pathlib import Path
from typing import Callable, Iterable, Optional

from . import dateischutz as _ds

log = logging.getLogger(__name__)

FELD_GRAD = 0.1                 # Kantenlänge eines Abfragefelds in Grad
RAND_GRAD = 0.02                # so viel Rand um jeden Trackpunkt (≈ 2 km): Lifte neben der Spur
MAX_FELDER = 40                 # mehr Felder = keine Skitour, sondern eine Reise → abbrechen statt Overpass fluten
MAX_ALTER_S = 30 * 86400        # Felder älter als 30 Tage neu holen (Pisten ändern sich selten)
TIMEOUT_S = 40
VERSION = 2                     # Format der gespeicherten Felder; höher = alte Dateien neu holen (2: Flächen als Polygon)

CACHE_DIR: Optional[Path] = None   # setzt app.py (APP_SUPPORT / "pisten_cache")

PISTEN_ARTEN = ("downhill", "nordic", "skitour", "sled", "snow_park", "hike", "playground", "ice_skate", "fatbike")
LIFT_ARTEN = ("cable_car", "gondola", "mixed_lift", "chair_lift", "drag_lift", "t-bar", "j-bar", "platter",
              "rope_tow", "magic_carpet", "zip_line")
SCHWIERIGKEITEN = ("novice", "easy", "intermediate", "advanced", "expert", "freeride", "extreme")

_LOCK = threading.Lock()


def felder_fuer(coords: Iterable, feld: float = FELD_GRAD, rand: float = RAND_GRAD) -> list[tuple[int, int]]:
    """Abfragefelder (Rasterindex lat, lon), die der Track samt Rand berührt. coords = [[lon, lat], …]."""
    out: set[tuple[int, int]] = set()
    for c in coords or []:
        try:
            lon, lat = float(c[0]), float(c[1])
        except (TypeError, ValueError, IndexError):
            continue
        if not (math.isfinite(lon) and math.isfinite(lat)):
            continue
        for la in (lat - rand, lat + rand):
            for lo in (lon - rand, lon + rand):
                out.add((math.floor(la / feld), math.floor(lo / feld)))
    return sorted(out)


def _feld_bbox(f: tuple[int, int], feld: float = FELD_GRAD) -> tuple[float, float, float, float]:
    s, w = f[0] * feld, f[1] * feld
    return s, w, s + feld, w + feld


def abfrage(*kaesten: tuple[float, float, float, float]) -> str:
    """Eine Abfrage für alle fehlenden Felder (je Feld ein Rechteck s, w, n, e) — eine statt vieler Anfragen:
    Overpass antwortet auf vier Einzelabfragen in Summe deutlich langsamer (Messung 28.11.2026, Ischgl)."""
    pisten = "|".join(PISTEN_ARTEN)
    lifte = "|".join(a.replace("-", "\\-") for a in LIFT_ARTEN)
    zeilen = []
    for (s, w, n, e) in kaesten:
        bb = f"{s:.4f},{w:.4f},{n:.4f},{e:.4f}"
        zeilen += [f'way["piste:type"~"^({pisten})$"]({bb});',
                   f'relation["piste:type"~"^({pisten})$"]({bb});',
                   f'way["aerialway"~"^({lifte})$"]({bb});']
    return f"[out:json][timeout:{TIMEOUT_S}];(" + "".join(zeilen) + ");out geom tags;"


def _felder_der_linie(coords: list, feld: float = FELD_GRAD) -> set:
    return {(math.floor(c[1] / feld), math.floor(c[0] / feld)) for c in coords}


def _linie(geom) -> list:
    pts = []
    for g in geom or []:
        try:
            pts.append([round(float(g["lon"]), 6), round(float(g["lat"]), 6)])
        except (KeyError, TypeError, ValueError):
            pass
    return pts


def _eigenschaften(tags: dict) -> Optional[dict]:
    lift = (tags.get("aerialway") or "").strip()
    if lift in LIFT_ARTEN:
        return {"art": "lift", "typ": lift, "name": (tags.get("name") or tags.get("ref") or "").strip()}
    typ = (tags.get("piste:type") or "").split(";")[0].strip()
    if typ not in PISTEN_ARTEN:
        return None
    stufe = (tags.get("piste:difficulty") or "").split(";")[0].strip().lower()
    return {"art": "piste", "typ": typ, "stufe": stufe if stufe in SCHWIERIGKEITEN else "",
            "name": (tags.get("piste:name") or tags.get("name") or tags.get("piste:ref") or tags.get("ref") or "").strip()}


def geojson_aus_overpass(antwort: dict) -> list[dict]:
    """Overpass-Antwort → GeoJSON-Features. Pisten-Wege und Lifte als LineString; Flächenpisten (area=yes, geschlossen)
    als Polygon — als Umriss gezeichnet lagen sonst zwei Randlinien parallel zur Mittellinie (Sichtprobe Ischgl
    28.11.2026: jede zweite Abfahrt dreifach). Routen-Relationen geben ihre Eigenschaften an ihre Wege weiter;
    Multipolygon-Relationen (Flächen aus mehreren Teilen) bleiben weg."""
    feats: list[dict] = []
    gesehen: set = set()
    for el in (antwort or {}).get("elements") or []:
        tags = el.get("tags") or {}
        props = _eigenschaften(tags)
        if not props:
            continue
        if el.get("type") == "way":
            ln = _linie(el.get("geometry"))
            flaeche = tags.get("area") == "yes" and len(ln) >= 4 and ln[0] == ln[-1] and props["art"] == "piste"
            teile = [("Polygon", [ln])] if flaeche else [("LineString", ln)]
            props["flaeche"] = flaeche
            schluessel = ("w", el.get("id"))
        elif el.get("type") == "relation":
            if tags.get("type") == "multipolygon":
                continue
            teile = [("LineString", _linie(m.get("geometry"))) for m in (el.get("members") or []) if m.get("type") == "way"]
            props["flaeche"] = False
            schluessel = ("r", el.get("id"))
        else:
            continue
        if schluessel in gesehen:
            continue
        gesehen.add(schluessel)
        for typ, koord in teile:
            if (typ == "LineString" and len(koord) >= 2) or (typ == "Polygon" and len(koord[0]) >= 4):
                feats.append({"type": "Feature", "properties": dict(props, osm=f"{schluessel[0]}{el.get('id')}"),
                              "geometry": {"type": typ, "coordinates": koord}})
    return feats


def _punkte(geom: dict) -> list:
    c = geom.get("coordinates") or []
    return [p for ring in c for p in ring] if geom.get("type") == "Polygon" else c


def _cache_datei(f: tuple[int, int]) -> Optional[Path]:
    if not CACHE_DIR:
        return None
    return Path(CACHE_DIR) / f"feld_{f[0]}_{f[1]}.json"


def _aus_cache(f: tuple[int, int], max_alter_s: float = MAX_ALTER_S) -> Optional[list]:
    p = _cache_datei(f)
    if not p or not p.is_file():
        return None
    try:
        if time.time() - p.stat().st_mtime > max_alter_s:
            return None
        d = json.loads(p.read_text(encoding="utf-8"))
        if d.get("version") != VERSION:
            return None
        return d.get("features") or []
    except (OSError, ValueError) as e:
        log.warning("[pisten] Feld %s unlesbar: %s", f, e)
        return None


def _in_cache(f: tuple[int, int], feats: list) -> None:
    p = _cache_datei(f)
    if not p:
        return
    try:
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps({"version": VERSION, "feld": list(f), "zeit": int(time.time()), "features": feats},
                                  ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        _ds.ersetzen(tmp, p, "pisten_feld", art=_ds.ART_CACHE)
    except OSError as e:
        log.warning("[pisten] Feld %s nicht gespeichert: %s", f, e)


def _overpass(query: str) -> dict:
    # Eigene Schleife statt highlights._http_overpass: dessen Ortsdaten-Abkürzung kennt keine Pisten.
    from . import highlights as _hl
    letzter: Optional[Exception] = None
    for i, url in enumerate(_hl.OVERPASS_SERVER):
        try:
            return _hl._http_overpass_einmal(url, query, TIMEOUT_S + 10)
        except Exception as e:  # noqa: BLE001
            letzter = e
            log.warning("[pisten] Overpass Versuch %d/%d (%s): %s", i + 1, len(_hl.OVERPASS_SERVER),
                        url.split("/")[2], str(e)[:80])
            time.sleep(1.0 + i)
    raise letzter if letzter else RuntimeError("Overpass")


def laden(coords: list, *, http: Optional[Callable[[str], dict]] = None, nur_cache: bool = False,
          fortschritt: Optional[Callable[[int, int], None]] = None) -> dict:
    """Pisten und Lifte rund um den Track.

    Rückgabe: {ok, features, felder, aus_cache, fehlend, zu_gross, n_pisten, n_lifte}. `nur_cache`: nichts
    abfragen (Video-Render: der Probelauf hat die Felder schon geholt; fehlt eins, lieber ohne als warten)."""
    felder = felder_fuer(coords)
    if not felder:
        return {"ok": False, "fehler": "kein_track", "features": [], "felder": 0}
    if len(felder) > MAX_FELDER:
        return {"ok": False, "fehler": "zu_gross", "zu_gross": True, "features": [], "felder": len(felder)}
    holen = http or _overpass
    feats: list[dict] = []
    aus_cache = 0
    fehlend: list = []
    with _LOCK:   # zwei Fenster/Render gleichzeitig: dieselben Felder nicht doppelt abfragen
        offen = []
        for f in felder:
            gecacht = _aus_cache(f)
            if gecacht is not None:
                feats.extend(gecacht)
                aus_cache += 1
            else:
                offen.append(f)
        if offen and nur_cache:
            fehlend = [list(f) for f in offen]
        elif offen:
            if fortschritt:
                try:
                    fortschritt(aus_cache, len(felder))
                except Exception:  # noqa: BLE001
                    pass
            try:
                neu = geojson_aus_overpass(holen(abfrage(*[_feld_bbox(f) for f in offen])))
                # je Feld speichern, was es berührt — so nutzt die nächste Tour im Skigebiet die Felder einzeln
                je_feld: dict = {f: [] for f in offen}
                for ft in neu:
                    for f in _felder_der_linie(_punkte(ft["geometry"])) & je_feld.keys():
                        je_feld[f].append(ft)
                for f, fl in je_feld.items():
                    _in_cache(f, fl)
                feats.extend(neu)
            except Exception as e:  # noqa: BLE001
                log.warning("[pisten] %d Felder: %s", len(offen), e)
                for f in offen:
                    alt = _aus_cache(f, max_alter_s=float("inf"))   # lieber alte Daten als keine
                    if alt is not None:
                        feats.extend(alt)
                    else:
                        fehlend.append(list(f))
    # Wege an Feldgrenzen kommen aus beiden Feldern → einmal
    einmal: dict = {}
    for ft in feats:
        k = (ft["properties"].get("osm"), json.dumps(ft["geometry"]["coordinates"][:2]))
        einmal.setdefault(k, ft)
    feats = list(einmal.values())
    n_l = sum(1 for ft in feats if ft["properties"].get("art") == "lift")
    n_f = sum(1 for ft in feats if ft["properties"].get("flaeche"))
    log.info("[pisten] %d Felder (%d aus dem Speicher, %d fehlen): %d Pisten, %d Lifte, %d Flächen",
             len(felder), aus_cache, len(fehlend), len(feats) - n_l - n_f, n_l, n_f)
    return {"ok": not fehlend or bool(feats), "features": feats, "felder": len(felder), "aus_cache": aus_cache,
            "fehlend": fehlend, "n_pisten": len(feats) - n_l - n_f, "n_lifte": n_l, "n_flaechen": n_f}
