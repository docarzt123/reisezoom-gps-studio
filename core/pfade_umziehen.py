"""Foto-Pfade umbiegen, wenn das Laufwerk anders eingehängt ist (05.10.2026).

Marc (04.10.2026): „Wenn ich die Bilder auf dem MacBook indiziere — könnte man die Bibliothek dann auf den Mac mini
übertragen?" Der Bestand speichert volle Pfade. Hängt dasselbe NAS auf dem anderen Rechner unter anderem Namen
(`/Volumes/Fotos` ↔ `/Volumes/Fotos-1`, Windows `Z:\\` ↔ `Y:\\`), passt nichts mehr — Index, Ordnerbaum, Fotostopps.

  kandidaten(conn)            — fehlende Foto-Ordner, für die dieselben Dateien unter einem anderen Einhängepunkt
                                liegen (Stichprobe ≥ 80 % gefunden) → [{alt, neu, treffer, stichprobe, n_fotos}]
  vorschlag_fuer_ordner(conn, neu) — der Nutzer zeigt selbst auf den neuen Ort (30.11.2026, Nutzer mit 1:1-Kopie
                                seiner Fotos auf einer SSD): welcher fehlende Pfad entspricht diesem Ordner?
  umbiegen(conn, alt, neu, idx=None) — alle Pfade mit Präfix `alt` auf `neu` (Bestand + Inhaltsindex), eine Transaktion
                                je Datenbank; Pfade, die es unter `neu` schon gibt, bleiben unangetastet (gezählt).

Rein über sqlite3-Verbindungen und Dateisystem-Abfragen (austauschbar für Tests). Die Sicherung der Bibliothek davor
macht der Aufrufer (app.py).
"""
from __future__ import annotations

import os
import random
import re
import string
from typing import Callable, Iterable, List, Optional

STICHPROBE = 12
MIN_ANTEIL = 0.8

_TABELLEN = (                      # (Tabelle, Spalten mit Pfaden) im Bestand (library.db)
    ("fotos", ("path", "ordner")),
    ("foto_ordner", ("path",)),
    ("foto_verz", ("path",)),
    ("foto_laufwerk", ("wurzel",)),
    # 30.11.2026 — auch was der Nutzer an Fotos festgemacht hat: Favoriten, Alben, Bearbeitungen (Rezept + Verlauf)
    # und Tour-Zuordnungen von Hand. Blieben sie am alten Pfad, waren sie nach dem Umziehen unsichtbar.
    ("foto_fav", ("pfad",)),
    ("foto_album_inhalt", ("pfad",)),
    ("foto_rezept", ("pfad",)),
    ("foto_verlauf", ("pfad",)),
    ("tour_medien_korr", ("pfad",)),
)


def _tabelle_da(conn, name: str) -> bool:
    return conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone() is not None


def _wurzel_und_rest(pfad: str):
    """('/Volumes/Fotos', 'Bilder/2026') bzw. ('Z:\\', 'Bilder\\2026'); None, wenn kein Laufwerk erkennbar."""
    m = re.match(r"^(/Volumes/[^/]+)(?:/(.*))?$", pfad)
    if m:
        return m.group(1), m.group(2) or ""
    m = re.match(r"^([A-Za-z]:\\)(.*)$", pfad)
    if m:
        return m.group(1), m.group(2)
    return None


def _andere_wurzeln(wurzel: str, volumes: Optional[Iterable[str]] = None) -> List[str]:
    if wurzel.startswith("/Volumes/"):
        alle = list(volumes) if volumes is not None else (
            ["/Volumes/" + n for n in sorted(os.listdir("/Volumes"))] if os.path.isdir("/Volumes") else [])
        name = wurzel[len("/Volumes/"):]
        basis = re.sub(r"(?:-| )\d+$", "", name)
        # ähnliche Namen zuerst (Fotos-1, Fotos 2 …), danach alle anderen
        aehnlich = [v for v in alle if v != wurzel and re.sub(r"(?:-| )\d+$", "", v[len("/Volumes/"):]) == basis]
        return aehnlich + [v for v in alle if v != wurzel and v not in aehnlich]
    if re.match(r"^[A-Za-z]:\\$", wurzel):
        alle = list(volumes) if volumes is not None else [f"{b}:\\" for b in string.ascii_uppercase]
        return [v for v in alle if v.upper() != wurzel.upper()]
    return []


