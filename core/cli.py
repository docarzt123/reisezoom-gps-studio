"""Kommandozeile `gpsstudio` (13.10.2026) — GPS Studio aus Skripten und anderen Programmen aufrufen.

    gpsstudio tours [--search TEXT] [--limit N]
    gpsstudio templates
    gpsstudio render <gpx file | tour id | unique tour name> [--template NAME | --template-file X.rzstyle] [--camera STYLE]
                     [--format 9:16|16:9|1:1] [--length SECONDS] [--no-photos] [--out FILE] [--overwrite]
    gpsstudio map-image <gpx file | tour id | name> [--out FILE] [--overwrite]
    gpsstudio mcp [--out-dir FOLDER]      MCP server for AI assistants (stdio, core/mcp_server.py)
    gpsstudio camera-export --rzproj PROJECT.rzproj [--out FILE] [--preview 960x540] [--overwrite]
                                         camera move frame by frame as JSON (rz-kamera/1), no video
    gpsstudio overlay-export --rzproj PROJECT.rzproj [--out FILE.mov] [--without-track] [--with-labels] [--frames 600,1199]
                             [--without-highlights] [--without-gradient]
                             [--preview WxH]
                                         overlays as transparent ProRes 4444 (or single PNG frames), no map
                                         (--with-labels: keep the map's place/POI/road names as set in the project)
    gpsstudio highlights-export --rzproj PROJECT.rzproj [--out FOLDER] [--height 1080] [--preview WxH]
                                         highlight signs one by one (PNG, anchor, place, opacity per frame) for 3D tools;
                                         overlay-export --without-highlights leaves them out of the overlay
    gpsstudio project-render --rzproj PROJECT.rzproj [--out FILE.mp4] [--height 1080 | --size 1920x1080] [--preview WxH]
                             [--frames 0,600,1169 | --thumbs N [--thumb-width 320]]
                                         the project's video exactly like the app's video export (map, line, signs,
                                         photos, tours, labels, music), optionally in another size
    (global: --library FOLDER | --no-library)

Befehle, Schalter und das Ergebnis-JSON sind englisch (Marc: „wir wollen international sein“); die lesbaren
Fortschrittszeilen folgen der Sprache der App. Auf stdout steht genau eine JSON-Zeile ({"ok": …}), alles andere
(Fortschritt, Protokoll) geht nach stderr. Exit-Codes: 0 ok, 1 Fehler, 2 falscher Aufruf.

Arbeitsweise: dieselbe Bibliothek wie die App, aber NUR LESEND (`library.open_db_lesend`), keine
Sperre — darf neben der offenen App laufen. Projekte entstehen in einem Temp-Ordner. Ein Video entsteht genau wie in
der App: eine unsichtbare Seite öffnet den echten Schnell-Video-Dialog, wählt Vorlage/Format/Länge, „Im Animator
öffnen“, dann derselbe Render-Knopf mit festem Ziel (`__rzSchnellRender`). Eine vorhandene Datei wird nie
überschrieben (Zeitstempel davor), außer mit --overwrite.

03.11.2026 (Nutzer-Meldung, Aufruf per SSH auf Windows, Bibliothek auf dem NAS): Ist die Bibliothek nicht lesbar (Netzlaufwerk
ohne Anmeldung in dieser Sitzung) und wird eine GPX-Datei übergeben, rendert die Kommandozeile mit einer leeren Bibliothek im
Temp-Ordner weiter (Hinweis auf stderr und im JSON); --no-library erzwingt das. Vorlagen: die zehn Videovorlagen des
Assistenten (wanderlust … light-glass, classic), die alten des Schnell-Videos (landscape, memory, social), eigene ★ und
.rzstyle-Dateien (--template-file).
"""
from __future__ import annotations

import argparse
import asyncio
import datetime as _dt
import json
import os
import sys
import tempfile
import threading
import time
from pathlib import Path

#: englischer Name → interne Vorlage des Schnell-Videos (ui/js/schnellvideo.js VORLAGEN)
VORLAGEN = {"landscape": "weite", "memory": "tagebuch", "social": "puls"}
#: 03.11.2026 — englischer Name → Videovorlage des Assistenten (ui/js/schnellvideo.js VA_STILE, ui/js/videovorlagen.js LISTE);
#: der Name ist der englische Anzeigename (i18n vv.name.<id>), klein und mit Bindestrich
STILE = {"wanderlust": "fernweh", "plain": "klartext", "margin-note": "randnotiz", "on-the-road": "unterwegs",
         "field-book": "feldbuch", "forward": "vorwaerts", "signpost": "wegweiser", "cinema": "kino",
         "travel-poster": "reiseplakat", "light-glass": "lichtglas", "classic": "klassisch"}
#: 14.10.2026 — Flugstile der Kamerafahrt (englischer Name → interner, ui/js/schnellvideo.js FLUGSTILE)
KAMERAS = {"companion": "begleiter", "skimmer": "tiefflieger", "swallow": "schwalbe", "crane": "kranschwenk", "thermal": "thermik",
           "cruise": "reiseflughoehe", "dandelion": "pusteblume", "falcon": "falke", "orbit": "orbit", "carousel": "karussell",
           "albatross": "albatros", "chaser": "verfolger"}
FORMATE = ("16:9", "9:16", "1:1")
LAENGEN = {20: "kurz", 40: "normal", 60: "lang"}

# Was die unsichtbare Seite NICHT darf: Einstellungen, Archiv, Cloud, Dialoge … (wie die Szene). Projekte und der Render
# dürfen — sie landen im Temp-Ordner bzw. in der gewählten Ausgabedatei.
_ERLAUBT = ("session_", "projekt_", "animator_start_render", "animator_cancel", "schnellvideo_")

_BRIDGE_JS = r"""
(() => {
  window.__rzKeinPmBoot = true;
  window.__rzFortsetzenGeprueft = true;
  window.__rzRightsAck = true;
  window.__rzKommandozeile = true;
  const NATIVE = {
    pick_save_path: async () => null, pick_file: async () => null, pick_folder: async () => null,
    set_window_size: async () => ({ ok: true }), get_window_size: async () => ({ width: 1500, height: 950 }),
    quit: async () => {}, on_loaded: () => {}, open_url: async () => ({ ok: true }),
  };
  const api = new Proxy({}, {
    get(_t, name) {
      if (name in NATIVE) return NATIVE[name];
      if (typeof name !== "string") return undefined;
      return async (...args) => JSON.parse(await window.rzBridge(name, JSON.stringify(args)));
    },
  });
  window.pywebview = { api };
  // Rückfragen (Keyframes ersetzen …) wie „Ja“ beantworten — es gibt niemanden, der klickt; alles liegt im Temp-Ordner
  setInterval(() => { try { const b = document.getElementById("confirm-ok"); if (b && b.offsetParent) b.click(); } catch (_) {} }, 400);
  window.dispatchEvent(new Event("pywebviewready"));
})();
"""


# 14.10.2026 — Abbruch von außen (SIGTERM: MCP cancel_job, kill). Hing der Render selbst (Weltumrundung, Datumsgrenze), wartete
# der Fortschritts-Faden ewig und Python beim Beenden auf ihn — der Prozess lief nach dem Abbruch 1,5 h weiter.
_ABGEBROCHEN = threading.Event()
_API = None
_LAUF: dict = {}          # app, tmp, out (stdout), ausgegeben
_AUSGABE_LOCK = threading.Lock()


def _ausgabe_einmal(d: dict) -> None:
    """Die eine Ergebnis-Zeile auf stdout — höchstens einmal (Abbruch schreibt sie schon im Signal)."""
    with _AUSGABE_LOCK:
        if _LAUF.get("ausgegeben") or not _LAUF.get("out"):
            return
        _LAUF["ausgegeben"] = True
        _LAUF["out"].write(json.dumps(d, ensure_ascii=False) + "\n")
        _LAUF["out"].flush()


def _abbrechen(*_):
    if _ABGEBROCHEN.is_set():
        return
    _ABGEBROCHEN.set()
    _melden("✗ cancelled")
    _ausgabe_einmal({"ok": False, "error": "cancelled"})
    try:
        if _API is not None:
            _API.animator_cancel()   # laufenden Render der App-Logik stoppen
    except Exception:  # noqa: BLE001
        pass

    def wachhund():   # dauert das Aufräumen länger als 20 s (Brücken-Aufrufe im Hintergrund), Temp räumen, hart beenden
        time.sleep(20)
        try:
            if _LAUF.get("tmp") is not None:
                _aufraeumen(_LAUF["app"], _LAUF["tmp"])
        except Exception:  # noqa: BLE001
            pass
        os._exit(130)
    threading.Thread(target=wachhund, daemon=True).start()
    raise KeyboardInterrupt()


class CliFehler(Exception):
    def __init__(self, text: str, code: int = 1, **mehr):
        super().__init__(text)
        self.code = code
        self.mehr = mehr


def _t(app, key: str, fallback: str) -> str:
    try:
        return app._ui_t()(key, fallback)
    except Exception:  # noqa: BLE001
        return fallback


def _melden(text: str) -> None:
    sys.stderr.write(text.rstrip() + "\n")
    sys.stderr.flush()


# ── Aufbau ──────────────────────────────────────────────────────────────────────────────────────────────────────────

