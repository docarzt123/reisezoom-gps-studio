"""
GPX-Parsing + Stats. Wrapper um gpxpy mit ergonomischen Helfern für UI/Renderer.
"""
from __future__ import annotations

import math

from core import i18n as _i18n  # 29.09.2026 — Meldungen in der App-Sprache
import bisect
import json
import os
from dataclasses import dataclass, field
from datetime import datetime, timezone
from math import radians, sin, cos, sqrt, atan2
from typing import List, Optional

import gpxpy
import gpxpy.gpx
from gpxpy import gpxfield as _gpxfield
from gpxpy import parser as _gpxparser

from . import sensors as _sensors
from . import trackio as _tio


@dataclass
class TrackPoint:
    lat: float
    lon: float
    ele: Optional[float]
    time: Optional[str]  # ISO-8601 UTC, None wenn nicht im GPX
    # v0.9.483 — Etappen-Nummer. Eine GPX kann mehrere <trkseg>/<trk> enthalten: sechs an
    # verschiedenen Tagen gelaufene Etappen sind EIN File. Über eine Segmentgrenze darf
    # NICHT gerechnet werden — die Luftlinie zwischen Etappenende und nächstem Start ist
    # keine gelaufene Strecke, und die Nacht dazwischen keine Gehzeit.
    seg: int = 0
    # kumulative Felder, von compute_cumulative() befüllt
    dist_m: float = 0.0      # kumulierte Distanz in Metern bis hier
    elapsed_s: float = 0.0   # kumulierte Zeit seit Track-Start; bei mehreren Etappen die
                             # SUMME der Etappen-Zeiten (Pausen dazwischen zählen nicht)
    # v0.9.330 — Sensor-Zusatzwerte pro Punkt (FIT-HR/Power/Temp/…, GPX-Extensions).
    # Geometrie/abgeleitete Werte (Distanz/Tempo/Steigung) gehören NICHT hier rein.
    extra: dict = field(default_factory=dict)


