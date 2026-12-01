"""
GPX-Inspektor / Track-Editing (v0.9.233 — Marc-Idee, Nutzer-Bug-Report (c)).

Lädt den VOLLEN Roh-Track (jeder GPS-Punkt, NICHT das 800-Downsample der
Render-Pipeline) und schreibt einen editierten Track zurück. Die eigentliche
Heil-/Einfüge-Logik läuft im Frontend (interaktiv auf der Karte); hier nur
Laden (alle Punkte inkl. ele + time) und Speichern als neues GPX.

Konsistenz-Prinzip (Marc): beim „Heilen" werden nur Position + Höhe interpoliert,
die ZEITSTEMPEL bleiben — dadurch korrigiert sich die Geschwindigkeit von selbst
(gleiche Zeit, saubere kurze Strecke statt Reflektions-Spike). Beim Einfügen
neuer Punkte (Lücke füllen) werden lat/lon/ele UND time interpoliert.
"""
from __future__ import annotations

from core import i18n as _i18n  # 29.09.2026 — Meldungen in der App-Sprache
import math
import os
from datetime import datetime, timezone
from typing import List, Optional

from . import gpx as cgpx
from . import dateischutz as _ds  # 14.09.2026: jeder Datei-Eingriff geprüft + gesichert



# ── E2: eingebettete Tour-Kennung `rz:id` ────────────────────────
# Hybrid-Beschluss Q2: das Register führt, aber sobald UNSERE Werkzeuge eine
# Datei ohnehin schreiben, wandert die Kennung mit hinein — so erkennt jeder
# Rechner die Tour wieder, auch wenn die Geometrie (Heilen!) längst eine
# andere ist. Fremde Dateien werden NIE ungefragt angefasst.
import re as _re
import uuid as _uuid
from pathlib import Path as _P

_RZ_ID_RE = _re.compile(r"<rz:id>\s*(tour_[0-9a-f]{12})\s*</rz:id>")


def read_rz_id(path) -> str:
    """Eingebettete Tour-Kennung lesen (steht im metadata-Kopf; 32 KB reichen)."""
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            kopf = f.read(32768)
        m = _RZ_ID_RE.search(kopf)
        return m.group(1) if m else ""
    except OSError:
        return ""


def embed_rz_id(path, tour_id: str) -> bool:
    """Kennung in eine GPX schreiben, die WIR gerade geschrieben haben.
    Vorhandene Kennung wird ersetzt; sonst kommt ein metadata/extensions-Block
    direkt hinter den <gpx>-Öffner (metadata muss laut Schema zuerst stehen)."""
    if not tour_id or not str(path).lower().endswith(".gpx"):
        return False
    try:
        text = _P(path).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return False
    if _RZ_ID_RE.search(text):
        neu = _RZ_ID_RE.sub(f"<rz:id>{tour_id}</rz:id>", text, count=1)
    else:
        m = _re.search(r"<gpx\b[^>]*>", text)
        if not m:
            return False
        oeffner = m.group(0)
        if "xmlns:rz=" not in oeffner:
            oeffner_neu = oeffner[:-1] + ' xmlns:rz="https://reisezoom.com/gpx/1">'
            text = text.replace(oeffner, oeffner_neu, 1)
            m = _re.search(r"<gpx\b[^>]*>", text)
        einschub = f"<rz:id>{tour_id}</rz:id>"
        # Ein selbstschließendes <metadata/> zuerst zu einem Paar aufmachen —
        # sonst gibt es kein </metadata>, an dem der Einschub hängen kann, und
        # die Suche danach warf ein ValueError bis vor die Tür.
        selbst = _re.search(r"<metadata\b[^>]*/>", text)
        if selbst:
            text = text[:selbst.start()] + "<metadata></metadata>" + text[selbst.end():]
            m = _re.search(r"<gpx\b[^>]*>", text)
        mm = _re.search(r"<metadata\b[^>]*>", text)
        ende = text.find("</metadata>")
        trk = text.find("<trk")
        # Vorhandenes <metadata> auch dann nutzen, wenn die Datei gar keinen
        # <trk> hat: reine <rte>-Routen (Komoot, Outdooractive) werden bewusst
        # als Touren eingelesen. Vorher verglich der Code gegen find("<trk"),
        # das ohne Track -1 liefert — die Bedingung wurde falsch und der
        # else-Zweig legte ein ZWEITES <metadata> an. Das Schema erlaubt es
        # genau einmal; strenge Leser lehnen die Datei danach ab.
        if mm and ende >= mm.end() and (trk < 0 or mm.start() < trk):
            ext = _re.search(r"<extensions\b[^>]*>", text[mm.end():ende])
            if ext:
                pos = mm.end() + ext.end()
                neu = text[:pos] + einschub + text[pos:]
            else:
                neu = text[:ende] + f"<extensions>{einschub}</extensions>" + text[ende:]
        else:
            pos = m.end()
            neu = (text[:pos]
                   + f"\n  <metadata><extensions>{einschub}</extensions></metadata>"
                   + text[pos:])
    # Auch hier atomar: das Ziel ist die Original-Tour des Nutzers.
    tmp = f"{path}.{os.getpid()}.{_uuid.uuid4().hex[:8]}.tmp"
    _ds.nutzer_ziel(tmp)   # eigene Zwischendatei neben dem Ziel
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(neu)
            fh.flush()
            os.fsync(fh.fileno())
        _ds.ersetzen(tmp, path, "gpx_speichern")   # Ziel = Tour des Nutzers → vorher gesichert
        return True
    except OSError:
        return False
    finally:
        try:
            if os.path.exists(tmp):
                _ds.loeschen(tmp, "gpx_speichern", art=_ds.ART_TEMP)
        except OSError:
            pass


