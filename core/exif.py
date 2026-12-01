"""
EXIF read/write für Fotos. Drei Backends:

1. **piexif** für JPEG/TIFF — schnell, in-process, kein Subprocess.
2. **pillow-heif** für HEIC/HEIF — in-process via Pillow-Plugin. Liefert
   Thumbnails direkt + EXIF-Bytes die wir mit piexif parsen. v0.9.57 (Marc/
   Nutzer-Bug): Vorher liefen HEIC durch exiftool — wenn das nicht installiert
   war (typisch auf Windows-User-Macs), blieben HEIC-Thumbnails leer.
3. **exiftool** für RAW-Formate (CR3, CR2, NEF, ARW, RAF, ORF, DNG, ...) und
   als HEIC-Fallback wenn pillow-heif fehlt.

`read_datetime()` / `read_gps()` / `write_gps()` routen automatisch auf das
richtige Backend basierend auf der Datei-Endung. Wenn exiftool fehlt UND
ein RAW-Format gelesen werden soll → ExifToolMissingError mit Hinweis.
"""
from __future__ import annotations

from core import i18n as _i18n  # 29.09.2026 — Meldungen in der App-Sprache
import atexit
import json
import logging
import os
import re
import shutil
import signal
import subprocess
import sys
import time
from datetime import datetime, timezone, timedelta
from typing import Any, Optional

import piexif

from . import dateischutz as _ds  # 14.09.2026: in Nutzerfotos nur mit Sicherung schreiben

# v0.9.274 (Nutzer-Bug) — Windows: Kindprozesse (exiftool-Daemon, ffmpeg) OHNE
# sichtbares Konsolenfenster starten. Auf POSIX 0 (kein Effekt).
_WIN_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0

_log = logging.getLogger("reisezoom.exif")

# v0.9.57 — pillow-heif als HEIC-Decoder registrieren (optional).
# Wenn pillow-heif nicht installiert/bundelt ist, fallen wir auf exiftool zurück.
_HEIF_AVAILABLE = False
try:
    import pillow_heif  # type: ignore
    pillow_heif.register_heif_opener()
    _HEIF_AVAILABLE = True
except Exception as _heif_err:
    _log.warning("pillow-heif nicht verfügbar — HEIC-Support nur via exiftool. (%s)", _heif_err)


# ── Konfiguration ─────────────────────────────────────────────────────────────

JPEG_LIKE_EXTS = {".jpg", ".jpeg", ".jpe"}
# v0.9.154 — TIFF aus JPEG_LIKE rausgezogen: piexif.insert() unterstützt NUR
# echtes JPEG (SOI-Marker) und wirft bei TIFF InvalidImageDataError. Lesen geht
# weiter über piexif.load() (kann TIFF), aber GESCHRIEBEN wird TIFF über exiftool
# (wie RAW). Ohne diese Trennung schlug das GPS-Taggen von .tif/.tiff (z.B.
# Olympus/OM-Kamera-TIFFs) komplett fehl.
TIFF_EXTS = {".tif", ".tiff"}
# v0.9.57 — HEIC/HEIF aus RAW_EXTS rausgezogen: separates Routing, weil
# pillow-heif (in-process) sie ohne exiftool öffnen kann.
HEIF_EXTS = {".heic", ".heif"}
RAW_EXTS = {".cr3", ".cr2", ".crw", ".nef", ".nrw", ".arw", ".srf", ".sr2",
            ".raf", ".rw2", ".orf", ".dng", ".pef", ".rwl", ".srw"}
# Videos: QuickTime/ISO-Container (MP4/MOV) + Action-Cam-Varianten.
# `.insv`/`.insp` (Insta360), `.mts`/`.m2ts` (AVCHD), `.lrv`/`.thm` (GoPro-Low-Res).
VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".qt", ".insv", ".insp",
              ".mts", ".m2ts", ".lrv", ".3gp", ".avi", ".mkv"}
ALL_PHOTO_EXTS = JPEG_LIKE_EXTS | TIFF_EXTS | HEIF_EXTS | RAW_EXTS
ALL_MEDIA_EXTS = ALL_PHOTO_EXTS | VIDEO_EXTS


class ExifToolMissingError(RuntimeError):
    pass


class ExifToolTimeout(RuntimeError):
    """v0.9.369 — exiftool-Daemon hat innerhalb des Timeouts nicht geantwortet.
    Ursache: eine kaputte/blockierende Datei ließ `read1()` früher UNENDLICH
    hängen → App fror beim Schreiben komplett ein (Marc-Freeze 2026-06-30, ~8 h).
    Jetzt wird der Hänger nach `_DAEMON_*_TIMEOUT` Sekunden abgebrochen, der
    Daemon hart neu gestartet, und der betroffene Schreibvorgang scheitert
    kontrolliert statt die ganze App zu blockieren."""
    pass


# v0.9.369 — Obergrenzen, ab denen ein exiftool-Call als Hänger gilt.
#  - READ: Thumbnail-/Meta-Reads (auch träge Video-Vorschauen) → großzügig.
#  - WRITE: EIN Dateischreiben; selbst ein großes RAW-Rewrite dauert < 10 s.
#    v0.9.371 — von 180 s auf 60 s gesenkt: 180 s ließ einen (seltenen) Daemon-
#    Wedge den ganzen sequentiellen Schreib-Batch 3 Min blockieren („hängt beim
#    Export"). 60 s ist immer noch ~6× über jedem echten Write, kappt den
#    scheinbaren Hänger aber deutlich. Bei Timeout wird zusätzlich EINMAL mit
#    frischem Daemon nachgezogen (siehe write_exif_tags).
_DAEMON_READ_TIMEOUT = 90.0
_DAEMON_WRITE_TIMEOUT = 60.0

# 14.09.2026 — Stapel-Aufrufe (Foto-Bestand, 60 Dateien je Aufruf) bekommen ein
# Zeitbudget, das mit der Stapelgröße wächst: auf einem NAS im WLAN reichten
# pauschale 90 s für 60 Dateien mal zwei Durchläufe nicht, und ein einziger
# Hänger stempelte dann den ganzen Stapel als „keine Aufnahmedaten lesbar" ab.
_STAPEL_TIMEOUT_GRUND = 15.0     # Sockel je Aufruf (Daemon-Umlauf, Perl-Start)
_STAPEL_TIMEOUT_JE_DATEI = 2.0   # je Datei obendrauf (WLAN-NAS: ~1 s je RAW)


# 05.10.2026 (Marcs Log: 7 „Hänger" an einem Vormittag, jeder ein 20er-Stapel über 55 s, beide Hälften danach gelesen —
# kein kaputtes File, nur ein langsames NAS; jeder falsche Hänger kostete 3–6 Minuten): Netzlaufwerk 4 s je Datei, dazu
# 1 s je 100 MB (Videos), höchstens 2 Minuten Zuschlag.
_STAPEL_TIMEOUT_JE_DATEI_FERN = 4.0


def stapel_timeout(n: int, fern: bool = False, mb: float = 0.0) -> float:
    """Zeitbudget für einen exiftool-Aufruf über `n` Dateien (`fern` = Netzlaufwerk, `mb` = Größe des Stapels)."""
    je = _STAPEL_TIMEOUT_JE_DATEI_FERN if fern else _STAPEL_TIMEOUT_JE_DATEI
    return _STAPEL_TIMEOUT_GRUND + je * max(1, int(n)) + (min(120.0, float(mb or 0) / 100.0) if fern else 0.0)


def is_raw(path: str) -> bool:
    return os.path.splitext(path)[1].lower() in RAW_EXTS


def is_heif(path: str) -> bool:
    """v0.9.57 — HEIC/HEIF separates Routing: pillow-heif statt exiftool."""
    return os.path.splitext(path)[1].lower() in HEIF_EXTS


def is_jpeg_like(path: str) -> bool:
    return os.path.splitext(path)[1].lower() in JPEG_LIKE_EXTS


def is_tiff(path: str) -> bool:
    """v0.9.154 — TIFF: lesen via piexif.load(), SCHREIBEN via exiftool."""
    return os.path.splitext(path)[1].lower() in TIFF_EXTS


def is_photo(path: str) -> bool:
    return os.path.splitext(path)[1].lower() in ALL_PHOTO_EXTS


def is_video(path: str) -> bool:
    return os.path.splitext(path)[1].lower() in VIDEO_EXTS


def is_media(path: str) -> bool:
    """Foto ODER Video."""
    return os.path.splitext(path)[1].lower() in ALL_MEDIA_EXTS


def _bundled_exiftool() -> Optional[str]:
    """v0.9.61 — Sucht das gebundlete exiftool zuerst (PyInstaller + Dev-Mode).
    macOS + Windows haben das Binary im App-Bundle, Linux nicht (per Marc-
    Regel: Linux-User installieren selbst via Paketmanager). Bei Dev-Mode
    suchen wir in `vendor/exiftool/{macos,windows/...}/` relativ zum Projekt."""
    import sys as _sys
    candidates = []
    # PyInstaller: sys._MEIPASS zeigt aufs Resources-Verzeichnis
    meipass = getattr(_sys, "_MEIPASS", None)
    if meipass:
        if _sys.platform == "darwin":
            candidates.append(os.path.join(meipass, "exiftool", "exiftool"))
        elif _sys.platform == "win32":
            candidates.append(os.path.join(meipass, "exiftool", "exiftool.exe"))
    # Dev-Mode: relativ zum Projekt-Root (vendor/exiftool/...)
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    if _sys.platform == "darwin":
        candidates.append(os.path.join(here, "vendor", "exiftool", "macos", "exiftool"))
    elif _sys.platform == "win32":
        candidates.append(os.path.join(here, "vendor", "exiftool", "windows", "exiftool-13.58_64", "exiftool.exe"))
    for cand in candidates:
        if os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


def find_exiftool() -> Optional[str]:
    """Sucht exiftool. Reihenfolge:
    1. Gebündeltes Binary (App-Bundle/Dev-vendor — macOS + Windows) — v0.9.61
    2. PATH (System-Install via Homebrew, apt, yum etc.)
    3. Typische macOS-Pfade (Fallback)
    None wenn nicht gefunden."""
    bundled = _bundled_exiftool()
    if bundled:
        return bundled
    p = shutil.which("exiftool")
    if p:
        return p
    for cand in ("/opt/homebrew/bin/exiftool", "/usr/local/bin/exiftool", "/usr/bin/exiftool"):
        if os.path.isfile(cand):
            return cand
    return None


# ── ExifTool Stay-Open-Daemon ─────────────────────────────────────────────────
#
# exiftool ist ein Perl-Skript. Jeder fresh-subprocess-Start braucht ~0.5–1 s
# allein für das Booten von Perl + Tabellen-Loading. Bei 200 RAWs × 3 Aufrufen
# pro Foto wären das ~10 Minuten Overhead.
#
# Lösung: exiftool kennt `-stay_open True -@ -`. Damit läuft genau EIN Prozess
# und nimmt Argumente über stdin entgegen, mit `-execute` als Trenner zwischen
# Aufrufen. Antworten kommen auf stdout, terminiert mit der Marker-Zeile
# `{ready}` (oder `{ready<N>}` wenn man eine ID mitschickt).
#
# Wir betreiben den Daemon Thread-safe als Singleton.

import threading as _threading


def _kill_proc_group(proc) -> None:
    """Killt einen Subprozess HART — inkl. seiner Process-Group auf POSIX.

    v0.9.190: Der Daemon wird mit `start_new_session=True` gestartet, ist also
    Leader einer eigenen Group (pgid == pid). `os.killpg(SIGKILL)` erwischt damit
    auch evtl. von exiftool/perl gestartete Kindprozesse. Fällt auf `proc.kill()`
    zurück, wenn killpg nicht verfügbar/anwendbar ist (Windows, race)."""
    if proc is None:
        return
    try:
        if os.name == "posix":
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        else:
            proc.kill()
    except Exception:
        pass
    # Zombie reapen, damit kein <defunct> hängen bleibt.
    try:
        proc.wait(timeout=3)
    except Exception:
        pass


def reap_orphan_daemons() -> int:
    """Killt verwaiste `exiftool -stay_open`-Daemons aus FRÜHEREN App-Sessions.

    v0.9.190: Das eigentliche Sicherheitsnetz für Marcs Bug. Wenn der explizite
    Shutdown NICHT lief — App-Crash, Force-Quit, `os._exit` mit hängendem Worker,
    `kill -9` — dann läuft KEIN In-Process-Handler (auch atexit nicht), und ein
    verwaister exiftool-Prozess bleibt liegen (Marc 2026-06-08: 6 Waisen seit
    30.05.). Beim nächsten App-Start räumen wir solche Reste auf, BEVOR wir
    eigene Daemons starten.

    POSIX-only (pgrep/ps). Matcht nur UNSERE exiftool-Binary (Bundle-/Repo-Pfad),
    damit ein evtl. eigenständig laufender exiftool-Prozess des Users (anderer
    Pfad) nicht abgeschossen wird. Seit 12.10.2026 nur Daemons, deren Elternprozess
    nicht mehr lebt (Eltern-PID 1) — vorher killten sich zwei gleichzeitig laufende
    Instanzen (zweite App, parallele Tests) gegenseitig die Daemons.
    """
    if os.name != "posix":
        return 0
    et = find_exiftool()
    if not et:
        return 0
    killed = 0
    try:
        out = subprocess.run(
            ["pgrep", "-f", "exiftool -stay_open"],
            capture_output=True, text=True, timeout=5,
        )
        me = os.getpid()
        for tok in out.stdout.split():
            if not tok.strip().isdigit():
                continue
            pid = int(tok)
            if pid == me:
                continue
            try:
                zeile = subprocess.run(
                    ["ps", "-o", "ppid=,command=", "-p", str(pid)],
                    capture_output=True, text=True, timeout=3,
                ).stdout.strip()
            except Exception:
                continue
            ppid_txt, _, cmd = zeile.partition(" ")
            # Nur UNSERE exiftool-Instanz killen (Pfad-Match verhindert Fremd-Kills).
            if et not in cmd:
                continue
            # 12.10.2026 — nur wirklich VERWAISTE: lebt der Elternprozess, gehört der Daemon einer laufenden Instanz
            # (zweite App, parallel laufende Tests) und bleibt. Verwaist = vom System übernommen (Eltern-PID 1).
            if ppid_txt.strip().isdigit() and int(ppid_txt) != 1:
                continue
            try:
                os.kill(pid, signal.SIGKILL)
                killed += 1
            except Exception:
                pass
        if killed:
            _log.info("reap_orphan_daemons: %d verwaiste exiftool-Daemon(s) gekillt", killed)
    except Exception as e:
        try:
            _log.debug("reap_orphan_daemons: %s", e)
        except Exception:
            pass
    return killed


# 30.11.2026 (Sicherheitsprüfung) — der Daemon liest seine Argumente ZEILENWEISE (`-@ -`). Ein Zeilenumbruch in einem
# Dateinamen (macOS/Linux erlauben das, z. B. aus einem fremden ZIP) oder in einem Feldwert wurde zu weiteren
# Argumenten; `-if` wertet Perl aus = Code-Ausführung. Darum: kein Argument mit \n/\r geht an den Daemon (Fehler,
# nichts wird still abgeschnitten). Mehrzeilige WERTE schickt `_zuweisung` über eine kleine Datei (`-Tag<=Datei`):
# exiftool liest den Wert dann wörtlich. Die `#[CSTR]`-Schreibweise der Argumentdatei taugt dafür nicht — exiftool
# maskiert darin selbst `$` und `@`, aus „5$“ wurde „5\$“ (Gegenprüfung 30.11.2026).
_CSTR = "#[CSTR]"   # nur noch zum Erkennen älterer Zuweisungen (IPTC-Prüfung)
_WERT_ORDNER = None
_WERT_ZAEHLER = 0
_WERT_LOCK = _threading.Lock()


