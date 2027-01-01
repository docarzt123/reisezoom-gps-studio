"""Kartenanbieter zur Auswahl — die EINE Stilliste für alle sieben Kartenflächen.

03.09.2026. Anlass: Mapbox verbietet in den Product Terms §1.7 („Print or
Video Use") die Veröffentlichung von Videos mit Kartenmaterial, solange man
keine Videorechte gekauft hat. Der Standardstil der App war ausgerechnet der
Mapbox-Satellit — also der Stil, den niemand veröffentlichen darf. Seitdem
gibt es hier einen Katalog mit vier weiteren Quellen:

  * **Staatliche Orthofotos** (`free_satellite`) — kostenlos, schärfer als
    Mapbox (20–50 cm), ein Eintrag, der das Land anhand der Track-Lage wählt.
    Feste Rechtecke im Code, keine Netzabfrage (muss ohne Cloud laufen).
  * **OpenFreeMap** — kostenlose OSM-Vektorstile, ohne Schlüssel, ohne Limit.
  * **MapTiler** — weltweit Satellit + Gelände, eigener Schlüssel; Video für
    Kanäle bis 100.000 Abonnenten erlaubt (Cloud Terms §5).
  * **AWS Terrain Tiles** (Mapzen terrarium) — Gelände ohne Mapbox. Fest an den
    Stil gekoppelt: Mapbox-Stil → Mapbox-DEM, alles andere → AWS. Sonst landen
    Mapbox-Daten in einem Video, das genau deshalb nicht mit Mapbox gerendert
    wurde.

Die Oberfläche bekommt den Katalog über `Api.map_catalog()` (siehe app.py) und
rechnet mit denselben Daten in `ui/js/util.js` (`resolveMapStyle`). Die Logik
dort ist ein Spiegel von `resolve()` hier — bei Änderung beide pflegen. Die
DATEN stehen nur hier.

Regel für Kachelquellen: Alles, was nicht von Mapbox kommt, läuft über
MapLibre GL — Mapbox GL JS darf mit fremden Kacheln lizenzrechtlich nicht
betrieben werden.
"""
from __future__ import annotations

import re
import json
import math
from pathlib import Path

from typing import Optional
from urllib.parse import urlsplit as _urlsplit

from core import net as _net
from core import kartenquellen as _kq   # 07.09.2026 — Quellen-Register (Lizenz, Nennung, Video-Freigabe, Prüfdatum)

# ── Anbieter ────────────────────────────────────────────────────────────────
# badge: "free"         — kostenlos, Video erlaubt (Nennung im Bild)
#        "key"          — eigener Schlüssel nötig; Video erlaubt (MapTiler:
#                         bis 100k Abonnenten, Gratistarif nicht-kommerziell)
#        "video_rights" — Video nur mit gekauften Rechten (Mapbox §1.7)
PROVIDERS = {
    "gov":      {"badge": "free",         "key": None},
    "ofm":      {"badge": "free",         "key": None},
    "osm":      {"badge": "free",         "key": None},
    "maptiler": {"badge": "key",          "key": "maptiler_key"},
    "mapbox":   {"badge": "video_rights", "key": "mapbox_token"},
}

# ── Gelände-Quellen (raster-dem) ────────────────────────────────────────────
# Das Gelände hängt am Stil, nicht an der Einstellung: Wer Mapbox NICHT
# rendert, bekommt auch kein Mapbox-Gelände.
TERRAIN = {
    "mapbox": {
        "url": "mapbox://mapbox.mapbox-terrain-dem-v1",
        "tileSize": 512, "maxzoom": 14,
        "attribution": "",
    },
    "maptiler": {
        "tiles": ["https://api.maptiler.com/tiles/terrain-rgb-v2/{z}/{x}/{y}.webp?key={maptiler_key}"],
        "tileSize": 512, "maxzoom": 12, "encoding": "mapbox",
        "attribution": "",
    },
    "aws": {
        "tiles": ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
        "tileSize": 256, "maxzoom": 15, "encoding": "terrarium",
        # Nennung laut Mapzen/Tilezen-Attribution (SRTM, EU-DEM, 3DEP, …)
        # 11.10.2026: der Proxy liefert die Höhen an Land von Mapterhorn (AWS als Notlauf und für Meerestiefen)
        "attribution": "Terrain: © Mapterhorn, Mapzen/AWS Terrain Tiles",
    },
}

# ── Stile ───────────────────────────────────────────────────────────────────
# key         — Wert in Projekt-/Modul-Einstellungen (`map_style`)
# provider    — s. PROVIDERS
# kind        — "vector" (Style-URL) | "raster" (Kachel-URL) | "gov" (Land wählt)
# terrain     — Name in TERRAIN
# group       — Reihenfolge/Überschrift im Ausklappmenü
# label       — deutscher Fallback; Übersetzung über i18n-Schlüssel `mapstyle.<key>`
STYLES = [
    # Kostenlos ─────────────────────────────────────────────────────────────
    {"key": "free_satellite", "provider": "gov", "kind": "gov", "group": "free",
     "label": "Satellit (kostenlos, Land wählt sich selbst)", "terrain": "aws"},
    {"key": "ofm_liberty", "provider": "ofm", "kind": "vector", "group": "free",
     "label": "Karte Liberty (OpenFreeMap)", "terrain": "aws",
     "style_url": "https://tiles.openfreemap.org/styles/liberty"},
    {"key": "ofm_bright", "provider": "ofm", "kind": "vector", "group": "free",
     "label": "Karte Bright (OpenFreeMap)", "terrain": "aws",
     "style_url": "https://tiles.openfreemap.org/styles/bright"},
    {"key": "ofm_positron", "provider": "ofm", "kind": "vector", "group": "free",
     "label": "Karte Positron hell (OpenFreeMap)", "terrain": "aws",
     "style_url": "https://tiles.openfreemap.org/styles/positron"},
    # 05.10.2026 — Positron umgefärbt (core/kartenlook.py), geliefert von der lokalen Weiche
    # `/stil/<name>.json`; ohne Weiche das ungefärbte Positron. Rechtelage wie OpenFreeMap.
    {"key": "ofm_nacht", "provider": "ofm", "kind": "vector", "group": "free",
     "label": "Nachtkarte (OpenFreeMap)", "terrain": "aws",
     "style_url": "{proxy}/stil/nacht.json", "basis_url": "https://tiles.openfreemap.org/styles/positron"},
    {"key": "ofm_atlas", "provider": "ofm", "kind": "vector", "group": "free",
     "label": "Reiseatlas (OpenFreeMap)", "terrain": "aws",
     "style_url": "{proxy}/stil/atlas.json", "basis_url": "https://tiles.openfreemap.org/styles/positron"},
    # 07.10.2026 (Kartenlooks) — Look je Rolle (ui/js/kartenlook.js) über der mitgelieferten Positron-Vorlage
    # (ui/vendor/ofm-positron.js); die Farben stehen im Projekt (`kartenlook`). Ohne Übersetzer (Python) das reine Positron.
    {"key": "kartenlook", "provider": "ofm", "kind": "look", "group": "free",
     "label": "Kartenlook (OpenFreeMap, frei gestaltbar)", "terrain": "aws",
     "style_url": "https://tiles.openfreemap.org/styles/positron"},
    {"key": "osm", "provider": "osm", "kind": "raster", "group": "free",
     "label": "OpenStreetMap Standard", "terrain": "aws",
     "tiles": ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], "tileSize": 256, "maxzoom": 19,
     "attribution": '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'},
    {"key": "topo", "provider": "osm", "kind": "raster", "group": "free",
     "label": "OpenTopoMap", "terrain": "aws",
     "tiles": ["https://a.tile.opentopomap.org/{z}/{x}/{y}.png",
               "https://b.tile.opentopomap.org/{z}/{x}/{y}.png",
               "https://c.tile.opentopomap.org/{z}/{x}/{y}.png"], "tileSize": 256, "maxzoom": 17,
     "attribution": '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)'},
    {"key": "cyclosm", "provider": "osm", "kind": "raster", "group": "free",
     "label": "CyclOSM", "terrain": "aws",
     "tiles": ["https://a.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png",
               "https://b.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png",
               "https://c.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png"], "tileSize": 256, "maxzoom": 20,
     "attribution": '&copy; <a href="https://www.cyclosm.org/">CyclOSM</a> | &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'},
    {"key": "humanitarian", "provider": "osm", "kind": "raster", "group": "free",
     "label": "Humanitarian (HOT)", "terrain": "aws",
     "tiles": ["https://a.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png",
               "https://b.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png",
               "https://c.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png"], "tileSize": 256, "maxzoom": 20,
     "attribution": '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | Tiles: <a href="https://www.hotosm.org/">HOT</a>'},
    # MapTiler (Schlüssel) ─────────────────────────────────────────────────
    {"key": "maptiler_satellite", "provider": "maptiler", "kind": "vector", "group": "maptiler",
     "label": "MapTiler Satellit", "terrain": "maptiler",
     "style_url": "https://api.maptiler.com/maps/satellite/style.json?key={maptiler_key}"},
    {"key": "maptiler_hybrid", "provider": "maptiler", "kind": "vector", "group": "maptiler",
     "label": "MapTiler Satellit + Beschriftung", "terrain": "maptiler",
     "style_url": "https://api.maptiler.com/maps/hybrid/style.json?key={maptiler_key}"},
    {"key": "maptiler_outdoor", "provider": "maptiler", "kind": "vector", "group": "maptiler",
     "label": "MapTiler Outdoor", "terrain": "maptiler",
     "style_url": "https://api.maptiler.com/maps/outdoor-v2/style.json?key={maptiler_key}"},
    {"key": "maptiler_topo", "provider": "maptiler", "kind": "vector", "group": "maptiler",
     "label": "MapTiler Topo", "terrain": "maptiler",
     "style_url": "https://api.maptiler.com/maps/topo-v2/style.json?key={maptiler_key}"},
    {"key": "maptiler_streets", "provider": "maptiler", "kind": "vector", "group": "maptiler",
     "label": "MapTiler Streets", "terrain": "maptiler",
     "style_url": "https://api.maptiler.com/maps/streets-v2/style.json?key={maptiler_key}"},
    # Mapbox (Token; Video nur mit gekauften Rechten) ──────────────────────
    {"key": "satellite", "provider": "mapbox", "kind": "vector", "group": "mapbox",
     "label": "Mapbox Satellit (3D)", "terrain": "mapbox",
     "style_url": "mapbox://styles/mapbox/standard-satellite"},
    {"key": "satellite_streets", "provider": "mapbox", "kind": "vector", "group": "mapbox",
     "label": "Mapbox Satellit + Straßen", "terrain": "mapbox",
     "style_url": "mapbox://styles/mapbox/satellite-streets-v12"},
    {"key": "outdoors", "provider": "mapbox", "kind": "vector", "group": "mapbox",
     "label": "Mapbox Outdoor", "terrain": "mapbox",
     "style_url": "mapbox://styles/mapbox/outdoors-v12"},
    {"key": "streets", "provider": "mapbox", "kind": "vector", "group": "mapbox",
     "label": "Mapbox Streets", "terrain": "mapbox",
     "style_url": "mapbox://styles/mapbox/streets-v12"},
    {"key": "light", "provider": "mapbox", "kind": "vector", "group": "mapbox",
     "label": "Mapbox Hell", "terrain": "mapbox",
     "style_url": "mapbox://styles/mapbox/light-v11"},
    {"key": "dark", "provider": "mapbox", "kind": "vector", "group": "mapbox",
     "label": "Mapbox Dunkel", "terrain": "mapbox",
     "style_url": "mapbox://styles/mapbox/dark-v11"},
]
STYLE_BY_KEY = {s["key"]: s for s in STYLES}
DEFAULT_STYLE = "free_satellite"
GROUP_ORDER = ("free", "maptiler", "mapbox")