def load_points(path: str) -> dict:
    """Alle Track-Punkte mit Index, lat, lon, ele, time (ISO-UTC) laden.

    Returns {ok, points:[{i,lat,lon,ele,time}], count, has_time, has_ele, bbox}.
    """
    pts, stats = cgpx.parse_gpx(path)
    out = []
    has_time = False
    has_ele = False
    for i, p in enumerate(pts):
        if p.time:
            has_time = True
        if p.ele is not None:
            has_ele = True
        out.append({
            "i": i,
            "lat": float(p.lat),
            "lon": float(p.lon),
            "ele": (None if p.ele is None else float(p.ele)),
            "time": p.time,  # ISO-String oder None
            # 02.09.2026, Audit: Die Etappe muss mit. Höhenmeter werden je
            # Etappe gerechnet (der Sprung zwischen zwei Etappen ist kein
            # Anstieg) — ohne diese Angabe kann der Inspektor nicht dieselbe
            # Zahl zeigen wie das Archiv.
            "seg": int(getattr(p, "seg", 0) or 0),
        })
    # Hat der Quell-Track FIT/TCX-Sensoren? (→ Frontend zeigt Hinweis, dass sie
    # beim Speichern erhalten bleiben). extra ist nur intern, geht nicht raus.
    has_sensors = any(getattr(p, "extra", None) for p in pts)
    bbox = getattr(stats, "bbox", None) or {}
    # 20.10.2026 — Datumsgrenze: nur der Ausschnitt fortlaufend; Punkte (bearbeitet, gespeichert) bleiben wie in der Datei
    try:
        from core import route as _route
        bbox = _route.bbox_anzeige(bbox, [[p.lon, p.lat] for p in pts]) or bbox
    except Exception:  # noqa: BLE001
        pass
    return {
        "ok": True,
        "points": out,
        "count": len(out),
        "has_time": has_time,
        "has_ele": has_ele,
        "has_sensors": has_sensors,
        "bbox": bbox,
        # 10.09.2026 (Track-Check): Zeiten ohne Zeitzone, als UTC übernommen
        "local_time_n": int(getattr(stats, "zeit_ohne_zone", 0) or 0),
    }


def _parse_iso(s: Optional[str]) -> Optional[datetime]:
    if not s:
        return None
    try:
        # ISO-8601, evtl. mit 'Z'
        t = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if t.tzinfo is None:
            t = t.replace(tzinfo=timezone.utc)
        return t
    except Exception:
        return None


