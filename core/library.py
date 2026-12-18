"""
Tour-Archiv (Katalog) — v0.9.486

Was das ist: ein durchsuchbarer Index über *alle* Track-Dateien, die auf dem
Rechner liegen. Der Nutzer sagt einmal, welche Ordner beobachtet werden; die App
liest sie ein und weiß danach zu jeder Tour Datum, Strecke, Höhenmeter, Dauer,
Gegend und Vorschaubild — ohne die Dateien erneut zu öffnen.

Warum SQLite und nicht JSON: 700 Touren sind heute normal, 5000 morgen. Eine
JSON-Datei müsste dafür bei jedem Filterklick komplett gelesen und im Speicher
durchsucht werden. SQLite filtert und sortiert das im Millisekundenbereich, ist
in Python eingebaut (keine neue Abhängigkeit, PyInstaller-freundlich) und
überlebt einen Absturz mitten im Schreiben.

Abgrenzung zu `core/sessions.py`:
  Archiv   = welche Touren gibt es (Datei-Ebene, viele, read-only Metadaten)
  Sessions = woran habe ich gearbeitet (Projekte/Einstellungen pro Track)
Verbunden sind beide über den **`geo_hash`** (v0.9.529) — den kanonischen Hash
der vollen Koordinaten ohne Dateiname, `sessions.compute_track_hash(coords)`.
Sessions sind seit Schema 2 direkt darauf geschlüsselt; so kann das Archiv
anzeigen „an dieser Tour hast du schon gearbeitet", und die Cloud packt die
Projekte mit in den Umschlag (der ebenfalls am geo_hash hängt).

Zwei Hashes pro Tour:
  geo_hash    – nur Koordinaten: kanonische Identität. Verbindet zu Sessions
                und Cloud, findet dieselbe Tour unter anderem Dateinamen
                (Komoot-Exporte doppeln sich gern), benennt das Vorschaubild
  track_hash  – mit Dateiname: Altspalte. War als Session-Brücke gedacht,
                hat aber NIE gepasst (Sessions hashten downsampled UI-Koords
                ohne Namen — drei verschiedene Hashes pro Tour, entdeckt
                21.08.2026). Bleibt befüllt, damit Alt-Bestände (100k+ Zeilen
                bei Beta-Testern) nicht neu eingelesen werden müssen; neu
                anbinden sollte sich daran niemand mehr.

Öffentliche API:
  open_db(path)                      – Verbindung + Schema (idempotent)
  get_folders / add_folder / remove_folder
  scan(...)                          – Ordner einlesen (inkrementell)
  query(...)                         – filtern/sortieren/suchen
  stats(...)                         – Summen für die Kopfzeile
  get_track(path) / set_user_fields(...) / duplicates(...) / forget(...)
"""
from __future__ import annotations

from core import i18n as _i18n  # 29.09.2026 — Meldungen in der App-Sprache


def geom_anzeige(geom):
    """20.10.2026 — Linie fürs Zeichnen: über die Datumsgrenze fortlaufend (179,9 → 180,1 statt → −179,9), sonst wurde
    die Tour als Strich um die halbe Erde gezeichnet und die Karte zoomte auf die ganze Welt. Ohne Sprung UNVERÄNDERT."""
    try:
        if not geom or not any(abs(float(geom[i][0]) - float(geom[i - 1][0])) > 180 for i in range(1, len(geom))):
            return geom
        from core import route as _route
        return _route.lon_fortlaufend(geom)
    except (TypeError, ValueError, IndexError):
        return geom


def _mitte_lon(lons):
    """20.10.2026 — mittlerer Längengrad, auch über die Datumsgrenze (core/route.mitte_lon; verzögert geladen)."""
    from core import route as _route
    return _route.mitte_lon(lons)
import functools
import io
import json
import math
from datetime import date as _date
import logging
import os
import re
import sqlite3
import statistics
import threading

from . import dateischutz as _ds  # 14.09.2026: jeder Datei-Eingriff geprüft + gesichert
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Iterable, Optional

from . import gpx as cgpx
from .gpx import _haversine_m
from . import imports as cimports
from . import fitmeta as _fitmeta
from . import sessions as csessions
from . import trackcheck as _trackcheck
from . import gpxrepair as _gpxrepair
from . import zeitzone as _zeitzone  # 19.10.2026 — Tourtag in der Ortszeit

log = logging.getLogger(__name__)

# 2 (v0.9.501): FIT-Tour-Ebene. Der Sprung von 1 loest ein einmaliges
# Neu-Einlesen aller FIT-Dateien aus - siehe `_migrate_fit_neu_lesen`.
# 3 (10.11.2026): Fortbewegung „drohne“ - siehe `_migrate_drohne`.
# 4 (11.11.2026): „überall 0 m“ gilt als keine Höhe - siehe `_migrate_hoehe_null`.
SCHEMA_VERSION = 4

# Welche Dateien eingelesen werden. GPX direkt, der Rest über die
# Import-Schicht (FIT/NMEA/KML/KMZ/TCX/GeoJSON → GPX im Cache).
INDEX_EXTS = {".gpx"} | set(cimports.IMPORT_EXTS)
# Hochzählen, wenn der Track-Leser Dateien versteht, die er vorher als Fehler
# ablegte (dann werden Fehler-Zeilen beim nächsten Scan einmal neu gelesen).
PARSER_VERSION = 3   # 2 = Routen (<rte>) als Track, 22.08.2026 · 3 = beschädigte GPX auf Reparierbarkeit prüfen, 10.09.2026

# Endungen, die NICHTS über den Inhalt aussagen. `.json` liegt in jedem
# Programmordner, `.log` und `.txt` sowieso überall. Wer beim Einlesen einen
# größeren Ordner auswählt, holt sich davon Zehntausende ins Archiv — ein
# Nutzer meldete **4835 Touren und 98692 nicht lesbare Dateien**. Jede davon
# wurde geöffnet, angelesen, als Fehlerzeile gespeichert und machte die
# Datenbank träge.
#
# Für diese drei entscheidet deshalb der INHALT, nicht die Endung: ein kurzer
# Blick in die ersten Kilobytes (`_sieht_nach_track_aus`). Das kostet fast
# nichts und hält alles draußen, was offensichtlich kein Track ist.
MEHRDEUTIGE_EXTS = {".json", ".txt", ".log", ".dat"}   # 18.10.2026: .dat (Dashcam-GPS) nur mit passendem Inhalt

# 25.09.2026 (Klicktest FE-03) — Ordner, in die nur AUSDRÜCKLICH gewählte Dateien
# kommen (der Import-Ordner für „Einzelne Track-Datei“). Dort gilt die Inhalts-
# Vorprüfung nicht: Wer eine .txt/.json bewusst importiert, soll erfahren, dass sie
# keinen Track enthält — als Eintrag in der Liste nicht lesbarer Dateien, wie ein
# leeres GPX. Sonst verschwand sie kommentarlos. Die App trägt den Ordner beim Start
# ein (aufgelöster Pfad).
EXPLIZITE_ORDNER: set = set()

# Ordner, die beim Einlesen übersprungen werden — dort liegen App-interne
# Kopien, die sonst als Dubletten der echten Touren auftauchen.
SKIP_DIR_NAMES = {
    "sessions",          # GPX-Schnappschüsse der App
    "_imports",          # konvertierte Fremdformate
    "_renders",
    "node_modules",
    ".git",
}

THUMB_W, THUMB_H = 360, 200

# Wie lange eine Tour im Archiv bleibt, deren Datei nicht auffindbar ist.
# Gedacht für die externe Platte im Schrank: sie bleibt sichtbar, zählt in der
# Statistik mit und ist als „gerade nicht erreichbar" gekennzeichnet.
MISSING_DROP_DAYS = 90


# ── Datenbank ────────────────────────────────────────────────────────────────

_SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT
);