def _wert_datei(wert: str) -> str:
    """Den Wert in eine eigene Temp-Datei schreiben (UTF-8); `_wert_dateien_weg` räumt sie nach dem Befehl weg."""
    global _WERT_ORDNER, _WERT_ZAEHLER
    with _WERT_LOCK:
        if not _WERT_ORDNER or not os.path.isdir(_WERT_ORDNER):
            _WERT_ORDNER = str(_ds.temp_ordner(prefix="rzexw_"))
        _WERT_ZAEHLER += 1
        pfad = os.path.join(_WERT_ORDNER, f"w{os.getpid()}_{_WERT_ZAEHLER}.txt")
    with open(pfad, "wb") as f:
        f.write(wert.encode("utf-8"))
    return pfad


def _wert_dateien_weg(args) -> None:
    """Nach einem Befehl: die Wert-Dateien dieses Befehls löschen (nur eigene, im eigenen Temp-Ordner)."""
    if not _WERT_ORDNER:
        return
    for a in args or ():
        a = str(a)
        i = a.find("<=")
        if i < 0:
            continue
        p = a[i + 2:]
        if os.path.dirname(p) == _WERT_ORDNER and os.path.isfile(p):
            try:
                _ds.loeschen(p, "exif_wert", art=_ds.ART_TEMP)
            except Exception:  # noqa: BLE001 — Temp-Datei, der Ordner wird ohnehin aufgeräumt
                pass


def _args_pruefen(args) -> list:
    """Argumente für den Daemon; wirft ValueError bei Zeilenumbruch (siehe oben)."""
    out = []
    for a in args:
        a = str(a)
        if "\n" in a or "\r" in a:
            raise ValueError(f"exiftool-Argument mit Zeilenumbruch abgelehnt: {a[:80]!r}")
        out.append(a)
    return out


def _hat_umbruch(x) -> bool:
    return "\n" in str(x) or "\r" in str(x)


def _pfade_ohne_umbruch(paths, wo: str) -> list:
    """Stapel-Lesen: Dateien mit Zeilenumbruch im Namen überspringen (protokolliert) statt den Stapel zu kippen."""
    gut = [str(x) for x in paths if not _hat_umbruch(x)]
    if len(gut) != len(paths):
        for x in paths:
            if _hat_umbruch(x):
                _log.warning("%s: Datei mit Zeilenumbruch im Namen übersprungen: %r", wo, str(x)[:200])
    return gut


# Feldnamen: Buchstaben/Ziffern, Gruppe mit „:“, Bindestrich (XMP-dc:Title), „#“ (exiftool: Rohwert). Kein führendes „-“.
_TAG_NAME_RE = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_:#\-]*$")


def _zuweisung(tag: str, wert) -> str:
    """Ein `-Tag=Wert`-Argument; mehrzeilige Werte als `-Tag<=Datei` (Wert wörtlich aus einer Temp-Datei)."""
    wert = "" if wert is None else str(wert)
    if _hat_umbruch(wert):
        return f"-{tag}<={_wert_datei(wert)}"
    return f"-{tag}={wert}"


class _ExifToolDaemon:
    """Persistenter exiftool-Prozess. Thread-safe.

    v0.9.151: Es gibt ZWEI separate Daemon-Instanzen mit je eigenem Prozess
    UND eigenem Lock:
      - role="read"  → Thumbnails/Meta-Reads (Vorschau-Worker)
      - role="write" → GPS-Schreibvorgänge (Geotagger-Write)
    Grund: vorher serialisierte EIN globaler Lock alles. Ein langsamer/hängender
    Video-Vorschau-Read (OM .mov) blockierte dann GPS-Writes für Stunden →
    „es werden keine GPS-Daten geschrieben". Mit getrennten Daemons kann eine
    blockierende Vorschau einen Write NIE mehr aushungern.
    """

    _instances: "dict[str, _ExifToolDaemon]" = {}
    _instance_lock = _threading.Lock()
    _reaped = False  # v0.9.190: Orphan-Reap nur einmal pro Prozess
    # 05.10.2026 (Audit G-3): nach `beenden()` (Fenster zu) keine neuen Prozesse mehr — vorher startete der noch
    # laufende Einlese-Faden direkt vor os._exit zwei frische Daemons, die als verwaiste `exiftool -stay_open` blieben.
    _beendet = False

    @classmethod
    def get(cls, role: str = "read") -> "Optional[_ExifToolDaemon]":
        """Daemon für eine Rolle holen ('read' | 'write'). None wenn exiftool fehlt."""
        with cls._instance_lock:
            if cls._beendet:
                return None
            # v0.9.190: Beim allerersten Daemon-Zugriff verwaiste Daemons aus
            # einer vorherigen (abgestürzten/force-gequitteten) Session reapen.
            # _instances ist hier garantiert leer → es gibt keine eigenen
            # Daemons, die wir versehentlich treffen könnten.
            if not cls._reaped:
                cls._reaped = True
                try:
                    reap_orphan_daemons()
                except Exception:
                    pass
            inst = cls._instances.get(role)
            if inst is None:
                et = find_exiftool()
                if not et:
                    _log.warning("ExifToolDaemon[%s]: exiftool NICHT gefunden", role)
                    return None
                inst = cls(et)
                inst._role = role  # v0.9.369
                cls._instances[role] = inst
                _log.info("ExifToolDaemon[%s]: Prozess gestartet (%s, pid=%s)",
                          role, et, getattr(inst._proc, "pid", "?"))
            return inst

    @classmethod
    def beenden(cls) -> None:
        """App schließt: alle Daemons beenden und keine neuen mehr starten (Audit G-3)."""
        cls._beendet = True
        cls.shutdown()

    @classmethod
    def shutdown(cls) -> None:
        with cls._instance_lock:
            for inst in list(cls._instances.values()):
                try:
                    inst._close()
                except Exception:
                    pass
            cls._instances.clear()

    def __init__(self, exiftool_path: str) -> None:
        self._exiftool = exiftool_path
        # v0.9.190: Daemon in EIGENER Process-Group / Session starten, damit ein
        # harter Kill beim App-Close die ganze Gruppe (perl-Prozess + evtl.
        # Kindprozesse) erwischt — nicht nur den direkten Child. Verhindert
        # verwaiste `exiftool -stay_open`-Prozesse, die sonst über App-Sessions
        # hinweg liegen blieben (Marc-Bug 2026-06-08: 6 Waisen seit 30.05.).
        popen_kwargs = dict(
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            # v0.9.371 — stderr NACH /dev/null: Wir lesen stderr nirgends. Als
            # unbeachtetes PIPE würde exiftool bei genug Warnungen (kaputte
            # UserComment/ICC-Tags etc.) den 64-KB-stderr-Puffer füllen und beim
            # nächsten Schreiben darauf BLOCKIEREN → `{ready}`-Marker kommt nie →
            # Daemon-Deadlock. DEVNULL kann nie volllaufen. (Fehler erkennen wir
            # weiterhin an stdout: „0 image files updated" / „error".)
            stderr=subprocess.DEVNULL,
        )
        if os.name == "posix":
            # Neue Session → eigener Process-Group-Leader (pgid == pid).
            popen_kwargs["start_new_session"] = True
        elif os.name == "nt":
            # Windows: eigene Prozessgruppe (für sauberes terminate()) + KEIN
            # sichtbares Konsolenfenster (Nutzer-Bug: exiftool-Daemon öffnete ein
            # dauerhaft offenes CMD-Fenster).
            popen_kwargs["creationflags"] = (
                getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | _WIN_NO_WINDOW)
        # bufsize=0 macht stdout zu raw FileIO (kein read1). Default-Buffered
        # gibt uns BufferedReader mit read1, was wir brauchen.
        self._proc = subprocess.Popen(
            [exiftool_path,
             "-stay_open", "True",
             "-@", "-",
             "-common_args",
             "-charset", "filename=utf8"],
            **popen_kwargs,
        )
        self._lock = _threading.Lock()
        self._req_counter = 0
        self._role: Optional[str] = None  # v0.9.369 — für Cache-Invalidierung bei Hänger
        # v0.9.522 — Lese-Thread statt select() (Windows-Bug, Nutzer-Report):
        # `select.select()` kann auf Windows nur Sockets, keine Pipes — jeder
        # Daemon-Aufruf starb dort sofort mit „[WinError 10038] … kein Socket".
        # Schlimmer: Weil danach niemand mehr stdout las, lief der Pipe-Puffer
        # voll, exiftool blockierte beim Schreiben, und unser nächstes
        # stdin.write() blockierte für immer → App-Freeze bei 92/2236 Fotos,
        # nur noch killbar. Der Thread leert stdout DAUERHAFT (exiftool kann
        # nie am Puffer ersticken) und ist auf allen Systemen derselbe Pfad —
        # die macOS-Tests testen damit genau den Code, der auf Windows läuft.
        self._buf = bytearray()
        self._buf_cond = _threading.Condition()
        self._eof = False
        self._antwort_kopf_saeubern = False   # 14.09.2026, siehe _read_until
        self._reader = _threading.Thread(
            target=self._reader_lauf, daemon=True,
            name=f"exiftool-reader-{self._proc.pid}")
        self._reader.start()

    def _reader_lauf(self) -> None:
        """Liest stdout des Daemons, bis der Prozess endet. Läuft als
        Daemon-Thread; blockierendes os.read() ist hier in Ordnung, weil
        NUR dieser Thread liest und alle Wartenden über die Condition
        aufwachen."""
        assert self._proc.stdout is not None
        fd = self._proc.stdout.fileno()
        while True:
            try:
                chunk = os.read(fd, 65536)
            except (OSError, ValueError):
                chunk = b""
            with self._buf_cond:
                if not chunk:
                    self._eof = True
                    self._buf_cond.notify_all()
                    return
                if self._antwort_kopf_saeubern and not self._buf:
                    # Rest des Zeilenumbruchs hinter dem letzten Marker.
                    chunk = chunk.lstrip(b"\r\n")
                    if chunk:
                        self._antwort_kopf_saeubern = False
                self._buf += chunk
                self._buf_cond.notify_all()

    def _on_hang(self, timeout: float) -> None:
        """v0.9.369 — Reißt einen hängenden Daemon-Prozess hart ab und nimmt die
        Instanz aus dem Cache, damit der nächste Zugriff frisch startet.
        Nötig, weil nach einem abgebrochenen `-execute` der Marker-Zähler
        desynchron wäre — ein Weiterbenutzen desselben Prozesses würde alle
        folgenden Calls verwürfeln. Frischer Prozess = sauberer Zustand."""
        try:
            if _ExifToolDaemon._beendet:   # gewolltes Ende beim Schließen, kein Hänger (Audit G-3)
                _log.info("ExifToolDaemon[%s]: beendet (App schließt, pid=%s)", self._role, getattr(self._proc, "pid", "?"))
            else:
                _log.error(
                    "ExifToolDaemon[%s]: HÄNGER (>%.0fs) — Prozess wird gekillt (pid=%s)",
                    self._role, timeout, getattr(self._proc, "pid", "?"))
        except Exception:
            pass
        try:
            _kill_proc_group(self._proc)
        except Exception:
            pass
        # 14.09.2026 — Die Pipes des toten Prozesses schließen, sonst bleiben
        # zwei Dateideskriptoren je Hänger offen (und ein Aufrufer, der die
        # alte Instanz noch hält, schreibt in eine halboffene Pipe statt in
        # einen sauberen BrokenPipe → sofortiger ExifToolTimeout).
        for name in ("stdin", "stdout"):
            try:
                fh = getattr(self._proc, name, None)
                if fh is not None and not fh.closed:
                    fh.close()
            except Exception:
                pass
        try:
            with _ExifToolDaemon._instance_lock:
                if self._role and _ExifToolDaemon._instances.get(self._role) is self:
                    del _ExifToolDaemon._instances[self._role]
        except Exception:
            pass

    def _read_until(self, marker: bytes, timeout: float) -> bytes:
        """Wartet, bis der Lese-Thread `marker` in den Puffer gelegt hat.
        Bricht nach `timeout` Sekunden mit ExifToolTimeout ab (v0.9.369),
        damit eine kaputte Datei nie die App einfriert. Aufrufer hält
        self._lock, Anfragen sind also strikt nacheinander — deshalb darf
        der Puffer nach der Antwort geleert werden (Reste hinter dem Marker
        sind nur der Zeilenumbruch der aktuellen Antwort, wie früher auch)."""
        deadline = time.monotonic() + timeout
        with self._buf_cond:
            # 14.09.2026 — Suche merkt sich, wie weit sie schon war: bei einer
            # 60-Dateien-`-All`-Antwort (mehrere MB) wurde sonst der ganze
            # Puffer bei JEDEM 64-KB-Häppchen erneut durchsucht (quadratisch).
            such_ab = 0
            while True:
                start = max(0, such_ab - len(marker) + 1)
                idx = self._buf.find(marker, start)
                if idx >= 0:
                    out = bytes(self._buf[:idx])
                    # Bis HINTER den Marker löschen, nicht nur bis davor: sonst
                    # blieb „{ready<N>}\n" als Kopf der nächsten Antwort stehen —
                    # bei `-b PreviewImage` lehnte PIL das Bild dann ab. Der
                    # Zeilenumbruch nach dem Marker kommt gern erst im nächsten
                    # Häppchen; deshalb schneidet auch der Anfang der nächsten
                    # Antwort führende \r\n weg (Lese-Thread, _antwort_kopf_saeubern).
                    del self._buf[:idx + len(marker)]
                    while self._buf and self._buf[:1] in (b"\r", b"\n"):
                        del self._buf[:1]
                    # Liegt schon echter Inhalt der nächsten Antwort da, ist der
                    # Zeilenumbruch vollständig weg — nichts mehr zu säubern.
                    self._antwort_kopf_saeubern = not self._buf
                    return out
                such_ab = len(self._buf)
                if self._eof:
                    # Prozess weg, Marker kommt nie mehr. Als Hänger behandeln,
                    # damit der nächste Call einen frischen Daemon bekommt.
                    self._buf.clear()
                    self._on_hang(0)
                    raise ExifToolTimeout("exiftool-Prozess endete ohne Marker")
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    self._on_hang(timeout)
                    raise ExifToolTimeout(
                        f"exiftool antwortete nicht innerhalb {timeout:.0f}s")
                self._buf_cond.wait(min(remaining, 1.0))

    def _send_and_read_text(self, args: list[str],
                            timeout: float = _DAEMON_READ_TIMEOUT) -> str:
        """Sendet args + `-execute<N>`, sammelt stdout bis `{ready<N>}`-Marker."""
        cmd_args = _args_pruefen(args)
        with self._lock:
            self._req_counter += 1
            n = self._req_counter
            cmd = "\n".join(cmd_args) + f"\n-execute{n}\n"
            assert self._proc.stdin is not None
            try:
                self._proc.stdin.write(cmd.encode("utf-8"))
                self._proc.stdin.flush()
            except (BrokenPipeError, OSError, ValueError) as e:
                # 22.08.2026 (Audit): Daemon tot → sonst flog ein nackter
                # BrokenPipeError bis in den Worker und der Daemon blieb „kaputt".
                self._on_hang(0)
                raise ExifToolTimeout(f"exiftool-Prozess nicht erreichbar: {e}") from None
            marker = f"{{ready{n}}}".encode()
            try:
                out = self._read_until(marker, timeout)
            finally:
                _wert_dateien_weg(cmd_args)
            return out.rstrip(b"\r\n").decode("utf-8", errors="replace")

    def _send_and_read_binary(self, args: list[str],
                              timeout: float = _DAEMON_READ_TIMEOUT) -> bytes:
        """Wie oben aber gibt Bytes zurück (für `-b PreviewImage` etc.)."""
        cmd_args = _args_pruefen(args)
        with self._lock:
            self._req_counter += 1
            n = self._req_counter
            cmd = "\n".join(cmd_args) + f"\n-execute{n}\n"
            assert self._proc.stdin is not None
            try:
                self._proc.stdin.write(cmd.encode("utf-8"))
                self._proc.stdin.flush()
            except (BrokenPipeError, OSError, ValueError) as e:
                # 22.08.2026 (Audit): Daemon tot → sonst flog ein nackter
                # BrokenPipeError bis in den Worker und der Daemon blieb „kaputt".
                self._on_hang(0)
                raise ExifToolTimeout(f"exiftool-Prozess nicht erreichbar: {e}") from None
            marker = f"{{ready{n}}}".encode()
            return self._read_until(marker, timeout).rstrip(b"\r\n")

    def read_tags_json(self, path: str, tags: list[str], numeric: bool = True) -> Optional[dict]:
        """Liest mehrere Tags in einem Aufruf, gibt JSON-Dict zurück.
        numeric=True schaltet `-n` zu (Dezimalgrad statt 'X deg Y' …'-Format)."""
        args = [f"-{t}" for t in tags] + ["-j"]
        if numeric:
            args.append("-n")
        args.append(path)
        try:
            out = self._send_and_read_text(args)
            data = json.loads(out or "[]")
            return data[0] if data else None
        except Exception:
            return None

    def read_tags_json_viele(self, paths: list[str], tags: list[str],
                             numeric: bool = True, fast: bool = False) -> list[dict]:
        """Wie `read_tags_json`, aber für VIELE Dateien in EINEM Aufruf.

        12.09.2026, für den Foto-Bestand (§64): der Scan liest tausende
        Dateien. Ein Aufruf je Datei kostet den Daemon-Umlauf je Datei; ein
        Aufruf je 40 Dateien liest dieselben Daten in einem Bruchteil.
        Rückgabe: die JSON-Sätze von exiftool, je mit `SourceFile`.
        """
        paths = _pfade_ohne_umbruch(paths, "read_tags_json_viele")   # 30.11.2026, siehe _args_pruefen
        if not paths:
            return []
        args = [f"-{t}" for t in tags] + ["-j"]
        if numeric:
            args.append("-n")
        # 05.10.2026 (Marcs Log: Aufnahmedaten 52–63 s je 200 Dateien vom NAS) — `-fast`: nicht ans Dateiende springen,
        # um nach angehängten Zusatzdaten (JPEG-Trailer, AFCP) zu suchen. exiftool-Doku: kaum Gewinn von der Platte,
        # „substantial" über eine Netzwerkverbindung. Die gespeicherten Tags stehen alle vorn.
        if fast:
            args.append("-fast")
        args += [str(x) for x in paths]
        # 14.09.2026 — Ein Hänger (ExifToolTimeout) fliegt DURCH: der Aufrufer
        # muss unterscheiden können zwischen „Datei hat keine Daten" und „der
        # Daemon ist gestorben". Vorher kam beides als [] zurück, und der Foto-
        # Scan stempelte 60 Dateien als „keine Aufnahmedaten lesbar" ab.
        out = self._send_and_read_text(args, timeout=stapel_timeout(len(paths)))
        try:
            data = json.loads(out or "[]")
            if not isinstance(data, list):
                return []
        except (TypeError, ValueError):
            return []
        return _quellen_zuordnen(data, paths)

    def read_binary_tag(self, path: str, tag: str) -> Optional[bytes]:
        """Liest einen Binary-Tag (z.B. PreviewImage) als bytes."""
        try:
            out = self._send_and_read_binary([f"-{tag}", "-b", path])
            if out and len(out) > 500:
                return out
        except Exception:
            return None
        return None

    def write_args(self, args: list[str]) -> tuple[bool, str]:
        """Führt einen Schreibvorgang aus. args muss `-overwrite_original`,
        die Tag-Setzungen und am Ende den Pfad enthalten. Gibt (ok, message) zurück."""
        try:
            out = self._send_and_read_text(args, timeout=_DAEMON_WRITE_TIMEOUT)
            # exiftool gibt '1 image files updated' oder '0 image files updated' aus
            ok = ("error" not in out.lower()) and ("0 image files updated" not in out.lower())
            return ok, out.strip()
        except Exception as e:
            return False, str(e)

    def _close(self) -> None:
        """Beendet den exiftool-Daemon zuverlässig.

        v0.9.190: dreistufig & robust gegen hängende Worker:
          1. `-stay_open False` schicken (graceful) UND stdin schließen → exiftool
             beendet sich bei stdin-EOF selbst.
          2. Kurz (2 s) auf sauberen Exit warten — NICHT mehr 5 s, damit der
             Window-Close-Handler nicht hängt.
          3. Wenn dann noch am Leben (z.B. Worker hängt mitten in einem
             `-execute` an einer kaputten Datei): die ganze Process-Group hart
             killen, damit garantiert nichts verwaist liegen bleibt.
        """
        proc = self._proc
        if proc is None or proc.poll() is not None:
            return
        # 1) Graceful: -stay_open False + stdin schließen (forciert EOF).
        try:
            if proc.stdin is not None and not proc.stdin.closed:
                try:
                    proc.stdin.write(b"-stay_open\nFalse\n")
                    proc.stdin.flush()
                except Exception:
                    pass
                try:
                    proc.stdin.close()
                except Exception:
                    pass
        except Exception:
            pass
        # 2) Kurzer Wait auf sauberen Exit.
        try:
            proc.wait(timeout=2)
            return
        except Exception:
            pass
        # 3) Hart killen — komplette Process-Group (POSIX), sonst der Prozess.
        _kill_proc_group(proc)


