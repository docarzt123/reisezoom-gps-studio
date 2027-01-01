// Reisezoom GPS Studio — Frame + Modul-Routing + i18n + Settings-Modal

let activeMod = null;
let activeCleanup = null;

function applyI18nToModuleManifests() {
  // Manifests aus den geladenen Strings überschreiben (Name + Beschreibung).
  const reg = window.RZGPS_MODULES || {};
  for (const slug of Object.keys(reg)) {
    const m = reg[slug].manifest;
    if (!m) continue;
    const name = t(`modules.${slug}.name`);
    const desc = t(`modules.${slug}.desc`);
    if (name && name !== `modules.${slug}.name`) m.name = name;
    // Nur übernehmen wenn der Key wirklich existiert — sonst würde t() den
    // rohen Key ("modules.<slug>.desc") liefern und die Tab-Unterschrift damit
    // überschreiben. Fehlt der Key, bleibt der Manifest-Literal stehen.
    if (desc && desc !== `modules.${slug}.desc`) {
      m.desc = desc;
      m.description = desc;
    }
  }
}

// v0.9.331 — Edition: "full" zeigt alle Module, "geotagger" (Solo-App) nur den
// Geotagger. Gefiltert wird NUR die Anzeige — die module.js-Dateien bleiben alle
// geladen (kein Code-Klon). window.RZ_EDITION wird im Boot aus get_app_info() gesetzt.
function editionModuleAllowed(slug) {
  if (window.RZ_EDITION === "geotagger") return slug === "geotagger";
  return true;
}

function getModules() {
  const reg = window.RZGPS_MODULES || {};
  return Object.values(reg)
    .filter(m => editionModuleAllowed(m.manifest.slug))
    // 08.10.2026 (Marc: „das Modul Reiseroute kannst du ausblenden, komplett raus nehmen wir es später“) — Etappen im
    // Animator ersetzen es. Nur aus der Modulleiste: der Code bleibt, alte Reiseroute-Projekte öffnen aus dem Archiv weiter.
    .filter(m => !m.manifest.versteckt)
    .sort((a, b) =>
      (a.manifest.sort_order || 999) - (b.manifest.sort_order || 999)
    );
}

// 05.10.2026 (Farbkonzept „Nachtkarte“, Marc: „weg vom typischen Claude-Code-Look“) — ruhige Linien-Symbole statt
// bunter Emojis in der Modulleiste. Einfarbig (currentColor): grau, aktiv in Mint. Unbekannte Module behalten ihr Zeichen.
const MOD_SYMBOLE = {
  library:    '<path d="M4 5.5h4v13H4zM10 5.5h4v13h-4z"/><path d="M15.6 6.2l3.7-1 3.2 12.4-3.7 1z"/>',
  gpxinspect: '<path d="M3 17c3-1 4-6 7-6s3 3 6 2"/><circle cx="17.5" cy="7.5" r="3.2"/><path d="M19.8 9.8 22 12"/>',
  animator:   '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10 9.2v5.6l4.8-2.8z"/>',
  reiseroute: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M7.6 16.6C12 14 8 10 12.5 8.5s3-1.5 3.8-1.6"/>',
  heightanim: '<path d="M3 19h18"/><path d="M4 16l4.5-6 3.5 4 3-5 5 7"/>',
  tourmap:    '<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/>',
  webkarte:   '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 2.6 14.6 0 17M12 3.5c-2.6 2.4-2.6 14.6 0 17"/>',
  geotagger:  '<path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
};
function modSymbol(m) {
  const pfad = MOD_SYMBOLE[m.slug];
  return pfad
    ? `<svg class="mod-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pfad}</svg>`
    : (m.icon || "•");
}

function renderTabs() {
  const wrap = document.getElementById("module-tabs");
  wrap.innerHTML = "";
  for (const mod of getModules()) {
    const m = mod.manifest;
    const btn = document.createElement("button");
    btn.className = "mod-btn" + (m.slug === activeMod ? " active" : "");
    btn.dataset.mod = m.slug;
    // Tooltip immer setzen: in der engsten Stufe steht nur noch das Symbol da,
    // dann ist er der einzige Weg zum vollen Namen.
    btn.title = m.description ? `${m.name} — ${m.description}` : m.name;
    btn.innerHTML = `
      <span class="mod-ico">${modSymbol(m)}</span>
      <span class="mod-label">
        <span class="mod-name">${m.name}</span>
        ${m.description ? `<span class="mod-desc">${m.description}</span>` : ""}
      </span>
    `;
    btn.addEventListener("click", () => switchMod(m.slug));
    wrap.appendChild(btn);
  }
  passeTabsAnBreiteAn();
  passeTabsSpaeterNochmalAn();
}

/**
 * Macht die Modul-Leiste kompakt, wenn sie sonst nicht ins Fenster passt.
 *
 * ⚠️ Warum in JS und nicht per CSS-Breitenregel: übersetzte Modulnamen sind
 * unterschiedlich lang („Reiseroute" ↔ „Ruta de viaje" ↔ „Travel route"), und
 * in der WebView ist die Viewport-Breite nicht zuverlässig die Fensterbreite —
 * eine `@media`-Grenze trifft mal zu früh, mal gar nicht. Gemessen wird
 * deshalb, was wirklich zählt: ob der Inhalt überläuft.
 *
 * Drei Stufen, in dieser Reihenfolge: erst fallen die Unterzeilen weg, dann
 * werden die Namen gekürzt, zuletzt bleiben nur die Symbole (Name im Tooltip).
 * Das **Symbol geht als Letztes** — es ist das Erkennungszeichen des Moduls,
 * ein auf „Daten-Ani…" abgeschnittener Name dagegen hilft niemandem (Marc,
 * 24.08.2026). Die Knöpfe rechts (Einstellungen!) bleiben immer erreichbar —
 * dafür sorgt zusätzlich `flex: 0 0 auto` im CSS.
 */
function passeTabsAnBreiteAn() {
  const wrap = document.getElementById("module-tabs");
  if (!wrap) return;
  wrap.classList.remove("kompakt", "sehr-kompakt", "nur-symbole");
  // 19.10.2026 — Stufe 0: Das Fragefeld „Frag GPS Studio“ (ui/js/fragen.js) wird zur Lupe, bevor die Module schrumpfen.
  const kopf = wrap.closest(".topbar");
  if (kopf) kopf.classList.remove("frag-kurz");
  if (kopf && wrap.scrollWidth > wrap.clientWidth + 1) kopf.classList.add("frag-kurz");
  // Stufenweise prüfen — nach jedem Schritt kann es bereits passen.
  if (wrap.scrollWidth > wrap.clientWidth + 1) wrap.classList.add("kompakt");
  if (wrap.scrollWidth > wrap.clientWidth + 1) wrap.classList.add("sehr-kompakt");
  if (wrap.scrollWidth > wrap.clientWidth + 1) wrap.classList.add("nur-symbole");
}

// ⚠️ Einmal messen reicht nicht: beim ersten Aufbau stehen Schriften und
// Nachbar-Elemente (Session-Wähler!) noch nicht endgültig, und die Leiste misst
// sich zu großzügig — sichtbar daran, dass das letzte Modul angeschnitten blieb.
// Deshalb nach dem nächsten Frame und nach dem Laden der Schriften erneut.
function passeTabsSpaeterNochmalAn() {
  requestAnimationFrame(() => { try { passeTabsAnBreiteAn(); } catch (_) {} });
  setTimeout(() => { try { passeTabsAnBreiteAn(); } catch (_) {} }, 400);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { try { passeTabsAnBreiteAn(); } catch (_) {} });
  }
}
window.addEventListener("resize", () => { try { passeTabsAnBreiteAn(); } catch (_) {} });
// 13.09.2026 (Echt-App-Test): Wird rechts ein langer Projektname eingeblendet, wird die
// Leiste schmaler, ohne dass sich das Fenster ändert — der Projekt-Knopf lag dann über
// dem letzten Reiter („Geotagger"). Deshalb auch messen, wenn sich der Knopf verändert.
try {
  const _projKnopf = document.getElementById("topbar-project");
  if (_projKnopf && window.ResizeObserver) {
    let _rzTabsTimer = 0;
    new ResizeObserver(() => {
      clearTimeout(_rzTabsTimer);
      _rzTabsTimer = setTimeout(() => { try { passeTabsAnBreiteAn(); } catch (_) {} }, 50);
    }).observe(_projKnopf);
  }
} catch (_) {}

// v0.9.460 — aktives Modul nach außen geben (Schnell-Einstieg ist kontextuell).
window.getActiveMod = () => activeMod;

function switchMod(slug) {
  try { applog && applog("info", "[switchMod] " + slug + " ← " + (String(new Error().stack || "").split("\n")[1] || "")); } catch (_) {}
  if (slug === activeMod) return;
  const reg = window.RZGPS_MODULES || {};
  if (!reg[slug]) return;
  // 11.09.2026 — Vorschaubild des Projekts aus dem letzten Stand, bevor das Modul geht.
  try { if (typeof rzProjektVorschauAufnehmen === "function") rzProjektVorschauAufnehmen("wechsel"); } catch (_) {}
  if (typeof activeCleanup === "function") activeCleanup();
  // 26.12.2026 — „Als Tour-Map öffnen“ gedrückt und zurückgesprungen, bevor die Tour-Map den Ausschnitt übernommen hat:
  // sonst galt er noch 15 s lang für das nächste Öffnen über den Reiter.
  if (slug !== "tourmap") window.__pendingCameraForTourMap = null;
  activeMod = slug;
  saveSettings({ active_module: slug });
  // 02.09.2026 (Marc: „Öffnen geht beim Projekt immer in den Animator, aber
  // warum?"): Weil das Modul bisher nur beim SPEICHERN einer Einstellung
  // gemerkt wurde. Wer nur hinüberwechselt und schaut, hinterließ nichts.
  // Jetzt merkt sich das offene Projekt, wo man zuletzt war — ohne es
  // dadurch zu einem „echten" Projekt zu machen (eigene Brücke).
  try {
    const proj = (typeof getActiveProject === "function") ? getActiveProject() : null;
    // 04.09.2026 — Archiv/Einstellungen sind kein Arbeitsmodul (sonst öffnete
    // das Archiv ein Projekt „ins Archiv" = nichts passierte).
    if (proj && proj.id && slug !== "library" && window.pywebview?.api?.projekt_modul_merken) {
      window.pywebview.api.projekt_modul_merken(proj.id, slug);
    }
  } catch (_) {}
  renderTabs();
  renderMod();
  // 12.10.2026 — Modulwechsel melden (der Video-Assistent blendet sich außerhalb des Animators aus)
  try { window.dispatchEvent(new CustomEvent("rz-modul", { detail: { slug } })); } catch (_) {}
}

/** 03.09.2026 — Modul neu aufbauen, wenn ein Stilwechsel die Karten-Engine
 *  wechselt (Mapbox GL ↔ MapLibre GL). Erst sauber abräumen, dann mounten. */
let _remountZeiten = [];
function remountActiveModule() {
  // 05.09.2026 — Diagnose + Schleifenbremse: Wer ruft, steht im app.log. Mehr als
  // 4 Neuaufbauten in 15 s = eine Schleife (Dropdown-Stil ≠ Karten-Engine); dann
  // lieber die Karte so lassen, als die App totzudrehen.
  const jetzt = Date.now();
  _remountZeiten = _remountZeiten.filter((z) => jetzt - z < 15000);
  _remountZeiten.push(jetzt);
  try { applog && applog("info", "[remountActiveModule] #" + _remountZeiten.length + " " + String(new Error().stack || "").split("\n").slice(1, 3).join(" | ")); } catch (_) {}
  if (_remountZeiten.length > 4) {
    try { applog && applog("warn", "[remountActiveModule] Schleife erkannt — Neuaufbau ausgelassen"); } catch (_) {}
    return;
  }
  // 14.09.2026 (Nachttest): Beim Neuaufbau (z. B. Kartenstil gewechselt) stand sekundenlang „Lade ein GPX …"
  // da, ohne Hinweis. Jetzt ein Wartefenster, das die erste bereite Karte schließt (onMapReady in util.js).
  try {
    if (window.rzStatus) {
      window.rzStatus.start("modul-neuaufbau", {
        titel: t("warte.modul_neuaufbau.titel", "Ansicht wird neu aufgebaut"),
        text: t("warte.modul_neuaufbau.text", "Die Karte wird mit den neuen Einstellungen geladen …"),
      });
      clearTimeout(window.__rzNeuaufbauTimer);
      window.__rzNeuaufbauTimer = setTimeout(() => { try { window.rzStatus.ende("modul-neuaufbau"); } catch (_) {} }, 20000);
    }
  } catch (_) {}
  if (typeof activeCleanup === "function") { try { activeCleanup(); } catch (_) {} }
  activeCleanup = null;
  renderMod();
  // Module ohne Karte: gleich wieder zu
  setTimeout(() => {
    try { if (!document.querySelector("#main .maplibregl-map, #main .mapboxgl-map")) window.rzStatus.ende("modul-neuaufbau"); } catch (_) {}
  }, 600);
}
window.remountActiveModule = remountActiveModule;

function renderMod() {
  applog && applog("info", `[renderMod] activeMod=${activeMod}`);
  const reg = window.RZGPS_MODULES || {};
  const mod = reg[activeMod];
  if (!mod) {
    document.getElementById("main").innerHTML =
      `<div class="empty-state"><div class="empty-state-title">${t("app.no_module", "Kein Modul aktiv")}</div></div>`;
    return;
  }
  const m = mod.manifest;
  const root = document.getElementById("main");
  // v0.8.2: Modul-Header ohne Titel/Subtitel — der aktive Modul-Tab in
  // der oberen Topbar zeigt schon, wo man ist. Stattdessen links der
  // globale GPX-Picker (gpx-bar.js) und rechts modul-spezifische
  // Aktionen (z.B. Stats-Pills).
  root.innerHTML = `
    <div class="module-header">
      <div class="module-header-gpx" id="mod-header-gpx"></div>
      <div class="module-header-actions" id="mod-header-actions"></div>
    </div>
    <div class="module-body" id="module-body"></div>
  `;
  // GPX-Bar in den linken Header-Slot einsetzen.
  // 30.08.2026 (ein Beta-Tester: „Statistik und Karte … keine Funktion"):
  // NICHT im Archiv — dort IST die Tour-Auswahl der Inhalt, der globale
  // „Track wählen …"-Öffner oben hatte da nichts zu suchen und wirkte kaputt.
  if (activeMod !== "library" && typeof renderGpxBarInto === "function") {
    renderGpxBarInto(document.getElementById("mod-header-gpx"));
  }
  activeCleanup = mod.mount(
    document.getElementById("module-body"),
    document.getElementById("mod-header-actions"),
  );
}

// ── Settings-Modal ──────────────────────────────────────────────────────────

/**
 * Der gespeicherte Stand der Einstellungen, so wie der Dialog ihn braucht.
 *
 * ⚠️ Von **beiden** Funktionen benutzt — `openSettingsModal()` baut damit das
 * Formular, `_bindSettingsModalHandlers()` vergleicht damit beim Speichern.
 * Vorher standen diese Werte nur als lokale Konstanten in `openSettingsModal()`,
 * der Speichern-Handler griff aber trotzdem darauf zu, obwohl er eine eigene
 * Funktion ist. Ergebnis: `ReferenceError` beim Klick auf „Speichern" —
 * gleich **acht** Namen waren betroffen (current, forceOsm, rqFmt, rqJq,
 * rqCodec, rqCrf, rqPreset, geoEnabled, geoProvider). Gespeichert wurde damit
 * GAR NICHTS: weder Sprache noch Mapbox-Token noch Renderqualität. Aufgefallen
 * im Log eines Nutzers, dem deshalb auch die Notlösung „ohne Mapbox rendern"
 * verwehrt blieb.
 *
 * Wer hier ein Feld ergänzt, ergänzt es für beide Seiten gleichzeitig — genau
 * das verhindert, dass die Fehlerklasse beim nächsten Umbau zurückkommt.
 */
function _settingsStand() {
  const c = _settingsCache || {};
  const rq = c.render || {};
  return {
    current: c.language || "auto",
    forceOsm: !!c.force_osm,
    rqFmt: rq.frame_format || "jpeg",
    rqJq: (rq.jpeg_quality != null) ? rq.jpeg_quality : 92,
    rqCodec: rq.codec || "h264",
    rqCrf: (rq.crf != null) ? rq.crf : 20,
    rqPreset: rq.encoder_preset || "fast",
    geoEnabled: c.geocode_enabled !== false,
    startFortsetzen: c.start_fortsetzen !== false,
    // 16.11.2026 — Fenster beim Start maximiert (Windows: Standard an, Mac: aus; wie app.py _start_maximiert)
    startMaximiert: typeof c.start_maximiert === "boolean" ? c.start_maximiert : (typeof _RZ_WIN !== "undefined" && _RZ_WIN),
    geoProvider: c.geocode_provider || "auto",
    // 03.09.2026 — Kartenanbieter
    maptilerKey: c.maptiler_key || "",
    dkKey: c.dk_key || "", fiKey: c.fi_key || "", linzKey: c.linz_key || "",   // 18.09.2026 — Länder-Schlüssel
    mapStyleDefault: c.map_style_default || (typeof mapDefaultStyle === "function" ? mapDefaultStyle() : "free_satellite"),
    tileCacheMb: (c.tile_cache_mb != null) ? c.tile_cache_mb : 2048,
    previewQuality: c.preview_quality || "voll",   // 07.09.2026 — Vorschau-Qualität
    // v0.9.530: Update-Prüfung beim Start abschaltbar — danach
    // telefoniert die App von sich aus mit niemandem mehr.
    updateCheck: c.update_check_enabled !== false,
    lernenTeilen: c.logbuch_lernen_teilen === true,   // 24.10.2026 — Logbuch-Korrekturen anonym teilen (Standard aus)
  };
}

/** 03.09.2026 — Rechte-Tabelle: Zeilen = Kartenquelle, Spalten = wo du es zeigst,
 *  je Zelle Video · Foto · Web-Einbettung. ✅ erlaubt · ⚠️ mit Auflage · ❌ nicht. */
function rzRightsTableHtml() {
  const cell = (v, f, w, note) => `<td><span class="rt-ico" title="${t("rights.video", "Video")}">🎬${v}</span> <span class="rt-ico" title="${t("rights.foto", "Foto / Standbild")}">📷${f}</span> <span class="rt-ico" title="${t("rights.web", "Web-Karte (Einbettung)")}">🌐${w}</span>${note ? `<div class="rt-note">${note}</div>` : ""}</td>`;
  const rows = [
    [t("rights.row.gov", "Satellit (kostenlos) — amtliche Luftbilder"),
     cell("✅", "✅", "✅"), cell("✅", "✅", "✅"), cell("✅", "✅", "✅", t("rights.note.gov", "Nennung genügt (CC BY / dl-de/by)"))],
    [t("rights.row.osm", "OpenFreeMap · OpenStreetMap-Karten"),
     cell("✅", "✅", "✅"), cell("✅", "✅", "✅"), cell("✅", "✅", "⚠️", t("rights.note.osm", "Web bei viel Traffic: eigener Kachelserver"))],
    [t("rights.row.maptiler", "MapTiler (eigener Schlüssel)"),
     // 27.10.2026 — nach den MapTiler-Bedingungen (CT §5/§7): Standbilder/Screenshots nicht weitergeben, Free nicht
     // kommerziell und mit MapTiler-Logo, Auftragsarbeit nur mit Custom-Vertrag
     cell("✅", "⚠️", "❌", t("rights.note.maptiler_priv", "Foto nur für dich, nicht weitergeben")),
     cell("✅", "❌", "❌", t("rights.note.maptiler_pub", "Free: ohne Geld, Nennung + MapTiler-Logo immer sichtbar; Video bis 100.000 Abonnenten; keine Standbilder")),
     cell("⚠️", "❌", "❌", t("rights.note.maptiler_com", "Flex-Tarif (ca. 30 $/Mon.) bis 100.000 Abonnenten; Auftragsvideos nur mit Custom-Vertrag"))],
    [t("rights.row.mapbox", "Mapbox (Token)"),
     cell("⚠️", "✅", "❌", t("rights.note.mapbox_priv", "Video formal nur mit Videorechten")), cell("❌", "⚠️", "❌", t("rights.note.mapbox_pub", "Video: Rechte kaufen; Foto: kein Druck")), cell("❌", "⚠️", "❌", t("rights.note.mapbox_com", "Video: Rechte kaufen; Web: nicht im Export"))],
  ];
  return `<table class="rights-table">
    <thead><tr><th></th><th>${t("rights.col.privat", "Privat<br><small>nur für dich</small>")}</th><th>${t("rights.col.oeffentlich", "Öffentlich, ohne Geld<br><small>Hobby-Kanal, Blog</small>")}</th><th>${t("rights.col.kommerziell", "Kommerziell<br><small>monetarisiert, Kunden</small>")}</th></tr></thead>
    <tbody>${rows.map(r => `<tr><th>${r[0]}</th>${r[1]}${r[2]}${r[3]}</tr>`).join("")}</tbody>
  </table>
  <p class="set-help" style="margin:6px 0 6px;">🎬 ${t("rights.video", "Video")} · 📷 ${t("rights.foto", "Foto / Standbild")} · 🌐 ${t("rights.web", "Web-Karte (Einbettung)")} — ${t("rights.legend", "✅ erlaubt · ⚠️ mit Auflage · ❌ nicht (Details in den Unter-Reitern)")}</p>
  ${rzQuellenRegisterHtml()}
  ${rzTermsDisclaimerHtml()}
  ${rzTermsLinksHtml()}`;
}

/** 07.09.2026 (Marc: „das Quellenregister, das muss mindestens halbjährlich überprüft werden") —
 *  je Dienst: Lizenz, Video-Freigabe, vorgeschriebene Nennung, Prüfdatum; Quelle core/kartenquellen.py. */
function rzQuellenRegisterHtml() {
  const cat = mapCatalog(); const q = cat.quellen || []; const pr = cat.quellen_pruefung || {};
  if (!q.length) return "";
  const ico = s => s === "true" ? "✅" : s === "license_required" ? "💰" : s === "false" ? "❌" : "⚠️";
  const stTxt = s => t("rights.register.status." + s, { true: "geprüft, erlaubt", license_required: "Rechte kaufen", unknown: "nicht verifiziert", false: "nicht erlaubt" }[s] || s);
  const srvTxt = s => s === "nein" ? t("rights.register.server.nein", "Server: kein Bild-für-Bild-Rendern") : s === "absprache" ? t("rights.register.server.absprache", "Server: nur nach Absprache / eigener Server") : "";
  const dt = s => { try { return new Date(s).toLocaleDateString(); } catch (_) { return s || ""; } };
  const esc = s => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const link = (u, txt) => u ? `<a href="#" class="rz-ext-link" data-url="${esc(u)}">${esc(txt)}</a> <span class="muted">↗</span>` : esc(txt);
  const rows = q.map(x => `<tr>
    <td>${link(x.dataset_url, x.provider)}<br><small class="muted">${esc(x.dataset)}</small></td>
    <td>${link(x.license_url, x.license)}</td>
    <td title="${esc(t("kq." + x.id + ".notes", x.notes || ""))}">${ico(x.commercial_video)} ${stTxt(x.commercial_video)}${x.render_server && x.render_server !== "ok" ? `<br><small>⚠️ ${srvTxt(x.render_server)}</small>` : ""}</td>
    <td><small>${esc(x.onscreen_credit)}</small></td>
    <td>${dt(x.checked_at)}</td></tr>`).join("");
  const faellig = (pr.faellig || []);
  const kopf = faellig.length
    ? `<div class="terms-disclaimer">⚠️ ${t("rights.register.overdue", "{n} Einträge sind länger als {tage} Tage nicht geprüft — bitte nachlesen und das Prüfdatum setzen.").replace("{n}", faellig.length).replace("{tage}", pr.intervall_tage || 182)}</div>`
    : `<p class="set-help">${t("rights.register.next", "Alle Einträge geprüft; nächste Prüfung fällig am {datum} (mindestens halbjährlich).").replace("{datum}", dt(pr.naechste))}</p>`;
  return `<details class="terms-links quellen-register"><summary>${t("rights.register.title", "Quellen-Register: Lizenz, Video-Freigabe und Nennung je Dienst")} (${q.length})</summary>
    <p class="set-help">${t("rights.register.intro", "Jeder Dienst einzeln nachgelesen: Datenlizenz, Bedingungen des Kachelservers, vorgeschriebene Nennformel. ✅ geprüft und erlaubt · 💰 Rechte kaufen · ⚠️ nicht verifiziert oder Server-Regeln · ❌ nicht erlaubt.")}</p>
    ${kopf}
    <div style="overflow:auto"><table class="rights-table quellen-table"><thead><tr><th>${t("rights.register.col.source", "Quelle")}</th><th>${t("rights.register.col.license", "Lizenz")}</th><th>${t("rights.register.col.video", "Kommerzielles Video")}</th><th>${t("rights.register.col.credit", "Nennung im Bild")}</th><th>${t("rights.register.col.checked", "Geprüft")}</th></tr></thead><tbody>${rows}</tbody></table></div>
  </details>`;
}
window.rzQuellenRegisterHtml = rzQuellenRegisterHtml;