CREATE TABLE IF NOT EXISTS folders (
    path       TEXT PRIMARY KEY,
    added_at   TEXT,
    recursive  INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS tracks (
    path          TEXT PRIMARY KEY,
    folder        TEXT,
    filename      TEXT,
    mtime         REAL,
    size          INTEGER,

    track_hash    TEXT,
    geo_hash      TEXT,

    name          TEXT,
    started_at    TEXT,
    ended_at      TEXT,
    year          INTEGER,

    distance_m    REAL,
    duration_s    REAL,
    moving_time_s REAL,
    ascent_m      REAL,
    descent_m     REAL,
    ele_min       REAL,
    ele_max       REAL,
    max_speed_kmh REAL,
    avg_speed_kmh REAL,

    n_points      INTEGER,
    n_segments    INTEGER,
    has_time      INTEGER,
    has_ele       INTEGER,
    sensors       TEXT,

    min_lat REAL, max_lat REAL, min_lon REAL, max_lon REAL,
    center_lat REAL, center_lon REAL,

    activity      TEXT,
    source        TEXT,
    source_url    TEXT,
    planned       INTEGER DEFAULT 0,

    place         TEXT DEFAULT '',
    country       TEXT DEFAULT '',
    region        TEXT DEFAULT '',

    thumb         TEXT DEFAULT '',
    -- v0.9.494: Datei gerade nicht auffindbar (externe Platte abgezogen, Ordner
    -- umgezogen). Statt die Tour sofort zu vergessen, wird sie markiert — sie
    -- bleibt sichtbar, zählt weiter mit und verschwindet erst nach
    -- MISSING_DROP_DAYS. Leer = alles in Ordnung.
    missing_since TEXT DEFAULT '',
    -- v0.9.487: vereinfachter Streckenverlauf als JSON [[lon,lat],…] (max 80
    -- Punkte, 5 Nachkommastellen). Reicht für die Übersichtskarte über alle
    -- Touren und fürs Karten-Vorschaubild — die volle Datei dafür zu öffnen
    -- wäre bei 700 Touren undenkbar.
    geom          TEXT DEFAULT '',
    -- v0.9.487: gecachtes Karten-Vorschaubild (Mapbox Static Images, einmal
    -- geladen, danach lokal) und ein selbst gewähltes Bild.
    map_thumb     TEXT DEFAULT '',
    indexed_at    TEXT,
    error         TEXT DEFAULT '',
    -- v0.9.497: WARUM die Datei nicht gelesen werden konnte. `no_points` heißt
    -- „gelesen, aber ohne Koordinaten" — bei FIT der Regelfall für Rolle, Kraft
    -- und Bahnschwimmen. Das ist kein Defekt und wird getrennt gezeigt.
    -- `broken` ist alles andere. Leer = kein Fehler.
    error_kind    TEXT DEFAULT '',

    -- v0.9.489: gemacht (aufgezeichnet) oder nur geplant — generisch erkannt,
    -- `recorded_src` sagt woran. `recorded_user` ist die Hand-Korrektur des
    -- Nutzers (NULL = automatisch) und zählt zu den Nutzer-Eingaben.
    recorded      INTEGER DEFAULT 1,
    recorded_src  TEXT DEFAULT '',

    -- Nutzer-Eingaben. Werden beim Neu-Einlesen NICHT überschrieben.
    fav           INTEGER DEFAULT 0,
    tags          TEXT DEFAULT '',
    note          TEXT DEFAULT '',
    cover         TEXT DEFAULT '',
    recorded_user INTEGER DEFAULT NULL,
    -- v0.9.491: eigener Name (leer = Name aus der Datei) und „ausgeblendet".
    -- Ausblenden statt löschen ist der schonende Weg für Touren, die man nicht
    -- mehr sehen will, aber auch nicht verlieren möchte.
    display_name  TEXT DEFAULT '',
    hidden        INTEGER DEFAULT 0
);

-- v0.9.489: Sammlungen — mehrere Touren als eine Einheit (Mehrtagestour,
-- Reise, Themenserie). Eine Tour darf in beliebig vielen Sammlungen liegen.
CREATE TABLE IF NOT EXISTS collections (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    note       TEXT DEFAULT '',
    created_at TEXT
);

-- v0.9.493: Zugehörigkeit hängt am Streckenverlauf, nicht am Dateipfad —
-- sonst ist die Mehrtagestour weg, sobald der Ordner einmal abgemeldet oder
-- die Datei umbenannt wurde.
CREATE TABLE IF NOT EXISTS collection_items (
    collection_id INTEGER NOT NULL,
    geo_hash      TEXT NOT NULL,
    sort_index    INTEGER DEFAULT 0,
    PRIMARY KEY (collection_id, geo_hash)
);

CREATE INDEX IF NOT EXISTS idx_colitems_col ON collection_items(collection_id);

-- v0.9.493: Alles, was der NUTZER zu einer Tour gesagt hat, hängt nicht mehr
-- am Dateipfad, sondern am Streckenverlauf (`geo_hash`). Grund: der Datei-Index
-- ist flüchtig — ein Ordner wird abgemeldet, eine Datei umbenannt, verschoben,
-- doppelt exportiert. Die Bewertung „das ist meine Lieblingsrunde" darf davon
-- nicht abhängen. Diese Tabelle wird beim Entfernen eines Ordners NICHT
-- angefasst und überlebt jedes Neu-Einlesen; sie ist winzig (ein paar hundert
-- Byte je Tour).
CREATE TABLE IF NOT EXISTS track_meta (
    geo_hash      TEXT PRIMARY KEY,
    fav           INTEGER DEFAULT 0,
    tags          TEXT DEFAULT '',
    note          TEXT DEFAULT '',
    cover         TEXT DEFAULT '',
    recorded_user INTEGER DEFAULT NULL,
    display_name  TEXT DEFAULT '',
    hidden        INTEGER DEFAULT 0,
    -- Vom Nutzer gewählte Fortbewegungsart. Leer = die Schätzung aus Name und
    -- Tempo gilt (_guess_activity). Wer einmal korrigiert, korrigiert für immer:
    -- der Wert hängt am geo_hash und überlebt Neu-Einlesen, Umbenennen und
    -- Verschieben. Wunsch eines Beta-Testers, v0.9.496.
    activity_user TEXT DEFAULT '',
    -- Eigene Track-Farbe für die Übersichtskarte im Archiv (#rrggbb). Leer =
    -- automatisch aus dem Streckenverlauf abgeleitet, damit benachbarte Touren
    -- nicht alle gleich aussehen. Gilt NUR im Archiv — Animator und Tour-Map
    -- haben ihre eigene Farbwahl je Projekt.
    color         TEXT DEFAULT '',
    last_name     TEXT DEFAULT '',
    first_seen    TEXT,
    last_seen     TEXT
);

CREATE INDEX IF NOT EXISTS idx_tracks_started ON tracks(started_at);
CREATE INDEX IF NOT EXISTS idx_tracks_dist    ON tracks(distance_m);
CREATE INDEX IF NOT EXISTS idx_tracks_geo     ON tracks(geo_hash);
CREATE INDEX IF NOT EXISTS idx_tracks_hash    ON tracks(track_hash);
CREATE INDEX IF NOT EXISTS idx_tracks_folder  ON tracks(folder);
"""

# Spalten, die beim Neu-Einlesen aktualisiert werden (alles außer den
# Nutzer-Eingaben fav/tags/note).
_TECH_COLS = [
    "folder", "filename", "mtime", "size", "track_hash", "geo_hash", "name",
    "started_at", "ended_at", "year", "distance_m", "duration_s",
    "moving_time_s", "ascent_m", "descent_m", "ele_min", "ele_max",
    "max_speed_kmh", "avg_speed_kmh", "n_points", "n_segments", "has_time",
    "has_ele", "sensors", "min_lat", "max_lat", "min_lon", "max_lon",
    "center_lat", "center_lon", "activity", "source", "source_url", "planned",
    "recorded", "recorded_src", "thumb", "geom", "indexed_at", "error",
    "error_kind",
    # v0.9.493: das gecachte Kartenbild gehört zum technischen Teil — es hängt
    # am Geo-Hash und wird beim Einlesen aus dem Cache wiederhergestellt.
    # `cover` NICHT hier: das ist eine Nutzer-Eingabe und kommt aus track_meta.
    "map_thumb",
    # v0.9.501: FIT-Tour-Ebene. Technisch, weil beides direkt aus der Datei
    # kommt und bei jedem Einlesen neu entsteht — keine Nutzer-Eingabe.
    "fitmeta", "fit_profile",
    # 02.09.2026: 1 = unsere Kopie im Versionsspeicher, 0 = Datei des Nutzers.
    # Technisch, weil es am Fundort hängt und beim Einlesen entsteht.
    "speicher",
    # 10.09.2026 — Track-Check-Ergebnis entsteht beim Einlesen.
    "check_json", "check_stufe", "check_ts",
    # 19.10.2026 — Tourtag in der Ortszeit (abgeleitet aus Startzeit + Startpunkt).
    "tag_lokal", "tz_minuten",
    # 18.12.2026 — der Name aus der Datei-Innenseite, roh. `name` ist daraus
    # abgeleitet (je nach Einstellung „Tourname aus“) und lässt sich so ohne
    # erneutes Lesen der Dateien umstellen.
    "name_innen",
]

# Spalten, die eine ältere Datenbank noch nicht hat. Beim Öffnen nachgezogen —
# eine bestehende Sammlung soll nicht neu aufgebaut werden müssen.
_ADD_COLS = [
    # ── 02.09.2026, Bibliotheks-Umbau Schnitt 2 ────────────────────
    # Die Identität einer Tour ist nicht mehr ihr Dateipfad. `tour_id` sagt,
    # zu welcher Tour diese Datei gehört; `haupt` markiert die eine Zeile je
    # Tour, die das Archiv zeigt. Alle anderen Zeilen derselben Tour sind
    # weiterhin da — sie sind ihre Herkunft (Fundorte und ältere Versionen),
    # nur eben keine eigene Kachel mehr.
    ("tour_id", "TEXT DEFAULT ''"),
    ("haupt", "INTEGER DEFAULT 1"),
    # 02.09.2026, Audit — „ist das unsere Kopie im Versionsspeicher?"
    # Vorher wurde das an der Endung `.gpx.gz` festgemacht. Das ging so lange
    # gut, wie NUR wir solche Dateien hatten; seit beobachtete Ordner ebenfalls
    # `.gpx.gz` einlesen (Strava-Exporte, Logger), wäre die Datei eines Nutzers
    # fälschlich als unser Speicher gezählt — und beim Aufräumen sogar aus dem
    # Archiv gelöscht worden.
    ("speicher", "INTEGER DEFAULT 0"),
    ("geom", "TEXT DEFAULT ''"),
    ("color", "TEXT DEFAULT ''"),
    ("map_thumb", "TEXT DEFAULT ''"),
    ("cover", "TEXT DEFAULT ''"),
    ("recorded", "INTEGER DEFAULT 1"),
    ("recorded_src", "TEXT DEFAULT ''"),
    ("recorded_user", "INTEGER DEFAULT NULL"),
    ("display_name", "TEXT DEFAULT ''"),
    ("hidden", "INTEGER DEFAULT 0"),
    # v0.9.494: seit wann die Datei nicht auffindbar ist (leer = alles gut).
    ("missing_since", "TEXT DEFAULT ''"),
    # v0.9.497: „ohne Strecke" vs. „kaputt" — siehe Schema.
    ("error_kind", "TEXT DEFAULT ''"),
    # v0.9.501: die Tour-Ebene aus FIT, roh und gefiltert (JSON). Roh, weil der
    # Neu-Import der teure Teil ist — 4835 Dateien noch einmal einzulesen, nur
    # weil uns später ein Feld einfällt, will niemand. Gezeigt wird nur der
    # kuratierte Auszug (`core.fitmeta.ANZEIGE`).
    ("fitmeta", "TEXT DEFAULT ''"),
    # 23.08.2026 — aus mehreren Touren zusammengeführt (core/merge.py). Eigene
    # Art, nicht bloß eine Sammlung: Liste UND Statistik müssen sie auslassen,
    # sonst zählen die Kilometer der Quelltouren ein zweites Mal.
    ("merged", "INTEGER DEFAULT 0"),
    # Der frei vergebene Profilname des Geräts („Gravel", „Rennrad", „Commute").
    # Eigene Spalte statt in `tags`: `tags` gehört dem Nutzer, und ein Neu-Scan
    # darf dessen Eingaben nicht überschreiben.
    ("fit_profile", "TEXT DEFAULT ''"),
    # 10.09.2026 — Track-Check: die gezählten Befunde je
    # Datei (JSON-Liste), die höchste Stufe (rot/gelb/grau/leer) und wann
    # geprüft wurde (leer = noch nie). Nichts davon läuft ungefragt: Import,
    # „Prüfen", „Alle prüfen" und die einmalige Frage nach dem Update.
    ("check_json", "TEXT DEFAULT ''"),
    ("check_stufe", "TEXT DEFAULT ''"),
    ("check_ts", "TEXT DEFAULT ''"),
    # „Ist so in Ordnung": abgewählte Befund-Arten (Kommaliste). Nutzer-Eingabe,
    # Wahrheit steht in `track_meta.check_ok` (je geo_hash — eine neue Version
    # wird frisch geprüft und hat ihre eigene Liste).
    ("check_ok", "TEXT DEFAULT ''"),
    # 19.10.2026 — Kalendertag der Tour in der ORTSZEIT ihres Startpunkts
    # ('JJJJ-MM-TT') und der Versatz zu UTC dort (Minuten). Vorher wurde der Tag
    # aus dem UTC-Text von `started_at` geschnitten: eine Tour, die in Norwegen
    # um 00:44 Uhr begann (22:44 UTC), stand im Datumsbaum einen Tag zu früh.
    # Abgeleitet, keine Nutzer-Eingabe — `_migrate_tag_lokal` füllt Altbestände.
    ("tag_lokal", "TEXT DEFAULT ''"),
    ("tz_minuten", "INTEGER DEFAULT NULL"),
    # 18.12.2026 — roher Innen-Name (NULL = Zeile von vor dieser Spalte).
    ("name_innen", "TEXT DEFAULT NULL"),
]


# Die Verbindung wird mit `check_same_thread=False` geöffnet (das Einlesen
# läuft in einem eigenen Thread) — sie ist damit aber NICHT nebenläufig
# benutzbar. Zwei gleichzeitige Abfragen über dieselbe Verbindung liefern
# vermischte Zeilen: in v0.9.492 kam aus einer Monats-Abfrage plötzlich NULL
# zurück, weil die Seitenleiste ihre Statistik parallel zur Trefferliste holte.
# Ein Modul-Lock reicht — die App hat genau ein Archiv, und die Abfragen sind
# Millisekunden-Sache.
class _ZeitSperre:
    """Die Bibliotheks-Sperre (RLock) mit Messung (15.10.2026, Marc: „Überlegen wir mal, wie wir die ganze Datenbank
    beschleunigen können. Das ist einfach zu langsam.“). MacBook-Log: ein Render stand 6 min bei 2 %, weil
    `library_folders` 159 s auf diese Sperre wartete — gehalten vom Foto-Scan. Statt zu raten: wer sie länger als
    MELDEN_S hält oder darauf wartet, steht mit Faden und Stelle im Log (`[sperre] …`).

    Verhält sich wie threading.RLock (acquire mit blocking/timeout, release, with). `repr` nennt `owner=<Faden>` wie
    das RLock — der Hänger-Melder (app._sperre_halter) liest den Halter daraus."""
    MELDEN_S = 1.0

    def __init__(self):
        self._l = threading.RLock()
        self._owner = 0
        self._tiefe = 0
        self._seit = 0.0
        self._wo = ""

    @staticmethod
    def _stelle() -> str:
        """Die ersten zwei Aufrufer außerhalb dieser Klasse und contextlib/functools (Datei:Zeile Funktion)."""
        import sys as _sys
        f = _sys._getframe(2)
        teile = []
        while f is not None and len(teile) < 2:
            co = f.f_code
            name = co.co_filename.replace("\\", "/")
            if not (name.endswith(("/contextlib.py", "/functools.py", "/threading.py")) or co.co_name in ("wrapper", "__enter__", "acquire")):
                teile.append(f"{name.rsplit('/', 2)[-2] + '/' if '/core/' in name else ''}{name.rsplit('/', 1)[-1]}:{f.f_lineno} {co.co_name}")
            f = f.f_back
        return " ← ".join(teile)

    def acquire(self, blocking: bool = True, timeout: float = -1) -> bool:
        ich = threading.get_ident()
        if self._owner == ich:                       # verschachtelt: nichts messen
            self._l.acquire(blocking, timeout)
            self._tiefe += 1
            return True
        halter_wo = self._wo
        t0 = time.perf_counter()
        if not self._l.acquire(blocking, timeout):
            return False
        gewartet = time.perf_counter() - t0
        self._owner, self._tiefe, self._seit = ich, 1, time.perf_counter()
        try:
            self._wo = self._stelle()
        except Exception:  # noqa: BLE001 — die Messung darf nie die Arbeit stören
            self._wo = ""
        if gewartet >= self.MELDEN_S:
            log.warning("[sperre] %s wartete %.1f s auf die Bibliothek (%s) — gehalten von: %s",
                        threading.current_thread().name, gewartet, self._wo, halter_wo or "?")
        return True

    def release(self) -> None:
        self._tiefe -= 1
        if self._tiefe <= 0:
            dauer = time.perf_counter() - self._seit
            if dauer >= self.MELDEN_S:
                log.warning("[sperre] %s hielt die Bibliothek %.1f s (%s)", threading.current_thread().name, dauer, self._wo)
            self._owner, self._tiefe = 0, 0
        self._l.release()

    def __enter__(self):
        self.acquire()
        return self

    def __exit__(self, *_a):
        self.release()
        return False

    def __repr__(self) -> str:
        return f"<_ZeitSperre owner={self._owner} count={self._tiefe}>"


_DB_LOCK = _ZeitSperre()
_GEMEINSAM = None   # die gemeinsame Verbindung der Oberfläche (Api._lib) — nur sie braucht _DB_LOCK


def gemeinsam_merken(conn) -> None:
    """15.10.2026 — die App meldet ihre gemeinsame Verbindung. Fäden mit EIGENER Verbindung (Foto-Scan) brauchen die
    Sperre nicht: WAL lässt Lesen und Schreiben parallel laufen. Vorher nahm der Scan sie trotzdem und hielt damit
    minutenlang die ganze Oberfläche an."""
    global _GEMEINSAM
    _GEMEINSAM = conn


def sperre_fuer(conn):
    """_DB_LOCK für die gemeinsame Verbindung, sonst nichts (eigene Verbindung eines Fadens)."""
    import contextlib
    return _DB_LOCK if (_GEMEINSAM is None or conn is _GEMEINSAM) else contextlib.nullcontext()


def _tempo_pragmas(conn) -> None:
    """15.10.2026 — Zwischenspeicher passend zur Größe: SQLite nimmt von sich aus 2 MB Cache; die Bibliothek hat mit
    einer halben Million Fotos Hunderte MB — ohne Platz wird ständig von der Platte nachgelesen (besonders, wenn ein
    Render den Arbeitsspeicher braucht). 64 MB Cache je Verbindung, Speicher-Mapping bis 256 MB, Hilfstabellen im RAM."""
    for sql in ("PRAGMA cache_size=-65536", "PRAGMA mmap_size=268435456", "PRAGMA temp_store=MEMORY"):
        try:
            conn.execute(sql)
        except sqlite3.Error as e:
            log.info("library: %s nicht möglich (%s)", sql, e)


def _locked(fn):
    """Serialisiert jeden Zugriff auf die Archiv-Datenbank."""
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        with _DB_LOCK:
            return fn(*args, **kwargs)
    return wrapper


def open_db_lesend(db_path: Path) -> sqlite3.Connection:
    """13.10.2026 — Archiv NUR LESEND öffnen (Kommandozeile, core/cli): kein Anlegen, keine Migration, kein Schreiben;
    darf neben der laufenden App offen sein (WAL). Freitextsuche wie in open_db (rz_norm, FTS, Dokumente)."""
    global _FTS_OK, _DOKUMENTE_DA
    from urllib.parse import quote
    db_path = Path(db_path)
    if not db_path.is_file():
        raise FileNotFoundError(str(db_path))
    conn = sqlite3.connect(f"file:{quote(str(db_path))}?mode=ro", uri=True, check_same_thread=False, timeout=30.0)
    _STATS_CACHE.clear()
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=30000")
    _tempo_pragmas(conn)
    try:
        conn.create_function("rz_norm", 1, _norm, deterministic=True)
    except TypeError:
        conn.create_function("rz_norm", 1, _norm)
    namen = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')")}
    _FTS_OK = "tracks_fts" in namen
    _tag_spalte_pruefen(conn)
    try:
        _DOKUMENTE_DA = "tour_dokumente" in namen and bool(conn.execute("SELECT 1 FROM tour_dokumente LIMIT 1").fetchone())
    except sqlite3.Error:
        _DOKUMENTE_DA = False
    return conn


def open_db(db_path: Path) -> sqlite3.Connection:
    """Öffnet (und erstellt) die Archiv-Datenbank."""
    db_path = Path(db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    # `timeout` statt sofortigem Aufgeben: die App hält mehrere Verbindungen
    # (Oberfläche, Scan-Faden, Fotobestand). Ohne Wartezeit stirbt der
    # Hintergrundlauf schon beim Öffnen mit „database is locked", sobald die
    # Oberfläche gerade schreibt — genau das ist am 12.09.2026 passiert: Der
    # Foto-Scan lief zwei Sekunden und war weg, ohne dass jemand etwas sah.
    conn = sqlite3.connect(str(db_path), check_same_thread=False, timeout=30.0)
    # Neue Verbindung = Statistik-Zwischenspeicher leeren: `id(conn)` einer
    # geschlossenen Verbindung kann wiederverwendet werden (siehe `stats`).
    _STATS_CACHE.clear()
    conn.row_factory = sqlite3.Row
    try:
        # WAL: Lesen und Schreiben sperren sich nicht mehr gegenseitig. Auf
        # Netzlaufwerken kann SQLite das nicht — dann bleibt es beim alten
        # Journal, und die Wartezeit oben trägt den Rest.
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
    except sqlite3.Error as e:
        log.info("library: WAL nicht möglich (%s) — Journal bleibt", e)
    conn.execute("PRAGMA busy_timeout=30000")
    _tempo_pragmas(conn)
    # Die Freitextsuche gehört ins SQL, nicht hinterher in Python: sonst filtert
    # die Liste anders als `stats()` zählt („2 Touren … 16.314 km"). SQLite kann
    # kein akzent-unempfindliches LIKE, also reichen wir `_norm` als Funktion
    # hinein — bei ein paar tausend Zeilen kostet das nichts.
    try:
        conn.create_function("rz_norm", 1, _norm, deterministic=True)
    except TypeError:  # ältere SQLite-Bindings kennen `deterministic` nicht
        conn.create_function("rz_norm", 1, _norm)
    conn.executescript(_SCHEMA)
    # Der bisherige Schema-Stand muss VOR dem Überschreiben gelesen werden —
    # sonst steht dort schon die neue Nummer und keine Migration liefe je an.
    _alt = conn.execute("SELECT value FROM meta WHERE key = 'schema'").fetchone()
    try:
        schema_alt = int(_alt["value"]) if _alt else 0
    except (TypeError, ValueError):
        schema_alt = 0
    have = {r["name"] for r in conn.execute("PRAGMA table_info(tracks)").fetchall()}
    for col, decl in _ADD_COLS:
        if col not in have:
            conn.execute(f"ALTER TABLE tracks ADD COLUMN {col} {decl}")
            log.info("library: Spalte %s nachgetragen", col)
    # 02.09.2026 (Beta-Tester: „Sortieren in der Liste ist sehr träge geworden"):
    # `tour_id` kam mit dem Bibliotheks-Umbau dazu und wird seither in ZWEI
    # Unterabfragen JE ZEILE benutzt (Fundorte und Versionen der Tour). Ohne
    # Index heißt das je Zeile ein voller Durchlauf der Tabelle — an einem
    # echten Archiv mit 717 Zeilen gemessen: **444 ms statt 2 ms** für eine
    # Seite der Liste. MUSS nach den ALTER TABLEs stehen, sonst gibt es die
    # Spalte noch nicht.
    conn.execute("CREATE INDEX IF NOT EXISTS idx_tracks_tour ON tracks(tour_id)")
    _tag_spalte_pruefen(conn)
    # 14.09.2026 (Nacht-Review): Fehler-Zeilen sind wenige, gesucht werden sie aber
    # bei jedem Start (`_migrate_error_kind`: zwei volle Durchläufe) und bei jeder
    # Statistik (`n_failed`, `n_nogps`). Ein Teil-Index nur über diese Zeilen kostet
    # fast nichts und macht die Abfragen unabhängig von der Archivgröße.
    conn.execute("CREATE INDEX IF NOT EXISTS idx_tracks_fehler ON tracks(error) WHERE error != ''")
    # 19.10.2026 — Datumsbaum und Zeitraum-Filter gehen über den Ortstag.
    conn.execute("CREATE INDEX IF NOT EXISTS idx_tracks_tag ON tracks(tag_lokal)")
    # 30.11.2026 — nie zurückstufen: Öffnete eine ältere App-Fassung die Datenbank, setzte sie die Nummer auf ihren
    # Stand zurück, und die neue ließ danach alle einmaligen Migrationen erneut laufen (z. B. alle FIT-Touren neu
    # einlesen). Gelesen wird `schema_alt` oben weiterhin vor diesem Schreiben.
    conn.execute(
        "INSERT INTO meta(key, value) VALUES('schema', ?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (str(max(schema_alt, SCHEMA_VERSION)),),
    )
    _migrate_meta_spalten(conn)
    _migrate_meta(conn)
    _migrate_collection_items(conn)
    _migrate_error_kind(conn)
    _migrate_fit_neu_lesen(conn, schema_alt)
    _migrate_drohne(conn, schema_alt)
    _migrate_hoehe_null(conn, schema_alt)
    _migrate_tag_lokal(conn)
    _migrate_status_anhang(conn)
    if "speicher" not in have:
        # Zum Zeitpunkt dieser Migration gibt es `.gpx.gz` nur als unsere
        # Kopien — Nutzer-Dateien mit dieser Endung liest das Archiv erst ab
        # heute ein. Danach entscheidet die Spalte, nicht die Endung.
        n = conn.execute("UPDATE tracks SET speicher = 1 "
                         "WHERE path LIKE '%.gpx.gz'").rowcount or 0
        if n:
            log.info("library: %d Speicher-Zeile(n) markiert", n)
    _fts_einrichten(conn)
    # 12.09.2026 — der Foto-Bestand liegt in derselben Datenbank
    # (Marc: „in die bestehende"). Eigenes Modul, eigene Tabellen, damit das
    # Track-Archiv davon nichts wissen muss.
    try:
        from . import fotos as _fotos
        _fotos.schema_anlegen(conn)
    except Exception:
        log.exception("library: Foto-Tabellen konnten nicht angelegt werden")
    # 13.09.2026 (Schritt 4) — Einteilungen einer Tour (Tage, Bewegung,
    # eigene) als Markierung über dem unveränderten Track.
    try:
        from . import einteilung as _einteilung
        _einteilung.schema_anlegen(conn)
        from . import logbuch as _logbuch      # 13.09.2026 — Orts- und POI-Cache (§68 Stufe 3)
        _logbuch.schema_anlegen(conn)
    except Exception:
        log.exception("library: Tabelle der Einteilungen konnte nicht angelegt werden")
    try:
        from . import dokumente as _dok         # 12.10.2026 — Dokumente zur Tour (PDF, Text …)
        _dok.schema_anlegen(conn)
    except Exception:
        log.exception("library: Tabelle der Tour-Dokumente konnte nicht angelegt werden")
    conn.commit()
    return conn


# ── 22.08.2026 — Volltext-Index (FTS5, Trigramm) ─────────────────────────────
# Die Freitextsuche lief als `rz_norm(<9 Spalten>) LIKE '%…%'` über JEDE Zeile
# — eine Python-Funktion pro Zeile und Suchwort, bei jedem Tastendruck. Der
# Index hält denselben Text (vorbereitet wie `_norm`: klein, ohne Akzente) als
# Trigramme; Teilwort-Treffer bleiben erhalten („ritz" findet „Müritz"). Die
# Pflege übernehmen Trigger in SQLite selbst, ohne Python-Funktion — so kann
# auch eine Verbindung ohne `rz_norm` schreiben, ohne den Index zu brechen.
# Fällt die SQLite-Version (Trigramm + remove_diacritics ab 3.45) zu alt aus,
# bleibt alles beim LIKE-Weg (`_FTS_OK = False`).
_FTS_OK = False
_FTS_HAY_SQL = ("COALESCE(display_name,'') || ' ' || COALESCE(name,'') || ' ' || "
                "COALESCE(filename,'') || ' ' || COALESCE(tags,'') || ' ' || "
                "COALESCE(note,'') || ' ' || COALESCE(place,'') || ' ' || "
                "COALESCE(country,'') || ' ' || COALESCE(region,'') || ' ' || "
                "COALESCE(fit_profile,'')")


# 14.09.2026 (Nacht-Review, 20 000 Touren gemessen): Der Änderungs-Trigger lief
# bei JEDEM UPDATE auf `tracks` — auch wenn nur Kartenbild, Track-Check oder
# Favorit geändert wurden — und löschte dann per `path` aus dem FTS-Index. `path`
# ist dort UNINDEXED, das Löschen ist also ein voller Durchlauf des Index: 4 ms je
# Zeile, 200 Kartenbilder = 0,8 s, „Alle prüfen" über 20 000 Touren = über eine
# Minute nur für den Index. Jetzt feuert er nur, wenn sich der durchsuchbare Text
# (oder der Pfad) wirklich ändert. Inhalt des Index bleibt exakt derselbe.
_FTS_SPALTEN = ("display_name", "name", "filename", "tags", "note", "place",
                "country", "region", "fit_profile")


def _fts_trigger_au_sql() -> str:
    neu_sql = _FTS_HAY_SQL.replace("COALESCE(", "COALESCE(new.")
    alt_sql = _FTS_HAY_SQL.replace("COALESCE(", "COALESCE(old.")
    return (f"CREATE TRIGGER tracks_fts_au AFTER UPDATE OF path, {', '.join(_FTS_SPALTEN)} "
            f"ON tracks WHEN old.path IS NOT new.path OR ({alt_sql}) IS NOT ({neu_sql}) BEGIN\n"
            f"  DELETE FROM tracks_fts WHERE path = old.path;\n"
            f"  INSERT INTO tracks_fts(path, hay) VALUES (new.path, {neu_sql});\n"
            f"END;")


def _fts_trigger_au_aktualisieren(conn: sqlite3.Connection) -> bool:
    """Alten (immer feuernden) Änderungs-Trigger gegen den gezielten tauschen.

    True = neu angelegt. SQLite speichert den Text ohne abschließendes `;`,
    deshalb wird ohne Semikolon/Leerraum am Ende verglichen."""
    r = conn.execute("SELECT sql FROM sqlite_master WHERE type='trigger' "
                     "AND name='tracks_fts_au'").fetchone()
    soll = _fts_trigger_au_sql()
    if r is not None and (r[0] or "").rstrip("; \n") == soll.rstrip("; \n"):
        return False
    conn.execute("DROP TRIGGER IF EXISTS tracks_fts_au")
    conn.execute(soll)
    if r is not None:
        log.info("library: Volltext-Trigger auf gezieltes Feuern umgestellt")
    return True


def _fts_einrichten(conn: sqlite3.Connection) -> None:
    global _FTS_OK
    try:
        da = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='tracks_fts'").fetchone()
        if not da:
            conn.execute("CREATE VIRTUAL TABLE tracks_fts USING fts5("
                         "path UNINDEXED, hay, tokenize=\"trigram remove_diacritics 1\")")
            neu_sql = _FTS_HAY_SQL.replace("COALESCE(", "COALESCE(new.")
            conn.executescript(f"""
                CREATE TRIGGER IF NOT EXISTS tracks_fts_ai AFTER INSERT ON tracks BEGIN
                  INSERT INTO tracks_fts(path, hay) VALUES (new.path, {neu_sql});
                END;
                CREATE TRIGGER IF NOT EXISTS tracks_fts_ad AFTER DELETE ON tracks BEGIN
                  DELETE FROM tracks_fts WHERE path = old.path;
                END;
            """)
            conn.execute(f"INSERT INTO tracks_fts(path, hay) SELECT path, {_FTS_HAY_SQL} FROM tracks")
            log.info("library: Volltext-Index angelegt (%d Touren)",
                     conn.execute("SELECT COUNT(*) FROM tracks_fts").fetchone()[0])
        _fts_trigger_au_aktualisieren(conn)
        # Selbsttest: remove_diacritics greift? (sonst lieber LIKE)
        conn.execute("SELECT 1 FROM tracks_fts WHERE tracks_fts MATCH '\"abc\"' LIMIT 1").fetchall()
        _FTS_OK = True
    except sqlite3.Error as e:
        _FTS_OK = False
        log.warning("library: Volltext-Index nicht verfügbar (%s) — Suche läuft über LIKE", e)


def _fts_anfrage(woerter: list[str]) -> str:
    """Suchwörter (bereits normalisiert, ≥ 3 Zeichen) → FTS5-MATCH-Ausdruck."""
    return " AND ".join('"' + w.replace('"', '""') + '"' for w in woerter)


def _migrate_fit_neu_lesen(conn: sqlite3.Connection, schema_alt: int) -> None:
    """Einmalig: bestehende FIT-Zeilen zum erneuten Einlesen vormerken (v0.9.501).

    Der Scan überspringt Dateien, deren Zeit und Größe unverändert sind — er
    öffnet sie gar nicht erst. Für ein bestehendes Archiv hieße das: die neue
    Tour-Ebene (Ø-Puls, Sportart aus der Datei, Gerät) bliebe für immer leer,
    und die Fortbewegungsart käme weiter aus dem Dateinamen. Ein Nutzer mit 4835
    Touren müsste alles von Hand neu einlesen, um an Daten zu kommen, die längst
    in seinen Dateien stehen.

    Deshalb wird bei genau diesem Schema-Sprung die gemerkte Änderungszeit der
    FIT-Zeilen auf 0 gesetzt. Beim nächsten Einlesen sehen sie „verändert" aus
    und werden einmal neu gelesen — danach greift der Cache wieder normal.

    Nur FIT: alle anderen Formate haben keine Tour-Ebene, die müssten umsonst
    durch die Mühle.
    """
    if schema_alt <= 0 or schema_alt >= 2:
        return      # frische Datenbank oder schon migriert
    cur = conn.execute(
        "UPDATE tracks SET mtime = 0 WHERE lower(filename) LIKE '%.fit'")
    if cur.rowcount:
        log.info("library: %d FIT-Touren zum Neu-Einlesen vorgemerkt "
                 "(Tour-Ebene, v0.9.501)", cur.rowcount)


def _migrate_drohne(conn: sqlite3.Connection, schema_alt: int) -> None:
    """Einmalig (10.11.2026, Schema 2 → 3): Drohnenflüge in bestehenden Archiven als „drohne“ einordnen.

    Der Scan öffnet unveränderte Dateien nicht — ohne diesen Schritt blieben schon eingelesene Flüge bei der alten
    Schätzung (meist „motorrad“ oder „auto“ nach dem Tempo). DJI-Untertitel und KML (DJI-Mission) werden einmal neu
    gelesen (wenige, kleine Dateien); bei GPX steht der Ersteller schon in `source` — dort reicht ein Umstellen. Von Hand
    gewählte Fortbewegungen (`track_meta.activity_user`) bleiben, wie sie sind."""
    if schema_alt <= 0 or schema_alt >= 3:
        return      # frische Datenbank oder schon migriert
    n1 = conn.execute("UPDATE tracks SET mtime = 0 WHERE lower(filename) LIKE '%.srt' "
                      "OR lower(filename) LIKE '%.kml'").rowcount or 0
    n2 = 0
    for r in conn.execute("SELECT path, source FROM tracks WHERE source != '' AND activity != 'drohne'").fetchall():
        if _drohnen_quelle(r["source"] or "", ""):
            n2 += conn.execute(
                "UPDATE tracks SET activity = 'drohne' WHERE path = ? AND NOT EXISTS (SELECT 1 FROM track_meta m "
                "WHERE m.geo_hash = tracks.geo_hash AND COALESCE(m.activity_user, '') != '')", (r["path"],)).rowcount or 0
    if n1 or n2:
        log.info("library: Drohne — %d SRT/KML zum Neu-Einlesen vorgemerkt, %d Flüge aus Drohnen-Apps umgestellt", n1, n2)


def _migrate_hoehe_null(conn: sqlite3.Connection, schema_alt: int) -> None:
    """Einmalig (11.11.2026, Schema 3 → 4): Touren, deren Höhe überall genau 0 m ist, neu einlesen.

    Manche Geräte schreiben „0 m“ an jeden Punkt, wenn sie keine Höhe kennen. Das Einlesen wertet das jetzt als
    „keine Höhe“ (Strich statt „0 m“, Knopf „Höhen aus dem Gelände ergänzen“). Schon eingelesene Touren stünden
    sonst weiter mit „0 m“ im Archiv — der Scan öffnet unveränderte Dateien nicht, und beim Start liest die App
    nicht von selbst neu ein (Klicktest 11.11.: nur vormerken ließ „+0 m“ stehen). Deshalb die Höhenwerte gleich
    hier auf „keine Höhe“ setzen (Auf-/Abstieg sind bei lauter 0 ohnehin 0) und zusätzlich vormerken, damit das
    nächste Einlesen den Rest der Zeile auffrischt. Betroffen sind nur Zeilen mit Höchst- UND Tiefstwert 0."""
    if schema_alt <= 0 or schema_alt >= 4:
        return      # frische Datenbank oder schon migriert
    n = conn.execute("UPDATE tracks SET ele_max = NULL, ele_min = NULL, mtime = 0 "
                     "WHERE ele_max = 0 AND ele_min = 0").rowcount or 0
    if n:
        log.info("library: %d Touren mit Höhe überall 0 m zum Neu-Einlesen vorgemerkt", n)


# 19.10.2026 — Der Tourtag (Datumsbaum, Zeitraum, Monats-/Wochen-Statistik) kommt
# aus `tag_lokal`. Nur ein Archiv, das noch nie mit dieser Version geöffnet wurde
# und NUR LESEND offen ist (Kommandozeile), hat die Spalte nicht — dann der alte
# UTC-Schnitt, statt mit „no such column" auszusteigen.
_TAG_SQL = "tag_lokal"


def _tag_spalte_pruefen(conn: sqlite3.Connection) -> None:
    global _TAG_SQL, _SPALTEN_OHNE_GEOM_CACHE
    # Spaltenliste je geöffnetem Archiv neu bestimmen — ein anderes (älteres) Archiv hat andere Spalten.
    _SPALTEN_OHNE_GEOM_CACHE = None
    try:
        have = {r[1] for r in conn.execute("PRAGMA table_info(tracks)").fetchall()}
    except sqlite3.Error:
        have = set()
    _TAG_SQL = "tag_lokal" if "tag_lokal" in have else "substr(started_at, 1, 10)"


def _startpunkt(geom, center_lat=None, center_lon=None) -> tuple:
    """(lat, lon) des ersten Punkts aus `geom` ([[lon,lat],…] oder JSON-Text), sonst die Mitte."""
    try:
        g = json.loads(geom) if isinstance(geom, str) else geom
        if g:
            lon, lat = float(g[0][0]), float(g[0][1])
            if math.isfinite(lat) and math.isfinite(lon):
                return lat, lon
    except (TypeError, ValueError, IndexError):
        pass
    return center_lat, center_lon


def tag_felder(started_at, lat, lon, land: str = "") -> dict:
    """19.10.2026 — Die abgeleiteten Datumsfelder einer Tour: Ortstag, Versatz, Jahr.

    Eine Tour gehört zu dem Tag, an dem sie am Startpunkt begann — auch wenn sie
    über Mitternacht oder die Datumsgrenze weiterläuft (wie das Logbuch, das die
    Tage ebenfalls ab dem ersten Punkt in Ortszeit zählt). Ohne Zeitstempel: leer."""
    tag, off = _zeitzone.tag_lokal(started_at, lat, lon, land or "")
    if not tag:
        return {"tag_lokal": "", "tz_minuten": None, "year": 0}
    return {"tag_lokal": tag, "tz_minuten": off, "year": int(tag[:4])}


def _tag_nachrechnen(conn: sqlite3.Connection, where: str, args: Iterable = ()) -> int:
    """Ortstag für die Zeilen `where` aus dem gespeicherten Stand neu rechnen (Startzeit, erster
    Punkt von `geom`, Land). Fasst nur abgeleitete Spalten an, nie Nutzer-Eingaben oder Dateien."""
    rows = conn.execute(
        "SELECT path, started_at, center_lat, center_lon, COALESCE(country,'') AS country, "
        "json_extract(CASE WHEN json_valid(geom) THEN geom END, '$[0]') AS g0, "
        f"tag_lokal, tz_minuten, year FROM tracks WHERE {where}", list(args)).fetchall()
    n = 0
    for r in rows:
        if not r["started_at"]:
            continue
        lat, lon = _startpunkt(f"[{r['g0']}]" if r["g0"] else None, r["center_lat"], r["center_lon"])
        f = tag_felder(r["started_at"], lat, lon, r["country"])
        if not f["tag_lokal"]:
            continue
        if (f["tag_lokal"], f["tz_minuten"], f["year"]) == (r["tag_lokal"], r["tz_minuten"], r["year"]):
            continue
        conn.execute("UPDATE tracks SET tag_lokal = ?, tz_minuten = ?, year = ? WHERE path = ?",
                     (f["tag_lokal"], f["tz_minuten"], f["year"], r["path"]))
        n += 1
    return n


def _migrate_tag_lokal(conn: sqlite3.Connection) -> None:
    """19.10.2026 — bestehende Archive bekommen den Ortstag einmal nachgerechnet.

    Selbstbegrenzend: nur Zeilen mit Startzeit und noch leerem `tag_lokal`. Keine
    Datei wird geöffnet — Startzeit, Startpunkt (erster Punkt des gespeicherten
    Verlaufs) und Land stehen schon in der Zeile. Das Jahr wird mitgezogen (eine
    Silvester-Tour kurz nach Mitternacht gehört ins neue Jahr)."""
    try:
        n = _tag_nachrechnen(conn, "COALESCE(tag_lokal,'') = '' AND COALESCE(started_at,'') != ''")
    except sqlite3.Error as e:
        log.warning("library: Ortstag konnte nicht nachgerechnet werden (%s)", e)
        return
    if n:
        log.info("library: Tourtag für %d Tour(en) in Ortszeit nachgerechnet", n)


def _migrate_status_anhang(conn: sqlite3.Connection) -> None:
    """19.10.2026 — Altbestände: Komoots „(Completed)“/„(Planned)“ einmal aus dem Tournamen nehmen.

    Selbstbegrenzend (nur Namen, die auf eine Klammer enden und den Anhang tragen); keine Datei wird angefasst,
    gemacht/geplant steht schon in `recorded`."""
    try:
        rows = conn.execute("SELECT path, name FROM tracks WHERE name LIKE '%)'").fetchall()
        n = 0
        for r in rows:
            neu = name_ohne_status(r[1])
            if neu != r[1]:
                conn.execute("UPDATE tracks SET name = ? WHERE path = ?", (neu, r[0]))
                n += 1
    except sqlite3.Error as e:
        log.warning("library: Status-Anhang im Namen nicht entfernt (%s)", e)
        return
    if n:
        log.info("library: Status-Anhang „(Completed)“ aus %d Tournamen entfernt", n)


def _migrate_error_kind(conn: sqlite3.Connection) -> None:
    """Bestehende Fehler-Zeilen einmalig einsortieren (v0.9.497).

    Ohne das stünde bei jedem, der schon eingelesen hat, weiter „nicht lesbar" —
    bis er von sich aus neu einliest. Die Meldung ist ein fester Satz aus
    `core/imports.py`, das Zuordnen also eindeutig.
    """
    cur = conn.execute(
        "UPDATE tracks SET error_kind = 'no_points' "
        "WHERE error != '' AND COALESCE(error_kind,'') = '' "
        "AND error LIKE '%Keine Track-Punkte%'")
    n = cur.rowcount or 0
    rest = conn.execute(
        "UPDATE tracks SET error_kind = 'broken' "
        "WHERE error != '' AND COALESCE(error_kind,'') = ''").rowcount or 0
    if n or rest:
        log.info("library: Fehler-Zeilen einsortiert — %d ohne Strecke, %d kaputt", n, rest)


def _migrate_meta_spalten(conn: sqlite3.Connection) -> None:
    """Fehlende Spalten in `track_meta` nachziehen (bestehende Archive)."""
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(track_meta)").fetchall()}
    # `tour_id` (02.09.2026): Nutzer-Eingaben hingen bisher am `geo_hash`, also
    # an einer VERSION. Beim Heilen entstand ein neuer Hash und Schlagworte,
    # Favorit und eigener Name der alten Version wurden gelöscht. Sie gehören
    # an die Tour und müssen eine Heilung überleben.
    for name, typ in (("activity_user", "TEXT DEFAULT ''"), ("color", "TEXT DEFAULT ''"),
                      ("tour_id", "TEXT DEFAULT ''"), ("check_ok", "TEXT DEFAULT ''")):
        if name not in cols:
            log.info("library: track_meta.%s wird ergänzt", name)
            conn.execute(f"ALTER TABLE track_meta ADD COLUMN {name} {typ}")


def _migrate_collection_items(conn: sqlite3.Connection) -> None:
    """Sammlungs-Zuordnung von `path` auf `geo_hash` umstellen (v0.9.493)."""
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(collection_items)").fetchall()}
    if "path" not in cols:
        return
    log.info("library: collection_items → geo_hash migrieren")
    conn.execute("ALTER TABLE collection_items RENAME TO collection_items_old")
    conn.execute("""
        CREATE TABLE collection_items (
            collection_id INTEGER NOT NULL,
            geo_hash      TEXT NOT NULL,
            sort_index    INTEGER DEFAULT 0,
            PRIMARY KEY (collection_id, geo_hash)
        )""")
    conn.execute(
        "INSERT OR IGNORE INTO collection_items(collection_id, geo_hash, sort_index) "
        "SELECT ci.collection_id, t.geo_hash, ci.sort_index FROM collection_items_old ci "
        "JOIN tracks t ON t.path = ci.path WHERE t.geo_hash IS NOT NULL AND t.geo_hash != ''")
    conn.execute("DROP TABLE collection_items_old")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_colitems_col ON collection_items(collection_id)")


def _migrate_meta(conn: sqlite3.Connection) -> None:
    """Bestehende Nutzer-Eingaben einmalig in `track_meta` heben.

    Bis v0.9.492 standen Favorit, Schlagwörter, Notiz, Titelbild, Hand-Korrektur,
    eigener Name und „ausgeblendet" in der `tracks`-Zeile — also am Dateipfad.
    Wer einen Ordner abmeldete, verlor sie. Hier werden sie einmalig an den
    `geo_hash` gehängt; danach lebt beides parallel (die Spalten in `tracks`
    bleiben als Anzeige-Cache erhalten und werden aus `track_meta` gefüllt).
    """
    done = conn.execute("SELECT value FROM meta WHERE key = 'meta_migrated'").fetchone()
    if done and done["value"] == "1":
        return
    n = 0
    rows = conn.execute(
        "SELECT geo_hash, name, fav, tags, note, cover, recorded_user, display_name, hidden "
        "FROM tracks WHERE geo_hash IS NOT NULL AND geo_hash != ''").fetchall()
    for r in rows:
        has_input = (r["fav"] or (r["tags"] or "").strip() or (r["note"] or "").strip()
                     or (r["cover"] or "").strip() or r["recorded_user"] is not None
                     or (r["display_name"] or "").strip() or r["hidden"])
        if not has_input:
            continue
        conn.execute(
            "INSERT INTO track_meta(geo_hash, fav, tags, note, cover, recorded_user, "
            "display_name, hidden, last_name, first_seen, last_seen) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(geo_hash) DO NOTHING",
            (r["geo_hash"], r["fav"] or 0, r["tags"] or "", r["note"] or "",
             r["cover"] or "", r["recorded_user"], r["display_name"] or "",
             r["hidden"] or 0, r["name"] or "", _now_iso(), _now_iso()))
        n += 1
    conn.execute("INSERT INTO meta(key, value) VALUES('meta_migrated','1') "
                 "ON CONFLICT(key) DO UPDATE SET value='1'")
    if n:
        log.info("library: %d Nutzer-Einträge nach track_meta übernommen", n)


# ── Beobachtete Ordner ───────────────────────────────────────────────────────

@_locked
def get_folders(conn: sqlite3.Connection) -> list:
    rows = conn.execute(
        "SELECT path, added_at, recursive FROM folders ORDER BY path"
    ).fetchall()
    out = []
    for r in rows:
        p = Path(r["path"])
        out.append({
            "path": r["path"],
            "added_at": r["added_at"] or "",
            "recursive": bool(r["recursive"]),
            "exists": p.is_dir(),
            "n_tracks": conn.execute(
                "SELECT COUNT(*) FROM tracks WHERE folder = ?", (r["path"],)
            ).fetchone()[0],
        })
    return out


@_locked
def add_folder(conn: sqlite3.Connection, path: str, recursive: bool = True) -> bool:
    p = str(Path(path).expanduser().resolve())
    if not Path(p).is_dir():
        return False
    conn.execute(
        "INSERT INTO folders(path, added_at, recursive) VALUES(?,?,?) "
        "ON CONFLICT(path) DO UPDATE SET recursive=excluded.recursive",
        (p, _now_iso(), 1 if recursive else 0),
    )
    conn.commit()
    return True


@_locked
def remove_folder(conn: sqlite3.Connection, path: str, drop_tracks: bool = True) -> None:
    """30.08.2026 (ein Beta-Tester: „am X angeklickt, nichts passiert") —
    der Pfad kommt aus der WebView, die Strings NFC-normalisiert; in der DB
    kann er NFD stehen (NAS/macOS). Ein exaktes `WHERE path = ?` trifft dann
    NICHTS und der Ordner bleibt kommentarlos stehen. Deshalb: Kandidaten
    lesen, unicode-normalisiert vergleichen, mit dem DB-Originalwert löschen."""
    import unicodedata
    kandidaten = {str(Path(path).expanduser().resolve()), str(path)}
    ziel_nfc = {unicodedata.normalize("NFC", k) for k in kandidaten}
    treffer = [r["path"] for r in conn.execute("SELECT path FROM folders").fetchall()
               if r["path"] in kandidaten
               or unicodedata.normalize("NFC", r["path"]) in ziel_nfc]
    for db_pfad in treffer or sorted(kandidaten):
        conn.execute("DELETE FROM folders WHERE path = ?", (db_pfad,))
        if drop_tracks:
            conn.execute("DELETE FROM tracks WHERE folder = ?", (db_pfad,))
    conn.commit()


# ── Einlesen ─────────────────────────────────────────────────────────────────

def _days_since(iso: str) -> float:
    """Tage seit einem ISO-Zeitstempel; bei Unfug sehr groß (= alt)."""
    try:
        dt = datetime.fromisoformat(iso)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return (datetime.now(timezone.utc) - dt).total_seconds() / 86400.0
    except (TypeError, ValueError):
        return 1e9


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _sieht_nach_track_aus(p: Path) -> bool:
    """Bei mehrdeutiger Endung: kurz hineinsehen, ob überhaupt ein Track drin ist.

    `.json`, `.txt` und `.log` sagen über den Inhalt nichts aus. Ohne diese
    Prüfung wandert jede Einstellungsdatei, jedes Protokoll und jede Notiz aus
    dem gewählten Ordner als „nicht lesbar" ins Archiv — bei einem Nutzer
    98692 Stück neben 4835 echten Touren.

    Gelesen werden nur die ersten Kilobytes; die Prüfungen sind dieselben, die
    der Import ohnehin benutzt.
    """
    ext = p.suffix.lower()
    if ext not in MEHRDEUTIGE_EXTS:
        return True
    try:
        if ext == ".json":
            return cimports._looks_like_geojson(str(p))
        if ext == ".dat":
            return cimports._looks_like_dashcam_dat(str(p))
        return cimports._looks_like_nmea(str(p))
    except Exception:       # noqa: BLE001 — im Zweifel draußen lassen
        return False


def _passende_endung(name: str) -> bool:
    """Liest das Archiv diese Datei?

    02.09.2026, Audit: `.gpx.gz` stand im Changelog („auch Strava-Exporte und
    Logger liefern das"), wurde aber nie eingelesen — `Path("x.gpx.gz").suffix`
    ist `.gz`, und das steht in keiner Liste. Gelesen wurde es nur im
    Versionsspeicher, wo wir den Pfad selbst kennen.
    """
    k = name.lower()
    if k.endswith(".gpx.gz"):
        return True
    return Path(k).suffix in INDEX_EXTS


def _iter_files(folder: str, recursive: bool) -> Iterable[Path]:
    base = Path(folder)
    if not base.is_dir():
        return
    try:
        explizit = str(base.resolve()) in EXPLIZITE_ORDNER   # 25.09.2026 — FE-03
    except OSError:
        explizit = False
    if recursive:
        for root, dirs, files in os.walk(base):
            dirs[:] = [d for d in dirs if d not in SKIP_DIR_NAMES and not d.startswith(".")]
            for f in files:
                if _passende_endung(f) and not f.startswith("."):
                    voll = Path(root) / f
                    if explizit or _sieht_nach_track_aus(voll):
                        yield voll
    else:
        for f in sorted(base.iterdir()):
            if f.is_file() and _passende_endung(f.name) and not f.name.startswith("."):
                if explizit or _sieht_nach_track_aus(f):
                    yield f


_KOMOOT_RE = re.compile(r"komoot\.[a-z]{2,3}/tour/(\d+)", re.I)
_CREATOR_RE = re.compile(r'creator="([^"]{1,60})"', re.I)
# 10.11.2026 (Marc: „DJI-Erkennung und Anti-Gravity-Erkennung“) — Drohnenflüge an der Datei erkennen: Ersteller einer
# Drohnen-App (AirData, Litchi, DroneLink, DroneDeploy, UgCS, DJI, Antigravity …) oder DJI-Missionsdatei (`wpml:`).
_DROHNEN_APP_RE = re.compile(r"\b(airdata|litchi|dronelink|drone ?deploy|ugcs|dji|antigravity|dronelogbook|open ?dronelog|"
                             r"drone ?harmony|pix4d ?capture|map ?pilot)\b", re.I)


def _drohnen_quelle(src: str, head: Optional[str]) -> bool:
    """Stammt die Datei aus einer Drohnen-App oder ist sie eine DJI-Drohnenmission?"""
    if src and _DROHNEN_APP_RE.search(src):
        return True
    h = head or ""
    return "xmlns:wpml" in h or "drone-dji:" in h


def _peek_source(path: Path, head: "str | None" = None) -> tuple:
    """Herkunft aus dem Dateikopf: (source, source_url).

    `head` (31.08.2026): schon gelesener Dateianfang — spart die zweite
    Datei-Öffnung pro Scan-Datei (über NAS ein voller Netz-Roundtrip)."""
    if head is None:
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as fh:
                head = fh.read(4096)
        except OSError:
            return "", ""
    m = _KOMOOT_RE.search(head)
    if m:
        return "komoot", f"https://www.komoot.de/tour/{m.group(1)}"
    c = _CREATOR_RE.search(head)
    return ((c.group(1).strip() if c else ""), "")


# Aufzeichnende Apps schreiben die Sportart meist in den Tour-Namen — Komoot
# nennt eine mitgeschnittene Radtour schlicht „Fahrradtour 10.06.2020". Das ist
# die weit verlässlichere Quelle als das Durchschnittstempo, denn eine gemütliche
# Radtour mit Pausen liegt bei 10 km/h und wäre sonst „Laufen".
# ⚠️ Die Reihenfolge entscheidet: Der erste Treffer gewinnt. Die genaueren
# Rad-Arten müssen deshalb VOR dem allgemeinen „rad" stehen — sonst schluckt
# „radtour" schon alles, und „E-Bike Radtour" landete nie bei `ebike`.
_ACT_WORDS = [
    ("mtb",         ("mountainbike", "mountain bike", "mtb", "trail ride")),
    ("rennrad",     ("rennrad", "road cycling", "road bike", "rennradtour")),
    # Wunsch Beta-Tester: „Ich habe 3 Fahrräder unterteilt in Rennrad,
    # Gravel/Trekking und E-Bike." Ohne eigene Arten landete alles in einem Topf,
    # und eine Auswertung „wie viel bin ich mit dem E-Bike gefahren" war nicht
    # möglich.
    ("ebike",       ("e-bike", "ebike", "e bike", "pedelec", "s-pedelec",
                     "e-mtb", "emtb")),
    ("gravel",      ("gravel", "schotter", "trekkingrad", "trekking bike",
                     "crossrad", "querfeldein")),
    ("rad",         ("fahrrad", "radtour", "radfahren", "bike ride", "cycling",
                     "bicicleta", "ciclismo")),
    ("laufen",      ("laufen", "joggen", "running", "run ", "lauf ", "correr")),
    ("wandern",     ("wanderung", "wandern", "hike", "hiking", "senderismo",
                     "bergtour", "trekking")),
    ("spaziergang", ("spaziergang", "walk", "gassi", "paseo")),
    ("motorrad",    ("motorrad", "motorcycle", "moto ")),
    ("auto",        ("autofahrt", "roadtrip", "road trip", "wohnmobil", "camper")),
    ("boot",        ("kajak", "kanu", "paddel", "boot", "kayak", "sup ", "segeln")),
    ("ski",         ("ski", "langlauf", "skitour", "schneeschuh", "snowboard")),
    # 10.11.2026 (Marc: „DJI-Erkennung und Anti-Gravity-Erkennung“) — Drohnenflüge. Erkannt wird vor allem an der
    # Datei (DJI-Untertitel, Flugprotokolle, Drohnen-Apps → `geraet` in der Tour-Ebene, fitmeta.aktivitaet); der Name
    # ist nur der letzte Hinweis. Steht ganz hinten: „Wanderung mit Drohne“ bleibt eine Wanderung.
    ("drohne",      ("drohne", "drohnenflug", "drone flight", "dji flight", "quadrokopter", "quadcopter",
                     "antigravity", "vuelo de dron")),
]

# Die Arten, die von Hand wählbar sind — dieselbe Liste, die auch geschätzt wird.
# `set_activity` prüft dagegen, damit kein Tippfehler in der Datenbank landet.
ACTIVITIES = tuple(k for k, _ in _ACT_WORDS)

# Sammelposten für den Filter (Wunsch Beta-Tester): „Bei 3 verschiedenen
# Fahrrädern wäre es schön, wenn man alle Fahrräder, alles zu Fuß zusammenfasst."
# Wer seine Räder getrennt führt, will trotzdem manchmal nur wissen: wie viel
# war ich überhaupt mit dem Rad unterwegs?
#
# ⚠️ Die Werte MÜSSEN in ACTIVITIES existieren — sonst filtert der Sammelposten
# stillschweigend an einer Art vorbei. `tests/test_activity_groups.py` prüft das.
ACT_GROUPS = {
    "rad":  ("rad", "rennrad", "gravel", "mtb", "ebike"),
    "fuss": ("wandern", "spaziergang", "laufen"),
}
# Im Filter kommen sie als `grp:rad` / `grp:fuss` an — ein eigenes Präfix, damit
# sie sich nie mit einer echten Art verwechseln lassen (es GIBT eine Art „rad").
GROUP_PREFIX = "grp:"


def _kopf_lesen(path) -> str:
    """Die ersten 4 KB einer Fremdformat-Datei (KML/KMZ-Text), für die Drohnen-Erkennung; Fehler → leer."""
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            return fh.read(4096)
    except OSError:
        return ""


def aktivitaet_erkennen(path, name: str, distance_m: float, moving_s: float, tour_meta=None, head: Optional[str] = None) -> str:
    """Fortbewegung einer Datei, Rangfolge: Tour-Ebene der Datei (FIT-Sportart, Gerät „Drohne“ aus DJI-Untertiteln) →
    Drohnen-App/-Mission (Ersteller, `wpml:`) → Name und Tempo. Dieselbe Regel im Archiv und im Import-Assistenten
    (10.11.2026). `head` = Dateianfang, falls schon gelesen."""
    a = _fitmeta.aktivitaet(tour_meta)
    if a:
        return a
    p = Path(path)
    if head is None:
        head = _kopf_lesen(p) if p.suffix.lower() in (".gpx", ".kml") else ""
    c = _CREATOR_RE.search(head or "")
    if _drohnen_quelle(c.group(1).strip() if c else "", head):
        return "drohne"
    return _guess_activity(name, distance_m, moving_s)


def drohnen_datei(path) -> dict:
    """Ist die Datei selbst als Drohnenflug erkennbar (Ersteller einer Drohnen-App, DJI-Mission)? Für Tracks außerhalb
    des Archivs (Animator, 10.11.2026). Liest höchstens 4 KB, nur GPX/KML. → {drohne, ersteller}"""
    p = Path(path)
    if p.suffix.lower() not in (".gpx", ".kml"):
        return {"drohne": False, "ersteller": ""}
    head = _kopf_lesen(p)
    c = _CREATOR_RE.search(head or "")
    ersteller = c.group(1).strip() if c else ""
    return {"drohne": _drohnen_quelle(ersteller, head), "ersteller": ersteller[:80]}


def _guess_activity(name: str, distance_m: float, moving_s: float) -> str:
    """Einordnung der Fortbewegungsart: erst am Namen, sonst am Tempo.

    Bewusst grob: das ist ein Vorschlag zum Filtern, keine Wahrheit. Wer es
    genauer braucht, vergibt ein eigenes Schlagwort — das schlägt die Schätzung.
    """
    kmh = (distance_m / 1000.0) / (moving_s / 3600.0) if (moving_s > 0 and distance_m > 0) else 0.0
    low = _norm(name)
    for key, words in _ACT_WORDS:
        if any(w in low for w in words):
            # Der Name gewinnt — außer er widerspricht dem Tempo eindeutig.
            # Komoot nennt jede Aufzeichnung erst mal „Wanderung"; 175 km mit
            # 27 km/h sind aber sicher keine.
            if key in ("wandern", "spaziergang", "laufen") and kmh > 12:
                break
            return key
    if kmh <= 0:
        return ""
    if kmh < 2.5:
        return "spaziergang"
    if kmh < 7:
        return "wandern"
    if kmh < 12:
        return "laufen"
    if kmh < 28:
        return "rad"
    if kmh < 55:
        return "motorrad"
    return "auto"


# ── Gemacht oder nur geplant? ────────────────────────────────────────────────
#
# Anfangs hing das allein an Komoots „(Completed)" im Tour-Namen — das ist für
# jede andere Quelle wertlos. Diese Erkennung kommt ohne aus und stützt sich
# darauf, wie eine Aufzeichnung tatsächlich aussieht:
#
#   * Sensoren (Puls, Trittfrequenz, Leistung, Temperatur) gibt es nur beim
#     Mitschneiden — das ist ein Beweis, keine Schätzung.
#   * Eine Aufzeichnung hat **unregelmäßige Zeitabstände** (Pausen, Ampeln,
#     GPS-Aussetzer) und **schwankendes Tempo**. Eine geplante Route bekommt
#     ihre Zeiten aus einer Modellgeschwindigkeit — sie läuft gleichmäßig durch.
#   * Ohne Zeitstempel kann es keine Aufzeichnung sein.
#
# Die Schwellen sind an Marcs 709 Komoot-Touren gemessen (Stichprobe 160,
# je zur Hälfte gemacht/geplant): Zeitabstands-Streuung im Median 2,75 (gemacht)
# gegen 1,03 (geplant), Tempo-Streuung 0,37 gegen 0,13. Die Regel unten trifft
# damit rund **87 %** — gut genug als Voreinstellung, aber eben eine Schätzung.
# Deshalb kann sie pro Tour von Hand überschrieben werden (`recorded_user`), und
# die Quelle steht in `recorded_src`, damit man sieht, worauf sie beruht.

RECORDED_DT_CV = 1.6      # Streuung der Zeitabstände
RECORDED_SPEED_CV = 0.30  # Streuung der Geschwindigkeit
HOCHFREQUENT_ANTEIL = 0.30  # Anteil Punktpaare in derselben Sekunde → Aufnahme mit hoher Rate


# 19.10.2026 (Audit, Schnell-Video-Titel „Wer sieht die Schildkröte? (Completed)“) — Komoot hängt den Status an den
# Tournamen. Für „gemacht/geplant“ zählt er (`_recorded_guess` sieht noch den Rohnamen), in Titel, Liste und Video stört er.
_STATUS_ANHANG = re.compile(r"\s*\((?:completed|planned|abgeschlossen|geplant|completado|planificado)\)\s*$", re.IGNORECASE)


_DATEI_ENDUNGEN = re.compile(r"(\.(gpx|kml|kmz|fit|tcx|gz|geojson|json|csv|nmea|igc|plt|srt))+$", re.I)


NAME_QUELLEN = ("gpx", "datei")


def name_aus_datei(innen: str, path, quelle: str = "gpx") -> str:
    """Tourname: der Name aus der Datei-Innenseite — außer der Dateiname erweitert ihn.

    08.12.2026 (Nutzer-Meldung, Reise mit Tagesnummern): Dateien auf „T 004 - 2026 10 01 - 1 p.gpx“ umbenannt, innen
    steht „2026 10 01 - 1 p“ → die Tour hieß wie innen, die Ordnung T001, T002 … ging verloren. Enthält der Dateiname
    den inneren Namen und ist länger, gilt der Dateiname. Sonst bleibt der innere Name — „Activity_123.gpx“ oder unsere
    eigenen Kopien (`<hash>.gpx.gz`) behalten ihren lesbaren Namen.

    18.12.2026 (Nutzer-Wunsch, Garmin-Export „activity_123.gpx“ umbenannt in „T 080 - Datum - activity_123.gpx“, innen
    „Cusco Trecker“): `quelle="datei"` nimmt immer den Dateinamen — außer bei unseren Speicher-Kopien."""
    innen = str(innen or "").strip()
    stamm = _DATEI_ENDUNGEN.sub("", Path(str(path)).name).strip()
    if quelle == "datei" and stamm and not version_kennung_aus_name(Path(str(path)).name):
        return stamm
    if not innen:
        return stamm
    if not stamm or stamm == innen:
        return innen

    # Nur wenn der Name vorne oder hinten ergänzt wurde und die Ergänzung Buchstaben enthält. Datum davor und Nummer
    # dahinter („2026-02-17_Vilaflor 🔁 Sombrero-2788827944“, Komoot-Export) sind kein Name → der innere bleibt.
    def _n(x):
        return re.sub(r"\s+", " ", x).casefold()
    s, i = _n(stamm), _n(innen)
    if len(s) > len(i):
        rest = s[len(i):] if s.startswith(i) else (s[:-len(i)] if s.endswith(i) else None)
        if rest is not None and re.search(r"[^\W\d_]", rest):
            return stamm
    return innen


def name_ohne_status(name: str) -> str:
    """Tourname ohne Komoots Status-Anhang „(Completed)“/„(Planned)“; bleibt sonst nichts übrig, der alte Name."""
    roh = str(name or "").strip()
    return _STATUS_ANHANG.sub("", roh).strip() or roh


def _recorded_guess(pts: list, stats, name: str) -> tuple:
    """(gemacht: bool, quelle: str)"""
    if getattr(stats, "sensor_fields", None):
        return True, "sensors"

    low = _norm(name)
    # Ausdrückliche Kennzeichnungen verschiedener Anbieter.
    if any(w in low for w in ("(completed)", "completed", "aufgezeichnet",
                              "recorded", "activity", "aktivitat")):
        return True, "name"
    if any(w in low for w in ("geplant", "planned", "route planung", "planung")):
        return False, "name"

    times = [p.time for p in pts if p.time]
    if len(times) < 10:
        return False, "notime"

    from datetime import datetime
    try:
        T = [datetime.fromisoformat(t.replace("Z", "+00:00")).timestamp() for t in times]
    except ValueError:
        return False, "notime"

    # 13.09.2026 — Aufnahmen mit hoher Rate (Actioncam 10 Hz) schreiben viele
    # Punkte in dieselbe Sekunde. Die Rechnung unten wirft diese Paare weg und
    # sah dann ein perfektes 1-s-Raster — also angeblich eine Planung.
    # Gemessen über das Archiv: aufgezeichnet höchstens 5,4 % gleiche Sekunde,
    # geplant höchstens 1,1 % (bis auf eine Planung ganz ohne Zeitverlauf).
    gleiche = sum(1 for a, b in zip(T, T[1:]) if b == a)
    sekunden = len({int(t) for t in T})
    if len(T) > 1 and gleiche / (len(T) - 1) >= HOCHFREQUENT_ANTEIL and T[-1] > T[0] and sekunden >= 5:
        return True, "hochfrequent"

    tp = [p for p in pts if p.time]
    dts, sp = [], []
    for a, ta, b, tb in zip(tp, T, tp[1:], T[1:]):
        dt = tb - ta
        if dt <= 0:
            continue
        dts.append(dt)
        sp.append(_haversine_m(a.lat, a.lon, b.lat, b.lon) / dt)
    if len(dts) < 5:
        return False, "notime"

    mean_dt = sum(dts) / len(dts)
    mean_sp = sum(sp) / len(sp)
    dt_cv = (statistics.pstdev(dts) / mean_dt) if mean_dt else 0.0
    sp_cv = (statistics.pstdev(sp) / mean_sp) if mean_sp else 0.0
    if dt_cv >= RECORDED_DT_CV or sp_cv >= RECORDED_SPEED_CV:
        return True, "rhythm"
    return False, "rhythm"


GEOM_MAX_POINTS = 80


def _simplify(coords: list, target: int = GEOM_MAX_POINTS) -> list:
    """Gleichmäßig ausgedünnter Streckenverlauf, gerundet auf ~1 m.

    Bewusst simpel (jeden n-ten Punkt) statt Douglas-Peucker: für eine
    Übersichtskarte über hunderte Touren zählt die grobe Form, und der
    Rechenaufwand liegt bei 700 Dateien im Einlesen, nicht in der Genauigkeit.
    """
    if not coords:
        return []
    if len(coords) <= target:
        pts = list(coords)
    else:
        step = len(coords) / float(target)
        pts = [coords[min(len(coords) - 1, int(i * step))] for i in range(target)]
        pts.append(coords[-1])
    return [[round(float(c[0]), 5), round(float(c[1]), 5)] for c in pts]


def _make_thumb(coords: list, out_path: Path) -> bool:
    """Kleines Vorschaubild des Streckenverlaufs — ohne Karte, ohne Netz.

    Der Linienzug allein reicht zum Wiedererkennen und kostet nichts: keine
    Kachel-Downloads, kein Mapbox-Kontingent, funktioniert offline. Eine echte
    Karte im Hintergrund wäre schöner, ist aber bei 700 Touren weder schnell
    noch kostenlos.
    """
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return False
    pts = [(float(c[0]), float(c[1])) for c in coords if c]
    if len(pts) < 2:
        return False

    lons = [p[0] for p in pts]
    lats = [p[1] for p in pts]
    import math
    lat0 = math.radians(sum(lats) / len(lats))
    # Längengrade auf Breitengrad-Maßstab bringen, sonst ist die Tour
    # in Nord-Süd-Richtung gestaucht (Web-Mercator im Kleinen).
    xs = [lo * math.cos(lat0) for lo in lons]
    ys = [-la for la in lats]

    pad = 12
    w, h = THUMB_W, THUMB_H
    spanx = max(1e-9, max(xs) - min(xs))
    spany = max(1e-9, max(ys) - min(ys))
    scale = min((w - 2 * pad) / spanx, (h - 2 * pad) / spany)
    offx = (w - spanx * scale) / 2 - min(xs) * scale
    offy = (h - spany * scale) / 2 - min(ys) * scale
    line = [(x * scale + offx, y * scale + offy) for x, y in zip(xs, ys)]

    # Zu viele Punkte machen das Bild nicht besser, nur das Zeichnen langsam.
    if len(line) > 1200:
        step = len(line) / 1200.0
        line = [line[int(i * step)] for i in range(1200)]

    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.line(line, fill=(0, 0, 0, 90), width=5, joint="curve")        # Schatten
    d.line(line, fill=(255, 122, 0, 255), width=3, joint="curve")   # Track
    r = 4
    d.ellipse([line[0][0] - r, line[0][1] - r, line[0][0] + r, line[0][1] + r],
              fill=(46, 204, 113, 255))
    d.ellipse([line[-1][0] - r, line[-1][1] - r, line[-1][0] + r, line[-1][1] + r],
              fill=(231, 76, 60, 255))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, "PNG")
    return True


def _row_from_file(path: Path, folder: str, thumbs_dir: Path, import_cache: Path,
                   map_thumbs_dir: Optional[Path] = None, covers_dir: Optional[Path] = None,
                   name_quelle: str = "gpx") -> dict:
    """Liest eine Track-Datei und baut die Datenbank-Zeile."""
    st = path.stat()
    row = {
        "path": str(path),
        "folder": folder,
        "filename": path.name,
        "mtime": st.st_mtime,
        "size": st.st_size,
        "indexed_at": _now_iso(),
        "error": "",
        "error_kind": "",
        # Eine eingelesene Datei ist ein Fundort. `version_aufnehmen` setzt
        # das auf 1, wenn die Zeile unsere eigene Kopie beschreibt.
        "speicher": 0,
    }
    gpx_path = str(path)
    # 02.09.2026: Versionen aus der Bibliothek liegen als `.gpx.gz` — das ist
    # GPX, nur gepackt, und braucht keine Format-Umwandlung.
    _ist_gz = path.name.lower().endswith(".gpx.gz")
    if path.suffix.lower() != ".gpx" and not _ist_gz:
        gpx_path = cimports.ensure_gpx(str(path), import_cache)

    # 31.08.2026 (Beta-Tester-Befund (NAS): „das Einlesen hat auffällig lange
    # gedauert"): die Datei EINMAL lesen und daraus Parse UND Quell-Erkennung
    # bedienen — vorher wurde jede GPX zweimal geöffnet, und über SMB kostet
    # jede Öffnung einen Netz-Roundtrip. Fremdformate (FIT …) laufen weiter
    # über das lokale Konvertat.
    text = None
    if gpx_path == str(path):
        try:
            if _ist_gz:
                import gzip as _gzip
                with _gzip.open(path, "rt", encoding="utf-8") as _fh:
                    text = _fh.read()
            else:
                text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            text = None      # exotische Kodierung → alter Weg (eigenes open)
    pts, stats = cgpx.parse_gpx(gpx_path, text=text)
    coords = [(p.lon, p.lat) for p in pts]
    times = [p.time for p in pts if p.time]

    dur = float(stats.duration_s or 0.0)
    moving = float(stats.moving_time_s or 0.0) or dur
    dist = float(stats.distance_m or 0.0)
    src, src_url = _peek_source(path, head=(text[:4096] if text is not None else None))
    # KML ist Text (DJI-Mission `wpml:`); andere Fremdformate nicht extra öffnen (NAS: jede Öffnung ein Netz-Roundtrip)
    _kopf_fuer_drohne = text[:4096] if text is not None else (_kopf_lesen(path) if path.suffix.lower() == ".kml" else "")
    name = name_aus_datei(stats.name or "", path)
    _rec, _rec_src = _recorded_guess(pts, stats, name)   # Erkennung immer mit dem Standardnamen
    if name_quelle == "datei":
        name = name_aus_datei(stats.name or "", path, "datei")
    name = name_ohne_status(name)   # 19.10.2026 — erst nach der Erkennung gemacht/geplant, die den Anhang braucht

    _hashes = csessions.compute_track_hashes(coords, name=path.name)
    row.update({
        # geo_hash ist die kanonische Identität (v0.9.529): Sessions und
        # Cloud-Umschläge hängen an genau diesem Hash. track_hash (mit Name)
        # ist eine Altspalte — siehe Modul-Docstring; NICHT als Session-
        # Brücke verwenden.
        # beide Hashes in einem Durchlauf (14.09.2026), Werte unverändert
        "track_hash": _hashes[0],
        "geo_hash": _hashes[1],
        "name": name,
        "name_innen": str(stats.name or "").strip(),
        "started_at": times[0] if times else "",
        "ended_at": times[-1] if times else "",
        "year": int(times[0][:4]) if times and times[0][:4].isdigit() else 0,
        "tag_lokal": "",
        "tz_minuten": None,
        "distance_m": dist,
        "duration_s": dur,
        "moving_time_s": moving,
        "ascent_m": float(stats.ascent_m or 0.0),
        "descent_m": float(stats.descent_m or 0.0),
        "ele_min": stats.ele_min,
        "ele_max": stats.ele_max,
        "max_speed_kmh": float(stats.max_speed_kmh or 0.0),
        "avg_speed_kmh": (dist / 1000.0) / (moving / 3600.0) if moving > 0 else 0.0,
        "n_points": int(stats.n_points or 0),
        "n_segments": int(stats.n_segments or 1),
        "has_time": 1 if times else 0,
        "has_ele": 1 if any(p.ele is not None for p in pts) else 0,
        "sensors": json.dumps([f.get("key") for f in (stats.sensor_fields or [])]),
        "min_lat": (stats.bbox or {}).get("min_lat"),
        "max_lat": (stats.bbox or {}).get("max_lat"),
        "min_lon": (stats.bbox or {}).get("min_lon"),
        "max_lon": (stats.bbox or {}).get("max_lon"),
        "center_lat": sum(p.lat for p in pts) / len(pts) if pts else None,
        "center_lon": _mitte_lon([p.lon for p in pts]) if pts else None,   # 20.10.2026 — Kreismittel (Datumsgrenze)
        # Rangfolge der Fortbewegungsart: Raten → FIT → von Hand.
        # Die Datei weiß es besser als der Dateiname: ein Garmin schreibt
        # `sub_sport = gravel_cycling`, wo wir aus „Tour_2024.fit" gar nichts
        # lesen können. Die Hand-Korrektur kommt später in `_apply_meta` obendrauf
        # und schlägt beide — sonst überschriebe jeder Neu-Scan die Korrektur.
        "activity": _fitmeta.aktivitaet(getattr(stats, "tour_meta", None))
                    or ("drohne" if _drohnen_quelle(src, _kopf_fuer_drohne) else "")   # 10.11.2026
                    or _guess_activity(name, dist, moving),
        "fitmeta": (json.dumps(stats.tour_meta, separators=(",", ":"))
                    if getattr(stats, "tour_meta", None) else ""),
        "fit_profile": _fitmeta.profilname(getattr(stats, "tour_meta", None)),
        "source": src,
        "source_url": src_url,
        "planned": 0 if _rec else 1,     # Altfeld, bleibt der Kehrwert
        "recorded": 1 if _rec else 0,
        "recorded_src": _rec_src,
        "geom": json.dumps(_simplify(coords), separators=(",", ":")),
    })
    # 19.10.2026 — Tourtag in der Ortszeit des Startpunkts (der erste Punkt MIT Zeit,
    # wie das Logbuch zählt). Das Land kennt erst der Ortslauf — `_upsert` rechnet
    # mit ihm nach, sobald es in der Zeile steht.
    if times:
        _p0 = next((p for p in pts if p.time), pts[0])
        row.update(tag_felder(times[0], _p0.lat, _p0.lon))
    # 10.09.2026 — Track-Check gleich beim Einlesen: die Punkte liegen hier
    # ohnehin im Speicher, ein zweites Öffnen wäre der teure Teil (2–20 ms
    # je Tour, gemessen). Ein Fehler darin darf den Index nie kippen.
    row.update(_check_werte(pts, stats, path.name, geplant=not _rec, aktivitaet=row.get("activity")))

    thumb = thumbs_dir / f"{row['geo_hash']}.png"
    if not thumb.exists():
        try:
            _make_thumb(coords, thumb)
        except Exception as e:      # ein kaputtes Bild darf den Index nicht kippen
            log.warning("library: Vorschaubild fehlgeschlagen für %s: %s", path.name, e)
    row["thumb"] = str(thumb) if thumb.exists() else ""

    # v0.9.493 — Bilder liegen unter ihrem Geo-Hash und bleiben liegen. Wer
    # einen Ordner abmeldet und wieder hinzufügt (oder dieselbe Tour aus einem
    # anderen Ordner einliest), bekommt das Kartenbild aus dem Cache statt
    # eines neuen Mapbox-Abrufs.
    if map_thumbs_dir:
        mt = Path(map_thumbs_dir) / f"{row['geo_hash']}.png"
        if mt.exists() and mt.stat().st_size > 0:
            row["map_thumb"] = str(mt)
    if covers_dir:
        cv = Path(covers_dir) / f"{row['geo_hash']}.jpg"
        if cv.exists() and cv.stat().st_size > 0:
            row["cover"] = str(cv)
    return row


def scan(
    conn: sqlite3.Connection,
    thumbs_dir: Path,
    import_cache: Path,
    folders: Optional[list] = None,
    force: bool = False,
    map_thumbs_dir: Optional[Path] = None,
    covers_dir: Optional[Path] = None,
    progress: Optional[Callable[[dict], None]] = None,
    should_stop: Optional[Callable[[], bool]] = None,
) -> dict:
    """Liest die beobachteten Ordner ein.

    Inkrementell: eine Datei wird nur neu gelesen, wenn Änderungszeit oder Größe
    abweichen (`force=True` liest alles neu). Ein Fehler in einer Datei wird in
    der Zeile vermerkt und übersprungen — ein einzelnes kaputtes GPX darf nie
    den ganzen Durchlauf abbrechen.

    ⚠️ Lock-Disziplin (22.08.2026, Audit): Diese Funktion hält `_DB_LOCK`
    NICHT über den ganzen Lauf — nur um die einzelnen Datenbank-Zugriffe.
    Vorher blockierte ein Scan mit 103.535 Dateien auf einem Netzlaufwerk
    für Minuten jede Abfrage (`query`, `stats`, `get_folders` …): das Archiv
    stand, bis der Scan fertig war. Dateien lesen/parsen läuft ohne Lock.
    """
    thumbs_dir = Path(thumbs_dir)
    import_cache = Path(import_cache)
    watch = folders if folders is not None else [f["path"] for f in get_folders(conn)]
    rec = {f["path"]: f["recursive"] for f in get_folders(conn)}
    with _DB_LOCK:
        _quelle = get_name_quelle(conn)   # 18.12.2026 — „Tourname aus“

    files: list = []
    for folder in watch:
        n_vorher = len(files)
        for p in _iter_files(folder, rec.get(folder, True)):
            files.append((p, folder))
            # UX (22.08.2026, Audit): Während des Zählens kam kein Fortschritt —
            # bei 103k Dateien auf SMB die längste Phase, Anzeige stand auf „0 / ?".
            if progress and len(files) % 500 == 0:
                progress({"done": 0, "total": 0, "phase": "zaehlen",
                          "gefunden": len(files), "current": str(folder)})
            if should_stop and should_stop() and len(files) % 500 == 0:
                break
        # Diagnose-Spur (Marc, 22.08.2026: „schreib sowas mit ins Log"): Wo
        # liegen die Ordner, wie voll sind sie? Ein Tester-Log ist unser
        # einziger Blick auf fremde Rechner — 103.535 Dateien auf einem
        # Netzlaufwerk erklären langsame Starts, ohne dass man raten muss.
        lage = "Netzlaufwerk/extern" if str(folder).startswith("/Volumes/") else "lokal"
        log.info("scan: Ordner %s (%s) → %d Dateien", folder, lage, len(files) - n_vorher)

    # `geom` und die Gemacht/Geplant-Bewertung fehlen bei Einträgen aus einer
    # älteren Version. Solche Zeilen werden neu gelesen, auch wenn die Datei
    # unverändert ist — sonst bliebe die Übersichtskarte für die halbe Sammlung
    # leer und der Filter „Nur gemachte" liefe auf Voreinstellungen.
    #
    # Vierter Wert: Die Zeile ist eine bekannte Fehler-Zeile. Auch die gilt als
    # fertig — eine Datei ohne Koordinaten hat beim zweiten Hinsehen genauso
    # wenig welche. Ohne das öffnete jeder Durchlauf die 61 Hallen-Einheiten
    # eines Nutzers erneut, für immer.
    with _DB_LOCK:
        known = {
            r["path"]: (r["mtime"], r["size"], bool(r["voll"]), bool(r["fehler"]))
            for r in conn.execute(
                # Nur Wahrheitswerte holen (22.08.2026): `geom` ist ~1,6 KB je Zeile —
                # bei 100k Touren waren das ~160 MB nur für ein bool().
                "SELECT path, mtime, size, "
                "(geom IS NOT NULL AND geom != '' AND recorded_src IS NOT NULL AND recorded_src != '') AS voll, "
                "(error IS NOT NULL AND error != '') AS fehler FROM tracks").fetchall()
        }
    seen = set()
    # 22.08.2026 — Fehler-Zeilen werden sonst nie wieder geöffnet (Datei
    # unverändert → „bleibt kaputt"). Lernt der Leser dazu (z.B. Routen
    # <rte> als Track), müssen sie EINMAL neu gelesen werden: PARSER_VERSION.
    with _DB_LOCK:
        _pv = conn.execute("SELECT value FROM meta WHERE key = 'parser_version'").fetchone()
    fehler_neu_lesen = (_pv["value"] if _pv else "") != str(PARSER_VERSION)
    if fehler_neu_lesen:
        log.info("scan: Leser-Version %s neu → bekannte Fehler-Dateien werden einmal neu gelesen", PARSER_VERSION)
    added = updated = skipped = failed = 0
    ohne_punkte = 0     # FIT ohne Koordinaten — eine Sammelzeile statt 2.858 Logzeilen (Nutzer-Log, 22.08.2026)
    total = len(files)

    for i, (p, folder) in enumerate(files):
        if should_stop and should_stop():
            break
        sp = str(p)
        seen.add(sp)
        try:
            st = p.stat()
            old = known.get(sp)
            unveraendert = bool(old) and not force \
                and abs(old[0] - st.st_mtime) < 1 and old[1] == st.st_size
            if unveraendert and old[3] and not fehler_neu_lesen:
                # Bekannte Fehler-Zeile, Datei unverändert → gar nicht erst
                # öffnen. Weiter als „Fehler" gezählt, weil die Kopfzeile den
                # Zustand meint und nicht die Ereignisse dieses Durchlaufs;
                # sonst meldete ein Neu-Einlesen „0 Fehler", während oben
                # unverändert 61 stehen. Wird die Datei ersetzt, ändern sich
                # Zeit oder Größe und sie kommt von selbst wieder dran.
                failed += 1
            elif unveraendert and old[2]:
                skipped += 1
            else:
                row = _row_from_file(p, folder, thumbs_dir, import_cache,
                                     map_thumbs_dir, covers_dir, name_quelle=_quelle)
                with _DB_LOCK:
                    _upsert(conn, row)
                if old:
                    updated += 1
                else:
                    added += 1
        except Exception as e:
            failed += 1
            # „Ohne Koordinaten" ist kein Defekt: Rollentraining, Krafttraining,
            # Bahnschwimmen — die Uhr schreibt auch dafür eine FIT-Datei. Das
            # gehört nicht in denselben Topf wie eine kaputte Datei, sonst steht
            # bei jemandem mit 61 Hallen-Einheiten „61 Dateien nicht lesbar".
            kind = "no_points" if isinstance(e, cimports.NoTrackPoints) else "broken"
            _rep = None
            if kind == "no_points":
                ohne_punkte += 1
                log.debug("library: %s enthält keine Koordinaten (kein Fehler)", p.name)
            else:
                # 10.09.2026 — Track-Check `xml_broken`: ließe sich die Datei
                # reparieren (abgeschnitten, unmaskiertes &, Kopf fehlt)? Nur
                # GPX und nur bis 50 MB — die Fehlerliste bietet dann „Reparieren".
                _rep = _reparierbar(p)
                if _rep:
                    kind = "broken_repairable"
                log.warning("library: %s konnte nicht gelesen werden: %s%s", p.name, e,
                            " — reparierbar (%s)" % ",".join(_rep["gruende"]) if _rep else "")
            try:
                # Zeit und Größe werden mitgeschrieben (früher 0/0). Nur damit
                # erkennt der nächste Durchlauf, dass sich an dieser Datei nichts
                # geändert hat, und lässt sie zu — und bemerkt umgekehrt, wenn
                # jemand sie ersetzt hat. Schlägt schon `stat()` fehl, bleibt es
                # bei 0/0, dann wird eben weiter jedes Mal nachgesehen.
                try:
                    _st = p.stat()
                    _mt, _sz = _st.st_mtime, _st.st_size
                except OSError:
                    _mt, _sz = 0, 0
                with _DB_LOCK:
                    _zeile = {
                        "path": sp, "folder": folder, "filename": p.name,
                        "mtime": _mt, "size": _sz, "indexed_at": _now_iso(),
                        "error": str(e)[:300], "error_kind": kind, "name": p.stem,
                        "check_json": "", "check_stufe": "", "check_ts": "",
                    }
                    if _rep:
                        _zeile.update({
                            "check_json": json.dumps(_gpxrepair.befund(_rep["gruende"], _rep["n_points"]), separators=(",", ":")),
                            "check_stufe": "rot", "check_ts": _now_iso()})
                    _upsert(conn, _zeile)
            except Exception:
                pass
        if progress and (i % 10 == 0 or i == total - 1):
            progress({"done": i + 1, "total": total, "added": added,
                      "updated": updated, "skipped": skipped, "failed": failed,
                      "current": p.name, "phase": "lesen"})
        if i % 50 == 0:
            with _DB_LOCK:
                conn.commit()

    # Dateien, die gerade nicht auffindbar sind, werden NICHT sofort vergessen:
    # eine externe Platte ist abgezogen, ein Ordner umgezogen, ein Netzlaufwerk
    # nicht verbunden. Die Tour bleibt sichtbar und als „gerade nicht
    # erreichbar" markiert; erst nach MISSING_DROP_DAYS fliegt der Eintrag raus.
    # (Was der Nutzer zu ihr gesagt hat, überlebt in `track_meta` ohnehin.)
    removed = missing = back = 0
    now = _now_iso()
    abgebrochen = bool(should_stop and should_stop())
    # 22.08.2026 (Audit): Nach einem Abbruch ist `seen` unvollständig — jede
    # ungesehene Zeile hätte ein stat() aufs (ggf. abgezogene) Netzlaufwerk
    # ausgelöst, bei 103k Dateien unter dem Lock. Dann gar nicht erst prüfen.
    _DB_LOCK.acquire()
    try:
      for folder in ([] if abgebrochen else watch):
        for r in conn.execute(
                "SELECT path, missing_since, error FROM tracks WHERE folder = ?",
                (folder,)).fetchall():
            # Altlast aufräumen: Fehler-Zeilen mit mehrdeutiger Endung, die der
            # Scanner heute gar nicht mehr aufsammelt (`.json`/`.txt`/`.log`
            # ohne Track-Inhalt). Die Datei liegt weiter auf der Platte, sie
            # gilt nur nicht mehr als Tour. Ohne das blieben sie für immer in
            # der Datenbank stehen — bei einem Nutzer 98692 Stück, die jede
            # Abfrage ausbremsten. An einer Fehler-Zeile hängt keine
            # Nutzereingabe, sie darf also ersatzlos weg.
            if (r["error"] and r["path"] not in seen
                    and Path(r["path"]).suffix.lower() in MEHRDEUTIGE_EXTS):
                conn.execute("DELETE FROM tracks WHERE path = ?", (r["path"],))
                removed += 1
                continue
            there = r["path"] in seen or Path(r["path"]).exists()
            if there:
                if r["missing_since"]:
                    conn.execute("UPDATE tracks SET missing_since = '' WHERE path = ?", (r["path"],))
                    back += 1
                continue
            since = r["missing_since"] or ""
            if not since:
                conn.execute("UPDATE tracks SET missing_since = ? WHERE path = ?", (now, r["path"]))
                missing += 1
            elif _days_since(since) > MISSING_DROP_DAYS:
                conn.execute("DELETE FROM tracks WHERE path = ?", (r["path"],))
                removed += 1
            else:
                missing += 1
      conn.commit()
    finally:
        _DB_LOCK.release()

    if fehler_neu_lesen and not (should_stop and should_stop()):
        with _DB_LOCK:
            conn.execute("INSERT INTO meta(key, value) VALUES('parser_version', ?) "
                         "ON CONFLICT(key) DO UPDATE SET value=excluded.value", (str(PARSER_VERSION),))
            conn.commit()
    if ohne_punkte:
        log.info("library: %d Datei(en) ohne Koordinaten übersprungen (Indoor-/Kraft-Einheiten — kein Fehler)", ohne_punkte)
    res = {"total": total, "added": added, "updated": updated, "skipped": skipped,
           "failed": failed, "removed": removed, "missing": missing, "back": back}
    # 02.09.2026, Schnitt 2 — nach JEDEM Einlesen die Tour-Zuordnung neu setzen.
    # Bewusst hier und nicht an den sechs Aufrufstellen: Wer künftig einen
    # siebten Weg ins Archiv baut, bekommt es geschenkt statt es zu vergessen.
    try:
        # ERST aufnehmen, DANN zuordnen: Die Aufnahme legt fehlende Kopien in
        # die Bibliothek und trägt neue Touren ins Register ein — ohne sie
        # wäre die Zuordnung gleich wieder unvollständig.
        if AUFNAHME_HOOK:
            res["aufgenommen"] = AUFNAHME_HOOK(conn)
        reg, neu = REGISTER_HOOK() if REGISTER_HOOK else ({}, {})
        res["touren"] = touren_bestimmen(conn, reg, neu)
    except Exception:
        log.exception("library: Aufnahme/Tour-Zuordnung nach dem Einlesen")
    log.info("library.scan: %s", res)
    return res


# Woher kommt die Tour-Zuordnung? Das Tour-Register lebt in `core/projekte.py`
# und damit eine Ebene über dem Archiv — deshalb reicht `app.py` hier eine
# Funktion herein, statt dass das Archiv nach oben greift. Gibt sie
# `(register, neueste)` zurück: geo_hash → tour_id und tour_id → neuester
# geo_hash. Ohne Hook ist jede Strecke ihre eigene Tour, das Archiv
# funktioniert also auch ohne.
REGISTER_HOOK: Optional[Callable[[], tuple]] = None

# 02.09.2026 (Schnitt 1+3) — Was passiert, wenn eine Tour NEU ins Archiv kommt?
# Sie muss in die Bibliothek kopiert und als Tour registriert werden, sonst ist
# die Bibliothek nicht die Wahrheit und das Löschen der Quelldatei reißt sie
# ein. Auch das gehört eine Ebene höher (`app.py`), deshalb wieder ein Haken.
AUFNAHME_HOOK: Optional[Callable[[sqlite3.Connection], dict]] = None
# 30.11.2026 — fehlt die Quelldatei einer Tour (Bibliothek auf einem anderen Rechner), liefert dieser Haken den Pfad der
# Bibliothekskopie (app.py: Api._bibliothek_ersatz) oder "". `punkte_lesen` (Logbuch, Track-Check, Einteilung …) nutzt ihn.
ERSATZ_HOOK: Optional[Callable[[str], str]] = None

_META_COLS = ["fav", "tags", "note", "cover", "recorded_user", "display_name", "hidden", "color", "check_ok"]
# Sonderfall: in `track_meta` heißt die Spalte `activity_user` (leer = Schätzung
# gilt), in `tracks` schlicht `activity`. Deshalb wird sie getrennt gespiegelt.



# ── Eine Tour, mehrere Dateien (02.09.2026, Schnitt 2) ──────────────────────
#
# Bis hierher war jede DATEI eine Kachel im Archiv. Dieselbe Strecke als
# Komoot-Download, App-Import und Versions-Kopie ergab drei „Touren", die sich
# beim Anfassen synchron änderten — für den Nutzer unerklärlich. Ab jetzt:
#
#   * `tour_id`  sagt, zu welcher TOUR eine Dateizeile gehört. Sie kommt aus
#     dem Tour-Register (`touren.json`), das Versionen derselben Tour bereits
#     verkettet. Ohne Registereintrag ist eine Strecke ihre eigene Tour.
#   * `haupt`    markiert die EINE Zeile je Tour, die das Archiv anzeigt.
#
# Die übrigen Zeilen verschwinden nicht — sie sind die Herkunft der Tour
# („liegt an 3 Orten") und ihre älteren Versionen.

def _tour_schluessel(geo_hash: str, register: dict) -> str:
    """Tour-Kennung für eine Version. Ohne Register ist sie ihre eigene Tour."""
    return (register or {}).get(geo_hash) or f"gh:{geo_hash}"


@_locked
def touren_bestimmen(conn: sqlite3.Connection, register: Optional[dict] = None,
                     neueste: Optional[dict] = None) -> dict:
    """`tour_id` und `haupt` für alle Dateizeilen neu setzen.

    `register`: geo_hash → tour_id (aus dem Tour-Register).
    `neueste`:  tour_id → geo_hash der neuesten Version. Nur zur Auswahl der
                Hauptzeile — fehlt sie, entscheidet die Dateizeit.

    Welche Zeile wird die Hauptzeile? In dieser Reihenfolge:
      1. sie gehört zur neuesten Version der Tour,
      2. ihre Datei ist auffindbar und lesbar,
      3. sie ist die zuletzt geänderte.
    So zeigt das Archiv immer den aktuellen Stand und nie eine tote Datei,
    solange es eine lebende gibt.
    """
    register = register or {}
    neueste = neueste or {}
    rows = conn.execute(
        "SELECT path, geo_hash, mtime, missing_since, error FROM tracks "
        "WHERE geo_hash != ''").fetchall()
    gruppen: dict = {}
    for r in rows:
        tid = _tour_schluessel(r["geo_hash"], register)
        gruppen.setdefault(tid, []).append(r)

    setz_haupt, setz_neben, setz_tid = [], [], []
    for tid, zeilen in gruppen.items():
        neu_gh = neueste.get(tid, "")

        def rang(r, _neu=neu_gh):
            return (0 if (_neu and r["geo_hash"] == _neu) else 1,
                    0 if not (r["missing_since"] or "") else 1,
                    0 if not (r["error"] or "") else 1,
                    -(r["mtime"] or 0))
        zeilen = sorted(zeilen, key=rang)
        setz_haupt.append(zeilen[0]["path"])
        setz_neben.extend(z["path"] for z in zeilen[1:])
        setz_tid.extend((tid, z["path"]) for z in zeilen)

    conn.executemany("UPDATE tracks SET tour_id = ? WHERE path = ?", setz_tid)
    conn.executemany("UPDATE tracks SET haupt = 1 WHERE path = ?",
                     [(p,) for p in setz_haupt])
    conn.executemany("UPDATE tracks SET haupt = 0 WHERE path = ?",
                     [(p,) for p in setz_neben])
    # Nutzer-Eingaben an die Tour hängen (sie sollen eine Heilung überleben).
    conn.executemany(
        "UPDATE track_meta SET tour_id = ? WHERE geo_hash = ?",
        [(_tour_schluessel(gh, register), gh)
         for gh in {r["geo_hash"] for r in rows}])
    conn.commit()
    return {"touren": len(gruppen), "dateien": len(rows),
            "mehrfach": sum(1 for z in gruppen.values() if len(z) > 1)}


def _geo_of(conn: sqlite3.Connection, path: str) -> str:
    """Fingerabdruck einer Datei — der Schlüssel für alles Dauerhafte."""
    r = conn.execute("SELECT geo_hash FROM tracks WHERE path = ?", (path,)).fetchone()
    return (r["geo_hash"] if r else "") or ""


def _apply_meta(conn: sqlite3.Connection, geo_hash: str, name: str = "",
                cover_hint: str = "") -> None:
    """Nutzer-Eingaben aus `track_meta` in die Datei-Zeile spiegeln.

    Die `tracks`-Spalten sind seit v0.9.493 nur noch Anzeige-Cache: gefiltert und
    sortiert wird weiter auf ihnen (ein JOIN in jeder Abfrage wäre teurer und
    unübersichtlicher), die Wahrheit steht in `track_meta`. Deshalb wird nach
    jedem Einlesen von dort zurückgeschrieben — so bekommt eine neu eingelesene
    Datei sofort wieder Favorit, Schlagwörter und Namen von früher.
    """
    if not geo_hash:
        return
    m = conn.execute("SELECT * FROM track_meta WHERE geo_hash = ?", (geo_hash,)).fetchone()
    now = _now_iso()
    if m is None:
        # `cover_hint`: eine Titelbild-Datei zu diesem Hash liegt noch im Cache,
        # die Meta-Zeile fehlt aber (frisches Archiv, alte Bilder). Übernehmen.
        conn.execute("INSERT INTO track_meta(geo_hash, cover, last_name, first_seen, last_seen) "
                     "VALUES(?,?,?,?,?) ON CONFLICT(geo_hash) DO NOTHING",
                     (geo_hash, cover_hint or "", name or "", now, now))
        if cover_hint:
            conn.execute("UPDATE tracks SET cover = ? WHERE geo_hash = ?", (cover_hint, geo_hash))
        return
    conn.execute(
        f"UPDATE tracks SET {', '.join(c + ' = ?' for c in _META_COLS)} WHERE geo_hash = ?",
        [m[c] for c in _META_COLS] + [geo_hash])
    # Hat der Nutzer die Fortbewegungsart selbst gesetzt, gewinnt sie — sonst
    # bleibt die Schätzung aus Name und Tempo stehen (leerer Wert = kein Eingriff).
    gewaehlt = (m["activity_user"] if "activity_user" in m.keys() else "") or ""
    if gewaehlt:
        conn.execute("UPDATE tracks SET activity = ? WHERE geo_hash = ?",
                     (gewaehlt, geo_hash))
    conn.execute("UPDATE track_meta SET last_seen = ?, last_name = ? WHERE geo_hash = ?",
                 (now, name or m["last_name"] or "", geo_hash))


def _set_meta(conn: sqlite3.Connection, path: str, **fields) -> bool:
    """Nutzer-Eingabe speichern: an den `geo_hash`, nicht an den Pfad.

    Wirkt damit automatisch auf ALLE Dateien mit identischem Streckenverlauf —
    dieselbe Tour zweimal exportiert heißt nicht, dass man sie zweimal
    bewerten muss.
    """
    r = conn.execute("SELECT geo_hash, name FROM tracks WHERE path = ?", (path,)).fetchone()
    if not r or not r["geo_hash"]:
        return False
    gh = r["geo_hash"]
    now = _now_iso()
    conn.execute("INSERT INTO track_meta(geo_hash, last_name, first_seen, last_seen) "
                 "VALUES(?,?,?,?) ON CONFLICT(geo_hash) DO NOTHING",
                 (gh, r["name"] or "", now, now))
    sets = ", ".join(f"{k} = ?" for k in fields)
    # 02.09.2026, Schnitt 2 — die Eingabe gilt für die ganze TOUR, also für
    # alle ihre Versionen. Vorher hing sie am `geo_hash`, also an genau einer
    # Version: Nach dem Heilen war die Bewertung weg, weil die neue Geometrie
    # einen neuen Hash hat. Ohne Tour-Zuordnung (frisches Archiv, Register
    # noch nicht gelaufen) bleibt es beim alten Verhalten.
    tid = _tour_of(conn, path)
    if tid:
        hashes = [z["geo_hash"] for z in conn.execute(
            "SELECT DISTINCT geo_hash FROM tracks WHERE tour_id = ? AND geo_hash != ''",
            (tid,)).fetchall()]
    else:
        hashes = [gh]
    for h in hashes:
        conn.execute("INSERT INTO track_meta(geo_hash, tour_id, last_name, first_seen, last_seen) "
                     "VALUES(?,?,?,?,?) ON CONFLICT(geo_hash) DO NOTHING",
                     (h, tid, r["name"] or "", now, now))
        conn.execute(f"UPDATE track_meta SET {sets}, last_seen = ? WHERE geo_hash = ?",
                     list(fields.values()) + [now, h])
    # Anzeige-Cache in allen Datei-Zeilen derselben Tour nachziehen.
    if tid:
        conn.execute(f"UPDATE tracks SET {sets} WHERE tour_id = ?",
                     list(fields.values()) + [tid])
    else:
        conn.execute(f"UPDATE tracks SET {sets} WHERE geo_hash = ?",
                     list(fields.values()) + [gh])
    conn.commit()
    return True


def _tour_of(conn: sqlite3.Connection, path: str) -> str:
    """Zu welcher Tour gehört diese Datei? Leer = noch nicht zugeordnet."""
    r = conn.execute("SELECT tour_id FROM tracks WHERE path = ?", (path,)).fetchone()
    return (r["tour_id"] if r and "tour_id" in r.keys() else "") or ""


def get_name_quelle(conn: sqlite3.Connection) -> str:
    """„Tourname aus“: "gpx" (Name in der Datei, Standard) oder "datei" (Dateiname)."""
    r = conn.execute("SELECT value FROM meta WHERE key = 'name_quelle'").fetchone()
    q = (r["value"] if r else "") or "gpx"
    return q if q in NAME_QUELLEN else "gpx"


def namen_anwenden(conn: sqlite3.Connection, quelle: Optional[str] = None, nur_tour: str = "") -> int:
    """Leitet `name` aller Datei-Zeilen neu aus `name_innen` + Dateiname ab (18.12.2026).

    Kein Lesen der Dateien: Zeilen von vor der Spalte `name_innen` bekommen einmal ihren bisherigen Namen als
    Innen-Namen (der entstand mit der Standardregel, die Rückkehr zu „gpx“ ergibt also wieder genau ihn). Unsere
    Speicher-Kopien (`<hash>.gpx.gz`) nehmen im Modus „datei“ den Dateinamen eines Fundorts derselben Tour. Selbst
    vergebene Namen (`display_name`) bleiben unberührt — sie stehen in eigener Spalte und gewinnen in der Anzeige.
    Gibt die Zahl geänderter Zeilen zurück."""
    q = quelle if quelle in NAME_QUELLEN else get_name_quelle(conn)
    conn.execute("UPDATE tracks SET name_innen = COALESCE(name, '') WHERE name_innen IS NULL")
    wo, arg = ("AND tour_id = ?", [nur_tour]) if nur_tour else ("", [])
    fund = {}
    if q == "datei":
        for r in conn.execute("SELECT tour_id, filename FROM tracks WHERE COALESCE(speicher,0) = 0 "
                              f"AND COALESCE(tour_id,'') != '' AND COALESCE(error,'') = '' {wo} ORDER BY path", arg):
            fund.setdefault(r["tour_id"], r["filename"])
    neu = []
    for r in conn.execute("SELECT path, name, name_innen, filename, speicher, tour_id FROM tracks "
                          f"WHERE COALESCE(error,'') = '' {wo}", arg).fetchall():
        datei = r["filename"] or Path(r["path"]).name
        if r["speicher"] and q == "datei" and fund.get(r["tour_id"] or ""):
            datei = fund[r["tour_id"]]
        n = name_ohne_status(name_aus_datei(r["name_innen"] or "", datei, q))
        if n and n != (r["name"] or ""):
            neu.append((n, r["path"]))
    if neu:
        conn.executemany("UPDATE tracks SET name = ? WHERE path = ?", neu)
    return len(neu)


@_locked
def set_name_quelle(conn: sqlite3.Connection, quelle: str) -> int:
    """Einstellung „Tourname aus“ speichern und den Bestand sofort umbenennen. Gibt die Zahl geänderter Zeilen."""
    if quelle not in NAME_QUELLEN:
        raise ValueError(f"unbekannte Namensquelle: {quelle!r}")
    conn.execute("INSERT INTO meta(key, value) VALUES('name_quelle', ?) "
                 "ON CONFLICT(key) DO UPDATE SET value=excluded.value", (quelle,))
    n = namen_anwenden(conn, quelle)
    conn.commit()
    return n


def _upsert(conn: sqlite3.Connection, row: dict) -> None:
    cols = ["path"] + [c for c in _TECH_COLS if c in row]
    vals = [row.get(c) for c in cols]
    sets = ", ".join(f"{c}=excluded.{c}" for c in cols if c != "path")
    conn.execute(
        f"INSERT INTO tracks({', '.join(cols)}) VALUES({', '.join('?' * len(cols))}) "
        f"ON CONFLICT(path) DO UPDATE SET {sets}",
        vals,
    )
    _apply_meta(conn, row.get("geo_hash") or "", row.get("name") or "",
                row.get("cover") or "")
    # 19.10.2026 — steht das Land schon in der Zeile (Ortslauf früher gelaufen), gilt
    # dessen Zone (Kanaren, Portugal, USA …) statt der Schätzung aus der Lage.
    if row.get("tag_lokal"):
        try:
            _tag_nachrechnen(conn, "path = ? AND COALESCE(country,'') != ''", [row["path"]])
        except sqlite3.Error as e:
            log.info("library: Ortstag mit Land nicht nachgerechnet (%s)", e)


# 18.10.2026 — so heißt eine Datei im Versionsspeicher: `<16 Hex>.gpx.gz`.
_VERSION_DATEINAME = re.compile(r"^([0-9a-f]{16})\.gpx\.gz$")


def version_kennung_aus_name(dateiname: str) -> str:
    """Versionskennung aus dem Namen einer Speicherdatei (`<kennung>.gpx.gz`), sonst ""."""
    m = _VERSION_DATEINAME.match(str(dateiname or ""))
    return m.group(1) if m else ""


@_locked
def meta_uebernehmen(conn: sqlite3.Connection, alt: str, neu: str) -> bool:
    """18.10.2026 — Nutzer-Eingaben (Favorit, Schlagwörter, Name, Titelbild …) einer
    Version für eine NEUE Version derselben Tour übernehmen, bevor deren Zeile entsteht.

    `_apply_meta` legt für eine unbekannte Kennung eine leere Meta-Zeile an; die
    neue Kachel stünde dann ohne Schlagwörter da. Vorhandenes wird nie überschrieben."""
    if not alt or not neu or alt == neu:
        return False
    if conn.execute("SELECT 1 FROM track_meta WHERE geo_hash = ?", (neu,)).fetchone():
        return False
    spalten = [r[1] for r in conn.execute("PRAGMA table_info(track_meta)").fetchall()
               if r[1] != "geo_hash"]
    liste = ", ".join(spalten)
    n = conn.execute(f"INSERT INTO track_meta(geo_hash, {liste}) "
                     f"SELECT ?, {liste} FROM track_meta WHERE geo_hash = ?", (neu, alt)).rowcount
    conn.commit()
    return bool(n)


def version_aufnehmen(conn: sqlite3.Connection, gpx_pfad: Path, thumbs_dir: Path,
                      import_cache: Path, map_thumbs_dir: Optional[Path] = None,
                      covers_dir: Optional[Path] = None,
                      tour_id: str = "") -> dict:
    """Eine in der App ENTSTANDENE Version als Archivzeile aufnehmen.

    02.09.2026 (Schnitt 3): Bis hierher entstand
    eine geheilte Tour dadurch, dass die App die Datei des Nutzers
    ÜBERSCHRIEB — mitsamt Sicherungsordner, der unbegrenzt wuchs, und einer
    Zuordnung über Dateinamen, die raten musste. Ab jetzt schreibt GPS Studio
    nie mehr in fremde Dateien: Die neue Version liegt in der Bibliothek, und
    diese Funktion macht daraus eine Zeile im Archiv.

    Der Unterschied zum gewöhnlichen Einlesen: Die Datei liegt nicht in einem
    beobachteten Ordner, sie wird also nie gescannt — sie muss hier einmal
    ausdrücklich aufgenommen werden.
    """
    gpx_pfad = Path(gpx_pfad)
    try:
        row = _row_from_file(gpx_pfad, str(gpx_pfad.parent), thumbs_dir, import_cache,
                             map_thumbs_dir, covers_dir)
    except Exception as e:      # noqa: BLE001
        # 02.09.2026, beim Cloud-Live-Test gefunden: EINE unlesbare Datei hat
        # die ganze Aufnahme abgebrochen — von 762 Touren landeten 22 im
        # Archiv. `scan()` fängt seit jeher je Datei ab; hier fehlte es.
        log.warning("version_aufnehmen: %s nicht lesbar — %s", gpx_pfad.name, e)
        return {"ok": False, "error": str(e)}
    if row.get("error"):
        return {"ok": False, "error": row["error"]}
    # 02.09.2026, auf einem echten Rechner aufgefallen: Nach einem Rollback
    # stand dieselbe Version ZWEIMAL im Archiv — einmal als Datei des Nutzers,
    # einmal als unsere Kopie in der Bibliothek. Die Kachel meldete daraufhin
    # „3×" (drei Dateien), obwohl es nur zwei Fundorte gibt.
    #
    # Gibt es zu dieser Geometrie schon eine echte Datei, braucht es keine
    # zweite Zeile: Die Bibliothekskopie ist Speicher, kein Fundort.
    row["speicher"] = 1        # das hier IST der Versionsspeicher
    # 18.10.2026 — Der Name einer Datei im Versionsspeicher IST ihre Versionskennung.
    # Bisher stimmte er immer mit dem Koordinaten-Hash überein; seit eine Korrektur
    # nur an Höhe oder Zeiten eine eigene Version bekommt, haben zwei Versionen
    # dieselben Koordinaten. Ihre Zeile muss trotzdem unter der eigenen Kennung
    # stehen — sonst fiele sie mit dem Original zusammen.
    kennung = version_kennung_aus_name(gpx_pfad.name)
    if kennung and kennung != row.get("geo_hash"):
        row["geo_hash"] = kennung
    # 14.09.2026 (Nacht-Review): Datei lesen und Vorschaubild zeichnen (oben) laufen
    # ohne Datenbank-Sperre — nur dieser Schreibteil ist gesperrt. Vorher hielt jede
    # Aufnahme die Sperre für die ganze Auswertung der Datei.
    with _DB_LOCK:
        vorhanden = conn.execute(
            "SELECT path FROM tracks WHERE geo_hash = ? AND error = '' "
            "AND COALESCE(speicher,0) = 0", (row.get("geo_hash") or "",)).fetchone()
        if vorhanden is not None:
            if tour_id:
                conn.execute("UPDATE tracks SET tour_id = ? WHERE geo_hash = ?",
                             (tour_id, row.get("geo_hash") or ""))
            conn.commit()
            return {"ok": True, "geo_hash": row.get("geo_hash") or "", "row": dict(vorhanden),
                    "vorhanden": True}
        _upsert(conn, row)
        if tour_id:
            conn.execute("UPDATE tracks SET tour_id = ? WHERE path = ?",
                         (tour_id, str(gpx_pfad)))
            # 18.12.2026 — „Tourname aus: Dateiname“: die neue Fassung heißt wie der Fundort ihrer Tour
            if get_name_quelle(conn) == "datei":
                try:
                    namen_anwenden(conn, "datei", nur_tour=tour_id)
                except sqlite3.Error as e:
                    log.info("version_aufnehmen: Name nach Dateiname nicht gesetzt (%s)", e)
        conn.commit()
    return {"ok": True, "geo_hash": row.get("geo_hash") or "", "row": row}


# ── Abfragen ─────────────────────────────────────────────────────────────────

_SORTS = {
    "date_desc": "started_at DESC, mtime DESC",
    "date_asc": "started_at ASC, mtime ASC",
    "dist_desc": "distance_m DESC",
    "dist_asc": "distance_m ASC",
    "asc_desc": "ascent_m DESC",
    "asc_asc": "ascent_m ASC",
    "dur_desc": "duration_s DESC",
    # 29.08.2026 (Marc: „kann ich im archiv irgendwie filtern um die tour zu
    # finden, die das anzeigt?") — Ausreißer-Jagd: schnellste zuerst.
    "maxspeed_desc": "max_speed_kmh DESC",
    "dur_asc": "duration_s ASC",
    "name_asc": "name COLLATE NOCASE ASC",
    "name_desc": "name COLLATE NOCASE DESC",
    "added_desc": "indexed_at DESC",
    # v0.9.501 — jede Spalte der Listenansicht ist anklickbar, also braucht
    # jede beide Richtungen. Vorher gab es zu Höhenmetern und Dauer nur „viel
    # zuerst": ein Klick auf die Kopfzeile hätte sich nicht umdrehen lassen.
    #
    # Schnitt, Startpunkt und Schlagwort fehlten ganz (Wunsch Beta-Tester:
    # „Ergänzung Durchschnittsgeschwindigkeit, Schlagwort, Startpunkt").
    "speed_desc": "avg_speed_kmh DESC",
    "speed_asc": "CASE WHEN avg_speed_kmh IS NULL OR avg_speed_kmh = 0 "
                 "THEN 1 ELSE 0 END, avg_speed_kmh ASC",
    # Leere Werte gehören in BEIDEN Richtungen ans Ende. Sonst beginnt
    # „Startpunkt A–Z" mit einer Bildschirmseite leerer Zellen — der Ortslauf
    # läuft im Hintergrund und ist bei einem frischen Archiv noch nicht durch.
    "place_asc": "CASE WHEN place = '' OR place IS NULL THEN 1 ELSE 0 END, "
                 "place COLLATE NOCASE ASC, started_at DESC",
    "place_desc": "CASE WHEN place = '' OR place IS NULL THEN 1 ELSE 0 END, "
                  "place COLLATE NOCASE DESC, started_at DESC",
    "tags_asc": "CASE WHEN tags = '' OR tags IS NULL THEN 1 ELSE 0 END, "
                "tags COLLATE NOCASE ASC, started_at DESC",
    "tags_desc": "CASE WHEN tags = '' OR tags IS NULL THEN 1 ELSE 0 END, "
                 "tags COLLATE NOCASE DESC, started_at DESC",
    "act_desc": "CASE WHEN activity = '' OR activity IS NULL THEN 1 ELSE 0 END, "
                "activity COLLATE NOCASE DESC, started_at DESC",
    # Nach Fortbewegungsart gruppiert (Wunsch Beta-Tester): erst alle Radtouren,
    # dann alle Wanderungen … innerhalb jeder Art die neuesten zuerst. Touren
    # ohne erkannte Art landen am Ende, nicht mittendrin.
    "act_asc": "CASE WHEN activity = '' OR activity IS NULL THEN 1 ELSE 0 END, "
               "activity COLLATE NOCASE ASC, started_at DESC",
    # Nur innerhalb einer Sammlung sinnvoll — siehe query().
    "collection": "started_at ASC",
}


# Alle Spalten AUSSER `geom`. Der Streckenverlauf ist mit Abstand die dickste
# Spalte (~1,6 KB je Tour) und wird nur von der Kartenansicht gebraucht — in
# `_to_dict` flog er bisher sofort wieder weg, nachdem SQLite ihn eingelesen
# hatte. Wird beim ersten Zugriff aus der Tabelle selbst gebildet, damit eine
# neue Spalte nicht vergessen werden kann.
_SPALTEN_OHNE_GEOM_CACHE: Optional[str] = None


# Spalten, die in einer Trefferliste nichts verloren haben: `geom` ist der
# vereinfachte Streckenverlauf, `fitmeta` der FIT-Rohblock (~1,2 KB je Tour).
# Bei 200 Kacheln je Nachladung wären das ein Viertel Megabyte, das niemand
# ansieht — beide werden erst beim Öffnen einer Tour einzeln nachgeladen.
_GROSSE_SPALTEN = ("geom", "fitmeta")


def _spalten_ohne_geom(conn: sqlite3.Connection) -> str:
    global _SPALTEN_OHNE_GEOM_CACHE
    if _SPALTEN_OHNE_GEOM_CACHE is None:
        namen = [r["name"] for r in conn.execute("PRAGMA table_info(tracks)").fetchall()]
        _SPALTEN_OHNE_GEOM_CACHE = ", ".join(n for n in namen if n not in _GROSSE_SPALTEN)
    return _SPALTEN_OHNE_GEOM_CACHE


# 12.10.2026 — gibt es irgendwo Dokumente zur Tour (core/dokumente)? Nur dann sucht die Archiv-Suche je Wort auch in
# deren Text; ohne Dokumente bleibt die Abfrage genau wie vorher (ein FTS-MATCH für alle Wörter).
_DOKUMENTE_DA = False
_DOK_TEIL = "tour_id IN (SELECT tour FROM tour_dokumente WHERE text_norm LIKE ? ESCAPE '\\')"


def _norm(s: str) -> str:
    """Kleinschreibung ohne Akzente — damit „Müritz" auch „muritz" findet."""
    s = unicodedata.normalize("NFKD", (s or "").lower())
    return "".join(c for c in s if not unicodedata.combining(c))


def _like_escape(s: str) -> str:
    """`%`, `_` und `\\` für ein LIKE-Muster entschärfen.

    Ohne das sind es Platzhalter statt Zeichen: „100%" fand die gesamte
    Sammlung, „Tour_2024" auch „Tour 2024". Gehört immer mit `ESCAPE '\\'`
    zusammen — sonst kennt SQLite den Backslash nicht als Fluchtzeichen.
    """
    return (s or "").replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")



_SEARCH_HAY = ("COALESCE(display_name,'') || ' ' || COALESCE(name,'') || ' ' || "
               "COALESCE(filename,'') || ' ' || COALESCE(tags,'') || ' ' || "
               "COALESCE(note,'') || ' ' || COALESCE(place,'') || ' ' || "
               "COALESCE(country,'') || ' ' || COALESCE(region,'') || ' ' || "
               "COALESCE(fit_profile,'')")


def _build_where(search="", year=None, activity="", fav_only=False, planned=None,
                 tags=None, min_km=None, max_km=None, bbox=None, collection_id=None,
                 include_errors=False, include_hidden=False, hidden_only=False,
                 missing_only=False, merged_only=False, include_merged=False,
                 von=None, bis=None, alle_dateien=False, verz=None, **_ignored) -> tuple:
    """Baut die WHERE-Klausel EINMAL — Liste und Statistik müssen zwingend
    dieselbe Auswahl meinen, sonst zählt die Statistik etwas anderes als das,
    was der Nutzer gerade sieht.

    `alle_dateien=True` hebt die Ein-Kachel-je-Tour-Regel auf. Das braucht
    genau eine Stelle: der Aufräum-Dialog für doppelte Dateien, der die
    Dateien ja gerade zeigen SOLL.
    """
    where, args = ["1=1"], []
    if not alle_dateien:
        # 02.09.2026, Schnitt 2 — eine Kachel je Tour, nicht je Datei.
        where.append("COALESCE(haupt,1) = 1")
    if not include_errors:
        where.append("error = ''")
    if hidden_only:
        # Der Bereich „Ausgeblendete" zeigt genau diese — nicht sie zusätzlich.
        where.append("hidden = 1")
    elif not include_hidden:
        where.append("hidden = 0")
    if missing_only:
        where.append("missing_since != ''")
    # 23.08.2026 — Zusammengeführte Tracks sind eine eigene Art: nur im eigenen
    # Bereich sichtbar, sonst überall raus (auch aus der Statistik).
    if merged_only:
        where.append("COALESCE(merged,0) = 1")
    elif not include_merged:
        where.append("COALESCE(merged,0) = 0")
    if year:
        where.append("year = ?"); args.append(int(year))
    # v0.9.505 — freier Zeitraum (Marc: „kann man nicht einfach einen
    # Datumsbereich einstellen"). `started_at` ist ISO-Text, deshalb reicht ein
    # Zeichenketten-Vergleich — „2025-03-14T…" liegt zwischen „2025-01-01" und
    # „2025-12-31z". Das `z` am Ende von `bis` schließt den letzten Tag MIT ein:
    # ohne das fiele „2025-12-31T09:00" aus dem Bereich, weil „2025-12-31T…"
    # größer ist als „2025-12-31".
    # 04.10.2026 (Marc: „dort einfach genau gleich wie bei Fotos") — „Nach Ordner" im Touren-Archiv: ein Ordner samt
    # Unterordnern, als Bereich über den Pfad (wie cfotos._where), kein LIKE.
    if verz:
        from .fotos import pfadbereich   # Audit B-9: eine Regel für Fotos und Touren (auch `C:\\`)
        where.append("(path > ? AND path < ?)"); args.extend(pfadbereich(verz))
    # 19.10.2026 — über den Ortstag statt den UTC-Text: „1.–1. Juni" zeigt genau die
    # Touren, die im Datumsbaum unter dem 1. Juni stehen.
    if von:
        where.append(f"{_TAG_SQL} >= ?"); args.append(str(von)[:10])
    if bis:
        where.append(f"{_TAG_SQL} <= ?"); args.append(str(bis)[:10])
    if activity:
        # Sammelposten (`grp:rad`) fassen mehrere Arten zusammen; alles andere
        # ist eine einzelne Art. Bewusst hier und nicht in der Oberfläche:
        # Liste, Karte und Statistik gehen alle durch `_build_where`, damit
        # zählt die Statistik garantiert dasselbe, was die Liste zeigt.
        if activity.startswith(GROUP_PREFIX):
            arten = ACT_GROUPS.get(activity[len(GROUP_PREFIX):], ())
            if arten:
                where.append(f"activity IN ({','.join('?' * len(arten))})")
                args.extend(arten)
            else:
                where.append("1=0")      # unbekannte Gruppe → nichts, nicht alles
        else:
            where.append("activity = ?"); args.append(activity)
    if fav_only:
        where.append("fav = 1")
    if planned is not None:
        # Effektiv heißt: die Hand-Korrektur schlägt die Schätzung.
        where.append("COALESCE(recorded_user, recorded) = ?")
        args.append(0 if planned else 1)
    if collection_id:
        where.append("geo_hash IN (SELECT geo_hash FROM collection_items WHERE collection_id = ?)")
        args.append(int(collection_id))
    if min_km is not None:
        where.append("distance_m >= ?"); args.append(float(min_km) * 1000)
    if max_km is not None:
        where.append("distance_m <= ?"); args.append(float(max_km) * 1000)
    if bbox:
        # Überlappung der Rechtecke, nicht Enthaltensein — sonst fällt eine
        # Tour raus, die nur zur Hälfte im gewählten Ausschnitt liegt.
        where.append("max_lat >= ? AND min_lat <= ? AND max_lon >= ? AND min_lon <= ?")
        args += [bbox["min_lat"], bbox["max_lat"], bbox["min_lon"], bbox["max_lon"]]
    for t in (tags or []):
        # `rz_norm`, nicht SQLites `lower()`: dessen Kleinschreibung kennt nur
        # ASCII (`lower('Ötztal')` bleibt 'Ötztal'), während Python die ganze
        # Unicode-Tabelle anwendet. Ein Schlagwort mit Umlaut war über diesen
        # Filter deshalb nie zu finden — während die Freitextsuche daneben es
        # fand, weil die schon immer über `rz_norm` lief.
        where.append("(',' || rz_norm(tags) || ',') LIKE ? ESCAPE '\\'")
        args.append(f"%,{_like_escape(_norm(t.strip()))},%")
    # Jedes Suchwort muss vorkommen — akzent-unempfindlich über `rz_norm`.
    # Findet der Text nichts, schlägt die Oberfläche den Begriff als ORT nach
    # und sucht über die Koordinaten weiter (siehe `library_search_place`).
    fts_woerter = []
    for w in (search or "").split():
        n = _norm(w)
        if not n:
            continue
        if _DOKUMENTE_DA:
            # Wort steht in der Tour ODER in einem ihrer Dokumente — je Wort, damit „Gantrisch Anmeldung“ auch findet,
            # wenn das eine Wort im Namen und das andere nur in der PDF-Ankündigung steht
            if _FTS_OK and len(n) >= 3:
                where.append(f"(path IN (SELECT path FROM tracks_fts WHERE tracks_fts MATCH ?) OR {_DOK_TEIL})")
                args.extend([_fts_anfrage([n]), f"%{_like_escape(n)}%"])
            else:
                where.append(f"(rz_norm({_SEARCH_HAY}) LIKE ? ESCAPE '\\' OR {_DOK_TEIL})")
                args.extend([f"%{_like_escape(n)}%", f"%{_like_escape(n)}%"])
            continue
        if _FTS_OK and len(n) >= 3:
            # 22.08.2026: über den Trigramm-Index (siehe `_fts_einrichten`);
            # kürzere Wörter als drei Zeichen kann der Index nicht, die gehen
            # weiter über LIKE.
            fts_woerter.append(n)
            continue
        # `%` und `_` sind in LIKE Platzhalter. Ohne Maskierung lieferte die
        # Suche nach „100%" die gesamte Sammlung und „Tour_2024" auch
        # „Tour 2024" — Treffer, die den Begriff gar nicht enthalten.
        where.append(f"rz_norm({_SEARCH_HAY}) LIKE ? ESCAPE '\\'")
        args.append(f"%{_like_escape(n)}%")
    if fts_woerter:
        where.append("path IN (SELECT path FROM tracks_fts WHERE tracks_fts MATCH ?)")
        args.append(_fts_anfrage(fts_woerter))
    return " AND ".join(where), args


@_locked
def query(
    conn: sqlite3.Connection,
    search: str = "",
    year: Optional[int] = None,
    activity: str = "",
    fav_only: bool = False,
    planned: Optional[bool] = None,
    tags: Optional[list] = None,
    min_km: Optional[float] = None,
    max_km: Optional[float] = None,
    bbox: Optional[dict] = None,
    sort: str = "date_desc",
    limit: int = 500,
    offset: int = 0,
    include_errors: bool = False,
    include_hidden: bool = False,
    hidden_only: bool = False,
    missing_only: bool = False,
    merged_only: bool = False,      # 23.08.2026 — zusammengeführte Tracks (eigener Bereich)
    include_merged: bool = False,
    with_geom: bool = False,
    collection_id: Optional[int] = None,
    von: Optional[str] = None,
    bis: Optional[str] = None,
    zuerst_geo: Optional[list] = None,
    verz: Optional[str] = None,      # 04.10.2026 — „Nach Ordner": Ordner samt Unterordnern
) -> dict:
    """Gefilterte Trefferliste + Gesamtzahl (für „x von y").

    `zuerst_geo` (14.09.2026): diese Touren (geo_hash) stehen oben — nach einem Import
    springt das Archiv auf „Alle Touren" und zeigt das Neue ausgewählt ganz vorn.
    Kein Filter, nur die Reihenfolge.

    Unlesbare Dateien bleiben standardmäßig draußen — als Kachel wären sie
    leer und ohne Werte. Sie sind über `errors()` erreichbar, damit sie nicht
    stillschweigend verschwinden.
    """
    sql_where, args = _build_where(
        search=search, year=year, activity=activity, fav_only=fav_only, planned=planned,
        merged_only=merged_only, include_merged=include_merged,
        tags=tags, min_km=min_km, max_km=max_km, bbox=bbox,
        collection_id=collection_id, include_errors=include_errors,
        include_hidden=include_hidden, hidden_only=hidden_only,
        missing_only=missing_only, von=von, bis=bis, verz=verz)
    order = _SORTS.get(sort, _SORTS["date_desc"])
    if collection_id and sort == "collection":
        # Eigene Reihenfolge der Sammlung (Etappe 1, 2, 3 …).
        order = ("(SELECT sort_index FROM collection_items ci "
                 f"WHERE ci.geo_hash = tracks.geo_hash AND ci.collection_id = {int(collection_id)})")
    # Der Freitext steckt seit v0.9.492 in `_build_where` (via `rz_norm`) —
    # dadurch zählt `stats()` genau die Zeilen, die hier auch angezeigt werden.
    #
    # Gezählt und geblättert wird in SQL, nicht in Python. Vorher wurde die
    # GESAMTE Treffermenge geladen und erst danach geschnitten: Für 200
    # sichtbare Kacheln wanderten bei 5000 Touren alle 5000 Zeilen samt
    # Streckenverlauf (je ~1,6 KB) durch den Speicher. Und `geom` wird nur von
    # der Kartenansicht gebraucht — sonst gar nicht erst mitlesen.
    total = conn.execute(
        f"SELECT COUNT(*) FROM tracks WHERE {sql_where}", args).fetchone()[0]

    # `with_geom` will den Streckenverlauf für die Karte — NICHT den
    # FIT-Rohblock. Ein `SELECT *` schleppte den bei jeder Kartenansicht mit,
    # obwohl ihn dort nichts anfasst. Nur `get_track` (eine Tour) liest ihn.
    spalten = (_spalten_ohne_geom(conn) + ", geom") if with_geom \
        else _spalten_ohne_geom(conn)
    # 09.10.2026 (Detailspalte „Strecke: Rundweg / Punkt zu Punkt“) — nur Start und Ziel aus dem Verlauf, nicht der ganze Verlauf
    if not with_geom:
        spalten += (", json_extract(CASE WHEN json_valid(geom) THEN geom END, '$[0]') AS geom_a"
                    ", json_extract(CASE WHEN json_valid(geom) THEN geom END, '$[#-1]') AS geom_z")
    # 02.09.2026, Schnitt 2 — was die Kachel über die TOUR sagen muss:
    # an wie vielen Orten sie liegt und wie viele Versionen es gibt. Beides
    # als Unterabfrage; ein JOIN würde die WHERE-Klausel verkomplizieren, die
    # Liste und Statistik sich teilen.
    # ⚠️ `tracks.tour_id != ''` ist Pflicht: Solange die Zuordnung noch nicht
    # gelaufen ist, sind ALLE tour_id leer — ohne diese Bedingung zählte jede
    # Kachel den ganzen Bestand und trug „717×" (auf einem echten Rechner
    # genau so passiert).
    spalten += (
        # Unsere eigenen Kopien im Versionsspeicher sind Speicher, kein
        # Fundort. Sie mitzuzählen ergab „3×" für eine Tour, die an zwei Orten
        # liegt. Erkannt an der Spalte, NICHT an der Endung: seit dem
        # 02.09.2026 liest das Archiv auch `.gpx.gz` aus beobachteten Ordnern.
        ", (SELECT COUNT(*) FROM tracks t2 WHERE t2.tour_id = tracks.tour_id"
        "   AND COALESCE(t2.speicher,0) = 0"
        "   AND COALESCE(tracks.tour_id,'') != '') AS n_dateien"
        ", (SELECT COUNT(DISTINCT t2.geo_hash) FROM tracks t2 "
        "   WHERE t2.tour_id = tracks.tour_id"
        "   AND COALESCE(tracks.tour_id,'') != '') AS n_versionen"
        ", (SELECT tm.first_seen FROM track_meta tm "
        "   WHERE tm.geo_hash = tracks.geo_hash) AS hinzugefuegt")
    order_args: list = []
    gz = [str(g) for g in (zuerst_geo or []) if g][:200]
    if gz:
        order = f"(tracks.geo_hash IN ({','.join('?' * len(gz))})) DESC, {order}"
        order_args = gz
    sql = f"SELECT {spalten} FROM tracks WHERE {sql_where} ORDER BY {order}"
    if limit:
        sql += f" LIMIT {int(limit)} OFFSET {int(offset)}"
    rows = conn.execute(sql, list(args) + order_args).fetchall()
    return {"total": total, "items": [_to_dict(r, with_geom=with_geom) for r in rows]}


def _rundweg(geom_text) -> "bool | None":
    """09.10.2026 — Rundweg (Start und Ziel < 300 m auseinander) oder Punkt zu Punkt; None ohne Verlauf."""
    try:
        g = json.loads(geom_text) if isinstance(geom_text, str) else geom_text
        if not g or len(g) < 2:
            return None
        (lo1, la1), (lo2, la2) = g[0][:2], g[-1][:2]
        dx = (lo2 - lo1) * 111320.0 * math.cos(math.radians((la1 + la2) / 2))
        dy = (la2 - la1) * 110540.0
        return (dx * dx + dy * dy) ** 0.5 < 300.0
    except (TypeError, ValueError, IndexError):
        return None


def geoms(conn: sqlite3.Connection, pfade: list) -> dict:
    """Vereinfachte Streckenverläufe [[lon,lat],…] für einzelne Touren (Kartenbilder im Archiv)."""
    raus = {}
    pf = [str(p) for p in (pfade or []) if p][:200]
    for i in range(0, len(pf), 100):
        teil = pf[i:i + 100]
        for r in conn.execute(f"SELECT path, geom FROM tracks WHERE path IN ({','.join('?' * len(teil))})", teil):
            try:
                raus[r["path"]] = geom_anzeige(json.loads(r["geom"] or "[]"))   # 20.10.2026 Datumsgrenze (Kartenbild)
            except (TypeError, ValueError):
                raus[r["path"]] = []
    return raus


def _to_dict(r: sqlite3.Row, with_geom: bool = False) -> dict:
    d = dict(r)
    if "geom" in d:
        d["rundweg"] = _rundweg(d.get("geom"))
    elif "geom_a" in d:
        a_, z_ = d.pop("geom_a", None), d.pop("geom_z", None)
        d["rundweg"] = _rundweg(f"[{a_},{z_}]") if a_ and z_ else None
    # Der Streckenverlauf ist nur für die Kartenansicht nötig. Bei 700 Touren
    # sind das sonst 700 × 80 Koordinaten, die durch die Brücke müssen, ohne
    # dass sie jemand anschaut.
    if with_geom:
        try:
            d["geom"] = geom_anzeige(json.loads(d.get("geom") or "[]"))   # 20.10.2026 Datumsgrenze
        except (TypeError, ValueError):
            d["geom"] = []
    else:
        d.pop("geom", None)
    # Welches Bild die Kachel zeigt: eigenes Titelbild schlägt Kartenbild,
    # Kartenbild schlägt die reine Linienzeichnung.
    d["image"] = d.get("cover") or d.get("map_thumb") or d.get("thumb") or ""
    d["image_kind"] = ("cover" if d.get("cover")
                       else "map" if d.get("map_thumb")
                       else "line" if d.get("thumb") else "")
    try:
        d["sensors"] = json.loads(d.get("sensors") or "[]")
    except (TypeError, ValueError):
        d["sensors"] = []
    d["tag_list"] = [t for t in (d.get("tags") or "").split(",") if t.strip()]
    # v0.9.501 — der FIT-Rohblock bleibt in der Datenbank; nach draußen geht nur
    # der kuratierte Auszug. `fitmeta` steckt nur in `get_track` (Detailansicht),
    # in Listen ist die Spalte gar nicht erst mitgelesen.
    if "fitmeta" in d:
        try:
            roh = json.loads(d.get("fitmeta") or "{}")
        except (TypeError, ValueError):
            roh = {}
        d["fit_fields"] = _fitmeta.anzeige_paare(roh)
        d["fit_raw_n"] = sum(len(v) for v in roh.values() if isinstance(v, dict))
        d.pop("fitmeta", None)
    # Startpunkt für die Listenansicht (Wunsch Beta-Tester). `place` ist der Ort,
    # `region` die Gegend darum — beides füllt der Ortslauf im Hintergrund. Kurz
    # für die Spalte, lang für den Tooltip.
    _ort = (d.get("place") or "").strip()
    _reg = (d.get("region") or "").strip()
    _land = (d.get("country") or "").strip()
    d["startort"] = _ort or _reg.split(" · ")[0] or _land
    d["startort_lang"] = " · ".join(x for x in (_ort, _reg, _land) if x)
    # Der eigene Name gewinnt; der Datei-Name bleibt daneben sichtbar.
    d["file_name"] = d.get("name") or ""
    d["name"] = (d.get("display_name") or "").strip() or d.get("name") or d.get("filename") or ""
    d["renamed"] = bool((d.get("display_name") or "").strip())
    d["hidden"] = int(d.get("hidden") or 0)
    # „gemacht" ist die effektive Bewertung: Hand-Korrektur schlägt Schätzung.
    eff = d.get("recorded_user")
    d["recorded_eff"] = int(eff if eff is not None else (d.get("recorded") or 0))
    d["recorded_manual"] = eff is not None
    d["planned"] = 0 if d["recorded_eff"] else 1
    d["distance_km"] = round((d.get("distance_m") or 0) / 1000.0, 2)
    d["missing_since"] = d.get("missing_since") or ""
    # KEIN Zugriff auf die Platte je Zeile. Das kostete bei 5000 Touren allein
    # 34 ms — und zwar bei JEDER Abfrage. Schlimmer: Genau die Datenträger, für
    # die `missing_since` erfunden wurde (abgezogene Platte, Netzlaufwerk),
    # antworten auf so eine Nachfrage sekundenlang oder gar nicht; das Archiv
    # stand dann bei jedem Tastendruck. `missing_since` weiß dasselbe, und es
    # steht schon in der Zeile.
    d["exists"] = not d["missing_since"]
    d["missing_days"] = round(_days_since(d["missing_since"])) if d["missing_since"] else 0
    d["check"] = _check_dict(d)
    d.pop("check_json", None)
    return d


# ── Track-Check (10.09.2026) ─────────────────────────────

def _check_werte(pts, stats, name: str = "", geplant: bool = False,
                 aktivitaet: Optional[str] = None) -> dict:
    """Befunde zählen → die drei Spalten. Nie eine Ausnahme nach draußen.
    `aktivitaet` (wandern, rad …) ist der Hinweis für die Schwellen je Bewegungsart."""
    try:
        r = _trackcheck.pruefen(pts, local_time_n=int(getattr(stats, "zeit_ohne_zone", 0) or 0),
                                geplant=bool(geplant), aktivitaet=aktivitaet or None)
        return {"check_json": json.dumps(r["befunde"], separators=(",", ":"), ensure_ascii=False),
                "check_stufe": r["hoechste"], "check_ts": _now_iso()}
    except Exception as e:  # noqa: BLE001
        log.warning("track-check: %s: %s", name, e)
        return {"check_json": "", "check_stufe": "", "check_ts": ""}


def _check_dict(d: dict) -> dict:
    """Aus den Spalten den Block, den die Oberfläche zeigt: sichtbare Befunde
    (ohne die abgewählten), Marke für die Kachel (rot/gelb/leer), Abgewähltes."""
    try:
        befunde = json.loads(d.get("check_json") or "[]")
    except (TypeError, ValueError):
        befunde = []
    ok = [k for k in (d.get("check_ok") or "").split(",") if k]
    f = _trackcheck.filtern(befunde if isinstance(befunde, list) else [], ok)
    return {"befunde": f["befunde"], "abgewaehlt": f["abgewaehlt"], "marke": f["marke"],
            "hoechste": f["hoechste"], "ok": ok, "ts": d.get("check_ts") or "",
            "geprueft": bool(d.get("check_ts")),
            # 16.10.2026 — Ergebnis von älteren Prüfregeln (trackcheck.REGELN_STAND): wird beim
            # nächsten Anfassen der Tour (Detail, Inspektor, Lade-Hinweis) neu gerechnet.
            "veraltet": _trackcheck.veraltet(d.get("check_ts"))}


def punkte_lesen(path: str, import_cache: Path):
    """Punkte + Stats einer Archiv-Datei (auch .gpx.gz und Fremdformate).
    Fehlt die Datei, springt die Bibliothekskopie ein (ERSATZ_HOOK, 30.11.2026)."""
    if ERSATZ_HOOK is not None and path and not os.path.exists(str(path)):
        try:
            ersatz = ERSATZ_HOOK(str(path))
        except Exception:  # noqa: BLE001
            ersatz = ""
        if ersatz:
            path = ersatz
    p = Path(path)
    gpx_path = str(p)
    if p.suffix.lower() != ".gpx" and not p.name.lower().endswith(".gpx.gz"):
        gpx_path = cimports.ensure_gpx(str(p), import_cache)
    text = None
    if gpx_path == str(p) and p.name.lower().endswith(".gpx.gz"):
        import gzip as _gzip
        with _gzip.open(p, "rt", encoding="utf-8") as fh:
            text = fh.read()
    return cgpx.parse_gpx(gpx_path, text=text)


def track_check_datei(conn: sqlite3.Connection, path: str, import_cache: Path) -> dict:
    """Eine Datei (neu) prüfen und die Spalten schreiben. Liefert den Check-Block.

    14.09.2026 (Nacht-Review): Die Datenbank-Sperre umfasste auch das Lesen und
    Auswerten der Datei — bei großen Tracks, FIT-Umwandlung oder NAS Sekunden je
    Datei. „Alle prüfen" hielt das Archiv damit praktisch dauerhaft gesperrt,
    obwohl `track_check_alle` genau das vermeiden sollte. Jetzt gesperrt nur noch
    Lesen der Zeile und Schreiben des Ergebnisses; die Datei wird ohne Sperre gelesen.
    """
    with _DB_LOCK:
        r = conn.execute("SELECT path, filename, recorded, recorded_user, activity FROM tracks WHERE path = ?",
                         (path,)).fetchone()
    if not r:
        return {"ok": False, "error": _i18n.t_aktiv("error.nicht_im_archiv", "Diese Tour liegt nicht im Archiv")}
    try:
        pts, stats = punkte_lesen(path, import_cache)
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}
    w = _check_werte(pts, stats, r["filename"] or "", geplant=not ist_aufgezeichnet(r),
                     aktivitaet=r["activity"] or None)
    if not w["check_ts"]:
        return {"ok": False, "error": _i18n.t_aktiv("library.err_pruefung", "Prüfung fehlgeschlagen")}
    with _DB_LOCK:
        conn.execute("UPDATE tracks SET check_json = ?, check_stufe = ?, check_ts = ? WHERE path = ?",
                     (w["check_json"], w["check_stufe"], w["check_ts"], path))
        conn.commit()
        row = conn.execute("SELECT check_json, check_stufe, check_ts, check_ok FROM tracks WHERE path = ?",
                           (path,)).fetchone()
    if row is None:      # inzwischen aus dem Archiv entfernt
        return {"ok": False, "error": _i18n.t_aktiv("error.nicht_im_archiv", "Diese Tour liegt nicht im Archiv")}
    return {"ok": True, "check": _check_dict(dict(row))}


def _reparierbar(p: Path) -> Optional[dict]:
    """Beschädigte GPX auf Reparierbarkeit prüfen (core/gpxrepair). None = nein."""
    try:
        if p.suffix.lower() != ".gpx" or p.stat().st_size > 50 * 1024 * 1024:
            return None
        a = _gpxrepair.analysieren(p.read_bytes())
        return a if a.get("reparierbar") else None
    except Exception:  # noqa: BLE001
        return None


def datei_reparieren(path: str) -> dict:
    """Die reparierte Fassung einer beschädigten Datei erzeugen (nur Bytes, nichts
    geschrieben): {"ok", "data", "schritte", "n_points"}."""
    p = Path(path)
    try:
        data = p.read_bytes()
    except OSError as e:
        return {"ok": False, "error": str(e)}
    return _gpxrepair.reparieren(data)


@_locked
def fehlerzeile_repariert(conn: sqlite3.Connection, path: str, neu_gh: str) -> None:
    """Die alte Fehler-Zeile wegräumen und vermerken, wohin die Reparatur führte."""
    conn.execute("UPDATE tracks SET hidden = 1, error = ? WHERE path = ?",
                 (f"repariert → {neu_gh}", path))
    conn.commit()


def ist_aufgezeichnet(row) -> bool:
    """Gemacht oder geplant? Die Hand-Korrektur schlägt die Schätzung."""
    try:
        eff = row["recorded_user"]
    except (KeyError, IndexError):
        eff = None
    if eff is None:
        try:
            eff = row["recorded"]
        except (KeyError, IndexError):
            eff = 1
    return bool(int(eff or 0)) if eff is not None else True


def _check_kandidaten(conn: sqlite3.Connection, nur_ungeprueft: bool) -> list:
    wo = ("COALESCE(error,'') = '' AND COALESCE(haupt,1) = 1 "
          "AND COALESCE(missing_since,'') = ''")
    werte: list = []
    if nur_ungeprueft:
        # 16.10.2026 — „ungeprüft" heißt auch: mit älteren Regeln geprüft (trackcheck.REGELN_STAND)
        wo += " AND (COALESCE(check_ts,'') = '' OR check_ts < ?)"
        werte.append(_trackcheck.REGELN_STAND)
    return [r["path"] for r in conn.execute(
        f"SELECT path FROM tracks WHERE {wo} ORDER BY started_at DESC", werte).fetchall()]


def track_check_alle(conn: sqlite3.Connection, import_cache: Path, *,
                     nur_ungeprueft: bool = True,
                     progress: Optional[Callable[[dict], None]] = None,
                     should_stop: Optional[Callable[[], bool]] = None) -> dict:
    """Den Bestand prüfen — nur auf Knopfdruck oder nach der einmaligen Frage
    nach dem Update (Marc: „nichts läuft ungefragt im Hintergrund"). Sperrt die
    Datenbank je Datei, nicht für den ganzen Lauf: das Archiv bleibt bedienbar."""
    with _DB_LOCK:
        pfade = _check_kandidaten(conn, nur_ungeprueft)
    total = len(pfade)
    n = rot = gelb = fehler = 0
    t0 = time.perf_counter()
    for i, pf in enumerate(pfade):
        if should_stop and should_stop():
            break
        if progress:
            progress({"done": i, "total": total, "current": os.path.basename(pf)})
        r = track_check_datei(conn, pf, import_cache)
        if r.get("ok"):
            n += 1
            m = (r.get("check") or {}).get("marke") or ""
            rot += m == "rot"
            gelb += m == "gelb"
        else:
            fehler += 1
    res = {"ok": True, "n": n, "total": total, "rot": rot, "gelb": gelb, "fehler": fehler,
           "abgebrochen": bool(should_stop and should_stop()),
           "sekunden": round(time.perf_counter() - t0, 1)}
    if progress:
        progress(dict(res, done=n + fehler))
    log.info("track-check: %d von %d geprüft — %d rot, %d gelb, %d Fehler, %.1f s",
             n, total, rot, gelb, fehler, res["sekunden"])
    return res


@_locked
def track_check_stand(conn: sqlite3.Connection) -> dict:
    """Wie viele Touren sind ungeprüft, wie viele tragen eine Marke?"""
    rows = conn.execute(
        "SELECT check_json, check_ts, check_ok FROM tracks WHERE COALESCE(error,'') = '' "
        "AND COALESCE(haupt,1) = 1 AND COALESCE(missing_since,'') = ''").fetchall()
    total = len(rows)
    ungeprueft = rot = gelb = 0
    for r in rows:
        if not r["check_ts"]:
            ungeprueft += 1
            continue
        m = _check_dict(dict(r))["marke"]
        rot += m == "rot"
        gelb += m == "gelb"
    return {"ok": True, "total": total, "ungeprueft": ungeprueft, "geprueft": total - ungeprueft,
            "rot": rot, "gelb": gelb}


@_locked
def set_check_ok(conn: sqlite3.Connection, path: str, key: str, ok: bool) -> dict:
    """„Ist so in Ordnung" je Version (geo_hash) und Befund-Art an/aus."""
    key = str(key or "").strip()
    if key not in _trackcheck.STUFEN:
        return {"ok": False, "error": "unbekannte Befund-Art"}
    r = conn.execute("SELECT geo_hash, name FROM tracks WHERE path = ?", (path,)).fetchone()
    if not r or not r["geo_hash"]:
        return {"ok": False, "error": _i18n.t_aktiv("error.nicht_im_archiv", "Diese Tour liegt nicht im Archiv")}
    gh = r["geo_hash"]
    now = _now_iso()
    conn.execute("INSERT INTO track_meta(geo_hash, last_name, first_seen, last_seen) "
                 "VALUES(?,?,?,?) ON CONFLICT(geo_hash) DO NOTHING", (gh, r["name"] or "", now, now))
    m = conn.execute("SELECT check_ok FROM track_meta WHERE geo_hash = ?", (gh,)).fetchone()
    liste = [k for k in ((m["check_ok"] if m else "") or "").split(",") if k]
    if ok and key not in liste:
        liste.append(key)
    if not ok:
        liste = [k for k in liste if k != key]
    wert = ",".join(liste)
    conn.execute("UPDATE track_meta SET check_ok = ?, last_seen = ? WHERE geo_hash = ?", (wert, now, gh))
    conn.execute("UPDATE tracks SET check_ok = ? WHERE geo_hash = ?", (wert, gh))
    conn.commit()
    row = conn.execute("SELECT check_json, check_stufe, check_ts, check_ok FROM tracks WHERE path = ?",
                       (path,)).fetchone()
    return {"ok": True, "check": _check_dict(dict(row))}


@_locked
def get_track(conn: sqlite3.Connection, path: str) -> Optional[dict]:
    r = conn.execute("SELECT * FROM tracks WHERE path = ?", (path,)).fetchone()
    if not r:
        return None
    d = _to_dict(r)
    # `activity_user` steht in `track_meta` und sagt der Oberfläche, ob die Art
    # geschätzt oder von Hand gesetzt ist. Bewusst hier nachgeschlagen statt per
    # JOIN in `query()`: die Bedingungen dort sind ohne Tabellen-Präfix
    # geschrieben, ein JOIN machte `geo_hash` mehrdeutig — und gebraucht wird
    # der Wert nur in der Detailspalte, also für genau eine Tour.
    m = conn.execute("SELECT activity_user FROM track_meta WHERE geo_hash = ?",
                     (d.get("geo_hash") or "",)).fetchone()
    d["activity_user"] = (m["activity_user"] if m else "") or ""
    return d


def _count_hidden(filters: dict) -> tuple:
    """SQL + Argumente für „wie viele ausgeblendete passen zu diesen Filtern"."""
    f = dict(filters)
    f.pop("fav_only", None)
    f.pop("planned", None)
    f["hidden_only"] = True
    w, a = _build_where(**f)
    return (f"SELECT COUNT(*) FROM tracks WHERE {w}", a)


# 14.09.2026 (Nacht-Review): `stats()` sind rund 17 volle Durchläufe über die
# Tabelle — bei 20 000 Touren 340 ms. Die Oberfläche fragt bei JEDEM Neuladen
# zweimal (Auswahl + Bestand, oft mit denselben Filtern) und auch beim Sortieren,
# das die Zahlen gar nicht ändert. Zwischenspeicher je Filter, gültig solange die
# Datenbank unverändert ist: `total_changes` zählt die eigenen Schreibvorgänge,
# `PRAGMA data_version` die Commits anderer Verbindungen (Scan-Faden, Fotos).
_STATS_CACHE: dict = {}
_STATS_CACHE_MAX = 16
_STATS_CACHE_TTL_S = 60.0


def _stats_stand(conn: sqlite3.Connection) -> tuple:
    # 06.10.2026 (Nutzer-Log: „sqlite3.InterfaceError: bad parameter or other API misuse" in library_stats beim Start)
    # — das PRAGMA lief OHNE Sperre auf der gemeinsamen Verbindung, während ein anderer Faden sie benutzte.
    try:
        with _DB_LOCK:
            dv = conn.execute("PRAGMA data_version").fetchone()[0]
    except sqlite3.Error:
        return ()
    return (id(conn), conn.total_changes, dv)


@_locked
def datumsbaum(conn: sqlite3.Connection, **filters) -> list:
    """Touren je Tag (Starttag) für „Nach Datum" in der Seitenleiste (04.10.2026, wie bei den Fotos). Die Datumsteile
    des Filters gelten hier nicht, sonst schrumpfte der Baum beim Klicken."""
    f = {k: v for k, v in filters.items() if k not in ("von", "bis", "year", "limit", "offset", "sort")}
    wo, args = _build_where(**f)
    # 05.10.2026 — unter _DB_LOCK: beim Öffnen fragt die Oberfläche Statistik und beide Bäume gleichzeitig; parallel auf
    # derselben Verbindung kam „sqlite3.InterfaceError: bad parameter or other API misuse" (Marcs Log)
    with _DB_LOCK:
        # 19.10.2026 — Tag in der Ortszeit der Tour (`tag_lokal`), nicht der UTC-Tag
        rows = conn.execute(f"SELECT {_TAG_SQL} AS tag, COUNT(*) AS n FROM tracks WHERE {wo} "
                            f"AND started_at IS NOT NULL AND started_at != '' GROUP BY tag ORDER BY tag", args).fetchall()
    return [{"tag": r["tag"], "n": r["n"]} for r in rows if r["tag"] and len(r["tag"]) == 10]


def ordnerbaum(conn: sqlite3.Connection, **filters) -> dict:
    """Touren je Verzeichnis + die beobachteten Wurzeln für „Nach Ordner" (04.10.2026). Touren außerhalb der Ordner
    (importiert, zusammengeführt) zählen in `ausserhalb`."""
    f = {k: v for k, v in filters.items() if k not in ("verz", "search", "limit", "offset", "sort")}
    wo, args = _build_where(**f)
    with _DB_LOCK:
        wurzeln = [r["path"] for r in conn.execute("SELECT path FROM folders ORDER BY path")]
        pfade = [r[0] for r in conn.execute(f"SELECT path FROM tracks WHERE {wo}", args)]
    zaehl: dict = {}
    ausserhalb = 0
    for p in pfade:
        d = os.path.dirname(p)
        if any(d == w or d.startswith(w.rstrip("/\\") + os.sep) for w in wurzeln):
            zaehl[d] = zaehl.get(d, 0) + 1
        else:
            ausserhalb += 1
    return {"wurzeln": wurzeln, "verz": sorted(zaehl.items()), "ausserhalb": ausserhalb}


def stats(conn: sqlite3.Connection, **filters) -> dict:
    """Zahlen zur aktuellen Auswahl — dieselben Filter wie `query()`.

    Ohne Filter also das ganze Archiv, mit `collection_id` genau eine Sammlung,
    mit `planned=False` nur die gemachten Touren. So passt die Statistik immer
    zu dem, was gerade auf dem Schirm ist.
    """
    import copy
    stand = _stats_stand(conn)
    try:
        schluessel = json.dumps(filters, sort_keys=True, default=str)
    except (TypeError, ValueError):
        schluessel = None
    jetzt = time.monotonic()
    if stand and schluessel is not None:
        treffer = _STATS_CACHE.get(schluessel)
        if treffer and treffer[0] == stand and jetzt - treffer[1] < _STATS_CACHE_TTL_S:
            return copy.deepcopy(treffer[2])
    with _DB_LOCK:   # 05.10.2026 — s. datumsbaum: parallele Aufrufe beim Öffnen
        ergebnis = _stats_rechnen(conn, **filters)
    if stand and schluessel is not None:
        if len(_STATS_CACHE) >= _STATS_CACHE_MAX:
            _STATS_CACHE.pop(next(iter(_STATS_CACHE)))
        # Stand NACH dem Rechnen gleich vorher? Sonst nicht merken (parallel geschrieben).
        if _stats_stand(conn) == stand:
            _STATS_CACHE[schluessel] = (stand, jetzt, copy.deepcopy(ergebnis))
    return ergebnis


def _stats_rechnen(conn: sqlite3.Connection, **filters) -> dict:
    sql_where, args = _build_where(**filters)
    search = (filters.get("search") or "").strip()

    def rows(sql, extra=()):
        return conn.execute(sql, args + list(extra)).fetchall()

    r = conn.execute(
        f"SELECT COUNT(*) n, COALESCE(SUM(distance_m),0) d, COALESCE(SUM(ascent_m),0) a, "
        f"COALESCE(SUM(descent_m),0) de, COALESCE(SUM(moving_time_s),0) t, "
        f"COALESCE(MAX(distance_m),0) dmax, COALESCE(MAX(ascent_m),0) amax, "
        f"MIN(NULLIF(year,0)) y0, MAX(year) y1 "
        f"FROM tracks WHERE {sql_where}", args).fetchone()

    years = [{"year": x["year"], "n": x["n"], "km": round(x["d"] / 1000.0, 1),
              "ascent_m": round(x["a"] or 0), "hours": round((x["t"] or 0) / 3600.0, 1)}
             for x in rows(f"SELECT year, COUNT(*) n, SUM(distance_m) d, SUM(ascent_m) a, "
                           f"SUM(moving_time_s) t FROM tracks WHERE {sql_where} AND year > 0 "
                           f"GROUP BY year ORDER BY year")]

    # Monate: „01"…„12" quer über alle Jahre — zeigt die Saison.
    months = [{"month": int(x["m"] or 0), "n": x["n"], "km": round((x["d"] or 0) / 1000.0, 1)}
              for x in rows(f"SELECT CAST(substr({_TAG_SQL}, 6, 2) AS INTEGER) m, COUNT(*) n, "
                            f"SUM(distance_m) d FROM tracks WHERE {sql_where} "
                            f"AND length({_TAG_SQL}) >= 7 GROUP BY m ORDER BY m")]

    acts = [{"activity": x["activity"] or "", "n": x["n"], "km": round((x["d"] or 0) / 1000.0, 1)}
            for x in rows(f"SELECT activity, COUNT(*) n, SUM(distance_m) d FROM tracks "
                          f"WHERE {sql_where} GROUP BY activity ORDER BY n DESC")]

    # Fortbewegungsart je Jahr und je Monat (Wunsch Beta-Tester: „Vergleichen von
    # Fortbewegungsarten Monat mit Monat und Jahr mit Jahr — wie viel km und/oder
    # Zeit ich gewandert, gelaufen und Fahrrad gefahren bin").
    #
    # Beides in EINER Abfrage je Ebene statt einer pro Art: Bei einem Dutzend
    # Arten und acht Jahren wären das sonst hundert Durchläufe über die Tabelle.
    # Die Oberfläche bekommt flache Zeilen und gruppiert selbst.
    act_jahr = [{"year": x["y"], "activity": x["activity"] or "", "n": x["n"],
                 "km": round((x["d"] or 0) / 1000.0, 1),
                 "hours": round((x["t"] or 0) / 3600.0, 1)}
                for x in rows(
                    f"SELECT year y, activity, COUNT(*) n, SUM(distance_m) d, "
                    f"SUM(COALESCE(moving_time_s, duration_s)) t FROM tracks "
                    f"WHERE {sql_where} AND year > 0 "
                    f"GROUP BY y, activity ORDER BY y, n DESC")]

    act_monat = [{"month": x["m"], "activity": x["activity"] or "", "n": x["n"],
                  "km": round((x["d"] or 0) / 1000.0, 1),
                  "hours": round((x["t"] or 0) / 3600.0, 1)}
                 for x in rows(
                     f"SELECT substr({_TAG_SQL}, 1, 7) m, activity, COUNT(*) n, "
                     f"SUM(distance_m) d, SUM(COALESCE(moving_time_s, duration_s)) t "
                     f"FROM tracks WHERE {sql_where} AND length({_TAG_SQL}) >= 7 "
                     f"GROUP BY m, activity ORDER BY m, n DESC")]

    # ISO-Kalenderwochen (v0.9.505). ⚠️ SQLite kann das nicht: `strftime('%W')`
    # zählt ab dem ersten Sonntag und weicht an Jahreswechseln von ISO ab — der
    # 1. Januar 2027 liegt nach ISO in Woche 53 des Vorjahres, nach SQLite in
    # Woche 0 des neuen. Garmin und Komoot rechnen nach ISO, also wir auch.
    # Deshalb hier gruppieren statt in SQL: eine Abfrage, Zuordnung in Python.
    _wochen: dict = {}
    for x in rows(f"SELECT {_TAG_SQL} AS tag, activity, distance_m d, "
                  f"COALESCE(moving_time_s, duration_s) t FROM tracks "
                  f"WHERE {sql_where} AND length({_TAG_SQL}) >= 10"):
        try:
            d = _date.fromisoformat(str(x["tag"])[:10])
        except ValueError:
            continue
        iso = d.isocalendar()
        schluessel = (f"{iso[0]}-W{iso[1]:02d}", x["activity"] or "")
        e = _wochen.setdefault(schluessel, {"n": 0, "m": 0.0, "s": 0.0})
        e["n"] += 1
        e["m"] += x["d"] or 0
        e["s"] += x["t"] or 0
    act_woche = [{"week": w, "activity": a, "n": v["n"],
                  "km": round(v["m"] / 1000.0, 1),
                  "hours": round(v["s"] / 3600.0, 1)}
                 for (w, a), v in sorted(_wochen.items())]

    # Häufigste Startpunkte (Wunsch Beta-Tester: „Auswerten von genutzten
    # Startpunkten"). Der Ortslauf füllt `place`; ohne ihn bleibt die Liste leer,
    # und die Oberfläche sagt das dann auch.
    # 09.10.2026 — mit Lage (Mittel der Tour-Mitten) für die kleine Karte der Statistik
    startorte = [{"ort": x["place"], "n": x["n"],
                  "km": round((x["d"] or 0) / 1000.0, 1),
                  "lat": round(x["la"], 5) if x["la"] is not None else None,
                  "lon": round(x["lo"], 5) if x["lo"] is not None else None}
                 for x in rows(
                     f"SELECT place, COUNT(*) n, SUM(distance_m) d, AVG(center_lat) la, AVG(center_lon) lo FROM tracks "
                     f"WHERE {sql_where} AND COALESCE(place,'') != '' "
                     f"GROUP BY place ORDER BY n DESC, place LIMIT 25")]

    longest = [_to_dict(x) for x in rows(
        f"SELECT * FROM tracks WHERE {sql_where} ORDER BY distance_m DESC LIMIT 5")]

    tags: dict = {}
    for x in rows(f"SELECT tags FROM tracks WHERE {sql_where} AND tags != ''"):
        for t in (x["tags"] or "").split(","):
            t = t.strip()
            if t:
                tags[t] = tags.get(t, 0) + 1

    # Gemacht/geplant getrennt — der Punkt, der Marc gestört hat.
    split = conn.execute(
        f"SELECT COALESCE(recorded_user, recorded) rec, COUNT(*) n, "
        f"COALESCE(SUM(distance_m),0) d FROM tracks WHERE {sql_where} GROUP BY rec", args).fetchall()
    done = next((x for x in split if x["rec"] == 1), None)
    plan = next((x for x in split if x["rec"] == 0), None)

    return {
        "n_tracks": r["n"],
        "total_km": round(r["d"] / 1000.0, 1),
        "total_ascent_m": round(r["a"] or 0),
        "total_descent_m": round(r["de"] or 0),
        "total_hours": round((r["t"] or 0) / 3600.0, 1),
        "longest_km": round((r["dmax"] or 0) / 1000.0, 1),
        "max_ascent_m": round(r["amax"] or 0),
        "avg_km": round((r["d"] / 1000.0 / r["n"]), 1) if r["n"] else 0,
        "year_min": r["y0"] or 0,
        "year_max": r["y1"] or 0,
        "years": years,
        "months": months,
        "activities": acts,
        "act_by_year": act_jahr,
        "act_by_month": act_monat,
        "act_by_week": act_woche,
        "startorte": startorte,
        "longest": longest,
        "tags": sorted(tags.items(), key=lambda kv: -kv[1]),
        "done": {"n": done["n"] if done else 0,
                 "km": round((done["d"] if done else 0) / 1000.0, 1)},
        "planned": {"n": plan["n"] if plan else 0,
                    "km": round((plan["d"] if plan else 0) / 1000.0, 1)},
        # Favoriten + Ausgeblendete: dieselben Filter, aber jeweils mit der
        # eigenen Klausel statt der aus `filters` — das sind die Zahlen neben
        # den Bereichen in der Seitenleiste. Bei „Ausgeblendete" muss die
        # `hidden = 0`-Klausel des Standard-WHERE ersetzt werden, sonst käme
        # dort immer 0 heraus.
        "n_fav": conn.execute(
            f"SELECT COUNT(*) FROM tracks WHERE {sql_where} AND fav = 1", args).fetchone()[0],
        "n_hidden": conn.execute(*_count_hidden(filters)).fetchone()[0],
        # 23.08.2026 — zusammengeführte Tracks (eigener Bereich, sonst überall raus)
        "n_merged": conn.execute(
            # 20.09.2026 — eine Kachel je Tour wie in der Liste (`haupt`), sonst zählt die
            # Seitenleiste doppelte Dateien derselben Tour mit (5 statt 4).
            "SELECT COUNT(*) FROM tracks WHERE COALESCE(merged,0) = 1 AND error = '' "
            "AND COALESCE(haupt,1) = 1 AND COALESCE(hidden,0) = 0").fetchone()[0],
        # Wie viele Touren liegen gerade auf einer Platte, die nicht da ist?
        "n_missing": conn.execute(
            f"SELECT COUNT(*) FROM tracks WHERE {sql_where} AND missing_since != ''",
            args).fetchone()[0],
        # Zwei Zahlen, weil zwei Dinge gemeint sind: `n_failed` sind alle nicht
        # weggeräumten Fehler-Zeilen, `n_nogps` davon die ohne Koordinaten. Sind
        # beide gleich groß, ist gar nichts kaputt — dann darf die Oberfläche
        # auch nicht „nicht lesbar" sagen.
        "n_failed": conn.execute(
            "SELECT COUNT(*) FROM tracks WHERE error != '' AND COALESCE(hidden,0) = 0"
        ).fetchone()[0],
        "n_nogps": conn.execute(
            "SELECT COUNT(*) FROM tracks WHERE error != '' AND COALESCE(hidden,0) = 0 "
            "AND error_kind = 'no_points'").fetchone()[0],
        "search_note": search,
    }


@_locked
def set_user_fields(conn: sqlite3.Connection, path: str, fav=None, tags=None, note=None) -> bool:
    fields = {}
    if fav is not None:
        fields["fav"] = 1 if fav else 0
    if tags is not None:
        # Die Oberfläche schickt eine Liste. Kommt trotzdem ein String an (etwa
        # aus einem Skript oder einem Test), würde `for t in tags` über die
        # ZEICHEN laufen: aus „Ötztal,Bergtour" würde „,,B,a,e,g,l,…" — lautlos,
        # und das Schlagwort wäre danach unauffindbar.
        if isinstance(tags, str):
            tags = tags.split(",")
        fields["tags"] = ",".join(sorted({t.strip() for t in tags if t.strip()}))
    if note is not None:
        fields["note"] = str(note)
    if not fields:
        return False
    return _set_meta(conn, path, **fields)


@_locked
def set_activity(conn: sqlite3.Connection, path: str, activity: str) -> bool:
    """Fortbewegungsart von Hand setzen — leerer Wert stellt die Schätzung her.

    Der Wert hängt am `geo_hash`, nicht am Pfad: eine Korrektur überlebt
    Neu-Einlesen, Umbenennen und Verschieben, und sie gilt sofort für alle
    Kopien derselben Tour.
    """
    wert = (activity or "").strip().lower()
    if wert and wert not in ACTIVITIES:
        raise ValueError(f"Unbekannte Fortbewegungsart: {activity!r}")
    geo = _geo_of(conn, path)
    if not geo:
        return False
    now = _now_iso()
    conn.execute("INSERT INTO track_meta(geo_hash, activity_user, first_seen, last_seen) "
                 "VALUES(?,?,?,?) ON CONFLICT(geo_hash) DO UPDATE SET "
                 "activity_user = excluded.activity_user, last_seen = excluded.last_seen",
                 (geo, wert, now, now))
    if wert:
        conn.execute("UPDATE tracks SET activity = ? WHERE geo_hash = ?", (wert, geo))
    else:
        # Zurück auf die Schätzung — pro Datei neu, weil sie von Name, Distanz
        # und Fahrzeit abhängt und die je Kopie abweichen können.
        for r in conn.execute("SELECT path, name, distance_m, moving_time_s FROM tracks "
                              "WHERE geo_hash = ?", (geo,)).fetchall():
            conn.execute("UPDATE tracks SET activity = ? WHERE path = ?",
                         (_guess_activity(r["name"] or "", r["distance_m"] or 0.0,
                                          r["moving_time_s"] or 0.0), r["path"]))
    conn.commit()
    return True


@_locked
def set_color(conn: sqlite3.Connection, path: str, color: str) -> bool:
    """Eigene Track-Farbe für die Übersichtskarte. Leer = wieder automatisch.

    Hängt am `geo_hash` wie alles Dauerhafte: überlebt Neu-Einlesen und gilt
    für alle Kopien derselben Tour.
    """
    wert = (color or "").strip().lower()
    if wert and not re.fullmatch(r"#[0-9a-f]{6}", wert):
        raise ValueError(f"Keine Farbe im Format #rrggbb: {color!r}")
    geo = _geo_of(conn, path)
    if not geo:
        return False
    now = _now_iso()
    conn.execute("INSERT INTO track_meta(geo_hash, color, first_seen, last_seen) "
                 "VALUES(?,?,?,?) ON CONFLICT(geo_hash) DO UPDATE SET "
                 "color = excluded.color, last_seen = excluded.last_seen",
                 (geo, wert, now, now))
    conn.execute("UPDATE tracks SET color = ? WHERE geo_hash = ?", (wert, geo))
    conn.commit()
    return True


@_locked
def set_recorded(conn: sqlite3.Connection, path: str, value) -> None:
    """Hand-Korrektur: True = gemacht, False = geplant, None = wieder schätzen."""
    _set_meta(conn, path, recorded_user=(None if value is None else (1 if value else 0)))


@_locked
def set_display_name(conn: sqlite3.Connection, path: str, name: str) -> None:
    """Eigener Name. Leer = wieder der Name aus der Datei."""
    _set_meta(conn, path, display_name=(name or "").strip())


@_locked
def set_hidden(conn: sqlite3.Connection, path: str, hidden: bool) -> None:
    _set_meta(conn, path, hidden=1 if hidden else 0)


class KeinPapierkorb(OSError):
    """Das Laufwerk hat keinen Papierkorb (z. B. ein NAS über SMB) — die Datei bleibt, wo sie ist."""


# 09.10.2026 — ohne @_locked: fasst die Datenbank nicht an; mit der Sperre stand beim Wegräumen von 518 Doppelten
# übers NAS die ganze Bibliothek 6,5 Minuten still
def _in_den_papierkorb(p: Path) -> str:
    """Datei in den **echten** Papierkorb des Systems legen.

    ⚠️ Bis v0.9.501 stand auf dem Knopf „In den Papierkorb", aber auf Windows
    verschob der Code die Datei nach `C:\\Users\\<Name>\\Trash` — ein selbst
    angelegter Ordner, NICHT der Papierkorb. Sie tauchte dort also nie auf, ließ
    sich nicht über „Wiederherstellen" zurückholen und wurde nie geleert. Ein
    Nutzer fragte deshalb zu Recht: „Wann ist die Datei endgültig weg?" — die
    ehrliche Antwort wäre „nie" gewesen.

    Reihenfolge:
      1. `send2trash` — die einzige Umsetzung, die auf allen drei Systemen im
         echten Papierkorb landet (Windows: Shell-API, Linux: freedesktop-Trash
         MIT `.trashinfo`, also inklusive „Zurücklegen").
      2. macOS-Rückfall über den Finder, falls das Paket im Bundle fehlt.
      3. Letzter Rückfall: in einen Ordner verschieben. Kein echter Papierkorb,
         aber immer noch besser, als die Datei zu löschen — und der Rückgabewert
         nennt dann den vollen Pfad, damit die Oberfläche nichts Falsches
         verspricht.
    """
    import shutil
    import subprocess
    import sys as _sys

    # 14.09.2026 Dateischutz: nur Pfade, die der Nutzer für genau diesen Vorgang
    # bestätigt hat (Aufrufer meldet sie per _ds.nutzer_ziel an).
    _ds.pruefen(p, "papierkorb")
    try:
        from send2trash import send2trash  # type: ignore
        send2trash(str(p))
        return "Papierkorb"
    except ImportError:
        pass
    except Exception as e:
        # 09.10.2026 (Marc, Doppelte übers NAS: „Das Volume hat keinen Papierkorb“) — KEIN Rückfall mehr über den
        # Finder: „delete“ löscht auf einem Laufwerk ohne Papierkorb sofort und endgültig (gerettet hat damals nur der
        # Papierkorb des NAS selbst). Lieber nichts tun und es sagen.
        log.warning("library: kein Papierkorb für %s (%s) — Datei bleibt", p, e)
        raise KeinPapierkorb(str(e)) from e

    if _sys.platform == "darwin":
        # 30.11.2026 — Pfad als Argument übergeben statt in den Skripttext einzusetzen: dort wurde nur „"“ maskiert,
        # ein „\“ im Dateinamen verdrehte den Text (falsche Datei oder Skriptfehler).
        r = subprocess.run(["osascript", "-e", "on run argv",
                            "-e", 'tell application "Finder" to delete POSIX file (item 1 of argv)',
                            "-e", "end run", str(p)], capture_output=True, text=True)
        if r.returncode != 0:
            raise OSError(r.stderr.strip() or "Papierkorb nicht erreichbar")
        return "Papierkorb"

    ordner = Path.home() / (".local/share/Trash/files"
                            if _sys.platform.startswith("linux") else "Trash")
    ordner.mkdir(parents=True, exist_ok=True)
    ziel = ordner / p.name
    i = 1
    while ziel.exists():
        ziel = ordner / f"{p.stem} ({i}){p.suffix}"
        i += 1
    # dateischutz-ok: Ziel ist der System-Papierkorb, Quelle vorher mit _ds.pruefen geprüft
    shutil.move(str(p), str(ziel))
    return str(ziel)


def trash_file(conn: sqlite3.Connection, path: str) -> dict:
    """Legt die Datei in den Papierkorb und nimmt sie aus dem Archiv.

    Bewusst **Papierkorb statt Löschen**: Das Archiv fasst fremde Dateien an —
    ein Versehen muss rückholbar bleiben. Endgültig entscheidet der Nutzer,
    wenn er seinen Papierkorb leert.
    """
    p = Path(path)
    if not p.exists():
        forget(conn, path)
        return {"ok": True, "missing": True}
    moved_to = _in_den_papierkorb(p)
    forget(conn, path)
    return {"ok": True, "moved_to": moved_to,
            # Sagt der Oberfläche, ob sie „liegt im Papierkorb" versprechen darf.
            "echter_papierkorb": moved_to == "Papierkorb"}


@_locked
def duplicates(conn: sqlite3.Connection) -> list:
    """Gruppen von DATEIEN mit identischem Streckenverlauf.

    ⚠️ Bewusst OHNE die Ein-Kachel-je-Tour-Regel: Dieser Dialog ist genau
    dafür da, die einzelnen Dateien zu zeigen.

    ⚠️ 02.09.2026, Audit — **unsere eigenen Kopien bleiben draußen.** Seit dem
    Bibliotheks-Umbau ist eine mehrfach vorhandene Datei kein Schaden mehr:
    Das Archiv zeigt EINE Tour und schreibt „2×" daran. Wer hier etwas
    weglegt, räumt nur Plattenplatz auf — und dabei darf ihm niemals die
    Kopie angeboten werden, an der die Tour hängt. Sonst hätte der Dialog die
    Bibliothek ausräumen können, während er „doppelt" sagt.
    """
    rows = conn.execute(
        "SELECT geo_hash, COUNT(*) n FROM tracks WHERE geo_hash != '' AND error = '' "
        "AND COALESCE(speicher,0) = 0 "
        "GROUP BY geo_hash HAVING n > 1 ORDER BY n DESC"
    ).fetchall()
    out = []
    for r in rows:
        items = conn.execute(
            "SELECT * FROM tracks WHERE geo_hash = ? AND COALESCE(speicher,0) = 0 "
            "ORDER BY mtime", (r["geo_hash"],)
        ).fetchall()
        if len(items) < 2:
            continue
        out.append({"geo_hash": r["geo_hash"], "n": len(items),
                    "items": [_to_dict(x) for x in items]})
    return out


# ── Karten-Vorschaubilder (Mapbox Static Images, einmal laden → lokal) ───────

def _encode_polyline(points: list, precision: int = 5) -> str:
    """Google-Polyline-Kodierung (lat,lon) — das Format, das Mapbox' Static-API
    für Linien-Overlays erwartet. Selbst geschrieben statt Bibliothek: 20 Zeilen
    gegen eine weitere Abhängigkeit im Bundle."""
    factor = 10 ** precision
    out = []
    prev_lat = prev_lon = 0
    for lon, lat in points:
        ilat = int(round(float(lat) * factor))
        ilon = int(round(float(lon) * factor))
        for delta in (ilat - prev_lat, ilon - prev_lon):
            v = ~(delta << 1) if delta < 0 else (delta << 1)
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1F)) + 63))
                v >>= 5
            out.append(chr(v + 63))
        prev_lat, prev_lon = ilat, ilon
    return "".join(out)


# ── Tokenfreies Vorschaubild (07.09.2026, Marc: „generell alles ohne Mapbox") ──
# Sentinel-2-cloudless-Kacheln (EOX, frei, ohne Schlüssel; Nennung steht im
# Über-Dialog und in der Quellenzeile der Karten) werden zu einem Ausschnitt
# zusammengesetzt, die Strecke mit Pillow darübergezeichnet. Kein Chromium, keine
# Quota — je Tour ein paar kleine JPEG-Kacheln, danach liegt das Bild lokal.
_THUMB_TILE_URL = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg"
_THUMB_MAX_ZOOM = 13     # Sentinel ist bis ~13 pixelscharf (10 m)


def _thumb_zoom_for(pts: list, width: int, height: int, pad: float = 0.12) -> int:
    """Größte Zoomstufe, bei der die Strecke (mit Rand) in width×height passt."""
    lons = [float(p[0]) for p in pts]; lats = [float(p[1]) for p in pts]
    for z in range(_THUMB_MAX_ZOOM, 0, -1):
        n = 2 ** z
        xs = [(lon + 180.0) / 360.0 * n * 256 for lon in lons]
        ys = [(1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n * 256
              for lat in lats]
        if (max(xs) - min(xs)) * (1 + 2 * pad) <= width and (max(ys) - min(ys)) * (1 + 2 * pad) <= height:
            return z
    return 1


def map_thumb_render_free(pts: list, out: Path, *, width: int = 720, height: int = 400,
                          line_color: str = "ff6b35", timeout: float = 20.0) -> bool:
    """Vorschaubild ohne Token: Sentinel-2-Kacheln laden, Strecke zeichnen, PNG schreiben."""
    import urllib.request
    from PIL import Image, ImageDraw
    from . import net

    if len(pts) < 2:
        return False
    pts = geom_anzeige(pts)   # 20.10.2026 — Datumsgrenze: fortlaufend; die Kacheln brechen über `tx % n` um
    z = _thumb_zoom_for(pts, width, height)
    n = 2 ** z
    def wx(lon): return (float(lon) + 180.0) / 360.0 * n * 256
    def wy(lat):
        la = max(-85.05, min(85.05, float(lat)))
        return (1 - math.log(math.tan(math.radians(la)) + 1 / math.cos(math.radians(la))) / math.pi) / 2 * n * 256
    xs = [wx(p[0]) for p in pts]; ys = [wy(p[1]) for p in pts]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    x0, y0 = cx - width / 2, cy - height / 2
    img = Image.new("RGB", (width, height), (30, 40, 50))
    tx0, tx1 = int(math.floor(x0 / 256)), int(math.floor((x0 + width) / 256))
    ty0, ty1 = int(math.floor(y0 / 256)), int(math.floor((y0 + height) / 256))
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            if ty < 0 or ty >= n:
                continue
            url = _THUMB_TILE_URL.format(z=z, x=tx % n, y=ty)
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "ReisezoomGPSStudio"})
                with urllib.request.urlopen(req, timeout=timeout, context=net.ssl_context()) as resp:
                    tile = Image.open(io.BytesIO(resp.read())).convert("RGB")
            except Exception as e:  # noqa: BLE001
                log.warning("library: Vorschaubild-Kachel %s fehlgeschlagen: %s", url, e)
                continue
            img.paste(tile, (int(round(tx * 256 - x0)), int(round(ty * 256 - y0))))
    # Strecke: dunkler Schatten + Linie (Retina-Größe, 2× wie Mapbox @2x)
    d = ImageDraw.Draw(img)
    line = [(x - x0, y - y0) for x, y in zip(xs, ys)]
    col = tuple(int(line_color.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))
    d.line([(x + 1.5, y + 1.5) for x, y in line], fill=(0, 0, 0), width=8, joint="curve")
    d.line(line, fill=col, width=5, joint="curve")
    r = 7
    d.ellipse([line[0][0] - r, line[0][1] - r, line[0][0] + r, line[0][1] + r], fill=(255, 255, 255), outline=col, width=3)
    d.ellipse([line[-1][0] - r, line[-1][1] - r, line[-1][0] + r, line[-1][1] + r], fill=col, outline=(255, 255, 255), width=3)
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + f".{os.getpid()}.tmp")
    try:
        img.save(tmp, format="PNG", optimize=True)
        _ds.ersetzen(tmp, out, "kartenvorschau", art=_ds.ART_CACHE)
    finally:
        try:
            if tmp.exists():
                _ds.loeschen(tmp, "kartenvorschau", art=_ds.ART_TEMP)
        except OSError:
            pass
    return True