# 20.12.2026 (Nutzer-Meldung: 4K-Video weicher als Full HD auf OpenStreetMap) — Karten, die aus Luftbildern bestehen.
# Nur dort ist „Karte glätten“ (Weichzeichner gegen Textur-Flimmern ab 4K) gedacht; auf Karten mit eingedruckter
# Schrift und auf Vektorkarten machte er Namen und feine Linien matschig. Hinweistext: animator.field.map_smoothing_hint.
LUFTBILD_STILE = frozenset({"free_satellite", "maptiler_satellite", "maptiler_hybrid", "satellite", "satellite_streets"})


def ist_luftbild(key) -> bool:
    """Besteht der Kartenstil aus Luftbildern (Landesdienste, MapTiler- oder Mapbox-Satellit)?"""
    return str(key or "") in LUFTBILD_STILE

# Rückwärtskompatibel: die alte Mapbox-Liste (core/animator.py hatte sie bis
# 03.09.2026 selbst). Wird noch von älteren Aufrufern/Tests gelesen.
MAP_STYLES = {s["key"]: s["style_url"] for s in STYLES if s["provider"] == "mapbox"}


# ── Staatliche Orthofotos ───────────────────────────────────────────────────
# bbox: (lon_min, lat_min, lon_max, lat_max). Kleinere Flächen (Bundesländer,
# Stadtstaaten) stehen VOR den Ländern und gewinnen, weil `region_for_bbox`
# nach Fläche sortiert. Alle Endpunkte am 03.09.2026 mit echten Kacheln
# geprüft (z14, Bild nicht einfarbig). Hamburg kam am 31.12.2026 dazu.
#
# Zwei Formen:
#   "tiles": XYZ/WMTS-Vorlage mit {z}/{x}/{y}   (MapLibre + Leaflet direkt)
#   "wms":   {"base", "layers", "format"}      → MapLibre über {bbox-epsg-3857},
#                                                 Leaflet über L.tileLayer.wms
def _wms(base: str, layers: str, fmt: str = "image/jpeg") -> dict:
    return {"base": base, "layers": layers, "format": fmt}


