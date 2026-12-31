/* rz-schild3d.js — Schilder in der Luft (MapLibre, 30.12.2026)
 *
 * Warum: Bei „Flug in der Luft“ hängen Linie und Laufpunkt in Flughöhe (rz-line3d, rz-punkt3d). Schilder zeichnet
 * MapLibre als Symbole — und die sitzen immer AUF dem Gelände: „Höchster Punkt“ stand hunderte Meter unter der Linie.
 * Diese Ebene zeichnet dieselben fertigen Schild-Bilder (Canvas aus sign_draw.js, in der Karte registriert) aufrecht zur
 * Kamera an ihrer Stelle in der Luft. Größe wie die Symbol-Ebene, auch deren Perspektive (nah größer, fern kleiner).
 *
 *   const e = rzSchild3d.create("anim-signs-luft", () => liste); map.addLayer(e);
 *   liste = [{ i, lng, lat, agl (m über Grund), imgId, anker, spitze: [x, y], faktor, op }]   // je Zeichnung gefragt
 *   e.treffer(x, y)            → i des obersten Schilds unter dem Punkt (CSS-Pixel) oder -1
 *   e.imKasten(l, o, r, u)     → steht dort ein sichtbares Schild?
 *   rzSchild3d.hoehe(map, lng, lat, agl)   → Höhe in Metern wie die Fluglinie (Gelände + agl × Überhöhung)
 *
 * Hinter einem Berg blenden sie aus wie die Schilder am Boden (rzSignSicht), gerechnet mit der Höhe in der Luft.
 */
