"""Verlustfreie GPX-Ausgabe (07.09.2026, FOSSGIS-Testfall route-3.gpx).

Die Werkzeuge (Höhen ergänzen, Kürzen, Ausdünnen, Säubern, Zeiten, …) arbeiten auf
Punkt-Dicts und schrieben das Ergebnis bisher als NEUE GPX (ein Track, ein Segment,
creator „Reisezoom GPS Studio"). Dabei gingen `<metadata>` (Name, Zeit, Links,
Copyright, Lizenz), Track-Namen, Wegpunkte, Routen, fremde Namensräume und Punkt-
Erweiterungen verloren — beim FOSSGIS-Test flog so die OpenStreetMap-Lizenzangabe
raus. Marc, 07.09.2026: „das gilt vermutlich für alle Webdienste, korrigieren".

Zwei Wege, beide auf der ORIGINALDATEI:
  A) Punktmenge unverändert (gleiche Zahl, gleiche Koordinaten, gleiche Reihenfolge):
     nur `<ele>`/`<time>` an den Punkten setzen — alles andere bleibt Byte für Byte
     dieselbe Struktur (Kommentare fallen dem XML-Parser zum Opfer).
  B) Punktmenge verändert (Kürzen, Ausdünnen, Umkehren, Zusammenfügen, Teilen):
     Wurzel, `<metadata>`, `<wpt>`, `<rte>`, `<extensions>` und der Kopf des ersten
     Tracks (Name, Beschreibung, Typ, Erweiterungen) bleiben; die Punkte werden
     neu gesetzt — Punkte, die es im Original gab (Index `i` + Koordinaten), werden
     samt ihrer Erweiterungen übernommen, Segmentgrenzen aus `seg` gebildet.
Kein GPX als Original (FIT/KML/…): der Aufrufer nimmt den bisherigen Weg.
"""
from __future__ import annotations

import copy
import math
import re
import xml.etree.ElementTree as ET
from datetime import timezone
from typing import Optional

from . import trackio as _tio

GPX_NS = "http://www.topografix.com/GPX/1/1"
_TOL = 1e-6          # Koordinaten-Toleranz (7 Nachkommastellen im Schreiber)
_KOPF_TAGS = ("name", "cmt", "desc", "src", "link", "url", "urlname", "number", "type", "extensions")   # GPX 1.1 (+ url/urlname aus 1.0)
_PUNKT_ORDER = ("ele", "time", "magvar", "geoidheight", "name", "cmt", "desc", "src", "link", "sym", "type",
                "fix", "sat", "hdop", "vdop", "pdop", "ageofdgpsdata", "dgpsid", "extensions")


def ist_gpx(raw) -> bool:
    try:
        head = (raw if isinstance(raw, str) else raw.decode("utf-8", "ignore"))[:4000]
    except Exception:  # noqa: BLE001
        return False
    return "<gpx" in head


def _register(raw: str) -> None:
    for prefix, uri in re.findall(r'xmlns:([\w.-]+)="([^"]+)"', raw):
        try:
            ET.register_namespace(prefix, uri)
        except ValueError:
            pass
    # 30.11.2026 — Standard-Namensraum der Quelle nehmen, nicht fest GPX 1.1: eine GPX-1.0-Datei
    # kam sonst als `<ns0:gpx …>` heraus, die danach kein Leser (auch die App nicht) mehr öffnete.
    m = re.search(r"<gpx\b[^>]*?\sxmlns=[\"']([^\"']+)[\"']", raw[:4000])
    ET.register_namespace("", m.group(1) if m else GPX_NS)


def _ns(root) -> str:
    m = re.match(r"\{([^}]+)\}", root.tag)
    return m.group(1) if m else ""


def _q(ns: str, tag: str) -> str:
    return f"{{{ns}}}{tag}" if ns else tag


def _local(tag: str) -> str:
    return tag.split("}", 1)[1] if "}" in tag else tag