ORTHO_REGIONS = [
    # Deutschland — Land für Land (kein kostenloser Bundesdienst; BKG wmts_dop
    # verlangt Registrierung).
    {"id": "de-be", "name": "Berlin", "country": "DE", "bbox": (13.09, 52.34, 13.76, 52.68), "maxzoom": 20,
     "wms": _wms("https://gdi.berlin.de/services/wms/truedop_2024", "truedop_2024"),
     "attribution": "Aerial imagery: Geoportal Berlin / TrueDOP (dl-de/by-2-0)"},
    {"id": "de-hb", "name": "Bremen", "country": "DE", "bbox": (8.48, 53.01, 8.99, 53.61), "maxzoom": 20,
     "wms": _wms("https://geodienste.bremen.de/wms_dop20_2023", "DOP20_2023_HB,DOP20_2023_BHV"),
     "attribution": "Aerial imagery: Landesamt GeoInformation Bremen (CC BY 4.0)"},
    # 31.12.2026 — TIME=2024 ist Pflicht: nur dieser Jahrgang ist frei (dl-de/by-2-0) UND aktuell; belaubt 2022 (Airbus)
    # hat eine geschlossene Lizenz. Der Dienst lässt beim Verkleinern Pixel aus → bis z15 größer anfordern.
    {"id": "de-hh", "name": "Hamburg", "country": "DE", "bbox": (9.72, 53.39, 10.33, 53.75), "maxzoom": 20,
     "wms": _wms("https://geodienste.hamburg.de/wms_dop_zeitreihe_belaubt?TIME=2024", "dop_zeitreihe_belaubt", "image/png"),
     "scale_z": 14, "fein_bis": 15, "ipv4": True,
     "tiefen": 34,   # Alster und Fleete sind im Original fast schwarz (tileproxy.tiefen_aufhellen)
     "attribution": "Aerial imagery: Freie und Hansestadt Hamburg, LGV (dl-de/by-2-0)"},
    {"id": "de-sl", "name": "Saarland", "country": "DE", "bbox": (6.36, 49.11, 7.40, 49.64), "maxzoom": 20,
     "wms": _wms("https://geoportal.saarland.de/freewms/truedop", "sl_dop20_rgb"),
     "attribution": "Aerial imagery: LVGL Saarland (dl-de/by-2-0)"},
    {"id": "de-sh", "name": "Schleswig-Holstein", "country": "DE", "bbox": (7.86, 53.36, 11.31, 55.06), "maxzoom": 20,
     "wms": _wms("https://dienste.gdi-sh.de/WMS_SH_DOP20col_OpenGBD", "sh_dop20_rgb"),
     "attribution": "Aerial imagery: GeoBasis-DE/LVermGeo SH (CC BY 4.0)"},
    {"id": "de-mv", "name": "Mecklenburg-Vorpommern", "country": "DE", "bbox": (10.59, 53.11, 14.41, 54.69), "maxzoom": 20,
     "wms": _wms("https://www.geodaten-mv.de/dienste/adv_dop", "mv_dop"),
     "attribution": "Aerial imagery: GeoBasis-DE/M-V (dl-de/by-2-0)"},
    {"id": "de-ni", "name": "Niedersachsen", "country": "DE", "bbox": (6.65, 51.29, 11.60, 53.90), "maxzoom": 20,
     "wms": _wms("https://opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms", "ni_dop20"),
     "attribution": "Aerial imagery: LGLN Niedersachsen (CC BY 4.0)"},
    {"id": "de-bb", "name": "Brandenburg", "country": "DE", "bbox": (11.27, 51.36, 14.77, 53.56), "maxzoom": 20,
     "wms": _wms("https://isk.geobasis-bb.de/mapproxy/dop20c/service/wms", "bebb_dop20c"),
     "attribution": "Aerial imagery: GeoBasis-DE/LGB (dl-de/by-2-0)"},
    {"id": "de-st", "name": "Sachsen-Anhalt", "country": "DE", "bbox": (10.56, 50.94, 13.19, 53.04), "maxzoom": 20,
     "wms": _wms("https://www.geodatenportal.sachsen-anhalt.de/wss/service/ST_LVermGeo_DOP_WMS_OpenData/guest", "lsa_lvermgeo_dop20_2"),
     "scale_z": 14,   # Sachsen-Anhalt: anderes Mosaik unterhalb z14 (04.09.2026 gemessen)
     "attribution": "Aerial imagery: GeoBasis-DE/LVermGeo ST (dl-de/by-2-0)"},
    {"id": "de-sn", "name": "Sachsen", "country": "DE", "bbox": (11.87, 50.17, 15.04, 51.69), "maxzoom": 20,
     "wms": _wms("https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest", "sn_dop_020"),
     "attribution": "Aerial imagery: GeoSN Sachsen (dl-de/by-2-0)"},
    {"id": "de-th", "name": "Thüringen", "country": "DE", "bbox": (9.88, 50.20, 12.65, 51.65), "maxzoom": 20,
     "wms": _wms("https://www.geoproxy.geoportal-th.de/geoproxy/services/DOP20", "th_dop"),
     "attribution": "Aerial imagery: GDI-Th / TLBG (dl-de/by-2-0)"},
    {"id": "de-he", "name": "Hessen", "country": "DE", "bbox": (7.77, 49.39, 10.24, 51.66), "maxzoom": 20,
     "wms": _wms("https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows", "he_dop_rgb"),
     "attribution": "Aerial imagery: HVBG Hessen (dl-de/zero-2-0)"},
    {"id": "de-nw", "name": "Nordrhein-Westfalen", "country": "DE", "bbox": (5.87, 50.32, 9.46, 52.53), "maxzoom": 20,
     "wms": _wms("https://www.wms.nrw.de/geobasis/wms_nw_dop", "nw_dop_rgb"),
     "attribution": "Aerial imagery: Geobasis NRW (dl-de/zero-2-0)"},
    {"id": "de-rp", "name": "Rheinland-Pfalz", "country": "DE", "bbox": (6.11, 48.97, 8.51, 50.94), "maxzoom": 20,
     "wms": _wms("https://geo4.service24.rlp.de/wms/rp_dop20.fcgi", "rp_dop20"),
     "attribution": "Aerial imagery: GeoBasis-DE/LVermGeoRP (dl-de/by-2-0)"},
    {"id": "de-bw", "name": "Baden-Württemberg", "country": "DE", "bbox": (7.51, 47.53, 10.50, 49.79), "maxzoom": 20,
     "wms": _wms("https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C", "IMAGES_DOP_20_RGB"),
     "attribution": "Aerial imagery: LGL Baden-Württemberg (dl-de/by-2-0)"},
    {"id": "de-by", "name": "Bayern", "country": "DE", "bbox": (8.98, 47.27, 13.84, 50.56), "maxzoom": 20,
     "wms": _wms("https://geoservices.bayern.de/od/wms/dop/v1/dop20", "by_dop20c"),
     "attribution": "Aerial imagery: Bayerische Vermessungsverwaltung (CC BY 4.0)"},
    # Europa ────────────────────────────────────────────────────────────────
    {"id": "lu", "name": "Luxemburg", "country": "LU", "bbox": (5.73, 49.44, 6.53, 50.19), "maxzoom": 20,
     "tiles": ["https://wmts1.geoportail.lu/opendata/wmts/ortho_latest/GLOBAL_WEBMERCATOR_4_V3/{z}/{x}/{y}.jpeg"],
     "attribution": "Aerial imagery: ACT Luxembourg (CC0)"},
    {"id": "ch", "name": "Schweiz", "country": "CH", "bbox": (5.95, 45.80, 10.50, 47.81), "maxzoom": 20,
     "tiles": ["https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg"],
     # 29.10.2026 — swisstopo: höchstens 1.200 Abrufe je Minute und Gerät; wir bleiben deutlich darunter (Weiche, _takt)
     "max_pro_minute": 1000,
     "attribution": "Aerial imagery: © swisstopo"},
    {"id": "nl", "name": "Niederlande", "country": "NL", "bbox": (3.30, 50.75, 7.22, 53.60), "maxzoom": 19,
     "tiles": ["https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_ortho25/EPSG:3857/{z}/{x}/{y}.jpeg"],
     "attribution": "Aerial imagery: PDOK / Beeldmateriaal Nederland (CC BY 4.0)"},
    {"id": "at", "name": "Österreich", "country": "AT", "bbox": (9.50, 46.37, 17.17, 49.02), "maxzoom": 19,
     "tiles": ["https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg"],
     "attribution": "Aerial imagery: basemap.at (CC BY 4.0)"},
    # 17.09.2026 („mehr Länder") — Belgien (zwei Regionen, transparente WMS-PNGs
    # stapeln sich über der Sprachgrenze), Slowakei (GKÚ, CC BY 4.0). Alle drei am 17.09. per GetMap geprüft.
    {"id": "be-vl", "name": "Flandern", "country": "BE", "bbox": (2.54, 50.67, 5.92, 51.51), "maxzoom": 20,
     "wms": _wms("https://geo.api.vlaanderen.be/OMWRGBMRVL/wms", "Ortho"),
     "attribution": "Aerial imagery: Bron: Luchtopnamen Digitaal Vlaanderen"},
    {"id": "be-wa", "name": "Wallonien", "country": "BE", "bbox": (2.84, 49.49, 6.41, 50.82), "maxzoom": 20,
     "wms": _wms("https://geoservices.wallonie.be/arcgis/services/IMAGERIE/ORTHO_LAST/MapServer/WMSServer", "0"),
     "attribution": "Aerial imagery: Service public de Wallonie (SPW) – Orthophotos (CC BY 4.0)"},
    # 18.09.2026 (Marc: „recherchiere weitere Luftbild-Länder, definitiv kostenlos … baue die direkt ein"):
    # Slowenien (GURS DOF5, CC BY 4.0), New South Wales (Spatial Services, CC BY 4.0). Taiwan (NLSC PHOTO2, OGDL 1.0) war drin
    # und flog wieder raus: TWCA-Zertifikat ohne Subject Key Identifier, OpenSSL 3 (Python) lehnt es ab → Weiche liefert nie.
    # Geprüft und NICHT aufgenommen: Litauen (WMS „non commercial use only"), Kroatien (Gebühr laut Capabilities),
    # Victoria/AU (lizenzpflichtig), Queensland (Planet-Material „all rights reserved"), Lettland/Liechtenstein (kein Dienst
    # erreichbar), Dänemark/Schweden/Finnland/Neuseeland (frei, aber nur mit eigenem Schlüssel — kein Kandidat ohne Token).
    # 18.09.2026 (Marc: „Frei, aber nur mit eigenem Schlüssel … wenn du das willst, baue ich einen Eintrag dafür" → „bau"):
    # Regionen mit `key` = Name der Einstellung (settings.json), `{key}` in der Kachelvorlage. Ohne Wert bleibt die Region
    # weg (Sentinel darunter), `resolve` vermerkt `no_key:<id>`. Kacheln laufen über die Weiche → der Schlüssel bleibt auf
    # diesem Rechner. Leaflet-Exporte lassen Schlüssel-Regionen aus (sonst stünde der Schlüssel im HTML).
    # Schweden geprüft: Lantmäteriet-Orthofoto nur als Download/STAC (CC0), kein Kacheldienst → nicht aufnehmbar.
    {"id": "dk", "name": "Dänemark", "country": "DK", "bbox": (8.07, 54.56, 15.20, 57.76), "maxzoom": 20, "key": "dk_key",
     "tiles": ["https://api.dataforsyningen.dk/orto_foraar_webm_DAF?token={key}&service=WMTS&request=GetTile&version=1.0.0&layer=orto_foraar_webm&style=default&format=image/jpeg&tilematrixset=DFD_GoogleMapsCompatible&tilematrix={z}&tilerow={y}&tilecol={x}"],
     "attribution": "Aerial imagery: © Klimadatastyrelsen / GeoDanmark, Ortofoto forår"},
    {"id": "fi", "name": "Finnland", "country": "FI", "bbox": (19.10, 59.70, 31.60, 70.10), "maxzoom": 19, "key": "fi_key",
     "tiles": ["https://avoin-karttakuva.maanmittauslaitos.fi/avoin/wmts/1.0.0/ortokuva/default/WGS84_Pseudo-Mercator/{z}/{y}/{x}.jpg?api-key={key}"],
     "attribution": "Aerial imagery: © Maanmittauslaitos (National Land Survey of Finland), CC BY 4.0"},
    {"id": "nz", "name": "Neuseeland", "country": "NZ", "bbox": (166.40, -47.35, 178.60, -34.35), "maxzoom": 20, "key": "linz_key",
     "tiles": ["https://basemaps.linz.govt.nz/v1/tiles/aerial/WebMercatorQuad/{z}/{x}/{y}.webp?api={key}"],
     "attribution": "Aerial imagery: Sourced from LINZ Basemaps (CC BY 4.0)"},
    {"id": "si", "name": "Slowenien", "country": "SI", "bbox": (13.37, 45.42, 16.61, 46.88), "maxzoom": 20,
     "wms": _wms("https://storitve.eprostor.gov.si/ows-pub-wms/wms", "SI.GURS.ZPDZ:DOF5"),
     "attribution": "Aerial imagery: © GURS – Geodetska uprava Republike Slovenije, DOF (CC BY 4.0)"},
    {"id": "au-nsw", "name": "New South Wales", "country": "AU", "bbox": (140.99, -37.51, 153.64, -28.15), "maxzoom": 19,
     "tiles": ["https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Imagery/MapServer/tile/{z}/{y}/{x}"],
     "attribution": "Aerial imagery: © State of New South Wales (Spatial Services), NSW Imagery (CC BY 4.0)"},
    {"id": "sk", "name": "Slowakei", "country": "SK", "bbox": (16.83, 47.73, 22.57, 49.62), "maxzoom": 19,
     "wms": _wms("https://zbgisws.skgeodesy.sk/zbgis_ortofoto_wms/service.svc/get", "1"),
     "attribution": "Aerial imagery: © ÚGKK SR / GKÚ Bratislava, Ortofotomozaika SR (CC BY 4.0)"},
    {"id": "cz", "name": "Tschechien", "country": "CZ", "bbox": (12.09, 48.55, 18.86, 51.06), "maxzoom": 19,
     "tiles": ["https://ags.cuzk.cz/arcgis1/rest/services/ORTOFOTO_WM/MapServer/tile/{z}/{y}/{x}"],
     "attribution": "Aerial imagery: © ČÚZK"},
    {"id": "ee", "name": "Estland", "country": "EE", "bbox": (21.70, 57.50, 28.20, 59.70), "maxzoom": 18,
     "tiles": ["https://tiles.maaamet.ee/tm/tms/1.0.0/foto@GMC/{z}/{x}/{y}.png"], "scheme": "tms",
     "attribution": "Aerial imagery: Maa-amet (CC BY 4.0)"},
    {"id": "pt", "name": "Portugal", "country": "PT", "bbox": (-9.55, 36.95, -6.19, 42.16), "maxzoom": 19,
     "wms": _wms("https://cartografia.dgterritorio.gov.pt/ortos2018/service", "Ortos2018-RGB", "image/png"),
     "attribution": "Aerial imagery: DGT Portugal, Ortos 2018 (CC BY 4.0)"},
    {"id": "fr", "name": "Frankreich", "country": "FR", "bbox": (-5.20, 41.30, 9.60, 51.10), "maxzoom": 19,
     "tiles": ["https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}"],
     "attribution": "Aerial imagery: © IGN France / Géoplateforme"},
    # 03.09.2026 (Marc, Masca-Render): Das PNOA-WMTS liefert über dem Meer opake
    # dunkellila Kacheln — Ränder und Meer wurden zugedeckt. Der WMS mit PNG +
    # TRANSPARENT lässt dort den Blue-Marble-Untergrund durch.
    {"id": "es", "name": "Spanien", "country": "ES", "bbox": (-18.20, 27.60, 4.40, 43.80), "maxzoom": 19,
     "wms": _wms("https://www.ign.es/wms-inspire/pnoa-ma", "OI.OrthoimageCoverage", "image/png"),
     # 04.09.2026 (Marc: „bei einer bestimmten Zoomstufe ändert sich krass die
     # Farbe"): PNOA liefert unterhalb der Zoom-14-Skala ein anderes, gröberes
     # Mosaik. Kacheln bis z13 werden deshalb in der Pixelgröße der z14-Skala
     # angefordert (max 4×) und in der Weiche auf 512 px verkleinert — dasselbe
     # Bildmaterial in allen Entfernungen, keine Farbkante.
     "scale_z": 14,
     # 30.09.2026 — höchstens 6 Abrufe zugleich über die Weiche (MacBook-Render: viele gleichzeitige → 502)
     "max_parallel": 6,
     # 04.09.2026: PNOA liefert küstennah OPAKE fast schwarze Meer-Kacheln, je
     # Zoomstufe anders zugeschnitten → dunkle Rechtecke im Meer („Klippen" am
     # Küstenrand). Die Weiche macht Pixel durchsichtig, wo die Meerestiefe
     # (AWS-Terrarium, ungeklemmt) unter −3 m liegt — dann scheint überall Blue
     # Marble durch (core/tileproxy.apply_sea_mask).
     "sea_mask": True,
     "attribution": "Aerial imagery: PNOA © IGN España (CC BY 4.0)"},
    {"id": "it", "name": "Italien", "country": "IT", "bbox": (6.60, 36.60, 18.60, 47.10), "maxzoom": 18,
     "wms": _wms("https://wms.pcn.minambiente.it/ogc?map=/ms_ogc/WMS_v1.3/raster/ortofoto_colore_12.map", "OI.ORTOIMMAGINI.2012.32,OI.ORTOIMMAGINI.2012.33"),
     "attribution": "Aerial imagery: Geoportale Nazionale (MASE), Ortofoto 2012 (CC BY 3.0 IT)"},
    {"id": "pl", "name": "Polen", "country": "PL", "bbox": (14.12, 49.00, 24.15, 54.84), "maxzoom": 19,
     "tiles": ["https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMTS/StandardResolution?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTOFOTOMAPA&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=EPSG:3857&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}"],
     "attribution": "Aerial imagery: Geoportal.gov.pl / GUGiK"},
    # Welt ──────────────────────────────────────────────────────────────────
    {"id": "jp", "name": "Japan", "country": "JP", "bbox": (122.90, 24.00, 146.00, 45.60), "maxzoom": 18,
     "tiles": ["https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg"],
     "attribution": "Aerial imagery: 地理院タイル (GSI Japan)"},
    {"id": "us", "name": "USA", "country": "US", "bbox": (-125.00, 24.40, -66.90, 49.40), "maxzoom": 16,
     "tiles": ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"],
     "attribution": "Aerial imagery: USGS The National Map (public domain)"},
    {"id": "us-ak", "name": "Alaska", "country": "US", "bbox": (-179.20, 51.20, -129.90, 71.40), "maxzoom": 16,
     "tiles": ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"],
     "attribution": "Aerial imagery: USGS The National Map (public domain)"},
    {"id": "us-hi", "name": "Hawaii", "country": "US", "bbox": (-160.30, 18.90, -154.80, 22.30), "maxzoom": 16,
     "tiles": ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"],
     "attribution": "Aerial imagery: USGS The National Map (public domain)"},
]