def map_thumb_fetch(
    conn: sqlite3.Connection,
    row: dict,
    thumbs_dir: Path,
    token: str,
    style: str = "outdoors-v12",
    line_color: str = "ff6b35",
    width: int = 360,
    height: int = 200,
    timeout: float = 20.0,
) -> str:
    """Lädt EIN Karten-Vorschaubild und legt es dauerhaft ab.

    Das Bild wird genau einmal geholt; danach liegt es lokal und die Ansicht
    kostet weder Wartezeit noch Kontingent. Ohne Token oder ohne Streckenverlauf
    passiert nichts — dann bleibt es bei der reinen Linienzeichnung.
    """
    import urllib.parse
    import urllib.request

    try:
        pts = json.loads(row.get("geom") or "[]")
    except (TypeError, ValueError):
        pts = []
    if len(pts) < 2:
        return ""

    thumbs_dir = Path(thumbs_dir)
    thumbs_dir.mkdir(parents=True, exist_ok=True)
    out = thumbs_dir / f"{row.get('geo_hash') or row.get('track_hash')}.png"
    if out.exists() and out.stat().st_size > 0:
        # Zwei Dateien mit identischem Verlauf teilen sich EIN Bild (der
        # Dateiname ist der Geo-Hash). Ohne dieses Update behielte die zweite
        # Zeile ihr leeres `map_thumb` — sie wäre für immer „offen".
        conn.execute("UPDATE tracks SET map_thumb = ? WHERE geo_hash = ?",
                     (str(out), row.get("geo_hash") or ""))
        conn.commit()
        return str(out)

    # 07.09.2026 — zuerst tokenfrei (Sentinel-2 + Pillow); Mapbox Static nur noch,
    # wenn das freie Bild scheitert UND ein Token da ist.
    try:
        if map_thumb_render_free(pts, out, width=width * 2, height=height * 2, line_color=line_color):
            with _DB_LOCK:
                conn.execute("UPDATE tracks SET map_thumb = ? WHERE geo_hash = ?",
                             (str(out), row.get("geo_hash") or ""))
                conn.commit()
            return str(out)
    except Exception as e:  # noqa: BLE001
        log.warning("library: freies Vorschaubild fehlgeschlagen (%s): %s", row.get("filename"), e)
    if not token or not token.startswith("pk."):
        raise RuntimeError("Vorschaubild: Sentinel-Kacheln nicht erreichbar (kein Mapbox-Rückfall ohne Token)")
    # Der Pfad steckt als kodierte Polylinie in der URL; `auto` lässt Mapbox
    # Ausschnitt und Zoom aus der Linie selbst bestimmen.
    poly = urllib.parse.quote(_encode_polyline(pts), safe="")
    url = (f"https://api.mapbox.com/styles/v1/mapbox/{style}/static/"
           f"path-4+{line_color}-1({poly})/auto/{width}x{height}@2x"
           f"?access_token={urllib.parse.quote(token)}&attribution=false&logo=false")
    req = urllib.request.Request(url, headers={"User-Agent": "ReisezoomGPSStudio"})
    # TLS-Kontext siehe core/net.py.
    from . import net
    with urllib.request.urlopen(req, timeout=timeout, context=net.ssl_context()) as resp:
        data = resp.read()
    if not data:
        return ""
    # Erst vollständig daneben schreiben, dann umbenennen. Ein hartes Aus der
    # App (`os._exit`) zwischen Schreiben und Eintragen hinterließ sonst ein
    # halbes PNG — und weil die Prüfung beim nächsten Start nur „Datei da und
    # größer als 0" lautet, galt das kaputte Bild dauerhaft als gültiger Cache.
    tmp = out.with_name(out.name + f".{os.getpid()}.tmp")
    try:
        tmp.write_bytes(data)
        _ds.ersetzen(tmp, out, "kartenvorschau", art=_ds.ART_CACHE)
    finally:
        try:
            if tmp.exists():
                _ds.loeschen(tmp, "kartenvorschau", art=_ds.ART_TEMP)
        except OSError:
            pass
    # ⚠️ Diese Funktion läuft im Hintergrund-Thread und teilt sich die
    # Verbindung mit den Abfragen der Oberfläche. Ohne den Modul-Lock schreibt
    # sie im Sekundentakt mitten in eine laufende Abfragefolge — genau der Fall,
    # den der Kommentar am Modulkopf beschreibt.
    with _DB_LOCK:
        conn.execute("UPDATE tracks SET map_thumb = ? WHERE geo_hash = ?",
                     (str(out), row.get("geo_hash") or ""))
        conn.commit()
    return str(out)