def kandidaten(conn, existiert: Callable[[str], bool] = os.path.exists,
               volumes: Optional[Iterable[str]] = None, zufall: Optional[random.Random] = None) -> list:
    """Fehlende Foto-Ordner mit einem gefundenen neuen Ort. Je fehlender Laufwerkswurzel höchstens ein Vorschlag."""
    if not _tabelle_da(conn, "foto_ordner") or not _tabelle_da(conn, "fotos"):
        return []
    rnd = zufall or random.Random(82)
    raus, gesehen = [], set()
    for (ordner,) in conn.execute("SELECT path FROM foto_ordner ORDER BY path").fetchall():
        if not ordner or existiert(ordner):
            continue
        wr = _wurzel_und_rest(ordner)
        if not wr or wr[0] in gesehen:
            continue
        wurzel = wr[0]
        gesehen.add(wurzel)
        if existiert(wurzel):           # Laufwerk ist da, nur der Ordner fehlt → kein Umhängen
            continue
        bed, arg = _unter("path", wurzel)
        pfade = [r[0] for r in conn.execute(f"SELECT path FROM fotos WHERE {bed} LIMIT 2000", arg).fetchall()]
        if not pfade:
            continue
        probe = rnd.sample(pfade, min(STICHPROBE, len(pfade)))
        for neu in _andere_wurzeln(wurzel, volumes):
            treffer = sum(1 for p in probe if existiert(neu + p[len(wurzel):]))
            if treffer / len(probe) >= MIN_ANTEIL:
                n = conn.execute(f"SELECT COUNT(*) FROM fotos WHERE {bed}", arg).fetchone()[0]
                raus.append({"alt": wurzel, "neu": neu, "treffer": treffer, "stichprobe": len(probe), "n_fotos": n})
                break
    return raus


def _vorfahren(pfad: str) -> List[str]:
    """Der Ordner selbst und alle darüber bis zur Laufwerkswurzel (eigene Trenner, egal auf welchem Rechner)."""
    raus, p = [], str(pfad or "")
    wr = _wurzel_und_rest(p)
    wurzel = wr[0] if wr else ("/" if p.startswith("/") else "")
    while p and p not in raus:
        raus.append(p)
        if p == wurzel:
            break
        i = max(p.rstrip("/\\").rfind("/"), p.rstrip("/\\").rfind("\\"))
        if i < 0:
            break
        oben = p[:i] if i > 0 else "/"
        if re.match(r"^[A-Za-z]:$", oben):
            oben += "\\"
        if wurzel and len(oben) < len(wurzel):
            oben = wurzel
        p = oben
    return raus


MAX_KANDIDATEN = 400   # so viele (fehlende Ordner + Vorfahren) prüft „Neuen Ort wählen“ höchstens


def vorschlag_fuer_ordner(conn, neu: str, existiert: Callable[[str], bool] = os.path.exists,
                          zufall: Optional[random.Random] = None) -> Optional[dict]:
    """Der Nutzer wählt einen Ordner, in dem eine Kopie seiner Fotos liegt. Für jeden fehlenden Foto-Ordner wird
    geprüft, ob er selbst oder einer seiner Vorfahren diesem Ordner entspricht (Stichprobe ≥ 80 % gefunden).
    Tiefster Treffer gewinnt (der gewählte Ordner = Kopie des Foto-Ordners selbst ist der Normalfall).
    → {alt, neu, treffer, stichprobe, n_fotos} oder None."""
    neu = str(neu or "").rstrip("/\\") or str(neu or "")
    if not neu or not _tabelle_da(conn, "foto_ordner") or not _tabelle_da(conn, "fotos"):
        return None
    rnd = zufall or random.Random(82)
    sep = "\\" if re.match(r"^[A-Za-z]:", neu) else "/"
    geprueft = set()
    for (ordner,) in conn.execute("SELECT path FROM foto_ordner ORDER BY length(path) DESC").fetchall():
        if not ordner or existiert(ordner):
            continue
        for alt in _vorfahren(ordner):
            if alt in geprueft:
                continue
            if len(geprueft) >= MAX_KANDIDATEN:   # 30.11.2026 — falscher Ordner gewählt: nicht minutenlang alles durchgehen
                return None
            geprueft.add(alt)
            bed, arg = _unter("path", alt)
            pfade = [r[0] for r in conn.execute(f"SELECT path FROM fotos WHERE {bed} LIMIT 2000", arg).fetchall()]
            if not pfade:
                continue
            probe = rnd.sample(pfade, min(STICHPROBE, len(pfade)))

            def unter_neu(p, alt=alt):
                rest = p[len(alt):].lstrip("/\\")
                return neu + (sep + rest.replace("\\", sep).replace("/", sep) if rest else "")
            treffer = sum(1 for p in probe if existiert(unter_neu(p)))
            if treffer / len(probe) >= MIN_ANTEIL:
                n = conn.execute(f"SELECT COUNT(*) FROM fotos WHERE {bed}", arg).fetchone()[0]
                return {"alt": alt, "neu": neu, "treffer": treffer, "stichprobe": len(probe), "n_fotos": n}
    return None