# 07.09.2026 (Marc: Quellen-Register) — die Nennung im Bild kommt aus dem Register:
# vorgeschriebene Formel je Dienst (mit Änderungshinweis, wo die Lizenz ihn verlangt),
# eine Wahrheit für Vorschau, Video, Web-Karte und Rechte-Tabelle.
for _r in ORTHO_REGIONS:
    _n = _kq.nennung(_r["id"])
    if _n:
        _r["attribution"] = "Aerial imagery: " + _n
    if _r.get("ipv4") and _r.get("wms"):   # Dienst antwortet über IPv6 nicht (core/net.ipv4_zuerst)
        _net.ipv4_zuerst(_urlsplit(_r["wms"]["base"]).hostname)


# ── Weltweiter Untergrund für die Orthofotos ────────────────────────────────
# 03.09.2026 (Marc, Masca-Render): Die Landesdienste decken nur ihr Gebiet;
# über dem Meer und in der Ferne (steile Kamera) kamen Kachel-Löcher und bei
# PNOA unterhalb z7 ein Rausch-Muster. Darunter liegt jetzt NASA Blue Marble
# (gemeinfrei, global, z0–8): Meer bleibt Meer, ferne Küsten bleiben Küsten.
# Die Orthofoto-Quellen fordern erst ab `ORTHO_MINZOOM` Kacheln an.
BASE_LAYER = {
    "tiles": ["https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg"],
    "tileSize": 256, "maxzoom": 8,
    "attribution": "Background: NASA Blue Marble (GIBS)",
}
ORTHO_MINZOOM = 7

# 08.09.2026 (Marc: „Kacheln flackern, egal in welcher Qualität") — MapLibres `globe` blendet
# zwischen Zoom 11 und 12 mit Wanduhr-Übergang und Fehlerkorrektur von der Kugel auf Mercator;
# in dieser Zone kippt der Sichtkegel-Test der Kachelwahl von Bild zu Bild (dieselbe Kachel mit
# identischer Hüllbox: verworfen, ausgegeben, verworfen), eine gröbere Kachel blitzt ein Bild
# lang über den feinen auf. Kopflos gemessen (Masca-Probelauf, A-B-A-Rücksprünge der sichtbaren
# Kachelmengen): globe 40, mercator 4, dieser Ausdruck 3. Kugel also nur im Weltraum-Anflug
# (bis Zoom 7), ab Zoom 9 reines Mercator — der Übergang hängt allein am Zoom, ohne Uhr.
# JS-Spiegel: RZ_PROJECTION in ui/js/util.js.
PROJECTION = {"type": ["interpolate", ["linear"], ["zoom"], 7, "vertical-perspective", 9, "mercator"]}
# 05.09.2026 (Marc, Teneriffa-Schwarm bei Zoom 9: harte Naht PNOA/Sentinel, schwarzes
# Meer): Bei weiten Zoomstufen zeigt der Stapel NUR Sentinel-2 (weltweit einheitlich);
# die Landesdienste blenden erst ab Zoom 11 ein und sind ab 12,5 voll da. Gilt für
# Vorschau, Video und Leaflet-Export gleich.
# 06.09.2026 (Marc, Schorfheide: „warum schaltet er so früh aufs Luftbild"): eine Stufe
# später, 12 → 13,5 (1080p-Video-Zoom, 4K je +1). Rechnung: Sentinel-2 hat 10 m/px, bei
# 4K-Zoom 13 (~12 m/px auf 53° N) ist es noch pixelgenau, erst darüber wird es weich —
# genau da blendet das Luftbild jetzt ein. Nebeneffekt: die Gelände-Kachelnaht flimmert
# mit halbtransparentem Luftbild rund dreimal so stark (gemessen 1276 gegen 419 px).
ORTHO_FADE_FROM = 12.0
ORTHO_FADE_TO = 13.5
# 29.10.2026 (Marc, Masca: „das Startbild sieht verschwommen aus, erst beim Ranzoomen wird es detaillierter“) — bei
# Zoom 12,47 waren es 31 % Luftbild, der Rest Sentinel-2. Deckt EIN Landesdienst die Tour samt Umgebung allein ab (kein
# zweiter Dienst im Umkreis → keine Naht), blendet das Luftbild schon ab 10 ein und ist ab 11,5 voll da.
# JS-Spiegel: ortho_fade_frueh / ORTHO_FRUEH_RAND_KM in ui/js/util.js (rzOrthoFrueh).
ORTHO_FADE_FRUEH = (10.0, 11.5)
ORTHO_FRUEH_RAND_KM = 25.0
# 05.09.2026 (Beta-Tester: „bei Satellit in Hamburg nix") — weltweite Zwischenlage
# zwischen Blue Marble und den amtlichen Luftbildern: Sentinel-2 cloudless 2016
# von EOX, CC BY 4.0 (07.09.2026 aus den EOX-Capabilities: der 2016er Jahrgang ist
# CC BY, nicht BY-SA; kommerziell erlaubt, Nennung Pflicht), 10 m, bis z14 (echtes
# Detail nur bis z13). Die Jahrgänge 2017+ sind CC BY-NC-SA — deshalb bewusst 2016.
# Damit ist „Satellit (kostenlos)" nirgends mehr leer; Lücken (Hamburg) und
# Gegenden ohne Landesdienst zeigen Sentinel statt Matsch oder OpenFreeMap.
SENTINEL_LAYER = {
    "id": "sentinel",
    "tiles": ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg"],
    # 10.10.2026 (Marc-Log, 4K-Render: 83 Kacheln „403 Forbidden“ auf z14) — EOX liefert z14 nicht (mehr) frei aus;
    # echtes Detail hat Sentinel-2 ohnehin nur bis z13. Darüber vergrößert MapLibre z13 selbst.
    "tileSize": 256, "maxzoom": 13,
    # Formel laut EOX-Capabilities (Quellen-Register „sentinel"): EOxCloudless … by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)
    "attribution": ('<a href="https://cloudless.eox.at">EOxCloudless</a> by '
                    '<a href="https://eox.at">EOX IT Services GmbH</a> '
                    '(Contains modified Copernicus Sentinel data 2016), CC BY 4.0'),
    "name": "Sentinel-2 (10 m, 2016)",
}

# ── Kacheldichte (07.09.2026, Marc: „die ganze Insel ist unscharf") ──────────
# MapLibre wählt die Kachelstufe aus Zoom und tileSize, NICHT aus dem Pixelmaßstab
# (devicePixelRatio): eine 256-px-Kachel deckt immer 256 CSS-Pixel. Auf Retina (×2)
# und im Video (Video ÷ Vorschau: ×2,3 bei 1080p, ×4,7 bei 4K aus 818 px Vorschau)
# wird jedes Kachelpixel entsprechend vergrößert — Sentinel-2 wirkte über Teneriffa
# flächig weich, obwohl die Daten 10 m/px hergeben. Abhilfe: tileSize je Verdopplung
# des Pixelmaßstabs halbieren → MapLibre holt eine Stufe tiefer (viermal so viele
# Kacheln, je 256 px), das Kachelpixel landet ≈ 1:1 auf dem Ausgabepixel. Höchstens
# zwei Stufen (16× Kacheln); darüber wird es teuer, und die Quellen sind ohnehin am
# Ende (Sentinel z14). Spiegel in ui/js/util.js rzTileSize — bei Änderung beide pflegen.
TILE_DENSITY_MAX_STEPS = 2


def tile_size_for(base: int, dpr: float = 1.0) -> int:
    """tileSize einer Raster-Quelle für den Pixelmaßstab `dpr` (1 = keine Änderung)."""
    try:
        d = float(dpr or 1.0)
    except (TypeError, ValueError):
        d = 1.0
    k = int(round(math.log2(max(1.0, d))))
    k = max(0, min(TILE_DENSITY_MAX_STEPS, k))
    return max(32, int(base) >> k)

# ── Nachlesen: Bedingungen der Anbieter (Einstellungen → Karten, Handbuch) ─
# Marc, 03.09.2026: „setze links zu den quellen … dass jeder selbst nachlesen
# kann, was in den terms steht". Alles hier ist UNSERE Lesart der Bedingungen;
# Bedingungen ändern sich, und wir können uns irren — die Links sind die Quelle.
TERMS_LINKS = [
    {"id": "mapbox_terms", "label": "Mapbox Product Terms (§1.7 Print or Video Use)", "url": "https://www.mapbox.com/legal/product-terms"},
    {"id": "mapbox_tos", "label": "Mapbox Terms of Service", "url": "https://www.mapbox.com/legal/tos"},
    {"id": "maptiler_terms", "label": "MapTiler Cloud Terms of Service (§4 Free plan, §5 Limited Videos)", "url": "https://www.maptiler.com/terms/"},
    {"id": "maptiler_pricing", "label": "MapTiler Cloud — Tarife", "url": "https://www.maptiler.com/cloud/pricing/"},
    {"id": "osm_copyright", "label": "OpenStreetMap — Urheberrecht und Lizenz (ODbL)", "url": "https://www.openstreetmap.org/copyright"},
    {"id": "osm_tile_policy", "label": "OpenStreetMap Tile Usage Policy", "url": "https://operations.osmfoundation.org/policies/tiles/"},
    {"id": "openfreemap", "label": "OpenFreeMap — Nutzung und Lizenz", "url": "https://openfreemap.org/"},
    {"id": "openmaptiles", "label": "OpenMapTiles-Lizenz (BSD-3 / CC BY 4.0)", "url": "https://github.com/openmaptiles/openmaptiles/blob/master/LICENSE.md"},
    {"id": "aws_terrain", "label": "AWS Terrain Tiles (Mapzen/Tilezen) — Nennung", "url": "https://registry.opendata.aws/terrain-tiles/"},
    {"id": "nasa_gibs", "label": "NASA GIBS — Nutzung (gemeinfrei)", "url": "https://www.earthdata.nasa.gov/engage/open-data-services-software-policies"},
    {"id": "dl_de_by", "label": "Datenlizenz Deutschland – Namensnennung 2.0 (dl-de/by-2-0)", "url": "https://www.govdata.de/dl-de/by-2-0"},
    {"id": "dl_de_zero", "label": "Datenlizenz Deutschland – Zero 2.0 (dl-de/zero-2-0)", "url": "https://www.govdata.de/dl-de/zero-2-0"},
    {"id": "cc_by_4", "label": "Creative Commons BY 4.0", "url": "https://creativecommons.org/licenses/by/4.0/"},
    {"id": "ign_es", "label": "IGN España — Nutzungsbedingungen PNOA", "url": "https://www.ign.es/web/ign/portal/politica-datos"},
    {"id": "ign_fr", "label": "IGN France — Géoplateforme, Lizenz (Etalab)", "url": "https://geoservices.ign.fr/cgu-licences"},
    {"id": "swisstopo", "label": "swisstopo — Nutzungsbedingungen", "url": "https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste"},
    {"id": "basemap_at", "label": "basemap.at — Nutzungsbedingungen (CC BY 4.0)", "url": "https://basemap.at/nutzungsbedingungen/"},
    {"id": "pdok", "label": "PDOK Luchtfoto — Lizenz", "url": "https://www.pdok.nl/introductie/-/article/luchtfoto-pdok"},
    {"id": "gsi_jp", "label": "GSI Japan — Nutzungsbedingungen (地理院タイル)", "url": "https://maps.gsi.go.jp/development/ichiran.html"},
    {"id": "usgs", "label": "USGS The National Map — gemeinfrei", "url": "https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map"},
    {"id": "google_geo", "label": "Zum Vergleich: Google Geo Guidelines (Earth/Earth Studio)", "url": "https://about.google/brand-resource-center/products-and-services/geo-guidelines/"},
]