# Die Bedingung „hat Streckenverlauf, aber noch kein Kartenbild" — einmal
# hingeschrieben, damit Liste und Zählung nicht auseinanderlaufen können.
_MAP_PENDING_WHERE = "error = '' AND geom != '' AND map_thumb = ''"


@_locked
def map_thumbs_pending_count(conn: sqlite3.Connection) -> int:
    """Nur die ANZAHL offener Kartenbilder.

    Die Oberfläche fragt den Fortschritt alle fünf Sekunden ab und brauchte
    davon immer nur die Zahl — holte sich aber über `map_thumbs_pending()` die
    kompletten Zeilen samt Streckenverlauf. Bei 5000 Touren waren das rund
    130 ms und einige MB Python-Objekte, 24-mal pro Minute, dauerhaft. Und die
    ganze Zeit lag dabei die Datenbanksperre auf allem anderen.
    """
    return conn.execute(
        f"SELECT COUNT(*) FROM tracks WHERE {_MAP_PENDING_WHERE}").fetchone()[0]


@_locked
def map_thumbs_pending(conn: sqlite3.Connection) -> list:
    """Touren mit Streckenverlauf, aber ohne gecachtes Karten-Vorschaubild.

    Wer nur zählen will, nimmt `map_thumbs_pending_count()` — das ist um
    Größenordnungen billiger.
    """
    rows = conn.execute(
        f"SELECT * FROM tracks WHERE {_MAP_PENDING_WHERE} ORDER BY started_at DESC"
    ).fetchall()
    return [dict(r) for r in rows]


