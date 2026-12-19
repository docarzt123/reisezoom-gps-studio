/* Reisezoom GPS Studio — Timeline-Bar-Komponente (v0.7.0)
 *
 * Wiederverwendbare Timeline-Bar für Track-Events (Camera-Keyframes,
 * später auch Foto-Inserts + Text-Overlays).
 *
 * Bedienung:
 *   const tl = mountTimelineBar({
 *     container: document.getElementById("anim-timeline-host"),
 *     getEvents: () => _settingsCache?.animator?.timeline_events || [],
 *     onScrub: (anchor) => { ... },         // Live-Preview-Update
 *     onAnchorChange: (idx, anchor) => { }, // User dragged Marker
 *     onEventCopy: (ev, zielAnker) => { },  // Alt+Ziehen = duplizieren
 *     onEventClipboardCopy: (ev) => { },     // ⌘C
 *     onEventClipboardPaste: (anker) => { }, // ⌘V an der Abspielposition
 *     onSelect: (idx) => { ... },           // User clicked Marker
 *     onDelete: (idx) => { ... },           // Rechtsklick auf Marker
 *     onSnapshot: () => { ... },            // 📍 Hier Keyframe gedrückt
 *     onClearAll: () => { ... },            // 🗑 Alle weg
 *     onFahrtNeu: () => { ... },            // 🎬 Fahrt neu erzeugen… (18.10.2026)
 *     onRunPreview: () => { ... },          // ▶ Probe-Lauf
 *   });
 *   tl.refresh();           // nach Änderung von events neu zeichnen
 *   tl.setScrubber(0.35);   // Scrubber an Position setzen
 *   tl.setSelected(2);      // Marker hervorheben (oder null)
 *
 * Anchor-Konvention: 0.0 = Track-Anfang, 1.0 = Track-Ende.
 */