def _area(b) -> float:
    return max(0.0, (b[2] - b[0])) * max(0.0, (b[3] - b[1]))


def bbox_tuple(bbox) -> Optional[tuple]:
    """(lon_min, lat_min, lon_max, lat_max) aus Tupel/Liste ODER dem Objekt
    {min_lat, max_lat, min_lon, max_lon} von core/gpx.py. None = unbrauchbar."""
    if not bbox:
        return None
    try:
        if isinstance(bbox, dict):
            t = (float(bbox["min_lon"]), float(bbox["min_lat"]), float(bbox["max_lon"]), float(bbox["max_lat"]))
        else:
            t = (float(bbox[0]), float(bbox[1]), float(bbox[2]), float(bbox[3]))
    except Exception:
        return None
    return t


# ── Bekannte Lücken in „Satellit (kostenlos)" (04.09.2026) ────────────────
# Gebiete, die im Rechteck eines Landesdienstes liegen, aber KEINE Luftbilder
# liefern (durchsichtig → Blue Marble). Die Karte sagt es dann klar, statt
# dass Tester rätseln („Satellit fehlt in meinem Fall die Kachel Hamburg").
# Hamburg stand hier bis zum 31.12.2026 (alter Dienst abgeschaltet), jetzt mit der DOP-Zeitreihe dabei.
KNOWN_GAPS: list[dict] = []

# 12.10.2026 (Web-Version, Marc: „weglassen“) — Luftbild-Länder, deren Freigabe für Videos im Quellen-Register nicht
# geklärt („unknown“) oder verneint („false“) ist, benutzt die App nicht: Vorschau und Video zeigen dort den Untergrund
# (Sentinel-2), der Hinweis nennt den Grund (KNOWN_GAPS). Wird die Freigabe im Register auf „true“ geklärt, sind sie
# automatisch wieder dabei. Betrifft derzeit Italien (Ortofoto AGEA 2012, Lizenz unbelegt).
OHNE_VIDEO_FREIGABE = [r for r in ORTHO_REGIONS if ((_kq.eintrag(r["id"]) or {}).get("commercial_video") in ("unknown", "false"))]
ORTHO_REGIONS = [r for r in ORTHO_REGIONS if r not in OHNE_VIDEO_FREIGABE]
for _r in OHNE_VIDEO_FREIGABE:
    KNOWN_GAPS.append({"id": _r["id"], "name": _r["name"], "bbox": _r["bbox"],
                       "reason": "Für diese Luftbilder ist keine Freigabe für veröffentlichte Videos belegt — "
                                 "deshalb nimmt die App sie nicht, bis die Lizenz geklärt ist."})


# ── Regionen mit eigenem Schlüssel (18.09.2026) ─────────────────────────────
_REGION_KEY_VALUES: dict = {}


def set_region_keys(values) -> None:
    """Schlüsselwerte aus den Einstellungen (app.py) — {"dk_key": "…", …}; leer = Region aus."""
    global _REGION_KEY_VALUES
    _REGION_KEY_VALUES = {k: (str(v).strip() if v else "") for k, v in (values or {}).items()}


def region_key_value(region: dict) -> str:
    return _REGION_KEY_VALUES.get(region.get("key") or "", "") if region.get("key") else ""


def region_usable(region: dict) -> bool:
    """Ohne `key` immer; mit `key` nur, wenn ein Wert gesetzt ist."""
    return (not region.get("key")) or bool(region_key_value(region))


def keyed_regions_missing(bbox) -> list[dict]:
    """Schlüssel-Regionen, die den Mittelpunkt decken, aber keinen Wert haben (für den Hinweis)."""
    bbox = bbox_tuple(bbox)
    if not bbox:
        return []
    cx = (bbox[0] + bbox[2]) / 2.0; cy = (bbox[1] + bbox[3]) / 2.0
    return [r for r in ORTHO_REGIONS if r.get("key") and not region_usable(r)
            and r["bbox"][0] <= cx <= r["bbox"][2] and r["bbox"][1] <= cy <= r["bbox"][3]]


def gaps_for_bbox(bbox) -> list[dict]:
    """Bekannte Lücken, die das Track-Rechteck berühren."""
    b = bbox_tuple(bbox)
    if not b:
        return []
    out = []
    for g in KNOWN_GAPS:
        gb = g["bbox"]
        if b[0] <= gb[2] and b[2] >= gb[0] and b[1] <= gb[3] and b[3] >= gb[1]:
            out.append(g)
    return out


def regions_for_bbox(bbox) -> list[dict]:
    """Alle Orthofoto-Regionen, deren Rechteck den MITTELPUNKT des Track-
    Rechtecks enthält — kleinste Fläche zuerst (Berlin vor Brandenburg,
    Bundesland vor Land). Leer = keine Abdeckung."""
    bbox = bbox_tuple(bbox)
    if not bbox:
        return []
    cx = (bbox[0] + bbox[2]) / 2.0
    cy = (bbox[1] + bbox[3]) / 2.0
    hits = [r for r in ORTHO_REGIONS
            if region_usable(r)   # 18.09.2026: Schlüssel-Regionen nur mit Wert
            and r["bbox"][0] <= cx <= r["bbox"][2] and r["bbox"][1] <= cy <= r["bbox"][3]]
    hits.sort(key=lambda r: _area(r["bbox"]))
    return hits


def region_for_bbox(bbox) -> Optional[dict]:
    """Die wahrscheinlichste Region (kleinste Fläche um den Mittelpunkt)."""
    hits = regions_for_bbox(bbox)
    return hits[0] if hits else None


def ortho_frueh(stack: list[dict], bbox) -> bool:
    """29.10.2026 — Luftbild schon in der Übersicht? Nur wenn genau EIN Landesdienst im Stapel ist, sein Rechteck die
    Tour samt ORTHO_FRUEH_RAND_KM Umgebung enthält und kein anderer Dienst in diese Umgebung reicht (sonst Nähte)."""
    b = bbox_tuple(bbox)
    if not b or len(stack or []) != 1:
        return False
    import math
    cy = (b[1] + b[3]) / 2.0
    dy = ORTHO_FRUEH_RAND_KM / 111.32
    dx = ORTHO_FRUEH_RAND_KM / (111.32 * max(0.05, math.cos(math.radians(cy))))
    u = (b[0] - dx, b[1] - dy, b[2] + dx, b[3] + dy)
    r = stack[0]["bbox"]
    if not (r[0] <= u[0] and r[1] <= u[1] and u[2] <= r[2] and u[3] <= r[3]):
        return False
    for o in ORTHO_REGIONS:
        if o is stack[0] or o.get("id") == stack[0].get("id") or not region_usable(o):
            continue
        ob = o["bbox"]
        if ob[0] < u[2] and u[0] < ob[2] and ob[1] < u[3] and u[1] < ob[3]:
            return False
    return True


def ortho_fade(stack: list[dict], bbox) -> tuple:
    """Einblend-Zoom (von, bis) der Landesdienste: früh (ortho_frueh) oder wie bisher."""
    return ORTHO_FADE_FRUEH if ortho_frueh(stack, bbox) else (ORTHO_FADE_FROM, ORTHO_FADE_TO)


def region_stack(bbox) -> list[dict]:
    """Welche Regionen werden übereinandergelegt? Rechtecke der Bundesländer
    überlappen sich stark (Potsdam liegt im Rechteck von Sachsen-Anhalt). Da
    die Landesdienste außerhalb ihrer Grenzen durchsichtige PNGs liefern
    (03.09.2026 für alle 15 geprüft), werden ALLE Treffer gestapelt —
    kleinste Fläche oben, höchstens vier."""
    hits = regions_for_bbox(bbox)
    if not hits:
        return []
    # 03.09.2026 (Seebensee/Tirol): auch über Ländergrenzen stapeln. Der
    # Track lag im Rechteck von Bayern UND Österreich; allein gewählt liefert
    # der bayerische Dienst außerhalb Bayerns WEISSE Kacheln (JPEG) — als
    # PNG mit Alpha im Stapel scheint darunter Österreich durch.
    return hits[:4]


def wms_tile_template(wms: dict, transparent: bool = False) -> str:
    """WMS-GetMap als Kachelvorlage — MapLibre/Mapbox GL ersetzen
    `{bbox-epsg-3857}` selbst je Kachel. `transparent` = PNG mit Alpha, damit
    im Stapel das nächste Land durchscheint."""
    base = wms["base"]
    sep = "&" if "?" in base else "?"
    fmt = wms.get("format", "image/jpeg")
    if transparent or fmt == "image/png":
        fmt = "image/png&TRANSPARENT=TRUE"     # Alpha außerhalb der Abdeckung → Untergrund scheint durch
    return (base + sep + "SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=" + wms["layers"]
            + "&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=" + fmt)


def region_tiles(region: dict, transparent: bool = False, proxy_base: str = "") -> list[str]:
    """Kachelvorlage(n) einer Region. Mit `proxy_base` (lokaler Media-Server der
    App, s. core/tileproxy.py) läuft alles über `/tile/<id>/{z}/{x}/{y}` — das
    löst CORS (SH, ST, SN senden keine Freigabe) und speist den Zwischenspeicher."""
    if proxy_base:
        return [proxy_base.rstrip("/") + "/tile/" + region["id"] + "/{z}/{x}/{y}" + ("?t=1" if transparent else "")]
    if region.get("tiles"):
        return [u.replace("{key}", region_key_value(region)) for u in region["tiles"]]   # 18.09.2026: eigener Schlüssel
    return [wms_tile_template(region["wms"], transparent=transparent)]