# v0.9.190: atexit-Fallback. Greift bei JEDEM normalen Interpreter-Exit (auch
# Ctrl+C/KeyboardInterrupt im Dev-Modus, sys.exit, oder wenn webview.start()
# zurückkehrt). Stellt sicher, dass keine `exiftool -stay_open`-Daemons verwaisen,
# selbst wenn der explizite Shutdown im Window-Close-Handler nicht durchläuft.
# (Hinweis: bei `os._exit()` und SIGKILL läuft atexit NICHT — dafür sorgt der
# explizite `_ExifToolDaemon.shutdown()`-Call VOR dem os._exit im Close-Handler.)
atexit.register(_ExifToolDaemon.shutdown)


def _ensure_daemon(rolle: str = "read"):
    """Holt den ExifTool-READ-Daemon (Thumbnails/Meta) oder wirft ExifToolMissingError.
    `rolle` „read2": zweiter Lese-Prozess für das parallele Einlesen von Netzlaufwerken (05.10.2026)."""
    d = _ExifToolDaemon.get(rolle)
    if d is None:
        raise ExifToolMissingError(
            _i18n.t_aktiv("exif.err_fehlt", "exiftool nicht gefunden. Installation: 'brew install exiftool'")
        )
    return d


def _ensure_write_daemon():
    """Holt den ExifTool-WRITE-Daemon (GPS-Schreiben) oder wirft ExifToolMissingError.

    v0.9.151: Separater Prozess+Lock, damit ein hängender Vorschau-Read den
    GPS-Write nie blockiert."""
    d = _ExifToolDaemon.get("write")
    if d is None:
        raise ExifToolMissingError(
            _i18n.t_aktiv("exif.err_fehlt", "exiftool nicht gefunden. Installation: 'brew install exiftool'")
        )
    return d


# ── piexif-Backend (JPEG/TIFF) ────────────────────────────────────────────────

def _to_dms_rationals(deg_float: float) -> tuple[tuple[int, int], tuple[int, int], tuple[int, int]]:
    """Konvertiert Dezimalgrad zu EXIF-DMS-Triplet."""
    abs_deg = abs(deg_float)
    deg = int(abs_deg)
    rem = (abs_deg - deg) * 60
    minutes = int(rem)
    seconds = (rem - minutes) * 60
    sec_num = int(round(seconds * 10000))
    return ((deg, 1), (minutes, 1), (sec_num, 10000))


def _dms_to_decimal(dms, ref: str) -> float:
    deg = dms[0][0] / dms[0][1]
    minutes = dms[1][0] / dms[1][1]
    seconds = dms[2][0] / dms[2][1]
    val = deg + minutes / 60 + seconds / 3600
    if ref in ("S", "W"):
        val = -val
    return val


def _piexif_dt_and_tz(path: str) -> tuple[Optional[datetime], Optional[int]]:
    """Liest DateTimeOriginal/Digitized/DateTime + Zeitzonen-Offset (Minuten).
    Gibt (datetime_utc, tz_minutes) zurück; tz_minutes ist None, wenn die Kamera
    keinen OffsetTime-Tag gespeichert hat (dann ist datetime naive Lokalzeit)."""
    try:
        ex = piexif.load(path)
    except Exception:
        return None, None
    dt_naive = None
    for ifd_name, tag in (
        ("Exif", piexif.ExifIFD.DateTimeOriginal),
        ("Exif", piexif.ExifIFD.DateTimeDigitized),
        ("0th", piexif.ImageIFD.DateTime),
    ):
        raw = ex.get(ifd_name, {}).get(tag)
        if raw:
            try:
                s = raw.decode("ascii") if isinstance(raw, bytes) else raw
                dt_naive = datetime.strptime(s, "%Y:%m:%d %H:%M:%S")
                break
            except Exception:
                continue
    if dt_naive is None:
        return None, None
    # OffsetTimeOriginal (Tag 0x9011) — wenn vorhanden, zu UTC konvertieren
    # piexif kennt die Konstante als ExifIFD.OffsetTimeOriginal
    tz_min = None
    for tag_name in ("OffsetTimeOriginal", "OffsetTimeDigitized", "OffsetTime"):
        tag = getattr(piexif.ExifIFD, tag_name, None)
        if tag is None:
            continue
        raw = ex.get("Exif", {}).get(tag)
        if not raw:
            continue
        try:
            s = raw.decode("ascii") if isinstance(raw, bytes) else raw
            tz_min = _parse_exif_tz_minutes(s)
            if tz_min is not None:
                break
        except Exception:
            continue
    return _to_utc(dt_naive, tz_min), tz_min


def _piexif_read_datetime(path: str) -> Optional[datetime]:
    """Liest DateTimeOriginal/Digitized/DateTime. Wenn OffsetTimeOriginal vorhanden
    (EXIF 2.31+), wird die Zeit zu UTC konvertiert."""
    return _piexif_dt_and_tz(path)[0]


def _gps_is_meaningful(lat: Optional[float], lon: Optional[float]) -> bool:
    """True, wenn lat/lon eine echte Position sind.

    Viele Kameras/Programme schreiben einen *leeren* GPS-Block mit lat=lon=0
    (Position 0/0 = „Null-Island" im Golf von Guinea). Das ist KEIN echter
    Geotag — würde aber sonst als „Foto hat schon GPS" durchgehen und beim
    Taggen übersprungen. Solche Nullkoordinaten verwerfen wir.
    (Echte 0/0-Fotos gibt es im Outdoor-Kontext faktisch nie.)
    """
    if lat is None or lon is None:
        return False
    return not (abs(lat) < 1e-6 and abs(lon) < 1e-6)


def _piexif_read_gps(path: str) -> Optional[tuple[float, float, Optional[float]]]:
    try:
        ex = piexif.load(path)
    except Exception:
        return None
    gps = ex.get("GPS", {})
    lat_raw = gps.get(piexif.GPSIFD.GPSLatitude)
    lon_raw = gps.get(piexif.GPSIFD.GPSLongitude)
    if not lat_raw or not lon_raw:
        return None
    lat_ref = (gps.get(piexif.GPSIFD.GPSLatitudeRef, b"N") or b"N").decode("ascii")
    lon_ref = (gps.get(piexif.GPSIFD.GPSLongitudeRef, b"E") or b"E").decode("ascii")
    lat = _dms_to_decimal(lat_raw, lat_ref)
    lon = _dms_to_decimal(lon_raw, lon_ref)
    alt = None
    alt_raw = gps.get(piexif.GPSIFD.GPSAltitude)
    if alt_raw:
        alt_ref = gps.get(piexif.GPSIFD.GPSAltitudeRef, 0)
        alt = alt_raw[0] / alt_raw[1]
        if alt_ref == 1:
            alt = -alt
    return (lat, lon, alt)


def read_img_direction(path: str) -> Optional[float]:
    """v0.9.333 — Kompass-Kurs der Kamera (GPSImgDirection, 0=N) in Grad, falls im
    EXIF vorhanden (viele Handys schreiben den). Nur JPEG/TIFF via piexif — fehlt
    er (oder RAW/HEIC/Video), gibt der Geotagger als Fallback die Bewegungsrichtung
    aus dem Track aus. Bewusst leichtgewichtig (kein exiftool-Aufruf)."""
    if not (is_jpeg_like(path) or is_tiff(path)):
        return None
    try:
        ex = piexif.load(path)
        d = ex.get("GPS", {}).get(piexif.GPSIFD.GPSImgDirection)
        if d and isinstance(d, (tuple, list)) and len(d) == 2 and d[1]:
            return (float(d[0]) / float(d[1])) % 360.0
    except Exception:
        pass
    return None


def _piexif_write_gps(path: str, lat: float, lon: float,
                      alt: Optional[float] = None,
                      timestamp_utc: Optional[datetime] = None,
                      img_direction: Optional[float] = None) -> None:
    try:
        ex = piexif.load(path)
    except Exception:
        ex = {"0th": {}, "Exif": {}, "GPS": {}, "1st": {}, "thumbnail": None}

    gps_ifd = {
        piexif.GPSIFD.GPSVersionID: (2, 3, 0, 0),
        piexif.GPSIFD.GPSLatitudeRef: b"N" if lat >= 0 else b"S",
        piexif.GPSIFD.GPSLatitude: _to_dms_rationals(lat),
        piexif.GPSIFD.GPSLongitudeRef: b"E" if lon >= 0 else b"W",
        piexif.GPSIFD.GPSLongitude: _to_dms_rationals(lon),
    }
    if alt is not None:
        gps_ifd[piexif.GPSIFD.GPSAltitudeRef] = 0 if alt >= 0 else 1
        gps_ifd[piexif.GPSIFD.GPSAltitude] = (int(round(abs(alt) * 100)), 100)

    if timestamp_utc is not None:
        t = timestamp_utc.astimezone(timezone.utc)
        gps_ifd[piexif.GPSIFD.GPSDateStamp] = t.strftime("%Y:%m:%d").encode("ascii")
        gps_ifd[piexif.GPSIFD.GPSTimeStamp] = (
            (t.hour, 1), (t.minute, 1), (t.second, 1),
        )

    if img_direction is not None:
        d = float(img_direction) % 360.0
        gps_ifd[piexif.GPSIFD.GPSImgDirectionRef] = b"T"  # T = true north
        gps_ifd[piexif.GPSIFD.GPSImgDirection] = (int(round(d * 100)), 100)

    # 22.08.2026 (Audit): bestehende GPS-Tags (Speed, DOP, Satelliten, …)
    # nicht wegwerfen — nur unsere Felder überschreiben. Bei Neuposition
    # widersprechende Altwerte (Lat/Lon/Alt/Zeit/Richtung) sind oben abgedeckt.
    alt_gps = dict(ex.get("GPS") or {})
    if alt is None:
        alt_gps.pop(piexif.GPSIFD.GPSAltitudeRef, None)
        alt_gps.pop(piexif.GPSIFD.GPSAltitude, None)
    alt_gps.update(gps_ifd)
    ex["GPS"] = alt_gps
    try:
        exif_bytes = piexif.dump(ex)
    except Exception as e:
        _log.exception("piexif.dump fehlgeschlagen für %s: %s", path, e)
        raise
    try:
        piexif.insert(exif_bytes, path)
    except Exception as e:
        _log.exception("piexif.insert fehlgeschlagen für %s: %s", path, e)
        raise
    _log.info("piexif GPS geschrieben: %s (%d GPS-Tags)", path, len(gps_ifd))


# ── exiftool-Backend (RAW + HEIC) ─────────────────────────────────────────────

_DATE_RE = re.compile(r"(\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2})")
_TZ_RE = re.compile(r"^([+-])(\d{2}):(\d{2})$")


def _parse_exif_datetime(v: Any) -> Optional[datetime]:
    if not v:
        return None
    m = _DATE_RE.match(str(v))
    if not m:
        return None
    try:
        return datetime.strptime(m.group(1), "%Y:%m:%d %H:%M:%S")
    except ValueError:
        return None


def _parse_exif_tz_minutes(v: Any) -> Optional[int]:
    """Parst 'OffsetTimeOriginal'-Werte wie '+02:00' / '-05:00' zu Minuten."""
    if not v:
        return None
    m = _TZ_RE.match(str(v).strip())
    if not m:
        return None
    sign = 1 if m.group(1) == "+" else -1
    return sign * (int(m.group(2)) * 60 + int(m.group(3)))