/** Marc, 03.09.2026: überall sagen, dass das UNSER Verständnis ist. */
function rzTermsDisclaimerHtml() {
  return `<div class="terms-disclaimer">${t("rights.disclaimer", "⚠️ Das ist mein Verständnis der Bedingungen, Stand September 2026 — keine Rechtsberatung. Bedingungen ändern sich, und ich kann mich irren. Bitte lies vor einer Veröffentlichung selbst nach (Links unten) und entscheide selbst.")}</div>`;
}
/** Links zu den Bedingungen der Anbieter — aus core/mapstyles.TERMS_LINKS (eine Wahrheit). */
function rzTermsLinksHtml(filterIds) {
  const links = ((mapCatalog().terms_links) || []).filter(l => !filterIds || filterIds.includes(l.id));
  if (!links.length) return "";
  return `<details class="terms-links"><summary>${t("rights.links_title", "Bedingungen der Anbieter selbst nachlesen")}</summary><ul>` +
    links.map(l => `<li><a href="#" class="rz-ext-link" data-url="${l.url}">${l.label}</a> <span class="muted">↗</span></li>`).join("") +
    `</ul></details>`;
}
window.rzTermsLinksHtml = rzTermsLinksHtml;

/** „Was passt zu dir?" — drei Fragen, eine Empfehlung, ein Klick übernimmt sie. */
function rzMapQuizHtml() {
  const opt = (name, val, label) => `<label class="quiz-opt"><input type="radio" name="${name}" value="${val}"><span>${label}</span></label>`;
  return `<div class="quiz" id="md-map-quiz">
    <div class="quiz-title">${t("quiz.title", "Was passt zu dir?")}</div>
    <div class="quiz-q"><div class="quiz-qt">${t("quiz.q1", "Was machst du damit?")}</div>
      ${opt("qz1", "video", t("quiz.q1.video", "Videos"))}${opt("qz1", "foto", t("quiz.q1.foto", "Bilder / Standbilder"))}${opt("qz1", "web", t("quiz.q1.web", "Karte für Website / Blog"))}</div>
    <div class="quiz-q"><div class="quiz-qt">${t("quiz.q2", "Wo zeigst du es?")}</div>
      ${opt("qz2", "privat", t("quiz.q2.privat", "Nur privat"))}${opt("qz2", "oeff", t("quiz.q2.oeff", "Öffentlich, ohne Geld"))}${opt("qz2", "komm", t("quiz.q2.komm", "Kommerziell / monetarisiert"))}</div>
    <div class="quiz-q"><div class="quiz-qt">${t("quiz.q3", "Wo sind deine Touren meistens?")}</div>
      ${opt("qz3", "abgedeckt", t("quiz.q3.abgedeckt", "Deutschland, Alpenländer, Spanien, Frankreich, Benelux, Polen, Tschechien, Italien, Japan, USA"))}${opt("qz3", "sonst", t("quiz.q3.sonst", "Woanders (z. B. Skandinavien, UK, Kanada, Südamerika)"))}</div>
    <div class="quiz-result" id="md-quiz-result" hidden>
      <div id="md-quiz-text"></div>
      <button type="button" class="btn btn-primary" id="md-quiz-apply" style="margin-top:8px;"></button>
    </div>
  </div>`;
}

/** Quiz auswerten → Empfehlung + „Als Standard übernehmen". */
function _bindMapQuiz() {
  const box = document.getElementById("md-map-quiz"); if (!box) return;
  const val = (n) => (box.querySelector(`input[name=${n}]:checked`) || {}).value;
  const res = document.getElementById("md-quiz-result"), txt = document.getElementById("md-quiz-text"), btn = document.getElementById("md-quiz-apply");
  const empfehlung = () => {
    const q1 = val("qz1"), q2 = val("qz2"), q3 = val("qz3");
    if (!q1 || !q2 || !q3) return null;
    if (q1 === "web") return { key: q3 === "abgedeckt" ? "free_satellite" : "osm", text: t("quiz.r.web", "Für die Web-Karte nimmt der Export ohnehin nur Kacheln ohne Schlüssel: „Satellit (kostenlos)“, wo es Luftbilder gibt, sonst OpenStreetMap. Kostenlos, erlaubt, Nennung ist drin.") };
    if (q3 === "abgedeckt") return { key: "free_satellite", text: t("quiz.r.frei", "„Satellit (kostenlos)“: amtliche Luftbilder, schärfer als Mapbox, kein Schlüssel — und du darfst alles veröffentlichen, auch monetarisiert. Nur die Nennung im Bild muss bleiben.") };
    if (q2 === "komm") return { key: "maptiler_satellite", text: t("quiz.r.maptiler_komm", "Außerhalb der kostenlosen Abdeckung: MapTiler-Satellit mit eigenem Schlüssel — für einen monetarisierten Kanal der Flex-Tarif (ca. 30 $/Monat), Videos bis 100.000 Abonnenten erlaubt. Ohne Satellit tut es auch die kostenlose OpenFreeMap-Karte mit Gelände.") };
    if (q2 === "oeff") return { key: "maptiler_satellite", text: t("quiz.r.maptiler_oeff", "Außerhalb der kostenlosen Abdeckung: MapTiler-Satellit mit kostenlosem Schlüssel (nicht-kommerziell, Videos bis 100.000 Abonnenten erlaubt). Ohne Satellit: die kostenlose OpenFreeMap-Karte mit Gelände.") };
    return { key: "maptiler_satellite", text: t("quiz.r.privat", "Nur für dich: alles geht — auch Mapbox mit Token. Am einfachsten: MapTiler-Satellit (kostenloser Schlüssel) oder, wo es Luftbilder gibt, „Satellit (kostenlos)“.") };
  };
  const zeige = () => {
    const e = empfehlung();
    if (!e) { res.hidden = true; return; }
    res.hidden = false;
    txt.innerHTML = `<strong>${t("quiz.empfehlung", "Empfehlung")}: ${(typeof mapStyleLabel === "function") ? mapStyleLabel(e.key) : e.key}</strong><br>${e.text}`;
    btn.textContent = t("quiz.apply", "Als Standard übernehmen");
    btn.onclick = () => { const sel = document.getElementById("md-map-default"); if (sel) { sel.value = e.key; } toast(t("quiz.applied", "Übernommen — beim Speichern wird es der Standard."), "success"); };
  };
  box.querySelectorAll("input[type=radio]").forEach(r => r.addEventListener("change", zeige));
}
window.rzRightsTableHtml = rzRightsTableHtml;
window.rzMapQuizHtml = rzMapQuizHtml;

/** Kennungen (`grund`) aus core/bibliothek.py bzw. app.py als Satz in der
 *  Sprache des Nutzers. Vorher landete z. B. „kein_schreibrecht" roh im Toast. */
function _bibGrundText(r) {
  if (!r) return "?";
  if (r.cloud) {
    return t("bib.cloud_abgelehnt", "Dieser Ordner gehört zu {dienst} und ist deshalb nicht möglich.").replace("{dienst}", r.cloud);
  }
  const g = r.grund || "";
  // Doppelstart-Ablehnung bringt ihren (übersetzten) Text schon mit.
  if ((g === "laeuft_bereits" || g === "umzug_laeuft") && r.error) return r.error;
  const m = {
    keine_bibliothek: t("bib.keine_bibliothek_dort", "In diesem Ordner liegt keine GPS-Studio-Bibliothek."),
    kein_ordner: t("bib.g_kein_ordner", "Das ist kein Ordner."),
    eltern_fehlt: t("bib.g_eltern_fehlt", "Den übergeordneten Ordner gibt es nicht."),
    kein_schreibrecht: t("bib.g_kein_schreibrecht", "Dort darf GPS Studio nicht schreiben."),
    ziel_nicht_leer: t("bib.g_ziel_nicht_leer", "Der Zielordner ist nicht leer."),
    ziel_in_quelle: t("bib.g_ziel_in_quelle", "Der Zielordner liegt innerhalb der bisherigen Bibliothek."),
    kopie_unvollstaendig: t("bib.g_kopie_unvollstaendig", "Die Kopie blieb unvollständig — es wurde nichts geändert."),
    sicherung_fehlt: t("bib.g_sicherung_fehlt", "Diese Sicherung gibt es nicht mehr."),
    sicherung_unmoeglich: t("bib.g_sicherung_unmoeglich", "Es ließ sich keine Sicherung anlegen — deshalb wurde abgebrochen."),
    db_unlesbar: t("bib.g_db_unlesbar", "Die kopierte Datenbank war nicht lesbar — der bisherige Bestand bleibt liegen."),
    nicht_wegraeumbar: t("bib.g_nicht_wegraeumbar", "Der alte Ordner ließ sich nicht wegräumen."),
  };
  return m[g] || r.error || g || "?";
}