def stack_attribution(stack: list[dict]) -> str:
    """Nennung eines Stapels: erste vollständig, weitere ohne „Luftbild:"-Vorsatz."""
    out = []
    for i, r in enumerate(stack):
        a = r["attribution"]
        if i and a.startswith("Aerial imagery: "):
            a = a[len("Aerial imagery: "):]
        if a not in out:
            out.append(a)
    return " | ".join(out)


def ortho_farbe(adj) -> int:
    """Farbkorrektur der Luftbilder 0…100 (`adjust["grade"]`), Spiegel von util.js rzOrthoFarbe."""
    try:
        v = float((adj or {}).get("grade", 0)) if isinstance(adj, dict) else 0.0
    except (TypeError, ValueError):
        v = 0.0
    return max(0, min(100, int(round(v))))


def ortho_schaerfe(adj) -> int:
    """Nachschärfen der Landesluftbilder 0…200 % (`adjust["schaerfe"]`, fehlt: 100 = Stärke 1,0; 26.10.2026), Spiegel von
    util.js rzOrthoSchaerfe."""
    try:
        v = float((adj or {}).get("schaerfe", 100)) if isinstance(adj, dict) else 100.0
    except (TypeError, ValueError):
        v = 100.0
    return max(0, min(200, int(round(v))))


def mit_schaerfe(url: str, s: int) -> str:
    """Kachel-Adresse der Weiche mit `s=` (Nachschärfen je Kachel), Spiegel von util.js rzMitSchaerfe."""
    ohne = re.sub(r"([?&])s=[^&]*(&|$)", lambda m: m.group(1) if m.group(2) else "", url).rstrip("?&")
    return ohne + ("&" if "?" in ohne else "?") + f"s={s}" if s > 0 else ohne


def ortho_schnee(adj) -> int:
    """Winter: Schnee ab dieser Höhe in m (`adjust["schnee"]`, 0 = aus; 28.11.2026), Spiegel von util.js rzOrthoSchnee."""
    try:
        v = float((adj or {}).get("schnee", 0)) if isinstance(adj, dict) else 0.0
    except (TypeError, ValueError):
        v = 0.0
    return max(0, min(9000, int(round(v))))


def mit_schnee(url: str, w: int) -> str:
    """Kachel-Adresse der Weiche mit `w=` (Schnee ab Höhe, core/schnee), Spiegel von util.js rzMitSchnee."""
    ohne = re.sub(r"([?&])w=[^&]*(&|$)", lambda m: m.group(1) if m.group(2) else "", url).rstrip("?&")
    return ohne + ("&" if "?" in ohne else "?") + f"w={w}" if w > 0 else ohne


def mit_farbe(url: str, g: int) -> str:
    """Kachel-Adresse der Weiche mit `g=` (Farbkorrektur je Kachel, core/farbkorrektur), Spiegel von util.js rzMitFarbe."""
    ohne = re.sub(r"([?&])g=[^&]*(&|$)", lambda m: m.group(1) if m.group(2) else "", url).rstrip("?&")
    return ohne + ("&" if "?" in ohne else "?") + f"g={g}" if g > 0 else ohne


def stack_style(stack: list[dict], proxy_base: str = "", adjust=None, dpr: float = 1.0, fade: tuple = None) -> dict:
    """GL-Style mit einer Raster-Quelle je Region; unterste = größte Fläche."""
    # 25.10.2026 — Farbkorrektur je Kachel über die Weiche (`?g=`), statt Leinwand-Ebene (bremste Apple-Grafik)
    _farbe = ortho_farbe(adjust) if proxy_base else 0
    # 04.09.2026 (Marc, Brandenburg bei Zoom 7): Auch eine EINZELNE Region
    # immer als PNG mit Alpha — als JPEG füllt der Landesdienst alles
    # außerhalb seiner Grenze WEISS, und der Blue-Marble-Untergrund kommt nie
    # zum Vorschein (weiße Fläche mit Brandenburg-Insel). XYZ-Dienste ohne
    # Alpha-Variante (AT, LU, CZ …) bleiben, wie sie sind.
    transparent = True
    sources, layers = {}, []
    # Untergrund zuerst (ganz unten): Meer, Ferne, Lücken der Landesdienste.
    sources["rz-base"] = {"type": "raster", "tiles": list(BASE_LAYER["tiles"]), "tileSize": tile_size_for(BASE_LAYER["tileSize"], dpr),
                          "maxzoom": BASE_LAYER["maxzoom"], "attribution": BASE_LAYER["attribution"]}
    layers.append({"id": "rz-base", "type": "raster", "source": "rz-base", "minzoom": 0})
    # Sentinel-2 (weltweit, 10 m) zwischen Untergrund und Landesdiensten (05.09.2026)
    _schnee = ortho_schnee(adjust) if proxy_base else 0   # 28.11.2026 — Winter: Schnee ab Höhe je Kachel
    _sen_tiles = ([mit_schnee(mit_farbe(proxy_base.rstrip("/") + "/tile/sentinel/{z}/{x}/{y}", _farbe), _schnee)] if proxy_base
                  else list(SENTINEL_LAYER["tiles"]))   # 25.10.2026 — über die Weiche (Farbkorrektur)
    sources["rz-raster-sentinel"] = {"type": "raster", "tiles": _sen_tiles, "tileSize": tile_size_for(SENTINEL_LAYER["tileSize"], dpr),
                                     "maxzoom": SENTINEL_LAYER["maxzoom"], "attribution": SENTINEL_LAYER["attribution"]}
    # Luftbild-Optik auf Sentinel als ABWEICHUNG vom Werk (07.09.2026, Marc: Regler
    # wirkten in der Übersicht nicht): Werk 25/8/0/0 = Sentinel unverändert (mit den
    # Werkswerten direkt wurde das Meer schwarz, 05.09.), Regler bewegen beide Ebenen.
    lay_s = {"id": "rz-raster-sentinel", "type": "raster", "source": "rz-raster-sentinel", "minzoom": 0}
    _a = ortho_adjust(adjust); _sen = {k: _a[k] - ORTHO_ADJUST_DEFAULT[k] for k in _a}
    _psen = raster_adjust_paint(_sen)
    if _psen:
        lay_s["paint"] = _psen
    layers.append(lay_s)
    for r in reversed(stack):            # groß → klein = unten → oben
        sid = "rz-raster-" + r["id"] if transparent else "rz-raster"
        src = {"type": "raster", "tiles": [(mit_schnee(mit_schaerfe(mit_farbe(u, _farbe), ortho_schaerfe(adjust)), _schnee) if proxy_base else u)
                                          for u in region_tiles(r, transparent=transparent, proxy_base=proxy_base)],
               "tileSize": tile_size_for(256, dpr), "minzoom": int(r.get("minzoom", ORTHO_MINZOOM)),
               "maxzoom": int(r.get("maxzoom", 19)), "attribution": r["attribution"]}
        if r.get("scheme") == "tms" and not proxy_base:   # die Weiche spiegelt y selbst
            src["scheme"] = "tms"
        sources[sid] = src
        f0, f1 = fade or (ORTHO_FADE_FROM, ORTHO_FADE_TO)   # 29.10.2026 — ortho_fade (früh, wenn ein Dienst allein deckt)
        lay = {"id": sid, "type": "raster", "source": sid, "minzoom": f0}
        paint = dict(raster_adjust_paint(adjust))
        paint["raster-opacity"] = ["interpolate", ["linear"], ["zoom"], f0, 0.0, f1, 1.0]
        lay["paint"] = paint
        layers.append(lay)
    # 17.09.2026 — Relief (Hillshade) über allen Luftbild-Ebenen, unter der Beschriftung.
    _rel = ortho_relief(adjust)
    _dem = terrain_source("aws", proxy_base=proxy_base)
    if _dem:
        sources[RELIEF_SOURCE_ID] = _dem
        layers.append({"id": RELIEF_LAYER_ID, "type": "hillshade", "source": RELIEF_SOURCE_ID, "minzoom": RELIEF_MINZOOM,
                       "layout": {"visibility": "visible" if _rel > 0 else "none"}, "paint": relief_paint(_rel)})
    # Weltkugel: MapLibre 5 zeichnet bei kleinem Zoom einen Globus (Anflug aus
    # dem All wie bei Mapbox) — der Blue-Marble-Untergrund macht ihn erst schön.
    return {"version": 8, "projection": PROJECTION, "sources": sources, "layers": layers}


def region_leaflet(region: dict, transparent: bool = False) -> dict:
    """Für die Leaflet-Exporte (Web-Karte, Tour-Map-HTML): Form wie
    `tourmap_html.OSM_TILE_STYLES`, plus `wms` wenn es ein WMS ist."""
    d = {"label": "Luftbild " + region["name"], "sub": "", "max": int(region.get("maxzoom", 19)),
         "attr": region["attribution"], "region": region["id"]}
    if region.get("tiles"):
        d["url"] = region["tiles"][0]
        if region.get("scheme") == "tms":
            d["tms"] = True
    else:
        d["url"] = ""
        d["wms"] = dict(region["wms"])
        if transparent:
            d["wms"]["format"] = "image/png"
            d["wms"]["transparent"] = True
    return d


def base_leaflet() -> dict:
    return {"label": "NASA Blue Marble", "url": BASE_LAYER["tiles"][0], "sub": "", "max": BASE_LAYER["maxzoom"],
            "attr": BASE_LAYER["attribution"], "base": True}


def sentinel_leaflet() -> dict:
    return {"label": SENTINEL_LAYER["name"], "url": SENTINEL_LAYER["tiles"][0], "sub": "", "max": SENTINEL_LAYER["maxzoom"],
            "attr": SENTINEL_LAYER["attribution"], "sentinel": True}