def _erste_tz(info: dict, *namen: str) -> Optional[int]:
    """Erster auswertbarer Zeitzonen-Versatz — **0 ist ein Wert**, kein Nichts.

    Mit `a or b` fiel eine echte UTC-Angabe (+00:00 → 0) durch und das Foto galt
    als „Zeitzone geraten": Großbritannien im Winter, Island, Kameras die in UTC
    stempeln. Aufgefallen am 12.09.2026 beim Prüfstand der Detailspalte.
    """
    for n in namen:
        v = _parse_exif_tz_minutes(info.get(n))
        if v is not None:
            return v
    return None


def _to_utc(dt_naive: Optional[datetime], tz_minutes: Optional[int]) -> Optional[datetime]:
    """Wenn ein TZ-Offset bekannt ist, konvertiere die naive lokale Zeit zu UTC
    (als naive datetime zurück — Match-Logik klebt sowieso `tzinfo=utc` an)."""
    if dt_naive is None:
        return None
    if tz_minutes is None:
        return dt_naive
    from datetime import timedelta
    return dt_naive - timedelta(minutes=tz_minutes)


def _tz_minutes_from_gps(dt_local_naive: Optional[datetime],
                         gps_datetime_str) -> Optional[int]:
    """v0.9.373 — Leitet den Zeitzonen-Offset (Minuten) aus der GPS-UTC-Zeit ab.

    Manche RAW/DNG (z.B. vivo-DNG) speichern KEINEN Exif-`OffsetTimeOriginal`,
    sondern nur die naive Lokalzeit + eine GPS-UTC-Zeit (`GPSDateTime`). Aus der
    Differenz Lokalzeit − GPS-UTC ergibt sich die Zeitzone. Wird auf 15 Min
    gerundet (echte Zeitzonen sind Vielfache davon; GPS-Fix vs. Auslösezeit
    differieren nur um Sekunden). Gibt None bei fehlenden/unplausiblen Werten."""
    if not dt_local_naive or not gps_datetime_str:
        return None
    s = str(gps_datetime_str).strip().rstrip("Zz").strip().split(".")[0]
    for fmt in ("%Y:%m:%d %H:%M:%S", "%Y-%m-%d %H:%M:%S"):
        try:
            gps_utc = datetime.strptime(s, fmt)
            break
        except Exception:
            gps_utc = None
    if gps_utc is None:
        return None
    diff_min = (dt_local_naive - gps_utc).total_seconds() / 60.0
    if abs(diff_min) > 14 * 60 + 1:   # außerhalb realer Zeitzonen → verwerfen
        return None
    return int(round(diff_min / 15.0)) * 15


def _exiftool_read_meta(path: str) -> dict:
    """Liest in EINEM Daemon-Call alle relevanten Tags: DateTime + GPS + TZ.
    Bei vorhandenem OffsetTimeOriginal/OffsetTime wird die Zeit zu UTC konvertiert.

    Rückgabe-Dict: 'datetime' (naive, UTC wenn TZ bekannt), 'tz_minutes',
    'lat', 'lon', 'alt'. Alle Optional."""
    daemon = _ensure_daemon()
    info = daemon.read_tags_json(path, [
        "DateTimeOriginal", "CreateDate", "ModifyDate",
        "OffsetTimeOriginal", "OffsetTime", "OffsetTimeDigitized",
        "GPSLatitude", "GPSLongitude", "GPSAltitude",
        "GPSDateTime",     # v0.9.373 — UTC-Zeit für tz-Ableitung bei RAW/DNG ohne Offset
        "Make", "Model",  # v0.9.164 — Kamera-Modell für den Geotagger-Filter
    ], numeric=True) or {}
    dt = None
    for key in ("DateTimeOriginal", "CreateDate", "ModifyDate"):
        dt = _parse_exif_datetime(info.get(key))
        if dt:
            break
    tz_min = _erste_tz(info, "OffsetTimeOriginal", "OffsetTime", "OffsetTimeDigitized")
    # v0.9.373 — Fallback für RAW/DNG OHNE Exif-Offset (z.B. vivo-DNG): Zeitzone aus
    # der GPS-UTC-Zeit ableiten. Sonst gilt das Foto als „tz unbekannt" und seine
    # Lokalzeit wird als UTC fehlinterpretiert → falscher Track-Match (JPG↔DNG-Divergenz).
    if tz_min is None:
        tz_min = _tz_minutes_from_gps(dt, info.get("GPSDateTime"))
    dt_utc = _to_utc(dt, tz_min)
    lat = info.get("GPSLatitude")
    lon = info.get("GPSLongitude")
    alt = info.get("GPSAltitude")
    return {
        "datetime": dt_utc,
        "tz_minutes": tz_min,
        "lat": float(lat) if lat is not None else None,
        "lon": float(lon) if lon is not None else None,
        "alt": float(alt) if alt is not None else None,
        "camera": _camera_label(info.get("Make"), info.get("Model")),
    }


# ── Stapel-Lesen für den Foto-Bestand (12.09.2026) ───────────────
#
# Zwei Läufe je Stapel, weil beides gebraucht wird: numerisch für Zeit und
# Koordinate (Rechnen), lesbar für die Suche („1/200" statt 0.005). Gemessen am
# 12.09.2026 an 40 echten Dateien: alle Tags zu lesen kostet nicht mehr als die
# acht Kernfelder (~12 ms je Datei), der Platz ist die einzige Frage.

_META_TAGS_VIELE = [
    "DateTimeOriginal", "CreateDate", "ModifyDate",
    "OffsetTimeOriginal", "OffsetTime", "OffsetTimeDigitized",
    "GPSLatitude", "GPSLongitude", "GPSAltitude", "GPSDateTime",
    "Make", "Model",
    "ImageWidth", "ImageHeight", "Duration", "Rotation", "Orientation",
]


def _meta_aus_info(info: dict) -> dict:
    """Aus einem exiftool-Satz (numerisch) die Kernwerte machen — dieselbe
    Auslegung wie `_exiftool_read_meta`, nur ohne eigenen Aufruf."""
    dt = None
    for key in ("DateTimeOriginal", "CreateDate", "ModifyDate"):
        dt = _parse_exif_datetime(info.get(key))
        if dt:
            break
    tz_min = _erste_tz(info, "OffsetTimeOriginal", "OffsetTime", "OffsetTimeDigitized")
    if tz_min is None:
        tz_min = _tz_minutes_from_gps(dt, info.get("GPSDateTime"))
    lat, lon, alt = info.get("GPSLatitude"), info.get("GPSLongitude"), info.get("GPSAltitude")

    def zahl(v):
        try:
            return float(v)
        except (TypeError, ValueError):
            return None

    # 12.09.2026 — Kameras ohne Empfang schreiben gern 0/0 in die Datei. Das ist
    # ein Punkt im Golf von Guinea, keine Koordinate: als „keine" behandeln,
    # sonst sitzt im Foto-Bestand eine Wolke vor Afrika.
    if (zahl(lat) is not None and zahl(lon) is not None
            and abs(zahl(lat)) < 1e-4 and abs(zahl(lon)) < 1e-4):
        lat = lon = None

    return {
        "datetime": _to_utc(dt, tz_min),
        "tz_minutes": tz_min,
        "lat": zahl(lat), "lon": zahl(lon), "alt": zahl(alt),
        "camera": _camera_label(info.get("Make"), info.get("Model")),
        "breite": zahl(info.get("ImageWidth")), "hoehe": zahl(info.get("ImageHeight")),
        "dauer_s": zahl(info.get("Duration")),
    }


_STAPEL_FEHLER = (OSError, RuntimeError, subprocess.SubprocessError, ValueError)


def read_meta_viele(paths: list[str], fast: bool = False) -> dict:
    """Kernwerte für viele Dateien: {Pfad: dict wie `_exiftool_read_meta`}."""
    raus: dict = {}
    if not paths:
        return raus
    # Hänger des Daemons (ExifToolTimeout) fliegen durch — der Foto-Scan vertagt
    # den Stapel dann, statt ihn als fehlerhaft abzustempeln (14.09.2026).
    try:
        saetze = _ensure_daemon().read_tags_json_viele(list(paths), _META_TAGS_VIELE, numeric=True, fast=fast)
    except ExifToolTimeout:
        raise
    except _STAPEL_FEHLER as e:   # 05.10.2026 (Audit K-14): nur exiftool-/Prozess-/E/A-Fehler — ein Programmierfehler
        # (TypeError …) fliegt durch und bricht das Einlesen sichtbar ab, statt 77 Fotos als „fehlerhaft" zu stempeln
        _log.warning("read_meta_viele: exiftool-Stapel (%d Dateien) fehlgeschlagen: %s: %s", len(paths), type(e).__name__, e)
        return raus
    for info in saetze:
        quelle = str(info.get("SourceFile") or "").strip()
        if quelle:
            raus[quelle] = _meta_aus_info(info)
    return raus


def _quellen_zuordnen(data: list, paths: list) -> list:
    """`SourceFile` jeder exiftool-Antwort wieder genau so schreiben, wie der Aufrufer den Pfad übergeben hat.

    22.09.2026 (Windows-Tester, v0.9.721: ALLE 1433 Fotos „keine Aufnahmedaten", obwohl Lightroom GPS und Zeit sieht):
    exiftool schreibt `SourceFile` auf Windows mit Schrägstrichen (C:/Users/…), die App fragt mit Backslashes — kein
    Satz fand seine Datei. Trennzeichen und Groß/Klein zählen deshalb nicht. 05.10.2026: auch für `read_beides_viele`
    (der gemeinsame Aufruf ging an dieser Zuordnung vorbei — Wächter `tests/test_fotos_windows_pfade.py`)."""
    def _schl(x: str) -> str:
        return str(x).replace("\\", "/").lower()
    gegeben = {_schl(x): str(x) for x in paths}
    for info in data:
        if not isinstance(info, dict):
            continue
        treffer = gegeben.get(_schl(str(info.get("SourceFile") or "")))
        if treffer is None and len(paths) == 1:
            treffer = str(paths[0])
        if treffer is not None:
            info["SourceFile"] = treffer
    return data


def read_beides_viele(paths: list[str], fast: bool = False, rolle: str = "read", fern: bool = False,
                      mb: float = 0.0) -> tuple:
    """Kernwerte UND alle Tags in EINEM exiftool-Aufruf: ({Pfad: Kernwerte}, {Pfad: {Tag: Text}}).

    05.10.2026 (Marcs Log: nach allen anderen Verbesserungen ist exiftool ~90 % der Zeit von Schritt 2) — vorher zwei
    Aufrufe je Stapel (Kernwerte mit -n, alle Tags als Text), jeder öffnete jede Datei auf dem NAS neu. `-l` liefert je
    Tag {"val": Text, "num": Zahl} (num nur, wenn es abweicht): die Kernwerte nehmen num, die Tag-Liste val — dieselben
    Werte wie die beiden Einzelaufrufe (`tests/test_exif_beides.py` vergleicht das)."""
    meta: dict = {}
    tags_alle: dict = {}
    paths = _pfade_ohne_umbruch(paths, "read_beides_viele")   # 30.11.2026, siehe _args_pruefen
    if not paths:
        return meta, tags_alle
    args = ["-All", "-j", "-l"] + (["-fast"] if fast else []) + [str(x) for x in paths]
    try:
        out = _ensure_daemon(rolle)._send_and_read_text(args, timeout=stapel_timeout(len(paths), fern, mb))
    except ExifToolTimeout:
        raise           # der Foto-Scan zerlegt den Stapel dann (s. cfotos._tags_lesen_geteilt)
    except _STAPEL_FEHLER as e:   # 05.10.2026 (Audit K-14): nur exiftool-/Prozess-/E/A-Fehler — ein Programmierfehler
        # (TypeError …) fliegt durch und bricht das Einlesen sichtbar ab, statt 77 Fotos als „fehlerhaft" zu stempeln
        _log.warning("read_beides_viele: exiftool-Stapel (%d Dateien) fehlgeschlagen: %s: %s", len(paths), type(e).__name__, e)
        return meta, tags_alle
    try:
        saetze = json.loads(out or "[]")
        if not isinstance(saetze, list):
            saetze = []
        saetze = _quellen_zuordnen(saetze, paths)
    except (TypeError, ValueError):
        _log.warning("read_beides_viele: exiftool-Antwort nicht lesbar (%d Dateien)", len(paths))
        saetze = []
    wanted = set(_META_TAGS_VIELE)
    for info in saetze:
        quelle = str(info.get("SourceFile") or "").strip()
        if not quelle:
            continue
        zahlen, texte = {}, {}
        for k, v in info.items():
            if k == "SourceFile":
                continue
            if isinstance(v, dict):
                val, num = v.get("val"), v.get("num", v.get("val"))
            else:
                val = num = v
            if k in wanted:
                zahlen[k] = num
            if k in _PHOTO_BINARY_TAGS:
                continue
            sv = str(val)
            low = sv.lower()
            if len(sv) > 220 or "use -b" in low or "binary data" in low:
                continue
            texte[k] = sv
        meta[quelle] = _meta_aus_info(zahlen)
        tags_alle[quelle] = texte
    return meta, tags_alle


def read_alle_tags_viele(paths: list[str], fast: bool = False) -> dict:
    """Alle menschenlesbaren Tags für viele Dateien: {Pfad: {Tag: Wert}}.

    Gefiltert wie `read_photo_details`: keine Binärblöcke, keine Romane.
    Grundlage der Foto-Suche (Objektiv, Stichwörter, Ort, Software …).
    """
    raus: dict = {}
    if not paths:
        return raus
    try:
        saetze = _ensure_daemon().read_tags_json_viele(list(paths), ["All"], numeric=False, fast=fast)
    except ExifToolTimeout:
        raise
    except _STAPEL_FEHLER as e:   # 05.10.2026 (Audit K-14): nur exiftool-/Prozess-/E/A-Fehler — ein Programmierfehler
        # (TypeError …) fliegt durch und bricht das Einlesen sichtbar ab, statt 77 Fotos als „fehlerhaft" zu stempeln
        _log.warning("read_alle_tags_viele: exiftool-Stapel (%d Dateien) fehlgeschlagen: %s: %s", len(paths), type(e).__name__, e)
        return raus
    for info in saetze:
        quelle = str(info.get("SourceFile") or "").strip()
        if not quelle:
            continue
        tags = {}
        for k, v in info.items():
            if k == "SourceFile" or k in _PHOTO_BINARY_TAGS:
                continue
            sv = str(v)
            low = sv.lower()
            if len(sv) > 220 or "use -b" in low or "binary data" in low:
                continue
            tags[k] = sv
        raus[quelle] = tags
    return raus


def _exiftool_read_datetime(path: str) -> Optional[datetime]:
    try:
        return _exiftool_read_meta(path)["datetime"]
    except ExifToolMissingError:
        return None


def _exiftool_read_gps(path: str) -> Optional[tuple[float, float, Optional[float]]]:
    try:
        meta = _exiftool_read_meta(path)
    except ExifToolMissingError:
        return None
    if meta["lat"] is None or meta["lon"] is None:
        return None
    return (meta["lat"], meta["lon"], meta["alt"])


def _build_gps_write_args(lat: float, lon: float,
                          alt: Optional[float] = None,
                          timestamp_utc: Optional[datetime] = None,
                          img_direction: Optional[float] = None) -> list[str]:
    """Baut die `-GPSLatitude=…` Argument-Liste (ohne Pfad + `-overwrite_original`)."""
    args = [
        f"-GPSLatitude={abs(lat)}",
        f"-GPSLatitudeRef={'N' if lat >= 0 else 'S'}",
        f"-GPSLongitude={abs(lon)}",
        f"-GPSLongitudeRef={'E' if lon >= 0 else 'W'}",
    ]
    if alt is not None:
        args += [
            f"-GPSAltitude={abs(alt)}",
            f"-GPSAltitudeRef={'above' if alt >= 0 else 'below'}",
        ]
    if timestamp_utc is not None:
        t = timestamp_utc.astimezone(timezone.utc)
        args += [
            f"-GPSDateStamp={t.strftime('%Y:%m:%d')}",
            f"-GPSTimeStamp={t.strftime('%H:%M:%S')}",
        ]
    if img_direction is not None:
        d = float(img_direction) % 360.0
        args += [
            f"-GPSImgDirection={d:.2f}",
            "-GPSImgDirectionRef=T",  # T = true north
        ]
    return args