function mountTimelineBar(opts) {
  const cb = opts || {};
  const host = cb.container;
  if (!host) {
    console.warn("mountTimelineBar: kein container");
    return null;
  }
  const getEvents = cb.getEvents || (() => []);
  // 22.08.2026 (Audit): Jeder Mount hängte 7 Window-Listener an, kein Abbau —
  // bei jedem Modulwechsel stapelten sich Closures samt getEvents-Referenzen.
  // Alle dauerhaften Listener laufen über diesen Registrar; `destroy()` räumt auf.
  const _winListeners = [];
  const _win = (ev, fn) => { window.addEventListener(ev, fn); _winListeners.push([ev, fn]); };

  // ── HTML ──────────────────────────────────────────────────────────────────
  // v0.9.1 — Multi-Lane: 6 horizontale Spuren (4 Camera-Properties +
  // 2 Reserve-Spuren für Marker und Foto). Jede Spur rendert ihre eigenen
  // Marker. Scrubber + Anim-End-Trenner sind durchgängig.
  // Lanes, deren Wert sich mit Option+Ziehen verändern lässt (v0.9.512).
  const WERT_LANES = ["pitch", "bearing", "zoom", "position"];
  const LANES = [
    // 09.09.2026 (Marc: „mach das Tempo in der Timeline nach oben und
    // durchgehend") — die Tempo-Spur steht ÜBER den Keyframe-Spuren, wie der
    // Tempo-Editor in Final Cut über dem Clip. Sie rendert keine
    // Keyframe-Marker, sondern eine durchgehende Kachelung; ihre Bedienung
    // liegt unten in `_tempoBinden` und meldet über `onTempoChange`.
    { kind: "tempo", label: tlT("animator.lane.tempo", "Tempo"), icon: "⏱", color: "#ffa94d",
      tip: tlT("animator.lane.tempo_tip", "Tempo: hier anhalten oder einen Abschnitt langsamer laufen lassen. Ziehen legt einen Abschnitt an, Doppelklick auf freie Fläche einen Halt, Doppelklick auf einen Eintrag öffnet ihn, Rechtsklick zeigt das Menü.") },
    { kind: "pitch",    label: tlT("animator.lane.pitch",    "Pitch"),     icon: "📐", color: "#5aa9ff" },
    { kind: "bearing",  label: tlT("animator.lane.bearing",  "Drehung"),   icon: "🧭", color: "#6cdd9b" },
    { kind: "zoom",     label: tlT("animator.lane.zoom",     "Zoom"),      icon: "🔍", color: "#c397ff" },
    // v0.9.530 (Nutzerfrage aus Spanien): „Karte" und „Welt-Pos"
    // waren nicht auseinanderzuhalten. Jetzt benannt nach dem, was sie TUN
    // (Erdpunkt = Erde drehen, Bildlage = Bild im Ausschnitt schieben) + je
    // ein erklärender Tooltip an der Spur-Beschriftung.
    { kind: "center",   label: tlT("animator.lane.center",   "Erdpunkt"), icon: "📍", color: "#ffb24a",
      tip: tlT("animator.lane.center_tip", "Erdpunkt: welcher Punkt der Erde unter der Kamera liegt. Ändern DREHT die Erde unter der Kamera (Werte über ±180° = volle Umdrehungen).") },
    { kind: "position", label: tlT("animator.lane.position", "Bildlage"), icon: "✥",  color: "#4dd4ff",
      tip: tlT("animator.lane.position_tip", "Bildlage: verschiebt die Erdansicht im Bildausschnitt (±50%). Die Kamera bleibt — nur das Bild rutscht, z.B. um Platz für Text zu schaffen.") },
    // v0.9.136 — Welt-Drehung-Lane (rotation) abgeschafft (Insta360-Modell).
    // Die Drehung steckt jetzt in der abgewickelten center.lng der „Karte"-
    // Lane. Alte Projekte mit rotation-Events: Lane fehlt → Marker werden
    // nicht gezeigt (kein Crash; Marc-Regel „nur laden").
    // v0.9.227 — Marker- + Foto-Spuren entfernt (Marc): Schilder und Fotos
    // werden längst über ihr eigenes „Schilder und Fotos"-System gesetzt,
    // nicht mehr über Keyframe-Events. Die Reserve-Spuren kosteten nur Platz.
  ];
  const _laneHtml = L => `
    <div class="timeline-lane" data-kind="${L.kind}" style="--lane-color: ${L.color};">
      <div class="lane-label" title="${L.tip || L.label}"><span class="lane-klapp" role="button" title="${tlT("animator.lane.klapp_tip", "Spur klein- oder aufklappen")}">▾</span><span class="lane-icon">${L.icon}</span><span class="lane-name">${L.label}</span></div>
      <div class="lane-track">
        <div class="lane-axis"></div>
        <div class="lane-markers" id="tl-lane-${L.kind}"></div>
      </div>
    </div>
  `;
  // 07.10.2026 (Kamera-Grundlage Schritt 3, Marc: „wir müssen eben alles in der Timeline haben. Das ganze Timing") —
  // die Tempo-/Touren-Spur steht in einem eigenen Behälter ganz oben, über Overlays und Schildern: dort liegen
  // Touren, Pausen und Übergänge, also das Timing des ganzen Videos. Die Keyframe-Spuren bleiben unter dem Cluster.
  const tourenHtml = LANES.filter(L => L.kind === "tempo").map(_laneHtml).join("");
  const lanesHtml = LANES.filter(L => L.kind !== "tempo").map(_laneHtml).join("");
  host.innerHTML = `
    <div class="timeline-bar">
      <div class="tl-hoehe-griff" title="${tlT("animator.timeline.hoehe_tip", "Ziehen: Spuren höher oder niedriger · Doppelklick: Standard")}"></div>
      <div class="timeline-track" id="tl-track">
        <!-- 09.11.2026 — Griff für die Beschriftungsbreite IN der Spurfläche: über die ganze Leiste reichte er bis in die
             Knopfzeile und fing die Klicks auf „Hier Keyframe“ ab (Nacht-Suite, test_keyframe_klick_setzen) -->
        <div class="tl-lbl-griff" title="${tlT("animator.timeline.lbl_tip", "Ziehen: Beschriftungen links breiter oder schmaler · Doppelklick: Standard")}"></div>
        <!-- v0.9.4: Cluster-Row über allen Lanes. Ein Marker pro unique-anchor
             der den GANZEN Cluster (alle 4 Properties zusammen) verschiebt.
             Marc-Spec 2026-05-23: „mach doch oben drüber einen marker, um den
             cluster zu bewegen, das ist am intuitivsten". -->
        <!-- 24.09.2026 (Marc: „die Overlays ganz nach oben, über Cluster") — eigener Behälter
             für die Overlay-Spur; setOverlays() füllt ihn. -->
        <div class="timeline-lanes timeline-touren" id="tl-touren">${tourenHtml}</div>
        <div class="timeline-ov" id="tl-ov"></div>
        <div class="timeline-ov timeline-sg" id="tl-sg"></div>   <!-- 28.09.2026 — Schilder-Spur, _sgGruppe -->
        <!-- 06.10.2026 — Medien der Tour: ein Strich je Foto/Video aus dem Medien-Bestand -->
        <div class="timeline-ov timeline-medien" id="tl-medien" hidden></div>
        <div class="timeline-ov timeline-ton" id="tl-ton"></div>  <!-- 02.10.2026 — Ton: Musik, Foto-Klicks, Clip-Ton (_tonGruppe) -->
        <div class="timeline-cluster-row" data-kind="__cluster">
          <div class="lane-label cluster-label" title="${tlT('animator.lane.cluster_tip', 'Klick: alle Properties auswählen · Drag: alle zusammen verschieben · Rechtsklick: Menü (Löschen)')}">
            <span class="lane-klapp" role="button" title="${tlT("animator.lane.klapp_tip", "Spur klein- oder aufklappen")}">▾</span>
            <span class="lane-icon">🎬</span>
            <span class="lane-name">${tlT('animator.lane.cluster', 'Cluster')}</span>
          </div>
          <div class="lane-track cluster-track">
            <div class="cluster-axis"></div>
            <div class="cluster-markers" id="tl-cluster-markers"></div>
          </div>
        </div>
        <!-- v0.9.1: Multi-Lane-Container -->
        <div class="timeline-lanes">${lanesHtml}</div>
        <!-- v0.9.1: Overlay über die Lane-Track-Region (rechts der Labels).
             Enthält Scrubber + Hold-Region + Anim-End-Trenner. -->
        <div class="timeline-track-overlay">
          <!-- v0.9.59 — Intro-Region (links) + Intro-Trenner, analog zu Hold rechts -->
          <div class="timeline-intro-region" id="tl-intro-region" style="display:none"></div>
          <div class="timeline-anim-start" id="tl-anim-start" style="display:none" title="${tlT('animator.timeline.anim_start_tip', 'Ende der Intro-Phase, Beginn der Track-Animation')}"></div>
          <div class="timeline-hold-region" id="tl-hold-region" style="display:none"></div>
          <div class="timeline-anim-end" id="tl-anim-end" style="display:none" title="${tlT('animator.timeline.anim_end_tip', 'Ende der Track-Animation, Beginn der Hold-Phase')}"></div>
          <!-- v0.9.8 — Scrubber-Linie + Grab-Handle unten (Triangle).
               Handle sitzt ABSEITS der Cluster-Marker (= unter den Lanes,
               im Übergang zur Status-Zeile), damit Marc den Playhead auch
               an Anker 0 % oder 100 % anfassen kann ohne den Cluster-
               Marker zu erwischen. -->
          <div class="timeline-scrubber" id="tl-scrubber">
            <div class="scrubber-handle" id="tl-scrubber-handle"
                 title="${tlT('animator.timeline.scrubber.tip', 'Playhead — ziehen zum Scrubben')}"></div>
          </div>
          <!-- v0.9.41 — Trim-Bar (Render-Range). 2 Drag-Handles links + rechts;
               Bereich außerhalb wird gegrayed (über separates Overlay).
               Anchors sind 0..1 über GESAMT-Track. KFs außerhalb bleiben
               sichtbar (als Anlauf-Marker) — siehe CSS .kf-outside-trim. -->
          <div class="timeline-trim-shade timeline-trim-shade-left" id="tl-trim-shade-left"></div>
          <div class="timeline-trim-shade timeline-trim-shade-right" id="tl-trim-shade-right"></div>
          <div class="timeline-trim-region" id="tl-trim-region"></div>
          <!-- v0.9.528 (Nutzer-Idee aus Spanien + Marc): Der Griff-KÖRPER ist nur
               noch Anzeige (pointer-events:none) — Keyframes exakt auf Start/Ende
               waren sonst auf der Leiste nicht mehr anfassbar. Gegriffen wird am
               KOPF, einem Fähnchen UNTER der Leiste (wie der Scrubber-Pfeil):
               Start-Fahne hängt links der Linie, Ende-Fahne rechts — so bleibt
               auch das Scrubber-Dreieck dazwischen frei. -->
          <div class="timeline-trim-handle timeline-trim-handle-start" id="tl-trim-handle-start">
            <div class="trim-handle-kopf"
                 title="${tlT('animator.timeline.trim_start_tip', 'Render-Start ziehen — bestimmt wo der Render anfängt. KFs links davon werden als Anlauf-Bewegung verwendet.')}"></div>
          </div>
          <div class="timeline-trim-handle timeline-trim-handle-end" id="tl-trim-handle-end">
            <div class="trim-handle-kopf"
                 title="${tlT('animator.timeline.trim_end_tip', 'Render-Ende ziehen — bestimmt wo der Render aufhört.')}"></div>
          </div>
        </div>
        <div class="timeline-ticks">
          <span class="timeline-tick" style="left:0%">0%</span>
          <span class="timeline-tick" style="left:25%">25%</span>
          <span class="timeline-tick" style="left:50%">50%</span>
          <span class="timeline-tick" style="left:75%">75%</span>
          <span class="timeline-tick" style="left:100%">100%</span>
        </div>
        <!-- v0.9.126 — Timeline-Scrollbar (nur sichtbar bei Zoom > 1).
             Funktioniert ähnlich wie Browser-Scrollbar: Track + Thumb dessen
             Breite den Sichtbereich-Anteil zeigt. Drag verschiebt _viewOffset. -->
        <div class="timeline-scrollbar" id="tl-scrollbar" style="display:none">
          <div class="tl-scrollbar-thumb" id="tl-scrollbar-thumb"></div>
        </div>
      </div>
      <div class="timeline-status-row">
        <div class="timeline-status" id="tl-status">—</div>
        <!-- 08.09.2026 (Marc) — die Bilanz der Tempo-Kurve gehört dorthin, wo
             man sie baut: unter die Spur. In der Seitenleiste stand sie in
             einem zugeklappten Abschnitt und war praktisch unsichtbar. -->
        <div class="timeline-tempo-bilanz" id="tl-tempo-bilanz" hidden></div>
        <!-- v0.9.125 — Timeline-Zoom-Controls. Klick auf + zoomed um 2× rein,
             auf − wieder raus. Klick auf das Label resettet auf 1× (= ganze Track).
             Mausrad über der Timeline zoomed auch (centered auf Scrubber). -->
        <div class="timeline-zoom-controls" title="${tlT('animator.timeline.zoom.tip', 'Timeline-Zoom: Mausrad / +/− Buttons / Doppelklick auf 1×')}">
          <button type="button" class="tl-zoom-btn" id="tl-zoom-out" title="${tlT('animator.timeline.zoom.out', 'Auszoomen')}">−</button>
          <span class="tl-zoom-label" id="tl-zoom-label">1×</span>
          <button type="button" class="tl-zoom-btn" id="tl-zoom-in" title="${tlT('animator.timeline.zoom.in', 'Reinzoomen')}">+</button>
          <button type="button" class="tl-zoom-btn tl-zoom-reset" id="tl-zoom-reset" title="${tlT('animator.timeline.zoom.reset', 'Auf 1× zurücksetzen (ganzer Track)')}">⤢</button>
        </div>
        <!-- v0.9.1 — Hilfetexte als ?-Tooltip (Marc-Spec). Klick auf das ?
             toggelt die Tastatur-Belegung + Geste-Tipp ein/aus. -->
        <button type="button" class="field-help" data-help="timeline-keys">?</button>
      </div>
      <div class="timeline-actions">
        <button type="button" class="btn btn-primary timeline-btn-snap" id="tl-btn-snap"
                title="${tlT('animator.timeline.snap_tip', 'Snapshottet die aktuelle Karten-Ansicht als neuen Keyframe.')}">
          📍 <span>${tlT('animator.timeline.snap', 'Hier Keyframe')}</span>
        </button>
        <button type="button" class="btn timeline-btn-play" id="tl-btn-play"
                title="${tlT('animator.timeline.play_tip', 'Läuft den ganzen Track einmal ab als Probe in der eingestellten Animations-Dauer (ohne Render).')}">
          ▶ <span>${tlT('animator.timeline.play', 'Probe-Lauf')}</span>
        </button>
        <!-- v0.9.11 — Checkbox „vollständigen Track anzeigen". Marc-Spec:
             „Toggle, um zu wählen, dass in der Preview der ganze Track
             angezeigt wird, egal, wo man sich auf der Timeline befindet." -->
        <label class="timeline-toggle-fulltrack" id="tl-toggle-fulltrack"
               title="${tlT('animator.timeline.fulltrack_tip', 'An: kompletter Track immer sichtbar (kein Trim zur Scrubber-Position). Aus: Track wird auf den Bereich bis zum Scrubber gekürzt — wie im finalen Render.')}">
          <input type="checkbox" id="tl-cb-fulltrack">
          <span>${tlT('animator.timeline.fulltrack', 'Ganzer Track')}</span>
        </label>
        <!-- v0.9.15 — Checkbox „KF-Pins anzeigen" (= gelbe Dots auf dem
             Track an Keyframe-Positionen). An (Default) ist hilfreich beim
             Editieren, aus ist echtes WYSIWYG — Pins tauchen im finalen
             Render NIE auf. Marc-Spec: „muss man die keyfram dots, auf dem
             track ausblenden können, damit es wirklich wysiwyg ist". -->
        <label class="timeline-toggle-fulltrack" id="tl-toggle-kfpins"
               title="${tlT('animator.timeline.kfpins_tip', 'An: Keyframe-Pins (gelbe Dots) auf der Karten-Vorschau sichtbar — Editier-Hilfe. Aus: WYSIWYG-Modus, Pins erscheinen sowieso nicht im finalen Render.')}">
          <input type="checkbox" id="tl-cb-kfpins">
          <span>${tlT('animator.timeline.kfpins', 'KF-Pins')}</span>
        </label>
        <!-- 25.10.2026 (Marc: „einen Schalter, der den Detailgrad der Vorschau regelt") — dieselbe Einstellung wie in den
             Einstellungen (preview_quality); das Video rendert immer voll. -->
        <label class="timeline-toggle-fulltrack timeline-vorschau" id="tl-vorschau"
               title="${tlT('animator.timeline.vorschau_tip', 'Detailgrad der Vorschau: voll = wie das Video; flott = weniger Kacheln, Gelände eine Stufe gröber; schnell = dazu halbe Auflösung und ohne Schlagschatten. Das Video rendert immer voll.')}">
          <span>${tlT('animator.timeline.vorschau', 'Vorschau')}</span>
          <select id="tl-sel-vorschau">
            <option value="voll">${tlT('animator.timeline.vorschau_voll', 'voll')}</option>
            <option value="flott">${tlT('animator.timeline.vorschau_flott', 'flott')}</option>
            <option value="schnell">${tlT('animator.timeline.vorschau_schnell', 'schnell')}</option>
          </select>
        </label>
        <button type="button" class="btn btn-subtle timeline-btn-fahrt-neu" id="tl-btn-fahrt-neu"
                title="${tlT('animator.kf.fahrt_neu_tip', 'Kamerafahrt mit einer anderen Art oder einem anderen Flugstil neu erzeugen. ⌘Z holt die bisherige zurück.')}">
          🎬 <span>${tlT('animator.kf.fahrt_neu', 'Fahrt neu erzeugen…')}</span>
        </button>
        <button type="button" class="btn btn-subtle timeline-btn-clear" id="tl-btn-clear"
                title="${tlT('animator.timeline.clear_tip', 'Entfernt alle Keyframes. Pitch/Rotation-Slider sind danach wieder aktiv.')}">
          🗑 <span>${tlT('animator.timeline.clear', 'Alle weg')}</span>
        </button>
      </div>
      <!-- v0.9.1 — Hilfetexte (Tastatur + Gesten) zusammengefasst in einem
           ?-Tooltip oberhalb. Dauer-Anzeige unten weg. -->
      <div class="muted field-help-content" data-help-content="timeline-keys" hidden
           style="font-size:11px; line-height:1.5;">
        <div class="timeline-keynav-hint">
          <kbd>←</kbd> <kbd>→</kbd> ${tlT('animator.timeline.keynav.step', 'GPS-Punkt')}
          · <kbd>⇧</kbd>+<kbd>←/→</kbd> ${tlT('animator.timeline.keynav.bigstep', '10er-Sprung')}
          · <kbd>Home</kbd> / <kbd>End</kbd> ${tlT('animator.timeline.keynav.ends', 'Anfang/Ende')}
          · <kbd>L</kbd> ${tlT('animator.timeline.keynav.play_l', 'Probe / Speed×2')}
          · <kbd>Space</kbd> ${tlT('animator.timeline.keynav.stop', 'Stop')}
          · <kbd>K</kbd> ${tlT('animator.timeline.keynav.snapshot', 'Keyframe setzen')}
          · <kbd>Del</kbd> ${tlT('animator.timeline.keynav.delete', 'Keyframe löschen')}
        </div>
        <div style="margin-top:6px;">
          💡 ${tlT('animator.timeline.gesture_hint', 'Tipp: Karte ganz normal hinziehen — <kbd>Cmd</kbd>+Drag (Mac) oder Rechtsklick+Drag kippt sie auch. Dann „Hier Keyframe" drücken.')}
        </div>
        <div style="margin-top:6px;">
          🎯 ${tlT('animator.timeline.dblclick_hint', '<strong>Doppelklick</strong> auf eine Lane (Pitch / Drehung / Zoom / Position) setzt <em>nur diese eine</em> Property an der Klick-Position — kein ganzer Cluster. Praktisch wenn man z.B. nur Bearing animieren will. Doppelklick in die Cluster-Zeile oben legt wie gewohnt alle 4 zusammen an.')}
        </div>
      </div>
    </div>
  `;

  // ── Spurhöhe ziehen (02.10.2026) ── Faktor --tl-s (0,6–2,2), je Gerät gemerkt
  const _TL_S_KEY = "rz-tl-spurhoehe";
  const _tlS = () => { try { const v = parseFloat(localStorage.getItem(_TL_S_KEY)); return isFinite(v) ? Math.max(0.6, Math.min(2.2, v)) : 1; } catch (_) { return 1; } };
  // 05.10.2026 (Audit K-1, Marcs Screenshot: Zeitleiste über die ganze Höhe, Karte weg) — die Zeitleiste darf
  // höchstens 60 % der Vorschaufläche belegen. Gemerkt wird der Wunsch, angewendet das, was ins Fenster passt.
  const _TL_ANTEIL_MAX = 0.6;
  let _tlGruppenBereit = false, _tlVorrang = null, _tlPlatzLaeuft = false, _tlPlatzTimer = 0;   // _platzSchaffen (unten)
  // 18.11.2026 — Kamera-Detailspuren selbst aufgeklappt (Klapp-Pfeil am Cluster): dann nie mehr automatisch zu
  let _tlKfSelbst = false, _kleinSetzend = false;
  function _tlSKappen(v) {
    const flaeche = (host.closest(".anim-canvas") || host.parentElement)?.clientHeight || 0;
    if (!flaeche) return v;
    // 08.11.2026 — in feinen Schritten (0,02 statt 0,1): beim Hochziehen pendelte die Leiste an der Grenze um ±18 px
    if (host.getBoundingClientRect().height <= flaeche * _TL_ANTEIL_MAX) return v;
    let lo = 0.6, hi = v;   // Halbierungssuche: größte Spurhöhe, die noch passt
    for (let n = 0; n < 8 && hi - lo > 0.01; n++) {
      const m = (lo + hi) / 2;
      host.style.setProperty("--tl-s", String(Math.round(m * 1000) / 1000));
      if (host.getBoundingClientRect().height > flaeche * _TL_ANTEIL_MAX) hi = m; else lo = m;
    }
    v = lo;
    host.style.setProperty("--tl-s", String(Math.round(v * 1000) / 1000));
    return v;
  }
  function _tlSSetzen(v, merken, ziehen) {
    v = Math.max(0.6, Math.min(2.2, v));
    host.style.setProperty("--tl-s", String(Math.round(v * 100) / 100));
    // 08.11.2026 (Marc: „wenn ich die Timeline höher ziehe, springt sie irgendwann zurück und ist klein“) — beim Ziehen
    // klappte _platzSchaffen Spurgruppen zu, sobald die Leiste über 60 % der Vorschau kam: sie schrumpfte schlagartig. Wer
    // selbst zieht, bekommt jetzt erst die Spurhöhe gekappt (sie bleibt an der Grenze stehen); zugeklappt wird nur noch,
    // wenn es selbst bei der kleinsten Spurhöhe nicht passt.
    if (ziehen) v = _tlSKappen(v);
    _platzSchaffen(null, true);   // Höhe/Fenster geändert: auch wieder aufklappen, was jetzt passt
    v = _tlSKappen(v);
    if (merken) { try { localStorage.setItem(_TL_S_KEY, String(v)); } catch (_) {} }
    try { window.dispatchEvent(new Event("rz-timeline-hoehe")); } catch (_) {}
  }
  _tlSSetzen(_tlS(), false);
  let _tlSResize = 0;
  _win("resize", () => {   // über den Registrar: wird beim Abbau der Zeitleiste wieder entfernt
    clearTimeout(_tlSResize);
    _tlSResize = setTimeout(() => { if (host.isConnected) _tlSSetzen(_tlS(), false); }, 150);
  });
  // ── Breite der Beschriftungsspalte ziehen (08.11.2026, Marc: „der linke Teil der Timeline muss sich breiter ziehen
  //    lassen, damit man lesen kann, was da steht“) ── CSS-Variable --tl-lbl (70–280 px), je Gerät gemerkt
  const _TL_LBL_KEY = "rz-tl-beschriftung";
  const _tlLbl = () => { try { const v = parseFloat(localStorage.getItem(_TL_LBL_KEY)); return isFinite(v) ? Math.max(70, Math.min(280, v)) : 84; } catch (_) { return 84; } };
  function _tlLblSetzen(v, merken) {
    v = Math.round(Math.max(70, Math.min(280, v)));
    host.style.setProperty("--tl-lbl", v + "px");
    if (merken) { try { localStorage.setItem(_TL_LBL_KEY, String(v)); } catch (_) {} }
    _zeichnenPlanen(true);
    try { _ovHoeheMelden(); } catch (_) {}
  }
  host.style.setProperty("--tl-lbl", _tlLbl() + "px");
  (function lblGriff() {
    const g = host.querySelector(".tl-lbl-griff");
    if (!g) return;
    g.addEventListener("mousedown", (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault(); ev.stopPropagation();
      if (ev.detail >= 2) { _tlLblSetzen(84, true); return; }   // Doppelklick: Standard
      const x0 = ev.clientX, w0 = _tlLbl();
      g.classList.add("zieht");
      const bewegen = (e2) => _tlLblSetzen(w0 + (e2.clientX - x0), false);
      const los = (e2) => {
        document.removeEventListener("mousemove", bewegen, true); document.removeEventListener("mouseup", los, true);
        g.classList.remove("zieht");
        _tlLblSetzen(w0 + (e2.clientX - x0), true);
      };
      document.addEventListener("mousemove", bewegen, true);
      document.addEventListener("mouseup", los, true);
    });
  })();
  (function hoeheGriff() {
    const g = host.querySelector(".tl-hoehe-griff");
    if (!g) return;
    g.addEventListener("mousedown", (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault(); ev.stopPropagation();
      if (ev.detail >= 2) { _tlSSetzen(1, true); _zeichnenPlanen(true); return; }   // Doppelklick: Standard
      const y0 = ev.clientY, s0 = _tlS();
      // gegen die Höhe der ganzen Zeitleiste: 100 px ziehen ≈ ein Drittel höher, nicht gleich das Doppelte
      const h0 = Math.max(240, host.getBoundingClientRect().height);
      g.classList.add("zieht");
      const bewegen = (e2) => { _tlSSetzen(s0 * (h0 + (y0 - e2.clientY)) / h0, false, true); };
      const hoch = (e2) => {
        document.removeEventListener("mousemove", bewegen, true); document.removeEventListener("mouseup", hoch, true);
        g.classList.remove("zieht");
        _tlSSetzen(s0 * (h0 + (y0 - e2.clientY)) / h0, true, true);
        _zeichnenPlanen(true);
      };
      document.addEventListener("mousemove", bewegen, true);
      document.addEventListener("mouseup", hoch, true);
    });
  })();

  // ── Nur zeigen, was man braucht (26.10.2026, Marc: „überlege dir was, wie wir die Timeline kleiner kriegen, es soll nur
  //    das angezeigt werden, was man braucht … aber es muss weiterhin alles gehen“) ──
  // Passt die Zeitleiste nicht in ihre 60 % der Vorschaufläche, klappt sie VORÜBERGEHEND zu, was gerade nicht gebraucht
  // wird — erst die Kamera-Detailspuren (der Cluster zeigt alle Marker weiter), dann Ton, Overlays, Schilder. Gemerkt wird
  // davon nichts; die Gruppe, die man zuletzt selbst aufgeklappt hat, bleibt offen. Wird wieder Platz frei (Fenster
  // größer, etwas zugeklappt), gehen die automatisch zugeklappten Teile von selbst wieder auf. Ein Klick klappt alles auf.
  function _tlZuHoch() {
    const flaeche = (host.closest(".anim-canvas") || host.parentElement)?.clientHeight || 0;
    return !!flaeche && host.getBoundingClientRect().height > flaeche * _TL_ANTEIL_MAX + 1;
  }
  function _kfDetailSichtbar() {
    return !host.classList.contains("tl-kf-zu") && !host.classList.contains("tl-kf-autozu")
      && Array.from(host.querySelectorAll('.timeline-lanes .timeline-lane[data-kind="pitch"]')).some(e => e.offsetParent);
  }
  function _kfKlappZeigen() {
    const k = host.querySelector(".timeline-cluster-row .lane-klapp");
    if (k) k.textContent = (host.classList.contains("tl-kf-zu") || host.classList.contains("tl-kf-autozu")) ? "▸" : "▾";
  }
  function _tlKandidaten() {
    const gr = (id, g) => ({ id, offen: () => g.istOffen(), zu: () => g.istAutoZu(), schliessen: () => g.autoZuSetzen(true), oeffnen: () => g.autoZuSetzen(false) });
    return [
      { id: "kf", offen: _kfDetailSichtbar, zu: () => host.classList.contains("tl-kf-autozu"),
        schliessen: () => { host.classList.add("tl-kf-autozu"); _kfKlappZeigen(); }, oeffnen: () => { host.classList.remove("tl-kf-autozu"); _kfKlappZeigen(); } },
      gr("#tl-ton", _tonGruppe), gr("#tl-ov", _ovGruppe), gr("#tl-sg", _sgGruppe),   // id = g.box (Vorrang aus umschalten)
    ];
  }
  // 27.10.2026 (Klicktest: Schilder-Gruppe mit 52 Zeilen aufgeklappt → die Zeitleiste deckte die ganze Vorschau zu) — passt es
  // nach dem Zuklappen immer noch nicht, rollt die höchste offene Gruppe in sich (Kopfzeile bleibt stehen, Mausrad/Touchpad)
  const _TL_ROLL_BOXEN = ["#tl-sg", "#tl-ov", "#tl-ton"];
  function _tlRollenAus() {
    _TL_ROLL_BOXEN.forEach(sel => { const b = host.querySelector(sel); if (b && b.classList.contains("tl-rollt")) { b.classList.remove("tl-rollt"); b.style.maxHeight = ""; } });
  }
  // 18.11.2026 — reicht eine Gruppe nicht, rollen nacheinander auch die nächsthöheren (statt Gruppen zuzuklappen)
  function _tlRollen() {
    const flaeche = (host.closest(".anim-canvas") || host.parentElement)?.clientHeight || 0;
    for (let runde = 0; runde < _TL_ROLL_BOXEN.length && _tlZuHoch(); runde++) {
      const zuviel = host.getBoundingClientRect().height - flaeche * _TL_ANTEIL_MAX;
      const b = _TL_ROLL_BOXEN.map(sel => host.querySelector(sel)).filter(x => x && x.offsetParent && !x.classList.contains("tl-rollt"))
        .sort((x, y) => y.getBoundingClientRect().height - x.getBoundingClientRect().height)[0];
      const h = b ? b.getBoundingClientRect().height : 0;
      if (!b || h < 90 || !(zuviel > 0)) return;
      b.style.maxHeight = Math.max(72, Math.floor(h - zuviel)) + "px";
      b.classList.add("tl-rollt");
    }
  }
  function _platzSchaffen(vorrang, wiederAuf) {
    if (!_tlGruppenBereit || _tlPlatzLaeuft || !host.isConnected) return;
    _tlPlatzLaeuft = true;
    try {
      if (vorrang) _tlVorrang = vorrang;
      _tlRollenAus();
      const K = _tlKandidaten(), kf = K[0];
      // 18.11.2026 (Marc: „unten die Keyframes aufgeklappt, und dann ist oben das Schild zugegangen“ … „nix zuklappen was
      // selbst aufgeklappt“) — Schilder, Einblendungen und Ton klappt die Zeitleiste NIE mehr von selbst zu; was früher
      // automatisch zu war, geht wieder auf. Passt es nicht, rollen die höchsten Gruppen in sich (_tlRollen).
      for (const k of K.slice(1)) if (k.zu()) k.oeffnen();
      // Die Kamera-Detailspuren (der Cluster zeigt alle Marker) dürfen aus Platzgründen zu — außer man hat sie selbst geöffnet.
      // Wieder aufklappen nur bei Anlass (nicht bei jeder Spur-Aktualisierung, 26.10.2026: das bremste die App)
      if (kf.zu() && (wiederAuf || vorrang || _tlKfSelbst)) { kf.oeffnen(); if (_tlZuHoch() && !_tlKfSelbst) kf.schliessen(); }
      if (_tlZuHoch() && !_tlKfSelbst && kf.offen()) kf.schliessen();
      _tlRollen();
    } catch (e) { console.warn("[zeitleiste] Platz:", e); }
    finally { _tlPlatzLaeuft = false; }
    _ovHoeheMelden();
  }
  /** Nach jeder Änderung an den Spuren (Gruppen auf/zu, neue Zeilen): gesammelt einmal zuklappen, was nicht passt, und die
   *  Spurhöhe kappen. Gemeldet („rz-timeline-hoehe“, Karte passt sich an) nur, wenn sich die Höhe wirklich geändert hat. */
  function _platzPlanen() {
    if (_tlPlatzLaeuft) return;
    clearTimeout(_tlPlatzTimer);
    _tlPlatzTimer = setTimeout(() => {
      if (!host.isConnected) return;
      const h0 = Math.round(host.getBoundingClientRect().height);
      _platzSchaffen();
      _tlSKappen(parseFloat(host.style.getPropertyValue("--tl-s")) || _tlS());
      if (Math.round(host.getBoundingClientRect().height) !== h0) { try { window.dispatchEvent(new Event("rz-timeline-hoehe")); } catch (_) {} }
    }, 60);
  }

  // ── DOM-Refs + State ──────────────────────────────────────────────────────
  const trackEl     = host.querySelector("#tl-track");
  // v0.9.1: pro Lane eigenes markers-Element
  const laneMarkersEl = {};
  for (const L of LANES) {
    laneMarkersEl[L.kind] = host.querySelector(`#tl-lane-${L.kind}`);
  }
  // v0.9.4: Cluster-Row über den Lanes — ein Marker pro Anker
  const clusterMarkersEl = host.querySelector("#tl-cluster-markers");
  const scrubberEl  = host.querySelector("#tl-scrubber");
  const statusEl    = host.querySelector("#tl-status");
  const btnSnap     = host.querySelector("#tl-btn-snap");
  const btnPlay     = host.querySelector("#tl-btn-play");
  const btnClear    = host.querySelector("#tl-btn-clear");
  const btnFahrtNeu = host.querySelector("#tl-btn-fahrt-neu");   // 18.10.2026

  // v0.9.125 — Easing-Glyphs + Label (Mini-Picker auf Cluster-Verbindungslinie).
  function _easingLabel(kind) {
    if (kind === "ease_in")     return tlT("animator.timeline.easing.ease_in",     "Sanft starten");
    if (kind === "ease_out")    return tlT("animator.timeline.easing.ease_out",    "Sanft enden");
    if (kind === "ease_in_out") return tlT("animator.timeline.easing.ease_in_out", "Sanft in & aus");
    if (kind === "sprung")      return tlT("animator.timeline.easing.sprung", "Sprung (harter Schnitt)");
    return tlT("animator.timeline.easing.linear", "Linear");
  }
  function _easingGlyph(kind, size) {
    // v0.9.126 — Icons im iMovie/FCP-Stil: zwei Endpunkt-Marker (Kreise)
    // plus verbindende Kurve/Linie. Marc-Spec aus Screenshot 2026-05-29.
    // pointer-events:none auf SVG damit der Button-Click den ganzen Bereich
    // einfängt (sonst klickt man auf den Path und der closest()-Lookup
    // ist zwar OK, aber Hit-Test mit 1.8px Stroke ist unzuverlässig).
    const s = size || 24;
    const stroke = 1.6;
    const dotR = 1.8;
    // Endpunkte: links unten (2,18) und rechts oben (18,2) — konsistent für
    // alle Kurven, damit man die Form sofort vergleichen kann.
    const dots = `<circle cx="3" cy="17" r="${dotR}" fill="currentColor"/><circle cx="17" cy="3" r="${dotR}" fill="currentColor"/>`;
    let path;
    if (kind === "ease_in") {
      // langsamer Anfang, schneller Schluss → Linie geht erst flach, dann steil
      path = `<path d="M3,17 Q14,17 17,3" fill="none" stroke="currentColor" stroke-width="${stroke}"/>`;
    } else if (kind === "ease_out") {
      // schneller Anfang, langsamer Schluss → Linie geht erst steil, dann flach
      path = `<path d="M3,17 Q6,3 17,3" fill="none" stroke="currentColor" stroke-width="${stroke}"/>`;
    } else if (kind === "ease_in_out") {
      // S-Kurve: beide Endpunkte mit horizontaler Tangente
      path = `<path d="M3,17 C8,17 12,3 17,3" fill="none" stroke="currentColor" stroke-width="${stroke}"/>`;
    } else if (kind === "sprung") {
      // 07.10.2026 — Treppe: bleibt stehen, springt am Ziel (Pause/Schnitt zwischen Touren)
      path = `<path d="M3,17 L17,17 L17,3" fill="none" stroke="currentColor" stroke-width="${stroke}"/>`;
    } else {
      // linear: gerade Verbindung
      path = `<line x1="3" y1="17" x2="17" y2="3" stroke="currentColor" stroke-width="${stroke}"/>`;
    }
    return `<svg viewBox="0 0 20 20" width="${s}" height="${s}" style="pointer-events:none; display:block;">${path}${dots}</svg>`;
  }
  // v0.9.126 — Easing-Modal (statt floating Picker). Marc-Spec: zentrales
  // Modal mit Backdrop, große Icons im iMovie-Stil, Klick außerhalb schließt.
  let _easingModalEl = null;
  function _closeEasingModal() {
    if (_easingModalEl) { _easingModalEl.remove(); _easingModalEl = null; }
  }
  function _openEasingModal(targetAnchor, currentEasing, currentSmooth) {
    _closeEasingModal();
    const backdrop = document.createElement("div");
    backdrop.className = "timeline-easing-modal-backdrop";
    const modal = document.createElement("div");
    modal.className = "timeline-easing-modal";
    modal.innerHTML = `
      <div class="easing-modal-title">${tlT("animator.timeline.easing.title", "Übergang zum nächsten Keyframe")}</div>
      <div class="easing-modal-grid"></div>
      <label class="easing-modal-smooth" title="${tlT("animator.timeline.smooth.tip", "Glättet in diesem Abschnitt das Auf und Ab der Kamera über dem Gelände. Das Häkchen „Ruhige Kamera“ in der Seitenleiste gilt für das ganze Video.")}">
        <input type="checkbox" class="easing-modal-smooth-cb" ${currentSmooth ? "checked" : ""}>
        <span>🎥 ${tlT("animator.timeline.smooth.label", "Ruhige Kamera in diesem Abschnitt")}</span>
      </label>
      <div class="easing-modal-footer">
        <button type="button" class="easing-modal-cancel">${tlT("animator.timeline.easing.cancel", "Abbrechen")}</button>
      </div>
    `;
    // 22.08.2026 — Ruhige Kamera je Abschnitt (Marc: „da einstellen, wo man
    // den Übergang einstellt"). Wirkt sofort, das Modal bleibt offen.
    const smoothCb = modal.querySelector(".easing-modal-smooth-cb");
    smoothCb.addEventListener("change", () => {
      if (cb.onSmoothChange) cb.onSmoothChange(targetAnchor, !!smoothCb.checked);
    });
    const grid = modal.querySelector(".easing-modal-grid");
    const opts = ["linear", "ease_in", "ease_out", "ease_in_out", "sprung"];
    for (const o of opts) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "easing-modal-opt easing-" + o + (o === currentEasing ? " is-current" : "");
      btn.innerHTML = `<div class="easing-modal-glyph">${_easingGlyph(o, 56)}</div><div class="easing-modal-label">${_easingLabel(o)}</div>`;
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        _closeEasingModal();
        if (cb.onEasingChange) cb.onEasingChange(targetAnchor, o);
      });
      grid.appendChild(btn);
    }
    modal.querySelector(".easing-modal-cancel").addEventListener("click", _closeEasingModal);
    backdrop.appendChild(modal);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) _closeEasingModal();
    });
    document.body.appendChild(backdrop);
    _easingModalEl = backdrop;
    // ESC-Key schließt
    const esc = (e) => {
      if (e.key === "Escape") { _closeEasingModal(); document.removeEventListener("keydown", esc); }
    };
    document.addEventListener("keydown", esc);
  }
  // v0.9.127 — Click-Handler ist jetzt DIREKT pro Symbol-Button (in refresh()
  // gesetzt), kein host-Delegated-Listener mehr. Robuster gegen Z-Index-Konflikte.

  // v0.9.125 — Timeline-Zoom (Marc-Wunsch: präzise arbeiten bei vielen KFs).
  // _viewZoom: 1 = ganzer Track sichtbar, 2 = halber, 4 = viertel, …
  // _viewOffset: Anchor-Wert am LINKEN Rand (0..1-_viewWindow).
  // Helper: _anchorToPct(a) → Prozent im sichtbaren Track
  //         _pctToAnchor(p) → Anchor-Wert (0..1) zurück (für Click→Anchor)
  let _viewZoom = 1;
  let _viewOffset = 0;
  const TL_ZOOM_MIN = 1;
  const TL_ZOOM_MAX = 16;
  function _viewWindow() { return 1 / _viewZoom; }
  function _anchorToPct(a) {
    return ((a - _viewOffset) * _viewZoom * 100).toFixed(2);
  }
  // ⚠️ ZWEI GRÖSSEN, DIE MAN NICHT VERWECHSELN DARF (v0.9.511):
  //   • Track-Anker  0..1 über die GESAMTE Strecke — so sind Keyframes,
  //     Trim-Griffe, Schilder und Foto-Pins gespeichert.
  //   • Leisten-Position 0..1 über die GESAMTE ZEIT (Intro + Anim + Hold).
  // Die Anim-Region der Leiste läuft von ti bis tf; nur dort bewegt sich der
  // Track. `setTrimVisual` rechnete das schon immer so — Keyframes wurden
  // dagegen mit ihrem rohen Anker als Leisten-Position gezeichnet. Ohne Intro
  // und ohne Hold sind beide Größen gleich, deshalb fiel es nie auf; mit Hold
  // wanderten die Pins nach rechts weg von ihrer Stelle im Track.
  // ⚠️ Bewusst OHNE Klemmen auf 0..1 (Fehler-Bericht ein Beta-Tester, 16.08.2026:
  // „Früher konnte ich hier einen Keyframe setzen, in dieser letzten Version
  // schaffe ich das nicht.")
  //
  // Ein Keyframe DARF vor dem Track-Anfang liegen: Das ist der Anlauf im Intro,
  // mit dem die Kamera schon in Bewegung ist, wenn der Track beginnt — und
  // hinter dem Ende ebenso, für den Nachschwenk im Hold. Der Renderer rechnet
  // dort ohnehin mit Ankern außerhalb 0..1 (`_kamera_anker` in
  // core/animator.py). Mit dem Klemmen landete im Intro jeder Klick bei 0, der
  // Keyframe sprang an den Track-Anfang, und es sah aus, als ginge es nicht.
  function _trackToBar(a) {
    const tf = _trackFraction || 1.0, ti = _introFraction || 0.0;
    return ti + a * Math.max(0.0001, tf - ti);
  }
  function _barToTrack(p) {
    const tf = _trackFraction || 1.0, ti = _introFraction || 0.0;
    return (p - ti) / Math.max(0.0001, tf - ti);
  }
  function _clampViewOffset(off) {
    return Math.max(0, Math.min(1 - _viewWindow(), off));
  }
  // 17.10.2026 (Beta-Tester: „Wenn ich … die Darstellung vergrößere (x2, x4, ..) passiert es, dass beim Ansehen der
  // Vorschau man plötzlich irgendwo hinsieht“) — bei Zeitleisten-Zoom lagen die Keyframe-Knöpfe AUSSERHALB des sichtbaren
  // Fensters trotzdem im Bild: die Keyframe-Zeile ist `overflow: visible` (Übergangs-Reiter darüber), links vom Fenster
  // saßen sie über „Cluster“/Spur-Namen bzw. am Rand der Seitenleiste. Ein Klick dort mit dem kleinsten Zittern griff den
  // Keyframe und zog ihn an den Fensterrand — die Kamera blickte danach an dieser Stelle woanders hin (Welt-Anflug-
  // Keyframe: Sternenhimmel). Was außerhalb des Fensters liegt, wird jetzt weder gezeigt noch angefasst.
  function _ausserSicht(pct) {
    if (_viewZoom <= 1) return false;
    const p = parseFloat(pct);
    return !(p >= -0.01 && p <= 100.01);
  }
  /** 17.10.2026 — die Prozent-Marken unter der Keyframe-Zeile zeigen das sichtbare Fenster (vorher bei jedem Zoom 0–100 %). */
  function _ticksZeichnen() {
    host.querySelectorAll(".timeline-tick").forEach((el, k, alle) => {
      const p = (_viewOffset + (k / Math.max(1, alle.length - 1)) * _viewWindow()) * 100;
      el.textContent = (_viewZoom > 1 ? String(Math.round(p * 10) / 10) : String(Math.round(p))) + "%";
    });
  }
  let _scrubAnchor = 0;
  // v0.9.3: Per-Event-Selection. _selectedEvent = {kind, anchor} oder null.
  // Frühere _selectedIdx (Cluster-Index) ist weg.
  let _selectedEvent = null;
  let _dragging = null;  // { type: "scrubber" | "marker", kind, anchor, moved }
  let _enabled = true;
  let _isPlaying = false;
  // v0.9.41 — Trim-Range (0..1 über Gesamt-Track). Default = ganzer Track.
  let _trimStart = 0.0;
  let _trimEnd   = 1.0;
  // 19.12.2026 (Marc: „wenn ich den Teil, den ich zeigen will, einfach in den Hold verlegen könnte“) — Start-Fähnchen im
  // Halt: das Video beginnt dort (Strecke schon ganz gezeichnet, nur noch die Kamerabewegung). Anteil 0..0,95 des
  // sichtbaren Halt-Bereichs (vom End-Fähnchen bis zum rechten Rand), null = aus.
  let _videoAbHalt = null;
  // … und das End-Fähnchen ebenso (Marc, 19.12.2026: „das Anfangsfähnchen kann ich ziehen, das Endfähnchen aber
  // nicht“): im Halt = das Video endet dort. Anteil des sichtbaren Halts, null = Video läuft bis zum Ende des Halts.
  let _videoBisHalt = null;
  const TRIM_MIN_SPAN = 0.02;  // Minimum 2 % zwischen Start- und End-Handle

  // Status-Label-Provider (Animator setzt das via opts.getPositionLabel).
  // Default-Fallback: nur Prozent zeigen.
  // v0.9.512 — Während des Wert-Ziehens zeigt die Zeile den laufenden Wert
  // an, sonst die Scrubber-Position. Ohne das zieht man blind.
  let _statusHint = null;
  // ── Tempo-Spur (08.09.2026, Marc) ────────────────────────────────────────
  // Zwei Sorten Einträge, beide an der STRECKE verankert wie Keyframes:
  //   { art:"halt",  bei, sek, kamera }              — die Strecke steht still
  //   { art:"tempo", von, bis, faktor }              — Abschnitt gegen die Grundraffung
  // Die Spur zeichnet und bedient; gerechnet wird in core/tempo.py, gespeichert
  // im Projekt. Änderungen gehen über `onTempoChange` zurück an den Animator.
  let _tempo = [];              // die Einträge
  let _tempoHalte = [];         // aus der Kurve: Lage der Halte in Videosekunden
  let _tempoKurve = null;       // { dauer_s, anteile[] } — Videozeit ↔ Strecke
  let _tempoZieh = null;        // laufende Geste
  let _tempoLetzterDruck = null;  // { i, t } — für die eigene Doppelklick-Erkennung
  let _tempoHinweis = null;     // gesetzt = Spur gesperrt, Text steht darin
  // 09.09.2026 (Marc: „bei Multitrack sollte man sehen, welcher Track an welcher
  // Stelle in der Timeline läuft"): Die Etappen mit Name, Farbe und ihrer Lage
  // auf der Leiste. Die Grund-Kacheln der Tempo-Spur SIND die Etappen — sie
  // tragen deshalb deren Namen statt „1,0×".
  let _tempoEtappen = [];       // [{ name, farbe, von, bis }] in Leisten-Anteilen
  // ── Gruppen-Zeilen (Phase 3 — 09.09.2026) ─────────────────────
  // Ab zwei Gruppen IST die Tempo-Spur die erste Zeile der Gruppen: jede Kachel
  // eine Gruppe (Name, Faktor, Sekunden), die Lücke zwischen zwei Inhalten der
  // Übergang, davor und dahinter die Halte. Gruppen, deren Inhalte sich
  // überlappen, bekommen eigene Zeilen darunter (`data-kind="gruppe"`).
  // Bedienung: Kachel ziehen = in der Zeit verschieben, Ränder = Länge (Faktor),
  // Doppelklick/Rechtsklick = öffnen, Kachel nach oben/unten ziehen = Stapel.
  let _gruppenZeilen = [];      // [[{id, name, farbe, von, bis, vonS, sek, faktor, n, inKette, kamera, ueber_stil, fest}]]
  let _gruppenZieh = null;
  let _gruppenLetzterDruck = null;
  let _gruppenGesamtS = 0;      // Länge des ganzen Videos — vom Animator mitgegeben, damit Pixel ↔ Sekunden stimmen

  // ── Ein Zeichen-Durchlauf je Bild (14.09.2026) ───────────────────────────
  // Eine Reise mit 15 Etappen baute die Leiste bei JEDEM Tastendruck in
  // anim-dur viermal neu auf: setTrackFraction → refresh() (alle Spuren),
  // setEtappen, setGruppen und noch ein refresh() aus setTimelineEvents. Jeder
  // Aufruf leerte die Spuren (innerHTML = "") und maß sie danach neu
  // (getBoundingClientRect) — ein erzwungenes Layout pro Spur pro Aufruf.
  // Seither merken sich die Setter nur den Zustand und melden EINEN Durchlauf
  // an; gezeichnet wird zum nächsten Bild (requestAnimationFrame; Notnagel
  // setTimeout, falls kein Bild kommt — verdecktes Fenster). Die Getter
  // (getTrackFraction, getGruppen, getTempo) antworten sofort aus dem Zustand;
  // wer die fertige Leiste im DOM braucht, ruft `flush()`. Gesten (Ziehen,
  // Scrubber, Griffe) zeichnen weiter sofort — sie müssen unter der Maus bleiben.
  let _zeichnungOffen = null;   // { voll, raf, timer } — der angemeldete Durchlauf
  /** Einen Durchlauf anmelden: voll = alle Spuren (refresh), sonst nur die Tempo-Spur. */
  let _zuletztGezeichnet = 0;
  function _zeichnenPlanen(voll) {
    if (_zeichnungOffen) { if (voll) _zeichnungOffen.voll = true; return; }
    const z = { voll: !!voll, raf: 0, timer: 0 };
    _zeichnungOffen = z;
    const lauf = () => { if (_zeichnungOffen === z) { _zuletztGezeichnet = performance.now(); _zeichnenJetzt(); } };
    // 21.10.2026 (Suite: „3 Durchläufe“ je Tastendruck) — zwei späte Antworten (Tempo-Kurve, Bahn) kamen 19 ms
    // auseinander und zeichneten je einmal. Kurz nach einem Durchlauf wartet die nächste Anmeldung 100 ms, damit
    // eine gleich folgende Antwort noch mitgenommen wird; sonst wie bisher zum nächsten Bild.
    if (performance.now() - _zuletztGezeichnet < 300) { z.timer = setTimeout(lauf, 100); return; }
    try { z.raf = (typeof requestAnimationFrame === "function") ? requestAnimationFrame(lauf) : 0; }
    catch (_) { z.raf = 0; }
    z.timer = setTimeout(lauf, 40);
  }
  /** Den angemeldeten Durchlauf sofort ausführen (= flush); ohne Anmeldung passiert nichts. */
  function _zeichnenJetzt() {
    const z = _zeichnungOffen;
    if (!z) return;
    _zeichnungVerwerfen();
    if (z.voll) refresh();
    else { const el = laneMarkersEl["tempo"]; if (el) _tempoZeichnen(el); }
  }
  /** Die Anmeldung zurücknehmen — wer ohnehin gerade alles zeichnet, braucht sie nicht mehr. */
  function _zeichnungVerwerfen() {
    const z = _zeichnungOffen;
    if (!z) return;
    _zeichnungOffen = null;
    try { if (z.raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(z.raf); } catch (_) {}
    clearTimeout(z.timer);
  }

  function setGruppen(zeilen, gesamtS) {
    _ovGeometrieMelden();
    _gruppenZeilen = Array.isArray(zeilen) ? zeilen.map(z => (z || []).slice()) : [];
    _gruppenGesamtS = (+gesamtS > 0) ? +gesamtS : 0;
    _gruppenZeilenSicherstellen();
    _zeichnenPlanen(false);
  }
  /** So viele Zusatz-Zeilen anlegen, wie der Plan braucht (Zeile 0 ist die Tempo-Spur). */
  function _gruppenZeilenSicherstellen() {
    const tempoLane = host.querySelector('.timeline-lane[data-kind="tempo"]');
    const lanes = tempoLane && tempoLane.parentElement;   // #tl-touren: Gruppen-Zeilen stehen direkt darunter
    if (!lanes || !tempoLane) return;
    const soll = Math.max(0, _gruppenZeilen.length - 1);
    const da = Array.from(lanes.querySelectorAll('.timeline-lane[data-kind="gruppe"]'));
    for (let i = da.length; i < soll; i++) {
      const lane = document.createElement("div");
      lane.className = "timeline-lane";
      lane.dataset.kind = "gruppe";
      lane.dataset.zeile = String(i + 1);
      lane.style.setProperty("--lane-color", "#7fb8ff");
      lane.innerHTML = `<div class="lane-label" title="${tlT("animator.lane.gruppe_tip", "Parallel: diese Gruppen laufen gleichzeitig mit der Zeile darüber. Ziehen verschiebt, die Ränder ändern die Länge, Doppelklick öffnet.")}"><span class="lane-klapp" role="button" title="${tlT("animator.lane.klapp_tip", "Spur klein- oder aufklappen")}">▾</span><span class="lane-icon">∥</span><span class="lane-name">${tlT("animator.lane.gruppe", "parallel")}</span></div>
        <div class="lane-track"><div class="lane-axis"></div><div class="lane-markers" id="tl-lane-gruppe-${i + 1}"></div></div>`;
      // hinter der letzten Gruppen-Zeile bzw. hinter der Tempo-Spur
      const vorher = lanes.querySelectorAll('.timeline-lane[data-kind="gruppe"]');
      const anker = vorher.length ? vorher[vorher.length - 1] : tempoLane;
      anker.insertAdjacentElement("afterend", lane);
      _kleinAnwenden(lane);
      _gruppenBinden(lane.querySelector(".lane-track"), i + 1);
    }
    const jetzt = Array.from(lanes.querySelectorAll('.timeline-lane[data-kind="gruppe"]'));
    for (let i = soll; i < jetzt.length; i++) jetzt[i].remove();
    tempoLane.classList.toggle("ist-gruppen", _gruppenZeilen.length > 0);
    const name = tempoLane.querySelector(".lane-name"), icon = tempoLane.querySelector(".lane-icon");
    if (name) name.textContent = _gruppenZeilen.length ? tlT("animator.lane.gruppen", "Touren & Übergänge") : tlT("animator.lane.tempo", "Tempo");
    if (icon) icon.textContent = _gruppenZeilen.length ? "🎥" : "⏱";
    const label = tempoLane.querySelector(".lane-label");
    if (label) label.title = _gruppenZeilen.length
      ? tlT("animator.lane.gruppen_tip", "Jede Kachel ist eine Gruppe von Touren; die Kamera folgt der obersten, die gerade läuft. Ziehen verschiebt eine Gruppe in der Zeit, die Ränder ändern ihre Länge, Doppelklick öffnet sie, nach oben oder unten ziehen ordnet den Stapel.")
      : tlT("animator.lane.tempo_tip", "Tempo: hier anhalten oder einen Abschnitt langsamer laufen lassen. Ziehen legt einen Abschnitt an, Doppelklick auf freie Fläche einen Halt, Doppelklick auf einen Eintrag öffnet ihn, Rechtsklick zeigt das Menü.");
  }
  /** Sekunden des ganzen Videos je Leisten-Anteil — und umgekehrt. */
  function _gruppenSekJeAnteil() {
    if (_gruppenGesamtS > 0) return _gruppenGesamtS;
    const ges = _tempoGesamtS();
    return ges > 0 ? ges : 0;
  }
  /** Eine Zeile zeichnen: Halte und Übergänge als Bänder, Inhalte als Kacheln. */
  function _gruppenZeileZeichnen(el, zeile, breiteBekannt) {
    const gruppen = (_gruppenZeilen[zeile] || []).slice().sort((a, b) => a.von - b.von);
    const ti = _introFraction || 0.0, tf = _trackFraction || 1.0;
    // Die Breite kommt vom Durchlauf (einmal gemessen, alle Zeilen sind gleich
    // breit) — nur wer allein gerufen wird, misst selbst.
    const breitePx = breiteBekannt > 0 ? breiteBekannt : (el.getBoundingClientRect().width || 1000);
    const ges = _gruppenSekJeAnteil();
    const zahl = (v) => (Math.round(v * 10) / 10).toLocaleString((window.rzSprachCode ? window.rzSprachCode() : undefined), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const band = (von, bis, art, titel, stil, gid) => {
      if (bis - von < 0.0005) return;
      const b = document.createElement("div");
      b.className = "tl-gruppe-band tl-gruppe-" + art + (gid ? " ist-anfassbar" : "");
      if (gid) { b.dataset.id = gid; b.dataset.art = art; }
      b.style.left = _anchorToPct(von) + "%";
      b.style.width = Math.max(0.3, _anchorToPct(bis) - _anchorToPct(von)) + "%";
      const sek = ges > 0 ? (bis - von) * ges : 0;
      b.title = titel + (sek > 0 ? ` · ${zahl(sek)} s` : "");
      const wPx = (bis - von) * _viewZoom * breitePx;
      const glyph = art === "ueber" ? (stil === "luftlinie" ? "↗" : stil === "schnitt" ? "✂" : stil === "pause" ? "⏸" : "✈") : "⏸";
      // 07.10.2026 (Kamera-Grundlage Schritt 3) — breite Übergänge sagen, was sie sind: „✈ Kinoflug 3,0 s“
      const artName = art !== "ueber" ? "" : stil === "luftlinie" ? tlT("animator.tours.ueber_luft", "Luftlinie")
        : stil === "schnitt" ? tlT("animator.tours.ueber_schnitt", "Schnitt") : stil === "pause" ? tlT("animator.tours.ueber_pause", "Pause")
        : tlT("animator.tours.ueber_kino", "Kinoflug");
      const sekTxt = sek > 0 ? `${zahl(sek)} s` : "";
      const text = wPx >= 110 && artName ? artName + (sekTxt ? " " + sekTxt : "") : (wPx >= 48 ? sekTxt : "");
      b.innerHTML = wPx >= 14 ? `<span class="tl-gruppe-glyph">${glyph}</span>` + (text ? `<span class="tl-gruppe-sek">${_esc(text)}</span>` : "") : "";
      el.appendChild(b);
    };
    let pos = ti;
    gruppen.forEach((g, i) => {
      // 09.09.2026 (Marc: „Pausen kann man nicht länger/kürzer ziehen? … auf die
      // Verbindungspausen klicken und wählen: Flug, Luftlinie, Schnitt"): der
      // Halt vor der ersten Gruppe und jeder Übergang sind anfassbar — ziehen
      // ändert die Dauer, ein Klick auf den Übergang öffnet die Wahl des Stils.
      if (i === 0) band(pos, g.von, "halt", tlT("animator.gruppe.halt_vor", "Halt vor dem Inhalt") + " · " + tlT("animator.gruppe.band_tip", "Ziehen: Dauer"), null, g.id);
      else band(pos, g.von, "ueber", tlT("animator.gruppe.uebergang", "Übergang") + " · " + tlT("animator.gruppe.ueber_tip", "Ziehen: Dauer · Klick: Flug, Luftlinie oder Schnitt"), g.ueber_stil, g.id);
      const k = document.createElement("button");
      k.type = "button";
      k.className = "tl-gruppe" + (g.kamera ? " ist-kamera" : "") + (g.fest ? " ist-fest" : "") + (g.n > 1 ? " hat-mitglieder" : "") + (g.ganz ? " ist-ganz" : "");
      k.dataset.id = g.id;
      k.draggable = false;
      k.style.left = _anchorToPct(g.von) + "%";
      k.style.width = Math.max(0.4, _anchorToPct(g.bis) - _anchorToPct(g.von)) + "%";
      if (g.farbe) { k.style.borderLeftColor = g.farbe; k.style.setProperty("--tl-gruppe-farbe", g.farbe); }
      const wPx = (g.bis - g.von) * _viewZoom * breitePx;
      const fTxt = zahl(+g.faktor || 1) + "×";
      const sTxt = g.sek > 0 ? zahl(g.sek) + " s" : "";
      k.title = `${g.name || g.id}` + (g.n > 1 ? ` · ${g.n} ${tlT("animator.gruppe.touren", "Touren")}` : "")
        + (g.ganz ? ` · ${tlT("animator.gruppe.ganz", "Ganz zeigen")} · ${sTxt}` : ` · ${fTxt} · ${sTxt}`)
        + (g.kamera ? " · " + tlT("animator.gruppe.kamera", "die Kamera folgt dieser Gruppe") : "")
        + "\n" + (g.ganz ? tlT("animator.gruppe.ganz_tip", "Ziehen: verschieben · Ränder: wie lange sie zu sehen ist · weiße Punkte: Ein-/Ausblendung · Doppelklick: öffnen")
                          : tlT("animator.gruppe.tip", "Ziehen: in der Zeit verschieben · Ränder: Länge · Doppelklick: öffnen"));
      const name = wPx >= 44 ? `<span class="tl-gruppe-name">${(g.n > 1 ? "👥 " : "")}${_esc(g.name || g.id)}</span>` : "";
      const zahlen = wPx >= 96 ? `<span class="tl-gruppe-zahlen">${fTxt}${sTxt ? " · " + sTxt : ""}</span>`
        : (wPx >= 60 && Math.abs((+g.faktor || 1) - 1) > 1e-9 ? `<span class="tl-gruppe-zahlen">${fTxt}</span>` : "");
      // 28.09.2026 §72 — „Ganz zeigen": Schrägen + Griffe für Ein-/Ausblendung (wie die Overlay-Balken)
      let blend = "";
      if (g.ganz) {
        const len = Math.max(1e-9, +g.sek || 0);
        const ein = (g.ein && g.ein !== "none") ? Math.max(0, Math.min(1, (+g.einS || 0) / len)) * 100 : 0;
        const aus = (g.aus && g.aus !== "none" && !g.bisEnde) ? Math.max(0, Math.min(1, (+g.ausS || 0) / len)) * 100 : 0;
        blend = `<span class="tl-ov-rampe tl-ov-ein" style="width:${ein}%"></span><span class="tl-ov-rampe tl-ov-aus" style="width:${aus}%"></span>`
          + (g.ein && g.ein !== "none" ? `<span class="tl-gruppe-blende" data-blende="ein" style="left:${ein}%"></span>` : "")
          + (g.aus && g.aus !== "none" && !g.bisEnde ? `<span class="tl-gruppe-blende" data-blende="aus" style="left:${100 - aus}%"></span>` : "");
      }
      const zahlenGanz = g.ganz && wPx >= 96 ? `<span class="tl-gruppe-zahlen">◼ ${sTxt}</span>` : zahlen;
      k.innerHTML = _gruppeHoeheSvg(g.hoehe) + `${blend}<span class="tl-gruppe-rand" data-rand="l"></span>${name}${g.ganz ? zahlenGanz : zahlen}<span class="tl-gruppe-rand" data-rand="r"></span>`;
      el.appendChild(k);
      pos = g.bis;
    });
    if (pos < tf - 0.0005) band(pos, tf, "halt", tlT("animator.gruppe.halt_nach", "Halt nach dem Inhalt (Auffüllen bis zum Ende)"));
  }
  function _esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  /** 02.10.2026 — kleines Höhenprofil der Tour als Hintergrund ihrer Kachel (Werte von links nach rechts). */
  function _gruppeHoeheSvg(w) {
    if (!Array.isArray(w) || w.length < 2) return "";
    let lo = Infinity, hi = -Infinity;
    for (const x of w) { if (x < lo) lo = x; if (x > hi) hi = x; }
    const r = Math.max(10, hi - lo), n = w.length;
    const p = w.map((x, i) => (i / (n - 1) * 100).toFixed(2) + "," + (100 - (8 + (x - lo) / r * 80)).toFixed(2)).join(" ");
    return `<svg class="tl-hoehe tl-gruppe-hoehe" viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="0,100 ${p} 100,100"></polygon>`
      + `<polyline points="${p}" vector-effect="non-scaling-stroke"></polyline></svg>`;
  }
  function _gruppenAlleZeichnen(breiteBekannt) {
    // Einmal messen, BEVOR eine Zeile geleert wird: nach dem Leeren wäre das
    // Layout schmutzig und jede Zeile erzwänge ihr eigenes (14.09.2026).
    const tempoEl = laneMarkersEl["tempo"];
    const breitePx = breiteBekannt > 0 ? breiteBekannt
      : ((tempoEl && tempoEl.getBoundingClientRect().width) || 1000);
    _gruppenZeilen.forEach((_z, i) => {
      const el = i === 0 ? tempoEl : host.querySelector(`#tl-lane-gruppe-${i}`);
      if (!el) return;
      el.innerHTML = "";
      _gruppenZeileZeichnen(el, i, breitePx);
    });
  }
  /** Was Hoch/Runter für DIESE Kachel heißt: +1 = in die Reihe (sie liegt
   *  parallel), −1 = aus der Reihe (sie liegt in der Reihe und es gibt noch
   *  andere), 0 = kein Zeilenwechsel möglich → Kamera-Reihenfolge. */
  /** Alle Zeilen der Gruppen als Elemente: [Tempo-Spur, Gruppen-Zeile 1, …]. */
  function _gruppenZeilenElemente() {
    const raus = [];
    const t = host.querySelector('.timeline-lane[data-kind="tempo"]'); if (t) raus.push(t);
    host.querySelectorAll('.timeline-lane[data-kind="gruppe"]').forEach(z => raus.push(z));
    return raus;
  }
  /** In welcher Zeile eine Gruppe gerade liegt. */
  function _gruppenZeileVon(id) {
    for (let z = 0; z < _gruppenZeilen.length; z++) if (_gruppenZeilen[z].some(g => g.id === id)) return z;
    return 0;
  }
  /** Wohin ein senkrechter Zug führt: { ziel: 0|k|"eigen", el } oder null (keine Änderung).
   *  Über einer Zeile → diese Zeile; über der obersten oder unter der untersten
   *  hinaus → eigene Spur (Marc, 09.09.2026). */
  function _gruppenZielSpur(id, clientY) {
    const zeilen = _gruppenZeilenElemente();
    if (!zeilen.length) return null;
    const eigene = _gruppenZeileVon(id);
    const rects = zeilen.map(z => z.getBoundingClientRect());
    const rand = 10;
    if (clientY < rects[0].top - rand) return { ziel: "eigen", el: null, oben: true };
    if (clientY > rects[rects.length - 1].bottom + rand) return { ziel: "eigen", el: null, oben: false };
    for (let z = 0; z < rects.length; z++) {
      if (clientY >= rects[z].top && clientY <= rects[z].bottom) {
        if (z === eigene) return null;
        return { ziel: z, el: zeilen[z] };
      }
    }
    return null;
  }
  function _gruppenZielMarkieren(el) {
    host.querySelectorAll(".timeline-lane.ist-ziel").forEach(x => { if (x !== el) x.classList.remove("ist-ziel"); });
    if (el) el.classList.add("ist-ziel");
  }
  function _gruppeVonId(id) {
    for (const z of _gruppenZeilen) for (const g of z) if (g.id === id) return g;
    return null;
  }
  /** Bedienung einer Gruppen-Zeile (die Tempo-Spur bindet dasselbe in `_tempoBinden`). */
  function _gruppenBinden(lane, zeile) {
    if (!lane) return;
    lane.addEventListener("mousedown", (ev) => _gruppenMausDruck(ev, lane, zeile));
    lane.addEventListener("contextmenu", (ev) => {
      const ub = ev.target.closest(".tl-gruppe-ueber.ist-anfassbar");
      if (ub) { ev.preventDefault(); _gruppenUebergangMenue(ev, ub.dataset.id, _gruppeVonId(ub.dataset.id)); return; }
      const k = ev.target.closest(".tl-gruppe");
      if (!k) return;
      ev.preventDefault();
      _gruppenMenue(ev, k.dataset.id);
    });
  }
  /** 28.09.2026 §72 — Ein-/Ausblende-Griff einer „Ganz zeigen"-Kachel ziehen (Sekunden). */
  function _gruppenBlendeDruck(ev, lane, k, g, art) {
    const mk = lane.querySelector(".lane-markers") || lane;
    const spurPx = mk.getBoundingClientRect().width || 1;
    const ges = _gruppenSekJeAnteil();
    const sekJePx = ges > 0 ? ges / spurPx / _viewZoom : 0;
    const s0 = art === "ein" ? (+g.einS || 0) : (+g.ausS || 0);
    const len = Math.max(0.1, +g.sek || 0);
    let neu = s0, bewegt = false;
    const bewegen = (e2) => {
      const dx = e2.clientX - ev.clientX;
      if (Math.abs(dx) > 2) bewegt = true;
      neu = Math.max(0, Math.min(len, s0 + (art === "ein" ? dx : -dx) * sekJePx));
      const gr = k.querySelector(`.tl-gruppe-blende[data-blende="${art}"]`);
      const ra = k.querySelector(art === "ein" ? ".tl-ov-ein" : ".tl-ov-aus");
      const pct = neu / len * 100;
      if (ra) ra.style.width = pct + "%";
      if (gr) gr.style.left = (art === "ein" ? pct : 100 - pct) + "%";
      setStatusHint((art === "ein" ? tlT("animator.gruppe.einblenden", "Einblenden") : tlT("animator.gruppe.ausblenden", "Ausblenden")) + ` ${neu.toFixed(1)} s`);
    };
    const hoch = () => {
      document.removeEventListener("mousemove", bewegen, true);
      document.removeEventListener("mouseup", hoch, true);
      setStatusHint(null);
      if (bewegt) { try { (cb.onGruppeBlende || (() => {}))(g.id, art, Math.round(neu * 100) / 100); } catch (e) { console.warn("onGruppeBlende:", e); } }
      _gruppenAlleZeichnen();
    };
    document.addEventListener("mousemove", bewegen, true);
    document.addEventListener("mouseup", hoch, true);
    return true;
  }

  function _gruppenMenue(ev, id) {
    const g = _gruppeVonId(id);
    const eintraege = [
      { text: tlT("animator.tempo.menu_oeffnen", "Öffnen …"),
        tun: () => { try { (cb.onGruppeOeffnen || (() => {}))(id); } catch (e) { console.warn("onGruppeOeffnen:", e); } } },
    ];
    if (g && (g.fest || _gruppenZeileVon(id) > 0)) eintraege.push({ text: tlT("animator.gruppe.zeile_rein", "In die Reihe (läuft nach der vorigen Gruppe)"),
      tun: () => { try { (cb.onGruppenZeile || (() => {}))(id, 0); } catch (e) { console.warn("onGruppenZeile:", e); } } });
    if (g) eintraege.push({ text: tlT("animator.gruppe.zeile_eigen", "Eigene Spur (bleibt an ihrer Zeit)"),
      tun: () => { try { (cb.onGruppenZeile || (() => {}))(id, "eigen"); } catch (e) { console.warn("onGruppenZeile:", e); } } });
    if (g && !g.kamera) eintraege.push({ text: tlT("animator.gruppe.menu_kamera", "Kamera folgt dieser Gruppe (nach oben)"),
      tun: () => { try { (cb.onGruppenStapel || (() => {}))(id, 99); } catch (e) { console.warn("onGruppenStapel:", e); } } });
    // 28.09.2026 §72 — Darstellung umschalten (die Haupt-Tour zeichnet immer)
    if (g && !g.haupt) eintraege.push({ text: g.ganz ? "▶ " + tlT("animator.gruppe.menu_animiert", "Animiert (Linie zeichnet)") : "◼ " + tlT("animator.gruppe.menu_ganz", "Ganz zeigen (ganze Runde auf einmal)"),
      tun: () => { try { (cb.onGruppeModus || (() => {}))(id, g.ganz ? "animiert" : "ganz"); } catch (e) { console.warn("onGruppeModus:", e); } } });
    _menueZeigen(ev, eintraege);
  }
  /** Ein Band (Halt vor der ersten Gruppe, Übergang) ziehen = Dauer ändern;
   *  ein Klick ohne Ziehen auf einen Übergang = Stil wählen (09.09.2026). */
  function _gruppenBandDruck(ev, lane, b) {
    const id = b.dataset.id, art = b.dataset.art;
    const g = _gruppeVonId(id); if (!g) return false;
    ev.preventDefault();
    const mk = lane.querySelector(".lane-markers") || lane;
    const spurPx = mk.getBoundingClientRect().width || 1;
    const ges = _gruppenSekJeAnteil();
    const sekJePx = ges > 0 ? ges / spurPx / _viewZoom : 0;
    const breite0 = parseFloat(b.style.width) || 0;
    const sek0 = ges > 0 ? breite0 / 100 * ges : 0;
    let bewegt = false;
    const bewegen = (e2) => {
      const dx = e2.clientX - ev.clientX;
      if (Math.abs(dx) > 2) bewegt = true;
      if (!bewegt) return;
      const neu = Math.max(0, sek0 + dx * sekJePx);
      b.style.width = Math.max(0.3, breite0 + dx / spurPx * 100) + "%";
      setStatusHint((art === "ueber" ? tlT("animator.gruppe.uebergang", "Übergang") : tlT("animator.tempo.halt", "Halt")) + ` ${neu.toFixed(1)} s`);
    };
    const hoch = (e2) => {
      document.removeEventListener("mousemove", bewegen, true);
      document.removeEventListener("mouseup", hoch, true);
      setStatusHint(null);
      if (bewegt) {
        const neu = Math.max(0, Math.round((sek0 + (e2.clientX - ev.clientX) * sekJePx) * 10) / 10);
        try {
          if (art === "ueber") (cb.onGruppeUebergang || (() => {}))(id, { ueber_s: neu });
          else (cb.onGruppeVorlauf || (() => {}))(id, neu);
        } catch (e) { console.warn("Band-Geste:", e); }
        _gruppenAlleZeichnen();
        return;
      }
      if (art === "ueber") _gruppenUebergangMenue(e2, id, g);
      else _gruppenAlleZeichnen();
    };
    document.addEventListener("mousemove", bewegen, true);
    document.addEventListener("mouseup", hoch, true);
    return true;
  }
  function _gruppenUebergangMenue(ev, id, g) {
    const stil = (g && g.ueber_stil) || "kino";
    const eintrag = (wert, text) => ({ text: (stil === wert ? "✓ " : "\u2003") + text,
      tun: () => { try { (cb.onGruppeUebergang || (() => {}))(id, { stil: wert }); } catch (e) { console.warn("onGruppeUebergang:", e); } } });
    _menueZeigen(ev, [
      eintrag("kino", "✈ " + tlT("animator.tours.ueber_kino", "Kinoflug")),
      eintrag("luftlinie", "↗ " + tlT("animator.tours.ueber_luft", "Luftlinie")),
      eintrag("pause", "⏸ " + tlT("animator.tours.ueber_pause", "Pause")),
      eintrag("schnitt", "✂ " + tlT("animator.tours.ueber_schnitt", "Schnitt")),
    ]);
  }
  function _gruppenMausDruck(ev, lane, zeile) {
    const b = ev.target.closest(".tl-gruppe-band.ist-anfassbar");
    if (b && ev.button === 0) return _gruppenBandDruck(ev, lane, b);
    const k = ev.target.closest(".tl-gruppe");
    if (!k || ev.button !== 0) return false;
    const rand = ev.target.closest(".tl-gruppe-rand");
    const id = k.dataset.id;
    const g = _gruppeVonId(id);
    if (!g) return false;
    ev.preventDefault();
    const blGriff = ev.target.closest(".tl-gruppe-blende");
    if (blGriff) return _gruppenBlendeDruck(ev, lane, k, g, blGriff.dataset.blende);
    // Doppelklick selbst erkennen — die Zeile wird nach jedem Loslassen neu
    // gezeichnet, ein natives dblclick kommt nie an (dieselbe Falle wie in der
    // Tempo-Spur, 08.09.2026 gemessen).
    // 07.10.2026 — Zeitpunkt des KLICKS (ev.timeStamp), nicht der Verarbeitung: stellt der erste Klick die Kamera um
    // (Reise: Sicht der Tour), ist die Seite kurz beschäftigt, und Date.now() maß 450 ms statt der echten 150 ms.
    const jetzt = (ev && ev.timeStamp) || performance.now();
    if (_gruppenLetzterDruck && _gruppenLetzterDruck.id === id && jetzt - _gruppenLetzterDruck.t < 350) {
      _gruppenLetzterDruck = null;
      try { (cb.onGruppeOeffnen || (() => {}))(id); } catch (e) { console.warn("onGruppeOeffnen:", e); }
      return true;
    }
    _gruppenLetzterDruck = { id, t: jetzt };
    // Die Kacheln liegen in Prozent des Marker-Behälters — daran rechnet sich
    // ein Pixel in Sekunden um (nicht an der Spur, die ist breiter).
    const mk = lane.querySelector(".lane-markers") || lane;
    const spurPx = mk.getBoundingClientRect().width || 1;
    const ges = _gruppenSekJeAnteil();
    const sekJePx = ges > 0 ? ges / spurPx / _viewZoom : 0;
    const laneH = lane.getBoundingClientRect().height || 30;
    _gruppenZieh = { id, art: rand ? "laenge" : "zeit", seite: rand ? rand.dataset.rand : null,
                     x0: ev.clientX, y0: ev.clientY, vonS0: +g.vonS || 0, sek0: +g.sek || 0,
                     el: k, links0: parseFloat(k.style.left) || 0, breite0: parseFloat(k.style.width) || 0,
                     bewegt: false, stapel: 0 };
    const bewegen = (e2) => {
      const z = _gruppenZieh; if (!z) return;
      const dx = e2.clientX - z.x0, dy = e2.clientY - z.y0;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) z.bewegt = true;
      const dS = sekJePx > 0 ? dx * sekJePx : 0;
      const dPct = dx / spurPx * 100;
      if (z.art === "zeit") {
        // Senkrecht gezogen: die Ziel-Spur (Marc, 09.09.2026: „hoch, runter,
        // über einer Spur bleiben → der Track rutscht in diese Spur; weiter
        // hoch oder runter → eigene Spur"). Die Kachel bleibt stehen, die
        // Ziel-Zeile hebt sich ab.
        const ziel = (Math.abs(dy) > Math.max(12, laneH * 0.45)) ? _gruppenZielSpur(z.id, e2.clientY) : null;
        z.ziel = ziel ? ziel.ziel : null;
        z.stapel = ziel ? (dy < 0 ? 1 : -1) : 0;
        _gruppenZielMarkieren(ziel ? ziel.el : null);
        if (ziel) {
          z.el.style.left = z.links0 + "%";
          z.el.classList.toggle("zieht-hoch", dy < 0);
          z.el.classList.toggle("zieht-runter", dy > 0);
          setStatusHint(ziel.ziel === 0 ? tlT("animator.gruppe.zeile_rein", "In die Reihe (läuft nach der vorigen Gruppe)")
                      : ziel.ziel === "eigen" ? tlT("animator.gruppe.zeile_eigen", "Eigene Spur (bleibt an ihrer Zeit)")
                      : tlT("animator.gruppe.zeile_spur", "In Spur {n}").replace("{n}", ziel.ziel + 1));
        } else {
          z.el.classList.remove("zieht-hoch", "zieht-runter");
          const neuS = Math.max(0, z.vonS0 + dS);
          z.el.style.left = Math.max(0, z.links0 + dPct) + "%";
          setStatusHint(`${tlT("animator.gruppe.ab", "ab")} ${neuS.toFixed(1)} s`);
        }
      } else {
        const neu = Math.max(0.3, z.seite === "l" ? z.sek0 - dS : z.sek0 + dS);
        if (z.seite === "l") {
          z.el.style.left = (z.links0 + dPct) + "%";
          z.el.style.width = Math.max(0.4, z.breite0 - dPct) + "%";
        } else {
          z.el.style.width = Math.max(0.4, z.breite0 + dPct) + "%";
        }
        setStatusHint(`${neu.toFixed(1)} s`);
      }
    };
    const hoch = (e2) => {
      document.removeEventListener("mousemove", bewegen, true);
      document.removeEventListener("mouseup", hoch, true);
      const z = _gruppenZieh; _gruppenZieh = null;
      setStatusHint(null);
      _gruppenZielMarkieren(null);
      if (!z || !z.bewegt) { _gruppenAlleZeichnen(); return; }
      const dx = e2.clientX - z.x0;
      const dS = sekJePx > 0 ? dx * sekJePx : 0;
      try {
        if (z.art === "zeit" && z.stapel) {
          if (z.ziel != null) (cb.onGruppenZeile || (() => {}))(z.id, z.ziel);
        }
        else if (z.art === "zeit") (cb.onGruppeZiehen || (() => {}))(z.id, Math.max(0, z.vonS0 + dS), z.seite);
        else {
          const neu = Math.max(0.3, z.seite === "l" ? z.sek0 - dS : z.sek0 + dS);
          (cb.onGruppeLaenge || (() => {}))(z.id, neu, z.seite);
        }
      } catch (e) { console.warn("Gruppen-Geste:", e); }
      _gruppenAlleZeichnen();
    };
    document.addEventListener("mousemove", bewegen, true);
    document.addEventListener("mouseup", hoch, true);
    return true;
  }

  // ── Balken-Spuren: Overlays (24.09.2026) und Schilder (28.09.2026) ─────────────────────────────
  // 24.09.2026 (Marc: „die Stats-Boxen grafisch in der Timeline … einfach hinziehen, wo sie erscheinen
  // sollen"). 28.09.2026 (Marc: „Schilder muss man sich wie die Overlays auch
  // in der Timeline anzeigen lassen können und ziehen können, wie lange und wo sie zu sehen sind") —
  // derselbe Baustein, zweimal: eine aufklappbare Gruppe mit einer Zeile je Box/Schild. Ein Balken ist
  // die Zeit des Elements; die Schrägen innen sind Ein- und Ausblendung (Overlays: je eigener Griff).
  // Die Leiste rechnet NUR in Leisten-Positionen (0..1 über das ganze Video) — was daraus an Sekunden
  // und Ankern wird, entscheidet das Modul (Rückrufe). Kein Einrasten (Marc). Doppel-/Rechtsklick öffnet.
  // 10.10.2026 (Marc: „Wenn ich irgendwas in der Timeline anklicke und ‚Entfernen‘ drücke, sollte das verschwinden — bei
  // Bildern geht das nicht“) — die zuletzt angeklickte Balken-Auswahl (Overlay, Schild, Ton) kennt die Entfernen-Taste;
  // ein Klick außerhalb der Zeitleiste hebt sie auf. Kamera-Keyframes löscht das Modul selbst (_keyNav).
  let _balkenAktiv = null;
  _win("keydown", (e) => {
    if (!_balkenAktiv || (e.key !== "Delete" && e.key !== "Backspace") || e.metaKey || e.ctrlKey || e.altKey) return;
    const z = e.target;
    if (z && (z.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(z.tagName || ""))) return;
    if (z && z.closest && z.closest("#rz-detail, .sign-editor, .rz-detail")) return;   // 05.11.2026 — Fokus im Editor: nie den Balken löschen
    if (e.defaultPrevented) return;
    if (_balkenAktiv.loeschen()) { e.preventDefault(); e.stopPropagation(); }
  });
  // 05.11.2026 (Beta-Tester, Video: „will den Wert ‚Bleibt sichtbar‘ verändern, dann verliert dieser Bilderbalken seinen
  // Fokus“) — auch ein Klick in den Editor rechts hob die Auswahl auf, der Balken war nicht mehr zu finden. Klicks in die
  // Detail-Spalte bzw. ein Editor-Fenster lassen sie stehen (Entfernen in Eingabefeldern löscht ohnehin keinen Balken).
  _win("mousedown", (e) => {
    const t = e.target;
    if (!_balkenAktiv || (t && host.contains(t))) return;
    if (t && t.closest && t.closest("#rz-detail, .sign-editor, .rz-detail")) return;
    const b = _balkenAktiv; _balkenAktiv = null; b.abwaehlen();
  });
  function _balkenGruppe(g) {
    // g: { box, kopfTitel, kopfTip, farbe, zeilenIcon, blendenGriffe, zeitraumNeu, rc: {neu, offen, oeffnen,
    //      zeitraumNeu, text, vorschau, auswahl, ziehen} }  (rc = Namen der Rückrufe in cb)
    let liste = [];                // [{id, name, farbe, enabled, segmente: [{an, aus, einBis, ausAb, text}]}]
    let offen = false;
    let autoZu = false;   // 26.10.2026 — vorübergehend zugeklappt, weil der Platz nicht reicht (_platzSchaffen), nicht gemerkt
    const istOffen = () => offen && !autoZu;
    let minAnteil = 0.005;
    let letzterDruck = null;
    let auswahl = null;
    let geoRaf = 0;
    const rc = (name) => (g.rc[name] && cb[g.rc[name]]) || null;
    const ruf = (name, ...a) => { const f = rc(name); if (!f) return undefined; try { return f(...a); } catch (e) { console.warn(g.rc[name] + ":", e); } return undefined; };
    const boxEl = () => host.querySelector(g.box);
    const pct = (x) => _anchorToPct(x);
    function geometrieMelden() {
      if (geoRaf || !rc("neu")) return;
      geoRaf = setTimeout(() => { geoRaf = 0; ruf("neu"); }, 0);
    }
    function set(l, opts) {
      liste = Array.isArray(l) ? l.map(o => Object.assign({}, o, {
        segmente: (Array.isArray(o.segmente) ? o.segmente : [o]).map(x => Object.assign({}, x)) })) : [];
      const o = opts || {};
      if (typeof o.offen === "boolean") offen = o.offen;
      if (+o.minAnteil > 0) minAnteil = +o.minAnteil;
      zeilenSicherstellen();
      zeichnen();
    }
    /** 06.10.2026 (Marc: „brauchen die Schilder jeweils eine eigene Spur? … nimmt wahnsinnig viel Platz weg“) — mit
     *  `g.stapeln` teilen sich Einträge, die sich zeitlich nicht überschneiden, eine Zeile (der erste freie Platz von
     *  oben); wer sich überschneidet, kommt in die nächste. Ohne `stapeln`: wie bisher eine Zeile je Eintrag. */
    function reihen() {
      if (!g.stapeln) return liste.map(o => ({ id: o.id, items: [o] }));
      const LUFT = 0.004;   // kleiner Abstand, damit sich Balken nicht berühren
      const sortiert = liste.slice().sort((a, b) => (a.segmente[0]?.an ?? 0) - (b.segmente[0]?.an ?? 0));
      const r = [];
      for (const o of sortiert) {
        const an = Math.min(...o.segmente.map(s => s.an)), aus = Math.max(...o.segmente.map(s => s.aus));
        let z = r.find(x => x.ende + LUFT <= an);
        if (!z) { z = { id: "reihe" + r.length, items: [], ende: -1 }; r.push(z); }
        z.items.push(o); z.ende = Math.max(z.ende, aus);
      }
      return r;
    }
    function zeilenSicherstellen() {
      const lanes = boxEl();
      if (!lanes) return;
      let kopf = lanes.querySelector('.timeline-lane[data-kind="ovkopf"]');
      if (!liste.length) {
        lanes.querySelectorAll('.timeline-lane[data-kind="ovkopf"], .timeline-lane[data-kind="ovbox"]').forEach(x => x.remove());
        _ovHoeheMelden();
        return;
      }
      if (!kopf) {
        kopf = document.createElement("div");
        kopf.className = "timeline-lane";
        kopf.dataset.kind = "ovkopf";
        kopf.style.setProperty("--lane-color", g.farbe);
        kopf.innerHTML = `<div class="lane-label ov-kopf-label" role="button" tabindex="0" title="${_esc(g.kopfTip)}"><span class="lane-icon ov-kopf-pfeil">▸</span><span class="lane-name">${_esc(g.kopfTitel)}</span>${g.kopfKnopf ? `<button type="button" class="ov-kopf-knopf" title="${_esc(g.kopfKnopf.tip)}">${g.kopfKnopf.html}</button>` : ""}</div>
          <div class="lane-track"><div class="lane-markers ov-mini" id="${g.miniId}"></div></div>`;
        lanes.prepend(kopf);
        const umschalten = () => {
          if (offen && autoZu) autoZu = false;   // nur aus Platzgründen zu → Klick holt sie zurück (gemerkt ist sie offen)
          else { offen = !offen; ruf("offen", offen); }
          zeilenSicherstellen(); zeichnen();
          if (istOffen()) _platzSchaffen(g.box);   // diese Gruppe bleibt offen; andere klappen nicht zu, sondern rollen
          else _platzSchaffen(null, true);          // zugeklappt: frei gewordener Platz für automatisch Zugeklapptes
        };
        const lab = kopf.querySelector(".lane-label");
        // 11.10.2026 — optionaler Knopf in der Kopfzeile (Schilder: „An allen Foto-Schildern anhalten“)
        const kk = kopf.querySelector(".ov-kopf-knopf");
        if (kk) kk.addEventListener("click", (e) => { e.stopPropagation(); const an = ruf("knopf"); if (typeof an === "boolean") kk.classList.toggle("an", an); });
        lab.addEventListener("click", umschalten);
        lab.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); umschalten(); } });
        kopf.querySelector(".lane-track").addEventListener("click", () => { if (!istOffen()) umschalten(); });
      }
      kopf.classList.toggle("ist-offen", istOffen());
      kopf.classList.toggle("ist-autozu", offen && autoZu);
      const pf = kopf.querySelector(".ov-kopf-pfeil"); if (pf) pf.textContent = istOffen() ? "▾" : "▸";
      _platzPlanen();
      const da = Array.from(lanes.querySelectorAll('.timeline-lane[data-kind="ovbox"]'));
      const soll = istOffen() ? reihen().map(r => r.id) : [];
      _ovHoeheMelden();
      da.forEach(z => { if (soll.indexOf(z.dataset.id) < 0) z.remove(); });
      let vorher = kopf;
      for (const id of soll) {
        let z = lanes.querySelector(`.timeline-lane[data-kind="ovbox"][data-id="${CSS.escape(id)}"]`);
        if (!z) {
          z = document.createElement("div");
          z.className = "timeline-lane";
          z.dataset.kind = "ovbox";
          z.dataset.id = id;
          z.innerHTML = `<div class="lane-label"><span class="lane-icon">${g.zeilenIcon}</span><span class="lane-name"></span></div>
            <div class="lane-track"><div class="lane-markers"></div></div>`;
          binden(z);
        }
        if (vorher.nextElementSibling !== z) vorher.insertAdjacentElement("afterend", z);
        vorher = z;
      }
    }
    function zeichnen() {
      const lanes = boxEl(); if (!lanes) return;
      const mini = lanes.querySelector(".ov-mini");
      if (mini) {
        mini.innerHTML = "";
        const n = Math.max(1, liste.length);
        // 26.10.2026 (Klicktest: 52 Schilder, zugeklappt) — mindestens 2 px je Eintrag ließen die Striche über 100 px aus der
        // Zeile über Medien, Ton und Cluster laufen. Jetzt in die Zeilenhöhe gestaucht (bei vielen Einträgen überlappen sie).
        // 02.11.2026 — Spielraum aus der echten Zeilenhöhe (15 px): fest 12 px ließen ab vier Einträgen den letzten Strich unten raus
        const platz = Math.max(0, (mini.clientHeight || 15) - 2 - 2 - 1);
        const schritt = n > 1 ? Math.min(4, platz / (n - 1)) : 0;
        liste.forEach((o, i) => {
          for (const sg of o.segmente) {
            const st = document.createElement("div");
            st.className = "ov-strich" + (o.enabled ? "" : " ist-aus");
            st.style.left = pct(sg.an) + "%";
            st.style.width = Math.max(0.3, pct(sg.aus) - pct(sg.an)) + "%";
            st.style.top = (2 + i * schritt).toFixed(1) + "px";
            if (o.farbe) st.style.background = o.farbe;
            mini.appendChild(st);
          }
        });
      }
      if (!istOffen()) return;
      for (const reihe of reihen()) {
        const z = lanes.querySelector(`.timeline-lane[data-kind="ovbox"][data-id="${CSS.escape(reihe.id)}"]`);
        if (!z) continue;
        const namen = reihe.items.map(o => o.name || o.id);
        const nm = z.querySelector(".lane-name"); if (nm) nm.textContent = namen.length > 1 ? namen[0] + " +" + (namen.length - 1) : namen[0];
        const lab = z.querySelector(".lane-label"); if (lab) lab.title = namen.join("\n");
        z.classList.toggle("ist-aus", reihe.items.every(o => !o.enabled));
        z.classList.toggle("ist-auswahl", !!auswahl && reihe.items.some(o => o.id === auswahl.id));
        const mk = z.querySelector(".lane-markers");
        mk.innerHTML = "";
        for (const o of reihe.items) o.segmente.forEach((sg, si) => {
          const b = document.createElement("div");
          const gewaehlt = auswahl && auswahl.id === o.id && auswahl.seg === si;
          b.className = "tl-ovbar" + (o.enabled ? "" : " ist-aus") + (gewaehlt ? " ist-auswahl" : "") + (sg.marke ? " ist-marke" : "");
          b.dataset.id = o.id;
          b.dataset.seg = String(si);
          const l = +pct(sg.an), r = +pct(sg.aus);
          b.style.left = l + "%";
          b.style.width = Math.max(0.4, r - l) + "%";
          if (o.farbe) b.style.setProperty("--ov-farbe", o.farbe);
          const len = Math.max(1e-9, sg.aus - sg.an);
          const ein = Math.max(0, Math.min(1, ((sg.einBis ?? sg.an) - sg.an) / len)) * 100;
          const aus = Math.max(0, Math.min(1, (sg.aus - (sg.ausAb ?? sg.aus)) / len)) * 100;
          b.title = (o.name || o.id) + (sg.text ? " · " + sg.text : "") + "\n" + (o.tip || (g.zeitraumNeu
            ? tlT("animator.ov.bar_tip", "Ziehen: verschieben · Ränder: Anfang/Ende · Schrägen: Ein-/Ausblendung · Doppelklick: öffnen")
              + "\n" + tlT("animator.ov.bar_tip2", "Doppelklick auf eine freie Stelle der Zeile: weiterer Zeitraum · Rechtsklick: öffnen")
            : tlT("animator.sg.bar_tip", "Ziehen: verschieben · Ränder: Anfang/Ende · weiße Punkte: Ein-/Ausblendung · Doppelklick oder Rechtsklick: Schild öffnen")));
          // 02.10.2026 (Marc: „wenn da ein Bild drin ist, soll das Bild klein angezeigt werden … dass man in der
          // Timeline direkt sieht, worum es geht") — Foto (oder Symbol) vorn im Balken
          const bild = o.bild ? `<span class="tl-ov-bild" style="background-image:url('${String(o.bild).replace(/'/g, "%27")}')"></span>`
                     : o.iconSvg ? `<span class="tl-ov-icon">${o.iconSvg}</span>`      // eigenes SVG aus sign_draw.js
                     : (o.symbol ? `<span class="tl-ov-symbol">${_esc(o.symbol)}</span>` : "");
          // 29.10.2026 — Lage des Fotos/Schilds (Strecke oder frei) als kleines Zeichen am Balken
          const lage = o.lageSvg ? `<span class="tl-ov-lage" title="${_esc(o.lageTip || "")}">${o.lageSvg}</span>` : "";
          // 06.10.2026 (Marc: „wann wie was passiert, sieht man in der Timeline nicht … Anflug, Abflug und Foto
          // groß im Balken ziehen“) — Fotostopp: Phasen Pin · Anflug · FOTO GROSS · Abflug · Pin, Griffe an den Grenzen
          if (sg.fs) {
            const f = sg.fs, p = (x) => Math.max(0, Math.min(100, (x - sg.an) / len * 100));
            const teil = (von, bis, kl, inhalt) => `<span class="tl-fs-teil ${kl}" style="left:${p(von)}%;width:${Math.max(0, p(bis) - p(von))}%">${inhalt || ""}</span>`;
            const griffFs = (k, x, tip) => sg.fsGrenzen && sg.fsGrenzen[k] ? `<span class="tl-fs-griff" data-griff="fs-${k}" style="left:${p(x)}%" title="${_esc(tip)}"></span>` : "";
            b.classList.add("ist-fotostopp");
            b.innerHTML = teil(sg.an, f.anflug, "tl-fs-pin") + teil(f.anflug, f.halt, "tl-fs-flug")
              + teil(f.halt, f.grossBis, "tl-fs-gross", bild + lage + `<span class="tl-ov-name">${_esc(sg.text || "")}</span>`)
              + teil(f.grossBis, f.abflugBis, "tl-fs-flug") + teil(f.abflugBis, sg.aus, "tl-fs-pin")
              + griffFs("anflug", f.anflug, tlT("animator.fs.griff_anflug", "Anflug: früher = Kamera fährt länger heran"))
              + griffFs("grossBis", f.grossBis, tlT("animator.fs.griff_gross", "Foto groß: so lange steht das Foto"))
              + griffFs("abflugBis", f.abflugBis, tlT("animator.fs.griff_abflug", "Abflug: so lange fährt die Kamera wieder weg"))
              + (sg.festL ? "" : `<span class="tl-ov-rand" data-griff="l"></span>`)
              // 17.10.2026 — rechter Rand = wann der Foto-Pin nach dem Stopp geht („Bleibt sichtbar“; ganz rechts = bis zum Ende)
              + (sg.festR ? "" : `<span class="tl-ov-rand" data-griff="r"></span>`);
            mk.appendChild(b);
            return;
          }
          b.innerHTML =
            `<span class="tl-ov-rampe tl-ov-ein" style="width:${ein}%"></span>`
            + `<span class="tl-ov-rampe tl-ov-aus" style="width:${aus}%"></span>`
            + bild + lage
            + `<span class="tl-ov-name">${_esc(sg.text || "")}</span>`
            + (g.blendenGriffe && !sg.ohneBlende ? `<span class="tl-ov-griff" data-griff="ein" style="left:${ein}%"></span>`
                               + (sg.ohneAus ? "" : `<span class="tl-ov-griff" data-griff="aus" style="left:${100 - aus}%"></span>`) : "")
            + (sg.festL ? "" : `<span class="tl-ov-rand" data-griff="l"></span>`)
            + (sg.festR ? "" : `<span class="tl-ov-rand" data-griff="r"></span>`);
          mk.appendChild(b);
        });
      }
    }
    function vonId(id) { return liste.find(o => o.id === id) || null; }
    function oeffnen(id) { ruf("oeffnen", id); }
    function binden(zeile) {
      const spur = zeile.querySelector(".lane-track");
      spur.addEventListener("mousedown", (ev) => mausDruck(ev, zeile));
      spur.addEventListener("contextmenu", (ev) => {
        const b = ev.target.closest(".tl-ovbar");
        if (!b || b.classList.contains("ist-aus")) return;
        ev.preventDefault();
        oeffnen(b.dataset.id);
      });
      if (g.zeitraumNeu) {
        spur.addEventListener("dblclick", (ev) => {
          if (ev.target.closest(".tl-ovbar")) return;
          if (zeile.classList.contains("ist-aus")) return;
          const mk = zeile.querySelector(".lane-markers") || spur;
          const r = mk.getBoundingClientRect();
          const x = _viewOffset + ((ev.clientX - r.left) / Math.max(1, r.width)) / _viewZoom;
          ruf("zeitraumNeu", zeile.dataset.id, Math.max(0, Math.min(1, x)));
        });
      }
      const lab = zeile.querySelector(".lane-label");
      lab.addEventListener("dblclick", () => {   // gestapelte Zeile: nur öffnen, wenn sie genau ein Schild trägt
        const r = reihen().find(x => x.id === zeile.dataset.id);
        if (r && r.items.length === 1) oeffnen(r.items[0].id);
      });
    }
    function mausDruck(ev, zeile) {
      const b = ev.target.closest(".tl-ovbar");
      if (!b || ev.button !== 0 || b.classList.contains("ist-aus")) return;
      const id = b.dataset.id;
      const seg = +b.dataset.seg || 0;
      const oBox = vonId(id);
      const o = oBox && oBox.segmente[seg];
      if (!o) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (o.marke) return;   // 02.10.2026 — Marken (Foto-Klicks) folgen ihrem Foto, nicht der Maus
      // Doppelklick selbst erkennen — nach jedem Loslassen wird neu gezeichnet,
      // ein natives dblclick kommt dann nie an (wie bei den Gruppen-Kacheln).
      const jetzt = (ev && ev.timeStamp) || performance.now();   // 07.10.2026 — Zeit des Klicks, nicht der Verarbeitung
      if (letzterDruck && letzterDruck.id === id && letzterDruck.seg === seg && jetzt - letzterDruck.t < 350) {
        letzterDruck = null;
        oeffnen(id);
        return;
      }
      letzterDruck = { id, seg, t: jetzt };
      const griffEl = ev.target.closest("[data-griff]");
      const griff = griffEl ? griffEl.dataset.griff : "schieben";
      const mk = zeile.querySelector(".lane-markers") || zeile;
      const spurPx = (mk.getBoundingClientRect().width || 1) * _viewZoom;
      const a0 = { an: o.an, aus: o.aus, einBis: o.einBis ?? o.an, ausAb: o.ausAb ?? o.aus, fs: o.fs ? Object.assign({}, o.fs) : null };
      let bewegt = false, neu = Object.assign({}, a0);
      const minL = minAnteil;
      const rechnen = (dx) => {
        const d = dx / spurPx;
        const n = Object.assign({}, a0);
        const einB = a0.einBis - a0.an, ausB = a0.aus - a0.ausAb;
        if (griff.startsWith("fs-") && a0.fs && o.fsGrenzen) {   // Fotostopp-Phase: nur diese Grenze, in ihren Schranken
          const k = griff.slice(3), gr = o.fsGrenzen[k];
          if (gr) { n.fs = Object.assign({}, a0.fs); n.fs[k] = Math.max(gr[0], Math.min(gr[1], a0.fs[k] + d)); }
          return n;
        }
        if (griff === "schieben" && a0.aus >= 1 - 1e-6 && a0.an > 1e-6) {
          // 26.10.2026 (Beta-Tester: „In der Balkenzeile können die Positionen der Bilder nicht verändert werden“) — ein
          // Balken, der bis zum Videoende reicht (Foto bleibt als kleines Bild stehen), ließ sich nach rechts gar nicht
          // schieben: die Klemme „Ende ≤ Videoende“ ließ 0 px Weg. Jetzt wandert sein Anfang, das Ende bleibt am Videoende.
          const an = Math.max(0, Math.min(1 - minL, a0.an + d)), dd = an - a0.an;
          n.an = an; n.einBis = Math.min(a0.ausAb, a0.einBis + dd);
        } else if (griff === "schieben") {
          const dd = Math.max(-a0.an, Math.min(1 - a0.aus, d));
          n.an += dd; n.aus += dd; n.einBis += dd; n.ausAb += dd;
        } else if (griff === "l") {
          n.an = Math.max(0, Math.min(a0.aus - minL, a0.an + d));
        } else if (griff === "r") {
          n.aus = Math.min(1, Math.max(a0.an + minL, a0.aus + d));
        } else if (griff === "ein") {
          n.einBis = Math.max(a0.an, Math.min(a0.ausAb, a0.einBis + d));
        } else if (griff === "aus") {
          n.ausAb = Math.min(a0.aus, Math.max(a0.einBis, a0.ausAb + d));
        }
        if (griff === "l" || griff === "r") {
          const len = n.aus - n.an;
          let e = einB, a = ausB;
          if (e + a > len) { const f = len / Math.max(1e-9, e + a); e *= f; a *= f; }
          n.einBis = n.an + e; n.ausAb = n.aus - a;
        }
        return n;
      };
      const bewegen = (e2) => {
        const dx = e2.clientX - ev.clientX;
        if (Math.abs(dx) > 2) bewegt = true;
        if (!bewegt) return;
        neu = rechnen(dx);
        Object.assign(o, neu);
        zeichnen();
        setStatusHint(ruf("text", id, griff, neu, seg) || null);
        ruf("vorschau", id, griff, neu, seg);
      };
      const hoch = () => {
        document.removeEventListener("mousemove", bewegen, true);
        document.removeEventListener("mouseup", hoch, true);
        setStatusHint(null);
        if (!bewegt) {
          auswahl = { id, seg };
          if (_balkenAktiv && _balkenAktiv !== selbst) _balkenAktiv.abwaehlen();
          _balkenAktiv = selbst;
          zeichnen();
          ruf("auswahl", id, seg);
          return;
        }
        ruf("ziehen", id, griff, neu, seg);
      };
      document.addEventListener("mousemove", bewegen, true);
      document.addEventListener("mouseup", hoch, true);
    }
    const selbst = {
      abwaehlen() { if (auswahl) { auswahl = null; zeichnen(); } },
      loeschen() {
        if (!auswahl || !rc("loeschen")) return false;
        const a = auswahl; auswahl = null; _balkenAktiv = null;
        ruf("loeschen", a.id, a.seg);
        zeichnen();
        return true;
      },
    };
    return { set, zeichnen, geometrieMelden, get: () => ({ liste: liste.map(o => Object.assign({}, o)), offen, autoZu }),
             istOffen: () => istOffen() && liste.length > 0, istAutoZu: () => autoZu,
             autoZuSetzen(v) { v = !!v; if (autoZu === v) return false; autoZu = v; zeilenSicherstellen(); zeichnen(); return true; } };
  }

  /** Wo die Trim-Griffe beginnen: unter der Cluster-Zeile, die jetzt unter der
   *  Overlay-Spur sitzt und klein geklappt sein kann (CSS-Variable --tl-trim-top). */
  function _ovHoeheMelden() {
    const box = host.querySelector("#tl-ov"), tr = host.querySelector("#tl-track");
    if (!box || !tr) return;
    requestAnimationFrame(() => {
      try {
        const cl = tr.querySelector(".timeline-cluster-row");
        const unten = (cl && cl.offsetParent) ? cl.offsetTop + cl.offsetHeight + 2 : 30 + (box.offsetHeight || 0);
        tr.style.setProperty("--tl-trim-top", unten + "px");
      } catch (_) {}
    });
  }
  // ── Spuren klein klappen (24.09.2026, Marc: „jede Spur … kleiner klappen, wie die
  //    Overlays") — ▾ in der Beschriftung; gemerkt je Spur-Art im Browser-Speicher. ──
  const _KLEIN_KEY = "rz-tl-klein";
  function _kleinSet() {
    try { return new Set(JSON.parse(localStorage.getItem(_KLEIN_KEY) || "[]")); } catch (_) { return new Set(); }
  }
  function _kleinArt(el) { return el.dataset.kind === "gruppe" ? "gruppe" : el.dataset.kind; }
  function _kleinAnwenden(el) {
    const klein = _kleinSet().has(_kleinArt(el));
    el.classList.toggle("ist-klein", klein);
    const k = el.querySelector(".lane-klapp"); if (k) k.textContent = klein ? "▸" : "▾";
    // 01.10.2026 (Marc: „wenn man den Cluster oben ausblendet, … dass die ganzen Keyframes ausgeblendet
    // werden, also zusammenrutschen") — der Cluster fasst die Kamera-Spuren zusammen (KF_KINDS); zu =
    // die Spuren darunter verschwinden ganz, der schmale Cluster-Streifen zeigt weiter die Marker.
    if (el.classList.contains("timeline-cluster-row")) {
      host.classList.toggle("tl-kf-zu", klein);
      if (_kleinSetzend) _tlKfSelbst = !klein;   // 18.11.2026 — vom Nutzer geklappt (nicht beim Aufbau)
      if (k) k.title = klein ? tlT("animator.lane.cluster_auf", "Kamera-Spuren wieder zeigen")
                             : tlT("animator.lane.cluster_zu", "Kamera-Spuren (Neigung, Drehung, Zoom, Position, Bildlage) einklappen");
    }
  }
  // Umschalten schon beim Drücken: ein echter Mausklick kam in WebKit nicht als
  // „click" an (die Zeitleiste verarbeitet Drücken/Loslassen selbst) — per Skript
  // ging es, mit der Maus nicht (Prüfstand 24.09.2026).
  function _kleinUmschalten(el) {
    const art = _kleinArt(el), set = _kleinSet();
    if (set.has(art)) set.delete(art); else set.add(art);
    try { localStorage.setItem(_KLEIN_KEY, JSON.stringify([...set])); } catch (_) {}
    _kleinSetzend = true;
    try { host.querySelectorAll(".timeline-lane, .timeline-cluster-row").forEach((x) => { if (_kleinArt(x) === art) _kleinAnwenden(x); }); }
    finally { _kleinSetzend = false; }
    _kfKlappZeigen();
    _ovHoeheMelden();
    _platzSchaffen(null, true);
  }
  host.addEventListener("mousedown", (ev) => {
    const k = ev.target.closest && ev.target.closest(".lane-klapp");
    if (!k) return;
    ev.preventDefault(); ev.stopPropagation();
    if (ev.button !== 0) return;
    const el = k.closest(".timeline-lane, .timeline-cluster-row");
    if (el && el.classList.contains("timeline-cluster-row") && host.classList.contains("tl-kf-autozu") && !host.classList.contains("tl-kf-zu")) {
      _tlKfSelbst = true;   // 18.11.2026 — selbst aufgeklappt: bleibt offen
      host.classList.remove("tl-kf-autozu"); _kfKlappZeigen(); _platzSchaffen("kf"); return;   // nur aus Platzgründen zu
    }
    if (el) _kleinUmschalten(el);
  }, true);
  host.addEventListener("click", (ev) => {
    if (ev.target.closest && ev.target.closest(".lane-klapp")) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);
  // Höhe der Leiste ändert sich (Keyframe-Editor an/aus, Spuren klein) → Trim-Griffe neu ansetzen.
  try { new ResizeObserver(() => _ovHoeheMelden()).observe(host.querySelector("#tl-track")); } catch (_) {}
  host.querySelectorAll(".timeline-lane, .timeline-cluster-row").forEach(_kleinAnwenden);
  _ovHoeheMelden();
  const _ovGruppe = _balkenGruppe({
    box: "#tl-ov", miniId: "tl-ov-mini", farbe: "#e8a0ff", zeilenIcon: "▭", blendenGriffe: true, zeitraumNeu: true,
    kopfTitel: tlT("animator.lane.overlays", "Overlays"),
    kopfTip: tlT("animator.lane.overlays_tip", "Wann die Stats-Boxen zu sehen sind. Aufklappen, dann Balken ziehen: verschieben, Ränder ändern Anfang und Ende, die Schrägen innen sind Ein- und Ausblendung. Doppelklick oder Rechtsklick öffnet die Box."),
    rc: { neu: "onOverlayNeu", offen: "onOverlaysOffen", oeffnen: "onOverlayOeffnen", zeitraumNeu: "onOverlayZeitraumNeu",
          text: "onOverlayText", vorschau: "onOverlayVorschau", auswahl: "onOverlayAuswahl", ziehen: "onOverlayZiehen",
          loeschen: "onOverlayLoeschen" },
  });
  const _sgGruppe = _balkenGruppe({
    box: "#tl-sg", miniId: "tl-sg-mini", farbe: "#ff8a5c", zeilenIcon: "🚩", blendenGriffe: true, zeitraumNeu: false, stapeln: true,   // 29.09.2026 — Blenden wie bei den Overlays
    kopfTitel: tlT("animator.lane.schilder", "Schilder"),
    kopfTip: tlT("animator.lane.schilder_tip", "Wann die Schilder zu sehen sind. Aufklappen, dann Balken ziehen: verschieben ändert den Zeitpunkt, die Ränder ändern Vorlauf und „Bleibt sichtbar“. Doppelklick oder Rechtsklick öffnet das Schild."),
    kopfKnopf: { html: "⏸", tip: tlT("animator.lane.schilder_halt", "An allen Foto-Schildern anhalten — noch ein Klick: an keinem") },
    rc: { neu: "onSchildNeu", offen: "onSchilderOffen", oeffnen: "onSchildOeffnen", knopf: "onSchilderHaltAlle",
          text: "onSchildText", vorschau: "onSchildVorschau", auswahl: "onSchildAuswahl", ziehen: "onSchildZiehen",
          loeschen: "onSchildLoeschen" },
  });
  // 02.10.2026 (Marc: „wir bräuchten also eine Audiospur") — Ton: Musik (Schrägen = Ein-/Ausblenden, ziehbar),
  // Foto-Klicks, Ton der Videoclips. Gleicher Baustein; Zeilen ohne Ränder (Musik läuft über das ganze Video).
  const _tonGruppe = _balkenGruppe({
    box: "#tl-ton", miniId: "tl-ton-mini", farbe: "#5ccfa0", zeilenIcon: "♪", blendenGriffe: true, zeitraumNeu: false,
    kopfTitel: tlT("animator.lane.ton", "Ton"),
    kopfTip: tlT("animator.lane.ton_tip", "Musik, Klick bei jedem Foto und der Ton der Videoclips. Aufklappen: die Schrägen der Musik ziehen ändert Ein- und Ausblenden. Doppelklick öffnet die Einstellungen."),
    rc: { neu: "onTonNeu", offen: "onTonOffen", oeffnen: "onTonOeffnen", text: "onTonText", vorschau: "onTonVorschau",
          auswahl: "onTonAuswahl", ziehen: "onTonZiehen" },
  });
  _tlGruppenBereit = true;
  function setOverlays(liste, opts) { _ovGruppe.set(liste, opts); }
  function setSchilder(liste, opts) { _sgGruppe.set(liste, opts); }
  function setTon(liste, opts) { _tonGruppe.set(liste, opts); }
  function _ovGeometrieMelden() { _ovGruppe.geometrieMelden(); _sgGruppe.geometrieMelden(); _tonGruppe.geometrieMelden(); }
  function _ovZeichnen() { _ovGruppe.zeichnen(); _sgGruppe.zeichnen(); _tonGruppe.zeichnen(); _medienZeichnen(); }

  // ── Medien der Tour (06.10.2026) ───────────────────────────────────────────────────────────────────
  // Fotos/Videos im Zeitraum der Tour als feine Striche an ihrer Stelle (Leisten-Position wie die Schilder; das Modul
  // rechnet sie aus). Darüberfahren zeigt das Bild groß (cb.onMedienBild → Promise<url>), Klick macht ein Schild
  // daraus (cb.onMedienKlick). Was schon Schild ist, steht in der Schilder-Spur und hier nur als Punkt.
  let _medien = [];
  function setMedien(liste) {
    _medien = Array.isArray(liste) ? liste.filter(m => m && isFinite(+m.pos)) : [];
    _medienVerbergen();
    const box = host.querySelector("#tl-medien"); if (!box) return;
    box.hidden = !_medien.length;
    if (_medien.length && !box.firstChild) {
      box.innerHTML = `<div class="timeline-lane" data-kind="medien"><div class="lane-label" title="${_esc(tlT("animator.lane.medien_tip", "Fotos und Videos aus deinen Medien, aufgenommen während der Tour. Darüberfahren zeigt das Bild, ein Klick macht ein Schild daraus."))}"><span class="lane-klapp" role="button" title="${_esc(tlT("animator.lane.klapp_tip", "Spur klein- oder aufklappen"))}">▾</span><span class="lane-icon">📷</span><span class="lane-name">${_esc(tlT("animator.lane.medien", "Medien"))}</span></div>
        <div class="lane-track"><div class="lane-markers tl-medien-striche"></div></div></div>`;
      // 08.11.2026 (Marc: „Medien muss man auch klein klappen können, wie den Rest auch“) — ▾ wie bei jeder Spur, gemerkt
      try { _kleinAnwenden(box.querySelector(".timeline-lane")); } catch (e) { console.warn("[zeitleiste] Medien klein:", e); }
      const st = box.querySelector(".tl-medien-striche");
      st.addEventListener("click", (e) => {
        const m = e.target.closest("[data-mi]"); if (!m) return;
        e.stopPropagation();
        _medienVerbergen();   // 06.10.2026 — nach dem Klick (wird Schild) nicht über der Vorschau stehen lassen
        const it = _medien[+m.dataset.mi]; if (it && cb.onMedienKlick) { try { cb.onMedienKlick(it); } catch (err) { console.warn("onMedienKlick:", err); } }
      });
      st.addEventListener("pointerover", (e) => { const m = e.target.closest("[data-mi]"); if (m) _medienZeigen(m); });
      st.addEventListener("pointerout", (e) => { const m = e.target.closest("[data-mi]"); if (m && !m.contains(e.relatedTarget)) _medienVerbergen(); });
    }
    _medienZeichnen();
    _ovHoeheMelden();
  }
  function _medienZeichnen() {
    const st = host.querySelector("#tl-medien .tl-medien-striche"); if (!st) return;
    // vorhandene Striche weiterverwenden (nur Lage/Klasse ändern): sonst wechselt das Element unter der Maus bei jedem
    // Neuzeichnen, und Darüberfahren/Klicken flackert
    while (st.children.length > _medien.length) st.lastElementChild.remove();
    while (st.children.length < _medien.length) { const e = document.createElement("span"); st.appendChild(e); }
    _medien.forEach((m, i) => {
      const e = st.children[i], x = +_anchorToPct(m.pos);
      const kl = "tl-medium" + (m.schild ? " ist-schild" : "") + (m.art === "video" ? " ist-video" : "");
      if (e.className !== kl) e.className = kl;
      if (e.dataset.mi !== String(i)) e.dataset.mi = String(i);
      const sicht = x >= -1 && x <= 101;
      if (e.hidden === sicht) e.hidden = !sicht;
      const l = x + "%"; if (e.style.left !== l) e.style.left = l;
    });
  }
  let _medienPop = null, _medienPopFuer = -1;
  function _medienZeigen(el) {
    const i = +el.dataset.mi, it = _medien[i]; if (!it) return;
    if (!_medienPop) { _medienPop = document.createElement("div"); _medienPop.className = "tl-medien-pop"; document.body.appendChild(_medienPop); }
    _medienPopFuer = i;
    const r = el.getBoundingClientRect();
    _medienPop.style.left = Math.round(Math.min(window.innerWidth - 230, Math.max(8, r.left - 110))) + "px";
    _medienPop.style.top = Math.round(Math.max(8, r.top - 178)) + "px";
    _medienPop.innerHTML = `<div class="tl-medien-pop-bild">${it.thumb ? `<img src="${_esc(it.thumb)}" alt="">` : "⌛"}</div><div class="tl-medien-pop-text">${_esc(it.text || "")}${it.schild ? "" : `<br><span>${_esc(tlT("animator.lane.medien_klick", "Klick: als Schild"))}</span>`}</div>`;
    _medienPop.hidden = false;
    if (!it.thumb && cb.onMedienBild) {
      Promise.resolve(cb.onMedienBild(it)).then(url => {
        if (!url) return; it.thumb = url;
        if (_medienPopFuer === i && _medienPop && !_medienPop.hidden) { const b = _medienPop.querySelector(".tl-medien-pop-bild"); if (b) b.innerHTML = `<img src="${_esc(url)}" alt="">`; }
      }).catch(() => {});
    }
  }
  function _medienVerbergen() { _medienPopFuer = -1; if (_medienPop) _medienPop.hidden = true; }

  function setEtappen(liste) {
    _tempoEtappen = Array.isArray(liste) ? liste.slice() : [];
    _zeichnenPlanen(false);
  }
  /** Welche Etappe an dieser Stelle der Leiste läuft. */
  function _etappeBei(pos) {
    for (const e of _tempoEtappen) {
      if (pos >= e.von - 1e-6 && pos <= e.bis + 1e-6) return e;
    }
    return null;
  }

  function setTempo(liste, halte, kurve, hinweis) {
    _tempo = Array.isArray(liste) ? liste.slice() : [];
    _tempoHalte = Array.isArray(halte) ? halte.slice() : [];
    // Ein Hinweis sperrt die Spur: eine Reise bringt ihren eigenen Zeitplan mit,
    // eigene Halte hätten dort keine Wirkung — dann lieber gar nicht erst
    // anlegen lassen und sagen warum (Marc, 08.09.2026).
    _tempoHinweis = (typeof hinweis === "string" && hinweis) ? hinweis : null;
    // ⚠️ Auch OHNE Tabelle merken: bei einer Etappenfolge verteilt die Kurve
    // nichts (die Bahn ist schon gleichmäßig in Videozeit), die Sekunden für
    // die Beschriftung braucht die Spur trotzdem.
    _tempoKurve = kurve
      ? { dauer_s: +kurve.dauer_s || 0,
          anteile: (Array.isArray(kurve.anteile) && kurve.anteile.length > 1) ? kurve.anteile : null }
      : null;
    _zeichnenPlanen(false);
  }

  /* ── Videozeit statt Streckenanteil (08.09.2026) ────────────────────────
   * Die Leiste zeigt VIDEOZEIT. Ein Halt kostet Videozeit, ohne dass die
   * Strecke weiterläuft — als Punkt gezeichnet ist er deshalb eine Lüge:
   * ein Anlauf von 5 s in einem 22-s-Video ist knapp ein Viertel der Leiste.
   * `anteile` ist die Kurve aus core/tempo.py (Bild → Streckenanteil), also
   * genau die Umrechnung, die auch die Vorschau und der Render benutzen.
   * `_videoAusStrecke` ist ihre Umkehrung; auf einem Halt (Plateau) liefert
   * sie den ANFANG des Plateaus, `_videoAusStreckeEnde` das Ende. */
  function _videoAusStrecke(a, endeVomPlateau) {
    const m = _tempoKurve && _tempoKurve.anteile;
    if (!m || m.length < 2) return Math.max(0, Math.min(1, a));
    const n1 = m.length - 1;
    a = Math.max(0, Math.min(1, a));
    let lo = 0, hi = n1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (m[mid] < a) lo = mid + 1; else hi = mid; }
    if (endeVomPlateau) { while (lo < n1 && m[lo + 1] <= a + 1e-9) lo++; return lo / n1; }
    if (lo === 0) return 0;
    const y0 = m[lo - 1], y1 = m[lo];
    const f = (y1 - y0) > 1e-9 ? (a - y0) / (y1 - y0) : 0;
    return Math.max(0, Math.min(1, (lo - 1 + f) / n1));
  }
  /** Umgekehrt: Anteil der Anim-Phase → Streckenanteil. */
  function _streckeAusVideo(v) {
    const m = _tempoKurve && _tempoKurve.anteile;
    if (!m || m.length < 2) return v;
    const n1 = m.length - 1;
    const x = Math.max(0, Math.min(1, v)) * n1;
    const i = Math.min(n1 - 1, Math.floor(x));
    return m[i] + (m[i + 1] - m[i]) * (x - i);
  }
  /** Die Leistenstelle eines Halts: er belegt ab_s..bis_s der Anim-Phase. */
  function _haltSpanne(e) {
    const ti = _introFraction || 0.0, tf = _trackFraction || 1.0;
    if (e.gesperrt && e.rolle === "anlauf") return [0, ti];
    if (e.gesperrt && e.rolle === "nachlauf") return [tf, 1];
    const d = (_tempoKurve && _tempoKurve.dauer_s) || 0;
    const bei = Math.max(0, Math.min(1, +e.bei || 0));
    let v0 = null, v1 = null;
    if (d > 0) {
      // Der passende Halt aus der Kurve — gesucht über seine Stelle.
      let best = null, ab = 1e9;
      for (const h of _tempoHalte) {
        const dd = Math.abs((+h.bei || 0) - bei);
        if (dd < ab) { ab = dd; best = h; }
      }
      if (best && ab < 0.01 && best.ab_s != null && best.bis_s != null) {
        v0 = best.ab_s / d; v1 = best.bis_s / d;
      }
    }
    if (v0 == null) {                       // z. B. Etappen-Übergänge: nicht in der Kurve
      v0 = _videoAusStrecke(bei, false);
      v1 = v0 + (d > 0 ? (+e.sek || 0) / d : 0.01);
    }
    return [ti + Math.max(0, Math.min(1, v0)) * (tf - ti),
            ti + Math.max(0, Math.min(1, v1)) * (tf - ti)];
  }
  function _tempoMelden() {
    try { (cb.onTempoChange || (() => {}))(_tempo.slice()); } catch (e) { console.warn("onTempoChange:", e); }
    const el = laneMarkersEl["tempo"];
    if (el) _tempoZeichnen(el);
  }
  function _tempoSortiert() {
    return _tempo.slice().sort((a, b) => (a.art === "halt" ? a.bei : a.von) - (b.art === "halt" ? b.bei : b.von));
  }
  /** Grenzen, in die ein Abschnitt hineinpasst — Überlappen ist verboten. */
  function _tempoGrenzen(idx) {
    let links = 0, rechts = 1;
    _tempo.forEach((e, i) => {
      if (i === idx || e.art !== "tempo") return;
      if (e.bis <= (_tempo[idx].von ?? 0) + 1e-9) links = Math.max(links, e.bis);
      if (e.von >= (_tempo[idx].bis ?? 1) - 1e-9) rechts = Math.min(rechts, e.von);
    });
    return [links, rechts];
  }

  /** Wie lang das ganze Video ist — aus der Kurve und der Lage der Anim-Phase.
   *  Ohne Kurve bleibt es 0 und die Kacheln zeigen nur ihren Faktor. */
  function _tempoGesamtS() {
    const d = (_tempoKurve && _tempoKurve.dauer_s) || 0;
    const ti = _introFraction || 0.0, tf = _trackFraction || 1.0;
    const spanne = tf - ti;
    return (d > 0 && spanne > 0.001) ? d / spanne : 0;
  }

  /** Die Spur als lückenlose Folge von Kacheln — wie der Tempo-Editor in Final
   *  Cut über dem Clip (Marc, 09.09.2026: „durchgehend … dass man sieht, was wo
   *  liegt"). Jede Kachel weiß, was sie ist, wie lang sie dauert und ob man sie
   *  anfassen darf. Zwischen den Einträgen steht die Grundraffung mit 1,0×. */
  function _tempoKacheln() {
    const ti = _introFraction || 0.0, tf = _trackFraction || 1.0;
    const teile = [];
    for (const [i, e] of _tempo.entries()) {
      if (!e || typeof e !== "object") continue;
      if (e.art === "halt") {
        const [l, r] = _haltSpanne(e);
        teile.push({ von: l, bis: Math.max(l, r), art: "halt", idx: i,
                     gesperrt: !!e.gesperrt, sek: +e.sek || 0, titel: e.titel || "" });
      } else if (e.art === "tempo") {
        const von = Math.max(0, Math.min(1, +e.von || 0));
        const bis = Math.max(von, Math.min(1, +e.bis || 0));
        teile.push({ von: ti + _videoAusStrecke(von, false) * (tf - ti),
                     bis: ti + _videoAusStrecke(bis, true) * (tf - ti),
                     art: "tempo", idx: i, gesperrt: false, faktor: +e.faktor || 1 });
      }
    }
    // 09.09.2026 (Marc: „wenn ich eine Pause länger ziehe, wird der Block nicht
    // länger"): Die Lage der Halte kommt aus der Kurve, und die wird erst nach
    // dem Loslassen neu geholt — während des Ziehens stand der Block still und
    // nur die Zahl lief. Deshalb wächst der gezogene Halt hier sofort mit, und
    // alles rechts davon rückt so weit nach; die Kurve räumt danach auf.
    const z = _tempoZieh;
    const d = (_tempoKurve && _tempoKurve.dauer_s) || 0;
    if (z && z.art === "halt-dauer" && d > 0) {
      const halt = teile.find(t => t.idx === z.i);
      const sek = +(_tempo[z.i] || {}).sek || 0;
      if (halt) {
        const delta = (sek - (+z.sek0 || 0)) / d * (tf - ti);
        const bisAlt = halt.bis;
        halt.bis = Math.max(halt.von, Math.min(tf, halt.bis + delta));
        for (const t of teile) {
          if (t === halt || t.gesperrt || t.von < bisAlt - 1e-6) continue;
          t.von = Math.max(halt.bis, Math.min(tf, t.von + delta));
          t.bis = Math.max(t.von, Math.min(tf, t.bis + delta));
        }
      }
    }
    teile.sort((a, b) => a.von - b.von || a.bis - b.bis);
    // Lücken mit der Grundraffung füllen — so ist die Spur durchgehend belegt.
    const raus = [];
    let pos = 0;
    for (const t of teile) {
      if (t.von > pos + 0.004) raus.push({ von: pos, bis: t.von, art: "grund", faktor: 1 });
      raus.push(t);
      pos = Math.max(pos, t.bis);
    }
    if (pos < 0.996) raus.push({ von: pos, bis: 1, art: "grund", faktor: 1 });
    return raus;
  }

  function _tempoZeichnen(el) {
    // Zähler für den Prüfstand (tests/test_timeline_zeichnung_sparsam.py): ein
    // Tastendruck darf höchstens zwei Durchläufe auslösen.
    try { window.__rzTlZeichnungen = (window.__rzTlZeichnungen || 0) + 1; } catch (_) {}
    // Wie breit die Spur wirklich ist — daran hängt, ob eine Beschriftung
    // hineinpasst. Ein 1-Sekunden-Übergang ist 25 px breit; „⏸ 1.0s" passt da
    // nicht und wurde zu „1.(". ⚠️ Gemessen wird VOR dem Leeren: die Breite
    // hängt nicht am Inhalt, und so kostet die Messung kein neues Layout.
    const breitePx = el.getBoundingClientRect().width || 1000;
    el.innerHTML = "";
    const lane = el.closest('.timeline-lane[data-kind="tempo"]');
    if (_gruppenZeilen.length) {
      // §60: ab zwei Gruppen ist diese Spur die erste Gruppen-Zeile.
      if (lane) { lane.classList.add("ist-gruppen"); lane.classList.toggle("ist-gesperrt", !!_tempoHinweis); lane.title = _tempoHinweis || ""; }
      _gruppenAlleZeichnen(breitePx);
      return;
    }
    if (lane) {
      lane.classList.remove("ist-gruppen");
      lane.classList.toggle("ist-gesperrt", !!_tempoHinweis);
      // ⚠️ Der Hinweis steht als Tooltip, NICHT als Text in der Spur: bei einer
      // Reise liegen dort vierzehn Übergangs-Bänder, und der Satz lief quer
      // darüber (08.09.2026 auf Marcs Rechner gesehen). Was die Reise kostet,
      // sagt die Bilanz unter der Spur.
      lane.title = _tempoHinweis || "";
    }
    const gesamtS = _tempoGesamtS();
    const sek = (t) => gesamtS > 0 ? (t.bis - t.von) * gesamtS : 0;
    const zahl = (v) => (Math.round(v * 10) / 10).toLocaleString((window.rzSprachCode ? window.rzSprachCode() : undefined),
      { minimumFractionDigits: 1, maximumFractionDigits: 1 });

    for (const t of _tempoKacheln()) {
      const l = _anchorToPct(t.von), r = _anchorToPct(t.bis);
      const breite = Math.max(0.4, r - l);
      const wPx = breite / 100 * breitePx;
      const d = t.sek != null ? +t.sek : sek(t);
      const dauerTxt = d > 0 ? zahl(d) + " s" : "";
      const el2 = document.createElement(t.art === "grund" ? "div" : "button");
      if (t.art !== "grund") el2.type = "button";
      el2.style.left = l + "%";
      el2.style.width = breite + "%";
      if (t.idx != null) el2.dataset.idx = String(t.idx);

      if (t.art === "halt") {
        el2.className = "tl-tempo-kachel tl-tempo-halt" + (t.gesperrt ? " ist-gesperrt" : "");
        el2.title = `${t.titel || tlT("animator.tempo.halt", "Halt")} ${zahl(d)} s`
          + (t.gesperrt ? " · " + tlT("animator.tempo.gesperrt", "kommt aus einer anderen Einstellung") : "");
        el2.innerHTML = (wPx >= 14 ? `<span class="tl-tempo-pause">⏸</span>` : "")
          + (wPx >= 46 ? `<span class="tl-tempo-sek">${dauerTxt}</span>` : "")
          // Eigene Halte lassen sich an den Rändern länger und kürzer ziehen
          // (Marc, 09.09.2026: „die Pausenblöcke kann ich nicht anfassen").
          + (t.gesperrt ? "" : `<span class="tl-tempo-rand" data-rand="l"></span>`
                             + `<span class="tl-tempo-rand" data-rand="r"></span>`);
      } else {
        const f = t.art === "tempo" ? (+t.faktor || 1) : 1;
        const fTxt = zahl(f) + "×";
        el2.className = t.art === "tempo" ? "tl-tempo-kachel tl-tempo-block"
                                          : "tl-tempo-kachel tl-tempo-grund";
        // Bei mehreren Etappen trägt die Grund-Kachel den NAMEN der Etappe, die
        // dort läuft — sie ist genau deren Platz auf der Leiste.
        const et = t.art === "grund" ? _etappeBei((t.von + t.bis) / 2) : null;
        if (et && et.farbe) el2.style.borderLeft = `3px solid ${et.farbe}`;
        el2.title = t.art === "tempo"
          ? `${fTxt} ${tlT("animator.tempo.gegen", "gegen die Grundraffung")}` + (dauerTxt ? ` · ${dauerTxt}` : "")
          : (et ? (et.voll || et.name) + (dauerTxt ? ` · ${dauerTxt}` : "")
                : tlT("animator.tempo.grund", "Grundraffung") + (dauerTxt ? ` · ${dauerTxt}` : ""));
        // „1,0× 3,4 s" — Faktor UND Dauer, damit man sieht, was wo liegt.
        let txt = wPx >= 68 ? `${fTxt} ${dauerTxt}` : (wPx >= 30 ? fTxt : "");
        if (et) {
          el2.classList.add("hat-etappe");
          txt = wPx >= 44 ? et.name : "";
        }
        el2.innerHTML = (t.art === "tempo" ? `<span class="tl-tempo-rand" data-rand="l"></span>` : "")
          + (txt ? `<span class="tl-tempo-text">${txt}</span>` : "")
          + (t.art === "tempo" ? `<span class="tl-tempo-rand" data-rand="r"></span>` : "");
      }
      el.appendChild(el2);
    }
    _hoeheZeichnen(el);
  }
  // 02.10.2026 (Marc: „wenn man das Höhenprofil ganz klein drin anzeigt … ein bisschen was Optisches, welcher Track
  // das sein könnte, und sich der Track von den anderen Sachen wie Schildern abhebt") — Höhenprofil als leiser
  // Hintergrund der Track-Spur. Werte je Streckenanteil (setHoehe), über die Tempo-Kurve auf die Leiste gelegt —
  // in einem Halt bleibt das Profil also stehen, genau wie der Punkt im Video.
  let _hoehe = null, _hoeheSig = "";
  function setHoehe(werte) {
    const w = Array.isArray(werte) ? werte.map(Number).filter(isFinite) : [];
    // Gleiche Werte (eine Reise legt die Reihe bei jeder Umplanung neu an) → nichts tun: kein zusätzlicher Durchlauf
    const sig = w.length < 2 ? "" : w.length + ":" + w.reduce((a, x, i) => (a + x * (i + 1)) % 1e9, 0).toFixed(3);
    if (sig === _hoeheSig) return;
    _hoeheSig = sig;
    if (w.length < 2) { _hoehe = null; _zeichnenPlanen(false); return; }
    let lo = Infinity, hi = -Infinity;
    for (const x of w) { if (x < lo) lo = x; if (x > hi) hi = x; }
    const r = Math.max(10, hi - lo);   // flache Touren nicht zur Gebirgskette aufblasen
    _hoehe = w.map(x => (x - lo) / r);
    if (!_gruppenZeilen.length) _zeichnenPlanen(false);   // bei Gruppen trägt jede Kachel ihr eigenes Profil
  }
  function _hoeheZeichnen(el) {
    if (!_hoehe) return;
    const n = _hoehe.length, pts = [];
    for (let i = 0; i < n; i++) {
      const a = i / (n - 1);
      const x = _anchorToPct(_trackToBar(_videoAusStrecke(a)));
      pts.push([x, 100 - (8 + _hoehe[i] * 80)]);
    }
    const f = (v) => (Math.round(v * 100) / 100).toString();
    const linie = pts.map(p => f(p[0]) + "," + f(p[1])).join(" ");
    const flaeche = `${f(pts[0][0])},100 ${linie} ${f(pts[n - 1][0])},100`;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "tl-hoehe");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.innerHTML = `<polygon points="${flaeche}"></polygon><polyline points="${linie}" vector-effect="non-scaling-stroke"></polyline>`;
    el.appendChild(svg);
  }

  /** Zeigerstelle → Streckenanteil. Die Leiste läuft in Videozeit, die
   *  Einträge hängen an der Strecke — dazwischen steht die Kurve. Ohne diese
   *  Umrechnung greift man neben dem, was man sieht, sobald Halte im Spiel
   *  sind (Marc, 08.09.2026).
   *  ⚠️ Geklemmt: die Spur ist schmaler als die Zeitachse (Beschriftungsspalte),
   *  ohne das entstand beim Klick am rechten Rand ein Halt bei 1,08. */
  function _tempoStelle(clientX) {
    const v = Math.max(0, Math.min(1, _barToTrack(anchorFromClientX(clientX))));
    return Math.max(0, Math.min(1, _streckeAusVideo(v)));
  }

  /** Einen Halt an einer Streckenstelle anlegen (Doppelklick, Menü). */
  function _tempoHaltAnlegen(stelle) {
    if (_tempoHinweis) return;
    _tempo.push({ art: "halt", bei: Math.max(0, Math.min(1, stelle)), sek: 2.0, kamera: "nichts" });
    _tempoMelden();
  }
  /** Einen Abschnitt (0,5×) ab einer Streckenstelle anlegen — ein Zehntel der
   *  Strecke, bis zum nächsten Eintrag gekürzt. Danach lässt er sich ziehen. */
  function _tempoAbschnittAnlegen(stelle) {
    if (_tempoHinweis) return;
    const von = Math.max(0, Math.min(0.99, stelle));
    _tempo.push({ art: "tempo", von, bis: Math.min(1, von + 0.1), faktor: 0.5 });
    const i = _tempo.length - 1, e = _tempo[i];
    const [lo, hi] = _tempoGrenzen(i);
    e.von = Math.max(lo, e.von); e.bis = Math.min(hi, e.bis);
    if (e.bis - e.von < 0.005) { _tempo.splice(i, 1); return; }
    _tempoMelden();
  }
  /** Das Rechtsklick-Menü der Tempo-Spur (09.09.2026, Marc: „generell müsste
   *  da in der Timeline Rechtsklick gehen, dass ich so was wieder rausnehme"). */
  function _tempoMenue(ev, lane) {
    if (_tempoHinweis) return;
    const el = ev.target.closest(".tl-tempo-halt, .tl-tempo-block");
    const i = el ? +el.dataset.idx : -1;
    const e = i >= 0 ? _tempo[i] : null;
    if (e && !e.gesperrt) {
      _menueZeigen(ev, [
        { text: tlT("animator.tempo.menu_oeffnen", "Öffnen …"),
          tun: () => { try { (cb.onTempoOeffnen || (() => {}))(i, e); } catch (err) { console.warn("onTempoOeffnen:", err); } } },
        { text: tlT("animator.tempo.menu_loeschen", "Löschen"), gefaehrlich: true,
          tun: () => { _tempo.splice(i, 1); _tempoMelden(); } },
      ]);
      return;
    }
    if (e && e.gesperrt) return;                       // Anlauf, Nachlauf, Übergänge: nur ansehen
    const stelle = _tempoStelle(ev.clientX);
    _menueZeigen(ev, [
      { text: tlT("animator.tempo.menu_halt", "Halt hier (2 s)"), tun: () => _tempoHaltAnlegen(stelle) },
      { text: tlT("animator.tempo.menu_abschnitt", "Langsamer Abschnitt hier (0,5×)"), tun: () => _tempoAbschnittAnlegen(stelle) },
    ]);
  }
  /** Ein kleines Menü an der Maus; schließt bei Klick daneben, Escape, Scrollen. */
  let _menueEl = null;
  function _menueSchliessen() {
    if (_menueEl) { _menueEl.remove(); _menueEl = null; }
    document.removeEventListener("mousedown", _menueAussen, true);
    document.removeEventListener("keydown", _menueTaste, true);
    document.removeEventListener("scroll", _menueSchliessen, true);
  }
  function _menueAussen(ev) { if (_menueEl && !_menueEl.contains(ev.target)) _menueSchliessen(); }
  function _menueTaste(ev) { if (ev.key === "Escape") { ev.preventDefault(); _menueSchliessen(); } }
  function _menueZeigen(ev, eintraege) {
    _menueSchliessen();
    if (!eintraege || !eintraege.length) return;
    const m = document.createElement("div");
    m.className = "tl-menue";
    m.setAttribute("role", "menu");
    for (const e of eintraege) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "tl-menue-eintrag" + (e.gefaehrlich ? " ist-gefaehrlich" : "");
      b.setAttribute("role", "menuitem");
      b.textContent = e.text;
      b.addEventListener("mousedown", (x) => x.stopPropagation());
      b.addEventListener("click", (x) => { x.preventDefault(); x.stopPropagation(); _menueSchliessen(); try { e.tun(); } catch (err) { console.warn("Menü:", err); } });
      m.appendChild(b);
    }
    document.body.appendChild(m);
    // Erst messen, dann setzen — das Menü bleibt im Fenster.
    const w = m.offsetWidth || 180, h = m.offsetHeight || 60;
    m.style.left = Math.max(4, Math.min(window.innerWidth - w - 4, ev.clientX)) + "px";
    m.style.top = Math.max(4, Math.min(window.innerHeight - h - 4, ev.clientY)) + "px";
    _menueEl = m;
    setTimeout(() => {
      document.addEventListener("mousedown", _menueAussen, true);
      document.addEventListener("keydown", _menueTaste, true);
      document.addEventListener("scroll", _menueSchliessen, true);
    }, 0);
  }

  function _tempoBinden() {
    const lane = host.querySelector('.timeline-lane[data-kind="tempo"] .lane-track');
    if (!lane) return;
    lane.addEventListener("mousedown", (ev) => {
      if (_gruppenZeilen.length) { _gruppenMausDruck(ev, lane, 0); return; }   // §60: Gruppen-Zeile
      if (_tempoHinweis) return;                 // gesperrte Spur: nur ansehen
      const halt = ev.target.closest(".tl-tempo-halt");
      const block = ev.target.closest(".tl-tempo-block");
      const rand = ev.target.closest(".tl-tempo-rand");
      // ⚠️ Klemmen: die Spur ist schmaler als die Zeitachse (Beschriftungsspalte),
      // ohne das entstand beim Klick am rechten Rand ein Halt bei 1,08 — außerhalb
      // der Strecke (08.09.2026 im Prüfstand gemessen).
      const start = _tempoStelle(ev.clientX);
      // ⚠️ Doppelklick selbst erkennen: nach jedem Loslassen wird die Spur neu
      // gezeichnet, das angeklickte Element ist dann ein anderes — und der
      // Browser feuert kein `dblclick` mehr (08.09.2026 im Prüfstand gemessen:
      // der Editor ging nie auf). Zwei Drücker auf denselben Eintrag innerhalb
      // von 350 ms sind ein Doppelklick.
      const zielIdx = (halt || block) ? +(halt || block).dataset.idx : -1;
      const jetzt = (ev && ev.timeStamp) || performance.now();   // 07.10.2026 — Zeit des Klicks, nicht der Verarbeitung
      if (zielIdx >= 0 && _tempoLetzterDruck && _tempoLetzterDruck.i === zielIdx
          && jetzt - _tempoLetzterDruck.t < 350) {
        _tempoLetzterDruck = null;
        const e = _tempo[zielIdx];
        if (e && !e.gesperrt) {
          ev.preventDefault();
          try { (cb.onTempoOeffnen || (() => {}))(zielIdx, e); }
          catch (err) { console.warn("onTempoOeffnen:", err); }
        }
        return;
      }
      // 09.09.2026 (Marc: „ein Klick macht direkt eine Zwei-Sekunden-Pause,
      // sonst hat man ständig Pausen"): Ein Klick auf leere Fläche setzt nur
      // noch den Scrubber. Einen Halt legt der DOPPELKLICK auf leere Fläche an
      // (oder das Rechtsklick-Menü); Ziehen bleibt der Abschnitt.
      if (zielIdx < 0 && !halt && !block && !rand && _tempoLetzterDruck && _tempoLetzterDruck.i === -1
          && jetzt - _tempoLetzterDruck.t < 350 && Math.abs(_tempoLetzterDruck.x - ev.clientX) < 6) {
        _tempoLetzterDruck = null;
        ev.preventDefault();
        _tempoHaltAnlegen(start);
        return;
      }
      _tempoLetzterDruck = zielIdx >= 0 ? { i: zielIdx, t: jetzt } : { i: -1, t: jetzt, x: ev.clientX };
      if (rand && halt) {
        // 09.09.2026 (Marc: „die Pausenblöcke kann ich aktuell nicht anfassen
        // und länger oder kürzer ziehen"): Ein Halt hat jetzt zwei Anfasser.
        // Gezogen wird seine DAUER — links wie rechts, die Stelle im Track
        // bleibt, weil ein Halt dort ohnehin nur Zeit einfügt.
        const i = +halt.dataset.idx;
        if (_tempo[i] && _tempo[i].gesperrt) return;
        _tempoZieh = { art: "halt-dauer", i, seite: rand.dataset.rand,
                       x0: ev.clientX, sek0: +_tempo[i].sek || 0 };
      } else if (halt) {
        const i = +halt.dataset.idx;
        if (_tempo[i] && _tempo[i].gesperrt) return;      // Etappen-Halte nicht verschieben
        _tempoZieh = { art: "halt-schieben", i, start };
      } else if (rand && block) {
        _tempoZieh = { art: "rand", i: +block.dataset.idx, seite: rand.dataset.rand };
      } else if (block) {
        const i = +block.dataset.idx;
        _tempoZieh = { art: "block-schieben", i, start,
                       von0: _tempo[i].von, bis0: _tempo[i].bis };
      } else {
        // Leere Fläche: neuen Abschnitt aufziehen
        _tempo.push({ art: "tempo", von: start, bis: start, faktor: 0.5 });
        _tempoZieh = { art: "neu", i: _tempo.length - 1, start, clientX: ev.clientX };
      }
      ev.preventDefault();
      const bewegen = (e2) => {
        const a = _tempoStelle(e2.clientX);
        const z = _tempoZieh; if (!z) return;
        const e = _tempo[z.i]; if (!e) return;
        if (z.art === "halt-dauer") {
          // Pixel → Sekunden: die Spur zeigt Videozeit, ihre ganze Breite ist
          // die Gesamtlänge des Videos.
          const spur = lane.getBoundingClientRect().width || 1;
          const ges = _tempoGesamtS();
          const dx = (e2.clientX - z.x0) * (z.seite === "l" ? -1 : 1);
          const dS = ges > 0 ? dx / spur * ges : dx / 40;
          e.sek = Math.max(0.2, Math.round((z.sek0 + dS) * 10) / 10);
          // Die Statuszeile zeigt beim Ziehen den laufenden Wert — sonst zieht
          // man blind (dieselbe Regel wie beim Wert-Ziehen, v0.9.512).
          setStatusHint(`${tlT("animator.tempo.halt", "Halt")} ${e.sek.toFixed(1)} s`);
        }
        else if (z.art === "halt-schieben") { e.bei = a; }
        else if (z.art === "neu") { e.von = Math.min(z.start, a); e.bis = Math.max(z.start, a); }
        else if (z.art === "rand") {
          if (z.seite === "l") e.von = Math.min(a, e.bis - 0.005);
          else e.bis = Math.max(a, e.von + 0.005);
          const [lo, hi] = _tempoGrenzen(z.i);
          e.von = Math.max(lo, e.von); e.bis = Math.min(hi, e.bis);
        } else if (z.art === "block-schieben") {
          const d = a - z.start;
          const br = z.bis0 - z.von0;
          const [lo, hi] = _tempoGrenzen(z.i);
          let v = Math.max(lo, Math.min(hi - br, z.von0 + d));
          e.von = v; e.bis = v + br;
        }
        _tempoZeichnen(laneMarkersEl["tempo"]);
      };
      const hoch = () => {
        document.removeEventListener("mousemove", bewegen, true);
        document.removeEventListener("mouseup", hoch, true);
        const z = _tempoZieh; _tempoZieh = null;
        setStatusHint(null);
        if (z && z.art === "neu") {
          const e = _tempo[z.i];
          // Ein Klick ohne Ziehen ist kein Abschnitt — und seit 09.09.2026
          // auch kein Halt mehr: er setzt den Scrubber an diese Stelle.
          if (e && (e.bis - e.von) < 0.01) {
            _tempo.splice(z.i, 1);
            _tempoZeichnen(laneMarkersEl["tempo"]);
            const anker = anchorFromClientX(z.clientX);
            setScrubberVisual(anker);
            try { if (cb.onScrub) cb.onScrub(anker); if (cb.onScrubEnd) cb.onScrubEnd(_barToTrack(anker)); }
            catch (err) { console.warn("scrub:", err); }
            return;
          }
        }
        _tempoMelden();
      };
      document.addEventListener("mousemove", bewegen, true);
      document.addEventListener("mouseup", hoch, true);
    });
    lane.addEventListener("contextmenu", (ev) => {
      const ub = ev.target.closest(".tl-gruppe-ueber.ist-anfassbar");
      if (ub) { ev.preventDefault(); _gruppenUebergangMenue(ev, ub.dataset.id, _gruppeVonId(ub.dataset.id)); return; }
      const k = ev.target.closest(".tl-gruppe");
      if (k) { ev.preventDefault(); _gruppenMenue(ev, k.dataset.id); return; }
      if (_gruppenZeilen.length) return;
      ev.preventDefault();
      _tempoMenue(ev, lane);
    });
    lane.addEventListener("dblclick", (ev) => {
      const el = ev.target.closest(".tl-tempo-halt, .tl-tempo-block");
      if (!el) return;
      ev.preventDefault();
      const i = +el.dataset.idx;
      const e = _tempo[i];
      if (!e || e.gesperrt) return;
      try { (cb.onTempoOeffnen || (() => {}))(i, e); } catch (err) { console.warn("onTempoOeffnen:", err); }
    });
  }

  function setStatusHint(txt) { _statusHint = txt || null; updateStatusLabel(); }
  function updateStatusLabel() {
    if (!statusEl) return;
    if (_statusHint) { statusEl.textContent = _statusHint; return; }
    if (cb.getPositionLabel) {
      statusEl.textContent = cb.getPositionLabel(_scrubAnchor);
    } else {
      statusEl.textContent = (_scrubAnchor * 100).toFixed(1) + "%";
    }
  }

  // ── Anchor ↔ Pixel ────────────────────────────────────────────────────────
  // v0.9.1: jetzt relativ zum Overlay (= Track-Region rechts der Lane-Labels).
  const overlayEl = host.querySelector(".timeline-track-overlay");
  function anchorFromClientX(clientX) {
    const ref = overlayEl || trackEl;
    const rect = ref.getBoundingClientRect();
    const x = clientX - rect.left;
    // v0.9.125 — Zoom-aware: lokaler Pixel-Anteil → relative Position im
    // sichtbaren Fenster → echtes Anchor.
    const localFrac = Math.max(0, Math.min(1, x / Math.max(1, rect.width)));
    return Math.max(0, Math.min(1, _viewOffset + localFrac * _viewWindow()));
  }

  function setScrubberVisual(anchor) {
    _scrubAnchor = anchor;
    scrubberEl.style.left = _anchorToPct(anchor) + "%";
    updateStatusLabel();
  }

  // v0.9.41 — Trim-Visualisierung aktualisieren
  const trimShadeLeftEl  = host.querySelector("#tl-trim-shade-left");
  const trimShadeRightEl = host.querySelector("#tl-trim-shade-right");
  const trimRegionEl     = host.querySelector("#tl-trim-region");
  const trimHandleStartEl = host.querySelector("#tl-trim-handle-start");
  const trimHandleEndEl   = host.querySelector("#tl-trim-handle-end");
  function setTrimVisual(start, end) {
    _trimStart = Math.max(0, Math.min(1 - TRIM_MIN_SPAN, start));
    _trimEnd   = Math.max(_trimStart + TRIM_MIN_SPAN, Math.min(1, end));
    // v0.9.59: Trim-Handles werden visuell in die ANIM-REGION der Timeline
    // gemapt — `ti..tf`. ti = wo Intro endet (Anim beginnt), tf = wo Anim
    // endet (Hold beginnt). Ohne Intro (ti=0) verhält's sich wie v0.9.53.
    // Mit Intro: Handles rücken nach rechts, Anim-Region schrumpft entsprechend.
    const tf = _trackFraction || 1.0;
    const ti = _introFraction || 0.0;
    const span = Math.max(0.0001, tf - ti);
    const sVis = ti + _trimStart * span;
    const eVis = ti + _trimEnd   * span;
    // v0.9.125: Timeline-Zoom-aware via _anchorToPct
    const sPct = _anchorToPct(sVis);
    const ePct = _anchorToPct(eVis);
    if (trimShadeLeftEl)   trimShadeLeftEl.style.width  = "0%";  // v0.9.59: Intro-Region links ist eigene Anzeige
    if (trimShadeRightEl)  {
      trimShadeRightEl.style.left  = ePct + "%";
      trimShadeRightEl.style.width = "0%";
    }
    if (trimRegionEl)      { trimRegionEl.style.left = sPct + "%"; trimRegionEl.style.width = Math.max(0, (parseFloat(ePct) - parseFloat(sPct))).toFixed(2) + "%"; }
    if (trimHandleStartEl) trimHandleStartEl.style.left = sPct + "%";
    if (trimHandleEndEl)   trimHandleEndEl.style.left   = ePct + "%";
    // Start-Fähnchen im Halt: Fähnchen dort, davor abgedunkelt, Bereich bis zum rechten Rand
    const abVis = _videoAbVis();
    if (trimHandleStartEl) trimHandleStartEl.classList.toggle("is-im-halt", abVis != null);
    if (abVis != null) {
      const aPct = _anchorToPct(abVis);
      if (trimHandleStartEl) { trimHandleStartEl.style.left = aPct + "%"; trimHandleStartEl.classList.remove("is-rand"); }
      if (trimShadeLeftEl) trimShadeLeftEl.style.width = aPct + "%";
      if (trimRegionEl) { trimRegionEl.style.left = aPct + "%"; trimRegionEl.style.width = Math.max(0, 100 - parseFloat(aPct)).toFixed(2) + "%"; }
    }
    // End-Fähnchen im Halt: Fähnchen dort, dahinter abgedunkelt, Bereich endet dort
    const bisVis = _videoBisVis();
    if (trimHandleEndEl) trimHandleEndEl.classList.toggle("is-im-halt", bisVis != null);
    if (bisVis != null) {
      const bPct = _anchorToPct(bisVis);
      const lPct = abVis != null ? _anchorToPct(abVis) : sPct;
      if (trimHandleEndEl) { trimHandleEndEl.style.left = bPct + "%"; trimHandleEndEl.classList.remove("is-rand"); }
      if (trimShadeRightEl) { trimShadeRightEl.style.left = bPct + "%"; trimShadeRightEl.style.width = Math.max(0, 100 - parseFloat(bPct)).toFixed(2) + "%"; }
      if (trimRegionEl) { trimRegionEl.style.left = lPct + "%"; trimRegionEl.style.width = Math.max(0, parseFloat(bPct) - parseFloat(lPct)).toFixed(2) + "%"; }
    }
    // 05.09.2026 (Beta-Tester, Windows: „die Griffe liegen übereinander"): Am Rand
    // (Start = 0 %, Ende = 100 %) ist der Griff-Körper nur ein zweiter Strich neben
    // Intro-Linie und Scrubber — dann bleibt allein die Fahne unter der Leiste.
    if (trimHandleStartEl) trimHandleStartEl.classList.toggle("is-rand", sPct <= 0.05 && abVis == null);
    if (trimHandleEndEl)   trimHandleEndEl.classList.toggle("is-rand", ePct >= 99.95 && bisVis == null);
    _applyTrimDimToMarkers();
    // Hold + Intro folgen den jeweiligen Trim-Handles.
    _renderHoldUi();
    if (typeof _renderIntroUi === "function") _renderIntroUi();
  }
  function _applyTrimDimToMarkers() {
    const lo = _trimStart, hi = _trimEnd;
    host.querySelectorAll(".timeline-marker, .timeline-marker-cluster").forEach(el => {
      // v0.9.125 — Marker-Anchor via data-anchor (robust gegen Zoom-Skalierung),
      // nicht via parseFloat(el.style.left) — das wäre der gezoomte Wert.
      const da = parseFloat(el.dataset.anchor);
      const a = isNaN(da) ? (parseFloat(el.style.left) || 0) / 100 : da;
      el.classList.toggle("kf-outside-trim", a < lo - 0.0001 || a > hi + 0.0001);
    });
  }

  // Trim-Drag (Start- und End-Handle).
  // v0.9.48 (Marc-Spec): Hold-Trenner sitzt visuell am End-Trim; daher kein
  // separater Hold-Drag mehr. Trim-Position bestimmt alleine wo Hold beginnt.
  /** Wo der Halt auf der Leiste beginnt (am End-Fähnchen, wie _renderHoldUi). */
  function _haltStartVis() {
    const tf = _trackFraction || 1.0, ti = _introFraction || 0.0;
    return ti + _trimEnd * (tf - ti);
  }
  /** Leisten-Position des Videostarts im Halt, oder null. */
  function _videoAbVis() {
    if (_videoAbHalt == null || !_hasHold) return null;
    const hs = _haltStartVis();
    return hs + _videoAbHalt * (1 - hs);
  }
  function _videoBisVis() {
    if (_videoBisHalt == null || !_hasHold) return null;
    const hs = _haltStartVis();
    return hs + _videoBisHalt * (1 - hs);
  }
  function setVideoBis(h) {
    _videoBisHalt = (h == null || !(+h > 0)) ? null : Math.min(0.99, +h);
    setTrimVisual(_trimStart, _trimEnd);
  }
  function setVideoAb(h) {
    _videoAbHalt = (h == null || !(+h >= 0)) ? null : Math.min(0.95, +h);
    setTrimVisual(_trimStart, _trimEnd);
  }
  function _bindTrimHandle(handleEl, which) {
    if (!handleEl) return;
    handleEl.addEventListener("mousedown", (e) => {
      // v0.9.276 (Nutzer) — KEIN `if (!_enabled) return` mehr: der Trim (Render-Bereich)
      // ist unabhängig vom Keyframe-Modus und muss auch im Classic-Modus ziehbar sein.
      e.preventDefault(); e.stopPropagation();
      const onMove = (ev) => {
        // v0.9.59: Trim-Handles dürfen nur in der ANIM-REGION (ti..tf) der
        // Timeline. Visuell clampen, dann auf REALE Track-Position 0..1
        // rückrechnen via (visual - ti) / (tf - ti).
        const tf = _trackFraction || 1.0;
        const ti = _introFraction || 0.0;
        const span = Math.max(0.0001, tf - ti);
        let vp = anchorFromClientX(ev.clientX);
        if (which === "start") {
          // In den Halt gezogen → Videostart im Halt (die Strecke bleibt, wie sie ist)
          const hs = _haltStartVis();
          if (_hasHold && vp > hs + 0.002) {
            const obergrenze = _videoBisHalt != null ? _videoBisHalt - 0.05 : 0.95;
            _videoAbHalt = Math.max(0, Math.min(obergrenze, (vp - hs) / Math.max(0.0001, 1 - hs)));
            setTrimVisual(_trimStart, _trimEnd);
            if (cb.onVideoAbChange) cb.onVideoAbChange(_videoAbHalt, false);
            return;
          }
          if (_videoAbHalt != null) {
            _videoAbHalt = null;
            if (cb.onVideoAbChange) cb.onVideoAbChange(null, false);
          }
        } else {
          // End-Fähnchen über das Ende der Strecke hinaus → Videoende im Halt (die Strecke bleibt, wie sie ist)
          const hs = _haltStartVis();
          // liegt der Start im Halt, bleibt auch das Ende dort (mindestens kurz hinter dem Start)
          if (_hasHold && (vp > tf + 0.002 || _videoAbHalt != null)) {
            const untergrenze = (_videoAbHalt != null ? _videoAbHalt : 0) + 0.05;
            _videoBisHalt = Math.min(0.99, Math.max(untergrenze, (vp - hs) / Math.max(0.0001, 1 - hs)));
            setTrimVisual(_trimStart, _trimEnd);
            if (cb.onVideoBisChange) cb.onVideoBisChange(_videoBisHalt, false);
            return;
          }
          if (_videoBisHalt != null) {
            _videoBisHalt = null;
            if (cb.onVideoBisChange) cb.onVideoBisChange(null, false);
          }
        }
        vp = Math.max(ti, Math.min(tf, vp));
        let realA = (vp - ti) / span;
        if (which === "start") {
          realA = Math.max(0, Math.min(_trimEnd - TRIM_MIN_SPAN, realA));
          setTrimVisual(realA, _trimEnd);
        } else {
          realA = Math.max(_trimStart + TRIM_MIN_SPAN, Math.min(1, realA));
          setTrimVisual(_trimStart, realA);
        }
        if (cb.onTrimChange) cb.onTrimChange(_trimStart, _trimEnd, false);
      };
      const abVorher = _videoAbHalt, bisVorher = _videoBisHalt;
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        if (which === "start" && (abVorher != null || _videoAbHalt != null) && cb.onVideoAbChange) cb.onVideoAbChange(_videoAbHalt, true);
        if (which === "end" && (bisVorher != null || _videoBisHalt != null) && cb.onVideoBisChange) cb.onVideoBisChange(_videoBisHalt, true);
        if (cb.onTrimChange) cb.onTrimChange(_trimStart, _trimEnd, true);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }
  _bindTrimHandle(trimHandleStartEl, "start");
  _bindTrimHandle(trimHandleEndEl,   "end");

  // ── Marker-Rendering pro Lane ────────────────────────────────────────────
  // v0.9.1: Multi-Lane. Pro Lane (Property-kind) eigene Marker-Liste; alle
  // Marker einer Lane stehen horizontal auf dem gleichen vertikalen Niveau.
  // Click auf einen Marker selektiert noch den Cluster (= alle Events am
  // gleichen Anker) — Per-Property-Edit kommt in v0.9.2.
  // v0.9.136 — rotation-Lane abgeschafft (Insta360-Modell, Drehung in
  // center.lng). position bleibt eigene Lane.
  const KF_KINDS = ["pitch", "bearing", "zoom", "center", "position", "camera"];
  function computeClusters(events) {
    const buckets = new Map();
    for (const ev of events) {
      if (!ev || !KF_KINDS.includes(ev.kind)) continue;
      const key = (+(ev.anchor || 0).toFixed(6));
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(ev);
    }
    return [...buckets.entries()]
      .map(([anchor, evs]) => ({ anchor, events: evs }))
      .sort((a, b) => a.anchor - b.anchor);
  }
  function refresh() {
    // Wer alles zeichnet, braucht keinen angemeldeten Durchlauf mehr.
    _zeichnungVerwerfen();
    _ovHoeheMelden();
    try { _ovZeichnen(); } catch (e) { console.warn("Overlay-Spur:", e); }
    const events = getEvents();
    const clusters = computeClusters(events);
    // Cluster-Anchors für die Selektions-Mapping (Camera-Lanes)
    const clusterAnchors = clusters.map(c => c.anchor);
    // Die Breite der Leiste EINMAL je Durchlauf lesen (vor jeder Änderung am
    // DOM) — vorher stand die Messung in der Schleife über die Cluster.
    const leisteBreitePx = (trackEl.getBoundingClientRect().width || 0) * _viewZoom;

    // v0.9.4 — Cluster-Row: ein Marker pro unique Anker. Visuell deutlich
    // größer & dezent neutral gefärbt damit er als „der zieht alle 4 mit"
    // erkennbar ist.
    if (clusterMarkersEl) {
      clusterMarkersEl.innerHTML = "";
      for (const c of clusters) {
        const m = document.createElement("button");
        m.type = "button";
        const isSelected = _selectedEvent
          && _selectedEvent.kind === "__cluster"
          && Math.abs((_selectedEvent.anchor || 0) - (c.anchor || 0)) < 0.001;
        m.className = "timeline-marker timeline-marker-cluster"
                    + (isSelected ? " is-selected" : "");
        m.style.left = _anchorToPct(_trackToBar(c.anchor || 0)) + "%";
        if (_ausserSicht(m.style.left)) m.style.display = "none";   // 17.10.2026 — außerhalb des Zoom-Fensters
        m.dataset.kind = "__cluster";
        m.dataset.anchor = String(c.anchor || 0);
        m.title = `${tlT("animator.lane.cluster", "Cluster")} @ ${((c.anchor || 0) * 100).toFixed(0)}%\n\n`
                + tlT("animator.timeline.cluster.tip",
                      "Klick: alle Properties auswählen · Drag: alle zusammen verschieben · Rechtsklick: Menü (Löschen)");
        m.innerHTML = `<span class="timeline-marker-icon">🎬</span>`;
        clusterMarkersEl.appendChild(m);
      }
      // v0.9.125 — Easing-Symbole zwischen je zwei aufeinanderfolgenden Clustern.
      // Das Symbol sitzt mittig auf der Verbindungslinie, zeigt die aktuelle
      // Easing-Methode (linear/ein/aus/inout) des ZIEL-Clusters und öffnet bei
      // Klick ein Modal mit den 4 Optionen. Marc-Spec: „direkt auf der
      // linie, die 2 KFs verbindet in der mitte".
      // v0.9.127 — Mousedown-Handler DIREKT pro Symbol (statt Event-Delegation
      // auf host). Verhindert Z-Index-/Capture-Konflikte mit anderen Listeners.
      for (let i = 0; i < clusters.length - 1; i++) {
        const a = clusters[i];
        const b = clusters[i + 1];
        const targetEasing = (b.events.find(e => e && e.easing) || {}).easing || "linear";
        const targetSmooth = !!(b.events.find(e => e && e.smooth_in) || {}).smooth_in;
        const midAnchor = (a.anchor + b.anchor) / 2;
        // Platzprüfung — 27.08.2026 deutlich gelockert.
        //
        // Vorgeschichte: Am 16.08. meldete ein Beta-Tester, dass der
        // Übergangs-Knopf bei Zeitleisten-Zoom 1× den Keyframe-Knopf verdeckt.
        // Die damalige Lösung war, ihn bei Enge WEGZULASSEN (Grenze 46 px) —
        // sein Einwand jetzt: dann muss man zum Ändern trotzdem hineinzoomen.
        // Seit heute sitzen die Reiter ÜBER der Keyframe-Reihe (CSS
        // `.timeline-cluster-row`), überdecken also nichts mehr. Die Grenze
        // schützt nur noch die Reiter voreinander: Sie sind 18 px breit, unter
        // 20 px Abstand würden sie sich gegenseitig überlagern.
        const abstandPx = Math.abs(_trackToBar(b.anchor) - _trackToBar(a.anchor)) * leisteBreitePx;
        if (abstandPx < 20) continue;
        const sym = document.createElement("button");
        sym.type = "button";
        sym.className = "timeline-easing-symbol easing-" + targetEasing + (targetSmooth ? " is-smooth" : "");
        sym.style.left = _anchorToPct(_trackToBar(midAnchor)) + "%";
        if (_ausserSicht(sym.style.left)) continue;   // 17.10.2026 — außerhalb des Zoom-Fensters
        sym.dataset.targetAnchor = String(b.anchor);
        sym.dataset.easing = targetEasing;
        sym.title = `${tlT("animator.timeline.easing.tip", "Übergang")}: ${_easingLabel(targetEasing)}\n${tlT("animator.timeline.easing.click", "Klicken zum Ändern.")}`;
        sym.innerHTML = _easingGlyph(targetEasing) + (targetSmooth ? '<span class="timeline-easing-smooth-badge" aria-hidden="true">🎥</span>' : "");
        // Mousedown stoppt Cluster-Drag-Logik, click öffnet Modal.
        const _easeAnchor = b.anchor;
        const _curEase = targetEasing;
        sym.addEventListener("mousedown", (e) => {
          e.stopPropagation();
          e.preventDefault();
        });
        sym.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          _openEasingModal(_easeAnchor, _curEase, targetSmooth);
        });
        clusterMarkersEl.appendChild(sym);
      }
    }

    // Pro Lane Marker rendern. Camera-Lanes (pitch/bearing/zoom/center)
    // bekommen Marker aus dem Cluster — wenn ein Camera-Event eine Property
    // hat, kriegt seine Lane einen Marker. v0.9.0-Migration garantiert dass
    // jeder Snapshot 4 Events anlegt → in allen 4 Lanes ein Marker.
    for (const L of LANES) {
      const el = laneMarkersEl[L.kind];
      if (!el) continue;
      el.innerHTML = "";
      // Lane-spezifische Events sammeln
      let laneEvents = [];
      if (L.kind === "tempo") { _tempoZeichnen(el); continue; }
      if (L.kind === "marker" || L.kind === "photo") {
        laneEvents = events.filter(e => e && e.kind === L.kind);
      } else {
        // Camera-Lanes: pro Cluster checken ob die Property dort gesetzt ist
        for (let cIdx = 0; cIdx < clusters.length; cIdx++) {
          const c = clusters[cIdx];
          const hit = c.events.find(e =>
            e.kind === L.kind ||
            (e.kind === "camera" && (
              (L.kind === "pitch"   && e.pitch       !== undefined) ||
              (L.kind === "bearing" && e.bearing     !== undefined) ||
              (L.kind === "zoom"    && e.zoom_offset !== undefined) ||
              (L.kind === "center"  && e.center)
            ))
          );
          if (hit) {
            laneEvents.push({ anchor: c.anchor, kind: L.kind, clusterIdx: cIdx, ev: hit });
          }
        }
      }
      for (const item of laneEvents) {
        const m = document.createElement("button");
        m.type = "button";
        // v0.9.3: Selection ist PER-EVENT (kind + anchor), nicht pro Cluster.
        // v0.9.4: Wenn der CLUSTER ausgewählt ist (kind="__cluster"), kriegen
        //         ALLE Lane-Marker am gleichen Anker den is-selected-Glow —
        //         damit der User sieht, dass alle 4 Properties zusammen
        //         selektiert sind.
        const isSelected = _selectedEvent && (
          (_selectedEvent.kind === L.kind
           && Math.abs((_selectedEvent.anchor || 0) - (item.anchor || 0)) < 0.001)
          ||
          (_selectedEvent.kind === "__cluster"
           && Math.abs((_selectedEvent.anchor || 0) - (item.anchor || 0)) < 0.001)
        );
        m.className = `timeline-marker timeline-marker-${L.kind}`
                    + (isSelected ? " is-selected" : "");
        m.style.left = _anchorToPct(_trackToBar(item.anchor || 0)) + "%";
        if (_ausserSicht(m.style.left)) m.style.display = "none";   // 17.10.2026 — außerhalb des Zoom-Fensters
        m.dataset.kind = L.kind;
        m.dataset.anchor = String(item.anchor || 0);
        m.title = `${L.label} @ ${((item.anchor || 0) * 100).toFixed(0)}%\n\n`
                + tlT("animator.timeline.marker.tip", "Klick: auswählen · Rechtsklick: Menü (Löschen) · Drag: verschieben")
                + (WERT_LANES.includes(L.kind)
                    ? "\n" + tlT("animator.timeline.marker.tip_value",
                                 "Option + ziehen: Wert ändern (Shift = fein)")
                    : "");
        m.innerHTML = `<span class="timeline-marker-icon">${L.icon}</span>`;
        el.appendChild(m);
      }
    }
    btnClear.disabled = clusters.length === 0;
    btnPlay.disabled  = false;
    _ticksZeichnen();   // 17.10.2026
    // v0.9.41 — Marker-Dimming für Trim-Range neu anwenden
    _applyTrimDimToMarkers();
  }

  // v0.9.3: setSelected nimmt jetzt {kind, anchor} oder null.
  function setSelected(ev) {
    _selectedEvent = (ev && ev.kind) ? { kind: ev.kind, anchor: ev.anchor } : null;
    _zeichnenPlanen(true);   // 14.09.2026: gesammelt mit den anderen Settern desselben Tastendrucks
  }

  function setScrubber(anchor) {
    setScrubberVisual(Math.max(0, Math.min(1, anchor || 0)));
  }

  function setEnabled(en) {
    setTimeout(_ovHoeheMelden, 0);   // Cluster-Zeile ein/aus → Trim-Griffe neu ansetzen
    _enabled = !!en;
    host.classList.toggle("is-disabled", !_enabled);
    btnSnap.disabled = !_enabled;
    btnPlay.disabled = !_enabled;
    btnFahrtNeu.disabled = !_enabled;   // 18.10.2026: aktiv genau dann, wenn der Editor an ist (nicht an clusters.length gekoppelt)
    if (!_enabled) btnClear.disabled = true;
    else refresh();
  }

  // ── Event-Bindings ────────────────────────────────────────────────────────

  // Scrubber drag (klick + drag auf der Track-Bar = Scrubber bewegen,
  // EXCLUDIVE der Klicks auf Marker)
  trackEl.addEventListener("mousedown", (e) => {
    if (!_enabled) return;
    if (e.target.closest(".timeline-marker")) {
      // wird vom marker-handler übernommen (siehe unten)
      return;
    }
    e.preventDefault();
    const anchor = anchorFromClientX(e.clientX);
    setScrubberVisual(anchor);
    if (cb.onScrub) cb.onScrub(anchor);
    _dragging = { type: "scrubber" };
  });

  // v0.9.8 — Direkter Drag auf den Scrubber-Handle (Triangle unten).
  // Sitzt außerhalb der Cluster-/Lane-Marker-Zonen → kein Hit-Test-Konflikt
  // mit Markern an Anker 0 % / 100 %.
  const scrubHandleEl = host.querySelector("#tl-scrubber-handle");
  if (scrubHandleEl) {
    scrubHandleEl.addEventListener("mousedown", (e) => {
      if (!_enabled) return;
      e.preventDefault();
      e.stopPropagation();
      const anchor = anchorFromClientX(e.clientX);
      setScrubberVisual(anchor);
      if (cb.onScrub) cb.onScrub(anchor);
      _dragging = { type: "scrubber" };
    });
  }

  // v0.9.3 — Marker-Click/Drag/Rechtsklick arbeiten pro Event (kind+anchor).
  trackEl.addEventListener("mousedown", (e) => {
    if (!_enabled) return;
    const m = e.target.closest(".timeline-marker");
    if (!m) return;
    const kind = m.dataset.kind;
    const anchor = parseFloat(m.dataset.anchor);
    if (!kind || isNaN(anchor)) return;
    e.preventDefault();
    e.stopPropagation();
    _selectedEvent = { kind, anchor };
    if (cb.onSelect) cb.onSelect({ kind, anchor });
    refresh();
    // v0.9.512 — Alt/Option auf einem WERT-Marker: ziehen ändert den WERT
    // statt die Position (Marc-Wunsch 2026-08-14: „wenn ich dann option
    // festhalte, will ich durch verschieben der maus die werte der rotation
    // ändern, statt den keyframe zu verschieben").
    // ⚠️ Auf dem CLUSTER bleibt Alt das Duplizieren aus v0.9.505 — dort gibt
    // es keinen einzelnen Wert, und das Kopieren eines ganzen Keyframes ist
    // die häufigere Geste. Die „Karte"-Lane fehlt bewusst: ein Kartenmittel-
    // punkt ist kein Zahlenwert, den man am Pixel aufziehen kann.
    if (e.altKey && WERT_LANES.includes(kind)) {
      _dragging = { type: "value", kind, anchor,
                    startX: e.clientX, startY: e.clientY, moved: false };
      if (cb.onValueDragStart) cb.onValueDragStart({ kind, anchor });
      return;
    }
    // v0.9.505 — Alt/Option beim Anfassen = duplizieren statt verschieben
    // (das Idiom aus Premiere, Final Cut, After Effects). `startAnchor` bleibt
    // dabei stehen: `anchor` wandert während des Ziehens mit, wir brauchen aber
    // am Ende noch die Stelle, VON der kopiert wird.
    // 26.10.2026 (Beta-Tester, Windows: „das Positionieren eines Keyframes funktioniert nicht immer zuverlässig … hängt vom
    // Glück ab“) — gemessen: ein Klick zum AUSWÄHLEN mit 1–2 px Mauswackeln schob den Keyframe, bis seine Mitte unter dem
    // Zeiger lag (bei 9 px neben der Mitte geklickt: +10 px). Jetzt erst ab ZIEH_SCHWELLE_PX Mausweg, und der Abstand
    // zwischen Greifstelle und Marker-Mitte bleibt beim Ziehen erhalten (kein Sprung beim Anfassen).
    _dragging = { type: "marker", kind, anchor, startAnchor: anchor,
                  moved: false, kopieren: !!e.altKey,
                  startX: e.clientX, greifBar: _trackToBar(anchor) - anchorFromClientX(e.clientX) };
  }, true);

  // v0.9.8 — Doppelklick auf eine LEERE Stelle einer Lane → nur ein
  // einzelner Property-Event in DIESER Lane wird angelegt. Marc-Spec:
  // „man sollte irgendwie durch klick auf die entsprechende zeile der
  // timeline nur für den entsprechenden wert dort einen keyframe setzen
  // können. Oder geht das schon irgendwie? sonst hat man immer den
  // ganzen cluster und muss alles was man nicht braucht rauslöschen."
  trackEl.addEventListener("dblclick", (e) => {
    if (!_enabled) return;
    if (e.target.closest(".timeline-marker")) return;
    // Die Tempo-Spur hat ihre eigene Bedienung — hier würde sonst zusätzlich
    // ein Keyframe entstehen (08.09.2026).
    if (e.target.closest('.timeline-lane[data-kind="tempo"]')) return;
    // In welcher Lane wurde geklickt? (Lane- oder Cluster-Row)
    const laneEl = e.target.closest(".timeline-lane");
    const clusterEl = e.target.closest(".timeline-cluster-row");
    let kind;
    if (laneEl) {
      kind = laneEl.dataset.kind;
    } else if (clusterEl) {
      kind = "__cluster";
    }
    if (!kind) return;
    // Reserve-Lanes (marker/photo) noch nicht implementiert → ignorieren
    if (kind === "marker" || kind === "photo") return;
    // 06.10.2026 (Marc-Log: Doppelklick auf ein Schild öffnete den Editor UND legte „Property-Keyframe gesetzt“ auf den
    // Undo-Stapel) — nur Kamera-Spuren und die Cluster-Zeile legen Keyframes an; Schilder, Overlays, Ton, Medien haben
    // ihre eigene Bedienung.
    if (kind !== "__cluster" && !["pitch", "bearing", "zoom", "center", "position"].includes(kind)) return;
    e.preventDefault();
    e.stopPropagation();
    // v0.9.511 — die Maus zeigt auf eine Stelle der LEISTE, gespeichert wird
    // die Stelle im TRACK.
    const anchor = _barToTrack(anchorFromClientX(e.clientX));
    if (cb.onCreateSingle) cb.onCreateSingle({ kind, anchor });
  });

  trackEl.addEventListener("contextmenu", (e) => {
    if (!_enabled) return;
    const m = e.target.closest(".timeline-marker");
    if (!m) return;
    const kind = m.dataset.kind;
    const anchor = parseFloat(m.dataset.anchor);
    if (!kind || isNaN(anchor)) return;
    e.preventDefault();
    // 30.11.2026 (Nutzerwunsch: „Ich lösche oft aus Versehen einen Cluster, weil ich einen Rechtsklick mache“) — der
    // Rechtsklick löscht nie mehr sofort: er öffnet ein kleines Menü mit „Löschen“ (wie bei Tempo, Gruppen, Overlays).
    // Klick daneben oder Escape schließt es, ohne dass etwas passiert.
    _menueZeigen(e, [
      { text: kind === "__cluster" ? tlT("animator.timeline.menu_cluster_loeschen", "Alle Keyframes an dieser Stelle löschen")
                                   : tlT("animator.timeline.menu_loeschen", "Keyframe löschen"),
        gefaehrlich: true, tun: () => { if (cb.onDelete) cb.onDelete({ kind, anchor }); } },
    ]);
  });

  const ZIEH_SCHWELLE_PX = 4;   // 26.10.2026 — unterhalb davon ist das Anfassen eines Markers ein Klick (Auswahl)
  // Globale mouse-move/up für drag
  _win("mousemove", (e) => {
    if (!_dragging || !_enabled) return;
    // v0.9.512 — Wert-Ziehen rechnet in PIXELN, nicht in Ankern.
    if (_dragging.type === "value") {
      _dragging.moved = true;
      if (cb.onValueDrag) {
        cb.onValueDrag({
          kind: _dragging.kind, anchor: _dragging.anchor,
          dx: e.clientX - _dragging.startX,
          dy: _dragging.startY - e.clientY,      // nach oben = mehr
          fein: !!e.shiftKey,
        });
      }
      return;
    }
    if (_dragging.type === "marker" && !_dragging.moved && Math.abs(e.clientX - _dragging.startX) < ZIEH_SCHWELLE_PX) return;
    const barPos = anchorFromClientX(e.clientX);
    // Der Scrubber lebt auf der Leiste, ein Keyframe im Track (v0.9.511).
    const anchor = _dragging.type === "marker"
      ? _barToTrack(Math.max(0, Math.min(1, barPos + (_dragging.greifBar || 0)))) : barPos;
    if (_dragging.type === "scrubber") {
      setScrubberVisual(anchor);
      if (cb.onScrub) cb.onScrub(anchor);
    } else if (_dragging.type === "marker") {
      _dragging.moved = true;
      // v0.9.3: nur DIESEN einen Event bewegen (kind+oldAnchor identifiziert ihn).
      // v0.9.4: bei kind="__cluster" bewegt der Caller (module.js) alle 4
      //         Properties am Anker zusammen.
      // v0.9.505: beim Duplizieren bleibt das Original, wo es ist — hier wird
      // also NICHTS gespeichert. Der Marker wandert nur als Vorschau mit; beim
      // Loslassen stellt `refresh()` ihn zurück und die Kopie entsteht.
      if (!_dragging.kopieren && cb.onAnchorChange) {
        cb.onAnchorChange({ kind: _dragging.kind, anchor: _dragging.anchor }, anchor);
      }
      // Marker visuell verschieben + dataset.anchor für den nächsten
      // Move-Tick mitziehen. Bei Cluster-Drag werden ALLE Marker am
      // selben Anker (Cluster + alle Lane-Marker) bewegt.
      let sel;
      if (_dragging.kind === "__cluster") {
        sel = `.timeline-marker[data-anchor="${_dragging.anchor}"]`;
      } else {
        sel = `.timeline-marker[data-kind="${_dragging.kind}"][data-anchor="${_dragging.anchor}"]`;
      }
      const els = trackEl.querySelectorAll(sel);
      els.forEach(m => {
        m.style.left = _anchorToPct(_trackToBar(anchor)) + "%";
        m.dataset.anchor = String(anchor);
        if (_dragging.kopieren) m.classList.add("is-copying");
      });
      _dragging.anchor = anchor;
      // Beim Duplizieren die Auswahl NICHT mitziehen — sie gehört noch dem
      // Original, bis die Kopie wirklich existiert.
      if (!_dragging.kopieren) _selectedEvent = { kind: _dragging.kind, anchor };
    }
  });
  _win("mouseup", () => {
    if (_dragging) {
      // Nach Drag-Ende einmal refresh, damit Marker-Reihenfolge + tooltips
      // konsistent sind. Bei Scrubber-Drag-Ende informieren wir den Caller,
      // damit der die volle Track-Linie wiederherstellen kann.
      const wasScrubber = _dragging.type === "scrubber";
      const kopie = (_dragging.type === "marker" && _dragging.kopieren
                     && _dragging.moved) ? _dragging : null;
      const wertZug = _dragging.type === "value" ? _dragging : null;   // v0.9.512
      _dragging = null;
      if (wertZug) {
        if (cb.onValueDragEnd) cb.onValueDragEnd({ kind: wertZug.kind, anchor: wertZug.anchor,
                                                   geaendert: !!wertZug.moved });
        refresh();
        return;
      }
      refresh();   // stellt das Original zurück — es wurde nie bewegt
      if (kopie && cb.onEventCopy) {
        cb.onEventCopy({ kind: kopie.kind, anchor: kopie.startAnchor },
                       kopie.anchor);
      }
      if (wasScrubber && cb.onScrubEnd) cb.onScrubEnd(_barToTrack(_scrubAnchor));
    }
  });

  // Action-Buttons
  btnSnap.addEventListener("click", () => {
    if (!_enabled || !cb.onSnapshot) return;
    // ⚠️ v0.9.511 — `_scrubAnchor` ist eine LEISTEN-Position; ein Keyframe
    // speichert einen TRACK-Anker. Ohne Umrechnung landete der Keyframe um
    // genau die Hold-Stauchung neben dem Scrubber (Marc: „wenn Du hier
    // Keyframe klickst, dann erscheint der nicht an der Stelle, wo der
    // Scrubber steht").
    cb.onSnapshot(_barToTrack(_scrubAnchor));
  });
  btnPlay.addEventListener("click", () => {
    if (!_enabled || !cb.onRunPreview) return;
    cb.onRunPreview(!_isPlaying);
  });

  function setPlaying(isPlaying) {
    _isPlaying = !!isPlaying;
    if (_isPlaying) {
      btnPlay.classList.add("is-playing");
      btnPlay.querySelector("span").textContent = tlT('animator.timeline.stop', 'Stopp');
      btnPlay.firstChild.textContent = "⏸ ";
    } else {
      btnPlay.classList.remove("is-playing");
      btnPlay.querySelector("span").textContent = tlT('animator.timeline.play', 'Probe-Lauf');
      btnPlay.firstChild.textContent = "▶ ";
    }
  }

  // v0.8.6: Button-Text um Speed erweitern wenn > 1x
  function setPlayingSpeed(speed) {
    if (!_isPlaying) return;
    const span = btnPlay.querySelector("span");
    if (!span) return;
    if (speed && speed > 1) {
      span.textContent = tlT('animator.timeline.stop', 'Stopp') + " (" + speed + "×)";
    } else {
      span.textContent = tlT('animator.timeline.stop', 'Stopp');
    }
  }
  btnFahrtNeu.addEventListener("click", () => {
    if (!_enabled || !cb.onFahrtNeu) return;
    cb.onFahrtNeu();
  });
  btnClear.addEventListener("click", () => {
    if (!_enabled || !cb.onClearAll) return;
    cb.onClearAll();
  });

  // v0.9.11 — Voller-Track-Toggle. State + Initial-Wert kommen vom Caller
  // via opts.getFullTrack() (für Restore aus Settings) und onChange-Callback.
  const cbFullTrack = host.querySelector("#tl-cb-fulltrack");
  if (cbFullTrack) {
    if (cb.getFullTrack) {
      try { cbFullTrack.checked = !!cb.getFullTrack(); } catch (_) {}
    }
    cbFullTrack.addEventListener("change", () => {
      if (cb.onFullTrackChange) cb.onFullTrackChange(!!cbFullTrack.checked);
    });
  }

  // 25.10.2026 — Vorschau-Qualität: wie in den Einstellungen (preview_quality). Die Karte wird danach neu aufgebaut —
  // wie beim Umstellen in den Einstellungen über ein Neuladen der Oberfläche (alles ist gespeichert).
  const selVorschau = host.querySelector("#tl-sel-vorschau");
  if (selVorschau) {
    try { selVorschau.value = (typeof window.rzPreviewQuality === "function") ? window.rzPreviewQuality() : "voll"; } catch (_) {}
    selVorschau.addEventListener("change", async () => {
      const q = selVorschau.value;
      try { if (typeof saveSettings === "function") await saveSettings({ preview_quality: q }, { immediate: true }); } catch (_) {}
      try { if (typeof toast === "function") toast(tlT("animator.timeline.vorschau_neu", "Vorschau wird mit dem neuen Detailgrad aufgebaut …"), "info", 1500); } catch (_) {}
      setTimeout(() => { window.location.reload(); }, 500);
    });
  }

  // v0.9.15 — KF-Pins-Toggle (analog Voller-Track-Toggle).
  const cbKfPins = host.querySelector("#tl-cb-kfpins");
  if (cbKfPins) {
    if (cb.getShowKfPins) {
      try { cbKfPins.checked = !!cb.getShowKfPins(); } catch (_) {}
    }
    cbKfPins.addEventListener("change", () => {
      if (cb.onShowKfPinsChange) cb.onShowKfPinsChange(!!cbKfPins.checked);
    });
  }

  // v0.8.11 — Track-Fraction (0..1) signalisiert den Übergang Anim→Hold.
  // Anim-Phase: 0..tf, Hold-Phase: tf..1. tf=1 = keine Hold-Phase
  // (Trenner unsichtbar).
  const animEndEl = host.querySelector("#tl-anim-end");
  const holdRegionEl = host.querySelector("#tl-hold-region");
  // v0.9.59 — Intro-Visuals (links auf der Timeline, Spiegel zur Hold-Region)
  const animStartEl = host.querySelector("#tl-anim-start");
  const introRegionEl = host.querySelector("#tl-intro-region");
  // v0.9.51 (Marc-Korrektur): Hold-Trenner ist NICHT mehr an _trimEnd gepegt
  // (das war v0.9.48 → falsch). Trim und Hold sind semantisch UNABHÄNGIG:
  //   - Trim-Handles = welche Track-Position gerendert wird (Track-Anker)
  //   - Hold-Trenner = wo in der ZEIT die Anim-Phase endet (= tf = dur/total)
  // Beide sitzen auf der gleichen Timeline (0..1 über anim+hold Gesamtzeit)
  // aber an unterschiedlichen Stellen. Bei neuem Projekt mit hold=5s,
  // trim=[0,1] sitzt der Trenner z.B. bei 0.75 (= 15s/20s), die Trim-Handles
  // bei 0 und 1. So sieht man den Hold-Block grafisch auch wenn der ganze
  // Track gerendert wird.
  // Trenner ist weiterhin NICHT draggable — Hold-Dauer ändert man am
  // Hold-Slider (v0.9.48-Design bleibt).
  let _hasHold = false;
  let _hasIntro = false;
  let _trackFraction = 1.0;   // tf: Position wo Anim endet, Hold beginnt
  let _introFraction = 0.0;   // ti: Position wo Intro endet, Anim beginnt
  // v0.9.59 — setTrackFraction nimmt jetzt zwei Argumente: tf (Anim-Ende) + ti (Intro-Ende)
  function setTrackFraction(tf, ti) {
    _ovGeometrieMelden();
    const f = Math.max(0, Math.min(1, parseFloat(tf) || 1));
    const i = Math.max(0, Math.min(f, parseFloat(ti) || 0));
    _trackFraction = f;
    _introFraction = i;
    _hasHold = f < 0.9999;
    _hasIntro = i > 0.0001;
    _renderHoldUi();
    _renderIntroUi();
    // Bei tf/ti-Änderung müssen die Trim-Handles ihre visuelle Position neu rechnen
    setTrimVisual(_trimStart, _trimEnd);
    // ⚠️ v0.9.511 — und die Keyframe-Marker ebenso: seit sie über `_trackToBar`
    // gezeichnet werden, hängt ihre Pixelposition an tf/ti. Vorher saßen sie
    // auf ihrem rohen Anker und überlebten eine Phasen-Änderung unbeschadet;
    // ohne dieses `refresh()` blieben sie stehen, während Griffe und Scrubber
    // wanderten — ein frisch gesetzter Keyframe erschien dann sichtbar neben
    // dem Scrubber, obwohl sein Anker exakt stimmte (Marc, 2026-08-14).
    // 14.09.2026: nicht mehr sofort, sondern als EIN Durchlauf zum nächsten
    // Bild — zusammen mit setEtappen/setGruppen desselben Tastendrucks.
    _zeichnenPlanen(true);
  }
  function _renderHoldUi() {
    // Hold-Trenner + Region sitzen visuell am rechten Trim-Handle (= ti + trim_end * (tf-ti)).
    const tf = _trackFraction || 1.0;
    const ti = _introFraction || 0.0;
    const holdStart = ti + _trimEnd * (tf - ti);
    if (animEndEl) {
      animEndEl.style.display = _hasHold ? "" : "none";
      animEndEl.style.left = _anchorToPct(holdStart) + "%";
    }
    if (holdRegionEl) {
      if (!_hasHold) {
        holdRegionEl.style.display = "none";
      } else {
        holdRegionEl.style.display = "";
        holdRegionEl.style.left = _anchorToPct(holdStart) + "%";
        holdRegionEl.style.width = Math.max(0, (1 - holdStart) * _viewZoom * 100).toFixed(2) + "%";
      }
    }
  }
  function _renderIntroUi() {
    // v0.9.59 — Intro-Trenner + Region sitzen visuell am LINKEN Trim-Handle
    // (= ti + trim_start * (tf-ti)). Intro-Region 0..left_trim_handle.
    // Analog zu Hold-Region rechts.
    const tf = _trackFraction || 1.0;
    const ti = _introFraction || 0.0;
    const introEnd = ti + _trimStart * (tf - ti);
    if (animStartEl) {
      animStartEl.style.display = _hasIntro ? "" : "none";
      animStartEl.style.left = _anchorToPct(introEnd) + "%";
    }
    if (introRegionEl) {
      if (!_hasIntro) {
        introRegionEl.style.display = "none";
      } else {
        introRegionEl.style.display = "";
        // v0.9.125 — Zoom-aware: linke Kante = -_viewOffset relativ, Breite = introEnd-Anteil im Window
        introRegionEl.style.left = _anchorToPct(0) + "%";
        introRegionEl.style.width = Math.max(0, introEnd * _viewZoom * 100).toFixed(2) + "%";
      }
    }
  }

  // ── v0.9.125: Timeline-Zoom-Controls ─────────────────────────────────────
  const zoomLabelEl = host.querySelector("#tl-zoom-label");
  const zoomInBtn   = host.querySelector("#tl-zoom-in");
  const zoomOutBtn  = host.querySelector("#tl-zoom-out");
  const zoomResetBtn= host.querySelector("#tl-zoom-reset");
  const scrollbarEl     = host.querySelector("#tl-scrollbar");
  const scrollbarThumbEl= host.querySelector("#tl-scrollbar-thumb");
  function _updateZoomLabel() {
    if (zoomLabelEl) zoomLabelEl.textContent = (_viewZoom < 2 ? _viewZoom.toFixed(0) : _viewZoom.toFixed(0)) + "×";
    if (zoomResetBtn) zoomResetBtn.style.opacity = (_viewZoom > 1) ? "1" : "0.4";
  }
  // v0.9.126 — Scrollbar darstellen wenn Zoom > 1
  function _updateScrollbar() {
    if (!scrollbarEl || !scrollbarThumbEl) return;
    if (_viewZoom <= 1) {
      scrollbarEl.style.display = "none";
      return;
    }
    scrollbarEl.style.display = "";
    const widthPct = (_viewWindow() * 100).toFixed(2);
    const leftPct  = (_viewOffset * 100).toFixed(2);
    scrollbarThumbEl.style.width = widthPct + "%";
    scrollbarThumbEl.style.left  = leftPct + "%";
  }
  function _applyZoom(newZoom, focusAnchor) {
    const oldZoom = _viewZoom;
    _viewZoom = Math.max(TL_ZOOM_MIN, Math.min(TL_ZOOM_MAX, newZoom));
    if (_viewZoom <= 1) {
      _viewZoom = 1;
      _viewOffset = 0;
    } else if (focusAnchor != null) {
      // Zentrum-Anchor halten: neuer Offset so dass focusAnchor in der Mitte des Fensters landet
      _viewOffset = _clampViewOffset(focusAnchor - _viewWindow() / 2);
    } else {
      // Kein Fokus → bisheriges Zentrum halten
      const oldCenter = _viewOffset + (1 / oldZoom) / 2;
      _viewOffset = _clampViewOffset(oldCenter - _viewWindow() / 2);
    }
    _updateZoomLabel();
    refresh();
    setScrubberVisual(_scrubAnchor);
    setTrimVisual(_trimStart, _trimEnd);
    _updateScrollbar();
  }
  if (zoomInBtn)  zoomInBtn.addEventListener("click", () => _applyZoom(_viewZoom * 2, _scrubAnchor));
  if (zoomOutBtn) zoomOutBtn.addEventListener("click", () => _applyZoom(_viewZoom / 2, _scrubAnchor));
  if (zoomLabelEl) zoomLabelEl.addEventListener("click", () => _applyZoom(1));
  if (zoomResetBtn) zoomResetBtn.addEventListener("click", () => _applyZoom(1));

  // v0.9.126 — Scrollbar-Drag: Thumb verschieben zum Pannen
  if (scrollbarEl && scrollbarThumbEl) {
    let _sbDrag = null;
    scrollbarThumbEl.addEventListener("mousedown", (e) => {
      if (_viewZoom <= 1) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = scrollbarEl.getBoundingClientRect();
      _sbDrag = {
        startX: e.clientX,
        startOffset: _viewOffset,
        trackWidth: rect.width,
      };
      document.body.style.cursor = "grabbing";
    });
    // Click auf leeren Bereich der Scrollbar = dort hinspringen
    scrollbarEl.addEventListener("mousedown", (e) => {
      if (_viewZoom <= 1 || e.target === scrollbarThumbEl) return;
      e.preventDefault();
      const rect = scrollbarEl.getBoundingClientRect();
      const fracClick = (e.clientX - rect.left) / Math.max(1, rect.width);
      // Center thumb at click
      _viewOffset = _clampViewOffset(fracClick - _viewWindow() / 2);
      refresh();
      setScrubberVisual(_scrubAnchor);
      setTrimVisual(_trimStart, _trimEnd);
      _updateScrollbar();
    });
    _win("mousemove", (e) => {
      if (!_sbDrag) return;
      const dx = e.clientX - _sbDrag.startX;
      const dxFrac = dx / Math.max(1, _sbDrag.trackWidth);
      _viewOffset = _clampViewOffset(_sbDrag.startOffset + dxFrac);
      refresh();
      setScrubberVisual(_scrubAnchor);
      setTrimVisual(_trimStart, _trimEnd);
      _updateScrollbar();
    });
    _win("mouseup", () => {
      if (_sbDrag) { _sbDrag = null; document.body.style.cursor = ""; }
    });
  }

  // v0.9.505 — ⌘C / ⌘V für Keyframes. Für weite Wege auf der Zeitleiste, wo
  // Ziehen unpraktisch ist: Marker auswählen, kopieren, Abspielkopf setzen,
  // einfügen.
  //
  // ⚠️ Nur zugreifen, wenn die Zeitleiste wirklich aktiv ist UND der Fokus
  // nicht in einem Eingabefeld steht — sonst klaut das Werkzeug dem Nutzer das
  // normale Kopieren von Text. Aus demselben Grund `capture: false`: Felder
  // dürfen zuerst.
  _win("keydown", (e) => {
    if (!_enabled) return;
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
    const k = (e.key || "").toLowerCase();
    if (k !== "c" && k !== "v") return;
    const a = document.activeElement;
    if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA"
              || a.isContentEditable)) return;
    // Nur reagieren, wenn die Zeitleiste sichtbar ist — der Nutzer könnte in
    // einem ganz anderen Modul sein, während der Animator im Hintergrund lebt.
    if (!host || !host.offsetParent) return;
    if (k === "c") {
      if (!_selectedEvent || !cb.onEventClipboardCopy) return;
      e.preventDefault();
      cb.onEventClipboardCopy(_selectedEvent);
    } else {
      if (!cb.onEventClipboardPaste) return;
      e.preventDefault();
      cb.onEventClipboardPaste(_barToTrack(_scrubAnchor));   // v0.9.511: Track-Anker
    }
  });

  // v0.9.127 — Mausrad/Touchpad-Handler
  //   Ctrl/Cmd + Wheel        = Zoom in/out, zentriert auf Maus
  //   Touchpad 2-Finger horizontal (deltaX) ODER Shift/Alt + Wheel = Pan
  //   (kein Modifier + vertikales Scrollen = normal durchlassen für Page-Scroll)
  const wheelEl = host.querySelector(".timeline-bar");
  if (wheelEl) {
    wheelEl.addEventListener("wheel", (e) => {
      if (!_enabled) return;
      // Ctrl/Cmd → Zoom
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const focus = anchorFromClientX(e.clientX);
        const factor = e.deltaY < 0 ? 1.25 : 0.8;
        _applyZoom(_viewZoom * factor, focus);
        return;
      }
      // Touchpad 2-Finger horizontal (= deltaX dominiert) → Pan auch ohne Modifier.
      // Plus Shift/Alt + Wheel als expliziter Pan-Trigger (Maus-Variante).
      const absX = Math.abs(e.deltaX);
      const absY = Math.abs(e.deltaY);
      const touchpadHorizontal = absX > absY && absX > 0.5;
      const modifierPan = e.shiftKey || e.altKey;
      if (touchpadHorizontal || modifierPan) {
        if (_viewZoom <= 1) return;  // kein Pan möglich ohne Zoom
        e.preventDefault();
        // Bei Modifier: deltaY auswerten (klassisches Maus-Wheel ohne X).
        // Bei Touchpad: deltaX direkt.
        const raw = touchpadHorizontal ? e.deltaX : (e.deltaY || e.deltaX);
        const delta = raw / 800 * _viewWindow();
        _viewOffset = _clampViewOffset(_viewOffset + delta);
        refresh();
        setScrubberVisual(_scrubAnchor);
        setTrimVisual(_trimStart, _trimEnd);
        _updateScrollbar();
      }
    }, { passive: false });
  }

  // Pan via Mittlere-Maus-Drag oder Shift+Drag im Overlay
  let _panDrag = null;
  if (overlayEl) {
    overlayEl.addEventListener("mousedown", (e) => {
      // Nur bei middle-mouse oder shift+left auf leerer Area pannen
      if (_viewZoom <= 1) return;
      const isPan = e.button === 1 || (e.button === 0 && e.shiftKey);
      if (!isPan) return;
      e.preventDefault();
      const rect = overlayEl.getBoundingClientRect();
      _panDrag = { startX: e.clientX, startOffset: _viewOffset, width: rect.width };
    });
  }
  _win("mousemove", (e) => {
    if (!_panDrag) return;
    const dx = e.clientX - _panDrag.startX;
    const dxFrac = dx / Math.max(1, _panDrag.width);
    _viewOffset = _clampViewOffset(_panDrag.startOffset - dxFrac * _viewWindow());
    refresh();
    setScrubberVisual(_scrubAnchor);
    setTrimVisual(_trimStart, _trimEnd);
    _updateScrollbar();
  });
  _win("mouseup", () => { _panDrag = null; });

  _updateZoomLabel();
  _updateScrollbar();

  // Initial render
  _tempoBinden();   // 08.09.2026 — Bedienung der Tempo-Spur
  refresh();
  updateStatusLabel();

  // v0.9.11 — Voller-Track-Toggle programmatisch setzen (für Settings-Restore)
  function setFullTrack(on) {
    if (cbFullTrack) cbFullTrack.checked = !!on;
  }
  // v0.9.15 — KF-Pins-Toggle programmatisch setzen (für Settings-Restore)
  function setShowKfPins(on) {
    if (cbKfPins) cbKfPins.checked = !!on;
  }

  // v0.9.41 — Trim-API
  function setTrim(start, end) {
    _ovGeometrieMelden();
    setTrimVisual(start, end);
  }

  // v0.9.511 — Umrechnung nach außen geben. Wer einen Keyframe, ein Schild
  // oder einen Foto-Pin anfasst, arbeitet mit TRACK-Ankern; wer den Scrubber
  // oder die Zeit meint, mit LEISTEN-Positionen.
  // ⚠️ `getScrubber`/`setScrubber` sprechen seit v0.9.511 in TRACK-Ankern —
  // dieselbe Größe wie Keyframes, Schilder, Foto-Pins und die Trim-Griffe.
  // Das ist die Größe, die fast jeder Aufrufer meint. Wer wirklich die
  // Position auf der LEISTE braucht (Zeit, inkl. Intro und Hold), nimmt
  // ausdrücklich `getScrubberBar`/`setScrubberBar`: das sind der Probe-Lauf,
  // der Schnappschuss (er braucht die Sekunde) und der Zwischenspeicher
  // beim Modul-Wechsel.
  function getScrubberTrack() { return _barToTrack(_scrubAnchor); }
  function setScrubberTrack(a) { setScrubberVisual(_trackToBar(a)); }

  return {
    destroy: () => { try { if (_medienPop) { _medienPop.remove(); _medienPop = null; } } catch (_) {}
      for (const [ev, fn] of _winListeners.splice(0)) { try { window.removeEventListener(ev, fn); } catch (_) {} }
      // 01.10.2026 — Menü und Kurven-Dialog hängen am body: beim Modulwechsel mit abräumen
      try { _menueSchliessen(); } catch (_) {} try { _closeEasingModal(); } catch (_) {} },
    setEtappen,
    trackToBar: _trackToBar,
    barToTrack: _barToTrack,
    getScrubberTrack,
    setStatusHint,
    setScrubberTrack,
    // 14.09.2026: `refresh` von außen meldet EINEN Durchlauf zum nächsten Bild
    // an (setTimelineEvents ruft es direkt nach setTrackFraction/setGruppen);
    // `flush` zeichnet Angemeldetes sofort — für Aufrufer, die das DOM gleich
    // brauchen. Die Getter antworten immer aus dem Zustand.
    refresh: () => _zeichnenPlanen(true),
    flush: _zeichnenJetzt,
    setScrubber: setScrubberTrack,
    setSelected,
    setEnabled,
    setPlaying,
    setPlayingSpeed,
    setTrackFraction,
    getTrackFraction: () => ({ tf: _trackFraction, ti: _introFraction }),
    setFullTrack,
    setShowKfPins,
    setTrim,
    getTrim: () => ({ start: _trimStart, end: _trimEnd }),
    setVideoAb,
    getVideoAb: () => _videoAbHalt,
    setVideoBis,
    getVideoBis: () => _videoBisHalt,
    isPlaying: () => _isPlaying,
    getScrubber: getScrubberTrack,
    getScrubberBar: () => _scrubAnchor,
    setScrubberBar: setScrubberVisual,
    updateStatusLabel,
    setTempo,
    getTempo: () => _tempo.slice(),
    getScrubAnchor: () => _scrubAnchor,
    setGruppen,
    getGruppen: () => _gruppenZeilen.map(z => z.slice()),
    setOverlays,
    getOverlays: () => _ovGruppe.get(),
    setSchilder,
    getSchilder: () => _sgGruppe.get(),
    setMedien, getMedien: () => _medien.slice(),
    setTon,
    getTon: () => _tonGruppe.get(),
    setHoehe,
    getHoehe: () => (_hoehe ? _hoehe.slice() : null),
    getSpurFaktor: () => _tlS(),
    setSpurFaktor: (v) => { _tlSSetzen(+v || 1, true); _zeichnenPlanen(true); },
  };
}

// Mini-i18n-Wrapper: nutzt t() wenn vorhanden, sonst Fallback-Text.
// (Manche frühe Mounts feuern bevor i18n bereit ist — sicherer als
// direkter Aufruf zu t().)
function tlT(key, fallback) {
  try {
    if (typeof t === "function") {
      const s = t(key);
      if (s && s !== key) return s;
    }
  } catch (_) {}
  return fallback;
}