async function openSettingsModal(reiter) {
  // 12.09.2026 — Aufruf mit Reiter-Namen ("bibliothek") öffnet den Dialog dort.
  // Der Reiter-Wähler unten liest denselben Merkschlüssel.
  if (reiter) { try { window.localStorage.setItem("rz_settings_tab", String(reiter)); } catch (_) {} }
  const meta = i18nMeta();
  const available = meta.available || [];
  const { current } = _settingsStand();

  const langOptions = [
    `<option value="auto"${current === "auto" ? " selected" : ""}>${t("settings.language.auto")} (${meta.system_locale})</option>`,
    ...available.map(l =>
      `<option value="${l.code}"${current === l.code ? " selected" : ""}>${l.native_label}</option>`
    ),
  ].join("");

  // Aktueller Mapbox-Token-Status
  const tokInfo = await api().mapbox_token_info();
  const currentTok = (_settingsCache && _settingsCache.mapbox_token) || "";
  const tokenStatusLabel = tokInfo.is_user_token
    ? `<span style="color:var(--success)">●</span> ${t("settings.mapbox.user_active")}`
    : `<span style="color:var(--text-muted)">●</span> ${t("settings.mapbox.default_active")}`;

  // Renderqualität (v0.9.245), OSM-Zwang (v0.9.247) und Adress-Suche (v0.9.338)
  // kommen aus `_settingsStand()` — derselben Quelle, aus der auch der
  // Speichern-Handler liest.
  const { rqFmt, rqJq, rqCodec, rqCrf, rqPreset, forceOsm, geoEnabled, geoProvider,
          updateCheck, lernenTeilen, startFortsetzen, startMaximiert, maptilerKey, dkKey, fiKey, linzKey, mapStyleDefault, tileCacheMb, previewQuality } = _settingsStand();
  const tcInfo = await api().tile_cache_info().catch(() => ({ bytes: 0 }));
  const tcMb = Math.round((tcInfo.bytes || 0) / 1048576);
  const _sel = (a, b) => (a === b ? " selected" : "");
  const hasTok = !!(currentTok && currentTok.startsWith("pk."));
  // v0.9.287 — Eigene Standardwerte für neue Tracks (Marc-Wunsch)
  const udInfo = await api().get_user_defaults_info().catch(() => ({ has_custom: false }));

  openModal({
    title: t("settings.title"),
    body: `
      <!-- 03.09.2026 (Marc: „viel zu unübersichtlich") — Reiter statt einer
           langen Liste. Alle Element-IDs bleiben, der Speichern-Handler liest
           sie unverändert; versteckte Reiter bleiben im DOM. -->
      <div class="set-tabs" role="tablist">
        <button type="button" class="set-tab" data-tab="allgemein">${t("settings.tab.allgemein", "Allgemein")}</button>
        <button type="button" class="set-tab" data-tab="karten">${t("settings.tab.karten", "Karten")}</button>
        <button type="button" class="set-tab" data-tab="adressen">${t("settings.tab.adressen", "Adressen")}</button>
        <button type="button" class="set-tab" data-tab="export">${t("settings.tab.export", "Qualität & Export")}</button>
        <button type="button" class="set-tab" data-tab="standard">${t("settings.tab.standard", "Standardwerte")}</button>
        <button type="button" class="set-tab" data-tab="bibliothek">${t("settings.tab.bibliothek", "Bibliothek & Cloud")}</button>
      </div>

      <div class="set-panel" data-panel="allgemein" hidden>
      <p class="muted" style="margin-bottom:4px">${t("settings.language")}</p>
      <select id="md-lang" style="width:100%;">${langOptions}</select>
      <p class="muted" style="margin-top:6px; font-size:11px;">${t("settings.language.help")}</p>
        <!-- v0.9.530 — Update-Prüfung abschaltbar: aus heißt, die
             App baut von sich aus KEINE Verbindung mehr auf (kein stiller
             Fallback). Der manuelle Knopf im Über-Dialog nutzt force=true. -->
        <label style="display:flex; align-items:center; gap:8px; margin-top:16px; font-size:12.5px; cursor:pointer;">
          <input type="checkbox" id="md-update-check" ${updateCheck ? "checked" : ""}>
          <span>${t("settings.update_check.label", "Beim Start nach einer neuen Version suchen")}</span>
        </label>
        <p class="muted" style="margin-top:2px; font-size:11px; line-height:1.5; padding-left:24px;">${t("settings.update_check.help", "Aus heißt: die App baut von sich aus keine Verbindung ins Netz auf.")}</p>
        <!-- 24.10.2026 (Marc: „über Teilen lernen“) — nur mit Zustimmung, Standard aus (core/lernen.py) -->
        <label style="display:flex; align-items:center; gap:8px; margin-top:12px; font-size:12.5px; cursor:pointer;">
          <input type="checkbox" id="md-lernen-teilen" ${lernenTeilen ? "checked" : ""}>
          <span>${t("settings.lernen_teilen.label", "Logbuch-Korrekturen anonym teilen, damit die Erkennung für alle besser wird")}</span>
        </label>
        <p class="muted" style="margin-top:2px; font-size:11px; line-height:1.5; padding-left:24px;">${t("settings.lernen_teilen.help", "Wenn du die Art eines Logbuch-Eintrags änderst oder bestätigst, gehen nur Zahlen dazu an reisezoom.com: Tempo, Stillstand, Steigung, Wegart und die richtige Art. Keine Orte, keine Uhrzeiten, keine Namen. Daraus lernt die Erkennung; das verbesserte Modell kommt mit den Updates zurück.")}</p>
        <!-- 02.09.2026 (Marc: „die App merkt sich den Stand nicht beim
             Schließen, sondern startet immer wieder im Archiv"). -->
        <label style="display:flex; align-items:center; gap:8px; margin-top:12px; font-size:12.5px; cursor:pointer;">
          <input type="checkbox" id="md-start-weiter" ${startFortsetzen ? "checked" : ""}>
          <span>${t("settings.start_weiter.label", "Beim Start dort weitermachen, wo ich aufgehört habe")}</span>
        </label>
        <p class="muted" style="margin-top:2px; font-size:11px; line-height:1.5; padding-left:24px;">${t("settings.start_weiter.help", "Öffnet das zuletzt bearbeitete Projekt mit seiner Tour und im selben Modul. Aus = die App startet im Archiv.")}</p>
        <!-- 16.11.2026 (Nutzer-Meldung Windows: „eine Fullscreen-Lösung beim Start wäre super“) -->
        <label style="display:flex; align-items:center; gap:8px; margin-top:12px; font-size:12.5px; cursor:pointer;">
          <input type="checkbox" id="md-start-maxi" ${startMaximiert ? "checked" : ""}>
          <span>${t("settings.start_maxi.label", "Beim Start den ganzen Bildschirm nutzen")}</span>
        </label>
        <p class="muted" style="margin-top:2px; font-size:11px; line-height:1.5; padding-left:24px;">${t("settings.start_maxi.help", "Das Fenster öffnet maximiert. Aus = es öffnet so groß und dort, wo du es zuletzt hattest. Gilt ab dem nächsten Start.")}</p>
        <!-- 13.10.2026 — Kommandozeile gpsstudio (core/cli.py): Touren suchen, Videos und Kartenbilder aus Skripten -->
        <details class="set-fortgeschritten" style="margin-top:16px;">
          <summary style="cursor:pointer; font-size:12.5px; font-weight:600;">${t("settings.advanced", "Für Fortgeschrittene")}</summary>
          <p class="muted" style="margin-top:8px; font-size:11.5px; line-height:1.5;">${t("settings.cli.help", "Mit der Kommandozeile machen Skripte und andere Programme Videos und Kartenbilder deiner Touren — ohne dass jemand klickt. Beispiel: gpsstudio render \"Gantrisch\" --template landscape --out video.mp4")}</p>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:6px;">
            <button type="button" class="btn btn-sm" id="md-cli-einrichten">${rzIcon ? rzIcon("square-terminal", { size: 14 }) : ""} ${t("settings.cli.setup", "Kommandozeile einrichten")}</button>
            <a href="#" class="md-about-link" id="md-cli-hilfe">${t("settings.cli.manual", "Anleitung im Handbuch")}</a>
          </div>
          <p class="muted" id="md-cli-stand" style="margin-top:6px; font-size:11px; line-height:1.5;"></p>
          <!-- 13.10.2026 — MCP-Server (core/mcp_server.py): KI-Assistenten suchen Touren und lassen Videos rendern -->
          <p class="muted" style="margin-top:14px; font-size:11.5px; line-height:1.5;">${t("settings.mcp.help", "Für KI-Assistenten (MCP): Claude und andere KI-Programme können deine Touren suchen und Videos oder Kartenbilder machen lassen — alles bleibt auf deinem Rechner, das Archiv wird nur gelesen. Erst die Kommandozeile einrichten, dann die Einstellung ins KI-Programm übernehmen.")}</p>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:6px;">
            <button type="button" class="btn btn-sm" id="md-mcp-kopieren">${rzIcon ? rzIcon("copy", { size: 14 }) : ""} ${t("settings.mcp.copy", "Einstellung für KI-Programme kopieren")}</button>
          </div>
        </details>
      </div>

      <div class="set-panel" data-panel="karten" hidden>
        <!-- 03.09.2026 (Marc): Karten weiter unterteilt, mit ausführlichen Hilfetexten. -->
        <div class="set-subtabs" data-group="karten">
          <button type="button" class="set-subtab" data-subtab="ueberblick">${t("settings.maps.sub.ueberblick", "Überblick")}</button>
          <button type="button" class="set-subtab" data-subtab="kostenlos">${t("settings.maps.sub.kostenlos", "Kostenlose Quellen")}</button>
          <button type="button" class="set-subtab" data-subtab="maptiler">MapTiler</button>
          <button type="button" class="set-subtab" data-subtab="mapbox">Mapbox</button>
          <button type="button" class="set-subtab" data-subtab="laender">${t("settings.maps.sub.laender", "Länder-Schlüssel")}</button>
          <button type="button" class="set-subtab" data-subtab="speicher">${t("settings.maps.sub.speicher", "Speicher & Test")}</button>
        </div>

        <div class="set-subpanel" data-subpanel="ueberblick" hidden>
          <!-- 03.09.2026 (Marc: „auf den ersten Blick erkennen, welchen Typ man wählen soll")
               — Rechte-Tabelle + „Was passt zu dir?" statt Fließtext. -->
          <p class="set-help" style="margin-bottom:8px;">${t("rights.intro", "Was darfst du mit welcher Karte? Nennung der Quelle steht immer automatisch im Bild und bleibt drin.")}</p>
          ${rzRightsTableHtml()}
          ${rzMapQuizHtml()}
          <label class="field-label" for="md-map-default" style="font-size:12px; margin-top:14px;">${t("settings.maps.default", "Standard-Kartenstil für neue Projekte")}</label>
          <select id="md-map-default" style="width:100%;">${(typeof mapStyleOptionsHtml === "function") ? mapStyleOptionsHtml(mapStyleDefault) : ""}</select>
          <p class="set-help" style="margin-top:4px;">${t("settings.maps.default_help", "Bestehende Projekte behalten ihren Stil; sie lassen sich im Animator bzw. in der Tour-Map umstellen.")}</p>
          <!-- 07.09.2026 (Marc, Masca 2): Vorschau-Qualität — nur das Fenster, nie das Video -->
          <label class="field-label" for="md-preview-quality" style="font-size:12px; margin-top:14px;">${t("settings.preview_quality", "Vorschau-Qualität (nur im Fenster)")}</label>
          <select id="md-preview-quality" style="width:100%;">
            <option value="voll"${_sel(previewQuality, "voll")}>${t("settings.preview_quality.voll", "voll — wie das Video")}</option>
            <option value="flott"${_sel(previewQuality, "flott")}>${t("settings.preview_quality.flott", "flott — weniger Kacheln, Gelände eine Stufe gröber")}</option>
            <option value="schnell"${_sel(previewQuality, "schnell")}>${t("settings.preview_quality.schnell", "schnell — dazu halbe Auflösung, ohne Schlagschatten")}</option>
          </select>
          <p class="set-help" style="margin-top:4px;">${t("settings.preview_quality.help", "Ruckelt die Vorschau (viele Kacheln, Gelände, Retina), hilft «flott» oder «schnell». Video und Standbild rendern immer in voller Qualität; Kamera, Strecke und Overlays bleiben identisch.")}</p>
        </div>

        <div class="set-subpanel" data-subpanel="kostenlos" hidden>
          ${rzTermsDisclaimerHtml()}
          ${rzTermsLinksHtml(["osm_copyright", "osm_tile_policy", "openfreemap", "openmaptiles", "aws_terrain", "nasa_gibs", "dl_de_by", "dl_de_zero", "cc_by_4", "ign_es", "ign_fr", "swisstopo", "basemap_at", "pdok", "gsi_jp", "usgs"])}
          <p class="set-help">${t("settings.maps.help.frei1", "„Satellit (kostenlos)“ nimmt die amtlichen Luftbilder der Landesvermessungen — oft schärfer als Mapbox (20–50 cm Bodenauflösung). Die App wählt die Quelle anhand der Lage deines Tracks, du musst nichts einstellen. Dabei sind: 15 deutsche Bundesländer (Baden-Württemberg fehlt), Österreich, Schweiz, Luxemburg, Niederlande, Frankreich, Spanien mit Kanaren, Portugal, Italien, Tschechien, Polen, Estland, Japan und die USA.")}</p>
          <p class="set-help">${t("settings.maps.help.frei2", "Liegt der Track außerhalb dieser Abdeckung (etwa Skandinavien, Großbritannien, Kanada), weicht die App auf die OpenFreeMap-Karte mit Gelände aus — für Satellit dort MapTiler nehmen. An deutschen Landesgrenzen werden die Nachbarländer übereinandergelegt, damit kein Streifen leer bleibt.")}</p>
          <p class="set-help">${t("settings.maps.help.frei3", "OpenFreeMap (Liberty, Bright, Positron) sind Vektorkarten aus OpenStreetMap-Daten — kostenlos, ohne Schlüssel, ohne Limit, kommerziell erlaubt. OpenStreetMap, OpenTopoMap, CyclOSM und Humanitarian sind Kachelkarten von Freiwilligen: kostenlos, aber bitte nicht massenhaft rendern; der Zwischenspeicher hilft dabei.")}</p>
          <p class="set-help">${t("settings.maps.help.frei4", "Für alle kostenlosen Quellen gilt: Videos dürfen veröffentlicht werden, auch monetarisiert. Bedingung ist die Nennung im Bild, die die App automatisch setzt — bitte nicht wegschneiden.")}</p>
        </div>

        <div class="set-subpanel" data-subpanel="maptiler" hidden>
          ${rzTermsDisclaimerHtml()}
          ${rzTermsLinksHtml(["maptiler_terms", "maptiler_pricing"])}
          <p class="set-help">${t("settings.maps.help.maptiler1", "MapTiler liefert Satellitenbilder und Gelände für die ganze Welt aus einer Hand — die Ergänzung dort, wo es kein amtliches Luftbild gibt. Der Schlüssel ist kostenlos, ohne Kreditkarte, in drei Minuten geholt: Konto auf cloud.maptiler.com anlegen, Bestätigungs-Mail klicken, links „API Keys“ öffnen, den vorhandenen Schlüssel kopieren und unten einfügen.")}</p>
          <p class="set-help">${t("settings.maps.help.maptiler2", "Wichtig: Beim Schlüssel das Feld „Allowed HTTP origins“ leer lassen. Trägst du dort eine Website ein, sperrt MapTiler den Render aus, der ohne Browser-Adresse läuft — die Vorschau ginge, das Video bliebe schwarz.")}</p>
          <p class="set-help">${t("settings.maps.help.maptiler3", "Gratistarif: 100.000 Kachelabrufe pro Monat, das reicht für viele Renders — aber nur nicht-kommerzielle Nutzung. Für einen monetarisierten Kanal ist der Flex-Tarif (ca. 30 $/Monat) gedacht. Videos für Kanäle bis 100.000 Abonnenten sind laut MapTiler Cloud Terms §5 erlaubt, darüber vorher bei MapTiler nachfragen.")}</p>
          <p class="muted" style="margin:14px 0 4px;">${t("settings.maptiler.label", "MapTiler-Schlüssel")}</p>
          <input type="text" id="md-maptiler-key" class="rz-schluessel" autocomplete="off" spellcheck="false" style="width:100%; font-family:ui-monospace,Menlo,monospace; font-size:11.5px;"
                 placeholder="${t("settings.maptiler.placeholder", "API-Key aus cloud.maptiler.com")}" value="${(maptilerKey || "").replace(/"/g, '&quot;')}">
          <p class="muted" style="margin-top:6px; font-size:11px; line-height:1.5;">
            <a href="#" id="md-maptiler-help-link" style="color:var(--accent); text-decoration:underline; cursor:pointer">${t("settings.maptiler.help_link", "Wie bekomme ich einen Schlüssel?")}</a>
            &nbsp;·&nbsp;<a href="#" id="md-maptiler-link" style="color:var(--accent); text-decoration:underline; cursor:pointer">cloud.maptiler.com</a>
          </p>
        </div>

        <div class="set-subpanel" data-subpanel="laender" hidden>
          ${rzTermsDisclaimerHtml()}
          <p class="set-help">${t("settings.laender.intro", "Einige Länder geben ihre amtlichen Luftbilder frei, verlangen aber einen eigenen, kostenlosen Schlüssel je Nutzer. Trägst du ihn hier ein, nimmt „Satellit (kostenlos)“ dort automatisch das Landesluftbild statt Sentinel-2 — in Vorschau und Video, nicht in den Web-Karten-Exporten. Der Schlüssel bleibt auf diesem Rechner (die Kacheln laufen über den Zwischenspeicher der App). Videos dürfen veröffentlicht werden, die Nennung setzt die App.")}</p>
          <p class="muted" style="margin:14px 0 4px;">${t("settings.laender.dk", "Dänemark — Dataforsyningen-Token")} <span class="muted">(${t("settings.laender.dk_hint", "kostenloses Konto auf dataforsyningen.dk → Brugeradministration → Token")})</span></p>
          <input type="text" id="md-dk-key" class="rz-schluessel" autocomplete="off" spellcheck="false" style="width:100%; font-family:ui-monospace,Menlo,monospace; font-size:11.5px;" value="${(dkKey || "").replace(/"/g, '&quot;')}">
          <p class="muted" style="margin:14px 0 4px;">${t("settings.laender.fi", "Finnland — Maanmittauslaitos api-key")} <span class="muted">(${t("settings.laender.fi_hint", "kostenlos per Formular auf maanmittauslaitos.fi, Karttakuvapalvelu WMTS")})</span></p>
          <input type="text" id="md-fi-key" class="rz-schluessel" autocomplete="off" spellcheck="false" style="width:100%; font-family:ui-monospace,Menlo,monospace; font-size:11.5px;" value="${(fiKey || "").replace(/"/g, '&quot;')}">
          <p class="muted" style="margin:14px 0 4px;">${t("settings.laender.nz", "Neuseeland — LINZ-Basemaps-Schlüssel")} <span class="muted">(${t("settings.laender.nz_hint", "kostenlos auf basemaps.linz.govt.nz, der Wert hinter „api=“")})</span></p>
          <input type="text" id="md-linz-key" class="rz-schluessel" autocomplete="off" spellcheck="false" style="width:100%; font-family:ui-monospace,Menlo,monospace; font-size:11.5px;" value="${(linzKey || "").replace(/"/g, '&quot;')}">
          <p class="set-help" style="margin-top:12px;">${t("settings.laender.sweden", "Schweden (Lantmäteriet, CC0) und Norwegen bieten keinen Kacheldienst für Luftbilder an — dort bleibt Sentinel-2 oder MapTiler.")}</p>
        </div>

        <div class="set-subpanel" data-subpanel="mapbox" hidden>
          ${rzTermsDisclaimerHtml()}
          ${rzTermsLinksHtml(["mapbox_terms", "mapbox_tos", "google_geo"])}
          <p class="set-help">${t("settings.maps.help.mapbox1", "Mapbox war lange die einzige Kartenquelle der App: Satellit in 3D, Straßen, Outdoor, Hell und Dunkel. Die Stile bleiben — mit eigenem Token (kostenlos, seit Mitte 2026 mit Kreditkarte bei der Registrierung; abgebucht wird im Free-Tier von 50.000 Karten-Loads pro Monat nichts).")}</p>
          <p class="set-help">${t("settings.maps.help.mapbox2", "Der Haken steht im Kleingedruckten: Mapbox erlaubt die Veröffentlichung von Videos mit seinem Kartenmaterial nur mit gekauften Videorechten (Product Terms §1.7 „Print or Video Use“). Privat ansehen darfst du sie; auf YouTube, Instagram oder deiner Website nicht ohne Zukauf. Die App sperrt deshalb nichts, erinnert dich aber vor einem Video-Render mit Mapbox-Stil einmal je Sitzung daran.")}</p>
          <p class="set-help">${t("settings.maps.help.mapbox3", "Token holen: Konto auf account.mapbox.com anlegen, Bestätigungs-Mail klicken, im Dashboard „Access tokens“ öffnen, den „Default public token“ (beginnt mit pk.eyJ…) kopieren und unten einfügen. Public-Tokens sind nicht geheim, aber gib sie trotzdem nicht weiter.")}</p>
          <p class="muted" style="margin:14px 0 4px; display:flex; justify-content:space-between; align-items:baseline;">
            <span>${t("settings.mapbox.label")}</span>
            <span style="font-size:11px">${tokenStatusLabel}</span>
          </p>
          <input type="text" id="md-mapbox-token" class="rz-schluessel" autocomplete="off" spellcheck="false" style="width:100%; font-family:ui-monospace,Menlo,monospace; font-size:11.5px;"
                 placeholder="pk.eyJ1Ijoi..." value="${currentTok.replace(/"/g, '&quot;')}">
          <p class="muted" style="margin-top:6px; font-size:11px;">
            <a href="#" id="md-mapbox-help-link" style="color:var(--accent); text-decoration:underline; cursor:pointer">${t("settings.mapbox.help_link")}</a>
            &nbsp;·&nbsp;<a href="#" id="md-mapbox-usage-link" style="color:var(--accent); text-decoration:underline; cursor:pointer">${t("settings.mapbox.usage_link")}</a>
          </p>
          <p class="muted" style="margin-top:2px; font-size:11px;">${t("settings.mapbox.usage_hint")}</p>
        </div>

        <div class="set-subpanel" data-subpanel="speicher" hidden>
          <p class="set-help">${t("settings.maps.help.speicher1", "Der Kachel-Zwischenspeicher hält geladene Kartenkacheln auf der Platte (ab Werk im App-Ordner, der Ort lässt sich unten ändern). Vorschau und Render teilen ihn sich: Der zweite Render derselben Gegend geht spürbar schneller, die Server der Landesvermessungen und von OpenStreetMap werden geschont — deren Nutzungsbedingungen verlangen so einen Speicher sogar. Mapbox-Kacheln werden nicht gespeichert.")}</p>
          <p class="set-help">${t("settings.maps.help.speicher2", "Die Größe ist eine Obergrenze: Läuft der Speicher voll, fliegen die ältesten Kacheln zuerst. 2 GB sind ein guter Wert; 0 schaltet ihn aus. „Leeren“ hilft, wenn eine Gegend neu befliegen wurde und du die frischen Bilder sehen willst.")}</p>
          <p class="muted" style="margin:14px 0 4px; display:flex; justify-content:space-between; align-items:baseline;">
            <span>${t("settings.tilecache.label", "Kachel-Zwischenspeicher (Render)")}</span>
            <span style="font-size:11px" id="md-tc-size">${t("settings.tilecache.size", "{mb} MB belegt").replace("{mb}", String(tcMb))}</span>
          </p>
          <div style="display:flex; gap:8px; align-items:center;">
            <input type="number" id="md-tc-mb" min="0" max="20000" step="256" value="${tileCacheMb}" style="width:110px;">
            <span class="muted" style="font-size:11px;">MB</span>
            <button class="btn" id="md-tc-clear" type="button" style="margin-left:auto;">${t("settings.tilecache.clear", "Leeren")}</button>
          </div>
          <!-- 28.11.2026 (Marc: „sollten wir nicht eine einstellung bauen, dass man das in den einstellungen einstellen kann?“) —
               eigener Speicherort, z. B. eine externe Platte, wenn die interne voll ist -->
          <p class="muted" style="margin:14px 0 4px;">${t("settings.tilecache.ort", "Speicherort")}</p>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <code id="md-tc-ort" style="flex:1 1 220px; min-width:0; overflow-wrap:anywhere; font-size:11px;">${String(tcInfo.ort || tcInfo.standard_dir || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))}</code>
            <button class="btn" id="md-tc-ort-waehlen" type="button">${t("settings.tilecache.ort_waehlen", "Ordner wählen …")}</button>
            <button class="btn btn-subtle" id="md-tc-ort-standard" type="button" ${tcInfo.ort ? "" : "hidden"}>${t("settings.tilecache.ort_standard", "Standard")}</button>
          </div>
          <label style="display:flex; align-items:center; gap:8px; margin-top:6px; font-size:12.5px; cursor:pointer;">
            <input type="checkbox" id="md-tc-ort-mit" checked>
            <span>${t("settings.tilecache.ort_mitnehmen", "Vorhandene Kacheln mitnehmen")}</span>
          </label>
          <p class="set-help" id="md-tc-ort-fehlt" style="color:var(--warn, #d08a00);" ${tcInfo.fehlt ? "" : "hidden"}>${t("settings.tilecache.ort_fehlt", "Der Ordner ist gerade nicht erreichbar (Platte nicht angesteckt?). Die App lädt die Kacheln so lange ohne Zwischenspeicher aus dem Netz und legt nichts auf der internen Platte an.")}</p>
          <p class="set-help">${t("settings.maps.help.speicher_ort", "Läuft die interne Platte voll, leg den Speicher auf eine externe Platte. Die App legt dort den Ordner „GPS-Studio-Kachelspeicher“ an. Ist die Platte einmal nicht angesteckt, geht alles weiter, nur ohne Zwischenspeicher.")}</p>
          <p class="set-help" style="margin-top:18px;">${t("settings.maps.help.test", "Nur zum Testen: „OSM erzwingen“ lässt die App laufen, als wäre kein Mapbox-Token da — Mapbox-Stile weichen dann auf „Satellit (kostenlos)“ aus. Der Token bleibt gespeichert. So siehst du, was ein Nutzer ohne Token bekommt.")}</p>
          <label style="display:flex; align-items:center; gap:8px; margin-top:6px; font-size:12.5px; cursor:pointer;">
            <input type="checkbox" id="md-force-osm" ${forceOsm ? "checked" : ""}>
            <span>${t("settings.force_osm.label")}</span>
          </label>
        </div>
      </div>

      <div class="set-panel" data-panel="adressen" hidden>
        <p class="muted" style="margin-bottom:6px; font-weight:600; color:var(--text);">${t("settings.geocode.title", "Adress-Suche (Geotagger)")}</p>
        <p class="muted" style="font-size:11px; line-height:1.5; margin-bottom:10px;">${t("settings.geocode.intro", "Beim Taggen kann die App zu jedem Foto-Standort die Adresse (Ort, Land, Straße) ermitteln und ins Foto schreiben. Das fragt online bei einem Karten-Dienst an.")}</p>
        <label style="display:flex; align-items:center; gap:8px; font-size:12.5px; cursor:pointer;">
          <input type="checkbox" id="md-geo-enabled" ${geoEnabled ? "checked" : ""}>
          <span>${t("settings.geocode.enabled", "Adressen automatisch suchen (online)")}</span>
        </label>
        <p class="muted" style="margin:2px 0 10px; font-size:11px; line-height:1.5; padding-left:24px;">${t("settings.geocode.enabled_help", "Aus = es wird gar nichts ins Internet gefunkt. Du kannst Adressen dann nur von Hand eintippen.")}</p>
        <label class="field-label" for="md-geo-provider" style="font-size:12px;">${t("settings.geocode.provider", "Anbieter")}</label>
        <select id="md-geo-provider" style="width:100%;" ${geoEnabled ? "" : "disabled"}>
          <option value="auto"${geoProvider === "auto" ? " selected" : ""}>${t("settings.geocode.prov_auto", "Automatisch (empfohlen)")}</option>
          <option value="mapbox"${geoProvider === "mapbox" ? " selected" : ""}>${t("settings.geocode.prov_mapbox", "Mapbox (schnell, braucht Token)")}</option>
          <option value="photon"${geoProvider === "photon" ? " selected" : ""}>${t("settings.geocode.prov_photon", "Photon / Komoot (OSM, kein Token)")}</option>
          <option value="nominatim"${geoProvider === "nominatim" ? " selected" : ""}>${t("settings.geocode.prov_nominatim", "Nominatim / OpenStreetMap (kein Token, langsam)")}</option>
        </select>
        <div class="muted" style="font-size:11px; line-height:1.6; margin-top:8px;">
          <p style="margin:0 0 4px;"><b>${t("settings.geocode.prov_auto", "Automatisch")}:</b> ${t("settings.geocode.help_auto", "nimmt Photon (OpenStreetMap, kein Token). Mapbox nur, wenn du es hier ausdrücklich wählst und ein Token hinterlegt ist.")}</p>
          <p style="margin:0 0 4px;"><b>Mapbox:</b> ${t("settings.geocode.help_mapbox", "am schnellsten (~10 Abfragen/Sek, 100k/Monat gratis). Nutzt deinen Mapbox-Token von oben.")}</p>
          <p style="margin:0 0 4px;"><b>Photon:</b> ${t("settings.geocode.help_photon", "OpenStreetMap-Daten über Komoot, kein Token nötig, recht flott.")}</p>
          <p style="margin:0;"><b>Nominatim:</b> ${t("settings.geocode.help_nominatim", "direkt von OpenStreetMap, kein Token, aber nur ~1 Abfrage/Sekunde — bei vielen Fotos langsamer.")}</p>
        </div>
      </div>

      <div class="set-panel" data-panel="export" hidden>
        <p class="muted" style="margin-bottom:8px; font-weight:600; color:var(--text);">${t("settings.render.title")}</p>

        <label class="field-label" for="md-rq-fmt" style="font-size:12px;">${t("settings.render.frame_format")}</label>
        <select id="md-rq-fmt" style="width:100%;">
          <option value="jpeg"${_sel(rqFmt, "jpeg")}>${t("settings.render.fmt_jpeg")}</option>
          <option value="png"${_sel(rqFmt, "png")}>${t("settings.render.fmt_png")}</option>
        </select>
        <div id="md-rq-jq-row" style="margin-top:8px;${rqFmt === "jpeg" ? "" : "display:none;"}">
          <label class="field-label" for="md-rq-jq" style="font-size:12px; display:flex; justify-content:space-between;">
            <span>${t("settings.render.jpeg_quality")}</span><span id="md-rq-jq-val">${rqJq}</span>
          </label>
          <input type="range" id="md-rq-jq" min="70" max="100" step="1" value="${rqJq}" style="width:100%;">
        </div>

        <label class="field-label" for="md-rq-codec" style="font-size:12px; margin-top:12px; display:block;">${t("settings.render.codec")}</label>
        <select id="md-rq-codec" style="width:100%;">
          <option value="h264"${_sel(rqCodec, "h264")}>${t("settings.render.codec_h264")}</option>
          <option value="h265"${_sel(rqCodec, "h265")}>${t("settings.render.codec_h265")}</option>
          <option value="prores422"${_sel(rqCodec, "prores422")}>${t("settings.render.codec_prores422", "ProRes 422 HQ — Schnitt-Standard (.mov, groß)")}</option>
          <option value="prores"${_sel(rqCodec, "prores")}>${t("settings.render.codec_prores")}</option>
        </select>

        <div id="md-rq-enc-rows" style="${String(rqCodec).startsWith("prores") ? "display:none;" : ""}">
          <div style="margin-top:8px;">
            <label class="field-label" for="md-rq-crf" style="font-size:12px; display:flex; justify-content:space-between;">
              <span>${t("settings.render.crf")}</span><span id="md-rq-crf-val">${rqCrf}</span>
            </label>
            <input type="range" id="md-rq-crf" min="16" max="28" step="1" value="${rqCrf}" style="width:100%;">
            <p class="muted" style="font-size:10.5px; margin-top:2px;">${t("settings.render.crf_hint")}</p>
          </div>
          <label class="field-label" for="md-rq-preset" style="font-size:12px; margin-top:8px; display:block;">${t("settings.render.preset")}</label>
          <select id="md-rq-preset" style="width:100%;">
            <option value="veryfast"${_sel(rqPreset, "veryfast")}>${t("settings.render.preset_veryfast")}</option>
            <option value="fast"${_sel(rqPreset, "fast")}>${t("settings.render.preset_fast")}</option>
            <option value="medium"${_sel(rqPreset, "medium")}>${t("settings.render.preset_medium")}</option>
            <option value="slow"${_sel(rqPreset, "slow")}>${t("settings.render.preset_slow")}</option>
          </select>
        </div>
        <p class="muted" style="margin-top:8px; font-size:11px; line-height:1.5;">${t("settings.render.hint")}</p>
      </div>

      <div class="set-panel" data-panel="standard" hidden>
        <p class="muted" style="margin-bottom:6px; font-weight:600; color:var(--text);">${t("settings.defaults.title")}</p>
        <p class="muted" style="font-size:11px; line-height:1.5; margin-bottom:10px;">${t("settings.defaults.help")}</p>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="btn" id="md-save-defaults">${t("settings.defaults.save")}</button>
          <button class="btn" id="md-reset-defaults"${udInfo && udInfo.has_custom ? "" : " disabled"}>${t("settings.defaults.reset")}</button>
        </div>
        <p class="muted" id="md-defaults-status" style="font-size:11px; margin-top:8px;">${(udInfo && udInfo.has_custom) ? t("settings.defaults.status_custom") : t("settings.defaults.status_factory")}</p>
      </div>

      <!-- Cloud-Archiv (v0.9.515). Nur ein Knopf hierher — der eigentliche
           Dialog lebt in ui/js/cloud.js, damit dieses Fenster nicht weiter
           wächst und die Cloud abtrennbar bleibt.

           ⚠️ Standardmäßig gar nicht da: window.rzCloudSichtbar kommt aus
           cloud_status() und ist aus, solange das Archiv nicht fertig ist
           (Marc, 16.08.2026). Kein halbfertiger Knopf in den Einstellungen. -->
      <!-- Bibliothek (02.09.2026): Ort zeigen und
           wechseln können. Der Umzug verschiebt wirklich — er fängt nicht neu
           an; deshalb steht der Platzbedarf daneben. -->
      <div class="set-panel" data-panel="bibliothek" hidden>
      <div>
        <p class="muted" style="margin-bottom:6px; font-weight:600; color:var(--text);">${t("bib.titel", "Bibliothek")}</p>
        <div class="bib-ort" style="margin:0 0 8px"><code id="md-bib-ort">…</code></div>
        <button class="btn" id="md-bib-umziehen">${t("bib.umziehen", "An anderen Ort verschieben …")}</button>
        <button class="btn" id="md-bib-wechseln">${t("bib.wechseln", "Andere Bibliothek öffnen …")}</button>
        <button class="btn" id="md-bib-bericht" hidden>${t("bib.bericht_zeigen", "Umzugsbericht ansehen")}</button>
        <p class="muted" style="font-size:11px; margin-top:6px;" id="md-bib-platz"></p>
        <div id="md-bib-vorher" hidden></div>

        <!-- 12.09.2026 (Marc: „test- und arbeitsbibliothek sind bei mir eins
             und das ist blöd") — Name, Liste, Sicherung. Wechseln konnte die
             App schon, es fehlte die sichtbare Verwaltung. -->
        <div style="margin-top:16px; border-top:1px solid var(--border); padding-top:12px;">
          <label class="field-label" for="md-bib-name" style="font-size:12px;">${t("bib.name_label", "Name dieser Bibliothek")}</label>
          <div style="display:flex; gap:6px; align-items:center;">
            <input type="text" id="md-bib-name" maxlength="60" style="flex:1;"
                   placeholder="${t("bib.name_platzhalter", "z. B. Arbeit oder Test")}">
            <button class="btn" id="md-bib-name-save">${t("common.save", "Speichern")}</button>
          </div>
          <p class="set-help" style="margin-top:4px;">${t("bib.name_help", "Der Name liegt in der Bibliothek selbst und zieht mit, wenn der Ordner wandert. Er steht oben im Archiv, damit du Test und Arbeit nicht verwechselst.")}</p>

          <p class="muted" style="margin:14px 0 6px; font-weight:600; color:var(--text);">${t("bib.liste_titel", "Bekannte Bibliotheken")}</p>
          <div id="md-bib-liste"></div>
          <p class="set-help" style="margin-top:4px;">${t("bib.liste_help", "„Aus der Liste nehmen“ löscht keine Daten — der Ordner bleibt, die App merkt sich ihn nur nicht mehr.")}</p>

          <p class="muted" style="margin:14px 0 6px; font-weight:600; color:var(--text);">${t("bib.zip_titel", "Sicherung als ZIP")}</p>
          <label style="display:flex; align-items:center; gap:8px; font-size:12.5px; cursor:pointer;">
            <input type="checkbox" id="md-bib-zip-alles">
            <span>${t("bib.zip_alles", "Alles mitnehmen (auch Vorschaubilder und alte Datenbank-Kopien)")}</span>
          </label>
          <label style="display:flex; align-items:center; gap:8px; font-size:12.5px; cursor:pointer; margin-top:4px;" title="${t("bib.zip_vorschau_tip", "Für einen anderen Rechner: Die Vorschaubilder deiner Fotos kommen mit. Dort ZIP entpacken und unter „Andere Bibliothek öffnen“ wählen — die Bilder werden übernommen, nichts muss neu erzeugt werden. Liegt dein Foto-Laufwerk dort unter anderem Namen, fragt die App beim Öffnen der Fotos nach.")}">
            <input type="checkbox" id="md-bib-zip-vorschau">
            <span>${t("bib.zip_vorschau", "Für einen anderen Rechner: Vorschaubilder der Fotos mitnehmen")}</span>
          </label>
          <button class="btn" id="md-bib-zip" style="margin-top:8px;">${t("bib.zip_start", "Sicherung erstellen …")}</button>
          <p class="set-help" style="margin-top:4px;" id="md-bib-zip-hinweis">${t("bib.zip_help", "Ohne Häkchen bleiben Vorschaubilder und die rollierenden Datenbank-Kopien draußen; beides entsteht beim nächsten Öffnen neu. Der Dateiname bekommt einen Zeitstempel, eine vorhandene Sicherung wird nie überschrieben.")}</p>
        </div>

        <!-- 04.10.2026 — Inhaltssuche im Foto-Archiv: an/aus, Modellgröße, Modell und Index löschen.
             Eingeschaltet wird sie meist im Foto-Bereich beim Suchen; hier ist der Ort zum Abschalten (Marc, Q4). -->
        <div style="margin-top:16px; border-top:1px solid var(--border); padding-top:12px;" id="md-inh">
          <p class="muted" style="margin:0 0 6px; font-weight:600; color:var(--text);">🔍 ${t("inhalt.titel", "Inhaltssuche in den Fotos")}</p>
          <p class="set-help" style="margin:0 0 8px;">${t("inhalt.help", "Findet Fotos nach dem, was darauf zu sehen ist — „Sonnenuntergang“, „Hund am Strand“ — in jeder Sprache. Ein Bildmodell (SigLIP 2) schaut dafür einmal jedes Foto an, nur auf diesem Rechner. Der Index liegt in der Bibliothek und zieht mit ihr um; das Modell wird je Rechner einmal geladen.")}</p>
          <label style="display:flex; align-items:center; gap:8px; font-size:12.5px; cursor:pointer;">
            <input type="checkbox" id="md-inh-an"><span>${t("inhalt.an", "Inhaltssuche eingeschaltet")}</span>
          </label>
          <label class="field-label" for="md-inh-variante" style="font-size:12px; margin-top:8px;">${t("inhalt.variante", "Modell")}</label>
          <select id="md-inh-variante" class="lib-select" style="max-width:100%"></select>
          <p class="set-help" style="margin-top:4px;">${t("inhalt.variante_help", "„Standard“ reicht für die meisten Suchen. „Groß“ versteht vor allem Deutsch und Spanisch besser, ist aber dreimal so groß und erfasst die Fotos etwa sechsmal langsamer. Beim Wechsel wird neu erfasst; der alte Index bleibt, bis du ihn löschst.")}</p>
          <p class="set-help" id="md-inh-stand" style="margin-top:6px;"></p>
          <button class="btn" id="md-inh-loeschen" style="margin-top:4px;">${t("inhalt.loeschen", "Modell und Index löschen")}</button>
          <!-- 06.10.2026 (Marc: „mehr Infos, die man öffnen kann, oder auf eine FAQ im Handbuch leiten … vor allem, was
               passiert, wenn ich eine neue Version der App draufkopiere") -->
          <details class="anim-mehr" id="md-inh-mehr" style="margin-top:10px;">
            <summary>${t("inhalt.mehr_titel", "Wie funktioniert das? Was passiert bei einem Update?")}</summary>
            <ul class="set-help md-inh-liste">
              <li>${t("inhalt.mehr_modell", "Das Modell (SigLIP 2 von Google, offen, Apache-Lizenz) wird einmal heruntergeladen und läuft nur auf diesem Rechner — kein Foto verlässt ihn.")}</li>
              <li>${t("inhalt.mehr_wo", "Das Modell liegt im App-Ordner (Mac: ~/Library/Application Support/Reisezoom GPS Studio/inhaltssuche), der Index in deiner Bibliothek (Ordner inhaltsindex).")}</li>
              <li><b>${t("inhalt.mehr_update_titel", "Neue App-Version draufkopiert?")}</b> ${t("inhalt.mehr_update", "Nichts geht verloren: Modell und Index liegen nicht in der App, die neue Version findet beide. Nur wenn eine Version ein anderes Modell mitbringt, lädt sie es einmal und erfasst die Fotos neu.")}</li>
              <li>${t("inhalt.mehr_wann", "Erfasst wird im Hintergrund, schon während des Einlesens; während ein Video rendert, pausiert es. Den Stand siehst du hier und im Archiv unter Fotos (Zeile mit 🔍).")}</li>
            </ul>
            <button class="btn btn-ghost btn-sm" id="md-inh-faq" type="button">📖 ${t("inhalt.faq_link", "Mehr dazu im Handbuch")}</button>
          </details>
        </div>
      </div>

      ${window.rzCloudStillgelegt ? `
      <div style="margin-top:18px; border-top:1px solid var(--border); padding-top:14px;">
        <p class="muted" style="margin-bottom:6px">${t("cloud.titel", "Cloud-Archiv")}</p>
        <p class="muted" style="font-size:11px; margin:0;">${t("cloud.stillgelegt",
          "Das Cloud-Archiv ist zurzeit stillgelegt, während die Tour-Bibliothek umgebaut wird. Bereits hochgeladene Daten bleiben unangetastet — die Cloud kommt danach zurück.")}</p>
      </div>` : ""}
      ${!window.rzCloudSichtbar ? "" : (() => {
        // 25.09.2026 (Klicktest CL-01): derselbe Stand wie ☁-Anzeige und Cloud-Dialog
        // (cloud_status, Marker-Datei) — hier stand sonst immer nur „einrichten …“.
        const cz = window.rzCloudZustand || {};
        const verbunden = !!cz.eingerichtet;
        return `
      <div style="margin-top:18px; border-top:1px solid var(--border); padding-top:14px;">
        <p class="muted" style="margin-bottom:6px">${t("cloud.titel", "Cloud-Archiv")}</p>
        ${verbunden ? `<p style="font-size:12.5px; margin:0 0 8px;">✓ ${t("cloud.verbunden_mit", "Verbunden mit")} <code>${String(cz.adresse || "—").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))}</code></p>` : ""}
        <button class="btn" id="md-cloud">${verbunden ? t("cloud.verwalten", "Cloud-Archiv verwalten …") : t("cloud.oeffnen", "Cloud-Archiv einrichten …")}</button>
        ${verbunden ? "" : `<p class="muted" style="font-size:11px; margin-top:6px;">${t("cloud.optional", "Das ist freiwillig. Ohne Cloud arbeitet die App wie bisher, alles bleibt lokal.")}</p>`}
      </div>`;
      })()}
      </div>

    `,
    footer: `
      <button class="btn" id="md-cancel-set">${t("common.cancel")}</button>
      <button class="btn btn-primary" id="md-ok-set">${t("common.save")}</button>
    `,
  });

  // Die Verdrahtung liegt in einer eigenen Funktion, weil der Dialog auch
  // ZURÜCKGEHOLT werden kann: Wer von hier aus die Token-Hilfe oder den
  // Über-Dialog öffnet, bekommt beim Schließen diesen Dialog wieder — der
  // Inhalt kommt aus dem Dialog-Stapel, die Ereignis-Handler nicht.
  _bindSettingsModalHandlers();
}