# ── Selbst geschriebene Dateien (18.09.2026) ────────────────────────────────
# Die schnelle Foto-Nachschau (core/fotos.durchgang1) fragt unveränderte Verzeichnisse nicht mehr Datei für
# Datei ab. Schreibt GPS Studio selbst an Ort und Stelle in ein Foto (piexif), ändert sich die Verzeichniszeit
# nicht — deshalb merkt sich jede Schreibfunktion hier ihren Pfad, und die nächste Nachschau fragt genau diese
# Dateien trotzdem.
_SELBST_GESCHRIEBEN: set = set()


def selbst_geschrieben_merken(path) -> None:
    try:
        _SELBST_GESCHRIEBEN.add(os.path.abspath(str(path)))
    except Exception:      # noqa: BLE001
        pass


def _merkt_schreiben(fn):
    """Dekorator: der erste Parameter ist der Pfad der Datei, in die geschrieben wird."""
    import functools

    @functools.wraps(fn)
    def huelle(path, *a, **k):
        try:
            return fn(path, *a, **k)
        finally:
            selbst_geschrieben_merken(path)
    return huelle


def selbst_geschrieben_abholen() -> set:
    """Gibt die gemerkten Pfade zurück und leert die Liste."""
    out = set(_SELBST_GESCHRIEBEN)
    _SELBST_GESCHRIEBEN.clear()
    return out


def _exiftool_write_gps(path: str, lat: float, lon: float,
                        alt: Optional[float] = None,
                        timestamp_utc: Optional[datetime] = None,
                        img_direction: Optional[float] = None,
                        gesichert: bool = False) -> None:
    """Schreibt GPS-Tags via persistenten exiftool-WRITE-Daemon."""
    _ds.foto_schreiben_pruefen(path, gesichert=gesichert)
    daemon = _ensure_write_daemon()
    args = ["-overwrite_original"] + _build_gps_write_args(lat, lon, alt, timestamp_utc, img_direction) + [path]
    _log.info("exiftool-write args=%s", args)
    ok, msg = daemon.write_args(args)
    _log.info("exiftool-write Ergebnis: ok=%s msg=%r", ok, msg[:300])
    if not ok:
        raise RuntimeError(f"exiftool fehlgeschlagen: {msg[:300]}")


def shift_datetime(path: str, seconds: float, gesichert: bool = False) -> bool:
    """Verschiebt DateTimeOriginal/CreateDate/ModifyDate um `seconds` (positiv = nach vorne).

    Nutzt piexif für JPEG, exiftool für RAW/HEIC.
    Idempotent NICHT — jeder Aufruf addiert nochmal. UI muss das verhindern.
    Liefert True bei Erfolg.

    14.09.2026 (Dateischutz): `gesichert` = der Aufrufer hat eine Sicherung (Backup-ZIP
    oder getaggte Kopie). Ohne → DateischutzFehler, bevor irgendetwas geschrieben wird.
    """
    sec = int(round(seconds))
    if sec == 0:
        return True
    _ds.foto_schreiben_pruefen(path, gesichert=gesichert)

    if is_jpeg_like(path):
        # piexif: alte Werte lesen, addieren, alle drei Tags neu schreiben
        try:
            ex = piexif.load(path)
        except Exception:
            return False
        try:
            from datetime import timedelta
            delta = timedelta(seconds=sec)
            for ifd_name, tag in (
                ("Exif", piexif.ExifIFD.DateTimeOriginal),
                ("Exif", piexif.ExifIFD.DateTimeDigitized),
                ("0th",  piexif.ImageIFD.DateTime),
            ):
                raw = ex.get(ifd_name, {}).get(tag)
                if not raw:
                    continue
                s = raw.decode("ascii") if isinstance(raw, bytes) else raw
                try:
                    dt = datetime.strptime(s, "%Y:%m:%d %H:%M:%S")
                except ValueError:
                    continue
                new_dt = dt + delta
                new_raw = new_dt.strftime("%Y:%m:%d %H:%M:%S").encode("ascii")
                ex[ifd_name][tag] = new_raw
            piexif.insert(piexif.dump(ex), path)
            return True
        except Exception:
            return False

    if is_raw(path) or is_tiff(path) or is_heif(path):
        # exiftool: -AllDates+="HH:MM:SS" (negativ erlaubt mit Vorzeichen davor)
        # 22.08.2026 (Audit): HEIC dazu — lief vorher still in `return False`.
        # v0.9.154: TIFF mit dazu — piexif.insert() kann kein TIFF schreiben.
        try:
            daemon = _ensure_write_daemon()
        except ExifToolMissingError:
            return False
        # Format: +"H:M:S" oder -"H:M:S". exiftool akzeptiert eigentlich
        # auch nur Sekunden, aber wir bauen das saubere Format.
        abs_s = abs(sec)
        h = abs_s // 3600
        m = (abs_s % 3600) // 60
        s = abs_s % 60
        sign_op = "+=" if sec >= 0 else "-="
        duration = f"{h}:{m:02d}:{s:02d}"
        args = [
            "-overwrite_original",
            f"-AllDates{sign_op}{duration}",
            path,
        ]
        ok, msg = daemon.write_args(args)
        return ok
    return False


@_merkt_schreiben
def set_datetime(path: str, dt, gesichert: bool = False) -> bool:
    """v0.9.281 (Nutzer-Wunsch) — Setzt den Aufnahmezeitpunkt ABSOLUT auf `dt`
    (DateTimeOriginal/CreateDate/ModifyDate + OffsetTime*-Tags). Für Fotos, die
    auf den Track eingerastet wurden und deren eigene Uhrzeit falsch/fehlt (z.B.
    WhatsApp-Weiterleitungen): die Zeit des getroffenen Track-Punkts wird zum
    Aufnahmezeitpunkt, damit sich das Foto korrekt zwischen die anderen einsortiert.

    `dt` ist ein datetime. GPX-Zeiten sind UTC; naive dt → als UTC interpretiert.
    Geschrieben wird die LOKALE Darstellung (System-Zeitzone) + passender
    OffsetTime. Das ist korrekt, wenn man in seiner Heim-Zeitzone unterwegs war
    (der Normalfall). Routing wie write_gps: piexif für JPEG, exiftool sonst.
    Liefert True bei Erfolg. `gesichert`: siehe shift_datetime (Dateischutz)."""
    if dt is None:
        return False
    _ds.foto_schreiben_pruefen(path, gesichert=gesichert)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    local = dt.astimezone()                       # System-Zeitzone
    date_str = local.strftime("%Y:%m:%d %H:%M:%S")
    off = local.strftime("%z")                    # z.B. "+0200" / "-0500"
    offset_str = (off[:3] + ":" + off[3:]) if len(off) == 5 else "+00:00"

    if is_jpeg_like(path):
        try:
            ex = piexif.load(path)
        except Exception:
            ex = {"0th": {}, "Exif": {}, "GPS": {}, "1st": {}, "thumbnail": None}
        try:
            raw = date_str.encode("ascii")
            ex.setdefault("Exif", {})
            ex.setdefault("0th", {})
            ex["Exif"][piexif.ExifIFD.DateTimeOriginal] = raw
            ex["Exif"][piexif.ExifIFD.DateTimeDigitized] = raw
            ex["0th"][piexif.ImageIFD.DateTime] = raw
            off_raw = offset_str.encode("ascii")
            ex["Exif"][piexif.ExifIFD.OffsetTimeOriginal] = off_raw
            ex["Exif"][piexif.ExifIFD.OffsetTimeDigitized] = off_raw
            ex["Exif"][piexif.ExifIFD.OffsetTime] = off_raw
            piexif.insert(piexif.dump(ex), path)
            _log.info("set_datetime (piexif): %s → %s %s", path, date_str, offset_str)
            return True
        except Exception as e:
            _log.exception("set_datetime piexif fehlgeschlagen für %s: %s", path, e)
            return False

    if is_raw(path) or is_tiff(path) or is_heif(path):
        try:
            daemon = _ensure_write_daemon()
        except ExifToolMissingError:
            return False
        args = [
            "-overwrite_original",
            f"-AllDates={date_str}",
            f"-OffsetTimeOriginal={offset_str}",
            f"-OffsetTimeDigitized={offset_str}",
            f"-OffsetTime={offset_str}",
            path,
        ]
        ok, msg = daemon.write_args(args)
        _log.info("set_datetime (exiftool): %s → %s %s | ok=%s", path, date_str, offset_str, ok)
        return ok
    return False


# 19.10.2026 — XMP-Zeitfelder, die Lightroom & Co. statt/neben EXIF lesen. Verschoben werden sie nur, wenn sie schon
# in der Datei stehen (exiftool verschiebt nie ein fehlendes Feld) — angelegt wird nichts.
_ZEIT_XMP = ("XMP-exif:DateTimeOriginal", "XMP-exif:DateTimeDigitized", "XMP-photoshop:DateCreated",
             "XMP-xmp:CreateDate")
# QuickTime-Zeiten eines Videos (MP4/MOV). Die App liest sie wörtlich (ohne Zonenumrechnung) — genauso wird geschrieben.
_ZEIT_QT = ("QuickTime:CreateDate", "QuickTime:ModifyDate", "QuickTime:TrackCreateDate", "QuickTime:TrackModifyDate",
            "QuickTime:MediaCreateDate", "QuickTime:MediaModifyDate")


def _spanne(sek: int) -> tuple:
    """(Operator, Dauer) für exiftool: +=/-= und „H:MM:SS" (Stunden dürfen über 24 gehen, wie in shift_datetime)."""
    a = abs(int(sek))
    return ("+=" if sek >= 0 else "-="), f"{a // 3600}:{(a % 3600) // 60:02d}:{a % 60:02d}"


def _begleitdatei_zeit(path: str, sek: int, neu: datetime) -> Optional[str]:
    # dateischutz-ok: schreibt nur in eine eigene Kopie der Begleitdatei; das Original ersetzt _ds.ersetzen mit Sicherung
    """Zeit in einer VORHANDENEN Begleitdatei NAME.xmp mitziehen — Lightroom liest bei RAW-Dateien die Zeit von dort,
    wenn sie dort steht. `sek` ≠ 0: vorhandene Zeitfelder verschieben; sonst DateTimeOriginal auf `neu` setzen.
    Ohne Begleitdatei: nichts (die Zeit steht in der RAW-Datei). Fehler nur ins Log (die RAW-Datei ist geschrieben)."""
    sc = raw_sidecar_pfad(path)
    if not os.path.exists(sc):
        return None
    try:
        daemon = _ensure_write_daemon()
        tmp = os.path.splitext(sc)[0] + ".rz-zeit.xmp"
        _ds.nutzer_ziel(sc)
        _ds.nutzer_ziel(tmp)
        shutil.copy2(sc, tmp)
        if sek:
            op, d = _spanne(sek)
            zuw = [f"-{t}{op}{d}" for t in _ZEIT_XMP]
        else:
            zuw = [f"-XMP-exif:DateTimeOriginal={neu.strftime('%Y:%m:%d %H:%M:%S')}"]
        ok, msg = daemon.write_args(["-overwrite_original"] + zuw + [tmp])
        if not ok:
            _ds.loeschen(tmp, "xmp_zeit", art=_ds.ART_TEMP)
            if "unchanged" in msg:      # Begleitdatei ohne Zeitfelder: nichts zu verschieben
                return None
            raise RuntimeError(msg[:300])
        _ds.ersetzen(tmp, sc, "xmp_zeit")          # sichert den bisherigen Stand
        return sc
    except Exception as e:  # noqa: BLE001
        _log.warning("aufnahmezeit: Begleitdatei %s nicht angepasst: %s", sc, e)
        return None


@_merkt_schreiben
def aufnahmezeit_schreiben(path: str, neu: datetime, alt: Optional[datetime] = None,
                           gesichert: bool = False) -> dict:
    """19.10.2026 — Aufnahmezeit einer Datei ändern (Mehrfach-Aktion „Aufnahmezeit ändern …" im Medien-Bestand).

    `neu`/`alt` = Uhrzeit, wie sie in der Datei steht (naiv, ohne Zone — so liest die App sie auch).
    Mit `alt` wird VERSCHOBEN (neu − alt): alle vorhandenen Zeitfelder rücken um denselben Betrag, ihre Abstände
    und Zonenangaben (OffsetTime*, Keys:CreationDate mit Zone) bleiben erhalten — wie shift_datetime.
    Ohne `alt` (Datei hat keine Zeit) wird GESETZT: DateTimeOriginal/CreateDate/ModifyDate bzw. die
    QuickTime-Zeiten eines Videos. RAW: eine vorhandene Begleitdatei NAME.xmp zieht mit.
    Ergebnis {"art": "verschoben"|"gesetzt"|"gleich", "begleitdatei": Pfad|None}. Wirft RuntimeError."""
    if neu is None:
        raise ValueError("neu fehlt")
    neu = neu.replace(tzinfo=None) if neu.tzinfo else neu
    video = is_video(path)
    if not (video or is_photo(path)):
        raise RuntimeError(f"Format nicht unterstützt: {os.path.splitext(path)[1]}")
    if alt is not None:
        alt = alt.replace(tzinfo=None) if alt.tzinfo else alt
        sek = int(round((neu - alt).total_seconds()))
        if sek == 0:
            return {"art": "gleich", "begleitdatei": None}
        op, d = _spanne(sek)
        if video:
            # Keys:CreationDate (Apple, mit Zone) und die QuickTime-Zeiten gehören zur Familie QuickTime:Time
            zuw = [f"-QuickTime:Time:All{op}{d}"] + [f"-{t}{op}{d}" for t in _ZEIT_XMP]
        else:
            zuw = [f"-AllDates{op}{d}"] + [f"-{t}{op}{d}" for t in _ZEIT_XMP]
        art = "verschoben"
    else:
        sek = 0
        v = neu.strftime("%Y:%m:%d %H:%M:%S")
        zuw = [f"-{t}={v}" for t in _ZEIT_QT] if video else [f"-AllDates={v}"]
        art = "gesetzt"
    _ds.foto_schreiben_pruefen(path, gesichert=gesichert)
    args = ["-overwrite_original"] + zuw + [path]
    last = ""
    for versuch in (1, 2):      # wie write_exif_tags: ein Timeout-Hänger bekommt einen frischen Daemon
        daemon = _ensure_write_daemon()
        ok, msg = daemon.write_args(args)
        if ok:
            break
        last = msg
        if versuch == 1 and "innerhalb" in msg:
            continue
        raise RuntimeError(f"exiftool (Aufnahmezeit) fehlgeschlagen: {msg[:300]}")
    else:
        raise RuntimeError(f"exiftool (Aufnahmezeit) fehlgeschlagen: {last[:300]}")
    _log.info("aufnahmezeit_schreiben: %s %s → %s (%s)", os.path.basename(path), art, neu, " ".join(zuw[:2]))
    # RAW: eine vorhandene Begleitdatei (Lightroom) bekommt dieselbe Zeit — eine neue wird dafür nicht angelegt
    sc = _begleitdatei_zeit(path, sek, neu) if is_raw(path) else None
    return {"art": art, "begleitdatei": sc}


