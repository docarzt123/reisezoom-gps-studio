"""Foto-Pin-Loader für Animator + Tour-Map (Phase 1, v0.9.74).

Lädt eine Liste von Fotos (oder einen Ordner) und liefert für jedes Foto
mit EXIF-GPS eine kompakte Repräsentation:

    {
      "path": "/abs/path/to/IMG_4821.jpg",
      "lon": 11.521234,
      "lat": 47.123456,
      "elevation": 1842.0,        # optional
      "datetime": "2024-08-15T11:42:00",  # optional, ISO
      "thumb": "data:image/jpeg;base64,...",
    }

Fotos OHNE GPS werden still übersprungen — Caller kriegt `skipped_count`.

Thumbnails:
- 128×128 max, JPEG Q=78, base64 data-URL.
- Routing nach Format: JPEG via Pillow direkt, HEIC via pillow-heif,
  RAW via `extract_raw_preview` (eingebettetes Preview-JPEG) + Pillow-Resize.
- Disk-Cache pro Datei (path + mtime + size hash → SHA1).
  Cache-Dir: APP_SUPPORT/photo_thumb_cache/

Wird sowohl im Preview-UI (über `app.photos_load` Bridge) als auch im
Render-Backend (`core/animator.py` — auch im Standbild-Modus der Tour-Map —
über die gleichen data-URLs im HTML-Template) verwendet — gleiche Bytes,
echtes WYSIWYG.

Mirror-Hinweis: keine. Dieses Modul wird von beiden Modulen geteilt; UI
liest project.photos vom shared Project-Schema.
"""
from __future__ import annotations

import base64
import hashlib
import io
import logging
import os
from datetime import datetime
from pathlib import Path
from typing import Iterable, Optional

from . import exif as cexif

_log = logging.getLogger(__name__)

# Thumbnail-Defaults
_THUMB_MAX_PX = 128       # größte Kante; ergibt Retina-fähige Display-Größe bis ~64 CSS-px
_THUMB_JPEG_Q = 78

# Cache-Dir wird vom App-Setup gesetzt (siehe app.py / set_cache_dir).
_cache_dir: Optional[Path] = None
# 30.11.2026 (Nutzer, Bibliothek mit 455.000 Fotos auf zweitem PC): Mitgebrachte Vorschaubilder liegen im Ordner
# `_vorschau_fotos` der Bibliothek. Sie erst Datei für Datei in den Cache zu kopieren dauert bei einer Million Dateien
# Stunden — so lange blieb das Raster leer. Jetzt liest der Cache dort direkt mit (nur lesen, geschrieben wird nie).
_zusatz_dirs: list = []


def set_zusatz_cache(dirs) -> None:
    """Weitere Ordner, in denen fertige Vorschaubilder liegen (nur lesen). Leere Liste = keine."""
    global _zusatz_dirs
    _zusatz_dirs = [Path(d) for d in (dirs or []) if d]


def _cache_pfad(name: str) -> Optional[Path]:
    """Datei `name` im Cache, sonst in den mitgebrachten Ordnern; None, wenn nirgends."""
    for d in ([_cache_dir] if _cache_dir is not None else []) + list(_zusatz_dirs):
        f = d / name
        try:
            if f.is_file():
                return f
        except OSError:
            continue
    return None


def set_cache_dir(path: Path) -> None:
    """Vom App-Setup gerufen; legt fest wo Thumbs zwischengespeichert werden.
    Wenn None gesetzt: kein Disk-Cache, jeder Aufruf rechnet neu."""
    global _cache_dir
    _cache_dir = path
    if _cache_dir is not None:
        try:
            _cache_dir.mkdir(parents=True, exist_ok=True)
        except Exception as e:
            _log.warning("photo-thumb-cache nicht anlegbar: %s", e)
            _cache_dir = None


# ── Hilfen ───────────────────────────────────────────────────────────────────


def _file_fingerprint(path: str) -> Optional[str]:
    """SHA1 aus (abs path, mtime ns, size). Robust gegen Dateinamens-Reuse."""
    try:
        st = os.stat(path)
    except OSError:
        return None
    return fingerprint_aus(path, st.st_mtime_ns, st.st_size)