def stack_leaflet(stack: list[dict], adjust=None, bbox=None) -> dict:
    """Leaflet-Kachelangabe für einen Stapel: `stack` = Liste unten → oben,
    immer mit dem Blue-Marble-Untergrund als erster Ebene, darüber Sentinel-2
    (05.09.2026, weltweit), darüber die Landesdienste. Leerer Stapel = nur
    Untergrund + Sentinel (Gegend ohne amtliche Luftbilder)."""
    if not stack:
        d = dict(sentinel_leaflet())
        d["label"] = "Luftbild " + SENTINEL_LAYER["name"]
        d["stack"] = [base_leaflet(), sentinel_leaflet()]
        d["adjust"] = ortho_adjust(adjust)
        return d
    # 04.09.2026 (Marc, Brandenburg bei Zoom 7): Auch eine EINZELNE Region
    # immer als PNG mit Alpha — als JPEG füllt der Landesdienst alles
    # außerhalb seiner Grenze WEISS, und der Blue-Marble-Untergrund kommt nie
    # zum Vorschein (weiße Fläche mit Brandenburg-Insel). XYZ-Dienste ohne
    # Alpha-Variante (AT, LU, CZ …) bleiben, wie sie sind.
    transparent = True
    d = region_leaflet(stack[0], transparent=transparent)
    d["attr"] = stack_attribution(stack)
    if transparent:
        d["label"] = "Luftbild " + "/".join(r["name"] for r in stack)
    d["stack"] = [base_leaflet(), sentinel_leaflet()] + [dict(region_leaflet(r, transparent=transparent), min=int(round(ortho_fade(stack, bbox)[1]))) for r in reversed(stack) if not r.get("key")]   # 18.09.2026: kein Schlüssel ins HTML
    d["adjust"] = ortho_adjust(adjust)   # Luftbild-Optik (CSS-Filter im Export)
    return d


def raster_style(tiles: list[str], *, tile_size: int = 256, maxzoom: int = 19,
                 attribution: str = "", scheme: str = "xyz", dpr: float = 1.0) -> dict:
    """GL-Style-8-Objekt mit EINER Raster-Quelle. Kein Layer-maxzoom, damit
    oberhalb der letzten Kachelstufe hochskaliert statt schwarz wird
    (Marc: hochskalieren, nicht die Quelle wechseln)."""
    src = {"type": "raster", "tiles": tiles, "tileSize": tile_size_for(tile_size, dpr),
           "maxzoom": int(maxzoom), "attribution": attribution}
    if scheme == "tms":
        src["scheme"] = "tms"
    return {"version": 8, "projection": PROJECTION,   # 03.09.2026: Weltkugel wie bei Mapbox
            "sources": {"rz-raster": src},
            "layers": [{"id": "rz-raster", "type": "raster", "source": "rz-raster", "minzoom": 0}]}


TERRAIN_AWS_PROXY_ID = "terrain-aws"     # Weiche: /tile/terrain-aws/{z}/{x}/{y}
# 23.10.2026 (Marc: „bessere Kartendarstellungen", Prototyp „GPS Studio Karten": Feinstufe ist der größte Hebel) — über
# die Weiche bis z16: Mapterhorn liefert dort seine z15 (≈ 2,4 m je Pixel in Mitteleuropa, amtliche Laserscans);
# AWS (bis z15) wird für z16 aus der z15-Kachel vergrößert. Ohne Weiche bleibt AWS bei 15.
TERRAIN_PROXY_MAXZOOM = 16
# 07.10.2026 (Kartenlooks) — dieselben Kacheln OHNE Klemme: die Meerestiefen-Stufen der Seekarte brauchen den Meeresboden
TERRAIN_AWS_ROH_PROXY_ID = "terrain-aws-roh"     # Weiche: /tile/terrain-aws-roh/{z}/{x}/{y}

# ── Beschriftungs-Overlay für Raster-Stile (04.09.2026) ──────────────────────
# Marc: „Auf der Karte anzeigen — Orte, Straßen usw. — funktioniert bei Satellit
# (kostenlos) nicht." Rasterkarten haben keine Ebenen, die man schalten könnte.
# Deshalb liegen über gov-/raster-Stilen die Vektor-Ebenen von OpenFreeMap
# (OpenMapTiles, frei, ohne Schlüssel), nach Gruppen benannt `rz-ov-<gruppe>-…`:
# places · roads · pois · transit · admin. Schnappschuss im Bundle:
# ui/vendor/ofm-liberty-overlay.json (scripts/update_ofm_overlay.py).
LABEL_GROUPS = ("places", "roads", "pois", "transit", "admin")

# ── Luftbild-Optik (04.09.2026, Marc: „Brandenburg sieht halb tot aus" / „go") ──
# Landesluftbilder sind oft flau. Vier Regler wirken NUR auf die Orthofoto-
# Ebenen (nicht auf den Blue-Marble-Untergrund): Sättigung, Kontrast (je
# −100…100 %), Helligkeit (−100…100 %), Farbton (−180…180°). Werk: 25/8/0/0.
# GL: raster-saturation/-contrast/-brightness-min/-max/-hue-rotate;
# Leaflet-Exporte: CSS filter saturate()/contrast()/brightness()/hue-rotate().
ORTHO_ADJUST_DEFAULT = {"sat": 25.0, "con": 8.0, "bri": 0.0, "hue": 0.0}


def ortho_adjust(adj) -> dict:
    """Beliebige Eingabe → vollständiges, geklemmtes Regler-Dict."""
    out = dict(ORTHO_ADJUST_DEFAULT)
    if isinstance(adj, dict):
        for k in out:
            try:
                out[k] = float(adj.get(k, out[k]))
            except (TypeError, ValueError):
                pass
    for k, lim in (("sat", 100), ("con", 100), ("bri", 100), ("hue", 180)):
        out[k] = max(-lim, min(lim, out[k]))
    return out


def raster_adjust_paint(adj) -> dict:
    """GL-Paint für eine Orthofoto-Ebene (nur Werte ≠ 0)."""
    a = ortho_adjust(adj)
    paint = {}
    if a["sat"]: paint["raster-saturation"] = round(a["sat"] / 100.0, 3)
    if a["con"]: paint["raster-contrast"] = round(a["con"] / 100.0, 3)
    if a["bri"] > 0: paint["raster-brightness-min"] = round(a["bri"] / 100.0 * 0.5, 3)
    if a["bri"] < 0: paint["raster-brightness-max"] = round(1.0 + a["bri"] / 100.0 * 0.5, 3)
    if a["hue"]: paint["raster-hue-rotate"] = round(a["hue"], 1)
    return paint


# ── Relief unter den Luftbildern (17.09.2026) ────
# Sentinel-2 (10 m) wirkt flach: keine Schatten, kein Licht. Ein Hillshade aus den
# ohnehin geladenen AWS-Geländedaten (dieselbe Quelle wie das 3D-Gelände, über die
# lokale Weiche) liegt als eigene Ebene über den Orthofoto-Ebenen und unter der
# Beschriftung. Regler `ortho_relief` 0…100 % → hillshade-exaggeration 0…RELIEF_MAX;
# 0 = Ebene unsichtbar. Erst ab RELIEF_MINZOOM: darunter trägt Blue Marble schon sein
# eigenes Relief. JS-Spiegel: util.js _stackStyle + rz-mapadjust.js applyAdjust.
ORTHO_RELIEF_DEFAULT = 0.0   # 18.09.2026 Marc: „lass den, aber default ist 0“ (Looks bringen ihr eigenes Relief mit)
RELIEF_MAX = 0.8
RELIEF_MINZOOM = 6
RELIEF_LAYER_ID = "rz-hillshade"
RELIEF_SOURCE_ID = "rz-dem"


def ortho_relief(adj) -> float:
    """Relief-Regler aus einem Optik-Dict (0…100), fehlend = Werk."""
    try:
        v = float((adj or {}).get("relief", ORTHO_RELIEF_DEFAULT)) if isinstance(adj, dict) else ORTHO_RELIEF_DEFAULT
    except (TypeError, ValueError):
        v = ORTHO_RELIEF_DEFAULT
    return max(0.0, min(100.0, v))


def relief_paint(relief_pct: float) -> dict:
    """Paint der Hillshade-Ebene für einen Reglerwert."""
    return {"hillshade-exaggeration": round(max(0.0, min(100.0, float(relief_pct))) / 100.0 * RELIEF_MAX, 3),
            "hillshade-shadow-color": "#1f2430", "hillshade-highlight-color": "#ffffff",
            "hillshade-accent-color": "#3a3f4a", "hillshade-illumination-direction": 335}
_OVERLAY_CACHE: Optional[dict] = None


def label_overlay() -> dict:
    """Der gebündelte Schnappschuss (sources/glyphs/sprite/layers) oder {}."""
    global _OVERLAY_CACHE
    if _OVERLAY_CACHE is None:
        try:
            pfad = Path(__file__).resolve().parent.parent / "ui" / "vendor" / "ofm-liberty-overlay.json"
            _OVERLAY_CACHE = json.loads(pfad.read_text(encoding="utf-8"))
        except Exception:      # noqa: BLE001
            _OVERLAY_CACHE = {}
    return _OVERLAY_CACHE


def add_label_overlay(style, labels: Optional[dict]):
    """Vektor-Beschriftung über einen Raster-Stil (dict) legen. `labels` =
    {places, roads, pois, transit, admin: bool}; None = nichts anhängen.
    Ebenen aller Gruppen kommen mit (Sichtbarkeit je Gruppe), damit die
    Schalter in der Vorschau ohne Stilwechsel greifen."""
    if labels is None or not isinstance(style, dict):
        return style
    ov = label_overlay()
    if not ov.get("layers"):
        return style
    st = dict(style)
    st["sources"] = dict(st.get("sources") or {})
    src = dict(ov["sources"]["openmaptiles"])
    src["attribution"] = ov.get("attribution", "")
    st["sources"]["openmaptiles"] = src
    st["glyphs"] = ov["glyphs"]
    st["sprite"] = ov["sprite"]
    layers = list(st.get("layers") or [])
    for l in ov["layers"]:
        l = json.loads(json.dumps(l))
        g = (l.get("metadata") or {}).get("rz_group", "")
        lay = dict(l.get("layout") or {})
        lay["visibility"] = "visible" if labels.get(g, True) else "none"
        l["layout"] = lay
        layers.append(l)
    st["layers"] = layers
    return st


def terrain_source(name: str, *, maptiler_key: str = "", proxy_base: str = "") -> Optional[dict]:
    """raster-dem-Quelle. AWS-Terrarium enthält MEERESTIEFEN (Bathymetrie):
    an Küsten fiel das Gelände als dunkle Klippe ins Meer (Masca, 03.09.2026).
    Mit `proxy_base` laufen die Kacheln über die lokale Weiche, die alles
    unter 0 m auf 0 m klemmt (core/tileproxy.clamp_terrarium)."""
    t = TERRAIN.get(name)
    if not t:
        return None
    src = {"type": "raster-dem", "tileSize": t["tileSize"], "maxzoom": t["maxzoom"]}
    if t.get("url"):
        src["url"] = t["url"]
    if t.get("tiles"):
        src["tiles"] = [u.replace("{maptiler_key}", maptiler_key) for u in t["tiles"]]
        if name == "aws" and proxy_base:
            src["tiles"] = [proxy_base.rstrip("/") + "/tile/" + TERRAIN_AWS_PROXY_ID + "/{z}/{x}/{y}"]
            src["maxzoom"] = TERRAIN_PROXY_MAXZOOM
    if t.get("encoding"):
        src["encoding"] = t["encoding"]
    if t.get("attribution"):
        src["attribution"] = t["attribution"]
    return src


