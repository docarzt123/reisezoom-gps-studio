"""v0.9.415 — Tour-Map → interaktiver HTML-Export (WYSIWYG, gleiche Engine wie
Video/Standbild).

Ab v0.9.415 wird die interaktive Blog-Karte NICHT mehr in Leaflet nachgebaut,
sondern von `core.animator.build_interactive_html()` erzeugt — d.h. dieselbe
MapLibre-GL-Pipeline, Track-/Pin-/Schild-Zeichnung (`__rzDrawSign`) wie das
Video und das PNG-Standbild. Dadurch sind Schilder, Farben, Pins und Zoom im
Blog exakt wie in der Vorschau (echtes WYSIWYG). `__rzDrawSign` läuft im
Besucher-Browser (Safari/Chrome/Firefox), wo Canvas zuverlässig funktioniert —
im App-eigenen WKWebView war genau das die Fehlerquelle der alten Rasterung.

Dieses Modul liefert nur noch die „Rahmen"-Bausteine:
  * `OSM_TILE_STYLES` — tokenfreie OSM-Kachel-Stile (SYNCHRON zu ui/js/util.js
    RZ_OSM_TILE_STYLES); die Bridge übersetzt die Auswahl in die MapLibre-
    Kachelquelle (`cfg.osm_tiles_url/osm_max_zoom/osm_attribution`).
  * `wrap_with_consent()` — optionaler DSGVO-„Karte laden"-Gate, der die Karte
    (inkl. CDN + Kacheln) ERST auf Nutzer-Klick lädt (Karte steckt base64-kodiert
    in der Seite und wird in ein `<iframe srcdoc>` dekodiert).
  * `make_tourmap_embed_snippet()` — `<iframe srcdoc>`-Snippet für den
    WordPress-„Custom HTML"-Block (kein Upload nötig, isoliert vom Theme-CSS).
"""
from __future__ import annotations

import base64
import html as _html

from . import i18n as _i18n  # 29.09.2026 — Exportseite in der App-Sprache

import json as _json
import re as _re

# 30.11.2026 (Sicherheitsprüfung) — Sandbox für die <iframe srcdoc>-Snippets: ein srcdoc-iframe ohne sandbox läuft im
# Origin der einbettenden Homepage (Zugriff auf deren Cookies/DOM). Ohne allow-same-origin bekommt die Karte einen
# eigenen, leeren Origin; Kacheln, Links (_blank/_top per Klick) und Schilder gehen weiter. Auch vom Höhenprofil genutzt.
IFRAME_SANDBOX = "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"

# 30.11.2026 (Sicherheitsprüfung) — Daten für <script>-Blöcke der Exporte (Web-Karte, Höhenprofil). json.dumps allein
# reicht dort nicht: ein Track-, Wegpunkt- oder Labelname mit „</script>“ beendet den Skript-Block, alles danach läuft
# als HTML/JS auf der Homepage des Nutzers. Escapes für < > & und U+2028/2029 — JSON.parse/JS liest dieselben Werte.
_SCRIPT_ESC = {"<": "\\u003c", ">": "\\u003e", "&": "\\u0026", "\u2028": "\\u2028", "\u2029": "\\u2029"}


def json_fuer_script(obj, **kw) -> str:
    """json.dumps, sicher zum Einsetzen in einen <script>-Block (siehe oben)."""
    s = _json.dumps(obj, **kw)
    return _re.sub("[<>&\u2028\u2029]", lambda m: _SCRIPT_ESC[m.group(0)], s)


# 30.11.2026 — Farben aus Projekt/Oberfläche landen in style-Attributen und <style>: nur echte Farbangaben durchlassen
# (#rgb … #rrggbbaa, rgb()/rgba()/hsl()/hsla() mit Zahlen, Farbwörter wie „transparent“), sonst die Standardfarbe.
# SYNCHRON zu rzSichereFarbe in modules/web-karte/ui/module.js — bei Änderung beide pflegen.
_FARBE_RE = _re.compile(r"^(#[0-9a-fA-F]{3,8}|(rgb|rgba|hsl|hsla)\([0-9.,%\s/+\-]{1,60}\)|[a-zA-Z]{3,24})$")


