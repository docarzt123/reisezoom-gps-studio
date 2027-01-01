"""core/szene.py — Render über die GEMEINSAME Szene (06.09.2026).

Marc: „ich will 1:1 das in der vorschau, wie im fertigen video … das kriegen
wir nur hin, wenn es die gleiche pipeline hat."

Bis hierhin gab es zwei Implementierungen derselben Szene: die Vorschau in
modules/animator/ui/module.js und eine aus Python erzeugte Render-Seite in
core/animator.py. Jede Abweichung (Liniendicke, Strichelung, Luftbild-Rampe,
Schildgrößen, Kamera) kam daher. Jetzt fährt der Render die VORSCHAU selbst:

  1. kopfloses Chromium, Fenster = Video in CSS-Pixeln, device_scale_factor
     liefert die Gerätepixel (4K = 1920×1080 CSS × 2, plus SSAA wie bisher)
  2. ui/index.html laden — dieselbe App, dieselben Module — mit einer Brücke
     zur laufenden app.Api (nur lesend: Schreibaufrufe werden abgefangen)
  3. Projekt öffnen wie im Archiv (`rzProjektOeffnen`), Render-Modus: nur der
     Animator-Viewport ist sichtbar, k = 1 (keine Vorschau-Verkleinerung)
  4. Probelauf im Schrittmodus starten und Bild für Bild `seek(t)` rufen —
     dieselbe Schleife, die den Probelauf in der App treibt
  5. Screenshot je Bild → ffmpeg (FrameMuxer), wie beim klassischen Render

Seit 0.9.752 (30.09.2026, Marc: „wir sollten alles über eine pipeline machen")
ist das der EINZIGE Render-Weg — auch Standbild, Einzelbild und der transparente
Export (ProRes 4444): `mode["transparent"]` blendet Grundkarte, Raster- und
Relief-Ebenen, Sterne und Namensnennung aus, der Screenshot nimmt den Alpha-Kanal
mit. Der klassische Generator (core/animator.render) und `RZ_RENDER_KLASSISCH`
sind entfernt; core/animator.py baut nur noch die Web-Karte (build_interactive_html).
"""
from __future__ import annotations

from core import i18n as _i18n  # 29.09.2026 — Meldungen in der App-Sprache
import asyncio
import base64
import json
import logging
import math
import os
import re
import sys
import time
from pathlib import Path
from typing import Callable, Optional

from . import animator as A
from . import tileproxy as _tileproxy
from . import tonspur as _tonspur

# 30.11.2026 — Ergebnis der Tonspur des letzten Renders (None = es gab keine): die Brücke hängt es an die Schlussmeldung
_TON_ERGEBNIS = None


def ton_ergebnis(abholen: bool = False):
    global _TON_ERGEBNIS
    r = _TON_ERGEBNIS
    if abholen:
        _TON_ERGEBNIS = None
    return r

from . import videometa as _videometa   # 27.10.2026 — Herkunft im Video (Programm, Ausgabe, Version)
from . import logger as _logger   # 16.10.2026 — freier Arbeitsspeicher fürs Render-Log
from .frame_driver import FrameMuxer, muxer_fuer, teildatei

_log = logging.getLogger("animator.szene")

# 25.09.2026 — kleinste Render-Breite in CSS-px (Marc: „Mindestgröße von 640 px Breite").
SZENE_MIN_BREITE = 640


