"""
Geotagging-Logik: matched EXIF-Datetimes auf GPX-Trackpunkte (mit Zeitversatz).
"""
from __future__ import annotations

from core import i18n as _i18n  # 29.09.2026 — Meldungen in der App-Sprache
from bisect import bisect_left
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from math import radians, sin, cos, sqrt, atan2
from typing import List, Optional

from .gpx import TrackPoint


@dataclass
class PhotoMatch:
    path: str
    photo_time_local: Optional[datetime]  # naive lokalzeit aus EXIF (None falls fehlt)
    matched_time_utc: Optional[datetime]  # nach Offset auf UTC umgerechnet
    lat: Optional[float]
    lon: Optional[float]
    alt: Optional[float]
    track_index: Optional[int]  # Index in der Trackpunkt-Liste
    time_delta_s: Optional[float]  # Abstand zum nächsten Trackpunkt in Sekunden
    in_range: bool  # liegt innerhalb des Track-Zeitfensters?
    # ── Wie verlässlich ist diese Position? (v0.9.499) ─────────────────────
    # Fällt ein Foto in eine Aufzeichnungslücke, bekommt es trotzdem den
    # nächstgelegenen Punkt — und das ist meistens richtig: Wer ins Wirtshaus
    # geht, verliert drinnen den Empfang, und der letzte Punkt liegt am
    # Eingang. Genau dort war das Foto ja auch.
    #
    # Falsch wird es, wenn während der Lücke WEITERGEGANGEN wurde: Uhr mit
    # leerem Akku aus, zwei Stunden weiter, Uhr wieder an — oder Aufzeichnung
    # pausiert und mit der Seilbahn hoch. Dann liegt der zugeordnete Punkt
    # kilometerweit weg, und das Foto galt bisher trotzdem als sauber verortet.
    #
    # Unterschieden wird das nicht über die DAUER der Lücke, sondern über die
    # STRECKE zwischen dem Punkt davor und dem danach: Wirtshaus = fast null,
    # auch nach zwei Stunden. Seilbahn = Kilometer, auch nach zehn Minuten.
    unsicher: bool = False          # Position stammt aus einer Lücke mit Bewegung
    gap_seconds: float = 0.0        # Dauer der Lücke, in der das Foto liegt
    gap_meters: float = 0.0         # Luftlinie über diese Lücke hinweg


# Ab wann eine Zeitspanne zwischen zwei Punkten überhaupt als „Lücke" gilt.
# Ein Aufzeichnungstakt liegt bei 1–10 Sekunden; eine Minute Abstand ist schon
# ungewöhnlich. Darunter lohnt das Nachrechnen nicht.
GAP_MIN_SECONDS = 60.0

# Wie weit man sich in der Lücke bewegt haben darf, damit die Zuordnung noch
# als sicher gilt. 150 m sind ein Wirtshaus, ein Parkplatz, eine Gipfelrast —
# alles, wo man stehen bleibt und dort wieder herauskommt, wo man hineinging.
# Wer weiter kommt, war unterwegs — dann ist der nächstgelegene Punkt geraten.
GAP_MAX_METERS = 150.0


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371000.0
    p1, p2 = radians(lat1), radians(lat2)
    dp = radians(lat2 - lat1)
    dl = radians(lon2 - lon1)
    a = sin(dp / 2) ** 2 + cos(p1) * cos(p2) * sin(dl / 2) ** 2
    return 2 * R * atan2(sqrt(a), sqrt(1 - a))


def _track_times(points: List[TrackPoint]) -> list[datetime]:
    """ISO-Zeitstrings → datetime-Liste (UTC). Punkte ohne Time werden auf vorherigen Wert gesetzt."""
    out = []
    last = None
    for p in points:
        if p.time:
            last = datetime.fromisoformat(p.time)
        out.append(last)
    return out


def _erste_zeit(tt: list):
    """Erste echte Zeit der Liste aus `_track_times` (führende Punkte ohne Zeit bleiben None).
    30.11.2026 — vorher wurde nur `tt[0]` geprüft: hatte der ERSTE Punkt keine Zeit, galt der
    ganze Track als zeitlos und kein Foto bekam eine Position."""
    return next((t for t in tt if t is not None), None)