function _bindSettingsModalHandlers() {
  // v0.9.287 — Eigene Standardwerte für neue Tracks (Marc-Wunsch). Wirkt sofort
  // (unabhängig von Speichern/Abbrechen des Dialogs), da es ein eigener Vorgang ist.
  {
    const saveDefBtn = document.getElementById("md-save-defaults");
    const resetDefBtn = document.getElementById("md-reset-defaults");
    const defStatus = document.getElementById("md-defaults-status");
    if (saveDefBtn) saveDefBtn.onclick = async () => {
      const sess = (typeof getActiveSession === "function") ? getActiveSession() : null;
      const proj = (typeof getActiveProject === "function") ? getActiveProject() : null;
      try {
        const res = await api().save_user_defaults((sess && sess.track_hash) || "", (proj && proj.id) || "");
        if (res && res.ok) {
          toast(t("settings.defaults.saved"), "success");
          if (resetDefBtn) resetDefBtn.disabled = false;
          if (defStatus) defStatus.textContent = t("settings.defaults.status_custom");
        } else { toast(t("settings.defaults.error"), "warn"); }
      } catch (_) { toast(t("settings.defaults.error"), "warn"); }
    };
    if (resetDefBtn) resetDefBtn.onclick = async () => {
      try {
        const res = await api().reset_user_defaults();
        if (res && res.ok) {
          toast(t("settings.defaults.reset_done"), "success");
          resetDefBtn.disabled = true;
          if (defStatus) defStatus.textContent = t("settings.defaults.status_factory");
        } else { toast(t("settings.defaults.error"), "warn"); }
      } catch (_) { toast(t("settings.defaults.error"), "warn"); }
    };
  }

  document.getElementById("md-mapbox-help-link").onclick = (e) => {
    e.preventDefault();
    // Ohne den Rückweg war nach „OK" der ganze Einstellungsdialog zu und alle
    // Änderungen verloren — reproduzierbar mit drei Klicks.
    openMapboxHelpModal(_bindSettingsModalHandlers);
  };
  // 03.09.2026 — dasselbe für MapTiler
  // 25.09.2026 (Klicktest S-10): Schlüssel verdeckt, „Anzeigen" je Feld
  rzSchluesselFelder(document.getElementById("modal-overlay") || document);
  const _mth = document.getElementById("md-maptiler-help-link");
  if (_mth) _mth.onclick = (e) => { e.preventDefault(); openMapTilerHelpModal(_bindSettingsModalHandlers); };
  // v0.8.0: Direkt-Link zum Mapbox-Usage-Dashboard. Öffnet im externen
  // Browser via pywebview-Bridge (Marc kann dort seinen Verbrauch sehen).
  const usageLink = document.getElementById("md-mapbox-usage-link");
  if (usageLink) usageLink.onclick = (e) => {
    e.preventDefault();
    try {
      if (api().open_external_url) {
        api().open_external_url("https://account.mapbox.com/statistics/");
      } else {
        window.open("https://account.mapbox.com/statistics/", "_blank");
      }
    } catch (_) {
      window.open("https://account.mapbox.com/statistics/", "_blank");
    }
  };
  // Render-Qualität: Live-Toggles + Slider-Labels
  const _fmtSel = document.getElementById("md-rq-fmt");
  if (_fmtSel) _fmtSel.onchange = () => {
    const row = document.getElementById("md-rq-jq-row");
    if (row) row.style.display = _fmtSel.value === "jpeg" ? "" : "none";
  };
  const _codecSel = document.getElementById("md-rq-codec");
  if (_codecSel) _codecSel.onchange = () => {
    const rows = document.getElementById("md-rq-enc-rows");
    if (rows) rows.style.display = String(_codecSel.value).startsWith("prores") ? "none" : "";
  };
  const _jqSl = document.getElementById("md-rq-jq");
  if (_jqSl) _jqSl.oninput = () => { const v = document.getElementById("md-rq-jq-val"); if (v) v.textContent = _jqSl.value; };
  const _crfSl = document.getElementById("md-rq-crf");
  if (_crfSl) _crfSl.oninput = () => { const v = document.getElementById("md-rq-crf-val"); if (v) v.textContent = _crfSl.value; };
  // v0.9.338 — Adress-Suche: Provider-Dropdown nur aktiv wenn eingeschaltet
  // Cloud: Dialog aus ui/js/cloud.js öffnen, dieses Fenster dabei schließen.
  // Bibliothek: Ort und Platzbedarf nachtragen, sobald der Dialog steht.
  (async () => {
    try {
      const st = await api().bibliothek_status();
      const o = document.getElementById("md-bib-ort");
      if (o) o.textContent = st.ort || "?";
      const pl = document.getElementById("md-bib-platz");
      if (pl && st.platz) {
        pl.textContent = t("bib.platz", "{n} Versionen, {mb} MB")
          .replace("{n}", st.platz.versionen)
          .replace("{mb}", (st.platz.bytes / 1048576).toFixed(0));
      }
      // 09.09.2026 — zuletzt benutzte Bibliotheken: der Rückweg nach einem
      // unglücklichen „Anderen Ort wählen" (Beta-Tester: „nun ist alles leer").
      const vh = document.getElementById("md-bib-vorher");
      const liste = (st.vorher || []).filter(x => x && x.da);
      if (vh && liste.length) {
        vh.hidden = false;
        vh.innerHTML = `<p class="muted" style="font-size:11px; margin:10px 0 4px;">${t("bib.zuletzt", "Zuletzt benutzte Bibliotheken:")}</p>`
          + liste.map((x, i) => `<div class="bib-vorher-zeile"><code>${String(x.pfad).replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]))}</code><button class="btn btn-sm" data-vorher="${i}">${t("bib.oeffnen", "Öffnen")}</button></div>`).join("");
        vh.querySelectorAll("[data-vorher]").forEach(b => {
          b.onclick = async () => {
            const x = liste[+b.dataset.vorher]; if (!x) return;
            b.disabled = true;
            const r = await rzWarten("bibliothek_wechseln", () => api().bibliothek_wechseln(x.pfad)).catch(() => null);   // 30.11.2026 — Knopf blieb sonst gesperrt
            if (r && r.ok) { location.reload(); return; }
            b.disabled = false;
            toast(_bibGrundText(r), "warn");
          };
        });
      }
    } catch (_) {}
  })();
  // ── Bibliotheken verwalten (12.09.2026, Marc) ────────────────────────────
  // Name, Liste bekannter Bibliotheken, ZIP-Sicherung. Bewusst hier und nicht
  // im Archiv: „einstellungen reicht, dann bleibt das archiv schlank."
  (async () => {
    const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g,
      c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const feld = document.getElementById("md-bib-name");
    const speichern = document.getElementById("md-bib-name-save");
    const liste = document.getElementById("md-bib-liste");
    if (!feld && !liste) return;

    async function listeZeichnen() {
      if (!liste) return;
      let r = null;
      try { r = await api().bibliothek_liste(); } catch (_) { r = null; }
      const orte = (r && r.orte) || [];
      if (!orte.length) { liste.innerHTML = ""; return; }
      liste.innerHTML = orte.map((x, i) => `
        <div class="bib-vorher-zeile" style="align-items:center;">
          <div style="flex:1; min-width:0;">
            <div style="font-size:12.5px; font-weight:${x.aktiv ? "600" : "400"};">
              ${x.aktiv ? "● " : ""}${esc(x.name)}${x.aktiv ? ` <span class="muted" style="font-weight:400;">${t("bib.aktiv", "geöffnet")}</span>` : ""}
              ${x.da ? "" : ` <span class="muted">${t("bib.nicht_da", "nicht erreichbar")}</span>`}
            </div>
            <code style="font-size:10.5px; opacity:.75; word-break:break-all;">${esc(x.pfad)}</code>
          </div>
          ${x.aktiv ? "" : `<button class="btn btn-sm" data-bibopen="${i}"${x.da ? "" : " disabled"}>${t("bib.oeffnen", "Öffnen")}</button>
          <button class="btn btn-sm" data-bibforget="${i}">${t("bib.vergessen", "Aus der Liste nehmen")}</button>`}
        </div>`).join("");
      liste.querySelectorAll("[data-bibopen]").forEach(b => {
        b.onclick = async () => {
          const x = orte[+b.dataset.bibopen]; if (!x) return;
          b.disabled = true;
          const r2 = await rzWarten("bibliothek_wechseln", () => api().bibliothek_wechseln(x.pfad)).catch(() => null);
          if (r2 && r2.ok) { location.reload(); return; }
          b.disabled = false;
          toast(_bibGrundText(r2), "warn");
        };
      });
      liste.querySelectorAll("[data-bibforget]").forEach(b => {
        b.onclick = async () => {
          const x = orte[+b.dataset.bibforget]; if (!x) return;
          // rzConfirm(titel, text, knopf, gefahr) — global aus ui/js/projects.js
          const ok = await window.rzConfirm(
            t("bib.vergessen_titel", "Aus der Liste nehmen?"),
            t("bib.vergessen_frage", "„{name}“ verschwindet nur aus dieser Liste. Der Ordner und alle Daten darin bleiben unberührt.").replace("{name}", x.name),
            t("bib.vergessen", "Aus der Liste nehmen"), false);
          if (!ok) return;
          try { await api().bibliothek_vergessen(x.pfad); } catch (_) {}
          listeZeichnen();
        };
      });
    }

    try {
      const r = await api().bibliothek_name();
      if (feld && r && r.ok) feld.value = r.name || "";
    } catch (_) {}
    listeZeichnen();

    if (speichern && feld) speichern.onclick = async () => {
      speichern.disabled = true;
      try {
        const r = await api().bibliothek_name(feld.value || "");
        if (r && r.ok) {
          feld.value = r.name || "";
          toast(t("bib.name_gespeichert", "Name gespeichert"), "success");
          if (typeof window.rzBibNameZeigen === "function") window.rzBibNameZeigen(r.name);
          listeZeichnen();
        } else { toast((r && r.error) || "?", "warn"); }
      } catch (e) { toast(String(e), "warn"); }
      speichern.disabled = false;
    };

    // 04.10.2026 — Inhaltssuche: Stand, an/aus, Modellgröße, Löschen
    const inhRahmen = document.getElementById("md-inh");
    if (inhRahmen) {
      const an = document.getElementById("md-inh-an");
      const wahl = document.getElementById("md-inh-variante");
      const standEl = document.getElementById("md-inh-stand");
      const loesch = document.getElementById("md-inh-loeschen");
      // Audit C-10/K-6: Zahlen in der App-Sprache (nicht hart deutsch), kleine Indizes nicht als „0 MB"
      let _loc; try { _loc = (typeof i18nMeta === "function" && i18nMeta().active) || undefined; } catch (_) { _loc = undefined; }
      const zahl = (n) => Math.round(n || 0).toLocaleString(_loc);
      const mbText = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1).replace(".", t("fotos.dezimal", ",")) + " GB"
        : b >= 1e6 ? zahl(b / 1e6) + " MB" : b > 0 ? "< 1 MB" : "0 MB");
      const zeigen = async () => {
        const st = await api().inhalt_status().catch(() => null);
        if (!st || !st.ok) { inhRahmen.hidden = true; return; }
        if (!st.verfuegbar) { standEl.textContent = t("inhalt.fehlt_laufzeit", "In dieser Ausgabe nicht verfügbar."); an.disabled = wahl.disabled = loesch.disabled = true; return; }
        an.checked = !!st.an;
        wahl.innerHTML = Object.entries(st.varianten || {}).map(([k, v]) =>
          `<option value="${k}"${k === st.variante ? " selected" : ""}>${k === "base" ? t("inhalt.v_base", "Standard") : t("inhalt.v_gross", "Groß")} — ${v.name} · ${mbText(v.bytes)}${v.da ? " ✓" : ""}</option>`).join("");
        const ix = st.index || {}, gr = st.groesse || {}, l = st.lauf || {};
        let txt = st.an
          ? t("inhalt.stand", "{n} von {g} Fotos erfasst.").replace("{n}", zahl(ix.n)).replace("{g}", zahl(st.bestand))
          : t("inhalt.stand_aus", "Ausgeschaltet.");
        if (gr.modell || gr.index) txt += " " + t("inhalt.platz", "Belegt: Modell {m}, Index {i}.").replace("{m}", mbText(gr.modell || 0)).replace("{i}", mbText(gr.index || 0));
        if (l.running) {
          // 06.10.2026 — sagen, WORAUF gewartet wird (Marc: „sehe ich irgendwo, wie das KI-Einlesen läuft?")
          txt += " " + (l.phase === "laden" ? t("inhalt.laeuft_laden", "Lädt gerade das Modell …")
            : l.pausiert === "render" ? t("inhalt.laeuft_render", "Pausiert, solange ein Video rendert.")
            : l.pausiert === "einlesen" ? t("inhalt.laeuft_einlesen", "Erfasst während des Einlesens, was gerade gelesen wurde ({n} so erfasst).").replace("{n}", zahl(l.vorrat_erfasst || 0))
            : t("inhalt.laeuft_index", "Erfasst gerade im Hintergrund …"));
        }
        standEl.textContent = txt;
        loesch.disabled = !(gr.modell || gr.index);
        // läuft etwas, alle 5 s nachsehen, solange die Einstellungen offen sind
        clearTimeout(window.__rzInhStandTimer);
        if (l.running) window.__rzInhStandTimer = setTimeout(() => { if (document.getElementById("md-inh-stand")) zeigen(); }, 5000);
      };
      const faq = document.getElementById("md-inh-faq");
      if (faq) faq.onclick = () => { api().open_user_guide(t("inhalt.faq_anker", "inhaltssuche-siglip-2-was-passiert-da-genau")).catch(() => null); };
      const melden = () => { try { window.dispatchEvent(new Event("rz-inhalt-geaendert")); } catch (_) { /* ui-falle-ok: nur Benachrichtigung */ } };
      an.onchange = async () => {
        if (an.checked) {
          const r = await api().inhalt_einschalten(wahl.value || "").catch((e) => ({ ok: false, error: String(e) }));
          if (r && r.ok === false) toast(r.error || "?", "warn");
          else toast(t("inhalt.eingeschaltet", "Inhaltssuche eingeschaltet — Modell und Fotos werden im Hintergrund vorbereitet."), "success", 6000);
        } else {
          await api().inhalt_ausschalten().catch(() => null);
        }
        zeigen();
        melden();
      };
      wahl.onchange = async () => {
        await api().settings_set({ inhalt_variante: wahl.value }).catch(() => null);
        if (an.checked) await api().inhalt_einschalten(wahl.value).catch(() => null);
        zeigen();
      };
      loesch.onclick = async () => {
        const ok = await window.rzConfirm(t("inhalt.loeschen", "Modell und Index löschen"),
          t("inhalt.loeschen_frage", "Die Inhaltssuche wird ausgeschaltet; Modell und Index werden gelöscht. Deine Fotos bleiben unberührt. Wer sie wieder einschaltet, lädt das Modell neu und erfasst alle Fotos noch einmal."),
          t("inhalt.loeschen_ok", "Löschen"), true);
        if (!ok) return;
        loesch.disabled = true;
        const r = await rzWarten("inhalt_loeschen", () => api().inhalt_loeschen("")).catch((e) => ({ ok: false, error: String(e) }));
        if (r && r.ok) toast(t("inhalt.geloescht", "Gelöscht — {mb} frei.").replace("{mb}", mbText(r.frei || 0)), "success");
        else toast((r && r.error) || "?", "warn");
        zeigen();
        melden();
      };
      zeigen();
    }

    const zipBtn = document.getElementById("md-bib-zip");
    if (zipBtn) zipBtn.onclick = async () => {
      const alles = !!(document.getElementById("md-bib-zip-alles") || {}).checked;
      const vorschau = !!(document.getElementById("md-bib-zip-vorschau") || {}).checked;
      const hinweis = document.getElementById("md-bib-zip-hinweis");
      // 06.10.2026 — erst den Ort wählen, dann die Fortschrittsmeldung (sie stand sonst schon hinter dem Dialog)
      let wahl = null;
      try { wahl = await api().bibliothek_zip_ziel(); } catch (e) { toast(String(e), "warn"); return; }   // warte-ok: Systemdialog
      if (!wahl || !wahl.ok) { if (wahl && wahl.error) toast(wahl.error, "warn"); return; }
      zipBtn.disabled = true;
      const vorher = zipBtn.textContent;
      zipBtn.textContent = t("bib.zip_laeuft", "Wird gesichert …");
      try {
        const r = await rzWarten("bibliothek_zip", () => api().bibliothek_zip(alles, wahl.ziel, vorschau));
        if (r && r.ok) {
          const mb = (r.bytes / 1048576).toFixed(0);
          toast(t("bib.zip_fertig", "Sicherung fertig: {mb} MB").replace("{mb}", mb), "success", 6000);
          if (hinweis) hinweis.textContent = t("bib.zip_liegt", "Liegt als {pfad}").replace("{pfad}", r.pfad);
          // 30.11.2026 — Dateien, die sich nicht lesen ließen (gesperrt), fehlten bisher still in der Sicherung
          const fehlt = Array.isArray(r.fehlend) ? r.fehlend : [];
          if (fehlt.length) {
            const text = t("bib.zip_fehlend", "Achtung: {n} Dateien ließen sich nicht lesen und fehlen in der Sicherung.").replace("{n}", fehlt.length);
            toast(text, "warn", 12000);
            if (hinweis) { hinweis.textContent += " — " + text; hinweis.title = fehlt.slice(0, 40).join("\n"); }
          }
        } else if (!(r && r.abbruch)) {
          toast((r && r.error) || "?", "warn");
        }
      } catch (e) { toast(String(e), "warn"); }
      zipBtn.textContent = vorher;
      zipBtn.disabled = false;
    };
  })();
  const _bibWechseln = document.getElementById("md-bib-wechseln");
  if (_bibWechseln) _bibWechseln.onclick = async () => {
    const w = await api().bibliothek_ordner_waehlen(); // warte-ok: Systemdialog
    if (!w || w.cancelled) return;
    if (!w.ok) { toast(_bibGrundText(w), "warn"); return; }
    if (!w.vorhanden) { toast(t("bib.keine_bibliothek_dort", "In diesem Ordner liegt keine GPS-Studio-Bibliothek."), "warn", 5000); return; }
    const r = await rzWarten("bibliothek_wechseln", () => api().bibliothek_wechseln(w.pfad));
    if (r && r.ok) { location.reload(); return; }
    toast(_bibGrundText(r), "warn");
  };
  // Den Umzugsbericht gibt es nur, wenn wirklich einer stattgefunden hat.
  (async () => {
    try {
      const st = await api().bibliothek_status();
      const b = document.getElementById("md-bib-bericht");
      if (b && st && st.umzug && st.umzug.ok) {
        b.hidden = false;
        // Erst die Einstellungen schließen (dasselbe Muster wie „Abbrechen"),
        // sonst liegt der Bericht hinter dem Dialog.
        b.onclick = () => { openModal({}).close(); window.rzBibUmzugZeigen(); };
      }
    } catch (_) {}
  })();
  const _bibUmz = document.getElementById("md-bib-umziehen");
  if (_bibUmz) _bibUmz.onclick = async () => {
    const w = await api().bibliothek_ordner_waehlen(); // warte-ok: Systemdialog
    if (!w || w.cancelled) return;
    if (!w.ok) { toast(_bibGrundText(w), "warn"); return; }
    _bibUmz.disabled = true;
    _bibUmz.textContent = t("bib.zieht_um", "Wird verschoben …");
    const r = await rzWarten("bibliothek_umziehen", () => api().bibliothek_umziehen(w.pfad)).catch((e) => ({ ok: false, error: String(e) }));
    if (r && r.ok) { location.reload(); return; }
    _bibUmz.disabled = false;
    _bibUmz.textContent = t("bib.umziehen", "An anderen Ort verschieben …");
    toast(_bibGrundText(r), "warn");
  };

  const _cloudBtn = document.getElementById("md-cloud");
  if (_cloudBtn) _cloudBtn.onclick = () => {
    openModal({}).close();
    if (typeof window.openCloudModal === "function") window.openCloudModal();
  };
  const _geoEn = document.getElementById("md-geo-enabled");
  if (_geoEn) _geoEn.onchange = () => {
    const sel = document.getElementById("md-geo-provider");
    if (sel) sel.disabled = !_geoEn.checked;
  };

  // 03.09.2026 — Reiter: einen zeigen, Wahl merken (auch nach Rückkehr aus
  // einem Hilfe-Dialog derselbe Reiter). IDs der Felder bleiben, der
  // Speichern-Handler unten liest alle Reiter, sichtbar oder nicht.
  (function reiter() {
    const tabs = Array.from(document.querySelectorAll(".set-tab"));
    const panels = Array.from(document.querySelectorAll(".set-panel"));
    if (!tabs.length) return;
    let cur = "allgemein";
    try { cur = window.localStorage.getItem("rz_settings_tab") || cur; } catch (_) {}
    if (!tabs.some(b => b.dataset.tab === cur)) cur = "allgemein";
    const zeige = (name) => {
      tabs.forEach(b => b.classList.toggle("is-active", b.dataset.tab === name));
      panels.forEach(pn => { pn.hidden = (pn.dataset.panel !== name); });
      try { window.localStorage.setItem("rz_settings_tab", name); } catch (_) {}
    };
    tabs.forEach(b => b.addEventListener("click", () => zeige(b.dataset.tab)));
    // 14.09.2026 (Nachttest) — Die Reiter sind unterschiedlich hoch; das mittig sitzende Fenster
    // sprang bei jedem Wechsel, die Reiterleiste rutschte unter der Maus weg (der nächste Klick
    // traf Inhalt statt Reiter). Einmal die höchste Tafel messen und als Mindesthöhe setzen.
    try {
      let maxH = 0;
      panels.forEach(pn => { const war = pn.hidden; pn.hidden = false; maxH = Math.max(maxH, pn.offsetHeight); pn.hidden = war; });
      panels.forEach(pn => { pn.style.minHeight = maxH + "px"; });
    } catch (_) {}
    zeige(cur);
    // Unter-Reiter (Karten): gleiche Mechanik, eigener Merkschlüssel je Gruppe.
    document.querySelectorAll(".set-subtabs").forEach(bar => {
      const grp = bar.dataset.group || "x";
      const subs = Array.from(bar.querySelectorAll(".set-subtab"));
      const panel = bar.parentElement;
      const subpanels = Array.from(panel.querySelectorAll(".set-subpanel"));
      let sc = subs[0] && subs[0].dataset.subtab;
      try { sc = window.localStorage.getItem("rz_settings_subtab_" + grp) || sc; } catch (_) {}
      if (!subs.some(b => b.dataset.subtab === sc)) sc = subs[0] && subs[0].dataset.subtab;
      const zeigeSub = (name) => {
        subs.forEach(b => b.classList.toggle("is-active", b.dataset.subtab === name));
        subpanels.forEach(pn => { pn.hidden = (pn.dataset.subpanel !== name); });
        try { window.localStorage.setItem("rz_settings_subtab_" + grp, name); } catch (_) {}
      };
      subs.forEach(b => b.addEventListener("click", () => zeigeSub(b.dataset.subtab)));
      zeigeSub(sc);
    });
  })();
  try { _bindMapQuiz(); } catch (_) {}
  document.querySelectorAll(".rz-ext-link").forEach(a => { a.onclick = (e) => { e.preventDefault(); api().open_url(a.dataset.url); }; });
  document.getElementById("md-cancel-set").onclick = () => openModal({}).close();
  // 13.10.2026 — Kommandozeile einrichten (Für Fortgeschrittene)
  (() => {
    const stand = document.getElementById("md-cli-stand");
    const zeigen = (r) => {
      if (!stand || !r) return;
      if (!r.ok) { stand.textContent = r.error || t("common.error", "Fehler"); return; }
      if (!r.eingerichtet) { stand.textContent = t("settings.cli.not_set_up", "Noch nicht eingerichtet."); return; }
      let txt = t("settings.cli.ready", "Eingerichtet: der Befehl „gpsstudio“ liegt in {p}.").replace("{p}", r.pfad);
      if (!r.aktuell) txt += " " + t("settings.cli.outdated", "Er zeigt auf eine andere Kopie der App — noch einmal einrichten.");
      if (!r.im_path) txt += " " + t("settings.cli.path_hint", "Falls das Terminal ihn nicht findet: {o} zum PATH hinzufügen (siehe Handbuch).").replace("{o}", r.ordner);
      stand.textContent = txt;
    };
    Promise.resolve(api().cli_status ? api().cli_status() : null).then(zeigen).catch(() => {});   // warte-ok: nur Anzeige
    document.getElementById("md-cli-einrichten")?.addEventListener("click", async () => {
      const r = await rzWarten("cli_einrichten", () => api().cli_einrichten()).catch(e => ({ ok: false, error: String(e) }));
      zeigen(r);
      if (r && r.ok) toast(t("settings.cli.done", "Kommandozeile eingerichtet — im Terminal: gpsstudio tours"), "success", 5000);
      else toast((r && r.error) || t("common.error", "Fehler"), "error");
    });
    // 13.10.2026 — MCP: Eintrag für claude_desktop_config.json & Co. mit dem Pfad des eingerichteten Befehls
    document.getElementById("md-mcp-kopieren")?.addEventListener("click", async () => {
      const r = await Promise.resolve(api().cli_status ? api().cli_status() : null).catch(() => null);   // warte-ok: kurze Abfrage
      if (!r || !r.ok || !r.eingerichtet) { toast(t("settings.mcp.erst_cli", "Bitte zuerst „Kommandozeile einrichten“."), "error", 5000); return; }
      const json = JSON.stringify({ mcpServers: { "gps-studio": { command: r.pfad, args: ["mcp"] } } }, null, 2);
      const k = await Promise.resolve(api().copy_to_clipboard(json)).catch(() => ({ ok: false }));   // warte-ok: Zwischenablage
      if (k && k.ok) toast(t("settings.mcp.copied", "Kopiert — in die MCP-Einstellung des KI-Programms einfügen (z. B. Claude: Einstellungen → Entwickler → Konfiguration bearbeiten)."), "success", 7000);
      else toast((k && k.error) || t("common.error", "Fehler"), "error");
    });
    document.getElementById("md-cli-hilfe")?.addEventListener("click", (e) => { e.preventDefault(); api().open_user_guide(t("settings.cli.manual_anker", "8b-kommandozeile-gpsstudio-f-r-skripte")).catch(() => null); });
  })();
  document.getElementById("md-maptiler-link")?.addEventListener("click", (e) => { e.preventDefault(); api().open_url("https://cloud.maptiler.com/account/keys/"); });
  // 28.11.2026 — Speicherort des Kachel-Zwischenspeichers
  const _tcOrtSetzen = async (ziel) => {
    const mit = !!document.getElementById("md-tc-ort-mit")?.checked;
    const r = await rzWarten("tile_cache_ort", () => api().tile_cache_ort_setzen(ziel, mit), {
      titel: t("settings.tilecache.ort_umzug", "Kachel-Speicher zieht um"),
      text: mit ? t("settings.tilecache.ort_umzug_text", "Die vorhandenen Kacheln werden verschoben …") : "" }).catch(() => ({ ok: false }));
    if (r && r.ok) {
      const o = document.getElementById("md-tc-ort"); if (o) o.textContent = r.dir || "";
      const sd = document.getElementById("md-tc-ort-standard"); if (sd) sd.hidden = !ziel;
      const fe = document.getElementById("md-tc-ort-fehlt"); if (fe) fe.hidden = true;
      const sz = document.getElementById("md-tc-size"); if (sz) sz.textContent = t("settings.tilecache.size", "{mb} MB belegt").replace("{mb}", String(Math.round((r.bytes || 0) / 1048576)));
      toast(t("settings.tilecache.ort_ok", "Kachel-Speicher liegt jetzt in {ort}").replace("{ort}", r.dir || ""), "success", 5000);
    } else {
      toast(r && r.error === "nicht_beschreibbar" ? t("settings.tilecache.ort_nicht_beschreibbar", "In diesen Ordner kann die App nicht schreiben — bitte einen anderen wählen.")
                                                 : ((r && r.error) || t("common.error", "Fehler")), "error", 6000);
    }
  };
  document.getElementById("md-tc-ort-waehlen")?.addEventListener("click", async () => {
    const res = await api().pick_file("folder", []).catch(() => []);   // warte-ok: Systemdialog
    const ziel = Array.isArray(res) ? res[0] : res;
    if (ziel) await _tcOrtSetzen(String(ziel));
  });
  document.getElementById("md-tc-ort-standard")?.addEventListener("click", () => _tcOrtSetzen(""));
  document.getElementById("md-tc-clear")?.addEventListener("click", async () => {
    const r = await rzWarten("tile_cache_clear", () => api().tile_cache_clear()).catch(() => ({ ok: false }));
    if (r && r.ok) {
      const sz = document.getElementById("md-tc-size"); if (sz) sz.textContent = t("settings.tilecache.size", "{mb} MB belegt").replace("{mb}", "0");
      toast(t("settings.tilecache.cleared", "Kachel-Zwischenspeicher geleert"), "success");
    } else toast((r && r.error) || t("common.error", "Fehler"), "error");
  });
  document.getElementById("md-ok-set").onclick = async () => {
    const newLang = document.getElementById("md-lang").value;
    const newTok = document.getElementById("md-mapbox-token").value.trim();
    const oldTok = (_settingsCache && _settingsCache.mapbox_token) || "";

    // Token-Sanity-Check vor jedem Save
    if (newTok && !newTok.startsWith("pk.")) {
      toast(t("settings.mapbox.invalid_token"), "warn", 5000);
      return;
    }

    // ⚠️ NICHT auf die Konstanten aus `openSettingsModal()` zugreifen — das ist
    // eine andere Funktion. Genau das warf `ReferenceError` und ließ den
    // Speichern-Knopf wirkungslos. Den Stand hier neu holen; das ist ohnehin
    // richtiger, weil es den Zustand beim SPEICHERN meint, nicht beim Öffnen.
    const alt = _settingsStand();

    // Beide Settings in EINEM synchronen Bridge-Call schreiben — keine
    // Race-Condition mit nachfolgendem loadI18n().
    const patch = {};
    if (newLang !== alt.current) patch.language = newLang;
    if (newTok !== oldTok)   patch.mapbox_token = newTok;
    // 03.09.2026 — Kartenanbieter
    const newMt = (document.getElementById("md-maptiler-key")?.value || "").trim();
    if (newMt !== alt.maptilerKey) patch.maptiler_key = newMt;
    // 18.09.2026 — Länder-Schlüssel (Luftbilder mit eigenem Schlüssel)
    for (const [id, k, altV] of [["md-dk-key", "dk_key", alt.dkKey], ["md-fi-key", "fi_key", alt.fiKey], ["md-linz-key", "linz_key", alt.linzKey]]) {
      const v = (document.getElementById(id)?.value || "").trim(); if (v !== altV) patch[k] = v;
    }
    const newDef = document.getElementById("md-map-default")?.value || alt.mapStyleDefault;
    if (newDef !== alt.mapStyleDefault) patch.map_style_default = newDef;
    const newPq = document.getElementById("md-preview-quality")?.value || alt.previewQuality;
    if (newPq !== alt.previewQuality) patch.preview_quality = newPq;   // 07.09.2026 — Vorschau-Qualität
    const newTc = parseInt(document.getElementById("md-tc-mb")?.value, 10);
    if (isFinite(newTc) && newTc !== alt.tileCacheMb) patch.tile_cache_mb = Math.max(0, newTc);

    // v0.9.247 — OSM-Modus erzwingen (Test)
    const newForceOsm = !!document.getElementById("md-force-osm")?.checked;
    if (newForceOsm !== alt.forceOsm) patch.force_osm = newForceOsm;

    // v0.9.530 — Update-Prüfung an/aus
    const newUpdateCheck = !!document.getElementById("md-update-check")?.checked;
    if (newUpdateCheck !== alt.updateCheck) patch.update_check_enabled = newUpdateCheck;
    const newLernen = !!document.getElementById("md-lernen-teilen")?.checked;
    if (newLernen !== alt.lernenTeilen) patch.logbuch_lernen_teilen = newLernen;

    // v0.9.245 — Render-/Export-Qualität
    const newRender = {
      frame_format: document.getElementById("md-rq-fmt").value,
      jpeg_quality: parseInt(document.getElementById("md-rq-jq").value, 10) || 92,
      codec: document.getElementById("md-rq-codec").value,
      crf: parseInt(document.getElementById("md-rq-crf").value, 10) || 20,
      encoder_preset: document.getElementById("md-rq-preset").value,
    };
    const renderChanged = JSON.stringify(newRender) !== JSON.stringify({
      frame_format: alt.rqFmt, jpeg_quality: alt.rqJq, codec: alt.rqCodec, crf: alt.rqCrf, encoder_preset: alt.rqPreset,
    });
    if (renderChanged) patch.render = newRender;

    // v0.9.338 — Adress-Suche
    const newGeoEnabled = !!document.getElementById("md-geo-enabled")?.checked;
    const newGeoProvider = document.getElementById("md-geo-provider")?.value || "auto";
    if (newGeoEnabled !== alt.geoEnabled) patch.geocode_enabled = newGeoEnabled;
    if (newGeoProvider !== alt.geoProvider) patch.geocode_provider = newGeoProvider;

    // Beim Start dort weitermachen, wo zuletzt gearbeitet wurde.
    const neuWeiter = !!document.getElementById("md-start-weiter")?.checked;
    if (neuWeiter !== alt.startFortsetzen) patch.start_fortsetzen = neuWeiter;
    const neuMaxi = !!document.getElementById("md-start-maxi")?.checked;
    if (neuMaxi !== alt.startMaximiert) patch.start_maximiert = neuMaxi;

    if (Object.keys(patch).length === 0) {
      openModal({}).close();
      return;
    }

    await saveSettings(patch, { immediate: true });

    if (patch.mapbox_token !== undefined || patch.force_osm !== undefined || patch.maptiler_key !== undefined || patch.map_style_default !== undefined || patch.preview_quality !== undefined
        || patch.dk_key !== undefined || patch.fi_key !== undefined || patch.linz_key !== undefined) {
      // Token-Wechsel ODER OSM-Umschalter ändert die Map-Engine (Mapbox ↔ OSM),
      // Token-Cache in util.js, Animator-Style-Lock, MapLibre/Mapbox-Lib-Wahl
      // etc. — sicherer Weg: komplettes UI-Reload, damit alles frisch init.
      toast(t(patch.force_osm !== undefined ? "settings.force_osm.saved" : "settings.mapbox.saved"), "success", 2200);
      openModal({}).close();
      // Kurz warten, damit der Toast sichtbar ist, dann WebView neu laden.
      setTimeout(() => { window.location.reload(); }, 700);
      return;
    }

    if (patch.language !== undefined) {
      // Sprachwechsel ohne Reload — hot-swap reicht
      await loadI18n();
      applyI18nToModuleManifests();
      renderTabs();
      // v0.9.389 — altes Modul VOR dem Neu-Mounten sauber abräumen. renderMod()
      // überschreibt activeCleanup ohne es zu rufen (nur switchMod ruft es), sonst
      // bleiben beim Sprachwechsel Map/WebGL-Kontext + alle Listener des alten Mounts
      // hängen (WKWebView hat ein hartes WebGL-Kontext-Limit).
      if (typeof activeCleanup === "function") { try { activeCleanup(); } catch (_) {} activeCleanup = null; }
      renderMod();
    }
    openModal({}).close();
  };
}