def _exiftool_read_video_meta(path: str) -> dict:
    """Liest Video-Metadaten (MP4/MOV/Insta360/etc.) — analog _exiftool_read_meta
    aber andere Tag-Quellen (QuickTime nicht EXIF).

    Wichtige Tags für Videos:
      - `MediaCreateDate` / `CreateDate` / `TrackCreateDate` — Aufnahmezeit
        (bei iPhone/GoPro/Insta360 i.d.R. in UTC)
      - `GPSCoordinates` (ISO 6709) — Single-Position-GPS
      - `GPSLatitude` / `GPSLongitude` — separat (manche Container)
    """
    daemon = _ensure_daemon()
    info = daemon.read_tags_json(path, [
        "MediaCreateDate", "CreateDate", "TrackCreateDate",
        "QuickTime:CreateDate",
        "OffsetTimeOriginal", "OffsetTime",
        "GPSLatitude", "GPSLongitude", "GPSAltitude",
        "GPSCoordinates",
        "Make", "Model",  # v0.9.164 — Kamera-Modell (Geotagger-Filter)
    ], numeric=True) or {}

    # DateTime: MediaCreateDate ist bei MP4/MOV der zuverlässigste Wert.
    # QuickTime-Spec sagt: UTC. exiftool kann via `-api QuickTimeUTC=1` das auch
    # interpretieren — wir bekommen es als UTC-naive zurück und behandeln es
    # entsprechend.
    dt = None
    for key in ("MediaCreateDate", "CreateDate", "TrackCreateDate"):
        dt = _parse_exif_datetime(info.get(key))
        if dt:
            break

    # Bei QuickTime gilt: Zeiten sind eigentlich UTC. Bei manchen Cams (iPhone)
    # schreibt exiftool's Default sie auch korrekt als UTC; ältere/falsch
    # konfigurierte Cams haben TZ-Offsets. Wir nehmen den Wert als naive UTC
    # an — falls TZ-Tag vorhanden, ziehen wir ab.
    tz_min = _erste_tz(info, "OffsetTimeOriginal", "OffsetTime")
    if tz_min is not None and dt is not None:
        dt = _to_utc(dt, tz_min)

    lat = info.get("GPSLatitude")
    lon = info.get("GPSLongitude")
    alt = info.get("GPSAltitude")
    # Fallback: GPSCoordinates ist ein einzelner String "lat lon alt"
    if (lat is None or lon is None) and info.get("GPSCoordinates"):
        try:
            parts = str(info["GPSCoordinates"]).strip().split()
            if len(parts) >= 2:
                lat = float(parts[0])
                lon = float(parts[1])
                if len(parts) >= 3:
                    alt = float(parts[2])
        except Exception:
            pass

    return {
        "datetime": dt,
        "tz_minutes": tz_min,
        "lat": float(lat) if lat is not None else None,
        "lon": float(lon) if lon is not None else None,
        "alt": float(alt) if alt is not None else None,
        "camera": _camera_label(info.get("Make"), info.get("Model")),
    }


def _exiftool_write_gps_video(path: str, lat: float, lon: float,
                              alt: Optional[float] = None,
                              timestamp_utc: Optional[datetime] = None,
                              img_direction: Optional[float] = None,
                              gesichert: bool = False) -> None:
    """Schreibt GPS in einen Video-Container (MP4/MOV/Insta360).

    Strategie: setze sowohl `Keys:GPSCoordinates` (ISO 6709 String, der von
    Apple Photos / iOS / macOS Sequoia gelesen wird) als auch die expliziten
    `XMP-exif:GPS*`-Tags (für Lightroom / DAM-Software). Das deckt fast jede
    Endkonsumenten-Pipeline ab.
    """
    _ds.foto_schreiben_pruefen(path, gesichert=gesichert)
    daemon = _ensure_write_daemon()
    # ISO 6709-String: "+52.5163+013.3777+035.000/" (Vorzeichen, Punkte als Trenner)
    def iso6709(v: float, deg: int) -> str:
        sign = "+" if v >= 0 else "-"
        return f"{sign}{abs(v):0{deg+5}.4f}"
    coord_str = f"{iso6709(lat, 2)}{iso6709(lon, 3)}"
    if alt is not None:
        coord_str += f"{'+' if alt >= 0 else '-'}{abs(alt):0.3f}"
    coord_str += "/"

    args = ["-overwrite_original",
            # QuickTime Keys-Atom (Apple-Standard)
            f"-Keys:GPSCoordinates={coord_str}",
            f"-UserData:GPSCoordinates={coord_str}",
            # Klassische EXIF-GPS-Tags (für Lightroom etc.)
            f"-GPSLatitude={abs(lat)}",
            f"-GPSLatitudeRef={'N' if lat >= 0 else 'S'}",
            f"-GPSLongitude={abs(lon)}",
            f"-GPSLongitudeRef={'E' if lon >= 0 else 'W'}",
            ]
    if alt is not None:
        args += [
            f"-GPSAltitude={abs(alt)}",
            f"-GPSAltitudeRef={'above' if alt >= 0 else 'below'}",
        ]
    if img_direction is not None:
        d = float(img_direction) % 360.0
        args += [
            f"-GPSImgDirection={d:.2f}",
            "-GPSImgDirectionRef=T",
        ]
    args.append(path)
    _log.info("exiftool-write-video args=%s", args)
    ok, msg = daemon.write_args(args)
    _log.info("exiftool-write-video Ergebnis: ok=%s msg=%r", ok, msg[:300])
    if not ok:
        raise RuntimeError(f"exiftool fehlgeschlagen (video): {msg[:300]}")


def extract_video_embedded_thumbnail(path: str) -> Optional[bytes]:
    """v0.9.147: Versucht ein bereits eingebettetes Vorschaubild aus den
    Video-Metadaten zu lesen (PreviewImage/ThumbnailImage). Viele Kameras/
    Phones (Insta360, DJI, manche iPhones) betten so ein JPEG ein → instant,
    kein ffmpeg-Decode nötig. Läuft über den persistenten exiftool-Daemon
    (kein Prozess-Spawn pro Video). Gibt None zurück wenn nichts eingebettet."""
    try:
        daemon = _ensure_daemon()
    except ExifToolMissingError:
        return None
    for tag in ("PreviewImage", "ThumbnailImage"):
        try:
            data = daemon.read_binary_tag(path, tag)
        except Exception:
            data = None
        if data and len(data) > 1000:
            return data
    return None


def extract_quicklook_thumbnail(path: str, size: int = 256) -> Optional[bytes]:
    """macOS-only: erzeugt ein Vorschaubild über **QuickLook** (`qlmanage -t`) —
    dieselbe Engine, die der Finder benutzt.

    v0.9.150: Marc-Wunsch „nimm doch einfach das, was der Finder ratz-fatz
    anzeigt". QuickLook ist genau das:
    - Nutzt den **System-Thumbnail-Cache** + hardware-beschleunigtes Decode
      (AVFoundation). Für Videos, die der Finder schon mal angezeigt hat, ist es
      quasi instant.
    - Läuft im **separaten System-Dienst** (com.apple.quicklook), nicht in
      unserem Prozess → **kein 250-%-CPU-Spike** wie bei ffmpeg, der GIL/Cocoa-
      Mainloop blockiert. Gemessen: ffmpeg ~0,67 s bei 257 % CPU vs. qlmanage
      ~0,3–0,5 s bei ~25 % CPU (bei OM-4K/C4K ist der ffmpeg-Decode noch deutlich
      teurer).
    Gibt PNG-bytes zurück oder None (kein qlmanage / Timeout / Fehler).
    """
    if sys.platform != "darwin":
        return None
    ql = shutil.which("qlmanage") or "/usr/bin/qlmanage"
    if not os.path.isfile(ql):
        return None
    tmpdir = str(_ds.temp_ordner(prefix="rzql_"))   # eigener, gemerkter Temp-Ordner
    try:
        subprocess.run(
            [ql, "-t", "-s", str(size), "-o", tmpdir, path],
            capture_output=True, timeout=15,
        )
        # qlmanage legt "<dateiname>.png" in tmpdir ab. Robust: nimm das erste PNG.
        for fn in os.listdir(tmpdir):
            if fn.lower().endswith(".png"):
                fp = os.path.join(tmpdir, fn)
                try:
                    with open(fp, "rb") as fh:
                        data = fh.read()
                    if data and len(data) > 500:
                        return data
                except OSError:
                    pass
        return None
    except Exception:
        return None
    finally:
        # Dateischutz: eigener, gemerkter Temp-Ordner (ART_TEMP). Aufgelöst übergeben —
        # auf dem Mac liegt /var als Symlink vor /private/var.
        try:
            _ds.ordner_loeschen(os.path.realpath(tmpdir), "quicklook_vorschau", art=_ds.ART_TEMP, ignore_errors=True)
        except OSError:
            pass


def extract_video_thumbnail(path: str) -> Optional[bytes]:
    """Extrahiert ein Vorschaubild für ein Video.
    Liefert bytes oder None bei Fehler.

    v0.9.149: **Eingebettetes Thumbnail wieder ZUERST** (Rolle rückwärts zu
    v0.9.148). Empirisch gemessen (exiftool 12.x):
    - exiftool `-b -PreviewImage`/`-ThumbnailImage` braucht auf einer 326-MB-.mov
      nur ~0,07–0,3 s und scannt die Datei NICHT komplett durch — die in v0.9.148
      vermutete „mehrere-GB-Vollscan"-Bremse existiert nicht.
    - OM-/Olympus-.mov betten (wie früher schon Olympus-Kameras) ein Vorschau-
      JPEG ein → exiftool liefert es praktisch instant, ganz ohne Decode. Genau
      DAS war der schnelle Pfad in v0.9.147; das Entfernen in v0.9.148 hat OM-
      .mov auf den langsamen ffmpeg-Frame-Decode (4K/C4K, hohe Bitrate) gezwungen
      → „dauert noch länger".
    - iPhone-.mov haben KEIN eingebettetes Thumbnail → fallen sauber auf ffmpeg
      zurück (dort ~0,7 s, völlig okay).
    v0.9.150: **QuickLook zuerst auf macOS** (Marc-Wunsch: „nimm das, was der
    Finder ratz-fatz zeigt"). Das ist der Finder-identische, gecachte, hardware-
    beschleunigte Pfad und vermeidet den teuren ffmpeg-CPU-Spike, der die App
    blockiert. Reihenfolge: (1) QuickLook [macOS], (2) eingebettetes Thumbnail
    via exiftool-Daemon, (3) ffmpeg-Seek [plattformübergreifender Fallback].
    """
    # 1) macOS QuickLook — exakt das, was der Finder anzeigt. Schnell + cache +
    #    läuft im System-Dienst (kein CPU-Spike in unserem Prozess).
    ql = extract_quicklook_thumbnail(path, size=256)
    if ql:
        return ql
    # 2) Eingebettetes Vorschau-JPEG (instant für OM/Olympus etc.; auch Windows).
    emb = extract_video_embedded_thumbnail(path)
    if emb:
        return emb
    # 3) Fallback: ffmpeg-Frame-Extraktion (für Videos ohne eingebettetes Thumb,
    #    z.B. iPhone-.mov auf Windows/Linux).
    # 13.10.2026 — dieselbe Suche wie der Animator: nur ein ffmpeg, das auch startet (altes Intel-ffmpeg in
    # /usr/local/bin auf Apple Silicon ohne Rosetta → übersprungen), sonst das mitgelieferte
    try:
        from .animator import find_ffmpeg
        ff = find_ffmpeg()
    except Exception:  # noqa: BLE001
        return None
    # v0.9.147 (Geotagger-Video-Speed): schnellere ffmpeg-Flags.
    #  -noaccurate_seek : springt zum nächsten Keyframe statt bis zur exakten
    #                     Sekunde zu dekodieren — für ein Thumbnail egal, spart
    #                     aber den ganzen Decode-Lauf vom Keyframe bis Sek. 1.
    #  -an -sn          : Audio-/Untertitel-Streams ignorieren (weniger Demux).
    #  scale max 384px  : Display zeigt ~220px → 384 reicht dick, PIL skaliert
    #                     final runter. Vorher 640 = doppelter Encode/Decode.
    common = [
        "-an", "-sn",
        "-frames:v", "1",
        "-q:v", "4",
        "-vf", "scale='min(384,iw)':-2",
        "-f", "image2pipe",
        "-vcodec", "mjpeg",
        "-",
    ]
    try:
        # 1 Sekunde rein-seeken (Keyframe-Seek, schnell)
        r = subprocess.run(
            [ff, "-noaccurate_seek", "-ss", "1", "-i", path, *common],
            capture_output=True, timeout=20, creationflags=_WIN_NO_WINDOW,
        )
        if r.returncode == 0 and r.stdout and len(r.stdout) > 500:
            return r.stdout
        # Fallback: Frame bei 0 sec (z.B. Videos kürzer als 1 s)
        r = subprocess.run(
            [ff, "-i", path, *common],
            capture_output=True, timeout=20, creationflags=_WIN_NO_WINDOW,
        )
        if r.returncode == 0 and r.stdout and len(r.stdout) > 500:
            return r.stdout
    except Exception:
        return None
    return None


# 06.10.2026 (Log-Analyse Einlesen) — Schritt 3 liest Vorschaubilder in 2–4 Fäden, RAW-Vorschauen gingen aber alle
# durch EINEN exiftool-Prozess (strikt nacheinander). Ein Faden kann sich hier seinen Leser setzen („read"/„read2").
LESE_ROLLE = _threading.local()


def extract_raw_preview(path: str, rolle: Optional[str] = None) -> Optional[bytes]:
    """Extrahiert das eingebettete Preview-JPEG aus einer RAW-Datei.
    Versucht in dieser Reihenfolge: PreviewImage, JpgFromRaw, ThumbnailImage."""
    rolle = rolle or getattr(LESE_ROLLE, "wert", None) or "read"
    for tag in ("PreviewImage", "JpgFromRaw", "ThumbnailImage"):
        # 14.09.2026 — Daemon je Aufruf holen, nicht einmal vor der Schleife:
        # nach einem Hänger beim ersten Tag ist der Prozess gekillt, und die
        # nächsten Tags liefen sonst in die tote Pipe (BrokenPipe, dazu ein
        # irreführendes zweites „HÄNGER (>0s)" im Log).
        try:
            daemon = _ensure_daemon(rolle)
        except ExifToolMissingError:
            return None
        data = daemon.read_binary_tag(path, tag)
        if data and len(data) > 1000:
            return data
    return None


# ── HEIC/HEIF-Backend (pillow-heif, kein exiftool nötig) ─────────────────────

def _heif_read_exif_dict(path: str) -> Optional[dict]:
    """v0.9.57 — Liest HEIC-EXIF via pillow-heif und parst mit piexif.
    Returns piexif-Dict oder None bei Fehlschlag/fehlendem Plugin."""
    if not _HEIF_AVAILABLE:
        return None
    try:
        heif = pillow_heif.read_heif(path)
        # EXIF kommt als bytes in heif.info["exif"] (mit oder ohne "Exif\x00\x00"-Prefix)
        exif_bytes = (heif.info or {}).get("exif")
        if not exif_bytes:
            return None
        # piexif erwartet keine "Exif\x00\x00"-Magic — falls vorhanden, abschneiden
        if isinstance(exif_bytes, (bytes, bytearray)) and exif_bytes[:6] == b"Exif\x00\x00":
            exif_bytes = bytes(exif_bytes[6:])
        return piexif.load(bytes(exif_bytes))
    except Exception as e:
        _log.debug("HEIF EXIF-Read fehlgeschlagen (%s): %s", path, e)
        return None


def _heif_read_datetime(path: str) -> Optional[datetime]:
    return _heif_read_datetime_and_tz(path)[0]


def _heif_read_datetime_and_tz(path: str) -> tuple[Optional[datetime], Optional[int]]:
    """22.08.2026 (Audit): gibt den Offset MIT zurück. Vorher wurde die Zeit
    hier schon auf UTC gedreht, der Aufrufer bekam aber tz=None und hielt sie
    für Kamera-Lokalzeit → iPhone-HEICs lagen um die Zeitzone daneben."""
    d = _heif_read_exif_dict(path)
    if not d:
        return None, None
    try:
        # DateTimeOriginal (36867) → ExifIFD; CreateDate (36868); ModifyDate (306) → 0th
        for ifd_key, tag in (("Exif", 36867), ("Exif", 36868), ("0th", 306)):
            v = d.get(ifd_key, {}).get(tag)
            if not v:
                continue
            if isinstance(v, bytes):
                v = v.decode("ascii", errors="ignore").rstrip("\x00").strip()
            dt = _parse_exif_datetime(v)
            if dt:
                # OffsetTime ggf. zu UTC umrechnen
                tz = None
                for ifd_key2, tz_tag in (("Exif", 36880), ("Exif", 36881), ("Exif", 36882)):
                    raw_tz = d.get(ifd_key2, {}).get(tz_tag)
                    if not raw_tz:
                        continue
                    if isinstance(raw_tz, bytes):
                        raw_tz = raw_tz.decode("ascii", errors="ignore").rstrip("\x00").strip()
                    tz = _parse_exif_tz_minutes(raw_tz)
                    if tz is not None:
                        break
                return _to_utc(dt, tz), tz
        return None, None
    except Exception as e:
        _log.debug("HEIF Datetime-Parse fehlgeschlagen (%s): %s", path, e)
        return None, None