@dataclass
class TrackStats:
    n_points: int
    distance_m: float          # Gesamtstrecke in Metern
    duration_s: float          # Gesamtzeit in Sekunden (0 falls keine Timestamps)
    ascent_m: float            # Höhenmeter bergauf
    descent_m: float           # Höhenmeter bergab
    ele_min: Optional[float]   # minimale Höhe
    ele_max: Optional[float]   # maximale Höhe
    bbox: dict                 # {min_lat, max_lat, min_lon, max_lon}
    name: Optional[str]        # GPX-Track-Name
    moving_time_s: float = 0.0   # Bewegungs-/Netto-Zeit in Sekunden (Pausen abgezogen)
    max_speed_kmh: float = 0.0   # Spitzentempo in km/h (Spike-gekappt)
    # v0.9.330 — vorhandene Sensorfelder [{key,label,unit}] (FIT/GPX-Extensions).
    sensor_fields: list = field(default_factory=list)
    # v0.9.483 — Anzahl Etappen (<trkseg>/<trk>). 1 = normale Einzeltour.
    n_segments: int = 1
    # 23.08.2026 — Name je Etappe (Reihenfolge = Etappennummer). Bei
    # zusammengeführten Touren ist das der Tour-Name; Übergänge heißen "".
    seg_names: list = field(default_factory=list)
    # v0.9.501 — Tour-Ebene aus FIT (session/sport/device_info/weather), roh.
    # Leer bei GPX ohne Sidecar — kein Format außer FIT liefert so etwas.
    tour_meta: dict = field(default_factory=dict)
    # 10.09.2026 (Track-Check): Punkte, deren <time> ohne Z/Offset kam und als UTC
    # übernommen wurde — der Inspektor zeigt das als grauen Hinweis (Geotagger!).
    zeit_ohne_zone: int = 0
    # 30.11.2026 — Punkte mit unmöglicher Koordinate (|lat| > 90, |lon| > 180, NaN), beim Lesen verworfen
    punkte_verworfen: int = 0


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Großkreis-Distanz in Metern."""
    R = 6371000.0
    p1, p2 = radians(lat1), radians(lat2)
    dp = radians(lat2 - lat1)
    dl = radians(lon2 - lon1)
    a = sin(dp / 2) ** 2 + cos(p1) * cos(p2) * sin(dl / 2) ** 2
    return 2 * R * atan2(sqrt(a), sqrt(1 - a))


def _compute_ascent_descent(eles, smooth_window: int = 5, threshold_m: float = 3.0, schritte: list | None = None):
    """Bergauf/Bergab in Metern aus einer Liste von Höhenwerten.

    Naive Methode (jeder positive dz wird summiert) überzählt bei GPS-Tracks
    massiv, weil GPS-Höhe pro Sample ±5–10 m rauscht. Dieser Algorithmus
    nutzt zwei Techniken:

    1. **Moving-Average-Smoothing** (Fenster `smooth_window`) glättet
       kurzes Rauschen weg.
    2. **Hysterese-Referenzpunkt**: wir merken den letzten „bestätigten"
       Höhen-Bezugspunkt. Erst wenn die aktuelle Höhe um mindestens
       `threshold_m` davon abweicht, übernehmen wir die Differenz und
       setzen den Referenzpunkt neu. Damit werden Mini-Auf-und-Abs durch
       Rauschen herausgefiltert — eine echte Steigung wird aber sauber
       summiert weil sie kontinuierlich über das Threshold hinausgeht.

    None-Werte in `eles` (= Punkte ohne Höhe) werden mit dem letzten
    gültigen Wert vor-/zurück-gefüllt.

    Liefert `(ascent_m, descent_m)`. `schritte` (Liste) bekommt jede übernommene Änderung als (Index, auf, ab) —
    für die laufenden Summen in `tour_kumuliert`.
    """
    if not eles:
        return 0.0, 0.0
    # None auf nächsten gültigen Wert mappen. 30.11.2026 — führende Lücken mit dem ersten echten Wert
    # füllen (wie oben beschrieben): vorher standen dort 0 m, und der Sprung 0 → erste Höhe zählte als Anstieg.
    last_valid = next((float(e) for e in eles if e is not None), None)
    clean = []
    for e in eles:
        if e is not None:
            last_valid = float(e)
        clean.append(last_valid if last_valid is not None else 0.0)
    if all(c == 0.0 for c in clean):
        return 0.0, 0.0
    # Moving-Average
    win = max(1, int(smooth_window))
    if win > 1 and len(clean) >= win:
        half = win // 2
        smoothed = []
        for i in range(len(clean)):
            lo = max(0, i - half)
            hi = min(len(clean), i + half + 1)
            window = clean[lo:hi]
            smoothed.append(sum(window) / len(window))
    else:
        smoothed = clean[:]
    # Hysterese-Referenzpunkt: erst wenn current vom letzten Bezugspunkt
    # um >= threshold abweicht, wird die Differenz übernommen.
    ascent = 0.0
    descent = 0.0
    th = float(threshold_m)
    ref = smoothed[0]
    for k in range(1, len(smoothed)):
        cur = smoothed[k]
        dz = cur - ref
        if dz >= th:
            ascent += dz
            ref = cur
            if schritte is not None:
                schritte.append((k, dz, 0.0))
        elif dz <= -th:
            descent += -dz
            ref = cur
            if schritte is not None:
                schritte.append((k, 0.0, -dz))
        # sonst: cur ist „im Rauschband" um ref → nichts machen,
        # ref bleibt stehen. Wenn die Bewegung weitergeht, übersteigt
        # cur irgendwann zwingend das Threshold + wird übernommen.
    return ascent, descent


def _hoehen_null_als_fehlend(pts) -> bool:
    """Steht an allen Punkten mit Höhe genau 0 m, sind das keine Messwerte,
    sondern ein Platzhalter des Geräts. Dann werden alle Höhen auf None gesetzt.
    Gibt True zurück, wenn umgestellt wurde."""
    hat_null = False
    for p in pts:
        if p.ele is None:
            continue
        if p.ele != 0:
            return False
        hat_null = True
    if not hat_null:
        return False
    for p in pts:
        p.ele = None
    return True


def _hoehen_laeufe(pts):
    """Indizes der Punkte, über die Auf-/Abstieg gerechnet wird: je Etappe getrennt, Punkte mit `rz_flach` trennen
    wie eine Etappengrenze und zählen nicht (s. `parse_gpx`). Läufe mit nur einem Punkt fallen weg."""
    seg_start = 0
    for i in range(1, len(pts) + 1):
        if i == len(pts) or pts[i].seg != pts[seg_start].seg:
            lauf: list = []
            for j in list(range(seg_start, i)) + [None]:
                if j is None or pts[j].extra.get("rz_flach"):
                    if len(lauf) > 1:
                        yield lauf
                    lauf = []
                else:
                    lauf.append(j)
            seg_start = i


def tour_kumuliert(pts) -> dict:
    """Laufende Summen je Punkt — genau die Rechnungen der Tourwerte (`parse_gpx`/`compute_moving_and_max`):
    `hoch`/`runter` (m) und `bewegt` (s) bis einschließlich Punkt k. Der letzte Wert ist ascent_m / descent_m /
    moving_time_s der Tour; die Differenz zweier Stellen ist der Wert dazwischen. 11.11.2026 (Marc: „alles
    angleichen“) — der Daten-Animator liest daraus seine Info-Leiste, statt auf der ausgedünnten Kurve zu rechnen."""
    n = len(pts)
    hoch = [0.0] * n
    runter = [0.0] * n
    for lauf in _hoehen_laeufe(pts):
        schritte: list = []
        _compute_ascent_descent([pts[j].ele for j in lauf], smooth_window=5, threshold_m=3.0, schritte=schritte)
        for k, a, d in schritte:
            hoch[lauf[k]] += a
            runter[lauf[k]] += d
    bew = _bewegt_segmente(pts)
    bewegt = [0.0] * n
    sh = sr = sb = 0.0
    for k in range(n):
        sh += hoch[k]; sr += runter[k]; sb += bew[k]
        hoch[k], runter[k], bewegt[k] = sh, sr, sb
    return {"hoch": hoch, "runter": runter, "bewegt": bewegt}


def _tempo_gefiltert(cum_time: list, cum_dist: list) -> list:
    """Segment-Tempo (m/s, Segment i = Punkt i → i+1) nach dem Median-Filter
    (Fenster 5) — die Grundlage des Spitzentempos in `compute_moving_and_max`.
    Eigene Funktion seit 24.09.2026, damit `arten_stats` die Spitze eines
    Abschnitts aus der Rechnung über den GANZEN Track nimmt: am Rand eines
    kurzen Stücks ist das Fenster gekappt und ließ GPS-Sprünge durch
    (Fahrt-Box zeigte 553 km/h, die Gesamt-Box 112)."""
    seg = []  # Segment-Geschwindigkeiten in m/s
    for i in range(1, len(cum_time)):
        dt = cum_time[i] - cum_time[i - 1]
        seg.append((cum_dist[i] - cum_dist[i - 1]) / dt if dt > 0 else 0.0)
    HW_MED = 2  # ±2 → Fenster 5; killt isolierte Einzel-/Doppel-Ausreißer
    # 14.09.2026: Median von Hand statt `statistics.median` (dieselbe Rechnung:
    # sortieren, Mitte bzw. Mittel der zwei mittleren) — bei 150 000 Punkten
    # sparte das den Funktionsaufruf-Overhead je Fenster, Ergebnis bitgleich.
    ns = len(seg)
    out = []
    for i in range(ns):
        lo = i - HW_MED if i > HW_MED else 0
        hi = i + HW_MED + 1
        if hi > ns:
            hi = ns
        w = sorted(seg[lo:hi])
        k = len(w)
        out.append(w[k // 2] if k % 2 == 1 else (w[k // 2 - 1] + w[k // 2]) / 2)
    return out


def compute_moving_and_max(pts: List[TrackPoint]) -> tuple[float, float]:
    """Bewegungszeit (s) + Spitzentempo (km/h) aus Trackpunkten.

    WICHTIG: immer auf der **vollen Auflösung** rechnen, NIE auf den fürs
    Rendering heruntergerechneten Punkten — Downsampling glättet den Peak weg
    (Nutzer-Feedback: gemessene 43 km/h wurden zu niedrig angezeigt).

    - **Spitzentempo**: **Median-Filter** (Fenster 5) über die Segment-
      Geschwindigkeiten, dann das Maximum. Der Median ist **skalenfrei** — er
      vergleicht jeden Punkt mit seinen Nachbarn, NICHT mit einer festen km/h-
      Grenze. Damit funktioniert er identisch für Wandern (5 km/h), Radfahren
      (40+), Auto/Zug/Flug (200+): isolierte GPS-Ausreißer/Teleports (1–2
      verrutschte Punkte) fallen raus, echtes ANHALTENDES Tempo (ein Sprint über
      mehrere Sekunden = viele Nachbarpunkte) bleibt voll erhalten. KEIN
      absoluter Cap mehr — der würde schnelle Tracks fälschlich abschneiden.
      (Nutzer-Feedback: Wanderung zeigte 7,4 km/h obwohl nie >7 — GPS-Sprung.)
    - **Bewegungszeit**: 60-Sekunden-Gleitfenster. Ein Segment zählt als
      Bewegung, wenn die *Netto-Verschiebung* (Luftlinie Fenster-Anfang→Ende)
      pro Zeit ≥ 0,6 km/h liegt. Damit gilt langsames Bergauf-Gehen (1 km/h
      echte Bewegung) NICHT als Pause, echtes Stehenbleiben dagegen schon.
    """
    n = len(pts)
    if n < 2:
        return 0.0, 0.0
    has_time = bool(pts[-1].elapsed_s) and any(p.time for p in pts)
    if not has_time:
        return 0.0, 0.0
    cum_time = [p.elapsed_s for p in pts]
    cum_dist = [p.dist_m for p in pts]

    # --- Spitzentempo: Median-Filter (Fenster 5), KEIN absoluter km/h-Cap ---
    # Der Median ist skalenfrei: ein einzelner GPS-Sprung wird von seinen 4
    # Nachbarn überstimmt (egal ob bei 5 oder 500 km/h), echtes anhaltendes
    # Tempo (≥3 Nachbarpunkte einig) bleibt. Ein fester Cap würde nur schnelle
    # Tracks (Auto/Zug/Flug) fälschlich beschneiden.
    gefiltert = _tempo_gefiltert(cum_time, cum_dist)
    max_ms = max(gefiltert) if gefiltert else 0.0

    # --- Bewegungszeit: 60s-Gleitfenster, Netto-Verschiebung (s. _bewegt_segmente) ---
    moving_s = 0.0
    for dt_seg in _bewegt_segmente(pts):
        if dt_seg:
            moving_s += dt_seg
    # 30.11.2026 (Drohnenflug: „Ø 13,8 km/h, Spitze 12,0 km/h“) — bei mehr als einem Punkt je Sekunde und Zeitstempeln in
    # ganzen Sekunden wechseln die Segment-Tempi zwischen zu langsam und zu schnell, der Median nimmt die langsamen. Die
    # Spitze kann nie unter dem Schnitt der Bewegung liegen: dann gilt der Schnitt (nur aus bewegten Segmenten gerechnet,
    # ein Sprung zwischen Etappen zählt nicht mit).
    if moving_s > 0:
        # Ein einzelner GPS-Sprung (Segment mehr als dreimal so schnell wie seine Nachbarn laut Filter) darf den Schnitt
        # nicht heben, sonst käme er über diesen Umweg doch in die Spitze. Der Zeitstempel-Wechsel oben macht höchstens
        # Faktor 2 aus und bleibt drin.
        weg = zeit = 0.0
        for i, dt_seg in enumerate(_bewegt_segmente(pts)):
            if dt_seg and i > 0:
                d = cum_dist[i] - cum_dist[i - 1]
                if d > 0 and d / dt_seg > 3.0 * gefiltert[i - 1]:
                    continue
                zeit += dt_seg
                if d > 0:
                    weg += d
        schnitt = weg / zeit if zeit > 0 else 0.0
        if gefiltert and schnitt > max_ms * (1 + 1e-9):
            # nicht über das schnellste ungefilterte Segment hinaus (ein einzelner Ausreißer bleibt gekappt)
            roh = [(cum_dist[i] - cum_dist[i - 1]) / (cum_time[i] - cum_time[i - 1])
                   for i in range(1, n) if cum_time[i] > cum_time[i - 1]]
            max_ms = min(schnitt, max(roh)) if roh else schnitt
    return moving_s, max_ms * 3.6


def _bewegt_segmente(pts) -> list:
    """Je Punkt i die Dauer des Segments i-1 → i, wenn es als Bewegung zählt, sonst 0 (Index 0 immer 0) — die
    Rechnung der Bewegungszeit aus `compute_moving_and_max` (60-s-Gleitfenster, Netto-Verschiebung ≥ 0,6 km/h).
    Eigene Funktion seit 11.11.2026, damit `tour_kumuliert` dieselbe Zeit je Stelle liefert."""
    n = len(pts)
    out = [0.0] * n
    if n < 2 or not (bool(pts[-1].elapsed_s) and any(p.time for p in pts)):
        return out
    cum_time = [p.elapsed_s for p in pts]
    HW = 60.0
    FLOOR_MS = 0.6 / 3.6
    for i in range(1, n):
        dt_seg = cum_time[i] - cum_time[i - 1]
        if dt_seg <= 0:
            continue
        mid = 0.5 * (cum_time[i] + cum_time[i - 1])
        aa = max(0, min(bisect.bisect_left(cum_time, mid - HW), i - 1))
        bb = min(n - 1, max(bisect.bisect_right(cum_time, mid + HW) - 1, i))
        wdt = cum_time[bb] - cum_time[aa]
        if wdt <= 0:
            continue
        net = _haversine_m(pts[aa].lat, pts[aa].lon, pts[bb].lat, pts[bb].lon)
        if (net / wdt) >= FLOOR_MS:
            out[i] = dt_seg
    return out


def _ext_localname(tag) -> str:
    return str(tag).rsplit("}", 1)[-1].lower()


_EXT_KEY_CACHE: dict = {}


def _ext_key(tag):
    ln = _ext_localname(tag)
    if ln in _sensors.GPXTPX_READ:
        return _sensors.GPXTPX_READ[ln]
    if ln in _sensors.RZ_READ:
        # Reisezoom-Logger (Android): rz:hdg/pitch/lux/… → kanonische Keys
        return _sensors.RZ_READ[ln]
    if ln in ("power", "powerinwatts"):
        return "power"
    if ln == "rz_flach":
        # 07.10.2026 (Etappen) — Punkt einer geplanten Etappe im Flug, auf dem Wasser oder in der
        # Bahn: Höhe nur zur Anzeige (flach), zählt nicht zu Bergauf/Bergab
        return "rz_flach"
    return None


def _read_point_extensions(gp) -> dict:
    """Liest Standard-Extensions eines gpxpy-Punkts → {key: float}.
    Namespace-agnostisch: durchsucht den Extension-Teilbaum nach bekannten
    lokalen Tag-Namen — gpxtpx/gpxpx (hr/cad/atemp/power, Strava/Garmin) UND
    den Reisezoom-Logger-Namespace rz: (hdg/pitch/lux/…, Android-App)."""
    out: dict = {}
    exts = getattr(gp, "extensions", None) or []
    for el in exts:
        try:
            nodes = [el] + list(el.iter())
        except Exception:
            nodes = [el]
        for n in nodes:
            txt = (getattr(n, "text", None) or "").strip()
            if not txt:
                continue
            # 14.09.2026: Tag → Schlüssel einmal je Tag-Name nachschlagen (die
            # Namen wiederholen sich in jedem Punkt), statt je Knoten neu zu zerlegen.
            tag = getattr(n, "tag", "")
            try:
                key = _EXT_KEY_CACHE[tag]
            except (KeyError, TypeError):
                key = _ext_key(tag)
                try:
                    _EXT_KEY_CACHE[tag] = key
                except TypeError:
                    pass
            if key is None:
                continue
            try:
                out[key] = float(txt)
            except ValueError:
                pass
    return out


def _sidecar_path(gpx_path: str) -> str:
    base = gpx_path[:-4] if gpx_path.lower().endswith(".gpx") else gpx_path
    return base + ".sensors.json"


def _load_sidecar_into(pts: List[TrackPoint], gpx_path: str, roh=None) -> dict:
    """Lädt `<gpx>.sensors.json` (Variante B) und mergt index-gleich in extra.
    Fehlt die Datei (Track ohne Sensoren / alter Cache) → still no-op.

    30.11.2026 — nie mehr blind index-gleich: Passt die Länge zu den gelesenen Punkten, gilt Index = Index;
    passt sie zu allen Punkten der Datei (auch verworfenen, `roh` = (Dateiindex je Punkt, Anzahl)), wird über
    den Dateiindex zugeordnet. Sonst keine Sensorwerte und eine Warnung im Log — lieber ohne Puls als mit
    verrutschtem.

    Rückgabe: die Tour-Ebene aus der Sidecar (v0.9.501) oder `{}`.
    """
    sc = _sidecar_path(gpx_path)
    if not os.path.exists(sc):
        return {}
    try:
        with open(sc, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        values = {k: v for k, v in (data.get("values") or {}).items() if isinstance(v, list)}
        n = len(pts)
        laengen = {len(v) for v in values.values()}
        if not values:
            zuordnung = None
        elif laengen == {n}:
            zuordnung = range(n)
        elif roh is not None and laengen == {roh[1]}:
            zuordnung = roh[0]
        else:
            import logging as _logging
            _logging.getLogger(__name__).warning(
                "Sensor-Begleitdatei passt nicht zum Track (%s Werte, %d Punkte) — ohne Sensorwerte: %s",
                sorted(laengen), n, sc)
            zuordnung = None
        if zuordnung is not None:
            for key, arr in values.items():
                for i, j in enumerate(zuordnung):
                    v = arr[j]
                    if v is not None:
                        pts[i].extra[key] = v
        tour = data.get("tour")
        return tour if isinstance(tour, dict) else {}
    except Exception:
        return {}  # defekte Sidecar darf den Track-Load NICHT kippen


# 22.08.2026 — Fremdformate (FIT/TCX/KML/…) laufen durch dieselbe Tür. Die App
# setzt beim Start den Cache-Ordner; dann konvertiert `parse_gpx` selbst, statt
# dass jede der 17 Aufrufstellen in app.py an `_ensure_gpx` denken muss. Ein
# Beta-Tester-Log zeigte 412 UnicodeDecodeErrors aus `animator_pace_map`, weil
# dort der rohe .fit-Pfad ankam (Archiv mit 103.000 FIT-Dateien).
IMPORT_CACHE_DIR: Optional[str] = None


def _als_gpx(path: str) -> str:
    if not path or os.path.splitext(path)[1].lower() == ".gpx" or not IMPORT_CACHE_DIR:
        return path
    try:
        from . import imports as _imp
        if not _imp.is_convertible(path):
            return path
        return _imp.ensure_gpx(path, IMPORT_CACHE_DIR)
    except Exception:
        return path      # der eigentliche Parse-Fehler ist dann die bessere Meldung


# Etappenname, an dem eine Übergangs-Etappe erkannt wird (siehe core/merge.py).
UEBERGANG_NAME = "rz:uebergang"


def etappen_reihen(pts, seg_names=None) -> dict:
    """23.08.2026 (Marc: „Statistiken für die Teilstücke und für das Ganze") —
    Reihen je Punkt für die Etappen-Anzeige im Overlay:

      nr    – Etappennummer (1-basiert, NUR Touren; im Übergang die davor)
      d0/t0 – Strecke/Zeit am Anfang dieser Etappe → „in dieser Etappe" ist
              schlicht `cumDist[i] - d0[i]`
      name  – Etappenname je Punkt (aus den <trk>-Namen)
      gesamt – Anzahl der Tour-Etappen (ohne Übergänge)
    """
    n = len(pts)
    nr = [0] * n
    d0 = [0.0] * n
    t0 = [0.0] * n
    namen = [""] * n
    if not n:
        return {"nr": nr, "d0": d0, "t0": t0, "name": namen, "gesamt": 0}
    seg_names = list(seg_names or [])
    zaehler = 0
    letzte_seg = None
    akt_d0 = akt_t0 = 0.0
    akt_name = ""
    for i, p in enumerate(pts):
        ueberg = bool(p.extra.get("rz_uebergang"))
        if p.seg != letzte_seg:
            letzte_seg = p.seg
            if not ueberg:
                zaehler += 1
                akt_d0, akt_t0 = p.dist_m, p.elapsed_s
                akt_name = seg_names[p.seg] if p.seg < len(seg_names) else ""
        nr[i] = zaehler
        d0[i], t0[i] = akt_d0, akt_t0
        namen[i] = akt_name
    return {"nr": nr, "d0": d0, "t0": t0, "name": namen, "gesamt": zaehler}


def etappen_stats(pts) -> dict:
    """23.09.2026 (Overlay-Boxen, Bezug je Etappe) — Kennzahlen je Tour-Etappe,
    gleiche Nummerierung wie `etappen_reihen` (Übergänge zählen nicht mit).

    {"<nr>": {distance_m, duration_s, moving_time_s, max_speed_kmh, ascent_m,
              descent_m, ele_max, ele_min, start_epoch, end_epoch}}
    Auf den VOLLEN Punkten rechnen (Tempo-Spitzen, s. compute_moving_and_max).
    Leer, wenn es nur eine Etappe gibt.
    """
    from . import zeitzone as _zz
    gruppen = []
    letzte_seg = None
    for p in pts or []:      # Zählweise wortgleich zu etappen_reihen
        ueberg = bool(p.extra.get("rz_uebergang"))
        if p.seg != letzte_seg:
            letzte_seg = p.seg
            if not ueberg:
                gruppen.append([])
        if not ueberg and gruppen:
            gruppen[-1].append(p)
    if len(gruppen) < 2:
        return {}
    out = {}
    for nr, g in enumerate(gruppen, start=1):
        if not g:
            continue
        eles = [q.ele for q in g if q.ele is not None]
        asc, desc = _compute_ascent_descent(eles) if len(eles) >= 2 else (0.0, 0.0)
        mov, vmax = compute_moving_and_max(g)
        ep = [e for e in (_zz.epoch_von_iso(q.time) for q in g) if e is not None]
        out[str(nr)] = {
            "distance_m": max(0.0, g[-1].dist_m - g[0].dist_m),
            "duration_s": max(0.0, g[-1].elapsed_s - g[0].elapsed_s),
            "moving_time_s": mov, "max_speed_kmh": vmax,
            "ascent_m": asc, "descent_m": desc,
            "ele_max": max(eles) if eles else None, "ele_min": min(eles) if eles else None,
            "start_epoch": ep[0] if ep else None, "end_epoch": ep[-1] if ep else None,
        }
    return out


# 24.09.2026 — Kennzahlen je Bewegungsart. Welche Arten zählen:
# alles, was Bewegung ist; Pausen, Übernachtungen und Unsicheres nicht.
ARTEN_MIT_ZAHLEN = ("wanderung", "spaziergang", "gehen", "laufen", "rad", "fahrt",
                    "uebersetzen", "wassersport", "flug")   # 11.11.2026 + Flug


def arten_stats(pts, bereiche) -> dict:
    """Kennzahlen je Bewegungsart über die Logbuch-Bereiche ({art, t0, t1} in
    Epoch) — gleiche Form wie `etappen_stats`, Schlüssel `art:<art>`. Mehrere
    Bereiche derselben Art werden zusammengezählt (Strecke, Zeit, Höhenmeter),
    Tempo-Spitze und Höhen sind Maximum/Minimum. Auf den VOLLEN Punkten rechnen.
    Leer ohne Bereiche oder ohne Zeitstempel."""
    from . import zeitzone as _zz
    if not pts or not bereiche:
        return {}
    ep = [_zz.epoch_von_iso(p.time) for p in pts]
    # Spitzentempo aus dem Filter über den ganzen Track (s. _tempo_gefiltert)
    hat_zeit = bool(pts[-1].elapsed_s) and any(p.time for p in pts)
    tempo = _tempo_gefiltert([p.elapsed_s for p in pts], [p.dist_m for p in pts]) if hat_zeit else []
    je = {}
    for b in bereiche:
        try:
            art = str(b.get("art") or "")
            t0, t1 = float(b.get("t0")), float(b.get("t1"))
        except (TypeError, ValueError, AttributeError):
            continue
        if art not in ARTEN_MIT_ZAHLEN or t1 <= t0:
            continue
        idx = [i for i, e in enumerate(ep) if e is not None and t0 <= e <= t1]
        if len(idx) < 2:
            continue
        g = [pts[i] for i in idx]
        eles = [q.ele for q in g if q.ele is not None]
        asc, desc = _compute_ascent_descent(eles) if len(eles) >= 2 else (0.0, 0.0)
        mov, _vmax_stueck = compute_moving_and_max(g)
        vmax = max((tempo[i] for i in range(idx[0], min(idx[-1], len(tempo)))), default=0.0) * 3.6
        e0 = _zz.epoch_von_iso(g[0].time)
        e1 = _zz.epoch_von_iso(g[-1].time)
        x = je.setdefault("art:" + art, {"distance_m": 0.0, "duration_s": 0.0, "moving_time_s": 0.0,
                                         "max_speed_kmh": 0.0, "ascent_m": 0.0, "descent_m": 0.0,
                                         "ele_max": None, "ele_min": None,
                                         "start_epoch": None, "end_epoch": None})
        x["distance_m"] += max(0.0, g[-1].dist_m - g[0].dist_m)
        x["duration_s"] += max(0.0, g[-1].elapsed_s - g[0].elapsed_s)
        x["moving_time_s"] += float(mov or 0.0)
        x["max_speed_kmh"] = max(x["max_speed_kmh"], float(vmax or 0.0))
        x["ascent_m"] += asc
        x["descent_m"] += desc
        if eles:
            x["ele_max"] = max(eles) if x["ele_max"] is None else max(x["ele_max"], max(eles))
            x["ele_min"] = min(eles) if x["ele_min"] is None else min(x["ele_min"], min(eles))
        if e0 is not None and (x["start_epoch"] is None or e0 < x["start_epoch"]):
            x["start_epoch"] = e0
        if e1 is not None and (x["end_epoch"] is None or e1 > x["end_epoch"]):
            x["end_epoch"] = e1
    return je


def unsichtbare_bereiche(pts) -> list:
    """Punkt-Indexbereiche [i, j], deren Linie NICHT gezeichnet werden darf
    (23.08.2026): die Sprünge über Etappengrenzen und die unsichtbaren
    Übergänge aus dem Zusammenführen. Zusammenhängende Bereiche werden
    verschmolzen. Die Vorschau (`segMaskExpr`) und der Render (`__rzSegMask`)
    bekommen genau diese Liste — beide müssen dieselbe Antwort zeichnen."""
    roh = []
    for i in range(1, len(pts)):
        a, b = pts[i - 1], pts[i]
        versteckt = ((a.extra.get("rz_uebergang") and not a.extra.get("rz_uebergang_sichtbar"))
                     or (b.extra.get("rz_uebergang") and not b.extra.get("rz_uebergang_sichtbar")))
        if a.seg != b.seg or versteckt:
            roh.append([i - 1, i])
    if not roh:
        return []
    out = [roh[0]]
    for r in roh[1:]:
        if r[0] <= out[-1][1]:
            out[-1][1] = max(out[-1][1], r[1])
        else:
            out.append(r)
    return out


def laufpunkt_aus_bereiche(pts) -> list:
    """Wo der Laufpunkt nichts zu suchen hat: in den unsichtbaren Übergängen
    (dort fliegt nur die Kamera)."""
    roh = [[i, i] for i, p in enumerate(pts)
           if p.extra.get("rz_uebergang") and not p.extra.get("rz_uebergang_sichtbar")]
    if not roh:
        return []
    out = [roh[0]]
    for r in roh[1:]:
        if r[0] <= out[-1][1] + 1:
            out[-1][1] = r[1]
        else:
            out.append(r)
    return out


# ── 14.09.2026 (Nacht-Review): schneller GPX-Leseweg ─────────────────────────
# gpxpy baut jeden Punkt über eine generische Feld-Reflexion auf (20+ Felder je
# Punkt, `deepcopy` jeder Extension): 150 000 Punkte = 3,2 s von 4,2 s Gesamtzeit.
# `parse_gpx` braucht davon nur Name, Tracks/Segmente/Routen und je Punkt
# lat/lon/ele/time/extensions. Dieser Weg liest GENAU das aus demselben Baum, den
# gpxpy selbst bauen würde (gleiche Vorverarbeitung), und prüft dabei jedes Feld,
# an dem gpxpy mit einer Ausnahme scheitern würde (Pflicht-lat/lon, Zahlenfelder,
# `fix`, `bounds`). Passt irgendetwas nicht ins einfache Muster, liest gpxpy wie
# bisher — auf demselben Baum, also ohne doppeltes XML-Parsen. Ergebnis und
# Fehlerverhalten bleiben identisch (Wächter: tests/test_gpx_schnell_gleich.py).
# Nur für die geprüfte gpxpy-Fassung und den Standard-XML-Parser.
_GPXPY_GEPRUEFT = "1.6.2"


class _NichtEinfach(Exception):
    """Der schnelle Weg gibt ab — gpxpy liest."""


class _SP:  # Punkt
    __slots__ = ("latitude", "longitude", "elevation", "time", "extensions")


class _SSeg:
    __slots__ = ("points",)


class _STrack:
    __slots__ = ("name", "segments")


class _SGpx:
    __slots__ = ("name", "tracks", "routes")


_PUNKT_FLOAT = frozenset(("magvar", "geoidheight", "hdop", "vdop", "pdop", "ageofdgpsdata"))
_PUNKT_INT = frozenset(("sat", "dgpsid"))
_FIX_ERLAUBT = ("none", "2d", "3d", "dgps", "pps", "3")
_UTC = timezone.utc


def _zahl_pruefen(text, art) -> None:
    if text is not None:
        art(text.strip())          # ValueError → gpxpy würde scheitern


def _zeit_lesen(text):
    if text is None:
        return None
    # Häufigster Fall „2026-05-01T08:00:00Z" ohne Regex; alles andere wie gpxpy.
    if (len(text) == 20 and text[19] == "Z" and text[10] == "T" and text[4] == "-"
            and text[7] == "-" and text[13] == ":" and text[16] == ":"):
        y, mo, d, h, mi, se = text[0:4], text[5:7], text[8:10], text[11:13], text[14:16], text[17:19]
        if (y.isdigit() and mo.isdigit() and d.isdigit() and h.isdigit() and mi.isdigit()
                and se.isdigit() and y.isascii() and (mo + d + h + mi + se).isascii()):
            try:
                return datetime(int(y), int(mo), int(d), int(h), int(mi), int(se), 0, _UTC)
            except ValueError:
                return None
    try:
        return _gpxfield.parse_time(text)
    except Exception:  # noqa: BLE001 — gpxpy verschluckt ungültige Zeiten ebenso
        return None


def _punkt_lesen(el, v11: bool, trkpt10: bool):
    lat = el.get("lat")
    lon = el.get("lon")
    if lat is None or lon is None:
        raise _NichtEinfach
    p = _SP()
    p.latitude = float(lat.strip())
    p.longitude = float(lon.strip())
    ele = zeit = ext = None
    gesehen = None                 # nur für seltene Zahlenfelder
    for c in el:
        tag = c.tag
        # gpxpy nimmt per find() jeweils nur das ERSTE Kind eines Namens
        if tag == "ele":
            if ele is None:
                ele = c
        elif tag == "time":
            if zeit is None:
                zeit = c
        elif tag == "extensions":
            if ext is None:
                ext = c
        elif tag in _PUNKT_FLOAT or tag in _PUNKT_INT or tag == "fix" or (
                trkpt10 and (tag == "course" or tag == "speed")):
            if gesehen is None:
                gesehen = set()
            if tag in gesehen:
                continue
            gesehen.add(tag)
            if tag == "fix":
                if c.text is not None and c.text not in _FIX_ERLAUBT:
                    raise _NichtEinfach
            else:
                _zahl_pruefen(c.text, int if tag in _PUNKT_INT else float)
    if ele is None:
        p.elevation = None
    else:
        t = ele.text
        p.elevation = None if t is None else float(t.strip())
    p.time = None if zeit is None else _zeit_lesen(zeit.text)
    p.extensions = list(ext) if (v11 and ext is not None) else []
    return p


def _bounds_pruefen(el) -> None:
    if el is None:
        return
    for a in ("minlat", "maxlat", "minlon", "maxlon"):
        _zahl_pruefen(el.get(a), float)


def _text_von(el, tag):
    k = el.find(tag)
    return None if k is None else k.text


def _schnell_aus_baum(root, version):
    v11 = version == "1.1"
    g = _SGpx()
    if v11:
        md = root.find("metadata")
        g.name = None if md is None else _text_von(md, "name")
        if md is not None:
            _bounds_pruefen(md.find("bounds"))
    else:
        g.name = _text_von(root, "name")
        _bounds_pruefen(root.find("bounds"))
    g.tracks = []
    g.routes = []
    for kind in root:
        tag = kind.tag
        if tag == "wpt":
            _punkt_lesen(kind, v11, False)        # nur prüfen
        elif tag == "rte":
            _zahl_pruefen(_text_von(kind, "number"), int)
            r = _STrack()
            r.name = _text_von(kind, "name")
            r.segments = [_punkt_lesen(k, v11, False) for k in kind if k.tag == "rtept"]
            g.routes.append(r)
        elif tag == "trk":
            _zahl_pruefen(_text_von(kind, "number"), int)
            t = _STrack()
            t.name = _text_von(kind, "name")
            t.segments = []
            for sg in kind:
                if sg.tag == "trkseg":
                    s = _SSeg()
                    s.points = [_punkt_lesen(k, v11, not v11) for k in sg if k.tag == "trkpt"]
                    t.segments.append(s)
            g.tracks.append(t)
    return g


def _gpx_lesen(quelle):
    """Wie `gpxpy.parse(quelle)` für die Zwecke von `parse_gpx` — nur schneller.

    Liefert entweder das eigene schlanke Objekt (Routen tragen ihre Punkte in
    `.segments`, siehe `parse_gpx`) oder das gpxpy-Objekt; `parse_gpx` liest aus
    beiden über `_routen_punkte`.
    """
    if gpxpy.__version__ != _GPXPY_GEPRUEFT or _gpxparser.library() != "STDLIB":
        return gpxpy.parse(quelle)
    import re as _re
    parser = _gpxparser.GPXParser(quelle)
    # ── Vorverarbeitung 1:1 aus gpxpy.parser.GPXParser.parse (1.6.2) ──
    for namespace in _re.findall(r'\sxmlns:?[^=]*="[^"]+"', parser.xml):
        prefix, _, uri = namespace[6:].partition('=')
        prefix = prefix.lstrip(':')
        if prefix == '':
            prefix = 'defaultns'
        else:
            if prefix.startswith("ns"):
                _gpxparser.mod_etree.register_namespace("noglobal_" + prefix, uri.strip('"'))
            else:
                _gpxparser.mod_etree.register_namespace(prefix, uri.strip('"'))
        parser.gpx.nsmap[prefix] = uri.strip('"')
    schema_loc = _re.search(r'\sxsi:schemaLocation="[^"]+"', parser.xml)
    if schema_loc:
        _, _, value = schema_loc.group(0).partition('=')
        parser.gpx.schema_locations = value.strip('"').split()
    parser.xml = _re.sub(r"""\sxmlns=(['"])[^'"]+\1""", '', parser.xml, count=1)
    try:
        root = _gpxparser.mod_etree.XML(parser.xml)
    except Exception as e:
        raise gpxpy.gpx.GPXXMLSyntaxException(f'Error parsing XML: {e}', e) from e
    if root is None:
        raise gpxpy.gpx.GPXException('Document must have a `gpx` root node.')
    version = root.get('version')
    try:
        return _schnell_aus_baum(root, version)
    except (_NichtEinfach, ValueError, TypeError, AttributeError):
        _gpxfield.gpx_fields_from_xml(parser.gpx, root, version)
        return parser.gpx


def _routen_punkte(route):
    return route.segments if isinstance(route, _STrack) else route.points


import re as _re_enc  # noqa: E402
_XML_KODIERUNG = _re_enc.compile(rb"""^(?:\xef\xbb\xbf)?\s*<\?xml[^>]*?encoding\s*=\s*["']([A-Za-z0-9._-]+)["']""")
_ELE_KOMMA = _re_enc.compile(r"<ele>\s*(-?\d+),(\d+)\s*</ele>")


def _text_aus_bytes(roh: bytes) -> str:
    """GPX-Bytes in Text — 30.11.2026: nach der Kodierung, die die Datei selbst angibt.
    Vorher fest UTF-8: Dateien mit `encoding="ISO-8859-1"`/`"windows-1252"` (ältere Garmin-,
    Navi- und Windows-Programme) brachen mit UnicodeDecodeError ab, sobald ein Umlaut darin stand."""
    if roh[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return roh.decode("utf-16", errors="replace")
    m = _XML_KODIERUNG.match(roh[:300])
    kod = m.group(1).decode("ascii").lower() if m else "utf-8"
    if kod.replace("_", "-") in ("utf-8", "utf8"):
        try:
            return roh.decode("utf-8")
        except UnicodeDecodeError:
            # „UTF-8" angegeben, aber Windows-Zeichen geschrieben — kommt vor; lieber lesen als abweisen
            return roh.decode("cp1252", errors="replace")
    try:
        return roh.decode(kod, errors="replace")
    except LookupError:
        return roh.decode("utf-8", errors="replace")


def _gpx_lesen_text(text: str):
    """`_gpx_lesen` mit einer Nachsicht: 30.11.2026 — Komma als Dezimaltrenner in `<ele>`
    („30,5", deutsche Exportprogramme) ließ die GANZE Datei scheitern. Nur wenn das Lesen
    scheitert, werden solche Höhen auf Punkt umgeschrieben und es wird noch einmal gelesen."""
    try:
        return _gpx_lesen(text)
    except (gpxpy.gpx.GPXException, ValueError):
        neu = _ELE_KOMMA.sub(r"<ele>\1.\2</ele>", text) if isinstance(text, str) else text
        if neu == text:
            raise
        return _gpx_lesen(neu)


def _wert_ok(lat, lon) -> bool:
    """Gültige Koordinate? 30.11.2026 — lat 95/lon 200 (kaputte Logger) wurden übernommen und ergaben
    tausende Kilometer Strecke. Die Regel selbst steht EINMAL in core/trackio.punkt_gueltig."""
    return _tio.punkt_gueltig(lat, lon)


def parse_gpx(path: str, text: str | None = None) -> tuple[List[TrackPoint], TrackStats]:
    """Liest eine GPX-Datei (oder ein konvertierbares Fremdformat, siehe
    IMPORT_CACHE_DIR), gibt Trackpunkte (mit kumulierten Werten) + Stats zurück.

    `text` (31.08.2026, Beta-Tester-Befund (NAS)): Wer die Datei schon gelesen hat,
    reicht den Inhalt herein — dann wird sie hier NICHT erneut geöffnet. Der
    Archiv-Scan öffnete jede GPX zweimal (Parse + Quell-Erkennung); über SMB
    ist jede Öffnung ein Netz-Roundtrip."""
    if text is not None:
        gpx = _gpx_lesen_text(text)
    elif str(path).lower().endswith(".gz"):
        # 02.09.2026 — Der Versionsspeicher der Bibliothek legt Touren
        # gzip-komprimiert ab (Schnitt 1). Das ist
        # kein Sonderfall der App: `.gpx.gz` liefern auch Strava-Exporte und
        # etliche Logger, es hat vorher nur niemand lesen können.
        import gzip as _gzip
        with _gzip.open(path, "rb") as fh:
            gpx = _gpx_lesen_text(_text_aus_bytes(fh.read()))
    else:
        path = _als_gpx(path)
        with open(path, "rb") as fh:
            gpx = _gpx_lesen_text(_text_aus_bytes(fh.read()))

    pts: List[TrackPoint] = []
    _zeiten: list = []   # 14.09.2026: UTC-datetime je Punkt (spart das Rück-Parsen der ISO-Texte)
    seg_namen: List[str] = []
    _ohne_zone = 0
    _verworfen = 0
    _roh_n = 0           # 30.11.2026 — Punkte in der Datei (auch verworfene) und Dateiindex je gelesenem Punkt,
    _roh_idx: list = []  # damit die Sensor-Begleitdatei auch dann richtig zugeordnet wird
    # 03.09.2026 (Beta-Tester, 3 zusammengeführte Routen): Der Name der DATEI
    # steht in <metadata><name> — das Zusammenführen schreibt den gewählten
    # Namen genau dorthin, jede Etappe behält ihren eigenen <trk><name>. Bisher
    # gewann der erste Track („01 - Leon Astorga"), der gewählte Name („3 Rutas")
    # tauchte nirgends auf. Metadaten-Name zuerst, Track-Name als Rückfall.
    name = (str(gpx.name).strip() if getattr(gpx, "name", None) else None) or None
    seg_no = -1          # v0.9.483 — läuft über ALLE Tracks/Segmente hinweg weiter
    for track in gpx.tracks:
        # 23.08.2026 — Übergangs-Etappe aus dem Zusammenführen mehrerer Touren
        # (core/merge.py). Sie gehört zu keiner Tour: Strecke und Zeit lassen sie
        # aus, und die unsichtbare Variante wird auch nicht gezeichnet.
        _tn = str(track.name or "")
        _ueberg = _tn.startswith(UEBERGANG_NAME)
        _ueberg_sichtbar = _tn.startswith(UEBERGANG_NAME + "-sichtbar")
        if not name and track.name and not _ueberg:
            name = track.name
        for seg in track.segments:
            _gute = [(_roh_n + _k, p) for _k, p in enumerate(seg.points) if _wert_ok(p.latitude, p.longitude)]
            _roh_n += len(seg.points)
            _verworfen += len(seg.points) - len(_gute)
            if _gute:
                seg_no += 1      # leere Segmente erzeugen keine Lücke
                seg_namen.append("" if _ueberg else _tn)
            for _ri, p in _gute:
                _roh_idx.append(_ri)
                t_iso = None
                _t_utc = None
                if p.time is not None:
                    if not p.time.tzinfo:
                        _ohne_zone += 1
                    t = p.time if p.time.tzinfo else p.time.replace(tzinfo=timezone.utc)
                    _t_utc = t.astimezone(timezone.utc)
                    t_iso = _t_utc.isoformat()
                _zeiten.append(_t_utc)
                _extra = _read_point_extensions(p)   # gpxtpx/gpxpx (Strava/Garmin)
                if _ueberg:
                    _extra["rz_uebergang"] = 1.0
                    if _ueberg_sichtbar:
                        _extra["rz_uebergang_sichtbar"] = 1.0
                pts.append(
                    TrackPoint(
                        lat=p.latitude,
                        lon=p.longitude,
                        ele=p.elevation,
                        time=t_iso,
                        seg=max(0, seg_no),
                        extra=_extra,
                    )
                )

    if not pts:
        # 22.08.2026 — Routen (<rte>/<rtept>) als Track lesen. Geplante Etappen
        # aus Planungstools (BaseCamp, Wikiloc, „Route" statt „Track") kommen so
        # daher — vorher „GPX enthält keine Trackpunkte" und die Datei fehlte im
        # Archiv (Nutzer-Video: „06a" neben „06" wird nicht erkannt). Jede Route
        # ist ihre eigene Etappe; ohne Zeitstempel zählt sie automatisch als geplant.
        for route in gpx.routes:
            if not name and route.name:
                name = route.name
            _rp = [p for p in _routen_punkte(route) if _wert_ok(p.latitude, p.longitude)]
            _verworfen += len(_routen_punkte(route)) - len(_rp)
            if _rp:
                seg_no += 1
                seg_namen.append(str(route.name or ""))
            for p in _rp:
                t_iso = None
                _t_utc = None
                if p.time is not None:
                    if not p.time.tzinfo:
                        _ohne_zone += 1
                    t = p.time if p.time.tzinfo else p.time.replace(tzinfo=timezone.utc)
                    _t_utc = t.astimezone(timezone.utc)
                    t_iso = _t_utc.isoformat()
                _zeiten.append(_t_utc)
                pts.append(TrackPoint(lat=p.latitude, lon=p.longitude, ele=p.elevation,
                                      time=t_iso, seg=max(0, seg_no), extra={}))
    if not pts:
        raise ValueError(_i18n.t_aktiv("gpx.err_keine_punkte", "GPX enthält keine Trackpunkte"))
    # 30.11.2026 — „NaN“/„inf“ als Höhe ist keine Höhe: vorher Höhenmeter 0, ele_min/max NaN und
    # ein NaN in der Antwort an die Oberfläche (kein gültiges JSON).
    for _p in pts:
        if _p.ele is not None and not math.isfinite(_p.ele):
            _p.ele = None

    # v0.9.330 — Sensor-Sidecar (Variante B): index-gleiche Zusatzreihen mergen.
    _tour_meta = _load_sidecar_into(pts, path, (_roh_idx, _roh_n) if len(_roh_idx) == len(pts) else None)
    _seen_fields = set()
    for _p in pts:
        _seen_fields.update(_p.extra.keys())
    # 24.08.2026, am Rechner gefunden: `extra` trägt auch INTERNE Marker, keine
    # Messwerte. `rz_uebergang` stand dadurch als wählbares Datenfeld zwischen
    # Puls und Trittfrequenz — ein Wahrheitswert, den niemand einblenden will.
    # Interne Marker heißen alle `rz_uebergang…` und fliegen hier raus.
    _seen_fields -= {k for k in _seen_fields if str(k).startswith("rz_uebergang") or k == "rz_flach"}
    sensor_fields = _sensors.describe_fields(_seen_fields)

    # Manche Geräte und Apps schreiben „0 m“ an jeden Punkt, wenn sie keine
    # Höhe kennen. Steht überall genau 0, ist das keine Höhe — die Tour gilt
    # als „ohne Höhe“ (Strich statt „0 m“, Knopf „Höhen aus dem Gelände
    # ergänzen“). Ein einziger echter Wert genügt, dann bleibt alles, wie es ist.
    _hoehen_null_als_fehlend(pts)

    # Kumulierte Distanz/Zeit + Auf-/Abstieg
    eles_raw = [p.ele for p in pts if p.ele is not None]
    ele_min = min(eles_raw) if eles_raw else None
    ele_max = max(eles_raw) if eles_raw else None

    # Distanz + Zeit kumulieren.
    # v0.9.483 — an einer Etappengrenze wird WEDER Distanz NOCH Zeit addiert. Vorher war
    # `elapsed_s` schlicht „jetzt minus erster Zeitstempel"; bei einer Sechs-Etappen-Tour
    # steckten darin alle Nächte dazwischen (gemeldet: 12947 h statt der Gehzeit), und die
    # Luftlinien zwischen den Etappen blähten die Strecke auf (490 km statt 250 km).
    pts[0].dist_m = 0.0
    pts[0].elapsed_s = 0.0
    prev = pts[0]
    # 30.11.2026 — Zeit nur an einem Teil der Punkte (jeder zweite, Logger mit Aussetzern): vorher
    # zählte nur ein Paar direkt aufeinanderfolgender Zeitpunkte, Dauer und Bewegungszeit blieben 0.
    # Jetzt wird vom letzten Punkt MIT Zeit derselben Etappe gerechnet; die Punkte dazwischen bekommen
    # ihren Anteil nach Strecke (nur intern für `elapsed_s` — ihr `time` bleibt leer).
    _letzt_t = 0 if pts[0].time else None
    _luecken = []
    for _i in range(1, len(pts)):
        cur = pts[_i]
        # Übergänge gehören zu keiner Tour → wie eine Etappengrenze behandeln.
        same_seg = (cur.seg == prev.seg
                    and not cur.extra.get("rz_uebergang")
                    and not prev.extra.get("rz_uebergang"))
        if not same_seg:
            _letzt_t = None
        cur.dist_m = prev.dist_m + (
            _haversine_m(prev.lat, prev.lon, cur.lat, cur.lon) if same_seg else 0.0
        )
        if cur.time and _letzt_t is not None:
            # dieselben Zeitpunkte wie `fromisoformat(time)` — nur ohne Rück-Parsen
            dt = (_zeiten[_i] - _zeiten[_letzt_t]).total_seconds()
            cur.elapsed_s = pts[_letzt_t].elapsed_s + max(0.0, dt)
            if _letzt_t < _i - 1:
                _luecken.append((_letzt_t, _i))
        else:
            cur.elapsed_s = prev.elapsed_s
        if cur.time:
            _letzt_t = _i
        prev = cur
    for _a, _b in _luecken:
        _ea, _eb = pts[_a].elapsed_s, pts[_b].elapsed_s
        _da, _db = pts[_a].dist_m, pts[_b].dist_m
        for _k in range(_a + 1, _b):
            _f = ((pts[_k].dist_m - _da) / (_db - _da)) if _db > _da else (_k - _a) / (_b - _a)
            pts[_k].elapsed_s = _ea + _f * (_eb - _ea)

    # Auf-/Abstieg via geglätteter Höhe + Akkumulator-Threshold (Strava-Stil).
    # GPS-Höhe rauscht typisch ±5–10 m pro Sample → naive Summierung der dz-
    # Werte überzählt massiv. Stattdessen:
    #   1) Moving-Average über 5 Punkte glättet kurzes Rauschen
    #   2) Akkumulator akkumuliert Höhenänderung bis zu einem 3-m-Plateau-
    #      Wechsel — erst dann wird die akkumulierte Differenz übernommen.
    # Liefert Werte die deutlich besser zu Strava/Komoot passen.
    # Marc-Spec 2026-05-24: „Bergauf/bergab in den gesamtstats stimmt nicht".
    # v0.9.483 — je Etappe getrennt: der Höhenunterschied zwischen dem Ende einer Etappe
    # und dem Start der nächsten (anderer Ort, oft anderes Tal) ist kein Anstieg.
    # 07.10.2026 — Punkte mit `rz_flach` (Flug/Schiff/Bahn einer geplanten Etappe) zählen gar nicht: Läufe aus
    # „normalen“ Punkten werden einzeln gerechnet, ein flacher Abschnitt dazwischen trennt sie wie eine Etappengrenze.
    ascent = descent = 0.0
    for _lauf in _hoehen_laeufe(pts):   # 11.11.2026 — Läufe als eigene Funktion (auch für tour_kumuliert)
        _a, _d = _compute_ascent_descent([pts[_j].ele for _j in _lauf], smooth_window=5, threshold_m=3.0)
        ascent += _a
        descent += _d

    # Bewegungszeit + Spitzentempo auf voller Auflösung (siehe Helper-Docstring).
    moving_time_s, max_speed_kmh = compute_moving_and_max(pts)

    stats = TrackStats(
        n_points=len(pts),
        distance_m=pts[-1].dist_m,
        duration_s=pts[-1].elapsed_s,
        ascent_m=ascent,
        descent_m=descent,
        ele_min=ele_min,
        ele_max=ele_max,
        moving_time_s=moving_time_s,
        max_speed_kmh=max_speed_kmh,
        n_segments=(pts[-1].seg + 1),
        seg_names=seg_namen,
        bbox={
            "min_lat": min(p.lat for p in pts),
            "max_lat": max(p.lat for p in pts),
            "min_lon": min(p.lon for p in pts),
            "max_lon": max(p.lon for p in pts),
        },
        name=name,
        sensor_fields=sensor_fields,
        tour_meta=_tour_meta,
        zeit_ohne_zone=_ohne_zone,
        punkte_verworfen=_verworfen,
    )
    return pts, stats


def parse_waypoints(path: str) -> List[dict]:
    """Liest die GPX-`<wpt>`-Elemente (Points of Interest) einer Datei.

    Getrennt von `parse_gpx` weil die meisten Tracks keine Waypoints haben
    und der Höhen-Animator sie optional dazuholt. Liefert eine Liste
    `[{lat, lon, ele, name, desc, sym}]` — leer wenn keine vorhanden.
    gpxpy übernimmt das Namespace-Handling (gpx 1.0/1.1).
    """
    try:
        with open(path, "rb") as fh:
            gpx = gpxpy.parse(_text_aus_bytes(fh.read()))   # 30.11.2026 — Kodierung laut Datei
    except Exception:
        return []
    out: List[dict] = []
    for w in getattr(gpx, "waypoints", []) or []:
        try:
            lat = float(w.latitude)
            lon = float(w.longitude)
        except (TypeError, ValueError):
            continue
        out.append({
            "lat": lat,
            "lon": lon,
            "ele": float(w.elevation) if w.elevation is not None else None,
            "name": (w.name or "").strip(),
            "desc": (getattr(w, "description", None) or "").strip(),
            "sym": (getattr(w, "symbol", None) or "").strip(),
        })
    return out


def downsample_ecken(pts: List[TrackPoint], target: int = 500, min_abw_m: float = 4.0) -> List[TrackPoint]:
    """Wie `downsample` (gleich viele Punkte, gleichmäßig über die Reihenfolge — Timing und Reihen am Index bleiben),
    aber jeder Punkt darf innerhalb seines Abschnitts (± halber Abstand) auf die ECKE rutschen: den Punkt, der am
    weitesten von der Sehne zwischen den Abschnittsenden abweicht (ab `min_abw_m`). 11.10.2026 (Marc: „warum bleibt
    Garmin auf dem Weg und wir rennen übers Feld?“) — jeder n-te Punkt schnitt Kreuzungen gerade ab."""
    return [pts[i] for i in downsample_ecken_idx(pts, target, min_abw_m)]


def downsample_ecken_idx(pts: List[TrackPoint], target: int = 500, min_abw_m: float = 4.0) -> List[int]:
    """Indizes zu `downsample_ecken` (18.10.2026: die Vorschau-Reihen werden auf der VOLLEN Spur gerechnet und an
    genau diesen Stellen abgegriffen — Tempo und Steigung hängen so nicht davon ab, wie dicht die Linie ist)."""
    n = len(pts)
    if n <= target or target < 3:
        if n <= target:
            return list(range(n))
        step = (n - 1) / (target - 1) if target > 1 else 0
        return [round(i * step) for i in range(target)]
    step = (n - 1) / (target - 1)
    rad = math.pi / 180.0
    lat0 = pts[n // 2].lat * rad
    kx, ky = 6371000.0 * rad * math.cos(lat0), 6371000.0 * rad
    xy = [(p.lon * kx, p.lat * ky) for p in pts]
    idx = [0]
    for k in range(1, target - 1):
        lo = max(idx[-1] + 1, int(math.ceil((k - 0.5) * step)))
        hi = min(n - 2, int(math.floor((k + 0.5) * step)))
        mitte = min(max(round(k * step), lo), hi) if lo <= hi else lo
        best, bd = mitte, min_abw_m
        if hi - lo >= 2:
            (ax, ay), (bx, by) = xy[lo - 1], xy[hi + 1]
            dx, dy = bx - ax, by - ay
            ln = math.hypot(dx, dy) or 1e-9
            for j in range(lo, hi + 1):
                d = abs((xy[j][0] - ax) * dy - (xy[j][1] - ay) * dx) / ln
                if d > bd:
                    best, bd = j, d
        idx.append(best)
    idx.append(n - 1)
    return idx


def downsample(pts: List[TrackPoint], target: int = 500) -> List[TrackPoint]:
    """Reduziert Punkte auf ca. target Stück, gleichmäßig verteilt. Behält erste/letzte."""
    if len(pts) <= target:
        return pts
    step = (len(pts) - 1) / (target - 1)
    idx = [round(i * step) for i in range(target)]
    return [pts[i] for i in idx]


# ── Verteilung der Frames über den Track (v0.9.506) ─────────────────────────
# Bis hierher galt: Frame k zeigt Punkt k aus `downsample()` — also jeden n-ten
# AUFGEZEICHNETEN Punkt. Wie das aussieht, entscheidet damit allein das Gerät:
# löst es nach Strecke aus, wirkt die Animation gleichmäßig; löst es nach Zeit
# aus, zeigt sie das echte Tempo. Gemessen an echtem Material liegt dazwischen
# alles — eine Komoot-Datei hatte im Mittel 10,7 m je Punkt und einen einzelnen
# Sprung von 1121 m. Deshalb wird die Achse jetzt gewählt statt geerbt.

#: Bewegungsschwelle — dieselbe wie in `compute_moving_and_max()`. ⚠️ Die beiden
#: MÜSSEN übereinstimmen: sonst meldet die Statistik „2:00 h Stillstand" und der
#: Animator kürzt eine andere Zeit weg, und niemand kann sich die Differenz
#: erklären.
PAUSE_FLOOR_MS = 0.6 / 3.6
PAUSE_FENSTER_S = 60.0


def finde_pausen(pts: List[TrackPoint], min_dauer_s: float = 120.0) -> List[dict]:
    """Zusammenhängende Abschnitte ohne echte Fortbewegung.

    Pausen treten in **zwei Gestalten** auf und beide müssen erwischt werden:
    als eine große Zeitlücke zwischen zwei nah beieinander liegenden Punkten
    (die Auto-Pause des Geräts — gemessen bis 1898 s), und als viele Punkte, die
    sich am selben Fleck drängeln. Über die Zeitachse gerechnet fallen beide
    unter dieselbe Regel.

    Gibt Abschnitte `{"von_s", "bis_s", "dauer_s"}` auf der `elapsed_s`-Achse
    zurück, nur solche ab `min_dauer_s`.
    """
    n = len(pts)
    if n < 2 or not pts[-1].elapsed_s:
        return []
    cum_time = [p.elapsed_s for p in pts]

    steht = [False] * n          # steht[i] = Abschnitt i-1 → i ist Stillstand
    for i in range(1, n):
        if cum_time[i] - cum_time[i - 1] <= 0:
            continue
        mid = 0.5 * (cum_time[i] + cum_time[i - 1])
        aa = max(0, min(bisect.bisect_left(cum_time, mid - PAUSE_FENSTER_S), i - 1))
        bb = min(n - 1, max(bisect.bisect_right(cum_time, mid + PAUSE_FENSTER_S) - 1, i))
        wdt = cum_time[bb] - cum_time[aa]
        if wdt <= 0:
            continue
        net = _haversine_m(pts[aa].lat, pts[aa].lon, pts[bb].lat, pts[bb].lon)
        steht[i] = (net / wdt) < PAUSE_FLOOR_MS

    pausen: List[dict] = []
    i = 1
    while i < n:
        if not steht[i]:
            i += 1
            continue
        start = i - 1
        while i < n and steht[i]:
            i += 1
        von, bis = cum_time[start], cum_time[i - 1]
        if bis - von >= min_dauer_s:
            pausen.append({"von_s": von, "bis_s": bis, "dauer_s": bis - von})
    return pausen


def pausen_bericht(pts: List[TrackPoint], min_dauer_s: float = 120.0) -> dict:
    """Was der Nutzer wissen muss, bevor er den Schwellwert einstellt.

    Ohne diese Zahlen neben dem Regler stellt sie niemand richtig ein — deshalb
    liefert dieselbe Rechnung, die später kürzt, auch die Anzeige.
    """
    pausen = finde_pausen(pts, min_dauer_s)
    gesamt_s = pts[-1].elapsed_s if pts else 0.0
    steh_s = sum(p["dauer_s"] for p in pausen)
    return {
        "gesamt_s": gesamt_s,
        "pausen": len(pausen),
        "stillstand_s": steh_s,
        "laengste_s": max((p["dauer_s"] for p in pausen), default=0.0),
        "anteil": (steh_s / gesamt_s) if gesamt_s > 0 else 0.0,
        "hat_zeit": bool(gesamt_s),
    }


def _zeitachse_ohne_pausen(pts: List[TrackPoint], pausen: List[dict],
                           kappen_auf_s: float) -> List[float]:
    """Zeitachse, in der jede Pause nur noch `kappen_auf_s` Sekunden lang ist.

    Der Trick: die Pausen-Behandlung ist damit **kein Sonderfall im Renderer**,
    sondern steckt in der Achse. Wer danach gleichmäßig abtastet, bekommt die
    gekürzten Pausen automatisch — `kappen_auf_s = 0` ergibt „überspringen".
    """
    achse: List[float] = []
    versatz = 0.0
    j = 0
    for p in pts:
        t = p.elapsed_s
        # Alle Pausen, die vor diesem Punkt komplett abgeschlossen sind,
        # verkürzen alles Folgende um ihren gesparten Anteil.
        while j < len(pausen) and pausen[j]["bis_s"] <= t:
            versatz += max(0.0, pausen[j]["dauer_s"] - kappen_auf_s)
            j += 1
        # Steckt der Punkt MITTEN in einer Pause, wird innerhalb der Pause
        # anteilig gestaucht — sonst spränge die Achse an der Pausengrenze.
        if j < len(pausen) and pausen[j]["von_s"] < t < pausen[j]["bis_s"]:
            pa = pausen[j]
            anteil = (t - pa["von_s"]) / max(1e-9, pa["dauer_s"])
            achse.append(pa["von_s"] - versatz + anteil * kappen_auf_s)
        else:
            achse.append(t - versatz)
    return achse


def _interpoliere(a: TrackPoint, b: TrackPoint, f: float) -> TrackPoint:
    """Ein Zwischenpunkt zwischen zwei Messpunkten.

    ⚠️ Sensorwerte (Puls, Trittfrequenz, Leistung) müssen **mit**: sonst springt
    die Live-Anzeige im Video, während sich die Position sanft bewegt. Zahlen
    werden interpoliert, alles andere vom näheren Punkt übernommen.
    """
    if f <= 0:
        return a
    if f >= 1:
        return b
    def misch(x, y):
        if x is None or y is None:
            return x if f < 0.5 else y
        return x + (y - x) * f
    extra = dict(a.extra or {})
    for k, v in (b.extra or {}).items():
        av = (a.extra or {}).get(k)
        if isinstance(av, (int, float)) and isinstance(v, (int, float)):
            extra[k] = av + (v - av) * f
        elif k not in extra or f >= 0.5:
            extra[k] = v
    return TrackPoint(
        lat=a.lat + (b.lat - a.lat) * f,
        lon=a.lon + (b.lon - a.lon) * f,
        ele=misch(a.ele, b.ele),
        time=a.time if f < 0.5 else b.time,
        seg=a.seg if f < 0.5 else b.seg,
        dist_m=a.dist_m + (b.dist_m - a.dist_m) * f,
        elapsed_s=a.elapsed_s + (b.elapsed_s - a.elapsed_s) * f,
        extra=extra,
    )


def achsenwerte(pts: List[TrackPoint], achse: str, pausen: str = "trim",
                pause_ab_s: float = 120.0, pause_auf_s: float = 5.0) -> List[float]:
    """Die Achse, entlang der verteilt wird — Strecke oder bereinigte Zeit."""
    if achse == "time":
        pa = finde_pausen(pts, pause_ab_s) if pausen in ("trim", "skip") else []
        return _zeitachse_ohne_pausen(pts, pa, 0.0 if pausen == "skip" else pause_auf_s)
    return [p.dist_m for p in pts]


def _stuetzstellen(werte: List[float], target: int):
    """Für jede der `target` Stützstellen: (Index davor, Anteil bis zum nächsten).

    Geteilt von `resample()` (baut daraus Punkte) und `pace_index_map()` (baut
    daraus die Tabelle für die Vorschau). ⚠️ Beide MÜSSEN dieselbe Rechnung
    benutzen, sonst zeigt die Vorschau etwas anderes als das fertige Video —
    und genau dafür ist die Vorschau da.
    """
    spanne = werte[-1] - werte[0]
    j = 0
    for k in range(target):
        ziel = werte[0] + spanne * (k / max(1, target - 1))
        # ⚠️ `<=` statt `<`: bei „überspringen" fallen alle Punkte einer Pause
        # auf denselben Achsenwert. Mit `<` bliebe der Abtaster am ersten davon
        # hängen und mehrere Frames zeigten denselben Ort — also genau das
        # Stehenbleiben, das dieser Modus verhindern soll (gemessen: 6 von 200
        # Frames). Mit `<=` läuft er über das Plateau hinweg.
        while j < len(werte) - 2 and werte[j + 1] <= ziel:
            j += 1
        d = werte[j + 1] - werte[j]
        f = 0.0 if d <= 0 else (ziel - werte[j]) / d
        yield j, max(0.0, min(1.0, f))


def pace_index_map(pts: List[TrackPoint], n: int, achse: str = "raw",
                   pausen: str = "trim", pause_ab_s: float = 120.0,
                   pause_auf_s: float = 5.0) -> List[float]:
    """Tabelle „Fortschritt → Punkt-Index" mit `n` Stützstellen.

    Dafür da, dass die **Vorschau** in der App dieselbe Verteilung zeigt wie der
    spätere Render. Die Vorschau läuft im Browser über die Rohkoordinaten und
    wüsste sonst nichts von der gewählten Achse — sie zeigte immer „wie
    aufgezeichnet", während das Video etwas anderes tut.

    Zurück kommen Bruchteil-Indizes (12.4 = zwischen Punkt 12 und 13), damit die
    Vorschau weich läuft statt zu springen.
    """
    letzter = len(pts) - 1
    gerade = lambda: [letzter * (k / (n - 1)) for k in range(n)]
    if len(pts) < 2 or n < 2:
        return [0.0] * max(1, n)
    if achse == "time" and not pts[-1].elapsed_s:
        achse = "dist"              # ohne Zeitstempel gibt es keine Zeitachse
    if achse == "raw":
        return gerade()
    werte = achsenwerte(pts, achse, pausen, pause_ab_s, pause_auf_s)
    if werte[-1] - werte[0] <= 0:
        return gerade()
    return [j + f for j, f in _stuetzstellen(werte, n)]


def resample(pts: List[TrackPoint], target: int, achse: str = "raw",
             pausen: str = "trim", pause_ab_s: float = 120.0,
             pause_auf_s: float = 5.0) -> List[TrackPoint]:
    """Verteilt `target` Punkte gleichmäßig entlang der gewählten Achse.

    * `achse="raw"`   — jeder n-te aufgezeichnete Punkt (Verhalten bis v0.9.505)
    * `achse="dist"`  — gleichmäßig über die Strecke → sichtbar gleichbleibendes Tempo
    * `achse="time"`  — gleichmäßig über die Zeit → sichtbar das echte Tempo

    Bei `achse="time"` regelt `pausen`, was mit Standzeiten passiert:
    `"show"` (voll), `"trim"` (auf `pause_auf_s` gekürzt) oder `"skip"` (raus).

    `target` darf **größer** sein als die Zahl der Messpunkte: dann entstehen
    Zwischenwerte, und ein grob aufgezeichneter Track bewegt sich flüssig statt
    zu ruckeln. `downsample()` konnte das nie (es reduziert nur) — im Animator
    fällt das nicht auf, weil dort nie mehr Punkte verlangt werden als vorhanden.

    ⚠️ Ohne Zeitstempel gibt es keine Zeitachse — dann fällt die Funktion
    stillschweigend auf `"dist"` zurück. Die Oberfläche sperrt die Auswahl schon
    vorher, aber der Kern darf deshalb nicht abstürzen (geplante Routen ohne
    Zeit sind häufig: bei einem Archiv mit 709 Touren 304 Stück).
    """
    if len(pts) < 2 or target < 2:
        return pts[:target] if target >= 1 else pts
    if achse == "raw":
        if target <= len(pts):
            return downsample(pts, target)
        # v0.9.510 — „wie aufgezeichnet" HOCHtasten: die Achse ist der
        # Punkt-INDEX selbst. Damit bleibt der Rhythmus des Geräts exakt
        # erhalten — es entstehen nur Zwischenpositionen auf den vorhandenen
        # Wegstücken. (Strecken- oder Zeitachse würde die Verteilung ändern
        # und aus „raw" heimlich „even"/„real" machen.)
        werte = [float(i) for i in range(len(pts))]
        out = [_interpoliere(pts[j], pts[j + 1], f)
               for j, f in _stuetzstellen(werte, target)]
        out[0], out[-1] = pts[0], pts[-1]
        return out

    hat_zeit = bool(pts[-1].elapsed_s)
    if achse == "time" and not hat_zeit:
        achse = "dist"

    werte = achsenwerte(pts, achse, pausen, pause_ab_s, pause_auf_s)
    if werte[-1] - werte[0] <= 0:
        return downsample(pts, target)

    out: List[TrackPoint] = [
        _interpoliere(pts[j], pts[j + 1], f)
        for j, f in _stuetzstellen(werte, target)
    ]
    out[0], out[-1] = pts[0], pts[-1]
    return out


def punkte_nach_anteilen(pts: List[TrackPoint], anteile: List[float]) -> List[TrackPoint]:
    """Punkte an vorgegebenen Stellen (0..1 über den Track) — für die Tempo-Kurve.

    08.09.2026: Die Kurve (core/tempo.py) sagt für jedes Bild, WO auf der Strecke
    es steht. Der Render baut daraus seine Punktliste, statt selbst zu verteilen.
    Damit zeigen Vorschau und Video dieselbe Bewegung, auch mit Halten und
    gebremsten Abschnitten.
    """
    if len(pts) < 2 or not anteile:
        return list(pts)
    n1 = len(pts) - 1
    raus: List[TrackPoint] = []
    for a in anteile:
        x = max(0.0, min(1.0, float(a))) * n1
        j = min(n1 - 1, int(x))
        raus.append(_interpoliere(pts[j], pts[j + 1], x - j))
    raus[0] = pts[0]
    raus[-1] = pts[-1]
    return raus