/** 03.09.2026 — Schlüssel-Hilfe für MapTiler, Gegenstück zu openMapboxHelpModal. */
function openMapTilerHelpModal(zurueck) {
  openModal({
    restorePrevious: zurueck,
    title: t("maptiler_help.title", "MapTiler-Schlüssel besorgen"),
    body: `
      <p>${t("maptiler_help.intro")}</p>
      <ol style="margin-top:14px; padding-left:18px; line-height:1.7;">
        <li>${t("maptiler_help.step1")}
          &nbsp;<a href="#" data-url="https://cloud.maptiler.com/" class="md-link">cloud.maptiler.com</a></li>
        <li>${t("maptiler_help.step2")}</li>
        <li>${t("maptiler_help.step3")}</li>
        <li>${t("maptiler_help.step4")}</li>
      </ol>
      <div style="margin-top:12px; padding:10px 14px; background:rgba(255,165,0,0.08); border-left:3px solid #ff9d3a; border-radius:6px; font-size:12.5px; line-height:1.55;">
        ${t("maptiler_help.origins")}
      </div>
      <p class="muted" style="margin-top:14px; font-size:11.5px; line-height:1.55;">${t("maptiler_help.tier_info")}</p>
    `,
    footer: `
      <button class="btn" id="md-mth-open" data-url="https://cloud.maptiler.com/account/keys/">${t("maptiler_help.btn.open", "MapTiler-Konto öffnen")}</button>
      <button class="btn btn-primary" id="md-mth-ok">${t("common.ok")}</button>
    `,
  });
  document.querySelectorAll(".md-link, #md-mth-open").forEach(a => {
    a.addEventListener("click", (e) => { e.preventDefault(); api().open_url(a.dataset.url); });
  });
  document.getElementById("md-mth-ok").onclick = () => openModal({}).close();
}
window.openMapTilerHelpModal = openMapTilerHelpModal;

function openMapboxHelpModal(zurueck) {
  openModal({
    // Wird dieser Dialog ÜBER einem anderen geöffnet (aus den Einstellungen
    // oder dem Hilfe-Menü), kommt der darunter beim Schließen zurück — und
    // `zurueck` verdrahtet dessen Knöpfe neu.
    restorePrevious: zurueck,
    title: t("mapbox_help.title"),
    body: `
      <p>${t("mapbox_help.intro")}</p>
      <div style="margin-top:12px; padding:10px 14px; background:rgba(255,165,0,0.08); border-left:3px solid #ff9d3a; border-radius:6px; font-size:12.5px; line-height:1.55;">
        ${t("mapbox_help.cc_info")}
      </div>
      <ol style="margin-top:14px; padding-left:18px; line-height:1.7;">
        <li>${t("mapbox_help.step1")}
          &nbsp;<a href="#" data-url="https://account.mapbox.com/auth/signup" class="md-link">account.mapbox.com</a></li>
        <li>${t("mapbox_help.step2")}</li>
        <li>${t("mapbox_help.step3")}</li>
        <li>${t("mapbox_help.step4")}</li>
        <li>${t("mapbox_help.step5")}</li>
      </ol>
      <p class="muted" style="margin-top:14px; font-size:11.5px; line-height:1.55;">
        ${t("mapbox_help.tier_info")}
      </p>
      <p class="muted" style="margin-top:6px; font-size:11.5px;">
        ${t("mapbox_help.security_info")}
      </p>
    `,
    footer: `
      <button class="btn" id="md-mh-open" data-url="https://account.mapbox.com/access-tokens/">${t("mapbox_help.btn.open_dashboard")}</button>
      <button class="btn btn-primary" id="md-mh-ok">${t("common.ok")}</button>
    `,
  });
  // Externe Links über die Bridge öffnen (sonst öffnet pywebview im selben Fenster)
  document.querySelectorAll(".md-link, #md-mh-open").forEach(a => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const url = a.dataset.url;
      if (url) api().open_url(url);
    });
  });
  document.getElementById("md-mh-ok").onclick = () => openModal({}).close();
}

// ── Hilfe-Modal + Über-Modal ───────────────────────────────────────────────

function openHelpModal() {
  openModal({
    title: t("help.title"),
    body: `
      <p class="muted" style="margin:0 0 14px 0; font-size:12.5px; line-height:1.5;">
        ${t("help.intro")}
      </p>
      <div class="help-links">
        <a class="help-link" href="#" id="help-quickstart">
          <span class="help-link-icon">🚀</span>
          <span class="help-link-text">
            <strong>${t("help.quickstart.title", "Erste Schritte (dieses Modul)")}</strong>
            <span class="muted">${t("help.quickstart.body", "In 3 Schritten zum Ergebnis — mit Screenshot.")}</span>
          </span>
        </a>
        <a class="help-link" href="#" id="help-user-guide">
          <span class="help-link-icon">📖</span>
          <span class="help-link-text">
            <strong>${t("help.user_guide.title")}</strong>
            <span class="muted">${t("help.user_guide.body")}</span>
          </span>
        </a>
        <a class="help-link" href="#" id="help-mapbox">
          <span class="help-link-icon">🔑</span>
          <span class="help-link-text">
            <strong>${t("help.mapbox.title")}</strong>
            <span class="muted">${t("help.mapbox.body")}</span>
          </span>
        </a>
        <a class="help-link" href="#" id="help-feedback">
          <span class="help-link-icon">📧</span>
          <span class="help-link-text">
            <strong>${t("help.feedback.title")}</strong>
            <span class="muted">${t("help.feedback.body")}</span>
          </span>
        </a>
        <a class="help-link" href="#" id="help-log">
          <span class="help-link-icon">📋</span>
          <span class="help-link-text">
            <strong>${t("help.log.title")}</strong>
            <span class="muted">${t("help.log.body")}</span>
          </span>
        </a>
        <a class="help-link" href="#" id="help-about">
          <span class="help-link-icon">ℹ</span>
          <span class="help-link-text">
            <strong>${t("help.about.title")}</strong>
            <span class="muted">${t("help.about.body")}</span>
          </span>
        </a>
      </div>
    `,
    footer: `<button class="btn btn-primary" id="md-help-ok">${t("common.ok")}</button>`,
  });
  document.getElementById("help-quickstart").onclick = (e) => {
    e.preventDefault();
    try { openModal({}).close(); } catch (_) {}
    if (typeof window.openQuickstart === "function") window.openQuickstart();
  };
  document.getElementById("help-user-guide").onclick = (e) => { e.preventDefault(); api().open_user_guide(); };
  document.getElementById("help-mapbox").onclick     = (e) => { e.preventDefault(); openMapboxHelpModal(); };
  document.getElementById("help-feedback").onclick   = (e) => {
    e.preventDefault();
    openModal({}).close();
    window.openBugReportModal("Feedback aus Hilfe-Menü");
  };
  document.getElementById("help-log").onclick        = (e) => { e.preventDefault(); api().open_log(); };
  document.getElementById("help-about").onclick      = (e) => { e.preventDefault(); openAboutModal(); };
  document.getElementById("md-help-ok").onclick = () => openModal({}).close();
}

// v0.9.289 — Spenden-/Unterstützen-Links (Marc). HIER deine echten URLs eintragen.
// Leerer String ("") = Button wird ausgeblendet. Solange "DEIN_" drinsteht, gilt
// der Link als Platzhalter und der Button wird (noch) NICHT angezeigt — so kann
// nichts auf eine tote Seite führen, bevor du die echten Links eingetragen hast.
// 21.10.2026 (Marc: „Schmeiß Ko-fi überall raus. Das nutzt eh kein Mensch.“) — nur noch PayPal.
const SUPPORT_LINKS = {
  paypal: "https://paypal.me/reisezoom",     // Marcs PayPal.me (2026-06-15)
};
function _supportLinkOk(u) { return !!u && !u.includes("DEIN_"); }