def _heif_read_gps(path: str) -> Optional[tuple[float, float, Optional[float]]]:
    d = _heif_read_exif_dict(path)
    if not d:
        return None
    try:
        gps = d.get("GPS", {})
        if not gps:
            return None
        # piexif liefert GPS-Coords als ((deg_num,deg_den), (min_num,min_den), (sec_num,sec_den)) + Ref ('N'/'S'/'E'/'W')
        def _rat_to_deg(rats) -> float:
            d_ = rats[0][0] / rats[0][1]
            m_ = rats[1][0] / rats[1][1]
            s_ = rats[2][0] / rats[2][1]
            return d_ + m_ / 60 + s_ / 3600
        lat_rat = gps.get(2)   # GPSLatitude
        lat_ref = gps.get(1)   # 'N'/'S'
        lon_rat = gps.get(4)   # GPSLongitude
        lon_ref = gps.get(3)   # 'E'/'W'
        if not (lat_rat and lon_rat and lat_ref and lon_ref):
            return None
        lat = _rat_to_deg(lat_rat)
        lon = _rat_to_deg(lon_rat)
        if isinstance(lat_ref, bytes):
            lat_ref = lat_ref.decode("ascii", errors="ignore")
        if isinstance(lon_ref, bytes):
            lon_ref = lon_ref.decode("ascii", errors="ignore")
        if lat_ref.upper().startswith("S"):
            lat = -lat
        if lon_ref.upper().startswith("W"):
            lon = -lon
        alt = None
        alt_rat = gps.get(6)
        if alt_rat:
            alt = alt_rat[0] / alt_rat[1] if alt_rat[1] else None
            alt_ref = gps.get(5)  # 0=above, 1=below
            if alt is not None and alt_ref in (1, b"\x01"):
                alt = -alt
        return (lat, lon, alt)
    except Exception as e:
        _log.debug("HEIF GPS-Parse fehlgeschlagen (%s): %s", path, e)
        return None


def extract_heif_thumbnail(path: str, size: int = 220) -> Optional[bytes]:
    """v0.9.57 — Erzeugt ein Thumbnail-JPEG für HEIC/HEIF.
    Kein exiftool nötig — pillow-heif öffnet HEIC direkt mit Pillow."""
    if not _HEIF_AVAILABLE:
        return None
    try:
        from PIL import Image, ImageOps
        import io as _io
        img = Image.open(path)
        # 06.10.2026 (Log-Analyse Einlesen) — erst verkleinern, dann drehen: vorher drehte exif_transpose das volle
        # 12-Megapixel-Bild (wie bei JPEG schon seit 04.10.2026 umgestellt).
        img.thumbnail((size, size), Image.LANCZOS)
        img = ImageOps.exif_transpose(img)
        if img.mode != "RGB":
            img = img.convert("RGB")
        buf = _io.BytesIO()
        img.save(buf, "JPEG", quality=78)
        return buf.getvalue()
    except Exception as e:
        _log.debug("HEIF Thumbnail-Generation fehlgeschlagen (%s): %s", path, e)
        return None


# ── Öffentliche API: Backend-Routing ──────────────────────────────────────────

# ── Kamera-Modell (v0.9.164 — für den Geotagger-Kamera-Filter) ────────────────
def _camera_label(make, model) -> Optional[str]:
    """Baut ein sauberes Kamera-Label aus EXIF Make + Model. Vermeidet
    Dopplungen wie „Canon Canon EOS R5" (wenn Make schon im Model steckt)."""
    def _clean(v):
        if v is None:
            return ""
        if isinstance(v, bytes):
            v = v.decode("ascii", "ignore")
        return str(v).replace("\x00", " ").strip()
    mk, md = _clean(make), _clean(model)
    if not md and not mk:
        return None
    if md and mk and mk.split(" ")[0].lower() not in md.lower():
        return f"{mk} {md}".strip()
    return md or mk


def _piexif_read_camera(path: str) -> Optional[str]:
    try:
        ex = piexif.load(path)
    except Exception:
        return None
    z = ex.get("0th", {})
    return _camera_label(z.get(piexif.ImageIFD.Make), z.get(piexif.ImageIFD.Model))


def read_camera(path: str) -> Optional[str]:
    """Liest das Kamera-Modell (Make/Model) format-abhängig. None wenn unbekannt."""
    try:
        if is_jpeg_like(path) or is_tiff(path):
            return _piexif_read_camera(path)
        if is_heif(path):
            try:
                return _exiftool_read_meta(path).get("camera")
            except ExifToolMissingError:
                return _piexif_read_camera(path)
        if is_raw(path):
            try:
                return _exiftool_read_meta(path).get("camera")
            except ExifToolMissingError:
                return None
        if is_video(path):
            try:
                return _exiftool_read_video_meta(path).get("camera")
            except ExifToolMissingError:
                return None
        return _piexif_read_camera(path)
    except Exception:
        return None


def read_datetime(path: str) -> Optional[datetime]:
    """Liest Aufnahmezeit. Returns naive datetime (UTC wenn TZ erkannt)."""
    # v0.9.154: TIFF wird via piexif.load() gelesen (funktioniert), nur das
    # Schreiben läuft über exiftool — daher hier mit JPEG zusammen.
    if is_jpeg_like(path) or is_tiff(path):
        return _piexif_read_datetime(path)
    # v0.9.57: HEIC/HEIF — erst pillow-heif (in-process), dann exiftool-Fallback
    if is_heif(path):
        dt = _heif_read_datetime(path)
        if dt is not None:
            return dt
        try:
            return _exiftool_read_datetime(path)
        except ExifToolMissingError:
            return None
    if is_raw(path):
        return _exiftool_read_datetime(path)
    if is_video(path):
        try:
            return _exiftool_read_video_meta(path).get("datetime")
        except ExifToolMissingError:
            return None
    # Unbekannte Endung → versuche beides
    try:
        return _piexif_read_datetime(path) or _exiftool_read_datetime(path)
    except Exception:
        return None


def read_datetime_and_tz_min(path: str) -> tuple[Optional[datetime], Optional[int]]:
    """Wie read_datetime_with_tz, gibt aber den ROHEN Zeitzonen-Offset in Minuten
    zurück (statt nur True/False). tz_minutes=None → die Kamera hatte keinen
    eingebetteten Offset; das datetime ist dann die naive Kamera-Lokalzeit.
    Bei bekanntem Offset ist das datetime bereits auf UTC normiert und die
    Original-Lokalzeit ergibt sich aus `datetime + tz_minutes`.

    Single source of truth für den Typ-Dispatch — read_datetime_with_tz delegiert."""
    try:
        if is_jpeg_like(path) or is_tiff(path):
            return _piexif_dt_and_tz(path)
        if is_raw(path):
            try:
                m = _exiftool_read_meta(path)
                return m.get("datetime"), m.get("tz_minutes")
            except ExifToolMissingError:
                return None, None
        if is_video(path):
            try:
                m = _exiftool_read_video_meta(path)
                return m.get("datetime"), m.get("tz_minutes")
            except ExifToolMissingError:
                return None, None
        if is_heif(path):
            return _heif_read_datetime_and_tz(path)
    except Exception:
        return None, None
    # Unbekannte Endung
    return read_datetime(path), None


def read_datetime_with_tz(path: str) -> tuple[Optional[datetime], bool]:
    """Wie read_datetime, gibt zusätzlich zurück, OB die Kamera die Zeitzone
    selbst gespeichert hatte (OffsetTimeOriginal o.ä.).

    Rückgabe: (datetime_utc_oder_naive, tz_known).
    - tz_known=True  → datetime ist bereits auf UTC normiert.
    - tz_known=False → datetime ist die naive Kamera-Lokalzeit (hier greift die
                       manuelle Zeitzonen-Auswahl im Geotagger).

    Wird für den Geotagger gebraucht, damit eine manuell gesetzte Kamera-Zeitzone
    nur Fotos OHNE eingebetteten Offset verschiebt (sonst doppelte Korrektur)."""
    dt, tz_min = read_datetime_and_tz_min(path)
    return dt, tz_min is not None


def local_datetime_from_utc(dt: Optional[datetime], tz_minutes: Optional[int]) -> Optional[datetime]:
    """Rekonstruiert die ORIGINALE Kamera-Lokalzeit (naive Wanduhr) aus dem
    (ggf. auf UTC normierten) datetime + bekanntem TZ-Offset. Ohne Offset ist
    das datetime bereits die Lokalzeit."""
    if dt is None:
        return None
    if tz_minutes is None:
        return dt
    return dt + timedelta(minutes=tz_minutes)


def read_gps(path: str) -> Optional[tuple[float, float, Optional[float]]]:
    gps = _read_gps_raw(path)
    # v0.9.165: leere 0/0-„Null-Island"-Blöcke als „kein GPS" behandeln,
    # damit der Geotagger sie nicht fälschlich als „hat schon GPS" überspringt.
    if gps is not None and not _gps_is_meaningful(gps[0], gps[1]):
        return None
    return gps


def _read_gps_raw(path: str) -> Optional[tuple[float, float, Optional[float]]]:
    # v0.9.154: TIFF-GPS via piexif.load() lesen (siehe read_datetime).
    if is_jpeg_like(path) or is_tiff(path):
        return _piexif_read_gps(path)
    # v0.9.57: HEIC/HEIF — pillow-heif zuerst, exiftool als Fallback
    if is_heif(path):
        gps = _heif_read_gps(path)
        if gps is not None:
            return gps
        try:
            return _exiftool_read_gps(path)
        except ExifToolMissingError:
            return None
    if is_raw(path):
        try:
            return _exiftool_read_gps(path)
        except ExifToolMissingError:
            return None
    if is_video(path):
        try:
            meta = _exiftool_read_video_meta(path)
            if meta["lat"] is None or meta["lon"] is None:
                return None
            return (meta["lat"], meta["lon"], meta["alt"])
        except ExifToolMissingError:
            return None
    return None


@_merkt_schreiben
def write_gps(path: str, lat: float, lon: float,
              alt: Optional[float] = None,
              timestamp_utc: Optional[datetime] = None,
              img_direction: Optional[float] = None,
              gesichert: bool = False) -> None:
    # 14.09.2026 (Dateischutz, Marc: „immer ein Backup"): `gesichert` = der Aufrufer
    # hat vorher gesichert (Geotagger-ZIP) oder schreibt in eine eigene Kopie. Ohne →
    # DateischutzFehler, bevor piexif/exiftool die Datei anfasst.
    _ds.foto_schreiben_pruefen(path, gesichert=gesichert)
    # img_direction (v0.9.336): Kamera-Blickrichtung in Grad (0=N, true north),
    # z.B. aus dem Reisezoom-Logger (rz:hdg). Wird als GPSImgDirection +
    # GPSImgDirectionRef='T' geschrieben. None = Tag nicht anfassen.
    # v0.9.152: ausführliches Logging, um „taggen geht nicht" zu diagnostizieren.
    _log.info("write_gps: path=%s lat=%s lon=%s alt=%s ts=%s dir=%s | jpeg=%s tiff=%s heif=%s raw=%s video=%s",
              path, lat, lon, alt, timestamp_utc, img_direction,
              is_jpeg_like(path), is_tiff(path), is_heif(path), is_raw(path), is_video(path))
    if is_jpeg_like(path):
        _piexif_write_gps(path, lat, lon, alt, timestamp_utc, img_direction)
        _log.info("write_gps: piexif-Pfad fertig für %s", path)
        return
    # v0.9.154: TIFF — piexif.insert() kann KEIN TIFF (InvalidImageDataError),
    # deshalb exiftool (wie RAW). exiftool schreibt TIFF-EXIF nativ.
    if is_tiff(path):
        _exiftool_write_gps(path, lat, lon, alt, timestamp_utc, img_direction, gesichert=gesichert)
        _log.info("write_gps: tiff/exiftool-Pfad fertig für %s", path)
        return
    # v0.9.57: HEIC/HEIF — pillow-heif kann nicht schreiben, deshalb exiftool
    # (= einzige Option). Wenn exiftool fehlt, ExifToolMissingError mit Hinweis.
    if is_heif(path):
        _exiftool_write_gps(path, lat, lon, alt, timestamp_utc, img_direction, gesichert=gesichert)
        _log.info("write_gps: heif/exiftool-Pfad fertig für %s", path)
        return
    if is_raw(path):
        _exiftool_write_gps(path, lat, lon, alt, timestamp_utc, img_direction, gesichert=gesichert)
        _log.info("write_gps: raw/exiftool-Pfad fertig für %s", path)
        raw_sidecar_nachziehen(path)   # 14.10.2026 — Lightroom liest bei RAW die Begleitdatei
        return
    if is_video(path):
        _exiftool_write_gps_video(path, lat, lon, alt, timestamp_utc, img_direction, gesichert=gesichert)
        _log.info("write_gps: video/exiftool-Pfad fertig für %s", path)
        return
    # Unbekannte Endung: erstmal piexif probieren, sonst exiftool
    _log.warning("write_gps: unbekannte Endung %s — versuche piexif, sonst exiftool", path)
    try:
        _piexif_write_gps(path, lat, lon, alt, timestamp_utc, img_direction)
    except Exception as e:
        _log.warning("write_gps: piexif-Fallback fehlgeschlagen (%s) → exiftool", e)
        _exiftool_write_gps(path, lat, lon, alt, timestamp_utc, img_direction, gesichert=gesichert)


@_merkt_schreiben
def write_location(path: str, address: dict, gesichert: bool = False) -> None:
    """v0.9.337 — Schreibt die Reverse-Geocoding-Adresse als IPTC + XMP in ein Foto/Video.

    `address`: flaches Dict aus core.geocode (`street/city/state/country/country_code`).
    Immer via exiftool (schreibt IPTC/XMP auch in JPEG — piexif kann das nicht).
    Setzt sowohl die klassischen IPTC-Location-Tags (Lightroom/Photo Mechanic) als
    auch die modernen XMP-photoshop/XMP-iptcExt-Felder (Apple Fotos, Lightroom CC).
    Felder ohne Wert werden übersprungen (kein Leer-Tag). Wirft bei exiftool-Fehler.
    """
    street = (address.get("street") or "").strip()
    city = (address.get("city") or "").strip()
    state = (address.get("state") or "").strip()
    country = (address.get("country") or "").strip()
    ccode = (address.get("country_code") or "").strip()

    args: list[str] = ["-overwrite_original"]

    def _set(tag: str, value: str) -> None:
        if value:
            args.append(_zuweisung(tag, value))   # 30.11.2026 — Zeilenumbruch nie als eigenes Argument

    # Klassisch IPTC (IIM)
    _set("IPTC:City", city)
    _set("IPTC:Province-State", state)
    _set("IPTC:Country-PrimaryLocationName", country)
    _set("IPTC:Country-PrimaryLocationCode", ccode)
    _set("IPTC:Sub-location", street)
    # XMP-photoshop (Lightroom-Standard)
    _set("XMP-photoshop:City", city)
    _set("XMP-photoshop:State", state)
    _set("XMP-photoshop:Country", country)
    _set("XMP-iptcCore:CountryCode", ccode)
    _set("XMP-iptcCore:Location", street)
    # XMP-iptcExt LocationShown (modern, Apple Fotos)
    _set("XMP-iptcExt:LocationShownCity", city)
    _set("XMP-iptcExt:LocationShownProvinceState", state)
    _set("XMP-iptcExt:LocationShownCountryName", country)
    _set("XMP-iptcExt:LocationShownCountryCode", ccode)
    _set("XMP-iptcExt:LocationShownSublocation", street)

    if len(args) <= 1:
        _log.info("write_location: keine Adressfelder für %s — übersprungen", path)
        return

    _ds.foto_schreiben_pruefen(path, gesichert=gesichert)
    daemon = _ensure_write_daemon()
    args.append(path)
    _log.info("write_location: %s (%d Tags)", path, len(args) - 2)
    ok, msg = daemon.write_args(args)
    if not ok:
        raise RuntimeError(f"exiftool (location) fehlgeschlagen: {msg[:300]}")
    if is_raw(path):
        raw_sidecar_nachziehen(path)   # 14.10.2026 — Lightroom liest bei RAW die Begleitdatei