def glatte_breite(pw: int, width: int, height: int) -> int:
    """Viewport-Breite auf das nächste Vielfache der Seitenverhältnis-Einheit (Breite ÷ ggT; 16:9 → 16, 9:16 → 9,
    4:5 → 4). Dann ist die Höhe ganzzahlig und Breite/Höhe × Pixelmaß genau die Videogröße (16.12.2026).
    Bei krummen Formaten mit großer Einheit bleibt die Breite (Rundung würde den Ausschnitt zu stark verschieben)."""
    if pw <= 0 or width <= 0 or height <= 0:
        return pw
    einheit = width // math.gcd(int(width), int(height))
    if einheit > max(32, pw // 16):
        return pw
    n = max(1, int(round(pw / einheit)))
    if n * einheit < SZENE_MIN_BREITE <= width:
        n = -(-SZENE_MIN_BREITE // einheit)
    return n * einheit


def pixelmass_aufgerundet(exakt: float) -> float:
    """Kleinster float32-Wert ≥ `exakt`. Chromium speichert device_scale_factor als float; liegt der unter dem
    exakten Wert, rundet MapLibre die Zeichenfläche (floor(css × Pixelmaß)) einen Pixel zu klein (16.12.2026)."""
    import struct
    f = struct.unpack("<f", struct.pack("<f", exakt))[0]
    if f < exakt:
        bits = struct.unpack("<I", struct.pack("<f", f))[0]
        f = struct.unpack("<f", struct.pack("<I", bits + 1))[0]
    return f


def kachel_stufen(dsf: float, vorgabe=None) -> int:
    """Kachelstufen fürs Video (Deckel für rzTileSize): Vorgabe, sonst round(log2(Video ÷ Viewport)), 0…2 —
    ohne Supersampling (16.12.2026)."""
    if vorgabe not in (None, ""):
        return int(vorgabe)
    return max(0, min(2, int(round(math.log2(max(1.0, float(dsf) or 1.0))))))

ROOT = Path(getattr(sys, "_MEIPASS", None) or Path(__file__).resolve().parent.parent)
UI_INDEX = ROOT / "ui" / "index.html"

# Brücken-Aufrufe, die die kopflose Vorschau NICHT ausführen darf: sie liefe
# sonst Einstellungen, Projektstände, Archiv- und Cloud-Daten der echten App
# um. Antwort ist ein stilles {"ok": true}.
_SCHREIBEND = re.compile(
    r"^(settings_set|settings_reset_module|save_user_defaults|reset_user_defaults"
    r"|session_(set_active_project|create_project|rename_project|delete_project|update_project_settings|update_project_root|projekte_uebernehmen)"
    r"|projekt_(modul_merken|status_setzen|umbenennen|loeschen|duplizieren|touren_setzen|version_setzen|fassung_aktualisieren|stand_wiederherstellen|frei_anlegen|importieren|exportieren)"
    r"|projekte_loeschen|library_(set_|clear_|save_|trash|forget|add_folder|remove_folder|import_|merge|collection_|track_ersetzen|dismiss|scan_start|map_thumbs_start|places_start)"
    r"|tour_(extern_entscheiden|version_loeschen|version_exportieren|fassung_wiederherstellen)"
    r"|cloud_|drop_|geotagger_(register|remove|write|start_write|export|clear)|gpxinspect_(save|append)|bibliothek_(umzug|festlegen|erneut|wiederherstellen|umziehen|ordner_waehlen)"
    r"|animator_start_render|animator_cancel|tourmap_render|heightanim_start_render|pick_|open_|reveal|save_log|quit|set_window|check_for_update|update_dismiss)"
)

# Aufrufe, die die kopflose Seite nie nativ machen darf (Dialoge, Fenster).
_BRIDGE_JS = r"""
(() => {
  window.__rzKeinPmBoot = true;
window.__rzFortsetzenGeprueft = true;   // 29.09.2026: kein „Fortsetzen“ des zuletzt benutzten Projekts in der Render-Seite
  window.__rzRenderMode = __RZ_MODE__;
  window.__rzKeep = __RZ_KEEP__;   // Diagnose: Render-Modus-Abkürzungen einzeln behalten (RZ_KEEP=trans,fade,rfade,globe)
  window.__rzStepMode = true;
  window.__rzStarsManual = true;
  window.__rzRightsAck = true;
  const NATIVE = {
    pick_save_path: async () => null, pick_file: async () => null, pick_folder: async () => null,
    set_window_size: async () => ({ ok: true }), get_window_size: async () => ({ width: __RZ_MODE__.w, height: __RZ_MODE__.h }),
    quit: async () => {}, on_loaded: () => {}, open_url: async () => ({ ok: true }),
  };
  const api = new Proxy({}, {
    get(_t, name) {
      if (name in NATIVE) return NATIVE[name];
      if (typeof name !== "string") return undefined;
      return async (...args) => { const res = await window.rzBridge(name, JSON.stringify(args)); return JSON.parse(res); };
    },
  });
  window.pywebview = { api };
  document.addEventListener("DOMContentLoaded", () => { try {
    document.body.classList.add("rz-render-mode");
    if (__RZ_MODE__.blur > 0) { const st = document.createElement("style"); st.id = "rz-render-blur"; st.textContent = "#anim-viewport .maplibregl-canvas, #anim-viewport .mapboxgl-canvas { filter: blur(" + __RZ_MODE__.blur + "px); }"; document.head.appendChild(st); }
    // 30.09.2026 — transparenter Export (eine Pipeline): Seite und Karten-Hintergrund durchsichtig,
    // die Grundkarte blendet die Seite selbst aus (module.js _alphaRenderEbenen).
    // 29.10.2026 — Unterelemente der Vorschau ERBEN die Sichtbarkeit (inherit statt visible): mit „visible“ zeigte
    // jeder Inhalt einer per Zeitsteuerung ausgeblendeten Box (Titelkarte nur 0–3 s) sich trotzdem — die Karte stand
    // im transparenten Export den ganzen Film.
    // 07.12.2026 — einfarbig zum Ausstanzen: auch ohne overlay_ohne_verlauf keine Abdunkel-Verläufe (oben/unten/links),
    // sonst bleibt nach dem Keyen ein Schatten. ohneVerlauf blendet seitdem auch den Verlauf von links aus.
    if (__RZ_MODE__.transparent) { const st = document.createElement("style"); st.id = "rz-render-alpha"; st.textContent = (__RZ_MODE__.farbe ? "html, body, body.rz-render-mode { background: " + __RZ_MODE__.farbe + " !important; background-image: none !important; } .anim-canvas," : "html, body, body.rz-render-mode, .anim-canvas,") + " #anim-viewport, #anim-viewport .maplibregl-map, #anim-viewport .mapboxgl-map, #anim-viewport .maplibregl-canvas-container { background: transparent !important; background-image: none !important; } #anim-alpha-preview-hint { display: none !important; } body.rz-render-mode * { visibility: hidden; } body.rz-render-mode #anim-viewport { visibility: visible; } body.rz-render-mode #anim-viewport * { visibility: inherit; } #anim-viewport .rz-stars-twinkle, #anim-viewport .maplibregl-ctrl-attrib, #anim-viewport .mapboxgl-ctrl-attrib { display: none !important; }" + ((__RZ_MODE__.ohneVerlauf || __RZ_MODE__.farbe) ? " #anim-overlay-preview::before, #anim-overlay-preview::after { display: none !important; } #anim-overlay-preview { background: none !important; }" : ""); document.head.appendChild(st); }
  } catch (_) {} });
  window.dispatchEvent(new Event("pywebviewready"));
})();
"""


def _bridge_factory(api):
    def bridge(name: str, args_json: str) -> str:
        try:
            args = json.loads(args_json or "[]")
        except Exception:
            args = []
        if _SCHREIBEND.match(name):
            return json.dumps({"ok": True, "szene": "read-only"})
        fn = getattr(api, name, None)
        if fn is None or name.startswith("_"):
            return json.dumps({"ok": False, "error": f"no bridge {name}"})
        try:
            res = fn(*args)
        except Exception as e:      # noqa: BLE001
            return json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"})
        try:
            return json.dumps(res, default=str)
        except Exception:
            return json.dumps({"ok": True})
    return bridge


# 02.10.2026 — HDR: Farbangaben je Kurve. SDR-Weiß → 203 nits (BT.2408): HLG-Signal 0,75, PQ 0,58.
_HDR_TRC = {"hlg": "arib-std-b67", "pq": "smpte2084"}


def _herkunft(cfg, api=None, projekt_id: str = "") -> None:
    """Version und Tour-Titel für die Video-Metadaten an `cfg` hängen (core/videometa)."""
    app = sys.modules.get("app") or sys.modules.get("__main__")
    cfg._rz_version = str(getattr(app, "APP_VERSION", "") or "")
    titel = ""
    try:
        from core import projekte as _pj
        anim = ((_pj.laden(app.DATEN_ORT).get("projects") or {}).get(projekt_id) or {}).get("animator")
        titel = _videometa.titel_aus_animator(anim)
    except Exception:  # noqa: BLE001 — ohne Titel geht es auch
        pass
    cfg._rz_titel = titel


def _herkunft_args(cfg) -> list[str]:
    v = getattr(cfg, "_rz_version", "")
    return _videometa.ffmpeg_args(cfg.output_path, v, cfg.width, cfg.height, cfg.fps, getattr(cfg, "_rz_titel", "")) if v else []


def _hdr_cmd(cfg, farbraum: str, ffmpeg_bin: str) -> list[str]:
    """Bildstrom (sRGB) → linear (Weiß = 203 nits) → BT.2020 + HLG/PQ, 10 Bit. ProRes bleibt ProRes (422 HQ),
    alles andere wird HEVC Main10 (H.264 kann kein HDR, das Player und Schnittprogramme verstehen)."""
    trc = _HDR_TRC[farbraum]
    vf = []
    if getattr(cfg, "skalieren_in_ffmpeg", False):
        vf.append(f"format=rgb24,scale={int(cfg.width)}:{int(cfg.height)}:flags=lanczos")
    vf += ["format=gbrp",
           "zscale=tin=iec61966-2-1:pin=bt709:min=gbr:rin=full:t=linear:p=bt709:m=gbr:r=full:npl=203",
           "format=gbrpf32le",
           f"zscale=tin=linear:pin=bt709:min=gbr:rin=full:t={trc}:p=bt2020:m=bt2020nc:r=limited:npl=203"]
    farbe = ["-color_primaries", "bt2020", "-color_trc", trc, "-colorspace", "bt2020nc", "-color_range", "tv"]
    codec = (cfg.codec or "h264").lower()
    cmd = [ffmpeg_bin, "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(cfg.fps), "-i", "-"]
    if codec.startswith("prores"):
        cmd += ["-vf", ",".join(vf + ["format=yuv422p10le"]), "-c:v", "prores_ks", "-profile:v", "3", "-vendor", "ap10", *farbe]
    else:
        x265 = f"colorprim=bt2020:transfer={trc}:colormatrix=bt2020nc:range=limited:repeat-headers=1"
        if farbraum == "pq":   # HDR10: Mastering-Angaben (P3-D65-Monitor, 1000 nits), Inhalte bis 203 nits
            x265 += ":hdr10=1:master-display=G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,1):max-cll=203,203"
        cmd += ["-vf", ",".join(vf + ["format=yuv420p10le"]), "-c:v", "libx265", "-profile:v", "main10",
                "-preset", (cfg.encoder_preset or "fast"), "-crf", str(cfg.crf), "-x265-params", x265,
                *farbe, "-tag:v", "hvc1", "-movflags", "+faststart"]
    cmd += [*_herkunft_args(cfg), "-f", muxer_fuer(cfg.output_path), teildatei(cfg.output_path)]
    return cmd


def _ffmpeg_cmd(cfg) -> list[str]:
    """Wie core/animator.render — Codec-Zweige 1:1 (h264/h265/prores/prores422)."""
    ffmpeg_bin = A.find_ffmpeg()
    farbraum = str(getattr(cfg, "farbraum", "sdr") or "sdr").lower()
    if farbraum in _HDR_TRC and not cfg.transparent_background:
        hdr_bin = A.find_ffmpeg_mit("zscale")
        if hdr_bin:
            return _hdr_cmd(cfg, farbraum, hdr_bin)
        _log.warning("Szene: HDR (%s) gewünscht, aber kein ffmpeg mit zscale gefunden — Video wird SDR", farbraum)
    codec = (cfg.codec or "h264").lower()
    if codec in ("prores", "prores4444") and cfg.transparent_background:
        cmd = [ffmpeg_bin, "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(cfg.fps), "-i", "-",
               *A._vf_args(cfg), "-c:v", "prores_ks", "-profile:v", "4", "-pix_fmt", "yuva444p10le", "-vendor", "ap10"]
    elif codec == "prores422":
        cmd = [ffmpeg_bin, "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(cfg.fps), "-i", "-",
               *A._vf_args(cfg), "-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le", "-vendor", "ap10"]
    elif codec in ("prores", "prores4444"):
        cmd = [ffmpeg_bin, "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(cfg.fps), "-i", "-",
               *A._vf_args(cfg), "-c:v", "prores_ks", "-profile:v", "4", "-pix_fmt", "yuv444p10le", "-vendor", "ap10"]
    else:
        vcodec = "libx265" if codec in ("h265", "hevc") else "libx264"
        cmd = [ffmpeg_bin, "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(cfg.fps), "-i", "-",
               *A._vf_args(cfg),
               "-c:v", vcodec, "-preset", (cfg.encoder_preset or "fast"), "-crf", str(cfg.crf),
               "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
        if vcodec == "libx265":
            cmd += ["-tag:v", "hvc1"]
    cmd += [*_herkunft_args(cfg), "-f", muxer_fuer(cfg.output_path), teildatei(cfg.output_path)]
    return cmd


_SEEK2 = os.environ.get("RZ_SEEK2", "0") == "1"   # Diagnose: RZ_SEEK2=1 = zwei Sprünge je Bild (brachte nichts, kostet 2×)

_WARTE_BILD_JS = """async () => {
  const m = window.__rzLetzteKarte; if (!m) return false;
  const t0 = performance.now();
  const fertig = () => { try { return m.loaded() && m.areTilesLoaded() && !m.isMoving() && !m.isZooming() && !m.isEasing(); } catch (_) { return true; } };
  if (!fertig()) {
    await new Promise((r) => { let done = false; const on = () => { if (done) return; done = true; try { m.off('idle', on); } catch (_) {} r(); };
      try { m.on('idle', on); } catch (_) { r(); } setTimeout(on, 5000); });
  }
  if (window.__rzClipWarte) { try { await window.__rzClipWarte(); } catch (_) {} }   // 02.10.2026 — Clip-Einzelbild geladen?
  if (window.__rzPistenWarte) {   // 28.11.2026 — Pisten & Lifte: Daten da und gezeichnet? (nur das erste Bild wartet)
    try { if (!(await window.__rzPistenWarte()) || !fertig()) await new Promise((r) => { let d = false; const on = () => { if (d) return; d = true; try { m.off('idle', on); } catch (_) {} r(); };
                                                     try { m.on('idle', on); } catch (_) { r(); } setTimeout(on, 3000); }); } catch (_) {} }
  if (window.__rzGebaeudeWarte) {   // 03.10.2026 — 3D-Häuser: Dachfarben der sichtbaren Häuser da? Dann neu zeichnen lassen
    try { await window.__rzGebaeudeWarte();
          if (!fertig()) await new Promise((r) => { let d = false; const on = () => { if (d) return; d = true; try { m.off('idle', on); } catch (_) {} r(); };
                                                     try { m.on('idle', on); } catch (_) { r(); } setTimeout(on, 3000); }); } catch (_) {} }
  // 05.10.2026 (Messung Weite 9:16, 20 s) — 20 ms statt 60 ms Pause: 197 → 167 ms je Bild (−15 %), Bilder gleich
  // (PSNR 44 dB im Mittel) bis auf den Anfang: in den ersten Bildern war die blasse Gesamtrunde mit 20 ms noch nicht
  // ganz gezeichnet → die ersten RUHE_ANLAUF Bilder behalten die alte Pause.
  window.__rzBildNr = (window.__rzBildNr || 0) + 1;
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, window.__rzBildNr <= __RZ_ANLAUF__ ? __RZ_RUHE_ANLAUF_MS__ : __RZ_RUHE_MS__)));
  return performance.now() - t0;
}""".replace("__RZ_RUHE_MS__", str(int(os.environ.get("RZ_BILD_RUHE_MS", "20") or 0))) \
   .replace("__RZ_RUHE_ANLAUF_MS__", str(int(os.environ.get("RZ_BILD_RUHE_ANLAUF_MS", "60") or 0))) \
   .replace("__RZ_ANLAUF__", "8")   # 30.09.2026 Messung: feste Pause je Bild; 05.10.2026: 20 ms, Anlauf 60 ms
_KACHELN_DA_JS = "() => { const m = window.__rzLetzteKarte; try { return !m || (m.loaded() && m.areTilesLoaded()); } catch (_) { return true; } }"
# 18.11.2026 (Marc: „Wenn sich im Intro und beim Hold gar nichts mehr bewegt, dann muss man nicht jedes Bild einzeln rechnen.
# Dann kann man ja die Bilder einfach doppeln.“) — STILLE BILDER: Die Seite zählt, ob die Karte seit dem letzten gegriffenen
# Bild neu gezeichnet hat (MapLibre „render“) oder sich auf der Seite etwas wirklich geändert hat (Schilder, Texte,
# Einblendungen: Attribute/Text mit anderem Wert, Knoten dazu/weg). Nichts davon → dasselbe Bild noch einmal schreiben,
# das Greifen (der teure Schritt) entfällt. Sicherung: spätestens jedes STILL_PRUEF. Bild wird echt gegriffen und
# verglichen; weicht es ab, ist das Doppeln für den Rest des Renders aus. RZ_STILL=0 schaltet es ganz ab.
STILL_AN = os.environ.get("RZ_STILL", "1") != "0"
STILL_PRUEF = max(2, int(os.environ.get("RZ_STILL_PRUEF") or 15))
# Messung 18.11.2026 (Intro 2 s · Fahrt 3 s · Halten 3 s, 15 fps): 640×360 14,9 → 16,0 s, 1080p 20,7 → 25,0 s (die Prüfung je
# Bild kostet mehr, als das Greifen spart), 4K 27,4 → 26,6 s (Greifen 108 → 60 ms/Bild). Darum erst ab 1440p.
STILL_MIN_PIXEL = int(os.environ.get("RZ_STILL_MIN_PIXEL") or 2560 * 1440)
_STILL_JS = """(frage) => {
  const m = window.__rzLetzteKarte;
  const sichtbar = (el) => { try { if (!el || !el.getClientRects || !el.getClientRects().length) return false;
    const r = el.getBoundingClientRect(); if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return false;
    const st = getComputedStyle(el); return st.visibility !== "hidden" && st.opacity !== "0"; } catch (_) { return true; } };
  if (!window.__rzStillZ) {
    const z = window.__rzStillZ = { m: 0, fp: "", ref: null, karte: null, was: [] };
    const merk = (w) => { z.m++; if (window.__rzStillDiag && z.was.length < 12) z.was.push(w); };
    const name = (el) => el ? (el.id || (typeof el.className === "string" ? el.className : "") || el.tagName) : "?";
    new MutationObserver((liste) => {
      for (const x of liste) {
        const el = x.type === "characterData" ? x.target.parentElement : x.target;
        // nur was im Videobild liegt: der Vorschau-Rahmen (#anim-viewport: Karte, Schilder, Einblendungen, Bergnamen)
        const rahmen = document.getElementById("anim-viewport");
        if (rahmen && !rahmen.contains(el)) continue;
        if (!sichtbar(el)) continue;
        if (x.type === "attributes") { if (el.getAttribute(x.attributeName) !== x.oldValue) { if (window.__rzStillDiag && el.__rzNr == null) el.__rzNr = (window.__rzNrZ = (window.__rzNrZ || 0) + 1); merk("#" + (el.__rzNr || "") + name(el) + "@" + x.attributeName + (window.__rzStillDiag ? (() => { const o = String(x.oldValue), n = String(el.getAttribute(x.attributeName)); let k = 0; while (k < o.length && o[k] === n[k]) k++; return " …" + o.slice(Math.max(0, k - 20), k + 40) + " → " + n.slice(Math.max(0, k - 20), k + 40); })() : "")); if (!window.__rzStillDiag) return; } }
        else if (x.type === "characterData") { if (x.target.data !== x.oldValue) { merk("text:" + name(el)); return; } }
        else if (x.addedNodes.length || x.removedNodes.length) {
          const t = (n) => Array.from(n).map((k) => k.outerHTML || k.textContent || "").join("");
          if (t(x.addedNodes) !== t(x.removedNodes)) { merk("kinder:" + name(el)); return; }
        }
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeOldValue: true,
                                 characterData: true, characterDataOldValue: true });
  }
  const z = window.__rzStillZ;
  if (m && z.karte !== m) {
    // Fingerabdruck des Kartenbilds IM Zeichnen (ohne preserveDrawingBuffer ist der Puffer nur dort gültig)
    z.karte = m; z.ref = null; z.fp = "neu";
    const cv = document.createElement("canvas"); cv.width = 128; cv.height = 72;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    try { m.on("render", () => { try { const g = m.getCanvas(); cx.drawImage(g, 0, 0, 128, 72);
      const d = cx.getImageData(0, 0, 128, 72).data; let h = 2166136261;
      for (let i = 0; i < d.length; i++) { h ^= d[i]; h = Math.imul(h, 16777619); }
      z.fp = (h >>> 0) + ":" + g.width + "x" + g.height; } catch (_) { z.fp = "x" + Math.random(); } }); } catch (_) {}
  }
  // andere Zeichenflächen/Videos im Bild oder laufende CSS-Animationen: lieber echt greifen
  let fremd = "";
  try { for (const c of document.querySelectorAll("canvas, video")) {
    if (m && c === m.getCanvas()) continue;
    if ((c.width || c.videoWidth || 0) < 4 || !sichtbar(c)) continue;
    fremd = c.tagName + "#" + (c.id || c.className || ""); break; } } catch (_) {}
  try { if (!fremd && document.getAnimations && document.getAnimations().some((a) => a.playState === "running")) fremd = "css-animation"; } catch (_) {}
  const still = !fremd && z.m === 0 && !!m && z.ref !== null && z.fp === z.ref;
  if (frage === "diag") { const d = { fremd, m: z.m, fp: z.fp === z.ref, was: z.was.slice(0, 6) }; z.was = []; return d; }
  if (!frage) { z.m = 0; z.ref = z.fp; }
  return still;
}"""
# 29.09.2026 — Vorwärmen: kürzere Wartegrenze je Halt (sonst bis 5 s × 200 Halte bei kaltem Speicher/langsamer Leitung)
# Prüfstand: Zeiten des letzten Video-Renders (Hänger an der Warte-Grenze, längstes Warten, ms je Schritt)
LETZTE_ZEITEN: dict = {}

_WARTE_VORWAERMEN_JS = _WARTE_BILD_JS.replace("setTimeout(on, 5000)", "setTimeout(on, 2500)")

# 17.10.2026 — Gelände-Kacheln (DEM) vor dem Greifen nachladen. Fehlt eine Kachel (502, Abbruch) oder braucht sie
# länger als die 5-s-Grenze von _WARTE_BILD_JS, fehlt im gegriffenen Bild ein Stück Gelände (schwarzer Keil).
# Hier: fehlerhafte Kacheln neu laden und auf die langsamen warten. Grenzen: höchstens `maxRunden` Runden je Bild,
# 30 Runden je Render und 3 Neuladungen je Kachel — danach wird nur noch mit dem vorhandenen Stand weitergemacht.
# `_reloadTile` statt `reload()`: `reload()` lässt fehlerhafte Kacheln aus (private MapLibre-API, Version ist fest).
_DEM_NACHLADEN_JS = """async (maxRunden) => {
  const m = window.__rzLetzteKarte; if (!m) return {runden: 0, errored: 0, loading: 0, gesamt: 0};
  let sc = null;
  try { sc = m.style.sourceCaches[m.getTerrain().source]; } catch (_) {}
  if (!sc || !sc._tiles) return {runden: 0, errored: 0, loading: 0, gesamt: 0};
  const st = window.__rzDemNachladen = window.__rzDemNachladen || {gesamt: 0, je: {}};
  const stand = () => { const f = [], l = [];
    for (const k in sc._tiles) { const s = sc._tiles[k].state;
      if (s === 'errored') f.push(k); else if (s === 'loading' || s === 'reloading') l.push(k); }
    return {f, l}; };
  const idle = (ms) => new Promise((r) => { let d = false; const on = () => { if (d) return; d = true; try { m.off('idle', on); } catch (_) {} r(); };
    try { m.on('idle', on); } catch (_) { r(); } setTimeout(on, ms); });
  let runden = 0, s = stand();
  while (runden < maxRunden && st.gesamt < 30 && (s.f.length || s.l.length)) {
    const neu = s.f.filter((k) => (st.je[k] || 0) < 3);
    if (!neu.length && !s.l.length) break;
    runden++; st.gesamt++;
    for (const k of neu) { st.je[k] = (st.je[k] || 0) + 1; try { sc._reloadTile(k, 'reloading'); } catch (_) {} }
    await idle(3000);
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 20)));
    s = stand();
  }
  return {runden, errored: s.f.length, loading: s.l.length, gesamt: st.gesamt};
}"""


async def _gelaende_nachladen(page, max_runden: int = 2, melden=None, is_cancelled=None) -> dict:
    """19.10.2026 — EIN Aufruf für Video, Standbild und Einzelbild (WYSIWYG): fehlerhafte DEM-Kacheln neu laden und auf
    langsame warten (s. _DEM_NACHLADEN_JS, dort auch die Grenzen je Kachel/Render). `melden` = Fortschrittsmeldung bei
    langem Warten (nur im Video)."""
    aw = page.evaluate(_DEM_NACHLADEN_JS, max_runden)
    return (await (_mit_meldung(aw, melden, is_cancelled) if melden else aw)) or {}


_MITTE_HOEHE_JS = """() => { const m = window.__rzLetzteKarte; try {
  if (!m || !m.getTerrain || !m.getTerrain()) return null;
  const v = m.getCenterElevation ? m.getCenterElevation() : (m.transform && m.transform.elevation);
  return typeof v === "number" && isFinite(v) ? v : null; } catch (_) { return null; } }"""


async def _anfang_hoehe_ruhig(page, t: float, max_runden: int = 12, pause_s: float = 0.25) -> int:
    """01.01.2027 — vor dem ERSTEN Bild einer frischen Seite: Geländehöhe unter der Bildmitte abwarten. Auf einem
    ausgelasteten Rechner meldet die Karte „geladen“, rechnet die Mitte aber noch mit der groben Höhenkachel — Bild 1 stand
    410 m falsch, ab Bild 2 stimmte es (Kamerasprung). Neu springen, bis die Höhe dreimal hintereinander gleich ist
    (≤ 0,5 m). Ohne Gelände kostet es nichts. Gibt die Zahl der Runden zurück."""
    alt = await page.evaluate(_MITTE_HOEHE_JS)
    if alt is None:
        return 0
    nr = await page.evaluate("() => window.__rzBildNr || 0")
    gleich = runde = 0
    while runde < max_runden and gleich < 2:
        runde += 1
        await asyncio.sleep(pause_s)
        await page.evaluate(f"() => window.__rzPreviewStep.seek({t:.6f})")
        await page.evaluate(_WARTE_BILD_JS)
        await _gelaende_nachladen(page, 2)
        neu = await page.evaluate(_MITTE_HOEHE_JS)
        if neu is not None and abs(neu - alt) <= 0.5:
            gleich += 1
        else:
            _log.info("Szene: Geländehöhe am Anfang noch in Bewegung (%s → %s m) — warte", alt, neu)
            gleich = 0
        alt = neu if neu is not None else alt
    await page.evaluate("(n) => { window.__rzBildNr = n; }", nr)   # Warterunden zählen nicht als Anlauf-Bilder
    return runde


def _gelaende_warnen(wo: str, dem: dict) -> None:
    if dem and (dem.get("errored") or dem.get("loading")):
        _log.warning("Szene %s: Geländekacheln unvollständig (fehlerhaft %d, ladend %d, Runden gesamt %d) — "
                     "Bild wird mit dem vorhandenen Stand aufgenommen", wo, dem.get("errored", 0), dem.get("loading", 0),
                     dem.get("gesamt", 0))


async def _mit_meldung(aw, melden, is_cancelled=None, ab_s: float = 1.0):
    """02.10.2026 (Marc: „an manchen Frames steht er so lang, dass man fast denkt, er wäre abgestürzt") — einen
    Schritt eines Bildes abwarten und, solange er länger als `ab_s` dauert, jede Sekunde `melden(sekunden)` rufen.
    Abbrechen greift auch während des Wartens."""
    aufgabe = asyncio.ensure_future(aw)
    t0 = time.perf_counter()
    gemeldet = False
    try:
        while True:
            fertig, _ = await asyncio.wait({aufgabe}, timeout=ab_s if not gemeldet else 1.0)
            if fertig:
                return aufgabe.result()
            if is_cancelled and is_cancelled():
                aufgabe.cancel()
                raise A.RenderCancelled()
            gemeldet = True
            try:
                melden(time.perf_counter() - t0)
            except Exception:   # noqa: BLE001 — Meldung darf den Render nie stören
                pass
    finally:
        if not aufgabe.done():
            aufgabe.cancel()


def _stoerung_hinweis(page) -> str:
    """30.09.2026 (Marc: „wenn so ein Fehler auftaucht, gib es direkt beim Rendern aus — dann weiß man, warum es
    lange dauert"): Hinweis für die Fortschrittszeile, wenn Kartendienste gerade nicht liefern. Quellen: die
    Kachel-Weiche (Landes-Luftbilder, Name der Region) und der Kachelspeicher der Szene (Dienste direkt, Hostname)."""
    teile = []
    try:
        for rid, v in _tileproxy.stoerungen().items():
            if v["fehlend"] > 0:
                # 30.09.2026 — Dienstname in der App-Sprache: „Luftbild Spanien“ / „Aerial imagery Spain“ / „Ortofoto España“
                land = _i18n.t_aktiv("mapregion." + rid, v["name"].replace("Luftbild ", ""))
                teile.append((_i18n.t_aktiv("szene.luftbild", "Luftbild {name}").replace("{name}", land), v["fehlend"]))
    except Exception:
        pass
    try:
        for host, urls in ((getattr(page, "_rz_tile_stats", None) or {}).get("aus") or {}).items():
            if urls:
                teile.append((_i18n.t_aktiv("szene.kartendienst", "Kartendienst {name}").replace("{name}", str(host)), len(urls)))
    except Exception:
        pass
    if not teile:
        return ""
    vorlage = _i18n.t_aktiv("szene.kacheln_fehlen", "⚠️ {dienst} antwortet nicht – {n} Kacheln fehlen, es geht weiter")
    return " · " + "; ".join(vorlage.replace("{dienst}", str(d)).replace("{n}", str(n)) for d, n in teile)


def _stats_json(stats) -> str:
    return json.dumps(stats, default=lambda o: len(o) if isinstance(o, (set, frozenset)) else str(o))


def _grob_nach_fein(n: int) -> list:
    """Halte-Reihenfolge fürs Vorwärmen: erst Anfang/Ende, dann Mitte, Viertel, Achtel …
    (29.09.2026). Jeder Anfang der Liste deckt das ganze Video grob ab — ein früher Abbruch
    oder das Zeitbudget lassen so keine späten Abschnitte kalt. Vorher liefen die Halte der
    Reihe nach; die ersten 12 lagen alle im (schon geladenen) Intro, und das „früh beendet"
    griff, obwohl die eigentliche Strecke noch gar nicht vorgewärmt war."""
    if n <= 0:
        return []
    if n == 1:
        return [0]
    raus, gesehen = [0, n - 1], {0, n - 1}
    schritt = n - 1
    while len(raus) < n and schritt > 1:
        schritt = schritt / 2.0
        k = schritt
        while k < n - 1:
            i = int(round(k))
            if i not in gesehen:
                gesehen.add(i); raus.append(i)
            k += 2 * schritt
    raus += [i for i in range(n) if i not in gesehen]
    return raus


def _warte_zeile(letzte, laenge: int = 320) -> str:
    """25.09.2026 — Warte-Zustand fürs Log. Vorher `json.dumps(…)[:240]`: der lange
    GPX-Pfad (mit Emoji als \\u-Folgen) stand vorn und schnitt genau die Felder ab, an
    denen es hing (pending, modal, fitBase, schilderLaden). Jetzt: `ok` und die kurzen
    Felder zuerst, lange Texte (gpx, body, err) gekürzt ans Ende, Umlaute lesbar."""
    if not isinstance(letzte, dict):
        return json.dumps(letzte, ensure_ascii=False)[:laenge]
    lang = ("gpx", "body", "err", "grund")
    kurz = {k: v for k, v in letzte.items() if k not in lang}
    for k in lang:
        if k in letzte:
            v = letzte[k]
            kurz[k] = ("…" + v[-60:]) if isinstance(v, str) and len(v) > 60 else v
    return json.dumps(kurz, ensure_ascii=False)[:laenge]


async def _warte_auf(page, js: str, timeout_s: float, was: str, is_cancelled=None, intervall: float = 0.25):
    t0 = time.time()
    letzte = None
    naechster_log = t0 + 20
    while time.time() - t0 < timeout_s:
        if time.time() > naechster_log:
            naechster_log = time.time() + 20
            _log.info("Szene: warte auf %s … zuletzt %s", was, _warte_zeile(letzte))
        if is_cancelled and is_cancelled():
            raise A.RenderCancelled()
        try:
            letzte = await page.evaluate(js)
        except Exception as e:      # noqa: BLE001
            letzte = {"err": str(e)[:200]}
        if isinstance(letzte, dict) and letzte.get("ok"):
            return letzte
        if letzte is True:
            return letzte
        await asyncio.sleep(intervall)
    raise RuntimeError(f"Szene: Warten auf {was} abgebrochen nach {timeout_s:.0f}s — zuletzt {_warte_zeile(letzte, 400)}")


#: 13.11.2026 — Start des Probelaufs (Kamera-Ausweichkurve, Geländehöhen der ruhigen Kamera): abbrechen erst, wenn sich so
#: lange NICHTS mehr bewegt (vorher feste 120 s — über SSH/langsames Netz reichte das nicht, und die Meldung sagte nur
#: „{"ok": false}“), höchstens aber PROBELAUF_MAX_S insgesamt.
PROBELAUF_STILL_S = 180
PROBELAUF_MAX_S = 1200

_PROBELAUF_JS = """() => ({ ok: !!(window.__rzPreviewStep && window.__rzPreviewStep.ready),
  phase: window.__rzStartPhase || null, schritt: !!window.__rzPreviewStep })"""


def _probelauf_text(ph) -> str:
    """Woran der Probelauf gerade wartet, in Worten (Fortschritt + Fehlermeldung)."""
    if not isinstance(ph, dict) or not ph.get("was"):
        return _i18n.t_aktiv("szene.start_unbekannt", "Vorbereitung startet")
    was = ph.get("was")
    if was == "ausweichen":
        n, f, x = int(ph.get("kacheln") or 0), int(ph.get("fertig") or 0), int(ph.get("fehler") or 0)
        t = _i18n.t_aktiv("szene.start_ausweichen", "Kamera-Ausweichen: Geländekacheln {f} von {n}").replace("{f}", str(f)).replace("{n}", str(n))
        return t + (_i18n.t_aktiv("szene.start_fehler", " ({x} nicht geladen)").replace("{x}", str(x)) if x else "")
    if was == "gelaendehoehen":
        return _i18n.t_aktiv("szene.start_hoehen", "Geländehöhen für {n} Kamerapunkte laden").replace("{n}", str(ph.get("punkte") or "?"))
    if was == "kamera":
        return _i18n.t_aktiv("szene.start_kamera", "Kamerafahrt berechnen {f} von {n}").replace("{f}", str(ph.get("fertig") or 0)).replace("{n}", str(ph.get("punkte") or "?"))
    return str(was)


async def _warte_probelauf(page, is_cancelled=None, melden=None) -> dict:
    """Auf `__rzPreviewStep.ready` warten, mit Phase in Fortschritt und Protokoll (siehe PROBELAUF_STILL_S)."""
    t0 = time.time()
    t_bewegt = t0
    zeichen = None
    naechster_log = t0 + 20
    letzte = None
    while True:
        if is_cancelled and is_cancelled():
            raise A.RenderCancelled()
        try:
            letzte = await page.evaluate(_PROBELAUF_JS)
        except Exception as e:      # noqa: BLE001
            letzte = {"err": str(e)[:200]}
        jetzt = time.time()
        if isinstance(letzte, dict) and letzte.get("ok"):
            if jetzt - t0 > 10:
                _log.info("Szene: Probelauf bereit nach %.0f s", jetzt - t0)
            return letzte
        ph = letzte.get("phase") if isinstance(letzte, dict) else None
        z = json.dumps(ph, sort_keys=True, default=str)
        if z != zeichen:
            zeichen, t_bewegt = z, jetzt
        text = _probelauf_text(ph)
        if jetzt > naechster_log:
            naechster_log = jetzt + 20
            _log.info("Szene: warte auf Probelauf-Start (%.0f s) — %s · %s", jetzt - t0, text, _warte_zeile(letzte, 300))
            if melden:
                try: melden(0.05, _i18n.t_aktiv("szene.probelauf", "Szene: Probelauf im Schrittmodus …") + f" {text} · {jetzt - t0:.0f} s")
                except Exception: pass   # noqa: E701
        if jetzt - t_bewegt > PROBELAUF_STILL_S or jetzt - t0 > PROBELAUF_MAX_S:
            raise RuntimeError(_i18n.t_aktiv("szene.err_probelauf", "Szene: Probelauf startet nicht — hängt bei: {was} (seit {s} s ohne Fortschritt, insgesamt {t} s)")
                               .replace("{was}", text).replace("{s}", f"{jetzt - t_bewegt:.0f}").replace("{t}", f"{jetzt - t0:.0f}")
                               + f" — {_warte_zeile(letzte, 400)}")
        await asyncio.sleep(0.25)


def _warte_grund(b) -> str:
    """25.09.2026 — woran die Bereitschaft (window.__rzAnimBereit) gerade hängt, in Worten.
    Vorher stand in der App minutenlang nur „Szene: Projekt öffnen …" (Klicktest AN-12/13)."""
    if not isinstance(b, dict):
        return _i18n.t_aktiv("szene.g_seite_still", "Seite antwortet nicht")
    if b.get("err"):
        return _i18n.t_aktiv("szene.g_seitenfehler", "Fehler in der Seite: ") + str(b.get("err"))[:80]
    if b.get("grund") == "kein Animator":
        return _i18n.t_aktiv("szene.g_kein_animator", "Animator öffnet nicht (Modul {modul})").replace("{modul}", str(b.get('mod') or '?'))
    if not b.get("map"):
        return _i18n.t_aktiv("szene.g_karte", "Karte wird angelegt")
    if not b.get("style"):
        return _i18n.t_aktiv("szene.g_stil", "Kartenstil lädt")
    if (b.get("coords") or 0) < 2:
        return _i18n.t_aktiv("szene.g_track", "Track lädt")
    if b.get("pending"):
        return _i18n.t_aktiv("szene.g_touren", "Touren werden übernommen")
    if b.get("modal"):
        return _i18n.t_aktiv("szene.g_modal", "Lade-Fenster offen")
    if b.get("route") is False:
        return _i18n.t_aktiv("szene.g_route", "Routen-GPX lädt")
    if b.get("lb") is False:   # 19.10.2026 — Laufpunkt „Symbol nach Aktivität“ wartet auf das Logbuch
        return _i18n.t_aktiv("szene.g_logbuch", "Logbuch wird gelesen")
    if not b.get("tiles"):
        return _i18n.t_aktiv("szene.g_kacheln", "Kartenkacheln laden")
    if b.get("fitBase") is None:
        return _i18n.t_aktiv("szene.g_ausschnitt", "Kartenausschnitt noch nicht berechnet")
    n = b.get("schilderLaden") or 0
    if n > 0:
        return _i18n.t_aktiv("szene.g_schilder", "{n} Schild-Bilder laden").replace("{n}", str(n))
    return _i18n.t_aktiv("szene.g_nicht_bereit", "noch nicht bereit")


def _nur_noch(b, feld: str) -> bool:
    """Steht alles bereit bis auf `feld` (fitBase / schilderLaden)?"""
    if not isinstance(b, dict) or b.get("grund") or b.get("err"):
        return False
    basis = (b.get("map") and b.get("style") and b.get("tiles") and (b.get("coords") or 0) >= 2
             and not b.get("pending") and not b.get("modal") and b.get("route") is not False)
    if not basis:
        return False
    if feld == "fitBase":
        return b.get("fitBase") is None
    return b.get("fitBase") is not None and (b.get("schilderLaden") or 0) > 0


async def _warte_bereit(page, js: str, timeout_s: float, was: str, is_cancelled, emit, fortschritt: float, text: str):
    """25.09.2026 (Klicktest AN-12/13) — Warten auf den bereiten Animator, aber nicht mehr
    blind. Der Grund steht im Fortschritt der App, und zwei Hänger lösen sich selbst:

    - Kartenausschnitt (fitBase) fehlt, sonst alles da: nach 15 s einmal ausdrücklich
      berechnen lassen (window.__rzAnimFit); bleibt er aus, nach 60 s mit verständlicher
      Meldung abbrechen statt vier Minuten bei 4 % zu stehen.
    - Nur noch Schild-Bilder fehlen: nach 30 s ohne sie weiter (Log-Warnung). Ein Bild,
      das nicht lädt, soll nicht das ganze Video verhindern; das Schild zeichnet sich, sobald
      sein Bild doch noch kommt, sonst ohne Bild.
    """
    t0 = time.time()
    naechster_log = t0 + 20
    letzte = None
    grund_alt = None
    angestossen = False
    schilder_frei = False
    fit_seit = None
    while True:
        if is_cancelled and is_cancelled():
            raise A.RenderCancelled()
        try:
            letzte = await page.evaluate(js)
        except Exception as e:      # noqa: BLE001
            letzte = {"err": str(e)[:200]}
        if isinstance(letzte, dict) and letzte.get("ok"):
            return letzte
        # 21.10.2026 (Nutzer-Log: 240 s „Track lädt“) — das Archiv konnte das Projekt nicht öffnen (Tour-Datei fehlt …):
        # sofort mit diesem Grund abbrechen statt vier Minuten zu warten
        if isinstance(letzte, dict) and letzte.get("oeffnen_fehler"):
            raise RuntimeError(_i18n.t_aktiv("szene.err_projekt_oeffnen", "Projekt ließ sich nicht öffnen: ") + str(letzte["oeffnen_fehler"])[:300])
        dt = time.time() - t0
        # … und der Animator steht ohne jede Tour da (kein GPX, keine Etappe, nichts lädt): nach 60 s mit Klartext abbrechen
        if (dt > 60 and isinstance(letzte, dict) and letzte.get("map") and (letzte.get("coords") or 0) < 2 and not letzte.get("gpx")
                and letzte.get("route") is not False and not letzte.get("pending") and not letzte.get("modal")):
            raise RuntimeError(_i18n.t_aktiv("szene.err_keine_tour", "Im Projekt ist keine Tour geladen — öffne das Projekt im Archiv "
                                             "und prüfe, ob die Tour-Datei noch da ist."))
        grund = _warte_grund(letzte)
        if dt > 4 and grund != grund_alt:
            grund_alt = grund
            emit(fortschritt, f"{text} ({grund})")
        if time.time() > naechster_log:
            naechster_log = time.time() + 20
            _log.info("Szene: warte auf %s (%s, %.0f s) … zuletzt %s", was, grund, dt, _warte_zeile(letzte))
        if _nur_noch(letzte, "fitBase"):
            fit_seit = fit_seit or time.time()
            if not angestossen and time.time() - fit_seit > 15:
                angestossen = True
                try:
                    z = await page.evaluate("() => (window.__rzAnimFit ? window.__rzAnimFit() : null)")
                except Exception as e:      # noqa: BLE001
                    z = f"Fehler {e}"
                _log.warning("Szene: Kartenausschnitt fehlte nach 15 s — neu berechnet (Zoom %s)", z)
            elif time.time() - fit_seit > 60:
                raise RuntimeError(_i18n.t_aktiv("szene.err_kein_ausschnitt",
                                       "Die Karte konnte keinen Ausschnitt für das Video berechnen "
                                       "(Vorschau-Fläche zu klein oder Track ohne Ausdehnung?)")
                                   + f" — {_warte_zeile(letzte, 300)}")
        else:
            fit_seit = None
        if not schilder_frei and dt > 30 and _nur_noch(letzte, "schilderLaden"):
            schilder_frei = True
            _log.warning("Szene: %s Schild-Bild(er) nach 30 s noch nicht geladen — Render läuft ohne "
                         "Warten weiter", letzte.get("schilderLaden"))
            try:
                await page.evaluate("() => { window.__rzSzeneSchilderNichtAbwarten = true; }")
            except Exception:      # noqa: BLE001
                pass
        if dt > timeout_s:
            raise RuntimeError(_i18n.t_aktiv("szene.err_zeitgrenze", "Nach {s} s nicht bereit: ").replace("{s}", f"{timeout_s:.0f}")
                               + f"{grund} ({was}) — {_warte_zeile(letzte, 300)}")
        await asyncio.sleep(0.5)


async def _startfehler_pruefen(page) -> None:
    """19.10.2026: Steht der Startfehler-Schirm der Oberfläche (`#rz-start-error`), geriete er in jedes Bild des
    Videos. Dann abbrechen, mit dem Text aus `__rzStartErrors`."""
    texte = await page.evaluate(
        "() => document.getElementById('rz-start-error') ? (window.__rzStartErrors || []).map(String) : null")
    if texte is not None:
        raise RuntimeError(_i18n.t_aktiv("szene.err_startfehler", "Die Oberfläche meldet einen Startfehler: ")
                           + (" / ".join(texte)[:300] or "ohne Text"))


async def _seite_vorbereiten(p, cfg, api, projekt_id: str, is_cancelled, emit, params=None, modul: Optional[str] = None):
    """Chromium starten, App laden, Projekt öffnen, Render-Modus. Liefert (browser, page, dsf, ss)."""
    t_pw = time.time()
    browser = await p.chromium.launch(
        headless=True,
        args=["--use-angle=default", "--enable-webgl", "--ignore-gpu-blocklist", "--disable-gpu-sandbox",
              "--disable-background-networking", "--disable-features=MediaRouter,DialMediaRouteProvider",
              "--no-first-run", "--no-default-browser-check", "--allow-file-access-from-files"],
    )
    _log.info("Szene: Chromium gestartet in %.1fs", time.time() - t_pw)
    # Video = Vorschau hochaufgelöst: Fenster in CSS-px GENAU so groß wie der Vorschau-
    # Viewport in der App (params.szene_vorschau_w/h), device_scale_factor = Video / Vorschau.
    # Damit sind Linien, Schilder, Beschriftungen, Overlays, Zoom exakt die der Vorschau —
    # ohne Umrechnung (kein Zoom-Versatz, kein Größenfaktor). SSAA wie bisher obendrauf.
    ss = A._render_ss(cfg.width, cfg.height, bool(getattr(cfg, "hohe_qualitaet", False)))
    pw = int((params or {}).get("szene_vorschau_w") or 0); ph = int((params or {}).get("szene_vorschau_h") or 0)
    if pw < 200 or ph < 100:
        pw = max(1, int(round(cfg.width / A._render_dsf(cfg.width, cfg.height)))); ph = max(1, int(round(cfg.height / A._render_dsf(cfg.width, cfg.height))))
        _log.warning("Szene: keine Vorschau-Größe übergeben — nehme %dx%d CSS", pw, ph)
    # 25.09.2026 (Marc, nach Klicktest AN-12/13) — Mindestbreite: bei einem kleinen App-Fenster
    # (Vorschau 347 px) wurde das Video zur groben Vergrößerung der Mini-Vorschau — Linien,
    # Schilder und Quellenzeile klobig. Unter SZENE_MIN_BREITE rendert die Szene breiter und
    # verschiebt den Zoom um denselben Faktor (zoomShift), damit der Ausschnitt gleich bleibt;
    # alles in CSS-px (Linien, Schrift) wirkt dann feiner als in der Mini-Vorschau.
    vorschau_w = pw
    if pw < SZENE_MIN_BREITE <= cfg.width:
        pw = SZENE_MIN_BREITE
        _log.info("Szene: Vorschau nur %d px breit — rendere mit %d px (Zoom +%.2f)", vorschau_w, pw, math.log2(pw / vorschau_w))
    # 16.12.2026 (Nutzer-Meldung: Video weicher als die Vorschau, Vorschau 796×448 auf 250 %-Laptop) — glatte
    # Größe: Breite auf ein Vielfaches der kleinsten ganzzahligen Seitenverhältnis-Einheit (16:9 → 16), dann ist
    # die Höhe ganzzahlig und Breite × Pixelmaß genau die Videogröße. Der kleine Ausschnitt-Versatz läuft über zoomShift.
    pw = glatte_breite(pw, cfg.width, cfg.height)
    zoom_shift = math.log2(pw / vorschau_w) if vorschau_w > 0 else 0.0
    # Seitenverhältnis exakt wie das Video (Letterbox-Rundung der Vorschau ausgleichen)
    ph = max(1, int(round(pw * cfg.height / cfg.width)))
    dsf = cfg.width / pw
    vp_w, vp_h = pw, ph
    # Chromium führt das Pixelmaß in einfacher Genauigkeit; abgerundet ergab 796 × 2,41206 = 1919,99997 → Karten-
    # Zeichenfläche 1919 px, und die ganze Karte wurde weich auf 1920 gezogen. Deshalb den nächsten float32-Wert ≥ exakt.
    dsf_chromium = pixelmass_aufgerundet(cfg.width * ss / pw)
    _log.info("Szene: Viewport %dx%d CSS (Vorschau %dx%d) · DSF %.3f · SSAA %.2f · Ausgabe %dx%d", vp_w, vp_h, vorschau_w,
              int((params or {}).get("szene_vorschau_h") or 0), dsf, ss, cfg.width, cfg.height)
    page = await browser.new_page(viewport={"width": vp_w, "height": vp_h}, device_scale_factor=dsf_chromium)
    fehler: list[str] = []
    page.on("pageerror", lambda e: fehler.append(str(e)[:300]))
    page.on("console", lambda m: _log.info("Szene page.console [%s] %s", m.type, m.text[:300]) if m.type in ("error", "warning") and "GPU stall" not in m.text and "Fog" not in m.text else None)
    await page.expose_function("rzBridge", _bridge_factory(api))
    # „Karte glätten" wie im klassischen Render: nur mit SSAA (4K), CSS-Blur auf der Karten-Canvas.
    # (nur beim 4K-Supersampling — „Höchste Qualität" glättet über die doppelte Auflösung, ohne Weichzeichner)
    # 20.12.2026 — nur bei Luftbild-Karten (A.karte_glaetten_px); OpenStreetMap & Co. wurden in 4K sonst weich
    blur_css = A.karte_glaetten_px(cfg) / dsf
    # Zoom-Versatz Vorschau → Video: Keyframes/manuelle Kamera/static_zoom sind im Zoom
    # der VORSCHAU gespeichert (kleinerer Viewport). Wie im klassischen Render:
    # abs_shift = zoom_correction (UI: log2(rw / Vorschau-Breite)) − log2(dsf).
    mode = {"w": vp_w, "h": vp_h, "fps": cfg.fps, "width": cfg.width, "height": cfg.height, "blur": round(blur_css, 3),
            "zoomShift": round(zoom_shift, 4),
            # 30.09.2026 — Kacheldichte (params.kachel_stufen oder RZ_KACHEL_STUFEN; None = Standard)
            # 16.12.2026 — ohne Vorgabe aus dem Pixelmaß Video ÷ Viewport OHNE Supersampling: „Höchste Qualität“ glättet
            # nur, sonst holte sie eine Kachelstufe feiner und die eingebrannte Kartenschrift wurde halb so groß.
            "kachelStufen": kachel_stufen(dsf, (params or {}).get("kachel_stufen", os.environ.get("RZ_KACHEL_STUFEN"))),
            # 07.09.2026 — Paint-Übergangsdauer im Render-Modus. 0 ms wäre 2× schneller, ließ aber auf
            # Gelände-Stilen (Fuji OSM, Teide Satellit) die Rasterkacheln beim Zoomen in ganzen
            # Abschnitten ungezeichnet (WYS mean_diff 22/17 statt 3/5; 60 ms genauso); 300 ms = MapLibre-
            # Standard ist korrekt. Ursache offen, RZ_TRANS_MS zum Messen.
            "transMs": int(os.environ.get("RZ_TRANS_MS", "300") or 0),
            "transparent": bool(getattr(cfg, "transparent_background", False) or getattr(cfg, "hintergrund_farbe", "")),
            # 01.12.2026 — „Ohne Karte“ einfarbig: Karte aus wie beim Alpha-Export, die Seite bekommt diese Farbe (deckend)
            "farbe": str(getattr(cfg, "hintergrund_farbe", "") or ""),
            # 26.10.2026 (für 3D-Werkzeuge) — transparenter Export ohne Spur und Laufpunkt: die zeichnet das 3D-Programm
            "ohneTrack": bool((params or {}).get("overlay_ohne_track")),
            # 27.10.2026 (`overlay-export --with-labels`) — Beschriftung der Karte bleibt im transparenten Export stehen
            "mitBeschriftung": bool((params or {}).get("overlay_mit_beschriftung")),
            # 29.10.2026 (`overlay-export --without-gradient`) — Verläufe oben/unten der Einblendungen weglassen
            "ohneVerlauf": bool((params or {}).get("overlay_ohne_verlauf"))}
    _keep = {k: True for k in (os.environ.get("RZ_KEEP") or "").split(",") if k}
    await page.add_init_script(_BRIDGE_JS.replace("__RZ_MODE__", json.dumps(mode)).replace("__RZ_KEEP__", json.dumps(_keep)))
    # 15.11.2026 — nach einer hängenden Bildaufnahme: Zeichenfläche wie vor 0.9.861 begrenzen (ui/js/util.js rzRenderMaxCanvas).
    # Das Bildschirmfoto bleibt gleich groß (Pixelfaktor unverändert), nur die Karte zeichnet mit weniger Pixeln.
    if getattr(cfg, "_rz_kante_not", 0):
        await page.add_init_script(f"window.__rzRenderMaxKante = {int(cfg._rz_kante_not)};")
    emit(0.02, _i18n.t_aktiv("szene.app_laden", "Szene: App laden …"))
    await page.goto(f"file://{UI_INDEX.resolve()}", wait_until="domcontentloaded")
    # Kachel-Cache erst NACH dem Laden der Seite einhängen: die Routen-Abfangung
    # ließ das file://-Laden der App mit net::ERR_FAILED scheitern (06.09.2026).
    try:
        _tileproxy.stoerungen_zuruecksetzen()   # 30.09.2026 — Ausfälle je Render zählen
        page._rz_tile_stats = await A._install_tile_cache(page, cfg)
    except Exception as e:      # noqa: BLE001
        _log.warning("Szene: Kachel-Cache nicht installiert: %s", e)
    await _warte_auf(page, "() => ({ ok: !!(window.RZGPS_MODULES && window.switchMod && window.loadGlobalGpx) })", 30, "App-Start", is_cancelled)
    # 13.11.2026 — welche Grafik der Render-Browser hat (Kommandozeile über SSH: oft ohne Grafikkarte → Software)
    try:
        _gl = await page.evaluate("""() => { try { const g = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
          if (!g) return 'kein WebGL'; const e = g.getExtension('WEBGL_debug_renderer_info');
          return String(e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)); } catch (e) { return 'Fehler ' + e; } }""")
        _log.info("Szene: Grafik im Render-Browser: %s", _gl)
    except Exception as e:      # noqa: BLE001
        _log.info("Szene: Grafik im Render-Browser unbekannt (%s)", e)
    await page.wait_for_timeout(1500)
    emit(0.04, _i18n.t_aktiv("szene.projekt_oeffnen", "Szene: Projekt öffnen …"))
    await page.evaluate("() => { try { window.switchMod('library'); } catch (_) {} }")
    await _warte_auf(page, "() => ({ ok: typeof window.rzProjektOeffnen === 'function' })", 20, "Archiv", is_cancelled)
    # Projekte-Reiter zeigen: erst damit kennt das Archiv die Projektliste (haupt_pfad usw.)
    await page.evaluate("() => { const t = document.getElementById('lib-seg-projekte'); if (t) t.click(); }")
    await _warte_auf(page, f"() => ({{ ok: !!document.querySelector('[data-open={json.dumps(projekt_id)}]') }})", 30, "Projektkarte", is_cancelled)
    await page.wait_for_timeout(500)
    # 07.09.2026 — das Archiv öffnet direkt im gewünschten Modul (Animator, Reiseroute, Tour-Map)
    await page.evaluate(f"() => {{ window.rzProjektOeffnen({json.dumps(projekt_id)}, {json.dumps(modul or 'animator')}); }}")
    # Bereit = Animator hat Karte + Stil + Kacheln + Track, keine offene Übergabe, kein Lade-Modal.
    bereit_js = """() => { try { const b = window.__rzAnimBereit && window.__rzAnimBereit(); if (!b) return { ok: false, oeffnen_fehler: window.__rzProjektOeffnenFehler || null, grund: 'kein Animator', mod: (typeof activeMod !== 'undefined' ? activeMod : null), karte: !!window.__rzLetzteKarte, body: (document.body && document.body.innerText || '').slice(0, 160).replace(/\\s+/g, ' ') };
        const ok = b.map && b.style && b.tiles && b.coords >= 2 && !b.pending && !b.modal && b.fitBase != null && b.route !== false && b.flug !== false && b.fzBilder !== false && b.lb !== false && !(b.schilderLaden > 0 && !window.__rzSzeneSchilderNichtAbwarten); return Object.assign({ ok, oeffnen_fehler: ok ? null : (window.__rzProjektOeffnenFehler || null) }, b); } catch (e) { return { ok: false, err: String(e) }; } }"""
    info = await _warte_bereit(page, bereit_js, 240, "Projekt/Animator", is_cancelled, emit, 0.04, _i18n.t_aktiv("szene.projekt_oeffnen", "Szene: Projekt öffnen …"))
    _log.info("Szene: Animator bereit — %s", _warte_zeile(info))
    await _startfehler_pruefen(page)
    aktiv = await page.evaluate("() => (typeof activeMod !== 'undefined' ? activeMod : null)")
    if modul and modul != "animator" and aktiv != modul:
        # 07.09.2026 — Rückfall: falls das Archiv nicht im gewünschten Modul geöffnet hat
        # (Reiseroute und Tour-Map sind dasselbe Animator-Modul in anderem Modus), ausdrücklich
        # umschalten und auf die frische Bereitschaft der neuen Einhängung warten.
        emit(0.045, _i18n.t_aktiv("szene.modul", "Szene: Modul {modul} …").replace("{modul}", str(modul)))
        await page.evaluate(f"() => {{ window.__rzAnimBereit = null; window.switchMod({json.dumps(modul)}); }}")
        await _warte_auf(page, f"() => ({{ ok: (typeof activeMod !== 'undefined' && activeMod === {json.dumps(modul)}) && typeof window.__rzAnimBereit === 'function' }})", 60, f"Modul {modul}", is_cancelled)
        info = await _warte_bereit(page, bereit_js, 240, f"Modul {modul} bereit", is_cancelled, emit, 0.045, _i18n.t_aktiv("szene.modul", "Szene: Modul {modul} …").replace("{modul}", str(modul)))
        _log.info("Szene: %s bereit — %s", modul, _warte_zeile(info))
    # Nachladen (Gelände-Kacheln, Schilder-Bilder) kurz Zeit geben, dann Viewport prüfen.
    await page.wait_for_timeout(2500)
    vp = await page.evaluate("() => { const v = document.getElementById('anim-viewport'); const r = v && v.getBoundingClientRect(); return r ? { x: r.x, y: r.y, w: r.width, h: r.height, k: getComputedStyle(v).getPropertyValue('--rz-prev-k') } : null; }")
    _log.info("Szene: Viewport im Fenster %s", json.dumps(vp))
    if not vp or abs(vp["w"] - vp_w) > 2 or abs(vp["h"] - vp_h) > 2 or abs(vp["x"]) > 1 or abs(vp["y"]) > 1:
        raise RuntimeError(f"Szene: Viewport nicht bildfüllend ({json.dumps(vp)}, erwartet {vp_w}x{vp_h} bei 0,0)")
    # 16.12.2026 — Karten-Zeichenfläche muss genau Video × SSAA sein; ein Pixel weniger zieht die ganze Karte weich
    try:
        zf = await page.evaluate(_ZEICHENFLAECHE_JS)
        if zf:
            soll_w, soll_h = int(round(cfg.width * ss)), int(round(cfg.height * ss))
            passt = (zf[0], zf[1]) == (soll_w, soll_h)
            (_log.info if passt else _log.warning)("Szene: Karten-Zeichenfläche %dx%d (Soll %dx%d, Pixelmaß %s)%s", zf[0], zf[1],
                                                   soll_w, soll_h, zf[2], "" if passt else " — weicht ab, Karte wird umgerechnet")
    except Exception:      # noqa: BLE001
        pass
    if fehler:
        _log.warning("Szene: JS-Fehler beim Laden: %s", fehler[:3])
    return browser, page, dsf, ss


# 30.09.2026 (Marc: „das dauert immer noch ewig" — gemessen: kalt wartet jedes Bild ~280 ms auf Kacheln, der
# Server braucht je Kachel seine Zeit) — VORLÄUFER: eine zweite unsichtbare Seite mit demselben Projekt fährt der
# Bildschleife voraus und lässt an jeder Stelle die Karte ihre Kacheln laden (kein Bild). Beide Seiten teilen den
# Kachelspeicher (Weiche + Playwright-Route), die Bildschleife findet die Kacheln dann vor. Die Karte fordert
# genau an, was sie braucht (Neigung, Gelände, Pixeldichte) — keine eigene Kachelrechnung. Fehler im Vorläufer
# beenden nur den Vorläufer, nie den Render. RZ_VORLAEUFER=0 schaltet ab (Messen).
VORLAEUFER_SCHRITT = int(os.environ.get("RZ_VORLAEUFER_SCHRITT", "6"))   # Bilder zwischen zwei Halten (0,2 s bei 30 fps; 15 gemessen deutlich schlechter)
VORLAEUFER_VORSPRUNG = 300      # höchstens so viele Bilder voraus (10 s)
VORLAEUFER_MIN_VORSPRUNG = 12   # holt die Bildschleife auf, springt er so weit vor
# Nicht aufs vollständige Laden warten: es reicht, dass die Karte die Anfragen losschickt — Weiche und
# Playwright-Route holen und speichern die Kachel auch, wenn die Karte schon weitergesprungen ist.
_WARTE_VORLAEUFER_JS = _WARTE_BILD_JS.replace("setTimeout(on, 5000)", "setTimeout(on, " + os.environ.get("RZ_VORLAEUFER_MS", "500") + ")")


async def _vorlaeufer(p, cfg, api, projekt_id, params, modul, zustand, is_cancelled):
    """Fährt der Bildschleife voraus (zustand["bild"] = aktuelles Bild der Schleife, zustand["ende"] = Bildzahl)."""
    browser = None
    t0 = time.time(); halte = 0
    try:
        browser, page, _dsf, _ss = await _seite_vorbereiten(p, cfg, api, projekt_id, is_cancelled, lambda a, b: None, params, modul=modul)
        await page.evaluate("() => window.__rzPreviewRun()")
        await _warte_auf(page, "() => ({ ok: !!(window.__rzPreviewStep && window.__rzPreviewStep.ready) })", 120, "Vorläufer", is_cancelled)
        zustand["bereit"] = True
        _log.info("Szene: Vorläufer bereit nach %.1f s", time.time() - t0)
        pos = 0
        while not zustand.get("stop"):
            ende = int(zustand.get("ende") or 0)
            bild = int(zustand.get("bild") or 0)
            if pos >= ende:
                break
            if pos < bild + VORLAEUFER_MIN_VORSPRUNG:
                pos = bild + VORLAEUFER_MIN_VORSPRUNG
                continue
            if pos > bild + VORLAEUFER_VORSPRUNG:
                await asyncio.sleep(0.1)
                continue
            await page.evaluate(f"() => window.__rzPreviewStep.seek({pos / cfg.fps:.6f})")
            await page.evaluate(_WARTE_VORLAEUFER_JS)
            halte += 1
            if GC_BILDER > 0 and halte % max(1, GC_BILDER // VORLAEUFER_SCHRITT) == 0:
                await _speicher_aufraeumen(page)
            zustand["stand"] = pos
            pos += VORLAEUFER_SCHRITT
    except Exception as e:      # noqa: BLE001
        if not zustand.get("stop"):
            _log.warning("Szene: Vorläufer beendet: %s", str(e)[:200])
    finally:
        _log.info("Szene: Vorläufer: %d Halte in %.1f s", halte, time.time() - t0)
        if browser is not None:
            try: await browser.close()
            except Exception: pass


# 19.10.2026: Der Render-Browser wuchs je 100 Bilder um mehrere hundert MB, bis der Arbeitsspeicher ausging (lange Videos
# brachen ab). Kein Leck: die Seite erzeugt je Bild viel kurzlebigen Müll (Kacheln, Gelände, Gebäude), an dem nativer
# Speicher hängt; V8 räumt ihn erst spät weg, weil es den nativen Anteil kaum sieht. Ein voller GC alle GC_BILDER Bilder
# (Render-Seite und Vorläufer) hält den Speicher flach und kostet kaum Zeit. RZ_GC_BILDER=0 schaltet ihn ab (Messen).
GC_BILDER = int(os.environ.get("RZ_GC_BILDER") or 25)


async def _speicher_aufraeumen(page) -> bool:
    """Voller GC in der Seite über eine CDP-Sitzung (je Seite einmal angelegt). Fehler beenden nie den Render."""
    try:
        cdp = getattr(page, "_rz_cdp", None)
        if cdp is None:
            cdp = await page.context.new_cdp_session(page)
            page._rz_cdp = cdp
        await cdp.send("HeapProfiler.collectGarbage")
        return True
    except Exception as e:      # noqa: BLE001
        if not getattr(page, "_rz_gc_fehler", False):
            page._rz_gc_fehler = True
            _log.info("Szene: Speicher aufräumen nicht möglich: %s", str(e)[:160])
        return False


# 16.10.2026 (Windows-Log: „Page.evaluate: Connection closed while reading from the driver“ bei Bild 213 von 1050 — der
# Playwright-Treiber starb, das angefangene Video wurde gelöscht). ffmpeg läuft in unserem Prozess weiter; die Szene
# startet Treiber + Chromium neu und macht beim abgebrochenen Bild weiter. Jedes Bild entsteht per seek(t) aus seiner
# Zeit, nicht aus dem Bild davor — das Video läuft nahtlos weiter (Test test_render_neustart).
NEUSTARTS_MAX = 2
KANTE_NOT = 4096   # 15.11.2026 — Zeichenfläche nach hängender Bildaufnahme (so groß wie bis 0.9.860)
_WEG_MUSTER = ("connection closed", "target page, context or browser has been closed", "browser has been closed",
               "target crashed", "browser has disconnected", "target closed")
# Windows-Ausstiegscodes (NTSTATUS), die beim Treiber-Tod vorkommen — fürs Log, damit die Ursache lesbar ist
_WIN_CODES = {0xC0000005: "Zugriffsverletzung", 0xC0000409: "Notabbruch (oft Speichermangel)",
              0xC0000017: "kein Speicher mehr", 0xC00000FD: "Stapelüberlauf", 0xC000013A: "Abmelden/Strg+C",
              0xC0000142: "Start fehlgeschlagen (Ressourcen)", 1: "von außen beendet oder Fehler", 134: "abort (oft Speichermangel)"}


def _bild_haengt(e: BaseException) -> bool:
    """15.11.2026 (Nutzer-Meldung Windows: 4K, „Höchste Qualität“, H.265 — nach 383 von 1800 Bildern „Page.screenshot:
    Timeout 30000ms exceeded“, das Video nach 17 min weg): die Bildaufnahme kommt nicht zurück — die Grafik des
    Render-Browsers hängt. Die Seite selbst ist dabei nicht kaputt; ein frischer Browser macht weiter."""
    t = str(e).lower()
    return "screenshot" in t and "timeout" in t


class BildSchwarz(RuntimeError):
    """31.12.2026 — der Render-Browser liefert mitten im Video nur noch schwarze Bilder (Seite lebt, keine Fehlermeldung;
    gesehen bei drei Renders zugleich mit 2,6 GB freiem Speicher: 15 von 21 s schwarz, Render meldete „fertig“)."""


SCHWARZ_AB = 0.98      # Anteil schwarzer Bildpunkte, ab dem ein Bild als ausgefallen gilt


def _ploetzlich_schwarz(shot: bytes, letztes_gutes: int) -> bool:
    """Ist das Bild schwarz, obwohl das vorige es nicht war? Zuerst die Dateigröße (kostet nichts): ein schwarzes Bild ist
    viel kleiner als ein Kartenbild; nur dann wird es geöffnet und nachgemessen."""
    return letztes_gutes > 0 and len(shot) < 0.4 * letztes_gutes and A._frame_black_ratio(shot) >= SCHWARZ_AB


def _browser_weg(e: BaseException) -> bool:
    """Ist der Fehler „Treiber oder Browser nicht mehr da“ (→ Neustart), nicht ein Fehler in der Seite?"""
    if isinstance(e, A.RenderCancelled):
        return False
    t = str(e).lower()
    return any(m in t for m in _WEG_MUSTER) or _bild_haengt(e) or isinstance(e, BildSchwarz)


async def _treiber_ende(cm) -> str:
    """Wie der Playwright-Treiber (node) geendet hat: Ausstiegscode mit Deutung, oder dass er noch läuft."""
    try:
        proc = cm._connection._transport._proc
    except Exception:  # noqa: BLE001
        return "unbekannt"
    try:
        rc = proc.returncode
        if rc is None:
            try:
                rc = await asyncio.wait_for(proc.wait(), 5)
            except asyncio.TimeoutError:
                return f"läuft noch (pid {proc.pid}) — der Browser ist weg, nicht der Treiber"
        if rc < 0:
            import signal
            try: name = signal.Signals(-rc).name
            except Exception: name = "?"   # noqa: E701
            return f"durch Signal {-rc} ({name}) beendet"
        u = rc & 0xFFFFFFFF
        return f"Ausstiegscode {rc} (0x{u:08X}{', ' + _WIN_CODES[u] if u in _WIN_CODES else ''})"
    except Exception as e:  # noqa: BLE001
        return f"unbekannt ({e})"


# ── Kamera-Export (25.10.2026) ─────────────────────────────────────────────────────────────────────────────────────
# Marc: die Kamerafahrt eines Projekts Bild für Bild als Datei — für 3D-Programme wie Blender (gleiche
# Fahrt fotorealistisch) und später für After Effects/Nuke. Gelesen wird NUR, was die Szene für das Bild ohnehin stellt
# (module.js __rzKameraBild nach seek + denselben Wartepunkten wie das Video) — dieselbe Rechnung wie das Video, kein
# Nachbau. Format „rz-kamera/1“, Felder siehe docs/DEVELOPER.md.
KAMERA_FORMAT = "rz-kamera/1"


async def _kamera_bild(page, frame: int, t: float) -> dict:
    b = await page.evaluate("() => (window.__rzKameraBild ? window.__rzKameraBild() : null)") or {}
    return {"i": frame, "t_s": round(t, 6), **b}


def _kamera_hoehen(punkte: list, gpx_pfad: str) -> list:
    """Echte Höhen je Punkt der Animationsspur aus der GPX-Datei: je Punkt den nächsten Rohpunkt, in Trackrichtung ab dem
    zuletzt gefundenen gesucht (Hin- und Rückweg auf derselben Strecke bleiben getrennt)."""
    if not punkte or not gpx_pfad or all(p[2] is not None for p in punkte):
        return punkte
    try:
        from . import gpx as _gpx
        roh = _gpx.parse_gpx(gpx_pfad)[0]
    except Exception as e:  # noqa: BLE001
        _log.warning("Szene: Kamera-Export — Höhen aus %s nicht lesbar: %s", gpx_pfad, e)
        return punkte
    ab, raus = 0, []
    for p in punkte:
        if p[2] is not None:
            raus.append(p); continue
        bi, bd = -1, float("inf")
        for i in range(ab, min(len(roh), ab + 3000)):
            q = (roh[i].lon - p[0]) ** 2 + (roh[i].lat - p[1]) ** 2
            if q < bd:
                bd, bi = q, i
            if q == 0:
                break
        if bi >= 0:
            ab = bi
        raus.append([p[0], p[1], (round(float(roh[bi].ele), 2) if bi >= 0 and roh[bi].ele is not None else None)])
    return raus


def _kamera_schreiben(ziel: str, cfg, projekt_id: str, kopf: dict, bilder: dict, total_frames: int) -> str:
    import datetime as _dt
    import sys as _sys
    kopf = kopf or {}
    kopf["punkte"] = _kamera_hoehen(kopf.get("punkte") or [], kopf.get("gpx") or "")
    # 27.10.2026 — weitere Touren (Schwarm, „Ganz zeigen“, Etappen) mit Höhen aus ihrer GPX-Datei
    touren = []
    for t in kopf.get("weitere_touren") or []:
        t = dict(t)
        t["punkte"] = _kamera_hoehen(t.get("punkte") or [], t.get("gpx") or "")
        touren.append(t)
    app = _sys.modules.get("app") or _sys.modules.get("__main__")
    daten = {
        "format": KAMERA_FORMAT,
        "projekt": {"id": (kopf.get("projekt") or {}).get("id") or projekt_id, "name": (kopf.get("projekt") or {}).get("name")},
        "erzeugt": _dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "app_version": getattr(app, "APP_VERSION", None),
        "fps": cfg.fps, "breite": cfg.width, "hoehe": cfg.height,
        "fov_v_grad": kopf.get("fov_v_grad"), "ueberhoehung": kopf.get("ueberhoehung"),
        "dauer_s": float(cfg.duration_s), "intro_s": float(getattr(cfg, "intro_s", 0) or 0), "hold_s": float(cfg.hold_s),
        "gesamt_s": round(total_frames / cfg.fps, 6), "bilder_anzahl": total_frames,
        "viewport_css": kopf.get("viewport_css"), "kartenstil": kopf.get("kartenstil"),
        "hinweise": {
            "hoehen": "track.punkte und bilder.zentrum_hoehe_m: echte Höhen (m ü. NN); zentrum_hoehe_ueberhoeht_m und "
                      "kamera[2] gelten in der Szene MIT Überhöhung (Faktor ueberhoehung) — für ein deckungsgleiches Bild "
                      "das Gelände in 3D um diesen Faktor überhöhen",
            "zoom": "Zoom bezieht sich auf viewport_css (Vorschau-Größe der Szene); Lage, Richtung und Neigung der Kamera "
                    "hängen davon nicht ab",
            "bearing": "Grad im Uhrzeigersinn ab Norden; pitch 0 = senkrecht nach unten",
            "weitere_touren": "je Bild touren_fortschritt[j] gehört zu weitere_touren[j]: [Punkt-Index des gezeichneten Endes "
                              "(-1 = noch nichts), Deckkraft-Faktor (0 = unsichtbar; mal stil.deckkraft), Breiten-Faktor "
                              "(mal stil.breite), Index des Laufpunkts oder null]. art: laufend = wächst mit, ganz = ganze "
                              "Strecke, ein-/ausgeblendet, etappe = weitere Etappe einer Reise",
            "haupt_bis": "bei einer Reise zeichnet die Hauptlinie nur track.punkte[0 … haupt_bis]; die übrigen Etappen "
                         "stehen in weitere_touren (art etappe)",
        },
        "track": {"punkte": kopf.get("punkte") or [], "trim": kopf.get("trim"), "linie": kopf.get("linie"),
                  "haupt_bis": kopf.get("haupt_bis")},
        "weitere_touren": touren,
        "bilder": [bilder[i] for i in sorted(bilder)],
    }
    Path(ziel).parent.mkdir(parents=True, exist_ok=True)
    Path(ziel).write_text(json.dumps(daten, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    _log.info("Szene: Kamera-Export %s — %d Bilder, %d Trackpunkte", ziel, len(bilder), len(daten["track"]["punkte"]))
    return ziel


async def kamera_export(cfg, *, api, projekt_id: str, ziel: str, params: Optional[dict] = None,
                        on_progress: Optional[Callable[[float, str], None]] = None,
                        is_cancelled: Optional[Callable[[], bool]] = None, modul: str = "animator") -> str:
    """Kamerafahrt Bild für Bild nach `ziel` (JSON, rz-kamera/1) — ohne Bild aufzunehmen und ohne Video. Wartet je Bild
    wie das Video (Karte bereit, Geländehöhen nachgeladen): mit Gelände hängt die Kamerahöhe an der Bodenhöhe im
    Mittelpunkt, nur so stimmen die Werte mit dem Video überein."""
    from playwright.async_api import async_playwright

    def emit(p: float, msg: str) -> None:
        if on_progress:
            try: on_progress(p, msg)
            except Exception: pass

    intro_frames = max(0, int(round(float(getattr(cfg, "intro_s", 0) or 0) * cfg.fps)))
    total_frames = intro_frames + max(1, int(round(cfg.duration_s * cfg.fps))) + int(round(cfg.hold_s * cfg.fps))
    bilder: dict = {}
    async with async_playwright() as p:
        browser, page, _dsf, _ss = await _seite_vorbereiten(p, cfg, api, projekt_id, is_cancelled, emit, params, modul=modul)
        try:
            await page.evaluate("() => window.__rzPreviewRun()")
            await _warte_probelauf(page, is_cancelled, emit)
            total_ms = float(await page.evaluate("() => window.__rzPreviewStep.totalMs"))
            total_frames = max(1, int(round(total_ms / 1000.0 * cfg.fps)))   # wie render_szene: die Vorschau bestimmt die Länge
            await page.evaluate("() => { window.__rzBildNr = 0; }")
            for frame in range(total_frames):
                if is_cancelled and is_cancelled():
                    raise A.RenderCancelled()
                t = frame / cfg.fps
                await page.evaluate(f"() => window.__rzPreviewStep.seek({t:.6f})")
                await page.evaluate(_WARTE_BILD_JS)
                await _gelaende_nachladen(page, 2)
                if frame == 0:
                    await _anfang_hoehe_ruhig(page, t)
                bilder[frame] = await _kamera_bild(page, frame, t)
                if frame % 10 == 0:
                    emit(0.05 + 0.9 * (frame + 1) / total_frames, f"Kamera {frame + 1} / {total_frames}")
            kopf = await page.evaluate("() => (window.__rzKameraKopf ? window.__rzKameraKopf() : null)")
        finally:
            try: await browser.close()
            except Exception: pass
    _kamera_schreiben(ziel, cfg, projekt_id, kopf, bilder, total_frames)
    emit(1.0, _i18n.t_aktiv("animator.progress.done", "Fertig."))
    return ziel


#: 29.10.2026 — welche automatischen Schilder als Höhepunkte gelten (module.js HL_ARTEN; „wegpunkte:<name>“ je GPX-Wegpunkt)
HL_ARTEN = ("hoechster", "steilste", "schnellste", "halbe")


def ist_highlight(schild: dict) -> bool:
    a = str((schild or {}).get("auto") or "")
    return a in HL_ARTEN or a.startswith("wegpunkte:")


_HL_SCHILDER_JS = r"""() => {
  const sg = window.__rzAnimSigns && window.__rzAnimSigns.spur, m = window.__rzLetzteKarte;
  if (!sg || !m || !sg.metas) return null;
  const liste = sg.list() || [], fc = m.__rzSignFC, raus = [];
  const HL = __HL__;
  for (const f of (fc && fc.features) || []) {
    const pr = f.properties || {}, s = liste[pr.signIdx];
    if (!s || f.id !== pr.signIdx) continue;   // nur das Haupt-Objekt (die Halt-Fassung eines Fotostopps hat eine andere id)
    const auto = String(s.auto || "");
    if (!(HL.includes(auto) || auto.startsWith("wegpunkte:"))) continue;
    let img = null; try { img = m.style.getImage(pr.imgId); } catch (_) {}
    if (!img || !img.data || !img.data.width) continue;
    const d = img.data.data; let bin = "";
    for (let i = 0; i < d.length; i += 0x8000) bin += String.fromCharCode.apply(null, d.subarray(i, i + 0x8000));
    raus.push({ id: f.id, auto, text: String(s.text || ""), lat: +s.lat, lon: +s.lon, anker: String(pr.iconAnchor || "bottom"), spitze: pr.spitze || [0, 0],
                zoomScale: !!pr.zoomScale, w: img.data.width, h: img.data.height, pr: img.pixelRatio || 1, rgba: btoa(bin) });
  }
  return { schilder: raus, skala: m.__rzSignSizeScale || 1, cssW: m.getCanvas().clientWidth };
}"""

# Je Bild: Deckkraft und Größenfaktor jedes Schilds — dieselbe Rechnung wie die Schild-Ebene (sign_draw.js
# rzSignApplyFrame), aber OHNE die Verdeckung durch unser Gelände (rzSignSicht): die rechnet das 3D-Programm selbst.
# Größe = Aufpoppen × Perspektive: MapLibre skaliert jedes Symbol im Shader mit perspective_ratio = clamp(0,5 + 0,5 ·
# Tiefe der Kartenmitte / Tiefe des Schildpunkts, 0, 4) (symbol_icon.vertex, auch bei icon-pitch-alignment viewport) —
# bei geneigter Kamera ist ein fernes Schild kleiner, ein nahes größer. Tiefe = Abstand entlang der Blickrichtung, aus
# MapLibres eigener Kamera (transform); Höhe des Schildpunkts = Geländehöhe × Überhöhung (arg.h).
_HL_BILDER_JS = r"""(arg) => {
  const sg = window.__rzAnimSigns.spur, P = window.__rzPopScale, D = window.__rzSignDeckkraft, out = [];
  const m = window.__rzLetzteKarte, MC = window.maplibregl && window.maplibregl.MercatorCoordinate;
  const anker = MC ? arg.ll.map((ll) => MC.fromLngLat(ll)) : [];
  const persp = () => {
    try {
      const p = m.getPitch() * Math.PI / 180, b = m.getBearing() * Math.PI / 180;
      if (!MC || p < 1e-4) return arg.ids.map(() => 1);
      // Kamera wie MapLibre selbst: Abstand cameraToCenterDistance hinter der Kartenmitte, die auf transform.elevation
      // liegt (rzMlCamRead fragt dafür die Geländekacheln — die sind beim Bündelsprung noch nicht da)
      const tr = m.transform, c = MC.fromLngLat(m.getCenter()), upm = c.meterInMercatorCoordinateUnits();
      const ws = 512 * Math.pow(2, m.getZoom()), tiefeMitte = tr.cameraToCenterDistance / (upm * ws);
      const hMitte = isFinite(+tr.elevation) ? +tr.elevation : 0;
      const f = [Math.sin(b) * Math.sin(p), -Math.cos(b) * Math.sin(p), -Math.cos(p)];
      return anker.map((a, i) => {
        const t = tiefeMitte + ((a.x - c.x) / upm) * f[0] + ((a.y - c.y) / upm) * f[1] + ((arg.h[i] || 0) - hMitte) * f[2];
        return t > 1e-6 ? Math.max(0, Math.min(4, 0.5 + 0.5 * tiefeMitte / t)) : 1;
      });
    } catch (_) { return arg.ids.map(() => 1); }
  };
  for (const t of arg.zeiten) {
    window.__rzPreviewStep.seek(t);
    const M = sg.anker(), metas = sg.metas() || [], pz = persp();
    out.push(arg.ids.map((id, i) => {
      const mk = metas[id] || {}, aS = mk.a_show == null ? -1 : mk.a_show, aH = mk.a_hide == null ? 2 : mk.a_hide;
      if (!(M >= aS && M <= aH)) return [0, 1];
      const op = Math.max(0, Math.min(1, D(mk, M)));
      let ps = 1;
      if (mk.popOut > 0 && M > aH - mk.popOut && M <= aH) ps = P((aH - M) / mk.popOut);
      else if (mk.pop > 0 && M >= aS && M < aS + mk.pop) ps = P((M - aS) / mk.pop);
      return [Math.round(op * 1000) / 1000, Math.round(ps * pz[i] * 1000) / 1000];
    }));
  }
  return out;
}"""

# Punkt im Schild-Bild, der auf dem Track-Punkt sitzt (wie icon-anchor der Schild-Ebene), als Anteil von Breite/Höhe
_HL_ANKER = {"bottom": (0.5, 1), "top": (0.5, 0), "left": (0, 0.5), "right": (1, 0.5), "center": (0.5, 0.5),
             "top-left": (0, 0), "top-right": (1, 0), "bottom-left": (0, 1), "bottom-right": (1, 1)}


async def highlights_export(cfg, *, api, projekt_id: str, ordner: str, params: Optional[dict] = None, ausgabe_h: int = 0,
                            on_progress: Optional[Callable[[float, str], None]] = None,
                            is_cancelled: Optional[Callable[[], bool]] = None, modul: str = "animator") -> dict:
    """29.10.2026 (für 3D-Programme, `gpsstudio highlights-export`) — die Höhepunkt-Schilder („Höchster Punkt“, „Steilste
    Stelle“ …, GPX-Wegpunkte) einzeln: je Schild ein transparentes PNG genau im Stil des Videos und in Videogröße, der
    Ankerpunkt im PNG, Ort und Höhe, und Bild für Bild Deckkraft und Aufpopp-Faktor. Das 3D-Programm hängt das Schild so
    an SEIN Gelände — mit unseren MapLibre-Höhen wanderte es dort gegen Boden und Linie. Ein Durchlauf der Szene ohne
    Bildaufnahme; `ausgabe_h` skaliert PNG und Ankerpunkt auf eine andere Videohöhe."""
    import base64
    from io import BytesIO
    from PIL import Image
    from playwright.async_api import async_playwright

    def emit(p: float, msg: str) -> None:
        if on_progress:
            try: on_progress(p, msg)
            except Exception: pass

    ziel = Path(ordner)
    ziel.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser, page, _dsf, _ss = await _seite_vorbereiten(p, cfg, api, projekt_id, is_cancelled, emit, params, modul=modul)
        try:
            await page.evaluate("() => window.__rzPreviewRun()")
            await _warte_probelauf(page, is_cancelled, emit)
            total_ms = float(await page.evaluate("() => window.__rzPreviewStep.totalMs"))
            total_frames = max(1, int(round(total_ms / 1000.0 * cfg.fps)))   # wie render_szene: die Vorschau bestimmt die Länge
            info = await page.evaluate(_HL_SCHILDER_JS.replace("__HL__", json.dumps(list(HL_ARTEN))))
            if not info:
                raise RuntimeError("signs not ready in the scene")
            schilder = info["schilder"]
            verlauf = {s["id"]: [] for s in schilder}
            ids = [s["id"] for s in schilder]
            hoehen = {}
            try:
                r = api.dem_hoehen([[s["lon"], s["lat"]] for s in schilder], 13) if schilder else {}
                if r and r.get("ok") and len(r.get("hoehen") or []) == len(schilder):
                    hoehen = {s["id"]: h for s, h in zip(schilder, r["hoehen"]) if h is not None}
            except Exception as e:  # noqa: BLE001
                _log.warning("Szene: Höhepunkte — Geländehöhen: %s", e)
            ueber = float(await page.evaluate("() => { const m = window.__rzLetzteKarte; const t = m && m.getTerrain && m.getTerrain(); return t ? (+t.exaggeration || 1) : 0; }") or 0)
            if ids:
                PAKET = 100
                for a in range(0, total_frames, PAKET):
                    if is_cancelled and is_cancelled():
                        raise A.RenderCancelled()
                    nrn = list(range(a, min(total_frames, a + PAKET)))
                    werte = await page.evaluate(_HL_BILDER_JS, {"ids": ids, "zeiten": [n / cfg.fps for n in nrn],
                                                                "ll": [[s["lon"], s["lat"]] for s in schilder],
                                                                "h": [float(hoehen.get(s["id"]) or 0) * ueber for s in schilder]})
                    for n, zeile in zip(nrn, werte):
                        for sid, (op, ps) in zip(ids, zeile):
                            verlauf[sid].append((n, op, ps))
                    emit(0.1 + 0.85 * nrn[-1] / total_frames, f"Schilder {nrn[-1] + 1} / {total_frames}")
                # die Karte lädt für den letzten Sprung noch Kacheln — fertig werden lassen, sonst laufen deren Antworten
                # nach dem Schließen ins Leere („TargetClosedError … never retrieved“ im Protokoll)
                await page.evaluate(_WARTE_BILD_JS)
        finally:
            try: await browser.close()
            except Exception: pass
    # Videopixel je Schild-Bildpunkt: Bild (pixelRatio) → CSS-px × Schildgröße → Video (Video/Vorschaubreite) → Ausgabehöhe
    css_w = float(info.get("cssW") or 0) or float(cfg.width)
    zu_video = cfg.width / css_w
    aus = (float(ausgabe_h) / cfg.height) if ausgabe_h else 1.0
    raus = []
    for k, s in enumerate(schilder):
        f = float(info.get("skala") or 1) * zu_video * aus / float(s["pr"] or 1)
        roh = Image.frombytes("RGBA", (int(s["w"]), int(s["h"])), base64.b64decode(s["rgba"]))
        bw, bh = max(1, round(s["w"] * f)), max(1, round(s["h"] * f))
        bild = roh.resize((bw, bh), Image.LANCZOS) if (bw, bh) != roh.size else roh
        art = "wegpunkt" if s["auto"].startswith("wegpunkte:") else s["auto"]
        png = ziel / f"highlight_{k + 1:02d}_{art}.png"
        buf = BytesIO(); bild.save(buf, "PNG"); png.write_bytes(buf.getvalue())
        ax, ay = _HL_ANKER.get(s["anker"], (0.5, 1))
        # 13.11.2026 — Ankerpunkt = Spitze (Nadel/Sprechblase), nicht der Bildrand: `spitze` ist der Versatz Bild → Geo-Punkt
        # in CSS-px (sign_draw.js rzDrawSign); im Bild liegt die Spitze also um diesen Betrag vor dem Bildrand-Anker
        sp = s.get("spitze") or [0, 0]
        k_px = float(s["pr"] or 1) * (bw / float(s["w"] or 1))
        sicht = [(n, op, ps) for n, op, ps in verlauf.get(s["id"], []) if op > 0]
        kurve = [[n, op, ps] for n, op, ps in sicht]   # Größe ändert sich mit der Perspektive je Bild
        h = hoehen.get(s["id"])
        e = {"kind": art, "text": s["text"], "lat": s["lat"], "lon": s["lon"],
             "ele_m": round(float(h), 1) if h is not None else None,
             "from_frame": sicht[0][0] if sicht else None, "to_frame": sicht[-1][0] if sicht else None,
             "png": str(png), "size_px": [bw, bh], "anchor_px": [round(ax * bw - float(sp[0]) * k_px, 1), round(ay * bh - float(sp[1]) * k_px, 1)], "curve": kurve}
        # Feldnamen wie in der Bitte der 3D-Seite (deutsch) zusätzlich
        e.update({"art": e["kind"], "ab_bild": e["from_frame"], "bis_bild": e["to_frame"], "anker_px": e["anchor_px"], "verlauf": kurve})
        raus.append(e)
    _log.info("Szene: Höhepunkte %s — %d Schilder, %d Bilder", ziel, len(raus), total_frames)
    emit(1.0, _i18n.t_aktiv("animator.progress.done", "Fertig."))
    return {"frames": total_frames, "highlights": raus}


#: 26.10.2026 — Pfade der zuletzt mit `params.nur_bilder` geschriebenen PNG (für die Kommandozeile)
NUR_PNG: list = []


def _png_schreiben(shot: bytes, ziel: str, w: int, h: int) -> str:
    """Aufnahme (Gerätepixel, ggf. mit Supersampling) als PNG in Videogröße, Alpha bleibt."""
    from io import BytesIO
    from PIL import Image
    im = Image.open(BytesIO(shot))
    im.load()
    if im.size != (int(w), int(h)):
        im = im.resize((int(w), int(h)), Image.LANCZOS)
    im.save(ziel, "PNG")
    return ziel


async def render_szene(cfg, *, api, projekt_id: str, params: Optional[dict] = None,
                       on_progress: Optional[Callable[[float, str], None]] = None,
                       on_preview: Optional[Callable[[str], None]] = None,
                       is_cancelled: Optional[Callable[[], bool]] = None,
                       modul: str = "animator") -> str:
    """Video über die gemeinsame Szene rendern (siehe Modul-Doku)."""
    from playwright.async_api import async_playwright

    def emit(p: float, msg: str) -> None:
        if on_progress:
            try: on_progress(p, msg)
            except Exception: pass

    intro_frames = max(0, int(round(float(getattr(cfg, "intro_s", 0) or 0) * cfg.fps)))
    anim_frames = max(1, int(round(cfg.duration_s * cfg.fps)))
    hold_frames = int(round(cfg.hold_s * cfg.fps))
    total_frames = intro_frames + anim_frames + hold_frames
    _log.info("Szene-Render: Projekt %s · %d Bilder @ %d fps (%s+%s+%s s) · %dx%d · %s",
              projekt_id, total_frames, cfg.fps, getattr(cfg, "intro_s", 0), cfg.duration_s, cfg.hold_s,
              cfg.width, cfg.height, cfg.codec)

    _vl_an = os.environ.get("RZ_VORLAEUFER", "1") != "0" and not getattr(cfg, "transparent_background", False) and not getattr(cfg, "hintergrund_farbe", "")   # ohne Karte: keine Kacheln
    # 29.10.2026 (`project-render --frames/--thumbs`) — einzelne Bilder: kein Vorläufer, kein Vorwärmen (beide laden Kacheln
    # für den ganzen Film), die Schleife endet nach dem letzten gewünschten Bild
    _einzeln = bool((params or {}).get("nur_bilder") or (params or {}).get("nur_bilder_anzahl"))
    _vl_an = _vl_an and not _einzeln
    _kam_ziel = str((params or {}).get("kamera_export") or "")   # 25.10.2026 — Kamera beim Rendern mitschreiben
    _kam_bilder: dict = {}
    _vl = {"bild": 0, "ende": total_frames, "stop": False, "stand": 0, "bereit": False}
    # 16.10.2026 — eine „Sitzung“ = Playwright-Treiber + Render-Seite + Vorläufer. Stirbt der Treiber oder der Browser
    # mitten im Render, wird sie ersetzt (siehe NEUSTARTS_MAX); ffmpeg läuft unterdessen weiter.
    sitz = {"cm": None, "p": None, "browser": None, "page": None, "vl_task": None}

    async def _sitzung_beenden():
        _vl["stop"] = True
        if sitz["vl_task"] is not None:
            try: await asyncio.wait_for(sitz["vl_task"], 15)
            except BaseException: pass
        if sitz["browser"] is not None:
            try: await asyncio.wait_for(sitz["browser"].close(), 15)
            except BaseException: pass
        if sitz["p"] is not None:
            try: await asyncio.wait_for(sitz["p"].stop(), 15)
            except BaseException: pass
        sitz.update(cm=None, p=None, browser=None, page=None, vl_task=None)

    async def _sitzung_starten(melden):
        sitz["cm"] = async_playwright()
        sitz["p"] = p = await sitz["cm"].start()
        _vl["stop"] = False; _vl["bereit"] = False
        sitz["vl_task"] = asyncio.create_task(_vorlaeufer(p, cfg, api, projekt_id, params, modul, _vl, is_cancelled)) if _vl_an else None
        browser, page, _dsf, _ss = await _seite_vorbereiten(p, cfg, api, projekt_id, is_cancelled, melden, params, modul=modul)
        sitz["browser"], sitz["page"] = browser, page
        melden(0.05, _i18n.t_aktiv("szene.probelauf", "Szene: Probelauf im Schrittmodus …"))
        await page.evaluate("() => window.__rzPreviewRun()")
        await _warte_probelauf(page, is_cancelled, melden)
        if os.environ.get("RZ_SEITE_JS"):
            await page.evaluate(os.environ["RZ_SEITE_JS"])
        return page

    _log.info("Szene: Arbeitsspeicher %s", _logger.arbeitsspeicher_label() or "unbekannt")
    try:
        page = await _sitzung_starten(emit)
        # ⚠️ 09.09.2026 (Marc) — DIE VORSCHAU BESTIMMT DIE LÄNGE, und zwar wirklich.
        # Hier stand dieser Satz bisher nur als Warnung im Log, gerechnet wurde
        # weiter mit `duration_s` aus den Einstellungen. Bei einer Etappenfolge
        # kommen die Übergänge aber ZUSÄTZLICH zur eingestellten Dauer: gemessen
        # 8,00 s Video gegen 11,00 s Vorschau — die letzten drei Sekunden fehlten
        # schlicht. Zwei Quellen für eine Zahl, dieselbe Sorte Riss wie beim
        # Zeitplan der Etappen.
        total_ms = float(await page.evaluate("() => window.__rzPreviewStep.totalMs"))
        erwartet_ms = total_frames / cfg.fps * 1000
        aus_vorschau = max(1, int(round(total_ms / 1000.0 * cfg.fps)))
        if aus_vorschau != total_frames:
            _log.info("Szene: Länge kommt aus der Vorschau — %d statt %d Bildern "
                      "(%.2f s statt %.2f s)", aus_vorschau, total_frames,
                      total_ms / 1000.0, erwartet_ms / 1000.0)
            total_frames = aus_vorschau
        _vl["ende"] = total_frames
        # 03.10.2026 Prüfstand (Häuser-Flimmern): RZ_TEILSTUECK="ab,bis,schritte_je_s" rendert nur dieses
        # Stück in feinen Zeitschritten; RZ_SEITE_JS wird vorher einmal in der Seite ausgeführt (Hypothese an/aus).
        _teil = [float(x) for x in (os.environ.get("RZ_TEILSTUECK") or "").split(",") if x.strip()]
        if len(_teil) == 3:
            total_frames = max(1, int(round((_teil[1] - _teil[0]) * _teil[2])))
            _vl["ende"] = total_frames
        # 08.09.2026 - Kacheln vorwaermen (wie der klassische Pfad seit v0.9.19 ueber
        # window.prewarmTiles): N Haltepunkte ueber die Zeitachse, je einmal auf idle
        # warten. Die Karte holt die Kacheln je Halt gebuendelt und parallel; ohne das
        # wartet die Bildschleife bei jedem Bild einzeln auf Nachzuegler. Marcs 4K-Lauf
        # vom 08.09.: 1826 Fehlgriffe im Zwischenspeicher, 2,1 s je Bild gegen 0,75 s
        # warm. RZ_VORWAERMEN=0 schaltet es ab (Pruefstand).
        # Dichte: rund 6 Haltepunkte je Sekunde Video, mindestens 12, hoechstens 200.
        # Kalt gemessen (Masca, 4 s, 4K): ohne 2336 ms/Bild, 24 Halte 1703, 48 Halte 1611.
        _vw_std = max(12, min(200, round(total_frames / max(1, cfg.fps) * 6)))
        # 30.09.2026 — mit Vorläufer entfällt das Vorwärmen vor dem ersten Bild: er lädt ohnehin voraus,
        # die Bildschleife startet sofort (RZ_VORWAERMEN erzwingt es weiterhin).
        _vorwaermen = int(os.environ.get("RZ_VORWAERMEN", "0" if (sitz["vl_task"] is not None or _einzeln) else str(_vw_std)) or 0)
        if _vorwaermen > 1:
            _t_vw = time.time()
            emit(0.05, _i18n.t_aktiv("szene.vorwaermen", "Szene: Kacheln vorwärmen ({n}) …").replace("{n}", str(_vorwaermen)))
            # 08.09.2026 — Ist alles schon da, ist jeder weitere Halt verschenkte
            # Zeit (Marcs zweiter Masca-Lauf: 90 s Vorwaermen, kaum noch Ertrag).
            # Gemessen wird die WARTEZEIT je Halt, die `_WARTE_BILD_JS` zurueckgibt,
            # nicht der Kachel-Zaehler: rund die Haelfte der Fehlgriffe wird nie
            # abgelegt (Dienste ohne brauchbare Antwort), der Zaehler bliebe also
            # auch bei warmem Speicher hoch — gemessen 295 „neue" Kacheln in einem
            # Lauf, der zu 92 Prozent aus Treffern bestand.
            _warten = []
            _halte = 0
            # 29.09.2026 (Marc: „Kacheln vorwärmen dauert immer ziemlich lange … dann hängt's bei mir"):
            # grob → fein, höchstens 2,5 s je Halt, Zeitbudget (Standard 45 s, RZ_VORWAERMEN_S),
            # Fortschritt je Halt sichtbar.
            _budget_s = float(os.environ.get("RZ_VORWAERMEN_S", "45") or 45)
            _txt = _i18n.t_aktiv("szene.vorwaermen_n", "Szene: Kacheln vorwärmen {i} von {n} …")
            for _i in _grob_nach_fein(_vorwaermen):
                if is_cancelled and is_cancelled():
                    raise A.RenderCancelled()
                # 12.10.2026 (Suite: 24,2 s bei 20 s Budget) — keinen Halt mehr anfangen, der nicht mehr ins Budget
                # passt: ein Halt wartet bis 2,5 s, dazu das Springen der Karte
                if time.time() - _t_vw > _budget_s - 2.5:
                    _log.info("Szene: Vorwärmen nach Zeitbudget %.0f s beendet (%d von %d)", _budget_s, _halte, _vorwaermen)
                    break
                _tv = (total_frames - 1) / cfg.fps * _i / (_vorwaermen - 1)
                await page.evaluate(f"() => window.__rzPreviewStep.seek({_tv:.6f})")
                _ms = await page.evaluate(_WARTE_VORWAERMEN_JS)
                _warten.append(float(_ms) if isinstance(_ms, (int, float)) else 0.0)
                _halte += 1
                emit(0.05, _txt.replace("{i}", str(_halte)).replace("{n}", str(_vorwaermen)) + _stoerung_hinweis(page))
                if _halte >= 12 and _halte % 6 == 0:
                    _letzte = sorted(_warten[-6:])[3]
                    # Schwelle aus Messungen (Masca, 4K): kalt wartet ein Halt
                    # 600 bis 900 ms, warm 380 bis 400 ms. Unter 500 ms ist nichts
                    # mehr zu holen — die verbleibende Wartezeit ist MapLibres
                    # eigenes Nachzeichnen, nicht das Laden von Kacheln.
                    if _letzte < 500:
                        _log.info("Szene: Vorwärmen früh beendet — Karte wartet nur noch %.0f ms je Halt (%d von %d)",
                                  _letzte, _halte, _vorwaermen)
                        break
            _mitte = sorted(_warten)[len(_warten) // 2] if _warten else 0.0
            _log.info("Szene: Kacheln vorgewärmt an %d von %d Haltepunkten in %.1fs (Warten je Halt im Mittel %.0f ms)",
                      _halte, _vorwaermen, time.time() - _t_vw, _mitte)
        # 08.09.2026 - Verkleinern uebernimmt ffmpeg (siehe _vf_args/_grab_frame).
        cfg.skalieren_in_ffmpeg = True
        # 26.10.2026 (`gpsstudio overlay-export --frames`) — nur diese Bilder (0-basiert wie `i` im
        # Kamera-Export) als PNG `<Ziel ohne Endung>_<nr>.png`, kein Video. Gesprungen wird trotzdem jedes Bild (Trägheit,
        # Schweif entstehen wie im Film), gewartet und aufgenommen nur bei den gewünschten.
        _nur = {int(x) for x in ((params or {}).get("nur_bilder") or []) if 0 <= int(x) < total_frames}
        # 29.10.2026 (`project-render --thumbs N`) — N Bilder gleichmäßig über den Film (erstes und letztes eingeschlossen)
        _anz = int((params or {}).get("nur_bilder_anzahl") or 0)
        if _anz > 0:
            _nur = {round(i * (total_frames - 1) / max(1, _anz - 1)) for i in range(min(_anz, total_frames))}
        _nur_max = max(_nur) if _nur else -1
        _nur_basis = str(Path(cfg.output_path).with_suffix(""))
        NUR_PNG.clear()
        _herkunft(cfg, api, projekt_id)
        mux = None if _nur else FrameMuxer(_ffmpeg_cmd(cfg), cfg.output_path, total_frames, log=_log, cancelled_cls=A.RenderCancelled)
        preview_every = max(1, cfg.fps // 10)
        # 30.09.2026 (Marc: „das Komoot-Video rendert so schnell, bei uns dauert es ewig") — wohin geht die
        # Zeit je Bild? Summen je Schritt, am Ende eine Logzeile „Szene: Zeit je Bild …".
        _z = {"seek": 0.0, "warten": 0.0, "greifen": 0.0, "schreiben": 0.0}
        # 01.10.2026 — Hänger zählen statt Gesamtzeit messen: ein Bild, das bis an die Grenze von
        # _WARTE_BILD_JS (5 s) auf die Karte wartet, ist der Fehler vom 30.09. (Kartendienst-Ausfall).
        # Die Gesamtzeit hängt an der Rechnerlast, diese Zahl nicht.
        _haenger, _warte_max = 0, 0.0
        _still_ok = (STILL_AN and not _nur and not _kam_ziel   # Einzelbilder und Kamera-Export greifen jedes Bild
                     and int(cfg.width) * int(cfg.height) >= STILL_MIN_PIXEL)
        _still_ref, _still_n, _still_summe = None, 0, 0
        _dem_warnt = False
        _hinweis_alt = ""
        _t_bilder = time.time()
        await page.evaluate("() => { window.__rzBildNr = 0; }")   # 05.10.2026 — Anlauf-Pause zählt ab dem ersten Bild
        try:
            frame = 0
            _neustarts = 0
            _nach_neustart = -1
            _gut_gross = 0            # Dateigröße des letzten nicht schwarzen Bilds (31.12.2026, s. BildSchwarz)
            _schwarz_wache = not (bool(getattr(cfg, "transparent_background", False)) or _nur)
            while frame < total_frames:
                if _nur and frame > _nur_max:
                    break
                _geschrieben = False
                try:
                    if is_cancelled and is_cancelled():
                        raise A.RenderCancelled()
                    _vl["bild"] = frame
                    t = frame / cfg.fps if len(_teil) != 3 else _teil[0] + frame / _teil[2]
                    _t = time.perf_counter()
                    _p = 0.05 + 0.87 * frame / total_frames
                    def _meldung(schluessel, vorgabe, _f=frame, _p=_p, _h=_hinweis_alt):
                        return lambda sek: emit(_p, f"Frame {_f + 1} / {total_frames} · "
                                                + _i18n.t_aktiv(schluessel, vorgabe).replace("{s}", f"{sek:.0f}") + _h)
                    await _mit_meldung(page.evaluate(f"() => window.__rzPreviewStep.seek({t:.6f})"),
                                       _meldung("szene.m_springt", "Karte springt zur Stelle … {s} s"), is_cancelled)
                    _z["seek"] += time.perf_counter() - _t; _t = time.perf_counter()
                    if _nur and frame not in _nur:
                        # 29.10.2026 (`project-render --frames`, Zeitleiste der 3D-Seite) — die Bilder bis zum nächsten
                        # gewünschten in EINEM Aufruf springen: dazwischen zeichnet die Karte nicht und lädt keine Kacheln
                        # (vorher je Zwischenbild ein Zeichnen, Masca 1170 Sprünge = 25 s und 733 Kacheln). Trägheit und
                        # Schweif rechnet step() je Sprung wie im Film.
                        _bis = min([x for x in _nur if x > frame] or [total_frames])
                        _zeiten = [(n / cfg.fps if len(_teil) != 3 else _teil[0] + n / _teil[2]) for n in range(frame + 1, _bis)]
                        if _zeiten:
                            await page.evaluate("(z) => { for (const t of z) window.__rzPreviewStep.seek(t); }", _zeiten)
                        frame = _bis
                        continue
                    await _mit_meldung(page.evaluate(_WARTE_BILD_JS),
                                       _meldung("szene.m_karte", "wartet auf die Karte (Kacheln, Gelände) … {s} s"), is_cancelled)
                    _w = time.perf_counter() - _t
                    _z["warten"] += _w
                    _warte_max = max(_warte_max, _w)
                    if _w >= 4.5:
                        _haenger += 1
                    # 17.10.2026 — fehlende Gelände-Kacheln nachladen, bevor das Bild gegriffen wird (s. _DEM_NACHLADEN_JS)
                    _t = time.perf_counter()
                    _dem = await _gelaende_nachladen(page, 2, _meldung("szene.m_gelaende", "lädt die Geländehöhen nach … {s} s"),
                                                     is_cancelled)
                    _z["warten"] += time.perf_counter() - _t
                    if _dem and (_dem.get("errored") or _dem.get("loading")) and not _dem_warnt:
                        _dem_warnt = True
                        _gelaende_warnen(f"Frame {frame + 1}", _dem)
                    if frame == 0 or frame == _nach_neustart:
                        await _anfang_hoehe_ruhig(page, t)
                    if _nur:
                        # 29.10.2026 — Einzelbilder (--frames/--thumbs): nach dem Bündelsprung lädt die Karte die Stelle zum
                        # ersten Mal; eine langsame Quelle (Luftbild Brandenburg) brauchte länger als die 5 s je Bild →
                        # dunkle Rechtecke. Hier bis alle Kacheln da sind (höchstens 30 s), dann wie render_szene_frame ein
                        # zweiter Sprung auf den geladenen Höhen.
                        _te = time.time()
                        while time.time() - _te < 30 and not await page.evaluate(_KACHELN_DA_JS):
                            await page.evaluate(_WARTE_BILD_JS)
                        await page.evaluate(f"() => window.__rzPreviewStep.seek({t:.6f})")
                        await page.evaluate(_WARTE_BILD_JS)
                        await _gelaende_nachladen(page, 2)
                    if _SEEK2:
                        # 07.09.2026 — mit Gelände bezieht MapLibre die Kamerahöhe auf die Bodenhöhe im
                        # Mittelpunkt; kommen DEM-Kacheln erst nach dem Sprung, stimmt der Ausschnitt nicht
                        # (Einzelbild-Weg macht das seit 06.09. so). Zweiter Sprung nach dem Laden.
                        await page.evaluate(f"() => window.__rzPreviewStep.seek({t:.6f})")
                        await _mit_meldung(page.evaluate(_WARTE_BILD_JS),
                                           _meldung("szene.m_gelaende", "lädt die Geländehöhen nach … {s} s"), is_cancelled)
                    if _kam_ziel:
                        _kam_bilder[frame] = await _kamera_bild(page, frame, t)
                    _t = time.perf_counter()
                    # 18.11.2026 — stilles Bild: nichts hat sich seit dem letzten gegriffenen geändert → doppeln
                    _still = False
                    if _still_ok and _still_ref is not None and frame > 2 and frame != _nach_neustart:
                        try: _still = bool(await page.evaluate(_STILL_JS, True))
                        except Exception: _still = False   # noqa: E701
                        if os.environ.get("RZ_STILL_DIAG") and not _still:
                            try:
                                await page.evaluate("() => { window.__rzStillDiag = true; }")
                                _log.info("Szene: still? Bild %d nein — %s", frame + 1, json.dumps(await page.evaluate(_STILL_JS, "diag")))
                            except Exception:  # noqa: BLE001
                                pass
                    if _still and _still_n < STILL_PRUEF - 1:
                        shot = _still_ref
                        _still_n += 1
                        _still_summe += 1
                    else:
                        shot = await _mit_meldung(A._grab_frame(page, cfg),
                                                  _meldung("szene.m_greifen", "nimmt das Bild auf … {s} s"), is_cancelled)
                        if _still and shot != _still_ref:
                            _still_ok = False
                            _log.warning("Szene: Bild %d sollte still sein, ist es aber nicht — stille Bilder für diesen Render aus "
                                         "(%d bis hier gedoppelt)", frame + 1, _still_summe)
                        _still_ref, _still_n = shot, 0
                    if _still_ok:
                        try: await page.evaluate(_STILL_JS, False)   # ab hier zählen
                        except Exception: pass   # noqa: E701
                    _z["greifen"] += time.perf_counter() - _t
                    if frame <= 2 or frame == _nach_neustart:   # frische Seite: erstes Bild kann schwarz sein
                        for _k in range(6):
                            if A._frame_black_ratio(shot) < 0.05:
                                break
                            _log.warning("Szene Frame %d: Bild schwarz — neu greifen (%d/6)", frame + 1, _k + 1)
                            await asyncio.sleep(0.5)
                            await page.evaluate(_WARTE_BILD_JS)
                            shot = await A._grab_frame(page, cfg)
                    # 31.12.2026 — wird das Bild mittendrin schwarz: neu greifen, sonst Render-Browser neu starten und bei
                    # diesem Bild weitermachen. Ist es auch danach schwarz, gehört es so (dann keine weitere Prüfung).
                    if _schwarz_wache and _ploetzlich_schwarz(shot, _gut_gross):
                        for _k in range(4):
                            await asyncio.sleep(0.5)
                            await page.evaluate(_WARTE_BILD_JS)
                            shot = await A._grab_frame(page, cfg)
                            if not _ploetzlich_schwarz(shot, _gut_gross):
                                break
                        else:
                            if frame == _nach_neustart:
                                _schwarz_wache = False
                                _log.warning("Szene: Bild %d bleibt auch nach dem Neustart schwarz — wird so übernommen", frame + 1)
                            else:
                                raise BildSchwarz(_i18n.t_aktiv("szene.schwarz", "Die Grafik liefert nur noch schwarze Bilder (oft zu wenig "
                                                  "Arbeitsspeicher). Schließe andere Programme oder andere Renders und versuche es noch einmal."))
                        _still_ref, _still_n = shot, 0
                    if len(shot) > _gut_gross * 0.4:
                        _gut_gross = len(shot)
                    _t = time.perf_counter()
                    if _nur:
                        NUR_PNG.append(_png_schreiben(shot, f"{_nur_basis}_{frame}.png", cfg.width, cfg.height))
                        # 29.10.2026 — Laufpunkt des Einzelbilds ins Protokoll (Stelle, Sicht hinter dem Gelände)
                        try:
                            _bp = await page.evaluate("() => { const b = window.__rzBodenPunkt && window.__rzBodenPunkt();"
                                                      " return b && b.punkt ? { lng: b.punkt.lng, lat: b.punkt.lat, sicht: b.sicht,"
                                                      " modus: b.modus } : null; }")
                            if _bp:
                                _log.info("Szene: Einzelbild %d Laufpunkt %s", frame, json.dumps(_bp))
                        except Exception:  # noqa: BLE001
                            pass
                    else:
                        mux.schreiben(shot, frame + 1)
                    _geschrieben = True
                    _z["schreiben"] += time.perf_counter() - _t
                    if on_preview and frame % preview_every == 0:
                        try: on_preview(base64.b64encode(shot).decode("ascii"))
                        except Exception: pass
                    if GC_BILDER > 0 and (frame + 1) % GC_BILDER == 0:
                        await _speicher_aufraeumen(page)
                    if frame % 10 == 0:
                        _hinweis_alt = _stoerung_hinweis(page)   # 30.09.2026 — Kartendienst-Ausfälle sichtbar machen
                    emit(0.05 + 0.87 * (frame + 1) / total_frames, f"Frame {frame + 1} / {total_frames}" + _hinweis_alt)
                except Exception as _weg:     # noqa: BLE001
                    if not _browser_weg(_weg):
                        raise
                    if _bild_haengt(_weg):
                        # 15.11.2026 — Grafik hängt: neu starten und die Karten-Zeichenfläche auf 4096 px begrenzen (so war es
                        # bis 0.9.860, dort lief derselbe Render durch); das Bild wird bei 4K × Supersampling etwas weicher
                        _kante = int(round(max(cfg.width, cfg.height) * A._render_ss(cfg.width, cfg.height, bool(getattr(cfg, "hohe_qualitaet", False)))))
                        if _kante > KANTE_NOT and not getattr(cfg, "_rz_kante_not", 0):
                            cfg._rz_kante_not = KANTE_NOT
                        _log.warning("Szene: Bildaufnahme hängt bei Bild %d / %d (%s) — Render-Browser wird neu gestartet%s · "
                                     "Arbeitsspeicher %s", frame + 1, total_frames, str(_weg).splitlines()[0][:120],
                                     f", Zeichenfläche {_kante} → {KANTE_NOT} px" if getattr(cfg, "_rz_kante_not", 0) else "",
                                     _logger.arbeitsspeicher_label() or "unbekannt")
                    else:
                        _treiber = await _treiber_ende(sitz["cm"])
                        _log.warning("Szene: Render-Browser weg bei Bild %d / %d (%s) — Treiber: %s · Arbeitsspeicher %s",
                                     frame + 1, total_frames, str(_weg)[:160], _treiber, _logger.arbeitsspeicher_label() or "unbekannt")
                    if _neustarts >= NEUSTARTS_MAX:
                        raise
                    _neustarts += 1
                    if _geschrieben:
                        frame += 1          # dieses Bild ist schon im Video
                    _p = 0.05 + 0.87 * frame / total_frames
                    _neu_txt = (_i18n.t_aktiv("szene.neustart", "Render-Browser neu gestartet – weiter bei Bild {n}")
                                .replace("{n}", str(frame + 1)))
                    _log.info("Szene: Neustart %d/%d — weiter bei Bild %d", _neustarts, NEUSTARTS_MAX, frame + 1)
                    await _sitzung_beenden()
                    page = await _sitzung_starten(lambda _q, m, _p=_p, _t=_neu_txt: emit(_p, _t + " · " + m))
                    _vl["bild"] = frame
                    _nach_neustart = frame
                    emit(_p, _neu_txt)
                    continue
                frame += 1
        except BaseException as _fehler:
            if mux is not None:
                mux.abbrechen("abgebrochen" if isinstance(_fehler, A.RenderCancelled) else "Fehler")
            raise
        _n = max(1, total_frames)
        _log.info("Szene: Zeit je Bild %.0f ms (springen %.0f · warten auf Karte %.0f · Bild greifen %.0f · schreiben %.0f) — %d Bilder in %.1f s",
                  (time.time() - _t_bilder) * 1000 / _n, _z["seek"] * 1000 / _n, _z["warten"] * 1000 / _n,
                  _z["greifen"] * 1000 / _n, _z["schreiben"] * 1000 / _n, _n, time.time() - _t_bilder)
        _log.info("Szene: längstes Warten auf die Karte %.0f ms · Bilder an der 5-s-Grenze: %d", _warte_max * 1000, _haenger)
        if _still_summe:
            _log.info("Szene: %d stille Bilder gedoppelt statt neu gegriffen (%.0f %%)", _still_summe, 100.0 * _still_summe / _n)
        LETZTE_ZEITEN.clear()
        LETZTE_ZEITEN.update(bilder=_n, haenger=_haenger, warte_max_s=_warte_max, je_bild_ms={k: v * 1000 / _n for k, v in _z.items()},
                             still=_still_summe)
        # 02.10.2026 — Tonplan (Musik, Foto-Klicks, Clip-Ton) aus der Seite: dieselben Zeiten wie in der Vorschau
        try: _tonplan = await page.evaluate("() => (window.__rzTonPlan ? window.__rzTonPlan() : null)")
        except Exception as _e:  # noqa: BLE001
            _tonplan = None; _log.warning("Szene: Tonplan nicht lesbar: %s", _e)
        if _kam_ziel:
            try:
                _kopf = await page.evaluate("() => (window.__rzKameraKopf ? window.__rzKameraKopf() : null)")
                _kamera_schreiben(_kam_ziel, cfg, projekt_id, _kopf, _kam_bilder, total_frames)
            except Exception as _e:  # noqa: BLE001 — das Video soll daran nicht scheitern
                _log.warning("Szene: Kamera-Export beim Rendern fehlgeschlagen: %s", _e)
        if mux is not None:
            emit(0.92, _i18n.t_aktiv("animator.progress.ffmpeg_short", "ffmpeg finalisiert …"))
            mux.abschliessen(is_cancelled)
        if mux is not None and not _tonspur.plan_leer(_tonplan):
            emit(0.95, _i18n.t_aktiv("animator.progress.ton", "Tonspur wird angelegt …"))
            # 30.11.2026 — ein Fehler der Tonspur darf das fertige Video nicht zum „Fehler“ machen, und er gehört in die
            # Schlussmeldung (vorher stand „Fertig.“, das Video war stumm bzw. die Fassung mit Ton lag unbemerkt daneben)
            try:
                _ton = _tonspur.anlegen(cfg.output_path, _tonplan, A.find_ffmpeg(), total_frames / cfg.fps)
            except Exception as _e:  # noqa: BLE001
                _ton = {"ok": False, "ton": False, "error": f"{type(_e).__name__}: {_e}"}
            global _TON_ERGEBNIS
            _TON_ERGEBNIS = dict(_ton or {})
            if not _ton.get("ok"):
                _log.warning("Szene: Tonspur fehlgeschlagen — Video bleibt stumm: %s", _ton.get("error"))
        if mux is not None and getattr(cfg, "_rz_version", ""):
            # 27.10.2026 — ©too/©cmt/©nam: womit, in welcher Ausgabe und Version das Video entstand
            _videometa.schreiben(cfg.output_path, cfg._rz_version, cfg.width, cfg.height, cfg.fps, getattr(cfg, "_rz_titel", ""))
        _log.info("Szene: Kacheln %s", _stats_json(getattr(page, "_rz_tile_stats", None)))
        _gl = _tileproxy.geladen()
        _log.info("Szene: über die Kachel-Weiche aus dem Netz geladen: %d Kacheln, %.1f MB", _gl["kacheln"], _gl["bytes"] / 1e6)
        _st = _tileproxy.stoerungen()
        if _st or ((getattr(page, "_rz_tile_stats", None) or {}).get("aus")):
            _log.warning("Szene: Kartendienste mit Ausfällen — Weiche %s · direkt %s", json.dumps(_st, ensure_ascii=False),
                         _stats_json((getattr(page, "_rz_tile_stats", None) or {}).get("aus")))
    finally:
        await _sitzung_beenden()
    emit(1.0, _i18n.t_aktiv("animator.progress.done", "Fertig."))
    return cfg.output_path


_ZEICHENFLAECHE_JS = """() => { const m = window.__rzLetzteKarte || (window.__rzAnimMap && window.__rzAnimMap()); const c = m && m.getCanvas();
  return c ? [c.width, c.height, (m.getPixelRatio && m.getPixelRatio()) || 0] : null; }"""


async def render_szene_still(cfg, *, api, projekt_id: str, params: Optional[dict] = None,
                             on_progress: Optional[Callable[[float, str], None]] = None,
                             is_cancelled: Optional[Callable[[], bool]] = None) -> str:
    """Tour-Map-Standbild aus der gemeinsamen Szene: die Tour-Map-Vorschau (Animator im
    staticFrame-Modus: ganzer Track, alle Schilder/Pins, Tour-Map-Kamera) in Videogröße
    als PNG nach cfg.output_path. 07.09.2026 — Marc: Tour-Map auf die Szene."""
    from playwright.async_api import async_playwright

    def emit(p: float, msg: str) -> None:
        if on_progress:
            try: on_progress(p, msg)
            except Exception: pass

    async with async_playwright() as p:
        browser, page, dsf, ss = await _seite_vorbereiten(p, cfg, api, projekt_id, is_cancelled, emit, params, modul="tourmap")
        try:
            emit(0.6, _i18n.t_aktiv("szene.standbild", "Szene: Standbild …"))
            # Kacheln/Gelände/Schilder nachladen lassen, dann zweimal ruhig abwarten (Kamerahöhe mit Gelände)
            # 19.10.2026 — wie im Video: fehlerhafte Geländekacheln je Durchgang nachladen (sonst flaches Gelände/Keil)
            _dem: dict = {}
            for _k in range(2):
                await page.evaluate(_WARTE_BILD_JS)
                _dem = await _gelaende_nachladen(page, 2)
                await page.wait_for_timeout(400)
            await page.evaluate(_WARTE_BILD_JS)
            _gelaende_warnen("Standbild", _dem)
            # 13.11.2026 (Druck-Standbild ~20 MP) — Größe der Karten-Zeichenfläche festhalten: kleiner als Bild × SSAA heißt,
            # MapLibre/Grafik hat gedeckelt und das Bild wird weich hochgezogen
            try:
                zf = await page.evaluate(_ZEICHENFLAECHE_JS)
                if zf:
                    soll = int(round(max(cfg.width, cfg.height) * ss))
                    ist = max(zf[0], zf[1])
                    (_log.info if ist >= soll * 0.98 else _log.warning)(
                        "Szene: Standbild-Zeichenfläche %dx%d (Pixelfaktor %.2f, Soll-Kante %d)%s", zf[0], zf[1], zf[2], soll,
                        "" if ist >= soll * 0.98 else " — gedeckelt, Karte wird weicher")
            except Exception:
                pass
            alt = cfg.frame_format
            try:
                cfg.frame_format = "png"
                shot = await A._grab_frame(page, cfg)
            finally:
                cfg.frame_format = alt
            Path(cfg.output_path).write_bytes(shot)
            _log.info("Szene: Standbild %dx%d → %s", cfg.width, cfg.height, cfg.output_path)
        finally:
            try: await browser.close()
            except Exception: pass
    emit(1.0, _i18n.t_aktiv("animator.progress.done", "Fertig."))
    return cfg.output_path


async def render_szene_frame(cfg, *, api, projekt_id: str, t_sek: float, params: Optional[dict] = None,
                             on_progress: Optional[Callable[[float, str], None]] = None,
                             is_cancelled: Optional[Callable[[], bool]] = None,
                       modul: str = "animator") -> str:
    """Ein Standbild der gemeinsamen Szene zur Videozeit t_sek (PNG → cfg.output_path)."""
    from playwright.async_api import async_playwright

    def emit(p: float, msg: str) -> None:
        if on_progress:
            try: on_progress(p, msg)
            except Exception: pass

    async with async_playwright() as p:
        browser, page, dsf, ss = await _seite_vorbereiten(p, cfg, api, projekt_id, is_cancelled, emit, params, modul=modul)
        try:
            await page.evaluate("() => window.__rzPreviewRun()")
            await _warte_probelauf(page, is_cancelled, emit)
            # Zweimal suchen: der erste Sprung lädt Kacheln/DEM für die neue Kamera nach, und
            # MapLibre bezieht die Kamerahöhe mit Gelände auf die Bodenhöhe im Mittelpunkt —
            # erst der zweite Sprung nach dem Laden steht exakt wie das Video (das Bild für
            # Bild springt). Gemessen 06.09.2026: sonst ~1 % Bildhöhe Versatz (Teide, Lofoten).
            # 19.10.2026 — je Sprung wie im Video fehlerhafte Geländekacheln nachladen; der zweite Sprung steht dann auf
            # den vollständigen Höhen
            _dem: dict = {}
            for _k in range(2):
                # 19.12.2026 — t_sek ist Leisten-Zeit (Scrubber); bei Videostart im Halt zählt seek() ab dort
                await page.evaluate(f"() => window.__rzPreviewStep.seek({float(t_sek):.6f} - (window.__rzPreviewStep.abMs || 0) / 1000)")
                await page.evaluate(_WARTE_BILD_JS)
                _dem = await _gelaende_nachladen(page, 2)
                await page.wait_for_timeout(300)
            _gelaende_warnen(f"Einzelbild t={float(t_sek):.2f}s", _dem)
            # 07.09.2026 — Globus-Fehlerkorrektur (Vendor-Patch globeerr) gleicht sich auf der
            # Video-Uhr an; ein Einzelbild hat keine Vorgeschichte, also die Uhr eine Sekunde
            # vorstellen und neu zeichnen, damit die Korrektur wie im laufenden Video ankommt.
            await page.evaluate(f"() => {{ window.__rzRenderClock = () => {float(t_sek) * 1000 + 1000:.1f}; try {{ window.__rzLetzteKarte.triggerRepaint(); }} catch (_) {{}} }}")
            await page.evaluate(_WARTE_BILD_JS)
            alt = cfg.frame_format
            try:
                cfg.frame_format = "png"
                shot = await A._grab_frame(page, cfg)   # wie im Video: DSF·SSAA → exakt cfg.width×cfg.height
            finally:
                cfg.frame_format = alt
            Path(cfg.output_path).write_bytes(shot)
            # 28.10.2026 — Kamera des Einzelbilds ins Protokoll (Vorschau ↔ Video vergleichbar machen)
            try:
                _kam = await page.evaluate("() => { const m = window.__rzLetzteKarte; if (!m) return null; const c = m.getCenter(); "
                                           "return {z: +m.getZoom().toFixed(3), lng: +c.lng.toFixed(5), lat: +c.lat.toFixed(5), "
                                           "p: +m.getPitch().toFixed(1), b: +m.getBearing().toFixed(1)}; }")
                _log.info("Szene: Einzelbild t=%.2fs Kamera %s", float(t_sek), json.dumps(_kam))
            except Exception:  # noqa: BLE001
                pass
        finally:
            try: await browser.close()
            except Exception: pass
    emit(1.0, _i18n.t_aktiv("animator.progress.done", "Fertig."))
    return cfg.output_path