def _setze_kind(el, ns: str, tag: str, text: Optional[str]) -> None:
    """Kind `tag` setzen/ersetzen/entfernen — an der Stelle, die das GPX-Schema vorsieht."""
    k = _q(ns, tag)
    vorhanden = el.find(k)
    if text is None:
        if vorhanden is not None:
            el.remove(vorhanden)
        return
    if vorhanden is not None:
        vorhanden.text = text
        return
    neu = ET.Element(k)
    neu.text = text
    rang = _PUNKT_ORDER.index(tag) if tag in _PUNKT_ORDER else len(_PUNKT_ORDER)
    pos = 0
    for i, kind in enumerate(list(el)):
        lt = _local(kind.tag)
        r = _PUNKT_ORDER.index(lt) if lt in _PUNKT_ORDER else len(_PUNKT_ORDER)
        if r <= rang:
            pos = i + 1
    el.insert(pos, neu)


def _setze_kind_kopf(trk, ns: str, tag: str, text: str) -> None:
    """Kind im Track-Kopf setzen; neu angelegt steht es vorn (name ist laut Schema das erste Kind)."""
    vorhanden = trk.find(_q(ns, tag))
    if vorhanden is not None:
        vorhanden.text = text
        return
    neu = ET.Element(_q(ns, tag))
    neu.text = text
    trk.insert(0, neu)


def _ele_text(v) -> Optional[str]:
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    # 30.11.2026 — „NaN“/„inf“ ist keine Höhe; als Text „nan“ wäre die Datei für andere Programme kaputt
    return f"{f:.2f}" if math.isfinite(f) else None


def _time_text(v) -> Optional[str]:
    dt = _tio._parse_iso(v) if v else None
    if dt is None:
        return None
    dt = dt.astimezone(timezone.utc)
    # 08.09.2026 — Millisekunden behalten (GPX heilen verteilt 10-Hz-Punkte über die Sekunde)
    if dt.microsecond:
        return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _koord(el):
    try:
        return float(el.get("lat")), float(el.get("lon"))
    except (TypeError, ValueError):
        return None


def _gueltig(el) -> bool:
    k = _koord(el)
    return k is not None and _tio.punkt_gueltig(k[0], k[1])


def _gleich(a, b) -> bool:
    return a is not None and b is not None and abs(a[0] - b[0]) < _TOL and abs(a[1] - b[1]) < _TOL


def _punkt_aktualisieren(el, ns: str, p: dict, *, zeit_setzen: bool) -> None:
    ele = _ele_text(p.get("ele"))
    if ele is not None:
        _setze_kind(el, ns, "ele", ele)
    if zeit_setzen:
        t = _time_text(p.get("time"))
        if t is not None:
            _setze_kind(el, ns, "time", t)


def _neuer_punkt(ns: str, p: dict):
    el = ET.Element(_q(ns, "trkpt"), {"lat": f"{float(p['lat']):.7f}", "lon": f"{float(p['lon']):.7f}"})
    ele = _ele_text(p.get("ele"))
    if ele is not None:
        ET.SubElement(el, _q(ns, "ele")).text = ele
    t = _time_text(p.get("time"))
    if t is not None:
        ET.SubElement(el, _q(ns, "time")).text = t
    ext = _tio._point_extensions(p) if ns in (GPX_NS, "") else ""   # GPX 1.0 kennt kein <extensions> am Punkt
    if ext:
        try:
            frag = ET.fromstring(ext.replace("<extensions>", f'<extensions xmlns:gpxtpx="{_tio._GPXTPX_NS}" xmlns:gpxpx="{_tio._GPXPX_NS}">', 1))
            frag.tag = _q(ns, "extensions")
            el.append(frag)
        except ET.ParseError:
            pass
    return el