(function () {
  "use strict";
  const VS = `#version 300 es
precision highp float;
in vec2 a_ecke;        // 0…1 (x rechts, y unten im Bild)
uniform vec4 u_kasten; // links, oben, rechts, unten (NDC)
out vec2 v_uv;
void main() {
  v_uv = a_ecke;
  gl_Position = vec4(mix(u_kasten.xy, u_kasten.zw, a_ecke), 0.0, 1.0);
}`;
  const FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_bild;
uniform float u_op;
out vec4 fragColor;
void main() {
  vec4 c = texture(u_bild, v_uv);
  float a = c.a * u_op;
  if (a <= 0.002) discard;
  fragColor = vec4(c.rgb * a, a);   // premultiplied (MapLibre-Blend)
}`;
  const SICHT_MAX = 60;   // Sichtstrahlen je Bild (wie sign_draw.js rzSignApplyFrame)

  function shader(gl, art, src) {
    const s = gl.createShader(art);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("rz-schild3d Shader: " + gl.getShaderInfoLog(s));
    return s;
  }
  /** Höhe in Metern über dem Meer an der gezeichneten Fluglinie: Gelände + Höhe über Grund × Überhöhung. */
  function hoehe(map, lng, lat, agl) {
    let boden = 0, ex = 1;
    try {
      const tr = map.getTerrain && map.getTerrain();
      if (tr) { ex = +tr.exaggeration || 1; const e = map.queryTerrainElevation({ lng, lat }); if (typeof e === "number" && isFinite(e)) boden = e; }
    } catch (_) {}
    return boden + Math.max(0, +agl || 0) * ex;
  }
  /** Kasten des Bilds um den Ankerpunkt in CSS-Pixeln (y nach unten), wie MapLibres icon-anchor + icon-offset. */
  function kasten(anker, w, h, spitze, s) {
    const x = anker === "left" ? 0 : anker === "right" ? -w : -w / 2;
    const y = anker === "top" ? 0 : (anker === "left" || anker === "right") ? -h / 2 : -h;
    const dx = (spitze && +spitze[0]) || 0, dy = (spitze && +spitze[1]) || 0;
    return [(x + dx) * s, (y + dy) * s, (x + w + dx) * s, (y + h + dy) * s];
  }

  function create(id, liste) {
    return {
      id, type: "custom", renderingMode: "3d",
      _map: null, _prog: null, _vbo: null, _tex: null, _kaesten: [],
      onAdd(map, gl) {
        this._map = map; this._tex = new Map();
        const p = gl.createProgram();
        gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, VS)); gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("rz-schild3d Link: " + gl.getProgramInfoLog(p));
        this._prog = p;
        this._loc = { ecke: gl.getAttribLocation(p, "a_ecke"), kasten: gl.getUniformLocation(p, "u_kasten"), bild: gl.getUniformLocation(p, "u_bild"), op: gl.getUniformLocation(p, "u_op") };
        this._vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      },
      onRemove(map, gl) {
        try { for (const t of this._tex.values()) gl.deleteTexture(t.tex); gl.deleteBuffer(this._vbo); gl.deleteProgram(this._prog); } catch (_) {}
        this._tex = new Map(); this._prog = this._vbo = null; this._kaesten = [];
      },
      /** Bild aus der Karte (map.addImage) als Textur; neu geladen, sobald unter derselben Kennung ein anderes liegt. */
      _textur(gl, imgId) {
        let b = null; try { b = this._map.getImage(imgId); } catch (_) {}
        const d = b && b.data;
        if (!d || !d.width || !d.data) return null;
        const alt = this._tex.get(imgId);
        if (alt && alt.d === d.data) { gl.bindTexture(gl.TEXTURE_2D, alt.tex); return alt; }
        const tex = alt ? alt.tex : gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        const u8 = new Uint8Array(d.data.buffer, d.data.byteOffset || 0, d.width * d.height * 4);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, d.width, d.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, u8);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        const pr = +b.pixelRatio || 1, t = { tex, d: d.data, w: d.width / pr, h: d.height / pr };
        this._tex.set(imgId, t);
        return t;
      },
      render(gl, args) {
        this._kaesten = [];
        const L = (typeof liste === "function" ? liste() : null) || [], map = this._map, MC = window.maplibregl && window.maplibregl.MercatorCoordinate;
        if (this._tex.size) {   // Bilder gelöschter Schilder freigeben
          const da = new Set(L.map(x => x.imgId));
          for (const [k, t] of this._tex) if (!da.has(k)) { try { gl.deleteTexture(t.tex); } catch (_) {} this._tex.delete(k); }
        }
        if (!L.length || !MC || !this._prog) return;
        const pd = args && args.defaultProjectionData, m = (pd && pd.mainMatrix) || args;
        if (!m || m.length !== 16) return;
        const kugel = !!(pd && +pd.projectionTransition > 0);
        const c = map.getContainer(), W = c.clientWidth || 1, H = c.clientHeight || 1;
        const mitte = (map.transform && +map.transform.cameraToCenterDistance) || 0;
        gl.useProgram(this._prog); gl.activeTexture(gl.TEXTURE0);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
        gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
        gl.enableVertexAttribArray(this._loc.ecke); gl.vertexAttribPointer(this._loc.ecke, 2, gl.FLOAT, false, 0, 0);
        gl.uniform1i(this._loc.bild, 0);
        let strahlen = 0;
        for (const s of L) {
          let op = s.op == null ? 1 : +s.op;
          if (!(op > 0.002)) continue;
          const h = hoehe(map, s.lng, s.lat, s.agl);
          let x, y, persp = 1;
          if (kugel) {
            const q = window.rzProjektGezeichnet ? window.rzProjektGezeichnet(map, [s.lng, s.lat], h) : map.project([s.lng, s.lat]);
            x = q.x; y = q.y;
          } else {
            const p = MC.fromLngLat([s.lng, s.lat], h), w = m[3] * p.x + m[7] * p.y + m[11] * p.z + m[15];
            if (!(w > 0)) continue;   // hinter der Kamera
            x = ((m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12]) / w * 0.5 + 0.5) * W;
            y = (0.5 - (m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13]) / w * 0.5) * H;
            if (mitte > 0) persp = Math.max(0, Math.min(4, 0.5 + 0.5 * mitte / w));   // wie MapLibres symbol_icon-Shader
          }
          const t = this._textur(gl, s.imgId);
          if (!t) continue;
          const k = kasten(s.anker, t.w, t.h, s.spitze, (s.faktor > 0 ? +s.faktor : 1) * persp);
          const l = x + k[0], o = y + k[1], r = x + k[2], u = y + k[3];
          if (!(r > 0 && l < W && u > 0 && o < H)) continue;
          if (window.rzSignSicht && ++strahlen <= SICHT_MAX) op *= window.rzSignSicht(map, s.lng, s.lat, h);
          this._kaesten.push({ i: s.i, l, o, r, u, op, x, y, h });
          if (!(op > 0.002)) continue;
          gl.uniform4f(this._loc.kasten, l / W * 2 - 1, 1 - o / H * 2, r / W * 2 - 1, 1 - u / H * 2);
          gl.uniform1f(this._loc.op, op);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
        gl.disableVertexAttribArray(this._loc.ecke);
      },
      treffer(x, y) {
        for (let n = this._kaesten.length - 1; n >= 0; n--) { const k = this._kaesten[n]; if (k.op > 0.05 && x >= k.l && x <= k.r && y >= k.o && y <= k.u) return k.i; }
        return -1;
      },
      imKasten(l, o, r, u) { return this._kaesten.some(k => k.op > 0.05 && k.l < r && k.r > l && k.o < u && k.u > o); },
    };
  }
  if (typeof window !== "undefined") window.rzSchild3d = { create, hoehe, kasten };
})();