async function openAboutModal() {
  let info = {};
  try { info = await api().get_app_info(); } catch (_) {}
  const escapeHtml = (s) => String(s ?? "").replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
  openModal({
    title: t("about.title"),
    body: `
      <div style="text-align:center; padding:8px 0 4px;">
        <img src="${(window.__rzAssetBase || "")}assets/logo-lockup.png" alt="GPS Studio by reisezoom.com"
             onerror="this.style.display='none'"
             style="width:min(340px, 90%); height:auto; margin-bottom:14px;
                    filter: drop-shadow(0 6px 16px rgba(0,0,0,0.55));">
        <div style="font-size:22px; font-weight:700; letter-spacing:0.2px;">
          ${escapeHtml(info.name || "Reisezoom GPS Studio")}
        </div>
        <div class="muted" style="font-size:12px; margin-top:4px;">
          ${t("about.version")}&nbsp;${escapeHtml(info.version || "?")}${info.bauzeit ? "&nbsp;·&nbsp;" + escapeHtml(t("about.bau", "Bau") + " " + info.bauzeit) : ""}&nbsp;·&nbsp;Python&nbsp;${escapeHtml(info.python || "?")}
        </div>
        <!-- v0.9.280 (Nutzer-Wunsch) — manueller Update-Check -->
        <div style="margin-top:10px;">
          <button id="about-check-update" class="btn"
                  style="padding:6px 14px; border-radius:8px; background:var(--bg-3); color:var(--text); font-size:12px; font-weight:600; border:1px solid var(--border); cursor:pointer;">
            ${t("update.check")}
          </button>
        </div>
        <div class="muted" style="font-size:12.5px; margin:14px auto 0; max-width:380px; line-height:1.55;">
          ${t("about.tagline")}
        </div>
        <div style="font-size:12.5px; font-weight:600; color:var(--text); margin-top:14px;">
          ${t("about.credits")}
        </div>
        <!-- v0.9.273 — Reisezoom-Promo: Blog + YouTube prominent im About-Dialog -->
        <div style="margin-top:16px; display:flex; gap:10px; justify-content:center;">
          <a href="#" class="md-about-link btn" data-url="https://www.youtube.com/@reisezoom"
             style="text-decoration:none; padding:7px 14px; border-radius:8px; background:#ff4d4d; color:#fff; font-size:12.5px; font-weight:600;">▶&nbsp;YouTube</a>
          <a href="#" class="md-about-link btn" data-url="https://reisezoom.com"
             style="text-decoration:none; padding:7px 14px; border-radius:8px; background:var(--bg-3); color:var(--text); font-size:12.5px; font-weight:600; border:1px solid var(--border);">🌐&nbsp;reisezoom.com</a>
        </div>
        <div class="muted" style="font-size:11px; margin-top:8px;">${t("about.promo", "Outdoor, Fotografie &amp; Kameras von Marc – schau vorbei!")}</div>
      </div>

      <!-- v0.9.289 — Unterstützen / Spenden (Marc). Links in SUPPORT_LINKS (oben). -->
      <hr style="border:none; border-top:1px solid var(--border); margin:18px 0 12px;">
      <div style="text-align:center;">
        <div style="font-size:12.5px; font-weight:600; color:var(--text);">${t("about.support.title")}</div>
        <div class="muted" style="font-size:11.5px; margin:6px auto 0; max-width:400px; line-height:1.55;">${t("about.support.body")}</div>
        <div style="margin-top:12px; display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
          ${_supportLinkOk(SUPPORT_LINKS.paypal)
            ? `<a href="#" class="md-about-link btn" data-url="${SUPPORT_LINKS.paypal}" style="text-decoration:none; padding:8px 16px; border-radius:8px; background:var(--bg-3); color:var(--text); font-size:12.5px; font-weight:700; border:1px solid var(--border);">${t("about.support.paypal")}</a>`
            : `<a href="#" class="md-support-todo btn" style="text-decoration:none; padding:8px 16px; border-radius:8px; background:var(--bg-3); color:var(--text-muted); font-size:12.5px; font-weight:700; border:1px dashed var(--border);">${t("about.support.paypal")}</a>`}
        </div>
      </div>

      <!-- 07.09.2026 (Marc: „spendenbuttons für die freien dienste, neben den spenden für mich") — die App
           läuft komplett ohne Schlüssel auf OpenStreetMap-Diensten; wer mag, gibt dort etwas zurück. -->
      <div style="text-align:center; margin-top:14px;">
        <div style="font-size:12px; font-weight:600; color:var(--text-dim);">${t("about.support.services_title", "… und die freien Dienste, auf denen die App läuft")}</div>
        <div class="muted" style="font-size:11.5px; margin:6px auto 0; max-width:420px; line-height:1.55;">${t("about.support.services_body", "Karten, Ortssuche, Routen und Gelände kommen ohne Schlüssel von OpenStreetMap-Projekten und Vereinen. Sie leben von Spenden und Mitgliedern.")}</div>
        <div style="margin-top:10px; display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
          ${[["https://supporting.openstreetmap.org/", "OpenStreetMap (OSMF)"], ["https://www.fossgis.de/verein/spenden/", "FOSSGIS e.\u00a0V. (Valhalla, Nominatim)"], ["https://github.com/sponsors/hyperknot", "OpenFreeMap"], ["https://opencollective.com/maplibre", "MapLibre"]].map(([u, l]) =>
            `<a href="#" class="md-about-link btn" data-url="${u}" style="text-decoration:none; padding:6px 12px; border-radius:8px; background:var(--bg-3); color:var(--text); font-size:12px; font-weight:600; border:1px solid var(--border);">💚&nbsp;${l}</a>`).join("")}
        </div>
      </div>

      <hr style="border:none; border-top:1px solid var(--border); margin:18px 0 12px;">
      <div style="font-size:11px; color:var(--text-muted); line-height:1.7; font-family:ui-monospace,Menlo,monospace; word-break:break-all;">
        <div><strong style="color:var(--text-dim); font-family:inherit;">${t("about.paths.app_support")}:</strong><br>${escapeHtml(info.app_support || "?")}</div>
        <div style="margin-top:6px;"><strong style="color:var(--text-dim); font-family:inherit;">${t("about.paths.tour_maps")}:</strong><br>${escapeHtml(info.tour_maps_dir || "?")}</div>
        <div style="margin-top:6px;"><strong style="color:var(--text-dim); font-family:inherit;">${t("about.paths.renders")}:</strong><br>${escapeHtml(info.renders_dir || "?")}</div>
      </div>

      <!-- 18.10.2026 — Mitwirkende: wer per Pull Request etwas beigetragen hat (GitHub-Name, Link aufs Profil) -->
      <hr style="border:none; border-top:1px solid var(--border); margin:18px 0 12px;">
      <div style="font-size:11.5px; font-weight:600; color:var(--text-dim); margin-bottom:6px;">
        ${t("about.mitwirkende.title", "Mitwirkende")}
      </div>
      <div style="font-size:11.5px; color:var(--text-muted); line-height:1.65;">
        ${t("about.mitwirkende.intro", "Danke an alle, die GPS Studio mit eigenem Code besser gemacht haben:")}
        <ul style="margin:6px 0 0 18px; padding:0; font-size:11px;">
          <li><a href="#" class="md-about-link" data-url="https://github.com/kaennchenstruggle">@kaennchenstruggle</a></li>
        </ul>
      </div>

      <!-- v0.9.40 — License-Credits für gebundelte Bibliotheken
           (Nutzer-Hint 2026-05-25). FFmpeg-LGPL verlangt prominente
           Attribution + Source-Link bei Distribution. -->
      <hr style="border:none; border-top:1px solid var(--border); margin:18px 0 12px;">
      <div style="font-size:11.5px; font-weight:600; color:var(--text-dim); margin-bottom:6px;">
        ${t("about.credits.title")}
      </div>
      <div style="font-size:11.5px; color:var(--text-muted); line-height:1.65;">
        ${t("about.credits.intro")}
        <ul style="margin:6px 0 0 18px; padding:0; font-size:11px;">
          <li>
            <a href="#" class="md-about-link" data-url="https://ffmpeg.org/">FFmpeg</a>
            — LGPLv2.1+ / GPLv2+ (${t("about.credits.ffmpeg_gpl", "libx264/libx265 sind GPL-Komponenten")})
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://www.mapbox.com/legal/tos">Mapbox GL JS</a>
            — Mapbox Terms of Service (${t("about.credits.bundled", "gebündelt")})
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://maplibre.org/">MapLibre GL JS</a>
            — BSD-3-Clause (${t("about.credits.maplibre", "Karten ohne Mapbox-Token, gebündelt")}, ${t("about.credits.angepasst", "angepasst")})
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://threejs.org/">three.js</a>
            — MIT (${t("about.credits.three", "3D-Laufpunkt, gebündelt")})
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://leafletjs.com/">Leaflet</a>
            — BSD-2-Clause (${t("about.credits.leaflet", "Web-Karten-Export, gebündelt")})
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://www.libraw.org/">LibRaw</a> — LGPL-2.1 / CDDL-1.0 ·
            <a href="#" class="md-about-link" data-url="https://github.com/letmaik/rawpy">rawpy</a> — MIT
            (${t("about.credits.libraw", "RAW-Fotos entwickeln, gebündelt")})
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://github.com/py-pdf/pypdf">pypdf</a> — BSD-3-Clause
            (${t("about.credits.pypdf", "Text aus PDF-Dokumenten zur Tour für die Suche, gebündelt")})
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://lucide.dev/">Lucide</a>
            — ISC (${t("about.credits.lucide", "Strich-Symbole der Oberfläche, Teile aus Feather (MIT), gebündelt")})
          </li>
          <!-- 03.09.2026 — Kartenanbieter zur Auswahl: Datenquellen mit Lizenz -->
          <li>
            ${t("about.credits.mapdata", "Kartendaten")}:
            <a href="#" class="md-about-link" data-url="https://openfreemap.org/">OpenFreeMap</a> — MIT ·
            <a href="#" class="md-about-link" data-url="https://openmaptiles.org/">OpenMapTiles</a> — BSD-3 / CC BY 4.0
              (${t("about.credits.positron", "Kartenstil „Positron“ von CARTO/OpenMapTiles als Vorlage der Kartenlooks, mitgeliefert")}) ·
            <a href="#" class="md-about-link" data-url="https://www.openstreetmap.org/copyright">OpenStreetMap</a> — ODbL ·
            <a href="#" class="md-about-link" data-url="https://www.maptiler.com/copyright/">MapTiler</a> — MapTiler Cloud Terms (${t("about.credits.own_key", "eigener Schlüssel")}) ·
            <a href="#" class="md-about-link" data-url="https://mapterhorn.com/attribution/">Mapterhorn</a> — ${t("about.credits.mapterhorn", "Geländehöhen aus amtlichen Geländemodellen, offene Lizenzen (CC BY 4.0, dl-de/by-2-0, Licence Ouverte u. a.)")} ·
            <a href="#" class="md-about-link" data-url="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a> — Mapzen/Tilezen (SRTM, EU-DEM, 3DEP ${t("about.credits.etc", "u. a.")}) ·
            ${t("about.credits.orthos", "staatliche Orthofotos der Landesvermessungen (dl-de/by-2-0, CC BY 4.0 u. a.; Nennung im Bild)")}
          </li>
          <!-- 07.09.2026 — Routing und Ortssuche ohne Token (OpenStreetMap-Dienste) -->
          <li>
            ${t("about.credits.routing", "Routen, Wege-Snapping und Ortssuche")}:
            <a href="#" class="md-about-link" data-url="https://project-osrm.org/">OSRM</a> — BSD-2-Clause (${t("about.credits.osrm", "Demo-Server, Auto")}) ·
            <a href="#" class="md-about-link" data-url="https://valhalla.openstreetmap.de/">Valhalla</a> — MIT (FOSSGIS e.&nbsp;V., ${t("about.credits.valhalla", "Fuß/Rad/Auto")}) ·
            <a href="#" class="md-about-link" data-url="https://photon.komoot.io/">Photon</a> — Apache-2.0 (Komoot) ·
            <a href="#" class="md-about-link" data-url="https://nominatim.org/">Nominatim</a> — GPL-2.0 · ${t("about.credits.routing_data", "Daten: OpenStreetMap-Mitwirkende (ODbL)")}
          </li>
          <!-- 22.10.2026 — Sehenswürdigkeiten/Orte: eigene Kacheln aus OSM-Auszügen, sonst Overpass -->
          <li>
            ${t("about.credits.ortsdaten", "Sehenswürdigkeiten und Orte am Weg")}:
            <a href="#" class="md-about-link" data-url="https://overpass-api.de/">Overpass API</a> — AGPL-3.0 (FOSSGIS e.&nbsp;V.) ·
            ${t("about.credits.ortsdaten_kacheln", "eigene Ortsdaten-Kacheln von reisezoom.com, gebaut mit")}
            <a href="#" class="md-about-link" data-url="https://osmcode.org/osmium-tool/">osmium</a> — GPL-3.0 ${t("about.credits.aus", "aus")}
            <a href="#" class="md-about-link" data-url="https://download.geofabrik.de/">Geofabrik</a>-${t("about.credits.auszuege", "Auszügen")} ·
            ${t("about.credits.routing_data", "Daten: OpenStreetMap-Mitwirkende (ODbL)")}
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://pywebview.flowrl.com/">pywebview</a> — BSD-3-Clause ·
            <a href="#" class="md-about-link" data-url="https://python-pillow.org/">Pillow</a> — HPND ·
            <a href="#" class="md-about-link" data-url="https://github.com/tkrajina/gpxpy">gpxpy</a> — Apache-2.0 ·
            <a href="#" class="md-about-link" data-url="https://numpy.org/">NumPy</a> — BSD-3-Clause (${t("about.credits.numpy", "Tonspur mischen")})
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://huggingface.co/google/siglip2-base-patch16-224">SigLIP 2</a> (Google) — Apache-2.0 ·
            <a href="#" class="md-about-link" data-url="https://onnxruntime.ai/">ONNX Runtime</a> (Microsoft) — MIT ·
            <a href="#" class="md-about-link" data-url="https://github.com/huggingface/tokenizers">Tokenizers</a> (Hugging Face) — Apache-2.0
            (${t("about.credits.inhalt", "Inhaltssuche im Foto-Archiv; das Modell wird erst beim Einschalten geladen")})<br>
            ${t("about.credits.immich", "Foto-Inhaltssuche angelehnt an")} <a href="#" class="md-about-link" data-url="https://github.com/immich-app/immich">Immich</a> (${t("about.credits.immich_kein_code", "Idee und Vorverarbeitung, kein Code übernommen")})
          </li>
          <!-- 21.10.2026 — „Auto“ beim Bearbeiten von Fotos aus LightCraft übernommen -->
          <li>
            <a href="#" class="md-about-link" data-url="https://github.com/storytold/lightcraft">LightCraft</a> (ArtCraft Team und Mitwirkende) — MIT / Apache-2.0
            (${t("about.credits.lightcraft", "„Auto“ für Ton und Weißabgleich beim Bearbeiten von Fotos, übernommen und angepasst")})
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://playwright.dev/">Playwright</a> — Apache-2.0 ·
            <a href="#" class="md-about-link" data-url="https://www.chromium.org/">Chromium</a> — BSD-3-Clause (${t("about.credits.chromium", "Render-Engine, gebündelt auf macOS + Windows")})
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://exiftool.org/">ExifTool</a> — Artistic License (${t("about.credits.bundled_mac_win", "gebündelt auf macOS + Windows")})
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://github.com/bigcat88/pillow_heif">pillow-heif</a> — BSD-3-Clause ·
            <a href="#" class="md-about-link" data-url="https://github.com/strukturag/libheif">libheif</a> — LGPL v3
          </li>
          <li>
            <a href="#" class="md-about-link" data-url="https://github.com/polyvertex/fitdecode">fitdecode</a> — MIT (${t("about.credits.fitdecode", "FIT-Import: Garmin/Wahoo")})
          </li>
          <!-- 05.10.2026 — Schriften im Paket (Farbkonzept „Nachtkarte“) -->
          <li>
            <a href="#" class="md-about-link" data-url="https://github.com/IBM/plex">IBM Plex Sans / Mono</a> — SIL OFL 1.1 ·
            <a href="#" class="md-about-link" data-url="https://github.com/googlefonts/caveat">Caveat</a> — SIL OFL 1.1
            (${t("about.credits.schriften", "Schriften der Oberfläche und der Sofortbild-Unterschriften, mitgeliefert")})
          </li>
          <!-- 01.11.2026 — Berg- und Ortsnamen im Gelände (Editorial) -->
          <li>
            <a href="#" class="md-about-link" data-url="https://github.com/CatharsisFonts/Cormorant">Cormorant Garamond</a> — SIL OFL 1.1 ·
            <a href="#" class="md-about-link" data-url="https://github.com/sharanda/manrope">Manrope</a> — SIL OFL 1.1
            (${t("about.credits.schriften_bergnamen", "Schriften der Bergnamen im Gelände, mitgeliefert")})
          </li>
          <!-- 05.10.2026 (Audit F-5) — Herkunft der mitgelieferten Musik und Klicks -->
          <li>${t("about.credits.musik", "Musik und Foto-Klicks: eigene Erzeugung von Reisezoom (aus Zahlen komponiert, keine Samples) — frei für deine Videos")}</li>
          <!-- 05.10.2026 (Audit F-3) — die übrigen gebündelten Python-Pakete aus requirements.txt -->
          <li>
            <a href="#" class="md-about-link" data-url="https://github.com/hMatoba/Piexif">piexif</a> — MIT ·
            <a href="#" class="md-about-link" data-url="https://github.com/arsenetar/send2trash">Send2Trash</a> — BSD-3-Clause ·
            <a href="#" class="md-about-link" data-url="https://requests.readthedocs.io/">Requests</a> — Apache-2.0 ·
            <a href="#" class="md-about-link" data-url="https://cryptography.io/">cryptography</a> — Apache-2.0 / BSD-3-Clause ·
            <a href="#" class="md-about-link" data-url="https://github.com/jaraco/keyring">keyring</a> — MIT ·
            <a href="#" class="md-about-link" data-url="https://github.com/imageio/imageio-ffmpeg">imageio-ffmpeg</a> — BSD-2-Clause ·
            <a href="#" class="md-about-link" data-url="https://github.com/python/tzdata">tzdata</a> — Apache-2.0 ·
            <a href="#" class="md-about-link" data-url="https://github.com/ronaldoussoren/pyobjc">PyObjC</a> — MIT (macOS) ·
            <a href="#" class="md-about-link" data-url="https://github.com/pythonnet/pythonnet">pythonnet</a> — MIT (Windows)
          </li>
        </ul>
      </div>
    `,
    footer: `<button class="btn btn-primary" id="md-about-ok">${t("common.ok")}</button>`,
  });
  document.getElementById("md-about-ok").onclick = () => openModal({}).close();
  // v0.9.40 — Credits-Links via Bridge im externen Browser öffnen
  document.querySelectorAll(".md-about-link").forEach(a => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const url = a.dataset.url;
      try { if (url && api().open_url) api().open_url(url); }
      catch (_) { window.open(url, "_blank"); }
    });
  });
  // v0.9.289 — Platzhalter-Spenden-Buttons: noch kein echter Link hinterlegt →
  // sanfter Hinweis statt toter Seite (Marc trägt Links in SUPPORT_LINKS ein).
  document.querySelectorAll(".md-support-todo").forEach(a => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      try { toast(t("about.support.todo"), "info"); } catch (_) {}
    });
  });
  // Topbar-Version auf Backend-Version syncen — 25.09.2026 (Klicktest AL-07): über
  // versionAnzeigen, sonst fiel „· TEST“ nach dem Über-Dialog weg.
  versionAnzeigen(info);
  // v0.9.280 — manueller Update-Check aus dem Über-Dialog
  const upBtn = document.getElementById("about-check-update");
  if (upBtn) upBtn.onclick = async () => {
    const prev = upBtn.textContent;
    upBtn.textContent = t("update.checking");
    upBtn.disabled = true;
    try { await checkForUpdate(true); }
    finally { upBtn.textContent = prev; upBtn.disabled = false; }
  };
}

// ── Init ───────────────────────────────────────────────────────────────────

// Globale Wrapper damit das macOS-Menü „Einstellungen…" sie via
// `window.evaluate_js("window.openSettingsModal()")` aufrufen kann.
window.openSettingsModal = openSettingsModal;
window.openMapboxHelpModal = openMapboxHelpModal;
window.openHelpModal = openHelpModal;
window.openAboutModal = openAboutModal;

/**
 * Beim allerersten Start (oder wenn der Token aus settings.json gelöscht
 * wurde) zeigen wir ein nicht-schließbares Onboarding-Modal mit Anleitung
 * + Input-Field. Erst nach Eingabe eines gültigen `pk.`-Tokens läuft die
 * App normal weiter.
 */
async function openFirstRunMapboxModal() {
  // 03.09.2026 — Seit der Anbieterauswahl braucht der Start keinen Token mehr:
  // kostenlose Satellitenbilder (staatliche Orthofotos) und Karten (OpenFreeMap)
  // sind sofort da. Der Dialog sagt nur noch, dass es losgeht und wo später ein
  // Schlüssel hingehört.
  return new Promise(resolve => {
    openModal({
      title: t("first_run.title2", "Karten sind schon dabei — es geht sofort los"),   // 19.10.2026 (Audit) — nicht zweimal „Willkommen“ hintereinander
      body: `
        ${_dialogBanner("banner-karten", t("first_run.banner_oben", "Ohne Anmeldung, ohne Schlüssel"), t("first_run.banner", "Karten und Satellitenbilder sind dabei"))}
        <p>${t("first_run.intro2", "Karten und Satellitenbilder sind ohne Anmeldung dabei: kostenlose Luftbilder der Landesvermessungen (Deutschland, Österreich, Schweiz, Spanien, Frankreich und weitere), OpenStreetMap-Karten und ein 3D-Gelände. Damit gerenderte Videos dürfen auf YouTube & Co. veröffentlicht werden — die Nennung der Quelle steht automatisch im Bild.")}</p>
        <p class="muted" style="font-size:11.5px; line-height:1.5;"><b style="color:var(--text)">${t("first_run.keys_title", "Mehr Stile mit eigenem Schlüssel (optional)")}:</b>
          ${t("first_run.keys_desc", "MapTiler (Satellit weltweit, Videos bis 100.000 Abonnenten erlaubt) und Mapbox (Videos nur mit gekauften Rechten) lassen sich jederzeit unter Einstellungen → Kartenanbieter eintragen.")}</p>
        ${_lernenFrageHtml("md-fr-lernen")}
        <p class="muted" style="margin-top:10px; font-size:11px;">${t("first_run.change_later_hint")}</p>
      `,
      footer: `
        <button class="btn" id="md-fr-quiz">${t("quiz.title", "Was passt zu dir?")}</button>
        <button class="btn" id="md-fr-settings">${t("common.settings", "Einstellungen")}</button>
        <button class="btn btn-primary" id="md-fr-go">${t("first_run.btn.go", "Los geht's")}</button>
      `,
      closable: false,
    });
    const fertig = async () => {
      // 24.10.2026 — die Logbuch-Frage ist damit beantwortet (Haken an oder aus); „Neu in …“ kommt erst bei der nächsten Version
      const teilen = !!document.getElementById("md-fr-lernen")?.checked;
      await saveSettings({ onboarding_done: true, logbuch_lernen_teilen: teilen, logbuch_lernen_gefragt: true, willkommen_beim_start: true,
                           version_zuletzt: (window.__rzAppInfo && window.__rzAppInfo.version) || "" }, { immediate: true });
      openModal({}).close();
      resolve();
    };
    // 05.10.2026 — „Los geht's" = neuer Nutzer: danach einmal die Startseite nach Aufgaben
    document.getElementById("md-fr-go").onclick = async () => {
      await fertig();
      try { if (typeof window.rzStartseiteNachEinrichtung === "function") window.rzStartseiteNachEinrichtung(); } catch (_) {}
    };
    // Direkt zur Rechte-Tabelle + Quiz (Einstellungen → Karten → Überblick)
    document.getElementById("md-fr-quiz").onclick = async () => {
      await fertig();
      try { window.localStorage.setItem("rz_settings_tab", "karten"); window.localStorage.setItem("rz_settings_subtab_karten", "ueberblick"); } catch (_) {}
      try { openSettingsModal(); } catch (_) {}
    };
    document.getElementById("md-fr-settings").onclick = async () => {
      await fertig();
      try { openSettingsModal(); } catch (_) {}
    };
  });
}