def _bibliothek_lesbar(app, bib: Path) -> tuple:
    """(ist Bibliothek, Fehlertext). 03.11.2026 — ein Netzlaufwerk ohne Anmeldung (SSH-Sitzung unter Windows) wirft beim
    Nachsehen OSError (WinError 1326 „Benutzername oder Kennwort falsch“) statt „gibt es nicht“ zu sagen."""
    import stat
    try:   # selbst nachsehen: is_file() sagt je nach Python-Version bei jedem Fehler still „nein“
        st = os.stat(app.cbib.kenndatei(bib))
    except (FileNotFoundError, NotADirectoryError):
        return False, ""
    except OSError as e:
        return False, str(e)
    return stat.S_ISREG(st.st_mode), ""


def _vorbereiten(app, library: str | None, ohne_bibliothek: bool = False, datei_reicht: bool = False):
    """Api im Kommandozeilen-Modus: Archiv nur lesend, Projekte in einem Temp-Ordner. Returns (api, temp_ordner, hinweis).

    03.11.2026 — `ohne_bibliothek` (--no-library) oder eine nicht lesbare Standard-Bibliothek bei einer übergebenen
    GPX-Datei (`datei_reicht`): leere Bibliothek im Temp-Ordner. Touren aus dem Archiv und Fotos aus dem Archiv gibt es dann
    nicht; die Datei selbst reicht für Video und Kartenbild. Eine ausdrücklich genannte --library bleibt Pflicht."""
    app.CLI_MODUS = True
    bib = Path(library).expanduser() if library else Path(app.BIB_ORT or app.BIB)
    hinweis = ""
    if ohne_bibliothek:
        ist, grund = False, ""
    else:
        ist, grund = _bibliothek_lesbar(app, bib)
    if not ist and not ohne_bibliothek:
        if grund:
            text = _t(app, "cli.bibliothek_nicht_erreichbar", "Bibliothek nicht erreichbar: {p} ({e}). Bei einem Netzlaufwerk fehlt "
                      "in dieser Sitzung die Anmeldung (z. B. bei SSH) — vorher anmelden (Windows: net use …), --library auf eine "
                      "lokale Bibliothek oder --no-library mit einer GPX-Datei.").replace("{p}", str(bib)).replace("{e}", grund)
        else:
            text = _t(app, "cli.keine_bibliothek", "Keine GPS-Studio-Bibliothek gefunden: {p}").replace("{p}", str(bib))
        if library or not datei_reicht:
            raise CliFehler(text)
        hinweis = text
        _melden("⚠ " + text)
        _melden(_t(app, "cli.ohne_bibliothek", "Weiter ohne Bibliothek — die GPX-Datei reicht, Fotos aus dem Archiv fehlen."))
    tmp = Path(tempfile.mkdtemp(prefix="gpsstudio-cli-")).resolve()
    try:
        app._ds.temp_ordner_merken(tmp)
    except Exception:  # noqa: BLE001
        pass
    if not ist:
        bib = tmp / "bibliothek"
        r = app.cbib.anlegen(bib)
        if not r.get("ok"):
            raise CliFehler(str(r.get("error") or r.get("cloud") or "library"))
        app.clib.open_db(app.cbib.db_pfad(bib)).close()   # leere Datenbank mit allen Tabellen
    db = app.cbib.db_pfad(bib)
    app.BIB = app.BIB_ORT = bib
    app.LIBRARY_DB = db
    app.BIB_BEREIT = True
    app.DATEN_ORT = tmp
    # 31.10.2026 (Nutzer-Meldung, Windows + NAS): Diese Pfade stehen seit dem Start auf der eingestellten Bibliothek. Die
    # Tour-Kopie und das Projekt-Vorschaubild landeten dort — der Dateischutz verweigerte das (die Bibliothek ist hier nicht
    # angemeldet), die Zwischendateien blieben aber liegen. Geschrieben wird nur in den Temp-Ordner; gelesen (Vorschau-,
    # Karten-, Titelbilder) aus der gewählten Bibliothek, auch mit --library.
    app.SESSIONS_GPX_DIR = app.cbib.touren_ordner(tmp)
    app.PROJEKT_VORSCHAU = tmp / "bilder" / "projekte"
    app.LIBRARY_THUMBS = bib / "bilder" / "vorschau"
    app.LIBRARY_MAP_THUMBS = bib / "bilder" / "karten"
    app.LIBRARY_COVERS = bib / "bilder" / "titel"
    api = app.Api()
    api._lib_conn = app.clib.open_db_lesend(db)
    return api, tmp, hinweis


def _aufraeumen(app, tmp: Path) -> None:
    try:
        app._ds.ordner_loeschen(tmp, "kommandozeile", art=app._ds.ART_TEMP)
    except Exception as e:  # noqa: BLE001
        _melden(f"(temp folder not removed: {e})")


# ── Touren und Vorlagen ─────────────────────────────────────────────────────────────────────────────────────────────

def _tour_json(it: dict) -> dict:
    return {"id": it.get("geo_hash"), "name": it.get("display_name") or it.get("name") or Path(str(it.get("path"))).stem,
            "date": it.get("started_at"), "day": it.get("tag_lokal") or "",   # 19.10.2026 — Tourtag in Ortszeit
            "distance_km": round(float(it.get("distance_m") or 0) / 1000.0, 1),
            "activity": it.get("activity") or "", "file": it.get("path")}


def _tours(app, api, suche: str, limit: int) -> dict:
    res = app.clib.query(api._lib(), search=suche or "", limit=max(1, min(1000, int(limit or 50))))
    return {"ok": True, "total": res.get("total", 0), "tours": [_tour_json(it) for it in res.get("items", [])]}


def _eigene_vorlagen(api) -> list:
    try:
        s = api.settings_get() or {}
        return [x for x in (s.get("videostil_vorlagen") or []) if isinstance(x, dict) and x.get("name")]
    except Exception:  # noqa: BLE001
        return []


def _eigene_videovorlagen(api) -> list:
    """03.11.2026 — eigene ★ des Video-Assistenten (auch per .rzstyle eingelesene)."""
    try:
        return [x for x in ((api.videovorlagen_eigen() or {}).get("liste") or [])
                if isinstance(x, dict) and x.get("id") and x.get("name") and isinstance((x.get("daten") or {}).get("container"), list)]
    except Exception:  # noqa: BLE001
        return []


def _namen(sid: str) -> dict:
    """Name einer Videovorlage in de/en/es (i18n vv.name.<id>; „klassisch“ heißt im Assistenten va.stil_klassisch)."""
    from core import i18n as ci18n
    key, ersatz = ("va.stil_klassisch", "Klassisch") if sid == "klassisch" else ("vv.name." + sid, sid)
    try:
        return {c: ci18n.uebersetzer(c)(key, ersatz) for c in ("de", "en", "es")}
    except Exception:  # noqa: BLE001
        return {}


def _templates(api) -> dict:
    """Alle Vorlagen für --template: die Videovorlagen des Assistenten, die alten des Schnell-Videos und die eigenen ★.
    `name` ist das, was --template nimmt (die Namen in `names` und die `id` gehen auch)."""
    raus = [{"name": n, "kind": "builtin", "id": sid, "names": _namen(sid)} for n, sid in STILE.items()]
    raus += [{"name": n, "kind": "builtin", "id": vid, "legacy": True} for n, vid in VORLAGEN.items()]
    raus += [{"name": x["name"], "kind": "own", "id": x["id"], "format": (x.get("daten") or {}).get("format") or None}
             for x in _eigene_videovorlagen(api)]
    raus += [{"name": x["name"], "kind": "own", "id": x.get("id"), "legacy": True} for x in _eigene_vorlagen(api)]
    return {"ok": True, "templates": raus, "cameras": list(KAMERAS)}


def _norm_name(s: str) -> str:
    return "-".join(str(s or "").strip().lower().replace("_", " ").split())


def vorlage_finden(api, name: str) -> dict | None:
    """--template → {"art": "stil"|"schnell"|"eigen"|"eigen_alt", …} oder None. Reihenfolge: englischer Name, interne id,
    Name in de/en/es, eigene ★ des Assistenten, eigene ★ des alten Schnell-Videos."""
    n = _norm_name(name)
    if n in STILE:
        return {"art": "stil", "id": STILE[n]}
    if n in VORLAGEN:
        return {"art": "schnell", "id": VORLAGEN[n]}
    for sid in STILE.values():
        if n == sid or n in {_norm_name(x) for x in _namen(sid).values()}:
            return {"art": "stil", "id": sid}
    for x in _eigene_videovorlagen(api):
        if n in (_norm_name(x["name"]), _norm_name(x["id"])):
            return {"art": "eigen", "id": x["id"], "format": (x.get("daten") or {}).get("format")}
    for x in _eigene_vorlagen(api):
        if n == _norm_name(x["name"]):
            return {"art": "eigen_alt", "id": x["id"]}
    return None


def _vorlage_aus_datei(app, pfad: str, fmt: str | None) -> dict:
    """--template-file X.rzstyle → wie eine eigene ★ (nur für diesen Aufruf, nicht gespeichert)."""
    from core import rzstyle as crzstyle
    p = Path(pfad).expanduser()
    try:
        d = crzstyle.lesen(p.read_bytes())
        name, daten = crzstyle.als_eigene_vorlage(d, getattr(app, "_ui_sprache", lambda: "en")(), fmt or "")
    except (OSError, UnicodeDecodeError, crzstyle.RzStyleFehler) as e:
        raise CliFehler(f"--template-file {p}: {e}", code=2) from None
    except (ValueError, TypeError, AttributeError, KeyError, RecursionError):   # 09.11.2026 — kaputte Struktur
        raise CliFehler(f"--template-file {p}: damaged file", code=2) from None
    return {"art": "eigen", "id": "datei", "format": daten.get("format"), "eintrag": {"id": "datei", "name": name, "daten": daten}}