def sichere_farbe(wert, standard: str) -> str:
    """`wert`, wenn er eine harmlose CSS-Farbe ist, sonst `standard`."""
    s = str(wert or "").strip()
    return s if _FARBE_RE.match(s) else standard

# Tokenfreie OSM-Kachel-Stile. `sub` = a/b/c-Subdomains ("" = keine),
# `max` = maxZoom des Providers. Katalog ist SYNCHRON zu ui/js/util.js
# (RZ_OSM_TILE_STYLES) — bei Änderung beide pflegen.
OSM_TILE_STYLES = {
    # 03.09.2026 — Platzhalter: die echte Quelle liefert tile_style() je nach
    # Track-Lage aus core/mapstyles.ORTHO_REGIONS.
    "free_satellite": {
        "label": "Satellit (kostenlos, Land wählt sich selbst)",
        "url": "", "sub": "", "max": 19, "attr": "",
    },
    "osm": {
        "label": "OpenStreetMap Standard",
        "url": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        "sub": "", "max": 19,
        "attr": '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
    "topo": {
        "label": "OpenTopoMap (Gelände)",
        "url": "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
        "sub": "abc", "max": 17,
        "attr": 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
    },
    "cyclosm": {
        "label": "CyclOSM (Rad/Outdoor)",
        "url": "https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png",
        "sub": "abc", "max": 20,
        "attr": '<a href="https://www.cyclosm.org">CyclOSM</a> | &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
    "humanitarian": {
        "label": "Humanitarian (hell)",
        "url": "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png",
        "sub": "abc", "max": 20,
        "attr": '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, Tiles: HOT',
    },
}

DEFAULT_CONSENT_TEXT = (
    "Zum Anzeigen der interaktiven Karte werden Kartenkacheln von OpenStreetMap "
    "geladen. Dabei wird deine IP-Adresse an den Kartenanbieter übertragen. "
    "Mit Klick auf „Karte laden“ stimmst du dem zu."
)


def tile_style(style_id: str, bbox=None) -> dict:
    """Kachelquelle für die Leaflet-Exporte. 03.09.2026: `free_satellite` =
    staatliches Orthofoto nach Track-Lage (`bbox` = lon_min, lat_min, lon_max,
    lat_max); ohne Abdeckung fällt es still auf OSM zurück (Vermerk im Log)."""
    if style_id == "free_satellite":
        from . import mapstyles as _ms
        stack = _ms.region_stack(bbox)
        if stack:
            return _ms.stack_leaflet(stack, bbox=bbox)
        import logging
        logging.getLogger("rzgps.tourmap").warning(
            "Satellit (kostenlos): keine Abdeckung für bbox=%s → OpenStreetMap", bbox)
    return OSM_TILE_STYLES.get(style_id, OSM_TILE_STYLES["osm"])


def wrap_with_consent(inner_html: str, consent_text: str, consent_button: str,
                      bg_data_uri: str = "", credit_html: str = "") -> str:
    """DSGVO-Gate um die interaktive Karte: die komplette Karten-Seite (inkl.
    CDN-Scripts + Kachel-Abrufe) wird ERST geladen, wenn der Nutzer „Karte laden"
    klickt. Die Karte steckt base64-kodiert in der Seite und wird beim Klick in ein
    `<iframe srcdoc>` dekodiert — kein Netzwerk-Zugriff vor der Einwilligung.

    `bg_data_uri` (optional): ein LOKAL eingebettetes Vorschaubild der Karte
    (data:-URI, z.B. serverseitig gerendertes JPEG). Es liegt geblurrt+abgedunkelt
    HINTER dem Zustimmungs-Text, damit das Gate nicht leer wirkt. Das Bild ist Teil
    der HTML (kein externer Abruf) → DSGVO-konform, es lädt nichts nach.
    """
    b64 = base64.b64encode(inner_html.encode("utf-8")).decode("ascii")
    txt = _html.escape(consent_text or _i18n.t_aktiv("tourmap.html.consent_default", DEFAULT_CONSENT_TEXT)).replace("\n", "<br>")
    btn = _html.escape(consent_button or _i18n.t_aktiv("tourmap.html.consent_button_default", "Karte laden"))
    has_bg = bool(bg_data_uri)
    if has_bg:
        bg_style = ("background-image:url('" + bg_data_uri + "');background-size:cover;"
                    "background-position:center;filter:blur(3px) brightness(.72);transform:scale(1.06)")
        inner_color = "color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.6)"
    else:
        bg_style = "background:#eef1f5"
        inner_color = "color:#2a2f3a"
    return (
        "<!DOCTYPE html>\n"
        '<html lang="' + _html.escape(_i18n.sprache_aktiv(), quote=True) + '"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        "<style>"
        "html,body{margin:0;height:100%}"
        ".rz-wrap{position:relative;width:100%;height:100vh;min-height:320px;overflow:hidden}"
        ".rz-consent{position:absolute;inset:0;overflow:hidden;display:flex;"
        "align-items:center;justify-content:center;"
        "font:15px/1.55 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}"
        ".rz-bg{position:absolute;inset:0;" + bg_style + "}"
        ".rz-consent-inner{position:relative;z-index:1;display:flex;flex-direction:column;"
        "align-items:center;justify-content:center;gap:16px;padding:24px;text-align:center;"
        + inner_color + "}"
        ".rz-consent-inner p{max-width:640px;margin:0}"
        ".rz-consent-inner button{padding:11px 22px;border:0;border-radius:9px;background:#ff6b35;"
        "color:#fff;font-size:15px;font-weight:600;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.35)}"
        ".rz-consent-inner button:hover{background:#ff5a1f}"
        ".rz-wrap iframe{border:0;width:100%;height:100%;display:block}"
        # v0.9.431 — der „erstellt mit"-Backlink liegt AUSSERHALB des base64-Gates,
        # also crawlbar für Suchmaschinen (SEO), auch vor „Karte laden".
        ".rz-credit{position:absolute;left:8px;bottom:8px;z-index:600;background:rgba(255,255,255,.88);"
        "color:#1c1814;font:600 11px/1 -apple-system,system-ui,'Segoe UI',Roboto,sans-serif;"
        "padding:5px 8px;border-radius:6px;text-decoration:none;box-shadow:0 1px 3px rgba(0,0,0,.3)}"
        ".rz-credit:hover{background:#fff}"
        "</style></head><body>"
        '<div class="rz-wrap" id="rz-wrap">'
        '<div class="rz-consent" id="rz-consent">'
        '<div class="rz-bg"></div>'
        '<div class="rz-consent-inner"><p>' + txt + "</p>"
        '<button type="button" id="rz-load">' + btn + "</button>"
        "</div></div>" + (credit_html or "") + "</div>"
        "<script>"
        'var __rzB64="' + b64 + '";'
        "function __rzUtf8(b){return decodeURIComponent(escape(b));}"
        'document.getElementById("rz-load").addEventListener("click",function(){'
        'var w=document.getElementById("rz-wrap");w.innerHTML="";'
        'var f=document.createElement("iframe");f.setAttribute("allowfullscreen","");'
        'f.setAttribute("sandbox",' + _json.dumps(IFRAME_SANDBOX) + ');'   # 30.11.2026 — auch als eigene Seite gehostet
        'f.srcdoc=__rzUtf8(atob(__rzB64));w.appendChild(f);'
        "});"
        "</script></body></html>"
    )


def make_tourmap_embed_snippet(standalone_html: str, width: int = 1120, height: int = 640) -> str:
    """Fertiges <iframe srcdoc>-Snippet für den WordPress-„Custom HTML"-Block.
    Isoliert vom Theme-CSS, kein Upload nötig — die komplette Karte steckt im srcdoc."""
    w, h = int(width or 1120), int(height or 640)
    esc = _html.escape(standalone_html, quote=True)
    titel = _html.escape(_i18n.t_aktiv("tourmap.export.iframe_titel", "Tour-Karte"), quote=True)
    return ('<iframe title="' + titel + '" loading="lazy" allowfullscreen sandbox="' + IFRAME_SANDBOX + '" '
            'style="width:100%;max-width:' + str(w) + 'px;aspect-ratio:' + str(w) + '/' + str(h)
            + ';border:0;display:block;margin:1rem auto;border-radius:10px" '
            'srcdoc="' + esc + '"></iframe>')