def map_thumbs_fetch_all(
    conn: sqlite3.Connection,
    thumbs_dir: Path,
    token: str,
    style: str = "outdoors-v12",
    progress: Optional[Callable[[dict], None]] = None,
    should_stop: Optional[Callable[[], bool]] = None,
    limit: int = 0,
    pause_s: float = 0.0,
) -> dict:
    """Holt die fehlenden Karten-Vorschaubilder der Reihe nach.

    Ein Fehler bei einer Tour (Netz weg, Kontingent voll) beendet den Lauf —
    weiterzumachen würde nur eine Fehlerlawine erzeugen. Was schon geladen ist,
    bleibt liegen; ein zweiter Anlauf setzt genau dort fort.
    """
    todo = map_thumbs_pending(conn)
    if limit:
        todo = todo[:limit]
    done = failed = 0
    err = ""
    for i, row in enumerate(todo):
        if should_stop and should_stop():
            break
        try:
            if map_thumb_fetch(conn, row, thumbs_dir, token, style=style):
                done += 1
        except Exception as e:
            failed += 1
            err = str(e)
            log.warning("library: Karten-Vorschaubild fehlgeschlagen (%s): %s",
                        row.get("filename"), e)
            break
        if progress:
            progress({"done": i + 1, "total": len(todo), "ok": done,
                      "failed": failed, "current": row.get("name") or ""})
        # `pause_s` bremst den Hintergrundlauf bewusst aus: die Bilder sollen
        # nebenbei eintröpfeln, nicht die Mapbox-Quota in einem Rutsch fressen.
        if pause_s and i < len(todo) - 1:
            end = time.monotonic() + pause_s
            while time.monotonic() < end:
                if should_stop and should_stop():
                    break
                time.sleep(min(0.25, max(0.0, end - time.monotonic())))
    return {"total": len(todo), "ok": done, "failed": failed, "error": err}