def _unter(sp: str, alt: str):
    """SQL-Bedingung „Pfad in Spalte `sp` liegt unter alt" als ganzer Pfadteil: genau alt, oder danach ein Trenner,
    oder alt endet selbst auf einem Trenner (Windows-Wurzel „Z:\") — „/Volumes/Fotos" trifft nicht „/Volumes/Fotos-1/…"."""
    l = len(alt)
    bed = (f"(substr({sp}, 1, ?) = ? AND (length({sp}) = ? OR substr({sp}, ?, 1) IN ('/', '\\')"
           f" OR substr(?, ?, 1) IN ('/', '\\')))")
    return bed, (l, alt, l, l + 1, alt, l)


def _ist_windows_pfad(p: str) -> bool:
    return bool(re.match(r"^[A-Za-z]:", p or "")) or (p or "").startswith("\\\\")


def _umbiegen_db(conn, tabellen, alt: str, neu: str, tausch=None) -> dict:
    """Präfix alt → neu in allen genannten Spalten; Primärschlüssel-Kollisionen bleiben stehen (OR IGNORE).
    `tausch` = (von, nach): Trenner im Rest des Pfads (Windows ↔ Mac). `fotos` = umgebogene Fotos (für die Meldung)."""
    l = len(alt)
    geaendert, uebrig, fotos = 0, 0, 0
    rest = f"replace(substr({{sp}}, ?), '{tausch[0]}', '{tausch[1]}')" if tausch else "substr({sp}, ?)"
    with conn:
        for tab, spalten in tabellen:
            if not _tabelle_da(conn, tab):
                continue
            for sp in spalten:
                bed, arg = _unter(sp, alt)
                cur = conn.execute(f"UPDATE OR IGNORE {tab} SET {sp} = ? || {rest.format(sp=sp)} WHERE {bed}",
                                   (neu, l + 1) + arg)
                n = max(0, cur.rowcount or 0)
                geaendert += n
                if (tab, sp) == ("fotos", "path"):
                    fotos = n
                uebrig += conn.execute(f"SELECT COUNT(*) FROM {tab} WHERE {bed}", arg).fetchone()[0]
    return {"geaendert": geaendert, "uebrig": uebrig, "fotos": fotos}


def umbiegen(conn, alt: str, neu: str, idx=None) -> dict:
    """Bestand (und optional Inhaltsindex) umhängen. Gibt die Zahlen je Datenbank zurück."""
    alt, neu = str(alt), str(neu)
    # 30.11.2026 — zwischen Windows und Mac bekommt der Rest des Pfads den Trenner von `neu`. Vorher wurde nur der
    # Anfang ersetzt („/Volumes/Kopie/Fotos\2026\IMG_1.jpg“) — kein Foto wurde gefunden, die Meldung sagte trotzdem
    # „Erfolg“. Gleiche Welt auf beiden Seiten → nichts getauscht (ein „\“ im Mac-Dateinamen bleibt).
    win_alt, win_neu = _ist_windows_pfad(alt), _ist_windows_pfad(neu)
    tausch = None if win_alt == win_neu else (("\\", "/") if win_alt else ("/", "\\"))
    trenner = "\\" if win_neu else "/"
    if not re.match(r"^[A-Za-z]:\\$", alt):            # „Z:\" bleibt, sonst ohne Trenner am Ende
        alt, neu = alt.rstrip("/\\"), neu.rstrip("/\\")
    elif not neu.endswith(("\\", "/")):                # 30.11.2026 — Wurzel „H:\" → Ordner „E:\Kopie": Trenner dazu
        neu += trenner
    r = {"bestand": _umbiegen_db(conn, _TABELLEN, alt, neu, tausch)}
    if idx is not None:
        r["index"] = _umbiegen_db(idx, (("vek", ("path",)),), alt, neu, tausch)
    return r