def _tour_aufloesen(app, api, ref: str) -> str:
    """GPX-Datei (irgendwo), Tour-Kennung (geo_hash) oder eindeutiger Name → Pfad der Track-Datei."""
    p = Path(ref).expanduser()
    if p.is_file():
        return str(p.resolve())
    conn = api._lib()
    r = conn.execute("SELECT path FROM tracks WHERE geo_hash = ? ORDER BY haupt DESC LIMIT 1", (ref,)).fetchone()
    if r:
        return r[0]
    n = app.clib._norm(ref)
    zeilen = conn.execute("SELECT path, display_name, name, geo_hash FROM tracks WHERE haupt = 1 "
                          "AND (rz_norm(COALESCE(display_name, '')) = ? OR rz_norm(COALESCE(name, '')) = ?)", (n, n)).fetchall()
    if len(zeilen) == 1:
        return zeilen[0][0]
    if not zeilen:
        res = app.clib.query(conn, search=ref, limit=10)
        if res.get("total") == 1:
            return res["items"][0]["path"]
        kand = [_tour_json(x) for x in res.get("items", [])]
    else:
        kand = [{"id": z[3], "name": z[1] or z[2], "file": z[0]} for z in zeilen]
    if not kand:
        raise CliFehler(_t(app, "cli.tour_fehlt", "Keine Tour gefunden: {t}").replace("{t}", ref))
    raise CliFehler(_t(app, "cli.tour_mehrdeutig", "Mehrere Touren passen zu „{t}“ — bitte die Kennung (id) nehmen.").replace("{t}", ref),
                    candidates=kand)


def _ziel(app, api, out: str | None, stamm: str, endung: str, ueberschreiben: bool) -> Path:
    """Ausgabedatei: ohne --out in den Render-Ordner der App; nie überschreiben (Zeitstempel davor), außer --overwrite."""
    sauber = "".join(c if (c.isalnum() or c in " -_.,()") else "_" for c in (stamm or "GPS Studio")).strip() or "GPS Studio"
    if out:
        p = Path(out).expanduser()
        if p.is_dir():
            p = p / f"{sauber}{endung}"
        elif not p.suffix:
            p = p.with_suffix(endung)
    else:
        ordner = Path(app.APP_SUPPORT) / "_renders"
        ordner.mkdir(parents=True, exist_ok=True)
        p = ordner / f"{sauber}{endung}"
    p = p.resolve()
    p.parent.mkdir(parents=True, exist_ok=True)
    if p.exists() and not ueberschreiben:
        p = p.with_name(_dt.datetime.now().strftime("%Y%m%d-%H%M-") + p.name)
        while p.exists():
            p = p.with_name(_dt.datetime.now().strftime("%Y%m%d-%H%M%S-") + p.name.split("-", 2)[-1])
    try:
        app._ds.nutzer_ziel(str(p))
    except Exception:  # noqa: BLE001
        pass
    return p


# ── die unsichtbare Seite ───────────────────────────────────────────────────────────────────────────────────────────

def _bruecke(app, api):
    from core import szene

    def sync(name: str, args_json: str) -> str:
        try:
            args = json.loads(args_json or "[]")
        except Exception:  # noqa: BLE001
            args = []
        if not name.startswith(_ERLAUBT) and (szene._SCHREIBEND.match(name) or name.startswith("videostil_vorlage_")):
            return json.dumps({"ok": True, "kommandozeile": "read-only"})
        if name == "schnellvideo_anlegen" and len(args) >= 4:
            args[3] = None   # „zuletzt benutzt“ der App nicht überschreiben
        fn = getattr(api, name, None)
        if fn is None or name.startswith("_"):
            return json.dumps({"ok": False, "error": f"no bridge {name}"})
        try:
            res = fn(*args)
        except Exception as e:  # noqa: BLE001
            return json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"})
        try:
            return json.dumps(res, default=str)
        except Exception:  # noqa: BLE001
            return json.dumps({"ok": True})

    async def bruecke(name: str, args_json: str) -> str:
        # wie pywebview: jeder Aufruf in einem eigenen Faden (ein langsamer Netzaufruf hält die Seite nicht an)
        return await asyncio.get_running_loop().run_in_executor(None, sync, name, args_json)
    return bruecke


async def _warte(page, js: str, sek: float, was: str) -> object:
    ende = time.time() + sek
    while time.time() < ende:
        try:
            r = await page.evaluate(js)
            if r:
                return r
        except Exception:  # noqa: BLE001
            pass
        await page.wait_for_timeout(250)
    raise CliFehler(f"timeout: {was}")


async def _seite(p, app, api):
    from core import szene
    browser = await p.chromium.launch(headless=True, args=[
        "--use-angle=default", "--enable-webgl", "--ignore-gpu-blocklist", "--disable-gpu-sandbox",
        "--disable-background-networking", "--no-first-run", "--no-default-browser-check", "--allow-file-access-from-files"])
    page = await browser.new_page(viewport={"width": 1500, "height": 950})
    await page.expose_function("rzBridge", _bruecke(app, api))
    await page.add_init_script(_BRIDGE_JS)
    await page.goto(f"file://{szene.UI_INDEX.resolve()}", wait_until="domcontentloaded")
    await _warte(page, "() => !!(window.RZGPS_MODULES && window.switchMod && window.loadGlobalGpx && window.rzSchnellVideo)", 60, "app start")
    await page.wait_for_timeout(1200)
    return browser, page


def _fortschritt_verfolgen(app, api, t0: float) -> dict:
    """Render-Stand der App abfragen, bis er fertig ist; Fortschritt als Zeilen nach stderr."""
    letzt = ""
    while True:
        st = api.animator_status() or {}
        txt = f"{int(round(float(st.get('progress') or 0) * 100)):3d} %  {st.get('status') or ''}".rstrip()
        if txt != letzt:
            _melden(txt)
            letzt = txt
        if not st.get("running"):
            return st
        if _ABGEBROCHEN.is_set():
            api.animator_cancel()
            raise CliFehler("cancelled")
        if time.time() - t0 > 4 * 3600:
            api.animator_cancel()
            raise CliFehler("timeout: render")
        time.sleep(1.0)


async def _render(app, api, gpx: str, a) -> dict:
    from playwright.async_api import async_playwright
    t0 = time.time()
    V = _vorlage_aus_datei(app, a.template_file, a.format) if getattr(a, "template_file", None) else vorlage_finden(api, a.template)
    if not V:
        raise CliFehler(_t(app, "cli.vorlage_fehlt", "Vorlage nicht gefunden: {v} — `gpsstudio templates` zeigt alle.").replace("{v}", a.template),
                        code=2)
    if V["art"] == "eigen" and not a.format and V.get("format") in FORMATE:
        a.format = V["format"]   # eigene Vorlage: in dem Format, in dem sie gebaut wurde
    async with async_playwright() as p:
        browser, page = await _seite(p, app, api)
        try:
            _melden(_t(app, "cli.schritt_projekt", "Projekt wird angelegt …"))
            opts = {"fotoKreisen": True} if getattr(a, "circle_photos", False) else {}
            if V["art"] == "stil":
                opts["videovorlage"] = V["id"]
            elif V["art"] == "eigen":
                opts["videovorlage"] = "eigen:" + V["id"]
                if V.get("eintrag"):
                    opts["videovorlageEigen"] = V["eintrag"]
            await page.evaluate(f"() => {{ window.__rzSchnellFertig = null; window.rzSchnellVideo({json.dumps(gpx)}, {json.dumps(opts)}); }}")
            await _warte(page, "() => !!document.getElementById('sv-animator')", 120, "quick video dialog")
            if V["art"] == "eigen_alt":
                await page.evaluate(f"() => document.querySelector('[data-sv-eigen=\"{V['id']}\"]')?.click()")
            elif V["art"] == "schnell":
                await page.evaluate(f"() => document.querySelector('[data-sv-vorlage=\"{V['id']}\"]')?.click()")
            await page.wait_for_timeout(400)
            if a.format:
                await page.evaluate(f"() => document.querySelector('[data-sv-gruppe=\"format\"] [data-sv-wert=\"{a.format}\"]')?.click()")
            if getattr(a, "camera", None):
                k = KAMERAS[a.camera]
                gesetzt = await page.evaluate(f"""() => {{ const b = document.querySelector('[data-sv-gruppe="flug"] [data-sv-wert="{k}"]');
                    if (b) b.click(); return !!(b && b.classList.contains('is-on')); }}""")
                if not gesetzt:
                    raise CliFehler(f"--camera {a.camera}: could not be set in the dialog")
            if a.length:
                s = int(round(float(a.length)))
                if s in LAENGEN:
                    await page.evaluate(f"() => document.querySelector('[data-sv-gruppe=\"laenge\"] [data-sv-wert=\"{LAENGEN[s]}\"]')?.click()")
                    gesetzt = s
                else:
                    gesetzt = await page.evaluate(f"() => typeof window.__rzSchnellLaenge === 'function' ? window.__rzSchnellLaenge({s}) : null")
                if gesetzt != s:
                    raise CliFehler(f"--length {s}: could not be set in the dialog (got {gesetzt})")
            # 13.10.2026 — Fotos ausdrücklich an oder aus: der Dialog übernimmt sonst die zuletzt in der App gewählte
            # Einstellung („Fotos aus“ vom letzten Mal → Video ohne Fotos, obwohl --no-photos nicht gesetzt war)
            await page.evaluate("""(an) => { const c = document.getElementById('sv-fotos-an');
                if (c && c.checked !== an) { c.checked = an; c.dispatchEvent(new Event('change', { bubbles: true })); } }""",
                                not a.no_photos)
            await page.wait_for_timeout(600)
            # 13.10.2026 — Fotos und Clips sucht der Dialog im Hintergrund; vorher losgeschickt, entstand das Video ohne
            # Fotos. Warten, bis die Suche durch ist (Zustand des Dialogs, window.__rzSchnellGeladen).
            if not a.no_photos:
                await _warte(page, "() => typeof window.__rzSchnellGeladen === 'function' && window.__rzSchnellGeladen()", 180,
                             "photos and clips found")
                await page.wait_for_timeout(300)
                # nach dem Laden noch einmal: ohne gefundene Fotos schaltet der Dialog den Haken selbst aus — das bleibt so
                await page.evaluate("""() => { const c = document.getElementById('sv-fotos-an');
                    if (c && !c.checked && document.querySelector('#sv-fotos [data-sv-foto]')) { c.checked = true;
                    c.dispatchEvent(new Event('change', { bubbles: true })); } }""")
            await page.evaluate("() => document.getElementById('sv-animator').click()")
            fertig = await _warte(page, "() => window.__rzSchnellFertig", 240, "project ready")
            name = (fertig or {}).get("name") or Path(gpx).stem
            ziel = _ziel(app, api, a.out, name, ".mp4", a.overwrite)
            _melden(_t(app, "cli.schritt_render", "Video wird gerendert: {p}").replace("{p}", str(ziel)))
            await page.wait_for_timeout(1500)
            await page.evaluate(f"() => window.__rzSchnellRender({{ ziel: {json.dumps(str(ziel))}, name: {json.dumps(name)}, amZiel: true }})")
            # der Render läuft in der App-Logik (eigener Faden mit eigener Szene) — erst starten lassen, dann verfolgen
            await _warte(page, "async () => { const s = await window.pywebview.api.animator_status(); return s && (s.running || s.output || s.error) ? s : null; }",
                         120, "render start")
            st = await asyncio.get_running_loop().run_in_executor(None, _fortschritt_verfolgen, app, api, t0)
        finally:
            await browser.close()
    if st.get("error") or not ziel.exists():
        _melden(str(st.get("error") or ""))   # ganze Meldung (mit Traceback) ins Protokoll, ins JSON nur die erste Zeile
        raise CliFehler(str(st.get("error") or "").strip().splitlines()[0] if st.get("error") else _t(app, "cli.render_fehlt", "Render ohne Datei beendet"))
    return {"ok": True, "file": str(ziel), "template": a.template_file if getattr(a, "template_file", None) else a.template,
            "camera": getattr(a, "camera", None) or "companion", "duration_s": round(time.time() - t0, 1)}


