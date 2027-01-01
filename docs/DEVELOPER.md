# Reisezoom GPS Studio — Entwickler-Dokumentation

**Zielgruppe:** Mit-Entwickler, KI-Coding-Agents in zukünftigen Sessions.
**Pflicht:** Bei Architektur-Änderungen diese Datei aktualisieren.

---

## 1 · Architektur-Überblick

```
┌─────────────────────────────────────────────────────────────────────┐
│  Reisezoom GPS Studio  —  pywebview-App (macOS .app)                │
│                                                                     │
│  ┌─────────────────────────────┐    ┌─────────────────────────────┐ │
│  │  Frontend (WebView)         │    │  Backend (Python 3.14)      │ │
│  │                             │    │                             │ │
│  │  ui/index.html              │    │  app.py                     │ │
│  │  ui/css/app.css             │◀──▶│  └─ class Api               │ │
│  │  ui/js/{app,animator,       │ JS │     ├─ animator_* methods   │ │
│  │         geotagger,util}.js  │ ↔  │     └─ geotagger_* methods  │ │
│  │  Mapbox GL JS (via CDN)     │ Py │                             │ │
│  └─────────────────────────────┘    │  core/                      │ │
│                                     │    gpx.py     (Parser)      │ │
│                                     │    exif.py    (EXIF I/O)    │ │
│                                     │    geotag.py  (Match-Logik) │ │
│                                     │    backup.py  (ZIP)         │ │
│                                     │    animator.py (Render)     │ │
│                                     └─────────────────────────────┘ │
│                                                                     │
│  Render-Pipeline (Animator):                                        │
│  GPX → Python parses → Playwright (Chromium headless)               │
│      → Mapbox GL JS rendert Frame-für-Frame                         │
│      → PNG-Screenshots via stdin → ffmpeg → H.264 MP4               │
└─────────────────────────────────────────────────────────────────────┘
```

**Designprinzipien:**
- **Backend dumb, UI smart-ish**: Python liefert Daten + macht schwere Pipelines. UI macht Layouts, Karten, Live-Updates.
- **Keine Round-Trips während Live-Updates**: Match-Logik läuft sync im Python, UI bekommt fertige Marker-Liste.
- **State im Python**: `Api._gtg_track`, `_gtg_photos` halten den Session-State. JS hält nur die letzte Match-Antwort.
- **Schreibvorgänge irreversibel** → immer ZIP-Backup vorher (Default an).

---

## 2 · Verzeichnis-Struktur

```
Reisezoom-GPS-Studio/
├── app.py                   # pywebview-Entry, JS-Bridge (class Api)
├── core/                    # reine Python-Logik, keine GUI-Abhängigkeit
│   ├── __init__.py
│   ├── gpx.py               # GPX-Parser, Stats, Downsample
│   ├── exif.py              # piexif + exiftool Daemon (Read/Write)
│   ├── geotag.py            # Match-Algorithmus, Offset-Ableitung
│   ├── backup.py            # ZIP-Snapshots mit Retention
│   ├── animator.py          # Mapbox-+-Playwright-+-ffmpeg Pipeline
│   │                        #   (Video via render() + Standbild via render_frame() — auch für Tour-Map)
│   ├── timeline.py          # Camera-Keyframe-Interpolation (v0.7.0)
│   └── library.py           # Tour-Archiv: SQLite-Index über alle Track-Dateien (v0.9.486)
├── modules/                 # Self-contained Module (UI + zukünftig Backend)
│   ├── animator/
│   │   ├── manifest.json    # {slug, name, icon, description, sort_order, status}
│   │   └── ui/
│   │       ├── module.css   # modul-eigene Styles
│   │       └── module.js    # registriert sich auf window.RZGPS_MODULES.animator
│   └── geotagger/
│       ├── manifest.json
│       └── ui/
│           ├── module.css   # Empty-State, Placeholder-Tiles
│           └── module.js
├── ui/                      # App-Frame (modul-übergreifend)
│   ├── index.html           # Top-Bar + Modul-Container + Modal-Overlay
│   ├── css/app.css          # Dark Theme, Top-Bar, alle Shared Components
│   ├── css/
│   │   ├── app.css         # Dark Theme, Top-Bar, alle Shared Components
│   │   └── timeline.css    # Camera-Keyframe-Timeline-Bar (v0.7.0)
│   └── js/
│       ├── app.js           # Modul-Routing aus window.RZGPS_MODULES
│       ├── util.js          # Format-Helfer, Toast, Modal, DnD, Settings
│       └── timeline.js      # mountTimelineBar() — Track-Event-Bar (v0.7.0)
├── tests/
│   ├── test_core.py             # 5 Unit-Smoke-Tests
│   ├── test_geotagger_e2e.py    # End-to-End mit Fixtures
│   ├── test_app_start.py        # Headless-Bridge-Test
│   ├── test_animator_render.py  # Mini-Render mit ffprobe-Check
│   ├── test_render_alle_karten.py  # Release-Test: jeder Katalog-Stil rendert (Teneriffa, PNOA + Sentinel-weit); Mapbox/MapTiler nur mit Schlüssel
│   ├── test_line3d.py           # Wächter: rz-line3d im Schwarm-Render, Schildkurve, Vendor-Patches
│   ├── make_test_photos.py      # Fixture-Generator
│   └── fixtures/photos/         # 6 Test-JPGs + _meta.json
├── scripts/
│   └── backup.sh            # ZIP-Snapshot in _backups/ (20er-Retention)
├── docs/
│   ├── DEVELOPER.md         # diese Datei
│   └── USER_GUIDE.md        # Endnutzer-Doku
├── CHANGELOG.md             # Versions-Historie
├── README.md                # Top-Level Übersicht
├── requirements.txt         # Python-Deps
├── run.sh                   # Dev-Start
├── build.sh                 # PyInstaller-Build + Install
├── ReisezoomGPSStudio.spec  # PyInstaller-Konfig
├── .venv/                   # Python-venv (in .gitignore)
├── _renders/                # Animator-Output (Dev-Modus)
├── _backups_photos/         # Geotagger-Backups (Dev-Modus)
└── dist/                    # PyInstaller-Output (Dev-Modus)
```

**Zur Laufzeit (App-Bundle):**
- Source-Tree wird in `Resources/` gebündelt; `sys._MEIPASS` zeigt darauf
- Schreibbare Pfade werden umgeleitet auf `~/Library/Application Support/Reisezoom GPS Studio/`
  - `_renders/` — Animator-Output
  - `_backups_photos/` — ZIP-Snapshots vor EXIF-Write

**Render-Engine (Chromium) — gebündelt seit v0.9.229** (Windows-Bug-Report Peter
eines Nutzers). Animator/Tour-Map/Höhen-Render brauchen Playwright-Chromium. Statt
Download-on-first-render ist `chromium-headless-shell` jetzt im Bundle:
- **Build:** `build.sh` (lokal) + `release.yml` (CI, mac/win/linux) füllen
  `pw-browsers/` via `PLAYWRIGHT_BROWSERS_PATH=<repo>/pw-browsers playwright
  install chromium-headless-shell`. Die `.spec` walkt `pw-browsers/` in `datas`
  (wie exiftool). `.gitignore` schließt `pw-browsers/` aus (groß, Build-Artefakt).
- **Runtime:** `app.py` `_resolve_pw_browsers_path()` setzt `PLAYWRIGHT_BROWSERS_PATH`
  auf `sys._MEIPASS/pw-browsers` wenn vorhanden (sonst User-Cache-Fallback), und
  chmod't den `chrome-headless-shell` (+x, mac/linux — PyInstaller-`datas` bewahrt
  das Exec-Bit nicht garantiert). Beim Start loggt app.py den gewählten Pfad
  (`Playwright-Browser: … (gebündelt=True/False)`).
- **Linux:** kein Bundling — Download-Fallback (Marc-Regel „Linux = Doku").
- **Shared Render-Engine-Guard:** `ui/js/util.js` `showRenderEngineMissingModal`
  — EIN Download-Modal für alle 3 Render-Einstiege (Animator/Tour-Map/Höhe),
  ausgelöst über `error_code === "playwright_browser_missing"`. Greift nur noch
  als Sicherheitsnetz (korruptes/fehlendes Bundle).

### Editionen — Solo-Geotagger (v0.9.331 bis 15.08.2026, eingestellt)

> ⚠️ **Die Solo-App wird nicht mehr gebaut, ausgeliefert oder verlinkt.**
> Ihr einziger Vorteil war der Verzicht auf den Mapbox-Token — und den
> braucht die volle App längst nicht mehr: `createMap()` in
> `ui/js/util.js` schaltet ohne Token auf MapLibre mit OSM-Karten, für
> alle Module. Der Edition-Schalter unten ist absichtlich stehen
> geblieben; zum Zurückholen fehlt nur der Block in
> `.github/workflows/release.yml`.


Dieselbe Codebasis liefert zwei Desktop-Apps; **kein Code-Klon**, nur ein Schalter.

- **Erkennung** (`app.py` `_detect_edition()`): Priorität `RZ_EDITION`-Env > gebündelte
  `edition.txt` (`sys._MEIPASS/edition.txt`) > Default `"full"`. → `APP_EDITION`
  (`"full" | "geotagger"`) + `APP_NAME`. `get_app_info()` liefert `edition`+`name`,
  `main()` setzt den Fenstertitel daraus.
- **Frontend-Gating** (`ui/js/app.js`): Boot liest `get_app_info().edition` →
  `window.RZ_EDITION`. `getModules()` filtert via `editionModuleAllowed(slug)` —
  in `"geotagger"` bleibt NUR der Geotagger-Tab. ALLE `module.js` werden weiter
  geladen (index.html unverändert), gefiltert wird nur die Anzeige. Solo setzt
  zusätzlich `body.edition-geotagger`, Brand-Sub „Geotagger" und **überspringt den
  Mapbox-First-Run** (still `onboarding_done`+`force_osm=true` → OSM-Karte ohne
  Token/Kreditkarte; genau die Nutzer-Beschwerde).
- **Schlankes Bundle** (`ReisezoomGPSStudio.spec`, eine Spec, `_IS_GEO`-Zweige):
  Solo lässt **Chromium (`pw-browsers/`) + ffmpeg (`imageio_ffmpeg`) + playwright**
  weg (lazy-Imports in den Render-Funktionen, die der Tagger nie aufruft → in
  `excludes`), bäckt `edition.txt`, setzt eigenen Namen/BundleID/Icon
  (`Reisezoom Geotagger.app` / `com.reisezoom.geotagger`). **Ergebnis: ~68 MB
  statt ~440 MB.** Default (kein Env) = `full` → CI/`release.yml` unverändert.
- **Build:** `scripts/build_geotagger.sh` (setzt `RZ_EDITION=geotagger`, ohne
  Chromium-Setup, installiert die Solo-App parallel zur Vollversion).
- **Test:** `tests/test_edition_gating.py` (headless, beide Editionen — nur-1-Tab,
  OSM, kein Mapbox-Nag, Body-Flag).
- **Spiegelungs-Hinweis:** Studio bleibt komplett unberührt; alle Gates sind additiv.

### Web-Geotagger (`web-tagger/`) — JPEG-only, 100 % client-seitig (seit v0.9.331)

Statische Browser-App (kein Server, kein Upload, kein Mapbox). Eigene, schlanke
JS-Implementierung der Match-Logik (DRY zur Desktop-Semantik, aber separater Code,
weil der Browser kein ExifTool/Python hat).
- `index.html` lädt per CDN **exifr** (EXIF lesen), **piexifjs** (GPS in JPEG
  schreiben), **MapLibre GL** (OSM-Karte). `app.js` = State + Logik, `style.css`.
- Ablauf: GPX parsen (`parseGpx`) → Fotos lesen (`readPhoto` via exifr) → Zeit-Match
  (`nearestByTime`, binäre Suche; Kamera-Zeitzone + Fein-Offset wie Desktop) →
  Pins auf Karte → `writeGpsIntoJpeg()` (piexif DMS-Rationals) → Download
  `<name>_geotagged.jpg`. `window.__rzTagger` exponiert Helfer für Tests.
- **Grenzen (bewusst):** nur GPX als Track, nur JPEG schreiben (HEIC/RAW/Video =
  ExifTool → Desktop). Kein In-place (Browser) → Download-Kopie.
- **Test:** `tests/test_web_tagger.py` (echtes JPEG+GPX → Match → GPS geschrieben +
  zurückgelesen, headless).
- **Deploy:** statisch hostbar (z. B. `gps-studio.reisezoom.com/tagger`).

---

## 3 · Core-Module im Detail

### 3.0a · Tour-Register, Fassungen, Historie, Cloud v2 (E2+E3, seit v0.9.610) ⚠️ PFLICHTLEKTÜRE

Marc, 29.08.2026: „bau komplett fertig, achte halt auf abwärtskompatibilität."
E2+E3 setzen den Rest des Projekte-Umbaus um — **ohne einen einzigen Brücken-Vertrag
zu ändern**:

- **Tour-UUID + Fassungs-Kette:** `touren` bleibt nach geo_hash verschlüsselt;
  jede FASSUNG ist ein Eintrag, die Kette entsteht über geteiltes `id`
  (`tour_<12hex>`) + `fassung {nr, erstellt, quelle}` je Eintrag
  (`quelle ∈ import|werkzeug|extern|rollback|backup`). Kernfunktionen:
  `register_migrieren/-lauf` (idempotent beim Start), `kette`,
  `neueste_fassung`, `fassung_anlegen`, `fassungs_hinweis`,
  `projekt_auf_neueste`. Ein Projekt ist automatisch an die Fassung GEPINNT,
  deren geo_hash sein Kontext ist (Q16a) — deshalb brauchte das Pinning
  keinerlei JS-Änderung.
- **„Im Archiv ersetzen" (app.py `library_track_ersetzen`)** migriert seit
  E2 KEINE Projekte mehr: Archiv/Sammlungen ziehen um, das Register bekommt
  eine neue Fassung, die alte behält ihren Snapshot (`sessions/<gh>.gpx`) —
  gepinnte Projekte öffnen darüber (`projekte_liste` → haupt_pfad).
  `geo_hash_migrieren` existiert weiter nur für `projekt_auf_neueste`-artige
  bewusste Umzüge.
- **rz:id (`core/gpxedit.py: embed_rz_id/read_rz_id`):** wird in JEDE von uns
  geschriebene GPX eingebettet (Heilen-Speichern, Ersetzen, Rollback);
  `session_open_for_track` liest sie und `kontext_oeffnen_einzel` hängt
  unbekannte Geometrie bekannter Touren als Fassung an (Q4b — auch ohne
  rz:id über den Datei-Pfad). Namespace `xmlns:rz="https://reisezoom.com/gpx/1"`.
- **Fassungs-Brücken:** `tour_fassungen(gh)` (Kette fürs Archiv-Detail),
  `tour_fassung_wiederherstellen(gh)` (Rollback = byte-genaue Snapshot-Kopie
  über die Archiv-Datei, mit Sicherung + neuer Fassung `rollback`),
  `projekt_fassung_aktualisieren(pid)` (⬆-Chip). `_fassungs_backups_adoptieren`
  holt alte track_backups beim Start als Fassungen (nr < 1) in die Ketten.
- **Projekt-Stände (E3):** `stand_schreiben` (gedrosselt, 10 min; Ablage
  `projekt_staende/<pid>.jsonl`, letzte 20), `staende_liste`,
  `stand_wiederherstellen` (sichert den JETZIGEN Stand vorher selbst).
  Hook: `session_update_project_settings`. UI: 🕘 auf der Projektkarte.
- **Cloud v2 (Q6b):** `archiv.ketten_bauen(pdaten)` → `kette/<tour_id>`-
  Objekte + Fassungs-Snapshots als normale `track/<gh>`-Umschläge
  (`Bestand.ketten/fassungen`); die Ketten stehen zusätzlich im VERZEICHNIS
  (Servernamen sind opak — nur so entdeckt das Zielgerät sie).
  `cloud_uebersicht` merged fremde Ketten ins lokale Register (nur Lücken),
  `tour_fassung_wiederherstellen` holt fehlende Snapshots via
  `_cloud_fassung_snapshot_holen`. Alt-Clients: unbekannte Objekte landen in
  `plan.weg`, das seit 22.08.2026 NIE automatisch gelöscht wird — einzige
  Vorsicht: der manuelle „Cloud aufräumen"-Knopf eines ALT-Clients würde
  v2-Objekte entfernen (beide Rechner aktuell halten).
- **Wächter:** `tests/test_projekte_e2.py` (Store/Cloud/Anker),
  `tests/test_inspektor_ersetzen.py` (Pinning + Rollback End-to-End),
  `scripts/selftest_projekte.py` (⬆-Chip + 🕘 im echten Browser).

### 3.0 · core/projekte.py — der Projekt-Store (E1, seit v0.9.600) ⚠️ PFLICHTLEKTÜRE

**Beschlossen mit Marc (29.08.2026):** „wir müssen
weg davon, alles am track festzumachen." E1 löst die Sessions auf:

- **Store:** `projekte.json` (`{schema, projects: {pid: PROJEKT}, aktiv:
  {kontext: pid}}`) + `touren.json` (Tour-Fakten: Name, Stats, Snapshot,
  gesehene Dateinamen, ui_hashes — Vorstufe des Tour-Registers aus E2).
  `sessions.json` existiert nicht mehr (Migration benennt sie in
  `sessions.json.aufgeloest-<stamp>` um).
- **PROJEKT** = eigenständige Arbeitsmappe: id, name, status
  (aktiv/fertig/idee), auto (nie angefasst), kontext, ablauf
  (solo/reise/schwarm), schwarm_modus/-pausen, geo_hashes, gpx_paths,
  letztes_modul + die Modul-Stände (animator/tourmap/geotagger/heightanim/
  photos — unverändert übernommen; `animator.extra_tours` bleibt in E1
  bewusst dort, Normalisierung ist E2/E3).
- **Kontext-Schlüssel:** geo_hash (Einzeltour) bzw. `menge:<hash>`
  (Komposition). Er ist NUR ein Gruppierungs-Schlüssel und ersetzt die
  Session 1:1 — deshalb behalten ALLE session_*-Brücken ihre
  Antwort-Verträge und das Modul-JS blieb unangetastet. In E2 wird er durch
  Tour-UUIDs ersetzt.
- **Nebenläufigkeit:** `_projekte.LOCK` (der frühere `@_mit_sessions_lock`
  sperrt jetzt diesen Lock). Speichern atomar (tmp + os.replace).
- **Cloud:** spricht bis Cloud v2 (E3) das alte sessions-Wire-Format —
  `export_sessions_sicht()` baut die Sicht aus dem Store,
  `import_session_objekt()` spielt Empfangenes zurück. Zweitrechner mit
  älterer Version bleiben kompatibel.
- **Migration:** `migrieren_falls_noetig()` — einmalig, idempotent,
  ID-Kollisionen werden aufgelöst, `auto` über Arbeits-Marker bestimmt
  (umbenannt/timeline_events/extra_tours/ghosts/charts/stops/fokus/photos).
  Wächter: `tests/test_projekte_e1.py` (läuft u. a. gegen eine Kopie der
  echten sessions.json und prüft Byte-Gleichheit aller Payloads).
- **Drops-Aufräumer** (`core/drops.py`) liest Referenzen jetzt aus
  projekte.json + touren.json (Liste statt einer Datei); unlesbar → es wird
  NICHTS gelöscht.
- **Projekte-Bereich im Archiv:** `modules/library/ui/module.js`
  (renderProjekte/projektOeffnen, Sektion „PROJEKTE" oben in der Sidebar);
  Brücken `projekte_liste`, `projekt_aktivieren`, `projekt_status_setzen`,
  `projekt_umbenennen`, `projekt_duplizieren`, `projekt_loeschen`.
  App-Start = Archiv/Projekte (`window.__rzStartProjekte`, ui/js/app.js);
  das frühere Auto-Restore des letzten Tracks ist ersatzlos entfernt.


### `core/imports.py` (seit v0.9.282) — universelle Track-Import-Schicht

**Zweck:** Fremde Track-Formate (FIT, NMEA, KML/KMZ, TCX, GeoJSON) werden beim Öffnen transparent nach GPX konvertiert. Damit arbeitet die **gesamte App weiter ausschließlich mit GPX** — kein Downstream-Code (Animator/Tour-Map/Geotagger/Höhen) muss Formate kennen.

**Öffentliche API:**
| Funktion | Zweck |
|---|---|
| `is_convertible(path)` | True wenn Endung in `IMPORT_EXTS` |
| `parse_points(path)` | dispatcht per Endung → `list[(lat, lon, ele|None, time_iso|None)]` |
| `write_gpx(points, out, name)` | schreibt GPX via gpxpy (lat/lon/ele/time) |
| `convert_to_gpx(src, out, name)` | `parse_points` + `write_gpx` |
| `ensure_gpx(path, cache_dir)` | `.gpx` → unverändert; sonst konvertieren + cachen, GPX-Pfad zurück |

**Pattern „ein Format = ein Parser":** `_DISPATCH` mappt Endung → Parser-Key, jeder `_parse_*` gibt die einheitliche Point-Liste zurück. Neues Format = `_parse_x` + Eintrag in `_DISPATCH`. `.txt`/`.json` sind mehrdeutig → Content-Sniffing (`_looks_like_nmea`/`_looks_like_geojson`).

**Caching:** `ensure_gpx` legt Konvertate in `APP_SUPPORT/_imports/<stem>-<sha1[:12]>.gpx` (Schlüssel = abspath+mtime+size). Re-Öffnen derselben Datei = Cache-Hit.

**Integration (app.py):** Bridge-Helper `Api._ensure_gpx(path)` ruft `cimports.ensure_gpx(path, IMPORTS_DIR)`. Eingehängt am **Anfang** von `animator_load_gpx`, `geotagger_load_gpx`, `heightanim_load_gpx` (Tour-Map delegiert an Animator). `animator_load_gpx` gibt zusätzlich `gpx_path` (aufgelöste GPX) zurück, damit Multi-Track-Render echte GPX nutzt. Fehler → `TrackImportError` → saubere UI-Meldung. Export: `Api.export_current_gpx()` (Menü „Als GPX exportieren…").

**FIT** braucht `fitdecode` (MIT, lazy import → in `.spec` hiddenimports). Semicircles → Grad: `deg = raw * 180/2³¹`. Die übrigen Parser nutzen Bordmittel (`xml.etree`, `json`, `zipfile`).

**Höhen-Animator — Info-Leiste + Steigung + Wegpunkte (v0.9.394):** `core/heightanim.py` `_make_html` rendert eine sachliche Kopf-Leiste (Distanz/↑↓/Ø-/Max-Steigung/Höhe), Steigung am Marker-Callout und beschriftete Wegpunkt-Pins. Die Stat-/Steigungs-Berechnung (`rzHeaderStats`, `rzWindowGrad`, `rzGradAtDist`) läuft **im eingebetteten JS über den Trim-Bereich** und ist **1:1 in `modules/heightanim/ui/module.js` gespiegelt** (Präfix `_rz…`, Kommentar „SYNCHRON zu core/heightanim.py" — bei Änderung beide pflegen). `HeightConfig` bekam `show_stats_header`, `stats_fields`, `stats_labels` (lokalisiert aus der UI, sonst DE-Fallback in `RZ_FIELD_LABELS_DE`), `show_gradient`, `waypoints` (bereits auf `dist_m`+`ele` aufgelöst). Wegpunkt-Quellen: **manuell** (`project.heightanim.waypoints`, `dist_frac`) und **Fotos** baut das Frontend aus dem Projekt-State (`buildWaypoints()`, Foto-Anker via `latlon` aus `heightanim_load_gpx`); **GPX-`<wpt>`** (`gpx.parse_waypoints` → `heightanim.project_points_onto_track`) und **Auto-Marker** (`heightanim.detect_auto_markers`: Peak/Valley/steilster An-/Abstieg) liefert die Bridge. Reveal-Logik: ein Wegpunkt erscheint, sobald `dCurrent >= wp.dist_m` (oder `progress>=1`). **v0.9.395:** zusätzlich `grid_color`/`label_color` in `HeightConfig` (Gitter- + Beschriftungsfarbe; Beschriftungsfarbe färbt Achsen/Header/Callout, im Backend über `GRID_COLOR`/`LBL_COLOR`, im Frontend über `#height-grid-color`/`#height-label-color`). **Undo:** der Höhen-Panel-Controller nutzt jetzt `extraSnapshot`/`extraApply` (`_haUndoCaptureState`/`_haUndoRestoreState`) für den JS-State (Info-Leiste, Wegpunkte, Quellen); reine JS-Aktionen (Punkt setzen/löschen/umbenennen/ausblenden, Feld-Checkbox ohne id, Wegpunkt-Farbe) pushen manuell via `_haPushUndo(label)` **vor** der Mutation. Dazu ein geteilter Bugfix in `ui/js/util.js` `rzMakePanelUndoController`: der `input`-Listener überspringt jetzt `checkbox`/`radio` (die committen nur über `change`) — vorher pushte eine Checkbox zwei Undo-Punkte (input + change) → erstes ⌘Z war ein No-Op. Betrifft alle Module positiv. **v0.9.396:** Marker vollständig konfigurierbar — `HeightConfig` +`marker_dot_color/dot_size/bg/bg_opacity/border_color/border_width/font_size/show_icon/show_ele/show_dist`; `_make_html` baut den Punkt (Glow=`MK_BORDER`, Füllung=`MK_DOT_COLOR`, r=`MK_DOT_SIZE`) und den Callout dynamisch aus Zeilen (Zeile 1 = Icon+Höhe, Zeile 2 = Steigung+Distanz; leere Box wird weggelassen; Box-BG via `_rzRgba(hex,opacity)`). Frontend spiegelt in `#height-marker-*`-Controls (eigene „Marker"-Sektion); `show_gradient`/`#height-gradient` von der Info-Leiste dorthin verschoben. Alle Marker-Controls haben `id` → automatisch vom Panel-Undo erfasst. **v0.9.397 — HTML-Export (Web/Blog):** `heightanim.make_standalone_html(cfg, dists, elevs)` nimmt die fertige Render-HTML (`_make_html`, exposes `window.advanceFrame`) und transformiert sie zu einer selbst-laufenden Seite: responsive (`preserveAspectRatio="xMidYMid meet"`, `#svg{width/height:100%}`), rAF-Loop treibt `advanceFrame(progress)` (Dauer/Hold aus `cfg`), dezenter `#rz-replay`-Button. `make_embed_snippet(html, cfg)` wickelt die komplette Seite in ein `<iframe srcdoc="…">` (via `html.escape(..., quote=True)`) → pastebar in einen WordPress-„Custom HTML"-Block, isoliert vom Theme, kein Upload. Bridge `Api.heightanim_export_html(params)` (kein Playwright — reiner String-Export) schreibt `.html` + `_iframe-snippet.txt` nach `RENDERS_DIR`, gibt `{output, snippet, snippet_path, bytes}` zurück. Die HeightConfig-Feldzuordnung aus den UI-Params liegt jetzt im geteilten `app._height_visual_cfg_kwargs(params)` (Video-Render UND HTML-Export nutzen ihn → kein Drift). Frontend: Button `#height-export-html`; `collectHeightParams()` sammelt die Params für beide Wege. **v0.9.399:** Export-Ergebnis erscheint als **zentriertes Modal** (`showHtmlExportModal` via `openModal`) statt Sidebar-Panel, mit **„Im Browser öffnen"** (Bridge `Api.heightanim_open_in_browser(path)` → `webbrowser.open(Path.as_uri())`, weil `open_url` nur http/https/mailto erlaubt und ein Finder-Doppelklick `.html` je nach LaunchServices in einem Editor öffnet), Snippet-Kopieren + Im-Finder-zeigen. **Control-Persistenz:** `_readHeightControls()` snapshottet alle `#height-panel`-Inputs, `restoreHeightControls()` spielt sie beim Mount SYNCHRON zurück (kein Event-Dispatch → keine Undo-/Draw-Nebenwirkung; `_refreshHeightSliderLabels()` setzt die Slider-Labels), Panel-`change`-Listener persistiert. **⚠️ Wichtig:** `sessions.update_project_settings` mit `module=None` macht **Shallow-Replace** von Projekt-Root-Keys (`p[k]=v`) → `heightanim` wird komplett ersetzt; `persistHeightWaypoints()` schreibt deshalb IMMER das vollständige `heightanim`-Objekt (trim + waypoint-state + controls), `persistTrim()` delegiert dahin. (Vorher überschrieben sich Trim-/Wegpunkt-Saves gegenseitig.) **v0.9.400 — Glättung:** `HeightConfig.smoothing: int = 0`; `_make_html` embeddet `const SMOOTHING` + `function _rzSmooth(arr, r)` (zentrierter gleitender Mittelwert, Radius r Punkte je Seite, null-tolerant, längenerhaltend) und leitet den **Master**-`elevs` durch `_rzSmooth(DATA.elevations, SMOOTHING)` — dadurch nutzen Linie, Fläche, Header-Stats, Steigung und Wegpunkt-Höhen automatisch die geglätteten Werte (WYSIWYG, gilt auch für `make_standalone_html`). Frontend spiegelt `_rzSmooth`/`_smoothingVal()` in `modules/heightanim/ui/module.js` (Slider `#height-smoothing`, 0–20, in der Optik-Sektion; in Redraw-Liste + `_refreshHeightSliderLabels`); `drawElevationSvg` und `buildWaypoints()` smoothen ihre `elevs` gleich. Plumbing: `collectHeightParams()` → `smoothing`, `app._height_visual_cfg_kwargs()` → `smoothing=int(params.get("smoothing", 0))`. Persistenz automatisch via `_readHeightControls()` (id-basiert). **v0.9.401 — Restore-Timing-Fix (Marc „merkt sich die Farben nicht"):** die v0.9.399-Control-Persistenz SPEICHERTE korrekt (Disk-`heightanim.controls` belegt), aber `restoreHeightControls()` lief nur EINMAL beim Modul-Mount — und beim Kaltstart mountet das Modul im DOMContentLoaded-Handler (`app.js` `renderMod()`) BEVOR die Session async geladen ist (`loadGlobalGpx` im nachgelagerten `setTimeout`), d.h. `getActiveProject()` ist beim Mount noch `null` → nichts wird angewandt, danach kein zweiter Versuch. Fix: der komplette Projekt-State-Load (Trim + Info-Leiste + Wegpunkte + `restoreHeightControls`) ist jetzt in **`reloadProjectStateFromActive({refreshUi})`** gebündelt (hoisted, idempotent, KEINE Persist-/Undo-Events) und wird ein zweites Mal in `applyGlobalGpxToHeightModule()` bei `res.ok` mit `refreshUi:true` aufgerufen — dort ist das Projekt garantiert da, weil `gpx-bar.js` `loadGlobalGpx` erst `await sessionActivate()` (setzt `_activeProject`) und DANN `notifyGpxLoaded()` feuert. `refreshUi:true` rendert Info-Felder/Wegpunkt-Liste/Trim-Balken neu; die fixen Checkboxen + Slider haben ids → werden von `restoreHeightControls` gesetzt. **v0.9.402 — Fläche + Höhen-Farbzonen:** `HeightConfig` +`area_fill/area_color/area_opacity(0..100)/area_mode("smooth"|"bands")/fill_stops[{ele,color}]`. Die Fläche unter der Linie ist jetzt konfigurierbar; bei ≥1 Farbzone baut sowohl `_make_html` als auch `drawElevationSvg` einen vertikalen `<linearGradient gradientUnits="userSpaceOnUse" y1=py(eHi) y2=py(eLo)>`, dessen Stops die geteilte Funktion **`_rzFillStops(baseColor, stops, eHi, eSpan, bands)`** liefert (SYNCHRON Backend↔Frontend): Offset je Zone = `clamp((eHi-ele)/eSpan,0,1)`, `area_color` als Basis unten (offset 1); `bands=true` verdoppelt die Stops an jeder Zonengrenze → harte Kanten, sonst weicher Verlauf. Ohne Zonen: flache `area_color`-Füllung. Die Fläche folgt der Höhe unabhängig vom X-Fortschritt (vertikaler Verlauf), funktioniert also mit der partiellen Reveal-Fläche. Frontend: eigene Sektion „Fläche" (`#height-area-fill/-color/-op/-mode`) + dynamischer Farbzonen-Editor `renderFillStops()` (Liste `_fillStops=[{id,ele,color}]`, wie `_manualWps`: add/delete/edit mit `_haPushUndo`, persistiert in `heightanim.fill_stops`, im Undo-Snapshot `fillStops`, in `reloadProjectStateFromActive` geladen). Plumbing via `collectHeightParams()` (`area_*`+`fill_stops`) → `app._height_visual_cfg_kwargs()`. **v0.9.403 — Zonen generisch für 3 Ziele + Generator:** die Farbzonen-Logik ist auf **Fläche / Hintergrund / Linie** verallgemeinert. Frontend: drei Listen `_fillStops/_bgStops/_lineStops` (gemeinsamer `_zoneSeq`), Deskriptor `_zoneCfg(key)` (liefert get/set/listId/modeId/stepsId/gradId/base), generische `renderZoneStops(key)`/`addZoneStop(key)`/`genZoneStops(key)` + `renderAllZones()`. `genZoneStops` teilt `[min,max]` der aktuellen `_currentData.elevations` in N gleiche Bänder (Input `#height-{area,bg,line}-steps`, 2–12) und färbt sie mit `_rzRampColor` (Terrain-Palette `_RZ_TERRAIN` via `_rzLerpHex`) — danach frei editierbar. In `drawElevationSvg` baut der lokale Helfer `_zoneGradUrl(gradId, stops, baseColor, bands)` einen vertikalen userSpaceOnUse-`<linearGradient>` (defs `class="rz-zone-defs"` als erstes svg-Kind) via `_rzFillStops`; angewandt auf Fläche (`areaColor`), Hintergrund (Overlay-Rect nach py-Berechnung, baseColor=`bg`) und Linien-Stroke (baseColor=`lc`). Backend spiegelt mit top-level `_rzZoneGrad(id, stops, baseColor, bands)` (nutzt module-level `eHi/eLo/eSpan/py/PAD_L`), angewandt auf Background-Rect (`BG_STOPS/BG_BANDS`), Fill (`FILL_STOPS`) und Linien-Stroke (`LINE_STOPS/LINE_BANDS`). `HeightConfig` +`bg_mode/bg_stops/line_mode/line_stops`; Persistenz `heightanim.{fill,bg,line}_stops`, Undo-Snapshot `{fill,bg,line}Stops`, Modes über `controls` (ids). Modes `#height-{bg,line}-mode` in der Redraw-Liste. **v0.9.404 — Hintergrund-Zonen optional nur im Diagramm:** Checkbox `#height-bg-clip` (`HeightConfig.bg_clip`, param `bg_clip`). Frontend zeichnet den flachen bg-Rect immer voll (W×H) und legt den Zonen-Verlauf als zweites Rect darüber — bei `bg_clip` mit den Plot-Maßen (`padL/padT/plotW/plotH`) statt Vollbild. Backend (`_make_html`) hat nur EIN bg-Rect, daher bei `BG_CLIP && _bgUrl` zwei Rects: flache Basis (W×H) + Verlauf im Plot (`PAD_L/PAD_T/PLOT_W/PLOT_H`); sonst wie bisher ein Vollbild-Rect. Der Verlaufs-Gradient ist ohnehin auf `py(eHi)..py(eLo)` (= Plot-Oberkante..Unterkante) verankert, deckt sich also exakt mit dem Plot-Rechteck. Checkbox in Redraw-Liste; persistiert automatisch (id → controls). **v0.9.405 — Punkt/Info-Box entkoppelt:** `SHOW_MARKER` (Checkbox `#height-marker`, jetzt Label „Info-Box zeigen") gatet NUR noch die Callout-/Info-Box; der laufende Punkt+Glow hat einen eigenen Schalter `MK_SHOW_DOT` (`HeightConfig.marker_show_dot`, Checkbox `#height-marker-dot` „Punkt zeigen", default true). Frontend: Punkt-Block `if (showDot && _progress>0)`, Callout-Block bleibt `showMarker`. Backend gespiegelt: Punkt-Block `if (MK_SHOW_DOT && progress>0)`, Callout `SHOW_MARKER`. `collectHeightParams` +`marker_show_dot`; Redraw-Liste +`height-marker-dot`; Punktfarbe/-größe (`#height-marker-dot-*`) gehören weiter zum Punkt.

> ⚠️ **Abgelöst seit v0.9.752** durch die Einblendungs-Container (Kapitel „Einblendungen als Container“) — historisch.

> ⚠️ **Historisch (Audit E-13/F-18, 05.10.2026):** seit 0.9.752 gibt es nur noch den Szene-Render. `core/overlayboxen.py`, `core/animator.render/render_frame`, der klassische Render-Weg, `render_engine: klassisch` / `RZ_RENDER_KLASSISCH` und die `tourmap_render/status/cancel`-Brücken sind entfernt — siehe „Einblendungen als Container“ und den Abschnitt zur Entfernung des klassischen Wegs weiter unten. Der folgende Text beschreibt den Stand davor.

**Overlay-Boxen einzeln (v0.9.723):** Drei Ebenen global → Box → Zeile; gespeichert werden nur Abweichungen in `overlay_boxen` (Liste `{id, typ?, enabled?, position?, fields?, titel?, stil?, blende?, zeit?, bezug?, zeilen?}`, Standardboxen `totals|live|ele` lesen enabled/position/fields weiter aus den alten Feldern, Zusatzboxen `box_<zufall>` tragen sie selbst). Neue globale Schlüssel `overlay_exit`, `overlay_blende_s`, `overlay_radius`, `overlay_border_w`, `overlay_border_color`, `overlay_shadow`. **Auflösung in zwei Sprachen, Zeitsteuerung nur in JS:** `core/overlayboxen.py` ↔ `ui/js/overlay_boxen.js` teilen `aufloesen`, `chart_boxen`, `zeit_normal`, `hat_zeitsteuerung` (Python baut damit das Render-HTML, JS die Vorschau; `tests/test_overlay_boxen.py` vergleicht beide unter node). `zustand`/`etappenGrenzen`/`anwenden` gibt es nur in JS — Vorschau, Szene-Render und klassischer Render betten dieselbe Datei ein; der Python-Zwilling lief nur in Tests und ist seit 24.09.2026 weg (Prüfung über `tests/_node.py`). **Zeitmodell:** Zeit-Auslöser (`s`, `start` = Intro-Ende, `ende` = Intro + Animation) kennen ihre Sekunde; Strecken-Auslöser (`pct`, `etappe_start|ende N`) werden über den Streckenanteil des Laufpunkts ausgewertet und merken sich in `mem` die Sekunde, in der sie erreicht wurden (Tempo-Kurven/Übergänge stimmen so ohne Umrechnung). Einblende beginnt am „von“, Ausblende am „bis“ (oder von + `dauer_s`); Rücksprung oder Sprung > 1 s setzt `mem` zurück, ein Standbild hinter dem Auslöser zeigt die Box voll. **DOM:** Box = `[data-ovbox="<id>"]`, Zeile = `[data-f="<fid>"]`, Bezug-Werte je Etappe als `data-stage-values` (`{"<nr>": text, "gesamt": text}`, Klartext, die Zeitsteuerung setzt `textContent`). `rzOverlayBoxen.anwenden(root, boxen, t, frac, stageNr, ctx, speicher)` setzt `visibility`, `opacity`, `--rz-ov-pop` (Box) bzw. `transform: scale()` (Zeile). **Render (klassisch/Alpha):** `_overlay_boxen_html` baut das Box-HTML für beide Wege (vorher zweimal), `_overlay_live_update_js_alle` die Live-Werte aller Live-Boxen (Präfix `<id>-` für Zusatzboxen), `_overlay_boxen_css` Stil je Box/Zeile (Selektor `#<dom-id>[data-ovbox]`, schlägt die Grundregeln), `_overlay_timing_js` bettet `overlay_boxen.js` ein und liest Streckenanteil/Etappe über `window.__rzOvIdx` (setzt `updateOverlays`). `_overlay_font_link` lädt alle Schriften in Gebrauch. Kennzahlen je Etappe: `gpx.etappen_stats(pts)` auf den vollen Punkten (Zählweise wie `etappen_reihen`), im Render als `total_stats["stage_stats"]`, in der Vorschau als `series.stage_stats`. **Vorschau/Szene:** `_ovCfg()` liefert dieselben Schlüssel wie die Render-Parameter (`_ovRenderParams()` hängt die neuen an), `_overlayBoxenRendern` baut aus `rzOverlayBoxen.aufloesen`, Inline-Stil `_ovBoxStil` (WYSIWYG-Spiegel von `_overlay_boxen_css`), `_ovTimingAt(tSec, frac)` im Probelauf (auch Schrittmodus = Szene-Render). Vorher kannte die Vorschau nur harte Zeitfenster — Fade/Pop kam deshalb nie in Szene-Videos an. **Modal** `_ovBoxModal(id, zeile)`: Inhalt in `#ovbox-root`, delegierte Handler (`data-k` = Pfad, `data-erbt` = „wie oben“, `data-z` = Auslöser, `data-feld` = Felder), Änderungen über `_ovAendern` → `_ovSchreiben` (Undo-Schritt, bei Reglern gebündelt je Element über `__rzLastUndoEl`). ⚠️ `rzConfirm` überschreibt den Modal-Inhalt und schließt das Overlay — nach einer Rückfrage öffnet `_ovBoxModal` sich deshalb neu. Liste „Weitere Boxen“: `_ovExtraListe()` (hängt an `_ovRebuildEditors`), dort auch das Ausgrauen der ⏱-Felder, wenn eine Standardbox einen eigenen Zeitpunkt hat. Wächter: `tests/test_overlay_boxen.py` (Modell, Parität, Render-HTML, Alpha-Video gemessen), `tests/test_overlay_boxen_ui.py` (WebKit, echte Brücke, Modal/Undo/Probelauf im Schrittmodus), `tests/test_overlay_boxen_szene.py` (Szene-Render 4K + 1080p gemessen, nur Release).

> ⚠️ **Abgelöst seit v0.9.752** durch die Einblendungs-Container (Kapitel „Einblendungen als Container“) — historisch.

**Overlay-Skin „Frei“ (v0.9.749, 30.09.2026):** Projektschlüssel `overlay_skin` = `kasten` (Standard) | `frei`, Schalter `#anim-ov-skin` (bindSetting, `_ovCfg` / `_ovRenderParams`; `app._overlay_boxen_params` → `AnimatorConfig.overlay_skin`). **Vorschau/Szene:** `_overlayBoxenRendern` setzt `data-skin` auf `#anim-overlay-preview` und `#anim-sk`; CSS unter `.overlay-preview-layer[data-skin="frei"]` in `module.css` (Verläufe = `::before/::after` mit `z-index:-1` im Stapelkontext des Layers); `_ovBoxStil` lässt in „Frei“ Hintergrund/Rahmen/Schatten weg (sonst bräuchte das CSS `!important` gegen den Inline-Stil). **Zahl/Einheit:** jeder Wert läuft durch `rzOverlayBoxen.wertHtml` / `wertSetzen` (`_ovWertHtml` / `_ovWertSetzen` in module.js, `_rzW` im klassischen Render, `bezugWert` für Etappenwerte) → `<span class="ov-u"> km</span>`; `wertSetzen` vergleicht über `textContent` (= Zahl + „ “ + Einheit). Python-Zwilling `wert_teilen` / `wert_html` (Summenzeilen). Regel: nur eine kurze Einheit (≤ 5 Zeichen aus Buchstaben/µ°%/²³) direkt nach einer Ziffer. **Wasserzeichen:** `WM_PILLE` (px 1,6 / py 0,9 in % der Breite bzw. vw, beide Seiten gleich), `_wmObenMittig()` (x = 50 − w/2 − 1,6), `_wmAbstandSetzen()` misst im Layer-Pixelraum und setzt `--rz-wm-unten`, wenn das Logo oben (< 20 %) und mittig (Mitte 30–70 %) sitzt; die Slots tl/tc/tr/tcw nehmen `max(40px·k, --rz-wm-unten)`. Klassisch: `_watermark_html` rechnet dasselbe aus dem Seitenverhältnis des Bildes (PIL) als `calc(y vh + (w·h/b + 2·py) vw + 18·k px)`. **Klassischer Render:** `_skin_frei_css` (Spiegel des CSS-Blocks) + `_skin_verlauf_html` (zwei Divs ohne z-index vor den Boxen, NICHT im Alpha-Export); `_overlay_boxen_css` ohne Kasten. **Schnell-Video:** `overlay_skin: "frei"`, Live-Box `tc` mit dist_done/asc_done/time_elapsed, Profil `bcw`, `watermark_lage` (nur Lage; `schnellvideo_anlegen` verschiebt damit das Wasserzeichen aus den Vorgaben, legt aber keins an). Wächter: `tests/test_overlay_skin.py` (Teiler-Parität JS↔Py, Texte, Vorschau ↔ klassischer Render gemessen: pixelgleich).

**Highlights aus dem Track (v0.9.750, als Schilder seit v0.9.751, 30.09.2026):** Projektschlüssel `highlights_enabled`, `highlights_arten` (Liste aus `HL_ARTEN`), `highlights_stil` (pille|hl_pin|hl_rund|hl_form|hl_pinsel), `highlights_farbmodus` (art|eine), `highlights_farbe`, optional `highlights_groesse` (Standard 30). **Berechnung** `_hlBerechnen(sr, coords, arten)` aus `_ovSeries` (index-gleich zu `currentCoords`): Höhe gleitender Median ±3; steilste Stelle = Steigung über W = clamp(2 % der Strecke, 150, 500) m, ≥ 3 %; Tempo ≤ p98 × 1,15; halbe Strecke; Wegpunkte (max. 12); Start/Ziel < 3 % / > 97 % weg; Abstand < 6 % → Vorrang nach `HL_ARTEN`. **Schilder** `_hlSchilderAbgleichen(leise)`: Auto-Schilder tragen `auto` (Art bzw. `wegpunkte:<Name>`) und `auto_sig` (`_hlSig`: Text, Lage, Stil, Größe, Farbe, Symbol, sichtbar, vor/nach). Passt der Fingerabdruck → ersetzbar; passt er nicht (von Hand geändert) → bleibt, Art gilt als belegt. Keine Änderung → kein Speichern. `leise` setzt `__rzUndoApplying` (kein ⌘Z-Schritt). Nie im Render-Fenster (`__rzRenderMode`), nicht Tour-Map/Reiseroute. Aufrufer: `_hlBeimLaden` (nach `animator_load_gpx`/`applyGlobalGpx` und nach `_spurNeu`; wartet bis `__rzAnimSigns`, Reihe und Linie gleich lang sind), `_hlNeu` (Schalter/Auswahl/Stil/Farben, mit ⌘Z), `__rzSchnellBereit` (vor dem Schnell-Video-Render + `_projectRootFlushNow`, sonst fehlt der 200-ms-Speicherstand in der Szene). Zugriff aufs Schilder-Modul über `window.__rzAnimSigns.spur` (list/normalize/speichern/neuZeichnen). **Zeichen-Engine:** `rzDrawHighlight(o, dpr)` in `ui/js/sign_draw.js` (Weiche am Anfang von `rzDrawSign`), Ortssystem mit Geo-Punkt (0,0), Bild symmetrisch um die senkrechte Achse → icon-anchor „bottom" sitzt auf der Stelle; Text „Beschriftung\nWert", Einheit per `RZ_HL_EINHEIT` klein; Symbole `RZ_HL_ICONS` (Path2D, 24er-Raster), Farben je Art `RZ_HL_FARBEN` (`window.__rzHlFarben`), Formen je Art `RZ_HL_FORM`. `sign_dom.js` zeigt für diese Stile das Canvas-Bild (`__rzHlStile`), keine DOM-Nachbauten. Neues Schildfeld `icon` (Render-Whitelist in `core/animator.py`), `vorschau_s` (nur Vorschau/Szene). **Vorankündigung** `_animSignsVorankuendigung(M)` in `_animSignsApplyMarkerAnchor`: Fenster [Anker − before − vorschau_s, Anker − before + 0,35 s] in Ankereinheiten (÷ Animationsdauer), → `_vorankuendigung(punkte)` (Overlay-Layer `.hl-layer`/`.hl-punkt`, map.project, am Rand geklemmt, `data-ll`). Prüf-Haken `window.__rzHighlights()`, `window.__rzHighlightsAbgleichen(leise)`. Wächter: `tests/test_track_highlights.py`.

> ⚠️ **Abgelöst seit v0.9.752** durch die Einblendungs-Container (Kapitel „Einblendungen als Container“) — historisch.

**Overlay-Spur in der Timeline (v0.9.724, 24.09.2026):** Anker der Zeit sind jetzt `video_start` (s ab Start), `strecke` (Streckenanteil 0..1, wie `_ovTimingAt` ihn aus dem Laufpunkt bildet) und `video_ende` (s vor Ende); die älteren (`s`, `pct`, `start`, `ende`, `etappe_*`) bleiben lesbar. Blenden haben `ein_s`/`aus_s` (fehlt einer → `dauer_s`). **Semantik:** `ui/js/overlay_boxen.js` löst mit `kanten(zeit, ctx)` beide Kanten vorab in Videosekunden auf; die Box ist von `an` bis `aus` da, Ein-/Ausblendung liegen INNEN (zu lange Blenden anteilig gekürzt), am Ende ganz weg. Streckenanker brauchen dafür `ctx.strecke_zeit` = `[[anteil, sekunde], …]`: Vorschau/Szene `_ovStreckeZeit()` (module.js, dieselbe Formel wie der Probelauf: Fortschritt linear in der Anim-Zeit, Trim, Start-Verzögerung, `_paceMap`), klassischer Render `_ov_strecke_zeit()` (animator.py, dieselbe idx-Formel wie die Bildschleife) → `window.__rzOvStreckeZeit`. Ohne Tabelle (Standbild) greift der alte `mem`-Weg. **Leiste:** `ui/js/timeline.js` `setOverlays(liste, {offen, minAnteil})` zeichnet Kopfzeile `ovkopf` + Zeilen `ovbox` (Balken `.tl-ovbar`, Griffe `data-griff=l|r|ein|aus`, Verschieben = Körper), rechnet NUR in Leisten-Positionen und meldet `onOverlayZiehen(id, griff, neu)`, `onOverlayText`, `onOverlayVorschau`, `onOverlayOeffnen`, `onOverlaysOffen`; Geometrie-Änderungen (setTrackFraction/setTrim/setGruppen) melden `onOverlayNeu`. **Modul:** `_ovLeisteAusZeit`/`_ovZeitAusLeiste` (drei Abschnitte wie der Scrubber), `_ovAnkerAusZeit` (Intro → video_start, Animation → strecke, Halten → video_ende; ≥ Ende−0,05 s → `bis: null`), `_ovSpurJetzt` (aus `renderOverlayPreview`), `_ovSpurGezogen` (ein Undo-Schritt je Geste; Anker aus UNGERUNDETER Zeit — ein Trackpunkt sprang sonst bei schnellem Laufpunkt um km). Seitenleisten-⏱ laufen mit (`_ovZeitFelderSync`): bei eigener Zeit fängt ein Capture-Listener die Eingabe vor `bindSetting` ab und schreibt Anker; „bis ≤ von" → `.ist-ungueltig`. **Logbuch im Video + Zahlen je Bewegungsart (24.09.2026):** Die Anzeige je Logbuch-Bereich ist das Feld `anzeige` der Einteilung „Bewegung" (`core/einteilung.ANZEIGEN` = "" · zeigen · blass · raffen · ueberspringen; gesetzt über `einteilung_aktion("aendern", {bids, anzeige})`; der Bereich bleibt „auto“ — Handarbeit nähme ihn aus dem Zusammenfassen im Logbuch —, `zusammenfuehren` → `_anzeige_uebertragen` gibt die Wahl beim Neuberechnen nach der Mitte des neuen Bereichs weiter; Achtung: automatische Bereiche bekommen dabei neue Ids). Brücke `animator_logbuch_bereiche(path)` → Einträge mit art/t0/t1/anzeige und `von`/`bis` als Anteil der Punkte der ganzen Datei (dieselbe Achse wie Tempo-Abschnitte). Animator (`_lbLaden`, `_lbTempo`, `_segStartsSetzen`): raffen/überspringen → `{art:"tempo", faktor: 8 | 200, quelle:"logbuch"}` wird in `paceMapLaden` an die Tempo-Einträge gehängt (nicht gespeichert, nicht in der Tempo-Spur) → Vorschau-Tabelle und `pace_map` des klassischen Renders; blass/überspringen → Masken `[a, b, 0.25]` bzw. `[a, b]` hinter `_segStartsBasis`. Masken mit drittem Wert = Deckkraft: `segMaskExpr`/`gradLueckenStanzen` (Vorschau) ↔ `__rzSegMask`/`__rzGradLuecken`/`__rzPointColors` (Render), Farbe über `mitAlpha`/`window.__rzMitAlpha`. Klassischer Render bekommt `logbuch_masken` (Anteile) → `_seg_masken(cfg, ds_points)`. Liste: Zeile „Alle auf einmal“ (Art → alle `bids` dieser Art in einem Aufruf), Tagesköpfe `.anim-lb-tag` bei mehrtägigen Touren (Ortszeit über `versatz_min`). Bei Reise (mehrere Touren) aus: dort führt der Etappen-Zeitplan. Inspektor: Kontextmenü „Im Video" + Kennzeichnung in der Liste. **Zahlen je Art:** `gpx.arten_stats(pts, bereiche)` (Form wie `etappen_stats`, Schlüssel `art:<art>`, ohne Pause/Übernachtung/unsicher; Spitzentempo aus `_tempo_gefiltert` über den GANZEN Track, sonst rutschen GPS-Sprünge am Abschnittsrand durch den gekappten Median); Vorschau über `series.art_stats` (Brücke `_art_stats_fuer`), Render über `bewegung_bereiche` → `total_stats.art_stats`; `_overlay_stage_values` und `_ovEtappenWerte` mischen Etappen (ab 2) und Arten; Bezug `art:<art>` in `overlayboxen._bezug` ↔ `overlay_boxen.js bezug`; `hat_zeitsteuerung` jetzt bei jedem Bezug ≠ gesamt (vorher nur „laufend" — feste Etappe wurde im klassischen Render nicht gesetzt). Wächter: `tests/test_logbuch_im_video.py`, `test_logbuch.py` (Menü), `test_overlay_boxen.py` (Parität), `test_etappen_linie.py`. **Lage und Klappen (24.09.2026):** Die Overlay-Spur lebt im eigenen Behälter `#tl-ov` VOR `.timeline-cluster-row` (ganz oben). Jede Spur/Cluster-Zeile hat `.lane-klapp` (▾) → Klasse `ist-klein`, gemerkt in localStorage `rz-tl-klein` (Menge der Spur-Arten). Umschalten beim MOUSEDOWN (Capture am Host) — ein Mausklick kam in WebKit nicht als click an. Trim-Griffe: `top: var(--tl-trim-top)` = Unterkante der Cluster-Zeile, gesetzt von `_ovHoeheMelden()` (ResizeObserver auf `#tl-track`). Blend-Punkte sitzen auf der Balken-Oberkante (`top:-5px`), sonst schnappten sie bei schmalen Balken dem Rand den Klick weg. **Leertaste:** Zahlenfelder zählen nicht mehr als Texteingabe; `e.repeat` wird geschluckt. **Mehrere Zeiträume je Box:** `zeit` darf eine Liste sein; aufgelöst stehen alle in `zeiten` (≥ 1, `zeit` = erster; Python `zeit_liste` ↔ JS `zeitListe`, Parität geprüft). `anwenden` nimmt `zustandListe` (sichtbar, sobald einer greift; stärkste Deckkraft gewinnt, je Zeitraum eigener `mem`-Schlüssel `id#i`). Leiste: `segmente` je Box, Balken mit `data-seg`, Doppelklick auf freie Fläche → `onOverlayZeitraumNeu(id, x)`, Rechtsklick öffnet das Fenster (dort ✕ je Zeitraum → `_ovZeitraumWeg`). `_ovZeitenSetzen` sortiert nach Beginn, legt Überlappende (≤ 0,05 s Abstand) zusammen, speichert einen Zeitraum als Objekt, mehrere als Liste. Tour-Map: keine Spur (`_isStaticFrame`). Wächter: `tests/test_overlay_boxen.py` (Kanten, Blenden, klassischer Alpha-Render mit Trackpunkt-Ende gemessen), `tests/test_overlay_spur_ui.py` (WebKit, echte Maus), `tests/test_overlay_boxen_ui.py`.

**Overlay-Gruppen als Karten (v0.9.452, „Hebel 2"):** Die drei Stats-Gruppen (Totals, Live, Höhenprofil) zeigten Position, Zeitfenster und Feldeditor **immer** — auch bei ausgeschalteter Box. Die Detail-Regler jeder Gruppe stecken jetzt in einem `.ov-group-details`-Wrapper, den `_ovSyncGroups()` an der Gruppen-Checkbox führt; die Gruppe bekommt zusätzlich `.ov-group--on` für den Karten-Look. Verdrahtet über `onLoad`/`onChange` der drei `bindSetting`-Aufrufe plus ein `change`-Listener am Master (`#anim-overlays`), Initial-Aufruf beim Mount und erneut bei `onSessionChanged`.

**Abgrenzung zum verworfenen Fein-Tuning:** hier wird **nichts versteckt, was wirkt** — ein ausgeschaltetes Overlay erscheint nicht im Video, seine Position ist also folgenlos. Aktive Overlays zeigen unverändert alle Regler direkt, ohne Aufklappen. Das ist die Linie für weitere Aufräum-Arbeit.

**Gefundene Redundanz:** `syncOverlayConfigVisibility()` (Zeile ~8075) versteckt bei Master-aus bereits `#anim-overlay-groups` komplett. Eine zusätzliche Ausgrau-Regel wäre toter Code gewesen und wurde wieder entfernt — bei Master-aus ist ohnehin die ganze Overlay-Konfiguration weg. **TDZ-Falle:** der Master-Toggle wird weit oben (~Zeile 1294) gebunden, `_ovSyncGroups` entsteht erst bei ~1790 — deshalb ein eigener `addEventListener` nach der Definition statt eines `onChange` in der frühen `bindSetting`-Zeile.

**Sidebar-Reihenfolge + Chips (v0.9.451):** Die Sektionen folgen dem Arbeitsablauf — **Karte → Track → Kamera → Overlays → Schilder → Video** (erst das Bild bauen, dann was drauf liegt). Vorher stand die Kamera hinter dem sehr langen Overlays-Block und las sich wie ein Teil davon. Reine Block-Verschiebung im Panel-Template.

Die Karten-Beschriftungen sind von fünf `.checkbox-row.inline` auf `.chip-row > label.chip-toggle` umgestellt: **gleiche Checkbox-IDs** (`anim-mc-places/roads/poi/transit/admin`), also bindSetting/Undo/Restore unverändert; die Langbeschreibung wanderte in den `title`. Spart ~140 px Sidebar-Höhe, ohne etwas zu verstecken.

**Verworfen (v0.9.449/450 → in v0.9.451 zurückgebaut):** ein „⚙ Fein-Tuning"-`<details>` je Sektion, das selten genutzte Regler eingeklappt hätte. Technisch sauber (IDs blieben, headless verifiziert), aber **Marc wollte es nicht** — er arbeitet mit allen Reglern und ein zusätzlicher Klick pro Regler kostet ihn mehr, als die kürzere Sidebar bringt. **Lehre für weitere Aufräum-Ideen: Verdichten ja (Chips, Reihenfolge, kürzere Labels), Verstecken nein.**

**Notarisierung prüfen — der richtige Befehl (v0.9.448):** `spctl -a -t install <dmg>` und `spctl -a -t open <dmg>` melden bei unseren Releases **„no usable signature"**. Das ist kein Fehler: die DMG trägt nur das **gestapelte Notarisierungs-Ticket**, keine eigene Code-Signatur — `-t install` prüft aber eine Installer-Package-Signatur. Gültige Prüfungen sind `xcrun stapler validate <dmg>` (Ticket vorhanden) und vor allem `spctl -a -vvv <App im gemounteten DMG>` → erwartet wird `accepted / source=Notarized Developer ID`. Für den realistischen Fall die App kopieren, `xattr -w com.apple.quarantine …` setzen und erneut prüfen. **Offener Feinschliff:** `xcrun stapler staple` läuft nur auf die DMG, nicht auf die `.app` darin — beim allerersten Start braucht Gatekeeper deshalb kurz Internet. Sauberer wäre, die `.app` VOR dem DMG-Bau zu stapeln.

**Track-Einfärbung nach beliebiger Datenreihe (v0.9.448):** `track_colors_source` war auf `distance|elevation|speed` beschränkt. Neu ist die Quelle **jede Serien-ID aus dem Daten-Animator-Katalog** (`heightanim.available_series`): `distance` | `ele` | `speed` | `grade` | `<sensor-key>` (FIT/TCX-Extras wie `hr`, `power`, `cadence`, `temperature`). `elevation` bleibt als **Legacy-Alias** für `ele` lesbar (Projekte bis v0.9.447) und wird in `core/animator.py:_make_html` sofort kanonisiert; das Frontend macht dasselbe in `_colorSrcCanon()`.

**Render:** `color_metric_js` liefert jetzt den JS-Ausdruck statt eines festen Konstantennamens — `elevations` / `speedKmh` / `gradePct` für die abgeleiteten Reihen, sonst `__rzFillGaps(sensorSeries["<key>"])`. **Wichtig:** `sensorSeries` enthielt nur Keys aus `overlay_live_fields`; `_overlay_sensor_series_json(..., extra_keys=[...])` nimmt jetzt zusätzlich die Einfärbungs-Reihe auf — ohne das war `COLOR_METRIC` leer und die Puls-Einfärbung wirkungslos (headless verifiziert). `__rzFillGaps` füllt Sensor-Lücken (`null`) mit dem letzten gültigen Wert, spiegelbildlich zu `heightanim._fill_gaps` und `metricArrFor()` im Frontend — sonst reißt der Verlauf ab. Fehlt die Reihe im Track, setzt `advanceFrame` **gar keinen** Gradient (statt die Stop-Werte als Kilometer zu deuten).

**Frontend** (`modules/animator/ui/module.js`): `colorSourceCatalog()` baut die Auswahl aus `_ovSeries` (`ele`/`speedKmh`/`gradePct`/`sensors`) + `_ovSensorFields` (Label/Einheit); `rebuildColorSourceOptions()` füllt `#anim-colors-source` und wird nach jedem GPX-Load über den hoisted Hook `window.__animRebuildColorSources()` gerufen (beide `_ovSensorFields = res.sensor_fields`-Stellen). Ist die gespeicherte Quelle im neuen Track nicht vorhanden, fällt die Auswahl auf `distance` zurück und die (dann unsinnigen) Metrik-Stops werden verworfen. `colorUnitInfo()` leitet Einheit aus dem Katalog und Schrittweite/Nachkommastellen aus der Spannweite der Reihe ab. **Negative Stops:** der frühere `Math.max(0, v)` galt für alle Quellen und hätte Abfahrts-/Frostzonen kollabieren lassen — er greift jetzt nur noch bei `distance` (auch `min="0"` am Eingabefeld).

**Achsen-Konfiguration + Schrift-Skala (v0.9.447):** `SCALE = H/1080` in `heightanim._make_html` beschrieb bis dahin GEOMETRIE **und** TYPOGRAFIE. Für ein Overlay-Chart von 270 px Höhe ergab das SCALE 0.25 → **5-px-Beschriftung**. Neu: `TEXT_SCALE = TEXT_SCALE_CFG > 0 ? TEXT_SCALE_CFG : SCALE` (`HeightConfig.text_scale`, 0 = automatisch = altes Verhalten). Alle **Text**-Metriken hängen jetzt an `TEXT_SCALE`: Achsen (`FONT_SIZE = AXIS_FONT_SIZE * TEXT_SCALE`), `HEAD_H`/`STATS_FONT` + Kopfleiste, Wegpunkt-Fahnen, Marker-Callout (`MK_FS * TEXT_SCALE`). Linienstärken, Punktradius und Stiele bleiben bei `SCALE`. Die Overlay-Aufrufer setzen `text_scale` = Skala der **Video-Auflösung**: `core/animator.py:_charts_html` gibt `s = _overlay_scale(cfg.height, _render_dsf(...))` durch, die Live-Vorschau (`modules/animator/ui/module.js:_chartsPreviewRender`) den Vorschau-Faktor `psc` (`--overlay-scale`) → WYSIWYG. Der Daten-Animator (Vollbild) sendet `text_scale` nicht → `SCALE`, Videos sehen unverändert aus.

Ränder folgen jetzt der Schrift statt `SCALE`: `_labelRoom(unit)` schätzt die Breite aus Zeichenzahl × `FONT_SIZE`, `PAD_L/PAD_R/PAD_B` fallen auf ein Minimum, wenn die jeweilige Achse aus ist. Neue `HeightConfig`-Felder: `show_axes` (Hauptschalter, wie gehabt) + `axis_x_labels`, `axis_y_labels`, `axis_y2_labels`, `axis_x_ticks`, `axis_y_ticks`, `axis_font_size`, `text_scale`. Im JS daraus `AX_X/AX_Y/AX_Y2` (jeweils UND `SHOW_AXES`, `AX_Y2` zusätzlich UND `HAS_B`); Gitter- und Label-Schleifen nutzen `AXIS_X_TICKS`/`AXIS_Y_TICKS`.

**Pro-Diagramm-Übersteuerung:** `resolve_overlay_chart(..., style_over: dict|None)` legt einen Dict über den `style`-Snapshot, BEVOR die `HeightConfig` gebaut wird. Gefüllt wird er von `core/animator.py:_chart_axis_over(ch)` — nimmt nur `show_axes`/`axis_font_size` aus der Diagramm-Karte, wenn gesetzt (clamped 6–80). Die Bridge `animator_chart_preview_html` nutzt dieselbe Funktion, damit Vorschau und Render identisch übersteuern. Die Karten-Werte gewinnen bewusst gegen den Daten-Animator-Stil; „Aus Daten-Animator übernehmen" zieht sie deshalb aus dem Stil nach (`_chartAdopt`). **Frontend-Spiegelung:** `modules/heightanim/ui/module.js` `drawElevationSvg` bildet dieselbe Rand-/Schrift-Rechnung nach (`_room()`, `axFont`, `axGap`) — bei Änderung beide pflegen.

**Diagramm-Overlays im Animator (v0.9.443):** Ein Diagramm-Overlay ist ein voll gestaltetes Daten-Animator-Chart, das im Render als **transparentes `<iframe srcdoc=…>`** über die Karte gelegt und synchron getrieben wird. Zentrale Idee: der Daten-Animator-Zeichenkern (`core/heightanim.py:_make_html`) bleibt **unangetastet** — er wird eingebettet, nicht refactored. **EINE gemeinsame Quelle** für Render und Vorschau → WYSIWYG geschenkt: `heightanim.resolve_overlay_chart(points, cum_dist, style, *, series_a, series_b, width, height, transparent, overrides)` löst die Serien via `resolve_series` auf, mappt den `style`-Snapshot über `_overlay_heightcfg` auf eine `HeightConfig` und ruft `_make_html`. **Datenmodell:** `AnimatorConfig.charts: list[dict]` — je Eintrag `{series, series_b, position (pos-Slot), width, height, opacity, from_s, to_s, style}`; `style` = voller `collectHeightParams()`-Snapshot. **Render** (`core/animator.py`): `_charts_html(cfg, ds_points, cum_dist)` baut je Chart ein `<div class="chart-ov pos-X"><iframe srcdoc=escaped></iframe></div>` (Größe = `base × _overlay_scale`, iframe-Innenauflösung == CSS-Box → Browser rastert am Seiten-DSF, scharf/verzerrungsfrei). `_chart_driver_js` definiert `window.__advanceCharts(distFrac)` + `window.__chartsReady()`. In **`updateOverlays(idx)`** (beide Pfade `_make_html` + `_make_html_alpha`, per replace_all identisch gepatcht): `distFrac = (cumDistM[idx]-cumDistM[0])/spanne` → an alle Chart-iframes → der Chart-Marker sitzt **distanz-genau** unter dem Karten-Punkt (unabhängig von Punktdichte). `window.isReady` UND-verknüpft `__chartsReady` (falls Charts da). srcdoc-iframes sind same-origin (inline via `page.set_content`) → `contentWindow.advanceFrame` über die Frame-Grenze; im Playwright-Screenshot rendern iframes mit (opak UND ProRes-Alpha, per PoC verifiziert). Zeitfenster: seit v0.9.723 über `chart_boxen` + `rzOverlayBoxen.anwenden` (das frühere `_overlay_windows` ist seit 24.09.2026 entfernt). **Vorschau** (`modules/animator/ui/module.js`): eigener Layer `#anim-charts-preview` (NICHT `#anim-overlay-preview`, dessen `innerHTML` bei jedem `renderOverlayPreview()` neu geschrieben wird → iframes würden neu laden). `_chartsPreviewRender(fetchNew)` diff-updatet iframes per `data-chart-id`, holt srcdoc via Bridge **`animator_chart_preview_html`** nur bei Signatur-Änderung (Serie/Stil/Größe/GPX). `_chartsPreviewAdvance(frac)` (aus `_ovUpdateLiveAt`) treibt sie mit derselben `distFrac`. **„Aus Daten-Animator übernehmen":** cross-modul-sicher, weil `app.js` `root.innerHTML` bei Modul-Wechsel nur EIN Modul-DOM hält — der Daten-Animator persistiert bei jeder Änderung `project.heightanim.chart_style = collectHeightParams()` (in `persistHeightWaypoints`), der Animator liest das projektweit über `getActiveProject()`. **Wichtig:** das alte `overlay_elevation_*` bleibt komplett unberührt (additiv, keine Migration).

**Frontend:** `window.TRACK_PICK_FILTER` (Datei-Dialog) + `window.TRACK_DROP_RE` (Drag&Drop-Regex) in `ui/js/gpx-bar.js`; Geotagger-/Animator-Drops nutzen dieselben. Drop-Persist auf `"binary"` (FIT/KMZ sind binär).

### `core/sensors.py` + Sensor-Datenschicht (seit v0.9.330)

Zusatz-Messwerte pro Trackpunkt (FIT-HR/Power/Temp/E-Bike, GPX-Extensions). **Variante B**: kein GPX-Dialekt, sondern angereichertes internes Modell + Sidecar.
- **Modell:** `gpx.TrackPoint.extra: dict[str,float]` (Sensorwerte je Punkt), `gpx.TrackStats.sensor_fields` (`[{key,label,unit}]`). Geometrie/abgeleitet (Distanz/Tempo/Steigung) gehört NICHT in `extra`.
- **Registry `core/sensors.py`:** `FIELD_META` (Key→Label/Einheit, Fallback für Unbekanntes), `FIT_FIELD_MAP`/`FIT_SKIP` (FIT-record-Name→Key), `GPX_EXPORT`/`GPXTPX_READ` (Standard-Extensions), `describe_fields(keys)`.
- **Import (alles lesen):** `imports._parse_fit`/`_parse_tcx` liefern 5-Tupel `(lat,lon,ele,time,extra)`; `_split_rows()` trennt Geometrie/extra. `imports.ensure_gpx` schreibt beim Konvertieren **Geometrie-GPX + `<cache>.sensors.json`** (index-gleiche Reihen, ALLE Felder). `gpx.parse_gpx` liest gpxtpx/gpxpx-Extensions inline (Strava/Garmin-GPX) UND den Reisezoom-Logger-Namespace `rz:` (Android-App, `sensors.RZ_READ`: hdg→heading, pitch, lux, mag, hacc/vacc, batt→battery_soc, temp→temperature … namespace-agnostisch über lokalen Tag-Namen) UND mergt die Sidecar (`_load_sidecar_into`).
- **Export (alles, wofür GPX Felder hat):** `trackio.to_gpx_string` schreibt gpxtpx (hr/cad/atemp) + `<power>`; Nicht-Standard-Felder kann GPX nicht tragen → bleiben in der Sidecar.
- **Downsampling:** `extra` reist mit den TrackPoint-Objekten automatisch mit (wie `ele`).
- **Gotcha:** alte Cache-GPX (vor v0.9.330) haben keine Sidecar → Sensoren erst nach Cache-Invalidierung (Quelldatei re-touch / Cache leeren). Defekte/fehlende Sidecar kippt den Track-Load NIE (still no-op).
- **Tests:** `tests/test_fit_sensors.py` (FIT-Mapping, Export→Import-Roundtrip, Sidecar-Merge, Metadaten/Fallback) + Voll-Template-Smoke (`_make_html`/`_make_html_alpha` mit aktivem `sensor:<key>`).

**Phase 2a — Sensoren als Live-Overlay (seit v0.9.330):** Sensorfelder reihen sich als zusätzliche **Live-Felder** mit der ID `sensor:<key>` in den bestehenden Stats-Editor ein (nur Live-Box; Totals/Tour-Map bleiben unberührt, da zeit-animiert).
- **Bridge `app.animator_load_gpx`:** `series.sensors = {key: [wert_pro_ds_punkt]}` (index-gleich zu `coords`/`cumDistM`) + Top-Level `sensor_fields` (`[{key,label,unit}]`).
- **Render `core/animator.py`:** `_sensor_dom_id(key)`, `_overlay_sensor_series_json(ds_points, field_ids)`. `_overlay_live_rows`/`_overlay_live_update_js` erkennen `sensor:`-IDs (Label aus `sensors.field_meta`, Wert = `sensorSeries[key][idx]`, gerundet + Einheit, en-dash bei null). Beide Templates (`_make_html` + `_make_html_alpha`) berechnen `sensor_series_json` neben `speed_json` und injizieren `const sensorSeries = …` neben `gradePct`.
- **Frontend `modules/animator/ui/module.js`:** `_ovSensorFields` (aus `res.sensor_fields`), dynamischer Katalog `_ovCat("live") = static + sensor:<key>`, `_ovFieldLabel`/`_ovSensorUnit`/`_ovFieldValue`/`_ovUpdateLiveAt` behandeln `sensor:`-IDs. `_ovGetFields("live")` schickt sie als `overlay_live_fields` an den Render. Bei GPX-Wechsel/Reset wird `_ovSensorFields` mitgeleert.
- **Spiegelung:** Tour-Map (`modules/tourmap`) bekommt KEINE Sensor-Felder — Sensorwerte sind zeit-animiert (Live-Box), die Tour-Map ist ein Standbild. Analog zur bestehenden Live-Box-Ausnahme der Spiegelungs-Regel.
- **OFFEN:** Phase 2b (Diagramme/Aggregate pro Feld — Ø/Max-HF als Totals, HF-Zonen-Track-Färbung, Gauges), Phase 3 (Auto-Schilder §15.3).

### ⚠️ Zwei Größen auf der Zeitleiste: Track-Anker vs. Leisten-Position (v0.9.511)

**Das ist die wichtigste Fehlerquelle im Animator.** Auf derselben Leiste
liegen zwei verschiedene Größen:

| Größe | Bedeutung | Wer rechnet darin |
|---|---|---|
| **Track-Anker** | 0..1 über die **gesamte Strecke** | Keyframes, Trim-Griffe, Schilder, Foto-Pins, `render_start/end_anchor` |
| **Leisten-Position** | 0..1 über die **gesamte Zeit** (Intro + Anim + Hold) | Scrubber-Pixelposition, `timeline_progress`, Frame-Nummer |

Umrechnung (`ui/js/timeline.js`): `_trackToBar(a) = ti + a·(tf−ti)` und
`_barToTrack(p) = (p−ti)/(tf−ti)`, mit `ti` = Ende des Intros, `tf` = Ende der
Anim-Phase. **Ohne Intro, ohne Hold und ohne Schnitt sind beide identisch** —
deshalb bleiben Verwechslungen hier extrem lange unentdeckt. Sobald
geschnitten wird, ist die Zeit gestaucht: die Anim-Phase verteilt
`trim_start…trim_end` über die volle Dauer (`coords_per_frame`).

**Regeln:**
- `_tlBar.getScrubber()` / `setScrubber()` sprechen in **Track-Ankern**. Wer
  wirklich die Zeit meint, nimmt ausdrücklich `getScrubberBar()` /
  `setScrubberBar()` — das sind genau drei Stellen (Probe-Lauf-Start,
  Schnappschuss, Modul-Zwischenspeicher).
- Kamera-Keyframes werden am **Track-Anker** ausgewertet, in beiden Welten:
  Vorschau `kamAnker` (in der Frame-Schleife von `startPreview`) und Renderer
  `_kamera_anker(frame)` in `core/animator.py`. In Intro und Hold läuft der
  Anker mit derselben Rate über die Trim-Grenzen hinaus weiter, damit die
  Kamera anfliegen und nachschwenken kann. `_frame_bei_anker()` ist die
  Umkehrung (für die „Ruhige Kamera").
- **Wer eine der beiden Formeln ändert, muss die andere mitziehen.**
  `tests/test_keyframes_am_track.py` rechnet sie gegeneinander und bricht sonst.

### Warte-Zustände (Pflicht-Muster seit v0.9.522)

Marc-Regel vom 21.08.2026: **Jeder Klick, hinter dem mehr als ein
Wimpernschlag Arbeit stecken kann, sperrt seinen Knopf und sagt, was
passiert.** Das eine Muster dafür lebt in `ui/js/util.js`:

```js
const frei = knopfBeschaeftigt("mein-knopf", "modul.busy.x", "Rechne …");
if (!frei) return;          // läuft schon (Doppelklick-Schutz gratis)
await malPause();           // gesperrten Zustand malen lassen
try { … } finally { frei(); }
```

Kein Modul baut das mehr von Hand (`disabled = true` + „⏳"-Text) —
`tests/test_warte_feedback.py` schlägt sonst an. Entstanden beim
20.000-Fotos-Test: Ordner-Scan und Schreib-Prüfung liefen bis zu einer
Minute ohne Feedback, und wiederholtes Klicken erzeugte Doppel-Flows.

### Cloud-Archiv (v0.9.515) — `core/cloud/` + `server/rz-cloud.php`

Hier nur, was beim Anfassen
wichtig ist.

> 🔒 **Seit v0.9.516 versteckt.** `Api._cloud_sichtbar()` ist der einzige
> Schalter. Aus (Vorgabe) heißt: `cloud_status()` antwortet `sichtbar: false`,
> **`core.cloud` wird nicht importiert und der Schlüsselbund nicht gefragt**,
> jede weitere Cloud-Brücke lehnt ab, und die Oberfläche baut weder Anzeige
> noch Abschnitt in den Einstellungen. Anschalten zum Weiterbauen: `RZ_CLOUD=1`
> oder eine Datei `cloud-freischalten.txt` im App-Daten-Ordner. **Vorher
> freischalten, sonst wirkt jede Änderung wirkungslos.** Wächter:
> `tests/test_cloud_versteckt.py`. Weg darf der Schalter erst, wenn
> selbsttätiger Abgleich, Einzeltour-Holen und Papierkorb da sind.

> ⚠️ **Alles ist ZUSÄTZLICH.** Nichts außerhalb von `core/cloud/` importiert das
> Paket, und die Brücken in `app.py` importieren **lazy** — `app.py` startet
> auch ohne `cryptography` und `keyring`. Wer hier etwas ändert, muss das
> erhalten: Der lokale Weg darf durch die Cloud nicht langsamer, umständlicher
> oder zerbrechlicher werden.

**Vier Module, strikt getrennt:**

| Modul | Aufgabe | Fasst NICHT an |
|---|---|---|
| `crypto.py` | Umschläge auf und zu, Passwort, Prüfsummen | Netz |
| `transport.py` | mit dem Server reden | Verschlüsselung |
| `archiv.py` | aus `library.db` Verzeichnis und Umschläge bauen | Netz, Krypto |
| `sync.py` | vergleichen und übertragen | — |

Die Trennung von `crypto` und `transport` ist Absicht: Vermischt man sie,
entsteht früher oder später eine Stelle, an der Klartext über die Leitung geht.

> 🔑 **Kanonischer Tour-Hash = `geo_hash`** (v0.9.529, Pflicht): EINE Tour wird
> überall durch `sessions.compute_track_hash(volle Datei-Koordinaten)` — ohne
> Dateinamen, ohne Downsampling — identifiziert: `tracks.geo_hash` im Archiv,
> Session-Schlüssel in sessions.json (Schema 2), Umschlag-Bindung
> `track/<geo_hash>`, Vorschaubild-Name. **Niemals** einen Hash aus den
> UI-Koordinaten (`res.coords` der Load-Brücken) als Identität verwenden — die
> sind je Modul verschieden downsampled (Animator fix 800, Geotagger 50/km);
> genau daraus entstanden drei Hashes pro Tour, und die Cloud-Umschläge blieben
> ohne Projekte (entdeckt 21.08.2026). `tracks.track_hash` (mit Dateiname) ist
> eine Altspalte, keine Session-Brücke. `session_open_for_track` holt den Hash
> über `_track_geo_hash(gpx_path)` (mtime/size-Cache, von den Load-Brücken via
> `_merke_geo_hash` gefüttert — kein Doppel-Parse); pfadlose Aufrufe finden die
> Session über `ui_hashes`-Aliase (`sessions.find_session_key`). Migration
> Schema 1→2: `sessions.migrate_to_geo_hash` — parst NUR Session-Snapshots,
> nie die Bibliothek (Beta-Tester: 103k Dateien). Wächter:
> `tests/test_cloud_projekte_im_umschlag.py`.

> 🔁 **Kehrseite des Hashes: Reparieren kostet die Sitzung.** Weil die Identität
> an den Koordinaten hängt, ist ein geheilter Track eine ANDERE Tour — mit leerer
> Projektliste. Das ist kein Fehler, sondern der Preis der Wiedererkennung nach
> dem Umbenennen; gemeldet hat es Marc am 27.08.2026 („Stand jetzt muss ich im
> animator dann alles neu bauen"). Antwort: `session_projekte_uebernehmen(
> quelle_hash, ziel_hash)` kopiert ALLE Projekte samt allen Modulbereichen
> (`animator`, `tourmap`, `geotagger`, `heightanim`, `photos`, `signs`) auf die
> Zielsitzung, entfernt dort das leere Standard-Projekt und setzt das zuletzt
> aktive wieder aktiv. Die Quelle bleibt unangetastet.
> **Zwei Fallen beim Anschluss:** (1) Der Quell-Hash muss VOR `loadGlobalGpx()`
> gelesen werden — danach zeigt `getActiveSession()` bereits auf die neue Tour.
> (2) Nach der Übernahme muss `sessionActivate()` erneut laufen, sonst hält die
> Oberfläche die eben kopierten Projekte weiter für nicht vorhanden.
> **Fachlich nicht sauber machbar:** Keyframes, Schilder und Foto-Pins sitzen an
> einer relativen Position (0…1). Wird der Anfang gekappt, verschiebt sich alles
> um genau diesen Anteil. Ein Umrechnen wäre nur mit Zuordnung alt→neu Punkt für
> Punkt möglich, die das Heilen nicht führt — deshalb wird der Vorbehalt
> **ausgesprochen** statt kaschiert (Dialogtext + Warnung ab 5 % Punktabweichung).
> Wächter: `tests/test_projekte_uebernehmen.py`.

> 🗣 **Sichtbarer Text gehört IMMER durch `t()`** (28.08.2026, Pflicht). Ein
> Beta-Tester aus Spanien sah den Knopf „Track wählen …" auf Deutsch — uns fiel
> es nie auf, weil wir die App auf Deutsch benutzen. Genau daran scheitert die
> Selbstkontrolle: Der eigene Text sieht immer richtig aus.
> - In JavaScript: `t("bereich.schlüssel", "Deutscher Rückfall")`. Der Rückfall
>   ist Absicht — fehlt der Schlüssel, steht trotzdem etwas Lesbares da.
> - Im festen Markup (`ui/index.html`): `data-i18n="schlüssel"`,
>   `data-i18n-title=…`, `data-i18n-placeholder=…`. `uebersetzeMarkup()` in
>   `ui/js/util.js` setzt sie beim Laden der Sprache.
> - Neue Schlüssel **immer in alle drei** Dateien (`i18n/{de,en,es}.json`) —
>   gleiche Menge, keine Kopie des deutschen Texts.
> - Ausnahme mit Begründung: `// sprache-ok: …` (ganze Datei) oder
>   `sprache-ok-anfang` / `sprache-ok-ende` (Bereich, etwa für die
>   Sprachtabelle des Notfall-Bildschirms, die ja selbst die Übersetzung ist).
> Wache: `scripts/check_hartkodierte_sprache.py` (im Release-Gate) und
> `tests/test_sprache_vollstaendig.py`.

> 🧺 **Mengen-Sitzungen (`menge:<hash>`, v0.9.559):** Reisen und
> Schwärme speichern am Hash über die SORTIERTEN geo_hashes aller Touren
> (`sessions.mengen_hash`), im selben `sessions`-Speicher — das Präfix
> kollidiert nie mit einem geo_hash, alle Projekt-Brücken funktionieren
> unverändert (sie schlagen nur den Schlüssel nach), und Cloud-Sync/Migration
> übergehen die Einträge (kein Snapshot, kein Umschlag; Cloud = M5).
> Anlegen/Öffnen über `session_open_for_menge(gpx_paths, ablauf)`; der Ablauf
> („reise"|"schwarm") wird im ARCHIV gewählt und reist über
> `window.__rzPendingAblauf` mit. ⚠️ Im Animator gilt die Reihenfolge: ERST
> `sessionActivateMenge`, DANN `_animAddTourPath` — sonst landet die Arbeit in
> der Einzel-Sitzung der ersten Tour. Neustart-Gedächtnis: `last_menge` in den
> Settings; jeder normale Einzel-Load räumt es. Q18a-Fallback: alte
> `extra_tours`-Anhänge an der ersten Tour werden beim ersten Mengen-Öffnen als
> Startstand kopiert. Wächter: `tests/test_schwarm_m1.py`.
>
> 🌊 **Schwarm-Render = Single-Track-Pfad**, NICHT `_render_multi`: bei
> `cfg.tracks_ablauf == "schwarm"` bereitet `_schwarm_touren_vorbereiten` die
> Zusatz-Touren äquidistant auf, `_make_html(..., schwarm_tours=…)` legt Layer
> UNTER dem Haupt-Track an, und `advanceFrame` leitet den Fortschritt aus
> `cumDistM[safe]` ab — dadurch stimmt „gleiche Geschwindigkeit" in jedem
> Verteilungs-Modus, und Trim/fullTrack verhalten sich von selbst richtig.
> Beweis am Bild war `tests/test_schwarm_m1_render.py` (klassischer Render-Weg; mit ihm am 09.10.2026 entfernt — den Schwarm über die Szene prüfen `test_gruppen_*` und `test_menge_*`).

**Fünf Fallen, jede mit einem Test dahinter:**

1. **Prüfsummen über den Klartext, nie über den Umschlag.** Jeder Umschlag
   bekommt ein neues Nonce — über ihn gerechnet wäre jede Tour immer „geändert"
   und die App lüde das Archiv endlos neu hoch.
2. **Feste Zeitstempel im ZIP** (`umschlag_bauen`). Ohne sie entstehen aus
   gleichen Daten verschiedene Bytes, mit derselben Folge wie oben.
3. **Umschläge sind an ihren Namen gebunden** (AES-GCM associated data). Sonst
   könnte ein Server Umschlag A unter Namen B ausliefern, und die
   Entschlüsselung gelänge anstandslos.
4. **Ein leerer lokaler Bestand löscht nichts** (`sync.planen`). Auf einem frisch
   eingerichteten Gerät wäre der erste Abgleich sonst der Befehl, das ganze
   Archiv auf dem Server zu löschen.
5. **Zeitgrenze auf jedem Schlüsselbund-Zugriff** (`keys.ZEITGRENZE`). Wurde ein
   Eintrag von einem anderen Programm angelegt, fragt macOS nach Erlaubnis und
   `keyring.get_password` kehrt bis zur Antwort nicht zurück — erscheint der
   Dialog nicht, hängt der Aufruf für immer. Gefunden am 15.08.2026 in der
   gebauten App: die Zustandsanzeige blieb ohne jeden Fehler dauerhaft leer.

**Neue Abhängigkeiten** (`cryptography`, `keyring`) stehen in
`ReisezoomGPSStudio.spec` unter `hidden` — sie werden lazy importiert und
landeten sonst nicht im Bundle. Genau der Fehler, den `fitdecode` und
`send2trash` dort schon einmal hatten.

**Prüfen:** `tests/test_cloud_*.py` läuft ohne Netz.
`scripts/selftest_cloud.py <adresse>` spielt das ganze Protokoll gegen einen
echten Server durch, samt Angriffsfällen — ⚠️ leert dabei das Archiv, deshalb
besteht es auf „test" in der Adresse.

### Werte am Marker aufziehen (v0.9.512)

Option + Ziehen auf einem **Wert-Marker** (`WERT_LANES` in `ui/js/timeline.js`:
pitch, bearing, zoom, position) ändert den Wert statt der Position. Die
Zeitleiste meldet nur Pixel-Deltas (`onValueDragStart/​onValueDrag/​onValueDragEnd`);
gerechnet, geklemmt und geschrieben wird im Animator (`WERT_ZIEH`, `wertZiehen`).

⚠️ **Der Startwert wird EINMAL beim Anfassen gemerkt** und jeder Zwischenschritt
daraus gerechnet (`start + dx · Schritt`). Vom jeweils aktuellen Wert
weiterzurechnen driftet — und an einem Anschlag (Neigung 85°) käme man nicht
mehr zurück, weil das Klemmen den Startpunkt mitzöge.

⚠️ **Konflikt mit v0.9.505** (Option + Ziehen = duplizieren) ist nach BAUTEIL
aufgelöst, nicht nach Taste: Wert-Marker → Wert ändern, Cluster (🎬) →
duplizieren. Wer das ändert, muss beide Erwartungen bedienen.
`center` fehlt bewusst in `WERT_LANES` — ein Kartenmittelpunkt ist kein
Zahlenwert.

### Keyframes kopieren (v0.9.505)

**Was der Nutzer „Keyframe" nennt, ist ein Bündel.** `timeline_events` ist eine
flache Liste; ein Eintrag hat `kind` ∈ `KF_LANES` (`pitch`, `bearing`, `zoom`,
`center`, `position`) und einen `anchor` (0–1). Alle Einträge mit demselben
Anker bilden zusammen den sichtbaren Keyframe — daher `__cluster` in der
Oberfläche.

`duplicateEvent(ev, zielAnker)` in `modules/animator/ui/module.js`:
`__cluster` kopiert **alle** Events am Anker, ein einzelnes `kind` nur seines.
Rückgabe = Anzahl angelegter Events (0 = nichts passiert).

⚠️ **Kollisionen sind der eigentliche Knackpunkt.** Liegt am Ziel schon ein
Event derselben Art, wird es **ersetzt** (`_kollisionenRaeumen`). Zwei Werte
derselben Eigenschaft an einem Anker sind für `core/timeline.interpolate_camera`
mehrdeutig — sie nimmt willkürlich einen und der andere verschwindet lautlos.
`tests/test_keyframe_kopieren.py` belegt das an der echten Funktion. **Auch
`moveEvent` räumt seit v0.9.505 auf**; vorher konnte man sich die Dublette
einfach durch Ziehen bauen.

⚠️ **Tief kopieren, nicht flach.** `center` ist ein Array — flach kopiert
teilten Original und Kopie dieselbe Position, und ein Verschieben der einen
bewegte die andere heimlich mit. Deshalb `JSON.parse(JSON.stringify(e))`.

**Oberfläche** (`ui/js/timeline.js`), zwei Wege:
* **Alt/Option beim Anfassen** → `_dragging.kopieren`. Während des Ziehens wird
  `onAnchorChange` **nicht** gerufen (das Original darf sich nicht bewegen); der
  Marker wandert nur optisch mit und trägt `.is-copying`. Beim Loslassen stellt
  `refresh()` ihn zurück und `onEventCopy(quelle, ziel)` legt die Kopie an.
  `startAnchor` hält die Ausgangsposition fest, weil `anchor` mitwandert.
* **⌘C/⌘V** → `onEventClipboardCopy` / `onEventClipboardPaste` (Ziel = Position
  des Abspielkopfs). Die Zwischenablage `_kfClipboard` lebt nur im Speicher und
  nur fürs laufende Projekt: Keyframes hängen am Track und an der Position darin
  — was in einem anderen Projekt „dieselbe Stelle" wäre, ist nicht beantwortbar.

⚠️ Der Tastatur-Weg greift nur, wenn die Zeitleiste sichtbar (`host.offsetParent`)
und `_enabled` ist und der Fokus **nicht** in einem Eingabefeld steht — sonst
klaut das Werkzeug dem Nutzer das normale Text-Kopieren.
`scripts/selftest_keyframes.py` prüft genau das im echten Browser, inklusive der
Probe, dass ⌘C im Eingabefeld NICHT bei uns landet.

### Sprache im Backend: nichts Angezeigtes ist hartkodiert (v0.9.507)

**Grundsatz (Marc, 2026-08-13): nirgends darf hartkodiert eine Sprache stehen,
die irgendwo angezeigt wird.** Auslöser war ein spanischer Nutzer, dessen
Videos deutsch beschriftet waren („STRECKE / BERGAUF"), während die Vorschau
korrekt Spanisch zeigte — die Overlay-Labels waren im Renderer einprogrammiert.

Bausteine:

* `core/i18n.py → uebersetzer(lang)` liefert ein `t(key, fallback)` für die
  Backend-Seite. **Dieselben Schlüssel wie die Oberfläche** benutzen
  (`animator.statsfield.<id>`, `sensors.field.<key>`, `heightanim.series.<id>`)
  — Vorschau und Render müssen wortgleich sein.
* `AnimatorConfig.ui_lang` / `HeightConfig.ui_lang` — app.py setzt sie an
  JEDEM Config-Bau über `_ui_sprache()`. Eine neue Render-Config ohne
  `ui_lang=` fällt auf Deutsch zurück; `tests/test_render_i18n.py` zählt die
  Zuweisungen.
* Reihenfolge überall: **Nutzer-Umbenennung > Übersetzung > deutsches
  Fallback.** Die deutschen Katalog-Labels bleiben als Fallback im Code stehen
  (sie enthalten teils HTML-Entities; Übersetzungen werden escaped).
* Fortschrittsmeldungen (`emit(...)`) laufen ebenfalls über `_t` — sie stehen
  im Render-Dialog. Die `log.*`-Zeilen bleiben bewusst deutsch (Support-Logs).
* Der Erste-Schritte-Guide (`ui/js/quickstart.js`) übersetzt beim Öffnen über
  `quickstart.<modul>.<feld>`; die deutschen Texte im File sind nur Fallbacks.

**Seit v0.9.508 vollständig** — Undo-Labels, Backend-Fehlertexte,
Picker-Dateifilter und die Zeitzonen-Ortsbeispiele sind übersetzt (107
Schlüssel). Zwei Prüfungen halten das:

* `tests/test_keine_hartkodierte_sprache.py` — zählt die bekannten Muster
  (Undo-Label ohne `t()`, deutscher Klartext in `"error"`, untersetzte
  `emit()`-Meldung) und bricht, sobald eines wieder auftaucht.
* `tests/test_sprache_ui.py` → `scripts/selftest_sprache.py` — lädt die
  **komplette Oberfläche auf Spanisch** im echten Browser, klickt jedes Modul
  durch und sucht im sichtbaren Text nach deutschen Wörtern. ⚠️ Das ist der
  Unterschied zu `check_i18n.py`: dort wird geprüft, ob Schlüssel EXISTIEREN,
  hier, ob sie BENUTZT werden. Genau dazwischen lag der gemeldete Fehler.

⚠️ **Konstanten, die beim Laden gebaut werden, können nicht übersetzt sein.**
`window.TRACK_PICK_FILTER` war ein fertiges Array — gebaut, bevor die
Sprachdatei über die Brücke da war, also für immer deutsch. Jetzt ein Getter,
der beim Öffnen des Dialogs übersetzt. Bei allem, was auf Modulebene steht und
Text enthält, dieselbe Frage stellen.

⚠️ **Die Beschreibung im Datei-Dialog darf nur Buchstaben und Leerzeichen
enthalten** — pywebviews Windows-Backend prüft sie mit `[\w ]+` und stürzt
sonst ab (Nutzer-Bug v0.9.285). Der Wächter-Test prüft das für alle drei
Sprachen mit.

Bewusst NICHT übersetzt: `log.*`/`applog`-Ausgaben (Support-Logs für Marc),
technische Fehlercodes wie `no_token` (die wertet das Frontend aus), Einheiten
(bpm, W, km/h) und „UTC+2".

### `ui/js/spuren.js` — der Zeitplan eines Projekts (seit 09.09.2026) ⚠️ PFLICHTLEKTÜRE

> **24.09.2026:** Der Python-Zwilling `core/spuren.py` und die alte Verteilregel
> `core/animator.py::_reise_segmente` sind weg — beide liefen nur noch in Tests.
> Gerendert wird über die Szene, die die Vorschau abspielt; es gibt genau EINE
> Fassung. Geprüft unter node über `tests/_node.py`. Die Funktionsnamen unten
> heißen in JS `zeitplan`, `ausProjekt`, `zeilen`, `kameraGruppe`, `ueberlappt`.

Das Modell ist mit Marc in mehreren Runden festgelegt worden. Die Kurzfassung, die man beim Anfassen im Kopf haben
muss:

* **Alle Tracks eines Projekts sind gleich lang** — so lang wie das Video. Ein
  Track ist *Halt + Inhalt + Halt*, und die ganze Anordnung steckt darin, wo
  seine Halte sitzen. „Nacheinander" = Gruppe 2 hat vorne einen langen Halt,
  „gleichzeitig" = keine hat einen. **Startversatz und Blocklänge gibt es als
  eigene Begriffe nicht mehr.**
* **Alles ist eine Gruppe**, auch eine einzelne Tour — auf der Leiste gibt es
  nur EINEN Typ, also keine Fallunterscheidung „Track oder Gruppe?".
* **Der Faktor ist die gespeicherte Zahl, die Länge das Ergebnis** (0,5× =
  doppelte Videozeit). Drei Stufen, jede multipliziert die darüber: Projekt →
  Gruppe → Abschnitt.
* **Projektlänge = Maximum** über alle Gruppen; kürzere werden hinten
  aufgefüllt. Ein Wunsch (`mindest_s`) darf verlängern, **nie** verkürzen.

Das Modul rechnet nur — es kennt weder GPX noch Oberfläche. Wie lang der Inhalt
einer Gruppe bei Faktor 1 wäre, sagt ihm der Aufrufer (aus `core/tempo.py`).
Dadurch ist der ganze Zeitplan schnell prüfbar
(`tests/test_spuren_modell.py` unter node).

| Funktion | wofür |
|---|---|
| `zeitplan(gruppen, roh_s, mindest_s)` | Lage jeder Gruppe + Projektlänge |
| `aus_projekt(animator, roh_s, groesse)` | Umrechnung der heutigen Felder |
| `zeilen(plan)` | welche Gruppen sich eine Zeile teilen — erst die mit Zeilenwunsch (`Gruppe.zeile` ≥ 1, aus dem Ziehen in eine Spur; überlappt dort etwas, rutscht sie in die nächste), dann die übrigen in die erste freie; leere Zeilen fallen weg, `_gruppenPlanRechnen` schreibt die sichtbaren Nummern zurück |
| `kamera_gruppe(gruppen)` | die oberste — sie führt |
| `ueberlappt(a, b)` | **auf den INHALTEN**, nicht den Halten |

⚠️ `ueberlappt` darf niemals die Halte einbeziehen: seit alle Tracks
videolang sind, überlappt sonst jeder mit jedem und jede Zeile klappt auf.

**Umrechnung (§60, Punkt 11):** „reise" → je Tour eine Gruppe, der Vorlauf
wächst um die vorherigen Inhalte und die Übergänge; „schwarm" → EINE Gruppe,
der Startversatz je Tour wird der Vorlauf des Mitglieds. Gerechnet im Speicher,
geschrieben erst bei einer Änderung. `tests/test_spuren_modell.py` hält in vier Fällen
die Etappenzeiten und Übergänge fest, die die frühere Render-Regel
`_reise_segmente` lieferte (Abschnitt 9, `FAELLE_9`). Das ist der Beleg für
„abwärtskompatibel"; wer die Verteilregel ändert, ändert diese Sollwerte bewusst.

### `core/tempo.py` — die Tempo-Kurve (seit 08.09.2026) ⚠️ PFLICHTLEKTÜRE

Das Modell in einem Satz (Marc): **„Alles ist eine Beschleunigung der Tour."**
Grundlage ist eine **Raffung** (`rate`) gegen eine **Basis** — `zeit` (x-fach
gegenüber echt), `strecke` (km je Videosekunde) oder `punkte` (Punkte je
Videosekunde). Die drei Basen sind genau die drei Verteilungen, die es vorher
schon gab (`real`, `even`, `raw`), deshalb laufen bestehende Projekte
unverändert weiter. Über der Raffung liegen **Einträge**, beide an
Streckenanteilen 0..1 verankert wie Keyframes:

```python
{"art": "halt",  "bei": 0.42, "sek": 3.0, "kamera": "nichts"|"orbit"}
{"art": "tempo", "von": 0.20, "bis": 0.55, "faktor": 0.5}
```

`kurve(pts, basis, rate, eintraege, fps, …)` liefert alles auf einmal:

| Feld | Bedeutung |
|---|---|
| `anteile` | Tabelle Bild → Streckenanteil (dieselbe Form wie `pace_index_map`) |
| `dauer_s` | wie lang das Video wird — **ein Ergebnis, keine Eingabe** |
| `sek_strecke` / `sek_halte` | woraus sich das zusammensetzt |
| `halte` | je Halt seine Lage in Videosekunden (`ab_s`, `bis_s`) |
| `rate`, `basis`, `hinweise` | was wirklich gerechnet wurde |

**Ein Halt ist ein Plateau in der Tabelle:** derselbe Streckenanteil steht
mehrere Bilder lang. Deshalb braucht der Renderer keinen Sonderfall — wer die
Tabelle abläuft, hält automatisch an.

`rate_fuer_wunschdauer()` geht den Weg zurück: Aus einer Wunschlänge wird die
Raffung, **mit** den Halten (sie sind ein fester Zuschlag, der Streckenteil
skaliert umgekehrt zur Raffung). Ohne Zeitstempel fällt `_basis_pruefen()` von
`zeit` auf `strecke` zurück und schreibt es in `hinweise` — sonst ergäbe eine
Zeitachse aus lauter Nullen eine Dauer von 69 s statt 12 s (auf 59 echten Touren
gemessen).

**Brücke:** `animator_tempo_map` in `app.py`. Sie nimmt `gpx_path` **oder**
`gpx_paths` — bei einer Reise die Pfade aller Etappen, damit die Raffung für die
ganze Strecke gilt. Beim Aneinanderhängen bekommt jede Etappe eine eigene
`seg`-Nummer und ihren Versatz in `dist_m`/`elapsed_s`; über eine Etappengrenze
wird dadurch weder Strecke noch Zeit gerechnet (`compute_cumulative`-Regel).

**Zeitleiste (`ui/js/timeline.js`, Spur `data-kind="tempo"`).** Die Leiste zeigt
**Videozeit**, die Einträge hängen an der **Strecke** — dazwischen steht die
Kurve. Deshalb:

- `_haltSpanne(e)` zeichnet einen Halt als **Band** über `ab_s..bis_s`, nicht als
  Punkt. Anlauf und Nachlauf (`rolle: "anlauf"/"nachlauf"`) füllen genau die
  Intro- bzw. Hold-Phase der Leiste.
- `_videoAusStrecke()` / `_streckeAusVideo()` rechnen zwischen beiden Achsen um;
  jeder Griff in die Spur geht über `_tempoStelle(clientX)`, sonst greift man
  neben dem, was man sieht.
- **Der Doppelklick wird selbst erkannt** (`_tempoLetzterDruck`, 350 ms): Die
  Spur wird nach jedem Loslassen neu gezeichnet, das angeklickte Element ist
  beim zweiten Klick ein anderes — ein natives `dblclick` kommt nie an.
- `setTempo(liste, halte, kurve, hinweis)`; ein `hinweis` **sperrt** die Spur
  (Etappenfolge, siehe unten) und steht als Tooltip, nicht als Text quer über
  die Bänder.
- **Durchgehend gekachelt** (09.09.2026, Marc: „mach das Tempo in der Timeline
  nach oben und durchgehend … dass man sieht, was wo liegt" — wie der
  Tempo-Editor in Final Cut über dem Clip). `_tempoKacheln()` legt die Einträge
  auf die Leiste und füllt jede Lücke mit einer `grund`-Kachel; gezeichnet wird
  ausschließlich aus dieser Liste. `_tempoGesamtS()` liefert die Gesamtlänge des
  Videos (aus `dauer_s` und der Lage der Anim-Phase) — daraus die Sekunden je
  Kachel. Beschriftet wird nach Platz: ab 68 px Faktor + Dauer, ab 30 px nur der
  Faktor, darunter nichts (ein 1-s-Übergang ist 25 px breit und las sich vorher
  als „1.(").
- **Die Spur steht als ERSTE in `LANES`** — sie gehört über die Keyframe-Spuren.
- `setEtappen([{name, voll, farbe, von, bis}])`: Bei mehreren Etappen trägt jede
  `grund`-Kachel den Namen der Etappe, die dort läuft, mit ihrer Farbe am linken
  Rand — die Kachel IST deren Platz auf der Leiste. Gefüllt aus
  `_etappenAnLeiste()` im Animator (`_reiseBahn.teile` → Leisten-Anteile; das
  geht nur, weil die Bahn gleichmäßig in Videozeit abgetastet ist).
- **Ein Halt lässt sich an den Rändern ziehen** (`art: "halt-dauer"`): Pixel →
  Sekunden über die Spurbreite und `_tempoGesamtS()`, die Statuszeile zeigt den
  laufenden Wert. Gesperrte Halte (Anlauf, Nachlauf, Übergänge) haben keine
  Anfasser — ihre Länge steht an ihrem eigenen Regler.

**Im Animator** (`modules/animator/ui/module.js`): `_tempoEintraege()` hängt an
`_tempoListeVon` (der Projekt-Id) — ohne diese Marke stand beim Projektwechsel
die Liste des vorherigen Projekts noch da. `_tempoAnzeige()` ergänzt die
gesperrten Einträge (Anlauf, Nachlauf, Etappen-Übergänge), die aus ihren eigenen
Reglern kommen und nur gezeigt werden.

### Gruppen: EIN Zeitplan für Etappenfolge, Schwarm und Mischformen (seit 09.09.2026) ⚠️ PFLICHTLEKTÜRE


Jede Tour ist *Halt + Inhalt + Halt*, alle Tracks eines Projekts sind so lang wie das
Video; die Anordnung steckt darin, wo die Halte sitzen. Alles ist eine **Gruppe**
(auch eine einzelne Tour); Faktor auf drei Stufen (Projekt → Gruppe → Abschnitt).

| Schicht | Datei | was sie tut |
|---|---|---|
| Modell | `ui/js/spuren.js` | `zeitplan`, `zeilen`, `ueberlappt` (auf den INHALTEN), `ausProjekt` — einzige Fassung seit 24.09.2026, geprüft unter node (`tests/test_spuren_modell.py` mit den Sollwerten der früheren Render-Regel) |
| Zustand | `module.js` `_gruppen`, `_gruppenPlan`, `_animAnordnung` | die EINE Wahrheit; `_animAblauf` ist nur noch ABGELEITET (eine Gruppe mit N Touren = „schwarm") |
| Aufbau | `_gruppenAufbauen(gespeichert)` / `_gruppenSync()` | gespeicherte `animator.gruppen`, sonst Umrechnung der alten Felder IM SPEICHER; neue Touren nach `_animAnordnung` |
| Kette | `_ketteLegen()` | alle nicht `fest` gelegten Gruppen hintereinander in Listenreihenfolge, Lücke = `ueber_s ?? Flugdauer` (Schnitt = 0) |
| Bahn | `_reiseBauen()` | Zeile 0 des Plans (`zeilen(plan)[0]`) als EINE Bahn: `abschnitte` = vor / inhalt / ueber / nach, Punkte ∝ Zeit |
| Overlay | `_swPrevBauen()` / `_animSchwarmPreviewAdvance()` | alles außerhalb der Bahn: Mitglieder hinter dem Taktgeber (Schwarm-Regel je Modus) und Taktgeber paralleler Gruppen (an der Animationszeit) |
| Kamera | `_reiseKamera()` | automatisch: die OBERSTE Gruppe, deren Inhalt gerade läuft; Lücke = Flug. Echte Keyframes haben Vorrang |
| Leiste | `timeline.js` `setGruppen(zeilen, gesamtS)` | Zeile 0 = Tempo-Spur (`.tl-gruppe`-Kacheln), weitere `data-kind="gruppe"`; Gesten melden `onGruppeZiehen/-Laenge/-Oeffnen/onGruppenStapel` |
| Persistenz | `_animPersistTours()` | schreibt `gruppen` UND leitet die alten Felder daraus ab (`dauer_s`, `ueber_s`, `start_s`, `tours_ablauf`); geschrieben wird nur bei einer Änderung |
| Keyframes | `_keyframePaarSetzen` / `_keyframeAnkerAusPaar` / `_keyframesNachziehen` | Anker = Fortschritt (Zeit); daneben das Paar (Gruppe, Streckenanteil, Versatz im Halt), aus dem der Anker nach jeder Kurven-/Planänderung neu kommt |

**Fallen (alle gemessen):**
- `ueberlappt` NIE auf den Halten rechnen — seit alle Tracks videolang sind, überlappt sonst alles.
- Die Kette lässt sich NICHT aus `zeilen(plan)[0]` ablesen, solange nichts gelegt ist (dann liegt alles bei 0 und Zeile 0 hätte nur eine Gruppe) — sie wird strukturell gebildet (alle nicht `fest`).
- `_gruppenSync()` muss bei JEDER Pool-Änderung laufen (Tour dazu, weg, Sortieren, Haupt-Track geladen) — sonst rechnet die Liste mit dem alten Stand (`gilt: true, bahn: null`).
- `_animPersistTours()` rechnet zuerst den Plan (`_gruppenPlanRechnen`) — sonst stehen die abgeleiteten Längen vom vorigen Stand in der Datei.
- Der Szenen-Weg (`core/szene._seite_vorbereiten`) ist READ-ONLY (`{"szene": "read-only"}`); Persistenz prüft `tests/test_gruppen_projekt.py` über eine schreibbare Brücke.
- Ein Kompositions-Projekt trägt `kontext = menge:<hash>` (core/sessions.mengen_hash) — mit dem geo_hash der ersten Tour öffnet die App eine FREMDE Sitzung.
- Eine neue Zeile schiebt die Leiste nach OBEN (sie hängt unten am Rand) — Prüfstände messen `y` nach jeder Umordnung neu.
- Die Übergabe aus dem Archiv persistiert nur, wenn wirklich eine Tour dazukam (`neu > 0`) — sonst bliebe „bit-genau beim Ansehen" verletzt.
- Der Anker eines Keyframes ist FORTSCHRITT (Zeit in der Anim-Phase), nicht Streckenanteil: so zeichnet ihn die Leiste, so interpoliert `ankerZuZeit`. Deshalb sind zwei Keyframes in einem Halt zwei — und deshalb braucht es das Paar, damit ein Keyframe bei einer Kurvenänderung an seiner Strecke bleibt.
- **Keyframes jenseits der Leiste zählen nicht (19.12.2026):** `eventsMitZeit` (module.js) und `mit_zeit` (core/timeline.py) lassen Kamera-Keyframes weg, deren Anker links von `−ti/anim` oder rechts von `(1−ti)/anim` liegt. Vorher klemmte `ankerZuZeit` sie auf den Rand; das Entdoppeln je Zeit (der spätere gewinnt) ließ dann einen unsichtbaren Keyframe einen sichtbaren am Rand verdrängen. Typisch: Schluss-Flug des Assistenten über langen Halt, danach Halt/Dauer gekürzt. Die Keyframes bleiben gespeichert und wirken wieder, sobald die Leiste sie erreicht. Test `tests/test_keyframe_hinter_ende.py` (Python + JS).
- `_render_multi` ist weg (Phase 6). `_reise_segmente` und `core/spuren.py` sind seit 24.09.2026 auch weg (liefen nur in Tests).

Wächter: `tests/test_spuren_modell.py`, `test_gruppen_vorschau.py`,
`test_gruppen_leiste.py`, `test_gruppen_projekt.py` (echte Brücke), `test_keyframe_paar.py`,
dazu die älteren `test_reise_dauer_vorschau.py`, `test_etappen_*`, `test_tempo_reise_wechsel.py`.

### Aussehen je Track (seit 09.09.2026, v0.9.683)

Die Sektion „Linie" ist `hidden`, ihre Felder (`#anim-lw`, `#anim-line-style`,
`#anim-line-spacing`, `#anim-shadow-strength`, `#anim-glow-strength`, `#anim-pointcount`,
`#anim-color`) bleiben der **Speicher für Track 1** — daran hängen `bindSetting`, der
Render und alle `applyXxxToLayers`. Jede Zusatz-Tour trägt `stil = {width, line_style,
spacing, shadow, glow, reduce_pct}` (persistiert in `extra_tours[i].stil`; fehlt ein Feld,
gilt Track 1). Helfer in `modules/animator/ui/module.js`: `_stilVonHaupt()`,
`_stilSetzenHaupt(patch)` (schreibt in die alten Felder und feuert input/change),
`_stilVon(tour|"haupt")` (wirksamer Stil), `_stilSetzen(ziel, patch)`,
`_dashFuerStil(st, layerW)` (Spiegel von `currentDasharray`), `_tourGeduennt(tr)`
(Punktreduzierung mit Höhen/Zeiten im Gleichschritt, gemerkt in `tr.__duenn`).

Vorschau: `_animDrawExtraToursPreview` legt je Kettenetappe ≥ 1 Ebenen
`mtour-prev-{shadow,glow,line,hl}-<k>` mit dem Stil der Etappe an (Aufräumen per Präfix
`mtour-prev-`); die Schwarm-Ebene `swarm-prev-lines` liest die Breite datengetrieben
(`["get","width"]`). Render: die Kette läuft über die Szene (= dieselbe Oberfläche), der
Schwarm über `core/animator.py` (`SCHWARM_WIDTHS`, Punktreduzierung in
`_schwarm_touren_vorbereiten`); `app.py` reicht `tracks[i].stil` durch. Bewusste
Ausnahme: der Farbverlauf („Mehrere Track-Farben") bleibt Track-1-only. UI: Panel je
Eintrag (`_stilPanelBauen`, offen gemerkt in `_stilOffen`), Dialog
`_stilAlleDialog` über `openModal`. Wächter: `tests/test_track_stil.py`.

Laufpunkt je Track (09.09.2026 abends, Marc: „warum ist das global?"): `stil` trägt auch
`dot_show`, `dot_style`, `dot_size`; Track 1 speichert weiter in `#anim-dot-*` (Block
`hidden`), „Ruhe des Pfeils" bleibt eine Zahl für alle Pfeile. Schwarm-Vorschau
(`_swPrevBauen`): EINE Quelle, Features mit `width/shadow/glow/dk/tube` bzw.
`dotShow/dotStyle/dotSize/brg`, Ebenen `swarm-prev-{shadow,glow,lines[-n] je Muster,
hl,dots,dots-arrow}` mit Filtern (line-dasharray ist nicht datengetrieben → eine Ebene je
Muster; line-translate nicht → Mittel der Schatten). Bei 3D-Gelände nur dann rz-line3d,
wenn keine Tour gestaltet ist (`_swPrevGestaltet`), sonst drapiert wie die Hauptlinie.
Render-Spiegel in `core/animator.py`: `SCHWARM_STIL`, `SCHWARM_DASH`, `SCHWARM_SHADOW_TR`,
Ebenen `schwarm-{shadow,glow,lines[-n],hl,dots,dots-arrow}`, `sw3d_js` mit
`_sw_gestaltet`; `SCHWARM_DOT_ARROW`/`schwarm_dot_haupt_form` sind nur noch Altlast.
⚠️ Persistenz: `stil` MUSS in `_animPersistTours` stehen (extra_tours), nicht nur in
`_gruppenLegacy` — der erste Anlauf hatte es nur dort, die Werte waren nach dem Neustart weg.

Die KETTE wird über die Haupt-Ebenen `preview-*` gezeichnet. Liegt vorne in der Kette eine
Zusatz-Tour (Marc, Rauen: Track 1 in der parallelen Spur, Track 2 in der Kette), gilt für
diese Ebenen ihr Stil: `_bahnStil()` (Stil von `_reiseBahn.etappen[0].tour`, sonst null)
speist `currentLineWidth`, `currentShadowStrength`, `currentGlowStrength`,
`currentDasharray`, `currentLineStyleName` (Röhre) — analog zu `_bahnLinienFarbe`.
`_bahnStilAnwenden()` (nach `_reiseAnwenden`/`_reiseAblegen`/`_stilSetzen`) zieht die
Ebenen nach, ENTKOPPELT per `setTimeout(0)`: `_reiseAnwenden` läuft innerhalb von
`_animDrawExtraToursPreview`, und `applyLineStyle → rebuildPreviewLayers →
_animDrawExtraToursPreview` würde sonst verschachtelt laufen („Source swarm-prev-lines
already exists"). Laufpunkt der Kette: `_dotStilAktuell(frac)` liest die laufende Etappe
(`_bahnAbschnitt(frac).teil`), `dotSetzen` baut die Ebenen beim Etappenwechsel neu.
Log-Spur: `[schwarm-vorschau]` je Aufbau (Stil je Tour, 3D ja/nein, Ebenen).

Übergangsstile (`ueber_stil` der Gruppe, die der Übergang erreicht): `kino` (heraus,
hinüber, heran), `luftlinie` (gerade), `pause` (09.09.2026: Kamera bleibt auf der Sicht
davor, Laufpunkt bleibt stehen — `_reiseImUebergang` liefert false —, der Halt bleibt
im Plan; das Bild springt mit der nächsten Etappe), `schnitt` (kein Übergangs-Abschnitt,
Zeit 0 in `core/spuren.py`/`ui/js/spuren.js`). Entscheidung in `_reiseKamera`.

Höhen der Bahn: die Brücke liefert je Track 800 Punkte, aber 200 Höhen
(`animator_load_gpx`, fürs Overlay gedünnt). `_hoehenAnPunkte(ele, n)` bildet sie per
Index auf die Punkte ab — in `_tourPool`, `_tourGeduennt` und `_reiseSerieBauen`. Vorher
warf der Gleichheits-Test sie weg und das Profil der Reise war eine Gerade.
Wächter: `tests/test_uebergang_pause.py`.

Höhenprofil-Ausschnitt (09.09.2026, „bau den Schalter"): `#anim-ov-ele-scope`
(`overlay_elevation_scope`: `reise` | `etappe`, nur bei Kette > 1 Etappe sichtbar,
`_ovEleScope()`). `_ovEleAusschnitt(idx)` liefert `{von, bis, name, marken}` — bei
„etappe" den Index-Bereich `teile[teilVon[idx]]`, bei „reise" alles plus Marken an den
Etappenbeginnen. `_ovUpdateEleProfileAt` baut Hintergrundkurve, Marken (`.ov-ele-marke`),
Min/Max und Titel neu, sobald sich der Ausschnitt ändert (`_ovEleAusschnittZuletzt`);
`renderOverlayPreview` nutzt denselben Ausschnitt für den Ruhezustand (Ende = letzte
Etappe). Der Render läuft über die Szene (= diese UI); der klassische Pfad ignoriert das
Feld. Prüfstand-Haken `window.__rzOvEle(frac)`.

### Schnell-Video (seit 29.09.2026)

- **Dialog + Ablauf:** `ui/js/schnellvideo.js` (`window.rzSchnellVideo(pfad)`), Einstieg Archiv (`[data-schnellvideo]`, Rechtsklick) und Animator (`#anim-schnellvideo`) — **seit 01.11.2026 ohne Knopf, siehe „Video-Assistent ersetzt das Schnell-Video“**. Holt `schnellvideo_vorschlag`, baut `animatorPatch()` (Backend-Schlüssel wie app.py: width/height/fps/intro_s/duration_s/hold_s/map_style/keyframes_enabled/timeline_events/camera_follow_track/overlay_*/ghost_track_*/schnellkarte), legt per `schnellvideo_anlegen` ein freies Projekt an (Tour gesetzt, `herkunft: "schnellvideo"`), öffnet es wie der Tour-Assistent (Event `rz-projekt-oeffnen`) und startet auf Wunsch den Render, sobald `window.__rzSchnellBereit(pid)` stimmt.
- **Kamerafahrt:** `kamerafahrt(bbox, animS)` erzeugt 7 Punkte × 4 Spuren (pitch/bearing/zoom/center). Anker: Intro < 0, Halten > 1 (1/animS je Sekunde). Zoom nur als `value_offset` zur Einpass-Kamera (formatunabhängig); `center` fest im Überblick, `null` im Flug (Track-Punkt mit `camera_follow_track`); gemischte Abschnitte löst `_interpCenter` auf, `_maybeFlyToInterp` macht den Bogen.
- **Titel- und Schlusskarte:** `animator.schnellkarte = {titel_an, titel, unter, titel_s, schluss_an, felder[]}`, DOM-Ebene `#anim-sk` (Größen in `cqmin`, liegt über `#anim-overlay-preview`), `_skAnwenden(tSec)` aus `_ovTimingAt` (Probelauf/Szene) und `scrubPreview` (Zeit per `_sgZeitAusAnker`). Werte über `_ovFieldValue`. Einstellbereich in Overlays (`#anim-sk-editor`). Die Tour-Map zeigt die Karte nicht (`_isStaticFrame`).
- **Render ohne Speichern-Dialog:** `window.__rzSchnellRender({ziel, name})` → Render-Knopf mit `_skRenderNext` (kein Rechte-Modal, `savePath = ziel` aus `schnellvideo_ziel` in `_renders`). Fertig-Bereich: `_skFertigKnoepfe` → `datei_speichern_unter` (dateischutz `verschieben`, Ziel aus `pick_save_path`) und `datei_teilen` (macOS `NSSharingServicePicker` über `AppHelper.callAfter`, sonst Ordner öffnen).
- **Projektliste:** `core/projekte.alle_projekte` zählt `herkunft == "schnellvideo"` zu „Automatisch angelegt"; `rename` entfernt die Herkunft.
- **Tests:** `tests/test_schnellvideo.py`. **Später:** Fotos mit Halt (§70), Musik (Tonspur in `core/szene._ffmpeg_cmd`), Reisen.

### Dreisprachigkeit — wo Texte übersetzt werden (Stand 29.09.2026, i18n-Durchgang) ⚠️ PFLICHTLEKTÜRE

- **Oberfläche (JS):** `t(key, "Deutscher Rückfall", params?)` (ui/js/util.js), lokale Aliase `T`, `tlT`, `tr`. Nie Text ohne `t()` in toast/openModal/innerHTML/title/placeholder. `index.html`: `data-i18n*`; der Notfall-Startbildschirm läuft vor i18n und hat eine eigene Tabelle `RZ_TXT` (de/en/es).
- **Backend (Python):** in app.py `_ui_t()(key, fallback)`; in core-Modulen `core.i18n.t_aktiv(key, fallback)` / `sprache_aktiv()` (app.py meldet `_ui_sprache` per `sprach_quelle_setzen()` an; ohne Anmeldung, z. B. im Unterprozess, Deutsch). Codes (`grund`, `no_route` …) übersetzt das UI selbst — dort keinen Text zurückgeben.
- **Ins Video/Export Gezeichnetes** (Etappennamen, Quellenzeile, Web-Karten-Export, Daten-Animator-Export) geht über denselben Übersetzer — Vorschau und Video lauten gleich.
- **Gespeicherte Merker bleiben deutsch:** Standard-Projekt heißt im Speicher „Standard" (core/projekte.py erkennt es daran), gezeigt wird `rzProjektName(name)`. Ähnlich `fotos.FEHLTEXT_KEINE_DATEN`, `zeitzone.LAND_ZONE`.
- **Prüfen:** `scripts/check_i18n.py` (Schlüssel de/en/es deckungsgleich), `scripts/check_hartkodierte_sprache.py`, `tests/test_keine_hartkodierte_sprache.py`. Grober Volltext-Scan (viele Fehlalarme, zum Durchsehen): Literale mit deutschen Wörtern außerhalb von `t()` — siehe CHANGELOG 0.9.737.
- **Quellen-Register:** die Anmerkungen (`notes`) stehen übersetzt als `kq.<id>.notes` (app.js `rzQuellenRegisterHtml`). Anbieter, Datensatz, Lizenz und Nennformel bleiben im Original (amtliche Bezeichnung bzw. vorgeschriebene Nennung). `tests/test_kartenquellen.py` schlägt fehl, wenn `notes` geändert wird, ohne de/en/es nachzuziehen.
- **Offen:** macOS-Dateityp-Name im Info.plist, Installer-Anzeigename.

### „Ganz zeigen": Touren als Kulisse statt Ghost-Spuren (seit 28.09.2026) ⚠️ PFLICHTLEKTÜRE

Eine Gruppe hat eine **Darstellung**: `modus: "animiert" | "ganz"`. Felder (Projekt,
`animator.gruppen[]`, gelesen über `_gruppeGanzFelder(g)`, also in `_gruppeNeu`,
`_gruppenAufbauen` und `_animPersistTours` gleich):

| Feld | Bedeutung |
|---|---|
| `modus` | `"ganz"` = die ganze Runde ist auf einmal da; sonst animiert |
| `ganz_s` | Sichtdauer in s; `null` = bis zum Videoende (wächst mit) |
| `blende` | `{ein, aus, ein_s, aus_s}`, Arten `none/fade/pop/both`, Standard fade 0,6 s |

**Zeitplan (`ui/js/spuren.js`):** `istGanz(g)`; eine ganze Gruppe hat `inhalt = ganz_s`,
liegt nie in Zeile 0 (`zeile ≥ 1`), zählt **nicht** zur Videolänge (`dauer` nur aus den
animierten Lagen) und wird am Ende abgeschnitten (`lage.bisEnde`, `lage.ganz`).
`_ketteLegen` überspringt sie, `_gruppenRohS` gibt ihr 0 Budget. Nur ganze Gruppen → die
Länge kommt aus dem Wunsch (`mindestS`). `_gruppeLaengeSetzen` setzt bei ganzen Gruppen
`ganz_s` (bis ans Ende gezogen = `null`) statt des Faktors — alle Wege (Zeitleiste,
Seitenleiste, Prüfstand) gehen darüber.

**Zeichnen (`modules/animator/ui/module.js`):** `_ganzPrevBauen()` (aus
`_animDrawExtraToursPreview`, nach `_swPrevBauen`) baut je Mitglied eine Quelle
`ganz-prev-N` mit der ganzen Route und die Ebenen `-shadow/-glow/-line/-hl` im Stil der Tour
(× `_deckkraft(st)`), eingefügt **unter** `preview-ghost` (`_ganzUnterId`). `_ganzAdvance`
(erste Zeile von `_animSchwarmPreviewAdvance`, läuft also in Vorschau, Probelauf und Szene
gleich) setzt je Bild `visibility`, `line-opacity` und `line-width` aus
`_ganzZustand(g, lage, tA, dauer)` (Einblenden = Deckkraft, Aufpoppen = Breite mit
easeOutBack wie die Overlay-Boxen; kein Ausblenden, wenn bis zum Ende). `_swPrevBauen`
überspringt ganze Gruppen (kein Laufpunkt). `_statsTouren()` / `_tourIstKulisse` halten sie aus
den Stats-Boxen. Die Haupt-Tour-Gruppe kann nicht ganz sein (`_gruppeHatHaupt`).

**Umschalten:** `_gruppeModusSetzen(id, modus)` (Undo-Schritt, Lage bleibt, `fest`, Zeile ≥ 1);
`_tourGanzUmschalten(gpx)` (Tracks-Liste ◼: löst die Tour vorher aus einer geteilten Gruppe);
Zeitleiste `cb.onGruppeModus` / `cb.onGruppeBlende` (`ui/js/timeline.js`: Kachel `ist-ganz`,
Rampen `.tl-ov-rampe`, Griffe `.tl-gruppe-blende[data-blende]`); Gruppenfenster
`gr-modus`, `gr-ganz-von`, `gr-ganz-s`, `gr-ein(-s)`, `gr-aus(-s)` — Übergang und „in der
Reihe" (`[data-nur-animiert]`) sind dort bei „ganz" versteckt.

**Anlegen/Umstellen:** `_ganzTourenAnlegen(pfade, {aussehen, blende, vonS})` — für den
Archiv-Knopf (`window.__rzPendingGhosts`, wartet vorher auf `_animLoadTours`) und die
Umstellung alter Projekte `_ghostsUmstellen()` (am Ende von `_animLoadTours`, nicht im
Render-Modus): Ghost mit Pfad → Tour „ganz" über das ganze Video, hart; Ghost auf einer Tour,
die schon da ist → deren „Ganze Strecke blass zeigen". Nicht ladbare bleiben in
`animator.ghosts` und werden weiter von `_ghostSpurenAufbauen` gezeichnet (Abschnitt nur dann
sichtbar). **Grenze:** der klassische Renderpfad (`core/animator.py`, transparenter Hintergrund)
kennt ganze Touren nicht — gerendert wird über die Szene.

**Aussehen je Tour (neu):** `STIL_FELDER` hat `opacity` (Haupt-Tour: verstecktes
`#anim-line-opacity` → `animator.line_opacity`, `_hauptDeckkraftAnwenden`); Schwarm-Features
tragen `op`, mtour- und Ganz-Ebenen multiplizieren. „Ganze Strecke blass zeigen" je
Zusatz-Tour: `stil.blass_show / blass_opacity_pct / blass_color` → Ebenen
`ganz-prev-blass-N` ganz unten; die Haupt-Tour nutzt weiter `ghost_track_*`
(`preview-ghost`), bedient im Panel.

**Laden (behoben 28.09.2026):** `_gruppenAufbauen` parkt Mitglieder, deren Tour noch nicht im
Pool ist (`_gruppenWartend`), statt sie zu verwerfen; `_gruppenSync` setzt sie an ihren alten
Platz zurück, sobald die Tour da ist. Vorher fiel die Haupt-Tour-Gruppe beim Öffnen raus
(`currentGpx` noch leer) und kam mit Start 0 neu.

Tests: `tests/test_ganz_zeigen.py` (WebKit, echte Brücke: Schalter, Ebenen, Zeitverlauf,
Stats, Kachel, Menü, Haupt-Tour gesperrt, Deckkraft, blasse Strecke, Speichern, Gruppenfenster,
Umstellung, Neuladen), `tests/test_spuren_modell.py` Abschnitt 10.

### Reise: der Zeitplan gehört den Etappen (seit 08.09.2026) — abgelöst durch die Gruppen (oben), Regeln gelten weiter

Eine Reise (`_reiseGilt()`: Ablauf ≠ Schwarm, mindestens eine Zusatztour, erste
Etappe geladen) verteilt die Zeit selbst — `_reiseBauen()` tastet jede Etappe mit
so vielen Punkten ab, wie ihrem Zeitanteil entspricht, und schiebt zwischen zwei
Etappen einen Lauf gleicher Punkte als Übergang ein. Die Bahn ist damit **schon
gleichmäßig in Videozeit**. Daraus folgen drei Regeln, die zusammengehören:

1. **Die Kurve verteilt in einer Reise nichts** (`_paceMap = null`). Zwei
   Verteilungen übereinander wären eine zweite Wahrheit. Die Kurve liefert nur
   noch die Raffung über alle Etappen — zur Anzeige.
2. **Die Dauer ist in einer Reise eine Vorgabe, kein Ergebnis.** `paceMapLaden()`
   schickt darum `rate: 0` (Raffung aus der Wunschdauer ableiten) und
   `_tempoDauerAnzeigen(r, true)` schreibt das Feld nicht.
3. **Die Übergänge kommen zur Dauer dazu** — der Render spielt die Vorschau ab,
   also gilt dieselbe Regel (früher hängte `_reise_segmente` die Flug-Segmente an). Beide fragen
   `animSekunden()`; ohne das war die Vorschau bei einem 104-s-Plan 100 s lang
   und ein 1,0-s-Kinoflug dauerte 0,87 s.

Die Regel lebt nur noch in `ui/js/spuren.js` / `_reiseBauen()` (Wächter:
`tests/test_etappen_zeitplan.py`, `tests/test_etappen_untergrenze.py`,
`tests/test_reise_dauer_vorschau.py`). Sie klemmt eine freie Etappe bei
**0,3 s** ab: Feste Etappendauern gehen vom Budget ab und drückten sonst die
übrigen auf null — lieber wird das Video länger, und `_reiseBilanzZeigen()` sagt
es (`sekFest`, `offenN`, `sekJeOffen`).

### Verteilung der Frames über den Track (v0.9.506)

Die Frame-Schleife läuft über die Punkt-REIHENFOLGE
(`coords_per_frame = n / anim_frames`). Verteilt man die Punkte gleichmäßig
entlang einer Achse, folgt die Animation dieser Achse — **der ganze Umbau steckt
deshalb in einer Funktion**, `_punkte_verteilen(cfg, raw_points)` in
`core/animator.py`. Alles dahinter (Overlays, Sensorreihen, Einfärbung,
Kamerafahrt) bleibt unverändert.

Gerechnet wird in `core/gpx.py`:

* `resample(pts, target, achse=...)` — tastet entlang `dist_m` („even"),
  entlang einer bereinigten Zeitachse („real") oder gibt `downsample()` zurück
  („raw", das Verhalten bis v0.9.505).
* `finde_pausen()` / `pausen_bericht()` — Standzeiten auf der `elapsed_s`-Achse.
* `_zeitachse_ohne_pausen()` — der Kniff: die Pausen werden **in der Achse**
  gekürzt. Damit ist die Pausen-Behandlung kein Sonderfall im Renderer;
  `kappen_auf_s = 0` ergibt „überspringen".

⚠️ **Dieselbe Bewegungsregel wie die Statistik.** `PAUSE_FLOOR_MS` und
`PAUSE_FENSTER_S` sind die Werte aus `compute_moving_and_max()` (60-s-Fenster,
0,6 km/h Netto). Weichen sie ab, meldet die Statistik „2:00 h Stillstand",
während der Animator etwas anderes wegkürzt — eine Differenz, die niemand
erklären kann.

⚠️ **Interpolierte Punkte sind neu.** Vor v0.9.506 waren die gerenderten Punkte
immer echte Messpunkte. `_interpoliere()` mischt deshalb auch die
`extra`-Sensorwerte (Puls, Trittfrequenz), sonst springt die Live-Anzeige,
während sich die Position sanft bewegt. `tests/test_render_pace.py` rendert
jede Verteilung wirklich **und vergleicht ein Bild aus der Mitte** — ohne diese
Probe wäre der Test auch grün, wenn die Wahl gar nichts bewirkt.

⚠️ **Die Vorschau muss mit.** Der Probe-Lauf läuft im Browser über die
Rohkoordinaten und wüsste von sich aus nichts von der Verteilung — er zeigte
sonst immer „wie aufgezeichnet", während das Video etwas anderes tut. Er holt
sich deshalb über `animator_pace_map` eine Tabelle „Fortschritt → Punkt",
gerechnet von **derselben** Funktion wie der Render (`_stuetzstellen`). Die
Tabelle enthält **Anteile (0–1), keine Punkt-Indizes**: die Vorschau arbeitet
mit einer reduzierten Koordinatenliste (800 statt 2951), rohe Indizes klemmten
dort ab einem Viertel am Ende fest. Nach jeder Änderung wird zusätzlich
`_tlBar.updateStatusLabel()` gerufen — `scrubPreview()` rührt die Beschriftung
unter der Zeitleiste nicht an, und ohne den Aufruf zeigt die Karte die neue
Verteilung, die Zahl darunter aber die alte.

⚠️ **Die Vorgabe für neue Projekte steht in `core/sessions.py`**, nicht in der
Oberfläche: ein frisch angelegtes Projekt trägt sofort rund 50 Standardwerte,
später ist „neu" am Inhalt nicht mehr erkennbar. `_project_from_defaults()`
setzt `pace_mode="even"`; fehlt das Feld ganz, ist es ein Projekt von vor
v0.9.506 und bekommt „raw".

⚠️ **Etappen.** Der Zeit-Abtaster benutzt `elapsed_s`, und dort sind die Nächte
zwischen Etappen seit v0.9.483 schon draußen. Wer stattdessen auf
Zeitstempel-Differenzen rechnet, lässt den Punkt bei einer Sechs-Tage-Tour fünf
Sechstel der Animation stillstehen.

⚠️ **Vorgabe ist `"raw"`.** Ein bestehendes Projekt kennt das Feld nicht — mit
einer anderen Vorgabe sähe jede gespeicherte Animation beim bloßen Öffnen anders
aus. Die Oberfläche setzt „even" nur bei einem leeren Animator-Block
(`_istNeuesProjekt`).

⚠️ **`resample()` kann hochinterpolieren**, `downsample()` nicht (das reduziert
nur). Im Animator fällt das nicht auf, weil dort nie mehr Punkte verlangt werden
als vorhanden — wer die Funktion woanders benutzt, sollte es wissen.

### Doppelte Keyframes: Heilung beim Laden (v0.9.505)

Bis v0.9.504 konnte ein Keyframe auf einen belegten Punkt gezogen werden; dann
lagen zwei Werte derselben Eigenschaft am selben Anker und die Interpolation
nahm willkürlich einen. Neu entstehen kann das nicht mehr — in bestehenden
Projekten liegt es aber noch drin.

`heileDoppelteKeyframes()` in `modules/animator/ui/module.js` räumt das beim
Laden auf: von hinten durch die Liste, je (Art, gerundeter Anker) bleibt der
erste Treffer — also der zuletzt angelegte, den der Nutzer im Editor sah.
Gerundet wird auf `KF_TOLERANZ`, sonst gälten 0.30001 und 0.30002 als
verschieden, während die Interpolation sie als denselben Punkt behandelt.

⚠️ **Reihenfolge:** direkt NACH `migrateTimelineAnchorsIfNeeded()` — die
skaliert Anker und kann dadurch erst zwei Werte auf denselben Punkt legen. Beide
Aufrufstellen müssen paarweise bleiben; `tests/test_keyframe_kopieren.py`
prüft das.

Idempotent über `timeline_dedupe_v: 1` im Animator-Block des Projekts.

### Zeitraum und ISO-Wochen im Archiv (v0.9.505)

Der Zeitraum kommt als `von`/`bis` (Datum als `JJJJ-MM-TT`) an und wird in
`_build_where()` aufgelöst — also an derselben einen Stelle wie alle anderen
Filter, damit `query()` und `stats()` nicht auseinanderlaufen. `query()` führt
beide zusätzlich in der Signatur; ohne das fallen sie stillschweigend in
`**_ignored`, und die Liste zeigt weiter alles, während die Statistik schneidet.

⚠️ **Der letzte Tag.** Bis 18.10.2026 wurde gegen `started_at` (ISO-Text **mit
Uhrzeit**, UTC) verglichen und an `bis` ein `z` gehängt, damit der letzte Tag
mitzählt. Seit 19.10.2026 vergleicht der Filter den Ortstag `tag_lokal`
(`JJJJ-MM-TT`, siehe unten) — ohne Uhrzeit, also ohne Anhängsel.

⚠️ **ISO-Wochen gehen nicht in SQLite.** `strftime('%W')` zählt ab dem ersten
Sonntag und weicht am Jahreswechsel ab (1. Januar 2027 = ISO-Woche 53 von 2026).
Garmin und Komoot rechnen nach ISO, also wir auch: `stats()` holt die Zeilen roh
und gruppiert sie in Python über `date.isocalendar()` zu `act_by_week`
(`{"week": "2025-W23", activity, n, km, hours}`). Eine Abfrage, Zuordnung im
Code — nicht in SQL.

In der Oberfläche gilt: der Zeitraum **ersetzt** das Jahres-Feld, solange er
gesetzt ist (`zeitraumAnzeigen()` sperrt es). Zwei Filter auf dieselbe Größe
ergeben sonst ein Ergebnis, das niemand mehr erklären kann.

`tests/test_zeitraum_wochen.py` prüft beide Ränder und die Wochenzuordnung gegen
`isocalendar()`.

#### Tourtag in Ortszeit — `tracks.tag_lokal` (19.10.2026)

`started_at` bleibt UTC-Text (Sortierung, Foto-Zuordnung, Zeitpläne rechnen mit dem absoluten Zeitpunkt). Der
**Kalendertag** einer Tour steht seit 19.10.2026 in eigenen, abgeleiteten Spalten: `tag_lokal` (`JJJJ-MM-TT`, Ortszeit
am ersten Punkt mit Zeit) und `tz_minuten` (Versatz zu UTC dort); `year` ist das Jahr dieses Tages. Gerechnet über
`core/zeitzone.tag_lokal(iso, lat, lon, land)` bzw. `library.tag_felder()` — dieselbe Zone wie das Logbuch
(`zone_fuer`, Land aus dem Ortslauf, sonst aus der Lage). Zeiten ohne Zone gelten als UTC, nie als Rechnerzeit.

- **Wer liest den Tag:** `_build_where` (`von`/`bis` als einfacher Textvergleich, ohne das alte `z`-Anhängsel),
  `datumsbaum`, Monats-/Wochenstatistik in `stats` — alle über die Modulvariable `_TAG_SQL` (`tag_lokal`; nur ein
  NUR LESEND geöffnetes Alt-Archiv ohne Spalte fällt auf `substr(started_at, 1, 10)` zurück).
- **Wer schreibt ihn:** `_row_from_file` (ohne Land), `_upsert` rechnet mit dem Land nach, wenn es schon in der Zeile
  steht, `ort_speichern` nach dem Ortslauf, `_migrate_tag_lokal` beim Öffnen für alle Zeilen mit Startzeit und leerem
  Tag (selbstbegrenzend, öffnet keine Datei: Startpunkt = erster Punkt von `geom`).
- **Oberfläche:** `tourDatumJS(it, opts, loc)` / `tourUhrzeitJS(iso, tzMin, loc)` in `ui/js/util.js` formatieren
  `tag_lokal` bzw. die Uhrzeit mit `tz_minuten` (Zeitzone UTC im `Intl`-Aufruf); ohne die Felder bleibt es beim
  `Date` des Rechners. Archiv (`fmtTourDate`), Tour-/Reise-Seite, Tourenwahl und Medien-Suche nutzen sie; das
  Schnell-Video bekommt `versatz_min` aus `schnellvideo_vorschlag`.

Wächter: `tests/test_tourtag_ortszeit.py` (Kern, Migration, Datumsgrenze, Silvester, Land) und
`tests/test_tourtag_ortszeit_ui.py` (WebKit in `America/New_York`).

### Sammelposten im Fortbewegungs-Filter (v0.9.504)

`library.ACT_GROUPS` fasst Arten zusammen (`rad`: rad/rennrad/gravel/mtb/ebike,
`fuss`: wandern/spaziergang/laufen). Im Filter kommen sie als `grp:rad` an —
eigenes Präfix, weil es eine echte Art namens `rad` **gibt** und beide sich sonst
verwechseln ließen.

Aufgelöst wird in `_build_where()`, nicht in der Oberfläche: Liste, Karte und
Statistik gehen alle da durch, damit die Statistik garantiert dasselbe zählt,
was die Liste zeigt. Eine unbekannte Gruppe ergibt `1=0` — **nichts**, nicht
alles; sonst zeigte ein Tippfehler stillschweigend das ganze Archiv.

⚠️ Die Aufteilung steht **zweimal**: einmal hier, einmal in
`modules/library/ui/module.js` (die Vergleichstabelle gruppiert im Browser, weil
sie ohnehin fertige Jahreszeilen bekommt). `tests/test_activity_groups.py` liest
beide und vergleicht sie — und prüft, dass jede genannte Art in `ACTIVITIES`
existiert. Fehlt eine, filtert der Sammelposten still daran vorbei: die Summe
ist zu klein und es gibt keinen Fehler.

⚠️ **Beim Schreiben von Archiv-Tests:** Nutzer-Eingaben hängen am `geo_hash`,
nicht am Pfad. Zehn Dateien mit identischer Geometrie sind **eine** Tour, und
`set_activity` setzt alle gleichzeitig. Testdateien brauchen je eigene
Koordinaten — darauf ist der Gruppen-Test beim ersten Schreiben hereingefallen.

### ⚠️ Render-Ausgabe: Teildatei braucht ein ausdrückliches Format (v0.9.503)

**Der teuerste Fehler des Projekts bisher — vier Releases lang war jeder Render
kaputt.** Seit v0.9.499 schreibt der Render nach `_teildatei(cfg.output_path)`,
also `<name>.mp4.rzpart`. ffmpeg leitet das Ausgabeformat aus der Endung ab und
kennt `.rzpart` nicht:

    Unable to choose an output format for 'x.mp4.rzpart';
    use a standard extension for the filename or specify the format manually.

ffmpeg beendet sich damit **sofort**. Weil der Pipe-Puffer die ersten Frames
schluckt, kommt der Abbruch verzögert und als `BrokenPipeError` — ohne Bezug zur
Ursache. `_muxer_fuer(ziel)` rechnet deshalb auf dem **echten** Ziel (`.mp4`,
`.mov`, …) und beide `ffmpeg_cmd` übergeben `-f <muxer>` vor dem Dateinamen.

⚠️ **Wer die Teildatei-Mechanik anfasst, prüft beides:** dass `-f` gesetzt bleibt
und dass `_muxer_fuer` auf `cfg.output_path` rechnet, nicht auf der Teildatei.
`tests/test_render_muxer.py` fragt dazu das echte ffmpeg — inklusive der Probe,
dass es **ohne** `-f` weiterhin scheitert (sonst wäre der Schutz überflüssig
geworden und man merkte es nicht).

**`_ffmpeg_gestorben(...)`** — bei `BrokenPipeError` wird jetzt der
stderr-Puffer ausgelesen und geloggt, statt die Ausnahme durchzureichen. Vorher
lag ffmpegs Begründung im Puffer und wurde weggeworfen: ein Nutzer schickte
sechs Berichte mit immer demselben nackten „Broken pipe". Genau deshalb blieb
der Totalausfall oben so lange unentdeckt.

**Lehre für die Prüfkette:** `tests/test_animator_render.py` hätte es beim
ersten Lauf gefunden — er rendert wirklich. Er ist als „langsam" aus der
Standardreihe ausgenommen und lief bei keinem der vier Releases. Wo ein
schneller Ersatz möglich ist (hier: ffmpeg direkt befragen), gehört er in die
Standardreihe.

### `_mapbox_gl_head()` — Kartenbibliothek aus dem Bundle (v0.9.503)

Der Render holte `mapbox-gl.js` bei **jedem** Lauf von `api.mapbox.com`, obwohl
`ui/vendor/mapbox-gl.js` (1,5 MB, identische Fassung 3.12.0) mitgeliefert wird
und die App-Oberfläche sie längst von dort nimmt. Hinter einer Firewall:
`ERR_NETWORK_ACCESS_DENIED` → `mapboxgl is not defined` → Abbruch.

Eingebettet statt verlinkt, weil die Render-Seite über `page.set_content()`
entsteht und damit keine Basis-Adresse für einen `file://`-Verweis hat. Fällt
auf die CDN zurück, wenn die Dateien fehlen. Die Kartenkacheln kommen weiterhin
von Mapbox — das hier spart nur den Bibliotheks-Download.

### Einstellungen: `_settingsStand()` als einzige Quelle (v0.9.503)

`openSettingsModal()` baut das Formular, `_bindSettingsModalHandlers()` wertet
es aus. Beim Aufteilen blieben **acht** Werte in der ersten Funktion liegen,
während die zweite darauf zugriff → `ReferenceError` beim Klick auf „Speichern",
und es wurde gar nichts gespeichert.

⚠️ JavaScript meldet das erst beim Ausführen — kein Linter, kein Syntaxcheck und
kein Seitenaufbau findet es. `tests/test_settings_scope.py` prüft deshalb die
**Regel**: kein in `openSettingsModal` deklarierter Name darf im Handler
vorkommen. Wer ein Feld ergänzt, ergänzt es in `_settingsStand()` — dann haben
beide Seiten es.

### `core/drops.py` — Aufräumen der Drag-&-Drop-Ablage (v0.9.502)

⚠️ **Ein Leck, das drei Monate lief.** Die Oberfläche kommt beim Ziehen nicht an
den echten Dateipfad, liest also den Inhalt und schickt ihn als base64 ans
Backend, das ihn unter `_drops/<id>/` ablegt (`app.py`, `DROPS_DIR`). Diese Kopie
wurde **nie** entfernt — es gab im gesamten Code keine Stelle, die das getan
hätte. Auf dem Entwicklerrechner: 110 Ordner, 392 GB, Platte zu 94 % voll.

`aufraeumen(drops_dir, sessions_datei)` läuft beim Start im
`library-startup`-Thread. Gelöscht wird nur, was **beide** Bedingungen erfüllt:

1. **Keine Sitzung verweist darauf.** Ein Projekt kann eine gezogene Datei
   dauerhaft benutzen — dann ist die Kopie unter `_drops/` die einzige, die es
   noch gibt. ⚠️ Der Ordnername ist **NICHT** die Sitzungs-ID (10 gegen 16
   Zeichen); ein Namensvergleich hätte auf dem Testrechner alle 110 Ordner als
   verwaist eingestuft, auch die drei in Benutzung. Die Verweise kommen deshalb
   per Regex `_VERWEIS` aus dem **Rohtext** von `sessions.json` — bewusst nicht
   über die Struktur, damit ein neues Feld mit einem Drop-Pfad nicht still
   übersehen wird.
2. **Älter als `KARENZ_TAGE` (2).** Zwischen dem Anlegen des Ordners und dem
   Speichern der Sitzung liegen Sekunden; ohne Frist könnte ein Lauf genau
   dazwischen treffen. Das Alter zählt nach dem **jüngsten** Eintrag im Ordner,
   nicht nach dem Ordnerdatum — sonst gilt ein aktiv befüllter Ordner als alt.

Ist `sessions.json` unlesbar, wird **gar nichts** gelöscht (`ok: False`,
`grund: sessions_unlesbar`) — lieber Speicher verschwenden als Daten verlieren.
Gelöscht wird endgültig, nicht in den Papierkorb: es sind Arbeitskopien, und
300 GB in den Papierkorb zu schieben gäbe den Platz gerade nicht frei.

`analysiere()` liefert dasselbe als Vorschau, ohne etwas anzufassen — für Tests
und für einen möglichen Knopf im UI. `tests/test_drops_aufraeumen.py` deckt vor
allem ab, was **nicht** wegdarf.

### Papierkorb + „?"-Erklärblasen (v0.9.502)

**`library._in_den_papierkorb(p)`** — ⚠️ Bis v0.9.501 stand auf dem Knopf „In den
Papierkorb", aber der Code verschob die Datei nur auf macOS wirklich dorthin
(Finder via `osascript`). Auf Windows landete sie in `Path.home()/"Trash"`, also
`C:\Users\<Name>\Trash` — ein selbst angelegter Ordner, NICHT der Papierkorb.
Sie tauchte dort nie auf, war nicht wiederherstellbar und wurde nie geleert.

Reihenfolge jetzt: `send2trash` (alle drei Systeme, Windows über die Shell-API,
Linux mit `.trashinfo` also inklusive Zurücklegen) → macOS-Finder als Rückfall →
Ordner verschieben als letzter Rückfall. Der Rückgabewert trägt
`echter_papierkorb: bool`, damit die Oberfläche nichts verspricht, was nicht
stimmt.

⚠️ **Seit 09.10.2026:** Der Finder-Rückfall greift nur noch, wenn `send2trash` FEHLT (ImportError). Lehnt
`send2trash` ab — typisch „Das Volume hat keinen Papierkorb“ auf einem NAS über SMB —, wirft die Funktion
`library.KeinPapierkorb` und lässt die Datei liegen: Finder-`delete` löscht auf solchen Laufwerken sofort (518 Doppelte
landeten so nur dank `#recycle` des NAS nicht im Nichts). Aufrufer: `fotos_doppelte_wegraeumen` zählt sie als
`n_kein_papierkorb`, `library_trash` meldet `kein_papierkorb` und entfernt die Projekte erst nach dem Papierkorb.
Die Funktion trägt kein `@_locked` mehr (sie fasst die Datenbank nicht an). Test `test_doppelte` E.

⚠️ `send2trash` steht in `requirements.txt` **und** als `hiddenimport` in der
Spec. Ohne den Spec-Eintrag fehlt es im Bundle, der Import scheitert still und
Windows fällt auf genau den Weg zurück, der repariert werden sollte.
`tests/test_papierkorb.py` prüft beides.

**`util.initHelpTips(scope)` / `util.helpTip(text)`** — die „?"-Erklärblasen. Lagen
bis v0.9.501 nur im GPX-Inspektor; seit v0.9.502 in `ui/js/util.js`, benutzt von
Archiv und Inspektor. Native `title`-Tooltips sind in einer WebView unzuverlässig,
deshalb ein eigenes Popup mit `position: fixed` (darf aus scrollbaren Panels
herausragen). Der Helfer hört per Delegation auf `.rz-q` **und** `.gpxi-q` — die
zweite Klasse nur, weil das Inspektor-Markup sie an sieben Stellen benutzt. Neuer
Code nimmt `.rz-q` bzw. gleich `helpTip()`. CSS in `ui/css/app.css`.

⚠️ `initHelpTips` muss je Modul-Mount einmal auf dem Wurzelelement laufen, sonst
bleiben die Symbole stumm. Im Archiv steckt der Aufruf in `renderDetail`, weil
die Knöpfe bei jedem Auswahlwechsel neu entstehen.

### `core/fitmeta.py` — Tour-Ebene aus FIT (seit v0.9.501)

`core/sensors.py` deckt Werte **je Trackpunkt** ab. Alles, was die **Tour als
Ganzes** beschreibt, fiel bis v0.9.500 weg: `_parse_fit` sprang über jeden
Frame, der nicht `record` hieß.

- **Gelesen** (`TOUR_FRAMES`): `session` (Ø/Max/Min-Puls, Kalorien, Trittfrequenz,
  Leistung, Temperatur, Atemfrequenz, SpO₂), `sport` (Sportart, Unterart, frei
  vergebener Profilname), `device_info` (Hersteller, Produktname),
  `weather_conditions` (Temperatur, gefühlt, Wind, Bewölkung, Luftfeuchte).
- **Bewusst NICHT gelesen:** `user_profile` (Ruhepuls, Alter, Geschlecht, Größe,
  Gewicht — beschreibt den Menschen, nicht die Tour), Trainingslehre
  (`_TRAININGSLEHRE`: Zonen, Trainingseffekt, Normalized Power, TSS, HRV,
  Pedal-Analytik) und Seriennummern (`_PERSONENBEZUG`). `lap` ist noch offen.
- **Roh + kuratiert:** der gefilterte Rohblock geht als JSON in `tracks.fitmeta`;
  nach draußen geht nur `ANZEIGE` (Key → Label/Einheit) über `anzeige_paare()`.
  Grund: der Neu-Import ist der teure Teil — ein Feld später freizuschalten darf
  kein erneutes Einlesen tausender Dateien auslösen. Gemessen an vier echten
  Garmin-Dateien: 23–50 belegte Felder, ~1,2 KB je Tour.
- **Sportart → Fortbewegung:** `aktivitaet(meta)`; `_SUB_SPORT` schlägt `_SPORT`,
  `e_biking` schlägt beides. ⚠️ **Jeder Zielwert MUSS in `library.ACTIVITIES`
  stehen** — sonst lehnt `set_activity` ihn ab. `tests/test_fit_tourmeta.py`
  prüft genau das.
- **Kennwerte im UI:** Einträge mit `code: True` (Sportart, Unterart, Hersteller,
  Wetterlage) tragen ein FIT-Kennwort, keinen Anzeigetext. Die Oberfläche
  übersetzt über `library.fitval.<wert>` und macht Unbekanntes wenigstens lesbar
  (`wahoo_fitness` → „Wahoo Fitness"). ⚠️ Jede Art in `_SPORT`/`_SUB_SPORT`
  braucht die drei Sprachschlüssel, sonst steht ein englisches Kennwort im UI.

**Weg durch die Schichten:**
`imports._parse_fit(path, meta_out)` sammelt in **derselben** Frame-Schleife
(ein zweiter Lesevorgang verdoppelte bei 23000 Punkten die Importzeit) →
`parse_track(path, meta_out)` → `ensure_gpx` schreibt es als `"tour"` in die
vorhandene `<cache>.sensors.json` → `gpx._load_sidecar_into` gibt es zurück →
`TrackStats.tour_meta` → `library._row_from_file` füllt `fitmeta`,
`fit_profile` und `activity`.

**Gotchas:**
- **Alter Cache.** `imports._cache_veraltet(gpx_out, ext)` erkennt eine Sidecar
  ohne `tour`-Schlüssel und baut sie einmalig neu. Deshalb schreibt
  `write_sidecar` für FIT den Block **auch wenn er leer ist** — der Schlüssel
  selbst ist die Auskunft „stammt aus einer Version, die die Tour-Ebene kennt".
- **Bestehende Archive.** Der Scan überspringt unveränderte Dateien und öffnet
  sie gar nicht. `library._migrate_fit_neu_lesen` (Schema 1 → 2) setzt deshalb
  einmalig `mtime = 0` für alle FIT-Zeilen; danach greift der Cache wieder
  normal. Der alte Schema-Stand wird in `open_db` **vor** dem Überschreiben
  gelesen — sonst liefe nie eine Migration.
- **`fitmeta` ist eine große Spalte** (`_GROSSE_SPALTEN`) und wird von `query()`
  NIE mitgelesen — auch nicht mit `with_geom`. Nur `get_track` holt sie, und
  `_to_dict` ersetzt sie durch `fit_fields` + `fit_raw_n`.
- **Rangfolge der Fortbewegung:** Raten → FIT → von Hand. Die Hand-Korrektur
  kommt in `_apply_meta` obendrauf und überlebt jeden Neu-Scan.

### `core/gpx.py`

**Hauptfunktionen:**
| Funktion | Zweck |
|----------|-------|
| `parse_gpx(path) -> (List[TrackPoint], TrackStats)` | Liest GPX, kumuliert Distanz/Zeit/Auf-/Abstieg |
| `downsample(pts, target) -> List[TrackPoint]` | Gleichverteiltes Subsampling, behält Start/Ende |

**Wichtige Details:**
- Alle Zeiten werden auf **UTC normalisiert** (Punkte ohne tz erhalten `timezone.utc`)
- `TrackPoint.dist_m` und `elapsed_s` sind **kumuliert** ab Track-Start
- Auf-/Abstieg mit 1-m-Schwellwert (Rausch-Filter, sonst zu hohe Werte bei verrauschten Höhendaten)
- Haversine-Formel für Distanz (R = 6371000 m)
- Bei GPX **ohne Zeit-Tags** wird `elapsed_s` aus dem vorherigen Wert übernommen (i.d.R. 0)

### `core/geotag.py` — Zuordnung Foto → Trackpunkt

`match_photos()` sucht zu jeder EXIF-Aufnahmezeit den zeitlich nächsten Trackpunkt
(`bisect` über die Punkte mit echter Zeit). Zeitzonen und Pro-Kamera-Versatz werden
vorher verrechnet — siehe Docstring.

#### „Unsichere Position" bei Aufzeichnungslücken (v0.9.499)

Fällt ein Foto in eine **Lücke** im Track, bekommt es weiterhin den nächstgelegenen
Punkt — und das ist meistens richtig. Der Denkfehler, der hier fast eingebaut worden
wäre: über die **Dauer** der Lücke zu urteilen. Marc hat ihn aufgedeckt:

> „Wenn ich ins Wirtshaus gehe und da drin ein Foto mache und der dann mit dem letzten
> Trackpunkt, der wahrscheinlich am Eingang des Wirtshauses liegt, verortet wird, passt
> das doch."

Genau so ist es. Beim Wirtshaus ist die Zuordnung **richtig**, egal wie lang die Pause
war. Falsch wird sie nur, wenn während der Lücke **Strecke gemacht** wurde: leerer Akku
und zwei Stunden weitergewandert, oder Aufzeichnung pausiert und mit der Seilbahn hoch.

Deshalb entscheidet die **Luftlinie zwischen dem Punkt vor und dem nach der Lücke**,
nicht deren Dauer:

| Größe | Bedeutung |
|---|---|
| `GAP_MIN_SECONDS` (60 s) | Ab wann eine Zeitspanne überhaupt als Lücke gilt — darunter ist es normaler Aufzeichnungstakt |
| `GAP_MAX_METERS` (150 m) | Bis hierher gilt Stillstand (Wirtshaus, Parkplatz, Gipfelrast). Darüber war man unterwegs → Position geraten |
| `PhotoMatch.unsicher` | Ergebnis dieser Prüfung |
| `.gap_seconds` / `.gap_meters` | Für die Anzeige — „12 min Lücke, 2,0 km weiter" |

⚠️ **Die Zuordnung selbst ändert sich dadurch nicht.** Das Foto bekommt dieselben
Koordinaten wie vorher und wird ganz normal geschrieben; `unsicher` ist reine
Zusatzinformation. Wer das zu einem Schreib-Ausschluss macht, nimmt dem Nutzer eine
Position weg, die in den meisten Fällen brauchbar ist — und nachfragen scheidet aus, bei
200 Fotos wäre das ein Dialog-Trommelfeuer.

In der Brücke (`app.py`) fällt `unsicher` weg, wenn das Foto **eigenes GPS** mitbringt
(`pos_src == "exif"`) — dann kommt die Position gar nicht aus dem Track.

Oberfläche: gelbes Zeichen auf der Kachel (`.badge.unsicher`), ein Chip mit den Zahlen,
eine Zeile in der Übersicht und ein eigener Filter (`_gtFilter === "unsicher"`). Die
Zahl ist eine **Teilmenge** von „Im Track" und wird dort nicht abgezogen.

Geprüft in `tests/test_geotag_luecken.py`: Wirtshaus, Seilbahn, leerer Akku, normale
Aufzeichnung, beide Seiten der Schwelle, kurze Aussetzer — und dass der zugeordnete
Punkt derselbe bleibt.

### App-Icon
- Source-Image: `assets/icon_1024.png` (von `scripts/make_icon.py` generiert)
- macOS-Format: `assets/icon.icns` (per `iconutil` aus 10-stufigem `.iconset`)
- PyInstaller-Spec: `app = BUNDLE(coll, name=..., icon="assets/icon.icns", ...)`
- Neu generieren: `python scripts/make_icon.py`
- Design: Squircle mit Gradient, Pin in `#ff6b35`, Track-Linie mit Glow

### Lokalisierung (i18n)
- **Sprachfiles**: `i18n/<code>.json`, flach key→value
  - `_meta.label_en` / `_meta.label_native` für Settings-Dropdown
  - Verfügbare Sprachen werden zur Laufzeit aus Verzeichnis gelesen
- **Backend** (`core/i18n.py`):
  - `set_i18n_dir(path)` — wird beim App-Start aufgerufen (PyInstaller-aware)
  - `detect_system_locale()` — macOS via `defaults`, Fallback `locale`, dann Default
  - `resolve(code)` — "auto" → System-Code
  - `get_strings(code)` — vollständig, gemergeded mit Default-Lang (en)
  - `available_locales()` — Liste der verfügbaren Sprachen
- **Bridge-API**:
  - `Api.i18n_get_strings()` → `{active, requested, strings, available}`
- **Frontend** (`ui/js/util.js`):
  - `await loadI18n()` beim App-Start
  - `t(key, params)` — Übersetzungs-Lookup mit `{name}`-Platzhaltern
  - `i18nMeta()` — Metadaten für UI (z.B. aktive Sprache anzeigen)
- **Settings**: `language` (`"auto" | "de" | "en" | "es"`)
- **Sprachwechsel zur Laufzeit**: Settings speichern → `loadI18n()` neu → `renderTabs()` + `renderMod()` neu rendern — kein Restart nötig

**⚠️ Sprachdateien NIE neu schreiben — nur gezielt ergänzen.** Neue Keys gehören per
punktgenauem Edit an die thematisch passende Stelle, **in allen drei Dateien an dieselbe**.
Verboten ist, die JSON per `json.dump(...)` neu zu erzeugen — erst recht mit
`sort_keys=True`:

- Die Reihenfolge in `de.json` ist **nach Themen gruppiert, nicht alphabetisch**. Ein
  Neuschreiben sortiert alles um.
- Der Schaden ist der Diff: Am 2026-07-31 wurden für **fünf** neue Übersetzungen je Sprache
  über **8000 Zeilen** Diff erzeugt (2763 pro Datei). Jeder Review und jedes `git diff`
  sind damit wertlos, und echte Fehler verstecken sich im Rauschen.
- **`scripts/check_i18n.py` prüft das jetzt mechanisch** (Schritt 0: gleiche
  Schlüssel-Reihenfolge in allen Sprachen) und bricht mit Exit ≠ 0 ab. Der Check läuft in
  `build.sh` und in `release_check.sh`, ein Umsortieren kommt also nicht mehr durch.
- Historie: `es.json` war bereits abgedriftet (26 Positionen ab `animator.timeline.free_mode`)
  — beim Einbau des Wächters mit unveränderten Werten geradegezogen.
- **Module-Manifests** werden auch aus i18n überschrieben (`modules.<slug>.name`/`desc`)
- **Was übersetzt ist (v0.1.x)**: Modul-Tabs, Section-Titel, Buttons, Checkboxes,
  Tooltips, Empty-State, Drop-Hints, Banner, wichtigste Toasts, Modal-Titel
  (Confirm/Progress/Result werden aktuell noch teils auf Deutsch gerendert —
  Verfeinerung in nächster Iteration)

### Video-Geotagging (Phase 1)
**Was umgesetzt ist:**
- Endungen: `VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".qt", ".insv", ".insp", ".mts", ".m2ts", ".lrv", ".3gp", ".avi", ".mkv"}`
- Aufnahmezeit aus `MediaCreateDate` (Fallback `CreateDate`, `TrackCreateDate`) via exiftool-Daemon
- **Single-Position-GPS**: ein Punkt pro Video, geschrieben in 3 Tag-Familien parallel:
  - `Keys:GPSCoordinates` (ISO 6709 String — Apple-Standard, von Photos.app/iOS gelesen)
  - `UserData:GPSCoordinates` (Legacy QuickTime)
  - `GPSLatitude/LongitudeRef/Latitude/Longitude/Altitude/AltitudeRef` (klassisch, für Lightroom)
- Thumbnail via `ffmpeg -ss 1 -frames:v 1 -f image2pipe -vcodec mjpeg -` (640px breit, q=3)
- `_read_meta_fast()` in app.py routet auf `_exiftool_read_video_meta()` für Videos
- Frontend: Drop-Zone + Picker akzeptieren Video-Endungen, Tile bekommt `tile-video-badge` (▶)

**Phase 2 (nicht umgesetzt):** Frame-by-Frame GPS via GPMF-Stream (GoPro/Insta360). Würde ffmpeg-Custom-Encoding brauchen, ist für Standard-Apps (Photos.app etc.) eh nicht nötig.

### Zeitzonen-Handling beim Geotagging

EXIF `DateTimeOriginal` ist immer **lokale Aufnahmezeit ohne Zeitzonen-Info**.
Seit EXIF 2.31 (~2016) gibt es zusätzlich `OffsetTimeOriginal` (z.B. `+02:00`).
GPX-Tracks sind im Standard **UTC** (`<time>` mit Z-Suffix).

**Workflow im Reader (`_exiftool_read_meta` / `_piexif_read_datetime`):**
1. Naive Lokalzeit lesen
2. `OffsetTimeOriginal` lesen (Fallback: `OffsetTime`, `OffsetTimeDigitized`)
3. Wenn vorhanden: `dt_utc = dt_local - tz_offset` → naive UTC zurückgeben
4. Wenn nicht vorhanden: naive Lokalzeit zurückgeben (Match-Logik braucht dann
   einen User-Offset)

Die Match-Logik (`geotag.match_photos`) klebt `tzinfo=utc` an die naive datetime,
also funktioniert beides — TZ-known liefert direkt korrekte UTC, TZ-unknown
braucht den User-Offset.

**Manuelle Kamera-Zeitzone (v0.9.177):** Im „Genauen Offset"-Dialog (✎) gibt es
zusätzlich ein **Zeitzonen-Dropdown** (`#md-offset-tz`, TZ_OPTIONS −12..+14 inkl.
+5:30/+5:45 etc.), gespeichert in `geotagger.tz_offset_minutes`. Für Kameras OHNE
`OffsetTimeOriginal` (viele Olympus/OM, GoPro) lässt sich so die Kamera-Zeitzone
nachreichen (z.B. Vietnam UTC+7). **Wichtig — keine Doppelkorrektur:** pro Foto
wird `tz_known` mitgeführt (`cexif.read_datetime_with_tz()` / `_piexif_dt_and_tz()`
für JPEG/TIFF, `_exiftool_read_meta`-`tz_minutes` für RAW/Video). `match_photos(...,
tz_offset_seconds, tz_known_paths)` zieht die manuelle TZ **nur** bei Fotos OHNE
eingebetteten Offset ab → gemischte Batches (Handy mit TZ + Olympus ohne) bleiben
korrekt. TZ wirkt NUR aufs Matching, NICHT auf die geschriebene `DateTimeOriginal`.
Frontend: `tzOffsetMin`/`getTzOffsetMinutes()` → `geotagger_match(offset, gap, tzMin)`.
(Damit ist der frühere „Phase-2-TODO Zonen-Wechsel" für den Standard-Reisefall erledigt.)

**Import ergänzt statt ersetzt (v0.9.176):** `geotagger_register_photos` hängt neue
Pfade an `_gtg_photos` AN (dedupe by path) und gibt die VOLLE Liste zurück; Frontend
`_gtMergeRegistered()` erhält bestehende Objekte/Thumbs. Gilt für Drop/Pick/Ordner
(alle über dieselbe Bridge). RAW-ohne-exiftool-Warnung auch beim Drop. CI-Release
(`release.yml`) bündelt exiftool jetzt auch (mac: `setup_vendor_exiftool.sh`, win:
pwsh Expand-Archive) — vorher war exiftool NUR im lokalen Build, nicht im DMG.

### `core/exif.py`

**Drei Backends, automatisches Routing (seit v0.9.57):**
- **piexif** für JPEG (`.jpg/.jpeg/.jpe`) — schnell, in-process, kein Subprocess.
  **Lesen** auch für TIFF (`piexif.load()` kann TIFF).
- **pillow-heif** für HEIC/HEIF — in-process via Pillow-Plugin (bundlet libheif),
  liefert Thumbnails + EXIF-Bytes die piexif parst. Heißt: HEIC funktioniert OHNE
  exiftool — wichtig für User die keinen Homebrew/Standalone-ExifTool installiert
  haben. Routing-Helper `is_heif(path)`, neue Funktionen `_heif_read_datetime()`,
  `_heif_read_gps()`, `extract_heif_thumbnail()`.
- **exiftool** für RAW (CR3/CR2/NEF/ARW/RAF/RW2/ORF/DNG/PEF/RWL/SRW), für
  **TIFF-Schreiben** (siehe unten) und als Fallback wenn pillow-heif fehlt oder
  HEIC-GPS geschrieben werden soll (pillow-heif kann nicht in HEIC schreiben).

**⚠️ TIFF — getrenntes Lese-/Schreib-Routing (v0.9.154):** `.tif`/`.tiff` waren
bis v0.9.153 in `JPEG_LIKE_EXTS` und liefen beim Schreiben über `piexif.insert()`.
Das wirft bei TIFF aber **`InvalidImageDataError`** — `piexif.insert()` kann nur
echtes JPEG (SOI-Marker `\xff\xd8`). Im Real-Test scheiterten 11/11 Olympus-TIFFs.
Fix: eigene `TIFF_EXTS` + `is_tiff(path)`. **Lesen** (`read_datetime`/`read_gps`)
bleibt bei piexif (`is_jpeg_like(p) or is_tiff(p)` → `_piexif_read_*`, da
`piexif.load()` TIFF kann). **Schreiben** (`write_gps`, `shift_datetime`) geht für
TIFF über exiftool (wie RAW). Braucht also exiftool im Bundle (macOS/Win da, Linux
per Doku).

| Funktion | Zweck |
|----------|-------|
| `is_jpeg_like(path)` / `is_tiff(path)` / `is_raw(path)` / `is_photo(path)` | Format-Detection nach Endung |
| `find_exiftool() -> Optional[str]` | PATH + Homebrew-Pfad-Fallback. None wenn fehlt |
| `read_datetime(path) -> Optional[datetime]` | Routet auf piexif oder exiftool. Gibt **naive** datetime (Kamera-Lokalzeit) |
| `read_gps(path) -> Optional[(lat, lon, alt)]` | Routet ebenfalls |
| `write_gps(path, lat, lon, alt=None, ts_utc=None, img_direction=None)` | Schreibt **in-place** mit `-overwrite_original` (kein `_original`-Sidecar); `img_direction` (Grad, true north) → GPSImgDirection + GPSImgDirectionRef='T' |
| `extract_raw_preview(path) -> Optional[bytes]` | Liefert eingebettetes Preview-JPEG aus RAW (für Thumbnails). Versucht `PreviewImage` → `JpgFromRaw` → `ThumbnailImage` |
| `ExifToolMissingError` | Exception wenn RAW-Operation ohne exiftool |

**ExifTool-Daemon: ZWEI Instanzen (v0.9.151):**
- `_ExifToolDaemon` ist kein klassisches Singleton mehr, sondern hält **pro
  Rolle** einen Prozess: `get("read")` und `get("write")`. Jede Instanz hat
  einen **eigenen `subprocess` (`-stay_open True`) UND einen eigenen `Lock`**.
- `_ensure_daemon()` → **Read**-Daemon (Thumbnails/Meta-Reads, Vorschau-Worker).
  `_ensure_write_daemon()` → **Write**-Daemon (alle GPS-Schreibpfade:
  `_exiftool_write_gps`, `_exiftool_write_gps_video`, `shift_datetime`-RAW).
- **Warum:** vorher serialisierte EIN globaler Lock alle Reads UND Writes. Eine
  langsame/hängende Video-Vorschau (OM-`.mov`) hielt den Lock und hungerte den
  GPS-Write aus → „es werden keine GPS-Daten geschrieben". Mit getrennten
  Daemons kann eine blockierende Vorschau einen Write **nie mehr blockieren**
  (gemessen: 0,08 s statt 7,7 s hinter einem 8-s-Read-Lock). Plattform-
  unabhängig (macOS + Windows).
- `_ExifToolDaemon.shutdown()` schließt **beide** Prozesse (iteriert
  `_instances`), wird beim App-Close (`on_closing`) aufgerufen.

**Daemon-Lifecycle / kein Verwaisen (v0.9.190):**
- **Problem:** exiftool im `-stay_open`-Modus blieb bei App-Crash / Force-Quit /
  `os._exit` mit hängendem Worker als Zombie liegen und sammelte sich über
  Sessions an (08.06.: 6 Waisen seit 30.05., je ~435 MB virt.).
- **Eigene Process-Group:** Daemon startet mit `start_new_session=True` (POSIX)
  bzw. `CREATE_NEW_PROCESS_GROUP` (Windows). `_kill_proc_group(proc)` killt via
  `os.killpg(SIGKILL)` die ganze Gruppe (perl + evtl. Kindprozesse), nicht nur
  den direkten Child.
- **Reap-beim-Start** (`reap_orphan_daemons()`, POSIX): beim ersten
  `_ExifToolDaemon.get()` (Flag `_reaped`) werden via `pgrep -f "exiftool
  -stay_open"` + `ps -o command=` alle Prozesse gefunden, deren Cmdline UNSERE
  exiftool-Binary (`find_exiftool()`-Pfad) enthält, und per `SIGKILL` gekillt —
  **bevor** eigene Daemons starten. Das ist das eigentliche Sicherheitsnetz für
  den Crash-Fall, in dem kein In-Process-Handler (auch atexit nicht) läuft.
  Pfad-Match verhindert Fremd-Kills; Single-Instance-Annahme (zwei parallele
  App-Instanzen würden sich gegenseitig reapen — akzeptabel).
- **Gehärtetes `_close()`:** graceful `-stay_open False` + `stdin.close()` (EOF),
  2 s Wait (nicht 5 → Close-Handler hängt nicht), dann harter Group-Kill.
- **`atexit.register(_ExifToolDaemon.shutdown)`** fängt normale Interpreter-Exits
  (Ctrl+C im Dev, `sys.exit`, `webview.start()` kehrt zurück). Bei `os._exit()`
  + `SIGKILL` läuft atexit NICHT → dafür der explizite `shutdown()` im
  Close-Handler + Reap beim nächsten Start.
- **Session-Reset:** `geotagger_clear` (app.py) ruft `shutdown()` mit, damit beim
  Workspace-Leeren kein Daemon idle weiterläuft; Re-Spawn lazy beim nächsten
  Foto-Pick (~0,5 s).

**Wichtige Details:**
- **naive datetime** weil EXIF keine Zeitzone enthält → das ist die Kamera-Lokalzeit
- Sekunden-Genauigkeit beim Lesen, aber **0.0001 Grad** Schreib-Genauigkeit (deg/min/s mit 10000-Auflösung)
- `GPSDateStamp` + `GPSTimeStamp` werden in **UTC** geschrieben falls `timestamp_utc` übergeben
- **Gotcha bei exiftool**: `-n` (numerisch) hat Vorrang über `-d` (Date-Format) — wir lesen DateTime ohne `-n` und parsen das Standard-EXIF-Format `YYYY:MM:DD HH:MM:SS`
- **RAW-Schreibvorgang ändert die Datei minimal** (~0.5% Größenänderung bei CR3). Strukturell intakt, alle Bilddaten unangetastet — nur EXIF-IFDs erweitert
- Backup vor Write trotzdem Pflicht (große ZIPs! Plan: pro Foto 12-50 MB)

#### Aufnahmezeit vieler Dateien ändern (19.10.2026)

Medien → Mehrfachauswahl → „Aufnahmezeit ändern …“ (Leiste `data-ml="zeit"` und Kontextmenü in `ui/js/fotos.js`,
Dialog `rzArchivExport.zeitAendern` in `ui/js/exportarchiv.js`).

- **Rechnen:** `core/aufnahmezeit.py` (rein, ohne Dateizugriff außer `partner_finden`): `regel_lesen` (`versatz` mit
  `richtung`/`jahre`/`tage`/`stunden`/`minuten`, `fest` mit `datum`/`zeit`/`gleich`; Fehler als `RegelFehler` mit
  i18n-Schlüssel), `planen` → je Datei `aktion` ∈ verschieben · setzen · gleich · ohne_zeit · nicht · bereich.
  Gerechnet wird mit der Uhrzeit, **wie sie in der Datei steht** (`aufnahme_utc + tz_minuten` aus dem Bestand) —
  keine Zonenumrechnung. `fest` ohne `gleich`: Versatz = Ziel − früheste Zeit, für alle gleich (Lightroom-Verhalten).
  Jahre kalendarisch (29.2. → 28.2.), Ergebnis nur 1900–2100.
- **Schreiben:** `core/exif.aufnahmezeit_schreiben(path, neu, alt, gesichert)`. Mit `alt` wird **verschoben** (exiftool
  `-AllDates±=H:MM:SS` bzw. bei Videos `-QuickTime:Time:All±=`, dazu die XMP-Zeitfelder aus `_ZEIT_XMP` — exiftool
  verschiebt nur vorhandene Felder): Abstände der Felder und Zonenangaben (`OffsetTime*`, `Keys:CreationDate`) bleiben.
  Ohne `alt` wird **gesetzt** (`-AllDates=` bzw. die QuickTime-Felder `_ZEIT_QT`). RAW: eine **vorhandene**
  Begleitdatei bekommt die Zeit über eine Kopie + `_ds.ersetzen` (keine neue anlegen). Videos nur
  QuickTime-Container (`VIDEO_SCHREIBBAR`); Insta360-Rohdateien (`.insv/.insp`), AVI, MKV, AVCHD → `nicht`.
- **Ablauf:** `fotos_zeit_vorschau` (erste 8 + Zählung, RAW/JPG-Partner über `partner_finden`) und
  `fotos_zeit_aendern` (Hintergrund-Faden, `fotos_zeit_status`/`fotos_zeit_stopp`, Statusbox `medien-zeit`):
  erst **eine** ZIP-Sicherung aller Originale + vorhandener Begleitdateien (`cbak.make_photo_backup`, abbrechbar;
  scheitert sie, wird nichts geschrieben), dann je Datei schreiben, danach `cfotos.neu_lesen` über eine eigene
  Verbindung und Abgleich Soll/Ist (`abweichend`, z. B. wenn ein anderes Zeitfeld der Datei Vorrang hat).
- **Wächter:** `tests/test_aufnahmezeit_mehrere.py` (Rechnen, echte JPEG/DNG/MP4/AVI, Begleitdatei, Sicherung,
  Abbrechen, Sicherung scheitert) und `tests/test_aufnahmezeit_mehrere_ui.py` (WebKit: Leiste, Menü, Dialog, Vorschau,
  Schreiben, Datumsbaum, Datumsfilter + Detailfeld).
- **Danach (`nachZeitAendern` in `ui/js/fotos.js`):** ein Datumsfilter (`filter.von/bis/jahr`) fällt weg — sonst stünde
  nach „2036 → 2023“ ein leeres Raster da —, Raster und Datumsbaum neu, das Detailfeld der ausgewählten Datei neu
  gelesen (vorher zeigte es bis zum nächsten Klick die alte Zeit).

### `core/sun.py` (seit v0.9.333) — Lichtstempel + Blickrichtung

Reine Mathematik, keine Abhängigkeiten. **Eine Quelle der Wahrheit** fürs „Lichtstempel"-Gimmick — das Web-Tool (`gps-studio-web`) spiegelt dieselbe Logik in JS (SunCalc).
- `sun_position(dt_utc, lat, lon)` → (Höhe°, Azimut°), Azimut 0=N im Uhrzeigersinn (SunCalc-Port).
- `light_phase(alt_deg)` → `noon|day|golden|blue|dusk|night` (gleiche Schwellen wie Web).
- `bearing(lat1,lon1,lat2,lon2)` → Kompasskurs; `light_vs_dir(sun_az,cam_dir)` → `back|side|front`; `compass8_index(deg)`.
- **Verdrahtung:** `app.Api._enrich_geotag()` hängt an jeden in-range-Match `dir`/`dir_src` (EXIF-Kamerakurs via `cexif.read_img_direction()` bevorzugt, sonst Bewegungs-Bearing aus den Track-Nachbarn), `sun_alt`, `light_phase`, `light_vs_dir` an. `modules/geotagger/ui/module.js` rendert Chips (`gtChipsHtml`) + Richtungspfeil (`.pm-dir`) am Pin. i18n `geotagger.compass/.light.*/.dir.*/.lvd.*`.
- **EXIF-Richtung:** `cexif.read_img_direction()` liest `GPSImgDirection` nur aus JPEG/TIFF (piexif) — bewusst leichtgewichtig; RAW/HEIC/Video → None → Bewegungs-Fallback.
- **Test:** `tests/test_geotag_lichtstempel.py` (End-to-End über die echte `geotagger_match`-Bridge).

### `core/geotag.py`

**Hauptfunktionen:**
| Funktion | Zweck |
|----------|-------|
| `match_photos(photo_times, track, offset_s, max_gap_s)` | Für jedes Foto den zeitlich nächsten Trackpunkt finden |
| `derive_offset_from_reference(ref_photo_time, ref_lat, ref_lon, track)` | Aus Karten-Klick den Sekunden-Offset ableiten |

**Algorithmus `match_photos`:**
1. Track-Punkte ohne Zeit werden auf die letzte bekannte Zeit projiziert (falls nötig)
2. Sorted-Times-Liste wird mit `bisect_left` durchsucht (O(log n))
3. Vergleich: `photo_time_naive + offset` → ergibt **vergleichbare UTC-Zeit**
4. `in_range`: `max_gap_s` Toleranz vor Track-Start / nach Track-Ende

**Offset-Semantik:**
- `offset_seconds > 0` = **Track-Zeit ist später als Foto-Zeit** = Kamera-Uhr **geht vor**
- z.B. Foto-EXIF zeigt 11:30, Track-Punkt am Ort war 09:30 UTC → Offset = -7200 s = "Kamera 2 h zurück"

**Wichtig:** Die Offset-Konvention ist *additiv auf die Foto-Zeit*. UI multipliziert Sign × |Δ|.

### `core/backup.py`

**Hauptfunktion:**
| Funktion | Zweck |
|----------|-------|
| `make_photo_backup(paths, dir, label) -> zip_path` | ZIP mit Original-Kopien, kompr.-level 1 (schnell) |

**Wichtige Details:**
- Dateinamen werden flach ins ZIP gelegt (`arcname = basename`)
- Bei Namens-Konflikten geht der letzte Eintrag vor — Annahme: Geotagger lädt nie 2× gleichnamige Fotos
- Retention: max 20 ZIPs pro Backup-Dir, ältere werden gelöscht

### `core/route.py` (seit v0.9.205 — Animator „Route / Anreise")

Erzeugt eine Strecke aus Start+Ziel, die als **synthetisches GPX** geschrieben
und über `loadGlobalGpx` wie ein normaler Track durch die ganze Pipeline läuft
(Animator + Tour-Map + Höhe). **Kein neues Pip-Paket** — HTTP via `urllib`,
GPX-Schreiben via `gpxpy`.

| Symbol | Zweck |
|--------|-------|
| `geocode(query, token, limit)` | Adresse/Ort → `[{name, lon, lat}]` via Mapbox Geocoding API |
| `road_route(waypoints, token, profile, coarseness)` | Mapbox Directions API (`overview=full`, dann selbst vereinfacht). `coarseness` 0..1 → DP-Toleranz `coarseness*_MAX_SIMPLIFY_DEG` (0.06°≈6 km). → `{coords, distance_m, duration_s}` |
| `arc_route(waypoints, n_points)` | Flug-Route ohne API: echter **Großkreis** (Orthodrome) via `_great_circle_points()` (sphärische slerp + Antimeridian-Entwicklung) → korrekt polwärts gewölbt wie echte Langstrecke. `bulge` ungenutzt (v0.9.251, war Bézier) |
| `_simplify_dp(coords, tol)` | Douglas-Peucker (iterativ) — legt die groben Stützpunkte fest |
| `_catmull_rom(points, total)` | **Geschwungene Linie** (Catmull-Rom-Spline) DURCH die Stützpunkte → fließende Kurve statt eckiger Geraden; verdichtet auf ~`total` Punkte (flüssige Animation) |
| `_densify(coords, n)` | gleichmäßige Punkte nach Streckenlänge (Fallback bei <3 Punkten) |
| `write_gpx(coords, out, name, duration_s)` | GPX schreiben; bei `duration_s>0` Zeitstempel (Stats-Fahrtzeit) |
| `map_match(coords, token, profile)` | **v0.9.263** — Mapbox **Map Matching** API: verrauschte Spur `[[lon,lat],…]` aufs Wegenetz snappen → `{coords}`. Limit 100 Punkte/Request → `_match_chunk` + Chunking mit Überlappung (`_MATCH_MAX`/`_MATCH_OVERLAP`). „NoMatch" → Original-Koordinaten behalten (kein Abriss). |
| `directions_geometry(a, b, token, *, profile)` | **v0.9.268** — Mapbox **Directions** für GPX-Inspektor A→B: `overview=full`, snappt A/B auf nächste Straße, routet dazwischen → `{coords, matched}`. **Kein 50-m-Limit** (anders als Map Matching). |
| `RouteError` | Netzwerk-/Token-/keine-Route-Fehler |

**v0.9.261 — SSL/certifi (wichtig!):** alle HTTPS-Calls laufen über `_http_get_json`,
das jetzt `urlopen(..., context=_SSL_CTX)` mit `_SSL_CTX = ssl.create_default_context(cafile=certifi.where())`
nutzt. Im PyInstaller-Bundle findet Pythons OpenSSL die System-CA-Certs NICHT → vorher
starb JEDER Mapbox-Call (Geocoding/Directions/**Map Matching**) mit `CERTIFICATE_VERIFY_FAILED`
(nur im Bundle, nicht auf dem Dev-Mac → schwer zu finden). `certifi` kommt über `requests`
mit, `cacert.pem` ist im Bundle (PyInstaller-Hook).

**road_route-Pipeline:** Directions(full) → `_simplify_dp` (Grobheit) → `_catmull_rom`
(Schwung + Verdichtung auf ~500 Punkte). Das Nachverdichten entkoppelt „grob aussehen"
von „flüssig animieren" — der Marker gleitet immer.

**Bridge (`app.py`):** `route_geocode(query, limit)` und `route_compute(params)`
(`params = {waypoints, mode:"road"|"arc", profile, coarseness, name}`). Schreibt das
GPX nach `APP_SUPPORT/routes/<name>_<mode>_<sha1>.gpx` (Inhalts-Hash, kein `Date.now()`)
und gibt `gpx_path` zurück. Token via `_active_mapbox_token()`.

### Reiseroute-Modul (v0.9.207–214) — DRY-Klon des Animators

**Kein eigenes module.js.** `modules/animator/ui/module.js` registriert sich ZWEIMAL
in `RZGPS_MODULES` (`animator` + `reiseroute`); `mount: (b,h) => mountAnimator(b, h,
{ mode, moduleSlug })`. So wirkt jede Animator-Änderung automatisch in Reiseroute.

- **`_MODKEY`** (= `opts.moduleSlug`, Default `"animator"`) ist der eigene Namespace
  pro Tab: Settings (`_activeProject[_MODKEY]` via bindSetting/saveProjectSettings),
  Tab-State-Cache, Undo, Accordion-State. **Massenersetzung** `.animator`→`[_MODKEY]`
  (perl, `\b`-geschützt gegen `.animator_*`-Bridge-Calls). `util.js isProjectModule`
  kennt `reiseroute`.
- **`_SIGNS_KEY`** (= `animator?"signs":_MODKEY+"_signs"`) trennt Schilder/Fotos pro
  Modul (Animator behält `signs` für Back-Compat). `_animSignsList/Save` + Render-Param.
- **Viele Schilder (v0.9.703):** Projekte mit Tausenden Foto-Schildern froren WebKit ein. Regeln seitdem: Liste nie direkt neu bauen, sondern `_animSignsListeBald()` (150 ms gebündelt, Zeilen in 150er-Häppchen je Frame); Karte über `_animSignsKarteBald()`; Bild-Existenz nur gesammelt über die Brücke `sign_images_exist(paths)` → `{exists:{pfad:bool}}`; Bilder max. 8 gleichzeitig laden; `addImage` nur, wenn sich `_animSignBildSignatur` geändert hat (`_animSignsDetach(true)` behält die Bilder). Wächter: `tests/test_schilder_viele.py` (WebKit, 2830 Schilder).
- **`_isReiseroute`** gated die modul-spezifische Logik. Sektionen werden je Modus
  per `querySelector(...).remove()` entfernt: Animator → `route` + `ghost-gpx` raus;
  Reiseroute → `overlays` raus.
- **GPX als Ghost + Route als Track:** in `applyGlobalGpx` leitet `_isReiseroute` das
  geladene GPX in `_ghostGpxCoords` (early return, NICHT `currentCoords`); `_routeCompute`
  lädt die Route via `loadGpxByPath` LOKAL (globales GPX unangetastet). Ghost-Layer
  `preview-ghost-gpx` (`_applyGhostGpx`, Config-Sektion „👻 GPX-Ghost" →
  `ghost_gpx_{show,color,opacity_pct,width,dashed}`). Render: `AnimatorConfig.ghost_gpx_*`
  + `_gpx_ghost_js` (gespiegelt zum bestehenden `track-ghost`-Layer).
- **Persistenz (v0.9.214):** `_routePersist`/`_routeRestore` speichern Start/Ziel-Text +
  -Koordinaten + mode + coarseness + profile + `route_gpx_path` in `_MODKEY`-Settings.
  `_routeRestoreGpx` (aus `onMapReady`) lädt die zuletzt berechnete Route-GPX
  (persistent in `APP_SUPPORT/routes/`) wieder als animierten Track.

**Mirroring-Ausnahme:** Reiseroute ist ein eigenständiges Modul (kein Tour-Map-Pendant).

### `core/gpxedit.py` + GPX-Inspektor-Modul (seit v0.9.233)

**Backend `core/gpxedit.py`:** `load_points(path)` liefert den **vollen Roh-Track** inkl. `ele`/`time` (kein Downsample, nutzt `core.gpx.parse_gpx`) als `{ok,points:[{i,lat,lon,ele,time}],count,has_time,has_ele,has_sensors,bbox}`. `save_points(points,out,name,src_path)` schreibt via gpxpy. `healed_output_path(src)` → `<name>_geheilt.gpx`. Bridges `gpxinspect_load`/`gpxinspect_save` in `app.py`.

**v0.9.334 — Inspektor erhält FIT/TCX-Sensoren (Nutzer-Bug):** Vorher schrieb `save_points` ein nacktes Geometrie-GPX → die Sidecar-Sensoren (HR/Temp/Cadence …) gingen verloren. Jetzt: jeder Frontend-Punkt trägt `oi` (Original-Index im Quell-Track; `load_points` gibt `i` zurück, `gpxinspect/module.js` reicht es als `oi` durch — geheilte/gezogene Punkte ändern in-place und behalten `oi`, splice-eingefügte/map-matchte Punkte haben `oi=undefined`). `save_points(...,src_path=…)` reparst die Quelle (`parse_gpx` mit gemergter Sidecar), mappt pro Ausgabepunkt `oi → src.extra`, interpoliert `oi=None`-Läufe linear (`_interp_none_runs`/`_interp_extra`, Ränder = nächster Wert) und schreibt `imports.write_sidecar(out_extra, out)`. Greift nur wenn die Quelle Sensoren hat (sonst No-Op, alte Geometrie-Heilung unverändert). End-to-end mit echter Suunto-FIT verifiziert (behaltene Punkte exakt, eingefügte interpoliert).

**v0.9.335 — „Speichern unter…" + Sensoren eingebettet + TCX (Nutzer-Feedback):** `save_points(points, out, *, name, src_path, fmt="gpx")` schreibt jetzt über `trackio.export_payload` statt rohem gpxpy → **gpxtpx HR/Cadence/Temp + `<power>` direkt im GPX**, bzw. **HeartRateBpm/Cadence nativ im TCX** (`fmt="tcx"`). `_reindex_extra` liefert die re-indizierten Extra-Dicts (vorher `_preserve_sensors`); sie werden an die Punkt-Dicts gehängt und für GPX zusätzlich als Sidecar geschrieben (exotische Felder verlustfrei). Bridge `gpxinspect_save(points, src_path, out_path="", fmt="gpx")` — `out_path` kommt aus dem `pick_save_path`-Dialog (Default-Ordner = Original-Datei via `_origPath` im Frontend, nicht der `_imports`-Cache). `trackio.to_tcx_string` schreibt jetzt HR+Cadence (gilt auch fürs normale TCX-Export). gpxpy-Import aus gpxedit.py entfernt (ungenutzt).

**v0.9.456 — `core/gpxmerge.py` (Tracks verbinden):** `merge(a_points, b_points, *, mode, pause_s, b_source_index)` verschmilzt zwei **Editor-Punktlisten** (nicht `TrackPoint`) zu einer, damit das Ergebnis direkt zurück in den Inspektor kann — inklusive Undo, Heilen und Speichern. `mode` ∈ `append|prepend|time` (`time` entscheidet anhand der Startzeiten und fällt dann auf append/prepend zurück). Rückgabe `{ok, points, meta}` mit `meta.time_mode` ∈ `kept|shifted|none`, `gap_m`, `gap_s`, `seam_index`.

*Zeitlogik:* Liegt B **nach** A, bleiben die Zeitstempel unverändert (`kept`) — die reale Pause ist Teil der Aufzeichnung, `pause_s` wird ignoriert. Bei Überlappung wird B um `(A_end − B_start) + pause_s` verschoben (`shifted`), sonst liefe die Zeitachse rückwärts und Tempo/Dauer wären unbrauchbar. Ohne Zeiten in beiden Tracks: `none`.

*Die Lücke an der Naht wird bewusst nicht gefüllt.* Eine automatische Gerade wäre eine erfundene Strecke; der Inspektor hat mit „Heilen → Lücken füllen“ bereits ein Werkzeug, das der Nutzer bewusst auslöst und das entlang echter Wege routen kann. `meta.gap_m`/`gap_s` beziffern sie stattdessen für die UI.

*Sensor-Herkunft (`si`):* Punkte tragen jetzt neben `oi` (Index in ihrer Quelldatei) ein `si` = Index in der Quellen-Liste. `save_points(..., sources=[...])` reicht beides an `_reindex_extra(oi_list, src_path, si_list, sources)` weiter, das **pro Quelle getrennt** interpoliert. Ohne diese Trennung schreibt `_interp_none_runs` mangels rechtem Nachbarn den letzten Sensorwert von A über die gesamte Länge von B fort — der angehängte Track bekäme eine Herzfrequenz, die nie gemessen wurde. Frontend: `_sources` im Inspektor-Modul, mit im Undo-Snapshot; `sources` geht nur bei >1 Quelle raus, der Einzeltrack-Pfad bleibt unverändert. Bridge: `gpxinspect_append_track(points, path, mode, pause_s, source_index)`.

**v0.9.457 — Multi-Track im Animator reaktiviert:** Die Sektion `data-accordion-section="tours"` war seit v0.9.162 per `style="display:none"` unsichtbar („noch nicht fertig"). Die eigentliche Ursache lag in `_render_multi`: `hold_frames = cfg.hold_s * cfg.fps` und `anim_total = max(N, cfg.duration_s * cfg.fps)` liefern **floats**, die als Segmentlängen in `range(seg_n)` gehen → `TypeError` mitten im Render (reproduzierbar bei rund 2/3 der Frames). Der Single-Track-Pfad ruft `_render_multi` nie auf, deshalb blieb es unentdeckt. Alle Frame-Zahlen werden jetzt per `int(round(...))` erzwungen; `max(1, ...)` je Tour bleibt und kann das Gesamtbudget um bis zu N Frames überschreiten (< 0,3 s bei 8 Touren/24 fps), was gewollt ist — jede Tour braucht mindestens ein Bild.

*Persistenz:* `_extraTours` wird als `extra_tours` (nur `gpx_path`/`line_color`/`name` — **ohne** `coords`, die können MB groß sein) plus `fly_duration_s` ins Projekt geschrieben; `_animLoadTours()` zieht die Koordinaten beim Mount und bei `onSessionChanged` über `animator_load_gpx` nach und überspringt verschwundene Dateien mit Toast. Der Render-Payload (`params.tracks`) war bereits vollständig verdrahtet und blieb unverändert.

**v0.9.458 — Audit-Fixes (Fehlerklassen, nicht Einzelfälle):** (1) *Float-Frame-Budgets*: `duration_s`/`hold_s` kommen aus freien Zahlenfeldern; `x * fps` ergibt dann float und crasht in `range()`. Alle drei Renderer (`animator.render`, `_render_multi`, `heightanim.render`) erzwingen jetzt `int(round(...))`. (2) *`[hidden]` vs. Layout-CSS*: eigene `display:`-Regeln (184 im Projekt) überstimmen das hidden-Attribut (UA-Spezifität) — globale Regel `[hidden]{display:none!important}` in app.css; die punktuellen Workarounds (v0.8.19 line-spacing, v0.9.456 gpxi-panel) bleiben als Belt-and-Braces. Vorsicht bei Elementen, die per `style.display` gezeigt werden sollen, während `hidden` noch gesetzt ist — das gibt es aktuell nirgends, und so soll es bleiben. (3) *Style-Lade-Fenster*: `_whenStyleReady(name, fn)` im Animator-Modul (Pending-Set gegen Stapelung) schiebt `applyHideLabels`/`applyLineStyle`/`rebuildPreviewLayers` auf `map.once("idle")` auf, statt „Style is not done loading" zu werfen und den Klick zu verlieren. (4) `rebuildPreviewLayers` zeichnet die Extra-Touren-Linien mit (Neustart + Stil-Wechsel). Audit-Methodik siehe Session 2026-07-21: Statik (JS/AST/i18n-Diff/Bridge-Signaturen), Playwright-Tiefentest (alle Controls aller Module), Backend-Matrix (9 Import-Formate × Save-Roundtrip gpx/tcx, Merge-Kanten, 3 Render-Regressionen), Live-Test per computer-use.

**v0.9.459 — Verbesserungen aus dem Audit (Fehlerklassen an der Wurzel):** (1) `t(key, fallbackOrParams, maybeParams)` in `ui/js/util.js` — ist das 2. Argument ein String, gilt es als **Fallback-Text** bei fehlendem Key (die ~780 vorhandenen `t("key","Text")`-Aufrufe werden dadurch scharf); ein Objekt bleibt Platzhalter-Map (Alt-Signatur), beides zusammen ist möglich. (2) `parseNum(value, fallback=0)` — Komma→Punkt vor `parseFloat`, NaN→fallback; in `bindSetting`'s number-Zweig UND allen direkten Dezimalfeld-Reads (Dauer/Hold/Intro/Overlay-Zeitfenster/Kinoflug/Höhen-Dauer, ~27 Stellen) — behebt den `parseFloat("2,5")===2`-Datenverlust und den latenten `parseFloat("0")||default`-Bug. Slider (`type=range`) bleiben unangetastet (nie Komma). (3) `rzSwallow(err, ctx)` — Opt-in-Logging für sonst stumme `catch (_) {}`; aktiv via `window.__rzDebug` oder `localStorage.rz_debug="1"`, schreibt via `applog`→`log_js` ins app.log. (4) `scripts/selftest_deep.py` (alle Controls aller Module + „kein sichtbares [hidden]") und `scripts/check_i18n.py` (Code-Keys vs. de/en/es, Kommentar-Beispiele werden vorher gestript) — letzteres als Warn-Gate in `build.sh` (kein harter Abbruch).

**v0.9.460 — Schnell-Einstieg pro Modul:** `ui/js/quickstart.js` hält je Modul-Slug (= `RZGPS_MODULES`-Key) einen Guide `{emoji,title,intro,steps[3],tip,img}` als deutsche Klartext-Daten (bewusst NICHT via `t()` — zusammenhängende Prosa, würde die i18n-Bundles mit ~100 Sätzen aufblähen; Modal-Chrome ist lokalisiert). `window.openQuickstart(modKey?)` rendert per `openModal`; ohne Argument nimmt es `window.getActiveMod()` (neu in `app.js` exponiert) → kontextuell. Screenshots unter `ui/img/quickstart/<slug>.jpg` (1400px, JPEG ~200–300 KB, gesamt ~1,7 MB). Erzeugt reproduzierbar via `scripts/capture_quickstart.py`: headless Playwright mit echtem Mapbox-Token + echter de.json-i18n (Mock-Override `i18n_get_strings`) + echtem Teide-Track; die Karte wird über einen abgefangenen `mapboxgl.Map`/`maplibregl.Map`-Konstruktor per `fitBounds` auf die Track-Bbox eingepasst. Einstieg: „🚀 Erste Schritte" als erster Link im Hilfe-Modal (`app.js`) + macOS-Hilfe-Menüeintrag (`app.py` `_open_quickstart_from_menu`).

**v0.9.340 — Filterleiste oben + Karten-Filter (WYSIWYG):** Geotagger-Layout umgebaut: `<section class="canvas gt-content">` (flex column) mit `#gt-filterbar` oben (volle Breite) + innerem `.gt-layout` (Fotos+Karte). `renderFilterBar()` baut Chips (Kategorien `tagged/oor/notime/hasgps` + „Alle"=reset + je Kamera ein `📷`-Chip ab 2 Kameras), Klicks über gemeinsamen `_gtFilterClick` (an `#gt-summary` UND `#gt-filterbar` gebunden). `updateSummary` ruft `renderFilterBar()` und ist nur noch Zähler (interaktive Buttons/Kamera-Block raus). **Karten-Filter:** `_gtMatchInFilter(m)` (Kamera+Kategorie); `redrawMarkers` überspringt Marker, die nicht im Filter sind; `_gtSetFilter`/`_gtSetCamFilter` rufen jetzt zusätzlich `redrawMarkers()`; Kompass nur für sichtbares selektiertes Foto. CSS `.gt-content/.gt-filterbar/.gt-fchip/.gt-fsep` in module.css (lädt nach app.css → gewinnt über `.canvas`). UI-Smoke 0 pageerrors, Layout (Foto-Spalte+Karte) intakt. Chips/Karten-Filter live mit Fotos noch ungetestet (computer-use aus).

**v0.9.339 — „Nur Fehlendes ergänzen" + eigenes-GPS-Vorrang:** Schreib-Modus `write_mode` (`fill`|`overwrite`|`skip_existing`, Default fill) durch `geotagger_start_write`→Worker. **Zuordnung:** `geotagger_compute_positions` setzt bei `existing_gps` die Match-Position auf das eigene GPS (`m.lat/lon/alt`), `in_range=True`, `pos_src="exif"` → eigenes GPS schlägt die Zeit-Zuordnung, Marker/Geocoding nutzen den echten Standort. **Worker** (`_write_worker_run`): pro Foto `write_coords = overwrite or not has_gps`; im fill-Modus wird Richtung/Adresse vorher per `read_img_direction`/`has_location` geprüft und nur geschrieben, wenn sie fehlt; eigenes GPS bleibt → wenn `write_coords` False, nur `write_img_direction` (GPS unangetastet) + `write_location`. Filter lässt im fill/overwrite alle GPS-Fotos zu (nur `skip_existing` überspringt sie). exif.py neu: `read_location`/`has_location` (IPTC/XMP City/Country), `write_img_direction` (nur GPSImgDirection, ohne lat/lon). UI: `gt-write-mode`-Select (statt `gt-overwrite`-Checkbox), `bindSetting(..., "write_mode", {type:"string"})`, Bestätigungs-Modal zeigt modusabhängige Zeile; `runWriteWithProgress(... writeMode ...)` reicht `write_mode` als 8. Bridge-Arg. Headless verifiziert: 4 Szenarien (eigenes GPS bleibt + Adresse/Richtung ergänzt; kein GPS→alles; vorhandene Porto-Adresse+Richtung bleiben unangetastet; overwrite ersetzt GPS), Bausteine (has_location, write_img_direction behält GPS), UI-Smoke 0 pageerrors.

**v0.9.338 — Geocoding: Anbieter + 3-Stufen-Pyramide + automatisch:** `core/geocode.py` umgebaut: `resolve_provider(provider, token)` (auto→mapbox-wenn-`pk.`-Token-sonst-photon, off→None), `reverse(lat,lon,*,provider,mapbox_token,lang,zoom)` dispatcht auf `_nominatim`/`_photon`/`_mapbox` (Mapbox Geocoding v6, Photon komoot, Nominatim mit `zoom`), Cache per (provider,coord,zoom), Drossel je Anbieter (`_MIN_INTERVAL`). Clustering: `cell_key(lat,lon,cell_m)` + `cluster(points,cell_m)` (Gitter, Schwerpunkt je Zelle). Worker `geotagger_reverse_geocode_start` jetzt **Pyramide**: Stufe0 Schwerpunkt→`country/state` (1 Call, zoom5), Stufe1 1-km-Cluster→`city/state/country/postcode` (zoom10), Stufe2 60-m-Cluster→`street/postcode/…` (zoom18); `_overlay` merged coarse→fine, `total`=Call-Anzahl, Generation-Token `_geo_gen` bricht alte Läufe ab. Provider/`geocode_enabled`/Token aus Settings (Token bewusst roh, unabhängig von `force_osm`). Settings top-level `geocode_enabled`/`geocode_provider` (DEFAULT_SETTINGS), UI im globalen `openSettingsModal` (`ui/js/app.js`, Checkbox + Provider-Dropdown + Erklärtexte). Frontend `modules/geotagger/ui/module.js`: `_gtRunGeocode(opts)` (geteilt Button+Auto), `_gtMaybeAutoGeocode()` nach `updateMatches` (gated auf `_settingsCache.geocode_enabled`, `_gtGeoSeen` gegen Mehrfach-Trigger). Headless verifiziert (Photon+Nominatim live, Pyramide-Merge Berlin vs. Hohen Neuendorf, resolve/cluster, UI-Smoke 0 pageerrors). Mapbox-Pfad braucht Live-Test mit echtem Token.

**v0.9.337 — Karten-Kompass + Adresse + EXIF-Feldauswahl (Geotagger):** (1) **Interaktiver Kompass** (`modules/geotagger/ui/module.js`): `_gtShowCompass(m)` setzt beim Foto-Select einen eigenen `mapLib().Marker` (`_compassMarker`, getrennt von den Pin-Markern) mit drehbarem Ring; `bearingFromEvent` rechnet Screen→Kompasskurs (`atan2(dx,-dy)`, 0=N), `commit()` schreibt `_gtDir`-Map + `m.dir/dir_src="manual"`, ✕ = `dir=null/dir_off`. `_gtApplyManualDir` reapplied die manuelle Richtung nach jedem `geotagger_match`. CSS `.gt-compass*` in `module.css`. (2) **Reverse-Geocoding** `core/geocode.py` (Nominatim, gedrosselt 1.1 s + gecacht, kein Token) → Bridge `geotagger_reverse_geocode_start/_status` (Background-Thread, Polling); Frontend `_gtAddr`-Map, Adresse im Popup. EXIF: `exif.write_location(path, addr)` schreibt IPTC + XMP-photoshop + XMP-iptcExt (City/State/Country/Sub-location, immer exiftool — auch JPEG). (3) **Feldauswahl** `write_fields={gps,altitude,direction,address}` (persistiert `gt-wf-*`) → `geotagger_start_write(..., write_fields)` → Worker gated `altitude`/`direction`/`address`; `direction` schreibt jetzt bei `dir_src in (logged, manual)`. **Web-Tagger** (`web-tagger/app.js`): `rzExtVal` liest `rz:hdg`, `writeGpsIntoJpeg(...,hdg)` schreibt GPSImgDirection (piexifjs). Verifiziert: voller Backend-Chain headless (Vivo-GPX rz:hdg + manuelle 123° → EXIF), `write_location` (Berlin→City/Country), Web-Tagger-Playwright, UI-Smoke (geotagger mount 0 pageerrors). Live-UI-Klicktest stand aus (computer-use-Freigabedialog ungeklickt).

**v0.9.336 — Reisezoom-Logger-Heading → GPSImgDirection (Studio + Standalone):** Der Geotagger schreibt jetzt die im GPX geloggte Kamera-Blickrichtung ins Foto-EXIF. Kette: `sensors.RZ_READ` mappt rz:-localnames → kanonische Keys → `gpx._read_point_extensions` füllt `TrackPoint.extra["heading"]` (true north). `Api._enrich_geotag` Prioritäts-Kette **EXIF (`read_img_direction`) → geloggt (`extra["heading"]`, `dir_src="logged"`) → Bewegung (`csun.bearing`, `dir_src="move"`)**; `dir`/`dir_src` gehen via JS-Match-Objekt zurück. Im Write-Worker (`_write_worker_run` + Sync-Fallback `geotagger_write`) wird `img_direction` nur gesetzt, wenn `dir_src=="logged"` (nie die Bewegungs-Schätzung), und an `exif.write_gps(..., img_direction=)` durchgereicht. Backends: `_piexif_write_gps` (JPEG, GPSImgDirection als Rational + Ref='T'), `_build_gps_write_args`/`_exiftool_write_gps` (RAW/HEIC/TIFF), `_exiftool_write_gps_video` (MP4/MOV). UI-Chip zeigt Quelle „Kamera/geloggt/Bewegung“ (`geotagger.dir.{cam,logged,move}`). End-to-end mit echter Vivo-X300-Logger-GPX verifiziert (rz:hdg=74.1° → GPSImgDirection=74.1° zurückgelesen). Standalone-Geotagger teilt den Code → automatisch mit drin.

**Modul `modules/gpxinspect/`:** registriert `RZGPS_MODULES.gpxinspect` (icon 🔍, sort_order 25). **Layout-Gotcha:** nutzt das bewährte `.module-body`-Grid (`.panel`+`.canvas`) — ein eigener Display-Override kollabierte die Karten-Höhe auf 0. State: `_points` (editierbare Kopie), `_selA/_selB` (Anker), `_spikes`/`_spikeSet` (Despike), `_undo`.

**Edit-Mathematik:** *Heilen* legt Punkte zwischen A und B auf die Gerade (lat/lon/ele linear nach Index-Anteil), **lässt `time` unverändert** → Geschwindigkeit (Strecke ÷ Zeit) korrigiert sich selbst. *Füllen/Pfad-zeichnen* interpolieren ele+time linear über die kumulative Distanz. *Verschieben* (Drag des grünen Ankers) ändert nur lat/lon.

**Auto-Despike** (`detectSpikes`): markiert Punkte mit großem **Umweg über die Sehne** der Nachbarn (`dist(A,P)+dist(P,B) − dist(A,B)`), geometrisch + optionalem Speed-Gate; echte Lücken (gerader Sprung ohne Rückkehr) haben ~0 Umweg → unmarkiert. Empfindlichkeits-Slider (1–10) skaliert per `lerp` alle Schwellen (Faktor/Floor/SpeedCap).

**Schleifen-Schutz beim Routen/Matchen (v0.9.315):** Straßen-Profile (Wandern/Fahrrad/Auto) füllen Lücken über `gpxinspect_route_gaps`→`directions_geometry` bzw. matchen über `map_match`. Mapbox kann an Kreuzungen einen **Umweg/Kreisel** zurückrouten und so eine **Schleife in eine saubere Spur** schreiben (Marc-Bug: Teneriffa-Track, Punkt ~826 — im Original geradeaus, im `_geheilt` ein erfundener Abstecher; headless verifiziert: 0 Original-Punkte im Schleifen-Bereich). **Guard** `_routeIsDetour(coords, straightDist, maxRatio)` = Pfadlänge/Luftlinie > maxRatio (Floor 30 m gegen Überempfindlichkeit bei Mini-Lücken). Auto-Heilen: `maxRatio 2.5` → Route verworfen, **gerade gefüllt** (`_linearFillGap`), Zähler „Umwege verworfen" im Toast. Manuelles „Strecke A→B": `maxRatio 4.0` (Straßen sind legitim länger, nur grobe Schleifen blocken) → Warn-Toast statt anwenden. **„Ganzen Track snappen"** (`matchWhole`, überschreibt ALLE Punkte) hat jetzt 2-Klick-Bestätigung (`_matchWholeArm`, 4 s Fenster) + Warn-Toast. **Prinzip:** Heilen fügt nur in echte Lücken ein, fasst vorhandene Punkte nie über einen Umweg an.

**Undo:** via globalem `window.createUndoController` (s. „Undo/Redo-System"), registriert als `window.__rzUndoControllers.gpxinspect`, ⌘Z geroutet über die Panel-ID `gpxi-panel`.

**v0.9.263 — Zeitstempel + Map Matching:** (a) `_ptInfo(idx)` schreibt Index/Uhrzeit(lokal)/Höhe in die Auswahl-Zeile (`gpxi-sel`); bei A+B zusätzlich Dauer via `_fmtDur(tB-tA)`. (b) **Map Matching**: Buttons `gpxi-match-sel` (Bereich A→B, enabled wie `gpxi-fill`) + `gpxi-match-all` (ganzer Track) + Profil-Select `gpxi-mm-profile`. `_runMatch(start,end,label)` → Bridge **`gpxinspect_map_match(coords, profile)`** (app.py → `croute.map_match`, Token via `_active_mapbox_token()`) → `_applyMatchedRange()` ersetzt `_points[start..end]` durch die gematchte Linie, verteilt Zeit + Höhe **linear über die kumulative Streckenlänge** zwischen den Endpunkt-Werten (A.time→B.time, A.ele→B.ele). `_pushUndo` vor dem Ersetzen → ⌘Z möglich. `_mmBusy`-Flag sperrt die Buttons während des Requests. Fehler-Codes: `no_token`/`NoMatch`/Netz → eigene Toasts.

**v0.9.268 — A→B auf Directions umgestellt + Nachverdichten/Durchschnittsgeschwindigkeit:** Der **A→B**-Button (`gpxi-match-sel`) nutzt nicht mehr Map Matching (50-m-Radius-Limit, HTTP 422 darüber), sondern **Directions** via Bridge **`gpxinspect_route_ab([Alon,Alat],[Blon,Blat],profile)`** → `croute.directions_geometry(a,b,token,profile=…)` (`overview=full`, snappt A/B auf nächste Straße, routet dazwischen → kein Radius-Limit). `routeSelection()` ruft danach **`_applyRoutedRange(_selA,_selB,coords)`** (statt `_applyMatchedRange`): (1) **`_densifyLine(line,spacing)`** verdichtet die gefundene Route auf den **typischen (Median-)Punktabstand des ganzen Tracks** (5–50 m geclampt) — der Animator bewegt den Marker **index-basiert** (Punkt/Frame), also gibt mehr Punkte = proportional mehr Frames = realistisches Tempo. (2) Zeit wird über die **Durchschnittsgeschwindigkeit des Abschnitts** `v=dOrig/(tB-tA)` neu getaktet (statt in das alte A→B-Zeitfenster gequetscht); die längere Route braucht ehrlich mehr Zeit, **nachfolgende Zeitstempel werden um `delta=(dNew−dOrig)/v` mitverschoben**. Höhe linear A.ele→B.ele über die neue kumulative Länge. `matchWhole()` (ganzer Track) bleibt bei `_applyMatchedRange` (lineare Verteilung).

**v0.9.291/292 — Höhe korrigieren (DEM-Blend mit sichtbarem Profil):** Nutzer-Idee — GPS-`ele` ist verrauscht → zu viele Höhenmeter. v0.9.291 hatte nur einen „blinden" Button; v0.9.292 (Nutzer-Feedback „man sieht nicht was passiert") macht das Mischen **visuell**. In `onMapReady` wird (nur bei `isMapboxMode()`) ein `raster-dem`-Source `gpxi-dem` (`mapbox://mapbox.mapbox-terrain-dem-v1`, tileSize 512, maxzoom 14) + `map.setTerrain({source, exaggeration:1.0})` gesetzt (Optik bleibt top-down/pitch 0; `exaggeration:1.0` ⇒ `queryTerrainElevation` liefert reale Höhe ohne `{exaggerated:false}`).

Layout: Die Canvas-Section heißt jetzt `#gpxi-canvaswrap` (Flex-Spalte) — Karte `#gpxi-canvas` (`position:relative; flex:1`) oben, **Höhenprofil-Streifen `#gpxi-ele-profile`** (feste Höhe, `hidden` bis geladen) unten. Beim Ein-/Ausblenden des Streifens `map.resize()`.

Flow: **`loadEleProfile()`** (Button `gpxi-ele-load`) fährt `fitBounds(_trackBounds(),{animate:false})`, wartet auf `map.once("idle")` (9 s Fallback), samplet `map.queryTerrainElevation([lon,lat])` pro Punkt → `_demEles` (Array, null bei Miss), `jumpTo(cam)` zurück, blendet Profil ein, aktiviert Regler+Apply. **`drawEleProfile()`** zeichnet ein SVG (`#gpxi-eleprof-svg`, `viewBox 0 0 1000 150`, `preserveAspectRatio=none`, alle Linien `vector-effect:non-scaling-stroke`) mit drei `<path>`: GPS (`gpsArr`), DEM (`_demEles`), Ergebnis (`_blendEles(w)`); x = kumulative Distanz (`_cumDist`), y über min/max aller drei. Kein SVG-`<text>` (würde durch `preserveAspectRatio=none` horizontal verzerren) — Höhenspanne + Höhenmeter (GPS/Karte/Ergebnis via `_eleGain`) stehen in `#gpxi-eleprof-info`. Regler `gpxi-ele-weight` (`input`) ruft live `drawEleProfile()`. **`applyEleBlend()`** (Button `gpxi-ele-apply`) schreibt `_blendEles(w)` in `_points[].ele` (`_pushUndo`, `_dirty=true`, `renderAll/updateUI`). **`_eleInvalidate()`** verwirft `_demEles` + versteckt den Streifen; wird aus `loadTrack`/`clearTrack` und aus `renderAll()` bei Punktzahl-Änderung (`_demEles.length !== _points.length`) gerufen, da sich dann die Indizes verschieben. Gate: ohne Token Load-Button disabled + Hinweis. Korrigierte Höhe geht via bestehendes `gpxinspect_save` (payload enthält `ele`) ins GPX → propagiert in alle Module.

**v0.9.293 — Zoom-Sync Karte↔Profil + Punkt-Modal:** Das Höhenprofil rendert nur das Index-Fenster `[_profI0.._profI1]` (statt des ganzen Tracks). **Karte→Profil:** `map.on("moveend", onMapMoveSyncProfile)` → `_windowFromBounds()` (Punkte in `map.getBounds()` → min/max-Index) → `drawEleProfile()`. **Profil→Karte:** Mausrad (`onProfileWheel`→`_zoomProfileWindow`) und Drag (`onProfileMove`→`_panProfileWindow`) verändern das Fenster und rufen `_fitMapToWindow()` (`map.fitBounds` der Fenster-Punkte). Reentrancy-Schutz: `_syncing`-Flag + `map.once("moveend", …)` — programmatic moves syncen das Profil nicht zurück. `drawEleProfile` legt `_profDraw = {i0,i1,x0,span,W,cum}` für Hit-Testing ab; `_profileIdxAtClientX()` rechnet clientX→viewBox→kumulative Distanz→nächster Index. **Klick-Modell** (Marc-Wahl): Einzelklick (Karte `onPointClick` / Profil `onProfileClick`) zeigt **verzögert (240 ms)** ein leichtes Info-Feld am Punkt (dunkelt NICHT ab — Marc-Korrektur gegen das ursprüngliche `openModal`): **Karte** `showPointInfoMap(idx)` = natives `_maplib.Popup` (am lngLat, folgt der Karte), **Profil** `showPointInfoProfile(idx, clientX, clientY)` = absolute `<div class="gpxi-pinfo-float">` im `#gpxi-canvaswrap` an der Klickstelle. Inhalt aus gemeinsamem `_pointInfoHtml(idx)` (Tabelle aller Felder + DEM-Höhe), Buttons via `_wirePointInfo(idx, closeFn)`. Neuer Klick → Popup/Box wandert (alte wird via `_closeMapPopup`/`_closeProfileBox` entfernt; die beiden schließen sich gegenseitig). Box wird bei jedem `drawEleProfile()` geschlossen (Position sonst stale). **Doppelklick** (`onPointDblClick`/`onProfileDblClick`, mit `e.preventDefault()` gegen Karten-Zoom) cancelt den Timer und ruft `selectAnchor(idx)` direkt. Anker-Auswahl wurde aus `onPointClick` in `selectAnchor()` herausgezogen. Im Profil werden Punkte als `<circle>` gezeichnet, wenn ≤200 sichtbar; Anker A/B als vertikale Linien. Sidebar-`gpxi-sel` zeigt für Einzel-Anker nur noch `#N` (Detaildaten sind im Modal). Cleanup entfernt den window-`pointerup`-Listener + schließt offenes Modal.

**v0.9.294 — verknüpfter Hover-Cursor:** `setHover(idx)` setzt (a) den Ring-Marker auf der Karte (Source `gpxi-hover`, Layer `gpxi-hover-lyr`, transparenter Kreis + weißer Stroke) und (b) den vertikalen Balken `#gpxi-eleprof-cursor` (absolutes `<div>` im `.gpxi-eleprof`, Pixel-x aus `_profDraw` projiziert). **Karte→Profil:** `map.on("mousemove", onMapHover)` (rAF-gethrottelt via `_hoverRAF`) → `_nearestIdxToLngLat()` sucht im sichtbaren Fenster den nächsten Punkt (lon mit `cos(lat)` skaliert) → `setHover`. **Profil→Karte:** SVG-`mousemove` `onProfileHover` → `_profileIdxAtClientX` → `setHover`. `mouseout`/`mouseleave` → `setHover(null)`. Cursor wird in `drawEleProfile` versteckt (Position sonst stale), Marker in `_eleInvalidate` geleert; `_hoverRAF` im Cleanup gecancelt.

**v0.9.295 — Auto-Heilen (Ausreißer + Lücken) + Klick-Toleranz:** `detectGaps()` findet ungewöhnlich lange Segmente (Dropouts): Baseline = **p25** der Segmentlängen (robust, auch wenn der Track viele Lücken hat), Schwelle `max(GAP_FLOOR, base*GAP_FACTOR)` mit dem Empfindlichkeits-Slider (`lerp`), Segmente die einen Spike-Punkt berühren werden ausgeschlossen → `_gaps=[{a,b:a+1,dist}]`. `renderGaps()` zeichnet die Vorschau in **Magenta** auf neue Layer `gpxi-gapfill` (gestrichelte MultiLineString-Füll-Linie) + `gpxi-gapfill-pts` (Geister-Punkte, Budget 600). `runDespike()` ruft jetzt zusätzlich `detectGaps()`+`renderGaps()`; `healAllSpikes()` glättet erst die Spikes (in-place) und füllt dann die Lücken per `splice(g.a+1,0,…)` **von hinten nach vorne** (Index-Stabilität), Zeit/Höhe linear interpoliert. `clearSpikes()` leert auch `_gaps`+Layer. Slider `gpxi-spacing` rerendert die Geister-Punkte live. **Klick-Toleranz:** Map-Klicks sind nicht mehr layer-gebunden, sondern `map.on("click", onMapClick)`/`dblclick` → `_nearestIdxToPoint(px,py,18)` projiziert alle Punkte und nimmt den nächsten im 18-px-Radius (öffnet das Info-Feld schon „nah dran", nicht nur bei 100-%-Treffer). Headless-verifiziert (`/tmp/gaptest.js`: 1 Lücke @ idx20, 24 Füllpunkte, max. Segment danach 20 m).

**v0.9.296 — Inspektor lädt Fremdformate + Track-Fit ohne Fly-in (Beta-Feedback):** (1) `app.gpxinspect_load(path)` ruft jetzt zuerst `self._ensure_gpx(path)` (LOG/FIT/KML/… → GPX), parst den konvertierten Pfad und gibt ihn als `res["src"]` zurück; `loadTrack()` in `gpxinspect/module.js` setzt `_srcPath = res.src || path` (Heilung landet neben der konvertierten Datei). Vorher gab eine rohe `.LOG` `GPXXMLSyntaxException` — alle anderen Lade-Pfade (geotagger/animator) ensure_gpx'en längst, nur der Inspektor nicht. Headless verifiziert (NMEA-`.LOG` → roh wirft, mit ensure_gpx → 6 Punkte). (2) `drawPreview` (animator) und der Track-Load-Fit (tourmap, nach Stats) rufen jetzt `fitTrackPreview/fitTrackToView(false)` (Sprung) statt `(true)` (500/450-ms-Fly-in) + setzen `_lastFitTs=0` (Anti-Cascade-Guard umgehen) — sofortige Track-Ansicht, kein ruckelndes Reinzoomen von der Weltkugel auf schwachen Rechnern. Die 🌍-Welt-Buttons (`_centerWorld`) bleiben absichtlich `WORLD_ZOOM=0` (Kino-Globus).

**Mapbox-Expression-Falle (v0.9.240, schon bei Schildern aufgetreten):** ein zoom-`interpolate` darf NICHT in einem `case` verschachtelt sein (sonst wirft `addLayer` → still verschluckt → Layer/Punkte unsichtbar). Lösung: `interpolate` oben, der Feature-`case` ist der Output-Wert pro Zoom-Stop.

**Schild-`icon-size` — „die Buchstaben tanzen" (v0.9.479 → 480 → 484):** Ein **datengetriebener** `icon-size`-Ausdruck (einer, der eine Feature-Property liest) lässt Mapbox das Symbol beim Zoomen minimal anders rastern — der Text wirkt unruhig. Gebraucht wird er nur fürs Aufpoppen (`popScale` pro Feature). Seit v0.9.484 gilt deshalb:

- Gebaut wird der Ausdruck an **einer** Stelle: `window.__rzSignIconSize(withPop, scale)` in `ui/js/sign_draw.js` (die Datei wird sowohl von der UI geladen als auch von `core/animator.py::_sign_draw_js()` ins Render-HTML eingebettet).
- Der Layer wird **immer** mit `withPop=false` angelegt — Vorschau (`modules/animator/ui/module.js`) wie Render (`_sign_icon_size` in `core/animator.py`).
- `rzSignApplyFrame` schaltet per `setLayoutProperty` auf `withPop=true`, **solange ein Schild in seinem Aufpopp-Fenster steht** (`M ∈ [a_show, a_show+pop)`), und sofort danach zurück. Zustand: `map.__rzSignPopMode`.
- Umschaltkriterium ist das **Fenster**, nicht „popScale ≠ 1": `rzPopScale` ist easeOutBack, überschwingt über 1 und läuft durch die 1 hindurch — ein Wert-Vergleich würde mitten im Aufpoppen zurückschalten (sichtbarer Sprung).
- Der Render-Scale (SSAA/4K) muss der Engine bekannt sein, sonst schrumpfen die Schilder in dem Moment, in dem umgeschaltet wird: `core/animator.py` setzt `map.__rzSignSizeScale = _ss` im Sign-Block.
- Regressionstest: `scripts/selftest_signs.py`, Teil 3.

Die zweite bekannte Ursache fürs Tanzen liegt in der **DOM-Vorschau** (v0.9.473/475): alles, was die Schild-Box zu einer eigenen Bitmap-Ebene promotet (`filter`, `will-change`, `backdrop-filter`, `opacity` auf dem Container, 3D-`transform`), lässt den Text als Bild mitskalieren, weil der Overlay-Preview-Layer per `transform: scale()` skaliert wird. Deshalb Textschatten per `text-shadow`, Bildschatten nur auf `img` — **nie** einen `filter` auf die Box. Bei jeder Schild-Änderung beide Ursachen prüfen.


**v0.9.687 — Web-Werkzeuge im Inspektor (Marc, 10.09.2026: „die App muss alles können, was auch im Web geht"):** Brücke `gpxinspect_werkzeug(action, points, params)` in `app.py` dispatcht auf den Kern, den auch das Web nutzt — `core/gpxtools.py` (`reverse_points`, `rotate_start`, `split_points`, `retime_points`, `km_splits`) und `core/gpxsimplify.simplify_points`. Actions: `reverse`, `rotate {at_index}`, `split {at_index}` → `{parts:[a,b],counts,lengths_m}`, `retime {mode: shift|start|duration|speed, shift_s, start_iso, duration_s, speed_kmh}`, `splits {every_km}` (reine Auswertung), `simplify {tol_m}`. Der Kern kopiert die Punkt-Dicts, deshalb überleben `oi`/`si` und die Sensoren beim Speichern. `gpxinspect_save_teile(parts, src_path, sources)` schreibt `<stem>_teil1.gpx`/`_teil2.gpx` neben die Quelle über `gpxedit.save_points` (kein Überschreiben: `-2`, `-3` …). Frontend (`modules/gpxinspect/ui/module.js`): Block „Weitere Werkzeuge" (`gpxi-wz-*`), `_wzAnwenden(action, params)` → `_wzUebernehmen(points, label)` = `_pushUndo` + `merkeVorher` + `_points` ersetzen + `_hasTime` neu ableiten + `renderAll/updateUI/zeigeVorherNachher`; das Undo-`apply` leitet `_hasTime` ebenfalls neu ab (Zeiten-Werkzeuge). Enable-Regeln in `updateUI`: Startpunkt/Teilen nur mit Anker A allein (`_selA` ≥ 1, Teilen nicht am letzten Punkt), Zeiten nur mit `_hasTime`. Prüfstand-Haken `window.__rzGpxiWerkzeug` (reverse/rotate/split/simplify/retime/splits/punkte/ankerA). Wächter: `tests/test_inspektor_web_werkzeuge.py` (Brücke mit echten Punkten + Mock-Oberfläche mit Undo/Redo je Schritt).

**v0.9.687 — Seitenleiste in Abschnitten (Marc: „übersichtlicher"):** sechs `<details class="gpxi-sec" data-sec="pruefen|heilen|bearbeiten|punkte|verbinden|hoehe">` mit `<summary class="gpxi-mm-title">`; alle Element-IDs unverändert (Wächter-Diff der `id="gpxi-…"`-Menge). Offene Abschnitte in `settings.json[gpxinspect].open_sections` (Default pruefen/heilen/bearbeiten; `window.__rzTestAllOpen` öffnet alle für Prüfstände). ↩︎/↪︎ oben, `.gpxi-foot` (Speichern/Verwerfen) `position: sticky; bottom: 0`. Statuszeile `#gpxi-ab-status` wird in `updateUI` aus `_selA/_selB/_drawMode` gesetzt. Runden-Tabelle steht unter „Anschauen & prüfen", Umkehren/Startpunkt/Teilen unter „Bearbeiten" (Grüppchen `.gpxi-sub`: Abschnitt / am Punkt A / ganzer Track), Ausdünnen + Zeiten unter „Punkte & Zeiten" (Container `#gpxi-toolbox` bleibt).

### `core/animator.py`

**Klassen + Funktionen:**
| Symbol | Zweck |
|--------|-------|
| `MAP_STYLES: dict` | 6 Map-Styles (Schlüssel → Mapbox-Style-URL) |
| `AnimatorConfig` | Render-Parameter (Pfade, Token, Style, Pitch, **`point_density`**, **`transparent_background`** etc.) |
| `find_ffmpeg() -> str` | PATH-Suche + Homebrew-Fallback + imageio-ffmpeg-Bundle |
| `_make_html(...)` | HTML der Web-Karte (`build_interactive_html`) mit `_container_block` + `_north_scale_js` |
| ~~`_make_html_alpha`, `render`, `render_frame`~~ | seit v0.9.752 entfernt — gerendert wird nur über `core/szene.py` |
| `render_frame(cfg, on_progress)` | **(v0.9.307)** EIN statischer PNG-Frame über dieselbe `_make_html`-Pipeline — Tour-Map = Standbild vom Animator |

#### Tour-Map = ein Standbild vom Animator (v0.9.307)

**Motivation:** früher hatte `core/tourmap.py` einen **eigenen, kompletten Render** (eigenes `_make_html`, eigene `TourmapConfig`, eigenes Foto-System) — doppelter Code, der ständig zum Animator nachgezogen werden musste (Spiegelungsregel) und auseinanderdriftete (z.B. Fotos = PhotoPins in Tour-Map, aber Schilder im Animator). **Jetzt:** Tour-Map rendert über die Animator-Pipeline.

- **`render_frame(cfg)`** baut das HTML mit `_make_html(cfg, …)` (identisch zum Video), wartet `isReady`, ruft **einmal** `advanceFrame(lastIdx, bearing, fitCenter, fitZoom, pitch)` (volle Strecke + alle Fotos/Schilder/Overlays via markerAnchor=1), blendet die bewegte `dot-*`-Ebene aus, greift **ein** PNG (`_grab_still_png`, immer PNG + SSAA-Downscale), Schwarz-Frame-Schutz wie Frame 0 im Video. **Kein** ffmpeg, **kein** Loop.
- **`AnimatorConfig`-Felder dafür:** `still_frame` (aktiviert den Pfad), `bearing` (fester Kamera-Bearing), `padding_pct` (Fit-Rand %), `show_pins` (Start/End-Pins). In `_make_html`: `SHOW_PINS`-JS-Konstante + Pin-Ebene (`pin-glow`/`pin-core`, 1:1 aus alter tourmap.py); Bounds-Fit nutzt bei `still_frame` `padding_pct`+`bearing`, sonst weiter `8 %`/`-10` → **Video-Pfad byte-gleich**.
- **Bridge (historisch, vor 0.9.752 — heute Szene-Render):** Der Render lief über `app.py::animator_start_render` mit `still_frame=True` (Worker-Branch rief `canim.render_frame` statt `canim.render`). `overlay_live_enabled=False` (Standbild hat keine Live-Box).
- **v0.9.412 — Snapshot (Animator-Frame als PNG) + Kamera-Übernahme (Tour-Map):** `render_frame` bekam einen **Kamera-Override + Marker-Anker**: `AnimatorConfig.snapshot_center([lon,lat])/snapshot_zoom/snapshot_bearing/snapshot_pitch` ersetzen den Bounds-Fit; `snapshot_anchor` (0..1) setzt den Marker-Index (`round(a·(N-1))`) → **Teil-Track + laufender Punkt sichtbar** (Animator-Frame); ist er `None`, bleibt es der Voll-Strecke-Standbild-Modus (Punkt aus). `snapshot_time_s` treibt `__overlayTiming` (Live-Box-Zeitfenster). **Bridge:** `animator_start_render` erkennt `params.snapshot` → `_still=True` (PNG-Ausgabe) + setzt die `snapshot_*`-Felder auf `cfg`; Worker-Routing zu `render_frame` wenn `still_frame` ODER `snapshot_center` gesetzt. **Frontend (`modules/animator/ui/module.js`):** Buttons `#anim-snapshot` + `#anim-open-tourmap` (nur `!_isStaticFrame`). Snapshot: `_animCameraCorrected(w,h)` (center + `correctedZoom` + bearing + pitch) + `_snapshotAnchorAndTime()` (Scrubber-Timeline-Progress → Track-Anker + Video-Sekunde) → `_snapshotRequest` → normaler Render-Klick (Save-Dialog liefert `.png`, Params spreaden `_snapshotRequest`, Done-Handler zeigt Bild statt Video via `_lastRenderWasSnapshot`). „Als Tour-Map öffnen": RAW-Kamera → `window.__pendingCameraForTourMap` → `switchMod('tourmap')`. **Tour-Map-Übernahme:** `fitTrackPreview` wendet die pending Kamera EINMAL per `jumpTo` an, setzt `_tmCamActive=true` und **überspringt den Auto-Fit** solange aktiv (Re-Layout springt nicht zurück); `#anim-refit` (⤢) löscht `_tmCamActive`. Bei aktiver Freikamera spreaden die Render-Params `snapshot_center/zoom(correctedZoom)/bearing/pitch` aus der AKTUELLEN Tour-Map-Preview (WYSIWYG für die eigene Auflösung), und `collectTourmapExportParams` schickt `view_center([lat,lon])/view_zoom` → `tourmap_html` `map.setView(...)` statt `fitBounds`. Headless verifiziert (render_frame OSM + Kamera-Override + Anker → 668 KB PNG, 0 % schwarz; Generator setView-Pfad).
- **UI (P4, v0.9.308):** Es gibt **kein eigenes Tour-Map-Modul-JS mehr**. `modules/animator/ui/module.js` registriert `RZGPS_MODULES.tourmap` und mountet sich selbst per `mountAnimator(body, headerActions, { mode: "staticFrame", moduleSlug: "tourmap" })`. `_isStaticFrame` blendet alles Animations-Spezifische aus (Timeline, KF-Editor, Live-Stats, Trim, Flug, Rotation, FPS/Dauer …) und schaltet die Standbild-Kamera-Regler frei. Settings persistieren unter dem Projekt-Namespace `tourmap`.
- **Standbild-Kamera-Regler (P4-Ergänzung, v0.9.310):** `#anim-static-camera` (nur im `staticFrame`-Modus sichtbar) mit `anim-static-bearing` (Ausrichtung), `anim-static-padding` (Randabstand %) und `anim-static-pins` (Start/Ziel-Markierung). Persistiert als `static_bearing`/`static_padding`/`static_pins`. `fitTrackPreview` liest im `staticFrame` Bearing+Padding aus den Slidern (sonst `8 %`/`-10` wie der Video-Pfad → byte-gleich). `updateStaticPinsPreview()` zeichnet Start/Ziel-Pins (`preview-pin-glow`/`preview-pin-core`) live in die Vorschau, identisch zum Render-`SHOW_PINS`-Block. Die Params-Builder schicken die Slider-Werte als `bearing`/`padding_pct`/`show_pins`.
- **Status (v0.9.310):** `core/tourmap.py` und `modules/tourmap/ui/` (CSS+JS) sind **gelöscht**. Der `ctmap`-Import in `app.py` ist raus, `ui/index.html` lädt die Dateien nicht mehr. Der Projekt-Settings-Namespace `tourmap` (in `DEFAULT_SETTINGS`) bleibt — er ist jetzt der Settings-Store des `staticFrame`-Modus.

**Tour-Map → interaktiver Leaflet-HTML-Export (v0.9.406):** Neu neben dem PNG-Render. Ziel: eine eigenständige, tokenfreie Leaflet+OSM-Karte fürs Blog (wie `reisezoom.com/havelhoehenweg/`), WYSIWYG zur Vorschau.
- **v0.9.411 — Schilder als echte Bilder (nicht Punkte):** Ursprünglich rendered `signIcon` einen farbigen Punkt + Popup — kein WYSIWYG. Jetzt rastert das Frontend (`collectTourmapExportParams` in `modules/animator/ui/module.js`) jedes sichtbare Schild via `_animSignDrawImageData(s)` → `__rzDrawSign` (dieselbe Canvas-Engine wie Vorschau/Video) auf ein `<canvas>` → `toDataURL('image/png')` und schickt `{lat,lon,img,w,h,anchor}` (w/h = CSS-px = Bildpixel/dpr; anchor = calloutDir/Sprechblasen-Richtung). Bridge `tourmap_export_html` reicht das 1:1 durch (KEIN `_shrink_data_uri` → Schild bleibt scharf). Generator: `signIcon(s)` = `L.icon({iconUrl:s.img, iconSize:[w,h], iconAnchor:signAnchor(s)})`, `signAnchor` mappt bottom→[w/2,h]/top→[w/2,0]/left→[0,h/2]/right→[w,h/2]; Marker `interactive:false` (kein Popup). `signsColor`/`.rz-sign`-CSS sind Legacy/ungenutzt.
- **Generator `core/tourmap_html.py`** (kein Playwright, reiner String-Export, wie `heightanim.make_standalone_html`): `make_tourmap_html(params)` baut ein `<!doctype html>` mit Leaflet 1.9.4 (CDN unpkg), Inline-`D`-JSON, `build()` → `L.map` + `L.tileLayer` (Stil aus `OSM_TILE_STYLES`) + `L.polyline`(`fitBounds`) + Start/Ziel-`pinIcon` + Schilder-`signIcon` (farbiger Punkt, Popup Text+Bild) + Foto-`photoIcon` (📷, Popup Bild+Name). **Consent-Overlay** (optional): Div mit frei editierbarem Text + „Karte laden"-Button, der `build()` bis zum Klick aufschiebt (DSGVO — Kacheln/IP erst nach Zustimmung). `make_tourmap_embed_snippet(html,w,h)` wickelt in `<iframe srcdoc=…>` (WordPress-„Custom HTML"). **Python-`%`-Formatierung → literale CSS-`%` als `%%` escapen.**
- **`OSM_TILE_STYLES`** (osm/topo/cyclosm/humanitarian; label/url/sub/max/attr) ist **SYNCHRON zu `ui/js/util.js` `RZ_OSM_TILE_STYLES`** — bei Änderung beide pflegen. `util.js` hat zusätzlich `osmRasterStyle(id)` (baut ein GL-Style-8-Raster-Objekt; `{s}`-Subdomains → mehrere `tiles`-URLs, funktioniert mit mapboxgl UND maplibregl) + `isOsmStyleKey(id)`.
- **Bridge `Api.tourmap_export_html(params)`** (app.py): `cgpx.parse_gpx`+`downsample(1500)` → `track [[lat,lon]]`; Schilder→`{lat,lon,text,img}`, Fotos→`{lat,lon,img,name}`, Bilder durch **`_shrink_data_uri(uri,max_px=520,q=82)`** (PIL, JPEG, data-URI rein/raus) verkleinert und inline eingebettet → portable HTML. Schreibt `.html` + `_iframe-snippet.txt` nach `RENDERS_DIR`, gibt `{ok,output,snippet,snippet_path,bytes}`. `Api.tourmap_open_in_browser(path)` delegiert an `heightanim_open_in_browser` (webbrowser.open `file://`).
- **WYSIWYG-OSM-Vorschau (Frontend):** Der `#anim-style`-Selektor bekommt im `_isStaticFrame`-Modus eine `<optgroup>` mit den 4 OSM-Stilen — **auch bei gesetztem Mapbox-Token**. `applyStyle(styleKey)` erkennt OSM-Keys (`isOsmStyleKey`) und ruft `map.setStyle(osmRasterStyle(key))` (statt der Mapbox-URL) — läuft auf der bestehenden mapboxgl- ODER maplibregl-Instanz (Raster-Style-Objekt), kein Engine-Wechsel, `rebuildPreviewLayers` nach `style.load`. Persistierter OSM-Stil wird nach `map.once("load")` re-applied (createMap kann nur Mapbox-URLs bzw. OSM-Standard). Der PNG-Render fällt bei OSM-Keys backend-seitig auf `satellite` zurück (`MAP_STYLES.get(cfg.map_style, …["satellite"])`) — OSM-Stile gelten nur für Vorschau+HTML-Export. Die OSM-Sperr-IIFE (`applyOsmStyleLock`) hat eine `_isStaticFrame`-Ausnahme (Select bleibt aktiv, keine „Token nötig"-Sperre).
- **Export-UI (`modules/animator/ui/module.js`, `_isStaticFrame`-only):** Sektion `#tourmap-html-section` (Consent-Checkbox `#tourmap-consent-enabled` + editierbarer `#tourmap-consent-text`/`#tourmap-consent-button`, per `bindSetting` unter `tourmap.html_consent_*` persistiert, Standardtext-Prefill) + Button `#tourmap-export-html`. `collectTourmapExportParams()` sammelt gpx_path, `tile_style` (OSM-Key aus `#anim-style`, sonst „osm"-Fallback), Linie/Pins/Schilder/Fotos (aus `getActiveProject()[_SIGNS_KEY]`/`.photos` + `signs_show`/`photos_show` aus Projekt-Settings), Consent, w/h. `showTourmapHtmlExportModal(res)` = zentriertes Modal (Im-Browser-öffnen/Snippet/Reveal/Schließen), 1:1 gespiegelt vom Höhen-Animator (`heightanim` showHtmlExportModal). Headless verifiziert (Api instanziiert, echte Fixture, 52 KB HTML mit topo-Tiles+Consent+Schild+Foto+Polyline+iframe-Snippet).

> ⚠️ **Abgelöst seit v0.9.752** durch die Einblendungs-Container (Kapitel „Einblendungen als Container“) — historisch.

**Overlay-Zeitfenster (v0.9.228, „Nutzer — ab Sek X bis Sek Y"):** Pro Stats-Box (`overlay-totals` / `overlay-live` / `overlay-bottom`) je `overlay_*_from_s` + `overlay_*_to_s` in `AnimatorConfig` (Video-Sekunden; `to<=0` = bis Ende; Default 0/0 = immer sichtbar). Backend-Helper (Stand damals; `_overlay_windows` ist seit 24.09.2026 entfernt, die Zeitsteuerung läuft über `ui/js/overlay_boxen.js`): `_overlay_windows(cfg)` (ID→`[from,to]`), `_overlay_has_timing(cfg)` (gibt es überhaupt ein Fenster?), `_overlay_timing_js(cfg)` (`<script>` mit `window.__overlayTiming(tSek)` → setzt `visibility` pro Box). Das Script wird an **beide** `overlays_block`-Varianten (normal + alpha) angehängt. Der Single-Track-Render-Loop ruft `window.__overlayTiming(frame/fps)` pro Frame — **nur** wenn `_ov_timed` (= `_overlay_has_timing`) true ist (kein Perf-Overhead sonst). Frontend-WYSIWYG: `_animOverlayTimingPreview(tSek)` spiegelt das im Probelauf (`runTimelinePreview` step: `tSek = timelineProgress × (intro+anim+hold)`), Preview-Boxen sind via `data-ovbox="totals|live|ele"` taggbar; `tSek<0` blendet alle wieder ein. UI: zwei `number`-Inputs pro Box in der Sidebar-Overlay-Sektion (`anim-ov-{totals,live,ele}-{from,to}`), `bindSetting` `type:"number"`, projekt-bewusst.

**Ruhige Kamera / entkoppelte FreeCamera (v0.9.318, gegen Berg-Hüpfen):** Mapbox GL v3 setzt bei `setCenter([lon,lat])`/`jumpTo` mit aktivem Terrain die **Kamera-Höhe = Geländehöhe unter der Mitte + feste Flughöhe** → bei Keyframe-Flügen über bergiges Terrain „reitet" die Kamera 1:1 aufs Gelände und hüpft. **Mit Pixel-Messungen diagnostiziert** (Sandbox `camera-sandbox/camera_terrain.html`): Ursache ist NICHT die Interpolation (linear ist am ruhigsten), sondern die Terrain-Kopplung; das Wackeln skaliert mit der Überhöhung. Verworfen (kein Effekt): Spline/Monoton-Interpolation, DEM-Detailstufe (`maxzoom`).
- **Lösung (Marc/Nutzer-Idee, Sandbox-validiert):** Kamera vom Terrain **entkoppeln** = framing-treue FreeCamera. Pro Keyframe-Anker die **exakte 3D-Kamera** auslesen (`map.getFreeCameraOptions()` → `position` Mercator-x/y/z + `orientation`-Quaternion), und **zwischen** den Keyframes die **Position linear im Mercator-3D-Raum** + **Orientierung per nlerp** interpolieren → `setFreeCameraOptions()` pro Frame. An den Keyframes 1:1 das gewollte Bild, dazwischen ruhig. Sandbox @2× Überhöhung: gekoppelt Median-Ruck ~0,47 vs. entkoppelt ~0,16 (~3× ruhiger), echter Render-Median 0,078.
- **Config/Schalter:** `AnimatorConfig.smooth_camera_3d` (bool, **Default False**). Setting `smooth_camera_3d` im `animator`-Namespace, Bridge in `app.py`. **UI:** Checkbox `#anim-smooth-camera` („🎥 Ruhige Kamera (3D-Terrain)") ÜBER der Classic/KF-Umschaltung, `bindSetting type:"bool"`. Ersetzt den entfernten `follow_height_smooth`/`#anim-follow-height`-Regler (war seit v0.9.317 No-Op). `tourmap`-staticFrame blendet die Zeile aus (`#anim-smooth-camera-row`).
- **Weich zwischen den Stützstellen (26.10.2026):** `_faithSeek` (Vorschau/Szene) und `__camFaithful` (klassischer Render) verbanden die Stützstellen (15/s, `_nSamp`) gerade — bei 30 fps je zwei Bilder gleich schnell, dann ein Tempo-Sprung (Mammut-Abgleich mit Blender: 230 von 1198 Bildern > 2 m/Bild, auch im MP4 per Phasenkorrelation sichtbar). Jetzt monotone kubische Hermite-Kurve je Wert (Fritsch-Carlson/PCHIP, `rzPchip` in `ui/js/util.js`, Spiegel `__rzPchip` in `core/animator.py`) für pos x/y/z, eM, Blickrichtung/Neigung (Winkel auf den kürzeren Weg zu A gefaltet); Mapbox-Quaternion bleibt nlerp. Trifft jede Stützstelle exakt, kein Überschießen an Halten. (Die frühere Notiz „Spline verworfen“ betraf das Berg-Hüpfen, nicht das Tempo.) Wächter `tests/test_kamera_weich.py` (Kurve + echter Kamera-Export: gerade/ungerade Bilder gleich stark beschleunigt).
- **Feste Geländehöhe je Stützstelle (08.09.2026, v0.9.664):** `_faithBuild` (Vorschau/Szene) und `_kf_cam_list`→`__camPrepFaithful` (klassischer Render) lasen die Höhe unter der Bildmitte bisher per `queryTerrainElevation` — also aus den Höhenkacheln, die beim Aufbau gerade geladen waren (MapLibre läuft zu Eltern-Kacheln hoch, liefert nie null). Frische Render-Seite = grobe Übersichtskacheln, warmgespielte Vorschau = feine: in der Masca-Schlucht 400–700 m Unterschied, das Video flog entsprechend tiefer („hüpft wie ohne ruhige Kamera“). Jetzt: `core/demsample.hoehen(points, z=13)` liest AWS-Terrarium-Kacheln FESTER Stufe (bilinear, <0 m → 0 m, Datei-Cache der Kachel-Weiche unter `#raw`), Bridge `Api.dem_hoehen(points, z)`. `_faithBuild` läuft in drei Gängen (Stellen bestimmen → Höhen holen → Kamera lesen), `_kf_cam_list`-Einträge tragen `ele`=Höhe×Überhöhung und `dem: true`, das JS nimmt sie dann direkt. Nur wenn die Gelände-Quelle Terrarium ist (`_demFest()`: encoding oder URL `terrarium|terrain-aws`); Mapbox-/MapTiler-DEM bleibt beim Kartenweg. Prüfstand: `[faith-build] … Höhen fest z13` im Log; Wächter `tests/test_demsample.py`. Messung (Szene-Seite 4K, kalt vs. nach 4 s Kachel-Laden neu gebaut): vorher Kamerahöhe bis 680 m auseinander, nachher 0,0 m.
- **Kein Gelände-Sitz im Render (08.09.2026, v0.9.665):** `rzSeatMapLibreCenter` (ui/js/util.js) schreibt die abgefragte Geländehöhe per `setCenterElevation` in die Karte, sobald sie 300 ms still steht (gegen „Kamera steckt im Berg" im Ruhezustand). In der Vorschau feuert das während eines Laufs nie, weil die Uhr jedes Bild neu bewegt — im Render wartet jedes Bild auf alle Kacheln (gemessen ~380 ms bei 4K), also feuerte der Sitz bei 119 von 120 Bildern und zog die Kamera auf jede Rinne: Mittelpunkt-Höhe = Geländehöhe, Sprünge bis 1173 m je Bild in der Masca-Schlucht. **Seitdem:** `seat()` steigt aus, solange die Schrittmodus-Schleife läuft (`window.__rzStepMode && window.__rzPreviewStep.ready`); die je Bild von `rzMlCamApply` gesetzte feste Stützstellen-Höhe bleibt stehen. Gemessen danach: 0 Sitze, Mittelpunkt-Höhe max 24 m Änderung je Bild statt 1173 m. Prüfstand: `sitz_test.py` (Schrittmodus vs. Uhr).
- **Verkleinern in ffmpeg (08.09.2026, v0.9.666):** Der SSAA-Downscale lief als PIL-Lanczos plus zweiter JPEG-Kodierung im Python-Prozess, also auf dem kritischen Weg (gemessen 187 ms je Bild bei 4K, unter Last bis 688 ms). Jetzt setzt `_vf_args(cfg)` einen `scale=W:H:flags=lanczos`-Filter (davor `format=rgb24`/`rgba`, damit nicht auf halbierten Farbkanälen skaliert wird), `_grab_frame` gibt das Bild unverändert in die Pipe, und `cfg.skalieren_in_ffmpeg` schaltet das je Render-Pfad ein (Standbilder NICHT). Gemessen an denselben vier Sekunden in 4K: 1126 → 884 ms je Bild; gegen eine verlustfreie Referenz 49,5 dB (alter Weg 45,8 dB, weil die zweite JPEG-Stufe Ringing addierte). Der Filter behebt nebenbei Chromiums ungerade Bildhöhen (4800×2699), an denen libx265 früher ausstieg.
- **Kacheln vorwärmen in der Szene (08.09.2026, v0.9.666):** Wie der klassische Pfad seit v0.9.19 (`window.prewarmTiles`), nur über `__rzPreviewStep.seek`: rund 6 Haltepunkte je Sekunde Video (min 12, max 200), je einmal `_WARTE_BILD_JS`. Kalt gemessen (Masca, 4 s, 4K, frischer Kachelspeicher): ohne 2336 ms/Bild, 24 Halte 1703, 48 Halte 1611. `RZ_VORWAERMEN=0` schaltet ab. Prüfstand: `kalt_render.py` (eigener leerer `TILE_CACHE_DIR` je Lauf).
- **Vorwärmen grob → fein, begrenzt (30.09.2026, v0.9.742):** `szene._grob_nach_fein(n)` (0, n−1, Mitte, Viertel, Achtel …) statt der Reihe nach — der frühe Abbruch (Median der letzten 6 < 500 ms ab 12 Halten) sah vorher nur das Intro. Je Halt `_WARTE_VORWAERMEN_JS` (Idle-Grenze 2,5 s statt 5 s), Zeitbudget `RZ_VORWAERMEN_S` (Standard 45 s), Fortschritt je Halt (`szene.vorwaermen_n`). Kalt gemessen (Schnell-Video 9:16, 20 s): 104 → 45 s Vorwärmen, 226 → 185 s gesamt, ohne 281 s. Wächter `tests/test_vorwaermen.py`.
- **Render (`core/animator.py`):** `window.__camPrepFaithful(camList)` (liest pro KF die FreeCamera via jumpTo+getFreeCameraOptions), `window.__camFaithful(t)` (interpoliert + setFreeCameraOptions), `window.__nlerpQuat`. `advanceFrame(...,setCam)` — bei `setCam===false` wird die Kamera NICHT gesetzt (Linie/Punkt/Overlays laufen weiter), die FreeCamera übernimmt. Render-Loop: vor der Schleife KF-Anker sammeln (alle kamera-relevanten Lanes + 0/1), Params pro Anker via `interpolate_properties`, `__camPrepFaithful`; **Gate** `smooth_camera_3d` + ≥2 Anker (`_use_faithful`). Debug-Aus: `RZ_NOFAITHFUL=1`.
- **Kamera-Diagnose (21.08.2026):** `RZ_CAMDEBUG=1` loggt im Render pro Frame Soll-Kamera (frame_zoom/pitch) und Ist-Zustand aus Mapbox (Zoom/Center/Pitch/FreeCamera-Höhe/Geländehöhe) — damit lässt sich „Vorschau ≠ Video" in Minuten auf Interpolation (Soll falsch) oder Mapbox/Terrain (Ist ≠ Soll) eingrenzen. `RZ_SLOWNET=dem:8` bzw. `RZ_SLOWNET=all:5` verzögert DEM- bzw. alle Mapbox-Requests künstlich (Nachstellen langsamer Verbindungen).
- **⚠️ Zeit- vs. Anker-Achse (siebte Stelle dieser Fehlerfamilie, 21.08.2026):** `interpolate_properties` bekommt seit v0.9.520 einen ZEIT-Anteil; JEDER Segment-/Stützstellen-Lookup darin muss über `_x(ev)` (= `zeit`) laufen, nie über `ev["anchor"]`. Zuletzt übersehen in `_maybe_flyto_interp` (van-Wijk-Segmentsuche) → Render kampierte reingezoomt auf späteren Keyframes, Vorschau nicht (Nutzer-Video-Report). Paritäts-Beweis Vorschau-JS ↔ Render-Python: `tests/test_flyto_zeitachse.py` (Golden Values aus `interpolateCameraJs`).
- **⚠️ Cloud-Schlüsselbund-Disziplin (v0.9.526, Pflicht):** `cloud_status` und ALLES, was beim App-Start oder periodisch läuft, darf den Schlüsselbund NICHT anfassen — Eingerichtet-Status kommt aus `CLOUD_MARKER` (`cloud_zustand.json`, unsensibel: nur Flag+Adresse). Geheimnisse holt ausschließlich `_cloud_zugang()` (gecacht, gelockt; merkt sich Fehlschläge für die Sitzung — Neuversuch nur über `_cloud_neuversuch()` aus bewussten Nutzer-Aktionen). Hintergrund: macOS bindet „Immer erlauben" an die App-Signatur; Ad-hoc-Builds änderten sie bei jedem Build → Passwortdialog bei jedem Start (Marc, 21.08.2026). Deshalb signiert `build.sh` jetzt mit der Developer-ID, wenn vorhanden. Wache: `tests/test_cloud_stoert_nicht.py`.
- **Preview (`modules/animator/ui/module.js`):** `runTimelinePreview` spiegelt das: Prep (gleiche Anker-/Param-Logik, KF-Center via `interpolateCameraJs`/Track-Punkt), Helper `_faithSeek`/`_nlerpQ`, `_savedCam`-Restore nach Prep (gegen Start-Flicker). Im `step` statt `map.jumpTo` → `_faithSeek(timelineProgress)`. **Nicht** in `scrubPreview` (statische Einzelposition = unkritisch).
- **Mapbox-API:** `getFreeCameraOptions/setFreeCameraOptions`, `MercatorCoordinate(x,y,z)`, `FreeCameraOptions.position/orientation`. Portierbar zu MapLibre (FreeCamera-API dort vorhanden; Konstanten ggf. nachjustieren).
- **Offen:** Edge-Cases mit aktiver Funktion (Welt-Anflug-Keyframes, Multi-Track) noch nicht voll durchgetestet; lineare Pos-Interpolation hat kleinen Eckknick an KF-Grenzen (Marc bevorzugt linearen Feel).

**Ghost-Track (v0.9.169/170):** `AnimatorConfig.ghost_track_enabled` + `ghost_track_opacity` (0..1) + `ghost_track_color` (eigener Color-Picker, v0.9.170, Default = Track-Farbe). Zeichnet die GANZE Route schwach im Hintergrund, während nur der animierte Teil (Source `track`, per `advanceFrame` getrimmt) voll darüber liegt. UI-Helper: `currentGhostColor()`, Persistenz-Key `ghost_track_color`; Toggle/Opacity/Color teilen sich `syncGhostUi` (Felder `anim-ghost-color-field` + `anim-ghost-opacity-field`).
- **Mapbox-Render (`_make_html`):** eigene Source `track-ghost` mit ALLEN `allCoords`, Layer `track-ghost` direkt nach der `track`-Source added = unterster Track-Layer. Statisch (nie animiert).
- **Alpha-SVG (`_make_html_alpha`):** `<polyline id="trk-ghost">` VOR der geshadowten `<g>`-Gruppe (kein Drop-Shadow), Punkte einmalig in `advanceFrame` aus `projected` gesetzt (`window._ghostSet`-Guard).
- **Preview (`modules/animator/ui/module.js`):** Source `preview-ghost` (volle `currentCoords`) + Layer `preview-ghost` vor `preview-shadow`; `applyGhost()` steuert visibility/opacity/color/width live; `currentGhostEnabled()`/`currentGhostOpacity()` (Slider %→0..1). Persistenz-Key `ghost_track_opacity_pct` (in %).
- **Nur Animator** (nicht Tour-Map): dort ist der ganze Track ohnehin statisch sichtbar → erlaubte Ausnahme von der Animator↔Tour-Map-Spiegelung.

**Wegpunkt-Schilder (v0.9.171):** Text-„Schilder" entlang der Route, erscheinen wenn der Marker den Punkt erreicht (gleiche `track_anchor`-Logik wie Foto-Pins, aber als **HTML-Marker** statt Symbol-Layer — wegen Sprechblasen-Styling + Zoom-Skalierung).
- **Datenmodell:** Projekt-Root `signs: [{lat, lon, text}]` (via `saveActiveProjectPatch`/`session_update_project_root`); `signs_show` + `signs_size_px` pro Modul (`saveProjectSettings("animator", …)`).
- **Render (`core/animator.py`):** `AnimatorConfig.signs/signs_show/signs_size_px`; `signs_block` baut `mapboxgl.Marker` (Element `.wp-sign`, `anchor:'bottom'`); `window.__signsUpdate(markerAnchor, zoom)` aus `advanceFrame` → opacity (erreicht?) + `scale = clamp(0.55..2.2, 2^((zoom-14)*0.45))`. CSS-Konstante `_WP_SIGN_CSS` (muss == Preview-CSS `.wp-sign*` in `modules/animator/ui/module.css`). Alpha-SVG-Modus: NICHT unterstützt (wie Foto-Pins) → Phase 3.
- **Preview (`modules/animator/ui/module.js`):** `_animSigns*`-Funktionen (Place-Mode via `map.on('click')` → nächster Track-Index → Text-Modal; Marker-Attach; `_animSignsApplyMarkerAnchor(real)` / `_animSignsUpdateAtAnchor(timeline)` aus scrubPreview+step). Exponiert als `window.__rzAnimSigns`.
- **Nur Animator** (Tour-Map: ganze Route statisch → erlaubte Spiegelungs-Ausnahme).
- **v0.9.172:** von HTML-Markern auf **GPU-Symbol-Layer mit Canvas-Bild** umgestellt (HTML-Marker drifteten bei Kamerafahrt). Bild via `_animSignDrawImageData` (Preview) bzw. `_SIGN_DRAW_JS`→`__drawSign` (Render) → `map.addImage(ImageData)` → Symbol-Layer `anim-signs-lyr` (`icon-anchor:bottom`, `icon-size` zoom-interpoliert, viewport-aligned = Billboard). Filter wie Foto-Pins (`__signsAnchorFilter`).
- **v0.9.173:** 4 Stile (`signs_style`: callout/banner/pin/signpost) + `signs_color`.
- **v0.9.179 — voll customizable + GEMEINSAME Engine (wichtig!):** die früher **zwei synchron gepflegten Zeichen-Kopien** sind durch EINE Quelle ersetzt: **`ui/js/sign_draw.js`** definiert `window.__rzDrawSign(opts)` / `__rzSignFrame(map,lyr,src,metas,M)` / `__rzSignMeta(sign,durSec)`. Das UI lädt die Datei als `<script>` (ui/index.html, vor module.js); der Render liest **dieselbe Datei** via `core/animator.py:_read_sign_draw_js()` (`Path(sys._MEIPASS or repo)/"ui/js/sign_draw.js"`, gecacht in `_sign_draw_js()`) und bettet sie inline ein. **Kein `_SIGN_DRAW_JS`-Klon mehr.** Per-Schild-Datenmodell (`_SIGN_DEFAULTS`/`_animSignNormalize` im UI, `_sg()`-Fallbacks im Render): style/color/bg/textColor/font/weight/italic/align/size/radius/padding/opacity/border{Color,Width}/shadow{,Color,Blur}/zoomScale/alwaysVisible/before/after/entry/anchorMode. Editor `_animSignsOpenEditor` = schwebendes Panel an `document.body` (über die Karte hinaus ziehbar, z-index 9999).
- **v0.9.181 — Mapbox-Expression-Gotchas (KOSTEN-mich-Stunden-Lehre):** Schild-Layer kam GAR NICHT (addLayer warf, im try/catch verschluckt). Zwei Regeln: (a) **`feature-state` NICHT in LAYOUT-Properties** (nur Paint) → Fade läuft über `icon-opacity` (paint) + `feature-state` `op`; (b) **`['zoom']`-Interpolate muss TOP-LEVEL sein**, nicht in `case` verschachtelt → `icon-size` ist top-level `interpolate`, die Pro-Schild-Umschaltung (`zoomScale`) steckt in den OUTPUT-Werten (`['case',['==',['get','zoomScale'],true],v,1.0]` je Stop). **Lehre: Layer-Expressions immer gegen echte MapLibre/Mapbox-Instanz testen** (`tests/` via playwright+maplibre-gl@unpkg, kein Token nötig) — nicht nur das Canvas-Zeichnen.
- **v0.9.185 — Leeren:** `clearGlobalGpx` (gpx-bar.js) ruft `window.__rzAnimSigns.clearAll()` (zeigt immer auf den LEBENDEN Mount → closure-sicher gegen veraltete Resetter) + löscht `last_gpx_path` (sonst lud der Auto-Restore das GPX beim Neustart wieder).
- **v0.9.187 — Timing-BUG-FIX (wichtig!):** in `_make_html` wurde `compute_track_anchors(..., coords)` mit der **nicht existierenden** Variable `coords` aufgerufen (Param heißt `ds_points`) → NameError still vom `except` verschluckt → `track_anchor` blieb 0 → Schilder UND Foto-Pins erschienen ab Frame 0. Fix: `ds_points` (= `allCoords`/Marker-Punkte). Anker = Index-Fraktion, Marker = `safe/(totalPoints-1)` (index-linear in Zeit via `rel=int(anim_frame*coords_per_frame)`) → konsistent.
- **v0.9.857 — Laufpunkt-Schild fährt aus dem Bild:** `_ctLaufpunktAt` (module.js): Punkt darf außerhalb liegen (bis eine Bildbreite/-höhe), das Schild bleibt auf seiner Seite und wird nur ausgeblendet (`ct-lp-weg`), wenn kein Stück mehr im Bild ist; Seitenwechsel (Kostenrechnung Rand + andere Einblendungen) nur noch mit `seite_wechseln === true` und Punkt im Bild. Neuer Schlüssel statt `ausweichen`, weil container.js `ausweichen` bisher immer als true gespeichert hat — alte Schilder fahren so ebenfalls hinaus (Marc 06.11.2026, wie die iOS-App). Test `tests/test_laufpunkt_schild_rand.py` (alter Code: 6 Fehler).
- **v0.9.857 — Drehung weich (Mapbox):** `rzQuatWeich` (ui/js/util.js) / Spiegel `__rzQuatWeich` (core/animator.py): Quaternion je Anteil mit `rzPchip` zwischen den Stützstellen, Nachbarn vorher auf die Seite von A geklappt (q ≡ −q), danach normiert; fehlt ein Wert, nlerp wie bisher. Genutzt in `_faithSeek` und `__camFaithful`, wenn `A.ori` gesetzt ist (Mapbox-Engine, FreeCamera). Anlass: Hinweis aus der iOS-App (Kamera dort nur an 15-Hz-Stützstellen gerade verbunden → Paar-Hüpfen). Desktop gemessen: Position seit 26.10. weich, Teide-Render ohne Paar-Muster; Mapbox-Drehung war die letzte gerade Stelle (im echten Mitfliege-Clip unter der Messgrenze). Wächter `tests/test_kamera_weich.py` Teil C (nlerp-Gegenprobe paarweise, neu Verhältnis 1,00, trifft Stützstellen auch als −q).
- **v0.9.856 — Start ohne Bilder-Ordner (Windows):** `_bilder_ordner()` (app.py) holt unter Windows den Bilder-Ordner per `SHGetKnownFolderPath(FOLDERID_Pictures)` (OneDrive-Umleitung, verschobener Ordner), sonst `~/Pictures`. Scheitert `TOURMAPS_DIR.mkdir` trotzdem (`OSError`), weicht `TOURMAPS_DIR` auf `APP_SUPPORT / "Tour Maps"` aus, statt den Start abzubrechen. Der Speichern-Dialog nutzt denselben Helfer als Vorschlag. Test `tests/test_bilderordner_start.py` (toter `Pictures`-Symlink; alter Code: `FileNotFoundError`).
- **v0.9.855 — Foto im Editor ziehbar, Rand am Videoende, Auswahl bleibt:** `rzDrawSofortbild` (sign_draw.js) liefert jetzt wie die anderen Stile `text` (Unterschrift-Streifen unter dem Bild, Drehung vernachlässigt) — ohne `text` legte `bildGroesse` (sign_dom.js) die unsichtbare `rz-sign__cap` über das ganze Bild, `_animSignTippbar` machte sie editierbar und ihr `mousedown`-`stopPropagation` blockierte den Marker-Drag. Zusätzlich in `_animSignTippbar`: Bild-Modus ohne Textfläche (`__bildMass.text` leer) → nicht tippbar. Schilder-Spur: Segment-Flag `ohneAus` (bis Videoende, Ausblendung wirkungslos) → timeline.js zeichnet keinen `aus`-Griff (der saß auf dem rechten Rand, z-index 4 > 3). timeline.js `_win(mousedown)`: Klicks in `#rz-detail` / `.sign-editor` heben die Balken-Auswahl nicht auf; die Entfernen-Taste ignoriert dort fokussierte Elemente. Test `tests/test_foto_ziehen_editor.py`.
- **v0.9.854 — Spur = Vorschau bei Halten; Editor-Schild blass:** Schilder ohne `timeAnchor` mit `after` > 0 verlängern `after` um den Halt an ihrer Stelle (`_animSignMitAnker` / `_animSignHaltAnker`, Vorschau + Video). Die Schilder-Spur (`_sgMeta`) rechnet jetzt über `__rzAnimSigns.spur.mitAnker` dieselbe Verlängerung; `spur.haltSek(sn)` = Verlängerung in s — `_sgWerteAusBalken` zieht sie beim rechten Rand ab und schreibt sie beim Verschieben (fester Zeitpunkt → keine Verlängerung mehr) in `after`. `_animSignsApplyDOM`: das Schild im Editor (`_animSignForceIdx`) bleibt sichtbar, außerhalb von `a_show…a_hide` aber mit Deckkraft 0,35, Klasse `rz-sign--ausserhalb` und Hinweis (`signs.edit_ausserhalb`). Deckkraft wird gegen `wrap.style.opacity` geprüft (Neu-Stylen im Editor setzt sie zurück). Test `tests/test_schild_halt_spur.py`.
- **v0.9.735 — Ein-/Ausblenden getrennt:** Felder `entry_s` (null = 0,6 s Einblenden / 0,5 s Aufpoppen), `exit` (none/fade/pop/both; **null = altes Verhalten**: Einblenden ⇒ 0,6 s Ausblenden, sonst keins), `exit_s`. `__rzSignMeta` liefert zusätzlich `fadeIn/fadeOut/popOut` (anteilig gekürzt, wenn sie nicht ins Fenster passen; kein Ausblenden bei `a_hide = 2`), `fade/pop` bleiben als Einblende-Spannen. Deckkraft für GPU- und DOM-Weg über `__rzSignDeckkraft(meta, M)`; Wegpoppen = `rzPopScale` rückwärts im Fenster vor `a_hide`. Schilder-Spur der Zeitleiste mit `blendenGriffe` (Griffe `ein`/`aus` → `_sgWerteAusBalken` setzt `entry_s`/`exit_s`). Render: Felder in `core/animator.py` durchgereicht.
- **v0.9.188:** `alwaysVisible` (ganze Zeit zeigen → `__rzSignMeta` gibt `{a_show:-1,a_hide:2}`) + Preview-Schalter `_animSignsPreviewAll` (nur Vorschau: alle zeigen, `setFilter ['all']` + op=1).
- **Render-Backend:** `AnimatorConfig.signs/signs_show/signs_size_px/signs_style/signs_color` (globale Fallbacks); `signs_block` baut per-Schild-Props (`signs_for_render`), Source `anim-signs-src` (feature `id:i`, props `a_show/a_hide/zoomScale`), Layer `anim-signs-lyr`, `window.__signsAnchorFilter(M)` → `window.__rzSignFrame`. **Alpha/SVG-Render-Modus: noch ohne Schilder** (TODO).
- **v0.9.255/256 — HYBRID-Rendering (wichtig, behebt Flacker↔Schwimm-Zielkonflikt):** Schilder rendern in der **Vorschau** jetzt modusabhängig (`_animSignEditMode`):
  - **Editier-Modus (Editor offen):** echte **HTML-Marker** (`mapboxgl/maplibregl.Marker`, Element gebaut+gestylt via NEU **`ui/js/sign_dom.js`** → `window.__rzSignDomBuild/Style/ZoomScale`). Live-Updates am stehenden Element = **kein Flackern** (kein addImage-Re-Upload). Kamera steht beim Editieren → **kein Schwimmen**. `_animSignsAttachDOM`, `_animSignsApplyDOM` (Change-Detection: nur display/opacity/scale bei Wechsel schreiben — sonst Jank), `_animSignsUpdateInPlace` (nur im DOM-Modus). Klick öffnet Editor via DOM-`click`-Listener am Wrap (kein `queryRenderedFeatures` mehr).
  - **GPU-Modus (Probelauf/Export/Ruhe):** der bestehende **Symbol-Layer mit Canvas-Bild** (`sign_draw.js` → `addImage`) — flüssig wie die Foto-Pins, **kein Schwimmen**. `_animSignsAttachGPU`, `_animSignsApplyGPU` (= `__rzSignFrame`).
  - **Dispatch:** `_animSignsAttachToMap`/`_animSignsApplyMarkerAnchor` verzweigen nach `_animSignEditMode`. Umschaltung in `_animSignsOpenEditor` (→DOM, `editMode=true`+reattach) / `_animSignsCloseEditor` + `window.__rzAnimSigns.beginPreview()` (→GPU). `_animSignsDetach` räumt BEIDE (Marker + Layer/Images).
  - **WICHTIG (Mapbox-Marker-Fallen):** (a) am Wrap **kein** `position`/`transform` setzen — Mapbox nutzt das selbst zur Positionierung; die Zoom-Skalierung läuft am INNEREN `.rz-sign`-Element (`__card`). (b) Marker-Anker `bottom`: der Wrap reserviert unten `padding-bottom` = Höhe der Dekoration (Sprechblasen-Spitze/Pfosten), damit die Spitze am Geo-Punkt sitzt und nicht „unter" dem Anker verschwindet.
  - **`beginPreview` (window.__rzAnimSigns):** Force-Modi (`_animSignForceIdx`, `_animSignsPreviewAll`) leben im Schild-Scope → von `runTimelinePreview` (anderer Scope) NUR über diese Methode zurücksetzbar (direkter Zugriff crasht „Can't find variable").
  - **Render bleibt unverändert GPU** (`core/animator.py`) → Probelauf (GPU) ist WYSIWYG zum Export.
- **v0.9.256 — `decoScale`** (Stangen-Länge, Default 0.5): Faktor der Box-Höhe für Banner-Pfosten/Wegweiser-Stange, in BEIDEN Pfaden (`sign_dom.js` + `sign_draw.js`). Editor-Slider `#se-deco` nur bei `style∈{banner,signpost}` sichtbar (Toggle bei `#se-style`-`change`).
- **v0.9.483 — Etappen (`<trkseg>`) werden nicht mehr über die Grenze hinweg verrechnet:** `TrackPoint.seg` (Etappen-Index, läuft über ALLE `<trk>`/`<trkseg>` durch) + `TrackStats.n_segments`. In `parse_gpx` bekommt jeder Punkt seine Nummer; in der Kumulier-Schleife wird an einer Segmentgrenze **weder Distanz noch Zeit** addiert, und `_compute_ascent_descent` läuft **je Segment** (sonst wäre der Höhenunterschied zwischen zwei Etappenorten ein Anstieg). **Semantik-Änderung mit Ansage:** `elapsed_s` war „aktueller Zeitstempel minus erster"; jetzt ist es die **aufsummierte Zeit ohne die Pausen zwischen Etappen**. Für Einzeltracks (ein Segment) ist das numerisch identisch — an drei Fixtures gegen den alten Code geprüft, Distanz/Dauer/Anstieg bitgleich. **Symptom vorher** (gemeldet vom reisezoom-Chat beim Artikel-Einbau, Ruppiner Rundweg mit 6 Etappen): 490,6 km statt 250,9 km, Dauer 12947 h, Ø-Tempo 0,0 km/h, und auf der Karte gerade „Beamer"-Linien zwischen den Etappen. **Web mitgezogen:** `api/convert.py` reicht `seg` je Punkt + `n_segments` durch; `index.html` zeichnet mit `segLatLngs()`/`emCoords.segs` je Etappe eine eigene Polyline (Leaflet nimmt ein Array von Arrays), `CUM` überspringt die Sprünge, und der clientseitige `parseGpxText` (nur Beispiel-Track) rechnet identisch. **Merker:** wer eine neue Kennzahl über `pts` summiert, muss `seg` beachten — die Segmentgrenze ist die Stelle, an der Track-Mathematik falsch wird.
- **v0.9.482 — Stecknadel-Echtzeit + Vorschau/Video-Gleichstand (Beta-Tester-Meldung zu v0.9.481):** zwei Fehler in `ui/js/sign_dom.js`. (1) **Nadel reagierte nicht live:** die Füllung des Tropfens steckte fest im `innerHTML` (`fill="var(--rz-box…)"`) und das Element wird nur **einmal** erzeugt (`if (!pin)`) → eine geänderte `accent`-Farbe erreichte die Nadel im offenen Editor nie; sichtbar wurde sie erst beim Schließen, weil dann der GPU-/Canvas-Pfad übernimmt (dort war sie seit v0.9.481 korrekt). Fix: `pinPath.setAttribute("fill", …)` bei **jedem** `style()`-Lauf, Ausdruck 1:1 wie `sign_draw.js` (`ownAccent ? o.accent : (boxTransparent ? "#15171c" : boxFill)`). **Merk-Regel: alles, was in `sign_dom.js` per `innerHTML` einmalig erzeugt wird, muss pro `style()`-Lauf nachgezogen werden — CSS-Custom-Properties tun das von allein, Attribute nicht.** (2) **Vorschau ≠ Video bei der Sprechblase:** `sign_draw.js` zeichnet die Spitze nur bei `!boxTransparent || ownAccent`, die DOM-Vorschau malte sie immer (bei transparent+auto sogar in der Track-Farbe statt der Box-Farbe). Jetzt identische Kaskade, und für den Nicht-zeichnen-Fall wird `--rz-tail: transparent` gesetzt (keine Änderung an den vier `::after`-Regeln nötig). Nebenwirkung, bewusst: die Nadel folgt nicht mehr der **Hintergrund-Deckkraft** — sie tat es nur in der Vorschau, das Video ignorierte sie schon immer; Gleichstand schlägt Alt-Verhalten. Regressionstest `scripts/selftest_signs.py` um Teil 2 erweitert (Umstylen EINER bestehenden Karte + Pixel-Abgleich Vorschau↔Canvas für vier Farbkombinationen).
- **v0.9.481 — Zeiger (Spitze/Nadel) mit eigener Farbe + Position:** zwei neue Schild-Felder `accent` (Hex oder `"auto"`, Default `auto`) und `tailPos` (`left|center|right`, Default `center`). `auto` = Alt-Verhalten (Zeiger folgt der Box-Farbe), sonst gewinnt die eigene Farbe — **auch bei `bg:"none"`**, wo vorher mit dem Hintergrund auch der Zeiger verschwand. Betrifft `style` `callout` (Sprechblasen-Spitze) und `pin` (Nadel). **`sign_dom.js`:** CSS-Custom-Properties `--rz-tail` (Farbe) und `--rz-tailx`/`--rz-taily` (Position) — die vier `.rz-sign--tail-*::after`-Dreiecke und der Pin lesen `left: var(--rz-tailx, 50%)` bzw. `border-*-color: var(--rz-tail, var(--rz-box, …))`, also **eine** Zuweisung statt vier Sonderfälle. **`sign_draw.js`:** `tailPos` bestimmt `cxT`/Pin-`cx` (Inset 16 px bzw. `half + 9*dpr`), der Tail wird jetzt auch bei transparenter Box gezeichnet, wenn eine eigene Zeiger-Farbe gesetzt ist. **`core/animator.py`:** `signs_for_render` reicht `accent` + validiertes `tailPos` durch. **Editor (`modules/animator/ui/module.js`):** `#se-ac` (Farb-Picker) + `#se-ac-auto` (Auto-Knopf, `dataset.auto`) + `#se-tp` (Select); Sichtbarkeit über `_animTailStyles(style)` beim `#se-style`-`change`. **Regressionstest:** `scripts/selftest_signs.py`.
- **v0.9.408 — Sprechblasen-Pfeilrichtung (`calloutDir`: bottom|top|left|right, Default bottom):** eigenes Feld (NICHT das signpost-`direction`, sonst kippten Bestands-Callouts nach „right"). Betrifft NUR `style==="callout"` (Tail-Deko). **`sign_draw.js`** (Canvas → GPU-Vorschau + Render): `tailUp/Left/Right`-Extents erweitern W/H bzw. verschieben `bx/by`, die Tail-Spitze wird an der jeweiligen Box-Kante gezeichnet, und `rzDrawSign` gibt `anchor` (= calloutDir für callout, sonst „bottom") zurück. **`sign_dom.js`** (DOM-Edit-Vorschau): 4 `.rz-sign--tail-{dir}::after`-Dreiecke, `style()` setzt Modifier-Klasse + `padding{Top/Bottom/Left/Right}` + `transformOrigin` auf die Spitzen-Seite; Helfer `__rzSignDomAnchor(o)`. **Anker mitführen:** DOM-Marker `anchor` = `_signMarkerAnchor(sn)` (in `module.js`); da mapbox-`Marker`-Anker nicht in-place änderbar ist, erzwingt `_animSignsUpdateInPlace` bei Anker-Wechsel (`mk.anchor !== …`) einen Full-Rebuild. GPU-Symbol-Layer + Backend-`anim-signs-lyr`: Feature-Property `iconAnchor` + `"icon-anchor":["coalesce",["get","iconAnchor"],"bottom"]` (data-driven — mapbox-gl v3.12 / maplibre 5.4 unterstützen das). Editor: `#se-cdir`-Select (4 Optionen, nur bei callout sichtbar, Show/Hide beim `#se-style`-`change`, in `apply()` gelesen). Backend `signs_for_render` reicht `calloutDir` (validiert) durch. Headless-Geometrie-Test (node-Canvas-Stub) bestätigt Anker + Bildmaße für alle 4 Richtungen.
- **v0.9.269 — `bg:"none"` (transparente Box, Nutzer):** Hintergrund-Picker im Editor hat neben „Auto" eine **„Keine"**-Option (`#se-bg-none`-Button, `data-none`-Flag am `#se-bg`; Save dreistufig `none`/`auto`/Farbe). `bg==="none"` → `boxTransparent` in BEIDEN Zeichenpfaden: in `sign_draw.js` werden Box-**Füllung** und Box-**Schatten** übersprungen (`if(!boxTransparent) ctx.fill()`, `setShadow(!boxTransparent)`), Rahmen/Deko/Bild bleiben; in `sign_dom.js` `background:transparent` + kein `boxShadow`. Zweck: Bild-Schild ohne farbigen Rand → kein „doppelter Rahmen" (Akzent-Band + Rahmen). Render nutzt dieselbe `sign_draw.js` → WYSIWYG automatisch. `bg` läuft bereits via `signs_for_render` (`_sg(s,"bg","auto")`) durch. CSS `.se-auto-btn.on` markiert den aktiven Button.
- **v0.9.270/271 — EINE Farbe statt Akzent+Hintergrund (Nutzer „blick den Unterschied nicht"):** Akzentfarbe (`color`/`#se-color`) **und** der Hintergrund-`Auto`-Knopf (`#se-bg-auto`) sind **aus dem Editor entfernt**. Es bleibt EIN Box-/Flächen-Farbpicker `#se-bg` + `#se-bg-none` („Keine"). Der Picker wird mit der **wirksamen** Farbe initialisiert: `bgResolved = (bg gesetzt) ? bg : (style∈{banner,signpost,plain} ? color : "#15171c")` — legacy `bg:"auto"` wird also nur noch zur Anzeige aufgelöst und beim ersten Speichern zu einer konkreten Farbe gebacken (Save: `bg = none ? "none" : se-bg.value`, **kein `color`/`auto` mehr**). `color` bleibt im Datenmodell nur als Fallback-Default fürs Auflösen. **Pin-Tropfen folgt `boxFill`** (nicht mehr `accent`): `sign_draw.js` (`ctx.fillStyle = boxTransparent ? "#15171c" : boxFill`), `sign_dom.js` (Pin-SVG `fill="var(--rz-box)"`). Rendering unverändert kompatibel (boxFill-Resolver mit Style-Default-Fallback war schon da). **Textfarbe** behält ihren `Auto`-Knopf (= automatischer Kontrast, anderer Zweck).
- **v0.9.259 — `timeAnchor` manuell setzbar** (löst Hin-und-zurück-Mehrdeutigkeit): Editor-Block „Auslöse-Zeitpunkt" → `#se-ta-set` setzt `sign.timeAnchor = _animPhotosMarkerAnchor(scrubber)`, `#se-ta-auto` löscht ihn. `timeAnchor` hat **schon immer** Vorrang vor der Positions-Anker-Berechnung — Vorschau (`_animSignsAttach*`/`UpdateInPlace`: `typeof sn.timeAnchor==="number" ? … : _animSignAnchorForLngLat`) UND Render (`core/animator.py`: nach `compute_track_anchors` überschreibt `_s["track_anchor"]=float(timeAnchor)`). Foto-Schilder setzen `timeAnchor` automatisch aus der Aufnahme-Zeit; manuelles Verschieben löscht ihn (`delete _moved.timeAnchor`).

**Alpha-Channel-Pipeline (v0.4):**

Bei `cfg.transparent_background=True` läuft eine **separate Render-Variante**:

- HTML enthält **keine Mapbox-Map** mehr. Stattdessen ein top-level
  `<svg>`-Element mit aspect-locked Projektion der Track-Bbox (kein
  Mercator-Korrekturfaktor — bei Track-typischen Bboxes <1% Fehler).
- Identische JS-API (`window.isReady`, `window.advanceFrame`,
  `window.waitForRender`) → `render()` muss keinen Sonderpfad nehmen.
- Playwright-Screenshot: `omit_background=True` → PNG mit transparentem
  Hintergrund.
- ffmpeg statt H.264/H.265 in MP4 jetzt:
  ```
  -c:v prores_ks -profile:v 4 -pix_fmt yuva444p10le -vendor ap10
  ```
  (ProRes 4444 mit 10-bit Farbe + Alpha, Apple-Vendor-ID damit auch
  strengere NLEs nicht meckern; Output ist `.mov` statt `.mp4`).
- Mapbox-Terrain-Wait (3s) wird übersprungen.
- `mapbox_token` muss leer sein dürfen — kein Token-Check im Alpha-Modus.

**Punkte-Dichte (v0.4):**

`AnimatorConfig.point_density` ∈ `"low"|"medium"|"high"|"max"` → wird im
`render()` zu Downsample-Target gemapped:
```python
density_map = {"low": 100, "medium": 250, "high": 500, "max": 10_000_000}
```
Default `"medium"` (250) statt früher 500 — spürbar schneller, Track
sieht für normale Touren identisch aus.

**Render-Phasen** (gezeigt in `on_progress` 0.0–1.0):
1. `0.00` GPX laden
2. `0.02` Karte initialisieren
3. `0.05` Karte bereit
4. `0.05–0.92` Frame-für-Frame-Rendering
5. `0.92–1.00` ffmpeg `+faststart`-Finalize *(siehe Gotcha unten)*

**Gotcha — ffmpeg `+faststart`:**
Nach allen Frames lädt ffmpeg die `moov`-Atom-Tabelle vom Datei-Ende an den Anfang ("faststart"). Bei großen Files **bleibt die Dateigröße konstant**, während die Datei in-place neu geschrieben wird. Das sieht wie ein Hänger aus, ist keiner. Erst nach **mehreren Minuten ohne `mtime`-Update + 0% CPU bei ffmpeg** darf man killen. Siehe auch `~/.claude/projects/-Users-docarzt-Claude-Masterblaster-GPX/memory/howto_gpx_render_not_hung.md`.

**Frame-Generierung:**
- Playwright (chromium-headless-shell) lädt HTML mit Mapbox GL JS
- 60 × 0.5 s Warten auf `window.isReady()` (Map + Style geladen)
- 3 s zusätzliches Sleep für Terrain-Tile-Loading
- Pro Frame: `window.advanceFrame(idx, bearing, lon, lat, zoom, pitch)` → `waitForRender()` → `page.screenshot(type="png")` → `ff.stdin.write(...)`
- Standard-Encode-Settings: `libx264 -preset medium -crf 20 -pix_fmt yuv420p -movflags +faststart`

**Drei-Phasen-Render-Loop (seit v0.9.59):**
Total-Frames = `(intro_s + duration_s + hold_s) * fps`. Pro Frame wird die Phase
ermittelt:

| Phase | Frame-Range | Marker auf Track | `timeline_progress` für KFs |
|---|---|---|---|
| **INTRO** | `0..intro_frames` | `_start_idx` (steht still) | linear `0 → _trim_start` |
| **ANIM** | `intro_frames..intro+anim_frames` | walkt `_start_idx → _end_idx` | linear `_trim_start → _trim_end` |
| **HOLD** | `intro+anim_frames..total_frames` | `_end_idx` (steht still) | linear `_trim_end → 1.0` |

KFs sind über die GESAMT-Track-Achse (0..1) verankert. Während der Intro-Phase
laufen also KFs im `[0, _trim_start]`-Range durch (= Anlauf-Setup), während ANIM
die KFs im Render-Bereich, während HOLD die KFs `[_trim_end, 1.0]`.

`render_start_anchor` + `render_end_anchor` (Track-Position, 0..1 vom realen
GPX-Track) cutten den Marker-Walk-Bereich. `intro_s` + `hold_s` sind die
ZEIT-Bestandteile. UI-Visualisierung: Trim-Handles werden visuell auf die
Anim-Region `[ti, tf]` der Timeline skaliert (`ti = intro/total`, `tf = (intro+dur)/total`).
Intro-Region rendert links (hellblau), Hold-Region rechts (orange).

**Multi-Track-Render — isolierter Pfad `_render_multi(...)` (seit v0.9.156):**

Mehrere Touren in einem Video laufen über eine **komplett getrennte
Coroutine** `_render_multi(cfg, emit, push_preview, check_cancel)`. Der
bewährte Single-Track-`render()` bleibt dadurch **byte-identisch** — keine
Risiko-Regression für den 99%-Fall.

- **Aktivierung:** `render()` dispatcht ganz am Anfang:
  ```python
  if getattr(cfg, "tracks", None) and len(cfg.tracks) >= 2:
      return await _render_multi(cfg, emit, push_preview, check_cancel)
  ```
  Bei <2 Touren passiert nichts — Single-Track-Pfad wie immer.
- **Datenmodell:** `AnimatorConfig.tracks: list` (Default `[]`) +
  `fly_duration_s: float = 3.0`. Jedes Listen-Element:
  `{gpx_path, line_color, name}`. `_render_multi` parst jede Tour via
  `core_parse_gpx`, downsampled mit `cfg.point_count`, überspringt Touren
  mit <2 Punkten.
- **HTML-Template:** `_make_html(..., tours=[{coords, color}])` emittiert bei
  ≥2 Touren N separate **`mtrack{i}`**-Sources + shadow/glow/line/highlight-
  Layer (statische Farb-Literale pro Tour). Die normale `track`-Source bleibt
  leer/unsichtbar. Neue JS-Helper im Template:
  - `window.advanceFrameMulti(tourIdx, localIdx, brg, lon, lat, zm, pt, showDot)`
    — zeichnet Touren `< tourIdx` voll, `== tourIdx` gesliced bis `localIdx`,
    `> tourIdx` leer; setzt Dot; `updateOverlays(TOUR_OFFSETS[tourIdx]+localIdx)`.
  - `window.fitTourView(coordsJson)` — `map.cameraForBounds(...)` →
    `{center, zoom}` für den Per-Tour-Blick.
- **Frame-Budget:** `intro_frames + Σ walk_frames_i + (N−1)·fly_frames +
  hold_frames`. `walk_frames_i` proportional zur Punktzahl der Tour.
  Segment-Maschine: `("intro",0,n)` / `("walk",i,n)` / `("fly",i,n)` /
  `("hold",last,n)`.
- **Kinoflug:** zwischen Tour `i` und `i+1` interpoliert
  `_van_wijk_interp(c1, c2, z1, z2, t)` (in `core/timeline.py`, rho=1.42) eine
  gekoppelte Center+Zoom-Kurve (rauszoomen → schwenken → reinzoomen);
  `t` über `_smoothstep(f/(seg_n-1))` geglättet. Während des Flugs ist der Dot
  aus (`showDot=false`).
- **Durchgehende Overlays:** kombinierte `cum_dist`/`cum_time`-Arrays über
  alle Touren (Distanz/Zeit wachsen tour-übergreifend weiter). `TOUR_OFFSETS`
  = kumulative Index-Basen in das kombinierte Punkte-Array. `total_stats`
  summiert Distanz/Dauer/Anstieg/Abstieg.
- **Phase-1-Einschränkung:** Foto-Pins im Multi-Modus deaktiviert
  (`cfg.photos=[]` rund um den `_make_html`-Call, im `finally` restauriert).
- **UI-Seite:** modul-lokaler State `_extraTours` in
  `modules/animator/ui/module.js` (KEIN Eingriff in die globale `gpx-bar.js`).
  Die global geladene GPX ist implizit „Tour 1". Live-Kartenvorschau zeichnet
  pro Extra-Tour eine farbige Linie (`_animDrawExtraToursPreview`), Refit über
  alle Touren (`_animFitAllTours`). Render-Params liefern `tracks` +
  `fly_duration_s` nur wenn `_extraTours.length > 0`.
- **Tour-Map:** Multi-Track ist dort noch nicht umgesetzt (Phase 2, dann per
  geteiltem Helper gemäß Spiegelungs-Regel).

**WYSIWYG-Zoom-Korrektur (v0.9.157) — Render-Zoom == Preview-Zoom:**

Mapbox-Zoom ist **relativ zur Viewport-Pixelbreite**: bei Zoom z zeigt eine
800-px-Preview einen anderen Geo-Ausschnitt als ein 1920–7680-px-Render bei
demselben z. `correctedZoom(map,W,H)` (in `ui/js/util.js`) korrigiert das für
einen einzelnen Zoom mit `+ log2(renderW/previewW)`.

- **Bug bis v0.9.156:** Der Render reproduzierte den **rohen** Preview-Zoom
  (`value_absolute`) ohne diese Korrektur — in BEIDEN Modi. Im KF-Modus wurde
  `correctedZoom` nie angewandt; im Classic-Modus hob die implizite Default-KF
  (`value_absolute = Slider-Zoom`) den `override_zoom`-Korrekturwert wieder auf
  (`frame_zoom = fit_base + (value_absolute − fit_base) = value_absolute`).
- **Fix:** Das Frontend sendet pro Render **einen** Delta-Wert
  `zoom_correction = correctedZoom(map,W,H) − map.getZoom() = log2(min(W/pw,
  H/ph))` (zoom-unabhängig, gilt für alle KFs). Der Render bildet
  `abs_shift = zoom_correction − log2(dsf)` (CSS-Viewport = `size/dsf`) und
  reicht ihn als `zoom_abs_shift` an `interpolate_properties(...)` durch.
  `_zoom_effective_offset` liefert dann `(value_absolute + abs_shift) −
  fit_zoom_base`, sodass `frame_zoom = fit_zoom_base + offset = value_absolute
  + abs_shift`. **`fit_zoom_base` kürzt sich raus → padding-unabhängig**,
  numerisch identisch zum bewährten Classic-`override_zoom`-Pfad. `abs_shift=0`
  (kein Wert / alte Projekte) = unverändertes v0.9.73-Verhalten.
- **Classic = 2 hidden KFs (v0.9.157):** Der alte `override_center`/
  `override_zoom`-Sonderpfad ist abgeschafft. `getEffectiveEvents()` liefert
  weiterhin 2 implizite KFs (`buildDefaultEvents`); beim Render snapshotted das
  Frontend die aktuelle Preview-Kamera (center bei Nicht-Track-Folgen, pitch,
  zoom `value_absolute = map.getZoom()`) in diese KFs. `override_*` wird `null`
  gesendet → Backend-Map-Init = bounds-fit, jeder Frame setzt Center/Zoom eh
  explizit aus den KFs. Ein einziger Render-Pfad für beide Modi.
- **Preview** bleibt unverändert (`_zoomEffectiveOffset` = `value_absolute −
  previewFitBase` → zeigt `value_absolute` im Preview-Viewport). Render zeigt
  `value_absolute + correction` im Render-Viewport = **dieselbe Geo-Framing**.
- **Tour-Map** hat keinen Per-Frame-KF-Pfad (statische PNG) und nutzt
  `correctedZoom` direkt für seinen einen Zoom — daher hier keine Spiegelung
  nötig.

**Linie und Laufpunkt unter Last (31.10.2026):** Die wachsende Vorschau-Linie (`preview-track`) geht je Bild per
`rzSetDataLatest` an MapLibres Worker; jede Fassung baut alle Linienkacheln neu (gemessen ~400 Kacheln/s bei 60 fps). Das
kostet den Hauptthread kaum etwas (5–6 ms Zeichenzeit je Bild mit und ohne) und im Video nichts Messbares (je Bild ~50 ms
Warten + ~50 ms Greifen, mit und ohne Linien-Aktualisierung gleich) — aber unter Last kommt die Linie zu spät.
- **Brücke** (`anim-linie-bruecke`, `ui/js/rz-line3d.js`): zeichnet das Stück vom gemessenen Linienende (`_linieBis`) bis
  zur Punkt-Stelle im selben Bild, Linienfarbe/-breite (× `_lwzFaktor`), 1,5 px über Grund. Der Punkt (`anim-dot-gl`)
  bleibt an seiner Stelle. Nur ohne rz-line3d/MapLibre (Mapbox) wird der Punkt wie bisher auf `_linieBis` geklemmt.
  Nie im Render (`__rzRenderMode`). Prüfstand `window.__rzBruecke()`.
- **Linienende messen** (`_linieEndeMessen`, je Vorschaubild und bei `sourcedata`): `rzGesendetMerken` (util.js) merkt
  jede gesendete Spitze mit `__rzBis` (Reihe `__rzSpitzen`, neue Reihe beim Zurückspringen). Ein Feature-Ende = Spitze
  einer Fassung → deren Stelle; sonst Kachelrand → Lot auf die Strecke zwischen Reihenbeginn und Soll, bei mehreren
  Treffern der nächste am letzten Ende (Hin-und-zurück-Wege). Toleranz 1,5 Kachelpixel der Feature-Zoomstufe.
- **Warten auf fertige Kacheln:** Quellen mit `__rzGanzWarten` (nur `preview-track`) bekommen die nächste Fassung erst,
  wenn die vorige gezeichnet ist (`isSourceLoaded`, höchstens 250 ms). Im Render/Schrittmodus wie bisher.
- Tests: `test_linie_bruecke` (Worker künstlich 400 ms verzögert), `test_vorschau_takt`, `test_laufpfeil_folgt`.
- **Pixeldichte beim Abspielen** (`_pixelStufe` in `runTimelinePreview`, Zustand `_pixelGemerkt`/`_pixelVorher`): wo
  `_taktUeberspringen` auf festen Abstand schalten würde, wird zuerst `map.setPixelRatio` eine Stufe gesenkt (3→2→1,5→1).
  Bringt die Stufe beim nächsten Befund keine ≥ 10 % (80-%-Wert), zurück auf scharf, `nutzlos` gemerkt, dann Takt.
  `_plBilanz` (Stopp/Ende) stellt immer zurück (`_pixelZurueck`, MapLibres `_overridePixelRatio` von vorher). Nie im
  Render/Schrittmodus. Eigene Ebenen lesen `map.getPixelRatio()` (rz-punkt3d, rz-line3d, rz-mapadjust). Test
  `test_vorschau_pixeldichte` (künstliche Uhr, Zeichenzeit ∝ Pixelzahl bzw. fest).

**Zoom-Bezugsbreite (30.10.2026, 0.9.848):** Gespeicherte Zoomwerte — `static_zoom`, `manual_cam.zoom`,
Keyframe-`value_absolute` — sind keine Karten-Zooms mehr, sondern gelten für die Kartenbreite `animator.zoom_ref_w`
(CSS-px, je Projekt; in `core/vorlagen.py` trackgebunden). `_rzZoomShift()` (module.js) liefert
`log2(Kartenbreite / zoom_ref_w)`; im Render-Modus ist die Kartenbreite `__rzRenderMode.w` (= Szenen-Viewport), damit
ist der Mindestbreiten-Zuschlag der Szene (`zoomShift`) schon enthalten. Ohne `zoom_ref_w` gilt wie bisher nur
`__rzRenderMode.zoomShift`.
- **Lesen:** alle Wege addieren `_rzZoomShift()` (`_zoomEffectiveOffset`, `_runStaticBase`, Regler → `easeTo`).
- **Schreiben:** `snapshotKeyframe`, Einzel-Eigenschaft-Keyframe, `_manualCamMerken`, Classic-Snapshot beim Export
  und `buildDefaultEvents` (Fit-Zoom) ziehen ihn ab; der Regler „Höhe über Gelände“ zeigt den gespeicherten Wert.
- **Klassischer Render:** `zoom_correction` enthält `+ _rzZoomShift()`.
- **Erster Gebrauch:** `_zoomBezugBreite()` merkt sich die aktuelle Kartenbreite (≥ 60 px, nicht in der Szene) nur im
  Speicher (`_zoomBezugSitzung`, je Projekt-ID) — Öffnen verändert kein Projekt (`test_gruppen_projekt`,
  `test_vorlagen_schwebend`). Ins Projekt geschrieben wird sie von `_zoomBezugFesthalten()`: beim Schreiben eines
  Zoomwerts (`_rzZoomShiftSchreiben()` an Handkamera, Keyframes, klassischem Export; Zoom-Regler) und vor dem Render.
- **Fenstergröße:** `updateAnimatorViewport` zieht den Karten-Zoom um `log2(neu/alt)` mit; nach dem automatischen
  Einpassen (`_debouncedRefit`, `_animFitAllTours`) zeigt `_festeKameraZeigen()` bei fester Kamera (static_zoom oder
  Handkamera, ohne Keyframes/Folgen/Reise) wieder das Bild an der Abspielposition. `_animFitAllTours` setzt dann nur die
  Basis (cameraForBounds) und fliegt nicht. Prüfstand: `window.__rzFitAlleTouren`, Test `test_zoom_fensterbreite.py`.
- Vorher fiel `buildDefaultEvents` doppelt um den Zuschlag ab (`static_zoom + shift` in `value_absolute`, dann noch
  einmal in `_zoomEffectiveOffset`) — unsichtbar, solange der Zuschlag 0 war.

**Track-Linien-Dicke = Preview (v0.9.158):** `line-width` ist CSS-px; der
Render-CSS-Viewport (`W/dsf`) ist breiter als die schmale Preview → gleiche
px-Linie wirkt relativ dünner (v.a. 4K). Frontend skaliert den `line_width`-
Render-Param mit `lineScale = 2^zoom_correction / dsf` (= Viewport-Ratio in
CSS-px, linearer Zwilling der log-Zoom-Korrektur). Glow/Schatten sind
`cfg.line_width * k` → skalieren proportional mit. Slider/Preview behalten den
Roh-Wert (nur der Render-Param wird skaliert). Dot-Radien noch fix.

**Codec / Pixelformat (v0.9.158):** h264/h265 rendern als **`yuv420p`** (High-
Profil), NICHT 4:4:4 — Apples AVFoundation/WKWebView kann H.264 High-4:4:4-
Predictive / H.265 main444 **nicht decodieren**, sonst bleibt das `<video
id="anim-video">` im Result-View (und QuickTime) schwarz. `hvc1`-Tag für H.265.
4:4:4-Farbtreue gibt's über den **ProRes**-Codec (Editing-Master, `yuv444p10le`
/ `yuva444p10le` für Alpha). Regel: h264/h265 = Deliverable/Preview (420),
ProRes = Master (444).

#### Render-Frame-Erfassung: JPEG statt PNG (v0.9.245) — ~10× schneller

Messung (`scripts/render_timing.py` + env `RZ_RENDER_TIMING=1`, das in der Frame-Schleife pro Phase `time.perf_counter()` summiert und am Ende einen Report loggt) ergab: **`page.screenshot(type="png")` war 96 % der Render-Zeit** (2349 ms/Frame @4K, M1 Max). GPU ist echtes Metal (kein SwiftShader), Tile-Warten 0,1 %, `waitForRender` 3,5 %. ⇒ Der OSM-/Tile-Cache-Gedanke bringt für Render-Speed nichts; der Flaschenhals ist das Abgreifen+Übertragen des Bildes über CDP.

**Fix:** Helper `_grab_frame(page, cfg)` greift den Frame je nach `cfg.frame_format`:
- `transparent_background` (Alpha) → **immer PNG** (JPEG kann kein Alpha).
- sonst `frame_format=="jpeg"` → `screenshot(type="jpeg", quality=cfg.jpeg_quality)` (q92 ≈ 16× schneller, ~147 ms/Frame).
- sonst PNG.

ffmpeg's `image2pipe`-Demuxer erkennt JPEG vs PNG automatisch. **Wichtig:** JPEG ist Full-Range → der h264/h265-Builder bekommt bei JPEG ein `-vf scale=in_range=full:out_range=tv`, damit der Output exakt `yuv420p`/`color_range tv` ist wie bei den bisherigen PNG-Renders (sonst `yuvj420p` = leichte Farbverschiebung). Gilt im **Single- und Multi-Track-Pfad** (beide `_grab_frame` + beide ffmpeg-Builder; `-preset` jetzt `cfg.encoder_preset`).

Neue `AnimatorConfig`-Felder: `frame_format` ("jpeg"|"png"), `jpeg_quality` (1–100), `encoder_preset`.

#### Supersampling (SSAA) gegen 4K-Flimmern (v0.9.286)

**Problem:** Marc meldete „leichtes Flimmern" in 4K-Videos („wie falsche Belichtungszeit bei Kunstlicht"). Isolations-Test (3× Screenshot eines exakt statischen Satelliten-Views) ergab **0,000 % Diff, bit-identisch** → der Render ist deterministisch, **kein** Render-Bug. Ursache = **Bewegungs-Aliasing**: feines Satelliten-Detail „kriecht" beim Kamera-Schwenk übers Pixelraster (klassisches Texture-Shimmer), bei 4K besonders sichtbar, weil dort das volle Detail 1:1 gezeigt wird.

**Zwei Gegenmaßnahmen:**
1. **`raster-fade-duration: 0`** (im `style.load`-Handler über alle Raster-Layer): schaltet den ~300 ms-Cross-Fade neu geladener Satelliten-Kacheln ab. Der Konstruktor-Param `fadeDuration:0` steuert nur Label-Fade, **nicht** Raster-Fade — daher der explizite Per-Layer-Loop. Beim Frame-für-Frame-Render traf sonst jeder Frame die Überblendung in anderem Mischzustand.
2. **Karten-Tiefpass (v0.9.286b, der eigentliche Flimmer-Killer):** ein dezenter
   `filter: blur(~1.3 Output-px)` liegt im ersten HTML-Template **nur** auf `#map canvas`
   (= WebGL-Satellit + Track-Linie), NICHT auf den Overlay-DOM-Geschwistern oder den
   `.mapboxgl-marker`-Foto-Pins. Marcs Befund war „zu scharf" — genau die hochfrequente
   Satelliten-Textur, die beim Schwenk „kriecht". Der Blur ist der optische Tiefpass
   (Anti-Moiré). Wert: in CSS-px = Ziel-Output-px / `_render_dsf` (CSS-blur wird im Capture
   `×dsf×ss`, nach `/ss`-Downscale `×dsf` → Output). Nur bei 4K (`_render_ss>1`). Text/Zahlen
   bleiben gestochen scharf, weil sie eigene DOM-Schicht sind. Der alpha-Modus (`_make_html_alpha`,
   transparent, „Ohne Karte") bekommt **keinen** Blur — kein Satellit.
   **Einstellbar** über `AnimatorConfig.map_smoothing` (Output-px, Default 1.3, 0 = aus) →
   UI-Regler „Karte glätten" (`anim-map-smoothing`) in den Video-Einstellungen, persistiert
   als Modul-Setting `map_smoothing`, im Render-Params-Objekt + `app.py`-Bridge (beide Pfade)
   durchgeschleift. Reiner Render-Param (keine Live-Preview — greift nur im 4K-Export).
3. **SSAA via `_render_ss(width, height)`** (gibt `1.25` ab längster Kante ≥ 3840 px, sonst `1.0`; früher `1.5` — runter, weil der Karten-Tiefpass die Hauptarbeit macht): Der Browser läuft mit `device_scale_factor = _render_dsf × _render_ss`, der CSS-Viewport (`W/_dsf × H/_dsf`) bleibt **unverändert**. Dadurch ist der Screenshot `SS×` größer als die Zielauflösung (4K → Capture 4800×2700). `_grab_frame` / `_downscale_frame` skalieren ihn per **`Image.BOX`** (Area-Averaging = korrekter SSAA-Resolve **und** schneller als Lanczos; Lanczos überschwingt/schärft sogar → kontraproduktiv gegen Shimmer) auf `cfg.width × cfg.height` runter. Sorgt für saubere Kanten an Track-Linie & Co.

**WYSIWYG bleibt exakt:** Eine `3.5`-CSS-px-Linie wird `3.5 × _dsf × SS` Device-px im Capture, nach `1/SS`-Downscale wieder `3.5 × _dsf` Output-px — identisch zum Nicht-SSAA-Pfad, weil der CSS-Viewport (der die Linienbreite bestimmt) gleich bleibt. Der Downscale kompensiert sich mathematisch raus.

**Frame-Format unter SSAA — WICHTIG (Perf-Falle, v0.9.286b):** `_grab_frame` greift den Screenshot im **normalen schnellen Format** (JPEG bleibt JPEG) und skaliert erst danach runter. Ein früher Versuch, unter SSAA verlustfrei als PNG zu greifen, machte 4K **~16× langsamer** (`page.screenshot(type="png")` ist lt. Messung ~16× teurer als JPEG) — die doppelte JPEG-Kompression (q92 → Downscale → q92) ist nach dem Verkleinern unsichtbar, der PNG-Grab dagegen tödlich. NIE auf PNG umschalten nur für SSAA.

**Spiegelung:** `core/tourmap.py` (`render_png`) nutzt dieselbe `_render_ss`-Logik — beim statischen 4K-Standbild gibt's kein Bewegungs-Aliasing, aber SSAA glättet das feine Detail trotzdem (schärferes Still). Dort wird der Screenshot bei `_ss>1` zu Bytes gegriffen, per PIL/Lanczos runterskaliert und geschrieben statt direkt `path=`. **Kein** Karten-Blur im Tour-Map — ein Standbild soll scharf sein.

**Perf-Hinweis:** SSAA bei 4K = **1,56× Render-Pixel** (SS=1.25) → Screenshot (eh 96 % der Render-Zeit) wächst entsprechend + `Image.BOX`-Downscale pro Frame (~80 ms @4K). Bewusst niedrig gehalten, weil der **Karten-Blur** die Haupt-Anti-Flimmer-Arbeit macht (GPU-günstig, kostet kaum Zeit) — so bleibt 4K erträglich. Verlauf: erst SS=1.5 (zu langsam: „brutaaaaal"), dann SS=1.25 + Blur.

#### Globale Render-Qualität (Settings statt Sidebar, v0.9.245)

`DEFAULT_SETTINGS["render"]` (top-level in `app.py`): `frame_format/jpeg_quality/codec/crf/encoder_preset`. Der Settings-Dialog **„Qualität & Export"** (`ui/js/app.js openSettingsModal`, gespeichert per `saveSettings({render:…})`) ist die einzige UI dafür. Die Render-Bridge liest sie server-seitig (`_load_settings().get("render")`) und setzt `cfg` — das **Codec-Dropdown ist aus der Animator-Sidebar entfernt**; Alpha (Stil „Ohne Karte") erzwingt weiter ProRes. (Der Höhen-Animator hat noch seinen eigenen Codec im `core/heightanim.py`-Pfad — offener Follow-up.)

### `core/timeline.py` (v0.7.0)

Event-System für den Animator. Aktuell unterstützt: Camera-Keyframes
(Pitch / Bearing / Zoom-Offset / optional `center`). Vorbereitet
für Photo-Inserts und Text-Overlays über das gemeinsame `kind`-Feld
im persistierten Schema — derselbe `timeline_events`-Array hält
später alle Event-Typen.

**Datenmodell:**
```python
@dataclass
class CameraKeyframe:
    anchor: float          # Seit v0.8.11: TIMELINE-Anteil (anim + hold),
                           # 0.0 = Render-Start, 1.0 = Render-Ende inkl. Hold
    pitch: float           # Grad, typ. 0 (top-down) bis 85 (max-tilt)
    bearing: float         # Grad, beliebig (mod 360, shortest-arc interpoliert)
    zoom_offset: float     # rel. zum auto-fit-zoom, typ. -3..+3
    center: list | None    # v0.8.7: optional [lon, lat] für freie Karten-Position
                           # None = Track-Folgen-Modus (Default)
    easing: str = "linear" # v0.7.0 nur linear; ease_in/out/in_out geplant für v0.9
```

Persistiert wird als dict mit `kind: "camera"` + den Feldern. Beim
Laden filtert `keyframes_from_events()` per `kind`-Feld, ignoriert
Photo/Text-Events (die kommen später).

**Hauptfunktion:**
```python
interpolate_camera(
    events: Iterable[dict] | None,
    progress: float,              # 0.0–1.0 (Timeline-Position)
    default_pitch: float,
    default_rotation: float,
    default_bearing_start: float = -10.0,
) -> tuple[float, float, float, list | None]
# (pitch, bearing, zoom_offset, center_or_None)
```

Verhalten:
- **Leere Events** → Legacy-Sweep (statischer Pitch + linearer
  Bearing von `default_bearing_start` nach `+ default_rotation`).
- **1 Keyframe** → konstant.
- **Vor/nach Endpunkten** → erster/letzter Keyframe-Wert konstant
  (kein Extrapolieren).
- **Zwischen 2 Keyframes** → stückweise Lerp, Bearing via shortest-arc
  (vermeidet 350°-Drehung wenn -10° gemeint war), `center` ebenfalls
  lerp wenn beide Endpunkte ein `center` haben.

**Im Render-Loop** (`core/animator.py`, seit v0.8.11):
```python
# Track-idx läuft nur in der Anim-Phase, klemmt am Ende.
if frame < anim_frames:
    idx = min(int(frame * coords_per_frame), len(points) - 1)
else:
    idx = len(points) - 1
# Anchor = TIMELINE-progress (über anim + hold), NICHT track_progress —
# damit Keyframes auch in der Hold-Phase Kamera-Bewegung steuern können.
timeline_progress = frame / max(1, total_frames - 1)
pitch_f, bearing, zoom_off, kf_center = _timeline.interpolate_camera(
    cfg.timeline_events, timeline_progress,
    default_pitch=cfg.pitch,
    default_rotation=cfg.rotation,
)
frame_zoom = zoom + zoom_off
# kf_center hat Vorrang über Track-Punkt (v0.8.7: freie Karten-Position).
frame_lon = kf_center[0] if kf_center else center[0]
frame_lat = kf_center[1] if kf_center else center[1]
await page.evaluate(
    f"window.advanceFrame({idx}, {bearing}, {frame_lon}, {frame_lat}, {frame_zoom}, {pitch_f})"
)
```

**Anchor-Semantik (⚠️ Breaking Change v0.8.10 → v0.8.11):**
- **Bis v0.8.10:** Anchor = Track-Anteil (`idx / len(points)`). In der
  Hold-Phase blieb der Anchor auf 1.0 geklemmt → Kamera fror auf dem
  letzten Keyframe ein.
- **Ab v0.8.11:** Anchor = Timeline-Anteil
  (`frame / total_frames`, mit `total_frames = anim_frames + hold_frames`).
  Damit kann der User in der Hold-Phase Keyframes setzen — Track-Endpunkt
  steht still, aber die Kamera interpoliert weiter (z.B. „am Ende auf
  die ganze Route rauszoomen").
- **Migration:** Bestehende Projekte werden bei UI-Load einmalig via
  `migrateTimelineAnchorsIfNeeded()` umskaliert: `new_anchor =
  old_anchor * dur / (dur + hold)`. Flag `timeline_anchor_v: 2` im
  Animator-Settings-Block markiert migrierte Projekte (idempotent).
  Bei Projekten mit `hold_s=0` ist `track_fraction=1.0` → keine
  Skalierung nötig, Anker bleiben identisch.

**Frontend-Spiegelung:** `ui/js/timeline.js` enthält eine JS-Version
von `interpolate_camera()` (`interpolateCameraJs()` im
`modules/animator/ui/module.js`). Synchron zur Python-Implementation
halten! Beide implementieren shortest-arc, `center`-Interpolation und
die gleiche Easing-Tabelle. Hilfsfunktion `trackIdxFromTimelineAnchor()`
mappt Timeline-Anker (für `scrubPreview`, `runTimelinePreview`,
`rebuildCameraKeyframePins`) auf den entsprechenden Track-Index.

### Welt-Drehung — abgewickelter Längengrad (Insta360-Modell, v0.9.136)

**⚠️ Breaking gegenüber v0.9.107–v0.9.135.** Die Welt-Drehung war bis
v0.9.135 eine **eigene Keyframe-Spur** (`kind: "rotation"`) mit eigenem
Slider — zusammen mit der `position`- und `center`-Spur drei sich
überlappende Steuerungen, die sich gegenseitig „verheddern" konnten
(Marc: „kommen 270° oder 400° durcheinander?"). Ab v0.9.136 ist die
Drehung **im abgewickelten Längengrad** der `center`-Position kodiert —
ein einziger Freiheitsgrad, wie bei der Insta360.

**Datenmodell:**
- `center.value = [lng, lat]`, wobei `lng` **abgewickelt** ist: Werte
  über ±180° kodieren volle Erd-Umdrehungen. `lng=370` = eine Umdrehung
  + Landung auf Längengrad 10. Mapbox normalisiert beim Rendern selbst.
- Die `rotation`-Spur ist **ersatzlos entfernt** aus `KF_LANES`
  (`["pitch","bearing","zoom","center","position"]`), `LANES` +
  `KF_KINDS` in `ui/js/timeline.js`, allen Handlern, und der
  Interpolation (`interpolate_properties` returnt jetzt ein **6-Tupel**
  mit `rotation=None`; `core/animator.py` nutzt `frame_lon =
  kf_center[0]` direkt ohne Rotations-Aufschlag).
- **NO MIGRATION** (Marc-Regel, frühes Stadium): Alte Projekte mit der
  alten `rotation`-Spur **laden** ohne Crash (die `rotation`-Events
  werden beim Filtern ignoriert), müssen aber nicht funktionieren. Kein
  Backwards-Compat-Code.

**Drag-Akkumulation (UI, `modules/animator/ui/module.js`):** Damit der
Längengrad beim Karten-Ziehen über die ±180°-Datumsgrenze sauber
weiterzählt statt zurückzuspringen, akkumulieren wir echte Mapbox-Drags:
- State `_lngAccum` (abgewickelter Wert) + `_lngAccumPrev` (letzter
  gewrappter Wert). Helfer: `_wrapLng(l)` (→ [−180,180)),
  `_seedLngAccum(lng)`, `_trackLngAccumFromMap()`.
- Listener: `map.on("dragstart", …)` seedet, `map.on("drag",
  _trackLngAccumFromMap)` misst gewrappte Deltas, erkennt ±180°-Sprünge
  (±360-Korrektur) und summiert auf.
- **Programmatische Moves** (`jumpTo`/`easeTo`/`setCenter`) feuern **kein**
  `drag`-Event → verfälschen den Akku nicht. Nach jedem programmatischen
  Sprung wird **re-seeded** (`scrubPreview`, `step`, `_applyKfCenter`,
  Welt-Button), damit der nächste User-Drag korrekt weiterzählt.
- `snapshotKeyframe` übernimmt den akkumulierten Wert wenn der gewrappte
  Akku zum aktuellen Karten-`lng` passt (Toleranz 0.01°).

**Winding-Entkopplung von van-Wijk** (gespiegelt in JS
`_maybeFlyToInterp` und Python `_maybe_flyto_interp`): Der van-Wijk-
Smooth-Zoom/Pan-Algorithmus (rho=1.42) arbeitet in Web-Mercator-[0,1]-
Koordinaten und darf **nicht** die rohe Multi-Turn-Differenz als
geografische Distanz sehen — sonst projiziert `_mercX(370°)` weit
außerhalb [0,1] und die Kurve will absurd weit rauszoomen (= „Wildflug").
Daher:
```
lonAW    = _wrapLng(lonA)          # gewrappter Start
baseOff  = lonA - lonAW            # ganze Drehungen im Start
rawD     = lonB - lonA            # rohe Differenz (kann >360 sein)
shortest = _wrapLng(rawD)          # geografische Kurz-Distanz ∈[-180,180)
winding  = rawD - shortest         # volle Drehungen (Vielfaches 360)
# van-Wijk bekommt NUR die echte Geo-Distanz:
mcA = merc(lonAW);  mcB = merc(lonAW + shortest)
… van-Wijk interpoliert (mcA, mcB, zoomA, zoomB, t) → result …
lng = _mercXInv(result) + baseOff + winding * t   # Drehungen linear obendrauf
```
Damit dreht sich die Welt gleichmäßig **während** des Flugs und landet
bei t=1 exakt auf `lonB` (Insta360-Verhalten), während Zoom/Pan sauber
bleiben. Der nicht-flyto-Pfad (`_interpolate_center_property` /
`_interpCenter`) lerpt `lng` ohnehin linear → Winding ist dort
automatisch korrekt.

**Analytisch verifiziert** (`core/timeline.py` direkt aufgerufen):
`lng 10→370` (zoom_offset 0→6) landet monoton steigend exakt auf 370;
`lng 10→380` trennt 10° echten Geo-Pan sauber von +360° Winding.

**Scope:** Welt-Drehung ist **Animator-only** — die Tour-Map ist ein
statisches PNG (kein Bewegungsmodell). Die sonst geltende
Animator↔Tour-Map-Spiegelung greift hier also nicht; `core/tourmap.py`
und `modules/tourmap/` bleiben unangetastet.

### `core/sessions.py` (v0.8.0)

Track-gebundenes Session-System. Jeder GPX-Track bekommt einen Hash
(SHA1 über gerundete Koordinaten) und damit eine eigene Session unter
`<user-data>/sessions/<track_hash>/`.

> **v0.9.380 → v0.9.382 (ZURÜCKGENOMMEN):** Kurzzeitig floss der Datei-Basename
> mit in den Hash (`compute_track_hash(coords, name)`), damit Umbenennen ein
> neues Projekt ergibt. Das brach jedoch, weil `session_open_for_track` pro Load
> **mehrfach** aufgerufen wird — teils mit `gpx_path`, teils ohne (Geotagger-Drop)
> → **zwei Sessions für denselben Track**, Speicher-Ziel (Tour-Map) und Render-
> Quelle (aktives Projekt) drifteten auseinander → „Aus Geotagger" zeigte nichts.
> Seit v0.9.382 wieder **reiner Koordinaten-Hash** (stabil, ein Track = eine
> Session). Der `name`-Parameter von `compute_track_hash` bleibt optional
> vorhanden, wird aber nicht mehr befüllt. „Umbenennen = neues Projekt" später
> über einen expliziten Button, nicht über den Hash.

Eine Session enthält:
- `gpx.gpx` — Snapshot der Original-GPX (für späteres Wiedereinladen)
- `projects.json` — Liste von Projekt-Varianten, jedes mit eigenem
  `animator`-/`tourmap`-/`geotagger`-Settings-Block.

**API** (alle in `app.py` als Bridge-Methoden exposed):
- `session_open_for_track(coords, gpx_path)` → erstellt/findet Session
- `session_create_project(track_hash, name, copy_from=None)` → Projekt anlegen
- `session_set_active_project(track_hash, project_id)` → aktivieren
- `session_delete_project`, `session_rename_project`,
  `session_update_project_settings(track_hash, project_id, module, patch)`

Frontend: `ui/js/util.js` hat die Wrapper `sessionActivate`,
`projectCreate/Delete/Rename/SetActive`, `saveProjectSettings`,
`bindSetting` (liest aus aktivem Projekt mit Fallback auf
`settings.json`), `rebindAllSettings` (re-bindet alle Settings nach
Projekt-Wechsel). Topbar-UI in `ui/js/projects.js`.

**Wichtige Garantie:** Eine Session hat IMMER mindestens 1 Projekt
(„Standard"). Wenn das letzte Projekt gelöscht wird, wird automatisch
ein neues „Standard" angelegt — sonst gäb's Race-Conditions.

**Eigene Standardwerte für neue Tracks (v0.9.287, Marc-Wunsch):** Neue Sessions
werden via `_project_from_defaults(name, global_defaults)` geseedet; `global_defaults`
kommt aus `Api._session_get_global_defaults()`. Das ist jetzt **`DEFAULT_SETTINGS`
+ `settings.json["user_defaults"]`** (deep-merge pro Modul). Bridges:
- `save_user_defaults(track_hash, project_id)` — nimmt den Look des angegebenen
  aktiven Projekts (Source-of-Truth aus `sessions.json`; Fallback `_load_settings()`
  wenn kein GPX offen) und schreibt `settings.json["user_defaults"]`. Übernimmt **nur**
  Keys, die in `DEFAULT_SETTINGS[modul]` existieren, **minus** einer Blacklist
  track-spezifischer Keys, die zwar in DEFAULT_SETTINGS als Leerwerte stehen
  (`animator`: `timeline_events`, `render_start/end_anchor`, `timeline_anchor_v`,
  `last_save_dir`; `geotagger`: `last_photos_dir/paths`). So vergiftet „Speichern"
  keine neuen Tracks mit Keyframes/Trim/Foto-Pfaden des aktuellen Tracks.
- `reset_user_defaults()` — entfernt `user_defaults` → zurück auf Werk.
- `get_user_defaults_info()` — `{has_custom, modules}` für die Settings-UI.

Bestehende Sessions/Projekte werden NICHT angefasst — der Merge greift nur beim
**Neu-Anlegen** einer Session. UI: zwei Buttons im Settings-Modal (`openSettingsModal`,
`md-save-defaults`/`md-reset-defaults`), wirken sofort (unabhängig von Speichern/Abbrechen).

**Migration alter Projekte** (UI-Schicht):
- v0.8.11: `migrateTimelineAnchorsIfNeeded` (Track-Anker → Timeline-Anker)
- v0.8.12: `migrateTrackStyleToLineStyleIfNeeded` (`track_style="tube"` →
  `line_style="tube"`, da Röhre jetzt einer der Linien-Stile ist)

Beide laufen idempotent via Flag-Felder (`timeline_anchor_v: 2`) bzw.
durch Defensiv-Checks (`track_style === "tube" && line_style !== "tube"`).
Gerufen werden sie aus `applyGlobalGpx` (nach `sessionActivate` →
`rebindAllSettings`) und aus `window._animOnProjectChanged`
(Projekt-Wechsel via Topbar).
Bei Backend-Änderung an einer Stelle die andere mit-pflegen.

### `core/net.py` (v0.9.496) — ausgehende HTTPS-Verbindungen

Eine Quelle für den TLS-Kontext. Im PyInstaller-Bundle findet Pythons OpenSSL die
System-Zertifikate **nicht**; jeder Aufruf stirbt dann mit
`CERTIFICATE_VERIFY_FAILED`. Das ist dreimal von Nutzern gemeldet und dreimal
einzeln repariert worden (Reiseroute v0.9.261, Update-Prüfung v0.9.316, Adressen
v0.9.496) — beim dritten Mal fiel auf, dass zwei weitere Stellen betroffen waren,
die nur niemand gemeldet hatte.

⚠️ **Jeder neue `urlopen` im Kern nimmt `context=net.ssl_context()` mit.**
`tests/test_https_certificates.py` stellt den Fehler nach (leerer
Zertifikatsspeicher über `SSL_CERT_FILE`) und schlägt an, wenn ein Aufruf ohne
geprüften Kontext dazukommt. Zusätzlich setzt `app.py` beim Start
`net.install_default_ca()` — das erwischt auch fremden Code, der diese Datei
nicht kennt.

### `core/library.py` (v0.9.486) — Tour-Archiv

Durchsuchbarer Index aller Track-Dateien aus den beobachteten Ordnern.
Speicher: **SQLite** unter `<app-support>/library.db`, Vorschaubilder als PNG
unter `<app-support>/library_thumbs/<geo_hash>.png`.

**Warum SQLite und nicht JSON:** die Tabelle wächst mit der Sammlung (700 heute,
5000 später) und wird bei jedem Filterklick abgefragt. JSON müsste dafür komplett
gelesen und im Speicher durchsucht werden. `sqlite3` ist in der Standardbibliothek
(keine neue Abhängigkeit, kein PyInstaller-Hook) und übersteht einen Absturz
mitten im Schreiben.

**Zwei Hashes pro Tour — beide werden gebraucht:**

| Feld | Berechnung | Wofür |
|---|---|---|
| `track_hash` | `sessions.compute_track_hash(coords, name=Dateiname)` | Brücke zum Session-System — das Archiv zeigt „hierfür gibt es Projekte" |
| `geo_hash` | `sessions.compute_track_hash(coords)` (ohne Namen) | Dubletten-Erkennung + Dateiname des Vorschaubilds |

⚠️ **Der `track_hash` muss exakt so gebildet werden wie beim Öffnen eines Tracks
in `app.py`** (Basename fließt ein). Ändert sich das dort, ändert es sich hier mit,
sonst findet das Archiv die bestehenden Projekte nicht mehr.

#### Was dauerhaft ist, hängt am `geo_hash` (v0.9.493 ff.)

`track_meta` ist die Wahrheit für alles, was der Nutzer sagt: `fav`, `tags`,
`note`, `cover`, `recorded_user`, `display_name`, `hidden`, seit v0.9.496 dazu
`activity_user` und `color`. Die gleichnamigen Spalten in `tracks` sind nur
**Anzeige-Cache** — gefiltert und sortiert wird auf ihnen (ein JOIN in jeder
Abfrage wäre teurer), gefüllt werden sie nach jedem Einlesen aus `track_meta`
(`_apply_meta`).

⚠️ **Wer ein neues Nutzerfeld ergänzt, trägt es an DREI Stellen ein:** Spalte im
`track_meta`-Schema, Nachzieh-Migration in `_migrate_meta_spalten` (bestehende
Archive!) und `_META_COLS` für die Rückspiegelung. Fehlt eines, ist das Feld nach
dem nächsten Einlesen weg.

Sonderfall `activity_user`: In `tracks` heißt die Spalte `activity` und enthält
die **Schätzung**, in `track_meta` steht die **Wahl des Nutzers** (leer = keine).
`_apply_meta` überschreibt die Schätzung nur, wenn eine Wahl vorliegt.

#### Ortssuche (v0.9.496)

Zwei getrennte Wege, beide über Nominatim (`core/geocode.py`):

* **rückwärts** (`reverse`) — Hintergrundlauf `library_places_start` benennt zu
  jeder Tour die Gegend und legt sie in `place` / `region` / `country` ab, damit
  die normale Textsuche sie findet. Abgefragt werden Start, Ziel und einige
  Punkte dazwischen (`_ort_anker`), damit eine Tour über Ländergrenzen unter
  allen beteiligten Namen auffindbar ist; `_ort_zusammenfassen` baut daraus die
  drei Felder. `county`/`province`/`island` wandert mit in `region` — ohne das
  fehlt bei Inseln der Name, unter dem gesucht wird („Santa Cruz de Tenerife",
  während `state` nur „Kanarische Inseln" sagt).
* **vorwärts** (`forward`) — der Suchbegriff selbst wird nachgeschlagen; das
  gelieferte Rechteck geht als `bbox` in `query()`. Damit findet „Teneriffa" die
  163 Touren der Insel, obwohl das Wort in keiner Datei steht.

⚠️ **Liste und Statistik müssen denselben Filter bekommen.** Zeigt die Liste eine
Gegend, muss `library_stats` dieselbe `bbox` sehen — sonst stehen 89 Kacheln neben
der Behauptung „4 Touren" (so gemeldet am 01.08.2026).

#### Farben auf der Übersichtskarte (v0.9.496)

Ohne Variation liegen bei 700 Touren alle Linien in derselben Farbe übereinander.
Die Farbe wird im Frontend aus dem `geo_hash` abgeleitet (`autoColor`, zwölf
Farben, an 709 Touren nachgezählt gleichmäßig verteilt) — stabil über Sitzungen,
ohne Pflegeaufwand. Eine gesetzte `color` schlägt sie, Favoriten behalten
`FAV_COLOR`.

Der PNG-Export der Karte braucht `preserveDrawingBuffer: true` beim Erzeugen der
Karte; ohne das liefert `getCanvas().toDataURL()` ein schwarzes Bild. Vor dem
Auslesen wird auf `idle` gewartet, sonst fehlen noch ladende Kacheln.

**Einlesen (`scan`)** ist inkrementell: eine Datei wird nur neu geparst, wenn
Änderungszeit oder Größe abweichen. Messung an Marcs Komoot-Export:
**710 Dateien = ~20 s** inkl. aller Vorschaubilder, Datenbank 868 KB.
Fremdformate (FIT/KML/TCX/…) laufen über `imports.ensure_gpx()`. Ein Parse-Fehler
landet in der Spalte `error` und bricht den Durchlauf nicht ab.

#### Dateien ohne Strecke ≠ kaputte Dateien (v0.9.497)

`imports.NoTrackPoints` (Unterklasse von `TrackImportError`) meint: **gelesen, aber
ohne Koordinaten**. Bei FIT ist das kein Sonderfall, sondern der Regelfall für
alles ohne GPS — Rolle, Kraftraum, Bahnschwimmen; die Uhr schreibt trotzdem eine
Datei. `scan()` schreibt daraufhin `error_kind = 'no_points'` statt `'broken'`.

Warum das mehr ist als Kosmetik: Ein Nutzer las seine FIT-Sammlung ein und bekam
**„61 Dateien nicht lesbar"** zu sehen. Defekt war keine einzige. Die Oberfläche
beschriftet den Hinweis deshalb nach `stats()["n_nogps"] == stats()["n_failed"]` —
ist alles nur ohne GPS, steht dort „Dateien ohne Strecke".

**Wegräumen ohne zu löschen:** `dismiss_errors()` setzt `tracks.hidden = 1` auf der
Fehler-Zeile. Das hält, weil `hidden` **nicht** in `_TECH_COLS` steht — der Upsert
beim nächsten Einlesen fasst es nicht an. Fehler-Zeilen haben keinen `geo_hash`,
laufen also bewusst **nicht** über `track_meta`; für sie ist die `tracks`-Spalte
die Wahrheit. `errors(include_dismissed=True)` holt sie zurück.

⚠️ Wer einen neuen Grund ergänzt, aus dem eine Datei durchfällt, entscheidet
zuerst: Ist die Datei **defekt** oder nur **ohne Strecke**? Landet Harmloses in
`broken`, steht wieder eine Warnung über heilen Dateien.

**Fehler-Zeilen werden beim Einlesen übersprungen.** `known[path]` trägt seit
v0.9.497 einen vierten Wert („ist eine Fehler-Zeile"), und die Fehler-Zeile
speichert **echte** `mtime`/`size` statt 0/0. Vorher galt jede Zeile ohne
`geom` als unfertig — 61 Hallen-Dateien wurden also bei **jedem** Durchlauf
erneut geparst, ohne dass je etwas anderes herauskam. Sie zählen weiter in
`failed`, weil die Kopfzeile den Zustand meint und nicht die Ereignisse dieses
Laufs; ein Neu-Einlesen mit „0 Fehler" neben unverändert 61 im Kopf wäre
verwirrend. Ändert sich Zeit oder Größe, wird die Datei wieder gelesen —
eine reparierte Datei heilt sich also von selbst.

Bestehende Archive werden in `_migrate_error_kind()` einmalig nachsortiert (am
festen Fehlertext aus `imports.py`) — sonst müsste jeder erst neu einlesen. Alte
Fehler-Zeilen mit `mtime = 0` werden beim nächsten Lauf genau einmal gelesen und
haben danach ihre echten Werte.

Geprüft in `tests/test_library_errors.py`: Klassifizierung, Wegräumen, Überleben
eines `scan(force=True)`, das Überspringen, das Wieder-Lesen nach einer Änderung,
und die Migration.

#### Die Filterleiste des Archivs überlebt den Modulwechsel (v0.9.497)

Das Archiv wird bei **jedem** Betreten neu gemountet, `state` war deshalb jedes Mal
wieder die Voreinstellung — wer nach Länge sortierte, eine Tour im Animator ansah
und zurückkam, stand wieder bei „Neueste zuerst". `scope` und `view` lagen längst
im `localStorage`, die Filterleiste nicht. Jetzt gehen `sort`, `year` und
`activity` über `setFilter()` mit in den Speicher.

Drei Fallen, die dabei aufgefallen sind:

* `sort = "collection"` ist **kein** Sortierwert, sondern die Reihenfolge innerhalb
  einer Sammlung. `SORTS_OK` hält ihn aus dem Speicher heraus, sonst startet das
  Archiv in einem Zustand ohne Sammlung.
* Jahr und Art bauen ihre `<option>`-Liste aus den Bestandszahlen und setzen
  `selected` selbst; **die Sortierung steht fest im HTML** und muss über
  `sortAnzeigen()` nachgezogen werden — sonst zeigt das Feld „Neueste zuerst",
  während nach Länge sortiert wird.
* Der **Suchtext** wird bewusst nicht gemerkt: ein halbleeres Archiv am nächsten
  Tag sucht der Nutzer im Archiv, nicht im Suchfeld — und eine gemerkte Eingabe
  würde beim Start eine Nominatim-Abfrage auslösen.

Geprüft in `scripts/selftest_library_state.py` — über den echten Weg (Modul
wechseln und zurück), nicht über den Zustand im Speicher.

**Nutzer-Eingaben** (`fav`, `tags`, `note`) stehen in derselben Zeile, werden vom
Upsert aber **nicht** überschrieben (`_TECH_COLS` listet nur die technischen Spalten)
— ein Neu-Einlesen darf keine Schlagwörter fressen.

**Vorschaubilder** entstehen mit PIL rein aus den Koordinaten (kein Kartenhintergrund,
kein Netz, kein Mapbox-Kontingent), Längengrade mit `cos(lat)` skaliert, sonst wäre
jede Tour nord-süd gestaucht.

**Freitextsuche** läuft in Python, nicht in SQL: SQLite kann von Haus aus kein
akzent-unempfindliches `LIKE`. Bei wenigen tausend Zeilen ist das billiger als eine
zweite Suchtabelle (gemessen: **12 ms** über 709 Touren).

**Fortbewegungsart** wird geschätzt — erst am Namen (`_ACT_WORDS`; Komoot nennt eine
Aufzeichnung „Fahrradtour 10.06.2020"), sonst am Durchschnittstempo. Widerspricht der
Name dem Tempo deutlich (Fußwort bei > 12 km/h), gewinnt das Tempo.


**v0.9.487 — Streckenverlauf, Karten-Vorschaubilder, Titelbild:**

- Spalte `geom`: der beim Einlesen ausgedünnte Verlauf (`_simplify`, max. 80 Punkte,
  5 Nachkommastellen ≈ 1 m) als JSON. Grundlage für die Übersichtskarte **und** für die
  Karten-Vorschaubilder — die vollen Dateien dafür zu öffnen wäre bei hunderten Touren
  nicht machbar. `query(..., with_geom=True)` liefert ihn; ohne das Flag fliegt er aus der
  Antwort, sonst gingen 700 × 80 Koordinaten durch die Brücke, die niemand anschaut.
- Zeilen **ohne** `geom` werden beim Scan neu gelesen, auch wenn die Datei unverändert ist
  (`known[path][2]`) — so füllt ein bestehendes Archiv die Spalte beim nächsten Einlesen
  von selbst nach, ohne `force`.
- `map_thumb_fetch()` holt EIN Bild von der **Mapbox Static Images API** und legt es
  dauerhaft ab; `_encode_polyline()` ist die Google-Polyline-Kodierung (selbst geschrieben,
  ~20 Zeilen, gegen eine weitere Abhängigkeit im Bundle geprüft). Gemessen: **0,4 s je
  Bild, 709 Bilder in 290 s, 0 Fehler.** `map_thumbs_fetch_all()` bricht beim ersten
  Fehler ab (Netz weg / Kontingent voll → sonst Fehlerlawine) und ist fortsetzbar, weil
  bereits geladene Bilder übersprungen werden.
- `set_cover()` legt ein selbst gewähltes Bild als **verkleinerte Kopie** ab (max. 720 px):
  das Original darf verschoben werden, und ein 45-MP-Foto muss nicht bei jedem Aufbau der
  Kachelansicht durch die Brücke.
- Anzeige-Reihenfolge in `_to_dict`: `cover` → `map_thumb` → `thumb` (Feld `image`).

⚠️ **Karten-Container nicht per `position:absolute; inset:0` aufziehen.** Mapbox setzt der
Container-Klasse `.mapboxgl-map` selbst `position: relative`, und `mapbox-gl.css` wird in
`ui/index.html` **nach** dem Modul-CSS geladen — die Fläche hatte damit Höhe 0 und die Karte
blieb schwarz. Im Archiv läuft es über Flex + `height: 100%`.


**v0.9.489 — gemacht/geplant generisch + Sammlungen:**

- `_recorded_guess(pts, stats, name)` liefert `(gemacht, quelle)`. Reihenfolge: Sensordaten
  (Beweis) → ausdrückliche Namens-Kennzeichnung → keine Zeitstempel → **Rhythmus**
  (Variationskoeffizient der Zeitabstände ≥ `RECORDED_DT_CV` 1.6 **oder** der Geschwindigkeit
  ≥ `RECORDED_SPEED_CV` 0.30). An 709 echten Touren gemessen: dt-CV Median 2,75 (gemacht) vs.
  1,03 (geplant); die Rhythmus-Regel allein trifft ~87 %, zusammen mit den eindeutigen
  Signalen ~95 %. Ergebnis in `recorded` + `recorded_src`, die Hand-Korrektur in
  `recorded_user` (NULL = automatisch, zählt zu den Nutzer-Eingaben). `planned` bleibt als
  Kehrwert erhalten; gefiltert wird über `COALESCE(recorded_user, recorded)`.
- Zeilen ohne `recorded_src` (oder ohne `geom`) werden beim Scan neu gelesen, auch wenn die
  Datei unverändert ist — bestehende Archive heilen sich beim nächsten Einlesen selbst.
- **Sammlungen**: `collections` + `collection_items(collection_id, path, sort_index)`.
  Bewusst eigene Tabellen und kein Schlagwort — eine Sammlung hat eine **Reihenfolge**, und
  genau die braucht `openCollectionInAnimator()` beim Übergeben der Etappen. `query(...,
  collection_id=…)` filtert per `IN (SELECT …)`, `sort="collection"` ordnet nach
  `sort_index`.
- Der Animator exportiert dafür `window._animAddTourByPath(path)` (dialogloser Zwilling von
  `_animAddTour()`).


**v0.9.491 — Bereiche, Statistik, Umbenennen/Ausblenden/Papierkorb:**

- `_build_where(...)` ist die **einzige** Stelle, die Filter zu SQL macht — `query()` und
  `stats()` rufen sie beide auf. Das ist keine Kosmetik: sonst zählt die Statistik etwas
  anderes als die Liste zeigt, und niemand merkt es. Neuer Parameter `hidden_only` (Bereich
  „Ausgeblendete"); `include_hidden` bleibt additiv.
- `stats(conn, **filters)` liefert zusätzlich `months[]` (Saison über alle Jahre, aus
  `substr(started_at,6,2)`), `longest[5]`, `avg_km`, `longest_km`, `done`/`planned` (Aufteilung
  über `COALESCE(recorded_user, recorded)`) sowie `n_hidden`/`n_failed`. Die Diagramme im UI
  sind reines CSS (`.lib-cbar`) — für zwölf Monatsbalken lohnt keine Chart-Bibliothek im
  Bundle.
- Neue Nutzer-Spalten: `display_name` (eigener Name; leer = Datei-Name, `_to_dict` legt den
  Datei-Namen als `file_name` daneben und setzt `renamed`) und `hidden`. Beide stehen wie
  `fav`/`tags`/`note` **nicht** in `_TECH_COLS` und überleben jedes Neu-Einlesen.
- `trash_file(conn, path)`: auf macOS über `osascript`/Finder (echter Papierkorb inkl.
  „Zurücklegen"), sonst Verschieben nach `~/.local/share/Trash/files` bzw. `~/Trash`. Bewusst
  kein `unlink` — das Archiv fasst fremde Dateien sonst nirgends an.
- UI: `modules/library/ui/module.js` hat den Zustand `scope` (`all|done|planned|fav|hidden`,
  in `localStorage`) plus `state.collection_id`; `scopeFilters()` übersetzt beides in die
  Abfrage-Parameter. Vierte Ansicht `stats`.

**v0.9.492 — Konsistenz und Nebenläufigkeit:**

- **Freitextsuche im SQL statt in Python.** `open_db()` registriert `_norm` als
  SQLite-Funktion `rz_norm` (`conn.create_function(..., deterministic=True)`), `_build_where`
  hängt je Suchwort ein `rz_norm(<Felder>) LIKE ?` an. Vorher filterte `query()` die Zeilen
  nachträglich in Python — `stats()` sah davon nichts und zeigte bei zwei Treffern die Summen
  des ganzen Archivs. Gemessen: 709 Zeilen, Suche + Statistik zusammen 0,07 s.
- **`_DB_LOCK` + `@_locked`.** Die Verbindung ist mit `check_same_thread=False` geöffnet, aber
  nicht nebenläufig benutzbar. Zwei parallele `library_stats`-Aufrufe (Liste + Seitenleiste)
  lieferten vermischte Zeilen — sichtbar als `TypeError: int() … NoneType` aus der
  Monats-Abfrage. Alle öffentlichen DB-Funktionen sind jetzt serialisiert; Regressionstest:
  6 Threads × 15 Runden, 0 Fehler.
- **Leseverbindung für lange Zählungen (24.10.2026).** `Api._lese_verbindung()` öffnet neben der gemeinsamen
  Verbindung eine zweite nur lesende (`clib.open_db_lesend`, WAL liest parallel) mit eigener Sperre `_lese_sperre`
  (`_lese_sperre_fuer(conn)` liefert die passende). Darauf laufen `fotos_ordnerbaum` und `_fotos_stand_kurz`
  (Bestandszahlen), gemerkt bis `PRAGMA data_version` dieser Verbindung wächst (= jemand anderes hat geschrieben);
  `fotos_ordnerbaum` und `fotos_filterwerte` stehen deshalb nicht mehr in der `_db_gesperrt`-Liste. Gemessen an einer
  Kopie mit 467 000 Fotos: `stand` kalt 2,8 s, Ordnerbaum 2–3 s — beides vorher unter `_DB_LOCK`, erster Klick auf
  „Medien“ 3,7 s, jetzt 0,6 s. `_lib_startup_jobs` wärmt beides 3 s nach dem Öffnen vor (Faden `fotos-vorwaermen`).
  Sperren-Reihenfolge immer `_DB_LOCK` → `_lese_sperre`, nie umgekehrt. Folgt automatisch, wenn `_lib_conn` neu
  geöffnet wird; Dateipfad aus `_lib_datei` (beim Öffnen gemerkt). Test: `test_archiv_lange_zaehlungen`.
- `stats()` liefert zusätzlich `n_fav`; `n_fav`/`n_hidden` werden mit denselben Filtern, aber
  eigener Klausel gezählt (`_count_hidden`) — sie sind die Bestandszahlen der Bereiche.
- **Übergabe ganzer Sammlungen an den Animator** läuft über `window.__rzPendingTours`: Das
  Archiv legt die Pfade ab, der Animator arbeitet sie in seinem `onMapReady`-Callback ab.
  Direktes Aufrufen von `_animAddTourByPath()` nach `switchMod` funktionierte NICHT — der
  Projekt-Restore des Animators überschreibt `_extraTours` kurz danach.
- `_animDrawExtraToursPreview()` hängt sich bei noch nicht geladenem Style an `map.once("idle")`
  statt kommentarlos auszusteigen; sonst bleibt eine während des Kartenaufbaus hinzugefügte
  Tour dauerhaft unsichtbar.

**v0.9.493 — Dauerhafte Tour-Daten, Bild-Cache, Hintergrundläufe:**

- **`track_meta` (PK `geo_hash`)** hält alle Nutzer-Eingaben. `tracks` bleibt der
  flüchtige Datei-Index; seine Spalten `fav/tags/note/cover/recorded_user/display_name/hidden`
  sind nur noch **Anzeige-Cache** (danach wird gefiltert und sortiert — ein JOIN in jeder
  Abfrage wäre teurer). `_apply_meta()` spiegelt beim Einlesen zurück, `_set_meta()` schreibt
  und zieht alle Datei-Zeilen desselben Hashes nach. `remove_folder()` fasst `track_meta`
  nicht an — genau darin liegt der Sinn.
- `collection_items` referenziert seit v0.9.493 `geo_hash` statt `path`
  (`_migrate_collection_items()` baut die Tabelle einmalig um). Eine Sammlung überlebt damit
  Umbenennen, Verschieben und das Abmelden eines Ordners.
- **Bild-Cache**: `library_thumbs/<geo_hash>.png` (Linienzeichnung) und
  `library_mapthumbs/<geo_hash>.png` (Mapbox). `_row_from_file()` prüft beim Einlesen auf
  Existenz und setzt `map_thumb` direkt — deshalb kostet ein Ordner-Neuaufbau **keinen**
  einzigen Mapbox-Abruf. `map_thumb_fetch()` schreibt das Ergebnis auf **alle** Zeilen mit
  demselben `geo_hash`.
- **Hintergrundläufe** (`Api._lib_startup_jobs`, beim ersten `_lib()`-Zugriff): erst
  `housekeeping()`, dann `library_map_thumbs_start(auto=True)`. `auto=True` heißt:
  still aussteigen, wenn nichts zu tun ist oder kein Token da ist, und `pause_s=1.5`
  zwischen den Bildern. Nach jedem Scan läuft derselbe Auto-Start.
- `housekeeping(conn, …, keep_days=CACHE_KEEP_DAYS)` löscht nur Bilder, die (a) zu keiner
  Tour, (b) zu keiner Meta-Zeile mit echter Eingabe und (c) zu keiner Sammlung gehören und
  älter als 400 Tage sind. Titelbilder in `library_covers/` werden nie automatisch gelöscht.
- UI: `watchAutoThumbs()` im Archiv pollt alle 5 s den Status, zeigt ihn in der Kopfzeile
  (`.lib-head-auto`) und lädt die Liste alle 20 s nach, damit die Bilder sichtbar eintröpfeln.

**v0.9.494 — „gerade nicht erreichbar" statt sofort vergessen:**

- Spalte `missing_since` (leer = alles gut). `scan()` löscht eine Zeile nicht mehr, sobald die
  Datei fehlt, sondern stempelt sie; taucht sie wieder auf, wird der Stempel gelöscht
  (`back`-Zähler im Ergebnis). Erst nach `MISSING_DROP_DAYS` (90) fliegt sie raus.
  Der Rückgabewert von `scan()` hat dafür `missing` und `back` dazubekommen.
- `_build_where(..., missing_only=True)` für den Bereich in der Seitenleiste, `stats()` liefert
  `n_missing`, `_to_dict()` zusätzlich `missing_days`.
- Bewusst KEIN Lightroom-Katalog: es gibt keinen Offline-Modus, keine „Ordner neu
  verknüpfen"-Werkzeuge und keine zweite Wahrheit über die Dateien. Die Tour ist einfach
  90 Tage lang geduldig — das deckt die externe Platte im Schrank ab, ohne dass das Archiv
  zur Bibliotheksverwaltung wird.

⚠️ **In der Detailspalte des Archivs brauchen alle Kinder `flex: none`** (`.lib-detail > *`).
Die Spalte ist eine Flex-Spalte mit Überlauf; ohne das staucht WebKit jedes Kind mit eigener
Höhe — die Gemacht/Geplant-Umschaltung war ein 1-px-Strich, das Notizfeld eine Zeile.

⚠️ **Klassennamen im Archiv-CSS auf Kollisionen prüfen.** Die Statistik-Balken hießen zuerst
`.lib-bar` — genau wie die Filterleiste. Deren `flex: 1 1 0` zog die Leiste über die halbe
Fläche und `align-content: stretch` verteilte die Lücke zwischen ihre Zeilen. Balken heißen
jetzt `.lib-cbar`, die Leiste hat ausdrücklich `flex: none`.

---

## 4 · pywebview-Bridge-API

Alles in `class Api` in `app.py`. Aus JS via `window.pywebview.api.<method>(...)`.

### Allgemein

| Methode | Signatur | Zweck |
|---------|----------|-------|
| `get_mapbox_token()` | `→ str` | Liefert Mapbox-Public-Token |
| `pick_file(dialog_type, file_types?, multiple?)` | `→ List[str]` | Native Datei-Dialog (`"open"`, `"folder"`, `"save"`) — auf macOS via `NSOpenPanel` (PyObjC), Fallback auf pywebview's `create_file_dialog` |
| `pick_save_path(default_name, default_dir, file_types)` | `→ str` | Save-As-Dialog (`NSSavePanel` auf macOS), gibt absoluten Pfad oder leeren String bei Cancel zurück |
| `reveal_in_finder(path)` | `→ {ok}` | macOS: `open -R`, Win/Linux: pendant |
| `open_url(url)` | `→ {ok}` | URL im Default-Browser/Default-App öffnen (`open`/`xdg-open`/`startfile`). Auch für `mailto:`-URLs |
| `get_app_info()` | `{ok, name, version, python, app_support, log_path, tour_maps_dir, renders_dir}` | Über-Dialog-Daten + Pfade |
| `hilfe_handbuch()` | `{ok, sprache, abschnitte:[{a, pfad}], bloecke:[[abschnitt, text]], schluessel:[…]}` | „Frag GPS Studio“: Handbuch der App-Sprache in Absätzen + benutzte i18n-Schlüssel (`core/hilfesuche.py`, 19.10.2026) |
| `prepare_bug_report(context)` | `{ok, to, subject, body, mailto}` | Baut einen vorbefüllten Bug-Report (App-Version + OS + Log-Auszug). UI zeigt das Modal mit Copy-Buttons — funktioniert für Webmail-User OHNE lokales Mail-Programm. mailto-URL als optionaler Bequemlichkeits-Pfad. |
| `playwright_check()` | `{ok, browser_present, browsers_path, version?, executable?, error?}` | Prüft ob Chromium-Headless-Shell für Animator/Tour-Map verfügbar ist |
| `playwright_install_chromium()` | `{ok, log?, error?}` | Lädt Chromium über den gebundelten Playwright-Driver — wird vom UI nach `playwright_browser_missing`-Error angeboten |

### Tour-Archiv (v0.9.486)

| Methode | Returns | Zweck |
|---------|---------|-------|
| `library_folders()` | `{ok, folders[]}` | Beobachtete Ordner + Trefferzahl + ob es sie noch gibt |
| `library_add_folder(path="")` | `{ok, path, folders[]}` | Ordner aufnehmen; ohne `path` öffnet der Ordner-Dialog |
| `library_remove_folder(path, drop_tracks=True)` | `{ok, folders[]}` | Ordner nicht mehr beobachten |
| `library_scan_start(force=False)` | `{ok}` | Einlesen im Hintergrund-Thread (Muster wie beim Render) |
| `library_scan_status()` | `{running, done, total, current, added, updated, failed, result?}` | Fortschritt fürs Polling |
| `library_scan_stop()` | `{ok}` | Abbrechen |
| `library_track_check(path)` | `{ok, check, track}` | Eine Tour neu prüfen (Track-Check, 10.09.2026) |
| `library_track_check_alle(nur_ungeprueft=True)` / `_status()` / `_stop()` | `{ok}` / `{running, done, total, current, result?}` | Bestand prüfen im Hintergrund, nur auf Knopfdruck |
| `library_track_check_stand()` | `{ok, total, ungeprueft, rot, gelb, gefragt, laeuft}` | Für die einmalige Frage nach dem Update |
| `library_track_check_gefragt()` | `{ok}` | Frage beantwortet — nie wieder stellen |
| `vorlagen_liste()` | `{ok, vorlagen:[{id, name, mitgeliefert, standard, map_style, format, line_color, font, module, module_bloecke}], standard}` | Vorlagen (11.09.2026), Reisezoom-Standard zuerst |
| `vorlage_anlegen(name, project_id)` / `vorlage_aktualisieren(vid, project_id)` | `{ok, vorlage}` / `{ok, vorher}` | Aus einem Projekt (Sperrliste `core/vorlagen.TRACKGEBUNDEN`) |
| `vorlage_umbenennen(vid, name)` / `vorlage_loeschen(vid)` / `vorlage_wieder_einsetzen(vorlage, als_standard)` | `{ok, vorher}` / `{ok, vorlage, war_standard}` / `{ok}` | Antworten tragen den Stand davor — das Archiv-Undo braucht ihn |
| `vorlage_standard_setzen(vid)` | `{ok, vorher}` | ★ „Mein Standard“ (leer/`reisezoom-standard` = Werk) |
| `vorlage_anwenden(project_id, vid)` | `{ok, vorher, nachher, project, vorlage}` | Modul-Blöcke davor/danach; erzwingt vorher einen Arbeitsstand |
| `projekt_module_schreiben(project_id, module)` | `{ok, project}` | Undo-Gegenstück: ganze Modul-Blöcke zurück |
| `projekt_aus_vorlage_anlegen(name, vid)` | wie `projekt_frei_anlegen` | Leeres Projekt mit dieser Vorlage |
| `highlights_vorschlaege(path, foto_quellen, quellen)` | `{ok, vorschlaege:[{id, art, symbol, icon?, text, km, strecke_m, uhrzeit, lat, lon, idx, frac, foto, thumb, grund, empfohlen, n_fotos, dauer_s, abstand_m?, rang?}], n_fotos, n_zugeordnet, netz, tz, n_orte?, orte_unvollstaendig?}` | Highlights-Fenster (11.09.2026): OSM + Track-Stellen + `halte_punkte` + `fotos_zuordnen` (GPS ≤ 150 m, sonst Aufnahmezeit in der Tour-Zone) → `vorschlaege`; Halt-Namen per Photon (≤ 8 Rufe); Thumbs 160 px nur für Vorschläge. 18.10.2026: `quellen.orte` (Standard aus) → `orte_und_paesse` (Zeilen `grund: "orte"`), `strecke_m` für alle Zeilen |
| `highlights_schilder(path, stil)` | `{ok, netz, n, n_pois, schilder, kurz, start, ziel}` | Knopf im Animator/Tour-Map (11.09.2026); Oberfläche legt sie zu den Schildern (Text-Dedupe) und pusht Undo |
| `assistent_lauf(path, vorlage_id, name, highlights=True)` | `{ok, project_id, tour_path, schritte:[{key, text, ok}]}` | Tour-Assistent Stufe 1 (11.09.2026): Archiv-Aufnahme bei Bedarf, Track-Check-Reparatur (rot+gelb ohne `check_ok`, Lücken geroutet nach Fortbewegungsart) → `library_track_ersetzen` (neue Version) → `projekt_aus_vorlage_anlegen` + `projekt_touren_setzen` auf die Versionsdatei |
| `eingang_pruefen(ordner="")` | `{ok, ordner, ziel, tracks:[{pfad, name, art (neu/im_archiv/nur_version), geo_hash, km, start, ende, datum, titel, aktivitaet, punkte, coords, befunde, hoechste}], medien:[{pfad, name, art, zeit, tz_bekannt, gps}], begleiter, sonst}` | Import-Assistent (15.10.2026): Inhalt des Eingangsordners (`core/eingang.inhalt`), Archiv-Abgleich (`library_import_pruefen`), Art aus dem Tempo (`clib._guess_activity`), Track-Check (`trackcheck_datei`), Aufnahmezeiten (`ceingang.zeiten_lesen`) |
| `eingang_zuordnen(track_pfad, medien=None, versatz_s=0, tz_min=None)` | `{ok, archiv, medien, zeitzone:{minuten, eindeutig, treffer, gesamt}, treffer:[{pfad, lat, lon, alt, im_track, quelle (track/exif/ausserhalb/ohne_zeit), zeit_utc}]}` | Zeit-Zuordnung wie im Geotagger (`core/geotag.zeitzone_raten` + `match_photos`), ohne dessen Sitzungszustand. Ohne Medien: Medienarchiv im Zeitraum ±14 h (Fotos ohne Zeitzone stehen mit Lokalzeit als UTC drin), übrig bleibt, was auf den Track fällt |
| `eingang_vorschaubilder(pfade)` | `{ok, bilder:{pfad: dataURL/None}}` | höchstens 60, über `_photo_thumbnail_data_url` |
| `eingang_uebernehmen(plan)` | `{ok, pfad, geo_hash, ordner, schritte:[{key, text, ok}], verschoben, verortet}` | Tour-Ordner `Ziel/„Datum Titel“` (`ceingang.tour_ordnername`, frei), Track + Medien + Begleiter (xmp/aae) per `_ds.verschieben`, Verorten mit ZIP-Sicherung (`cbak.make_photo_backup` → `BACKUPS_DIR/import_assistent`, dann `cexif.write_gps(..., gesichert=True)`; Archivmedien über `fotos_verorten`), Ziel als Archiv-Ordner rekursiv + `clib.scan`, Titel/Art/Notiz/Sammlung, `logbuch_lesen`, Ziel als Medienordner + `fotos_scan_start` |
| `projekt_vorschau_speichern(project_id, data_url)` | `{ok}` | Vorschaubild aus dem letzten Stand (11.09.2026) → `bilder/projekte/<pid>.jpg`; `projekt_thumbs` bevorzugt es, `vorlage_anlegen/aktualisieren` kopieren es nach `bilder/vorlagen/` |
| `library_track_check_ok(path, key, ok)` | `{ok, check, track}` | „Ist so in Ordnung" je Version und Befund-Art |
| `library_repair_file(path)` | `{ok, geo_hash, n_points, schritte}` | Beschädigte GPX reparieren → Version in der Bibliothek |
| `gpxinspect_track_check(points, path, local_time_n)` | `{ok, befunde, abgewaehlt, marke, ok_liste, im_archiv}` | Befund-Kasten im Inspektor |
| `trackcheck_datei(path)` | `{ok, befunde, marke, quelle}` | Lade-Hinweis (Archiv-Ergebnis oder Datei einmal lesen) |
| `library_query(params)` | `{ok, total, items[]}` | Filtern/Suchen/Sortieren. `with_thumbs` hängt die Vorschaubilder als data-URL an (~3 KB je Kachel) und setzt `has_session` aus `sessions.json` |
| `library_stats(params)` | `{ok, n_tracks, total_km, total_ascent_m, total_hours, avg_km, longest_km, years[], months[], activities[], longest[5], done{n,km}, planned{n,km}, tags[], n_hidden, n_failed}` | Zahlen zur **aktuellen Auswahl** — nimmt dieselben Filter wie `library_query` (v0.9.491) |
| `library_set_fields(path, fav?, tags?, note?)` | `{ok, track}` | Favorit/Schlagwörter/Notiz |
| `library_map_thumbs_start(style?)` | `{ok}` / `{ok:false,error:"no_token"}` | Fehlende Karten-Vorschaubilder im Hintergrund holen |
| `library_map_thumbs_status()` | `{running, done, total, current, ok, failed, pending, result?}` | Fortschritt + wie viele noch fehlen |
| `library_map_thumbs_stop()` | `{ok}` | Abbrechen (fortsetzbar) |
| `library_set_cover(path, image_path="")` | `{ok, track, thumb_url}` | Eigenes Titelbild; ohne `image_path` öffnet der Bild-Dialog |
| `library_clear_cover(path)` | `{ok, track, thumb_url}` | Titelbild entfernen |
| `library_set_recorded(path, value)` | `{ok, track}` | Hand-Korrektur gemacht/geplant (`true`/`false`/`null`) |
| `library_collections()` | `{ok, collections[]}` | Alle Sammlungen mit Anzahl + Summen |
| `library_collection_create(name, paths?)` | `{ok, id, collections[]}` | Anlegen, optional gleich befüllen |
| `library_collection_add/remove(cid, paths)` | `{ok, …}` | Touren zuordnen/entfernen |
| `library_collection_rename/delete(cid, …)` | `{ok, collections[]}` | Umbenennen/Löschen (Touren bleiben) |
| `library_collection_sort_by_date(cid)` | `{ok}` | Reihenfolge nach Datum setzen |
| `library_collection_items(cid)` | `{ok, items[]}` | Touren in ihrer Reihenfolge (für den Animator) |
| `library_collections_of(path)` | `{ok, collections[]}` | In welchen Sammlungen liegt diese Tour |
| `library_errors()` | `{ok, items[]}` | Nicht lesbare Dateien (stehen bewusst nicht in `library_query`) |
| `library_duplicates()` | `{ok, groups[]}` | Gruppen mit identischem `geo_hash` |
| `library_set_name(path, name="")` | `{ok, track}` | Eigener Name; leer = wieder der Name aus der Datei (v0.9.491) |
| `library_set_hidden(path, hidden=True)` | `{ok}` | Tour aus allen Listen nehmen, ohne zu löschen (v0.9.491) |
| `library_trash(path)` | `{ok, moved_to}` | Datei in den Papierkorb des Systems legen + aus dem Index nehmen (v0.9.491) |
| `library_forget(path)` | `{ok}` | Aus dem Index nehmen — die Datei bleibt liegen |
| `library_reveal(path)` | `{ok}` | Im Finder/Explorer zeigen |

Die SQLite-Verbindung hängt als `self._lib_conn` an der `Api`-Instanz
(`check_same_thread=False`, weil der Scan in einem eigenen Thread läuft);
gleichzeitig schreibt immer nur ein Thread, dafür sorgt `_lib_scan_running`.

### Logging

| Methode | Returns | Zweck |
|---------|---------|-------|
| `get_log_info()` | `{ok, path, exists, size}` | Pfad + Größe der Logdatei |
| `open_log()` | `{ok, path}` | Logdatei im Standard-Texteditor öffnen |
| `reveal_log_in_finder()` | `{ok}` | Logdatei im Finder zeigen |
| `get_log_tail(max_bytes=16000)` | `{ok, path, text, size}` | Letzte ~16 KB als Text (für Inline-Anzeige in Modalen) |

Setup-Modul: `core/logger.py` mit `setup_logging(app_support_dir)`.
Logdatei: `~/Library/Application Support/Reisezoom GPS Studio/logs/app.log`,
`RotatingFileHandler` mit 1 MB Rotation × 5 Backups.

Globale Excepthooks (`sys.excepthook`, `threading.excepthook`) sind installiert
— **alle** ungefangenen Exceptions, auch aus Worker-Threads, landen im Log.

### Animator

| Methode | Returns | Zweck |
|---------|---------|-------|
| `animator_load_gpx(path)` | `{ok, name, coords, bbox, stats}` | Liefert downsampled Coords + Stats |
| `animator_start_render(params)` | `{ok}` | Startet Render in Thread, Polling über `animator_status`. Params seit v0.4: `point_density: "low"|"medium"|"high"|"max"` und `transparent_background: bool` — Letzteres switched die Output-Endung automatisch auf `.mov`. |
| `animator_status()` | `{running, progress, status, output, error, log_path, preview_b64, cancel_requested, cancelled}` | Wird vom UI alle 350 ms gepollt |
| `animator_cancel()` | `{ok}` | Setzt `cancel_requested` → Worker bricht vor nächstem Frame ab |

**Render-Worker:**
- Eigener `threading.Thread` mit eigenem `asyncio.new_event_loop()`
- State in `self._render_state` dict, **nicht** thread-sicher per Lock — aber UI liest nur, Worker schreibt nur, Daten sind klein und konsistent.
- Bei Fehler: `error` enthält Multi-Line-Traceback; UI zeigt Fehler-Modal mit
  Traceback + Logfile-Tail (`get_log_tail()`) + Buttons „Log öffnen" / „Im Finder zeigen".
- **Logging während Render**: Konfiguration einmal komplett bei Start
  (`animator.render`-Logger), Progress nur bei ≥10 %-Schritten ODER neuem
  Status-Text. ffmpeg-stderr wird bei Fehler in den `RuntimeError` gepackt
  und ins Log geschrieben. Chromium-`page.console`/`pageerror` werden ins
  Log gespiegelt → Mapbox-Token-Fehler, WebGL-Errors etc. werden sichtbar.

### Tour-Map (statische PNG)

> ⚠️ **Historisch (Audit E-13/F-18, 05.10.2026):** seit 0.9.752 gibt es nur noch den Szene-Render. `core/overlayboxen.py`, `core/animator.render/render_frame`, der klassische Render-Weg, `render_engine: klassisch` / `RZ_RENDER_KLASSISCH` und die `tourmap_render/status/cancel`-Brücken sind entfernt — siehe „Einblendungen als Container“ und den Abschnitt zur Entfernung des klassischen Wegs weiter unten. Der folgende Text beschreibt den Stand davor.


| Methode | Returns | Zweck |
|---------|---------|-------|
| `tourmap_load_gpx(path)` | `{ok, name, coords, elevations, bbox, stats}` | Wie `animator_load_gpx`, aber mit zusätzlichem `elevations`-Array für die Höhenprofil-Vorschau |
| `tourmap_render(params)` | `{ok, error_code?}` | Startet Render-Thread. `params` inkl. `output_path` (vom Save-Dialog), `override_center`/`override_zoom` (User-Pan/Zoom-WYSIWYG) |
| `tourmap_status()` | `{running, progress, status, output, error, cancelled, cancel_requested}` | Polling-State |
| `tourmap_cancel()` | `{ok}` | Cancel-Flag setzen |

**Konfig**: `core/tourmap.py.TourmapConfig` mit u.a. `override_center: Optional[tuple[float, float]]` + `override_zoom: Optional[float]`. Wenn beide gesetzt sind, baut `_make_html` die Mapbox-Map mit `center + zoom` statt `bounds + fitBoundsOptions` — damit landet der User-gepante Ausschnitt 1:1 im PNG (WYSIWYG).

### Geotagger

| Methode | Returns | Zweck |
|---------|---------|-------|
| `geotagger_load_gpx(path)` | `{ok, name, coords, bbox, n_points}` | Track laden, im Server-State halten |
| **`geotagger_clear()`** | `{ok}` | **Workspace-Clear**: leert `_gtg_track`, `_gtg_stats`, `_gtg_photos`. Settings bleiben unverändert. Wird vom „↺ Workspace leeren"-Button im UI gerufen. |
| **`geotagger_register_photos(paths)`** | `{ok, photos: [{path, name, is_raw}], warning?}` | **Phase 1**: sofortige Registrierung + Worker-Start, gibt nur Basis-Info zurück (kein Thumb!) |
| **`geotagger_poll_thumbs(known_paths)`** | `{ok, deltas: {path: {thumb, photo_time, existing_gps}}, progress: {total, done, running}}` | **Phase 3**: UI pollt regelmäßig, holt nur noch nicht bekannte Updates |
| `geotagger_load_photos(paths)` | `{ok, photos}` | Sync-Load (Fallback) — blockiert bis alles fertig |
| `geotagger_load_photos_from_folder(folder)` | wie `register_photos` | Findet JPG/RAW automatisch im Ordner, geht direkt in Lazy-Pfad |
| `geotagger_match(offset_s, max_gap_s)` | `{ok, matches: [{path, name, lat, lon, alt, track_index, time_delta_s, in_range, ...}]}` | Berechnet Marker-Positionen |
| `geotagger_compute_offset_from_reference(photo_path, ref_lat, ref_lon)` | `{ok, offset_seconds, human}` | User-Klick auf Karte → Sekunden-Offset |
| `geotagger_write(matches, make_backup=True)` | `{ok, written, skipped, errors, backup_path}` | EXIF-Schreibvorgang mit optionalem ZIP-Backup (Sync-Legacy) |
| `geotagger_start_write(matches, make_backup, overwrite_existing, adjust_photo_time, offset_seconds)` | `{ok, total, skipped_existing}` | **Async-Write** (Background-Worker, UI pollt `geotagger_write_status`). Filtert `matches`, setzt `_write_state["from_drops"]` wenn Pfade unter `DROPS_DIR`. Ausführliches Logging nach `logs/app.log` (v0.9.152). |
| **`geotagger_export_tagged(items, dest_folder)`** | `{ok, exported, skipped, errors, dest}` | **v0.9.152**: Kopiert getaggte Drag&Drop-Kopien (`items=[{src,name}]`) unter Original-Namen nach `dest_folder` (`shutil.copy2`). Nötig weil gedroppte Fotos in `_drops/` getaggt werden, nicht in den Originalen. |
| **`geotagger_remove_photos(paths)`** | `{ok}` | **v0.9.164**: Entfernt Fotos aus dem Server-State (`_gtg_photos`). Datei bleibt unangetastet. |
| **`geotagger_track_point_at(lon, lat)`** | `{ok, lat, lon, ele, time, dist_m}` | **v0.9.163/166/167**: Nächster Punkt **auf der gezeichneten Track-Linie** zu einer Karten-Position. Projiziert auf das nächste Segment (Lotfußpunkt, **nicht** nur nächster Vertex — v0.9.167), interpoliert Höhe/Zeit. Genutzt für Track-Klick-Info **und** „Auf Track einrasten" beim manuellen Platzieren. Projiziert auf `_gtg_display` (= die downsampled Linie, die auch gezeichnet wird), damit Pin == sichtbare Linie. |
| **`geotagger_photo_exif(path)`** | `{ok, key:{camera,lens,focal,focal35,iso,shutter,aperture,exposure_comp,flash}, all:{Tag:Wert,…}, readonly:[Tag,…]}` | **v0.9.341/343**: Volle EXIF eines Fotos für das Vorschau-Panel (Tabs Info/EXIF). Wrappt `core/exif.read_photo_details()` — **ein** ExifTool-Read (`read_tags_json(path, [], numeric=False)` = alle Tags, human-readable). `key` mappt die wichtigsten Felder (Make+Model → camera, LensModel/LensID/…, FocalLength + FocalLengthIn35mmFormat, ISO, ExposureTime, FNumber → `f/…`); `all` = alle Tags minus Binär-/Vorschaubild-Tags (`_PHOTO_BINARY_TAGS` + Wert-Länge>220 / „binary data"). `readonly` (v0.9.343) = Tags die nicht editierbar sind (`exif_tag_writable()` False). Frontend (`module.js`): `_gtExif`-Map cacht pro Pfad, `showPhotoPopup` → `_gtRenderExif`/`_gtFetchExif`, Tabs via `_gtSetPvTab` (`.gt-pv-tab[data-pvtab]`). |
| **`geotagger_write_exif_tag(path, tag, value)`** | `{ok, key, all, readonly}` oder `{ok:false, error}` | **v0.9.343**: Editiert EIN EXIF-Feld sofort (Einzelschreibung; seit v0.9.344 nutzt das Frontend stattdessen den gesammelten Pfad — Bridge bleibt für Einzelnutzung erhalten). Wrappt `core/exif.write_exif_tag()` (`exiftool -overwrite_original -{tag}={value}`; leerer Wert löscht; `_EXIF_TAG_READONLY`-Guard). |
| **Geotagger globale Felder (v0.9.346)** | — | Profil in Settings `geotagger_global_exif` (logische Keys: artist/copyright/usage/credit/source/website/email/keywords). Frontend `_GT_GLOBAL_FIELDS` mappt jeden Key auf mehrere ExifTool-Tags (z.B. artist→`Artist`+`XMP-dc:Creator`+`IPTC:By-line`). `_gtOpenGlobalFields()`-Modal (persistiert via `saveSettings({geotagger_global_exif}, {immediate})`), `_gtGlobalTags()` expandiert zu `{tag:value}`, `_gtGlobalTargetPhotos()` = `photos` mit Häkchen (`_gtPhotoChecked`) + im Filter (`_gtPhotoInFilter`). Im `gt-write`-Handler werden die globalen Tags in `exifEdits[path]` **gemergt** (Pro-Foto-Edit gewinnt) → derselbe Phase-C-Schreibpfad + Backup. `_gtRefreshWriteBtn` aktiviert den Button auch bei nur-globalen Feldern. Kein neuer Backend-Param nötig. |
| **`geotagger_start_write(matches, …, exif_edits)`** | `{ok, total, skipped_existing}` | **v0.9.344**: `exif_edits` = `{path: {tag: value}}` — gesammelte EXIF-Feld-Edits aus dem EXIF-Tab (seit v0.9.346 inkl. eingemergter globaler Felder). Werden im selben Schreibvorgang ins Foto geschrieben: **Backup-Pfade = Vereinigung** aus GPS-Fotos (`to_write`) + EXIF-editierten Fotos; `total = len(to_write) + len(ee_paths)`; läuft auch, wenn `to_write` leer ist (reine EXIF-Edits). Worker-**Phase C** (`_write_worker_run`) schreibt pro Pfad jedes Tag via `cexif.write_exif_tag`. Frontend: `_gtExifEdits`-Map (path→Map(tag→val)), Inline-Edit `_gtBeginExifEdit` setzt nur den Pending-State (gelb, `.gt-pending`, Hinweis-/„verwerfen"-Zeile), `gt-write`-Handler sammelt + reicht `exif_edits` durch, `_gtRefreshWriteBtn` aktiviert den Button auch bei reinen EXIF-Edits, nach erfolgreichem Write `_gtExifEdits`/`_gtExif` geleert. |

**Geotagger Auto-Tag / Bilderkennung (v0.9.349, nur macOS):** `core/autotag.py` nutzt **Apple Vision** (PyObjC: `import Vision` + `Foundation`, lazy & guarded) → `VNImageRequestHandler(URL)` + `VNClassifyImageRequest` liefert Szenen/Objekt-Labels. `is_available()` = darwin + Import ok (sonst False → UI blendet Button aus). `suggest_keywords(path, max_tags, min_conf, lang)`: Labels ≥ Konfidenz, Denylist (`_SKIP` generische Tags), DE-Übersetzung (`_DE`-Map, sonst bereinigtes Englisch). Bridge: `autotag_available`, `geotagger_autotag_start(paths)` (Thread-Worker `_autotag_worker_run` → `self._autotag_state.results` path→[kw]), `…_status`, `…_cancel`. Frontend: Button `#gt-autotag` (nur sichtbar wenn `autotag_available()`), `_gtRunAutotag` (Progress-Poll) → `_gtAutotagApply` legt Keywords als **ausstehende EXIF-Edits** (`_gtExifEdits[path]["Keywords"]`) ab → normaler Schreibpfad (Phase C + Backup). **PyInstaller:** `Vision` in den darwin-`hiddenimports` der Spec (lazy-Import würde sonst nicht gebündelt). Cross-Platform: Win/Linux ohne Feature (kein Bundling, Apple Vision ist OS-eigen).

**Geotagger Pin-Spiderfy (v0.9.347):** Übereinanderliegende Foto-Marker. `_gtMarkersNear(mk)` sammelt alle `markers` deren `map.project(lngLat)` ≤16px vom geklickten Pin liegt. Bei ≥2 → `_gtSpiderfy(group)`: pro Marker `setOffset([cos·R, sin·R])` (R=`min(78, 32+n·7)`, echte lngLat unverändert) + Leitlinien als GeoJSON-Source `gt-spider`/Layer `gt-spider-lines` (center→unproject(center+offset)). `_gtUnspiderfy` setzt Offsets auf 0 zurück + leert die Source. Marker-Click: aufgefächert → select+collapse; Stapel → spiderfy; einzeln → select. Collapse-Trigger: `onMapClick` (Leer-Klick), `map.on("movestart"/"zoomstart")`, jeder `redrawMarkers` (neue Marker-Objekte). CSS `.photo-marker.gt-spidered`.

**Geotagger-Spezial (v0.9.163–168):**
- **0/0-GPS verwerfen (v0.9.165):** `core/exif.py` `read_gps()` filtert lat≈lon≈0 („Null-Island") via `_gps_is_meaningful()` raus — sonst gälten leere GPS-Blöcke fälschlich als „hat schon GPS". Zentral, greift in allen Format-Pfaden (JPEG/TIFF/RAW/HEIC/Video).
- **Manuelles Platzieren (v0.9.166):** Frontend-only Pointer-Drag aus der Liste auf die Karte (`modules/geotagger/ui/module.js`, `_gtManual` Map path→{lat,lon,alt}, `_gtPlacePhoto`, `_gtMergeManual` re-merged nach jedem `updateMatches`). Snap-Toggle `#gt-snap-track` + ⌘ (`_gtSnapWanted(metaKey)`). Manuelle Matches: `in_range=true, manual=true` → in `_gtMatchTaggable` immer taggbar. Nur in-Memory (kein Persist über Tab-Wechsel).
- **Dynamische Linien-Dichte (v0.9.168):** `geotagger_load_gpx` downsampelt auf `ceil(km)*50` Punkte (statt fix 800), Cap 100 000 (reine Notbremse). `_gtg_display` hält genau diese Punkte; Snap projiziert darauf.

**Lazy-Loading Architektur (v0.1.1+):**
1. UI ruft `register_photos(paths)` → Python sammelt Basis-Info (Pfad, Name, RAW-Ja/Nein) und startet Background-Thread → returns sofort
2. Worker-Thread arbeitet Liste ab, schreibt fertige Daten in `_thumb_queue_ready` (Lock-geschützt) und führt `_thumb_progress` mit
3. UI pollt alle 250 ms `poll_thumbs(known)` mit Pfaden die schon eingerendert sind → Backend liefert nur die Deltas → UI updated Tiles incremental
4. Tiles starten als **Skelett** (Shimmer-Animation), bekommen Thumbnail eingeblendet wenn Worker fertig ist
5. Match-Recompute wird automatisch getriggert wenn Worker neue EXIF-Zeiten reingeschoben hat

**Cancel-Mechanismus:** neuer `register_photos`-Call setzt `_thumb_progress["running"] = False` → Worker prüft das pro Foto und beendet sich.

### Settings

| Methode | Returns | Zweck |
|---------|---------|-------|
| `settings_get()` | dict | Vollständige Settings (mit Defaults aufgefüllt) |
| `settings_set(patch)` | `{ok, settings}` | Tiefes Merge in `settings.json`. Patch kann z.B. `{"animator": {"pitch": 30}}` sein |
| `settings_reset_module(slug)` | `{ok, settings}` | Setzt EIN Modul auf DEFAULT_SETTINGS zurück. Wird aktuell nicht vom UI gerufen (Workspace-Clear-Button macht das nicht — der cleart nur Daten). Bleibt als Endpoint für eine spätere „Settings-Reset"-Funktion. |

**Storage:** `~/Library/Application Support/Reisezoom GPS Studio/settings.json`
**Default-Schema:** siehe `DEFAULT_SETTINGS` in `app.py`. Neue Keys werden bei Update automatisch gemerged (User-Settings überschreiben Defaults).
**Atomares Schreiben:** Schreibvorgang via `settings.json.tmp` + `os.rename` → kein korruptes File bei Crash.
**UI-Helper:** `bindSetting(elementId, section, key, opts?)` in `ui/js/util.js` bindet ein Form-Element bidirectional an einen Settings-Pfad (lädt initial, speichert bei `input`/`change` mit 200 ms Debounce).

### Drag & Drop

| Methode | Returns | Zweck |
|---------|---------|-------|
| `drop_session_start()` | `{ok, session_id, dir}` | Legt `_drops/<session>/` an |
| `drop_save_file(session_id, name, b64_content)` | `{ok, path, size}` | Speichert eine base64-codierte Binärdatei in die Session |
| `drop_save_text_file(session_id, name, content)` | `{ok, path, size}` | Speichert Plain-Text (kein base64) — für GPX |
| `list_jpegs_in_folder(folder)` | `{ok, files}` | Hilfsfunktion: alle JPGs in einem Ordner |
| **`consume_drop_paths()`** | `{ok, paths: {basename→fullpath}, count}` | **v0.9.153**: Liefert die echten Original-Pfade des letzten Drops (aus pywebviews `webview.dom._dnd_state['paths']`) und **leert** den Puffer dabei. Race-frei (Cocoa füllt `_dnd_state` synchron *vor* dem JS-Drop-Event). Pro Drop **genau einmal** aufrufen. Bei Fehler → `{ok:False, paths:{}}` → UI fällt auf base64-Kopie zurück. |

**v0.9.153 — Native Drop-Pfade (die echte Lösung):** pywebview 6.2.1 erfasst beim Drop nativ den vollständigen Pfad in `webview.dom._dnd_state['paths']` (Liste von `(name, fullpath)`-Tupeln), **sobald mindestens ein** Python-Drop-Listener registriert ist (`_dnd_state['num_listeners'] > 0`). Alle vier Backends implementieren das (cocoa/edgechromium/gtk/qt). Mechanik:
1. `_enable_native_drop()` (in `main()`, beim `_on_loaded`) registriert **genau einen** No-op-`DOMEventHandler` auf `win.dom.document.events.drop`. Allein das Registrieren aktiviert die native Erfassung app-weit (`num_listeners`++). Wir nutzen **keinen** echten pywebview-Drop-Handler, weil die bestehenden JS-Dropzones `e.stopPropagation()` rufen → ein document-Level-Handler würde nicht feuern.
2. JS ruft pro Drop einmal `consumeNativeDropMap()` (`util.js`) → `consume_drop_paths()` → bekommt `{basename → fullpath}` und reichert die gesammelten Files mit `nativePath` an.
3. Wo jede Datei einen `nativePath` hat, wird **nicht kopiert** — der Original-Pfad geht direkt in den Load-Pfad. Geotagger taggt damit **in-place**.

**Warum war es früher umständlich?** Vor v0.9.153 (bzw. als Fallback heute) bekommt JS vom WKWebView nur `File`-Objekte ohne `.path`. Fallback-Weg: JS liest mit `FileReader` (Text für GPX, base64 für JPGs), schickt durch die Bridge, Python schreibt in `_drops/<session>/<name>`. Greift, wenn `consume_drop_paths()` leer zurückkommt (altes OS, Ordner-Drop).

**Ordner-Traversierung:** `webkitGetAsEntry()` funktioniert in WKWebView und liefert `FileSystemDirectoryEntry`. `collectFilesFromItems()` in `util.js` traversiert rekursiv und liefert eine flache Liste `[{file, relPath}, ...]`. Slashes im `relPath` werden beim Speichern zu `_` (flat layout in `_drops/`).

**Wo `consume_drop_paths()` aufgerufen wird (je genau 1× pro Drop):** zentral in `setupDropZone` (`util.js`) + je einmal in den drei Custom-Handlern: `gpx-bar.js` (GPX-Drop), `animator/module.js` (Foto-Drop ~Z.4699), `tourmap/module.js` (Spiegelung). Doppel-Consume = Datenverlust (Puffer wird geleert) → niemals zweimal pro Drop.

**Synth-Fallback (Bonus-Fix):** Wenn die WebView ausnahmsweise **gar keine** `File`-Objekte liefert (sporadischer macOS-WKWebView-Bug „Drop enthielt keine Dateien"), rekonstruiert die UI den Import aus den nativen Pfaden allein. Damit ist auch dieser alte Bug entschärft.

**⚠️ Geotagging-Fallstrick — Historie (v0.9.152, jetzt gelöst):** Vor der nativen Lösung landeten gedroppte Fotos als **Kopien** in `_drops/`, `write_gps` taggte diese Kopien statt der Originale → sah aus wie „GPS wird nicht geschrieben". v0.9.152-Workaround: `_write_worker_run` setzt `_write_state["from_drops"]=True` und bietet im Modal **„Getaggte Fotos speichern …"** (`geotagger_export_tagged(items, dest_folder)`, `shutil.copy2`). Seit v0.9.153 greift dieser Pfad nur noch im seltenen Fallback (kein nativer Pfad); der Normalfall taggt in-place und `from_drops` bleibt False (native Pfade liegen nicht unter `DROPS_DIR`), der Export-Button erscheint also korrekterweise nicht.

**State-Management:**
- `_gtg_track`, `_gtg_stats`, `_gtg_photos` werden im `Api`-Objekt gehalten.
- Wenn die App geschlossen wird: weg. Speicherung im Filesystem nicht implementiert (MVP).
- `_gtg_photos` ist Liste von dicts (mit `thumb`-base64 — kann ~10 KB pro Foto sein, bei 500 Fotos = 5 MB im Speicher → ok).

---

## 5 · Frontend-Architektur

### Undo/Redo-System (seit v0.9.66/67)

**Generischer Controller** in `ui/js/util.js`:

```js
window.createUndoController({
  snapshot: () => ({...currentState}),
  apply:    (state) => { /* state zurückschreiben + DOM nachziehen */ },
  toast:    (msg)   => toast(msg, "info", 1000),  // optional
});
```

- **Stack-Größe:** 50 Schritte (Standard für Creative-Tools — Photoshop-Default).
- **Throttle:** 800 ms — verhindert dass Drag-Operationen (Slider, Trim-Handle) bei jedem Frame einen Snapshot pushen. Der erste Mutations-Frame in einer Drag-Sequenz erzeugt den „Vorher"-State, die folgenden werden geschluckt.
- **Reentrancy-Guard:** während `apply()` werden `push()`-Calls ignoriert. Wichtig, weil `apply()` selbst input-Events dispatched (z.B. um Slider-Werte zu synchronisieren) — sonst würde der Generic-Listener einen Push-Loop auslösen.
- **`force: true`-Option** für discrete Aktionen (KF-Snapshot, Delete, Checkbox-Click), die den Throttle umgehen.

**Modul-Registry:** `window.__rzUndoControllers = { animator, tourmap, geotagger }`. Jedes Modul registriert seinen Controller beim Mount. Seit 15.09.2026: auch `reiseroute`, `webkarte`, `heightanim`, `gpxinspect`, `library`. Die ⌘Z-Weiche (`_rzActiveModuleForUndo`) erkennt Animator/Tour-Map/Reiseroute **nicht** am Panel (alle drei nutzen `#anim-panel`), sondern an `activeMod`; `mountAnimator` meldet seinen Controller beim Abbau wieder ab (sonst drehte ⌘Z Einstellungen eines geschlossenen Moduls zurück — Wächter `tests/test_undo_routing_modi.py`). `undo()`/`redo()` überspringen Einträge, die dem aktuellen Stand gleichen (Doppel-Push, `tests/test_undo_doppelpush.py`).

**Globaler Keyboard-Listener** in `util.js` (capture-phase, damit Slider-Inputs den Shortcut nicht abfangen) routet `Cmd/Ctrl+Z` / `Cmd/Ctrl+Shift+Z` / `Ctrl+Y` zum aktuell sichtbaren Modul-Panel (Lookup via `offsetParent` auf `anim-panel` / `tmap-panel` / `gt-panel`).

**Stack-Reset bei Projekt-Wechsel:** Jedes Modul hookt sein eigenes `_animOnProjectChanged` / `_tmapOnProjectChanged` / `_geotaggerOnProjectChanged` und ruft `ctrl.reset()`. Damit: kein Undo über Projekt-Grenzen hinweg.

**Hook-Strategien:**

- **Animator** (KF-zentrische Mutationen): gezielte `_animPushUndo("label")`-Calls am Anfang jeder Mutationsfunktion (`snapshotKeyframe`, `deleteKeyframe`, `moveEvent`, `updateKeyframeFields`, …) + auf Trim-Drag-Callback + auf Slider-Input von intro/dur/hold + auf Master-Toggle-Change.
- **Tour-Map** + **Geotagger** (settings-zentrisch): generischer Event-Listener auf `#tmap-panel` / `#gt-panel` (`input` + `change`) → ruft `push()` für jedes Form-Element. Throttle für Slider/Range, `force` für Checkbox/Select/Radio/Color.

**Was NICHT undoable ist:**
- GPS-Schreibvorgänge in Foto-Dateien (destruktiv → würde Backup der EXIF-Daten brauchen, siehe Marc-Choice v0.9.67).
- Render-Ausgaben (das Video/PNG selbst — der User kann es löschen, nicht „rückgängig").
- Projekt-Anlegen/-Löschen (gehört zum Projekt-Lifecycle, nicht zum Editier-Workflow).

### Modul-Lifecycle

Module registrieren sich selbst über `window.RZGPS_MODULES`:
```js
// modules/<slug>/ui/module.js
(window.RZGPS_MODULES = window.RZGPS_MODULES || {}).animator = {
  manifest: { slug: "animator", name: "Animator", icon: "▶",
              description: "...", sort_order: 10 },
  mount: function (body, headerActions) {
    body.innerHTML = "...";
    // Listener binden, Map initialisieren, etc.
    return () => { /* Cleanup: Map.remove(), Timer abräumen, ... */ };
  },
};
```

`ui/js/app.js` baut beim Start die Top-Bar-Tabs aus diesen Manifests (sortiert
nach `sort_order`) und mountet das aktive Modul beim Tab-Klick. Aktives Modul
wird in den Settings persistiert (`settings.active_module`).

**Vorbereitung für späteres "split into apps":** Wenn jedes Modul später als
eigenständige `.app` ausgeliefert werden soll, kommt nur ein dünner App-Frame
dazu der `window.RZGPS_MODULES[<slug>]` lädt und sofort `mount()`-aufruft.
Der Modul-Code bleibt identisch.

### Kartenanbieter zur Auswahl — `core/mapstyles.py`, `core/tileproxy.py` (v0.9.651)

**Anlass:** Mapbox Product Terms §1.7 verbieten Videos mit Mapbox-Kartenmaterial
ohne gekaufte Videorechte. Die App bietet seitdem vier weitere Quellen an; die
Stilliste ist EINE Datei für alle sieben Kartenflächen.

**Single Source of Truth: `core/mapstyles.py`**
- `STYLES` — je Stil `key`, `provider` (gov | ofm | osm | maptiler | mapbox),
  `kind` (gov | raster | vector), `terrain` (aws | maptiler | mapbox), `group`.
- `ORTHO_REGIONS` — staatliche Orthofotos: `bbox`, `tiles` (XYZ/WMTS) ODER
  `wms` {base, layers, format}, `maxzoom`, `attribution`, optional `scheme: tms`.
- `TERRAIN` — raster-dem-Quellen; das Gelände hängt am Stil (nie Mapbox-DEM
  unter einem Nicht-Mapbox-Stil).
- `resolve(key, mapbox_token, maptiler_key, bbox, want_terrain, proxy_base)` →
  `{key, engine, style, terrain, attribution, region, notes, badge, video_ok}`.
  Ausweichkette: Mapbox/MapTiler ohne Schlüssel → `free_satellite`; keine
  Abdeckung → `ofm_liberty`. Nie abbrechen, immer Vermerk.
- `region_stack(bbox)` — ALLE Regionen, deren Rechteck den Track enthält
  (höchstens vier), kleinste Fläche oben, als PNG mit Alpha übereinander —
  auch über Ländergrenzen (03.09.2026, Seebensee: Bayern allein liefert
  außerhalb Bayerns weiße JPEG-Kacheln; als PNG mit Alpha scheint Österreich
  durch). XYZ-Dienste ohne Alpha-Variante (basemap.at) liegen ohnehin unten.
- `catalog_for_ui()` — alles fürs Frontend (ohne Schlüsselwerte; die ergänzt
  `Api.map_catalog`).

**Frontend-Spiegel: `ui/js/util.js`** — `resolveMapStyle()` rechnet mit den
Katalogdaten dieselbe Logik (bei Änderung BEIDE pflegen; Vermerk-Codes
`no_mapbox_token | no_maptiler_key | no_coverage`). `createMap({styleKey, bbox,
terrain})` wählt die Engine: Mapbox-Stile → Mapbox GL JS, alles andere →
MapLibre GL JS (Lizenz: Mapbox GL JS nicht mit fremden Kacheln). Ein
Stilwechsel über die Engine-Grenze liefert `needsRemount` → `window.remountActiveModule()`.
`attachMapStyleControl()` ist der kleine Schalter über Inspektor/Geotagger/
Archiv (Einstellung je Modul: `gpxinspect.map_style`, `geotagger_map.map_style`,
`library.map_style`). Animator/Tour-Map nutzen weiter `map_style` im Projekt.

**Render: `core/animator.py`** — `_make_html` ruft `mapstyles.resolve()`,
setzt `cfg.map_engine`/`cfg.map_spec`; `_maplibre_gl_head()` bettet die
Bibliothek aus `ui/vendor` ein. `line-z-offset` nur noch über `_zoff_on(cfg)`
(Mapbox-only-Eigenschaft; MapLibre drapiert Linien selbst). Die Nennung wird
mit `AttributionControl({compact:false})` nie eingeklappt.

**Kachel-Weiche: `core/tileproxy.py`** — der lokale Media-Server (app.py,
`_MediaRequestHandler._serve_tile`) beantwortet `/tile/<region>/<z>/<x>/<y>[?t=1]`:
holt beim Landesdienst (XYZ/TMS/WMS-bbox), speichert in `_tilecache`
(App-Support; Grenze `tile_cache_mb`, älteste zuerst), antwortet mit
`Access-Control-Allow-Origin: *`. Nötig, weil SH/ST/SN kein CORS senden und
WebGL-Karten Kacheln per fetch() laden. Vorschau UND Render (via
`cfg.tile_proxy_base`) laufen darüber; ohne Server (Tests) gehen die URLs
direkt zum Dienst und `_install_tile_cache()` (Playwright-Route) übernimmt
Zwischenspeicher + CORS im Render.

**Kachel-Nachbearbeitung in der Weiche (04.09.2026):** `tileproxy.fetch_tile`
hat je Region zwei optionale Schritte: `scale_z` (WMS in `oversample_factor()`-
facher Größe anfordern, `downscale_tile()` auf 512 px — PNOA/Sachsen-Anhalt
wechseln sonst das Mosaik unterhalb z14) und `sea_mask` (`apply_sea_mask()`:
Alpha 0, wo die UNgeklemmte Terrarium-z10-Kachel < −3 m meldet; Cache-
Schlüssel `#sea1`). Die Playwright-Route des Renders ohne Weiche macht nur das
Oversampling (`wms_oversample_url`), nicht die Meer-Maske — die App rendert
immer über die Weiche. Terrarium-Tiefen gibt es nur bis z10; darüber ist das
Meer 0 m und küstennah oft +20 m „Land" (SRTM) — deshalb bleibt PNOAs dunkler
Küstenstreifen (0–2 km) stehen, aber auf allen Zoomstufen gleich.

**Beschriftungs-Overlay über Orthofotos (04.09.2026):** `mapstyles.add_label_overlay()`
hängt an gov-Stile die OpenFreeMap-Vektor-Ebenen (Quelle `openmaptiles`, glyphs,
sprite) aus `ui/vendor/ofm-liberty-overlay.json` (Schnappschuss via
`scripts/update_ofm_overlay.py`, Ebenen-IDs `rz-ov-<gruppe>-…`, Gruppen
`LABEL_GROUPS`). `resolve(labels=…)` / JS `resolveMapStyle(key, bbox, terrain, labels)`;
Animator/Tour-Map geben ihre fünf Schalter als `labels` mit, andere Module nichts.
Die Heuristik in `applyHideLabels` (Vorschau) und `hide_labels_block` (Render)
schaltet Overlay-Ebenen über das Präfix, Mapbox-Ebenen weiter über Namen.

**Gelände-Klemme (03.09.2026):** Die AWS-Terrarium-Kacheln enthalten
Meerestiefen — an jeder Küste stand eine dunkle Klippe bis zum Meeresgrund
(Masca). `tileproxy.clamp_terrarium()` setzt alle Pixel mit R < 128 (Höhe
< 0 m) auf (128,0,0) = 0 m. Vorschau: `terrain_source(..., proxy_base)` und
`catalog_for_ui()` leiten `aws` auf `/tile/terrain-aws/{z}/{x}/{y}` um. Render
ohne Weiche: die Playwright-Route klemmt bei `is_terrarium_url()`. Beide Wege
speichern unter `url + "#clamp0"` — alte ungeklemmte Kacheln bleiben
unbenutzt liegen, bis der Speicher sie verdrängt.

**Standbild-Warten (03.09.2026):** `render_frame()` wartet nach `waitForRender`
wie das Video gezielt nach (bis 6 × 2 s), solange `map.areTilesLoaded()` nein
sagt — WMS-Dienste brauchen bei 60+ Kacheln länger als der 5-s-Deckel.

**Handkamera ohne Keyframes (05.09.2026):** `_manualCam` (module.js) wird im
`moveend` mit Nutzer-Geste (`_kameraGehoertNutzer`) gemerkt, wenn
`getRawTimelineEvents()` leer ist, und je Projekt als `manual_cam` gespeichert
(app.py: projekt-eigen, nicht in den Standardwerten). Wirkung: Probelauf
(`_runFitCam`/`_runStaticBase`/`_curZoom`/jumpArgs pitch+bearing), Scrub
(`easeArgs`), Render-Payload (`override_center`, `override_zoom` = Zoom +
correctedZoom-Delta, `pitch`, `bearing`, `rotation: 0`). Der Render nutzt
override_* für den Map-Init (`override_zoom − log2(dsf)`), die Klassik-Kamera
läuft danach über die zwei impliziten Zoom-Keyframes. Aufheben: „⤢ Anpassen",
Zoom-Stufe-Slider, Projektwechsel (`_animOnProjectChanged`), Keyframes.
Restabweichung Vorschau↔Video im steilen Gelände (Mittelpunkt-Höhe) bleibt
wie bei Befund #6 des Audits.

**Zoom-Stufung des Satellit-Stapels (05.09.2026, Marc: „bei solchen
Zoomstufen nur der Fallback, überall"; 06.09.2026 eine Stufe später, Marc: „warum
schaltet er so früh aufs Luftbild" — Sentinel 10 m/px reicht bis ~4K-Zoom 13, und die
Gelände-Kachelnaht flimmert mit halbtransparentem Luftbild 3× stärker):**
`ORTHO_FADE_FROM = 12`, `ORTHO_FADE_TO = 13.5` (mapstyles) — Landes-Ebenen
  29.10.2026: `ortho_fade(stack, bbox)` → `ORTHO_FADE_FRUEH` (10, 11,5), wenn `ortho_frueh`: genau ein Dienst im Stapel, sein Rechteck enthält die Tour + `ORTHO_FRUEH_RAND_KM` (25 km), kein anderer nutzbarer Dienst reicht hinein. `stack_style(…, fade=)`, `stack_leaflet(…, bbox=)`; JS-Spiegel `rzOrthoFade` (util.js, Katalog `ortho_fade_frueh` / `ortho_frueh_rand_km`) → `_stackStyle(stack, ortho, fadeZ)`. Masca-Startbild Zoom 12,47: Kantenmaß 8,1 → 19,1. Test `test_luftbild_frueh` (inkl. JS = Python).
`rz-raster-<id>` haben `minzoom 12` und
`raster-opacity` als Zoom-Rampe 12→0 … 13.5→1; darunter zeigt der Stapel nur
`rz-base` + `rz-raster-sentinel`. Sentinel trägt KEINE Luftbild-Optik (rz-
mapadjust.js überspringt die Ebene; im Python-Stil kein Paint). JS-Spiegel in
`_stackStyle` über `mapCatalog().ortho_fade`; Leaflet-Stapel `min = 12`.
Grund: Teneriffa-Schwarm bei Zoom 9 — PNOA liefert dort nur Teilflächen (harte
Naht), und die Optik-Regler färbten Sentinels Meer schwarz.

**Sentinel-2-Zwischenlage (05.09.2026):** `mapstyles.SENTINEL_LAYER` (EOX
s2cloudless_3857, Jahrgang 2016 = CC BY-SA; 2018+ wären CC BY-NC-SA!) liegt in
`stack_style` als `rz-raster-sentinel` über `rz-base` und unter den Landes-
diensten; JS-Spiegel `_stackStyle` (util.js) über `mapCatalog().sentinel_layer`.
`resolve()`/`resolveMapStyle()` weichen ohne Region NICHT mehr auf
ofm_liberty aus — der Stapel bleibt (Vermerk `no_coverage`, Banner-Text
„gezeigt wird Sentinel-2"). Leaflet: `stack_leaflet` liefert
`[base, sentinel, …]`, leerer Stapel = `[base, sentinel]`; die Luftbild-Optik
wirkt auch auf Sentinel (`rz-raster*`-Präfix / kein `base`-Flag). Wächter:
`tests/test_sentinel_stack.py`.

**ProRes 422 HQ (05.09.2026):** Codec `prores422` (Einstellungen → Video-Codec):
`prores_ks -profile:v 3 -pix_fmt yuv422p10le`, .mov, in beiden Render-Pfaden;
`needs_mov` und `needsMov` prüfen jetzt `startsWith("prores")`.

**WYSIWYG-Zoomverschiebung (05.09.2026, Audit):** `rzScaleMapLabels(map, k)`
(util.js) skaliert nicht mehr nur `text-size`/`icon-size` um k, sondern
verschiebt für ALLE Karten-Ebenen (außer eigenen: preview-/track/anim-/rz-…)
`minzoom`/`maxzoom` um c = log2(1/k) nach unten (`setLayerZoomRange`) und
ebenso die Zoom-Stützstellen in `interpolate`/`step`-Ausdrücken mit
`["zoom"]`-Eingang sowie in Legacy-`stops`. Grund: Vorschau-Zoom = Video-Zoom
− c (Canvas 818 CSS-px vs. 1920), Ebenen mit `minzoom 15` (POI-Symbole der
Beschriftungs-Ebene) fehlten in der Vorschau bei 14.8, im Video bei 16.0 waren
sie da. Originale je Ebene in `map.__rzLabelOrig[id] = {mz, xz, ts, is}`,
Reset bei `style.load`. Messung: AUDIT-01 bei 50 % — POI-Ebene `poi_r1`
minzoom 15 → 13.9 in der Vorschau, sichtbar wie im Schnappschuss.

**Pisten & Lifte (28.11.2026):** `core/pisten.py` holt Pisten (`piste:type`, Schwierigkeit `piste:difficulty`) und Lifte
(`aerialway`) aus OpenStreetMap über Overpass (Server-Liste aus `core/highlights.OVERPASS_SERVER`, eigene Schleife —
die Ortsdaten-Abkürzung von `_http_overpass` kennt keine Pisten). Abgefragt wird ein Raster aus 0,1°-Feldern, die der
Track samt 0,02° Rand berührt (`felder_fuer`), alle fehlenden in **einer** Abfrage; das Ergebnis wird je Feld in
`APP_SUPPORT/pisten_cache/feld_<lat>_<lon>.json` abgelegt (30 Tage, `VERSION` im Format). Mehr als `MAX_FELDER` (40)
= Reise → abgelehnt (`fehler: zu_gross`). Overpass fällt aus → abgelaufene Felder statt nichts, sonst `fehlend`.
Flächenpisten (`area=yes`, geschlossen) werden Polygone, Multipolygon-Relationen fallen weg, Routen-Relationen geben
ihre Tags an die Mitglieder. Brücke `Api.pisten_laden(coords)`. Frontend (`modules/animator/ui/module.js`, Abschnitt
„Pisten & Lifte“): Schalter `#anim-mc-pisten` ↔ `animator.pisten_lifte`, GeoJSON-Quelle `rz-pisten-src`, Ebenen
`rz-pisten-flaeche|saum|linie|lift-saum|lift` vor `preview-ghost` (unter dem Track), nach jedem Stilwechsel neu
(`rebuildPreviewLayers`), Daten je Track einmal (`_pistenDaten`, Schlüssel aus Punktzahl + Anfang/Ende). Skitour
(`_gpxStats.activity === "ski"`) → einmal je Projekt an (`pisten_auto`); dazu `_skiAuto`: Laufpunkt `marker_dot_style: "ski"`, `marker_dot_fz_stil: "3d"`, bei 3D-Röhre Kopf „punkt“, Merker `marker_dot_ski_auto` (wie `_drohneAuto`), ein gemeinsamer Toast. Szene-Render: `window.__rzPistenWarte` im
Warteblock von `core/szene.py` (erstes Bild wartet bis 60 s auf die Daten). Nennung: GeoJSON-Attribution
„Pisten © OpenStreetMap“, im Kurzmodus `osm`. Fremde Pistenkacheln scheiden aus: OpenSnowMap verbietet Massenabrufe
durch Apps, OpenSkiMap die direkte Nutzung seiner Vektorkacheln; OpenMapTiles (Grundkarte) hat keine Pisten.
Tests: `tests/test_pisten.py` (ohne Netz), `tests/test_pisten_ui.py` (WebKit, feste Testdaten im Speicher).

**Winter-Luftbild — Schnee ab Höhe (28.11.2026):** `core/schnee.py` rechnet je Luftbild-Kachel in der Weiche: Parameter
`w=<m>` an der Kachel-Adresse (`tileproxy.schnee_aus_pfad`, `fetch_tile_farbe(..., schnee=)`; eigener Zwischenspeicher-
Eintrag `:w<m><VERSION>`, Schnee VOR Farbkorrektur/Schärfe). Höhe aus AWS-Terrarium derselben Kachel (ab z15 aus der
Elternkachel geschnitten). Formel `rechnen()`: Höhenanteil smoothstep(Grenze±150 m), Fels 1−smoothstep(38°, 58°),
Wald = dunkel (Kasten-Mittel L 0,34→0,20) × körnig (örtliche Streuung 0,025→0,06), Schneefarbe nach Luftbild-Helligkeit
zwischen Schatten (0,60/0,66/0,78) und Licht (0,97/0,97/0,99), Wald entsättigt statt weiß, unterhalb Winterwiese
(55 % Farbe, ×0,97/0,99/1,03, Anteil 0,7). Kastenfilter über Summen mit gespiegeltem Rand (sonst Kachelkanten), kein
scipy. Adressen: `mapstyles.ortho_schnee/mit_schnee` ↔ `util.js rzOrthoSchnee/rzMitSchnee` (stack_style auf allen
`rz-raster*` inkl. Sentinel), live über `rz-mapadjust.js` (setTiles). Animator: `#anim-mc-schnee` ↔
`animator.winter_schnee`, `#anim-schnee-m` ↔ `winter_schnee_m`, `_currentOrtho().schnee`; klassischer Render
`AnimatorConfig.ortho_schnee` / Parameter `ortho_schnee`. Skitour: `_schneeAuto` (Grenze = floor((ele_min−200)/50)·50,
Merker `schnee_auto`), ein gemeinsamer Toast mit Pisten und Skifahrer (`_skiAuto(path, mitPisten, schneeM)`).
Tests: `tests/test_schnee.py`, Schnee-Teil in `tests/test_pisten_ui.py`. Bergnamen auf Schnee: `_bnEinst().winter` (= `_currentSchnee() > 0`) → `ui/js/bergnamen.js` färbt helle Namen
(Luma > 0,6) #1b2733 mit weißem Rand statt dunklem (Test-Teil A3 in `tests/test_bergnamen.py`). Skifahrer im Lift:
`_liftAnteil(f)` aus `_pisDaten` (Track ≥ 150 m dichter als 30 m an einer Liftlinie, Gitter 250 m, weich über ±4 Punkte)
→ in `_modellBewegung("ski")` Ruhe = max(Ruhe, Lift); `M.ski` mischt mit der Ruhe in eine aufrechte Pose. Mit
Skifahrer holt die App die Pistendaten auch bei ausgeschalteter Ebene, und `__rzPistenWarte` wartet dann auf sie.

**Speicherort des Kachel-Zwischenspeichers (28.11.2026):** Einstellung `tile_cache_ort` (leer = `APP_SUPPORT/_tilecache`).
`_sync_tile_cache_settings()` (läuft bei jeder Kachel-Anfrage) setzt `canim.TILE_CACHE_DIR` auf den Ordner, meldet ihn
beim Dateischutz als Bereich `kachelspeicher` an — oder, wenn er fehlt (Platte ab), auf `None` und merkt den Ort in
`_TILE_CACHE_FEHLT` (dann ohne Zwischenspeicher, nichts wird intern angelegt). `Api.tile_cache_ort_setzen(ziel,
mitnehmen)` legt `<ziel>/GPS-Studio-Kachelspeicher` an (Schreibprobe), verschiebt die `*.bin` über `_ds.verschieben`
(oder löscht sie ohne Mitnehmen) und speichert die Einstellung unter `_SETTINGS_LOCK`. `tile_cache_info` liefert
zusätzlich `ort`, `standard`, `standard_dir`, `fehlt`. Oberfläche: Einstellungen → Kartenanbieter → Speicher
(`#md-tc-ort*`). Test: `tests/test_kachelspeicher_ort.py`.

**Bilder im .rzproj-Paket (20.11.2026):** Alle Bildfelder laufen über `projektpaket.bild_eintraege(proj)`. Das sind die Listen
aus `BILD_FELDER` (photos.path, signs/tourmap_signs.imageSrc) PLUS deren Unterlisten aus `UNTERLISTEN`
(`signs[].weitere[].imageSrc`, `tourmap_signs[].weitere[].imageSrc`, mehrere Fotos einer Stelle). Beim Export setzt
`_bilder_einpacken` je Eintrag `vorschau`. Beim Einspielen biegen alle drei Wege (`_umschlag_einspielen`,
`_frei_einspielen`, Mengen-Import) über `projektpaket.bilder_umbiegen(proj)` auf die Kopie um, wenn das Original fehlt.
Neue Bildfelder nur dort eintragen, nicht in app.py. Test: test_projekt_export_import.

**Mehr-Touren-Paket (.rzproj, 05.09.2026, Audit):** `projektpaket.menge_umschlag_bauen(
pfade, hashes, sicht, meta)` schreibt `tracks/01…NN.gpx`, `menge.json` (names,
geo_hashes, ablauf, schwarm_modus, schwarm_pausen, active_project_id) und
`projekte.json` (Sitzungs-Sicht des `menge:`-Kontexts) plus `track.gpx`/
`tour.json` der ersten Tour als Rückfall für alte Stände. `Api.projekt_
exportieren(gpx_path, ziel, kontext)` wählt den Zweig am Präfix `menge:`; die
Oberfläche gibt `getActiveSession().track_hash` mit. Import: `_umschlag_
einspielen` erkennt `menge.json` → `_menge_einspielen`: Touren nach
`projekt_importe/` (Byte-gleich = wiederverwenden), `kontext_oeffnen_menge`
(Hash über die sortierten geo_hashes → derselbe Kontext wie beim Absender,
wenn die Touren identisch sind), Projekte dazulegen (IDs/Namen entdoppeln),
aktives Projekt setzen. Antwort `{menge: true, project_id}` → app.js ruft
`window.rzProjektOeffnen(pid)` (Archiv-Modul) und lädt so alle Touren.
Wächter: `tests/test_menge_paket.py`.

**macOS odoc im Betrieb (05.09.2026):** `_macos_odoc_handler_installieren(win)`
hängt in `_on_loaded` (via `AppHelper.callAfter`) einen NSAppleEventManager-
Handler für `aevt/odoc` ein; Dateipfade gehen per `win.evaluate_js` (eigener
Thread, sonst blockiert der Main-Thread) an `importProject`/`loadGlobalGpx`.
Beim Start bleibt der bisherige `currentAppleEvent`-Weg.

**Vendor-Patch tileclamp (05.09.2026):** `_getOverscaledTileIDFromLngLatZoom`
klemmt Kachel-x/y in `[0, 2^z−1]` — MapLibres Gelände-Kachelsuche im Render-
Loop warf sonst am Polrand (`lat = ±85.051129`) je Bild `CanonicalTileID(z=0,
y=-1)`. Dazu Klemmung von Zoom (`getMinZoom…getMaxZoom`) und Breite (±85°) in
`rzMlCamApply`, im klassischen Vorschau-`jumpTo` und in `__rzSetCam`.

**Sternenhimmel erzeugt statt Bild (05.09.2026):** `ui/js/rz-stars.js` zeichnet
die 512-px-Kachel per Canvas aus einem festen Samen (Mulberry32) — Dichte 0..100
→ 40..520 Sterne je Kachel, Größe 0..100 → Radius ×0,4..×1,6. `rzStarsApply(
container, opts)` setzt den Container-Hintergrund und bei `twinkle` drei
absolut positionierte Ebenen (Teilmengen je Phase) VOR die Canvas; die Vorschau
tickt sie per rAF, das Render setzt `window.__rzStarsManual = true` und ruft
`rzStarsTick(container, frame/fps)` aus `advanceFrame`/`advanceFrameMulti` —
so ist das Funkeln je Bild deterministisch. Einstellungen `stars_enabled/
density/size/twinkle` (AnimatorConfig, app.py-Defaults, Render-Payload).
`window.RZ_STARS_CSS` bleibt als Getter für alte Aufrufer.

**Karten-Optik gemeinsam (05.09.2026):** `ui/js/rz-mapadjust.js` ist der
Kern für Vorschau UND Render (in `_maplibre_gl_head()` eingebettet). `rzApply
MapAdjust(map, adj, def)`: gibt es Raster-Ebenen `rz-raster*` → `raster-*`-
Paint (Untergrund `rz-base` bleibt), sonst Abdunkel-Ebene `rz-dim` (Fill über
Welt-Polygon, schwarz/weiß je Vorzeichen, Deckung |bri|/100·0,8) vor der
ersten eigenen Ebene (`preview-`, `track-`, `mtrack`, `schwarm`, …).
Zwei Regler-Sätze: `ortho_*` (Luftbilder, Katalog-Standard 25/8/0/0) und
`map_*` (alle anderen, Standard 0). Falle: `util.js` deklariert
`rzRasterAdjustPaint` global — eine gleichnamige `window`-Eigenschaft aus
einer anderen Datei wird überschrieben (Endlosrekursion am 05.09.), daher
heißt der Kern `rzMapAdjustPaint`.

**Quellen-Register (07.09.2026, Marc: „das Quellenregister, das muss mindestens
halbjährlich überprüft werden"):** `core/kartenquellen.py` — je Dienst `id`
(Regions-ID, Stil-Schlüssel oder Grundlage), `provider`, `dataset(_url)`,
`license(_url)`, `commercial_video` (true | license_required | unknown | false),
`render_server` (ok | absprache | nein — Bild-für-Bild-Rendern vom öffentlichen
Server), `modification_notice_required`, `onscreen_credit` (kurze Pflichtformel,
`credit_hinweis` = Recherche-Erläuterung), `service_terms_url`, `service_limits`,
`confidence`, `notes`, `sources`, `checked_at`. API: `eintrag(id)`, `status(id)`,
`nennung(id)`, `stil_status(key, region_ids)` (Rang false > license_required >
unknown > true; `render_server` nein zählt wie false, absprache wie unknown),
`faellige(heute)`, `naechste_pruefung()`, `fuer_ui()`. `PRUEF_INTERVALL_TAGE = 182`.
Verbraucher: `mapstyles` schreibt beim Import die Regions-`attribution` aus
`nennung()` („Luftbild: " + Formel), `style_badge()` liefert `video_no` /
`video_warn` für freie Rasterstile, `resolve()["rights"]`, `catalog_for_ui()`
liefert `quellen` + `quellen_pruefung`; JS-Spiegel `rzStilStatus()` (util.js) für
die Vorschau (`spec.rights`, Hinweis in `mapStyleNoteText`); Rechte-Tabelle
`rzQuellenRegisterHtml()` (app.js). Pflege: Datei ist erzeugt aus den Recherche-
JSONs (Sitzungs-Scratch `register/gen_modul.py`, 07.09.2026), darf aber von Hand
gepflegt werden — Eintrag nachlesen, Felder anpassen, `checked_at` setzen.
**Wächter `tests/test_kartenquellen.py` wird rot, sobald ein Eintrag älter als 182
Tage ist** (Release-Suite erzwingt die Halbjahresprüfung). Thüringen wechselt am
14.09.2026 auf CC BY 4.0 — `_th_lizenzwechsel()` schaltet datumsgesteuert um.
Befunde der Recherche (Abweichungen zum Stand davor): Berlin dl-de/zero (nicht
by), M-V seit 06/2024 CC BY 4.0, ST heißt „LVermGeo ST", Sachsen „Quelle: GeoSN",
EOX 2016 ist CC BY 4.0 (nicht BY-SA), Italien (MASE-Ortofoto) ausdrücklich NICHT
unter CC BY → unknown, OSM-France-Server (CyclOSM/HOT) nur non-profit → false,
OSMF-Standardserver: Prefetch = Bulk → absprache. Nächster Schritt: Nennungs-Modus (alles im Bild / Hinweis +
eigener Link / reisezoom-Shortlink).

**Ruhige Kamera, Zielhöhe glätten (08.09.2026 Mittag):** `_faithBuild` (module.js) und KORREKTUR (später
am 08.09., Marc: „andere Zoomstufe je nach Startpunkt"): keine eigene geglättete eM-Reihe, sondern eM
um genau die Verschiebung von `pos[2]` anheben (Mercator → Meter an der Kamera-Breite). Eine eigene
Reihe brachte die Differenz zweier Reihen (eM mit GPX-Rückfall vs. `ez` = letzte Geländehöhe) in den
Zoom, abhängig von den beim Start geladenen Höhenkacheln (Intro-Start: viele fehlen). Prüfstand
`scratchpad flicker/run_zoomcmp.py` (Hooks `window.__rzPreviewStartAt(bar)`, `window.__rzIntroBar()`):
Start bei 0 / warm bei 0 / am Trackbeginn — Zoom je Zeitachsen-Sekunde gleich bis 0,03.
`__camPrepFaithful` (core/animator.py) glätten neben der Kamerahöhe `pos[2]` jetzt auch die
Zielhöhe `eM` der Stützstellen (gleiches Fenster, gleiche Gewichte). `eM` kommt aus
`queryTerrainElevation` und hängt davon ab, welche DEM-Stufe gerade geladen ist, beim zweiten
Probelauf anders als beim ersten; der Zoom ist f(Kamerahöhe minus eM), also zitterte er im
Stützstellen-Takt (Probelauf-Zähler «Zoom-Richtungswechsel» 30 → 2) und kippte Randkacheln.
MapLibres `_elevateCameraIfInsideTerrain` war es nicht (0 Anhebungen gemessen).

**Projektion (08.09.2026, Marc: „flackert immer noch, egal in welcher Qualität"):**
**Flache Karte (25.12.2026).** Einstellung `karte_flach` (Animator und Tour-Map). Die Form steht je Karte in
`map.__rzFlach` (`createMap({flach})`) und wird **in den Stil** geschrieben (`RZ_PROJECTION_FLACH` in `createMap` und
`applyMapStyle`); umgeschaltet wird mit einem Stil-Neuaufbau (`_karteFlachAnwenden` → `applyStyle` → neu einpassen).
Nicht zur Laufzeit `setProjection` rufen: dabei blieben Höhenkacheln auf `reloading` stehen und Flächen schwarz. Nur
Mapbox wird in `rzGlobeForMapLibre` per `setProjection("mercator")` umgestellt. Test: `tests/test_karte_flach.py`.

`core/mapstyles.PROJECTION` = `ui/js/util.js RZ_PROJECTION` = `["interpolate",["linear"],["zoom"],7,
"vertical-perspective",9,"mercator"]` statt `globe`. MapLibres «globe» ist «vertical-perspective» mit
Wanduhr-Übergang auf Mercator zwischen Zoom 11 und 12 (plus Fehlerkorrektur, s. `rz-patch globeerr`);
in dieser Zone kippt in `coveringTiles` der Sichtkegel-Test (`pe(frustum, aabb, clip)`) für dieselbe
Kachel mit identischer Hüllbox von Bild zu Bild (verworfen → ausgegeben → verworfen), sodass für ein
Bild die gröbere Kachel (Sentinel-Elternkachel im RTT, oder gar keine → schwarz) über den feinen
gezeichnet wird. Diagnoseweg, kopflos über die echte Brücke (`scratchpad flicker/run_realbridge.py`:
Projekt öffnen wie `core/szene`, Probe-Lauf-Knopf, `map.on('render')`-Hook zählt A-B-A-Rücksprünge der
`getRenderableIds()` je Quelle + DEM): «globe» 40 Rücksprünge, `setProjection('mercator')` 4, Zoom-
Ausdruck 3 (zwei z1-Kacheln im All, ein echter Nachlader). `rzGlobeForMapLibre` setzt nie mehr «globe»
zurück, sondern vergleicht gegen `RZ_PROJECTION`. Wächter: `tests/test_kacheldichte.py`. Die Hysterese
`rz-patch lodhyst` bleibt (harmlos, hilft an echten Stufengrenzen), war aber nicht die Hauptursache.

**Vorschau-Qualität (07.09.2026, Marc: Masca 2 ruckelt):** Einstellung
`preview_quality` (voll | flott | schnell, app.py-Default voll). `rzApplyPreviewQuality()`
(util.js, nach `settings_get` und vor jedem `createMap`) setzt `window.__rzTileDensityMax`
(flott/schnell: 0 → `rzTileSize` bleibt bei der Basis-Kachelgröße), `__rzPreviewPixelRatio`
(schnell: 1 → MapLibre-Option `pixelRatio`) und `__rzPreviewMesh` (seit 08.09.2026 immer
`undefined` → `RZ_MESH` 128 im Animator; 64 brachte in «schnell» 171 statt 136 Flacker-Blöcke).
Messreihe 08.09.2026 (30-fps-Bildschirmaufnahme des Masca-Intro-Anflugs, A-B-A-Blöcke 50 px,
`scratchpad flicker/blocks.py`): voll 58 · flott 100 · schnell ungepatcht 170 · schnell mit
`rz-patch terrainpr` 136 · schnell + Netz 64 171. Rest = Kachel-Nachladen unter Gelände
(MapLibre-RTT zeichnet die Kachel ein Bild lang mit Eltern-/Leer-Textur), in jeder Qualität. Im Render (`window.__rzRenderMode`) immer «voll» — WYSIWYG der
Geometrie bleibt, nur die Bildschärfe der Vorschau sinkt. Umstellen lädt die Oberfläche neu
(wie Stil-/Token-Wechsel). Messung auf Marcs Rechner über die `[probelauf]`-Zeilen im
app.log (fps, längste Lücke).

**GPX heilen (08.09.2026, `core/gpxheal.py`):** `heilen(points, max_speed_kmh=250, ausreisser=True,
hoehen=True)` → `{ok, points, bericht:[{key, n}], stats}`. Schritte: Nullkoordinaten raus, exakte
Doppelpunkte raus, mehrfach belegte ganze Sekunden gleichmäßig verteilen (bis zur nächsten bekannten
Zeit, sonst 1 s), Rückwärtssprünge auf Vorgänger + 1 ms, fehlende Zeiten nach Streckenanteil
interpolieren (Ränder: 1-s-Schritte), Tempo-Ausreißer (`gpxsimplify.clean_outliers`), fehlende Höhen
interpolieren. Berichts-Schlüssel: no_coords, duplicates, spread_seconds, backwards, missing_time,
outliers, missing_ele (Texte: App `gpxinspect.heal_k_*`, Web `fx_h_*`). `gpxpatch.gpx_mit_punkten`
schreibt `<bounds>` immer aus den Punkten neu und behält Millisekunden (`_time_text`, ebenso
`trackio._iso_z`). Brücke `gpxinspect_heal(points, max_speed_kmh)`; der Inspektor ruft sie in
`healAllSpikes` vor Ausreißern/Lücken (`healTimesAndData`). Web: Aktion `clean` in
`gps-studio-web/api/tools.py` läuft über `heilen`, `meta.heal` = Bericht. Wächter
`tests/test_gpxheal.py` mit `tests/fixtures/insta360_10hz.gpx` (41 Punkte, 5 Sekunden, bounds ohne
Vorzeichen). Anlass: Forumsfall X4-GPX ↔ X6-Video, Marcs Teneriffa-Ordner bestätigte die Form.

**Vorlagen (11.09.2026, `core/vorlagen.py`):**
Eine Vorlage = `{id, name, created_at, modified_at, quelle, module:{animator, tourmap, geotagger, heightanim,
webkarte}}` in `<Bibliothek>/vorlagen.json` (`{"schema", "vorlagen", "standard"}`). `TRACKGEBUNDEN` ist die EINE
Sperrliste je Modul (Keyframes, Schnitt, Gruppen, Etappen, Zusatz-Touren, Ghosts, Tour-Farben, Tempo-Einträge,
Schilder, Fotos, Wegpunkte, letzte Ordner, Editor-Zustand); `modul_filtern`/`aus_projekt` wenden sie an,
`anwenden(projekt, vorlage)` überschreibt nur Vorlagen-Schlüssel und liefert die Blöcke davor (Undo),
`defaults_mit_vorlage(werk, vorlage)` baut die Vorgaben für neue Projekte. „Reisezoom-Standard“ (`REISEZOOM_ID`)
liegt nie in der Datei — `liste()`/`holen()` erzeugen ihn aus `DEFAULT_SETTINGS`. `Api._vorlagen_laden()` lädt und
migriert einmalig `settings.json["user_defaults"]` (v0.9.287) in eine Vorlage „Meine Standardwerte“ mit ★;
`_session_get_global_defaults(vorlage_id="")` = Werk + (gewählte | ★-)Vorlage + `map_style_default`;
`save_user_defaults`/`reset_user_defaults`/`get_user_defaults_info` arbeiten seitdem auf der ★-Vorlage.
Oberfläche: `ui/js/vorlagen.js` (Fenster, `rzVorlageAufAktivesProjekt` = Anwenden im Modul über
`createUndoController().applyState(state, label, before)` — neu in `util.js`), Archiv-Reiter + 🧩 in
`modules/library/ui/module.js` (Archiv-Undo über `_libUndoPush` mit den `vorher`-Antworten), Kopfzeile in
`ui/js/projects.js` (`rzNeuesProjektModal` mit Vorlagen-Feld → `projectCreate(name, copy, vorlageId)`).
Tests: `tests/test_vorlagen.py` (Kern), `tests/test_vorlagen_bridge.py` (echte `Api` gegen Wegwerf-Ordner),
`scripts/selftest_vorlagen.py` (Browser, 38 Prüfungen) via `tests/test_vorlagen_ui.py`.

**Import-Assistent (15.10.2026, `core/eingang.py`, `Api.eingang_*`, `ui/js/importassistent.js`):** Eingangsordner
(`settings.import_eingang`) und Ziel im Archiv (`settings.import_ziel`, leer = erster Archiv-Ordner, sonst
`~/Documents/Reisezoom Touren`). Start nur von Hand: Archiv unten links `#lib-import-assistent`, Menü Datei
(`menu.import_assistent` → `window.openImportAssistent`). Sechs Schritte in einem `openModal` (Klasse `.ia-modal`, breiter),
Zustand in `Z`, `zeichnen()` baut den Rumpf aus `Z` neu und bindet alles (`restorePrevious` → `zeichnen`, falls ein
Fenster darüber aufgeht). Schritt 1 sperrt „Weiter“ ohne neuen Track; Titelvorschläge (`schnellvideo_titel_vorschlaege`)
laden im Hintergrund und sperren nichts. Karte je Schritt neu (`createMap`, Spur `ia-spur`, Fotos als `.ia-pin` mit
Vorschaubild); vorige Karte wird abgebaut (WebGL-Kontexte). „Wie weiter?“: Tour-Seite (`rzTourSeite.oeffnen`),
Schnell-Video (`rzSchnellVideo`), Video-Assistent wie die Tour-Seite (`loadGlobalGpx` → Animator → `__rzVideoAssistent(true)`
bis bereit), sonst `loadGlobalGpx` + `switchMod`. Prüfstand `window.__rzIa`. Test `tests/test_import_assistent.py`
(Backend A–D + WebKit-Durchlauf, `RZ_IA_BILDER=<Ordner>` speichert ein Bild je Schritt).

**Tour-Assistent Stufe 1 (11.09.2026, `Api.assistent_lauf`, `ui/js/assistent.js`):**
Eine Brücke für den ganzen Lauf, damit die Oberfläche nur Zeilen zeigt. Reihenfolge: `clib.get_track` (sonst
`library_import_files`) → Check aus der Archivzeile oder `clib.track_check_datei` → Befunde rot/gelb minus
`check_ok` minus alles ohne Heil-Schritt (`gpxheal.SCHRITTE`) → `gpxinspect_load` → `gpxheal.heilen(schritte ohne gaps)`
→ Lücken: `trackcheck.luecken` auf dem geheilten Stand, Profil aus `activity` (`_assistent_profil`, wie
`_profilAusArt` im Inspektor), `gpxinspect_route_gaps`, Umweg-Regel 2,5× Luftlinie, sonst `gpxheal._luecke_fuellen`
→ `library_track_ersetzen(pts, pfad, pfad)` → Projekt hängt an `cbib.version_datei(BIB, geo_hash)` (nicht an der
Quelldatei — sonst zeigte `_track_geo_hash` auf die alte Version). Die Oberfläche öffnet das Projekt über das
Archiv (`rz-projekt-oeffnen` / `window.__rzProjektOeffnenId` → `projektOeffnen`), weil dort der Weg für
Solo/Reise/Version liegt. Menü: `MenuAction(_menu_assistent)` → `window.openTourAssistent()`; ⌘⇧N in
`assistent.js`. Test: `tests/test_assistent.py` (Wegwerf-Archiv mit sauberem Track, Sprung, „Ist so in Ordnung“).

**Highlights-Fenster (11.09.2026, `_animSignsHighlights` in modules/animator, Marc: „komplettes Modal, groß in der Mitte"):**
Zustand `_hlState` (Ordner, Quellen, Vorschläge mit `an`), Overlay-Klasse `hl-gross` für die Breite, Brücke
`highlights_vorschlaege`, Übernehmen baut Schilder aus `_SIGN_DEFAULTS` + Stil aus `_animSignLast` (Foto → `imageSrc`
+ `thumb`, `anchorMode: "track"`) und ruft `_animSignsSave(list, label)` → ein ⌘Z-Schritt. Kern: `halte_punkte`
(≥ 180 s in 40 m), `fotos_zuordnen` (GPS ≤ 150 m, sonst Zeit; EXIF-Zeit = Ortszeit → mit `tz_offset_min`),
`vorschlaege` (Foto an Ort ≤ 300 m/20 min, Halt nur mit Fotos, Serien 5 min/100 m, Rest als Einzelfoto abgewählt;
`NUR_MIT_FOTO` für Nebensächliches). Prüfstand: Marcs 72-km-Tour + 87 Fotos → 93 Vorschläge in 11 s.

**Orte und Pässe entlang der Strecke (18.10.2026, Quelle `orte`, Idee aus PR #11):** `core/highlights.orte_und_paesse(points,
http, cache_pfad, pause_s, fortschritt)` → `{eintraege, netz, unvollstaendig, anfragen}`. Strecke in Kästen à
`ORTE_KASTEN_M` (25 km, ohne Rand), je `ORTE_ANFRAGE_M` (250 km) Strecke EINE Overpass-Anfrage (`orte_abfrage`: je Kasten
city/town mit 5 km Rand, village 1,5 km, `mountain_pass=yes` 200 m; `out body qt`) über `_http_overpass` (Spiegel,
Wiederholung, `ORTE_TIMEOUT_S`). 500 km = 2 Anfragen (PR-Fassung: je 10 km eine = 50). `remark` bei mehreren Kästen →
Anfrage halbieren und neu; bei einem Kasten → Teilergebnis, `unvollstaendig`, nicht gemerkt. HTTP-Fehler → `netz` False,
Abbruch (keine weiteren Anfragen). Cache je Anfrage (`sha1` der Abfrage, Version `ORTE_CACHE_VERSION`) in
`APP_SUPPORT/orte_paesse_cache.json`: nur id/lat/lon/5 Tags, 30 Tage, höchstens `ORTE_CACHE_MAX` Einträge (neueste),
eindeutiger Temp-Name + `_ds.ersetzen`. Auswertung lokal: `_TrackRaster` (Gitter 1,5 km) → Punkte im Radius
(Stadt 5 km, Kleinstadt 3 km, Dorf 1,5 km, Pass 150 m) → `_durchfahrten` (Lücke > max(3 km, Radius) = neue Durchfahrt,
höchstens 3) → je Durchfahrt ein Eintrag mit `idx`, `strecke_m` (`dist_m` des Punkts, sonst `cum[idx]`), `abstand_m`.
Doppelte nur bei gleichem Namen (`gleicher_ort`: „St.“ = „Sankt“) an derselben Stelle (< 2 km Strecke); Name über
`lokaler_name`. `app.highlights_vorschlaege`: Wartemeldung `vorgang.hl_orte` mit i/n, OSM-Vorschläge fallen nur weg, wenn
`ist_ort_dublette` (gleicher Name UND ≤ 1 km), „Höchster Punkt“ < 300 m neben einem Pass entfällt; ALLE Vorschläge
bekommen `strecke_m`. Oberfläche: `_hlOrteAusduennen(vs)` nach „Finden“ (Videolänge, Anker über
`__rzSignAnkerAusOrt(lon, lat, strecke_m)`): Rang Pass > Stadt > Kleinstadt > Dorf, dann Abstand; abgewählt (`ab_dicht`,
nicht gelöscht), wenn `HL_ORTE_ABSTAND_S` (1,5 s) zu einem gewählten Orts-Schild fehlt oder sonst mehr als
`HL_ORTE_MAX_GLEICHZEITIG` (3) Fenster gleichzeitig offen wären (vorhandene Schilder und andere gewählte Vorschläge
zählen mit). Übernehmen: `HL_ORTE_SCHILD` (pin, 1,2 s vor/1,8 s nach, Größe 20/Dorf 17, Pass `accent` #ffc21a,
`zoomScale` aus) + `strecke_m`; Dedupe für Orte über Text + Stelle (2-km-Raster), damit Hin und Rück beide bleiben.
Selbsttest: `scripts/selftest_orte_paesse.py` (Welt-Attrappe für Overpass, Brücke, echte Oberfläche).

**Datum/Uhrzeit in den Einblendungen (11.09.2026, `core/zeitzone.py`):** Tracks tragen UTC; die Zone kommt aus
`zone_fuer(lat, lon, land)` — `land` = deutscher Ländername aus `tracks.country` (Ortslauf), Mehrzonen-Länder über den
Längengrad, ohne Land Europa-Streifen bzw. `Etc/GMT±h`. `Api._tz_fuer_track(path, ds)` liefert sie; `animator_load_gpx`
gibt `series.epochS/start_epoch/end_epoch/tz_offset_min/lang` mit, `AnimatorConfig.tz_name` geht in den Render (dort
`epochS`, `TZ_OFF_MIN`, `DATE_LANG` + `JS_FORMATE` als `{zeit_js}` in BEIDEN Vorlagen). Felder: totals `date`/`time_span`
(`fmt_zeitraum`/`fmt_uhrzeit_spanne`), live `datetime_now`/`time_now`. `JS_FORMATE` steht wortgleich in `ui/js/util.js`;
`tests/test_zeitzone.py` prüft die Gleichheit — bei Änderung beide Stellen. Windows braucht `tzdata` (siehe requirements).

**Highlights als Schilder (11.09.2026, `core/highlights.py`, Stufe 3 vorgezogen):** `overpass_abfrage(points)` baut
eine Overpass-QL-Abfrage je Tag-Paar aus `ARTEN` (Art, Rang, Symbol) in der Bounding-Box des Tracks (+400 m Rand;
ab ~600 km² ohne Dörfer) — eine `around:`-Korridor-Abfrage lief bei einer 70-km-Tour in die Zeitüberschreitung, und der
Hauptserver antwortet unter Last mit 504 → `_http_overpass` versucht es zweimal dort und dann auf `overpass.kumi.systems`;
`osm_pois` parst Knoten und Wege (`center` + `bb`), lässt Stolpersteine und Flüsse/Kanäle weg, `auswaehlen` rastet an den
nächsten Trackpunkt (Korridor 120 m LOKAL — Marc: „120 m passen schon"; Orte bis 400 m, sie füllen nur Lücken; Seen
über den Abstand zum RECHTECK der Fläche ≤ 60 m, Schild am Weg), bewertet mit `Rang + Abstand/100 m`, nimmt je Name den
besten, hält Mindestabstand 3 % der Strecke, Anzahl nach Länge (`max_schilder_fuer`: je 5 km eins, 8–16), Mindestabstand 3 % aber ≤ 800 m; `track_highlights` liefert
höchster/tiefster Punkt (Hub ≥ 150 m), schnellste Stelle (Fenster 30 s, ≥ 6 km/h) und steilste Stelle (Fenster 100 m, ≥ 8 %)
als Rang-3-Kandidaten mit `wert`,
ergänzt `hoechster_punkt` (Rang 3, nur bei ≥ 150 m Hub, nicht am Rand, nicht neben OSM-Gipfel); `schilder_bauen`
liefert Schild-Dicts (`SCHILD_BASIS` = Wegweiser, before 1 / after 4, fade) mit Stil aus dem Projekt. In `Api.assistent_lauf`
über `_assistent_highlights` (Start/Ziel-Ortsname via `geocode.reverse(provider="photon")`), schreibt `signs` und
`tourmap_signs` ins Projekt. Tests: `tests/test_highlights.py` (Fake-Overpass), `tests/test_assistent.py` (1).
Gemessen an vier Archiv-Touren: 1–10 POIs je Tour in ~3 s. Knopf `#anim-signs-highlights` → `_animSignsHighlights` →
`highlights_schilder`. **Undo für Schilder (11.09.2026):** der Animator-Snapshot trägt `__signs` (Projekt-Wurzel
`_SIGNS_KEY` ohne `_imgEl`), `apply` stellt sie über `_animSignsSave` wieder her, und `_animSignsSave(list, label)`
pusht den Stand DAVOR (gedrosselt; mit `label` erzwungen) — damit sind Setzen, Ziehen, Löschen, Ein/Aus, Reihenfolge
und der Highlights-Knopf ⌘Z-Schritte.

**Projekt-Vorschaubild aus dem letzten Stand (11.09.2026, `ui/js/util.js`):** `rzProjektVorschauAufnehmen(grund)`
fotografiert das offene Modul — MapLibre-Karte über `map.once("render")` + `triggerRepaint()` (kein
`preserveDrawingBuffer` nötig), Daten-Animator über das serialisierte `#height-svg`, Web-Karte über die
Leaflet-Kacheln (bei „tainted" Canvas nur die Vektor-Ebene) — verkleinert auf 480×270 JPEG und verwirft leere/
schwarze Bilder (Helligkeits-Stichprobe). Ausgelöst von `saveProjectSettings` (4 s Verzögerung, `rzProjektVorschauPlanen`)
und in `switchMod` vor `activeCleanup`. Das Archiv leert bei `rz-projekt-vorschau` seinen Kachel-Cache.

**Track-Check (10.09.2026, `core/trackcheck.py`):**
`pruefen(points, stufe=5, local_time_n=0)` → `{befunde:[{key, stufe, n, detail}], hoechste, n_points, ms}` —
reine Zählung, kein Heil-Lauf (≈ 30 ms je Tagestour, 726 Touren in 21 s). Erkennungen liefern Indizes und
werden von `gpxheal.heilen` für die Reparatur wiederverwendet: `kaltstart`, `standdrift` (vor den
Sprüngen — das Gezitter im Knäuel ist kein Sprung), `sprung_gruppen` (Portierung von `detectSpikes`;
jede Gruppe wird in `spikes` = raus und zurück bzw. `tempo` = dauerhafter Versatz eingeteilt),
`luecken` (Portierung von `detectGaps`; nur mit Zeit, nie über Etappengrenzen, nie Nachtpause > 2 h
mit > 2 km), `hoehen_muell`, `zeit_befunde`. Tempo-Rechnungen laufen auf einer virtuell geglätteten
Zeitachse (`_zeiten_glaetten`: gleiche Sekunden verteilt, Rücksprünge +1 ms), sonst wäre jeder
Punkt eines 10-Hz-Tracks ein Sprung. `filtern(befunde, ok)` blendet abgewählte Arten aus und liefert
`marke` (rot/gelb, grau nie). `gpxheal.SCHRITTE` = no_coords, duplicates, spread_seconds, backwards,
missing_time, cold_start, standstill, spikes, tempo, outliers, gaps, ele_garbage, missing_ele.
Bibliothek: Spalten `check_json/check_stufe/check_ts` (technisch, entstehen in `_row_from_file`),
`check_ok` (Nutzer-Eingabe, Wahrheit in `track_meta.check_ok` je geo_hash); `_to_dict` liefert
`check = {befunde, abgewaehlt, marke, hoechste, ok, ts, geprueft}`. Funktionen `track_check_datei`,
`track_check_alle` (sperrt je Datei, nicht den Lauf), `track_check_stand`, `set_check_ok`,
`punkte_lesen`. `core/gpxrepair.py`: `analysieren(bytes)`/`reparieren(bytes)` für abgeschnittene
Dateien, unmaskiertes `&`/`<`, fehlenden Kopf/Namensraum, Nullbytes; der Scan setzt dafür
`error_kind = broken_repairable` + Befund `xml_broken` (PARSER_VERSION 3 liest Fehler-Zeilen einmal
neu), `library_repair_file` legt die heile Fassung als Version in der Bibliothek ab und räumt die
Fehler-Zeile weg. Oberfläche: `rzTrackCheckZeile/Kurz/StufeText` (util.js, Texte `trackcheck.k_*`
mit Einzahl|Mehrzahl), Archiv `badges()`/`checkBoxHtml()`/`trackCheckFrage()` (Flag
`track_check_gefragt` in settings), Inspektor `analyseTrack()`/`trackCheckReparieren()` im Kasten
`#gpxi-heal-analysis` (Häkchen `input[data-heal]` gelten auch für den alten Heil-Weg, der
Sprünge/Lücken/Tempo aber selbst macht), Lade-Hinweis `rzTrackCheckHinweis` aus `loadGlobalGpx`
(einmal je Pfad und Sitzung, nie im Inspektor, Toast mit Knopf `rzToastMitKnopf`). Wächter:
`tests/test_trackcheck.py`, `test_trackcheck_archiv.py`, `test_trackcheck_archiv_ui.py`,
`test_inspektor_trackcheck.py`, `test_trackcheck_hinweis.py`, `test_gpxrepair.py`.

**Verlustfreie GPX-Ausgabe (07.09.2026, FOSSGIS-Test route-3.gpx):**
`core/gpxpatch.gpx_mit_punkten(original, points, name=)` ergänzt die ORIGINAL-GPX
statt eine neue zu bauen. Weg A (Punktmenge gleich: Zahl + Koordinaten in
Reihenfolge): nur `<ele>`/`<time>` je Punkt setzen, Schema-Reihenfolge beachtet.
Weg B (Punktmenge verändert): Wurzel, `<metadata>`, `<wpt>`, `<rte>`,
`<extensions>` und Kopf des ersten Tracks bleiben, Punkte neu — Originalpunkte
über Index `i` + Koordinaten samt Erweiterungen übernommen, Segmentgrenzen aus
`seg`. Namensräume aus dem Rohtext registriert (kein `ns0`), Kommentare gehen
verloren (ET). `trackio.export_payload(..., original=)` nimmt das Original und
fällt bei Fehlern auf `to_gpx_string` zurück. Aufrufer: Web `api/tools.py`
(`_ORIGINALS`, Download), `api/export.py` (GPX→GPX), App `gpxedit.save`
(Inspektor, `i` = `oi`), `app.export_track_as`. Höhendienst: `gain_loss` rechnet
über `gpx._compute_ascent_descent` (Fenster 5, Schwelle 3 m) = kanonische
Statistik; Stützstellen-Deckel schließt Anfang/Ende ein (≤ 600). Wächter
`tests/test_gpxpatch.py`; Prüfstand Scratch `web/cgi_test.py` (tools.py als CGI
mit route-3.gpx: alle Aktionen behalten Metadaten).

**Quellenzeile-Modus (07.09.2026, Konzept §6):** Einstellungen `attrib_mode`
(`voll` | `kurz`) und `attrib_link` je Modul (bindSetting, Render-Params,
`AnimatorConfig`). Vorschau/Szene: `_applyAttribText()` (module.js) schreibt im
Modus kurz `rzKurzNennung(ids, link)` in `.maplibregl-ctrl-attrib-inner` und hält
den Text per MutationObserver, weil MapLibre bei jedem Quellenwechsel neu schreibt;
zurück auf voll: `_attribHTML = ""` + `_updateAttributions()` des Controls. Die
beteiligten Quellen = Schlüssel von `map.__rzSpec.rights.quellen` (Regionen des
Stapels + Grundlagen). Klassischer Render (`_make_html`): Quellen-`attribution`
aus dem Stil-JSON geleert, `customAttribution` = `kartenquellen.kurz_nennung()`.
Kopiertext: `rzQuellenText()` / `kartenquellen.quellen_text()` (Anbieter,
Datensatz, Lizenz + Links, „Daten bearbeitet", Link); Knopf `#anim-copy-sources`,
Zwischenablage über `navigator.clipboard`, sonst Brücke `copy_to_clipboard`
(pbcopy/clip/xclip). Web-Karten-Exporte bleiben immer „voll".

**Quellenzeile-Maßstab (29.09.2026, v0.9.741 — ersetzt den Faktor aus 0.9.740):** Alle Maße der Zeile
(Schrift 1,2, Innen-/Außenabstand, Rundung) laufen in `--rz-attrib-u` = 1 % der KURZEN Seite des Viewports in
CSS-px (`updateAnimatorViewport`). Vorschau (z. B. 360×640) und Szene (640×1138 bei Mindestbreite) haben damit
denselben Bildanteil ohne Umrechnung. Ausdrücklich auch `.maplibregl-compact`/`-compact-show` (MapLibre schaltet
„compact" nach Kartenbreite), `min-height: 0`. 0.9.740 hatte stattdessen `--rz-attrib-k = 2^zoomShift` × feste px —
WYSIWYG, aber so groß wie die Vorschau-px (9:16: 27 px im 1080er-Video). Wächter: `tests/test_quellenzeile_szene.py`
(Szene mit/ohne Mindestbreite, Schrift = 1,2 % der kurzen Seite).

**Kacheldichte am Pixelmaßstab (07.09.2026, Marc: „die ganze Insel ist
unscharf"):** MapLibre wählt die Kachelstufe aus `zoom + log2(512/tileSize)`,
ohne `devicePixelRatio`. Eine 256-px-Kachel deckt also 256 CSS-Pixel, und auf
Retina (×2) oder im Szene-Render (DSF = Video ÷ Vorschau: ×2,35 bei 1080p aus
818 px, ×4,7 bei 4K) wird jedes Kachelpixel entsprechend vergrößert.
`mapstyles.tile_size_for(base, dpr)` (Python) und `rzTileSize(base)` (util.js,
liest `devicePixelRatio`) halbieren `tileSize` je Verdopplung, höchstens zwei
Stufen (`TILE_DENSITY_MAX_STEPS`): 128 bei ×2…×3, 64 ab ×3,4. Greift für
`rz-base`, `rz-raster-sentinel`, die Landesdienste und `raster_style`
(OSM/OpenTopo), nicht für `raster-dem`. Kosten: 4× bzw. 16× Kacheln je Bild —
die Kachel-Weiche und der Render-Zwischenspeicher fangen Wiederholungen ab.
`resolve(..., dpr=)` bekommt im klassischen Render `_render_dsf × _render_ss`.
Befund dazu: EOX Sentinel-2 cloudless 2016 trägt bei z14 keine zusätzliche
Zeichnung gegenüber z13 (gemessen über dem Teide: Laplace-Varianz 9 → 13, mittlere
Abweichung 1/255) — über Inseln ohne Landesdienst bleibt es weich, daher der
Schärfe-Regler. Wächter: `tests/test_kacheldichte.py`.

**Schärfe (07.09.2026):** `rzApplyMapSharpen(map, pct)` in `rz-mapadjust.js`
fügt einen Custom-Layer `rz-sharpen` (WebGL, `renderingMode: "2d"`) direkt vor
der ersten Nicht-Raster-Ebene ein: `copyTexImage2D` kopiert den bis dahin
gezeichneten Framebuffer (Untergrund, Sentinel, Luftbilder, Gelände) in eine
Textur und zeichnet ihn als Vollbild-Quad geschärft zurück — Bild = (1+A)·c −
A·Box5(c), Radius 1 CSS-px (`devicePixelRatio/viewport`), A = pct/100 · 2,
premultipliziert nie über Alpha (Globus-Rand). Strecke, Schilder, Beschriftung
liegen darüber (mit Gelände: zweiter RTT-Stapel) und bleiben unberührt.
**Falle:** der erste Wurf war ein SVG-Filter per CSS `filter: url()` auf der
Leinwand — lief in Chromium und im kopflosen Playwright-WebKit, aber nicht in
der App: WKWebView ignoriert url()-Filter auf beschleunigten Ebenen (Marc:
„Schärfe geht nie"). Deshalb alles im GL. Einstellung `map_sharp` (Projekt je
Modul, AnimatorConfig, app.py-Defaults/Params, Render-Payload); zwei Regler
(`anim-osharp` in der Luftbild-Optik, `anim-msharp` in der Karten-Optik, immer
nur einer sichtbar, `_sharpSync`); klassischer Render: `sharp_block` im Karten-
Kopf. Bei 0 keine Ebene. Web-Karten-Exporte: nicht. Nach `setStyle` wird die
Ebene in `style.load` neu angelegt (`_applySharpen`).

**Foto-Nachschau schnell (18.09.2026):** `durchgang1(..., gruendlich=None)` — Tabelle `foto_verz`
(Verzeichnis → mtime); `medien_pruefen` liefert je Datei, ob sie OHNE `stat` übernommen werden darf
(Verzeichniszeit gleich UND Name im Bestand, nicht als fehlend markiert). Gemessen auf Marcs NAS:
13,7 ms je `stat` × 138.030 = 31 min, Auflisten ~3 min. `gruendlich=None` → `gruendlich_faellig()`
(alle `GRUENDLICH_TAGE` = 7), `True` = jede Datei (Knopf von Hand, `fotos_scan_start`), Aufholen ruft
mit `None`. Verzeichniszeiten werden erst am Ende gemerkt (Abbruch merkt nichts). Eigene Schreibvorgänge:
`core/exif._merkt_schreiben` (Dekorator an `set_datetime`, `write_gps`, `write_location`,
`write_img_direction`, `write_exif_tag(s)`) → `selbst_geschrieben_abholen()` in `durchgang1`.
Bekannte Grenze: fremde Änderung IN einer Datei ohne Umbenennen → erst die gründliche Nachschau.
Wächter `tests/test_fotos_nachschau_schnell.py`.

**„Was passiert gerade?" — ein Kanal für alle Wartefenster (18.09.2026):** `app.py`
`_VORGANG` + `_vorgang_melden(text, n, gesamt)` + `_vm(key, fallback, n, gesamt, **werte)`
(i18n `vorgang.<key>`, Platzhalter `{name}` usw., App-Sprache über `_ui_t()`), Brücke
`vorgang_stand()`. `rzWarten` (util.js) fragt alle 700 ms ab, solange sein Fenster steht,
und ruft `schritt(id, {text, n, gesamt})`; Meldungen mit `t` vor dem Fensterstart gelten
nicht (kein Text vom vorigen Aufruf). Ohne Meldung nach 8 s: Grundtext + `warte.laeuft_seit`.
**Regel:** Jede neue Brücke mit Schleife oder Netz ruft `_vm(...)` am Schleifenkopf bzw. vor
dem teuren Schritt — Text = WAS und WOZU, nicht nur „lädt". Kern-Funktionen mit eigenem
Rückruf (`zip_sichern(fortschritt=)`, `umziehen(melden=)`, `Abgleich.hochladen(fortschritt)`)
werden in app.py an `_vm` gehängt. Der Foto-Bestand hat zusätzlich seinen eigenen Klartext
(`scanKlartextHtml`, Zustand `art/aktuell/zwischen/fertig_um`). Wächter
`tests/test_vorgang_melden.py`, `tests/test_fotos_klartext.py`.

**Luftbild Hamburg (v0.9.887, 31.12.2026):** `de-hh` ist eine WMS-Zeitreihe, `TIME=2024` steht fest in `base` (belaubt 2022
hat eine geschlossene Lizenz; bei einem neuen Jahrgang erst die Lizenz prüfen). Zwei neue Felder je Region: `fein_bis` (WMS) =
Kacheln von z10 bis zu dieser Stufe mindestens mit 512 px anfordern, weil der Dienst beim Verkleinern Pixel auslässt (Korn),
greift in `oversample_factor()` und damit auch im Render ohne Weiche; `ipv4: True` = Host über `net.ipv4_zuerst()` eintragen.
Der Dienst hat eine IPv6-Adresse, die nicht antwortet: `urllib` hing je Kachel 30 s, über IPv4 0,1–0,7 s. `ipv4_zuerst()`
ersetzt `socket.getaddrinfo` einmal je Prozess und sortiert nur für eingetragene Hosts um. Test: `test_luftbild_hamburg.py`. Alster und Fleete sind im Original fast
schwarz: `tiefen: 34` der Region hebt dunkle Stellen in `tileproxy.tiefen_aufhellen` an (eigener Cache-Schlüssel `#t34`).

**Schwarzes Bild mitten im Render (v0.9.887, 31.12.2026):** Bei knappem Grafikspeicher liefert Chromium nur noch schwarze
Bilder; die Seite lebt weiter und meldet nichts. `core/szene.py` vergleicht je Bild die Dateigröße mit dem letzten guten Bild und
misst nur bei einem Einbruch nach (`_ploetzlich_schwarz`): viermal neu greifen, dann `BildSchwarz` → Neustart des Render-Browsers
bei diesem Bild. Bleibt es danach schwarz, gehört es so (Schnitt auf Schwarz). Zu viele Neustarts: Fehler statt schwarzem Video.
Test: `tests/test_render_schwarz.py`.

**Erstes Bild erst bei ruhiger Geländehöhe (v0.9.887, 01.01.2027):** Auf einem ausgelasteten Rechner meldet die Karte „geladen“,
rechnet die Bildmitte aber noch mit einer groben Höhenkachel (Bild 1 stand 410 m falsch). `_anfang_hoehe_ruhig()` springt vor
Bild 0 und nach einem Neustart des Render-Browsers so oft neu, bis die Mittenhöhe dreimal gleich ist (höchstens 12 Runden;
ohne Gelände sofort fertig). Gilt für Video und Kamera-Export. Test: `tests/test_anfang_hoehe_ruhig.py`.

**Luftbild-Länder mit eigenem Schlüssel (18.09.2026):** `ORTHO_REGIONS`-Einträge mit
`key` (Name der Einstellung: `dk_key`, `fi_key`, `linz_key`) und `{key}` in der Kachel-
vorlage. `mapstyles.set_region_keys()` bekommt die Werte aus den Einstellungen (app.py
`_sync_region_keys`, aufgerufen über `_active_maptiler_key()` = Katalog/Auflösung/Render,
plus im Kachel-Handler der Weiche); `region_usable()` filtert in `regions_for_bbox`,
`region_tiles()` setzt den Wert ein, `resolve()` vermerkt `no_key:<id>`. Der Katalog
liefert `region_keys` (nur ob gesetzt) und je Region `key`; `key_values.regions` ebenso —
JS `mapRegionsForBbox` filtert damit, `mapKeyedRegionsMissing` liefert den Hinweis
(`mapstyle.note.no_key`). Der Schlüsselwert erreicht die WebView nie (Kacheln über
`/tile/<id>/…`), `stack_leaflet` lässt Schlüssel-Regionen aus. Einstellungen:
`app.js` Subpanel `laender` (`md-dk-key`, `md-fi-key`, `md-linz-key`), `RESET_BEHALTEN`.
Wächter `tests/test_laender_schluessel.py`. Schweden: kein Kacheldienst (nur STAC).

**Relief + Dunst + Looks (17.09.2026):**
*Relief* = MapLibre-`hillshade`-Ebene `rz-hillshade` aus der raster-dem-Quelle
`rz-dem` (AWS Terrarium über die lokale Weiche `/tile/terrain-aws/…`, Meerestiefen
geklemmt — dieselben Kacheln wie das 3D-Gelände, zweite Quelle im Stil, weil das
Gelände erst nach `style.load` per `setTerrain` dazukommt). Sitzt oben im
Luftbild-Stapel, unter der Beschriftung (`stack_style` in `core/mapstyles.py`,
Spiegel `_stackStyle` in `util.js`), `minzoom` `RELIEF_MINZOOM` (6; darunter hat
Blue Marble sein eigenes Relief). Regler `ortho_relief` 0…100 → `hillshade-
exaggeration` 0…`RELIEF_MAX` (0,8), 0 = `visibility: none`; Werk 0 seit 18.09.2026 (Marc:
Gelände wirkte „runder"), die Looks bringen 35–60 % mit. Live: `applyAdjust`
in `rz-mapadjust.js` liest `adj.relief` (das Optik-Dict trägt den Wert einfach
mit — `_currentOrtho()`, `resolve(ortho=…)`, `AnimatorConfig.ortho_relief`).
*Dunst* = zweiter Uniform `u_haze` im Schärfe-Shader (`rz-sharpen`, eine Ebene,
eine Framebuffer-Kopie): je Kanal Schwarzpunkt `haze · (0,10, 0,13, 0,20)`
abziehen und auf 0…1 strecken — Blau am stärksten, deshalb geht der Stich mit dem
Schleier. `rzApplyMapLook(map, sharpPct, hazePct)`; `rzApplyMapSharpen`/
`rzApplyMapHaze` setzen je eine Größe und behalten die andere. Einstellung
`map_haze` (Zwillinge `anim-ohaze`/`anim-mhaze` wie bei der Schärfe, `_sharpSync`
kennt beide Paare); Render-Kopf `sharp_block` ruft `rzApplyMapLook`. *Looks* =
`_LOOKS_()` in module.js (Funktion, nicht `const` — `bindSetting` ruft `_lookSync`
schon beim Aufbau, eine `const` wäre dort noch in der TDZ): drei Sätze aus sieben
Reglern, `_lookSetzen` löst je Regler input+change aus (Projekt + Undo über
`bindSetting`), `_lookSync` zeigt den passenden Namen oder „Eigene". Ein Look ist EIN
⌘Z-Schritt: `_lookSetzen` pusht vorher einmal und setzt `window.__rzUndoSammeln`,
solange die Regler gestellt werden; `bindSetting` pusht dann nicht (Echt-App-Test
17.09.: vorher sieben Schritte). Nichts davon wird selbst gespeichert.
**Undo-Diagnose (17.09.2026):** `createUndoController` schreibt jeden Push
(`[undo] push <Label> · Stapel n · erzwungen`) und jedes Undo (`[undo] ↶ <Label> ·
Stapel danach n · Unterschiede: schlüssel:neu→alt`, flach, max. 8) über `applog` ins
app.log — Tester-Meldungen „⌘Z tat nichts" lassen sich damit nachlesen. Web-Karten-Export: weder Relief noch Dunst (Leaflet, nur
CSS-Filter). Wächter: `tests/test_karten_optik_relief_dunst.py`.

**Luftbild-Optik auf Sentinel (07.09.2026):** `applyAdjust` gibt der Ebene
`rz-raster-sentinel` die Regler als Abweichung vom Werk (`a − DEF`), Python
`stack_style` ebenso (`_sen`). Werk 25/8/0/0 lässt Sentinel unverändert (mit
den Werkswerten direkt wurde das Meer schwarz, 05.09.); in der Schwarm-
Übersicht (nur Sentinel sichtbar, Landesdienste ab Zoom 12) reagieren die
Regler damit wieder. „Beleuchtung (Tageszeit)" (`anim-mc-light-row`) ist nur
bei `engine === "mapbox"` sichtbar. Wächter `tests/test_sentinel_stack.py`.

**Straßen-Geometrie in der Schalter-Heuristik (05.09.2026):** `applyHideLabels`
(Vorschau) und `hide_labels_block` (Render) nehmen auf Vektor-Stilen jetzt
auch `line`-Ebenen mit Präfix road/highway/street/path/bridge/tunnel/… (→
Straßen) und rail/railway/ferry/aerialway/… (→ Verkehr). Eigene Ebenen werden
vorab ausgenommen (`preview-|track-|mtrack|schwarm|anim-|ghost|dot-|rz-dim|…`) —
sonst hätte „Straßen aus" die Strecke `track-line` mit ausgeblendet.

**macOS „Lokales Netzwerk"-Dialog (04.09.2026):** Beim ersten Start der
notarisierten v0.9.652 fragte macOS 26, ob die App „nach Geräten in lokalen
Netzwerken suchen" darf. Die App bindet nur `127.0.0.1` (Media-/Kachel-Server)
und spricht sonst nur Internet-Dienste an; WebKit wertet aber die erste
Verbindung der WebView auf `http://127.0.0.1:<port>/tile/…` als lokales Netz.
Der Dialog kommt je Signatur einmal (TCC-Eintrag hängt an Bundle-ID +
Signatur); „Erlauben" ist nötig für die Kachel-Weiche. Im USER_GUIDE (FAQ) in
DE/EN/ES erklärt. Kein Code-Workaround bekannt, der ohne Weiche auskäme (CORS).

**MapLibre-Fallstricke (beide gelöst, beide Wächter in `tests/test_kartenanbieter.py`):**
- `setTerrain()` während einer Kamerafahrt → „reading 'wrap'", danach
  „Attempting to run(), but is already running" bei jedem Bild. Gelände erst
  nach `moveend` setzen (`applyTerrain`, `rzApplyMapTerrain`).
- `setStyle()` mit aktivem Gelände → Gelände kam nie zurück. Vor dem Wechsel
  `map.stop()` + `setTerrain(null)`, nach `style.load` neu anhängen.

**Prüfen:** `tests/test_kartenanbieter.py` (ohne Netz), `scripts/check_map_sources.py`
(eine echte Kachel je Quelle, mit Netz).

### Mapbox-Karten

- Pro Modul **eigene Map-Instanz** im `#map-canvas`-Div
- Beim Modul-Wechsel: `map.remove()` (im Cleanup) → spart Memory
- Mapbox-Token aus Python via `api().get_mapbox_token()`

### State im Frontend

**Animator:** nur lokal in der Mount-Closure (currentGpx, pollTimer)
**Geotagger:** lokal: `photos[]`, `matches[]`, `selectedPath`, `refMode`, `markers[]`

Marker-Updates: bei jedem Offset-Wechsel werden **alle Marker entfernt + neu gezeichnet**. Bei <50 Fotos performant; ab 500+ wäre Marker-Pool sinnvoll (TODO).

### Debounce

Manuelle Offset-Inputs → `debounce(updateMatches, 80)` damit nicht bei jedem Tastendruck eine Match-Berechnung läuft.

### Workspace-Clear-Registry (v0.9.155)

Statt drei modul-eigener „↺ Workspace leeren"-Buttons gibt es **ein zentrales
rotes ✕** in der GPX-Bar (`ui/js/gpx-bar.js`, neben dem GPX-Namen). Mechanik:

- `window.__workspaceResetters` (Set) + `window.registerWorkspaceResetter(fn)` —
  jedes Modul registriert beim IIFE-Init seine Reset-Funktion
  (`_animClearWorkspace`, `_tmapClearWorkspace`, `_gtClearWorkspace`).
- `window.clearWorkspaceGlobal()` zeigt EIN Bestätigungs-Modal
  (`confirmClearWorkspace(null, …)` → `confirm_all`-Text), ruft dann **alle**
  Resetter (`await`, einzeln try/catch) und zum Schluss `clearGlobalGpx()`
  (leert GPX-Name + Session, triggert `onGpxLoaded` mit leerem Pfad).
- **Warum das auch für nicht-gemountete Module greift:** Modul-IIFEs werden nur
  1× geladen — beim Modul-Wechsel tauscht `app.js` nur das DOM, die Closures
  (inkl. `photos[]`, `currentGpx`, `map`) überleben. Die Resetter sind deshalb
  DOM-tolerant (`document.getElementById(...)?...` in try/catch), damit sie auch
  no-op-sauber durchlaufen wenn ihr DOM gerade nicht im Baum hängt.
- **Höhen-Animator** registriert keinen eigenen Resetter — er hängt am
  `onGpxLoaded`-Empty-Handler, der durch das abschließende `clearGlobalGpx()`
  feuert.

Der `data-gpxbar="clear"`-Pfad (alt: nur Track entfernen) bleibt als Legacy-
Fallback im `_bindEvents`-Switch erhalten, das Template nutzt jetzt aber
`data-gpxbar="clearws"` → `clearWorkspaceGlobal()`.

### Quelldatei-fehlt-Banner (v0.9.305)

**Problem:** Module holen den Track nicht einheitlich. `animator` zeichnet aus
den per `onGpxLoaded({path, data})` **gepushten** `data.coords` (robust gegen
fehlende Datei). `tourmap`/`heightanim`/`geotagger`/`gpxinspect` rufen dagegen
ihre eigene Bridge mit dem **Pfad** (`tourmap_load_gpx`, `heightanim_load_gpx`,
`geotagger_load_gpx`, `gpxinspect_load`) und re-lesen die Datei von der Platte.
Ist die Quelle weg (externe Platte ab, Datei verschoben), liefen diese Module
still in einen leeren/falsch wirkenden Zustand (Karte auf Europa, leeres
Höhenprofil, „Kein Track geladen", Stats „—").

**Lösung (Marc-Wahl „Lösung 3" = ehrliches Banner, kein stiller Snapshot-Fallback):**
- Globales Banner `#source-missing-banner` in `ui/index.html` (parallel zum
  `update-banner`), CSS warnend-orange in `ui/css/app.css`.
- Helper in `ui/js/gpx-bar.js` (global): `window.isMissingFileError(err)`
  (Regex auf ENOENT-Signaturen), `window.showSourceMissingBanner(path)`,
  `window.hideSourceMissingBanner()`. „Datei neu wählen" ruft `window.pickGpx()`.
- Verdrahtung: `loadGlobalGpx` (zentral, Erfolg → `hideSourceMissingBanner`,
  Fehler → bei Missing-File `show…` statt Toast) + die vier Modul-Load-Fehler-
  pfade. i18n-Key `app.source_missing` (de/en/es).
- **Hinweis für später (nicht umgesetzt):** Die saubere Variante wäre, alle
  Module auf die gepushten `data.coords` umzustellen (Single Source of Truth,
  wie `animator`) bzw. auf `gpx_snapshot_path` (jede Session legt eine lokale
  Kopie unter `sessions/<hash>.gpx` ab). Das Banner ist die bewusst gewählte,
  transparente Zwischenlösung.

### „Frag GPS Studio“ — Hilfesuche ohne Sprachmodell (19.10.2026)

Ein Fragefeld durchsucht das Handbuch und die Beschriftungen der Knöpfe; „Zeig mir“ springt zur Stelle in der App.
Offline, ohne Bibliothek von außen, in de/en/es (Sprache der App, Rückfall Deutsch).

**Dateien**
- `ui/js/fragen.js` — Index, Suche, Panel, „Zeig mir“, Ziel-Tabelle `ZIELE`. API: `window.rzFrag.{oeffnen(text),
  schliessen(), suchen(frage, max), zeigMir(zielId), handbuchBereit(), ziele()}`.
- `core/hilfesuche.py` — zerlegt die **HTML**-Fassung des Handbuchs (`docs/USER_GUIDE[.en|.es].html`, nur sie liegt im
  Bündel) in Abschnitte (Anker = `id` der Überschrift, Überschriften-Pfad ohne Emojis) und Absätze (p, li, blockquote,
  Tabellenzeile, Bildunterschrift; `pre` bleibt draußen). Dazu `benutzte_schluessel()`: i18n-Schlüssel, die in
  `ui/js/*.js` und `modules/*/ui/*.js` wörtlich vorkommen. Beides zwischengespeichert.
- Brücke `Api.hilfe_handbuch()` → `{sprache, abschnitte, bloecke, schluessel}`; Sprung ins Handbuch weiter über
  `open_user_guide(anker)`.
- Einstiege: ⌘K / Strg+K (Fenster-Listener in der Capture-Phase, früh registriert — der Animator legt sonst auf „K“
  einen Keyframe), Knopf `#topbar-frag` in der Kopfzeile (wird bei Platzmangel als Stufe 0 von
  `passeTabsAnBreiteAn()` zur Lupe, Klasse `.topbar.frag-kurz`), Menü „Hilfe → Frag GPS Studio …“ (`app.py`,
  `menu.frag`), Fragefeld im Fenster „Erste Schritte“ (`rzFrag.feldHtml/feldVerbinden`).

**Suche** — drei Quellen in einem BM25-Index (k1 1,2, b 0,6): Ziel-Tabelle (Aufschlag ×1,5), Handbuch-Absätze (der erste
Absatz eines Abschnitts trägt die Überschrift als Kopf), Knopf-Beschriftungen aus i18n (×0,7; nur benutzte Schlüssel,
ohne Meldungen/Fehler/Tooltips, Tooltip wird als Text angehängt). Kopf zählt dreifach, Überschriften-Pfad einfach.
Wörter: klein, ä→ae/ö→oe/ü→ue/ß→ss, Akzente weg, „9:16“→„9x16“, Stoppwörter (`frag.stoppwoerter`), leichtes Stemming je
Sprache. Je Fragewort zählt der beste Treffer aus: genau (1,0), Synonym (`frag.synonyme`, 0,7), Wortanfang (0,6),
deutsches Wortende/Kompositum (0,5). Bonus für Treffer mit mehr Fragewörtern; Handbuch je Abschnitt nur der beste
Absatz. Index entsteht beim ersten Öffnen (~20 ms + ~30 ms Handbuch), eine Frage braucht ~1–2 ms.
Ein Handbuch-Treffer bekommt „Zeig mir“, wenn alle Wörter einer Ziel-Beschriftung in seiner Überschrift stehen
(Ausnahme `kopfLink: false` für zu allgemeine Wörter wie „Einstellungen“).

**„Zeig mir“** — `zeigMir()`: Modul wechseln (`switchMod`), ggf. auf Tour (`__rzAnimCoords`) prüfen, `vorher()`
(Archiv-Reiter wählen, Track-Editor über `window.__rzAnimTrackEditor` öffnen), Element suchen, dann `aufdecken()`
(Akkordeon-Abschnitt per Klick auf seinen Kopf, `<details>` öffnen, ausgeblendete Seitenleiste einblenden) und
`hervorheben()` (Klasse `.rz-zeigmir`, pulsierender Rahmen, nach 2,8 s weg). Ergebnis `{ok, grund}` mit `grund` =
`track` | `auswahl` | `unsichtbar` — das Panel zeigt dazu die Erklärung (`frag.braucht_track`, `frag.braucht_auswahl`,
`frag.nicht_sichtbar`). Beschriftungen ohne Tabelleneintrag: Modul aus dem Schlüssel-Präfix (`MODUL_VON`), Suche nach
dem Text im DOM des Moduls (`sucheLabel`).

**Neues „Zeig mir“-Ziel anlegen**
1. Eintrag in `ZIELE` (`ui/js/fragen.js`): `id`, `modul` (Slug oder `null`), `label: [i18n-Schlüssel, Rückfall]`,
   `ort: [[Schlüssel, Rückfall], …]` (Anzeige „Modul › Abschnitt“), `tip` (oder `null`), `finde: () => Element|null`.
   Optional: `braucht: "track"|"auswahl"`, `vorher: async () => {…}`, `markiere: (el) => Element` (z. B. `reihe` = die
   ganze Zeile eines Häkchens), `kopfLink: false`.
2. Suchwörter `frag.w.<id>` in `i18n/de.json`, `en.json`, `es.json` (Leerzeichen-getrennt, Umgangssprache und
   Synonyme, gern Formate wie „9:16“).
3. Prüfung in `tests/test_frag_gps_studio.py` ergänzen (Frage → Ziel oben, „Zeig mir“ → `.rz-zeigmir` am Element).

---

## 6 · Build & Distribution

### Dev-Build (Source-Tree)
```bash
./run.sh        # erstes Mal: venv + pip + playwright; danach: app starten
```

### Release-Build (`.app`)
```bash
./build.sh
# → killt laufende App
# → pyinstaller spec → dist/Reisezoom GPS Studio.app
# → cp -R nach /Applications/
# → codesign --force --deep --sign -
# → xattr -dr com.apple.quarantine
```

### `ReisezoomGPSStudio.spec` Erklärung

**Wichtige Eintragspunkte:**
- `data_files` — `os.walk("ui")` sammelt alle UI-Files mit erhaltener Struktur, plus `docs/USER_GUIDE.html` (für in-App-Hilfe)
- **`collect_data_files("imageio_ffmpeg")`** — **packt das gebündelte ffmpeg-Binary mit ein** (~30 MB). Damit müssen Endnutzer kein eigenes ffmpeg installieren.
- `hidden` — plattform-conditional:
  - macOS: pywebview Cocoa + pyobjc-Frames (`Foundation`, `AppKit`, `WebKit`)
  - Windows: `webview.platforms.edgechromium`, `clr_loader`, `pythonnet`
  - Linux: `webview.platforms.gtk` / `webview.platforms.qt`
  - Universal: `playwright`, `imageio_ffmpeg`
- `excludes` — Müll aussortieren (tkinter, Qt, scipy, matplotlib)
- `BUNDLE` (nur macOS): Plist-Einträge:
  - `NSHighResolutionCapable: True` (Retina)
  - `NSRequiresAquaSystemAppearance: False` (Dark-Mode-fähig)
  - `NSAppTransportSecurity` → `NSAllowsArbitraryLoads: True` (Mapbox-CDN, gestreamte Tiles)
- **EXE-Icon**: `.ico` auf Windows, `.png` auf Linux (auto-detect via `_sys.platform`)

### Was im Bundle steckt (v0.3.3, macOS ~213 MB)
- Python 3.14 minimal + alle Deps (~120 MB)
- UI als Resource-Dateien (Source-Form, ohne Bundler)
- **ffmpeg-Binary** in `Contents/Frameworks/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v7.1` (~30 MB)
- Playwright-Driver (~30 MB) — Chromium-Browser wird beim ersten Render nachgeladen (System-Cache `~/Library/Caches/ms-playwright/`)
- `docs/USER_GUIDE.html` (~30 KB) für die in-App-Hilfe
- KEIN Chromium (~92 MB) → wird beim ersten Render via `playwright_install_chromium()`-Bridge nachgeladen (~150 MB, einmalig, in den System-Cache)

**Resultat: 213 MB `.app`** seit v0.3.2 (vorher 166 MB; +47 MB durch ffmpeg-Bundling).

### Cross-Platform-Distribution (live seit v0.2.1)

#### GitHub-Actions-Workflow `.github/workflows/release.yml`
Bei jedem Tag-Push (`vX.Y.Z`) bauen drei Jobs parallel:
- `build-macos` auf `macos-14` (arm64) → DMG-Installer via `create-dmg`
- `build-windows` auf `windows-latest` → ZIP via `Compress-Archive`
- `build-linux` auf `ubuntu-22.04` → tar.gz

**Feste Dateinamen der Release-Artefakte:**
- `ReisezoomGPSStudio-macos.dmg`
- `ReisezoomGPSStudio-windows.zip`
- `ReisezoomGPSStudio-linux.tar.gz`

Der Workflow erstellt auf einen Versions-Tag (`vX.Y.Z`) automatisch ein GitHub Release mit diesen drei Artefakten. Die offiziellen Downloads werden vom Maintainer zusätzlich auf reisezoom.com gespiegelt (erreichbar über die `s.reisezoom.com`-Shortlinks).

### Codesigning (noch nicht produktiv)

Aktuell: **ad-hoc signiert** (`codesign --force --sign -`) — Gatekeeper warnt beim ersten Start, User muss Rechtsklick → Öffnen. SmartScreen unter Windows analog. Für reibungsfreie Distribution wäre nötig:
- **macOS**: Apple Developer ID Cert (99 $/Jahr) + Notarization
- **Windows**: Code Signing Certificate (~200 $/Jahr Sectigo/SSL.com)
- Beide: in CI-Pipeline via GitHub Secrets

---

### Dialoge stapeln sich (v0.9.499)

`openModal()` in `ui/js/util.js` bedient **ein** Overlay im HTML. Bis v0.9.498
überschrieb jeder neue Dialog dessen Inhalt, und `close()` machte alles zu. Das traf
einen alltäglichen Weg mit drei Klicks: Einstellungen öffnen → etwas ändern → „Wie
bekomme ich einen Token?" → „OK" — und der Einstellungsdialog war weg, samt Änderungen.

`_modalStack` legt den vorherigen Zustand beiseite. Zwei Dinge, die dabei leicht
übersehen werden:

1. **Eingetippte Werte stehen nicht im Markup.** `innerHTML` bringt `<input value="…">`
   aus dem *Attribut* zurück, nicht aus der Eigenschaft. Vor dem Wegsichern werden
   deshalb alle Felder ins Attribut gespiegelt — sonst käme der Dialog zwar zurück, aber
   mit den Werten von vor der Bearbeitung. Derselbe Verlust, nur unauffälliger.
2. **Ereignis-Handler kommen nicht zurück.** Wer einen Dialog über einem anderen öffnet,
   gibt `restorePrevious` mit — eine Funktion, die die Knöpfe des unteren Dialogs neu
   verdrahtet. Für die Einstellungen ist das `_bindSettingsModalHandlers()`, das genau
   deshalb aus `openSettingsModal()` herausgelöst wurde.
3. **Seit 28.11.2026: ohne `restorePrevious` kommen die echten Knoten zurück.** Der Stapel hebt Rumpf und
   Fußzeile zusätzlich als DOM-Knoten auf (Handler bleiben dran) und merkt sich `closeEl.onclick`/`overlay.onclick`
   des unteren Dialogs. Ohne `restorePrevious` werden die Knoten zurückgesetzt, mit `restorePrevious` wie bisher das
   HTML (sonst hinge jeder `addEventListener` beim Neu-Verdrahten doppelt). × und Daneben-Klick gehören danach in
   beiden Fällen wieder dem unteren Dialog — vorher hingen sie am oberen, und das `onClose` des unteren lief nie.
   Gefunden im Klicktest: Datei per Finder geöffnet, während „Neu in GPS Studio …“ offen war → Archiv-Frage darüber →
   danach „Nein, danke“ tot, × ließ den Start (der auf das `onClose` wartet) hängen. Test: `tests/test_dialog_stapel_knoepfe.py`.

`closeAllModals()` räumt den ganzen Stapel. **Nicht** über `openModal({}).close()`: Bei
offenem Dialog legt `openModal` den aktuellen Zustand auf den Stapel, und `close()` holte
ihn sofort wieder hervor — das Fenster blieb offen. (Dieser Fehler steckte in meiner
ersten Fassung und fiel erst durch `scripts/selftest_dialoge.py` auf.)

### Render schreibt nie direkt an den Zielort (v0.9.499)

ffmpeg schrieb ab dem ersten Bild an den Pfad aus dem Speichern-Dialog. Drei Wege
führten dort zu einer Ruine:

* **App schließen während des Renders.** Das Abbruch-Signal wird nur ZWISCHEN zwei
  Bildern geprüft; ein 4K-Bild dauert Sekunden, die 0,8 s bis zum `os._exit(0)` reichen
  praktisch nie. ffmpeg schrieb sein Fragment zu Ende — abspielbar, aber abgeschnitten.
* **Fehler mitten im Lauf.** Aufgeräumt hat nur der `RenderCancelled`-Zweig, nicht der
  allgemeine Fehlerpfad; dort blieb zusätzlich ffmpeg unabgeholt stehen.
* **Ein älteres Video am selben Platz** war ab dem ersten Bild überschrieben, auch wenn
  der neue Lauf danach scheiterte.

Jetzt schreibt ffmpeg in `<ziel>.rzpart` (`_teildatei()`), und erst der fertige Film
wandert mit `os.replace` an seinen Platz (`_fertigstellen()`). Gleicher Ordner, damit das
in einem Zug geschieht. `_teil_wegraeumen()` räumt in beiden Fehlerzweigen auf und fasst
das **Ziel** dabei nie an.

⚠️ Gilt für **beide** Render-Wege (`render()` und der Multi-Track-Pfad) — geprüft in
`tests/test_render_teildatei.py`, inklusive einer Prüfung am Quelltext, dass kein Aufruf
mehr direkt auf `cfg.output_path` zeigt.

#### Geschwindigkeit des Archivs (v0.9.500)

Ein Nutzer mit 4835 Touren meldete, dass Kacheln, Liste, Karte und Statistik
beim ersten Aufruf lange brauchen. `scripts/bench_library.py` misst das
nachvollziehbar (Voreinstellung 5000 Touren mit echtem Streckenverlauf) —
**vor** jeder Änderung messen, sonst repariert man das Falsche.

| Wo die Zeit hinging | vorher | nachher |
|---|---|---|
| Kacheln / Liste (200 sichtbar) | 49 ms | 9 ms |
| Fortschritt Kartenbilder (alle 5 s!) | 131 ms | 2 ms |
| Vorschaubilder je Abfrage | 78 ms + 8 MB | 0 (zwischengespeichert) |

Die vier Ursachen, alle derselben Art — es wurde mehr geholt als gebraucht:

1. **`query()` lud alles und schnitt in Python.** Für 200 Kacheln wanderten
   5000 Zeilen durch den Speicher. Jetzt `COUNT(*)` plus `LIMIT/OFFSET`.
2. **`geom` kam immer mit**, obwohl `_to_dict` es ohne `with_geom` sofort
   verwarf — ~1,6 KB je Zeile. Die Spaltenliste ohne `geom` baut
   `_spalten_ohne_geom()` einmalig aus `PRAGMA table_info`, damit eine neue
   Spalte nicht vergessen werden kann.
3. **`map_thumbs_pending()` / `orte_fehlen()` bauten volle Zeilen, nur um
   `len()` zu bilden** — im 5-Sekunden-Takt, dauerhaft, und die ganze Zeit lag
   dabei `_DB_LOCK` auf allem anderen. Dafür gibt es jetzt `…_count()`.
4. **`_to_dict` machte einen `stat()` je Zeile** (`d["exists"]`). Bei einer
   abgezogenen Platte — genau dem Fall, für den `missing_since` erfunden wurde —
   heißt das sekundenlanges Warten bei **jedem** Tastendruck. `missing_since`
   weiß dasselbe und steht schon in der Zeile.

Dazu in `app.py`: `_lib_thumb_url` legt die kodierten Bilder in einen gedeckelten
Zwischenspeicher (Schlüssel mit Änderungszeit, damit ein neu geholtes Kartenbild
sofort sichtbar wird), und `_session_hashes()` liest `sessions.json` nur noch neu,
wenn sie sich geändert hat.

**Belegt statt nur gemessen:** `tests/test_library_umbau.py` prüft die
Gleichwertigkeit (gleiche Reihenfolge beim Blättern, keine verlorene Spalte,
`…_count()` == `len(…)`, `exists` ohne Plattenzugriff). Eine Optimierung ohne
diesen Nachweis ist eine unbelegte Wette — und die fällt still aus.

⚠️ **Regel:** Wer eine neue Abfrage einbaut, misst sie mit `bench_library.py`
gegen 5000 Touren. Was die Oberfläche im Sekundentakt aufruft, darf nichts
holen, was sie nicht anzeigt.

## 7 · Tests

### Tests laufen lassen
```bash
.venv/bin/python scripts/run_tests.py            # alles, was laufen kann (~15 s)
.venv/bin/python scripts/run_tests.py --list     # nur auflisten
.venv/bin/python scripts/run_tests.py --alle     # auch die bedingten (echte Renders), ohne Netz-/Schlüssel-Prüfung
.venv/bin/python scripts/run_tests.py --langsam --parallel=3   # zu dritt gleichzeitig; Render/Zeitmessung danach einzeln (Nachtlauf)
.venv/bin/python scripts/run_tests.py --langsam  # mit den echten Renders („langsam“), Netz/Schlüssel weiter geprüft — so läuft die Nacht-Suite (seit 09.10.2026)
.venv/bin/python scripts/run_tests.py test_core  # gezielt, Teilname genügt
```

`run_tests.py` findet die Dateien selbst. **Kein pytest** — jeder Test ist ein
eigenständiges Skript, das mit `sys.exit(0|1)` endet, und genau das wird ausgewertet.
Läuft ein Test gerade nicht (kein Netz, kein Token, echter Render), wird er
**mit Grund** übersprungen und am Ende aufgeführt. Ein Test kann sich auch selbst
überspringen: `sys.exit(77)`, letzte Ausgabezeile = Grund (z. B. die Takt-Tests, wenn
der Rechner schon ohne Prüflast den Bildschirmtakt nicht schafft).

Jeder Test bekommt einen **eigenen Temp-Ordner** (`TMPDIR`), den der Läufer danach
löscht — auch nach Abbruch/Zeitlimit bleibt nichts liegen. Geteilte Vorlagen (Kachel-Cache
der Testumgebung, `tests/szene_umgebung.py`) liegen im gemeinsamen Temp, Pfad in
`RZ_TEST_VORLAGEN`. Wer Tests **direkt** startet (ohne Läufer), räumt selbst auf.

⚠️ **Testumfang proportional zur Änderung** (Marc-Regel, 29.08.2026): Die
**volle Suite** läuft nur bei großen Umbauten und vor Releases/Builds. Bei
kleineren Änderungen laufen nur die **betroffenen Wächter** — also gezielt
`run_tests.py <teilname>` bzw. das passende `scripts/selftest_*.py`, bei
Oberflächen-Code zusätzlich `check_ui_fallen.py`. Vor jedem `./build.sh` und
im Release-Gate (`release_check.sh`) bleibt die volle Suite Pflicht.

⚠️ **Warum es diesen Runner gibt:** `release_check.sh` rief lange genau EINE Datei aus
`tests/` auf. Die übrigen siebzehn startete kein Skript — sie liefen also auch lokal
nie, und niemand bemerkte, dass zwei davon längst rot waren. Darunter die
End-to-End-Tests für den Geotagger, also für den einzigen Programmteil, der fremde
Dateien unwiderruflich überschreibt.

**Regel:** Ein neuer Test kommt nach `tests/` und läuft damit automatisch mit.
Ein neues **Modul** dagegen muss in `scripts/selftest_ui.py` eingetragen werden
(`MODULES_TO_TEST` **und** die `panel_id`-Abbildung) — `check_module_coverage.py`
erzwingt das, seit auffiel, dass `gpxinspect` und `webkarte` dort nie standen und
folglich von keinem Test je geladen wurden. Braucht er
etwas Besonderes, gehört er in `BEDINGT`. Ein Test, der die Wirklichkeit nicht mehr
abbildet, wird **nachgezogen, nicht abgeschaltet** — und wenn man ihn nachzieht, so, dass
er weiterhin den echten Weg prüft (siehe `test_app_start.py`: der arbeitet jetzt mit
frischen Kopien, damit der Vorschaubild-Worker wirklich arbeiten muss, statt aus dem
Zwischenspeicher bedient zu werden).

**Zeitlimit und Nachtlauf (06.10.2026):** `run_tests.py` bricht jede Testdatei nach 30 min ab (`RZ_TEST_ZEITLIMIT_S`) und zählt sie als rot — ein hängender Test hatte die Nacht-Suite fast 3 Stunden blockiert. `scripts/nachtlauf.py` startet die Suite mit eigener Umgebung (`_umgebung()`): launchd liefert nur `/usr/bin:/bin:/usr/sbin:/sbin`, ohne `/opt/homebrew/bin` fehlten node/ffmpeg/ffprobe und 38 Tests wurden rot, ohne dass am Code etwas war. Dazu `RZ_NACHTLAUF=1`: Tests schauen dann nicht in Schreibtisch/Downloads — macOS fragt einen Hintergrundprozess dort nach der Erlaubnis, und der Test wartet, bis jemand klickt.

**Bibliothek der Kopie (07.10.2026):** `spiegeln()` biegt `bibliothek.json` in der Kopie auf deren eigene `Bibliothek/` um. Der Zeiger kam mit festem Pfad auf die Bibliothek des Arbeitsordners mit — Tests, die ihr Prüfprojekt in `ROOT/Bibliothek/projekte.json` anlegen (`test_gruppen_projekt`, `test_reise_dauer_vorschau`), fanden die Projektkarte nicht, weil die App aus dem Arbeitsordner las; und die Suite schrieb nachts dorthin.

**Zoom in Keyframes, die aus der laufenden Karte gerechnet werden (07.10.2026):** `value_absolute` ist immer der Vorschau-Zoom; `_zoomEffectiveOffset` legt im Render `_rzZoomShift()` drauf. Wer einen Zoom aus der Karte selbst holt (`cameraForBounds`, `effectiveFitZoomBase() + zoom_offset`) und als `value_absolute` speichert, muss den Zuschlag vorher abziehen — sonst ist das Video um ihn zu nah (`_haltKeyframes` → `bei()`, `_standardKeyframes` → `zV()`).

**Rückmeldungen aus GPS Studio Web (07.10.2026) — Schnittstellen, die das Web nutzt:**
- `Api.schnellvideo_fotos(path, n_max, quellen, art, alle)`: ein Eintrag in `quellen` darf ein Objekt `{path, bei?, text?}`
  sein. `bei` (0…1, Punktanteil wie überall) legt das Foto fest an diese Stelle (Ausgabe `manuell: true`, bleibt auch
  ohne `alle` in der Auswahl); `text` kommt als `text` zurück und ist die Bildunterschrift — `sofortbildSchild`,
  `fotostoppSchilder` und das Bild im Bild nehmen sie unverändert (kein Kürzen am Komma), das Logbuch überschreibt sie
  nicht (`__eigenText`, wird vor dem Speichern entfernt).
- `rzSchnellVideo(pfad, opts)`: `opts.fotoArt` (`gross|sofortbild|pip`), `opts.sofortGroesse` (16–80, Standard 24),
  `opts.fotoPause` (`heran|stehen`); gemerkt in `schnellvideo_letzte` als `foto_art`, `sofort_groesse`, `foto_pause`.
  Kein Dialogfeld (F-14: die Fotoart bringt die Vorlage).
- Schild-Feld `stopp_kamera` (Standard `true`): `false` = Fotostopp ohne Heranfahren — `_fsWerte().kamera`, in
  `_haltKeyframes` wird für diesen Halt nichts gelegt (der Halt in der Tempo-Kurve bleibt). Editor: „Kamera fährt heran“.
- `photos_load` → `cphotos.load_photos_with_gps` liefert zusätzlich `ohne_gps` (Pfade, höchstens 2000);
  `_animSignsFotosOhneOrt` fragt und legt sie als Sofortbild an die Strecke (`photos_time_anchors`, sonst gleichmäßig).
- `projekt_exportieren(…, kontext="frei:…")` → `_frei_exportieren`: Projekte des Kontexts + Haupt-Etappe
  (`animator.haupt_etappe`, auch in `projektpaket._etappen_einpacken`) + `frei.json`; `_umschlag_einspielen` erkennt
  `frei.json` → `_frei_einspielen` (neuer Kontext, kollidierende IDs bekommen einen Zusatz, `_etappen_auspacken` biegt
  auch `haupt_etappe.gpx_path` um). `umschlag_bauen(extra={name: bytes})` für zusätzliche Paketdateien.
- Schritt-/Render-Modus: `fitTrackPreview` und `_animFitAllTours` nie animiert; `__rzPreviewStep.seek` stoppt eine
  laufende Kamerafahrt (`map.stop()`). Wächter `tests/test_schrittmodus_fahrt.py` (der Fehler selbst ließ sich lokal
  nicht nachstellen).

### Test-Fixtures regenerieren
```bash
python tests/make_test_photos.py
```
Erzeugt 6 JPGs mit EXIF-Zeitstempeln an exakten Track-Punkten + `_meta.json` mit erwarteten Lat/Lon-Werten.

### Linting (ruff)
Python-Code-Wächter mit **hohem Signal** (echte Bug-Fänger: ungenutzte Importe/
Variablen, undefinierte Namen/Tippfehler, bugbear) — **kein** Stil-Genörgel. Config:
`ruff.toml` (kompakte Einzeiler-Schreibweise ist Absicht und bleibt erlaubt).
```bash
.venv/bin/ruff check .          # prüfen
.venv/bin/ruff check . --fix    # sichere Funde automatisch beheben
```
Läuft auch in CI (`.github/workflows/lint.yml`) bei jedem Push — **separat** von
release.yml, blockiert also weder Build noch Release (nur ✗-Hinweis am Commit).
Seit 02.10.2026 prüft auch der lokale `.git/hooks/pre-push` mit `.venv/bin/ruff check .` (nach dem
Testernamen-Wächter) und bricht den Push bei Funden ab. Der Hook ist nicht versioniert — auf einem neuen Rechner
`pip install ruff` in die `.venv` und den Block aus dieser Beschreibung nachtragen.

### CI-Stand
- **Release** (`release.yml`): Tag-Push → macOS-DMG + Windows-EXE → GitHub-Release.
- **Lint** (`lint.yml`): Push/PR → ruff (informativ, nicht-blockierend).
- **Win-Install-Smoke** (`test-windows-install.yml`).
Manuelle Test-Runs (oben) vor jedem Commit / Build weiterhin empfohlen.

---

## 8 · Pflicht-Regeln für Änderungen

### Testumgebung und Testrechner (25.09.2026)

- **Beta-Tester-Rückmeldung 25.09.2026 (Overlay-Zeit):** ⏱-Felder: `.ov-bis-art` (s | vor_ende) → `bis = {art:"video_ende", wert}` bzw. `_ovAnkerAusZeit`; `_ovZeitFelderPruefen` gibt Gültigkeit zurück, `_ovZeitFelderBinden` fängt IMMER ab (auch ohne eigene Zeit → die Box bekommt `zeit`) und speichert nur Gültiges; `_ovZeitFelderSync` zeigt `video_ende`-Enden als „vor Ende“. Balkentext `mitSek()` in `_ovSpurJetzt`. Blenden: `blendeart` (JS) / `_blendeart` (Python) lesen „pop“ als „both“; UI bietet none/fade/both (+ verstecktes `pop` für alte Werte im Select). `_ovSpurGezogen` speichert beim Kürzen keine Blenden mehr (Ursache: Box verlor die globale Dauer). `_ovBlendeEigenZeigen()` (in `renderOverlayPreview`) + „Auf die Dauer oben zurücksetzen“. Wächter: `tests/test_overlay_spur_ui.py` (neue Fälle), `test_overlay_boxen.py`, `test_overlay_boxen_szene.py` (Ausblendung vor dem Balkenende).
- **Befunde aus dem ersten Klicktest (25.09.2026, Wächter `tests/test_tester_befunde_2509.py`, WebKit mit echter Brücke):** Medien-Server-Typ nach Endung (`_media_typ`, vorher alles `video/mp4` → PNG kaputt); `letzte_tour` = `{pfad, bib}` in den Einstellungen (gesetzt in `session_open_for_track`; nur gültig für dieselbe Bibliothek — sonst öffnete jeder Test die Tour des vorigen, weil sich die Tests die Entwickler-Einstellungen teilen) als Rückfall in `letzte_sitzung` → Archiv öffnet Tour + `active_module`; Geotagger `countLabel` (HEIC, Einzahl), `_write_state["verortet"]` neben `done`; Versatz-Anzeige zweizeilig (`.osv-haupt`/`.osv-cam`); Schlüsselfelder `input.rz-schluessel` + `rzSchluesselFelder()` (util.js); Rückfrage `_gtAutotagFragen` (erst `fertig(w)`, dann schließen — sonst gewinnt `onClose`); **Zeitzone im Foto falsch**: `core.geotag.zone_im_foto_pruefen` (je Kamera, Zusatz-Versatz auf UTC-normierte Zeiten, ±3 h in 15-min-Schritten, streng), `Api._gt_zone_falsch` (berücksichtigt `cam_offsets`), UI `_zoneFalsch` im Hinweis-Kasten mit „Übernehmen“ → `_gtCamOffsets[kamera]`; Prüfstand `window.__rzGtZone`.

- **Codex-Lauf 3 + Eigentest 26.09.2026 (0.9.726, Wächter `tests/test_codexlauf3_*.py`, `tests/test_speichern_dialog_macos.py`):**
  - **macOS-Speichern-Dialog:** in `_macos_save_panel.show()` NIE Parameter der äußeren Funktion neu zuweisen (machte `default_name` lokal → UnboundLocalError im Hauptthread, jeder Dialog stumm). Der Test öffnet den echten NSSavePanel und schließt ihn per `abortModal` — die WebKit-Tests stubben `pick_save_path` weg.
  - **Kartenhöhe im Inspektor** über die Brücke `dem_hoehen` (`core/demsample`, Terrarium-Kacheln, Zoom nach Tourlänge z13…z10) statt `queryTerrainElevation` (liest nur geladene Kacheln der aktuellen Zoomstufe).
  - **Reise-Etappen:** `_reiseEtappenReihen()` (nr/d0/t0/name, `stage_stats`), Zusatztouren tragen `epochs`/`tz`, `_reiseSerieBauen` baut `epochS`/`tzOff` je Bahnpunkt. `art_stats` in der Reise leer.
  - **Fortsetzen:** `app._tour_pfad_aufloesen()` (Solo-Projekte tragen keine `gpx_paths`) in `projekte_liste` und `projekt_aktivieren`; `projektOeffnen(pid, modul, {stumm})` beim Start.
  - **Archiv:** Track-Check-Läufe haben eine `lauf`-Nummer, `_checkVerfolgen()` (400 ms) / `_checkFertig()` (Kopfzeile); Übersichtskarte mit Quelle `lib-tracks-pt` (eine Marke je Tour, Cluster, Linien ab z7–9); `library_fehler_fuer(paths)` für die Meldung nach Import ohne Punkte.
  - **Geotagger:** `geotagger_load_photos_from_folder(folder, recursive, ersetzen)`; Frage Ersetzen/Dazunehmen in `_gtOrdnerFragen`, Zurücksetzen erst nach erfolgreichem Laden (`_gtFotosZuruecksetzen`).
  - **Sonstiges:** Box-Fenster-Zeitfelder tragen `data-art` (Artwechsel behält den Zeitpunkt); Inspektor `updateUI()` synchronisiert den Punkte-Regler über `_reglerN`; Reiseroute-Stationen `_routeZeile`/geteilte Suche; `geocode_photon` fragt nur ohne Bezug nach, wenn nichts genau so heißt; `core/zeitzone.zone_fuer` kennt Kanaren/Madeira/Azoren; `Api._track_exportname()` für Track-Exporte; `testumgebung.sh starten` wartet auf das Ende einer beendeten Instanz, `build.sh` meldet `/Applications` an und `dist/` ab.
- **Codex-Komplettlauf 25.09.2026 (0.9.725, Wächter `tests/test_codexlauf_2509_{backend,szene,ui,animator}.py`):**
  - **Szene** (`core/szene.py`): `SZENE_MIN_BREITE = 640` — kleinere Vorschau → Szene rendert 640 CSS-px breit, `mode.zoomShift = log2(640/Vorschau)` (JS `_rzZoomShift()` gleicht Keyframes/manuelle Kamera/static_zoom aus; Ausschnitt gemessen identisch). `_warte_bereit`: Fortschritt nennt den Wartegrund, nach 15 s ohne `fitBase` einmal `window.__rzAnimFit`, nach 60 s Abbruch mit Meldung; fehlende Schild-Bilder nach 30 s → `__rzSzeneSchilderNichtAbwarten`. `_warte_zeile` loggt ok/pending/modal/fitBase/schilderLaden vor dem (gekürzten) GPX-Pfad. Animator: Render-Modus nimmt in `updateAnimatorViewport` immer das Render-Maß, Fit-Schwelle 60 px statt 200.
  - **Sortieren** (`ui/js/util.js`): `rzSortierbar(container, {zeile, griff, onEnde})` (Pointer-Events statt HTML5-DnD, das WebView2 mit `AllowExternalDrop=False` nicht liefert) + `rzSortPfeile` (▲▼). Genutzt von Stats-Feldern, Schildern, Reiseroute-Stationen, Zusatzspuren, „Touren zusammenführen“ (dort stoppt die Liste jedes HTML5-Drag-Event, damit die Import-Dropzone nie auslöst).
  - **Schwarm**: `_gruppenSync` stellt den Haupt-Track nach vorn (wie `rzSpuren.ausProjekt`), `_swPrevBauen` überspringt ihn per Pfad statt blind Mitglied 0. `_reiseBilanzZeigen` auch aus `_reiseAblegen`/Nicht-Reise-Zweig; Zeile unten trägt `data-quelle`.
  - **Ortssuche** (`core/route.geocode_photon`): exakter Ortsname (place/city/village…) schlägt Straßen; fehlt der Ort in der Antwort mit Bezugspunkt, einmal ohne fragen; Bezugspunkt = Nachbar-Station.
  - **Meeresmaske** (`core/tileproxy.apply_sea_mask`): zusätzlich Terrarium-Kachel gleicher Zoomstufe (bis z15); ≤ 0 m + dunkel-bläuliches PNOA-Pixel → transparent. Cache-Schlüssel `#sea2`.
  - **Inspektor-Heilen** (`modules/gpxinspect/ui/module.js`): Vorschau-Kasten → „✓ Übernehmen“; `_routeLiegtAn()` (Route-Enden ≤ 20 % der Lücke, 40–150 m, sonst gerade) gilt auch für „Reparieren“ im Track-Check; `tempoEntzerren(trocken)` zählt nur. Höhe: `_eleBasis`/`_eleGpsReihe()` halten das GPS-Original, solange die Punkte genau die übernommenen Höhen tragen.
  - **Import ohne Track** (`app.library_import_files`, `core/library.py`): unbekannte Endung → `abgelehnt`; `.txt/.json/.log` ohne Track → `kein_track` (kopiert, nie „schon da“); `EXPLIZITE_ORDNER` (Import-Ordner ohne Inhalts-Vorprüfung) + `fehler_grund()` → `grund` `keine_punkte`/`kein_track` in `errors()`.
  - **Erststart** (`app.py`, `core/umzug.noetig`): ohne `sessions.json` keine Migration; leere Stores zählen nicht als Altdaten. `ui/js/app.js versionAnzeigen()` ist die einzige Stelle, die die Versionsanzeige schreibt (vor `rzBibPruefen`, im Über-Dialog, bei Sprachwechsel).
  - **Sonstiges:** `HeightConfig` ohne `tz_name` (AST-Test prüft alle Config-Aufrufe in `app.py`); `_write_worker_run` zählt `write_coords or has_gps` als verortet; `_freier_dateiname()` in `pick_save_path` (`-2`, `-3`) + `_doppelte_endung_weg()`/`_export_stamm()`; `Api._cloud_korb_namen()` löst Papierkorb-Namen (auch altes Modell) auf; `window.rzCloudZustand` für die Einstellungen; Fotos: alte Karte wird in den neu gebauten `#foto-karte` umgehängt (`karteWeg()` als Rückfall), `abfrage()` liefert `ohne_koordinate` der gefilterten Menge; Geotagger `zeitzone_raten` liefert bei breitem Band `von/bis`, `geotagger_zeitzone_vorschlag` → `naheliegend` (`_gt_zonen_naheliegend`); Projekte `session_create_project` akzeptiert schwebende Kontexte und `"@aktiv"`; Animator `_animLeerAnzeigen()` beim Schließen; Daten-Animator `_haFahnenLegen` / `_wpFahnenLegen` (Kollisionsvermeidung); Dateischutz lässt eigene Temp-Ordner auch als `nutzer_ziel` durch.

- **Daten:** `scripts/testdaten_bauen.py [--wurzel ~/GPS-Studio-Test] [--neu]` baut `Quellen/` aus `tests/fixtures`, `tests/pruefsammlung/dateien` und fünf Komoot-Touren (per ID gesucht, die Namen tragen Emojis) plus erzeugten Fehlerdateien, Tagesdateien, Dubletten und Fotos (piexif, pillow-heif, ffmpeg); `SOLL-WERTE.md`/`soll-werte.json` aus `library.punkte_lesen` + `trackcheck.pruefen` + Logbuch.
- **Steuerung:** `scripts/testumgebung.sh einrichten | zuruecksetzen vorbefuellt|leer | starten | vorne | oeffnen <datei> | status | aufraeumen | cloud-einrichten`. `_alt/` behält nur die letzten 2 Stände (`ALT_BEHALTEN`, Marc 25.09.2026). `vorbefuellt` ruft `scripts/testumgebung_befuellen.py` (Dev-App mit `RZ_APP_ORDNER`, liest `Arbeit/archiv` ein, zwei Sammlungen, `SOLL-ARCHIV.md` aus der Datenbank = die Marken, die das Archiv wirklich zeigt).
- **`RZ_APP_ORDNER`** (`app.py`, `APP_ORDNER_UEBERSCHRIEBEN`): ersetzt `APP_SUPPORT` (auch im Dev-Modus), legt `TOURMAPS_DIR` hinein und setzt `Api.ARCHIV_KENNUNG = "ordner-<sha256[:12]>"` — die Schlüsselbund-Einträge (`core/cloud/keys.py`, Dienst + `feld:archiv`) gelten sonst rechnerweit. Start der installierten App: `open -n -a … --env RZ_APP_ORDNER=…`.
- **Testrechner-Sperre** (`core/dateischutz.py`, `testrechner_laden`/`_testrechner_grund`): `testrechner.json` `{"schreiben_nur_in": [...]}` im App-Ordner **der Test-App** (gilt seit 27.09.2026 nur mit gesetztem `RZ_APP_ORDNER`; die normale App ignoriert die Datei (die Log-Warnung dazu fällt vor dem Log-Aufbau an und landet nicht in app.log) — sonst zeigte Marcs echte App „· TEST“ und war gesperrt; `testumgebung.sh` schreibt sie nur in den Test-App-Ordner und räumt Reste im normalen App-Ordner weg) → `pruefen` verweigert alles außerhalb von App-Ordner, eigenen Temp-Ordnern und den Wurzeln, auch `nutzer_ziel`. Kaputte Datei = keine Freigaben. `get_app_info().testrechner` → Topbar „· TEST" (`.version.ist-testrechner`). Test: `tests/test_testrechner.py`.
- **Test-Cloud:** `scripts/testumgebung.sh cloud-einrichten <adresse>` → `scripts/testumgebung_cloud.py` (Dev-App mit `RZ_APP_ORDNER` + `RZ_CLOUD_ABLAGE=datei`, bricht bei der echten Adresse ab) → `cloud_einrichten`, Passwort + Zugang nach `~/.claude/secrets/gps-studio-testcloud.env` (0600), Adresse nach `TEST-CLOUD.txt`, erster Abgleich. `RZ_CLOUD_ABLAGE=datei` lässt `core/cloud/keys._schluesselbund()` None liefern → Datei-Rückfall `cloud-zugang.json` im App-Ordner; `zuruecksetzen` kopiert sie samt `cloud_zustand.json` in den neuen App-Ordner. Server-Ordner: `rz-cloud-testrechner/` (der alte `rz-cloud-test/` vom Selbsttest 21.08.2026 ist am 25.09.2026 gelöscht, Sicherung in `_backups/rz-cloud-test_2026-09-25_104743`).
- **Browser-Speicher:** WKWebView nutzt auf dem Mac `defaultDataStore` je Bundle-ID — Normal- und Test-App teilen localStorage. Marke `ui-zuruecksetzen` im App-Ordner → `get_app_info().ui_frisch` (einmal) → `app.js` leert local/sessionStorage und lädt neu.

### ⛔ Dateischutz — jeder Datei-Eingriff über `core/dateischutz.py` (Marc-Regel 14.09.2026)

**Anlass:** Ein Nutzer hatte die Bibliothek direkt in den Wurzelordner seiner externen SSD gelegt. Der Umzug kopierte den ganzen Ordner samt Videos und löschte ihn danach mit `rmtree`. Marc: „bei allen File-Manipulationen, egal was: 1. immer ein Backup, 2. doppelt geprüft, dass nur das angefasst wird, was GPS Studio braucht."

**Regel:** Kein `os.remove`, `os.unlink`, `Path.unlink`, `shutil.rmtree`, `shutil.move`, `os.rename`, `os.replace`, `Path.rename/replace` und kein exiftool `-overwrite_original` außerhalb von `core/dateischutz.py`. Stattdessen:

| Eingriff | Aufruf |
|---|---|
| Datei löschen | `_ds.loeschen(pfad, "aktion", art)` |
| Ordner löschen | `_ds.ordner_loeschen(pfad, "aktion", art, ignore_errors=…)` |
| tmp → Ziel atomar | `_ds.ersetzen(tmp, ziel, "aktion", art)` |
| verschieben / umbenennen | `_ds.verschieben(...)` / `_ds.umbenennen(...)` |
| Nutzer hat ein Ziel gewählt (Dialog, Export, Render-Ausgabe, Foto) | `_ds.nutzer_ziel(pfad)` genau dort, wo die Wahl ankommt |
| exiftool schreibt in eine Nutzerdatei | vorher `_ds.foto_schreiben_pruefen(pfad, gesichert=…)` |

**Doppelte Prüfung (`pruefen`):** (a) der aufgelöste Pfad liegt in einem angemeldeten Bereich — App-Ordner (`app_ordner_setzen`), Bibliothek (`bereich_anmelden(..., nur_eigene=True)`: nur Einträge aus `bibliothek.EIGENE_NAMEN/EIGENE_PRAEFIXE`), eigene Temp-Ordner, vom Nutzer gewählte Ziele; (b) unabhängig davon eine Sperrliste: nie Wurzel-/Volume-Ordner, nie Home oder dessen Standardordner, nie ein Bereich als Ganzes, keine Symlink-Flucht. Verweigert → `DateischutzFehler` + `[dateischutz] VERWEIGERT` im app.log.

**Sicherung:** `ART_NUTZERDATEN` (Standard) legt Gelöschtes/Überschriebenes vorher in `<App-Ordner>/_papierkorb/<Zeit>-<Aktion>/` (Herkunft in `HERKUNFT.txt`, 14 Tage / 20 GB, `papierkorb_aufraeumen` beim Start). Häufig gespeicherte Dateien werden höchstens alle 15 min gesichert. Ohne Sicherung nur `ART_TEMP` (eigene Zwischendatei desselben Vorgangs) und `ART_CACHE` (neu erzeugbar) — beides bewusst im Code begründen.

**Wächter:** `tests/test_dateischutz_waechter.py` (AST-Suche über `app.py` und `core/*.py` + Verhaltenstest). Ausnahme nur mit `# dateischutz-ok: <Begründung>` in derselben oder der Zeile darüber; der Wächter listet jede Ausnahme.

1. **VOR Code-Änderung:** `./scripts/backup.sh` (außer bei trivialen Tippfehlern)
2. **NACH Funktions-Änderung:** `CHANGELOG.md` unter `[Unreleased]` ergänzen
3. **Bei Architektur-Änderungen:** Diese Datei (`DEVELOPER.md`) updaten
4. **Bei UI-/Workflow-Änderungen:** `docs/USER_GUIDE.md` aktualisieren
5. **Tests müssen grün bleiben** vor Build — Umfang nach der Proportional-Regel
   in §7: unterwegs nur betroffene Wächter, volle Suite vor Build/Release
6. **Bei Oberflächen-Code zusätzlich:** `python3 scripts/check_ui_fallen.py` —
   und die Checkliste in **§9** durchgehen. Die vier Fallen dort sind alle
   **still**: Der Code sieht richtig aus, tut aber nichts, und weder Fenster
   noch Protokoll sagen etwas. Sie standen schon in dieser Datei, als sie zum
   zweiten Mal zuschlugen — Lesen allein reicht nicht, deshalb der Prüfer.

**Karten-Bibliotheken liegen lokal (seit v0.9.446):** Mapbox GL JS, MapLibre GL JS
und Leaflet werden aus `ui/vendor/` geladen, **nicht mehr vom CDN**. Vorher blockierte
eine nicht erreichbare CDN (Firewall/kein Netz/DNS-Filter) den Start komplett — die
`<script>`-Tags im `<head>` sind blockierend, die Seite blieb ungestylt stehen und
`app.js` lief nie. Beim Aktualisieren einer Lib: Datei in `ui/vendor/` austauschen
(Leaflet braucht zusätzlich `vendor/leaflet/images/`), Pfade in `ui/index.html` prüfen,
Credits im About-Modal nachziehen. Das Bundling passiert automatisch — die Spec sammelt
`ui/` per `os.walk`. **Lizenz-Hinweis:** MapLibre (BSD-3) und Leaflet (BSD-2) sind frei
weitergebbar; `mapbox-gl.js` steht unter den **Mapbox Terms of Service** — vor einer
Weitergabe außerhalb der App (z. B. Ablage im öffentlichen Repo) prüfen.

**Start-Diagnose (seit v0.9.446):** Ganz oben in `ui/index.html` sitzt ein
**ES5-Inline-Script**, das `window.onerror`, Resource-Load-Fehler,
`unhandledrejection` und einen 25-Sekunden-Watchdog abfängt und statt eines weißen
Fensters einen lesbaren Fehler-Bildschirm mit Log-Pfad + „Log-Ordner öffnen"-Knopf
zeigt (und den Fehler ins `app.log` schreibt). **Es muss ES5 bleiben** — moderne Syntax
würde auf alter WebKit selbst am Parser scheitern, also genau dort versagen, wo es
gebraucht wird. `app.js` meldet nach `renderMod()` per `window.__rzBooted = true`
Entwarnung; ohne dieses Signal schlägt der Watchdog zu.

**Watchdog vs. First-Run-Dialog (seit v0.9.472):** Der First-Run-Mapbox-Dialog
wartet berechtigt auf den Nutzer, `__rzBooted` kommt aber erst danach. Ein DAU, der
>25 s überlegt, bekam sonst den „konnte nicht starten"-Screen über den Dialog geknallt
(Beta-Tester: Endlosschleife, weil `onboarding_done` nie gespeichert wurde).
Fix: `window.__rzOnboarding` (in index.html initialisiert, in `app.js` um
`openFirstRunMapboxModal()` gesetzt) setzt den Watchdog aus, solange der Dialog offen
ist — er re-scheduled sich dann selbst um 25 s. Für echte Hänger bleibt er scharf.
Zusätzlich schreibt der Boot jetzt Schritt-Marker ins app.log
(`[boot] api-ready / settings / i18n / onboarding_done`), damit Startprobleme in
Bug-Report-Logs ohne Rätselraten lokalisierbar sind.

**App Translocation (seit v0.9.472):** Startet der Nutzer die App direkt aus dem
DMG/„Downloads" (Quarantäne), führt macOS sie aus einem gesperrten
`…/AppTranslocation/…`-Ordner aus → Ressourcen nicht auffindbar → „beschädigt". Der
Start-Fehler-Screen erkennt das (Regex auf den Fehler-Pfad **und** Backend-Bridge
`startup_env()` → `_detect_startup_env()` in `app.py`) und zeigt statt des kryptischen
Fehlers eine 3-Schritte-„in den Programme-Ordner ziehen"-Anleitung. Der Log-Knopf im
Fehler-Screen ist jetzt **„📄 Log auf den Schreibtisch legen"** (`save_log_to_desktop`),
„Pfad kopieren" ist raus (war die DAU-Falle: Tester schickten nur den Pfad). Der
tatsächliche Fix ist immer prozedural (App nach /Applications ziehen) — ein
automatisches Self-Move ist auf macOS nicht robust, weil der translozierte Mount
read-only ist.

**v0.9.688 — Selbst-Installation (Marc, 10.09.2026: „das ist ein DAU-Problem"):** `core/installation.py` (reine Funktionen, `_run` austauschbar): `bundle_pfad(exe)` (…/X.app aus sys.executable), `ist_translocation`, `in_programme`, `kopien_in_programme()` (Regex `Reisezoom GPS Studio( \d+)?\.app`), `images_mit_app(plist)` (aus `hdiutil info -plist`: Mount-Points, in denen ein Bundle liegt), `installieren(quelle, ziel_ordner, papierkorb, log)` (ditto → `.neu`, `xattr -dr com.apple.quarantine` — sonst transloziert macOS auch die Kopie —, alte Kopien in den Papierkorb, rename), `neu_starten_und_auswerfen(ziel, images)` (abgekoppelte `/bin/sh`: `open -n`, dann `hdiutil detach -force`; das Auswerfen geht erst, wenn wir weg sind), `auswerfen(images)`. Brücken in `app.py`: `install_lage()` (bundle, in_programme, translocated, images, kopien, fremde_kopien), `selbst_installieren()` (installieren → Neustart-Shell → `os._exit(0)` nach 0,8 s, damit die Antwort noch ankommt), `install_aufraeumen()` (Kopien außer der laufenden in den Papierkorb, Images auswerfen). Oberfläche: `ui/index.html` Startfehler-Seite Knopf `#rz-selbst-install` (Texte `inst_*` in RZ_TXT de/en/es, `bindSelbstInstall()` nach jedem Einsetzen des Banners); `ui/js/app.js` nach `__rzBooted`: Klick-Zeuge (`[eingabe] erster Klick …`, einmalig, capture) und nach 2,5 s `install_lage` → `rzConfirm` „Installieren und neu starten" (nicht in Programme) bzw. „Aufräumen" (Image eingehängt / Doppel-Kopien). Echt getestet am 10.09.: Test-DMG mit Quarantäne-Flag `00c1;…` (approved, aber quarantäniert → Translocation ohne Gatekeeper-Dialog), Knopf → Kopie in Programme, Quarantäne weg, Image ausgeworfen, Neustart aus Programme; zweiter Lauf mit eingehängtem Image + „… 2.app" → Aufräumen-Dialog, beides weg. Wächter: `tests/test_selbst_installation.py`.

**v0.9.688 — Reset-Start (Marc: „bei FCPX gibt's sowas auch"):** `_reset_einstellungen(grund)` in `app.py` sichert `settings.json` als `settings.reset-<ts>.json`, schreibt `DEFAULT_SETTINGS` plus `RESET_BEHALTEN` (mapbox_token, maptiler_key, language, onboarding_done), `letztes_projekt=""`, `active_module="library"`, ohne `window`. Erkennung `_reset_gewuenscht()`: `--reset` in argv oder `_reset_tasten_gedrueckt()` (Mac `NSEvent.modifierFlags()` Command|Option = Bits 20|19; Windows `GetAsyncKeyState` Ctrl+Alt). Läuft in `main()` VOR `create_window`, Rückfrage nativ über `_native_frage` (NSAlert mit `NSApplication.sharedApplication()`, MessageBoxW 0x31), Texte aus `ci18n.get_strings(ci18n.resolve(language))`. Menü Hilfe → `_reset_from_menu`: `win.create_confirmation_dialog` (pywebview 6, nativ — die Web-Oberfläche kann tot sein), dann `_app_neu_starten()` (Mac: `open -n <bundle>` abgekoppelt, Windows: Popen(sys.executable) DETACHED, dann `os._exit(0)` nach 0,6 s). Startprüfung `[oberfläche] oben liegt: …` in `ui/js/app.js` (6 s nach Boot, `elementFromPoint` an drei Stellen + Modal-Zustand). Wächter: `tests/test_reset_start.py`.

**Handbuch-Bilder und -Clips (29.10.2026):** `scripts/handbuch_bilder.py` baut eine frische Demo-Bibliothek (nur die Teneriffa-/Masca-Touren aus `~/GPS-Studio-Test/Quellen`, umbenannt ohne Datum/Kennnummer, keine Nutzerdaten), öffnet die Oberfläche kopflos (WebKit, echte Brücke, 1440×900 @2x) und nimmt je Sprache (`--sprachen de,en,es`) die Aufnahmen aus `AUFNAHMEN` auf → `docs/img/handbuch/<name>-<sprache>.jpg` (1400 px, JPEG 82) und `.mp4` (Clips über Playwright-Videoaufnahme, 960 px, H.264, stumm). Je Sprache ein frisches Projekt (der Video-Assistent legt beim Öffnen eine Kamerafahrt an → Dialoge zuletzt). Vor jedem Bild werden laufende Hintergrund-Vorgänge abgewartet und die „· TEST“-Kennung des Testrechners ausgeblendet (nur im Bild; die Schreibsperre bleibt). `scripts/handbuch_bilder_einsetzen.py` setzt die Dateien an feste Anker in `USER_GUIDE{,.en,.es}.md` (läuft mehrfach ohne Doppel). `build_user_guide_html.py`: eine Bildzeile mit `.mp4`/`.webm` wird `<video autoplay loop muted playsinline>` als data-URI. Neue App-Version → beide Skripte, dann der Builder.

**Screenshots im Benutzerhandbuch:** Bilder als `![Bildunterschrift](img/<name>.png)`
in `docs/USER_GUIDE*.md` einbetten (Dateien unter `docs/img/`). `scripts/build_user_guide_html.py`
bettet lokale Bilder beim Bauen als **base64-Data-URI** ein → die generierte
`USER_GUIDE.html` bleibt eigenständig (nichts Extra bundlen). Eine allein
stehende Bild-Zeile wird zu `<figure>` mit `<figcaption>` (= alt-Text). Screenshots
schlank halten (Fotos/Karten als JPEG ~q84, UI-Panels als optimiertes PNG), da sie
in alle drei Sprach-HTMLs eingebettet werden.

---

## 9 · Gotchas & Lessons Learned

### ⚠️ Checkliste, bevor du Oberflächen-Code anfasst

Vier Muster haben in dieser Oberfläche mehrfach zugeschlagen, und **jedes Mal
still**: nichts im Fenster, nichts im Protokoll, keine Fehlermeldung. Sie standen
alle längst hier — und sind trotzdem am 27.08.2026 innerhalb weniger Stunden
zweimal erneut passiert (Ghost-Spuren: erst nicht geladen, dann nicht sichtbar).
Deshalb prüft sie jetzt ein Skript:

```bash
python3 scripts/check_ui_fallen.py          # meldet, was es findet
python3 scripts/check_ui_fallen.py --strict # Rückgabewert ≠ 0 bei Funden
```

Es läuft in `run_tests.py` (als `tests/test_ui_fallen.py`) und im Release-Gate.
Ist eine Stelle bewusst so gebaut: `// ui-falle-ok: <Begründung>` in die Zeile
darüber — mit echter Begründung, nicht zum Stummschalten.

| # | Falle | Woran man sie erkennt | Was stattdessen |
|---|---|---|---|
| 1 | **Stilles Aussteigen bei ladendem Kartenstil** | `if (!map.isStyleLoaded()) return;` | `if (!_whenStyleReady("name", fn)) return;` — holt den Aufbau nach |
| 2 | **`addLayer` mit festem `beforeId`** | `addLayer({…}, "preview-shadow")` | vorher `map.getLayer(...)` prüfen; ohne Bezug lieber obenauf als gar nicht |
| 3 | **Modul-Zustand vor seiner Deklaration** | `_foo.push(...)` steht über `let _foo` | Zustandsvariablen **oben** deklarieren |
| 4 | **Leeres `catch (_) {}` um Laden/Aufbauen** | `catch (_) {}` | `catch (e) { applog("warn", …) }` |

**Warum gerade diese vier?** Weil sie sich gegenseitig verstärken. Falle 3 wirft
einen Fehler, Falle 4 verschluckt ihn — heraus kommt eine Funktion, die es zu
geben scheint und nie läuft. Genau so verloren die Ghost-Spuren ihren
Sitzungs-Listener, und genau so blieb der Laufpunkt in v0.9.531 unsichtbar.

**Die Reihenfolge beim Start ist der häufigste Auslöser:**

1. Das Modul wird gemountet — `getActiveProject()` ist **noch leer**
2. Der Track wird nachgeladen → `sessionActivate()` → `onSessionChanged`
3. Der Kartenstil wird fertig → erst jetzt darf man Layer bauen

Wer beim Mounten liest, liest ins Leere; wer beim Mounten zeichnet, zeichnet ins
Nichts. **Alles, was gespeicherten Zustand braucht, gehört zusätzlich in den
`onSessionChanged`-Listener; alles, was auf die Karte malt, hinter
`_whenStyleReady`.** Beides zusammen, nicht eins von beiden.

**Und der Test dazu muss die Reihenfolge nachspielen.** Ein Oberflächentest, der
nur mountet, findet nichts davon. ⚠️ Der Standard-Mock in `scripts/selftest_ui.py`
kennt **`session_open_for_track` nicht** und beantwortet Unbekanntes mit einem
leeren `{ok:true}` — dadurch kommt nie ein Projekt an, und die ganze Startkette
läuft im Test gar nicht durch. Muster zum Nachrüsten:
`tests/test_ghosts_beim_start.py`.


### Foto-Metadaten haben ZWEI Lesewege (27.08.2026)

Es gibt zwei Wege, Zeit und GPS aus einem Foto zu holen — und sie sind **nicht**
deckungsgleich:

| Weg | Wo | Wann benutzt |
|---|---|---|
| `cexif.read_gps()` / `read_datetime_and_tz_min()` | `core/exif.py` | Einzelabfragen, Schreiben, Referenzfoto |
| `Api._read_meta_fast()` | `app.py` | **Massenweise beim Einlesen** (exiftool-Daemon, Vorschaubilder) |

Der schnelle Weg fragt den exiftool-Daemon direkt und baut das Ergebnis selbst
zusammen. Er hat dadurch schon zweimal Filter *nicht* gehabt, die im langsamen
Weg längst standen — zuletzt der Null-Island-Filter (`_gps_is_meaningful`):
Insta360 schreibt in jede DNG einen leeren GPS-Block `0/0`, der schnelle Weg
hielt ihn für eine echte Position, und da eigenes Foto-GPS seit v0.9.339 die
Zuordnung über die Uhrzeit schlägt, landeten alle RAW-Fotos im Golf von Guinea
— während die JPEGs derselben Aufnahme richtig auf dem Track saßen.

**Regel: Wer an einem der beiden Wege etwas ändert, prüft den anderen mit.**
Wache: `tests/test_null_island_raw.py`.

### Zwei Fallen beim Bauen von Seitenleisten-Bedienfeldern (27.08.2026)

Beide beim Ghost-Spuren-Umbau aufgetreten, beide **still** — nichts im Fenster,
nichts im Log:

1. **`knopfBeschaeftigt(id, textKey, fallback)` führt nichts aus.** Es nimmt eine
   **ID** (keinen Knopf, keine Funktion), sperrt den Knopf und gibt die
   Aufräum-Funktion zurück. Als Callback-Wrapper missbraucht lief der ganze
   Rumpf nie. Muster siehe Geotagger:
   `const frei = knopfBeschaeftigt("id", …); try { … } finally { frei && frei(); }`
2. **`let` unterhalb des ersten Zugriffs = TDZ.** Der Zustand `_ghostSpuren`
   stand weiter unten in `mountAnimator` als der Init-Block, der ihn benutzt —
   das warf beim Öffnen, und ein `catch (_) {}` schluckte es wortlos. Deshalb:
   Zustandsvariablen **oben** deklarieren, und `catch` **immer** protokollieren
   lassen. Aus demselben Grund gehören Karten-Layer nicht in die
   Mount-Initialisierung: `map` ist dort ebenfalls noch gesperrt.

**Konsequenz für Tests:** Quelltextprüfungen finden so etwas nicht. Der
Oberflächentest in echtem Chromium (`tests/test_ghost_spuren_ui.py`, seit §72 entfernt — die Oberfläche gibt es nicht mehr) hat alle
drei Fehler gefunden — Muster: `MOCK_API_JS` aus `scripts/selftest_ui.py` laden,
Brückenantwort direkt am fertigen Objekt setzen (der Mock-Proxy beantwortet
unbekannte Methoden sonst mit einem leeren `{ok:true}`), dann klicken.

### Mehrere Linien auf der Karte brauchen mehrere Layer

Farbe, Breite, Deckkraft und Strichelung sind Paint-Eigenschaften des **Layers**,
nicht des Features. Wer mehrere Spuren unterschiedlich aussehen lassen will,
braucht je Spur einen eigenen Layer (Ghost-Spuren, `ghost_liste()`). Dieselbe
Grenze steckt hinter der Etappen-Maske `__rzSegMask`, die Verbindungsstücke über
durchsichtige Stützstellen im `line-gradient` ausblendet, statt sie zu löschen.

**Zum Nachsehen:** `RZ_DUMP_HTML=/pfad/render.html` schreibt die fertige
Render-Seite mit — der schnellste Weg zu prüfen, welche Layer wirklich entstehen.


### Neue Bausteine seit 22.08.2026 (Vorschläge aus dem Audit)
- **`core/frame_driver.py` — `FrameMuxer`**: der einzige ffmpeg-Lebenslauf
  (Popen + stderr-Drain, `schreiben(shot, frame)`, `abbrechen()`,
  `abschliessen(is_cancelled)` mit Zeitgrenze, Rückgabewert-Prüfung und
  Teildatei → Ziel). Setzt `-f <muxer>` selbst, wenn der Befehl keins trägt.
  Alle drei Render-Pfade nutzen ihn; `core/animator.py` hält die alten Namen
  (`_teildatei`, `_fertigstellen`, …) als Aliasse. Wache: tests/test_frame_driver.py
  (echtes ffmpeg) + tests/test_render_treiber_ende_zu_ende.py (drei echte Renders).
- **Kamera-Parität** `tests/test_kamera_paritaet.py`: zieht `interpolateCameraJs`
  samt Helfern per Klammer-Matcher aus module.js, fährt sie in Node über
  `tests/fixtures/kamera_paritaet.json` und vergleicht mit
  `timeline.interpolate_properties` (401 Proben, Toleranzen 0.02 Zoom / 2e-4°).
  Neue Kamera-Funktionen in JS → in `JS_FUNKTIONEN` eintragen.
- **Archiv-Fenster-Rendering** (`modules/library/ui/module.js`, `_fenster`,
  `fensterHtml`, `fensterThumbs`): Platzhalter oben/unten halten die Scrollhöhe;
  `library_thumbs(images)` liefert data-URLs nur fürs Fenster; Vorrat 900.
  ⚠️ Nie auf ResizeObserver-Höhen reagieren (nur Breite) und nie rekursiv
  nachmessen — WebKit lieferte sonst Render→Resize→Render endlos (99 % CPU).
- **FTS5-Trigramm-Index** `tracks_fts(path UNINDEXED, hay)` mit Triggern ohne
  Python-UDF (`_fts_einrichten`); `_build_where` nutzt ihn für Wörter ≥ 3
  Zeichen, kürzere weiter über LIKE. `_FTS_OK=False` bei altem SQLite.
- **Cloud-Prüfsummen-Cache** `cloud_pruefsummen.json` (geo_hash → Stempel aus
  Datei/Zeile/Meta/Projekte/Fotos + Prüfsumme) in `archiv.bestand_aufnehmen`.
- **Server-Versionierung** `server/rz-cloud.php`: `legen` verschiebt den alten
  Stand nach `p/<name>.<zeit>.alt.bin` (max. `RZ_VERSIONEN`=5), Papierkorb-Liste
  liefert `art` = `version|geloescht`. Client-Brücke `cloud_tour_entfernen`.
- **Transport**: `adresse_pruefen` erzwingt https (Ausnahme localhost /
  `RZ_CLOUD_HTTP=1` für Tests); `UnsichereAdresse` → i18n `cloud.nur_https`.
- **Start-Sperre** `self._start_lock` in app.py: `animator_start_render` /
  `heightanim_start_render` belegen den Platz vor der Validierung
  (`_*_inner`), Scan/Karten prüfen+setzen unter demselben Lock.

### Audit 22.08.2026 — Muster, die sich wiederholt haben
- **`try { … } catch (_) {}` verschluckt ReferenceErrors.** `_MODKEY` war im
  Höhen-Animator nie definiert; jeder Zugriff flog und wurde still geschluckt —
  die Funktion „lief", speicherte aber nie. Bei neuen Modul-Konstanten: einmal
  `node --check` reicht nicht, die Konstante muss im Scope stehen.
- **Geteilte `running`-Flags zwischen überlappenden Workern.** Thumbnail-Worker
  laufen nach `join(timeout)` weiter; ein alter Pool schaltete den neuen Batch
  ab. Lösung: Generationszähler (`_thumb_gen`), jeder Worker prüft seine
  eigene Generation — nie ein gemeinsames Bool.
- **Linearsuchen in Schleifen** (`matches.find(x => x.path === …)` in
  `updateBadges` über alle Kacheln) sind bei 5.000 Fotos O(n²). Pfad-Index
  `_mByPath/_pByPath` (Cache über Array-Identität + Länge).
- **Polling schickt nicht die ganze Welt.** `geotagger_poll_thumbs` bekommt
  eine Laufnummer (`seit_seq`) statt alle bekannten Pfade alle 250 ms.
- **Locks nicht über I/O-Läufe halten.** `library.scan` lief minutenlang unter
  `_DB_LOCK`; Statistik/Liste warteten. Lock nur um Upsert + Commit.
- **Snapshots von Fremdformaten**: `sessions._save_snapshot` kopierte die
  FIT-Rohdatei als `<hash>.gpx`. Immer die konvertierte GPX (`snapshot_src`).
- **fitBounds bei jedem Redraw** wirft den Nutzer-Ausschnitt weg — nur bei
  neuem Track (Signatur aus Länge + Endpunkten).

### `+faststart`-Hänger
Siehe Animator-Abschnitt oben. Wichtig: Dateigröße bleibt konstant in Finalize-Phase. Erst nach mehreren Minuten ohne mtime-Änderung + 0% CPU killen.

### EXIF-Zeitzone
EXIF hat *keine* Zeitzone (außer `OffsetTimeOriginal`, das viele Kameras nicht schreiben). Wir behandeln naive datetime als Kamera-Lokalzeit. Seit v0.9.177 kann der User die **Kamera-Zeitzone** im Offset-Dialog wählen (`geotagger.tz_offset_minutes`) — wird nur auf Fotos OHNE eingebetteten Offset angewandt (`tz_known`), siehe „Zeitzonen-Handling beim Geotagging" oben. **Noch offen:** Zonen-WECHSEL *innerhalb* eines Tracks (z.B. Track überquert eine Zeitzonengrenze) — aktuell gilt eine Zeitzone fürs ganze Foto-Set.

### Mapbox-Token public
Der `pk.*`-Token ist **kein Geheimnis** — er liegt sowieso im Browser sichtbar. Für externe Distribution besser:
- User-Eingabe + Speichern in App-Support
- ODER eigenen Tile-Proxy auf reisezoom.com

### Playwright auf macOS
Chromium-Headless-Shell wird in `~/Library/Caches/ms-playwright/` installiert. Auf einem frischen System nach `pip install playwright` zusätzlich `playwright install chromium` aufrufen.

**PyInstaller-Bundle-Falle**: PyInstaller packt zwar den Playwright-Driver
(`Contents/Resources/playwright/driver/package/`) ein, aber NICHT die
Browser-Binaries (~150 MB). Per Default sucht Playwright in
`<driver>/.local-browsers/` → nicht da → Render crasht mit
„Executable doesn't exist".

Lösung: `os.environ["PLAYWRIGHT_BROWSERS_PATH"]` in `app.py` GANZ FRÜH
(vor irgendeinem Playwright-Import) auf den System-Cache setzen:
- macOS: `~/Library/Caches/ms-playwright`
- Windows: `~/AppData/Local/ms-playwright`
- Linux: `~/.cache/ms-playwright`

Wenn dort nichts ist → `Api.playwright_install_chromium()` lädt's via
gebundeltem Driver runter. Die Bridge-Funktion ruft
`playwright._impl._driver.compute_driver_executable()` + `get_driver_env()`
auf und führt `<driver> install chromium-headless-shell` als subprocess aus.

### pywebview Python-3.14
Tested OK mit pywebview 6.2.1 + pyobjc 12.1. Bei Update vorher prüfen — pywebview hat in 5.x→6.x die Plattform-Module-Pfade verschoben.

### pywebview-Events laufen NICHT auf dem Cocoa-Main-Thread
**Anti-Intuitive Falle**: `window.events.loaded`, `events.shown` etc. werden von pywebview
auf einem Python-Worker-Thread (Thread-3 „execute") gefeuert. Jeder direkte PyObjC/Cocoa-
Zugriff aus diesen Callbacks (z. B. `NSWindow.setFrame_display_()`) crasht mit
**„Must only be used from the main thread"**-Assertion → BREAKPOINT.

**Symptom-Crash-Auszug:**
```
Application Specific Information: Must only be used from the main thread
Thread 17 "Thread-3 (execute)":
  -[NSWindow _setFrameCommon:display:fromServer:]
  NSWMWindowCoordinator performTransactionUsingBlock:
```

**Fix:** Cocoa-Aufrufe IMMER via `AppHelper.callAfter()` auf Main dispatchen.
```python
def _on_loaded():
    from PyObjCTools import AppHelper
    AppHelper.callAfter(_maximize_native_window)  # ← jetzt auf Main-Thread
win.events.loaded += _on_loaded
```

Gleiches gilt für jeden Bridge-API-Call der NSWindow/NSPanel/etc. anfassen will.

### WKWebView Cache-Problem für file:// CSS/JS
WKWebView cached `file://`-URLs (CSS, JS) sehr aggressiv über App-Starts hinweg.
Nach einem Rebuild zeigt die App oft noch das alte UI — selbst nach App-Restart und
WebKit-Cache-Löschen im Library-Ordner.

**Lösung (v0.1.1+) in `_prepare_html_with_cache_busting()`:**
1. Beim App-Start wird `ui/index.html` gelesen
2. Alle relativen Pfade in `<link href="css/...">` und `<script src="js/...">` werden ersetzt durch absolute `file://`-URLs mit `?v=<hash>`-Query
3. `<hash>` = Summe aller UI-File-Mtimes → ändert sich automatisch bei jeder Code-Änderung, bleibt sonst stabil
4. Resultierende HTML wird in eine Temp-Datei geschrieben (NamedTemporaryFile in `/tmp/`)
5. pywebview lädt diese Temp-URL statt direkt das Bundle
6. Beim App-Shutdown: Temp-Datei wird gelöscht

**Zusätzlich:** `webview.start(private_mode=True)` → WKWebView verwendet einen
nicht-persistenten `WKWebsiteDataStore`, kein Cache zwischen App-Starts.

### CSS aspect-ratio in WKWebView
WKWebView (das macOS-WebView von pywebview) respektiert `aspect-ratio` **nicht zuverlässig**
in Grid-Layouts wenn der Tile-Content (z.B. ein leeres `<img>` ohne src) eine
0×0-Intrinsic-Size hat. Das Tile kollabiert dann auf die Höhe des einzigen sichtbaren
Children (im Geotagger: `.ph-name` = ~20 px). Sobald das Thumbnail geladen wird, springt
das Layout sichtbar.

**Lösung:** klassischer Padding-Top-Trick.
```css
.tile {
  position: relative;
  /* keine aspect-ratio! */
}
.tile::before {
  content: "";
  display: block;
  padding-top: 75%;     /* = 3/4 → 4:3-Höhenreservierung */
}
.tile > img {
  position: absolute;
  inset: 0;
  width: 100%; height: 100%;
}
```
Das Pseudo-Element `::before` reserviert die volle Tile-Höhe unabhängig vom Inhalt.
Funktioniert in jedem WebView, jedem Browser, jeder Version.

### TDZ-Bug-Falle in Modul-Mount-Funktionen
**Symptom:** Modul rendert HTML, aber kein Click-Handler funktioniert.
**Ursache:** Wenn am Anfang der `mount`-Funktion ein `const` referenziert wird, das erst weiter unten definiert ist — JS wirft `ReferenceError: Cannot access 'foo' before initialization` (TDZ), die `mount`-Funktion bricht ab, alle nachfolgenden Listener-Bindings entfallen still.
**Fix:** alle hilfsfunktionen die in Event-Listenern als Referenz auftauchen, **vor** den Listener-Bindings definieren. Oder mit `function` statt `const` deklarieren (hoisted).
**Vorbeugend:** seit v0.1.1 ist ein globaler `window.addEventListener('error', ...)` aktiv, der JS-Fehler als Toast anzeigt. Damit erscheint dieser Fehler-Typ künftig sofort sichtbar.

### Debug-Mode
`webview.start(debug=True)` ist standardmäßig an. Right-Click auf der App öffnet "Element untersuchen" → Web-Inspector mit Console, Network, DOM. Für Distribution: vor Release `debug=False` setzen.

### pywebview `file_types` Regex
`parse_file_type` in `webview/util.py` benutzt
```
r'^([\w ]+)\((\*(?:\.(?:\w+|\*))*(?:;\*(?:\.(?:\w+|\*))*)*)\)$'
```
Die Beschreibung erlaubt **nur `\w` und Leerzeichen** — keine Bindestriche, keine deutschen Umlaute (`ö`, `ä` sind in `\w` nicht enthalten je nach Locale), keine Punkte.
Format daher immer: `'GPX (*.gpx)'`, `'Fotos (*.jpg;*.jpeg)'` — schlicht ASCII-Wörter + Endungen.
**Fallback bei Verstoß:** `create_file_dialog` wirft `ValueError` durch, JS-Bridge schluckt das stillschweigend → Dialog erscheint nie. War der Anlass für den File-Picker-Fix in v0.1.1.

### Drag & Drop — native Pfade seit v0.9.153 (Fallback: base64-Kopie)
WKWebView gibt **JS** bei Drop-Events kein `file.path`. Aber **pywebview Python-seitig** schon: `webview.dom._dnd_state['paths']` wird beim Drop nativ gefüllt, sobald ein Python-Drop-Listener registriert ist. Seit v0.9.153 holen wir den Original-Pfad pro Drop über die Bridge `consume_drop_paths()` und taggen/laden **direkt aus dem Original** — keine Kopie. Details siehe „API → Drag & Drop". Greift der native Pfad nicht (altes OS, Ordner-Drop, leeres `_dnd_state`), läuft der alte Weg: JS liest den Inhalt (`FileReader.readAsText` für GPX, `readAsDataURL` für Binär), schickt ihn durch die Bridge, Python schreibt nach `_drops/<session>/`, dann normaler Load-Pfad.

**Race-Freiheit:** Cocoas `performDragOperation_` füllt `_dnd_state` **synchron vor** dem DOM-Drop-Event → `consume_drop_paths()` aus dem JS-Drop-Handler findet die Pfade immer schon vor. `consume_drop_paths()` **leert** den Puffer → genau 1× pro Drop aufrufen.

**Performance-Gewinn:** Im Normalfall entfällt der base64-Roundtrip komplett (nur ein String-Mapping statt Datei-Inhalt über die Bridge). Der base64-Fallback bleibt langsam (~50 MB/s); für Massen-Importe via Fallback weiter Ordner-Picker empfehlen. Bei großen Datenmengen via Drop gibt's einen Progress (Mini-Box unten rechts).

### PyInstaller + Hidden Imports
pywebview-Cocoa-Module sind nicht voll auto-discoverable. Manuell in `hidden` listen (`webview.platforms.cocoa.*`). Bei Build-Fehler "ModuleNotFoundError" → `collect_submodules("webview")` und in `hidden` einfügen.

### macOS-Quarantine
Beim ersten Doppelklick auf eine ad-hoc-signierte App fragt Gatekeeper. `xattr -dr com.apple.quarantine "/Applications/..."` direkt im Build-Script entfernt das.

---

## 10 · Ausblick (siehe CHANGELOG für Details)

- HEIC/RAW-Support (`pyheif`, `exiftool`-CLI als Fallback)
- Drag & Drop in UI (`dragenter`/`drop`-Listener)
- Drei weitere Module: Overlay, Cleaner/Splitter, Tour-Karten-PNG
- Universal-Build arm64+x86_64
- App-Icon (.icns aus 1024 px PNG via `iconutil`)
- Notarisierte Distribution
- Freemium-License-Layer (kommt erst nach feature-completeness)


---

## Die Bibliothek (seit 02.09.2026, v0.9.640)

Hier steht nur, wie es gebaut ist.

### Wo was liegt

| | |
|---|---|
| `APP_SUPPORT/bibliothek.json` | **der einzige Wert außerhalb**: der Pfad zur Bibliothek |
| `<Bibliothek>/library.db` | Archiv-Datenbank |
| `<Bibliothek>/projekte.json`, `touren.json` | Projekte und Tour-Register |
| `<Bibliothek>/touren/aa/<geo_hash>.gpx.gz` | der Versionsspeicher, eine Datei je Version |
| `<Bibliothek>/bilder/{vorschau,karten,titel}` | Vorschau-, Karten- und Titelbilder |
| `<Bibliothek>/sicherungen/` | rollierende Kopien von `library.db` (5) |
| `<Bibliothek>/.sperre` | Riegel 2, mit PID + Rechner-Kennung + Rechnername + Zeit |

**Reise in der Vorschau (08.09.2026, v0.9.672):** `_reiseBauen()` (modules/animator/ui/module.js)
setzt aus den Etappen EINE Bahn zusammen: jede Etappe wird auf so viele Punkte abgetastet, wie
ihrem Zeitanteil entspricht (`_reiseAbtasten`), ein Übergang ist eine Reihe Wiederholungen des
letzten Punktes. Dadurch bleibt die vorhandene Abbildung Fortschritt → Punktindex unangetastet;
`_reiseAnwenden()` hängt die Bahn als `currentCoords` ein. Gezeichnet wird über
`_reiseGeometrie(coords, ab)` als MultiLineString je Etappe (sonst zöge eine Gerade quer über
die Karte, genau der Strich im zusammengeführten Track). `_reiseImUebergang(idx)` blendet den
Laufpunkt aus, `_reiseKamera(idx)` liefert im Übergang den Flug (Kino = heraus/hinüber/heran,
Luftlinie = linear) und innerhalb einer Etappe deren Bounds-Fit — Letzteres nur, wenn keine
ECHTEN Keyframes gesetzt sind (`getRawTimelineEvents().length`, der Editor ist oft an, ohne dass
einer existiert) und „Kamera folgt Track" aus ist. Die Zeitregel ist die der früheren
`core/animator.py::_reise_segmente` (seit 24.09.2026 entfernt, Sollwerte in `tests/test_spuren_modell.py`); Wächter: `tests/test_reise_vorschau.py` und
`tests/test_etappen_zeitplan.py`. **Seit 09.09.2026 rendert eine Etappenfolge über die
Szene** — die Weiche `_reise → _klassisch` in `app.py` ist weg, weil ihre Begründung
(„bis die Vorschau eine Reise abspielen kann") seit dem 08.09. nicht mehr gilt. Wächter:
`tests/test_reise_szene_render.py`. **Offen:** die Einblendungen zeigen noch die Werte der
Haupt-Tour statt Etappen- und Gesamtzähler.

**Die Vorschau bestimmt die Länge (09.09.2026) ⚠️.** `core/szene.py` rechnete die
Bildzahl aus `intro_s + duration_s + hold_s` und schrieb bei Abweichung nur eine
Warnung „die Vorschau bestimmt" ins Log — gerechnet wurde weiter mit den
Einstellungen. Bei einer Etappenfolge kommen die Übergänge aber ZUSÄTZLICH zur
eingestellten Dauer: gemessen 8,00 s Video gegen 23,00 s Vorschau, der Rest fehlte
schlicht. `total_frames` kommt jetzt aus `window.__rzPreviewStep.totalMs`, die
Einstellungen sind nur noch die Erwartung fürs Log. Wer eine zweite Längenquelle
einbaut, baut denselben Riss wieder ein.

**Etappenzeiten und Übergänge in der Reise (08.09.2026, v0.9.671; `_reise_segmente` seit 24.09.2026 entfernt, die Regel lebt in `ui/js/spuren.js`):** Der Zeitplan des
Multi-Track-Renders lag damals in der reinen Funktion `_reise_segmente(tours, anim_total,
fly_frames, intro_frames, hold_frames, fps)` (core/animator.py) und ist damit ohne Render
prüfbar (`tests/test_etappen_zeitplan.py`). Je Etappe `dauer_s` (0 = Anteil am Budget nach
`n_raw`), je Übergang `ueber_s` und `ueber_stil` an der Etappe, IN die er führt
(`kino` = van-Wijk-Bogen wie bisher, `luftlinie` = lineare Mitte und Zoom, `schnitt` = gar
kein Segment). Die Kette: Liste im Animator (`_animRenderToursList`, erste Etappe kommt aus
`currentGpx` + `_animEtappe1S`) → `_animPersistTours` → Render-Nutzlast `tracks[]` →
`app.py` (`animator_start_render`) → `_render_multi`. Ohne Angaben kommt exakt das alte
Verhalten heraus; der Wächter prüft genau das mit.

**Rechtsklick-Menü und Ziehen im Archiv (08.09.2026, v0.9.668):** `bindItemClicks`
hängt an jede Karte/Zeile ein `oncontextmenu` (baut die Einträge über `itemKontextmenu`,
gezeichnet von `oeffneKontextmenu(x, y, eintraege)` als `.lib-ctxmenu` am Mauszeiger)
(alle Werkzeuge der Detailspalte, Favorit, Umbenennen, Im Finder zeigen, Sammlung, Papierkorb).
**Das Ziehen läuft NICHT über natives Drag-and-Drop.** `btn.onmousedown` verfolgt die Maus
selbst: ab 6 px Weg startet `_ziehStarten` (Schildchen am Zeiger, `lib-zieht` am `body`),
`_ziehBewegen` sucht das Ziel per `document.elementFromPoint` → `closest("#lib-cols .lib-nav-item[data-col]")`,
`_ziehBeenden` legt über `_inSammlungLegen` ab (`library_collection_add` + `sort_by_date`,
mit `_libUndoPush`). Grund: in der App-WebView zog das native DnD gar nicht erst los, und
sobald es losgeht (Blink, oder per `-webkit-user-drag: element`) übernimmt der Browser die
Maus und es kommt KEIN `mousemove` mehr an — im Prüfstand 2 statt 13 Ereignisse, das eigene
Ziehen stand ab dem ersten Bild still. Deshalb steht in der CSS ausdrücklich
`-webkit-user-drag: none` auf `.lib-card`/`.lib-row`, und `draggable` bleibt `false`.
Wächter: `tests/test_archiv_rechtsklick_ziehen.py` (setzt ein Ablageziel ein, weil der
Prüfstand die Seitenleiste nicht aufbaut, und zieht mit echten Mausereignissen).

**Rechner-Kennung statt Rechnername (08.09.2026, v0.9.666):** Riegel 2 prüfte über
`socket.gethostname()`, ob die Sperre vom selben Rechner stammt. Der Name ist unter macOS
nicht stabil — im Fritzbox-Netz meldete derselbe Mac `MacBookPro.fritz.box`, später
`MacBook-Pro-von-Marc-2.local`. Eine beim harten Beenden liegengebliebene Sperre galt damit
als Sperre eines FREMDEN Rechners, und fremde Sperren werden nicht am Prozess geprüft,
sondern erst nach `SPERRE_VERFALL_S` (12 h) ungültig → 12 Stunden ausgesperrt (Marc, 08.09.,
Bildschirmfoto der Meldung „Bibliothek ist bereits geöffnet"). Jetzt schreibt `sperre_nehmen`
zusätzlich `rechner_id` aus `_rechner_id()` (macOS `IOPlatformUUID`, Linux `/etc/machine-id`,
Windows `MachineGuid`, Notnagel MAC-Adresse); `_gleicher_rechner` vergleicht die Kennung und
fällt nur ohne sie auf den Namen zurück. Sperren ohne Kennung (alte Fassungen) verfallen nach
`SPERRE_VERFALL_OHNE_KENNUNG_S` (15 min) statt nach 12 h. Wächter: `tests/test_bibliothek_sperre.py`.

Im **App-Ordner** bleibt, was zum Rechner gehört: `settings.json` (samt
Mapbox-Konto), `logs/`, `_renders/`, `_imports/` (Umwandlungs-Cache),
`_gpxcache/` (ausgepackte Versionen, wegwerfbar), `_drops/`,
`photo_thumb_cache/`.

### Module

* **`core/bibliothek.py`** — Ort lesen/schreiben, die drei Riegel,
  Datenbankprüfung und -sicherung, Versionsspeicher (`version_ablegen`,
  `version_bytes_ablegen`, `version_lesen`, `version_auspacken`,
  `version_weg`), Umzug an einen anderen Ort.
  **⚠️ `version_ablegen` wandelt Fremdformate selbst nach GPX** (`_als_gpx`,
  lazy `core.imports`) und übernimmt eine bereits gepackte Quelle 1:1. Das
  gehört bewusst in die Ablage und nicht zu den Aufrufern: Vorher packte sie
  die Quelldatei byte-genau, und eine `.fit` lag als FIT-Rohblock unter dem
  Namen `<Version>.gpx.gz` in der Bibliothek (Audit 02.09.2026).
  `version_ist_lesbar()`/`versionen_pruefen()` finden solche Altlasten,
  `Api._versionen_gpx_pruefen()` repariert sie einmalig aus der Quelle
  (Stempel `gpx_geprueft` über `stempel_lesen`/`stempel_setzen`).
* **`core/umzug.py`** — Altbestand aus dem App-Ordner in die Bibliothek.
  Läuft **von selbst** beim ersten Start nach dem Update (`noetig()` →
  `ausfuehren()`), sichert vorher, prüft danach und benennt den Altbestand
  nur um. `bestand_aufnehmen()` legt für jede Archiv-Tour eine Kopie an.

### Zwei Haken vom Archiv nach oben

`core/library.py` darf nichts über Projekte wissen, braucht aber beides.
Deshalb reicht `app.py` zwei Funktionen herein (gesetzt in `Api.__init__`):

* **`clib.AUFNAHME_HOOK`** → `Api._archiv_aufnehmen(conn)`. Läuft nach jedem
  Einlesen: legt fehlende Kopien in die Bibliothek und registriert neue
  Touren. Ohne ihn wäre die Bibliothek nur ein Index.
* **`clib.REGISTER_HOOK`** → `Api._register_fuer_archiv()`. Liefert
  `(geo_hash → tour_id, tour_id → neuester geo_hash)`. Unbestätigte externe
  Änderungen sind aus `neueste` ausgenommen.

Direkt danach läuft `clib.touren_bestimmen()` und setzt `tracks.tour_id`
sowie `tracks.haupt` — **`haupt = 1` ist die eine Zeile je Tour, die das
Archiv zeigt.** `_build_where` hängt `COALESCE(haupt,1) = 1` an; nur der
Duplikat-Aufräumdialog hebt das mit `alle_dateien=True` auf.

### Schema-Zusätze

`tracks.tour_id`, `tracks.haupt`, `tracks.speicher`, `track_meta.tour_id`.
Nutzer-Eingaben werden über `_set_meta` auf **alle** Versionen einer Tour
geschrieben, damit sie eine Heilung überleben.

**⚠️ `tracks.tour_id` braucht seinen Index** (`idx_tracks_tour`, angelegt in
`open_db` NACH den ALTER-TABLEs). Die Spalte steckt in zwei korrelierten
Unterabfragen je Zeile (`n_dateien`, `n_versionen`); ohne Index ist das je
Zeile ein voller Tabellendurchlauf — an einem echten Archiv mit 717 Zeilen
gemessen 453 ms statt 11 ms für eine Listenseite. Wer künftig eine Spalte in
eine solche Unterabfrage aufnimmt, legt im selben Zug den Index an.

**`tracks.speicher`** (0 = Fundort des Nutzers, 1 = unsere Kopie) ersetzt die
frühere Erkennung an der Endung `.gpx.gz`. Nötig geworden, seit beobachtete
Ordner ebenfalls `.gpx.gz` einlesen (Strava-Exporte, Logger — `_passende_endung`);
sonst hätte die Datei eines Nutzers als unser Speicher gegolten und wäre beim
Aufräumen aus dem Archiv geflogen. Gesetzt in `_row_from_file` (0) und
`version_aufnehmen` (1); gelesen von `query()` (`n_dateien`), `duplicates()`
und `Api._bib_nachziehen`. Die Migration markiert einmalig alle bestehenden
`.gpx.gz`-Zeilen als Speicher.

### Fahrtrichtung des Laufpunkt-Pfeils

`kursAusSpur()` in `ui/js/util.js` (Vorschau) und `__rzKurs` in
`core/animator.py` (erzeugte Render-Seite) — **dieselbe Rechnung, zwei
Kopien**, weil die Render-Seite kein `util.js` lädt. Bei Änderungen beide
pflegen; `tests/test_pfeil_ruhe.py` rechnet sie gegeneinander.

Die Richtung kommt aus einer Strecke von mindestens `basisM` **und**
mindestens `minPunkte` Punkten, als Peilung zwischen den Schwerpunkten der
vorderen und der hinteren Hälfte. Beides zusammen ist nötig: Über 25 m
spannen bei 10 m Punktabstand nur drei Punkte, da ist nichts zu mitteln.
Der Regler „Ruhe des Pfeils" (0–10) wird in `kursGlaettung()` auf
(10 + v·10) Meter und ein Drittel davon an Punkten abgebildet; im Render
setzt `_make_html` daraus `KURS_BASIS_M` / `KURS_MIN_PUNKTE`.

### Höhenmeter — eine Rechnung für alles

`core/gpx._compute_ascent_descent` (geglättet über 5 Punkte, 3-m-Hysterese,
je Etappe) ist die Wahrheit. Die Oberfläche benutzt dieselbe Rechnung als
`hoehenmeter()` / `hoehenmeterAusReihe()` in `ui/js/util.js`; der Inspektor
ruft nur noch die auf. **Wer die eine ändert, ändert die andere mit** —
`tests/test_hoehenmeter_einig.py` rechnet beide Seiten gegeneinander (Python
gegen `node`) und lässt höchstens 0,5 m Abweichung zu. `core/heightanim.py`
trägt eine eigene Kopie im erzeugten HTML (das Modul läuft als eigenständige
Seite ohne `util.js`) — bei Änderungen mitziehen.

### Was nie mehr passiert

`library_track_ersetzen` schreibt **nicht** mehr in fremde Dateien; es legt
eine Version an (`cbib.version_bytes_ablegen`), schreibt die Kette fort und
nimmt die Version über `clib.version_aufnehmen()` als Archivzeile auf.
`track_backups/` und die Backup-Adoption sind ersatzlos entfallen.
Wächter: `tests/test_nie_zurueckschreiben.py`.

### Projekte

`kontext_oeffnen_einzel` legt kein Projekt mehr an, sondern gibt ein
**schwebendes** zurück (`id: ""`, `schwebend: True`, nicht gespeichert).
`update_settings` ruft bei leerer Kennung `festschreiben()` — dort entsteht
das Projekt, bei der ersten echten Änderung.

**Einzelne Änderung oder ganzer Block (07.12.2026).** `saveProjectSettings(modul, patch)` mischt einen Patch dazu
(Schlüssel setzen, verschachtelte Objekte eine Ebene tief zusammenführen) — in den Speicher der Oberfläche und, 200 ms
gesammelt, über `session_update_project_settings` in die Projektdatei. `rzWriteModuleSettings(modul, block)` schreibt
dagegen einen GANZEN Block zurück (Rückgängig/Wiederherstellen, „Abbrechen“ im Video-Assistenten über
`ctrl.anwenden`, Vorlagen über `applyState`). Der Block gilt dann genau so: der offene Patch des Moduls ist überholt,
und im Patch reisen zwei Merker mit, die `core/projekte.update_settings` auswertet und nie speichert —
`__exakt: true` (jeden Wert genau so setzen, Verschachteltes nicht mischen) und `__weg: [Schlüssel]` (Schlüssel, die
die Oberfläche im Block kannte und die es im zurückgeholten Stand nicht gibt). Vorher blieben solche Schlüssel in der
Datei stehen: die Vorschau zeigte den zurückgeholten Stand, die Szene (liest die Datei) renderte den anderen.
Spätere Einzeländerungen in derselben Sammelpause werden in den exakten Patch gemischt. Schlüssel, die nur die Platte
kennt, bleiben unberührt. Wächter: `tests/test_undo_block_exakt.py`.

**Zahlenfelder (07.12.2026).** `bindSetting(..., { type: "number" })` an einem `<input type="number">` mit `min`/`max`:
was der Nutzer tippt (`isTrusted`), wird auf den Bereich begrenzt gespeichert und beim Verlassen des Feldes so
hineingeschrieben; ein leeres Feld mit `required` speichert nichts und bekommt den gespeicherten Wert zurück. Werte, die
die App selbst setzt und per Ereignis meldet (Vorgaben, Tempo-Rechnung), bleiben unangetastet — Tests, die so eine
Eingabe prüfen, müssen wirklich tippen (`page.keyboard`), nicht `dispatchEvent`. `updateAnimatorViewport` und der
Render-Auftrag begrenzen Breite/Höhe zusätzlich auf 640…7680 × 360…7680 (ein Projekt mit Höhe 99999999 fror die
Oberfläche ein). Wächter: `tests/test_kreuz_eingaben.py`.

**Export, erste Bilder.** `core/animator._frame_black_ratio` zählt nur wirklich schwarze Pixel (Helligkeit < 3) —
dunkles Meer im Luftbild (5–10) galt sonst als ungemalt und ließ die ersten drei Bilder je sechsmal neu greifen.
Wächter: `tests/test_schwarzbild_meer.py`.


## Cloud nach dem Umbau (02.09.2026)

* **`core/cloud/bibliothek.py`** — was hochgeht und wie es zurückkommt:
  `bestand(bib, conn)` liefert `(Prüfsummen, Lieferanten)`, `ablegen()` legt
  ein geholtes Objekt an seinen Platz, `nutzerdaten_export/import` sind die
  Brücke zur Datenbank. `INHALT` ist das Objektverzeichnis — ohne es kann ein
  frischer Rechner nichts holen (der Server kennt nur Hash-Namen).
* **`core/cloud/sync.py`** — `planen()` nimmt jetzt schlicht
  `{logischer Name: Prüfsumme}` statt der Bauteile des alten Archivs.
* **`core/cloud/archiv.py` ist gelöscht.** Der ZIP-Bauer für `.rzproj` lebt
  weiter als `core/projektpaket.py`.
* **Brücken:** `cloud_abgleichen` (hoch), `cloud_herunterladen` (runter, zwei
  Durchgänge: erst `bib/inhalt`, dann alles daraus), `cloud_uebersicht`,
  `cloud_aufraeumen` (entfernt, was nicht zur Bibliothek gehört — nur auf
  ausdrücklichen Klick).
* **Ohne Cloud:** Jede Brücke prüft `_cloud_sichtbar()` und `_cloud_zugang()`
  und antwortet mit einem Fehler-Dict, statt zu werfen. Der Schlüsselbund
  wird erst bei echter Arbeit angefasst.

**04.09.2026 — Sternenhimmel + MapTiler-Ebenennamen (Beta-Feedback):** (1) `ui/js/rz-stars.js` definiert `window.RZ_STARS_CSS` (kachelbares 512-px-PNG als Data-URI, ~8 KB); `rzGlobeForMapLibre` (util.js) und `globe_block` in `core/animator.py` setzen es als Container-Hintergrund der MapLibre-Karte — vorher einfarbig `#05070d`. Der Render-Kopf (`_maplibre_gl_head`) bettet die Datei wie den Kamera-Adapter inline ein. (2) Die Beschriftungs-Schalter (`applyHideLabels` im Animator-Modul, `hide_labels_block` im Render) kennen jetzt die Klartext-Ebenennamen der MapTiler-Stile (`City labels`, `Sport`, `Station`, `Park labels`, …) über drei Regexe; Regel bleibt: beide Stellen synchron pflegen. Kopflos geprüft mit `render_frame()` auf `maptiler_outdoor` (Orte/POI/ÖPNV an vs. aus → 38 000 Pixel Unterschied).

> ⚠️ **Abgelöst seit v0.9.752** durch die Einblendungs-Container (Kapitel „Einblendungen als Container“) — historisch.

**04.09.2026 — Nordpfeil + Maßstab (Beta-Feedback):** Zwei neue Overlay-Boxen, an denselben drei Stellen wie die Stats-Boxen gepflegt: Render `core/animator.py` (`AnimatorConfig.overlay_north_*`/`overlay_scale_*`, `_north_scale_html()`, `_north_scale_js()` → `window.__rzNorthScale(brg, map)` aus `updateOverlays`; im Alpha-HTML ruft `advanceFrame` ihn mit dem Bearing-Argument, dort gibt es keine Karte und keinen Maßstab), Vorschau `modules/animator/ui/module.js` (`renderOverlayPreview` hängt `.ov-north`/`.ov-scale` an, `_ovUpdateNorthScale()` läuft bei `map.on("move")`; Skalierung: Layer-px → Bildschirm-px über `getBoundingClientRect().width / offsetWidth`), Leaflet `core/tourmap_leaflet.py` (`L.control.scale` + `L.Control`-Nordpfeil, Flags `show_scale`/`show_north`, Web-Karte-Modul spiegelt beides in der Vorschau). Die Pfeil-Grafik liegt einmal in `core/northarrow.py` (`NORTH_SVG`) und gespiegelt als `window.RZ_NORTH_SVG` in `ui/js/util.js`; `tests/test_north_scale.py` prüft Gleichheit, Defaults (AN), Leaflet-Ausgabe und i18n. Falle: `updateOverlays(0)` läuft im Render-HTML VOR `const map` (TDZ) — deshalb `try { …(undefined, map) } catch { …() }`; `typeof map` hilft dort nicht.

**04.09.2026 — Vendor-Patch maplibre-gl.js (`rz-patch children4`):** In `SourceCache.update` (Zweig mit Gelände, `_updateCoveredAndRetainedTiles`-Logik) greift MapLibre v5 auf `children()[1..3]` zu, obwohl `children(maxzoom)` bei `overscaledZ >= maxzoom` nur ein Element liefert → `TypeError … e[1].key` (Marcs app.log, Zoom über der maxzoom der Orthofoto-Quelle bei aktivem Gelände). Zwei Längen-Guards direkt im Bundle, Marker im Code, Wächter `tests/test_vendor_patches.py`. Bei einem Vendor-Update: upstream prüfen, sonst Patch neu setzen. Der Render (`_maplibre_gl_head`) bettet dieselbe Datei ein, ist also mitgefixt. Zweiter Guard `rz-patch fadehold` in `SourceCache.update` (`for (const e in retain) this._tiles[e].clearFadeHold()` → Eintrag ohne Kachel verwerfen), Folgefehler des ersten. Beide kopflos nicht reproduzierbar (Zoom 18,5–20 mit Gelände über Masca: keine Seitenfehler), Beleg sind Marcs app.log-Einträge.

**04.09.2026 — Kamera-Adapter: Geländehöhe statt Mittelpunkt-Höhe:** `rzMlCamRead(map, elevOpt)` (ui/js/maplibre-camera.js) nimmt die Höhe unter der Bildmitte aus `queryTerrainElevation` (Fallback: `getCenterElevation`), optional als Argument. `getCenterElevation` ist nach `jumpTo` veraltet (MapLibre führt sie nicht nach, s. `rzSeatMapLibreCenter`), `rzMlCamApply` rechnet mit dem echten Gelände → Lese/Schreib-Asymmetrie = Zoom-Drift, abhängig von der Ausgangslage. Der Probelauf baut die Stützstellen der ruhigen Kamera jetzt asynchron (`_faithBuild`, wartet je Punkt bis `areTilesLoaded()`, max ~300 ms) und startet die Uhr erst danach; `_previewRaf = -1` markiert „läuft, noch kein Frame". Prüfstand: zwei Startlagen → identische Stützstellen (`window.__rzFaithCamsDebug`).

**04.09.2026 — Mittelpunkt-Höhe pro Frame (MapLibre + Gelände):** MapLibre 5 führt `transform.elevation` bei `setCenter`/`jumpTo` nicht nach (nur `rzSeatMapLibreCenter`, 300 ms nach der letzten Bewegung — im Probelauf/Render nie). Bei geneigter Kamera bestimmt diese Höhe, welcher Geländepunkt in der Bildmitte liegt; falsch = Ausschnitt kilometerweit daneben. Deshalb setzen Vorschau (`_previewEleAt` in `runTimelinePreview`, klassischer Pfad) und Render (`window.__rzSetCam` in `_make_html`: `jumpTo({center, zoom, pitch, bearing, elevation})` mit `setCenterClampedToGround(false)`) die Höhe je Frame: `queryTerrainElevation`, sonst GPX-Höhe × Überhöhung (`__RZ_EXAG`). Die ruhige Kamera hat ihren eigenen Weg (Stützstellen mit gespeicherter Höhe, `rzMlCamApply(…, eM)`). Prüfstand: `RZ_CAMDEBUG=1` loggt jetzt auch `ce` (Mittelpunkt-Höhe) und `mid_m` (Abstand Bildmitte↔Mittelpunkt).

**04.09.2026 — WYSIWYG für Beschriftungen und Zoom-Basis:** (1) `rzScaleMapLabels(map, k)` in ui/js/util.js skaliert `text-size`/`icon-size` aller Symbol-Ebenen der Vorschau mit `k = Vorschau-Breite / Render-CSS-Breite` (identisch mit `--rz-prev-k`); Originale je Stil in `map.__rzLabelOrig` (Reset bei `style.load`); Zoom-Kurven (`interpolate`/`step`) an den Ausgaben skalieren, `case`/`match`/`coalesce` an den Zweigen, sonst `["*", expr, k]` nur ohne `["zoom"]` — MapLibre verwirft ungültige Ausdrücke still (kein Fehler, Wert bleibt alt!). Aufruf aus `updateAnimatorViewport()`. (2) `_fitZoomBase` kommt aus `cameraForBounds` (gleiche Polster/Neigung wie das Fit), nicht mehr vom nächsten `moveend` — der konnte von einem dazwischen laufenden Scrub/Sitz stammen (Basis mitten in der Fahrt, Video 1,7× weiter als die Vorschau). Prüfstand: Vorschau-Screenshot gegen „Aktuellen Frame als Bild" (Snapshot-Brücke mit `window.__rzSavePath`).

## Linien über dem Gelände — `ui/js/rz-line3d.js` (06.09.2026)

MapLibre drapiert `line`-Ebenen als Textur auf das Geländenetz. Eine Spur liegt
dann exakt auf der Oberfläche; jeder Grat des groben Netzes verdeckt sie
teilweise, und bei Kamerabewegung wandert die Verdeckungskante — im 4K-Video
flimmern einzelne Tracks (Teneriffa-Schwarm). Mapbox GL hob Linien mit
`line-z-offset` 150 m an; MapLibre kennt das nicht (der Linien-Shader hat keine
Höhe, nur Kreise/Symbole/Extrusionen). Deshalb zeichnet `rz-line3d.js` Spuren
als Custom Layer (`renderingMode: "3d"`): je Punkt Geländehöhe
(`queryTerrainElevation`) + Versatz, Breite in Bildpunkten im Vertex-Shader,
runde Kappen/Verbindungen per Abstandsfeld im Fragment-Shader, Tiefentest gegen
das Gelände. Die Projektion kommt aus MapLibres `args.shaderData`
(`define` + `vertexShaderPrelude`): unter `#ifdef GLOBE` `projectToSphere` +
`interpolateProjection` (Höhe in Metern), sonst `u_projection_matrix` mit
Merkator-z. Die Uniforms `u_projection_*` werden aus `defaultProjectionData`
gesetzt. Höhen werden bei jeder ganzen Zoomstufe und nach dem Laden der
DEM-Quelle nachgezogen.

Eingesetzt im Render (`core/animator.py`, `SCHWARM_3D`/`LINES_3D` = Gelände an +
MapLibre): Schwarm-Linien (`schwarm-3d`, Zähler über `setCounts`) und im
Einzeltrack-Pfad EINE Ebene `track-3d` mit allen Spuren in fester
Zeichenreihenfolge (GPX-Ghosts, Gesamtroute, Schatten, Glow, Linie,
Highlight). ⚠️ Mehrere 3D-Custom-Layer ordnet MapLibre nicht verlässlich
(gemessen 06.09.2026: mal lag der zuletzt angelegte oben, mal unten), und
Tiefenschreiben zerschneidet die überlappenden Segmente einer Linie — deshalb
eine Ebene, Reihenfolge im Array, Tiefe nur lesen. Die drapierten Ebenen
werden nach dem Anlegen entfernt; `advanceFrame` setzt Bereiche nur für die
Haupt-Spuren (`__rzTrack3dHaupt`), Farben je Punkt liefert `__rzPointColors`
(Farbverlauf nach Distanz/Metrik, Etappenfarben, Verbindungen durchsichtig).

WYSIWYG-Angleich an die drapierte Vorschau (gemessen an Marcs 4K-Render,
06.09.2026): Ghost-Breite × 0,55 (MapLibre drapiert dünner als die CSS-Breite),
Strich × 5 / Lücke × 1,8 (mit runden Strich-Kappen ≈ 11 bzw. 2,6 Linienbreiten
sichtbar), Strichelung am BODEN verankert (Merkator-Strecke, Bezugslänge je
ganzer Zoomstufe) — sie atmet beim Zoomen, wandert aber nicht. Glättung:
gleitendes Mittel über die Punkte innerhalb ~3 Bildpunkten (Indizes bleiben
1:1, der Laufpunkt trifft seinen Index). Diese Angleiche entfallen, sobald die
Vorschau ebenfalls rz-line3d nutzt. Noch drapiert: Mehrspur-Pfad (mtrack),
Vorschau im Animator, Tour-Map.

Prüfstand dafür: `scratchpad/messen_schorf.py` (Strichdicke je Farbe, Toggle je
Farbe in Zoom- und Haltephase gegen den Referenz-Render) und
`scratchpad/check_html_js.py` (alle Skriptblöcke der Render-Seite mit
`node --check`; `RZ_DUMP_HTML=<pfad>` schreibt die Seite).

**IGC von selbst in die Luft (15.10.2026, `_flugAuto` am Ende von `applyGlobalGpx`):** `.igc` + aktives Projekt ohne `animator.flug_3d` → `anim-terrain` und `anim-mc-flug3d` per change-Ereignis an (bindSetting schreibt ins Projekt, danach entscheidet das Projekt). Ohne Projekt nur ein Hinweis (sonst landete `flug_3d` global in settings.json und jede spätere Tour flöge). Mapbox: Hinweis. DJI (`series.sensors.rel_alt`): nur Hinweis. Test `tests/test_flug_auto_igc.py`.

**Laufpunkt in der Luft — `ui/js/rz-punkt3d.js` (15.10.2026):** Custom-Layer, ein Bild als Viereck in Flughöhe (Projektion wie rz-line3d, auch Globus; keine Tiefenprüfung). `karte: true` = flach in der Kartenebene, gedreht um `drehung` (Grad ab Nord, im Uhrzeigersinn; Merkator-y nach Süden) wie `icon-pitch/rotation-alignment: map`; `karte: false` = aufrecht, feste Bildpunktgröße wie `viewport`. Textur wird jedes Bild gebunden (MapLibre lässt Einheit 0 belegt). Der Animator merkt sich in `dotEbenenAufbauen` je Zweig das Bodenbild als `_dotLuft = {bild, key, cssPx, dreht, karte}` (Kugel/Dezent als Canvas über `_kugelBild`); `_flugPunkt(pos, brg)` setzt die Ebene `flug-3d-laufpunkt` (Lot bleibt in `flug-3d-punkt`), `_flugPunktNeu()` nach jeder Änderung. Prüfstand `__rzFlug.laufpunkt()`. Test `tests/test_flug_laufpunkt.py`.


**Röhre, Komet, Nachglühen (06.11.2026):** Einstellungen im Projekt (`animator`): `linie_3d` (`flach`|`roehre`),
`roehre_glanz` (0–1), `roehre_breite_m`, `roehre_abstand_m` (Lücke Boden → Unterkante; Mitte = Abstand + Dicke/2),
`kopf_3d` (`komet`|`pfeil`|`puk`|`punkt` = Bild des Laufpunkts über rz-punkt3d), `nachgluehen_sek` (0 = aus), `glut_look`
(`linie`|`koralle`|`warmkalt`|`pink`|`tuerkis`). Neue Projekte: Röhre, Komet-Pfeil (`kometpfeil`, Scheine hinter der Kerbe), 1,5 s (`core/sessions._project_from_defaults`);
`tests/szene_umgebung.projekt` legt Testprojekte flach ohne Nachglühen an, wenn der Test nichts anderes setzt.
Versteckte Eingaben `#anim-linie-3d …` (bindSetting) → `_roehre()` baut daraus die Röhren-Beschreibung, die über die
Flug-Ebene (`_flugAnwenden`/`_flugSpuren`, Zweig „Röhre, nicht Flug in der Luft“) gezeichnet wird; `_roehreGeaendert()` baut
nach jeder Änderung neu (beim Laden nur, wenn sich der Stand geändert hat). Mapbox → `_flugMoeglich()` = `mapbox` → flach,
einmal je Projekt ein Hinweis, Zeile `[data-roehre-mapbox]` im Panel. Bedienung: Aussehen-Panel der Haupt-Tour
(`_r3Zeilen`/`_r3Verdrahten`, spiegeln die versteckten Eingaben) und Video-Assistent Reiter Linie (`w.ls.roehre/glut/
glutSek/glutLook/kopf/glanz` → `vaPatch`, `r3Stand()`). Speicherlisten: `core/rzstyle.ANIMATOR_SCHLUESSEL`,
`app.videovorlage_eigen_speichern`, `_ctVvMerken`.
**Nachglühen nach Alter:** `_glutZeiten()` gibt je Trackpunkt die Videosekunde, in der der Kopf ihn passiert (aus
`_paceMap`, Schnitt und Phasen wie Laufpunkt/Schilder); rz-line3d bekommt sie als Attribut `a_zeit` und färbt im Shader nach
`u_jetzt − a_zeit` (`window.__rzVideoSek`) über die Stufen des Looks (`GLUT_LOOKS`, `_glutDaten`) bis zur Endfarbe. Eine
zusätzliche Halo-Spur (`halo.stark`, additiv) gibt den Lichthof. 2D: `_glut2d` schneidet aus der gelaufenen Strecke das
Stück jünger als `sek` und setzt einen `line-gradient` an festen Altersstufen auf `preview-schweif(-glow)`; der alte
Schweif (`schweif_pct`) gilt nur, solange `nachgluehen_sek` 0 ist. **Tiefe:** `u_tiefeHebM` (80 m) hebt die Röhre nur im
Tiefentest an, damit gröbere Geländekacheln beim Nachladen sie nicht bildweise verdecken (Flimmern); am Kopf ausgeblendet.
**Komet** (`rz-figur3d`, Form `komet`): unbeleuchtete weiße Kugel + zwei additive Scheinflächen (`lookAt` auf das Auge,
die Kamera ist eine reine Matrix), vor der Röhre eingehängt (schreibt Tiefe). Größe aus der Projektion von 1 m quer zur
Blickrichtung (nicht `map.project` am Boden — das pumpte am Hang), Bodenhöhe aus den Punkthöhen der Röhre (`_boden` der
Schattenspur, `setFigur({ boden })`). Die Röhre weitet sich zum Kopf (`kopf {faktor, sek}`) und endet am Kugelrand
(`kopfLuecke`); `kopf.farbe`/`farbSek` (`u_kopfFarbe`) färbt ihren Anfang in der Kopffarbe (Perlmutt `#fffbf2`) und blendet
über 0,3 s in die Glut, ungeschattet wie der unbeleuchtete Kopf (Prüfstand `__rzRoehreSetzen({ kopfFarbe: false })` = alt). Prüfstand: `window.__rzRoehreStand()`, `window.__rzRoehreSetzen({...})` (überschreibt die Einstellungen),
`window.__rzGlut2d`, `window.__rzGlutZeiten()`. Test `tests/test_roehre_komet.py`.
**Tiefe um den Kopf (08.11.2026):** `u_tiefeHebM` (80 m) ließ ältere Stücke derselben Strecke den Tiefentest gegen den
3D-Kopf gewinnen — auf Hin-und-zurück-Wegen lag die abgekühlte Röhre des Hinwegs als Band über dem Pfeil, sobald er zur
Kamera zeigte (Marc, Schorfheide #3, s 12; gemessen per Export mit/ohne Anhebung). Die zeitliche Abblendung am Kopf
(`kopf.sek`) half nicht. Jetzt räumlich: `opts.kopfOrt()` = `{ lng, lat, rM }` (Animator: Figur-Ort, 3 × Kopfgröße) →
Uniform `u_kopfOrt` (Merkator x, y, Radius); im Radius keine Anhebung, bis zum doppelten Radius blendet sie ein — nur für
Spuren mit `kopf`. Die Halo-Spur bekommt dafür wie der Schatten `kopf { faktor: 1.0001, sek }` (endet dann auch an der
Kerbe). **Ältere Stücke unter dem Kopf aussparen:** Auf Hin-und-zurück-Wegen fährt der Kopf durch die Röhre des Hinwegs
(gleiche Höhe, etwa so dick wie der flache Komet-Pfeil) — sie ragte auch ohne Anhebung oben heraus (Schorfheide s 11).
`kopfOrt()` liefert dazu `schnittM` (0,85 × Kopfgröße) und `altSek` (2,5 × schnittM / Kopftempo, `_kopfTempo()`); der
Vertex-Shader gibt `v_kopfRel` (Lage zum Kopf in Schnitt-Radien) weiter, der Fragment-Shader verwirft Stücke älter als
`u_kopfAltSek` innerhalb 0,8 Radien (weicher Rand bis 1,0) — nur mit Nachglühen (Zeiten je Punkt). **Bodenschatten unter dem Kopf:** Spur-Option `kopfAus: k` spart unabhängig vom Alter aus (`u_kopfAus`, Radius k × schnittM, weich ab 0,8). Der Röhrenschatten (Spur 0) hat `kopfAus: 2.5` — er endete in der Kopfmitte am Boden, also auf Höhe der Pfeilmitte, und stritt an Spitze und Flügelkanten mit dem Pfeil um die Tiefe; graue Flecken flimmerten (Schorfheide s 21–22, gemessen: nur Schatten an → Fleck, nur Röhre → sauber; 1,4 reichte nicht, 2,5 schon). Unter dem Kopf liegt dessen eigener Schatten. `u_kopfSchnittR` wird dafür auch ohne `altSek` gesetzt. **Kopf nach Neuaufbau:** rz-line3d ruft
`opts.nachAufbau()` (per `setTimeout`, nicht mitten im Zeichnen), wenn die Spur beim Zoomen/Nachladen des Geländes ihre
Bodenhöhen neu gerechnet hat; der Animator setzt dann den 3D-Kopf neu (`_flugPunktNeu`), dessen Höhe aus denselben
`_boden`-Werten kommt — sonst schwebte er in der Vorschau bis zum nächsten Bewegen neben der Röhre (gemessen ~10 m nach
Zoom 13,6 → 17). Prüfstand `layer._aglMin`.
**Web-Karte: Track-Links (08.11.2026):** je Track `link` (Projektfeld `webkarte.tracks[].link`, Haupt-Track `main_link`/
`main_name`, Ziel `link_ziel` `_top`|`_blank`); mit Link/Name geht immer die Track-Liste in den Export. `core/tourmap_leaflet.py`
`sicherer_link()` lässt nur http(s), mailto und relative Adressen durch; im Template `rzLinkTrack`: unsichtbare breite
Klickfläche (`.rz-link`, weight ≥ 16) über der Linie, Tooltip mit Namen, Klick über ein `<a target>` (aus dem iframe heraus
nach `_top`). Fix: `fitBounds` hing am Nordpfeil-`else`. Test `test_webkarte_track_link.py`.
**Tour-Auswahl mehrfach (08.11.2026):** `rzArchivTourenWaehlen` (ui/js/util.js) — Alle/Keine (`alleSetzen`), Shift-Klick
(`_letzterKlick`, Klick an der Zeile, preventDefault), Strg/⌘+A am Dokument solange offen (`_tasteA`, im Textfeld nur leer),
Limit 5000 (einzel: 300). Test `test_touren_mehrfachauswahl.py`.
**Röhre: Gelände-Ausgleich am Kopf (09.11.2026):** `u_tiefeHebM` (Tiefe wie 80 m höher verglichen, gegen gröbere/feinere
Geländekacheln) fiel hinter dem Kopf über `u_kopf.y` Sekunden Videozeit weg (Teide 1,7 km/s → ~400 m Nachglühen ohne
Ausgleich, Lücken) und im Umkreis 3–6 Kopfgrößen ganz. Jetzt `hebT = min(u_tiefeHebM, 0,5 × Abstand zum Kopf in m)`:
vor den Kopf kommt ein Stück nur bei Anhebung > Abstand × tan(Blickhöhe), bei ≤ 63° nie; steiler deckt der Kopf nur,
was unter ihm liegt (Pfeil-Umriss spart es aus). Teide 7 s/8 s: durchgehend statt zerhackt.
**Bergnamen hinter Schildern (09.11.2026):** Schilder sind die Symbol-Ebene `anim-signs-lyr`, die Bergnamen eine DOM-Ebene
darüber. `rzBergnamen.erstellen(map, { belegt })` — `belegt(kasten)` (Animator `_bnSchildDa`: `queryRenderedFeatures` im
Kasten auf `anim-signs-lyr`, Feature-State `op` > 0,05) → der Name wird nicht gewählt und blendet aus. Test
`test_bergnamen` A2 (mit Gegenprobe).
**Röhre nicht im Pfeil (09.11.2026):** Tiefe/Aussparung am 3D-Kopf (`opts.kopfOrt()`) hingen an `kopf` der Spur, den
es nur mit Nachglühen gab — ohne lief die Röhre bis in die Pfeilmitte und ragte aus dem flachen Pfeil, bei schlängelndem
GPS-Weg auch quer hindurch (Pfeil zeigt geglättet). Jetzt: Spur-Option `kopfOrtAn: true` (Hauptröhre, Bodenschatten mit
`kopfAus` 2,5) holt den Kopf-Ort auch ohne `kopf`; `_kopfOrt()` liefert beim Pfeil/Komet-Pfeil `pfeil: { dreh, groesseM }`,
rz-line3d setzt `u_kopfPfeil` (Richtung in Merkator, Größe) und verwirft im Fragment-Shader die Spur im Pfeil-Umriss
(Spitze 0,75 · Flügel ±0,54/−0,75 · Kerbe −0,36 in Pfeilgrößen; Rand +0,16 an den Flanken, +0,04 an der Kerbe, vorn bis
0,87) — nach Mittellinie, egal wie alt; hinter der Kerbe (Röhrenende 0,5) bleibt sie. Prüfstand `window.__rzKopfPfeil`.
Test `test_roehre_im_pfeil.py` (alter Code: 87 % des Pfeil-Inneren rot).
**Lichthof am 3D-Kopf (09.11.2026):** die Lichthof-Spur (`halo`) bekommt `kopfOrtAn: true` auch ohne Komet-`kopf`; im
Halo-Zweig des Fragment-Shaders vor dem additiven `return`: im Pfeil-Umriss (`u_kopfPfeil`) bzw. im Kopfrund
(`length(v_kopfRel) < 1.2` Schnittradien) kein Lichthof — sonst lag er bei 3D-Pfeil/3D-Puk/Kugel mit Nachglühen über dem Kopf.
**rz-figur3d aufräumen und „obenauf“ (09.11.2026):** `onRemove` gibt alle gebauten Modellnetze (`_modellGeoListe`) und
den three-Renderer frei (`renderer.dispose()` lässt den geteilten Kontext der Karte stehen). „obenauf“ beim 3D-Modell
zeichnet MIT Tiefentest, aber mit `gl.depthRange(0, 0.002)` (danach zurück auf 0…1): vor dem Gelände und in sich richtig
sortiert — ohne Tiefentest malten ferne Räder und Innenflächen über die Karosserie.
**Röhren-Zeiten nachziehen (08.11.2026):** `_flugSpuren` merkt `_flug.glutZ` (die Zeiten, mit denen die Röhre gebaut
ist); `_flugGlutPruefen()` (am Anfang von `_flugPunkt`) setzt die Spuren neu, sobald `_glutZeiten()` ein anderes Feld liefert
(Tempo-Tabelle kam später, Dauer/Intro geändert) — sonst lief der Kopf der Röhre davon (Mammut-Tour: +4 %).
**Spitze = Ankerpunkt der Schilder (13.11.2026):** `rzDrawSign` (sign_draw.js) liefert neben `anchor` (Bildrand, auf
den der Geo-Punkt fällt) `spitze = [dx, dy]` in CSS-px: so weit muss das Bild verschoben werden, damit die Spitze
(Nadel, Sprechblasen-Spitze, Fuß von Box/Pfosten) genau auf dem Punkt steht — bei Zeiger links/rechts seitlich, mit
Schatten auch `mb` px nach unten. Verbraucher, alle mit demselben Wert: Schild-Ebene der Vorschau und der Szene
(module.js: `_animSignSpitze` je Bild-ID gemerkt, Feature-Eigenschaft `spitze`, Layout `icon-offset` — MapLibre
multipliziert ihn mit `icon-size`), Editor-Marker (`_animSignDomRand`: `setOffset(spitze × Größe)`, `sign_dom.js`
legt ihn in `__bildMass.spitze`), Rückfall-Render (`core/animator.py` signs_block) und Höhepunkt-Export
(`core/szene.py` `anchor_px`). Der alte Randversatz `rzOff` wird nicht mehr gelesen. Einmalige Umrechnung alter
Projekte: `_animSignsSpitzeUmstellen` rechnet je Projekt (Merker `signs_spitze` / `tourmap_signs_spitze`) frei gesetzte
Text-Schilder so um, dass die Spitze in der geöffneten Ansicht stehen bleibt — erst wenn die Kamera ruht (zweimal
gleiche Kamera nach `idle`), iterativ mit `project`/`unproject` (unproject trifft im Gelände nicht immer). Schilder auf
der Strecke bleiben auf ihrem Streckenpunkt. Tests: test_schild_spitze (MapLibre, Spitze gemessen), test_schild_spitze_app.

**Render-Zeichenfläche bis 8192 px (13.11.2026):** MapLibre deckelt den Canvas per `maxCanvasSize` (Standard 4096) und
senkt sonst still den Pixelfaktor — große Renders (Druck-Standbild, 4K mit SSAA, „Höchste Qualität“) wurden weich
hochgezogen. Im Render-Modus setzt `util.js` `maxCanvasSize = rzRenderMaxCanvas()` (`RZ_RENDER_MAX_KANTE` 8192, nie über
`MAX_RENDERBUFFER_SIZE`/`MAX_VIEWPORT_DIMS` der Grafik), der Rückfall-Render `core/animator.py` `RENDER_MAX_KANTE`;
`_render_ss` deckelt das Supersampling so, dass die Kante ≤ 8192 bleibt. Das Szene-Standbild schreibt die Größe der
Zeichenfläche ins Log („Standbild-Zeichenfläche …“, Warnung bei Deckel). Export-Dialog: Formate 3:2/2:3, Stufe „Druck“
(`druckKurz`: ~20 MP je Format) nur für Standbilder. Offen: Luftbild-Kacheln bleiben bei Pixelfaktor ~7 weicher als
Linien/Schrift — eine dritte Kachelstufe (`kachelStufen` 3) brachte messbar nichts. Test: test_druck_standbild.

**Luftmodelle nie im Gelände (12.11.2026):** `rz-figur3d` setzt Luftmodelle (`rzModelle.LUFT`) mit der Mitte auf `agl`.
Ohne Flugmodus gibt der Animator `agl 0` (`_bodenPunktSetzen → _modellZeigen`) — die untere Hälfte steckte im Gelände
(FPV-Ringe bis −0,21 Modelllänge unter der Mitte). `_modellGeometrie` merkt sich die Unterkante (`unter`, Modelllänge = 1),
`render` hebt den Körper um `heben = max(0, (unter + 0,1) × groesse − agl)`; der Schatten bleibt am Boden und wird mit
`agl + heben` weicher. Prüfstand `_hebenM`, `_modellUnter`; Test `test_drohne` (Teil D, auch mit `agl 0`).

**rz-figur3d im Globus (08.11.2026):** bei `projectionTransition > 0` kommt die Modellmatrix aus
`map.transform.getMatrixForModel([lng, lat], boden + agl)` (gleiche Achsen x Ost/y oben/z Süd in Metern), sonst wie bisher
aus MercatorCoordinate — Komet-Kopf und 3D-Modelle erscheinen auch im Globus (Prüfstand `layer._globus`).
**Laufpunkt als 3D-Modell (08.11.2026):** Fahrzeug-Aussehen `3d` (`FZ_STILE`, Projektfeld `marker_dot_fz_stil`). Modelle in
`ui/js/rz-modelle.js` (aus dem Prototyp der Web-Fassung, dort gleiche Datei — beide pflegen): 20 Arten aus Grundkörpern in
Metern, normiert auf Länge 1, Rollen je Dreieck (`farbe`, `farbe2`, `glas` …), `mesh(art, phase)` (48 Bewegungsstufen je
Zyklus, `ZYKLUS` in Sekunden), `vorschau(art, px, p)` malt die Kacheln (Maler-Verfahren). Gezeichnet von `rz-figur3d`
mit Form `modell` (`_modellGeometrie`: Modell x/y/z → three −x/z/y, vorn = +z wie der Pfeil; Geometrie je Stufe in einer
WeakMap, Farben sRGB → linear bei Farbwechsel; `obenauf` schaltet den Tiefentest ab). Eigene Ebene `anim-dot-3d`
(`_modell3dSetzen`), am Boden aus `_bodenPunktSetzen`, in der Luft/auf der Röhre aus `_flugPunkt` (`_dotLuft.modell`);
`_bodenPunktHeben` hebt sie mit. three.js lädt beim ersten Modell nach und zählt solange in `_fzLaedt` (Video wartet über
`__rzAnimBereit().fzBilder`). Bewegung `_modellBewegung(art, frac)` → `{ phase, ruhe }`: Phase an der STRECKE (Weg bis frac / mittleres Videotempo
`vRef` = Weg zwischen Fahrtbeginn und -ende / Animationsdauer, / ZYKLUS) — stehende Punkte der Aufzeichnung bringen keinen
Weg, keine Bewegung. `ruhe` aus der Zeitachse (`_fracBeiZeit(t)` = trackFracAusAnkerHaupt(_sgAnkerAusZeit(t))): wie lange der
Punkt an `__rzVideoSek` schon steht und noch steht (Schritte 0,1 s, max. 0,8 s, Toleranz max(5 cm, 0,3 × m/px)),
`min(smooth(zurück), smooth(voraus))` — deterministisch beim Springen, geht vor dem Losfahren wieder in den Schritt.
Hubschrauber und Ballon (`_MODELL_UHR`): Phase an der Videozeit, keine Ruhe — Rotor/Flamme laufen im Stand weiter.
rz-modelle: `mesh(art, phase, ruhe)` (8 Ruhestufen im Cache), Modelle mischen ihre Pose zur Ruhe (`bein`, `mix`); Prüfstand
`__rzModellBewegung`; Neigung am Hang s. „Laufpunkte am Hang“ (0.9.884). Wo nur ein Bild geht (weitere
Touren, Etappen-Editor, Mapbox) gilt `3d` wie `symbol` (`_fzAlsSymbol`). Test: `test_laufpunkt_modell3d.py`.
**Zeitleiste (08.11.2026):** Spaltenbreite `--tl-lbl` (CSS-Variable statt fest 84 px, Griff `.tl-lbl-griff`, localStorage
`rz-tl-beschriftung`); Höhenziehen kappt zuerst die Spurhöhe (`_tlSSetzen(…, ziehen)`, `_tlSKappen` per Halbierungssuche)
statt Gruppen zuzuklappen; Medien-Spur mit `.lane-klapp`; Overlay-Balken-Text = `_ctInhalt(c)` + Zeit.
**Gelöschte Auto-Schilder:** `_animSignsDelete`/`_animSignsClearAll` merken `auto`-Schlüssel in `hl_entfernt` (nach dem
Speichern → ein ⌘Z-Schritt), `_hlSchilderAbgleichen` zählt sie als belegt; Art wieder anhaken räumt ihre Schlüssel aus.
Einblendung: „Fertig“ in der Werkzeugleiste (`data-wz="fertig"`) und Esc → `_ctEditorZu`.
**Reiter 2D/3D (08.11.2026):** `_dotKacheln` zeigt bei der Haupt-Tour (`mitKopf`) die Reiter `data-reiter` 2d/3d; der Reiter
folgt der Wahl (`_dotIst3d`: Kopf ≠ punkt oder Aussehen `3d` + Fahrzeug), `_dotReiter` merkt einen Reiterklick bis zur
nächsten Kachel. 3D-Kacheln `m:<fahrzeug>` (setzen Aussehen `3d` + Form) und `k:<kopf>`; 2D-Fahrzeug bei Aussehen `3d` → zurück
auf `_fz2dZuletzt`. „Fahrzeug-Aussehen“ zeigt nur `_FZ_STILE_2D` und verschwindet im Reiter 3D.
**Kopf in der Laufpunkt-Form (08.11.2026):** kein eigenes Feld „Kopf“ mehr; `_dotKacheln(…, mitKopf)` stellt bei der Röhre
`k:kometpfeil|komet|pfeil|puk` vor die Formen (setzen `anim-kopf-3d`), jede andere Form setzt `punkt`; `_dotKachelnAlle()`
zieht Seitenleiste und offene Panels nach (Röhre an/aus, `_roehreGeaendert`). Assistent: dieselben Köpfe vorn in `va-lp`
(`k:`-Knöpfe, nur bei Röhre sichtbar); die alte Kopf-Wahl hatte dieselbe id wie die Reiterleiste (`#va-kopf`) und war tot.
3D-Modelle: `dotModellTempo()` (`anim-dot-modell-tempo`, `marker_dot_modell_tempo`, Zeile `data-nur-3d` im Track-Editor)
teilt ZYKLUS in `_modellBewegung`. Auto-Form: `dotModellAuto()` (`anim-dot-modell-auto`, `marker_dot_modell_auto`, neun
`AUTO_FORMEN` = rz-modelle `VARIANTEN.auto`), `_modellArt(art)` setzt sie beim Auto ein; Kacheln `_autoKacheln` (Zeile
`data-nur-auto3d`, nur 3D + Form Auto).

**Drohne (10.11.2026):** Art `drohne` überall, wo es Verkehrsarten gibt: `FAHRZEUGE`/`FAHRZEUG_NAMEN` (module.js, nur
Symbol/3D), `bewegung.js ARTEN` + Symbol `ui/img/bewegung/drohne.svg` (gezeichnet mit PIL in den drei Symbolfarben, dann
`scripts/bewegungsarten_svg.symbol_svg`; Pfade per `bewegungsarten_svg.py js`), `route.ARTEN_GERADE` (Etappe als Bogen wie
der Hubschrauber), `_ET_ZEIT`, `WANDER_GRUPPE` (flug), i18n `animator.dot.fz_drohne`. rz-modelle: sechs Bauformen
`VARIANTEN.drohne` (`drohne` aus dem Web-Prototyp, dazu `drohne_mini`, `drohne_fpv`, `drohne_race`, `drohne_360`,
`drohne_profi`; Helfer `ringXY`, `huelse` (hohle Hülse mit Innen-/Außenwand), `rotor`, `rotorDreh` paarweise gegenläufig),
alle in `LUFT`, `ZYKLUS` 0,3 s. Bauform-Wahl verallgemeinert: `MODELL_FORMEN = {auto, drohne}` (Liste, verstecktes Feld
`anim-dot-modell-auto`/`-drohne`, Zeilentitel, i18n-Präfix), `_modellForm(art)`, `_modellArt(art)`, `_hatModellFormen()`;
die Zeile `data-nur-auto3d` zeigt die Formen der aktuellen Art, Titel über `[data-form-titel]`. Gespeichert als
`marker_dot_modell_drohne`. Rotoren laufen an der Videozeit (`_modellUhr`: Hubschrauber, Ballon, `drohne*`).

**Drohnenflüge erkennen (10.11.2026):** Fortbewegung `drohne` im Archiv (`library._ACT_WORDS`, ganz hinten — „Wanderung mit
Drohne“ bleibt Wanderung; Label `library.act.drohne`, Symbol `rz-drohne` in icons.js). Quellen: (1) DJI-Untertitel —
`imports._parse_rows` legt bei `dji_srt` `geraet: {art: drohne, hersteller: DJI}` in die Tour-Ebene; `ensure_gpx` sammelt
die Tour-Ebene jetzt für `_MIT_TOUR = (.fit, .srt)` (Cache ohne `tour` → einmal neu); `fitmeta.aktivitaet` liest `geraet`.
(2) Ersteller einer Drohnen-App (`library._DROHNEN_APP_RE` auf `creator`) oder DJI-Mission (`xmlns:wpml`, nur KML-Kopf).
Rangfolge in `library.aktivitaet_erkennen()` (Archiv-Zeile und Import-Assistent `eingang_pruefen`): Tour-Ebene → Drohnen-
Quelle → Name/Tempo. Bestehende Archive: Schema 3, `_migrate_drohne` (SRT/KML `mtime = 0`, GPX mit Drohnen-`source` direkt
umgestellt, nie bei `track_meta.activity_user`). Animator: `animator_load_gpx` liefert `stats.activity` (jetzt mit dem
Original-Pfad nachgeschlagen — vorher die umgewandelte Kopie, FIT-Läufe bekamen nie Pace), `stats.geraet`, `stats.quelle`
(Archiv-`source`) und `stats.drohnen_datei` (`library.drohnen_datei`: Ersteller aus dem Dateikopf, auch außerhalb des
Archivs). `_drohneAuto(path)` nach `_flugAuto` in `applyGlobalGpx`: Drohnenflug (`_istDrohnenflug`: activity, geraet,
drohnen_datei, `rel_alt`) + Projekt ohne `marker_dot_drohne_auto` → Kopf „punkt“ (bei Röhre), `anim-dot-fz-stil` = 3d,
`anim-dot-style` = drohne per change (Undo-Schritt), Bauform `drohne_360` bei Antigravity, Merker ins Projekt; der Hinweis
nimmt den „Flug in der Luft“-Hinweis von `_flugAuto` mit (ein Toast-Element, sonst überschrieben). Ohne Projekt nur ein
Hinweis, nie im Render. Video-Assistent/Schnell-Video: `schnellvideo_vorschlag` liefert `drohne` (Archiv-`activity`,
`tour_meta.geraet`, `drohnen_datei`, `rel_alt`), `w.drohne` → `vaDrohneHalten(w)` nach jeder Stil-/Vorlagenwahl (`lp` = fahrzeug/drohne, außer „aus“). Prüfstand `window.__rzDrohneAuto`. Test `tests/test_drohne.py` (A–E, WebKit + Chromium + Video).
Nicht gebaut: GPS aus DJI-MP4 ohne SRT (Telemetriespur `djmd`, Air 3S/Mini 5 Pro/Mavic 4), AirData-/Litchi-CSV,
Antigravity-`.insv`/`.insp` (braucht eine echte Datei).

**Logbuch-Art „Flug“ (11.11.2026):** `logbuch._prior` → „flug“ bei Fortbewegung drohne/Gleitschirm/Flug, `_anzeige_art`
macht dann gehen/laufen/rad/fahrt/unsicher zu „flug“ (wie Wassersport); „flug“ in `HAND_ARTEN`, `FAMILIE`, Nachbarschaft,
`gpx.ARTEN_MIT_ZAHLEN`, `_ABSCHNITT_AKTIVITAET` (→ drohne). Nicht in `lernen.ARTEN` (kein Lernziel). UI-Tabellen in
logbuch_ansicht.js, gpxinspect, library (Kurzfassung mit Dauer wie Fahrt), Animator `_LB_FZ.flug = drohne` (Gleitschirm-
Archiv → gleitschirm). `_lbFzVon`: Symbol-Arten nur bei Plakette/Bildern ersetzen, bei „3D-Modell“ das Modell.

**„Zeig mir“ im Track-Editor (11.11.2026, fragen.js `zeigMir`):** Beschriftungs-Treffer im Animator (`art: label`) — steht die
Beschriftung nicht sichtbar im Animator, öffnet `animVorher` den Track-Editor (`__rzAnimTrackEditor("haupt")`) und sucht
dort; nichts gefunden → wieder zu (außer Laufpunkt-Feld `animator.dot.*`). Ausgeblendete Zeilen (`data-nur-*`) und
Laufpunkt-Felder, die gerade anders heißen, führen zur Laufpunkt-Form (`[data-dot-wahl]`). Test test_drohne D.
**Röhre ist kein Flug:** `_flug.an` heißt nur „Flug-Ebene steht“. Alles, was den echten Flug meint (feste Blickrichtung `_flugKameraRuhig`, kein Kamera-Ausweichen, Bildmitte in Flughöhe `_flugKameraPlus`/`__rzFlugMitte`, Boden = GPX − Höhe über Grund, Hochflug, Wartesprüche „Flug“, IGC-Automatik, Zeile „Strecke“) fragt `_luftFlug()` (Schalter) bzw. `_flugLuftAn()` (Schalter + Ebene an). Sonst bekam jede Röhre eine starre Blickrichtung (test_schnellvideo_fotostopps).

**Farben je Segment (15.10.2026):** `segColors: [[rgbaAnfang, rgbaEnde]…]` je Segment (0..1, Vorrang vor `colors` je Punkt) — jedes Segment hat eigene vier Eckpunkte, ein harter Farbwechsel an einem Punkt braucht so keine Zusatzpunkte (die Bereiche `setRanges` hängen an den Punktindizes). Die Fluglinie im Animator (`_flugSegFarben`) wertet dafür den line-gradient-Ausdruck der Bodenlinie aus (`_verlaufAusdruck`/`_maskeAusdruck`, dieselben Bausteine wie `applyPreviewColorGradient`) — je Segment am Anfang (`_ausdruckBei(expr, p, false)`) und Ende (von links), `p` aus der Bodenstrecke `_cumGeoM` wie MapLibres `line-progress`. `applyPreviewColorGradient` ruft `_flugFarbenPruefen`: ändert sich `_flugFarbSchluessel` (Quelle, Modus, Stops, Farben, Etappen, Farbe je Tag), wird die Fluglinie neu aufgebaut. Test: `tests/test_flug_farbwechsel.py`.

**Geländehöhen nachladen (06.10.2026):** Die Ebene fragt die Bodenhöhe (`queryTerrainElevation`) beim Aufbau ab. Früher nur beim ersten Laden und je ganzer Zoomstufe — fuhr die Kamera (Anflug, Folgen) in Gegenden, deren Geländekacheln beim Aufbau fehlten, kam dort 0 m und die Linie lag unter dem Berg (4K-Export „Flug in der Luft“ ohne Linie). Jetzt markiert jedes `sourcedata` der Geländequelle mit `tile` die Höhen als veraltet; der nächste Zeichenlauf baut neu (höchstens alle 200 ms). Spuren mit `agl` liegen mindestens ~3 Bildpunkte (in Metern der aktuellen Zoomstufe) über Grund, damit bodennahe Stücke nicht in der Geländefläche verschwinden. `_bodenProbe` hält ~20 abgefragte Höhen der ersten Spur für den Prüfstand (`tests/test_line3d_hoehen_nachladen.py`).

Diagnose-Knöpfe (nur Env, Prüfstand): `RZ_SIGNDEBUG=1` (Schild-Kacheln/Zoom je
Bild), `RZ_L3D_DEBUG=1` (Projektions-Argumente der 3D-Linien), `RZ_RTT_Q`,
`RZ_MESH` (Gelände-Textur/Netz, Vendor-Patch `rz-patch rttquality/meshsize`).

**Lotlinien ausdünnen (15.10.2026).** Spuren mit `lot: true` (senkrechte Linien unter einer Fluglinie) merken sich
ihre Koordinaten im Puffer (`lotCoords`). `_lotSchritt` misst je Bild den Median-Abstand benachbarter Lotfüße auf dem
Bildschirm (`map.project`, Gerätepixel) und wählt k = 1, 2, 4 … so, dass mindestens `LOT_MIN_PX` (6) Pixel dazwischen
liegen; zurück zu kleinerem k erst ab 1,3 × Schwelle. Gezeichnet wird dann je k-ter Linie ein eigener `drawElements`,
am Punktindex ausgerichtet (wächst die Spur, wandern keine Linien). Grund: in der kleinen Vorschau standen die Linien
dichter als ein Pixel, beim Fahren lief ein Moiré durch den Vorhang; im 4K-Video bleibt k meist 1. Test:
`tests/test_lot_ausduennen.py`.

**Animator — Versatz folgender Keyframes + Warnzeile (15.10.2026).** Ein center-Event ohne Wert (Keyframe folgt dem Track
bzw. Gesamtsicht) kann `versatz: [Δlng, Δlat]` tragen. `_kfPatchAusKarte` schreibt ihn beim Kartenziehen (ausgewählter
Keyframe) als Abstand zur Basis-Mitte `_kfBasisMitte(anker)` (Folgepunkt bei „Kamera folgt dem Track“, sonst
`fitKameraGesamt`). `interpolateCameraJs` liefert `versatz` (`_interpVersatz`, verblendet zwischen folgenden Keyframes),
alle Kamera-Stellen ohne feste Mitte (Scrub, Probelauf/Render, ruhige Kamera, Kamera-bei-Anker) rechnen
`_mitVersatz(basis, interp)`; gemischte Segmente lösen den Null-Endpunkt mit seinem Versatz auf. Schalter „Kamera folgt
dem Track“ am Keyframe setzt den Versatz zurück. Ohne ausgewählten Keyframe zeigt `_ansichtHinweisZeigen` eine leise Zeile
`#anim-ansicht-hinweis` (keine Knöpfe, `pointer-events: none`); weg bei anderem Abspielort (`scrubPreview`), Keyframe-
Auswahl (`syncScrubberSelection`), Abspielen, Snapshot, Editor aus. Prüfstand `window.__rzAnsichtHinweis()`, Test
`tests/test_ansicht_geaendert.py`.

**Stufenloses Ende (30.12.2026).** `setRanges([[von, bis]])` nimmt für `bis` auch Bruchteile (12.4 = 40 % des Wegs von
Punkt 12 zu 13). Die ganzen Segmente kommen aus dem Eckenpuffer, das angefangene aus einem eigenen kleinen Puffer
(`teilSegment` kürzt Lage, Höhe, Farbe und Zeit auf den Anteil). Im Animator setzt `_flugPunkt` das Ende auf
`segJ + segT`, also genau unter den Laufpunkt; nur mit Nachglühen bleibt es beim nächsten ganzen Punkt, dort kürzt der
Shader nach der Zeit. Test: `test_roehre_stufenlos.py`.

## Seitenleisten + rechte Detail-Spalte — `ui/js/seitenleisten.js` (06.10.2026)

**Gotcha (06.10.2026):** `anwenden()` vergleicht den zuletzt GESETZTEN Spaltenwert (`b.__rzSpalten`), nie `b.style.gridTemplateColumns` — der Browser liest `minmax(0, 1fr)` als `minmax(0px, 1fr)` zurück. Mit dem alten Vergleich lief eine Dauerschleife (`karteNachziehen` → `resize` → `anwenden` → …, ~40/s): Karte vermaß sich dauernd, Tooltips (`resize` → weg) schlossen sofort, WebKit fror unter Last ein. `test_seitenleisten` prüft „keine resize-Schleife im Leerlauf“.

Trailframe-Regel: links die Seitenleiste des Moduls, rechts nur der Detail-Editor des Angeklickten.
Der Baustein arbeitet auf `#module-body` (Raster `Seitenleiste | Fläche [| Detail]`) und setzt dort
`grid-template-columns` inline; das Archiv (`.lib-mode`, drei feste Spalten) bleibt außen vor.

- **Linke Breite:** Griff `.rz-griff[data-seite=l]` am Rand der ersten `.panel`-Spalte, 240–640 px, gemerkt in
  `localStorage["rz-panel-l:<modul>"]`, Doppelklick = Standard 360. Nach jeder Änderung ein `resize`-Ereignis, damit
  MapLibre/Mapbox ihre Fläche neu messen.
- **Detail-Spalte:** `rzDetailSpalte.aufnehmen(el)` hängt ein Editor-Fenster in `<aside id="rz-detail">` (3. Spalte),
  Klasse `.im-detail` macht es statisch (CSS in app.css). Ein anderer offener Editor wird über seinen `.sign-editor-x`
  geschlossen (sein Modul räumt auf). Entfernt der Editor sich selbst, geht die Spalte zu (MutationObserver).
  Breite 280–640, `localStorage["rz-detail-breite"]`, Start 340. Esc schließt (nicht beim Tippen/IME, nicht bei
  offenem Modal). Nutzer: Schild-Editor (`_animSignsOpenEditor`), Einblendungs-Editor (`_ctEditorOeffnen`).
- **Doppelklick-Schutz:** Öffnet/schließt die Spalte innerhalb von 450 ms nach einem Mausdruck, wartet der Umbau —
  sonst rückte die Zeitleiste unter dem zweiten Klick eines Doppelklicks weg.
- ⚠️ `classList.toggle/remove` schreibt das class-Attribut auch ohne Änderung neu. Der Baustein beobachtet `class`
  an `#module-body` — Klassen also nur bei echtem Unterschied ändern, sonst Endlosschleife (Seite friert ein).
- ⚠️ `renderMod()` (app.js) ersetzt `#main.innerHTML` bei jedem Modulwechsel — damit auch `#module-body`. Der Baustein
  beobachtet deshalb `#main` und hängt seine Beobachter an jedes neue `#module-body` neu (`anhaengen`), sonst waren
  nach dem ersten Wechsel Griffe und Breiten weg (Review 06.10.2026).
- Tests: `tests/test_seitenleisten.py` (echte Mausbewegungen), `test_modulwechsel_aufraeumen.py`, `test_overlay_spur_ui.py`.

## Export-Dialog und Karte „Format & Ablauf“ (06.10.2026)

- **`ui/js/exportdialog.js`** — `rzExportDialog.oeffnen({ bild, stamm, ordnerHinweis, starten(pfad), abbrechen })`.
  Eigenes Overlay (`.rz-exp-overlay`, nicht `openModal`: so stapeln Umbenennen/Löschen nicht über den gemeinsamen
  Modal-Stapel). Das Fenster hat **keine eigenen Werte**: es schreibt in die verborgenen Felder `anim-w/-h/-fps/
  -farbraum/-map-smoothing` (Section `#anim-ausgabe-felder`, `hidden`) — die speichern wie bisher je Projekt über
  `bindSetting`; der Codec ist global (`settings.render.codec`). Vorlage/Auflösung = ein ⌘Z-Schritt (`uc.push` +
  `__rzUndoSammeln` wie bei Looks). Eingebaute Vorlagen im Code, eigene in `settings.export_vorlagen`, ★ in
  `settings.export_vorlage_standard`; die ★-Vorlage greift beim Öffnen eines Projekts, das ≤ 10 min alt ist und noch
  keine eigene `width` hat (`standardAufNeuesProjekt`).
- **Ziel ohne Systemdialog (E15):** `export_ziel_vorschlag(name, file_types, ordner_hinweis)` → Ordner (gemerkter
  Dialog-Ordner je Dateiart, sonst `last_save_dir` des Moduls, sonst ~/Movies bzw. ~/Pictures) + freier Name;
  `export_ziel_freigeben(pfad, file_types)` prüft Ordner/Schreibrecht, macht den Namen frei (`_freier_dateiname`,
  nie überschreiben), merkt den Ordner und meldet den Pfad beim Dateischutz an (`nutzer_ziel`, 12 h).
- **Render-Start:** Die Hauptaktion ruft `_exportDialogOeffnen()`; „Exportieren“ setzt `_exportZiel = {pfad, t}` und
  klickt `#anim-render`. Dort ersetzt `_exportZiel` (≤ 10 min alt, nicht für Schnappschuss/Schnell-Video) den
  `pick_save_path`-Aufruf. Der Rechte-Hinweis (Mapbox) kommt davor und klickt erneut — das Ziel bleibt dabei stehen.
- **Pfeilmenü (E16):** `#anim-hauptaktion-mehr` → `.anim-haupt-menue` mit „Aktuelles Bild exportieren“
  (`#anim-snapshot`) und „Als Tour-Map öffnen“ (`#anim-open-tourmap`); beide Knöpfe bleiben verborgen im DOM.
- **„Format & Ablauf“** (`[data-accordion-section="format"]`, erste Karte nach Vorlagen-Leiste und Schnell-Video):
  Pillen `#anim-format-art` (kurze Seite bleibt, `rzExportDialog.groesse`), `#anim-dauer-feld`; unter
  `details#anim-format-mehr` Intro/Halten, Dauer-Modus, Verteilung (`anim-pace`) und Pausen — dieselben IDs wie
  vorher, nur umgehängt. `updateResButtons()` zieht die Pillen nach.
- **Schnell-Video (F-14):** „Video erstellen …“ legt das Projekt an, wartet auf den Animator und öffnet denselben
  Dialog; `starten(pfad)` → `__rzSchnellRender({ ziel: pfad, amZiel: true })` (keine Zwischendatei, „Speichern …“
  wird „Im Finder zeigen“). `abbrechen` schließt die Bühne, das Projekt bleibt im Animator.
- Tests: `test_export_dialog`, `test_schnellvideo_mehr` (eingedampfter Dialog), `scripts/selftest_pace.py`
  (klickt „Exportieren“ im Dialog).

## WYSIWYG-Prüfung Editor ↔ Export (06.10.2026)

- **Skalierung (28.10.2026):** `tests/test_wysiwyg_skalierung.py` öffnet ein Gelände-Projekt (ruhige Kamera, Folgen) in
  WebKit mit 150 % / Fenster 1280×680 (Hoch- und Querformat) und 100 % / 1600×1000, liest an vier Zeitpunkten die
  Vorschau-Kamera und rendert dasselbe Bild über `szene.render_szene_frame` (Kamera kommt aus dessen Protokollzeile
  „Einzelbild … Kamera {…}“). Schwellen: Zoom 0,03, Mitte 2 % der Bildbreite, Neigung 1°, Drehung 1,5°, grobes Bild
  (80 px) 9/70. Ein falscher Ausschnitt fällt nur über die Kamera auf: Gegenprobe mit falscher Vorschaubreite
  (`RZ_SKAL_FALSCHE_BREITE=900`) → Zoom Δ0,41, Bildvergleich dabei nur 1,1/8.
- **DEM-Randfall der ruhigen Kamera (28.10.2026):** MapLibre wirft bei `jumpTo` mit Gelände gelegentlich „RangeError: out of
  range source coordinates for DEM data“ (`_elevateCameraIfInsideTerrain`). In `_faithBuild` setzt `_jumpTrotzDem` die
  Kamera dann direkt am `map.transform`; vorher brach der Stützstellen-Aufbau im Render ab und das Video nahm still die
  einfache Kamera. Test: `tests/test_ruhige_kamera_dem_randfall.py`.
- **Nacht-Test (14.10.2026):** `tests/test_wysiwyg_render.py` ruft `demo_wysiwyg_matrix.py` mit `RZ_WYSIWYG_SATZ=pruefung`
  (vier Fassungen auf ruhigen Looks: Satellit/Häuser rauschen, weil die Vorschau bewusst gröbere Kacheln lädt) und
  `RZ_WYSIWYG_PRUEFEN=1`. Vor jedem Editor-Foto `HILFEN_AUS` (Keyframe-Punkte `preview-kf-pins`, `#anim-uebersicht`,
  Zoom-Knöpfe). Maße: „klein“ = Mittel, „Spitze“ = 99. Perzentil der Differenz nach Verkleinern auf 240 px + Gauß 1,5
  (Schwellen `RZ_WYSIWYG_KLEIN` 4,5 / `RZ_WYSIWYG_SPITZE` 45). Ergebnis-JSON mit `probleme`; bei Rot Bilder nach
  `GPS Studio Final/Nachtlauf/<Stempel>-WYSIWYG`. Erste Funde: Schild-Versatz (F-20) nach Sprüngen im Editor mit alter
  Projektion gerechnet → `sign_draw.js` rechnet bei `moveend` nach (`map.__rzSignRandArgs`, Deckkraft danach neu);
  Nordpfeil/Maßstab verwarfen die gedrosselte letzte Bewegung → Nachzügler in `_ovUpdateNorthScale`.
- **Schild-Versatz (F-20) nachgeschärft (14.10.2026):** `rzSignRandVersatz` schiebt ganz herein, solange ≥ 25 % des Kastens im
  Bild lägen, darunter anteilig (gleitet hinaus), ganz draußen Versatz 0 (vorher blieb der letzte stehen → Schild hing in
  der Ecke, gesehen beim Kranschwenk). Von oben hereingeschoben und über dem Logo (`rzSchutzFlaechen`: `img.ct-bild` mit
  `@lockup…` im Overlay, in Karten-px) → unter das Logo. Prüfstand-Haken `map.__rzSchutzTest`. Test `test_schild_bildrand`.
- **Schild-Versatz höchstens ein Drittel (15.10.2026):** `rzSignRandVersatz` schiebt je Achse höchstens
  `RAND_ANTEIL` (1/3) der Schildgröße herein und nie mehr, als vom Schild noch im Bild läge (gleitet weich hinaus).
  Vorher: ganz herein, solange ≥ 25 % im Bild — trug die Kamera ein Schild hinaus, klebte es lange am Rand (Marc,
  „Fasane“). Ein Zwischenstand mit Gedächtnis (Versatz darf nicht wachsen) wich im Bildvergleich Editor ↔ Video ab
  (Scrubben springt, das Video rechnet Bild für Bild) und flog wieder raus: die Regel muss ohne Gedächtnis sein.
- **Werkzeuge:** `tests/demo_wysiwyg.py` (eine Tour, drei Formate) und `tests/demo_wysiwyg_matrix.py` (9 Fassungen
  weltweit: Karten, Kamera Fest/Folgen/Fahrt, Häuser, Gelände, Schilder, Fotos, Clip, Ton). Je Zeitpunkt
  `#anim-viewport` fotografieren, Export über den echten Dialog, ffmpeg-Bild zur selben Sekunde, „Editor | Video |
  Unterschied“ + Ø (unter ~12 = gleich). Ziel: `GPS Studio Final/Demos/<Stempel>-WYSIWYG-Matrix`. Aufruf mit Filter:
  `demo_wysiwyg_matrix.py "" "Tokio,Rio"`.
- **Prinzip:** Die Szene rendert in der Vorschaugröße (CSS) und rechnet per device_scale_factor hoch — dann ist alles
  in CSS-px gleich. Ausnahme `SZENE_MIN_BREITE` (640): schmalere Vorschau → die Vorschau-Karte zeichnet selbst in 640 px
  und wird per `transform: scale` verkleinert (`updateAnimatorViewport`, Klasse `rz-karte-skaliert`); der Export meldet
  `szene_vorschau_w/h` = Kartengröße (`#map-canvas.offsetWidth`). Leinwand-Prüfung und Fit-Rand rechnen mit der Karte.
- **Glatte Größe (16.12.2026, Nutzer-Meldung Windows 250 %, Vorschau 796×448):** krumme Vorschaugrößen ergaben ein
  Pixelmaß wie 2,41206…, das Chromium als float führt (2,4120605) → MapLibre-Zeichenfläche `floor(796 × 2,4120605)` =
  1919 statt 1920 px, Bild 1081 hoch, die ganze Karte weich hochgezogen (Einblendungen als DOM scharf). Jetzt in
  `_seite_vorbereiten`: `glatte_breite()` rundet die Viewport-Breite auf ein Vielfaches von Breite ÷ ggT (16:9 → 16,
  Hochformat 9, 4:5 4; krumme Formate bleiben), der Versatz läuft über `zoomShift`; `pixelmass_aufgerundet()` gibt
  Chromium den kleinsten float32-Wert ≥ exakt. Nach dem Laden loggt die Szene „Karten-Zeichenfläche B×H (Soll …)“,
  Abweichung als Warnung. Wächter: `tests/test_export_glatte_groesse.py`.
- **Zoom folgt der Kartengröße:** jede Größenänderung (auch ohne ResizeObserver der Fläche, z. B. Detail-Spalte zu)
  stößt den entprellten Refit an (`window.__rzAnimRefitBald`, beim Abbau entfernt).
- **Nach `setStyle`** (Look/Kartenstil): Schilder und Foto-Pins neu anhängen (`style.load` in `applyStyle`).
- **Sprung im Intro/Halten:** `_sgNachZeit(t)` → `applyMarkerAnchor(_sgAnkerAusZeit(t))` wie im Probelauf/Render.
- Test `test_wysiwyg_vorschau` (ohne Rendern).

## Info-Karte und Medien der Tour (06.10.2026)

- **Info-Karte** = Einblendungs-Vorlage `info` in `ui/js/container.js` (`VORLAGEN.info`, Stil `eigen`, Plex, Schiefer
  `#151b22`, Akzent `#48d6c4`): Textzeile + drei Wert-Zeilen, `anordnung: neben`. Die Karte bekommt die Klasse
  `ct-vl-info`; `module.css` stellt die erste Textzeile auf `flex-basis: 100%` (Titel über den Werten).
- **Medien der Tour:** Brücke `tour_medien(path)` → `{medien: [{path, bei, lat, lon, art, utc, tz}], n_ordner}`
  (`cfotos.fotos_einer_tour` + `highlights.fotos_zuordnen`, ohne Dateizugriff/Vorschaubilder). Modul: `_tm`-Zustand,
  einmal je Track geladen (`_tmLaden` aus `_medienSpurJetzt`), Leisten-Position =
  `_ovLeisteAusZeit(_sgZeitAusAnker(bei))`. Zeitleiste: `setMedien(liste)` zeichnet Zeile `#tl-medien`
  (`data-kind="medien"`, auch bei abgeschalteten Keyframes sichtbar — Ausnahme in der `kf-off`-Regel); die Striche
  werden an Ort und Stelle umgezeichnet (sonst flackert das Darüberfahren). Rückrufe `onMedienBild` (→ `fotos_thumbs`)
  und `onMedienKlick` (→ `window.__rzSchildAusFotos`, derselbe Weg wie „📷 Fotos hinzufügen“). Leiste rechts:
  `_tmPanelOeffnen()` (Knopf `#anim-medien-der-tour`) hängt `.tm-panel` per `rzDetailSpalte.aufnehmen` ein.
- ⚠️ Viele Schild-Funktionen (`_animSignsList`, `_animSignsAddPhotosFromBridge` …) liegen in einem inneren Bereich —
  von Modul-Ebene aus über `_sgS()` bzw. `window.__rzSchildAusFotos` gehen.

## Ghost-Spur gestrichelt (06.10.2026)

Neuer Projektschlüssel `ghost_track_dashed` (Feld `#anim-ghost-dashed`, verborgen; bedient im Aussehen-Panel der
Haupt-Tour „Gestrichelt“). Neue Projekte: `core/sessions.py` setzt ihn auf `True`; fehlt er (Altprojekte), ist er aus.
Muster: `currentGhostDash()` = Strichmuster der Linie, sonst `[3, 2]`, wenn gestrichelt. Mapbox backt `line-dasharray`
nur beim Anlegen — `applyGhost()` vergleicht `map.__rzGhostDash` und legt die Ebene bei Änderung neu an
(`rebuildPreviewLayers`). Alter Render-Weg: `AnimConfig.ghost_track_dashed` → `track-ghost` mit `[3,2]`. ⚠️ Kein
`onLoad` an dieser Bindung: beim Aufbau existiert `map` noch nicht (TDZ). Test `test_ghost_gestrichelt`.

## Kamera-Karte im Animator (06.10.2026)

Oben `#anim-kamera-kurz`: Pillen `#anim-kamera-art` (fest/folgen/fahrt → `rzEinfach.kameraSetzen`; bei vorhandenen
Keyframes schaltet „fahrt“ nur `anim-kf-enabled` an; Klicks auf fest/folgen gehen mit `{ einSchritt: true }` über
`applyState` = **ein** ⌘Z-Schritt, interne Aufrufer setzen weiter die beiden Felder), `#anim-zoom` als „Höhe über Gelände“ (Anzeige
`#anim-kamera-hoehe-v` = `transform.cameraToCenterDistance × m/px × cos(pitch)` aus der Live-Vorschau), `#anim-pitch`
als „Blickwinkel“. Alles andere in `details#anim-kamera-mehr`; `renderKeyframeEditor` öffnet es bei Auswahl.
`_kameraKurzSync()` (aus `applyKeyframesEnabled`) stellt Pillen und Sichtbarkeit nach dem echten Zustand.
Standbild (Tour-Map): Pillen aus, „Mehr“ immer offen (`.anim-mehr--immer`). IDs unverändert. Test `test_kamera_karte.py`.

## Fotos einlesen — schneller (06.10.2026, Marcs Log, Liste Punkt 7)

- **Schnellbild** (`core/photos.schnellbild_aus_kopf`): JPEG-EXIF-Vorschaubild aus den ersten 64 KB (`_exif_app1` sucht
  APP1 „Exif"), Ausrichtung aus 0th/Orientation, schwarze Balken abgeschnitten, < `SCHNELL_MIN_PX` → None. Schritt 3
  (`fotos.durchgang3(schnell=True)`, seit 13.10.2026 immer — auch mit Inhaltssuche) öffnet die Datei einmal (`kopf_und_ende`) und bildet
  daraus Kennung (`kennung_aus`, identisch zu `inhalt_id`) und Bild → `thumb = 2`. `fotos_schaerfen(paths)` baut
  sichtbare Schnellbilder voll (`thumb_neu`) → `thumb = 1`; `fotos.js schaerfen()` nach `thumbsNachholen`.
- **RAW**: `exif.LESE_ROLLE` (thread-local) wählt den exiftool-Leser; der Pool in `durchgang3` setzt je Faden
  `read`/`read2` (`_leser_setzen`). RAW+JPG: `_jpg_geschwister` → RAW übernimmt das gecachte Bild; Reihenfolge je Ordner
  JPEGs zuerst.
- **Inhaltssuche im selben Lesevorgang** (`durchgang3(vorrat=True)`; seit 13.10.2026 vom App-Lauf NICHT mehr benutzt — Marcs Log: 0 Schnellbilder, ~30 MB/Bild, 0,7–4 s/Bild; das Raster wartete Tage. Die Suche liest jetzt nach dem Einlesen in ihrem eigenen Lauf, `inhalt_aufholen` aus dem `finally` des Scan-Fadens. Funktionen bleiben für `test_inhalt_vorrat.py`): `photos.thumb_und_quelle` dekodiert
  einmal (draft 600) → Rasterbild in den Cache, 600er in den Vorrat (`<cache>/inhalt_vorrat/<sha1>.jpg|.txt`, Deckel
  `VORRAT_MAX`). Der Indexer startet mit dem Einlesen; in seiner Pause „einlesen" ruft er `inhalt.vorrat_indizieren`
  (nur Vorrat, kein Laufwerk) und leert ihn. `_bild_holen` nimmt zuerst den Vorrat; `indizieren` überspringt, was seit
  Laufbeginn schon (600 px) erfasst ist. Aus/Löschen leert den Vorrat (`vorrat_leeren`).
- **Nachschau**: `fotos_aufholen` schiebt die fällige Nachschau auf, solange Ungelesenes/Vorschaubilder offen sind
  (höchstens `NACHSCHAU_OFFEN_MAX_H` = 24 h).
- Tests: `test_fotos_schnellbild.py`, `test_inhalt_vorrat.py`, `test_fotos_nachschau_aufschieben.py`.
- **Schonend (`core/schonend.py`, 13.10.2026):** `hintergrund()` setzt den aufrufenden Faden auf die Hintergrund-Stufe
  (macOS `pthread_set_qos_class_self_np(QOS_CLASS_BACKGROUND)` → E-Kerne, Platten-Drossel; Windows
  `THREAD_MODE_BACKGROUND_BEGIN`; Linux nice 19 je Faden). Python-Fäden erben das NICHT: Scan-Faden und Inhalts-Faden
  rufen es am Anfang, die Pools in `durchgang2`/`durchgang3` per `initializer`. Das Bildmodell (`inhalt.Modell`, vision)
  läuft mit `intra_op_num_threads=1` (rechnet im gedrosselten Faden) und `allow_spinning=0`. Nicht gedrosselt: Raster-
  Bilder für die sichtbare Seite (`fotos_thumbs`), Textmodell der Suche, exiftool-Prozesse. Test: `test_einlesen_schonend.py`.

## Kacheln im Leerlauf vorwärmen (06.10.2026, Liste Punkt 11)

`modules/animator/ui/module.js`: `_kameraSkizze(anker)` rechnet die Kamera wie `scrubPreview` (interpolateCameraJs,
Zoom-Basis, Mitte aus Keyframe/Gesamtsicht/Folgepunkt, Handkamera) ohne die Karte zu bewegen. `_vwWache` prüft alle 2 s;
nach `VORWAERM_RUHE_MS` ohne Eingabe (pointerdown/keydown/wheel, global erfasst) und ohne Probelauf baut `_vwLauf` eine
unsichtbare zweite Karte (`.rz-vorwaermen`, außerhalb des Bildschirms, gleicher Stil/Größe/Pixeldichte, Gelände) und
springt `VORWAERM_MAX`-gedeckelt die Stellen ab (je `idle` oder 2,5 s). Eingabe → anhalten, später weiter; je
Projektstand (`_vwSchluessel`) einmal. Abbau beim Verlassen des Moduls. Prüfstand `window.__rzVorwaermen`.

## Langsame Brückenaufrufe im Log (06.10.2026)

Am Ende von `app.py` werden alle öffentlichen `Api`-Methoden mit `_bruecke_mit_zeit` umhüllt: über `BRUECKE_LANGSAM_S`
→ `[brücke] name … ms`. Ausgenommen (`_BRUECKE_NICHT`): Dialoge und bewusst lange Vorgänge. Die Hülle behält
`__wrapped__` (Kennung der Doppelstart-Sperre) und die Signatur.

## Selbsttest im Paket (04.10.2026, v0.9.779)

`app.py --selbsttest=<datei.json>` (vor `main()`, ohne Fenster): lädt `core.szene` (damit tonspur/clips/animator), mischt
1 s „Unterwegs" + Klick über `tonspur.mischen` mit dem gebündelten ffmpeg, schreibt JSON (`ok`, `numpy`, `ffmpeg`, `ton`,
`wav_bytes`, bei Fehler `fehler`/`trace`), Exit 0/1. Datei statt stdout, weil die Windows-.exe keine Konsole hat.
`.github/workflows/release.yml` ruft ihn nach PyInstaller auf macOS und Windows auf und bricht sonst ab. Anlass: 0.9.778
schloss in der `.spec` numpy aus, das `core/tonspur.py` braucht → jeder Render scheiterte, nur im Paket sichtbar. Wächter
ohne Build: `tests/test_bundle_ausschluesse.py` (`_excludes` der .spec gegen alle Importe in app.py/core/modules;
Fremdimporte müssen in requirements.txt stehen). `tonspur` importiert numpy mit `try` → fehlt es, bleibt das Video stumm.

## 3D-Häuser (02.10.2026, v0.9.779)

`_gebaeudeAnwenden()` (Animator/Tour-Map, Schalter `#anim-mc-gebaeude` → `animator.gebaeude_3d`): fill-extrusion `rz-gebaeude-3d`
auf der OpenMapTiles-Ebene `building` — Quelle: die vorhandene OpenFreeMap-/OpenMapTiles-Quelle des Stils, sonst eigene
`rz-gebaeude-src` (`https://tiles.openfreemap.org/planet`). Höhe `render_height` (Standard 6 m), Basis `render_min_height`,
ab z13 (z13→14 hochgefahren), `hide_3d` gefiltert, vor `preview-ghost`/`preview-line` (also unter dem Track). Stil-eigene
fill-extrusion-Ebenen (Liberty) folgen dem Schalter, dann keine eigene. Aufgerufen aus `rebuildPreviewLayers` (nach jedem
Stilwechsel) und beim Umschalten. Dachfarbe: `_gebaeudeFaerben` (bei `sourcedata`/`moveend`) → je Feature-ID Mittelpunkt → `_gebDachfarbe` liest die oberste Luftbild-Kachel (z17, `fetch` über den Kachel-Weg, `createImageBitmap` → `getImageData`, Mittel einer kleinen Fläche, durchsichtig → nächste Ebene) → `setFeatureState({farbe})`; Paint `coalesce(feature-state farbe, Stilfarbe)`; Render wartet über `window.__rzGebaeudeWarte` (in `_WARTE_BILD_JS`). Prüfstand `window.__rzGebaeude` (Anzahl über `querySourceFeatures` — 3D-Klötze liefert
`queryRenderedFeatures` nicht). Test `tests/test_gebaeude_3d.py`.

### Flimmern (03./04.10.2026, v0.9.779–0.9.780)

Drei Ursachen, drei Maßnahmen — gefunden mit `tests/pruefstand_haeuser.py` (Berlin-Schnellvideo, nur ein Teilstück
über `RZ_TEILSTUECK="ab,bis,schritte_je_s"` in `core/szene.py`, Varianten als JS-Schnipsel über `RZ_SEITE_JS` bzw.
`PR_JS_<NAME>`, `PR_CRF`). ⚠️ Fein gerenderte Teilstücke taugen NICHT zum Zählen von Einzelbild-Ausreißern (A-B-A wird
bei 240 Schritten/s zu A-A-B-B-A-A) — immer im 30-fps-Takt messen und Einzelbilder ansehen. Sichtbar machen: Farbe je
OSM-ID (`hsl(id·47 mod 360)`), dann zeigen kämpfende Wände zweifarbige Streifen.
1. **Gebäudeteile gleichfarbig** (`_gebaeudeFaerben`): je Feature `{m, ring, bb, a}` in `_gebFlaechen` + Raster
   `_gebRaster` (0,001°), `_gebWirtVon(id)` = größtes Gebäude (auch `hide_3d`-Umriss) um den Mittelpunkt; Farbe des
   Wirts (`_gebWirtFarbe`). Neue Features prüfen ihre Nachbarn (später geladener Umriss färbt Teile um). Neue Ebene
   (Stilwechsel) leert alle Caches. Test A2 (Potsdamer Platz, unabhängig nachgerechnet).
2. **Rang gegen Z-Fighting zwischen verschiedenen Gebäuden** (v0.9.780): `_gebFarbeAusdruck(farbe)` →
   `["let","rz_c",["to-rgba",…],["rgba",r,g,b,1−(1+id%63)/255]]`, der Rang reist im Alphakanal (8 Bit, vormultipliziert).
   Vendor-Patch `rz-patch extrusionrang` (fill-extrusion-Vertex-Shader): `rz_rang=1−color.a`, Farbe ent-multipliziert und
   deckend, `gl_Position.z −= rz_rang·2.55e-4·w` (Schritt 1e-6 NDC ≈ 8 Tiefen-ULP, max. 6,3e-5 ≈ 1,6 m Vorrang bei 1 km).
   Auch für stil-eigene fill-extrusion-Ebenen (Liberty), außer Zoom-Ausdrücken/alten Stil-Funktionen. Wächter:
   `test_vendor_patches.py`, `test_gebaeude_3d.py`. Gemessen (ohne Luftbild, 52 s): 59 → 20 Flacker-Blöcke.
3. **Kantenglättung (MSAA) nur im Render** (`_vorschauMsaa`: `__rzRenderMode`/`__rzStepMode`, sonst localStorage
   `rz-vorschau-msaa`) — nur beim Anlegen der Karte setzbar (`common.canvasContextAttributes.antialias` / Mapbox
   `antialias`). In der Retina-Vorschau kostete sie ~20 % (60 → 48 fps); dort glättet die Pixeldichte. `_render_ss`
   (SSAA) greift erst ab 4K.

4. **(09.10.2026) Färben robust gegen Ladereihenfolge und langsame Luftbilder:** ein Gebäude über mehreren Kacheln
   kommt in Stücken mit derselben Kennung — es gilt immer das GRÖSSTE Stück (kommt ein größeres nach, wird neu
   zugeordnet); wechselt der oberste Wirt eines Teils, wird seine alte Farbe sofort entfernt (`removeFeatureState`), bis
   die neue da ist — vorher trugen deckungsgleiche Wände zeitweise zwei Farben. Testhaken
   `window.__rzGebaeudeDachTest(lon, lat)` liefert die Dachfarbe berechnet statt aus dem Luftbild (test_gebaeude_3d A2
   prüft so die Wirt-Logik am fertigen Ergebnis), `__rzGebaeude.info(id)` zeigt Fläche/Wirt/Wurzel/Farbe.

Prüfstand-Haken: `window.__rzGebaeude.zeit()` (Hauptfaden-Zeit des Färbens, gemessen ~15 ms je 6 s Probelauf),
`quellen()`, `kacheln()`, `dach(lon, lat)`. Kanten-Analyse deckungsgleicher Wände: `tests/pruefstand_haeuser_kanten.py`
(zählt noch doppelt — Paare über mehrere Rasterzellen; nur als Größenordnung).

## Laufwerke der Fotoordner (04.10.2026, v0.9.781)

`core/laufwerke.py`: `mount_tabelle()` (macOS `/sbin/mount`, Linux `/proc/mounts`; Test-Haken `text`), `info(pfad,
tabelle, gemerkt, volumes, pruefen)` → `{name, art: netz|extern|intern, server, url, freigabe, wurzel, verbunden,
lesbar, da, alternativ}`. `da` = verbunden UND lesbar (`_lesbar`: `os.scandir` im Daemon-Faden, 2 s Frist — None =
hängt). macOS: verbunden nur, wenn `/Volumes/<Name>` in der Mount-Tabelle steht (ein leerer Rest-Ordner zählt nicht).
`alternativ`: `/Volumes/<Name>-1`/`<Name> 1` mit gleicher Adresse und gleichem Unterordner. `_server_und_url` baut
smb/afp/nfs-Adressen OHNE Passwort (`user:pass@` → `user@`, GUEST weg). `verbinden(url)` öffnet nur smb/afp/nfs/http
bzw. UNC (`open` / `os.startfile` / `xdg-open`). Windows: `_windows_info` (GetDriveTypeW, WNetGetConnectionW).
`core/fotos.ordner_liste(conn, pruefen=True)` liefert je Ordner `laufwerk` und `da` daraus; Tabelle `foto_laufwerk`
(wurzel → art/server/url/freigabe/gesehen_am) merkt sich das Laufwerk, solange es verbunden ist (`_laufwerk_merken`),
Zuordnung über die längste enthaltende Wurzel. `app.fotos_laufwerk_verbinden(ordner)` → `laufwerk_url` → `verbinden`.
Oberfläche `ui/js/fotos.js`: `ordnerZeile`, `lwZustand`, `lwArt`, `ordnerTitel`, `laufwerkVerbinden` (danach 30 s lang
alle 2 s `fotos_ordner`); Klassen `.foto-lw-da|weg|haengt|anders`. Test `tests/test_fotos_laufwerke.py`.

## Flug in der Luft (05.10.2026, v0.9.782)

- **Zeichnen:** `ui/js/rz-line3d.js` kann je Spur `agl: [m…]` (Höhe über Grund × Überhöhung statt festem Versatz) und
  `lot: true` (je Punkt ein Segment Fuß → Spitze; intern Folge [Fuß, Spitze, …], nur gerade Segmente gezeichnet).
  Animator: Ebene `flug-3d` mit drei Spuren [Schatten (agl 0, schwarz 32 %), Lote (~120), Linie], Ebene
  `flug-3d-punkt` (Lot + weißer/farbiger Punkt, ohne Tiefentest). Punkt = Strecke von ≥ 3 m / ~1 px — kürzer löst
  float32-Merkator nicht auf (Richtung 0 → unsichtbar).
- **Nachführen:** `_flugQuellenHaken()` wickelt `setData` der Quellen `preview-track` und `anim-dot` ein — Bereich
  (`setRanges`) aus Punktzahl + `lineStartCoordIdx()`, Punkt per Nachbarsuche ab dem letzten Index. Kein Eingriff in die
  acht Stellen, die die Linie nachführen. Bodenebenen (`FLUG_BODEN_EBENEN`, auch `anim-dot-*`) per `setFilter` aus;
  `dotEbenenAufbauen` filtert erneut.
- **Höhe über Grund:** `_flugHoehen()` — `rel_alt` (DJI) + DEM(Start) − DEM(i), sonst `ele` − DEM(i); DEM über
  `dem_hoehen` (Stufe 13, gecacht), Schlüssel = Punktzahl + Enden + Reihenlänge.
- **Kamera:** `_flugKameraPlus(frac)` = agl × Überhöhung. Scrubben: `jumpTo` mit `elevation` (easeTo übernimmt sie
  nicht, `setCenterElevation` danach bricht die Fahrt ab). Probelauf/Render: `_previewEleAt` + Plus bei `_didFollow`;
  ruhige Kamera: Stützstellen `eM += plus` bei `_fFollow && !ip.center`. `map.__rzFlugMitte` hält
  `rzSeatMapLibreCenter` (util.js) davon ab, die Mitte zurück auf den Boden zu setzen.
- **Render:** `__rzAnimBereit().flug` (core/szene.py wartet darauf). Der klassische Rückfall-Render
  (core/animator.py) kennt den Flug nicht.
- **Grenzen:** nur MapLibre + Gelände + eine Tour (`_flugMoeglich()` → Grund `mapbox|gelaende|reise|keine_tour`).
- Test `tests/test_flug_in_der_luft.py` (IGC aus echtem Gelände + gewollter Höhe, Scrub, Bild mit/ohne, Video mit/ohne).
- **Ruhige Kamera im Flug (14.10.2026, echter Gleitschirm-Track „springt“):** `_flugKameraRuhig()` (= Schalter Flug in der
  Luft) → `_kameraBahn` mindestens `FLUG_BAHN_GLATT_M` (600 m), `_kursKeyframes` ohne gewählten Modus → `modus: "fest"`
  (Thermikkreise wickelten die Richtung auf, 86° → 1477°), Fenster/Glättung mindestens 5 km / 5 s, Folge-Trägheit
  mindestens `FLUG_TRAEGHEIT` (0,6; Ruck der Mitte 21 → 5 m je Bild). Wache: `test_flug_in_der_luft`.
- **Geist im Flug (14.10.2026, echter Gleitschirm-Track):** ist die Geisterlinie an, kommt sie als eigene Spur (ganzer Track,
  `currentGhostColor/Opacity`, agl wie die Linie) zwischen Lot und Linie in die Flug-Ebene (`_flug.mitGeist`); `preview-ghost`
  wird am Boden mit ausgefiltert. `_flugBereich` setzt dann vier Bereiche — die Linie ist immer der letzte. `applyGhost`
  baut die Flugspur neu, wenn der Geist an/aus geht.
- **Punktgröße nach Zoomsprung (14.10.2026):** `_flugPunkt` misst beim `setData` — also vor `jumpTo`. Ein `move`-Haken
  (`map.__rzFlugZoomHaken`) misst neu, wenn sich der Zoom um > 0,15 geändert hat (`_flug.punktZoom`, `_flug.letztPos`).


### Schilder an der Fluglinie (30.12.2026, `ui/js/rz-schild3d.js`)

- Symbole sitzen in MapLibre immer auf dem Gelände. Schilder mit dem Feld `am_flug: true` zeichnet deshalb die eigene Ebene
  `anim-signs-luft` (Foto-Pins am Fotostopp: `fs-pins-luft`) mit denselben Bildern, Größen und Blenden in Flughöhe:
  Gelände + `_flugAglBei(luftF)` × Überhöhung, wie Linie und Laufpunkt. Sicht hinter Bergen: `rzSignSicht` mit dieser Höhe.
- `am_flug` setzt, wer das Schild anlegt: Highlights (`_hlSchilderAbgleichen`, nur bei `_luftFlug()`), Fotos und Clips mit
  Aufnahmezeit im Flug (`core/highlights.waehrend_der_tour`, Zeit-Anker 0 < f < 1). Ohne Feld = Boden. Von Hand verschoben → Feld weg.
  Nicht am Schlüssel `auto` erkennen. Röhre ist kein Flug.
- `map.__rzSignInLuft(i)` (gesetzt beim Anlegen der Ebene) nimmt diese Schilder in `rzSignApplyFrame` aus Filter und Deckkraft;
  `window.__rzSignsLuft.neu()` nach jedem Umschalten von „Flug in der Luft“. Klicks: `treffer()`, weil
  `queryRenderedFeatures` eigene Ebenen nicht kennt. Editor-Schild (HTML) bekommt den Versatz in `_animSignDomRand`.
- „Höchster Punkt“: Flughöhe; Gipfelname nur bis `HL_GIPFEL_NAH_M`. Test `test_flug_schilder`.
- IGC: `schnellvideo.js` schreibt `flug_3d` schon beim Anlegen ins Projekt (`_flugAuto` kommt erst Sekunden nach dem Öffnen, zu
  spät für einen sofortigen Render); `core/cli.py` reicht die `.igc` im Original weiter, als GPX wäre der Flug nicht erkennbar.
- Grenzen: nicht mit Mapbox; der Export der Highlights für fremde 3D-Programme (`core/szene.py`) rechnet weiter mit Bodenhöhe.

## Hochflug (14.10.2026, v0.9.792)

- **Daten:** je Etappen-Station `wps[i].hoch = {m, p}` (gilt für den Abschnitt ab dieser Station): `m` = höchster Punkt in
  Metern über Grund (0/fehlt = aus, höchstens 2000 km), `p` = [[u, h], …] mit u = Anteil der Strecke, h = Anteil der Höhe.
  `_etLinieTeile` gibt es als `teile[k].hoch` an die Brücke `etappe_speichern` weiter.
- **Kurve:** monoton kubisch (Fritsch–Carlson) — kein Über-/Unterschwingen. Zweimal vorhanden und gleich zu halten:
  `core/hochflug.py` `profil()` und `ui/js/hoehenprofil.js` `rzHochflug.profil()` (`test_hochflug` A vergleicht 12 Sätze ×
  201 Stellen über Node). `hoehen(co, teile, abstand)` = Plus je Trackpunkt nach Anteil der Strecke im Abschnitt.
- **Backend:** `Api._etappe_hoehen` tastet in Hochflug-Abschnitten das Gelände ab (`flach_probe`), legt das Plus drauf
  und markiert sie trotzdem `rz_flach` (kein Bergauf). Ohne Gelände: nur das Plus.
- **Editor:** `rzHochflug.editor(box, wert, aendern, T)` — Regler 0…100 logarithmisch 10 m … 1000 km (`reglerZuM`/
  `mZuRegler`, ≥ 1 für jede Höhe > 0), SVG-Profil mit Ziehpunkten (Pointer-Capture; der Doppelklick sucht den Punkt über
  den Abstand, weil das Ereignis nach dem Capture vom SVG kommt), Vorlagen. Im Etappen-Editor Knopf `.et-hoch` je Abschnitt,
  aufgeklappt `.et-hoch-ed` (`E.hochOffen`). CSS `.hp-*` in `modules/animator/ui/module.css`.
- **Anwenden:** `_etUebernehmen` schaltet bei Hochflug `anim-terrain` + `anim-mc-flug3d` ein und — ohne eigene Keyframes und
  ohne „folgt“ — `rzEinfach.kameraSetzen("folgen")`. Die Linie läuft über „Flug in der Luft“ (agl = ele − DEM).
- **Kamera:** `_flugZoomMinus(frac, zoom, lat)` (nur bei `_hochflugAktiv()`) = log2(1 + 2,4·h / D), D = 1,5 × Bildhöhe ×
  m/px — zieht so weit zurück, dass Punkt in der Höhe und Boden ins Bild passen. Abgezogen in der Scrub-Vorschau
  (easeArgs), im Kamerafahrt-Plan (`zm`) und im Probelauf/Render-Schritt (`jumpArgs.zoom`).
- **Globus:** MapLibre 5.4 ignorierte in der Kugelansicht (`vertical-perspective`, unter Zoom 7) die Höhe der Bildmitte.
  Patch `rz-patch globushoehe` im `_calcMatrices` der Kugel: Translation `-e·(1+h/R)` statt `-e`, Kameraposition
  `1+h/R` statt `1`, Sichtweite + `e·h/R` (R = `t.bu` = 6 371 008,8 m wie im Shader `interpolateProjection`).
  Wache: `test_vendor_patches`; Beleg: `test_hochflug` F (Punkt 400 km über der Mitte landet in der Bildmitte).
- Test `tests/test_hochflug.py` (ohne Netz, ~20 s).
- **Ruckeln (14.10.):** `_flugAglBei(frac)` interpoliert die Höhe über Grund zwischen den Trackpunkten (vorher nächster Punkt
  → Treppen bis 320 km). `_previewEleAt` und `_gpxEleAt` ziehen bei „Flug in der Luft“ die Höhe über Grund von der GPX-Höhe
  ab (die IST die Flughöhe; sonst zählte sie doppelt, sobald das Gelände 0 liefert). Hochflug-Abschnitte werden in
  `_etLinieTeile` auf `HOCH_PUNKTE` (241) verdichtet (`_etVerdichten`). `_hochflugRampe` lässt das Zurückziehen an Start und
  Landung weich anlaufen. Der Laufpunkt nimmt seine Höhe ebenfalls zwischen den Nachbarpunkten.
- **Herumkreisen:** `_hochflugBlick(frac, bearing, pitch)` → {bearing, pitch}. Abschnitte = zusammenhängende Stücke mit
  agl > 1 m (`_hochflugAbschnitte`, Kurs Start→Ende, `kreisen` aus `wps[k].hoch.kreisen`). Blick: von „hinter dem Flug“
  gleichmäßig 180° zur näheren Seite (an der Spitze quer, bei der Landung zurück), die ersten 25 % weich aus dem
  eingestellten Blick; Neigung bis `HOCH_NEIGUNG` (70°) in der Mitte. Drehung bleibt nach dem Abschnitt stehen (mehrere
  Abschnitte addieren). `_flugZoomMinus(…, pitch)`: flacher als 45° → Faktor 2,4·cos45/cos(p). Angewandt an denselben drei
  Stellen wie der Zoom (Scrubben, Plan der ruhigen Kamera, Probelauf/Render-Schritt). Test `tests/test_hochflug_kamera.py`
  (Netz: Ruck je Bild, Drehung, Seitenansicht, Neigung, Kreisen aus).

## Orte nacheinander (14.10.2026, v0.9.792)

- **Daten:** Etappe `nur_orte: true`, `ort_s` (Sekunden je Ort, 1–20), `ort_kamera` (`alles`|`fliegen`). Editor-Zustand
  `E.nurOrte/ortS/ortKamera`, Haken `.et-nur-orte-cb`, Optionen `.et-orte-opt`.
- **Geometrie:** jeder Abschnitt gerade von Ort zu Ort (kein Routing), auf `ORT_PUNKTE` (61) verdichtet; Backend bekommt
  `art: flugzeug` (flach). **Takt:** `_nurOrteEinrichten` stellt das Tempo auf „nach Punkten“ (`anim-pace` = raw), leert die
  gespeicherte Raffung, setzt die Dauer = n·ort_s + (n−1)·`_ortFahrtS` (1,2 s / 2,5 s) und die Kamera (fest/folgen).
  `_orteHalte()` geht wie die Fotostopps in `eintraege` der Tempo-Kurve: je Ort ein Halt `kamera: "nichts"`.
- **Ausblenden:** `_nurOrteFiltern()` filtert `ORTE_EBENEN` (Bodenlinie, Laufpunkt, Geist) — nach `dotEbenenAufbauen` und
  `drawPreview`; `_flugBodenFiltern` hält sie dann auch aus, `_flugMoeglich` liefert „orte“ (keine Linie in der Luft).
- **Schilder:** Stationsschilder bekommen `before: 0, vorschau_s: 0` und `after` bis zum Ende inkl. Nachlauf;
  `_hlZeitlichTrennen` lässt sie aus.
- Test `tests/test_orte_nacheinander.py` (Netz).
- **Schilder bleiben am Ort:** Stationsschilder tragen `rand_fest: true` → Feature-Eigenschaft `randFest`, die
  `rzSignRandVersatz` (ui/js/sign_draw.js) überspringt (kein Hereinschieben am Bildrand). Wache: `test_schild_bildrand`.

## Projekt schließen und Etappe ohne Projekt (14.10.2026, v0.9.792)

- `_etappeNeu` ohne Track und ohne Session → `rzKartenanimationOhneGps()` (leeres Projekt, dann Editor). Vorher legte
  die Etappe ohne Projekt `haupt_etappe` in die GLOBALEN Modul-Einstellungen; jede Lage ohne Projekt (nach ✕, neues
  Projekt) lud sie von dort wieder.
- Restore: `haupt_etappe` nur aus einem Projekt (`proj`), persistiert nur mit aktivem Projekt; verwaiste Linie (kein
  `currentGpx`, aber Koordinaten) wird beim Projektwechsel mit `_hauptEtappeEntladen` geräumt.
- `_spurRoh` (Rohspur für Punkte-Regler) wird beim Entladen/Leeren/GPX-Schließen mit gelöscht, `_spurNeu` tut ohne
  `currentGpx` nichts — sonst setzte das Neuladen der Einstellungen die alte Linie wieder ein.
- Test `tests/test_projekt_schliessen_etappe.py` (Netz): Marcs Ablauf in fünf Schritten.

## Etappen-Editor: Ortssuche, Live-Höhe, Übernehmen (14.10.2026, v0.9.792)

- **Ortssuche parallel:** `Api.route_geocode` → `_geocode_parallel` (Daemon-Fäden): Photon und `croute.geocode_nominatim`
  gleichzeitig; Photon hat `_GEO_VORSPRUNG_S` (1,5 s) Vorsprung, dann gilt die erste Antwort mit Treffern, Aufgabe nach
  `_GEO_GESAMT_S` (12 s); Mapbox bleibt Rückfall. Nominatim: eine Anfrage je Eingabe, User-Agent mit App-Kennung, `viewbox`
  ±5° um den Nachbarpunkt (nicht bindend), genau benannte Orte vorn.
- **Abbrechen:** `_etSuchen` zeigt Spinner + `.et-such-stop`; `E.suchGen` verwirft späte Antworten, `E.suchAbgebrochen`
  stoppt `_etUebernehmen`. Der Klick wird auf `window` in der Einfangphase abgefangen — ein globaler Wächter hält Klicks
  vor dem Dokument an, solange eine Brücke wartet, und das Panel wird zwischendurch neu gezeichnet.
- **Live-Höhe:** `_etHoehe3d()` (Ebene `et-edit-3d`, rz-line3d) aus `_etKarteZeichnen` und dem `live`-Rückruf von
  `rzHochflug.editor(box, wert, aendern, T, live)` (je Animationsbild beim Ziehen/Regeln). Entfernt in `_etAufraeumen`.
- **Übernehmen:** Hinweis `.et-los-hinweis` ab zwei Orten; `runTimelinePreview` mit offenem Editor (≥ 2 Orte) ruft
  `__rzEtappe.berechnen()` und startet danach selbst. Knopf „Route bearbeiten“ (`.anim-etappe-edit-text`, rzIcon route).
- **Stift bei Etappen:** `_stilToggleBauen` (Hauptzeile) und `[data-act=stil]` (weitere Zeilen) öffnen bei `etappe` den
  Etappen-Editor (`_etappeBearbeiten`), sonst den Track-Editor. Im Etappen-Editor (nur beim Bearbeiten) `.et-aussehen` →
  `_trackEdOeffnen` (Hauptzeile: "haupt"). Der eigene 🗺-/„Route bearbeiten“-Knopf in den Zeilen ist entfallen; im
  Track-Editor bleibt `.tred-route`.
- Test `tests/test_etappe_bedienung.py` (Netz; Ortssuche ohne Netz nachgestellt).

## Daten-Animator: Wegpunkt-Fahnen bei vielen Punkten (11.11.2026)

`_haFahnenLegen` (Vorschau, `modules/heightanim/ui/module.js`) und `_wpFahnenLegen` (Render-Vorlage in
`core/heightanim.py`) sind wortgleich: Jede Fahne sucht höchstens `FAHNE_ZEILEN` (3) Zeilen über, dann unter ihrer
Wunschhöhe einen freien Platz; findet sie keinen, liefert die Funktion `null` und die Fahne entfällt (Punkt und Stiel
bleiben). Gelegt wird in Quellen-Reihenfolge (`idx` aus `buildWaypoints`: eigene Punkte, Fotos, GPX, Auto-Marker),
gezeichnet weiter nach Distanz. Test: `test_fahnen_dichte` (vergleicht auch beide Funktionen).

## Archiv: Tour ohne Höhen — Strich und „Höhen aus dem Gelände ergänzen“ (11.11.2026)

- Anzeige: `ohneHoehe(it)` / `hm(it, wert, vor)` in `modules/library/ui/module.js` — „—“ statt „0 m“, wenn die Abfrage
  `ele_max` mitliefert und es `null` ist (Zeile, Karte, Liste, Kartenpopup, Detailspalte, Kennzahlen einer Version);
  Tour-Seite (`ui/js/tourseite.js` `_linksZeichnen`) zeigt Aufstieg/Höchster Punkt „—“.
- Knopf `#ld-hoehen` (Detailspalte, mit Hinweis `.ld-hoehe-fehlt`) und `#ts-hoehen` (Tour-Seite) → `window.rzHoehenErgaenzen(pfad,
  knopf)` (tourseite.js: Spinner im Knopf, `rzWarten`, Meldung) → Brücke `library_hoehen_ergaenzen(path)`:
  `gpxinspect_load` → `demsample.hoehen` (Stufe `_dem_zoom_fuer`, synchron zu `_demZoomFuerTrack` im Inspektor) →
  Punkte ohne Höhe füllen (alle, wenn die Datei nur None/0 trägt) → `library_track_ersetzen` (neue Version, Original
  bleibt). Antwort + `neu_pfad`, `n_hoehen`. Danach wählt das Archiv die neue Version (`geo_hash`), die Tour-Seite öffnet
  sie (`__rzLibNeuLaden`). Test: `test_hoehen_ergaenzen` (Geländehöhen im Test ersetzt).
- „Überall 0 m“ = keine Höhe: `gpx._hoehen_null_als_fehlend(pts)` in `parse_gpx` (vor `eles_raw`) setzt alle Höhen auf
  `None`, wenn jeder Punkt mit Höhe genau 0 trägt; ein einziger anderer Wert → unverändert. Damit wird `ele_max` `null`
  und Strich/Knopf greifen überall (auch Animator/Inspektor sehen „keine Höhe“). Bestehende Archive: Schema 3 → 4,
  `library._migrate_hoehe_null` setzt bei `ele_max = 0 AND ele_min = 0` sofort `ele_max/ele_min = NULL` (die App liest beim Start nicht selbst ein — nur vormerken ließ „+0 m“ stehen) und zusätzlich `mtime = 0` fürs nächste Einlesen.

## Daten-Animator: Info-Leiste mit den Tourwerten (11.11.2026)

Die Info-Leiste rechnete auf der ausgedünnten Kurve (Vorschau 800, Render/Export 1000 Punkte) — andere Zahlen als
Animator/Archiv und sogar Vorschau ≠ Video. Jetzt:
- `gpx.tour_kumuliert(pts)` → laufende Summen `hoch`/`runter`/`bewegt` je Punkt, aus genau den Rechnungen der
  Tourwerte: `_hoehen_laeufe` (Läufe je Etappe ohne `rz_flach`, auch von `parse_gpx` benutzt),
  `_compute_ascent_descent(..., schritte=[])` (meldet jede übernommene Änderung), `_bewegt_segmente` (Bewegungszeit je
  Segment, auch von `compute_moving_and_max` benutzt). Tourwerte vor/nach dem Umbau bitgleich.
- `heightanim.tour_werte(voll, ds)` → je Kurvenpunkt `hoch/runter/bewegt` (Summe an dieser Stelle), `spitze`
  (Spitzentempo der Segmente seit dem vorigen Kurvenpunkt, Medianfilter `_tempo_gefiltert`), `emax/emin` (Höhe der
  vollen Punkte seit dem vorigen Kurvenpunkt), `ele`. Zuordnung über Objekt-Identität (`ds` aus `downsample(voll)`),
  sonst `{}`. Über die ganze Kurve = `ascent_m/descent_m/moving_time_s/max_speed_kmh/ele_max/ele_min`.
- `rzTourKopf` (Vorlage, `core/heightanim.py`) und `_rzTourKopf` (Vorschau, module.js) sind wortgleich und
  überschreiben in den Kopfwerten: Höhe → ascent/descent/eleMax/eleMin; Tempo → eleMax (Spitze), eleAvg
  (Strecke/Bewegungszeit). Steigungen, Ø-Höhe und andere Reihen bleiben auf der Kurve.
- Wege: Vorschau — `heightanim_load_gpx` liefert `tour`; Video — `render()` setzt `cfg.tour_werte` → `TOUR` in der
  Vorlage; Web-Export — `heightanim_export_html` ebenso. Diagramm-Overlays im Animator setzen nichts (alte Rechnung).
- `detect_auto_markers(ds, voll=pts)`: Gipfel/Tiefpunkt aus der vollen Spur (Steigungen weiter auf `ds`).
Test: `test_tourwerte_gleich`.

## Ausreißer: Grund und Schwellen je Sportart (05.10.2026, v0.9.782)

- **Eine Tabelle, zwei Orte:** `SPORT_GRENZEN` in `modules/gpxinspect/ui/module.js` und `SPORTARTEN` in
  `core/trackcheck.py` (`boden` = Tempo-Schwelle nie darunter, `decke` = feste Obergrenze in m/s; `DECKE_BIS_M` =
  10 km, längere Segmente sind Fähre/Flug und fallen nie unter die Decke). `test_ausreisser_sportart` hält beide gleich.
- Inspektor: `_spikeGrenzen()` liefert die Schwellen (von `detectSpikes` UND der Zeile `#gpxi-grenzen` benutzt),
  `_spikeGrund()` hängt an jede Gruppe `grund` ({art: sprung|tempo|decke, …}), `_spikeGrundText()` → Vorschau
  (`.gpxi-healprev-sub`, höchstens 5) und Navigations-Hinweis. `_grenzenZeigen()` läuft in `analyseTrack()` erst NACH
  dem await — vorher hat `loadTrack` `_hasTime` noch nicht gesetzt.
- Backend: `sprung_gruppen(..., sportart)` → `sprung_gefiltert` → `pruefen(sportart=…)`; Brücke
  `gpxinspect_track_check(points, path, local_time_n, sportart)`. Archiv-Prüfung bleibt „auto".
- **Sportart aus der Archiv-Art (11.11.2026):** `trackcheck.SPORT_AUS_ART` / `sportart_aus_art(art)` (motorrad/auto →
  fahrzeug, wandern/spaziergang → fuss, laufen, Rad-Arten → rad, drohne → flug; boot/ski → keine). Die Brücke hat
  `sportart_fest` (Standard True = altes Verhalten); der Inspektor schickt `_sportManuell` — False, solange für die
  geöffnete Tour nichts von Hand gewählt wurde, dann gilt die Art der Archiv-Tour. Die Antwort nennt die genutzte
  `sportart`, die Auswahl `#gpxi-sport` zeigt sie an (ohne `gpxi_sportart` zu speichern). `_sportManuell` wird in
  `loadTrack` zurückgesetzt und beim `change` gesetzt. Test: `test_ausreisser_sportart` Teile D/E.

## Foto-Pfade umbiegen, wenn das Laufwerk anders heißt (05.10.2026, v0.9.782)

`core/pfade_umziehen.py`, rein über sqlite3 + austauschbare Dateisystem-Abfragen:
- `kandidaten(conn, existiert, volumes, zufall)` — je fehlender Laufwerkswurzel eines Foto-Ordners (`/Volumes/X`,
  `Z:\`) eine Stichprobe von 12 Fotos; der erste andere Einhängepunkt (ähnliche Namen `X-1`/`X 2` zuerst), unter dem
  ≥ 80 % liegen, wird vorgeschlagen. Ist die Wurzel selbst da und nur der Ordner weg → kein Vorschlag.
- `umbiegen(conn, alt, neu, idx)` — Präfix-Ersatz in `fotos.path/ordner`, `foto_ordner`, `foto_verz`,
  `foto_laufwerk.wurzel` und optional `vek.path` im Inhaltsindex; eine Transaktion je DB, `UPDATE OR IGNORE`
  (Pfade, die am Ziel schon existieren, bleiben stehen und werden als `uebrig` gezählt). `_unter()` prüft auf ganze
  Pfadteile — `/Volumes/Fotos` trifft nicht `/Volumes/Fotos-Archiv`.
- Brücken `fotos_pfade_kandidaten()` / `fotos_pfade_umbiegen(alt, neu)`: lehnt ab, solange eingelesen wird oder das
  Ziel fehlt; vorher `_bib_sichern_still()`; den Inhaltsindex nur anfassen, wenn die Datei schon existiert; unter
  `clib._DB_LOCK`. UI: `pfadeUmziehenAnbieten()` in `ui/js/fotos.js` nach `fernBeobachten()`, einmal pro Sitzung.
- Test: `tests/test_pfade_umziehen.py` (Kern + Brücke mit Wegwerf-Bibliothek).
- **Schritt 2 (Vorschaubilder):** `bibliothek_zip(..., vorschau=True)` → `cbib.vorschau_fuer_zip(fps, photo_thumb_cache)`
  als `extra` in `zip_sichern` (Ordner `VORSCHAU_ORDNER = "_vorschau_fotos"`, nie Teil einer weiteren Sicherung).
  `_bib_oeffnen` startet `vorschau_uebernehmen` im Hintergrund (Stempel = Anzahl:jüngste mtime). Schlüssel bleibt gültig,
  weil `fotos.fp` beim Umbiegen nicht neu berechnet wird. Test `test_bibliothek_anderer_rechner`.
  **30.11.2026 (v0.9.868):** Der Cache benennt seit 0.9.782 `<fp>@<Kante>.jpg` (Raster 220, groß 600); `vorschau_fuer_zip`
  suchte nur `<fp>.jpg` und nahm fast nichts mit. Jetzt ein `scandir` über den Cache: `<fp>.jpg` und `<fp>@<Kante>.jpg`
  bis `VORSCHAU_ZIP_MAX_PX` (600); größere entstehen nur zum Bearbeiten. Test Teil D mit der echten Benennung
  (`photos.thumb_ablegen`) und dem Raster ohne Original (`thumb_gecacht(..., nur_cache=True)`).
  **30.11.2026 (v0.9.869):** Kein Umkopieren mehr — `_bib_oeffnen` meldet `<Bibliothek>/_vorschau_fotos` per
  `cphotos.set_zusatz_cache([...])` an; `photos._cache_pfad(name)` sucht erst im Cache, dann in den Zusatzordnern (nur
  lesen; genutzt von `_cache_get`, `vorschau_datei`, `cache_datei`). Anlass: 455.000 Fotos ≈ 1 Mio. Dateien, das Kopieren
  lief stundenlang, so lange war das Raster leer. `bibliothek_zip` sammelt zusätzlich `vorschau_fuer_zip(fps,
  BIB/_vorschau_fotos)` (Cache gewinnt bei gleichem Namen). `vorschau_uebernehmen` bleibt als Funktion (Test B), wird
  aber nicht mehr aufgerufen.
- **Schritt 3 (neuen Ort selbst wählen, v0.9.869):** `pfade_umziehen.vorschlag_fuer_ordner(conn, neu)` prüft für jeden
  fehlenden `foto_ordner` ihn selbst und seine Vorfahren (`_vorfahren`, tiefster zuerst) per Stichprobe gegen
  `neu + Rest`; Brücke `Api.fotos_pfade_vorschlag(neu)`, danach wie gehabt `fotos_pfade_umbiegen`. UI: Knopf
  `#foto-fern-ort` im Hinweis „Nicht erreichbar“ → `neuenOrtWaehlen()` in `ui/js/fotos.js`. `umbiegen` hängt bei einer
  Laufwerkswurzel (`H:\`) an ein `neu` ohne Trenner einen an. Test `tests/test_bibliothek_zweiter_pc_webkarte.py` (Teil B, C).

## Stille Foto-Nachschau (04.10.2026, v0.9.781)

`Api.fotos_wache_starten()` (aus `main()`, einmalig; Faden „foto-wache") ruft nach `FOTO_WACHE_START_S` (600 s) und dann
alle `FOTO_WACHE_MIN` (20) Minuten `fotos_aufholen` — die Entscheidung bleibt dort (Einstellung `fotos_auto`, erreichbarer
Ordner, `cfotos.was_zu_tun`: Ungelesenes oder Nachschau nach `NACHSCHAU_STUNDEN`), nie neben `_foto_scan_running`.
Nicht im Api-Konstruktor, damit Tests/Render-Umgebungen keine Wache bekommen. Test `tests/test_fotos_wache.py`.

**Gezeigte Seite prüfen (16.10.2026):** außerhalb verschobene/umbenannte Dateien standen bis zur nächsten Nachschau
(6 h, aufgeschoben bis 24 h; ein Neustart half nicht) mit ihren alten Daten im Archiv. Jetzt ruft `fotos_abfrage` am
Ende `_sichtbare_pruefen_bald(pfade)`: ein Faden „foto-sicht“ (höchstens einer, nie neben `_foto_scan_running`; je Pfad
höchstens alle `SICHT_PAUSE_S` = 30 s) → `cfotos.sichtbare_pruefen(conn, pfade, erreichbar)` (nur Zeilen ohne
`fehlt_seit` unter **erreichbaren** Fotoordnern, `os.path.exists`; Fehlende sofort `fehlt_seit`). Gab es welche und ist
`fotos_auto` an: höchstens alle `SICHT_SCAN_PAUSE_S` (60 s) `fotos_scan_start(ordner=<Wurzel> | alle, gruendlich=False,
ohne_bilder=True, art="verschoben")` — schnelle Nachschau (nur geänderte Unterordner), Schritt 2 liest die Dateien am
neuen Ort, Schritt 3 entfällt. `cfotos.stand()` liefert zusätzlich `zuletzt_gelesen` (`MAX(indexed_at)`, im selben
Durchgang); `fotos.js` hängt die Schlüssel von Datums- und Ordnerbaum an `bestandStempel()` (fehlt + zuletzt_gelesen),
weil Verschieben die Gesamtzahl nicht ändert. Fortschritt: `fotos.kt_verschoben`. Test `tests/test_medien_verschoben.py`.

## Foto-Archiv: Großansicht, Standbild, Bearbeiten, Verorten (04.10.2026, v0.9.781)

app.py: `fotos_gross(path)` (Original über `serve_media` für `_GROSS_NATIV` + Videos, sonst `cphotos.thumb_gecacht(…,
_GROSS_PX=2560)` als data-URL, offline Cache 600/220 px), `fotos_video_standbild(path, t)` (pick_save_path → ffmpeg
`-ss t -frames:v 1 -q:v 2` in eine Zwischendatei IM Zielordner, `_ds.ersetzen`; EXIF DateTimeOriginal/CreateDate/
OffsetTimeOriginal/Model + `write_gps` aus `cfotos.zeile`; im beobachteten Ordner `fotos_scan_start(ordner=…)`),
`fotos_exif_lesen` (= `geotagger_photo_exif`), `fotos_exif_schreiben(path, felder)` (`write_exif_tags`),
`fotos_verorten(path, lat, lon, alt, richtung, adresse)` (`write_gps` + `write_location`), `fotos_adresse(lat, lon)`
(`cgeocode.reverse`, Anbieter wie Geotagger). Schreiben: `_foto_vor_schreiben` (nutzer_ziel + ZIP
`BACKUPS_DIR/archiv_einzeln`, wie `geotagger_write_exif_tag`), `_foto_nach_schreiben` → `cfotos.neu_lesen(conn, pfade)`
(indexed_at=NULL, mtime/size neu, `durchgang2(nur=pfade)`) → `fotos_details`. ui/js/fotos.js: `grossOeffnen/grossZeigen/
grossTasten/grossZu` (Overlay `.foto-gross`, Doppelklick/Leertaste/Bildklick, Video-`error` → `videoGehtNicht`: Windows-
HEVC-Anleitung + Store-Link `apps.microsoft.com/detail/9n4wgh0z6vhq`), Detailkarte immer sichtbar mit ziehbarem
`lib.Marker` (`ortMarker`), Klick setzt → `ortGeaendert` (Höhe/Richtung/Adresse) → `fotos_verorten`; Editor `editorLaden`
(`EDIT_FELDER` = Geotagger-`_GT_FILL_FIELDS` + DateTimeOriginal/OffsetTimeOriginal, übrige schreibbare Tags mit Suche) →
`fotos_exif_schreiben`; `nachBearbeiten` frischt Raster-Eintrag und Detailspalte auf. Prüfstand `window.__rzFotoGross`.
Test `tests/test_fotos_bearbeiten.py`.

## Fotos nach Datum (04.10.2026, v0.9.781)

`cfotos.datumsbaum(conn, filter)` → alle Tage `[{tag, n}]` ohne Begrenzung, Datumsteile des Filters (von/bis/jahr)
ignoriert; `api.fotos_datumsbaum`. `ui/js/fotos.js`: `datumsBaumRahmen` (Kopf „📅 Nach Datum", in `navZeichnen`),
`datumsBaumFuellen` (lädt bei geändertem Basis-Filter oder Bestand, sonst Cache), `datumsBaumZeichnen` (Jahr ↓, Monat/Tag ↑,
Namen über `Intl.DateTimeFormat` in der UI-Sprache), `datumWaehlen` (setzt `filter.von/bis`, löscht `jahr`; zweiter Klick hebt
auf), `datumsFilterText` (Chip `#foto-db-chip` in `leisteHtml`). Auf-/Zugeklappt: localStorage `rz-fotos-datumsbaum`.
„Alle" und die Jahres-Auswahl heben den Datumsfilter auf. Kacheln (`kachelHtml`) ohne Uhrzeit, ohne „!" und ohne `title`, nur
`aria-label` (Befunde). Test `tests/test_fotos_datumsbaum.py`.

## Einlese-Stand der Fotos (04.10.2026, v0.9.781)

`app.fotos_scan_start` legt in `_foto_scan_state` zusätzlich `gruendlich` (aufgelöst: Parameter oder
`cfotos.gruendlich_faellig`), `erwartet` (`cfotos.erwartete_dateien`: bekannter Bestand der erreichbaren Ordner) und
`phase_seit` ab. `ui/js/fotos.js`: `scanZahlen` (x, ≈ Gesamt, %, Restzeit aus dem Tempo seit Phasenbeginn, `tempoMess`),
`restText`, `scanSchrittText` (Gangart), `scanStandText` (eine Zeile) und `scanKlartextHtml` (Kopfzeile mit Balken
`.foto-kt-balken`); Kasten unten rechts und Seitenleiste nehmen dieselben Texte. Test `tests/test_fotos_klartext.py`.

## Probelauf-Start (04.10.2026, v0.9.780)

Vor dem ersten Bild baut `_faithBuild` die Stützstellen der ruhigen Kamera (`_previewRaf = -1` = „läuft, noch kein Bild");
einzige Wartestelle ist `api.dem_hoehen` (Stufe 13, Kachel-Cache, in neuer Gegend ~2,7 s Netz). `_tpAnzeigen` zeigt in dieser
Phase ⏳ (`.tp-knopf.bereitet`), `runTimelinePreview` ignoriert weitere Klicks (vorher stand ⏸ ohne Bewegung, der nächste
Klick brach den Start ab — Marc: „mehrmals auf Play/Pause drücken"). `_demVorwaermen(coords)` holt beim Laden des Tracks
≤ 150 Punkte vor. Prüfstand `tests/pruefstand_vorschau_haeuser.py` (`PV_DPR`, `PV_MSAA`, `PV_DEM_LANGSAM`, `PV_FOTOS`,
`PV_UMGEKEHRT`): Start-/Stopp-Zeit, fps, Doppelklick, Pfeil-Verzug, Linienende ↔ Pfeil.

## HDR-Render (02.10.2026, v0.9.779)

`AnimatorConfig.farbraum` ("sdr"|"hlg"|"pq", Projekt `animator.farbraum`, Feld `#anim-farbraum`, Render-Param `farbraum`).
`core/szene._ffmpeg_cmd` → bei HLG/PQ (und nicht Alpha) `_hdr_cmd`: `format=gbrp` → `zscale` sRGB→linear (npl=203) →
`gbrpf32le` → `zscale` linear→BT.2020 + `arib-std-b67`/`smpte2084`, limited → `yuv420p10le` + libx265 Main10
(`-x265-params colorprim/transfer/colormatrix/range`, PQ: `hdr10`, `master-display` P3-D65 1000 nits, `max-cll=203,203`)
bzw. ProRes 422 HQ `yuv422p10le`; Container-Tags `-color_*`. `A.find_ffmpeg_mit("zscale")` (gecacht) — Homebrew-ffmpeg
hat kein zscale, das gebündelte imageio-ffmpeg schon; ohne → SDR + Log-Warnung. Die Tonspur (`-c:v copy`) behält die
Farbangaben. Test `tests/test_hdr_render.py` (Pegel nach BT.2408, ffprobe-Tags mit/ohne Ton, SDR unverändert).

## Ton, Videoclips, Übersichtskarte, Schnell-Video „Mehr“ (02.10.2026, v0.9.778)

**Ton (eine Wahrheit: der Tonplan).** `module.js` Block „Musik und Ton“: `_tonPlan()` liefert in Videosekunden
`{G, musik: {datei, laut, ein_s, aus_s, ab_s}, klicks: [{t, laut}], clips: [{pfad, ab, dauer, t, laut}], ducken, klick_datei}`
— Klick = Halt-Beginn − Anflug (Foto beginnt zu wachsen), Clip-Ton = Halt-Beginn. Einstellungen gebunden über
`bindSetting` als `animator.ton_musik_an|ton_musik|ton_musik_laut|ton_musik_ein|ton_musik_aus|ton_klick_an|ton_klick_laut`
(Abschnitt `#anim-ton-section`, nicht bei `_isStaticFrame`). `window.__rzTonPlan` holt `core/szene.py` nach dem letzten Bild,
`core/tonspur.py` mischt (`mischen`: ffmpeg → f32le 48 kHz, Musik geloopt + quadratische Rampen + Ducken unter Clip-Ton,
Klicks, weiche Begrenzung über −1 dBFS → WAV) und legt die Spur an (`anlegen`: `-c:v copy`, AAC bzw. Opus bei WebM;
GIF/Bildfolgen ohne Ton). Eingebaute Dateien: `builtin:<stück>` (`tonspur.STUECKE`: unterwegs aus `scripts/musik_komponieren.py`, weite/gipfelsturm/rast/grat/wanderlied aus `scripts/musik_stile.py`) und `builtin:klick|klick_a|klick_b|klick_c` (Einstellung `ton_klick_klang`, Klick = Halt-Beginn − 0,1 s) → `ui/audio/` (kommt mit `ui/` ins
Bundle; neu erzeugen mit `scripts/musik_komponieren.py`). Vorschau: `_tonVorschauTakt` alle 50 ms, solange `_previewRaf`
läuft — Musik als `<audio>` (Adresse über `api.ton_url` → Medien-Server, HTTP mit Range; auch die eingebaute), nachgestellt
auf `t % Dauer` (Schwelle 0,3 s), Lautstärke aus `_tonHuelle` (gleiche Rampen wie Python). Klick und Clip-Ton über **Web Audio**
(`_tonKontext`, Puffer per XHR vom Medien-Server — `clip_ton` schneidet den Ausschnitt als WAV, der Server sendet dafür
`Access-Control-Allow-Origin: *`; XHR auf `file://` blockt WebKit je nach Einstellung). **Freischalten:** `runTimelinePreview`
ruft zuerst `_tonEntsperren()` — in der Nutzeraktion wird der Audio-Kontext fortgesetzt und das Musik-Element einmal
gestartet (WKWebView verlangt sonst evtl. eine Geste). 🔊 in der Abspielleiste (`localStorage rz-anim-ton-vorschau`).
Zeitleiste: `_tonGruppe` (gleicher Baustein `_balkenGruppe` wie Overlays/Schilder, Box `#tl-ton`), API `setTon/getTon`;
Segmente mit `marke: true` sind nicht ziehbar. `onTonZiehen` schreibt Ein-/Ausblenden zurück. Prüfstand `window.__rzTon`.

**Videoclips.** Ein Clip ist ein Fotostopp-Schild mit `clip: {pfad, ab, dauer, laenge, ton, laut}`, `imageSrc` = Standbild
(`core/clips.py standbild`, Cache `APP_SUPPORT/clip_cache/<sha1(pfad|größe|mtime)>/`). `_fsWerte`: Halt = `clip.dauer`,
kein Ken-Burns. `_fsClipHolen` → `api.clip_bilder(pfad, ab, dauer, fps, hoehe)` (Vorschau 25 fps/540 px, Render
Videobildrate/0,75 × Höhe ≤ 1440) → JPEG-Folge, ausgeliefert vom Medien-Server unter `/clip/<token>/<n>.jpg`
(`_media_ordner`, nur registrierte Ordner, Name streng `\d+.jpg`). Bild n = Halt-Sekunde (n−1)/fps; der Render wartet je
Bild über `window.__rzClipWarte` (in `_WARTE_BILD_JS`) und vorab über `__rzFotostoppLaden`. Warum keine `<video>`:
Playwright-Chromium spielt kein H.264/HEVC, und Bildgenauigkeit beim Springen ist nicht garantiert. `_SIG_OHNE` enthält
`clip`. Pins: Deckkraft/Größe als Eigenschaften (`["get","op"]`), kein feature-state mehr (MapLibre-Fehler „Length of new data…“).
Suche: `schnellvideo_fotos(…, art="video")` / `schnellvideo_clips` (nur `cclips.taugt`: keine .insv/.lrv), dazu `clip_info`, `clip_standbild`.

**Übersichtskarte als Einblendung.** `container.js`: Zeilentyp `diagramm` mit `art: "karte"`, Vorlage `uebersicht`.
`_ctZeileHtml` legt ein SVG (viewBox 1000², Strichstärken in Kästchen-Einheiten) an, `_ctKarteAt(frac)` zeichnet je Bild
(aus `_ctDiagrammeAt`, also Vorschau, Scrubben, Render): Strecke ≤ 800 Punkte in Mercator eingepasst (`_ctUebPunkte`,
Cache an `currentCoords`), gefahrener Teil bis zum interpolierten Punkt.

**Gipfel statt Gemeinde.** `core/highlights.ort_am_punkt(lat, lon, radius, nur_gipfel)` fragt Photon (`/reverse` mit
`osm_tag`-Filtern, zwei Stufen: Gipfel/Pass, dann Hütte/Aussicht/Burg …; Overpass war beim Test überlastet).
`Api._ort_am_punkt` cacht in `APP_SUPPORT/ort_punkt_cache.json` (Treffer dauerhaft, „nichts" 30 Tage, ohne Netz nicht).
`fotostopp_info(path, lat, lon)` ersetzt `ort` durch „Symbol Name" (Gemeinde in `gemeinde`); der Animator übergibt die
Schild-Stelle für Fotos ohne GPS. Highlights: `_hlGipfelName` (Gipfel ≤ 300 m) → Schildtext, gleicht danach neu ab.

**Zeitleiste.** Reise: `_gruppenAnLeiste` gibt je Kachel `hoehe` (Ausschnitt aus `_gpxElevations` über `_reiseBahn.teile`), `_gruppeHoeheSvg` zeichnet es in die Kachel. Schild-Zeilen tragen `iconSvg` (`window.__rzHlIconSvg(art, farbe)`). ⌘+/⌘−/⌘0 in `_keyNav` → Zoom-Knöpfe. Spurhöhe: Griff `.tl-hoehe-griff`, Faktor `--tl-s` auf dem Host (alle Spurhöhen `calc(Npx * var(--tl-s))`), `getSpurFaktor/setSpurFaktor`. Übersichtskarten: `_spurTeile(cs, max)` trennt an Tourgrenzen und Sprüngen, beide zeichnen `path` mit M/L. `setHoehe(werte)` (Werte je Streckenanteil, aus `_hoeheSpurSync` ~300 Stück) → `_hoeheZeichnen` am Ende
von `_tempoZeichnen`: SVG `.tl-hoehe`, x = `_anchorToPct(_trackToBar(_videoAusStrecke(a)))`. Schild-Balken: Zeile trägt
`bild` (thumb, `_imgEl` oder `_sgMiniBild` = `sign_image_thumb(…, 96)`) bzw. `symbol`; `_balkenGruppe` rendert `.tl-ov-bild`.
**Stapeln (06.10.2026):** Option `stapeln` von `_balkenGruppe` (nur Schilder): `reihen()` legt Einträge ohne zeitliche Überschneidung in dieselbe Zeile (erste freie von oben, Luft 0,004), Zeilen-ID `reiheN`, Balken tragen weiter die Schild-ID (`data-id`); Label „Name +n“, Doppelklick aufs Label öffnet nur bei genau einem Schild. **Fotostopps** zeichnet `_sgSpurJetzt` über `_fsSpurFenster` (Pin = Halt − Anflug − 2,5 s bis Videoende), passend zu `_fotostoppZeigen`; Verschieben (`_sgWerteAusBalken`) verschiebt die Stelle um dieselbe Zeit. Doppelklick in Nicht-Kamera-Spuren (`trackEl` dblclick) legt keinen Keyframe mehr an.

**Schnell-Video „Mehr“.** `<details id="sv-mehr">`, Zutaten `[data-sv-zutat]` mit Schaltern `#sv-fotos-an|sv-clips-an|sv-clipton|
sv-logbuch|sv-musik-an|sv-klick|sv-uebersicht|sv-schluss-an`. `stoppsWaehlen(fotos, clips, animS, mitTon)`: Budget animS/2,
Clips (+1 Wert, max. 4 s) und Fotos (3 s) nach Wert, Abstand ≥ 4 %. `logbuchAnwenden(stopps, eintraege)` aus
`api.schnellvideo_logbuch` (Pausen ≥ 5 min und Notizen mit `von/bis/bei`, `icon` pause|uebernachtung|notiz; Symbole in
`sign_draw.js RZ_HL_ICONS`). Schalterstand wird in `werteLesen` gesichert (`stand`), weil Übernehmen/Rendern den Dialog
schließen, bevor die Schilder gebaut werden. Gemerkt in `schnellvideo_letzte`: `mehr_offen, fotos_an, clips_an, clip_ton,
logbuch, musik_an, musik, klick, uebersicht, schluss_an`; `ton_*` gehören zum Ablauf (`ABLAUF`). Prüfstände
`__rzSchnellStopps`, `__rzSchnellLogbuch`. Tests: `tests/test_ton_und_clips.py`, `tests/test_schnellvideo_mehr.py`.

## Videoeditor-Steuerung (02.10.2026, v0.9.775)

`module.js` Block „Videoeditor-Steuerung“: Zeit = Videosekunde, Leiste = t / G (`_sgPhasen().G`); `_tpGeheZu(t)` hält einen
laufenden Probelauf an und ruft `jumpToAnchor(_tlBar.barToTrack(t/G))`; `_tpBild(n)` rastet aufs Bildraster (`anim-fps`);
`_tpKanten()` = 0, Anlauf-Ende, Animations-Ende, G, Keyframes (`trackToBar(anchor)·G`), Halte (`intro + ab_s/bis_s`, auch
Fotostopps), `_kantenOv` (aus `_ovSpurJetzt`) und `_kantenSg` (aus `_sgSpurJetzt`). `#anim-transport` in `#anim-drop`
(nicht im Render-Modus/Tour-Map); Tastatur in `_keyNav` (Sichtbarkeit jetzt an `#anim-drop`). Ausblenden: Knöpfe
`[data-ansicht]` in `headerActions`, Klassen `ohne-seite`/`ohne-zeit` an `#module-body` (Raster dann eine Spalte),
`--anim-tl-h` 0, Zustand `localStorage rz-anim-ansicht`. Prüfstand `window.__rzTransport`, Test `tests/test_videoeditor.py`.
Seit v0.9.777 sitzt die Leiste unten: `_tpPlatzieren()` (aus `_tpAufbauen`, `_ansichtAnwenden` und dem 150-ms-Takt
`_tpAnzeigen`) hängt `#anim-transport` in `#anim-timeline-host .timeline-actions`, ordnet deren Kinder einmalig in
`.tl-akt-links` / `.tl-akt-rechts` (nur „Alle weg“) und setzt `.mit-transport` (Raster `1fr auto 1fr`, `#tl-btn-play`
ausgeblendet, `.tp-zeit` absolut rechts neben der Gruppe, damit ▶ exakt mittig bleibt). Bei `ohne-zeit` zurück in
`#anim-drop` mit Klasse `schwebend` (bottom 14 px).

## Übersichtskarte im Animator (02.10.2026, v0.9.774)

`modules/animator/ui/module.js` Block „Übersichtskarte“: `_uebAufbauen()` (nicht bei `_isStaticFrame`/`__rzRenderMode`)
legt `#anim-uebersicht` (SVG) + `#anim-uebersicht-auf` in `#anim-drop`; `_uebZeichnen()` alle 100 ms: Track in
Mercator (`_uebMx` Bogenmaß, `_uebMy`), Rahmen = `map.unproject` der vier Ecken (oben bei Neigung > 55° nach unten
versetzt), Punkt aus `__rzDotZuletzt`. Zustand `localStorage rz-uebersicht` (klein | gross | aus). ⤢ (`.anim-ueb-fit`)
nur bei `_manualCamGet()` ohne Kamera-Keyframes → `_aufTrackEinpassen()` (früher der Handler von `#anim-refit`; der Knopf
gibt es nur noch in der Tour-Map). Prüfstand `window.__rzUebersicht()`, Test `tests/test_uebersicht.py`.

## Einblendungen: Größe je Textzeile, Titel + Untertitel in einer Einblendung (02.10.2026, v0.9.773)

`ui/js/container.js`: Textzeilen haben `gr` (0,2–3, Standard 1) = Schriftgröße relativ zum Container
(`module.js` rendert `font-size:${gr}em`; Editorfeld „Größe %“ = `data-zk="gr_pct"`). Das Schnell-Video legt Titel und
Untertitel als EINE Einblendung an (Untertitel `gr` 0,45, `zeilenabstand` 0,15); `liste()` legt alte Paare zusammen
(`titelPaarZusammen`: beide Vorlage „titel“, `tc`, eine Textzeile, gleiche `zeit`, Untertitel kleiner und tiefer; x 3 → 0).
Vorlage `titel` hat jetzt `x: 0` (vorher Rand-Vorgabe 3 % → rechts der Mitte). Löst Q14 („einheitlich je Container“) ab.

## Render: Lebenszeichen je Bild (02.10.2026, v0.9.773)

`core/szene.py _mit_meldung(aw, melden, is_cancelled, ab_s=1)`: wartet auf einen Schritt und ruft nach 1 s jede Sekunde
`melden(sekunden)`; Abbrechen greift während des Wartens. Eingesetzt für Springen, `_WARTE_BILD_JS`, Gelände-Nachsprung
und `_grab_frame`; Meldung „Frame N / M · <Schritt> … X s“ (i18n `szene.m_*`). Test `tests/test_render_meldung.py`.

## Signatur: Developer ID G2 (02.10.2026)

Apples alte Developer-ID-Zertifizierungsstelle läuft am **01.02.2027** aus. Neues Zertifikat „Developer ID Application:
Marc Arzt (848J87A7F6)“, SHA-1 `1E1AF6B2…`, Aussteller „Developer ID Certification Authority, OU=G2“, gültig bis
17.09.2031, liegt mit dem Zwischenzertifikat `DeveloperIDG2CA.cer` im Anmelde-Schlüsselbund des Mac mini (codesign:
„Immer erlauben“). Weil altes und neues Zertifikat gleich heißen, signiert `build.sh` per SHA-1 und nimmt die gültige
Identität mit dem spätesten Ablauf. Die CI (`release.yml`) bekommt seit 02.10.2026 das .p12 des NEUEN Zertifikats
(Secrets `MACOS_CERT_P12_BASE64`/`MACOS_CERT_PASSWORD`; das Passwort liegt lokal in `~/.claude/secrets/macos-cert-p12.env`).
Der Schlüsselbund exportiert .p12 mit RC2-40 — openssl 3 liest das nur mit `-legacy`, `security import` (Runner) schon.
Beim nächsten Release-Build prüfen, dass der Mac-Build mit `1E1AF6B2…` signiert ist.

## Fotostopp am Foto-Schild + Schnell-Video mit Fotos (01.10.2026, v0.9.764)

**Stand v0.9.768 (02.10.2026):** Halt = nur `stopp_s`; `_fotostoppBei` gilt von `ab_s − anflug` bis `bis_s + abflug`
(Strecke läuft dabei), `p` voll bei Ankunft (Wachsen über `max(0,3, anflug·0,6)` davor), `ken` 0..1 (Bild-Zoom
`w.ken` = Schild `stopp_ken`, Standard 8 %), `dreh` = `w.schwenk` (Schild `stopp_schwenk`, Standard 2°, seit v0.9.770 einstellbar)·sin(2π·u) im Halt (in `_fsKamera` auf die Drehung, in den Stützstellen
als `db`). Pin ab `ab_s − anflug − 2,5 s`. Bildschirmpunkte im Gelände über `window.rzProjektGezeichnet(map, ll)`
(ui/js/maplibre-camera.js: Höhe auf tileZoom + deltaZoom wie gezeichnet; `map.project` nimmt tileZoom → am Teide 57 px
daneben) — Fotostopp und Highlight-Vorankündigung. Test `tests/test_projektion_gelaende.py`.

Marc: „wie bei Relive … die Kamera fährt nah ran, das Foto ist groß zu sehen, nach ein paar Sekunden weiter" und
„der Fotostopp muss im Prinzip ein aufgebohrtes Foto-Schild sein". Entscheidungen (Fragerunde): Fotos automatisch
vorschlagen + im Dialog abwählbar · Foto wächst aus dem Pin (~70 % Höhe) · Stopp-Zeit von der Länge **abziehen** ·
Text Ort + Uhrzeit, EXIF als Häkchen (aus) · Logbuch-Einträge ohne Foto und Videoclips später.

**Datenmodell — Felder am Schild** (`_SIGN_DEFAULTS`, nur mit `imageSrc` wirksam): `stopp` (bool), `stopp_s` (3),
`stopp_anflug_s` (1), `stopp_abflug_s` (1), `stopp_zoom` (1,5 Stufen), `stopp_ortzeit` (true), `stopp_exif` (false),
`stopp_bei` (Punkt-Anteil, beim Speichern aus `timeAnchor` bzw. nächstem Trackpunkt gesetzt — `_animSignsSave` über
`window.__rzFotostoppAnker`), beim Schnell-Video zusätzlich `quelle: "schnellvideo"`. Alle `stopp*` stehen in
`_SIG_OHNE` (kein Neurastern des kleinen Schilds) und werden nicht aufs nächste Schild vererbt (`stopp`).

**Ablauf (`modules/animator/ui/module.js`, Block „Fotostopp" über `_tempoSchreibt`, Mount-Scope):**
1. `_fotostoppHalte()` → Halte `{art:"halt", bei, sek: anflug+foto+abflug, kamera:"fotostopp", ref:"fs:<Index>"}`;
   `paceMapLaden` hängt sie an die Einträge (nicht bei Reise), `_tempoAnzeige` zeigt sie gesperrt
   (`rolle:"fotostopp"`). `core/tempo.py` reicht `ref` in `halte` durch. Weil die Wunschdauer die Halte enthält
   (`rate_fuer_wunschdauer`), werden Stopps bei abgeleiteter Raffung von der Länge abgezogen; mit gespeicherter
   Raffung verlängern sie das Video (wie jeder Halt). `window.__rzFotostoppGeaendert` (aus `_animSignsSave`) holt
   die Kurve neu, wenn sich die Stopps geändert haben (`_fsKurveStand`).
2. `_fotostoppBei(tSek)` (Animationssekunde ohne Anlauf) → `{s, w, k, p, ll}`: `k` Kamera-Gewicht (smoothstep,
   Anflug/Abflug), `p` Foto (wächst in der zweiten Anflug-Hälfte, min. 0,3 s). `_fsKamera(args, fs, mitte)`:
   Mitte gleitet zum Foto (abgewickelte Länge), Zoom + `stopp_zoom·k`. Eingebaut an **drei** Stellen — Probelauf
   (neben dem Orbit-Halt), Stützstellen der ruhigen Kamera (`_plan`, vor dem Klemmen) und `scrubPreview`. Der Render
   (core/szene.py) läuft über den Probelauf-Schritt, also dieselbe Rechnung.
3. Seit v0.9.766 zeigt `_fotostoppZeigen` auch den **Foto-Pin** — seit v0.9.767 als MapLibre-Symbol-Ebene `fs-pins` (Quelle `fs-pins-src`, Bild je Foto aus `_fsPinBild`: rundes Foto, weißer Rand, Spitze; `_fsPinsSetzen`: Deckkraft per feature-state `op`, Aufpoppen über `icon-size` per setData nur während des Aufpoppens, Neuaufbau bei neuer Größe/Fotos/Stil). Als DOM-Element per `map.project` lag er im Video nach dem Stopp neben der Linie: ab `ab_s − FS_PIN_VORLAUF` (2,5 s, Zeit aus der Kurve), Aufpoppen `FS_PIN_AUF`, im Stopp ausgeblendet (`1 − 3p`), danach stehend; das große Foto wächst aus der Pin-Mitte. Die Fotokarte eines Stopp-Schilds zeichnet `_animSignsAttachGPU` nicht mehr (nur Editier-Modus), `__rzSchilderLaden` zählt sie nicht. `_fotostoppZeigen(tSek)` zeichnet `#anim-fotostopp` (`.fs-buehne` in `#anim-viewport`, z-index 6 = über den
   Einblendungen): Karte mit weißem Rahmen, Größe aus der Viewport-Höhe, Mittelpunkt von `map.project(Foto)` zur
   Bildmitte, `scale 0.08→1`, Abdunkelung 35 %. Aufruf im Probelauf-Schritt neben `_ovTimingAt` und in `scrubPreview`.
   Bild: `sign_image_thumb(src, 1440 im Render / 1000)`, Text: neue Brücke `fotostopp_info(path)` → `_fotostopp_texte`
   (Foto-Bestand, sonst exiftool): `{ort, zeit, datum, exif}`; Uhrzeit = Zone am Aufnahmeort (`czeit.zone_fuer`), bei grober Zone (`Etc/…`) die Zone aus dem Foto (v0.9.765). Der Render wartet über `__rzSchilderLaden` (+
   `__rzFotostoppLaden`) auf die großen Bilder.
4. Editor: Gruppe „📸 Fotostopp" unter „Bild" (`#se-stopp-block`, nur mit Bild sichtbar).

**Schnell-Video:** Brücke `schnellvideo_fotos(path, n_max=8, quellen=None)` (seit v0.9.771 mit `quellen` = gewählte Dateien/Ordner statt Bestand: `cexif.read_meta_viele`, Fotos ohne Zone in Ortszeit der Tour; Dialog-Knöpfe `[data-sv-fotoquelle]`) — `cfotos.fotos_einer_tour` (Foto-Bestand, Zeitfenster),
`chl.fotos_zuordnen` (GPS ≤ Grenze, sonst Zeit) auf denselben Punkten wie `core/tempo.py` (`cgpx.parse_gpx`), Wert
+2 in einer Pause (`chl.halte_punkte`), +1 in einer Serie (≥ 3 Fotos in ±2 min); je Zehntel das beste, ≥ 7 % Abstand,
höchstens `n_max`; Schild-Lage = Trackpunkt. Dialog: Bildleiste `#sv-fotos` (Klick = ab/an), `fotostoppSchilder(fotos,
animS)` begrenzt auf `floor(animS·0,6/5)` (die besten). `schnellvideo_anlegen(…, schilder)` / `schnellvideo_uebernehmen(…,
schilder)` → `_schnell_schilder_einsetzen`: frühere `quelle:"schnellvideo"` ersetzen, eigene bleiben, kein zweites Schild
für dasselbe Foto; `uebernehmen` liefert `signs` in `vorher/nachher` → `__signs` im Undo-Stand (ein ⌘Z-Schritt).
Nebenbei: `_kursKeyframes` (Blickrichtung) rechnet Stelle → Zeit über `_fortschrittAusStrecke` (lief nach Halten vor).

Prüfstand: `window.__rzFotostopp` {halte, bei, zeigen, zuletzt}, `window.__rzSchnellFotostopps`.
Tests: `tests/test_fotostopp.py` (Halt, Gewichte, Scrubben mit Foto + Zoom, Häkchen, ruhige Kamera, echter Render mit
Pixelprüfung), `tests/test_schnellvideo_fotostopps.py` (Auswahl, Bildleiste, neues Projekt, Übernehmen + ⌘Z).

## Schnell-Video in dieses Projekt übernehmen (01.10.2026, v0.9.758)

`ui/js/schnellvideo.js rzSchnellVideo(pfad, {projekt: {id, keyframes, hatLook}})` — der Animator-Knopf übergibt
das offene Projekt (`hatLook` = Projekt hat Container). Dann drei Wege: `uebernehmen()` · `los(false)` (neues
Projekt) · `los(true)` (rendern). `uebernehmen`: Patch = `animatorPatch(w, v)`, mit „Meinen Look behalten“
gefiltert auf `ABLAUF` (`nurAblauf`, Prüfstand `__rzSchnellAblauf`); Rückfrage bei vorhandenen Keyframes
(`rzConfirm`); Brücke `schnellvideo_uebernehmen(pid, patch, letzte)` schreibt `stand_schreiben(erzwingen)` +
`animator.update(patch)` (Logo-Bild aus den Vorgaben wie beim Anlegen, `_schnell_logo_bild`) und liefert
`{vorher, nachher}`; das Modul übernimmt es wie `rzVorlageAufAktivesProjekt` (`rzSetModuleSettingsLocal`,
`applyState(nachher, label, vorher)`). Die Blickrichtung (`__rzSchnellKamera`) läuft unter
`__rzUndoApplying`, damit es EIN ⌘Z-Schritt bleibt; danach `__rzSchnellBereit(pid)` (Highlight-Schilder).
Prüfstand `window.__rzKeyframes = {liste, setzen}`. Wächter: `tests/test_schnellvideo_uebernehmen.py`.

## Hänger statt Gesamtzeit messen (01.10.2026, v0.9.756)

`core/szene.render_szene` zählt je Bild die Wartezeit auf die Karte (`_WARTE_BILD_JS`, Grenze 5 s):
Bilder ≥ 4,5 s gelten als Hänger, dazu das längste Warten. Logzeile nach „Zeit je Bild …“ und
`szene.LETZTE_ZEITEN = {bilder, haenger, warte_max_s, je_bild_ms}`. Zeitprüfungen in Tests auf diese
Zahlen stützen, nicht auf die Gesamtzeit — die schwankt mit der Rechnerlast um Faktor 2 und mehr
(30.09./01.10.2026: „Bild greifen“ 50 → 220–245 ms je Bild bei unverändertem Code, auch für 0.9.748).

## Was am body hängt, räumt das Modul ab (01.10.2026, v0.9.753/754)

Schwebende Fenster und Menüs hängen an `document.body` (damit sie über Karte und Seitenleiste
hinaus können) und überleben deshalb einen Modulwechsel, wenn die Aufräum-Funktion des Moduls
(`return () => {…}` / `cleanup()`, gerufen von `switchMod` über `activeCleanup`) sie nicht entfernt.
**Regel: wer etwas an body hängt, entfernt es im Cleanup** (oder es ist bewusst global).
Stand: Animator — `#ct-editor`, Schild-Editor (`__rzAnimSignsCloseEditor`), Esc-Handles
`__rzAnimSignsEsc`/`__rzRouteEsc` genullt; Zeitleiste — `destroy()` schließt `.tl-menue` und den
Kurven-Dialog; Archiv — `kontextmenuZu()` + Zieh-Marke `.lib-ziehchip`; Inspektor — Logbuch-Fenster,
Menü, Info. Bewusst global: `#bib-gate`, Warte-Fenster (`rzStatus`), Schnell-Video-Bühne,
Hilfe-Sprechblase (schließt bei mouseout/focusout). Wächter: `tests/test_modulwechsel_aufraeumen.py`
(vergleicht die sichtbaren body-Kinder vor/nach einem Rundgang durch alle Module).

## Einblendungen als Container — eine Render-Pipeline (30.09.2026, v0.9.752)

Löst die Overlay-Boxen, den Skin „Frei“, Wasserzeichen,
Diagramm-Karten, Nordpfeil/Maßstab-Boxen und die Schnell-Video-Titelkarte ab.

**Modell — `ui/js/container.js` (`window.rzContainer`).** Ein Container:
`{id, name, an, vorlage, stil, anker (tl…br, 9), x, y (% Bild), groesse auto|fest, b, h, max_b (optional, % Bildbreite, nur bei auto — `max-width` in `_ctKarteCss`),
inhalt_h l|c|r, inhalt_v t|m|b, anordnung unter|neben, beschriftung oben|links|aus, schrift,
schriftgroesse (cqmin), textfarbe, akzent, hg_farbe, hg_deckkraft, hg_bild, hg_bild_modus,
hg_bild_deckkraft, unschaerfe, innen/zeilenabstand/spaltenabstand/ecken/rahmen_b (em),
rahmen_farbe, schatten, textschatten, beschr_faktor, einheit_faktor, gross, deckkraft,
zeilen[], zeit (Objekt oder Liste), blende {ein, aus, ein_s, aus_s}}`. Zeilen: `wert {feld,
bezug live|gesamt|laufend|<nr>|art:<art>, label, label_aus}`, `text {text mit {feld}}`,
`diagramm {art hoehe|daten, b, h (% Bild), bereich, linienfarbe, chart{…}}`, `bild {pfad, b}`,
`nord`, `massstab`. `normalisieren` / `zeileNorm` klemmen alles; `STILE` (kasten, frei,
plakette, ohne) sind Wertesätze, `stilAnwenden` = Template (Q28); `VORLAGEN` (live, gesamt,
hoehe, titel, schluss, logo, nord, rahmen, leer). `timingBoxen(liste)` übersetzt in die
Form von `rzOverlayBoxen` (Zeitsteuerung unverändert: `zeitListe`, `kanten`, `anwenden` mit
`data-ovbox` / `data-f` / `data-stage-values`). Projektschlüssel `<modul>.container`,
`container_v: 1`, `verlauf {oben|unten: {an, staerke}}`.

**Umzug alter Projekte — `migrieren(a, W, H, t)`.** Verlustfrei: totals/live/Zusatzboxen
(Zeilen mit eigener Zeit → eigene Container), Höhenprofil (bcw → b 80), Charts (Hintergrund
aus `style.background_color`, Zeit aus from_s/to_s), Nordpfeil/Maßstab, Wasserzeichen →
Logo-Container, Schnell-Video-Titelkarte → Titel/Untertitel/Schlusskarte, Skin frei →
Verlauf an, Hauptschalter aus → Container aus. Einheiten: `px@1080 → cqmin =
px·(H/1080)/min(W,H)·100`, Rand 40 px → % Breite/Höhe. Im Render-Modus (Szene) nur im
Speicher (`_ctUmzug`), die Brücke dort schreibt nicht.

**Zeichnen — `modules/animator/ui/module.js` (`_ct*`).** `_ctRendern` baut das HTML in
`#anim-overlay-preview` (`.ct > .ct-karte > .ct-inhalt > .ct-z`), Lage per `_ctLageCss`,
Aussehen per `_ctKarteCss`; Bilder über `api().watermark_data`, Daten-Diagramme über
`animator_chart_preview_html` (Cache je Signatur), Höhenprofil als SVG (`_ctHoeheAt`,
Ausschnitt ganze Strecke/laufende Etappe). Live-Zeilen tragen `data-ovtyp="live"`,
`_ovUpdateLiveAt` setzt sie je Bild, danach `_ctDiagrammeAt(frac)`; Nordpfeil/Maßstab
über `_ovUpdateNorthScale` (alle `.ov-north` / `.ov-scale`). `renderOverlayPreview()`
= Spur, Quellenzeile, `_ctRendern`, `_ctZeitAmRegler`. Der Layer hat
`container-type: size`; das CSS steht zwischen den Markern `/* ── CONTAINER-CSS (Anfang)`
und `(Ende) ── */` in `module.css` — der Web-Export liest genau diesen Abschnitt
(`core/animator._container_css`, `sys._MEIPASS`-fest). Einheiten: Schrift `cqmin`,
Abstände `em`, Lage/Größe `%` → gleiche Proportionen bei jeder Vorschaugröße und im Video
(`tests/test_container_szene.py` misst 640 gegen 960 px).

**Bedienung.** Liste `#ct-liste` (`_ctListeZeichnen`/`_ctListeBinden`: an/aus, ✎, ⧉, ✕,
Sortieren per `rzSortierbar` + ▲▼ — kein HTML5-Drag, das kommt in WebView2 nicht an),
Vorlagen-Select `#ct-neu`, Verläufe `#ct-vl-{oben,unten}-{an,st}`. Editor `#ct-editor`
(schwebend, Lage in localStorage `rz_ct_editor_pos`): `[data-k]` Container-Felder,
`[data-stil]`, `[data-anker]`, `[data-zk]` Zeilenfelder, `#ct-zeile-neu`, Zeitgruppe
(`[data-b]` Blenden, `.ct-seg` mit `[data-seg-von|bis]`, `seg-neu`, `seg-ganz`) —
Zeiten in Videosekunden, gespeichert als Anker über `_ovAnkerAusZeit` (Intro →
video_start, Animation → strecke, Halten → video_ende; genau an Intro-/Animationsende →
Start/Ende, der Streckenanteil ist dort nur auf ~0,1 s rückrechenbar). Ziehen in der
Vorschau: `_ctZiehenBinden` (1 %-Raster, Einrasten, ein Undo-Schritt je Geste).
Änderungen laufen über `_ctAendern` → `_ctSpeichern` (Undo, `saveProjectSettings`).
Der offene Editor zeichnet neu, wenn sich die Feldverfügbarkeit (`_ovRebuildEditors`)
oder die Videolänge (intro/dur/hold) ändert. Prüfstand: `window.__rzContainer`
(`liste, speichern, editor, umzug, rendern, zeiten, offen`), `window.__rzCtZeit`,
`window.__rzCtHoehe(frac, ctid)`.

**Eine Pipeline (Q10/Q19).** Jedes Video, Standbild und Einzelbild rendert über die Szene
(`core/szene.py`): `app.py` wirft `error.render_ohne_projekt`, wenn keine Projekt-ID kommt.
Transparenter Export: `mode["transparent"]` → `_alphaRenderEbenen()` blendet Grund-,
Raster-, Relief- und Vektorquellen-Ebenen aus, `_BRIDGE_JS` macht die Hintergründe
durchsichtig und die App-Oberfläche unsichtbar (`body.rz-render-mode *{visibility:hidden}`,
`#anim-viewport *{visibility:visible}`, Sterne und Quellenzeile aus), `_grab_frame` mit
`omit_background`, ProRes 4444 `yuva444p10le`; der Vorläufer ist dabei aus.
**Entfernt:** `core/animator.render/render_frame/_make_html_alpha`, alle Python-Overlay-
Bauer (Stats-Boxen, Wasserzeichen, Diagramme, Nord/Maßstab-HTML, Skins, `wert_teilen`),
`core/overlayboxen.py`, `tourmap_render` (Tour-Map lief schon über `animator_start_render`),
die Overlay-/Wasserzeichen-/Chart-Felder der `AnimatorConfig` (neu: `container_html`,
`container_verlauf` für den Web-Export). `core/animator.py` baut nur noch die Web-Karte
(`build_interactive_html`: `_container_block` + `_north_scale_js`). Noch da, nur von Tests
genutzt: die Python-Spiegel der Spur-Algorithmen (`spur_glaetten`, `_punkte_verteilen*`,
`_schwarm_touren_vorbereiten`, `fokus_koordinate`, `resample_*`) — Aufräumen offen.

**Schnell-Video = Container.** `ui/js/schnellvideo.js einblendungen(w)` baut Logo
(Plakette tc, Breite je Format), Live-Werte (frei tc), Höhenprofil (frei bc, Text + Diagramm),
Titel/Untertitel (0…INTRO_S), Schlusskarte (video_ende HOLD_S), Nordpfeil; `animatorPatch`
setzt `container`, `container_v`, `verlauf`, Highlights. `app.schnellvideo_anlegen`
setzt das Bild des Logo-Containers aus den Vorgaben (oder entfernt ihn). Der Pfeil nutzt
`marker_dot_rueckblick_m` — seit 0.9.752 im Animator bedienbar (`#anim-dot-rb`,
`#anim-dot-rb-m`, `dotRueckblick()`). `tests/test_schnellvideo_nachbau.py` beweist den
Nachbau von Hand: (A) jeder Schlüssel des Assistenten hat ein `bindSetting` bzw. wird aus
der Oberfläche gespeichert, (B) jeder Container wird nur über Editor-Bedienelemente
nachgebaut und Feld für Feld + in wirksamen Sekunden verglichen, (C) Verläufe.

**Tests.** `test_container_modell.py` (node), `test_container_ui.py` (WebKit, echte
Brücke), `test_container_szene.py` (WYSIWYG, Alpha über die Szene, Web-Export),
`test_schnellvideo_nachbau.py`. Echte Szene-Renders brauchen eine Bibliothek:
`tests/szene_umgebung.py` (`Umgebung.anlegen(prefix, schreibbar=[…])` kopiert
`~/GPS-Studio-Test`, `projekt()`, `rendern()`) — genutzt von `test_render_alle_karten.py`,
`test_schilder_render_thumbs.py` (Teil B) und `scripts/selftest_renders.py`.

## rzstyle file format — Videovorlagen als Datei (02.11.2026)

Eine Videovorlage (die zehn eingebauten aus `ui/js/videovorlagen.js` oder eine eigene ★ aus `settings.videovorlagen_eigen`)
als Datei `<Name>.rzstyle` — damit die iPhone-App dieselben Einblendungen zeichnet und eigene Vorlagen zwischen Desktop
und iPhone wandern. **Beide Seiten richten sich nach diesem Abschnitt; wer einen Schlüssel ändert, sagt es der anderen.**

**Wo:** Animator → Einblendungen → Knopf *Stil exportieren* (Hochladen-Symbol neben ★) → Vorlage wählen bzw. *Alle
eingebauten in einen Ordner …*; Knopf *Stil importieren* daneben. Video-Assistent → Reiter *Stil* → *Stil exportieren …*
(der gewählte Stil; „Klassisch“ ist keine Videovorlage) / *Stil importieren …*. Ohne App:
`.venv/bin/python scripts/rzstyle_eingebaute.py <ordner> [--ersetzen]` (braucht `node`).

**Dateien:** `ui/js/rzstyle.js` baut (mit `rzVideoVorlagen.bauen`), `core/rzstyle.py` vervollständigt, prüft und liest
ein, Brücke `rzstyle_exportieren(stil, schluessel, dateiname)`, `rzstyle_alle_exportieren(stile, schluessel, ordner)`,
`rzstyle_importieren(format_wunsch)`. Test: `tests/test_rzstyle.py`.

UTF-8-JSON, englische Schlüssel; die Einblendungen selbst bleiben **genau so, wie `container.js` sie normalisiert**:

```json
{
  "type": "rzstyle",
  "version": 1,
  "id": "fernweh",                       // eingebaut: Vorlagen-id; eigen: "vv_xxxxxxxxxx"
  "name": "Fernweh",                     // eingebaut: Originalname; eigen: Name des Nutzers
  "names": {"de": "Fernweh", "en": "Wanderlust", "es": "Ganas de viajar"},   // nur eingebaut, eigen: null
  "builtin": true,
  "app_version": "0.9.851",
  "palette": {"route": "#ff896b", "rest": "#f4f1e9", "kante": "#17292d", "breite": 5, "akzent": "#ff896b"},   // eigen: null
  "animator": {"line_color": "#ff896b", "line_width": 3.5, "...": "..."},
  "formats": {
    "16:9": {"container": [], "verlauf": {"oben": {"an": false, "staerke": 0.5}, "unten": {}, "links": {}}},
    "9:16": {"container": [], "verlauf": {}},
    "1:1":  {"container": [], "verlauf": {}}
  },
  "strings": {"de": {"vv.hier_sind_wir": "Hier sind wir"}, "en": {}, "es": {}},
  "fonts": ["cormorant", "manrope"],
  "preview": "data:image/jpeg;base64,…"   // 480 × 270, Teide-Tour; eigen: null
}
```

| Schlüssel | Bedeutung |
|---|---|
| `animator` | nur diese Werte: `line_color`, `line_width`, `kontur_breite`, `kontur_farbe`, `ghost_track_enabled`, `ghost_track_color`, `ghost_track_opacity_pct`, `linien_look`, `schweif_pct`, `highlights_farbe`, `highlights_stil`, `marker_dot_style`, `bergnamen_an` (dieselbe Liste wie `videovorlage_eigen_speichern`) |
| `formats` | eingebaut: `16:9`, `9:16`, `1:1`, je mit `rzVideoVorlagen.bauen(id, {format})` gebaut; eigen: nur das Format, in dem sie gemerkt wurde (ältere Einträge ohne Angabe: `16:9`) |
| `formats.*.verlauf` | Abdunklung am Bildrand wie im Animator (`oben`/`unten`/`links` je `{an, staerke}`), darf `null` sein |
| `strings` | Übersetzung **jedes** `{t:<key>}`, das in den Einblendungen vorkommt, in `de`, `en`, `es` (eingebaut zusätzlich `vv.name.<id>`); eigen: leere Tabellen |
| `fonts` | benutzte Schrift-ids aus `container.js` `SCHRIFTEN` (Einblendung und Zeile) |
| Zeitangaben | unverändert (`video_start` / `video_ende` relativ); gebaut mit den Dauern des Video-Assistenten (Vorspann 3 s, Schluss 4 s) |
| Bilder | `@lockup-white` / `@lockup-dark` bleiben Verweise — jede App setzt ihr eigenes Logo ein |

**Platzhalter statt Texten** (damit eine Vorlage für jede Tour und Sprache taugt):

- `{title}`, `{subtitle}`, `{kicker}` — Titel, Unterzeile, Kopfzeile der Tour. Eigene Vorlagen: der beim Merken
  gespeicherte Projekttitel (`titel_alt`) wird beim Export zu `{title}`.
- `{t:<key>}` — übersetzter Text aus `strings` (Sprache der App, sonst `en`, sonst `de`).
- **In Großbuchstaben** geschrieben (`{KICKER}`, `{T:VV.GESCHAFFT}` — die Vorlage hat den Text versal gesetzt) → der
  eingesetzte Text wird ebenfalls groß geschrieben; die Schlüssel selbst sind klein.
- Wird ein Platzhalter leer (keine Kopfzeile, keine Unterzeile), fällt die Textzeile weg; hat eine Einblendung danach
  keine Zeile mehr, fällt sie ganz weg.
- Container-**Namen** (`name`) sind ebenfalls Platzhalter (`{t:container.v.titel} · {t:vv.phase.titel}`) — nur für
  Listen in der Oberfläche.

**Einlesen** (`core/rzstyle.als_eigene_vorlage`): geprüft werden `type`, `version` (1), mindestens ein Format mit
`container`-Liste; höchstens 8 MB, 60 Einblendungen. Gewählt wird das Format des Projekts, sonst `16:9`, sonst das erste.
Übersetzungen werden in der App-Sprache eingesetzt, `{title}` bleibt stehen und ist das neue `titel_alt` (beim Anwenden
wird daraus der Titel der Tour). Der Name kommt aus `names[<Sprache>]`, sonst `name`; ist er schon vergeben, wird
„ 2“, „ 3“ … angehängt (eine importierte Vorlage ersetzt nie eine vorhandene). Unbekannte Schlüssel werden ignoriert.

**Seit 03.11.2026** tragen die Titel-Einblendungen der eingebauten Vorlagen `max_b` (Höchstbreite in % der Bildbreite,
nur bei `groesse: "auto"`; lange Titel brechen um). Ein Leser, der `max_b` nicht kennt, zeichnet wie bisher ohne Grenze.
Lichtglas 1:1: unterwegs zwei Werte, Höhenprofil nur unterwegs (`zeit.bis` gesetzt).

**Ändern:** neue Schlüssel nur dazu, nie umdeuten; bricht etwas Bestehendes, `version` hochzählen (Leser lehnen
höhere Versionen ab).


**Werte prüfen (09.11.2026):** `core/rzstyle.animator_saeubern()` lässt von den Linien-/Laufpunkt-Werten nur gültige
durch — Farben `#hex` (3–8 Stellen), Zahlen endlich und begrenzt (`_ANIM_ZAHLEN`), Auswahlwerte als einfache Wörter,
Schalter als bool; benutzt beim Lesen, Vervollständigen und in `videovorlage_eigen_speichern`. `lesen()` lehnt
`NaN`/`Infinity` ab (`parse_constant`). Die Stil-Kachel des Video-Assistenten setzt zusätzlich nur `#hex`-Farben ins HTML.
Kaputte Strukturen melden Import und Kommandozeile als „beschädigt“ (Exit 2), statt abzubrechen. Doppelte Namen beim
Import: „ 2“, „ 3“ … hinter die gekürzte Basis (max. 60 Zeichen).
## Vorläufer im Szenen-Render (30.09.2026, v0.9.746)

- `szene._vorlaeufer(p, cfg, api, projekt_id, params, modul, zustand, is_cancelled)`: zweite Seite über
  `_seite_vorbereiten` (eigenes Chromium, gleicher Viewport/DSF → gleiche Kacheln), Probelauf im Schrittmodus, dann
  Schleife: `pos` ≥ `zustand["bild"] + VORLAEUFER_MIN_VORSPRUNG` (12), ≤ `bild + VORLAEUFER_VORSPRUNG` (300), Schritt
  `VORLAEUFER_SCHRITT` (6, `RZ_VORLAEUFER_SCHRITT`), je Halt `seek` + `_WARTE_VORLAEUFER_JS` (Idle-Grenze
  `RZ_VORLAEUFER_MS`, Standard 500 ms). `render_szene` startet ihn als Task VOR der Hauptseite, setzt `_vl["bild"]`
  je Bild und `_vl["ende"]` nach der Längenkorrektur, stoppt/erwartet ihn im `finally` (15 s). Mit Vorläufer
  `_vorwaermen` = 0 (außer `RZ_VORWAERMEN`). `RZ_VORLAEUFER=0` schaltet ab. Logzeilen: `Vorläufer bereit nach … s`,
  `Vorläufer: n Halte in … s`.
- Warum so: Tile-Proxy (`fetch_tile`) und Playwright-Route (`_install_tile_cache`) laden und speichern eine Kachel
  auch dann fertig, wenn die Karte die Anfrage abbricht — der Vorläufer muss nur Anfragen auslösen.
- Kacheldichte im Render (`__rzRenderMode.kachelStufen` ← `params.kachel_stufen` / `RZ_KACHEL_STUFEN`, liest
  `rzApplyPreviewQuality`): 0 = keine Verfeinerung nach Pixelmaßstab. Seit 16.12.2026 ohne Vorgabe
  `kachel_stufen(dsf)` = round(log2(Video ÷ Viewport)), 0…2 — **ohne Supersampling**: „Höchste Qualität“ (SS 2) holte
  vorher eine Stufe feiner, die eingebrannte Rasterschrift wurde halb so groß. Spiegel im klassischen Pfad:
  `mapstyles.raster_style(dpr=_render_dsf)` ohne `_render_ss`.
- **Vorschau = Kachelstufe des Videos (16.12.2026, Marc: „Weg 1“):** `updateAnimatorViewport` setzt
  `window.__rzKachelStufeVorschau = round(log2(Exportbreite ÷ Kartenbreite))` (0…2, Spiegel von `szene.kachel_stufen`);
  `rzTileSize` nimmt sie statt `round(log2(devicePixelRatio))`, aber nur in `animator`/`tourmap`/`reiseroute` und nicht im
  Render. Die Stufe, mit der der Stil gebaut ist, steht in `__rzKachelStufeImStil` (vor `createMap`/`applyMapStyle` geleert,
  nur Stile mit Rasterquellen setzen sie); weicht sie ab (Fenster, Exportgröße), setzt der Animator den Stil nach 600 ms neu
  (nicht während des Abspielens), Log `[kacheln] Stufe a → b`. Vorher stand die eingebrannte Schrift auf 100-%-Bildschirmen
  in der Vorschau doppelt so groß wie im Video. Wächter: `tests/test_vorschau_kachelstufe_video.py`.
- Wächter: `tests/test_vorlaeufer.py` (langsam), `tests/test_vorwaermen.py` (Rückfallweg ohne Vorläufer).

## Kartendienst-Ausfall und Zeit je Bild (30.09.2026, v0.9.745)

- **Weiche** (`core/tileproxy.py`): `fetch_tile` = Hülle um `_fetch_tile_roh`. Bild-Kachel gescheitert → Ersatz
  (`_Ersatz`-bytes, `ist_ersatz(body)`): seit v0.9.747 `_eltern_ersatz` = passender Ausschnitt der nächstgröberen
  Kachel desselben Dienstes aus dem Speicher (bis 4 Stufen, `_cache_suffix` wie beim Speichern), je Schlüssel
  gemerkt in `_ersatz_bild` (gleiche Bytes → kein Blinken); ohne Elternkachel `_LEER_ERSATZ` (1×1 durchsichtig).
  `_drossel(region)`: Semaphore je Region (`max_parallel`, `es` = 6), 5xx → neuer Versuch nach 1 s / 2 s. Früher: `_LEER_PNG`
  (1×1 durchsichtig), gemerkt in `_fehl` (Schlüssel region,z,x,y,t), `threading.Timer(NACHHOLEN_S)`
  holt EINMAL nach (ok → aus `_fehl`, `_stoerung[region].nachgeholt += 1`, Kachel im Speicher). Gelände (`terrain-aws`)
  behält 502. `stoerungen()` (Region → name „Luftbild <Land>", fehlend, nachgeholt), `stoerungen_zuruecksetzen()` leert
  Zähler UND `_fehl` (Szene ruft es vor `_install_tile_cache`). app.py-Handler: Ersatz → `Cache-Control: no-store` +
  `X-RZ-Ersatz: 1`.
- **Szene-Route** (`animator._install_tile_cache`): Antwort mit `x-rz-ersatz` → durchreichen, nie speichern
  (`stats["ersatz"]`); 429/502/503/504 nach den drei Versuchen → `_fehl_url[url]`, 20 s lang `route.abort()`;
  `stats["aus"]` Host → Adressen. Log über `szene._stats_json` (Mengen → Anzahl).
- **Hinweis**: `szene._stoerung_hinweis(page)` hängt „⚠️ Kartendienst … – n Kacheln fehlen, es geht weiter“ an die
  Fortschrittszeile (Vorwärmen je Halt, Bilder alle 10 Bilder neu berechnet), am Ende `Szene: Kartendienste mit Ausfällen`.
- **Zeit je Bild**: Summen `_z` in der Bildschleife → `Szene: Zeit je Bild … ms (springen · warten auf Karte · Bild
  greifen · schreiben)`. `_WARTE_BILD_JS` feste Pause über `RZ_BILD_RUHE_MS` (Standard 60) — nur zum Messen.
- Wächter: `tests/test_kachel_ausfall.py`.
- **Keine Abdeckung ≠ Ausfall (16.10.2026):** antwortet ein Bild-Dienst mit **404/410**, gibt es dort kein Bild (z. B.
  Luftbild Tschechien für Kacheln auf deutscher Seite innerhalb seiner bbox). `_fetch_tile_roh` liefert dann sofort
  `_KEINE_ABDECKUNG_PNG` (256×256 durchsichtig, *nicht* das 1×1 der Ersatz-Kachel) mit 200 — kein Wiederholen, kein
  `_fehl`/Nachholen, keine Störung, zählt in `_dienst_ergebnis` als Erfolg, wird gespeichert. Eine Logzeile je Region
  (`hier keine Abdeckung (404)`). Gelände-Kacheln unverändert. Wächter: `tests/test_kachel_keine_abdeckung.py`.

## Hängende Bildaufnahme im Szenen-Render: Neustart mit kleinerer Zeichenfläche (15.11.2026, v0.9.862)

Nutzer-Meldung (Windows 11, 4K, „Höchste Qualität“, H.265): bei Bild 383 von 1800 `Page.screenshot: Timeout 30000ms
exceeded`, ~3 s je Bild davor, nach 17 min war die Teildatei gelöscht. Seit 0.9.861 (`maxCanvasSize` = `RENDER_MAX_KANTE`
8192) zeichnet MapLibre bei 4K × SSAA 1,5 wirklich 5760×3240 (vorher gedeckelt auf 4096 und hochgezogen) — doppelte
Pixelzahl für Grafik und MSAA-Puffer. Das Bildschirmfoto war schon vorher 5760×3240 (Pixelfaktor der Seite).

- `core/szene.py` `_bild_haengt(e)`: Screenshot-Timeout zählt in `_browser_weg` als „Browser neu starten“ (vorhandener
  Neustart-Weg, `NEUSTARTS_MAX` = 2, Bild wird neu gegriffen). Liegt die Zeichenfläche (Kante × `_render_ss`) über
  `KANTE_NOT` (4096), setzt der Neustart `cfg._rz_kante_not`; `_seite_vorbereiten` legt dann
  `window.__rzRenderMaxKante` per Init-Script in die neue Seite.
- `ui/js/util.js` `rzRenderMaxCanvas()` nimmt `min(…, __rzRenderMaxKante)`. Der Pixelfaktor bleibt, das Bild hat also
  dieselbe Größe (ffmpeg-Pipe unverändert), nur die Karte zeichnet mit weniger Pixeln.
- Log: `Szene: Bildaufnahme hängt bei Bild … — Render-Browser wird neu gestartet, Zeichenfläche 5760 → 4096 px`.
- Test `tests/test_bild_haengt.py` (Aufnahme-Timeout simuliert, `KANTE_NOT` im Test 300; Gegenprobe ohne Erkennung rot).

## Video-Assistent merkt sich die Wahl je Projekt · Titelfeld behält den Fokus · Fenster unter Windows (14.11.2026, v0.9.862)

**Video-Assistent (`ui/js/schnellvideo.js`).** Der Assistent baute seine Wahl `w` bisher immer aus Vorschlag + globaler
„letzter Wahl“ (`schnellvideo_vorschlag().letzte`); Titel = Tourname, Look = Look der Vorlage, Linie `{}`. In einem
bestehenden Projekt zeigte er dadurch nach dem Übernehmen wieder Vorgaben, und jedes weitere Übernehmen schrieb sie
ins Projekt. Jetzt:
- `uebernehmen()` (nicht live, also „Ins Projekt übernehmen“ und „Video erstellen …“) schreibt nach Erfolg
  `va_wahl = { letzte: werteLesen(), stil: stilJetzt(), titel, unter, kicker, angepasst }` in die **Projekt-Wurzel**
  (`saveActiveProjectPatch`, sonst `session_update_project_root`). Live-Schreiben und „Abbrechen“ merken nichts.
- Beim Öffnen (`ASS && !VORL`, Projekt = aktives Projekt) liest `VW` diese Wahl: `L = {...letzte global, ...VW.letzte}`,
  Texte aus `VW`, die vom Assistenten sonst erzwungenen Schalter (Fotos, Highlights, Schluss, Logbuch, Musik,
  Übersicht) aus `L`; nach dem Aufbau setzt `stilSetzen(VW.stil)` Karte, Linie, Laufpunkt, Kamera … — dieselbe Funktion
  wie für eigene ★-Vorlagen (`eigeneSetzen` ruft sie), **ohne** Live-Schreiben.
- Grenze: Was danach im Animator von Hand geändert wurde, kennt `va_wahl` nicht; ändert man im Assistenten etwas, schreibt
  das Live-Schreiben wie bisher den ganzen Assistenten-Stand.
- Test: `test_videoassistent_projekt_wahl` (alter Code: 4 Fehler — Titel/Karte/Linie auf Anfang, zweites Übernehmen
  überschreibt).

**Titelfeld im Archiv (`modules/library/ui/module.js`).** `renderDetail()` ist jetzt eine Hülle um `_renderDetailInnen()`:
hatte ein Text-Eingabefeld der rechten Spalte (mit `id`) den Fokus, bekommt das neu gebaute Feld denselben Text, Cursor
und Fokus zurück (ohne `input`-Ereignis — sonst Endlosschleife mit dem getrimmten Speichern). Auslöser waren das
Speichern des Titels (`saveName` → `renderView()` → `renderDetail()`), nachgeladene Vorschaubilder und
`library_get_track`. Test: `test_tourtitel_tippen` (alter Code: 5 Fehler).

**Fenster unter Windows (`app.py`).** Ein maximiertes Windows-Fenster hat Position (−8, −8) und ist um den Rand größer
als der Bildschirm; das wurde beim Schließen als normale Größe gemerkt, beim Start kam ein übergroßes Fenster mittig
(oben/seitlich über dem Rand). Jetzt:
- beim Schließen: `win.native.WindowState` = Maximized (sonst Schätzung `_win_war_maximiert`) → nur
  `window.maximiert = true`, die normale Größe/Position bleibt;
- beim Start (nur Windows): `_bildschirme_logisch()` (`webview.screens`, logische Pixel), `maximiert` oder alte
  Maximiert-Werte → `maximized=True`; `_win_fenster_einpassen()` begrenzt die Größe auf den größten Bildschirm und
  übernimmt die Position nur, wenn die Titelleiste auf einem Bildschirm liegt (überstehend → zurückgeschoben, sonst mittig).
- Mac unverändert (`mac_rahmen`). Nicht auf echtem Windows geprüft (keine VM); Protokollzeile `[fenster] Windows: …`
  zeigt Bildschirme, gemerkte und genutzte Werte. Test: `test_fenster_windows`.

## Probelauf-Start im Szenen-Render: Phase statt fester 120 s (13.11.2026, v0.9.862)

Vor dem ersten Bild baut `runTimelinePreview(true)` im Schrittmodus die Kamera auf und setzt erst danach
`__rzPreviewStep.ready`. Zwei Schritte davon hängen am Netz: `_ausweichBereit` (Kacheln über `rzSichtAusweichen.demLeser`
→ `fetch`) und `_faithBuild` (`api.dem_hoehen` → `core/demsample`, wartet im Render ohne Zeitgrenze, weil die exakte Höhe
zählt). Früher wartete `core/szene.py` fest 120 s und meldete nur `{"ok": false}`.

- **`window.__rzStartPhase`** — `{was: "start" | "ausweichen" (teil, kacheln, fertig, fehler) | "gelaendehoehen" (punkte) |
  "kamera" (fertig, punkte, hoehenFest) | "fertig"}`, gesetzt an den Wartestellen in `modules/animator/ui/module.js`.
- **`_warte_probelauf(page, is_cancelled, melden)`** (`core/szene.py`, alle vier Render-Wege) — bricht erst ab, wenn sich
  die Phase `PROBELAUF_STILL_S` (180 s) lang nicht ändert oder insgesamt `PROBELAUF_MAX_S` (1200 s) um sind; Fortschritt
  und Protokoll alle 20 s mit der Phase in Worten (`_probelauf_text`, i18n `szene.start_*`, `szene.err_probelauf`).
- `dem_hoehen` ist ein synchroner Brückenaufruf und blockiert die Playwright-Schleife, solange er läuft — die Phase
  ändert sich danach, darum zählt der Stillstand nicht während des Aufrufs (Test C in `tests/test_probelauf_start.py`).
- `demLeser.laden(punkte, fortschritt)` — `fetch` je Kachel mit 20-s-Zeitgrenze (AbortController), zählt Fehler.
- Protokoll „Szene: Grafik im Render-Browser: …“ (UNMASKED_RENDERER) nach dem App-Start, „dem_hoehen: n/m Punkte … in
  x s“ in `app.py`, wenn langsam (> 5 s) oder lückenhaft.

## Render-Browser stirbt — Neustart und Fortsetzen (16.10.2026)

- **Anlass:** Windows-Log, `Page.evaluate: Connection closed while reading from the driver` bei Bild 213/1050 — der
  Playwright-Treiber (node) war weg, die Teildatei wurde gelöscht.
- **`render_szene`** hält Treiber, Seite und Vorläufer als „Sitzung“ (`sitz`, `_sitzung_starten(melden)` /
  `_sitzung_beenden()`; Playwright per `async_playwright().start()`/`p.stop()` statt `async with`). Die Bildschleife ist
  eine `while`-Schleife; ein Fehler, den `_browser_weg(e)` als „Treiber/Browser weg“ erkennt (`_WEG_MUSTER`), führt zu:
  Log `Render-Browser weg bei Bild … — Treiber: … · Arbeitsspeicher …`, neue Sitzung, weiter beim selben Bild
  (war es schon geschrieben, beim nächsten). Höchstens `NEUSTARTS_MAX` (2) Mal, danach wie bisher Abbruch.
  ffmpeg (`FrameMuxer`) läuft die ganze Zeit weiter. Fortschritt: `szene.neustart`. Das erste Bild nach dem Neustart
  bekommt die Schwarz-Prüfung wie die ersten drei Bilder.
- **Warum nahtlos:** jedes Bild entsteht per `__rzPreviewStep.seek(t)` aus seiner Zeit, nicht aus dem Bild davor.
- **Diagnose:** `_treiber_ende(cm)` liest den Ausstiegscode des Treiber-Prozesses
  (`cm._connection._transport._proc`) und deutet Windows-NTSTATUS (`_WIN_CODES`) bzw. POSIX-Signale.
  `core/logger.arbeitsspeicher_label()` (Windows `GlobalMemoryStatusEx`, macOS `vm_stat`, Linux `/proc/meminfo`) steht
  am Render-Anfang (`Szene: Arbeitsspeicher …`) und in der Neustart-Zeile.
- Wächter: `tests/test_render_neustart.py` (langsam; beendet den Treiber per `kill()` mitten im Render, vergleicht mit
  einem ungestörten Lauf).

## Schnell-Video-Bildschirm und Startbild im Render-Fortschritt (30.09.2026, v0.9.744)

- **`buehne(titel)`** (`ui/js/schnellvideo.js`): fester Layer `#sv-buehne` (z-index 900 < Modale 1000) mit
  `schritt/fortschritt/startbild/livebild/fertig/fehler/zu`. „Video rendern" im Dialog: Dialog zu, Bühne auf,
  `schnellvideo_anlegen` direkt (kein rzWarten-Modal), Projekt öffnen wie bisher (unsichtbar dahinter), nach
  `__rzSchnellBereit` + 1,5 s `__rzKartenBild()` als Startbild, `__rzSchnellKamera`, `__rzSchnellRender({…, buehne: true})`.
- **`buehneVerfolgen(B, name)`**: pollt `animator_status` (500 ms); bis `running` einmal wahr war, wird der Stand
  ignoriert (alter Render), nach 20 s ohne Start → Fehler. Fertig: `serve_media` → `<video>`, Speichern
  (`pick_save_path` + `datei_speichern_unter`), Teilen (`datei_teilen`), „Im Animator öffnen" (Bühne zu),
  „Schließen" (Bühne zu, `switchMod("library")`). Abbrechen → `animator_cancel`.
- **Startbild im Animator-Fortschritt**: `_kartenBild()` (module.js, `window.__rzKartenBild`) liest das Canvas im
  `render`-Ereignis (ohne preserveDrawingBuffer), `triggerRepaint`, 1,5 s Grenze. Der Render-Klick holt es als
  Allererstes; `#anim-preview.ist-startbild` (gedimmt), `#anim-preview-placeholder.ueber-bild` zeigt `s.status`,
  bis `preview_b64` kommt. Gilt für Animator und Tour-Map.
- Wächter: `tests/test_schnellvideo.py` Abschnitt I (Render-Status nachgespielt über eine Proxy-Hülle um
  `pywebview.api`).

## Spur glätten, Pfeilrichtung, Folgepunkt, Verfolgerkamera (29.09.2026, v0.9.741)

- **Spur glätten** `spur_glaetten_m` (Projekt/Regler `#anim-spur-glatt`): `drawPreview` hält die Rohspur in
  `_spurRoh`, `currentCoords = _spurAnwenden(roh)` (`rzSpurGlaetten`, util.js: Gauß über die Strecke, σ = m/2,
  Fenster je Punkt symmetrisch auf den Abstand zu Start/Ende gekürzt → Enden exakt, Punktzahl gleich). `_spurNeu`
  zieht Linie, Ghost, Laufpunkt nach. Klassischer Render: `animator.spur_glaetten` in `_punkte_verteilen` (Wrapper um
  `_punkte_verteilen_roh`). Bei Reisen (`_reiseGilt`) aus.
- **Pfeilrichtung aus dem Rückblick** (30.09.2026, v0.9.748) `kursRueckblickAn(coords, f, meter)` (util.js): Peilung vom
  Punkt `meter` zurück (entlang der Strecke, Streckenlängen je coords-Liste im WeakMap-Cache, Binärsuche) zur
  Position am gebrochenen Index; am Anfang vorwärts. Aktiv, wenn `marker_dot_rueckblick_m` > 0 (Schnell-Video: ¾ der
  Spur-Glättung). Klassischer Render ohne Spiegel (nur Alpha-Export).
- **Pfeilrichtung** `kursReihe`/`kursGlattAn` (util.js): `kursAusSpur` je Punkt, abgewickelt, Gauß über die
  Strecke (σ = Ruhe-Basis bzw. `marker_dot_glatt_m`), Abfrage am gebrochenen Index; Cache je coords-Liste (WeakMap).
  Render-Spiegel: `__rzKurs` (Cache) + `__rzKursRoh`, `KURS_SIGMA_M`.
- **Folgepunkt** `_folgePunkt(frac)`: Schwarm-Fokus, sonst `coordBeiFrac(_kameraBahn(), frac)`; `_kameraBahn` =
  `rzSpurGlaetten(currentCoords, camera_follow_glatt_m)` (Cache). Genutzt von Probelauf, `_faithBuild`
  (jetzt über `trackFracAusAnkerHaupt(a)` statt linear über den Index) und `scrubPreview`. Klassischer Render
  kennt `camera_follow_glatt_m` nicht (nur Alpha-Export läuft noch klassisch).
- **Verfolgerkamera** `_kursKeyframes(opts)` / `window.__rzSchnellKamera()`: Richtung aus `kursGlattAn(co, frac,
  fenster, 3)` (fenster = lenM/15, 250–1500 m) an N = 8/s Stellen, abgewickelt, Gauß über die Zeit (σ 1,5 s),
  Douglas-Peucker (1,5°, ≤ 2,5 s) → Richtungs-Keyframes im Track-Abschnitt (Anker 0…1) ersetzen. Das Schnell-Video
  ruft es nach `__rzSchnellBereit` (+1,5 s) auf, auch bei „Im Animator öffnen".
- **Kein Refit im Lauf:** die ResizeObserver (Viewport, Zeitleiste) rufen `fitTrackPreview` nicht, solange
  `_previewRaf` oder `__rzStepMode` gesetzt ist — vorher landete die Gesamtsicht zeitversetzt zwischen zwei Bildern.
- **Prüfstand:** `window.__rzDotZuletzt` (Lage + Richtung des Laufpunkts), `window.__rzKursKeyframes`.
  Wächter: `tests/test_schnellvideo.py` (H), `tests/test_schnellvideo_ruhe.py` (Szene Bild für Bild gemessen).
- **Punkte-Regler (30.09.2026, v0.9.743):** `_punkteZiel(n)` (bis 800 der Reglerwert direkt, darüber anteilig) und
  `_punkteReduziert(roh)` — gleiche Punktzahl, behaltene Punkte (`round(k·step)`) an ihrem Index, gerade Verbindungen
  dazwischen. `_spurAnwenden(roh)` = glätten(reduzieren(roh)); `applyPointCountToPreview` → `_spurNeu()`. `_spurRoh`
  ist oben bei `_previewRaf` deklariert (die Modul-Funktion ist asynchron; ein `var … = null` weiter unten setzte
  die Rohspur nach `drawPreview` zurück). Bei Reisen (`_reiseGilt`) keine Wirkung. Prüfstand `window.__rzSpurStand()`,
  `window.__rzPunkteReduziert`. Wächter `tests/test_punkte_regler.py`.

## Gemeinsame Szene: Render = Vorschau in Videogröße — `core/szene.py` (06.09.2026)

**Warum.** Bis 06.09.2026 gab es die Szene zweimal: die Vorschau in
`modules/animator/ui/module.js` und eine aus Python erzeugte Render-Seite
(`core/animator.py`, `_make_html`). Jede Abweichung zwischen Vorschau und Video
(Liniendicke, Strichelung, Luftbild-Rampe, Schildgrößen, Kamera) kam daher, und
die Spiegelregel „beide pflegen" behandelte nur das Symptom. Marc: „ich will 1:1
das in der vorschau, wie im fertigen video".

**Wie.** `render_szene(cfg, api, projekt_id, …)`:
1. kopfloses Chromium (dieselben Flags wie bisher). Fenster in CSS-px GENAU so
   groß wie der Vorschau-Viewport der App zum Zeitpunkt des Klicks
   (`params.szene_vorschau_w/h`), `device_scale_factor = Video / Vorschau × SSAA`
   (4K bei 896 px Vorschau: 4,29 × 1,25). Das Video ist damit wörtlich die
   Vorschau in hoher Auflösung: keine Zoom-Umrechnung, kein Größenfaktor für
   Linien/Schilder/Beschriftungen — alles, was die Vorschau relativ zu ihrer
   Breite zeigt, zeigt das Video relativ zu seiner. (Erster Wurf mit „Fenster =
   Video in CSS-px" lag eine Zoomstufe daneben und zeichnete Schilder/Linien
   relativ kleiner — Keyframes, static_zoom und manuelle Kamera sind im
   Vorschau-Zoom gespeichert.) Der Screenshot läuft wie bisher über
   `animator._grab_frame` (SSAA-Downscale auf exakt `cfg.width×cfg.height`).
   **Folge, die man kennen muss:** alles, was die Vorschau in CSS-px zeichnet
   und NICHT über k skaliert (Schild-icon-size am Vorschau-Zoom, Foto-Pins,
   Pfeil-icon-size), hat im Video denselben Bildanteil wie in der Vorschau —
   und der hängt von der Breite des Vorschau-Viewports ab (Schilder ∝ Breite^−0,81,
   weil die Größenkurve nur mit 4,8^(1/12) je Zoomstufe wächst). Das war beim
   alten Render genauso (render_scale = 1920/Vorschaubreite, dazu noch ein
   Faktor (1920/Breite)^0,19 obendrauf, weshalb alte 4K-Videos die Schilder etwa
   20 % größer zeigten als die Vorschau — Marc wollte ausdrücklich die Vorschau).
   Normierung auf eine Referenzbreite (offen).
2. `ui/index.html` laden — die ganze App mit allen Modulen. Brücke
   `window.pywebview.api` → `rzBridge` → laufende `app.Api`. Schreibende
   Aufrufe (`_SCHREIBEND`, z. B. settings_set, projekt_*, library_set_*, cloud_*)
   antworten stumm `{ok:true}`; native Dialoge sind stumm.
3. Init-Script setzt `window.__rzRenderMode = {w,h,fps,width,height,blur,zoomShift:0}`,
   `__rzStepMode`, `__rzStarsManual`, `__rzRightsAck`, `__rzKeinPmBoot` und
   `body.rz-render-mode` (CSS: nur `#anim-viewport` sichtbar, fixed bei 0/0,
   Bedienelemente/Toasts/Modale/Badges aus; Karten-Canvas-Blur = „Karte glätten"
   wie im klassischen Render).
4. Archiv → Projekte-Reiter → `rzProjektOeffnen(pid)` (derselbe Weg wie ein Klick
   im Archiv, inkl. Kompositionen/Schwarm). Warten auf `window.__rzAnimBereit()`:
   Karte, Stil, Kacheln, Track, keine offene Übergabe, kein Lade-Modal, Fit-Zoom.
5. `window.__rzPreviewRun()` startet den Probelauf im **Schrittmodus**: dieselbe
   `step`-Schleife wie in der App, aber ohne rAF/Uhr; `window.__rzPreviewStep.seek(tSek)`
   setzt Bild n (Kamera, Track, Schwarm, Schilder, Overlays, Diagramme, Sterne).
   Die ruhige Kamera baut ihre Stützstellen vorher fertig (`ready`).
6. Je Bild: `seek` → warten (Karte idle, Kacheln, ein rAF + 60 ms) → Screenshot
   (`_grab_frame`, inkl. SSAA-Downscale) → `FrameMuxer` (ffmpeg wie bisher, alle
   Codecs). `render_szene_frame` liefert ein Einzelbild zur Videozeit
   (`snapshot_time_s`, „Aktuellen Frame als Bild").

**Umschalter (bis 0.9.751).** `app.py` Worker: Szene, wenn `params.szene_projekt_id` da ist,
sonst oder mit `RZ_RENDER_KLASSISCH=1` der alte Generator; Alpha lief klassisch.
**Seit 0.9.752 gibt es nur noch die Szene** — auch für Alpha, Standbild und Einzelbild
(Kapitel „Einblendungen als Container — eine Render-Pipeline“).

**Touren-Laden einer Komposition (07.09.2026).** `animator_load_gpx` hat einen
Ergebnis-Cache (`Api._GPX_CACHE`, Schlüssel Pfad+Größe+mtime, JSON-Kopie je
Aufruf, 300 Einträge); `animator_load_gpx_viele(paths)` parst bis zu 6 Dateien
parallel (ThreadPoolExecutor). `_animLoadToursInner` holt ab 3 Touren alles in
einem Aufruf (`_vorrat`) und fällt bei Fehlern auf Einzelaufrufe zurück. Anlass:
Schwarm-Standbild (79 Touren) brauchte 46 s, davon der Großteil 79 Brückenaufrufe.

**Reise-Komposition (07.09.2026, Befund).** `ablauf: "reise"` = Touren nacheinander.
Die Vorschau lädt die weiteren Touren als `_extraTours` (stehende, farbige Linien)
und animiert nur den Haupt-Track; der alte Generator (`core/animator.py`,
`cfg.tracks` ≥ 2, `tracks_ablauf != "schwarm"`) spielt die Touren nacheinander mit
van-Wijk-Kinoflug. Der Worker schickte Reise-Renders deshalb klassisch
(`_reise` in `animator_start_render`). **Erledigt am 09.09.2026:** die Vorschau spielt
die Etappenfolge seit dem 08.09. ab, die Ausnahme ist gefallen, der Render geht über die
Szene. Beim Entfernen kam der Fehler zum Vorschein, den die Ausnahme verdeckt hatte —
siehe „Die Vorschau bestimmt die Länge" unten.

**Tour-Map und Reiseroute (07.09.2026).** Die UI schickt zusätzlich
`params.szene_modul` (`_MODKEY`: `animator` | `reiseroute` | `tourmap`), und
`_seite_vorbereiten(…, modul=…)` öffnet das Projekt über
`rzProjektOeffnen(pid, modul)` direkt in diesem Modul (Rückfall: `switchMod`,
wenn `activeMod` danach nicht passt — dann wird `__rzAnimBereit` erneut
abgewartet). Die Bereitschaft (`__rzAnimBereit`) meldet in der Reiseroute
zusätzlich `route`: erst wahr, wenn das Routen-GPX geladen ist
(`currentGpx === route_gpx_path`, oder `_rrGpxRestored` nach
`_routeRestoreGpx`, oder kein Routen-Pfad hinterlegt) — sonst rendert die Szene
den Wander-Track statt der Route, weil das Projekt zuerst die Hike-Session lädt.
`render_szene_still` (Tour-Map, `still_frame`) macht keinen Probelauf: Modul
`tourmap` öffnen, zweimal `_WARTE_BILD_JS` + 400 ms (Kamerahöhe mit Gelände),
ein `_grab_frame` als PNG nach `cfg.output_path`. Dauer ≈ 10 s. Gefunden dabei:
`line-dasharray` rechnet in Liniendicken, der 2,2× breitere Schatten hatte 2,2×
längere Striche und stand in den Lücken der Hauptlinie als schwarze Stücke —
jetzt skaliert `dasharrayFor(widthPx)` (Vorschau) bzw.
`_dasharray_mapbox(…, faktor)` (klassischer Renderer) das Muster auf die
Pixel-Länge der Hauptlinie.

**Render-Tempo (gemessen 07.09.2026, Schorfheide, `probe/speed_probe.py`).** 1080p
≈ 560 ms/Bild: Seek 4 ms, Warten auf `idle` ≈ 500 ms, Screenshot ≈ 50 ms
(CDP `Page.captureScreenshot` mit `optimizeForSpeed` wären 15 ms, bringt aber ohne
SSAA-Downscale nichts Belastbares). Das Warten war die 300-ms-Paint-Transition des
Stils (`stylesheet.transition`, MapLibre-Standard): jeder Bildschritt setzt
Paint-Eigenschaften (Fortschritt/Verlauf, Laufpunkt), und solange ein Übergang
läuft, ist `map.loaded()` falsch — `idle` kam erst nach ~300 ms. Nicht die
Ursache waren (alles gemessen): Symbol-Überblendung allein (`_fadeDuration` 0
brachte 0 ms), die Kachel-Abfangung (ohne Route gleich schnell), Kachelzahl
(1,8 Anfragen je Bild). Im Render-Modus setzt `rzScaleMapLabels` deshalb
`map.style.stylesheet.transition = {duration: 0, delay: 0}` und
`map._fadeDuration = 0` (wie `raster-fade-duration 0`). Ergebnis mit Transition 0:
1080p 153 ms/Bild, 4K 336 ms — **aber** Transition 0 (und 60 ms) ließ auf Gelände-Stilen
beim Zoomen Rasterkacheln ungezeichnet (Fuji, Teide: WYS mean_diff 22/17). Deshalb bleibt
die Paint-Transition im Render-Modus bei 300 ms (`transMs` in `__rzRenderMode`,
Env `RZ_TRANS_MS` zum Messen); Symbol-Überblendung, Raster-Fade und Globus-Uhr bleiben.
Noch offen.
Die restlichen Aussetzer (~750 ms, jedes dritte Bild, ohne Kachel-Anfrage) waren
die Globus-Projektion: `style.projection.hasTransition()` ist 0,7 s nach jeder
Fehlermessung wahr, die Korrektur gleicht sich über 0,5 s an (Vendor-Patch
`globeerr`: im Render-Modus 0 — der Endzustand ist derselbe, der Render wartet
ohnehin auf `idle`). Diagnose-Kette: `RZ_SPEED_VAR=diag|diag2|diag3|diag4` in
`probe/speed_probe.py` (idle-Latenz → hasTransitions → Ebenen/Licht → Quellen/
Projektion).

**Bildgröße.** `_grab_frame` prüft seit 07.09.2026 die Größe des Screenshots und
skaliert auf exakt `cfg.width×cfg.height`, wenn Chromium anders rundet
(Vorschau 1000×562 × DSF 1,92 → 1920×1079: libx265 „Picture height must be an
integer multiple of the chroma subsampling", Abbruch bei Bild 12; gefunden mit
dem Reiseroute-Prüfstand im 1400×900-Fenster). Bei SSAA > 1 lief der Downscale
ohnehin immer.

**Routing ohne Mapbox (07.09.2026, Marc: „generell alles ohne mapbox").** `core/route.py`
`route_geometry(pts, profile, token, provider)` ist der eine Umschalter: Kette
`osrm → valhalla` (driving) bzw. `valhalla → osrm` (walking/cycling), `mapbox` nur
angehängt, wenn ein Token da ist (oder vorn bei `provider="mapbox"`). OSRM-Demo
(`router.project-osrm.org`) kennt nur das Auto-Profil (bike/foot liefern dort
dasselbe wie driving — deshalb für Fuß/Rad zuerst Valhalla); Valhalla
(`valhalla1.openstreetmap.de`, FOSSGIS) begrenzt pedestrian auf 100 km, bicycle
auf 150 km (Fehlercode 154 → `zu_weit` → nächster Anbieter), Antwort als
Polyline-6 (`_decode_polyline`). Map-Matching: `_match_chunk` (≤100 Punkte,
Überlappung 2) Valhalla `trace_route` (map_snap, search_radius) → OSRM `match`
(Straßennetz) → Mapbox. `road_route`/`directions_geometry`/`map_match` behalten
ihre Signatur (`token` jetzt optional) und liefern `provider` mit. Beide Dienste
sind Fair-Use-Demo-Server: je Klick eine Anfrage, kein Batch. Credits im
Über-Dialog (OSRM BSD-2, Valhalla MIT, Photon Apache-2, Nominatim GPL-2, ODbL).

**Archiv-Vorschaubilder ohne Token (07.09.2026).** `library.map_thumb_render_free`
setzt Sentinel-2-cloudless-Kacheln (EOX WMTS, z ≤ 13, `_thumb_zoom_for` = größte
Stufe, bei der die Strecke mit 12 % Rand in 720×400 passt) mit Pillow zusammen und
zeichnet Schatten + Linie + Start/Ziel-Punkte; `map_thumb_fetch` ruft das zuerst,
Mapbox Static nur als Rückfall mit Token. `library_map_thumbs_start` hat keine
Token-Sperre mehr. Reverse-Geocoding `resolve_provider("auto")` = photon.

**Reiseroute-Ortssuche (07.09.2026).** `route_geocode(query, limit, bias)` fragt
zuerst `route.geocode_photon` (photon.komoot.io, `lang` = App-Sprache, optional
`lon/lat`-Bias = anderer aufgelöster Wegpunkt), Mapbox v5 (`route.geocode`) nur
als Rückfall — oder zuerst, wenn `geocode_provider = "mapbox"` UND Token. Grund:
Mapbox kennt Exonyme nicht („Teneriffa" → Teneriffe/Queensland, „Tenerife" →
Kolumbien), Photon liefert die Insel und deutsche Labels. Ergebnis trägt `provider`.

**Modulwechsel und `bindSetting`-Registry.** Animator, Reiseroute und Tour-Map
binden dieselben Element-IDs an verschiedene Sektionen. Die Registry ersetzt
seit 07.09.2026 nach `elementId` allein — vorher blieb der Eintrag des vorigen
Moduls stehen, und `rebindAllSettings()` (aus `_applySessionState`) schrieb
dessen Werte in die Schalter des neuen Moduls (Beschriftungs-Schalter nach
Animator → Tour-Map falsch; `probe/label_switch.py` prüft das).

**Schwarm über dem Gelände auch in der Vorschau.** Weil die Vorschau das Video
ist, zeichnet `_swPrevBauen` den Schwarm bei Gelände + MapLibre über
`rzLine3d.create("swarm-prev-3d")` (`_sw3dSoll()`, gleiche Bedingung wie
`SCHWARM_3D` im alten Render); `_animSchwarmPreviewAdvance` setzt dann nur
`setCounts` (Segmente je Tour), die drapierte `swarm-prev-lines`-Quelle bleibt
leer. Höhen: `sourcedata`(mapbox-dem) setzt ein Dirty-Flag, `idle` ruft
`refreshElevation()`. `applyTerrain` baut die Schwarm-Ebenen neu, wenn 3D ↔
drapiert wechseln muss. `window.__rzNo3d = true` (Prüfstand) erzwingt drapiert.
Im Render-Modus je Tour bis zu 1500 statt 150 Vorschau-Punkte. `rz-line3d.js`
wird jetzt in `ui/index.html` geladen.

**Gelände-Kachelnähte — gelöst durch zwei Vendor-Patches (06.09.2026 abends).** Marc sah
einen flimmernden Strich entlang der Kachelnähte (Vorschau = Video; in alten Videos genauso).
Diagnose mit `scratchpad/probe/seam_static.py` (dieselbe Zeit dreimal anfahren, ±0,1 ms =
Sub-Pixel-Kamerawackeln, Wechselpixel ohne Track zählen): exakt gleiche Kamera 0, mit
Wackeln 421 (Schorfheide 11 s); ohne Schürzen 12. Die **Schürzen** (senkrechte Wände an
jeder Kachelkante, MapLibre "skirts") kämpfen entlang der gemeinsamen Kante mit der
Oberfläche der Nachbarkachel um die Tiefe, auch zwischen gleich hohen Nachbarn (klassisches
Z-Fighting). Ohne Schürzen entstehen aber Lücken an Silhouetten (Teide) und an
Zoomstufen-Grenzen, weil dort die Kantenhöhen nicht übereinstimmen (feine Kachel tastet ihr
eigenes DEM ab, grobe Nachbarkachel ihr gröberes).
Gemessen ohne Erfolg: meshSize 32/64/252 (256 reißt: (h+1)²+6(h+1) Eckpunkte in
Uint16-Indizes, 67 591 > 65 535), qualityFactor, RTT-Pool, Überhöhung, einheitliche
Zoomstufe (`calculateTileZoom`; Steilgelände braucht dann hunderte Kacheln), Schürzen-
Oberkante absenken (schlechter), Tiefen-Offset allein (nur −60 %), Mosaik-Bild (Marcs
Idee: hilft den Farben, nicht der Geometrie), MapLibre 5.8.0 (identisch). MapLibre ≥ 6.0
hat nur `terrainSkirtLength: 'none'` (PR #7523), kein Stitching.
Lösung (`ui/vendor/maplibre-gl.js`):
1. `/* rz-patch stitch */`: je Kachel und Kante (S/N/W/O) die ECHTE gerenderte
   Nachbarkachel als Höhenquelle. `rzStitch(terrain, tile, tileMap)` sucht je Kante den
   Nachbarn gleicher Stufe (nichts zu tun), sonst die gröbere Nachbarkachel (Delta 1–3);
   für deren Kante rechnet es auf der CPU die Höhen der 129 eigenen Randpunkte aus
   (`terrain.getElevation(nachbar, x, y)` = dieselbe DEM und dieselbe bilineare Abtastung
   wie das Netz des Nachbarn, linear zwischen dessen Stützpunkten im Abstand 64·2^Delta) und
   legt sie als `Float32Array(516)` am Tile ab (Cache-Signatur: Deltas, Nachbar-Keys,
   Überhöhung — neu nur bei Kachelwechsel). Uniforms: `u_rz_edge` (Delta je Kante, −1 = gar
   kein Nachbar gerendert) und `u_rz_h4[129]` (vec4-Array, eigener Setter mit
   `gl.uniform4fv`). Im Vertex-Shader (`rz_ele`, terrain/terrainDepth/terrainCoords) liest
   ein Randvertex auf einer Kante mit Delta > 0 nur noch `u_rz_h4[j/4][j%4]`, j = Kante·129 +
   Position/64. Warum nicht Sampler im Shader (v2, 06.09. 21 Uhr): vier Nachbar-DEM-Texturen
   im Vertex-Shader kosteten auf Software-WebGL (kopfloser Prüfstand ohne GPU, schwache
   Rechner) das Vierfache je Bild (1,1 s → 4,8 s je 20 Bilder) und ließen den Deploy-Gate
   (selftest_deep) in Klick-Timeouts laufen; das Uniform-Array ist so schnell wie ohne Patch.
   Warum nicht die Elternkachel (v1-Idee): deren DEM ist meist nicht geladen, MapLibre weicht
   auf eine grobe Ahnenkachel aus → 900 m Versatz, Wände. Prüfstand-Schalter
   `window.__rzNoStitch = true`.
2. `/* rz-patch skirtoffset */`: Netz in Segmente (Gitter, Schürzen S/N/W/O); im Farb-Pass
   wird das Gitter normal gezeichnet und die Schürze einer Kante NUR, wenn dort gar kein
   Nachbar ist (Delta −1), mit `polygonOffset(2,16)`. Prüfstand-Schalter
   `window.__rzSkirtMode` (`edges`|`all`|`none`) und `window.__rzSkirtOffset` ([f,u]).
3. `/* rz-patch skirts */`: Gelände-Option `skirts:false` (Schürzen ganz weg; Prüfstand).
4. `/* rz-patch globeerr */` (07.09.2026, Render-Tempo): die Globus-Projektion gleicht ihre
   Fehlerkorrektur über 0,5 s Wanduhr an und meldet 0,7 s lang „Übergang" — die Szene
   wartete deshalb jedes dritte Bild ~750 ms auf `idle`. Im Render-Modus läuft der
   Angleich jetzt auf der **Video-Uhr** (`window.__rzRenderClock`, in `__rzPreviewStep.seek`
   je Bild auf t gesetzt): 0,5 s Video = 15 Bilder, gleichmäßig wie live, und
   `hasTransition` ist 0 (kein Warten). Erster Wurf „sofort springen" (Faktor 1e-6)
   brachte Wackeln (Halte-Wechsel Median 42 px statt 1) und eine Bilddifferenz zum
   Einzelbild (Teide mean_diff 24 statt 5), weil jede neue Messung die Projektion
   ruckartig verzog. `render_szene_frame` stellt die Uhr nach dem Seek um +1 s vor,
   damit die Korrektur wie im laufenden Video ankommt.
5. `/* rz-patch terrainpr */` (08.09.2026, Marc: „Kacheln flackern" bei Vorschau-Qualität
   «schnell»): `schnell` gibt MapLibre `pixelRatio: 1`, aber `terrain.ts` legt Tiefen- und
   Koordinaten-Framebuffer mit `painter.width / devicePixelRatio` an und liest
   `pointCoordinate`/`depthAtPoint` ebenso — auf Retina also halb so groß wie die Leinwand
   (upstream maplibre/maplibre-gl-js#5602, offen). Folge: Kacheln fielen je Bild schwarz aus
   (30-fps-Aufnahme Masca: 72 Blöcke in 8 von 360 Bildern). Jetzt an allen fünf Stellen
   `painter.pixelRatio`. Wächter: `tests/test_vendor_patches.py`.
6. `/* rz-patch lodhyst */` (08.09.2026, Marc: „flackert immer noch, egal in welcher Qualität"):
   Mit Gelände (`allowVariableZoom`) rechnet `coveringTiles` je Kachelknoten eine
   kontinuierliche Detailstufe aus dem Kamera-Abstand (`calculateTileZoom`) und rundet sie
   ab. An der Stufengrenze kippte das von Bild zu Bild: Probelauf-Zähler «Kachelmengen-Wechsel
   / davon A-B-A» (module.js `_plTrack`, Beispiele als `[probelauf-aba]`-Zeilen) zeigten je
   Lauf 13 Sentinel- und 7 DEM-Mengen, die für EIN Bild eine gröbere Kachel (z12 neben den
   z13-Kindern, DEM z9) aufnahmen und wieder verloren — die wird im RTT über die Kinder
   gezeichnet = unscharfer Blitzer; DEM-Kachel = schwarzer Keil. Fix `rzLodHyst(e,i,l,T,M)`:
   je Kachelknoten (Schlüssel tileSize:z/x/y, Zustand `terrain.__rzLod`, sonst am Transform)
   wechselt die gerundete Stufe erst, wenn der kontinuierliche Wert die Grenze um
   `window.__rzLodHyst` (Standard 0,2) überschritten hat; `window.__rzNoLodHyst = true`
   schaltet ab (Prüfstand). Alle 300 Aufrufe werden 150 Aufrufe alte Einträge verworfen.
   **Korrektur 09.09.2026 (`rz-patch lodhyst2`)** — Marc sah dreimal eine „seltsame Auflösung":
   Straßen dick und treppig, Luftbild grob, Beschriftungen groß; Gelände aus/an machte es scharf.
   Die `[gelände]`-Spur zeigte bei Zoom 10,67 nur DEM-Kacheln bis z8, nichts lud. Grund: die
   Hysterese verglich den kontinuierlichen Wert nur mit der Grenze der NEUEN Stufe und hielt
   sonst die ALTE — nach einem Zoomsprung (7,6 → 10,7 am Flugbeginn) also z8 statt z10, und
   das dauerhaft, weil der Wert nahe der Grenze blieb. Jetzt wird nur gehalten, wenn alte und
   neue Stufe benachbart sind (`1===Math.abs(F-p.z)`). Fangriemen: `_gelaendePruefen` in
   module.js (nach jeder Fahrt/Ruhe) leert `terrain.__rzLod`, lädt die DEM-Quelle neu und gibt
   die RTT frei, wenn die beste sichtbare DEM-Stufe unter floor(Zoom)−1 liegt und nichts lädt.
   **Seit 19.10.2026** kein `sc.reload()` mehr (lud alle geladenen Kacheln neu und ließ die
   fehlerhaften aus): `_demFehlerNachladen(sc)` lädt nur `errored`-Kacheln per `_reloadTile` neu —
   bei jeder Prüfung, nicht nur bei „hängt“ (wie das Video vor jedem Bild). Grenzen in
   `map.__rzDemNachladen`: 3 je Kachel, 32 Kacheln und eine Runde je Aufruf, 30 Runden je Karte
   und 5 min. Unter Mapbox nichts. Video, Standbild (`render_szene_still`) und Einzelbild
   (`render_szene_frame`) laden über dieselbe Funktion `szene._gelaende_nachladen` →
   `_DEM_NACHLADEN_JS` (Standbild/Einzelbild je Warte-Durchgang 2 Runden). Tests:
   `scripts/selftest_dem_nachladen.py` (Szenarien G/H über die echten Render-Funktionen),
   `tests/test_gelaende_vorschau_nachladen.py` (Vorschau, Fehler per `page.route`).
   Schlüssel = tileSize + Rundungsart (r/f) + maxzoom_minzoom + z/x/y — NICHT nur tileSize:
   Höhenmodell (floor) und Sentinel (round) teilen die Kachelgröße und überschrieben sich
   abwechselnd, die Geländestufe kippte 13↔14, eine z13-Geländekachel ohne geladenes DEM lag
   flach auf Meereshöhe → schwarzes Band hinter der Kammlinie / schwarze Raute (08.09. später).
   Messung (30-fps-Bildschirmaufnahme, `scratchpad flicker/blocks.py`, Masca-Intro):
   «schnell» 136 → 0 Flacker-Blöcke (zweimal), stehende Kamera vorher wie nachher 0.
7. `/* rz-patch terraincover */` (08.09.2026, Marc: 3.png + Bildschirmaufnahme 08:22, „beim
   langsamen Durchklicken ist die Kachel da"): Gelände-Zweig von
   `SourceCache._updateCoveredAndRetainedTiles`. Fehlt von vier Kindkacheln EINE (neu am Bildrand,
   noch nicht geladen), nimmt MapLibre die Elternkachel und löscht die drei geladenen Kinder aus
   der Zeichenmenge (`for(e in t) t[e].isChildOf(parent) && delete t[e]`) → grobe Fläche für ein
   Bild (olive = Sentinel-Eltern im RTT). Dazu `findLoadedParent` über `_loadedParentTiles`, der
   erst am Ende von `update()` erneuert wird → veraltet, ein Bild lang gar keine Kachel (Blue
   Marble scheint durch = dunkelblau/schwarz). Patch: geladene Kinder bleiben in der Zeichenmenge
   (Stencil regelt die Überlappung wie ohne Gelände), Elternsuche direkt über `_getLoadedTile`.
   Schalter `window.__rzNoTerrainCover = true` = Original. Messung Bildschirmaufnahme 30 fps
   (ffmpeg avfoundation, `scratchpad flicker/blocks.py`, ganzer Masca-Probelauf): 89 Blöcke in
   7 Bildern → 3 bzw. 1 Einzelblöcke; kopflos über die echte Brücke 3 harmlose Rücksprünge.
   Diagnoseweg, der den Fall gefunden hat: Probelauf-Zähler `Kachelmengen-Wechsel / A-B-A` +
   `[probelauf-aba]`-Beispiele (B-A = nur im Ausreißer-Bild vorhanden) → in den NORMALEN Bildern
   stand die z14-Elternkachel, nur im Ausreißer die geladenen z15-Kinder → Ursache liegt nach der
   Kachelwahl, in der Verdeckungslogik.
8. `/* rz-patch aabbmargin */` (08.09.2026 Mittag): `getTileAABB` (Mercator-Provider) baut die
   Hüllbox fürs Frustum-Culling aus `terrain.getMinMaxElevation(tile)`: ohne DEM flach auf
   `transform.elevation` (bei uns 0), und beim Eintreffen des eigenen DEM springt die Spanne von
   der Eltern- auf die eigene (z. B. 0…0 bei einer Küstenkachel), die Kachel am Sichtkegelrand
   wird ein Bild lang verworfen (dem/es-Rücksprünge «A-B» mit identischer Hüllbox). Jetzt:
   Vereinigung mit Eltern- und Großeltern-Spanne, ±300 m Rand; ohne jede Spanne 0…5000 m. Nur
   Culling, Überschätzen kostet ein paar Randkacheln. Schalter `window.__rzNoAabbMargin`.
   Verworfen: «Cull-Hold» (Knoten drei Bilder halten): gehaltene Knoten wurden weiter unterteilt,
   35 statt 50 fps und große Blitzer.
9. `/* rz-patch morph */` (29.10.2026, Marc: „die Höhe der Berge springt, als wenn das Gittermodell sich verändern
   würde“): Beim Stufenwechsel einer Geländekachel (z. B. z13 → vier z14) kommen ein feineres Höhenmodell und ein doppelt
   so dichtes Netz — gemessen Masca (Vorschau 754 px, Zoom 14,19, Stufengrenze knapp darunter) bis 25 m Höhensprung von
   einem Bild aufs nächste. Kein Ladefehler; bei 960 px Vorschau (Zoom 14,54) kein Wechsel, daher „mal ja, mal nein“.
   Lösung (Geomorphing wie CDLOD):
   - `coveringTiles` (`xe`): für die Geländekacheln (`rzTerrainTiles`) und deren DEM-Quelle (`usedForTerrain`) wird die
     Stufe um `rzMorphBias()` = 0,6 angehoben (`window.__rzMorphBias`), nur im Merkator-Anbieter. Dabei werden die
     Kameradaten an `terrain.__rzMorph` gelegt: `ax, ay` (Kamerapunkt), `g`, `M0` (Stufe bei Abstand 0, mit Vorlauf),
     `C1`, `A` (= Hysterese, ≥ 0,2). Die Stufe je Punkt ist exakt `λ(o) = M0 − C1·log2(hypot(o, g)/g)` (die Form von
     `calculateTileZoom`: nur der 2D-Abstand o hängt am Punkt); C1 wird aus zwei Abständen bestimmt und an einem dritten
     geprüft, sonst kein Gleiten.
   - Shader (`rz_mh` in terrain/terrainDepth/terrainCoords): je Gitterpunkt λ, `ks = floor(λ − A)`, Mischfaktor
     `m = 1 − smoothstep(A, A+0,4, λ − ks)`, Höhe = mix(G_ks, G_ks−1, m). `G_k` ist das Netz der Stufe k (Abstand
     64·2^(L−k) in Kachelkoordinaten, Dreiecke wie `getTerrainMesh`: Diagonale (0,0)–(1,1)), abgetastet mit dem
     Höhenmodell, das eine Kachel der Stufe k selbst hätte: eigenes DEM (k = L), Eltern-DEM (k = L−1, Einheit 4),
     Großeltern-DEM (k ≤ L−2, Einheit 5) — `rzMorphU`/`rzAncDem` (Matrix aufs eigene Kachelkoordinatensystem
     umgerechnet), gebunden über `rzMorphBind` in allen drei Durchgängen. Damit ist die Oberfläche unabhängig von der
     Stufe der Kachel: eine neue feine Kachel sieht im Moment ihres Entstehens genau aus wie die grobe davor.
   - Vorfahren-DEMs: nur die EXAKTE Stufe (`rzAncOk`), sonst Rückfall aufs eigene — MapLibres `getSourceTile` greift
     sonst auf irgendeinen geladenen Vorfahren zurück (gemessen: grobes DEM aus der Weltansicht, 816 m Fehler). Die
     DEM-Quelle lädt Eltern und Großeltern ihrer Kacheln mit (`rzMitEltern`).
   - CPU: `Terrain.getElevation` rechnet über `rzMorphH` dasselbe (Laufpunkt, Schilder, Sichtprüfung, Kamera-Sitz,
     Nahtflicken `rzStitch` — dessen Cache hängt an `__rzMorph.id`, wird also je Bild neu gerechnet).
   Schalter `window.__rzNoMorph = true` = Original. Masca nachher: größte Höhenänderung je Bild an festen Punkten 1,0 m
   (vorher 25 m), Bewegungsanalyse: der Block-Sprung bei 15,97 s (19 Blöcke) ist weg. Tests:
   `tests/test_gelaende_gleiten.py` (Zoomfahrt über eine Stufengrenze, Gegenprobe ohne Gleiten), `test_vendor_patches`.
   - Shader-Form (30.10.2026): `rz_mh` ruft `rz_el` an EINER Stelle in einer Schleife mit Laufzeit-Grenze auf
     (3 bzw. 6 Abtastpunkte, Dreiecksgewichte `1−max(fx,fy)`, `|fy−fx|`, `min(fx,fy)`). Die erste, verschachtelte Fassung
     (2× `rz_gq` × 3 Ecken × 3 DEM-Zweige, dazu `rz_ele` doppelt in `main`) rollte der Compiler zu rund 40 Höhenblöcken
     je Shader aus — jede neue Karte (jeder Wechsel in den Animator) kompilierte im Software-WebGL 5–6 s, das
     Deploy-Gate `selftest_deep` lief in Klick-Timeouts. Nachher 0,15 s, gezeichnete Oberfläche unverändert
     (`test_gelaende_gleiten` E: Hin- und Rückprojektion Median 0,56 px, 95 % 1,77 px — alt wie neu).
10. `/* rz-patch demmatrix */` (30.10.2026): `getTerrainData` rechnete die DEM-Matrix mit `t.Z<<o`. Liegen 18 Stufen
   zwischen Kachel und Ersatz-DEM (Zoomsprung auf 18, nur die Weltkachel geladen), ist das 2^31 → negativ, der Index zeigt
   aus der Kachel: „out of range source coordinates for DEM data“ aus `_elevateCameraIfInsideTerrain` im Bildtakt.
   Jetzt `t.Z*Math.pow(2,o)`. Fehler steckt im Original; sichtbar wurde er, weil das Gleiten an Gitterecken abtastet.
Ergebnis: Schorfheide 7–8 Wechselpixel, Zermatt 36, Teide 60 und Silhouette geschlossen, keine Risse mehr (Zermatt-Riss aus dem ersten Stitching-Stand war die 20–40 m Restdifferenz der Näherung über die eigene DEM).
Bei jedem MapLibre-Update neu einpflegen; Wächter `tests/test_line3d.py` prüft die Marker,
`rz_ele` dreimal und `u_rz_edge`.

**Was in der Vorschau dafür dazukam** (`module.js`): `updateAnimatorViewport`
nimmt im Render-Modus w/h aus `__rzRenderMode` (k = 1, Overlay-Layer wie bisher
in Render-Pixeln + transform-scale); `previewShowKfPins()` liefert im Render-
Modus false; `runTimelinePreview` legt im Schrittmodus `window.__rzPreviewStep`
an statt rAF; `window.__rzAnimBereit`, `window.__rzPreviewRun`.

**Konsequenz für die Spiegelregel.** Animator ↔ Render muss nicht
mehr gespiegelt werden — es gibt nur noch die Vorschau. `core/animator.py` bleibt
für Alpha/Tour-Map/Rückfall; Änderungen an der Optik gehören NUR noch in
`module.js` (und die geteilten `ui/js/*`).

**Prüfstand.** `scratchpad/probe/szene_dom.py` (DOM-Sonde der kopflosen Szene),
`run59.sh` (Projekt kopflos öffnen und rendern), `run10.sh` (10 Projekte weltweit,
AUDIT-01…10, mit Flimmer-/Wander-/DPR-Messung), `probe/occl_probe.py`,
`probe/sw3d_probe.py`, `wys_check.py` (Einzelbild bei DSF 2 gegen Video-Bild),
`hold_wander.py`, `vanish.py`, `messen_schorf.py`; Regel
[[wysiwyg-visuell-am-rechner]]: Vorschau-Screenshot gegen Einzelbild-Render an
derselben Position in der App.



## Touren aus dem Archiv auswählen — `rzArchivTourenWaehlen` (09.09.2026)

Marc: „bei uns ist die Wahrheit das Archiv der Touren." Wer einem Projekt Touren
hinzufügt, bekommt KEINEN Dateidialog, sondern die Auswahl aus dem Archiv:
`await rzArchivTourenWaehlen({ ausschliessen: [pfade…], titel })` in
`ui/js/util.js` liefert die gewählten Pfade (leer bei Abbrechen). Suche und Filter über
`library_query` (Sammlung → `collection_id` + `sort: "collection"`, Jahr, Art, km, Sortierung,
`fav_only`; Listen aus `library_stats` und `library_collections`), Vorschaubilder je sichtbarer Zeile gebündelt über `library_thumbs`
(IntersectionObserver, 120 je Anfrage — nie alle 300 auf einmal, das wären 8 MB), schon geladene Pfade stehen ausgegraut, „Datei importieren …"
ruft `library_import_files()` (gibt seit 0.9.682 `pfade` zurück), zeigt das
Importierte oben in der Liste und hakt es an, dann `library_scan_start`.
Benutzt vom Animator (`_animAddTour`, Ghost-Spuren), vom Inspektor („Tracks verbinden", `einzel`), von der Web-Karte und von `pickGpx` in `ui/js/gpx-bar.js` („Tour öffnen", `einzel`, auch das macOS-Menü). Das Archiv-Modul hat bei `[data-addtours]`
noch seine ältere eigene Fassung (Projekt-Kachel → Touren setzen) — bei der
nächsten Änderung dort auf die gemeinsame umstellen. Wächter:
`tests/test_touren_sektion_sichtbar.py`.


## Geotagger: mehrere Tracks auf einmal (GitHub-Issue #7, 10.09.2026)

Der Geotagger hält eine **Track-Liste** (`Api._gtg_tracks`, je Eintrag Pfad, Name,
Punkte, gezeichnete Linie, Stats, `vorgegeben`, `farbe`); `_gtg_track`/`_gtg_display`
sind die nach Zeit zusammengelegten Punkte ALLER Tracks (Zeitzonen-Rat,
Referenz-Offset, Einrasten), `_gtg_stats` die des Haupt-Tracks (erster Eintrag).

* **Kern** `core/geotag.py: zuordnen_mehrere(photo_times, [TrackEintrag], **kw)` — je
  Track die unveränderte `match_photos`, dann je Foto der Treffer: in_range-Kandidaten
  sortiert nach (nicht vorgegeben, |Zeitabstand|, −Gewicht). Rückgabe je Foto
  `(PhotoMatch, Track-Index | None, weitere Track-Indizes)`.
* **Brücke**: `geotagger_load_gpx(path)` behält die Liste, wenn der Pfad schon drin ist
  (die globale GPX-Leiste meldet den Haupt-Track nach `sessionActivate` erneut) und
  macht ihn zum Haupt-Track; ein neuer Pfad ersetzt die Liste (ein Track wie bisher).
  `geotagger_load_gpx_viele(paths, vorgegeben)`, `geotagger_import_gpx_aus_ordner(folder)`
  (Nähe-Suche → `library_import_files` → Archiv-Pfade, auch für schon vorhandene),
  `geotagger_tracks_fuer_fotos(vorgegeben)` (Kandidaten = vorgegeben + Archiv-Abfrage
  `clib.query(von, bis)` über die Aufnahmezeiten ±15 h, weil die Kamera-Zeitzone noch
  unbekannt sein kann; dann `zeitzone_raten` über alle Kandidaten, dann zählen; Tracks
  ohne Foto fliegen raus, außer vorgegeben). `geotagger_match` liefert je Foto
  `track_path/track_name/track_farbe/doppel`; `_enrich_geotag` bekommt die Punkte des
  Foto-Tracks. `geotagger_get_state` trägt `tracks`+`primary` für den Modulwechsel.
* **Oberfläche** `modules/geotagger/ui/module.js`: `_gtTracks`, Ordner-Handler →
  `_gtTracksVorschlagen(folder)` → `_gtTracksDialog` (Bestätigungsliste, „Aus dem
  Archiv …" über `rzArchivTourenWaehlen`) → `_gtTracksLaden` (Haupt-Track aktiviert die
  Sitzung; `loadGpxByPath` hat den Guard „bekannter Haupt-Track bei >1 Tracks: nichts
  tun"). `showTracks()` zeichnet den Haupt-Track in `gt-track`, die übrigen in
  `gt-track-x<i>` in ihrer Farbe. Chips `.gt-chip.track/.doppel`, Sidebar-Liste
  `#gt-tracks-liste`, Knopf `#gt-tracks-archiv`. Der alte Nähe-Dialog
  (`offerNearbyGpx`, Radio-Buttons) ist ersetzt. Prüfstand-Haken `window.__rzGtTracks()`.
* **Wächter** `tests/test_geotagger_mehrere_tracks.py`: Kern (Tage, Abend ohne Track,
  Doppel-Treffer mit Vorrang und Gleichstand), Brücke mit Wegwerf-Bibliothek, Mock-UI
  (Liste, vorgegeben, Doppel, Laden, Seitenleiste).

**10.09.2026 Echt-App-Test (Marc-Freigabe), fünf Nachbesserungen:** (1) `_gtTracksVorschlagen` läuft auch mit offenem Track — `currentGpxPath` wird vorgegeben; ist kein Foto auf irgendeinem Track, kommt der „keine"-Toast statt des Dialogs; Zeilen mit 0 Fotos sind abgehakt. (2) Zeitzone: `_gt_zeitzone_mehrere(ohne_tz, fotos, eintraege, tz_known, max_gap)` sammelt Kandidaten je Track + zusammen (`zeitzone_raten`), rechnet jeden über `zuordnen_mehrere` durch und nimmt die Zone mit den meisten Treffern (Gleichstand: eindeutig auf einem Track → Rechner-Zone → kleinere). Wird von `geotagger_tracks_fuer_fotos` UND (bei >1 Track) von `geotagger_zeitzone_vorschlag` genutzt; der Dialog übernimmt `tz_minuten` beim „Tracks verwenden" (`tzOffsetMin` + saveSettings). (3) Kandidaten werden über `_sessions.compute_track_hash` dedupliziert (vorgegebene Fassung gewinnt) — sonst zählte das Original im Archiv + die Import-Kopie als „doppel". (4) Archiv-Abfrage je Foto-Tag (±15 h → drei Tage je Foto) statt über die ganze Spanne: ein Foto von 2020 zog vorher 500 Touren (13 s). (5) `_gtTracksLaden` lädt einen neuen Haupt-Track über `window.loadGlobalGpx` (GPX-Leiste, andere Module, Sitzung); der Guard in `loadGpxByPath` (`_gtTracks.length > 1 && path === currentGpxPath`) lässt die Liste stehen. Außerdem: `_gtTracksVorschlagen` wartet auf den Meta-Leser (`thumbPollTimer`), `_gtClearWorkspace` räumt `_gtTracks`, Foto-Popup, TZ-Hinweis und `gt-track-x*`-Ebenen; Log-Zeilen `Geotagger: Zeitzone …` und `Geotagger: Tracks zu n Fotos … (x s)`. Bedienrezept für den Echt-Test in [[gps-studio-computer-use-klick]] (Memory).


## Undo für alles (Marc-Regel 10.09.2026)

Jede Bedienung, die den Projektstand anfasst, muss rückgängig machbar sein. Der
Animator-Controller (`_animUndoCtrl`, Schnappschuss = ganzer Modul-Block) bekommt
seine Schritte an den **Schreibstellen**, nicht an den Gesten: `_animPersistTours(label)`
(Tracks, Gruppen, Aussehen je Track, Zeilen, Übergänge — nicht beim Laden, nicht während
Undo), `_tempoEintraegeSetzen` (Tempo-Spur), `ghostSpurenSichern` (Ghost-Spuren),
`dotGeaendert(true)` (Laufpunkt). Gebundene Felder pushen über `bindSetting` selbst.
Beim Anwenden zieht `_animUndoNachziehen(snap)` die Speicher-Zustände nach: Tempo-Liste
verwerfen + `paceMapLaden`, Ghosts neu laden/zeichnen, `paceAusProjekt` (Laufpunkt),
`extra_tours` Feld für Feld in die vorhandenen Objekte (gleiche Menge) oder voller
Neu-Lader (andere Menge: `_extraTours = []`, `_gruppenProjektId = null`, `_animLoadTours`),
dann `_gruppenAufbauen(snap.gruppen)`, Vorschau, Liste, `_bahnStilAnwenden`, Laufpunkt.
Der Lader nimmt ohne Projekt den Modul-Block (`rzReadModuleSettings`), sonst wäre Undo im
Prüfstand leer. Geotagger: `tracks`/`vorgegeben` im `extraSnapshot`, `_gtTracksLaden`
pusht vorher; die Sitzung wird nur gewechselt, wenn der Haupt-Track ein anderer ist
(ein Sitzungswechsel leert die Stapel — `rebindAllSettings`). Wächter:
`tests/test_undo_neuerungen.py`, Geotagger-Teil in `tests/test_geotagger_mehrere_tracks.py`.

## Der Foto-Bestand (12.09.2026, v0.9.690)

**Warum.** Fotos lagen dreifach herum: der Geotagger scannte Ordner
(`settings.geotagger.last_photos_*`), die Tour-Map hielt ihre Pins im Projekt
(`project.photos`), das Highlights-Fenster seine Ordner nur im Speicher
(`_hlState.ordner`). Dreimal dieselben Dateien, dreimal EXIF neu gelesen, kein
gemeinsamer Bestand — und kein Index, der eine Suche tragen könnte.

**Wo es liegt.** `core/fotos.py` (Kern), `ui/js/fotos.js` (Oberfläche),
Tabellen in **derselben** Datenbank wie die Touren (`library.db`). `open_db`
ruft am Ende `fotos.schema_anlegen(conn)`; das Track-Archiv weiß von den
Foto-Tabellen nichts.

- `foto_ordner(path, added_at, recursive)` — eigene Ordnerliste, bewusst nicht
  die der Tracks (Marc: „eigener Ordner, dass man auch weiß, dass es hier
  definitiv um Fotos geht"). Ein Track-Scan liest nie Fotos mit.
- `fotos(path PK, …)` — Kernfelder mit Index (Zeit, Tag, Jahr, Kamera, Art,
  Ordner), dazu `tags_blob` (alle übrigen Tags als zlib-gepacktes JSON) und
  `hay` für den Volltext.
- `fotos_fts` — FTS5 mit Trigramm wie `tracks_fts`, gepflegt von Triggern.
  Fällt die SQLite-Version zu alt aus, schaltet `_FTS_OK` auf den LIKE-Weg über
  `hay` um; die Abfrage sieht gleich aus.

**Zwei Durchgänge.** `durchgang1` läuft über `os.scandir` und schreibt nur
Pfad, Ordner, mtime, Größe und Art — Sekunden, danach steht die Liste.
`durchgang2` holt in Stapeln von 60 die Aufnahmedaten (zwei exiftool-Aufrufe je
Stapel: `read_meta_viele` numerisch zum Rechnen, `read_alle_tags_viele` lesbar
für die Suche) und legt die Vorschaubilder an. Beide sind abbrechbar und
nehmen beim nächsten Lauf dort wieder auf, wo sie standen (`indexed_at IS NULL`).

**Gemessen am 12.09.2026** (Marcs Bilder-Ordner, echte Dateien):

- Alle Tags lesen kostet nicht mehr als acht Felder — rund 12 ms je Datei.
- Je Datei bleiben ~113 sinnvolle Tags, 6,5 KB als Text, **1,9 KB gepackt**
  (2200 Dateien ≈ 4 MB, 100.000 ≈ 186 MB).
- Der Bremsklotz sind die **Vorschaubilder**: 590 ms je Datei, davon über 500
  für das Bild (große TIFFs, Videos). Mit vier Fäden (`THUMB_FAEDEN`) sind es
  ~300 ms, aus dem Cache 0,3 ms. Deshalb erzeugt der Scan nur die kleine Größe
  (220 px), die große (600 px) entsteht beim ersten Ansehen.

**Vorschaubilder** liegen im bestehenden Platten-Cache aus `core/photos.py`
(`thumb_gecacht`, Schlüssel = Fingerabdruck + `@Größe`), der jetzt auch Videos
kann. Er gehört zum Rechner, nicht zu den Daten, und bleibt darum im App-Ordner
(`APP_SUPPORT/photo_thumb_cache`) — siehe die Liste in `core/bibliothek.py`.

**Fotos ↔ Touren wird gerechnet, nicht gespeichert** (`tour_fenster`,
`tour_zu_zeit`, `touren_zu_fotos`). Grund: eine gespeicherte Zuordnung müsste
nach jeder Zeitzonen-Korrektur neu geschrieben werden. Bei Überschneidung
gewinnt die **kürzere** Tour — ein Spaziergang innerhalb einer Womo-Etappe ist
der genauere Treffer. Spielraum 30 min wie im Geotagger.

**Fallen, die hier schon zugeschnappt sind:**

- `COALESCE(display_name, name, …)` liefert bei den Touren den **leeren Text**,
  weil beide Spalten mit `''` vorbelegt sind — `NULLIF` gehört dazu, sonst
  heißt jede Tour „—".
- Kameras ohne Empfang schreiben **0/0** ins Bild. Das ist ein Punkt im Golf
  von Guinea; `_meta_aus_info` wirft solche Koordinaten weg, sonst sitzt in der
  Punktwolke eine Ansammlung vor Afrika.
- `ordner_hinzu` löst den Pfad auf (`resolve`). Unter macOS ist `/var` ein
  Verweis auf `/private/var` — ein Test, der mit dem unaufgelösten Pfad sucht,
  findet nichts.
- Der Ordner-Dialog ist **nativ** (Python). Im kopflosen Prüfstand lässt er
  sich nicht klicken: dort den Ordner über die Brücke aufnehmen
  (`fotos_ordner_hinzu(pfad, true)`) und danach „Einlesen" drücken.

**Oberfläche.** Kein eigenes Modul, sondern der vierte Bereich des Archivs
(Marc: „so wie man auch zwischen Projekten und Touren wechselt"). Der
Umschalter `#lib-seg-fotos` setzt `_fotoView`; `renderView()` blendet das
Touren-Archiv aus und zeigt `#lib-fotowrap`, das `ui/js/fotos.js` füllt.
`window.rzFotos.mount(wrap, nav)` / `.unmount()` — der Cleanup des Moduls ruft
`unmount`, sonst bleiben Karte und Scan-Wecker stehen. Drei Ansichten: Raster
nach Tagen, Karte (Dichte-Wolke plus optional die Touren als blasse Linien) und
Gruppierung nach Touren.

**Prüfstände.** `tests/test_fotos_bestand.py` (Kern, mit erzeugten Fotos und
einem echten MP4) und `tests/test_fotos_ui.py` (echte Oberfläche an der echten
Brücke, Playwright, **eigene Testbibliothek** — der Prüfstand darf Marcs
Arbeitsbibliothek nicht anfassen).

### Ohne das Laufwerk (12.09.2026, v0.9.692)

Marcs Bilder liegen auf einem NAS im WLAN — unterwegs ist der Ordner also weg.
Drei Stellen mussten dafür gerade gezogen werden:

1. **Der Vorschau-Schlüssel.** `core/photos._file_fingerprint` bildet ihn aus
   `abspath + st_mtime_ns + st_size`. Ohne Datei kein `stat()`, also kein
   Schlüssel — und ein voller Cache fertiger Vorschaubilder war unerreichbar.
   Jetzt merkt sich `fotos.fp` denselben Wert (`fingerprint_aus`), `fps_lesen`
   holt ihn für eine ganze Seite in einem Zugriff, und `photos.thumb_gecacht`
   nimmt ihn als drittes Argument. Für Wege ohne Bibliothekszugriff (Animator,
   Projekt-Fotos) setzt `app.py` zusätzlich `set_fingerprint_ersatz` — eine
   schlanke eigene Verbindung mit Gedächtnis, weil dieser Weg bei abwesendem
   Laufwerk für jedes Bild einmal gegangen wird. **Die Formel darf sich nie
   ändern**, sonst verliert jeder bestehende Cache seinen Schlüssel.
2. **Durchgang 1** nimmt nur Ordner mit `da == True`. Dadurch läuft die
   Fehlt-Markierung am Ende gar nicht erst über abwesende Ordner — sonst wäre
   nach einer Zugfahrt der halbe Bestand als verschwunden markiert.
3. **Durchgang 2** überspringt Dateien, die gerade nicht zu öffnen sind
   (`fern` im Ergebnis), statt sie mit `indexed_at` und „keine Aufnahmedaten
   lesbar" abzustempeln. Ein abgestempeltes Foto käme nie wieder dran, weil
   `_offene()` nur nach `indexed_at IS NULL` sucht.

Wächter: `tests/test_fotos_ohne_laufwerk.py` — schiebt den Ordner mit `shutil.move`
beiseite und prüft alle drei Punkte, inklusive der Rückkehr des Laufwerks.

### Die Detailspalte (12.09.2026, v0.9.692)

Marc: „anzeigen was für probleme gemeldet werden und ob wir die lösen können …
und wenn es zu einem track gehört auch den track auf der karte zeigen."

- `fotos.tour_fuer_foto(conn, d)` — `tour_zu_zeit` über `tour_fenster`, dazu
  `tracks.geom` (liegt bereits vereinfacht in der Datenbank, kostet also
  nichts) für die kleine Karte.
- `fotos.befunde_foto(conn, d, tour)` — gibt **Schlüssel**, Stufe, `loesbar`
  und `aktion` zurück, keinen Text: die Sprache gehört in die Oberfläche
  (`check_hartkodierte_sprache.py`). `loesbar` ist kein Etikett, sondern eine
  Aussage über die Daten — „keine Koordinate" ist nur dann lösbar, wenn eine
  Tour die Aufnahmezeit abdeckt UND ihr Verlauf vorliegt.
- `fotos_details` hängt beides an; `ui/js/fotos.js` rendert `befundText()`
  (was erkannt wurde / wie es zu lösen wäre) und `detailKarte()` (Punkt +
  Tourlinie, Ausschnitt über beides).
- Der Knopf „Im Geotagger verorten" geht denselben Weg wie `openIn()` im
  Archiv: `loadGlobalGpx(tourPfad)` → `switchMod("geotagger")` → der neu
  ausgeklammerte `window.__rzGtOrdnerLaden(ordner, rekursiv)` im
  Geotagger-Modul liest den Fotoordner ein.

Wächter: `tests/test_fotos_detailspalte.py` — Brücke und echte Oberfläche, mit
drei Fotos (vollständig / ohne Ort mit Tour / ohne Ort ohne Tour) und einem
Track mit echtem `geom`. Er prüft ausdrücklich auch das Nicht-Versprechen: ohne
Track darf kein Knopf erscheinen.

**Falle, gefunden beim Bau:** `_parse_exif_tz_minutes("+00:00")` ist `0`, und
eine `a or b or c`-Kette hielt das für „nichts gefunden". Fotos aus UTC galten
als „Zeitzone geraten". Jetzt `core/exif._erste_tz()` mit `is not None`.


### Von selbst aktuell bleiben (12.09.2026, v0.9.693)

Marc: „wenn ich einen ordner hinzugefügt habe, dann will ich doch auch, dass der
gemonitort wird … und wenn sich im ordner etwas geändert hat, muss das die app ja
auch merken."

Zwei Arbeiten mit sehr verschiedenen Kosten, deshalb zwei Regeln:

| Arbeit | Kosten | Wann |
|---|---|---|
| Ungelesenes weiterlesen (Durchgang 2) | nur die Dateien, die ohnehin dran sind | immer beim Öffnen |
| Vollständig nachsehen (Durchgang 1) | Lauf über **jede** Datei in jedem Ordner | höchstens alle `NACHSCHAU_STUNDEN` = 6 h |

Gemessen auf Marcs NAS im WLAN (25.200 Dateien): allein der Baumlauf für
Durchgang 1 läuft in Minuten, nicht Sekunden — bei jedem Öffnen wäre das
unbenutzbar. Der Zeitpunkt des letzten vollständigen Blicks steht in
`meta['fotos_nachschau']` (`letzte_nachschau` / `nachschau_merken`).

- `cfotos.was_zu_tun(conn)` → `{ungelesen, nachschau_faellig, letzte_nachschau,
  ordner_da, ordner}`. Ohne erreichbaren Ordner ist nichts fällig: ein Lauf ins
  Leere würde nur die Ordnerliste durchgehen und nichts finden.
- `Api.fotos_aufholen()` entscheidet danach und ruft `fotos_scan_start(
  ohne_liste=...)`. `ohne_liste` überspringt Durchgang 1 — dasselbe Gerüst,
  dieselbe Anzeige, derselbe Abbruch.
- Die Einstellung `fotos_auto` (Standard: an) schaltet alles ab; das Häkchen
  sitzt in der Foto-Seitenleiste, nicht in den Einstellungen, weil es dort
  gebraucht wird.
- `ui/js/fotos.js#aufholen()` läuft am Ende von `mount()` **ohne await**: die
  Seite steht längst, das hier ist Nacharbeit.

Wächter: `tests/test_fotos_aufholen.py` — erster Lauf, kein zweiter ohne Anlass,
neue Datei, geänderte Datei (andere Aufnahmezeit), abgeschaltet, Laufwerk weg.


### Mehrere Verbindungen auf `library.db` (12.09.2026, v0.9.697)

Die App hält mehr als eine Verbindung: die Oberfläche (`Api._lib()`), der
Scan-Faden (eigene, weil er lange läuft) und die schlanke Ersatzquelle für
Cache-Schlüssel. Bis v0.9.696 öffnete `open_db` **ohne Wartezeit** und die
Datenbank lief im Journal-Modus `delete`. Folge: Schrieb die Oberfläche gerade
(etwa `fp_setzen` nach einem Päckchen Vorschaubilder), starb der Scan-Faden
sofort beim Öffnen:

    File "app.py", line 4108, in worker
    File "core/library.py", line 407, in open_db
    sqlite3.OperationalError: database is locked

Der Lauf war nach zwei Sekunden weg, und weil die Kopfzeile nur auf `running`
schaute, stand dort wieder „Jetzt einlesen" — für Marc sah es aus, als hätte er
nichts angestoßen. Drei Änderungen:

1. `open_db`: `timeout=30.0`, `PRAGMA busy_timeout=30000`, `journal_mode=WAL`
   (mit Rückfall auf das alte Journal, wenn das Laufwerk kein WAL kann —
   Netzlaufwerke). WAL heißt: Lesen und Schreiben sperren sich nicht mehr.
2. Der Scan-Worker versucht das Öffnen **fünfmal** mit wachsender Pause und
   meldet die Wartezeit im Zustand (`warte`), statt den Lauf wegzuwerfen.
3. Die Kopfzeile zeigt `error` an, mit „Noch einmal versuchen". Ein stiller
   Abbruch ist schlimmer als ein sichtbarer Fehler.

Wächter: `tests/test_fotos_scan_laeuft_weiter.py` — prüft WAL und Wartezeit und
lässt einen echten Scan laufen, während ein zweiter Faden ununterbrochen in
dieselbe Datenbank schreibt.


### Marcs Bedien-Punkte (15.10.2026, `tests/test_marc_punkte_1510.py`, Logbuch: `tests/test_logbuch.py` Teil 14)

- **Archiv „+ Tour hinzufügen“** (`#lib-tour-add`, `modules/library/ui/module.js`): `oeffneKontextmenu` mit
  `importSingleFiles()`, `addFolder()`, `window.openImportAssistent`.
- **Logbuch-Mehrfachauswahl** (gpxinspect): `_lbMulti` (Set) + `_lbMultiAnker`; `_lbZeileKlick(ev, id)` (⇧ Bereich in
  DOM-Reihenfolge, ⌘/Strg einzeln, Punkte ausgenommen), `_lbMultiZeigen` (Markierung + Spanne auf der Karte),
  `_lbMultiLeiste` (`#gpxi-lb-mehrfach`), `_lbAuswahlInsArchiv` → `_lbZeitraumInsArchiv(t0, t1, …)` (gemeinsam mit „Als
  eigene Tour“). Zurückgesetzt bei Laden/Leeren/„alles zeigen“/Esc.
- **Etappen-Editor:** Stationen als `.et-station` (Wrapper um `.et-wp`, `.et-status`, `.et-art`, `.et-hoch-ed`) mit Griff
  `.et-ziehen` und `rzSortPfeile`; `rzSortierbar(box, {zeile: ".et-station", griff: ".et-ziehen"})` →
  `_etUmsortieren(von, nach)` (Art/Kurve ziehen mit der Startstation, `hoch` hängt ohnehin an ihr, Hebel daneben weg).
  Umkehren: `hoch` an die neue Startstation des Abschnitts, `_etHochSpiegeln` (u → 1 − u). `w.name` = selbst gewählter
  Name eines Kartenpunkts (`_etKartenpunkt(w)`: lon gesetzt, kein Suchtext, nicht auto) — Eingabe ändert nur `name`,
  Enter/Blur suchen nicht; `.et-suchen` sucht bewusst. `_etName` nimmt `name` zuerst.
- **Vorschau lässt Editoren offen:** `E.stand = _etSig(E)` beim Bearbeiten, `__rzEtappe.geaendert()`; nur geändert →
  `_etUebernehmen({offenLassen: true})` (öffnet danach die neue Fassung wieder). Schild-Editor:
  `__rzAnimSigns.beginPreview` schaltet nur auf GPU-Zeichnung (`_animSignVorschauPause`), `endPreview` an beiden
  Halte-Stellen von `runTimelinePreview` zurück in den Editier-Modus.
- **Schild sofort/tippbar:** Filter lässt das bearbeitete Schild (`_animSignPlatzhalterIst`) auch ohne Text durch;
  `_animSignTippbar(fi)` macht `wrap.__cap` `contenteditable="plaintext-only"` (Klassen `rz-sign--tippbar`,
  `rz-sign--platzhalter` am `.rz-sign-wrap`), Eingabe → `#se-text` + input-Ereignis → `apply()`. `_animSignsOpenEditor`
  setzt `_animSignForceIdx`/`_animSignEditorIdx` vor dem ersten Aufbau. Doppelklick: DOM-Marker (`dblclick` am Wrap) und
  GPU-Ebene (`map.on("dblclick")` → `_animSignsOnMapDblClick`, `properties.signIdx`).
- **Einblendung ✕:** `_ctXSetzen` hängt `.ct-x` an den gewählten `.ct` (nach `_ctRendern`/`_ctEditorOeffnen`),
  `mousedown` auf `.ct-x` → `_ctAusschalten` (`c.an = false` über `_ctAendern`, mit ⌘Z); Größe gegen die
  Vorschau-Verkleinerung über `--rz-vorschau-k`; im Export (`_ctExportHtml`) und im Render ausgeblendet.
- **Karten-Hinweise** (`rzMapBanner`, ui/js/util.js): ✕ je Banner, weggeklickt bleibt `key|html` bis zum Neustart aus.
- **Hinweis „nur grobes Satellitenbild“ (19.10.2026):** `rzMapCoverageBanners` hängt an `no_coverage` zwei Knöpfe
  (`data-rz-banner-aktion` = `maptiler` | `namen`, Ziele `RZ_STIL_SCHAERFER = maptiler_hybrid`,
  `RZ_STIL_NAMEN = ofm_liberty`). Ohne MapTiler-Schlüssel (`mapCatalog().key_values.maptiler`) öffnet `maptiler`
  die Einstellungen (Reiter `karten`, Unterreiter `maptiler` über `rz_settings_subtab_karten`). Gewählt wird über
  `rzKarteStilWaehlen(map, key)`: Ereignis `rz-kartenstil-wahl` (bubbles, cancelable) am Kartencontainer — der
  Animator (`mountAnimator`, `body`) fängt es ab und setzt `#anim-style` über `_basisSetzen` (Projekt, ⌘Z, Render);
  ohne Abnehmer nimmt eine Archivkarte (`.rz-archivkarte`) `rzArchivStilSetzen`, sonst nur `applyMapStyle` auf
  diese Karte. Im Render blendet `body.rz-render-mode .rz-map-banners` alles aus. Dazu `_refreshStyleForTrack`:
  bleibt Stil und Region nach dem Track-Laden gleich, werden trotzdem `notes`/`gaps` nachgezogen und die Hinweise
  neu gesetzt (vorher entstand die Karte ohne Lage, und `no_coverage` erschien im Animator nie). Wächter:
  `tests/test_karten_hinweis_satellit.py` (WebKit-Teil + Chromium mit echter Brücke).

### Datenbank-Tempo (15.10.2026)

MacBook-Log: Render 6 min bei 2 %, `library_folders` wartete 159/176 s auf `clib._DB_LOCK`, gehalten vom Foto-Scan in
`fotos.ordner_liste` (Zählen über 522 000 Fotos). Stufe 1+2:
- **`clib._DB_LOCK` ist eine `_ZeitSperre`** (RLock-Ersatz, acquire mit blocking/timeout, verschachtelt, `with`): hält
  oder wartet ein Faden ≥ 1 s, steht `[sperre] <Faden> hielt|wartete … (<Datei:Zeile Funktion ← Aufrufer>)` im Log.
  `repr` nennt `owner=` wie RLock (Hänger-Melder `_sperre_halter`).
- **Sperre nur für die gemeinsame Verbindung:** `Api._lib()` meldet sie mit `clib.gemeinsam_merken`;
  `clib.sperre_fuer(conn)` / `fotos._sperre(conn)` geben für eigene Verbindungen (Foto-Scan) `nullcontext` — WAL lässt
  Lesen und Schreiben parallel laufen.
- **Index `idx_fotos_ordner_fehlt (ordner, fehlt_seit)`:** Ordnerzählung und `erwartete_dateien` nur im Index (467 000
  Fotos: 2,1 s kalt → 0,02 s).
- **`_tempo_pragmas`** in `open_db`/`open_db_lesend`: `cache_size` 64 MB, `mmap_size` 256 MB, `temp_store=MEMORY`.
- **Render mit App Nap aus:** beide Render-Fäden über `_mit_wach(worker, "Video rendern")`.
Stufe 3 (eigene Lese-Verbindungen für die Oberfläche) erst nach Auswertung der `[sperre]`-Zeilen. Test
`tests/test_db_tempo.py`.

### Inhaltssuche — `core/inhalt.py` (04.10.2026, v0.9.781)

**Vorrang für neue Fotos (15.10.2026):** `indizieren(..., vorrang=)` — meldet `vorrang()` True, holt `neu_dazu()` die Fotos, die weder in der Liste des Durchgangs noch im Index stehen, und setzt sie vor den Rest (nächster Stapel à 32). In `Api.inhalt_aufholen` setzt ein Aufruf während eines laufenden Durchgangs `_inhalt_vorrang` (wird beim nächsten Stapel abgefragt) und `_inhalt_nochmal` (zweiter Durchgang danach, falls die neuen erst nach dem letzten Stapel kamen). Das Einlesen ruft am Ende `inhalt_aufholen(auto=True)` — der Import-Assistent braucht dafür nichts Eigenes. Test `tests/test_inhalt_vorrang.py`.

**Was.** „Sonnenuntergang", „Hund am Strand", „ähnliche Fotos" — über Bildinhalt, in jeder Sprache, lokal. SigLIP 2
(Google, Apache-2.0) als ONNX-Export von onnx-community, Laufzeit `onnxruntime` (MIT), Tokenizer `tokenizers`
(Apache-2.0). Beide Bibliotheken sind im Paket (`requirements.txt`, `.spec` hiddenimports, `--selbsttest` lädt sie);
das **Modell** kommt erst beim Einschalten.

**Modelle** (`VARIANTEN`): `base` = siglip2-base-patch16-224 (Bildteil fp16 186 MB, Textteil int8 283 MB, Tokenizer
34 MB, Vektor 768), `gross` = siglip2-so400m-patch16-256 (≈ 1,6 GB, Vektor 1152). Feste Revision + SHA-256 je Datei;
`modell_laden` holt fortsetzbar (`.part` + Range) zuerst von `SPIEGEL` (reisezoom.com/downloads/gps-studio/modelle/
<repo>/<rev[:12]>/<pfad> — `base` dort seit 04.10.2026 samt LICENSE.txt/NOTICE.txt, per Haupt-FTP von reisezoom.com
hochgeladen; `gross` ebenso seit 04.10.2026 abends), sonst von Hugging Face. `gross` gemessen: 4 Bilder/s (Base 24). Geprüft: Download nur vom Spiegel 48 s, SHA-256 ok, Range 206. Liegt in
`<App-Daten>/inhaltssuche/<variante>/` samt `LICENSE.txt`. `logit_scale`/`logit_bias` stehen als Konstanten in
`VARIANTEN` (aus model.safetensors per Range-Request gelesen) — daraus die SigLIP-Wahrscheinlichkeit für die Schwelle.

**Gemessen** (Mac mini M6): Bildteil fp16 ≈ 25–30 Bilder/s auf der CPU, fp32 ≈ 31 (doppelter Download — nicht
genommen); CoreML-Provider ohne Gewinn (Teilgraphen fallen auf die CPU zurück, MLProgram scheitert an Batch > 1);
int8-Bildteil verworfen (Kosinus zu fp16 bis 0,84); int8-Textteil ≥ 0,99 → genommen. Text ≈ 10 ms je Anfrage.

**Vorverarbeitung** (Idee angelehnt an Immich, `machine-learning/immich_ml/models/clip` — kein Code übernommen, die Werte stammen aus Googles `preprocessor_config.json`): Text
`text_saeubern` = Leerraum zusammen, Satzzeichen weg, klein; aufgefüllt auf 64 Wortteile (Tokenizer-Padding).
Bild: aufs Quadrat **gestaucht** (bikubisch, so ist SigLIP 2 trainiert, Immich `resize_mode: squash`), Werte
(x/127,5 − 1). Panoramen > 2:1 → überlappende Quadrate über die ganze Länge, Vektoren gemittelt (`_zuschnitte`).
Quelle (`_bild_holen`): 600-px-Vorschau aus dem Cache → sonst aus der Datei **nur im Speicher** (600er für 170.000
Fotos wären ~12 GB Cache) → sonst 220er Rasterbild (Laufwerk weg; `px=220` im Index, `nachbessern` rechnet neu, sobald
die Datei erreichbar ist).

**Index** liegt **in der Bibliothek**: `<BIB>/inhaltsindex/<variante>.sqlite` (`vek(path, inhalt_id, fp, px, vec
float16, am)`, `meta.version` zählt jede Änderung) — zieht beim Umzug mit (Marc: „könnte man diese Bibliothek auch
auf den Mac mini übertragen?"). `offene()` vergleicht mit `fotos`: fehlend oder `fp` geändert → rechnen; gleiche
`inhalt_id` schon im Index (umbenannt, verschoben, Kopie) → Vektor kopieren. `bereinigen()` wirft Einträge weg, deren
Datei nicht mehr im Bestand ist.

**Suchen** (`Matrix`): alle Vektoren im Speicher (fp16, ≈ 260 MB bei 170.000), neu geladen wenn `meta.version`
sich änderte, beim Indizieren höchstens alle 20 s; Skalarprodukt blockweise. `rangliste_text`: Schwelle
`MIN_WAHRSCH` 0,01 (SigLIP-Wahrscheinlichkeit) und höchstens `ABSTAND` 0,05 unter dem besten Kosinus, max. 1500 —
**geeicht** am 04.10.2026 auf Marcs Archiv (`tests/pruefstand_inhaltssuche.py`: „Sonnenuntergang" bis Rang ~150 echt,
p ≈ 0,004 nur Zufall; vorher 0,001 → 782 Treffer). `rangliste_aehnlich`: Kosinus ≥ 0,70.

**In `app.py`:** Einstellungen `inhalt_an`, `inhalt_variante`. Brücke `inhalt_status` (liest nur — legt keinen Index
an), `inhalt_einschalten(variante)`, `inhalt_ausschalten`, `inhalt_loeschen(variante)`, `inhalt_stop`,
`inhalt_aufholen` (Faden `inhalt-index`: Laden → Indizieren; `pause()` = Render läuft (`*render*_state.running`)
oder Foto-Scan läuft). Aufgerufen nach jedem Foto-Scan, von der stillen Wache und beim Öffnen des Foto-Bereichs.
`_inhalt_treffer(filter, sortierung)` baut die geordnete Liste: Text-Treffer (`_where` mit `suche`) zuerst, dann
Inhalts-Treffer, die auch die übrigen Filter erfüllen; gemerkt 120 s fürs Weiterblättern. `fotos_abfrage` liefert
damit Seiten in dieser Reihenfolge (`treffer: text|inhalt`, `punkte`, `inhalt: {n_text, n_inhalt, art}`);
`_filter_mit_inhalt` ersetzt `suche` durch `pfade` (neu in `cfotos._where`) für Tage, Punkte, Touren.

**Oberfläche** (`ui/js/fotos.js`, Abschnitt „Inhaltssuche"): Angebot über dem Raster beim Suchen (Nicht jetzt →
localStorage `rz-fotos-inhalt-nicht-jetzt`), Stand in der Seitenleiste (`#foto-inhalt-stand`, ?-Tooltip), Zählung +
„Beste zuerst / Nach Datum" über den Treffern, Gruppen „Treffer in Name…" / „Nach Bildinhalt", Knopf „🖼 Ähnliche
Fotos" in der Detailspalte (`filter.aehnlich`, Chip). Einstellungen → Bibliothek & Cloud: `#md-inh` (`ui/js/app.js`).

**Tests:** `test_inhaltssuche.py` (Backend mit echtem Modell: Index in der Bibliothek, Text vor Inhalt, DE/EN/ES,
ähnlich, Filter, Duplikat, Render-Pause, Löschen), `test_inhaltssuche_ui.py` (ganzer Weg in Chromium). Beide brauchen
das Modell (`RZ_INHALT_MODELL=<Ordner>`), sonst SKIP. Prüfstand: `pruefstand_inhaltssuche.py index|suchen` — liest
die Bibliothek nur (mode=ro), rechnet aus dem Vorschau-Cache, Index nach `--aus`, Kontaktbögen + `bericht.md`.

### Bäume „Nach Datum" / „Nach Ordner" — `rzBaum` (04.10.2026, v0.9.781)

Gemeinsame Bausteine in `ui/js/util.js` (`window.rzBaum`) für Foto-Bestand (`ui/js/fotos.js`) und Touren-Archiv
(`modules/library/ui/module.js`, Container `#lib-baeume`, Chip `#lib-ob-chip`): `datumHtml/datumKlick/datumText`,
`ordnerHtml/ordnerKlick/ordnerText`, `kopfHtml`, `offenLaden/offenMerken` (localStorage je Gerät:
`rz-fotos-datumsbaum`, `rz-fotos-ordnerbaum`, `rz-touren-datumsbaum`, `rz-touren-ordnerbaum`). Klick-Regel: Knoten mit
Kindern klappen um (auf = zeigen, zu = Auswahl darin aufheben), Blätter wählen ab/an. Laden und Filtern macht jede
Seite selbst. Filter **`verz`** = Ordner samt Unterordnern als Pfadbereich `path > v+sep AND path < v+chr(sep+1)`
(Primärschlüssel, kein LIKE; „2024-alt" gehört nicht zu „2024") in `cfotos._where` und `clib._build_where`/`query`.
Daten: `cfotos.ordnerbaum` (Anzahl je Verzeichnis + Wurzeln), `clib.datumsbaum` (Starttag `substr(started_at,1,10)`),
`clib.ordnerbaum` (+ `ausserhalb`). Touren-Datumsbaum setzt den vorhandenen Zeitraum (von/bis, `lib-range=eigen`).
NAS-Ordner `#recycle`, `#snapshot`, `@eaDir`, `@Recycle`, `@Recently-Snapshot`, `@SynoResource` stehen in `SKIP_DIRS`.

### `-fast` und Kennung in Schritt 3 (05.10.2026, v0.9.781)

`cexif.read_meta_viele/read_alle_tags_viele(…, fast=True)` → `read_tags_json_viele(fast)` hängt `-fast` an (nur der
Foto-Scan `_tags_stapel`; Geotagger unverändert). Verglichen an MOV/JPEG/HEIC/MP4: dieselben Tags. `durchgang2`
berechnet `inhalt_id` ohne Bilder (Massenlauf) nur noch für Videos; Fotos bekommen sie in `durchgang3`
(`_bild_versuch` → `UPDATE … inhalt_id = COALESCE(?, inhalt_id)`). Mit Bildern (`neu_lesen`) wie bisher.

### Volltext-Trigger ohne Tabellen-Scan (05.10.2026, v0.9.781)

`fotos_fts.path` ist UNINDEXED — jedes `DELETE FROM fotos_fts WHERE path = ?` liest die ganze Tabelle (Marcs Log:
18 s je 200 Dateien bei 434.000 Fotos). Trigger jetzt: `fotos_fts_ai2` nur bei nicht-leerem `hay` (Schritt 1 legt
nichts an), `fotos_fts_neu` (leer → Text: nur INSERT), `fotos_fts_au2` (Text → anderer Text: DELETE + INSERT, selten),
`fotos_fts_ad` unverändert. `schema_anlegen` wirft `fotos_fts_ai`/`fotos_fts_au` weg. Alte leere Einträge aus der
Zeit davor bleiben liegen (finden nichts). Gemessen 4,53 → 0,03 s je 200 (Kopie mit 170.000 Fotos). Dazu:
`clib.stats`/`datumsbaum`/`ordnerbaum` unter `_DB_LOCK` (parallele Aufrufe beim Öffnen → InterfaceError).

### App Nap aus — `core/wachhalten.py` (05.10.2026, v0.9.781)

Marcs Nacht-Log: 200 Dateien in 165 s, davon 33 s Lesen vom NAS (exiftool = eigener Prozess, nicht gedrosselt);
nach dem Aufwecken 95 s. `cwach.waehrend(grund)` (Kontextmanager, zählt verschachtelt) ruft
`NSProcessInfo.beginActivityWithOptions_reason_(NSActivityUserInitiatedAllowingIdleSystemSleep, …)` — kein App Nap,
Ruhezustand bleibt erlaubt. `app._mit_wach(worker, grund)` umhüllt die Fäden `foto-scan` und `inhalt-index`. Auf
Windows/Linux nichts. Die Messzeile von Schritt 2 hat jetzt „Schreiben" (UPDATE-Schleife inkl. FTS-Trigger) und
„(App Nap möglich)", wenn kein Schutz aktiv war.

### Drei Schritte: Daten zuerst, Bilder danach (04.10.2026, v0.9.781)

Marc: „225 h … fast 2 Wochen." `fotos_scan_start` ruft `durchgang2(mit_thumbs=False)` (nur exiftool-Kopf + Kennung)
und danach `durchgang3` (Phase `bilder`): alle gelesenen Fotos mit `thumb = 0`, Stapel 24, Fäden 4 lokal / 2 auf dem
NAS, Ergebnis `thumb` 1 bzw. −1 (nicht machbar — erst nach Dateiänderung wieder, weil `durchgang2` `thumb` auf 0
setzt), eigene `RestZeit` (`meta fotos_tempo3`). `cfotos.ohne_bild` → `stand.ohne_bild`, `was_zu_tun.ohne_bild`
(Aufholen startet auch nur dafür). Messung: beide Schritte loggen je 10 Stapel und am Ende „Schritt N gemessen: …"
(Daten / Kennung / Bilder in s). `cphotos._pil_thumb_from_file`/`_bytes`: `img.draft` vor `thumbnail`, `exif_transpose`
danach (51 → 7 ms je 24-MP-JPEG). `durchgang2` mit Bildern (Standard) bleibt für Einzeldateien (`neu_lesen`).

### Restzeit in Schritt 2 — `cfotos.RestZeit` (04.10.2026, v0.9.781)

Marc: „die Zeit tickert die ganze Zeit hoch … sollte auf einen Schlag hoch sein und runtertickern." Die Oberfläche
teilte den Rest durch das Tempo seit dem Start; neuere Jahre = größere Dateien → Schätzung wuchs. Jetzt schätzt
`durchgang2` selbst: Modell t = a·Dateien + b·MB, je Stapel per kleinster Quadratsumme mit Vergessen 0,98; solange
nicht trennbar, alles je MB (startet eher hoch). Vorwissen aus `meta fotos_tempo2` zählt wie 5 Stapel. Meldung über
`schaetzung(rest_s)` → `_foto_scan_state.rest_s/rest_am`; `fotos.js scanZahlen` zeigt ein Ende (`restAnz`), das ruhig
herunterzählt und nur bei > 10 % (mind. 2 min) Abweichung neu gesetzt wird. Schritt 1 rechnet wie bisher.

### Schritt 1 setzt fort (04.10.2026, v0.9.781)

Marc: „Ich war immer noch bei Schritt 1 … und das hat er wieder von vorne angefangen." `durchgang1` merkte sich die
Verzeichniszeiten und die gründliche Nachschau erst **am Ende** — App zu → alles verloren, die Wochen-Nachschau wieder
fällig, jede Datei neu gefragt. Jetzt: `medien_pruefen` meldet nach den Dateien eines Verzeichnisses
`(None, (verz, übernommen?, geprueft_alt))`; `durchgang1` schreibt dann sofort `foto_verz(mtime, geprueft)` (sicher,
weil alle Dateien darin schon eingetragen sind; `geprueft` nur neu, wenn wirklich gefragt wurde). Eine gründliche
Runde hat einen Beginn (`meta fotos_gruendlich_runde`); gründlich übernimmt sie Verzeichnisse mit `geprueft ≥
Rundenbeginn` und gleicher mtime. Ende der Runde → `_gruendlich_merken` löscht den Beginn. Status `fortsetzung` →
Text „macht weiter, wo sie aufhörte". Schritt 2 zählt `schon` (`cfotos.gelesene`) mit, damit ein Neustart nicht wie
0 % aussieht.

### Zusammengeführte Touren: Etappen statt Gesamtfenster (04.10.2026, v0.9.781)

Marc, Screenshot: „Striche kreuz und quer durch den Rundweg … von den einzelnen Etappen." `tracks.geom` ist **eine**
Linie aus 80 Punkten — bei 29 Etappen über 2 Jahre Zickzack zwischen den Etappen-Enden; und `tour_zu_zeit` nahm das
ganze Fenster (erste bis letzte Etappe), also bekam ein Foto vom 26.02.2026 die Tour, obwohl an dem Tag nichts lief.
Jetzt `cfotos.etappen(path)`: liest die Datei einmal (gemerkt nach mtime/Größe), liefert Zeitfenster und
ausgedünnte Linie **je Etappe** (`TrackPoint.seg`). `tour_zu_zeit` prüft bei `n_seg > 1` und Fenster > 36 h, ob die
Zeit in einer Etappe liegt (Datei nicht lesbar → wie bisher). `tour_fuer_foto` gibt `teile` mit, die Detailkarte
zeichnet einen MultiLineString. Wächter `tests/test_fotos_etappen.py`.

## Bewegungsart und Halte erkennen — `core/bewegung.py` (13.09.2026, v0.9.700)

Schritt 2. Teilt einen Track in **Bereiche** (`gehen`, `laufen`, `rad`,
`fahrt`, `uebersetzen`, `halt`, `pause`, `unsicher`), ändert keinen Punkt. Einstieg:
`bewegung.erkennen(points, aktivitaet=None, wegpunkte=None)` → `{"bereiche", "zusammenfassung", "prior"}`.
Ein Bereich: `art, von, bis` (Punkt-Indizes, `bis` exklusiv als Segmentgrenze), `t0, t1`,
`dauer_s, strecke_m, tempo_kmh, quelle` (`auto` | `app`), `name`, `sicher`. Die Bereiche decken
die ganze Zeit lückenlos ab.

**Reihenfolge der Regeln** (jede an echten Tracks gemessen, Werte im Modulkopf):

1. `uebersetzen` aus `trackcheck.uebersetzen`.
2. **App-Halte** (`app_halte`): Wegpunkte mit „HH:MM bis HH:MM [+1]" im `desc`. Nur die *Dauer*
   zählt (Zeitzonen-frei); gesucht wird die Track-Stelle im Umkreis (150 m), deren Aufenthalt am
   besten dazu passt. Strecken-Logger setzen nach dem Losfahren erst ~200 m weiter wieder einen
   Punkt — folgt auf den letzten Punkt im Umkreis eine Stille ≥ 5 min, reicht der Halt bis dahin.
3. **Eigene Halte** (`halte`): ≥ 180 s innerhalb 40 m um einen **festen Anker**. Ein
   mitwandernder Mittelpunkt machte am Teide aus langsamem Aufstieg 5 h „Halt".
4. **Fenster-Tempo** (`_fenster_tempo`): Strecke ÷ Zeit über ±60 s, gesperrte Segmente zählen nicht.
5. **Pausen** (`pausen`): Zeit zwischen zwei Punkten minus Wegzeit (Abstand ÷ Tempo der
   Umgebung) ≥ 180 s. Etappengrenzen (`L is None`) sind Pausen.
6. **Klasse nach Tempo** (`klasse`): < 7,5 km/h gehen · ≥ 35 km/h fahrt (nur ≥ 150 s am Stück) ·
   dazwischen nach Hinweis der Tour (`_prior`: laufen → laufen bis 20 km/h; rad → rad) oder ohne
   Hinweis rad ab 15 km/h, sonst `unsicher`.
7. Kurzstücke < 180 s werden dem längeren Nachbarn zugeschlagen, wenn sie < 300 m sind **oder**
   links und rechts von derselben Art eingerahmt sind. Halte, Pausen, Übersetzen und App-Bereiche
   bleiben immer stehen.

**Gefittet** (Skripte im Verlauf, Soll in der Prüfsammlung): Archiv mit 408 Touren einer
einzigen Aktivität — mit Hinweis 405 (99,3 %), ohne Hinweis 392 (96,1 %) zu ≥ 80 % der
Bewegungszeit richtig. Ohne Hinweis landen fast nur Läufe und langsames Rad bei `unsicher`.

**Bekannte Grenzen:** Fähren mit Gehtempo (Wannsee) sind nicht vom Gehen zu unterscheiden
(braucht Gewässerdaten); eine 10-km-Aufzeichnungslücke im Auto kann als `uebersetzen` gelten.

**Wächter:** `tests/test_bewegung.py` (künstliche Tracks mit exakt bekannter Wahrheit, dazu
die Gemacht-Schätzung) und `tests/test_pruefsammlung.py` (Bewegungs-Soll an echten Tracks).

**Nebenbei:** `library._recorded_guess` erkennt Aufnahmen mit hoher Rate
(`HOCHFREQUENT_ANTEIL` = 30 % Punktpaare in derselben Sekunde bei fortschreitender Zeit).

## Track-Check: Schwellen je Bewegungsart (13.09.2026, v0.9.701)

Schritt 3. **Eine** Stelle entscheidet, was ein Befund ist — Check
(`trackcheck.pruefen`), Reparatur (`gpxheal.heilen`/`analysieren`), Inspektor-Routing
(`Api.gpxinspect_luecken`) und Tour-Assistent rufen dieselben Funktionen:

- `bewegung_von(sp, aktivitaet)` — die Bewegungserkennung, einmal je `_Spur` (Zwischenspeicher
  `sp._bew`). Spät importiert: `core/bewegung` importiert `trackcheck`.
- `standdrift_ausser_halt` — Knäuel zu ≥ 80 % in Halt/Pause sind kein Befund (Q18).
- `sprung_gefiltert` — Halt-Segmente ausgeschlossen; Tempo-Median je Bereich
  (`_mediane_aus_bewegung`, übergeben an `sprung_gruppen(med_je_punkt=)`); Ausreißer nur ab
  `VERSATZ_MIN_M` (40 m) **und** `VERSATZ_STREUUNG` × Streuung des Bereichs (`_streuung`:
  Median-Querabstand von der Linie der Nachbarn); Tempo-Gruppen fallen weg in Fahrt/Übersetzen
  und wenn die **zu schnellen** Segmente zusammen < `TEMPO_MIN_WEG_M` (150 m) sind.
- `luecken_je_art` — fehlende Wegzeit = Strecke ÷ max(Tempo des Bereichs,
  `MINDEST_TEMPO_MS[art]`) − Median-Takt des Bereichs. Gelb ab 60 s, `gaps_klein` grau ab 20 s.
  Keine Lücken in Halten; in Pausen zählen die ersten `HALT_RADIUS_M` nicht (Wiederempfang);
  bei Pausen gewinnt der schnellere Nachbarbereich; unter `RHYTHMUS_FAKTOR` × mittlerem
  Punktabstand höchstens grau (Strecken-Logger).
- Stufen: `duplicates`, `spread_seconds` grau (Q3). Der Inspektor zeigt sie ohne Häkchen
  (`_TC_STILL`) und nimmt sie bei jeder Reparatur still mit.
- `uebersetzen` braucht Zeiten.

`pruefen`, `heilen`, `analysieren`, `library._check_werte` und die Brücken
`gpxinspect_track_check`, `gpxinspect_heal`, `trackcheck_datei` reichen die **Aktivität** der
Tour durch (Archiv-Spalte `activity`). Ohne Zeiten oder ohne Erkennung gelten die alten Regeln.

**Beim Fitten gefunden und korrigiert:** Wegzeit mit Kriechtempo (Teide) → Mindesttempo je Art;
Lücke nach Pause mit Fußweg-Tempo gerechnet (Reise, 67 von 69) → schnellerer Nachbar; Bummeln
mit Strecken-Logger → Rhythmus-Regel; 21–25-m-Kerben rot → Untergrenze 40 m; Autofahrt ohne
Punkte als Tempo-Fehler → `bewegung` 1b; `gpxheal` füllte Randzeiten in 1-s-Schritten und fand
danach Tempo-Fehler in den eigenen Zeiten → Fortschreiben mit dem bekannten Tempo.

**Messung Archiv (726 Touren):** rot 16 → 2, gelb 146 → 88, sauber/grau 564 → 636.
**Wächter:** `tests/test_trackcheck_je_art.py` (künstlich, je Entscheidung ein Fall),
`tests/test_check_reparatur_gleich.py` (Check = Reparatur je Datei der Sammlung),
`tests/test_pruefsammlung.py` (107 von 107).

### WAL-Modus: was jede Stelle wissen muss, die die Datei anfasst (13.09.2026, v0.9.701)

Seit v0.9.697 öffnet `open_db` die Bibliothek mit `journal_mode=WAL`. Frische Änderungen
stehen in `library.db-wal`, bis ein Checkpoint sie in `library.db` schreibt. Regeln:

- **Nie `library.db` allein kopieren.** Kopien über `bibliothek.db_schnappschuss` (SQLite-
  Sicherungs-API) oder vorher `bibliothek.db_zusammenfuehren` (Checkpoint TRUNCATE).
- **Nie eine -wal/-shm von einer anderen Datenbank liegen lassen** (`WAL_BEGLEITER`):
  `db_wiederherstellen` legt sie mit der kaputten Datenbank beiseite.
- **Änderungsfühler** schauen auf `library.db` UND `library.db-wal` (`_cloud_fingerabdruck`).
- Umsetzung heute: `zip_sichern` (Schnappschuss, ohne Begleiter), `db_sichern` (Sicherungs-API),
  `db_wiederherstellen` (Begleiter beiseite), `umziehen` (Checkpoint vor dem Kopieren).

Wächter: `tests/test_bibliothek_wal.py` — Datenbank mit abgeschaltetem Auto-Checkpoint, deren
neueste Zeile nur in der WAL-Datei steht; ZIP, Sicherung, Wiederherstellen, Umzug und Fühler.

## Einteilungen einer Tour — `core/einteilung.py` (13.09.2026, v0.9.702)

Schritt 4. Tabelle `einteilungen` in `library.db`
(Schema aus `open_db`, wie die Foto-Tabellen):

| Spalte | Inhalt |
|---|---|
| `id` | `<tour>:tage`, `<tour>:bewegung` (fest, damit zwei Geräte dieselbe Zeile meinen) oder `<tour>:eigen:<uuid>` |
| `tour` | `tour_id` der Tour, sonst `geo_hash` (`Api._einteilung_tour`) |
| `art` | `tage` · `bewegung` · `eigen` |
| `bereiche` | JSON, nach `t0` sortiert: `{id, t0, t1, art, name, quelle, anzeige, …}` |

- **Nach Uhrzeit (Epoch-Sekunden), nie nach Punktnummer** — überlebt neue Versionen.
- **Eine Zeile je Einteilung.** `cloud/bibliothek.NUTZER_TABELLEN` enthält `einteilungen`;
  `nutzerdaten_import` ersetzt die ganze Zeile. Mit Zeilen je Bereich blieben alte Bereiche
  auf dem Zweitgerät liegen (Import löscht nie).
- `quelle`: `auto` (core/bewegung, Tage), `app` (Wegpunkte mit Von-bis), `hand`.
  `neu_berechnen` → `zusammenfuehren`: Hand-Bereiche bleiben, Erkanntes wird um sie herum
  ausgeschnitten (`_ausschneiden`).
- `anzeige`: `""` (Standard) · `zeigen` · `blass` · `raffen` · `ueberspringen` (Q11). Ändern der
  Anzeige macht einen Bereich NICHT zu Handarbeit, Ändern von Art/Name schon.
- Tage: `berechnen_tage` in der Ortszeit (`zeitzone.zone_fuer` am ersten Punkt, `offset_min`
  je Zeitpunkt); `nr` und `datum` statt eines Namens — die Oberfläche formt „Tag 3 · Mo 14. Juli".
- Undo: `stand()` / `stand_setzen()`; jede ändernde Brücke liefert `vorher`.

**Brücken:** `einteilung_lesen(path)`, `einteilung_berechnen(path, art)`,
`einteilung_aktion(eid, aktion, params)` mit `setzen · aendern · teilen · zusammenlegen ·
grenze · bereich_entfernen`, `einteilung_eigen_anlegen(path, name)`, `einteilung_entfernen(eid)`,
`einteilung_stand_setzen(eid, stand)`. Alle unter `clib._DB_LOCK`.

**Wächter:** `tests/test_einteilung.py` (Kern, Handarbeit, Bearbeiten, ⌘Z, neue Version,
Cloud-Ersetzen, Brücken an der echten App). Messung Wohnmobil-Reise: 38 Tage, 658 Bereiche,
95 KB, 3 s.

## Datei-Dialoge merken sich ihren Ordner je Zweck (13.09.2026, v0.9.708)

`pick_file` / `pick_save_path` (app.py) lesen vor dem Öffnen `settings.dialog_ordner[<schluessel>]`
und merken danach den Ordner der Wahl. Schlüssel = `_dialog_schluessel(dialog_type, file_types)`,
also `open:fit-gpx`, `save:mp4`, `folder:alle` … — jede Dialog-Art ihr eigener Merkplatz, ohne dass
Aufrufer etwas ändern müssen. Beim Speichern gewinnt der gemerkte Ordner über `default_dir`
(Windows-Tester: Videos liegen nicht neben den Tracks). Verschwundene Ordner werden übergangen.
macOS: `_macos_pick` bekommt `default_dir` (NSOpenPanel `setDirectoryURL_`). Wächter
`tests/test_dialog_ordner.py` (Windows-Weg mit nachgebautem Fenster).

## Logbuch der Tour — `core/logbuch.py` + Inspektor (13.09.2026, v0.9.706, Stufe 1)

Kurz:

- **Eine Wahrheit (Q2):** Das Logbuch IST die Einteilung `bewegung` (oben). Die Punkt-Einträge
  (`start`, `ziel`, `hoechster_punkt` je Tag) liegen **in derselben Einteilung** als Bereich mit
  `t0 == t1` und eigenen Feldern `lat/lon/ele/tag` — `einteilung.berechnen_bewegung` hängt sie an
  (`logbuch.punkte_erzeugen` mit `berechnen_tage`). Wer Bereiche iteriert, filtert Punkte mit
  `t1 > t0` heraus (`zusammenfassung` zählt sie mit — gewollt für Q20).
- **Lesbare Folge:** `logbuch.eintraege(bereiche, points, aktivitaet, tage, einstellungen)` legt
  beim Lesen die Regeln darüber, ohne die Einteilung zu ändern: `halt/pause` < `pause_ab_s` (600)
  gehen im Nachbarn auf (`verborgen`), benannte App-Halte und Handarbeit bleiben; `unsicher` →
  Nachbar (Q8, `geraten`); Rad/Laufen < 45 min zwischen Fahrten und „Fahrt beherrscht die Reise"
  → Fahrt (`geraten`); Pause über die Ortsmitternacht → `anzeige_art = uebernachtung`; Gehen →
  `wanderung`/`spaziergang` (Q7: Aktivität, sonst 5 km / 200 Hm). Je Eintrag: `t0, t1, dauer_s,
  strecke_m, tempo_kmh, hoehe_auf/ab, von_idx/bis_idx, tag, bids` (die rohen Bereich-Kennungen —
  Stufe 2 bearbeitet darüber). Schwellen in `STANDARD` (Q13, Einstellungen ab Stufe 2).
- **Brücke `logbuch_lesen(path, neu=False)`:** findet die Tour (`_einteilung_tour`, seit heute
  auch über `os.path.realpath`), rechnet fehlende Einteilungen (`tage`, `bewegung`) oder eine
  Bewegung ohne Punkte (vor v0.9.706) nach, liefert `eintraege`, `punkte`, `roh`, `tage`,
  `zusammenfassung` (nach Anzeige-Art), `hoechster`, `zone` und `versatz_min` je Eintrag
  (`zeitzone.zone_fuer` mit Land der Tour). Fehler ehrlich: `grund = nicht_im_archiv | ohne_zeit`.
  Alles lokal, kein Netz. Gemessen: Wohnmobil-Reise 27 034 Punkte, 38 Tage → 3,9 s.
- **Oberfläche** (`modules/gpxinspect/ui/module.js`, Abschnitt „Logbuch der Tour"; CSS `.gpxi-lb-*`):
  `#gpxi-logbuch` unter der Karte im `#gpxi-canvaswrap` — Kopf (Chips aus `zusammenfassung`,
  „alles zeigen", ⤢, ↻, ▾), Körper = Grid `[Zeitstrahl 1fr][Liste 330px]`. Der Zeitstrahl ist ein
  SVG in Pixelkoordinaten (`_lbStrahlRender`, Spuren `_LB_ZEILEN`), neu gezeichnet per
  ResizeObserver; Fenster `_lbFenster` (Tag per Doppelklick, Mausrad `_lbZoom`). Index ↔ Uhrzeit
  über `_lbZeiten` (Epoch je Punkt, lazy, `renderAll` verwirft). Kopplung: `lbWaehlen(id, {zoom})`
  → Karten-Quelle `gpxi-lb-hl` (Saum + Linie in Art-Farbe, Punkt als Ring), Liste scrollt;
  `_lbWaehleZuIdx(i)` aus `onMapClick`; `setHover(idx)` ruft `_lbCursor(idx)`; Esc in `onKeyDown`.
  Geladen am Ende von `loadTrack` (`rzWarten("logbuch_lesen")`), geleert in `clearTrack`.
  Für Wächter: `window.__rzGpxiLogbuch` (`daten, auswahl, waehlen, laden, fenster, hover, zuIdx, hoverIdx`).
- **i18n:** `logbuch.*` (Arten `logbuch.art.<art>`, Mehrzahl `logbuch.mehrzahl.<art>`), Datum/Uhr
  über `toLocale*` mit `rzSprachCode()` und `timeZone: "UTC"` auf der um `versatz_min` verschobenen Zeit.
- **Stufe 2 (v0.9.709) — Bearbeiten:** Kern `einteilung.bereich_aendern(bid|bids, art/name/notiz/anzeige)`,
  `punkt_setzen` (schneidet nichts aus), `aufgehen_lassen(bids)` (Nachbar davor wächst, sonst der danach
  beginnt früher), `zusammenlegen`/`grenze_setzen` über `_nachbarn` — verborgene kurze Halte dazwischen
  gehen mit auf. Brücke `einteilung_aktion` kennt `punkt`, `aufgehen`, `bids`, `notiz`; Punkte der Tour
  liegen im Cache `Api._LOGBUCH_PUNKTE` (Pfad + mtime), damit jede Änderung < 1 s antwortet.
  Einstellungen (Q13): `settings.logbuch` (global) + `settings.logbuch_je_tour[tour]`, gelesen in
  `_logbuch_einstellungen`, gesetzt über `logbuch_einstellungen(path, patch, als_standard, zuruecksetzen)`
  (liefert `vorher`), ⌘Z über `logbuch_einstellungen_stand`. Oberfläche: Abschnitt „Logbuch Stufe 2" in
  module.js — Kontextmenü `_lbEintragMenue`, Grenze ziehen `_lbZiehenVerdrahten`, A→B `_lbBereichAB`,
  Punkt-Modus `_lbPunktSetzen` (aus `onMapClick`), ⚙ `_lbEinstellungen`. **Undo:** der Inspektor-
  Schnappschuss trägt `lb` (Stand der Einteilung, aus `logbuch_lesen.stand`) und `lbEinst`; `apply` ruft
  `_lbUndoAnwenden` → `einteilung_stand_setzen` / `logbuch_einstellungen_stand` → neu lesen.
  Für Wächter: `window.__rzGpxiLogbuchBearbeiten`.
- **Stufe 3 (v0.9.710) — Netz im Hintergrund:** `logbuch_orte(path, budget)` — Stellen aus
  `logbuch.orte_stellen` (Pause „hier", Bewegung „von/nach", Punkte), erst `logbuch_orte`-Tabelle
  (Raster 3 Dezimalen ≈ 100 m), sonst Photon (`geocode.reverse`, Sprache der App), höchstens `budget`
  Rufe je Aufruf, `offen` = Rest; Budget 0 = nur Cache (nach jeder Änderung, weil die Kennungen der
  Einträge neu sind). `logbuch_pois(path, neu)` — `highlights.highlights_fuer_track(max_n=80)`, je Tour
  in `logbuch_pois` gemerkt, `pois_bewerten` (Rang ≤ 1 oder ≤ 300 m an einer Pause = wichtig) → als
  Punkte `art=poi`, `quelle=auto`, `osm_id/symbol/poi_art` in die Einteilung (nicht doppelt). Schalter
  `orte_holen/pois_holen/pois_menge` in `logbuch.STANDARD`. Oberfläche: `_lbNetzNachladen` (Kasten
  `logbuch-netz`, `hintergrund:true`, abbrechbar), POI-Spur `_lbPoisRender` (eigene Zeile
  `_LB_ZEILEN.pois`), Klick/Rechtsklick → `_lbPoiUebernehmen` (Aktion `punkt`). Großes Fenster
  `#gpxi-lb-fenster` (`_lbFensterAuf/_lbFensterRender`, Element `_lbGross`, Lage in localStorage
  `rz_logbuch_fenster`): Tabelle sortierbar (`_lbFensterSort`), Auswahl `_lbFensterWahl`, Sammelaktionen
  über `_lbAktion`. Für Wächter: `window.__rzGpxiLogbuchNetz`.
- **Stufe 4 (v0.9.711):** Spuren sind dynamisch — `_lbSpurenAnpassen` berechnet `_LB_ZEILEN_AKTIV`
  und `_LB_H_AKTIV` aus den Häkchen (POIs, Eigene, Befunde) und setzt SVG-/Cursor-/Körperhöhe.
  Befunde-Spur `_lbBefundeRender` aus `_tc.befunde[].stellen` (Punkt-Indizes, gekappt bei 300),
  Klick → `trackCheckZeigen(key)` + `flyTo`; nach `analyseTrack` wird der Strahl neu gezeichnet.
  Eigene-Spur: `einteilung_lesen` → `art=eigen` (`_lbEigene`), Anlegen über das A→B-Menü
  (`_lbEigenAnlegen` → `einteilung_eigen_anlegen` + Aktion `setzen` mit `art=eigen`), Bearbeiten per
  Rechtsklick (`aendern`/`bereich_entfernen`/`einteilung_entfernen`); ⌘Z über `lbEigen` im
  Schnappschuss (`_lbEigeneUndo`: fehlende Einteilungen werden mit `stand=None` entfernt). Archiv:
  `logbuch_kurz(path)` (nur Einteilung, keine Punkte) → `_logbuchKurz` im Detail
  (`modules/library/ui/module.js`, `#lib-d-logbuch`). Für Wächter: `window.__rzGpxiLogbuchSpuren`.
- **Karte (v0.9.712, Marc 13.09.2026):** `_lbIstPunkt(e)` (Punkte haben `t0 == t1`, nicht `t1 == null` —
  das war der „'bid'"-Fehler beim Löschen eines POI). Marken: `_lbKartenMarken` (HTML-`Marker` für Punkte außer
  Start/Ziel und für nicht übernommene POIs; Befunde als Kreis-Ebene `gpxi-lb-bef-lyr`, Quelle `gpxi-lb-bef`),
  neu gebaut nur bei geänderter Signatur. Info-Kasten `_lbInfo` (MapLibre-Popup) über `_lbPunktZeigen`,
  `_lbPoiZeigen`, `_lbBefundZeigen` (Reparieren → `trackCheckReparieren([key])`, das jetzt eine Schlüsselliste
  annimmt). Rechtsklick `_lbKarteRechtsklick` → `_lbEintragMenue(e, x, y, t, {idx})`. Kopplung: Zeitstrahl →
  Karte `_lbFensterAufKarte` (fitBounds + helle Linie `gpxi-lb-fen-lyr`, unter `_syncing`); Karte → Zeitstrahl
  `_lbKarteBewegt` reagiert NUR auf `moveend` mit `originalEvent` (Handbewegung) und nimmt bei Schleifen den
  zusammenhängenden sichtbaren Lauf mit der größten Überdeckung. `_lbPunkteSichtbar()` blendet `art=poi` aus,
  wenn „POIs" aus ist (Liste, Strahl, Fenster, Karte). Kern: `bereich_entfernen` hinterlässt für automatische
  Punkte einen Grabstein `art="weg"` (`weg_art`, `osm_id`, Quelle hand); `zusammenfuehren` setzt begrabene
  Punkte nicht wieder ein, Handpunkte schneiden keine Bereiche mehr aus; `logbuch.eintraege` überspringt
  `weg`, `logbuch_pois` übernimmt abgelehnte POIs nicht erneut (`abgelehnt`). Wächter-Zugriff:
  `window.__rzGpxiLogbuchKarte`, Abschnitt 9e in `tests/test_logbuch.py`.
- **Wächter:** `tests/test_logbuch.py` — Kern (Bauer-Tracks), Prüfsammlung (Wohnmobil, Lauf mit
  Zug, Teide), Brücke mit Testbibliothek, WebKit (wie die App) mit echter Brücke (Aufbau, Kopplung, Schalter,
  Mehrtages-Reise). `tests/test_einteilung.py` kennt die Punkt-Einträge.

## Mehrere Bibliotheken (12.09.2026, v0.9.690)

Wechseln konnte die App schon (`ort_schreiben` merkt den bisherigen Ort unter
`vorher`, `bibliothek_wechseln` springt hin). Es fehlten Name und sichtbare
Verwaltung — Marc: „test und arbeitsbibliothek sind bei mir eins und das ist
blöd."

- `name_lesen` / `name_setzen` legen den Namen in die **Kenndatei der
  Bibliothek** (`bibliothek.json` im Bibliotheksordner, Stempel `name`), nicht
  in den Zeiger. So zieht er mit, wenn der Ordner wandert. Rückfall: Ordnername.
- `bekannte_orte(app_support, aktiv)` = aktive Bibliothek plus `vorher`, je mit
  `da` und `name`. `ort_vergessen` nimmt einen Ort aus der Liste und **löscht
  nichts**; die aktive Bibliothek lässt sich nicht vergessen.
- `zip_sichern(ort, ziel, alles=False)` packt die Bibliothek; ohne `alles`
  bleiben `bilder/` und `sicherungen/` draußen (beide entstehen neu — bei Marc
  126 von 150 MB), die Sperre nie. Der Vorschlagsname trägt einen Zeitstempel
  (`zip_name_vorschlag`), eine vorhandene Sicherung wird also nie überschrieben.
- Brücke: `bibliothek_liste`, `bibliothek_name`, `bibliothek_vergessen`,
  `bibliothek_zip`; `bibliothek_status` liefert zusätzlich `name`.
- Oberfläche: Verwaltung in den Einstellungen (Reiter *Bibliothek & Cloud*),
  im Archiv nur der Name (`#lib-bibname`), Klick öffnet
  `openSettingsModal("bibliothek")`. Wächter: `tests/test_bibliothek_verwaltung.py`.

## Ladeflagge und sicheres Öffnen (13.09.2026)

**Marc:** „Track wird geladen, und dann müssen wir schon ein Flag setzen. Dann müssen wir, wenn er fertig geladen ist, noch mal ein Flag setzen, und wenn das fertig-geladen-Flag fehlt, dann haben wir ein Problem."

- **Datei:** `APP_SUPPORT/ladevorgang.json` (Dev-Modus: Repo-Wurzel, gitignored), atomar mit `fsync` geschrieben.
- **`loadGlobalGpx`** (`ui/js/gpx-bar.js`) ruft `ladeflagge_setzen({gpx})` vor `animator_load_gpx` und nach `sessionActivate` noch einmal mit Projekt, Tour-Hash, Schilder- und Fotozahl. Danach `_ladeflaggeFertigWennRuhig()`: frühestens nach 3 s, wenn keiner der Ladevorgänge `track-laden`, `anim-schilder-laden`, `anim-fotos*` mehr läuft und das zwei Sekunden in Folge so bleibt → `ladeflagge_fertig()`. Ein eingefrorenes Skript kommt nie dorthin.
- **Start:** `app.py` liest die Datei beim Import einmal in `_LADEFLAGGE_VORHER`. `app.js` ruft nach dem Boot `rzLadeflaggePruefen()` → `ladeflagge_vom_letzten_start()` (einmal je Prozess) → Dialog mit „Nicht öffnen / Normal öffnen / Ohne Schilder und Fotos öffnen".
- **Sicherer Modus:** `window.__rzSicherTour` → `sessionActivate` (`ui/js/util.js`) leert `signs`, `tourmap_signs`, `photos` nur im Speicher, setzt `window.__rzSicherVerdeckt` und zeigt `rzSicherBanner`. `saveActiveProjectPatch` streicht diese Schlüssel, solange verdeckt (`_SICHER_SCHLUESSEL`). „Dazuholen" setzt beides zurück und lädt den Track erneut.
- **Wächter:** `tests/test_ladeflagge.py` (WebKit, echte Brücke).

## Touren-Archiv nach Entwurf (09.10.2026, T1–T5)

`modules/library/ui/module.js`: Ansicht `rows` (Standard; einmalige Umstellung über `zeilen_standard`) — `zeileHtml`,
`renderRows`, `zeilenBinden`, Markier-Leiste `zeilenLeisteHtml`, Fenster-Technik wie Kacheln/Liste (`_fenster.rows`,
`_fensterMaler`). `zeilenNachladen` holt für sichtbare Zeilen `tour_medien_zahlen` (path → n) und Kartenbilder:
`library_kartenbilder(stilDatei, hashes)` liest `bilder/karten/<geo_hash>_<stil>.jpg`, fehlende zeichnet
`rzKartenbild(geom, {stil})` (util.js: EINE versteckte Karte, nacheinander, JPEG) nach `library_geoms(paths)`, abgelegt über
`library_kartenbild_speichern`. Stil = `rzArchivStil()` (auch `look:<id>` → `createMap` übersetzt in `kartenlook` + Look).
Detailspalte `renderDetail`: Kopf (Titel-Textfeld, `#ld-fav` schaltet das versteckte `#lib-d-fav`), Kartenbild
(`detailKartenbild`), `.ld-werte` (Backend: `rundweg` aus Start/Ziel per `json_extract`, `_rundweg`), Chips, `.ld-meta`
(`source` = Gerät/App), `.ld-module` (alle Module + `#lib-d-export`), alles Bisherige in `details.ld-mehr`. Filter `#lib-tags`
(`state.tags`, als Liste an `_build_where`). Touren-Karte nutzt `rzArchivStil` + Stilwahl + Maßstab.
Tests `test_touren_zeilen`; Kachel-Tests setzen `rz.library.view=cards` vorab.

**Bearbeitete Fassung überall / RAW:** `Api._rezepte_fuer` (Memo, `_rezept_stand` zählt jedes Speichern), `_bearbeitet_url`
entwickelt kleine Vorschaubilder (Raster: `fotos_abfrage`, `fotos_thumbs`, `fotos_schaerfen`), `_photo_thumbnail_data_url`
(Animator/Video/Schilder/Geotagger) entwickelt mit dem Rezept. `core/entwickeln.raw_entwickelt` (rawpy, halb + gemerkt in
`photo_thumb_cache/raw`, voll für `foto_entwickelt_speichern` und `medienexport._oeffnen`), Rückfall eingebettete Vorschau
bzw. QuickLook (≥ 1200 px, gemerkt). `rawpy` in requirements + Spec (hiddenimports).
**Rezept-Stempel:** `fotos_rezept_stempel()` → `{pfad: sha1(json)[:10]}`; `util.js` hält sie in `window.__rzRezeptStempel`
(`rzRezeptStempelLaden`/`rzRezeptStempelBereit`, Ereignis `rz-rezept-stempel`; jedes Speichern schickt `rz-rezept-geaendert`).
`sign_image_thumb` liefert `rz` mit, das Schild merkt es als `thumb_rz`; der Animator vergleicht beim Laden und beim Ereignis
(`_animSignThumbAktuell`, Handler je Modul) und leert veraltete Schildbilder samt Zwischenspeichern. Nebenwege ohne Api
(`core/photos`, `core/animator._sign_thumb_fuer`) gehen über die Haken `cphotos.BEARBEITET_URL`/`HAT_REZEPT`, die `main()`
nach `api = Api()` setzt. `fotos_gross`/`fotos_details` liefern die bearbeitete Fassung (`quelle: "bearbeitet"`), HEIC kehrt in
`_photo_thumbnail_data_url` nicht mehr vorzeitig zurück. Test `test_schild_bild_bearbeitet` (echte Brücke). Tests `test_bearbeitet_ueberall`,
`test_raw_entwickeln` (Proben in `~/GPS-Studio-Test/Rohmaterial/raw-proben`).

**Live-Vorschau in der Grafikkarte + Zuschneiden (09.10.2026):** `ui/js/entwickeln_gl.js` (`window.rzEntwickler`) rechnet
`core/entwickeln._ton` + `geometrie` als WebGL-2-Shader nach: V1 (Weißabgleich, Belichtung) → [Dunst: Minimum-Kanal ÷F,
Gauß, `luft` = Perzentil 99,5 aus einer Punkt-Stichprobe] → Basis (Helligkeit ÷F, Gauß g/90) → [Klarheit: Helligkeit nach
Lichter/Tiefen, Gauß g/120] → Endpass (Ton + Geometrie, Ausgabe-Pixel → Rahmen → gerade → 90° → Quelle). Zwischenstufen
RGBA16F (`EXT_color_buffer_float`), sonst RGBA8; nur neu, was sich geändert hat (`merk`). `wirksam`, `geoSauber`, `passend`,
`drinnen`, `einpassen` spiegeln die Python-Funktionen — **bei Änderung beide pflegen**; `test_entwickeln_gl` vergleicht je
Rezept Pixel (Chromium + WebKit, Ø < 2,5, p99 < 14). `foto_bearbeiten_laden` liefert dafür `quelle_url` (2560 px, JPEG 95),
`breite`/`hoehe`, `voreinstellungen`. Die Lupe (`fotos.js`: `bearbGLZeichnen`, ein Canvas `.fb-gl` je Sitzung, rAF statt
70-ms-Takt) fällt bei fehlendem WebGL 2 oder einem Fehler dauerhaft auf `foto_entwickeln_vorschau` zurück.
Geometrie im Rezept: `drehen90` (0–3 × 90° im Uhrzeigersinn), `gerade` (±45°, positiv im Uhrzeigersinn), `zuschnitt`
[x, y, b, h] normiert im Rahmen nach den 90°-Drehungen; ohne `zuschnitt` gilt `passend` (größtes Rechteck im
Bild-Seitenverhältnis). Angewandt **nach** dem Ton (`anwenden` → `_ton` → `geometrie`, PIL `transform(AFFINE)`), damit
die Weichzeichner auf dem ganzen Bild rechnen. `foto_entwickeln_vorschau(…, rahmen=True)` = ganzer gedrehter Rahmen fürs
Werkzeug. `foto_rezept_speichern` mit Liste überträgt nur den Ton (Geometrie je Foto bleibt). Werkzeug: `zuschnittAn/Aus`,
`zuschnittPanel`, `zuschnittRahmen` (Overlay `.fb-zs-ov` über Canvas/Bild), `zuschnittZiehen` (Verschieben/Ecken/Kanten,
Seitenverhältnis, Einpassen per Halbierung). Tests `test_zuschneiden_ui`, `test_bearbeiten` E.

**Gespeichertes auch auf der Grafikkarte (21.10.2026, Foto-Editor Paket 1):** `core/entwickeln.anwenden(img, werte,
rahmen, gpu=True)` fragt zuerst `core/entwickeln_gpu.entwickeln` — ein Faden besitzt einen unsichtbaren Chromium
(Playwright, dieselben GL-Schalter wie die Szene) mit einer leeren Seite, die `ui/js/entwickeln_gl.js` lädt. Pixel gehen
roh hin und zurück über einen kleinen `ThreadingHTTPServer` auf 127.0.0.1 mit Zufallspfad (`GET …/ein`, `POST …/aus` als
**Blob** — ArrayBuffer als Body war 20× langsamer, Playwright-`route` und Base64 ebenso). JS: `EntwicklerGL.quelleRoh(px,
w, h)` + `ausgeben(werte, {rahmen})` (Endpass in eine RGBA8-Fläche, `readPixels`, danach die vollen Zwischenstufen
freigeben). Aufträge stellen sich in einer Queue an (Raster-Vorbereitung mit 2 Fäden); nach `LEERLAUF_S` = 90 s ohne
Auftrag schließt der Browser. Messung M6: 24 MP 0,8–1,2 s (numpy 2,8–6,9 s), 2 MP 0,1 s (0,46 s), 400 px 0,01 s.
`None` (→ numpy) ohne Playwright, ohne WebGL 2, bei SwiftShader/llvmpipe (Software-Grafik, dann ist numpy schneller),
über 16384 px Kante oder bei Fehlern; `RZ_ENTWICKELN_GPU=0` schaltet ab. numpy (`_ton`/`geometrie`) bleibt Ausweg und
kennt künftig nur die Grundregler; `test_entwickeln_gl` vergleicht mit `gpu=False`. Test `test_entwickeln_gpu`.

**Bereiche im Panel:** `fotos.js` `BEARB_BEREICHE` (Licht · Farbe · Effekte → Reglerschlüssel), `.fb-bereich` mit Kopf
`[data-b-auf]` (einklappen, gemerkt in `localStorage` `rz.bearb.zu`) und `[data-b-auge]` (Auge: `bearbZ.aus` = Set,
`bearbSicht(z)` = wirksame Werte ohne diese Bereiche — für GL-Vorschau und, ohne GL, als Rezept an
`foto_entwickeln_vorschau`). Drehen an einem Regler eines ausgeblendeten Bereichs schaltet sein Auge wieder an. Test
`test_bearb_bereiche`.

**Schärfen (21.10.2026):** Regler `schaerfen` 0–150 (`REGLER` in Python und JS, `BEARB_SPANNE`). Detail = Helligkeit nach
Dunst minus 3×3-Gauß (1-2-1) **in Quellpixeln**, × Betrag/100 × 1,2, additiv auf die Farben vor Dynamik/Sättigung —
im Endpass (`sch`, 9 Abtastungen von `v2` um `s`) und in `_ton` (Rand wiederholt). Wirkt pixelbezogen wie in Lightroom:
in der verkleinerten Vorschau schwächer als im Export bei 100 %.

**Drehen im Zuschneiden-Werkzeug:** `zuschnittDrehen(buehne)` (einmal je Bühne, Capture-`pointerdown`): Ziel außerhalb
`.fb-zs-r` → Winkel = Start + Änderung von `atan2` um die Rahmenmitte (Shift = 1°), `gerade` ±45°; war der Rahmen beim
Anfassen maximal (`passend` mit seinem Seitenverhältnis), bleibt er maximal, sonst `einpassen(st, …)` vom Stand beim
Anfassen. Bühne bekommt `.ist-zs` (Dreh-Zeiger als SVG-Cursor), Overlay `.dreht` (feines 12er-Gitter `.fb-zs-fein`,
Winkel `.fb-zs-winkel`). Test `test_bearb_bereiche` E.

**Paket 2 — Weiß, Schwarz, Struktur, Boost (21.10.2026):** `weiss`/`schwarz` spannen die Helligkeit nach dem Kontrast
linear um (lo = −0,08·Schwarz, hi = 1 − 0,15·Weiß). `struktur` = Detailband wie Klarheit mit Radius g/350 (GPU: eigene
Weichzeichnung `sa`→`stru` aus `dk`, `l2` wird jetzt für Klarheit ODER Struktur gerechnet, `merk.l2/det/stru`), Gewicht
Mitten (1 − |Basis−0,5|·1,4), ×1,6, vor dem Kontrast. `boost` (0–100) wird in `wirksam` (Python `_boost_verteilen`, JS
gleich) auf `BOOST` verteilt (Dynamik .35, Struktur .3, Tiefen .25, Lichter −.3, Kontrast .1, Dunst .08, Schwarz −.05) —
gespeichert bleibt nur `boost`. Später ersetzt ein gelerntes Modell die feste Mischung.

**Geometrie als eine Projektivmatrix (21.10.2026):** neue Rezeptschlüssel `vertikal`, `horizontal`, `aspekt`, `skala`
(−50…50 = 50–150 %), `versatz_x`, `versatz_y` (`PERSPEKTIVE`, gehören zu `GEOMETRIE` — je Foto, nicht bei
Kopieren/Auto-für-viele). `geo_matrix(W, H, werte)` / JS `geoMatrix`: Rahmenpunkt (Pixel nach 90°) → Quellpunkt; Kette
rückwärts: Geraderichten zurück → ÷R (halbe lange Kante) → Versatz → ÷(Skala·Aspekt) → Perspektive
`[[1,0,0],[0,1,0],[−ah,−av,1]]` (av = −vertikal/200) → ×R. Endpass: `uniform mat3 M` statt Winkel; PIL:
`Transform.PERSPECTIVE` (8 Koeffizienten aus `M · T(Zuschnitt)`). `passend`/`_drinnen`/`einpassen` nehmen `werte`:
ohne Perspektive wie bisher geschlossen, mit Perspektive Ecken durch `M` prüfen und den größten Rahmen um das Bild der
Quellmitte per Halbierung suchen (die gültige Fläche ist ein konvexes Viereck, Ecken genügen). Panel: Bereich
`geometrie` mit `data-g`-Reglern (`BEARB_GEO_REGLER`), damit `[data-r]` die Ton-Regler bleiben.

**Upright:** `entwickeln.upright(img, modus)` — Bild auf 800 px, Gradienten, Kantenpunkte fast senkrecht
(|gx| > 2,2·|gy|) bzw. waagerecht, Hough über (Steigung ±25°, Achsenabschnitt) mit Gewicht = Gradientenstärke, bis 24
Linien mit Unterdrückung der Nachbarn; Ausgleich `b = r + v·a` (r = Kippung, v = Fluchtpunkt-Term, aus dem Modell von
`geo_matrix`). Zwei Nachmess-Runden auf dem korrigierten Rahmen (Maske ohne die grauen Ränder). „auto“ dämpft Vertikal
×0,7. Brücke `foto_upright(path, modus, drehen90)`. Test `test_upright`.

**Verlauf und Versionen:** Tabelle `foto_verlauf(id, pfad, art 'schritt'|'version', name, rezept, am)`.
`cfotos.rezept_setzen(…, was)` schreibt bei jeder echten Änderung einen Schritt (Name aus `verlauf_name(alt, neu)`, i18n
`bearb.*`; höchstens `VERLAUF_MAX` = 100 je Foto). Brücken `foto_verlauf`, `foto_version_anlegen`,
`foto_version_loeschen`, `foto_verlauf_anwenden(path, id|None)` (setzt das Rezept über `foto_rezept_speichern` mit
„Zurück zu: …“). UI: Reiter `[data-fg="verlauf"]`, `.foto-gross-verlauf`, `verlaufZeichnen` (Bildchen über
`EntwicklerGL.bildchen(werte, 96)`), `verlaufAnwenden`; ⌘Z/⇧⌘Z über `bearbSchritt` mit Stapel `bearbZ.zurueck/vor`
(gespeicherte Stände; `stapelLeise` beim Zurück/Vor selbst), `nachRezept` = gemeinsame Nacharbeit nach dem Speichern.
Test `test_bearb_verlauf`.

## Statistik als Übersichtsseite (09.10.2026)

`modules/library/ui/module.js` `renderStats()`: Kennzahlen (`.st-kpi`, Ring `.st-ring` gemacht/geplant), `stKurveHtml(s)`
(SVG, Balken km + Linie Anzahl, zweite Achse; `_stKurve` = jahre | monate (aus `act_by_month`, letzte 24) | gesamt
(aufsummiert), gemerkt als `st_kurve`), Bewegungsarten (`ACT_SYMBOL`), `stMonateHtml(s)` (Jahre × 12, fünf Stufen),
Startpunkte + `stOrteKarte()` (Nachtkarte, nicht bedienbar, Koralle-Punkte nach Anzahl; `_stKarte` wird bei
Neuaufbau und Modulabbau entfernt), längste Touren → `rzTourSeite.oeffnen`, darunter weiter `vergleichHtml`.
Backend: `core/library.stats` liefert bei `startorte` jetzt `lat`/`lon` (Mittel von `center_lat/lon` je Ort).
In der Statistik bekommt `.module-body` die Klasse `lib-statistik` (zwei Spalten, keine Detailspalte).
Test `test_statistik_uebersicht`.

## Strich-Symbole statt Emojis (09.10.2026)

`ui/js/icons.js` (vor util.js geladen): `RZ_ICONS` = Pfaddaten aus **Lucide 0.460.0** (ISC, Credits im Über-Fenster,
Lizenztext in `ui/vendor/NOTICE.md`), `rzIcon(name, {size, cls, fill, strich})` → SVG-Text (currentColor, Strich 1.75,
Klasse `.rz-i`). `[data-rz-icon]` in `index.html` wird beim Start gefüllt. `RZ_ZEICHEN_SYMBOL` + `rzTextMitSymbol(text)`
machen aus „📍 Ort setzen …“ in Menüs Symbol + Text (Aufrufer bleiben lesbar). Dialog-Titel sind Text (`textContent`) und
bleiben ohne Zeichen. Neues Symbol: SVG aus `lucide-static@0.460.0/icons/<name>.svg` in den Datenblock übernehmen.
Umgestellt: Archiv ausdrücklich (Reiter, Medien, Tour-Seite, Dialoge, Seitenleiste, Statistik); **alle übrigen Stellen über
den Wächter** in `icons.js`: `RZ_ZEICHEN_SYMBOL` (Zeichen → Symbolname, „punkt:#farbe“ = farbiger Punkt) und ein
MutationObserver auf `document.body` (childList + characterData), der Textknoten mit Bildzeichen vor dem Zeichnen in
`<span class="rz-zs" data-zeichen="…">` + SVG zerlegt — auch Übersetzungstexte und alles, was später per textContent kommt.
Ausgenommen (`RZ_ZEICHEN_AUS`): `.animator-viewport`, `.height-viewport`, `.overlay-preview-layer`, Karten-Marker, SVG,
Canvas, Eingaben, `[contenteditable]`, `[data-rz-emoji-ok]`; Render-Modus gar nicht. `<option>`: Zeichen fällt weg
(fehlt `value`, wird der alte Text als `value` gesetzt); `title`: Zeichen fällt weg. **Regel:** Code vergleicht nie Text mit
Emojis (`textContent === "⏸"`), sondern ein Merk-Attribut (`dataset.sym`, s. Play-/Ton-Knopf im Animator) — sonst schriebe er
bei jedem Takt neu (dann verwirft WebKit Klicks). Neue Bildzeichen in der Oberfläche: in `RZ_ZEICHEN_SYMBOL` eintragen (statischer Abgleich im
Test). Wächter `test_icons_archiv`, `test_icons_ueberall` (jedes Modul, Vorschau unberührt, Play ohne Neuschreiben).

## Ladeanzeige — Pflicht bei allem, was dauern kann (Marc-Regel 12.09.2026)

**Vorschaubilder im Raster (09.10.2026):** `fotos_thumbs` (Rastergröße) nimmt bei JPEGs ohne Cache zuerst das eingebettete
EXIF-Vorschaubild aus den ersten 64 KB (`cphotos.schnellbild_aus_kopf`, wie Schritt 3), legt es ab, setzt `thumb = 2` und
meldet die Pfade in `schnell` — die Oberfläche setzt `f.thumb = 2`, `schaerfen()` holt sichtbare scharf nach. Vorher las
jeder Aufruf ganze Dateien übers NAS (19 s für 12 Bilder neben dem Einlesen). Test `test_fotos_schnellbild` D.

**Wartesprüche (09.10.2026):** `ui/js/util.js` `_rzSpruchTick` (jede Sekunde) setzt unter jeden sichtbaren
`.ass-spinner`/`.spinner` und in jedes `.rz-status`-Fenster nach `RZ_SPRUCH_NACH_MS` (3 s) einen `.rz-wartespruch`
(`rzWarteSpruch()` würfelt `wartespruch.01–30`, kein Spruch zweimal hintereinander, Wechsel erst nach 60 s; je Platz
— id des umgebenden Elements + Zeile — 2 min gemerkt, damit ein Neuaufbau nicht neu würfelt) und räumt ihn weg,
sobald der Kringel verschwindet. Ausgenommen: der Hintergrund-Kasten `#rz-status-box`, Knöpfe, Menüs, `.lib-nav`/`.foto-nav`, Zeilen unter 240 px, `[data-kein-spruch]`,
Render-Modus. Neue Sprüche: Schlüssel in de/en/es anhängen und `RZ_SPRUCH_N` erhöhen (Test `test_wartesprueche`).

**Marc, nach dem Tester-Hänger:** „überall wo etwas geladen wird brauchen wir ab
jetzt visuelles feedback, am besten sogar mit einer ausgabe wo genau steht, was
passiert. sonst denkt jeder die app hängt, wenn es mal länger dauert."

**Werkzeug: `window.rzStatus`** (`ui/js/util.js`, Stil in `ui/css/app.css`).

**Seit 13.09.2026 ein Warte-Fenster in der Mitte** (Marc: „bei allem wo man warten
muss muss ein sichtbares modal in die mitte des bildschirms, welches genau sagt was
passiert und wenn möglich sogar einen fortschritt anzeigt. wenn kein fortschritt geht
halt eine animation"). Das ersetzt die frühere Entscheidung „kein Modal". Regeln:

- Normalfall `start()` = Fenster in der Mitte über abgedunkeltem, sperrendem
  Hintergrund (`#rz-warte-modal`). Mit Gesamtzahl: Zahl, Prozent und Balken; ohne:
  drehender Ring und wandernder Balken. Mehrere Vorgänge stapeln sich im Fenster.
- Arbeit, auf die niemand wartet (Foto-Bestand lesen, Raster-Vorschaubilder), gibt
  `hintergrund: true` mit und bleibt der Kasten unten rechts (`#rz-status-box`).
- Das Fenster erscheint erst nach 300 ms — Schnelles blitzt nicht. Folgt Arbeit, die
  den Hauptfaden blockiert: vorher `await rzStatus.gemalt(id)` (zeigt sofort, wartet
  zwei Frames).
- `fertig()` schließt nach 0,7 s; `fehler()` bleibt mit OK-Knopf stehen (max. 12 s).
- Animationen nur über `transform` — die laufen im Compositor weiter, auch wenn das
  Skript gerade beschäftigt ist.
- **`rzWarten(name, fn)`** für einzelne Brückenaufrufe, auf die man wartet: `await rzWarten("gpxinspect_save", () => api().gpxinspect_save(...))`. Titel/Text aus i18n `warte.<name>.titel/text`, deutsche Rückfalltexte in `_WARTE_DE` (`ui/js/util.js`). Schließt ohne Meldung, sobald die Antwort da ist; Fehler meldet weiter der Aufrufer. Bewusst NICHT für: Arbeit, die beim Bearbeiten von selbst läuft (Vorschauen, Auto-Checks, Endlos-Blättern), Aufrufe, die erst einen Systemdialog öffnen, und Wege mit eigenem Fortschritt (`tourenLadeModal`, Drop-Import, Render). Solche Stellen tragen `// warte-ok: <Grund>`. Stand der Durchsicht 13.09.2026: 63 Vorgänge, 14.09.2026: 98.
- **Sofort-Sperre (14.09.2026):** Ein modaler Vorgang sperrt ab `start()` — die ersten 300 ms unsichtbar (`.ist-sperre-leise`, Warte-Mauszeiger), danach sichtbar. Ein Capture-Listener auf `document` schluckt Klicks, Doppelklicks, Rad, Kontextmenü, Drag/Drop und alle Tasten außerhalb des Wartefensters; nur „Abbrechen“ im Fenster bleibt bedienbar. `window.rzWartet()` sagt, ob gerade gewartet wird; Menübefehle aus der nativen Menüleiste (`_trigger_js`) laufen dann nicht. Wächter `tests/test_warte_sperre_sofort.py`.
- **Doppelstart-Sperre im Backend:** `@_nur_einmal("gruppe")` (app.py) lehnt einen Aufruf ab, solange einer derselben Gruppe läuft (`{"ok": false, "grund": "laeuft_bereits"}`), statt ihn einzureihen. Gruppen: `bibliothek`, `archiv_ordner`, `archiv_import`, `archiv_papierkorb`, `projekte`, `cloud_papierkorb`, `installation`, `kachel_cache`, `fotos_ordner`. Jeder neue Vorgang, der Dateien bewegt oder löscht oder lange läuft, bekommt eine Gruppe. Wächter `tests/test_doppelstart_sperre.py`.
- **Jeder Brückenaufruf braucht eine Entscheidung (14.09.2026):** Die Durchsicht aller ungeschützten Aufrufe hat jeden in eine Klasse gelegt. `warten` → `rzWarten` + Eintrag in `_WARTE_DE` + i18n `warte.<name>.*` (u. a. Bibliothek umziehen/festlegen/sichern/erneut, Tour in den Papierkorb, Projekte anlegen/öffnen/löschen/importieren/exportieren, Versionen, Cloud-Papierkorb, Kachel-Cache, Selbst-Installation, Höhenprofil laden — 98 Vorgänge). `schnell`, `hintergrund`, `dialog` → Eintrag mit Grund in `OHNE_WARTEFENSTER` in `tests/test_ladefeedback.py`. Einzelstellen, die vom Namen abweichen, tragen `// warte-ok: <Grund>` (Systemdialog, eigener Fortschritt per rzStatus, Suche beim Tippen). Ein neuer Aufruf in keiner der drei Listen lässt den Wächter mit „neuer Brückenaufruf ohne Wartefenster-Entscheidung“ scheitern.
- **Dialog, dann lange Arbeit:** Der Systemdialog (`bibliothek_ordner_waehlen`, `pick_file` …) bleibt ungewickelt; der lange Folgeaufruf (`bibliothek_umziehen`, `bibliothek_festlegen`) läuft durch rzWarten. Steckt Dialog und Arbeit in EINEM Aufruf (`bibliothek_zip`, `projekt_exportieren`, `projekt_importieren`, `export_current`), wird der ganze Aufruf gewickelt — das Fenster liegt dann hinter dem Systemdialog. Seit 06.10.2026 trennt die ZIP-Sicherung beides: `bibliothek_zip_ziel()` zeigt nur den Dialog (ungewickelt), danach läuft `bibliothek_zip(alles, ziel, vorschau)` durch rzWarten — die Meldung „wird gesichert“ erscheint erst nach der Wahl des Orts.
- **Schleifen:** Nie ein Fenster je Element. Die ganze Schleife bekommt EIN `rzStatus.start(id, { gesamt })` mit `schritt()` je Element und `ende()` im `finally` (Beispiel `trashViele` und Doppelte wegräumen in `modules/library/ui/module.js`). Braucht die Schleife zwischendurch eine Rückfrage (`rzConfirm`), vorher das Fenster schließen — es sperrt sonst auch die Rückfrage.
- **`laeuft_bereits`:** Lehnt das Backend einen Doppelstart ab, zeigt die Oberfläche `r.error` als Hinweis — Aufrufer dürfen die Antwort nicht verschlucken.
- Wächter: `tests/test_ladefeedback.py` (Mitte, Sperre, Prozent, Ring, Fehler, Hintergrund, rzWarten samt Abdeckung aller Tabellen-Vorgänge und Entscheidung für jeden Brückenaufruf),
  `tests/test_schilder_viele.py` (Fenster zählt beim Öffnen von 2830 Schildern mit).

```js
window.rzStatus.start("fotos", { titel: t("photos.laden_titel", "Fotos"),
                                 text: t("photos.laden_text", "Vorschaubilder …"),
                                 gesamt: n, abbrechen: true });
window.rzStatus.schritt("fotos", { n: i, text: "…" });   // Zahl + Balken
if (window.rzStatus.abgebrochen("fotos")) return;        // Abbruch-Knopf
window.rzStatus.fertig("fotos", "…");                    // oder .fehler(id, text)
```

**Die Regel für neue Bedienungen:** Jeder Weg, der auf die Brücke, auf die
Platte oder ins Netz geht und länger als etwa eine Sekunde dauern kann, zeigt
(1) **dass** etwas läuft, (2) **was** gerade läuft, (3) **wie weit** es ist,
sobald die Gesamtzahl bekannt ist, und (4) einen **Abbrechen**-Knopf, wenn ein
Abbruch möglich ist. Ohne Gesamtzahl dreht sich der Ring und der Balken wandert, statt eine Zahl zu
erfinden.

**Und: lange Arbeit in Häppchen.** Ein Brückenaufruf über tausende Dateien ist
auch mit Anzeige falsch — er liefert erst am Ende etwas. Beispiel
`_animPhotosRefreshThumbsAfterRestore` (`modules/animator/ui/module.js`): 50
Fotos je Aufruf, Zwischenstand alle vier Häppchen in die Liste, Abbruch zwischen
den Häppchen, ein neuer Lauf überholt den alten (`_animFotoLadeLauf`).

**Warum diese Regel entstand (gemessen am 12.09.2026).** Ein Beta-Tester hatte
2830 Fotos in einem Projekt. Beim Öffnen holte die App alle Vorschaubilder in
EINEM Aufruf: 63 s auf interner SSD, auf seiner externen Platte Minuten — ohne
ein Zeichen auf dem Schirm. Er hat viermal abgebrochen und die App für kaputt
gehalten; weil er abbrach, füllte sich der Vorschaubild-Cache nie, und es begann
jedes Mal von vorn. Mit Cache dauert derselbe Vorgang 1,7 s.

## Die Bibliothek springt ein, wenn die Quelldatei fehlt (12.09.2026)

**30.11.2026 (v0.9.868) — an einer Stelle für alle Leser:** `Api._ensure_gpx(path)` nimmt bei fehlender Datei
`_bibliothek_ersatz(path)`; damit lesen Tour-Seite (`tour_seite_daten`), Inspektor, Kartenbild, Web-Karte, Reise-Seite …
die Bibliothekskopie (vorher nur `animator_load_gpx`). Projekte: `_tour_pfad_aufloesen` fällt zuletzt auf
`Api._version_pfad(geo_hash)` zurück (betrifft `projekt_aktivieren` ohne `gpx_paths` und `projekte_liste.exists`).
`clib.punkte_lesen` (Logbuch, Track-Check, Einteilung) fragt bei fehlender Datei `clib.ERSATZ_HOOK` (gesetzt in
`Api.__init__` → `_bibliothek_ersatz`); im Klicktest stand sonst rechts auf der Tour-Seite weiter „[Errno 2] No such file“.
Anlass: Nutzer brachte seine Bibliothek per ZIP auf einen zweiten PC, die Tracks lagen dort nicht unter H:\\Data\\Tracks.
Test `tests/test_bibliothek_quelle_fehlt.py` (Gegenprobe alt: 4 FAIL).

**30.11.2026 (v0.9.869) — `Api._gpx_vorhanden(path)`:** Original, sonst Bibliothekskopie, sonst "". Ersetzt das reine
`Path(p).exists()` dort, wo es VOR `_ensure_gpx` stand und die Tour still übersprang: `webkarte_prepare/-export`
(Haupttrack + `tracks`), `tourmap_export_html`, `heightanim_export_html`, Animator-Render (Zusatz-Touren werden auf die
Kopie abgebildet), Höhen-Render, Raffungs-/Stützstellen-Schätzung, `session_open_for_menge`, `projekte_liste.pfade_ok`,
`export_current*`, `projekt_exportieren`. Die Web-Karte (`modules/web-karte/ui/module.js`, `exportBasisPfad()`)
exportiert ohne geladenen Haupttrack mit dem ersten hinzugefügten als Basis. Test
`tests/test_bibliothek_zweiter_pc_webkarte.py` Teil A (Gegenprobe alt: 5 FAIL).
`Api._ausgabe_stamm(p)` gibt Render-/Export-Dateien den Tournamen statt des Kürzels der Kopie (`<16 hex>` → `_track_exportname`); `_bibliothek_ersatz` meldet „[ersatz]“ nur einmal je Pfad. Nach dem Umbiegen der Foto-Pfade holt `nachUmbiegen()` (ui/js/fotos.js) die Ordnerliste frisch (Hinweis „Nicht erreichbar“ verschwindet) und nennt `n_fotos`.

`animator_load_gpx` prüft vor dem Parsen, ob die Datei existiert. Fehlt sie,
sucht `_bibliothek_ersatz` die Tour über ihren Pfad im Archiv, holt den
`geo_hash` und packt die Version aus dem Bibliotheks-Speicher aus
(`Api._version_pfad`). Das Ergebnis trägt dann `ersatz: {quelle, fehlt, pfad,
name}`; die Oberfläche sagt es dem Nutzer (`ui/js/gpx-bar.js`), statt still
etwas anderes zu laden.

Anlass: Der Tester hatte seine Exportdatei gelöscht und neu exportiert; sein
Projekt zeigte weiter auf den alten Pfad und lief mit „Reisezoom kann GPS-Daten
nicht laden" auf — obwohl die Tour vollständig in der Bibliothek lag. „Die
Bibliothek ist die Wahrheit" muss auch für den Ladeweg gelten.

## „Dieselbe Tour, andere Datei" wird gesagt (12.09.2026)

`session_open_for_track` liefert zusätzlich `bekannt: true`, wenn dieser
Streckenverlauf schon ein Projekt hat. `sessionActivate` (`ui/js/util.js`) zeigt
dann einen Hinweis, sofern der Dateiname vom Tour-Namen abweicht. Grund: Der
Tester exportierte dieselbe Reise neu, landete im vorhandenen Projekt
„Schottland" und schloss daraus, er könne keine Tracks mehr auswählen. Die
Identität über den Streckenverlauf ist richtig (siehe Session-Modell), aber sie
muss sichtbar sein.

## Übersetzen, Abschnitte, sichtbare Befunde (12.09.2026, v0.9.690)

Drei zusammenhängende Änderungen am Track-Check, alle aus einer einzigen
Beta-Tester-Reise: 39 Tage Womo mit Spaziergängen und zweimal Nordsee-Fähre.

**1. „Übersetzen" ist eine eigene Befund-Art** (`uebersetzen`, grau, nie
repariert). `core/trackcheck.uebersetzen` erkennt ein einzelnes Segment ab
`UEBERSETZEN_MIN_M` (10 km), das nicht zurückkehrt und dessen Tempo zur Distanz
passt: unter 300 km höchstens 216 km/h (Fähre, Autozug, Tunnel), darüber bis
Fluggeschwindigkeit. Diese Segmente nehmen an Sprung- und Lücken-Erkennung nicht
mehr teil.

*Warum es das braucht:* Vorher entschied die **Pausenlänge** über die Art.
Dieselbe Fähre wurde einmal von der Nachtpausen-Regel verschluckt (5 h, > 2 km)
und einmal beinahe zum Ausreißer (18 min). Gleiches Ereignis, zwei Urteile.

*Zwei Fallen, die beim Bauen zuschnappten:*

- **Die Rückkehr-Prüfung darf nicht den Nachbarn ansehen.** Direkt hinter der
  Ankunft lag in der echten Datei ein einzelner falscher Punkt zurück im
  Abfahrtshafen. Ein Blick auf `i+2` hätte die echte Überfahrt als Ausreißer
  verworfen. Gezählt wird jetzt über ein Fenster (`i+2 … i+7`): wo der Track
  **bleibt**, entscheidet.
- **Ein Punkt zwischen zwei weiten Sprüngen ist kein Hafen.** Ohne diese Regel
  wurde genau jener falsche Punkt selbst zum „Übersetzen".

**2. Schwellen je Abschnitt** (`abschnitte`, `_median_je_punkt`).
Geschnitten wird an Etappengrenzen, langen Pausen und Übersetzen; jeder
Abschnitt ab `ABSCHNITT_MIN_PUNKTE` (20) bekommt seinen eigenen Median, kürzere
erben den Gesamt-Median. `sprung_gruppen` nimmt die Tempo-Schwelle daraus.

*Gemessen an der Tester-Reise:* global lag die Schwelle bei **539 km/h** — in
den Fußabschnitten konnte nie etwas auffallen. Jetzt reicht die Spanne von
7,3 m/s (Gehen) bis zu den Fahrabschnitten.

**3. Jeder Befund trägt seine Fundstellen** (`stellen`, gedeckelt auf 300, plus
`stellen_gekappt`). Der Inspektor markiert sie auf Klick in Magenta
(`fund`-Eigenschaft der Punkt-Ebene, eine Farbe, die sonst nirgends vorkommt),
springt sie der Reihe nach an, und unter jeder Befund-Zeile steht ein Satz, was
die Reparatur **tut** (`_TC_REPARATUR`, i18n `trackcheck.rep_*`).

Marc dazu: „im inspektor muss klar und deutlich gekennzeichnet werden, was er
als fehler erkennt und wie er es reparieren würde."

**4. Lücken-Profil je Abschnitt.** `gpxinspect_route_gaps(gaps, profile)` nimmt
`profile` jetzt auch als **Liste** — eine je Lücke. Die Oberfläche misst das
Tempo um jede Lücke herum (`_tempoUm`, 150 Punkte je Seite, Pausen über 10 min
zählen nicht mit) und wählt walking / cycling / driving. Eine Handauswahl im
Feld „Lücken füllen als" schlägt das weiterhin.

Wächter: `tests/test_uebersetzen_abschnitte.py` (gebaute Tracks, keine fremden
Reisedaten).

## Fotos auswählen statt alles nehmen (12.09.2026)

`PhotoPins.waehlen(photos, opts)` (`ui/js/photos.js`) öffnet eine Liste mit
Vorschaubildern, Aufnahmezeit und Häkchen und liefert die Auswahl als Promise
(leeres Array = abgebrochen). Sie hängt vor jedem Weg, der Fotos ins Projekt
holt: `_animPhotosLoadFromPaths`, `_animPhotosLoadFromGeotagger` und
`_animSignsAddPhotosFromBridge` (letzteres gilt auch für die Tour-Map, die
dasselbe Modul spiegelt).

**Vorauswahl:** bis `WAHL_ALLE_BIS` (60) alles, darüber `WAHL_VORSCHLAG_MAX`
(40) gleichmäßig über die nach Aufnahmezeit sortierte Liste verteilt. Der Text
im Dialog nennt beide Zahlen und den Grund.

**Warum:** Marc: „ich hab ‚aus geotagger übernehmen‘ eh so verstanden, dass man
da aus einer liste auswählt." Der Knopf nahm aber alles, was der Geotagger hielt
und was Koordinaten hatte. Ein Beta-Tester hatte gerade 2842 Fotos geotaggt und
bekam damit 2830 Fotos ins Projekt — und im Animator wird aus jedem Foto ein
**Schild**. Das war die Ursache des Animator-Hängers, den wir vorher nur
abgefedert hatten (Häppchen + Ladeanzeige).

Wächter: `tests/test_foto_auswahl.py` (300 erzeugte Fotos, echte Brücke, echte
Oberfläche).

## Tausende Foto-Schilder im Speicher (14.09.2026, v0.9.712)

Nachttest mit dem Projekt des Beta-Testers (2830 Foto-Schilder): Der Probelauf trieb den WebContent-Prozess auf
32 GB (`[com.apple.WebKit:MemoryPressure] … Killed`, die Seite lud sich neu). Gemessen mit einem Wrapper um
`map.style.imageManager.getImages`: 190 Aufrufe, 18 GB kopierte Bilddaten in 8 s. Jeder `setFilter` auf der
Schilder-Ebene lässt MapLibre alle Kacheln neu bauen; jede Kachel holt per `getImages` Klone ALLER sichtbaren
Schild-Bilder (`data.clone()` + postMessage). Die Aufträge stauen sich im Worker.

- `ui/js/sign_draw.js` `rzSignApplyFrame`: ab `RZ_SIGN_BILD_VOLL` (200) Metas bleibt der Filter offen
  (`setFilter(lyr, null)`), Sichtbarkeit über `feature-state op` (Paint, kein Neubau). Darunter unverändert.
- `rzSignDpr(n)`: Pixelmaß der Bild-Schilder `2·√(200/n)` (min. 0,5), `o.__dpr` an `rzDrawSign`; `pixelRatio`
  folgt, die Größe auf dem Bild bleibt. Vorschau (`_animSignsAttachGPU`, `_animSignsDprBild`) und Render
  (`core/animator.py` signs_block) rechnen gleich.
- `_animSignVorrastern`: bei > 200 Bildern rastern die Schilder beim Laden ihres Vorschaubilds; der Kartenaufbau
  kommt einmal am Ende statt alle 0,4 s (sonst 12 s Stillstand bzw. Kopiersturm).
- Wächter: `tests/test_schilder_viele.py` misst jetzt zusätzlich zwei Probeläufe (kopierte MB, Footprint
  des Web-Prozesses ≤ 8 GB, Schilder gezeichnet). Kopfloser Prüfstand zum Eingrenzen:
  `tests/probe_schilder_speicher.py` (Wrapper um getImages/setFilter/addImage, `RZ_LAEUFE`, `RZ_SEK`, `RZ_AUS=1` = Schilder aus).

## Cloud gehört zu einer Bibliothek (14.09.2026)

`ARCHIV_KENNUNG` ist für alle Bibliotheken „haupt“. Der Marker `cloud_zustand.json` trägt jetzt `bibliothek`
(aufgelöster Pfad). `_cloud_bibliothek_passt()` prüft vor jedem Abgleich (`_cloud_sync_einmal`, Wächter
`_cloud_auto_lauf`, `cloud_herunterladen`), bevor der Schlüsselbund gefragt wird. Alte Marker ohne Vermerk
binden die aktive Bibliothek nur am Standardort oder wenn sie die einzige bekannte ist. `bibliothek_umziehen`
zieht die Bindung mit. Wächter `tests/test_cloud_eine_bibliothek.py`.

## Import zeigt die Tour, Quellenzeile Englisch (14.09.2026)

- `modules/library/ui/module.js` `importSingleFiles` merkt `_importZeigen` (geo_hash je Datei aus
  `library_import_pruefen`, Archiv-Pfade aus `library_import_files`); nach dem Scan (`pollScan`) oder sofort,
  wenn nichts kopiert wurde bzw. alles bekannt war, ruft `importErgebnisZeigen()`: Ordner-Fenster zu,
  Touren-Bereich, `scope=all`, Sammlung 0, `filterZuruecksetzen()` (aus dem Zurücksetzen-Knopf gezogen),
  Karte/Statistik → Kacheln, `library_query(zuerst_geo)` stellt die Touren nach oben (`core/library.query`,
  nur ORDER BY; `library_stats` wirft den Schlüssel weg), dann `select()` bzw. `_multi`.
- `core/bibliothek.version_ablegen`: Zwischendatei je Aufruf (pid+Thread+Zufall) statt `.tmp<pid>` —
  zwei gleiche Dateien im Import-Ordner scheiterten sonst am gemeinsamen Umbenennen.
- Quellenzeile: eigene Vorsilben englisch (`core/mapstyles.py`, `core/kartenquellen.py` onscreen_credit,
  `ui/js/util.js` Terrain/Topo, `ui/vendor/ofm-liberty-overlay.json` via `scripts/update_ofm_overlay.py`,
  Blog-Export `core/tourmap_html.py`/`tourmap_leaflet.py`). Lizenz-Wortlaute (dl-de „Datenquelle: …“,
  basemap.at, GeoSN …) bleiben unverändert. `_stackAttribution`/`stack_attribution` schneiden
  „Aerial imagery: “ bei weiteren Regionen ab.
- Wächter: `tests/test_archiv_import_zeigt_tour.py` (WebKit, echte Brücke, Testbibliothek).

## Tester-Meldungen 18.–20.09.2026 (v0.9.720)

- **Foto-Schilder, Schärfe.** Vorschau: `_animSignEnsureImage` lädt erst das gespeicherte `thumb`
  (aus „Fotos hinzufügen" nur 128 px) und holt über `nachschaerfen()` einmal je Schild das
  600-px-Bild nach, wenn die Kante < Bedarf ist. Render: `_sign_schaerfe(n, render_scale)` =
  `min(render_scale, √(200/n))`, je Schild `_sign_bild_dpr_fuer` (Deckel
  `SIGN_BILD_RENDER_MAX_PX` = 1440 px Bildbreite — größer bläht den Symbol-Atlas auf, Software-GL
  hat 8192 px). Der JS-Block im Render rechnet dasselbe (`__schaerfe`, `__dprFuer`) — bei Änderung
  beide pflegen. `addImage(pixelRatio = dpr)` hält die Größe gleich. Cache-Stufen 600/1000/1440
  (`_sign_cache_px`). Die Vorschau bleibt bei 600 px.
- **Etappenfarben.** `segMaskExpr` (Vorschau) / `__rzSegMask` (Render) liefern mit `tour_colors`
  auch OHNE Lücke in der Spanne einen (konstanten) Verlauf, sonst lief Etappe 1 in `line_color`.
  Die Lücken tragen ihre Original-Indizes (`[a, b, ra, rb]`). Bedienung: `_etappenFarbenZeichnen()`
  (`#anim-etappenfarben`), gezeichnet nach Track-Laden, nach Undo und nach dem Zusammenführen.
- **Verlauf + Etappen:** `gradLueckenStanzen` (Vorschau) / `__rzGradLuecken` (Render, `_GRAD_LUECKEN_JS`) stanzen die
  Verbindungsstücke durchsichtig in den fertigen Verlauf; der Schatten bekommt auch im Verlauf-Zweig seine Maske.
- **Farbverlauf aus:** `_gradStand.leer` wird im Verlauf-Zweig gelöscht.
- **Export-Name:** `Api._export_namensvorschlag` (Tour-Name → Bibliothek → Dateiname).
- **Zusatzspuren:** ▲▼ in `_ghostListeZeichnen`; `ghosts_laden(aus_dialog=True)` sortiert natürlich.
- Wächter: `tests/test_tester_meldungen_0920.py`.
- **Ein Render-Weg (seit 0.9.752):** Videos, Einzelbilder und Transparenz laufen über die Szene (`core/szene.py` =
  Vorschau kopflos, Pixeldichte dsf·ss); der klassische Weg über `core/animator.py` ist entfernt (Audit E-13). Szene: `_animSignDprFuer` (Pixelmaß je Schild nach `devicePixelRatio`), `nachschaerfen(im, fertig)`
  wartet im Render-Modus auf das große Bild, `__rzSchilderLaden` → `schilderLaden` in `__rzAnimBereit`.
- **Glätten:** `rzApplyMapSmooth(map, sigmaGerätePx, vorEbene)` in `ui/js/rz-mapadjust.js` — Ebene `rz-glaetten` direkt unter
  `anim-signs-lyr`. Klassisch: `__glSigma` im Schild-Block, CSS-Filter nur ohne Schilder. Szene: CSS-Style `#rz-render-blur`
  wird entfernt, sobald die Ebene liegt. Messskripte der Sitzung: 4K, Streifenfoto, Kantenstärke Schild/Karte.
- **Archiv:** `n_merged` mit `haupt`/`hidden`; `_offeneTourMerken` / `_offeneTourSchliessen` in `modules/library/ui/module.js`.

## Update ohne Neuinstallation — `core/selbstupdate.py` (27.09.2026, v0.9.732)

Marc: „können wir vielleicht auch ohne Neuinstallation updaten? falls ja, bau das so." — ersetzt die
Entscheidung vom 19.06.2026 („bewusst kein Selbst-Update").

- **Suche:** `Api.check_for_update(force)` wie bisher (Manifest auf reisezoom.com, 12-h-Bremse, GitHub als
  stiller Rückfall), liefert zusätzlich `selbst` = `Updater.moeglich()` → `{ok, art: bundle|installer}` oder
  `{ok: False, grund: rechte|nicht_installiert|nicht_gebuendelt|plattform}`.
- **Oberfläche:** `openUpdateModal()` in `ui/js/app.js` — eigenes Fenster (stapelt über dem Über-Dialog):
  suchen → aktuell / verfügbar → Fortschritt (Poll `update_status` alle 400 ms) → bereit → „Jetzt neu starten"
  bzw. „Jetzt installieren". Vorher landete das Ergebnis der manuellen Suche nur im Banner HINTER dem offenen
  Über-Dialog („der Dialog hängt"). Menü: **Hilfe → Nach Updates suchen …** (`_check_updates_from_menu`).
- **Brücke:** `update_starten` (Manifest → `paket_aus_manifest` → Version > eigene → Team-ID des laufenden
  Bundles → `Updater.starten`), `update_status`, `update_abbrechen`, `update_anwenden` (Helfer/Installer
  starten, dann `webview.windows[0].destroy()` → normaler Schließweg `_on_closing`).
- **Mac:** Paket nach `APP_SUPPORT/_update/`, Größe + SHA-256 aus dem Manifest, DMG `hdiutil attach -readonly
  -nobrowse` → `ditto` nach `<Bundle-Ordner>/.Reisezoom GPS Studio.app.update` (gleicher Datenträger →
  `mv` ist ein Umbenennen) → `codesign --verify --deep --strict` + **TeamIdentifier muss dem laufenden Bundle
  gleichen** + CFBundleShortVersionString = Manifest-Version. Erst dann `bereit`.
  Helfer (`helfer_skript`, /bin/sh, abgekoppelt): wartet per `kill -0` auf die PID (max. 120 s), `mv` altes
  Bundle nach `$HOME/.Trash/Reisezoom GPS Studio <alte Version>.app`, `mv` Staging an den Platz, `lsregister -f`,
  `open -n` (Test-App: mit `--env` für RZ_APP_ORDNER/RZ_CLOUD_ABLAGE/RZ_CLOUD/RZ_UPDATE_MANIFEST_URL). Schlägt
  ein `mv` fehl, kommt das alte Bundle zurück. Log: `logs/update.log`. **Das laufende Programm überschreibt sich
  nie selbst** (PyInstaller lädt Module/Dateien bei Bedarf aus dem Bundle nach).
- **Windows:** geprüfter Installer (Inno Setup, gleiche AppId → ersetzt) wird mit DETACHED_PROCESS gestartet,
  die App beendet sich. Nicht still (`/SILENT`): braucht Admin-Rechte, und ohne Windows-Testrechner ist ein
  stiller Austausch samt Neustart nicht prüfbar.
- **Nicht möglich** (→ „Herunterladen"): kein Bundle (Entwicklermodus), App-Translocation oder Start aus
  /Volumes, Bundle-Ordner nicht beschreibbar, laufendes Bundle ohne Developer-ID (ad-hoc). In einer **Test-App**
  (RZ_APP_ORDNER) nur, wenn das Bundle selbst unter einer Testrechner-Wurzel liegt — nie /Applications.
- **Dauer je Schritt (08.10.2026):** `_Uhr` schreibt `[dauer] laden + Prüfsumme: … s (… MB, … MB/s)`,
  `DMG einhängen`, `kopieren`, `DMG aushängen`, `Signatur prüfen`, `Team und Version`, `Quarantäne` ins app.log und
  am Ende `Update X: bereit — … · gesamt … s` (auch als `dauer` im Status). Der Helfer schreibt „App beendet nach N s“.
  Lokal gemessen (Mac mini, 602-MB-Bundle): ditto 0,2 s (APFS-Klon), `codesign --verify --deep` 0,6 s — beim Nutzer
  zählen Download und das Auspacken aus dem DMG.
- **Prüfstand:** `RZ_UPDATE_MANIFEST_URL` (nur mit RZ_APP_ORDNER) + `http://127.0.0.1` erlaubt.
  `tests/test_selbstupdate.py` (Manifest, Download mit Prüfsumme/Größe/Abbruch, echte DMG mit Developer-ID- und
  ad-hoc-signierter Mini-App, Helfer wirklich ausgeführt mit eigenem HOME), `tests/test_update_dialog.py`
  (WebKit: Fenster oben, beide Versionen, Grund, Ablauf bis `update_anwenden`, Hilfe-Menü).
  Echt-Durchlauf 27.09.2026 auf dem Mac mini: Probe-App 0.9.732 in `~/GPS-Studio-Test/Update-Probe`, lokales
  Manifest + DMG 0.9.733 → Banner → Update-Fenster → laden/prüfen (4 s) → Neustart → Bundle ausgetauscht,
  0.9.733 läuft als Test-App, alte Version im Papierkorb.
- **Layout-Fix dazu:** `body` hat vier Grid-Zeilen (`56px auto auto 1fr`), Top-Bar/Update-Banner/Quelldatei-
  Banner/`#main` sitzen fest darin. Vorher (`56px 1fr`) fiel ein sichtbares Banner in die 1fr-Zeile und wurde
  halb so hoch wie das Fenster.

## Korrekturen aus dem 7-Tage-Audit (05.10.2026, 0.9.781)

Kennungen (A-…, B-…) stehen als Kommentar an den Code-Stellen.

**Sperren (B-3/A-1).** Die gemeinsame Bibliotheks-Verbindung gehört `clib._DB_LOCK` (RLock). Alle `fotos_*`-Brücken,
die sie benutzen, bekommen nach der Klassendefinition `_db_gesperrt` übergestülpt (pywebview reicht `arguments`
durch, das Umhüllen ist sicher). Die Index-Verbindung, die Matrix und der Treffer-Cache der Inhaltssuche gehören
`Api._inhalt_lock`. **Reihenfolge immer DB → inhalt**, nie umgekehrt. `cfotos.db_sperre()` gibt die Sperre für Code
in `core/fotos.py`; `ordner_liste` hält sie nur für die Datenbank, nicht für die Laufwerksprüfung.

**Volltext (B-1/B-2).** `fotos_fts2` (FTS5, trigram) ist über die rowid an `fotos` gekoppelt, Trigger
`fotos_fts2_ai/ad/au`; die alte Tabelle wird in `schema_anlegen` einmal ersetzt und neu befüllt. Kein VACUUM, kein
`INSERT OR REPLACE` und keine Pfadänderung per UPDATE auf `fotos` — sonst wandert die rowid weg.

**Inhaltssuche (A-2…A-11, K-13).** Index-Meta trägt `index_kennung` (Schema, Repo, Revision, Dimension,
Vorverarbeitung); `index_pruefen` leert bei Abweichung. `Matrix.aktuell(idx, dim) -> Stand` (Pfade, Positionen,
Matrix gemeinsam, vorbelegt, falsch lange Zeilen übersprungen). `_render_laeuft` kennt Animator **und** Tour-Map.
Löschen/Ersetzen nur über `_ds` (Bereich `ART_CACHE`). Download mit `context=net.ssl_context()`.
Wächter `tests/test_inhalt_kern.py` läuft ohne Modell (eigener HTTP-Server, Spiegel 404 → Rückfall, SHA, Range).

**Kachel-Sicherung (K-2/G-6/E-5).** `core/tileproxy.py`: `DIENST_TOT_NACH = 6` Fehlschläge in Folge → Dienst
`DIENST_TOT_S = 120` s „tot": neue Kacheln sofort als Ersatz aus `_aus_speicher`/Ersatzbild, ohne Netz; danach ein
Probeversuch. Ein Faden `kachel-nachholen` statt eines Timers je Kachel; `ERSATZ_MAX = 500`, `FEHL_VERGESSEN_S`.
`stoerungen_zuruecksetzen()` beim Render-Start; das Render-Ende hängt `render.kacheln_fehlten` an den Status.
Wächter `tests/test_kachel_sicherung.py`.

**Speicher (E-1/E-2).** `core/clips.py`: `CACHE_MAX_BYTES` 2 GB, `CACHE_MAX_TAGE` 30, `utime` bei Treffer,
`aufraeumen`/`aufraeumen_gedrosselt`; Start-Faden `speicher-aufraeumen` (+ `_renders_aufraeumen`).
Wächter `tests/test_speicher_aufraeumen.py`.

**Abspielkopie für die Großansicht (10.11.2026).** Spielt das WebView ein Video nicht (Windows: HEVC ohne Store-
Erweiterung — dabei kommt kein `error`, nur Ton, `videoWidth === 0`; sonst AVI/MKV/10 Bit), ruft `ui/js/fotos.js`
(`grossZeigen`, Zweig `quelle === "original"`) nach `loadedmetadata` ohne Bildbreite oder bei `error` die Brücke
`fotos_video_abspielkopie(path)`. Die rechnet über `core/clips.py abspielkopie()` einmal H.264/AAC, `yuv420p`, höchstens
720 px hoch, `+faststart`, in `clip_cache/<schlüssel>/f_abspiel_720/abspiel.mp4` (+ `fertig`; Sperre je Datei, damit
zwei Anfragen nur einmal rechnen; Ordner `f_*` → `aufraeumen` begrenzt ihn mit), und liefert sie über `serve_media`.
Währenddessen Spinner + Text im Hinweisfeld, `_vm("video_umwandeln")` für das Wartefenster. Scheitert die Kopie, kommt der
bisherige Hinweis (`videoGehtNicht`, Windows mit Store-Link). Test `tests/test_video_abspielkopie.py` (10-Bit-HEVC wie DJI).

**Foto-Einlesen (B-4…B-10, E-3, G-2, G-3).**
- `medien_pruefen(..., unlesbar=set)` sammelt Verzeichnisse, deren `scandir` scheiterte; `durchgang1` markiert nur in
  Ordnern, die zum Schluss noch `is_dir` sind, und nie unter einem unlesbaren Verzeichnis „fehlt". Jede Minute eine
  Logzeile „Schritt 1 (…): n Dateien in m Ordnern …".
- `_bild_versuch` → `ok = None`, wenn die Datei nach dem Fehlschlag nicht (mehr) da ist: `thumb` bleibt 0.
- `erreichbare_ordner(conn)`, `_nur_ordner(liste)`: `ohne_bild(conn, ordner)` und `durchgang3(..., ordner=None →
  erreichbare)`; `was_zu_tun` zählt „ohne Bild" nur dort.
- `etappen(path)`: Datei höchstens alle `ETAPPEN_PRUEFEN_S = 30` s neu ansehen; nicht lesbar → das Gemerkte.
- `pfadbereich(v)` (Fotos und Touren): `(lo, hi)` für `lo < path < hi`, Backslash auch bei `C:`; `_SKIP_KLEIN`.
- `core/laufwerke.py`: `mount_tabelle()` 3 s gemerkt; `_lesbar` merkt 5 s (hängt: 30 s) und startet nie zwei Prüffäden
  für denselben Pfad.
- `_ExifToolDaemon.beenden()` (aus `_on_closing`): sperrt Neustarts, `_on_hang` meldet dann INFO statt „HÄNGER".
  `_on_closing` setzt vorher `_foto_scan_stop`/`_inhalt_stop` und loggt „Scan abgebrochen (Fenster zu)".

**Oberfläche.** `ui/js/timeline.js` `_tlSKappen`: Zeitleiste ≤ `_TL_ANTEIL_MAX = 0.6` der `.anim-canvas` (gemerkt
wird der Wunsch, angewandt was passt; neu bei `resize`). `ui/js/projects.js` `renderLabel`: wiederholt der Projektname
den Sessionnamen, kommt der Rest nach vorn. `ui/js/schnellvideo.js`: `los()` merkt `herkunft` (aktives Projekt beim
Start aus dem Animator), `abgebrochen()` öffnet es über `rz-projekt-oeffnen`. `fotos.js kopfAuffrischen` tauscht nur
geänderte Kindknoten (Klicks gehen im 900-ms-Takt nicht mehr verloren). `rzBaum.unter/verbinden` vertragen Wurzeln mit
Trennzeichen am Ende. Archiv: `jahrSpiegeln()`. Animator: `_attribIds()` hängt `openfreemap` an, wenn 3D-Häuser an sind.

**Logs (G-7).** `on_progress` (Animator- und Höhen-Render) vergleicht den Status ohne Ziffern → keine Zeile je Frame.
`core/logger.py` rotiert bei 3 MB (×5).

**Build/Release (E-4, F-7, F-8, F-10, F-14, F-15).** `--selbsttest`: `ton_echt` (Musik und Klick wirklich gemischt) und
`ffmpeg` gehören zu `ok`. `onnxruntime==1.30.0`, `tokenizers==0.23.2`; CI installiert `pyinstaller==6.22.3`,
`pyinstaller-hooks-contrib==2026.8`. Spec schließt `onnxruntime.transformers/quantization/tools` aus.
`scripts/suite_stempel.py`: `sauber()` zählt untracked Code (`CODE_NEU`), `pruefen` verlangt
`merge-base --is-ancestor`. `build.sh` sucht `vendor/exiftool/windows/exiftool-*_64`. `release_check.sh` kompiliert
`core/*/*.py` mit.

**Wächter:** `tests/test_audit_0510_klein.py` (B-4/5/6/7/9/10, E-3, G-3, C-5), `test_inhalt_kern.py`,
`test_kachel_sicherung.py`, `test_speicher_aufraeumen.py`, `test_suite_stempel.py` (Vorfahre, untracked).

**Bewusst nicht geändert:** B-8 (Mehrtages-Tour in einer Datei: was nicht im Track liegt, gehört nicht dazu — Marc),
F-24 (Tests bleiben unversioniert — Marc), K-5 (Screenshot zeigte die Reiseroute, nicht die Tour-Map).

**Zwei Leser auf Netzlaufwerken (05.10.2026, nach Marcs Log).** `durchgang2` führt einen Vorrat (`deque`) gelesener
Stapel: `_nachfuellen()` (nur oben in der Schleife) gibt auf einem Netzlaufwerk bis `LESER_FERN = 2` Stapel an einen
`ThreadPoolExecutor` (`foto-leser`), Rolle abwechselnd `read`/`read2` (`_LESER_ROLLEN`) — zwei aufeinanderfolgende
Stapel liegen so nie auf demselben exiftool-Prozess. `_tags_lesen_im_faden` setzt `_lese_ort` (threading.local: rolle,
fern, mb_je), `_tags_stapel(pfade)` liest es — die Signatur bleibt, weil Tests sie ersetzen. Kennung, Schreiben,
Fortschritt laufen weiter der Reihe nach im Hauptfaden. `cexif._ensure_daemon(rolle)`,
`read_beides_viele(..., rolle, fern, mb)`, `stapel_timeout(n, fern, mb)` = 15 + (4 fern | 2 lokal)·n + min(120, mb/100).
Höchstens 2 (Marc: NAS mit Festplatten, mehr Parallelität ließ es abstürzen); `RZ_FOTO_LESER=1` = ein Leser.
Abbruch/Hänger-Ende: `_vorrat_weg()` storniert Ausstehendes. Wächter `tests/test_fotos_zwei_leser.py`.
Die **Kennung** (`inhalt_id`, 128 KB je Datei) rechnet seit dem Abend des 05.10. der Lese-Faden mit
(`_tags_lesen_im_faden(..., kenn=[(pfad, größe)])` → Rückgabe `(meta, tags, haenger, kennungen, sekunden)`): Videos immer,
Fotos nur mit `mit_thumbs` (sonst Schritt 3). Abbruch und Laufende warten auf den laufenden Stapel
(`leser.shutdown(wait=True)`) — ein noch lesender Faden riss beim Prozessende die Laufzeit mit.

**Restzeit Schritt 2 = `RestZeitDateien` (05.10.2026 abends).** Sekunden je Datei als Median der letzten 40 Stapel, gemessen
als Wanduhr-Zeit zwischen zwei fertigen Stapeln (`t_fertig_vorher` in `durchgang2`). Gemerkt als `s_je_datei` in
`meta fotos_tempo2`. Schritt 3 behält `RestZeit` (Dateien + MB — dort zählt die Größe wirklich, Bilder werden dekodiert).
**`_quellen_zuordnen(data, paths)`** in `core/exif.py`: `SourceFile` → angefragter Pfad, Trennzeichen/Groß-klein egal;
benutzt von `read_tags_json_viele` und `read_beides_viele`.

## Farbwelt „Nachtkarte“, Schriften, Sofortbild (05.10.2026, nach 0.9.781)

**Farben.** Alle Oberflächenfarben hängen an den Variablen in `ui/css/app.css` `:root` (`--bg-0…4`, `--border*`, `--text*`,
`--accent` Mint, `--accent-rgb` für `rgb(var(--accent-rgb) / a)`, `--accent-ink` = Schrift auf Mint, `--route-default`).
Feste Farben in Modul-CSS sind tabu; Kartenebenen (MapLibre kennt kein `var()`) holen Oberflächenfarben über
`rzFarbe("--accent", ersatz)` (`ui/js/util.js`). **Videofarben (Route, Einblendungen, Schilder, Diagramme) hängen nie an
diesen Variablen** — sonst änderte ein Farbwechsel der App bestehende Videos.
**Schriften** in `ui/fonts/` (TTF, OFL-Texte daneben), `@font-face` am Kopf von `app.css`, `--font-ui`/`--font-mono`.
**Modulleiste:** `MOD_SYMBOLE`/`modSymbol()` in `ui/js/app.js` (SVG, `currentColor`).
**Route + Kontur:** neue Projekte bekommen in `sessions._project_from_defaults` `line_color` Gelbgrün (nur wenn global noch
das alte Orange steht) und `kontur_breite`/`kontur_farbe` (Animator und Tour-Map). Ebene `preview-kontur` zwischen
`preview-glow` und `preview-line` (gleiche Quelle → wächst mit; Etappen-Lücken über `segMaskExpr` wie der Schatten),
`applyKonturToLayers()`. HTML-Standard des Reglers = 0 → Projekte ohne Schlüssel bleiben ohne Kontur.
**Sofortbild:** Stil `sofortbild` in BEIDEN Engines — `ui/js/sign_dom.js` (Editor, DOM, `rotate`-Eigenschaft verträgt
sich mit `transform: scale`) und `ui/js/sign_draw.js` `rzDrawSofortbild` (Probelauf/Video, Canvas). Neigung
`rzSofortbildDreh(o)` = gleiche Formel wie im DOM. **Ausgang `mini`:** `rzSignMeta` liefert `mini`/`miniSpan`
(a_hide = 2, bleibt stehen); DOM: `_animSignsApplyDOM` rechnet Größe/Drehung/Rundung je Bild; GPU:
`_animSignsAttachGPU` registriert zusätzlich `sign-mini-<i>` (`rzDrawSofortbildMini`, 64 px rund) und setzt
`fullId`/`miniId`/`miniW` in die Meta, `rzSignApplyFrame` schrumpft das große Bild über `popScale` und schaltet bei
halbem Weg `imgId` aufs Mini (gleiche Breite im Wechsel). `__rzSchilderLaden` zählt eine noch nicht geladene Caveat mit
(`_sofortbildSchriftOffen`), nach dem Laden wird neu gerastert.
**Bild greifen:** `core/animator.py` `_jpeg_direkt` (CDP `Page.captureScreenshot`, `clip.scale = devicePixelRatio`,
Größenprüfung beim ersten Bild, sonst `page.screenshot`). WebCodecs gemessen und verworfen (DOM-Overlays fehlen im Bild).

### Gesamt-Looks und eigene Kartenstile (nach v0.9.781, 05.10.2026)

- **`ui/js/looks.js`** (`window.rzLooks`): vier Looks als reine Daten (`natuerlich`, `reiseatlas`, `nachtkarte`,
  `minimal`) und die reine Funktion `anwenden(name, einstellungen)` → neuer Einstellungs-Block (Kartenstil +
  `ortho_*`/`map_*`, `line_color`/`line_width`/`kontur_*`/`glow_strength`, `ghost_track_color`, `verlauf` an/aus,
  Container: `schrift` (Titel eigene), `textfarbe`, `akzent`, mit Hintergrund `hg_farbe`/`hg_deckkraft`, ohne
  Hintergrund `textschatten`; Diagramm-Zeilen: Profil in Textfarbe, Übersichtskarte in Linienfarbe; der Stilname bleibt — nachbaubar von Hand).
  `erkennen(s)` = Look an Kartenstil + Linienfarbe + Kontur. Läuft auch unter node (Test `tests/test_looks.py`).
  Videofarben stehen fest in looks.js — nie aus den UI-Variablen (`app.css`).
- **Anwenden im Animator** (Karte → „Look", `#anim-gesamtlook`): `_animUndoCtrl.applyState(rzLooks.anwenden(…))` —
  EIN Undo-Schritt, `apply` schreibt den Block und zieht alle Wirkungen nach (Stil, Linie, Container, Verläufe).
  `window.__rzGesamtLookSync` markiert die passende Kachel (nach Undo, Projektwechsel, Stil/Farbe/Kontur-Änderung).
  Tour-Map = dasselbe Modul im `staticFrame`-Modus → gespiegelt ohne Extra-Code.
- **`core/kartenlook.py`**: `umfaerben(stil, "nacht"|"atlas")` — OpenFreeMap Positron (fast einfarbig) als Vorlage,
  jede Farbe (auch in Ausdrücken, Deckkraft bleibt) nach Helligkeit auf eine Zweitonskala; Rollen: Wasser, Grün,
  Schrift, Schriftrand mit eigenen Tönen. Nacht nimmt den **Abstand** zur Grundhelligkeit (Straßen und Grenzen treten
  hell hervor), Atlas die Helligkeit direkt. Vorlage 7 Tage im Kachel-Speicher (`<TILE_CACHE_DIR>/stile/positron.json`),
  ohne Netz der letzte Stand.
- **Auslieferung:** lokale Kachel-Weiche `/stil/<name>.json` (`app.py` `_MediaRequestHandler._serve_stil`, CORS) —
  Vorschau (WKWebView) und Render (Chromium) laden denselben Stil. In `core/mapstyles.py` stehen die Stile
  `ofm_nacht`/`ofm_atlas` mit `style_url: "{proxy}/stil/…"` + `basis_url`; `mapstyles.style_url(st, proxy_base)`
  setzt die Weiche ein (Katalog für die UI und `resolve()` für den Render), ohne Weiche → Positron ungefärbt.
  Quellen-Register: `openfreemap` (`core/kartenquellen.py`, `util.js`).
- **Ruhe-Regel im Scrubber-Weg** (`module.js`, Kamera an der Scrubber-Stelle): steht der Scrubber am Start, zeigt die
  Vorschau den ganzen Track — wie `refreshPreviewTrackData` (v0.9.469). Vorher blieben 2 gleiche Punkte übrig, und
  nach jedem ⌘Z/Vorlage/Look war die Linie weg.
- **Höhenprofil-Zeile:** Hintergrundkurve und Etappenmarken in `c.textfarbe` (`data-farbe`), nicht mehr fest weiß.
- **Töne:** `ui/audio/musik_{panorama,tagebuch,puls}.flac`, `foto_klick_{k,l}.wav` (`core/tonspur.EINGEBAUT`/`STUECKE`,
  Klick-Liste `a…l`); Erzeuger `scripts/musik_vorlagen.py`.

### Schnell-Video-Vorlagen (v0.9.782, 05.10.2026)

- `ui/js/schnellvideo.js` `VORLAGEN` (weite/tagebuch/puls): Look (`ui/js/looks.js`), Musik, Fotoart, Zutaten
  (`zahlen`/`profil`/`uebersicht`/`felder`). `w.vorlage`, `w.fotoArt`, `w.angepasst` stehen in `schnellvideo_letzte`
  (`vorlage`, `foto_art`, `angepasst`). Erster Aufruf ohne gemerkte Vorlage → Weite (eigene Musikdatei bleibt).
- `animatorPatch` = `rzLooks.anwenden(look, animatorPatchRoh(w, v))`, danach `map_style = w.stil` (der Dialog-Stil
  gewinnt). Klick: Weite `klick_a`, sonst `klick_k`.
- `einblendungen(w)` je Vorlage: Weite wie bisher (frei, oben) + Schluss frei/groß; Tagebuch Live-Kärtchen `tl` +
  Schluss mit Titelzeile; Puls Live-Leiste `bc` über dem Profil (9:16 drei Werte) + Schluss kompakt. Bild im Bild:
  je Foto ein Container (`vorlage: "foto"`, Bildzeile, Anker `tr`, Zeit `strecke` von/bis).
- Fotos: `gross` → bisherige Fotostopps (`stoppsWaehlen`); `sofortbild`/`pip` → `fotosOhneHalt(fotos, animS, belegt)`
  (≤ 1 je 4 s, 6 % Abstand auch zu Clip-Stopps, beste zuerst, Dauer `OHNE_HALT_S` = 3,2 s); Sofortbild als Schild
  (`sofortbildSchild`, Ausgang „mini"), Bild im Bild über `w.pip` (in `werteLesen` gesetzt). Clips bleiben Stopps.
- Container-Bildzeilen laden Fotos über `sign_image_thumb(pfad, 1440)` (`_ctBildLaden`), Logos/PNG weiter über
  `watermark_data`.
- Prüfstand: `window.__rzSchnellVorlagen`.

### Laufpunkt-Fahrzeuge, Schild „Karte", dunkles Logo (v0.9.782)

- **Fahrzeuge:** `FAHRZEUGE`/`FAHRZEUG_NAMEN` oben in `module.js`, Bild `_fahrzeugBild(art, farbe)` (Canvas 46 px × 2,
  Plakette in Linienfarbe, Piktogramm dunkel ab Helligkeit 0,62), Ebene `anim-dot-fz` in `dotEbenenAufbauen`
  (Flugzeug: `icon-rotate` = `brg`, map-aligned; sonst viewport-aligned, aufrecht). Werte in `marker_dot_style` bzw.
  `stil.dot_style` je Tour. Schwarm-Punkte und die Web-Karten-HTML kennen nur Kugel/Pfeil (dort → Kugel).
- **Schild „karte":** in beiden Engines am Anfang auf `callout` abgebildet, Füllung `#fbf9f4`, Schatten erzwungen
  (Weichheit 14, Stärke 0,3, falls nicht gesetzt); überall, wo `callout` die Spitzenrichtung bestimmt, zählt `karte`
  mit (`anchorFor`, `_animTailStyles`, Editor `se-cdir`).
- **Logo:** `@lockup-dark` → `ui/assets/wm-lockup-dark.png` (`core/animator.wasserzeichen_pfad`); `rzLooks` tauscht
  in Bildzeilen `@lockup-white` ↔ `@lockup-dark` nach `hell`.

### Video-Assistent Stufe 1 (v0.9.782)

- **`core/videoassistent.py`** (rein, ohne App-Zustand): `waehlen(kandidaten, n_max, vek, inhalt, fahrten, abstand)`
  → Doppelte weg (`doppelte_weg`: ≤ 45 s + Kosinus ≥ 0,90, ohne Vektoren ≤ 4 s), Wert (Pause +2, Serie +1, Inhalt
  `2·gut − 3·schlecht`, Fahrt −1,5), Wahl wie MMR (Ähnlichkeit × 2,5, gleiches Thema −1 je Wiederholung, Lücken-Bonus
  ≤ 0,6, Mindestabstand). `inhalt_bewerten(modell, vektoren)`: SigLIP-Wahrscheinlichkeiten für `THEMEN`/`AUSSCHUSS`
  (englische Prompts), je Tour auf 0…1 normiert. Jedes Ergebnis trägt `grund` (z. B. `pause`, `aussicht`,
  `bestes_von:3`, `fahrt`).
- **`app.py`**: `schnellvideo_fotos` liefert Merkmale `pause`/`serie` und ruft `cva.waehlen` (nicht bei „alle" und
  Clips). `_va_inhalt(pfade)` holt Vektoren aus dem Inhaltsindex (nur wenn `_inhalt_bereit()`), `_va_fahrten(path)`
  `_va_logbuch(path)`: (Fahrten `art == "fahrt"`, Tage zwischen `anzeige_art == "uebernachtung"`)
  als Streckenanteil (bezogen auf `_logbuch_punkte`); `waehlen(..., tage=)` gibt jedem Tag zuerst sein bestes Foto.
- Test: `tests/test_videoassistent.py` (Test-Modell statt Download).
- **Container-Werte:** `.ct-v { font-size: 1em }` im CONTAINER-CSS — vorher überschrieb `.ov-v` (alte Overlay-Boxen,
  22 px × `--overlay-scale`) die Größe; Web-Karte (nur CONTAINER-CSS) und Video wichen voneinander ab.
- **`__rzSchnellBereit`**: gilt nach 8 s als bereit, wenn nur noch `rz-dem` (Relief) lädt.
- **`_schnell_logo_bild`**: eingebautes Logo behält die Fassung des Looks (`@lockup-dark` bei hellen Looks).

### Render-Tempo (v0.9.782)

- `core/szene.py` `_WARTE_BILD_JS`: nach `idle` feste Pause `RZ_BILD_RUHE_MS` (Standard jetzt **20 ms**, vorher 60),
  die ersten 8 Bilder `RZ_BILD_RUHE_ANLAUF_MS` (60 ms) — Zähler `window.__rzBildNr`, vor der Bildschleife auf 0.
  Messung 05.10.2026 (Weite 9:16, 20 s, Brandenburg): 197 → 167 ms je Bild, PSNR 44 dB im Mittel, nur Bild 2 < 35 dB
  (blasse Gesamtrunde noch nicht gezeichnet) → Anlauf. Bild greifen über CDP (`_jpeg_direkt`) im echten Video
  bestätigt: 41–54 ms je Bild, Bilder korrekt.

### Tempo-Regie im Schnell-Video (v0.9.782)

- `schnellvideo_vorschlag` liefert `regie: [{art: hoechster|steilster, bei}]` (`core/highlights.track_highlights`).
- `schnellvideo.js` `tempoRegie(punkte)`: Bereiche ±`REGIE_BREITE` (0,025) um Höhepunkte, Bild-im-Bild- und
  Sofortbild-Fotos (`w.pip`, `w.regieFotos`), zusammengelegt, `faktor` `REGIE_FAKTOR` (0,55), `quelle: "regie"` →
  `tempo_eintraege` im Patch (gehört zu `ABLAUF`). Schalter `w.tempoRegie` / `letzte.tempo_regie` (Standard an).
- **Gipfel-Shot** (`gipfelShot(regie, zNah, neigung, animS)`): 4 Kamerapunkte um `regie.hoechster` (±2·d, d = min(0,04; 2,5 s/animS)), Zoom zNah−1,1, Neigung 62°; nur mit Tempo-Regie, nicht beim ruhigen Flug (`fs.ruhe`; im Assistenten ist „Höchster Punkt“ dort `ruhig` voreingestellt) und nicht am Rand (≤ 2 %/≥ 98 %).
- **Ortszeile:** `schnellvideo_fotos` gibt `ort` (Foto-Bestand, Spalte `ort`) je Foto mit; Sofortbild-Schild `text` = Ortsname (erster Teil), Bild-im-Bild-Container bekommt eine Textzeile darunter. Logbuch-Texte (`logbuchAnwenden`) überschreiben den Text.

### Einfache Ansicht (v0.9.782)

**Seit 06.10.2026 abgeschaltet** (Marc: Video-Assistent als eigener Knopf statt Umschalter in der Seitenleiste): `einbauen()`/`ansicht()` greifen nur bei `window.__rzEinfachAn === true` (Tests); sonst immer „feinarbeit“. `startseite.js` wählt die einfache Ansicht nicht mehr vor. Im Animator steht `#anim-videoassistent` (hidden) neben `#anim-schnellvideo` — dort hängt später das Assistenten-Quiz (F-14). Schnell-Video-Vorschau: `svVorschau().einblendungen()` zeichnet Zahlen (`v.zahlen`) und Profil (`v.profil`) je Vorlage; Fotostopp: `_fsBildHolen` lädt Bild und `fotostopp_info` getrennt (Vorschau zeigt das Bild sofort, Render wartet auf beides); `_ort_am_punkt` pausiert nach `KeinNetz` 5 min (`Api._ORT_OFFLINE_BIS`).

- **`ui/js/einfach.js`** (`window.rzEinfach`): hängt sich per MutationObserver in `#anim-panel` (Umschalter `#rz-ansicht`,
  Box `#rz-einfach`); Modus-Klasse `rz-einfach-an` blendet alle `> .section` und die Vorlagen-Leiste aus (CSS in app.css).
  Keine eigenen Einstellungen: Schritte schreiben über `feld(id, wert)` in die vorhandenen Felder (`anim-dur`, `anim-w/h`,
  `anim-kf-enabled`, `anim-camera-follow`, `anim-hl-on`) bzw. klicken vorhandene Knöpfe (`#anim-gesamtlook [data-look]`,
  `#anim-render`, `#anim-schnellvideo`, `#anim-signs-add-photos`). Kamerafahrt = `__rzSchnellKamerafahrt` als ein
  Undo-Schritt (`applyState`) + `__rzSchnellKamera` für die Blickrichtung.
- Animator stellt `window.__rzEinfachBbox` (Tour-Ausdehnung) und `__rzEinfachErlaubt` (nicht Tour-Map/Reiseroute) bereit.
- Ansicht global in `settings.animator_ansicht` (`saveSettings`). Test: `tests/test_einfache_ansicht.py`.
- **Startseite** (`ui/js/startseite.js`, `window.rzStartseite`, `rzStartseiteNachEinrichtung`): nur nach „Los geht's" im Einrichtungsdialog (app.js `md-fr-go`), setzt `animator_ansicht = "einfach"` falls noch nicht gewählt, zeigt nach 1,2 s ein Modal mit drei Aufgaben (library · gpxinspect · geotagger).

### Reiseroute: Verkehrsart je Etappe (v0.9.782, Block 4 Schritt 1)

- `core/route.gemischte_route(waypoints, arten, token, coarseness)`: je Etappe `ARTEN_STRASSE` (auto/motorrad/wohnmobil/bus →
  driving, rad/mountainbike → cycling, wanderer/laeufer/reiter → walking; `road_route`) oder `ARTEN_GERADE` (Luft, Wasser, Zug,
  Ski → `arc_route`, 60 Punkte), verkettet ohne doppelte Stationen; liefert `abschnitte: [{art, von, bis}]` (Koordinaten der
  Stationen). `ARTEN_LAND` (Straße + Ski) = Höhen aus dem Gelände (`Api._ETAPPE_LAND`), der Rest flach. Bis 13.10.2026 fehlte
  Motorrad in `ARTEN` und wurde still zum Auto. Im Animator spiegelt `_ET_STRASSE` die Straßen-Arten („Straße“/„Bogen“).
- `route_compute(params.abschnitte)`: leere Einträge = allgemeine Wahl (Stil/Fortbewegung); GPX-Name mit `_mix_`.
- Oberfläche: `_routeWps[i].art` (Select `.route-wp-art-sel`, gespeichert in `route_wps`), nach dem Berechnen
  `route_abschnitte` im Projekt. `_routeArtAn(frac)` sucht je Grenze den nächsten Punkt in `currentCoords` (Cache je
  Spur) — robust gegen Glätten/Ausdünnen; `_dotStilAktuell` nimmt das Fahrzeug als Stil (Schlüssel `route-<art>`, der
  Wechsel baut die Laufpunkt-Ebenen neu). Test: `tests/test_route_abschnitte.py`.

### Höhendrift (v0.9.782)

- `ui/js/hoehendrift.js` (`window.rzHoehenDrift.korrigieren(gps, dem, cum, fensterM=1000, schrittM=200)`): Median der
  Abweichung GPS − Gelände im Fenster je Stützstelle, linear interpoliert, abgezogen → `{hoehen, drift, info}` oder
  `null` (< 10 Vergleichspunkte). Inspektor: Knopf `gpxi-ele-drift` → `applyEleDrift()` (gleiche Basis wie das Mischen,
  `_eleGpsReihe()` = GPS-Original, `_eleBasis` danach, Undo). Test: `tests/test_hoehendrift.py`.
- **IGC** (`core/imports._parse_igc`, Dispatch `.igc`): HFDTE-Datum, B-Zeilen fester Spalten, Mitternachtsrollover, Höhe = GNSS (≠ 0) sonst Druck, Sensorfeld `baro_alt` (core/sensors FIELD_META). `INDEX_EXTS` (Archiv) übernimmt die Endung automatisch.
- **DJI-Drohnen-Untertitel** (`core/imports._parse_dji_srt`, Dispatch `.srt` → `sniff_srt`): nur wenn
  `[latitude …]` oder `GPS(` im Kopf steht, sonst `import.err_kein_dji` (→ `library.fehler_grund` = „kein_track", wie
  .txt ohne NMEA). Drei Generationen (neu `[latitude][longitude][rel_alt abs_alt]`, Mavic Air `longtitude`/`altitude`,
  alt `GPS(Länge,Breite,…)` + `BAROMETER`, Mini 2 `H …m`). Erster Block je Sekunde (ohne Zeit jedes 30. Bild). Zeit =
  Ortszeit OHNE Zone (→ `zeit_ohne_zone`, Inspektor-Hinweis „local_time"). Höhe nur absolut, Höhe über Start als
  Sensorfeld `rel_alt`. Auswahl-/Drop-Listen (`app.py` pick_file, `gpx-bar.js` TRACK_DROP_RE, Geotagger, Archiv) kennen
  jetzt auch `.igc` und `.srt`. Test `test_import_dji_srt`.
- **3D-Häuser, Wirt-Ketten** (`_gebaeudeFaerbenKern`): `f.wirt` = größtes umschließendes Gebäude, `f.wurzel` = oberster Wirt der Kette (≤ 8 Schritte); gefärbt wird nach der Wurzel. Ändert sich ein Wirt, werden alle Teile mit diesem Wirt neu geprüft.
- **Titel-Vorschläge** (`app.py schnellvideo_titel_vorschlaege`): höchster Punkt → `_ort_am_punkt(…, nur_gipfel)` (mit OSM-Höhe), Start/Ziel → Photon `place:*` im Umkreis 3 km (Rundtour < 1,5 km Abstand → „Rund um“); Vorlagen `schnell.titel_gipfel/_strecke/_runde`. Dialog: Chips `#sv-titel-vorschl`.

## Geplante Etappen im Animator (07.10.2026)

Eine **Etappe** ist eine Zusatz-Tour (`_extraTours[i]`) mit `etappe: {id, wps:[{text, lon, lat, label, auto?}], arten:[art je
Abschnitt], abschnitte:[{art, von, bis}], km}`. Sie läuft durch dieselbe Reise wie jede Tour (Gruppen, `_reiseBauen`).

- **Rechnen:** `Api.etappe_berechnen(params)` = `route_compute`-Parameter + `projekt_id`, `etappe_id`, `alter_pfad`. Gemeinsamer
  Kern mit `route_compute`: `Api._route_rechnen` (Straße/Bogen/gemischt, `core/route.gemischte_route`). Die GPX liegt in
  `<DATEN_ORT>/etappen/<projekt>/<etappe>_<hash>.gpx`, **ohne Zeitstempel** (`write_gpx(duration_s=0)`); die alte Fassung geht
  über den Dateischutz (`etappe_ersetzt`) in den Papierkorb. Vor dem Rechnen schreibt der Animator ein schwebendes Projekt fest
  (`projektFuerRenderSichern`), damit es eine Kennung hat.
- **Editor** (Panel `#anim-etappe-editor` rechts über `rzDetailSpalte.aufnehmen`, Kopf mit `.sign-editor-x` — Esc/anderes Panel schließen es; Rückfall unter der Tourenliste): `_etappeNeu/_etappeBearbeiten/_etEdZeichnen/_etSuchen/_etBerechnen/_etappeErsetzen` (modules/animator/ui/module.js,
  vor `_animAddTourPath`-Nachbarn). Stationen per `route_geocode` (Bias = Nachbarstation) oder Kartenklick
  (`window.__rzEtappeKlick`, im `map.on("click")` nach `_routeOnMapClick`). **Platz** (`_etKette`, `_etPlatzFuellen`): Index in
  `_gruppen`; Start/Ziel vorbelegt mit Ende davor/Anfang danach (`auto: true`, wird beim Eintippen/Klicken überschrieben).
- **Vor Tour 1:** Etappen-Gruppen dürfen vor der Haupt-Gruppe stehen (`_etGruppeAn`, `_etVerschieben`, `_etVorHaupt`); die Liste
  hängt solche Zeilen über `.anim-etappe-erste`; `_extraTours` folgt der Gruppenreihenfolge (`_etListeNachGruppen`).
  `_gruppenSync` stellt Tour 1 nur nach vorn, wenn sie noch in keiner Gruppe steckt.
- **Laufpunkt:** `_dotStilAktuell` → `_etappeArtAn(tour, ll, etappe)` (Abschnittsgrenzen = nächster Etappenpunkt zu `abschnitte[].bis`,
  je Tour gecacht). Die Reise rechnet mit verdünnten Kopien — die Etappe hängt am Original `tour.tr.etappe`.
- **Speichern/Laden:** `etappe` in `_animPersistTours` und `_animLoadToursInner`. Selbstreparatur `kontext_oeffnen_menge`
  (core/projekte.py) lässt Einträge mit `etappe` stehen.
- **Paket:** `projektpaket._etappen_einpacken` (Export: `etappen/NNN_<datei>`, Eintrag `etappe_zip`), `Api._etappen_auspacken`
  (Import einzeln/Menge: nach `<DATEN_ORT>/etappen/<pid>/`, Pfade in `extra_tours`, `gruppen[].mitglieder`, `leit_gpx`, `tours_fokus`).
- **Zeichnen (07.10.2026, wie MapAnimator):** Zustand `_etNeuerZustand()` = `{wps, arten, kurve[], weich, grob, sel, teile: Map, verlauf}`.
  `kurve[i]=false` heißt „Straße folgen“: der Abschnitt kommt aus `Api.etappe_abschnitt({von, nach, art, grob})` (eins nach dem
  anderen in `_etTeileHolen`, Speicher `_ETAPPE_ABSCHNITT_CACHE`; „grob“ wirkt relativ zur Luftlinie, voll ab ~300 km, mind. 3 %).
  `kurve[i]=true` ist eine kubische Bézier in normiertem Web-Mercator (`_etM/_etLL/_etBezier`): Hebel je Punkt aus
  `w.hebel {ang, ln, lv}` (gezogen, `_etHebelGezogen` setzt beide Nachbar-Abschnitte auf Kurve) oder automatisch Catmull-Rom ×
  `weich`; `w.scharf` = Hebel 0. Karte: Quelle `et-edit` (Ebenen `et-edit-kontur/-linie/-linie-fehlt/-hebel`, alle 0,5 s per
  `moveLayer` nach oben), Marker `.et-pt` (ziehbar), `.et-griff` (nur am ausgewählten Punkt), Menü `.et-menue` (Versatz über den
  höchsten Hebel). Tasten `_etTaste` (capture): ⌘Z gehört bei offenem Editor immer ihm (`stopImmediatePropagation`, sonst nahm
  das globale Undo die vorige Etappe zurück), Esc, Entf. Ortsnamen: `Api.etappe_ortsname(lat, lon)` (Photon, place:*, 5 km),
  `_etOrtHolen`. Speichern: `_etUebernehmen` setzt die Linie zusammen → `Api.etappe_speichern({coords, …})`; schließt die Etappe
  an eine Tour an (`wps[0].auto` / letzter `auto`), bekommt der Übergang `luftlinie` 1,5 s statt Kinoflug.
- **Fahrzeugleiste/Punkt-Leiste/Stilwechsel (07.10.2026):** `.et-fahrzeuge` (`_ET_SYMBOL` nur für die Oberfläche) setzt `arten`
  ab `sel` (sonst alle), `_etFzLeiste` hält sie bei Auswahlwechsel aktuell. Die Punkt-Leiste `.et-menue` ist ein absolut
  positioniertes Element in `map.getContainer()` (kein Marker): `_etMenueLage` rechnet aus `map.project` über den höchsten
  Hebel, klemmt in den Kartenrand, folgt `map.on("move")`; Griff `.et-menue-griff` verschiebt per Pointer (`_etMenueVersatz`,
  gilt bis zur nächsten Auswahl). `rebuildPreviewLayers` ruft `window.__rzEtappeNeuZeichnen` (setStyle wirft `et-edit` weg);
  `_etKarteZeichnen` legt Marker neu an, wenn `map` ein neues Objekt ist (`_etMarkerKarte`).
- **Archiv-Start (07.10.2026):** Teilindizes `idx_fotos_kamera_da`/`idx_fotos_jahr_da` (core/fotos.py SCHEMA) für
  `kameras()`/`jahre()` — vorher Durchgang über alle Fotos unter `clib._DB_LOCK`, alle anderen Archiv-Brücken warteten.
  Start-Sicherung `_bib_sichern_still(nur_wenn_alt=True)`: nur wenn die neueste Sicherung älter als
  `BIB_SICHERUNG_ABSTAND_S` (20 h); sie und die Hintergrund-Prüfung warten `BIB_SICHERUNG_WARTEN_S` (60 s).
  Dazu `idx_fotos_da` (Zählen in `abfrage()`), `idx_fotos_ohne_gps` („ohne Koordinate“), `idx_fotos_tag_da` (Datumsbaum).
  Neue Abfragen mit `fehlt_seit IS NULL` brauchen einen passenden Teilindex — sonst lesen sie alle Zeilen unter der Sperre.
  Archiv-Wächter `watchAutoThumbs` (modules/library) startet keine neue Runde, solange die vorige läuft.
  **Letzter Stand der Medien:** `Api._fotos_merken(teil, daten)` (Hintergrund-Faden, `_ds.ersetzen` ART_CACHE) schreibt
  `APP_SUPPORT/fotos_letzter_stand.json` je Bibliothek: `seite` (fotos_abfrage offset 0 ohne Filter/Suche, mit `fps`),
  `ordner`, `werte`, `datumsbaum`/`ordnerbaum` (ohne Filter). `Api.fotos_letzter_stand()` liest nur die Datei + Vorschaubild-
  Speicher. ui/js/fotos.js `mount`: beim ersten Öffnen erst das, dann wie bisher frisch; Hinweis `.foto-alt-stand`
  (`altStandZeigen`). Ladeanzeigen `ordnerLaedt`/`ladeHtml` (Medien), `_ladePlatz` (Touren-Archiv). `ordnerbaum()` zählt in SQL.
- **Fahrzeug-Aussehen (07.10.2026):** `FZ_STILE` (`plakette` = `_fahrzeugBild` wie bisher, sonst Bild
  `ui/img/fahrzeuge/<fz>_<stil>.png`, 192 px, Draufsicht, Front oben; geschnitten mit `scripts/fahrzeug_icons_schneiden.py`).
  `_fzBild(art, stil)` lädt über `new Image()` als data:-URL aus `Api.fahrzeug_bild(key)` (ein file://-Bild darf MapLibre nicht
  auslesen → SecurityError in WebKit-Prüfstand und Chromium-Render; die Kacheln der Auswahl zeigen das Bild direkt über
  `window.__rzAssetBase`, weil die App aus einer Temp-Kopie lädt) und baut
  nach dem Laden die Laufpunkt-Ebene neu; fehlt ein Bild, bleibt die Plakette. Ebene `anim-dot-fz` dann mit `icon-rotate: brg`,
  Ausrichtung `map`, `pixelRatio: 4`. Einstellung `marker_dot_fz_stil` (global, verstecktes `#anim-dot-fz-stil`); die Kacheln
  (`_dotKacheln`) stehen im Aussehen-Editor je Tour und setzen die versteckten Listen. `__rzAnimBereit().fzBilder`, core/szene.py
  wartet darauf.
- **App-only-Markierung in `ui/index.html` (13.10.2026, Web-Version):** `<script>`/`<link>` mit `data-nur-app` braucht nur die
  Desktop-App (Mapbox, Leaflet, Geotagger, Höhen-Animator, GPX-Inspektor, Bibliothek). Das Web entfernt diese Zeilen beim Erzeugen
  seiner `web.html` (gps-studio-web `scripts/build_engine.py`). `tests/test_web_schlank.py` lädt die Seite ohne sie (MapLibre,
  Animator, Laufpunkt, Abspielen). **Neue Dateien, die nur die App braucht, ebenso markieren** — nie etwas aus `ui/js/`, MapLibre
  oder den Animator (der Test prüft das).
- **AWS-Höhenkacheln ausbessern (28.12.2026):** `core/hoehenreparatur.py` füllt Gräben und Löcher und verschleift Stufen
  (Vorlage: HoehenReparatur.swift der iOS-App). Nur AWS, ab Zoom 11: als Ersatz, wo Mapterhorn 404 liefert (Island, Patagonien ab z14),
  im klassischen Render und in `_terrarium_raw` (Kamerahöhen, Schnee). **Nie auf Mapterhorn anwenden** — dort sind die Treffer echte
  Schluchten (Masca, Dolomiten, Chamonix gemessen). Anders als iOS: Gräben bis zum Kachelrand, Steilküsten (eine Seite ≤ 0 m)
  bleiben, ganz leere Kacheln (Pyrenäen z14/8191/6039) kommen aus der Elternkachel. Cache-Schlüssel `AWS_KEY_SUFFIX`; `terrain-aws-roh`
  (Meerestiefen) bleibt unverändert. Test `test_hoehenreparatur.py`.
- **Flugstil „Dicht hinterher“ (`verfolger`, CLI `chaser`, 30.12.2026):** `FLUGSTILE.verfolger.nah` = Vorgaben der drei Regler
  (`abstand` Faktor 0,5–3 · `blick` Grad unter der Waagerechten, Neigung = 90 − blick · `punkt` Höhe im Bild in %), `nahVon(w)`
  klemmt. `kamerafahrt` markiert die Zoom-Keyframes der Fahrt mit `nah` (Zoomstufen gegenüber dem Abstand); `__rzSchnellKamera`
  mit `abstand_f` macht daraus feste `value_absolute`: `_abstandMeter` = max(600 m, 2,2 s Fahrt; über 1,5 km gedämpft mit ^0,3, seit v0.9.887) × Faktor, `_abstandZoom` aus
  Bildwinkel, Breitengrad und Bezugsbreite (unabhängig von der Fenstergröße). Blickrichtung `_kursKeyframes` `modus: "voraus"`:
  Fenster ~5 s Fahrt, 0,75 s voraus, Gauß σ 1…7 s, bis ≤ `dreh_max` (10°/s); der Rest wird vorwärts und rückwärts gedeckelt und
  gemittelt. Test `test_dicht_hinterher.py`.
  Gelände: über 70° Neigung nimmt `sichtausweichen.js` die Leiter `STUFEN_FLACH` (etwas steiler → bis halber Abstand, `dz` negativ
  → weiter aufrichten bis 55°), nur der Laufpunkt muss frei sein, jede Anhebung 1 s gehalten, höchstens 8°/s. Für alle Stile gilt:
  die Kamera bleibt `KAM_UEBER_M` = 40 m über dem Boden unter ihr; ist der Punkt gar nicht zu befreien, zählt nur das (`gehoben`).
- **Höhe des Laufpunkts im Bild (`camera_punkt_y`, 50–75 %, 30.12.2026):** `_kamPadding(interp, zoom)` in module.js ist die EINE
  Stelle für den Kartenrand (Scrubben, Probelauf, Video): Bildlage der Keyframes (Zoom 4…8 auslaufend) + Punkthöhe ×
  `interp.folge` (`_folgeAnteil`: 1 = Mitte folgt, 0 = feste Mitte). Der Rand ist eine Objektivverschiebung, die Kamera bleibt
  stehen — ein Kamera-Export (Position/Winkel) enthält ihn deshalb nicht. `_paddingFreiEinpassen(map)`: MapLibre zählt einen
  stehen gebliebenen Rand in `cameraForBounds` mit, das verfälschte den Einpass-Zoom.
- **Himmel (`himmel_an`, 30.12.2026):** `_himmel()` liefert `sky-color`/`horizon-color` als Zoom-Ausdruck (unter z7 durchsichtig,
  ab z9 deckend → Sternenhimmel hinter der Weltkugel), dunkle Karten eigene Farben; gesetzt in `_applyFerne()` auch ohne Dunst
  oder Gelände. Transparenter Export unverändert (`_applyFerne` steigt vorher aus). Braucht zwei Patches in `maplibre-gl.js`
  (NOTICE.md): Horizontlinie mit Kartenrand, Farbe unterhalb der Horizontlinie.
- **3D-Häuser im flachen Blick (30.12.2026):** `calculateTileZoom` der Häuser-Quelle erzwingt z14,5 nur bis zum 10-Fachen des
  Kameraabstands (`HAEUSER_FERN`), dahinter ≤ z12 = keine Häuser. Ehrwald, Neigung 79°: 305 statt 5300 Kacheln.
  Am Rand sinken die Häuser vorher weich auf null (Shader-Patch `extrusionfern`: Tiefe / Kameraabstand 6 → 8,4,
  `window.__rzHaeuserFern`), damit keine Kachel aufploppt. **Kartenstile mit eigener Häuser-Ebene** (OFM Liberty): deren Ebene
  bleibt aus, `rz-gebaeude-3d` zeichnet an ihrer Stelle und in ihrer Farbe — sonst greift die Kachelwahl nicht und hinten
  springen ganze Blöcke. Raster unter z12 (Natural Earth) zählen nicht als Luftbild für Dachfarben. Mapbox unverändert.
- **Farben und Fassaden (`gebaeude_art`: fassade · farbig · einfarbig, 30.12.2026):** `_gebaeudeAnwenden` setzt `map.__rzHausModus`
  (0/1/2), `__rzHausLuft` (Luftbild: Farbe vom Dach), `__rzHausNacht` (Kartenhintergrund dunkel). Farbe aus dem Kachelfeld `colour`;
  ohne Angabe steht `rgb(0,0,8)` als Zeichen, der Shader wählt dann einen Ton je Viertel und Haus aus dem Mittelpunkt des Hauses
  (`a_centroid` — kachelweise zusammengefasste Häuser haben keine eigene Kennung). Fenster: Fragment-Shader aus Wandlänge
  (`a_normal_ed.w`) und Höhe über Grund, in der Ferne weich zum Mittelwert (`fwidth`) gegen Flimmern. Häuser über den Kachelrand
  tragen Bit 0 in der z-Normale: fester Ton in beiden Kacheln, jede zeichnet nur ihren Teil. Gilt nur für `rz-gebaeude-3d`.
- **Röhre dicht an der Kamera (30.12.2026):** `rz-line3d.js` schneidet Segmente bei `wNah` ab (w ≤ 0 oder zu nah → Breite unendlich).
- **Ruhiger Flug / Flugstil „Albatros“ (28.12.2026):** `ui/js/ruhebahn.js` (`window.rzRuheBahn`) rechnet die Kameramitte als
  Linie kleinster Beschleunigung über die **Videozeit** (Anker-Achse, 8 Stützstellen/s, höchstens 1600), unter der Bedingung,
  dass der Laufpunkt in der freien Zone bleibt (ADMM, fünfbandige Matrix per LDLᵀ, ~10 ms). `zone(W,H,fov,neigung,h,dh)` rechnet
  den Bildanteil `anteil(ruhe) = 0.06 + 0.18·ruhe` (Voreinstellung 70 % → 0,19) in Welt-Bildpunkte um — auch für 20° und 41° steileren Blick (Sicht-Ausweichen; beim ruhigen Flug `STUFEN_RUHIG` bis 41°, Rampe 5 s) und
  den Höhenunterschied Punkt ↔ Mitte. Sprünge zwischen Etappen werden als getrennte Stücke gelöst. In module.js: `_ruheRechnen`
  (Merker), `_ruheBereit` (zweiter Durchgang mit Geländehöhen aus `dem_hoehen`; vor Sicht-Ausweichen und Kamerapfad abwarten),
  `_folgePunkt(frac, anker)` — der Anker ist nötig, weil die Bahn im Halt weiterläuft. Einstellung `camera_follow_ruhe` (0 = aus … 100);
  Trägheit/`glatt` gelten dann nicht. Richtung: `_kursKeyframes` `modus: "ruhig"` → `richtung()` (Toleranz 15+45·ruhe°, Solllinie mit
  Gauß σ 2,5 s vorgerundet). Fotostopp (`_haltKeyframes`): keine Mitte-Keyframes, Heranzoomen × (1 − ruhe). Prüfstand
  `__rzRuheProbe(anker)`, `__rzRuheStand()`; Test `test_ruhiger_flug.py`.
- **Flugstile der Kamerafahrt (14.10.2026):** `ui/js/schnellvideo.js FLUGSTILE` (begleiter = bisher, tiefflieger,
  schwalbe, kranschwenk, thermik, reiseflughoehe, pusteblume, falke, orbit): `dz` Zoom gegenüber dem Begleiter, `p`
  Neigung, `glatt` Faktor auf `camera_follow_glatt_m`, `kurs` = Optionen für `__rzSchnellKamera` → module.js
  `_kursKeyframes` (`fenster_f`, `glatt_s`, `tol_grad`, `kran` = Versatz ∝ geglätteter Drehgeschwindigkeit ±35°,
  `modus: "fest"` = Kreismittel der Fahrtrichtungen, `modus: "kreisen"` + `grad_s` = gleichmäßige Drehung, Anker =
  Zeit). `kamerafahrt(…, opt.flug)` wendet dz/p auf die Fahrt und die Moment-/Gipfel-Shots an (Zoom ≥ 0,4 über dem
  Fit), Überblick/Schluss unverändert. Zustand `w.flug` (gemerkt, ★-Vorlagen `stil.flug`); bewusst KEIN eigener Projektschlüssel — die Wirkung besteht aus normalen Animator-Einstellungen (test_schnellvideo_nachbau: alles von Hand nachbaubar).
  UI: Schnell-Dialog `[data-sv-gruppe="flug"]`, Assistent `[data-va-flug]` mit Clips `ui/media/kamera/flug_<stil>.mp4`
  (480×270, aus `gpsstudio render … --camera`). CLI `--camera` (`cli.KAMERAS`, englische Namen), MCP `render_video.camera`,
  `templates` liefert `cameras`. Test `test_kamera_flugstile.py`, Prüfstand `window.__rzFlugstile`.
  Dazu (14.10.2026): Flugstil `karussell` (`kreisen`, 18 °/s); Moment-Bewegung `umkreisen` (`kursOpts` → `kreise:[{von,bis}]`,
  `_kursKeyframes` addiert eine Runde mit Smoothstep); Fotostopp `stopp_kreisen` (`_fsWerte.kreisen`, Halt ≥ `FS_KREIS_MIN_S`
  6 s, `_fotostoppBei.dreh` = 360·smooth(u), `_haltKeyframes` setzt 7 Richtungs-Keyframes bis +360°; Assistent `w.fotoKreisen`,
  CLI `--circle-photos`, MCP `circle_photos`). Allgemein: `_kursKeyframes` hält benachbarte Keyframes ≤ 120° auseinander
  (`_interpBearing` nimmt den kürzeren Weg). Prüfstand `__rzEffektiveKeyframes`, `__rzFsWerte`.
- **Symbole je Bewegungsart (13.10.2026):** 20 Arten, eine je Verkehrsart der Routenberechnung. Quelle: `ui/img/bewegung/<art>.svg`
  (drei Ebenen `rz-hell`/`rz-dunkel`/`rz-akzent`, 512er-Fläche, erzeugt aus KI-Bögen mit `scripts/bewegungsarten_svg.py`,
  potrace nur dort). `scripts/bewegungsarten_svg.py js` schreibt daraus `ui/js/bewegung_pfade.js` (`RZ_BEWEGUNG_PFADE`, Pfade je
  Ebene) — **nach jeder SVG-Änderung neu erzeugen** (test_bewegung_symbole prüft den Abgleich). `ui/js/bewegung.js` zeichnet
  selbst, ohne Bild-Laden: `rzBewegungBild(art, farben, px)` → `{width,height,data}` für `map.addImage` (weißer Rand + Schatten,
  `pixelRatio: 4` bei 192 px), `rzBewegungSvg(art, farben, px)` für Knöpfe/Kacheln/Web, `rzBewegungFarben(modus, linie, dunkel,
  akzent)` (`linie`: Körper = Linienfarbe, Akzent auf-/abgedunkelt, sehr helle Linien → Körper abgedunkelt; `fest`: gewählte
  Farben, Vorgabe `RZ_BEWEGUNG_FEST` Schiefer #2b3a40 / Mint #4fc9ab), `RZ_BEWEGUNGEN` (Reihenfolge der Oberfläche),
  `rzBewegungSymbol(art)` (`boot` → Motorboot). Animator: `FZ_STILE` hat `symbol`; `FAHRZEUGE[8:]` = `FZ_NUR_SYMBOL` (nur als
  Symbol, `_fzBild` liefert für sie nichts). `_fzAlsSymbol(art)` entscheidet in `dotEbenenAufbauen` vor den Bild-/Plaketten-
  Zweigen. Farbe global: `marker_dot_sym_farbe` (`linie`|`fest`), `marker_dot_sym_dunkel`, `marker_dot_sym_akzent` (versteckte
  Felder `#anim-dot-sym-*`, bedient von der Zeile `[data-sym-zeile]` im Track-Editor). Kacheln „Plakette“ zeigen jetzt das
  echte `_fahrzeugBild` (`_plaketteUrl`), keine Emojis mehr; Etappen-Editor-Knöpfe `.et-fz` zeigen `_symUiSvg` (feste Farben
  auf hellem `.rz-sym-chip`).
- **Standard-Keyframes (07.10.2026, Kamera-Basis Schritt 1):** `getEffectiveEvents()` = eigene Keyframes (Editor an und
  vorhanden), sonst `_standardKeyframes()`: `buildDefaultEvents()` + in der Reise Mitte/Zoom je Tour (Anfang der Tour,
  `sprung` nach Schnitt/Pause) und je Übergang Abtastungen von `_reiseKamera` (2–12 Stellen, `_ankerAusBahn` = Umkehrung von
  `fracAusFortschritt`); bei „Kamera folgt Track“ Mitte `null` in den Touren. Markierung `standard: true`, gemerkt je Bahn/
  Tempo-Karte. Der Überschreib-Block `_rKam` im Bildaufbau ist weg; `_manualCamGet` gibt in der Reise `null`. Easing
  `sprung` (`_applyEasing`, kein van-Wijk in einen Sprung). Editor EIN → Modal `md-kf-mit/md-kf-ohne`; Übergangs-Art bei
  eigenen Keyframes → `_uebergangKfEinsetzen(g)` (ersetzt Mitte/Zoom zwischen Ende der Tour davor und Anfang von g).
  Prüfstand: `__rzStandardKeyframes`, `__rzKamLetzt`, `__rzGruppeUebergang`. Kinoflug = 5 Stellen (q 0/.25/.5/.75/1),
  Luftlinie = 2.
- **Editor aus = Keyframes ruhen (19.10.2026):** `anim-kf-enabled` aus löscht nichts mehr (vorher Modal
  `md-kf-deact-ok` → alle KF_LANES-Events weg; aus → an ersetzte so eine Kamerafahrt durch die Standard-Keyframes). Die
  Events bleiben in `timeline_events`, `getTimelineEvents()`/`getEffectiveEvents()` filtern sie bei ausgeschaltetem Editor
  weg — Vorschau und Szene (Render-Modus) lesen denselben Projektstand. Einschalten: mit gespeicherten eigenen Keyframes
  (`_eigeneKeyframesGespeichert()`, auch `window.rzEigeneKeyframesGespeichert` für `einfach.js`) ohne Frage, sonst Modal
  `md-kf-mit/md-kf-ohne`. Pillen „Kamerafahrt“ und `rzEinfach.kameraSetzen` holen ruhende Keyframes derselben Art
  zurück statt neu zu erzeugen (Start → Ziel nur bei `kamera_vorgabe: "startziel"`, sonst Frage/neu). Wer „ruhende“
  Keyframes nicht anfassen darf: `findKeyframeAtAnchor` liefert bei ausgeschaltetem Editor `null` (sonst schrieb
  `_syncMapStateToUi` eine Kartenbewegung in einen ruhenden Keyframe), `_manualCamGet/_manualCamMerken` und `_tpKanten`
  zählen nur wirksame Keyframes. ⌘Z: bindSetting pusht den Stand davor. Test `test_keyframe_editor_umschalten.py`.
- **Halte als Keyframes (07.10.2026, Kamera-Basis Schritt 2):** `_haltKeyframes(basis)` legt Foto-Stopps und Orbit als
  Keyframes auf die Basis (Standard oder eigene; Markierung `stopp: "fs:i"` / `"orbit:x"`). Anker aus der Animationszeit
  (`tA + s/animSekunden()·(tB−tA)`), Grundwerte über `interpolateCameraJs(basis, …)`. Foto-Stopp: Mitte/Zoom bei p0, pa
  (ease_in_out), pb, p1 (ease_in_out), Drehungs-Schwenk bei ¼ und ¾. Orbit: Drehung pa → pb (+12°/s), danach in 1,5 s zurück.
  Ohne Keyframe-Editor kommen Fest/Folgen aus `_basisKeyframes()` (konstanter Satz). Die Zusätze im Bildaufbau, beim Ziehen
  und im Faith-Pfad (`_fsKamera`, Orbit, `_mcRun`) sind weg; `_haltSchluessel()` gehört zum Merk-Schlüssel.
  **Kamera „Fest“ (11.10.2026):** Die Basis hat dort keine Mitte (`center: null`). Die Heranfahrt knüpft dann an die
  Gesamtsicht an (`fitKameraGesamt().center`, `mitteOhneBasis`), und sobald ein Stopp Mitte-Keyframes hat, bekommen auch
  die leeren Basis-Mitten die Gesamtsicht — sonst entstand zwischen „keine Mitte“ und Heranfahrt eine dritte Ansicht.
  Bei „folgt Track“ bleibt `null` (= dem Laufpunkt folgen). Test: `tests/test_fotostopp_kamera_fest.py`.
- **Stationsschilder (11.10.2026):** `wps[i].schild === false` lässt das Schild einer Station weg (Auge `.et-schild` im
  Etappen-Editor). Start der Haupt-Etappe `before: 0`, Ziel `after: 0.05` — sie ragen nicht ins Intro (Titel) und nicht
  ins Halten (Schlusskarte). Test: `tests/test_etappe_ohne_gps.py` (C, E).
- **Fotostopp-Bühne:** das `<img>` wird erst mit Quelle eingehängt (leeres `src` = die Seite selbst; Bild-Erfassungen,
  die jede Ebene einzeln lesen, brechen daran ab).
- **Touren-Spur oben (07.10.2026, Kamera-Basis Schritt 3):** timeline.js baut die Tempo-Spur in einen eigenen Behälter
  `#tl-touren` (Klasse `timeline-lanes timeline-touren`) über `#tl-ov`; die Gruppen-Zeilen hängen darunter
  (`_gruppenZeilenSicherstellen` nimmt `tempoLane.parentElement`). Ohne Keyframe-Editor wird der Keyframe-Behälter
  (`.timeline-lanes:not(.timeline-touren)`) ganz ausgeblendet. Übergangs-Bänder ab 110 px tragen Art + Dauer.
- **Touren und Medien verzahnen (08.10.2026):**
  - **Zuordnung** (`core/fotos.py`): `fotos_einer_tour` = Zeitfenster ±`SPIELRAUM_S` (Etappen-Regel `_in_etappe`) UND bei
    Koordinate Abstand zur Linie (`tracks.geom`) ≤ `ORT_MAX_M` (2 km; Vorfilter `_kasten`, dann `abstand_zur_linie_m`),
    plus/minus Korrekturen aus `tour_medien_korr(geo_hash, pfad, aktion 'plus'|'minus', inhalt_id, am)`. Jeder Eintrag
    trägt `quelle` ('auto'|'hand'); `mit_fern=True` liefert die zu weit entfernten dazu. **Alle Werkzeuge** (Animator
    `tour_medien`, Schnell-Video, Archiv-Karte) laufen über diese Funktion — eine Korrektur gilt überall.
    `touren_eines_mediums` (mehrere Touren je Medium, kürzeste zuerst), `touren_zu_fotos` (Nach Touren, zählt ein
    Medium in jeder seiner Touren), `kandidaten_tag` (Tag der Tour, Grund 'zeit'|'fern'|'raus'), `korrektur_setzen`
    (speichert nur Abweichungen von der Regel; Zurückdrehen löscht die Zeile).
  - **Brücken:** `tour_medien_kurz`, `tour_medien_kandidaten`, `tour_medien_korrigieren`, `medium_touren` (alle unter
    `_db_gesperrt`), `tour_seite_daten` (Sperre nur für die DB-Teile, GPX-Lesen ohne Sperre; Medien ohne Koordinate über
    die Aufnahmezeit auf den Track gesetzt, `geschaetzt`), `suche_gemeinsam(text, n_touren, n_medien, touren_pfade)`
    (Jahr aus einer vierstelligen Zahl; Medien = Text-Treffer + Medien der Touren; `touren_pfade` = was das Archiv
    gerade zeigt, auch über die Gegend gefunden), `touren_exportieren(pfade, fmt)`, `medien_exportieren(pfade|filter,
    optionen)` + `medien_export_status`/`_stopp` (Hintergrundfaden, `core/medienexport.py`; schreibt nur über
    `_nutzerdatei_schreiben` in den gewählten Ordner).
  - **Oberfläche:** `ui/js/tourseite.js` (`window.rzTourSeite`: liegt als `.ts-seite` über `.lib-main` und als
    `.ts-links` über `#lib-panel`; `renderDetail` im Archiv hält sich zurück, solange sie offen ist), `ui/js/exportarchiv.js`
    (`window.rzArchivExport.touren/medien` — **nicht** `rzExportDialog`, so heißt der Video-Export-Dialog), `rzFotos.detailFuer/gross/zeigeTouren` (fotos.js), Großansicht mit
    `.foto-gross-streifen` und `.foto-gross-seite` (Karte über `createMap`), Raster-Mehrfachauswahl (`markiert`).

  - **Logbuch-Reiter (11.10.2026):** gemeinsame Komponente `ui/js/logbuch_ansicht.js` (`window.rzLogbuchAnsicht.zeichnen(box,
    {path, onWahl, onDaten, onTag})` → `{waehlen, neuLaden, daten, tagEintraege, titel, tag}`; CSS-Präfix `lba-` in
    `modules/library/ui/module.css`). Liest `logbuch_lesen` (Einträge/Punkte tragen jetzt `pos`, Einträge zusätzlich
    `pos_von`/`pos_bis` — `_logbuch_antwort`), Ortsnamen über `logbuch_orte`, ändert über `einteilung_aktion`
    (`aendern`, `zusammenlegen`), Rückgängig über `einteilung_stand_setzen` mit dem vorher gelesenen `stand`. „⋯“ nur an
    Einträgen mit `bids` (der Tagesstart ist abgeleitet). `tourseite.js`: Reiter `.ts-reiter` (nicht bei Reisen),
    `_reiterSetzen`, Pins `.ts-lb-pin` (`_lbPinsSetzen`), `_lbZeigen` (fitBounds/flyTo); `.ts-mit-logbuch` blendet
    Streifen und Medien-Pins aus. Gedacht auch für den Video-Assistenten und den Inspektor. Test:
    `tests/test_tourseite_logbuch.py`. Seit dem Abend des 11.10.2026 steht das Logbuch auch bei „Übersicht“ rechts
    (`_logbuchSpalte`: die Ansicht wird einmal gebaut — `Z.lbBox` — und nur wieder eingehängt); `waehlen()` setzt nach
    `rzFotos.detailFuer` den Knopf `.ts-zum-logbuch` davor.
  - **Stufe 2:** `tour_aus_fotos(pfade, profil, name)` (Fotos mit Ort nach Zeit; `croute.route_geometry` für
    walking/cycling/driving, Zeit linear über die Weglänge; GPX in `APP_SUPPORT/import`, Ordner beobachtet, nie
    überschreiben), `touren_an_tagen(tage)` (Tag in Ortszeit der Fotos, Touren mit Überlappung) für die Tagesköpfe,
    `reise_seite_daten(pfade, name)` (je Tour `tour_seite_daten`, Medien einmal mit `tour`/`tour_path`) für
    `rzTourSeite.oeffnenReise` (Farben `FARBEN`, Linien als FeatureCollection mit `farbe`/`i`).
    Wächter: `test_tour_medien_zuordnung`, `test_tourseite`, `test_gemeinsame_suche`, `test_medienexport`,
    `test_export_archiv_ui`, `test_tour_aus_fotos`.
  - **Ort setzen:** `fotos_verorten_mehrere(pfade, lat, lon, adresse)` (je Datei wie `fotos_verorten`, Sicherung vorher);
    `rzArchivExport.ortSetzen(pfade, fertig)` + `koordinateLesen(text)` (Dezimal, Dezimalkomma, GMS mit N/S/E/W/O,
    `@lat,lon` aus Karten-Links; Bereichsprüfung). Wächter: `test_ort_setzen`.
  - **Doppelte:** `cfotos.doppelte_zeilen(conn)` (nur Lesen, unter `_DB_LOCK`) + `doppelte_gruppieren(gleich, zeit,
    vektor)` (ohne Datenbank, außerhalb der Sperre) → `{gleich, fast, serien, n_gleich, n_fast, bytes_gleich}`;
    `doppelte_finden(conn, vektor)` = beides. *gleich* = gleiche `inhalt_id`; *fast* = Läufe mit Abständen ≤
    `DOPPELT_DT_S` (2 s), darin Gruppen mit einem ANKER (erstes Bild): dazu kommt nur, wer ≤ 2 s nach dem Anker liegt
    und ihm ähnelt (`_aehnlich`: Kosinus ≥ `DOPPELT_KOS_MIN` 0,95 aus den Inhaltsvektoren `_inhalt_mx.aktuell(...).vektor`,
    ohne Vektoren gleiche Kamera + Seitenverhältnis → `unsicher`) — keine Verkettung, linear. Läufe über
    `DOPPELT_SERIE_MAX` (30) Bilder = Zeitraffer/Intervall → `serien` (vorher: eine Gruppe mit 3600 Bildern).
    Behalten (`_behalten`): Pixel, dann mit Koordinate, Bytes, kein Kopie-Name/-Ordner (`_KOPIE_RE`: kopie/copy/export/
    „-2“/„(1)“), älteres `mtime`, kürzerer Pfad. `fotos_doppelte_wegraeumen(pfade, wohin)`
    → Papierkorb (`clib._in_den_papierkorb`) oder `cfotos.DOPPELTE_ORDNER[sprache]` neben dem Original
    (`_ds.umbenennen`, nie überschreiben: `-2`); die drei Ordnernamen stehen in `SKIP_DIRS`, sonst holte das Einlesen
    sie zurück. Danach fliegen ihre Zeilen (und `tour_medien_korr`) aus dem Bestand — als `fehlt_seit` standen sie unter „Nicht erreichbar“. UI: `rzArchivExport.doppelte(fertig)` (Overlay-Klasse `dp-gross`), Eintrag
    `#foto-nav-doppelte`. Wächter: `test_doppelte`, `test_doppelte_ui`.
  - **Medien in den Papierkorb (20.10.2026):** gemeinsamer Weg `Api._medien_wegraeumen(pfade, wohin, anlass)` (Papierkorb
    bzw. Doppelte-Ordner, `KeinPapierkorb` → Datei bleibt, danach Zeilen aus `fotos`, `tour_medien_korr`, `foto_fav`,
    `foto_album_inhalt`). `_papierkorb_plan(pfade, partner)` = Auswahl + RAW/JPG-Partner (`aufnahmezeit.partner_finden`)
    + Begleitdateien `NAME.xmp` (nur wenn keine Datei mit dem Namen bleibt) und `NAME.EXT.xmp`; `medien_in_papierkorb`
    prüft die Begleitdateien erst NACH dem Wegräumen erneut (ging ein Partner nicht, bleibt seine `.xmp`).
    `medien_papierkorb_vorschau` → Zahl, Bytes, Partnernamen, `projekte` (`_projekte_mit_medien`: Pfad als JSON-String
    im Projekt gesucht). UI: `rzArchivExport.papierkorb(pfade, fertig)` (Dialog `.korb-dialog`), Einträge in
    `kachelMenue`, Leiste `data-ml="korb"`, Entf/⌫ in `fotos.js`; `nachPapierkorb` lädt neu und zeigt rechts das
    nächste Medium. Wächter: `test_medien_papierkorb`, `test_medien_papierkorb_ui`.
  - **Durchsicht 08.10.2026 nachgezogen:** Export „ohne Metadaten“ schneidet APP1 (EXIF+XMP), APP13 (IPTC), APP12 und COM
    verlustfrei heraus (`medienexport.jpeg_ohne_metadaten`, APP2-Farbprofil und APP14 bleiben); Orientation ≠ 1 → einmal
    gedreht neu gespeichert; `verkleinert_jpeg` nimmt das Farbprofil mit und setzt `comment=b""` (Pillow übernimmt den
    Kommentar sonst). „Alle gefilterten“ über `_export_pfade_zum_filter` (mit `_filter_mit_inhalt`). Ortsprüfung:
    `_geom_von` liefert eine `_Linie` mit `rand_m` (halbe längste Teilstrecke), feine Etappen-Linie, wenn sie im
    Speicher liegt (`tracks.geom` hat nur 80 Punkte). `fotos_einer_tour` fragt je Etappenfenster (`_tour_fenster_liste`)
    und zählt alles (das Limit kürzt nur die Liste), `nur_pfade` für `korrektur_setzen`; `kandidaten_tag` nimmt die Tage
    nur aus den Etappen. Tour-Seite/Ort-Dialog bauen ihre Karte ab; Markierung im Raster gilt nur für Sichtbares.
  - **Medien wie in Lightroom (09.10.2026):** Medien-Kachel `kachelZeile` + `.foto-kachel-check`/`-herz`/`-bearb`;
    Markier-Leiste `markLeisteZeigen` (`#foto-markleiste`, Aktionen = Rechtsklick + `zuTourMenue`/`zuAlbumMenue`);
    linke Spalte `navZeichnen` (Kopf mit Zahl, Sammlungen, Alben `data-falbum`, Filter-`<details>` mit `#foto-jahr/-kamera/-gps`
    — oben in `leisteHtml` nur noch Suche/Chips/Ansichten); Detailspalte `detailZeigen(f, {streifen, kopf})` (Symbol-Tabelle
    `.fd-zeile`, Standort, Touren, Stichwort-/Album-Chips, Bildleiste `#fd-streifen` für Kartenpunkte). Lupe: `grossOeffnen`
    mit `.im-layout` (Lage aus der Spalte der Seitenleiste im `.module-body`-Raster, `grossLage`), F/`grossVollbild`, G/Esc,
    Reiter `grossReiter` Bearbeiten|Info (Start: Bearbeiten, `grossReiterZeigen` zeigt bei Videos Info, die Wahl bleibt; `foto_bearbeiten_laden` liefert `hist` des Originals mit); die Lupe hängt am `<body>` und wird in `unmount` mit `grossZu` geschlossen (sonst blieb sie beim Modulwechsel stehen). Export oben: `exportKnopfHtml(id)` (`.btn-cta`) in `leisteHtml` und in der Lupe, `exportMenue(anker, f)` → Markierte / gezeigtes Medium / alle gefilterten; Kontextmenüs über `menueZeigen(menue, eintraege, x, y)`. Kartenstil fürs Archiv `rzArchivStil/…Setzen/…WahlHtml/…WahlBinden` (util.js,
    localStorage `rz-archiv-stil`, Standard `RZ_ARCHIV_STANDARD` = `ofm_nacht`, Ereignis `rz-archiv-stil` → Karten neu); jede Archivkarte ruft `rzMassstab(map)` (eigene Steuerung, Lineal 0·1·2·5 über `unproject`+`distanceTo`, setzt die Klasse `.rz-archivkarte` für dunkle Zoom-Knöpfe in app.css), `rzStartZiel(map, lib, teile)` (Koralle-Nadeln, gibt die Marker zurück) und rahmt mit `RZ_ARCHIV_RAND` (unten Platz für den Maßstab)). Favoriten/Alben: Tabellen `foto_fav`,
    `foto_alben`, `foto_album_inhalt` (core/fotos.py), Filter `fav`/`album`/`bearbeitet` in `_where`, `favs_markieren`
    setzt `fav`/`bearbeitet` an den Zeilen, Brücken `fotos_favorit/_alben/_album_neu/_album_aendern/_album_inhalt`.
    Bearbeiten: `core/entwickeln.py` (`REGLER`, `VOREINSTELLUNGEN`, `sauber`, `auto_werte`, `wirksam`, `anwenden` —
    Weißabgleich/Belichtung linear, Ton/Lichter/Tiefen/Klarheit über weichgezeichnete Helligkeit, in tiefen Schatten
    additiv statt Faktor, Dunst über den Dunkelkanal; `quelle_oeffnen` JPEG/PNG/HEIC, RAW über eingebettete Vorschau),
    Tabelle `foto_rezept` (`rezept_lesen/-setzen/rezepte`), Brücken `foto_bearbeiten_laden`, `foto_entwickeln_vorschau`
    (≤ 1600 px aus `_ENTW_QUELLE`, ~0,1 s, + Histogramm), `foto_rezept_speichern` (eins oder viele), `foto_entwickelt_speichern`
    (Speichern-Dialog, nie das Original); `medienexport.exportieren(rezepte=…)`. UI `bearbLaden/bearbZeichnen/bearbVorschau/
    bearbVorher/bearbSpeichernJetzt`, Taste „.“ (keydown/keyup). Wächter: `test_medien_optik`, `test_fav_alben`,
    `test_bearbeiten`. Offen: WebGL-Vorschau, RAW über LibRaw (`rawpy`), Video/Animator mit der bearbeiteten Fassung,
    die acht Animator-Looks in der Archiv-Stilwahl, Touren-Archiv (Schritt 4).
  - **Öffnen mit:** `core/oeffnen_mit.py` — macOS `NSWorkspace.URLsForApplicationsToOpenURL_` (nur Programme unter
    /Applications, /System/Applications, ~/Applications, keine versteckten Ordner), Öffnen per `open -a`; Windows
    `os.startfile(p, "openas")`; Linux `xdg-open`. Brücken `medien_apps(path)` (Setting `oeffnen_mit_zuletzt`, max. 5)
    und `medien_oeffnen_mit(pfade, app)`. UI `rzArchivExport.oeffnenMit(pfade)`, Einträge im Medien-Raster, in der
    Großansicht (`data-gk="mit"`) und im Tour-Seiten-Menü. Wächter: `test_oeffnen_mit`.
- **Video-Assistent (08.10.2026):** Modus des Schnell-Video-Dialogs, `rzSchnellVideo(pfad, { projekt, animatorS,
  assistent: true })` (nur mit Projekt). Die Bausteine des Dialogs tragen `data-va="1…9"`; `.va-weg` blendet die anderen
  Seiten aus (nicht `hidden` — `.sv-zutat` setzt `display`). Zusätze nur im Assistenten: Zweck-Karten (`data-va-zweck` →
  Vorlage/Format/Länge über die vorhandenen Knöpfe), Look-Kacheln (`w.look` → `animatorPatch`, `lookStil`/`lookKartenlook`,
  Vorschau), Kamera-Karten (`w.kamera` 'fahrt'|'folgen'|'fest' → `animatorPatchRoh`), `#sv-logbuch`, `#sv-gebaeude`,
  Zusammenfassung (`vaListe`). Übernehmen = derselbe Weg wie „In dieses Projekt übernehmen“ (ein Undo-Schritt, Label
  „Video-Assistent“), danach `vaBericht` in die rechte Spalte. Knopf `#anim-videoassistent`, `window.__rzVideoAssistent`.
  Wächter `tests/test_videoassistent_ui.py`.
- **Hänger-Melder (08.10.2026):** `_bruecke_mit_zeit` meldet jeden Aufruf aus der Oberfläche in `_LAUFEND` an (auch die
  bewusst langen wie Export/Import; Dialoge `pick*`/`waehlen` bleiben draußen). Der Faden `haenger-melder` schreibt für jeden,
  der länger als `HAENGER_S` (8 s) läuft, **einmal** `[hänger] <name> läuft seit …` mit Stapel ins Log und — ist
  `clib._DB_LOCK` belegt — den Stapel des Halters (Kennung aus `repr(RLock)` „owner=…“). `_db_gesperrt` liegt außen um die
  Foto-Brücken und meldet sein Warten selbst an („<name> (wartet auf die Bibliothek)“). Wächter `tests/test_haenger_melder.py`.
- **Kein unbegrenztes Warten auf die Bibliothek für Nebensachen (08.10.2026):** `_export_namensvorschlag` nimmt die Sperre
  mit `acquire(timeout=0.5)`, sonst Dateiname — ein Export hing sonst minutenlang hinter dem Foto-Einlesen.
- **Fenster zu = Prozess weg (08.10.2026):** `_on_closing` startet zuerst einen 5-s-Notaus (`os._exit`), dann das Aufräumen.
  Vorher kam der Force-Exit erst nach dem Aufräumen; hing das, blieb ein Prozess ohne Fenster, hielt die Bibliothek, und der
  Doppelstart-Schutz blockte jeden Neustart.
- **Highlights im Render-Modus (08.10.2026):** `window.__rzHighlightsAbgleichen(leise, { auchImRender: true })` legt die
  Highlight-Schilder auch bei `__rzRenderMode` an (Web-Studio, kein Editor-Schritt) und zeichnet sie in die Kartenebene.
  Ohne Option rechnet der Render nicht neu — das Desktop-Video bekommt die Schilder aus dem Projekt.
- **Knöpfe nicht im Takt neu beschriften (08.10.2026):** WebKit verwirft einen Klick, wenn der Inhalt des Knopfs
  zwischen Drücken und Loslassen ersetzt wird (`textContent =` erzeugt einen neuen Textknoten, auch bei gleichem Wert).
  Die Transportleiste schrieb das Play-Symbol alle 150 ms neu → Klicks mit > 60 ms Mausdruck gingen verloren, die
  Leertaste nie. Regel: in Zeitgebern Text/Titel nur bei Änderung setzen. Wächter `tests/test_play_langsamklick.py`
  (Playwright-Klicks haben 0 ms Druck und fanden das nie — dort `mouse.down` → warten → `mouse.up`).
- **Erster Klick (08.10.2026):** `app._erster_klick_durchreichen()` setzt vor `webview.start` auf macOS
  `acceptsFirstMouse:` → YES an `webview.platforms.cocoa.BrowserView.WebKitHost` (PyObjC-Selector). Ohne das schluckt
  WKWebView den ersten Klick in ein inaktives Fenster. Log: „[fenster] erster Klick wird durchgereicht“. Nebenwirkung für
  Klicktests: computer-use klickt danach nicht mehr ins Hintergrundfenster (nur noch mit Bildschirmübernahme).
- **Fotos „Nach Touren“ (08.10.2026):** `tour_fenster` liest zusätzlich activity/place/region/country/distance_m,
  `touren_zu_fotos` gibt sie je Gruppe weiter (+ `km`); `ui/js/fotos.js tourenZeichnen` zeigt Datum (App-Sprache), Ort,
  Fortbewegung, km, Jahres-Zwischenzeilen, Suchfeld (`_tourenSuche`), „Im Animator öffnen“ (`loadGlobalGpx` + `switchMod`).
- **Reiseroute ausgeblendet (08.10.2026):** `manifest.versteckt: true` (modules/animator/ui/module.js), `getModules()` in
  ui/js/app.js filtert es aus der Modulleiste; `switchMod('reiseroute')` geht weiter (alte Projekte, Selbsttest).
- **Rundtour (08.10.2026):** Etappe trägt `rund`, `rund_art`, `rund_kurve` (wie das Web: `S.rundtour`, Kopie des Starts
  hinten). Alle Geometrie über `_etGeo(E)` (Sicht mit Schlussabschnitt; `arten`/`kurve` bleiben n−1 lang), `_etHebel` schließt
  den Ring (Nachbarn über das Ende). Gespeicherte `abschnitte` enthalten den Rückweg. Test `test_etappe_rundtour`.
- **Etappen Punkte 5–10 (07.10.2026):** `etappe_speichern` bekommt `teile` [{von, bis, art}] (aus `_etLinieTeile`) und
  schreibt über `_etappe_hoehen` Geländehöhen (core/demsample, z12, ≤2500 Stützstellen) und je Punkt die Extension `rz_flach`
  für Flug/Schiff/Bahn (`core/route.write_gpx(eles, flach)`). core/gpx liest `rz_flach` als `extra`, rechnet Bergauf/Bergab
  nur über Läufe ohne flache Punkte; `animator_load_gpx` liefert `flach` (oben und in `series`). Pool-Einträge tragen
  `etappe`/`flach`; `_reiseSerieBauen` hält die Zeit in Etappen an (statt `has_time=false`) und gibt `flach` weiter,
  `_ovCumHm` überspringt flache Schritte, `_ovFieldValue` rechnet Tempo nur mit `kmZeit`. Dauer: `_gruppenRohS` gibt einer
  Etappe `Ø-Tourmaß × _etZeitAnteil(etappe)` (Grundwert je Verkehrsmittel × √(km/40), 0,2–1,5). Stations-Schilder in
  `_hlSchilderAbgleichen` (`auto: "station:<id>:<i>"`, Stil `pin`). `etappe_ins_archiv` kopiert nach `APP_SUPPORT/import`
  und liest ein. Punkt 10: `_hauptEtappe` (`animator.haupt_etappe`), Übernehmen ohne Haupt-Track → `loadGpxByPath`;
  `drawPreview` öffnet bei frei-Sitzung + `_hauptEt()` KEINE Track-Sitzung (`_freiEtappe`); `_animLoadToursInner` lädt sie
  und entlädt sie bei Projektwechsel (`_hauptEtappeEntladen`); `__rzAnimBereit().route` wartet darauf.
  Einstieg `rzKartenanimationOhneGps(name)` (util.js; schließt vorher einen offenen Track über `clearGlobalGpx`).
  `projekt_frei_anlegen`/`session_open_for_frei` rufen `_letztes_projekt_nachziehen` (Neustart öffnet das leere Projekt).
  `_etappe_hoehen`: Kachelstufe nach Länge (z12 < 40 km, z11 < 120 km, sonst z10), Kacheln vorab parallel (8 Fäden).
  Tests `test_etappe_animator` (L), `test_etappe_ohne_gps` (eigene settings.json: sonst merkt der Prüfstand nichts).
- **Kamera „Start → Ziel“ (07.10.2026):** `rzEinfach.kameraSetzen("startziel")` → `startZielKeyframes` (je Anker 0/1
  Neigung 40°, Norden, Zoom-Versatz aus der Diagonale, Mitte = `__rzStartZiel()`), merkt `kamera_vorgabe`; Pille in der
  Kamera-Karte, Rückfrage vor dem Ersetzen eigener Keyframes. Test `test_kamera_karte` G.
- **Einblendungen stapeln (07.10.2026):** `_ctStapeln(layer, liste)` nach `_ctRendern`, nach 350 ms und per
  ResizeObserver: je Rand (t/b) Boxen mit waagerechter und zeitlicher Überschneidung (`_ctZeiten`) rücken vom Rand weg
  (Inline-`top`/`bottom` in %, `data-gestapelt`). Test `test_einblendungen_format`.
- **Track-Editor (07.10.2026):** `_trackEdOeffnen(ziel)` („haupt“ oder gpx_path) baut `#anim-track-editor` in
  `rzDetailSpalte` (Rückfall unter der Liste): Farbe (`.tred-farbe` → Listen-Farbfeld bzw. `#anim-color`), `_stilPanelBauen`
  wie bisher, bei Etappen `.tred-route` → `_etappeBearbeiten`. `_trackEdNachListe` schließt ihn, wenn der Track weg ist. Die
  Liste klappt nichts mehr auf (`_stilOffen` ungenutzt).
- **Ebenen-Reihenfolge der Vorschau (07.10.2026):** `_rzRaiseOverlayLayers` hebt in festen Schichten (`rang`): Linien (`preview-`,
  `gpx-ghost`, `mtrack`, `mtour-`, `swarm-prev-` außer Punkten, `ganz-prev-`) → `photo-pins` → `anim-signs` → Laufpunkte (`anim-dot`,
  `swarm-prev-dots`) → `et-edit-`; läuft nach `rebuildPreviewLayers` und am Ende von `_animDrawExtraToursPreview`. Der Render
  (core/animator.py) legt die Foto-Pins ohnehin nach allen Track-Ebenen an.
- Prüfstand: `window.__rzEtappe` (`neu, bearbeiten, editor, touren, bahnN, dotStil, linie, hebel, klick, waehlen, scharf, verschiebe, linieAufKarte, karte, neuZeichnen`). Tests `test_etappe_animator` (A–I), `test_etappe_paket`.
- Offen (PLAN §3): Stationsschilder, Dauer nach Strecke/Verkehrsmittel, Höhen/Einblendungen, Projekte ohne GPS + Übernahme alter
  Reiseroute-Projekte (Modul entfällt), „Ins Archiv übernehmen“.

## Kartenlooks und Karten-Editor (07.10.2026)

- **Ein Übersetzer für App und Web:** `ui/js/kartenlook.js` → `window.rzKartenlook` (läuft auch unter node). `stilAusLook(look, basis,
  {dem, tiefen, demAttribution})` baut aus einem Look-Objekt und der Vorlage `window.RZ_OFM_POSITRON`
  (`ui/vendor/ofm-positron.js`, erzeugt von `scripts/update_ofm_positron.py`) einen fertigen MapLibre-Stil. Rollen je Positron-Ebene:
  `rolle(id)`. Zutaten: Schummerung (`raster-dem` + `hillshade`, Quelle `rz-look-dem`, nach `landcover_wood`), Küstenlinie
  (`rz-look-kueste`), Leuchtsaum (`<ebene>-rz-saum`, Breiten über `breiteMal`, Zoom-Ausdrücke bleiben außen), Meerestiefen
  (`rz-look-tiefen`, Raster über das Protokoll `rztiefe://` — `tiefenProtokoll(maplibregl, demVorlage)` färbt Terrarium-Kacheln
  in OffscreenCanvas; MapLibre 5.4 kennt noch kein `color-relief`). `LOOKS` = die acht Start-Looks (Fjord/Neon am 08.10. wieder raus), `normalisieren`, `kachelSvg`.
- **Look-Format v1:** `land, water, waterway, wood, park, building, minor, major, motorway, casing|null, rail, border{color,dash},
  text, halo, waterText, font(regular|bold|italic), caps, labels, coast{color,width,opacity}|null,
  shade{shadow,highlight,accent,exaggeration}|null, glow{color?,strength}|null, depths{bands:[[m,farbe]…]}|null`, dazu `id`, `name`.
- **Einbindung:** Kartenstil `kartenlook` (`core/mapstyles.py`, kind `look`); `resolveMapStyle(…, look)` → `_lookStyle` (util.js);
  `applyMapStyle`/`createMap` nehmen `opts.look`. Der Animator reicht `animator.kartenlook` durch (`_currentKartenlook`), wendet
  bei gleichem Stilnamen neu an, wenn sich der Look ändert (`_currentLookSig`). Video = dieselbe Seite (Szene) → dieselben Farben.
- **Geländekacheln:** `/tile/terrain-aws/…` geklemmt (Meer = 0 m, für Schummerung/3D), neu `/tile/terrain-aws-roh/…` ungeklemmt
  (Tiefen) — `core/tileproxy.py`, eigener Cache-Schlüssel.
- **Looks im Projekt:** `ui/js/looks.js` — Vektor-Looks setzen `map_style: "kartenlook"` und eine Kopie des Looks
  (`kartenlook`); `erkennen` kennt auch alte `ofm_atlas`/`ofm_nacht`/`ofm_positron`-Projekte; `kachelStil` = SVG-Kachel.
- **Editor:** `module.js` `_keOeffnen`/`_keZeichnen`/`_keAnwenden` (rechte Spalte über `rzDetailSpalte`), Prüfstand
  `window.__rzKartenEditor`. Der offene Editor folgt jedem Look-Wechsel: `_gesamtLookSync` (Kachel, ⌘Z, Projektwechsel,
  Kartenstil) ruft `_keNachziehen`, das nur neu zeichnet, wenn der Look im Projekt nicht der gezeigte ist (`_keGezeigt`;
  `_keAnwenden` setzt ihn mit — sonst schlösse jede eigene Änderung den offenen Farbwähler). Fester Teil `.ke-fest`: die
  Felder `#anim-ortho-row`, `#anim-mapadj-row`, `#anim-stars-row` (IDs/bindSetting unverändert) zieht `_keFestEinziehen` beim
  Öffnen hinein, `_keSchliessen` (✕, auch wenn `rzDetailSpalte.aufnehmen` einen anderen Editor holt) parkt sie zurück in
  `#anim-optik-park` (links, hidden) — so findet `getElementById` sie immer, auch beim Rendern. Dynamischer Teil `.ke-dyn`.
- **Kartenwahl (08.10.2026):** `#anim-style` ist verborgen (`#anim-style-roh`) und bleibt die eine Wahrheit (bindSetting,
  Render, Export, Tests setzen ihn direkt). Sichtbar: acht Look-Kacheln + 9. Kachel `[data-weitere]`. `_aktiveKachel(a)`
  markiert nach der Karte (kartenlook-id, `alt`-Stile, `_LUFTBILD_STILE` → natuerlich, `_istWeitere` → weitere). Im Editor
  (`_keZeichnen`) zeigt `_liste(werte)` Radios aus den Optionen von `#anim-style` (Rasterkarten mit Kachel z12 Innsbruck
  über die Weiche, `_stilBild`); Wahl → `_basisSetzen`. `_keModusWeitere` = Liste der weiteren Karten, solange eine
  Look-Karte aktiv ist. ✎ = `_keUmschalten`, Stand `_keKnopfStand` (`.is-offen`). `_KE_FEST` zieht zusätzlich Gelände
  (`#anim-gelaende-row`), `#anim-3d-zeile`, `#anim-mc-row`, `#anim-mc-light-row` in den Editor. `look.extras` (eigene Looks):
  `_keExtrasLesen`/`_keExtrasAnwenden` (`_KE_EXTRAS`, ein Undo über `__rzUndoSammeln`), Python `bereinigen` behält sie.
  Rückfall-Knopf `#anim-karte-ed-rueckfall`, wenn ein Kartenlook zu keiner Kachel passt.
- **Rechte Spalte (08.10.2026):** `rzDetailSpalte.aufnehmen(panel, bereich)` — `bereich` = Titel des Abschnitts links
  (`t("animator.section.…")`), landet als `data-bereich` an Fenster und Spalte, angezeigt per `.rz-detail::before`.
- **Track-Farben (08.10.2026):** `#anim-etappenfarben` + `#anim-colors-block` parken in `#anim-farben-park` und stehen im
  Track-Editor von Track 1 (`_trackEdOeffnen("haupt")`, `.tred-mehrfarbig`); `_tredFarbenParken` vor jedem Neuzeichnen/Schließen.
- **Farbwechsel je Tour (08.10.2026):** `extra_tours[i].farbwechsel = {an, quelle: distance|ele|speed|grade, modus: hard|gradient,
  stops:[{v,color}]}`, Editor `_tredFwZeichnen` (Track-Editor der Tour). Zeichnen ohne line-gradient (Quellen sind geteilt
  oder wachsen je Bild): `_fwVoll` (km/Höhe/Tempo/Steigung der ganzen Tour), `_fwFarben(Q, C)` bildet gezeichnete Punkte über
  den Distanzanteil ab (Verlauf auf 8er-Stufen gerastert), `_fwLaeufe` → Abschnitte gleicher Farbe. Kette: `_reiseGeometrie`
  (Cache `bahn.__fw[i]`, Ebenen `line-color: coalesce(get farbe)`), Schwarm: `_animSchwarmPreviewAdvance` (nicht im 3D-Modus
  `_sw3d`), „Ganz zeigen“: `_ganzPrevBauen`. Prüfstand `window.__rzFarbwechsel`. Eigene Looks: `core/kartenlooks.py` (`<Bibliothek>/kartenlooks.json`, `bereinigen` prüft jedes Feld),
  Brücke `kartenlooks_liste`, `kartenlook_speichern(name, look, id)`, `kartenlook_loeschen`, `kartenlook_exportieren` /
  `kartenlook_importieren` (`.rzlook` = `{"art": "gps-studio-kartenlook", "schema": 1, "look": …}`).
- **Bibliothek:** `etappen` und `kartenlooks.json` stehen jetzt in `core/bibliothek.EIGENE_NAMEN` (Dateischutz, Umzug).
- **Für GPS Studio Web:** `ui/vendor/ofm-positron.js` + `ui/js/kartenlook.js` aus dem Release-Tag laden; `rzKartenlook.LOOKS`
  sind die acht Looks; Stil mit `stilAusLook(look, RZ_OFM_POSITRON, {dem: "<terrarium {z}/{x}/{y}>", tiefen: "rztiefe://{z}/{x}/{y}"})`,
  vorher `tiefenProtokoll(maplibregl, "<terrarium ungeklemmt>")`. Ein Projekt trägt seinen Look in `animator.kartenlook`.



## Datumsgrenze (10.10.2026)

Regel: jede Etappe nimmt den kürzeren Weg von der vorigen Station; Linien laufen mit fortlaufenden Längengraden weiter
(Tokio 139,7 → San Francisco 237,6). Mapbox/MapLibre zeichnen und fahren so ohne Sprung über ±180°.
- `core/route.py`: `lon_wrap`, `lon_fortlaufend(coords, start_lon)`, `stationen_fortlaufend(pts)`; `road_route` fragt den
  Dienst gewrappt und legt die Antwort fortlaufend an die erste Station; `arc_route`/`gemischte_route` verketten fortlaufend.
- `Api.etappe_abschnitt`: Luftlinie aus gewrapptem Δlon; `etappe_ortsname` wrappt; `core/demsample._tile_xy` wrappt (Höhen).
- `Api._animator_load_gpx_roh`: `coords` fürs Zeichnen/die Kamera fortlaufend (Datei unverändert); ebenso
  `animator.build_interactive_html`.
- Animator (`module.js`): `_etFortlaufend` in `_etGeo` (Rechen-Kopie, auch Rundtour), Punkte/Griffe auf der fortlaufenden
  Linie, `_lonAnschluss` schiebt eine angehängte Tour um volle 360° an das Ende der vorigen.
- Test `test_datumsgrenze`.


## Tote Netzlaufwerke und verwaiste Prozesse (10.10.2026)

- `core/laufwerke._mount_ausgabe`: `/sbin/mount` in einem eigenen Faden mit `MOUNT_FRIST_S` (3 s); antwortet es nicht,
  gilt die letzte bekannte Tabelle, und solange es hängt, startet kein zweiter. Grund: `subprocess.run(timeout=…)` wartet
  nach dem Zeitlimit auf das Ende des getöteten Prozesses — ein Prozess, der im Kern an einer toten SMB-Verbindung hängt,
  stirbt aber nicht.
- `Api.tour_medien` zählt die Foto-Ordner per `COUNT(*)` (keine Laufwerksabfrage unter `_DB_LOCK`); `_tz_fuer_track`
  wartet höchstens 1,5 s auf die Bibliothek; `_animator_start_render_inner` prüft `cancel_requested`, bevor es den
  Render-Zustand neu setzt.
- Bibliothekssperre mit Lebenszeichen: `sperre_nehmen` schreibt `puls: true`, `sperre_puls` (Faden `sperre-puls`,
  alle `PULS_S` = 30 s) erneuert `zeit`. `_verwaist_beenden`: gleiche Rechnerkennung, PID lebt, Befehlszeile ist
  GPS Studio, `puls` gesetzt und seit `PULS_TOT_S` (150 s) still → SIGTERM, dann SIGKILL (Zombies zählen als weg),
  Sperre übernehmen; PID gehört einem fremden Programm → Sperre verwaist. Sperren ohne `puls` (ältere Versionen) wie bisher.
- `_verwaiste_helfer_beenden()` beim Start (nur gebautes Paket, nicht Windows): Prozesse mit Elternprozess 1, deren
  Befehl im eigenen `…app/Contents` liegt (außer dem Hauptprogramm) → SIGKILL.
- Tests `test_mount_haengt`, `test_bibliothek_sperre` (neue Fälle), `test_verwaiste_helfer` (nur Waisen aus dem eigenen Paket; beide Pfad-Schreibweisen).


## 4K-Render mit „Karte glätten“ (10.10.2026)

Seit 0.9.782 griff `_grab_frame` jedes Bild über `_jpeg_direkt` (CDP `Page.captureScreenshot`, `fromSurface`,
`clip.scale = dpr`). Zusammen mit der Weichzeichner-Ebene (`rz-mapadjust.applySmooth`, nur bei SSAA > 1) kam eine
vielfach zu weiche Karte heraus (Prüfmaß Laplace-Varianz eines Kartenausschnitts: 4,6 statt ~7 wie bis 0.9.781; ohne
Glätten 14), obwohl dieselben Kacheln geladen waren und die Ebene selbst korrekt arbeitet (allein getestet; im Render
ein Aufruf je Bild, volle Leinwand, richtige Lese-Framebuffer). Gefunden per Versions-Halbierung (0.9.778/0.9.781 gut,
0.9.782 schlecht) und Datei-Rücksetzen (nur `core/animator.py` stellt es wieder her). Jetzt: jedes Bild wieder über
`page.screenshot` (wie bis 0.9.781 und wie PNG/ProRes/Transparenz ohnehin); `_jpeg_direkt` ist entfernt (kostet ~15–20 %
Renderzeit je Bild). Die Ebene liegt unter der ersten eigenen Ebene
(Track/Geister-Spur/Punkt bleiben scharf). Ursache im Zusammenspiel CDP-Aufnahme ↔ Ebene noch offen.
Prüfstand: Kurzrender eines Projekts in 4K/1080p, Ausschnitt bei 1,5 s, Laplace-Varianz; Test `test_glaetten_aufnahme`.

## „Karte glätten“ nur bei Luftbildern (20.12.2026)

`core/animator.karte_glaetten_px(cfg)` ist die eine Regel für die Glättung in Ausgabe-px: nur mit 4K-Supersampling
(`_render_ss(w, h) > 1`, wie bisher) **und** nur, wenn `cfg.map_style` ein Luftbild-Stil ist
(`core/mapstyles.LUFTBILD_STILE` / `ist_luftbild`: `free_satellite`, `maptiler_satellite`, `maptiler_hybrid`,
`satellite`, `satellite_streets`). Genutzt vom Szene-Render (`core/szene.py`, `blur` im Render-Modus) und vom
klassischen Render (Schild-Ebene, CSS-Filter). Grund: auf Rasterkarten mit eingedruckter Schrift lag der Tiefpass auf
den Namen (OSM-Rahmen, Vorschau 800 px: Laplace-Streuung 4K 6,2 · ohne Glätten 11,9 · 8K→4K 8,0). `cli project-render`
setzt `map_style` und `map_smoothing` jetzt aus dem Projekt (vorher Klassen-Standard `satellite` / 1,3).

## Datum aus dem Ordnernamen (11.10.2026)

`core/fotos.py` `datum_aus_ordner(pfad)` erkennt ein Datum im Namen der nächsten drei Ordner (`1980.01.10`,
`1980-01-10`, `1980_01_10`, `10.01.1980`, `19800110`, Text dahinter erlaubt) und die Kette `1980/01/10`. Hat eine Datei
kein Aufnahmedatum, schreibt Durchgang 2 `zeit_ordner` (Mittag UTC des Tages) sowie `tag_lokal`/`jahr`;
**`aufnahme_utc` bleibt NULL**. Damit fassen alle sekundengenauen Wege (Tour-Zuordnung, Geotaggen, „fast gleich“ in
der Doppelten-Suche, `medium_touren`) solche Dateien nicht an. Sortiert wird über `COALESCE(aufnahme_utc, zeit_ordner)`
mit dem Ausdrucks-Index `idx_fotos_zeit_sort`; „ohne Aufnahmezeit“ (Filter `ohne_zeit`, `stand()`) heißt jetzt
`aufnahme_utc IS NULL AND zeit_ordner IS NULL`. Bestehende Bibliotheken bekommen die Spalte in `schema_anlegen` und
einmal das Nachtragen für alle gelesenen Dateien ohne Datum. `_behalten` (Doppelte) bevorzugt nach der Auflösung die
Fassung in einem Datums-Ordner. Test: `tests/test_datums_ordner.py`.

## Arbeitsdaten auf der externen Platte (11.10.2026)

Auf dem Mac mini ist die Systemplatte nur für installierte Programme da. Deshalb:
- `scripts/nachtlauf.py`: Kopie, Zustand, Log und Test-Temp unter `/Volumes/MacMini 2TB Acasis/GPS-Studio-Nachtlauf`
  (`repo/`, `zustand.json`, `launchd.log`, `tmp/`); die Suite läuft mit `TMPDIR=…/tmp/`, Reste älter als 6 h werden
  vor jedem Lauf geleert. Nach Pfadänderungen `nachtlauf.py --einrichten` (schreibt den launchd-Auftrag neu).
  **launchd und die externe Platte (14.10.2026):** Seit dem Umzug (11.10.) lief der Nachtauftrag nie — `spawn failed`,
  EX_CONFIG 78. launchd darf auf der externen Platte weder das Protokoll öffnen (`StandardOutPath`) noch dorthin wechseln
  (`WorkingDirectory`: „Operation not permitted“), auch `/bin/sh` darf dort nicht schreiben. Das Python des Projekts (und
  was es startet, z. B. ffmpeg) darf es. Darum enthält das plist nur `[python, nachtlauf.py, --launchd]`; `--launchd` macht
  `chdir(REPO)` und leitet stdout/stderr selbst nach `GPS-Studio-Nachtlauf/launchd.log`. Prüfen:
  `launchctl kickstart gui/$(id -u)/com.reisezoom.gpsstudio.nachtlauf` → neue Zeile im Protokoll, `last exit code = 0`.
- `scripts/run_tests.py`: setzt `TMPDIR=/Volumes/MacMini 2TB Acasis/_tmp/gps-studio-tests/`, wenn die Platte da ist
  und TMPDIR nicht schon extern zeigt (andere Rechner: unverändert).
- `scripts/deploy_release.sh`: Downloads nach `/Volumes/MacMini 2TB Acasis/GPS-Studio-Deploy/`, die letzten zwei bleiben.
- Testbibliothek: `~/GPS-Studio-Test` ist ein Link auf `/Volumes/MacMini 2TB Acasis/GPS-Studio-Test`.

## Fotostopp-Look (11.10.2026)

`modules/animator/ui/module.js`: `stopp_look` je Foto-Schild — `foto` (große Bühne `#anim-fotostopp` + Foto-Pin, wie bisher),
`schild` (das Schild wird normal gezeichnet; während des Halts steht der Anker still, das Schild bleibt sichtbar; kein Pin,
keine Bühne) oder `eigen` (`stopp_stil` = Felder aus `FS_STIL_FELDER`). Ohne Angabe entscheidet `_fsLook`: Sofortbild und
schlichtes Callout → `foto`, sonst `schild`. Nur `foto` wird aus der Schilder-Ebene gefiltert (`_fsErsetzt`).
„eigen“: Die GPU-Ebene bekommt je Schild eine Halt-Fassung (Feature-id `ANIM_HALT_ID + i`, gleiche `signIdx` → gleiches
Sichtbarkeitsfenster, `op0: 0` → ohne Zustand unsichtbar). `_fotostoppZeigen` setzt `_fsUeberAkt = {i, p}`;
`_animHaltUeberAnwenden` (nach `__rzSignFrame`) blendet Unterwegs (1−p) und Halt (p) über die Feature-States. Editor:
Auswahl `se-stopp-look`, Reiter `[data-se-halt]` (baut den Editor mit `{ halt, neu }` neu auf); auf „Beim Halt“ schreibt
`apply()` die Form-Felder in `stopp_stil`. Test: `tests/test_fotostopp_look.py`.

`ui/js/util.js` `t()`: unter Windows gilt `<key>@win`, falls vorhanden (Zieh-Hinweise; Hineinziehen ist dort per
`AllowExternalDrop=False` aus).

## Pace (11.10.2026)

`ui/js/util.js` `fmtPace(kmh)` → „m:ss min/km“, unter 1,5 km/h „—“. `app.py` `animator_load_gpx` liefert
`stats.activity` (Archiv, `_aktivitaet_fuer`). `modules/animator/ui/module.js`: Felder `pace` (live, ±4 Punkte gemittelt,
`_ovPaceTempo`), `avg_pace`, `avg_pace_total`, `best_pace`; Projekt-Einstellung `animator.tempo_als` („auto“ = Pace bei
`activity === "laufen"`, „kmh“, „pace“) schaltet die Tempo-Felder (`_OV_TEMPO_ZU_PACE`, `_ovTempo`, Beschriftung in
`_ovFieldLabel`). Prüfstand `window.__rzTempo`. Test: `tests/test_pace.py`; `test_wysiwyg_stats` stubbt die Pace-Helfer.

## Linie exakt, Ecken behalten (11.10.2026)

`spur_glaetten_m` glättet die Linie nicht mehr (`_spurAnwenden` nur Punkte-Regler; `core/animator.py` `_punkte_verteilen`
ohne Glättung). Es wirkt als σ/2-Untergrenze der Pfeilrichtung (`_kursAn`) und als Mindest-Glättung der Kamerabahn
(`_kameraBahn`, max mit `camera_follow_glatt_m`). Regler sichtbar im Track-Panel (`[data-spur-glatt]` bedient das
unsichtbare `#anim-spur-glatt`). `core/gpx.py` `downsample_ecken`: gleiche Anzahl/Reihenfolge wie `downsample`, je
Abschnitt (±½ Schritt) der Punkt mit der größten Abweichung von der Sehne (ab 4 m) — genutzt in `animator_load_gpx`.
Test: `tests/test_linie_ecken.py`.

## Linien-Look und Schweif (11.10.2026)
- Felder `#anim-linien-look` (klassisch | glut | neon → `linien_look`) und `#anim-schweif` (0–15 % → `schweif_pct`),
  bedient im Aussehen-Panel der Haupt-Tour (`[data-linien-look]`, `[data-schweif]`). `LINIEN_LOOKS` hält Farbe,
  Mindest-Glow, Lichthof-Deckkraft/-Breite und Kern-Deckkraft.
- Ebenen auf `preview-track`: `preview-halo` (unter Kontur/Linie, breit + weich) und `preview-kern` (über der Linie,
  ~40 % Breite, fast weiß). `applyLinienLook()` setzt Sichtbarkeit und Werte; `currentGlowStrength()` hebt den Glow
  auf `glowMin`, `currentKonturBreite()` ist bei Glut/Neon 0. Lücken-Masken: Lichthof wie Glow, Kern über
  `_kernMaske()` in Weiß, nie der Farbverlauf.
- Schweif: eigene Quelle `preview-schweif` (lineMetrics) mit `preview-schweif-glow` und `preview-schweif` (line-gradient
  von durchsichtig zum hellen Kopf). `_schweifVerdrahten()` hängt sich wie der Flugmodus an `setData` von
  `preview-track` — jeder Weg, der die Linie wachsen lässt (Ziehen, Probelauf, Szene-Render), zieht den Schweif nach.
  Länge = Prozent der Gesamtlänge, vom Kopf rückwärts; bei „ganzen Track zeigen“ in Ruhe leer. Prüfstand:
  `window.__rzSchweif()`. Test: `tests/test_linien_look.py` (inkl. Szene-Render).
- Nur die Haupt-Tour; weitere Touren/Schwarm-Linien behalten ihren Stil.

## Geländehöhen von Mapterhorn (11.10.2026)
- `core/tileproxy.py`: `terrain-aws` (geklemmt) holt die Höhen von `tiles.mapterhorn.com` (Terrarium, 512 px WebP):
  `_mapterhorn_viertel()` lädt die Kachel eine Stufe tiefer und schneidet das passende Viertel als 256er PNG heraus
  (NEAREST, Terrarium nie mitteln) — Stile und Kachelraster bleiben unverändert. Kein Mapterhorn (404/Netz) → AWS.
  `terrain-aws-roh` (Meerestiefen der Seekarte) bleibt AWS: Mapterhorn hat keine Tiefen. `RZ_TERRAIN=aws` erzwingt
  die alte Quelle (Vergleiche). Quellenregister-Eintrag `terrain` und Über-Fenster nennen beide.

## Farblook und Vignette (11.10.2026)
- Felder `#anim-farblook` (`farblook`: aus | kino | goldene_stunde | noir | lebendig | matt | sonnig | glut | terrakotta |
  vertraeumt | silhouette), `#anim-farblook-staerke` (`farblook_staerke`, 0–1,5) und `#anim-vignette` (`vignette`).
- `_farblookAnwenden()`: SVG-Filter `#rz-farblook` (color-interpolation-filters sRGB) als CSS-`filter` auf
  `map.getCanvas()` — je Kanal `feFuncX type=gamma` (amplitude = Gain × Temperatur/Tönung × (1 − Lift), exponent =
  1/Gamma, offset = Lift), danach `type=linear` (Kontrast um 0,5) und `feColorMatrix saturate`. Die Szene macht
  Seiten-Screenshots → der Filter wirkt im Video; Einblendungen liegen außerhalb der Leinwand. Vignette = `.rz-vignette`
  (radialer Verlauf) im Karten-Container. Stärke mischt linear zwischen neutral und Vorlage.
- **Startreihenfolge:** `bindSetting(…, onLoad)` läuft beim Binden — vor den Konstanten weiter unten. Darum `_spaeter()`
  (setTimeout 0) für die Look-/Farblook-onLoads und `var` für `LINIEN_LOOKS`/`FARBLOOKS` (Kontur/Glow fragen schon beim
  Start). Ohne das brach der Szene-Render mit „Cannot access … before initialization“ ab.
- Test: `tests/test_linien_look.py` F (Filter, Vignette, Noir im Video schwarz-weiß).

## Farbe je Tag (11.10.2026)
- Feld `#anim-farbe-je-tag` (`farbe_je_tag`), Schalter im Aussehen-Panel nur, wenn `_tagesStarts()` Grenzen findet.
- `_tagesStarts()`: Indizes, an denen der Kalendertag wechselt — aus `_ovSeries.epochS` + `tz_offset_min` (Ortszeit der
  Tour), gemerkt je Reihe. `_tagesFarbenExpr(i0, i1)`: `line-gradient` mit harten Wechseln (±1e-6) über die geometrische
  Kumulativlänge `_cumGeoM`; Tag 1 = Track-Farbe, dann `TAGES_PALETTEN[look]`. Eingehängt im „kein Verlauf“-Zweig von
  `applyPreviewColorGradient` nur ohne `_segStarts` (Etappen-/Logbuch-Masken haben Vorrang); gilt für Linie, Glow und
  Lichthof. Prüfstand `window.__rzTagesFarben()`. Test: `tests/test_farbe_je_tag.py` (inkl. Video).

## Editorial-Einblendung und Feld „Tag“ (11.10.2026)
- `ui/js/container.js` `VORLAGEN.editorial` (Stil „frei“, links oben, Plex, Beschriftung oben, Zeilen dist_done · ele_now ·
  day_no); im Animator in `#ct-neu` (nicht im Standbild).
- Live-Feld `day_no` (req time): 1 + Anzahl der `_tagesStarts()` ≤ i. Nur auf der Seite berechnet (der Katalog in
  core/animator.py führt die neueren Felder nicht mehr).
- Look-Wechsel im Panel: setzt Linien-, Geister- (`anim-ghost-color`) und Container-Linienfarben (Übersichtskarte,
  Höhenprofil mit eigener `linienfarbe`) in einem Zug.

## Video-Assistent als schwebendes Fenster (11.10.2026, Schritt 2)
- `ui/js/schnellvideo.js`: im Assistenten-Modus (`opts.assistent`) baut `vaFenster()` statt `openModal` ein
  `#va-fenster` (gleiche Schnittstelle `body`/`close`, dazu `onX`); Lage/eingeklappt in `localStorage["rz.va.lage"]`.
- Live: `zeigen()` ruft `vaLive()` (450 ms entprellt) → `uebernehmen("live")` schreibt über `schnellvideo_uebernehmen`
  und wendet mit `ctrl.anwenden()` an (Undo-Controller, util.js: anwenden OHNE Stapel-Eintrag). Der erste `vorher`
  wird `ausgang`. „Fertig“ = `uebernehmen("fertig")` → `ctrl.applyState(nachher, "Video-Assistent", ausgang)` = genau
  ein ⌘Z-Schritt. „Abbrechen“/✕ = `vaAbbrechen()` → `ctrl.anwenden(ausgang)`. Keyframe-Frage nur einmal je Lauf.
- `vaLeuchten(seite)`: Stufe → Abschnitt der Seitenleiste (`VA_BEREICH`), Klasse `.va-leuchtet` + „Das findest du
  später hier“ für 2,6 s. Die kleine Vorschau-Karte ist im Fenster ausgeblendet (der Animator dahinter ist die Vorschau).
- Test: `tests/test_videoassistent_ui.py` (live ohne ⌘Z-Schritt, Fertig = ein Schritt, Abbrechen, Einklappen, Leuchten).

## Video-Assistent Stufe „Die Geschichte“ (11.10.2026, Schritt 3)
- Reihenfolge der Seiten (`data-va`): 1 Titel · 2 Was für ein Video · **3 Geschichte** · 4 Fotos · 5 Karte · 6 Einblendungen ·
  7 Kamera · 8 Schluss & Musik · 9 Fertig. `VA_BEREICH` entsprechend.
- `schnellvideo_logbuch` liefert je Eintrag zusätzlich `id`, `tag`, `zeit` (Ortszeit), dazu `tage` und `hoechster`.
- `vaGeschichte()` (schnellvideo.js): Liste `#va-g-liste`, Auswahl in `w.lbWahl` (Set der Indizes in `w.lb`), Vorauswahl
  nach Länge (kurz 2 · normal 4 · lang 7; Übernachtungen, Notizen, längste Pausen); „hoch“ schaltet `#sv-highlights`.
  Momente innerhalb ±0,05 eines Regie-Höhepunkts (`v.regie`) sind bei eingeschalteten Highlights gesperrt (`.va-g-aus`).
- `logbuchAnwenden(…, gewaehlt)`: mit Auswahl ohne Mindestdauer und ohne Obergrenze 3. Schnell-Video unverändert.
- Test: `tests/test_videoassistent_ui.py` (Liste, Vorauswahl, gesperrte Momente, Abwahl → kein Schild).

## Video-Assistent Stufe „Halte“ und ⏸ an der Schilder-Spur (11.10.2026)
- Stufen jetzt 10 (`LETZTE = NAMEN.length - 1`, „Schritt {n} von {m}“): … 4 Fotos · **5 Halte** · 6 Karte · 7 Einblendungen ·
  8 Kamera · 9 Schluss & Musik · 10 Fertig.
- `vaHalte()` + `halteAn()` (Vorgabe: Foto-Art „gross“ → an; `w.halteAlle` überschreibt), `HALT_FAKTOR` kurz 0,6 · normal 1 ·
  lang 1,7 auf `stopp_s`; `w.fotoPause` = heranfahren. In `schilderJetzt()` (nur Assistent): aus → `stopp:false`; an → auch
  Sofortbilder halten (`stopp_look: "schild"`). „Bild im Bild“ (pip) hat keine Foto-Schilder → Schalter gesperrt.
- timeline.js `_balkenGruppe({ kopfKnopf: {html, tip}, rc: {knopf} })`: Knopf im Spurkopf; Schilder-Spur → `onSchilderHaltAlle`
  → `window.__rzFotoHalteAlle(soll?)` (Foto-Schilder ohne Clips, ein ⌘Z-Schritt über `sg.speichern(liste, label)`).
- Test: `tests/test_videoassistent_halte.py` (Masca, 8 Fotos: Landschaft/Erinnerung/Social, ⏸ + ⌘Z).

## Video-Assistent Stufe „Kamera“ (11.10.2026, Schritt 5)
- `kamerafahrt(bbox, animS, regie, opt)`: `opt` nur aus dem Assistenten (`w.kamOpt`): `lebendig` 0…1 (0,5 = bisher;
  zNah ± 0,6 Stufen, Neigung 33…57°) und `momente` [{bei, bewegung}] → `momentShots()` statt `gipfelShot()`
  (panorama = Gipfel-Shot, nah = +0,9 Stufen und +10°, ruhig = nichts; zu nahe Momente entfallen).
- `kamMomente()` aus Höhepunkt (`v.regie` hoechster, wenn Highlights an) + `w.lbWahl`; Vorgabe Gipfel → panorama,
  Übernachtung → ruhig, sonst nah; `w.kamBew[key]` überschreibt („andere Bewegung“). `kamOptSetzen()` vor jedem Schreiben.
- Test: `tests/test_videoassistent_kamera.py`.

## Video-Assistent Stufe „Texte“ und Live-Schreiben ohne Sperre (11.10.2026, Schritt 6)
- Reihenfolge: 1 Was für ein Video · 2 Geschichte · 3 Fotos · 4 Halte · 5 Kamera · 6 Texte (Titel/Unterzeile) · 7 Karte ·
  8 Einblendungen · 9 Schluss & Musik · 10 Fertig.
- `schnellvideo_logbuch` liefert `kapitel` [{tag, bei, datum, zeit}] (erste Stelle je Tag). `kapitelTitel()`: bei „normal“/„viele“
  und Reisen je Tag ein Titel-Container (`zeit.von/bis` Art „strecke“, 2,5 s), Abstand ≥ 3,5 s Animation; Tag 1 trägt der
  Haupttitel. „wenige“: keine Unterzeile, keine Foto-Unterschrift; „viele“: `stopp_exif`.
- **Falle:** `rzWarten` legt eine Eingabesperre über die App (`_eingabeSperre`). Das Live-Schreiben des Assistenten läuft
  deshalb direkt über die Brücke (`// warte-ok`, Spinner `.va-f-status` im Fensterkopf) — sonst verpufften Klicks auf
  „Weiter“. „Fertig“ nutzt weiter `rzWarten`. Test `test_videoassistent_ui.py` prüft „kein Klick ging verloren“.

## Video-Assistent Stufe „Fotos“ (11.10.2026, Schritt 7)
- `stoppsWaehlen(…, opt)` / `fotosOhneHalt(…, opt)`: `opt.faktor` (Budget bzw. Höchstzahl × Faktor; Assistent 0,4…1,6 aus
  `w.fotoMenge`, 0,5 → 1) und `opt.kapitel` (Tagesanfänge) → `kapitelZuerst()` nimmt je Kapitel zuerst das beste Foto.
  Schnell-Video ohne `opt` unverändert. `fotoOpt()` nur im Assistenten.
- Anzeige: `.va-im-video` + `.va-foto-grund` (erster Grund aus `grundText`), Satz `#va-f-lead` „n von m“.
- Tests: `test_videoassistent_halte.py` (F: Masca, 2/5/8 Fotos), `test_videoassistent_geschichte.py` (E: je Kapitel).

## Video-Assistent: eigene Vorlagen (11.10.2026, Schritt 8)
- app.py `videostil_vorlage_speichern(name, stil)` → Einstellung `videostil_vorlagen` (Liste `{id, name, stil}`, max. 30;
  gleicher Name ohne Groß/klein ersetzt, `id` bleibt); `stil` nur mit erlaubten Schlüsseln (vorlage, format, laenge, eigen_s,
  look, zahlen, profil, uebersicht, felder, musik, kamera, kam_leb, halte_dauer, halte_alle, text_menge, foto_menge,
  schluss_an, foto_art, highlights, gebaeude). `videostil_vorlage_loeschen(id)`. `schnellvideo_vorschlag` liefert
  `eigene_vorlagen`.
- schnellvideo.js: `#sv-eigene` in `#sv-vorlagen` (Knöpfe `[data-sv-eigen]`, gilt für Assistent und Schnell-Video);
  `stilJetzt()` sammelt den Stil (nach `werteLesen()`), `eigeneSetzen(id)` = eingebaute Vorlage + Knöpfe/Schalter/Regler
  setzen (unter `vlSetzt`, zählt nicht als „angepasst“), danach `vorschau.stil()` und im Assistenten `vaLive()`.
  `w.eigeneVorlage` steuert die Markierung in `vlStand()`. Speichern: letzte Stufe `#va-vorlage-name` +
  `#va-vorlage-speichern`; Löschen per `contextmenu` + `rzConfirm`.
- Test: `tests/test_videoassistent_vorlagen.py`.

## GPX-Inspektor nimmt Symbole und Titel aus dem Logbuch-Baustein (11.10.2026, Schritt 9)
- `ui/js/logbuch_ansicht.js` exportiert zusätzlich `artName`, `titel(x, orte)` und `symbolHtml(art, px)` (rzIcon).
- **Überblick „Willkommen“ (24.10.2026).** `ui/js/willkommen.js`: `window.rzWillkommen(opt)` legt `#rz-willkommen.rzw`
  (Vollbild-Ebene, z-index 900 — Modals 1000 und Toasts 2000 liegen darüber) an: Schnellstart (`data-rzw-aktion`
  track → `pickGpx`, ordner → `library_add_folder("")` + `library_scan_start`), Abkürzungen (`data-rzw-aufgabe`, die
  Aufgaben der alten `startseite.js`), Modulkarten aus `MODULE` (`id, icon, bild, qs, oeffnen`, Texte
  `willkommen.m.<id>[_text]`; „Mehr erfahren“ → `openQuickstart(qs)`, „Öffnen“ → `switchMod`, `medien` = Archiv +
  `#lib-seg-fotos`). Haken `#rzw-beim-start` → Setting `willkommen_beim_start` (Werk aus) beim Schließen. Aufrufe:
  `rzStartseiteNachEinrichtung` (Erststart, `erststart:true` = Haken an, `fertig()` speichert ihn), Boot in `app.js`
  (Setting an, nicht `kein_willkommen`/`__rzKeinPmBoot`), Menü `_open_willkommen_from_menu`, Knopf `#md-neu-ueberblick`.
  Bilder `ui/img/quickstart/*.jpg` (1200×750, auch für den Schnell-Einstieg) erzeugt `scripts/willkommen_bilder.py` aus
  einem Demo-Archiv ohne Privates (Teneriffa, Masca ohne Personen, Teufelsmauer). Neue Schnell-Einstiege `tourseite`,
  `medien`. Test: `test_willkommen`.
  **Schritt-Bilder:** `willkommen_bilder.py` Teil `schritte` (`RZ_WILLKOMMEN_NUR=schritte`, `RZ_DEMO_WIEDER=<demo>` nimmt
  ein vorhandenes Demo-Archiv) nimmt je Schritt einen Ausschnitt mit `spot()` auf: SVG-Ebene mit Maske (Rest abgedunkelt)
  und Leuchtring um die Ziele (JS-Ausdrücke, Element oder Liste = Vereinigung), Ausschnitt 16:10 um Ziel + Kontext,
  DSF 2 → 720×450. Ergebnis `img/quickstart/<modul>-<n>.jpg`, `start-<n>.jpg`, `logbuch-frage.jpg`, `banner-neu/-karten.jpg`.
  `quickstart.js` zeigt sie für `SCHRITT_BILDER` als Zeilen (Bild links, Text rechts) statt des einen großen Bildes, im
  breiten Fenster: neu `openModal({ klasse })` — Zusatzklasse am `#modal`, nur solange dieser Dialog offen ist (beim
  Schließen, `closeAllModals` und beim Zurückholen des Dialogs darunter zurückgesetzt). `app.js`: `_dialogBanner()` und
  neues `_lernenFrageHtml()` (`.rz-lernen-frage`, Bild + „Geht anonym raus“/„Bleibt bei dir“).
  **Bildpfade aus JS immer mit `window.__rzAssetBase`** — die App lädt `index.html` als Kopie aus dem Temp-Ordner
  (`_prepare_html_with_cache_busting`), relative Pfade brechen dort; im Playwright-Test (lädt `ui/index.html` direkt)
  fällt das nicht auf. `test_willkommen` G lädt deshalb die Kopie wie die App.
- **„Neu in GPS Studio …“ + Logbuch-Frage (24.10.2026).** `app.js neueVersionZeigen(info)` im Boot (nur wenn
  `onboarding_done`): `version_zuletzt` ≠ `APP_VERSION` → Dialog mit „Was ist neu?“ (`_updateWasIstNeu`, since = vorige
  Version) und, solange `logbuch_lernen_gefragt` falsch ist, „Ja, anonym teilen“/„Nein, danke“; merkt danach die Version
  (auch bei ×). Erststart: `_lernenFrageHtml("md-fr-lernen")` im Willkommen, `fertig()` speichert Haken, `gefragt` und die
  Version. Nicht in Tests: `get_app_info().kein_willkommen` aus `RZ_KEIN_WILLKOMMEN` (gesetzt von `scripts/run_tests.py`
  und `tests/szene_umgebung.py`) oder `window.__rzKeinPmBoot`. Test: `test_neu_in_version`.
- **Logbuch lernt geteilt (24.10.2026).** `core/lernen.py`: `merkmale(punkte, t0, t1, wege, aktivitaet)`
  → 26 Zahlen (`MERKMALE`: Dauer/Strecke log, Tempo Mittel/p10/p50/p90, Stillstand, Beschleunigung p90, Hm je km,
  Steilheit p90, Punktabstand, Wegarten-Anteile, Tourgruppe one-hot) — keine Orte/Zeiten/Kennungen; `punkte_vorbereiten`
  sortiert einmal je Tour (bisect je Abschnitt). Beispiele (`Api._lern_beispiele`): Bereiche mit `quelle == hand` und
  `art_hand` (setzt `einteilung.bereich_aendern`, wenn `art` übergeben wird) bzw. ältere Handarbeit ohne Name/Notiz;
  gemerkt in `lern_gesendet` (Schlüssel = Hash aus Tour/Bereich/Art, bleibt lokal). `Api.lernen_teilen()` sendet nur
  mit `logbuch_lernen_teilen` (Einstellung, Standard aus), nach Art-Korrekturen gebündelt (`_lernen_spaeter`, 30 s) und
  60 s nach dem Start; dort auch `lernen.modell_holen` (täglich, nur mit `update_check_enabled`). Modell: Softmax-
  Regression (`trainieren`, numpy) als JSON; `logbuch.modell_anwenden` nur für `quelle auto` mit `geraten`/`unsicher`,
  ohne `grund`, ab `SCHWELLE` 0,85 → `grund: "modell"`, weiter „vermutet“. Server: `scripts/lernen_server.py`
  (`bauen` erzeugt `server/lernen/einsenden.php` aus `ARTEN`/`MERKMALE`, `hochladen`, `holen`, `modell`) — Annahme nur
  bekannter Arten/Merkmale, max. 200 je Sendung, 30 Sendungen/Stunde je Anschluss (Hash aus IP + Tagessalz, 2 h),
  Ablage `/_lernen_daten/<Monat>.jsonl` (per `.htaccess` gesperrt). Training/Veröffentlichen: `scripts/logbuch_lernen.py
  [--veroeffentlichen]` mit Hürden (≥ 200 Beispiele, ≥ 3 Arten à 20, zurückgehaltene sichere Antworten ≥ 90 % richtig
  bei ≥ 30 % Abdeckung). Test: `test_logbuch_lernen`. Datenschutzerklärung reisezoom.com §11 ergänzt (24.10.2026).
- **Wegtyp unter dem Track (24.10.2026).** `core/wegtyp.py`: Proben alle 60 m (`proben_orte`), dazu
  die nächste Linie ≤ 22 m (Zoom 12: 45 m) aus der Ebene `transportation` der OpenFreeMap-Vektorkacheln (eigener kleiner
  MVT-/Protobuf-Leser `linien()`, keine Abhängigkeit). Klassen: autobahn (motorway/trunk), strasse, weg (track), pfad,
  radweg (path/cycleway), faehre, bahn. Zoomstufe: die erste aus 14/12/10 mit ≤ 300 Kacheln (Schottland 5 900 km: Zoom 10, 201 Kacheln, ~20 s); in Zoom 10 zählen nur faehre/bahn (kleine Straßen fehlen dort). Proben tragen die Meter seit der vorigen; `anteile` gewichtet nach Strecke, Lücken über 300 m zählen als unbekannt; Fähre nur bis 60 km/h. Zwischenspeicher
  `<_tilecache>/wegtyp/<Datenstand>/<z>/<x>/<y>.pbf`; Ergebnis je Tour in der Tabelle `logbuch_wege` (`lesen`/`merken`,
  `VERSION`). TLS über `core.net.ssl_context()`. Regeln: `logbuch.wege_anwenden` (vor allen Tempo-Regeln, nur `quelle !=
  hand`): ≥ 60 % Fährlinie → uebersetzen, ≥ 60 % Autobahn bei gehen/laufen/rad/unsicher → fahrt (sicher), unsicher mit
  ≥ 50 % Radweg → rad (vermutet); `grund` und `wegtyp` (Anteile) stehen am Eintrag, spätere Rate-Regeln lassen `grund`
  in Ruhe. `logbuch.eintraege(..., wege=)` an allen drei Stellen (`_logbuch_folge`, `logbuch_kurz`, `_logbuch_antwort`).
  Brücken `logbuch_wege(path, neu)` (rechnet, merkt, `geaendert` = so viele Einträge mit anderer Art → Oberfläche liest
  neu) und `logbuch_wege_stand(path)` ({fertig, gesamt} Kacheln für die Ladeanzeige). Tour-Seite: Zeile `.lba-nachladen`
  (Ortsnamen → Sehenswürdigkeiten → Wege mit Zähler), Inspektor: Schritt im Hintergrund-Kasten. Test:
  `test_logbuch_wegtyp` (Kachel-Fixtures `tests/daten/wegtyp`).
- **Ein Logbuch für alles (24.10.2026).** Gemeinsam für Tour-Seite und GPX-Inspektor:
  - `rzLogbuchAnsicht.menueEintraege(x, U)` baut das Eintrags-Menü (umbenennen mit „Meine Orte“-Haken, Notiz, bestätigen,
    Art, Im Video, teilen, zusammenlegen, als eigene Tour, löschen); `U` = Umgebung der Ansicht: `aktion(label, was, params,
    opt)` (→ `einteilung_aktion` + eigenes Rückgängig), `frage`, `liste`, optional `titel`, `karteZeigen`, `alsTour`,
    `punktLoeschen`, `teilenStellen(x)`, `vorAlsTour(x)`, `hinten(x)`. Menüpunkt `{sym|symHtml, text, tu, aus, unter, art}`,
    `{kopf}`, `"-"`; jede Ansicht zeigt ihn in ihrer Form (Tour-Seite `.lba-menue`, Inspektor `_lbMenue`/`.gpxi-lb-menue`).
  - `rzLogbuchAnsicht.frageDialog(titel, wert, mehrzeilig, ortHaken, praefix)` — ein Dialog, Kennungen `<praefix>-frage…`
    (`lba` / `gpxi-lb`). `bearbeitbar(x)`: Abschnitte und Punkte mit id; gelöscht werden Punkte außer Start/Ziel.
  - `ui/js/logbuch_strahl.js` (`rzLogbuchStrahl`): `svgHtml(o)` zeichnet Tage · Bewegung · Höhenprofil (`profil` =
    [[Zeit, Höhe]]) · Punkte · Achse, `extra(X, W)` für weitere Spuren, `kennung` für eindeutige Muster-IDs.
    Der Inspektor ruft es in `_lbStrahlRender` (+ POI-, Eigene-, Befund-Spur, Cursor, Ziehen bleiben dort);
    die Tour-Seite nimmt `einbauen(box, opt)` (Klick → `lb.waehlen`, Mausrad-Zoom, Doppelklick Tag/ganz). Profil der
    Tour-Seite: `gpxinspect_load` im Hintergrund (`tourseite.js _strahlProfil`).
  - **Eine Liste**: `rzLogbuchAnsicht.listeHtml(liste, d, c)` / `eintragHtml(x, c)` — Zeilen `.lba-eintrag`
    (`data-lba-id` + für die Kopplung im Inspektor `data-lb`, `.lba-punkt`, `.lba-eigen`), Tagesabschnitte
    `section.lba-tagblock` mit klebendem `.lba-tagkopf[data-lba-tagkopf]`. `c`: `orte`, `gewaehlt(id)`, `gewKlasse`
    (Inspektor `ist-gewaehlt` wie Zeitstrahl/Karte), `details` (Hm, Tempo), `punktSymbol(p)`, `tagKlick`. Der Inspektor
    (`_lbListeRender`) bindet Klick/⇧/⌘ (Mehrfachauswahl), „vermutet“ und Tageskopf (Zoom) selbst; sein helles Blatt
    steht als `.gpxi-lb-liste .lba-*` in `modules/gpxinspect/ui/module.css` (Marc, 13.09.2026).
- `modules/gpxinspect/ui/module.js`: `_lbSym(art)`, `_lbPSym(p)` (eigenes Symbol escaped, sonst Strich-Symbol), `_lbTitel(x)`
  (Titel mit `_lbOrte`, Format wie `logbuch_orte`). Ersetzt die Emojis aus `_LB_ICON` (bleibt nur als Rückfall, falls der
  Baustein fehlt) in Liste, Kopf-Chips, Menüs, Tabelle, Info-Kasten und Kartenmarken (`neu()` setzt jetzt `innerHTML` —
  Aufrufer liefern escaptes HTML). Schmale Blöcke im Zeitstrahl: `<g class="gpxi-lb-blsym">` mit dem SVG-Symbol statt Text.
- Daten, Bearbeiten und Profi-Werkzeuge bleiben im Inspektor (er kann auch Dateien außerhalb des Archivs zeigen —
  `logbuch_vorschau`), die Liste wird also nicht durch `zeichnen()` ersetzt.


## Video-Assistent: Strich-Symbole und Kurztitel (11.10.2026, nach den Testvideos)
- `vaIc(name, px)` (schnellvideo.js): Zweck-/Kamera-Karten und die Fertig-/Bericht-Liste tragen rzIcon-Namen statt Emojis.
- Titel: `unhandlich(x)` (Emoji, „…“ oder > 40 Zeichen) zählt im Assistenten wie ein Dateiname → erster Vorschlag aus
  `schnellvideo_titel_vorschlaege` wird übernommen; `kurzName(x)` (ohne Emojis und Klammern, bis zum ersten `:`/`|`/`+`/` - `,
  höchstens 40 Zeichen) kommt als Chip dazu. Achtung: `EMOJI` hat `/g` (für replace) — zum Prüfen `EMOJI1` ohne `g`
  (sonst merkt sich `.test()` den `lastIndex`).
- Test: `tests/test_videoassistent_vorlagen.py` Abschnitt F.
- Unterzeile: `datumText(v)` zeigt bei Reisen (> 36 h zwischen `start_epoch` und `end_epoch`) den Zeitraum; `ortKurz(ort)`
  kürzt lange Ortslisten auf die Gegend (Teil nach dem letzten Komma, höchstens die letzten zwei „ · “-Teile, ≤ 40 Zeichen).
  Gilt für Schnell-Video und Assistent.
- `amRand(x, lbRand(w))`: Rand in Sekunden (erste 1 s, letzte 0,5 s der Fahrt, je mindestens 2 %) umgerechnet auf die Animationsdauer; Schilder kurz vor dem Ziel bekommen ein kürzeres `after` (endet 0,3 s vor dem Ende der Fahrt = Beginn der Schlusskarte). Logbuch-Momente am Start/Ziel werden in `logbuchAnwenden` nicht zu Schildern und sind in
  `vaGeschichte` gesperrt (`sperrGrund`: Start → Titel, Ziel → Schlusskarte, sonst Höhepunkt). Test: test_videoassistent_geschichte.

## Foto-Brücken: Sperre auch für tour_medien_zahlen (11.10.2026, Klicktest)
- `tour_medien_zahlen` steht jetzt in der `_db_gesperrt`-Liste (app.py); `fotos_laufwerk_verbinden` (laufwerk_url),
  `fotos_video_standbild` (zeile) und `_foto_nach_schreiben` (neu_lesen) nehmen `clib._DB_LOCK` um ihren Datenbank-Aufruf.
  Ohne Sperre lasen zwei Fäden gleichzeitig auf der gemeinsamen Verbindung → `sqlite3.InterfaceError: bad parameter or
  other API misuse`. Test: `tests/test_tour_medien_sperre.py` (8 Fäden; ohne Fix rot).

## Startseite auf dem Laufwerk der App (11.10.2026, macOS)
- WKWebView liest beim Laden einer file://-Seite (pywebview `loadRequest`) nur auf dem Laufwerk der Seite. Die Startseite
  (`_prepare_html_with_cache_busting`, Kopie von ui/index.html mit `?v=`-Links) lag im System-Temp — lag das Bündel auf
  einem anderen Laufwerk (externe Platte, direkt aus dem DMG), lud kein CSS/JS („Programmdatei fehlt“). Ebenso beim
  Start mit `TMPDIR` auf einem anderen Laufwerk als das Bündel.
- `_start_html_ordner()`: gleiches Laufwerk → `<tmp>/reisezoom_gps_html` wie bisher; sonst neben dem Ordner, den
  `NSFileManager URLForDirectory(NSItemReplacementDirectory, appropriateForURL: UI_DIR)` auf dem Laufwerk der App
  vergibt (`…/.TemporaryItems/…/reisezoom_gps_html`); kein beschreibbarer (DMG) → `None` → `ui/index.html` direkt
  (relative Links gehen dort; beim Beenden wird sie nicht gelöscht). Windows/Linux unverändert.
- Test: `tests/test_start_html_laufwerk.py` (braucht Repo und Temp auf verschiedenen Laufwerken für Fall B).

## „Stil + Verhalten auf alle“ mit Fotostopp (11.10.2026, Bugreport)
- `#se-apply-all` (module.js): ist das Ausgangsschild ein Foto (`imageSrc`, kein `clip`), gehen zusätzlich `STOPP_KEYS`
  (stopp, stopp_s, stopp_look, stopp_stil, stopp_pin_s, stopp_anflug_s, stopp_abflug_s, stopp_kamera, stopp_zoom,
  stopp_schwenk, stopp_ken, stopp_ortzeit, stopp_exif) auf alle anderen Foto-Schilder; `stopp_bei` (Stelle) bleibt.
  Test: `tests/test_fotostopp_alle.py`.

## Video-Assistent: Fotos groß, alle Medien, Musik-Liste, Live bei jedem Klick (11.10.2026, Marc-Punkte)
- Fotos (schnellvideo.js): Kachel mit `.sv-foto-gross[data-sv-gross]` → `rzFotos.gross(pfad, liste, { oben: true })`
  (fotos.js: Option `oben` = Klasse `.ganz-oben`, z-index 4000 über Assistent/Dialog). „Alle Medien der Tour“
  (`[data-sv-alle]`, `#sv-alle`): `tour_medien(pfad)`, Vorschaubilder je 40 über `fotos_thumbs`; Klick → `alleUmschalten`:
  vorhandenes ab-/anwählen, sonst `schnellvideo_fotos(pfad, 1, [pfad], "foto", true)` bzw. `schnellvideo_clips(pfad, 1, [pfad], true)`
  holen, `gewaehlt: true, wert: 1000` (Vorrang in `stoppsWaehlen`/`fotosOhneHalt`), `listeDazu` hält die Abwahl-Menge bei
  ihren Dateien. Gewählte Clips zählen auch ohne den (entfallenen) Clips-Schalter.
- Musik: `#va-musik-liste` (nur Assistent; `#sv-musik` dort ausgeblendet) aus den Optionen von `#sv-musik`; `hoerenStart(d)` /
  `hoerenStopp()` über `ton_url`; `#sv-musik-hoeren` (▶ neben dem Menü) wieder im Markup (fehlte seit 0.9.782, Handler war da).
- Live: ein Zuhörer (`change`/`click` in `[data-va]`) ruft `vaLive()` (250 ms entprellt) — vorher nur einzelne Knöpfe.
- Tests: `tests/test_videoassistent_medien.py` (Masca: 8 Vorschläge, 167 Medien), `test_videoassistent_ui.py` (Look/Profil sofort, Musik-Liste).

## Video-Assistent Stufe 1 = Vorlage (11.10.2026, Marc: „Stufe 1 ist eh sehr seltsam“)
- Assistent: `#sv-vorlagen` (Weite/Tagebuch/Puls) ist `hidden` — der Zweck (`data-va-zweck`) setzt sie weiter über
  `vorlageSetzen`; eigene Vorlagen (`#sv-eigene`) stehen im Assistenten als `.va-karte` in `#va-zweck`, im Schnell-Video wie
  bisher in `#sv-vorlagen`. Klick-/Rechtsklick-Handler hängen an beiden Behältern; Zweck-Klick hebt `w.eigeneVorlage` auf.
- Länge „eigen“ nur im Assistenten: Knopf + `#sv-eigen-zeile`/`#sv-eigen` (LAENGE_MIN…600 s); das Schnell-Video bleibt bei Kurz · Normal · Lang (Entscheidung 0.9.782, test_schnellvideo_mehr).
- Test: `tests/test_videoassistent_vorlagen.py` Abschnitt G.

## Video-Assistent: Vorschau beim Einstellen, Lupe, Mediathek-Warten, Kamera-Clips (11.10.2026 nachts)
- Animator-Schnittstellen (module.js): `__rzGeheZuZeit(t)` (echter Zeitleisten-Scrubber, `_tpGeheZu`), `__rzVideoPhasen()`
  (`_sgPhasen`), `__rzTpZeit()` (Prüfstand), `__rzAnimSigns.alleZeigen(an)` / `.alleAn()` („Vorschau: alle Schilder“).
  Tasten-Handler ignoriert Tasten, solange ein sichtbarer `[role=dialog][aria-modal=true]` offen ist (Lupe, Foto-Editor).
- schnellvideo.js `vaVorschauStelle()`: je Stufe (`vaSeiteJetzt`) alle Schilder an (2/3/4) und Zeit (1/6: 1,5 s; 2/3/4: kurz vor Fahrtende + `__rzGesamtsicht()` = `fitTrackPreview(false)`, nicht animiert;
  7/8: Mitte; 9: G−1); nach jedem Live-Schreiben erneut (das Anwenden setzt den Scrubber zurück); Fenster-`close` schaltet aus.
- `lupe(pfad, liste)`: `.sv-lupe` (z 3900) mit `fotos_gross`; „Im Foto-Editor öffnen“ = `rzFotos.gross(…, { oben: true })` (z 4000)
  darüber. Tasten in der Capture-Phase.
- Mediathek: `schnellvideo_fotos` prüft Erreichbarkeit je Ordner (`os.path.isdir`, gemerkt) statt `os.path.exists` je Datei
  (NAS: 423 Fotos ≈ 60 s) und liefert `_mediathek_stand(n_fehlt)` = {n_fehlt, einlesen, bib_bereit}. Oberfläche: `w.fotosLaden`
  („werden gesucht …“), `w.fotosWarten` („Warten auf die Mediathek …“, alle 3 s neu, höchstens 60×).
- `.spinner` (app.css) war undefiniert — jetzt ein Ring (`ass-spin`).
- Alle Medien: `alleStand()` schaltet nur Klassen um (kein Neuaufbau), Kachel `.laedt` während des Holens.
- Kamera-Clips: `ui/media/kamera/{fahrt,folgen,fest,panorama,nah,ruhig}.mp4` (480 px, stumm, ~150 KB; Teide, gerendert mit dem
  eigenen Renderer über `__rzSchnellPatch`), `kamClip(k)` in Karten und Momente-Zeilen.
- Test: `tests/test_videoassistent_vorschau.py` (Brücke verzögert/gefälscht für das Warten).
- Platz für das Fenster: seit 12.10.2026 `vaFenster().platz()` (siehe „Neue Optik“ unten) — die Fläche weicht auf der
  überdeckten Seite aus (`--va-platz-l/-r`); der ResizeObserver der Fläche passt die Vorschau ein.
- Raster „Alle Medien“: `grid-auto-rows: 54px`, Bild absolut (vorher drückte `img { height:100% }` die natürliche Höhe durch).

## Medien: Ladeanzeige sofort beim Öffnen (12.10.2026)
- `rzFotos.mount` (fotos.js) zeichnet vor dem ersten `await` (settings_get, fotos_letzter_stand) „Medien werden geladen …“
  (`.fotos-laedt`, nur wenn noch nichts geladen ist) und links „Ordner werden geladen …“, falls die Leiste leer ist.
- Test: `tests/test_medien_laden_anzeige.py` (die beiden ersten Antworten 4 s verzögert).

## Nachträge Klicktest 12.10.2026 morgens
- `__rzGesamtsicht()` fährt den Überblick direkt (`cameraForBounds` + `jumpTo`), nicht über `fitTrackPreview` — dessen
  `moveend` setzt bei Keyframes die Keyframe-Kamera an der Scrubber-Stelle wieder und überschrieb den Überblick (im
  WebKit-Test unbemerkt, weil zweimal derselbe überschriebene Zoom verglichen wurde; der Test vergleicht jetzt mit dem
  Ziel-Zoom und dem Start).
- `__rzFotostoppFenster()` = Phasen „Foto groß“ in Videosekunden; `freieStelle(ph)` wählt für Karte/Einblendungen eine Stelle
  nahe der Mitte außerhalb davon.
- Archiv `reload()` zeichnet vor der ersten Abfrage („Touren werden geladen …“ mit `.spinner`), solange `_tourenGeladen` falsch ist.
- Assistent-Raster: `.sv-alle-bild` setzt `opacity`/`filter` der Vorschlags-Kachel zurück (sah wie abgewählt aus).

## Weltumrundung und Import freier Web-Projekte (12.10.2026, Web-Version)
- `kamerafahrt(bbox, animS, regie, opt, linie)` (schnellvideo.js): umspannt die Box ≥ 300° Länge, liegen die Übersichts-
  Keyframes am Anfang über `linie[0]`, am Ende über `linie[-1]` (Breite: Mitte der Box). Vorher Mitte der Box = Gegenseite
  (abgewickelt −166,6° bei Berlin westwärts) bzw. irgendwo (roh −180…180). Bereits gespeicherte Projekte behalten ihre
  Keyframes. Test: `tests/test_weltumrundung_uebersicht.py`.
- `_umschlag_einspielen` (app.py): `projekte.json` mit `track_hash` „frei:…“ → `_frei_einspielen`, auch ohne `frei.json`
  (das Web legt track.gpx + tour.json bei). Vorher als Tour eingespielt: `geo_hashes` gesetzt, `haupt_etappe.gpx_path` zeigte
  auf eine andere Datei als die geladene → `__rzAnimBereit().route` nie wahr, Render „Routen-GPX lädt“ bis zur Zeitgrenze.
  Test: `tests/test_etappe_paket.py` Abschnitt E.

## Video-Assistent: neue Optik (12.10.2026)
- Eigener Rumpf `vaRumpf()` in `rzSchnellVideo` (schnellvideo.js), `body: ASS ? vaRumpf() : …` — das Schnell-Video behält
  seine Vorlage (ohne Assistenten-Reste). Gleiche IDs wie dort (`#sv-fotos`, `#sv-musik`, `#sv-zahlen`, `[data-sv-gruppe]`,
  `[data-sv-feld]` …): die Logik dahinter ist dieselbe. Je Stufe `<section data-va="n">` mit `.va-h` (Frage) und `.va-sub`.
- Bausteine: `karte()` = Bildkarte `.va-bk` (Bild/Clip, `.va-haken` bei `.is-on`), `wahl()` = gleich breite Knöpfe `.va-wahl`,
  `schalter()` = `.va-schalter` (Schalter-Checkbox), `details()` = `.va-details` (Aufklapper mit Anzahl rechts).
- Grafiken aus der eigenen Tour: `routeSvg({bei})` (v.linie, Punkt an Stelle `bei`), `profilSvg()` (v.profil),
  `textBild(menge)` (Titel/Unterzeile aus den Eingabefeldern, erstes Foto; `vaTexte()` zeichnet sie bei jedem Besuch neu).
  Momente: Foto mit |bei − Moment| < 0,035, sonst die Linie mit Punkt.
- Medien: `ui/media/assistent/vorlage_{erinnerung,social,landschaft}.mp4`, `halt_{an,weiter}.mp4` (Masca der Testumgebung,
  über den echten Assistenten eingerichtet und mit dem eigenen Renderer gerendert, 480 px, stumm) und `look_<name>.jpg`
  (Überblick derselben Strecke je Look, ohne Einblendungen/Keyframe-Pins, 480 × 300). `vaClip(pfad)`; bei
  `prefers-reduced-motion` ohne autoplay, Abspielen beim Darüberfahren. `zeigen()` spielt nur die Clips der sichtbaren Stufe.
- Fenster `vaFenster`: links (`top` = Oberkante der Arbeitsfläche, `bottom: 12px`), Griff `grip-vertical`, Lage in
  `rz.va.lage2`. `platz()` misst Fenster ↔ `.anim-canvas` und setzt `--va-platz-l` oder `--va-platz-r` (≤ 60 % der Fläche),
  bei Ziehen-Ende, Ein-/Ausklappen, Fenstergröße; eingeklappt kein Platz.
- Fuß: eine Hauptaktion (`#va-weiter`, am Ende `#sv-uebernehmen`), `#va-skip` versteckt (Prüfstand). ✕ = `m.onX` → Leiste
  `#va-ende` („Assistent beenden?“ Verwerfen = `vaAbbrechen` · Übernehmen = `uebernehmen("fertig")` · weiter).
- Fotos: Häkchen nur an `va-im-video`; Wenige/Ausgewogen/Viele = `w.fotoMenge` 0,1/0,5/0,9 — die Zahl je Knopf rechnet
  `fotosZeigen()` mit `stoppsJetzt()` + `ohneHaltJetzt()` für jeden Wert aus. Halte: Karten `[data-va-h-art]` schalten die
  versteckte `#va-h-alle`. Musik: vier sichtbare Zeilen (gewähltes Stück immer dabei), Rest `.va-mu-mehr` bis „Alle Musikstücke“.
  Zusammenfassung: sieben Zeilen aus `vaListe` mit `[data-va-geh]`.
- Neue Symbole in icons.js: `bookmark`, `grip-vertical`, `monitor`.
- Tests angepasst: `test_videoassistent_ui` (✕-Leiste, sieben Zeilen, „Ändern“), `_vorlagen` (Clips, „Als Vorlage merken“),
  `_halte` (Mengen-Knöpfe), `_vorschau` (Fenster links, Karte daneben).
- Besondere Momente (12.10.2026, Marc): `hlListe()` = Höhepunkte aus `v.pois` (hoechster, steilster→steilste, schnellster→schnellste)
  plus „halbe“ (Distanz entlang `v.linie`); `w.hlArten` (nur Assistent, Set) wird in „Die Geschichte“ als Zeilen `data-va-g="hl:<art>"`
  gewählt und geht als `highlights_arten` (+ „wegpunkte“) ins Projekt; `#sv-highlights` (versteckt) = mindestens eine Art. Belegte
  Stellen (± 0,05) sperren Logbuch-Momente nur für gewählte Arten. Stufe 8 ohne Highlights-Karte. Eigene Vorlagen merken `hl_arten`.
- Nur im Animator: `switchMod` (app.js) meldet `rz-modul` {slug}; `vaFenster` blendet sich außerhalb aus (`hidden`, ohne `va-offen`),
  zurück im Animator `o.beimAnimator()`: anderes Projekt → schließen, sonst nach `__rzSchnellBereit(P.id)` neu eintragen (`vaLive`).
  `uebernehmen("live")` bricht nach dem Speichern ab, wenn der Animator nicht mehr aktiv ist (Karte abgebaut — sonst MapLibre-Fehler).

## Kartenfehler nach Modulwechsel, F-16, F-17, schwebende Zusatztouren (12.10.2026)
- MapLibre-Patches 15/16 (`ui/vendor/maplibre-gl.js`, Wächter `tests/test_vendor_patches.py`):
  `/* rz-patch elevcenter */` — `_updateElevation` setzt `_elevationCenter` nach, wenn das Gelände erst während einer
  animierten Kamerafahrt dazukam (vorher `e.wrap` auf undefined in `_getOverscaledTileIDFromLngLatZoom`);
  `/* rz-patch taskqueue */` — `TaskQueue.run` mit try/finally: ein Fehler in einer Render-Aufgabe ließ `_currentlyRunning`
  stehen, jedes weitere Bild warf „Attempting to run(), but is already running.“ (Vorschau stand). Ausgelöst beim
  Neuaufbau des Animators nach Modulwechsel (9:16/Nachtkarte/Gelände), ~2 von 3 Läufen; danach 0 von 3.
  `/* rz-patch datumsgrenze */` (14.10.2026, Web-Version) — in `coveringTiles` (`xe`) wird der Kamerapunkt `a` auf die
  Weltkopie der Mitte `s` gelegt (`a.x-=Math.round(a.x-s.x)`). An −180° lag er sonst eine Erdbreite daneben; der Abstand
  Kamera↔Mitte (Nenner der LOD-Formel) war ~1 Welt, jede Kachel galt als nah → feinste Stufe überall (gemessen 54 633
  Gelände-, 10 350 und 8 461 Kacheln für ein Bild), `_updateRetainedTiles` lief minutenlang (Stapel per CDP-Pause). Kein
  Globus- oder Geländeproblem: mit flacher Karte verschob es sich nur. Dazu im Animator: die Stützstellen der ruhigen
  Kamera (`_faithCams`, Mercator-x) werden fortlaufend abgewickelt und `_faithSeek` mischt x auf dem kürzeren Weg und
  faltet auf 0…1 (vorher Sprung −178° → −162° → +16°); `rzMlCamApply` faltet die Länge auf −180…180; `_trackAufUmrundung`
  (JS) / `_track_auf_umrundung` (core/timeline.py) legt einen auf den Track aufgelösten Center-Endpunkt auf die Umrundung
  des festen Gegenpunkts (abgewickeltes Ziel −346,6° gegen Übersicht 13,4° → keine 360°-Drehung). Test
  `test_weltumrundung_kamera.py` („langsam“: Render-Ablauf Bild für Bild, Hänger/Sprung/Kachelflut/Drehung/Pendeln).
- F-16: `core/mapstyles.py` `OHNE_VIDEO_FREIGABE` — Regionen mit `commercial_video` „unknown“/„false“ im Register fallen aus
  `ORTHO_REGIONS` (Python und JS-Katalog) und stehen als `KNOWN_GAPS` mit Grund (`map.gap.<id>.reason`). Derzeit `it`.
- F-17: Schnell-Video „Weite“: Live-Werte `anker: "bc"`, mit Profil über dessen Kopfzeile (wie Puls); Übersichtskarte
  bleibt oben rechts (`y: 3`); Dialog-Vorschau `.sv-vk-zahlen.art-weite` unten (`.ueber-profil` 19 %).
- `ui/js/rz-line3d.js`: Versatz über Gelände = min(`offsetM`, `offsetPx` (8) × Meter je Bildpunkt), je ganzer Zoomstufe
  neu (wie die Höhen); je Spur gesetzte `offsetM` (Glanzlicht 150,5, Ghosts 145…) skalieren mit. Flüge (`agl`) unberührt.
  `opts.offsetPx: 0` = alter fester Versatz (Prüfstand). Test: `tests/test_line3d_hoehe.py` (node, nachgebaute Karte).
- Schwarm-Vorschau: Punkte je animierter Tour = clamp(12 000 / Tourenzahl, 150, 1500) statt fest 150 (Render weiter 1500).
- Fotos auf externen Platten (12.10.2026, Suite rot nach dem Umzug der Test-Temps auf die externe Platte): `core/fotos.ist_fern`
  galt für ALLES unter /Volumes (außer Startplatte) → USB/Thunderbolt-Platten wie NAS. Jetzt `_mount_lokal(wurzel)` (`/sbin/mount`,
  Option „local“, je Laufwerk gemerkt); unbekannt = fern wie bisher. `core/laufwerke.info`: bei `art == "extern"` zusätzlich
  `os.path.isdir(p)` (die gemerkte Lesbarkeit `_LESBAR_MERK` hielt einen entfernten Ordner sonst bis zu LESBAR_MERK_S für „da“).

## Suite schneller (12.10.2026, Marc: „zweieinhalb Stunden? das wird ja immer länger“)
- 450 Tests, 151 min — 283 Tests zusammen 5 min, die 25 längsten 80 min, alles nacheinander auf einem von 12 Kernen.
- `scripts/run_tests.py --parallel=N`: zuerst alle übrigen zu N gleichzeitig (kurze zuerst, eine Bahn nimmt von hinten die längsten; Dauern aus `tests/.dauern.json`
  vom letzten Lauf), danach EINZELN, was rendert oder Zeiten misst — `allein(name)`: „langsam“ oder Name enthält ein Wort aus
  `ALLEIN_MUSTER` (render, szene, kachel, tempo, zeit, haenger …) bzw. „schnell“ (nicht „schnellvideo“). Wird ein Test nur
  unter Last rot, hier eintragen. Nachtlauf und Release-Gate (`release_check.sh`): `--parallel=3` (`RZ_SUITE_PARALLEL=1` = wie früher).
  Erster Lauf 12.10.2026: **69 min statt 144–151**. Nur unter Last rot (einzeln grün) waren drei Klicktests, die auf kurze
  Zwischenzustände warten („wird eingelesen …“, „wird gesucht …“, Neustart): `fotos_startort`, `etappe_ohne_gps`,
  `videoassistent_vorschau` → stehen jetzt in `ALLEIN_MUSTER`.
- **Dokumente zur Tour (`core/dokumente.py`, 12.10.2026):** Tabelle `tour_dokumente(tour, pfad, name, art, groesse, mtime,
  text_norm, n_zeichen, added_at)`, Schlüssel = `tracks.tour_id` (sonst `gh:<geo_hash>`; `track_hash_migrieren` zieht
  `gh:`-Schlüssel mit). Nur Verknüpfung, die Datei wird nie angefasst (Dateischutz unberührt). Text: PDF über **pypdf**
  (neu gebündelt, Spec `collect_submodules`, Credits), .txt/.md/.csv direkt, .docx/.odt aus dem ZIP, HTML ohne Tags;
  `text_norm` = `library._norm(name + text)`, höchstens 40 000 Zeichen. Suche: `library._DOKUMENTE_DA` (gesetzt in
  `schema_anlegen`/`verknuepfen`) → in `_build_where` je Wort `(FTS-MATCH oder LIKE) OR tour_id IN (… text_norm LIKE …)`;
  ohne Dokumente bleibt die Abfrage unverändert. Vorschau `vorschau()` über `exif.extract_quicklook_thumbnail` (macOS) bzw.
  Pillow. Brücken `tour_dokumente`, `tour_dokumente_hinzu`, `tour_dokument_entfernen`, `tour_dokument_vorschau`; UI
  `tourseite.js` `_dokumente` (eigene Drop-Zone auf `.ts-links`, nur `nativePath`). Test: `test_tour_dokumente.py`.
- **Kommandozeile `gpsstudio` (`core/cli.py`, 13.10.2026):** Einstieg `app.py cli <command>` (vor `main()`), im Bundle
  dieselbe Programmdatei; Windows bekommt per Spec eine zweite EXE `gpsstudio.exe` mit Konsole (die App hat
  `console=False`), am Namen erkannt → direkt CLI. `app.CLI_MODUS` macht `Api()` nebenwirkungsfrei (keine Migration, kein
  `_bib_oeffnen`/Sperre, kein Register-Lauf, keine Cloud); Archiv über `library.open_db_lesend` (`mode=ro`, FTS/Dokumente-
  Flags aus dem Bestand), Projekte in einem Temp-`DATEN_ORT` (danach `_ds.ordner_loeschen`). Video: unsichtbare Chromium-
  Seite mit Brücke in Threads (Schreib-Aufrufe wie in der Szene gesperrt, außer `session_`/`projekt_`/`schnellvideo_`/
  Render; `schnellvideo_anlegen` ohne `letzte`), echter Schnell-Video-Dialog (`[data-sv-vorlage]`, `[data-sv-eigen]`,
  Format/Länge, `#sv-fotos-an`) → `#sv-animator` → Haken `window.__rzSchnellFertig` → `__rzSchnellRender({ziel})` →
  `animator_status` bis fertig. Kartenbild: `loadGlobalGpx` + Tour-Map + derselbe Render-Knopf (PNG). stdout = genau eine
  JSON-Zeile (sys.stdout wird nach stderr umgebogen), Konsolen-Log im CLI-Modus nur ERROR (`core/logger`). Einrichten:
  `cli.einrichten/status` (`~/.local/bin/gpsstudio` bzw. `%LOCALAPPDATA%\Microsoft\WindowsApps\gpsstudio.cmd`), Brücken
  `cli_status`/`cli_einrichten`, UI Einstellungen → Allgemein → „Für Fortgeschrittene“. Test: `test_cli.py` (Render nur
  mit `RZ_LANGSAM`, das run_tests bei `--langsam` setzt; Einzel-Liste).
- **Kommandozeile schreibt nicht in die Bibliothek (31.10.2026, Nutzer-Meldung Windows + NAS):** `_vorbereiten` meldet die
  Bibliothek nicht beim Dateischutz an (nur lesend), aber `SESSIONS_GPX_DIR` und `PROJEKT_VORSCHAU` zeigten seit dem
  Modul-Import auf die eingestellte Bibliothek: `_save_snapshot` legte die Tour-Kopie dort ab, die unsichtbare Seite das
  Projekt-Vorschaubild und (Archiv-Modul) Kartenbilder. Dateischutz verweigerte `ersetzen` („ausserhalb“) — und damit
  auch das Löschen der schon geschriebenen `.tmp`. Jetzt: `SESSIONS_GPX_DIR`/`PROJEKT_VORSCHAU` → Temp-Ordner,
  `LIBRARY_THUMBS/MAP_THUMBS/COVERS` → gewählte Bibliothek (nur Lesen, auch mit `--library`),
  `library_kartenbild_speichern` antwortet im CLI-Modus `nur_lesend`. Vorbeugend prüfen `version_ablegen` und
  `library_kartenbild_speichern` den Dateischutz VOR dem Schreiben der Zwischendatei. Test
  `test_cli_bibliothek_unberuehrt` (Render einer fremden GPX: keine Verweigerung, keine neue/geänderte Datei in der
  Bibliothek, verweigertes Ablegen ohne Rest).
- **Kommandozeile ohne erreichbare Bibliothek, alle Videovorlagen (03.11.2026, Nutzer-Meldung Windows + NAS + SSH):**
  - *Bibliothek:* Eine SSH-Sitzung mit Schlüssel-Anmeldung hat unter Windows keine Netz-Anmeldedaten; `Path.is_file()` auf
    `bibliothek.json` warf dort WinError 1326 (unter Python 3.14/macOS sagt `is_file` bei jedem OSError still `False`).
    `cli._bibliothek_lesbar` macht `os.stat` selbst und trennt „gibt es nicht“ (FileNotFound/NotADirectory) von „nicht
    lesbar“ (übrige OSError → Meldung `cli.bibliothek_nicht_erreichbar` mit Ausweg). `_vorbereiten(…, ohne_bibliothek,
    datei_reicht)`: bei `--no-library` oder nicht lesbarer *Standard*-Bibliothek + GPX-Datei für render/map-image →
    `cbib.anlegen(<tmp>/bibliothek)` + `clib.open_db` (leere Tabellen), Hinweis auf stderr und als `warning` im JSON.
    Eine ausdrücklich genannte `--library` bleibt Pflicht (Tippfehler sollen auffallen).
  - *Vorlagen:* `cli.STILE` (englischer Name → id in `VA_STILE`), `vorlage_finden(api, name)` (englischer Name, id,
    Name in de/en/es, ★ des Assistenten aus `videovorlagen_eigen`, alte ★ aus `videostil_vorlagen`), auch vom MCP-Server
    benutzt; `templates` liefert je Vorlage `name`, `kind`, `id`, `names`/`format`/`legacy`. `--template-file x.rzstyle`
    → `crzstyle.als_eigene_vorlage` in der App-Sprache, nur für diesen Aufruf. Der Schnell-Video-Dialog (Weg der
    Kommandozeile, ohne `assistent`) nimmt `opts.videovorlage` (Schlüssel in `VA_STILE`, eigene als `eigen:<id>`) und
    `opts.videovorlageEigen` (Eintrag wie in `videovorlagen_eigen`) → `vaStilWerte`; `vorlagePatch` in `los` setzt
    Linie, Verläufe, Bergnamen und Laufpunkt der Vorlage (Teilmenge von `vaPatch`, ohne Kamera/Beschriftung/Gelände).
    Protokollzeile `[schnell] Projekt … · Videovorlage <id>`.
  - *Einrichten-Status:* `status()` verglich die mit `\r\n` geschriebene `.cmd` mit `read_text` (macht `\n`) → unter
    Windows immer „zeigt auf eine andere Kopie“. Jetzt mit angeglichenen Zeilenenden. Test `test_cli` (E, G, F).
- **MCP-Server `gpsstudio mcp` (`core/mcp_server.py`, 13.10.2026, Stufe 1: lokal, nur lesen + Ausgabeordner):** stdio, eine JSON-RPC-Nachricht je
  Zeile, von Hand (keine Bibliothek): `initialize` (Protokolle 2025-06-18/2025-03-26/2024-11-05, `instructions` für die KI),
  `tools/list`, `tools/call` (je Aufruf eigener Faden, Schreiben unter Lock), `ping`, sonst -32601. Werkzeuge `search_tours`,
  `list_templates` (direkt über `cli._tours/_templates`, Archiv nur lesend), `render_video`/`render_map_image` (Aufträge →
  `job_id`), `job_status` (wartet ≤ 50 s; Kartenbild fertig → JPEG-Vorschau ≤ 1024 px als Bildinhalt), `cancel_job`.
  Aufträge (`Auftraege`) nacheinander in einem Faden, je einer als eigener `gpsstudio render|map-image … --out <Ordner>`-
  Prozess (`cli_aufruf()`: frozen → Programmdatei + `cli`, Windows-`gpsstudio.exe` ohne `cli`) in eigener Prozessgruppe;
  Fortschritt aus den stderr-Zeilen `NN %`, Ergebnis aus der JSON-Zeile. Abbrechen beendet die Gruppe (Browser mit;
  Windows `taskkill /T`); die CLI fängt SIGTERM wie Strg+C und räumt den Temp-Ordner. Die KI wählt keinen Pfad: Ausgabe
  = `APP_SUPPORT/_renders` oder `--out-dir`, Dateipfade als `tour` werden abgelehnt. Ende von stdin → laufende Aufträge
  abbrechen, Exit 0. Einstellungen: „Einstellung für KI-Programme kopieren“ (`#md-mcp-kopieren`, JSON mit `cli_status().pfad`).
  Test `test_mcp.py` (echter Prozess: Handschlag, Fehler, Kartenbild-Auftrag mit Vorschau, Abbruch ohne Browser-Waisen,
  Archiv unverändert, stdout nur Protokoll).
- **Geländehöhen der ruhigen Kamera bei langsamem Netz (13.10.2026):** `demsample.hoehen` holt alle gebrauchten
  Kacheln (samt Randnachbarn) zuerst parallel (8 Fäden), dann wird abgetastet (20 Kacheln à 0,3 s: 6,4 s → < 2 s,
  `test_demsample.test_kacheln_kommen_parallel`). `_faithBuild` wartet in der Vorschau höchstens `DEM_WARTE_MS` (6 s) auf
  `dem_hoehen` (Promise.race), sonst Kartenhöhen; im Render (`__rzStepMode`) unverändert ohne Grenze. Gefunden mit einem
  drosselnden CONNECT-Proxy (Kacheln 20 s, sonst 3 s; App mit HTTPS_PROXY, leerer Kachel-Cache): vorher > 4 min Sanduhr
  bei Schottland (39 Tage), danach Start nach 6 s.
- **Laufpunkt „Eigenes Bild“ (12.10.2026):** Form `bild` in `#anim-dot-style` (nicht als Etappen-Verkehrsart, nicht für
  Begleit-Touren). Projekt: `marker_dot_bild` (Pfad), `marker_dot_bild_form` (`plakette`|`frei`), `marker_dot_bild_drehen`.
  Bild über die nur lesende Brücke `laufpunkt_bild(path)` (Pillow, 256 px, PNG-data:-URL mit Alpha, Cache je Pfad+mtime) —
  läuft so auch im Video-Render (`core/szene._SCHREIBEND` sperrt nur pick_/open_ …). `_lpBild` zählt in `_fzLaedt` mit,
  der Render wartet also über `fzBilder`. Zeichnung `_laufpunktBildKarte` (Canvas 46×46 pt wie `_fahrzeugBild`). Fehlt
  das Bild → Kugel-Zweig. Im `.rzproj`-Paket über `projektpaket.EINZELBILDER` als PNG (`marker_dot_bild_vorschau`), beim
  Einspielen `einzelbilder_umbiegen` (drei Import-Wege in app.py). Tests: `test_laufpunkt_bild.py`, `test_laufpunkt_bild_paket.py`.
- **Tour aus Fotos (`core/fotospur.py`, 12.10.2026):** `spur_aus_fotos(fotos, profil, route_fn)` — Ausreißer (`ausreisser`:
  Umweg > 1 km und > 2× direkt, Tempo > VMAX je Profil; Ränder: Sprung > 2 km), Gruppierung nach `tag_lokal` → je Tag ein
  `seg` (GPX `<trkseg>` via `trackio.to_gpx_string(..., segmente=True)`, App liest Etappen), Orte ≤ 25 m zusammengefasst,
  Wegeführung in Stücken ≤ `MAX_WP`=20 mit Überlappung (`_stellen`: Foto-Index vorwärts, Suchgrenze 3× Luftlinie + 2 km),
  Zeit je Abschnitt: Fahrt mit `TYPISCH_KMH` (gerade: Median der Abschnitte), Rest = Stand beim früheren Foto. Bridge
  `tour_aus_fotos(pfade, profil, name, vorschau)`: `vorschau=True` liefert Linien/Fotos/Ausreißer für die Dialogkarte und
  merkt das Ergebnis (`_taf_merk`), das Anlegen nimmt es und füllt Höhen über `_etappe_hoehen`. Tests: `test_fotospur.py`
  (Attrappe Wegedienst), `test_tour_aus_fotos.py`.
- Stempel aus dem Nachtlauf: Die Suite auf der Kopie schreibt `.rz_suite_gruen.json` in die Kopie. Nach einem grünen Lauf
  übernimmt `nachtlauf.stempel_uebernehmen` ihn in den Arbeitsordner (nur einen aus genau diesem Lauf), damit
  `deploy_release.sh` die Suite nicht wiederholt. Gültig wie immer nur, wenn der Arbeitsstand beim Spiegeln sauber war
  und bis zum Tag nur Doku dazukam. Test: `tests/test_nachtlauf_stempel.py`.
  Rote Tests prüft der Nachtlauf danach einzeln nach (höchstens 15, je 30 min); sind alle einzeln grün, ist der Lauf
  grün mit Vermerk „Nur parallel rot, einzeln grün: …“ in LETZTER-LAUF.txt, und `_stempel_nach_einzelpruefung` schreibt
  den Stempel (nur bei sauberer Kopie). `run_tests.ALLEIN_NAMEN` für einzelne Dateien ohne Muster (test_logbuch).
- **Brücke in Oberflächentests in Threads (13.10.2026):** Die meisten Playwright-Tests rufen `api.<name>` direkt in
  `expose_function` auf — synchron in der asyncio-Schleife. Ein langsamer Netzaufruf (Ortsnamen/POIs) hielt so den GANZEN
  Test an (Profil: Browser 98 % untätig, ein Klick „dauerte“ 70–115 s). In der App ruft pywebview jede Brücke in einem
  eigenen Thread. Umgestellt (`async def bridge` → `run_in_executor`): test_logbuch 441–492 s → ~190 s,
  test_codexlauf_2509_ui 728 s → 150 s, test_tourseite_logbuch 390 → 111 s, test_schilder_viele 278 → 103 s,
  test_farbe_je_tag 251 → 155 s, test_videoassistent_vorlagen 114 → 89, _medien 75 → 32, test_schnellvideo_fotostopps
  91 → 39, test_ton_und_clips 79 → 55, test_gebaeude_3d 83 → 55, test_linien_look 68 → 52, test_archiv_menue_markiert
  66 → 54, test_flug_in_der_luft 65 → 49, test_schnellvideo_mehr 64 → 24 (test_codexlauf3_ordner_zeit_punkte unverändert 146 s).
  Dritte Runde: test_schnellvideo_abbruch 60 → 33, _uebernehmen 54 → 29, test_schnellvideo 57 → 41, test_klickrunde_0510
  59 → 47, test_etappe_animator 55 → 43, test_fotostopp 54 → 40, test_kacheln_vorwaermen 49 → 36. Zurück auf synchron
  (kein Gewinn): test_codexlauf3_hoehe_route_punkte, test_ladeflagge. Stand 13.10.: 22 Tests mit Thread-Brücke. Werkzeug zum Umstellen mit
  Messung: ein Test je Lauf, rot → zurück. **Nicht** umgestellt: test_videoassistent_halte (prüft dann zu früh) und
  test_videoassistent_geschichte — mit Thread-Brücke stürzte die WebKit-Seite ab („Page crashed“), synchron grün; offen, ob
  die App bei vielen gleichzeitigen Brückenaufrufen (Fotos der Mehrtagesreise) ähnlich an ihre Grenze kommt. Die übrigen
  ~105 Tests folgen schrittweise, jeder einzeln gemessen. Danach warten Tests auf Netz-Ergebnisse ausdrücklich
  (test_logbuch: POIs bis 40 s, sonst „Netzausfall“ statt rot).
- `tests/szene_umgebung._ordner_klonen`: der Kachel-Cache der Testumgebung (2,3 GB) als Vorlage je 12 h neben den Test-Temps,
  je Test ein APFS-Klon (`cp -c`): 2,4 s statt ~14 s Aufbau (54 Oberflächentests).
- `core/exif.reap_orphan_daemons`: räumt nur Daemons ab, deren Elternprozess weg ist (`ps -o ppid=` == 1). Vorher nur am
  Programmpfad erkannt → eine zweite Instanz (zweite App, parallele Suite) schoss die Daemons der anderen ab (gefunden mit
  `--parallel=3`: test_exiftool_daemon rot). Test: `tests/test_exif_verwaiste.py` (Zombie-Zustand „Z“ zählt als getötet).

## ffmpeg nur, wenn es startet (13.10.2026)
- `animator.find_ffmpeg()` prüft jeden Kandidaten (PATH, /opt/homebrew, /usr/local, /usr/bin, Windows-Pfade,
  gebündeltes imageio-ffmpeg) mit `ffmpeg_startet()` (`ffmpeg -version`, 10 s, OSError/Exit≠0 → False). Nicht
  startbare werden mit Warnung übersprungen; das Ergebnis liegt in `_FFMPEG_CACHE`. Anlass: altes Intel-ffmpeg in
  /usr/local/bin auf Apple Silicon ohne Rosetta → `Errno 86 Bad CPU type` beim Export.
- `exif` (Video-Vorschau-Fallback) nutzt `find_ffmpeg` statt einer eigenen Pfadliste. `find_ffmpeg_mit` baut darauf auf.
  exiftool: gebündelt zuerst (Perl-Skript bzw. Windows-exe, architekturunabhängig) — keine Änderung nötig.
- Test: `tests/test_ffmpeg_startet.py` (Mach-O-Attrappe im PATH).

## Bibliothekssperre und Netz, Ladeflagge (13.10.2026)
- `fotostopp_info` steht nicht mehr in der `_db_gesperrt`-Liste: es sperrt selbst nur `cfotos.zeile`; Datei-Lesen und
  `_ort_am_punkt` (Photon übers Netz) laufen ohne `clib._DB_LOCK`. Grundsatz: **nie Netz oder Laufwerk unter der
  Bibliothekssperre**. Wächter: `tests/test_sperre_ohne_netz.py` (prüft aus einem zweiten Faden, ob die Sperre frei ist).
- Hänger-Melder `_stapel`: zeigt die eigenen Rahmen (app.py, core/) plus die letzten 6 — vorher nur 12 aus urllib/ssl.
- `_ladeflagge_haengt(info)`: „lädt“ zählt nur, wenn der ladende Prozess tot ist oder wir selbst. `run_tests` kennzeichnet
  vor jedem Test eine verwaiste Marke (`_ladeflagge_aufraeumen`). Test: `tests/test_ladeflagge_fremd.py`.
- Testhinweis: Playwrights WebKit (Build 2311) bricht mit der variablen IBM Plex Sans ab (`FontCascade::drawGlyphBuffer`,
  SIGTRAP) — `test_videoassistent_geschichte` nutzt deshalb die Systemschrift; die echte App ist nicht betroffen (Klicktest).

## Linux (13.10.2026)
- `_linux_menue_reparieren()` (app.py, vor `webview.start`, nur Linux): ersetzt `webview.platforms.gtk.create_menu` durch
  eine Fassung mit gültigen Aktionsnamen (`rz1`, `rz2` …). pywebview bildet sie aus den Titeln und ersetzt nur Leerzeichen;
  „(.rzproj)…“/Umlaute → `GLib-GIO-ERROR … has invalid format` → SIGTRAP beim Start. Bei pywebview-Updates prüfen, ob
  `create_menu` noch über den Modulnamen aufgerufen wird (`_state['menu']` in `gtk.py`).
- Durchgespielt in OrbStack (`orb create --arch amd64 ubuntu:noble`): README-Schritte, Start mit Xvfb, Bibliothek anlegen,
  `python app.py cli render … --template social --length 15` → MP4 1080×1920 (13 min unter Rosetta-Emulation).
  Chromium braucht `python -m playwright install --with-deps chromium-headless-shell` (System-Bibliotheken, sudo).
  ffmpeg kommt über `imageio-ffmpeg` (pip), System-ffmpeg ist optional.

## Netz-Konserve für Tests (13.10.2026)
- `core/netzkonserve.py`: ist `RZ_NETZ_KONSERVE` gesetzt, biegt der Import von `core` (`core/__init__.py`)
  `urllib.request.urlopen` um — nur für `photon.komoot.io`, `nominatim.openstreetmap.org`, `overpass-api.de`,
  `overpass.kumi.systems`. Vorhandene Aufnahme → sofort; fehlt → einmal echt fragen, Erfolg (2xx) ablegen
  (`<ordner>/<host>/<sha256(url+body)>.json`). Alle anderen Adressen gehen durch. In der App nie aktiv.
- `scripts/run_tests.py` setzt den Ordner: `/Volumes/MacMini 2TB Acasis/GPS-Studio-Testdaten/netz-konserve` (gemeinsam
  für Arbeitsordner und Nacht-Kopie), sonst `tests/netz_konserve`. `--live-netz` = ohne Konserve (echte Dienste prüfen).
  Einzeln gestartete Tests nutzen sie nur mit gesetzter Variable.
- Test: `tests/test_netzkonserve.py`. Messung: fünf netzlastige Tests 441 s (Aufnahme) → 328 s (Abspielen).

## Schnell-Video: letztes Foto am Ziel (13.10.2026, wie die Web-Fassung)
- `schnellvideo_fotos`: Kandidaten `0.03 < bei <= 1.0` (vorher `< 0.97`).
- `schnellvideo.js letztesFotoLaenger(schilder, animS)` in `schilderJetzt`: letztes Sofortbild mit `__bei >= 0.85` →
  `before >= 2 - rest`, `after >= rest + HOLD_S`, `exit: fade 0.4` (rest = Sekunden bis zum Ziel). Prüfstand
  `window.__rzLetztesFotoLaenger`; Test `tests/test_letztes_foto.py`.
- Kommandozeile: wartet auf `window.__rzSchnellGeladen()` (Fotos/Clips gefunden) und setzt `#sv-fotos-an` ausdrücklich
  (sonst erbte sie „Fotos aus“ vom letzten Mal in der App).

## Schilder: nahe Highlights, Zeit = Pfeil, im Bild halten (13.10.2026, Web-Version)
- `_hlBerechnen`: die 6-%-Regel dünnt nur noch GPX-Wegpunkte aus; ausdrücklich gewählte Arten bleiben.
  `_hlZeitlichTrennen(neu)` (in `_hlSchilderAbgleichen`): überlappen zwei Auto-Schilder zeitlich, geht das frühere in der
  Mitte (`after`), das spätere kommt dann (`before`); Fingerabdruck danach neu. Anker über `window.__rzSignAnkerAusOrt`.
- `_animSignAnchorForLngLat` liefert `_ankerAusBahn(idx)` (Zeitpunkt, an dem der Pfeil den Punkt erreicht) statt
  `idx/(n-1)`; nach dem Laden der Tempo-Kurve `__rzAnimSigns.attach()` (Metas neu). Ohne Kurve identisch.
- `sign_draw.js rzSignRandVersatz(map, fc, vis, metas)` je Bild: Kasten aus `map.project` + Bildgröße/`pixelRatio` ×
  icon-size (zoomScale: 0,5·Basis^(z−8)), Überstand → `properties.rzOff` (Symbol-Pixel, nach außen auf 4er gerundet),
  Schild-Ebene `icon-offset: ["coalesce", ["get","rzOff"], [0,0]]`; setData nur bei Änderung. Minis (Aufnahmeort) nie.
  Geschoben wird nur ein Kasten, der schon (teilweise) im Bild steht — ganz draußen (Ort weit weg oder Projektion noch
  von der Kamera vor einem Sprung beim Scrubben) bleibt er, wo er ist (sonst landete ein Fotostopp-Schild nach dem Sprung
  mit −692 px Versatz außerhalb).
- Halt an der Stelle (Fotostopp in der Tempo-Kurve): `_animSignMitAnker` verlängert `after` um die Zeit, die der Pfeil
  dort steht (`_animSignHaltAnker`) — mit dem Zeit-Anker (F-19) lief das Fenster sonst mitten im Halt ab.
- Tests: `test_track_highlights.py` (F-21), `test_schild_zeit_pfeil.py`, `test_schild_bildrand.py`.

## Metadaten für Lightroom & Co., KML-Linien, geduldiges Ersetzen (14.10.2026, v0.9.792)

- `core/exif._TAG_ZIELE` / `_LISTEN_ZIELE` / `_tag_zuweisungen`: ein Feld der Oberfläche (ohne Gruppe) → alle Orte
  (Beschreibung = EXIF:ImageDescription + IPTC:Caption-Abstract + XMP-dc:Description; Titel, Stichwörter (Liste), Urheber,
  Copyright, Überschrift, Credit, Quelle, Anweisung). IPTC mit `-charset iptc=UTF8` + CodedCharacterSet. Gilt für
  `write_exif_tags` (Stapel) und `write_exif_tag` (einzeln).
- `raw_sidecar_nachziehen(path)`: nach jedem Schreiben in eine RAW-Datei (GPS, Felder, Ort) → `NAME.xmp` (Adobe-Schema)
  per `-tagsFromFile RAW -xmp:all -xmp-exif:all<gps:all`; vorhandene Begleitdatei über Kopie + `_ds.ersetzen` (sichert).
  Fehler nur im Log. Wache: `tests/test_metadaten_lightroom.py`.
- Geotagger-Dateimaske: eine Liste `RAW` = alle `core/exif.RAW_EXTS` (+ TIFF/HEIF).
- `core/imports._parse_kml_string`: gibt es `LineString`, zählen nur deren Koordinaten; Punkte/Flächen nur ohne Linie
  (Google-Maps-Export: Route + Ortsmarken A/B).
- `dateischutz.ersetzen` → `_replace_geduldig` (bis 12 Versuche, ~15 s, nur bei PermissionError — Windows-Sync/Virenscanner);
  `tonspur.anlegen`: bleibt das Ziel gesperrt, liegt die Fassung mit Ton als „NAME (mit Ton).mp4“ daneben.
- **RAW+JPEG-Paare (Geotagger):** `_gtPaare()` (UI, gecacht je `photos`-Array) — gleicher Ordner + Name, eine RAW-
  (`_PAAR_RAW_RX`) und eine Bilddatei (JPG/HEIC/TIFF). `_gtIstPaarRaw` blendet die RAW-Hälfte in Raster und Karte aus;
  `_gtPaareSchreiben(liste, edits)` vor `geotagger_start_write`: eigene Einträge der RAW-Hälften raus, je Bild die RAW-
  Hälfte mit denselben Werten (Ort/Zeit) dazu, Felder (`exifEdits`) gespiegelt. Schalter `#gt-paare` →
  `settings.geotagger.raw_jpg_paare`. Prüfstand `window.__rzGtPaare`. Test `tests/test_geotagger_paare.py`.

## Kleine Korrekturen (16.10.2026, kommt mit 0.9.796)

- **Track-Check veraltet** (`core/trackcheck.py`): `REGELN_STAND` (Datum der letzten Regeländerung) + `veraltet(check_ts)`.
  **Bei jeder Änderung an Erkennung oder Schwellen `REGELN_STAND` auf den Folgetag setzen.** `core/library._check_dict`
  liefert `veraltet`, `_check_kandidaten` nimmt veraltete mit („Alle Touren prüfen“). `Api.gpxinspect_track_check` prüft
  eine Archiv-Tour mit veraltetem Ergebnis neu, schreibt die Archivzeile und liefert `archiv_neu` (vorher/nachher);
  `trackcheck_datei` frischt vor der Verwendung auf. Inspektor (`analyseTrack`, `trackCheckStelle`): je Befund Fundstellen
  als Knöpfe (km, bis 12), Klick → Karte/Profil + Logbuch-Infokasten mit „Reparieren“ (`trackCheckReparieren`). Archiv
  (`bindCheckBox`): Auswahl einer veralteten Tour prüft sie einmal je Sitzung still neu. Bekannte Lücke: eine Reparatur,
  die nur Zeiten ändert (gleicher Geometrie-Hash), landet nur im Versionsspeicher — die Archivzeile zeigt weiter auf die
  unveränderte Datei. Tests `test_trackcheck_veraltet`, `test_inspektor_fundstellen`.
- **Logbuch: Art ändern** (`ui/js/logbuch_ansicht.js`): Menü „Art ändern“ mit `rzLogbuchAnsicht.handArten` (= `core/logbuch.
  HAND_ARTEN`), speichert über `einteilung_aktion(eid, "aendern", {bids, art})` als Handeintrag (übersteht Neuberechnung,
  Rückgängig wie Name/Notiz); `onGeaendert` → `tourseite.js` lädt die Kurzfassung neu. Test `test_logbuch_art_aendern`.
- **Fahrzeug der Etappe** (`modules/animator/ui/module.js`): `etappe.fz_zeigen` (nur gespeichert, wenn `false`);
  `_dotStilAktuell` beachtet es in allen drei Etappen-Zweigen (Vorschau, Szene/Video, Flug-in-der-Luft-Punkt über
  denselben Stil). Schalter + Hinweis + Knopf „Laufpunkt einstellen …“ in `_etEdZeichnen`, sofort wirksam über
  `_etFzZeigenAnwenden(E)` (mit Rückgängig). Test `test_etappe_fahrzeug_zeigen`.
- **Ortssuche Stadt vor Dorf** (`core/route.py`): `geocode_photon` fragt parallel zusätzlich `osm_tag=place:city` /
  `place:town` (eigener Faden, Nachfrist `_STADT_NACHFRIST_S` = 2,5 s, Fehler still), nur namensgleiche Städte zählen;
  „Name (Zusatz)“ gilt als gleicher Name, bei Großstädten auch der Name als erstes Wort. Ohne Nachbar-Station:
  Stadt > Kleinstadt > Rest (Photon und Nominatim); mit Nachbar-Station gewinnt wie bisher der nächstgelegene Ort.
  Test `test_ortssuche_stadt_vor_dorf` (ohne Netz, aufgezeichnete Antworten).

## Tester-Korrekturen (17.10.2026, kommt mit 0.9.797)

- **Projekt gelöscht, während offen:** `ui/js/util.js rzProjekteGeloescht()` schließt das offene Projekt (verwirft offene Änderungen), `gpx-bar.js rzProjektSchliessen()` = ✕ ohne Frage; Archiv-Löschen (einzeln/mehrere) ruft es. Speichern prüft die Antwort: neu angelegte Projekt-ID wird übernommen, `grund: "projekt_weg"` (app.py) → einmalige Warnung `projekt.weg_nicht_gespeichert`. Animator: ohne Projekt keine Touren mehr aus/in die globalen Einstellungen (Ausnahme Mock-Aufbau ohne Projekt); „＋ Tour“ ohne Projekt öffnet die Tour als Haupttour, im leeren Projekt wird die erste Tour Haupttour. Overlay-Migration und Tempo-Rate bleiben bei ungespeichertem Projekt im Speicher — Öffnen einer Tour legt kein Projekt mehr an. Test `test_projekt_geloescht_offen`.
- **Einblendungs-Editor:** Zeilen zuerst, Name als „Name in der Liste“; Doppelklick auf Text in der Vorschau → Editor mit Cursor in der Zeile; Liste zeigt den Text.
- **Fotostopp-Pin** (`module.js _fsPinEnde(s, h)`): folgt `after`/`exit` des Schilds (`after` 0 oder `exit: "mini"` = bleibt); genutzt in `_fotostoppZeigen`, `_fsSpurFenster`, `_sgSpurJetzt`; rechte Balkenkante in `timeline.js` ziehbar (`_sgWerteAusBalken` setzt `after`, „mini“ → „fade“). Schnell-Video-Fotostopps (after 1,5, pop) poppen damit 1,5 s nach dem Abflug weg. Test `test_fotostopp_pin_verhalten`.
- **Fotostopp verschoben:** `_sgWerteAusBalken` verschiebt lat/lon entlang der Strecke um denselben Weg (Abstand zur Spur bleibt); Kamera, Pin, Render lesen den Ort. „↔ Verschieben“ gibt „Foto groß“ einen ziehbaren Marker. Bildunterschrift: liegt das Schild mehr als `FOTOSTOPP_VERSCHOBEN_M` (200 m) vom Foto-GPS entfernt, nimmt `fotostopp_info` Gemeinde (`_gemeinde_am_punkt`, Reverse-Geocode zoom 14) und markanten Ort von der Stelle des Schilds (`verschoben: true`), Uhrzeit bleibt; Vorschau-Speicher `_fsBilder` je Bild + Stelle. Tests `test_fotostopp_verschoben`, `test_fotostopp_ort_verschoben`.
- **Pausen-Schild:** `schnellvideo_logbuch` liefert `m` (Streckenmeter), `logbuchAnwenden` speichert `strecke_m`; `_animSignsNearestIdx(lng, lat, m, fensterM)` sucht nur ±1 % (≥150 m) um diese Stelle; Ziehen über `_animSignsStelleNachZiehen`. `SCHILD_SYMBOLE` mit coffee/moon/notebook-pen, unbekanntes Symbol bleibt als Option. Test `test_pause_schild`.
- **Zeitleiste gezoomt** (`timeline.js _ausserSicht`): Keyframe-Knöpfe/Übergangssymbole außerhalb des sichtbaren Ausschnitts weder gezeigt noch greifbar; Prozentmarken zeigen den sichtbaren Bereich. Test `test_zeitleiste_zoom_keyframes`.
- **Keyframe-Undo:** `_syncMapStateToUi` legt den Undo-Schritt VOR jeder Änderung an (Neigungsregler-Wert war sonst schon gespeichert); einzelner Mausrad-Schritt wird im Keyframe-Modus (nicht beim Abspielen) als Nutzeraktion erkannt; leise Zeile `animator.ansicht.kf_uebernimmt` (4 s, keine Knöpfe). Test `test_keyframe_karte_undo`.
- **Schild-Editor = Video (18.10.2026, Marc: „WYSIWYG überall“):** mit offenem Editor ist nur noch das bearbeitete Schild HTML (`ui/js/sign_dom.js`, Bildmodus: Bitmap aus `rzDrawSign` = dieselben Pixel wie das Video, darüber unsichtbarer tippbarer Text an der Textstelle, die `rzDrawSign` zurückgibt); alle anderen zeichnet die Video-Ebene. Randregel nur einmal: `rzSignRandSymbol` (sign_draw.js), genutzt von `rzSignRandVersatz` (Ebene) und `rzSignRandPx` (Editor, Bildschirm-Pixel, gleiche Rundung; kein Schub bei `randFest` und > 200 Einträgen). Größe über `rzSignZoomGroesse`/`rzSignGroesse` (Kurve der Ebene). `_animSignDomRand` setzt Schub + Größe je Kamerabewegung, beim Ziehen eingefroren. Bewusst anders als im Video: das bearbeitete Schild ist unabhängig von der Zeit voll sichtbar, gestrichelter Rahmen. Test `test_schild_editor_wysiwyg`.
- **Fotostopp-Look wechseln (18.10.2026):** `window.__rzFotostoppGeaendert` zeichnet Pin, großes Foto und Halt-Überblendung beim Speichern sofort neu; `_animSignsUpdateInPlace` wiederholt sich erst nach geladenem Bild (Hänger ohne Vorschaubild); sign_draw.js ordnet Kartenobjekte per id statt Listenplatz zu und schiebt auch die Halt-Fassung („eigen“) vom Rand ein. Test `test_fotostopp_look_wechsel`.
- **Höhe/Zeit-Stände = eigene Version (18.10.2026):** gleiche Koordinaten, andere Höhen/Zeiten → eigene Version. Kennung `Api._stand_kennung(geo, pts)` = sha1 über `stand:<koordinaten-hash>` + je Punkt Höhe (2 Stellen) und Zeit, 16 Hex wie ein geo_hash. Register: `fassung.grund` (`hoehe`/`zeit`), `stand_von` = Koordinaten-Hash, `gpx_paths` = nur die Speicherdatei. **Speicherdatei (`touren/ab/<id>.gpx.gz`) und Cache-Kopie (`GPX_CACHE_DIR/<id>.gpx`) tragen ihre Kennung im Namen:** `Api._versions_kennung`, genutzt von `_track_geo_hash`/`_merke_geo_hash`; `clib.version_aufnehmen` setzt `geo_hash` aus dem Namen — neue Wege, die eine Speicherdatei auspacken und hashen, nehmen die Kennung aus dem Quellpfad. `library_track_ersetzen` vergleicht mit der Datei hinter `orig_path` (Toleranz 0,05 m / 0,5 s), ohne Änderung `unveraendert`; `clib.meta_uebernehmen` trägt Stichwörter/Favorit mit. `find_kontext_by_ui_hash`: bei mehreren Treffern die zuletzt geöffnete. Test `test_version_hoehe_zeit`. Schließt die Lücke aus der Notiz vom 16.10.
- **Punktdichte-Regler (18.10.2026):** `animator_load_gpx` liefert alle Punkte bis `ANIM_PUNKTE_MAX` (50.000; darüber `downsample_ecken_idx`). Tempo, Steigung und Etappen-Reihen werden auf der vollen Spur gerechnet und an den geladenen Indizes abgegriffen; Tempo mit mindestens ±10 s Fenster (`SPEED_HALB_S`). Der Lade-Cache ist auch nach Bytes gedeckelt (256 MB), der Schlüssel enthält den Deckel. In der UI zählt `#anim-pointcount` in geladenen Punkten; Standard `_punkteAusAbstand` (Strecke / 10 m, mindestens 800). Gespeichert wird `punkte_abstand_m` (null = Standard, 0 = alle, sonst Meter); `point_count` wird nicht mehr gelesen. `_punkteReduziert` behält die Punktzahl, alle Reihen bleiben indexgleich. Zusatz-Touren tragen `dist`/`speed`/`grade`/`eleV`; `_fwVoll`, `_reiseSerieBauen`, `_cumDistFuer` und die Flughöhe rechnen damit statt mit der Linie. Reise-Bahn: jede Etappe mindestens ihre eigene Punktzahl, höchstens `PUNKTE_BAHN_MAX` (60.000). `rzSpurGlaetten`/`kursReihe` dünnen Fenster über 400 Punkte aus (sonst wuchs die Glättung überlinear: 3,2 s bei 127.000 Punkten). Messungen (Chromium, normal und 4× gedrosselt): bis 50.000 geladene Punkte ≥ 36 fps gedrosselt, Render 70 → 96 ms/Bild. Prüfstände `__rzPunkteStand`, `__rzSpurKoords`, `__rzAbgeleitet`. Wächter `test_punktdichte`, `test_punktdichte_laden`.
- **Dashcam-GPS `.dat` (18.10.2026):** `core/imports.py` `_DISPATCH[".dat"] = "sniff_dat"` → `_looks_like_dashcam_dat` (Zeile `^\d{14},lat,[NS],lon,[EW]`) → `_parse_dashcam_dat` (Zeit UTC, 0/0 übersprungen, „#“-Trenner = neue Fahrt, Lücke bleibt Pause). Tempo (Knoten) und Richtung werden nicht übernommen (Tempo rechnet die App aus den Punkten). `.dat` ist in `clib.MEHRDEUTIGE_EXTS` (Archiv-Scan schaut in den Inhalt), `import.err_kein_dashcam` in `_GRUND_KEIN_TRACK`, Import-Assistent `eingang.art_von` prüft den Inhalt. Test `test_dashcam_dat`.


## Laufpunkt nach Logbuch, Track-Farben nach Tempo (19.10.2026)

- **Laufpunkt „Symbol nach Aktivität (aus dem Logbuch)“** (`modules/animator/ui/module.js`, Block hinter `_lbTempo`):
  Schalter = verstecktes `#anim-dot-lb` (gespeichert als `marker_dot_nach_logbuch` in `dotGeaendert`, gelesen in
  `paceAusProjekt`), bedient von der Zeile `[data-lb-sym-zeile]` im Track-Editor von Track 1 (`_stilPanelBauen`,
  `data-nur-dot`; `_lbSymZeileFuellen` = Sperre + Hinweis mit Grund aus `_lbGrund`). Abbildung `_LB_FZ`/`_lbFzVon`:
  fahrt → auto (motorrad, wenn `animator_logbuch_bereiche` `aktivitaet == "motorrad"` liefert = `activity_user` oder
  `activity` der Archivzeile), uebersetzen → faehre, wanderung/spaziergang/gehen → wanderer, rad → rad (mountainbike bei
  `mtb`), laufen → laeufer, wassersport → kajak; Arten aus `FZ_NUR_SYMBOL` nur beim Fahrzeug-Aussehen „symbol“ (sonst
  boot/rad). Pause, Übernachtung, unsicher → Symbol davor, vor dem ersten bekannten dessen Symbol.
  **Plan** `_lbSymPlan()`: Stufen `{ab (Bruchteil-Index in currentCoords = von·(n−1), wie die Linien-Masken), fz}`;
  Stufen, die im Video kürzer als `LB_MIN_S` (1 s) stehen, fallen weg (Videosekunden über `_ankerAusBahn` + Trim +
  `anim-dur`, also über die Tempo-Kurve inkl. Logbuch-Raffen), dazu je Grenze das Fenster `{g, lo, hi}` = ±`LB_WECHSEL_S`
  (0,25 s) über `fracAusFortschritt`. Gemerkt je Spur, Logbuch, Aktivität, Fahrzeug-Aussehen, `_paceMap`, Dauer, Trim.
  **Vorrang** in `_dotStilAktuell`: Reise-/Etappen-Fahrzeug und Reiseroute zuerst, dann `_lbSymArtAn` (Schlüssel
  `lb-<fz>`, der Wechsel baut die Ebenen über `dotSetzen` neu); `_lbSymWirkt()` ist falsch bei eigenem Bild (`bild`),
  „Laufpunkt zeigen“ aus wirkt wie bisher. **Übergang:** `dotSetzen` legt `sk = _lbSymSkala(f)` (0,15 … 1, Smoothstep)
  in die Feature-Eigenschaften; die Ebenen lesen ihn nur bei wirksamem Schalter über `_dotSk(v)` =
  `["*", v, ["coalesce", ["get","sk"], 1]]` (icon-size bzw. circle-radius). Punkt in der Luft: der `setData`-Haken reicht
  `sk` an `_flugPunkt(pos, brg, sk)` (`_flug.letztSk`, `cssPx × sk`). **Render:** `__rzAnimBereit().lb` ist falsch,
  solange das Logbuch der geladenen Tour liest (fehlt der Stand, stößt es `_lbLaden` an); `core/szene.py` wartet darauf
  (`szene.g_logbuch`). Nach dem Laden `_lbSymNachLaden` (Plan verwerfen, Ebenen neu, Zeile füllen).
  Prüfstand `window.__rzLbSymbol` (plan, art, skala, stil, zeit, bereit, aktivitaet). Tests `test_laufpunkt_logbuch`
  (WebKit, echte Brücke), `test_laufpunkt_logbuch_video` (Flug in der Luft + Szenen-Video gegen feste Formen, Netz).
- **Track-Farben nach Tempo** (Ideen eines externen Vorschlags, ins bestehende System übernommen statt eines zweiten):
  `_spanneRobust(arr)` = [P2, P98] (bei P2 = P98 Min → Max, sonst null) für „Auto“ (`autoSeedMetric`, Track 1) und
  `spanne()` in `_tredFwZeichnen` (weitere Touren, nicht bei Distanz); Reihen wie bisher aus der vollen Spur
  (`_ovSeries`/`metricArrFor` bzw. `_fwVoll`), die gespeicherten Stufen sind Zahlen — Vorschau und Video lesen dieselben.
  Vorlage „Ampel“ (`_ampelStufen`: rot ab P2, gelb ab ⅓, grün ab ⅔ der Spanne, Modus hart): `#anim-color-ampel`
  (`ampelSeed`, nur bei Quelle `speed`, `syncColorsUi`; ⚠️ Stufen VOR dem Moduswechsel speichern — dessen Neuzeichnen ruft
  `loadColorStops`) und `.tred-fw-ampel`. Einstieg `[data-fw-einstieg]` im Aussehen-Panel jeder Tour → `_fwEinstieg(ziel)`:
  Track-Editor öffnen, falls aus einschalten (Tempo, sonst Höhe, sonst Strecke), Block `.tred-mehrfarbig` kurz
  `.ist-hervor`. Hinweis `.anim-colors-blass` statt eines eigenen „Rest blass“-Schalters — das macht „Ganze Strecke blass
  zeigen“ (Geist) schon. Prüfstände `__rzSpanneRobust`, `__rzColorMetric`. Test `test_farben_tempo`.

## Durchklick-Prüfung „neu bei GPS Studio“ (19.10.2026)

Gefunden beim Durchspielen typischer Erstnutzer-Wege; je Punkt ein Test unter `tests/`.

- **Archiv-Filter je Bibliothek:** Die `localStorage`-Schlüssel `rz.library.*` gelten je Rechner, nicht je Bibliothek.
  `rz.library.filter_bib` hält den Ort der Bibliothek (`bibliothek_status().ort`), zu der die Filter gehören; weicht er
  ab, setzt `modules/library/ui/module.js` Zeitraum, Jahr, Suche, Tags, Länge, Ordner und Sammlung zurück und öffnet
  den Reiter „Touren“. Leerstand „keine Tour passt“ mit `#lib-empty-reset`. Test `test_archiv_filter_bibliothek`.
- **Komoot-Statusanhang:** `core/library.name_ohne_status(name)` entfernt „(Completed)/(Planned)“ (und de/es) nach
  `_recorded_guess` — der Anhang zählt weiter als Hinweis gemacht/geplant. `_migrate_status_anhang(conn)` räumt
  Bestand beim Start; `animator_load_gpx` und `schnellvideo_vorschlag` nutzen dieselbe Funktion. Test `test_status_anhang_name`.
- **Ort setzen in der Gegend der Fotos:** `Api.fotos_ort_naehe(pfade)` → Median der Koordinaten gleichtägiger Fotos mit
  GPS, sonst Mitte der Touren dieses Tages; `exportarchiv.js` zentriert die Karte (Zoom 9) und gibt den Punkt als
  `bias` an `route_geocode(text, 6, naehe)`. `route_geocode` gibt je Name (klein geschrieben) nur einen Treffer zurück.
  Seit 20.10.2026 liefert `fotos_ort_naehe` zusätzlich `namen` (je Kombination `ort`/`region`/`land` der markierten
  Dateien mit Anzahl, häufigste zuerst, max. 4) und `n_dateien`; `ok` ist wahr, wenn Gegend ODER Namen da sind (`lat`
  fehlt dann evtl.). Der Dialog zeigt sie in `#os-namen` (`.os-name`); die häufigste (≥ Hälfte) füllt das Suchfeld.
  Test `test_ort_setzen_naehe`.
- **Tempo-Spitzen im Daten-Animator:** `core/heightanim._series_speed` kappt ab 20 Punkten Werte über 1,3 × P99,5 —
  ein GPS-Sprung setzt nicht mehr Achse und Höchstwert; lange echte Flug-/Zugetappen bleiben. Die Y-Achse beschriftet
  bei Reihen ohne negative Werte ab 0 an ihrer echten Höhe (`yTickLo`/`bTickLo`), der Plotboden selbst bleibt gepolstert.
  Test `test_daten_tempo_spitze`.
- **Lesefehler verständlich:** `window.rzLesefehler(err, path)` (`ui/js/gpx-bar.js`) macht aus Parser-Rohtext
  (Codec, XML, „not a FIT file“, Zeile/Spalte …) einen Satz mit Dateinamen (`error.datei_unlesbar`) und schreibt den
  Rohtext ins Log; verständliche Meldungen gehen unverändert durch. Genutzt in `loadGlobalGpx`, im Animator
  (`loadGpxByPath`, Tour-Liste) und im Inspektor. Test `test_kaputte_dateien_meldung`.
- **Schwebende Auswahlleiste (Medien):** `.foto-markleiste` liegt absolut über `.lib-fotowrap`; solange markiert ist,
  bekommt der Wrapper `.ist-markiert` (Polster unten), damit die letzte Reihe nicht verdeckt wird. Archiv-Zeilen:
  die Leiste steht immer (`#lz-leiste-leer` mit Hinweis), gleiche Höhe (56 px). Tests `test_aufnahmezeit_mehrere_ui`,
  `test_archiv_filter_bibliothek`.
- **Inspektor mit sehr langen Tracks:** `_punktFormAnwenden()` setzt ab `PFEIL_MAX` (20 000) Punkten Zoom-Bereiche —
  `gpxi-pts-lyr` (Kreise) bis `PFEIL_ZOOM` (14), `gpxi-pts-arrow` (Pfeil-Symbole) ab 14. Grund: MapLibres
  `CrossTileSymbolIndex.findMatches` wird bei vielen Symbolen in wenigen Kacheln quadratisch (200 000 Punkte:
  Chromium/WebView2 65 s Blockade). Läuft auch nach jedem Kartenstil-Wechsel (Ebenen neu). Prüfstand
  `window.__rzInspektorPunktForm()`. Rest: `gpxinspect_load` liefert ~100 Byte/Punkt (Objekte mit Feldnamen).
  Test `test_inspektor_pfeile_gross`.
- **Datumsgrenze (20.10.2026):** `core/route.bbox_anzeige(roh, lonlat)` — Ausschnitt aus fortlaufenden Längengraden,
  nur wenn das rohe bbox über 180° breit ist (sonst `roh` unverändert, auch für Weltreisen über 0°); `mitte_lon()` =
  Kreismittel nur in diesem Fall. Angewendet: Animator/Tour-Map (`bbox`), Schnell-Video (`linie`, `bbox`), Geotagger
  (`coords`, `bbox`), Web Karte (Vorschau + Export, `lon_fortlaufend`), Inspektor nur Ausschnitt (`load_points`
  → `bbox`, `fitTrack` nimmt ihn bei > 180° Spanne; Punkte bleiben roh, Speichern unverändert), Archiv `center_lon`.
  Archiv: `core/library.geom_anzeige(geom)` (nur bei Sprung > 180°) in `_to_dict(with_geom)`, `geoms()` (Kartenbilder)
  und `map_thumb_render_free`; Medien-Tour (`core/fotos`) ebenso. Gespeicherte Kartenbilder (`bilder/karten/<hash>_<stil>.jpg`)
  entstehen nicht automatisch neu.
  Datenbank-bbox (`min_lon`/`max_lon`) bleibt roh. Test `test_datumsgrenze`.
- **Karten in Dialogen (20.10.2026):** `createMap` hängt `_rzKarteMitwachsen(map)` an (`ui/js/util.js`): ein eigener
  `ResizeObserver` vergleicht `canvas.style.width/height` mit `container.clientWidth/Height` und ruft `map.resize()` nur
  bei Abweichung — MapLibre überhört die erste Meldung seines Beobachters; wächst der Dialog genau dann, blieb die
  Fläche zu klein. Aus bei `__rzStepMode`/`__rzRenderMode`. Prüfstand `map.__rzMitwachsen()`. Test E in `test_ort_setzen_naehe`.
- **Ruhende Vorschau im Animator (20.10.2026):** Am Ende eines Probelaufs `_ctZeitAmRegler()` statt „alle Boxen
  sichtbar“ (`_animOverlayTimingPreview(-1)` entfernt) — Einblendungen wie im Video an der Reglerstelle.
  Test `test_einblendungen_ruhe_wie_video`.
- **Einblendungs-Liste:** `.ct-bereich > .ct-liste` nimmt die Breite des Bereichs (`flex: 1 1 100%; min-width: 0`) —
  in der umbrechenden `.overlay-group` war sie sonst so breit wie ihr Inhalt. Test `test_einblendungen_breite`.
- Kleinere: Exportnamen `rzExportDialog.stammSauber()` (50 Zeichen an Wortgrenze), Vorlage „Schnell 720p“ mit
  Projekt-Seitenverhältnis (`formatVon(stand())`), Zusammenführen-Name `nameVorschlag()` („Tag 1–3“), Schnell-Video
  ersetzt Namen > 40 Zeichen durch den ersten Ortsvorschlag und entfernt Beinahe-Dubletten, Web Karte `#wk-hauptaktion`
  in der Kopfzeile, Archiv-Knopf `[data-assistent]` → `window.__rzVideoAssistent(true)`.


## Lupe: Zwischengröße, Vorladen, Zoom (21.10.2026)

- `Api.fotos_gross(path)`: Fotos kommen als **Zwischengröße 2048 px** (`_GROSS_ZW_PX`) aus dem Vorschau-Cache
  (`core/photos.vorschau_datei`) über eine **feste Medien-Adresse** `/media/f.<sha1>` (`_media_url_fest`, nie verdrängt,
  `Cache-Control: max-age=86400`); `original_url` (Medien-Server) nur für Browser-Formate, die Lupe tauscht beim Hineinzoomen.
  Bearbeitete Fotos: Render je Rezept als Cache-Datei `b<sha1>` (`cache_datei_schreiben`). Videos wie bisher.
- `Api.fotos_gross_vorbereiten(pfade)`: Hintergrund-Warteschlange (Neuestes zuerst, max. 400, 2 Fäden, `_VOR_FERTIG`).
  Aufrufer: Raster (`rasterVorbereiten` — sichtbare Kacheln + 2 Bildschirmseiten, beim Zeichnen und Scrollen),
  Lupe (`grossVorladen` — ±3 in den Browser, ±15 nur Cache), `foto_rezept_speichern` (bearbeitete Fassung neu).
- Frontend `ui/js/fotos.js`: `_grossMerk` (40) / `_bearbMerk` (8) mit dekodiertem `Image` (`__bild`, wird beim Zeigen
  wiederverwendet), `_grossLaeuft` (250 ms auf das große Bild warten, bevor das Vorschaubild kommt).
- Zoom: `grossZoomEinhaengen` (Klick = 100 %/ganz, Strg/⌘+Rad und WebKit-`gesture*` = Pinch, Ziehen = verschieben, Z),
  Transform auf `.foto-gross-bild` (Bild oder WebGL-Leinwand), nicht im Zuschneiden.
- Auto: `core/entwickeln.auto_werte` = Port von LightCraft `crates/pipeline/src/auto.rs` (auto_tone + auto_wb),
  Weiß/Schwarz in Kontrast/Lichter eingerechnet, ohne +3 Sättigung (SW-Voreinstellung). Lupe: `autoInRegler` setzt die
  Werte sichtbar in die Regler; alte Rezepte mit `auto: true` werden beim Öffnen umgerechnet.
- Tests: `test_lupe_schnell_auto` (A–E), `test_bearbeitet_ueberall`, `test_fotos_bearbeiten`.

## Ortsdaten-Kacheln statt Overpass — `core/ortsdaten.py`, `scripts/ortsdaten_bauen.py` (22.10.2026)

Overpass (freier Server von FOSSGIS) ist abends oft überlastet (502, Zeitüberschreitung) → Logbuch ohne
Sehenswürdigkeiten. Jetzt zuerst eigene Kacheln, Overpass nur, wo es keine gibt.

- **Bauen** (Entwicklerrechner, nicht in der App): `scripts/ortsdaten_bauen.py ZIEL auszug-latest.osm.pbf …` — braucht
  `osmium` (brew `osmium-tool`) und die Geofabrik-Grenze `auszug.poly` neben der `.pbf`. `osmium tags-filter` auf
  `core/highlights.ARTEN` + `place=city|town|village|hamlet`, `osmium export` → je Objekt ein knappes
  Overpass-Element `{type, id, lat/lon | center+bounds, tags}` (nur benannt; Flüsse, Stolpersteine raus).
  Kacheln 0,5° × 0,5°: `ZIEL/<YYYY-MM>/k_<i>_<j>.json.gz` (`i = floor(lat/0,5)`), dazu `ZIEL/stand.json` mit
  `format`, `version`, `grenzen` (Ringe der .poly) und `kacheln` (Name → SHA1-Präfix; fehlende Kachel = leer).
  Mecklenburg-Vorpommern: 26 Kacheln, 10.000 Objekte, 0,3 MB, 2 s.
- **App**: `ortsdaten.einrichten(APP_SUPPORT/"ortsdaten")` beim Start (Dev: Repo/ortsdaten, gitignored).
  `teilantwort(kaesten)` → (Elemente, Rest-Kästen): ein Kasten zählt, wenn er ganz in einer Grenze liegt (Ecken drin,
  kein Grenzpunkt im Kasten). `antwort(abfrage)` liest die Kästen `(s,w,n,e)` aus einer Overpass-QL und antwortet nur,
  wenn alle abgedeckt sind. Eingehängt in `highlights._http_overpass` (gilt für alle Abfragen inkl. Orte/Pässe) und
  getrennt in `osm_pois_kaesten` (abgedeckte Kästen aus Kacheln, nur der Rest an Overpass; scheitert Overpass,
  trägt `KeinNetz.teil` die Kachel-Treffer → Logbuch zeigt sie, merkt aber nicht (`unvollstaendig`)).
- **Zwischenspeicher**: Kacheln unveränderlich (Version im Pfad, Prüfsumme), `stand.json` höchstens alle 7 Tage;
  Quelle weg → 6 h Pause, gemerkter Stand gilt weiter. `RZ_ORTSDATEN_URL` (URL oder Ordner), `RZ_ORTSDATEN=0` aus.
- **Quelle** `https://data.reisezoom.com/ortsdaten/` (eigene Subdomain, damit ein Umzug ohne App-Update geht). Neue Kacheln: zuerst alle Kacheln hochladen, `stand.json` zuletzt.
- **Logbuch dazu**: `_pois_abschnittsweise` (app.py) fragt bei Touren > 60 km nur Abschnitte zu Fuß/Rad/Pause/
  Übernachtung, alle Kästen in einer Anfrage; `logbuch_ansicht.js` ruft `logbuch_pois` nach dem Laden im Hintergrund;
  `pois_bewerten`: auf Wegen zu Fuß/Rad auch Rang ≤ 2 (Aussicht, Wasserfall, See, Leuchtturm), höchstens 3 je Abschnitt.
- Tests: `test_ortsdaten`, `test_pois_lange_tour`.

## Bessere Kartendarstellung — Farbkorrektur, Schatten, Dunst, Höchste Qualität, Sichtkurs (23.10.2026)

Vorlage: Prototyp „GPS Studio Karten“ (three.js, Übergabe `UEBERGABE_WEB_PIPELINE.md` dort), übertragen auf die
MapLibre-Pipeline. Animator und Tour-Map sind dasselbe Modul → automatisch gespiegelt; Vorschau = Render (Szene).

- **Farbkorrektur** `ortho_grade` (0…100, Standard 70): `rz-mapadjust.js` — im bestehenden Leinwand-Durchgang
  `rz-sharpen` (vor der ersten Nicht-Raster-Ebene, also nur Luftbild/Relief/Schatten) `GRADE_GLSL` = `grade()` des
  Prototyps (Dunst 0,055, Belichtung 1,08, Tiefen +0,45, Grün-Vibrance 0,30, Wärme 0,02, Log-Kontrast 1,12 um 0,18,
  Schulter ab 0,6), gerechnet in linearem Licht (Gamma 2,2), `u_grade` mischt. `rzApplyMapLook(map, sharp, haze, grade)`;
  `_currentGrade()` liefert 0, wenn die Luftbild-Optik nicht sichtbar ist (Vektorstile bleiben unberührt).
- **Nachschärfen** `ortho_schaerfe` (0…200 %, Standard 100 = Stärke 1,0; 26.10.2026, Marc) — je Kachel in
  der Weiche wie die Farbkorrektur: `farbkorrektur.schaerfen` (Bild + Stärke × (Bild − GaussianBlur 1 px), nur RGB, Alpha
  bleibt), `kachel(…, schaerfe)`, `tileproxy.schaerfe_aus_pfad` (`s=`), Cache-Schlüssel `farbe:<V>:<g>:s<s>:…`. Adressen nur
  für die **Landesdienste**, nie Sentinel: `util.js rzOrthoSchaerfe`/`rzMitSchaerfe` (Spiegel `mapstyles.ortho_schaerfe`/
  `mit_schaerfe`), live in `rz-mapadjust applyAdjust`. Regler `anim-osharp` (Luftbild-Optik) ist seitdem `ortho_schaerfe`;
  die Leinwand-Schärfe `map_sharp` gilt nur noch in der Karten-Optik (`anim-msharp`, `_currentSharpen` → 0 bei Luftbildern).
  Test `tests/test_luftbild_schaerfe.py`.
- **Farbkorrektur** `ortho_grade` (0…100, Standard 70) — seit 25.10.2026 **je Kachel in der Weiche**: `core/farbkorrektur.py`
  (`anwenden`/`kachel`, NumPy-Port der früheren GLSL-Funktion `rzGrade`, lineares Licht, Mischung mit der Stärke),
  `tileproxy.fetch_tile_farbe` + `farbe_aus_pfad` (`/tile/…?g=70`, eigener Cache-Schlüssel `farbe:<FARB_VERSION>:<g>:…`;
  Ersatz-Kacheln, Gelände und Schatten bleiben unverändert), `app.py _serve_tile`. Adressen: `util.js rzOrthoFarbe` /
  `rzMitFarbe` (Spiegel `mapstyles.ortho_farbe` / `mit_farbe`) in `_stackStyle`/`stack_style` für die Luftbild-Regionen
  **und Sentinel** (neu über die Weiche, `RASTER_DIENSTE["sentinel"]`). Regler: `rz-mapadjust applyAdjust` tauscht die
  Kachel-Adressen per `setTiles` (Animator: 250 ms nach dem letzten Ziehen bzw. bei `change`). Die Leinwand-Ebene
  `rz-sharpen` rechnet keine Farbkorrektur mehr (`applyLook` ignoriert `gradePct`) — sie las bei JEDEM Bild per
  `copyTexImage2D` das Gezeichnete zurück, was auf Apple-GPUs den Durchgang abbricht (Marc, MacBook: Animator ruckelte).
  Kosten jetzt einmal 4–15 ms je Kachel. Klassischer Render: `AnimatorConfig.ortho_grade` (vorher dort gar nicht angewandt).
- **Schatten** `ortho_schatten` (0…100, Standard 55): `core/schatten.py` rechnet je Kachel (z8…14, darüber Eltern-
  kachel vergrößert) aus Terrarium-Höhen der Geländequelle (Mapterhorn/AWS über `tileproxy.fetch_tile`) samt acht
  Nachbarn einen Sonnenstrahl (155°/48°, Schritte +6 %, bis 2,5 km, weicher Rand 6 m) → RGBA-PNG (dunkel-kühl, Alpha =
  Schattenanteil), Cache `<tilecache>/schatten/<VERSION>/z/x/y.png`. Weiche: `/tile/schatten/{z}/{x}/{y}`
  (`tileproxy.SCHATTEN_ID`). `util.js` hängt Quelle/Ebene `rz-schatten` hinter `rz-hillshade` in den Luftbild-Stapel,
  Deckkraft = Wert × `RZ_SCHATTEN_MAX` (0,85); live über `rzApplyRasterAdjust` (`adj.schatten`). Gerechnet wird seit
  25.10.2026 nur die mittlere Kachel (`schatten_mitte`: Ausschnitte statt Index-Kopien, ~7 ms statt ~180 ms; das ganze
  3×3-Raster hatte den Render bis 4 s je Bild warten lassen, `test_kachel_ausfall`). Die Kachelgröße bleibt fest 256
  (Ausnahme in `test_kacheldichte`): weich, doppelte Dichte = vierfache Rechenarbeit.
- **Dunst in der Ferne** `ferne_dunst` (0…100, Standard 35): `_applyFerne()` (module.js) setzt `map.setSky` mit
  durchsichtigem Himmel (Sterne bleiben), `fog-color` hell-blaugrau, `fog-ground-blend` = 1 − 0,9·v. Aufgerufen in
  `applyTerrain`; nicht bei Mapbox und transparentem Export.
- **Höchste Qualität** `hohe_qualitaet` (Export-Dialog + Render-Abschnitt): `animator._render_ss(w, h, hq)` → 2,0
  (4K: 1,5) statt 1,0/1,25; `szene._seite_vorbereiten` und `_grab_frame` lesen `cfg.hohe_qualitaet`. Der „Karte
  glätten“-Weichzeichner bleibt an das 4K-Supersampling gebunden, nicht an diese Option.
- **Sichtkurs** `core/sichtkurs.py`: 24 Richtungen × 80 Streckenpunkte × 28 Stützstellen gegen ein Höhenmosaik
  (≤ 6×6 Kacheln, Überhöhung 1,3); unter den Richtungen ≥ beste − 0,03 gewinnt die nordnächste. `schnellvideo_vorschlag`
  liefert `sichtkurs` + `kulisse_neigung` (50°); `schnellvideo.js kamerafahrt` setzt damit das Schlussbild (Intro bleibt
  25° nach Norden). Nur neu erzeugte Kamerafahrten.
- **Gelände z16**: `mapstyles.TERRAIN_PROXY_MAXZOOM = 16` (nur über die Weiche); `tileproxy._gelaende_vergroessert()`
  rechnet z>15 aus der Elternkachel (bilinear, Terrarium neu kodiert), wenn Mapterhorn fehlt oder AWS-only gilt.
- **Schilder hinter Bergen (25.10.2026).** `sign_draw.js rzSignSicht(map, lng, lat)`: Sichtstrahl von `getFreeCameraOptions().position` zum Anker (Gelände + 3 m), 28 Proben mit `queryTerrainElevation`, die letzten 3 % ausgelassen; Überstand des Geländes über den Strahl → Deckkraft `1 − Überstand/40 m`. Kamera: Mapbox `getFreeCameraOptions`, MapLibre `rzMlCamRead` (`transform.getCameraAltitude()` ist hier NaN, `_pixelPerMeter` fehlt). Unter Zoom 9 (Kugel, `mapstyles.PROJECTION`) und ohne Gelände 1. `rzSignApplyFrame` multipliziert die Feature-State-Deckkraft damit (höchstens 60 Schilder je Bild). Test `test_schild_sicht` (Merkator-Nachbau in node).
- **Sicht hinter dem Gelände, Stand 29.10.2026.** `rzSignSicht(map, lng, lat, zielHoehe?, weichM?)` misst jetzt mit den
  Höhen, die MapLibre ZEICHNET: `rzHoeheGezeichnet` nimmt die Geländekachel aus `terrain.sourceCache.getRenderableTiles()`
  an der Stelle und `terrain.getElevationForLngLatZoom(LngLat, z)` (statt `queryTerrainElevation` auf `tileZoom` — in
  Masca lag dazwischen eine 15-m-Falte). Abtastung 48 Proben, zum Ziel hin dichter (`t = 1 − (1 − u)²`), ausgelassen nur
  `RZ_SICHT_EIGEN_M` = 25 m vor dem Ziel. `zielHoehe` (m ü. M., überhöht) für Ziele in der Luft; `weichM` = Breite des
  weichen Übergangs (Schilder 40 m, Laufpunkt 12 m).
- **Laufpunkt hinter dem Gelände (29.10.2026).** `rz-punkt3d.js`: `layer.sicht = () => ({ modus, durch })`, `sichtBei(p, h)`
  multipliziert die Deckkraft je Zeichnung (auch wenn sich nur die Kamera bewegt): `verdecken` (Vorgabe) = rzSignSicht,
  `durch` = höchstens auf `durch` (0,1…0,9, Vorgabe 0,4), `oben` = 1. Am Boden zählt der Boden (+3 m), in der Luft die
  Flughöhe. Animator: versteckte Felder `#anim-dot-verdeckt` / `#anim-dot-durch`, gespeichert als `marker_dot_verdeckt` /
  `marker_dot_durch` (fehlt → verdecken / 0,4), Zeile „Hinter dem Gelände“ im Track-Editor (Track 1). Prüfstand
  `__rzBodenPunkt().sicht`; Einzelbilder (`project-render --frames`) schreiben Ort und Sicht des Punkts ins Protokoll.
  Test `test_laufpunkt_verdeckt`.
- **Kamera weicht Geländefalten aus (29.10.2026).** `ui/js/sichtausweichen.js` (ohne MapLibre, Test in node):
  `kameraPos` (MapLibre-Geometrie: Abstand = 0,5·Höhe/tan(fov/2) px über Weltbreite 512·2^z), `plan(proben, opt)` —
  je Stützstelle (4/s) Laufpunkt + Linie 40/80/120/160 m dahinter prüfen; verdeckt heißt Gelände näher als
  `KLAR_M` = 15 m (nah am Ziel 15 % des Abstands) an der Sichtlinie (Dreiecksnetz!); Stufen `STUFEN` erst Neigung −5…−20°,
  dann Zoom −0,25…−1 (hilft geometrisch kaum: gleiche Sichtlinie zur Bildmitte); keine Stufe → 0 (bleibt verdeckt);
  Verteilung `max(need · smoothstep(1 − |Δt|/3 s))`. `demLeser(map)` liest die Höhenkacheln der Geländequelle der Karte
  selbst (Terrarium/Mapbox/custom, z 14 bei 256er, 13 bei 512er Kacheln), nicht `api.dem_hoehen` (AWS ≠ Mapterhorn).
  Animator: `_ausweichBereit(totalMs)` baut die Kurve (Schlüssel über Kamera-Events, Dauer, Schnitt, Neigung, Fit-Zoom,
  Viewport, Gelände, Tempo), `_auswBei(tz)` wirkt an drei Stellen — Scrubben (`scrubPreview`, baut bei Bedarf 400 ms
  später nach und zeigt die Stelle neu), klassischer Probelauf (`jumpArgs`), ruhige Kamera (`_plan` in `_faithBuild`).
  Start: Video (`__rzStepMode`) wartet auf die Kurve, Vorschau höchstens `DEM_WARTE_MS`. Nur bei automatischer Kamera
  (`_kameraIstAuto`): Editor aus / keine eigenen Keyframes, oder `kamera_auto_sig` = `_kamSig(Kamera-Events)` (Werte und
  Übergänge, nicht Anker — die rechnet die App bei geänderter Dauer selbst um). Gemerkt von `_kameraAutoMerken` am Ende
  von `__rzSchnellKamera` (Schnell-Video, Assistent, Kamera-Pille „Kamerafahrt“, Fahrt neu „fahrt“) und in `einfach.js`
  (Start → Ziel, Fahrt neu „startziel“/„standard“). Prüfstand `__rzAusweichen()`. Test `test_kamera_ausweichen`.
- **Vorschau-Detailgrad + Punkt am Linienende (25.10.2026).** `util.js rzApplyPreviewQuality` setzt zusätzlich
  `__rzPreviewDemMax` (flott/schnell: 15 → Animator kappt `mapbox-dem.maxzoom`) und `__rzPreviewOhneSchatten` (schnell:
  `_stackStyle` ohne `rz-schatten`); Render-Modus immer voll. Schalter `#tl-sel-vorschau` in `timeline.js` (speichert
  `preview_quality`, lädt neu wie der Einstellungsdialog). `rzSetDataLatest` merkt `src.__rzGesendet`; die Linien-Daten
  tragen `__rzBis` (Bruchstelle der Spitze, `null` = ganzer Track); `sourcedata`/`isSourceLoaded` auf `preview-track` →
  `_linieBis`; `_bodenPunktSetzen` klemmt den GL-Punkt darauf (nie vor das gezeichnete Linienende). Tests
  `test_vorschau_detailgrad`, `test_laufpfeil_folgt`.
- **Gleichmäßiger Vorschau-Takt (25.10.2026).** `runTimelinePreview` → `_taktUeberspringen(now)` vor jedem `step`: misst
  die Abstände der gezeichneten Bilder (die ersten 30 zählen nicht, Fenster 90). Bildschirmtakt `vs` = 30-%-Wert × 1,15,
  abgerundet auf 144/120/90/60 Hz (`_taktRaster`; die WebKit-Zeitstempel zittern ±3 ms — am 20-%-Wert gemessen fiel der
  Mac mini ohne Not auf 30 fps). Liegen ≥ 18 der letzten 90 über 1,55 × max(Abstand, vs) und der 80-%-Wert über
  1,3 × soll, wird `_takt.abstand` = gerundetes Vielfaches von `vs` (≥ soll + vs, höchstens 50 ms): `step` läuft nur, wenn
  seit dem letzten gezeichneten Bild `abstand − 0,3·vs` vergangen sind; der `_plHook`-Mantel um `map._render` schiebt auch
  MapLibres eigene Zeichenaufrufe (Worker-Antworten, Kacheln) per `triggerRepaint` auf den nächsten erlaubten Takt.
  Uhrzeit-basiert (`elapsed`), also kein Zeitverlust. `_taktGemerkt` (Modul) merkt Abstand + vs je Zeichenfläche; jeder
  4. Lauf prüft neu. Im Render-/Schrittmodus aus. `window.__rzVorschauTakt` = ms erzwingt, `__rzVorschauTaktStand()`
  liest. Probelauf-Bilanz (vorn, das Log kappt bei 500 Zeichen): „Takt jedes Bild | alle N ms …, zu spät K“.
  Hintergrund: Marcs MacBook Pro M1 Max (Retina, ProMotion) brauchte ~17–19 ms je Bild (Messstand Mac mini, Retina-Fläche,
  Bild + GPU: Gelände ~55 %, Rest verteilt) → 16/25/33-ms-Wechsel. Test `test_vorschau_takt`.
- **Track zoomt mit (25.10.2026).** `module.js _lwZ(px)` / `_lwZx(expr)` machen aus Linienbreiten (und mitlaufenden Blur-Werten)
  einen Zoom-Ausdruck `["interpolate", ["exponential", 2^(0,44·s)], ["zoom"], zA, 0,6·px, zB, 1,45·px]` — reine Potenz
  zwischen den Stufen, außerhalb gekappt; bei `zr` = Einpass-Zoom der ganzen Tour (`cameraForBounds` der eigenen Karte) + 3
  genau `px`. `s` = Regler `anim-mitzoomen` (`track_mitzoomen`, Werk 50, 0 = Zahl wie früher). Vorschau und Szene rechnen
  den Bezug je auf ihrer Karte (gleiche Fläche, nur Pixeldichte) → gleiches Verhältnis. `_lwzRefZoom` merkt den Bezug je
  (Track, Fläche); ändert er sich, baut `_breitenNeu()` alle Breiten neu (apply*-Funktionen + `_ghostSpurenAufbauen` +
  `_animDrawExtraToursPreview`). `_lwZahl` liest die Grundbreite aus dem Ausdruck (Strichlänge). WebGL-Linie: `rz-line3d.js`
  multipliziert mit `map.__rzBreiteFaktor()` (= `_lwzFaktor`). Nur Animator (Tour-Map ist ein Standbild). Test
  `test_track_mitzoomen`.
- **Strecke vorab fein (25.10.2026).** `currentGhostBreite()` = `ghost_track_breite` oder max(1,2; 0,45·Track); Strichart
  `ghost_track_stil` (`GHOST_STRICH`: dashed [3,2], dotted [0,1,2], dashdot [3,1,5,0,1,1,5], solid); `ghost_track_dashed`
  wird mitgeführt (ältere Fassungen, Web-Karte). `applyGhost` sendet die Ghost-Daten nur bei neuem Track (`map.__rzGhostDaten`).
- **Laufpunkt am gemessenen Linienende (25.10.2026, zweiter Wurf).** `_linieEndeMessen()` (je `sourcedata` von
  `preview-track`, höchstens einmal je Bild): Enden der geladenen Linienstücke (`querySourceFeatures`) nahe der Soll-Stelle
  (Fenster −400 … +1 Stützstellen, Lot auf den Abschnitt) → `_linieBis` = weitestes Ende. Vorher aus der Meldung
  `isSourceLoaded` geschlossen: kam beim Worker-Ende (Kacheln noch alt → Punkt vorn) oder unter Dauer-Aktualisierung kaum
  (Punkt weit hinten). `window.__rzLinieMess()` (Zähler, ms; Probelauf-Zeile „Linienende gemessen g/l“). ~0,06 ms je Lauf.
- **Kompass je Look (25.10.2026).** Bilder `ui/kompass/kompass-<look>.svg` (dieselben wie im Web-Studio, viewBox 64, Norden
  oben, ohne eigene Drehung); `scripts/kompass_js.py` erzeugt `ui/js/kompass.js` (`RZ_KOMPASS`, `rzKompassFuer(einstellungen)`:
  `map_style` „kartenlook“ + `kartenlook.id`, sonst `RZ_NORTH_SVG`). Animator: `_kompassSvg()` im Container „nord“,
  `_kompassAktualisieren()` nach jedem Stil-Laden (`rebuildPreviewLayers`). Python-Spiegel `core/northarrow.py
  north_svg_fuer()` (liest dieselben Dateien; Web-Karten-Export). Test `test_kompass`.
- **Kamera-Export: weitere Touren (27.10.2026).** `__rzKameraKopf().weitere_touren` =
  `__rzKameraTouren()` (module.js `_kamTourenListe`): in fester Reihenfolge `art` „laufend“ (`_swPrev`: Schwarm,
  Taktgeber außerhalb der Kette), „ganz“ (`_ganzPrev`, §72) und „etappe“ (`_reiseBahn.teile[1…]`, Quellen
  `mtour-prev-*`), je `{name, gpx, punkte[[lon,lat,ele]] wie gezeichnet (gedünnt), stil{farbe, breite, deckkraft, strich,
  strich_abstand, strich_muster, schatten, gluehen, punkt{zeigen,stil,groesse}, kontur_breite, kontur_farbe, blass?}}`;
  Höhen ergänzt `szene._kamera_schreiben` je Tour aus ihrer GPX (`_kamera_hoehen`). Je Bild `touren_fortschritt`
  (`_kamTourenBild`) = je Tour `[Ende-Index (−1 = nichts), Deckkraft-Faktor (0 = aus), Breiten-Faktor, Laufpunkt-Index|null]`,
  gelesen aus dem, was die Szene gerade gezeichnet hat: `t.__kL`/`t.__k` (gesetzt in `_animSchwarmPreviewAdvance`),
  `e.__z` (`_ganzAdvance`), `_reiseBahn.__quellStand[i].ende`. `track.haupt_bis` = `_reiseBahn.teile[0].bis` bei einer
  Reise (die Hauptlinie zeichnet nur Etappe 1), sonst null. Test `tests/test_kamera_export_touren.py` (Reise, Schwarm,
  Ganz zeigen).
- **`overlay-export --with-labels` (27.10.2026).** `params.overlay_mit_beschriftung` → `mode.mitBeschriftung` →
  `_alphaRenderEbenen` überspringt Symbol-Ebenen (außer eigenen Spur-Ebenen); welche sichtbar sind, haben vorher die
  Beschriftungs-Schalter gesetzt. Ergebnis-Zeile `"labels": bool`. `--without-track` blendet jetzt auch `ganz-prev-*` aus.
  Test `tests/test_cli_overlay_export.py` Teil E (Luftbild + Beschriftung).
- **Strichmuster je Ebene (27.10.2026).** `rzDashFuerBreite(muster, lw, ebeneW)` (ui/js/util.js, Spiegel
  `core/animator.py _dash_fuer_breite`): runde Enden verlängern jeden Strich um die halbe EBENEN-Breite; mit dem alten
  „gleiche Pixellänge“-Muster füllten Kontur (lw + 2·Kontur) und Schatten (2,2·lw) die Lücken (Kontur 0,5 px Rest,
  Schatten keiner) — gestrichelt sah durchgezogen aus. Jetzt: gleiche sichtbare Strichlänge wie die Linie, gleiche
  Periode, jeder Strich MITTIG auf 0 (MapLibre beginnt jedes Muster mit einem Strich bei 0 → Muster `[h, Lücke, h − Fuge,
  Fuge]`, die winzige Fuge schließen die runden Enden; sie geht vom Strich ab, damit die Periode exakt bleibt — sonst
  laufen die Ebenen über die Länge auseinander). Darum benutzt auch die Linie selbst (`currentDasharray`) das zentrierte
  Muster; das eingestellte Muster liefert `currentDashBasis()`. Test `tests/test_track_gestrichelt_abspielen.py`
  (Ebenen beim Abspielen gestrichelt, JS = Python, Periode, sichtbare Länge).
- **Strichlinie und `lineMetrics` (27.10.2026).** Mit `lineMetrics: true` rechnet MapLibre die Linienstrecke je Kachel als
  Anteil der GANZEN Linie (`lineClips`, `scaledDistance · (MAX_LINE_DISTANCE − 1)`) statt in Kachel-Einheiten — das
  Strichmuster wächst mit der Tourlänge, auf langen Touren ist ein Strich Hunderte Meter lang (sieht durchgezogen aus).
  `preview-track` bekommt `lineMetrics` darum nur, wenn `_trackBrauchtLm()` (kein Strich, oder Verlauf `_verlaufAn`
  bzw. Maske `_maskeAusdruck`) es verlangt; `rebuildPreviewLayers` legt Quelle samt Ebenen neu an, wenn sich das ändert
  (`_trackLm`), `applyPreviewColorGradient` stößt das über `applyLineStyle()` an (Verlauf/Maske an ↔ aus;
  `_trackLmMuss` verhindert Hin und Her je Koordinatensatz). Test `test_track_gestrichelt_abspielen` (Quelle mit/ohne
  `lineMetrics`, Verlauf an und aus).
- **Kommandozeile: relative Tour-Pfade (27.10.2026).** `cli._tourpfade_neben_paket`: relative `extra_tours[].gpx_path`
  gelten neben der .rzproj (nicht im Startordner); derselbe Pfad wird überall im Animator-Block ersetzt (Gruppen
  `mitglieder[]` usw.), fehlende Dateien gehen als `warning:` auf stderr. Test `test_cli_tourpfade`.
- **Einheiten der Einblendungen (27.10.2026).** Projekt-Felder `einheit_strecke` (`km`|`mi`|`sm`), `einheit_hoehe`
  (`m`|`ft`), `tempo_als` (`auto`|`kmh`|`mph`|`kn`|`ms`|`pace`). Gerechnet nur in `modules/animator/ui/module.js`
  (`_ovFmtKm`, `_ovFmtM`, `_ovTempo`, `_ovPace`, `_ovTempoArt`; `fmtPace(kmh, "mi")` in `ui/js/util.js`) — das Video
  spielt dieselbe Seite ab (Szene), also gleich in Vorschau und Render. `auto` folgt der Strecke (mi → mph, sm → kn,
  Laufen → Pace). Der Maßstab (`_ovUpdateNorthScale`) rechnet in derselben Einheit (Meilen unter ½ mi in Fuß); die
  Einheit gehört zu seinem Cache-Schlüssel. Interne Werte bleiben metrisch (m, km/h).
- **Tour ganz löschen (27.10.2026).** `library_trash` mit einem Pfad im Bibliotheks-Tourordner (Archiv zeigt eine
  Version: bearbeitete Tour, Tour aus Fotos) ruft `_tour_ganz_wegwerfen`: Projekte-Sperre wie gehabt, eigene Dateien
  per `clib.trash_file` in den Papierkorb, alle Versionen der Kette per `cbib.version_weg`, Register-Einträge und
  Speicher-Zeilen weg, `touren_bestimmen`. Vorher lehnte es ab — und `tour_version_loeschen` sperrt die neueste:
  eine Sackgasse. Die Oberfläche erkennt solche Pfade (`touren/xx/<16 hex>.gpx.gz`) und fragt nach der ganzen Tour.
- **Letzte Datei einer Tour → ganze Tour weg (08.12.2026).** `library_trash` mit einer Nutzer-Datei (z. B. aus dem
  Import-Ordner) warf bisher nur die Datei weg; Kopie (`touren/xx/<hash>.gpx.gz`) und Register-Eintrag blieben. Folge:
  Sammlungs-Zähler stimmte nicht, Neu-Import derselben Strecke landete in der unsichtbaren Tour, und `_bib_nachziehen`
  nimmt bei leerem Archiv alle Kopien wieder auf (Touren nach Neustart zurück). Jetzt: Ist die Datei die letzte
  Archivzeile mit diesem `geo_hash` (ohne Speicher-, Fehler- und vermisste Zeilen) und steht die Tour im Register oder
  hat eine Kopie, geht es über `_tour_ganz_wegwerfen`. Gibt es eine zweite Datei derselben Strecke („Doppelte
  finden“), fliegt weiter nur die eine Datei. Test: `test_papierkorb_importkopie_namen`.
- **Tourname aus dem Dateinamen, wenn er den GPX-Titel erweitert (08.12.2026).** `core/library.name_aus_datei(innen,
  path)` beim Einlesen: beginnt oder endet der Dateistamm (ohne `.gpx`/`.gz`/… ) mit dem inneren Namen, ist länger
  und enthält die Ergänzung Buchstaben, gilt der Dateistamm („T 004 - 2026 10 01 - 1 p“ ⊃ „2026 10 01 - 1 p“, „Tag 3
  Cusco“ ⊃ „Tag 3“). Sonst der innere Name: Activity_123.gpx, Kopien `<hash>.gpx.gz`, Komoot-Exporte
  „2026-02-17_<Titel>-2788827944“ (Titel in der Mitte) und reines Datum davor. Danach wie bisher `name_ohne_status`. Keine Migration: bestehende Zeilen behalten ihren Namen bis
  zum nächsten Einlesen der Datei. Spiegel im Animator/Tour-Map: `_tourAnzeigeName` (Etappenname, Touren-Liste,
  „Aussehen auf alle“) mit derselben Regel; die erste Tour links zeigt jetzt denselben Namen statt des Dateinamens.
- **Einstellung „Tourname aus“ (18.12.2026, v0.9.878).** `meta.name_quelle` in der Archiv-DB: `"gpx"` (Standard,
  Regel oben) oder `"datei"` (immer der Dateistamm, außer Speicher-Kopien `<16 Hex>.gpx.gz`). Neue technische Spalte
  `tracks.name_innen` (roher Innen-Name; `NULL` = Zeile von vor der Spalte). `name_aus_datei(innen, path, quelle)`;
  `scan()` liest die Quelle einmal und reicht sie an `_row_from_file(…, name_quelle=)`. `set_name_quelle(conn, q)`
  speichert und ruft `namen_anwenden(conn, q)`: leitet `name` aller Zeilen ohne Datei-Lesen neu ab (Alt-Zeilen
  bekommen zuerst `name_innen = name`, damit die Rückkehr zu „gpx“ den alten Namen ergibt; Speicher-Zeilen nehmen im
  Modus „datei“ den Dateinamen eines Fundorts derselben `tour_id`). `version_aufnehmen` wendet es im Modus „datei“
  auf die eigene Tour an. `display_name` (Umbenennen) bleibt unberührt und gewinnt weiter. Brücke
  `library_name_quelle(quelle="")` (leer = lesen) → `{ok, quelle, umbenannt}`; UI: Auswahl `#lib-name-quelle` im
  Fenster „Ordner & Einlesen“ (`modules/library/ui/module.js`), `window.__rzNameQuelle` (beim Start in `app.js`
  geladen) steuert `_tourAnzeigeName` im Animator. Tests: `test_tourname_quelle`, `test_tourname_dateiname_ui` (C).
- **Herkunft im Video (27.10.2026).** `core/videometa.py`: ©too „GPS Studio by Reisezoom.com — Desktop <Version>
  <System>“, ©cmt „Erstellt mit … · reisezoom.com/gps · Desktop <V> · <System Version> · B×H · fps“, ©nam = Tour-Titel
  (`titel_aus_animator`: Titelkarte, sonst erste Titel-Einblendung). Gemeinsames Schema mit Web (Mediabunny
  `setMetadataTags`) und iOS. ffmpeg überschreibt ©too immer mit „Lavf…“ → nach Render und Tonspur schreibt ExifTool
  (`schreiben`, ItemList/UTF-8; bei MOV werden ffmpegs UserData-Felder inkl. ©swr gelöscht, eigene UserData-Texte
  liest ffprobe als MacRoman). MP4 bekommt Kommentar/Titel zusätzlich schon per `-metadata` (`ffmpeg_args`) — bleibt
  ohne ExifTool. Eingebaut in `szene.render_szene` (`_herkunft`/`_herkunft_args`) und `heightanim`. Dateischutz:
  `nutzer_ziel` + `foto_schreiben_pruefen(gesichert=True)` (eben gerendert). Test `test_video_herkunft`.
- **Takt-Test mit künstlicher Uhr (27.10.2026).** `test_vorschau_takt_120hz` maß echte Zeichenzeiten gegen 8,33 ms
  und kippte mit der Rechnerlast (auch auf alten Ständen rot). Jetzt ersetzt eine Uhr `performance.now()` und
  `requestAnimationFrame`: Zeit springt je Bild auf die nächste 120-Hz-Grenze und dann um eine vorgegebene Zeichenzeit
  (`window.__rzKosten`, nur wenn MapLibre wirklich gezeichnet hat — `render`-Ereignis); im Leerlauf läuft sie mit der
  echten Zeit. Damit prüft der Test nur die Takt-Logik (`_taktUeberspringen`) — deterministisch, auch dreifach parallel;
  mit abgeschalteter Logik 7 Fehler (Gegenprobe). Muster für weitere Zeit-Tests.
- **MapTiler-Bedingungen (27.10.2026).** `rz-mapadjust.js`: `istMapTiler(map)` (Quelle mit `api.maptiler.com`) →
  `applyLook` ohne Schärfe/Dunst, `applyAdjust` ohne Abdunkel-Ebene (GT §4: Karteninhalte nicht verändern). Rechte-Tabelle
  (`ui/js/app.js`) MapTiler: 📷 privat ⚠️, sonst ❌ (CT §7). `kartenquellen.py` nachgeprüft; `render_server: 'ok'` heißt
  Bild für Bild auf dem Nutzerrechner mit seinem Schlüssel (erlaubt) — ein gemeinsamer Render-Server wäre es nicht.
  Abrechnung bei MapLibre: je Kachel ein Request (gemessen ≤ 140 je 20-s-Render). Test `test_maptiler_unveraendert`.
- **Transparenter Export: Sichtbarkeit erben (29.10.2026).** Das Alpha-CSS in `szene._BRIDGE_JS` blendet alles außer
  `#anim-viewport` aus. Darin stand `#anim-viewport * { visibility: visible }` — das machte den Inhalt jeder per
  Zeitsteuerung ausgeblendeten Box (`.ct` inline `visibility:hidden`) wieder sichtbar, die Titelkarte stand im
  Overlay-Export den ganzen Film. Jetzt `#anim-viewport { visible }` + `#anim-viewport * { inherit }`. Test
  `test_cli_overlay_export` F (Gegenprobe mit dem alten CSS rot).
- **`overlay-export --without-highlights` / `--without-gradient` (29.10.2026).** Ohne Höhepunkte: `cli._highlights_entfernen`
  nimmt die Schilder mit `szene.ist_highlight` (`auto` ∈ hoechster/steilste/schnellste/halbe oder `wegpunkte:*`) aus dem
  Projekt im Temp-App-Ordner (die Szene rechnet sie im Render-Fenster nicht neu). Ohne Verlauf: `mode.ohneVerlauf` →
  `#anim-overlay-preview::before/::after { display:none }`. Ergebniszeile `highlights`/`gradient`.
- **`gpsstudio highlights-export` (29.10.2026).** `cli.highlights_aus_paket` → `szene.highlights_export`: Szene laden,
  Probelauf, dann ohne Bildaufnahme in Paketen zu 100 Bildern `__rzPreviewStep.seek` in EINEM `evaluate`
  (`_HL_BILDER_JS`). Je Schild-Objekt (Feature-id = Schild-Index, Halt-Fassungen ausgelassen): Bild aus
  `map.style.getImage(imgId)` (RGBA, `pixelRatio`) → PNG in Videogröße (Faktor `__rzSignSizeScale · Video/Vorschaubreite
  / pixelRatio`), Anker aus `iconAnchor`. Je Bild Deckkraft wie `rzSignApplyFrame` (`__rzSignDeckkraft`, Fenster
  `a_show/a_hide` aus `__rzAnimSigns.spur.metas()`, Anker `spur.anker()`) OHNE `rzSignSicht` (Verdeckung rechnet das
  3D-Programm), Größe = Aufpoppen (`__rzPopScale`) × Perspektive: MapLibre skaliert Symbole im Shader mit
  `perspective_ratio = clamp(0,5 + 0,5 · Tiefe(Mitte)/Tiefe(Schild), 0, 4)` — auch bei `icon-pitch-alignment: viewport`.
  Tiefe aus `transform.cameraToCenterDistance`, `transform.elevation` (Mitte) und Geländehöhe × Überhöhung (Schild;
  `rzMlCamRead` fragt Kacheln, die beim Bündelsprung fehlen — Masca daneben um 10 %). Gemessen: Masca Bild 193/263
  berechnet 0,953/1,051, im Overlay 0,952/1,050. Höhe `ele_m` aus `api.dem_hoehen` (z13). Feldnamen englisch, dazu die
  deutschen der Bitte (`art`, `ab_bild`, `bis_bild`, `anker_px`, `verlauf`).
- **`project-render --frames` / `--thumbs` (29.10.2026).** `params.nur_bilder` bzw. `nur_bilder_anzahl` (N Bilder
  gleichmäßig, erstes und letztes dabei). Einzelbild-Modus (`_einzeln`): kein Vorläufer, kein Vorwärmen, Schleife endet
  nach dem letzten gewünschten Bild, Zwischenbilder in EINEM `evaluate` gesprungen (sonst zeichnet die Karte je Sprung und
  lädt Kacheln: Masca 3 Bilder 38 s / 733 Kacheln → 21 s / 223; Bilder gegen das echte Video gleich nah). Gilt auch für
  `overlay-export --frames`. Ergebnis `files`, `frames` (Nummern).
- **Fotos platzieren (29.10.2026, Nutzer-Meldung, Marc-Entscheidungen 28.10.).** `_animSignsAttachDOM`: das im Editor offene
  FOTO (`fi === _animSignEditorIdx && sn.imageSrc`) ist ohne „↔ Verschieben“ ziehbar (Textschilder weiter mit Knopf). `drag`
  rastet bei `anchorMode !== "free"` live per `_animSignSnap` ein; `dragend` behält Art und `timeAnchor` (vorher: immer
  frei, Zeitpunkt gelöscht). Editor oben `[data-se-lage]` Strecke/Frei (Strecke = auf nächsten Trackpunkt setzen, ein
  ⌘Z-Schritt). Zeitleiste: `lageSvg`/`lageTip` je Zeile → `.tl-ov-lage` im Balken (auch Fotostopp). Freie Fotos: Ebenen
  `anim-sign-frei-lyr`(+`-pkt`) — gestrichelte Linie zum Streckenpunkt (fester Zeitpunkt → `fracAusFortschritt`, sonst
  `_animSignsNearestIdx`), nur Vorschau (nicht im Render-Modus). Test `test_foto_platzierung` (Chromium, echte Maus).
- **Mittelpunkt-Sitz höchstens einmal je Kamerastellung (29.10.2026).** `rzSeatMapLibreCenter` (util.js) setzte 300 ms nach
  jedem `moveend` `setCenterElevation(queryTerrainElevation(Mitte))`; das löst selbst ein `moveend` aus. Lieferte die
  Abfrage mit der neuen Kamerahöhe eine andere Höhenkachel-Stufe (Oderland, Überhöhung 4: grob 193 m / fein 469 m), sprang
  die Vorschau endlos. Jetzt merkt sich `map.__rzSeatStellung` (Mitte, Zoom, Neigung, Drehung) — derselbe Stand wird nicht
  zweimal gesetzt. Test `test_sitz_schaukelt_nicht` (nachgebaute Karte, alter Code: 10 Sitze in 3 s). Offen: nach einem
  Klick in die Zeitleiste stellt `scrubPreview` die Kamera über die Keyframe-Interpolation, der Sitz nimmt danach die
  Geländeabfrage — das Video rechnet mit der ruhigen Kamera und deren fester Mittenhöhe; die angehaltene Vorschau kann
  deshalb vom Videobild abweichen.
- **Sitz lässt die ruhige Kamera stehen (31.10./01.11.2026).** Nach einem Stopp der ruhigen Kamera (feste
  Stützstellen-Höhe `eM`) feuerte der Sitz einmal und verschob mit `setCenterElevation` bei gleicher Mitte/Zoom die ganze
  Kamera um `Gelände − eM` (Marc am MacBook: „sackt minimal ab“, am Grat auch hoch; gemessen +15 m / −45 m, 1–2 px).
  `rzMlCamApply` merkt sich bei fester Höhe die Stellung in `map.__rzFestStellung` (`rzMlStellung`: Mitte, Zoom, Neigung,
  Drehung — derselbe Schlüssel wie `__rzSeatStellung`), sonst `null`. Der Sitz nach `moveend` (`seat(true)`) lässt eine
  solche Stellung unverändert, wenn `rzMlCamFrei(map, have)` die Kamera ≥ 30 m über dem Gelände findet — kein
  `setCenterElevation`, Mitte und Zoom bleiben die gesetzten Zahlen. Erster Versuch (31.10.) setzte stattdessen die Mitte
  über den Blickstrahl neu (`rzMlCamHalten`): Bild gleich, aber Mitte/Zoom wanderten — nach ⌘Z, Keyframe-Sprung und für
  die Tour-Map-Mitte stimmten die Zahlen nicht mehr (`test_keyframe_karte_undo`, `test_ansicht_geaendert`,
  `test_codexlauf3_reise_etappen` rot). Jede andere Bewegung (Ziehen, Zoomen, `jumpTo` ohne feste Höhe) löscht
  `__rzFestStellung`, dann sitzt die Mitte wie bisher auf; Kamera im Gelände (Mitte auf 0 m) wird weiter gehoben, der erste
  Sitz nach dem Einschalten des Geländes (`seat(false)`) hebt immer. Test `test_stopp_kamera_bleibt` (Masca, ruhige
  Kamera, Pixeldichte 2: Kamera, Mitte und Zoom 1,5 s nach dem Stopp unverändert; nach eigener Bewegung Mitte auf dem
  Gelände; Gegenprobe ohne `rzMlCamFrei` verschiebt ≥ 3 m).
- **Schilder ohne Randversatz (29.10.2026, Marc: „Das muss einfach nur an der richtigen Stelle stehen“).** Randregel (F-20,
  13./15.10.) und Logo-Schutz (14.10.) entfernt: `rzSignRandSymbol`/`rzSignRandPx` → `[0, 0]`, `rzSignRandVersatz` setzt nur
  alte `rzOff` auf 0 zurück; `rzSchutzFlaechen`, `RAND_ANTEIL` weg. Anlass: „Steilste Stelle“ rutschte bei fahrender Kamera
  (oben am Rand und unter dem Logo, das seit 0.9.845 oben mittig steht, mitgeschoben). Tests `test_schild_bildrand`
  (neu: kein Versatz), `test_fotostopp_look_wechsel`, `test_schild_editor_wysiwyg` angepasst. Die älteren Einträge zu F-20
  unten sind damit überholt.
- **Render-Fortschritt als Wanderung (29.10.2026).** `#anim-tour` in `#anim-progress` (module.js), Logik `_wanderStart()`
  → `{fort(p, status), stopp(fertig)}` im Abfragetakt von `pollStatus` (Start beim ersten `running`, Stopp bei Abbruch,
  Fehler, Fertig). SVG-Pfad (viewBox 400×64) mit `stroke-dashoffset`, Laufpunkt auf `getPointAtLength`, Sprechblase an
  den Rändern gehalten (`--zipfel`, `--y`). Sprüche: `animator.wander.{start,karte,gelaende,vierk,halb,ende,fertig}`
  (mit „|“ getrennt) und `wartespruch.01–30` ohne Wiederholung, späte („gleich“, „Gipfel“ …) erst ab 60 %. „Karte
  wartet“ = Statuszeile enthält den Text vor `{s}` von `szene.m_karte`/`m_gelaende` länger als 2,5 s. CSS in app.css
  (`.anim-tour`, `rz-hops`, `rz-puls`, `rz-plopp`, reduzierte Bewegung). Übernommen aus der Web-Version, ohne Emojis.
  Test `test_render_wanderung` (echte Oberfläche, vorgetäuschter Fortschritt).
- **Einzelbilder warten auf alle Kacheln (29.10.2026).** Im Einzelbild-Modus (`params.nur_bilder`) kam die Karte nach
  dem Bündelsprung zum ersten Mal an die Stelle; das Bild wurde nach höchstens 5 s gegriffen — bei langsamem Luftbild
  (Brandenburg) mit dunklen Rechtecken. Jetzt je gewünschtem Bild bis `_KACHELN_DA_JS` (höchstens 30 s), dann ein zweiter
  Sprung wie `render_szene_frame`. Gemessen: Abweichung zum voll gewarteten Bild 3,9 → 0,06.
- **Kamera-Export, Mittenhöhe (29.10.2026, Bitte der 3D-Seite).** `__rzKameraBild` las die Höhe der Bildmitte mit
  `queryTerrainElevation` (feinste geladene Höhenkachel) und rechnete die Kamera mit `rzMlCamRead` ebenso. MapLibre stellt
  die Kamera beim Zeichnen aber auf `transform.elevation` (`getCenterElevation`, Kachelstufe des Bilds) — Masca Bild
  264 → 265 sprang der Export um 208 m (überhöht), das Video blieb ruhig. Jetzt `getCenterElevation()` für
  `zentrum_hoehe_*` und als `elevOpt` für `rzMlCamRead`; ohne Gelände wie bisher.
- **Kamera-Export, Touren (29.10.2026).** `_kamStil`: `kontur_breite: 0`, `kontur_farbe: null` (Kontur nur Hauptlinie,
  `preview-kontur`); `_kamBlass(tour)` wie `_ganzPrevBauen` (Farbe, Deckkraft, Breite 45 % mind. 1,2, Strichmuster) für
  `laufend` und `etappe`.
- **i18n ohne Doppelte (29.10.2026).** `test_i18n_eindeutig` (Anlass: `cli.schritt_projekt` doppelt seit 0.9.845, jetzt
  `cli.schritt_projekt_video`).
- **`gpsstudio project-render` (27.10.2026).** `cli.projekt_video_aus_paket`: Paket wie `overlay_aus_paket` einspielen,
  dann `szene.render_szene` ohne Transparenz — Größe aus dem Projekt oder `--height`/`--size` (Seitenverhältnis muss
  passen, ±1 %), Codec/CRF/Preset/Bildformat aus `settings.render` wie `_animator_start_render_inner`, `.mov` → ProRes 422,
  Farbraum aus dem Projekt. Läuft wie die anderen Paket-Befehle als Kindprozess im leeren Temp-App-Ordner
  (`_im_temp_app_ordner`). MCP: `render_project` (Auftrag wie `render_video`). Bildzahl = `camera-export`.
  Tests `test_cli_project_render` (Szene ersetzt), `test_mcp` (7 Werkzeuge).
- **`build.sh` schont Kommandozeilen-Aufrufe (27.10.2026).** Statt `pkill -f ReisezoomGPSStudio` beendet
  `_rz_fenster_beenden` nur Prozesse `….app/Contents/MacOS/ReisezoomGPSStudio` ohne ` cli `; vor dem Ersetzen des
  Bundles wartet `_rz_cli_abwarten` auf laufende `… cli …`-Aufrufe (laden Module aus dem Bundle nach), höchstens
  `RZ_BUILD_CLI_WARTEN_MIN` (Standard 90) Minuten.
- **`gpsstudio overlay-export` (26.10.2026).** `--rzproj [--out] [--without-track] [--frames
  0,600] [--preview] [--overwrite]`, gleicher Kindprozess-Weg wie camera-export (`_im_temp_app_ordner`, `_paket_projekt`),
  im Kind `cli.overlay_aus_paket`: `szene.render_szene` mit `transparent_background` + `codec=prores4444`, Größe/fps/Dauern
  aus dem Projekt → Bildzahl = Kamera-Export. `params.overlay_ohne_track` → `mode.ohneTrack` → `_alphaRenderEbenen`
  blendet zusätzlich `preview-*` (außer `preview-pin-*`), `anim-dot-*`, `mtour-prev-*`, `swarm-prev-*`, `flug-3d*` aus.
  ⚠️ Eigene WebGL-Ebenen (Laufpunkt `anim-dot-gl`, `flug-3d*`) stehen NICHT in `map.getStyle()` — darum zusätzlich über
  `map.style._order` (sonst blieb der Pfeil im Overlay stehen; Test prüft mit Pfeil in Linienfarbe).
  `params.nur_bilder` (0-basiert wie `i` im Kamera-Export): jedes Bild wird angesprungen (Trägheit/Schweif wie im Film),
  nur die gewünschten werden abgewartet und als PNG `<Ziel ohne Endung>_<nr>.png` in Videogröße geschrieben
  (`_png_schreiben`, kein ffmpeg, Pfade in `szene.NUR_PNG`). Bildzahl des .mov zählt ffmpeg selbst (kein ffprobe nötig).
  Test `tests/test_cli_overlay_export.py`.
- **`gpsstudio camera-export` (26.10.2026).** Kamera-Export über die Kommandozeile der installierten App (für GPS Studio
  Karten, die als eigene App kein `scripts/` hat): `--rzproj PAKET [--out/--ziel DATEI] [--preview/--vorschau WxH]
  [--overwrite]`. Läuft VOR `_vorbereiten` (keine Bibliothek des Nutzers nötig): der Elternprozess baut einen Temp-Arbeitsordner
  (App-Ordner mit `bibliothek.json` → leere Temp-Bibliothek, `testrechner.json` = Schreibsperre auf Arbeitsordner + Ziel,
  Kopie der Nutzer-`settings.json`), startet sich selbst noch einmal (`_selbst_aufruf`: Bundle `… cli`, Windows
  `gpsstudio.exe`, Quelle `python app.py cli`) mit `RZ_APP_ORDNER` + `RZ_CLI_KAMERA_KIND=1`; das Kind spielt das Paket ein und
  ruft `cli.kamera_aus_paket` (auch von `scripts/kamera_export.py --rzproj` benutzt). Ergebnis-Zeile `{"ok", "file",
  "datei" (Alias für ältere Aufrufer), "frames", "project"}`, Fehler `{"ok": false, "error", "fehler"}`. Zielname wie bei
  allen CLI-Befehlen nie überschrieben (Zeitstempel davor), außer `--overwrite`. Test `tests/test_cli_kamera_export.py`.
- **Kamera-Export (25.10.2026).** `core/szene.kamera_export(cfg, api, projekt_id, ziel, params)` — dieselbe Szene wie der
  Render (`_seite_vorbereiten`, Probelauf im Schrittmodus), je Bild `seek(t)` + `_WARTE_BILD_JS` + `_gelaende_nachladen`
  (MapLibre bezieht die Kamerahöhe auf die Bodenhöhe im Mittelpunkt), dann `window.__rzKameraBild()` (module.js) statt
  Bild aufnehmen; Bildzahl aus `__rzPreviewStep.totalMs` wie im Video. `render_szene` schreibt mit `params.kamera_export`
  dieselbe Datei beim Rendern mit (Gegenprobe). Kopf aus `__rzKameraKopf()` (Spur `currentCoords`, Trim, Linie, Überhöhung,
  fov, Viewport, GPX-Pfad); echte Höhen je Punkt ergänzt `_kamera_hoehen` aus der GPX-Datei (nächster Rohpunkt in
  Trackrichtung). Format `rz-kamera/1`: Kopf `format, projekt{id,name}, erzeugt, app_version, fps, breite, hoehe,
  fov_v_grad, ueberhoehung, dauer_s, intro_s, hold_s, gesamt_s, bilder_anzahl, viewport_css, kartenstil, hinweise,
  track{punkte[[lon,lat,ele]], trim[a,b], linie{farbe,breite}}`; je Bild `i, t_s, zentrum[lon,lat], zoom, pitch, bearing,
  zentrum_hoehe_m (echt), zentrum_hoehe_ueberhoeht_m, kamera[lon,lat,m — in der überhöhten Szene], fortschritt (0…1 der
  Spur), punkt_index, punkt_frac, video_anteil, padding`. Kamera aus `rzMlCamRead` (wie die Keyframes). Zoom gilt für
  `viewport_css`. `step` legt `window.__rzStepStand` ab. Bridge `Api.kamera_export(projekt_id, ziel, vorschau_w, vorschau_h)`
  (Größe, fps, Dauern aus dem Projekt; Ziel leer → `APP_SUPPORT/kamera_export/`), CLI `scripts/kamera_export.py` (`--liste`, `<ID>`, `--rzproj paket.rzproj` = Paket in frischen Temp-App-Ordner einspielen, im Paket aktives Projekt per Name finden, JSON neben das Paket). Test
  `test_kamera_export` (Gegenprobe Bildzahl + Bild 0/Mitte/Ende = Video).
- **Kachel-Weiche: Warteschlange 128 (25.10.2026).** `app.py _ensure_media_server` baut `_RzMediaServer`
  (`ThreadingHTTPServer` mit `request_queue_size = 128`, socketserver-Vorgabe 5). Prüfstand: 300 gleichzeitige Verbindungen
  → 255 statt 22 abgewiesen. `util.js` Kachel-Fehler: eigene Weiche (127.0.0.1/localhost) ohne HTTP-Status = abgebrochene
  Verbindung → nur Protokoll; Ausfälle dahinter meldet die Weiche mit 502 → Hinweis wie bisher. Test
  `test_kachelweiche_warteschlange`.
- **Vorankündigungs-Punkte hinter Bergen (25.10.2026).** `_vorankuendigung` (HTML `.hl-punkt` über der Karte) multipliziert
  die Deckkraft mit `rzSignSicht`, unter 0,01 kein Punkt. Test `test_schild_sicht` E.
- **Projekt-Paket mit `.gpx.gz`-Tour (25.10.2026).** `app.py _paket_gpx(name, roh)`: entpackt gzip-Bytes (`1f 8b`) aus
  `track.gpx` bzw. `tracks/NN.gpx` und nimmt `.gz` aus dem Dateinamen. Der Export packt weiter die Rohbytes (sonst änderte
  sich die Cloud-Prüfsumme jeder `.gz`-Tour). Test `test_projekt_export_import` Teil 7.
- **Glow-Maß (25.10.2026).** `util.js rzGlowMass(lw, gs)` → `{breite, blur, deck}` (Rand `aus = 2 + 1,6·gs` px, Blur 0,9·aus, Deckkraft 0,3…0,75), `rzGlowAusdruck` für Feature-Ausdrücke (Schwarm); Spiegel `core/animator.py _glow_mass` (klassischer Render 2D/3D, mtrack, Schwarm). Ersetzt `lw·(2 + 0,21·gs)` mit `line-blur = gs` — der Glow war auf Luftbildern unsichtbar.
- **Laufpunkt am Boden über WebGL (25.10.2026).** `dotSetzen` setzt neben der GeoJSON-Quelle `anim-dot` die Ebene
  `anim-dot-gl` (`rz-punkt3d`, wie „Flug in der Luft“) direkt: `_bodenPunktSetzen(pos, brg, sk, puls)` mit dem Bild aus
  `_dotLuft` (Leuchtpunkt: `_leuchtBodenBild` mit Lichtfleck, Glow, Kern, Atmen in Zehntelstufen). Die GeoJSON-Ebenen
  `anim-dot-*` bleiben (Aufbau, Eigenschaften, Prüfstände), sind aber `visibility: none`. Grund: `setData` geht durch einen
  Karten-Worker, der beim schnellen Kameraflug mit Kacheln beschäftigt ist — der Pfeil lag Sekunden hinter der Linie
  (Marc, MacBook-Aufnahme). Reihenfolge: `_rzRaiseOverlayLayers` sieht eigene Ebenen nicht (`getStyle()` serialisiert
  sie nicht) → `_bodenPunktHeben` setzt `anim-dot-gl` in die Laufpunkt-Schicht (unter `et-edit-`); tiefer würde MapLibre
  bei 3D-Gelände alles darüber aufs Gelände legen und den Punkt verdecken. Nicht bei Mapbox; `window.__rzDotGeoJson = true`
  (vor dem Laden) erzwingt den alten Weg für Vergleiche. Prüfstand `window.__rzBodenPunkt()`, Test `test_laufpfeil_folgt`.
- **Leuchtpunkt** `marker_dot_style = "leucht"` (24.10.2026): drei Kreis-Ebenen `anim-dot-licht` (Lichtfleck,
  36·gr), `anim-dot-glow` (15·gr, blur 0,8), `anim-dot-core` (5·gr, #fff4e0, Rand = Linienfarbe). Atmen: `_dotPuls(f)`
  liest die Videozeit `window.__rzVideoSek` (gesetzt in `scrubPreview` und in der Wiedergabe-Schleife über
  `_sgZeitAusAnker`, also im Render dieselbe Zeit) — steht `f` länger als 0,8 s (Toleranz 0,02), blendet der Puls in 0,6 s
  ein, Takt 1,6 s; Feature-Eigenschaft `puls` treibt Radius/Deckkraft. Prüfstand `window.__rzDotPuls(f)`. Schweif beim
  Leuchtpunkt im Bildmaß: `pct · 40 px` in Meter je Pixel des aktuellen Zooms umgerechnet.
- **Linien-Look „leuchtspur“**: `LINIEN_LOOKS.leuchtspur` mit `halo/kern = 0` (Lichthof und Kern bleiben aus,
  `applyLinienLook` prüft das) und `vorwahl` = Element-IDs → Werte, die der Panel-Handler einmal setzt
  (Leuchtpunkt, Schweif 6, Kontur 1,5 / #10302c). `currentKonturBreite()` nullt die Kontur nur noch bei Looks mit Halo.
- Nicht übernommen (bewusst): Track als 3D-Band (später, wenn überhaupt — Marc), eigene Kachel-Stufenlogik (macht
  MapLibre), Wolken, Foto-Look.


## Video-Assistent mit acht Reitern wie die Web-Version (26.10.2026; seit 16.11.2026 fünf Reiter, siehe unten)

Marc: „baue den Assistenten so, wie es im Web ist … auch mit den Erklärvideos“. Das Schnell-Video bleibt unverändert.

- `ui/js/schnellvideo.js` (`ASS`-Zweig von `rzSchnellVideo`): `vaRumpf()` hat acht `<section data-va="1…8">` — Route ·
  Kamera · Karte · Linie · Titel · Fotos · Infos · Video. Kopf `#va-kopf` = Reiterleiste `.va-reiter` (`data-va-geh`),
  Start bei 2 (wie die Web-Version nach dem Laden); „Weiter: {Name}“ (`va.w.s8_weiter`), kein Zurück-Knopf. Jede Seite
  schreibt live (`vaLive`), auch Seite 1. Prüfstand `window.__rzVaSeite(n)` mit den neuen Nummern.
- Bedienelemente behalten die IDs des Schnell-Videos (`data-sv-gruppe`, `#sv-titel`, `#sv-zahlen` …), die Logik dahinter
  ist dieselbe. Neu nur im Assistenten: `w.hoehe`, `w.lp`/`w.lpFz`, `w.ls` (nur eigene Linien-Wahl über dem Look),
  `w.beschr` (nur eigene Wahl), `w.gelaende`, `w.ghost` (null = wie Look/Projekt).
- `vaPatch(o)` (in `uebernehmen`, vor `nurAblauf`) legt sie über `animatorPatch()`: Mitfliegen „Nah“ verschiebt die
  Zoom-Keyframes der Fahrt (Anker 0…1, `value_offset > −0,1`) um +1 (wie `web_kamera`/`_fahrt_zoom_versetzen` im Web);
  „Hoch“ = Flugstil `reiseflughoehe` (in `kamOptSetzen`), sonst `begleiter`. `show_*_labels` aus `beschrStand(k)`
  (ohne Wahl: Look ≠ „natuerlich“). Laufpunkt → `marker_dot_show/style`; Linie → `line_color/line_width/line_style/
  kontur_breite/shadow_strength/glow_strength`; Vorab-Strecke → `ghost_track_enabled`.
- Folgen (genordet): `vaFolgenHoehe()` nach dem Schreiben setzt `#anim-zoom` = Basis + {nah 1,2 · mittel 0 · hoch −0,8};
  die Basis wird nur neu gelesen, wenn dort nicht mehr der eigene Wert steht (sonst wanderte „Hoch“ bei jedem Schreiben).
  Seit v0.9.887 rechnet `vaFolgenSoll()`; der Wert geht als `static_zoom` gleich im Patch mit (ein zweites Schreiben stellte
  sonst den alten zurück), beim erneuten Öffnen wird der Zuschlag aus `va_wahl.letzte.hoehe` erst abgezogen.
- `animatorPatch`: `va.orig` wird NACH `rzLooks.anwenden` festgehalten (v0.9.887) — der Kartenstil färbt die Einblendungen um,
  sonst galt die Farbe beim nächsten Schreiben als von Hand geändert. Test: `test_videoassistent_kreuz`.
- Fotohalte und Länge (v0.9.887): `laengerS()` = selbst gewählte Fotos + `sofortHaltS()` (Sofortbilder mit Halt: Halte über der
  halben Fahrzeit) + Mehrzeit von „Lang“. `stopp_kamera: false` erst NACH dem Setzen der Halte. Test: `test_videoassistent_fotokreuz`.
- Live-Schreiben bei Klicks hängt an `composedPath()`, nicht an `closest()`: der erste Handler zeichnet die Fotokacheln neu, das
  angeklickte Element ist dann nicht mehr im Fenster (v0.9.887).
- „Wie die Karte“: `LS_GRUND` (Stand beim Öffnen, sonst Neuprojekt-Werte) für alles, was der Kartenstil nicht mitbringt;
  `vaLookLinie()` legt die Linie der Stil-Vorlage (`w.stilAnimator`) über die des Kartenstils.
- Vorlage folgt der Karte: `LOOK_VORLAGE` (wie `studio.js` im Web). `#sv-vorlagen` bleibt versteckt für die Logik.
- „?“: `hilfeKnopf(k)`/`hilfeBox(k)` in `feldKopf`/`schalter` (5./4. Parameter); Klick (Capture auf dem Rumpf) füllt die
  Klappe mit `va.w.hilfe_<k>` und den Clips aus `HILFE_CLIPS` → `ui/media/hilfe/*.mp4` (aus `gps-studio-web/assets/hilfe/clips`,
  480×270, H.264, ohne Ton). Texte der Web-Version liegen unter `va.w.*` in `i18n/*.json`.
- „Video erstellen …“ (`#va-erstellen`): `uebernehmen("fertig")`, dann `window.__rzExportDialogOeffnen()`, sobald `#anim-render` frei ist.
- Eigene Vorlagen speichern zusätzlich `hoehe, laufpunkt, linie, beschriftung, gelaende, ghost` (`app.py
  videostil_vorlage_speichern` → `erlaubt`).
- Nur einer zugleich: `svSchonOffen()` = `_svStartet` (vom Aufruf bis der Dialog steht und in `los()` bis das Projekt
  angelegt ist) oder `#va-fenster` / `.sv-dialog` im offenen Modal. Zweiter Aufruf → Hinweis, kein zweites Projekt.
- Musik: `w.musikAn` startet immer aus (Schnell-Video und Assistent); ein Stück wählen schaltet sie ein.
- Tests: `test_videoassistent_ui` (Reiter, „?“, Höhe, Karte, Linie, Fotoart, Doppelstart, Musik aus, übernehmen/⌘Z/Abbrechen),
  `_kamera`, `_geschichte`, `_medien`, `_halte`, `_vorschau`, `_vorlagen` auf die neuen Reiter umgestellt.

## Bergnamen im Gelände (01.11.2026)

- `ui/js/bergnamen.js` → `window.rzBergnamen.erstellen(map, { einstellungen, zeit })`: DOM-Ebene `.rz-bergnamen` im
  Kartencontainer (Bildschirmfoto-Render nimmt sie mit). Quelle: vorhandene OpenFreeMap-Vektorquelle des Stils
  (`openmaptiles`) oder eigene `rz-berge` (Attribution „© OpenMapTiles © OpenStreetMap“); die unsichtbare Kreis-Ebene
  `rz-berge-laden` (source-layer `mountain_peak`, ab z7) lädt die Kacheln. Kandidaten über `querySourceFeatures`
  (Klasse peak/volcano, `name:<sprache>` vor `name`), neu gelesen nach `sourcedata` bzw. alle 1,5 s.
- Je Bild (`map.on("render")`): Lage über `rzProjektGezeichnet`, Kamera über `rzMlCamRead` → MercatorCoordinate,
  hinter der Kamera aus, Verdeckung = Strahl Kamera→Gipfel in 14 Schritten gegen `queryTerrainElevation` (+12 m),
  Rang = Höhe/1000 + Nähe (40 km) + Bonus für schon Sichtbare (Hysterese), höchstens 4 quer / 2 hoch, Kollisionsboxen mit
  1,6 % H Luft. Größe 1,9–3,2 % H (hoch 1,9–2,6) nach Entfernung × Regler; Höhe Manrope 1,3/1,45 % H, ohne Tausenderpunkt.
  Ein 0,35 s / Aus 0,3 s, dt aus der Videozeit (`_bnZeit`, gesetzt in `_ovTimingAt`), sonst echte Zeit.
- Grundkarten-Ebenen mit `source-layer: mountain_peak` werden ausgeblendet, solange die Bergnamen an sind.
- Einstellungen (Animator und Tour-Map, dasselbe Modul): `bergnamen_an/_schrift/_groesse/_farbe/_schatten`. Die Vorgaben
  (DEFAULT_SETTINGS) stehen auf an — weil `settings.json` mit den Vorgaben gemischt wird, liest `_bnAn()` „an“ nur aus dem
  Projekt: fehlt der Schlüssel in einem gespeicherten Projekt → aus; schwebend (ohne id) → an. Kurz-Nennung nimmt
  `openfreemap` dazu. Assistent: Schalter `#va-bergnamen` (Reiter Karte) → `vaPatch` `bergnamen_an`.
- Schriften `ui/fonts/CormorantGaramond-var.ttf`, `Manrope-var.ttf` (OFL), `@font-face` mit `font-display: block`,
  vorab geladen; Credits im Über-Dialog. Test `test_bergnamen` (Masca, Luftbild + Gelände: 4 Namen, Cormorant, kein
  Kasten; aus/an; altes Projekt ohne Schlüssel aus).
- **Baustein b:** `sign_draw.js rzDrawHlEditorial` (Stil `hl_editorial` in `RZ_HL_STILE`, `_istHlStil`, Auswahl
  `#anim-hl-stil`): Kreis 1,36 u, Ring `o.color`, Symbol `RZ_HL_ICONS[o.icon]`, Linie 1,25 u, Text rechts (Zeile 1 klein mit
  Laufweite 0,04 u, Rest groß), Halo statt Kasten; Schrift `o.font` (Standard `manrope`), `fontStack` kennt `cormorant`/
  `manrope`. Assistent: `w.hlStil = "hl_editorial"`, `w.hlFarbe = "#ff896b"` → `highlights_stil/_farbe`; Orte über
  `__rzOrteSchild(v, {stil: "hl_editorial"})` (Pass = Symbol „hoechster“, Ort = „wegpunkte“). Gipfeltitel: beim Start
  `ort_am_punkt(höchster Punkt, 50 m, nur_gipfel)` → `w.gipfel` → Einblendung „titel“ mit `schrift: "cormorant",
  schrift_fest: true`, Zeit `strecke` [bei − 0,3 s, bei + 2,5 s]; `container.js normalisieren` behält `schrift_fest`,
  `looks.js containerImLook` überschreibt die Schrift dann nicht.
- **Intro/Schluss 0 s und eigene** (`VA_INTRO/VA_HOLD` mit `keins`/`eigen`, `introS/holdS` 0–30 s): `kamerafahrt` lässt
  bei Intro 0 die Überblickspunkte weg, bei Schluss 0 die Rückfahrt.
- **Baustein c — Direkt-Editor** (animator/module.js nach `_ctZiehenBinden`, `ui/js/einrasten.js`): Zeilen haben optional
  `dx/dy` (% des Bildes, `container.js zeileNorm`), gezeichnet als `transform: translate(dx cqw, dy cqh)` (`_ctMitVersatz`).
  Gewählte Einblendung (`.ct-aktiv`): `_ctWerkzeugSetzen` (Leiste `.ct-werkzeug` in der Overlay-Ebene, auf 1/k
  zurückskaliert — k = `_ctEbeneK`, Vorschau-Verkleinerung; Maße daher `offset…/k`) + `.ct-ecke` (`_ctGroesseZiehen` →
  `schriftgroesse`). Klick auf eine Zeile ohne Ziehen → `_ctZeileAktiv` (`.ct-z-aktiv`); Ziehen an der gewählten Zeile →
  `_ctZeileZiehen`, sonst ganze Einblendung (wie bisher, jetzt mit Einrasten). `rzEinrasten.rechnen` (Kanten/Mitten,
  Bildmitte, gleiche Abstände, Schwelle 6 px) und `zeichnen` (`.rz-hilfslinie`, ⌘ = frei); Ziele = sichtbare `.ct`/`.ct-z`
  ohne das gezogene (`_ctZiele`). Doppelklick auf Textzeile ohne `{platzhalter}` → `_ctTippen` (contenteditable
  plaintext-only, Enter/Esc/Blur). `_ctEditorOeffnen` → `_ctSichtbarMachen` (Scrubber in das erste Zeitfenster).
  Stil `editorial` in `container.js STILE` (mit `schrift_fest`), Assistent `w.editorialEinbl` → `einblendungen()`
  (nicht Logo/Nord/Übersicht/Bild im Bild). Test `test_direkteditor` (WebKit, echte Maus).
- Später: perspektivisch aufs Gelände, Laufpunkt „Ring“ (d).

## Video-Assistent ersetzt das Schnell-Video (01.11.2026, v0.9.851)

Marc: „Schnellvideo und Videoassistent zusammenlegen, das ist doppeltgemoppelt … das Video ist quasi gleich fertig, man
kann es verfeinern und dann direkt rendern oder als Projekt übernehmen“ — Vorbild Web-Version, am Desktop mehr Möglichkeiten.

- **Ein Einstieg:** `#anim-schnellvideo`, `[data-schnellvideo]` (Archiv-Detailspalte), der Rechtsklick-Eintrag, „⚡ Schnell-Video“
  auf der Tour-Seite, `ia.w_schnellvideo` (Import-Assistent) und der Eintrag in `fragen.js` sind weg; alle führen zum
  Assistenten. Archiv/Tour-Seite/Import-Assistent/Rechtsklick nutzen `window.rzVideoAssistentStarten(oeffnen)`
  (schnellvideo.js): Animator öffnen, auf die neue Fassung von `__rzVideoAssistent` warten, starten (vorher dreimal kopiert).
  Einfache Ansicht: Aktion `schnell` klickt `#anim-videoassistent`. Suche: Synonymgruppe `assistent,…,schnellvideo` in `frag.synonyme`.
- **Der Dialog bleibt im Code:** `rzSchnellVideo(pfad, opts)` ohne `assistent` ist weiter der Weg der Kommandozeile
  (`core/cli.py`) und der Web-Version (`studio.js`, `webapi.py`); Prüfstand `window.__rzSchnellVideoAusAnimator()` öffnet ihn
  wie früher der Knopf (Tests). Die Vorlagen Weite/Tagebuch/Puls leben dort intern weiter (Look-Zuordnung), sichtbar nirgends.
- **Vorläufiges Projekt:** `_schnellStart` (animator/module.js) merkt `vorlaeufig`, wenn die offene Tour noch schwebend war
  (kein `id`), bevor `rzAktivesProjektSichern` festschreibt; `opts.projekt.vorlaeufig` → `VORL` in schnellvideo.js.
  Start: `projekt_herkunft_setzen(id, "assistent")` (app.py) → `core/projekte.alle_projekte` zählt es zu „Automatisch
  angelegt“ (wie `schnellvideo`). „Ins Projekt übernehmen“: `uebernehmen("fertig")` gibt `true` zurück, dann
  `projekt_herkunft_setzen(id, null)`. „Abbrechen“/✕ (`vaAbbrechen`): KEIN Zurückschreiben (das Zurücksetzen speicherte
  abgeleitete Farben und schrieb das Projekt sofort wieder fest), sondern `vaVorlaeufigWeg()` = `rzProjektLoslassen(id, 15000)`
  (util.js: Kennung "", schwebend, offene Patches verworfen, **Festschreib-Sperre** `_festschreibenGesperrt` für Kennung ""
  in `_projectFlushNow`/`_projectRootFlushNow`) + `projekt_loeschen` + `loadGlobalGpx(pfad)`, 3 s danach
  `rzFestschreibenFrei()`. `vaEnde` beendet laufendes Live-Schreiben (`imAnimator()`), sonst landete der Highlight-Abgleich
  in der frisch geladenen Tour. „Video erstellen …“ ohne Übernehmen lässt die Herkunft stehen.
- **Fußleiste:** `#sv-uebernehmen` („Ins Projekt übernehmen“, `va.ins_projekt`) und `#va-erstellen` auf jedem Reiter
  sichtbar; `#va-weiter` ist kein Hauptknopf mehr (CTA = „Video erstellen …“).
- **Kamera-Reiter:** `#va-k-fahrt` (nur bei Mitfliegen) mit vier `[data-va-flug]`-Karten (`VA_FLUGSTILE` = begleiter, falke,
  orbit, karussell — Marc: „zu viele Kamerapositionen … nur ein Video“; Web-Version: von zehn sind nur wenige klar
  verschieden), je Clip `media/kamera/flug_<stil>.mp4` (Klasse `va-clip-hover`, spielt nur unter der Maus) und 3–4 Stichpunkte
  `.va-flug-punkte` (`VA_FLUG_PUNKTE`, i18n `va.flug.<stil>_<n>`). Ein gemerkter anderer Stil wird im Assistenten Begleiter;
  die Kommandozeile kennt weiter alle zehn. `kamOptSetzen` setzt `w.flugFahrt` = Reiseflughöhe bei Begleiter + „Hoch“ (wie
  im Web), sonst `w.flug`; `flugstil()` und `kamerafahrt` nehmen `flugFahrt`. `vaPatch` verschiebt die Fahrt-Zoom-Keyframes
  um `VA_HOEHE_FAHRT[w.hoehe]` (Nah +1, Hoch −1; nicht bei Begleiter + Hoch). Länge `animator` („Wie im Animator · N s“)
  nur, wenn `w.animatorS > 0`.
- **Seite 1 = „Format“ statt „Route“** (Marc: Route „ist eh leer“; „mach doch einen Punkt 1, wo die Videolänge angegeben
  wird und das Format und auch Intro und Outro oder Hold“): Format- und Längen-Wahl (unverändert `data-sv-gruppe`) aus dem
  Kamera-Reiter hierher, dazu `[data-va-intro-s]` / `[data-va-hold-s]` (Kurz · Normal · Lang = `VA_INTRO` 1,5/3/6 s,
  `VA_HOLD` 2/4/7 s; Normal = `null` = wie bisher). `w.introS`/`w.holdS` → `introS(w)`/`holdS(w)` statt der Konstanten
  `INTRO_S`/`HOLD_S` überall, wo Länge, Titel (`bis` = Intro), Schlusskarte (`video_ende` = Schluss − `RUECK_S`) und
  `kamerafahrt` (`opt.intro_s`; „kurz stehen“ = min(1,2 s, 0,4 × Intro)) gerechnet werden; gemerkt als `intro_s`/`hold_s`.
  Start bei Seite 1, Zusammenfassung mit eigener Zeile „Format und Länge“ (8 Zeilen), `VA_BEREICH[1] = "format"`.
  `#va-eigene-feld` („Gemerkten Stil anwenden“) steht im Reiter Video vor „Als Vorlage merken“; `eigeneZeichnen` blendet
  es ein, sobald es eigene Vorlagen gibt.
- **Scrubber bleibt** (Marc: „springt zurück … gerade da sehe ich nicht, was ich einstelle“): `vaVorschauStelle` merkt die
  angefahrene Zeit in `vaStelle`; `uebernehmen("live")` liest vorher `__rzTpZeit()` — weicht sie um > 0,1 s davon ab (selbst
  geschoben), geht es danach dorthin zurück statt an die Stelle des Reiters. Test `test_videoassistent_scrubber` (Gegenprobe:
  alter Weg springt 7,95 → 19,5 s).
- **Wie die iPhone-App (01.11.2026):** Reiter Format mit `[data-va-aufl-w]` (`w.qualitaet` 1080/1440/4k, `QUALI_FAKTOR`,
  Kanten gerade gerundet) und `[data-va-fps-w]` (`w.fps` 25/30/60 → `fps` im Patch), Anzeige `#va-ausgabe`; beim Öffnen aus
  dem Projekt (Kante ≥ 2400 = 1440p) gelesen. Reiter Video: `#va-logo-an` / `[data-va-logo-w]` → `einblendungen()` lässt den
  Logo-Container weg bzw. setzt `anker` tl/tc/tr (Übersichtskarte dann `tl`). Seit v0.9.887 entscheidet allein der
  Schalter: `schnellvideo_uebernehmen` fällt ohne Wasserzeichen in den Vorgaben auf `@lockup-white` zurück (vorher flog der
  Logo-Container bei jedem Schreiben raus, weil `DEFAULT_SETTINGS` keinen Schlüssel `watermark` kennt). Reiter Infos: „Wichtige Orte unterwegs“
  (`#va-orte-an`, `#va-orte-text`): beim Start `highlights_vorschlaege(pfad, [], {orte: true})` (Overpass/Ortsdaten-Kacheln,
  dauert), `orteGewaehlt()` = max(2, Länge/8) Orte, Pass vor Stadt vor Dorf (`rang`), ≥ 6 % auseinander, nicht < 4 %/> 96 %,
  nicht ±3 % um ein gewähltes Highlight; `window.__rzOrteSchild(v)` (animator/module.js, neben `_hlOrteRang`) baut das Schild
  wie `_hlUebernehmen` (Stecknadel, `hl_quelle: "orte"`); `schilderJetzt()` hängt sie an (quelle „schnellvideo“, beim nächsten
  Schreiben ersetzt). Gemerkt: `fps, logo_an, logo_lage, orte_an`. Test `test_videoassistent_ios` (Orts-Suche im Test vorgegeben).
- **Infos/Video:** Schalter `#sv-uebersicht` (Übersichtskarte) und `#sv-klick` (Foto-Klick) — die IDs, die `an()`/`werteLesen`
  schon kannten (vorher nur Rückfallwerte im `stand`).
- **Gemerkt:** `werteLesen()` schreibt im Assistenten zusätzlich `va: true, kamera, hoehe`; `uebernehmen("fertig")` gibt
  `letzte` an `schnellvideo_uebernehmen` (vorher `null`). Beim Start übernimmt der Assistent `kamera/hoehe/foto_art` nur aus
  einem Stand mit `va`; `laenge: "eigen"` bleibt erhalten. Vorläufiges Projekt: Format aus dem gemerkten Stand statt aus dem Projekt.
- **Tests:** `test_archiv_videoassistent` (C/D/E: vorläufig, Abbrechen löscht, Übernehmen behält), `test_videoassistent_kamera`
  (zehn Flugstil-Karten), `test_videoassistent_ui` (Fußleiste auf jedem Reiter), `test_export_dialog`, `test_schnellvideo`
  (kein eigener Knopf); Schnell-Video-Tests öffnen den Dialog über `__rzSchnellVideoAusAnimator`.
- **Reiter „Stil“ (Seite 9, angezeigt als zweiter Reiter):** die interne Seitennummer bleibt 9, die Reihenfolge steht in
  `ORDNUNG = [1, 9, 2, 3, 4, 5, 6, 7, 8]` (Reiterleiste, „Weiter“, Zusammenfassung). `VA_STILE` (schnellvideo.js) ist eine
  reine Datenliste: je Vorlage `vorlage` (Fotoart/Laufpunkt-Grundlage), `einbl` (Container-Stil, Titel-/Textschrift, Farbe,
  `schrift_fest`), `hl`/`hlFarbe` (Highlight-Stil), `bergnamen`, `zahlen`, `profil`, `profilFein`, `lp` (Laufpunkt) und
  `animator` (Projekt-Schlüssel wie `linien_look`, `schweif_pct`, Kontur, `line_color`). `vaStilWerte(w, id)` setzt diese
  Werte in `w` und schaltet immer das Logo an; `vaPatch` legt `w.stilAnimator` vor die eigenen Einzelwerte, damit spätere
  Änderungen in den anderen Reitern gewinnen. Neue Vorlagen = neuer Eintrag in `VA_STILE` + `va.stil_<id>`/`va.stil_<id>_k`
  in de/en/es. Gemerkt als `stil_id`. Feines Höhenprofil: Container-Zeile `diagramm` mit `fuellung: false` (nur Linie).
  Test: `test_videoassistent_ios` Teil E.

### Änderungen von Hand an Einblendungen überleben den Assistenten (16.11.2026, v0.9.864)

Der Assistent schreibt live (`uebernehmen("live")`) und baute dabei `container` jedes Mal neu aus der Vorlage
(`einblendungen(w)`) — Texte, Lage, eigene und gelöschte Einblendungen von Hand waren beim nächsten Klick weg.

- **Herkunft:** `einblendungen(w)` (schnellvideo.js) normalisiert jede Einblendung und stempelt `va = {key, orig}`:
  `key` = `vorlage` (+ `@lp` am Laufpunkt) + `#n` (n-te dieser Vorlage), `orig` = Stand beim Anlegen ohne Kennungen
  (`vaRein`). Die eigentliche Erzeugung heißt jetzt `einblendungenRoh(w)`.
- **Mischen:** `vaContainerMischen(neu, alt, weg)` (Test: `window.rzVaMischen`) läuft in `uebernehmen` vor dem Schreiben,
  `alt` = aktuelle Liste (`__rzContainer.liste()` im Animator, sonst `getActiveProject().animator.container`).
  Je Feld (und je Zeile/Zeilenfeld, wenn die Zeilenzahl gleich blieb): hat der Assistent es geändert (`neu ≠ orig`) →
  seins; sonst hat der Nutzer es geändert (`alt ≠ orig`) → seins; sonst neu. Kennungen der bestehenden Einblendung bleiben.
- **Eigene:** `eigen: true` (Animator: „＋ Neue Einblendung“, Duplizieren — die Kopie verliert `va`) → bleiben immer.
- **Gelöscht:** `_ctLoeschen` (module.js) merkt `{key, orig}` in `animator.container_va_weg`; der Assistent lässt sie weg,
  bis die neu erzeugte Fassung von `orig` abweicht; erzeugt er den Schlüssel gar nicht mehr (abgeschaltet), verfällt der Eintrag.
- `container.normalisieren` behält `va` (Tiefkopie) und `eigen`. Ältere Einblendungen ohne `va`/`eigen` ersetzt der
  Assistent wie bisher.
- Tests: `tests/test_videoassistent_hand_bleibt.py` (Gegenprobe ohne Mischen: 7 rot), `test_schnellvideo_nachbau`
  (ignoriert `va`/`eigen`).

### Video-Assistent mit fünf Reitern (16.11.2026, v0.9.864)

Nutzer-Meldung „Less is More“: neun Reiter mit doppelten Fragen (Stil setzt Karte/Linie, die Reiter Karte und Linie fragten
nochmal), Vorlagen-Texte nur per Doppelklick in der Vorschau änderbar, Übersichtsseite am Ende wiederholte alles.

- **Reihenfolge:** `ORDNUNG = [1, 9, 2, 6, 5]` = Format · Stil · Kamera · Fotos · Texte (`NAMEN[5]` = „Texte“),
  `LETZTE = ORDNUNG.at(-1)`. Die Abschnitte 3, 4, 7, 8 gibt es nicht mehr; ihr Inhalt (gleiche IDs, gleiche Logik) steckt in
  9 (Karte + Linie unter `details[data-va-mehr="9"]` „Selbst einstellen“, Linien-Feinheiten in `data-va-mehr="4"`; Musik,
  `#va-eigene-feld`, „Als Vorlage merken“, `.rzstyle`), 5 (Titel + `#va-texte-liste` + `#va-kapitel` + Einblendungen aus 7,
  Logo aus 8) und 6 (`#va-f-text`, `#sv-klick`). Seiten-Init in `zeigen()`: 9 → `vaKarte(); vaLinie(); vaSelbstKurz()`,
  5 → `vaTexte(); vaGeschichte()`. `__rzVaSeite(n)` leitet alte Nummern um (3/4/8 → 9, 7 → 5).
- **Kopf:** `#va-kopf` = Reiterleiste + `.va-kopf-zeile` („Schritt n · Name“ + `#va-alle`). `#va-alle` (localStorage
  `rz_va_alle`) öffnet alle `details.va-mehr`; `mehrAuf(n, titel, ic)` öffnet sie beim Aufbau, wenn er an ist.
- **„Weiter“:** `#va-weiter` wird in `zeigen()` ans Ende des sichtbaren Abschnitts gehängt (`.va-weiter-breit`), wie
  `.knopf.breit` im Web. Die Übersicht (`zusammenfassung`) baut nur noch `vaListe` für „Das hat der Assistent gemacht“ und
  läuft über `vaListeAuffrischen` zu Beginn von `uebernehmen("fertig")`.
- **Texte der Vorlage:** `vaTexteZeilen()` liest Textzeilen aus `__rzContainer.liste()` (nur im Animator mit dem Projekt
  des Assistenten; ohne Platzhalter `{…}`, ohne Titel/Untertitel-Text). Eine Änderung speichert per
  `__rzContainer.speichern(…normalisieren)` (Capture-Zuhörer, läuft vor dem Live-Schreiben) = Hand-Änderung, die
  `vaContainerMischen` behält. Nach jedem Live-Schreiben auf Seite 5 zeichnet `vaTexteListe()` neu (nicht, solange ein Feld den Fokus hat).
  **Kennungen (17.11.2026, Klicktest):** `vaContainerMischen` behält Kennung + Zeilen-Kennungen der bestehenden Einblendung
  auch, wenn nichts von Hand geändert war (`vaKennungenBehalten`) — vorher bekam jede Einblendung bei jedem Live-Schreiben
  neue, und ein Feld, das vor dem Schreiben gezeichnet war, fand seine Einblendung nicht mehr (Änderung still weg). Ein Klick
  in ein Textfeld (auch über sein `<label>`) löst kein Live-Schreiben aus; das Feld trägt zusätzlich `data-va-text-k` =
  `va.key` als Rückfall, nichts gefunden → Warnung im Log.
- **„Wie viel Text“ aufgeteilt:** `w.fotoText` (`aus`/`ortzeit`/`exif` → `stopp_ortzeit`/`stopp_exif` in `schilderJetzt`)
  und `w.kapitelAn` (`kapitelTitel()`); Untertitel = Feld leeren. Vorgabe aus dem alten `w.textMenge`. Gemerkt als
  `foto_text`, `kapitel_an` (+ `text_menge` abgeleitet für ältere Leser); `stilSetzen` liest beides. `app.videostil_vorlage_speichern`
  lässt `foto_text`, `kapitel_an`, `collage` durch (`collage` fehlte vorher).
- **Optik:** `app.css` Block „16.11.2026 … fünf Reiter“ (Kicker, Feldköpfe in Großbuchstaben mit Trennlinie, `.va-unterkopf`,
  `.va-texte-liste`), synchron zu gps-studio-web `studio.css` (`.kicker`, `.feld`, `.knopf.breit`). Die Web-Version hat ihre
  eigenen acht Reiter (Zuständigkeit Web-Chat).
- **Tests:** `test_videoassistent_ui` (fünf Reiter, Selbst einstellen, Unterschriften, Alle Einstellungen),
  `test_videoassistent_texte` (Vorlagen-Texte ändern, bleibt nach Stilwahl), angepasst: `_projekt_wahl`, `_hand_bleibt`,
  `_vorlagen`, `test_drohne`.

**Fenster beim Start maximiert (16.11.2026, v0.9.864):** Einstellung `start_maximiert` (Einstellungen → Allgemein,
`#md-start-maxi`); `app._start_maximiert(settings)` = eigene Wahl, sonst Windows an / Mac aus. Windows/Linux:
`maximized=` in `create_kwargs`; Mac: `_maximize_native_window` auch bei gemerkter Geometrie. Test: `tests/test_start_maximiert.py`.

## Universelle Einblendungen und zehn Videovorlagen (01.11.2026, v0.9.851)

**Ziel:** Jede Gestaltung aus den Entwürfen soll mit dem Editor nachbaubar sein; die zehn Vorlagen sind deshalb reine
Daten aus normalen Einblendungen.

- **Modell (`ui/js/container.js`):** Einblendung + `drehung`, `form` (rechteck/schraeg/pfeil), `kante`/`kante_b`/`kante_farbe`,
  `hg_verlauf`/`hg_farbe2`/`hg_deckkraft2`, `unschaerfe_st`, `trenner`/`trenner_farbe`/`trenner_deckkraft`, `verteilen`,
  `klebestreifen`, `gewicht`, `sperrung`, `kursiv`, `lage` (bild/laufpunkt), `fuehrung`/`fuehrung_farbe`, `ausweichen`,
  `lage_fest` (nicht stapeln), `look_fest` (Karten-Look färbt nicht um, `looks.js containerImLook`); Beschriftung + `nach`/`unten`.
  Zeile: neue Typen `linie` (b/h), `fortschritt` (b/h/punkt/enden/grund), `ring` (d/dicke/text/grund); für alle Typen
  `farbe`, `schrift`, `gewicht`, `kursiv`, `sperrung`, `versal`, `kontur`, `senkrecht`, `hg_farbe`+`hg_deckkraft`+`form`+`innen`,
  `gr` (0,05–8), `zh`, `ausr`; Wert-Zeile `ersatz` (Feld, wenn das eigene fehlt). Blenden `hoch`, `links`, `maske`
  (`overlay_boxen.js mischen` liefert `bewegung`/`weg`, `setzen` schreibt `--rz-ov-hoch/-links/-maske`, `_ctLageCss` übersetzt).
- **Zeichnen (`modules/animator/ui/module.js`):** `_ctLageCss` (Laufpunkt über `--lp-x/--lp-y/--lp-sx/--lp-sy/--lp-ax/--lp-ay`,
  Drehung, bewegte Blenden, Masken-`clip-path`), `_ctKarteCss` (Verlauf, Form-`clip-path`, Kante, Schriftschnitt, Trenner),
  `_ctZeilenStil` (Gestaltung je Zeile, mit dx/dy), `_ctFortschrittAt` + `_ctLaufpunktAt` je Bild aus `_ctDiagrammeAt` und
  bei `map.on("render")`; Laufpunkt-Position aus `window.__rzDotZuletzt.c`, Projektion `rzProjektGezeichnet`, Sicht `rzSignSicht`,
  Seite nach Kosten (Bildrand × 50 + Überdeckung anderer Einblendungen < 20 % der Bildfläche); Führungslinie in
  `svg.ct-lp-linien`. `_ctStapeln` überspringt `lage_fest`/Laufpunkt. Neues Live-Feld `pct_done`. CSS im Abschnitt
  CONTAINER-CSS (module.css), damit der Web-Export es mitnimmt. Verlauf `links` (`.vl-links`, Hintergrund der Ebene).
- **Editor:** Gruppe „Form und Akzent“, Lage „Hängt am“, `_ctZeileGestaltungHtml` je Zeile (leer = wie die Einblendung,
  ↺ `data-za="zurueck:<k>"`), neue Zeilenarten im „Zeile hinzufügen“.
- **Vorlagen (`ui/js/videovorlagen.js`):** `rzVideoVorlagen.LISTE` (id, Nr., Name, Palette) und `bauen(id, ctx)` →
  `{ container, verlauf, animator, palette }`; Maße aus der Referenz 1600 × 900 über die kurze Bildseite umgerechnet
  (`X/Y/F`), drei Phasen als Zeiträume (`video_start` 0…max(Intro, 3 s), danach bis `video_ende` max(2,5, Halten − 1),
  Abschluss ab dort). Bausteine `kopf`, `titelBlock`, `werte`, `profil`, `mini`, `ort`, `fortschritt`; `vorlage`-Namen
  (titel, live, schluss, schluss_werte, hoehe, uebersicht, laufpunkt, flaeche, deko, ring, kopf, logo) sind die Schalter
  des Assistenten. Hochformat: Werte untereinander.
- **Animator:** `#ct-vv` (Vorlagen + eigene), `_ctVvAnwenden` → `_animBlockAnwenden` = `_animUndoCtrl.applyState` (ein
  ⌘Z-Schritt, die gebundenen Regler schieben keine eigenen Schritte dazwischen); eigene Vorlagen `#ct-vv-merken` +
  `#ct-vv-name` → API `videovorlage_eigen_speichern/_loeschen`, `videovorlagen_eigen` (Einstellung `videovorlagen_eigen`,
  max. 40; `titel_alt` wird beim Anwenden durch den Titel der Tour ersetzt).
- **Assistent (`schnellvideo.js`):** `VA_STILE` = zehn `VV(...)` + `klassisch` + eigene (`vaEigeneVideovorlagen`,
  Schlüssel `eigen:<id>`), `vaStilWerte` setzt `w.vv`/`w.vvEigen`/`w.vvVerlauf`/`w.stilAnimator`; `einblendungen` →
  `vvEinblendungen` (filtert nach Titel/Zahlen/Profil/Schluss) + `zusatzEinblendungen` (Kapitel-, Gipfeltitel, Bild im Bild).
  `w.kicker` = Ort der Tour. Einheiten `VA_EINHEITEN` (metrisch/imperial/nautisch → `einheit_strecke`, `einheit_hoehe`,
  `tempo_als`), gemerkt als `einheiten`.
- **Tests:** `test_videovorlagen` (alle zehn: Anlegen, Farben, drei Phasen, Merkmal je Vorlage, Laufpunkt-Schild,
  ⌘Z, eigene Vorlage, Editor; `RZ_VV_BILDER=<ordner>` speichert Standbilder), `test_videoassistent_ios` E/F.
- **Als Datei (02.11.2026):** `.rzstyle` exportieren/einlesen (`ui/js/rzstyle.js`, `core/rzstyle.py`), siehe Abschnitt
  „rzstyle file format“. Eigene Vorlagen merken seit dann auch ihr Format (`daten.format`).

## Klicktest-Funde 26.10.2026: Tooltips im Assistenten, Zeitleiste „nur was man braucht“, Fotostopp-Zuordnung

- **Assistent ohne Fließtext:** `kopf(h, sub)` setzt den Untertitel als `rz-q` (Tooltip über util.js, `data-tip`) an die
  Überschrift; `schalter(…, text)` ebenso; Karten tragen ihren Text nur noch als `title`. `hilfeKnopf(k)` ist ein `rz-q`
  mit `va.w.hilfe_<k>` als Tooltip, der Klick klappt nur die Clips auf (`hilfeBox` nur bei `HILFE_CLIPS[k]`). Wechselnde
  Hinweise (`#va-t-erkl`, `#sv-fotos-info`, `#va-h-lead`, `#va-g-lead`, `#va-g-kapitel`) schreibt der Code weiter in
  versteckte Felder; `vaTipSpiegel` (MutationObserver) setzt sie als `data-tip` an das passende „?“.
- **Format beim Öffnen:** `ASS` liest `rzReadModuleSettings("animator")` width/height → `w.format`, `w.qualitaet`.
- **Zeitleiste:** `ui/js/timeline.js` `_platzSchaffen(vorrang)` — passt die Zeitleiste nicht in `_TL_ANTEIL_MAX` (60 %),
  klappt sie vorübergehend zu: `tl-kf-autozu` (Kamera-Detailspuren), dann `_balkenGruppe.autoZuSetzen(true)` für Ton,
  Overlays, Schilder (`autoZu` ≠ gemerktes `offen`). Erst wird wieder aufgeklappt, was passt (Schilder zuerst), dann
  zugeklappt, bis es passt; `_tlVorrang` (= `g.box` bzw. „kf“) bleibt offen. `_platzPlanen()` (60 ms gesammelt) nach jeder
  Spur-Änderung → `_tlSSetzen` → `_platzSchaffen` vor `_tlSKappen`. Klick auf eine auto-zugeklappte Gruppe / ▸ am Cluster
  öffnet ohne zu merken. Test: `test_zeitleiste_platz`.
- **Fotostopp-Zuordnung:** Halte der Tempo-Kurve zeigen per `ref: "fs:<Listenplatz>"` auf ihr Schild. Wurde die Liste
  umsortiert ohne `__rzFotostoppGeaendert` (Highlights abgleichen, ⌘Z, Assistent), zeigten sie auf falsche Schilder —
  `_fsSpurFenster` fand die Fotos nicht, die Vorschau griff am Halt zum falschen Schild. `__rzFotostoppKurvePruefen()` läuft
  bei jeder Aktualisierung der Schilder-Spur (`_sgSpurAktualisieren`) und holt die Kurve neu, wenn `_fotostoppHalte()` nicht
  mehr `_fsKurveStand` entspricht.
- **`_fsNachziehen`** (Fotostopp gezogen): erster Schritt mit der Achsensteigung `anim / (B − A)`, danach Sekante innerhalb
  einer Klammer (Stellen mit Balkenanfang vor/hinter dem Ziel), sonst Mitte; bis 6 Runden, ≤ 0,04 s; Protokoll
  `[sg-spur] nachziehen n: …`. Test: `test_fotostopp_nach_assistent` (Masca, 5 Fotostopps).
- `ui/js/util.js` Undo-Controller meldet `rz-undo` {richtung, label}; `vaBericht` schließt sich beim ⌘Z des Assistenten.
- Übersichtskarte: Linienfarbe wird bei jedem `_uebZeichnen` nachgezogen (`dataset.farbe`).
- Transportleiste: `.tl-akt-rechts` bricht um (`flex-wrap`), statt nach links über Zeit/🔊 zu laufen.
- Zugeklappte Gruppe: Mini-Striche `top = 3 + i·min(4, 12/(n−1))` px, `.ov-mini { overflow: hidden }` (vorher ≥ 2 px je Eintrag →
  bei 52 Schildern über 100 px aus der Zeile).
- `_platzSchaffen(vorrang, wiederAuf)`: wieder aufgeklappt wird nur bei Anlass (Fenster/Spurhöhe, Nutzer klappt); `_platzPlanen`
  (nach Spur-Änderungen) klappt nur zu und meldet `rz-timeline-hoehe` nur bei echter Höhenänderung — vorher öffnete/schloss
  jede Spur-Aktualisierung probehalber und meldete die Höhe jedes Mal.

## Ladesperre und Kamerarichtung ohne Schleifen (01.11.2026, v0.9.851)

- **Ladesperre (`modules/animator/ui/module.js`):** `loadGpxByPath` ruft `_ladeSperreAn("Tour")`; nach 300 ms erscheint
  `#anim-ladesperre` (fixed, fängt Klicks; `keydown` im Capture gesperrt außer ⌘Q/⌘W). Ein 200-ms-Takt prüft
  `_animKarteBereit()` (Stil, Koordinaten, `_fitZoomBase`, keine wartenden Touren/Übergabe), dann `map.loaded()` oder
  4 s → `_ladeSperreAus()`. Wachhund 45 s. `snapshotKeyframe`/`createSingleProperty` verweigern während der Sperre
  (Toast). Prüfstand `window.__rzLadeSperre()`.
- **Ladesperre bis alles geladen (19.12.2026, v0.9.879):** Auch `applyGlobalGpx` ruft `_ladeSperreAn("Öffnen")`, wenn
  ein anderer Pfad als `currentGpx` kommt (Projekt öffnen, Modulwechsel, Sitzung). Freigabe über `_ladeSperreFehlt()`:
  dieselben Bedingungen wie der Render (`__rzAnimBereit`: Stil, Strecke/Einpassen/Route, Touren/Übergabe/Lademodal,
  `tiles`, Schilder, Fahrzeugbilder, Flughöhen, Logbuch) plus `map.loaded()`; erst 0,4 s am Stück fertig gibt frei
  (die 4-s-Obergrenze ist weg). Text je fehlendem Teil (`_ladeSperreText`, `animator.ladesperre.*`). Nach 12 s Knopf
  „Trotzdem loslegen“ (`.anim-ladesperre-los`), Wachhund 45 s bleibt. Nie sichtbar geworden → sofort frei (kein
  Aufblitzen). In der Render-Seite (`window.__rzStepMode`) keine Sperre. Test `tests/test_ladesperre_alles_geladen.py`
  (hält alle `/tile/`-Anfragen im Browser zurück).
- **Videostart im Halt (19.12.2026, v0.9.880):** Projektfeld `video_ab_halt_s` (Sekunden nach Halt-Beginn, `null` = aus).
  Leiste (`ui/js/timeline.js`): `_videoAbHalt` (Anteil 0..0,95 des sichtbaren Halts vom End-Fähnchen bis zum Rand),
  Start-Fähnchen-Drag über `_haltStartVis()` hinaus setzt ihn, `setVideoAb/getVideoAb`, Rückruf `onVideoAbChange(h, fertig)`,
  Fähnchen-Klasse `is-im-halt`, Abdunklung `#tl-trim-shade-left` bis dorthin. Animator: `_videoAbS()` (gekappt auf
  95 % des Halts, nie in der Tour-Map), `_videoAbAnwenden()` (bei Trim-Wiederherstellung, Undo, Dauer-/Halt-/Intro-Änderung).
  Der Render braucht keinen eigenen Pfad: `window.__rzPreviewStep` meldet `totalMs − abMs` und `seek(t)` rechnet
  `t·1000 + abMs` — Bildschleife, Vorläufer, Vorwärmen und Schilder-Bilder laufen alle darüber. `__rzTonPlan` verschiebt
  Klicks/Clips um `abMs` (`_tonPlanFuerVideo`), Musik beginnt mit dem Video. `render_szene_frame` (Einzelbild) rechnet in
  Leisten-Zeit und zieht `abMs` wieder ab. Halt-Feld bis 120 s. Test `tests/test_video_ab_halt.py` (Maus-Drag + drei Renders).
- **Videoende im Halt (v0.9.881):** `video_bis_halt_s` analog (End-Fähnchen über `tf` hinaus, `_videoBisHalt`, `setVideoBis`, `onVideoBisChange`; liegt der Start im Halt, bleibt das Ende dort, mind. 5 % dahinter). `_videoBisS()` (≥ Start + 0,2 s, ≥ Halt − 0,01 s = aus). Probelauf endet bei `_laufEndeMs`; `__rzPreviewStep.totalMs = _laufEndeMs − abMs`; `_tonPlanFuerVideo` kürzt Klicks/Clips auf die Videolänge.
- **Kamerarichtung (`ui/js/util.js kursReihe/kursGlattAn`, Parameter `vektor`):** `_kursKeyframes` mittelt die Fahrtrichtung
  als Einheitsvektoren (gewichtet mit Gauß × Streckenlänge je Punkt) statt als abgewickelten Winkel; Betrag < 15 % der
  Gewichte → vorige Richtung halten; danach wieder abgewickelt. Der Pfeil (`_kursAn`) nutzt weiter den Winkel-Mittelwert.
  Messung Pisa-Motorradtour (221 km, 240 s): max. 72 → 27 °/s, größte Drehung in 4 s 247 → 85°.

## Lesbarkeit der Einblendungen (01.11.2026, v0.9.851)

- Container `textschutz` (`aus|weich|schatten|kontur|beides`, ohne Angabe aus `textschatten` abgeleitet: weich = der
  bisherige Textschatten), `textschutz_st` (0,2–2), `textschutz_farbe` (leer = automatisch nach Helligkeit der Textfarbe).
  `_ctTextschutzCss` baut `text-shadow` (Kontur = 8 Richtungen ohne Weichheit, Schatten = versetzt + weich). Kontur-Zeilen
  (`z.kontur`) bekommen statt Textschatten einen `drop-shadow`-Filter. `looks.js containerImLook` setzt `textschutz`
  passend (helle Looks: aus). Werkzeugleiste „S“: aus ↔ beides.
- Videovorlagen: `box()` setzt `textschutz` beides (0,85) für Text auf der Karte, aus bei eigener Fläche
  (`textschatten:false` oder Deckkraft > 0,5); Laufpunkt-Schilder 1,2.
- Übersichtskarte: noch nicht gefahrener Teil in der Textfarbe (`ct-ueb-bg`). Bergnamen: zusätzlich feiner Rand (4
  Richtungen, 0,11 % H). Laufpunkt-Schilder zählen `.rz-bn` als Hindernis.
- Prüfung: Standbilder aller Vorlagen auf Teide, Potsdam, Pisa-Küste und heller Straßenkarte (Titel + Unterwegs).

## Web-Karte: Tour-Name beim Überfahren, Windows-Pfade (15.11.2026, nach v0.9.862)

- **Dateinamen in der Oberfläche** werden mit `split(/[\\/]/)` statt `split("/")` aus Pfaden geschnitten — unter Windows
  blieb sonst der ganze Pfad stehen (Web-Karte, Animator-Etappen, Assistent, Fotos, Geotagger, GPX-Balken). Ausnahmen mit
  Absicht: Kachel-Schlüssel `z/x` in `sichtausweichen.js`, Laufwerkstext in `fotos.js`.
- **Bestehende Projekte:** `core/tourmap_leaflet.tour_name()` kürzt beim Export einen Namen, der wie ein ganzer Pfad aussieht
  (`C:\…`, UNC, `/…/…`), auf den letzten Teil; `modules/web-karte/ui/module.js` macht dasselbe beim Laden (`wkName`).
  Gewöhnliche Namen mit „/“ („Tag 1/2“) bleiben.
- **Name beim Überfahren** (`rzLinkTrack` im Export): Klickflächen liegen in eigener Leaflet-Ebene `rzHit` (z-Index 450)
  über den Linien, statt beim `mouseover` per `bringToFront()` im SVG umgehängt zu werden (danach fehlte dem Browser das
  `mouseout`, Namen blieben stehen). Der Name ist ein eigener `L.tooltip`, beim Erreichen des Tracks an `e.latlng`
  geöffnet (folgt der Maus nicht mehr), geschlossen bei `mouseout` und beim Verlassen des Kartencontainers.
- Test: `tests/test_webkarte_name_hover.py` (Gegenprobe mit altem Code: 6 rot).
- **Klick auf einen Track** (15.11.2026): Einstellung `link_klick` (`"schild"` Standard | `"sofort"`), Auswahl
  `#wk-link-klick` in der Web-Karte → Brücke `webkarte_export` → `make_leaflet_html` → `D.linkKlick`. Bei „schild“ öffnet
  `rzLinkTrack` ein `L.popup` an `e.latlng` mit `rzPopup()` (wie die Pins); `link_ziel` gilt für den Link im Schild.
  Solange ein Schild offen ist (`popupopen`/`popupclose` → `rzPopOffen`), erscheint beim Überfahren kein zusätzlicher Name.
  Test: `tests/test_webkarte_track_link.py` B/D/F.

## Mehrere Fotos an einer Stelle (15.11.2026, synchron zur iPhone-App)

Vorbild: iPhone-App `RZRender/Sources/RZRender/Fotos.swift` (`gleicheStelle` = 0,015, `jeStelleMax` = 4, `sekJe` 3 s / 2,5 s,
`collage`) und `Einblendungen.swift` (`stoppTeile`, Wechsel 0,25 s). Marc: der Assistent baut die Timeline, die Timeline muss
alles können — darum liegt alles im Foto-Schild.

- **Daten (Foto-Schild):** `weitere: [{imageSrc, text}]` (höchstens 3, zusammen 4), `collage: true` (alle Fotos als ein Bild),
  `stopp_weitere_s` (Standard 2,5). `thumb_quelle` merkt, woraus der gespeicherte Thumb entstand (nur bei Collage).
- **Collage:** `core/collage.py` (Aufbau 2 = 1200×800 nebeneinander, 3 = 60 % links + zwei rechts, 4 = 2×2, Fuge 14 px bei
  1200 px). Bildquelle `rzcollage:[pfad, …]` — `app.sign_image_thumb` erkennt das Präfix (`_collage_thumb`, jedes Foto durch
  `_photo_thumbnail_data_url`, also mit Bearbeitung), schreibt keine Datei. Animator: `_animSignBildQuelle(s)` für Schildbild,
  Fotostopp-Karte und Foto-Pin; Bild-im-Bild-Container nehmen den `rzcollage:`-Pfad direkt (`_ctBildLaden` behandelt ihn als Foto).
  `_animSignHasImg` verwirft ein Bild aus einer anderen Quelle (`_imgQ`), `_animSignThumbAktuell` vergleicht `thumb_quelle` und
  die Bearbeitungsstempel aller Fotos.
- **Halt:** `_fsWerte().sek` = `stopp_s` + Anzahl weiterer × `stopp_weitere_s` (nicht bei Clip/Collage, `_fsNacheinander`).
  `_fsTeile(s, h)` teilt den Halt in Zeitscheiben (auf die echte Halt-Länge gestreckt); `_fotostoppZeigen` zeigt das Foto der
  Scheibe in derselben Karte, Bild + Text blenden je FS_WECHSEL_S (0,25 s) aus/ein; nicht geladenes Foto → erstes bleibt.
  `__rzFotostoppLaden` lädt die weiteren Fotos vor (Render wartet). Kamera, Pin und Tempo-Kurve sehen nur den einen Halt.
- **Editor:** Block `#se-mehr-block` unter dem Bild (Vorschaubilder mit ✕, „Foto dazu“ über `sign_pick_image`, `#se-collage`);
  jede Änderung speichert das Schild ohne `_imgEl` und meldet `__rzFotostoppGeaendert` (Halt-Länge).
- **Assistent:** `app.schnellvideo_fotos` hängt nicht gewählte Kandidaten ≤ 0,015 an das nächste gewählte Foto (`weitere` mit
  `thumb`, `t`), Serienbilder ≤ 4 s neben einem Foto der Stelle zählen nicht. `schnellvideo.js`: `anStelleHaengen` (auch für
  Fotos, die am 4-%-Abstand/Budget scheitern), `stelleFotos` (nach Aufnahmezeit), `stelleFelder` → Schild mit `weitere`;
  `zusatzS`/`mitZusatz` legen die Zeit der weiteren Fotos auf `duration_s` (die Strecke behält ihre Zeit); Halte-Dauer kurz/lang
  skaliert auch `stopp_weitere_s`. Ohne Halt: `w.collage` (Schalter `#va-collage`, gemerkt in `va_wahl`/letzte Wahl) →
  Sofortbild mit `collage`, Bild im Bild mit `rzcollage:`-Pfad. Hinweis `mehrfachZeigen()` (Texte wie iPhone `ux_mehrfach_*`).
  Prüfstand `window.__rzSvPruef`.
- **Schilder-Spur:** Griff „Foto groß“ setzt `stopp_s` ohne den Anteil der weiteren Fotos. `_fsNachziehen` merkt sich die
  gemessene Stelle, die dem Ziel am nächsten kam (`best`): liegt das Ziel in einem Sprung der Zeitachse (Halt eines anderen
  Fotostopps — mit langen Halten häufiger), bleibt der Stopp dort statt nach 6 Runden irgendwo. `test_fotostopp_nach_assistent`
  zieht seither nur so weit, wie bis zum nächsten Stopp Platz ist.
- **Test:** `tests/test_mehrere_fotos_stelle.py` (Collage, Backend-Gruppierung, Assistenten-Auswahl, 8-s-Halt, Fotowechsel im
  Scrubben, Collage-Schild).
- **Nicht synchron (bewusst):** Clips gehören nicht in eine Gruppe (eigener Stopp); Looks „Schild wie unterwegs“/„eigen“
  wechseln die Fotos nicht (nur „Foto groß“). Die Web-Version bekommt es mit dem nächsten Engine-Bau.


## Zeitleiste klappt nichts mehr von selbst zu (18.11.2026, v0.9.865)

`ui/js/timeline.js` `_platzSchaffen`: Gruppen (`#tl-ov`, `#tl-sg`, `#tl-ton`) werden nie mehr automatisch zugeklappt
(früher automatisch zu → wieder auf). Nur die Kamera-Detailspuren (`tl-kf-autozu`) dürfen aus Platzgründen zu — nicht,
wenn `_tlKfSelbst` (Klapp-Pfeil am Cluster vom Nutzer geöffnet; `_kleinSetzend` unterscheidet Nutzer-Klick vom Aufbau).
Zu hoch → `_tlRollen` lässt nacheinander die höchsten Gruppen in sich rollen (Kopfzeile bleibt). Test:
`test_zeitleiste_platz` (C: Gruppen nie auto zu, Kamera-Spuren auf → Gruppen bleiben offen; Gegenprobe alter Code rot).

## Stille Bilder im Video-Render (18.11.2026, v0.9.865)

`core/szene.py` Bildschleife: `_STILL_JS` in der Render-Seite — MutationObserver auf `document.body`, gezählt wird nur,
was in `#anim-viewport` sichtbar ist und den Wert wirklich ändert; Fingerabdruck des Kartenbilds (128×72, FNV) im
MapLibre-`render`-Ereignis (ohne preserveDrawingBuffer ist der Puffer nur dort gültig); andere sichtbare canvas/video oder
laufende CSS-Animationen = „nicht still“. Still → `shot = _still_ref` statt `_grab_frame`; jedes `STILL_PRUEF` (15). Bild
echt greifen und vergleichen, Abweichung → `_still_ok = False` für den Render (Warnung im Log). Nicht bei Einzelbildern
(`nur_bilder`) und Kamera-Export. Erst ab `STILL_MIN_PIXEL` (2560×1440): Messung im Kommentar. `RZ_STILL=0` aus,
`RZ_STILL_DIAG=1` protokolliert je Bild, was sich geändert hat. Log-Zeile „N stille Bilder gedoppelt“, `LETZTE_ZEITEN["still"]`.
Test: `tests/test_stille_bilder.py` (`RZ_STILL_GROESSE=3840x2160` für die Messung).
Gefunden dabei: `ui/js/bergnamen.js` Blende — `op = ziel = 1` lief in den Ausblend-Zweig (Flackern alle 3 Bilder im Video).

## Kartenflug: Anflug auf einen Ort ohne Route (18.11.2026, v0.9.865)

- Einstieg: EIN Knopf „Kartenanimation ohne GPS“ (Archiv „Neues Projekt“ `#lib-pn-ohne-gps`, Startseite `ohne_gps`,
  Willkommen) → `rzOhneGpsWahl(name)` (util.js): „Strecke animieren“ = `rzKartenanimationOhneGps`, „Kartenflug“ =
  `rzKartenflug`. Ort optional: ohne Ort Anker 10/48, kein Schild, Kamera-Keyframes Erdkugel → Erdkugel; Haken
  „Ortsschild zeigen“ (`schild:false` an Station 1). Frei fliegen = normale Keyframes mit eigener Mitte (Test Schritt F).
- `ui/js/util.js` `rzKartenflug(vorgabe?)`: Dialog (Ortssuche über `route_geocode`, Dauer 3–120 s, Startsicht
  Erdkugel/Land/Region = Zoom 1,3/5/9) → `rzKartenanimationOhneGps()` → Etappe im offenen Editor setzen:
  2 Stationen (Ort + Hilfsstation 30 m östlich mit `schild: false`), `nurOrte`, `ortS 1`, Kamera „alles“ →
  `__rzEtappe.berechnen()` → `__rzKartenflugKamera()`.
- `modules/animator/ui/module.js` `window.__rzKartenflugKamera({lon,lat,startZoom,endZoom,pitch,dauer})`: Dauer setzen,
  eigene Keyframes Anker 0 (Ort, Startzoom, Neigung 0) → Anker 1 (Ort, Zoom 15, Neigung 60), Zoom über
  `_rzZoomShiftSchreiben()` auf die Bezugsbreite umgerechnet; Zahlen-Einblendungen (`anim-overlays`) aus;
  `_hlSchilderAbgleichen` neu (Schilddauer); Keyframe-Editor per `change` an (nicht Klick — der fragt nach Standard-Keyframes).
- Ortsschilder „Nur die Orte“: Schilddauer rechnet mit der echten Dauer (`wegEcht = max(weg, (dauer − n·sek)/(n−1))`) —
  vorher ging das Schild bei von Hand verlängerter Dauer zu früh.
Test: `tests/test_kartenflug.py`.

## Workspace leeren räumt wirklich alles weg (18.11.2026, v0.9.865)

`ui/js/gpx-bar.js` — `clearWorkspaceGlobal()` und `rzProjektSchliessen()` rufen nach Resettern und `clearGlobalGpx()`
jetzt `_nachDemLeeren()`:
- `saveSettings({letztes_projekt: "", letzte_tour: null}, {immediate: true})` — sonst öffnete `letzte_sitzung()` beim
  nächsten Start das eben geschlossene Projekt wieder.
- `remountActiveModule()` für Arbeitsmodule (nicht Archiv/Einstellungen/Hilfe): Die Resetter leeren nur Track, Touren
  und Schilder; was das Modul aus dem Projekt angezeigt hat (Format, Dauer, Intro/Hold, Keyframe-Schalter,
  Kartenausschnitt, Laufpunkt) stand bis zum nächsten Mount weiter da. Ein Mount ohne aktives Projekt liest die globalen
  Einstellungen = derselbe Stand wie ein Start ohne Projekt.
Test: `tests/test_workspace_leeren.py` (Ansicht nach ✕ = Ansicht beim leeren Start; `letzte_sitzung` setzt nichts fort).

## Projektdatei gesperrt, Export mit altem Stand, Etappen in der Tour-Map (18.11.2026, v0.9.865)

Anlass: Nutzer-Log (Windows, Projektdatei auf einem zweiten Laufwerk). Drei Fehler, ein Muster: es wurde mit einem
Stand gearbeitet, der nicht der gespeicherte war.

- **Lesen der Projektdatei** (`core/projekte._lese_json`): `PermissionError`/`OSError` heißt *gesperrt*, nicht *kaputt*.
  15 Versuche à 0,2 s, danach `ProjektdateiGesperrt` (Unterklasse von `OSError`) — die Datei wird NICHT beiseitegelegt,
  `laden()` gibt keine leere Projektliste zurück. Vorher: `{}` + Umbenennen in `.kaputt-…`, und der nächste
  `speichern()` schrieb die leere Liste über alle Projekte. Beiseitegelegt wird nur noch, was sich lesen lässt und kein
  gültiges UTF-8/JSON ist (`_lese_json_inhalt`). Aufrufer fangen die Ausnahme wie jeden anderen Fehler (Brücke → `ok: False`).
- **Einstellungen** (`app._load_settings` / `_save_settings`): gleiches Muster. Gesperrt → `_settings_roh_lesen` versucht
  15×; bleibt es gesperrt, liefert `_load_settings` den zuletzt gelesenen Stand (`_SETTINGS_LETZTER_STAND`) und
  `_save_settings` schreibt nicht, solange `_SETTINGS_LESEN_GESPERRT` steht. Das nächste erfolgreiche Lesen hebt es auf.
- **Speichern unterwegs** (`ui/js/util.js`): `_projektSpeichernMerken` merkt sich jeden abgeschickten
  `session_update_project_settings`/`session_update_project_root`. `projektFuerRenderSichern` wartet nach den offenen
  Patches auch auf diese; dauert es > 400 ms, steht `rzStatus` „Änderungen werden gespeichert“. Hintergrund: jeder
  Speichervorgang lädt und schreibt die ganze `projekte.json` (beim Nutzer 8–10 s, hinter `_mit_sessions_lock`
  gestaut); die Szene (`core/szene.py`) liest das Projekt von der Platte und rendert sonst den alten Stand.
  Prüfstand-Griff: `window.__rzProjektSpeichernUnterwegs()`.
- **Etappen bewusst entfernt** (`modules/animator/ui/module.js`, gilt für Animator und Tour-Map): `_animPersistTours`
  schreibt `etappen_entfernt: true`, wenn die Liste leer ist und das Modul vorher Etappen hatte (`_animEtappenGehabt`,
  auch geerbte). `_animLoadTours` füllt in Reise/Schwarm nur dann aus Animator bzw. `gpx_paths` nach, wenn
  `etappen_entfernt` nicht gesetzt ist.
- **Web-Karte, Namen** (`rzArchivTourenWaehlen`, `modules/web-karte/ui/module.js`): die Ergebnisliste trägt als nicht
  aufzählbare Eigenschaft `.namen` = { Pfad: Archivname (`display_name || name`) }. `addTrack` nimmt ihn statt des
  Dateinamens (Touren in der Bibliothek liegen unter `touren/xx/<kürzel>.gpx.gz`). `kuerzelNamenReparieren` ersetzt beim
  Laden Namen der Form `^[0-9a-f]{16}(\.gpx)?$` über `library_get_track`.
- **Web-Karte, Richtungspfeile**: Einstellung `richtungspfeile` (Standard aus) → `webkarte_export` → `D.pfeile`.
  `rzPfeile(line, col, w)` steht zweimal (Vorschau in module.js, Export in `core/tourmap_leaflet.py`) — synchron
  halten: Abstand `max(80, 16·w)` px, Größe `max(18, 4·w)` px, weißer Pfeil mit Rand in Trackfarbe, nur im Ausschnitt,
  höchstens 300 je Linie, nach `zoomend moveend` neu.
- **Laufpfeile in MapLibre-Karten** (18.11.2026): `rzPfeileSetzen(map, linienId, an, opt)` in `ui/js/util.js` legt eine
  Symbol-Ebene `<linienId>-pfeile` (`symbol-placement: line`, SDF-Bild `rz-pfeil-linie`, weiß mit Rand in Linienfarbe bzw.
  `opt.farbe`) direkt über die Linie oder über `opt.ueber`; übernimmt Quelle, `source-layer` und Filter; `opt.breite`
  bestimmt Abstand/Größe, `opt.minzoom/maxzoom`. Benutzt von Tour-Map (`_tmPfeile`, Haken `#tm-pfeile` →
  `tourmap.richtungspfeile`, Ebenen preview-line, mtour-prev-line-*, swarm-prev-lines, ganz-prev-N-line; HTML-Export über
  `AnimatorConfig.richtungspfeile` → `_interactive_boot_js`), Archiv-Karte (`_libPfeile`, Knopf `#lib-map-pfeile`,
  Einstellung `archiv_richtungspfeile`, minzoom 9) und GPX-Inspektor (`_gpxiLinienPfeile`, `#gpxi-pfeile`, über
  `gpxi-pts-arrow`, maxzoom `PFEIL_ZOOM` — die Messpunkte sind selbst Pfeile und verdecken sonst die Linie).
  Test: `tests/test_laufpfeile.py`.
- Tests: `tests/test_projektdatei_sperre_export.py` (A Lesen, B Einstellungen, C Export wartet, D Etappen; alter Code:
  5 rot), `tests/test_webkarte_archivname_pfeile.py` (alter Code: Kürzel-Namen, keine Pfeile).
- Offen: der Speicherstau selbst — jede kleine Änderung schreibt die ganze Projektdatei neu.

## Papierkorb des Dateischutzes je Test, schnelles Aufräumen (14.12.2026, v0.9.875)

- `core/dateischutz.papierkorb_setzen(pfad)`: Papierkorb abweichend vom App-Ordner. `app.py` setzt ihn, wenn
  `RZ_SETTINGS_DATEI` gesetzt ist (Testsuite), neben die Einstellungs-Kopie des Tests; `app_ordner_setzen()` stellt
  wieder auf `<App-Ordner>/_papierkorb` um. Vorher sammelten alle Tests ihre Sicherungen im Repo-Papierkorb
  (22.110 Ordner, 1,5 GB; der alte Stand liegt als `_papierkorb-alt-<Zeit>/`, gitignored, vom Nachtlauf ausgelassen).
- `_sichern_gedrosselt`: Aufräumen „letzte SICHERUNGEN_JE_DATEI Stände je Datei“ liest nur noch Ordner mit
  `-<aktion>-` im Namen statt jede `HERKUNFT.txt` (vorher > 10 s je Speichern → Warte-Anzeige über der App, Wackeltests).
- `scripts/nachtlauf.py`: läuft nicht, wenn der Fingerabdruck dem letzten Lauf gleicht — auch nach Rot (vorher nur
  nach Grün übersprungen); `AUSLASSEN` versteht Muster (`fnmatch`). Test: `test_papierkorb_je_test`.

## Weihnachts-Laufpunkte: Rentierschlitten und Weihnachtsmann (20.12.2026, v0.9.883)

- **Rentierschlitten = eigene Bewegungsart `schlitten`** (wie `ski`): `ARTEN` in `ui/js/bewegung.js`, `FAHRZEUGE` /
  `FAHRZEUG_NAMEN` / `_ET_ZEIT` in `module.js`, `ARTEN_GERADE` + `ARTEN_LAND` in `core/route.py` (Etappe als Bogen mit
  Höhen aus dem Gelände), `animator.dot.fz_schlitten` in de/en/es. Er steht in `FAHRZEUGE` hinter den alten acht, ist
  also wie alle neueren Arten „nur Symbol“ (keine Plakette, keine Bilder je Stil) plus 3D-Modell.
- Symbol: `ui/img/bewegung/schlitten.svg` in den drei Ebenen hell/dunkel/akzent. Es stammt nicht aus einem Bogen,
  sondern ist aus einfachen Formen gezeichnet: `scripts/schlitten_symbol.py` → PNG → `symbol_svg` aus
  `scripts/bewegungsarten_svg.py` → `… js` schreibt `ui/js/bewegung_pfade.js` neu.
- 3D: `M.schlitten` in `ui/js/rz-modelle.js` (~5 m: ein Rentier im Schritt, Fahrer an den Zügeln, Sack und Geschenke).
  Hilfen: `rentier(t, p, r, y0)` (das Pferd des Reiters in klein, mit Geweih, Geschirr und Glöckchen), `geschenk(…)`,
  `NIKOLAUS` (Kleidung). `Teile.mensch` kennt dafür `kopf: "weihnacht"` (Zipfelmütze, Bart), `dick`, `guertel`, `saum`,
  `handschuh`; ohne diese Angaben bleibt jede Figur wie vorher (alle 36 alten Netze verglichen, gleich). Neue feste
  Farben: `geweih`, `jute`, `gold`. Der Mantel ist immer `rot`; `farbe`/`farbe2` stecken im Schlitten (Kasten, Kufen und
  Leisten) und den Geschenken.
- **Weihnachtsmann = Figur des Wanderers:** `M.wanderer_weihnachtsmann`, `VARIANTEN.wanderer`, in `module.js`
  `WANDERER_FORMEN` in `MODELL_FORMEN` (verstecktes Feld `anim-dot-modell-wanderer`, Projektfeld
  `marker_dot_modell_wanderer`) — dieselbe Zeile wie Auto-, Drohnen- und Wohnmobil-Form, kein Python-Teil. Sein flaches
  Symbol bleibt der Wanderer.
- Tests: `test_weihnachts_laufpunkte` (Netze, Symbol, Kacheln 2D/3D mit echtem Mausklick, Projekt, neu öffnen; Bilder mit
  `RZ_WEIHNACHT_BILDER=<Ordner>`), `test_bewegung_symbole` (22 Arten, Routenbogen).

## 3D-Modelle überarbeitet: weiche Schattierung, Schlauch, Feinheiten (20.12.2026, v0.9.883)

Marc: „mach den T3 richtig schick und gehe generell alle Modelle nochmal durch“ und „muss das alles so krass eckig
sein? gerade die Menschen und Pferde“. Alles in `ui/js/rz-modelle.js`:

- **Weiche Schattierung:** `Teile.eck(P, N, rolle)` nimmt eine Normale je Ecke. `kugel` (Normale des Ellipsoids),
  `rohr` ab sechs Seiten (radial, beim Kegel mitgeneigt; Vier- und Fünfkant bleiben kantig) und `rumpf` (Mittel der
  Flächen rundherum) nutzen das. `kasten`, `quader`, `profil`, `platte` bleiben flächig. rz-figur3d reicht die Normalen
  unverändert an three.js weiter; die Kachel-Vorschau (`vorschau`) mischt die Helligkeit jetzt über die Fläche.
- **`Teile.schlauch(K, rolle, n, quer)`:** eine durchgehende Haut entlang von Punkten `[p, rx, ry]` (elliptisch, Enden
  zu). `mensch` baut damit Rumpf (breiter als tief, Taille, Schultern), Arme und Beine über das Gelenk hinweg; Gürtel
  und Saum folgen der Ellipse. `tierleib` (Kruppe bis Hals in einem Zug) und `tierbein` für Pferd und Rentier.
- **Wagen-Bausatz `wagen`:** Radläufe (`radlauf`, Rolle über `lauf`, Stärke über `laufDick`), Stoßstangen mit
  Kennzeichen, Grill, Schweller, Säulen am Glashaus (`saeule`), Türfugen und Griffe. Der Kombi (`M.auto`) kommt jetzt
  auch aus dem Bausatz. Geländewagen: eigene Kotflügel und Stoßstange entfallen (Bausatz), dafür ein Rammschutz.
- **T3** (`M.wohnmobil_t3`) neu: Wände oben eingezogen (`xo`), Schweller (`xu`), schräge Front (`yf`), Platten auf der
  Wand über `wand(…)`. Schema bleibt unten `farbe`, oben `weiss`, Aufstelldach `farbe2`. Schiebetür rechts (x > 0).
- **Alkoven, Kastenwagen, Bus:** `radkasten` (dunkle Öffnung an glatter Wand), Türen, Markise, Rückleuchten (`rot` +
  `flamme` als Blinker), Dachaufbauten. Kastenwagen: Schiebetür jetzt rechts (stand links).
- **Zug:** hinten ein zweiter Führerstand (die Ringe laufen zu), Stirn- und Schlusslicht. Boot, Segelboot, Fähre: Reling,
  Fenster, Außenborder mit Schaft, Rettungsboote, Mast.
- Dreiecke je Modell: Autos ~1500–1800 (vorher ~1000), Menschen ~1500 (vorher ~1100), Schlitten ~4600. Die Vorschau
  aller 38 Modelle dauert in WebKit zusammen 0,24 s (vorher 0,19 s für 36).
- Flimmer-Regel beachten: Anbauteile stehen mindestens 6 mm vor der Fläche oder haben dieselbe Rolle wie ihr Nachbar.

## Kastenwagen + Foto-Schilder ohne Namens-Dubletten (02.12.2026, v0.9.872)

- `ui/js/rz-modelle.js`: `M.wohnmobil_kasten`, seit 09.12.2026 (v0.9.875) auch `M.wohnmobil_t3` (kantiger Bus im T3-Stil, ~4,6 m, Aufstelldach, unten `farbe`, oben `weiss`, Dach `farbe2`, keine Markenzeichen), `VARIANTEN.wohnmobil = ["wohnmobil", "wohnmobil_kasten", "wohnmobil_t3"]`; Name in `WOHNMOBIL_FORMEN` (module.js) und `animator.dot.wohnmobil_wohnmobil_t3` (i18n). Die Web-Kopie der Datei (Prototyp) kennt die Wohnmobil-Varianten noch nicht. `vorschau(art, px, p)` (Auswahlkacheln) rastert seit 09.12.2026 mit Tiefenspeicher in doppelter Auflösung und verkleinert dann (vorher Maler-Verfahren nach Dreiecksmitte → große Flächen überdeckten kleine davor, z. B. den hinteren Scheinwerfer); 36 Kacheln à 96 px ≈ 65 ms. Im Animator
  `WOHNMOBIL_FORMEN` in `MODELL_FORMEN` (verstecktes Feld `anim-dot-modell-wohnmobil`, Projektfeld
  `marker_dot_modell_wohnmobil`) — dieselbe Zeile wie Auto-/Drohnen-Form, kein Python-Teil.
- `_fotoSchluessel(pfad)` (module.js): Dubletten der Foto-Schilder über den vollen Pfad (klein, `/`), nur `_drops/<id>/`
  über den Dateinamen (dort entsteht bei jedem Import eine neue Kopie). Gilt für `_animSignsAddPhotosFromBridge` und
  `_animSignsFotosOhneOrt`. Meldung `photos.toast_loaded_teils` nennt Dubletten und unlesbare Dateien.
- `ui/js/photos.js` `waehlen`: Knopf „{n} von {m} übernehmen“ (`photos.wahl_ok_n`).
- Test: `tests/test_fotos_gleicher_name_kastenwagen.py`.

### Video-Assistent: selbst gewählte Fotos immer im Video (03.12.2026, v0.9.872)

- `ui/js/schnellvideo.js` `istPflicht(f)` = `gewaehlt || eigen || manuell` (Klick in der Liste setzt `gewaehlt`, wieder
  aus löscht es; „Alle Medien der Tour“ und eigene Fotos setzen es ohnehin; selbst gewählte Clips zählen auch).
- `stoppsWaehlen`: Pflicht-Stopps zuerst und ohne Budget, nur ≤ `GLEICHE_STELLE` an einem schon gewählten Foto wird
  es dort ein weiteres Foto (wie bisher, verlängert über `zusatzS`). Vorschläge füllen nur das restliche Budget.
  Ergebnis-Array trägt `ueberS` = Summe der Halte − Budget (≥ 0).
- `fotosOhneHalt`: Pflicht-Fotos ohne Obergrenze; `ueberS` = 4 s Fahrt je Pflicht-Foto − Fahrzeit (≥ 0).
- Im Dialog `laengerS()` (mal `HALT_FAKTOR` der Halte-Dauer) → `mitZusatz(patch, schilder, laengerS())` verlängert
  `duration_s` beim Übernehmen und beim Anlegen. Anzeige: Info-Zeile der Fotos (`schnell.fotos_pflicht_laenger`) und
  `#va-laenge-fotos` unter „Länge“ (`va.laenge_fotos`). Prüfstand `window.__rzSvLaenger` (solange der Dialog offen ist).
- Vorschläge behalten ihr eigenes Budget (`summeV` / `nV`), Pflicht-Fotos kommen obendrauf.
- Klick auf eine Kachel im Assistenten: aus → an + `gewaehlt`; an, nicht im Video, nicht gewählt → `gewaehlt` (kommt
  hinein); sonst → aus. Danach `fotosZeigen()` (Haken, Zahl). „Im Video“ = `pfadeImVideo()`: Halte inkl. `weitere`,
  ohne Halt inkl. Collage-Fotos. `leadZeigen()` hängt „· Video wird {s} s länger“ an „n von m kommen ins Video“
  (`va.f_laenger`), weil `#sv-fotos-info` im Assistenten nur im ?-Hinweis steht.
- Test: `tests/test_gewaehlte_fotos_immer.py`.

## „Ohne Karte“ einfarbig zum Ausstanzen (01.12.2026, v0.9.871)

Zweite Variante des Alpha-Stils: dieselben Ebenen aus (`_alphaRenderEbenen`), aber deckende Farbe statt Alpha-Kanal.

- **UI** (`modules/animator/ui/module.js`): unter dem Kartenstil `#anim-alpha-bg` (`transparent` | `farbe`) und
  `#anim-alpha-farbe` (Farbfeld), beide per `bindSetting` als `alpha_hintergrund` / `alpha_farbe` je Projekt.
  `currentAlphaFarbe()` (auch `window.rzAlphaFarbe` für `ui/js/exportdialog.js`) liefert `#rrggbb` oder "".
  Vorschau: die Ebene `alpha-bg` bekommt die Farbe mit Deckkraft 1 (sonst #1a1a1a / 0.94).
- **Brücke** (`app.py`): `_chroma_farbe(params)` — nur bei `alpha_hintergrund == "farbe"`, nur `#rrggbb`, sonst
  `CHROMA_STANDARD` (#00b140). Ist sie gesetzt, wird `alpha` falsch → kein ProRes-Zwang, Codec aus den Export-
  Einstellungen; `AnimatorConfig.hintergrund_farbe` trägt die Farbe.
- **Szene** (`core/szene.py`): Modus `transparent` = Alpha ODER Farbe (die Seite blendet die Grundkarte aus), dazu
  `farbe`; die eingespritzte CSS färbt `html, body` statt sie durchsichtig zu machen. Aufnahme bleibt JPEG (kein
  `omit_background`, weil `transparent_background` falsch ist), kein Kachel-Vorläufer.
- Test: `tests/test_ohne_karte_einfarbig.py` (Brücke, Render H.265 mit Farbe in den Ecken, Oberfläche, Texte).
- **07.12.2026 (Nutzermeldung, v0.9.872): keine Verläufe auf der Farbe.** Die Lesbarkeits-Verläufe der Einblendungen
  (`.overlay-preview-layer.vl-oben/::before`, `vl-unten/::after`, `vl-links` als `background`) dunkelten die Keying-
  Fläche ab → Schatten nach dem Keyen. Render: die eingespritzte CSS in `core/szene.py` blendet sie bei `farbe` (wie
  bei `ohneVerlauf`) aus, jetzt einschließlich `background` für den Verlauf von links (fehlte vorher auch bei
  `overlay-export --without-gradient`). Vorschau: Klasse `rz-ohne-verlauf` auf `#anim-overlay-preview`, gesetzt in
  `_ctRendern()` und `applyAlphaPreview()`. Test prüft mit eingeschalteten Verläufen Rand- und Eckpixel.

## Komplette Durchsicht (30.11.2026, v0.9.870)

Eine Durchsicht der ganzen App (Sicherheit, Datenhaltung, Track-Verarbeitung, Render, Oberfläche). Hier steht, was sich
an der Architektur geändert hat und worauf man künftig achten muss. Zu jedem Punkt gibt es Tests `tests/test_audit_*.py`
bzw. `tests/test_drohne_kurzflug.py`, `tests/test_webkarte_label_link_farbe.py`.

### Eigene WebGL-Ebenen rechnen relativ zu einem Ursprung
`ui/js/rz-line3d.js` und `ui/js/rz-punkt3d.js` legten Merkator-Koordinaten (0…1 = einmal um die Erde) als 32-Bit-Zahlen
ab. Das sind 1,5–2,4 m Auflösung, bei Zoom 18–20 also 8–30 Bildpunkte: Röhre und Fluglinie waren gezackt und zitterten.
- `rz-line3d`: Die Punkte stehen relativ zum ersten Punkt der ersten Spur im Puffer (`this._origin`). Im Shader ist
  `a_pos`/`a_other` deshalb relativ; `u_rzOrigin` trägt den Ursprung, `u_rzMatRel` = Projektionsmatrix × Verschiebung um
  den Ursprung, in `render()` mit `Float64Array` gerechnet (MapLibres `mainMatrix` ist 64 Bit). Alles, was im Shader eine
  ganze Koordinate braucht (Breitengrad für Meter → Merkator), addiert `u_rzOrigin` wieder; `u_kopfOrt` kommt ebenfalls
  relativ. Der Globus-Zweig (`#ifdef GLOBE`) rechnet weiter mit der ganzen Koordinate.
- `rz-punkt3d`: die Mitte steckt in `u_rzMatRel`, der Shader rechnet nur den Versatz der Ecke.
- **Regel:** neue eigene Ebenen nie mit ganzen Merkator-Koordinaten als 32-Bit-Attribut oder -Uniform bauen.

### Röhre, Flug in der Luft (modules/animator/ui/module.js)
- `_roehreMassstab()`: Ausdehnung der Tour / `ROEHRE_BEZUG_M` (500 m), begrenzt auf 0,02…1. `_roehre()` multipliziert
  Dicke und Abstand damit; Kopf, Schatten, Lichthof und die Aussparungen am Kopf hängen an `breiteM` und skalieren mit.
  Der Prüfstand-Eingriff `window.__rzRoehre` bleibt unskaliert.
- `_flugHoehen()`: Die feste Röhrenhöhe bekommt den Schlüssel `"roehre|…"`. Vorher trug sie den Schlüssel der Tour, und
  „Flug in der Luft“ hielt sie für bereits geladene Flughöhen. Lücken in den Geländehöhen nehmen den letzten bekannten
  Wert (nicht 0 m).
- `_flugSpuren()`: Schatten, Geisterlinie und Fluglinie haben `tiefeHebM: FLUG_TIEFE_HEB_M` (25 m) — die Tiefe wird so
  verglichen, als läge die Spur höher; bodennahe Stücke schneidet das Geländenetz dann nicht mehr weg.
- `_flugAuto()`: `istFlug` gilt auch für erkannte Drohnenflüge ohne `rel_alt` (`_istDrohnenflug()`).

### JSON in erzeugten Seiten
Alles, was als JSON in einen `<script>`-Block einer erzeugten Seite geht, läuft über
`core.tourmap_html.json_fuer_script()` (`<`, `>`, `&`, U+2028/2029 werden zu `\uXXXX`). In `core/animator.py` heißt der
Import `_json_script`. Farben aus Projekt oder Oberfläche laufen über `sichere_farbe()` (Python) bzw. `rzSichereFarbe()`
(JS, synchron halten). Die Einbett-Schnipsel tragen `sandbox` (`IFRAME_SANDBOX`). **Regel:** kein `json.dumps` direkt in
HTML, keine Projekt- oder GPX-Texte ohne Maskierung in `innerHTML`.

### Pakete und fremde Dateien
- `app.py`: `_paket_geo_hash`, `_paket_bildziel`, `_paket_bilder_auspacken`, `_paket_unter`, `_paket_projekt_ids` prüfen
  jeden Namen aus einem Projektpaket, bevor er Teil eines Pfads wird (nur Dateinamen, Ziel muss nach `realpath` im
  vorgesehenen Ordner liegen). Größenlimits `_PAKET_MAX_BYTES` / `_PAKET_MAX_EINTRAEGE`; KMZ in `core/imports.py`.
- `core/exif.py`: `_args_pruefen` lehnt Argumente mit Zeilenumbruch ab (der exiftool-Daemon liest ein Argument je Zeile);
  mehrzeilige Werte gehen über `_zuweisung` als `#[CSTR]`-Zeile. Stapel-Leser überspringen Dateien mit Umbruch im Namen.
- `_selbe_datei(a, b)` in `app.py`: Pfadgleichheit über `samefile` bzw. `normcase(realpath)` + NFC — nie als Text
  vergleichen, bevor etwas gelöscht oder überschrieben wird.

### Datenhaltung
- `projekte.json`: Laden → Ändern → Speichern immer unter `_projekte.LOCK` (RLock); Netz- oder lange Dateiarbeit davor,
  ohne Sperre. Geschrieben wird kompakt (`json.dumps` + `write`, der schnelle Encoder), `touren.json` nur bei geändertem
  Inhalt. Eine kaputte Datei wird beiseitegelegt und die jüngste Sicherung geladen; `projekte.letztes_problem()` meldet
  das, `projekte_liste()` gibt es einmalig als `problem` an die Oberfläche.
- Bibliothek: `cbib.zeiger_problem()` unterscheidet „Zeigerdatei gesperrt“ von „fehlt“ (`BIB_PROBLEM.art ==
  "zeiger_gesperrt"`, Bildschirm mit „Erneut versuchen“); `cbib.db_zustand()` liefert heil / defekt / unbekannt,
  `db_heil()` wertet „unbekannt“ (gesperrt, langsames Laufwerk) nicht mehr als defekt. `zip_sichern()` gibt `fehlend`
  zurück. Foto-Sicherungen haben eindeutige Namen (Mikrosekunden + Zufallsteil, Modus `"x"`).
- `core/pfade_umziehen.py`: stellt beim Umbiegen den Pfadtrenner auf den des Ziels um und nimmt Favoriten, Alben,
  Bearbeitungen, Verlauf und Tour-Zuordnungen mit.

### Track-Verarbeitung
- `core/gpxpatch.py`: `gpx_mit_punkten` nimmt `TrackPoint` und Editor-Punkte; „Weg B“ legt jede Etappe wieder in ihr
  `<trk>` (Etappe aus `seg` und Quelldatei `si`); der Namensraum kommt aus der Quelle (GPX 1.0 bleibt 1.0). Der
  Inspektor schickt `seg` in allen Payloads mit.
- `core/gpx.py`: Kodierung aus der XML-Deklaration (Rückfall cp1252), nicht-endliche Höhen → `None`, Punkte außerhalb
  ±90/±180 werden verworfen (`TrackStats.punkte_verworfen`), Dauer über Punkte ohne Zeit hinweg.
- `core/imports.py`: Etappenstarts als `_Punkte.seg_starts`, `write_gpx` schreibt mehrere `<trkseg>`.
- `core/gpx.compute_moving_and_max`: Das Spitzentempo (Median-Filter) liegt nie unter dem Schnitt der bewegten Segmente
  (Zeitstempel in ganzen Sekunden bei mehreren Punkten je Sekunde ließen den Median die zu langsamen Segmente wählen).
- `core/gpxtools.py`, `core/gpxsimplify.py`: rechnen je Etappe; Douglas-Peucker in Fenstern zu 2000 Punkten.

### Render
`core/szene.py` fängt Fehler der Tonspur ab und merkt das Ergebnis (`ton_ergebnis()`); die Brücke hängt „Video ist stumm“
bzw. „Fassung mit Ton liegt daneben“ an die Schlussmeldung.

### Zeitleiste
Rechtsklick auf Keyframe- und Cluster-Marker öffnet `_menueZeigen` mit „Löschen“ statt sofort `cb.onDelete` zu rufen.

## Automatische Schilder nach neuer Tempo-Kurve abgleichen (14.12.2026, v0.9.875)

`_hlZeitlichTrennen` teilt die Zeit zweier dicht aufeinanderfolgender automatischer Schilder (Highlights,
Etappen-Orte). Es rechnet mit dem Anker aus der Tempo-Kurve (`_ankerAusBahn`). Kam `paceMapLaden` erst nach dem
Abgleich, blieben die Zeiten aus der vorläufigen Kurve stehen. Ob ein Schild 1,6 s oder 1,15 s stand, hing also von
der Ladereihenfolge ab.

- Nach der **ersten** Kurve einer frisch geladenen Tour (`_hlBeimLaden` setzt `_hlNachErsterKurve`) ruft
  `paceMapLaden` `_hlNachKurve(0)` auf. Bei jeder Kurve abgeglichen, also auch beim Ziehen eines Fotostopps, zeichnete
  der Abgleich die Schilder mitten in der Bearbeitung neu, und ein zum Verschieben gegriffenes Foto war kurz weg.
  Spätere Änderungen gleichen die üblichen Wege ab. Das ist ein leiser
  `_hlSchilderAbgleichen(true, { nurZeiten: true })` ohne ⌘Z-Schritt. Ändert sich nichts, speichert er nichts.
- `nurZeiten` ändert nur `before`/`after` (und `auto_sig`) der bestehenden automatischen Schilder **an ihrem
  Listenplatz**. Der volle Abgleich hängt die automatischen Schilder hinten an. Editor, „↔ Verschieben“
  (`_animSignMoveArmed`) und die Balken der Schilder-Spur (`data-id=s<i>`) halten aber Listenplätze: Beim Ziehen eines
  Fotostopps verschwand sonst der gegriffene Balken. Ist der Satz ein anderer (neue oder weggefallene Schilder), tut
  `nurZeiten` nichts, das bleibt dem vollen Abgleich.
- Bei offenem Schild-Editor (`#se-close`) oder gedrückter Maustaste (`pointerdown` bis `pointerup`) wartet
  `_hlNachKurve`, höchstens 2 min in 500-ms-Schritten.
- Im Render-Modus und während ⌘Z wird nicht abgeglichen.

## Windows ohne fremde Programme; Logbuch hält die Stelle (14.12.2026, v0.9.876)

**Keine Fremdprozesse unter Windows.** Ein verhaltensbasierter Virenscanner (Norton „IDP.Generic“) löschte die
unsignierte exe, weil sie `reg.exe` (MachineGuid lesen) und `notepad` (Logdatei öffnen) startete.
- `core/bibliothek.py` `_rechner_id`: MachineGuid per `winreg` (`HKLM\SOFTWARE\Microsoft\Cryptography`, 64-Bit-Sicht
  über `KEY_WOW64_64KEY`) — derselbe Wert wie vorher `reg query`, bestehende Sperren/Kennungen bleiben gültig.
- `app.py` `open_log`: `os.startfile(pfad)` (Standardprogramm wie Doppelklick); scheitert das, `explorer /select,`.
- Übrig bleiben unter Windows nur `explorer /select,` (Datei zeigen) und `taskkill` im MCP-Server. Neue
  `subprocess`-Aufrufe unter Windows vermeiden; Wächter `tests/test_windows_ohne_fremdprogramme.py` (lokal) sucht
  nach `reg`/`notepad`/`cmd`/`powershell`/`wmic`.

**Logbuch: Anker statt Pixel beim Neuzeichnen** (`ui/js/logbuch_ansicht.js` `render`). Ortsnamen kommen schubweise
(`logbuch_orte`, je Aufruf höchstens 25 Photon-Abfragen); jedes Mal wird die Liste neu gezeichnet. Vorher blieb nur
`scrollTop` erhalten — die Nachlade-Zeile und länger gewordene Einträge darüber verschoben die Ansicht (z. B. 30 px nach
einem Tag-Sprung). Jetzt merkt sich `render` den obersten sichtbaren Eintrag (`data-lba-id`, sonst den Tagesblock) samt
Abstand und stellt ihn wieder her. Läuft gerade ein Sprung (`zumTag` → `Z.sprung`, 900 ms), landet die Ansicht nach dem
Neuzeichnen direkt auf dem Zieltag. Gilt für Tourseite und GPX-Inspektor (gemeinsame Datei).

## Rollstuhl als Laufpunkt und Verkehrsart (23.12.2026, v0.9.884)

- Eigene Bewegungsart `rollstuhl`, verdrahtet wie `schlitten`: `ARTEN` in `ui/js/bewegung.js`, `FAHRZEUGE` /
  `FAHRZEUG_NAMEN` / `_ET_ZEIT` in `module.js`, `animator.dot.fz_rollstuhl` in de/en/es. Anders als der Schlitten folgt er
  dem Weg: `ARTEN_STRASSE` in `core/route.py` (Profil `walking`) und `_ET_STRASSE` in `module.js`, beide zusammen pflegen.
  Ein eigenes Rollstuhl-Profil (Stufen, Gefälle, Belag) gibt es nicht; das Handbuch sagt das.
- Symbol: `scripts/rollstuhl_symbol.py` → PNG → `symbol_svg` → `ui/img/bewegung/rollstuhl.svg` → `bewegung_pfade.js`.
- 3D: `M.rollstuhl` in `ui/js/rz-modelle.js`. Jedes Rad entsteht in einem eigenen `Teile` und wird mit 5° Sturz an seinen
  Platz gesetzt (`amRad` rechnet Punkte am Rad um, auch für die Hände). Ein Zyklus ist ein Schub: 45 % läuft die Hand
  genau mit dem Greifreifen mit, danach schwingt sie zurück. Je Zyklus eine halbe Radumdrehung, dadurch schließt sich das
  Speichenbild (8 Speichen, 4 Halter) ohne Sprung. `Teile.mensch` kennt dafür `arme[].knick` (Richtung des Ellbogens);
  ohne Angabe gilt die bisherige.
- Test: `test_rollstuhl_laufpunkt` (Bilder mit `RZ_ROLLSTUHL_BILDER=<Ordner>`).

## Expeditionsmobil (23.12.2026, v0.9.884)

- Eigene Bewegungsart `expeditionsmobil`, verdrahtet wie `rollstuhl`, folgt der Straße (Profil `driving`): `ARTEN_STRASSE` in
  `core/route.py`, `_ET_STRASSE` in `module.js`. Symbol: `scripts/expeditionsmobil_symbol.py`. 3D: `M.expeditionsmobil` in
  `ui/js/rz-modelle.js`, bewusst ohne Marke. Test: `test_expeditionsmobil_laufpunkt`.

## Laufpunkt im Überblick kleiner (23.12.2026, v0.9.884)

- `_dotZoomFaktor()` in `modules/animator/ui/module.js`: `clamp(2^(0,44·s·(zoom − bezug)), 0,6, 1)`, `s` = Regler
  `track_mitzoomen` (Werk 0,5), `bezug` = min(Einpass-Zoom + 3 wie die Linie, Fahrt-Zoom). Anders als die Linie nie über 1.
- `_dotFahrtZoom()` = Median von 41 Proben der geplanten Kamera zwischen Intro-Ende und Track-Ende. Ohne diesen Bezug wäre
  der Punkt bei kurzen Touren und bei fester Kamera schon während der Fahrt kleiner.
- Der Faktor geht als FUNKTION (`faktor`) an `rz-figur3d` (× `minPx`) und `rz-punkt3d` (× `cssPx`) und wird je gezeichnetem
  Bild gefragt — der Kartenzoom ändert sich auch ohne neue Stelle. Die Quelle `anim-dot` (nur Mapbox) trägt ihn in `sk`.
- Köpfe der 3D-Röhre bleiben unberührt (echte Metergröße). Prüfstand `window.__rzDotZoom()`, Test `test_laufpunkt_ueberblick`.

## 3D-Röhre aus der Nähe (24.12.2026, v0.9.884)

- `_roehreNah()` → 0,01…1: ab `ROEHRE_NAH` (2 % der kürzeren Bildkante, × √(Dicke/12 m)) wird die Röhre im Bild nicht mehr dicker,
  nie dünner als Liniendicke × 1,4. Anteil der Bildfläche statt Bildpunkte: Vorschau = Video. Echter „Flug in der Luft“ → 1.
- Wird je gezeichnetem Bild gefragt, kein Neuaufbau beim Zoomen: `rz-line3d` `opts.nah` (Dicke aller Meter-Spuren über
  `u_breiteM`, Höhe über Grund der Spuren mit `nahHebM` über `u_senkM`), `rz-figur3d`/`rz-punkt3d` `nah` an der Figur bzw. am Punkt.
- `_flugPunkt`: 3D-Modelle, die nicht in `rzModelle.LUFT` stehen, bekommen auf der Röhre `agl: 0` (Boden).
- Prüfstand `window.__rzRoehreNah()`, abschaltbar mit `__rzRoehreSetzen({ …, nah: false })`; Test `test_roehre_nah`.

## 3D-Laufpunkt bei Etappen (24.12.2026, v0.9.884)

- `_dotKacheln(…, mitKopf, opt)`: Reiter 2D/3D an jedem Track; `mitKopf` nur noch für die Köpfe der 3D-Röhre (Haupt-Tour).
  `opt = { zeigt, etFz, vorWahl }`: Laufpunkt an? · fährt das Etappen-Fahrzeug? (dann stellt der Reiter `anim-dot-fz-stil`
  direkt um) · vor einer Kachelwahl `etappe.fz_zeigen = false` (außer die Etappe fährt genau damit).
- `_flugPunkt`: Röhrenkopf nur, wenn `_dotIstEtFz()` falsch ist (Schlüssel `h-…`/`e<n>-…` aus `_dotStilAktuell`) — sonst
  verdrängt der Standard-Komet-Pfeil neuer Projekte das Fahrzeug.
- Bauform-Zeilen `[data-nur-auto3d]` füllt `_autoKacheln` aus `zeile.__arten()` (Etappe: ihre Verkehrsmittel), Sichtbarkeit
  `_zeile3dAn`; dieselbe Zeile steht im Etappen-Editor, dort auch der Umschalter `[data-fz-dim]`.
- `createUndoController().zusammen(label, fn)`: mehrere synchrone Änderungen eines Klicks = ein ⌘Z-Schritt.
  ⌘Z stellt auch `fz_zeigen` wieder her (`_fzZeigenZurueck`).
- `_etFzSofort(E)`: Verkehrsmittel einer übernommenen Etappe sofort in `etappe.arten`/`abschnitte[].art` (nur bei gleichen
  Stationen); `etappe.strecke_arten` = Arten, für die der Weg gerechnet ist — vorhanden heißt „Weg offen“ (`E.stand = ""`).
  `_etAbbrechen` stellt `E.beimOeffnen` wieder her, ✕ behält den Wechsel.
- Reiter `_etReiterHtml` in Etappen- und Track-Editor (`[data-et-reiter]`); Wechsel zu „Linie & Laufpunkt“ übernimmt eine
  geänderte Route (`_etUebernehmen` liefert den neuen Pfad).
- Test: `tests/test_etappe_laufpunkt_3d.py`.

## Laufpunkte am Hang (23.12.2026, v0.9.884)

- `ui/js/rz-hang.js` (`window.rzHang`): `ebene(map, lng, lat, drehung, halbBreite, halbLänge, versatzVorn, bahn)` gibt
  `{quer, laengs, auflage(q, l)}` zurück (Steigungen als Tangens) oder `null` ohne Gelände. Die Neigung kommt aus einem Quadrat in
  Ost/Nord (halbe Seite max(10 m, 0,75 × Standfläche)), `auflage` aus 5 × 5 Punkten unter der Standfläche.
- `bahn` = Stellen des Laufpunkts in ±0,4 s Videozeit mit Dreiecksgewicht (`_hangBahn` in `module.js`). Ohne sie kippte ein
  Modell bei schneller Fahrt um bis zu 8° je Bild. Nur aus der Zeitachse gerechnet, also Vorschau = Video.
- `rz-figur3d` rechnet je Zeichnung mit der GEZEICHNETEN Größe (`_groesseM`, wegen `minPx` oft ein Vielfaches von `groesseM`);
  darum steht die Neigung der Modelle dort und nicht mehr in `_modellZeigen`. `rzModelle.standflaeche(art)` = Punkte nahe dem
  Boden in Phase 0, `rzModelle.hang(art)` = Anteil und Grenze: Fahrzeuge und Tiere 1/45°, zu Fuß 0,5/20°, Wasser und Luft 0.
  Angehoben wird höchstens um 0,4 Modelllängen, 3 % dürfen einsinken. Der Schatten liegt auf der Hangfläche.
- Köpfe der Röhre behalten `neigung` längs und kippen quer dazu. `rz-punkt3d` (`_kippung`) legt flache Bilder an den Hang; vom
  Betrachter weg nur so weit, dass sie mindestens 3/4 so breit wirken wie waagrecht. In der Luft läuft beides weich aus (`bodennah`).
- Prüfstand: `_hang`, `_hebenM`. Test: `test_laufpunkt_hang` (nachgestelltes Gelände, ohne Netz).

## Spur des Laufpunkts — `ui/js/rz-spur.js` (28.12.2026)

Dritte Darstellung neben flach und 3D-Röhre (`linie_3d: "spur"`, dazu `spur_art`: `auto` oder ein Mustername aus `SPUR_ARTEN`).
Läuft über dieselbe Schiene wie die Röhre: `_roehre()` liefert `{ spur: true, hebFaktor: 0, … }`, `_flugAnwendenKern` hängt statt
`rz-line3d` die Ebene `rzSpur.create("flug-3d", …)` ein (unter die Laufpunkt-Ebenen), Wachstum über `_flugBereich`/`_flugPunkt`,
Farben über `_flugSegFarben`, Nachglühen über `_glutDaten`/`_glutZeiten`. „Flug in der Luft“ geht vor (`_spurAn`).

- **Geometrie:** Band quer zur Strecke in Weltkoordinaten (nicht in Bildpunkten): Abdrücke liegen dadurch perspektivisch
  richtig auf dem Boden. Mittellinie über ± 0,13 Modelllängen gemittelt (Integral der Lage, O(1) je Punkt), Quergefälle aus zwei
  Höhenabfragen, Tiefe um bis zu 120 m angehoben verglichen (wie `u_tiefeHebM` der Röhre).
- **Maße** sind Modelllängen (`_spurLaenge()` = 58 px × Laufpunkt-Größe × `_dotZoomFaktor`). `MUSTER` je Bauform: `lin`
  `[Mitte, halbe Spurweite, halbe Dicke, Profil]`, `druck`/`stock` `[Art, halbe Länge, seitlicher Abstand, Abstand]`; `GRUND` =
  Muster je Grundform. Neue Bauform ohne Eintrag erbt das der Grundform.
- **Zoomen ohne Sprung:** Stufe `k` = Zweierpotenz der Modelllänge, `t` = Lage dazwischen. Abdrücke sitzen auf Vielfachen des
  Abstands, mit `t` blendet der Satz genau dazwischen ein; zusammen ergeben sie die Vielfachen der nächsten Stufe. Deshalb müssen
  alle Abstände in `MUSTER` Zweierpotenzen sein (Test), ebenso die Profilteilung. Auch die Glättung mischt zwei Stufen.
- **Ende:** `setRanges` nimmt Bruchteile von Punktindizes; die Spur endet genau unter dem Laufpunkt.
- **Wechsel unterwegs:** `_spurAbschnitte()` fragt bei Etappe, Reiseroute und Logbuch je Punkt; jeder Lauf gleicher Art ist ein
  eigener `drawElements`-Aufruf.
- **Verblassen** (`spur_weg_sek`, `spur_rest`: `linie`/`wechsel`/`nichts`): `_spurWeg()` → `track.weg`, Shader `u_weg`; Alter =
  Videosekunde − Passage (`_glutZeiten`, wie Nachglühen), läuft also auch am Halt weiter. Die Linie darunter zeichnet derselbe
  Shader in der Breite der flachen Linie; bei `linie` sind die Abdrücke zur Hälfte nach Weiß gemischt. Standbild: aus. Test
  `test_spur_verblassen`.
- **Höhen nachziehen** (synchron in `rz-spur.js` und `rz-line3d.js`): Jede neue Geländekachel macht die Höhen ungültig. Ist die
  Quelle geladen, wird nach 200 ms neu gebaut. Hängt eine einzelne Kachel, meldet MapLibre die Quelle nie als geladen; dann wird
  nach 800 ms vorläufig mit den vorhandenen Höhen gebaut und noch einmal genau, sobald alles da ist. Test
  `test_line3d_hoehen_nachladen`.
- Mapbox und mehrere Touren hintereinander: flache Linie wie bei der Röhre. Prüfstand `window.__rzSpurlinie()`, Test `test_spur`.

## Bauformen und Gruppen der Laufpunkte (28.12.2026)

`MODELL_FORMEN` im Animator (Tabelle je Grundform, Feld `anim-dot-modell-<art>`, gespeichert als `marker_dot_modell_<art>`) muss
gleich `VARIANTEN` in `rz-modelle.js` sein; `FZ_GRUPPEN` ordnet jede Grundform genau einem Bereich zu (beides prüft
`test_laufpunkt_bauformen`). Die Auswahl ist EIN Baustein für Track- und Etappen-Editor: `_fzWahlHtml(opt)` / `_fzWahlVerdrahten`,
Reiter `FZ_REITER`, Seiten `[data-seite]`, Bauformen `.fz-arten` direkt darunter; `FZ_SONDER` = eigene Kachel für eine Bauform
(Weihnachtsmann, gespeichert weiter als `wanderer` + `wanderer_weihnachtsmann`).

`FZ_UNTER` (28.12.2026) = eigene Form, die in 3D Bauform einer anderen ist (`mountainbike` → `rad`): keine eigene 3D-Kachel; Projekte
und Etappen mit `mountainbike` gelten weiter, eine andere Bauform macht daraus `rad`. In 2D bleibt das eigene Symbol.

**Figuren** (`rz-modelle.js`): Gehende stehen über `schreiten()` (weiche Hüfte, Füße als Ziel); Beine mit Ziel nehmen `knick`
(Knierichtung) und `hoch` (Zehen nach oben, im Liegen). `segelbogen()` zeichnet Kite und Wing. Test `test_laufpunkt_unterformen`.

**Große Vorschau** unter der Auswahl: `ui/js/rz-modellbuehne.js` (`rzModellBuehne.zeigen(kasten, fn)`), eine einzige WebGL-Fläche,
die in den sichtbaren Kasten `.fz-buehne[data-buehne-modell]` umzieht; ~30 Bilder/s, still, wenn außer Sicht oder solange die
Vorschau spielt (`_previewRaf`). Netze aus `rzModelle.mesh`, beim Wechsel `rzModelle.vergessen(art)`. Flache Formen: CSS
(`[data-buehne-form]`). Test `test_laufpunkt_buehne`.

**Tour-Map:** `_fzAmZiel()` setzt Fahrzeuge ans Ende (`dotSetzen` nimmt den letzten Punkt), der Zielpunkt entfällt, bei
`_istRundtour()` auch der Startpunkt; `_tmZielInsBild()` zoomt heraus, bis das Fahrzeug Rand hat. Test `test_tourmap_ziel`.
**Ortssuche auf Karten:** `attachOrtSuche(el, { getMap, getLib, onOrt })` in `util.js`, bisher im Geotagger (`route_geocode`). Übersetzungen: `animator.dot.<art>_form`, `animator.dot.<art>_<bauform>`, `animator.dot.gruppe_<name>`.

Unter reinen Abdrücken (Schuhe, Hufe, Pfoten) zeichnet der Shader einen zarten, durchgehenden Pfad (`pfad`), damit der
Wegverlauf aus der Ferne lesbar bleibt. Tempo bei 50 000 Punkten: 16 ms je Bild (wie die Röhre). Der Video-Assistent kennt
die Spur als dritte Darstellung (`w.ls.spur`, `r3Stand().spur`). „Zeig mir“ (`fragen.js`, `sucheLabel`) findet auch Titel
der Bauformen (`[data-form-titel]`) und hebt dann den ganzen Kasten hervor. „Als Tour-Map öffnen“ nimmt die Darstellung der
Linie nicht mit (gilt auch für die Röhre).