def read_location(path: str) -> dict:
    """v0.9.339 — Liest vorhandene Orts-Tags (IPTC/XMP). {} wenn keine.
    Für den „nur Fehlendes ergänzen"-Modus: hat das Foto schon eine Adresse?"""
    try:
        info = _ensure_daemon().read_tags_json(path, [
            "IPTC:City", "XMP-photoshop:City", "XMP-iptcExt:LocationShownCity",
            "IPTC:Country-PrimaryLocationName", "XMP-photoshop:Country",
            "XMP-iptcExt:LocationShownCountryName",
        ], numeric=False) or {}
    except Exception:
        return {}
    city = info.get("City") or info.get("LocationShownCity") or ""
    country = info.get("Country") or info.get("LocationShownCountryName") or ""
    return {"city": str(city).strip(), "country": str(country).strip()}


def has_location(path: str) -> bool:
    """True, wenn das Foto bereits eine Stadt ODER ein Land eingetragen hat."""
    a = read_location(path)
    return bool(a.get("city") or a.get("country"))


# v0.9.341 — Foto-Detail-EXIF für die Karten-Vorschau (Info-Tab + voller EXIF-Tab).
_PHOTO_BINARY_TAGS = {
    "ThumbnailImage", "PreviewImage", "JpgFromRaw", "OtherImage", "ThumbnailTIFF",
    "PhotoshopThumbnail", "DataDump", "RawThumbnail", "BigImage",
}


def read_photo_details(path: str) -> dict:
    """Liest umfangreiche EXIF-Daten für die Foto-Vorschau im Geotagger:
      {"key": {camera, lens, focal, focal35, iso, shutter, aperture, …},
       "all": {Tag: Wert, …}}   ← ALLE menschenlesbaren Tags, Binär/Bild rausgefiltert.
    Ein exiftool-Aufruf (human-readable), damit z.B. ExposureTime „1/200" bleibt."""
    try:
        info = _ensure_daemon().read_tags_json(path, [], numeric=False) or {}
    except Exception:
        info = {}

    def g(*names):
        for n in names:
            v = info.get(n)
            if v not in (None, "", []):
                return str(v).strip()
        return ""

    make, model = g("Make"), g("Model")
    if model and make and make.split()[0].lower() in model.lower():
        camera = model
    else:
        camera = (make + " " + model).strip()
    fnum = g("FNumber", "ApertureValue")
    aperture = ("" if not fnum else (fnum if str(fnum).lower().startswith("f") else f"f/{fnum}"))
    key = {
        "camera": camera,
        "lens": g("LensModel", "LensID", "Lens", "LensInfo", "LensType"),
        "focal": g("FocalLength"),
        "focal35": g("FocalLengthIn35mmFormat"),
        "iso": g("ISO", "ISOSpeed"),
        "shutter": g("ExposureTime", "ShutterSpeedValue", "ShutterSpeed"),
        "aperture": aperture,
        "exposure_comp": g("ExposureCompensation"),
        "flash": g("Flash"),
    }

    all_tags = {}
    for k, v in info.items():
        if k == "SourceFile" or k in _PHOTO_BINARY_TAGS:
            continue
        sv = str(v)
        low = sv.lower()
        if len(sv) > 220 or "use -b" in low or "binary data" in low:
            continue
        all_tags[k] = sv
    return {"key": key, "all": all_tags}


@_merkt_schreiben
def write_img_direction(path: str, deg: float, gesichert: bool = False) -> None:
    """v0.9.339 — Schreibt NUR die Blickrichtung (GPSImgDirection + Ref='T'),
    ohne die vorhandenen GPS-Koordinaten anzufassen. Für „nur Fehlendes ergänzen":
    Foto hat eigenes GPS, soll aber eine Richtung dazubekommen."""
    d = float(deg) % 360.0
    _ds.foto_schreiben_pruefen(path, gesichert=gesichert)
    daemon = _ensure_write_daemon()
    args = ["-overwrite_original",
            f"-GPSImgDirection={d:.2f}", "-GPSImgDirectionRef=T", path]
    ok, msg = daemon.write_args(args)
    if not ok:
        raise RuntimeError(f"exiftool (img_direction) fehlgeschlagen: {msg[:300]}")


# v0.9.343 — beliebiges EXIF-Feld direkt editieren (Geotagger-Vorschau, EXIF-Tab).
# Pseudo-/abgeleitete/Datei-Tags sind NICHT beschreibbar (von exiftool berechnet
# oder Dateisystem) → vorne abfangen, sonst meldet exiftool kryptische Fehler.
_EXIF_TAG_READONLY = frozenset({
    "ExifToolVersion", "FileName", "Directory", "FileSize", "FileModifyDate",
    "FileAccessDate", "FileInodeChangeDate", "FilePermissions", "FileType",
    "FileTypeExtension", "MIMEType", "ExifByteOrder", "ImageWidth", "ImageHeight",
    "ImageSize", "Megapixels", "EncodingProcess", "BitsPerSample",
    "ColorComponents", "YCbCrSubSampling", "IPTCDigest", "CurrentIPTCDigest",
    "ThumbnailLength", "ThumbnailOffset", "SourceFile",
})


def exif_tag_writable(tag: str) -> bool:
    """True, wenn `tag` ein editierbares EXIF-Feld ist (nicht abgeleitet/Datei-Pseudo).
    30.11.2026 — und ein gültiger Feldname: „-if“, Leerzeichen oder Zeilenumbrüche würden exiftool-Optionen."""
    return bool(tag) and tag not in _EXIF_TAG_READONLY and bool(_TAG_NAME_RE.match(tag))


@_merkt_schreiben
def write_exif_tag(path: str, tag: str, value: str, gesichert: bool = False) -> None:
    """v0.9.343 — Setzt EIN beliebiges EXIF-Feld auf `value` (leer = löschen).
    Wirft RuntimeError, wenn das Tag nicht beschreibbar ist oder exiftool meckert."""
    tag = (tag or "").strip()
    if not exif_tag_writable(tag):
        raise RuntimeError(_i18n.t_aktiv("exif.err_nicht_editierbar", "Feld „{tag}“ ist nicht editierbar (abgeleitet/Datei-Feld).").replace("{tag}", tag))
    val = "" if value is None else str(value)
    _ds.foto_schreiben_pruefen(path, gesichert=gesichert)
    daemon = _ensure_write_daemon()
    zw = _tag_zuweisungen(tag, val)   # 14.10.2026 — Beschreibung & Co. in EXIF, IPTC und XMP (siehe _TAG_ZIELE)
    iptc = any(z.removeprefix(_CSTR).lower().startswith("-iptc:") for z in zw)
    args = ["-overwrite_original"] + (["-charset", "iptc=UTF8", "-IPTC:CodedCharacterSet=UTF8"] if iptc else []) + zw + [path]
    ok, msg = daemon.write_args(args)
    if not ok:
        raise RuntimeError(f"exiftool ({tag}) fehlgeschlagen: {msg[:300]}")
    if is_raw(path):
        raw_sidecar_nachziehen(path)


# 14.10.2026 (Bugreport Lumix LX100 + Lightroom/ACDSee: „die Bildbeschreibung ist nicht sichtbar“) — ein Feld der Oberfläche
# landete nur im EXIF-Tag gleichen Namens. Lightroom und ACDSee zeigen die Bildunterschrift aber aus IPTC Caption-Abstract
# bzw. XMP dc:description (Metadata Working Group: alle drei gehören zusammen). Darum schreibt jedes dieser Felder in
# ALLE Orte, die Programme dafür lesen. Ein Tag mit Gruppe („XMP-dc:Title“) bleibt, wie er ist.
_TAG_ZIELE = {
    "imagedescription": ("EXIF:ImageDescription", "IPTC:Caption-Abstract", "XMP-dc:Description"),
    "description":      ("EXIF:ImageDescription", "IPTC:Caption-Abstract", "XMP-dc:Description"),
    "caption-abstract": ("EXIF:ImageDescription", "IPTC:Caption-Abstract", "XMP-dc:Description"),
    "title":            ("XMP-dc:Title", "IPTC:ObjectName"),
    "artist":           ("EXIF:Artist", "IPTC:By-line", "XMP-dc:Creator"),
    "creator":          ("EXIF:Artist", "IPTC:By-line", "XMP-dc:Creator"),
    "copyright":        ("EXIF:Copyright", "IPTC:CopyrightNotice", "XMP-dc:Rights"),
    "headline":         ("IPTC:Headline", "XMP-photoshop:Headline"),
    "credit":           ("IPTC:Credit", "XMP-photoshop:Credit"),
    "source":           ("IPTC:Source", "XMP-photoshop:Source"),
    "instructions":     ("IPTC:SpecialInstructions", "XMP-photoshop:Instructions"),
}
_LISTEN_ZIELE = {   # Stichwörter: Liste (Komma oder Semikolon trennt)
    "keywords": ("IPTC:Keywords", "XMP-dc:Subject"),
    "subject":  ("IPTC:Keywords", "XMP-dc:Subject"),
}


def _tag_zuweisungen(tag: str, wert: str) -> list:
    """exiftool-Zuweisungen für ein Feld der Oberfläche (siehe _TAG_ZIELE)."""
    k = tag.strip().lower()
    # 30.11.2026 — über _zuweisung: mehrzeilige Werte (Beschreibung mit Absatz) als #[CSTR], nie als zweites Argument
    if ":" in k:
        return [_zuweisung(tag, wert)]
    if k in _LISTEN_ZIELE:
        teile = [x.strip() for x in re.split(r"[;,\r\n]", wert or "") if x.strip()]
        out = []
        for z in _LISTEN_ZIELE[k]:
            out += [_zuweisung(z, x) for x in teile] if teile else [f"-{z}="]
        return out
    if k in _TAG_ZIELE:
        return [_zuweisung(z, wert) for z in _TAG_ZIELE[k]]
    return [_zuweisung(tag, wert)]


def raw_sidecar_pfad(path: str) -> str:
    """Begleitdatei im Lightroom-/Adobe-Schema: gleicher Name, Endung .xmp (P1000123.RW2 → P1000123.xmp)."""
    return os.path.splitext(path)[0] + ".xmp"


def raw_sidecar_nachziehen(path: str) -> Optional[str]:
    # dateischutz-ok: schreibt nur in eine eigene Kopie der Begleitdatei bzw. legt sie neu an; ein vorhandenes Original ersetzt _ds.ersetzen mit Sicherung
    """14.10.2026 (Bugreport Lumix + Lightroom: „GPS-Daten und Bildbeschreibung nicht sichtbar“) — Lightroom und Adobe
    Camera Raw lesen die Metadaten einer RAW-Datei aus der Begleitdatei NAME.xmp. Nach jedem Schreiben in eine RAW-Datei
    bekommt sie deshalb deren XMP und GPS (als XMP-exif) mit. Eine vorhandene Begleitdatei (z. B. mit Lightrooms
    Entwicklungseinstellungen) wird nur ergänzt — über eine Kopie, der alte Stand wird gesichert (Dateischutz).
    Fehler hier lassen das eigentliche Schreiben gelten (nur Log)."""
    if not is_raw(path):
        return None
    sc = raw_sidecar_pfad(path)
    try:
        daemon = _ensure_write_daemon()
        _ds.nutzer_ziel(sc)
        quelle = ["-tagsFromFile", path, "-xmp:all", "-xmp-exif:all<gps:all"]
        if os.path.exists(sc):
            tmp = os.path.splitext(sc)[0] + ".rz-neu.xmp"
            _ds.nutzer_ziel(tmp)
            shutil.copy2(sc, tmp)
            ok, msg = daemon.write_args(["-overwrite_original"] + quelle + [tmp])
            if not ok:
                _ds.loeschen(tmp, "xmp_sidecar", art=_ds.ART_TEMP)
                raise RuntimeError(msg[:300])
            _ds.ersetzen(tmp, sc, "xmp_sidecar")          # sichert den bisherigen Stand
        else:
            ok, msg = daemon.write_args(quelle + ["-o", sc, path])
            if not ok:
                raise RuntimeError(msg[:300])
        _log.info("raw_sidecar_nachziehen: %s", sc)
        return sc
    except Exception as e:   # noqa: BLE001
        _log.warning("raw_sidecar_nachziehen: Begleitdatei %s nicht geschrieben: %s", sc, e)
        return None


@_merkt_schreiben
def write_exif_tags(path: str, tags: dict[str, str], gesichert: bool = False) -> None:
    """v0.9.369 — Setzt MEHRERE EXIF-Felder eines Fotos in EINEM exiftool-Call.

    Warum: früher wurde pro Tag EIN eigener `-execute` an den Daemon geschickt
    (Phase C schrieb Feld für Feld). Bei RAW rewritet exiftool JEDES Mal die
    ganze Datei — bei vielen globalen Feldern × vielen Fotos wurden das Hunderte
    Rewrites, und jeder einzelne war eine potenzielle Deadlock-Fläche (Marc-
    Freeze 2026-06-30). Ein einziger Call mit allen `-Tag=Wert` schreibt die
    Datei genau EINMAL → drastisch schneller UND weniger Hänger-Risiko.

    Nicht beschreibbare Tags werden übersprungen (nicht geworfen), damit ein
    einzelnes read-only-Feld nicht den ganzen Batch kippt. Wirft RuntimeError
    nur, wenn exiftool den (bereinigten) Schreibvorgang ablehnt."""
    clean: dict[str, str] = {}
    for raw_tag, value in (tags or {}).items():
        t = (raw_tag or "").strip()
        if not t or not exif_tag_writable(t):
            continue
        clean[t] = "" if value is None else str(value)
    if not clean:
        return
    _ds.foto_schreiben_pruefen(path, gesichert=gesichert)
    zuweisungen = []
    for t, v in clean.items():
        zuweisungen += _tag_zuweisungen(t, v)
    iptc = any(z.removeprefix(_CSTR).lower().startswith("-iptc:") for z in zuweisungen)
    # IPTC in UTF-8 (sonst kommen Umlaute in Lightroom/ACDSee als Zeichensalat an)
    args = ["-overwrite_original"] + (["-charset", "iptc=UTF8", "-IPTC:CodedCharacterSet=UTF8"] if iptc else []) + zuweisungen + [path]
    # v0.9.371 — bis zu 2 Versuche: Wenn der Daemon einmal wedged (seltener
    # -stay_open-Timing-Hänger unter Last), killt der Timeout ihn und nimmt ihn
    # aus dem Cache; der zweite Versuch bekommt via _ensure_write_daemon() einen
    # frischen Prozess und geht praktisch immer durch → kein verlorenes Foto.
    last = ""
    for attempt in (1, 2):
        daemon = _ensure_write_daemon()
        ok, msg = daemon.write_args(args)
        if ok:
            if is_raw(path):
                raw_sidecar_nachziehen(path)   # 14.10.2026 — Lightroom liest bei RAW die Begleitdatei
            return
        last = msg
        if attempt == 1 and "innerhalb" in msg:   # Timeout → frischer Daemon
            _log.warning("write_exif_tags: Timeout bei %s — Retry mit frischem Daemon", path)
            continue
        break
    raise RuntimeError(f"exiftool (Batch {len(clean)} Felder) fehlgeschlagen: {last[:300]}")