async def _kartenbild(app, api, gpx: str, a) -> dict:
    from playwright.async_api import async_playwright
    t0 = time.time()
    async with async_playwright() as p:
        browser, page = await _seite(p, app, api)
        try:
            _melden(_t(app, "cli.schritt_karte", "Tour wird geladen …"))
            await page.evaluate(f"() => window.loadGlobalGpx({json.dumps(gpx)}, {{ stumm: true }})")
            await page.evaluate("() => window.switchMod('tourmap')")
            await _warte(page, "() => { try { const b = window.__rzAnimBereit && window.__rzAnimBereit(); return b && b.map && b.style && b.coords >= 2 && !b.pending; } catch (_) { return false; } }",
                         180, "map ready")
            await page.wait_for_timeout(2500)
            ziel = _ziel(app, api, a.out, Path(gpx).stem, ".png", a.overwrite)
            _melden(_t(app, "cli.schritt_bild", "Kartenbild wird gerendert: {p}").replace("{p}", str(ziel)))
            await page.evaluate(f"() => window.__rzSchnellRender({{ ziel: {json.dumps(str(ziel))}, name: 'map', amZiel: true }})")
            await _warte(page, "async () => { const s = await window.pywebview.api.animator_status(); return s && (s.running || s.output || s.error) ? s : null; }",
                         120, "render start")
            st = await asyncio.get_running_loop().run_in_executor(None, _fortschritt_verfolgen, app, api, t0)
        finally:
            await browser.close()
    if st.get("error") or not ziel.exists():
        _melden(str(st.get("error") or ""))   # ganze Meldung (mit Traceback) ins Protokoll, ins JSON nur die erste Zeile
        raise CliFehler(str(st.get("error") or "").strip().splitlines()[0] if st.get("error") else _t(app, "cli.render_fehlt", "Render ohne Datei beendet"))
    return {"ok": True, "file": str(ziel), "duration_s": round(time.time() - t0, 1)}


# ── Kamerafahrt (rz-kamera/1) aus einem exportierten Projekt ──────────────────────────────────────────────────────────
# 26.10.2026 (für 3D-Werkzeuge, die das INSTALLIERTE GPS Studio aufrufen — beim Nutzer gibt
# es kein scripts/kamera_export.py). Das Paket wird nicht in die Bibliothek des Nutzers eingespielt: der Befehl startet sich
# selbst noch einmal mit einem leeren Temp-App-Ordner (RZ_APP_ORDNER muss vor dem Laden von app.py stehen) und Schreibsperre
# auf diesen Ordner und das Ziel; das Kind spielt ein, exportiert und gibt die Ergebnis-Zeile zurück.

_KAMERA_KIND = "RZ_CLI_KAMERA_KIND"


def _paket_projekt(app, api, paket: Path):
    """Paket in den GERADE gültigen App-Ordner einspielen (der Aufrufer sorgt dafür, dass das ein leerer Temp-Ordner ist)
    und das im Paket aktive Projekt finden → (projekt_id, projekt) oder ein Fehler-dict."""
    import zipfile
    r = api.projekt_importieren(str(paket))
    if not r.get("ok"):
        return {"ok": False, "error": "import: " + str(r.get("error"))}
    from core import projekte as P
    projekte = P.laden(app.DATEN_ORT).get("projects") or {}
    # das im Paket aktive Projekt (beim Einspielen kann die ID wechseln — darum über den Namen), sonst das zuletzt geänderte
    aktiv_name = None
    try:
        pj = json.loads(zipfile.ZipFile(paket).read("projekte.json").decode("utf-8"))
        aktiv_name = ((pj.get("projects") or {}).get(pj.get("active_project_id") or "") or {}).get("name")
    except Exception:  # noqa: BLE001
        pass
    kand = sorted(projekte.items(), key=lambda kv: str(kv[1].get("modified_at") or ""), reverse=True)
    kand = [kv for kv in kand if (kv[1].get("animator") or {})] or kand
    if aktiv_name:
        kand = [kv for kv in kand if str(kv[1].get("name") or "").startswith(aktiv_name)] or kand
    if not kand:
        return {"ok": False, "error": "no project in the package"}
    _tourpfade_neben_paket(app, P, projekte, kand[0][0], paket)
    return kand[0]


def _tourpfade_neben_paket(app, P, projekte: dict, pid: str, paket: Path) -> None:
    """27.10.2026 — weitere Touren mit relativem `gpx_path` gelten neben der .rzproj, nicht im Startordner der
    Kommandozeile: sonst sahen Kamera- und Overlay-Export je nach Aufrufort verschiedene Touren (und damit eine andere
    Kamera). Was dort auch nicht liegt, wird gemeldet."""
    an = (projekte.get(pid) or {}).get("animator") or {}
    neu = {}
    for t in an.get("extra_tours") or []:
        roh = str((t or {}).get("gpx_path") or "")
        if not roh or Path(roh).is_absolute() or roh in neu:
            continue
        neben = (paket.parent / roh).resolve()
        if neben.is_file():
            neu[roh] = str(neben)
        else:
            _melden(f"warning: tour file not found next to the package: {roh}")

    def tauschen(x):   # derselbe Pfad steht auch in Gruppen (gruppen[].mitglieder[].gpx_path), Reihenfolgen usw.
        if isinstance(x, dict):
            return {k: tauschen(v) for k, v in x.items()}
        if isinstance(x, list):
            return [tauschen(v) for v in x]
        return neu.get(x, x) if isinstance(x, str) else x
    geaendert = bool(neu)
    if geaendert:
        projekte[pid]["animator"] = tauschen(an)
    if geaendert:
        daten = P.laden(app.DATEN_ORT)
        (daten.get("projects") or {})[pid] = projekte[pid]
        P.speichern(app.DATEN_ORT, daten)


def kamera_aus_paket(app, api, paket: Path, ziel: Path, w: int = 0, h: int = 0) -> dict:
    """Paket einspielen (s. _paket_projekt), Kamerafahrt des aktiven Projekts nach `ziel`. Auch für scripts/kamera_export.py."""
    pp = _paket_projekt(app, api, paket)
    if isinstance(pp, dict):
        return pp
    pid, projekt = pp
    r = api.kamera_export(pid, str(ziel), int(w or 0), int(h or 0))
    if not r.get("ok"):
        return {"ok": False, "error": str(r.get("error"))}
    # „datei“: so lasen 3D-Werkzeuge bisher die Ausgabe von scripts/kamera_export.py
    return {"ok": True, "file": str(ziel), "datei": str(ziel), "frames": r.get("bilder"), "project": {"id": pid, "name": projekt.get("name")}}


