/* Tour-Archiv (v0.9.491) — der durchsuchbare Katalog aller Touren.
 *
 * Idee: Das Archiv ist die bessere Variante des Datei-Dialogs. Ein Klick auf
 * eine Tour macht exakt das, was sonst nach „Datei wählen" passiert — er ruft
 * `loadGlobalGpx(pfad)`. Deshalb braucht kein anderes Modul etwas davon zu
 * wissen; sie bekommen den Track über denselben Weg wie bisher.
 *
 * Aufbau (v0.9.491, nach Marcs „gemacht und geplant durcheinander"):
 *
 *   [ Seitenleiste ]        [ Inhalt ]                 [ Detail ]
 *   Alle · Gemachte ·       Filterleiste               Umbenennen,
 *   Geplante · Favoriten    Kacheln/Liste/Karte/       Sammlungen,
 *   Ausgeblendete           Statistik                  gemacht/geplant,
 *   Sammlungen                                         ausblenden, Papierkorb
 *   „Ordner & Einlesen"
 *
 * Die Seitenleiste ist der Kern der Neuordnung: Gemachte und geplante Touren
 * liegen nicht mehr vermischt in einer Liste, sondern sind eine bewusste
 * Auswahl — und der Einstieg „wo lade ich meinen Ordner?" steht sichtbar unten
 * statt versteckt in einem Menü.
 *
 * Backend: `core/library.py` (SQLite-Index) über die `library_*`-Bridges.
 */
(window.RZGPS_MODULES = window.RZGPS_MODULES || {}).library = {
  manifest: {
    slug: "library",
    name: "Archiv",
    description: "Alle Touren",
    icon: "📚",
    sort_order: 5,
  },
  mount: function (body, headerActions) { return mountLibrary(body, headerActions); },
};

function mountLibrary(body, headerActions) {
  // 30.08.2026 (Marc-OK): Track-Datei aufs Archiv ziehen = importieren.
  // setupDropZone/persistDroppedFiles (util.js) liefern echte Pfade oder
  // _drops-Kopien; die Bridge kopiert in den beobachteten Import-Ordner.
  try {
    setupDropZone({
      target: body,
      accept: ["gpx", "fit", "tcx", "kml", "kmz", "geojson", "nmea", "igc", "srt"],
      onDrop: async (files) => {
        const paths = await persistDroppedFiles(files, "binary");
        if (paths && paths.length && typeof importSingleFiles === "function") {
          importSingleFiles(paths);
        }
      },
    });
  } catch (e) { applog && applog("warn", "[Archiv] Dropzone: " + e); }
  const T = (typeof t === "function") ? t : (k, d) => d || k;
  // 30.11.2026 — die Projektdatei war beschädigt und wurde aus der letzten Sicherung geladen (oder es gab keine): einmal
  // deutlich sagen, statt still mit dem alten bzw. leeren Stand weiterzumachen. Das Feld kommt nur beim ersten Abruf mit.
  function _projektProblem(res) {
    const p = res && res.problem;
    if (!p || typeof toast !== "function") return;
    try { if (typeof applog === "function") applog("warn", "[projekte] Projektdatei beschädigt: " + JSON.stringify(p)); } catch (_) {}
    toast(p.wiederhergestellt_aus
      ? T("projekte.problem_wiederhergestellt", "Die Projektdatei war beschädigt. GPS Studio hat den Stand aus der letzten Sicherung geladen — bitte prüfe deine letzten Änderungen. Die beschädigte Datei liegt daneben.")
      : T("projekte.problem_leer", "Die Projektdatei war beschädigt und es gab keine Sicherung — die Projektliste ist leer. Die beschädigte Datei liegt daneben und wurde nicht gelöscht."),
      "warn", 20000);
  }

  // Farben der Übersichtskarte. Magenta statt Orange, weil die Karte selbst
  // orange Straßen und beige Flächen hat — darauf verschwand der Track.
  const TRACK_COLOR = "#e5007d";
  const FAV_COLOR = "#ffb300";
  const SEL_COLOR = rzFarbe("--accent", "#99d8c0");   // 05.10.2026 — Auswahl in Oberflächenfarbe (Mint)

  const PAGE = 200;

  let _items = [], _total = 0, _sel = null, _stats = null, _base = null, _folders = [], _collections = [];
  let _tourenGeladen = false;
  let _fotoNachFortsetzen = false;   // 06.10.2026 — Foto-Ansicht erst nach der Fortsetzen-Frage öffnen   // 06.10.2026 — bis zur ersten Antwort „wird geladen“ statt „keine Touren“
  // Hintergrundlauf „Kartenbilder holen": läuft ohne Zutun, die Kacheln sollen
  // die eintröpfelnden Bilder von selbst zeigen.
  let _autoThumbs = null, _autoWatch = null, _autoTick = 0;
  let _checkLauf = null;   // 10.09.2026 — laufender Track-Check „Alle prüfen" (Fortschritt im Kopf)
  // 26.09.2026 (Klicktest AR-10) — Ergebnis des letzten Laufs bleibt im Kopf stehen
  // („35 geprüft · 14 mit Befund"); der Toast allein ging unter. `_checkVerfolgt` =
  // Nummer des Laufs, den _checkVerfolgen gerade beobachtet (dann hält sich der
  // 5-s-Wächter heraus).
  let _checkErgebnis = "", _checkVerfolgt = 0;
  let _autoPlaces = null;   // läuft der Ortslauf gerade?
  // Mehrfachauswahl: Menge der gewählten Pfade. Ist mehr als eine Tour gewählt,
  // zeigt die rechte Spalte das Sammel-Panel statt der Einzel-Ansicht — Werkzeuge
  // öffnen geht dann nicht (welche Tour denn?), Eigenschaften setzen sehr wohl.
  let _multi = new Set();
  let _ankerIdx = -1;       // für Umschalt-Klick (Bereich wählen)
  let _ortAktiv = null;     // Liste zeigt gerade eine Gegend statt Textreffer
  let _ortAus = false;      // Nutzer will für diese Eingabe nur Textreffer
  let _scanTimer = null, _mapsTimer = null, _unmounted = false;
  let _map = null, _mapReady = false, _mapPopup = null, _mapLib = null;

  const store = {
    get(k, d) { try { return localStorage.getItem("rz.library." + k) || d; } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem("rz.library." + k, v); } catch (_) {} },
    // 22.08.2026 (Audit): bool/Objekt-Werte — `String(false)` war „false" (truthy),
    // ein Sortier-Objekt wurde zu „[object Object]". Eigener JSON-Kanal.
    getJson(k, d) {
      try { const r = localStorage.getItem("rz.library.json." + k); return r == null ? d : JSON.parse(r); }
      catch (_) { return d; }
    },
    setJson(k, v) { try { localStorage.setItem("rz.library.json." + k, JSON.stringify(v)); } catch (_) {} },
  };

  // „Bereich" ist die grobe Trennung links; die Filterleiste verfeinert nur noch.
  let scope = store.get("scope", "all");
  let view = store.get("view", "rows");
  // 09.10.2026 — Touren als Zeilen sind Standard: einmalig von Kacheln/Liste auf Zeilen umstellen; danach gilt die Wahl
  if (!store.get("zeilen_standard")) { store.set("zeilen_standard", "1"); if (view === "cards" || view === "list") { view = "rows"; store.set("view", "rows"); } }

  /* Die Filterleiste überlebt den Modulwechsel (Beta-Tester: „Wenn man nach
   * Längste zuerst filtert, eine Datei im Animator anschaut und dann zurück
   * geht, springt er auf Neueste zuerst").
   *
   * Das Archiv wird bei jedem Betreten neu aufgebaut, `state` war also jedes Mal
   * wieder die Voreinstellung. Bereich und Ansicht lagen längst im Speicher, die
   * Filterleiste nicht — jetzt beides.
   *
   * NICHT gemerkt wird der Suchtext: Wer die App am nächsten Tag öffnet und ein
   * halbleeres Archiv sieht, sucht den Fehler im Archiv, nicht im Suchfeld. Und
   * eine gemerkte Eingabe würde beim Start eine Gegend-Abfrage auslösen.
   * `collection` ist kein echter Sortierwert, sondern die Reihenfolge INNERHALB
   * einer Sammlung — der darf hier nicht landen.
   */
  // Jede Spalte der Listenansicht in beiden Richtungen — die Kopfzeile ist
  // anklickbar (Wunsch Beta-Tester: „Wenn man in der Liste auf die einzelnen
  // Überschriften Name, Datum usw. klickt"). Muss deckungsgleich mit
  // `core/library._SORTS` bleiben, sonst fällt die Abfrage still auf
  // „Neueste zuerst" zurück und der Pfeil zeigt etwas anderes als die Liste.
  const SORTS_OK = ["name_desc", "asc_asc", "dur_asc", "speed_desc", "speed_asc",
                    "place_asc", "place_desc", "tags_asc", "tags_desc", "act_desc",
                    "date_desc", "date_asc", "dist_desc", "dist_asc",
                    "asc_desc", "dur_desc", "name_asc", "act_asc"];
  const gespeicherterSort = store.get("sort", "date_desc");
  const state = {
    // 02.09.2026 (Marc: „wenn ich einen Suchbegriff eingebe, das Modul wechsle
    // und zurückkomme, ist der Suchbegriff weg — das Archiv soll so aussehen,
    // wie ich es verlassen habe"): Jahr, Art, Zeitraum, Länge, Sortierung und
    // Ansicht wurden längst gemerkt, ausgerechnet die Suche nicht. Sie steht
    // sichtbar im Feld — niemand sucht später ratlos nach fehlenden Touren.
    search: store.get("search", ""),
    year: parseInt(store.get("year", "0"), 10) || 0,
    activity: store.get("activity", ""),
    tags: store.get("tags", "") || null,      // 09.10.2026 — ein Schlagwort (Backend: _build_where tags)
    von: store.get("von", "") || null,
    bis: store.get("bis", "") || null,
    verz: store.get("verz", "") || null,     // 04.10.2026 — „Nach Ordner": Ordner samt Unterordnern
    min_km: parseFloat(store.get("min_km", "")) || null,
    max_km: parseFloat(store.get("max_km", "")) || null,
    sort: SORTS_OK.includes(gespeicherterSort) ? gespeicherterSort : "date_desc",
    // 02.09.2026 (Marc: „im Archiv sollen ALLE Filter erhalten bleiben"): auch
    // die gewählte Sammlung. Sie stand als einzige fest auf 0 — wer in einer
    // Sammlung arbeitete, stand nach jedem Modulwechsel wieder im ganzen
    // Bestand.
    collection_id: parseInt(store.get("collection_id", "0"), 10) || 0,
  };

  /** Filterwert setzen und merken. */
  function setFilter(k, v) {
    state[k] = v;
    if (k === "sort" && !SORTS_OK.includes(v)) return;   // „collection" nicht merken
    store.set(k, String(v == null ? "" : v));
  }
  /** Die zuletzt gewählte echte Sortierung (ohne „collection"). */
  function gemerkterSort() {
    const s = store.get("sort", "date_desc");
    return SORTS_OK.includes(s) ? s : "date_desc";
  }
  /** Das Auswahlfeld auf den Zustand nachziehen. */
  function sortAnzeigen() {
    const sel = document.getElementById("lib-sort");
    if (sel && SORTS_OK.includes(state.sort)) sel.value = state.sort;
  }

  // 09.10.2026 — Strich-Symbol (ui/js/icons.js)
  const SI = (n, g) => (typeof rzIcon === "function" ? rzIcon(n, { size: g || 16 }) : "");
  const ACT_SYMBOL = { wandern: "footprints", spaziergang: "person-standing", laufen: "activity", rad: "bike", mtb: "bike",
    rennrad: "bike", ebike: "bike", gravel: "bike", motorrad: "rz-motorrad", auto: "car", boot: "sailboat", ski: "mountain-snow", drohne: "rz-drohne" };
  const ACT_LABELS = {
    wandern: T("library.act.wandern", "Wandern"),
    spaziergang: T("library.act.spaziergang", "Spaziergang"),
    laufen: T("library.act.laufen", "Laufen"),
    rad: T("library.act.rad", "Rad"),
    mtb: T("library.act.mtb", "Mountainbike"),
    rennrad: T("library.act.rennrad", "Rennrad"),
    ebike: T("library.act.ebike", "E-Bike"),
    gravel: T("library.act.gravel", "Gravel / Trekking"),
    motorrad: T("library.act.motorrad", "Motorrad"),
    auto: T("library.act.auto", "Auto"),
    boot: T("library.act.boot", "Boot"),
    ski: T("library.act.ski", "Ski"),
    drohne: T("library.act.drohne", "Drohne"),   // 10.11.2026
  };
  // Sammelposten — dieselbe Aufteilung wie in `core/library.ACT_GROUPS`.
  // ⚠️ Bei Änderungen BEIDE Seiten pflegen; der Filter rechnet im Backend,
  // die Vergleichstabelle hier.
  const ACT_GROUPS = {
    rad:  ["rad", "rennrad", "gravel", "mtb", "ebike"],
    fuss: ["wandern", "spaziergang", "laufen"],
  };
  const GROUP_LABELS = {
    rad:  T("library.act_group.rad", "Alles mit dem Rad"),
    fuss: T("library.act_group.fuss", "Alles zu Fuß"),
  };
  /** Zu welcher Gruppe gehört eine Art — oder sie selbst, wenn zu keiner. */
  const gruppeVon = (art) => {
    for (const [g, arten] of Object.entries(ACT_GROUPS)) {
      if (arten.includes(art)) return "grp:" + g;
    }
    return art;
  };
  const VGL_OHNE_ART = "__ohne_art__";   // 25.09.2026 (AR-12) — Spalte für Touren ohne Art
  const gruppenLabel = (schluessel) => schluessel.startsWith("grp:")
    ? GROUP_LABELS[schluessel.slice(4)] || schluessel
    : (ACT_LABELS[schluessel] || schluessel);

  /* Zeitraum-Voreinstellungen (v0.9.505). Marc: „kann man nicht einfach einen
   * Datumsbereich einstellen, und innerhalb dem die Auflösung angeben?" — genau
   * dafür. Ohne Voreinstellungen wird ein Datumsbereich schnell lästig, weil
   * man für jede Frage zweimal ein Datum tippt.
   *
   * ⚠️ Die Rechnung läuft über die LOKALE Zeit, nicht über UTC: „dieses Jahr"
   * muss dasselbe meinen wie der Kalender an der Wand.
   */
  const _iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
    + `-${String(d.getDate()).padStart(2, "0")}`;
  const ZEITRAEUME = [
    { id: "", label: () => T("library.range.all", "Alle Zeiträume"), bereich: () => [null, null] },
    { id: "jahr", label: () => T("library.range.year", "Dieses Jahr"),
      bereich: () => {
        const h = new Date();
        return [_iso(new Date(h.getFullYear(), 0, 1)), _iso(h)];
      } },
    { id: "m12", label: () => T("library.range.m12", "Letzte 12 Monate"),
      bereich: () => {
        const h = new Date(), v = new Date(h);
        v.setMonth(v.getMonth() - 12);
        return [_iso(v), _iso(h)];
      } },
    { id: "w12", label: () => T("library.range.w12", "Letzte 12 Wochen"),
      bereich: () => {
        const h = new Date(), v = new Date(h);
        v.setDate(v.getDate() - 7 * 12);
        return [_iso(v), _iso(h)];
      } },
    { id: "eigen", label: () => T("library.range.custom", "Eigener Zeitraum …"), bereich: null },
  ];

  // v0.9.507 — Monatskürzel aus der Sprachdatei: „Mär/Okt/Dez" sind deutsch,
  // im Spanischen heißt es „Ene/Abr/Ago/Dic". Ein Schlüssel als Kommaliste,
  // damit nicht zwölf einzelne gepflegt werden müssen.
  const MONTHS = T("library.months_short", "Jan,Feb,Mär,Apr,Mai,Jun,Jul,Aug,Sep,Okt,Nov,Dez").split(",");

  body.classList.add("lib-mode");

  body.innerHTML = `
    <aside class="panel lib-nav" id="lib-panel">
      <!-- v0.9.606 (Marc: „touren und projekte werden ähnlich organisiert"):
           die Seitenleiste hat ZWEI Gesichter — Touren-Filter oder
           Projekt-Bereiche, je nach Umschalter in der Filterzeile. -->
      <div id="lib-nav-projekte" hidden>
        <div class="lib-nav-title">${T("pm.title", "Projekte")}</div>
        <nav class="lib-scopes" id="lib-proj-scopes"></nav>
        <button class="lib-nav-add" id="lib-proj-new" type="button">+ ${T("library.proj_new", "Neues Projekt")}</button>
      </div>
      <!-- 11.09.2026 — Vorlagen = leere Projekte (Stelle 1) -->
      <div id="lib-nav-vorlagen" hidden>
        <div class="lib-nav-title">${T("vorlagen.titel", "Vorlagen")}</div>
        <div class="lib-nav-hint" style="margin:0 0 10px">${T("vorlagen.nav_hint", "Eine Vorlage ist ein leeres Projekt: Karte, Track-Form, Kamera, Overlays, Schilder-Stil, Render. ★ = Mein Standard für neue Projekte.")}</div>
        <button class="lib-nav-add" id="lib-vorl-new" type="button">+ ${T("vorlagen.neu_aus_projekt", "Neue Vorlage aus Projekt …")}</button>
      </div>
      <!-- 12.09.2026 — dritter Bereich: der Foto-Bestand. Inhalt
           kommt aus ui/js/fotos.js, damit dieses Modul nicht weiter wächst. -->
      <div id="lib-nav-fotos" hidden></div>
      <div id="lib-nav-touren">
      <!-- 09.10.2026 — Kopf wie bei den Medien: Titel und Anzahl -->
      <div class="foto-nav-kopf"><div class="foto-nav-titel">${T("pm.seg_archive", "Touren-Archiv")}</div>
        <div class="foto-nav-zahl muted" id="lib-nav-zahl">…</div></div>
      <!-- 15.10.2026 (Marc: „ich weiß nicht, wie ich da eine Tour hinzufüge … es ist ganz unten. Das sollte weiter oben sein“) -->
      <button class="lib-nav-add lib-tour-add" id="lib-tour-add" type="button">${SI("plus", 15)} ${T("library.tour_add", "Tour hinzufügen")}</button>
      <div class="lib-nav-hint lib-tour-add-hint">${T("library.tour_add_drop", "oder Track-Datei hierher ziehen")}</div>
      <div class="lib-nav-title">${T("library.section_library", "Bibliothek")}</div>
      <!-- 07.10.2026 (Marc: „überall, wo man warten muss, sollte etwas kommen, dass man wartet“) — Platzhalter mit
           drehendem Kreis; der echte Inhalt ersetzt ihn (innerHTML), sobald die Bibliothek antwortet -->
      <nav class="lib-scopes" id="lib-scopes">${_ladePlatz()}</nav>

      <div class="lib-nav-title" style="margin-top:14px;">${T("library.collections", "Sammlungen")}</div>
      <nav class="lib-cols" id="lib-cols">${_ladePlatz()}</nav>
      <button class="lib-nav-add" id="lib-col-new" type="button">+ ${T("library.col_new", "Neue Sammlung")}</button>

      <!-- 04.10.2026 (Marc: „dort einfach genau gleich wie bei Fotos … also auch Ordner und Datum") -->
      <div id="lib-baeume">${_ladePlatz()}</div>

      <div class="lib-nav-foot">
        <button class="btn btn-primary btn-sm" id="lib-folders-btn" type="button">${SI("folder-plus", 15)} ${T("library.folders_btn", "Ordner & Einlesen")}</button>
        <button class="btn btn-sm" id="lib-import-assistent" type="button" title="${esc(T("ia.knopf_tip", "Track, Fotos und Clips aus deinem Eingangsordner übernehmen: verorten, ins Archiv, Titel und Art, Logbuch — Schritt für Schritt"))}">${SI("inbox", 15)} ${T("ia.knopf", "Import-Assistent …")}</button>
        <button class="btn btn-ghost btn-sm" id="lib-dupes" type="button">${T("library.duplicates", "Doppelte finden")}</button>
        <button class="btn btn-ghost btn-sm" id="lib-check-all" type="button" title="${esc(T("trackcheck.all_tip", "Prüft jede Tour im Archiv auf Sprünge, Lücken und andere Aufzeichnungsfehler. Etwa eine Minute je 1000 Touren, abbrechbar. Es wird nur gezählt, nichts verändert."))}">${SI("stethoscope", 15)} ${esc(T("trackcheck.all_btn", "🩺 Alle Touren prüfen").replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, ""))}</button>
        <div class="lib-nav-hint" id="lib-nav-hint">${_ladePlatz()}</div>
      </div>
      </div>
    </aside>

    <section class="lib-main">
      <div class="lib-bar">
        <!-- v0.9.603 (Marc): oberste Zeile = Wahl zwischen Projekten und
             Touren-Archiv. Hier ist das Archiv aktiv; „Projekte" öffnet den
             Vollbild-Manager (ui/js/projekte.js). -->
        <div class="pmgr-seg" role="group">
          <button type="button" class="pmgr-seg-btn" id="lib-seg-projekte">${(typeof rzIcon === "function" ? rzIcon("briefcase", { size: 15 }) : "")} ${T("pm.title", "Projekte")}</button>
          <button type="button" class="pmgr-seg-btn" id="lib-seg-vorlagen">${(typeof rzIcon === "function" ? rzIcon("puzzle", { size: 15 }) : "")} ${T("vorlagen.titel", "Vorlagen")}</button>
          <button type="button" class="pmgr-seg-btn is-on" id="lib-seg-touren">${(typeof rzIcon === "function" ? rzIcon("library", { size: 15 }) : "")} ${T("pm.seg_archive", "Touren-Archiv")}</button>
          <button type="button" class="pmgr-seg-btn" id="lib-seg-fotos">${(typeof rzIcon === "function" ? rzIcon("images", { size: 15 }) : "")} ${T("fotos.titel", "Medien")}</button>
          <button type="button" class="pmgr-seg-btn" id="lib-seg-orte" title="${esc(T("orte.seg_tip", "Zu Hause, bei Oma … — eigene Orte, die das Logbuch erkennt"))}">${(typeof rzIcon === "function" ? rzIcon("map-pin-house", { size: 15 }) : "")} ${T("orte.titel", "Meine Orte")}</button>
        </div>
        <!-- 12.09.2026 (Marc): im Archiv steht nur der NAME der Bibliothek, ein
             Klick öffnet die Verwaltung in den Einstellungen — „dann bleibt das
             archiv schlank". Verhindert, dass man in der Testbibliothek
             arbeitet, ohne es zu merken. -->
        <button type="button" class="lib-bibname" id="lib-bibname" hidden
                title="${T("library.bibname_tip", "Geöffnete Bibliothek — klicken für Name, Wechseln und Sicherung")}"></button>
        <span class="lib-bar-spacer"></span>
        <div class="lib-views" role="group">
          <button class="lib-view" data-view="rows" type="button" title="${T("library.view_rows", "Zeilen mit Kartenbild")}">${SI("layout-list")}</button>
          <button class="lib-view" data-view="cards" type="button" title="${T("library.view_cards", "Kacheln")}">${SI("layout-grid")}</button>
          <button class="lib-view" data-view="list" type="button" title="${T("library.view_list", "Liste")}">${SI("table")}</button>
          <button class="lib-view" data-view="map" type="button" title="${T("library.view_map", "Karte")}">${SI("map")}</button>
          <button class="lib-view" data-view="stats" type="button" title="${T("library.view_stats", "Statistik")}">${SI("chart-column")}</button>
        </div>
        <!-- 09.10.2026 — zweite Zeile: Filter (Suche · Fortbewegung · Zeitraum · Schlagwörter · Sortieren) -->
        <span class="lib-bar-umbruch" aria-hidden="true"></span>
        <input type="search" id="lib-search" class="lib-search"
               value="${esc(state.search || "")}"
               placeholder="${T("library.search_ph", "Suchen — Name, Ort, Schlagwort …")}">
        <select id="lib-act" class="lib-select"></select>
        <select id="lib-year" class="lib-select"></select>
        <!-- Längen-Filter (Wunsch Beta-Tester: „Zeige mir alle Wanderungen über
             20 km in 2025"). Das Backend konnte das längst — es gab nur kein
             Feld dafür. Zusammen mit Art und Jahr ist die Frage jetzt in drei
             Handgriffen gestellt. -->
        <!-- Zeitraum (v0.9.505). Voreinstellungen decken die häufigen Fälle ab;
             „Eigener Zeitraum" blendet die beiden Datumsfelder ein. Der Bereich
             wirkt auf ALLES — Liste, Karte und Statistik — weil er in
             _build_where aufgelöst wird. -->
        <select id="lib-range" class="lib-select"
                title="${T("library.range_tip", "Nur Touren aus diesem Zeitraum")}">
          ${ZEITRAEUME.map(z => `<option value="${z.id}">${esc(z.label())}</option>`).join("")}
        </select>
        <span class="lib-km" id="lib-range-fields" hidden>
          <input type="date" id="lib-von" class="lib-datefield"
                 title="${T("library.range_from", "von")}">
          <span class="lib-km-dash">–</span>
          <input type="date" id="lib-bis" class="lib-datefield"
                 title="${T("library.range_to", "bis")}">
        </span>
        <select id="lib-tags" class="lib-select" title="${T("library.tags_filter_tip", "Nur Touren mit diesem Schlagwort")}"></select>
        <button type="button" id="lib-tags-sort" class="lib-tagsort" aria-pressed="false"></button>
        <span class="lib-km" title="${T("library.km_range_tip", "Nur Touren in diesem Längenbereich")}">
          <input type="number" id="lib-kmmin" class="lib-kmfield" min="0" step="1"
                 placeholder="${T("library.km_from", "ab km")}">
          <span class="lib-km-dash">–</span>
          <input type="number" id="lib-kmmax" class="lib-kmfield" min="0" step="1"
                 placeholder="${T("library.km_to", "bis km")}">
        </span>
        <span class="lib-sort-label muted">${T("library.sort_label", "Sortieren nach")}</span>
        <select id="lib-sort" class="lib-select">
          <option value="date_desc">${T("library.sort.date_desc", "Neueste zuerst")}</option>
          <option value="date_asc">${T("library.sort.date_asc", "Älteste zuerst")}</option>
          <option value="dist_desc">${T("library.sort.dist_desc", "Längste zuerst")}</option>
          <option value="dist_asc">${T("library.sort.dist_asc", "Kürzeste zuerst")}</option>
          <option value="asc_desc">${T("library.sort.asc_desc", "Meiste Höhenmeter")}</option>
          <option value="dur_desc">${T("library.sort.dur_desc", "Längste Dauer")}</option>
          <option value="maxspeed_desc">${T("library.sort.maxspeed_desc", "Höchstes Max-Tempo")}</option>
          <option value="name_asc">${T("library.sort.name_asc", "Name A–Z")}</option>
          <option value="name_desc">${T("library.sort.name_desc", "Name Z–A")}</option>
          <option value="dur_asc">${T("library.sort.dur_asc", "Kürzeste Dauer")}</option>
          <option value="asc_asc">${T("library.sort.asc_asc", "Wenigste Höhenmeter")}</option>
          <option value="speed_desc">${T("library.sort.speed_desc", "Schnellste zuerst")}</option>
          <option value="speed_asc">${T("library.sort.speed_asc", "Langsamste zuerst")}</option>
          <option value="place_asc">${T("library.sort.place_asc", "Startpunkt A–Z")}</option>
          <option value="tags_asc">${T("library.sort.tags_asc", "Schlagwort A–Z")}</option>
          <option value="act_asc">${T("library.sort.act_asc", "Nach Fortbewegung")}</option>
        </select>
        <button class="lib-chip is-on foto-db-chip" id="lib-ob-chip" type="button" hidden
                title="${T("fotos.ob_chip_weg", "Ordnerfilter aufheben")}"></button>
        <button class="lib-chip lib-chip-ghost" id="lib-reset" type="button">${T("library.reset", "Zurücksetzen")}</button>

      </div>

      <div class="lib-head" id="lib-head"></div>
      <div class="lib-such-medien" id="lib-such-medien" hidden></div>

      <div class="lib-body">
        <div class="lib-rows" id="lib-rows" hidden></div>
        <div class="lib-grid" id="lib-grid"></div>
        <div class="lib-list" id="lib-list" hidden></div>
        <div class="lib-mapwrap" id="lib-mapwrap" hidden>
          <div class="lib-map" id="lib-map"></div>
          <!-- Beides liegt AUF der Karte, nicht darunter: ein Balken darunter
               nimmt der Karte Höhe weg, und die ist hier das Wichtigste. -->
          <div class="lib-map-hint" id="lib-map-hint"></div>
          <button class="lib-map-png" id="lib-map-png" type="button"
                  title="${T("library.map_png", "Karte als PNG sichern")}">
            🖼 <span>${T("library.map_png_short", "PNG")}</span></button>
          <!-- 18.11.2026 (Nutzer/Marc) — Laufpfeile: in welche Richtung die Touren gegangen wurden -->
          <button class="lib-map-png lib-map-pfeile" id="lib-map-pfeile" type="button" aria-pressed="false"
                  title="${T("library.map_pfeile_tip", "Pfeile auf den Touren zeigen, in welche Richtung sie gegangen wurden (ab Ortsnähe)")}">
            ${typeof rzIcon === "function" ? rzIcon("navigation", { size: 13 }) : "➤"} <span>${T("library.map_pfeile", "Pfeile")}</span></button>
        </div>
        <div class="lib-stats" id="lib-stats" hidden></div>
        <div class="lib-projwrap" id="lib-projwrap" hidden></div>
        <div class="lib-projwrap lib-vorlwrap" id="lib-vorlwrap" hidden></div>
        <div class="lib-projwrap lib-fotowrap" id="lib-fotowrap" hidden></div>
      </div>
    </section>

    <aside class="panel lib-detail" id="lib-detail"></aside>
  `;

  const $ = (id) => document.getElementById(id);
  const grid = $("lib-grid");

  // ── Hilfen ────────────────────────────────────────────────────────────
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fmtDate(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return String(iso).slice(0, 10);
    // Bewusst die eingestellte App-Sprache, nicht die Browser-Voreinstellung:
    // sonst steht in der deutschen Oberfläche plötzlich 07/24/2026.
    let loc;
    try { loc = (typeof i18nMeta === "function") ? i18nMeta().active : null; } catch (_) { loc = null; }
    return d.toLocaleDateString(loc || undefined, { year: "numeric", month: "2-digit", day: "2-digit" });
  }
  // 19.10.2026 — Datum einer Tour: der Tag in der Ortszeit ihres Startpunkts (`tag_lokal`), derselbe wie im
  // Datumsbaum — nicht `started_at` (UTC) in der Zeitzone dieses Rechners.
  function fmtTourDate(it) {
    if (!it || (!it.tag_lokal && !it.started_at)) return "—";
    if (typeof tourDatumJS !== "function") return fmtDate(it.started_at);
    let loc;
    try { loc = (typeof i18nMeta === "function") ? i18nMeta().active : null; } catch (_) { loc = null; }
    return tourDatumJS(it, null, loc) || "—";
  }
  const fmtKmVal = (m) => (typeof fmtKm === "function") ? fmtKm(m) : ((m / 1000).toFixed(1) + " km");
  const fmtDurVal = (s) => (typeof fmtDur === "function") ? fmtDur(s) : Math.round(s / 60) + " min";
  // Zahlen in der Sprache der OBERFLÄCHE, nicht in der des Systems. Genau das
  // war bei `fmtDate` schon einmal ein Fund: Sonst steht in der deutschen
  // Oberfläche „1,200 km" (englische Schreibweise), weil macOS auf Englisch
  // läuft — oder umgekehrt „1.200" in der englischen.
  const num = (n) => {
    let loc;
    try { loc = (typeof i18nMeta === "function") ? i18nMeta().active : null; }
    catch (_) { loc = null; }
    return Math.round(n || 0).toLocaleString(loc || undefined);
  };
  // 11.11.2026 (Klickrunde: „1 Touren hier“) — Tour/Touren nach einer Zahl; `einMehr` für Texte „Einzahl|Mehrzahl“.
  const tourenWort = (n) => (Math.round(+n || 0) === 1 ? T("library.tour_n", "Tour") : T("library.tours", "Touren"));
  // 11.11.2026 (Nutzer-Meldung, Marc: „mach den Strich, wenn keine Höhendaten da sind“) — Tour ohne Höhen
  // (z. B. aus einem Routenplaner): Aufstieg/Abstieg „—“ statt „0 m“, sonst wirkt sie wie eine flache Tour.
  // Nur wenn die Abfrage ele_max überhaupt mitliefert (null = keine Höhe), nie bei fehlendem Feld.
  const ohneHoehe = (it) => !!it && Object.prototype.hasOwnProperty.call(it, "ele_max") && it.ele_max == null;
  const hm = (it, wert, vor) => ohneHoehe(it) ? "—" : (vor || "") + num(wert) + " m";
  const einMehr = (txt, n) => { const t2 = String(txt).split("|"); return (Math.round(+n || 0) === 1 ? t2[0] : (t2[1] || t2[0])); };

  /** Der Bereich links entscheidet, WELCHE Touren überhaupt gemeint sind. */
  function scopeFilters() {
    const f = {};
    if (scope === "done") f.planned = false;
    else if (scope === "planned") f.planned = true;
    else if (scope === "fav") f.fav_only = true;
    else if (scope === "hidden") f.hidden_only = true;
    else if (scope === "missing") f.missing_only = true;
    else if (scope === "merged") f.merged_only = true;   // 23.08.2026 — zusammengeführte Tracks
    return f;
  }

  // 14.09.2026 — nach einem Import: diese Touren (geo_hash) oben zeigen (nur Reihenfolge).
  // Bleibt gesetzt, bis der Nutzer Bereich/Sammlung/Sortierung/Filter/Suche selbst ändert:
  // Seite 2 (nachladen) fragt mit offset gegen DIESELBE Reihenfolge — sonst überspringt sie
  // bei mehr als PAGE Touren Einträge und wiederholt die oben angehefteten.
  let _zuerstGeo = null;
  function zuerstGeoWeg() { _zuerstGeo = null; }
  function queryParams(extra) {
    const p = Object.assign({}, state, scopeFilters(), extra || {});
    if (_zuerstGeo && _zuerstGeo.length) p.zuerst_geo = _zuerstGeo.slice();
    if (!p.year) delete p.year;
    if (!p.activity) delete p.activity;
    if (!p.von) delete p.von;
    if (!p.bis) delete p.bis;
    if (!p.verz) delete p.verz;
    if (p.min_km == null) delete p.min_km;
    if (p.max_km == null) delete p.max_km;
    if (!p.collection_id) delete p.collection_id;
    if (!p.search) delete p.search;
    if (p.tags) p.tags = [p.tags]; else delete p.tags;   // Backend erwartet eine Liste (sonst Buchstabe für Buchstabe)
    return p;
  }

  /** Filter der Leiste OHNE Bereich und Sammlung — die Bestandszahlen neben
   *  den Bereichen dürfen sich nicht selbst wegfiltern („Geplante 0", während
   *  man im Bereich „Gemachte" steht). */
  function baseParams() {
    const p = Object.assign({}, state);
    delete p.collection_id;
    delete p.tags;          // Bestand ohne Schlagwort-Filter — sonst zeigte die Auswahl nur noch das gewählte Schlagwort
    if (!p.year) delete p.year;
    if (!p.activity) delete p.activity;
    if (!p.von) delete p.von;
    if (!p.bis) delete p.bis;
    if (!p.verz) delete p.verz;
    if (p.min_km == null) delete p.min_km;
    if (p.max_km == null) delete p.max_km;
    if (!p.search) delete p.search;
    return p;
  }

  // ── Laden ─────────────────────────────────────────────────────────────

  /* Nachladen beim Scrollen (Wunsch Beta-Tester, 4787 Touren):
   * Kacheln und Liste holen die erste Seite (PAGE) und hängen beim Scrollen
   * weitere an — vorher war nach 200 einfach Schluss, ohne Hinweis, und an den
   * Rest kam man nur über Filter. Karte und Statistik laden weiter alles auf
   * einmal, die haben keine Seiten. */
  let _hatMehr = false;      // es gibt noch nicht geladene Treffer
  let _laedtMehr = false;    // eine Nachlade-Abfrage läuft gerade

  // 22.08.2026 (Audit): Sequenznummer — zwei überlappende reload()s (Tippen +
  // Orts-Geocoding, Auto-Tick) ließen die ÄLTERE Antwort gewinnen.
  let _reloadSeq = 0;
  // Karte: Obergrenze für Geometrien über die Brücke (bei 100k Touren wären
  // das ~160 MB JSON); Statistik braucht gar keine Zeilen.
  const MAP_CAP = 5000;
  const _ortCache = new Map();   // Suchtext+Params → Antwort (Session)
  async function _ortSuche(text, params) {
    const key = text + "|" + JSON.stringify(params);
    if (_ortCache.has(key)) return _ortCache.get(key);
    const r = await api().library_search_place(text, params); // warte-ok: Suche beim Tippen — ein Sperrfenster schluckte Tastendrücke; veraltete Antworten verwirft _reloadSeq
    if (r && r.ok) _ortCache.set(key, r);
    return r;
  }
  async function reload() {
    const seq = ++_reloadSeq;
    // 12.10.2026 (Klicktest: nach dem Start war die Touren-Liste ein leerer Kasten, bis die erste Abfrage kam) — vorher
    // einmal zeichnen: noch nichts geladen → „Touren werden geladen …“ mit Ladeanzeige
    if (!_tourenGeladen && !_fotoView) { try { renderView(); } catch (e) { if (window.rzSwallow) rzSwallow(e, "library:laedt"); } }
    const res = await api().library_query(queryParams({
      limit: view === "map" ? MAP_CAP : (view === "stats" ? 1 : PAGE),
      with_thumbs: false,          // 22.08.2026: Bilder holt das Fenster gezielt (library_thumbs)
      with_geom: view === "map",
    }));
    if (_unmounted || seq !== _reloadSeq) return;
    if (!res.ok) { toast(res.error || T("library.abfrage_fehler", "Archiv-Abfrage fehlgeschlagen"), "error"); return; }
    _items = res.items || [];
    _total = res.total || 0;
    _ortAktiv = null;
    _tourenGeladen = true;

    // Die Suche andersherum: Der Begriff wird zusätzlich als ORT nachgeschlagen,
    // und was in der Gegend liegt, wird **direkt gezeigt**.
    //
    // Zwei Anläufe waren nötig. Erst sprang die Ortssuche nur an, wenn die
    // Textsuche leer blieb — falsch, denn „Teneriffa" trifft über den Dateinamen
    // 8 Touren, und die 163 auf der Insel blieben unsichtbar. Dann stand sie als
    // Angebot daneben, das man erst anklicken musste — auch falsch: wer
    // „Teneriffa" eintippt, will die Touren von Teneriffa sehen, nicht ein
    // Angebot. Jetzt zeigt die Liste die Gegend; der Hinweis oben sagt, dass es
    // die Gegend ist, und schaltet auf Wunsch zurück auf reine Textsuche.
    if (!_ortAus && (state.search || "").trim().length >= 3) {
      const ort = await _ortSuche(state.search.trim(), queryParams({
        limit: view === "map" ? MAP_CAP : (view === "stats" ? 1 : PAGE),
        with_thumbs: false,
        with_geom: view === "map",
        search: "",
      }));
      if (_unmounted || seq !== _reloadSeq) return;
      // Nur übernehmen, wenn die Gegend MEHR liefert als der Text — sonst zeigt
      // „wanderung" die eine Tour bei einem Ort, der wirklich Wanderung heißt.
      if (ort && ort.ok && ort.found && (ort.total || 0) > _total) {
        _ortAktiv = { name: ort.place, total: ort.total, textTreffer: _total,
                      bbox: ort.bbox };
        _items = ort.items || [];
        _total = ort.total || 0;
      }
    }
    // Wer den Bereich wechselt, soll rechts nicht die Tour von vorhin sehen —
    // die steht dann in keiner Liste mehr und wirkt wie ein Geist.
    if (_sel && !_items.some(i => i.path === _sel.path)) _sel = null;
    // Beim Betreten des Moduls die zuletzt gewählte Tour zurückholen — aber nur,
    // wenn sie in der aktuellen Liste auch wirklich steht. Sonst zeigte die
    // Detailspalte eine Tour, zu der es keine sichtbare Kachel gibt.
    if (!_sel && !_multi.size) {
      const gemerkt = store.get("sel", "");
      if (gemerkt) {
        const treffer = _items.find(i => i.path === gemerkt);
        if (treffer) _sel = treffer;
      }
    }
    // Nach dem Gegend-Zweig rechnen, nicht davor — der tauscht _items/_total aus.
    _hatMehr = (view === "cards" || view === "list" || view === "rows") && _items.length < _total;
    _laedtMehr = false;
    await reloadStats();
    if (_unmounted || seq !== _reloadSeq) return;
    renderHead();
    renderView();
    renderDetail();
    _suchMedien(seq);
  }

  /* 08.10.2026 (Beta-Tester: „mir ist ja Ort oder Jahr bekannt“) — wer im
     Touren-Archiv sucht, sieht über der Liste auch die Medien dazu: direkte Treffer (Dateiname, Ort-Tags …) und die
     Fotos/Clips der gefundenen Touren (auch der über die Gegend gefundenen). Getrennt von den Touren, ein Klick führt hin. */
  async function _suchMedien(seq) {
    const box = $("lib-such-medien"); if (!box) return;
    const text = (state.search || "").trim();
    if (text.length < 2 || _fotoView || _projView || _vorlView || view === "stats") { box.hidden = true; box.innerHTML = ""; return; }
    let r = null;
    try { r = await api().suche_gemeinsam(text, 0, 14, _items.slice(0, 30).map(i => i.path)); } catch (_) {}   // warte-ok: Streifen erscheint, sobald da
    if (_unmounted || seq !== _reloadSeq || !r || !r.ok) return;
    const m = r.medien || [];
    if (!m.length) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    box.innerHTML = `<span class="lib-such-medien-titel">📷 ${esc(T("suche.medien_zu", "{n} Fotos und Clips zu „{q}“", { n: (r.n_medien || m.length).toLocaleString(rzSprachCode()), q: text }))}</span>
      <span class="lib-such-medien-bilder">${m.map((x, i) => `<button type="button" class="lib-such-bild${x.art === "video" ? " ist-video" : ""}" data-i="${i}" title="${esc((x.dateiname || "") + (x.tour ? " · " + x.tour : ""))}"><span></span></button>`).join("")}</span>
      <button type="button" class="btn btn-sm" id="lib-such-medien-alle">${esc(T("suche.alle_ansehen", "Alle ansehen"))} ▸</button>`;
    const touren = r.touren || [];
    const zuTour = (pfad) => {
      const x = m.find(y => y.path === pfad);
      const t = x && x.tour ? touren.find(y => y.name === x.tour) : (touren.length === 1 ? touren[0] : null);
      if (t && window.rzTourSeite) window.rzTourSeite.oeffnen({ geo_hash: t.geo_hash, path: t.path, name: t.name }, pfad);
      else if (window.rzFotos && window.rzFotos.gross) window.rzFotos.gross(pfad, m.map(y => ({ path: y.path, art: y.art, dateiname: y.dateiname, tag_lokal: y.tag_lokal })));
    };
    box.querySelectorAll(".lib-such-bild").forEach(b => { b.onclick = () => zuTour(m[+b.dataset.i].path); });
    $("lib-such-medien-alle").onclick = () => {
      if (touren.length === 1 && window.rzTourSeite) { window.rzTourSeite.oeffnen({ geo_hash: touren[0].geo_hash, path: touren[0].path, name: touren[0].name }); return; }
      fotoViewSetzen(true);
      setTimeout(() => { if (window.rzFotos && window.rzFotos.zeigeTouren) window.rzFotos.zeigeTouren(text); }, 300);
    };
    let t2 = null; try { t2 = await api().fotos_thumbs(m.map(x => x.path), false); } catch (_) {}   // warte-ok: Flächen stehen schon
    if (!t2 || !t2.ok || !box.isConnected) return;
    m.forEach((x, i) => { const u = t2.thumbs && t2.thumbs[x.path]; const el = box.querySelector(`.lib-such-bild[data-i="${i}"] span`); if (u && el) el.style.backgroundImage = `url("${u}")`; });
  }

  /** Die nächste Seite holen und ANHÄNGEN — mit denselben Filtern wie die
   *  Liste, einschließlich einer aktiven Gegend-Suche (bbox statt Text). */
  async function nachladen() {
    if (!_hatMehr || _laedtMehr || _unmounted) return;
    // 15.11.2026 (Nutzer: Schlagwort mit 437 Touren, „Zeile mit Kartenbild“ zeigte nur 200) — die Zeilen-Ansicht
    // (Standard seit der Umstellung) war hier nicht dabei und lud nie nach, obwohl ihr Scroll-Hörer es versuchte
    if (view !== "cards" && view !== "list" && view !== "rows") return;
    _laedtMehr = true;
    const ort = _ortAktiv ? { search: "", bbox: _ortAktiv.bbox } : {};
    const res = await api().library_query(queryParams(Object.assign({
      limit: PAGE, offset: _items.length, with_thumbs: false,
    }, ort)));
    _laedtMehr = false;
    if (_unmounted || !res || !res.ok) return;
    const neu = res.items || [];
    if (!neu.length) { _hatMehr = false; return; }
    const start = _items.length;
    _items = _items.concat(neu);
    _hatMehr = _items.length < (res.total || _total);
    // 22.08.2026: Fenster-Rendering — nur der sichtbare Ausschnitt steht im DOM,
    // ein Neuaufbau ist deshalb billig; der untere Platzhalter wächst mit.
    void start;
    if (view === "cards") renderGrid(); else if (view === "rows") renderRows(); else renderList();
  }

  /** Kurz vor dem Ende der Scrollbahn die nächste Seite anstoßen. */
  function scrollNachladen(el) {
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 600) nachladen();
  }

  async function reloadStats() {
    // ⚠️ Zeigt die Liste eine Gegend, muss die Statistik dieselbe Gegend meinen.
    // Erste Version ließ sie auf der Textsuche stehen: die Kacheln zeigten 89
    // Touren, die Seitenleiste behauptete 4, und die Kilometer daneben gehörten
    // zu den 4. Gemeldet mit Bildschirmfoto — und es sah aus wie ein Zählfehler,
    // war aber schlicht eine zweite, andere Abfrage.
    const ortFilter = _ortAktiv ? { search: "", bbox: _ortAktiv.bbox } : {};
    const [s, base] = await Promise.all([
      api().library_stats(queryParams(ortFilter)),
      api().library_stats(Object.assign(baseParams(), ortFilter)),
    ]);
    if (_unmounted) return;
    _stats = s;
    _base = base || s;
    fillYearOptions();
    fillActivityOptions();
    fillTagOptions();
    renderScopes();
    baeumeLaden();
  }

  // ── „Nach Datum" und „Nach Ordner" (04.10.2026) ──────────────────────────
  // Marc: „wäre das für die Touren nicht auch sinnvoll? … dort einfach genau gleich wie bei Fotos … also auch Ordner
  // und Datum". Bausteine aus ui/js/util.js (rzBaum) — synchron zu ui/js/fotos.js, dieselbe Klick-Regel: Jahr/Monat
  // bzw. Ordner mit Unterordnern klappen um (auf = zeigen, zu = Auswahl darin aufheben), Tag/Blatt wählen ab/an.
  // Datum = der vorhandene Zeitraum-Filter (von/bis, Feld zeigt dann „eigener Zeitraum"); Ordner = `verz`.
  const TB_DB_KEY = "rz-touren-datumsbaum", TB_OB_KEY = "rz-touren-ordnerbaum";
  const tbDbOffen = rzBaum.offenLaden(TB_DB_KEY), tbObOffen = rzBaum.offenLaden(TB_OB_KEY);
  let _tbDbAnker = null;   // ⇧-Klick in „Nach Datum“: zuletzt normal angeklickte Zeile
  let tbTage = null, tbOrdner = null, tbSeq = 0;
  /** Lesbare Namen für die App-eigenen Ordner (Importe, Zusammengeführtes); sonst der letzte Ordnername. */
  function tbWurzelText(p) {
    const n = String(p).split(/[\\/]/).filter(Boolean).pop() || p;
    const intern = { import: T("library.ob_import", "Importiert"),
                     projekt_importe: T("library.ob_projekt_importe", "Aus Projekten importiert"),
                     zusammengefuehrt: T("library.ob_zusammen", "Zusammengeführt") };
    return (/Reisezoom GPS Studio/.test(p) && intern[n]) ? intern[n] : n;
  }
  function tbOrdnerText(pfad) { return rzBaum.ordnerText(pfad, (tbOrdner && tbOrdner.wurzeln) || [], tbWurzelText); }
  async function baeumeLaden() {
    const seq = ++tbSeq;
    const p = queryParams();
    const [d, o] = await Promise.all([
      api().library_datumsbaum(p).catch(() => null),
      api().library_ordnerbaum(p).catch(() => null),
    ]);
    if (seq !== tbSeq || _unmounted) return;
    tbTage = (d && d.ok) ? d.tage || [] : [];
    tbOrdner = (o && o.ok) ? o : null;
    baeumeZeichnen();
  }
  function baeumeZeichnen() {
    const box = $("lib-baeume");
    if (!box) return;
    const dAuf = tbDbOffen.has("wurzel"), oAuf = tbObOffen.has("wurzel");
    const ordnerZeilen = tbOrdner ? rzBaum.ordnerHtml(tbOrdner, tbObOffen, state.verz, tbWurzelText) : "";
    box.innerHTML =
      rzBaum.kopfHtml("lib-db-kopf", dAuf, SI("calendar", 14), T("fotos.nach_datum", "Nach Datum"))
      + `<div class="foto-datumsbaum" id="lib-datumsbaum"${dAuf ? "" : " hidden"}>${(tbTage || []).length
          ? rzBaum.datumHtml(tbTage, tbDbOffen, state.von, state.bis)
          : `<div class="lib-nav-hint">${esc(T("library.nach_datum_leer", "Keine Touren mit Datum."))}</div>`}</div>`
      + rzBaum.kopfHtml("lib-ob-kopf", oAuf, SI("folder", 14), T("fotos.nach_ordner", "Nach Ordner"))
      + `<div class="foto-datumsbaum" id="lib-ordnerbaum"${oAuf ? "" : " hidden"}>${ordnerZeilen
          || `<div class="lib-nav-hint">${esc(T("library.nach_ordner_leer", "Keine Touren in beobachteten Ordnern."))}</div>`}</div>`;
    $("lib-db-kopf").onclick = () => { if (tbDbOffen.has("wurzel")) tbDbOffen.delete("wurzel"); else tbDbOffen.add("wurzel"); rzBaum.offenMerken(TB_DB_KEY, tbDbOffen); baeumeZeichnen(); };
    $("lib-ob-kopf").onclick = () => { if (tbObOffen.has("wurzel")) tbObOffen.delete("wurzel"); else tbObOffen.add("wurzel"); rzBaum.offenMerken(TB_OB_KEY, tbObOffen); baeumeZeichnen(); };
    box.querySelectorAll("[data-dbauf]").forEach(b => {
      b.onclick = (e) => { e.stopPropagation(); const k = b.dataset.dbauf; if (tbDbOffen.has(k)) tbDbOffen.delete(k); else tbDbOffen.add(k); rzBaum.offenMerken(TB_DB_KEY, tbDbOffen); baeumeZeichnen(); };
    });
    box.querySelectorAll("[data-obauf]").forEach(b => {
      b.onclick = (e) => { e.stopPropagation(); const k = b.dataset.obauf; if (tbObOffen.has(k)) tbObOffen.delete(k); else tbObOffen.add(k); rzBaum.offenMerken(TB_OB_KEY, tbObOffen); baeumeZeichnen(); };
    });
    box.querySelectorAll("[data-dbwahl]").forEach(b => {
      b.onmousedown = (e) => { if (e.shiftKey) e.preventDefault(); };   // ⇧-Klick markiert sonst Text
      b.onclick = (e) => {
        // 12.10.2026 (Marc) — ⇧-Klick: Zeitraum von der zuletzt angeklickten Zeile bis hier
        const neu = rzBaum.datumKlick(b.dataset.dbwahl, tbDbOffen, state.von, state.bis, { shift: e.shiftKey, anker: _tbDbAnker });
        _tbDbAnker = neu.anker;
        rzBaum.offenMerken(TB_DB_KEY, tbDbOffen);
        if ($("lib-range")) $("lib-range").value = neu.von ? "eigen" : "";
        zeitraumSetzen(neu.von, neu.bis);
        baeumeZeichnen();   // Audit C-7: Klappen/Markierung sofort, die Zahlen kommen mit dem Neuladen
      };
    });
    box.querySelectorAll("[data-obwahl]").forEach(b => {
      b.onclick = () => {
        const k = b.dataset.obwahl;
        const hatKinder = !!box.querySelector(`[data-obauf="${CSS.escape(k)}"]`);
        const neu = rzBaum.ordnerKlick(k, hatKinder, tbObOffen, state.verz);
        rzBaum.offenMerken(TB_OB_KEY, tbObOffen);
        setFilter("verz", neu);
        zuerstGeoWeg();
        reload();
        baeumeZeichnen();   // Audit C-7: sofort, nicht erst nach der Antwort
      };
    });
    const chip = $("lib-ob-chip");
    if (chip) {
      chip.hidden = !state.verz;
      chip.textContent = state.verz ? "📁 " + tbOrdnerText(state.verz) + " ✕" : "";
      if (state.verz) chip.title = tbOrdnerText(state.verz) + " — " + T("fotos.ob_chip_weg", "Ordnerfilter aufheben");   // Audit C-13: voller Pfad, der Chip selbst kürzt
      chip.onclick = () => { setFilter("verz", null); zuerstGeoWeg(); reload(); };
    }
  }

  function _ladePlatz() {
    return `<div class="lib-nav-hint lib-laedt"><span class="ass-spinner"></span> ${esc(T("library.nav_laden", "wird geladen …"))}</div>`;
  }
  async function reloadCollections() {
    const res = await api().library_collections();
    if (_unmounted) return;
    _collections = (res && res.collections) || [];
    // Gemerkte Sammlung, die es nicht mehr gibt (gelöscht, andere Bibliothek):
    // zurück in den ganzen Bestand, statt eine leere Liste zu zeigen, deren
    // Grund niemand sieht.
    if (state.collection_id && !_collections.some(c => c.id === state.collection_id)) {
      state.collection_id = 0;
      store.set("collection_id", "0");
      if (state.sort === "collection") setFilter("sort", gemerkterSort());
    }
    renderCollections();
  }

  async function reloadFolders() {
    const res = await api().library_folders();
    if (_unmounted) return;
    _folders = (res && res.folders) || [];
    const hint = $("lib-nav-hint");
    if (hint) {
      hint.innerHTML = _folders.length
        ? _folders.map(f => `<div title="${esc(f.path)}">${esc(f.path.split(/[\\/]/).pop())} · ${f.n_tracks}</div>`).join("")
        : `<div class="lib-nav-warn">${T("library.no_folders_short", "Noch kein Ordner eingelesen")}</div>`;
    }
  }

  // ── Seitenleiste ──────────────────────────────────────────────────────
  function renderScopes() {
    const b = _base || _stats || {};
    { const z = $("lib-nav-zahl"); if (z && b.n_tracks != null) z.textContent = einMehr(T("library.nav_zahl", "{n} Tour · {km} km|{n} Touren · {km} km"), b.n_tracks).replace("{n}", num(b.n_tracks)).replace("{km}", num(b.total_km)); }
    const items = [
      ["all", "library", T("library.scope_all", "Alle Touren")],
      ["done", "circle-check", T("library.scope_done", "Gemachte")],
      ["planned", "flag", T("library.scope_planned", "Geplante")],
      ["fav", "star", T("library.scope_fav", "Favoriten")],
    ];
    // 23.08.2026 — Zusammengeführte Mehr-Touren-Tracks: eigener Bereich, damit
    // ihre Kilometer nicht ein zweites Mal in Liste und Statistik landen.
    if ((b.n_merged || 0) > 0) items.push(["merged", "merge", T("library.scope_merged", "Zusammengefügt")]);
    if ((b.n_hidden || 0) > 0) items.push(["hidden", "eye-off", T("library.scope_hidden", "Ausgeblendete")]);
    // Nur zeigen, wenn es tatsächlich unerreichbare Touren gibt — sonst wäre es
    // ein Bereich, den niemand versteht, weil er immer leer ist.
    if ((b.n_missing || 0) > 0) items.push(["missing", "link", T("library.scope_missing", "Nicht erreichbar")]);
    // Die Zahlen sind Bestände, keine Trefferzahlen: sie kommen aus der
    // Statistik OHNE Bereichs-Filter und ändern sich deshalb nur, wenn oben
    // ein Jahr, eine Art oder eine Suche eingegrenzt wird.
    const count = (k) => {
      if (k === "all") return b.n_tracks != null ? b.n_tracks : "";
      if (k === "done") return b.done ? b.done.n : "";
      if (k === "planned") return b.planned ? b.planned.n : "";
      if (k === "fav") return b.n_fav || "";
      if (k === "merged") return b.n_merged || "";
      if (k === "hidden") return b.n_hidden || "";
      if (k === "missing") return b.n_missing || "";
      return "";
    };
    $("lib-scopes").innerHTML = items.map(([k, ico, label]) => `
      <button class="lib-nav-item${scope === k ? " is-on" : ""}" data-scope="${k}" type="button">
        <span class="lib-nav-ico">${SI(ico, 15)}</span><span class="lib-nav-lbl">${esc(label)}</span>
        <span class="lib-nav-n">${count(k)}</span>
      </button>`).join("");
    $("lib-scopes").querySelectorAll("[data-scope]").forEach(b => {
      b.onclick = () => {
        scope = b.dataset.scope; store.set("scope", scope);
        state.collection_id = 0;
        store.set("collection_id", "0");
        zuerstGeoWeg();
        renderCollections(); reload();
      };
    });
  }

  function renderCollections() {
    const box = $("lib-cols");
    box.innerHTML = _collections.length
      ? _collections.map(c => `
          <button class="lib-nav-item${state.collection_id === c.id ? " is-on" : ""}" data-col="${c.id}" type="button"
                  title="${esc(T("library.col_menu_hint", "Klick zeigt nur diese Sammlung · Rechtsklick öffnet die Verwaltung"))}">
            <span class="lib-nav-ico">${SI("folder", 15)}</span>
            <span class="lib-nav-lbl">${esc(c.name)}</span>
            <span class="lib-nav-n">${c.n}</span>
            <span class="lib-nav-menu" data-colmenu="${c.id}" title="${esc(T("library.col_manage", "Sammlung verwalten"))}">⋯</span>
          </button>`).join("")
      : `<div class="lib-nav-empty">${T("library.col_none", "Noch keine Sammlung angelegt.")}</div>`;
    box.querySelectorAll("[data-col]").forEach(b => {
      const id = parseInt(b.dataset.col, 10);
      b.onclick = () => {
        // Zweiter Klick auf dieselbe Sammlung hebt die Auswahl wieder auf.
        state.collection_id = state.collection_id === id ? 0 : id;
        store.set("collection_id", String(state.collection_id));
        // Beim Verlassen einer Sammlung zurück auf die gemerkte Sortierung,
        // nicht stumpf auf „Neueste zuerst".
        state.sort = state.collection_id ? "collection" : gemerkterSort();
        sortAnzeigen();
        zuerstGeoWeg();
        renderCollections(); reload();
      };
      b.oncontextmenu = (e) => { e.preventDefault(); openCollectionMenu(id); };
      // Das Ablegen läuft über das eigene Ziehen (siehe _ziehStarten/_ziehBeenden
      // in bindItemClicks) — es findet diese Schaltfläche über elementFromPoint.
      // Kein natives Drag-and-Drop: das schluckt die Mausereignisse.
    });
    // 28.08.2026 (Marc: „rechtsklick geht nicht"): Verwaltung zusätzlich über
    // einen sichtbaren ⋯-Knopf — Rechtsklick bleibt, ist aber nicht mehr der
    // einzige (und unauffindbare) Weg. stopPropagation, sonst würde der Klick
    // die Sammlung zugleich als Filter ein-/ausschalten.
    box.querySelectorAll("[data-colmenu]").forEach(sp => {
      sp.onclick = (e) => { e.stopPropagation(); openCollectionMenu(parseInt(sp.dataset.colmenu, 10)); };
    });
  }

  // ── Kopfzeile ─────────────────────────────────────────────────────────
  function scopeTitle() {
    const col = _collections.find(c => c.id === state.collection_id);
    if (col) return col.name;
    return scope === "merged" ? T("library.scope_merged", "Zusammengefügt")
      : scope === "done" ? T("library.scope_done", "Gemachte")
      : scope === "planned" ? T("library.scope_planned", "Geplante")
      : scope === "fav" ? T("library.scope_fav", "Favoriten")
      : scope === "hidden" ? T("library.scope_hidden", "Ausgeblendete")
      : scope === "missing" ? T("library.scope_missing", "Nicht erreichbar")
      : T("library.scope_all", "Alle Touren");
  }

  function renderHead() {
    const s = _stats || {};
    // 10.09.2026 (Echt-Test): der Track-Check-Lauf ruft das auch nach einem
    // Modulwechsel — dann gibt es die Kopfzeile nicht mehr.
    if (_unmounted || !$("lib-head")) return;
    $("lib-head").innerHTML = `
      <span class="lib-head-count">${_total} ${tourenWort(_total)}</span>
      <span class="lib-head-title">${esc(scopeTitle())}</span>
      ${(state.collection_id && window.rzTourSeite && _items.length > 1) ? `<button type="button" class="btn btn-sm lib-head-reise" id="lib-reise-seite" title="${esc(T("reise.seite_tip", "Alle Touren dieser Sammlung auf einer Karte, mit allen Fotos und Clips"))}">🗺 ${T("reise.seite", "Reise-Seite")} ▸</button>` : ""}
      ${s.total_km ? `<span class="lib-head-sub">${num(s.total_km)} km · ${num(s.total_ascent_m)} ${T("library.ascent", "Höhenmeter")} · ${num(s.total_hours)} ${T("library.hours_moving_kurz", "Std. in Bewegung")}</span>` : ""}
      ${(scope === "all" && s.planned && s.planned.n) ? `<span class="lib-head-mix">${s.done.n} ${T("library.done_short", "gemacht")} · ${s.planned.n} ${T("library.planned_n", "geplant")}</span>` : ""}
      ${_autoThumbs ? `<span class="lib-head-auto">🗺️ ${T("library.map_thumbs_auto", "Kartenbilder werden geladen")} ${_autoThumbs.done || 0}/${_autoThumbs.total || "?"}</span>` : ""}
      ${_ortAktiv ? `<button class="lib-head-ort is-on" id="lib-ort-aus" type="button" title="${T("library.area_off", "Nur Treffer im Text zeigen")}">📍 ${T("library.found_area", "Gegend")}: <b>${esc(_ortAktiv.name.split(",")[0])}</b> — ${_total} ${einMehr(T("library.tours_here", "Tour hier|Touren hier"), _total)}${_ortAktiv.textTreffer ? ` · ${_ortAktiv.textTreffer} ${T("library.by_name", "über den Namen")}` : ""} ✕</button>` : ""}
      ${_autoPlaces ? `<span class="lib-head-auto">📍 ${T("library.places_auto", "Gegenden werden benannt")} ${_autoPlaces.done || 0}/${_autoPlaces.total || "?"}</span>` : ""}
      ${_checkLauf ? `<span class="lib-head-check">${T("trackcheck.progress", "🩺 Track-Check: prüfe {done} von {total}")
          .replace("{done}", _checkLauf.done || 0).replace("{total}", _checkLauf.total || "?")}
          <button type="button" id="lib-check-stop">${T("trackcheck.cancel", "Abbrechen")}</button></span>` : ""}
      ${(!_checkLauf && _checkErgebnis) ? `<span class="lib-head-check is-done" id="lib-check-ergebnis">${esc(_checkErgebnis)}</span>` : ""}
      ${s.n_failed ? `<button class="lib-head-warn${s.n_nogps === s.n_failed ? " is-calm" : ""}" id="lib-show-errors">${s.n_failed} ${
        // Ist ALLES nur „ohne Koordinaten" (Rolle, Halle, Kraftraum), dann ist
        // nichts kaputt — dann darf hier auch nicht „nicht lesbar" stehen.
        s.n_nogps === s.n_failed
          ? T("library.no_track_n", "Datei(en) ohne Strecke")
          : T("library.unreadable", "Datei(en) nicht lesbar")}</button>` : ""}
    `;
    const rs = $("lib-reise-seite");
    if (rs) rs.onclick = () => { const col = _collections.find(c => c.id === state.collection_id); window.rzTourSeite.oeffnenReise(_items.map(i => i.path), col ? col.name : ""); };
    const eb = $("lib-show-errors");
    // Nicht `= showErrors`: dann käme das Klick-Ereignis als erstes Argument an
    // und wäre als „auch weggeräumte zeigen" wahr.
    if (eb) eb.onclick = () => showErrors(false);
    const aus = $("lib-ort-aus");
    if (aus) aus.onclick = () => { _ortAus = true; reload(); };
    const cs = $("lib-check-stop");
    if (cs) cs.onclick = () => { api().library_track_check_stop().catch(() => {}); };
  }

  /** 09.10.2026 — Schlagwörter aus der Statistik; das gewählte bleibt immer in der Liste.
   *  11.11.2026 (Nutzer-Meldung: „alphabetisch sortiert … bei vielen Stichworten“; Marc: „wählen, wie sortiert wird“):
   *  Knopf daneben schaltet A–Z (Standard, natürlich: OA8 < OA10, Groß/klein und Akzente egal) ↔ Häufigste zuerst,
   *  gemerkt. Die frühere Grenze von 80 Einträgen ist weg — bei vielen Stichworten fehlten die seltenen ganz. */
  const _tagVergleich = (() => {
    try { const c = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }); return (a, b) => c.compare(a, b); }
    catch (_) { return (a, b) => String(a).localeCompare(String(b)); }
  })();
  const _tagSortHaeufig = () => store.get("tag_sort", "az") === "haeufig";
  // Nach dem Vergeben eines Schlagworts die Statistik nachladen, damit der Filter es gleich anbietet.
  const _statsBald = debounce(() => { reloadStats().catch(() => {}); }, 600);
  function fillTagOptions() {
    const sel = $("lib-tags"); if (!sel) return;
    const liste = ((_base && _base.tags) || (_stats && _stats.tags) || []).slice();
    if (state.tags && !liste.some(([t]) => t === state.tags)) liste.push([state.tags, 0]);
    if (_tagSortHaeufig()) liste.sort((a, b) => (b[1] - a[1]) || _tagVergleich(a[0], b[0]));
    else liste.sort((a, b) => _tagVergleich(a[0], b[0]));
    sel.innerHTML = `<option value="">${T("library.all_tags", "Alle Schlagwörter")}</option>` +
      liste.map(([t, n]) => `<option value="${esc(t)}"${state.tags === t ? " selected" : ""}>${esc(t)}${n ? ` (${n})` : ""}</option>`).join("");
    sel.disabled = !liste.length;
    const k = $("lib-tags-sort");
    if (k) {
      const h = _tagSortHaeufig();
      const titel = h ? T("library.tags_sort_haeufig", "Häufigste zuerst — klicken: A–Z")
                      : T("library.tags_sort_az", "Schlagwörter A–Z — klicken: häufigste zuerst");
      k.innerHTML = SI(h ? "arrow-down-wide-narrow" : "arrow-down-a-z", 15);
      k.title = titel; k.setAttribute("aria-label", titel);
      k.setAttribute("aria-pressed", h ? "true" : "false");
      k.disabled = sel.disabled;
    }
  }
  function fillYearOptions() {
    const sel = $("lib-year");
    const years = (_stats && _stats.years) || [];
    sel.innerHTML = `<option value="0">${T("library.all_years", "Alle Jahre")}</option>` +
      years.slice().reverse().map(y =>
        `<option value="${y.year}"${state.year === y.year ? " selected" : ""}>${y.year} (${y.n})</option>`).join("");
    jahrSpiegeln();
  }
  // Audit K-7 (05.10.2026): Klick auf „2026" im Datumsbaum setzt den Zeitraum 01.01.–31.12.2026, das (gesperrte)
  // Jahres-Feld stand aber auf „Alle Jahre" — zwei Anzeigen, die sich widersprachen. Ist der Zeitraum genau ein
  // Kalenderjahr, zeigt das Feld dieses Jahr.
  function jahrSpiegeln() {
    const sel = $("lib-year");
    if (!sel) return;
    const m = /^(\d{4})-01-01$/.exec(state.von || "");
    const ganzesJahr = m && (state.bis || "").startsWith(m[1] + "-12-31");
    if (ganzesJahr && [...sel.options].some(o => o.value === m[1])) sel.value = m[1];
    else if (state.von || state.bis) sel.value = "0";
  }
  function fillActivityOptions() {
    const sel = $("lib-act");
    const acts = ((_stats && _stats.activities) || []).filter(a => a.activity);
    sel.innerHTML = `<option value="">${T("library.all_activities", "Alle Arten")}</option>` +
      // Sammelposten zuerst, und nur wenn mindestens zwei Arten der Gruppe
      // wirklich vorkommen — bei jemandem mit nur einem Rad wäre „Alles mit dem
      // Rad" eine Zeile, die nichts zusätzlich beantwortet.
      Object.entries(ACT_GROUPS).map(([g, arten]) => {
        const treffer = acts.filter(a => arten.includes(a.activity));
        if (treffer.length < 2) return "";
        const n = treffer.reduce((x, a) => x + (a.n || 0), 0);
        const wert = "grp:" + g;
        return `<option value="${wert}"${state.activity === wert ? " selected" : ""}>${
          esc(GROUP_LABELS[g])} (${n})</option>`;
      }).join("") +
      acts.map(a => `<option value="${esc(a.activity)}"${state.activity === a.activity ? " selected" : ""}>${esc(ACT_LABELS[a.activity] || a.activity)} (${a.n})</option>`).join("");
  }

  /* ══ PROJEKTE-Ansicht (E1 + v0.9.606) ═══════════════════════════════════
   * Marc, 29.08.2026: „lass den [Umschalter] immer da unten … wechsel nur die
   * ansicht da unten. die projekte können ja auch filter gebrauchen …
   * touren und projekte werden ähnlich organisiert." — Projekte sind eine
   * gleichwertige Archiv-Ansicht: gleiche Filterzeile (Suche wirkt), eigene
   * Bereiche links (Status statt Jahr/Art), Karten-Raster rechts.
   * Öffnen springt ins zuletzt benutzte Modul (Q22). */
  let _projView = false;
  const _projMulti = new Set();   // 31.08.2026 (Beta-Tester): Mehrfachauswahl zum Löschen
  let _projekte = [];
  let _projScope = "alle";  // alle | aktiv | idee | fertig | auto
  const _projThumbCache = {};   // pid → data-URL (Sitzungs-Cache)
  let _projSel = "";            // v0.9.623 — gewähltes Projekt (Detailspalte)
  let _projFilterGh = "";   // Detailspalte: „Projekte dieser Tour" zeigen

  // 11.09.2026 — dritte Ansicht „Vorlagen" (nicht gemerkt: man startet in
  // Projekten oder Touren, Vorlagen sind ein bewusster Abstecher).
  let _vorlView = false;
  // 12.09.2026 — vierter Zustand: der Foto-Bestand. Wie Vorlagen
  // nicht gemerkt; man kommt der Touren wegen ins Archiv.
  let _fotoView = false;
  window.__rzLibAnsicht = () => ({ foto: _fotoView, proj: _projView, vorl: _vorlView, touren: _tourenGeladen, nachFort: _fotoNachFortsetzen });   // Prüfstand
  function fotoViewSetzen(an) {
    _fotoView = !!an;
    if (_fotoView) { _projView = false; _vorlView = false; }
    // Gemerkt wie die Projekt-Ansicht: Wer zuletzt bei den Fotos war, landet
    // beim nächsten Start wieder dort (Marc, 12.09.2026).
    store.setJson("fotoview", _fotoView);
    if (_fotoView) store.setJson("projview", false);
    const bar = document.querySelector(".lib-bar");
    if (bar) bar.classList.toggle("proj-mode", _projView || _vorlView || _fotoView);
    if (bar) bar.classList.toggle("foto-mode", _fotoView);   // 04.10.2026 — oberes Suchfeld aus, Fotos suchen in ihrer Leiste
    [["lib-seg-fotos", _fotoView], ["lib-seg-vorlagen", _vorlView],
     ["lib-seg-projekte", _projView],
     ["lib-seg-touren", !_projView && !_vorlView && !_fotoView]].forEach(([id, an2]) => {
      const b = document.getElementById(id);
      if (b) b.classList.toggle("is-on", !!an2);
    });
    [["lib-nav-fotos", _fotoView], ["lib-nav-vorlagen", _vorlView],
     ["lib-nav-projekte", _projView],
     ["lib-nav-touren", !_projView && !_vorlView && !_fotoView]].forEach(([id, an2]) => {
      const n = document.getElementById(id);
      if (n) n.hidden = !an2;
    });
    if (_fotoView && window.rzFotos) {
      window.rzFotos.mount(document.getElementById("lib-fotowrap"),
                           document.getElementById("lib-nav-fotos"));
    } else if (!_fotoView && window.rzFotos) {
      window.rzFotos.unmount();
    }
    renderView();
  }
  // 13.09.2026 (Echt-App-Test): Wer von den Fotos zu Projekten oder Vorlagen wechselte,
  // behielt den Foto-Bereich unten in der Seitenleiste — abgemeldet, aber sichtbar.
  function _fotoBereichAus() {
    const nf = document.getElementById("lib-nav-fotos");
    if (nf) nf.hidden = true;
    const sf = document.getElementById("lib-seg-fotos");
    if (sf) sf.classList.remove("is-on");
  }
  const _LIB_ANSICHT = "rz-lib-ansicht";
  function _libAnsicht() { try { return Object.assign({ links: true, rechts: true }, JSON.parse(localStorage.getItem(_LIB_ANSICHT) || "{}")); } catch (_) { return { links: true, rechts: true }; } }
  function _libAnsichtAnwenden() {
    const a = _libAnsicht(), mb = document.getElementById("module-body");
    if (mb) { mb.classList.toggle("lib-ohne-links", !a.links); mb.classList.toggle("lib-ohne-rechts", !a.rechts); }
    document.querySelectorAll("[data-lib-ansicht]").forEach(b => { const k = b.dataset.libAnsicht; b.classList.toggle("an", !!a[k]); b.setAttribute("aria-pressed", a[k] ? "true" : "false"); });
    setTimeout(() => { try { window.dispatchEvent(new Event("resize")); } catch (_) {} }, 30);
  }
  function _kopfzeileFuellen() {
    const links = document.getElementById("mod-header-gpx"), rechts = headerActions || document.getElementById("mod-header-actions");
    const kopf = links && links.closest(".module-header");
    const bar = body.querySelector(".lib-bar");
    if (!links || !rechts || !kopf || !bar) return;
    kopf.classList.add("lib-kopf");
    const seg = bar.querySelector(".pmgr-seg"), bib = bar.querySelector("#lib-bibname"), views = bar.querySelector(".lib-views");
    if (seg) links.appendChild(seg);
    if (bib) links.appendChild(bib);
    if (views) rechts.appendChild(views);
    const knoepfe = document.createElement("div");
    knoepfe.className = "lib-ansicht";
    knoepfe.innerHTML = `<button type="button" class="ansicht-knopf" data-lib-ansicht="links" title="${esc(T("library.ansicht_links", "Linke Leiste ein-/ausblenden"))}"><span class="ak-seite"></span></button>
      <button type="button" class="ansicht-knopf" data-lib-ansicht="rechts" title="${esc(T("library.ansicht_rechts", "Rechte Spalte ein-/ausblenden"))}"><span class="ak-rechts"></span></button>
      <span id="lib-ansicht-extra"></span>`;
    rechts.appendChild(knoepfe);
    knoepfe.querySelectorAll("[data-lib-ansicht]").forEach(b => { b.onclick = () => { const a = _libAnsicht(); a[b.dataset.libAnsicht] = !a[b.dataset.libAnsicht]; try { localStorage.setItem(_LIB_ANSICHT, JSON.stringify(a)); } catch (_) {} _libAnsichtAnwenden(); b.blur(); }; });
    // Projekt-/Foto-Ansicht blendet in der alten Zeile alles außer Bereichen und Suche aus — die Ansichten oben ebenso
    const spiegeln = () => { kopf.classList.toggle("lib-proj-mode", bar.classList.contains("proj-mode")); kopf.classList.toggle("lib-foto-mode", bar.classList.contains("foto-mode")); };
    spiegeln();
    new MutationObserver(spiegeln).observe(bar, { attributes: true, attributeFilter: ["class"] });
    _libAnsichtAnwenden();
  }
  function vorlViewSetzen(an) {
    _vorlView = !!an;
    if (_vorlView) _projView = false;
    if (_vorlView && _fotoView) { _fotoView = false; if (window.rzFotos) window.rzFotos.unmount(); }
    if (_vorlView) _fotoBereichAus();
    if (_vorlView) store.setJson("fotoview", false);
    const bar = document.querySelector(".lib-bar");
    if (bar) bar.classList.toggle("proj-mode", _projView || _vorlView);
    if (bar) bar.classList.remove("foto-mode");
    const sv = document.getElementById("lib-seg-vorlagen");
    const sp = document.getElementById("lib-seg-projekte");
    const st = document.getElementById("lib-seg-touren");
    if (sv) sv.classList.toggle("is-on", _vorlView);
    if (sp) sp.classList.toggle("is-on", _projView);
    if (st) st.classList.toggle("is-on", !_projView && !_vorlView);
    const nv = document.getElementById("lib-nav-vorlagen");
    const np = document.getElementById("lib-nav-projekte");
    const nt = document.getElementById("lib-nav-touren");
    if (nv) nv.hidden = !_vorlView;
    if (np) np.hidden = !_projView;
    if (nt) nt.hidden = _projView || _vorlView;
    renderView();
  }
  function projViewSetzen(an) {
    _projView = !!an;
    _vorlView = false;
    if (_fotoView) { _fotoView = false; if (window.rzFotos) window.rzFotos.unmount(); }
    _fotoBereichAus();
    store.setJson("fotoview", false);
    { const sv = document.getElementById("lib-seg-vorlagen"); if (sv) sv.classList.remove("is-on");
      const nv = document.getElementById("lib-nav-vorlagen"); if (nv) nv.hidden = true; }
    // 02.09.2026 (Marc): Was zuletzt offen war, soll beim nächsten Start
    // wieder offen sein. Gemerkt wird beim Umschalten, nicht beim Verlassen —
    // so überlebt es auch einen Absturz.
    store.setJson("projview", _projView);
    const bar = document.querySelector(".lib-bar");
    if (bar) bar.classList.toggle("proj-mode", _projView);
    if (bar) bar.classList.remove("foto-mode");
    const sp = document.getElementById("lib-seg-projekte");
    const st = document.getElementById("lib-seg-touren");
    if (sp) sp.classList.toggle("is-on", _projView);
    if (st) st.classList.toggle("is-on", !_projView);
    const np = document.getElementById("lib-nav-projekte");
    const nt = document.getElementById("lib-nav-touren");
    if (np) np.hidden = !_projView;
    if (nt) nt.hidden = _projView;
    renderView();
  }

  // 04.09.2026 (Marc: „links steht, dass ich Projekte habe, aber es werden keine
  // angezeigt"): Suchbegriff wirkt auf Liste UND Zähler — sonst zeigt die
  // Seitenleiste 61 Projekte, während die Liste bei „Masca" leer bleibt.
  function _projTrifftSuche(p, suche) {
    if (!suche) return true;
    return p.name.toLowerCase().includes(suche)
      || (p.tour_namen || []).some(nm => nm.toLowerCase().includes(suche))
      || (p.gpx_paths || []).some(pp => String(pp).split(/[\\/]/).pop().toLowerCase().includes(suche));
  }
  function renderProjNav() {
    const box = document.getElementById("lib-proj-scopes");
    if (!box) return;
    const suche = (state.search || "").trim().toLowerCase();
    const eigene = _projekte.filter(p => !p.auto && _projTrifftSuche(p, suche));
    const n = (st) => eigene.filter(p => p.status === st).length;
    const eintraege = [
      ["alle", "briefcase", T("library.projects_all", "Alle Projekte"), eigene.length],
      ["aktiv", "circle-dot", T("library.proj_st_aktiv", "aktiv"), n("aktiv")],
      ["idee", "lightbulb", T("library.proj_st_idee", "Idee"), n("idee")],
      ["fertig", "circle-check", T("library.proj_st_fertig", "fertig"), n("fertig")],
      ["auto", "settings", T("library.proj_autos", "Automatisch angelegt"),
       _projekte.filter(p => p.auto && _projTrifftSuche(p, suche)).length],
    ];
    box.innerHTML = eintraege.map(([k, ico, lbl, anz]) => `
      <button class="lib-nav-item${_projScope === k ? " is-on" : ""}" data-pscope="${k}" type="button">
        <span class="lib-nav-ico">${SI(ico, 15)}</span><span class="lib-nav-lbl">${esc(lbl)}</span>
        <span class="lib-nav-n">${anz || ""}</span>
      </button>`).join("");
    box.querySelectorAll("[data-pscope]").forEach(b => {
      b.onclick = () => { _projScope = b.dataset.pscope; renderProjekte(); };
    });
  }

  async function renderProjekte() {
    const box = $("lib-projwrap");
    if (!box) return;
    const res = await api().projekte_liste(); _projektProblem(res);
    _projekte = (res && res.projekte) || [];
    renderProjNav();
    const suche = (state.search || "").trim().toLowerCase();
    const passt = (p) => (!_projFilterGh || (p.geo_hashes || []).includes(_projFilterGh))
      && (_projScope === "alle" ? true
          : _projScope === "auto" ? !!p.auto : (!p.auto && p.status === _projScope))
      && _projTrifftSuche(p, suche);
    const deine = _projekte.filter(p => !p.auto && passt(p));
    const autos = _projekte.filter(p => p.auto && passt(p));
    const rang = { aktiv: 0, idee: 1, fertig: 2 };
    deine.sort((a, b) => (rang[a.status] ?? 0) - (rang[b.status] ?? 0)
      || String(b.modified_at || "").localeCompare(String(a.modified_at || "")));
    autos.sort((a, b) => String(b.modified_at || "").localeCompare(String(a.modified_at || "")));
    const MODUL_CHIP = { animator: ["🎬", T("modules.animator.name", "Animator")], tourmap: ["🗺", T("modules.tourmap.name", "Tour-Map")],
                         geotagger: ["📷", T("modules.geotagger.name", "Geotagger")], heightanim: ["📈", T("library.proj_daten", "Daten")] };
    const karte = (p) => {
      const ablauf = (p.frei && p.etappe)   // 07.10.2026 — Kartenanimation ohne GPS: die Etappe statt „Noch keine Touren“
        ? `🗺 ${T("library.proj_etappe", "Etappe")} · ${esc(p.etappe.name || "")}`
        : p.frei
        ? `🆕 ${T("library.proj_frei", "Noch keine Touren — mit ➕ hinzufügen oder leer öffnen (Reiseroute, Kartenflug)")}`
        : p.ablauf === "schwarm"
        ? `🌊 ${T("schwarm.name", "Schwarm")} · ${p.n_touren} ${tourenWort(p.n_touren)}`
        : p.ablauf === "reise"
          ? `🧵 ${T("library.proj_reise", "Reise")} · ${p.n_touren} ${tourenWort(p.n_touren)}`
          : esc((p.tour_namen || [])[0] || "");
      // 02.09.2026 (Marc: „wenn unten im Projekt zusätzlich die ganzen Icons
      // für Animator, Tour-Map usw. sind, damit man das Projekt schnell darin
      // öffnen kann"): ALLE Module anbieten — nicht nur die, in denen schon
      // etwas liegt. Die mit Arbeit bleiben hervorgehoben, der Rest ist
      // blasser: So sieht man weiterhin, wo etwas gebaut wurde, kann aber
      // überall direkt hineinspringen.
      const drin = new Set(p.module || []);
      const chips = Object.keys(MODUL_CHIP).map(m => {
        const c = MODUL_CHIP[m];
        const hat = drin.has(m);
        return `<button class="lib-proj-chip${hat ? " hat-arbeit" : " ist-leer"}"
          data-open-modul="${m}" data-pid="${p.id}"
          title="${esc(hat ? c[1] + " — " + T("library.proj_chip_arbeit", "hier liegt Arbeit")
                           : T("library.proj_chip_leer", "Projekt hier öffnen") + ": " + c[1])}">${c[0]}</button>`;
      }).join("");
      const wann = fmtDate(p.modified_at);
      const fehlt = p.exists === false ? ` <span class="lib-proj-fehlt" title="${T("library.proj_fehlt_tip", "Tour-Datei nicht gefunden — Öffnen sucht sie im Archiv.")}">⚠️</span>` : "";
      // E2 (Q16a): gepinnte Version, neuere vorhanden → bewusster Klick.
      const up = p.neuere_fassung
        ? ` <button class="lib-proj-up" data-up="${p.id}" title="${T("library.fassung_up_tip", "Neuere Version der Tour verfügbar — Projekt per Klick aktualisieren")}">⬆ ${T("library.fassung_up", "neuere Version")}</button>` : "";
      return `<div class="lib-proj-karte${p.status === "fertig" ? " fertig" : ""}" data-pid="${p.id}">
        <div class="lib-proj-thumb" data-pthumb="${p.id}">${p.frei ? "🗂" : "🗺"}</div>
        <div class="lib-proj-kopf">
          <span class="lib-proj-name">${esc((window.rzProjektName ? window.rzProjektName(p.name) : p.name))}</span>${fehlt}${up}
          <select class="lib-proj-status" data-pid="${p.id}" title="${T("library.proj_status", "Status")}">
            <option value="aktiv"${p.status === "aktiv" ? " selected" : ""}>${T("library.proj_st_aktiv", "aktiv")}</option>
            <option value="idee"${p.status === "idee" ? " selected" : ""}>${T("library.proj_st_idee", "Idee")}</option>
            <option value="fertig"${p.status === "fertig" ? " selected" : ""}>${T("library.proj_st_fertig", "fertig")}</option>
          </select>
        </div>
        <div class="lib-proj-sub">${ablauf}</div>
        <div class="lib-proj-fuss">
          <span class="lib-proj-chips">${chips}</span>
          <span class="lib-proj-wann">${wann}</span>
          <span class="lib-proj-akt">
            <button class="btn btn-primary btn-sm" data-open="${p.id}">${T("library.proj_open", "Öffnen")}</button>
            <button class="btn btn-ghost btn-sm" data-ren="${p.id}" title="${T("library.rename", "Umbenennen")}">✎</button>
            <button class="btn btn-ghost btn-sm" data-dup="${p.id}" title="${T("library.col_duplicate", "Duplizieren")}">⎘</button>
            <button class="btn btn-ghost btn-sm" data-vorl="${p.id}" title="${T("vorlagen.kachel_tip", "Vorlage anwenden oder als Vorlage speichern")}">🧩</button>
            <button class="btn btn-ghost btn-sm" data-st="${p.id}" title="${T("library.staende", "Frühere Arbeitsstände")}">🕘</button>${p.frei ? `
            <button class="btn btn-ghost btn-sm" data-addtours="${p.id}" title="${T("library.proj_addtours", "Touren aus dem Archiv hinzufügen")}">➕</button>` : ""}
            <button class="btn btn-ghost btn-sm lib-btn-danger" data-del="${p.id}" title="${T("library.proj_delete", "Projekt löschen")}">🗑</button>
          </span>
        </div>
      </div>`;
    };
    const filterChip = _projFilterGh
      ? `<div class="lib-proj-filter">${T("library.proj_filter_tour", "Nur Projekte dieser Tour")}
           <button type="button" id="lib-proj-filter-x">✕</button></div>` : "";
    const autoBlock = _projScope === "auto"
      ? `<div class="lib-proj-liste pmgr-liste">${autos.map(karte).join("")
          || `<div class="lib-empty"><div class="lib-empty-title">${suche
            ? T("library.proj_keine_treffer", "Kein Projekt passt zu „{q}“ — Suchfeld leeren, um alle zu sehen.").replace("{q}", esc(state.search || ""))
            : T("library.proj_leer", "Noch keine Projekte — öffne eine Tour oder starte einen Schwarm, dann entsteht hier dein Arbeitsstand.")}</div></div>`}</div>`
      : `${autos.length && _projScope === "alle" ? `<details class="lib-proj-autos"><summary>${T("library.proj_autos", "Automatisch angelegt")} (${autos.length})<span class="gpxi-q" data-tip="${T("library.proj_autos_tip", "Beim Öffnen einer Tour entsteht automatisch ein Arbeitsstand. Sobald du darin etwas baust oder ihn umbenennst, wandert er nach oben zu deinen Projekten.")}">?</span></summary>
        <div class="lib-proj-liste pmgr-liste">${autos.map(karte).join("")}</div></details>` : ""}`;
    box.innerHTML = `${filterChip}
      ${_projScope !== "auto" ? `<div class="lib-proj-liste pmgr-liste">${deine.map(karte).join("")
        || `<div class="lib-empty"><div class="lib-empty-title">${suche
            ? T("library.proj_keine_treffer", "Kein Projekt passt zu „{q}“ — Suchfeld leeren, um alle zu sehen.").replace("{q}", esc(state.search || ""))
            : T("library.proj_leer", "Noch keine Projekte — öffne eine Tour oder starte einen Schwarm, dann entsteht hier dein Arbeitsstand.")}</div></div>`}
      </div>` : ""}
      ${autoBlock}`;
    initHelpTips(box);
    // v0.9.615 (Marc: „kann man da nicht auch eine karte anzeigen?") —
    // Karten-Vorschau je Projekt: Solo = echtes Karten-Thumbnail der Tour,
    // Komposition = gezeichnete Linien aller Mitglieder.
    const thumbsHolen = async () => {
      const det = box.querySelector(".lib-proj-autos");
      const offen = det ? det.open : true;
      const pids = [];
      box.querySelectorAll("[data-pthumb]").forEach(el => {
        const pid = el.dataset.pthumb;
        if (_projThumbCache[pid]) {
          el.innerHTML = `<img src="${_projThumbCache[pid]}" alt="">`;
          return;
        }
        const p = _projekte.find(x => x.id === pid) || {};
        const imAuto = !!el.closest(".lib-proj-autos");
        if ((p.frei && !p.etappe) || (imAuto && !offen)) return;   // mit Etappe: gespeichertes Vorschaubild holen
        pids.push(pid);
      });
      if (!pids.length) return;
      try {
        const r = await api().projekt_thumbs(pids);
        const th = (r && r.thumbs) || {};
        Object.keys(th).forEach(pid => {
          _projThumbCache[pid] = th[pid];
          const el = box.querySelector(`[data-pthumb="${pid}"]`);
          if (el) el.innerHTML = `<img src="${th[pid]}" alt="">`;
        });
      } catch (_) {}
    };
    thumbsHolen();
    { const det = box.querySelector(".lib-proj-autos");
      if (det) det.addEventListener("toggle", () => { if (det.open) thumbsHolen(); }); }
    { const fx = document.getElementById("lib-proj-filter-x");
      if (fx) fx.onclick = () => { _projFilterGh = ""; renderProjekte(); }; }
    // v0.9.623 (Marc: „komplette Projekt-Detail-Seite … wie bei den Touren"):
    // Klick auf die Karte (nicht auf Knöpfe) wählt sie aus → rechte Spalte.
    // 02.09.2026 (Marc: „wie wäre es, wenn Doppelklick aufs Bild das gleiche
    // macht wie Öffnen"): genau das — auf der Karte wie auf dem Bild.
    box.querySelectorAll(".lib-proj-karte").forEach(k => k.ondblclick = (e) => {
      if (e.target.closest("button, select, input, a")) return;
      const pid = k.dataset.pid;
      if (pid) projektOeffnen(pid);
    });
    box.querySelectorAll(".lib-proj-karte").forEach(k => k.onclick = (e) => {
      if (e.target.closest("button, select, input, a")) return;
      // 31.08.2026 (Beta-Tester: „no puedo seleccionar los que quiera para
      // borrarlos") — ⌘/Strg-Klick sammelt Projekte für Sammel-Aktionen,
      // exakt wie die Mehrfachauswahl im Touren-Archiv.
      // 08.09.2026 (ein Beta-Tester: „alle markiert, gelöscht wird nur eines"):
      // Läuft bereits eine Mehrfachauswahl, sammelt AUCH der einfache Klick —
      // vorher warf er die ganze Auswahl weg, und weil markierte und angeklickte
      // Karte gleich aussahen, merkte man es erst nach dem Löschen. Zurück in die
      // Einzelauswahl kommt man über „Auswahl aufheben" oder indem man die letzte
      // Karte wieder abwählt.
      if (e.metaKey || e.ctrlKey || _projMulti.size) {
        const pid = k.dataset.pid;
        if (_projMulti.has(pid)) _projMulti.delete(pid); else _projMulti.add(pid);
        renderProjekte();
        return;
      }
      _projSel = k.dataset.pid;
      box.querySelectorAll(".lib-proj-karte").forEach(x =>
        x.classList.toggle("is-sel", x.dataset.pid === _projSel));
      renderProjektDetail(_projSel);
    });
    box.querySelectorAll(".lib-proj-karte").forEach(k =>
      k.classList.toggle("is-multi", _projMulti.has(k.dataset.pid)));
    { const d = $("lib-detail");
      if (d) {
        if (_projMulti.size) renderProjMultiPanel();
        else if (_projSel) renderProjektDetail(_projSel);
        else d.innerHTML = `<div class="lib-detail-empty" style="padding:14px">${
          T("library.proj_detail_hint", "Projekt anklicken — dann erscheinen hier Details, Touren und frühere Arbeitsstände. Mehrere wählen: ⌘/Strg-Klick.")}</div>`;
      } }
    { const ba = document.getElementById("lib-proj-multi-alle");
      // 02.09.2026 (Beta-Tester: „alle ausgewählt, es nahm nur zwei"): Der
      // Knopf nimmt genau das, was gerade sichtbar ist — und der Satz
      // darunter sagt, was das NICHT einschließt.
      if (ba) ba.onclick = () => {
        box.querySelectorAll(".lib-proj-karte").forEach(k => {
          if (k.dataset.pid) _projMulti.add(k.dataset.pid);
        });
        renderProjekte();
      };
      const bx = document.getElementById("lib-proj-multi-x");
      if (bx) bx.onclick = () => { _projMulti.clear(); renderProjekte(); };
      const bd = document.getElementById("lib-proj-multi-del");
      if (bd) bd.onclick = async () => {
        const n = _projMulti.size;
        const ok = await (window.rzConfirm
          ? rzConfirm("🗑 " + T("library.proj_delete_multi", "Ausgewählte löschen"),
              T("library.proj_delete_multi_frage", "{n} Projekte löschen? Die Touren im Archiv bleiben unberührt.").replace("{n}", String(n)),
              T("library.proj_delete_multi", "Ausgewählte löschen"), true)
          : Promise.resolve(confirm(n + "?")));
        if (!ok) return;
        // 02.09.2026 (Beta-Tester: drei ausgewählt, nur zwei gelöscht): Hier
        // lief eine Schleife einzelner Aufrufe, und JEDER Fehler wurde
        // verschluckt — gemeldet wurde trotzdem die volle Zahl. Jetzt ein
        // Aufruf für alle, und die Meldung sagt, was wirklich weg ist.
        const ids = Array.from(_projMulti);
        let r = null;
        try { r = await rzWarten("projekte_loeschen", () => api().projekte_loeschen(ids)); } catch (e) { r = { ok: false, error: String(e) }; }
        // 17.10.2026 — war das offene Projekt dabei: in den Modulen schließen (wie beim einzelnen Löschen)
        if (r && r.ok && r.geloescht && window.rzProjekteGeloescht) {
          try { await window.rzProjekteGeloescht(ids, ids.map(pid => (_projekte.find(x => x.id === pid) || {}).kontext || "")); }
          catch (e) { applog("warn", "[bib] offenes Projekt schließen: " + e); }
        }
        for (const pid of ids) if (_projSel === pid) _projSel = null;
        _projMulti.clear();
        if (r && r.ok) {
          const weg = r.geloescht || 0;
          const offen = r.fehlgeschlagen || [];
          toast(offen.length
            ? T("library.proj_delete_multi_teil", "{n} von {m} gelöscht — nicht möglich: {liste}")
                .replace("{n}", weg).replace("{m}", ids.length).replace("{liste}", offen.join(", "))
            : T("library.proj_delete_multi_ok", "Projekte gelöscht") + ` (${weg})`,
            offen.length ? "warn" : "info");
        } else {
          toast((r && r.error) || "?", "error");
        }
        renderProjekte();
        renderProjNav();
      };
    }
    if (_projSel) {
      const k = box.querySelector(`.lib-proj-karte[data-pid="${_projSel}"]`);
      if (k) k.classList.add("is-sel");
    }
    box.querySelectorAll("[data-open]").forEach(b => b.onclick = () => projektOeffnen(b.dataset.open));
    box.querySelectorAll("[data-open-modul]").forEach(b => b.onclick = (e) => {
      e.stopPropagation(); projektOeffnen(b.dataset.pid, b.dataset.openModul);
    });
    box.querySelectorAll(".lib-proj-status").forEach(sel => sel.onchange = async () => {
      await api().projekt_status_setzen(sel.dataset.pid, sel.value);
      renderProjekte();
    });
    box.querySelectorAll("[data-ren]").forEach(b => b.onclick = () => {
      const p = _projekte.find(x => x.id === b.dataset.ren);
      const m = openModal({
        title: "✎ " + T("library.rename", "Umbenennen"),
        body: `<input type="text" id="lib-proj-neuname" class="lib-input" value="${esc((p || {}).name || "")}">`,
        footer: `<button class="btn" id="lib-pr-ab">${T("common.cancel", "Abbrechen")}</button>
                 <button class="btn btn-primary" id="lib-pr-ok">OK</button>`,
      });
      const ok = document.getElementById("lib-pr-ok");
      if (ok) ok.onclick = async () => {
        const v = (document.getElementById("lib-proj-neuname") || {}).value || "";
        m.close();
        if (v.trim()) { await api().projekt_umbenennen(b.dataset.ren, v.trim()); renderProjekte(); }
      };
      const ab = document.getElementById("lib-pr-ab");
      if (ab) ab.onclick = () => m.close();
    });
    box.querySelectorAll("[data-dup]").forEach(b => b.onclick = async () => {
      await rzWarten("projekt_duplizieren", () => api().projekt_duplizieren(b.dataset.dup));
      renderProjekte();
    });
    box.querySelectorAll("[data-vorl]").forEach(b => b.onclick = (e) => { e.stopPropagation(); projektVorlageModal(b.dataset.vorl); });
    // E3: Arbeitsstand-Historie — Liste + Wiederherstellen (der jetzige
    // Stand wird vorher selbst gesichert).
    box.querySelectorAll("[data-st]").forEach(b => b.onclick = async (e) => {
      e.stopPropagation();
      const res = await api().projekt_staende(b.dataset.st);
      const st = (res && res.staende) || [];
      const zeile = (x) => `<div class="lib-fassung">
          <span class="lib-fassung-info">${esc(fmtDate(x.ts))} ${esc(String(x.ts).slice(11, 16))} · 🎬 ${x.keyframes} · 🚩 ${x.schilder} · 📷 ${x.fotos}</span>
          <button class="btn btn-ghost btn-sm" data-strb="${esc(x.ts)}">↩︎</button>
        </div>`;
      const m = openModal({
        title: "🕘 " + T("library.staende", "Frühere Arbeitsstände"),
        body: st.length
          ? `<div class="lib-hint">${T("library.staende_hint", "Beim Arbeiten wird höchstens alle 10 Minuten ein Stand gesichert. Wiederherstellen sichert den jetzigen Stand vorher automatisch.")}</div>`
            + st.slice().reverse().map(zeile).join("")
          : `<p>${T("library.staende_leer", "Noch keine gesicherten Stände — sie entstehen beim Arbeiten von selbst.")}</p>`,
        footer: `<button class="btn" id="lib-st-zu">${T("common.close", "Schließen")}</button>`,
      });
      const zu = document.getElementById("lib-st-zu");
      if (zu) zu.onclick = () => m.close();
      document.querySelectorAll("[data-strb]").forEach(rb => rb.onclick = async () => {
        m.close();
        const r = await rzWarten("projekt_stand_wiederherstellen", () => api().projekt_stand_wiederherstellen(b.dataset.st, rb.dataset.strb));
        if (r && r.ok) toast(T("library.stand_done", "Arbeitsstand wiederhergestellt."), "info");
        else toast((r && r.error) || "?", "error");
        renderProjekte();
      });
    });
    // v0.9.612: Touren aus dem Archiv in ein leeres Projekt legen.
    box.querySelectorAll("[data-addtours]").forEach(b => b.onclick = async (e) => {
      e.stopPropagation();
      const pfade = await tourenWaehlenModal();
      if (!pfade) return;
      const r = await rzWarten("projekt_touren_setzen", () => api().projekt_touren_setzen(b.dataset.addtours, pfade)).catch((e) => ({ ok: false, error: String(e) }));
      if (r && r.ok) { toast(T("library.proj_tours_gesetzt", "{n} Tour(en) hinzugefügt.").replace("{n}", pfade.length), "info"); renderProjekte(); }
      else toast((r && r.error) || "?", "error");
    });
    box.querySelectorAll("[data-up]").forEach(b => b.onclick = (e) => {
      e.stopPropagation();
      const p = _projekte.find(x => x.id === b.dataset.up) || {};
      const nf = p.neuere_fassung || {};
      const m = openModal({
        title: "⬆ " + T("library.fassung_up", "neuere Version"),
        body: `<p>${T("library.fassung_up_frage", "Dieses Projekt auf die neueste Version der Tour heben (Version {a} → {b})? Die Geometrie hat sich geändert — Keyframes und Schilder können danach anders auf der Strecke liegen. Das Projekt bleibt sonst unverändert; die alte Version bleibt im Archiv erhalten.")
          .replace("{a}", nf.eigene_nr || "?").replace("{b}", nf.nr || "?")}</p>`,
        footer: `<button class="btn" id="lib-up-ab">${T("common.cancel", "Abbrechen")}</button>
                 <button class="btn btn-primary" id="lib-up-ok">${T("library.fassung_up_ok", "Aktualisieren")}</button>`,
      });
      const ok = document.getElementById("lib-up-ok");
      if (ok) ok.onclick = async () => {
        m.close();
        const r = await rzWarten("projekt_fassung_aktualisieren", () => api().projekt_fassung_aktualisieren(b.dataset.up)).catch((e) => ({ ok: false, error: String(e) }));
        if (r && r.ok) toast(T("library.fassung_up_done", "Projekt auf die neueste Version gehoben."), "info");
        else toast((r && r.error) || "?", "error");
        renderProjekte();
      };
      const ab = document.getElementById("lib-up-ab");
      if (ab) ab.onclick = () => m.close();
    });
    box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
      const p = _projekte.find(x => x.id === b.dataset.del);
      const m = openModal({
        title: "🗑 " + T("library.proj_delete", "Projekt löschen"),
        body: `<p>${T("library.proj_delete_frage", "Dieses Projekt löschen? Die Touren im Archiv bleiben unberührt — nur der Arbeitsstand (Keyframes, Einstellungen) geht verloren.")}</p>
               <div class="lib-hint">${esc((p || {}).name || "")}</div>`,
        footer: `<button class="btn" id="lib-pd-ab">${T("common.cancel", "Abbrechen")}</button>
                 <button class="btn lib-btn-danger" id="lib-pd-ok">${T("library.proj_delete", "Projekt löschen")}</button>`,
      });
      const ok = document.getElementById("lib-pd-ok");
      if (ok) ok.onclick = async () => {
        m.close();
        const r = await rzWarten("projekt_loeschen", () => api().projekt_loeschen(b.dataset.del)).catch((e) => ({ ok: false, error: String(e) }));
        // 17.10.2026 — war es das offene Projekt: in den Modulen schließen (sonst arbeitete der Animator darauf weiter)
        if (r && r.ok && window.rzProjekteGeloescht) {
          try { await window.rzProjekteGeloescht([b.dataset.del], [(p || {}).kontext || ""]); } catch (e) { applog("warn", "[bib] offenes Projekt schließen: " + e); }
        }
        renderProjekte();
        if (r && r.ok === false) toast(r.error || "?", "error");
        else toast(T("library.proj_geloescht", "Projekt gelöscht."), "info");
      };
      const ab = document.getElementById("lib-pd-ab");
      if (ab) ab.onclick = () => m.close();
    });
  }

  async function renderProjektDetail(pid) {
    const box = $("lib-detail");
    if (!box) return;
    const res = await api().projekt_detail(pid);
    if (!res || !res.ok) { box.innerHTML = ""; return; }
    const p = res.projekt;
    const kartenInfo = _projekte.find(x => x.id === pid) || {};
    const MODUL_LBL = { animator: ["🎬", T("modules.animator.name", "Animator")], reiseroute: ["🧭", T("modules.reiseroute.name", "Reiseroute")],
                        tourmap: ["🗺", T("modules.tourmap.name", "Tour-Map")], geotagger: ["📷", T("modules.geotagger.name", "Geotagger")],
                        heightanim: ["📈", T("library.proj_daten", "Daten")] };
    const ablauf = p.frei ? T("library.proj_frei_kurz", "Leeres Projekt")
      : p.ablauf === "schwarm" ? `🌊 ${T("schwarm.name", "Schwarm")} · ${T("animator.pace." + (p.schwarm_modus === "gleich" ? "even" : p.schwarm_modus), p.schwarm_modus)}`
      : p.ablauf === "reise" ? `🧵 ${T("library.proj_reise", "Reise")}`
      : T("library.proj_solo", "Einzeltour");
    const tourZeile = (t2) => `
      <div class="lib-fassung lib-projd-tour" data-tpfad="${esc(t2.path)}" ${t2.exists ? "" : 'style="opacity:.55"'}>
        <span class="lib-fassung-info">${t2.haupt ? "⭐ " : ""}${esc(t2.name)}${
          t2.distance_km ? ` · ${(+t2.distance_km).toFixed(1)} km` : ""}${
          t2.exists ? "" : " · ⚠️"}${
          t2.neuere_fassung ? ` <span class="lib-proj-fehlt">⬆</span>` : ""}</span>
      </div>`;
    const standZeile = (x) => `
      <div class="lib-fassung">
        <span class="lib-fassung-info">${esc(fmtDate(x.ts))} ${esc(String(x.ts).slice(11, 16))} · 🎬 ${x.keyframes} · 🚩 ${x.schilder} · 📷 ${x.fotos}</span>
        <button class="btn btn-ghost btn-sm" data-pd-strb="${esc(x.ts)}">↩︎</button>
      </div>`;
    box.innerHTML = `
      <div class="lib-proj-thumb" data-pdthumb style="height:150px;margin:0 0 10px;border-radius:8px;">${p.frei ? "🗂" : "🗺"}</div>
      <div style="font-weight:700;font-size:15px;margin-bottom:2px;">${esc((window.rzProjektName ? window.rzProjektName(p.name) : p.name))}</div>
      <div class="lib-hint">${ablauf}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin:10px 0;">
        <button class="btn btn-primary btn-sm" data-pd-open>${T("library.proj_open", "Öffnen")}</button>
        ${(kartenInfo.module || []).map(m => {
          const c = MODUL_LBL[m] || ["▫", m];
          return `<button class="btn btn-ghost btn-sm" data-pd-modul="${m}" title="${esc(c[1])}">${c[0]}</button>`;
        }).join("")}
        <button class="btn btn-ghost btn-sm" data-pd-ren title="${T("library.rename", "Umbenennen")}">✎</button>
        <button class="btn btn-ghost btn-sm" data-pd-dup title="${T("library.col_duplicate", "Duplizieren")}">⎘</button>
        <button class="btn btn-ghost btn-sm lib-btn-danger" data-pd-del title="${T("library.proj_delete", "Projekt löschen")}">🗑</button>
      </div>
      <div class="field-label">${T("library.proj_status", "Status")}</div>
      <select class="lib-select" data-pd-status style="width:100%;">
        <option value="aktiv"${p.status === "aktiv" ? " selected" : ""}>${T("library.proj_st_aktiv", "aktiv")}</option>
        <option value="idee"${p.status === "idee" ? " selected" : ""}>${T("library.proj_st_idee", "Idee")}</option>
        <option value="fertig"${p.status === "fertig" ? " selected" : ""}>${T("library.proj_st_fertig", "fertig")}</option>
      </select>
      <div class="field-label" style="margin-top:12px;">${T("library.proj_touren", "Touren")} (${res.touren.length})${p.frei ? ` <button class="btn btn-ghost btn-sm" data-pd-add>➕</button>` : ""}</div>
      ${res.touren.map(tourZeile).join("")
        || `<div class="lib-hint">${T("library.proj_frei", "Noch keine Touren — mit ➕ hinzufügen oder leer öffnen (Reiseroute, Kartenflug)")}</div>`}
      <div class="field-label" style="margin-top:12px;">${T("library.staende", "Frühere Arbeitsstände")} (${res.staende.length})</div>
      ${res.staende.slice().reverse().map(standZeile).join("")
        || `<div class="lib-hint">${T("library.staende_leer", "Noch keine gesicherten Stände — sie entstehen beim Arbeiten von selbst.")}</div>`}
      <div class="lib-hint" style="margin-top:12px;">${T("library.proj_angelegt_am", "Angelegt")}: ${esc(fmtDate(p.created_at))} · ${T("library.proj_geaendert_am", "Zuletzt")}: ${esc(fmtDate(p.modified_at))}</div>`;
    // Vorschau-Bild (Cache des Rasters mitbenutzen).
    { const el = box.querySelector("[data-pdthumb]");
      if (el && _projThumbCache[pid]) el.innerHTML = `<img src="${_projThumbCache[pid]}" alt="">`;
      else if (el && !p.frei) {
        api().projekt_thumbs([pid]).then(r => {
          const u = r && r.thumbs && r.thumbs[pid];
          if (u) { _projThumbCache[pid] = u; el.innerHTML = `<img src="${u}" alt="">`; }
        }).catch(() => {});
      } }
    box.querySelector("[data-pd-open]").onclick = () => projektOeffnen(pid);
    box.querySelectorAll("[data-pd-modul]").forEach(b => b.onclick = () => projektOeffnen(pid, b.dataset.pdModul));
    box.querySelector("[data-pd-status]").onchange = async (e) => {
      await api().projekt_status_setzen(pid, e.target.value);
      renderProjekte();
    };
    box.querySelectorAll(".lib-projd-tour").forEach(z => z.onclick = () => {
      const pf = z.dataset.tpfad;
      if (!pf) return;
      // Zur Tour ins Touren-Archiv springen (gleiche Auswahl-Mechanik).
      store.set("sel", pf);
      _sel = null;
      projViewSetzen(false);
      reload();
    });
    box.querySelectorAll("[data-pd-strb]").forEach(b => b.onclick = async () => {
      const r = await rzWarten("projekt_stand_wiederherstellen", () => api().projekt_stand_wiederherstellen(pid, b.dataset.pdStrb));
      if (r && r.ok) toast(T("library.stand_done", "Arbeitsstand wiederhergestellt."), "info");
      else toast((r && r.error) || "?", "error");
      renderProjekte();
      renderProjektDetail(pid);
    });
    { const b = box.querySelector("[data-pd-ren]");
      if (b) b.onclick = () => { const k = document.querySelector(`[data-ren="${pid}"]`); if (k) k.click(); }; }
    { const b = box.querySelector("[data-pd-dup]");
      if (b) b.onclick = () => { const k = document.querySelector(`[data-dup="${pid}"]`); if (k) k.click(); }; }
    { const b = box.querySelector("[data-pd-del]");
      if (b) b.onclick = () => { const k = document.querySelector(`[data-del="${pid}"]`); if (k) k.click(); }; }
    { const b = box.querySelector("[data-pd-add]");
      if (b) b.onclick = () => { const k = document.querySelector(`[data-addtours="${pid}"]`); if (k) k.click(); }; }
  }

  /** Öffnen (Q22): Solo lädt die Tour und springt ins zuletzt benutzte Modul;
   *  Kompositionen gehen den bewährten Übergabe-Weg (Pending + Lade-Modal). */
  /** 11.09.2026 — Vorlagen-Kacheln (Spec §2.3, Stelle 1). Reisezoom-Standard
   *  ist mitgeliefert (kein ✎/🗑), der ★ zeigt „Mein Standard". */
  async function renderVorlagen() {
    const box = $("lib-vorlwrap");
    if (!box) return;
    const { liste } = await window.rzVorlagenListe(true);
    const suche = (state.search || "").trim().toLowerCase();
    const zeigen = liste.filter(v => !suche || String(v.name).toLowerCase().includes(suche));
    const karte = (v) => `<div class="lib-proj-karte lib-vorl-karte${v.standard ? " ist-standard" : ""}" data-vid="${esc(v.id)}">
        <div class="lib-proj-thumb lib-vorl-thumb" style="${v.line_color ? `--vorl-farbe:${esc(v.line_color)}` : ""}">${v.thumb ? `<img src="${v.thumb}" alt="">` : "🧩"}</div>
        <div class="lib-proj-kopf">
          <span class="lib-proj-name">${v.standard ? "★ " : ""}${esc(v.name)}</span>
          ${v.mitgeliefert ? `<span class="lib-proj-status">${T("vorlagen.mitgeliefert", "mitgeliefert")}</span>` : ""}
        </div>
        <div class="lib-proj-sub">${window.rzVorlageKurz(v) || T("vorlagen.leer_kurz", "ohne Angaben")}</div>
        <div class="lib-proj-fuss">
          <span class="lib-proj-wann">${v.quelle ? T("vorlagen.aus", "aus „{q}“").replace("{q}", esc(v.quelle)) + " · " : ""}${v.modified_at ? fmtDate(v.modified_at) : ""}</span>
          <span class="lib-proj-akt">
            <button class="btn btn-primary btn-sm" data-vneu="${esc(v.id)}" title="${T("vorlagen.neu_projekt_tip", "Leeres Projekt mit dieser Vorlage anlegen und im Animator öffnen")}">➕ ${T("vorlagen.neu_projekt", "Neues Projekt daraus")}</button>
            <button class="btn btn-ghost btn-sm${v.standard ? " is-on" : ""}" data-vstd="${esc(v.id)}" title="${T("vorlagen.standard_tip", "Als „Mein Standard“ setzen — neue Projekte starten damit")}">${v.standard ? "★" : "☆"}</button>${v.mitgeliefert ? "" : `
            <button class="btn btn-ghost btn-sm" data-vren="${esc(v.id)}" title="${T("library.rename", "Umbenennen")}">✎</button>
            <button class="btn btn-ghost btn-sm lib-btn-danger" data-vdel="${esc(v.id)}" title="${T("vorlagen.loeschen", "Vorlage löschen")}">🗑</button>`}
          </span>
        </div>
      </div>`;
    box.innerHTML = `<div class="lib-proj-liste pmgr-liste">${zeigen.map(karte).join("")
      || `<div class="lib-empty"><div class="lib-empty-title">${T("vorlagen.keine_treffer", "Keine Vorlage passt zur Suche.")}</div></div>`}</div>`;
    box.querySelectorAll("[data-vneu]").forEach(b => b.onclick = async () => {
      const v = liste.find(x => x.id === b.dataset.vneu) || {};
      // Marc (11.09.2026): „wenn du sagst daraus ein projekt erstellen muss direkt
      // die auswahl der touren kommen" — erst Touren, dann Name (vorbelegt mit der
      // ersten Tour), dann mit Track im Animator landen. Abbrechen = kein Projekt.
      const pfade = await tourenWaehlenModal({
        titel: T("vorlagen.neu_projekt", "Neues Projekt daraus") + " — " + T("vorlagen.touren_waehlen", "Touren wählen"),
        okLabel: T("common.next", "Weiter") });
      if (!pfade) return;
      const vorschlag = String(pfade[0] || "").split(/[\\/]/).pop().replace(/\.[^.]+$/, "") || v.name || "";
      const wahl = await window.rzNeuesProjektModal(vorschlag, T("vorlagen.neu_projekt", "Neues Projekt daraus"), b.dataset.vneu);
      if (!wahl) return;
      const r = await rzWarten("projekt_aus_vorlage_anlegen", () => api().projekt_aus_vorlage_anlegen(wahl.name, wahl.vorlageId || b.dataset.vneu));
      if (!r || !r.ok) { toast((r && r.error) || "?", "error"); return; }
      const pid = (r.active_project || {}).id;
      const r2 = await rzWarten("projekt_touren_setzen", () => api().projekt_touren_setzen(pid, pfade)).catch((e) => ({ ok: false, error: String(e) }));
      if (!r2 || !r2.ok) { toast((r2 && r2.error) || "?", "error"); return; }
      window.dispatchEvent(new CustomEvent("rz-projekt-angelegt"));
      const res = await api().projekte_liste(); _projektProblem(res);
      _projekte = (res && res.projekte) || [];
      toast(T("library.proj_angelegt", "Projekt angelegt."), "info");
      await projektOeffnen(pid, "animator");
    });
    box.querySelectorAll("[data-vstd]").forEach(b => b.onclick = async () => {
      const r = await api().vorlage_standard_setzen(b.dataset.vstd);
      if (!r || !r.ok) { toast((r && r.error) || "?", "error"); return; }
      const vorher = r.vorher, nachher = b.dataset.vstd;
      _libUndoPush(T("vorlagen.undo_standard", "Standard-Vorlage gesetzt"),
        async () => { await api().vorlage_standard_setzen(vorher); window.rzVorlagenCacheLeeren(); },
        async () => { await api().vorlage_standard_setzen(nachher); window.rzVorlagenCacheLeeren(); });
      window.rzVorlagenCacheLeeren();
      toast(T("vorlagen.standard_gesetzt", "Neue Projekte starten jetzt mit dieser Vorlage."), "info");
      renderVorlagen();
    });
    box.querySelectorAll("[data-vren]").forEach(b => b.onclick = () => {
      const v = liste.find(x => x.id === b.dataset.vren) || {};
      const m = openModal({
        title: "✎ " + T("library.rename", "Umbenennen"),
        body: `<input type="text" id="lib-vorl-neuname" class="lib-input" value="${esc(v.name || "")}">`,
        footer: `<button class="btn" id="lib-vr-ab">${T("common.cancel", "Abbrechen")}</button>
                 <button class="btn btn-primary" id="lib-vr-ok">OK</button>`,
      });
      const ok = document.getElementById("lib-vr-ok");
      if (ok) ok.onclick = async () => {
        const neu = ((document.getElementById("lib-vorl-neuname") || {}).value || "").trim();
        m.close();
        if (!neu || neu === v.name) return;
        const r = await api().vorlage_umbenennen(b.dataset.vren, neu);
        if (!r || !r.ok) { toast((r && r.error) || "?", "error"); return; }
        const alt = r.vorher || v.name;
        _libUndoPush(T("vorlagen.undo_umbenannt", "Vorlage umbenannt"),
          async () => { await api().vorlage_umbenennen(b.dataset.vren, alt); window.rzVorlagenCacheLeeren(); },
          async () => { await api().vorlage_umbenennen(b.dataset.vren, neu); window.rzVorlagenCacheLeeren(); });
        window.rzVorlagenCacheLeeren();
        renderVorlagen();
      };
      const ab = document.getElementById("lib-vr-ab");
      if (ab) ab.onclick = () => m.close();
    });
    box.querySelectorAll("[data-vdel]").forEach(b => b.onclick = async () => {
      const v = liste.find(x => x.id === b.dataset.vdel) || {};
      const ok = await window.rzConfirm(T("vorlagen.loeschen", "Vorlage löschen"),
        T("vorlagen.loeschen_frage", "„{n}“ löschen? Bestehende Projekte behalten ihren Look. Rückgängig mit ⌘Z.").replace("{n}", v.name || ""),
        T("vorlagen.loeschen_btn", "Löschen"), true);
      if (!ok) return;
      const r = await api().vorlage_loeschen(b.dataset.vdel);
      if (!r || !r.ok) { toast((r && r.error) || "?", "error"); return; }
      const weg = r.vorlage, warStd = !!r.war_standard;
      _libUndoPush(T("vorlagen.undo_geloescht", "Vorlage gelöscht"),
        async () => { await api().vorlage_wieder_einsetzen(weg, warStd); window.rzVorlagenCacheLeeren(); },
        async () => { await api().vorlage_loeschen(weg.id); window.rzVorlagenCacheLeeren(); });
      window.rzVorlagenCacheLeeren();
      toast(T("vorlagen.geloescht", "Vorlage gelöscht."), "info");
      renderVorlagen();
    });
  }

  /** 🧩 auf der Projekt-Kachel (Spec §2.3, Stelle 2): anwenden ODER als neue
   *  Vorlage speichern. Anwenden ist im Archiv-Undo (alle Module zurück). */
  async function projektVorlageModal(pid) {
    const p = _projekte.find(x => x.id === pid) || {};
    const { liste, standard } = await window.rzVorlagenListe(true);
    const m = openModal({
      title: "🧩 " + T("vorlagen.titel", "Vorlagen") + " — " + esc(p.name || ""),
      body: `<div class="vorl-block">
               <div class="lib-nav-title">${T("vorlagen.anwenden_titel", "Vorlage anwenden")}</div>
               <div class="lib-hint">${T("vorlagen.anwenden_kurz", "Karte, Track-Form, Kamera, Overlays, Schilder-Stil und Render aus der Vorlage; Keyframes, Schilder, Fotos, Gruppen und Schnitt bleiben.")}</div>
               ${window.rzVorlageAuswahlHtml(liste, standard, "lib-pv-vorlage")}
               <button class="btn btn-primary btn-sm" id="lib-pv-anwenden" style="margin-top:6px">${T("vorlagen.anwenden_btn", "Anwenden")}</button>
             </div>
             <div class="vorl-block" style="margin-top:14px">
               <div class="lib-nav-title">${T("vorlagen.speichern_titel", "Als Vorlage speichern")}</div>
               <input type="text" id="lib-pv-name" class="lib-input" value="${esc(p.name || "")}" placeholder="${T("vorlagen.name", "Name der Vorlage")}">
               <button class="btn btn-sm" id="lib-pv-speichern" style="margin-top:6px">${T("vorlagen.speichern_btn", "Speichern")}</button>
             </div>`,
      footer: `<button class="btn" id="lib-pv-zu">${T("common.close", "Schließen")}</button>`,
    });
    const zu = document.getElementById("lib-pv-zu"); if (zu) zu.onclick = () => m.close();
    const an = document.getElementById("lib-pv-anwenden");
    if (an) an.onclick = async () => {
      const vid = (document.getElementById("lib-pv-vorlage") || {}).value || "";
      m.close();
      const r = await rzWarten("vorlage_anwenden", () => api().vorlage_anwenden(pid, vid));
      if (!r || !r.ok) { toast((r && r.error) || "?", "error"); return; }
      const vorher = r.vorher || {}, nachher = r.nachher || {};
      _libUndoPush(T("vorlagen.undo_label", "Vorlage angewendet"),
        async () => { await api().projekt_module_schreiben(pid, vorher); },
        async () => { await api().projekt_module_schreiben(pid, nachher); });
      // Ist genau dieses Projekt gerade aktiv, den Speicher-Stand mitziehen.
      try { const ap = (typeof getActiveProject === "function") ? getActiveProject() : null;
        if (ap && ap.id === pid) { for (const sec in nachher) window.rzSetModuleSettingsLocal(sec, nachher[sec]); } } catch (_) {}
      applog("info", "[vorlagen] im Archiv angewendet: " + (r.vorlage || vid) + " auf " + pid);
      toast(T("vorlagen.angewendet", "Vorlage „{n}“ angewendet.").replace("{n}", r.vorlage || ""), "success");
      renderProjekte();
    };
    const sp = document.getElementById("lib-pv-speichern");
    if (sp) sp.onclick = async () => {
      const name = ((document.getElementById("lib-pv-name") || {}).value || "").trim();
      if (!name) return;
      m.close();
      const r = await api().vorlage_anlegen(name, pid);
      if (!r || !r.ok) { toast((r && r.error) || "?", "error"); return; }
      window.rzVorlagenCacheLeeren();
      toast(T("vorlagen.gespeichert", "Vorlage „{n}“ gespeichert.").replace("{n}", (r.vorlage || {}).name || name), "success");
    };
  }

  /** Touren aus dem Archiv wählen (Mehrfach; die Suche fragt das ARCHIV, gewählte
   *  Touren überleben die Suche — Abnahme 29.08.2026). Löst mit der Pfadliste oder
   *  null (Abbrechen). Genutzt von ➕ auf der Projekt-Kachel und von „Neues Projekt
   *  daraus" bei den Vorlagen (11.09.2026, Marc: „muss direkt die auswahl der
   *  touren kommen"). */
  function tourenWaehlenModal(opts) {
    // 09.11.2026 (Klicktest) — dieselbe Auswahl wie im Animator und in der Web-Karte (ui/js/util.js
    // rzArchivTourenWaehlen): Filter, „Alle“/„Keine“, Shift-Bereich, Strg/⌘+A, bis 5000 Touren. Die eigene ältere
    // Fassung hier konnte das nicht und zeigte höchstens 300 Touren. Abbrechen → null wie bisher.
    opts = opts || {};
    if (typeof window.rzArchivTourenWaehlen !== "function") return Promise.resolve(null);
    return window.rzArchivTourenWaehlen({ titel: opts.titel, okText: opts.okLabel })
      .then((pfade) => (pfade && pfade.length) ? pfade : null);
  }

  // 26.09.2026 (Klicktest ER-08) — `opts.stumm`: Fortsetzen nach dem Start. Fehlt dort
  // die Datei, bleibt das Archiv offen (das ist der sinnvolle Rückfall) — ohne Meldung,
  // denn der Nutzer hat nichts angeklickt; der Grund steht im Log.
  async function projektOeffnen(pid, modulWunsch, opts) {
    const stumm = !!(opts && opts.stumm);
    // 21.10.2026 — beim stillen Fortsetzen nur umschalten, wenn man noch im Archiv ist (sonst zog es zurück)
    const darfWechseln = () => !stumm || (!_unmounted && activeMod === "library");
    // 21.10.2026 (Nutzer-Log Windows: Video-Export wartete 240 s auf „Track lädt“) — das Ergebnis steht für den Video-Render
    // (core/szene.py) in window.__rzProjektOeffnenFehler: scheitert das Öffnen, bricht er sofort mit diesem Grund ab
    window.__rzProjektOeffnenFehler = null;
    const melden = (text, art) => {
      if (art === "error" || art === "warn") window.__rzProjektOeffnenFehler = String(text || "?");
      if (stumm) { try { applog("info", "[bib] Fortsetzen übersprungen: " + text); } catch (_) {} return; }
      toast(text, art, 6000);
    };
    const info = await rzWarten("projekt_aktivieren", () => api().projekt_aktivieren(pid)).catch((e) => ({ ok: false, error: String(e) }));
    if (!info || !info.ok) { melden((info && info.error) || "?", "error"); return; }
    // 06.09.2026 (Prüfstand): Eine noch nicht abgeholte Übergabe einer FRÜHEREN
    // Komposition darf nicht in dieses Projekt wandern — sonst bekam ein Solo-
    // Projekt 78 fremde Etappen und eine neue Menge. Solo/Frei räumen sie hier
    // weg; Kompositionen setzen sie unten ohnehin neu.
    if (!(info.ablauf === "reise" || info.ablauf === "schwarm")) {
      window.__rzPendingTours = null; window.__rzPendingAblauf = null; window.__rzPendingModus = null; window.__rzPendingPausen = null;
    }
    const k = _projekte.find(x => x.id === pid) || {};
    let modul = modulWunsch || info.letztes_modul || "animator";
    if (modul === "library" || !(window.RZGPS_MODULES || {})[modul]) modul = "animator";   // 04.09.2026 — nie „ins Archiv öffnen"
    // v0.9.612 (Q1): leeres Projekt — kein Track zu laden, Sitzung direkt
    // aktivieren und ins Modul springen (leere Karte; Reiseroute & Co.
    // speichern ihre Arbeit dann am Projekt).
    if (info.frei) {
      try { if (typeof clearGlobalGpx === "function") clearGlobalGpx(); } catch (_) {}
      if (typeof sessionActivateFrei === "function") await sessionActivateFrei(info.kontext);
      if (typeof switchMod === "function" && darfWechseln()) switchMod(modul);
      return;
    }
    if (info.ablauf === "reise" || info.ablauf === "schwarm") {
      const pfade = info.gpx_paths || [];
      if (pfade.length < 2 || k.pfade_ok === false) {
        melden(T("library.proj_pfade_fehlen", "Nicht alle Tour-Dateien der Komposition wurden gefunden."), "warn");
        return;
      }
      window.__rzPendingTours = pfade.slice(1);
      window.__rzPendingAblauf = info.ablauf;
      window.__rzPendingModus = info.schwarm_modus || "gleich";
      window.__rzPendingPausen = info.schwarm_pausen !== false;
      if (pfade.length >= 3 && typeof tourenLadeModalZeigen === "function") tourenLadeModalZeigen();
      const ok = await window.loadGlobalGpx(pfade[0], { stumm: true, menge: true });
      if (ok === false) {
        window.__rzProjektOeffnenFehler = T("library.proj_tour_unlesbar", "Die Tour-Datei ließ sich nicht laden: {pfad}").replace("{pfad}", pfade[0]);
        window.__rzPendingTours = null;
        if (typeof tourenLadeModalZu === "function") tourenLadeModalZu();
        return;
      }
      if (typeof switchMod === "function" && darfWechseln()) switchMod("animator");
      return;
    }
    // 14.09.2026 (Nachttest): Beim Weitermachen nach dem Start ist die Projektliste noch nicht geladen
    // (`k` leer) — der Pfad kommt deshalb aus der Antwort der Brücke; die Liste ist nur der Rückfall.
    const haupt = (info.gpx_paths || [])[0] || k.haupt_pfad || "";
    if (!haupt) {
      melden(T("library.proj_tour_fehlt", "Die Tour-Datei dieses Projekts wurde nicht gefunden."), "warn");
      return;
    }
    const ok = await window.loadGlobalGpx(haupt, { stumm: true });
    if (ok === false) { window.__rzProjektOeffnenFehler = T("library.proj_tour_unlesbar", "Die Tour-Datei ließ sich nicht laden: {pfad}").replace("{pfad}", haupt); return; }
    if (typeof switchMod === "function" && darfWechseln()) switchMod(modul);
  }

  window.rzProjektOeffnen = projektOeffnen;   // 05.09.2026 — Import eines Mehr-Touren-Pakets öffnet so

  // ── Ansichten ─────────────────────────────────────────────────────────
  function renderView() {
    document.querySelectorAll(".lib-view").forEach(b => b.classList.toggle("is-on", b.dataset.view === view));
    { const fw = $("lib-fotowrap"); if (fw) fw.hidden = !_fotoView; }
    if (_fotoView) {
      // Der Foto-Bestand bringt eigene Leiste und eigene Ansichten mit; das
      // Archiv tritt komplett zurück, nur die Detailspalte wird geteilt.
      ["lib-projwrap", "lib-vorlwrap", "lib-head", "lib-grid", "lib-rows", "lib-list",
       "lib-mapwrap", "lib-stats"].forEach(id => { const e = $(id); if (e) e.hidden = true; });
      { const d = $("lib-detail");
        if (d && !d.querySelector(".foto-detail")) {
          d.hidden = false;
          d.innerHTML = `<div class="lib-detail-empty" style="padding:14px">${
            T("fotos.detail_hint", "Datei anklicken — dann stehen hier Aufnahmedaten, Ort und was fehlt.")}</div>`;
        } }
      return;
    }
    { const vw = $("lib-vorlwrap"); if (vw) vw.hidden = !_vorlView; }
    if (_vorlView) {
      $("lib-projwrap").hidden = true; $("lib-head").hidden = true;
      $("lib-grid").hidden = true; $("lib-rows").hidden = true; $("lib-list").hidden = true; $("lib-mapwrap").hidden = true; $("lib-stats").hidden = true;
      { const d = $("lib-detail"); if (d) { d.hidden = false;
          d.innerHTML = `<div class="lib-detail-empty" style="padding:14px">${T("vorlagen.detail_hint", "Vorlagen sind leere Projekte. „Neues Projekt daraus“ legt ein Projekt mit diesem Look an; im Projekt-Menü der Kopfzeile und auf jeder Projekt-Kachel (🧩) wendest du eine Vorlage auf bestehende Projekte an.")}</div>`; } }
      renderVorlagen();
      return;
    }
    const pv = _projView;
    $("lib-projwrap").hidden = !pv;
    $("lib-head").hidden = pv;
    // v0.9.623: rechte Spalte bleibt — sie zeigt im Projekt-Modus das Projekt.
    // 31.08.2026 (Testrunde): Die Spalte je Modus IMMER neu bestücken —
    // vorher blieb beim Umschalten der Inhalt des anderen Modus stehen
    // (Touren-Hinweis im Projekte-Modus, Projekt-Mehrfachauswahl im Archiv).
    { const d = $("lib-detail");
      if (d) {
        d.hidden = false;
        if (pv) {
          if (_projMulti.size) renderProjMultiPanel();
          else if (_projSel) renderProjektDetail(_projSel);
          else d.innerHTML = `<div class="lib-detail-empty" style="padding:14px">${
            T("library.proj_detail_hint", "Projekt anklicken — dann erscheinen hier Details, Touren und frühere Arbeitsstände. Mehrere wählen: ⌘/Strg-Klick.")}</div>`;
        } else {
          try { renderDetail(); } catch (_) {}
        }
      } }
    $("lib-grid").hidden = pv || view !== "cards";
    $("lib-rows").hidden = pv || view !== "rows";
    $("lib-list").hidden = pv || view !== "list";
    $("lib-mapwrap").hidden = pv || view !== "map";
    $("lib-stats").hidden = pv || view !== "stats";
    { const mb = $("lib-stats") && $("lib-stats").closest(".module-body"); if (mb) mb.classList.toggle("lib-statistik", !pv && view === "stats"); }
    if (pv) { renderProjekte(); return; }
    if (view === "cards") renderGrid();
    else if (view === "rows") renderRows();
    else if (view === "list") renderList();
    else if (view === "stats") renderStats();
    else {
      renderMap(); applyMapSelection();
      if (_sel && _sel.geom && _sel.geom.length && _mapReady) {
        const mid = _sel.geom[Math.floor(_sel.geom.length / 2)];
        showMapPopup(_sel, { lng: mid[0], lat: mid[1] });
      }
    }
  }

  function emptyHtml() {
    // 06.10.2026 (Marc: „auf Touren geklickt, da stand erst keine Touren … ich dachte: wo sind meine ganzen Touren?")
    if (!_tourenGeladen) {
      return `<div class="lib-empty"><div class="lib-empty-title"><span class="spinner"></span> ${T("library.laedt", "Touren werden geladen …")}</div>
        <div class="lib-empty-text">${T("library.laedt_hinweis", "Direkt nach dem Start kann das ein paar Sekunden dauern.")}</div></div>`;
    }
    if (!_folders.length) {
      return `
        <div class="lib-empty">
          <div class="lib-empty-big">${SI("folder-open", 40)}</div>
          <div class="lib-empty-title">${T("library.empty_start", "Das Archiv ist noch leer.")}</div>
          <div class="lib-empty-text">${T("library.empty_start_hint2", "Sag der App einmal, wo deine Track-Dateien liegen — sie liest den Ordner dann ein und zeigt hier jede Tour mit Bild und Zahlen.")}</div>
          <button class="btn btn-primary" id="lib-empty-add">${SI("folder-plus", 15)} ${T("library.add_folder", "+ Ordner hinzufügen")}</button>
        </div>`;
    }
    return `
      <div class="lib-empty">
        <div class="lib-empty-title">${T("library.empty_filter", "Keine Tour passt zu dieser Auswahl.")}</div>
        <div class="lib-empty-text">${T("library.empty_filter_hint2", "Filter zurücksetzen oder links einen anderen Bereich wählen.")}</div>
        <button class="btn btn-primary" id="lib-empty-reset">${SI("rotate-ccw", 15)} ${T("library.empty_filter_reset", "Filter zurücksetzen")}</button>
      </div>`;
  }
  function bindEmpty() {
    const b = $("lib-empty-add");
    if (b) b.onclick = addFolder;
    // 19.10.2026 (Audit) — der Leerstand nennt den Ausweg, jetzt auch als Knopf: ein vergessener Zeitraum ließ ein
    // volles Archiv leer aussehen
    const r = $("lib-empty-reset");
    if (r) r.onclick = () => { filterZuruecksetzen(); reload(); };
  }

  function badges(it) {
    // ⚠️ JEDES Merkmal hier ist absolut positioniert (siehe .lib-badge im CSS)
    // und braucht eine eigene Ecke. Zwei ohne eigene Position liegen exakt
    // übereinander — genau so verschwand „V2" unter „2×" (02.09.2026, auf
    // Marcs Rechner gesehen). Deshalb sitzen die Merkmale oben links jetzt in
    // EINER Reihe nebeneinander statt jedes für sich.
    const linksOben = [
      it.fav ? `<span class="lib-badge-in lib-badge-fav">★</span>` : "",
      // 02.09.2026, vom Waechter gefunden (Altfehler): "nicht auffindbar" sass
      // in derselben Ecke wie "hat Projekte" — eine Tour mit beidem zeigte nur
      // eines davon. In der Reihe kann das nicht mehr passieren.
      it.missing_since ? `<span class="lib-badge-in lib-badge-missing" title="${esc(
          T("library.missing_hint", "Die Datei ist gerade nicht auffindbar — Platte nicht angeschlossen?"))}">🔌</span>` : "",
      (it.n_versionen || 1) > 1 ? `<span class="lib-badge-in lib-badge-ver" title="${esc(
          T("library.versionen_titel", "Diese Tour hat {n} Versionen — die neueste wird gezeigt.")
            .replace("{n}", it.n_versionen))}">V${it.n_versionen}</span>` : "",
      (it.n_dateien || 1) > 1 ? `<span class="lib-badge-in lib-badge-orte" title="${esc(
          T("library.orte_titel", "Diese Tour stammt aus {n} Dateien. Sie liegt vollständig in deiner Bibliothek.")
            .replace("{n}", it.n_dateien))}">${it.n_dateien}×</span>` : "",
      // 10.09.2026 — Track-Check: Warnschild, rot vor gelb,
      // grau nie. Abgewählte Arten („Ist so in Ordnung") zählen nicht mehr.
      (it.check && it.check.marke) ? `<span class="lib-badge-in lib-badge-check is-${it.check.marke}" title="${esc(
          T("trackcheck.badge_tip", "Track-Check: {liste} — {stufe}. Klick zeigt die Details.")
            .replace("{liste}", window.rzTrackCheckKurz ? rzTrackCheckKurz(it.check.befunde) : "")
            .replace("{stufe}", window.rzTrackCheckStufeText ? rzTrackCheckStufeText(it.check.marke) : ""))}">⚠︎</span>` : "",
    ].filter(Boolean).join("");
    return `
      ${linksOben ? `<span class="lib-badge-grp">${linksOben}</span>` : ""}
      ${it.recorded_eff ? "" : `<span class="lib-badge lib-badge-plan">${T("library.planned", "geplant")}</span>`}
      ${it.hidden ? `<span class="lib-badge lib-badge-hidden">${T("library.hidden_short", "aus")}</span>` : ""}
      ${it.has_session ? `<span class="lib-badge lib-badge-proj" title="${esc(T("library.has_project", "Für diese Tour gibt es gespeicherte Projekte"))}">●</span>` : ""}`;
  }

  // Karten- und Zeilen-HTML als Helfer: Voll-Render und Nachladen (Anhängen)
  // müssen exakt dasselbe erzeugen, sonst sehen nachgeladene Kacheln anders aus.
  function cardHtml(it, i) {
    return `
      <button class="lib-card${_multi.has(it.path) ? " is-multi" : (_sel && _sel.path === it.path ? " is-sel" : "")}" data-i="${i}" type="button">
        <span class="lib-card-thumb">
          ${thumbImg(it, "card")}
          ${badges(it)}
        </span>
        <span class="lib-card-name">${esc(it.name)}</span>
        <span class="lib-card-meta">
          <span>${fmtTourDate(it)}</span><span>${fmtKmVal(it.distance_m || 0)}</span><span>↑ ${hm(it, it.ascent_m)}</span>
        </span>
      </button>`;
  }

  /* Die Spalten der Listenansicht. `sort` ist das Grundwort der Sortierung,
   * `ab` die Richtung des ERSTEN Klicks — bei Zahlen „viel zuerst", bei Text
   * A–Z. Ein zweiter Klick dreht um. */
  const LIST_COLS = [
    { key: "",      label: () => "" },                       // Vorschaubild
    { key: "name",  label: () => T("library.name", "Name"),           sort: "name",  ab: false },
    { key: "date",  label: () => T("library.date", "Datum"),          sort: "date",  ab: true },
    { key: "dist",  label: () => T("library.distance", "Strecke"),    sort: "dist",  ab: true },
    { key: "asc",   label: () => T("library.ascent", "Höhenmeter"),   sort: "asc",   ab: true },
    { key: "dur",   label: () => T("library.duration", "Dauer"),      sort: "dur",   ab: true },
    { key: "speed", label: () => T("library.speed", "Schnitt"),       sort: "speed", ab: true },
    { key: "act",   label: () => T("library.activity", "Fortbewegung"), sort: "act", ab: false },
    { key: "place", label: () => T("library.startpoint", "Startpunkt"), sort: "place", ab: false },
    { key: "tags",  label: () => T("library.tags", "Schlagwörter"),   sort: "tags",  ab: false },
  ];

  /** Welche Sortierung ein Klick auf diese Spalte ergibt.
   *
   * ⚠️ Erst prüfen, ob die Spalte ÜBERHAUPT die aktive ist — und nur dann
   * umdrehen. Eine Abfrage bloß auf „_desc" reichte nicht: bei den Textspalten
   * (Name, Startpunkt, Schlagwort) ist der erste Klick aufsteigend, ein zweiter
   * traf die Bedingung dann nie und die Spalte ließ sich nicht umdrehen.
   */
  function naechsteSortierung(spalte) {
    if (!spalte.sort) return null;
    const jetzt = state.sort || "";
    if (jetzt === spalte.sort + "_asc") return spalte.sort + "_desc";
    if (jetzt === spalte.sort + "_desc") return spalte.sort + "_asc";
    return spalte.sort + "_" + (spalte.ab ? "desc" : "asc");
  }

  function sortPfeil(spalte) {
    if (!spalte.sort) return "";
    if (state.sort === spalte.sort + "_desc") return " ▼";
    if (state.sort === spalte.sort + "_asc") return " ▲";
    return "";
  }

  function rowHtml(it, i) {
    return `
        <button class="lib-row${_multi.has(it.path) ? " is-multi" : (_sel && _sel.path === it.path ? " is-sel" : "")}" data-i="${i}" type="button">
          <span class="lib-row-thumb">${thumbImg(it, "row")}</span>
          <span class="lib-row-name">${it.fav ? "★ " : ""}${esc(it.name)}
            ${it.recorded_eff ? "" : `<i class="lib-row-tag">${T("library.planned", "geplant")}</i>`}
            ${it.has_session ? `<i class="lib-row-tag lib-row-tag-proj">●</i>` : ""}</span>
          <span>${fmtTourDate(it)}</span>
          <span>${fmtKmVal(it.distance_m || 0)}</span>
          <span>↑ ${hm(it, it.ascent_m)}</span>
          <span>${it.duration_s ? fmtDurVal(it.duration_s) : "—"}</span>
          <span>${it.avg_speed_kmh ? it.avg_speed_kmh.toFixed(1) + " km/h" : "—"}</span>
          <span>${esc(ACT_LABELS[it.activity] || it.activity || "—")}</span>
          <span class="lib-row-ort" title="${esc(it.startort_lang || "")}">${esc(it.startort || "—")}</span>
          <span class="lib-row-tags">${(it.tag_list || []).length
            ? (it.tag_list || []).map(x => `<i class="lib-row-tag">${esc(x)}</i>`).join("")
            : "—"}</span>
        </button>`;
  }

  /* ── 09.10.2026 — Touren als Zeilen Kartenbild im Archiv-Stil, Name, Datum ·
     Fortbewegung, Distanz/Aufstieg/Dauer, Schlagwörter mit ＋, Zahl der Fotos/Clips, ⋯. Kästchen markiert wie ⌘-Klick;
     oben die Leiste „N von M ausgewählt“. Kartenbilder zeichnet rzKartenbild (util.js) nur für sichtbare Zeilen. */
  function zeileHtml(it, i) {
    const multi = _multi.has(it.path), sel = !multi && _sel && _sel.path === it.path;
    const kb = it.kartenbild || it.thumb_url;
    const bild = kb ? `<img src="${kb}" alt="" loading="lazy">` : (it.image && it.thumb_url !== "" ? `<img data-lazy="1" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">` : `<span class="lz-leer">${SI("route", 22)}</span>`);
    const act = it.activity ? `<span class="lz-act">${SI(ACT_SYMBOL[it.activity] || "route", 13)} ${esc(ACT_LABELS[it.activity] || it.activity)}</span>` : "";
    const tags = (it.tag_list || []).slice(0, 4).map(x => `<span class="lz-tag">${esc(x)}</span>`).join("");
    const medien = it.n_medien == null ? "" : it.n_medien ? `${SI("camera", 13)} ${num(it.n_medien)}` : "";
    return `
        <div class="lib-zeile${multi ? " is-multi" : ""}${sel ? " is-sel" : ""}${it.recorded_eff ? "" : " ist-geplant"}" data-i="${i}" role="button" tabindex="0">
          <button type="button" class="lz-check${multi ? " an" : ""}" data-zcheck="${i}" aria-label="${esc(T("library.zeile_markieren", "Markieren"))}">${SI("check", 12)}</button>
          <div class="lz-bild">${bild}</div>
          <div class="lz-text">
            <div class="lz-name">${it.fav ? `<span class="lz-fav">${SI("star", 13)}</span>` : ""}${esc(it.name || it.filename || "")}${it.recorded_eff ? "" : ` <i class="lib-row-tag">${T("library.planned", "geplant")}</i>`}${it.has_session ? ` <i class="lib-row-tag lib-row-tag-proj">●</i>` : ""}</div>
            <div class="lz-sub">${fmtTourDate(it)}${act ? ` <span class="lz-trenner"></span> ${act}` : ""}</div>
            <div class="lz-werte">
              <span><b>${fmtKmVal(it.distance_m || 0)}</b><i>${esc(T("library.zeile_distanz", "Distanz"))}</i></span>
              <span><b>${hm(it, it.ascent_m, "+")}</b><i>${esc(T("library.zeile_aufstieg", "Aufstieg"))}</i></span>
              <span><b>${it.duration_s ? fmtDurVal(it.duration_s) : "—"}</b><i>${esc(T("library.zeile_dauer", "Dauer"))}</i></span>
            </div>
          </div>
          <div class="lz-tags">${tags}<button type="button" class="lz-tag-plus" data-ztag="${i}" title="${esc(T("library.zeile_tag_tip", "Schlagwort hinzufügen"))}">${SI("plus", 13)}</button></div>
          <div class="lz-medien" data-zmedien="${i}" title="${esc(T("library.zeile_medien_tip", "Fotos und Clips dieser Tour"))}">${medien}</div>
          <button type="button" class="lz-mehr" data-zmehr="${i}" title="${esc(T("library.zeile_mehr_tip", "Weitere Aktionen"))}">${SI("ellipsis", 18)}</button>
        </div>`;
  }

  function zeilenLeisteHtml() {
    const n = _multi.size;
    // 19.10.2026 (Audit) — die Leiste steht immer da (ohne Auswahl als leiser Tipp, gleiche Höhe): vorher kam sie mit dem
    // ersten Häkchen dazu, die Liste rutschte nach unten, und der nächste Klick traf die falsche Tour
    if (!n) return `<div class="lz-leiste ist-leer" id="lz-leiste-leer"><span class="lz-leiste-tipp muted">${SI("square-check", 14)} ${esc(T("library.zeilen_tipp", "Häkchen setzen, um mehrere Touren gemeinsam zu bearbeiten."))}</span></div>`;
    return `<div class="lz-leiste" id="lz-leiste">
        <button type="button" class="lz-check an" id="lz-alle-weg" title="${esc(T("library.clear_sel", "Auswahl aufheben"))}">${SI("check", 12)}</button>
        <span class="lz-leiste-zahl">${esc(T("library.zeilen_auswahl", "{n} von {m} ausgewählt").replace("{n}", num(n)).replace("{m}", num(_total || _items.length)))}</span>
        <span class="lib-bar-spacer"></span>
        <button type="button" class="btn btn-sm" id="lz-tags">${SI("tag", 14)} ${esc(T("library.zeilen_tags", "Schlagwörter …"))}</button>
        <button type="button" class="btn btn-sm" id="lz-sammlung">${SI("folder-plus", 14)} ${esc(T("library.zeilen_sammlung", "Zu Sammlung …"))}</button>
        <button type="button" class="btn btn-sm" id="lz-export">${SI("share", 14)} ${esc(T("export.medien_eins", "Exportieren …"))}</button>
        <button type="button" class="btn btn-sm btn-ghost" id="lz-mehr" title="${esc(T("library.zeile_mehr_tip", "Weitere Aktionen"))}">${SI("ellipsis", 16)}</button>
      </div>`;
  }

  function renderRows() {
    const box = $("lib-rows");
    if (!_items.length) { box.innerHTML = emptyHtml(); bindEmpty(); return; }
    const leiste = zeilenLeisteHtml();
    box.innerHTML = leiste + fensterHtml(box, "rows", (it, i) => zeileHtml(it, i))
      + `<div class="lz-quelle muted">${esc(T("library.zeilen_quelle", "Kartenbilder: © OpenStreetMap-Mitwirkende · OpenFreeMap"))}</div>`;
    const l = box.querySelector("#lz-leiste");
    box._kopfH = l ? l.getBoundingClientRect().height + 8 : 0;
    bindItemClicks(box);
    zeilenBinden(box);
    fensterNachMessung(box, "rows");
    fensterThumbs(box);
    zeilenNachladen(box);
  }

  function zeilenBinden(box) {
    const halt = (e) => { e.stopPropagation(); e.preventDefault(); };
    box.querySelectorAll("[data-zcheck]").forEach(b => {
      b.onmousedown = (e) => e.stopPropagation();
      b.onclick = (e) => {
        halt(e);
        const it = _items[+b.dataset.zcheck]; if (!it) return;
        if (!_multi.size && _sel && _sel.path !== it.path) _multi.add(_sel.path);
        if (_multi.has(it.path)) _multi.delete(it.path); else _multi.add(it.path);
        _sel = _multi.size ? (_multi.has(it.path) ? it : (multiItems()[0] || null)) : null;
        _ankerIdx = +b.dataset.zcheck;
        renderView(); renderDetail();
      };
    });
    box.querySelectorAll("[data-zmehr]").forEach(b => {
      b.onmousedown = (e) => e.stopPropagation();
      b.onclick = (e) => {
        halt(e);
        const it = _items[+b.dataset.zmehr]; if (!it) return;
        // 11.10.2026 (Marc: „das Menü kommt ganz links oben in der Ecke“) — Lage VOR dem Auswählen messen: select()
        // zeichnet die Liste neu, der Knopf hängt danach nicht mehr im Dokument und meldet 0/0.
        const r = b.getBoundingClientRect();
        if (!(_multi.size && _multi.has(it.path))) { _multi.clear(); select(it); }
        itemKontextmenu(it, r.left, r.bottom + 4);
      };
    });
    box.querySelectorAll("[data-ztag]").forEach(b => {
      b.onmousedown = (e) => e.stopPropagation();
      b.onclick = (e) => {
        halt(e);
        const it = _items[+b.dataset.ztag]; if (!it) return;
        const inp = document.createElement("input");
        inp.type = "text"; inp.className = "lz-tag-eingabe"; inp.placeholder = T("library.zeile_tag_ph", "Schlagwort");
        b.replaceWith(inp); inp.focus();
        inp.onclick = (ev) => ev.stopPropagation();
        inp.onmousedown = (ev) => ev.stopPropagation();
        let fertig = false;
        const zu = async (speichern) => {
          if (fertig) return; fertig = true;
          const neu = speichern ? inp.value.split(",").map(x => x.trim()).filter(Boolean) : [];
          if (neu.length) {
            const alt = (it.tags || "").split(",").map(x => x.trim()).filter(Boolean);
            const alle = Array.from(new Set(alt.concat(neu)));
            const r = await api().library_set_fields(it.path, null, alle, null).catch(() => null);   // warte-ok: eine Zeile, schreibt ein Feld
            if (r && r.ok && r.track) { it.tags = r.track.tags; it.tag_list = r.track.tag_list || alle; }
          }
          renderRows();
          _statsBald();   // 11.11.2026 — neues Schlagwort gleich im Filter (vorher erst nach erneutem Öffnen)
        };
        inp.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === "Enter") zu(true); else if (ev.key === "Escape") zu(false); };
        inp.onblur = () => zu(true);
      };
    });
    const l = box.querySelector("#lz-leiste");
    if (l) {
      const pfade = () => multiItems().map(x => x.path);
      l.querySelector("#lz-alle-weg").onclick = () => { _multi.clear(); _sel = null; renderView(); renderDetail(); };
      l.querySelector("#lz-tags").onclick = () => { const f = $("lib-m-tags"); if (f) { f.focus(); f.scrollIntoView({ block: "center" }); } };
      l.querySelector("#lz-sammlung").onclick = () => addToCollectionDialog(pfade());
      l.querySelector("#lz-export").onclick = () => { if (window.rzArchivExport) window.rzArchivExport.touren(pfade(), ""); };
      l.querySelector("#lz-mehr").onclick = (e) => { const it = multiItems()[0]; if (!it) return; const r = e.currentTarget.getBoundingClientRect(); itemKontextmenu(it, r.left, r.bottom + 4); };
    }
  }

  // Medienzahl und Kartenbild im Archiv-Stil für die sichtbaren Zeilen — gebündelt, nie für alle 10.000 Touren
  let _zeilenLauf = 0;
  async function zeilenNachladen(box) {
    const b = box._fensterBereich; if (!b) return;
    const lauf = ++_zeilenLauf;
    const sichtbar = [];
    for (let i = b.start; i < b.end; i++) if (_items[i]) sichtbar.push([i, _items[i]]);
    const stil = (typeof rzArchivStil === "function") ? rzArchivStil() : "";
    const stilDatei = stil.replace(/[^a-z0-9_]/g, "_");     // „look:topo“ → „look_topo“ (Dateiname)
    // 1) Medien zählen
    const ohneZahl = sichtbar.filter(([, it]) => it.n_medien == null).map(([, it]) => ({ geo_hash: it.geo_hash || "", path: it.path }));
    if (ohneZahl.length) {
      const r = await api().tour_medien_zahlen(ohneZahl.slice(0, 40)).catch(() => null);   // warte-ok: Zahl erscheint nachträglich
      if (lauf !== _zeilenLauf || view !== "rows") return;
      const z = (r && r.zahlen) || {};
      sichtbar.forEach(([i, it]) => {
        if (z[it.path] === undefined) return;
        it.n_medien = z[it.path];
        const el = box.querySelector(`[data-zmedien="${i}"]`);
        if (el) el.innerHTML = it.n_medien ? `${SI("camera", 13)} ${num(it.n_medien)}` : "";
      });
    }
    // 2) Kartenbilder: vorhandene lesen, fehlende zeichnen (nacheinander, nur solange die Zeile zu sehen ist)
    if (!stil || !window.rzKartenbild) return;
    const ohneBild = sichtbar.filter(([, it]) => it.kartenbild_stil !== stil && it.geo_hash);
    if (!ohneBild.length) return;
    const r2 = await api().library_kartenbilder(stilDatei, ohneBild.map(([, it]) => it.geo_hash)).catch(() => null);   // warte-ok: Bild erscheint nachträglich
    if (lauf !== _zeilenLauf || view !== "rows") return;
    const da = (r2 && r2.bilder) || {};
    const zeichnen = [];
    ohneBild.forEach(([i, it]) => {
      if (da[it.geo_hash]) { it.kartenbild = da[it.geo_hash]; it.kartenbild_stil = stil; zeilenBildSetzen(box, i, it.kartenbild); }
      else zeichnen.push([i, it]);
    });
    if (!zeichnen.length) return;
    const g = await api().library_geoms(zeichnen.map(([, it]) => it.path)).catch(() => null);   // warte-ok: Bilder entstehen im Hintergrund
    const geoms = (g && g.geoms) || {};
    for (const [i, it] of zeichnen) {
      if (lauf !== _zeilenLauf || view !== "rows" || _unmounted) return;
      const url = await window.rzKartenbild(geoms[it.path], { stil, w: 340, h: 200 });
      if (!url) { it.kartenbild_stil = stil; continue; }
      it.kartenbild = url; it.kartenbild_stil = stil;
      zeilenBildSetzen(box, i, url);
      api().library_kartenbild_speichern(it.geo_hash, stilDatei, url).catch(() => null);   // warte-ok: Ablage im Hintergrund
    }
  }
  function zeilenBildSetzen(box, i, url) {
    const el = box.querySelector(`.lib-zeile[data-i="${i}"] .lz-bild`);
    if (el) el.innerHTML = `<img src="${url}" alt="">`;
    // dieselbe Tour rechts in der Detailspalte → dort auch das neue Bild (sonst bliebe ein Bild im alten Stil stehen)
    if (_sel && _items[i] === _sel) { const im = document.querySelector("#ld-bild img"); if (im) im.src = url; }
  }
  // anderer Archiv-Stil → die Touren-Karte neu aufbauen (Stil wechselt die Engine womöglich)
  window.addEventListener("rz-archiv-stil", () => {
    if (_unmounted || !_map) return;
    try { _map.remove(); } catch (_) {}
    _map = null; _mapReady = false; window.__libMap = null;
    if (view === "map") renderMap();
  });
  // anderer Archiv-Stil → Kartenbilder neu
  window.addEventListener("rz-archiv-stil", () => { if (_unmounted) return; _items.forEach(it => { delete it.kartenbild; delete it.kartenbild_stil; }); if (view === "rows") renderRows(); });

  // ── 22.08.2026 — Fenster-Rendering („virtualisierte Liste") ──────────────
  // Es stehen nur die sichtbaren Kacheln/Zeilen (± Puffer) im DOM; davor und
  // dahinter halten zwei Platzhalter die Scrollhöhe. Vorher wuchs das DOM mit
  // jedem Nachladen (10.000 Touren = 10.000 Kacheln mit Bild), und jede
  // Auswahl baute alles neu auf. Vorschaubilder kommen jetzt gezielt für das
  // Fenster (library_thumbs), nicht mehr als Teil jeder Abfrage.
  const _fenster = { cards: { h: 0, cols: 1 }, list: { h: 0 }, rows: { h: 0 } };
  const _fensterMaler = (art) => art === "cards" ? renderGrid : art === "rows" ? renderRows : renderList;
  const PUFFER_ZEILEN = 6;
  let _fensterRaf = 0;

  function fensterMessen(el, art) {
    const f = _fenster[art];
    const probe = el.querySelector(art === "cards" ? ".lib-card" : art === "rows" ? ".lib-zeile" : ".lib-row:not(.lib-row-head)");
    if (probe) f.h = Math.max(1, probe.getBoundingClientRect().height + (art === "cards" ? 12 : 0));
    if (art === "cards") {
      try { f.cols = Math.max(1, getComputedStyle(el).gridTemplateColumns.split(" ").length); } catch (_) {}
    }
    return f;
  }

  function fensterBereich(el, art) {
    const f = _fenster[art];
    const cols = art === "cards" ? f.cols : 1;
    const h = f.h || (art === "cards" ? 200 : art === "rows" ? 112 : 34);
    const kopf = art === "list" ? 26 : (art === "rows" ? (el._kopfH || 0) : 0);
    const top = Math.max(0, el.scrollTop - kopf);
    const zeilen = Math.ceil(el.clientHeight / h) + PUFFER_ZEILEN * 2;
    const ersteZeile = Math.max(0, Math.floor(top / h) - PUFFER_ZEILEN);
    const gesamtZeilen = Math.ceil(_items.length / cols);
    const letzteZeile = Math.min(gesamtZeilen, ersteZeile + zeilen);
    return {
      start: ersteZeile * cols, end: Math.min(_items.length, letzteZeile * cols),
      oben: ersteZeile * h, unten: Math.max(0, (gesamtZeilen - letzteZeile) * h),
    };
  }

  function fensterHtml(el, art, inhalt) {
    const b = fensterBereich(el, art);
    const span = art === "cards" ? "grid-column:1/-1;" : "";
    const teile = [];
    for (let i = b.start; i < b.end; i++) teile.push(inhalt(_items[i], i));
    el._fensterBereich = b;
    return `<div class="lib-platz" style="${span}height:${b.oben}px"></div>` +
      teile.join("") + `<div class="lib-platz" style="${span}height:${b.unten}px"></div>`;
  }

  let _messungLaeuft = false;
  function fensterNachMessung(el, art) {
    if (_messungLaeuft) return;          // nie rekursiv nachmessen
    const vorher = _fenster[art].h, colsVorher = _fenster[art].cols;
    const f = fensterMessen(el, art);
    // Nur bei echter Änderung (> 1 px / andere Spaltenzahl) EINMAL neu setzen.
    // WebKit lieferte beim Umschalten der Scrollleiste minimal andere Höhen —
    // ohne Schwelle baute sich das Fenster endlos neu (99 % CPU, 4 GB).
    if (Math.abs(vorher - f.h) > 1 || (art === "cards" && colsVorher !== f.cols)) {
      _messungLaeuft = true;
      try { _fensterMaler(art)(); }
      finally { _messungLaeuft = false; }
    }
  }

  /** Beim Scrollen: nur neu bauen, wenn sich das Fenster verschoben hat. */
  function fensterAktualisieren(el, art) {
    if (_fensterRaf) return;
    _fensterRaf = requestAnimationFrame(() => {
      _fensterRaf = 0;
      if (_unmounted || !el.isConnected || !_items.length) return;
      const b = fensterBereich(el, art), alt = el._fensterBereich;
      if (alt && alt.start === b.start && alt.end === b.end) return;
      _fensterMaler(art)();
    });
  }

  // Vorschaubilder nur fürs Fenster holen; Vorrat begrenzen, damit 10.000
  // Touren nicht 10.000 data-URLs im Speicher halten.
  const THUMB_VORRAT = 900;
  let _thumbAnfrage = 0;
  async function fensterThumbs(el) {
    const b = el._fensterBereich; if (!b) return;
    const fehlt = [];
    for (let i = b.start; i < b.end; i++) {
      const it = _items[i];
      if (it && it.image && !it.thumb_url && it.thumb_url !== "") fehlt.push(it.image);
    }
    if (!fehlt.length) return;
    const meine = ++_thumbAnfrage;
    const res = await api().library_thumbs(fehlt.slice(0, 400));
    if (_unmounted || !res || !res.ok) return;
    for (let i = b.start; i < b.end; i++) {
      const it = _items[i];
      if (!it || !it.image || it.thumb_url) continue;
      if (res.thumbs[it.image] === undefined) continue;
      it.thumb_url = res.thumbs[it.image] || "";
      const img = el.querySelector(`[data-i="${i}"] img[data-lazy]`);
      if (img && it.thumb_url) { img.src = it.thumb_url; img.removeAttribute("data-lazy"); }
      else if (img && !it.thumb_url) img.remove();
    }
    // Vorrat stutzen: weit weg vom Fenster vergessen
    let vorrat = 0;
    for (const it of _items) if (it.thumb_url) vorrat++;
    if (vorrat > THUMB_VORRAT) {
      for (let i = 0; i < _items.length; i++) {
        if (i >= b.start - 300 && i < b.end + 300) continue;
        if (_items[i].thumb_url) { delete _items[i].thumb_url; if (--vorrat <= THUMB_VORRAT) break; }
      }
    }
    if (meine !== _thumbAnfrage) return;
  }

  function thumbImg(it, klasse) {
    if (it.thumb_url) return `<img src="${it.thumb_url}" alt="" loading="lazy">`;
    if (it.thumb_url === "" || !it.image) return klasse === "card" ? `<span class="lib-card-nothumb">?</span>` : "";
    return `<img data-lazy="1" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">`;
  }

  function renderGrid() {
    if (!_items.length) { grid.innerHTML = emptyHtml(); bindEmpty(); return; }
    grid.innerHTML = fensterHtml(grid, "cards", (it, i) => cardHtml(it, i));
    bindItemClicks(grid);
    fensterNachMessung(grid, "cards");
    fensterThumbs(grid);
  }

  // ── Spaltenbreiten der Listenansicht (04.09.2026, Marc: „oben ziehen können,
  //    Einstellungen merken") ─────────────────────────────────────────────
  // Gespeichert als Pixel je Spalte in settings.library.col_widths (10 Werte).
  // Ohne Eintrag gilt das CSS-Raster (minmax/fr). Beim ersten Ziehen werden
  // die gerade gemessenen Breiten aller Spalten übernommen, damit nichts springt.
  function _spaltenBreiten() {
    try { const w = _settingsCache && _settingsCache.library && _settingsCache.library.col_widths;
      return (Array.isArray(w) && w.length === LIST_COLS.length && w.every(v => v > 0)) ? w.slice() : null; } catch (_) { return null; }
  }
  function _spaltenBreitenAnwenden(box, breiten) {
    const w = breiten || _spaltenBreiten();
    if (!w) { box.style.removeProperty("--lib-cols"); return; }
    // letzte Spalte flexibel, damit die Zeile die Breite der Liste füllt
    box.style.setProperty("--lib-cols", w.slice(0, -1).map(v => Math.round(v) + "px").join(" ") + " minmax(0, 1fr)");
  }
  function _spaltenGriffeBinden(box) {
    const head = box.querySelector(".lib-row-head");
    if (!head) return;
    head.querySelectorAll("[data-grip]").forEach(g => {
      g.addEventListener("click", (e) => e.stopPropagation());
      g.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        saveSettings({ library: { col_widths: null } }, { immediate: true });
        if (_settingsCache && _settingsCache.library) delete _settingsCache.library.col_widths;
        _spaltenBreitenAnwenden(box, null);
      });
      g.addEventListener("mousedown", (e) => {
        e.preventDefault(); e.stopPropagation();
        const i = +g.dataset.grip;
        const zellen = Array.from(head.children);
        const w = _spaltenBreiten() || zellen.map(z => z.getBoundingClientRect().width);
        const startX = e.clientX, startW = w[i];
        document.body.style.cursor = "col-resize";
        const move = (ev) => { w[i] = Math.max(36, startW + (ev.clientX - startX)); _spaltenBreitenAnwenden(box, w); };
        const up = () => {
          document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up);
          document.body.style.cursor = "";
          const rund = w.map(v => Math.round(v));
          if (!_settingsCache.library) _settingsCache.library = {};
          _settingsCache.library.col_widths = rund;
          saveSettings({ library: { col_widths: rund } }, { immediate: true });
        };
        document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
      });
    });
  }

  function renderList() {
    const box = $("lib-list");
    if (!_items.length) { box.innerHTML = emptyHtml(); bindEmpty(); return; }
    // In einer Sammlung gilt die von Hand gelegte Reihenfolge — dort wäre eine
    // anklickbare Kopfzeile eine Falle: der erste Klick würfe die Anordnung um,
    // die jemand gerade mühsam gelegt hat.
    const sortierbar = !state.collection_id;
    box.innerHTML = `
      <div class="lib-row lib-row-head">
        ${LIST_COLS.map((c, i) => {
          // 04.09.2026 (Marc): Griff am rechten Rand jeder Spalte — ziehen stellt
          // die Breite ein, Doppelklick setzt zurück. Breiten in settings.library.col_widths.
          const grip = i < LIST_COLS.length - 1
            ? `<i class="lib-th-grip" data-grip="${i}" title="${esc(T("library.col_resize_tip", "Ziehen: Spaltenbreite · Doppelklick: zurücksetzen"))}"></i>` : "";
          if (!sortierbar || !c.sort) return `<span>${esc(c.label())}${grip}</span>`;
          const an = sortPfeil(c);
          return `<span class="lib-th${an ? " is-sort" : ""}" data-col="${c.key}"
            role="button" tabindex="0"
            title="${esc(T("library.sort_by_head", "Nach dieser Spalte sortieren"))}"
            >${esc(c.label())}<i class="lib-th-pfeil">${an}</i>${grip}</span>`;
        }).join("")}
      </div>
      ${fensterHtml(box, "list", (it, i) => rowHtml(it, i))}`;
    _spaltenBreitenAnwenden(box);
    _spaltenGriffeBinden(box);
    box.querySelectorAll("[data-col]").forEach(th => {
      const spalte = LIST_COLS.find(c => c.key === th.dataset.col);
      const um = () => {
        const neu = naechsteSortierung(spalte);
        if (!neu) return;
        state.sort = neu;
        store.set("sort", neu);
        const sel = document.getElementById("lib-sort");
        if (sel) sel.value = neu;      // Auswahlfeld und Kopfzeile bleiben einig
        zuerstGeoWeg();
        reload();
      };
      th.onclick = um;
      th.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); um(); }
      };
    });
    bindItemClicks(box);
    fensterNachMessung(box, "list");
    fensterThumbs(box);
  }

  // ── Rechtsklick-Menü + Ziehen in eine Sammlung (Marc, 08.09.2026) ────────
  // „Es sollte im Archiv ein Rechtsklick gehen, wo man dann auch sagen kann,
  // Meta öffnen, zur Sammlung hinzufügen und so weiter. Außerdem würde ich gern
  // per Drag and Drop eine Tour einfach in eine Sammlung ziehen können."
  let _ctxWeg = null;
  function kontextmenuZu() {
    if (_ctxWeg) { try { _ctxWeg(); } catch (_) {} _ctxWeg = null; }
  }
  function oeffneKontextmenu(x, y, eintraege) {
    kontextmenuZu();
    const box = document.createElement("div");
    box.className = "lib-ctxmenu";
    box.setAttribute("role", "menu");
    for (const e of eintraege) {
      if (e === "-") { box.appendChild(document.createElement("hr")); continue; }
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lib-ctx-item" + (e.gefahr ? " lib-btn-danger" : "");
      b.textContent = e.text;
      b.onclick = () => { kontextmenuZu(); try { e.tun(); } catch (err) { applog && applog("warn", "[archiv-menu] " + err); } };
      box.appendChild(b);
    }
    document.body.appendChild(box);
    // Innerhalb des Fensters halten — am rechten/unteren Rand sonst abgeschnitten.
    const r = box.getBoundingClientRect();
    box.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 6)) + "px";
    box.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 6)) + "px";
    const zu = (ev) => { if (!ev || !box.contains(ev.target)) kontextmenuZu(); };
    const taste = (ev) => { if (ev.key === "Escape") kontextmenuZu(); };
    // 11.10.2026 (Beta-Tester, Windows: „Im Animator öffnen“ reagiert nicht) — nur wenn das FENSTER den Fokus verliert.
    // Mit `true` (Capture) kam hier auch der Blur jedes Eingabefelds an: Bei markierten Touren hat die Sammel-Spalte
    // rechts ein Feld im Fokus; der Druck auf den Menüpunkt nahm ihm den Fokus, das Menü schloss sich vor dem Klick.
    const fensterWeg = (ev) => { if (ev.target === window) kontextmenuZu(); };
    setTimeout(() => {
      if (!box.isConnected) return;   // schon wieder zu (zweites Menü im selben Augenblick): keine Wächter hinterlassen
      document.addEventListener("mousedown", zu, true);
      document.addEventListener("keydown", taste, true);
      window.addEventListener("blur", fensterWeg);
    }, 0);
    _ctxWeg = () => {
      document.removeEventListener("mousedown", zu, true);
      document.removeEventListener("keydown", taste, true);
      window.removeEventListener("blur", fensterWeg);
      try { box.remove(); } catch (_) {}
    };
  }

  /** Die Touren, auf die sich eine Aktion bezieht: die Mehrfachauswahl, wenn
   *  die angefasste Tour dazugehört — sonst nur diese eine (wie im Finder). */
  function _ctxPfade(it) {
    if (_multi.size && _multi.has(it.path)) return Array.from(_multi);
    return [it.path];
  }

  /** Touren in eine Sammlung legen — der eine Weg für Ziehen mit der Maus und
   *  für das native Drag-and-Drop. */
  async function _inSammlungLegen(cid, pfade) {
    if (!cid || !pfade || !pfade.length) return;
    const vorher = await api().library_collection_items(cid);
    const ordnung = ((vorher && vorher.items) || []).map(x => x.path);
    await api().library_collection_add(cid, pfade);
    await api().library_collection_sort_by_date(cid);
    _libUndoPush(T("library.undo.col_add", "Zur Sammlung hinzugefügt"),
      async () => { await api().library_collection_remove(cid, pfade);
                    await api().library_collection_set_order(cid, ordnung); },
      async () => { await api().library_collection_add(cid, pfade);
                    await api().library_collection_sort_by_date(cid); });
    await reloadCollections();
    if (_sel) renderTrackCollections(_sel);
    if (state.collection_id) reload();
    toast(pfade.length === 1
      ? T("library.col_added", "Zur Sammlung hinzugefügt.")
      : `${pfade.length} ${T("library.col_added_many", "Touren zur Sammlung hinzugefügt.")}`, "info");
  }

  // 08.09.2026 (Marc: „in eine Sammlung reinziehen geht immer noch nicht"):
  // Das native Drag-and-Drop des Browsers zieht in der App-WebView nicht
  // zuverlässig los — im kopflosen Chromium schon, im Fenster nicht. Darum
  // ziehen wir selbst: Maus drücken, ein Stück bewegen, über der Sammlung
  // loslassen. Das läuft überall gleich und braucht keine Zwischenablage.
  let _zieht = null;      // { pfade, chip, ziel } während des Ziehens
  let _zogGerade = false; // unterdrückt den Klick direkt nach dem Ziehen

  function _zielUnter(x, y) {
    const el = document.elementFromPoint(x, y);
    return el ? el.closest("#lib-cols .lib-nav-item[data-col]") : null;
  }

  function _ziehStarten(pfade, x, y, name) {
    const chip = document.createElement("div");
    chip.className = "lib-ziehchip";
    chip.textContent = pfade.length > 1
      ? `${pfade.length} ${T("library.tours", "Touren")}`
      : (name || T("library.tour", "Tour"));
    document.body.appendChild(chip);
    document.body.classList.add("lib-zieht");
    _zieht = { pfade, chip, ziel: null };
    _ziehBewegen(x, y);
  }

  function _ziehBewegen(x, y) {
    if (!_zieht) return;
    _zieht.chip.style.left = (x + 12) + "px";
    _zieht.chip.style.top = (y + 12) + "px";
    const ziel = _zielUnter(x, y);
    if (ziel !== _zieht.ziel) {
      if (_zieht.ziel) _zieht.ziel.classList.remove("is-drop");
      if (ziel) ziel.classList.add("is-drop");
      _zieht.ziel = ziel;
    }
  }

  async function _ziehBeenden(x, y) {
    if (!_zieht) return;
    const { pfade, chip, ziel } = _zieht;
    _zieht = null;
    try { chip.remove(); } catch (_) {}
    document.body.classList.remove("lib-zieht");
    if (ziel) {
      ziel.classList.remove("is-drop");
      const cid = parseInt(ziel.dataset.col, 10);
      await _inSammlungLegen(cid, pfade);
    }
  }

  function itemKontextmenu(it, x, y) {
    const pfade = _ctxPfade(it);
    const viele = pfade.length > 1;
    const eintraege = [];
    // Alles, was die Detailspalte rechts anbietet (Marc, 08.09.2026: „mach mal
    // mit dem Rechtsklick alles, was ich rechts aufmachen kann, Inspektor und so
    // weiter"). Reihenfolge wie dort: die fünf Werkzeuge, dann die Ghost-Spur.
    const werkzeuge = [
      ["animator", "📂 " + T("library.open_animator", "Im Animator öffnen")],
      ["tourmap", "🗺 " + T("library.open_tourmap", "Tour-Karte")],
      ["heightanim", "📈 " + T("library.open_height", "Daten-Animator")],
      ["geotagger", "📷 " + T("library.open_geotagger", "Fotos verorten")],
      ["gpxinspect", "🔍 " + T("library.open_inspect", "Inspektor")],
    ];
    if (!viele && window.rzTourSeite) {
      // 08.10.2026 — die Tour mit allen Fotos und Clips
      eintraege.push({ text: "🗺 " + T("tourseite.oeffnen_ctx", "Tour-Seite öffnen (Karte, Fotos, Clips)"), tun: () => { select(it); tourSeiteOeffnen(it); } });
    }
    if (window.rzArchivExport) {
      // 08.10.2026 (Marc: „das sollte auf jeden Fall auch mit Rechtsklick gehen: ‚Exportieren …‘“)
      eintraege.push({ text: "⬇ " + (viele ? T("export.touren_ctx_n", "{n} Touren exportieren …", { n: pfade.length }) : T("export.tour_ctx", "Exportieren …")),
                       tun: () => window.rzArchivExport.touren(pfade, viele ? "" : (it.name || "")) });
    }
    if (eintraege.length) eintraege.push("-");
    if (!viele) {
      for (const [slug, text] of werkzeuge) {
        eintraege.push({ text, tun: () => { select(it); openIn(slug); } });
      }
      // 01.11.2026 — statt „Schnell-Video …“ (im Assistenten aufgegangen)
      eintraege.push({ text: "🧭 " + T("assistent.knopf", "Video-Assistent …"), tun: () => { select(it); if (window.rzVideoAssistentStarten) window.rzVideoAssistentStarten(() => openIn("animator")); } });
      eintraege.push("-");
      eintraege.push({ text: "ℹ️ " + T("library.ctx_details", "Details anzeigen"), tun: () => { select(it); } });
    }
    eintraege.push({ text: "◼ " + T("library.ghost.take_short", "Als ganze Tour"), tun: () => alsGhost(pfade) });
    if (!viele) {
      eintraege.push("-");
      eintraege.push({ text: (it.fav ? "☆ " + T("library.ctx_unfav", "Kein Favorit mehr")
                                     : "★ " + T("library.ctx_fav", "Als Favorit merken")),
                       tun: async () => {
                         const neu2 = !it.fav;
                         await api().library_set_fields(it.path, neu2, null, null);
                         it.fav = neu2 ? 1 : 0;
                         renderView(); renderDetail(); reloadStats();
                       } });
      eintraege.push({ text: "✏️ " + T("library.ctx_rename", "Umbenennen …"),
                       tun: () => { select(it); setTimeout(() => {
                         const f = document.getElementById("lib-d-name");
                         if (f) { f.focus(); f.select(); }
                       }, 250); } });
      eintraege.push({ text: "📁↗ " + T("library.reveal", "Im Finder zeigen"),
                       tun: () => api().library_reveal(it.path) });
    }
    eintraege.push("-");
    eintraege.push({ text: "📁 " + (viele
                       ? `${pfade.length} ${T("library.col_add_many", "Touren zu einer Sammlung")}`
                       : T("library.col_add", "Zu Sammlung")),
                     tun: () => addToCollectionDialog(pfade) });
    if (state.collection_id) {
      eintraege.push({ text: "📁− " + T("library.col_remove", "Aus dieser Sammlung nehmen"),
                       tun: async () => {
                         const cid = state.collection_id;
                         await api().library_collection_remove(cid, pfade);
                         _libUndoPush(T("library.undo.col_remove", "Aus der Sammlung genommen"),
                           async () => { await api().library_collection_add(cid, pfade); },
                           async () => { await api().library_collection_remove(cid, pfade); });
                         await reloadCollections(); reload();
                       } });
    }
    eintraege.push("-");
    eintraege.push({ text: "🗑 " + T("library.trash", "In den Papierkorb"), gefahr: true,
                     tun: async () => {
                       if (!await frageTrash(pfade.length, viele ? "" : it.path)) return;
                       await trashViele(pfade);
                       _multi.clear(); reload();
                     } });
    oeffneKontextmenu(x, y, eintraege);
  }

  function bindItemClicks(root) {
    root.querySelectorAll("[data-i]").forEach(btn => {
      btn.onclick = (e) => {
        if (_zogGerade) return;   // war ein Ziehen, kein Klick
        const i = parseInt(btn.dataset.i, 10);
        const it = _items[i];
        if (!it) return;
        if (e.metaKey || e.ctrlKey) {
          // Einzeln dazu oder weg. ⚠️ Die zuerst NORMAL angeklickte Tour steht
          // nur in `_sel`, nie in `_multi` — ein ⌘-Klick auf genau sie hätte
          // sie deshalb HINZUGEFÜGT statt abgewählt („ich muss falsch
          // ausgewählte wieder abwählen können", Marc 28.08.2026). Darum wird
          // die Einzel-Auswahl beim ersten ⌘-Klick erst Teil der Menge — wie
          // im Finder.
          if (!_multi.size && _sel) _multi.add(_sel.path);
          if (_multi.has(it.path)) _multi.delete(it.path); else _multi.add(it.path);
          if (_multi.size) {
            _sel = _multi.has(it.path) ? it : (multiItems()[0] || null);
          } else {
            _sel = null;             // alles abgewählt → auch die Detailspalte leeren
          }
          _ankerIdx = i;
        } else if (e.shiftKey && _ankerIdx >= 0) {
          // Bereich vom Anker bis hier
          const [a2, b2] = _ankerIdx < i ? [_ankerIdx, i] : [i, _ankerIdx];
          for (let k = a2; k <= b2; k++) if (_items[k]) _multi.add(_items[k].path);
          _sel = it;
        } else {
          _multi.clear();
          _ankerIdx = i;
          select(it);
          return;
        }
        renderView();
        renderDetail();
      };
      // Rechtsklick: Menü zur angefassten Tour (Marc, 08.09.2026). Gehört sie
      // nicht zur laufenden Mehrfachauswahl, wird sie vorher ausgewählt — wie
      // im Finder, sonst zielt das Menü auf etwas anderes als das Angeklickte.
      btn.oncontextmenu = (e) => {
        e.preventDefault();
        const it2 = _items[parseInt(btn.dataset.i, 10)];
        if (!it2) return;
        if (!(_multi.size && _multi.has(it2.path))) { _multi.clear(); select(it2); }
        itemKontextmenu(it2, e.clientX, e.clientY);
      };
      // Ziehen in eine Sammlung (Marc, 08.09.2026). Gezogen wird die Auswahl,
      // wenn die angefasste Tour dazugehört, sonst diese eine.
      //
      // ⚠️ NICHT über das native Drag-and-Drop des Browsers: in der App-WebView
      // zieht es gar nicht erst los (Marcs Befund), und dort wo es losgeht,
      // schluckt es ab dem ersten Bild alle mousemove-Ereignisse — dann steht
      // unser eigenes Ziehen still. Genau ein Weg, überall derselbe.
      btn.draggable = false;
      btn.onmousedown = (e) => {
        if (e.button !== 0) return;
        const it2 = _items[parseInt(btn.dataset.i, 10)];
        if (!it2) return;
        const x0 = e.clientX, y0 = e.clientY;
        let los = false;
        const bewegen = (ev) => {
          if (!los) {
            if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 6) return;
            los = true;
            _ziehStarten(_ctxPfade(it2), ev.clientX, ev.clientY, it2.name);
          }
          ev.preventDefault();
          _ziehBewegen(ev.clientX, ev.clientY);
        };
        const hoch = async (ev) => {
          document.removeEventListener("mousemove", bewegen, true);
          document.removeEventListener("mouseup", hoch, true);
          if (!los) return;
          _zogGerade = true;
          setTimeout(() => { _zogGerade = false; }, 0);
          await _ziehBeenden(ev.clientX, ev.clientY);
        };
        document.addEventListener("mousemove", bewegen, true);
        document.addEventListener("mouseup", hoch, true);
      };
      btn.ondblclick = () => {
        if (_multi.size > 1) return;
        // Im Ghost-Modus heißt Doppelklick „diese hier" — NICHT „öffnen", was den
        // Haupt-Track ersetzen würde (Marc, 27.08.2026).
        const dbl = _items[parseInt(btn.dataset.i, 10)];
        if (_ghostModus()) { if (dbl) alsGhost([dbl.path]); return; }
        // 08.10.2026 — Doppelklick öffnet die Tour-Seite: Karte, alle Fotos
        // und Clips, von dort Video, Karte, Export. Im Animator öffnen bleibt im Kontextmenü und in den Details.
        if (dbl && window.rzTourSeite) { tourSeiteOeffnen(dbl); return; }
        openIn("animator");
      };
    });
  }

  function tourSeiteOeffnen(it, beiFoto) {
    if (!it || !window.rzTourSeite) return;
    window.rzTourSeite.oeffnen({ geo_hash: it.geo_hash || "", path: it.path, name: it.name || "" }, beiFoto || "");
  }
  window.__rzLibDetailNeu = () => { try { renderDetail(); } catch (_) {} };
  // 11.11.2026 — nach „Höhen ergänzen“ auf der Tour-Seite: Liste neu, neue Version gewählt
  window.__rzLibNeuLaden = async (gh) => { try { await reload(); const neu = gh && _items.find(i => i.geo_hash === gh); if (neu) { _sel = neu; store.set("sel", neu.path); } } catch (e) { if (window.rzSwallow) rzSwallow(e, "library:neu-laden"); } };
  // Reise-Seite: „Als Reise-Video“ = derselbe Dialog wie „Zu einem Video zusammenführen“ (Touren aus der Liste)
  window.__rzLibZusammenfuehren = (pfade) => { const its = _items.filter(i => (pfade || []).includes(i.path)); if (its.length > 1) openMergeDialog(its); };

  function multiItems() {
    return _items.filter(i => _multi.has(i.path));
  }

  // ── Statistik ─────────────────────────────────────────────────────────
  /* Vergleich der Fortbewegungsarten über Jahre oder Monate (Wunsch
   * Beta-Tester: „Vergleichen von Fortbewegungsarten Monat mit Monat und Jahr
   * mit Jahr — wie viel km und/oder Zeit ich gewandert, gelaufen und Fahrrad
   * gefahren bin").
   *
   * Eine Tabelle, keine Balken: Beim Vergleichen liest man Zahlen ab und
   * rechnet im Kopf nach — dafür sind Balken das falsche Werkzeug. Die stärkste
   * Zelle je Zeitraum ist hervorgehoben, damit man den Verlauf trotzdem sieht,
   * ohne jede Zahl zu lesen.
   */
  let _vglEbene = store.get("vgl_ebene", "year");   // "year" | "month"
  let _vglMass  = store.get("vgl_mass", "km");      // "km" | "hours" | "n"
  // Sortierung der Vergleichstabelle. Spalte "" = Zeitraum (chronologisch),
  // sonst der Schlüssel einer Fortbewegungsart oder "sum".
  let _vglSort  = store.getJson("vgl_sort", { spalte: "", ab: false });
  // Spalten zusammenfassen (Wunsch Beta-Tester). Wer drei Räder getrennt führt,
  // hat sonst fünf schmale Rad-Spalten, wo eine breite die Frage beantwortet:
  // wie viel war ich überhaupt mit dem Rad unterwegs?
  let _vglGrp   = store.getJson("vgl_grp", false);

  /** Eine klickbare Kopfzelle der Vergleichstabelle. */
  function vglKopf(spalte, text, extra) {
    const an = _vglSort.spalte === spalte;
    const pfeil = an ? (_vglSort.ab ? " ▲" : " ▼") : "";
    return `<th class="lib-vgl-th${an ? " is-sort" : ""}${extra ? " " + extra : ""}"
      data-vgl-sort="${esc(spalte)}" role="button" tabindex="0"
      title="${esc(T("library.stat_sort_hint", "Kopfzeile anklicken zum Sortieren"))}"
      >${esc(text)}<span class="lib-vgl-pfeil">${pfeil}</span></th>`;
  }

  function vergleichHtml(s) {
    const roh = _vglEbene === "year" ? (s.act_by_year || [])
      : _vglEbene === "week" ? (s.act_by_week || [])
      : (s.act_by_month || []);
    if (!roh.length) return "";

    // Zeiträume und Arten einsammeln — beides in der Reihenfolge, in der es
    // auftritt bzw. nach Gesamtgröße.
    const zeitraeume = [];
    const proArt = new Map();
    const zellen = new Map();      // "zeitraum|art" → Wert
    let _nMitDatum = 0;
    for (const r of roh) {
      // 25.09.2026 (Klicktest AR-12): Touren ohne erkannte Art bekommen eine eigene
      // Spalte „ohne Art“ — vorher fielen sie still heraus, und die Summe ging
      // gegenüber der Übersicht nicht auf (7227 statt 7430 km).
      const art = r.activity || VGL_OHNE_ART;
      _nMitDatum += r.n || 0;
      const z = _vglEbene === "year" ? String(r.year)
        : _vglEbene === "week" ? r.week : r.month;
      if (!zeitraeume.includes(z)) zeitraeume.push(z);
      const wert = r[_vglMass] || 0;
      // Beim Zusammenfassen fallen mehrere Zeilen auf dieselbe Zelle — deshalb
      // addieren statt setzen. Ohne das gewänne die zuletzt gelesene Radart und
      // der Rest verschwände lautlos.
      const spalte = _vglGrp ? gruppeVon(art) : art;
      const schluessel = z + "|" + spalte;
      zellen.set(schluessel, (zellen.get(schluessel) || 0) + wert);
      proArt.set(spalte, (proArt.get(spalte) || 0) + wert);
    }
    if (!zeitraeume.length) return "";

    // Nur Arten zeigen, die überhaupt vorkommen — die stärksten zuerst, „ohne Art“ am Ende.
    const arten = [...proArt.entries()]
      .sort((a, b) => ((a[0] === VGL_OHNE_ART) - (b[0] === VGL_OHNE_ART)) || (b[1] - a[1]))
      .map(x => x[0]);
    // Touren ohne Datum lassen sich keinem Zeitraum zuordnen — sagen statt verschweigen.
    const _ohneDatum = Math.max(0, (s.n_tracks || 0) - _nMitDatum);
    // Früher endeten die Monate nach zwei Jahren („Bei Monat werden die Monate
    // für 2 Jahre angezeigt. Auch hier wäre es schön, wenn alle Jahre
    // berücksichtigt werden."). Jetzt sind alle drin; die Tabelle scrollt.
    const sichtbar = zeitraeume.slice();
    const wertVon = (z) => _vglSort.spalte === "sum"
      ? arten.reduce((n, a) => n + (zellen.get(z + "|" + a) || 0), 0)
      : (zellen.get(z + "|" + _vglSort.spalte) || 0);
    if (_vglSort.spalte) {
      sichtbar.sort((a, b) => wertVon(b) - wertVon(a));
    }
    if (_vglSort.ab) sichtbar.reverse();

    const einheit = _vglMass === "km" ? "km" : (_vglMass === "hours" ? "h" : "×");
    const zeige = (v) => !v ? "·" : (_vglMass === "n" ? num(v) : num(Math.round(v)));
    const label = (z) => {
      if (_vglEbene === "year") return z;
      // ISO-Woche kommt als „2025-W23" — daraus wird „KW 23 '25".
      if (_vglEbene === "week") return `KW ${z.slice(6)} '${z.slice(2, 4)}`;
      return `${MONTHS[parseInt(z.slice(5, 7), 10) - 1]} ${z.slice(2, 4)}`;
    };

    // Je Zeitraum die stärkste Art hervorheben.
    const spitze = new Map();
    for (const z of sichtbar) {
      let best = 0, wer = "";
      for (const a of arten) {
        const v = zellen.get(z + "|" + a) || 0;
        if (v > best) { best = v; wer = a; }
      }
      if (wer) spitze.set(z, wer);
    }

    const summe = (a) => sichtbar.reduce((n, z) => n + (zellen.get(z + "|" + a) || 0), 0);

    return `
      <div class="lib-chart">
        <div class="lib-chart-title">
          ${T("library.stat_compare", "Fortbewegung im Vergleich")}
          <span class="lib-vgl-schalter">
            <button type="button" class="lib-vgl-btn${_vglEbene === "year" ? " is-on" : ""}" data-vgl-ebene="year">${T("library.stat_by_year", "Jahre")}</button>
            <button type="button" class="lib-vgl-btn${_vglEbene === "month" ? " is-on" : ""}" data-vgl-ebene="month">${T("library.stat_by_month", "Monate")}</button>
            <button type="button" class="lib-vgl-btn${_vglEbene === "week" ? " is-on" : ""}" data-vgl-ebene="week"
              title="${esc(T("library.stat_by_week_tip", "Nach ISO-Kalenderwochen. Am sinnvollsten zusammen mit einem eingestellten Zeitraum — sonst werden es sehr viele Zeilen."))}"
              >${T("library.stat_by_week", "Wochen")}</button>
            <span class="lib-vgl-sep"></span>
            <button type="button" class="lib-vgl-btn${_vglMass === "km" ? " is-on" : ""}" data-vgl-mass="km">km</button>
            <button type="button" class="lib-vgl-btn${_vglMass === "hours" ? " is-on" : ""}" data-vgl-mass="hours">${T("library.stat_hours_short", "Std.")}</button>
            <button type="button" class="lib-vgl-btn${_vglMass === "n" ? " is-on" : ""}" data-vgl-mass="n">${T("library.stat_count_short", "Anzahl")}</button>
            <span class="lib-vgl-sep"></span>
            <button type="button" class="lib-vgl-btn${_vglGrp ? " is-on" : ""}"
              id="lib-vgl-grp"
              title="${esc(T("library.stat_group_help", "Fasst alle Rad-Arten zu einer Spalte zusammen und alles zu Fuß zu einer zweiten."))}"
              >${T("library.stat_group", "Zusammenfassen")}</button>
          </span>
        </div>
        <div class="lib-vgl-scroll">
          <table class="lib-vgl">
            <thead><tr>
              ${vglKopf("", _vglEbene === "year" ? T("library.year", "Jahr")
                : _vglEbene === "week" ? T("library.week", "Woche")
                : T("library.month", "Monat"))}
              ${arten.map(a => vglKopf(a, a === VGL_OHNE_ART ? T("library.act_ohne_art", "ohne Art") : gruppenLabel(a))).join("")}
              ${vglKopf("sum", T("library.total", "Gesamt"), "lib-vgl-sum")}
            </tr></thead>
            <tbody>
              ${sichtbar.map(z => {
                const zeilenSumme = arten.reduce((n, a) => n + (zellen.get(z + "|" + a) || 0), 0);
                return `<tr>
                  <th>${esc(label(z))}</th>
                  ${arten.map(a => {
                    const v = zellen.get(z + "|" + a) || 0;
                    return `<td class="${spitze.get(z) === a ? "is-top" : ""}${v ? "" : " is-leer"}">${zeige(v)}</td>`;
                  }).join("")}
                  <td class="lib-vgl-sum">${zeige(zeilenSumme)}</td>
                </tr>`;
              }).join("")}
            </tbody>
            <tfoot><tr>
              <th>${T("library.total", "Gesamt")}</th>
              ${arten.map(a => `<td>${zeige(summe(a))}</td>`).join("")}
              <td class="lib-vgl-sum">${zeige(arten.reduce((n, a) => n + summe(a), 0))}</td>
            </tr></tfoot>
          </table>
        </div>
        <div class="lib-chart-hint">${T("library.stat_compare_hint", "Alle Zahlen in")} ${einheit} · ${
          T("library.stat_sort_hint", "Kopfzeile anklicken zum Sortieren")}${
          // Wochen über Jahre hinweg sind hunderte Zeilen. Statt sie zu
          // deckeln (und damit still etwas wegzulassen) sagen wir, was hilft.
          (_vglEbene === "week" && sichtbar.length > 60 && !state.von && !state.bis)
            ? " · " + T("library.stat_week_hint",
                "{n} Wochen — mit einem Zeitraum oben wird die Tabelle lesbar.")
                .replace("{n}", num(sichtbar.length))
            : ""}${_ohneDatum ? " · " + T("library.stat_ohne_datum", "{n} Touren ohne Datum sind hier nicht enthalten.")
              .replace("{n}", num(_ohneDatum)) : ""}</div>
      </div>`;
  }

  /* 09.10.2026 — Statistik als Übersichtsseite: vier
     Kennzahlen, Strecke pro Jahr (Balken km + Linie Anzahl, Jahre | Monate | Gesamt), Bewegungsarten, Aktivität nach Monat
     (Jahre × Monate), häufigste Startpunkte mit kleiner Karte, längste Touren; die Vergleichstabelle bleibt darunter.
     Strich-Symbole aus ui/js/icons.js. */
  let _stKurve = store.get("st_kurve", "jahre");      // "jahre" | "monate" | "gesamt"
  let _stOrteAlle = false;
  let _stKarte = null;

  /** Strecke (Balken, km) und Anzahl Touren (Linie, rechte Achse) — SVG ohne Fremdbibliothek. */
  function stKurveHtml(s) {
    let reihe;
    if (_stKurve === "monate") {
      const m = new Map();
      for (const r of s.act_by_month || []) { const e = m.get(r.month) || { km: 0, n: 0 }; e.km += r.km || 0; e.n += r.n || 0; m.set(r.month, e); }
      reihe = [...m.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-24)
        .map(([k, v]) => ({ lbl: MONTHS[parseInt(k.slice(5, 7), 10) - 1] + (k.slice(5, 7) === "01" || m.size <= 12 ? " '" + k.slice(2, 4) : ""), km: v.km, n: v.n }));
    } else {
      const j = (s.years || []).slice().sort((a, b) => a.year - b.year);
      let summe = 0, nSumme = 0;
      reihe = j.map(r => _stKurve === "gesamt"
        ? { lbl: String(r.year), km: (summe += r.km || 0), n: (nSumme += r.n || 0) }
        : { lbl: String(r.year), km: r.km || 0, n: r.n || 0 });
    }
    if (!reihe.length) return `<div class="muted st-leer">${esc(T("library.stat_keine_daten", "Keine Touren mit Datum."))}</div>`;
    const W = 640, H = 230, L = 46, R = 40, O = 22, U = 28;
    const rund = (v) => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, v)))); return Math.ceil(v / p / (v / p > 5 ? 2 : 1)) * p * (v / p > 5 ? 2 : 1); };
    const maxKm = rund(Math.max(1, ...reihe.map(r => r.km))), maxN = rund(Math.max(1, ...reihe.map(r => r.n)));
    const bw = (W - L - R) / reihe.length, x = (i) => L + bw * i + bw / 2;
    const yKm = (v) => H - U - (v / maxKm) * (H - U - O), yN = (v) => H - U - (v / maxN) * (H - U - O);
    const raster = [0, 0.25, 0.5, 0.75, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${yKm(maxKm * f)}" y2="${yKm(maxKm * f)}" class="st-gitter"/>
      <text x="${L - 6}" y="${yKm(maxKm * f) + 4}" class="st-achse" text-anchor="end">${num(Math.round(maxKm * f))}</text>
      <text x="${W - R + 6}" y="${yN(maxN * f) + 4}" class="st-achse">${num(Math.round(maxN * f))}</text>`).join("");
    const letzte = reihe.length - 1;
    const balken = reihe.map((r, i) => {
      const h = Math.max(1, (H - U) - yKm(r.km)), bb = Math.min(46, bw * 0.62);
      return `<g><title>${esc(r.lbl)}: ${num(Math.round(r.km))} km · ${num(r.n)} ${esc(tourenWort(r.n))}</title>
        <rect x="${x(i) - bb / 2}" y="${yKm(r.km)}" width="${bb}" height="${h}" rx="3" class="st-balken${i === letzte && _stKurve !== "gesamt" ? " ist-jetzt" : ""}"/>
        ${reihe.length <= 14 ? `<text x="${x(i)}" y="${yKm(r.km) - 6}" class="st-wert" text-anchor="middle">${num(Math.round(r.km))}</text>` : ""}
        ${reihe.length <= 14 || i % Math.ceil(reihe.length / 12) === 0 ? `<text x="${x(i)}" y="${H - 8}" class="st-achse" text-anchor="middle">${esc(r.lbl)}</text>` : ""}</g>`;
    }).join("");
    const linie = reihe.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${yN(r.n).toFixed(1)}`).join(" ");
    const punkte = reihe.map((r, i) => `<circle cx="${x(i)}" cy="${yN(r.n)}" r="3.2" class="st-punkt"/>`).join("");
    return `<svg class="st-kurve" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(T("library.stat_strecke_jahr", "Strecke pro Jahr"))}">
        <text x="${L}" y="12" class="st-achse">${esc(T("library.stat_km", "Kilometer"))}</text>
        ${raster}${balken}<path d="${linie}" class="st-linie"/>${punkte}</svg>
      <div class="st-legende"><span><i class="st-l-balken"></i>${esc(T("library.stat_strecke_km", "Strecke (km)"))}</span>
        <span><i class="st-l-linie"></i>${esc(T("library.stat_anzahl", "Anzahl Touren"))}</span></div>`;
  }

  /** Jahre × Monate: wie viele Touren — dunkel wenig, Türkis viel. */
  function stMonateHtml(s) {
    const m = new Map();
    for (const r of s.act_by_month || []) m.set(r.month, (m.get(r.month) || { n: 0, km: 0 })), m.get(r.month).n += r.n || 0, m.get(r.month).km += r.km || 0;
    if (!m.size) return "";
    const jahre = [...new Set([...m.keys()].map(k => k.slice(0, 4)))].sort().reverse();
    const max = Math.max(1, ...[...m.values()].map(v => v.n));
    const stufe = (n) => !n ? 0 : Math.min(5, 1 + Math.floor((n / max) * 4.999));
    return `<div class="st-heat" style="grid-template-columns: 40px repeat(12, 1fr)">
        <span></span>${MONTHS.map(x => `<span class="st-heat-m">${esc(x)}</span>`).join("")}
        ${jahre.map(j => `<span class="st-heat-j">${j}</span>${MONTHS.map((mn, i) => {
          const v = m.get(`${j}-${String(i + 1).padStart(2, "0")}`) || { n: 0, km: 0 };
          return `<span class="st-heat-z st-s${stufe(v.n)}" title="${esc(mn + " " + j)}: ${num(v.n)} ${esc(tourenWort(v.n))}${v.km ? " · " + num(Math.round(v.km)) + " km" : ""}"></span>`;
        }).join("")}`).join("")}
      </div>
      <div class="st-heat-leg"><span class="muted">${esc(T("library.stat_weniger", "Weniger Touren"))}</span>${[1, 2, 3, 4, 5].map(i => `<span class="st-heat-z st-s${i}"></span>`).join("")}<span class="muted">${esc(T("library.stat_mehr", "Mehr Touren"))}</span></div>`;
  }

  function renderStats() {
    const s = _stats || {};
    const box = $("lib-stats");
    if (_stKarte) { try { _stKarte.remove(); } catch (_) {} _stKarte = null; }
    if (!s.n_tracks) { box.innerHTML = emptyHtml(); bindEmpty(); return; }
    const done = (s.done && s.done.n) || 0, plan = (s.planned && s.planned.n) || 0;
    const anteil = done + plan ? done / (done + plan) : 1;
    // Ring: gemacht (Türkis) / geplant (Koralle)
    const ring = (() => { const r = 15, u = 2 * Math.PI * r; return `<svg class="st-ring" viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="${r}" class="st-ring-plan"/><circle cx="20" cy="20" r="${r}" class="st-ring-done"
          stroke-dasharray="${(anteil * u).toFixed(1)} ${u.toFixed(1)}" transform="rotate(-90 20 20)"/></svg>`; })();
    const kpi = (sym, wert, einheit, label, unter, extra) => `<div class="st-kpi">
        <span class="st-kpi-sym">${SI(sym, 34)}</span>
        <div class="st-kpi-txt"><b>${wert}<i>${einheit ? " " + einheit : ""}</i></b><span>${esc(label)}</span>${unter ? `<small class="muted">${unter}</small>` : ""}</div>
        ${extra || ""}</div>`;
    const acts = (s.activities || []).slice().sort((a, b) => ((!a.activity) - (!b.activity)) || ((b.km || 0) - (a.km || 0)));
    const maxAkm = Math.max(1, ...acts.map(a => a.km || 0));
    const orte = (s.startorte || []).slice(0, _stOrteAlle ? 25 : 5);
    const maxOkm = Math.max(1, ...orte.map(o => o.km || 0));
    const mitLage = (s.startorte || []).filter(o => o.lat != null && o.lon != null);
    const tab = (k, txt) => `<button type="button" class="lib-vgl-btn${_stKurve === k ? " is-on" : ""}" data-st-kurve="${k}">${esc(txt)}</button>`;
    box.innerHTML = `
      <div class="lib-stats-inner st-seite">
        <div class="st-kopf">
          <div><h2 class="st-titel">${esc(T("library.stat_titel", "Statistiken"))}</h2>
            <div class="muted st-unter">${esc(T("library.stat_unter", "Deine Touren im Überblick"))} · <b>${esc(scopeTitle())}</b>${s.year_min ? ` · ${s.year_min}–${s.year_max}` : ""}${state.search ? ` · „${esc(state.search)}“` : ""}</div></div>
        </div>

        <div class="st-kpis">
          ${kpi("map-pinned", num(s.n_tracks), "", tourenWort(s.n_tracks),
               done + plan ? `${num(done)} ${esc(T("library.done_short", "gemacht"))} · ${num(plan)} ${esc(T("library.planned_n", "geplant"))}` : "", done && plan ? ring : "")}
          ${kpi("route", num(s.total_km), "km", T("library.distance", "Strecke"),
               `Ø ${num(s.avg_km)} km · ${esc(T("library.stat_longest", "Längste"))} ${num(s.longest_km)} km`)}
          ${kpi("mountain", num(s.total_ascent_m), "m", T("library.stat_aufstieg", "Aufstieg"),
               s.max_ascent_m ? `${esc(T("library.stat_max_tour", "max. je Tour"))} ${num(s.max_ascent_m)} m` : "")}
          ${kpi("clock", num(s.total_hours), "h", T("library.stat_in_bewegung", "in Bewegung"), "")}
        </div>

        <div class="st-reihe st-reihe-2">
          <div class="st-karte">
            <div class="st-k-kopf"><div><h3>${esc(_stKurve === "gesamt" ? T("library.stat_strecke_gesamt", "Strecke insgesamt") : _stKurve === "monate" ? T("library.stat_strecke_monat", "Strecke pro Monat") : T("library.stat_strecke_jahr", "Strecke pro Jahr"))}</h3>
              <div class="muted st-k-unter">${esc(T("library.stat_strecke_unter", "Kilometer und Anzahl Touren"))}</div></div>
              <span class="lib-vgl-schalter">${tab("jahre", T("library.stat_by_year", "Jahre"))}${tab("monate", T("library.stat_by_month", "Monate"))}${tab("gesamt", T("library.total", "Gesamt"))}</span></div>
            ${stKurveHtml(s)}
          </div>
          <div class="st-karte">
            <div class="st-k-kopf"><h3>${esc(T("library.stat_bewegungsarten", "Bewegungsarten"))}</h3></div>
            <div class="st-arten">${acts.map(a => `<div class="st-art" title="${num(a.n)} ${esc(tourenWort(a.n))}">
                <span class="st-art-sym">${SI(a.activity ? (ACT_SYMBOL[a.activity] || "route") : "ellipsis", 18)}</span>
                <span class="st-art-name">${esc(a.activity ? (ACT_LABELS[a.activity] || a.activity) : T("library.act_ohne_art", "ohne Art"))}</span>
                <span class="st-bar"><i style="width:${Math.max(1.5, ((a.km || 0) / maxAkm) * 100)}%"></i></span>
                <b>${num(Math.round(a.km || 0))} km</b></div>`).join("")}</div>
          </div>
        </div>

        <div class="st-reihe st-reihe-3">
          <div class="st-karte">
            <div class="st-k-kopf"><h3>${esc(T("library.stat_aktiv_monat", "Aktivität nach Monat"))}</h3></div>
            ${stMonateHtml(s) || `<div class="muted st-leer">${esc(T("library.stat_keine_daten", "Keine Touren mit Datum."))}</div>`}
          </div>
          <div class="st-karte st-orte-karte">
            <div class="st-k-kopf"><h3>${esc(T("library.stat_startpoints", "Häufigste Startpunkte"))}</h3>
              ${(s.startorte || []).length > 5 ? `<button type="button" class="st-alle" id="st-orte-alle">${esc(_stOrteAlle ? T("library.stat_weniger_zeigen", "Weniger zeigen") : T("library.stat_alle", "Alle anzeigen"))} ${SI(_stOrteAlle ? "chevron-down" : "arrow-right", 13)}</button>` : ""}</div>
            ${orte.length ? `<div class="st-orte${mitLage.length ? " mit-karte" : ""}">
              <div class="st-orte-liste">${orte.map((o, i) => `<div class="st-ort" title="${num(o.n)} ${esc(tourenWort(o.n))}">
                  <span class="st-rang">${i + 1}</span><span class="st-ort-name">${esc(o.ort)}</span>
                  <span class="st-bar"><i style="width:${Math.max(2, ((o.km || 0) / maxOkm) * 100)}%"></i></span><b>${num(Math.round(o.km || 0))} km</b></div>`).join("")}</div>
              ${mitLage.length ? `<div class="st-orte-map" id="st-orte-map"></div>` : ""}
            </div>` : `<div class="muted st-leer">${esc(T("library.stat_keine_orte", "Noch keine Orte — sie kommen, sobald die Touren benannt sind."))}</div>`}
          </div>
          <div class="st-karte">
            <div class="st-k-kopf"><h3>${esc(T("library.stat_top", "Die längsten Touren"))}</h3>
              <button type="button" class="st-alle" id="st-laengste-alle">${esc(T("library.stat_alle", "Alle anzeigen"))} ${SI("arrow-right", 13)}</button></div>
            <div class="lib-top st-top">${(s.longest || []).map((it, i) => `
                <button class="lib-top-row" data-top="${i}" type="button" title="${esc(fmtTourDate(it))}">
                  <span class="lib-top-n st-rang">${i + 1}</span>
                  <span class="lib-top-name">${esc(it.display_name || it.name)}</span>
                  <span class="lib-top-km">${fmtKmVal(it.distance_m || (it.distance_km || 0) * 1000)}</span>
                </button>`).join("")}</div>
          </div>
        </div>

        ${vergleichHtml(s)}
      </div>`;
    box.querySelectorAll("[data-st-kurve]").forEach(b => { b.onclick = () => { _stKurve = b.dataset.stKurve; store.set("st_kurve", _stKurve); renderStats(); }; });
    const oa = document.getElementById("st-orte-alle"); if (oa) oa.onclick = () => { _stOrteAlle = !_stOrteAlle; renderStats(); };
    const la = document.getElementById("st-laengste-alle");
    if (la) la.onclick = () => {
      setFilter("sort", "dist_desc"); sortAnzeigen();
      const v = document.querySelector('.lib-view[data-view="list"]'); if (v) v.click();
    };
    stOrteKarte(mitLage);
    // Umschalter der Vergleichs-Tabelle. Die Wahl wird gemerkt — wer nach
    // Stunden vergleicht, will das beim nächsten Öffnen meist wieder.
    box.querySelectorAll("[data-vgl-ebene]").forEach(b => {
      b.onclick = () => {
        _vglEbene = b.dataset.vglEbene;
        store.set("vgl_ebene", _vglEbene);
        renderStats();
      };
    });
    {
      const g = document.getElementById("lib-vgl-grp");
      if (g) g.onclick = () => {
        _vglGrp = !_vglGrp;
        store.setJson("vgl_grp", _vglGrp);
        // Die Sortierung zeigte womöglich auf eine Spalte, die es jetzt nicht
        // mehr gibt („Rennrad" nach dem Zusammenfassen) — dann zurück auf
        // chronologisch, statt still nach etwas Verschwundenem zu sortieren.
        if (_vglSort.spalte && _vglSort.spalte !== "sum") {
          _vglSort = { spalte: "", ab: false };
          store.setJson("vgl_sort", _vglSort);
        }
        renderStats();
      };
    }
    box.querySelectorAll("[data-vgl-mass]").forEach(b => {
      b.onclick = () => {
        _vglMass = b.dataset.vglMass;
        store.set("vgl_mass", _vglMass);
        renderStats();
      };
    });
    // Sortieren per Kopfzeile: erst Klick = diese Spalte, nochmal = umdrehen.
    box.querySelectorAll("[data-vgl-sort]").forEach(th => {
      const um = () => {
        const sp = th.dataset.vglSort;
        _vglSort = (_vglSort.spalte === sp)
          ? { spalte: sp, ab: !_vglSort.ab }
          : { spalte: sp, ab: false };
        store.setJson("vgl_sort", _vglSort);
        renderStats();
      };
      th.onclick = um;
      th.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); um(); }
      };
    });
    box.querySelectorAll("[data-top]").forEach(b => {
      b.onclick = () => {
        const it = (s.longest || [])[parseInt(b.dataset.top, 10)];
        if (!it) return;
        // ⚠️ Das Objekt aus der geladenen Liste ist das richtige (an ihm hängen
        // Auswahl und spätere Änderungen), aber in Karten- und Statistikansicht
        // wird OHNE Vorschaubilder geladen — es hat dort kein `thumb_url`. Die
        // Statistik liefert eins mit; ohne diese Übergabe stünde im Detail der
        // Platzhalter 🗺️, den ein Nutzer zu Recht für ein kaputtes Bild hielt.
        // 09.10.2026 — in der Statistik (ohne Detailspalte) gleich die Tour-Seite
        if (window.rzTourSeite) { window.rzTourSeite.oeffnen({ geo_hash: it.geo_hash, path: it.path, name: it.display_name || it.name }); return; }
        const treffer = _items.find(x => x.path === it.path);
        if (treffer && !treffer.thumb_url && it.thumb_url) treffer.thumb_url = it.thumb_url;
        select(treffer || it);
      };
    });
  }

  /** Kleine Nachtkarte mit den Startpunkten (Koralle, Größe nach Anzahl), nicht bedienbar. */
  function stOrteKarte(orte) {
    const el = document.getElementById("st-orte-map");
    if (!el || !orte.length || typeof createMap !== "function") return;
    try {
      const c = createMap({ container: el, styleKey: (typeof rzArchivStil === "function") ? rzArchivStil() : undefined,
        common: { center: [orte[0].lon, orte[0].lat], zoom: 5, interactive: false, attributionControl: true } });
      _stKarte = c.map; window.__rzStatKarte = c.map;   // Prüfstand
      const maxN = Math.max(1, ...orte.map(o => o.n));
      c.map.on("load", () => {
        if (_stKarte !== c.map) return;
        c.map.addSource("st-orte", { type: "geojson", data: { type: "FeatureCollection", features: orte.map((o, i) => ({
          type: "Feature", properties: { n: o.n, name: i < 3 ? o.ort : "" }, geometry: { type: "Point", coordinates: [o.lon, o.lat] } })) } });
        c.map.addLayer({ id: "st-orte-punkt", type: "circle", source: "st-orte", paint: {
          "circle-radius": ["interpolate", ["linear"], ["get", "n"], 1, 4, maxN, 9], "circle-color": "#ff896b",
          "circle-stroke-color": "#151b22", "circle-stroke-width": 1.5, "circle-opacity": 0.95 } });
        try { c.map.addLayer({ id: "st-orte-name", type: "symbol", source: "st-orte", layout: { "text-field": ["get", "name"], "text-size": 11,
          "text-offset": [0.9, 0], "text-anchor": "left", "text-font": ["Noto Sans Regular"] }, paint: { "text-color": "#f4f1e9", "text-halo-color": "#151b22", "text-halo-width": 1.2 } }); } catch (_) {}
        const b = new c.lib.LngLatBounds(); orte.forEach(o => b.extend([o.lon, o.lat]));
        try { c.map.fitBounds(b, { padding: 28, maxZoom: 9, duration: 0 }); } catch (_) {}
      });
    } catch (_) {}
  }

  // ── Karte ─────────────────────────────────────────────────────────────
  // Farben für die Übersichtskarte. Ohne Variation liegen bei 700 Touren alle
  // Linien in derselben Farbe übereinander und man erkennt keine einzelne mehr.
  // Die Farbe wird aus dem Streckenhash abgeleitet: gleich bleibend über
  // Sitzungen hinweg (keine springenden Farben beim Neuladen) und ohne dass
  // jemand sie pflegen muss. Eine eigene Farbe an der Tour schlägt sie.
  const MAP_PALETTE = [
    "#ff8a3d", "#4ea8ff", "#57d18a", "#ffd166", "#c792ea",
    "#ff6b9d", "#4fd6d2", "#f4845f", "#9ccc65", "#7aa2f7",
    "#ef9fbc", "#5bc8af",
  ];
  function autoColor(it) {
    const q = String(it.geo_hash || it.path || "");
    let h = 0;
    for (let i = 0; i < q.length; i++) h = (h * 31 + q.charCodeAt(i)) >>> 0;
    return MAP_PALETTE[h % MAP_PALETTE.length];
  }
  function trackColor(it) {
    return (it.color && /^#[0-9a-f]{6}$/i.test(it.color)) ? it.color : autoColor(it);
  }

  /** Die Karte als Bild sichern — WYSIWYG, also genau der Ausschnitt, die
   *  Zoomstufe und die Farben, die gerade zu sehen sind.
   *
   *  Damit `toDataURL()` überhaupt etwas liefert, muss die Karte mit
   *  `preserveDrawingBuffer` erzeugt worden sein: WebGL wirft den Puffer sonst
   *  nach jedem Bild weg, und man bekommt eine schwarze Fläche. Deshalb wird
   *  vorher noch einmal gezeichnet und auf `idle` gewartet — sonst fehlen
   *  Kacheln, die gerade noch laden. */
  /**
   * Karten-Bild samt Quellenangabe.
   *
   * ⚠️ `getCanvas().toDataURL()` liefert NUR die WebGL-Fläche — die
   * Quellenangabe („© Mapbox © OpenStreetMap") ist ein HTML-Element daneben und
   * fehlte im gesicherten Bild komplett. Das ist kein Schönheitsfehler:
   * Mapbox verlangt die Nennung vertraglich, OpenStreetMap-Daten stehen unter
   * einer Lizenz, die sie ebenfalls verlangt.
   *
   * Der Text wird aus der Karte selbst gelesen, nicht fest eingetragen — so
   * stimmt er automatisch, egal ob gerade Mapbox oder der OSM-Rückfall läuft.
   */
  async function mitQuellenangabe(karte) {
    const quelle = karte.getCanvas();
    const roh = quelle.toDataURL("image/png");
    let text = "";
    try {
      const el = document.querySelector(".mapboxgl-ctrl-attrib-inner, .maplibregl-ctrl-attrib-inner");
      text = (el ? el.textContent : "").replace(/\s+/g, " ").trim();
    } catch (_) {}
    if (!text) return roh;              // nichts gefunden → lieber das Bild als gar nichts

    const bild = await new Promise((ok, fehler) => {
      const i = new Image();
      i.onload = () => ok(i); i.onerror = fehler; i.src = roh;
    });
    const c = document.createElement("canvas");
    c.width = bild.width; c.height = bild.height;
    const g = c.getContext("2d");
    g.drawImage(bild, 0, 0);

    // Am Bild skalieren, damit die Zeile bei großen Karten nicht winzig wird.
    const gr = Math.max(11, Math.round(bild.width / 110));
    g.font = `${gr}px -apple-system, "Segoe UI", Roboto, sans-serif`;
    const breite = g.measureText(text).width;
    const pad = Math.round(gr * 0.55), hoehe = Math.round(gr * 1.9);
    const x = bild.width - breite - pad * 2, y = bild.height - hoehe;
    g.fillStyle = "rgba(255,255,255,0.75)";
    g.fillRect(x, y, breite + pad * 2, hoehe);
    g.fillStyle = "#333";
    g.textBaseline = "middle";
    g.fillText(text, x + pad, y + hoehe / 2);
    return c.toDataURL("image/png");
  }

  async function saveMapPng() {
    const btn = $("lib-map-png");
    if (!_map || !_mapReady) return;
    const beschriftung = btn ? btn.querySelector("span") : null;
    const alt = beschriftung ? beschriftung.textContent : "";
    if (btn) { btn.disabled = true; if (beschriftung) beschriftung.textContent = "…"; }
    try {
      await new Promise(res => {
        if (_map.loaded() && !_map.isMoving()) { _map.once("idle", res); _map.triggerRepaint(); }
        else _map.once("idle", res);
        setTimeout(res, 4000);          // nicht ewig warten
      });
      _map.triggerRepaint();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const url = await mitQuellenangabe(_map);
      const name = _ortAktiv ? _ortAktiv.name.split(",")[0]
                 : (state.search || T("library.all_tours", "Alle Touren"));
      const r = await api().library_save_map_png(url, name); // warte-ok: Systemdialog
      if (r && r.ok) toast(T("library.map_png_done", "Karte gesichert."), "info");
      else if (r && !r.cancelled) toast((r && r.error) || T("library.map_png_fail", "Konnte die Karte nicht sichern."), "error");
    } catch (e) {
      applog("error", "[Archiv] Karten-PNG: " + e);
      toast(T("library.map_png_fail", "Konnte die Karte nicht sichern."), "error");
    } finally {
      if (btn) { btn.disabled = false; if (beschriftung) beschriftung.textContent = alt; }
    }
  }

  function renderMap() {
    const hint = $("lib-map-hint");
    const feats = _items.filter(it => it.geom && it.geom.length > 1).map((it, i) => ({
      type: "Feature",
      properties: { i, path: it.path, name: it.name, fav: it.fav ? 1 : 0,
                    color: trackColor(it) },
      geometry: { type: "LineString", coordinates: it.geom },
    }));
    hint.textContent = feats.length
      ? `${feats.length} ${T("library.on_map", "Touren auf der Karte")}`
      : T("library.map_no_geom", "Für diese Touren ist noch kein Streckenverlauf gespeichert — einmal „Neu einlesen“ genügt.");

    const data = { type: "FeatureCollection", features: feats };
    if (_map && _mapReady) {
      if (_sel && !feats.some(f => f.properties.path === _sel.path)) closeMapPopup();
      // Beim Ansichtswechsel war die Karte ausgeblendet — Mapbox merkt die neue
      // Größe erst, wenn man es ihm sagt.
      try { _map.resize(); } catch (_) {}
      applyMapData(data);
      return;
    }
    const punkte = mapPunkte(data);
    if (_map) return;

    const created = createMap({
      container: "lib-map",
      // 09.10.2026 (ein Kartenstil für alle Archiv-Karten) — die Archiv-Stilwahl, Standard Nachtkarte
      styleKey: (typeof rzArchivStil === "function") ? rzArchivStil() : mapDefaultStyle(),
      // `preserveDrawingBuffer`: ohne das liefert `toDataURL()` eine schwarze
      // Fläche — WebGL verwirft den Puffer nach jedem Bild. Kostet etwas
      // Zeichenleistung, aber ohne wäre der PNG-Export nicht möglich.
      common: { center: [10, 51], zoom: 3, attributionControl: true,
                preserveDrawingBuffer: true },
    });
    _map = created.map; _mapLib = created.lib;
    // Für die automatischen Tests greifbar (wie in den anderen Modulen üblich).
    window.__libMap = _map;
    _map.addControl(new created.lib.NavigationControl({ showCompass: false }), "top-right");
    try {
      const cv = document.getElementById("lib-map");
      if (cv && cv.parentElement && typeof rzArchivStilWahlHtml === "function" && !cv.parentElement.querySelector(".lib-map-stil")) {
        const w = document.createElement("div"); w.className = "lib-map-stil"; w.innerHTML = rzArchivStilWahlHtml("lib-map-stil");
        cv.parentElement.appendChild(w); rzArchivStilWahlBinden(w, "lib-map-stil");
      }
    } catch (_) {}
    if (typeof rzMassstab === "function") rzMassstab(_map);
    _map.on("load", () => {
      _mapReady = true;
      _map.addSource("lib-tracks", { type: "geojson", data });
      // 26.09.2026 (Klicktest AR-11: „35 Touren auf der Karte", aber im Überblick war
      // nichts zu erkennen) — weit draußen ist eine Tagestour ein Bruchteil eines
      // Pixels. Vorher übernahmen Punkte an JEDEM Stützpunkt der Linie (1,8–2,6 px,
      // übereinander) — bei Teneriffa, Brandenburg, Harz und Schottland im selben
      // Bild blieb davon ein Hauch. Jetzt: EINE Marke je Tour (Mitte der Strecke),
      // nahe beieinander liegende Touren zu einer größeren Marke zusammengefasst;
      // beim Heranzoomen (ab etwa Zoom 7) übernehmen die Linien.
      _map.addSource("lib-tracks-pt", { type: "geojson", data: punkte,
        cluster: true, clusterRadius: 28, clusterMaxZoom: 7 });
      const _markeAus = ["interpolate", ["linear"], ["zoom"], 7, 1, 9, 0];
      _map.addLayer({
        id: "lib-tracks-gruppe", type: "circle", source: "lib-tracks-pt",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": SEL_COLOR,
          "circle-radius": ["step", ["get", "point_count"], 8, 3, 10, 8, 13, 20, 16],
          "circle-stroke-color": "#ffffff", "circle-stroke-width": 2,
          "circle-opacity": _markeAus, "circle-stroke-opacity": _markeAus,
        },
      });
      _map.addLayer({
        id: "lib-tracks-marke", type: "circle", source: "lib-tracks-pt",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["case", ["==", ["get", "fav"], 1], FAV_COLOR, ["get", "color"]],
          "circle-radius": 6,
          "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5,
          "circle-opacity": _markeAus, "circle-stroke-opacity": _markeAus,
        },
      });
      // Dunkle Kontur unter jeder Linie: auf hellen Feldern und Straßen war der
      // dünne Strich sonst kaum zu sehen.
      _map.addLayer({
        id: "lib-tracks-casing", type: "line", source: "lib-tracks",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#0b0f14",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 2.6, 8, 3.6, 12, 5.4, 16, 7.5],
          "line-opacity": 0.35,
        },
      });
      _map.addLayer({
        id: "lib-tracks-line", type: "line", source: "lib-tracks",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          // Favoriten behalten ihre Signalfarbe — sie sollen auffallen.
          "line-color": ["case", ["==", ["get", "fav"], 1], FAV_COLOR, ["get", "color"]],
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.4, 8, 2.2, 12, 3.4, 16, 5],
          "line-opacity": 0.95,
        },
      });
      _map.addLayer({
        id: "lib-tracks-sel-halo", type: "line", source: "lib-tracks",
        filter: ["==", ["get", "path"], ""],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.95 },
      });
      _map.addLayer({
        id: "lib-tracks-sel", type: "line", source: "lib-tracks",
        filter: ["==", ["get", "path"], ""],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": SEL_COLOR, "line-width": 4 },
      });
      _map.addLayer({
        id: "lib-tracks-hit", type: "line", source: "lib-tracks",
        paint: { "line-color": "#000", "line-width": 12, "line-opacity": 0 },
      });
      try { _libPfeile(); } catch (_) {}   // 18.11.2026 — Laufpfeile (gemerkt in den Einstellungen)
      _map.on("click", "lib-tracks-hit", (e) => {
        const f = e.features && e.features[0];
        if (!f) return;
        const it = _items.find(x => x.path === f.properties.path);
        if (!it) return;
        select(it, { fly: false });
        showMapPopup(it, e.lngLat);
      });
      // Klick ins Leere schließt die Info-Karte und hebt die Hervorhebung auf.
      _map.on("click", (e) => {
        const hits = _map.queryRenderedFeatures(e.point, { layers: ["lib-tracks-hit", "lib-tracks-marke", "lib-tracks-gruppe"] });
        if (!hits.length) { closeMapPopup(); _sel = null; store.set("sel", ""); applyMapSelection(); renderDetail(); }
      });
      _map.on("mouseenter", "lib-tracks-hit", () => { _map.getCanvas().style.cursor = "pointer"; });
      _map.on("mouseleave", "lib-tracks-hit", () => { _map.getCanvas().style.cursor = ""; });
      // Marke einer Tour: wie ein Klick auf die Linie. Zusammengefasste Marke:
      // hineinzoomen, bis sie sich auflöst.
      _map.on("click", "lib-tracks-marke", (e) => {
        const f = e.features && e.features[0];
        const it = f && _items.find(x => x.path === f.properties.path);
        if (!it) return;
        select(it, { fly: false });
        showMapPopup(it, e.lngLat);
      });
      _map.on("click", "lib-tracks-gruppe", (e) => {
        const f = e.features && e.features[0];
        if (!f) return;
        _map.easeTo({ center: f.geometry.coordinates, zoom: Math.min(12, _map.getZoom() + 2.5), duration: 500 });
      });
      for (const id of ["lib-tracks-marke", "lib-tracks-gruppe"]) {
        _map.on("mouseenter", id, () => { _map.getCanvas().style.cursor = "pointer"; });
        _map.on("mouseleave", id, () => { _map.getCanvas().style.cursor = ""; });
      }
      fitAll(data);
      applyMapSelection();
    });
  }

  /** Info-Karte direkt auf der Karte: Name, die wichtigsten Zahlen und die zwei
   *  Dinge, die man dort tun will — öffnen oder einer Sammlung zuordnen. */
  function showMapPopup(it, lngLat) {
    if (!_map || !_mapLib) return;
    closeMapPopup();
    const rows = [
      [T("library.distance", "Strecke"), fmtKmVal(it.distance_m || 0)],
      [T("library.ascent", "Höhenmeter"), "↑ " + hm(it, it.ascent_m)],
      [T("library.duration", "Dauer"), it.duration_s ? fmtDurVal(it.duration_s) : "—"],
    ];
    _mapPopup = new _mapLib.Popup({
      closeButton: true, closeOnClick: false, maxWidth: "300px", offset: 12, className: "lib-popup",
    }).setLngLat(lngLat).setHTML(`
      <div class="lib-pop">
        <div class="lib-pop-title" title="${esc(T("library.pop_drag", "Zum Verschieben ziehen"))}">${esc(it.name)}</div>
        <div class="lib-pop-sub">${fmtTourDate(it)}
          ${it.activity ? " · " + esc(ACT_LABELS[it.activity] || it.activity) : ""}
          ${it.recorded_eff ? "" : " · " + T("library.planned", "geplant")}</div>
        <div class="lib-pop-stats">
          ${rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}
        </div>
        <div class="lib-colchips lib-pop-cols"></div>
        <div class="lib-pop-btns">
          ${_ghostModus()
            ? `<button class="btn btn-primary btn-sm" data-pop="ghost">◼ ${T("library.ghost.take", "Als ganze Tour übernehmen")}</button>`
            : `<button class="btn btn-primary btn-sm" data-pop="open">${T("library.open_animator", "Im Animator öffnen")}</button>
          <button class="btn btn-sm" data-pop="ghost">◼ ${T("library.ghost.take_short", "Als ganze Tour")}</button>
          <button class="btn btn-sm" data-pop="col">+ ${T("library.col_add", "Zu Sammlung")}</button>`}
        </div>
      </div>`).addTo(_map);
    const el = _mapPopup.getElement();
    if (!el) return;
    const o = el.querySelector('[data-pop="open"]'); if (o) o.onclick = () => openIn("animator");
    const g = el.querySelector('[data-pop="ghost"]'); if (g) g.onclick = () => alsGhost([it.path]);
    const c = el.querySelector('[data-pop="col"]'); if (c) c.onclick = () => addToCollectionDialog([it.path]);
    const cb = el.querySelector(".lib-pop-cols");
    if (cb) renderColChips(cb, it, { popup: true });
    // 28.08.2026 (Marc): Die Info-Karte muss verschiebbar sein — sie verdeckt
    // sonst genau die Touren, die man vergleichen will. Anfassen am Titel;
    // das Popup bleibt an einer Karten-Koordinate verankert (unproject), zieht
    // beim Schwenken/Zoomen also weiter korrekt mit.
    const kopf = el.querySelector(".lib-pop-title");
    if (kopf) {
      kopf.style.cursor = "grab";
      kopf.onmousedown = (ev) => {
        ev.preventDefault();
        const start = _map.project(_mapPopup.getLngLat());
        const sx = ev.clientX, sy = ev.clientY;
        kopf.style.cursor = "grabbing";
        const ziehen = (m) => {
          if (!_mapPopup) return;
          _mapPopup.setLngLat(_map.unproject([start.x + (m.clientX - sx), start.y + (m.clientY - sy)]));
        };
        const loslassen = () => {
          document.removeEventListener("mousemove", ziehen);
          document.removeEventListener("mouseup", loslassen);
          kopf.style.cursor = "grab";
        };
        document.addEventListener("mousemove", ziehen);
        document.addEventListener("mouseup", loslassen);
      };
    }
  }
  function closeMapPopup() {
    if (_mapPopup) { try { _mapPopup.remove(); } catch (_) {} _mapPopup = null; }
  }
  // 28.08.2026 (Marc): Verschwindet eine Tour von der Karte (aus der
  // Sammlung genommen), soll die Kamera stehen bleiben — nicht auf die
  // Default-Zoomstufe aller Touren zurückspringen. Einmal-Flag, vom
  // Chip-✕ gesetzt, beim nächsten Daten-Update verbraucht.
  let _mapKeepCamera = false;
  /** Eine Marke je Tour: der mittlere Stützpunkt ihrer Strecke (26.09.2026, AR-11). */
  function mapPunkte(data) {
    return { type: "FeatureCollection", features: (data.features || []).map(f => {
      const c = f.geometry.coordinates;
      return { type: "Feature", properties: f.properties,
               geometry: { type: "Point", coordinates: c[Math.floor(c.length / 2)] } };
    }) };
  }
  function applyMapData(data) {
    const src = _map.getSource("lib-tracks");
    const pt = _map.getSource("lib-tracks-pt");
    if (pt) pt.setData(mapPunkte(data));
    if (src) {
      src.setData(data);
      if (_mapKeepCamera) _mapKeepCamera = false;
      else fitAll(data);
    }
  }
  function applyMapSelection(fly) {
    if (!_map || !_mapReady) return;
    const path = _sel ? _sel.path : "";
    for (const id of ["lib-tracks-sel-halo", "lib-tracks-sel"]) {
      if (_map.getLayer(id)) _map.setFilter(id, ["==", ["get", "path"], path]);
    }
    // Nicht zu stark zurücknehmen: die anderen Touren sollen erkennbar bleiben.
    if (_map.getLayer("lib-tracks-line")) _map.setPaintProperty("lib-tracks-line", "line-opacity", path ? 0.55 : 0.95);
    if (_map.getLayer("lib-tracks-casing")) _map.setPaintProperty("lib-tracks-casing", "line-opacity", path ? 0.2 : 0.35);
    if (!fly || !_sel || !_sel.geom || _sel.geom.length < 2) return;
    fitAll({ features: [{ geometry: { coordinates: _sel.geom } }] });
  }
  function fitAll(data) {
    let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90, any = false;
    for (const f of data.features) {
      for (const c of f.geometry.coordinates) {
        any = true;
        if (c[0] < minLon) minLon = c[0];
        if (c[0] > maxLon) maxLon = c[0];
        if (c[1] < minLat) minLat = c[1];
        if (c[1] > maxLat) maxLat = c[1];
      }
    }
    if (!any) return;
    try { _map.fitBounds([[minLon, minLat], [maxLon, maxLat]], { padding: 40, duration: 0, maxZoom: 12 }); }
    catch (_) { /* entartete Bounds — Ausschnitt bleibt wie er ist */ }
  }

  function select(it, opts) {
    _sel = it;
    // (Das Vorschaubild holt `renderDetail()` — auf jedem Weg dorthin.)
    // Die Auswahl merken (Wunsch Beta-Tester): Wer eine Tour markiert, ins
    // Werkzeug wechselt und zurückkommt, stand vorher wieder vor einer leeren
    // Detailspalte und musste die Tour erneut suchen. Der Pfad reicht — beim
    // nächsten Betreten wird die Tour daran wiedergefunden.
    store.set("sel", (it && it.path) || "");
    if (view === "cards") renderGrid();
    else if (view === "rows") renderRows();
    else if (view === "list") renderList();
    else if (view === "map") applyMapSelection(opts && opts.fly);
    renderDetail();
  }

  // ── Detailspalte ──────────────────────────────────────────────────────
  /** Sammel-Panel: mehrere Touren gewählt. Werkzeuge öffnen geht hier nicht —
   *  welche Tour sollte der Animator laden? — Eigenschaften setzen dafür für
   *  alle auf einmal. */
  /** 23.08.2026 (Marc) — Mehrere Touren zu EINEM Video-Track zusammenführen.
   *  Reihenfolge per Griff (⠿, wie in der Reiseroute), Übergangs-Stil je Lücke.
   *  Ergebnis ist eine normale GPX unter „Zusammengefügt" — der Animator braucht
   *  dafür keinen Sonderfall (siehe core/merge.py). */
  function openMergeDialog(items) {
    if (!items || items.length < 2) { toast(T("library.merge.min2", "Mindestens zwei Touren auswählen (⌘-Klick)."), "warn"); return; }
    // Vorgabe: nach Datum, das ist fast immer die Erzähl-Reihenfolge.
    let liste = items.slice().sort((a, b) => String(a.started_at || "").localeCompare(String(b.started_at || "")));
    const stile = [
      ["kino", T("library.merge.style_kino", "Kino-Flug (Verbindung unsichtbar)")],
      ["luftlinie", T("library.merge.style_arc", "Luftlinie (sichtbar)")],
      ["strasse", T("library.merge.style_road", "Straße folgen (echte Anreise)")],
      ["schnitt", T("library.merge.style_cut", "Harter Schnitt (ohne Übergang)")],
    ];
    const zeilen = () => liste.map((it, i) => `
      <div class="lib-merge-row" data-i="${i}">
        <span class="lib-merge-handle" title="${T("route.drag", "Ziehen, um die Reihenfolge zu ändern")}">⠿</span>
        <span class="lib-merge-n">${i + 1}</span>
        <span class="lib-merge-name">${esc(it.display_name || it.name || "")}</span>
        <span class="lib-merge-meta">${fmtTourDate(it)} · ${fmtKmVal(it.distance_m || 0)}</span>
        <span class="lib-merge-sort">${rzSortPfeile(i, liste.length)}</span>
      </div>`).join("");
    const m = openModal({
      title: T("library.merge.title", "Touren zusammenführen"),
      body: `
        <p class="muted" style="font-size:12px; line-height:1.45; margin:0 0 10px;">${T("library.merge.hint", "")}</p>
        <div class="field"><label class="field-label">${T("library.merge.order", "Reihenfolge (ziehen zum Sortieren)")}</label>
          <div id="lib-merge-list" class="lib-merge-list">${zeilen()}</div></div>
        <div class="field"><label class="field-label">${T("library.merge.transition", "Übergang zwischen den Touren")}</label>
          <select id="lib-merge-stil" class="lib-select">${stile.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></div>
        <div class="field" id="lib-merge-dauer-field"><label class="field-label">${T("library.merge.duration", "Dauer je Übergang")} <span class="label-val" id="lib-merge-dauer-v">3.0 s</span></label>
          <input type="range" id="lib-merge-dauer" min="1" max="8" step="0.5" value="3"></div>
        <div class="field"><label class="field-label">${T("library.merge.name", "Name")}</label>
          <input type="text" id="lib-merge-name" class="lib-input" value=""></div>
        <div class="lib-hint" id="lib-merge-status"></div>`,
      footer: `<button class="btn" id="lib-merge-cancel">${T("common.cancel", "Abbrechen")}</button>
               <button class="btn btn-primary" id="lib-merge-go">${T("library.merge.go", "Zusammenführen und öffnen")}</button>`,
    });
    const host = () => document.getElementById("lib-merge-list");
    const namensfeld = () => document.getElementById("lib-merge-name");
    // 19.10.2026 (Audit) — „Reise Tag 1 (2026-08-10) + Reise Tag 2 (2026-08-11) + Reise Tag 3 (2026-08-12)“ wurde im
    // Schnell-Video zum dreizeiligen Titel. Gleicher Anfang + laufende Nummern → „Reise Tag 1–3“; sonst die ersten zwei.
    const nameVorschlag = () => {
      const namen = liste.map(x => String(x.display_name || x.name || "").replace(/\s*\(\d{4}-\d{2}-\d{2}\)\s*$/, "").trim()).filter(Boolean);
      if (!namen.length) return "";
      const m = namen.map(n => n.match(/^(.*?)(\d+)$/));
      if (namen.length > 1 && m.every(x => x && x[1].trim() && x[1] === m[0][1])) return m[0][1] + m[0][2] + "–" + m[m.length - 1][2];
      if (namen.length <= 2) return namen.join(" + ");
      return namen.slice(0, 2).join(" + ") + " … (" + namen.length + ")";
    };
    const neuZeichnen = () => {
      const h = host(); if (!h) return;
      h.innerHTML = zeilen();
      binden();
      const nf = namensfeld();
      if (nf && !nf._userEdited) nf.value = nameVorschlag();
    };
    // 25.09.2026 (Beta-Tester Windows, Klicktest RR-04) — Sortieren am ⠿ per Pointer-
    // Ereignissen statt HTML5-Drag&Drop (ui/js/util.js rzSortierbar), ▲▼ dazu. Nebenbei
    // erledigt: das interne Ziehen kann die Archiv-Import-Dropzone nicht mehr auslösen.
    const binden = () => {
      // Sortier-Ziehen bleibt im Dialog: Pointer-Sortieren erzeugt kein Drag-Ereignis, und
      // rzSortierbar unterdrückt `dragstart` am Griff. Kommt trotzdem ein HTML5-Ziehen an
      // (Text, Bild, alte Reste), endet es hier — sonst meldet die Archiv-Import-Dropzone
      // „keine Dateien" (vorher: ev.stopPropagation() im drop/dragover je Zeile).
      const h = host();
      if (h && !h.__rzNurIntern) {
        h.__rzNurIntern = true;
        for (const typ of ["dragenter", "dragover", "dragleave", "drop"]) h.addEventListener(typ, (ev) => ev.stopPropagation());
      }
      rzSortierbar(host(), { zeile: ".lib-merge-row", griff: ".lib-merge-handle", onEnde: (von, nach) => {
        if (von < 0 || nach < 0 || von >= liste.length || nach >= liste.length) { neuZeichnen(); return; }
        const [x] = liste.splice(von, 1); liste.splice(nach, 0, x);
        neuZeichnen();
      } });
    };
    binden();
    const nf = namensfeld();
    if (nf) { nf.value = nameVorschlag(); nf.addEventListener("input", () => { nf._userEdited = true; }); }
    const stil = document.getElementById("lib-merge-stil");
    const dauer = document.getElementById("lib-merge-dauer");
    const dauerV = document.getElementById("lib-merge-dauer-v");
    const dauerFeld = document.getElementById("lib-merge-dauer-field");
    const syncStil = () => { if (dauerFeld) dauerFeld.style.display = (stil.value === "schnitt") ? "none" : ""; };
    stil.addEventListener("change", syncStil); syncStil();
    dauer.addEventListener("input", () => { if (dauerV) dauerV.textContent = (+dauer.value).toFixed(1) + " s"; });
    document.getElementById("lib-merge-cancel").onclick = () => m.close();
    document.getElementById("lib-merge-go").onclick = async () => {
      const st = document.getElementById("lib-merge-status");
      const knopf = document.getElementById("lib-merge-go");
      const frei = knopfBeschaeftigt("lib-merge-go", "library.merge.running", "Wird zusammengeführt …");
      if (st) st.textContent = "";
      const uebergaenge = liste.slice(1).map(() => ({ stil: stil.value, dauer_s: +dauer.value || 3 }));
      let r;
      try {
        r = await rzWarten("library_merge", () => api().library_merge({ paths: liste.map(x => x.path), name: (nf && nf.value) || "", uebergaenge }));
      } catch (e) { r = { ok: false, error: String(e) }; }
      if (frei) frei();
      if (!r || !r.ok) { if (st) st.textContent = "⚠ " + ((r && r.error) || "?"); void knopf; return; }
      m.close();
      _multi.clear();
      toast(T("library.merge.done", "Zusammengeführt: {n} Touren").replace("{n}", liste.length), "success", 5000);
      scope = "merged"; store.set("scope", scope);
      zuerstGeoWeg();
      await reload(); renderScopes();
      // Direkt im Animator öffnen — der Track ist ab jetzt ein ganz normaler.
      try {
        const ok = await window.loadGlobalGpx(r.path, { stumm: true });
        // Farbe je Tour ins (frisch angelegte) Projekt des zusammengeführten Tracks.
        if (ok !== false && r.farben && typeof saveProjectSettings === "function") {
          try { saveProjectSettings("animator", { tour_colors: r.farben }); } catch (_) {}
          try { saveProjectSettings("tourmap", { tour_colors: r.farben }); } catch (_) {}   // 25.12.2026 — auch im Bild der Tour-Map
          try { if (window.__animEtappenFarbenZeichnen) window.__animEtappenFarbenZeichnen(); } catch (e) { applog("warn", "[etappenfarbe] nach Zusammenführen: " + e); }
        }
        if (ok !== false && typeof switchMod === "function") switchMod("animator");
      } catch (e) { console.warn("merge open", e); }
    };
  }

  function renderMulti() {
    const box = $("lib-detail");
    if (!box) return;   // 30.09.2026 — Archiv schon verlassen (s. renderDetail)
    const n = _multi.size;
    box.innerHTML = `
      <div class="lib-multi-head">
        <b>${n}</b> ${T("library.selected", "Touren gewählt")}
        <button class="btn btn-ghost btn-sm" id="lib-m-clear" type="button">${T("library.clear_sel", "Auswahl aufheben")}</button>
      </div>

      <div class="field-label">${T("library.collections", "Sammlungen")}</div>
      <div class="lib-multi-cols" id="lib-m-cols"></div>

      <div class="field-label" style="margin-top:14px;">${T("library.activity", "Fortbewegung")}</div>
      <select id="lib-m-act" class="lib-select">
        <option value="">${T("library.keep", "unverändert lassen")}</option>
        <option value="__auto">${T("library.act_auto", "Automatisch erkannt")}</option>
        ${Object.keys(ACT_LABELS).map(k => `<option value="${k}">${esc(ACT_LABELS[k])}</option>`).join("")}
      </select>

      <div class="field-label" style="margin-top:14px;">${T("library.tags", "Schlagwörter")}</div>
      <div class="lib-multi-tags">
        <input type="text" id="lib-m-tags" class="lib-input" placeholder="${T("library.tags_ph", "z. B. urlaub, familie")}">
        <button class="btn btn-ghost btn-sm" id="lib-m-tags-add" type="button">${T("library.add", "Hinzufügen")}</button>
      </div>

      <div class="field-label" style="margin-top:14px;">${T("library.recorded", "Gemacht oder geplant")}</div>
      <div class="lib-seg" id="lib-m-rec">
        <button type="button" data-rec="1">${T("library.recorded_yes", "Gemacht")}</button>
        <button type="button" data-rec="0">${T("library.recorded_no", "Geplant")}</button>
        <button type="button" data-rec="auto">${T("library.recorded_auto", "Automatisch")}</button>
      </div>

      <div class="lib-actions" style="margin-top:16px;">
        ${_ghostModus() ? "" : `<button class="btn btn-primary btn-sm" id="lib-m-merge" style="width:100%;">${T("library.merge.action", "🧭 Zu einem Video zusammenführen …")}</button>`}
        ${(_ghostModus() || !window.rzTourSeite) ? "" : `<button class="btn btn-sm" id="lib-m-reise" style="width:100%;margin-top:6px;" title="${esc(T("reise.seite_tip", "Alle Touren dieser Sammlung auf einer Karte, mit allen Fotos und Clips"))}">🗺 ${T("reise.als_reise", "Als Reise ansehen")}</button>`}
        ${_ghostModus() ? "" : `<button class="btn btn-sm" id="lib-m-schwarm" style="width:100%;margin-top:6px;" title="${
          esc(T("schwarm.hint", "Alle markierten Touren starten gleichzeitig und laufen nebeneinander — die längste bestimmt die Videodauer."))
        }">🌊 ${T("schwarm.action", "Als Schwarm animieren …")}</button>`}
      <!-- 27.08.2026 — Markierte Touren als Ghost-Spuren in den Animator: nicht
           animiert, sondern als Hintergrundlinien (offizieller Weg, Planungen …).
           Gleicher Übergabeweg wie „Alle im Animator" (window.__rzPendingGhosts). -->
      <button class="btn ${_ghostModus() ? "btn-primary" : ""} btn-sm" id="lib-m-ghosts" style="width:100%;margin-top:6px;">${
        _ghostModus() ? `◼ ${T("library.ghost.take_n", "Diese {n} als ganze Touren übernehmen").replace("{n}", _multi.size)}`
                      : T("library.ghosts.action", "◼ Als ganze Tour in den Animator")}</button>
      </div>
      ${_ghostModus() ? "" : `<div class="lib-actions">
        <button class="btn btn-ghost btn-sm" id="lib-m-fav">★ ${T("library.fav_on", "Als Favorit")}</button>
        <button class="btn btn-ghost btn-sm" id="lib-m-unfav">${T("library.fav_off", "Favorit weg")}</button>
      </div>
      <div class="lib-actions lib-danger">
        <button class="btn btn-ghost btn-sm" id="lib-m-hide">${T("library.hide", "Ausblenden")}</button>
        <button class="btn btn-ghost btn-sm lib-btn-danger" id="lib-m-trash">${T("library.trash", "In den Papierkorb")}</button>
      </div>`}
      <div class="lib-hint" id="lib-m-status"></div>`;
    box.innerHTML = _ghostBannerHtml() + box.innerHTML;
    _ghostBannerBinden();

    const pfade = () => multiItems().map(i => i.path);
    const status = (txt) => { const e = $("lib-m-status"); if (e) e.textContent = txt; };

    // Sammlungen als Knöpfe: hinzufügen zu jeder, N:N erlaubt beliebig viele.
    const cols = $("lib-m-cols");
    cols.innerHTML = _collections.length
      ? _collections.map(c => `<button class="lib-colchip" data-cid="${c.id}" type="button">+ ${esc(c.name)}</button>`).join("")
        + `<button class="lib-colchip lib-colchip-new" id="lib-m-col-new" type="button">+ ${T("library.new_collection", "Neue Sammlung")}</button>`
      : `<button class="lib-colchip lib-colchip-new" id="lib-m-col-new" type="button">+ ${T("library.new_collection", "Neue Sammlung")}</button>`;
    cols.querySelectorAll("[data-cid]").forEach(b => {
      b.onclick = async () => {
        const r = await api().library_collection_add(parseInt(b.dataset.cid, 10), pfade());
        status(r && r.ok ? `${r.added || 0} ${T("library.added", "hinzugefügt")}` : (r && r.error) || "");
        reloadCollections();
      };
    });
    const neu = $("lib-m-col-new");
    if (neu) neu.onclick = () => addToCollectionDialog(pfade());

    $("lib-m-clear").onclick = () => { _multi.clear(); renderView(); renderDetail(); };
    const mMerge = $("lib-m-merge");
    if (mMerge) mMerge.onclick = () => openMergeDialog(multiItems());
    const mReise = $("lib-m-reise");
    if (mReise) mReise.onclick = () => window.rzTourSeite.oeffnenReise(multiItems().map(i => i.path), "");
    const mSchwarm = $("lib-m-schwarm");
    if (mSchwarm) mSchwarm.onclick = () => alsSchwarmInDenAnimator(multiItems());
    const ghostBtn = $("lib-m-ghosts");
    if (ghostBtn) {
      ghostBtn.onclick = () => {
        alsGhost(multiItems().map(i => i.path));
      };
    }

    $("lib-m-act").onchange = async (e) => {
      const v = e.target.value;
      if (!v) return;
      const wert = v === "__auto" ? "" : v;
      let ok = 0;
      for (const p of pfade()) {
        const r = await api().library_set_activity(p, wert);
        if (r && r.ok) ok++;
        status(`${ok} / ${_multi.size}`);
      }
      e.target.value = "";
      reload();
    };

    $("lib-m-tags-add").onclick = async () => {
      const roh = ($("lib-m-tags").value || "").split(",").map(x => x.trim()).filter(Boolean);
      if (!roh.length) return;
      let ok = 0;
      for (const it of multiItems()) {
        const vorhanden = (it.tags || "").split(",").map(x => x.trim()).filter(Boolean);
        const neu2 = Array.from(new Set(vorhanden.concat(roh)));
        const r = await api().library_set_fields(it.path, null, neu2, null);
        if (r !== false) ok++;
        status(`${ok} / ${_multi.size}`);
      }
      $("lib-m-tags").value = "";
      reload();
    };

    $("lib-m-rec").querySelectorAll("[data-rec]").forEach(b => {
      b.onclick = async () => {
        const v = b.dataset.rec === "auto" ? null : b.dataset.rec === "1";
        let ok = 0;
        for (const p of pfade()) {
          const r = await api().library_set_recorded(p, v);
          if (r && r.ok) ok++;
          status(`${ok} / ${_multi.size}`);
        }
        reload();
      };
    });

    const favSetzen = async (an) => {
      let ok = 0;
      for (const p of pfade()) {
        await api().library_set_fields(p, an, null, null);
        status(`${++ok} / ${_multi.size}`);
      }
      reload();
    };
    const mFav = $("lib-m-fav"), mUnfav = $("lib-m-unfav");
    if (mFav) mFav.onclick = () => favSetzen(true);
    if (mUnfav) mUnfav.onclick = () => favSetzen(false);

    const mHide = $("lib-m-hide");
    if (mHide) mHide.onclick = async () => {
      for (const p of pfade()) await api().library_set_hidden(p, true);
      _multi.clear(); reload();
    };
    const mTrash = $("lib-m-trash");
    if (mTrash) mTrash.onclick = async () => {
      if (!await frageTrash(_multi.size)) return;
      await trashViele(pfade(), status);
      _multi.clear(); reload();
    };
  }

  /* Werte, die nur die Aufzeichnung selbst kennt - Durchschnitts-/Maximalpuls,
   * Kalorien, Trittfrequenz, Geraet, Wetter. Sie stammen aus den `session`/
   * `sport`/`device_info`-Teilen einer FIT-Datei, die bis v0.9.500 komplett
   * verworfen wurden.
   *
   * Gezeigt wird ein kuratierter Auszug (`core/fitmeta.py` -> ANZEIGE); in der
   * Datenbank liegt mehr. Das ist Absicht: erweitern kostet dann nur eine Zeile
   * im UI und KEINEN Neu-Import - bei ein paar tausend Touren ist genau das der
   * teure Teil.
   */
  function fitBlockHtml(it) {
    const felder = it.fit_fields || [];
    if (!felder.length) return "";
    const mehr = (it.fit_raw_n || 0) - felder.length;
    // Kennwerte aus der Datei („cycling", „gravel_cycling") sind keine
    // Anzeigetexte. Übersetzen, mit dem Rohwert als Rückfall — die FIT-Norm
    // kennt 69 Sportarten und 89 Unterarten, wir benennen die gängigen.
    // Ohne Eintrag in der Sprachdatei wenigstens lesbar machen: die FIT-Norm
    // schreibt Kennwerte klein und mit Unterstrichen („garmin",
    // „wahoo_fitness") — so gehören sie nicht in eine Oberfläche.
    const lesbar = (v) => String(v).split("_")
      .map(w => w ? w[0].toUpperCase() + w.slice(1) : w).join(" ");
    const wertText = (f) => f.code
      ? T("library.fitval." + f.value, lesbar(f.value))
      : String(f.value);
    const zeile = (f) => `<div><span>${esc(T("library.fit." + f.key, f.label))}</span>`
      + `<b>${esc(wertText(f))}${f.unit ? " " + esc(f.unit) : ""}</b></div>`;
    const hinweis = mehr > 0
      ? `<div class="lib-hint">${T("library.fit_more",
          "{n} weitere Werte stehen in der Datenbank und lassen sich ohne Neu-Einlesen freischalten.")
          .replace("{n}", num(mehr))}</div>`
      : "";
    return `<div class="lib-fit">
        <div class="field-label">${T("library.fit_title", "Aus der Aufzeichnung")}</div>
        <div class="lib-detail-rows">${felder.map(zeile).join("")}</div>
        ${hinweis}
      </div>`;
  }

  /** Logbuch-Kurzfassung im Detail (Q20): „5 h Fahrt · 1 Fähre · 2 Wanderungen · höchster Punkt 1.240 m". */
  const _LB_KURZ_ICON = { fahrt: "🚗", uebersetzen: "⛴", wanderung: "🥾", spaziergang: "🚶", gehen: "🚶", rad: "🚴", laufen: "🏃",
                          wassersport: "🛶", flug: "✈", pause: "☕", uebernachtung: "🌙" };
  const _LB_KURZ_DE = { fahrt: "Fahrt", uebersetzen: "Fähre", wanderung: "Wanderung", spaziergang: "Spaziergang", gehen: "Gehen", rad: "Rad",
                        laufen: "Laufen", wassersport: "Wassersport", flug: "Flug", pause: "Pause", uebernachtung: "Übernachtung" };
  function _lbDauerKurz(sek) {
    const h = Math.floor(sek / 3600), m = Math.round((sek - h * 3600) / 60);
    return h ? (m ? T("logbuch.dauer_hm", "{h} h {m} min", { h, m }) : T("logbuch.dauer_h", "{h} h", { h })) : T("logbuch.dauer_m", "{m} min", { m });
  }
  async function _logbuchKurz(it) {
    const box = document.getElementById("lib-d-logbuch"); if (!box || !it || !it.path) return;
    let r; try { r = await api().logbuch_kurz(it.path); } catch (_) { r = null; }   // warte-ok: sofort, nur Datenbank
    if (_unmounted || _sel !== it || !r || !r.ok) return;
    if (!r.vorhanden) {
      box.hidden = false;
      box.innerHTML = `<div class="lib-logbuch-titel">📖 ${T("logbuch.titel", "Logbuch")}</div>
        <div class="lib-hint">${T("logbuch.archiv.noch_keins", "Noch kein Logbuch — es entsteht beim Öffnen der Tour im Inspektor.")}</div>`;
      return;
    }
    box.hidden = false;
    box.innerHTML = _logbuchKurzHtml(r);
  }
  /** 08.10.2026 — „📷 34 Fotos · 🎬 5 Clips“, Bildstreifen, „Tour öffnen“.
   *  Ein Klick auf ein Bild öffnet die Tour-Seite genau dort. */
  async function _medienKurz(it) {
    const box = document.getElementById("lib-d-medien"); if (!box || !it) return;
    let r = null; try { r = await api().tour_medien_kurz(it.geo_hash || "", it.path || ""); } catch (_) {}   // warte-ok: Ladeanzeige im Kasten
    if (_unmounted || _sel !== it || !box.isConnected) return;
    const n = (r && r.ok && r.n) || 0;
    const zahl = n ? [r.n_foto ? `📷 ${r.n_foto} ${r.n_foto === 1 ? T("tourseite.foto", "Foto") : T("tourseite.fotos", "Fotos")}` : "",
                      r.n_video ? `🎬 ${r.n_video} ${r.n_video === 1 ? T("tourseite.clip", "Clip") : T("tourseite.clips", "Clips")}` : ""].filter(Boolean).join(" · ")
                   : T("tourseite.keine_kurz", "Keine Fotos oder Clips zu dieser Tour");
    const streifen = (r && r.streifen) || [];
    box.innerHTML = `<div class="lib-d-medien-kopf"><span>${esc(zahl)}</span>
        <button type="button" class="btn btn-sm" id="lib-d-tourseite" title="${esc(T("tourseite.oeffnen_tip", "Tour-Seite: Karte mit allen Fotos und Clips, von dort Video, Karte, Export (auch per Doppelklick auf die Tour)"))}">${T("tourseite.oeffnen", "Tour öffnen")} ▸</button></div>
      ${streifen.length ? `<div class="lib-d-medien-streifen">${streifen.slice(0, 8).map((x, i) => `<button type="button" class="lib-d-medien-bild${x.art === "video" ? " ist-video" : ""}" data-i="${i}"><span></span></button>`).join("")}${n > 8 ? `<span class="lib-d-medien-mehr">+${n - 8}</span>` : ""}</div>` : ""}`;
    box.querySelector("#lib-d-tourseite").onclick = () => tourSeiteOeffnen(it);
    box.querySelectorAll(".lib-d-medien-bild").forEach(b => { b.onclick = () => tourSeiteOeffnen(it, streifen[+b.dataset.i].path); });
    if (streifen.length) {
      let t2 = null; try { t2 = await api().fotos_thumbs(streifen.slice(0, 8).map(x => x.path), false); } catch (_) {}   // warte-ok: Bildflächen stehen schon
      if (!t2 || !t2.ok || !box.isConnected) return;
      streifen.slice(0, 8).forEach((x, i) => { const u = t2.thumbs && t2.thumbs[x.path]; const el = box.querySelector(`.lib-d-medien-bild[data-i="${i}"] span`); if (u && el) el.style.backgroundImage = `url("${u}")`; });
    }
  }
  function _logbuchKurzHtml(r) {
    const z = r.zusammenfassung || {}, teile = [];
    for (const art of ["fahrt", "flug", "rad", "laufen"]) if (z[art]) teile.push(`<span class="lib-logbuch-chip">${_LB_KURZ_ICON[art]} ${_lbDauerKurz(z[art].dauer_s)} ${T("logbuch.art." + art, _LB_KURZ_DE[art])}</span>`);
    for (const art of ["uebersetzen", "wanderung", "spaziergang", "gehen", "wassersport", "pause", "uebernachtung"]) if (z[art]) {
      const n = z[art].anzahl; teile.push(`<span class="lib-logbuch-chip">${_LB_KURZ_ICON[art]} ${n} ${n === 1 ? T("logbuch.art." + art, _LB_KURZ_DE[art]) : T("logbuch.mehrzahl." + art, _LB_KURZ_DE[art])}</span>`);
    }
    if (r.hoechster && r.hoechster.ele != null) teile.push(`<span class="lib-logbuch-chip">⛰ ${T("logbuch.hoechster", "höchster Punkt {m} m", { m: Math.round(r.hoechster.ele).toLocaleString(rzSprachCode()) })}</span>`);
    return `<div class="lib-logbuch-titel">📖 ${T("logbuch.titel", "Logbuch")}${r.tage > 1 ? ` <small>· ${T("logbuch.archiv.tage", "{n} Tage", { n: r.tage })}</small>` : ""}</div>
      <div class="lib-logbuch-chips">${teile.join("")}</div>`;
  }
  window.__rzLogbuchKurzHtml = (r) => _logbuchKurzHtml(r);   // 08.10.2026 — auch für die Tour-Seite

  /** 09.10.2026 — Kartenbild der gewählten Tour im Archiv-Stil (abgelegt oder neu gezeichnet). */
  async function detailKartenbild(it) {
    const stil = (typeof rzArchivStil === "function") ? rzArchivStil() : "";
    if (!stil) return;
    const stilDatei = stil.replace(/[^a-z0-9_]/g, "_");
    it._kbLaeuft = true;
    try {
      const r = await api().library_kartenbilder(stilDatei, [it.geo_hash]).catch(() => null);   // warte-ok: Bild kommt nachträglich
      let url = r && r.bilder && r.bilder[it.geo_hash];
      if (!url) {
        const g = await api().library_geoms([it.path]).catch(() => null);   // warte-ok
        url = await window.rzKartenbild(g && g.geoms && g.geoms[it.path], { stil, w: 340, h: 200 });
        if (url) api().library_kartenbild_speichern(it.geo_hash, stilDatei, url).catch(() => null);   // warte-ok: Ablage im Hintergrund
      }
      if (url) { it.kartenbild = url; it.kartenbild_stil = stil; }
    } finally { it._kbLaeuft = false; }
    if (it.kartenbild && _sel === it) {
      const el = document.getElementById("ld-bild"); const img = el && el.querySelector("img");
      if (img) img.src = it.kartenbild; else if (el) renderDetail();
    }
  }
  /** 14.11.2026 (Nutzer-Meldung: „beim Tourtitel kann ich einen Buchstaben löschen, aber keinen neuen einfügen“) — die
   *  rechte Spalte wird oft neu gebaut, auch während man darin tippt: der Titel speichert nach 600 ms Pause und baut dabei
   *  über renderView() die Spalte neu, ebenso nachgeladene Vorschaubilder und Angaben. Das Feld verlor dabei den Cursor —
   *  alles danach Getippte ging ins Leere, und ein Leerzeichen am Ende verschwand (gespeichert wird getrimmt). Darum:
   *  hatte ein Textfeld der Spalte den Fokus, steht es nach dem Neubau wieder mit demselben Text, Cursor und Fokus da. */
  function renderDetail() {
    const box = $("lib-detail");
    if (!box) return;   // Spalte weg (Archiv schon verlassen) — dann auch nichts schreiben (s. _renderDetailInnen)
    const ae = document.activeElement;
    const fokus = (box && ae && ae.id && box.contains(ae)
                   && (ae.tagName === "TEXTAREA" || (ae.tagName === "INPUT" && /^(text|search|)$/.test(ae.type || ""))))
      ? { id: ae.id, wert: ae.value, a: ae.selectionStart, e: ae.selectionEnd, pfad: _sel && _sel.path } : null;
    _renderDetailInnen();
    if (!fokus || !_sel || _sel.path !== fokus.pfad) return;
    const f = document.getElementById(fokus.id);
    if (!f || f === document.activeElement || !box.contains(f)) return;
    if (f.value !== fokus.wert) {
      f.value = fokus.wert;   // kein input-Ereignis: der Speicher-Takt dafür läuft schon
      if (f.tagName === "TEXTAREA" && f.classList.contains("ld-titel")) { f.style.height = "auto"; f.style.height = f.scrollHeight + "px"; }
    }
    try { f.focus({ preventScroll: true }); f.setSelectionRange(fokus.a, fokus.e); } catch (_) {}
  }
  function _renderDetailInnen() {
    // 13.09.2026 (Echt-App-Test): Im Foto-Bereich gehört die rechte Spalte den Fotos.
    // Der Start lud die Tourenliste nach und schrieb danach das Tour-Detail hinein.
    if (_fotoView) return;
    // 08.10.2026 — auf der Tour-Seite gehört sie dem angeklickten Medium (ui/js/tourseite.js)
    if (window.rzTourSeite && window.rzTourSeite.offen()) return;
    const box = $("lib-detail");
    // 30.09.2026 (Marc, Fehlermeldung „Fehler beim Initialisieren … box.innerHTML"):
    // Schnell-Video ohne Rendern öffnet das Projekt über das Archiv und springt gleich
    // in den Animator weiter. Die Tourenliste des Archivs lädt dabei noch nach und
    // wollte danach in die rechte Spalte schreiben, die es nicht mehr gab.
    if (!box) return;
    if (_multi.size > 1) { renderMulti(); return; }
    if (!_sel) {
      box.innerHTML = _ghostBannerHtml() + `<div class="lib-detail-empty">${T("library.pick_hint", "Tour auswählen — dann kannst du sie hier direkt in ein Werkzeug übernehmen.")}
        <div class="lib-hint" style="margin-top:10px">${T("library.multi_hint", "Mehrere wählen: ⌘/Strg-Klick einzeln, Umschalt-Klick für einen Bereich.")}</div></div>`;
      _ghostBannerBinden();
      return;
    }
    const it = _sel;
    // 02.09.2026, Audit („das Detail-Vorschaubild fehlt"): Das Bild wurde nur
    // in `select()` nachgeladen. Wer die Tour NICHT anklickt — gemerkte
    // Auswahl beim Betreten, `reload()` nach einem Rollback — landete hier
    // ohne `thumb_url`, und zwar dauerhaft: Der Platzhalter 🗺️ blieb stehen,
    // obwohl das Bild auf der Platte lag. Deshalb wird es dort geholt, wo es
    // gebraucht wird, nicht nur auf dem einen Weg dorthin.
    if (it.image && it.thumb_url === undefined && !it._thumbLaeuft) {
      it._thumbLaeuft = true;
      api().library_thumbs([it.image]).then(r => {
        it._thumbLaeuft = false;
        if (_unmounted || !r || !r.ok) { it.thumb_url = ""; return; }
        it.thumb_url = r.thumbs[it.image] || "";
        if (_sel === it) renderDetail();
      }).catch(() => { it._thumbLaeuft = false; it.thumb_url = ""; });
    }
    const rows = kennzahlen(it);
    // 09.10.2026 — Detailspalte: Kopf, großes Kartenbild, sechs Werte, Beschreibung, Schlagwörter,
    // Angaben, Medien, Knöpfe für ALLE Module + Exportieren; alles Weitere unter „Weitere Angaben und Einstellungen“.
    const wert = (sym, w, label) => `<div class="ld-wert">${SI(sym, 20)}<div><b>${w}</b><span>${esc(label)}</span></div></div>`;
    const strecke = it.rundweg === true ? T("library.d_rundweg", "Rundweg") : it.rundweg === false ? T("library.d_a_nach_b", "Punkt zu Punkt") : "—";
    const ordnerName = String(it.folder || "").split(/[\\/]/).filter(Boolean).pop() || "";
    const kb = it.kartenbild || it.thumb_url;
    const mehrOffen = store.get("detail_mehr", "0") === "1";
    box.innerHTML = _ghostBannerHtml() + `
      <div class="ld-kopf">
        <textarea id="lib-d-name" class="lib-input lib-title-input ld-titel" rows="1" spellcheck="false"
               title="${esc(T("library.rename_hint", "Eigener Name — leer lassen setzt den Namen aus der Datei zurück."))}">${esc(it.name)}</textarea>
        <button type="button" class="ld-icon${it.fav ? " an" : ""}" id="ld-fav" title="${esc(T("library.favorite", "Favorit"))}">${SI("star", 18)}</button>
        <button type="button" class="ld-icon" id="ld-mehr" title="${esc(T("library.zeile_mehr_tip", "Weitere Aktionen"))}">${SI("ellipsis", 18)}</button>
      </div>
      ${it.renamed ? `<div class="lib-hint">${T("library.renamed_from", "Datei-Name")}: ${esc(it.file_name)}</div>` : ""}
      ${it.error ? `<div class="lib-warn">${T("library.file_error", "Diese Datei konnte nicht gelesen werden")}: ${esc(it.error)}</div>` : ""}
      ${!it.exists ? `<div class="lib-warn">${it.missing_since
          ? T("library.missing_long", "Diese Datei ist gerade nicht auffindbar — vermutlich liegt sie auf einer Platte, die nicht angeschlossen ist. Die Tour bleibt im Archiv; sobald die Datei wieder da ist, geht alles weiter. Nach 90 Tagen ohne Wiedersehen verschwindet der Eintrag (deine Angaben dazu bleiben trotzdem erhalten).")
          : T("library.file_gone", "Die Datei liegt nicht mehr an diesem Ort.")}</div>` : ""}
      <div class="lib-detail-thumb ld-bild" id="ld-bild">${kb ? `<img src="${kb}" alt="">` : `<div class="lib-card-nothumb">${SI("map", 28)}</div>`}
        <button type="button" class="ld-gross" id="ld-gross" title="${esc(T("fotos.d_tour_tip", "Tour-Seite öffnen: Karte, alle Fotos und Clips der Tour"))}">${SI("maximize-2", 15)}</button>
        ${it.kartenbild ? `<span class="ld-quelle">© OpenStreetMap · OpenFreeMap</span>` : ""}</div>
      <div class="ld-werte">
        ${wert("route", fmtKmVal(it.distance_m || 0), T("library.zeile_distanz", "Distanz"))}
        ${wert("trending-up", hm(it, it.ascent_m, "+"), T("library.zeile_aufstieg", "Aufstieg"))}
        ${wert("clock", it.duration_s ? fmtDurVal(it.duration_s) : "—", T("library.zeile_dauer", "Dauer"))}
        ${wert("mountain", it.ele_max != null ? num(it.ele_max) + " m" : "—", T("library.d_hoechster", "Höchster Punkt"))}
        ${wert("trending-down", it.descent_m != null ? hm(it, it.descent_m) : "—", T("library.d_abstieg", "Abstieg"))}
        ${wert("repeat", esc(strecke), T("library.d_strecke", "Strecke"))}
      </div>
      ${ohneHoehe(it) && !_ghostModus() ? `<div class="ld-hoehe-fehlt"><span>${esc(T("library.hoehen_fehlen", "Diese Tour hat keine Höhendaten."))}</span>
        <button type="button" class="btn btn-sm" id="ld-hoehen" title="${esc(T("library.hoehen_tip", "Holt die Höhen aus dem Geländemodell der Karte und speichert sie als neue Version der Tour. Das Original bleibt erhalten. Brücken und Tunnel kennt das Geländemodell nicht."))}">${SI("mountain", 15)} ${esc(T("library.hoehen_ergaenzen", "Höhen aus dem Gelände ergänzen"))}</button></div>` : ""}
      ${checkBoxHtml(it)}
      <div class="ld-abschnitt">${T("library.d_beschreibung", "Beschreibung")}</div>
      <textarea id="lib-d-note" class="lib-input ld-notiz" rows="3" placeholder="${esc(T("library.d_beschreibung_ph", "Was war besonders an dieser Tour?"))}">${esc(it.note || "")}</textarea>
      <div class="ld-abschnitt">${T("library.tags", "Schlagwörter")}</div>
      <div class="ld-tags" id="ld-tags">${(it.tag_list || []).map((x, k) => `<span class="lz-tag ld-tag">${esc(x)}<button type="button" data-ldtagweg="${k}" title="${esc(T("library.d_tag_weg", "Schlagwort entfernen"))}">×</button></span>`).join("")}<button type="button" class="lz-tag-plus" id="ld-tag-plus" title="${esc(T("library.zeile_tag_tip", "Schlagwort hinzufügen"))}">${SI("plus", 13)}</button></div>
      <input type="hidden" id="lib-d-tags" value="${esc((it.tag_list || []).join(", "))}">
      <div class="ld-meta">
        <span>${SI("calendar", 15)} ${fmtTourDate(it)}</span>
        <span>${SI(ACT_SYMBOL[it.activity] || "route", 15)} ${esc(ACT_LABELS[it.activity] || it.activity || T("library.act_none", "keine"))}</span>
        ${it.source ? `<span title="${esc(T("library.d_geraet_tip", "Gerät oder App, die die Datei geschrieben hat"))}">${SI("smartphone", 15)} ${esc(it.source)}</span>` : ""}
        ${ordnerName ? `<span title="${esc(it.folder || "")}">${SI("folder", 15)} ${esc(ordnerName)}</span>` : ""}
      </div>
      <!-- 08.10.2026 — Fotos und Clips der Tour, Bildstreifen, Tour-Seite -->
      <div class="lib-d-medien" id="lib-d-medien"><span class="muted"><span class="spinner"></span> ${T("tourseite.medien_suchen", "Fotos und Clips der Tour …")}</span></div>
      ${_ghostModus()
        ? `<div class="lib-actions"><button class="btn btn-primary btn-sm lib-ghost-take" data-ghost="1" style="width:100%">◼ ${T("library.ghost.take", "Als ganze Tour übernehmen")}</button></div>`
        : `<div class="ld-module">
        <button class="btn btn-sm" id="ld-tourseite">${SI("map-pinned", 15)} ${T("library.d_tourseite", "Tour-Seite")}</button>
        <button class="btn btn-sm" data-open="animator">${SI("clapperboard", 15)} ${T("library.d_animator", "Animator")}</button>
        <button class="btn btn-sm" data-assistent="1" title="${esc(T("va.knopf_tip3", "Dein Video ist gleich fertig: in fünf Reitern verfeinern, dann direkt erstellen oder ins Projekt übernehmen."))}">${SI("compass", 15)} ${T("library.d_assistent", "Video-Assistent")}</button>
        <button class="btn btn-sm" data-open="heightanim">${SI("chart-spline", 15)} ${T("library.open_height", "Daten-Animator")}</button>
        <button class="btn btn-sm" data-open="tourmap">${SI("map", 15)} ${T("library.d_tourmap", "Tour-Map")}</button>
        <button class="btn btn-sm" data-open="gpxinspect">${SI("search", 15)} ${T("library.open_inspect", "Inspektor")}</button>
        <button class="btn btn-sm" data-open="webkarte">${SI("globe", 15)} ${T("library.d_webkarte", "Web-Karte")}</button>
        <button class="btn btn-sm" data-open="geotagger">${SI("map-pin", 15)} ${T("library.d_geotagger", "Geotagger")}</button>
        <button class="btn btn-sm" data-ghost="1" title="${esc(T("library.ghost.hint", "Legt die Tour als unbewegte Hintergrundlinie in den Animator — der Haupt-Track bleibt, wie er ist."))}">◼ ${T("library.ghost.take_short", "Als ganze Tour")}</button>
        <button class="btn btn-sm btn-cta ld-export" id="lib-d-export" title="${esc(T("export.tour_tip", "GPX, KML, KMZ, TCX, GeoJSON, CSV oder als Projekt speichern"))}">${SI("share", 15)} ${T("export.tour_ctx", "Exportieren …")}</button>
      </div>`}
      <details class="ld-mehr" id="ld-mehr-details"${mehrOffen ? " open" : ""}>
        <summary>${T("library.d_mehr", "Weitere Angaben und Einstellungen")}</summary>
      <div class="lib-detail-rows" id="lib-d-rows">
        ${rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}
      </div>
      <!-- 13.09.2026 — Logbuch-Kurzfassung: kommt nach dem Rendern
           aus der gespeicherten Einteilung, ohne die Punkte zu lesen. -->
      <div class="lib-logbuch" id="lib-d-logbuch" hidden></div>
      <!-- 02.09.2026 (Marc): Die Versionen gehören DIREKT unter die Kennzahlen —
           beim Anklicken zeigt die Tabelle darüber die Werte dieser Version.
           Sonst sind zwei Versionen derselben Tour nicht unterscheidbar. -->
      <div id="lib-d-fassungen" style="margin-top:8px;"></div>
      ${fitBlockHtml(it)}

      <input type="checkbox" id="lib-d-fav" hidden${it.fav ? " checked" : ""}>

      <div class="field-label" style="margin-top:10px;">${T("library.recorded_label", "Gemacht oder geplant?")}</div>
      <div class="lib-seg" id="lib-d-rec">
        <button type="button" data-rec="1"${it.recorded_eff ? " class='is-on'" : ""}>${T("library.recorded_yes", "Gemacht")}</button>
        <button type="button" data-rec="0"${!it.recorded_eff ? " class='is-on'" : ""}>${T("library.recorded_no", "Geplant")}</button>
        <button type="button" data-rec="auto"${it.recorded_manual ? "" : " class='is-on'"}>${T("library.recorded_auto", "Automatisch")}</button>
      </div>
      <div class="lib-hint">${recSrcText(it)}</div>

      <div class="field-label" style="margin-top:10px;">${T("library.activity", "Fortbewegung")}</div>
      <select id="lib-d-act" class="lib-select lib-d-act">
        <option value="">${T("library.act_auto", "Automatisch erkannt")}${
          it.activity_user ? "" : ` — ${ACT_LABELS[it.activity] || it.activity || T("library.act_none", "keine")}`}</option>
        ${Object.keys(ACT_LABELS).map(k =>
          `<option value="${k}"${it.activity_user === k ? " selected" : ""}>${esc(ACT_LABELS[k])}</option>`).join("")}
      </select>
      <div class="lib-hint">${it.activity_user
        ? T("library.act_manual", "Von dir gesetzt — gilt für alle Kopien dieser Tour.")
        : T("library.act_guessed", "Geschätzt aus Name und Tempo. Einmal ändern genügt, es bleibt.")}</div>

      <div class="field-label" style="margin-top:10px;">${T("library.track_color", "Track-Farbe auf der Karte")}</div>
      <div class="lib-colorrow">
        <input type="color" id="lib-d-color" value="${it.color && /^#[0-9a-f]{6}$/i.test(it.color) ? it.color : trackColor(it)}">
        <button class="btn btn-ghost btn-sm" id="lib-d-color-auto">${T("library.color_auto", "Automatisch")}</button>
        <span class="lib-hint">${it.color ? T("library.color_manual", "von dir gewählt")
                                          : T("library.color_derived", "aus dem Streckenverlauf abgeleitet")}</span>
      </div>

      <div class="field-label" style="margin-top:10px;">${T("library.collections", "Sammlungen")}</div>
      <div id="lib-d-cols" class="lib-colchips"></div>
      <div id="lib-d-projekte" class="lib-hint" style="margin-top:6px;"></div>

      <div class="lib-cover-row">
        <button class="btn btn-ghost btn-sm" id="lib-d-cover">${T("library.set_cover", "Eigenes Bild wählen")}</button>
        ${it.cover ? `<button class="btn btn-ghost btn-sm" id="lib-d-uncover">${T("library.clear_cover", "Bild entfernen")}</button>` : ""}
      </div>
      <div class="lib-actions" style="margin-top:12px;">
        <button class="btn btn-ghost btn-sm" id="lib-d-reveal">${T("library.reveal", "Im Finder zeigen")}</button>
        ${it.source_url ? `<button class="btn btn-ghost btn-sm" id="lib-d-src">${T("library.open_source", "Bei Komoot ansehen")}</button>` : ""}
      </div>
      <div class="lib-actions lib-danger">
        <span class="lib-act-paar">
          <button class="btn btn-ghost btn-sm" id="lib-d-hide">${it.hidden ? T("library.unhide", "Wieder einblenden") : T("library.hide", "Ausblenden")}</button>
          ${helpTip(T("library.hide_help", "Blendet die Tour nur aus der Liste aus. Sie bleibt im Archiv und liegt unter „Ausgeblendete“ — von dort holst du sie jederzeit zurück. An der Datei ändert sich nichts."))}
        </span>
        <span class="lib-act-paar">
          <button class="btn btn-ghost btn-sm" id="lib-d-forget">${T("library.forget", "Aus Archiv nehmen")}</button>
          ${helpTip(T("library.forget_help", "Entfernt nur den Eintrag aus dem Archiv — deine Datei bleibt unangetastet dort liegen, wo sie ist. Beim nächsten Einlesen taucht sie wieder auf, solange der Ordner noch beobachtet wird. Soll sie dauerhaft aus dem Archiv verschwinden, nimm den Ordner unter „Ordner & Einlesen“ heraus."))}
        </span>
        <span class="lib-act-paar">
          <button class="btn btn-ghost btn-sm lib-btn-danger" id="lib-d-trash">${T("library.trash", "In den Papierkorb")}</button>
          ${helpTip(T("library.trash_help", "Verschiebt die Datei wirklich — in den Papierkorb deines Systems, genau wie beim Löschen im Finder oder Explorer. Endgültig weg ist sie erst, wenn du den Papierkorb leerst; bis dahin kannst du sie dort zurückholen. GPS Studio löscht nie selbst etwas endgültig."))}
        </span>
      </details>`;
    // T4 — Kopf, Kartenbild, Schlagwörter, Tour-Seite
    { const f = $("ld-fav"), cb = $("lib-d-fav"); if (f && cb) f.onclick = () => { cb.checked = !cb.checked; f.classList.toggle("an", cb.checked); cb.onchange({ target: cb }); }; }
    { const m = $("ld-mehr"); if (m) m.onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); itemKontextmenu(it, r.left, r.bottom + 4); }; }
    { const g = $("ld-gross"); if (g) g.onclick = () => tourSeiteOeffnen(it); }
    { const t = $("ld-tourseite"); if (t) t.onclick = () => tourSeiteOeffnen(it); }
    // 11.11.2026 — Höhen aus dem Gelände ergänzen (neue Version), danach die neue Version wählen
    { const b = $("ld-hoehen"); if (b) b.onclick = async () => {
        const res = window.rzHoehenErgaenzen ? await window.rzHoehenErgaenzen(it.path, b) : null;
        if (!res || !res.ok || _unmounted) return;
        await reload();
        const neu = _items.find(i => i.geo_hash === res.geo_hash) || _items.find(i => i.path === res.neu_pfad);
        if (neu) { _sel = neu; store.set("sel", neu.path); renderView(); renderDetail(); }
      }; }
    { const d = $("ld-mehr-details"); if (d) d.ontoggle = () => store.set("detail_mehr", d.open ? "1" : "0"); }
    const tagsSchreiben = async (liste) => {
      const r = await api().library_set_fields(it.path, null, liste, null).catch(() => null);   // warte-ok: ein Feld
      if (r && r.ok && r.track) { it.tags = r.track.tags; it.tag_list = r.track.tag_list || liste; } else it.tag_list = liste;
      renderDetail(); if (view === "rows") renderRows(); reloadStats();
    };
    box.querySelectorAll("[data-ldtagweg]").forEach(b => { b.onclick = () => tagsSchreiben((it.tag_list || []).filter((_, k) => k !== +b.dataset.ldtagweg)); });
    { const plus = $("ld-tag-plus"); if (plus) plus.onclick = () => {
      const inp = document.createElement("input"); inp.type = "text"; inp.className = "lz-tag-eingabe"; inp.placeholder = T("library.zeile_tag_ph", "Schlagwort");
      plus.replaceWith(inp); inp.focus();
      let fertig = false;
      const zu = (sp) => { if (fertig) return; fertig = true; const neu = sp ? inp.value.split(",").map(x => x.trim()).filter(Boolean) : [];
        if (neu.length) tagsSchreiben(Array.from(new Set((it.tag_list || []).concat(neu)))); else renderDetail(); };
      inp.onkeydown = (ev) => { if (ev.key === "Enter") zu(true); else if (ev.key === "Escape") zu(false); };
      inp.onblur = () => zu(true);
    }; }
    if (!it.kartenbild && it.geo_hash && !it._kbLaeuft && window.rzKartenbild) detailKartenbild(it);
    box.querySelectorAll("[data-open]").forEach(b => { b.onclick = () => openIn(b.dataset.open); });
    // 19.10.2026 (Audit) — der Video-Assistent war nur im Animator zu finden; 01.11.2026 ersetzt er hier das Schnell-Video
    box.querySelectorAll("[data-assistent]").forEach(b => { b.onclick = () => {
      if (_sel && window.rzVideoAssistentStarten) window.rzVideoAssistentStarten(() => openIn("animator"));
    }; });
    try { _logbuchKurz(it); } catch (_) {}
    try { _medienKurz(it); } catch (_) {}
    { const ex = $("lib-d-export"); if (ex) ex.onclick = () => { if (window.rzArchivExport) window.rzArchivExport.touren([it.path], it.name || ""); }; }
    box.querySelectorAll("[data-ghost]").forEach(b => { b.onclick = () => alsGhost(_sel ? [_sel.path] : []); });
    bindCheckBox(it);
    _ghostBannerBinden();
    initHelpTips(box);   // „?"-Erklärblasen der Detailspalte

    const nameInput = $("lib-d-name");
    const saveName = debounce(async () => {
      const v = nameInput.value.trim();
      // Wer den Datei-Namen wieder hinschreibt, will offensichtlich zurück.
      const res = await api().library_set_name(it.path, v === it.file_name ? "" : v);
      if (res && res.ok && res.track) { Object.assign(it, res.track); renderView(); }
    }, 600);
    nameInput.oninput = () => { hoeheAnpassen(); saveName(); };
    // 09.10.2026 — der Titel bricht um (Textfeld statt Zeile); Enter schreibt keinen Zeilenumbruch
    const hoeheAnpassen = () => { nameInput.style.height = "auto"; nameInput.style.height = nameInput.scrollHeight + "px"; };
    nameInput.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); nameInput.blur(); } };
    requestAnimationFrame(hoeheAnpassen);

    // Die Listendaten kennen weder `activity_user` (steht in track_meta) noch
    // die FIT-Werte (`fitmeta` ist aus der Listen-Abfrage bewusst ausgeschlossen,
    // ~1,2 KB je Tour). Beides haengt an DEMSELBEN Aufruf - eine zweite Runde
    // zum Backend waere reine Verschwendung.
    if (it.activity_user === undefined) {
      api().library_get_track(it.path).then(r => {
        if (r && r.ok && r.track && r.track.activity_user !== undefined) {
          it.activity_user = r.track.activity_user;
          it.fit_fields = r.track.fit_fields || [];
          it.fit_raw_n = r.track.fit_raw_n || 0;
          if (_sel && _sel.path === it.path) renderDetail();
        }
      }).catch(() => {});
    }

    const farbeSetzen = async (wert) => {
      const res = await api().library_set_color(it.path, wert);
      if (res && res.ok && res.track) {
        Object.assign(it, res.track);
        renderDetail();
        if (view === "map") renderMap();
      } else if (res && res.error) toast(res.error, "error");
    };
    $("lib-d-color").onchange = (e) => farbeSetzen(e.target.value);
    $("lib-d-color-auto").onclick = () => farbeSetzen("");

    $("lib-d-act").onchange = async (e) => {
      const res = await api().library_set_activity(it.path, e.target.value);
      if (res && res.ok && res.track) {
        Object.assign(it, res.track);
        renderDetail();
        // Der Filter „Fortbewegung" und die Statistik zählen jetzt anders.
        if (state.activity) reload(); else { renderView(); reloadStats(); }
      } else if (res && res.error) {
        toast(res.error, "error");
      }
    };

    $("lib-d-fav").onchange = async (e) => {
      await api().library_set_fields(it.path, e.target.checked, null, null);
      it.fav = e.target.checked ? 1 : 0;
      if (scope === "fav") reload(); else { renderView(); reloadStats(); }
    };
    $("lib-d-rec").querySelectorAll("[data-rec]").forEach(b => {
      b.onclick = async () => {
        const v = b.dataset.rec === "auto" ? null : b.dataset.rec === "1";
        const res = await api().library_set_recorded(it.path, v);
        if (res && res.ok && res.track) {
          Object.assign(it, res.track);
          renderDetail();
          // In „Gemachte"/„Geplante" kann die Tour jetzt herausfallen.
          if (scope === "done" || scope === "planned") reload();
          else { renderView(); reloadStats(); }
        }
      };
    });
    renderTrackCollections(it);
    // E1 (Q21): Von der Tour zu ihren Projekten springen.
    (async () => {
      const el = document.getElementById("lib-d-projekte");
      if (!el) return;
      try {
        const res = await api().projekte_liste(); _projektProblem(res);
        // Abnahme 29.08.2026: über die GANZE Versions-Kette zählen — ein auf
        // Version 1 gepinntes Projekt gehört auch zu dieser Tour.
        let kette = [it.geo_hash];
        try {
          const fs = await api().tour_fassungen(it.geo_hash);
          if (fs && fs.ok && fs.fassungen && fs.fassungen.length)
            kette = fs.fassungen.map(f => f.geo_hash);
        } catch (_) {}
        const meine = ((res && res.projekte) || [])
          .filter(p => !p.auto && (p.geo_hashes || []).some(g => kette.includes(g)));
        if (!meine.length) { el.textContent = ""; return; }
        el.innerHTML = `🎬 <a href="#" id="lib-d-proj-link">${
          T("library.proj_in", "steckt in {n} Projekt(en) — ansehen").replace("{n}", meine.length)}</a>`;
        const a2 = document.getElementById("lib-d-proj-link");
        if (a2) a2.onclick = (e) => {
          e.preventDefault();
          _projFilterGh = it.geo_hash;
          projViewSetzen(true);
        };
      } catch (_) { el.textContent = ""; }
    })();

    // E3: Versions-Kette der Tour — jede Heilung/Ersetzung/extern
    // erkannte Änderung ist eine Version; Rollback holt sie byte-genau zurück.
    (async () => {
      const el = document.getElementById("lib-d-fassungen");
      if (!el) return;
      try {
        const res = await api().tour_fassungen(it.geo_hash);
        const fs = (res && res.fassungen) || [];
        if (fs.length < 2) { el.innerHTML = ""; return; }
        const QUELLE = { import: T("library.fq_import", "eingelesen"),
                         werkzeug: T("library.fq_werkzeug", "geheilt/ersetzt"),
                         extern: T("library.fq_extern", "extern geändert"),
                         rollback: T("library.fq_rollback", "wiederhergestellt"),
                         backup: T("library.fq_backup", "aus Sicherung") };
        // 18.10.2026 — gleiche Strecke, nur Höhe und/oder Zeiten korrigiert: das sagt die Zeile
        // statt des allgemeinen „geheilt/ersetzt" (sonst sehen zwei Versionen gleich aus).
        const fassungArt = (f) => {
          const g = f.grund || [];
          if (g.includes("hoehe") && g.includes("zeit")) return T("library.fg_hoehe_zeit", "Höhe und Zeiten korrigiert");
          if (g.includes("hoehe")) return T("library.fg_hoehe", "Höhe korrigiert");
          if (g.includes("zeit")) return T("library.fg_zeit", "Zeiten repariert");
          return QUELLE[f.quelle] || f.quelle;
        };
        el.innerHTML = `<div class="field-label">${T("library.fassungen", "Versionen")} (${fs.length})</div>`
          + `<div class="lib-hint" id="lib-d-vhint" hidden></div>`
          // 02.09.2026 (Marc: „das hab ich jetzt nicht geblickt") — Versionen
          // ohne Datei standen bisher aussehen-wie-alle-anderen in der Liste,
          // nur ohne Knopf. Wer sie zurückholen wollte, fand einfach nichts
          // und wusste nicht warum. Sie sind Zwischenstände, die beim
          // nächsten Heilen verworfen wurden, weil kein Projekt sie hielt.
          // Jetzt sagen sie das selbst.
          + fs.slice().reverse().map(f => {
            const weg = !f.snapshot && !f.aktuell;
            return `
            <div class="lib-fassung${f.aktuell ? " is-on" : ""}${weg ? " is-weg" : ""}" data-gh="${f.geo_hash}"${
              weg ? ` title="${esc(T("library.version_weg_tip", "Dieser Zwischenstand wurde beim nächsten Heilen verworfen, weil ihn kein Projekt benutzt hat. Er lässt sich nicht mehr zurückholen."))}"` : ""}>
              <span class="lib-fassung-nr">${f.nr}</span>
              <span class="lib-fassung-info">${esc(fmtDate(f.erstellt))} · ${esc(fassungArt(f))}${
                f.distance_km ? ` · ${(+f.distance_km).toFixed(1)} km` : ""}${
                f.aktuell ? ` · <b>${T("library.fassung_aktuell", "aktuell")}</b>` : ""}${
                weg ? ` · <i>${T("library.version_weg", "nicht mehr vorhanden")}</i>` : ""}</span>
              ${f.snapshot ? `<button class="btn btn-ghost btn-sm" data-fvp="${f.geo_hash}" data-fvn="${f.nr}" title="${T("library.vproj_tip", "Ein Projekt auf diese Version stellen")}" hidden>🎬</button>` : ""}
              ${!f.aktuell && f.snapshot ? `<button class="btn btn-ghost btn-sm" data-frb="${f.geo_hash}" title="${T("library.fassung_rb_tip", "Diese Version als Datei ins Archiv zurückholen (die jetzige bleibt als Version erhalten)")}">↩︎</button>` : ""}
              ${f.snapshot ? `<button class="btn btn-ghost btn-sm" data-fex="${f.geo_hash}" title="${T("library.version_export_tip", "Diese Version als GPX-Datei exportieren")}">⬇</button>` : ""}
              ${!f.aktuell && f.snapshot ? `<button class="btn btn-ghost btn-sm" data-fdel="${f.geo_hash}" data-fdn="${f.nr}" title="${T("library.version_loeschen_tip", "Diese Version löschen (die neueste bleibt immer erhalten)")}">🗑</button>` : ""}
            </div>`; }).join("");
        // 02.09.2026 (Marc): Eine Version anklicken zeigt IHRE Kennzahlen in
        // der Tabelle darüber. Ohne das sehen zwei Versionen derselben Tour
        // gleich aus — sie tragen ja denselben Namen.
        el.querySelectorAll(".lib-fassung[data-gh]").forEach(z => {
          z.onclick = async (ev) => {
            if (ev.target.closest("[data-frb],[data-fvp],[data-fex],[data-fdel]")) return;
            const gh = z.dataset.gh;
            el.querySelectorAll(".lib-fassung").forEach(x => x.classList.remove("is-gezeigt"));
            const r = await rzWarten("tour_version_daten", () => api().tour_version_daten(gh)).catch((e) => ({ ok: false, error: String(e) }));
            if (!r || !r.ok) {
              toast(r && r.error ? r.error
                : T("library.fassung_kein_snapshot", "Für diese Version liegt keine Kopie mehr vor."), "warn");
              kennzahlenSetzen(_sel);   // zurück auf die aktuelle
              return;
            }
            z.classList.add("is-gezeigt");
            kennzahlenSetzen(r.daten);
            const hin = document.getElementById("lib-d-vhint");
            if (hin) {
              const aktuell = z.classList.contains("is-on");
              hin.hidden = aktuell;
              hin.textContent = aktuell ? "" : T("library.version_gezeigt",
                "Oben stehen die Werte dieser Version. Dein Projekt benutzt weiterhin die, an der es hängt.");
            }
          };
        });
        // 02.09.2026, Audit: „Ein Projekt hängt an einer Version und lässt
        // sich jederzeit auf eine andere stellen" stand im Changelog, die
        // Brücke gab es auch — nur kein Weg dorthin. Hier ist er: Der
        // 🎬-Knopf erscheint an jeder Version, sobald ein Projekt an dieser
        // Tour hängt, und öffnet die Liste dieser Projekte.
        (async () => {
          let pr = [];
          try {
            const rp = await api().tour_projekte(it.path);
            pr = ((rp && rp.projekte) || []).filter(p => p.gh);
          } catch (_) { return; }
          if (!pr.length) return;
          el.querySelectorAll("[data-fvp]").forEach(b => {
            b.hidden = false;
            b.onclick = () => {
              const zielGh = b.dataset.fvp, zielNr = b.dataset.fvn;
              const zeilen = pr.map(p => {
                const hier = p.gh === zielGh;
                return `<div class="lib-fassung${hier ? " is-on" : ""}">
                  <span class="lib-fassung-info">🎬 ${esc((window.rzProjektName ? window.rzProjektName(p.name) : p.name))} · ${
                    T("library.vproj_v", "Version {n}").replace("{n}", p.version || "?")}</span>
                  ${hier ? `<span class="muted">${T("library.vproj_hier", "benutzt diese Version")}</span>`
                         : `<button class="btn btn-sm" data-vpid="${esc(p.id)}" data-vpalt="${p.gh}">${
                             T("library.vproj_setzen", "Umstellen")}</button>`}
                </div>`;
              }).join("");
              const m = openModal({
                title: "🎬 " + T("library.vproj_titel", "Projekt auf diese Version stellen"),
                body: `<p class="muted">${T("library.vproj_hilfe",
                        "Das Projekt rechnet danach mit Version {n} dieser Tour. Die Tour selbst und alle anderen Projekte bleiben, wie sie sind.")
                        .replace("{n}", zielNr)}</p>` + zeilen,
                footer: `<button class="btn" id="lib-vp-zu">${T("common.close", "Schließen")}</button>`,
              });
              const zu = document.getElementById("lib-vp-zu");
              if (zu) zu.onclick = () => m.close();
              document.querySelectorAll("[data-vpid]").forEach(k => k.onclick = async () => {
                const r = await rzWarten("projekt_version_setzen", () => api().projekt_version_setzen(k.dataset.vpid, k.dataset.vpalt, zielGh)).catch((e) => ({ ok: false, error: String(e) }));
                if (r && r.ok) {
                  m.close();
                  toast(T("library.vproj_done", "Projekt auf Version {n} gestellt.")
                          .replace("{n}", zielNr), "info");
                  renderDetail();
                } else toast((r && r.error) || "?", "error");
              });
            };
          });
        })();

        // Exportieren: der einzige Weg nach draußen, seit die App nicht mehr
        // in fremde Dateien zurückschreibt.
        el.querySelectorAll("[data-fex]").forEach(b => b.onclick = async () => {
          const r = await api().tour_version_exportieren(b.dataset.fex); // warte-ok: Systemdialog
          if (r && r.cancelled) return;
          if (r && r.ok) toast(T("library.version_export_done", "Version exportiert."), "info");
          else toast((r && r.error) || "?", "error");
        });

        // Löschen: gesperrt, solange ein Projekt sie hält — die Brücke sagt,
        // welche das sind, und genau das zeigen wir dann an.
        el.querySelectorAll("[data-fdel]").forEach(b => b.onclick = () => {
          const m = openModal({
            title: "🗑 " + T("library.version_loeschen", "Version löschen"),
            body: `<p>${T("library.version_loeschen_frage",
              "Version {n} dieser Tour endgültig entfernen? Die Tour und alle anderen Versionen bleiben.")
              .replace("{n}", b.dataset.fdn)}</p>`,
            footer: `<button class="btn" id="lib-fdel-ab">${T("common.cancel", "Abbrechen")}</button>
                     <button class="btn btn-danger" id="lib-fdel-ok">${T("library.version_loeschen", "Version löschen")}</button>`,
          });
          const ab = document.getElementById("lib-fdel-ab");
          if (ab) ab.onclick = () => m.close();
          const ok = document.getElementById("lib-fdel-ok");
          if (ok) ok.onclick = async () => {
            const r = await rzWarten("tour_version_loeschen", () => api().tour_version_loeschen(b.dataset.fdel)).catch((e) => ({ ok: false, error: String(e) }));
            m.close();
            if (r && r.ok) {
              toast(T("library.version_geloescht", "Version gelöscht."), "info");
              _sel = null; reload();
              return;
            }
            // `tour_version_loeschen` liefert die Halter als Namen (Strings).
            const namen = ((r && r.projekte) || [])
              .map(p => (typeof p === "string" ? p : (p.name || p.id || "?")));
            const m2 = openModal({
              title: T("library.version_haelt_titel", "Diese Version wird noch gebraucht"),
              body: `<p>${namen.length
                ? T("library.version_haelt", "Diese Projekte hängen an der Version: {liste}. Stelle sie erst auf eine andere Version (🎬), dann lässt sie sich löschen.")
                    .replace("{liste}", namen.map(esc).join(", "))
                : esc((r && r.error) || "?")}</p>`,
              footer: `<button class="btn" id="lib-fdel-zu">${T("common.close", "Schließen")}</button>`,
            });
            const zu = document.getElementById("lib-fdel-zu");
            if (zu) zu.onclick = () => m2.close();
          };
        });

        el.querySelectorAll("[data-frb]").forEach(b => b.onclick = () => {
          const m = openModal({
            title: "↩︎ " + T("library.fassung_rb", "Version wiederherstellen"),
            body: `<p>${T("library.fassung_rb_frage", "Die Archiv-Datei durch diese Version ersetzen? Die jetzige Geometrie bleibt als Version in der Kette (nichts geht verloren); gepinnte Projekte bleiben unberührt.")}</p>`,
            footer: `<button class="btn" id="lib-frb-ab">${T("common.cancel", "Abbrechen")}</button>
                     <button class="btn btn-primary" id="lib-frb-ok">${T("library.fassung_rb", "Version wiederherstellen")}</button>`,
          });
          const ok = document.getElementById("lib-frb-ok");
          if (ok) ok.onclick = async () => {
            m.close();
            const r = await rzWarten("tour_fassung_wiederherstellen", () => api().tour_fassung_wiederherstellen(b.dataset.frb));
            if (r && r.ok) {
              toast(T("library.fassung_rb_done", "Version wiederhergestellt."), "info");
              // Abnahme 29.08.2026: die Detailspalte zeigte sonst weiter die
              // alte Version als „aktuell" — Auswahl-Objekt verwerfen, reload
              // findet die Tour über den gemerkten PFAD mit frischen Daten.
              _sel = null;
              reload();
            }
            else toast((r && r.error) || "?", "error");
          };
          const ab = document.getElementById("lib-frb-ab");
          if (ab) ab.onclick = () => m.close();
        });
      } catch (_) { el.innerHTML = ""; }
    })();

    const saveTags = debounce(async () => {
      const tags = $("lib-d-tags").value.split(",").map(s => s.trim()).filter(Boolean);
      await api().library_set_fields(it.path, null, tags, null);
      it.tag_list = tags;
      _statsBald();
    }, 500);
    $("lib-d-tags").oninput = saveTags;
    const saveNote = debounce(async () => {
      await api().library_set_fields(it.path, null, null, $("lib-d-note").value);
      it.note = $("lib-d-note").value;
    }, 500);
    $("lib-d-note").oninput = saveNote;

    $("lib-d-reveal").onclick = () => api().library_reveal(it.path);
    const srcBtn = $("lib-d-src");
    if (srcBtn) srcBtn.onclick = () => api().open_url(it.source_url);

    $("lib-d-cover").onclick = async () => {
      const res = await api().library_set_cover(it.path, ""); // warte-ok: Systemdialog
      if (res.cancelled) return;
      if (!res.ok) { toast(res.error || T("library.cover_fehler", "Bild konnte nicht gesetzt werden"), "error"); return; }
      it.cover = (res.track && res.track.cover) || "";
      it.thumb_url = res.thumb_url || it.thumb_url;
      renderDetail(); renderView();
    };
    const unc = $("lib-d-uncover");
    if (unc) unc.onclick = async () => {
      const res = await api().library_clear_cover(it.path);
      if (!res.ok) return;
      it.cover = ""; it.thumb_url = res.thumb_url || "";
      renderDetail(); renderView();
    };

    $("lib-d-hide").onclick = async () => {
      const vorher = !!it.hidden;
      const pfad = it.path;
      await api().library_set_hidden(pfad, !vorher);
      _libUndoPush(vorher ? T("library.undo.unhide", "Tour wieder eingeblendet")
                          : T("library.undo.hide", "Tour ausgeblendet"),
        async () => { await api().library_set_hidden(pfad, vorher); },
        async () => { await api().library_set_hidden(pfad, !vorher); });
      _sel = null; store.set("sel", ""); renderDetail(); reload();
    };
    $("lib-d-forget").onclick = async () => {
      await api().library_forget(it.path);
      _sel = null; store.set("sel", ""); renderDetail(); reload();
    };
    $("lib-d-trash").onclick = () => confirmTrash(it);
  }

  /** Endgültig wirkende Aktionen fragen nach — hier geht es um eine fremde
   *  Datei, nicht um App-Daten. */
  /** Rückfrage vors Verschieben in den Papierkorb — für eine Tour wie für
   *  hundert. Liefert true, wenn der Nutzer zustimmt. */
  function frageTrash(n, pfad) {
    // 27.10.2026 — zeigt das Archiv eine Version aus der Bibliothek (bearbeitete Tour, Tour aus Fotos), geht die ganze
    // Tour mit allen Versionen weg; der interne Speicherpfad sagt dem Nutzer nichts
    const ganz = n === 1 && /[\\/]touren[\\/][0-9a-f]{2}[\\/][0-9a-f]{16}\.gpx\.gz$/i.test(pfad || "");
    return new Promise((fertig) => {
      let beantwortet = false;
      const m = openModal({
        title: T("library.trash", "In den Papierkorb"),
        body: `<div class="lib-fmodal">
          <p>${ganz ? T("library.trash_ganz_q", "Diese Tour mit allen Versionen in den Papierkorb legen?")
            : n === 1
            ? T("library.trash_q", "Diese Datei in den Papierkorb legen?")
            : T("library.trash_many_q", "{n} Touren in den Papierkorb legen?")
                .replace("{n}", num(n))}</p>
          ${pfad && !ganz ? `<p class="lib-hint">${esc(pfad)}</p>` : ""}
          <p class="lib-hint">${T("library.trash_note", "Die Tour verschwindet aus dem Archiv. Aus dem Papierkorb kannst du sie zurückholen, solange er nicht geleert ist.")}</p>
          <div class="lib-actions" style="margin-top:12px;">
            <button class="btn btn-sm" id="lib-trash-cancel">${T("library.cancel", "Abbrechen")}</button>
            <button class="btn btn-sm lib-btn-danger" id="lib-trash-ok">${T("library.trash_do", "In den Papierkorb")}</button>
          </div>
        </div>`,
        // Auch das ✕ oben und die Esc-Taste sind eine Antwort — sonst bliebe
        // das Versprechen offen und der Aufrufer hinge für immer.
        onClose: () => { if (!beantwortet) { beantwortet = true; fertig(false); } },
      });
      const ende = (wert) => {
        if (beantwortet) return;
        beantwortet = true;
        m.close();
        fertig(wert);
      };
      const cancel = document.getElementById("lib-trash-cancel");
      if (cancel) cancel.onclick = () => ende(false);
      const ok = document.getElementById("lib-trash-ok");
      if (ok) ok.onclick = () => ende(true);
    });
  }

  /** 10.09.2026 (Tester-Video: ausgeblendete Touren markiert, Papierkorb, sie blieben liegen):
   *  Bei Mehrfachauswahl verschluckte die Schleife die Antwort des Backends — „wird von
   *  Projekten benutzt" (jede im Animator geöffnete Tour hat ein Projekt) und „das ist die
   *  Kopie in der Bibliothek" kamen nie an. Jetzt: erst alle versuchen, dann EINE Rückfrage
   *  für die benutzten (Tour + Projekte löschen), Rest melden. */
  /** 20.09.2026 (am Rechner gesehen): Wird die gerade GEÖFFNETE Tour gelöscht, blieb ihr
   *  Name oben im Projekt-Knopf stehen, und `last_gpx_path` zeigte auf eine Datei im
   *  Papierkorb. `vorher` = Pfade, VOR dem Löschen gemerkt (danach ist `_items` neu).
   *  Macht dasselbe wie „Session schließen" im Projekt-Menü (ui/js/projects.js). */
  function _offeneTourMerken(pfade) {
    try {
      const s = (typeof getActiveSession === "function") ? getActiveSession() : null;
      const offen = (typeof window.getGlobalGpxPath === "function") ? (window.getGlobalGpxPath() || "") : "";
      const menge = new Set(pfade || []);
      const trifft = _items.some(x => menge.has(x.path) && ((s && x.geo_hash && x.geo_hash === s.track_hash) || (offen && x.path === offen)))
        || (offen && menge.has(offen));
      return !!trifft;
    } catch (_) { return false; }
  }
  async function _offeneTourSchliessen() {
    try { applog("info", "[archiv] geöffnete Tour gelöscht → Session schließen"); } catch (_) {}
    try { await api().geotagger_clear(); } catch (_) {}   // warte-ok: Aufräumen nach dem Löschen, kein Warten für den Nutzer
    try { if (typeof clearGlobalGpx === "function") clearGlobalGpx(); } catch (_) {}
    try { if (typeof saveSettings === "function") saveSettings({ last_gpx_path: "" }); } catch (_) {}
    try { if (typeof window._animOnProjectChanged === "function") window._animOnProjectChanged(); } catch (_) {}
  }

  async function trashViele(pfade, status) {
    const _warOffen = _offeneTourMerken(pfade);
    let ok = 0; const benutzt = []; const fehler = [];
    // 14.09.2026 (Marc: Wartefenster überall): EIN Fenster für die ganze Schleife mit
    // Zähler, nicht eins je Tour. Vor der Rückfrage unten wird es geschlossen — das
    // Wartefenster sperrt alle Klicks, auch die auf rzConfirm.
    const sid = "lib-trash-viele-" + Date.now();
    rzStatus.start(sid, { titel: T("library.trash_laeuft_titel", "Touren werden entfernt"),
                          text: T("library.trash_laeuft_text", "Dateien wandern in den Papierkorb, das Archiv wird aktualisiert"),
                          gesamt: pfade.length });
    try {
      let i = 0;
      for (const p of pfade) {
        let r; try { r = await api().library_trash(p); } catch (e) { r = { ok: false, error: String(e) }; } // warte-ok: eigener Fortschritt (rzStatus)
        if (r && r.ok) ok++;
        else if (r && r.grund === "benutzt") benutzt.push({ path: p, projekte: r.projekte || [] });
        else fehler.push((r && r.error) || "?");
        rzStatus.schritt(sid, { n: ++i, text: T("library.trash_laeuft_text", "Dateien wandern in den Papierkorb, das Archiv wird aktualisiert") });
        if (status) status(`${ok} / ${pfade.length}`);
      }
    } finally { rzStatus.ende(sid); }
    if (benutzt.length) {
      const liste = [...new Set(benutzt.flatMap(b => b.projekte))].slice(0, 8).join(", ");
      const weiter = await rzConfirm(
        "🗑 " + T("library.tour_mit_projekten", "Tour und diese Projekte löschen"),
        T("library.touren_benutzt_frage", "{n} Tour(en) werden von Projekten benutzt: {liste}. Touren und Projekte zusammen löschen?")
          .replace("{n}", benutzt.length).replace("{liste}", liste),
        T("library.tour_mit_projekten", "Tour und diese Projekte löschen"), true);
      if (weiter) {
        const sid2 = sid + "-projekte";
        rzStatus.start(sid2, { titel: T("library.trash_laeuft_titel", "Touren werden entfernt"),
                               text: T("library.trash_projekte_text", "Touren und ihre Projekte werden gelöscht"),
                               gesamt: benutzt.length });
        try {
          let i = 0;
          for (const b of benutzt) {
            let r; try { r = await api().library_trash(b.path, true); } catch (e) { r = { ok: false, error: String(e) }; } // warte-ok: eigener Fortschritt (rzStatus)
            if (r && r.ok) ok++; else fehler.push((r && r.error) || "?");
            rzStatus.schritt(sid2, { n: ++i, text: T("library.trash_projekte_text", "Touren und ihre Projekte werden gelöscht") });
          }
        } finally { rzStatus.ende(sid2); }
      }
    }
    if (ok && _warOffen) await _offeneTourSchliessen();
    if (ok) toast(T("library.trash_done_n", "{n} in den Papierkorb gelegt.").replace("{n}", ok), "info");
    if (fehler.length) toast(T("library.trash_fehler_n", "{n} nicht möglich: {grund}").replace("{n}", fehler.length).replace("{grund}", fehler[0]), "error", 7000);
    return ok;
  }

  async function confirmTrash(it) {
    if (!await frageTrash(1, it.path)) return;
    const _warOffen = _offeneTourMerken([it.path]);
    let res = await rzWarten("library_trash", () => api().library_trash(it.path)).catch((e) => ({ ok: false, error: String(e) }));
    // 02.09.2026 (Q35): Steckt die Tour in Projekten, verweigert das Backend
    // und nennt sie. Der zweite Weg ist ein bewusster Klick — nie automatisch.
    if (res && res.grund === "benutzt") {
      const liste = (res.projekte || []).join(", ");
      // rzConfirm(titel, text, knopf, gefahr) — Beschriftung und Gefahr-Kennung
      // sind Pflicht, sonst steht dort ein leerer Knopf (Fehler vom 31.08.).
      const weiter = await rzConfirm(
        "🗑 " + T("library.tour_mit_projekten", "Tour und diese Projekte löschen"),
        T("library.tour_loeschen_frage",
          "„{name}“ löschen? Sie wird von diesen Projekten benutzt: {liste}")
          .replace("{name}", it.display_name || it.name || "")
          .replace("{liste}", liste),
        T("library.tour_mit_projekten", "Tour und diese Projekte löschen"), true);
      if (!weiter) return;
      res = await rzWarten("library_trash", () => api().library_trash(it.path, true)).catch((e) => ({ ok: false, error: String(e) }));
    }
    if (!res.ok) { toast(res.error || T("library.nicht_moeglich", "Nicht möglich"), "error"); return; }
    if (_warOffen) await _offeneTourSchliessen();
    toast(T("library.trash_done", "In den Papierkorb gelegt."), "info");
    _sel = null; store.set("sel", ""); renderDetail(); reload();
  }

  /** Woran erkannt? — damit die Schätzung nachvollziehbar bleibt. */
  /** Die Kennzahlen-Zeilen einer Tour ODER einer einzelnen Version.
   *  `q` sind rohe Werte aus der Datenbank (siehe `tour_version_daten`). */
  function kennzahlen(q) {
    return [
      [T("library.date", "Datum"), fmtTourDate(q)],
      [T("library.distance", "Strecke"), fmtKmVal(q.distance_m || 0)],
      [T("library.duration", "Dauer"), q.duration_s ? fmtDurVal(q.duration_s) : "—"],
      [T("library.ascent", "Höhenmeter"), ohneHoehe(q) ? "—" : `↑ ${num(q.ascent_m)} m · ↓ ${num(q.descent_m)} m`],
      [T("library.speed", "Schnitt"), q.avg_speed_kmh ? (+q.avg_speed_kmh).toFixed(1) + " km/h" : "—"],
      [T("library.maxspeed", "Max. Tempo"), q.max_speed_kmh ? (+q.max_speed_kmh).toFixed(1) + " km/h" : "—"],
      // 11.10.2026 — für Läufer: Pace (min/km) zusätzlich
      ...(q.activity === "laufen" && q.avg_speed_kmh && typeof fmtPace === "function" ? [[T("library.pace", "Ø Pace"), fmtPace(+q.avg_speed_kmh)]] : []),
      [T("library.points", "Punkte"), `${q.n_points || 0}${q.n_segments > 1 ? ` · ${q.n_segments} ${T("library.segments", "Etappen")}` : ""}`],
      [T("library.activity", "Fortbewegung"), ACT_LABELS[q.activity] || (q.activity || "—")],
      [T("library.file", "Datei"), q.filename || "—"],
    ];
  }

  function kennzahlenSetzen(q) {
    const el = document.getElementById("lib-d-rows");
    if (!el) return;
    el.innerHTML = kennzahlen(q).map(([k, v]) =>
      `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("");
  }

  function recSrcText(it) {
    if (it.recorded_manual) return T("library.rec_src.user", "Von dir festgelegt.");
    const m = {
      sensors: T("library.rec_src.sensors", "Erkannt an aufgezeichneten Sensordaten (Puls, Trittfrequenz …) — sicher gemacht."),
      name: T("library.rec_src.name", "Erkannt am Namen der Tour."),
      notime: T("library.rec_src.notime", "Ohne Zeitstempel — das kann keine Aufzeichnung sein."),
      rhythm: T("library.rec_src.rhythm", "Geschätzt am Rhythmus der Aufzeichnung (Pausen, schwankendes Tempo). Stimmt meistens, aber nicht immer — hier korrigierbar."),
    };
    return m[it.recorded_src] || "";
  }

  /* ── Undo (Cmd/Strg+Z) — 28.08.2026, Marc: „hatten wir nicht mal gesagt,
   *  dass undo überall gehen soll?" Das Archiv war das einzige Modul ohne
   *  Controller. Seine Aktionen sind DB-Operationen, kein DOM-Zustand — darum
   *  ein KOMMANDO-Stack (jede Aktion bringt ihr eigenes undo/redo mit) statt
   *  des Snapshot-Controllers der anderen Module. Nicht im Stack: Papierkorb
   *  (System-Papierkorb ist das Undo) und „Aus Archiv nehmen" (kommt beim
   *  nächsten Einlesen wieder — ein Undo müsste die Datei neu scannen). */
  const _libUndoStack = [], _libRedoStack = [];
  function _libUndoPush(label, undoFn, redoFn) {
    _libUndoStack.push({ label, undoFn, redoFn });
    if (_libUndoStack.length > 50) _libUndoStack.shift();
    _libRedoStack.length = 0;
  }
  async function _libUndoLauf(von, nach, fn, pfeil, leerKey, leerTxt) {
    const a = von.pop();
    if (!a) { toast(T(leerKey, leerTxt), "info"); return false; }
    try { await a[fn](); }
    catch (e) { von.push(a); toast(T("library.undo.fehl", "Rückgängig ging schief: {e}").replace("{e}", String(e)), "error"); return false; }
    nach.push(a);
    await reloadCollections();
    reload();
    if (_sel) renderDetail();
    toast(pfeil + " " + a.label, "info");
    return true;
  }
  window.__rzUndoControllers = window.__rzUndoControllers || {};
  window.__rzUndoControllers.library = {
    push: _libUndoPush,
    undo: () => _libUndoLauf(_libUndoStack, _libRedoStack, "undoFn", "↶", "undo.nothing_undo", "Nichts zum Rückgängig"),
    redo: () => _libUndoLauf(_libRedoStack, _libUndoStack, "redoFn", "↷", "undo.nothing_redo", "Nichts zum Wiederherstellen"),
    reset: () => { _libUndoStack.length = 0; _libRedoStack.length = 0; },
    canUndo: () => _libUndoStack.length > 0,
    canRedo: () => _libRedoStack.length > 0,
  };

  async function renderTrackCollections(it) { return renderColChips($("lib-d-cols"), it, {}); }

  /** Sammlungs-Chips einer Tour — Detailspalte UND Karten-Info-Karte (Marc,
   *  28.08.2026: in der Kartenansicht fehlten sie ganz). Das ✕ nimmt die Tour
   *  aus der Sammlung; verlässt sie dabei die gerade ANGEZEIGTE Sammlung,
   *  springt die Ansicht zur Sammlungs-Übersicht zurück — vorher „blieb man
   *  auf der tour, obwohl ich sie aus der sammlung haben wollte". */
  async function renderColChips(box, it, opts) {
    if (!box) return;
    const imPopup = !!(opts && opts.popup);
    const res = await api().library_collections_of(it.path);
    const mine = (res && res.collections) || [];
    box.innerHTML =
      mine.map(c => `<span class="lib-colchip">${esc(c.name)}<button data-rm="${c.id}" data-rmname="${esc(c.name)}" title="${esc(T("library.col_remove", "Aus der Sammlung nehmen"))}">✕</button></span>`).join("") +
      (imPopup && !mine.length ? `<span class="lib-hint">${T("library.col_in_none", "In keiner Sammlung.")}</span>` : "") +
      (imPopup ? "" : `<button class="lib-chip lib-chip-ghost" id="lib-d-addcol">+ ${T("library.col_add", "Zu Sammlung")}</button>`);
    box.querySelectorAll("[data-rm]").forEach(b => {
      b.onclick = async (e) => {
        e.stopPropagation();
        const cid = parseInt(b.dataset.rm, 10);
        const vorher = await api().library_collection_items(cid);
        const ordnung = ((vorher && vorher.items) || []).map(x => x.path);
        await api().library_collection_remove(cid, [it.path]);
        _libUndoPush(T("library.undo.col_remove", "Aus Sammlung genommen"),
          async () => { await api().library_collection_add(cid, [it.path]);
                        await api().library_collection_set_order(cid, ordnung); },
          async () => { await api().library_collection_remove(cid, [it.path]); });
        await reloadCollections();
        toast(T("library.col_removed_toast", "Aus „{col}“ genommen — die Tour bleibt im Archiv.")
          .replace("{col}", b.dataset.rmname || ""), "info", 4000);
        if (state.collection_id === cid) {
          _sel = null; store.set("sel", "");
          closeMapPopup();
          renderDetail();
          if (view === "map") _mapKeepCamera = true;
          reload();
        } else {
          renderColChips(box, it, opts);
          if (state.collection_id) {
            if (view === "map") _mapKeepCamera = true;
            reload();
          }
        }
      };
    });
    const add = imPopup ? null : box.querySelector("#lib-d-addcol");
    if (add) add.onclick = () => addToCollectionDialog([it.path]);
  }

  // ── Sammlungen ────────────────────────────────────────────────────────
  function addToCollectionDialog(paths) {
    const many = paths.length > 1;
    const list = _collections.map(c =>
      `<button class="btn btn-sm lib-colpick" data-col="${c.id}">${esc(c.name)} <i>(${c.n})</i></button>`).join("");
    const m = openModal({
      title: many ? `${paths.length} ${T("library.col_add_many", "Touren zu einer Sammlung")}`
                  : (paths.length ? T("library.col_add", "Zu Sammlung") : T("library.col_new", "Neue Sammlung")),
      body: `<div class="lib-fmodal">
          ${paths.length ? `<div class="lib-actions">${list || `<span class="lib-hint">${T("library.col_none", "Noch keine Sammlung angelegt.")}</span>`}</div><hr class="lib-hr">` : ""}
          <label class="field-label" for="lib-newcol">${T("library.col_new", "Neue Sammlung")}</label>
          <div style="display:flex; gap:6px;">
            <input type="text" id="lib-newcol" class="lib-input" placeholder="${T("library.col_new_ph", "z. B. Märkischer Landweg")}">
            <button class="btn btn-primary btn-sm" id="lib-newcol-go">${T("library.col_create", "Anlegen")}</button>
          </div>
          ${!paths.length && _total && _total <= 60 ? `
            <hr class="lib-hr">
            <button class="btn btn-sm" id="lib-col-addall">${T("library.col_add_filtered", "Alle")} ${_total} ${T("library.col_add_filtered2", "Treffer in eine Sammlung")}</button>
            <div class="lib-hint">${T("library.col_add_filtered_hint", "Nimmt genau das, was gerade gefiltert angezeigt wird.")}</div>` : ""}
        </div>`,
    });
    document.querySelectorAll("#modal-body .lib-colpick").forEach(b => {
      b.onclick = async () => {
        const cid = parseInt(b.dataset.col, 10);
        const vorher = await api().library_collection_items(cid);
        const ordnung = ((vorher && vorher.items) || []).map(x => x.path);
        await api().library_collection_add(cid, paths);
        await api().library_collection_sort_by_date(cid);
        _libUndoPush(T("library.undo.col_add", "Zur Sammlung hinzugefügt"),
          async () => { await api().library_collection_remove(cid, paths);
                        await api().library_collection_set_order(cid, ordnung); },
          async () => { await api().library_collection_add(cid, paths);
                        await api().library_collection_sort_by_date(cid); });
        m.close(); await reloadCollections();
        if (_sel) renderTrackCollections(_sel);
        if (state.collection_id) reload();
        toast(T("library.col_added", "Zur Sammlung hinzugefügt."), "info");
      };
    });
    const go = document.getElementById("lib-newcol-go");
    if (go) go.onclick = async () => {
      const name = (document.getElementById("lib-newcol") || {}).value || "";
      if (!name.trim()) return;
      const res = await api().library_collection_create(name.trim(), paths);
      if (res && res.ok && paths.length) await api().library_collection_sort_by_date(res.id);
      if (res && res.ok) {
        let lebendId = res.id;   // Redo legt neu an → neue ID merken
        _libUndoPush(T("library.undo.col_create", "Sammlung angelegt"),
          async () => { await api().library_collection_delete(lebendId); },
          async () => { const r = await api().library_collection_create(name.trim(), paths);
                        if (r && r.ok) { lebendId = r.id;
                          if (paths.length) await api().library_collection_sort_by_date(lebendId); } });
      }
      m.close(); await reloadCollections();
      if (_sel) renderTrackCollections(_sel);
      toast(T("library.col_created", "Sammlung angelegt."), "info");
    };
    const all = document.getElementById("lib-col-addall");
    if (all) all.onclick = () => { m.close(); addToCollectionDialog(_items.map(i => i.path)); };
  }

  function openCollectionMenu(cid) {
    const c = _collections.find(x => x.id === cid);
    if (!c) return;
    const m = openModal({
      title: c.name,
      body: `<div class="lib-fmodal">
        <label class="field-label" for="lib-cm-name">${T("library.name", "Name")}</label>
        <input type="text" id="lib-cm-name" class="lib-input" value="${esc(c.name)}">
        <div class="lib-hint" style="margin-top:6px;">${c.n} ${tourenWort(c.n)} · ${num(c.total_km)} km · ↑ ${num(c.total_ascent_m)} m</div>
        <div class="lib-actions" style="margin-top:12px;">
          <button class="btn btn-primary btn-sm" id="lib-cm-show">${T("library.col_open", "Anzeigen")}</button>
          <button class="btn btn-sm" id="lib-cm-anim">${T("library.col_animator", "Alle im Animator")}</button>
          <button class="btn btn-sm" id="lib-cm-schwarm">🌊 ${T("schwarm.action", "Als Schwarm animieren …")}</button>
          <button class="btn btn-sm" id="lib-cm-dup">⎘ ${T("library.col_duplicate", "Duplizieren")}</button>
          <button class="btn btn-ghost btn-sm lib-btn-danger" id="lib-cm-del">${T("library.col_delete", "Löschen")}</button>
        </div>
        <div class="lib-hint lib-warnhint" id="lib-cm-filterhint" hidden style="margin-top:8px;"></div>
        <div class="lib-hint" style="margin-top:8px;">${T("library.col_delete_note", "Löschen entfernt nur die Sammlung — die Touren bleiben im Archiv.")}</div>
      </div>`,
    });
    // Aktive Archiv-Filter? Dann VOR dem Klick sagen, was eine Übergabe nimmt.
    let _cmMenge = null;
    sammlungGefiltert(cid).then(m => {
      _cmMenge = m;
      const h = document.getElementById("lib-cm-filterhint");
      if (h && m.reduziert) {
        h.hidden = false;
        const filter = aktiveFilterText();
        h.textContent = T("library.col_filterhint",
          "Archiv-Filter aktiv: {n} von {m} Touren sichtbar — „Alle im Animator“ und „Als Schwarm“ nehmen genau diese {n}.")
          .replace(/\{n\}/g, String(m.gefiltert.length)).replace("{m}", String(m.alle.length))
          + (filter ? " " + T("library.col_filterhint_filter",
              "Aktive Filter: {f}.").replace("{f}", filter) : "");
      }
    }).catch(() => {});
    const nameEl = document.getElementById("lib-cm-name");
    if (nameEl) nameEl.onchange = async () => {
      const alterName = (_collections.find(x => x.id === cid) || {}).name || c.name;
      const neuerName = nameEl.value;
      await api().library_collection_rename(cid, neuerName);
      _libUndoPush(T("library.undo.col_rename", "Sammlung umbenannt"),
        async () => { await api().library_collection_rename(cid, alterName); },
        async () => { await api().library_collection_rename(cid, neuerName); });
      await reloadCollections();
    };
    const show = document.getElementById("lib-cm-show");
    if (show) show.onclick = () => {
      state.collection_id = cid; state.sort = "collection";
      zuerstGeoWeg();
      m.close(); renderCollections(); reload();
    };
    const anim = document.getElementById("lib-cm-anim");
    if (anim) anim.onclick = async () => {
      m.close();
      const menge = _cmMenge || await sammlungGefiltert(cid);
      const items = (menge.reduziert && menge.gefiltert.length >= 1) ? menge.gefiltert : menge.alle;
      openCollectionInAnimator(cid, items);
    };
    const dup = document.getElementById("lib-cm-dup");
    if (dup) dup.onclick = async () => {
      dup.disabled = true;
      const r = await api().library_collection_duplicate(cid).catch(() => null);   // 30.11.2026 — Knopf blieb sonst gesperrt
      if (!r || !r.ok) { dup.disabled = false; toast((r && r.error) || T("common.error", "Fehler"), "error"); return; }
      let kopieId = r.id;
      _libUndoPush(T("library.undo.col_dup", "Sammlung dupliziert"),
        async () => { await api().library_collection_delete(kopieId); },
        async () => { const r2 = await api().library_collection_duplicate(cid);
                      if (r2 && r2.ok) kopieId = r2.id; });
      m.close();
      await reloadCollections();
      toast(T("library.col_duplicated", "Sammlung kopiert — die Kopie kannst du jetzt frei umbauen."), "success", 5000);
    };
    const schwarm = document.getElementById("lib-cm-schwarm");
    if (schwarm) schwarm.onclick = async () => {
      m.close();
      const menge = _cmMenge || await sammlungGefiltert(cid);
      if (menge.reduziert && menge.gefiltert.length >= 2) {
        alsSchwarmInDenAnimator(menge.gefiltert);
        return;
      }
      const r = await api().library_collection_items(cid);
      alsSchwarmInDenAnimator((r && r.items) || []);
    };
    const del = document.getElementById("lib-cm-del");
    if (del) del.onclick = async () => {
      const itemsRes = await api().library_collection_items(cid);
      const pfade = ((itemsRes && itemsRes.items) || []).map(x => x.path);
      const gelName = (_collections.find(x => x.id === cid) || {}).name || c.name;
      await api().library_collection_delete(cid);
      let lebendId = null;   // Undo legt neu an → für Redo die neue ID merken
      _libUndoPush(T("library.undo.col_delete", "Sammlung gelöscht"),
        async () => { const r = await api().library_collection_create(gelName, pfade);
                      if (r && r.ok) lebendId = r.id; },
        async () => { if (lebendId != null) await api().library_collection_delete(lebendId); });
      if (state.collection_id === cid) {
        state.collection_id = 0;
        store.set("collection_id", "0");
        state.sort = gemerkterSort();
        sortAnzeigen();
      }
      m.close(); await reloadCollections(); reload();
    };
  }

  /* 🌊 Schwarm (28.08.2026 → Marc: „die längste bestimmt die
   * videodauer. bau das so"): Alle markierten Touren starten GLEICHZEITIG,
   * gleiche Geschwindigkeit, Kamera steht still über allen. Ein eigener
   * schlanker Modus — bewusst KEIN Umweg über den Animator, dessen Overlays,
   * Keyframes und Kameraflüge hier keinen Sinn ergeben.
   *
   * Der Render läuft über die BESTEHENDE Brücke (animator_start_render mit
   * `schwarm: true`) — damit gelten „Render läuft bereits", animator_status()
   * und animator_cancel() unverändert.
   */
  /* 🌊 Schwarm-Übergabe (M4, 28.08.2026 — Marcs Beschluss:
   * „weg sobald der animator steht"): Der frühere Schnell-Render-Dialog mit
   * eigenem Renderer ist abgebaut. Das Archiv komponiert nur noch — die Menge
   * geht direkt in den Animator (längste Tour als Haupt-Track = Zeitachse),
   * wo alle Werkzeuge und der EINE Renderpfad leben.
   */
  /** Geschwindigkeitsmodus VOR der Übergabe wählen (das Archiv
   *  komponiert). Letzte Wahl wird gemerkt; „Los" reicht Modus + Pausen-Wahl
   *  als Pending an den Animator, der Rest läuft wie bisher. */
  function alsSchwarmInDenAnimator(items) {
    const gute = (items || []).filter(i => i && i.path && i.exists !== false);
    if (gute.length < 2) {
      toast(T("schwarm.zu_wenig", "Für einen Schwarm mindestens 2 Touren markieren."), "warn");
      return;
    }
    // Marc, 29.08.2026: VIER Radios statt drei + Pausen-Häkchen — die
    // Checkbox galt zwar nur für „Echte Uhrzeit" (sonst ausgegraut), aber
    // vier explizite Optionen sind eindeutiger.
    const merkModus = (typeof _settingsCache === "object" && _settingsCache
                       && ["gleich", "ziel", "uhrzeit"].includes(_settingsCache.schwarm_modus))
                      ? _settingsCache.schwarm_modus : "gleich";
    const merkPausen = !(typeof _settingsCache === "object" && _settingsCache
                         && _settingsCache.schwarm_pausen === false);
    const merkWahl = merkModus === "uhrzeit" ? (merkPausen ? "uhrzeit" : "uhrzeit_bew") : merkModus;
    const radio = (wert, titel, hint) => `
      <label class="lib-modus-zeile"><input type="radio" name="lib-sw-modus" value="${wert}"${wert === merkWahl ? " checked" : ""}>
        <span><strong>${titel}</strong><br><span class="lib-hint">${hint}</span></span></label>`;
    const m = openModal({
      title: "🌊 " + T("schwarm.action", "Als Schwarm animieren …"),
      body: `<div class="lib-fmodal">
        <div class="field-label">${T("schwarm.modus_titel", "Wie schnell laufen die Touren?")}</div>
        ${radio("gleich", T("schwarm.modus_gleich", "Alle gleich schnell"),
                T("schwarm.modus_gleich_hint", "Die längste Tour bestimmt die Videodauer, kürzere sind früher im Ziel."))}
        ${radio("ziel", T("schwarm.modus_ziel", "Gleichzeitig im Ziel"),
                T("schwarm.modus_ziel_hint", "Fotofinish: jede Tour wird skaliert, alle kommen mit dem Videoende an."))}
        ${radio("uhrzeit", T("schwarm.modus_uhrzeit", "Echte Uhrzeit — mit Pausen"),
                T("schwarm.modus_uhrzeit_hint", "Jede Tour läuft nach ihren Zeitstempeln (gemeinsamer Start); bei einer Rast steht der Punkt still. Touren ohne Zeitstempel laufen gleichmäßig mit."))}
        ${radio("uhrzeit_bew", T("schwarm.modus_uhrzeit_bew", "Echte Uhrzeit — ohne Pausen"),
                T("schwarm.modus_uhrzeit_bew_hint", "Wie oben, aber Pausen werden herausgeschnitten — verglichen wird das reine Tempo."))}
      </div>`,
      footer: `<button class="btn" id="lib-sw-abbruch">${T("common.cancel", "Abbrechen")}</button>
               <button class="btn btn-primary" id="lib-sw-los">🌊 ${T("schwarm.los", "Los")}</button>`,
    });
    const ab = document.getElementById("lib-sw-abbruch");
    if (ab) ab.onclick = () => m.close();
    const los = document.getElementById("lib-sw-los");
    if (los) los.onclick = () => {
      const wahl = (document.querySelector('input[name="lib-sw-modus"]:checked') || {}).value || "gleich";
      const modus = wahl === "uhrzeit_bew" ? "uhrzeit" : wahl;
      const pausen = wahl !== "uhrzeit_bew";
      try { saveSettings({ schwarm_modus: modus, schwarm_pausen: pausen }); } catch (_) {}
      m.close();
      _schwarmStarten(gute, modus, pausen);
    };
  }

  async function _schwarmStarten(gute, modus, pausen) {
    const sortiert = gute.slice().sort((x, y) => (y.distance_m || 0) - (x.distance_m || 0));
    window.__rzPendingTours = sortiert.slice(1).map(i => i.path);
    window.__rzPendingAblauf = "schwarm";
    window.__rzPendingModus = modus || "gleich";
    window.__rzPendingPausen = pausen !== false;
    // Lade-Modal SOFORT (Marc: „das modal kommt viel zu spät").
    if (sortiert.length >= 3 && typeof tourenLadeModalZeigen === "function") tourenLadeModalZeigen();
    const ok = await window.loadGlobalGpx(sortiert[0].path, { stumm: true, menge: true });
    if (ok === false) {
      window.__rzPendingTours = null; window.__rzPendingAblauf = null;
      if (typeof tourenLadeModalZu === "function") tourenLadeModalZu();
      return;
    }
    if (typeof switchMod === "function") switchMod("animator");
    toast(`🌊 ${sortiert.length} ${T("schwarm.an_animator", "Touren als Schwarm im Animator.")}`, "success");
  }

  /** Ganze Sammlung an den Animator übergeben — erste Tour als Haupt-Track,
   *  der Rest als zusätzliche Touren. Genau dafür hat sie eine Reihenfolge. */
  /** Sammlung in ihrer Reihenfolge, PLUS dieselbe Sammlung durch die gerade
   *  aktiven Archiv-Filter gesehen (Bereich „Gemachte", Suche, Jahr, Art, km).
   *  Marc, 28.08.2026 („große verwirrung"): Er stand im Bereich „Gemachte",
   *  startete den Schwarm — und bekam die GANZE Sammlung samt geplanter
   *  Touren. Übergaben nehmen jetzt das, was die Filter zeigen; ohne aktive
   *  Filter bleibt es die ganze Sammlung. Abgleich über geo_hash, weil
   *  dieselbe Tour als mehrere Dateien im Archiv liegen kann. */
  /** v0.9.617 (Marc: „ist es zufall, dass genau fünfzig …?" — es war der
   *  übersehene Jahr-Filter 2023): die aktiven Filter beim Namen nennen,
   *  damit klar ist, WARUM eine Übergabe weniger nimmt als die Sammlung hat. */
  function aktiveFilterText() {
    const teile = [];
    const SCOPE_LBL = { done: T("library.scope_done", "Gemachte"),
                        planned: T("library.scope_planned", "Geplante"),
                        fav: T("library.scope_fav", "Favoriten"),
                        merged: T("library.scope_merged", "Zusammengefügt"),
                        hidden: T("library.scope_hidden", "Ausgeblendete") };
    if (scope !== "all" && SCOPE_LBL[scope]) teile.push(SCOPE_LBL[scope]);
    if (state.year) teile.push(T("library.filter_jahr", "Jahr {j}").replace("{j}", String(state.year)));
    if (state.activity) teile.push(ACT_LABELS[state.activity] || state.activity);
    if (state.von || state.bis) teile.push(`${state.von || "…"} – ${state.bis || "…"}`);
    if (state.verz) teile.push("📁 " + tbOrdnerText(state.verz));
    if (state.min_km != null || state.max_km != null)
      teile.push(`${state.min_km != null ? state.min_km : 0}–${state.max_km != null ? state.max_km : "∞"} km`);
    if ((state.search || "").trim()) teile.push(`„${state.search.trim()}“`);
    if (_ortAktiv) teile.push(T("library.filter_gegend", "Gegend auf der Karte"));
    return teile.join(" · ");
  }

  async function sammlungGefiltert(cid) {
    const alleRes = await api().library_collection_items(cid);
    const alle = ((alleRes && alleRes.items) || []);
    let gefiltert = alle;
    try {
      const r = await api().library_query(queryParams({
        collection_id: cid, sort: "collection", limit: 100000, offset: 0,
        with_thumbs: false, with_geom: false,
      }));
      if (r && r.ok && Array.isArray(r.items)) {
        const drin = new Set(r.items.map(i => i.geo_hash));
        gefiltert = alle.filter(i => drin.has(i.geo_hash));
      }
    } catch (_) {}
    return { alle, gefiltert, reduziert: gefiltert.length < alle.length };
  }

  /** 18.11.2026 — Laufpfeile auf den Archiv-Touren (ui/js/util.js rzPfeileSetzen), ab Zoom 9 — weiter draußen stehen
   *  statt Linien die Marken je Tour. */
  function _libPfeileAn() { try { return !!(_settingsCache && _settingsCache.archiv_richtungspfeile); } catch (_) { return false; } }
  function _libPfeile() {
    if (!_map || !_mapReady || typeof rzPfeileSetzen !== "function") return;
    rzPfeileSetzen(_map, "lib-tracks-line", _libPfeileAn(), { breite: 3, minzoom: 9 });
  }
  window.__rzLibPfeile = () => !!(_map && _map.getLayer && _map.getLayer("lib-tracks-line-pfeile"));   // Prüfstand

  async function openCollectionInAnimator(cid, itemsOpt) {
    let items = itemsOpt;
    if (!items) {
      const res = await api().library_collection_items(cid);
      items = (res && res.items) || [];
    }
    if (!items.length) { toast(T("library.col_empty", "Diese Sammlung ist leer."), "warn"); return; }
    // Die weiteren Etappen werden NICHT von hier aus hinzugefügt: der Animator
    // lädt beim Mounten seinen Projekt-State und würde sie sofort wieder
    // überschreiben. Er holt sie sich selbst ab, sobald er fertig ist.
    window.__rzPendingTours = items.slice(1).map(i => i.path);
    window.__rzPendingAblauf = "reise";   // Ablauf wird HIER gewählt
    if (items.length >= 3 && typeof tourenLadeModalZeigen === "function") tourenLadeModalZeigen();
    const ok = await window.loadGlobalGpx(items[0].path, { stumm: true, menge: true });
    if (ok === false) {
      window.__rzPendingTours = null;
      if (typeof tourenLadeModalZu === "function") tourenLadeModalZu();
      return;
    }
    if (typeof switchMod === "function") switchMod("animator");
    if (items.length > 1) {
      toast(`${items.length} ${T("library.col_loaded", "Touren geladen.")}`, "info");
    }
  }

  /** Tour in ein Werkzeug übernehmen: derselbe Weg wie „Datei wählen". */
  /* 👻 Ghost-Spuren aus dem Archiv — der Weg, den Marc am 27.08.2026 gesucht hat.
   *
   * Sein Ablauf: Im Animator „Aus dem Archiv …", im Archiv die Tour suchen, und
   * dann stand dort nur „Im Animator öffnen" — womit sie **der Haupt-Track**
   * wurde statt eine Ghost-Spur. Die Übergabe gab es zwar, aber ausschließlich
   * über die Mehrfach-Auswahl (⌘-Klick), von der der Knopf nichts sagte.
   *
   * Jetzt gibt es sie dort, wo man sie sucht: an der einzelnen Tour. Und wer aus
   * dem Animator kommt, sieht oben, wonach das Archiv gerade fragt.
   */
  function _ghostModus() { try { return !!window.__rzGhostAuswahl; } catch (_) { return false; } }

  function alsGhost(pfade) {
    const gute = (pfade || []).filter(Boolean);
    if (!gute.length) return;
    window.__rzPendingGhosts = gute;
    window.__rzGhostAuswahl = false;
    toast(T("library.ghosts.sent", "{n} Spur(en) an den Animator übergeben.")
      .replace("{n}", gute.length), "success");
    if (typeof switchMod === "function") switchMod("animator");
  }

  /** Hinweisleiste im Detail-Bereich, solange das Archiv für den Animator eine
   *  Ghost-Spur sucht. Bewusst DORT, wo auch der Knopf sitzt — eine Leiste über
   *  dem Gitter würde das Layout verschieben und beim ersten Klick verschwinden. */
  function _ghostBannerHtml() {
    if (!_ghostModus()) return "";
    return `<div class="lib-ghost-bar" id="lib-ghost-bar">
      <span>◼ ${T("library.ghost.mode",
        "Ghost-Spur auswählen: Tour anklicken und „Als Ghost-Spur übernehmen“ (oder Doppelklick). Mehrere gehen mit ⌘/Strg-Klick. Die anderen Werkzeuge sind so lange ausgeblendet.")}</span>
      <button class="btn btn-ghost btn-sm" id="lib-ghost-bar-x" type="button">${T("common.cancel", "Abbrechen")}</button>
    </div>`;
  }

  function _ghostBannerBinden() {
    const x = document.getElementById("lib-ghost-bar-x");
    if (x) x.onclick = () => { window.__rzGhostAuswahl = false; renderDetail(); };
  }

  async function openIn(slug) {
    if (!_sel) return;
    if (!_sel.exists) { toast(T("library.file_gone", "Die Datei liegt nicht mehr an diesem Ort."), "error"); return; }
    const ok = await window.loadGlobalGpx(_sel.path, { stumm: true });
    if (ok !== false && typeof switchMod === "function") switchMod(slug);
  }

  // ── Track-Check (10.09.2026) ─────────────────────
  // Detailspalte: „Track-Check: 3 Sprünge, 1 Lücke" + Knöpfe. Je Befund
  // „Ist so in Ordnung" (dauerhaft, je Version und Art), Abgewähltes grau mit
  // „wieder anzeigen". Nichts läuft ungefragt: „Prüfen" rechnet EINE Tour neu.
  function checkBoxHtml(it) {
    if (it.error || !it.exists) return "";
    const c = it.check || {};
    const zeile = (b) => `<div class="lib-check-row${b.stufe === "grau" ? " is-grau" : ""}" data-key="${esc(b.key)}">
        <span class="lib-check-dot" style="background:${b.stufe === "rot" ? "#e53935" : b.stufe === "gelb" ? "#d4a017" : "var(--text-muted)"}"></span>
        <span class="lib-check-txt">${esc(rzTrackCheckZeile(b))}</span>
        <button type="button" class="lib-check-ok" data-check-ok="${esc(b.key)}" title="${esc(T("trackcheck.btn_ok_tip", "Diese Befund-Art bei dieser Tour nicht mehr melden — weder auf der Kachel noch beim Laden."))}">${T("trackcheck.btn_ok", "Ist so in Ordnung")}</button>
      </div>`;
    const abgew = (c.abgewaehlt || []);
    const marke = c.marke || "";
    const titel = !c.geprueft ? T("trackcheck.unchecked", "Track-Check: noch nicht geprüft.")
      : (c.befunde || []).length ? `${T("trackcheck.title", "Track-Check")}: ${esc(rzTrackCheckKurz(c.befunde, 4))}`
      : T("trackcheck.ok_none", "Track-Check: alles in Ordnung.");
    const reparierbar = (c.befunde || []).some(b => b.stufe !== "grau");
    return `<div class="lib-check${marke ? " is-" + marke : ""}" id="lib-check-box">
      <div class="lib-check-title"><span class="lib-check-dot"></span><span>${titel}</span></div>
      ${(c.befunde || []).map(zeile).join("")}
      ${abgew.length ? `<div class="lib-check-hidden">${(T("trackcheck.hidden_n", "{n} Befund-Art ausgeblendet:|{n} Befund-Arten ausgeblendet:").split("|")[abgew.length === 1 ? 0 : 1] || "").replace("{n}", abgew.length)}
        ${abgew.map(b => `<div class="lib-check-row is-grau" data-key="${esc(b.key)}"><span class="lib-check-txt">${esc(rzTrackCheckZeile(b))}</span>
          <button type="button" class="lib-check-ok" data-check-show="${esc(b.key)}">${T("trackcheck.btn_show_again", "wieder anzeigen")}</button></div>`).join("")}</div>` : ""}
      <div class="lib-check-actions">
        ${reparierbar ? `<button class="btn btn-primary btn-sm" data-open="gpxinspect" id="lib-check-repair">${T("trackcheck.btn_repair", "Im Inspektor reparieren")}</button>` : ""}
        <button class="btn btn-ghost btn-sm" id="lib-check-run">${c.geprueft ? T("trackcheck.btn_recheck", "Neu prüfen") : T("trackcheck.btn_check", "Prüfen")}</button>
      </div>
    </div>`;
  }
  function bindCheckBox(it) {
    const box = $("lib-check-box");
    if (!box) return;
    const uebernehmen = (res) => {
      if (!res || !res.ok) { toast(T("trackcheck.error", "Track-Check nicht möglich: {e}").replace("{e}", (res && res.error) || "?"), "error"); return false; }
      if (res.track) Object.assign(it, res.track); else if (res.check) it.check = res.check;
      renderDetail();
      renderView();     // Kachel-Marke nachziehen
      return true;
    };
    const run = $("lib-check-run");
    if (run) run.onclick = async () => {
      run.disabled = true;
      let r; try { r = await rzWarten("library_track_check", () => api().library_track_check(it.path)); } catch (e) { r = { ok: false, error: String(e) }; }
      if (uebernehmen(r)) toast(T("trackcheck.rechecked", "Neu geprüft."), "info", 1600);
    };
    box.querySelectorAll("[data-check-ok]").forEach(b => b.onclick = async () => {
      let r; try { r = await api().library_track_check_ok(it.path, b.dataset.checkOk, true); } catch (e) { r = { ok: false, error: String(e) }; }
      uebernehmen(r);
    });
    box.querySelectorAll("[data-check-show]").forEach(b => b.onclick = async () => {
      let r; try { r = await api().library_track_check_ok(it.path, b.dataset.checkShow, false); } catch (e) { r = { ok: false, error: String(e) }; }
      uebernehmen(r);
    });
    // 16.10.2026 — Ergebnis von älteren Prüfregeln (Kern: trackcheck.REGELN_STAND): die gewählte
    // Tour einmal still neu prüfen. Sonst steht hier „Im Inspektor reparieren", und der Inspektor
    // findet mit den heutigen Regeln nichts davon. Nur diese eine Tour, nur einmal je Sitzung.
    const c = it.check || {};
    if (c.geprueft && c.veraltet && !it._checkAufgefrischt) {
      it._checkAufgefrischt = true;
      (async () => {
        let r; try { r = await api().library_track_check(it.path); } catch (_) { r = null; }   // warte-ok: still im Hintergrund, Kasten steht schon
        if (_unmounted || !r || !r.ok) return;
        if (r.track) Object.assign(it, r.track); else if (r.check) it.check = r.check;
        if (_sel === it) renderDetail();
        renderView();
      })();
    }
  }
  async function trackCheckAlleStarten(nurUngeprueft) {
    let r; try { r = await api().library_track_check_alle(!!nurUngeprueft); } catch (e) { r = { ok: false, error: String(e) }; }
    if (!r || !r.ok) { toast(T("trackcheck.error", "Track-Check nicht möglich: {e}").replace("{e}", (r && r.error) || "?"), "error"); return; }
    _checkLauf = { done: 0, total: 0, running: true };
    _checkErgebnis = "";
    if (!_unmounted) { renderHead(); _checkVerfolgen(r.lauf || 0); }
  }
  /** 26.09.2026 (Klicktest AR-10: die Zeile blieb bei „prüfe 0 von ?" und verschwand
   *  ohne Abschlussmeldung) — den gestarteten Lauf eng verfolgen, statt auf den
   *  5-s-Wächter zu warten: 35 Touren sind in gut einer Sekunde durch, der Zähler lief
   *  nie sichtbar. Außerdem las ein gerade laufender Wächter-Aufruf noch den Stand VOR
   *  dem Start (kein Ergebnis) — dann verschwand die Zeile ohne Meldung. */
  async function _checkVerfolgen(lauf) {
    _checkVerfolgt = lauf || -1;
    const bis = Date.now() + 60 * 60 * 1000;
    try {
      while (!_unmounted && Date.now() < bis) {
        let chk = null;
        try { chk = await api().library_track_check_status(); } catch (_) {}
        if (_unmounted) return;
        if (chk && lauf && chk.lauf && chk.lauf !== lauf) { _checkLauf = null; renderHead(); return; }
        if (chk && chk.running) { _checkLauf = chk; renderHead(); }
        else if (chk) {
          _checkLauf = null;
          if (chk.error) { _checkErgebnis = ""; renderHead(); toast(T("trackcheck.error", "Track-Check nicht möglich: {e}").replace("{e}", chk.error), "error"); }
          else if (chk.result) _checkFertig(chk.result);
          else renderHead();
          return;
        }
        await new Promise(r => setTimeout(r, 400));
      }
    } finally {
      _checkVerfolgt = 0;
    }
  }
  /** Ergebnis melden: Toast UND eine Zeile im Kopf, die stehen bleibt. */
  function _checkFertig(r) {
    const befund = (r.rot || 0) + (r.gelb || 0);
    const geprueft = r.n || 0, gesamt = r.total || geprueft;
    _checkErgebnis = (r.abgebrochen
      ? T("trackcheck.done_head_abgebrochen", "🩺 Track-Check abgebrochen: {n} von {total} geprüft · {b} mit Befund")
      : T("trackcheck.done_head", "🩺 Track-Check: {n} geprüft · {b} mit Befund"))
      .replace("{n}", geprueft).replace("{total}", gesamt).replace("{b}", befund);
    if (r.fehler) _checkErgebnis += " · " + T("trackcheck.done_head_fehler", "{f} nicht lesbar").replace("{f}", r.fehler);
    toast(T("trackcheck.done_toast", "Track-Check fertig: {n} Touren geprüft — {rot} rot, {gelb} gelb.")
      .replace("{n}", geprueft).replace("{rot}", r.rot || 0).replace("{gelb}", r.gelb || 0), "success", 5000);
    renderHead();
    // Marken der Kacheln nachziehen — nie mitten ins Tippen (s. watchAutoThumbs)
    const a = document.activeElement;
    const tippt = !!(a && (a.tagName === "TEXTAREA" || a.tagName === "INPUT") && body.contains(a));
    if (!tippt) reload();
  }
  // Nach dem Update EINMAL fragen (Marc: „nichts im Hintergrund, nach dem Update
  // wird gefragt, nicht nochmal, und sagen wo man es findet").
  async function trackCheckFrage() {
    let st; try { st = await api().library_track_check_stand(); } catch (_) { return; }
    // Nur fragen, solange das Archiv wirklich vor dem Nutzer steht (beim Start wird
    // es kurz gemountet und dann das letzte Modul wiederhergestellt — Echt-Test 10.09.).
    const imArchiv = (typeof activeMod === "undefined") || activeMod === "library";
    if (_unmounted || !imArchiv || !$("lib-head") || !st || !st.ok || st.gefragt || st.laeuft || !(st.ungeprueft > 0)) return;
    const merken = () => { try { api().library_track_check_gefragt(); } catch (_) {} };
    const m = openModal({
      title: T("trackcheck.frage_titel", "Track-Check: Bestand jetzt prüfen?"),
      body: `<p style="font-size:13px;line-height:1.55">${esc(T("trackcheck.frage_text", "GPS Studio kann jetzt jede Tour auf Sprünge, Lücken und andere Aufzeichnungsfehler prüfen und die Reparatur mit einem Klick anbieten. Sollen die {n} vorhandenen Touren jetzt geprüft werden? Das dauert etwa eine Minute je 1000 Touren. Es wird nur gezählt, an den Dateien ändert sich nichts.").replace("{n}", st.ungeprueft))}</p>`,
      footer: `<button class="btn" id="lib-check-frage-spaeter">${T("trackcheck.frage_spaeter", "Später")}</button>
               <button class="btn btn-primary" id="lib-check-frage-ja">${T("trackcheck.frage_ja", "Jetzt prüfen")}</button>`,
      onClose: () => { merken(); },
    });
    const ja = $("lib-check-frage-ja"), sp = $("lib-check-frage-spaeter");
    if (ja) ja.onclick = () => { m.close(); trackCheckAlleStarten(true); };
    if (sp) sp.onclick = () => { m.close(); toast(T("trackcheck.frage_spaeter_hint", "Alles klar — nicht wieder fragen. Du findest es jederzeit im Archiv links unten unter „Alle Touren prüfen“."), "info", 6000); };
  }

  // ── Ordner + Einlesen ─────────────────────────────────────────────────
  let _foldersModal = null;
  let _nameQuelle = "gpx";   // 18.12.2026 — „Tourname aus“ (gpx | datei)

  async function openFoldersModal() {
    await reloadFolders();
    try {
      const nq = await api().library_name_quelle("");   // warte-ok: nur eine Zeile aus der Datenbank
      if (nq && nq.ok) _nameQuelle = window.__rzNameQuelle = nq.quelle;
    } catch (_) {}
    _foldersModal = openModal({
      title: T("library.folders_btn", "Ordner & Einlesen"),
      body: foldersModalHtml(),
      onClose: () => { _foldersModal = null; },
    });
    bindFoldersModal();
    // Läuft schon ein Scan (aus einem früheren Besuch)? Dann Fortschritt zeigen.
    try {
      const st = await api().library_scan_status();
      if (st && st.running) {
        const btn = $("lib-scan"); if (btn) btn.disabled = true;
        const stop = $("lib-scan-stop"); if (stop) stop.hidden = false;
        pollScan();
      }
    } catch (_) {}
  }

  /** 19.10.2026 (Audit) — eigene Funktion: nach dem Einlesen wird nur die Liste neu gezeichnet (Anzahl je Ordner),
   *  Fortschritt/Ergebnis darunter bleiben stehen. Vorher stand nach „10 neu“ weiter „0“ am Ordner. */
  function ordnerListeHtml() {
    return _folders.length
      ? _folders.map(f => `
          <div class="lib-folder${f.exists ? "" : " is-missing"}" title="${esc(f.path)}">
            <span class="lib-folder-name">${esc(f.path)}</span>
            <span class="lib-folder-n">${f.n_tracks}</span>
            <button class="lib-folder-rescan" data-folder="${esc(f.path)}" title="${esc(T("library.rescan_folder", "Nur diesen Ordner neu einlesen"))}">${SI("refresh-cw", 14)}</button>
            <button class="lib-folder-x" data-folder="${esc(f.path)}" title="${esc(T("library.remove_folder", "Ordner nicht mehr beobachten"))}">${SI("x", 14)}</button>
          </div>`).join("")
      : `<div class="lib-empty-hint">${T("library.no_folders", "Noch kein Ordner. Füge den Ordner hinzu, in dem deine GPX-Dateien liegen.")}</div>`;
  }

  function foldersModalHtml() {
    const list = ordnerListeHtml();
    return `
      <div class="lib-fmodal">
        <div class="lib-folders">${list}</div>
        <div class="lib-actions" style="margin-top:10px;">
          <button class="btn btn-primary btn-sm" id="lib-add-folder">${SI("folder-plus", 14)} ${T("library.add_folder", "+ Ordner hinzufügen")}</button>
          <button class="btn btn-sm" id="lib-import-file">${SI("file-text", 14)} ${T("library.import_file", "+ Einzelne Track-Datei …")}</button>
          <button class="btn btn-ghost btn-sm" id="lib-scan">${T("library.scan", "Neu einlesen")}</button>
          <button class="btn btn-ghost btn-sm" id="lib-scan-stop" hidden>${T("library.scan_stop", "Anhalten")}</button>
        </div>
        <div id="lib-scan-info" class="lib-scan-info"></div>

        <hr class="lib-hr">
        <!-- 18.12.2026 (Nutzer-Wunsch) — Tourname aus GPX-Inhalt oder Dateiname -->
        <label class="field-label" for="lib-name-quelle">${T("library.name_quelle", "Tourname aus")}</label>
        <select id="lib-name-quelle" style="width:100%;">
          <option value="gpx"${_nameQuelle === "datei" ? "" : " selected"}>${T("library.name_quelle_gpx", "dem Namen in der GPX-Datei")}</option>
          <option value="datei"${_nameQuelle === "datei" ? " selected" : ""}>${T("library.name_quelle_datei", "dem Dateinamen")}</option>
        </select>
        <div class="lib-hint">${T("library.name_quelle_hint", "Für Touren, die du nach einem eigenen Schema umbenennst. Gilt sofort auch für Touren, die schon im Archiv sind. Namen, die du im Archiv selbst vergeben hast, bleiben.")}</div>

        <hr class="lib-hr">
        <div class="field-label">${T("library.map_thumbs", "Vorschaubilder mit Karte")}</div>
        <div class="lib-hint">${T("library.map_thumbs_hint", "Statt der reinen Linie eine echte Karte hinter jeder Tour. Jedes Bild wird einmal aus Sentinel-2-Satellitenbildern (EOX, kein Token nötig) zusammengesetzt und liegt danach lokal.")}</div>
        <div class="lib-actions" style="margin-top:8px;">
          <button class="btn btn-sm" id="lib-maps">${T("library.map_thumbs_start", "Kartenbilder holen")}</button>
          <button class="btn btn-ghost btn-sm" id="lib-maps-stop" hidden>${T("library.stop", "Anhalten")}</button>
        </div>
        <div id="lib-maps-info" class="lib-scan-info"></div>
      </div>`;
  }

  function bindFoldersModal() {
    document.querySelectorAll("#modal-body [data-folder]").forEach(btn => {
      btn.onclick = async () => {
        // 30.08.2026 (Beta-Tester: „X angeklickt, nichts passiert") — bei
        // 100k Tracks dauert das Löschen spürbar, und ein Fehler blieb
        // vorher komplett stumm. Deshalb: Knopf sperren + Ergebnis prüfen.
        btn.disabled = true; btn.textContent = "…";
        const res = await rzWarten("library_remove_folder", () => api().library_remove_folder(btn.dataset.folder, true)).catch((e) => ({ ok: false, error: String(e) }));
        await reloadFolders(); await reload();
        if (!(res && res.ok)) {
          toast(((res && res.error) || T("library.remove_folder_fail", "Ordner konnte nicht entfernt werden")), "error");
        } else if (_folders.some(f => f.path === btn.dataset.folder)) {
          toast(T("library.remove_folder_fail", "Ordner konnte nicht entfernt werden"), "error");
        }
        if (_foldersModal) { _foldersModal.update({ body: foldersModalHtml() }); bindFoldersModal(); }
      };
    });
    const add = $("lib-add-folder");
    if (add) add.onclick = addFolder;
    // 18.12.2026 — „Tourname aus“: speichern + Bestand sofort umbenennen, dann Liste neu
    const nq = $("lib-name-quelle");
    if (nq) nq.onchange = async () => {
      const wert = nq.value;
      nq.disabled = true;
      try {
        const res = await rzWarten("library_name_quelle", () => api().library_name_quelle(wert)).catch((e) => ({ ok: false, error: String(e) }));
        if (res && res.ok) {
          _nameQuelle = res.quelle;
          window.__rzNameQuelle = res.quelle;   // der Animator liest das für die Tourliste
          toast(T("library.name_quelle_ok", "{n} Touren umbenannt").replace("{n}", res.umbenannt || 0), "success", 2500);
          await reload();
        } else {
          nq.value = _nameQuelle;
          toast((res && res.error) || T("library.name_quelle_fehler", "Einstellung konnte nicht gespeichert werden"), "error");
        }
      } finally { nq.disabled = false; }
    };
    // 30.08.2026 (Marc-OK): einzelne Track-Dateien direkt ins Archiv.
    const imp = $("lib-import-file");
    if (imp) imp.onclick = () => importSingleFiles();
    const scan = $("lib-scan");
    if (scan) scan.onclick = () => startScan(false);
    // 22.08.2026 (Audit): Die Brücke library_scan_stop gab es, aber keinen Knopf —
    // ein versehentlich gestarteter 103k-Scan war nur per App-Neustart zu stoppen.
    const stopScan = $("lib-scan-stop");
    if (stopScan) stopScan.onclick = () => { stopScan.disabled = true; api().library_scan_stop(); };
    // v0.9.528 (Beta-Tester-Wunsch): nur EINEN Ordner neu einlesen — bei ihm
    // liegen 103.535 Dateien in einem Ordner und 28 neue in einem anderen.
    document.querySelectorAll(".lib-folder-rescan").forEach(btn => {
      btn.onclick = () => startScan(false, btn.dataset.folder);
    });
    const maps = $("lib-maps");
    if (maps) maps.onclick = startMapThumbs;
    const stop = $("lib-maps-stop");
    if (stop) stop.onclick = () => api().library_map_thumbs_stop();
  }

  /** 31.08.2026 (ein Beta-Tester, Mehrfachauswahl): Sammel-Aktionen leben in der
   *  rechten Detailspalte — wie beim Touren-Archiv. Eine Leiste ÜBER der
   *  Liste verschob beim ⌘-Klicken die Karten unter dem Mauszeiger. */
  function renderProjMultiPanel() {
    const d = $("lib-detail");
    if (!d) return;
    d.innerHTML = `
      <div class="lib-multi-head" style="padding:12px">
        <b>${_projMulti.size}</b> ${T("library.proj_multi_n", "Projekte ausgewählt")}
      </div>
      <div style="padding:0 12px; display:flex; flex-direction:column; gap:8px;">
        <button class="btn btn-ghost" id="lib-proj-multi-alle">${
          T("library.proj_multi_alle", "Alle sichtbaren auswählen")}</button>
        <button class="btn lib-btn-danger" id="lib-proj-multi-del">🗑 ${T("library.proj_delete_multi", "Ausgewählte löschen")}</button>
        <button class="btn btn-ghost" id="lib-proj-multi-x">${T("library.clear_sel", "Auswahl aufheben")}</button>
      </div>
      <p class="muted bib-klein" style="padding:0 12px">${T("library.proj_multi_hinweis",
        "Ausgewählt wird nur, was gerade in der Liste steht. Automatisch angelegte Arbeitsstände liegen im zugeklappten Bereich darunter — die musst du erst aufklappen.")}</p>`;
  }

  /** 30.08.2026 (Marc-OK, der Komoot-Fall eines Beta-Testers): einzelne Track-Dateien ins
   *  Archiv — kopiert in den app-verwalteten Import-Ordner (automatisch
   *  beobachtet), danach liest der normale Ein-Ordner-Scan sie ein. */
  /* 02.09.2026 (Abschnitt 6) — der Import erkennt
   * die Tour, BEVOR er kopiert. Vorher rutschte eine längst bekannte Strecke
   * stillschweigend durch und tauchte als weitere Version auf, ohne dass
   * jemand davon wusste.
   *
   * ⚠️ Bewusst NICHT `rzConfirm`: Das maskiert seinen Text (die Dateiliste
   * käme als roher HTML-Quelltext an) und hat eine feste Beschriftung für
   * „Abbrechen". Hier braucht es beides — eine Liste und zwei Knöpfe, die
   * sagen, was sie tun.
   *
   * Rückgabe: true = auch die bekannten aufnehmen, false = nur die neuen.
   */
  function importFrage(bekannt, neu) {
    return new Promise((fertig) => {
      let beantwortet = false;
      const zeilen = bekannt.map(e => {
        const nam = esc(e.tour_name || e.name);
        const was = e.art === "im_archiv"
          ? T("library.imp_im_archiv", "liegt schon im Archiv als „{tour}“").replace("{tour}", nam)
          : T("library.imp_nur_version", "ist Version {nr} von {n} der Tour „{tour}“ — nicht die neueste")
              .replace("{nr}", e.version_nr == null ? "?" : e.version_nr)
              .replace("{n}", e.versionen == null ? "?" : e.versionen)
              .replace("{tour}", nam);
        return `<li><b>${esc(e.name)}</b><br><span class="lib-hint">${was}</span></li>`;
      }).join("");
      const m = openModal({
        title: "📥 " + T("library.imp_titel", "Diese Touren kennt GPS Studio schon"),
        body: `<div class="lib-fmodal">
          <p>${bekannt.length === 1
                ? T("library.imp_text_1", "Eine der gewählten Dateien ist bereits bekannt — der Streckenverlauf stimmt genau überein.")
                : T("library.imp_text", "Von den gewählten Dateien sind {n} bereits bekannt — der Streckenverlauf stimmt genau überein.")
                    .replace("{n}", num(bekannt.length))}</p>
          <ul class="lib-imp-liste">${zeilen}</ul>
          <p class="lib-hint">${T("library.imp_hinweis", "Nimmst du sie trotzdem auf, kommen sie als weitere Datei derselben Tour dazu — eine zweite Tour entsteht nicht. Ältere Versionen kannst du im Archiv unter „Versionen“ wiederherstellen.")}</p>
          <div class="lib-actions" style="margin-top:12px;">
            <button class="btn btn-sm" id="lib-imp-nur">${
              neu === 1 ? T("library.imp_nur_neue_1", "Nur die neue aufnehmen")
              : neu ? T("library.imp_nur_neue", "Nur die {n} neuen aufnehmen").replace("{n}", num(neu))
                    : (bekannt.length === 1 ? T("library.imp_zeigen_1", "Vorhandene Tour zeigen")
                                            : T("library.imp_zeigen", "Vorhandene Touren zeigen"))}</button>
            <button class="btn btn-sm" id="lib-imp-alle">${T("library.imp_trotzdem", "Trotzdem alle aufnehmen")}</button>
          </div>
        </div>`,
        onClose: () => { if (!beantwortet) { beantwortet = true; fertig(false); } },
      });
      const ende = (wert) => {
        if (beantwortet) return;
        beantwortet = true;
        m.close();
        fertig(wert);
      };
      const nur = document.getElementById("lib-imp-nur");
      if (nur) nur.onclick = () => ende(false);
      const alle = document.getElementById("lib-imp-alle");
      if (alle) alle.onclick = () => ende(true);
    });
  }

  /** 28.09.2026 (Marc: „beim Einlesen einzelner Tracks sollte man denen gleich eine oder mehrere
   *  Sammlungen hinzufügen können") — nach der Dateiauswahl: vorhandene Sammlungen anhaken und/oder
   *  eine neue anlegen. Die gerade geöffnete Sammlung ist vorbelegt. Eingeordnet wird erst nach dem
   *  Einlesen (Sammlungen hängen an der Streckenkennung, die entsteht beim Einlesen).
   *  → {ids: [...], neu: "Name"} · {ids: [], neu: ""} = ohne Sammlung · null = Import abbrechen */
  function sammlungWahl(anzahl) {
    return new Promise((fertig) => {
      let beantwortet = false;
      const zeilen = _collections.map(c => `
        <label class="lib-imp-col"><input type="checkbox" value="${c.id}"${state.collection_id === c.id ? " checked" : ""}>
          <span>${esc(c.name)}</span> <span class="lib-hint">${num(c.n || 0)}</span></label>`).join("");
      const m = openModal({
        title: "📁 " + T("library.imp_col_titel", "In Sammlungen einordnen"),
        body: `<div class="lib-fmodal">
          <p>${anzahl === 1 ? T("library.imp_col_text_1", "Die Tour gleich einer oder mehreren Sammlungen zuordnen? Das geht auch später noch.")
                            : T("library.imp_col_text", "Die {n} Touren gleich einer oder mehreren Sammlungen zuordnen? Das geht auch später noch.").replace("{n}", num(anzahl))}</p>
          ${zeilen ? `<div class="lib-imp-cols">${zeilen}</div>` : ""}
          <label class="lib-imp-col lib-imp-col-neu">${T("library.imp_col_neu", "Neue Sammlung")}
            <input type="text" id="lib-imp-col-neu" placeholder="${esc(T("library.imp_col_neu_ph", "Name, z. B. Harz 2026"))}"></label>
          <div class="lib-actions" style="margin-top:12px;">
            <button class="btn btn-sm btn-primary" id="lib-imp-col-ok">${T("library.imp_col_ok_ohne", "Ohne Sammlung aufnehmen")}</button>
          </div>
        </div>`,
        onClose: () => { if (!beantwortet) { beantwortet = true; fertig(null); } },
      });
      const ende = (wert) => { if (beantwortet) return; beantwortet = true; m.close(); fertig(wert); };
      const wahl = () => ({
        ids: [...document.querySelectorAll(".lib-imp-cols input:checked")].map(x => parseInt(x.value, 10)).filter(Boolean),
        neu: ((document.getElementById("lib-imp-col-neu") || {}).value || "").trim(),
      });
      // 22.10.2026 (Marc: „‚Ohne Sammlung‘ ist doppelt gemoppelt“) — ein Knopf: ohne Häkchen/Namen heißt er „Ohne Sammlung
      // aufnehmen“, sonst „Aufnehmen“. Das × bricht den Import ab.
      const ok = document.getElementById("lib-imp-col-ok");
      const knopf = () => { const w = wahl(); ok.textContent = (w.ids.length || w.neu) ? T("library.imp_col_ok", "Aufnehmen") : T("library.imp_col_ok_ohne", "Ohne Sammlung aufnehmen"); };
      document.querySelectorAll(".lib-imp-cols input").forEach(x => x.addEventListener("change", knopf));
      ok.onclick = () => ende(wahl());
      const feld = document.getElementById("lib-imp-col-neu");
      if (feld) { feld.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); ende(wahl()); } }); feld.addEventListener("input", knopf); }
      knopf();
    });
  }

  /** Nach dem Einlesen: die importierten (und schon bekannten) Touren in die gewählten Sammlungen. */
  async function sammlungenZuordnen(wahl, pfade) {
    if (!wahl || !(pfade || []).length || (!wahl.ids.length && !wahl.neu)) return;
    applog && applog("info", `[Archiv] Import: Sammlungen ${JSON.stringify(wahl)} für ${pfade.length} Datei(en)`);
    const namen = [];
    try {
      for (const cid of wahl.ids) {
        const r = await api().library_collection_add(cid, pfade);   // warte-ok: kurzer DB-Eintrag je Sammlung
        applog && applog("info", `[Archiv] Import: Sammlung ${cid} + ${r && r.added} Tour(en)${r && r.error ? " — " + r.error : ""}`);
        const c = _collections.find(x => x.id === cid);
        if (r && r.ok && c) namen.push(c.name);
      }
      if (wahl.neu) {
        const r = await api().library_collection_create(wahl.neu, pfade);   // warte-ok: kurzer DB-Eintrag
        if (r && r.ok) namen.push(wahl.neu);
        else if (r && r.error) toast(r.error, "error");
      }
    } catch (e) { applog && applog("warn", "[Archiv] Import: Sammlungen: " + e); }
    await reloadCollections();
    if (namen.length) toast(T("library.imp_col_done", "In Sammlung eingeordnet: {namen}").replace("{namen}", "„" + namen.join("“, „") + "“"), "success", 5000);
  }

  async function importSingleFiles(paths) {
    let liste = paths || null;
    if (!liste) {
      const w = await api().library_dateien_waehlen(); // warte-ok: Systemdialog
      if (!w || w.cancelled) return;
      if (!w.ok) { toast(w.error || T("library.import_fail", "Import fehlgeschlagen"), "error"); return; }
      liste = w.paths;
    }
    // 28.09.2026 — Sammlungen gleich beim Einlesen (Abbrechen = gar nicht importieren)
    const _colWahl = await sammlungWahl((liste || []).length);
    if (_colWahl === null) return;
    let geoJeDatei = {};
    try {
      const pr = await rzWarten("library_import_pruefen", () => api().library_import_pruefen(liste));
      if (pr && pr.ok) for (const e of (pr.dateien || [])) if (e.geo_hash) geoJeDatei[e.pfad] = e.geo_hash;
      if (pr && pr.ok && pr.bekannt) {
        const bekannt = pr.dateien.filter(e => e.art !== "neu");
        const neue = pr.dateien.filter(e => e.art === "neu").map(e => e.pfad);
        if (!await importFrage(bekannt, neue.length)) {
          if (!neue.length) {
            // 14.09.2026 (Marc): nichts Neues → die vorhandene Tour zeigen statt nur „schon da"
            _importZeigen = { geo: [...new Set(bekannt.map(e => e.geo_hash).filter(Boolean))], pfade: bekannt.map(e => e.tour_pfad).filter(Boolean), sammlungen: _colWahl };
            await importErgebnisZeigen();
            return;
          }
          liste = neue;
        }
      }
    } catch (e) {
      applog && applog("warn", "[Archiv] Import-Prüfung: " + e);
    }
    const res = await rzWarten("library_import_files", () => api().library_import_files(liste));
    if (!res || res.cancelled) return;
    if (!res.ok) { toast(res.error || T("library.import_fail", "Import fehlgeschlagen"), "error"); return; }
    // 25.09.2026 (Klicktest FE-03): Was kein Track ist, klar benennen — statt es als
    // „schon da“ mitzuzählen. Ohne Track-Inhalt (.txt/.json) landet die Datei in der
    // Liste nicht lesbarer Dateien; eine fremde Endung wird gar nicht übernommen.
    const _keinTrack = res.kein_track || [], _abgelehnt = res.abgelehnt || [];
    if (_abgelehnt.length) toast(T("library.import_abgelehnt", "„{name}“ ist keine Track-Datei — nicht übernommen.")
      .replace("{name}", _abgelehnt.join("“, „")), "warn");
    // 21.10.2026 — Datei ließ sich nicht kopieren (Windows): benennen statt den ganzen Import scheitern zu lassen
    { const nk = res.nicht_kopiert || [];
      if (nk.length) toast(T("library.import_nicht_kopiert", "„{name}“ ließ sich nicht übernehmen: {grund}")
        .replace("{name}", nk.map(x => x.name).join("“, „")).replace("{grund}", (nk[0] && nk[0].grund) || "?"), "error", 9000); }
    if (_keinTrack.length) toast(T("library.import_kein_track", "„{name}“ enthält keinen Track — steht jetzt in der Liste der nicht lesbaren Dateien.")
      .replace("{name}", _keinTrack.join("“, „")), "warn");
    if (!res.kopiert && !res.uebersprungen) {
      if (!_abgelehnt.length && !_keinTrack.length && !(res.nicht_kopiert || []).length) toast(T("library.import_none", "Keine Track-Dateien erkannt"), "warn");
      return;
    }
    // 14.09.2026 (Marc: „ich erwarte, dass ich im Archiv lande, wo die Tour vorausgewählt
    // ist"): merken, was gezeigt werden soll — die neuen UND die schon bekannten Dateien.
    _importZeigen = { geo: [...new Set(liste.map(pf => geoJeDatei[pf]).filter(Boolean))], pfade: (res.pfade || []).slice(),
                      gemeldet: _keinTrack.slice(), sammlungen: _colWahl };   // 26.09.2026 (FE-01) — schon beim Import gemeldet
    const _nNeu = Math.max(0, res.kopiert - _keinTrack.length);   // 25.09.2026 — ohne die Nicht-Tracks
    if (_nNeu || res.uebersprungen) toast(T("library.import_done", "Dateien importiert — Einlesen läuft")
      + ` (${_nNeu}${res.uebersprungen ? " · " + res.uebersprungen + " " + T("library.import_skip", "schon da") : ""})`);
    await reloadFolders();
    if (_foldersModal) { try { _foldersModal.close(); } catch (_) {} _foldersModal = null; }
    // 22.10.2026 (Nutzer-Log: Tour nach dem Import nicht im Archiv) — „schon im Import-Ordner“ heißt nicht „im Archiv“:
    // scheiterte das Einlesen beim ersten Versuch (z. B. Datenbank belegt), lag die Datei danach im Ordner, aber nie im
    // Archiv, und jeder weitere Import sprang direkt zum Zeigen. Darum immer diesen einen Ordner einlesen lassen — für
    // schon Bekanntes kostet das nur einen kurzen Blick.
    startScan(false, res.folder);
  }

  window.rzArchivImportieren = importSingleFiles;   // 28.09.2026 — auch für den Prüfstand (test_import_sammlungen.py)
  let _importZeigen = null;
  /** 25.09.2026 (Klicktest FE-01/FE-03): konkreter Grund je nicht lesbarer Datei
   *  (Code aus core/library.fehler_grund) statt nur der allgemeinen Gruppen-Erklärung. */
  function _fehlerGrund(code) {
    if (code === "keine_punkte") return T("library.err_grund_keine_punkte", "Enthält keine Trackpunkte.");
    if (code === "kein_track") return T("library.err_grund_kein_track", "Enthält keinen Track — kein GPS-Format erkannt.");
    return "";
  }
  /** Nach einem Import: Touren-Archiv → Alle Touren, Filter weg, das Importierte oben und
   *  ausgewählt, rechts im Detail offen (bei mehreren Dateien alle markiert). */
  async function importErgebnisZeigen() {
    const z = _importZeigen; _importZeigen = null;
    if (!z || _unmounted) return;
    if (z.sammlungen) await sammlungenZuordnen(z.sammlungen, z.pfade);   // 28.09.2026 — jetzt sind die Touren eingelesen
    if (_unmounted) return;
    if (_foldersModal) { try { _foldersModal.close(); } catch (_) {} _foldersModal = null; }
    if (_fotoView) fotoViewSetzen(false);
    if (_projView || _vorlView) projViewSetzen(false);
    scope = "all"; store.set("scope", "all");
    state.collection_id = 0; store.set("collection_id", "0");
    filterZuruecksetzen();
    if (view === "stats" || view === "map") { view = "cards"; store.set("view", view); }
    _zuerstGeo = z.geo.length ? z.geo : null;
    _multi.clear(); _sel = null; store.set("sel", "");
    try { renderCollections(); renderScopes(); } catch (_) {}
    await reload();   // _zuerstGeo bleibt — auch nachladen() braucht dieselbe Reihenfolge
    if (_unmounted) return;
    // 26.09.2026 (Klicktest FE-01: „leer.gpx" — GPX ohne Trackpunkte) — die Endung sagt
    // „Track", erst das Einlesen merkt, dass nichts drin ist. Die Oberfläche meldete nur
    // „Dateien importiert — Einlesen läuft (1)" und loggte „neue Tour nicht gefunden".
    // Jetzt: nach dem Einlesen nachsehen, welche importierten Dateien in der Liste nicht
    // lesbarer Dateien stehen, und sie mit Grund melden — wie „kein-gpx.txt" beim Import.
    let fehlerhaft = [];
    if ((z.pfade || []).length) {
      try { const r = await api().library_fehler_fuer(z.pfade); fehlerhaft = (r && r.ok && r.items) || []; }   // warte-ok: kurze Leseabfrage je importierter Datei, nach dem Einlesen im Hintergrund
      catch (e) { applog && applog("warn", "[Archiv] Import: Fehlerliste nicht lesbar: " + e); }
      if (_unmounted) return;
    }
    const gemeldet = new Set(z.gemeldet || []);
    const zuMelden = fehlerhaft.filter(x => !gemeldet.has(x.name));
    for (const art of ["keine_punkte", "kein_track", ""]) {
      const namen = zuMelden.filter(x => (x.grund === art) || (!art && x.grund !== "keine_punkte" && x.grund !== "kein_track")).map(x => x.name);
      if (!namen.length) continue;
      const vorlage = art === "keine_punkte" ? T("library.import_keine_punkte", "„{name}“ enthält keine Trackpunkte — steht jetzt in der Liste der nicht lesbaren Dateien.")
        : art === "kein_track" ? T("library.import_kein_track", "„{name}“ enthält keinen Track — steht jetzt in der Liste der nicht lesbaren Dateien.")
        : T("library.import_nicht_lesbar", "„{name}“ ist nicht lesbar — steht jetzt in der Liste der nicht lesbaren Dateien.");
      toast(vorlage.replace("{name}", namen.join("“, „")), "warn", 6000);
    }
    const fehlPfade = new Set(fehlerhaft.map(x => x.path));
    const geo = new Set(z.geo), pfade = new Set(z.pfade);
    const neu = _items.filter(it => geo.has(it.geo_hash) || pfade.has(it.path));
    if (!neu.length) {
      // Nur warnen, wenn wirklich eine Tour erwartet wurde (nicht alles in der Fehlerliste).
      const erwartet = z.geo.length || (z.pfade || []).some(pf => !fehlPfade.has(pf));
      if (erwartet) applog && applog("warn", "[Archiv] Import: neue Tour nicht in der Liste gefunden (" + z.geo.join(",") + ")");
      else applog && applog("info", `[Archiv] Import: ${fehlerhaft.length} Datei(en) nicht lesbar, keine neue Tour`);
      return;
    }
    if (neu.length > 1) neu.forEach(it => _multi.add(it.path));
    const g = $("lib-grid"), l = $("lib-list");
    if (g) g.scrollTop = 0;
    if (l) l.scrollTop = 0;
    select(neu[0]);
    if (neu.length > 1) { renderView(); renderDetail(); }
    applog && applog("info", `[Archiv] Import gezeigt: ${neu.length} Tour(en)`);
  }

  async function addFolder() {
    const res = await api().library_add_folder(""); // warte-ok: Systemdialog
    if (res.cancelled) return;
    if (!res.ok) { toast(res.error || T("library.add_folder_fehler", "Ordner konnte nicht hinzugefügt werden"), "error"); return; }
    await reloadFolders();
    if (_foldersModal) { _foldersModal.update({ body: foldersModalHtml() }); bindFoldersModal(); }
    else await openFoldersModal();
    // 22.08.2026 (Audit): nur den NEUEN Ordner einlesen — vorher lief der
    // Voll-Scan über alle (beim Tester: 103k Dateien für 28 neue).
    startScan(false, res.path || res.folder || "");
  }

  async function startScan(force, folder) {
    const res = await api().library_scan_start(!!force, folder || "");
    if (!res.ok) {
      toast(res.error || T("library.scan_laeuft", "Einlesen läuft bereits"), "warn");
      if (_importZeigen) await importErgebnisZeigen();   // wenigstens zeigen, was schon da ist
      return;
    }
    const btn = $("lib-scan");
    if (btn) btn.disabled = true;
    const stop = $("lib-scan-stop");
    if (stop) { stop.hidden = false; stop.disabled = false; }
    pollScan();
  }

  function pollScan() {
    clearTimeout(_scanTimer);
    _scanTimer = setTimeout(async () => {
      if (_unmounted) return;
      const st = await api().library_scan_status();
      const info = $("lib-scan-info");
      if (st.running) {
        if (info) {
          if (st.phase === "zaehlen") {
            // 22.08.2026: Zähl-Phase sichtbar machen (stand vorher minutenlang „0 / ?")
            info.innerHTML = `<div class="lib-progress"><i style="width:0%"></i></div>
              <div class="lib-progress-txt">${T("library.scan_zaehlt", "Dateien werden gezählt …")} ${num(st.gefunden || 0)}</div>`;
          } else {
            const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
            info.innerHTML = `<div class="lib-progress"><i style="width:${pct}%"></i></div>
              <div class="lib-progress-txt">${st.done || 0} / ${st.total || "?"} · ${esc(st.current || "")}</div>`;
          }
        }
        pollScan();
      } else {
        const btn = $("lib-scan");
        if (btn) btn.disabled = false;
        const stop = $("lib-scan-stop");
        if (stop) stop.hidden = true;
        const r = st.result || st;
        if (info) {
          if (st.error) info.innerHTML = `<div class="lib-warn">${esc(st.error)}</div>`;
          else if (r && r.added != null) {
            info.innerHTML = `<div class="lib-scan-done">${T("library.scan_done", "Fertig")}: ` +
              `${r.added} ${T("library.new", "neu")} · ${r.updated} ${T("library.updated", "aktualisiert")}` +
              `${r.failed ? ` · ${r.failed} ${T("library.failed", "fehlerhaft")}` : ""}</div>`;
          } else info.innerHTML = "";
        }
        await reloadFolders();
        // 19.10.2026 (Audit) — offener Dialog: Anzahl je Ordner nachziehen (Knöpfe neu binden)
        const liste = document.querySelector("#modal-body .lib-folders");
        if (_foldersModal && liste) { liste.innerHTML = ordnerListeHtml(); bindFoldersModal(); }
        if (_importZeigen) await importErgebnisZeigen();
        else await reload();
      }
    }, 400);
  }

  async function startMapThumbs() {
    const res = await api().library_map_thumbs_start();
    if (!res.ok) {
      const info = $("lib-maps-info");
      if (info) info.innerHTML = `<div class="lib-warn">${res.error === "no_token"
        ? T("library.map_thumbs_no_token", "Kartenbilder konnten nicht geladen werden (Internet?).")
        : esc(res.error || "")}</div>`;
      return;
    }
    const b = $("lib-maps"); if (b) b.disabled = true;
    const s = $("lib-maps-stop"); if (s) s.hidden = false;
    pollMapThumbs();
  }

  function pollMapThumbs() {
    clearTimeout(_mapsTimer);
    _mapsTimer = setTimeout(async () => {
      if (_unmounted) return;
      const st = await api().library_map_thumbs_status();
      const info = $("lib-maps-info");
      if (st.running) {
        if (info) {
          const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
          info.innerHTML = `<div class="lib-progress"><i style="width:${pct}%"></i></div>
            <div class="lib-progress-txt">${st.done || 0} / ${st.total || "?"} · ${esc(st.current || "")}</div>`;
        }
        pollMapThumbs();
      } else {
        const b = $("lib-maps"); if (b) b.disabled = false;
        const s = $("lib-maps-stop"); if (s) s.hidden = true;
        if (info) {
          const r = st.result || st;
          info.innerHTML = st.error
            ? `<div class="lib-warn">${esc(st.error)}</div>`
            : `<div class="lib-scan-done">${T("library.map_thumbs_done2", "Kartenbilder geladen:")} ${r.ok || 0}` +
              `${st.pending ? ` · ${st.pending} ${T("library.map_thumbs_left", "offen")}` : ""}</div>`;
        }
        await reload();
      }
    }, 500);
  }

  // ── Listen für Fehler + Doppelte ──────────────────────────────────────

  /* Dateien, aus denen keine Tour wurde.
   *
   * Zwei Dinge waren hier falsch (Beta-Tester, 61 FIT-Dateien):
   *   1. Alles hieß „nicht lesbar" — dabei waren es Hallen-Einheiten ohne GPS.
   *      Die Uhr schreibt für Rolle, Kraftraum und Bahnschwimmen ebenfalls eine
   *      FIT-Datei, nur eben ohne Koordinaten. Nichts daran ist kaputt.
   *   2. Man kam aus der Liste nicht wieder heraus: „man kann sie aber nicht
   *      löschen". Jetzt gibt es „Aus der Liste nehmen" — die Datei bleibt
   *      liegen, nur die Meldung verschwindet, und zwar dauerhaft.
   */
  async function showErrors(zeigeWeg) {
    // ⚠️ Erst zählen, dann laden. Ein Nutzer hatte 98692 Fehler-Zeilen; die
    // wurden vorher ALLE geholt und zu ebenso vielen Zeilen mit
    // Auswahlkästchen aufgebaut — die App fror ein („man kann das Programm auch
    // nicht mehr bedienen. Nach einer Zeit öffnet sich doch ein Fenster").
    // Jetzt kommt die Gesamtzahl aus einer Zählabfrage und die Liste gedeckelt.
    const zahlen = await api().library_errors_count(!!zeigeWeg);
    const res = await api().library_errors(!!zeigeWeg);
    /** Nur der Ordner, in dem die Datei liegt — der Dateiname steht darüber. */
    const _ordnerVon = (pfad) => {
      const teile = String(pfad || "").split(/[\\/]/);
      teile.pop();
      return teile.slice(-2).join("/") || String(pfad || "");
    };
    const items = (res && res.items) || [];
    const ohne = items.filter(i => i.error_kind === "no_points");
    // 10.09.2026 — Track-Check `xml_broken`: beschädigt, aber reparierbar (eigene Gruppe mit Knopf)
    const reparierbar = items.filter(i => i.error_kind === "broken_repairable");
    const kaputt = items.filter(i => i.error_kind !== "no_points" && i.error_kind !== "broken_repairable");
    const gesamt = (zahlen && zahlen.gesamt) || items.length;
    const gekuerzt = gesamt > items.length;

    // 02.09.2026 (Beta-Tester: „es wäre schön, wenn man die Datei vor
    // dem Löschen ansehen kann, zum Beispiel zeigen im Finder. Erspart langes
    // Suchen."): Der Dateiname allein sagt nicht, WO die Datei liegt — bei
    // gleichnamigen Exporten aus mehreren Ordnern hilft er gar nicht. Jetzt
    // steht der Ordner darunter, und ein Knopf zeigt die Datei im Finder
    // (Windows: Explorer), ohne sie anzufassen.
    const zeile = (i) => `
      <div class="lib-err-zeile">
        <label class="lib-dupe-item lib-dupe-pick">
          <input type="checkbox" class="lib-err-cb" data-path="${esc(i.path)}">
          <span class="lib-dupe-name">${esc(i.filename)}
            ${i.grund ? `<span class="lib-err-ordner">${esc(_fehlerGrund(i.grund))}</span>` : ""}
            <span class="lib-err-ordner">${esc(_ordnerVon(i.path))}</span></span>
          ${i.hidden ? `<span class="lib-dupe-keep">${T("library.err_dismissed", "weggeräumt")}</span>` : ""}
        </label>
        <button class="btn btn-ghost btn-sm lib-err-zeigen" data-zeigen="${esc(i.path)}"
                title="${T("library.err_reveal_tip", "Die Datei im Finder zeigen — sie wird nicht verändert")}">📁</button>
        ${i.error_kind === "broken_repairable" ? `<button class="btn btn-primary btn-sm" data-reparieren="${esc(i.path)}">${T("library.err_repair_btn", "🩹 Reparieren")}</button>` : ""}
      </div>`;
    const gruppe = (titel, hinweis, liste) => !liste.length ? "" : `
      <div class="lib-dupe-group">
        <div class="lib-dupe-head">${liste.length} · ${titel}</div>
        <p class="lib-dupe-intro">${hinweis}</p>
        ${liste.map(zeile).join("")}
      </div>`;

    openModal({
      title: (kaputt.length || reparierbar.length)
        ? T("library.unreadable", "Datei(en) nicht lesbar")
        : T("library.no_track_n", "Datei(en) ohne Strecke"),
      body: `<div class="lib-dupes">${items.length ? `
        <div class="lib-err-kopf">
          <p class="lib-dupe-intro"><b>${num(gesamt)}</b> ${
            gesamt === 1
              ? T("library.err_total_one", "Datei konnte nicht als Tour gelesen werden.")
              : T("library.err_total", "Dateien konnten nicht als Tour gelesen werden.")}
            ${gekuerzt ? `<br><span class="lib-err-gekuerzt">${
              T("library.err_shown", "Angezeigt sind die ersten {n} — bei dieser Menge hilft Anhaken nicht weiter, dafür sind die Knöpfe unten da.")
                .replace("{n}", num(items.length))}</span>` : ""}
          </p>
          <p class="lib-dupe-intro">${T("library.err_counts_note",
            "Diese Dateien zählen <b>nicht</b> in Kilometer, Zeit oder Fortbewegung — sie liefern ja keine Strecke. Für die Auswertungen ändert sich also nichts, wenn du sie wegräumst.")}</p>
          ${(zahlen && zahlen.ohne_strecke) ? `
            <button class="btn btn-sm" id="lib-err-all-nogps">
              ${zahlen.ohne_strecke === 1
                ? T("library.err_dismiss_one_nogps", "Die Datei ohne Strecke aus der Liste nehmen")
                : T("library.err_dismiss_all_nogps", "Alle {n} ohne Strecke aus der Liste nehmen")
                  .replace("{n}", num(zahlen.ohne_strecke))}</button>` : ""}
          ${(zahlen && zahlen.kaputt) ? `
            <button class="btn btn-sm" id="lib-err-all-broken">
              ${zahlen.kaputt === 1
                ? T("library.err_dismiss_one_broken", "Die nicht lesbare Datei aus der Liste nehmen")
                : T("library.err_dismiss_all_broken", "Alle {n} nicht lesbaren aus der Liste nehmen")
                  .replace("{n}", num(zahlen.kaputt))}</button>` : ""}
        </div>
        ${gruppe(T("library.err_no_track", "ohne Streckendaten"),
                 T("library.err_no_track_hint",
                   "Diese Dateien sind in Ordnung — sie enthalten nur keine Koordinaten. "
                   + "Typisch für Aufzeichnungen ohne GPS: Rolle, Kraftraum, Bahnschwimmen. "
                   + "Eine Tour lässt sich daraus nicht bauen."),
                 ohne)}
        ${gruppe(T("library.err_repairable", "beschädigt, reparierbar"),
                 T("library.err_repairable_hint",
                   "Diese Dateien sind kaputt, aber die Punkte sind noch da — abgeschnittene Übertragung, ein „&“ im Namen, fehlende Kopfzeile. „Reparieren“ legt eine heile Fassung als Tour ins Archiv; deine Datei bleibt, wie sie ist."),
                 reparierbar)}
        ${gruppe(T("library.err_broken", "nicht lesbar"),
                 T("library.err_broken_hint",
                   "Diese Dateien konnten nicht gelesen werden — abgebrochene Übertragung, "
                   + "unbekanntes Format oder beschädigt."),
                 kaputt)}
        <div class="lib-dupe-actions">
          <button class="btn btn-ghost btn-sm" id="lib-err-all" type="button">
            ${T("library.err_all", "Alle auswählen")}</button>
          <button class="btn btn-primary" id="lib-err-go" type="button" disabled>
            ${zeigeWeg ? T("library.err_restore", "Wieder anzeigen")
                       : T("library.err_dismiss", "Aus der Liste nehmen")}
            <span id="lib-err-n"></span>
          </button>
          <span id="lib-err-status" class="lib-dupe-status"></span>
        </div>
        <p class="lib-dupe-intro">${zeigeWeg
          ? T("library.err_restore_hint", "Weggeräumte Meldungen kommen wieder zum Vorschein.")
          : T("library.err_dismiss_hint",
              "Es wird nichts gelöscht — weder die Datei noch der Eintrag. Nur die Meldung "
              + "verschwindet, auch nach dem nächsten Einlesen.")}</p>
        <label class="lib-dupe-pick" style="margin-top:10px">
          <input type="checkbox" id="lib-err-showall" ${zeigeWeg ? "checked" : ""}>
          <span>${T("library.err_show_dismissed", "Auch weggeräumte zeigen")}</span>
        </label>`
        : `<p>${T("library.no_errors", "Alle Dateien konnten gelesen werden.")}</p>`}</div>`,
    });

    if (!items.length) return;

    // Reparieren (Track-Check `xml_broken`): heile Fassung als Tour, Datei bleibt.
    document.querySelectorAll("[data-reparieren]").forEach(b => {
      b.onclick = async (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        b.disabled = true;
        let r; try { r = await rzWarten("library_repair_file", () => api().library_repair_file(b.dataset.reparieren)); } catch (e) { r = { ok: false, error: String(e) }; }
        if (r && r.ok) {
          const name = String(b.dataset.reparieren || "").split(/[\\/]/).pop();
          toast(T("library.err_repaired", "Repariert: {name} liegt jetzt als Tour im Archiv ({n} Punkte).").replace("{name}", name).replace("{n}", r.n_points || 0), "success", 5000);
          applog("info", `[Archiv] repariert: ${name} → ${(r.geo_hash || "").slice(0, 12)} (${(r.schritte || []).join(",")})`);
          await reload(); await reloadStats();
          openModal({}).close();
          showErrors(zeigeWeg);
        } else {
          b.disabled = false;
          toast(T("library.err_repair_failed", "Reparatur nicht möglich: {e}").replace("{e}", (r && r.error) || "?"), "error", 5000);
        }
      };
    });
    // Die Datei im Finder zeigen, bevor man über sie entscheidet.
    document.querySelectorAll("[data-zeigen]").forEach(b => {
      b.onclick = (ev) => {
        ev.preventDefault(); ev.stopPropagation();   // nicht das Kästchen umschalten
        api().library_reveal(b.dataset.zeigen);
      };
    });

    const boxen = () => Array.from(document.querySelectorAll(".lib-err-cb"));
    const zaehlen = () => {
      const n = boxen().filter(b => b.checked).length;
      const el = document.getElementById("lib-err-n");
      const btn = document.getElementById("lib-err-go");
      if (el) el.textContent = n ? `(${n})` : "";
      if (btn) btn.disabled = n === 0;
    };
    boxen().forEach(b => b.addEventListener("change", zaehlen));
    zaehlen();

    // „Alle wegräumen" — ohne den Umweg über 99000 Kästchen.
    const sammelWeg = async (art, knopf) => {
      if (!knopf) return;
      knopf.onclick = async () => {
        knopf.disabled = true;
        const r = await rzWarten("library_dismiss_all_errors", () => api().library_dismiss_all_errors(art)).catch((e) => ({ ok: false, error: String(e) }));
        if (r && r.ok) {
          applog("info", `[Archiv] ${r.n} Fehler-Meldungen weggeräumt (${art || "alle"})`);
          await reload();
          // ⚠️ Erst den offenen Dialog schließen. `showErrors` ruft `openModal`
          // mit Inhalt — und das LEGT einen Dialog auf den vorhandenen, statt
          // ihn zu ersetzen. Ohne das Schließen stünde der Nutzer nach dem
          // Wegräumen vor zwei gestapelten Fenstern und müsste zweimal
          // schließen, wobei das untere den veralteten Stand zeigte.
          openModal({}).close();
          showErrors(zeigeWeg);
        } else {
          knopf.disabled = false;
          if (r && r.error) toast(r.error, "error");
        }
      };
    };
    await sammelWeg("no_points", document.getElementById("lib-err-all-nogps"));
    await sammelWeg("broken", document.getElementById("lib-err-all-broken"));

    const alle = document.getElementById("lib-err-all");
    if (alle) alle.onclick = () => {
      const an = boxen().some(b => !b.checked);
      boxen().forEach(b => { b.checked = an; });
      zaehlen();
    };

    const showall = document.getElementById("lib-err-showall");
    if (showall) showall.onchange = () => showErrors(showall.checked);

    const go = document.getElementById("lib-err-go");
    if (go) go.onclick = async () => {
      const pfade = boxen().filter(b => b.checked).map(b => b.dataset.path);
      if (!pfade.length) return;
      go.disabled = true;
      const r = await api().library_dismiss_errors(pfade, !zeigeWeg).catch(() => null);   // 30.11.2026 — Knopf blieb sonst gesperrt
      const status = document.getElementById("lib-err-status");
      if (r && r.ok) {
        await reload();
        showErrors(zeigeWeg);
      } else {
        if (status) status.textContent = (r && r.error) || T("library.err_failed", "hat nicht geklappt");
        go.disabled = false;   // 30.11.2026 — auch ohne Statuszeile wieder freigeben
      }
    };
  }

  // Doppelte finden UND gleich wegräumen (Wunsch Beta-Tester: „Doppelte finden
  // ist schön, gleich löschen noch schöner"). Bewusst mit Auswahl statt einem
  // „alle weg"-Knopf: welche der drei gleichen Dateien bleiben soll, weiß nur
  // der Nutzer. Vorbelegt ist die **erste** jeder Gruppe zum Behalten — das ist
  // die zuerst eingelesene. Und es geht in den **Papierkorb**, nicht ins Nichts.
  async function showDuplicates() {
    // v0.9.522 — vorher der einzige Knopf im Archiv OHNE Warte-Zustand:
    // Bei vielen Touren vergehen hier Sekunden, und nichts zeigte das an.
    const frei = knopfBeschaeftigt("lib-dupes", "library.dupes_working", "Suche Doppelte …");
    if (!frei) return;
    await malPause();
    let res;
    try { res = await rzWarten("library_duplicates", () => api().library_duplicates()); }
    finally { frei(); }
    const groups = (res && res.groups) || [];
    if (!groups.length) {
      openModal({ title: T("library.duplicates", "Doppelte finden"),
        body: `<p>${T("library.no_duplicates", "Keine doppelten Touren gefunden.")}</p>` });
      return;
    }
    const zeile = (i, gi, ii) => `
      <label class="lib-dupe-item lib-dupe-pick">
        <input type="checkbox" class="lib-dupe-cb" data-path="${esc(i.path)}"
               ${ii === 0 ? "" : "checked"}>
        <span class="lib-dupe-name">${esc(i.filename)}</span>
        ${ii === 0 ? `<span class="lib-dupe-keep">${T("library.dupe_first", "älteste Datei")}</span>` : ""}
      </label>`;
    openModal({
      title: T("library.duplicates", "Doppelte finden"),
      body: `<div class="lib-dupes">
        <p class="lib-dupe-intro">${T("library.dupe_intro2",
          "Diese Touren liegen mehrfach auf deiner Platte. Für GPS Studio ist das kein Problem — es ist jeweils EINE Tour, das Archiv schreibt nur \u201E2\u00D7 Dateien\u201C daran. Wegräumen lohnt sich also nur, wenn du Platz sparen willst.")}</p>
        <p class="lib-dupe-intro">${T("library.dupe_intro3",
          "Angehakte Dateien wandern in den Papierkorb deines Systems — es sind DEINE Dateien, GPS Studio löscht nichts endgültig. Die Tour bleibt in jedem Fall: Die Bibliothek hat ihre eigene Kopie.")}</p>
        ${groups.map((g, gi) => `<div class="lib-dupe-group">
            <div class="lib-dupe-head">${g.n} ${T("library.same_route", "Dateien mit identischem Verlauf")}</div>
            ${g.items.map((i, ii) => zeile(i, gi, ii)).join("")}</div>`).join("")}
        <div class="lib-dupe-actions">
          <button class="btn btn-danger" id="lib-dupe-go" type="button">
            ${T("library.dupe_trash", "Angehakte in den Papierkorb")}
            <span id="lib-dupe-n"></span>
          </button>
          <span id="lib-dupe-status" class="lib-dupe-status"></span>
        </div>
      </div>`,
    });

    const boxen = () => Array.from(document.querySelectorAll(".lib-dupe-cb"));
    const zaehlen = () => {
      const n = boxen().filter(b => b.checked).length;
      const el = document.getElementById("lib-dupe-n");
      const btn = document.getElementById("lib-dupe-go");
      if (el) el.textContent = n ? `(${n})` : "";
      if (btn) btn.disabled = n === 0;
    };
    boxen().forEach(b => b.addEventListener("change", zaehlen));
    zaehlen();

    const go = document.getElementById("lib-dupe-go");
    if (go) go.onclick = async () => {
      const pfade = boxen().filter(b => b.checked).map(b => b.dataset.path);
      if (!pfade.length) return;
      go.disabled = true;
      const status = document.getElementById("lib-dupe-status");
      let weg = 0, fehler = 0;
      const sid = "lib-dupe-trash-" + Date.now();
      rzStatus.start(sid, { titel: T("library.trash_laeuft_titel", "Touren werden entfernt"),
                            text: T("library.trash_laeuft_text", "Dateien wandern in den Papierkorb, das Archiv wird aktualisiert"),
                            gesamt: pfade.length });
      try {
        for (const pfad of pfade) {
          if (status) status.textContent = `${weg + fehler + 1} / ${pfade.length}`;
          try {
            const r = await api().library_trash(pfad); // warte-ok: eigener Fortschritt (rzStatus)
            if (r && r.ok) { weg++; } else { fehler++; }
          } catch (_) { fehler++; }
          rzStatus.schritt(sid, { n: weg + fehler, text: T("library.trash_laeuft_text", "Dateien wandern in den Papierkorb, das Archiv wird aktualisiert") });
        }
      } finally { rzStatus.ende(sid); }
      if (status) {
        status.textContent = fehler
          ? T("library.dupe_done_err", "{n} weggeräumt, {f} nicht")
              .replace("{n}", weg).replace("{f}", fehler)
          : T("library.dupe_done", "{n} in den Papierkorb gelegt").replace("{n}", weg);
      }
      applog("info", `[Archiv] Doppelte weggeräumt: ${weg} ok, ${fehler} Fehler`);
      reload();
    };
  }

  // ── Ereignisse ────────────────────────────────────────────────────────
  { const np = document.getElementById("lib-proj-new");
    if (np) np.onclick = () => {
      const m = openModal({
        title: "🆕 " + T("library.proj_new", "Neues Projekt"),
        body: `<p class="lib-hint">${T("library.proj_new_hint", "Startet leer — Touren kannst du später mit ➕ hinzufügen oder es gleich ohne Tour öffnen (Reiseroute, Kartenflug).")}</p>
               <input type="text" id="lib-proj-newname" class="lib-input" value="${esc(T("topbar.project.new_empty_default", "Neues Projekt"))}">`,
        footer: `<button class="btn" id="lib-pn-ab">${T("common.cancel", "Abbrechen")}</button>
                 <button class="btn" id="lib-pn-ohne-gps" title="${esc(T("etappe.ohne_gps_tip2", "Ohne Aufzeichnung: eine Strecke animieren (Anreise, Flug, Fähre) oder frei mit der Kamera fliegen (Kartenflug)."))}">🗺 ${T("etappe.ohne_gps", "Kartenanimation ohne GPS")}</button>
                 <button class="btn btn-primary" id="lib-pn-ok">OK</button>`,
      });
      // 07.10.2026 (Etappen) — gleich mit einer Etappe im Animator weiter
      const og = document.getElementById("lib-pn-ohne-gps");
      if (og) og.onclick = async () => {
        const v = (document.getElementById("lib-proj-newname") || {}).value || "";
        m.close();
        // 18.11.2026 — danach die Wahl: Strecke animieren oder Kartenflug (ein Einstieg statt zwei Knöpfen)
        if (typeof window.rzOhneGpsWahl === "function") window.rzOhneGpsWahl(v);
        else if (typeof window.rzKartenanimationOhneGps === "function") await window.rzKartenanimationOhneGps(v);
      };
      const ok = document.getElementById("lib-pn-ok");
      if (ok) ok.onclick = async () => {
        const v = (document.getElementById("lib-proj-newname") || {}).value || "";
        m.close();
        if (!v.trim()) return;
        const r = await rzWarten("projekt_frei_anlegen", () => api().projekt_frei_anlegen(v.trim())).catch((e) => ({ ok: false, error: String(e) }));
        if (r && r.ok === false && r.error) toast(r.error, "error");
        if (typeof applog === "function") applog("info", "[PM] Neues leeres Projekt via SEITENLEISTE: " + JSON.stringify(!!(r && r.ok)));
        if (r && r.ok) {
          // v0.9.613 (Marc: „sollte doch gleich in der liste erscheinen"):
          // aktiver Bereich (z. B. „fertig"/„Automatisch") oder Suchtext
          // filterte das frische Projekt unsichtbar — nach dem Anlegen
          // immer auf „Alle" springen und Filter leeren.
          _projScope = "alle";
          _projFilterGh = "";
          const su = $("lib-search");
          if (su && su.value) { su.value = ""; setFilter("search", ""); }
          toast(T("library.proj_angelegt", "Projekt angelegt."), "info");
          renderProjekte();
        }
        else toast((r && r.error) || "?", "error");
      };
      const ab = document.getElementById("lib-pn-ab");
      if (ab) ab.onclick = () => m.close();
    }; }
  { const sp = document.getElementById("lib-seg-projekte");
    const st = document.getElementById("lib-seg-touren");
    const sv = document.getElementById("lib-seg-vorlagen");
    const sf = document.getElementById("lib-seg-fotos");
    if (sp) sp.onclick = () => { if (!_projView || _vorlView || _fotoView) projViewSetzen(true); };
    if (st) st.onclick = () => {
      if (_fotoView) { fotoViewSetzen(false); return; }
      if (_projView || _vorlView) projViewSetzen(false);
    };
    if (sv) sv.onclick = () => { if (!_vorlView) vorlViewSetzen(true); };
    if (sf) sf.onclick = () => { if (!_fotoView) fotoViewSetzen(true); };
    // 22.10.2026 — „Meine Orte“: eine Seite über dem Archiv (ui/js/meine_orte.js); jeder andere Bereich schließt sie
    const so = document.getElementById("lib-seg-orte");
    if (so) so.onclick = () => { if (window.rzTourSeite && window.rzTourSeite.offen()) window.rzTourSeite.schliessen(); if (window.rzMeineOrte) window.rzMeineOrte.oeffnen(); };
    // Jeder andere Bereich schließt Meine Orte und eine offene Tour-Seite (23.10.2026, Rundgang: „Medien“ ließ die Tour stehen)
    [sp, st, sv, sf].forEach((b) => { if (b) b.addEventListener("click", () => {
      if (window.rzMeineOrte && window.rzMeineOrte.offen()) window.rzMeineOrte.schliessen();
      if (window.rzTourSeite && window.rzTourSeite.offen()) window.rzTourSeite.schliessen();
    }, true); });
    // 22.10.2026 (Marc: „Meine Orte … da bleibt der alte Tab aktiv“) — genau ein Bereich ist markiert: Meine Orte, solange
    // die Seite offen ist, sonst der Bereich des Archivs darunter.
    const segMarkieren = () => {
      const orte = !!(window.rzMeineOrte && window.rzMeineOrte.offen());
      if (so) so.classList.toggle("is-on", orte);
      if (sp) sp.classList.toggle("is-on", !orte && _projView && !_vorlView && !_fotoView);
      if (sv) sv.classList.toggle("is-on", !orte && _vorlView && !_fotoView);
      if (sf) sf.classList.toggle("is-on", !orte && _fotoView);
      if (st) st.classList.toggle("is-on", !orte && !_projView && !_vorlView && !_fotoView);
    };
    window.addEventListener("rz-meine-orte", segMarkieren); }
  { const nv = document.getElementById("lib-vorl-new");
    if (nv) nv.onclick = async () => {
      // Projekt wählen → Name → Vorlage anlegen.
      const res = await api().projekte_liste(); _projektProblem(res);
      const alle = ((res && res.projekte) || []).filter(p => !p.auto)
        .sort((a, b) => String(b.modified_at || "").localeCompare(String(a.modified_at || "")));
      if (!alle.length) { toast(T("vorlagen.keine_projekte", "Noch kein Projekt, aus dem eine Vorlage entstehen könnte."), "info"); return; }
      const m = openModal({
        title: "🧩 " + T("vorlagen.neu_aus_projekt", "Neue Vorlage aus Projekt …"),
        body: `<label class="vorl-feld">${T("vorlagen.projekt_waehlen", "Projekt")}
                 <select id="lib-vn-proj" class="lib-select" style="width:100%">${alle.map(p => `<option value="${esc(p.id)}">${esc((window.rzProjektName ? window.rzProjektName(p.name) : p.name))}</option>`).join("")}</select></label>
               <label class="vorl-feld">${T("vorlagen.name", "Name der Vorlage")}
                 <input type="text" id="lib-vn-name" class="lib-input" value="${esc(alle[0].name)}"></label>`,
        footer: `<button class="btn" id="lib-vn-ab">${T("common.cancel", "Abbrechen")}</button>
                 <button class="btn btn-primary" id="lib-vn-ok">${T("vorlagen.speichern_btn", "Speichern")}</button>`,
      });
      const sel = document.getElementById("lib-vn-proj"), inp = document.getElementById("lib-vn-name");
      if (sel && inp) sel.onchange = () => { const p = alle.find(x => x.id === sel.value); if (p) inp.value = p.name; };
      const ok = document.getElementById("lib-vn-ok");
      if (ok) ok.onclick = async () => {
        const name = (inp && inp.value || "").trim(), pid = sel && sel.value;
        if (!name || !pid) return;
        m.close();
        const r = await api().vorlage_anlegen(name, pid);
        if (!r || !r.ok) { toast((r && r.error) || "?", "error"); return; }
        window.rzVorlagenCacheLeeren();
        toast(T("vorlagen.gespeichert", "Vorlage „{n}“ gespeichert.").replace("{n}", (r.vorlage || {}).name || name), "success");
        renderVorlagen();
      };
      const ab = document.getElementById("lib-vn-ab"); if (ab) ab.onclick = () => m.close();
    }; }
  window.addEventListener("rz-vorlagen-geaendert", () => { if (!_unmounted && _vorlView) renderVorlagen(); });
  // 11.09.2026 — frisches Projekt-Vorschaubild: Sitzungs-Cache der Kachel verwerfen.
  // 11.09.2026 — Tour-Assistent: ein eben angelegtes Projekt öffnen (mit Track, im Modul).
  let _aufZurufId = null;
  const _projektAufZuruf = async (id, modul) => {
    if (_unmounted || !id) return;
    // 01.10.2026 — Schnell-Video setzt __rzProjektOeffnenId UND schickt das Ereignis: sonst zweimal
    // geöffnet (doppeltes loadGlobalGpx, „Style is not done loading").
    if (_aufZurufId === id) return;
    _aufZurufId = id; setTimeout(() => { if (_aufZurufId === id) _aufZurufId = null; }, 3000);
    const res = await api().projekte_liste(); _projektProblem(res);
    _projekte = (res && res.projekte) || [];
    window.__rzProjektOeffnenId = null;
    await projektOeffnen(id, modul || "animator");
  };
  window.addEventListener("rz-projekt-oeffnen", (e) => { const d = (e && e.detail) || {}; _projektAufZuruf(d.id, d.modul); });
  if (window.__rzProjektOeffnenId) { const id = window.__rzProjektOeffnenId; setTimeout(() => _projektAufZuruf(id, "animator"), 50); }
  window.addEventListener("rz-projekt-vorschau", (e) => { const id = e && e.detail && e.detail.id; if (id) delete _projThumbCache[id]; });
  // Q19/Q21: Ein AUSDRÜCKLICHER Sprung („Alle Projekte …" im Topbar-Menü)
  // setzt diese Flagge; hier wird sie genau einmal verbraucht.
  // 02.09.2026: Ohne Flagge entscheidet das Gedächtnis — die Ansicht, die
  // zuletzt offen war. Beim allerersten Start sind das die Projekte
  // („woran war ich dran?"); die Playwright-Selbsttests wollen die Touren.
  if (window.__rzStartTouren) {
    window.__rzStartTouren = false;
    window.__rzStartProjekte = false;
    projViewSetzen(false);
  } else if (window.__rzStartProjekte) {
    window.__rzStartProjekte = false;
    projViewSetzen(true);
  } else if (!window.__rzKeinPmBoot && store.getJson("fotoview", false)) {
    // 06.10.2026 — beim Programmstart erst klären, ob es woanders weitergeht (fortsetzen); sonst lud die Foto-Ansicht
    // schon, und dann sprang die App doch in den Animator
    if (!window.__rzFortsetzenGeprueft && !window.__rzRenderMode && !window.__rzArchivZeigen) _fotoNachFortsetzen = true;
    else fotoViewSetzen(true);
  } else {
    const zuletzt = window.__rzKeinPmBoot ? false : store.getJson("projview", true);
    if (zuletzt !== _projView) projViewSetzen(zuletzt);
  }
  // v0.9.611: „Alle Projekte …" im Topbar-Dropdown, wenn das Archiv SCHON
  // offen ist (switchMod re-mountet dann nicht — die Flagge bliebe liegen).
  window.addEventListener("rz-projekte-anzeigen", () => {
    if (_unmounted) return;
    window.__rzStartProjekte = false;
    if (!_projView) projViewSetzen(true);
  });
  // 25.10.2026 (Klicktest mit Marcs .rzproj per Doppelklick in eine leere Bibliothek: Archiv „0 Touren · noch leer“,
  // obwohl die Tour gerade eingespielt war) — die Liste war gezeichnet, bevor der Import fertig war. Nach dem Import neu.
  window.addEventListener("rz-touren-geaendert", () => {
    if (_unmounted) return;
    try { reload(); reloadFolders(); reloadCollections(); } catch (e) { if (window.rzSwallow) rzSwallow(e, "library:import-neu"); }
  });
  // v0.9.614: Topbar hat ein leeres Projekt angelegt — offene Liste auffrischen.
  window.addEventListener("rz-projekt-angelegt", () => {
    if (_unmounted || !_projView) return;
    _projScope = "alle";
    _projFilterGh = "";
    const su = $("lib-search");
    if (su && su.value) { su.value = ""; setFilter("search", ""); }
    renderProjekte();
  });
  // 20.10.2026 (Zufalls-Klicktest) — Werte beim Tippen lesen, nur das Neuladen verzögern: wer tippte und gleich das
  // Modul wechselte, bekam „null.value“ (das Archiv war schon weg). Jetzt bleibt der Filter gemerkt, neu geladen wird
  // nur, solange das Archiv noch steht.
  const _suchenBald = debounce(() => {
    if (!document.getElementById("lib-search")) return;
    _ortAus = false;           // neue Eingabe → Gegend wieder erlauben
    zuerstGeoWeg();
    if (_projView) { renderProjekte(); return; }
    reload();
  }, 400);
  $("lib-search").oninput = () => { setFilter("search", $("lib-search").value); _suchenBald(); };
  $("lib-year").onchange = () => { setFilter("year", parseInt($("lib-year").value, 10) || 0); zuerstGeoWeg(); reload(); };
  $("lib-act").onchange = () => { setFilter("activity", $("lib-act").value); zuerstGeoWeg(); reload(); };
  $("lib-tags").onchange = () => { setFilter("tags", $("lib-tags").value || null); zuerstGeoWeg(); reload(); };
  $("lib-tags-sort").onclick = () => { store.set("tag_sort", _tagSortHaeufig() ? "az" : "haeufig"); fillTagOptions(); };
  $("lib-sort").onchange = () => { setFilter("sort", $("lib-sort").value); zuerstGeoWeg(); reload(); };
  const kmLesen = (id) => {
    const v = parseFloat($(id).value);
    return (isFinite(v) && v > 0) ? v : null;
  };
  const _kmNeuBald = debounce(() => {
    if (!document.getElementById("lib-kmmin")) return;   // 20.10.2026 — Archiv schon verlassen (siehe Suche oben)
    zuerstGeoWeg();
    reload();
  }, 500);
  const kmGesetzt = () => { setFilter("min_km", kmLesen("lib-kmmin")); setFilter("max_km", kmLesen("lib-kmmax")); _kmNeuBald(); };
  $("lib-kmmin").oninput = kmGesetzt;
  $("lib-kmmax").oninput = kmGesetzt;

  // ── Zeitraum (v0.9.505) ──────────────────────────────────────────────────
  function zeitraumAnzeigen() {
    const eigen = $("lib-range").value === "eigen";
    $("lib-range-fields").hidden = !eigen;
    $("lib-von").value = state.von || "";
    $("lib-bis").value = state.bis || "";
    // Jahr und Zeitraum meinen dasselbe — beide gleichzeitig wäre ein
    // Widerspruch, den niemand auflösen kann. Der Zeitraum gewinnt, das
    // Jahres-Feld wird solange gesperrt und sichtbar geleert.
    const aktiv = !!(state.von || state.bis);
    const jahr = $("lib-year");
    if (jahr) {
      jahr.disabled = aktiv;
      jahr.title = aktiv
        ? T("library.range_year_off", "Ein Zeitraum ist eingestellt — das Jahr richtet sich danach.")
        : "";
    }
    jahrSpiegeln();
  }

  function zeitraumSetzen(von, bis) {
    setFilter("von", von || null);
    setFilter("bis", bis || null);
    if (von || bis) setFilter("year", 0);   // sonst filtern zwei Dinge dasselbe
    zeitraumAnzeigen();
    zuerstGeoWeg();
    reload();
  }

  $("lib-range").onchange = () => {
    const gewaehlt = ZEITRAEUME.find(z => z.id === $("lib-range").value);
    if (!gewaehlt) return;
    if (!gewaehlt.bereich) { zeitraumAnzeigen(); return; }   // „eigener“
    const [v, b] = gewaehlt.bereich();
    zeitraumSetzen(v, b);
  };
  const datumGesetzt = debounce(() => {
    zeitraumSetzen($("lib-von").value || null, $("lib-bis").value || null);
  }, 500);
  $("lib-von").oninput = datumGesetzt;
  $("lib-bis").oninput = datumGesetzt;
  // Beim Öffnen den gespeicherten Stand zeigen.
  if (state.von || state.bis) $("lib-range").value = "eigen";
  zeitraumAnzeigen();
  $("lib-reset").onclick = () => { filterZuruecksetzen(); reload(); };
  function filterZuruecksetzen() {
    zuerstGeoWeg();
    setFilter("search", "");
    setFilter("year", 0); setFilter("activity", ""); setFilter("sort", "date_desc"); setFilter("tags", null);
    setFilter("von", null); setFilter("bis", null);
    setFilter("verz", null);
    // ⚠️ Nicht nur den Wert zurücksetzen, sondern auch die Anzeige: sonst
    // bleiben die beiden Datumsfelder mit den alten Daten stehen, obwohl sie
    // nichts mehr filtern — und das Jahres-Feld bliebe gesperrt.
    if ($("lib-range")) { $("lib-range").value = ""; zeitraumAnzeigen(); }
    setFilter("min_km", null); setFilter("max_km", null);
    _ortAus = false; _ortAktiv = null;
    $("lib-search").value = "";
    $("lib-sort").value = "date_desc";
    $("lib-kmmin").value = ""; $("lib-kmmax").value = "";
  }
  // Nachladen beim Scrollen — die Container leben über alle Re-Renders hinweg
  // (innerHTML tauscht nur die Kinder), einmal registrieren reicht. Beide
  // hängen am Modul-DOM und verschwinden mit ihm beim Unmount von selbst.
  grid.addEventListener("scroll", () => { fensterAktualisieren(grid, "cards"); scrollNachladen(grid); }, { passive: true });
  $("lib-list").addEventListener("scroll", () => { fensterAktualisieren($("lib-list"), "list"); scrollNachladen($("lib-list")); }, { passive: true });
  $("lib-rows").addEventListener("scroll", () => { fensterAktualisieren($("lib-rows"), "rows"); scrollNachladen($("lib-rows")); }, { passive: true });
  // Fenstergröße ändert Spaltenzahl/Zeilenhöhe → Fenster neu messen
  try {
    let _roRaf = 0;
    const _ro = new ResizeObserver((eintraege) => {
      if (_unmounted || !_items.length) return;
      // Nur auf echte Breitenänderungen reagieren (Spaltenzahl) — Höhen
      // und Scrollleisten ändern sich beim Rendern selbst und würden sonst
      // eine Endlosschleife Render → Resize → Render auslösen.
      let breiteNeu = false;
      for (const e of eintraege) {
        const w = Math.round(e.contentRect.width);
        if (e.target._fensterBreite !== undefined && Math.abs(e.target._fensterBreite - w) > 2) breiteNeu = true;
        e.target._fensterBreite = w;
      }
      if (!breiteNeu || _roRaf) return;
      _roRaf = requestAnimationFrame(() => {
        _roRaf = 0;
        if (_unmounted) return;
        if (view === "cards") renderGrid(); else if (view === "list") renderList();
      });
    });
    _ro.observe(grid); _ro.observe($("lib-list"));
  } catch (_) {}
  $("lib-map-png").onclick = saveMapPng;
  // 18.11.2026 (Nutzer: „einen Richtungspfeil … an- und abschaltbar“, Marc: auch in der Archiv-Karte)
  { const kp = $("lib-map-pfeile");
    if (kp) {
      kp.setAttribute("aria-pressed", String(_libPfeileAn()));
      kp.onclick = () => {
        const an = !_libPfeileAn();
        try { saveSettings({ archiv_richtungspfeile: an }); } catch (_) {}
        kp.setAttribute("aria-pressed", String(an));
        _libPfeile();
      };
    } }
  $("lib-folders-btn").onclick = openFoldersModal;
  $("lib-tour-add").onclick = (ev) => {   // 15.10.2026 — „+ Tour hinzufügen“: Datei, Ordner oder Import-Assistent
    const r = ev.currentTarget.getBoundingClientRect();
    oeffneKontextmenu(r.left, r.bottom + 4, [
      { text: T("library.tour_add_datei", "Track-Datei …"), tun: () => importSingleFiles() },
      { text: T("library.tour_add_ordner", "Ordner beobachten …"), tun: () => addFolder() },
      { text: T("ia.knopf", "Import-Assistent …"), tun: () => { if (window.openImportAssistent) window.openImportAssistent(); } },
    ]);
  };
  $("lib-import-assistent").onclick = () => { if (window.openImportAssistent) window.openImportAssistent(); };   // 15.10.2026
  // 12.09.2026 — Name der geöffneten Bibliothek; Klick öffnet die Verwaltung.
  (function bibName() {
    const b = $("lib-bibname");
    if (!b) return;
    const zeigen = (name) => {
      if (!name) { b.hidden = true; return; }
      b.textContent = "📖 " + name;
      b.hidden = false;
    };
    window.rzBibNameZeigen = zeigen;
    b.onclick = () => { if (typeof window.openSettingsModal === "function") window.openSettingsModal("bibliothek"); };
    api().bibliothek_status().then(st => {
      if (_unmounted) return;
      zeigen(st && st.name);
      // 19.10.2026 (Audit) — die gemerkten Filter gehören zu einer Bibliothek. Nach einem Wechsel (Arbeit ↔ Test, neue
      // Bibliothek) galt der alte Zeitraum weiter: „0 Touren — keine Tour passt“, obwohl gerade 10 eingelesen waren.
      const ort = st && st.ort ? String(st.ort) : "";
      if (!ort) return;
      const vorher = store.get("filter_bib", "");
      store.set("filter_bib", ort);
      if (vorher && vorher !== ort) {
        filterZuruecksetzen();
        setFilter("collection_id", 0);
        store.set("sel", "");
        applog("info", "[archiv] andere Bibliothek — gemerkte Filter zurückgesetzt");
        // … und der zuletzt offene Reiter (Medien/Projekte/Vorlagen) — eine andere Bibliothek beginnt bei den Touren
        if (_fotoView || _projView || _vorlView) { const tb = $("lib-seg-touren"); if (tb) tb.click(); }
        reload();
      }
    }).catch(() => {});
  })();
  $("lib-dupes").onclick = showDuplicates;
  $("lib-check-all").onclick = () => trackCheckAlleStarten(false);
  $("lib-col-new").onclick = () => addToCollectionDialog([]);
  document.querySelectorAll(".lib-view").forEach(b => {
    b.onclick = () => {
      if (view === b.dataset.view) return;
      view = b.dataset.view; store.set("view", view);
      // Karte braucht den Streckenverlauf, Kacheln die Bilder, Statistik alles —
      // die Abfrage unterscheidet sich, also neu laden.
      reload();
    };
  });
  if (headerActions) headerActions.innerHTML = "";
  // 22.10.2026 (Marc, Screenshot: „eine komplett leere Zeile, die nur Platz wegnimmt … im Archiv direkt, da könnten
  // doch die Steuereinheiten für die Ansicht hin“) — die Kopfzeile des Moduls war im Archiv leer. Jetzt stehen dort links
  // die Bereiche (Projekte · Vorlagen · Touren-Archiv · Medien · Meine Orte) und rechts die Ansichten samt den Knöpfen,
  // die die Leisten ein- und ausblenden (wie im Animator). Die Elemente behalten ihre IDs, nur der Platz ändert sich.
  _kopfzeileFuellen();

  // ── Start ─────────────────────────────────────────────────────────────
  // Jahr und Art bauen ihre Auswahl aus den Bestandszahlen und setzen `selected`
  // dabei selbst; die Sortierung steht fest im HTML und muss hier nachgezogen
  // werden — sonst zeigte das Feld „Neueste zuerst", während nach Länge
  // sortiert wird.
  sortAnzeigen();
  if (state.min_km) $("lib-kmmin").value = state.min_km;
  if (state.max_km) $("lib-kmmax").value = state.max_km;

  (async () => {
    // 06.10.2026 (Marc: „wenn ich die App neu starte, startet er im Archiv bei Fotos und macht erst mal Fotoladen …
    // dann springt er erst zum Animator") — die Frage „wo war ich zuletzt?" kam erst NACH Ordnern, Sammlungen und der
    // ganzen Touren-Liste (bei großem Archiv Sekunden). Jetzt zuerst: geht es woanders weiter, sofort dorthin.
    if (!window.__rzFortsetzenGeprueft && !window.__rzRenderMode && !window.__rzArchivZeigen) {
      window.__rzFortsetzenGeprueft = true;
      // Review 06.10.: nur abbrechen, wenn wirklich gewechselt wurde — projektOeffnen() bricht still ab, wenn das
      // Projekt fehlt; dann bliebe das Archiv sonst ewig bei „Touren werden geladen …".
      if (await fortsetzen() && (_unmounted || activeMod !== "library")) return;
    }
    if (_fotoNachFortsetzen && !_unmounted) { _fotoNachFortsetzen = false; fotoViewSetzen(true); }
    await reloadFolders();
    await reloadCollections();
    await reload();
    renderDetail();
    // 14.09.2026 — ein anderes Modul hat eine neue Tour angelegt (Inspektor: „Abschnitt als
    // neue Tour ins Archiv") und will sie hier vorausgewählt sehen — wie nach einem Import.
    if (window.__rzArchivZeigen) {
      _importZeigen = window.__rzArchivZeigen; window.__rzArchivZeigen = null;
      window.__rzFortsetzenGeprueft = true;
      try { await importErgebnisZeigen(); } catch (e) { applog && applog("warn", "[Archiv] Zeigen: " + e); }
      return;
    }
    // 02.09.2026 (Marc: „die App merkt sich den Stand nicht beim Schließen,
    // sondern startet immer wieder im Archiv"): Beim ERSTEN Betreten nach dem
    // Programmstart dort weitermachen, wo zuletzt gearbeitet wurde — dasselbe
    // Projekt, dieselbe Tour, dasselbe Modul. Danach nie wieder, sonst käme
    // man aus dem Archiv nicht mehr heraus.
    // 29.09.2026 — nie in der Render-Seite (core/szene.py): dort öffnete „Fortsetzen" das zuletzt benutzte
    // Projekt im Animator, bevor die Szene ihr Projekt fand → „Warten auf Projektkarte abgebrochen".
    if (!window.__rzFortsetzenGeprueft && !window.__rzRenderMode) {
      window.__rzFortsetzenGeprueft = true;
      await fortsetzen();
    }
  })();

  /** Beim ERSTEN Betreten nach dem Programmstart dort weitermachen, wo zuletzt gearbeitet wurde. true = gesprungen. */
  async function fortsetzen() {
    try {
      const r = await api().letzte_sitzung();
      // 21.10.2026 (Suite: Modul gewechselt, eine Sekunde später zog „Fortsetzen“ zurück in den Geotagger) — wer beim Start
      // schon selbst in ein anderes Modul gegangen ist, bleibt dort
      if (_unmounted || activeMod !== "library") return false;
      // War zuletzt das Archiv offen, bleibt es das auch: dort arbeitet man
      // nicht an einem Projekt, und ins Modul zu springen würde genau den
      // Ort verlassen, an dem man aufgehört hat.
      if (r && r.ok && r.weiter && r.projekt_id && r.zuletzt_modul !== "library") {
        await projektOeffnen(r.projekt_id, r.modul || undefined, { stumm: true });   // 26.09.2026 (ER-08)
        return true;
      } else if (r && r.ok && r.weiter && r.tour_pfad && r.zuletzt_modul && r.zuletzt_modul !== "library") {
        // 25.09.2026 (Klicktest S-12): noch kein gespeichertes Projekt — die Tour im letzten Modul öffnen
        const ok = await window.loadGlobalGpx(r.tour_pfad, { stumm: true });
        const mod = (window.RZGPS_MODULES || {})[r.zuletzt_modul] ? r.zuletzt_modul : "animator";
        // … auch nicht, wenn man während des Ladens schon gewechselt hat
        if (ok !== false && typeof switchMod === "function" && !_unmounted && activeMod === "library") switchMod(mod);
        try { applog("info", "[bib] Fortsetzen ohne Projekt: " + r.zuletzt_modul); } catch (_) {}
        return ok !== false;
      }
    } catch (e) {
      try { applog("warn", "[bib] Fortsetzen: " + e); } catch (_) {}
    }
    return false;
  }

  /** Beobachtet den Hintergrundlauf und zieht die Ansicht nach, während die
   *  Bilder eintröpfeln — sonst müsste man das Modul neu öffnen, um etwas zu
   *  sehen. Bewusst selten (alle 5 s Status, alle 20 s die Liste). */
  let _watchLaeuft = false;
  async function watchAutoThumbs() {
    // 07.10.2026 (Marc-Log: bis zu 11 gleichzeitige Status-Abfragen, je bis 95 s) — hängt die vorige Runde noch (Bibliothek
    // beschäftigt), keine neue dazustapeln; jede belegte einen Faden der Brücke.
    if (_watchLaeuft) return;
    _watchLaeuft = true;
    try { await _watchAutoThumbsRunde(); } finally { _watchLaeuft = false; }
  }
  async function _watchAutoThumbsRunde() {
    let st = null, ort = null;
    try { st = await api().library_map_thumbs_status(); } catch (_) { return; }
    try { ort = await api().library_places_status(); } catch (_) {}
    let chk = null;
    try { chk = await api().library_track_check_status(); } catch (_) {}
    if (_unmounted) return;
    const wasRunning = !!_autoThumbs || !!_autoPlaces || !!_checkLauf;
    _autoThumbs = (st && st.running) ? st : null;
    _autoPlaces = (ort && ort.running) ? ort : null;
    // 26.09.2026 (AR-10) — verfolgt _checkVerfolgen den Lauf, hält sich der Wächter heraus.
    if (!_checkVerfolgt) {
      const checkWar = !!_checkLauf;
      _checkLauf = (chk && chk.running) ? chk : null;
      if (checkWar && !_checkLauf && chk && chk.result) _checkFertig(chk.result);
    }
    // 22.08.2026 (Audit): nie mitten ins Tippen (Notiz/Schlagworte) hinein neu
    // rendern — der Auto-Tick ersetzte die Textarea und fraß die Eingabe.
    const tippt = (() => {
      const a = document.activeElement;
      return !!(a && (a.tagName === "TEXTAREA" || a.tagName === "INPUT") && body.contains(a));
    })();
    if (_autoThumbs || _autoPlaces || _checkLauf) {
      renderHead();
      if (++_autoTick % 4 === 0 && !tippt) reload();
    } else if (wasRunning) {
      _autoTick = 0;
      if (!tippt) reload();
    }
  }
  _autoWatch = setInterval(watchAutoThumbs, 5000);
  watchAutoThumbs();
  trackCheckFrage();

  return function cleanup() {
    _unmounted = true;
    // 01.10.2026 — was am body hängt, muss mit weg (Kontextmenü, Zieh-Marke beim Sammlung-Ziehen)
    try { kontextmenuZu(); } catch (_) {}
    try { if (_zieht) { _zieht.chip.remove(); _zieht = null; } document.body.classList.remove("lib-zieht"); } catch (_) {}
    clearTimeout(_scanTimer);
    clearTimeout(_mapsTimer);
    clearInterval(_autoWatch);
    closeMapPopup();
    if (_map) { try { _map.remove(); } catch (_) {} _map = null; _mapReady = false; }
    if (_stKarte) { try { _stKarte.remove(); } catch (_) {} _stKarte = null; }   // 09.10.2026 Startpunkte-Karte der Statistik
    try { delete window.__libMap; } catch (_) { window.__libMap = null; }
    // 12.09.2026 — der Foto-Bestand hat seine eigene Karte und einen Wecker
    // für den Scan; beides muss beim Modulwechsel mit weg.
    if (window.rzFotos) { try { window.rzFotos.unmount(); } catch (_) {} }
    body.classList.remove("lib-mode");
  };
}