# ── Eigenes Titelbild ────────────────────────────────────────────────────────

@_locked
def set_cover(conn: sqlite3.Connection, path: str, image_path: str,
              covers_dir: Path, max_w: int = 720) -> str:
    """Legt ein eigenes Bild als Titelbild einer Tour ab (verkleinerte Kopie).

    Kopie statt Verweis: das Original darf verschoben oder gelöscht werden,
    ohne dass im Archiv eine Lücke entsteht — und ein 45-MP-Foto muss nicht bei
    jedem Aufbau der Kachelansicht durch die Brücke.
    """
    from PIL import Image

    row = conn.execute("SELECT geo_hash FROM tracks WHERE path = ?", (path,)).fetchone()
    if not row:
        return ""
    covers_dir = Path(covers_dir)
    covers_dir.mkdir(parents=True, exist_ok=True)
    out = covers_dir / f"{row['geo_hash']}.jpg"
    img = Image.open(image_path)
    img = img.convert("RGB")
    if img.width > max_w:
        img = img.resize((max_w, max(1, round(img.height * max_w / img.width))))
    img.save(out, "JPEG", quality=85)
    _set_meta(conn, path, cover=str(out))
    return str(out)


@_locked
def clear_cover(conn: sqlite3.Connection, path: str) -> None:
    row = conn.execute("SELECT cover FROM tracks WHERE path = ?", (path,)).fetchone()
    if row and row["cover"]:
        try:
            # Titelbild = verkleinerte Kopie in bilder/titel. Klein, aber vom Nutzer
            # bewusst gewählt und das Original ist evtl. schon weg → Papierkorb.
            _ds.loeschen(row["cover"], "titelbild_entfernen")
        except OSError:
            pass
    _set_meta(conn, path, cover="")