def _highlights_entfernen(app, pid: str) -> int:
    """29.10.2026 (`overlay-export --without-highlights`) — die Höhepunkt-Schilder aus dem Projekt im Temp-App-Ordner
    nehmen (das Paket selbst bleibt unberührt). Der Render rechnet sie nicht neu (module.js _hlSchilderAbgleichen: im
    Render-Fenster wird nie geschrieben). → Zahl der entfernten Schilder."""
    from core import projekte as P
    from core import szene
    daten = P.laden(app.DATEN_ORT)
    pr = (daten.get("projects") or {}).get(pid) or {}
    alt = list(pr.get("signs") or [])
    pr["signs"] = [x for x in alt if not szene.ist_highlight(x)]
    if len(pr["signs"]) != len(alt):
        P.speichern(app.DATEN_ORT, daten)
    return len(alt) - len(pr["signs"])


def overlay_aus_paket(app, api, paket: Path, ziel: Path, w: int = 0, h: int = 0, ohne_spur: bool = False,
                      bilder: list | None = None, mit_beschriftung: bool = False, ohne_highlights: bool = False,
                      ohne_verlauf: bool = False) -> dict:
    """26.10.2026 (für 3D-Werkzeuge) — Einblendungen des aktiven Projekts transparent rendern: ProRes 4444 mit Alpha in
    Größe, Bildrate und Bildzahl des Videos (Bild k = Bild k des Kamera-Exports), auf Wunsch ohne Spur und Laufpunkt; mit
    `bilder` nur diese Bilder als PNG `<ziel ohne Endung>_<nr>.png`. Dieselbe Szene wie der Video-Render.
    27.10.2026 — `mit_beschriftung`: die Beschriftung der Karte (Orte, POIs, Straßen, Verkehr — so, wie die Schalter im
    Projekt stehen) bleibt stehen; Flächen, Linien, Luftbild und Schummerung der Karte fallen weiter weg."""
    pp = _paket_projekt(app, api, paket)
    if isinstance(pp, dict):
        return pp
    pid, projekt = pp
    an = projekt.get("animator") or {}
    from core import animator as A
    from core import szene
    if ohne_highlights:
        _melden(f"highlights left out: {_highlights_entfernen(app, pid)}")
    cfg = A.AnimatorConfig(gpx_path="", output_path=str(ziel), mapbox_token=app._active_mapbox_token() or "",
                           width=int(an.get("width") or 1920), height=int(an.get("height") or 1080), fps=int(an.get("fps") or 30),
                           duration_s=float(an.get("duration_s") or 12), intro_s=float(an.get("intro_s") or 0),
                           hold_s=float(an.get("hold_s") or 0))
    cfg.transparent_background = True
    cfg.codec = "prores4444"
    params = {"szene_projekt_id": pid, "szene_vorschau_w": int(w or 0), "szene_vorschau_h": int(h or 0),
              "overlay_ohne_track": bool(ohne_spur), "overlay_mit_beschriftung": bool(mit_beschriftung),
              "overlay_ohne_verlauf": bool(ohne_verlauf)}
    if bilder:
        params["nur_bilder"] = list(bilder)
    letzt = [-1]

    def fortschritt(p, m):
        if int(p * 20) != letzt[0]:
            letzt[0] = int(p * 20)
            _melden(f"{int(p * 100):3d} % · {m}")
    asyncio.run(szene.render_szene(cfg, api=api, projekt_id=pid, params=params, on_progress=fortschritt,
                                   on_preview=lambda x: None, is_cancelled=lambda: _ABGEBROCHEN.is_set()))
    info = {"project": {"id": pid, "name": projekt.get("name")}, "width": cfg.width, "height": cfg.height, "fps": cfg.fps,
            "labels": bool(mit_beschriftung), "highlights": not ohne_highlights, "gradient": not ohne_verlauf}
    if bilder:
        dateien = list(szene.NUR_PNG)
        return dict({"ok": bool(dateien), "files": dateien, "dateien": dateien}, **info,
                    **({} if dateien else {"error": "no frames written (numbers outside the video?)"}))
    if not ziel.is_file():
        return {"ok": False, "error": "render ended without file"}
    return dict({"ok": True, "file": str(ziel), "datei": str(ziel), "frames": _bildzahl(ziel)}, **info)


def highlights_aus_paket(app, api, paket: Path, ordner: Path, w: int = 0, h: int = 0, hoehe: int = 0) -> dict:
    """29.10.2026 (für 3D-Werkzeuge) — die Höhepunkt-Schilder des Projekts einzeln: je Schild PNG in Videogröße,
    Ankerpunkt, Ort, Höhe und Bild für Bild Deckkraft/Aufpoppen (core/szene.highlights_export). Zusammen mit
    `overlay-export --without-highlights` setzt das 3D-Programm die Schilder selbst auf sein Gelände."""
    pp = _paket_projekt(app, api, paket)
    if isinstance(pp, dict):
        return pp
    pid, projekt = pp
    an = projekt.get("animator") or {}
    from core import animator as A
    from core import szene
    cfg = A.AnimatorConfig(gpx_path="", output_path=str(ordner / "_"), mapbox_token=app._active_mapbox_token() or "",
                           width=int(an.get("width") or 1920), height=int(an.get("height") or 1080), fps=int(an.get("fps") or 30),
                           duration_s=float(an.get("duration_s") or 12), intro_s=float(an.get("intro_s") or 0),
                           hold_s=float(an.get("hold_s") or 0))
    params = {"szene_projekt_id": pid, "szene_vorschau_w": int(w or 0), "szene_vorschau_h": int(h or 0)}
    letzt = [-1]

    def fortschritt(p, m):
        if int(p * 20) != letzt[0]:
            letzt[0] = int(p * 20)
            _melden(f"{int(p * 100):3d} % · {m}")
    r = asyncio.run(szene.highlights_export(cfg, api=api, projekt_id=pid, ordner=str(ordner), params=params, ausgabe_h=int(hoehe or 0),
                                            on_progress=fortschritt, is_cancelled=lambda: _ABGEBROCHEN.is_set()))
    hh = int(hoehe or cfg.height)
    return {"ok": True, "dir": str(ordner), "frames": r["frames"], "fps": cfg.fps,
            "width": int(round(cfg.width * hh / cfg.height / 2.0)) * 2 if hoehe else cfg.width, "height": hh,
            "highlights": r["highlights"], "project": {"id": pid, "name": projekt.get("name")}}


def _bildzahl(ziel: Path):
    """Bildzahl mit ffmpeg selbst (ffprobe liegt nicht überall bei): Strom ins Leere kopieren, letzte „frame=“."""
    try:
        import re
        import subprocess
        from core import animator as A
        err = subprocess.run([A.find_ffmpeg(), "-hide_banner", "-i", str(ziel), "-map", "0:v:0", "-c", "copy", "-f", "null", "-"],
                             capture_output=True, text=True, timeout=300).stderr
        treffer = re.findall(r"frame=\s*(\d+)", err or "")
        return int(treffer[-1]) if treffer else None
    except Exception:  # noqa: BLE001
        return None


def _mapstile_standard() -> str:
    from core import mapstyles
    return mapstyles.DEFAULT_STYLE