def fingerprint_aus(path: str, mtime_ns: int, size: int) -> str:
    """Derselbe Schlüssel, aber aus übergebenen Werten.

    Gebraucht, wenn die Datei gerade NICHT erreichbar ist: der Fotobestand
    merkt sich den Fingerabdruck in der Bibliothek, damit die Vorschaubilder
    auch ohne NAS aus dem Cache kommen (Marc, 12.09.2026: „was passiert, wenn
    ich unterwegs bin und keinen zugriff habe").
    """
    h = hashlib.sha1()
    h.update(os.path.abspath(path).encode("utf-8"))
    h.update(str(int(mtime_ns)).encode("ascii"))
    h.update(str(int(size)).encode("ascii"))
    return h.hexdigest()


# Ersatzquelle für den Fingerabdruck, wenn die Datei nicht erreichbar ist.
# Wird von app.py auf den Fotobestand gesetzt; nimmt einen Pfad, gibt einen
# Fingerabdruck oder None.
_fp_ersatz = None


def set_fingerprint_ersatz(fn) -> None:
    global _fp_ersatz
    _fp_ersatz = fn


def fingerprint_datei(path: str) -> Optional[str]:
    """Öffentlich: der Fingerabdruck aus der Datei selbst (ein `stat`)."""
    return _file_fingerprint(path)


def _fingerprint(path: str, fp: Optional[str] = None,
                 ohne_stat: bool = False) -> Optional[str]:
    """Fingerabdruck: übergeben schlägt Datei schlägt Gedächtnis."""
    if fp:
        return fp
    if ohne_stat:
        # Ein `stat` auf einem Netzlaufwerk kostet ~35 ms. Mal 240 Kacheln sind
        # das 8 Sekunden, bevor überhaupt etwas zu sehen ist (gemessen am
        # 12.09.2026 auf Marcs NAS). Wer sofort antworten muss, verzichtet.
        return None
    eigen = _file_fingerprint(path)
    if eigen:
        return eigen
    if _fp_ersatz is not None:
        try:
            return _fp_ersatz(path) or None
        except Exception as e:
            _log.debug("fingerprint-ersatz fehlgeschlagen (%s): %s", path, e)
    return None


def _cache_get(fp: str) -> Optional[bytes]:
    if not fp:
        return None
    p = _cache_pfad(f"{fp}.jpg")
    try:
        return p.read_bytes() if p is not None else None
    except OSError:
        return None


def vorschau_datei(path: str, max_px: int, fp: Optional[str] = None) -> Optional[str]:
    """21.10.2026 (Lupe: „alles vorladen, was man sieht“) — Vorschau in `max_px` erzeugen bzw. aus dem Platten-Cache und
    den PFAD der Cache-Datei liefern (die Lupe lädt sie über den Medien-Server mit fester Adresse statt als base64)."""
    if not thumb_gecacht(path, max_px, fp):
        return None
    schl = _fingerprint(path, fp)
    if not schl:
        return None
    f = _cache_pfad(f"{schl}@{int(max_px)}.jpg")
    return str(f) if f is not None else None


def cache_datei_schreiben(schluessel: str, data: bytes) -> Optional[str]:
    """Bytes unter `schluessel` in den Platten-Cache legen und den Pfad liefern (z. B. bearbeitete Großansicht)."""
    _cache_put(schluessel, data)
    if _cache_dir is None:
        return None
    f = _cache_dir / f"{schluessel}.jpg"
    return str(f) if f.is_file() else None


def cache_datei(schluessel: str) -> Optional[str]:
    if not schluessel:
        return None
    f = _cache_pfad(f"{schluessel}.jpg")
    return str(f) if f is not None else None


def _cache_put(fp: str, data: bytes) -> None:
    if _cache_dir is None or not fp or not data:
        return
    try:
        (_cache_dir / f"{fp}.jpg").write_bytes(data)
    except OSError as e:
        _log.debug("photo-thumb-cache-write fehlgeschlagen: %s", e)