# Die Zeitzonen, die es WIRKLICH gibt (UTC-Versatz in Minuten). Ohne diese
# Liste schlug die Berechnung am 24.08.2026 einem Beta-Tester „UTC+1:45" vor —
# ein Wert, den keine Uhr der Welt zeigt (gemeldet mit Screenshot). Krumme
# Zonen sind die Ausnahme und stehen hier namentlich drin; alles andere sind
# volle Stunden.
ECHTE_ZONEN = (
    -720, -660, -600, -570,      # …, Marquesas −9:30
    -540, -480, -420, -360, -300, -240,
    -210,                        # Neufundland −3:30
    -180, -120, -60, 0, 60, 120, 180,
    210,                         # Iran +3:30
    240,
    270,                         # Afghanistan +4:30
    300,
    330,                         # Indien +5:30
    345,                         # Nepal +5:45
    360,
    390,                         # Myanmar +6:30
    420, 480,
    525,                         # Eucla +8:45
    540,
    570,                         # Adelaide +9:30
    600,
    630,                         # Lord Howe +10:30
    660, 720,
    765,                         # Chatham +12:45
    780, 840,
)


def zeitzone_raten(photo_times, track, *, max_gap_seconds: float = 300.0) -> dict:
    """23.08.2026 (Beta-Tester) — Die fehlende Zeitzone aus dem Track ERRECHNEN,
    statt den Nutzer am Regler raten zu lassen.

    Ausgangslage: Kameras vor Exif 2.31 schreiben keinen `OffsetTimeOriginal`.
    Ihre Uhr ist richtig gestellt, es fehlt nur, wie weit sie von UTC weg war.
    Genau dieser Wert ist aber eine **Zeitzone** — ein glatter Vielfacher von
    15 Minuten zwischen −12 h und +14 h. Und der Track weiß, wann der Nutzer wo
    war. Also probieren wir alle Zeitzonen durch und nehmen die, bei der die
    Fotos am besten in den Track fallen.

    Rückgabe: {"minuten": int|None, "treffer": int, "gesamt": int,
               "eindeutig": bool, "kandidaten": [(minuten, treffer), …]}
    `eindeutig` ist False, wenn eine andere Zeitzone genauso gut passt — dann
    zeigt die Oberfläche den Vorschlag zurückhaltender an.
    """
    def _naiv_utc(t):
        # Echte GPX-Zeiten enden auf "Z" (aware), EXIF-Zeiten sind naive Lokalzeit.
        # Für den Vergleich alles auf naive UTC bringen — wie match_photos, nur
        # in die andere Richtung (dort wird die Fotozeit aware gemacht).
        return t.astimezone(timezone.utc).replace(tzinfo=None) if t.tzinfo else t

    zeiten = [_naiv_utc(t) for _p, t in photo_times if t is not None]
    tt = _track_times(track)
    if not zeiten or not tt or _erste_zeit(tt) is None:
        return {"minuten": None, "treffer": 0, "gesamt": len(zeiten), "eindeutig": False,
                "band": None, "kandidaten": []}
    t_von, t_bis = _naiv_utc(_erste_zeit(tt)), _naiv_utc(tt[-1])
    ergebnisse = []
    for minuten in range(-12 * 60, 14 * 60 + 1, 15):
        versatz = timedelta(minutes=minuten)
        treffer = 0
        summe = 0.0
        for z in zeiten:
            # Foto-Lokalzeit minus Zeitzone = UTC (wie in match_photos)
            u = z - versatz
            if t_von - timedelta(seconds=max_gap_seconds) <= u <= t_bis + timedelta(seconds=max_gap_seconds):
                treffer += 1
            else:
                summe += min(abs((u - t_von).total_seconds()), abs((u - t_bis).total_seconds()))
        ergebnisse.append((treffer, -summe, minuten))
    ergebnisse.sort(reverse=True)
    best = ergebnisse[0][0]
    leer = {"minuten": None, "treffer": 0, "gesamt": len(zeiten), "eindeutig": False,
            "band": None, "kandidaten": []}
    if best <= 0:
        return leer
    # Es passt nie GENAU eine Verschiebung, sondern immer ein Bereich: decken die
    # Fotos den ganzen Track ab, ist er schmal; stammen sie aus einer Stunde mitten
    # in einer Tagestour, ist er stundenbreit — dann ist jede Zahl geraten, und wir
    # schlagen lieber nichts vor, statt den Nutzer in die Irre zu schicken.
    gleich = sorted(m for tr, _s, m in ergebnisse if tr == best)
    band = gleich[-1] - gleich[0]
    if band > 120:
        leer["treffer"] = best
        leer["band"] = band
        # 25.09.2026 (Klicktest GT-03) — Grenzen mitgeben: Die Oberfläche kann dann
        # sagen, WELCHE Zonen alle passen, und naheliegende daraus anbieten.
        leer["von"], leer["bis"] = gleich[0], gleich[-1]
        return leer
    mitte = gleich[len(gleich) // 2]
    # Nur anbieten, was es als Zeitzone wirklich gibt (siehe ECHTE_ZONEN). Passt
    # keine in den Bereich, wird NICHTS vorgeschlagen — eine erfundene Zone wie
    # „+1:45" ist schlimmer als gar kein Vorschlag, weil sie nach einer Antwort
    # aussieht. Den Rest-Versatz (falsch gehende Uhr) stellt der Regler ein.
    echte = [m for m in ECHTE_ZONEN if gleich[0] <= m <= gleich[-1]]
    if not echte:
        leer["treffer"] = best
        leer["band"] = band
        return leer
    # Die nächste an der Mitte; bei Gleichstand die volle Stunde, dann die
    # kleinere Verschiebung.
    minuten = min(echte, key=lambda m: (abs(m - mitte), 0 if m % 60 == 0 else 1, abs(m)))
    return {
        "minuten": minuten,
        "treffer": best,
        "gesamt": len(zeiten),
        # Eindeutig nur, wenn der Bereich schmal ist UND genau eine echte Zone
        # darin liegt. Liegen +1 und +2 beide drin, ist es geraten — dann sagt
        # die Oberfläche „andere passen genauso gut".
        "eindeutig": band <= 60 and len(echte) == 1,
        "band": band,
        "kandidaten": [(m, best) for m in echte[:5]],
    }


def zone_im_foto_pruefen(photo_times_utc, tracks, *, max_gap_seconds: float = 300.0,
                         versatz_jetzt_s: float = 0.0) -> dict:
    """25.09.2026 (Klicktest GT-23, Marcs Masca-Fotos) — Fotos MIT Zeitzone im Foto,
    deren Zeitzone aber nicht stimmt: Die Canon G5 X II lief auf Teneriffa-Zeit (UTC+1),
    schrieb aber +02:00 ins Foto. Alle Fotos lagen dadurch eine Stunde früher auf dem
    Track — rund 1,7 km daneben, und die App sagte nichts.

    Gerechnet wird wie in `zeitzone_raten`, nur als ZUSATZ-Versatz auf schon normierte
    UTC-Zeiten (eine Kamera auf einmal): Welche Verschiebung (±3 h, 15-min-Schritte) legt
    die meisten Fotos in einen der Tracks? Vorgeschlagen wird nur, wenn
      · die beste Verschiebung klar mehr Fotos in den Track legt als die jetzige
        (mind. 2 Fotos und 5 %), und danach ≥ 80 % der Fotos drinliegen,
      · der Bereich gleich guter Verschiebungen schmal ist (≤ 90 min) und
      · darin ein Zeitzonen-typischer Wert liegt (volle oder halbe Stunde).
    Sonst: kein Vorschlag — lieber nichts als ein falscher Versatz.

    `photo_times_utc`: [(pfad, naive UTC-datetime)], `tracks`: [List[TrackPoint]],
    `versatz_jetzt_s`: bereits eingestellter Kamera-Versatz (Sekunden, + = Foto später).
    Rückgabe: {"versatz_s": int|None, "vorher": int, "nachher": int, "gesamt": int}
    """
    def _naiv_utc(t):
        return t.astimezone(timezone.utc).replace(tzinfo=None) if t.tzinfo else t

    zeiten = [_naiv_utc(t) + timedelta(seconds=versatz_jetzt_s) for _p, t in photo_times_utc if t is not None]
    spannen = []
    for tr in tracks or []:
        tt = _track_times(tr)
        if tt and _erste_zeit(tt) is not None and tt[-1] is not None:
            spannen.append((_naiv_utc(_erste_zeit(tt)) - timedelta(seconds=max_gap_seconds),
                            _naiv_utc(tt[-1]) + timedelta(seconds=max_gap_seconds)))
    leer = {"versatz_s": None, "vorher": 0, "nachher": 0, "gesamt": len(zeiten)}
    if len(zeiten) < 3 or not spannen:
        return leer

    def treffer(minuten: int) -> int:
        d = timedelta(minutes=minuten)
        return sum(1 for z in zeiten if any(a <= z + d <= b for a, b in spannen))

    werte = {m: treffer(m) for m in range(-180, 181, 15)}
    vorher, best = werte[0], max(werte.values())
    leer.update({"vorher": vorher, "nachher": vorher})
    n = len(zeiten)
    if best - vorher < max(2, 0.05 * n) or best < 0.8 * n:
        return leer
    gleich = sorted(m for m, v in werte.items() if v == best)
    if gleich[-1] - gleich[0] > 90:
        return leer
    mitte = (gleich[0] + gleich[-1]) / 2
    typisch = [m for m in gleich if m % 30 == 0]
    if not typisch:
        return leer
    m = min(typisch, key=lambda x: (0 if x % 60 == 0 else 1, abs(x - mitte), abs(x)))
    return {"versatz_s": m * 60, "vorher": vorher, "nachher": best, "gesamt": n}


def match_photos(
    photo_times: list[tuple[str, Optional[datetime]]],
    track: List[TrackPoint],
    offset_seconds: float = 0.0,
    max_gap_seconds: float = 600.0,
    tz_offset_seconds: float = 0.0,
    tz_known_paths: Optional[set] = None,
    offset_by_path: Optional[dict] = None,
) -> List[PhotoMatch]:
    """
    Matcht eine Liste von (Foto-Pfad, EXIF-Lokalzeit) gegen den Track.

    offset_seconds: positiv = Foto-Zeit liegt hinter der Track-Zeit (Kamera-Uhr nachgeht).
                    Wir addieren offset auf die Foto-Zeit, dann mit Track vergleichen.
                    Beispiel: Kamera ist 2 h zurück (TZ-Bug), Track ist UTC →
                    offset = +2 h, damit Foto-UTC stimmt.

    tz_offset_seconds: Zeitzonen-Versatz der KAMERA-Uhr (z.B. UTC+7 = +25200).
                    Wird von Fotos abgezogen, deren EXIF-Zeit KEINEN eingebetteten
                    Offset trug (Kamera speichert nur Lokalzeit, z.B. viele Olympus/
                    OM, GoPro). So wird die Lokalzeit auf die Track-UTC normiert,
                    ohne dass der User pro Import gefragt wird.
    tz_known_paths: Menge von Foto-Pfaden, deren EXIF-Zeit BEREITS auf UTC normiert
                    ist (hatte OffsetTimeOriginal o.ä.). Für die wird tz_offset
                    NICHT angewandt — sonst doppelte Korrektur → falsche GPS.

    max_gap_seconds: wenn nächster Trackpunkt > diesem Wert weg ist, in_range=False.
    """
    tzkn = tz_known_paths or set()
    tz_off = timedelta(seconds=tz_offset_seconds)
    times = _track_times(track)
    if not times or _erste_zeit(times) is None:
        # Track hat keine Zeiten — wir können nicht zuordnen
        return [
            PhotoMatch(
                path=p, photo_time_local=t, matched_time_utc=None,
                lat=None, lon=None, alt=None,
                track_index=None, time_delta_s=None, in_range=False,
            )
            for p, t in photo_times
        ]

    # Indexiere nur Punkte mit echter Zeit für bisect
    indexed = [(i, t) for i, t in enumerate(times) if t is not None]
    sorted_times = [t for _, t in indexed]
    sorted_indices = [i for i, _ in indexed]
    t_min, t_max = sorted_times[0], sorted_times[-1]

    matches: List[PhotoMatch] = []
    for path, ptime in photo_times:
        # v0.9.354 — Pro-Kamera-Offset: falls für diesen Pfad ein eigener Offset
        # vorliegt (Kamera-spezifisch), den nehmen, sonst den globalen Default.
        this_off_sec = offset_seconds
        if offset_by_path is not None and path in offset_by_path:
            this_off_sec = offset_by_path[path]
        off = timedelta(seconds=this_off_sec)
        if ptime is None:
            matches.append(PhotoMatch(
                path=path, photo_time_local=None, matched_time_utc=None,
                lat=None, lon=None, alt=None,
                track_index=None, time_delta_s=None, in_range=False,
            ))
            continue
        # Foto-Zeit + Offset = vergleichbare UTC-Zeit (Annahme: ptime naive = Kamera-Uhr,
        # offset bringt sie auf Track-UTC). Zusätzlich Zeitzonen-Versatz abziehen,
        # ABER nur wenn die Kamera die Zeitzone NICHT selbst gespeichert hat
        # (sonst ist ptime schon UTC → doppelte Korrektur = falsche Position).
        eff = off
        if tz_offset_seconds and path not in tzkn:
            eff = off - tz_off
        cmp_time = (ptime + eff).replace(tzinfo=timezone.utc)

        # bisect_left auf sorted_times — Vergleich datetime mit tz funktioniert wenn beide tz haben
        pos = bisect_left(sorted_times, cmp_time)
        # Kandidaten: pos-1 und pos
        cands = []
        if pos > 0:
            cands.append(pos - 1)
        if pos < len(sorted_times):
            cands.append(pos)
        if not cands:
            matches.append(PhotoMatch(
                path=path, photo_time_local=ptime, matched_time_utc=cmp_time,
                lat=None, lon=None, alt=None,
                track_index=None, time_delta_s=None, in_range=False,
            ))
            continue
        # nächster Punkt
        best = min(cands, key=lambda c: abs((sorted_times[c] - cmp_time).total_seconds()))
        delta = (sorted_times[best] - cmp_time).total_seconds()
        track_idx = sorted_indices[best]
        tp = track[track_idx]
        in_range = (t_min - timedelta(seconds=max_gap_seconds)) <= cmp_time <= (t_max + timedelta(seconds=max_gap_seconds))

        # Liegt das Foto ZWISCHEN zwei Aufzeichnungspunkten — also in einer
        # Lücke? Dann nachsehen, wie weit man in dieser Lücke gekommen ist.
        gap_s = 0.0
        gap_m = 0.0
        unsicher = False
        if in_range and pos > 0 and pos < len(sorted_times):
            vor_i, nach_i = sorted_indices[pos - 1], sorted_indices[pos]
            gap_s = (sorted_times[pos] - sorted_times[pos - 1]).total_seconds()
            if gap_s > GAP_MIN_SECONDS:
                a, b = track[vor_i], track[nach_i]
                gap_m = _haversine_m(a.lat, a.lon, b.lat, b.lon)
                # Kurze Strecke = Standzeit (Wirtshaus, Pause, Gipfelrast) →
                # der nächstgelegene Punkt ist die richtige Antwort.
                # Weite Strecke = es ging weiter → die Position ist geraten.
                unsicher = gap_m > GAP_MAX_METERS

        matches.append(PhotoMatch(
            path=path, photo_time_local=ptime, matched_time_utc=cmp_time,
            lat=tp.lat, lon=tp.lon, alt=tp.ele,
            track_index=track_idx, time_delta_s=delta, in_range=in_range,
            unsicher=unsicher, gap_seconds=gap_s if unsicher else 0.0,
            gap_meters=gap_m if unsicher else 0.0,
        ))
    return matches


def derive_offset_from_reference(
    reference_photo_time_local: datetime,
    reference_lat: float,
    reference_lon: float,
    track: List[TrackPoint],
) -> float:
    """
    User hat ein Referenz-Foto und klickt auf der Karte wo es WIRKLICH war.
    Wir suchen den Track-Punkt, der am nächsten an (lat,lon) liegt → seine Zeit.
    offset = track_time - photo_time → den müssen wir später auf alle Fotos addieren.

    Gibt offset in Sekunden zurück. Positiv = Kamera-Uhr geht nach.
    """
    times = _track_times(track)
    # Finde geographisch nächsten Trackpunkt mit Zeit
    best_idx = None
    best_d = float("inf")
    for i, p in enumerate(track):
        if times[i] is None:
            continue
        d = _haversine_m(reference_lat, reference_lon, p.lat, p.lon)
        if d < best_d:
            best_d = d
            best_idx = i
    if best_idx is None:
        raise ValueError(_i18n.t_aktiv("geotag.err_keine_zeiten", "Track hat keine Punkte mit Zeitstempel"))
    track_time = times[best_idx]
    # photo_time_local ist naive (Kamera-Uhr), wir behandeln sie als UTC-equivalent für die Differenz
    photo_as_utc = reference_photo_time_local.replace(tzinfo=timezone.utc)
    offset = (track_time - photo_as_utc).total_seconds()
    return offset


# ── Mehrere Tracks auf einmal (GitHub-Issue #7, 10.09.2026) ────────
#
# Der Geotagger hielt bisher genau einen Track. Wer 2200 Fotos auf 10–15 Touren
# hat, musste ihn je Track laufen lassen. Jetzt: je Track die gewohnte Zuordnung
# (`match_photos`, unverändert), dann je Foto den Treffer wählen.
#
# Regeln (mit Marc geklärt, 09.09.2026):
#   * Treffer = Foto liegt im Zeitfenster des Tracks (mit dem heutigen
#     Spielraum `max_gap_seconds`). Außerhalb aller Tracks → kein Treffer,
#     das Foto bleibt unangetastet.
#   * Trifft ein Foto MEHRERE Tracks: der nähere Punkt (kleinster |Zeitabstand|)
#     gewinnt, VORGEGEBENE Tracks (vom Nutzer mitgebracht/eingelesen) zuerst,
#     bei Gleichstand der längere Track. Die anderen Treffer bleiben als
#     `doppel` sichtbar, damit man einzeln umhängen kann.

@dataclass
class TrackEintrag:
    points: List[TrackPoint]
    vorgegeben: bool = False
    gewicht: float = 0.0     # Länge in m (oder Punktzahl) — entscheidet bei Gleichstand
    name: str = ""


#: 13.09.2026 — Hat ein Foto eigene Koordinaten und lag ein Track zur Aufnahmezeit weiter
#: als das entfernt, gehört das Foto nicht zu diesem Track (andere Reise zur selben Zeit).
FOTO_GPS_FERN_M = 25_000.0


def zuordnen_mehrere(
    photo_times: list[tuple[str, Optional[datetime]]],
    tracks: List[TrackEintrag],
    foto_orte: Optional[dict] = None,
    **kw,
) -> list[tuple[PhotoMatch, Optional[int], list[int]]]:
    """Je Foto: (gewählter Treffer, Index des Tracks oder None, weitere Track-Indizes
    mit Treffer). `kw` geht 1:1 an `match_photos` (Offset, Spielraum, Zeitzone …).

    `foto_orte` {Pfad: (lat, lon)} — eigene Koordinaten der Fotos (13.09.2026, Echt-App-
    Test): Fotos mit GPS aus Florida wurden einer gleichzeitig laufenden Schottland-Reise
    zugeschlagen, weil nur die Zeit zählte. Jetzt fallen Tracks, die zur Aufnahmezeit
    weiter als FOTO_GPS_FERN_M entfernt waren, heraus, und unter den übrigen gewinnt der
    nächstgelegene — auch bei vorgegebenen Tracks."""
    foto_orte = foto_orte or {}
    if not tracks:
        return [(PhotoMatch(path=p, photo_time_local=t, matched_time_utc=None, lat=None,
                            lon=None, alt=None, track_index=None, time_delta_s=None,
                            in_range=False), None, []) for p, t in photo_times]
    je_track = [match_photos(photo_times, tr.points, **kw) for tr in tracks]
    raus = []
    for j in range(len(photo_times)):
        treffer = [i for i, ms in enumerate(je_track) if ms[j].in_range and ms[j].lat is not None]
        ort = foto_orte.get(photo_times[j][0])
        abstand = {}
        if ort and ort[0] is not None and ort[1] is not None:
            for i in treffer:
                m = je_track[i][j]
                abstand[i] = _haversine_m(float(ort[0]), float(ort[1]), m.lat, m.lon)
            # auch vorgegebene: Ein Track 7000 km vom Aufnahmeort passt nie (er bleibt mit 0 Fotos gelistet)
            treffer = [i for i in treffer if abstand[i] <= FOTO_GPS_FERN_M]
        if not treffer:
            # kein Track passt — den erstbesten Nicht-Treffer durchreichen (Zeit fehlt o. ä.)
            raus.append((je_track[0][j], None, []))
            continue

        def rang(i, j=j, abstand=abstand):
            m = je_track[i][j]
            return (0 if tracks[i].vorgegeben else 1,
                    round(abstand.get(i, 0.0) / 2000.0),   # auf 2 km genau: näher gewinnt
                    abs(m.time_delta_s or 0.0),
                    -(tracks[i].gewicht or 0.0))
        treffer.sort(key=rang)
        best = treffer[0]
        raus.append((je_track[best][j], best, treffer[1:]))
    return raus