def projekt_video_aus_paket(app, api, paket: Path, ziel: Path, w: int = 0, h: int = 0, breite: int = 0, hoehe: int = 0,
                            bilder: list | None = None, thumbs: int = 0, thumb_breite: int = 320) -> dict:
    """27.10.2026 (für 3D-Programme: Vergleichsvideos vom selben Projekt) — das Video des Projekts genau wie der
    Video-Export der App: dieselbe Szene, Kamera, Bilder und Bildrate wie `camera-export`, alle Ebenen, Musik/Ton wie im
    Projekt, Qualität aus den Einstellungen („Qualität & Export“). `breite`/`hoehe`: andere Ausgabegröße (z. B. 4K-Projekt
    → 1080p); nur `hoehe` = Breite aus dem Seitenverhältnis. Ein anderes Seitenverhältnis lehnt es ab (die Szene würde
    verzerrt). `.mov` → ProRes 422 HQ, sonst der Codec aus den Einstellungen (H.264/H.265)."""
    pp = _paket_projekt(app, api, paket)
    if isinstance(pp, dict):
        return pp
    pid, projekt = pp
    an = projekt.get("animator") or {}
    from core import animator as A
    from core import szene
    pb, ph = int(an.get("width") or 1920), int(an.get("height") or 1080)
    if thumbs:   # 29.10.2026 — Filmstreifen: kleine Bilder in `thumb_breite`, Höhe aus dem Seitenverhältnis
        breite, hoehe = int(thumb_breite), int(round(int(thumb_breite) * ph / pb / 2.0)) * 2
    if breite and hoehe:
        if abs(breite / hoehe - pb / ph) > 0.01:
            return {"ok": False, "error": f"--size {breite}x{hoehe} has another aspect ratio than the project ({pb}x{ph})"}
        b, hh = int(breite), int(hoehe)
    elif hoehe:
        hh = int(hoehe)
        b = int(round(pb * hh / ph / 2.0)) * 2
    else:
        b, hh = pb, ph
    rq = {}
    try:
        rq = (app._load_settings().get("render") or {})
    except Exception:  # noqa: BLE001
        pass
    codec = "prores422" if ziel.suffix.lower() == ".mov" else (str(rq.get("codec") or "h264").lower())
    if ziel.suffix.lower() != ".mov" and codec not in ("h264", "h265", "hevc"):
        codec = "h264"   # ProRes gehört in .mov
    farbraum = str(an.get("farbraum") or "sdr").lower()
    cfg = A.AnimatorConfig(gpx_path="", output_path=str(ziel), mapbox_token=app._active_mapbox_token() or "",
                           width=b, height=hh, fps=int(an.get("fps") or 30),
                           duration_s=float(an.get("duration_s") or 12), intro_s=float(an.get("intro_s") or 0),
                           hold_s=float(an.get("hold_s") or 0))
    cfg.codec = codec
    cfg.crf = int(rq.get("crf", 20) or 20)
    cfg.encoder_preset = str(rq.get("encoder_preset") or "fast").lower()
    cfg.frame_format = str(rq.get("frame_format") or "jpeg").lower()
    cfg.jpeg_quality = int(rq.get("jpeg_quality", 92) or 92)
    cfg.farbraum = farbraum if farbraum in ("sdr", "hlg", "pq") else "sdr"
    # 20.12.2026 — Kartenstil und „Karte glätten“ wie im Projekt (vorher immer 1,3 px und Stil „satellite“); die
    # Glättung wirkt nur bei Luftbild-Karten (A.karte_glaetten_px)
    cfg.map_style = str(an.get("map_style") or _mapstile_standard())
    try:
        cfg.map_smoothing = max(0.0, float(an.get("map_smoothing", 1.3)))
    except (TypeError, ValueError):
        cfg.map_smoothing = 1.3
    params = {"szene_projekt_id": pid, "szene_vorschau_w": int(w or 0), "szene_vorschau_h": int(h or 0)}
    # 29.10.2026 (`--frames` / `--thumbs`) — nur diese bzw. N gleichmäßig verteilte Bilder als PNG `<Ziel ohne Endung>_<nr>.png`
    if bilder:
        params["nur_bilder"] = list(bilder)
    if thumbs:
        params["nur_bilder_anzahl"] = int(thumbs)
    letzt = [-1]

    def fortschritt(p, m):
        if int(p * 20) != letzt[0]:
            letzt[0] = int(p * 20)
            _melden(f"{int(p * 100):3d} % · {m}")
    asyncio.run(szene.render_szene(cfg, api=api, projekt_id=pid, params=params, on_progress=fortschritt,
                                   on_preview=lambda x: None, is_cancelled=lambda: _ABGEBROCHEN.is_set()))
    if bilder or thumbs:
        dateien = sorted(szene.NUR_PNG, key=lambda f: int(Path(f).stem.rsplit("_", 1)[-1]))
        return {"ok": bool(dateien), "files": dateien, "dateien": dateien,
                "frames": [int(Path(f).stem.rsplit("_", 1)[-1]) for f in dateien],
                "project": {"id": pid, "name": projekt.get("name")}, "width": b, "height": hh, "fps": cfg.fps,
                "project_size": f"{pb}x{ph}", **({} if dateien else {"error": "no frames written (numbers outside the video?)"})}
    if not ziel.is_file():
        return {"ok": False, "error": "render ended without file"}
    return {"ok": True, "file": str(ziel), "datei": str(ziel), "frames": _bildzahl(ziel),
            "project": {"id": pid, "name": projekt.get("name")}, "width": b, "height": hh, "fps": cfg.fps,
            "codec": codec, "project_size": f"{pb}x{ph}"}


def _selbst_aufruf(app) -> list:
    """Wie startet man diese App noch einmal als Kommandozeile? (Windows: die Konsolenfassung gpsstudio.exe)"""
    if getattr(sys, "frozen", False):
        exe = Path(sys.executable)
        if sys.platform == "win32" and exe.with_name("gpsstudio.exe").is_file():
            return [str(exe.with_name("gpsstudio.exe"))]
        return [str(exe)] + ([] if exe.stem.lower() == "gpsstudio" else ["cli"])
    return [sys.executable, str(Path(app.__file__).resolve()), "cli"]


def _vorschau_mass(text: str | None) -> tuple:
    if not text:
        return 0, 0
    try:
        w, h = (int(x) for x in text.lower().split("x"))
        if w >= 200 and h >= 100:
            return w, h
    except ValueError:
        pass
    raise CliFehler("--preview must look like 960x540", code=2, fehler="--vorschau braucht die Form 960x540")


def _paket_pruefen(a) -> Path:
    paket = Path(a.rzproj).expanduser().resolve()
    if not paket.is_file():
        raise CliFehler(f"file not found: {paket}", code=2, fehler=f"Datei fehlt: {paket}")
    return paket


