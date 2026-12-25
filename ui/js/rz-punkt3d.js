/* rz-punkt3d.js — der Laufpunkt in der Luft (MapLibre, 15.10.2026)
 *
 * Warum: Bei „Flug in der Luft“ hängt die Linie in ihrer Flughöhe (rz-line3d). Der Laufpunkt am Boden ist dann aus
 * — MapLibre zeichnet Kreise und Symbole immer AUF dem Gelände. Bis hierher stand in der Luft ein Ersatz (kurze Linie
 * in Linienfarbe); Form, Symbol, Fahrzeugbild, eigenes Bild und Farbe des Laufpunkts kamen dort nicht an (Marc:
 * „wenn ich den Laufpunkt ändere, sehe ich die Änderung gar nicht in der Vorschau“). Diese Ebene zeichnet GENAU das
 * Bild des Laufpunkts am Boden als Viereck in Flughöhe:
 *   karte: true   flach in der Kartenebene, gedreht um `drehung` (Grad, im Uhrzeigersinn ab Nord) — wie
 *                 `icon-pitch-alignment: map` / `icon-rotation-alignment: map` (Symbol, Pfeil, Kugel)
 *   karte: false  aufrecht zur Kamera, feste Bildpunktgröße — wie `…-alignment: viewport` (Fahrzeugfoto, eigenes Bild)
 *
 *   const p = rzPunkt3d.create("flug-3d-laufpunkt"); map.addLayer(p);
 *   p.setPunkt({ lng, lat, agl, bild, bildKey, cssPx, drehung, karte, deckkraft, bahn });   // bahn s. rz-hang.js, bild: {width,height,data} | Image | Canvas
 *   p.setPunkt(null);                                                                  // ausblenden
 *
 * Projektion wie rz-line3d (MapLibre-Prelude, auch Globus); keine Tiefenprüfung im Shader.
 *
 * 29.10.2026 (Marc, Masca: „ab Sekunde 6 springt der Laufpunkt an die falsche Stelle“ — er lief hinter einem Grat, die
 * Linie war dort verdeckt, der Punkt nicht) — `p.sicht = () => ({ modus, durch })` regelt, was hinter dem Gelände passiert:
 *   "verdecken"  weich ausblenden wie die Schilder (rzSignSicht, Sichtstrahl Kamera → Punkt) — Vorgabe
 *   "durch"      halb durchscheinen: Deckkraft fällt höchstens auf `durch` (0…1)
 *   "oben"       immer obenauf (wie bis 0.9.846)
 * Gerechnet wird je Zeichnung aus Kamera und Gelände — Vorschau und Video gleich, auch wenn nur die Kamera sich bewegt.
 */