def _pil_thumb_from_bytes(data: bytes, max_px: int = _THUMB_MAX_PX) -> Optional[bytes]:
    """Lädt JPEG/PNG-Bytes mit Pillow, dreht via EXIF, resized, returns JPEG."""
    try:
        from PIL import Image, ImageOps
        img = Image.open(io.BytesIO(data))
        try:
            img.draft("RGB", (max_px, max_px))      # s. _pil_thumb_from_file (04.10.2026)
        except Exception:  # noqa: BLE001
            pass
        img.thumbnail((max_px, max_px), Image.LANCZOS)
        img = ImageOps.exif_transpose(img)
        if img.mode != "RGB":
            img = img.convert("RGB")
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=_THUMB_JPEG_Q)
        return buf.getvalue()
    except Exception as e:
        _log.debug("PIL-Thumb-Resize fehlgeschlagen: %s", e)
        return None


def _pil_thumb_from_file(path: str, max_px: int = _THUMB_MAX_PX) -> Optional[bytes]:
    try:
        from PIL import Image, ImageOps
        img = Image.open(path)
        # 04.10.2026 (Marc: „225 h … das lässt sich nicht beschleunigen?") — JPEG gleich verkleinert dekodieren
        # (draft: 1/2…1/8 der Auflösung, mindestens max_px) statt alle 24 Megapixel, und erst NACH dem Verkleinern
        # drehen: vorher drehte exif_transpose das volle Bild. Beides zusammen spart den Großteil der Rechenzeit.
        try:
            img.draft("RGB", (max_px, max_px))
        except Exception:  # noqa: BLE001 — nicht jedes Format kann das
            pass
        img.thumbnail((max_px, max_px), Image.LANCZOS)
        img = ImageOps.exif_transpose(img)
        if img.mode != "RGB":
            img = img.convert("RGB")
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=_THUMB_JPEG_Q)
        return buf.getvalue()
    except Exception as e:
        _log.debug("PIL-Thumb-Open fehlgeschlagen (%s): %s", path, e)
        return None


def _make_thumbnail_bytes(path: str) -> Optional[bytes]:
    """Erzeugt 128×128-JPEG für JPEG/HEIC/RAW. None wenn Format ungeeignet
    oder Decode-Fehler."""
    if cexif.is_jpeg_like(path):
        return _pil_thumb_from_file(path)
    if cexif.is_heif(path):
        # extract_heif_thumbnail liefert bereits ein JPEG (bis 220 px)
        data = cexif.extract_heif_thumbnail(path, size=_THUMB_MAX_PX)
        return data
    if cexif.is_raw(path):
        preview = cexif.extract_raw_preview(path)
        if preview is None:
            return None
        # Preview ist oft groß (1-4 MP) → auf Thumb-Größe schrumpfen
        return _pil_thumb_from_bytes(preview)
    # Videos werden hier nicht unterstützt — Phase 1 ist Foto-only
    if cexif.is_video(path):
        return None
    # v0.9.199 — TIFF/PNG/BMP/WebP/GIF u.ä.: direkt via PIL. Wichtig für TIFFs
    # (auch 16-bit), die exiftool/Finder GPS zeigen, aber vorher beim Thumb
    # durchfielen → Import meldete fälschlich „kein GPS". _pil_thumb_from_file
    # konvertiert nach RGB (JPEG-tauglich).
    return _pil_thumb_from_file(path)


def _to_data_url(jpeg_bytes: Optional[bytes]) -> Optional[str]:
    if not jpeg_bytes:
        return None
    b64 = base64.b64encode(jpeg_bytes).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def thumbnail_data_url(path: str, max_px: int = 600) -> Optional[str]:
    """v0.9.189 — Öffentlicher Thumbnail→data-URL-Helper für „Schilder mit Bild".
    Höhere Auflösung als die Foto-Pin-Thumbs (Foto-Karten werden größer gezeigt).
    Unterstützt JPEG/PNG/WebP/GIF/BMP/TIFF (PIL), HEIC/HEIF, RAW (eingebettetes Preview)."""
    try:
        data = None
        if cexif.is_heif(path):
            data = cexif.extract_heif_thumbnail(path, size=max_px)
        elif cexif.is_raw(path):
            prev = cexif.extract_raw_preview(path)
            data = _pil_thumb_from_bytes(prev, max_px) if prev else None
        else:
            data = _pil_thumb_from_file(path, max_px)
        return mit_rezept(path, _to_data_url(data))
    except Exception:
        return None