# ── Sammlungen ──────────────────────────────────────────────────────────────
#
# Eine Sammlung fasst Touren zu einer Einheit zusammen: die sechs Etappen einer
# Mehrtagestour, alle Touren einer Reise, eine Themenserie. Bewusst als eigene
# Tabelle und nicht als Schlagwort — eine Sammlung hat eine **Reihenfolge**
# (Etappe 1, 2, 3 …), und genau die braucht der Animator, wenn er sie am Stück
# abfliegt.

@_locked
def collections(conn: sqlite3.Connection) -> list:
    """Alle Sammlungen mit Anzahl + Summen."""
    rows = conn.execute("SELECT * FROM collections ORDER BY name COLLATE NOCASE").fetchall()
    out = []
    for r in rows:
        # Pro GEO-HASH zählen, nicht pro Datei: dieselbe Tour kann als
        # mehrere Dateien im Archiv liegen (Re-Download, projekt_importe) —
        # dann stimmte weder n (140 statt 138) noch km/Hm (doppelt gezählt),
        # und der Animator zeigte scheinbar „zu wenig" (Marc, 28.08.2026).
        agg = conn.execute(
            "SELECT COUNT(*) n, COALESCE(SUM(d),0) d, COALESCE(SUM(a),0) a FROM ("
            "  SELECT ci.geo_hash, MIN(t.distance_m) d, MIN(t.ascent_m) a "
            "  FROM collection_items ci JOIN tracks t ON t.geo_hash = ci.geo_hash "
            "  WHERE ci.collection_id = ? GROUP BY ci.geo_hash)", (r["id"],)
        ).fetchone()
        out.append({"id": r["id"], "name": r["name"], "note": r["note"] or "",
                    "created_at": r["created_at"] or "", "n": agg["n"],
                    "total_km": round(agg["d"] / 1000.0, 1),
                    "total_ascent_m": round(agg["a"])})
    return out