/** 24.10.2026 (Marc: „das mit dem Logbuch direkt abfragen“) — die Frage, ob Logbuch-Korrekturen anonym geteilt werden
 *  (core/lernen.py). Erststart: als Haken (Standard aus). */
function _lernenFrageHtml(id) {
  // 24.10.2026 (Marc: „total lieblos. da muss ein Bild hin“) — Bild vom Art-Menü, dazu was rausgeht und was bleibt
  const I = (n) => (typeof rzIcon === "function" ? rzIcon(n, { size: 14 }) : "");
  return `<div class="rz-lernen-frage">
      <img class="rzlf-bild" src="${(window.__rzAssetBase || "")}img/quickstart/logbuch-frage.jpg" alt="" onerror="this.remove()">
      <div class="rzlf-text">
        <p class="rzlf-titel">${I("sparkles")} ${t("lernen.frage.titel", "Logbuch verbessern helfen?")}</p>
        <p class="rzlf-lead">${t("lernen.frage.lead", "Wenn du die Art eines Eintrags korrigierst — etwa „Rad“ statt „Laufen“ —, lernt die Erkennung daraus. Das verbesserte Modell kommt mit den Updates zu allen zurück.")}</p>
        <div class="rzlf-listen">
          <div class="rzlf-raus"><span class="rzlf-kopf">${I("upload")} ${t("lernen.frage.raus_titel", "Geht anonym raus")}</span>
            <span>${t("lernen.frage.raus", "Tempo · Stillstand · Steigung · Wegart · richtige Art")}</span></div>
          <div class="rzlf-bleibt"><span class="rzlf-kopf">${I("lock")} ${t("lernen.frage.bleibt_titel", "Bleibt bei dir")}</span>
            <span>${t("lernen.frage.bleibt", "Orte · Uhrzeiten · Namen · Fotos")}</span></div>
        </div>
        ${id ? `<label class="rzlf-haken"><input type="checkbox" id="${id}"> <span>${t("settings.lernen_teilen.label", "Logbuch-Korrekturen anonym teilen, damit die Erkennung für alle besser wird")}</span></label>` : ""}
        <p class="rzlf-spaeter">${t("lernen.frage.spaeter", "Lässt sich jederzeit ändern: Einstellungen → Allgemein.")}</p>
      </div>
    </div>`;
}

/** 24.10.2026 — Bildleiste oben in Erststart und „Neu in …“ (Bilder aus scripts/willkommen_bilder.py). */
function _dialogBanner(bild, oben, gross) {
  return `<div class="rz-dlg-banner"><img src="${(window.__rzAssetBase || "")}img/quickstart/${bild}.jpg" alt="" onerror="this.parentElement.remove()">
      <div class="rz-dlg-banner-text"><span>${oben}</span><b>${gross}</b></div></div>`;
}

/** 24.10.2026 (Marc: „wenn die neue Version das 1. Mal gestartet wird, sollte das auch kommen“) — beim ersten Start einer
 *  neuen Version einmal „Neu in GPS Studio …“: Link zu den Neuerungen seit der vorigen Version und — bis sie einmal
 *  beantwortet ist — die Logbuch-Frage mit „Ja, anonym teilen“ / „Nein, danke“. Nicht in Tests (RZ_KEIN_WILLKOMMEN). */
async function neueVersionZeigen(info) {
  const v = info && info.version;
  const s = _settingsCache || {};
  if (!v || !s.onboarding_done || (info && info.kein_willkommen) || window.__rzKeinPmBoot) return;
  const alt = s.version_zuletzt || "";
  if (alt === v) return;
  const fragen = !s.logbuch_lernen_gefragt;
  await new Promise((resolve) => {
    openModal({
      title: t("neu.titel", "Neu in GPS Studio {v}", { v }),
      body: `${_dialogBanner("banner-neu", "GPS Studio", t("neu.banner", "Version {v}", { v }))}
             <p>${alt ? t("neu.text_seit", "Seit {alt} ist einiges dazugekommen — die Übersicht steht in den Neuerungen.", { alt })
                      : t("neu.text", "Die Übersicht der Neuerungen steht im Changelog.")}</p>
             ${fragen ? _lernenFrageHtml("") : ""}`,
      footer: `<button class="btn" id="md-neu-ueberblick">${t("willkommen.ueberblick", "Überblick")}</button>
               <button class="btn" id="md-neu-was">${t("neu.was_ist_neu", "Was ist neu?")}</button>
               ${fragen ? `<button class="btn" id="md-neu-nein">${t("lernen.frage.nein", "Nein, danke")}</button>
                           <button class="btn btn-primary" id="md-neu-ja">${t("lernen.frage.ja", "Ja, anonym teilen")}</button>`
                        : `<button class="btn btn-primary" id="md-neu-ok">${t("common.ok", "OK")}</button>`}`,
      closable: true,
      onClose: () => resolve(),
    });
    const fertig = async (teilen) => {
      const patch = { version_zuletzt: v };
      if (teilen !== undefined) { patch.logbuch_lernen_teilen = teilen; patch.logbuch_lernen_gefragt = true; }
      try { await saveSettings(patch, { immediate: true }); } catch (_) {}
      try { openModal({}).close(); } catch (_) {}
      resolve();
    };
    const knopf = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = fn; };
    knopf("md-neu-was", () => { _updateWasIstNeu({ current: alt || v }); });
    knopf("md-neu-ueberblick", async () => { await fertig(undefined); if (typeof window.rzWillkommen === "function") window.rzWillkommen(); });
    knopf("md-neu-ja", () => fertig(true));
    knopf("md-neu-nein", () => fertig(false));
    knopf("md-neu-ok", () => fertig(undefined));
  });
  // auch bei „×“: diese Version gilt als gesehen (die Frage kommt dann bei der nächsten Version wieder)
  if ((_settingsCache || {}).version_zuletzt !== v) { try { await saveSettings({ version_zuletzt: v }, { immediate: true }); } catch (_) {} }
}

// v0.9.280 (Nutzer-Wunsch) — In-App-Update-Check (Stufe 1: nur Hinweis-Banner,
// kein Selbst-Update). Fragt das Backend (throttelt GitHub auf alle 12 h) und
// zeigt bei neuerer Version ein dismissbares Banner unter der Topbar. `force`
// (manueller „Suchen"-Button im Über-Dialog) umgeht Throttle + zeigt Toast.
async function checkForUpdate(force = false) {
  // 27.09.2026 (Marc: „der Dialog hängt"): Die manuelle Suche aus dem Über-Dialog zeigte bei
  // einer neuen Version nur das Banner unter der Kopfleiste — HINTER dem offenen Dialog. Der
  // Knopf sprang zurück, sonst passierte sichtbar nichts. Manuell (Menü, Über-Dialog) läuft
  // die Suche jetzt in einem eigenen Update-Fenster mit Ergebnis und „Jetzt aktualisieren".
  if (force) { openUpdateModal(); return; }
  let res;
  try { res = await api().check_for_update(false); } catch (_) { return; }
  if (!res || !res.ok) return;
  _updateBannerZeigen(res);
}
window.checkForUpdate = checkForUpdate;

function _updateWasIstNeu(res) {
  try {
    const base = res.changelog_url || "https://reisezoom.com/downloads/gps-studio/latest/changelog.html";
    api().open_url(base + (base.indexOf("?") >= 0 ? "&" : "?") + "since=" + encodeURIComponent(res.current || ""));
  } catch (_) {}
}

function _updateBannerZeigen(res) {
  const banner = document.getElementById("update-banner");
  if (!banner) return;
  if (!(res.available && !res.dismissed)) { banner.hidden = true; return; }
  const txt = document.getElementById("update-banner-text");
  if (txt) txt.innerHTML = t("update.banner", { v: res.latest });
  const dl = document.getElementById("update-banner-dl");
  if (dl) {
    const selbst = !!(res.selbst && res.selbst.ok);
    dl.textContent = selbst ? t("update.jetzt", "Jetzt aktualisieren") : t("update.download");
    dl.onclick = () => {
      if (selbst) { banner.hidden = true; openUpdateModal(res); return; }
      try { api().open_url(res.download_url || res.page_url); } catch (_) {}
    };
  }
  const cl = document.getElementById("update-banner-changelog");
  if (cl) { cl.textContent = t("update.whatsnew", "Was ist neu?"); cl.onclick = () => _updateWasIstNeu(res); }
  const x = document.getElementById("update-banner-close");
  if (x) x.onclick = () => { banner.hidden = true; try { api().update_dismiss(res.latest); } catch (_) {} };
  banner.hidden = false;
}

/** 27.09.2026 — Update-Fenster: suchen → Ergebnis → (Mac) laden, prüfen, neu starten /
 *  (Windows) Installer laden, prüfen, starten. `vorab` = schon bekanntes Suchergebnis. */
async function openUpdateModal(vorab) {
  let _poll = null, _zu = false;
  const m = openModal({
    title: "⬆️ " + t("update.titel", "GPS Studio aktualisieren"),
    body: `<div id="upd-body" class="upd-body"><p class="muted">${t("update.checking")}</p></div>`,
    footer: `<div id="upd-foot" style="display:flex; gap:8px; justify-content:flex-end; width:100%;"></div>`,
    onClose: () => { _zu = true; if (_poll) clearInterval(_poll); },
  });
  const body = () => document.getElementById("upd-body");
  const foot = () => document.getElementById("upd-foot");
  const knopf = (id, text, primaer) => `<button class="btn${primaer ? " btn-primary" : ""}" id="${id}">${text}</button>`;
  const zeigen = (html, knoepfe) => { const b = body(), f = foot(); if (b) b.innerHTML = html; if (f) f.innerHTML = knoepfe || ""; };
  const schliessen = () => { try { m.close(); } catch (_) {} };
  const mb = (n) => (n / 1048576).toFixed(0);

  let res = vorab;
  if (!res) {
    try { res = await api().check_for_update(true); } catch (_) { res = null; }   // warte-ok: das Update-Fenster zeigt selbst „Suche…“
  }
  if (_zu) return;
  if (!res || !res.ok) {
    zeigen(`<p>${t("update.error")}</p>`, knopf("upd-ok", t("common.ok", "OK"), true));
    document.getElementById("upd-ok").onclick = schliessen;
    return;
  }
  if (!res.available) {
    zeigen(`<p>✅ ${t("update.uptodate", { v: res.current })}</p>`, knopf("upd-ok", t("common.ok", "OK"), true));
    document.getElementById("upd-ok").onclick = schliessen;
    const b = document.getElementById("update-banner"); if (b) b.hidden = true;
    return;
  }
  const selbst = !!(res.selbst && res.selbst.ok);
  const grundText = {
    rechte: t("update.grund_rechte", "Für den Ordner, in dem GPS Studio liegt, fehlen Schreibrechte."),
    nicht_installiert: t("update.grund_installiert", "GPS Studio läuft nicht aus dem Programme-Ordner."),
    nicht_gebuendelt: t("update.grund_entwicklung", "Entwicklerfassung — bitte über git aktualisieren."),
    plattform: t("update.grund_plattform", "Unter Linux aktualisierst du über den Quellcode."),
  }[(res.selbst && res.selbst.grund) || ""] || "";
  const art = (res.selbst && res.selbst.art) || "";
  const hinweis = !selbst ? `<p class="muted">${t("update.nur_download", "Die neue Version lädst du wie gewohnt herunter.")} ${grundText}</p>`
    : art === "installer" ? `<p class="muted">${t("update.hinweis_win", "GPS Studio lädt den Installer, prüft ihn und startet ihn. Die App schließt sich dafür; der Installer ersetzt die alte Version.")}</p>`
    : `<p class="muted">${t("update.hinweis_mac", "GPS Studio lädt die neue Version, prüft sie und startet danach neu. Deine Projekte bleiben, wie sie sind; die alte Version landet im Papierkorb.")}</p>`;
  zeigen(`<p>${t("update.verfuegbar", { v: res.latest, a: res.current })}</p>${hinweis}`,
    `<button class="btn btn-ghost" id="upd-neu">${t("update.whatsnew", "Was ist neu?")}</button>` +
    knopf("upd-spaeter", t("update.spaeter", "Später"), false) +
    (selbst ? knopf("upd-los", t("update.jetzt", "Jetzt aktualisieren"), true)
            : knopf("upd-dl", t("update.download"), true)));
  document.getElementById("upd-neu").onclick = () => _updateWasIstNeu(res);
  document.getElementById("upd-spaeter").onclick = schliessen;
  if (!selbst) {
    document.getElementById("upd-dl").onclick = () => { try { api().open_url(res.download_url || res.page_url); } catch (_) {} schliessen(); };
    return;
  }
  document.getElementById("upd-los").onclick = async () => {
    zeigen(`<p>${t("update.laedt", { v: res.latest })}</p><div class="upd-balken"><div id="upd-fill"></div></div><p class="muted" id="upd-zahl">0 %</p>`,
      knopf("upd-abbr", t("common.cancel", "Abbrechen"), false));
    document.getElementById("upd-abbr").onclick = async () => { try { await api().update_abbrechen(); } catch (_) {} };   // warte-ok: kehrt sofort zurück
    let st;
    try { st = await api().update_starten(); } catch (e) { st = { ok: false, error: String(e) }; }   // warte-ok: Fortschrittsbalken im Update-Fenster
    if (!st || !st.ok) {
      zeigen(`<p>⚠️ ${(st && st.error) || t("update.fehler", "Das Update ist fehlgeschlagen.")}</p>`,
        knopf("upd-dl2", t("update.download"), true) + knopf("upd-zu", t("common.close", "Schließen"), false));
      document.getElementById("upd-dl2").onclick = () => { try { api().open_url(res.download_url || res.page_url); } catch (_) {} schliessen(); };
      document.getElementById("upd-zu").onclick = schliessen;
      return;
    }
    _poll = setInterval(async () => {
      let z; try { z = await api().update_status(); } catch (_) { return; }   // warte-ok: Abfrage alle 400 ms für den eigenen Balken
      if (!z || _zu) return;
      if (z.phase === "laden") {
        const pct = z.total ? Math.floor(100 * z.bytes / z.total) : 0;
        const fill = document.getElementById("upd-fill"); if (fill) fill.style.width = pct + "%";
        const zahl = document.getElementById("upd-zahl"); if (zahl) zahl.textContent = `${pct} % · ${mb(z.bytes || 0)} / ${mb(z.total || 0)} MB`;
      } else if (z.phase === "pruefen") {
        const zahl = document.getElementById("upd-zahl"); if (zahl) zahl.textContent = t("update.prueft", "Prüfe Signatur und Prüfsumme …");
        const fill = document.getElementById("upd-fill"); if (fill) fill.style.width = "100%";
        const f = foot(); if (f) f.innerHTML = "";
      } else if (z.phase === "bereit") {
        clearInterval(_poll); _poll = null;
        const win = z.art === "installer";
        zeigen(`<p>✅ ${win ? t("update.bereit_win", "Der Installer ist geladen und geprüft.") : t("update.bereit_mac", { v: z.version })}</p>`
          + `<p class="muted">${win ? t("update.neustart_win", "GPS Studio schließt sich jetzt und startet den Installer.") : t("update.neustart_mac", "GPS Studio beendet sich und startet in wenigen Sekunden neu.")}</p>`,
          knopf("upd-spaeter2", t("update.spaeter", "Später"), false) + knopf("upd-neustart", win ? t("update.installieren", "Jetzt installieren") : t("update.neustarten", "Jetzt neu starten"), true));
        document.getElementById("upd-spaeter2").onclick = schliessen;
        document.getElementById("upd-neustart").onclick = async () => {
          const b = document.getElementById("upd-neustart"); if (b) b.disabled = true;
          let r; try { r = await api().update_anwenden(); } catch (e) { r = { ok: false, error: String(e) }; }   // warte-ok: die App beendet sich danach
          if (!r || !r.ok) { toast((r && r.error) || t("update.fehler", "Das Update ist fehlgeschlagen."), "error", 8000); if (b) b.disabled = false; }
        };
      } else if (z.phase === "fehler" || z.phase === "abgebrochen") {
        clearInterval(_poll); _poll = null;
        const txt = z.phase === "abgebrochen" ? t("update.abgebrochen", "Update abgebrochen.") : `⚠️ ${z.code ? t("update.err." + z.code, z.error || "") : (z.error || t("update.fehler", "Das Update ist fehlgeschlagen."))}`;
        zeigen(`<p>${txt}</p>`, knopf("upd-dl3", t("update.download"), false) + knopf("upd-zu3", t("common.close", "Schließen"), true));
        document.getElementById("upd-dl3").onclick = () => { try { api().open_url(res.download_url || res.page_url); } catch (_) {} schliessen(); };
        document.getElementById("upd-zu3").onclick = schliessen;
      }
    }, 400);
  };
}
window.openUpdateModal = openUpdateModal;


// v0.9.317 — „Als <Format> exportieren" (Menü). Exportiert den aktuell geladenen
// Track (auch aus FIT/NMEA/KML/… importiert) in jedes Zielformat:
// GPX · KML · KMZ · TCX · GeoJSON · CSV. Nutzt core.trackio (geteilt mit dem Web).
async function exportCurrent(fmt) {
  fmt = (fmt || "gpx").toLowerCase();
  let res;
  try { res = await rzWarten("export_current", () => api().export_current(fmt)); }
  catch (_) { toast(t("export.error", "Export fehlgeschlagen."), "warn"); return; }
  if (!res) return;
  if (res.cancelled) return;
  if (res.ok) toast(t("export.done", "Exportiert") + " (" + (res.fmt || fmt).toUpperCase() + ")", "success");
  else toast(res.error === "Kein Track geladen."
        ? t("export.no_track", "Kein Track geladen.")
        : (res.error || t("export.error", "Export fehlgeschlagen.")), "warn");
}
window.exportCurrent = exportCurrent;
// Rückwärtskompatible Wrapper (alte Menü-Trigger / evtl. Aufrufer)
window.exportCurrentGpx = () => exportCurrent("gpx");
window.exportCurrentCsv = () => exportCurrent("csv");

// 22.08.2026 — Projekt-Export/-Import (.rzproj): Track + alle Projekte der
// Session + Foto-Vorschauen in EINER Datei. Läuft ohne Cloud.
window.exportProject = async function () {
  let res;
  // 05.09.2026 (Audit): Schwarm/Reise hängt am Kontext `menge:…` — den mitgeben,
  // sonst exportiert die Brücke nur die Einzel-Sitzung der ersten Tour (leeres Paket).
  const _sess = (typeof getActiveSession === "function") ? getActiveSession() : null;
  const _kontext = (_sess && _sess.track_hash) || "";
  try { res = await rzWarten("projekt_exportieren", () => api().projekt_exportieren("", "", _kontext)); } catch (e) { toast(String(e), "error"); return; }
  if (!res || res.cancelled) return;
  if (res.ok) toast(t("projekt.export_ok", "Projekt exportiert") + ` (${res.projekte} ${t("projekt.projekte", "Projekte")})`, "success", 5000);
  else toast(res.error || t("export.error", "Export fehlgeschlagen."), "warn", 6000);
};
window.importProject = async function (pfad) {
  let res;
  try { res = await rzWarten("projekt_importieren", () => api().projekt_importieren(pfad || "")); } catch (e) { toast(String(e), "error"); return; }
  if (!res || res.cancelled) return;
  if (!res.ok) { toast(res.error || t("projekt.import_fehler", "Import fehlgeschlagen."), "warn", 7000); return; }
  toast(t("projekt.import_ok", "Projekt importiert") + ` (${res.projekte} ${t("projekt.projekte", "Projekte")})`, "success", 5000);
  try { window.dispatchEvent(new CustomEvent("rz-touren-geaendert")); } catch (_) {}   // offenes Archiv zeigt die neue Tour
  // 05.09.2026 (Audit): Mehr-Touren-Paket → das Projekt wie aus dem Archiv öffnen
  // (lädt alle Touren als Schwarm/Reise), nicht nur die erste Tour.
  // 07.10.2026 (Web-Version): Projekt ohne GPS → ebenso über das Archiv öffnen (lädt die Etappe als Haupt-Track)
  if ((res.menge || res.frei) && res.project_id && typeof window.rzProjektOeffnen === "function") {
    try { await window.rzProjektOeffnen(res.project_id); applog && applog("info", `[importProject] ${res.frei ? "Projekt ohne GPS" : "Menge"} geöffnet: ${res.project_id}`); }
    catch (e) { applog && applog("error", `[importProject] Menge öffnen wirft: ${e}`); }
    return;
  }
  // Den Track laden → Session mit den importierten Projekten wird aktiv.
  //
  // 25.08.2026 (Beta-Tester, Video): Hier wurde JEDER Fehlschlag verschluckt —
  // `loadGlobalGpx` WIRFT nicht, sondern gibt `false` zurück, und der alte
  // try/catch sah nur Ausnahmen. Ergebnis: „Projekt importiert ✓" als Erfolg,
  // aber leere Karte und kein Track — und im Log stand nichts dazu. Jetzt wird
  // jeder der drei Fälle benannt und protokolliert.
  let geladen = false;
  try {
    if (!res.datei) {
      applog && applog("error", "[importProject] Umschlag ohne Track-Datei");
    } else if (typeof window.loadGlobalGpx !== "function") {
      applog && applog("error", "[importProject] loadGlobalGpx fehlt");
    } else {
      geladen = await window.loadGlobalGpx(res.datei, { stumm: true });
      applog && applog(geladen ? "info" : "error",
        `[importProject] Track nachladen: ${geladen ? "ok" : "FEHLGESCHLAGEN"} · ${res.datei}`);
    }
  } catch (e) {
    applog && applog("error", `[importProject] Track nachladen wirft: ${e}`);
  }
  if (!geladen) {
    // Ohne Track sind die importierten Keyframes zwar da, aber nichts zu sehen —
    // das sah für den Tester nach „Import unvollständig" aus.
    toast(t("projekt.import_track_nicht_geladen",
      "Die Projekte sind da, aber der Track konnte nicht geladen werden. Öffne ihn von Hand: {pfad}")
      .replace("{pfad}", res.datei || "—"), "warn", 12000);
  }
};

/** 25.09.2026 (Klicktest ER-01/AL-07) — Versionsanzeige oben rechts an EINER Stelle
 *  zeichnen: Version plus gelbes „· TEST“, solange die Testrechner-Sperre aktiv ist.
 *  Wer die Anzeige neu schreibt, ruft das hier auf — sonst verschwindet die Kennung. */
let _versionInfo = null;
function versionAnzeigen(info) {
  const tv = document.getElementById("topbar-version");
  if (!tv || !info) return;
  _versionInfo = info;
  if (info.version) tv.textContent = "v" + info.version;
  const test = Array.isArray(info.testrechner);
  tv.classList.toggle("ist-testrechner", test);
  document.body.classList.toggle("testrechner", test);
  if (test) {
    tv.textContent += " · TEST";
    // Lauf 2 (ER-01): der Willkommens-/Bibliotheks-Schleier zeigt dieselbe Kennung MIT Versionsnummer
    try { document.documentElement.style.setProperty("--rz-test-kennung", JSON.stringify(tv.textContent)); } catch (_) {}
    tv.title = t("app.testrechner_tip", "Testrechner: Löschen und Überschreiben nur in {pfade}")
      .replace("{pfade}", info.testrechner.join(", ") || "—");
  }
}
window.rzVersionAnzeigen = versionAnzeigen;
// Sprachwechsel: Tooltip der TEST-Kennung in der neuen Sprache (BI-03)
window.addEventListener("rz-i18n-ready", () => { if (_versionInfo) versionAnzeigen(_versionInfo); });

