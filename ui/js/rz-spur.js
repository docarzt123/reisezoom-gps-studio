/* rz-spur.js — die Track-Linie als Spur des Laufpunkts (28.12.2026)
 *
 * Marc: „eine Tracklinie, die als Spur des jeweiligen Laufpunkts wirkt. Bei Auto 2 parallele Reifenspuren, beim Motorrad 1,
 * Fußspuren usw.“ — Darstellung „Spur“ neben „Flach“ und „3D-Röhre“.
 *
 * Ein Band auf dem Gelände (eigene WebGL-Ebene wie rz-line3d), dessen Muster im Fragment-Shader entsteht: Reifen, Schuhe,
 * Hufe, Pfoten, Ski, Kufen, Schienen, Kielwasser … Alle Maße sind in Modelllängen (1 = so lang wie der gezeichnete Laufpunkt),
 * damit die Spurweite zum Fahrzeug passt, bei jeder Laufpunkt-Größe.
 *
 * Ruhe im Bild: das Muster hängt am Boden (Strecke ab Trackanfang), nicht am Bildschirm. Beim Zoomen bleibt ein Abdruck gleich
 * groß im Bild; damit die Abstände mithalten, blendet je Verdoppelung ein zweiter Satz Abdrücke genau dazwischen ein. Auch die
 * Glättung der Mittellinie wird zwischen zwei Stufen übergeblendet — nichts springt, nichts schwimmt. Vorschau = Video.
 *
 *   const e = rzSpur.create("id", { laenge: () => cssPixel, dicke: () => Faktor, jetzt: () => Videosekunde });
 *   e.setTracks([{ coords, color, opacity, segColors, abschnitte: [{ ab: Index, muster: "auto_suv" }], zeiten, glut }]);
 *   … dazu weg: { sek, rest: "linie"|"wechsel"|"nichts" }, linienPx — Abdrücke verblassen; es bleibt die Linie oder nichts
 *   e.setRanges([[von, bis]]);   // Punktindizes, auch Bruchteile
 */