# ── Vorschaubilder für den Foto-Bestand (12.09.2026) ─────────────
#
# Der Bestand braucht dieselben Bilder wie die Foto-Pins, nur größer und auch
# für Videos. Deshalb EIN Platten-Cache für alle, die Größe steckt im Schlüssel.
# Marc dazu („warum 2 größen?"): der Scan erzeugt nur die kleine, die große
# entsteht beim ersten Ansehen — also effektiv eine Größe im Durchlauf.
THUMB_RASTER_PX = 220     # Raster im Archiv (Retina-fähig bis ~110 CSS-px)
THUMB_GROSS_PX = 600      # große Vorschau, erst auf Abruf


def _thumb_bytes_fuer(path: str, max_px: int) -> Optional[bytes]:
    """Vorschaubild in beliebiger Größe — Foto ODER Video, ohne Cache."""
    try:
        if cexif.is_video(path):
            data = (cexif.extract_video_embedded_thumbnail(path)
                    or cexif.extract_quicklook_thumbnail(path, size=max_px)
                    or cexif.extract_video_thumbnail(path))
            return _pil_thumb_from_bytes(data, max_px) if data else None
        if cexif.is_heif(path):
            return cexif.extract_heif_thumbnail(path, size=max_px)
        if cexif.is_raw(path):
            prev = cexif.extract_raw_preview(path)
            return _pil_thumb_from_bytes(prev, max_px) if prev else None
        return _pil_thumb_from_file(path, max_px)
    except Exception as e:
        _log.debug("thumb (%s, %s px) fehlgeschlagen: %s", path, max_px, e)
        return None


def thumb_gecacht(path: str, max_px: int = THUMB_RASTER_PX,
                  fp: Optional[str] = None, nur_cache: bool = False) -> Optional[bytes]:
    """Vorschaubild aus dem Platten-Cache, sonst erzeugen und hineinlegen.

    `fp` ist der gemerkte Fingerabdruck aus dem Fotobestand. Damit findet der
    Cache seine Bilder auch dann, wenn das Laufwerk gerade nicht da ist.
    """
    schluessel = _fingerprint(path, fp, ohne_stat=nur_cache)
    schluessel = f"{schluessel}@{int(max_px)}" if schluessel else ""
    if schluessel:
        da = _cache_get(schluessel)
        if da:
            return da
    if nur_cache:
        # Der Aufrufer will sofort antworten (eine Bildschirmseite im Raster):
        # ein Vorschaubild ERZEUGEN dauert bei Videos Sekunden, und 240 davon
        # sind Minuten, in denen die Oberfläche schweigt. Fehlende werden
        # hinterher in Häppchen nachgeholt.
        return None
    if not os.path.isfile(path):
        return None            # nichts im Cache und die Datei ist weg
    data = _thumb_bytes_fuer(path, int(max_px))
    if data and schluessel:
        _cache_put(schluessel, data)
    return data


# ── Schnellbild (06.10.2026, Marc: „B ja auch so") ─────────────────────────────────────────────────────────────────
# Beim Einlesen (Schritt 3) wurde jedes Foto komplett übers NAS gelesen, um ein 220-px-Bild zu bauen — 2–6 MB je
# Foto, bei ~25 MB/s Netz etwa 5 Bilder/s, für 350.000 Fotos ~17 h. Jedes JPEG trägt aber im EXIF-Block (immer in den
# ersten 64 KB) ein kleines Vorschaubild (meist 160×120). Das reicht fürs Raster; scharf wird es beim Ansehen
# (fotos_schaerfen). Spart rund 98 % der Daten.
SCHNELL_MIN_PX = 120      # kleinere eingebettete Bilder sind zu grob → wie bisher die ganze Datei lesen
_DREHUNG = {2: ("FLIP_LEFT_RIGHT",), 3: ("ROTATE_180",), 4: ("FLIP_TOP_BOTTOM",), 5: ("TRANSPOSE",),
            6: ("ROTATE_270",), 7: ("TRANSVERSE",), 8: ("ROTATE_90",)}


def _exif_app1(kopf: bytes) -> Optional[bytes]:
    """Den EXIF-Block (APP1 „Exif\0\0…") aus dem Anfang einer JPEG-Datei — ohne den Rest zu brauchen."""
    if not kopf.startswith(b"\xff\xd8"):
        return None
    i, n = 2, len(kopf)
    while i + 4 <= n and kopf[i] == 0xFF:
        marke = kopf[i + 1]
        if marke in (0xD9, 0xDA):          # Bildende / Bilddaten: kein EXIF mehr davor
            return None
        laenge = int.from_bytes(kopf[i + 2:i + 4], "big")
        if marke == 0xE1 and kopf[i + 4:i + 10] == b"Exif\x00\x00":
            return kopf[i + 4:i + 2 + laenge] if i + 2 + laenge <= n else None
        i += 2 + laenge
    return None


