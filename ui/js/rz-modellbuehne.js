/* rz-modellbuehne.js — der gewählte Laufpunkt groß, drehend und in Bewegung (28.12.2026)
 *
 * Marc: „unter der endgültigen Auswahl groß, drehend in Bewegung den Laufpunkt zeigen, der gerade ausgewählt ist.“
 *
 * Eine kleine eigene WebGL-Fläche für die Modelle aus rz-modelle.js: Licht wie auf den Kacheln, Boden mit Schatten, unter dem
 * Modell ziehen Striche durch (Wasser: Wellen). Es gibt nur EINE Bühne; sie zieht in den Kasten um, der gerade zu sehen ist —
 * beim Neuzeichnen der Auswahl dreht sie sich deshalb weiter. Außer Sicht oder wenn `pause()` wahr ist, wird nicht gezeichnet.
 *
 *   rzModellBuehne.zeigen(kasten, () => ({ art, farbe, farbe2, tempo, pause }));
 */
(function () {
  "use strict";
  const PI = Math.PI, BILD_MS = 33, UMLAUF_S = 9, KIPP = 20 * PI / 180, NAH = 0.22;
  const kopf = "precision highp float;\nuniform vec4 u_dreh; uniform vec4 u_sicht; uniform vec2 u_mitte;\n" +
    // u_dreh: cos/sin Drehung, cos/sin Neigung · u_sicht: Maßstab x/y, Perspektive
    "vec4 lage(vec3 p) { vec2 a = vec2(p.x * u_dreh.x - p.y * u_dreh.y, p.x * u_dreh.y + p.y * u_dreh.x); float z = p.z - u_mitte.x;\n" +
    "  float hoch = a.y * u_dreh.w + z * u_dreh.z, tief = a.y * u_dreh.z - z * u_dreh.w, w = 1.0 + tief * u_sicht.z;\n" +
    "  return vec4(a.x * u_sicht.x, hoch * u_sicht.y, tief * 0.3 * w, w); }\n";
  const VS = kopf + "attribute vec3 a_pos, a_nor, a_farbe; attribute float a_licht; varying vec3 v_f; uniform vec3 u_licht;\n" +
    "void main() { vec3 n = vec3(a_nor.x * u_dreh.x - a_nor.y * u_dreh.y, a_nor.x * u_dreh.y + a_nor.y * u_dreh.x, a_nor.z);\n" +
    "  float h = 0.46 + 0.6 * max(0.0, dot(n, u_licht)) + 0.4 * a_licht; v_f = min(vec3(1.0), a_farbe * h); gl_Position = lage(a_pos); }";
  const FS = "precision mediump float; varying vec3 v_f; void main() { gl_FragColor = vec4(v_f, 1.0); }";
  const BVS = kopf + "attribute vec2 a_ecke; varying vec2 v_p; uniform vec2 u_boden; void main() { v_p = a_ecke * u_boden.x; gl_Position = lage(vec3(v_p, u_boden.y)); }";
  const BFS = "precision highp float; varying vec2 v_p; uniform vec2 u_boden, u_mass; uniform float u_weg, u_art; uniform vec3 u_grund;\n" +
    "void main() { float r = length(v_p) / u_boden.x, rand = 1.0 - smoothstep(0.86, 1.0, r); float y = v_p.y + u_weg, s;\n" +
    "  if (u_art > 1.5) { float w = abs(fract(y * 3.0 + 0.12 * sin(v_p.x * 14.0)) - 0.5) * 2.0; s = smoothstep(0.72, 1.0, w) * 0.3; }\n" +
    "  else s = (1.0 - smoothstep(0.012, 0.02, abs(abs(v_p.x) - u_mass.x * 0.5 - 0.07))) * smoothstep(0.42, 0.5, abs(fract(y * 2.5) - 0.5) * 2.0) * 0.55;\n" +
    "  float sch = (1.0 - smoothstep(0.55, 1.15, length(v_p / (u_mass * 0.5 + 0.03)))) * (u_art > 0.5 && u_art < 1.5 ? 0.28 : 0.5);\n" +
    "  vec3 f = mix(u_grund, vec3(1.0), s) * (1.0 - sch); gl_FragColor = vec4(f * rand, rand); }";

  let cv = null, gl = null, P = null, B = null, puffer = null, ecken = null, kasten = null, holen = null, raf = 0, letzt = 0;
  let winkel = 0.9, takt = 0, weg = 0, art = "", farben = "", fTeile = null, netz = null, zug = null, kaputt = false, bilder = 0;
  const ruhig = (() => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) { return false; } })();

  function programm(v, f) {
    const p = gl.createProgram();
    for (const [typ, q] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const s = gl.createShader(typ); gl.shaderSource(s, q); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; return { p, u: (n) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n))), a: (n) => gl.getAttribLocation(p, n) };
  }
  function grafik() {
    P = programm(VS, FS); B = programm(BVS, BFS); netz = null; farben = "";
    puffer = { pos: gl.createBuffer(), nor: gl.createBuffer(), farbe: gl.createBuffer() };
    ecken = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ecken); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  }
  function anlegen() {
    if (cv || kaputt) return !!cv;
    try {
      cv = document.createElement("canvas");
      gl = cv.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: true });
      if (!gl) throw new Error("kein WebGL");
      grafik();
    } catch (e) { kaputt = true; cv = null; if (window.applog) window.applog("warn", "[bühne] " + e); return false; }
    cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); P = null; });
    cv.addEventListener("webglcontextrestored", () => { try { grafik(); los(); } catch (_) {} });
    // mit der Maus drehen
    cv.addEventListener("pointerdown", (e) => { zug = { x: e.clientX, w: winkel }; try { cv.setPointerCapture(e.pointerId); } catch (_) {} });
    cv.addEventListener("pointermove", (e) => { if (zug) winkel = zug.w + (e.clientX - zug.x) * 0.012; });
    for (const n of ["pointerup", "pointercancel"]) cv.addEventListener(n, () => { zug = null; });
    return true;
  }
  const sichtbar = () => !!(kasten && kasten.isConnected && kasten.getClientRects().length && !document.hidden);
  function los() { if (!raf && sichtbar()) { letzt = performance.now() - BILD_MS; raf = requestAnimationFrame(bild); } }

  function bild(t) {
    raf = 0;
    if (!sichtbar() || !P) return;   // beginnt wieder, sobald der Kasten zu sehen ist (Beobachter, zeigen)
    raf = requestAnimationFrame(bild);
    const dt = Math.min(0.1, (t - letzt) / 1000); if (dt * 1000 < BILD_MS - 4) return;
    letzt = t;
    let o = null; try { o = holen(); } catch (_) {}
    if (!o || !o.art || (o.pause && o.art === art)) return;   // während die Kartenvorschau läuft, gehört die Rechenzeit ihr
    const R = window.rzModelle, Z = R.ZYKLUS[o.art], tempo = +o.tempo || 1;
    if (o.art !== art) { if (art) R.vergessen(art); art = o.art; takt = 0; netz = null; }
    if (!ruhig && !zug) winkel += dt * 2 * PI / UMLAUF_S;
    if (!ruhig) { if (Z) takt = (takt + dt * tempo / Z) % 1; weg = (weg + dt * tempo * Math.min(1.5, Z ? 0.7 / Z : 0.8)) % 1000; }
    zeichnen(R.mesh(art, takt, 0), o, R);
  }
  function zeichnen(m, o, R) {
    const d = Math.min(2, window.devicePixelRatio || 1), W = Math.round(kasten.clientWidth * d), H = Math.round(kasten.clientHeight * d);
    if (!W || !H) return;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const laden = (b, f) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, f, gl.DYNAMIC_DRAW); };
    if (netz !== m) { laden(puffer.pos, m.pos); laden(puffer.nor, m.nor); }
    // Farben hängen an den Rollen; je Haltung dieselbe Reihenfolge ist nicht zugesichert → mit dem Netz neu
    const fk = o.farbe + "|" + o.farbe2;
    if (netz !== m || farben !== fk) {
      const n = m.rolle.length, F = {}; if (!fTeile || fTeile.length !== n * 4) fTeile = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const r = m.rolle[i], f = F[r] || (F[r] = R.farbe(r, o)); fTeile[4 * i] = f[0]; fTeile[4 * i + 1] = f[1]; fTeile[4 * i + 2] = f[2]; fTeile[4 * i + 3] = r === "licht" ? 1 : 0; }
      laden(puffer.farbe, fTeile);
    }
    netz = m; farben = fk;
    const g = Math.max(m.masse[0], m.masse[1], m.masse[2]), mx = m.masse[0] / g, my = m.masse[1] / g, mz = m.masse[2] / g;
    const r = Math.hypot(mx, my) / 2, boden = m.luft ? -mz / 2 - 0.1 : 0, unten = boden, oben = m.luft ? mz / 2 : mz, scheibe = Math.max(r * 1.12, 0.3 * mz);
    const s = 0.9 * Math.min(W / (2 * scheibe), H / ((oben - unten) * Math.cos(KIPP) + 2 * scheibe * Math.sin(KIPP)));
    const sicht = (q) => { gl.uniform4f(q.u("u_dreh"), Math.cos(winkel), Math.sin(winkel), Math.cos(KIPP), Math.sin(KIPP)); gl.uniform4f(q.u("u_sicht"), 2 * s / W, 2 * s / H, NAH, 0); gl.uniform2f(q.u("u_mitte"), (oben + unten) / 2, 0); };
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
    gl.useProgram(B.p); sicht(B);
    const wasser = R.WASSER.has(art);
    gl.uniform2f(B.u("u_boden"), scheibe, boden); gl.uniform2f(B.u("u_mass"), mx, my); gl.uniform1f(B.u("u_weg"), weg); gl.uniform1f(B.u("u_art"), wasser ? 2 : m.luft ? 1 : 0);
    if (wasser) gl.uniform3f(B.u("u_grund"), 0.13, 0.36, 0.5); else gl.uniform3f(B.u("u_grund"), 0.25, 0.3, 0.35);
    const e = B.a("a_ecke"); gl.bindBuffer(gl.ARRAY_BUFFER, ecken); gl.enableVertexAttribArray(e); gl.vertexAttribPointer(e, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disableVertexAttribArray(e);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.useProgram(P.p); sicht(P);
    gl.uniform3f(P.u("u_licht"), -0.4, -0.62, 0.68);   // von links vorn oben, bleibt beim Drehen stehen
    const orte = [];
    for (const [n, b, k, sch, ab] of [["a_pos", puffer.pos, 3, 0, 0], ["a_nor", puffer.nor, 3, 0, 0], ["a_farbe", puffer.farbe, 3, 16, 0], ["a_licht", puffer.farbe, 1, 16, 12]]) {
      const l = P.a(n); if (l < 0) continue; gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, sch, ab); orte.push(l);
    }
    gl.drawArrays(gl.TRIANGLES, 0, m.pos.length / 3);
    for (const l of orte) gl.disableVertexAttribArray(l);
    bilder++;
  }

  const wuensche = new WeakMap();
  const auge = typeof IntersectionObserver === "function" ? new IntersectionObserver((l) => {
    for (const x of l) if (x.isIntersecting && wuensche.has(x.target)) nehmen(x.target);
  }) : null;
  function nehmen(k) {
    if (!anlegen()) return;
    kasten = k; holen = wuensche.get(k);
    if (cv.parentNode !== k) k.prepend(cv);
    los();
  }
  /** Kasten für die Bühne anmelden; `fn` liefert je Bild { art, farbe, farbe2, tempo, pause }. */
  function zeigen(k, fn) {
    if (!k || !window.rzModelle) return;
    wuensche.set(k, fn); if (auge) auge.observe(k);
    if (k.isConnected && k.getClientRects().length) nehmen(k);
  }
  document.addEventListener("visibilitychange", los);
  window.rzModellBuehne = { zeigen, stand: () => ({ art, winkel, takt, weg, bilder, laeuft: !!raf, kaputt }) };
})();