(function () {
  "use strict";
  const MAX_ZWISCHEN = 9000;     // höchstens so viele Zwischenpunkte je Track (lange Geraden folgen sonst dem Gelände nicht)
  const GLATT = 0.13;            // Glättung der Mittellinie in Modelllängen (halbes Fenster)
  const MOD = 1024;              // Strecke im Puffer modulo so viele Einheiten (32-Bit-Genauigkeit); Vielfaches aller Musterabstände

  // ── Muster ── lin: [Mitte, halbe Spurweite, halbe Dicke, Profil 0–3] · druck: [Art, halbe Länge, seitlicher Abstand, Abstand der Paare]
  // Druck-Arten: 1 Schuh, 2 Huf, 3 Pfote, 4 Punkt (Stock), 5 Welle, 6 Schlittschuhschritt, 7 Strich, 8 Schwelle, 9 Raupe
  const REIFEN = (g, t, profil) => ({ lin: [0, g, t, profil == null ? 1 : profil] });
  const EIN = (t, profil) => ({ lin: [0, 0, t, profil || 0] });
  const SCHUHE = { druck: [1, 0.15, 0.1, 1] };
  const MIT = (a, b) => Object.assign({}, a, b);
  const WELLE = (b, t) => ({ druck: [5, b, t || 0.03, 0.5], lin: [0, 0, 0.022, 0], schaum: 1 });
  const MUSTER = {
    reifen2: REIFEN(0.19, 0.042), reifen1: EIN(0.034, 1), rad: EIN(0.02, 0), schuhe: SCHUHE, hufe: { druck: [2, 0.1, 0.1, 0.5] }, pfoten: { druck: [3, 0.1, 0.09, 0.5] },
    ski: { lin: [0, 0.055, 0.018, 0] }, snowboard: { lin: [0, 0, 0.085, 3] }, kufen: { lin: [0, 0.075, 0.016, 0] }, schiene: { lin: [0, 0.055, 0.012, 0], druck: [8, 0.018, 0.1, 0.125] },
    welle: WELLE(0.2), luft: { druck: [7, 0.13, 0.03, 0.5] },
    // Straße
    auto_klein: REIFEN(0.21, 0.045), auto_sport: REIFEN(0.2, 0.055), auto_gelaende: REIFEN(0.2, 0.055, 2), auto_suv: REIFEN(0.2, 0.05), auto_oldtimer: REIFEN(0.18, 0.03), auto_pickup: REIFEN(0.185, 0.048, 2),
    auto_quad: REIFEN(0.22, 0.07, 2), auto_traktor: REIFEN(0.2, 0.08, 2), auto_lkw: REIFEN(0.085, 0.036), wohnmobil: REIFEN(0.14, 0.036), wohnmobil_kasten: REIFEN(0.15, 0.036), wohnmobil_t3: REIFEN(0.165, 0.038),
    expeditionsmobil: REIFEN(0.155, 0.052, 2), bus: REIFEN(0.09, 0.03), bus_doppel: REIFEN(0.095, 0.03),
    zug_dampf: { lin: [0, 0.07, 0.014, 0], druck: [8, 0.02, 0.125, 0.125] }, zug_tram: { lin: [0, 0.06, 0.013, 0] },
    // Zweirad
    motorrad_enduro: EIN(0.036, 2), motorrad_cross: EIN(0.036, 2), motorrad_chopper: EIN(0.042, 1), motorrad_gespann: { lin: [0.13, 0.17, 0.034, 1] },
    rad_renn: EIN(0.015, 0), rad_ebike: EIN(0.023, 1), mountainbike: EIN(0.028, 2), rad_liege: { lin: [0, 0.16, 0.016, 0], lin2: [0, 0, 0.016, 0] }, rad_lasten: EIN(0.024, 1),
    // zu Fuß
    laeufer: { druck: [1, 0.14, 0.07, 1] }, wanderer_trekking: MIT(SCHUHE, { stock: [4, 0.03, 0.23, 1] }), wanderer_nordic: MIT(SCHUHE, { stock: [4, 0.03, 0.23, 1] }),
    wanderer_hund: MIT(SCHUHE, { stock: [3, 0.07, 0.34, 0.5] }), wanderer_kinderwagen: MIT(SCHUHE, { lin: [0, 0.22, 0.016, 0] }),
    reiter: { druck: [2, 0.1, 0.1, 0.5] }, rollstuhl: { lin: [0, 0.22, 0.02, 0] }, rollstuhl_handbike: { lin: [0, 0.14, 0.016, 0], lin2: [0, 0, 0.016, 0] },
    skates: { druck: [6, 0.2, 0.09, 1] }, skates_board: { lin: [0, 0.04, 0.02, 0] }, skates_scooter: EIN(0.024, 0),
    // Winter
    ski_langlauf: { lin: [0, 0.055, 0.018, 0], stock: [4, 0.028, 0.18, 1] }, ski_tour: { lin: [0, 0.06, 0.024, 0], stock: [4, 0.028, 0.2, 1] },
    ski_skating: { druck: [6, 0.24, 0.13, 1], stock: [4, 0.026, 0.3, 1] }, ski_biathlon: { druck: [6, 0.24, 0.13, 1], stock: [4, 0.026, 0.3, 1] }, ski_snowboard: { lin: [0, 0, 0.085, 3] },
    ski_schlittschuh: { druck: [6, 0.22, 0.09, 1] }, schlitten: { lin: [0, 0.11, 0.016, 0], druck: [2, 0.05, 0.05, 0.25] }, schlitten_hunde: { lin: [0, 0.1, 0.015, 0], druck: [3, 0.045, 0.04, 0.25] },
    schlitten_motor: { lin: [0, 0.17, 0.018, 0], druck: [9, 0.022, 0.085, 0.125] },
    // Wasser
    boot: WELLE(0.24), boot_jetski: WELLE(0.26), boot_haus: WELLE(0.24), segelboot: WELLE(0.18, 0.024), segelboot_kat: WELLE(0.24, 0.024), faehre: WELLE(0.22, 0.028), faehre_kreuzfahrt: WELLE(0.18, 0.026), faehre_fracht: WELLE(0.18, 0.026),
    kajak: WELLE(0.15, 0.024), kajak_kanadier: WELLE(0.15, 0.024), kajak_rudern: WELLE(0.15, 0.024), kajak_raft: WELLE(0.22), sup: WELLE(0.15, 0.024), sup_wind: WELLE(0.17, 0.024), sup_kite: WELLE(0.1, 0.02), sup_wing: WELLE(0.1, 0.02),
    // Luft
    flugzeug: { lin: [0, 0.1, 0.05, 0], weich: 1 },
  };
  const GRUND = { auto: "reifen2", wohnmobil: "wohnmobil", bus: "bus", zug: "schiene", motorrad: "reifen1", rad: "rad", mountainbike: "mountainbike", wanderer: "schuhe", laeufer: "laeufer", skates: "skates", rollstuhl: "rollstuhl",
    reiter: "reiter", ski: "ski", schlitten: "schlitten", boot: "boot", segelboot: "segelboot", faehre: "faehre", kajak: "kajak", sup: "sup", flugzeug: "flugzeug", hubschrauber: "luft", drohne: "luft", gleitschirm: "luft", heissluftballon: "luft" };
  /** Muster zu einer Laufpunkt-Form („auto_suv“), einer Grundform („auto“) oder einem Musternamen; Unbekanntes: Schuhe. */
  function muster(name) {
    const n = String(name || "");
    return MUSTER[n] || MUSTER[GRUND[n]] || MUSTER[GRUND[n.split("_")[0]]] || SCHUHE;
  }
  /** halbe Bandbreite eines Musters in Modelllängen */
  function halbband(m) {
    let b = 0.05;
    for (const l of [m.lin, m.lin2]) if (l) b = Math.max(b, Math.abs(l[0]) + l[1] + l[2] * 1.8);
    for (const d of [m.druck, m.stock]) if (d) b = Math.max(b, d[0] === 5 ? d[1] : d[0] === 6 ? d[2] + d[1] * 0.45 : d[0] === 7 ? d[2] : d[0] >= 8 ? d[2] : d[2] + d[1]);
    return b * 1.12 + 0.035;
  }

  const VS = `
in vec2 a_a; in vec2 a_b;       // Mittellinie (Merkator, relativ zu u_rzOrigin), Glättung der Stufe und der nächsten
in vec2 a_na; in vec2 a_nb;     // Querrichtung dazu
in vec4 a_h;                    // Höhe (m), Quergefälle (m je Merkator-Einheit), Seite −1/+1, Strecke (Einheiten der Stufe, modulo)
in vec2 a_r;                    // Strecke 0…1 über den ganzen Track, Videosekunde
in vec4 a_color;
uniform vec2 u_rzOrigin; uniform mat4 u_rzMatRel;
uniform float u_t;              // 0…1 zwischen den Stufen
uniform float u_w;              // Modelllänge in Merkator-Einheiten
uniform float u_band;           // halbe Bandbreite in Modelllängen
uniform float u_heb;            // Tiefe vergleichen, als läge die Spur so viele Meter höher
out float v_x; out float v_s; out float v_rel; out float v_zeit; out vec4 v_color;
vec4 rzProject(vec3 p, float elevM) {
#ifdef GLOBE
  vec2 q = p.xy + u_rzOrigin;
  return interpolateProjection(q, projectToSphere(q), elevM);
#else
  return u_rzMatRel * vec4(p, 1.0);
#endif
}
void main() {
  vec2 n = mix(a_na, a_nb, u_t); float ln = length(n); n = ln > 1e-6 ? n / ln : a_na;
  float quer = a_h.z * u_band * u_w;
  vec2 xy = mix(a_a, a_b, u_t) + n * quer;
  float h = a_h.x + a_h.y * quer;
  float mz = cosh(3.14159265 * (1.0 - 2.0 * (xy.y + u_rzOrigin.y))) / 40075016.686;
  vec4 p = rzProject(vec3(xy, h * mz), h), o = rzProject(vec3(xy, (h + u_heb) * mz), h + u_heb);
  p.z = clamp(o.z / o.w, -1.0, 1.0) * p.w;
  gl_Position = p;
  v_x = a_h.z * u_band; v_s = a_h.w; v_rel = a_r.x; v_zeit = a_r.y; v_color = a_color;
}`;
  const FS = `#version 300 es
precision highp float;
in float v_x; in float v_s; in float v_rel; in float v_zeit; in vec4 v_color;
uniform float u_t; uniform vec2 u_bereich;
uniform vec4 u_lin, u_lin2, u_druck, u_stock; uniform vec3 u_weg;  // Verblassen: (Sekunden, halbe Linienbreite in Modelllängen, 1 = Linie erst nach den Abdrücken)
uniform vec3 u_opt;  // u_opt: (Dicke-Faktor, Schaum, weich)
uniform vec4 u_color; uniform float u_jetzt, u_glutSek; uniform int u_glutN; uniform float u_glutU[5]; uniform vec3 u_glutF[5];
out vec4 fragColor;
float px;   // Modelllängen je Bildpunkt
float ell(vec2 p, vec2 r) { return (length(p / r) - 1.0) * min(r.x, r.y); }
float strich(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }
// ein Abdruck; p = (quer nach außen, vorwärts), L = halbe Länge
float form(float art, vec2 p, float L) {
  if (art < 1.5) return min(ell(p - vec2(0.02 * L, 0.36 * L), vec2(0.40, 0.62) * L), ell(p - vec2(-0.02 * L, -0.68 * L), vec2(0.31, 0.32) * L));
  if (art < 2.5) { float d = max(abs(length(p * vec2(1.12, 0.95)) - 0.72 * L) - 0.24 * L, -(p.y + 0.42 * L)); return d; }
  if (art < 3.5) {
    float d = ell(p - vec2(0.0, -0.3 * L), vec2(0.52, 0.42) * L);
    d = min(d, ell(p - vec2(-0.6, 0.22) * L, vec2(0.2, 0.28) * L)); d = min(d, ell(p - vec2(0.6, 0.22) * L, vec2(0.2, 0.28) * L));
    return min(min(d, ell(p - vec2(-0.23, 0.62) * L, vec2(0.2, 0.3) * L)), ell(p - vec2(0.23, 0.62) * L, vec2(0.2, 0.3) * L));
  }
  return length(p) - L;
}
// Abstand zum Muster D bei Versatz q (Strecke in Modelllängen ab Mitte der Zelle)
float druck(vec4 D, float q, float x, float dick) {
  if (D.x < 4.5) {   // links/rechts abwechselnd
    float v = D.w * 0.25, a = D.x > 3.5 ? -1.0 : 1.0;   // Stöcke gegengleich zu den Füßen
    return min(form(D.x, vec2(-x - D.z, q - v * a), D.y), form(D.x, vec2(x - D.z, q + v * a), D.y));
  }
  if (D.x < 5.5) { float ax = abs(x); return max(abs(q + ax * 0.85 - 0.05 + 0.02 * sin(ax * 40.0)) * 0.76 - D.z * dick * (1.15 - ax / D.y * 0.7), ax - D.y); }
  if (D.x < 6.5) {
    float v = D.w * 0.25; vec2 e = vec2(0.42, 1.0) * D.y;
    return min(strich(vec2(-x - D.z, q - v), -e, e), strich(vec2(x - D.z, q + v), -e, e)) - 0.027 * dick;
  }
  if (D.x < 7.5) return strich(vec2(x, q), vec2(0.0, -D.y), vec2(0.0, D.y)) - D.z * dick;
  vec2 b = abs(vec2(x, q)) - vec2(D.z, D.y); return max(b.x, b.y);
}
vec2 reihe(vec4 D, float x, float zwei, float dick) {   // (immer sichtbar, zwischen den Stufen eingeblendet)
  if (D.x < 0.5) return vec2(9.0);
  float q = v_s / D.w;
  // immer: Vielfache des Abstands; eingeblendet: genau dazwischen — zusammen die Vielfachen der nächsten Stufe
  return vec2(druck(D, (fract(q + 0.5) - 0.5) * D.w * zwei, x, dick), druck(D, (fract(q) - 0.5) * D.w * zwei, x, dick));
}
float linie(vec4 Li, float dick) { return Li.z <= 0.0 ? 9.0 : abs(abs(v_x - Li.x) - Li.y) - max(Li.z * dick, 0.8 * px); }
float deck(float d, float w) { return 1.0 - smoothstep(-w, w, d); }
// Profil: 1 feine Rillen, 2 grobe Stollen, 3 Kantenspur (Snowboard)
float profil(vec4 Li, float dick) {
  float r = (abs(v_x - Li.x) - Li.y) / max(Li.z * dick, 0.8 * px), dunkel = 0.0;
  if (Li.w > 2.5) return 0.38 * (1.0 - smoothstep(0.62, 0.8, abs(r)));
  if (Li.w < 0.5) return 0.0;
  float p = Li.w > 1.5 ? 0.0625 : 0.03125, y = v_s / p, sch = abs(r) * 0.55;
  vec2 f = abs(vec2(fract(y + sch), fract(y * 2.0 + sch)) - 0.5) * 2.0;
  float g = Li.w > 1.5 ? 0.5 : 0.36, k = smoothstep(0.35, 0.65, u_t);
  vec2 s = smoothstep(vec2(g + 0.18), vec2(g - 0.18), f);
  dunkel = mix(s.x, s.y, k);
  float sicht = smoothstep(2.0, 5.0, p * exp2(u_t) * mix(1.0, 0.5, k) / px);   // aus der Ferne keine Rillen (Flimmern)
  return dunkel * sicht * (Li.w > 1.5 ? 0.6 : 0.42);
}
void main() {
  if (v_rel < u_bereich.x || v_rel > u_bereich.y) discard;
  px = max(1e-5, fwidth(v_x)); float py = fwidth(v_s) * exp2(u_t), aa = 0.75 * max(px, min(py, px * 4.0));
  float zwei = exp2(u_t), neu = smoothstep(0.35, 0.65, u_t), dick = u_opt.x, x = v_x;
  float dL = linie(u_lin, dick), dL2 = linie(u_lin2, dick);
  vec2 dr = min(reihe(u_druck, x, zwei, dick), reihe(u_stock, x, zwei, dick));
  float dB = min(min(dL, dL2), dr.x);
  float rand = max(0.018, 1.3 * px);
  float a = max(deck(dB, aa), neu * deck(dr.y, aa));
  float saum = max(1.0 - smoothstep(0.0, rand, dB), neu * (1.0 - smoothstep(0.0, rand, dr.y)));
  if (u_opt.z > 0.5) { a = exp(-2.2 * pow(max(0.0, dL + u_lin.z) / u_lin.z, 2.0)) * 0.85; saum = 0.0; }   // Kondensstreifen
  vec4 c = v_color * u_color;
  if (u_glutSek > 0.0 && u_glutN > 0) {
    float u = clamp((u_jetzt - v_zeit) / u_glutSek, 0.0, 1.0);
    vec3 g = u_glutF[0]; float uv = u_glutU[0];
    for (int i = 1; i < u_glutN; i++) { g = mix(g, u_glutF[i], clamp((u - uv) / max(1e-4, u_glutU[i] - uv), 0.0, 1.0)); uv = u_glutU[i]; }
    c.rgb = mix(g, c.rgb, clamp((u - uv) / max(1e-4, 1.0 - uv), 0.0, 1.0));
  }
  float dk = 0.0;
  if (dL < aa) dk = profil(u_lin, dick);
  vec3 f = c.rgb * (1.0 - dk);
  if (u_opt.y > 0.5) { f = mix(f, vec3(1.0), 0.35); saum *= 0.6; }
  if (u_opt.z > 0.5) f = mix(f, vec3(1.0), 0.45);
  if (u_weg.y > 0.0 && u_weg.z < 0.5) f = mix(f, vec3(1.0), 0.5);   // auf der durchgehenden Linie: hellere Abdrücke, sonst gehen sie in ihr unter
  // dunkler Saum: hebt die Spur von hellem und dunklem Untergrund ab
  // nur Abdrücke (Schuhe, Hufe, Pfoten): zarter Trampelpfad darunter — aus der Ferne bleibt der Verlauf des Wegs lesbar
  float pfad = u_lin.z <= 0.0 && u_lin2.z <= 0.0 && u_druck.x > 0.5 ? deck(abs(x) - max(0.04, 0.8 * px), aa) * 0.42 * (1.0 - a) : 0.0;
  // Verblassen: die Abdrücke lösen sich mit ihrem Alter auf, darunter liegt auf Wunsch die normale Linie
  float da = u_weg.x > 0.0 ? 1.0 - smoothstep(0.3, 1.0, (u_jetzt - v_zeit) / u_weg.x) : 1.0;
  a *= da; saum *= da; pfad *= da;
  float A = a + (1.0 - a) * saum * 0.5;
  if (u_weg.y > 0.0) pfad = max(pfad, deck(abs(x) - u_weg.y, 0.75 * px) * (u_weg.z > 0.5 ? 1.0 - da : 1.0) * (1.0 - a));
  float P = pfad * (1.0 - (1.0 - a) * saum * 0.5), B = A; A = B + (1.0 - B) * P;
  if (A * c.a <= 0.003) discard;
  vec3 aus = (f * a + c.rgb * 0.16 * (1.0 - a) * saum * 0.5 + c.rgb * (1.0 - B) * P) / A;
  fragColor = vec4(aus * A * c.a, A * c.a);
}`;

  const mercX = (lng) => 0.5 + lng / 360;
  const mercY = (lat) => { const s = Math.sin(lat * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
  const lngVon = (x) => (x - 0.5) * 360;
  const latVon = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
  const farbe = (hex, o) => window.rzLine3d.hexToRgba(hex, o);
  function shader(gl, typ, src) {
    const s = gl.createShader(typ); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("rz-spur Shader: " + gl.getShaderInfoLog(s));
    return s;
  }

  function create(id, opts) {
    opts = opts || {};
    return {
      id, type: "custom", renderingMode: "3d", __rzSpur: true,
      _map: null, _gl: null, _prog: null, _tracks: [], _ranges: null, _teile: null, _laeufe: [], _boden: null,
      onAdd(map, gl) {
        this._map = map; this._gl = gl;
        this._demNeu = (e) => { try { const tr = map.getTerrain && map.getTerrain(); if (tr && e && e.sourceId === tr.source && e.tile) { this._hoeheAlt = true; this._zeitDem = performance.now(); map.triggerRepaint(); } } catch (_) {} };
        map.on("sourcedata", this._demNeu);
      },
      onRemove(map, gl) {
        try { map.off("sourcedata", this._demNeu); } catch (_) {}
        try { if (this._vbo) gl.deleteBuffer(this._vbo); if (this._ibo) gl.deleteBuffer(this._ibo); if (this._prog) gl.deleteProgram(this._prog); } catch (_) {}
        this._vbo = this._ibo = this._prog = null; this._gl = null; this._teile = null;
      },
      setTracks(tracks) {
        this._tracks = tracks || []; this._teile = null; this._boden = null; this._basis = null;
        try { if (this._map) this._map.triggerRepaint(); } catch (_) {}
      },
      setRanges(r) { this._ranges = r ? r.map(x => x ? x.slice() : null) : null; try { if (this._map) this._map.triggerRepaint(); } catch (_) {} },
      refreshElevation() { this._hoeheAlt = true; try { if (this._map) this._map.triggerRepaint(); } catch (_) {} },
      /** Stützstellen (Rohpunkte + Zwischenpunkte) mit Strecke — hängt nicht am Zoom */
      _basisBauen(t) {
        const c = t.coords, n = c.length, X = new Float64Array(n), Y = new Float64Array(n), S = new Float64Array(n);
        for (let i = 0; i < n; i++) { X[i] = mercX(+c[i][0]); Y[i] = mercY(+c[i][1]); if (i) S[i] = S[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]); }
        const T = S[n - 1];
        if (!(T > 0) || !isFinite(T)) return null;
        const schritt = Math.max(T / MAX_ZWISCHEN, 25 / 40075016.686);
        const px = [], py = [], ps = [], seg = [], an = [];
        for (let i = 0; i < n - 1; i++) {
          const d = S[i + 1] - S[i]; if (!(d > 0)) continue;
          const k = Math.max(1, Math.ceil(d / schritt));
          for (let j = 0; j < k; j++) { const u = j / k; px.push(X[i] + (X[i + 1] - X[i]) * u); py.push(Y[i] + (Y[i + 1] - Y[i]) * u); ps.push(S[i] + d * u); seg.push(i); an.push(u); }
        }
        px.push(X[n - 1]); py.push(Y[n - 1]); ps.push(T); seg.push(n - 2); an.push(1);
        const m = px.length, ix = new Float64Array(m), iy = new Float64Array(m);   // Integral der Lage über die Strecke → Mittelwert in O(1)
        for (let i = 1; i < m; i++) { const d = ps[i] - ps[i - 1]; ix[i] = ix[i - 1] + ((px[i] + px[i - 1]) / 2 - px[0]) * d; iy[i] = iy[i - 1] + ((py[i] + py[i - 1]) / 2 - py[0]) * d; }
        return { S, T, px, py, ps, seg, an, ix, iy, m, ox: px[0], oy: py[0] };
      },
      /** Mittellinie, über ± w der Strecke gemittelt: [x, y, Querrichtung] je Stützstelle, relativ zum Ursprung */
      _glatt(B, w) {
        const { ps, px, py, ix, iy, m, T } = B, aus = new Float64Array(m * 4);
        let a = 0, b = 0;
        const bei = (i, s, was) => {   // Integral bzw. Lage bei Strecke s im Stück i…i+1
          const d = ps[i + 1] - ps[i], u = d > 0 ? (s - ps[i]) / d : 0, x = px[i] + (px[i + 1] - px[i]) * u, y = py[i] + (py[i + 1] - py[i]) * u;
          if (was) return [x, y];
          return [ix[i] + ((px[i] + x) / 2 - px[0]) * (s - ps[i]), iy[i] + ((py[i] + y) / 2 - py[0]) * (s - ps[i])];
        };
        for (let i = 0; i < m; i++) {
          const s = ps[i], h = Math.min(w, s, T - s), h2 = Math.max(h, T * 1e-7);
          const s0 = Math.max(0, s - h2), s1 = Math.min(T, s + h2);
          // Fenster wandert (am Ende schrumpft es): Zeiger in beide Richtungen nachführen
          while (a < m - 2 && ps[a + 1] < s0) a++; while (a > 0 && ps[a] > s0) a--;
          while (b < m - 2 && ps[b + 1] < s1) b++; while (b > 0 && ps[b] > s1) b--;
          const I0 = bei(a, s0), I1 = bei(b, s1), P0 = bei(a, s0, true), P1 = bei(b, s1, true), d = s1 - s0;
          if (h > T * 1e-7) { aus[4 * i] = (I1[0] - I0[0]) / d + px[0] - B.ox; aus[4 * i + 1] = (I1[1] - I0[1]) / d + py[0] - B.oy; }
          else { aus[4 * i] = px[i] - B.ox; aus[4 * i + 1] = py[i] - B.oy; }
          let tx = P1[0] - P0[0], ty = P1[1] - P0[1]; const l = Math.hypot(tx, ty);
          if (l > 0) { aus[4 * i + 2] = -ty / l; aus[4 * i + 3] = tx / l; } else if (i) { aus[4 * i + 2] = aus[4 * i - 2]; aus[4 * i + 3] = aus[4 * i - 1]; } else aus[4 * i + 2] = 1;
        }
        return aus;
      },
      _hoehe(x, y, ersatz) {
        try { const m = this._map; if (m.getTerrain && m.getTerrain()) { const e = m.queryTerrainElevation([lngVon(x), latVon(y)]); if (typeof e === "number" && isFinite(e)) return e; return ersatz; } } catch (_) {}
        return 0;
      },
      _bauen(k) {
        const gl = this._gl, t = this._tracks[0];
        this._laeufe = []; this._stufe = k;
        if (!t || !t.coords || t.coords.length < 2) { this._teile = 0; return; }
        const B = this._basis || (this._basis = this._basisBauen(t));
        if (!B) { this._teile = 0; return; }
        const U = Math.pow(2, -k), m = B.m, A = this._glatt(B, GLATT * U), C = this._glatt(B, GLATT * U / 2);
        // Höhen: Mitte und Quergefälle über die Bandbreite
        const alt = this._boden && this._boden.length === m ? this._boden : null, H = new Float64Array(m), Q = new Float64Array(m), q = 0.2 * U;
        const gelaende = !!(this._map.getTerrain && this._map.getTerrain());
        for (let i = 0; i < m && gelaende; i++) {
          const x = B.ox + C[4 * i], y = B.oy + C[4 * i + 1], nx = C[4 * i + 2] * q, ny = C[4 * i + 3] * q;
          H[i] = this._hoehe(x, y, alt ? alt[i] : (i ? H[i - 1] : 0));
          Q[i] = (this._hoehe(x + nx, y + ny, H[i]) - this._hoehe(x - nx, y - ny, H[i])) / (2 * q);
        }
        this._boden = H;
        const weiss = [1, 1, 1, 1], F = 18, segs = m - 1, V = new Float32Array(segs * 4 * F), I = new Uint32Array(segs * 6);
        const sek = (i) => t.zeiten ? (+t.zeiten[B.seg[i]] || 0) * (1 - B.an[i]) + (+t.zeiten[B.seg[i] + 1] || 0) * B.an[i] : 0;
        for (let s = 0; s < segs; s++) {
          const basis = Math.floor(B.ps[s] / (MOD * U)) * MOD * U, fs = t.segColors && t.segColors[B.seg[s]], u0 = B.an[s], u1 = B.seg[s + 1] === B.seg[s] ? B.an[s + 1] : 1;
          const mf = (u) => fs ? [0, 1, 2, 3].map(z => fs[0][z] + (fs[1][z] - fs[0][z]) * u) : weiss, f0 = mf(u0), f1 = mf(u1);
          for (let v = 0; v < 4; v++) {
            const i = s + (v >> 1), seite = v & 1 ? 1 : -1, f = v >> 1 ? f1 : f0;
            V.set([A[4 * i], A[4 * i + 1], C[4 * i], C[4 * i + 1], A[4 * i + 2], A[4 * i + 3], C[4 * i + 2], C[4 * i + 3], H[i], Q[i], seite, (B.ps[i] - basis) / U, B.ps[i] / B.T, sek(i), f[0], f[1], f[2], f[3]], (s * 4 + v) * F);
          }
          const o = s * 4; I.set([o, o + 1, o + 2, o + 1, o + 3, o + 2], s * 6);
        }
        if (!this._vbo) { this._vbo = gl.createBuffer(); this._ibo = gl.createBuffer(); }
        gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo); gl.bufferData(gl.ARRAY_BUFFER, V, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I, gl.STATIC_DRAW);
        // Läufe gleicher Art (Etappe mit Flug → Auto …)
        const ab = (t.abschnitte && t.abschnitte.length ? t.abschnitte : [{ ab: 0, muster: "schuhe" }]);
        let j = 0;
        ab.forEach((a, z) => {
          const bisSeg = z + 1 < ab.length ? ab[z + 1].ab : Infinity, von = j;
          while (j < segs && B.seg[j] < bisSeg) j++;
          if (j > von) this._laeufe.push({ von, n: j - von, m: muster(a.muster), name: a.muster });
        });
        this._teile = segs;
      },
      _programm(gl, sd) {
        const define = sd ? String(sd.define || "") : "", vor = sd ? String(sd.vertexShaderPrelude || "") : "";
        if (this._prog && this._define === define) return;
        const p = gl.createProgram();
        gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, "#version 300 es\nprecision highp float;\n" + define + "\n" + vor + "\n" + VS)); gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("rz-spur Link: " + gl.getProgramInfoLog(p));
        if (this._prog) gl.deleteProgram(this._prog);
        this._prog = p; this._define = define; this._u = {};
      },
      _ort(name) { const u = this._u; return u[name] !== undefined ? u[name] : (u[name] = this._gl.getUniformLocation(this._prog, name)); },
      render(gl, args) {
        const t = this._tracks[0], map = this._map;
        if (!t || !t.coords || t.coords.length < 2) return;
        const pd = args && args.defaultProjectionData, mx = pd && pd.mainMatrix ? pd.mainMatrix : args;
        if (!mx || mx.length !== 16) return;
        // Modelllänge in Merkator-Einheiten; Stufe k und Zwischenlage t aus ihrer Zweierpotenz
        const welt = (map.transform && map.transform.worldSize) || 512 * Math.pow(2, map.getZoom());
        const W = Math.max(4, +opts.laenge() || 58) / welt, e = -Math.log2(W), k = Math.floor(e), jetztMs = performance.now();
        const zBoden = Math.floor(map.getZoom());
        let bereit = true;
        const tr = map.getTerrain && map.getTerrain();
        if (tr && map.isSourceLoaded) { try { bereit = !!map.isSourceLoaded(tr.source); } catch (_) {} }
        // Hängt eine einzelne Kachel, gilt die Quelle nie als geladen: dann mit den vorhandenen Höhen vorläufig bauen (sonst läge
        // die Spur unsichtbar unter dem Gelände) und noch einmal, sobald alles da ist
        const seitBau = jetztMs - (this._zeitBau || 0), frisch = bereit ? (this._hoeheAlt || this._vorlaeufig) && seitBau > 200
          : this._hoeheAlt && seitBau > 800 && jetztMs - (this._zeitDem || 0) > 150;
        if (this._teile == null || this._stufe !== k || this._zBoden !== zBoden || frisch) {
          this._zBoden = zBoden; this._zeitBau = jetztMs; this._vorlaeufig = !bereit; if (bereit || frisch) this._hoeheAlt = false;
          this._bauen(k);
        } else if (this._hoeheAlt || (this._vorlaeufig && bereit)) map.triggerRepaint();   // Wartezeit abwarten
        if (!this._teile) return;
        try { this._programm(gl, args && args.shaderData); } catch (err) { if (!this._gemeldet) { this._gemeldet = true; console.warn(String(err)); if (window.applog) window.applog("warn", "[spur] " + err); } return; }
        const B = this._basis, u = (n) => this._ort(n);
        gl.useProgram(this._prog);
        const mr = new Float64Array(16); for (let i = 0; i < 16; i++) mr[i] = +mx[i];
        for (let i = 0; i < 4; i++) mr[12 + i] = +mx[i] * B.ox + +mx[4 + i] * B.oy + +mx[12 + i];
        gl.uniformMatrix4fv(u("u_rzMatRel"), false, new Float32Array(mr)); gl.uniform2f(u("u_rzOrigin"), B.ox, B.oy);
        if (pd) {
          gl.uniformMatrix4fv(u("u_projection_matrix"), false, mx);
          if (pd.fallbackMatrix) gl.uniformMatrix4fv(u("u_projection_fallback_matrix"), false, pd.fallbackMatrix);
          if (pd.tileMercatorCoords) gl.uniform4fv(u("u_projection_tile_mercator_coords"), pd.tileMercatorCoords);
          if (pd.clippingPlane) gl.uniform4fv(u("u_projection_clipping_plane"), pd.clippingPlane);
          gl.uniform1f(u("u_projection_transition"), +pd.projectionTransition || 0);
        }
        gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.disable(gl.CULL_FACE);
        gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);
        const orte = []; let off = 0;
        for (const [n, g] of [["a_a", 2], ["a_b", 2], ["a_na", 2], ["a_nb", 2], ["a_h", 4], ["a_r", 2], ["a_color", 4]]) {
          const l = gl.getAttribLocation(this._prog, n); if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, g, gl.FLOAT, false, 72, off); orte.push(l); } off += g * 4;
        }
        // gezeichneter Bereich (Punktindizes mit Bruchteil → Strecke 0…1)
        const S = B.S, n = S.length, anteil = (f) => { const x = Math.max(0, Math.min(n - 1, +f || 0)), i = Math.min(n - 2, Math.floor(x)); return (S[i] + (S[i + 1] - S[i]) * (x - i)) / B.T; };
        const r = this._ranges && this._ranges[0], von = r ? anteil(r[0]) : 0, bis = r ? anteil(r[1]) : 1;
        this._stand = { von, bis, stufe: k, t: e - k, laengePx: W * welt, muster: this._laeufe.map(l => l.name) };   // Prüfstand
        gl.uniform2f(u("u_bereich"), von, bis);
        const lat = latVon(B.oy), wM = W * 40075016.686 * Math.cos(lat * Math.PI / 180);
        gl.uniform1f(u("u_heb"), Math.max(8, Math.min(120, 0.8 * wM)));
        const fa = farbe(t.color, t.opacity == null ? 1 : t.opacity);
        gl.uniform4f(u("u_color"), fa[0], fa[1], fa[2], fa[3]);
        const G = t.glut && t.zeiten && t.glut.sek > 0 ? t.glut : null, st = G ? G.stufen.slice(0, 5) : [];
        gl.uniform1f(u("u_jetzt"), opts.jetzt ? +opts.jetzt() || 0 : 0); gl.uniform1f(u("u_glutSek"), G ? G.sek : 0); gl.uniform1i(u("u_glutN"), st.length);
        if (st.length) { const gu = new Float32Array(5), gf = new Float32Array(15); st.forEach((s, i) => { gu[i] = s[0]; gf.set(farbe(s[1], 1).slice(0, 3), 3 * i); }); gl.uniform1fv(u("u_glutU[0]"), gu); gl.uniform3fv(u("u_glutF[0]"), gf); }
        // Verblassen: normale Linie darunter in derselben Breite wie die flache Linie
        const weg = t.weg && t.zeiten && t.weg.sek > 0 ? t.weg : null, halbL = weg && weg.rest !== "nichts" ? 0.5 * Math.max(1, +t.linienPx || 3) / (W * welt) : 0;
        gl.uniform3f(u("u_weg"), weg ? weg.sek : 0, halbL, weg && weg.rest === "wechsel" ? 1 : 0);
        const dick = Math.max(0.5, Math.min(2.2, opts.dicke ? +opts.dicke() || 1 : 1)), leer = [0, 0, 0, 0];
        for (const l of this._laeufe) {
          const m = l.m;
          gl.uniform1f(u("u_t"), e - k); gl.uniform1f(u("u_w"), W); gl.uniform1f(u("u_band"), Math.max(halbband(m) * Math.max(1, Math.sqrt(dick)), halbL ? halbL * 1.3 + 2 / (W * welt) : 0));
          gl.uniform4fv(u("u_lin"), m.lin || leer); gl.uniform4fv(u("u_lin2"), m.lin2 || leer); gl.uniform4fv(u("u_druck"), m.druck || leer); gl.uniform4fv(u("u_stock"), m.stock || leer);
          gl.uniform3f(u("u_opt"), dick, m.schaum ? 1 : 0, m.weich ? 1 : 0);
          gl.drawElements(gl.TRIANGLES, l.n * 6, gl.UNSIGNED_INT, l.von * 24);
        }
        for (const l of orte) gl.disableVertexAttribArray(l);
      },
    };
  }
  window.rzSpur = { create, muster, MUSTER, GRUND };
})();