def _im_temp_app_ordner(app, befehl: list, schreibbar: list, meldung: str, was: str) -> dict:
    """Diesen Befehl noch einmal als Kindprozess mit leerem Temp-App-Ordner starten (Schreibsperre auf ihn und
    `schreibbar`, Kopie der Nutzer-Einstellungen) und dessen Ergebnis-Zeile zurückgeben."""
    arbeit = Path(tempfile.mkdtemp(prefix="gpsstudio-kamera-")).resolve()
    try:
        app._ds.temp_ordner_merken(arbeit)   # der Dateischutz darf ihn am Ende löschen
    except Exception:  # noqa: BLE001
        pass
    try:
        appo, bib = arbeit / "App-Ordner", arbeit / "Bibliothek"
        appo.mkdir()
        (appo / "bibliothek.json").write_text(json.dumps({"pfad": str(bib), "vorher": []}), encoding="utf-8")
        (appo / "testrechner.json").write_text(json.dumps({"schreiben_nur_in": [str(arbeit)] + [str(x) for x in schreibbar]}), encoding="utf-8")
        # die Einstellungen des Nutzers als Kopie (Kartendienste, Schlüssel, Gelände) — das Original bleibt unberührt
        einst = {}
        try:
            einst = json.loads((Path(app.APP_SUPPORT) / "settings.json").read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            pass
        einst.update({"onboarding_done": True, "logbuch_lernen_gefragt": True, "update_check_enabled": False,
                      "willkommen_beim_start": False})
        (appo / "settings.json").write_text(json.dumps(einst), encoding="utf-8")
        app.cbib.anlegen(bib)
        env = dict(os.environ, RZ_APP_ORDNER=str(appo), RZ_CLOUD_ABLAGE="datei", RZ_KEIN_WILLKOMMEN="1", RZ_CLOUD="0")
        env[_KAMERA_KIND] = "1"
        env.pop("RZ_SETTINGS_DATEI", None)
        _melden(meldung)
        import subprocess
        r = subprocess.run(_selbst_aufruf(app) + befehl, env=env, stdout=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
        zeilen = [z for z in (r.stdout or "").splitlines() if z.strip().startswith("{")]
        try:
            erg = json.loads(zeilen[-1]) if zeilen else {}
        except ValueError:
            erg = {}
        if not erg:
            raise CliFehler(f"{was} ended without result (exit {r.returncode})", fehler=f"kein Ergebnis (exit {r.returncode})")
        if not erg.get("ok"):
            raise CliFehler(str(erg.get("error") or f"{was} failed"), fehler=str(erg.get("error") or ""))
        return erg
    finally:
        _aufraeumen(app, arbeit)


def _kamera_export(app, a) -> dict:
    paket = _paket_pruefen(a)
    w, h = _vorschau_mass(a.preview)
    if os.environ.get(_KAMERA_KIND) == "1":   # Kind: der App-Ordner ist schon der leere Temp-Ordner — dessen Bibliothek
        # darf die Api öffnen und beschreiben (ohne CLI_MODUS; der hielte sie geschlossen)
        return kamera_aus_paket(app, app.Api(), paket, Path(a.out), w, h)
    stamm = paket.stem + ".kamera"
    ziel = _ziel(app, None, a.out or str(paket.parent / (stamm + ".json")), stamm, ".json", a.overwrite)
    return _im_temp_app_ordner(app, ["camera-export", "--rzproj", str(paket), "--out", str(ziel)] + (["--preview", a.preview] if a.preview else []),
                               [ziel.parent], _t(app, "cli.schritt_kamera", "Kamerafahrt wird berechnet: {p}").replace("{p}", str(ziel)),
                               "camera export")


def _bilder_liste(text: str | None) -> list:
    if not text:
        return []
    try:
        return sorted({int(x) for x in str(text).replace(";", ",").split(",") if x.strip()})
    except ValueError:
        raise CliFehler("--frames must look like 600,1199", code=2, fehler="--bilder braucht die Form 600,1199") from None


def _overlay_export(app, a) -> dict:
    paket = _paket_pruefen(a)
    w, h = _vorschau_mass(a.preview)
    bilder = _bilder_liste(a.frames)
    if os.environ.get(_KAMERA_KIND) == "1":
        return overlay_aus_paket(app, app.Api(), paket, Path(a.out), w, h, a.without_track, bilder, a.with_labels,
                                 a.without_highlights, a.without_gradient)
    stamm = paket.stem + ".overlay"
    ziel = _ziel(app, None, a.out or str(paket.parent / (stamm + ".mov")), stamm, ".mov", a.overwrite)
    if bilder and not a.overwrite and any(Path(f"{ziel.with_suffix('')}_{n}.png").exists() for n in bilder):
        ziel = ziel.with_name(_dt.datetime.now().strftime("%Y%m%d-%H%M%S-") + ziel.name)   # Bilder nie überschreiben
    befehl = ["overlay-export", "--rzproj", str(paket), "--out", str(ziel)] + (["--preview", a.preview] if a.preview else []) \
        + (["--without-track"] if a.without_track else []) + (["--with-labels"] if a.with_labels else []) \
        + (["--without-highlights"] if a.without_highlights else []) + (["--without-gradient"] if a.without_gradient else []) \
        + (["--frames", ",".join(map(str, bilder))] if bilder else [])
    return _im_temp_app_ordner(app, befehl, [ziel.parent],
                               _t(app, "cli.schritt_overlay", "Einblendungen werden transparent gerendert: {p}").replace("{p}", str(ziel)),
                               "overlay export")


def _groesse(text: str | None) -> tuple:
    if not text:
        return 0, 0
    try:
        w, h = (int(x) for x in text.lower().split("x"))
        if w >= 64 and h >= 64:
            return w, h
    except ValueError:
        pass
    raise CliFehler("--size must look like 1920x1080", code=2, fehler="--groesse braucht die Form 1920x1080")


def _projekt_render(app, a) -> dict:
    paket = _paket_pruefen(a)
    w, h = _vorschau_mass(a.preview)
    breite, hoehe = _groesse(a.size)
    if a.height and not breite:
        if not 64 <= int(a.height) <= 4320:
            raise CliFehler("--height must be between 64 and 4320", code=2)
        hoehe = int(a.height)
    bilder = _bilder_liste(a.frames)
    thumbs = int(a.thumbs or 0)
    if thumbs and bilder:
        raise CliFehler("use either --frames or --thumbs", code=2)
    if thumbs and not 1 <= thumbs <= 500:
        raise CliFehler("--thumbs must be between 1 and 500", code=2)
    tb = int(a.thumb_width or 320)
    if thumbs and not 64 <= tb <= 1920:
        raise CliFehler("--thumb-width must be between 64 and 1920", code=2)
    if os.environ.get(_KAMERA_KIND) == "1":
        return projekt_video_aus_paket(app, app.Api(), paket, Path(a.out), w, h, breite, hoehe, bilder, thumbs, tb)
    stamm = paket.stem
    if (bilder or thumbs) and a.out and not Path(a.out).suffix:
        Path(a.out).expanduser().mkdir(parents=True, exist_ok=True)   # --out ORDNER: Bilder dort hinein, auch wenn er neu ist
    ziel = _ziel(app, None, a.out or str(paket.parent / (stamm + ".mp4")), stamm, ".mp4", a.overwrite)
    if (bilder or thumbs) and not a.overwrite and any(ziel.parent.glob(f"{ziel.stem}_*.png")):
        ziel = ziel.with_name(_dt.datetime.now().strftime("%Y%m%d-%H%M%S-") + ziel.name)   # Bilder nie überschreiben
    befehl = ["project-render", "--rzproj", str(paket), "--out", str(ziel)] + (["--preview", a.preview] if a.preview else []) \
        + (["--size", f"{breite}x{hoehe}"] if breite else (["--height", str(hoehe)] if hoehe else [])) \
        + (["--frames", ",".join(map(str, bilder))] if bilder else []) \
        + (["--thumbs", str(thumbs), "--thumb-width", str(tb)] if thumbs else [])
    return _im_temp_app_ordner(app, befehl, [ziel.parent],
                               _t(app, "cli.schritt_projekt_video", "Projekt-Video wird gerendert: {p}").replace("{p}", str(ziel)),
                               "project render")


def _highlights_export(app, a) -> dict:
    paket = _paket_pruefen(a)
    w, h = _vorschau_mass(a.preview)
    hoehe = 0
    if a.height:
        if not 64 <= int(a.height) <= 4320:
            raise CliFehler("--height must be between 64 and 4320", code=2)
        hoehe = int(a.height)
    if os.environ.get(_KAMERA_KIND) == "1":
        return highlights_aus_paket(app, app.Api(), paket, Path(a.out), w, h, hoehe)
    ordner = Path(a.out) if a.out else paket.parent / (paket.stem + ".highlights")
    if ordner.exists() and not ordner.is_dir():
        raise CliFehler(f"--out must be a folder: {ordner}", code=2)
    if ordner.is_dir() and any(ordner.glob("highlight_*.png")) and not a.overwrite:
        ordner = ordner.with_name(_dt.datetime.now().strftime("%Y%m%d-%H%M%S-") + ordner.name)   # nie überschreiben
    ordner.mkdir(parents=True, exist_ok=True)
    befehl = ["highlights-export", "--rzproj", str(paket), "--out", str(ordner)] + (["--preview", a.preview] if a.preview else []) \
        + (["--height", str(hoehe)] if hoehe else []) + ["--overwrite"]
    return _im_temp_app_ordner(app, befehl, [ordner],
                               _t(app, "cli.schritt_highlights", "Höhepunkt-Schilder werden exportiert: {p}").replace("{p}", str(ordner)),
                               "highlights export")


# ── Einstieg ────────────────────────────────────────────────────────────────────────────────────────────────────────

def _parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="gpsstudio", description="GPS Studio from the command line. Prints one JSON line on stdout; progress goes to stderr.")
    ap.add_argument("--library", help="GPS Studio library folder (default: the one the app uses)")
    ap.add_argument("--no-library", dest="no_library", action="store_true",
                    help="don't open the library (e.g. a network drive in an SSH session); render/map-image then need a GPX file")
    sub = ap.add_subparsers(dest="command", required=True)
    t = sub.add_parser("tours", help="list tours of the archive")
    t.add_argument("--search", default="", help="words to search for (name, place, year, tag, note, documents)")
    t.add_argument("--limit", type=int, default=50)
    sub.add_parser("templates", help="list video templates (built-in and your own ★ templates)")
    r = sub.add_parser("render", help="render a video of a tour")
    r.add_argument("tour", help="GPX/FIT/… file, tour id from `gpsstudio tours`, or a unique tour name")
    r.add_argument("--template", default="landscape", help="video template: " + ", ".join(STILE) + ", the older "
                   + ", ".join(VORLAGEN) + " or the name of your own ★ template (`gpsstudio templates` lists them)")
    r.add_argument("--template-file", dest="template_file", help="a template file (.rzstyle, exported from GPS Studio) instead of --template")
    r.add_argument("--camera", choices=list(KAMERAS), help="camera flight style: " + ", ".join(KAMERAS))
    r.add_argument("--format", choices=FORMATE)
    r.add_argument("--length", type=float, help="video length in seconds (15–600)")
    r.add_argument("--no-photos", action="store_true", help="no photo stops")
    r.add_argument("--circle-photos", action="store_true", help="camera circles once around each photo stop")
    r.add_argument("--out", help="output file or folder (default: the app's render folder)")
    r.add_argument("--overwrite", action="store_true", help="overwrite an existing file (default: add a timestamp)")
    m = sub.add_parser("map-image", help="render a map image (PNG) of a tour")
    m.add_argument("tour")
    m.add_argument("--out")
    m.add_argument("--overwrite", action="store_true")
    k = sub.add_parser("camera-export", help="camera move of an exported project (.rzproj) frame by frame as JSON (rz-kamera/1), no video")
    k.add_argument("--rzproj", required=True, help="project exported from GPS Studio (Project → Export project (.rzproj))")
    k.add_argument("--out", "--ziel", dest="out", help="output .json (default: next to the .rzproj, NAME.kamera.json)")
    k.add_argument("--preview", "--vorschau", dest="preview", help="preview size in CSS px as in the app, e.g. 960x540 (zoom refers to it)")
    k.add_argument("--overwrite", action="store_true", help="overwrite an existing file (default: add a timestamp)")
    o = sub.add_parser("overlay-export", help="overlays of an exported project (.rzproj) as transparent video (ProRes 4444 with alpha), same frames as the camera export")
    o.add_argument("--rzproj", required=True, help="project exported from GPS Studio (Project → Export project (.rzproj))")
    o.add_argument("--out", "--ziel", dest="out", help="output .mov (default: next to the .rzproj, NAME.overlay.mov)")
    o.add_argument("--without-track", "--ohne-track", dest="without_track", action="store_true",
                   help="leave out route line and running dot (for 3D tools that draw them themselves)")
    o.add_argument("--with-labels", "--mit-beschriftung", dest="with_labels", action="store_true",
                   help="keep the map labels (places, POIs, roads, transit as switched on in the project); the map itself stays transparent")
    o.add_argument("--without-highlights", "--ohne-hoehepunkte", dest="without_highlights", action="store_true",
                   help="leave out the highlight signs (highest point, steepest section …, GPX waypoints); get them with highlights-export")
    o.add_argument("--without-gradient", "--ohne-verlauf", dest="without_gradient", action="store_true",
                   help="leave out the dark gradients at the top/bottom of the overlays (they are in the video when switched on in the project)")
    o.add_argument("--frames", "--bilder", dest="frames", help="only these frames (0-based, e.g. 600,1199) as PNG with alpha: NAME_<nr>.png")
    o.add_argument("--preview", "--vorschau", dest="preview", help="preview size in CSS px as in the app, e.g. 960x540")
    o.add_argument("--overwrite", action="store_true", help="overwrite existing files (default: add a timestamp)")
    pr = sub.add_parser("project-render", help="video of an exported project (.rzproj) exactly like the app's video export, same frames as the camera export")
    pr.add_argument("--rzproj", required=True, help="project exported from GPS Studio (Project → Export project (.rzproj))")
    pr.add_argument("--out", "--ziel", dest="out", help="output .mp4 (or .mov for ProRes 422) or folder (default: next to the .rzproj, NAME.mp4)")
    pr.add_argument("--height", "--hoehe", dest="height", type=int, help="output height, width from the project's aspect ratio (e.g. 1080 for a 4K project)")
    pr.add_argument("--size", "--groesse", dest="size", help="output size WxH with the project's aspect ratio, e.g. 1920x1080")
    pr.add_argument("--preview", "--vorschau", dest="preview", help="preview size in CSS px as in the app, e.g. 960x540 (as for camera-export)")
    pr.add_argument("--frames", "--bilder", dest="frames", help="only these frames (0-based, e.g. 0,600,1169) as PNG with map, exactly the video's frames: NAME_<nr>.png")
    pr.add_argument("--thumbs", type=int, help="N small frames evenly over the film (first and last included) as PNG, e.g. for a timeline")
    pr.add_argument("--thumb-width", dest="thumb_width", type=int, default=320, help="width of the --thumbs frames in px (default 320)")
    pr.add_argument("--overwrite", action="store_true", help="overwrite an existing file (default: add a timestamp)")
    hl = sub.add_parser("highlights-export", help="highlight signs of an exported project (.rzproj) one by one: PNG in video size, anchor point, place, height and opacity/scale per frame")
    hl.add_argument("--rzproj", required=True, help="project exported from GPS Studio (Project → Export project (.rzproj))")
    hl.add_argument("--out", "--ziel", dest="out", help="output folder (default: next to the .rzproj, NAME.highlights)")
    hl.add_argument("--height", "--hoehe", dest="height", type=int, help="video height the PNGs are made for (default: the project's)")
    hl.add_argument("--preview", "--vorschau", dest="preview", help="preview size in CSS px as in the app, e.g. 960x540 (as for camera-export)")
    hl.add_argument("--overwrite", action="store_true", help="overwrite PNGs in the folder (default: new folder with a timestamp)")
    s = sub.add_parser("mcp", help="run as MCP server for AI assistants (stdio; started by the AI app, not by hand)")
    s.add_argument("--out-dir", help="folder for videos and map images (default: the app's render folder)")
    return ap


def main(argv: list, app) -> int:
    echt = sys.stdout
    sys.stdout = sys.stderr   # nur die Ergebnis-Zeile gehört nach stdout
    try:
        import logging
        for h in logging.getLogger().handlers:
            if isinstance(h, logging.StreamHandler) and getattr(h, "stream", None) in (echt, sys.__stdout__):
                h.setStream(sys.stderr)
    except Exception:  # noqa: BLE001
        pass

    _LAUF.update(out=echt, app=app, ausgegeben=False)

    def ausgabe(d: dict) -> None:
        _ausgabe_einmal(d)

    try:
        a = _parser().parse_args(argv)
    except SystemExit as e:
        if e.code in (0, None):
            return 0
        ausgabe({"ok": False, "error": "usage"})
        return 2
    tmp = None
    if sys.platform != "win32":
        # 13.10.2026 — abgebrochen (MCP cancel_job, kill): wie Strg+C behandeln, damit finally den Temp-Ordner räumt
        import signal
        signal.signal(signal.SIGTERM, _abbrechen)
    try:
        if a.command in ("camera-export", "overlay-export", "project-render", "highlights-export"):   # 26.10.2026 — eigener Temp-App-Ordner, nicht die Bibliothek
            erg = (_kamera_export(app, a) if a.command == "camera-export" else _overlay_export(app, a) if a.command == "overlay-export"
                   else _highlights_export(app, a) if a.command == "highlights-export" else _projekt_render(app, a))
            ausgabe(erg)
            return 0 if erg.get("ok") else 1
        global _API
        if a.library and a.no_library:
            raise CliFehler("--library and --no-library exclude each other", code=2)
        try:
            datei = a.command in ("render", "map-image") and Path(a.tour).expanduser().is_file()
        except OSError:   # Datei auf einem Netzlaufwerk ohne Anmeldung
            datei = False
        if a.no_library and a.command in ("render", "map-image") and not datei:
            raise CliFehler(_t(app, "cli.ohne_bibliothek_datei", "Ohne Bibliothek braucht es eine GPX-Datei (keine Tour-Kennung oder Name)."),
                            code=2)
        api, tmp, hinweis = _vorbereiten(app, a.library, ohne_bibliothek=a.no_library, datei_reicht=datei)
        _API = api
        _LAUF["tmp"] = tmp
        if a.command == "tours":
            ausgabe(_tours(app, api, a.search, a.limit))
        elif a.command == "templates":
            ausgabe(_templates(api))
        elif a.command == "render":
            if a.length is not None and not (15 <= a.length <= 600):
                raise CliFehler("--length must be between 15 and 600 seconds", code=2)
            if a.template_file and a.template != "landscape":
                raise CliFehler("--template and --template-file exclude each other", code=2)
            quelle = _tour_aufloesen(app, api, a.tour)
            gpx = api._ensure_gpx(quelle)
            if str(quelle).lower().endswith(".igc") and Path(quelle).is_file():
                gpx = str(quelle)   # 30.12.2026 — als GPX erkennt die App den Flug nicht mehr („Flug in der Luft“); wandelt selbst
            erg = asyncio.run(_render(app, api, gpx, a))
            ausgabe(dict(erg, warning=hinweis) if hinweis else erg)
        elif a.command == "map-image":
            gpx = api._ensure_gpx(_tour_aufloesen(app, api, a.tour))
            erg = asyncio.run(_kartenbild(app, api, gpx, a))
            ausgabe(dict(erg, warning=hinweis) if hinweis else erg)
        elif a.command == "mcp":
            from core import mcp_server
            ordner = Path(a.out_dir).expanduser().resolve() if a.out_dir else Path(app.APP_SUPPORT) / "_renders"
            return mcp_server.laufen(app, api, ordner, a.library, echt)
        return 0
    except CliFehler as e:
        _melden(f"✗ {e}")
        ausgabe(dict({"ok": False, "error": str(e)}, **e.mehr))
        return e.code
    except Exception as e:  # noqa: BLE001
        _melden(f"✗ {type(e).__name__}: {e}")
        ausgabe({"ok": False, "error": f"{type(e).__name__}: {e}"})
        return 1
    except KeyboardInterrupt:
        if not _ABGEBROCHEN.is_set():
            _melden("✗ cancelled")
        ausgabe({"ok": False, "error": "cancelled"})
        return 130
    finally:
        if tmp is not None:
            _aufraeumen(app, tmp)


# ── Einrichten (Einstellungen → Für Fortgeschrittene → „Kommandozeile einrichten“) ────────────────────────────────────

def _befehl_ziel() -> Path:
    if sys.platform == "win32":
        # liegt bei jedem Windows-Benutzer schon im PATH (dort legt Windows auch seine App-Aliase ab)
        return Path(os.environ.get("LOCALAPPDATA", str(Path.home() / "AppData" / "Local"))) / "Microsoft" / "WindowsApps" / "gpsstudio.cmd"
    return Path.home() / ".local" / "bin" / "gpsstudio"


def _befehl_inhalt(root: Path) -> str:
    frozen = getattr(sys, "frozen", False)
    if sys.platform == "win32":
        exe = Path(sys.executable).with_name("gpsstudio.exe") if frozen else None
        aufruf = f'"{exe}"' if exe and exe.is_file() else (f'"{sys.executable}" cli' if frozen else f'"{sys.executable}" "{root / "app.py"}" cli')
        return f"@echo off\r\nrem GPS Studio command line (set up by the app)\r\n{aufruf} %*\r\n"
    aufruf = f'"{sys.executable}" cli' if frozen else f'"{sys.executable}" "{root / "app.py"}" cli'
    return f"#!/bin/sh\n# GPS Studio command line (set up by the app; set up again in Settings after moving the app)\nexec {aufruf} \"$@\"\n"


def status(root: Path) -> dict:
    """Ist `gpsstudio` eingerichtet, und zeigt er auf diese App?"""
    ziel = _befehl_ziel()
    da = ziel.is_file()
    # 03.11.2026 (Nutzer-Meldung, Windows: „Er zeigt auf eine andere Kopie der App“ direkt nach dem Einrichten) — read_text macht
    # aus \r\n ein \n, die .cmd wird aber mit \r\n geschrieben: ohne Angleichen war sie unter Windows immer „veraltet“
    aktuell = da and (ziel.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
                      == _befehl_inhalt(root).replace("\r\n", "\n"))
    im_path = str(ziel.parent) in (os.environ.get("PATH") or "").split(os.pathsep)
    return {"ok": True, "pfad": str(ziel), "eingerichtet": da, "aktuell": bool(aktuell), "im_path": im_path,
            "ordner": str(ziel.parent)}


def einrichten(root: Path) -> dict:
    """Legt den Befehl `gpsstudio` an (Mac/Linux: ~/.local/bin, Windows: …\\WindowsApps\\gpsstudio.cmd)."""
    ziel = _befehl_ziel()
    try:
        ziel.parent.mkdir(parents=True, exist_ok=True)
        ziel.write_text(_befehl_inhalt(root), encoding="utf-8", newline="")
        if sys.platform != "win32":
            ziel.chmod(0o755)
    except OSError as e:
        return {"ok": False, "error": str(e), "pfad": str(ziel)}
    return status(root)
