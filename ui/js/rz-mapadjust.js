/* Reisezoom GPS Studio — Karten-Optik (05.09.2026, Beta-Tester: „kann der
 * Kontrastregler auch auf die anderen zu hellen Karten angepasst werden?").
 * Vorher nur die amtlichen Luftbilder (rz-raster-*). Jetzt:
 *   Raster-Stile (Luftbilder, OSM, OpenTopoMap, …) → raster-*-Paint auf jeder
 *     Ebene, deren Name mit „rz-raster" beginnt (der Blue-Marble-Untergrund
 *     bleibt unberührt).
 *   Vektor-Stile (OpenFreeMap, MapTiler) → Helligkeit über eine Abdunkel-Ebene
 *     (rz-dim) direkt unter Strecke und Overlays. Sättigung/Kontrast/Farbton
 *     gibt es dort nicht (kein Raster).
 * In ui/index.html geladen und in core/animator.py ins Render-HTML eingebettet —
 * eine Quelle, Vorschau und Video gleich. */
(function () {
  const DEF = { sat: 25, con: 8, bri: 0, hue: 0 }, LIM = { sat: 100, con: 100, bri: 100, hue: 180 };
  function norm(adj, def) {
    const out = Object.assign({}, DEF, def || {});
    if (adj && typeof adj === "object") for (const k of Object.keys(out)) { const v = parseFloat(adj[k]); if (isFinite(v)) out[k] = v; }
    for (const k of Object.keys(out)) out[k] = Math.max(-LIM[k], Math.min(LIM[k], out[k]));
    return out;
  }
  function paint(a) {
    const p = {};
    if (a.sat) p["raster-saturation"] = +(a.sat / 100).toFixed(3);
    if (a.con) p["raster-contrast"] = +(a.con / 100).toFixed(3);
    if (a.bri > 0) p["raster-brightness-min"] = +(a.bri / 100 * 0.5).toFixed(3);
    if (a.bri < 0) p["raster-brightness-max"] = +(1 + a.bri / 100 * 0.5).toFixed(3);
    if (a.hue) p["raster-hue-rotate"] = +a.hue.toFixed(1);
    return p;
  }
  const ALL = { "raster-saturation": 0, "raster-contrast": 0, "raster-brightness-min": 0, "raster-brightness-max": 1, "raster-hue-rotate": 0 };
  const WORLD = { type: "Feature", geometry: { type: "Polygon", coordinates: [[[-180, -85.06], [180, -85.06], [180, 85.06], [-180, 85.06], [-180, -85.06]]] } };
  /** Erste eigene Ebene (Strecke, Ghost, Schwarm, Schilder) — die Abdunklung liegt darunter. */
  function firstOwnLayer(layers) {
    for (const l of layers) {
      const id = l.id;
      if (/^(preview-|track|mtrack|schwarm|anim-|ghost|dot-|rz-ov-|rz-north|rz-sign)/.test(id)) return id;
    }
    return undefined;
  }
  /** 27.10.2026 — MapTiler-Stil? Deren Bedingungen verbieten, Karteninhalte zu verändern („manipulate or modify map
   *  content, in the form of vectors, pixels“): Schärfe, Dunst und Abdunkeln bleiben bei MapTiler aus. Linie,
   *  Beschriftung und Einblendungen ÜBER der Karte sind normale Nutzung. */
  function istMapTiler(map) {
    try {
      const src = (map.getStyle() || {}).sources || {};
      return Object.values(src).some((q) => /api\.maptiler\.com/.test(String((q && q.url) || "") + " " + ((q && q.tiles) || []).join(" ")));
    } catch (_) { return false; }
  }
  window.rzIstMapTiler = istMapTiler;
  /** Live anwenden. `hasRaster` wird aus dem Stil gelesen: Raster → Paint, sonst Abdunkel-Ebene. */
  function applyAdjust(map, adj, def) {
    if (!map || !map.getStyle) return;
    if (istMapTiler(map)) { try { if (map.getLayer("rz-dim")) map.removeLayer("rz-dim"); } catch (_) {} return; }
    const a = norm(adj, def), p = paint(a);
    let layers = [];
    try { layers = (map.getStyle() || {}).layers || []; } catch (_) { return; }
    let hasRaster = false;
    // 07.09.2026 (Marc, Teneriffa-Schwarm: „die Regler funktionieren nicht mehr" — in der
    // Übersicht liegt nur Sentinel, die Landesdienste blenden erst ab Zoom 12 ein): Sentinel
    // bekommt die Regler als ABWEICHUNG vom Werk (Werk 25/8/0/0 = Sentinel unverändert, sonst
    // wurde das Meer schwarz, 05.09.). Beide Ebenen bewegen sich damit gleichsinnig.
    const d = Object.assign({}, DEF, def || {});
    const pSen = paint(norm({ sat: a.sat - d.sat, con: a.con - d.con, bri: a.bri - d.bri, hue: a.hue - d.hue }, { sat: 0, con: 0, bri: 0, hue: 0 }));
    for (const l of layers) {
      if (l.type !== "raster" || !l.id.startsWith("rz-raster")) continue;
      hasRaster = true;
      const pp = (l.id === "rz-raster-sentinel") ? pSen : p;
      for (const k of Object.keys(ALL)) { try { map.setPaintProperty(l.id, k, (k in pp) ? pp[k] : ALL[k]); } catch (_) {} }
    }
    // 17.09.2026 — Relief (Hillshade-Ebene rz-hillshade, nur im Luftbild-Stapel): adj.relief 0…100
    if (adj && typeof adj === "object" && adj.relief !== undefined && map.getLayer("rz-hillshade")) {
      const rel = Math.max(0, Math.min(100, parseFloat(adj.relief) || 0));
      const mx = (typeof window.__rzReliefMax === "number") ? window.__rzReliefMax : 0.8;
      try { map.setLayoutProperty("rz-hillshade", "visibility", rel > 0 ? "visible" : "none"); } catch (_) {}
      try { map.setPaintProperty("rz-hillshade", "hillshade-exaggeration", +(rel / 100 * mx).toFixed(3)); } catch (_) {}
    }
    // 23.10.2026 — Schlagschatten (Ebene rz-schatten, nur im Luftbild-Stapel): adj.schatten 0…100
    if (adj && typeof adj === "object" && adj.schatten !== undefined && map.getLayer("rz-schatten")) {
      const sch = Math.max(0, Math.min(100, parseFloat(adj.schatten) || 0));
      const mx = (typeof window.RZ_SCHATTEN_MAX === "number") ? window.RZ_SCHATTEN_MAX : 0.85;
      try { map.setLayoutProperty("rz-schatten", "visibility", sch > 0 ? "visible" : "none"); } catch (_) {}
      try { map.setPaintProperty("rz-schatten", "raster-opacity", +(sch / 100 * mx).toFixed(3)); } catch (_) {}
    }
    // 25.10.2026 — Farbkorrektur (adj.grade 0…100) steckt in den Kacheln der Weiche (`?g=`, core/farbkorrektur.py):
    // ändert sie sich, holt die Karte die Luftbild-Kacheln neu. Vorher eine Leinwand-Ebene, die auf Apple-Grafik jedes
    // Bild ausbremste (Marc, MacBook: „im Animator ruckelt alles“).
    if (adj && typeof adj === "object" && adj.grade !== undefined && typeof window.rzMitFarbe === "function") {
      const g = typeof window.rzOrthoFarbe === "function" ? window.rzOrthoFarbe(adj) : 0;
      for (const l of layers) {
        if (l.type !== "raster" || !l.id.startsWith("rz-raster")) continue;
        try {
          const src = map.getSource(l.source);
          const alt = src && Array.isArray(src.tiles) ? src.tiles : null;
          if (!alt || !alt.length || !alt.every(u => /\/tile\//.test(u))) continue;   // nur Kacheln der Weiche
          // 26.10.2026 — Nachschärfen nur auf den Landesluftbildern (nicht Sentinel-2: 10 m/px, da würde nur Rauschen lauter)
          const sch = (l.id !== "rz-raster-sentinel" && typeof window.rzMitSchaerfe === "function" && typeof window.rzOrthoSchaerfe === "function")
            ? window.rzOrthoSchaerfe(adj) : null;
          // 28.11.2026 — Winter: Schnee ab Höhe (`w=`) auf allen Luftbild-Ebenen der Weiche, auch Sentinel-2
          const w = typeof window.rzOrthoSchnee === "function" ? window.rzOrthoSchnee(adj) : 0;
          const neu = alt.map(u => { let f = window.rzMitFarbe(u, g); if (sch != null) f = window.rzMitSchaerfe(f, sch);
                                     return typeof window.rzMitSchnee === "function" ? window.rzMitSchnee(f, w) : f; });
          if (neu.join("|") !== alt.join("|") && typeof src.setTiles === "function") src.setTiles(neu);
        } catch (_) {}
      }
    }
    const op = hasRaster ? 0 : Math.min(0.85, Math.abs(a.bri) / 100 * 0.8);
    const color = a.bri < 0 ? "#000000" : "#ffffff";
    try {
      if (op <= 0) { if (map.getLayer("rz-dim")) map.removeLayer("rz-dim"); return; }
      if (!map.getSource("rz-dim")) map.addSource("rz-dim", { type: "geojson", data: WORLD });
      if (!map.getLayer("rz-dim")) map.addLayer({ id: "rz-dim", type: "fill", source: "rz-dim", paint: { "fill-color": color, "fill-opacity": op } }, firstOwnLayer(layers));
      else { map.setPaintProperty("rz-dim", "fill-color", color); map.setPaintProperty("rz-dim", "fill-opacity", op); }
    } catch (_) {}
  }
  /* 07.09.2026 (Marc, Teneriffa: "die ganze Insel ist unscharf") — Schärfe 0…100 %.
   * Sentinel-2 (EOX 2016) trägt bei z14 nicht mehr Detail als bei z13 (gemessen), da hilft
   * keine Kacheldichte — nur eine Unschärfemaske: Bild = (1+A)·Original − A·Weichzeichnung.
   * Erster Wurf war ein SVG-Filter per CSS auf der Leinwand: lief in Chromium (Render) und im
   * kopflosen WebKit, aber NICHT in der App (WKWebView legt die WebGL-Leinwand auf eine
   * beschleunigte Ebene, und dort ignoriert WebKit url()-Filter — Marc: "Schärfe geht nie").
   * Jetzt als Custom-Layer direkt hinter den Raster-Ebenen: kopiert den bis dahin gezeichneten
   * Framebuffer in eine Textur (copyTexImage2D) und zeichnet ihn geschärft zurück. Strecke,
   * Schilder, Beschriftung liegen darüber und bleiben unberührt; HTML-Overlays sowieso.
   * Radius = 1 CSS-Pixel (devicePixelRatio) — das Renderfenster ist in CSS-Pixeln die
   * Vorschau, also gleicher Look in Vorschau und Video. Bei 0 keine Ebene. */
  const SHARP_ID = "rz-sharpen", SHARP_MAX_A = 2.0;
  function sharpNorm(v) { const n = parseFloat(v); return isFinite(n) ? Math.max(0, Math.min(100, n)) : 0; }
  const SHARP_VS = "attribute vec2 a_pos; varying vec2 v_uv; void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }";
  /* 17.09.2026 („Dunst raus") — im selben Durchgang: Sentinel-2 und viele
   * Landesluftbilder tragen einen blauen Schleier (angehobene Schwarzwerte, blaustichig). Je Kanal wird
   * ein Schwarzpunkt abgezogen und der Rest wieder auf 0…1 gestreckt — Blau am stärksten, deshalb
   * verschwindet der Stich mit dem Schleier. u_haze 0…1 (Regler map_haze 0…100 %). Wirkt wie die
   * Schärfe auf Karte + Strecke, nicht auf HTML-Overlays. Schatten bleiben: unter ~6 % Helligkeit
   * greift der Abzug nicht, bis 30 % blendet er ein (Vergleichsrender Teide 17.09.: Blue-Marble-Meer
   * und Lavaschatten wurden sonst schwarz, der Schleier sitzt in den Mitteltönen). */
  /* 23.10.2026 (Marc: „ich will bessere Kartendarstellungen") — Farbkorrektur wie im Prototyp „GPS Studio Karten"
   * (szene/render.js grade(), dort an elf Regionen abgestimmt): Dunst raus, Belichtung, Tiefen aufhellen, gezielte
   * Grün-Vibrance, Wärme, Kontrast im Log-Raum um Mittelgrau, weiche Schulter gegen ausgefressene Lichter. Gerechnet
   * in linearem Licht (sRGB ≈ Gamma 2,2), u_grade 0…1 mischt zwischen Original und Korrektur. Liegt im selben
   * Durchgang wie Schärfe/Dunst, also nur auf den Luftbildern (vor Strecke, Beschriftung, Schildern). */
  const GRADE_GLSL = " vec3 rzGrade(vec3 c) {"
    + " c = max(c - 0.055 * 0.25, 0.0) / (1.0 - 0.055 * 0.25); c *= 1.08;"
    + " float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c *= 1.0 + 0.45 * (1.0 - smoothstep(0.01, 0.16, l)) * 1.2;"
    + " l = dot(c, vec3(0.2126, 0.7152, 0.0722));"
    + " float gd = smoothstep(0.0, 0.06, c.g - max(c.r, c.b) * 0.92);"
    + " float mx = max(c.r, max(c.g, c.b)); float sn = (mx - min(c.r, min(c.g, c.b))) / max(mx, 1e-4);"
    + " c = max(mix(vec3(l), c, 1.12 + 0.30 * gd * (1.0 - sn)), 0.0);"
    + " c *= vec3(1.02, 1.0, 0.98);"
    + " c = 0.18 * pow(c / 0.18 + 1e-5, vec3(1.12));"
    + " return c / (1.0 + max(c - 0.6, 0.0) * 1.3); }";
  const SHARP_FS = "precision mediump float; uniform sampler2D u_tex; uniform vec2 u_step; uniform float u_a; uniform float u_haze; uniform float u_grade; varying vec2 v_uv;"
    + GRADE_GLSL
    + " void main() { vec4 c = texture2D(u_tex, v_uv);"
    + " vec4 b = (texture2D(u_tex, v_uv + vec2(u_step.x, 0.0)) + texture2D(u_tex, v_uv - vec2(u_step.x, 0.0))"
    + " + texture2D(u_tex, v_uv + vec2(0.0, u_step.y)) + texture2D(u_tex, v_uv - vec2(0.0, u_step.y)) + c) / 5.0;"
    + " vec3 s = clamp(c.rgb * (1.0 + u_a) - b.rgb * u_a, 0.0, max(c.a, 0.0001));"
    + " float lum = dot(s, vec3(0.299, 0.587, 0.114)) / max(c.a, 0.0001);"
    + " vec3 bp = u_haze * vec3(0.10, 0.13, 0.20) * smoothstep(0.06, 0.30, lum);"
    + " s = clamp((s - bp * max(c.a, 0.0001)) / (1.0 - bp), 0.0, max(c.a, 0.0001));"
    + " if (u_grade > 0.0) { float al = max(c.a, 0.0001); vec3 lin = pow(s / al, vec3(2.2));"
    + "   vec3 g = pow(clamp(rzGrade(lin), 0.0, 1.0), vec3(1.0 / 2.2)); s = mix(s / al, g, u_grade) * al; }"
    + " gl_FragColor = vec4(s, c.a); }";
  function sharpLayer() {
    return {
      id: SHARP_ID, type: "custom", renderingMode: "2d", amount: 0, haze: 0, grade: 0,
      onAdd(map, gl) {
        this._map = map;
        const mk = (t, src) => { const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh); return sh; };
        const pr = gl.createProgram(); gl.attachShader(pr, mk(gl.VERTEX_SHADER, SHARP_VS)); gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, SHARP_FS)); gl.linkProgram(pr);
        this._pr = pr; this._aPos = gl.getAttribLocation(pr, "a_pos");
        this._uTex = gl.getUniformLocation(pr, "u_tex"); this._uStep = gl.getUniformLocation(pr, "u_step"); this._uA = gl.getUniformLocation(pr, "u_a");
        this._uHaze = gl.getUniformLocation(pr, "u_haze"); this._uGrade = gl.getUniformLocation(pr, "u_grade");
        this._buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this._buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        this._tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this._tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      },
      onRemove(map, gl) { try { gl.deleteProgram(this._pr); gl.deleteBuffer(this._buf); gl.deleteTexture(this._tex); } catch (_) {} },
      render(gl) {
        if (!(this.amount > 0 || this.haze > 0 || this.grade > 0) || !this._pr) return;
        const vp = gl.getParameter(gl.VIEWPORT), w = vp[2], h = vp[3];
        if (!(w > 0 && h > 0)) return;
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this._tex);
        gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, vp[0], vp[1], w, h, 0);
        const depth = gl.isEnabled(gl.DEPTH_TEST), blend = gl.isEnabled(gl.BLEND), stencil = gl.isEnabled(gl.STENCIL_TEST), cull = gl.isEnabled(gl.CULL_FACE);
        gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE);
        gl.useProgram(this._pr);
        // 31.10.2026 — Pixeldichte der Karte (beim Abspielen ggf. abgesenkt, s. Animator _pixelStufe), nicht die des Geräts
        const dpr = Math.max(1, Number((this._map && this._map.getPixelRatio) ? this._map.getPixelRatio() : window.devicePixelRatio) || 1);
        gl.uniform1i(this._uTex, 0); gl.uniform2f(this._uStep, dpr / w, dpr / h); gl.uniform1f(this._uA, this.amount); gl.uniform1f(this._uHaze, this.haze); gl.uniform1f(this._uGrade, this.grade || 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, this._buf); gl.enableVertexAttribArray(this._aPos); gl.vertexAttribPointer(this._aPos, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disableVertexAttribArray(this._aPos);
        if (depth) gl.enable(gl.DEPTH_TEST); if (blend) gl.enable(gl.BLEND); if (stencil) gl.enable(gl.STENCIL_TEST); if (cull) gl.enable(gl.CULL_FACE);
      },
    };
  }
  /** Erste Ebene, die kein Raster mehr ist (Beschriftung, Strecke, Schilder) — die Schärfung liegt davor. */
  function firstNonRasterLayer(layers) {
    for (const l of layers) { if (l.id === SHARP_ID) continue; if (l.type !== "raster" && l.type !== "background" && l.type !== "hillshade") return l.id; }
    return undefined;
  }
  /** Schärfe, Dunst und Farbkorrektur (je 0…100) auf EINER Ebene; alle 0 = Ebene weg. */
  function applyLook(map, sharpPct, hazePct, gradePct) {
    if (!map || !map.getStyle || !map.addLayer) return;
    if (istMapTiler(map)) { sharpPct = 0; hazePct = 0; }   // MapTiler: keine Pixelveränderung (s. istMapTiler)
    const v = sharpNorm(sharpPct), A = v / 100 * SHARP_MAX_A;
    const hz = sharpNorm(hazePct), H = hz / 100;
    // 25.10.2026 — Farbkorrektur nicht mehr hier (Kacheln der Weiche, s. applyAdjust); gradePct wird ignoriert
    const gr = 0, G = 0; void gradePct;
    let layers = []; try { layers = (map.getStyle() || {}).layers || []; } catch (_) { return; }
    try {
      if (v <= 0 && hz <= 0 && gr <= 0) { if (map.getLayer(SHARP_ID)) map.removeLayer(SHARP_ID); map.__rzSharpen = 0; map.__rzHaze = 0; map.__rzGrade = 0; if (map.triggerRepaint) map.triggerRepaint(); return; }
      let lay = map.__rzSharpenLayer;
      if (!map.getLayer(SHARP_ID)) { lay = sharpLayer(); map.__rzSharpenLayer = lay; map.addLayer(lay, firstNonRasterLayer(layers)); }
      if (lay) { lay.amount = A; lay.haze = H; lay.grade = G; }
      map.__rzSharpen = v; map.__rzHaze = hz; map.__rzGrade = gr;
      if (map.triggerRepaint) map.triggerRepaint();
    } catch (e) { try { console.warn("rzApplyMapLook", e); } catch (_) {} }
  }
  /* 20.09.2026 — Glätten IN der Leinwand, unter einer bestimmten Ebene (Render, 4K).
   * Bisher lag „Karte glätten" als CSS-Filter auf der ganzen Leinwand. Das stammt aus der Zeit, als
   * Schilder HTML-Marker waren; seit sie Symbole IN der Leinwand sind, machte der Filter auch Foto-
   * Schilder weich. Diese Ebene liest das bis hierhin Gezeichnete (Karte, Strecke, Beschriftung) und
   * schreibt es weichgezeichnet zurück — was danach kommt (die Schilder), bleibt scharf.
   * 5×5-Gauß, Abstand der Abgriffe = sigma (lineare Filterung füllt dazwischen); sigma in Gerätepixeln. */
  const SMOOTH_ID = "rz-glaetten";
  const SMOOTH_FS = "precision mediump float; uniform sampler2D u_tex; uniform vec2 u_step; varying vec2 v_uv;"
    + " void main() { vec4 a = vec4(0.0); float g[3]; g[0] = 0.4026; g[1] = 0.2442; g[2] = 0.0545;"
    + " for (int i = -2; i <= 2; i++) { for (int j = -2; j <= 2; j++) {"
    + " float wi = (i < 0) ? g[-i] : g[i]; float wj = (j < 0) ? g[-j] : g[j];"
    + " a += texture2D(u_tex, v_uv + vec2(float(i) * u_step.x, float(j) * u_step.y)) * wi * wj; } }"
    + " gl_FragColor = a; }";
  function smoothLayer() {
    const lay = sharpLayer();
    lay.id = SMOOTH_ID; lay.sigma = 0;
    const onAddAlt = lay.onAdd;
    lay.onAdd = function (map, gl) {
      onAddAlt.call(this, map, gl);
      const mk = (t, src) => { const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh); return sh; };
      const pr = gl.createProgram(); gl.attachShader(pr, mk(gl.VERTEX_SHADER, SHARP_VS)); gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, SMOOTH_FS)); gl.linkProgram(pr);
      try { gl.deleteProgram(this._pr); } catch (_) {}
      this._pr = pr; this._aPos = gl.getAttribLocation(pr, "a_pos");
      this._uTex = gl.getUniformLocation(pr, "u_tex"); this._uStep = gl.getUniformLocation(pr, "u_step");
    };
    lay.render = function (gl) {
      if (!(this.sigma > 0) || !this._pr) return;
      const vp = gl.getParameter(gl.VIEWPORT), w = vp[2], h = vp[3];
      if (!(w > 0 && h > 0)) return;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this._tex);
      gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, vp[0], vp[1], w, h, 0);
      const depth = gl.isEnabled(gl.DEPTH_TEST), blend = gl.isEnabled(gl.BLEND), stencil = gl.isEnabled(gl.STENCIL_TEST), cull = gl.isEnabled(gl.CULL_FACE);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE);
      gl.useProgram(this._pr);
      gl.uniform1i(this._uTex, 0); gl.uniform2f(this._uStep, this.sigma / w, this.sigma / h);
      gl.bindBuffer(gl.ARRAY_BUFFER, this._buf); gl.enableVertexAttribArray(this._aPos); gl.vertexAttribPointer(this._aPos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disableVertexAttribArray(this._aPos);
      if (depth) gl.enable(gl.DEPTH_TEST); if (blend) gl.enable(gl.BLEND); if (stencil) gl.enable(gl.STENCIL_TEST); if (cull) gl.enable(gl.CULL_FACE);
    };
    return lay;
  }
  /** Glätten unter `vorEbene` (Gerätepixel-Sigma; 0 = Ebene weg). Liefert true, wenn die Ebene liegt. */
  function applySmooth(map, sigmaPx, vorEbene) {
    if (!map || !map.addLayer) return false;
    try {
      const sg = Math.max(0, Number(sigmaPx) || 0);
      if (!(sg > 0)) { if (map.getLayer(SMOOTH_ID)) map.removeLayer(SMOOTH_ID); return false; }
      if (vorEbene && !map.getLayer(vorEbene)) return false;
      let lay = map.__rzSmoothLayer;
      if (!map.getLayer(SMOOTH_ID)) { lay = smoothLayer(); map.__rzSmoothLayer = lay; map.addLayer(lay, vorEbene || undefined); }
      else if (vorEbene) map.moveLayer(SMOOTH_ID, vorEbene);
      if (lay) lay.sigma = sg;
      if (map.triggerRepaint) map.triggerRepaint();
      return true;
    } catch (e) { try { console.warn("rzApplyMapSmooth", e); } catch (_) {} return false; }
  }
  window.rzApplyMapSmooth = applySmooth;
  function applySharpen(map, pct) { return applyLook(map, pct, map && map.__rzHaze); }
  function applyHaze(map, pct) { return applyLook(map, map && map.__rzSharpen, pct); }
  window.rzApplyMapLook = applyLook;
  window.rzApplyMapHaze = applyHaze;
  window.rzMapSharpenNorm = sharpNorm;
  window.rzApplyMapSharpen = applySharpen;
  window.rzOrthoAdjustNorm = norm;
  window.rzMapAdjustPaint = function (adj, def) { return paint(norm(adj, def)); };   // nicht rzRasterAdjustPaint: util.js hat eine gleichnamige Funktion (globale Deklaration = window-Eigenschaft)
  window.rzApplyRasterAdjust = applyAdjust;
  window.rzApplyMapAdjust = applyAdjust;
})();