def save_points(
    points: List[dict], out_path: str, *, name: str = "Geheilt",
    src_path: Optional[str] = None, fmt: str = "gpx",
    sources: Optional[List[str]] = None,
) -> dict:
    """Editierten Track schreiben — als GPX **oder TCX**, mit eingebetteten Sensoren.

    points = [{lat, lon, ele?, time?, oi?}] in Reihenfolge. `oi` = Original-Index
    im Quell-Track (vom Frontend durchgereicht); eingefügte Punkte haben kein `oi`.

    v0.9.335 (Nutzer-Feedback): Sensoren werden jetzt **direkt in die Datei**
    geschrieben (gpxtpx HR/Trittfrequenz/Temperatur + `<power>` im GPX, native
    Felder im TCX — Garmin/Strava lesen das), nicht mehr nur in den Sidecar. So
    geht beim portablen Weitergeben nichts verloren. Zusätzlich wird für GPX der
    Sidecar `<out>.sensors.json` geschrieben (verlustfrei auch für exotische
    Geräte-Felder wie grd_pct/ngp beim Re-Import in Reisezoom).

    `fmt` ∈ {"gpx", "tcx"}. Sensorwerte unveränderter/geheilter Punkte bleiben
    exakt (über `oi`), eingefügte Punkte werden interpoliert.

    Returns {ok, out_path, count, sensors_kept, fmt}.
    """
    if not points or len(points) < 2:
        return {"ok": False, "error": _i18n.t_aktiv("gpxedit.err_zu_wenige", "Zu wenige Punkte zum Speichern")}
    fmt = (fmt or "gpx").lower()
    if fmt not in ("gpx", "tcx"):
        fmt = "gpx"

    # 30.11.2026 — eingefügte Punkte (ohne seg) erben Etappe und Quelldatei vom Vorgänger; das si=0, das die
    # Oberfläche für sie schickt, stimmt im angehängten Teil nicht (Sensoren würden dort neu angesetzt).
    from . import trackio as _tio
    points = _tio.seg_erben(points)
    pts: List[dict] = []
    oi_list: List[Optional[int]] = []   # Original-Index (oder None) je gültigem Punkt
    si_list: List[int] = []             # v0.9.456: Nummer der Quelldatei je Punkt
    for p in points:
        try:
            lat = float(p["lat"]); lon = float(p["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        ele = p.get("ele")
        ele_f = None
        if ele is not None:
            try:
                ele_f = float(ele)
            except (TypeError, ValueError):
                ele_f = None
        if ele_f is not None and not math.isfinite(ele_f):
            ele_f = None   # 30.11.2026 — „NaN“ ist keine Höhe
        oi = p.get("oi")
        si = p.get("si")
        si = si if isinstance(si, int) and si >= 0 else 0
        seg = p.get("seg")
        # 07.09.2026 — Originalindex mitgeben: core/gpxpatch übernimmt unveränderte Punkte samt Erweiterungen
        # 30.11.2026 — Etappe (`seg`) und Quelldatei (`si`) auch: sonst klebte gpxpatch beim Speichern
        # mit geänderter Punktzahl (Heilen, Löschen, Ausdünnen) alle Etappen zu einer zusammen.
        pts.append({"lat": lat, "lon": lon, "ele": ele_f, "time": p.get("time"), "extra": {},
                    **({"i": oi} if isinstance(oi, int) else {}),
                    **({"seg": seg} if isinstance(seg, int) and not isinstance(seg, bool) and seg >= 0 else {}),
                    "si": si})
        oi_list.append(oi if isinstance(oi, int) else None)
        si_list.append(si)
    if len(pts) < 2:
        return {"ok": False, "error": _i18n.t_aktiv("gpxedit.err_zu_wenige_gueltige", "Zu wenige gültige Punkte")}

    # Sensoren re-indizieren und an die Punkte hängen (für den eingebetteten Export).
    out_extra = _reindex_extra(oi_list, src_path, si_list=si_list, sources=sources)
    has_sensors = bool(out_extra) and any(out_extra)
    if has_sensors:
        for pt, ex in zip(pts, out_extra):
            pt["extra"] = ex or {}

    from . import trackio as ctrackio
    # 07.09.2026 — verlustfrei: Metadaten/Namen/Erweiterungen der Quell-GPX bleiben (core/gpxpatch)
    _orig = None
    try:
        if fmt == "gpx" and src_path and str(src_path).lower().endswith(".gpx") and os.path.exists(src_path):
            with open(src_path, "rb") as _f:
                _orig = _f.read()
    except OSError:
        _orig = None
    data, _mime = ctrackio.export_payload(pts, fmt, name, original=_orig)

    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    # Atomar schreiben. „Im Archiv ersetzen" gibt hier die ORIGINAL-Datei des
    # Nutzers als Ziel an; ein `open(..., "wb")` kürzt sie sofort auf 0. Bricht
    # der Vorgang danach ab (Absturz, volle Platte, Netzlaufwerk weg), liegt am
    # Platz der Tour ein Torso. Gleiche Begründung wie beim `.rzpart` des
    # Renderers: am Ziel darf nie eine halbe Datei stehen.
    _roh = data if isinstance(data, (bytes, bytearray)) else str(data).encode("utf-8")
    _tmp = f"{out_path}.{os.getpid()}.{_uuid.uuid4().hex[:8]}.tmp"
    _ds.nutzer_ziel(_tmp)   # eigene Zwischendatei neben dem Ziel
    try:
        with open(_tmp, "wb") as fh:
            fh.write(_roh)
            fh.flush()
            os.fsync(fh.fileno())
        _ds.ersetzen(_tmp, out_path, "gpx_speichern")   # vorhandener Stand wird gesichert
    finally:
        try:
            if os.path.exists(_tmp):
                _ds.loeschen(_tmp, "gpx_speichern", art=_ds.ART_TEMP)
        except OSError:
            pass

    # GPX: zusätzlich Sidecar (verlustfrei, auch exotische Felder) neben die Datei.
    sensors_kept = has_sensors
    if fmt == "gpx" and has_sensors:
        try:
            from . import imports as cimports
            cimports.write_sidecar([e or {} for e in out_extra], out_path)
        except Exception:
            pass
    return {"ok": True, "out_path": out_path, "count": len(pts),
            "sensors_kept": sensors_kept, "fmt": fmt}


def _reindex_extra(
    oi_list: List[Optional[int]], src_path: Optional[str],
    si_list: Optional[List[int]] = None, sources: Optional[List[str]] = None,
) -> List[Optional[dict]]:
    """Sensorwerte der Quell-Tracks index-gleich auf den editierten Track mappen.
    Unveränderte/geheilte Punkte (oi gesetzt) behalten ihren Wert, eingefügte
    (oi=None) werden interpoliert. Leere Liste, wenn keine Quelle Sensoren hat.

    v0.9.456 — mehrere Quellen: Seit dem Track-Merger können die Punkte aus
    verschiedenen Dateien stammen. `si_list` sagt pro Punkt, aus welcher
    (Index in `sources`, 0 = `src_path`). Die Interpolation läuft dann **pro
    Quelle getrennt**: sonst würde `_interp_none_runs` den letzten Sensorwert
    von Track A über die gesamte Länge von Track B fortschreiben und damit eine
    Herzfrequenz erfinden, die nie gemessen wurde.
    """
    paths: List[str] = list(sources) if sources else ([src_path] if src_path else [])
    if not paths:
        return []
    n = len(oi_list)
    si_list = si_list or [0] * n

    # Quelldateien einmal laden (extra ist aus dem jeweiligen Sidecar gemergt).
    loaded: List[Optional[list]] = []
    for p in paths:
        try:
            sp, _ = cgpx.parse_gpx(p)
        except Exception:
            sp = None
        loaded.append(sp if sp and any(getattr(x, "extra", None) for x in sp) else None)
    if not any(loaded):
        return []

    out_extra: List[Optional[dict]] = [None] * n
    for i, oi in enumerate(oi_list):
        si = si_list[i] if i < len(si_list) else 0
        src_pts = loaded[si] if 0 <= si < len(loaded) else None
        if src_pts and oi is not None and 0 <= oi < len(src_pts):
            ex = getattr(src_pts[oi], "extra", None)
            out_extra[i] = dict(ex) if ex else {}

    # Interpolation je zusammenhängendem Abschnitt derselben Quelle — über die
    # Naht zwischen zwei Tracks hinweg wird NICHT interpoliert.
    start = 0
    for i in range(1, n + 1):
        if i == n or (si_list[i] if i < len(si_list) else 0) != (si_list[start] if start < len(si_list) else 0):
            seg = out_extra[start:i]
            _interp_none_runs(seg)
            out_extra[start:i] = seg
            start = i
    return out_extra


def _interp_extra(left: dict, right: dict, frac: float) -> dict:
    """Sensorwerte zwischen zwei Punkten linear mischen (frac 0..1)."""
    out: dict = {}
    for key in set(left) | set(right):
        lv = left.get(key); rv = right.get(key)
        if isinstance(lv, (int, float)) and isinstance(rv, (int, float)):
            out[key] = lv + (rv - lv) * frac
        elif lv is not None:
            out[key] = lv
        elif rv is not None:
            out[key] = rv
    return out


def _interp_none_runs(arr: List[Optional[dict]]) -> None:
    """Lücken (None) in der Extra-Liste füllen: zwischen zwei Originalen linear
    interpolieren, an den Rändern den nächsten vorhandenen Wert übernehmen."""
    n = len(arr)
    i = 0
    while i < n:
        if arr[i] is not None:
            i += 1
            continue
        j = i
        while j < n and arr[j] is None:
            j += 1
        left = arr[i - 1] if i - 1 >= 0 else None
        right = arr[j] if j < n else None
        for k in range(i, j):
            if left is not None and right is not None:
                frac = (k - (i - 1)) / (j - (i - 1))
                arr[k] = _interp_extra(left, right, frac)
            elif left is not None:
                arr[k] = dict(left)
            elif right is not None:
                arr[k] = dict(right)
            else:
                arr[k] = {}
        i = j


def healed_output_path(src_path: str) -> str:
    """`/dir/2. Jan 2020.gpx` → `/dir/2. Jan 2020_geheilt.gpx`."""
    d = os.path.dirname(src_path)
    base = os.path.basename(src_path)
    stem, ext = os.path.splitext(base)
    if not ext:
        ext = ".gpx"
    return os.path.join(d, f"{stem}_geheilt{ext}")