def _als_dict(p) -> dict:
    """Punkt als Dict. 30.11.2026 — der Export aus Archiv und Menü reicht `TrackPoint`-Objekte
    herein; `p.get(...)` warf darauf AttributeError, der Aufrufer fiel still auf die verlustbehaftete
    Ausgabe zurück (Etappen verklebt, Wegpunkte und Lizenz weg)."""
    if isinstance(p, dict):
        return p
    d = {k: _tio._get(p, k) for k in ("lat", "lon", "ele", "time", "seg", "extra")}
    return {k: v for k, v in d.items() if v is not None}


def gpx_mit_punkten(original, points, *, name: Optional[str] = None, creator: Optional[str] = None,
                    zeit_setzen: bool = True) -> str:
    """Original-GPX mit den Ergebnispunkten zurückgeben (Weg A oder B, s. Modulkopf).
    `name` überschreibt den Track-Namen nur, wenn angegeben. Wirft ValueError, wenn das
    Original kein GPX ist — der Aufrufer fällt dann auf trackio.to_gpx_string zurück.
    Punkte dürfen Dicts oder `TrackPoint`-Objekte sein; `seg` (Etappe) und `si` (Quelldatei
    beim Anhängen) bestimmen in Weg B, welche Punkte in welchem `<trk>`/`<trkseg>` landen."""
    raw = original.decode("utf-8", "replace") if isinstance(original, (bytes, bytearray)) else str(original)
    if "<gpx" not in raw[:4000]:
        raise ValueError("kein GPX")
    _register(raw)
    # 30.11.2026 — Bytes direkt an den Parser: so gilt die encoding-Angabe der Datei (ISO-8859-1 usw.)
    try:
        root = ET.fromstring(bytes(original) if isinstance(original, (bytes, bytearray)) else raw.encode("utf-8"))
    except ET.ParseError:
        root = ET.fromstring(raw.encode("utf-8"))   # kaputte Bytes: tolerant wie bisher
    ns = _ns(root)
    if _local(root.tag) != "gpx":
        raise ValueError("kein GPX")
    pts = [_als_dict(p) for p in points]
    pts = [p for p in pts if p.get("lat") is not None and p.get("lon") is not None]
    # 30.11.2026 — nur gültige Punkte zählen (dieselbe Regel wie parse_gpx/load_points): sonst verschob ein
    # verworfener Punkt (lat 95) alle Indizes dahinter, und jeder Folgepunkt galt als geändert (sym/name weg).
    alle = [el for el in root.iter(_q(ns, "trkpt")) if _gueltig(el)]

    # 30.11.2026 — Der Archiv-Export reicht als `name` den Tour-Namen aus <metadata><name> herein.
    # Den in den ersten <trk> zu schreiben benannte die erste Etappe um; steht er schon im Kopf, bleibt alles.
    if name:
        md_name = root.find(f"{_q(ns, 'metadata')}/{_q(ns, 'name')}")
        if md_name is None:
            md_name = root.find(_q(ns, "name"))     # GPX 1.0: Name direkt unter <gpx>
        if md_name is not None and (md_name.text or "").strip() == str(name).strip():
            name = None

    unveraendert = len(alle) == len(pts) and all(_gleich(_koord(el), (float(p["lat"]), float(p["lon"]))) for el, p in zip(alle, pts))
    if unveraendert:
        for el, p in zip(alle, pts):
            _punkt_aktualisieren(el, ns, p, zeit_setzen=zeit_setzen)
        if name:
            trk = root.find(_q(ns, "trk"))
            if trk is not None:
                _setze_kind(trk, ns, "name", name)
    else:
        # Weg B: Punkte neu setzen, Originalpunkte (Index + Koordinaten) mitnehmen.
        # 30.11.2026 — Etappen bleiben: jede Etappe (`seg`) kommt in ihr ursprüngliches <trk> samt
        # Kopf (Name, Typ, Erweiterungen; auch die Übergangs-Markierung zusammengeführter Touren).
        # Vorher landete alles in einem <trk> mit dem Kopf des ersten — mehrere Tage wurden eine Etappe.
        trks = root.findall(_q(ns, "trk"))
        kinder = list(root)
        if trks:
            pos = kinder.index(trks[0])
        else:
            ext = root.find(_q(ns, "extensions"))
            pos = kinder.index(ext) if ext is not None else len(kinder)
        koepfe = [[copy.deepcopy(k) for k in trk if _local(k.tag) in _KOPF_TAGS] for trk in trks]
        seg_trk = []            # Etappennummer (wie parse_gpx zählt) → Index des <trk>
        for ti, trk in enumerate(trks):
            for sg in trk.findall(_q(ns, "trkseg")):
                if any(_gueltig(el) for el in sg.findall(_q(ns, "trkpt"))):
                    seg_trk.append(ti)
        for trk in trks:
            root.remove(trk)
        mit_seg = any(isinstance(p.get("seg"), int) for p in pts)
        if mit_seg:
            # eingefügte Punkte erben Etappe UND Quelldatei vom Vorgänger (auch im angehängten Teil)
            pts = _tio.seg_erben(pts)
        neue_trks = []
        trk = seg_el = None
        trk_key = seg_key = object()
        for p in pts:
            si = p.get("si") if isinstance(p.get("si"), int) else 0
            s = p.get("seg") if mit_seg else None
            if not mit_seg:
                tk, sk = 0, None
            elif si == 0 and isinstance(s, int) and 0 <= s < len(seg_trk):
                tk, sk = seg_trk[s], (si, s)
            else:
                # angehängter Track (andere Quelldatei): eigene Etappe im laufenden <trk>
                tk, sk = (trk_key if trk is not None else 0), (si, s)
            if trk is None or tk != trk_key:
                trk = ET.Element(_q(ns, "trk"))
                if isinstance(tk, int) and 0 <= tk < len(koepfe):
                    for kind in koepfe[tk]:
                        trk.append(copy.deepcopy(kind))
                neue_trks.append(trk)
                trk_key, seg_el = tk, None
            if seg_el is None or sk != seg_key:
                seg_el = ET.SubElement(trk, _q(ns, "trkseg"))
                seg_key = sk
            i = p.get("i")
            orig = alle[i] if isinstance(i, int) and 0 <= i < len(alle) else None
            if orig is not None and _gleich(_koord(orig), (float(p["lat"]), float(p["lon"]))):
                el = copy.deepcopy(orig)
                _punkt_aktualisieren(el, ns, p, zeit_setzen=zeit_setzen)
            else:
                el = _neuer_punkt(ns, p)
            seg_el.append(el)
        if not neue_trks:
            neue_trks.append(ET.Element(_q(ns, "trk")))
        erster = neue_trks[0]
        if name:
            _setze_kind_kopf(erster, ns, "name", name)
        elif erster.find(_q(ns, "name")) is None:
            _setze_kind_kopf(erster, ns, "name", "Track")
        for k, t in enumerate(neue_trks):
            root.insert(pos + k, t)
    # 08.09.2026 — `<bounds>` immer aus den echten Punkten neu schreiben (Insta360 Studio
    # exportierte Längengrade ohne Vorzeichen; nach Kürzen/Ausdünnen stimmten sie ohnehin nicht).
    try:
        meta = root.find(_q(ns, "metadata"))
        if meta is not None and pts:
            b = meta.find(_q(ns, "bounds"))
            if b is not None:
                las = [float(p["lat"]) for p in pts]; los = [float(p["lon"]) for p in pts]
                b.set("minlat", repr(min(las))); b.set("maxlat", repr(max(las)))
                b.set("minlon", repr(min(los))); b.set("maxlon", repr(max(los)))
    except (TypeError, ValueError):
        pass
    if creator:
        root.set("creator", creator)
    elif not root.get("creator"):
        root.set("creator", "Reisezoom GPS Studio")
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode") + "\n"