def _schwarze_balken_weg(img):
    """Manche Kameras setzen das 3:2-Bild mit schwarzen Balken in ein 4:3-Vorschaubild — die Balken abschneiden."""
    try:
        g = img.convert("L")
        w, h = g.size
        px = g.load()
        dunkel = lambda y: sum(px[x, y] for x in range(0, w, max(1, w // 16))) / len(range(0, w, max(1, w // 16))) < 10  # noqa: E731
        o, u = 0, h - 1
        while o < h // 4 and dunkel(o):
            o += 1
        while u > h - h // 4 and dunkel(u):
            u -= 1
        if o >= 2 and (h - 1 - u) >= 2:
            return img.crop((0, o, w, u + 1))
    except Exception:  # noqa: BLE001
        pass
    return img


def schnellbild_aus_kopf(kopf: bytes, max_px: int = THUMB_RASTER_PX) -> Optional[bytes]:
    """Eingebettetes EXIF-Vorschaubild aus den ersten 64 KB einer JPEG-Datei, richtig gedreht, als JPEG — oder None
    (kein/zu kleines Vorschaubild, kein JPEG)."""
    try:
        app1 = _exif_app1(kopf or b"")
        if not app1:
            return None
        import piexif
        from PIL import Image
        d = piexif.load(app1)
        roh = d.get("thumbnail")
        if not roh:
            return None
        img = Image.open(io.BytesIO(roh))
        img.load()
        if max(img.size) < SCHNELL_MIN_PX:
            return None
        img = _schwarze_balken_weg(img)
        dreh = (d.get("0th") or {}).get(piexif.ImageIFD.Orientation, 1)
        for op in _DREHUNG.get(int(dreh or 1), ()):
            img = img.transpose(getattr(Image.Transpose, op))
        if max(img.size) > max_px:
            img.thumbnail((max_px, max_px), Image.LANCZOS)
        if img.mode != "RGB":
            img = img.convert("RGB")
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=_THUMB_JPEG_Q)
        return buf.getvalue()
    except Exception as e:  # noqa: BLE001
        _log.debug("Schnellbild fehlgeschlagen: %s", e)
        return None


def thumb_ablegen(path: str, max_px: int, fp: Optional[str], data: bytes) -> bool:
    """Ein fertiges Vorschaubild unter dem Schlüssel ablegen, unter dem `thumb_gecacht` es sucht (überschreibt)."""
    schluessel = _fingerprint(path, fp)
    if not schluessel or not data:
        return False
    _cache_put(f"{schluessel}@{int(max_px)}", data)
    return True


def thumb_neu(path: str, max_px: int = THUMB_RASTER_PX, fp: Optional[str] = None) -> Optional[bytes]:
    """Vorschaubild aus der ganzen Datei neu bauen und das alte (z. B. ein Schnellbild) ersetzen."""
    if not os.path.isfile(path):
        return None
    data = _thumb_bytes_fuer(path, int(max_px))
    if data:
        thumb_ablegen(path, max_px, fp, data)
    return data


# ── Vorrat für die Inhaltssuche (06.10.2026, Marc: „A einverstanden") ───────────────────────────────────────────────
# Mit eingeschalteter Inhaltssuche las das Einlesen jedes Foto ganz (Rasterbild), danach las die Inhaltssuche es ein
# ZWEITES Mal übers NAS (600er-Bild) — bei 370.000 Fotos noch einmal ~15 h. Jetzt baut Schritt 3 aus EINEM Dekodieren
# beide Größen; die 600er wandern in einen kleinen Vorrat, den die Inhaltssuche abarbeitet und leert. Gedeckelt
# (VORRAT_MAX), damit kein 12-GB-Speicher entsteht (Q9: die 600er werden nicht dauerhaft aufgehoben).
VORRAT_MAX = 6000
QUELLE_PX = 600


def _vorrat_dir() -> Optional[Path]:
    if _cache_dir is None:
        return None
    d = _cache_dir / "inhalt_vorrat"
    try:
        d.mkdir(exist_ok=True)
    except OSError:
        return None
    return d


def _vorrat_name(path: str) -> str:
    return hashlib.sha1(str(path).encode("utf-8", "surrogatepass")).hexdigest()[:24]


def vorrat_anzahl() -> int:
    d = _vorrat_dir()
    try:
        return sum(1 for e in os.scandir(d) if e.name.endswith(".jpg")) if d else 0
    except OSError:
        return 0


def vorrat_ablegen(path: str, data: bytes) -> bool:
    d = _vorrat_dir()
    if not d or not data:
        return False
    n = _vorrat_name(path)
    try:
        (d / f"{n}.txt").write_text(str(path), encoding="utf-8")
        (d / f"{n}.jpg").write_bytes(data)
        return True
    except OSError:
        return False


def vorrat_holen(path: str) -> Optional[bytes]:
    d = _vorrat_dir()
    if not d:
        return None
    try:
        p = d / f"{_vorrat_name(path)}.jpg"
        return p.read_bytes() if p.is_file() else None
    except OSError:
        return None


def vorrat_weg(path: str) -> None:
    d = _vorrat_dir()
    if not d:
        return
    n = _vorrat_name(path)
    from . import dateischutz as _ds
    for endung in (".jpg", ".txt"):
        try:
            _ds.loeschen(d / f"{n}{endung}", "inhalt_vorrat", art=_ds.ART_CACHE)
        except Exception:  # noqa: BLE001
            pass


def vorrat_leeren() -> int:
    """Den ganzen Vorrat wegräumen (Inhaltssuche aus/gelöscht). Rückgabe: freigegebene Bytes."""
    d = _vorrat_dir()
    frei = 0
    if not d:
        return 0
    try:
        from . import dateischutz as _ds
        for e in os.scandir(d):
            try:
                g = e.stat().st_size
                _ds.loeschen(e.path, "inhalt_vorrat_leeren", art=_ds.ART_CACHE)
                frei += g
            except Exception:  # noqa: BLE001
                pass
    except OSError:
        pass
    return frei


def vorrat_pfade(limit: int = 0) -> list:
    """Die Pfade, deren 600er im Vorrat liegen (für die Inhaltssuche während des Einlesens)."""
    d = _vorrat_dir()
    raus = []
    if not d:
        return raus
    try:
        for e in os.scandir(d):
            if e.name.endswith(".txt") and os.path.exists(e.path[:-4] + ".jpg"):
                try:
                    raus.append(Path(e.path).read_text(encoding="utf-8"))
                except OSError:
                    continue
                if limit and len(raus) >= limit:
                    break
    except OSError:
        pass
    return raus


def thumb_und_quelle(path: str, fp: Optional[str], raster_px: int = THUMB_RASTER_PX,
                     quelle_px: int = QUELLE_PX) -> tuple:
    """EIN Dekodieren → (Rasterbild-Bytes, 600er-Bytes). Das Rasterbild liegt danach im Vorschau-Speicher. Für JPEG
    (draft) und PNG/TIFF über Pillow; HEIC/RAW/Videos liefern nur das Rasterbild (600er holt die Suche später)."""
    if cexif.is_video(path) or cexif.is_heif(path) or cexif.is_raw(path):
        return thumb_gecacht(path, raster_px, fp), None
    try:
        from PIL import Image, ImageOps
        img = Image.open(path)
        try:
            img.draft("RGB", (quelle_px, quelle_px))
        except Exception:  # noqa: BLE001
            pass
        img.thumbnail((quelle_px, quelle_px), Image.LANCZOS)
        img = ImageOps.exif_transpose(img)
        if img.mode != "RGB":
            img = img.convert("RGB")
        b6 = io.BytesIO()
        img.save(b6, "JPEG", quality=85)
        klein = img.copy()
        klein.thumbnail((raster_px, raster_px), Image.LANCZOS)
        b2 = io.BytesIO()
        klein.save(b2, "JPEG", quality=_THUMB_JPEG_Q)
        thumb_ablegen(path, raster_px, fp, b2.getvalue())
        return b2.getvalue(), b6.getvalue()
    except Exception as e:  # noqa: BLE001
        _log.debug("thumb_und_quelle (%s): %s", path, e)
        return thumb_gecacht(path, raster_px, fp), None


def thumb_data_url_gecacht(path: str, max_px: int = THUMB_RASTER_PX,
                           fp: Optional[str] = None,
                           nur_cache: bool = False) -> Optional[str]:
    """Wie `thumb_gecacht`, aber gleich als data-URL für die Oberfläche."""
    return _to_data_url(thumb_gecacht(path, max_px, fp, nur_cache))


# 09.10.2026 — Bearbeitung (Rezept aus der Bibliothek) auch auf den Nebenwegen; setzt app.py (sonst unverändert)
BEARBEITET_URL = None    # Callable[[pfad, data_url], data_url]
HAT_REZEPT = None        # Callable[[pfad], bool]


def mit_rezept(path: str, url: Optional[str]) -> Optional[str]:
    """data-URL mit der Bearbeitung des Fotos (falls es eine gibt)."""
    if not url or not BEARBEITET_URL:
        return url
    try:
        return BEARBEITET_URL(path, url)
    except Exception:  # noqa: BLE001
        return url


def hat_rezept(path: str) -> bool:
    try:
        return bool(HAT_REZEPT and HAT_REZEPT(path))
    except Exception:  # noqa: BLE001
        return False


def _get_thumbnail_data_url(path: str) -> Optional[str]:
    """Cache-aware Wrapper. Liefert data-URL oder None (mit Bearbeitung, falls vorhanden)."""
    return mit_rezept(path, _get_thumbnail_data_url_roh(path))


def _get_thumbnail_data_url_roh(path: str) -> Optional[str]:
    """Cache-aware Wrapper. Liefert data-URL oder None."""
    fp = _fingerprint(path)
    if fp:
        cached = _cache_get(fp)
        if cached:
            return _to_data_url(cached)
    if not os.path.isfile(path):
        return None
    data = _make_thumbnail_bytes(path)
    if data is None:
        return None
    if fp:
        _cache_put(fp, data)
    return _to_data_url(data)


# ── Öffentliche API ──────────────────────────────────────────────────────────


def expand_paths(paths_or_folder) -> list[str]:
    """Akzeptiert: Liste von Dateien, ein Ordner-String, oder Mix.
    Returns sortierte Liste absoluter Datei-Pfade die wie Fotos aussehen.
    Rekursion bei Ordnern: nicht-rekursiv (Phase 1)."""
    if isinstance(paths_or_folder, str):
        paths_or_folder = [paths_or_folder]
    out: list[str] = []
    for p in (paths_or_folder or []):
        if not p:
            continue
        ap = Path(os.path.abspath(p))
        if ap.is_dir():
            for child in sorted(ap.iterdir()):
                if child.is_file() and cexif.is_photo(str(child)):
                    out.append(str(child))
        elif ap.is_file() and cexif.is_photo(str(ap)):
            out.append(str(ap))
    # 07.12.2026 — jede Datei nur einmal (Ordner + eine Datei daraus, dieselbe Datei zweimal, andere Schreibweise auf
    # einem Dateisystem ohne Groß/Klein): sonst wurden „Fotos ohne Ort“ doppelt als Schild angelegt.
    gesehen: set[str] = set()
    einmal: list[str] = []
    for f in out:
        k = os.path.normcase(os.path.normpath(f)).lower()
        if k in gesehen:
            continue
        gesehen.add(k)
        einmal.append(f)
    return einmal


def load_photos_with_gps(paths_or_folder,
                         existing_paths: Optional[Iterable[str]] = None,
                         positionen: Optional[dict] = None,
                         ) -> dict:
    """Hauptfunktion. Lädt eine Auswahl von Fotos / Ordner und gibt nur
    die mit GPS-Koordinaten zurück.

    Args:
        paths_or_folder: Datei-Liste, Ordner, oder Mix.
        existing_paths: bereits geladene Pfade — werden NICHT übersprungen,
            aber Caller kann später dedupen. (Defensiv: kein Skip hier,
            sonst User-Verwirrung warum Foto fehlt.)
        positionen: 26.10.2026 — {Pfad: (lat, lon, ele)} für Dateien ohne eigenes GPS (Geotagger: Zuordnung über die
            Zeit oder von Hand gesetzt). Eigenes GPS in der Datei hat Vorrang.

    Returns:
        {
          "photos": [{"path", "lon", "lat", "elevation", "datetime", "thumb"}, ...],
          "skipped_count": int,           # ohne GPS
          "ohne_gps": [path, ...],        # 07.10.2026 — dieselben als Pfade (höchstens 2000)
          "failed_count": int,            # Thumb-Erzeugung fehlgeschlagen
          "total": int,                   # alle versuchten
        }
    """
    paths = expand_paths(paths_or_folder)
    photos = []
    ohne_gps: list = []
    skipped = 0
    failed = 0

    for path in paths:
        gps = None
        try:
            gps = cexif.read_gps(path)
        except cexif.ExifToolMissingError:
            # RAW/Video ohne exiftool — geht nicht, aber kein Crash
            gps = None
        except Exception as e:
            _log.debug("read_gps fehlgeschlagen für %s: %s", path, e)
            gps = None

        if gps is None and positionen and path in positionen:
            gps = positionen[path]
        if gps is None:
            skipped += 1
            if len(ohne_gps) < 2000:   # 07.10.2026 (Web-Version): der Animator fragt, ob er sie auf die Strecke legt
                ohne_gps.append(path)
            continue

        lat, lon, ele = gps
        thumb_url = _get_thumbnail_data_url(path)
        if thumb_url is None:
            failed += 1
            continue

        dt = None
        try:
            dt_obj = cexif.read_datetime(path)
            if isinstance(dt_obj, datetime):
                dt = dt_obj.isoformat()
        except Exception:
            dt = None

        photos.append({
            "path": path,
            "lon": float(lon),
            "lat": float(lat),
            "elevation": float(ele) if ele is not None else None,
            "datetime": dt,
            "thumb": thumb_url,
        })

    _log.info("load_photos_with_gps: total=%d, mit_gps=%d, skipped=%d, failed=%d",
              len(paths), len(photos), skipped, failed)

    return {
        "photos": photos,
        "skipped_count": skipped,
        "ohne_gps": ohne_gps,             # Pfade der übersprungenen (ohne GPS)
        "failed_count": failed,
        "total": len(paths),
    }


def compute_track_anchors(photos: list, coords: list) -> None:
    """v0.9.79 (Phase 2) — Mutiert die photo-dicts in-place: setzt
    `photo["track_anchor"]` (0..1) = nearest-track-point-Index ÷ (n-1).

    Animator-Render nutzt das im HTML-Template als Mapbox-Filter:
        ["<=", ["get", "track_anchor"], current_marker_anchor]
    → Foto-Pin erscheint erst wenn Track-Marker an dieser Stelle vorbeikommt.

    Tour-Map ruft die Funktion NICHT auf — Tour-Map zeigt alle Fotos
    permanent (Phase-1-Verhalten).

    Distanz: Euklidisch auf lon/lat. Für Distanzen unter ~50 km ausreichend
    genau (Foto→nächster Track-Punkt ist typischerweise im m-Bereich).
    Mirrors JS `PhotoPins.computeTrackAnchors`.
    """
    if not photos or not coords or len(coords) < 2:
        for p in (photos or []):
            if isinstance(p, dict):
                p["track_anchor"] = 0.0
        return
    n = len(coords)
    for p in photos:
        if not isinstance(p, dict):
            continue
        lon = p.get("lon")
        lat = p.get("lat")
        if lon is None or lat is None:
            p["track_anchor"] = 0.0
            continue
        lon = float(lon)
        lat = float(lat)
        best_idx = 0
        best_sq = float("inf")
        for i, c in enumerate(coords):
            dlon = c[0] - lon
            dlat = c[1] - lat
            d = dlon * dlon + dlat * dlat
            if d < best_sq:
                best_sq = d
                best_idx = i
        p["track_anchor"] = best_idx / (n - 1)


def refresh_thumbs_only(paths: Iterable[str]) -> dict:
    """Hilfs-Funktion: für eine bereits bekannte Pfad-Liste nur die Thumbs
    + GPS frisch holen. Nutzbar nach Projekt-Reload — die persistierten
    `path/lon/lat`-Tupel müssen mit neuen `thumb`-URLs angereichert werden,
    weil base64 wir nicht persistieren (zu groß für settings.json).

    Returns dict wie load_photos_with_gps."""
    return load_photos_with_gps(list(paths))