@_locked
def collection_create(conn: sqlite3.Connection, name: str, paths: Optional[list] = None) -> int:
    cur = conn.execute("INSERT INTO collections(name, created_at) VALUES(?,?)",
                       (name.strip() or "Sammlung", _now_iso()))
    cid = cur.lastrowid
    if paths:
        collection_add(conn, cid, paths)
    conn.commit()
    return cid


@_locked
def collection_rename(conn: sqlite3.Connection, cid: int, name: str) -> None:
    conn.execute("UPDATE collections SET name = ? WHERE id = ?", (name.strip(), cid))
    conn.commit()


@_locked
def collection_delete(conn: sqlite3.Connection, cid: int) -> None:
    """Löscht die Sammlung — die Touren selbst bleiben natürlich im Archiv."""
    conn.execute("DELETE FROM collection_items WHERE collection_id = ?", (cid,))
    conn.execute("DELETE FROM collections WHERE id = ?", (cid,))
    conn.commit()


@_locked
def collection_add(conn: sqlite3.Connection, cid: int, paths: list) -> int:
    """Touren anhängen. Reihenfolge = Reihenfolge des Hinzufügens."""
    start = conn.execute(
        "SELECT COALESCE(MAX(sort_index), -1) + 1 FROM collection_items WHERE collection_id = ?",
        (cid,)).fetchone()[0]
    added = 0
    for i, p in enumerate(paths):
        gh = _geo_of(conn, p)
        if not gh:
            continue
        cur = conn.execute(
            "INSERT OR IGNORE INTO collection_items(collection_id, geo_hash, sort_index) "
            "VALUES(?,?,?)", (cid, gh, start + i))
        added += cur.rowcount
    conn.commit()
    return added


@_locked
def collection_remove(conn: sqlite3.Connection, cid: int, paths: list) -> None:
    for p in paths:
        gh = _geo_of(conn, p)
        if gh:
            conn.execute("DELETE FROM collection_items WHERE collection_id = ? AND geo_hash = ?",
                         (cid, gh))
    conn.commit()


@_locked
def collection_sort_by_date(conn: sqlite3.Connection, cid: int) -> None:
    """Nach Datum ordnen — bei Mehrtagestouren fast immer die richtige Folge."""
    rows = conn.execute(
        "SELECT ci.geo_hash, MIN(t.started_at) s, MIN(t.mtime) m FROM collection_items ci "
        "JOIN tracks t ON t.geo_hash = ci.geo_hash WHERE ci.collection_id = ? "
        "GROUP BY ci.geo_hash ORDER BY s, m", (cid,)).fetchall()
    for i, r in enumerate(rows):
        conn.execute("UPDATE collection_items SET sort_index = ? "
                     "WHERE collection_id = ? AND geo_hash = ?", (i, cid, r["geo_hash"]))
    conn.commit()


@_locked
def track_hash_migrieren(conn: sqlite3.Connection, alt: str, neu: str) -> int:
    """Nach dem Ersetzen einer Datei im Archiv (Inspektor-Heilung, Marc,
    29.08.2026): Sammlungen und Tour-Meta hängen am geo_hash — der ändert sich
    mit den Koordinaten. Zieht beide vom alten auf den neuen Hash um; gibt die
    Zahl der umgezogenen Sammlungs-Einträge zurück."""
    if not alt or not neu or alt == neu:
        return 0
    cur = conn.execute("UPDATE OR IGNORE collection_items SET geo_hash = ? WHERE geo_hash = ?",
                       (neu, alt))
    n = cur.rowcount
    conn.execute("DELETE FROM collection_items WHERE geo_hash = ?", (alt,))
    hat_neu = conn.execute("SELECT 1 FROM track_meta WHERE geo_hash = ?", (neu,)).fetchone()
    if hat_neu:
        conn.execute("DELETE FROM track_meta WHERE geo_hash = ?", (alt,))
    else:
        conn.execute("UPDATE track_meta SET geo_hash = ? WHERE geo_hash = ?", (neu, alt))
    # 12.10.2026 — Dokumente zur Tour hängen an der Tour-Kennung; ohne Register ist die „gh:<geo_hash>“
    try:
        conn.execute("UPDATE OR IGNORE tour_dokumente SET tour = ? WHERE tour = ?", (f"gh:{neu}", f"gh:{alt}"))
    except sqlite3.OperationalError:
        pass
    conn.commit()
    return n


@_locked
def collection_set_order(conn: sqlite3.Connection, cid: int, paths: list) -> None:
    """Reihenfolge exakt auf die übergebene Pfad-Liste setzen (Undo braucht
    das: Wieder-Hinzufügen hängt sonst hinten an, die Etappen-Folge wäre weg).
    Pfade, die nicht (mehr) in der Sammlung liegen, werden still übergangen."""
    for i, p in enumerate(paths):
        gh = _geo_of(conn, p)
        if gh:
            conn.execute("UPDATE collection_items SET sort_index = ? "
                         "WHERE collection_id = ? AND geo_hash = ?", (i, cid, gh))
    conn.commit()


@_locked
def collection_items(conn: sqlite3.Connection, cid: int) -> list:
    # Bei doppelt vorliegenden Dateien (gleicher Verlauf) genügt eine davon.
    rows = conn.execute(
        "SELECT t.* FROM collection_items ci JOIN tracks t ON t.geo_hash = ci.geo_hash "
        "WHERE ci.collection_id = ? GROUP BY ci.geo_hash ORDER BY ci.sort_index",
        (cid,)).fetchall()
    return [_to_dict(r) for r in rows]


@_locked
def collections_of(conn: sqlite3.Connection, path: str) -> list:
    rows = conn.execute(
        "SELECT c.id, c.name FROM collection_items ci JOIN collections c ON c.id = ci.collection_id "
        "WHERE ci.geo_hash = ? ORDER BY c.name COLLATE NOCASE", (_geo_of(conn, path),)).fetchall()
    return [{"id": r["id"], "name": r["name"]} for r in rows]


def _fehler_wo(include_dismissed: bool) -> str:
    return "error != ''" if include_dismissed else \
        "error != '' AND COALESCE(hidden,0) = 0"


@_locked
def errors_count(conn: sqlite3.Connection, include_dismissed: bool = False) -> dict:
    """Wie viele Dateien fielen durch — getrennt nach Grund.

    Nur Zahlen: Bei einem Nutzer standen **98692** Fehler-Zeilen in der
    Datenbank; die alle zu laden, um sie zu zeigen, legte die Oberfläche für
    Minuten lahm.
    """
    wo = _fehler_wo(include_dismissed)
    r = conn.execute(
        f"SELECT COUNT(*) n, "
        f"SUM(CASE WHEN error_kind = 'no_points' THEN 1 ELSE 0 END) ohne "
        f"FROM tracks WHERE {wo}").fetchone()
    gesamt = r["n"] or 0
    ohne = r["ohne"] or 0
    return {"gesamt": gesamt, "ohne_strecke": ohne, "kaputt": gesamt - ohne}


@_locked
def errors(conn: sqlite3.Connection, include_dismissed: bool = False,
           limit: int = 300) -> list:
    """Dateien, aus denen keine Tour wurde — sortiert: erst die kaputten.

    `error_kind` trennt „gelesen, aber ohne Koordinaten" (`no_points`) von
    „wirklich kaputt" (`broken`). Weggeräumte stehen nur auf Wunsch dabei.

    ⚠️ **Mit Deckel.** Ein Nutzer hatte 98692 Fehler-Zeilen; die Oberfläche
    baute daraus 98692 Zeilen mit Auswahlkästchen und fror ein („man kann das
    Programm auch nicht mehr bedienen"). Die Gesamtzahl kommt aus
    `errors_count()`, angezeigt wird ein Ausschnitt. Wer alle wegräumen will,
    braucht die Liste ohnehin nicht — dafür gibt es `dismiss_all_errors()`.
    """
    wo = _fehler_wo(include_dismissed)
    sql = (f"SELECT * FROM tracks WHERE {wo} "
           "ORDER BY CASE WHEN error_kind = 'no_points' THEN 1 ELSE 0 END, "
           "filename COLLATE NOCASE")
    if limit:
        sql += f" LIMIT {int(limit)}"
    out = [_to_dict(r) for r in conn.execute(sql).fetchall()]
    for d in out:   # 25.09.2026 (FE-01/FE-03): konkreter Grund je Datei
        d["grund"] = fehler_grund(d.get("error") or "", d.get("error_kind") or "")
    return out


def fehler_grund(fehler: str, art: str = "") -> str:
    """Kurzer, übersetzbarer Grund zu einer Fehler-Zeile (25.09.2026, Klicktest
    FE-01/FE-03). Die Oberfläche zeigte nur die allgemeine Gruppen-Erklärung
    („abgebrochene Übertragung, unbekanntes Format oder beschädigt“) — auch bei
    einem GPX ohne einen einzigen Punkt oder einer Textdatei ohne Track.

    Liefert einen Code, den die Oberfläche übersetzt, oder "":
      * `keine_punkte` — Datei gelesen, aber ohne Trackpunkte
      * `kein_track`   — Inhalt ist gar kein Track-Format (Text, fremdes JSON)
    """
    f = (fehler or "").lower()
    if art == "no_points" or "keine trackpunkte" in f or "keine track-punkte" in f \
            or any(x in f for x in _fehler_fragmente(_GRUND_KEINE_PUNKTE)):
        return "keine_punkte"
    if "sieht nicht nach" in f or "kein track erkannt" in f \
            or any(x in f for x in _fehler_fragmente(_GRUND_KEIN_TRACK)):
        return "kein_track"
    return ""


# 29.09.2026 — Die Import-Meldungen sind seit heute übersetzt (core/imports.py,
# core/gpx.py). Gespeicherte Fehlertexte können also in jeder App-Sprache
# vorliegen; `fehler_grund` erkennt sie deshalb an den Übersetzungen ALLER
# Sprachen wieder (die festen deutschen Bruchstücke oben bleiben für Altbestand).
_GRUND_KEINE_PUNKTE = ("import.err_keine_punkte", "gpx.err_keine_punkte")
_GRUND_KEIN_TRACK = ("import.err_kein_nmea", "import.err_kein_geojson", "import.err_kein_dji", "import.err_kein_dashcam")
_FRAGMENT_CACHE: dict = {}


def _fehler_fragmente(keys: tuple) -> tuple:
    if keys in _FRAGMENT_CACHE:
        return _FRAGMENT_CACHE[keys]
    out: set = set()
    try:
        for loc in _i18n.available_locales():
            d = _i18n.load(loc["code"])
            for k in keys:
                v = d.get(k)
                if not isinstance(v, str):
                    continue
                for teil in re.split(r"\{\w+\}", v):
                    teil = teil.strip(" .—-:").lower()
                    if len(teil) >= 12:
                        out.add(teil)
    except Exception:  # noqa: BLE001 — Einordnung ist Komfort, nie ein Absturzgrund
        pass
    _FRAGMENT_CACHE[keys] = tuple(out)
    return _FRAGMENT_CACHE[keys]


@_locked
def dismiss_all_errors(conn: sqlite3.Connection, nur_art: str = "") -> int:
    """ALLE Fehler-Meldungen wegräumen, ohne sie einzeln anzuhaken.

    Bei 98692 Zeilen ist Anhaken keine Bedienung mehr. `nur_art` schränkt auf
    `no_points` oder `broken` ein — meist will man die harmlosen „ohne Strecke"
    loswerden und die echten Defekte behalten.

    Gelöscht wird auch hier nichts: nur `hidden`, wie beim einzelnen Wegräumen.
    """
    wo = "error != '' AND COALESCE(hidden,0) = 0"
    args: list = []
    if nur_art == "no_points":
        wo += " AND error_kind = ?"
        args.append(nur_art)
    elif nur_art == "broken":
        wo += " AND error_kind IN ('broken', 'broken_repairable')"
    cur = conn.execute(f"UPDATE tracks SET hidden = 1 WHERE {wo}", args)
    conn.commit()
    return cur.rowcount or 0


@_locked
def dismiss_errors(conn: sqlite3.Connection, paths: list, weg: bool = True) -> int:
    """Fehler-Zeilen aus der Liste nehmen (oder zurückholen).

    Gelöscht wird **nichts** — weder die Datei noch der Eintrag. Die Zeile
    bekommt nur `hidden`, und weil `hidden` nicht zu den technischen Spalten
    gehört, überlebt das jedes Neu-Einlesen. Ohne diesen Weg blieben 61
    Hallen-Einheiten für immer als Warnung stehen: der Nutzer kann die Dateien
    nicht ändern, und wegwerfen will er sie auch nicht.
    """
    if not paths:
        return 0
    q = ",".join("?" * len(paths))
    cur = conn.execute(
        f"UPDATE tracks SET hidden = ? WHERE path IN ({q}) AND error != ''",
        [1 if weg else 0] + list(paths))
    conn.commit()
    return cur.rowcount or 0


@_locked
def forget(conn: sqlite3.Connection, path: str) -> None:
    """Nimmt eine Tour aus dem Archiv — die Datei selbst bleibt liegen."""
    conn.execute("DELETE FROM tracks WHERE path = ?", (path,))
    conn.commit()


# ── Aufräumen (sehr langsam) ────────────────────────────────────────────────

# Wie lange Bilder und Notizen zu einer Tour aufgehoben werden, die nirgends
# mehr im Archiv liegt. Bewusst großzügig: eine externe Platte ist mal ein Jahr
# nicht angesteckt, und ein Kartenbild kostet 30 KB. Selbst gewählte Titelbilder
# und Meta-Zeilen mit echten Eingaben werden NIE automatisch gelöscht — die sind
# unersetzlich, die Bilder nicht.
CACHE_KEEP_DAYS = 400


@_locked
def _housekeeping_lebend(conn: sqlite3.Connection) -> set:
    alive = {r["geo_hash"] for r in conn.execute(
        "SELECT DISTINCT geo_hash FROM tracks WHERE geo_hash IS NOT NULL AND geo_hash != ''")}
    alive |= {r["geo_hash"] for r in conn.execute(
        "SELECT geo_hash FROM track_meta WHERE fav = 1 OR tags != '' OR note != '' "
        "OR cover != '' OR recorded_user IS NOT NULL OR display_name != '' OR hidden = 1")}
    alive |= {r["geo_hash"] for r in conn.execute("SELECT DISTINCT geo_hash FROM collection_items")}
    return alive


def housekeeping(conn: sqlite3.Connection, thumbs_dir: Path, map_thumbs_dir: Path,
                 covers_dir: Path, keep_days: int = CACHE_KEEP_DAYS) -> dict:
    """Verwaiste Vorschaubilder aufräumen — sehr zurückhaltend.

    Gelöscht wird nur, was (a) zu keiner Tour im Archiv gehört, (b) zu keiner
    Meta-Zeile mit echter Nutzer-Eingabe gehört und (c) älter als `keep_days`
    ist. Titelbilder (`covers`) bleiben immer.

    14.09.2026 (Nacht-Review): Das Durchsuchen der Bildordner lief unter der
    Datenbank-Sperre — bei 20 000 Touren (40 000 Bilder) ~200 ms, auf einem NAS
    Sekunden, und genau beim Start, wenn die Oberfläche ihre erste Liste holt.
    Jetzt: Kandidaten ohne Sperre sammeln, vor dem Löschen die Zuordnung unter der
    Sperre frisch prüfen (eine inzwischen aufgenommene Tour behält ihr Bild).
    """
    alive = _housekeeping_lebend(conn)

    cutoff = time.time() - keep_days * 86400
    kandidaten = []
    for d, ext in ((Path(thumbs_dir), ".png"), (Path(map_thumbs_dir), ".png")):
        if not d.is_dir():
            continue
        for f in d.glob("*" + ext):
            if f.stem in alive:
                continue
            try:
                st = f.stat()
                if st.st_mtime > cutoff:
                    continue
                kandidaten.append((f, st.st_size))
            except OSError:
                pass
    removed = freed = 0
    if kandidaten:
        with _DB_LOCK:
            alive = _housekeeping_lebend(conn)
            for f, size in kandidaten:
                if f.stem in alive:
                    continue
                try:
                    _ds.loeschen(f, "vorschau_aufraeumen", art=_ds.ART_CACHE)   # neu erzeugbar
                    removed += 1
                    freed += size
                except OSError:
                    pass
    if removed:
        log.info("library.housekeeping: %d verwaiste Bilder gelöscht (%.1f MB)",
                 removed, freed / 1e6)
    return {"removed": removed, "freed_mb": round(freed / 1e6, 1),
            "keep_days": keep_days, "known": len(alive)}


# ── Gegenden benennen (damit die Suche „Teneriffa" findet) ──────────────────
#
# Die Spalten `place`, `country` und `region` gab es von Anfang an, und die Suche
# durchsucht sie — **gefüllt hat sie nie jemand.** Ergebnis: Wer „Teneriffa"
# eingab, fand nichts, obwohl 163 Touren dort liegen. Das Archiv wusste, WO die
# Tour ist, nur nicht, wie die Gegend heißt.
#
# Warum mehrere Punkte je Tour: Eine Fahrt von Berlin nach Teneriffa hat ihren
# Mittelpunkt irgendwo im Atlantik. Ein einziger Abruf würde also weder „Berlin"
# noch „Teneriffa" liefern, sondern nichts Brauchbares. Deshalb werden Start,
# Ziel und einige Punkte dazwischen abgefragt und die **Menge** der Gegenden
# gespeichert — die Tour ist dann unter beiden Namen zu finden.
#
# Warum das nicht teuer ist: Die Punkte werden vorher auf ein grobes Raster
# gerundet, und `geocode.reverse` cacht ohnehin. Eine Tour, die in einer Gegend
# bleibt, kostet damit einen einzigen echten Abruf; erst eine Tour über Länder
# hinweg kostet mehrere.

_ORT_ANKER_MAX = 6          # höchstens so viele Abfragen je Tour
_ORT_RASTER = 0.25          # ~25 km — feiner lohnt sich für eine Ortssuche nicht


def _ort_anker(geom: list) -> list:
    """Start, Ziel und einige Punkte dazwischen — auf grobem Raster entdoppelt."""
    if not geom:
        return []
    n = len(geom)
    idx = {0, n - 1}
    for k in range(1, _ORT_ANKER_MAX - 1):
        idx.add(int(round(k * (n - 1) / (_ORT_ANKER_MAX - 1))))
    roh = [geom[i] for i in sorted(idx) if 0 <= i < n]
    gesehen, out = set(), []
    for p in roh:
        try:
            lon, lat = float(p[0]), float(p[1])
        except (TypeError, ValueError, IndexError):
            continue
        schluessel = (round(lat / _ORT_RASTER), round(lon / _ORT_RASTER))
        if schluessel in gesehen:
            continue
        gesehen.add(schluessel)
        out.append((lat, lon))
    return out


def _ort_zusammenfassen(treffer: list) -> dict:
    """Aus mehreren Adressen die drei Suchfelder bauen — Reihenfolge bleibt."""
    def sammeln(feld: str) -> str:
        out = []
        for a in treffer:
            v = ((a or {}).get(feld) or "").strip()
            if v and v not in out:
                out.append(v)
        return " · ".join(out[:6])
    # `county` (Provinz/Insel/Landkreis) wandert mit in die Region: bei
    # Teneriffa steht dort „Santa Cruz de Tenerife", und ohne das findet die
    # Suche die Insel überhaupt nicht — `state` sagt nur „Kanarische Inseln".
    region = " · ".join(x for x in (sammeln("county"), sammeln("state")) if x)
    return {"place": sammeln("city"), "region": region,
            "country": sammeln("country")}


_ORTE_FEHLEN_WHERE = ("COALESCE(place,'') = '' AND COALESCE(country,'') = '' "
                      "AND COALESCE(geom,'') != '' AND error = ''")


@_locked
def orte_fehlen_count(conn: sqlite3.Connection) -> int:
    """Nur die ANZAHL der Touren ohne Ortsangabe — siehe
    `map_thumbs_pending_count()` für die Begründung."""
    return conn.execute(
        f"SELECT COUNT(*) FROM tracks WHERE {_ORTE_FEHLEN_WHERE}").fetchone()[0]


@_locked
def orte_fehlen(conn: sqlite3.Connection, limit: int = 0) -> list:
    """Touren ohne Ortsangabe (die noch abzufragen sind)."""
    sql = f"SELECT path, geom FROM tracks WHERE {_ORTE_FEHLEN_WHERE}"
    if limit:
        sql += f" LIMIT {int(limit)}"
    return [{"path": r["path"], "geom": r["geom"]} for r in conn.execute(sql).fetchall()]


@_locked
def ort_speichern(conn: sqlite3.Connection, path: str, felder: dict) -> None:
    """Gefundene Gegend an der Datei UND am Streckenverlauf hinterlegen.

    Am `geo_hash`, damit dieselbe Tour in einem anderen Ordner nicht noch einmal
    abgefragt wird — und damit die Angabe ein Neu-Einlesen überlebt.
    """
    conn.execute("UPDATE tracks SET place = ?, region = ?, country = ? WHERE path = ?",
                 (felder.get("place", ""), felder.get("region", ""),
                  felder.get("country", ""), path))
    geo = _geo_of(conn, path)
    if geo:
        conn.execute("UPDATE tracks SET place = ?, region = ?, country = ? "
                     "WHERE geo_hash = ? AND COALESCE(place,'') = ''",
                     (felder.get("place", ""), felder.get("region", ""),
                      felder.get("country", ""), geo))
    # 19.10.2026 — mit dem Land ist die Zeitzone genauer: Tourtag nachziehen.
    try:
        _tag_nachrechnen(conn, "path = ? OR (geo_hash = ? AND ? != '')", [path, geo or "", geo or ""])
    except sqlite3.Error as e:
        log.info("library: Ortstag nach Ortslauf nicht nachgerechnet (%s)", e)
    conn.commit()