window.addEventListener("DOMContentLoaded", async () => {
  await whenApiReady();
  // v0.9.472 — Boot-Schritt-Logging: zeigt in Bug-Report-Logs GENAU, bis wohin der
  // Start kam. Fehlt eine der Zeilen, hängt es an genau diesem await (Beta-Tester-
  // Diagnose ohne Rätselraten). applog geht erst NACH whenApiReady zuverlässig durch.
  applog && applog("info", "[boot] api-ready");
  // 18.12.2026 — Archiv-Einstellung „Tourname aus“ (gpx | datei) für Tourlisten, die den Namen selbst ableiten.
  // Nicht abwarten: eine kleine Abfrage, die Listen fragen sie erst beim Laden einer Tour.
  try {
    if (window.pywebview && window.pywebview.api && window.pywebview.api.library_name_quelle) {
      window.pywebview.api.library_name_quelle("").then(r => { if (r && r.ok) window.__rzNameQuelle = r.quelle; }).catch(() => {});   // warte-ok: Hintergrund
    }
  } catch (_) {}
  // 02.09.2026 — Die Bibliothek ist die Voraussetzung für alles Weitere.
  // Ist sie nicht offen (Erststart, Platte ab, belegt, defekt), legt sich
  // hier eine Erklärung mit Auswegen über das Fenster. Der restliche Start
  // läuft trotzdem durch, damit Sprache und Menüs funktionieren.
  // 03.09.2026 (Beta-Tester, spanische Oberfläche): Die Bibliotheks-Dialoge
  // („Willkommen", „Deine Daten sind umgezogen") kamen auf Deutsch, weil die
  // Sprache erst NACH der Bibliotheksprüfung geladen wurde. Die Strings
  // kommen vom Backend (i18n_get_strings liest die Einstellungen selbst) und
  // brauchen die Bibliothek nicht — also zuerst die Sprache.
  await loadI18n();
  applog && applog("info", "[boot] i18n geladen");
  // 25.09.2026 (Klicktest ER-01): TEST-Kennung und Browser-Speicher-Reset VOR der
  // Bibliotheksprüfung — Willkommen/Bibliothekswahl legen sich über das ganze Fenster,
  // und bis hierher stand dort nie „TEST“.
  let _appInfoFrueh = null;
  try { _appInfoFrueh = await api().get_app_info(); } catch (_) {}
  if (_appInfoFrueh && _appInfoFrueh.ui_frisch) {
    try { localStorage.clear(); sessionStorage.clear(); } catch (_) {}
    applog("info", "[ui] Browser-Speicher geleert (ui-zuruecksetzen) — lade neu");
    location.reload();
    return;
  }
  versionAnzeigen(_appInfoFrueh);
  window.__rzAppInfo = _appInfoFrueh;
  try { await window.rzBibPruefen(); } catch (e) { applog && applog("warn", "[boot] bib: " + e); }
  applog && applog("info", "[boot] bibliothek geprueft");
  await loadSettings();
  applog && applog("info", "[boot] settings geladen");
  applyI18nToModuleManifests();

  document.getElementById("topbar-settings").addEventListener("click", openSettingsModal);
  // v0.9.288 — Topbar aufgeräumt (Marc): Hilfe/Feedback/YouTube/Blog sind aus der
  // Topbar raus und leben jetzt im macOS-Menü („Datei"/„Hilfe", siehe app.py).
  // openHelpModal/openBugReportModal bleiben als Funktionen erhalten (Menü ruft
  // openBugReportModal direkt; einzelne Help-Items hängen direkt am Menü).

  // Topbar-Version + Edition aus Backend syncen (sonst hardcoded v0.2 im HTML)
  // v0.9.331 — Edition bestimmt, welche Module sichtbar sind + Karten-Default.
  try {
    const info = await api().get_app_info();
    // 25.09.2026 — Testumgebung zurückgesetzt: Browser-Speicher einmal leeren und neu laden
    if (info && info.ui_frisch) {
      try { localStorage.clear(); sessionStorage.clear(); } catch (_) {}
      applog("info", "[ui] Browser-Speicher geleert (ui-zuruecksetzen) — lade neu");
      location.reload();
      return;
    }
    window.RZ_EDITION = (info && info.edition) || "full";
    // 25.09.2026 — Testrechner: sichtbar „TEST", damit kein Bildschirmfoto mit der echten App verwechselt wird
    versionAnzeigen(info);
    if (info && info.name) document.title = info.name;
    if (window.RZ_EDITION === "geotagger") {
      document.body.classList.add("edition-geotagger");
      const bs = document.getElementById("brand-sub");
      if (bs) bs.textContent = "Geotagger";
    }
  } catch (_) { window.RZ_EDITION = window.RZ_EDITION || "full"; }

  // v0.9.280 — Update-Check im Hintergrund (blockiert den Start nicht).
  setTimeout(() => { checkForUpdate(false); }, 1500);

  // First-Run: nur wenn die Settings-Datei noch nie eine Mapbox-Entscheidung
  // gespeichert haben → blockierendes Modal mit zwei Optionen:
  //   1) Mapbox-Token eintragen (volle Features)
  //   2) Ohne Token starten — dann OSM als Fallback (kein Satellite, kein 3D)
  // v0.9.331 — Solo-Geotagger: KEIN Mapbox-Nag. Der Tagger braucht nur eine
  // Übersichtskarte zum Verorten der Fotos → immer OSM (kein Token, keine
  // Kreditkarte). Onboarding wird still als erledigt markiert + force_osm gesetzt.
  if (window.RZ_EDITION === "geotagger") {
    // v0.9.374 — NICHTS mehr persistieren! Solo-Geotagger und Vollversion teilen sich
    // dieselbe settings.json (~/…/Reisezoom GPS Studio/). Persistierte die Solo-App
    // `force_osm:true`, erbte die Vollversion es und fiel trotz Mapbox-Token auf OSM
    // zurück (kein Satellit/3D/Render — Marc-Bug 2026-07-01). Fix: den OSM-Zwang + das
    // „kein First-Run-Nag" NUR IN-MEMORY für diese Session setzen. Die Platte (und damit
    // die Vollversion) bleibt komplett unberührt.
    if (_settingsCache) { _settingsCache.onboarding_done = true; _settingsCache.force_osm = true; }
  } else {
    const onboardingDone = !!(_settingsCache && _settingsCache.onboarding_done);
    applog && applog("info", `[boot] onboarding_done=${onboardingDone}`);
    if (!onboardingDone) {
      // v0.9.472 — Start-Watchdog aussetzen, solange der Dialog auf den Nutzer wartet.
      // Sonst legt sich nach 25 s der „konnte nicht starten"-Screen über den Dialog
      // (Beta-Tester: DAU überlegte >25 s → Endlos-„Zeitüberschreitung").
      window.__rzOnboarding = true;
      try { await openFirstRunMapboxModal(); }
      finally { window.__rzOnboarding = false; }
      applog && applog("info", "[boot] onboarding-Dialog geschlossen");
    } else {
      window.__rzOnboarding = true;   // wie oben: der Start-Watchdog wartet, solange der Dialog offen ist
      try { await neueVersionZeigen(_appInfoFrueh); } catch (e) { applog && applog("warn", "[boot] neu in version: " + e); }
      finally { window.__rzOnboarding = false; }
      // 24.10.2026 — Überblick bei jedem Start, solange „Beim Start zeigen“ an ist (nicht in Tests)
      if (_settingsCache && _settingsCache.willkommen_beim_start === true && !window.__rzKeinPmBoot
          && !(_appInfoFrueh && _appInfoFrueh.kein_willkommen) && typeof window.rzWillkommen === "function") {
        setTimeout(() => { try { window.rzWillkommen(); } catch (e) { applog && applog("warn", "[boot] willkommen: " + e); } }, 1200);
      }
    }
  }
  // Aktiven Map-Token für die Factory laden (auch wenn kein Token → OSM-Mode)
  await initMapToken();

  // E1 (29.08.2026): Die App startet im Projektmanager —
  // der erste Blick beantwortet „woran war ich dran?", ein Klick öffnet das
  // Projekt von gestern. Das frühere Auto-Restore des letzten Tracks (samt
  // Boot-Lade-Modal) entfällt damit ersatzlos. v0.9.601 (Marc: „komplett
  // neue ansicht"): der Manager ist ein Vollbild-Overlay (ui/js/projekte.js)
  // über dem Archiv, kein Seitenleisten-Bereich mehr.
  const available = getModules().map(m => m.manifest.slug);
  activeMod = available.includes("library") ? "library" : (available[0] || null);
  // v0.9.606: Projekte sind wieder eine Ansicht IM Archiv (Umschalter in der
  // Filterzeile).
  // 02.09.2026 (Marc: „die app soll sich merken ob zuletzt touren oder
  // projekte offen waren und so auch wieder starten"): Diese Entscheidung
  // trifft ab jetzt das Archiv-Modul selbst aus seinem eigenen Gedächtnis —
  // hier wird nichts mehr vorgegeben. Die Flagge bleibt für die
  // AUSDRÜCKLICHEN Sprünge („Alle Projekte …" im Topbar-Menü, siehe
  // ui/js/projects.js), die eine Ansicht erzwingen sollen.
  renderTabs();
  renderMod();

  // v0.9.446 — Entwarnung an den Start-Watchdog in index.html: die Oberfläche
  // steht (Tabs + Modul gerendert). Ohne dieses Signal blendet der Watchdog nach
  // 25 s den Start-Fehler-Bildschirm mit dem Log-Pfad ein.
  window.__rzBooted = true;

  // 13.09.2026 — Ladeflagge: Hing der letzte Ladevorgang, fragt die App jetzt nach.
  setTimeout(() => { try { window.rzLadeflaggePruefen && window.rzLadeflaggePruefen(); } catch (e) { applog && applog("warn", "[ladeflagge] Prüfung beim Start: " + e); } }, 400);

  // 15.09.2026 (Marc) — Foto-Sicherungen werden nicht mehr automatisch weggeräumt; ab 21 warnt die App.
  setTimeout(() => { try { rzFotosicherungenWarnen(); } catch (e) { applog && applog("warn", "[fotosicherung] Warnung: " + e); } }, 2500);

  // 10.09.2026 (Beta-Tester „kann nichts anklicken"): Klick-Zeuge. Die erste
  // Maus-Eingabe in der Oberfläche steht im Log — fehlt die Zeile, kommt kein
  // Klick bei der WebView an; sonst hakt es in unserem Code.
  try {
    const _t0 = Date.now();
    document.addEventListener("pointerdown", (e) => {
      try {
        const el = e.target; const id = el && el.id ? "#" + el.id : "";
        applog && applog("info", `[eingabe] erster Klick nach ${((Date.now() - _t0) / 1000).toFixed(1)} s auf ${el && el.tagName ? el.tagName.toLowerCase() : "?"}${id} @${Math.round(e.clientX)},${Math.round(e.clientY)}`);
      } catch (_) {}
    }, { once: true, capture: true });
  } catch (_) {}

  // 11.09.2026 (Beta-Tester: „Maus reagiert nicht", Log endet nach dem Track-Aufbau):
  // Herzschlag. Zählt Maus-Bewegungen, Klicks und gezeichnete Bilder und schreibt
  // alle 10 s (nach 3 min: jede Minute) eine Zeile. Lesart im Log:
  //   • Zeilen hören auf            → JavaScript blockiert (Endlosschleife / Hänger)
  //   • Zeilen laufen, bilder=0     → Zeichnen steht (GPU/WebGL), Skript lebt
  //   • Zeilen laufen, bewegt=0     → keine Maus-Ereignisse kommen in der WebView an
  //   • alles läuft                 → Oberfläche lebt, das Problem sitzt in der Bedienung
  try {
    const _hz = { t0: Date.now(), bewegt: 0, klicks: 0, tasten: 0, bilder: 0, n: 0 };
    document.addEventListener("pointermove", () => { _hz.bewegt++; }, { capture: true, passive: true });
    document.addEventListener("pointerdown", () => { _hz.klicks++; }, { capture: true, passive: true });
    document.addEventListener("keydown", () => { _hz.tasten++; }, { capture: true, passive: true });
    // 14.09.2026 — nicht als endlose rAF-Kette (die zwingt WebKit zu 60 Bildern/s,
    // auch wenn nichts zu zeichnen ist), sondern viermal je Sekunde EIN Bild anfordern:
    // bleibt das aus, steht das Zeichnen genauso sichtbar (bilder=0).
    const _raf = () => { _hz.bilder++; };
    setInterval(() => { try { requestAnimationFrame(_raf); } catch (_) {} }, 250);
    const _tick = () => {
      _hz.n++;
      const sek = Math.round((Date.now() - _hz.t0) / 1000);
      const mod = (typeof activeMod !== "undefined") ? activeMod : "?";
      applog && applog("info", `[herz] ${sek} s · Modul ${mod} · bewegt ${_hz.bewegt} · Klicks ${_hz.klicks} · Tasten ${_hz.tasten} · Bilder ${_hz.bilder}`);
      _hz.bewegt = 0; _hz.klicks = 0; _hz.tasten = 0; _hz.bilder = 0;
      setTimeout(_tick, sek < 180 ? 10000 : 60000);
    };
    setTimeout(_tick, 10000);
  } catch (_) {}

  // 10.09.2026 (Beta-Tester, 22 Sitzungen ohne einen Klick, alle sauber gebootet):
  // Deckt etwas Unsichtbares die Oberfläche ab? Nach dem Laden einmal loggen, welches
  // Element an drei Stellen (Seitenleiste, Karte, Zeitleiste) ganz oben liegt.
  setTimeout(() => {
    try {
      const w = window.innerWidth, h = window.innerHeight;
      const punkte = { seitenleiste: [Math.round(w * 0.1), Math.round(h * 0.5)], karte: [Math.round(w * 0.6), Math.round(h * 0.4)], zeitleiste: [Math.round(w * 0.6), Math.round(h * 0.9)] };
      const wer = (x, y) => { const el = document.elementFromPoint(x, y); if (!el) return "nichts"; const cs = getComputedStyle(el); return (el.tagName || "?").toLowerCase() + (el.id ? "#" + el.id : "") + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "") + (cs.position === "fixed" ? " [fixed z" + cs.zIndex + "]" : ""); };
      applog && applog("info", "[oberfläche] oben liegt: " + Object.entries(punkte).map(([k, p]) => `${k}=${wer(p[0], p[1])}`).join(" · ") + ` · Fenster ${w}×${h} · Modal ${(document.getElementById("modal-overlay") || {}).hidden === false ? "OFFEN" : "zu"}`);
    } catch (_) {}
  }, 6000);

  // 10.09.2026 (Marc: „DAU-Problem"): Läuft die App nicht aus Programme, oder liegt
  // das Download-Image noch eingehängt / eine zweite Kopie in Programme → einmal
  // anbieten, das mit einem Klick zu erledigen (Selbst-Installation bzw. Aufräumen).
  setTimeout(async () => {
    try {
      const lage = await api().install_lage();
      if (!lage || !lage.ok || !lage.mac || !lage.frozen) return;
      const kopienFremd = (lage.fremde_kopien || []).length, images = (lage.images || []).length;
      if (!lage.in_programme) {
        // 05.10.2026 (Audit K-9: „In Programme installieren?" bei JEDEM Start aus dem Final-Ordner) — wer an diesem Ort
        // einmal „nein" sagt, wird dort nicht mehr gefragt; eine neue Kopie an anderer Stelle fragt wieder.
        const nie = (typeof _settingsCache !== "undefined" && _settingsCache && Array.isArray(_settingsCache.install_nicht_fragen))
          ? _settingsCache.install_nicht_fragen : [];
        const ort = String(lage.bundle || "").replace(/\/[^/]+$/, "");
        if (ort && nie.includes(ort)) return;
        const ok = await rzConfirm(t("install.titel", "In „Programme“ installieren?"),
          t("install.frage", "Die App läuft gerade aus {ort}. Soll sie sich in den Programme-Ordner kopieren und von dort neu starten? Das Download-Image wird dabei ausgeworfen.").replace("{ort}", lage.bundle ? lage.bundle.replace(/\/[^/]+$/, "") : "?"),
          t("install.knopf", "Installieren und neu starten"), false);
        if (!ok) {
          if (ort && !lage.translocated) {   // App-Translocation (direkt aus dem Download) wechselt den Pfad je Start → nicht merken
            try { if (typeof saveSettings === "function") saveSettings({ install_nicht_fragen: nie.concat([ort]).slice(-10) }); } catch (_) {}
            try { if (_settingsCache) _settingsCache.install_nicht_fragen = nie.concat([ort]).slice(-10); } catch (_) {}
            try { applog("info", "[install] nicht mehr fragen für " + ort); } catch (_) {}
          }
          return;
        }
        const r = await rzWarten("selbst_installieren", () => api().selbst_installieren());
        if (!r || !r.ok) toast(t("install.fehler", "Installation fehlgeschlagen: {e}").replace("{e}", (r && r.error) || "?"), "error", 8000);
        else toast(t("install.neustart", "Installiert — die App startet gleich neu."), "success", 4000);
        return;
      }
      if (images || kopienFremd) {
        const ok = await rzConfirm(t("install.aufr_titel", "Aufräumen?"),
          (images ? t("install.aufr_image", "Das Download-Image ist noch eingehängt.") + " " : "")
          + (kopienFremd ? t("install.aufr_kopien", "In Programme liegen {n} weitere Kopien der App.").replace("{n}", kopienFremd) + " " : "")
          + t("install.aufr_frage", "Image auswerfen und Kopien in den Papierkorb legen?"),
          t("install.aufr_knopf", "Aufräumen"), false);
        if (!ok) return;
        const r = await rzWarten("install_aufraeumen", () => api().install_aufraeumen());
        toast(r && r.ok ? t("install.aufr_ok", "Aufgeräumt.") : t("install.fehler", "Installation fehlgeschlagen: {e}").replace("{e}", (r && r.error) || "?"), r && r.ok ? "success" : "error", 6000);
      }
    } catch (_) {}
  }, 2500);

  // v0.9.27 (Nutzer-Feedback): letztes GPX automatisch wieder laden,
  // damit ein App-Restart nicht den Track verliert. Async, blockiert
  // den Module-Mount nicht.
  // v0.9.28: wenn die Datei weg ist (umbenannt, gelöscht, externe Platte ab),
  // wird auch der Geotagger-State mit zurückgesetzt — App startet sauber leer.
  setTimeout(async () => {
    try {
      // 27.08.2026 (Beta-Tester) — Wurde die App durch Doppelklick auf eine
      // Datei gestartet (Endung mit dem Programm verknüpft), hat DIESE Vorrang
      // vor dem zuletzt geladenen Track. Vorher wurde das Argument gar nicht
      // gelesen: Das Programm startete und zeigte nichts.
      try {
        const sd = await api().startdatei_abholen();
        if (sd && sd.ok && sd.pfad) {
          applog && applog("info", `[start] Datei aus dem Systemstart: ${sd.art} · ${sd.pfad}`);
          if (sd.art === "projekt" && typeof window.importProject === "function") {
            await window.importProject(sd.pfad);
          } else if (typeof loadGlobalGpx === "function") {
            await loadGlobalGpx(sd.pfad);   // Doppelklick auf eine Datei: Frage erwünscht
          }
          return;                       // nicht zusätzlich den alten Track laden
        }
      } catch (e) {
        applog && applog("warn", `[start] Startdatei: ${e}`);
      }

      // E1: KEIN Auto-Restore des letzten Tracks mehr — die App startet im
      // Projekte-Bereich, das letzte Projekt liegt dort oben und ist einen
      // Klick entfernt. (Die Boot-Deadlocks vom 28.08. verschwinden damit
      // als Nebeneffekt gleich mit.)
    } catch (err) {
      console.warn("auto-restore GPX failed:", err);
      // Der Fehler selbst steht schon eine Zeile höher im Log — hier nur noch
      // das Not-Schließen des unschließbaren Modals, das nie werfen darf.
      // ui-falle-ok: letzte Abräum-Aktion im Fehlerpfad, Fehler bereits geloggt
      try { if (typeof tourenLadeModalZu === "function") tourenLadeModalZu(); } catch (_) {}
    }
  }, 250);
});


/** 15.09.2026 (Marc: „nimm die Grenze raus, aber warne, wenn über 20 ZIPs gesichert sind, beim
 *  Start der App"). Liste mit Haken (keiner vorausgewählt), Löschen nur, was angehakt ist. */
async function rzFotosicherungenWarnen(nochmal) {
  const ov = document.getElementById("modal-overlay");
  if (ov && !ov.hidden) {   // anderer Dialog offen (Ladeflagge, Onboarding) → später noch einmal
    if ((nochmal || 0) < 20) setTimeout(() => rzFotosicherungenWarnen((nochmal || 0) + 1), 3000);
    return;
  }
  let r = null;
  try { r = await api().fotosicherungen_uebersicht(); } catch (_) { r = null; }   // warte-ok: liest nur Dateilisten, im Hintergrund
  if (!r || !r.ok || !r.warnen) return;
  applog && applog("info", `[fotosicherung] ${r.anzahl} Sicherungen (${(r.bytes / 1e9).toFixed(1)} GB) — Warnung beim Start`);
  const sprache = window.rzSprachCode ? window.rzSprachCode() : undefined;
  const gb = (b) => (b >= 1e8 ? (b / 1e9).toLocaleString(sprache, { maximumFractionDigits: 1 }) + " GB" : Math.max(1, Math.round(b / 1e6)) + " MB");
  const tag = (sek) => { try { return new Date(sek * 1000).toLocaleDateString(sprache, { year: "numeric", month: "short", day: "numeric" }); } catch (_) { return ""; } };
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const zeilen = r.sicherungen.map((e, i) => `
    <label class="modal-stat-row" style="cursor:pointer">
      <span class="label"><input type="checkbox" id="fs-wahl-${i}" data-name="${esc(e.name)}" data-bytes="${e.bytes}"> ${tag(e.zeit)}${e.ordner ? " · " + esc(e.ordner) : ""} · ${e.anzahl} ${t("geotagger.sich.dateien", "Dateien")}${e.art_sicherung === "exif" ? " · " + t("fotosich.warn.exif", "EXIF-Einzeländerung") : ""}</span>
      <span class="val mono">${gb(e.bytes)}</span>
    </label>`).join("");
  openModal({
    title: t("fotosich.warn.titel", "Geotagger: viele Foto-Sicherungen"),
    body: `<p style="line-height:1.5">${t("fotosich.warn.text", "Bevor der Geotagger GPS-Daten in deine Originalfotos schreibt, sichert GPS Studio sie als ZIP. Davon liegen jetzt %n Sicherungen (%g). Sie werden nie automatisch gelöscht. Hake an, was weg kann — deine Fotos selbst bleiben unberührt. Die älteste Sicherung einer Tour enthält die Fotos ohne GPS-Daten.").replace("%n", r.anzahl).replace("%g", gb(r.bytes))}</p>
           <div style="max-height:300px;overflow:auto;margin-top:10px">${zeilen}</div>
           <p class="muted" style="margin-top:10px;font-size:12px;line-height:1.45">${t("geotagger.sich.hinweis", "Gelöschte Sicherungen liegen noch 14 Tage im Papierkorb von GPS Studio.")}</p>`,
    footer: `<button class="btn" id="fs-zeigen">${t("geotagger.sich.zeigen", "Ansehen")}</button>
             <button class="btn" id="fs-spaeter">${t("fotosich.warn.spaeter", "Später")}</button>
             <button class="btn btn-danger" id="fs-loeschen" disabled>${t("fotosich.warn.loeschen", "Ausgewählte löschen")}</button>`,
    closable: true,
  });
  const knopf = document.getElementById("fs-loeschen");
  const gewaehlt = () => Array.from(document.querySelectorAll('#modal-body input[id^="fs-wahl-"]:checked'));
  document.getElementById("modal-body").addEventListener("change", () => {
    const w = gewaehlt();
    knopf.disabled = !w.length;
    knopf.textContent = w.length
      ? t("fotosich.warn.loeschen_n", "%n löschen (%g)").replace("%n", w.length).replace("%g", gb(w.reduce((a, el) => a + Number(el.dataset.bytes || 0), 0)))
      : t("fotosich.warn.loeschen", "Ausgewählte löschen");
  });
  document.getElementById("fs-zeigen").onclick = () => { try { api().reveal_in_finder(r.ordner); } catch (_) {} };   // warte-ok: Finder
  document.getElementById("fs-spaeter").onclick = () => openModal({}).close();
  knopf.onclick = async () => {
    const namen = gewaehlt().map(el => el.dataset.name);
    if (!namen.length) return;
    let d = null;
    try { d = await rzWarten("geotagger_sicherungen_loeschen", () => api().geotagger_sicherungen_loeschen(namen)); } catch (e) { d = { ok: false, error: String(e) }; }
    openModal({}).close();
    if (d && d.ok) toast(t("geotagger.sich.geloescht", "%n Sicherungen gelöscht (%g).").replace("%n", (d.geloescht || []).length).replace("%g", gb(d.frei_bytes || 0)), "success", 5000);
    else toast((d && d.error) || "?", "error", 6000);
  };
}
window.rzFotosicherungenWarnen = rzFotosicherungenWarnen;