(function () {
  "use strict";

  const VS_BODY = `
in vec2 a_ecke;              // -1…1 (x rechts, y oben im Bild)
uniform vec3 u_mitte;        // Merkator xyz der Mitte (z in Merkator-Einheiten)
// 30.11.2026 (wie rz-line3d: bei Zoom 18–20 sprang der Punkt in Schritten von 1–2 m) — Merkator-Koordinaten haben mit
// 32 Bit nur Meter-Auflösung. Die Mitte steckt deshalb in der Matrix (64 Bit gerechnet), der Shader rechnet nur den Versatz.
uniform mat4 u_rzMatRel;     // Projektionsmatrix × Verschiebung um die Mitte
uniform float u_hoehe;       // Höhe der Mitte in Metern (Globus)
uniform float u_halbMerc;    // halbe Kantenlänge in Merkator-Einheiten (karte)
uniform float u_halbPx;      // halbe Kantenlänge in Gerätepixeln (kamera)
uniform vec3 u_rechts;       // Bild-rechts und Bild-oben als Richtungen (x Ost, y Süd, z oben; Länge 1): Fahrtrichtung und
uniform vec3 u_oben;         // Hangneigung sind darin verrechnet (karte)
uniform float u_mProMerc;    // Meter je Merkator-Einheit (Globus)
uniform float u_karte;       // 1 = flach in der Karte, 0 = aufrecht zur Kamera
uniform vec2 u_res;
out vec2 v_uv;
vec4 rzProject(vec3 posRel, float elevM) {   // posRel = Versatz zur Mitte
#ifdef GLOBE
  vec2 posInTile = posRel.xy + u_mitte.xy;
  vec3 sphere = projectToSphere(posInTile);
  return interpolateProjection(posInTile, sphere, elevM);
#else
  return u_rzMatRel * vec4(posRel, 1.0);
#endif
}
void main() {
  v_uv = vec2((a_ecke.x + 1.0) * 0.5, (1.0 - a_ecke.y) * 0.5);
  if (u_karte > 0.5) {
    // Merkator-y wächst nach Süden: „oben“ im Bild = Norden = −y, gedreht im Uhrzeigersinn
    vec3 off = (u_rechts * a_ecke.x + u_oben * a_ecke.y) * u_halbMerc;
    gl_Position = rzProject(off, u_hoehe + off.z * u_mProMerc);
  } else {
    vec4 p = rzProject(vec3(0.0), u_hoehe);
    gl_Position = p + vec4(a_ecke * u_halbPx / (u_res * 0.5) * p.w, 0.0, 0.0);
  }
}`;

  const FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_bild;
uniform float u_deckkraft;
out vec4 fragColor;
void main() {
  vec4 c = texture(u_bild, v_uv);
  float a = c.a * u_deckkraft;
  if (a <= 0.002) discard;
  fragColor = vec4(c.rgb * a, a);   // premultiplied (MapLibre-Blend)
}`;

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("rz-punkt3d Shader: " + gl.getShaderInfoLog(s));
    return s;
  }

  function create(id) {
    const layer = {
      id, type: "custom", renderingMode: "3d",
      _map: null, _gl: null, _prog: null, _punkt: null, _tex: null, _texKey: null, _vbo: null,
      onAdd(map, gl) { this._map = map; this._gl = gl; },
      onRemove(map, gl) {
        try { if (this._tex) gl.deleteTexture(this._tex); if (this._vbo) gl.deleteBuffer(this._vbo); if (this._prog) gl.deleteProgram(this._prog); } catch (_) {}
        this._tex = this._vbo = this._prog = null;
      },
      /** p = {lng, lat, agl (m über Grund), bild, bildKey, cssPx (Kantenlänge in CSS-Pixeln), faktor (Funktion, je Bild gefragt: × cssPx), drehung, karte, deckkraft} | null */
      setPunkt(p) {
        this._punkt = p || null;
        try { this._map && this._map.triggerRepaint(); } catch (_) {}
      },
      _compile(gl, sd) {
        const define = sd ? String(sd.define || "") : "";
        const prelude = sd ? String(sd.vertexShaderPrelude || "") : "uniform mat4 u_projection_matrix;\n";
        const vs = compile(gl, gl.VERTEX_SHADER, "#version 300 es\nprecision highp float;\n" + define + "\n" + prelude + "\n" + VS_BODY);
        const fs = compile(gl, gl.FRAGMENT_SHADER, FS);
        const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("rz-punkt3d Link: " + gl.getProgramInfoLog(p));
        if (this._prog) { try { gl.deleteProgram(this._prog); } catch (_) {} }
        this._prog = p; this._define = define;
        const U = (n) => gl.getUniformLocation(p, n);
        this._loc = { ecke: gl.getAttribLocation(p, "a_ecke"), matrix: U("u_projection_matrix"), fallback: U("u_projection_fallback_matrix"),
                      tileMerc: U("u_projection_tile_mercator_coords"), clip: U("u_projection_clipping_plane"), transition: U("u_projection_transition"),
                      mitte: U("u_mitte"), rzMatRel: U("u_rzMatRel"), hoehe: U("u_hoehe"), halbMerc: U("u_halbMerc"), halbPx: U("u_halbPx"), rechts: U("u_rechts"), oben: U("u_oben"), mProMerc: U("u_mProMerc"),
                      karte: U("u_karte"), res: U("u_res"), bild: U("u_bild"), deckkraft: U("u_deckkraft") };
        if (!this._vbo) {
          this._vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        }
      },
      _textur(gl, p) {
        const key = p.bildKey || p.bild;
        // jedes Bild binden — MapLibre lässt auf Einheit 0 seine eigenen Texturen liegen
        if (this._tex && this._texKey === key) { gl.bindTexture(gl.TEXTURE_2D, this._tex); return true; }
        const b = p.bild;
        if (!b) return false;
        if (!this._tex) this._tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this._tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        try {
          if (b.data && b.width && b.height && !(window.HTMLImageElement && b instanceof window.HTMLImageElement)) {
            const d = b.data instanceof Uint8Array ? b.data : new Uint8Array(b.data.buffer, b.data.byteOffset || 0, b.width * b.height * 4);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, b.width, b.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
          } else {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b);
          }
        } catch (e) { console.warn("rz-punkt3d Bild: " + e); return false; }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        this._texKey = key;
        return true;
      },
      _ueberhoehung() {
        try { const tr = this._map && this._map.getTerrain && this._map.getTerrain(); return (tr && +tr.exaggeration) || 1; } catch (_) { return 1; }
      },
      /** Höhe der Mitte in Metern: Gelände + Höhe über Grund × Überhöhung (mindestens ~3 Bildpunkte, wie rz-line3d) */
      hoeheBei(p) {
        const m = this._map;
        let boden = 0;
        try { if (m.getTerrain && m.getTerrain() && m.queryTerrainElevation) { const e = m.queryTerrainElevation({ lng: p.lng, lat: p.lat }); if (typeof e === "number" && isFinite(e)) boden = e; } } catch (_) {}
        let aglMin = 0;
        try { aglMin = 3 * 78271.517 * Math.cos(p.lat * Math.PI / 180) / Math.pow(2, m.getZoom()); } catch (_) {}
        return boden + Math.max(aglMin, Math.max(0, +p.agl || 0) * this._ueberhoehung() * nahK(p));
      },
      /** 1 = frei, sonst Deckkraft-Faktor nach `this.sicht()` (s. oben); h = Höhe der Mitte in m */
      sichtBei(p, h) {
        let w = null;
        try { w = typeof this.sicht === "function" ? this.sicht() : null; } catch (_) {}
        const modus = (w && w.modus) || "verdecken";
        if (modus === "oben" || typeof window.rzSignSicht !== "function") { this._sicht = 1; return 1; }
        // am Boden zählt der Boden (wie die Linie), nicht die um ~3 Bildpunkte angehobene Zeichenhöhe; in der Luft die Flughöhe.
        // Schmaler Übergang (12 m): schon kleine Falten verdecken die Linie ganz.
        const s = window.rzSignSicht(this._map, p.lng, p.lat, (+p.agl > 0) ? h : undefined, 12);
        const unten = modus === "durch" ? Math.max(0, Math.min(1, w && w.durch != null ? +w.durch : 0.4)) : 0;
        this._sicht = unten + (1 - unten) * s;   // Prüfstand
        return this._sicht;
      },
      /** 23.12.2026 (Marc: „dass er kippt, wenn's steil wird … gilt eigentlich für alle Laufpunkte“) — flache Laufpunkte liegen auf
       *  dem Hang statt waagrecht (rz-hang.js). halb = halbe Kantenlänge in Metern. Vom Betrachter weg kippt das Bild nur so
       *  weit, dass es höchstens ein Viertel schmaler wirkt als waagrecht — sonst wäre es an der Rückseite eines Hangs ein Strich. */
      _kippung(p, halb) {
        const d = (+p.drehung || 0) * Math.PI / 180, s = Math.sin(d), c = Math.cos(d);
        let q = 0, l = 0;
        const H = p.karte !== false && window.rzHang ? window.rzHang.ebene(this._map, p.lng, p.lat, p.drehung, halb * 0.7, halb * 0.7, 0, p.bahn) : null;
        if (H) {
          const nah = window.rzHang.bodennah((+p.agl || 0) * this._ueberhoehung() * nahK(p), 2 * halb);
          [q, l] = window.rzHang.begrenzt(H.quer * nah, H.laengs * nah, 45);
          let pi = 0, b = 0; try { pi = this._map.getPitch() * Math.PI / 180; b = this._map.getBearing() * Math.PI / 180; } catch (_) {}
          const zuR = -Math.sin(pi) * Math.sin(b - d), zuV = -Math.sin(pi) * Math.cos(b - d), zuO = Math.cos(pi);   // Richtung zur Kamera: rechts, vorn, oben
          const breit = (k) => (zuO - k * (q * zuR + l * zuV)) / Math.sqrt(1 + k * k * (q * q + l * l));
          if (breit(1) < 0.75 * zuO) { let a = 0, z = 1; for (let i = 0; i < 14; i++) { const k = (a + z) / 2; if (breit(k) < 0.75 * zuO) z = k; else a = k; } q *= a; l *= a; }
        }
        this._hang = { quer: Math.atan(q) * 180 / Math.PI, laengs: Math.atan(l) * 180 / Math.PI };   // Prüfstand
        // oben = Fahrtrichtung auf der Fläche, rechts = senkrecht dazu auf der Fläche (Kreuzprodukt mit dem Lot)
        const lo = Math.hypot(1, l), o = [0, 1 / lo, l / lo], n = 1 / Math.hypot(1, q, l), N = [-q * n, -l * n, n];
        const r = [o[1] * N[2] - o[2] * N[1], o[2] * N[0] - o[0] * N[2], o[0] * N[1] - o[1] * N[0]];   // vorn × oben = rechts
        const welt = (v) => [v[0] * c + v[1] * s, v[0] * s - v[1] * c, v[2]];   // rechts/vorn/oben → Ost/Süd/oben
        return { rechts: welt(r), oben: welt(o) };
      },
      render(gl, args) {
        const p = this._punkt, MC = window.maplibregl && window.maplibregl.MercatorCoordinate;
        if (!p || !MC || !this._map) return;
        const m = (args && args.defaultProjectionData && args.defaultProjectionData.mainMatrix) ? args.defaultProjectionData.mainMatrix : args;
        if (!m || m.length !== 16) return;
        const sd = args && args.shaderData, define = sd ? String(sd.define || "") : "";
        if (!this._prog || this._define !== define) { try { this._compile(gl, sd); } catch (e) { console.warn(String(e)); return; } }
        gl.useProgram(this._prog);
        gl.activeTexture(gl.TEXTURE0);
        if (!this._textur(gl, p)) return;
        const h = this.hoeheBei(p);
        const mc = MC.fromLngLat([p.lng, p.lat], h);
        const pr = (this._map.getPixelRatio) ? this._map.getPixelRatio() : (window.devicePixelRatio || 1);
        let welt = 512 * Math.pow(2, this._map.getZoom());   // Weltbreite in CSS-Pixeln
        try { const t = this._map.transform; if (t && t.worldSize) welt = t.worldSize; } catch (_) {}
        const L = this._loc, px = this._px = Math.max(1, (+p.cssPx || 24) * (typeof p.faktor === "function" ? +p.faktor() || 1 : 1));
        gl.uniformMatrix4fv(L.matrix, false, m);
        const pd = args && args.defaultProjectionData;
        if (pd) {
          if (L.fallback && pd.fallbackMatrix) gl.uniformMatrix4fv(L.fallback, false, pd.fallbackMatrix);
          if (L.tileMerc && pd.tileMercatorCoords) gl.uniform4fv(L.tileMerc, pd.tileMercatorCoords);
          if (L.clip && pd.clippingPlane) gl.uniform4fv(L.clip, pd.clippingPlane);
          if (L.transition != null) gl.uniform1f(L.transition, +pd.projectionTransition || 0);
        }
        gl.uniform3f(L.mitte, mc.x, mc.y, mc.z);
        if (L.rzMatRel) {   // letzte Spalte = M × (Mitte, 1), mit 64 Bit gerechnet
          const mr = new Float64Array(16);
          for (let k = 0; k < 16; k++) mr[k] = +m[k];
          for (let k = 0; k < 4; k++) mr[12 + k] = +m[k] * mc.x + +m[4 + k] * mc.y + +m[8 + k] * mc.z + +m[12 + k];
          gl.uniformMatrix4fv(L.rzMatRel, false, new Float32Array(mr));
        }
        gl.uniform1f(L.hoehe, h);
        gl.uniform1f(L.halbMerc, (px / 2) / welt);
        gl.uniform1f(L.halbPx, (px / 2) * pr);
        const mProMerc = 1 / mc.meterInMercatorCoordinateUnits(), K = this._kippung(p, (px / 2) / welt * mProMerc);
        gl.uniform3f(L.rechts, K.rechts[0], K.rechts[1], K.rechts[2]);
        gl.uniform3f(L.oben, K.oben[0], K.oben[1], K.oben[2]);
        gl.uniform1f(L.mProMerc, mProMerc);
        gl.uniform1f(L.karte, p.karte === false ? 0 : 1);
        gl.uniform2f(L.res, gl.canvas.width, gl.canvas.height);
        gl.uniform1i(L.bild, 0);
        gl.uniform1f(L.deckkraft, (p.deckkraft == null ? 1 : +p.deckkraft) * this.sichtBei(p, h));
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
        gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
        gl.enableVertexAttribArray(L.ecke); gl.vertexAttribPointer(L.ecke, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disableVertexAttribArray(L.ecke);
        this._gezeichnet = (this._gezeichnet || 0) + 1;   // Prüfstand
      },
    };
    return layer;
  }

  /** 24.12.2026 — auf der Röhre sinkt der Punkt aus der Nähe mit ihr (p.nah = Funktion → 0…1) */
  function nahK(p) { return typeof p.nah === "function" ? Math.max(0.01, Math.min(1, +p.nah() || 1)) : 1; }

  const api = { create };
  if (typeof window !== "undefined") window.rzPunkt3d = api;
})();
