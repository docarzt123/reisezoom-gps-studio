/* v0.9.422 — „Web Karte": eigenständiger, schlanker Leaflet-Editor für interaktive
 * Karten fürs Web/Blog. Komplett unabhängig von der Tour-Map.
 *
 * Nur das Nötigste: Track wird automatisch aus dem geladenen GPX gezeichnet
 * (fitBounds), dazu freie Text-Beschriftungen, die DIREKT auf der Karte gesetzt
 * und bearbeitet werden (klicken zum Hinzufügen, ziehen zum Verschieben, Text
 * tippen, löschen). Schlichte Leaflet-Labels (kein Server-Rastern → sofort).
 * Export = leichte, eigenständige Leaflet-HTML (+ iframe-Snippet), optional mit
 * DSGVO-„Karte laden"-Gate. Eigenes Datenmodell (proj.webkarte).
 *
 * Registriert sich als eigener Tab (RZGPS_MODULES.webkarte).
 */
(function () {
  const MODKEY = "webkarte";

  function mountWebKarte(body, _headerActions) {
    const T = (typeof t === "function") ? t : (k, d) => d || k;

    // v0.9.428 — Beschriftungen als permanente Leaflet-Tooltips (zoom-stabil). Der
    // Tooltip-CONTAINER ist transparent; das sichtbare „Pill" ist ein innerer <span>
    // mit PRO-LABEL Farbe/Größe (inline). Standard-Pfeil aus. Pin-Container reset.
    if (!document.getElementById("wk-label-style")) {
      const st = document.createElement("style");
      st.id = "wk-label-style";
      st.textContent =
        ".wk-pin{background:none;border:0;}" +
        // 15.09.2026 — gleiche Leiste wie im Export (core/tourmap_leaflet.py, LEAFLET_TEMPLATE)
        "#wk-map.rz-attrib-voll .leaflet-bottom.leaflet-right{left:0;right:0}" +
        "#wk-map.rz-attrib-voll .leaflet-bottom.leaflet-right .leaflet-control-attribution{float:none;margin:0;width:100%;box-sizing:border-box;text-align:center;font-size:8.5px;line-height:1.3;padding:1px 10px;background:rgba(0,0,0,.45);color:rgba(255,255,255,.85);border-radius:0}" +
        "#wk-map.rz-attrib-voll .leaflet-control-attribution a{color:inherit;opacity:.85}" +
        ".leaflet-tooltip.wk-tip{background:none;border:0;padding:0;box-shadow:none;white-space:nowrap;}" +
        ".leaflet-tooltip.wk-tip:before{display:none;}" +
        ".wk-lbl-row{border:1px solid var(--border,#3a3f4a);border-radius:7px;padding:7px;margin-bottom:7px;}" +
        ".wk-lbl-row.sel{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent);}" +
        ".wk-trk-row{border:1px solid var(--border,#3a3f4a);border-radius:7px;padding:7px;margin-bottom:7px;}" +
        ".wk-trk-row .wk-trk-file{color:var(--muted,#8a90a0);}" +
        ".wk-working{color:var(--accent);font-weight:600;animation:wkpulse 1.1s ease-in-out infinite;}" +
        "@keyframes wkpulse{0%,100%{opacity:.45}50%{opacity:1}}";
      document.head.appendChild(st);
    }
    const LBL_COLOR0 = "#15171c";   // Default-Pill-Farbe
    // 30.11.2026 (Sicherheitsprüfung) — Farben aus dem Projekt landen in style-/value-Attributen und Leaflet-HTML: eine
    // fremde Projektdatei mit präparierter „Farbe“ hätte sonst Skript in der App ausgeführt (mit Zugriff auf die Brücke).
    // Nur echte Farbangaben, sonst Standard. SYNCHRON zu sichere_farbe in core/tourmap_html.py — bei Änderung beide pflegen.
    const rzSichereFarbe = (v, std) => {
      const s = String(v == null ? "" : v).trim();
      return /^(#[0-9a-fA-F]{3,8}|(rgb|rgba|hsl|hsla)\([0-9.,%\s/+\-]{1,60}\)|[a-zA-Z]{3,24})$/.test(s) ? s : std;
    };
    const LBL_SIZE0 = 13;           // Default-Schriftgröße px
    const styles = (typeof RZ_OSM_TILE_STYLES !== "undefined") ? RZ_OSM_TILE_STYLES : { osm: { label: "OpenStreetMap" } };

    const proj = () => (typeof getActiveProject === "function") ? getActiveProject() : null;
    const wk = () => { const p = proj(); return (p && p[MODKEY]) || {}; };
    const get = (k, d) => { const a = wk(); return (k in a) ? a[k] : d; };
    // 14.09.2026 (Nachttest) — Undo für alles: die Web-Karte hatte keinen Undo-Controller,
    // Cmd+Z nach „Beschriftung löschen" tat nichts. Jede Speicherung legt VORHER den ganzen
    // Web-Karten-Stand auf den Stapel (Tippen/Ziehen per Throttle zu einem Schritt gebündelt).
    const WK_DEFAULTS = {
      line_color: "#ff6b35", line_width: 4.5, tile_style: "osm", labels: [], tracks: [],
      consent_enabled: false, consent_text: "", consent_button: "", consent_preview: true,
      leaflet_mode: "cdn", leaflet_url: "", attribution_enabled: true, show_scale: true, show_north: true, quellenangabe: "ecke",
      main_link: "", main_name: "", link_ziel: "_top", link_klick: "schild",   // 08.11.2026 — Track anklickbar mit eigenem Link
      richtungspfeile: false,   // 18.11.2026 — Pfeile in Laufrichtung auf den Tracks
    };
    const wkSnapshot = () => {
      const a = wk(), out = {};
      for (const k of Object.keys(WK_DEFAULTS)) out[k] = JSON.parse(JSON.stringify((k in a) ? a[k] : WK_DEFAULTS[k]));
      return out;
    };
    let _wkUndo = null;
    // stetig = Tippen/Farbe/Regler/Ziehen → ein Schritt je Geste; alles andere (Löschen, Stil, Haken) eigener Schritt.
    const save = (patch, stetig) => {
      try { if (_wkUndo && !window.__rzUndoApplying) _wkUndo.push(T("webkarte.undo_label", "Web-Karte"), { force: !stetig }); } catch (_) {}
      if (typeof saveProjectSettings === "function") saveProjectSettings(MODKEY, patch);
    };

    const lineColor0 = rzSichereFarbe(get("line_color", "#ff6b35"), "#ff6b35");
    const lineWidth0 = (Number(get("line_width", 4.5)) > 0) ? Number(get("line_width", 4.5)) : 4.5;   // 30.11.2026 Zahl, steht im HTML
    const tileStyle0 = styles[get("tile_style", "osm")] ? get("tile_style", "osm") : "osm";
    const consentOn0 = !!get("consent_enabled", false);
    const consentTxt0 = get("consent_text", "");
    const consentBtn0 = get("consent_button", "");
    const consentPrev0 = get("consent_preview", true) !== false;   // Vorschaubild an by default
    const leafletMode0 = ["cdn", "url", "inline"].includes(get("leaflet_mode", "cdn")) ? get("leaflet_mode", "cdn") : "cdn";
    const leafletUrl0 = get("leaflet_url", "");
    const attribution0 = get("attribution_enabled", true) !== false;   // Backlink an by default
    const DEFAULT_CONSENT = T("tourmap.html.consent_default",
      "Zum Anzeigen der interaktiven Karte werden Kartenkacheln von OpenStreetMap geladen. Dabei wird deine IP-Adresse an den Kartenanbieter übertragen. Mit Klick auf „Karte laden“ stimmst du dem zu.");
    // Labels: [{lat, lon, text, color, size}] — eigenes Datenmodell.
    const normLabels = (arr) => (Array.isArray(arr) ? arr.map((l) => ({
      lat: Number(l.lat), lon: Number(l.lon), text: String(l.text || ""),
      color: rzSichereFarbe(l.color, LBL_COLOR0),
      size: (Number(l.size) > 0) ? Number(l.size) : LBL_SIZE0,
      link: String(l.link || ""),   // 30.11.2026 (Nutzerwunsch) — Beschriftung mit Link, z. B. zu einer Sehenswürdigkeit
    })).filter((l) => isFinite(l.lat) && isFinite(l.lon)) : []);
    let labels = normLabels(get("labels", null));
    // §17 — weitere Tracks: [{path, name, color, width, show_pins, coords?}]. coords werden
    // NICHT persistiert (kommen frisch aus der Datei via webkarte_prepare). Der erste Track
    // bleibt der globale GPX (aus dem GPX-Balken); hier legt man weitere Etappen/Touren dazu.
    const TRK_PALETTE = ["#2e86de", "#e0322c", "#9b59b6", "#16a085", "#f39c12", "#d35400"];
    // 15.11.2026 (Nutzer-Meldung Windows) — ältere Projekte haben als Namen den ganzen Windows-Pfad
    // („C:\\Users\\…\\import\\Tour“, früher nur an „/“ getrennt) → auf den letzten Teil kürzen; wie tour_name() im Export.
    const wkName = (n) => {
      const s = String(n || "").trim();
      return (/^([A-Za-z]:[\\/]|\\\\)/.test(s) || /^\/.*\//.test(s)) ? (s.split(/[\\/]/).filter(Boolean).pop() || s) : s;
    };
    const normTracks = (arr) => (Array.isArray(arr) ? arr.map((t) => ({
      path: String(t.path || ""), name: wkName(t.name),
      color: rzSichereFarbe(t.color, "#2e86de"),
      width: (Number(t.width) > 0) ? Number(t.width) : lineWidth0,
      show_pins: t.show_pins !== false, coords: Array.isArray(t.coords) ? t.coords : [],
      link: String(t.link || ""),
    })).filter((t) => t.path) : []);
    let tracks = normTracks(get("tracks", null));

    const styleOpts = Object.keys(styles).map((k) =>
      `<option value="${k}"${k === tileStyle0 ? " selected" : ""}>${styles[k].label || k}</option>`).join("");

    body.innerHTML = `
      <aside class="panel" id="wk-panel">
        ${typeof window.rzVorlagenLeiste === "function" ? window.rzVorlagenLeiste("wk") : ""}
        <div class="section">
          <div class="muted" style="font-size:11px; line-height:1.5; margin:0 0 12px;">
            ${T("webkarte.intro", "Leichte, interaktive Karte fürs Web. Track kommt automatisch aus dem GPX; Beschriftungen setzt du direkt auf der Karte. Die Vorschau hier ist exakt der Export.")}
          </div>
          <label class="field-label" for="wk-color">${T("webkarte.track_color", "Track-Farbe")}</label>
          <input type="color" id="wk-color" value="${lineColor0}" style="width:100%; height:34px; padding:2px;">
          <label class="field-label" for="wk-width" style="margin-top:10px;">${T("webkarte.track_width", "Track-Breite")}: <span id="wk-width-val">${lineWidth0}</span> px</label>
          <input type="range" id="wk-width" min="1" max="12" step="0.5" value="${lineWidth0}" style="width:100%;">
          <label class="field-label" for="wk-tile" style="margin-top:10px;">${T("webkarte.tile_style", "Kartenstil")}</label>
          <select id="wk-tile" style="width:100%;">${styleOpts}</select>
          <!-- 15.09.2026 (Marc) — Quellenangabe wählbar wie im Animator; gilt für Vorschau UND Export -->
          <label class="field-label" for="wk-attrib" style="margin-top:10px;">${T("webkarte.attrib", "Quellenangabe")}</label>
          <select id="wk-attrib" style="width:100%;">
            <option value="ecke"${get("quellenangabe", "ecke") !== "voll" ? " selected" : ""}>${T("webkarte.attrib.ecke", "Ecke unten rechts")}</option>
            <option value="voll"${get("quellenangabe", "ecke") === "voll" ? " selected" : ""}>${T("webkarte.attrib.voll", "schmale Leiste über die ganze Breite")}</option>
          </select>
          <!-- 04.09.2026 — Maßstabsleiste + Nordpfeil (Beta-Tester), Standard an -->
          <label class="check-row" style="margin-top:10px;">
            <input type="checkbox" id="wk-scale"${get("show_scale", true) !== false ? " checked" : ""}>
            <span>${T("webkarte.scale", "Maßstabsleiste")}</span>
          </label>
          <label class="check-row">
            <input type="checkbox" id="wk-north"${get("show_north", true) !== false ? " checked" : ""}>
            <span>${T("webkarte.north", "Nordpfeil")}</span>
          </label>
          <!-- 18.11.2026 (Nutzer-Wunsch) — Richtungspfeile entlang der Tracks, Standard aus -->
          <label class="check-row" title="${T("webkarte.pfeile_tip", "Kleine Pfeile auf jedem Track zeigen, in welche Richtung er gegangen wurde")}">
            <input type="checkbox" id="wk-pfeile"${get("richtungspfeile", false) === true ? " checked" : ""}>
            <span>${T("webkarte.pfeile", "Richtungspfeile auf den Tracks")}</span>
          </label>
        </div>

        <div class="section">
          <!-- 08.11.2026 (Nutzerwunsch: „wenn man auf der Karte auf einen Track klickt, ein Link auf die entsprechende
               Webseite“) — je Track ein Link; in der exportierten Karte zeigt Überfahren den Namen, ein Klick öffnet die Seite -->
          <div class="field-label" style="margin-bottom:6px;">${T("webkarte.links", "Links zu deinen Seiten")}</div>
          <input type="text" id="wk-main-name" value="${esc(get("main_name", ""))}" placeholder="${esc(T("webkarte.main_name_ph", "Name des geladenen Tracks (optional)"))}"
                 style="width:100%; box-sizing:border-box; font-size:13px; padding:4px 6px; margin-bottom:5px;">
          <input type="url" id="wk-main-link" value="${esc(get("main_link", ""))}" placeholder="${esc(T("webkarte.link_ph", "Link, z. B. https://meine-seite.de/tour.html"))}"
                 style="width:100%; box-sizing:border-box; font-size:13px; padding:4px 6px; margin-bottom:5px;">
          <!-- 15.11.2026 (Marc: „Wenn man direkt draufklickt und dann sofort rausspringt, ist das irgendwie doof“) — Klick
               zeigt standardmäßig erst ein Schild mit Name + Link (wie am Pin); „sofort öffnen“ = bisheriges Verhalten -->
          <label class="field-label" for="wk-link-klick" style="font-size:12px;">${T("webkarte.link_klick", "Klick auf einen Track")}</label>
          <select id="wk-link-klick" class="select" style="margin-bottom:6px;">
            <option value="schild"${get("link_klick", "schild") !== "sofort" ? " selected" : ""}>${T("webkarte.link_klick_schild", "zeigt ein Schild mit Name und Link")}</option>
            <option value="sofort"${get("link_klick", "schild") === "sofort" ? " selected" : ""}>${T("webkarte.link_klick_sofort", "öffnet den Link sofort")}</option>
          </select>
          <label class="field-label" for="wk-link-ziel" style="font-size:12px;">${T("webkarte.link_ziel", "Klick auf einen Track öffnet den Link")}</label>
          <select id="wk-link-ziel" class="select" style="margin-bottom:4px;">
            <option value="_top"${get("link_ziel", "_top") === "_top" ? " selected" : ""}>${T("webkarte.link_ziel_top", "im selben Fenster (die Seite mit der Karte)")}</option>
            <option value="_blank"${get("link_ziel", "_top") === "_blank" ? " selected" : ""}>${T("webkarte.link_ziel_blank", "in einem neuen Tab")}</option>
          </select>
          <div class="muted" style="font-size:11px; margin-bottom:10px; line-height:1.45;">${T("webkarte.links_hint", "Tracks mit Link sind in der Karte anklickbar: Überfahren zeigt den Namen, ein Klick öffnet die Seite. Ohne Link bleibt der Track wie bisher.")}</div>
          <div class="field-label" style="margin-bottom:6px;">${T("webkarte.tracks", "Weitere Tracks")}</div>
          <button class="btn btn-secondary btn-block" id="wk-add-track">＋ ${T("webkarte.add_track", "Track hinzufügen")}</button>
          <div id="wk-track-list" style="margin-top:8px;"></div>
          <button class="btn btn-subtle btn-block" id="wk-trk-allcolor" hidden style="margin-top:6px;"
                  title="${T("webkarte.alle_farbe_tip", "Gibt allen weiteren Tracks die Track-Farbe von oben — praktisch, wenn Linien der Karte (z. B. Grenzen) sonst wie Tracks aussehen.")}">${T("webkarte.alle_farbe", "Alle Tracks in der Track-Farbe")}</button>
          <div class="muted" style="font-size:11px; margin-top:4px; line-height:1.45;">${T("webkarte.tracks_hint", "Der erste Track kommt aus dem geladenen GPX. Hier fügst du weitere Etappen/Touren dazu — jede mit eigener Farbe, Breite, Name und Start/Ziel-Pins.")}</div>
        </div>

        <div class="section">
          <div class="field-label" style="margin-bottom:6px;">${T("webkarte.labels", "Beschriftungen")}</div>
          <button class="btn btn-secondary btn-block" id="wk-add-label">＋ ${T("webkarte.add_label", "Beschriftung hinzufügen")}</button>
          <div id="wk-label-list" style="margin-top:8px;"></div>
          <div class="muted" id="wk-label-hint" style="font-size:11px; margin-top:4px; line-height:1.45;">${T("webkarte.labels_hint", "Auf „Hinzufügen“ klicken, dann auf die Karte tippen. Text/Farbe/Größe stellst du hier ein; auf der Karte ziehen verschiebt die Beschriftung.")}</div>
        </div>

        <div class="section">
          <label class="check-row">
            <input type="checkbox" id="wk-consent"${consentOn0 ? " checked" : ""}>
            <span>${T("tourmap.html.consent_toggle", "DSGVO-Zustimmungs-Button")}</span>
          </label>
          <div id="wk-consent-fields" style="margin-top:8px;${consentOn0 ? "" : "display:none;"}">
            <label class="field-label" for="wk-consent-text">${T("tourmap.html.consent_text_label", "Zustimmungs-Text")}</label>
            <textarea id="wk-consent-text" rows="4" style="width:100%; box-sizing:border-box; font-size:12px;">${esc(consentTxt0 || DEFAULT_CONSENT)}</textarea>
            <label class="field-label" for="wk-consent-button" style="margin-top:8px;">${T("tourmap.html.consent_button_label", "Button-Beschriftung")}</label>
            <input type="text" id="wk-consent-button" value="${esc(consentBtn0 || T("tourmap.html.consent_button_default", "Karte laden"))}" style="width:100%; box-sizing:border-box;">
            <label class="check-row" style="margin-top:10px;">
              <input type="checkbox" id="wk-consent-preview"${consentPrev0 ? " checked" : ""}>
              <span>${T("webkarte.consent_preview", "Vorschaubild der Karte hinter dem Hinweis")}</span>
            </label>
            <div class="muted" style="font-size:11px; margin-top:4px; line-height:1.4;">${T("webkarte.consent_preview_hint", "Zeigt ein geblurrtes Standbild deiner Karte hinter dem Zustimmungs-Text (lokal eingebettet, DSGVO-konform). Aus = deutlich schnellerer Export, aber leeres Gate.")}</div>
          </div>
        </div>

        <div class="section">
          <label class="field-label" for="wk-leaflet-mode">${T("webkarte.leaflet_source", "Leaflet-Quelle")}</label>
          <select id="wk-leaflet-mode" style="width:100%;">
            <option value="cdn"${leafletMode0 === "cdn" ? " selected" : ""}>${T("webkarte.leaflet_cdn", "CDN (unpkg)")}</option>
            <option value="url"${leafletMode0 === "url" ? " selected" : ""}>${T("webkarte.leaflet_selfhost", "Selbst gehostet (URL)")}</option>
            <option value="inline"${leafletMode0 === "inline" ? " selected" : ""}>${T("webkarte.leaflet_inline", "In HTML einbetten")}</option>
          </select>
          <input type="text" id="wk-leaflet-url" value="${(leafletUrl0 || "").replace(/"/g, "&quot;")}" placeholder="${T("webkarte.leaflet_url_ph", "https://deinblog.de/leaflet/")}" style="width:100%; box-sizing:border-box; margin-top:6px; display:${leafletMode0 === "url" ? "block" : "none"};">
          <div class="muted" id="wk-leaflet-hint" style="font-size:11px; margin:5px 0 12px; line-height:1.4;"></div>
          <label class="check-row" style="margin-bottom:10px;">
            <input type="checkbox" id="wk-attribution"${attribution0 ? " checked" : ""}>
            <span>${T("webkarte.attribution", "Link „erstellt mit Reisezoom GPS Studio“ einbetten")}</span>
          </label>
          <button class="btn btn-primary btn-block" id="wk-export">${typeof rzIcon === "function" ? rzIcon("globe", { size: 15 }) : ""} ${T("webkarte.export_btn", "Als HTML exportieren")}</button>
          <div class="muted" id="wk-status" style="font-size:11px; margin-top:8px; min-height:14px;"></div>
        </div>
      </aside>
      <section id="wk-canvas" style="position:relative; background:#e8ebf0;">
        <div id="wk-map" style="position:absolute; inset:0;"></div>
      </section>`;

    const el = (id) => document.getElementById(id);
    const status = (m) => { const s = el("wk-status"); if (s) s.textContent = m || ""; };

    let map = null, tileLayer = null, trackLine = null, startPin = null, endPin = null;
    // 04.09.2026 — Maßstabsleiste + Nordpfeil in der Vorschau (Export: core/tourmap_leaflet.py)
    let _scaleCtl = null, _northCtl = null;
    function applyAttrib() {
      const host = el("wk-map"); if (!host) return;
      host.classList.toggle("rz-attrib-voll", (el("wk-attrib")?.value || "ecke") === "voll");
    }
    function applyDeco() {
      if (!map || typeof L === "undefined") return;
      if (!document.getElementById("wk-north-style")) {
        const st = document.createElement("style"); st.id = "wk-north-style";
        st.textContent = ".rz-north{width:40px;height:40px;pointer-events:none}.rz-north svg{width:100%;height:100%;display:block;filter:drop-shadow(0 1px 3px rgba(0,0,0,.5))}";
        document.head.appendChild(st);
      }
      const wantS = !!el("wk-scale")?.checked, wantN = !!el("wk-north")?.checked;
      if (wantS && !_scaleCtl) _scaleCtl = L.control.scale({ imperial: false, metric: true, position: "bottomright" }).addTo(map);
      if (!wantS && _scaleCtl) { try { map.removeControl(_scaleCtl); } catch (_) {} _scaleCtl = null; }
      if (wantN && !_northCtl) {
        const C = L.Control.extend({ onAdd() { const d = L.DomUtil.create("div", "rz-north"); d.innerHTML = window.RZ_NORTH_SVG || ""; return d; } });
        _northCtl = new C({ position: "topright" }).addTo(map);
      }
      if (!wantN && _northCtl) { try { map.removeControl(_northCtl); } catch (_) {} _northCtl = null; }
    }
    let labelTips = [];
    let track = [];
    let extraLines = [];   // Leaflet-Layer der Extra-Tracks (§17) — beim Redraw entfernt
    /** 18.11.2026 (Nutzer-Wunsch: „Richtungspfeil, der anzeigt, in welcher Richtung man den Track gegangen ist“) —
     *  Pfeile in festem Bildschirmabstand entlang einer Linie, nach jedem Zoomen/Verschieben neu (nur im Ausschnitt).
     *  SYNCHRON zu core/tourmap_leaflet.py (rzPfeile im Export) — bei Änderung beide pflegen. */
    function rzPfeile(line, col, w) {
      const grp = L.layerGroup();
      const zeichnen = () => {
        grp.clearLayers();
        const ll = line.getLatLngs();
        if (!map || ll.length < 2 || !map.getBounds().intersects(line.getBounds())) return;
        const abst = Math.max(80, w * 16), s = Math.round(Math.max(18, w * 4)), b = map.getBounds().pad(0.1);
        let acc = abst / 2, n = 0, p0 = map.latLngToLayerPoint(ll[0]);
        for (let i = 1; i < ll.length && n < 300; i++) {
          const p1 = map.latLngToLayerPoint(ll[i]);
          const dx = p1.x - p0.x, dy = p1.y - p0.y, d = Math.sqrt(dx * dx + dy * dy);
          let t = 0;
          while (d > 0 && acc <= d - t) {
            t += acc; acc = abst;
            const pos = map.layerPointToLatLng([p0.x + dx * t / d, p0.y + dy * t / d]);
            if (!b.contains(pos)) continue;
            const wink = Math.atan2(dy, dx) * 180 / Math.PI;
            grp.addLayer(L.marker(pos, { interactive: false, keyboard: false, icon: L.divIcon({ className: "rz-pfeil", iconSize: [s, s], iconAnchor: [s / 2, s / 2],
              html: '<svg width="' + s + '" height="' + s + '" viewBox="0 0 10 10" style="display:block;transform:rotate(' + wink.toFixed(1) + 'deg)"><path d="M2 1.6 L8.6 5 L2 8.4 L3.9 5 Z" fill="#fff" stroke="' + String(col).replace(/"/g, "") + '" stroke-width="1.2" stroke-linejoin="round"/></svg>' }) }));
            n++;
          }
          acc -= (d - t);
          p0 = p1;
        }
      };
      grp.on("add", () => { map.on("zoomend moveend", zeichnen); zeichnen(); });
      grp.on("remove", () => { try { map.off("zoomend moveend", zeichnen); } catch (_) {} });
      return grp;
    }
    let addMode = false;
    let destroyed = false;
    // 14.09.2026 (Nacht-Review): Laufnummern — Trackwechsel und Projektwechsel stoßen
    // Ladevorgänge an, die parallel laufen. Kam ein älterer zuletzt an, zeigte die Karte
    // den vorigen Track (der Export nahm aber den aktuellen). Nur die jüngste Antwort gilt.
    let _wkTrackSeq = 0, _wkExtraSeq = 0;
    let _ro = null, _gpxUnsub = null, _sessUnsub = null;

    function tileFor(id) {
      // 03.09.2026 — „Satellit (kostenlos)": Orthofoto nach Track-Lage (util.js).
      if (typeof rzLeafletTileLayer === "function") return rzLeafletTileLayer(id, _trackBboxLonLat());
      const s = styles[id] || styles.osm;
      const urls = (s.sub && s.sub.length) ? s.sub.map((d) => s.url.replace("{s}", d)) : [s.url];
      return L.tileLayer(urls[0], { maxZoom: s.max || 19, subdomains: (s.sub || []).join(""), attribution: s.attr || "" });
    }
    function _coordsForBbox() {
      if (Array.isArray(track) && track.length) return track;
      try { const all = []; for (const tr of (tracks || [])) for (const c of (tr.coords || tr.c || [])) all.push(c); return all; } catch (_) { return []; }
    }
    function _trackBboxLonLat() {
      try {
        const pts = (typeof _coordsForBbox === "function") ? _coordsForBbox() : null;
        if (!pts || !pts.length) return null;
        let a = 999, b = 999, c = -999, d = -999;
        for (const p of pts) { const lat = p[0], lon = p[1]; if (lon < a) a = lon; if (lat < b) b = lat; if (lon > c) c = lon; if (lat > d) d = lat; }
        return [a, b, c, d];
      } catch (_) { return null; }
    }
    function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

    function persistLabels(stetig) {
      save({ labels: labels.map((l) => ({ lat: l.lat, lon: l.lon, text: l.text, color: l.color, size: l.size, link: l.link || "" })) }, stetig);
    }

    // Kontrastfarbe (weiß/dunkel) je nach Pill-Hintergrund, damit Text lesbar bleibt.
    function textColorFor(bg) {
      const m = /^#?([0-9a-f]{6})$/i.exec(String(bg || "").trim());
      if (!m) return "#fff";
      const n = parseInt(m[1], 16);
      const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      return lum > 0.6 ? "#15171c" : "#fff";
    }
    // Das sichtbare „Pill" als HTML (pro-Label Farbe/Größe inline).
    function pillHtml(l) {
      const color = rzSichereFarbe(l.color, LBL_COLOR0);
      const size = (Number(l.size) > 0) ? Number(l.size) : LBL_SIZE0;
      return '<span style="display:inline-block;white-space:nowrap;padding:4px 9px;border-radius:8px;'
        + "font:600 " + size + "px/1.25 -apple-system,system-ui,'Segoe UI',Roboto,sans-serif;"
        + "background:" + color + ";color:" + textColorFor(color) + ";"
        + 'box-shadow:0 1px 4px rgba(0,0,0,.4)">' + esc(l.text || " ") + "</span>";
    }

    // v0.9.428 — Label = permanenter Leaflet-Tooltip (zoom-stabil). Auf der Karte nur
    // VERSCHIEBEN per Drag; bearbeiten (Text/Farbe/Größe/Löschen) läuft über die
    // Sidebar-Liste (zuverlässiger als ein Karten-Popup). Klick ohne Drag → Zeile
    // in der Sidebar fokussieren.
    function makeLabelTip(l) {
      const tip = L.tooltip({ permanent: true, direction: "top", className: "wk-tip",
        opacity: 1, interactive: true, offset: [0, -2] })
        .setLatLng([l.lat, l.lon]).setContent(pillHtml(l));
      tip.addTo(map);
      let start = null, moved = false;
      const onMove = (ev) => {
        if (!start) return;
        if (Math.abs(ev.clientX - start.x) + Math.abs(ev.clientY - start.y) > 3) moved = true;
        const rect = map.getContainer().getBoundingClientRect();
        const ll = map.containerPointToLatLng(L.point(ev.clientX - rect.left, ev.clientY - rect.top));
        l.lat = ll.lat; l.lon = ll.lng; tip.setLatLng(ll);
      };
      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        try { map.dragging.enable(); } catch (_) {}
        if (moved) persistLabels(); else focusLabelRow(labels.indexOf(l));
        start = null;
      };
      const bind = () => {
        const e = tip.getElement(); if (!e) return;
        e.style.cursor = "move";
        e.addEventListener("mousedown", (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          start = { x: ev.clientX, y: ev.clientY }; moved = false;
          try { map.dragging.disable(); } catch (_) {}
          document.addEventListener("mousemove", onMove);
          document.addEventListener("mouseup", onUp);
        });
      };
      if (tip.getElement()) bind(); else setTimeout(bind, 0);
      return tip;
    }

    function rebuildLabels() {
      labelTips.forEach((tp) => { try { map.removeLayer(tp); } catch (_) {} });
      labelTips = [];
      labels.forEach((l) => { labelTips.push(makeLabelTip(l)); });
    }

    // Nur den Inhalt EINES Tooltips neu setzen (nach Text/Farbe/Größe-Änderung).
    function updateTip(idx) {
      if (labelTips[idx] && labels[idx]) labelTips[idx].setContent(pillHtml(labels[idx]));
    }

    // ── Sidebar-Liste: Text/Farbe/Größe/Löschen pro Beschriftung ────────────
    const SIZE_OPTS = [
      [11, T("webkarte.size_s", "Klein")],
      [13, T("webkarte.size_m", "Mittel")],
      [16, T("webkarte.size_l", "Groß")],
      [22, T("webkarte.size_xl", "Sehr groß")],
    ];
    function renderLabelList() {
      const box = el("wk-label-list"); if (!box) return;
      if (!labels.length) { box.innerHTML = ""; return; }
      box.innerHTML = labels.map((l, i) => {
        const opts = SIZE_OPTS.map(([v, lab]) =>
          `<option value="${v}"${Number(l.size) === v ? " selected" : ""}>${lab}</option>`).join("");
        return `<div class="wk-lbl-row" data-idx="${i}">
          <input type="text" class="wk-lbl-text" data-idx="${i}" value="${esc(l.text)}"
                 placeholder="${esc(T("webkarte.label_placeholder", "Text …"))}"
                 style="width:100%; box-sizing:border-box; font-size:13px; padding:4px 6px; margin-bottom:5px;">
          <input type="url" class="wk-lbl-link" data-idx="${i}" value="${esc(l.link || "")}"
                 placeholder="${esc(T("webkarte.label_link_ph", "Link (optional), z. B. https://meine-seite.de/ort.html"))}"
                 title="${esc(T("webkarte.label_link_tip", "Mit Link ist die Beschriftung in der exportierten Karte anklickbar."))}"
                 style="width:100%; box-sizing:border-box; font-size:12px; padding:3px 6px; margin-bottom:5px;">
          <div style="display:flex; gap:6px; align-items:center;">
            <input type="color" class="wk-lbl-color" data-idx="${i}" value="${esc(l.color || LBL_COLOR0)}"
                   title="${esc(T("webkarte.label_color", "Farbe"))}" style="width:34px; height:26px; padding:1px;">
            <select class="wk-lbl-size" data-idx="${i}" title="${esc(T("webkarte.label_size", "Größe"))}" style="flex:1;">${opts}</select>
            <button type="button" class="wk-lbl-del" data-idx="${i}" title="${esc(T("webkarte.delete", "Löschen"))}"
                    style="background:none; border:0; cursor:pointer; font-size:15px; padding:2px 4px;">🗑</button>
          </div>
        </div>`;
      }).join("");
    }
    function focusLabelRow(idx) {
      const box = el("wk-label-list"); if (!box) return;
      box.querySelectorAll(".wk-lbl-row").forEach((r) => r.classList.remove("sel"));
      const row = box.querySelector('.wk-lbl-row[data-idx="' + idx + '"]');
      if (row) {
        row.classList.add("sel");
        row.scrollIntoView({ block: "nearest" });
        const inp = row.querySelector(".wk-lbl-text");
        if (inp) { inp.focus(); inp.select(); }
      }
    }
    function addLabelAt(lat, lon) {
      const l = { lat, lon, text: T("webkarte.new_label", "Text"), color: LBL_COLOR0, size: LBL_SIZE0 };
      l.link = ""; labels.push(l); persistLabels(); rebuildLabels(); renderLabelList();
      focusLabelRow(labels.length - 1);
    }

    // ── §17: weitere Tracks (Liste, analog zur Beschriftungs-Liste) ───────────
    function persistTracks(stetig) {
      save({ tracks: tracks.map((t) => ({ path: t.path, name: t.name, color: t.color, width: t.width, show_pins: t.show_pins, link: t.link || "" })) }, stetig);
    }
    function renderTrackList() {
      const box = el("wk-track-list"); if (!box) return;
      { const ak = el("wk-trk-allcolor"); if (ak) ak.hidden = !tracks.length; }
      if (!tracks.length) { box.innerHTML = ""; return; }
      box.innerHTML = tracks.map((t, i) => `
        <div class="wk-trk-row" data-idx="${i}">
          <input type="text" class="wk-trk-name" data-idx="${i}" value="${esc(t.name)}"
                 placeholder="${esc(T("webkarte.track_name_ph", "Name (z. B. Tag 1)"))}"
                 style="width:100%; box-sizing:border-box; font-size:13px; padding:4px 6px; margin-bottom:5px;">
          <input type="url" class="wk-trk-link" data-idx="${i}" value="${esc(t.link || "")}"
                 placeholder="${esc(T("webkarte.link_ph", "Link, z. B. https://meine-seite.de/tour.html"))}"
                 style="width:100%; box-sizing:border-box; font-size:12px; padding:3px 6px; margin-bottom:5px;">
          <div style="display:flex; gap:6px; align-items:center;">
            <input type="color" class="wk-trk-color" data-idx="${i}" value="${esc(t.color)}"
                   title="${esc(T("webkarte.track_color", "Track-Farbe"))}" style="width:34px; height:26px; padding:1px;">
            <input type="range" class="wk-trk-width" data-idx="${i}" min="1" max="12" step="0.5" value="${t.width}"
                   title="${esc(T("webkarte.track_width", "Track-Breite"))}" style="flex:1;">
            <label title="${esc(T("webkarte.track_pins", "Start/Ziel-Pins"))}" style="display:inline-flex; align-items:center; gap:3px; font-size:12px;">
              <input type="checkbox" class="wk-trk-pins" data-idx="${i}"${t.show_pins ? " checked" : ""}>📍</label>
            <button type="button" class="wk-trk-del" data-idx="${i}" title="${esc(T("webkarte.delete", "Löschen"))}"
                    style="background:none; border:0; cursor:pointer; font-size:15px; padding:2px 4px;">🗑</button>
          </div>
          <div class="muted wk-trk-file" style="font-size:10px; margin-top:3px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc((t.path || "").split(/[\\/]/).pop())}</div>
        </div>`).join("");
    }
    // Koordinaten der Extra-Tracks frisch aus den Dateien holen (nicht persistiert),
    // per Pfad zugeordnet, dann neu zeichnen.
    async function loadExtraTracks() {
      const mySeq = ++_wkExtraSeq;
      if (!tracks.length) { if (map) drawTrack(); return; }
      try {
        const res = await rzWarten("webkarte_prepare", () => window.pywebview.api.webkarte_prepare({
          tracks: tracks.map((t) => ({ path: t.path, name: t.name, color: t.color, width: t.width, show_pins: t.show_pins })) }));
        if (destroyed || mySeq !== _wkExtraSeq) return;
        if (res && res.ok && Array.isArray(res.tracks)) {
          const byPath = {};
          res.tracks.forEach((rt) => { if (rt && rt.path) byPath[rt.path] = rt.coords || []; });
          tracks.forEach((t) => { t.coords = byPath[t.path] || []; });
        }
        await kuerzelNamenReparieren(mySeq);
      } catch (_) { /* Karte bleibt, Track ohne coords wird einfach nicht gezeichnet */ }
      if (map) drawTrack();
    }
    // 18.11.2026 (Nutzer: Touren aus dem Archiv hießen „dc89f64186b703b8.gpx“) — ältere Web-Karten tragen als Namen das
    // Datei-Kürzel der Bibliothek. Einmal beim Laden den Archivnamen holen; ein von Hand vergebener Name bleibt unberührt.
    const KUERZEL_NAME = /^[0-9a-f]{16}(\.gpx)?$/i;
    async function kuerzelNamenReparieren(mySeq) {
      const kandidaten = tracks.filter((t) => KUERZEL_NAME.test(String(t.name || "").trim()));
      if (!kandidaten.length) return;
      let geaendert = 0;
      for (const t of kandidaten) {
        try {
          const r = await window.pywebview.api.library_get_track(t.path);   // warte-ok: ein Datenbank-Zugriff je Kürzel-Track
          if (destroyed || mySeq !== _wkExtraSeq) return;
          const tr = r && r.ok && r.track;
          const nm = tr && String(tr.display_name || tr.name || "").trim();
          if (nm && !KUERZEL_NAME.test(nm)) { t.name = nm; geaendert++; }
        } catch (_) {}
      }
      if (geaendert) { persistTracks(); renderTrackList(); applog && applog("info", "[webkarte] " + geaendert + " Kürzel-Name(n) durch den Archivnamen ersetzt"); }
    }

    async function addTrack() {
      let files = [];
      try {
        // 09.09.2026 — aus dem Archiv wählen, mehrere auf einmal; Fremdes dort importieren.
        if (typeof window.rzArchivTourenWaehlen === "function") {
          files = await window.rzArchivTourenWaehlen({ ausschliessen: tracks.map(x => x.path) });
        } else {
          files = await window.pywebview.api.pick_file("open", window.TRACK_PICK_FILTER, false); // warte-ok: Systemdialog
        }
      } catch (_) {}
      const pfade = Array.isArray(files) ? files : (typeof files === "string" ? [files] : []);
      if (!pfade.length) return;
      // 18.11.2026 (Nutzer: Touren aus dem Archiv hießen „dc89f64186b703b8.gpx“) — der Archivname, nicht der Dateiname:
      // Touren in der Bibliothek liegen unter einem Kürzel (touren/xx/<kürzel>.gpx.gz).
      const archivNamen = (files && files.namen) || {};
      for (const path of pfade) {
        if (tracks.some(x => x.path === path)) continue;
        const name = String(archivNamen[path] || "").trim()
          || (path.split(/[\\/]/).pop() || "Track").replace(/\.gz$/i, "").replace(/\.[^.]+$/, "");
        tracks.push({ path, name, color: TRK_PALETTE[tracks.length % TRK_PALETTE.length], width: lineWidth0, show_pins: true, coords: [] });
      }
      persistTracks(); renderTrackList();
      status(T("webkarte.loading", "Lade Track …"));
      await loadExtraTracks();
      if (!destroyed) status("");
    }

    // v0.9.427 — Alle Einstellungen + Beschriftungen frisch aus dem aktiven Projekt
    // in die UI + Karte übernehmen. Wird beim Mount UND bei jedem Session-/Projekt-
    // Wechsel gerufen (onSessionChanged), damit nichts „vergessen" wird, wenn das
    // Projekt erst nach dem Mount bereitsteht oder gewechselt wird.
    function applyProjectState() {
      const a = wk();
      if (el("wk-color") && a.line_color) el("wk-color").value = rzSichereFarbe(a.line_color, "#ff6b35");
      if (el("wk-width") && a.line_width != null) {
        el("wk-width").value = a.line_width;
        if (el("wk-width-val")) el("wk-width-val").textContent = a.line_width;
      }
      if (el("wk-tile") && a.tile_style && styles[a.tile_style]) el("wk-tile").value = a.tile_style;
      const cons = !!a.consent_enabled;
      if (el("wk-consent")) el("wk-consent").checked = cons;
      if (el("wk-consent-fields")) el("wk-consent-fields").style.display = cons ? "" : "none";
      if (el("wk-consent-text") && a.consent_text) el("wk-consent-text").value = a.consent_text;
      if (el("wk-consent-button") && a.consent_button) el("wk-consent-button").value = a.consent_button;
      if (el("wk-consent-preview")) el("wk-consent-preview").checked = (a.consent_preview !== false);
      if (el("wk-leaflet-mode") && ["cdn", "url", "inline"].includes(a.leaflet_mode)) el("wk-leaflet-mode").value = a.leaflet_mode;
      if (el("wk-leaflet-url") && typeof a.leaflet_url === "string") el("wk-leaflet-url").value = a.leaflet_url;
      if (el("wk-attribution")) el("wk-attribution").checked = (a.attribution_enabled !== false);
      if (el("wk-attrib")) { el("wk-attrib").value = (a.quellenangabe === "voll") ? "voll" : "ecke"; applyAttrib(); }
      if (el("wk-pfeile")) el("wk-pfeile").checked = a.richtungspfeile === true;   // 18.11.2026
      if (el("wk-main-link")) el("wk-main-link").value = a.main_link || "";   // 08.11.2026 Links
      if (el("wk-main-name")) el("wk-main-name").value = a.main_name || "";
      if (el("wk-link-ziel")) el("wk-link-ziel").value = a.link_ziel === "_blank" ? "_blank" : "_top";
      if (el("wk-link-klick")) el("wk-link-klick").value = a.link_klick === "sofort" ? "sofort" : "schild";
      updateLeafletHint();
      // Kachel-Layer an den (evtl. neuen) Stil anpassen
      if (map && tileLayer && el("wk-tile")) {
        try { map.removeLayer(tileLayer); } catch (_) {}
        tileLayer = tileFor(el("wk-tile").value).addTo(map);
      }
      // Beschriftungen neu aus dem Projekt aufbauen
      labels = normLabels(a.labels);
      renderLabelList();
      // §17 — weitere Tracks aus dem Projekt (coords werden gleich frisch nachgeladen)
      tracks = normTracks(a.tracks);
      renderTrackList();
      if (map) { rebuildLabels(); drawTrack(); loadExtraTracks(); }
    }

    function drawTrack() {
      if (!map) return;
      // Alte Layer weg (globaler Track + Pins + alle Extra-Track-Layer).
      extraLines.forEach((x) => { if (x) { try { map.removeLayer(x); } catch (_) {} } });
      extraLines = [];
      [trackLine, startPin, endPin].forEach((x) => { if (x) { try { map.removeLayer(x); } catch (_) {} } });
      trackLine = startPin = endPin = null;
      const pin = (c) => L.divIcon({ className: "wk-pin", iconSize: [20, 20], iconAnchor: [10, 10],
        html: '<span style="display:block;width:14px;height:14px;border-radius:50%;background:' + c + ';border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5)"></span>' });
      let bounds = null;
      const extendB = (b) => { bounds = bounds ? bounds.extend(b) : L.latLngBounds(b.getSouthWest(), b.getNorthEast()); };
      // 1) globaler Track (aus dem GPX-Balken) — Farbe/Breite aus den Reglern
      if (track && track.length > 1) {
        const color = el("wk-color")?.value || "#ff6b35";
        const width = parseFloat(el("wk-width")?.value) || 4.5;
        trackLine = L.polyline(track, { color, weight: width, opacity: 0.95, lineJoin: "round", lineCap: "round" }).addTo(map);
        extendB(trackLine.getBounds());
        if (el("wk-pfeile")?.checked) extraLines.push(rzPfeile(trackLine, color, width).addTo(map));
        startPin = L.marker(track[0], { icon: pin("#2ecc71"), interactive: false }).addTo(map);
        endPin = L.marker(track[track.length - 1], { icon: pin("#e74c3c"), interactive: false }).addTo(map);
      }
      // 2) weitere Tracks (§17) — je eigene Farbe/Breite/Pins
      tracks.forEach((t) => {
        const c = t.coords || [];
        if (c.length < 2) return;
        const line = L.polyline(c, { color: t.color, weight: t.width, opacity: 0.95, lineJoin: "round", lineCap: "round" }).addTo(map);
        extraLines.push(line); extendB(line.getBounds());
        if (el("wk-pfeile")?.checked) extraLines.push(rzPfeile(line, t.color, t.width).addTo(map));
        if (t.show_pins) {
          extraLines.push(L.marker(c[0], { icon: pin("#2ecc71"), interactive: false }).addTo(map));
          extraLines.push(L.marker(c[c.length - 1], { icon: pin("#e74c3c"), interactive: false }).addTo(map));
        }
      });
      // 22.08.2026 (Audit): nur bei NEUEM Track-Bestand einpassen — vorher warf
      // jeder Farb-/Breiten-Regler den vom Nutzer gewählten Ausschnitt weg.
      const sig = (track ? track.length : 0) + "|" + tracks.map(t => (t.coords || []).length).join(",")
        + "|" + (track && track.length ? track[0].join(",") + track[track.length - 1].join(",") : "");
      if (bounds && bounds.isValid && bounds.isValid() && sig !== drawTrack._sig) {
        drawTrack._sig = sig;
        try { map.fitBounds(bounds, { padding: [30, 30] }); } catch (_) {}
      }
      if (!bounds) drawTrack._sig = "";
    }

    async function loadTrack() {
      const gpxPath = (typeof getGlobalGpxPath === "function") ? getGlobalGpxPath() : "";
      const mySeq = ++_wkTrackSeq;
      if (!gpxPath) {
        // 22.08.2026 (Audit): Arbeitsbereich geleert → alten Track von der Karte nehmen
        if (track && track.length) { track = []; try { drawTrack(); } catch (_) {} }
        status(T("webkarte.no_gpx", "Erst eine GPX-Datei laden."));
        return;
      }
      status(T("webkarte.loading", "Lade Track …"));
      try {
        const res = await rzWarten("webkarte_prepare", () => window.pywebview.api.webkarte_prepare({ gpx_path: gpxPath }));
        if (destroyed || mySeq !== _wkTrackSeq) return;
        if (!res || !res.ok) { status(T("webkarte.load_fail", "Track laden fehlgeschlagen") + ": " + (res?.error || "?")); return; }
        track = res.track || [];
        drawTrack();
        status("");
      } catch (e) { if (!destroyed && mySeq === _wkTrackSeq) status(String(e)); }
    }

    // Leaflet-Quelle: URL-Feld nur bei „url" zeigen + passenden Hinweis setzen.
    function updateLeafletHint() {
      const mode = el("wk-leaflet-mode")?.value || "cdn";
      const urlField = el("wk-leaflet-url");
      if (urlField) urlField.style.display = (mode === "url") ? "" : "none";
      const hint = el("wk-leaflet-hint");
      if (!hint) return;
      hint.textContent = mode === "inline"
        ? T("webkarte.leaflet_hint_inline", "Leaflet wird komplett in die HTML geschrieben – kein externer Abruf (DSGVO-sauber, offline-fähig), die Datei wird ~160 KB größer.")
        : mode === "url"
          ? T("webkarte.leaflet_hint_url", "Lädt leaflet.css + leaflet.js von deiner Basis-URL (du legst die beiden Dateien selbst dort ab).")
          : T("webkarte.leaflet_hint_cdn", "Lädt Leaflet vom öffentlichen unpkg-CDN (kleinste Datei). Bei aktivem DSGVO-Button erst nach „Karte laden“.");
    }

    // 30.11.2026 (Nutzer): Ohne „Track wählen“ verweigerte der Export, obwohl die Karte nur aus
    // hinzugefügten Tracks bestand — er lud deshalb denselben Track zweimal. Jetzt reicht ein hinzugefügter Track.
    function exportBasisPfad() {
      const g = (typeof getGlobalGpxPath === "function") ? getGlobalGpxPath() : "";
      if (g) return { pfad: g, haupt: true };
      const erster = (tracks || []).find((t) => t && t.path);
      return { pfad: erster ? erster.path : "", haupt: false };
    }

    function collectParams() {
      const _basis = exportBasisPfad();
      const gpxPath = _basis.pfad;
      const lineColor = el("wk-color")?.value || "#ff6b35";
      const lineWidth = parseFloat(el("wk-width")?.value) || 4.5;
      const p = {
        gpx_path: gpxPath,
        tile_style: el("wk-tile")?.value || "osm",
        line_color: lineColor,
        line_width: lineWidth,
        show_pins: true,
        show_scale: !!el("wk-scale")?.checked,   // 04.09.2026
        show_north: !!el("wk-north")?.checked,
        richtungspfeile: !!el("wk-pfeile")?.checked,   // 18.11.2026
        quellenangabe: el("wk-attrib")?.value === "voll" ? "voll" : "ecke",
        labels: labels.map((l) => ({ lat: l.lat, lon: l.lon, text: l.text, color: l.color, size: l.size, link: l.link || "" })),
        consent_enabled: !!el("wk-consent")?.checked,
        consent_preview: !!el("wk-consent-preview")?.checked,
        leaflet_mode: el("wk-leaflet-mode")?.value || "cdn",
        leaflet_url: (el("wk-leaflet-url")?.value || "").trim(),
        attribution_enabled: !!el("wk-attribution")?.checked,
        consent_text: (el("wk-consent-text")?.value || "").trim() || DEFAULT_CONSENT,
        consent_button: (el("wk-consent-button")?.value || "").trim() || T("tourmap.html.consent_button_default", "Karte laden"),
        // Seitentitel der exportierten Karte in App-Sprache (das Backend hängt sonst fest „— Karte" an).
        title: ((!_basis.haupt && (tracks.find((t) => t && t.path) || {}).name) || String(gpxPath).split(/[\\/]/).pop().replace(/\.[^.]+$/, "") || "GPX") + " — " + T("webkarte.export_title_suffix", "Karte"),
        ...(map ? (() => { const c = map.getCenter(); return { view_center: [c.lat, c.lng], view_zoom: map.getZoom() }; })() : {}),
        width: 1120, height: 640,
      };
      // §17 — nur wenn weitere Tracks da sind: vollständige Track-Liste (globaler
      // GPX als erster Eintrag + Extras). Ohne Extras KEINE `tracks` → Backend nutzt
      // den Single-Fallback = exakt das bisherige Verhalten.
      // 08.11.2026 — mit Link oder Namen am geladenen Track ebenfalls die Liste (der Einzel-Fallback kennt keinen Link)
      const mainLink = (el("wk-main-link")?.value || "").trim(), mainName = (el("wk-main-name")?.value || "").trim();
      if (tracks.length || mainLink || mainName) {
        p.tracks = [];
        if (gpxPath && _basis.haupt) p.tracks.push({ path: gpxPath, name: mainName, color: lineColor, width: lineWidth, show_pins: true, link: mainLink });
        tracks.forEach((t) => { if (t.path) p.tracks.push({ path: t.path, name: t.name, color: t.color, width: t.width, show_pins: t.show_pins, link: t.link || "" }); });
      }
      p.link_ziel = el("wk-link-ziel")?.value === "_blank" ? "_blank" : "_top";
      p.link_klick = el("wk-link-klick")?.value === "sofort" ? "sofort" : "schild";
      return p;
    }

    async function doExport() {
      const btn = el("wk-export");
      const gpxPath = exportBasisPfad().pfad;
      if (!gpxPath) { if (typeof toast === "function") toast(T("webkarte.no_gpx", "Erst eine GPX-Datei laden."), "warn", 3000); return; }
      // v0.9.429 — deutliches „arbeitet gerade"-Feedback. Der Export blockiert
      // (v.a. wenn das Consent-Vorschaubild gerendert wird → ein paar Sekunden),
      // sonst wirkt die App eingefroren.
      const wantsPreview = !!el("wk-consent")?.checked && !!el("wk-consent-preview")?.checked;
      const st = el("wk-status");
      // v0.9.522 — gemeinsames Warte-Muster aus util.js statt Eigenbau.
      const frei = knopfBeschaeftigt(btn.id, "tourmap.html.exporting", "Exportiere HTML …");
      if (!frei) return;
      await malPause();
      if (st) {
        st.classList.add("wk-working");
        st.textContent = wantsPreview
          ? "⏳ " + T("webkarte.export_rendering", "Karte wird gerendert – das Vorschaubild kann ein paar Sekunden dauern …")
          : "⏳ " + T("webkarte.export_working", "Export läuft …");
      }
      // kurzer Tick, damit der Browser den „arbeitet"-Zustand VOR dem blockierenden Call zeichnet
      await new Promise((r) => setTimeout(r, 30));
      try {
        const res = await rzWarten("webkarte_export", () => window.pywebview.api.webkarte_export(collectParams()));
        if (!res || !res.ok) { if (typeof toast === "function") toast(T("tourmap.html.failed", "HTML-Export fehlgeschlagen") + ": " + (res?.error || "?"), "error", 8000); return; }
        showExportModal(res);
      } catch (e) {
        if (typeof toast === "function") toast(T("tourmap.html.failed", "HTML-Export fehlgeschlagen") + ": " + e, "error", 8000);
      } finally {
        frei();
        if (st) { st.classList.remove("wk-working"); st.textContent = ""; }
      }
    }

    function showExportModal(res) {
      const kb = Math.round((res.bytes || 0) / 1024);
      const bodyHtml = `
        <p style="font-size:13px; margin:0 0 8px;">${T("tourmap.html.modal_intro", "Interaktive Karte als HTML gespeichert")} (${kb} KB).</p>
        <p style="font-size:12px; color:var(--text-muted,#aaa); margin:0 0 12px;">${T("tourmap.html.modal_open_hint", "Zum Ansehen „Im Browser öffnen“ nutzen.")}</p>
        <p style="font-size:12px; margin:0 0 4px; font-weight:600;">${T("tourmap.html.snippet_hint", "Snippet für einen „Custom HTML“-Block:")}</p>
        <textarea id="wk-snippet" readonly rows="5" style="width:100%; font-family:ui-monospace,Menlo,monospace; font-size:10px; box-sizing:border-box;"></textarea>`;
      const footer = `
        <button type="button" id="wk-open" class="btn btn-primary">▶ ${T("tourmap.html.open_browser", "Im Browser öffnen")}</button>
        <button type="button" id="wk-copy" class="btn btn-secondary">${T("tourmap.html.copy", "Snippet kopieren")}</button>
        <button type="button" id="wk-reveal" class="btn btn-secondary">${T("animator.btn.reveal", "Im Finder zeigen")}</button>
        <button type="button" id="wk-close" class="btn btn-secondary">${T("tourmap.html.close", "Schließen")}</button>`;
      const modal = (typeof openModal === "function") ? openModal({ title: T("tourmap.html.modal_title", "HTML exportiert"), body: bodyHtml, footer }) : null;
      const ta = el("wk-snippet"); if (ta) ta.value = res.snippet || "";
      el("wk-open")?.addEventListener("click", () => { try { window.pywebview.api.tourmap_open_in_browser(res.output); } catch (_) {} });
      el("wk-reveal")?.addEventListener("click", () => { try { window.pywebview.api.reveal_in_finder(res.output); } catch (_) {} });
      el("wk-close")?.addEventListener("click", () => { if (modal) modal.close(); });
      el("wk-copy")?.addEventListener("click", () => { try { if (ta) { ta.focus(); ta.select(); } document.execCommand("copy"); if (typeof toast === "function") toast(T("tourmap.html.copied", "Snippet kopiert."), "info", 2500); } catch (_) {} });
    }

    // ── Karte init ─────────────────────────────────────────────────────────
    (function initMap() {
      const host = el("wk-map");
      if (!host || typeof L === "undefined" || !L.map) {
        if (host) host.innerHTML = '<div style="padding:20px;color:#c00;">'
          + t("map.leaflet_missing", "Karte konnte nicht geladen werden (keine Internetverbindung?).") + '</div>';
        return;
      }
      map = L.map(host, { scrollWheelZoom: true }).setView([51.16, 10.45], 5);
      try { window.__rzWkKarte = map; } catch (_) {}   // Prüfstand
      tileLayer = tileFor(tileStyle0).addTo(map);
      _scaleCtl = null; _northCtl = null; try { applyDeco(); applyAttrib(); } catch (_) {}
      _ro = new ResizeObserver(() => { try { map.invalidateSize(false); } catch (_) {} });
      _ro.observe(host);
      [120, 400, 900].forEach((ms) => setTimeout(() => { try { map.invalidateSize(false); } catch (_) {} }, ms));
      rebuildLabels();

      // Klick auf die Karte im „Hinzufügen"-Modus → neues Label.
      map.on("click", (e) => {
        if (!addMode) return;
        addMode = false; try { host.style.cursor = ""; } catch (_) {}
        el("wk-add-label")?.classList.remove("btn-primary");
        el("wk-add-label")?.classList.add("btn-secondary");
        addLabelAt(e.latlng.lat, e.latlng.lng);
      });
    })();

    // ── Listener ───────────────────────────────────────────────────────────
    el("wk-color")?.addEventListener("input", () => { save({ line_color: el("wk-color").value }, true); drawTrack(); });
    el("wk-width")?.addEventListener("input", () => { el("wk-width-val").textContent = el("wk-width").value; save({ line_width: parseFloat(el("wk-width").value) }, true); drawTrack(); });
    el("wk-tile")?.addEventListener("change", () => {
      const v = el("wk-tile").value; save({ tile_style: v });
      if (map && tileLayer) { try { map.removeLayer(tileLayer); } catch (_) {} tileLayer = tileFor(v).addTo(map); }
    });
    el("wk-add-label")?.addEventListener("click", () => {
      addMode = !addMode;
      const b = el("wk-add-label");
      b.classList.toggle("btn-primary", addMode); b.classList.toggle("btn-secondary", !addMode);
      try { el("wk-map").style.cursor = addMode ? "crosshair" : ""; } catch (_) {}
      status(addMode ? T("webkarte.click_to_place", "Auf die Karte klicken zum Platzieren …") : "");
    });

    // Label-Liste: Text/Farbe/Größe ändern + löschen (Event-Delegation, überlebt Re-Render).
    (function wireLabelList() {
      const box = el("wk-label-list"); if (!box) return;
      const idxOf = (e) => parseInt(e.target.getAttribute("data-idx"), 10);
      box.addEventListener("input", (e) => {
        const i = idxOf(e); if (!(i >= 0) || !labels[i]) return;
        if (e.target.classList.contains("wk-lbl-text")) { labels[i].text = e.target.value; updateTip(i); persistLabels(true); }
        else if (e.target.classList.contains("wk-lbl-color")) { labels[i].color = e.target.value; updateTip(i); persistLabels(true); }
        else if (e.target.classList.contains("wk-lbl-link")) { labels[i].link = e.target.value.trim(); persistLabels(true); }
      });
      box.addEventListener("change", (e) => {
        const i = idxOf(e); if (!(i >= 0) || !labels[i]) return;
        if (e.target.classList.contains("wk-lbl-size")) { labels[i].size = Number(e.target.value) || LBL_SIZE0; updateTip(i); persistLabels(); }
      });
      box.addEventListener("click", (e) => {
        const btn = e.target.closest(".wk-lbl-del"); if (!btn) return;
        const i = parseInt(btn.getAttribute("data-idx"), 10);
        if (!(i >= 0) || !labels[i]) return;
        labels.splice(i, 1); persistLabels(); rebuildLabels(); renderLabelList();
      });
    })();
    // Track-Liste (§17): hinzufügen + Name/Farbe/Breite/Pins ändern + löschen.
    el("wk-add-track")?.addEventListener("click", addTrack);
    // 30.11.2026 (Nutzerwunsch) — ein Knopf gibt allen weiteren Tracks die Farbe des Haupt-Tracks
    el("wk-trk-allcolor")?.addEventListener("click", () => {
      if (!tracks.length) return;
      const farbe = rzSichereFarbe(el("wk-color")?.value, "#ff6b35");
      tracks.forEach((t) => { t.color = farbe; });
      persistTracks(); renderTrackList(); drawTrack();
    });
    (function wireTrackList() {
      const box = el("wk-track-list"); if (!box) return;
      const idxOf = (e) => parseInt(e.target.getAttribute("data-idx"), 10);
      box.addEventListener("input", (e) => {
        const i = idxOf(e); if (!(i >= 0) || !tracks[i]) return;
        if (e.target.classList.contains("wk-trk-name")) { tracks[i].name = e.target.value; persistTracks(true); }
        else if (e.target.classList.contains("wk-trk-link")) { tracks[i].link = e.target.value.trim(); persistTracks(true); }
        else if (e.target.classList.contains("wk-trk-color")) { tracks[i].color = e.target.value; persistTracks(true); drawTrack(); }
        else if (e.target.classList.contains("wk-trk-width")) { tracks[i].width = parseFloat(e.target.value) || lineWidth0; persistTracks(true); drawTrack(); }
      });
      box.addEventListener("change", (e) => {
        const i = idxOf(e); if (!(i >= 0) || !tracks[i]) return;
        if (e.target.classList.contains("wk-trk-pins")) { tracks[i].show_pins = !!e.target.checked; persistTracks(); drawTrack(); }
      });
      box.addEventListener("click", (e) => {
        const btn = e.target.closest(".wk-trk-del"); if (!btn) return;
        const i = parseInt(btn.getAttribute("data-idx"), 10);
        if (!(i >= 0) || !tracks[i]) return;
        tracks.splice(i, 1); persistTracks(); renderTrackList(); drawTrack();
      });
    })();
    el("wk-consent")?.addEventListener("change", () => {
      const on = !!el("wk-consent").checked; save({ consent_enabled: on });
      el("wk-consent-fields").style.display = on ? "" : "none";
    });
    el("wk-consent-text")?.addEventListener("change", () => save({ consent_text: el("wk-consent-text").value }));
    el("wk-consent-button")?.addEventListener("change", () => save({ consent_button: el("wk-consent-button").value }));
    el("wk-consent-preview")?.addEventListener("change", () => save({ consent_preview: !!el("wk-consent-preview").checked }));
    el("wk-leaflet-mode")?.addEventListener("change", () => { save({ leaflet_mode: el("wk-leaflet-mode").value }); updateLeafletHint(); });
    el("wk-leaflet-url")?.addEventListener("change", () => save({ leaflet_url: el("wk-leaflet-url").value.trim() }));
    el("wk-attribution")?.addEventListener("change", () => save({ attribution_enabled: !!el("wk-attribution").checked }));
    el("wk-attrib")?.addEventListener("change", () => { save({ quellenangabe: el("wk-attrib").value }); applyAttrib(); });
    el("wk-scale")?.addEventListener("change", () => { save({ show_scale: !!el("wk-scale").checked }); try { applyDeco(); } catch (_) {} });
    el("wk-north")?.addEventListener("change", () => { save({ show_north: !!el("wk-north").checked }); try { applyDeco(); } catch (_) {} });
    el("wk-pfeile")?.addEventListener("change", () => { save({ richtungspfeile: !!el("wk-pfeile").checked }); try { drawTrack(); } catch (_) {} });
    el("wk-main-link")?.addEventListener("input", () => save({ main_link: el("wk-main-link").value.trim() }, true));
    el("wk-main-name")?.addEventListener("input", () => save({ main_name: el("wk-main-name").value }, true));
    el("wk-link-ziel")?.addEventListener("change", () => save({ link_ziel: el("wk-link-ziel").value }));
    el("wk-link-klick")?.addEventListener("change", () => save({ link_klick: el("wk-link-klick").value === "sofort" ? "sofort" : "schild" }));
    el("wk-export")?.addEventListener("click", doExport);
    // 19.10.2026 (Audit) — wie in Animator und Tour-Map: die Hauptaktion oben rechts. Der Knopf stand nur ganz unten in
    // der Seitenleiste; als Neuling sucht man ihn dort, wo die anderen Module „Exportieren“ haben.
    if (_headerActions && !window.__rzRenderMode && !_headerActions.querySelector("#wk-hauptaktion")) {
      const ha = document.createElement("button");
      ha.type = "button"; ha.id = "wk-hauptaktion"; ha.className = "btn btn-cta btn-sm anim-hauptaktion";
      ha.textContent = T("webkarte.hauptaktion", "⤓ Als HTML exportieren");
      ha.addEventListener("click", () => { const b = el("wk-export"); if (b && !b.disabled) b.click(); });
      _headerActions.insertBefore(ha, _headerActions.firstChild);
    }

    if (typeof onGpxLoaded === "function") {
      try { _gpxUnsub = onGpxLoaded(() => { if (!destroyed) loadTrack(); }); } catch (_) {}
    }
    // Bei Session-/Projekt-Wechsel alle Einstellungen + Labels neu übernehmen
    // (deckt auch den Fall ab, dass das Projekt erst NACH dem Mount bereitsteht).
    if (typeof onSessionChanged === "function") {
      try {
      _sessUnsub = onSessionChanged(() => {
        try { if (!destroyed) applyProjectState(); }
        catch (e) { applog && applog("warn", `[webkarte] nach Projektwechsel: ${e}`); }
      });
    } catch (e) { applog && applog("error", `[webkarte] Sitzungs-Listener: ${e}`); }
    }
    if (typeof window.createUndoController === "function") {
      _wkUndo = window.createUndoController({
        snapshot: wkSnapshot,
        apply: (st) => {
          // Fehlende Schlüssel (z. B. Vorlagen-„vorher" ohne Beschriftungen) = Grundwert.
          const state = Object.assign(JSON.parse(JSON.stringify(WK_DEFAULTS)), st || {});
          if (typeof saveProjectSettings === "function") saveProjectSettings(MODKEY, state);
          if (el("wk-scale")) el("wk-scale").checked = state.show_scale !== false;
          if (el("wk-north")) el("wk-north").checked = state.show_north !== false;
          if (el("wk-pfeile")) el("wk-pfeile").checked = state.richtungspfeile === true;
          if (el("wk-main-link")) el("wk-main-link").value = state.main_link || "";
          if (el("wk-main-name")) el("wk-main-name").value = state.main_name || "";
          if (el("wk-link-ziel")) el("wk-link-ziel").value = state.link_ziel === "_blank" ? "_blank" : "_top";
          if (el("wk-link-klick")) el("wk-link-klick").value = state.link_klick === "sofort" ? "sofort" : "schild";
          // 20.10.2026 (Rückgängig-Prüfung) — ohne gespeicherten Text die Standardtexte wie beim Öffnen; vorher waren
          // Datenschutz-Text und Knopf nach jedem ⌘Z leer (und gingen leer in den Export)
          if (el("wk-consent-text")) el("wk-consent-text").value = state.consent_text || DEFAULT_CONSENT;
          if (el("wk-consent-button")) el("wk-consent-button").value = state.consent_button || T("tourmap.html.consent_button_default", "Karte laden");
          applyProjectState();
          try { applyDeco(); } catch (_) {}
        },
        toast: (m) => { if (typeof toast === "function") toast(m, "info", 1500); },
      });
      window.__rzUndoControllers = window.__rzUndoControllers || {};
      window.__rzUndoControllers[MODKEY] = _wkUndo;
    }
    applyProjectState();   // Stand aus dem (evtl. schon aktiven) Projekt sofort anwenden
    loadTrack();

    return function () {
      destroyed = true;
      try { if (window.__rzUndoControllers && window.__rzUndoControllers[MODKEY] === _wkUndo) delete window.__rzUndoControllers[MODKEY]; } catch (_) {}
      try { if (_gpxUnsub) _gpxUnsub(); } catch (_) {}
      try { if (_sessUnsub) _sessUnsub(); } catch (_) {}
      try { if (_ro) _ro.disconnect(); } catch (_) {}
      // 20.10.2026 (Zufalls-Klicktest) — Leaflet 1.1 baut die Karte ab, während die Zoom-Animation des Einpassens noch
      // läuft; deren Zeitgeber griff danach auf die entfernte Karte zu („t._leaflet_pos“). Die Animation vorher für
      // beendet erklären — der Zeitgeber prüft genau diese Markierung —, laufendes Schwenken anhalten.
      try { if (map) { map._animatingZoom = false; if (typeof map.stop === "function") map.stop(); } } catch (_) {}
      try { if (map) map.remove(); } catch (_) {}
      map = null; _ro = null; _gpxUnsub = null; _sessUnsub = null;
    };
  }

  (window.RZGPS_MODULES = window.RZGPS_MODULES || {}).webkarte = {
    manifest: {
      slug: "webkarte",
      name: "Web Karte",
      description: "Interaktive Karte fürs Web",
      icon: "🌐",
      sort_order: 45,
    },
    mount: mountWebKarte,
  };
})();