def style_badge(key: str) -> str:
    """free | key | video_rights | video_warn | video_no. 07.09.2026: bei freien Rasterkarten
    entscheidet das Quellen-Register (Server-Regeln: CyclOSM/HOT = video_no, OSM/OpenTopoMap
    = video_warn). Bei „Satellit (kostenlos)" hängt es am Stapel → resolve()["rights"]."""
    s = STYLE_BY_KEY.get(key)
    if not s:
        return "free"
    b = PROVIDERS[s["provider"]]["badge"]
    if b == "free" and s["kind"] != "gov":
        st = _kq.stil_status(key)["status"]
        if st == "false":
            return "video_no"
        if st == "unknown":
            return "video_warn"
    return b


def video_ok(key: str) -> bool:
    """False bei Mapbox (gekaufte Videorechte) und bei Diensten, deren Server-Regeln das
    Bild-für-Bild-Rendern verbieten (Quellen-Register)."""
    return style_badge(key) not in ("video_rights", "video_no")


def style_url(st: dict, proxy_base: str = "") -> str:
    """Stil-Adresse; `{proxy}` = lokale Kachel-Weiche (eigene Stile, core/kartenlook.py). Ohne Weiche → `basis_url`."""
    u = st.get("style_url") or ""
    if "{proxy}" in u:
        return u.replace("{proxy}", proxy_base.rstrip("/")) if proxy_base else (st.get("basis_url") or "")
    return u


def resolve(style_key: str, *, mapbox_token: str = "", maptiler_key: str = "",
            bbox=None, want_terrain: bool = True, proxy_base: str = "",
            labels: Optional[dict] = None, ortho: Optional[dict] = None,
            dpr: float = 1.0) -> dict:
    """Aus Stil-Schlüssel + Schlüsseln + Track-Lage die konkrete Karte machen.
    `dpr` = Pixelmaßstab des Zeichners (Kacheldichte, s. tile_size_for).

    Liefert:
      key        — der tatsächlich verwendete Stil (nach Ausweichen)
      region     — bei Orthofotos: {"id": wahrscheinlichste, "name": alle im Stapel, "ids": [...]}
      requested  — der gewünschte
      engine     — "mapbox" | "maplibre"
      style      — Style-URL (str) oder Style-Objekt (dict)
      terrain    — raster-dem-Quelle (dict) oder None
      attribution — zusätzliche Nennung (Gelände), "" wenn keine
      region     — {"id","name"} bei staatlichen Orthofotos, sonst None
      notes      — Liste von Vermerken (Ausweichen, fehlender Schlüssel)
      badge / video_ok — Rechtelage des VERWENDETEN Stils

    Ausweichkette (Marc: sagen UND ausweichen, nie abbrechen):
      Mapbox ohne Token      → free_satellite
      MapTiler ohne Schlüssel → free_satellite
      free_satellite ohne Abdeckung → ofm_liberty (Karte mit Gelände)
    """
    notes: list[str] = []
    key = style_key if style_key in STYLE_BY_KEY else DEFAULT_STYLE
    if key != style_key:
        notes.append(f"unbekannter Stil '{style_key}' → {key}")
    mapbox_token = (mapbox_token or "").strip()
    maptiler_key = (maptiler_key or "").strip()
    st = STYLE_BY_KEY[key]
    if st["provider"] == "mapbox" and not (mapbox_token.startswith("pk.") and len(mapbox_token) > 20):
        notes.append("kein Mapbox-Token → Satellit (kostenlos)")
        key = "free_satellite"; st = STYLE_BY_KEY[key]
    if st["provider"] == "maptiler" and not maptiler_key:
        notes.append("kein MapTiler-Schlüssel → Satellit (kostenlos)")
        key = "free_satellite"; st = STYLE_BY_KEY[key]

    region = None
    stack: list[dict] = []
    gaps = []
    if st["kind"] == "gov":
        stack = region_stack(bbox)
        region = stack[0] if stack else None
        gaps = gaps_for_bbox(bbox)
        for g in gaps:
            notes.append(f"gap:{g['id']}")
        for m in keyed_regions_missing(bbox):   # 18.09.2026: Luftbild gäbe es, aber der Schlüssel fehlt
            notes.append(f"no_key:{m['id']}")
        if region is None and bbox_tuple(bbox):
            # 05.09.2026: kein Ausweichen mehr auf OpenFreeMap — der Stapel hat jetzt
            # weltweit Sentinel-2 (10 m) unter den Landesdiensten.
            notes.append("no_coverage")

    if st["kind"] == "gov":
        style = stack_style(stack, proxy_base=proxy_base, adjust=ortho, dpr=dpr, fade=ortho_fade(stack, bbox))
    elif st["kind"] == "raster":
        style = raster_style(st["tiles"], tile_size=st.get("tileSize", 256),
                             maxzoom=st.get("maxzoom", 19), attribution=st.get("attribution", ""), dpr=dpr)
    else:
        style = style_url(st, proxy_base).replace("{maptiler_key}", maptiler_key)
    if st["kind"] == "gov":                       # nur Orthofotos: OSM-Raster tragen ihre Beschriftung schon im Bild
        style = add_label_overlay(style, labels)

    engine = "mapbox" if st["provider"] == "mapbox" else "maplibre"
    terrain = terrain_source(st["terrain"], maptiler_key=maptiler_key, proxy_base=proxy_base) if want_terrain else None
    attribution = ""
    if terrain and TERRAIN[st["terrain"]].get("attribution"):
        attribution = TERRAIN[st["terrain"]]["attribution"]
    return {
        "key": key, "requested": style_key, "engine": engine, "style": style, "kind": st["kind"],
        "gaps": [{"id": g["id"], "name": g["name"], "reason": g["reason"]} for g in gaps],
        "terrain": terrain, "attribution": attribution,
        "region": ({"id": region["id"], "name": "/".join(r["name"] for r in stack),
                    "ids": [r["id"] for r in stack]} if region else None),
        "notes": notes, "badge": style_badge(key), "video_ok": video_ok(key),
        "provider": st["provider"],
        # 07.09.2026 — Rechtelage der tatsächlich beteiligten Quellen (Quellen-Register)
        "rights": _kq.stil_status(key, [r["id"] for r in stack]),
    }


_RASTER_UEBER_WEICHE = ("osm", "topo", "cyclosm", "humanitarian")   # synchron zu core/tileproxy.RASTER_DIENSTE


def catalog_for_ui(*, has_mapbox: bool, has_maptiler: bool, proxy_base: str = "") -> dict:
    """Alles, was die Oberfläche braucht, um Listen zu bauen und Stile selbst
    aufzulösen — OHNE Schlüsselwerte (die holt sie getrennt)."""
    return {
        "default": DEFAULT_STYLE,
        "group_order": list(GROUP_ORDER),
        "styles": [
            {"key": s["key"], "provider": s["provider"], "kind": s["kind"], "group": s["group"],
             "label": s["label"], "terrain": s["terrain"], "badge": style_badge(s["key"]),   # 07.09.2026: aus dem Quellen-Register
             "style_url": style_url(s, proxy_base) if s.get("style_url") else None,
             # 14.09.2026 — freie OSM-Rasterdienste über die lokale Weiche (User-Agent, Cache; sonst gesperrt)
             "tiles": ([proxy_base.rstrip("/") + "/tile/" + s["key"] + "/{z}/{x}/{y}"]
                       if (proxy_base and s.get("kind") == "raster" and s["key"] in _RASTER_UEBER_WEICHE) else s.get("tiles")),
             "tileSize": s.get("tileSize", 256),
             "maxzoom": s.get("maxzoom", 19), "attribution": s.get("attribution", ""),
             "available": ((s["provider"] != "mapbox" or has_mapbox)
                           and (s["provider"] != "maptiler" or has_maptiler))}
            for s in STYLES
        ],
        "terrain": {k: ({**t, "tiles": [proxy_base.rstrip("/") + "/tile/" + TERRAIN_AWS_PROXY_ID + "/{z}/{x}/{y}"],
                             "maxzoom": TERRAIN_PROXY_MAXZOOM}
                        if (k == "aws" and proxy_base) else t) for k, t in TERRAIN.items()},
        "regions": [
            {"id": r["id"], "name": r["name"], "country": r["country"], "bbox": list(r["bbox"]),
             "key": r.get("key"),   # 18.09.2026: Name der Schlüssel-Einstellung (JS: nur mit Wert stapeln)
             "maxzoom": r.get("maxzoom", 19), "tiles": region_tiles(r),
             "scheme": r.get("scheme", "xyz"), "attribution": r["attribution"],
             "tiles_transparent": region_tiles(r, transparent=True),
             "leaflet": region_leaflet(r), "leaflet_transparent": region_leaflet(r, transparent=True)}
            for r in ORTHO_REGIONS
        ],
        "keys": {"mapbox": bool(has_mapbox), "maptiler": bool(has_maptiler)},
        "region_keys": {r["key"]: bool(region_key_value(r)) for r in ORTHO_REGIONS if r.get("key")},   # 18.09.2026
        "base_layer": BASE_LAYER, "sentinel_layer": SENTINEL_LAYER, "ortho_minzoom": ORTHO_MINZOOM,
        "ortho_fade": [ORTHO_FADE_FROM, ORTHO_FADE_TO],
        "ortho_fade_frueh": list(ORTHO_FADE_FRUEH), "ortho_frueh_rand_km": ORTHO_FRUEH_RAND_KM,
        "label_overlay": label_overlay(),      # Beschriftung über Raster-Stilen (JS-Spiegel)
        "known_gaps": [{"id": g["id"], "name": g["name"], "bbox": list(g["bbox"]), "reason": g["reason"]} for g in KNOWN_GAPS],
        "ortho_adjust_default": ORTHO_ADJUST_DEFAULT,
        # 17.09.2026 — Relief + Dunst; JS-Spiegel in util.js/_stackStyle
        "ortho_relief_default": ORTHO_RELIEF_DEFAULT, "relief_max": RELIEF_MAX, "relief_minzoom": RELIEF_MINZOOM,
        "relief_paint": relief_paint(ORTHO_RELIEF_DEFAULT),
        "terms_links": TERMS_LINKS,
        # 07.09.2026 — Quellen-Register für Rechte-Tabelle und JS-Spiegel (rzStilStatus)
        "quellen": _kq.fuer_ui(),
        "quellen_pruefung": {"intervall_tage": _kq.PRUEF_INTERVALL_TAGE,
                             "naechste": (_kq.naechste_pruefung().isoformat() if _kq.naechste_pruefung() else None),
                             "faellig": _kq.faellige()},
        # Lokale Kachel-Weiche (core/tileproxy.py); leer = direkt zum Dienst
        "proxy_base": proxy_base or "",
    }
