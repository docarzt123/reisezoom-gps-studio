/* rz-modelle.js — 3D-Modelle aller Verkehrsarten aus einfachen Körpern (08.11.2026, aus dem Prototyp der Web-Fassung)
 *
 * In der App: Laufpunkt mit „Fahrzeug-Aussehen: 3D-Modell“ — rz-figur3d.js zeichnet `mesh(art, phase)` als three.js-Körper
 * (Farben je Rolle, farbe/farbe2 aus den Symbolfarben), `vorschau(art, px, p)` malt die Auswahlkacheln.
 * Bei Änderungen an den Modellen: dieselbe Datei gibt es in der Web-Fassung — beide pflegen.
 *
 *
 * Marc, 08.11.2026: „bau jetzt ein detaillierteres Flugzeug, und zeige mir das von allen Seiten. Und mach gleich alle anderen
 * Fahrzeuge usw., die wir haben“ — die 20 Arten des Studios (studio.js ARTEN). Vorher: „lass mal so [einfache Körper], das
 * passt für den Anfang. So kann man auch einfach die Farbe ändern.“
 *
 * Jedes Modell wird in Metern gebaut (x rechts, y vorn, z oben) und dann auf Länge 1 (größte Ausdehnung) gebracht.
 * Bodenmodelle stehen mit z = 0 auf dem Boden, Luftmodelle (Flugzeug, Hubschrauber, Gleitschirm, Ballon) sind um ihre
 * Mitte gelegt. Jede Fläche trägt eine Rolle (farbe, farbe2, weiss, glas …) → Farbe erst beim Zeichnen.
 * Regel (Flimmern am Autodach, 08.11.2026): keine zwei sichtbaren Flächen in derselben Ebene.
 *
 *   const m = rzModelle.mesh("flugzeug");        // {pos: Float32Array, nor: Float32Array, rolle: [], luft: bool}
 *   rzModelle.mesh("wanderer", phase, ruhe)      // ruhe 0…1: in die Ruhepose (gerade stehen, Pedale waagrecht …)
 *   rzModelle.farbe("farbe", { farbe: "#48D6C4", farbe2: "#FF896B" })   // → [r, g, b] 0…1
 */
(function () {
  "use strict";
  const PI = Math.PI;

  // ── Baukasten ─────────────────────────────────────────────────────────────
  function Teile() { this.pos = []; this.nor = []; this.rolle = []; }
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const kreuz = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const mittel = (P) => [0, 1, 2].map((k) => P.reduce((s, p) => s + p[k], 0) / P.length);
  Teile.prototype.dreieck = function (a, b, c, rolle, mitte) {
    let n = norm(kreuz(sub(b, a), sub(c, a)));
    const f = sub(mittel([a, b, c]), mitte);
    if (n[0] * f[0] + n[1] * f[1] + n[2] * f[2] < 0) n = n.map((x) => -x);
    for (const p of [a, b, c]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.rolle.push(rolle); }
  };
  Teile.prototype.viereck = function (a, b, c, d, rolle, mitte) { this.dreieck(a, b, c, rolle, mitte); this.dreieck(a, c, d, rolle, mitte); };
  /** 20.12.2026 (Marc: „muss das alles so krass eckig sein? gerade die Menschen und Pferde“) — Drei- oder Viereck mit einer
   *  eigenen Normalen je Ecke: runde Körper (Kugel, Rohr, Rumpf) werden weich schattiert statt Fläche für Fläche. */
  Teile.prototype.eck = function (P, N, rolle) {
    const put = (i) => { this.pos.push(P[i][0], P[i][1], P[i][2]); this.nor.push(N[i][0], N[i][1], N[i][2]); this.rolle.push(rolle); };
    put(0); put(1); put(2);
    if (P.length === 4) { put(0); put(2); put(3); }
  };
  /** Sechsflächner aus 8 Ecken: unten b0..b3, oben t0..t3 (gleiche Umlaufrichtung) */
  Teile.prototype.quader = function (P, rolle) {
    const m = mittel(P), [b0, b1, b2, b3, t0, t1, t2, t3] = P;
    this.viereck(b0, b1, b2, b3, rolle, m); this.viereck(t0, t1, t2, t3, rolle, m);
    this.viereck(b0, b1, t1, t0, rolle, m); this.viereck(b1, b2, t2, t1, rolle, m);
    this.viereck(b2, b3, t3, t2, rolle, m); this.viereck(b3, b0, t0, t3, rolle, m);
  };
  Teile.prototype.kasten = function (x0, x1, y0, y1, z0, z1, rolle) {
    this.quader([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], rolle);
  };
  /** Flügel/Leitwerk waagrecht: Wurzel (x0, Vorderkante y, Hinterkante y, z, Dicke) → Spitze (x1, …) */
  Teile.prototype.fluegel = function (x0, v0, h0, z0, d0, x1, v1, h1, z1, d1, rolle) {
    this.quader([[x0, v0, z0 - d0 / 2], [x0, h0, z0 - d0 / 3], [x1, h1, z1 - d1 / 2], [x1, v1, z1 - d1 / 2],
                 [x0, v0, z0 + d0 / 2], [x0, h0, z0 + d0 / 3], [x1, h1, z1 + d1 / 2], [x1, v1, z1 + d1 / 2]], rolle);
  };
  /** Flosse senkrecht: Fuß (z0, Vorderkante y, Hinterkante y, Dicke) → Spitze (z1, …) */
  Teile.prototype.flosse = function (z0, v0, h0, d0, z1, v1, h1, d1, rolle, x = 0) {
    this.quader([[x - d0 / 2, v0, z0], [x - d0 / 2, h0, z0], [x - d1 / 2, h1, z1], [x - d1 / 2, v1, z1],
                 [x + d0 / 2, v0, z0], [x + d0 / 2, h0, z0], [x + d1 / 2, h1, z1], [x + d1 / 2, v1, z1]], rolle);
  };
  /** Prisma: Umriss in der xy-Ebene, von z0 bis z1 */
  Teile.prototype.platte = function (umriss, z0, z1, rolle) {
    const A = umriss.map(([x, y]) => [x, y, z0]), B = umriss.map(([x, y]) => [x, y, z1]), m = mittel(A.concat(B)), n = umriss.length;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.viereck(A[i], A[j], B[j], B[i], rolle, m); }
    const ma = mittel(A), mb = mittel(B);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.dreieck(ma, A[i], A[j], rolle, m); this.dreieck(mb, B[j], B[i], rolle, m); }
  };
  /** Rumpf aus Ringen entlang einer Achse: ringe = [{a (Lage auf der Achse), rx, rz, cx, cz}], rolleFn(w, a) je Fläche.
   *  Achse "y" (Standard): Ring in x/z; Achse "z": Ring in x/y (rz → y-Radius, cz → y-Mitte). w = Winkel ab +x, π/2 = oben/vorn. */
  Teile.prototype.rumpf = function (ringe, n, rolleFn, achse = "y", kappeRolle) {
    const P = ringe.map((r) => Array.from({ length: n }, (_, i) => {
      const w = i / n * 2 * PI, u = (r.cx || 0) + Math.cos(w) * r.rx, v = (r.cz || 0) + Math.sin(w) * r.rz;
      return achse === "z" ? [u, v, r.a] : [u, r.a, v];
    }));
    const mitteVon = (r) => achse === "z" ? [r.cx || 0, r.cz || 0, r.a] : [r.cx || 0, r.a, r.cz || 0];
    // weich schattiert: Normale je Ecke = Mittel der Flächen rundherum
    const F = [];
    for (let k = 0; k + 1 < ringe.length; k++) {
      const m = mittel([mitteVon(ringe[k]), mitteVon(ringe[k + 1])]); F.push([]);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, q = [P[k][i], P[k][j], P[k + 1][j], P[k + 1][i]];
        let f = kreuz(sub(q[2], q[0]), sub(q[3], q[1])); const aus = sub(mittel(q), m);
        if (f[0] * aus[0] + f[1] * aus[1] + f[2] * aus[2] < 0) f = f.map((x) => -x);
        F[k].push(norm(f));
      }
    }
    const NV = (k, i) => { const v = [0, 0, 0];
      for (const kk of [k - 1, k]) if (kk >= 0 && kk < F.length) for (const ii of [(i + n - 1) % n, i]) for (let q = 0; q < 3; q++) v[q] += F[kk][ii][q];
      return norm(v); };
    for (let k = 0; k + 1 < ringe.length; k++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, w = (i + 0.5) / n * 2 * PI;
      this.eck([P[k][i], P[k][j], P[k + 1][j], P[k + 1][i]], [NV(k, i), NV(k, j), NV(k + 1, j), NV(k + 1, i)], rolleFn(w, (ringe[k].a + ringe[k + 1].a) / 2));
    }
    for (const k of [0, ringe.length - 1]) {
      const r = ringe[k]; if (r.rx < 1e-3 && r.rz < 1e-3) continue;
      const c = mitteVon(r), aussen = mittel([mitteVon(ringe[0]), mitteVon(ringe[ringe.length - 1])]);
      const innen = c.map((x, q) => x + (aussen[q] - x) * 0.01);
      for (let i = 0; i < n; i++) this.dreieck(c, P[k][i], P[k][(i + 1) % n], kappeRolle || rolleFn(PI / 2, r.a), innen);
    }
  };
  /** Schlauch entlang von Punkten K = [[p, rx, ry]] (ry fehlt = rund): eine durchgehende, weich schattierte Haut mit `n`
   *  Seiten, Enden geschlossen. rx liegt in Richtung `quer`, ry senkrecht dazu. Für Rumpf, Arme, Beine, Tierleiber —
   *  ohne die Stufen und Knicke aneinandergesetzter Rohre (20.12.2026, Marc: „muss das alles so krass eckig sein?“). */
  Teile.prototype.schlauch = function (K, rolle, n = 10, quer = [1, 0, 0]) {
    const sk = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], L = K.length, ges = norm(sub(K[L - 1][0], K[0][0]));
    const q0 = Math.abs(sk(ges, quer)) > 0.8 ? [quer[1], quer[2], quer[0]] : quer;
    let uAlt = null;
    const P = K.map(([c, rx, ry], k) => {
      const tg = norm(sub(K[Math.min(L - 1, k + 1)][0], K[Math.max(0, k - 1)][0])), d = sk(q0, tg);
      let u = [q0[0] - tg[0] * d, q0[1] - tg[1] * d, q0[2] - tg[2] * d];
      u = (Math.hypot(u[0], u[1], u[2]) < 0.2 && uAlt) ? uAlt : norm(u); uAlt = u;
      const w = kreuz(tg, u), r2 = ry == null ? rx : ry;
      return Array.from({ length: n }, (_, i) => { const a = i / n * 2 * PI, x = Math.cos(a) * rx, y = Math.sin(a) * r2;
        return [c[0] + u[0] * x + w[0] * y, c[1] + u[1] * x + w[1] * y, c[2] + u[2] * x + w[2] * y]; });
    });
    const F = [];
    for (let k = 0; k + 1 < L; k++) { const m = mittel([K[k][0], K[k + 1][0]]); F.push([]);
      for (let i = 0; i < n; i++) { const j = (i + 1) % n, e = [P[k][i], P[k][j], P[k + 1][j], P[k + 1][i]];
        let f = kreuz(sub(e[2], e[0]), sub(e[3], e[1])); if (sk(f, sub(mittel(e), m)) < 0) f = f.map((x) => -x);
        F[k].push(norm(f)); } }
    const NV = (k, i) => { const v = [0, 0, 0];
      for (const kk of [k - 1, k]) if (kk >= 0 && kk < F.length) for (const ii of [(i + n - 1) % n, i]) for (let q = 0; q < 3; q++) v[q] += F[kk][ii][q];
      return norm(v); };
    for (let k = 0; k + 1 < L; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n;
      this.eck([P[k][i], P[k][j], P[k + 1][j], P[k + 1][i]], [NV(k, i), NV(k, j), NV(k + 1, j), NV(k + 1, i)], rolle); }
    for (const [k, nach] of [[0, 1], [L - 1, L - 2]]) { const ax = norm(sub(K[k][0], K[nach][0]));
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.eck([K[k][0], P[k][i], P[k][j]], [ax, NV(k, i), NV(k, j)], rolle); } }
  };
  /** Rohr von a nach b (Radius r, am Ende r2) mit Deckeln */
  Teile.prototype.rohr = function (a, b, r, rolle, n = 8, r2) {
    const d = norm(sub(b, a)), hilf = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u = norm(kreuz(d, hilf)), v = kreuz(d, u), rr = r2 == null ? r : r2;
    const ring = (p, rad) => Array.from({ length: n }, (_, i) => { const w = i / n * 2 * PI, c = Math.cos(w) * rad, s = Math.sin(w) * rad;
      return [p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s]; });
    const A = ring(a, r), B = ring(b, rr), m = mittel([a, b]);
    // ab sechs Seiten rund gemeint → weich schattiert (Normale radial, bei einem Kegel mitgeneigt); Vierkant bleibt kantig
    const steig = (r - rr) / (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1);
    const nr = (i) => { const w = i / n * 2 * PI, c = Math.cos(w), s = Math.sin(w); return norm([u[0] * c + v[0] * s + d[0] * steig, u[1] * c + v[1] * s + d[1] * steig, u[2] * c + v[2] * s + d[2] * steig]); };
    for (let i = 0; i < n; i++) { const j = (i + 1) % n;
      if (n >= 6) this.eck([A[i], A[j], B[j], B[i]], [nr(i), nr(j), nr(j), nr(i)], rolle); else this.viereck(A[i], A[j], B[j], B[i], rolle, m); }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.dreieck(a, A[i], A[j], rolle, m); this.dreieck(b, B[j], B[i], rolle, m); }
  };
  /** Kugel / Ellipsoid um c mit Halbachsen s = [sx, sy, sz] */
  Teile.prototype.kugel = function (c, s, rolle, nb = 6, nl = 10, rolleFn) {
    const p = (i, j) => { const th = i / nb * PI - PI / 2, ph = j / nl * 2 * PI; return [c[0] + Math.cos(th) * Math.cos(ph) * s[0], c[1] + Math.cos(th) * Math.sin(ph) * s[1], c[2] + Math.sin(th) * s[2]]; };
    const nv = (q) => norm([(q[0] - c[0]) / (s[0] * s[0]), (q[1] - c[1]) / (s[1] * s[1]), (q[2] - c[2]) / (s[2] * s[2])]);   // weich: Normale des Ellipsoids
    const e = (...Q) => this.eck(Q, Q.map(nv), this._r);
    for (let i = 0; i < nb; i++) for (let j = 0; j < nl; j++) {
      this._r = rolleFn ? rolleFn(i, j) : rolle;
      if (i === 0) e(p(0, 0), p(1, j + 1), p(1, j));
      else if (i === nb - 1) e(p(i, j), p(i, j + 1), p(nb, 0));
      else e(p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j));
    }
  };
  /** Rad eines Autos/Motorrads: Reifen, Felge, 5 Speichen (drehen mit `dreh` Bogenmaß), Nabe */
  Teile.prototype.rad = function (x, y, z, r, breite, felge = "grau", dreh = 0) {
    this.rohr([x - breite / 2, y, z], [x + breite / 2, y, z], r, "reifen", 14);
    const s = Math.sign(x) || 1, a = x + s * breite / 2;
    this.rohr([a, y, z], [a + s * 0.006, y, z], r * 0.62, "dunkel", 12);                           // Felgenbett
    for (let k = 0; k < 5; k++) {
      const w = dreh + k / 5 * 2 * PI;
      this.rohr([a + s * 0.008, y, z], [a + s * 0.008, y + Math.cos(w) * r * 0.58, z + Math.sin(w) * r * 0.58], r * 0.07, felge, 4);
    }
    this.rohr([a + s * 0.004, y, z], [a + s * 0.02, y, z], r * 0.16, felge, 8);                      // Nabe
  };
  /** Fahrradlaufrad: Reifen als Ring aus kurzen Rohren (yz-Ebene), 8 Speichen (drehen mit `dreh`), Nabe */
  Teile.prototype.laufrad = function (y, z, r, dicke, dreh = 0) {
    const n = 18, P = Array.from({ length: n }, (_, i) => [0, y + Math.cos(i / n * 2 * PI) * r, z + Math.sin(i / n * 2 * PI) * r]);
    for (let i = 0; i < n; i++) this.rohr(P[i], P[(i + 1) % n], dicke, "reifen", 6);
    const Q = P.map((p) => [0, y + (p[1] - y) * 0.9, z + (p[2] - z) * 0.9]);
    for (let i = 0; i < n; i++) this.rohr(Q[i], Q[(i + 1) % n], dicke * 0.35, "grau", 4);          // Felge
    for (let k = 0; k < 8; k++) { const w = dreh + k / 8 * 2 * PI; this.rohr([0, y, z], [0, y + Math.cos(w) * r * 0.88, z + Math.sin(w) * r * 0.88], 0.006, "grau", 3); }
    this.rohr([-0.05, y, z], [0.05, y, z], 0.025, "dunkel", 6);
  };

  /** Prisma aus einem Seitenprofil: Umriss in der yz-Ebene (y vorn, z oben), von x0 bis x1 */
  Teile.prototype.profil = function (umriss, x0, x1, rolle) {
    const A = umriss.map(([y, z]) => [x0, y, z]), B = umriss.map(([y, z]) => [x1, y, z]), m = mittel(A.concat(B)), n = umriss.length;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.viereck(A[i], A[j], B[j], B[i], rolle, m); }
    const ma = mittel(A), mb = mittel(B);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.dreieck(ma, A[i], A[j], rolle, m); this.dreieck(mb, B[j], B[i], rolle, m); }
  };
  /** Ein flaches Blatt (Rotor, Paddel) als Quader: Mitte c, Richtung d (Einheitsvektor), Länge, Breite, Dicke (z) */
  Teile.prototype.blatt = function (c, d, laenge, breite, dicke, rolle, quer) {
    const q = quer || norm(kreuz(d, [0, 0, 1])), h = laenge / 2, b = breite / 2, t2 = dicke / 2;
    const P = (s1, s2, s3) => [c[0] + d[0] * h * s1 + q[0] * b * s2, c[1] + d[1] * h * s1 + q[1] * b * s2, c[2] + d[2] * h * s1 + t2 * s3];
    this.quader([P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1), P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)], rolle);
  };

  // ── Mensch (Vorbild: Low-Poly-Figuren wie die freien CC0-Figuren von Quaternius) ───────────────────────────
  // Maße für 1,80 m: Bein 0,45 + 0,45, Hüfte 0,95, Rumpf 0,42 + 0,14, Arm 0,29 + 0,27. Winkel in Grad: Hüfte/Schulter 0 = senkrecht
  // nach unten, + = nach vorn; Knie + = Unterschenkel nach hinten gebeugt; Ellbogen + = Unterarm nach vorn/oben gebeugt.
  const BEIN = [0.45, 0.45], ARM = [0.29, 0.27];
  const glied = (start, w, beug, L, seit, ellbogen) => {   // Vorwärtsrechnung in der yz-Ebene (seit = Spreizung zur Seite, Grad)
    const a = w * PI / 180, s = (seit || 0) * PI / 180, b = (ellbogen ? w + beug : w - beug) * PI / 180;
    const k = [start[0] + Math.sin(s) * L[0], start[1] + Math.sin(a) * L[0] * Math.cos(s), start[2] - Math.cos(a) * L[0] * Math.cos(s)];
    const e = [k[0] + Math.sin(s) * L[1] * 0.3, k[1] + Math.sin(b) * L[1], k[2] - Math.cos(b) * L[1]];
    return [k, e];
  };
  /** Zwei Glieder zu einem Ziel (Fuß auf dem Pedal, Hand am Lenker). knick = Richtung, in die das Gelenk ausweicht. */
  const zweiGlied = (start, ziel, L, knick) => {
    let d = sub(ziel, start); const dist = Math.min(L[0] + L[1] - 1e-3, Math.max(1e-3, Math.hypot(d[0], d[1], d[2])));
    d = norm(d);
    const kd = norm(sub(knick, d.map((x) => x * (knick[0] * d[0] + knick[1] * d[1] + knick[2] * d[2]))));
    const a = (L[0] * L[0] - L[1] * L[1] + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, L[0] * L[0] - a * a));
    const k = [start[0] + d[0] * a + kd[0] * h, start[1] + d[1] * a + kd[1] * h, start[2] + d[2] * a + kd[2] * h];
    return [k, [start[0] + d[0] * dist, start[1] + d[1] * dist, start[2] + d[2] * dist]];
  };
  /** o = {x, y, boden (Sohle auf dieser Höhe) | sitz (Hüfthöhe), neig, beine [{h, k, seit} | {ziel}], arme [{h, e, seit} | {ziel, knick}],
   *       kleid, hose, schuhe, kopf: "haar" | "helm" | "muetze" | "kappe" | "weihnacht" (rote Zipfelmütze, weißer Bart), helm (Rolle),
   *       rucksack (Rolle), dick (Leibesfülle, 1 = normal), guertel (Rolle), saum (Rolle, Fellrand der Jacke), handschuh (Rolle), kopfdreh (Grad, + = nach links)} → Gelenke */
  Teile.prototype.mensch = function (o) {
    const ne = (o.neig || 0) * PI / 180, R = (v) => [v[0], v[1] * Math.cos(ne) + v[2] * Math.sin(ne), -v[1] * Math.sin(ne) + v[2] * Math.cos(ne)];
    const plus = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    // Kopf: gedreht (kopfdreh, + = nach links) und im Nacken gegen die Neigung des Rumpfs — wer sich vorbeugt oder zurücklehnt, schaut trotzdem nach vorn
    const kd = (o.kopfdreh || 0) * PI / 180, kn = -0.65 * ne;
    const RK = (v) => { const y = v[1] * Math.cos(kn) + v[2] * Math.sin(kn), z = -v[1] * Math.sin(kn) + v[2] * Math.cos(kn); return R([v[0] * Math.cos(kd) - y * Math.sin(kd), v[0] * Math.sin(kd) + y * Math.cos(kd), z]); };
    const hip = [o.x || 0, o.y || 0, o.sitz != null ? o.sitz : 0.95];
    const chest = plus(hip, R([0, 0, 0.42])), nack = plus(hip, R([0, 0, 0.56])), kopf = plus(hip, R([0, 0.01, 0.72]));
    const beine = (o.beine || [{ h: 0, k: 5 }, { h: 0, k: 5 }]).map((b, i) => {
      const st = plus(hip, [(i ? -1 : 1) * 0.095, 0, -0.03]);
      return b.ziel ? [st, ...zweiGlied(st, b.ziel, BEIN, b.knick || [0, 1, 0.15])] : [st, ...glied(st, b.h, b.k, BEIN, (i ? -1 : 1) * (b.seit || 0))];
    });
    const arme = (o.arme || [{ h: 0, e: 10 }, { h: 0, e: 10 }]).map((a, i) => {
      const st = plus(chest, R([(i ? -1 : 1) * 0.2, 0, 0.07]));
      return a.ziel ? [st, ...zweiGlied(st, a.ziel, ARM, a.knick || [(i ? -1 : 1) * 0.6, -0.3, -1])] : [st, ...glied(st, a.h, a.e, ARM, (i ? -1 : 1) * (a.seit != null ? a.seit : 8), true)];
    });
    // Auf den Boden stellen: tiefste Sohle auf o.boden
    let dz = 0;
    if (o.sitz == null) dz = (o.boden || 0) + 0.045 - Math.min(...beine.map((b) => b[2][2]));
    const v = (p) => [p[0], p[1], p[2] + dz];
    const kl = o.kleid || "farbe", ho = o.hose || "dunkel", di = o.dick || 1;
    // 20.12.2026 (Marc: „muss das alles so krass eckig sein? gerade die Menschen“) — Rumpf als eine Haut (breiter als
    // tief, Taille, Schultern, Halsansatz), Arme und Beine je ein Schlauch über das Gelenk; vorher aneinandergesetzte Rohre
    const tb = di * (1 + (di - 1) * 0.9), T = (h, rx, ry) => [v(plus(hip, R([0, 0, h]))), rx, ry];   // tb: Bauchtiefe (Leibesfülle)
    this.kugel(v(hip), [0.168 * di, 0.118 * di, 0.105], ho, 5, 12);                               // Becken
    this.schlauch([T(0.0, 0.15 * di, 0.1 * tb), T(0.06, 0.158 * di, 0.108 * tb), T(0.15, 0.15 * di, 0.106 * tb), T(0.27, 0.168 * (1 + (di - 1) * 0.6), 0.112 * (1 + (di - 1) * 0.7)),
                   T(0.38, 0.196, 0.12 * (1 + (di - 1) * 0.3)), T(0.455, 0.208, 0.108), T(0.505, 0.16, 0.09), T(0.55, 0.06, 0.056)], kl, 12);
    if (o.guertel) {   // Gürtel mit Schnalle
      this.schlauch([T(0.095, 0.154 * di + 0.014, 0.107 * tb + 0.014), T(0.165, 0.152 * di + 0.014, 0.107 * tb + 0.014)], o.guertel, 12);
      this.kasten(hip[0] - 0.05, hip[0] + 0.05, hip[1] + 0.107 * tb, hip[1] + 0.107 * tb + 0.034, hip[2] + dz + 0.085, hip[2] + dz + 0.175, "gold");
    }
    if (o.saum) this.schlauch([T(-0.085, 0.16 * di + 0.03, 0.105 * tb + 0.03), T(-0.03, 0.165 * di + 0.035, 0.108 * tb + 0.035), T(0.02, 0.16 * di + 0.03, 0.108 * tb + 0.03)], o.saum, 12);   // Fellrand der Jacke
    this.rohr(v(nack), v(plus(hip, R([0, 0, 0.63]))), 0.05, "haut", 8);                            // Hals
    this.kugel(v(kopf), [0.098, 0.108, 0.122], "haut", 8, 14);                                      // Kopf
    for (const s of [1, -1]) this.kugel(v(plus(kopf, RK([s * 0.035, 0.1, 0.02]))), [0.012, 0.008, 0.014], "dunkel", 3, 5);   // Augen
    this.kugel(v(plus(kopf, RK([0, 0.108, -0.01]))), [0.014, 0.02, 0.022], "haut", 3, 5);           // Nase
    const k = o.kopf || "haar";
    if (k === "helm") { this.kugel(v(plus(kopf, RK([0, -0.01, 0.04]))), [0.118, 0.13, 0.1], o.helm || "farbe2", 5, 12); }
    else if (k === "muetze") { this.kugel(v(plus(kopf, RK([0, -0.005, 0.05]))), [0.106, 0.114, 0.09], o.helm || "farbe2", 4, 12); this.kugel(v(plus(kopf, RK([0, 0, 0.14]))), [0.03, 0.03, 0.03], o.helm || "farbe2", 3, 6); }
    else if (k === "weihnacht") {   // 20.12.2026 — rote Zipfelmütze mit Fellrand und Bommel, weißer Bart
      this.kugel(v(plus(kopf, RK([0, -0.005, 0.05]))), [0.106, 0.114, 0.095], "rot", 4, 12);
      this.rohr(v(plus(kopf, RK([0, -0.004, 0.04]))), v(plus(kopf, RK([0, -0.004, 0.085]))), 0.116, "weiss", 12);
      const z1 = plus(kopf, RK([0, -0.11, 0.2])), z2 = plus(kopf, RK([0, -0.2, 0.1]));
      this.rohr(v(plus(kopf, RK([0, -0.01, 0.1]))), v(z1), 0.08, "rot", 8, 0.045); this.rohr(v(z1), v(z2), 0.045, "rot", 6, 0.025);
      this.kugel(v(plus(z2, [0, -0.01, -0.03])), [0.045, 0.045, 0.045], "weiss", 4, 8);
      this.kugel(v(plus(kopf, RK([0, 0.07, -0.095]))), [0.088, 0.062, 0.105], "weiss", 4, 10);      // Bart
      for (const s of [1, -1]) this.kugel(v(plus(kopf, RK([s * 0.03, 0.105, -0.045]))), [0.036, 0.022, 0.018], "weiss", 3, 6);   // Schnurrbart
    }
    else if (k === "kappe") { this.kugel(v(plus(kopf, RK([0, -0.005, 0.05]))), [0.104, 0.112, 0.085], o.helm || "farbe2", 4, 12); this.blatt(v(plus(kopf, RK([0, 0.12, 0.06]))), [0, 1, 0], 0.09, 0.15, 0.012, o.helm || "farbe2", [1, 0, 0]); }
    else { this.kugel(v(plus(kopf, RK([0, -0.018, 0.04]))), [0.104, 0.112, 0.1], "haar", 4, 12); }
    const zw = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
    for (const [i, [st, kn, fu]] of beine.entries()) {
      this.schlauch([[v(st), 0.088], [v(zw(st, kn, 0.4)), 0.084], [v(zw(st, kn, 0.85)), 0.066], [v(kn), 0.062], [v(zw(kn, fu, 0.3)), 0.064], [v(zw(kn, fu, 0.75)), 0.05], [v(fu), 0.045]], ho, 10);
      if (o.beine && o.beine[i].hoch) this.kugel(v([fu[0], fu[1] + 0.012, fu[2] + 0.05]), [0.052, 0.042, 0.115], o.schuhe || "schuhe", 5, 10);   // im Liegen: Zehen nach oben
      else this.kugel(v([fu[0], fu[1] + 0.05, fu[2] - 0.012]), [0.052, 0.115, 0.042], o.schuhe || "schuhe", 4, 10);   // Schuh zeigt nach vorn
    }
    for (const [st, el, ha] of arme) {
      this.kugel(v(st), [0.058, 0.06, 0.056], kl, 4, 8);
      if (o.aermel === false) {   // kurze Ärmel: Unterarm in Hautfarbe
        this.schlauch([[v(st), 0.058], [v(zw(st, el, 0.5)), 0.054], [v(el), 0.047]], kl, 8);
        this.schlauch([[v(el), 0.045], [v(zw(el, ha, 0.4)), 0.044], [v(ha), 0.036]], "haut", 8);
      } else this.schlauch([[v(st), 0.058], [v(zw(st, el, 0.5)), 0.054], [v(el), 0.047], [v(zw(el, ha, 0.4)), 0.045], [v(ha), 0.037]], kl, 8);
      this.kugel(v(ha), [0.042, 0.042, 0.05], o.handschuh || "haut", 4, 8);
    }
    if (o.rucksack) {
      const rk = plus(hip, R([0, -0.2, 0.3]));
      this.kasten(rk[0] - 0.16, rk[0] + 0.16, rk[1] - 0.09, rk[1] + 0.09, rk[2] - 0.2 + dz, rk[2] + 0.2 + dz, o.rucksack);
      this.kugel(v(plus(rk, [0, 0, 0.2])), [0.16, 0.09, 0.06], o.rucksack, 3, 8);
      for (const s of [1, -1]) this.rohr(v(plus(chest, R([s * 0.12, -0.12, 0.08]))), v(plus(hip, R([s * 0.12, 0.13, 0.2]))), 0.02, "dunkel", 4);
    }
    return { hip: v(hip), chest: v(chest), kopf: v(kopf), haende: arme.map((a) => v(a[2])), fuesse: beine.map((b) => v(b[2])) };
  };

  // ── Bewegungsabläufe (Phase p = 0…1 je Zyklus) ─────────────────────────────
  const g = (p, m, b) => { let d = Math.abs(p - m); d = Math.min(d, 1 - d); return Math.exp(-(d * d) / (2 * b * b)); };
  /** Gehen (Ganganalyse: Hüfte +30° beim Aufsetzen bis −12°, Knie ~15° in der Standphase, ~60° im Schwung) */
  const gehen = (p) => ({ h: 9 + 21 * Math.cos(2 * PI * p), k: 3 + 15 * g(p, 0.15, 0.06) + 58 * g(p, 0.72, 0.1) });
  const laufen = (p) => ({ h: 12 + 34 * Math.cos(2 * PI * p), k: 12 + 28 * g(p, 0.2, 0.07) + 95 * g(p, 0.72, 0.12) });
  // 08.11.2026 (Marc: „bleibt ein Wanderer bei einer Pause stehen?“) — Ruhe r (0 = in Bewegung, 1 = steht): jede Figur
  // gleitet in ihre Ruhepose (gerade stehen, Pedale waagrecht, Paddel ruhig, Pferd steht). Fahrzeuge brauchen keine:
  // ihre Räder stehen, weil die Phase beim Halt stehen bleibt.
  const mix = (a, b, r) => a + (b - a) * r;
  const STEHEN = { h: 1, k: 3 };
  const bein = (b, r) => ({ h: mix(b.h, STEHEN.h, r), k: mix(b.k, STEHEN.k, r) });
  /** 28.12.2026 (Marc: „die Frau hinterm Kinderwagen hüpft“) — Hüfte beim Gehen: Stand die Figur nur auf der jeweils tiefsten
   *  Sohle, ging sie je Schritt 6,6 cm auf und ab, mit hartem Knick beim Aufsetzen. Jetzt hebt und senkt sich die Hüfte weich um
   *  `hub`, die Füße bleiben auf ihrer Bahn am Boden, das Standbein federt im Knie. → { x, y, sitz, beine } für mensch() */
  const schreiten = (L, Q, p, r, o) => {
    const { x = 0, y = 0, hub = 0.03, weite = 0.86 } = o || {}, W = (B) => ({ h: 9 + (B.h - 9) * weite, k: B.k });
    const fuss = (B, s) => glied([x + s * 0.095, y, -0.03], B.h, B.k, BEIN, 0)[1], stand = (a, b) => 0.045 - Math.min(a[2], b[2]);
    const [l, q] = r ? [L, Q] : [W(L), W(Q)], a = fuss(l, 1), b = fuss(q, -1), genau = stand(a, b);
    let tief = 9; for (let i = 0; i < 24; i++) tief = Math.min(tief, stand(fuss(W(gehen(i / 48)), 1), fuss(W(gehen(i / 48 + 0.5)), -1)));
    const weich = tief + 0.012 + hub * (1 - Math.cos(4 * PI * (p - 0.05))) / 2;
    return { x, y, sitz: mix(weich, genau, r), beine: [a, b].map((f) => ({ ziel: [f[0], f[1], f[2] + genau] })) };
  };

  // ── Modelle (Meter) ───────────────────────────────────────────────────────
  const M = {};
  const LUFT = new Set(["flugzeug", "flugzeug_klein", "flugzeug_doppel", "flugzeug_segel", "gleitschirm_drachen", "hubschrauber", "drohne", "drohne_mini", "drohne_fpv", "drohne_race", "drohne_360", "drohne_profi", "gleitschirm", "heissluftballon"]);
  /** 23.12.2026 — Neigung am Hang (rz-figur3d): Anteil der Hangneigung und größter Winkel. Fahrzeuge und Tiere legen sich ganz
   *  auf den Hang; wer zu Fuß geht, lehnt sich nur halb (sonst fiele er optisch um); auf dem Wasser und in der Luft bleibt es waagrecht. */
  const HANG_AUFRECHT = new Set(["wanderer", "wanderer_ohne", "wanderer_weihnachtsmann", "wanderer_trekking", "wanderer_nordic", "wanderer_hund", "wanderer_kinderwagen", "laeufer", "laeufer_trail"]), WASSER = new Set(["boot", "boot_jetski", "boot_haus", "segelboot", "segelboot_kat", "faehre", "faehre_kreuzfahrt", "faehre_fracht", "kajak", "kajak_kanadier", "kajak_rudern", "kajak_raft", "sup", "sup_wind", "sup_kite", "sup_wing"]);
  const hang = (art) => (LUFT.has(art) || WASSER.has(art)) ? { anteil: 0, max: 0 } : HANG_AUFRECHT.has(art) ? { anteil: 0.5, max: 20 } : { anteil: 1, max: 45 };
  /** Standfläche (Modelllänge = 1, ab Mitte): halbe Breite, halbe Länge, Versatz nach vorn — aus den Punkten nahe dem Boden,
   *  in der Luft und auf dem Wasser der ganze Umriss. Immer aus Phase 0, damit sie im Schritt nicht pumpt. */
  const _fuss = {};
  function standflaeche(art) {
    if (_fuss[art]) return _fuss[art];
    const m = mesh(art, 0), P = m.pos; let hoch = 0, b = 0, v0 = 9, v1 = -9;
    for (let i = 2; i < P.length; i += 3) hoch = Math.max(hoch, P[i]);
    const alles = LUFT.has(art) || WASSER.has(art);
    for (let i = 0; i < P.length; i += 3) if (alles || P[i + 2] < 0.12 * hoch) { b = Math.max(b, Math.abs(P[i])); v0 = Math.min(v0, P[i + 1]); v1 = Math.max(v1, P[i + 1]); }
    return (_fuss[art] = { b, l: (v1 - v0) / 2, vorn: (v1 + v0) / 2 });
  }
  /** Dauer eines Bewegungszyklus in Sekunden Fahrt (in der App: Videosekunden, in denen sich der Laufpunkt bewegt). Fehlt = keine Bewegung. */
  const ZYKLUS = { kajak_kanadier: 1.6, kajak_rudern: 2.0, kajak_raft: 1.6, sup_wind: 2.6, sup_kite: 2.8, sup_wing: 2.6, wanderer_ohne: 1.1, flugzeug_klein: 0.3, flugzeug_doppel: 0.35, gleitschirm_drachen: 3.0, zug_dampf: 0.9, zug_tram: 0.6, bus_doppel: 0.65, auto_lkw: 0.6, auto_traktor: 1.0, auto_quad: 0.45, auto_oldtimer: 0.5,
                   motorrad_sport: 0.4, motorrad_enduro: 0.4, motorrad_cross: 0.4, motorrad_chopper: 0.4, motorrad_roller: 0.4, motorrad_gespann: 0.4, rad_renn: 0.85, rad_ebike: 1.05, rad_reise: 1.0, rad_lasten: 1.05, rad_liege: 0.95, rad_tandem: 0.95, rollstuhl_handbike: 1.0, wanderer_trekking: 1.2, wanderer_nordic: 1.05, wanderer_hund: 1.15, wanderer_kinderwagen: 1.15, laeufer_trail: 0.68, ski_schlittschuh: 1.7, ski_skating: 1.6, ski_biathlon: 1.6, ski_langlauf: 1.4, ski_tour: 1.6, ski_snowboard: 2.6, skates: 1.5, skates_board: 2.4, skates_scooter: 0.5, schlitten_hunde: 0.9, schlitten_motor: 0.6,
                   wanderer: 1.1, laeufer: 0.7, rollstuhl: 1.1, rad: 0.95, mountainbike: 1.05, reiter: 1.3, ski: 1.8, schlitten: 1.3, wanderer_weihnachtsmann: 1.15, kajak: 1.5, sup: 2.2,
                   motorrad: 0.4, auto: 0.45, auto_klein: 0.45, auto_limousine: 0.45, auto_suv: 0.45, auto_sport: 0.45, auto_cabrio: 0.45, auto_pickup: 0.45, auto_van: 0.45, auto_gelaende: 0.45,
                   wohnmobil: 0.6, wohnmobil_kasten: 0.55, wohnmobil_t3: 0.5, expeditionsmobil: 0.6, bus: 0.65, hubschrauber: 0.45, drohne: 0.3, drohne_mini: 0.3, drohne_fpv: 0.3, drohne_race: 0.3, drohne_360: 0.3, drohne_profi: 0.3, gleitschirm: 3.2, heissluftballon: 0.5 };
  M.flugzeug = (t) => {   // Mittelstreckenjet ~ 37 m, Spannweite 34 m
    const sw = (w) => Math.sin(w);
    t.rumpf([
      { a: 18.6, rx: 0.05, rz: 0.05, cz: -0.35 }, { a: 18.2, rx: 0.7, rz: 0.65, cz: -0.3 }, { a: 17.4, rx: 1.3, rz: 1.25, cz: -0.15 },
      { a: 16.2, rx: 1.75, rz: 1.75, cz: -0.03 },
      // Mittelteil in 0,9-m-Ringen: so lassen sich einzelne Fenster absetzen
      ...Array.from({ length: 27 }, (_, k) => ({ a: 14.5 - k * (23.5 / 26), rx: 2, rz: 2.02, cz: 0 })),
      { a: -12.5, rx: 1.78, rz: 1.75, cz: 0.2 }, { a: -15.5, rx: 1.15, rz: 1.05, cz: 0.75 }, { a: -17.8, rx: 0.5, rz: 0.45, cz: 1.25 }, { a: -18.6, rx: 0.12, rz: 0.12, cz: 1.4 },
    ], 28, (w, a) => {
      const z = sw(w);
      if (a > 16.3 && a < 17.6 && z > 0.25 && z < 0.7) return "glas";                     // Cockpitscheiben
      if (a > -9 && a < 14.3 && z > 0.18 && z < 0.34 && Math.round((a + 9) / (23.5 / 26)) % 2 === 0) return "glas";   // Fensterreihe
      if (a > -14 && a < 16 && z > -0.12 && z < 0.06) return "farbe";                      // Zierstreifen
      if (z < -0.55) return "grau";                                                        // Bauch
      return "weiss";
    }, "y", "weiss");
    for (const s of [1, -1]) {
      t.fluegel(1.8 * s, 2.5, -4.6, -1.15, 0.55, 16.6 * s, -6.9, -8.6, 0.55, 0.16, "weiss");   // Flügel mit V-Stellung
      t.flosse(0.5, -7.0, -8.7, 0.12, 2.4, -8.2, -9.1, 0.06, "farbe2", 16.7 * s);               // Winglet
      t.fluegel(0.5 * s, -12.8, -16.8, 1.1, 0.3, 6.4 * s, -17.0, -18.7, 1.6, 0.1, "weiss");     // Höhenleitwerk
      // Triebwerk unter dem Flügel
      t.rumpf([{ a: 1.9, rx: 0.92, rz: 0.92, cx: 5.9 * s, cz: -2.25 }, { a: 1.3, rx: 1.08, rz: 1.08, cx: 5.9 * s, cz: -2.25 },
               { a: -1.8, rx: 1.0, rz: 1.0, cx: 5.9 * s, cz: -2.25 }, { a: -3.1, rx: 0.55, rz: 0.55, cx: 5.9 * s, cz: -2.3 }],
              14, () => "farbe2", "y", "dunkel");
      t.kasten(5.75 * s - 0.15, 5.75 * s + 0.15, -2.6, 0.6, -1.3, -0.62, "grau");               // Pylon
    }
    t.flosse(1.6, -11.6, -17.6, 0.38, 7.6, -16.6, -19.0, 0.14, "farbe");                         // Seitenleitwerk
  };


  M.auto = (t, p) => {   // Kombi ~ 4,45 m, langes Dach bis ans Heck, Dachreling; Räder drehen
    // 20.12.2026 — aus dem Bausatz der Varianten (vorher: Kasten mit senkrechter Frontscheibe, „für den Anfang“)
    wagen(t, p, { b: 0.9, unten: [[-2.22, 0.24], [2.22, 0.24], [2.22, 0.62], [2.1, 0.78], [1.0, 0.88], [-2.17, 0.92], [-2.22, 0.84]],
      haus: [-2.14, 1.05, 0.87, -1.98, 0.22, 1.47, 0.86, 0.74], raeder: [-1.38, 1.38], r: 0.32, rb: 0.21,
      licht: [0.48, 0.6], rueck: [0.64, 0.82], spiegel: [0.92, 0.9] });
    for (const sx of [1, -1]) {
      t.rohr([0.6 * sx, -1.85, 1.57], [0.6 * sx, 0.05, 1.57], 0.022, "grau", 5);                   // Dachreling
      for (const y of [-1.8, 0]) t.rohr([0.6 * sx, y, 1.49], [0.6 * sx, y, 1.57], 0.018, "grau", 4);
    }
  };

  // ── Auto-Varianten (Marc, 08.11.2026: „mach beim Auto ein paar verschiedene zur Auswahl“) ─────────────────
  // Alle aus demselben Bausatz: Unterteil = Seitenprofil (farbe), Glashaus (glas), Dach (farbe2, in das Glas versenkt —
  // Flimmer-Regel), Räder, Lichter, Spiegel. Keine echten Marken/Modelle nachgebaut, nur Fahrzeugklassen.
  /** o = {b (halbe Breite), unten [[y, z]] (Seitenprofil), haus [yh0, yv0, z0, yh1, yv1, z1, bu, bo] | null, dach (Rolle) | null,
   *       raeder [y …], r, rb, licht [z0, z1] (vorn, senkrechte Stirn), rueck [z0, z1] (hinten), spiegel [y, z] | null} */
  /** Radlauf: Bogen aus sechs Stücken über dem Rad (sx Seite, b halbe Wagenbreite, y/r/rb Rad) */
  const radlauf = (t, sx, b, y, r, rb, rolle, dick) => {
    const x0 = sx * (b - 0.03), x1 = sx * (b + 0.62 * rb + 0.014), ri = r + 0.035, ra = r + (dick || 0.105), n = 6;
    for (let i = 0; i < n; i++) {
      const a0 = (6 + 168 * i / n) * PI / 180, a1 = (6 + 168 * (i + 1) / n) * PI / 180;
      const q = (x, rad, a) => [x, y + Math.cos(a) * rad, r + Math.sin(a) * rad];
      t.quader([q(x0, ri, a0), q(x1, ri, a0), q(x1, ri, a1), q(x0, ri, a1), q(x0, ra, a0), q(x1, ra, a0), q(x1, ra, a1), q(x0, ra, a1)], rolle);
    }
  };
  const wagen = (t, p, o) => {
    const dr = -p * 2 * PI, b = o.b, ys = o.unten.map((q) => q[0]), vorn = Math.max(...ys), hinten = Math.min(...ys);
    t.profil(o.unten, -b, b, o.koerper || "farbe");
    if (o.haus) {
      const [yh0, yv0, z0, yh1, yv1, z1, bu, bo] = o.haus;
      t.quader([[-bu, yh0, z0], [bu, yh0, z0], [bu, yv0, z0], [-bu, yv0, z0], [-bo, yh1, z1], [bo, yh1, z1], [bo, yv1, z1], [-bo, yv1, z1]], "glas");
      if (o.dach !== null) t.kasten(-bo - 0.02, bo + 0.02, yh1 - 0.02, yv1 + 0.02, z1 - 0.035, z1 + 0.03, o.dach || "farbe2");
    }
    const lb = Math.min(0.2, b * 0.24), lx = b - 0.1 - lb / 2, zu = Math.min(...o.unten.map((q) => q[1]));
    for (const sx of [1, -1]) {
      for (const y of o.raeder) { t.rad(sx * (b + o.rb * 0.12), y, o.r, o.r, o.rb, "grau", dr); radlauf(t, sx, b, y, o.r, o.rb, o.lauf || "farbe", o.laufDick); }
      t.kasten(sx * lx - lb / 2, sx * lx + lb / 2, vorn - 0.04, vorn + 0.015, o.licht[0], o.licht[1], "licht");
      t.kasten(sx * lx - lb / 2, sx * lx + lb / 2, hinten - 0.015, hinten + 0.04, o.rueck[0], o.rueck[1], "rot");
      t.kasten(sx * (lx + lb / 2 - 0.05), sx * (b + 0.008), hinten + 0.02, hinten + 0.1, o.rueck[0], o.rueck[1], "rot");   // Rückleuchte greift um die Ecke
      if (o.spiegel) t.kasten(sx * (b + 0.01), sx * (b + 0.13), o.spiegel[0] - 0.06, o.spiegel[0] + 0.06, o.spiegel[1], o.spiegel[1] + 0.1, "farbe2");
    }
    // 20.12.2026 (Marc: „gehe generell alle Modelle nochmal durch, dass die schick sind“) — Feinheiten für alle Wagen:
    // Stoßstangen mit Kennzeichen, Kühlergrill, Schweller, Säulen am Glashaus, Türfugen und Griffe
    const zs = Math.min(o.licht[0] - 0.03, zu + 0.2);
    t.kasten(-(b + 0.022), b + 0.022, vorn - 0.14, vorn + 0.07, zu + 0.03, zs, "dunkel");                   // Stoßstange vorn
    t.kasten(-(b + 0.022), b + 0.022, hinten - 0.07, hinten + 0.14, zu + 0.03, Math.min(o.rueck[0] - 0.03, zu + 0.2), "dunkel");
    t.kasten(-0.24, 0.24, vorn + 0.07, vorn + 0.084, zu + 0.05, Math.min(zs - 0.01, zu + 0.16), "weiss");   // Kennzeichen
    t.kasten(-0.24, 0.24, hinten - 0.084, hinten - 0.07, zu + 0.05, Math.min(zs - 0.01, zu + 0.16), "weiss");
    t.kasten(-(lx - lb / 2 - 0.03), lx - lb / 2 - 0.03, vorn - 0.03, vorn + 0.011, o.licht[0] + 0.01, o.licht[1] - 0.01, "dunkel");   // Grill
    const rv = Math.max(...o.raeder), rh = Math.min(...o.raeder), bog = o.r + 0.13;
    for (const sx of [1, -1]) t.kasten(sx * (b - 0.02), sx * (b + 0.009), rh + bog, rv - bog, zu - 0.005, zu + 0.075, "dunkel");   // Schweller
    if (o.haus) {
      const [yh0, yv0, z0, yh1, yv1, z1, bu, bo] = o.haus;
      const saeule = (sx, yb, yt, w) => t.quader([
        [sx * (bu - 0.03), yb, z0], [sx * (bu + 0.013), yb, z0], [sx * (bu + 0.013), yb + w, z0], [sx * (bu - 0.03), yb + w, z0],
        [sx * (bo - 0.03), yt, z1], [sx * (bo + 0.013), yt, z1], [sx * (bo + 0.013), yt + w, z1], [sx * (bo - 0.03), yt + w, z1]], o.saeule || "farbe");
      const lang = yv1 - yh1, mitte = lang > 2.1 ? [1 / 3, 2 / 3] : [0.48];
      for (const sx of [1, -1]) {
        saeule(sx, yv0 - 0.1, yv1 - 0.1, 0.1);                                                              // A-Säule
        saeule(sx, yh0, yh1, 0.13);                                                                         // hinterste Säule
        for (const u of mitte) {
          const ym = yh1 + lang * u;
          if (ym > yh0 + 0.2 && ym < yv0 - 0.25) {
            saeule(sx, ym - 0.045, ym - 0.045, 0.09);
            t.kasten(sx * (b - 0.02), sx * (b + 0.007), ym - 0.008, ym + 0.008, zu + 0.09, z0 - 0.03, "dunkel");   // Türfuge
            t.kasten(sx * (b - 0.02), sx * (b + 0.016), ym + 0.07, ym + 0.2, z0 - 0.16, z0 - 0.125, "grau");       // Türgriff
          }
        }
        if (yv0 - 0.02 < rv - bog) t.kasten(sx * (b - 0.02), sx * (b + 0.007), yv0 - 0.03, yv0 - 0.014, zu + 0.09, z0 - 0.03, "dunkel");
      }
    }
  };
  M.auto_klein = (t, p) => wagen(t, p, {   // Kleinwagen ~ 3,8 m, kurze Haube, hohes Heck
    b: 0.86, unten: [[-1.9, 0.22], [1.9, 0.22], [1.9, 0.6], [1.75, 0.8], [1.0, 0.9], [-1.85, 0.93], [-1.9, 0.86]],
    haus: [-1.82, 0.98, 0.86, -1.6, -0.05, 1.48, 0.82, 0.7], raeder: [-1.25, 1.25], r: 0.3, rb: 0.2,
    licht: [0.46, 0.57], rueck: [0.62, 0.8], spiegel: [0.85, 0.9] });
  M.auto_limousine = (t, p) => wagen(t, p, {   // Limousine ~ 4,85 m, Stufenheck
    b: 0.92, unten: [[-2.42, 0.25], [2.42, 0.25], [2.42, 0.62], [2.3, 0.75], [1.1, 0.85], [-1.75, 0.88], [-2.38, 0.9], [-2.42, 0.82]],
    haus: [-1.75, 1.12, 0.83, -0.9, 0.25, 1.43, 0.88, 0.74], raeder: [-1.45, 1.45], r: 0.33, rb: 0.22,
    licht: [0.48, 0.6], rueck: [0.66, 0.8], spiegel: [1.0, 0.88] });
  M.auto_suv = (t, p) => {   // SUV ~ 4,7 m, hoch, Dachreling, dunkle Beplankung
    wagen(t, p, { b: 0.95, unten: [[-2.35, 0.32], [2.35, 0.32], [2.35, 0.8], [2.2, 0.98], [1.25, 1.05], [-2.3, 1.08], [-2.35, 1.0]],
      haus: [-2.25, 1.22, 1.02, -2.05, 0.2, 1.68, 0.9, 0.8], raeder: [-1.45, 1.45], r: 0.38, rb: 0.26,
      licht: [0.64, 0.76], rueck: [0.8, 0.96], spiegel: [1.1, 1.08], lauf: "dunkel" });
    t.kasten(-0.965, 0.965, -2.365, 2.365, 0.3, 0.5, "dunkel");                                     // Beplankung rundum
    for (const sx of [1, -1]) {
      t.rohr([0.62 * sx, -1.95, 1.8], [0.62 * sx, 0.1, 1.8], 0.025, "dunkel", 5);                   // Dachreling
      for (const y of [-1.9, 0.05]) t.rohr([0.62 * sx, y, 1.69], [0.62 * sx, y, 1.8], 0.02, "dunkel", 4);
    }
  };
  M.auto_sport = (t, p) => {   // Sportwagen ~ 4,45 m, flach, lange Haube, Heckflügel
    wagen(t, p, { b: 0.95, unten: [[-2.2, 0.14], [2.22, 0.14], [2.25, 0.4], [2.0, 0.56], [0.5, 0.72], [-1.6, 0.78], [-2.2, 0.75]],
      haus: [-1.7, 0.58, 0.7, -0.75, -0.15, 1.18, 0.85, 0.62], raeder: [-1.35, 1.3], r: 0.34, rb: 0.28,
      licht: [0.26, 0.36], rueck: [0.52, 0.66], spiegel: [0.45, 0.82], laufDick: 0.06 });
    t.kasten(-0.82, 0.82, -2.22, -1.95, 0.95, 0.99, "farbe2");                                      // Heckflügel
    for (const sx of [1, -1]) t.kasten(0.5 * sx - 0.03, 0.5 * sx + 0.03, -2.12, -2.04, 0.74, 0.96, "dunkel");
  };
  M.auto_cabrio = (t, p) => {   // Cabrio ~ 4,3 m, offen, mit Fahrerin/Fahrer
    wagen(t, p, { b: 0.88, unten: [[-2.15, 0.22], [2.15, 0.22], [2.15, 0.58], [2.0, 0.75], [0.7, 0.84], [-2.1, 0.86], [-2.15, 0.78]],
      haus: null, raeder: [-1.3, 1.3], r: 0.32, rb: 0.22, licht: [0.44, 0.55], rueck: [0.6, 0.75], spiegel: [0.62, 0.86] });
    t.quader([[-0.8, 0.66, 0.8], [0.8, 0.66, 0.8], [0.8, 0.72, 0.8], [-0.8, 0.72, 0.8],                    // Windschutzscheibe
              [-0.74, 0.32, 1.2], [0.74, 0.32, 1.2], [0.74, 0.38, 1.2], [-0.74, 0.38, 1.2]], "glas");
    for (const sx of [1, -1]) t.quader([[sx * 0.4 - 0.23, -0.62, 0.8], [sx * 0.4 + 0.23, -0.62, 0.8], [sx * 0.4 + 0.23, -0.5, 0.8], [sx * 0.4 - 0.23, -0.5, 0.8],
              [sx * 0.4 - 0.2, -0.74, 1.3], [sx * 0.4 + 0.2, -0.74, 1.3], [sx * 0.4 + 0.2, -0.63, 1.3], [sx * 0.4 - 0.2, -0.63, 1.3]], "dunkel");   // Lehnen
    t.kasten(-0.8, 0.8, -1.6, -1.05, 0.8, 0.97, "dunkel");                                          // gefaltetes Verdeck
    const lx = -0.4, lc = [lx, 0.2, 0.98], n = 14, P = [];                                          // Lenkrad, leicht geneigt
    for (let i = 0; i < n; i++) { const w = i / n * 2 * PI; P.push([lx + Math.cos(w) * 0.17, lc[1] + Math.sin(w) * 0.17 * 0.45, lc[2] + Math.sin(w) * 0.17 * 0.9]); }
    for (let i = 0; i < n; i++) t.rohr(P[i], P[(i + 1) % n], 0.018, "dunkel", 4);
    t.rohr(lc, [lx, 0.45, 0.82], 0.03, "dunkel", 5);
    t.mensch({ x: lx, y: -0.42, sitz: 0.5, neig: -14, beine: [{ ziel: [lx + 0.12, 0.85, 0.32] }, { ziel: [lx - 0.12, 0.85, 0.32] }],
               arme: [{ ziel: [lx + 0.15, 0.18, 1.02] }, { ziel: [lx - 0.15, 0.18, 1.02] }], kleid: "farbe2", hose: "dunkel", kopf: "haar" });
  };
  M.auto_pickup = (t, p) => {   // Pick-up ~ 5,3 m, Doppelkabine + offene Ladefläche
    wagen(t, p, { b: 0.98, unten: [[-2.65, 0.4], [2.65, 0.4], [2.65, 0.92], [2.5, 1.08], [1.4, 1.13], [-2.65, 1.13]],
      haus: [-0.55, 1.45, 1.08, -0.5, 0.45, 1.84, 0.93, 0.85], raeder: [-1.7, 1.75], r: 0.4, rb: 0.28,
      licht: [0.74, 0.86], rueck: [0.75, 0.95], spiegel: [1.3, 1.2] });
    for (const sx of [1, -1]) t.kasten(sx * 0.86, sx * 0.995, -2.66, -0.6, 1.08, 1.5, "farbe");     // Bordwände (außen 1,5 cm über der Flanke)
    t.kasten(-0.995, 0.995, -2.67, -2.56, 1.08, 1.5, "farbe");                                      // Heckklappe
    for (const sx of [1, -1]) t.kasten(sx * 0.85, sx * 1.005, -2.69, -0.58, 1.49, 1.53, "dunkel");   // Kante oben auf den Bordwänden
    t.kasten(-0.85, 0.85, -2.69, -2.55, 1.49, 1.53, "dunkel");
    t.kasten(-0.45, 0.45, -1.9, -1.2, 1.1, 1.5, "holz");                                           // Kiste
    t.kasten(-0.35, 0.35, -1.0, -0.65, 1.1, 1.38, "farbe2");                                       // Werkzeugkasten
  };
  M.auto_van = (t, p) => {   // Kleinbus ~ 4,9 m, zweifarbig (unten Farbe, oben Farbe 2)
    wagen(t, p, { b: 0.95, unten: [[-2.45, 0.3], [2.45, 0.3], [2.45, 0.9], [2.4, 1.05], [-2.45, 1.05]],
      haus: [-2.43, 2.35, 1.0, -2.4, 1.75, 1.92, 0.93, 0.88], dach: null, raeder: [-1.55, 1.6], r: 0.36, rb: 0.24,
      licht: [0.7, 0.84], rueck: [0.75, 0.98], spiegel: [2.0, 1.1] });
    const yf = (z) => 2.35 - 0.652 * (z - 1.0) + 0.025;                                            // 2,5 cm vor der Frontscheibe
    t.quader([[-0.915, -2.46, 1.6], [0.915, -2.46, 1.6], [0.915, yf(1.6), 1.6], [-0.915, yf(1.6), 1.6],
              [-0.9, -2.46, 1.97], [0.9, -2.46, 1.97], [0.9, yf(1.97), 1.97], [-0.9, yf(1.97), 1.97]], "farbe2");
    t.kasten(-0.6, 0.6, -1.6, 0.6, 1.95, 2.02, "weiss");                                            // Dachhaube
  };
  M.auto_gelaende = (t, p) => {   // Geländewagen ~ 4,5 m, kantig, Reserverad hinten, Kotflügel-Verbreiterung
    wagen(t, p, { b: 0.95, unten: [[-2.2, 0.42], [2.25, 0.42], [2.25, 1.0], [2.2, 1.12], [-2.2, 1.12]],
      haus: [-2.18, 1.2, 1.08, -2.16, 0.95, 1.9, 0.92, 0.88], raeder: [-1.4, 1.45], r: 0.4, rb: 0.3,
      licht: [0.82, 0.95], rueck: [0.75, 0.95], spiegel: [1.05, 1.15], lauf: "dunkel" });
    t.rohr([0, -2.21, 1.05], [0, -2.5, 1.05], 0.38, "reifen", 14); t.rohr([0, -2.49, 1.05], [0, -2.52, 1.05], 0.22, "farbe2", 10);   // Reserverad
    for (const sx of [1, -1]) t.rohr([0.45 * sx, 2.3, 0.62], [0.45 * sx, 2.36, 1.0], 0.03, "dunkel", 6);   // Rammschutz
    t.rohr([-0.45, 2.36, 1.0], [0.45, 2.36, 1.0], 0.03, "dunkel", 6);
    t.kasten(-0.75, 0.75, -1.9, 0.7, 1.98, 2.03, "dunkel");                                         // Dachträger
    for (const sx of [1, -1]) for (const y of [-1.8, 0.6]) t.rohr([0.7 * sx, y, 1.9], [0.7 * sx, y, 1.99], 0.02, "dunkel", 4);
  };


  /** Radkasten an einer glatten Wand: dunkle, oben abgeflachte Öffnung um das Rad (sx Seite, x Wand, y/r Rad, zb Unterkante) */
  const radkasten = (t, sx, x, y, r, zb) => t.profil([[y - r - 0.14, zb], [y + r + 0.14, zb], [y + r + 0.11, r + 0.3], [y + r * 0.6, 2 * r + 0.12],
    [y - r * 0.6, 2 * r + 0.12], [y - r - 0.11, r + 0.3]], sx * (x - 0.07), sx * (x + 0.008), "dunkel");
  M.wohnmobil = (t, p) => {   // Alkoven ~ 7 m; Räder drehen
    // 20.12.2026 (Marc: „alle Modelle … dass die schick sind“): Fahrerhaus mit Motorhaube und schräger Scheibe, Alkoven
    // mit schräger Nase, Aufbautür, Markise, Radkästen, Schürze, Heckleiter, Rückleuchten, Dachluken und Solarmodul
    const dr = -p * 2 * PI;
    for (const sx of [1, -1]) for (const y of [-2.3, 2.3]) { t.rad(1.05 * sx, y, 0.4, 0.4, 0.26, "grau", dr); radkasten(t, sx, y > 0 ? 1.12 : 1.15, y, 0.4, 0.46); }
    t.kasten(-1.15, 1.15, -3.5, 2.0, 0.45, 1.25, "weiss");
    t.kasten(-1.15, 1.15, -3.5, 2.0, 1.25, 1.38, "farbe"); t.kasten(-1.15, 1.15, -3.5, 2.0, 1.38, 1.5, "farbe2");   // Zierband zweifarbig
    t.kasten(-1.15, 1.15, -3.5, 2.0, 1.5, 2.95, "weiss");
    t.quader([[-1.15, -3.5, 2.95], [1.15, -3.5, 2.95], [1.15, 2.0, 2.95], [-1.15, 2.0, 2.95],
              [-1.06, -3.42, 3.03], [1.06, -3.42, 3.03], [1.06, 2.0, 3.03], [-1.06, 2.0, 3.03]], "weiss");          // Dachkante
    t.kasten(-1.158, 1.158, -3.3, 1.9, 0.4, 0.5, "dunkel");                                           // Schürze
    // Fahrerhaus: Motorhaube, schräge Scheibe, Türen
    t.kasten(-1.12, 1.12, 2.0, 2.85, 0.45, 1.25, "weiss");
    t.quader([[-1.12, 2.85, 0.45], [1.12, 2.85, 0.45], [1.12, 3.45, 0.45], [-1.12, 3.45, 0.45],
              [-1.12, 2.85, 1.25], [1.12, 2.85, 1.25], [1.08, 3.45, 1.0], [-1.08, 3.45, 1.0]], "weiss");             // Haube
    t.quader([[-1.08, 2.0, 1.25], [1.08, 2.0, 1.25], [1.08, 2.86, 1.25], [-1.08, 2.86, 1.25],
              [-1.02, 2.0, 2.12], [1.02, 2.0, 2.12], [1.02, 2.38, 2.12], [-1.02, 2.38, 2.12]], "glas");             // Scheibe + Seitenfenster
    t.kasten(-1.0, 1.0, 3.3, 3.462, 0.72, 0.98, "dunkel");                                            // Grill
    t.kasten(-1.14, 1.14, 3.3, 3.55, 0.42, 0.66, "dunkel");                                           // Stoßstange
    t.kasten(-0.26, 0.26, 3.54, 3.558, 0.47, 0.6, "weiss");                                           // Kennzeichen
    // Alkoven mit schräger Nase
    t.quader([[-1.15, 2.0, 2.12], [1.15, 2.0, 2.12], [1.15, 3.1, 2.12], [-1.15, 3.1, 2.12],
              [-1.15, 2.0, 2.95], [1.15, 2.0, 2.95], [1.15, 2.8, 2.95], [-1.15, 2.8, 2.95]], "weiss");
    t.quader([[-1.06, 2.0, 2.95], [1.06, 2.0, 2.95], [1.06, 2.8, 2.95], [-1.06, 2.8, 2.95],
              [-1.0, 2.0, 3.03], [1.0, 2.0, 3.03], [1.0, 2.62, 3.03], [-1.0, 2.62, 3.03]], "weiss");
    for (const sx of [1, -1]) {
      t.kasten(sx * 0.62, sx * 0.94, 3.42, 3.47, 0.76, 0.94, "licht");                               // Scheinwerfer
      t.kasten(sx * 1.14, sx * 1.158, 2.2, 2.75, 2.32, 2.72, "glas");                                // Alkovenfenster
      t.kasten(sx * 1.14, sx * 1.158, -2.9, -1.5, 1.6, 2.25, "glas");                                // Fenster hinten
      t.kasten(sx * 1.14, sx * 1.158, sx > 0 ? -0.9 : -0.6, sx > 0 ? -0.1 : 1.2, 1.6, 2.25, "glas");   // Fenster Mitte
      t.kasten(sx * 1.1, sx * 1.128, 2.84, 2.856, 0.55, 1.22, "dunkel"); t.kasten(sx * 1.1, sx * 1.128, 2.04, 2.056, 0.55, 2.05, "dunkel");   // Türfugen Fahrerhaus
      t.kasten(sx * 1.1, sx * 1.135, 2.12, 2.26, 1.12, 1.16, "grau");                                // Türgriff
      t.rohr([sx * 1.12, 2.7, 1.5], [sx * 1.3, 2.74, 1.56], 0.016, "dunkel", 4);                     // Spiegelarm
      t.kasten(sx * 1.24, sx * 1.4, 2.72, 2.77, 1.42, 1.78, "dunkel");
      t.kasten(sx * 0.78, sx * 1.1, -3.52, -3.48, 0.8, 1.02, "rot");                                 // Rückleuchten
      t.kasten(sx * 0.78, sx * 1.1, -3.52, -3.48, 1.03, 1.12, "flamme");
    }
    // Aufbautür rechts mit Fenster, Markise darüber
    t.kasten(1.14, 1.16, 0.35, 0.37, 0.55, 2.3, "dunkel"); t.kasten(1.14, 1.16, 1.0, 1.02, 0.55, 2.3, "dunkel"); t.kasten(1.14, 1.16, 0.35, 1.02, 2.3, 2.32, "dunkel");
    t.kasten(1.14, 1.158, 0.47, 0.9, 1.65, 2.15, "glas"); t.kasten(1.14, 1.17, 0.42, 0.5, 1.3, 1.36, "grau");
    t.rohr([1.2, -2.9, 2.82], [1.2, 1.3, 2.82], 0.075, "farbe2", 8);                                  // Markise
    t.kasten(-1.0, 1.0, -3.52, -3.48, 1.65, 2.25, "glas");                                            // Heckfenster
    t.kasten(-1.16, 1.16, -3.62, -3.48, 0.42, 0.62, "dunkel");                                        // Stoßstange hinten
    t.kasten(-0.26, 0.26, -3.635, -3.615, 0.46, 0.58, "weiss");
    for (const x of [-0.9, -0.6]) t.rohr([x, -3.56, 0.7], [x, -3.56, 3.1], 0.018, "grau", 4);          // Heckleiter
    for (let z = 0.9; z < 3.0; z += 0.36) t.rohr([-0.9, -3.56, z], [-0.6, -3.56, z], 0.014, "grau", 4);
    t.kasten(-0.5, 0.5, -1.5, -0.5, 3.03, 3.2, "farbe2");                                             // Dachluke
    t.kasten(-0.35, 0.35, 0.9, 1.5, 3.03, 3.13, "grau");                                              // zweite Luke
    t.kasten(-0.7, 0.7, -3.2, -1.9, 3.03, 3.07, "dunkel");                                            // Solarmodul
  };

  // 02.12.2026 (Nutzer: „Leider ist es ein Alkoven, kein Kastenwagen“) — Kastenwagen mit Hochdach ~ 6 m (Ducato-Klasse);
  // weiß mit zweifarbigem Zierband wie der Alkoven, Schiebetür-Fenster rechts; Räder drehen
  M.wohnmobil_kasten = (t, p) => {
    // 20.12.2026: Radkästen, Grill, Türfugen und Griffe, Markise, Dachkante, Rückleuchten, Kennzeichen, Schweller
    const dr = -p * 2 * PI;
    for (const sx of [1, -1]) for (const y of [-1.85, 2.05]) { t.rad(0.95 * sx, y, 0.38, 0.38, 0.24, "grau", dr); radkasten(t, sx, 1.0, y, 0.38, 0.43); }
    t.kasten(-1.0, 1.0, -3.0, 1.95, 0.42, 2.5, "weiss");                                              // Kasten mit Hochdach
    t.quader([[-1.0, -3.0, 2.5], [1.0, -3.0, 2.5], [1.0, 1.95, 2.5], [-1.0, 1.95, 2.5],
              [-0.9, -2.94, 2.62], [0.9, -2.94, 2.62], [0.9, 1.7, 2.62], [-0.9, 1.7, 2.62]], "weiss");              // Dachkante
    t.kasten(-1.0, 1.0, 1.95, 2.6, 0.42, 1.25, "weiss");                                              // Fahrerhaus unten
    t.quader([[-0.97, 2.6, 0.42], [0.97, 2.6, 0.42], [0.97, 3.0, 0.42], [-0.97, 3.0, 0.42],
              [-0.97, 2.6, 1.22], [0.97, 2.6, 1.22], [0.93, 3.0, 0.98], [-0.93, 3.0, 0.98]], "weiss");              // Motorhaube, fällt nach vorn ab
    t.quader([[-0.98, 1.95, 1.25], [0.98, 1.95, 1.25], [0.98, 2.6, 1.25], [-0.98, 2.6, 1.25],
              [-0.95, 1.95, 2.4], [0.95, 1.95, 2.4], [0.95, 2.02, 2.4], [-0.95, 2.02, 2.4]], "glas");   // Frontscheibe
    t.kasten(-0.5, 0.5, 2.9, 3.012, 0.7, 0.92, "dunkel");                                             // Grill
    for (const sx of [1, -1]) {
      t.kasten(sx * 0.995, sx * 1.012, -3.0, 2.6, 0.95, 1.08, "farbe");                               // Zierband zweifarbig
      t.kasten(sx * 0.995, sx * 1.012, -3.0, 2.6, 1.08, 1.18, "farbe2");
      t.kasten(sx * 0.995, sx * 1.012, 2.0, 2.45, 1.32, 1.95, "glas");                                // Seitenfenster Fahrerhaus
      t.kasten(sx * 0.995, sx * 1.012, -2.3, -1.2, 1.45, 2.05, "glas");                               // Fenster hinten
      t.rohr([sx * 1.0, 2.4, 1.62], [sx * 1.14, 2.45, 1.68], 0.016, "dunkel", 4);                     // Spiegelarm
      t.kasten(sx * 1.08, sx * 1.22, 2.42, 2.48, 1.5, 1.86, "dunkel");                                // Spiegel
      t.kasten(0.68 * sx - 0.16, 0.68 * sx + 0.16, 2.96, 3.02, 0.74, 0.94, "licht");                  // Scheinwerfer
      t.kasten(sx * 0.98, sx * 1.02, 1.93, 1.946, 0.55, 2.3, "dunkel"); t.kasten(sx * 0.98, sx * 1.02, 2.56, 2.576, 0.55, 1.22, "dunkel");   // Türfugen Fahrerhaus
      t.kasten(sx * 0.98, sx * 1.028, 2.0, 2.14, 1.2, 1.24, "grau");                                  // Türgriff
      t.kasten(sx * 0.98, sx * 1.006, -1.4, 1.6, 0.4, 0.5, "dunkel");                                 // Schweller
      t.kasten(sx * 0.72, sx * 0.99, -3.02, -2.99, 1.2, 2.0, "rot");                                  // hohe Rückleuchten
      t.kasten(sx * 0.72, sx * 0.99, -3.022, -2.99, 1.7, 1.86, "flamme");
    }
    t.kasten(0.995, 1.012, 0.15, 1.35, 1.45, 2.05, "glas");                                           // Schiebetür (rechts, x > 0)
    t.kasten(0.98, 1.02, 0.05, 0.066, 0.55, 2.3, "dunkel"); t.kasten(0.98, 1.02, 1.45, 1.466, 0.55, 2.3, "dunkel");   // ihre Fugen
    t.kasten(0.98, 1.02, -1.1, 0.05, 1.28, 1.31, "dunkel");                                           // Laufschiene
    t.kasten(0.98, 1.03, 1.22, 1.36, 1.2, 1.24, "grau");
    for (const x of [-0.7, 0.06]) t.kasten(x, x + 0.64, -3.012, -2.995, 1.5, 2.15, "glas");           // Hecktüren
    t.kasten(-0.008, 0.008, -3.02, -2.99, 0.6, 2.4, "dunkel");                                        // Fuge zwischen den Hecktüren
    t.kasten(-1.02, 1.02, 2.9, 3.1, 0.42, 0.64, "dunkel");                                            // Stoßstange vorn
    t.kasten(-0.26, 0.26, 3.09, 3.108, 0.46, 0.59, "weiss");
    t.kasten(-1.02, 1.02, -3.1, -2.9, 0.42, 0.6, "dunkel");                                           // Stoßstange hinten
    t.kasten(-0.26, 0.26, -3.03, -2.99, 0.72, 0.85, "weiss");
    t.rohr([1.05, -2.6, 2.45], [1.05, 1.2, 2.45], 0.07, "farbe2", 8);                                 // Markise über der Schiebetür
    t.kasten(-0.4, 0.4, -1.7, -0.9, 2.62, 2.76, "farbe2");                                            // Dachluke
    t.kasten(-0.6, 0.6, -0.5, 1.1, 2.62, 2.67, "dunkel");                                             // Solarmodul
  };

  // 09.12.2026 (Nutzer: „Erlaube mir bitte einen Wunsch nach einem VW T3“) — Kastenbus im T3-Stil ~ 4,6 m mit Aufstelldach:
  // kantig, flache Front ohne Motorhaube (Motor hinten), unten Farbe, oben weiß, Dach Farbe 2, Kühlergrillband mit
  // Scheinwerfern, schwarze Stoßstangen; Räder drehen. Keine Markenzeichen.
  M.wohnmobil_t3 = (t, p) => {
    // 20.12.2026 (Marc: „mach den T3 richtig schick“): Wände nach oben eingezogen, schräge Front mit großer Scheibe und
    // Wischern, runde Scheinwerfer im Grillband, Blinker, Radläufe, Türfugen, Lüftungsgitter hinten, Spiegel am Arm,
    // weiße Stahlfelgen, Aufstelldach als flache Schale mit Gepäckwanne vorn. Zweifarbig wie bisher: unten `farbe`, oben `weiss`.
    const dr = -p * 2 * PI;
    const xo = (z) => 0.925 - (z - 1.1) * 0.085;            // halbe Breite oben (Wand neigt sich nach innen)
    const xu = (z) => 0.895 + (z - 0.4) * 0.043;            // halbe Breite unten (leicht eingezogener Schweller)
    const yf = (z) => 2.28 - Math.max(0, z - 1.1) * 0.43;   // Front: unten senkrecht, oben schräg
    const yh = (z) => -2.28 + Math.max(0, z - 1.1) * 0.05;  // Heck
    /** Platte auf der Seitenwand: sx Seite, y0/y1 unten, y0o/y1o oben, z0…z1, d = Überstand, xf = Wandverlauf */
    const wand = (sx, y0, y1, z0, z1, d, rolle, xf = xo, y0o = y0, y1o = y1) => t.quader([
      [sx * (xf(z0) - 0.03), y0, z0], [sx * (xf(z0) + d), y0, z0], [sx * (xf(z0) + d), y1, z0], [sx * (xf(z0) - 0.03), y1, z0],
      [sx * (xf(z1) - 0.03), y0o, z1], [sx * (xf(z1) + d), y0o, z1], [sx * (xf(z1) + d), y1o, z1], [sx * (xf(z1) - 0.03), y1o, z1]], rolle);
    for (const sx of [1, -1]) for (const y of [-1.25, 1.21]) {
      t.rad(0.82 * sx, y, 0.33, 0.33, 0.22, "weiss", dr);
      t.rohr([sx * 0.932, y, 0.33], [sx * 0.945, y, 0.33], 0.075, "grau", 10);                         // Nabenkappe
      t.profil([[y - 0.47, 0.385], [y + 0.47, 0.385], [y + 0.44, 0.62], [y + 0.3, 0.775], [y - 0.3, 0.775], [y - 0.44, 0.62]], sx * 0.86, sx * 0.92, "dunkel");   // Radlauf
    }
    t.quader([[-0.895, -2.26, 0.4], [0.895, -2.26, 0.4], [0.895, 2.26, 0.4], [-0.895, 2.26, 0.4],
              [-0.925, -2.28, 1.1], [0.925, -2.28, 1.1], [0.925, 2.28, 1.1], [-0.925, 2.28, 1.1]], "farbe");          // unten
    t.quader([[-0.925, -2.28, 1.1], [0.925, -2.28, 1.1], [0.925, 2.28, 1.1], [-0.925, 2.28, 1.1],
              [-0.85, yh(1.98), 1.98], [0.85, yh(1.98), 1.98], [0.85, yf(1.98), 1.98], [-0.85, yf(1.98), 1.98]], "weiss");   // oben
    t.quader([[-0.85, yh(1.98), 1.98], [0.85, yh(1.98), 1.98], [0.85, yf(1.98), 1.98], [-0.85, yf(1.98), 1.98],
              [-0.76, -2.12, 2.045], [0.76, -2.12, 2.045], [0.76, 1.78, 2.045], [-0.76, 1.78, 2.045]], "weiss");         // gewölbte Dachkante
    t.kasten(-0.934, 0.934, -2.289, 2.289, 1.082, 1.112, "grau");                                       // Zierleiste rundum
    // Frontscheibe mit Wischern
    const sw = (z, d) => [xo(z) - 0.09, yf(z) + d];
    t.quader([[-sw(1.2)[0], yf(1.2) - 0.03, 1.2], [sw(1.2)[0], yf(1.2) - 0.03, 1.2], [sw(1.2)[0], sw(1.2, 0.012)[1], 1.2], [-sw(1.2)[0], sw(1.2, 0.012)[1], 1.2],
              [-sw(1.9)[0], yf(1.9) - 0.03, 1.9], [sw(1.9)[0], yf(1.9) - 0.03, 1.9], [sw(1.9)[0], sw(1.9, 0.012)[1], 1.9], [-sw(1.9)[0], sw(1.9, 0.012)[1], 1.9]], "glas");
    for (const x of [-0.52, 0.16]) t.rohr([x, yf(1.215) + 0.024, 1.215], [x + 0.42, yf(1.4) + 0.024, 1.4], 0.013, "dunkel", 4);
    // Front: Grillband mit runden Scheinwerfern, Blinker, unterer Lufteinlass, Stoßstange mit Kennzeichen
    t.kasten(-0.9, 0.9, 2.2, 2.296, 0.84, 1.05, "dunkel");
    t.kasten(-0.5, 0.5, 2.2, 2.288, 0.61, 0.74, "dunkel");
    t.kasten(-0.965, 0.965, 2.2, 2.43, 0.42, 0.58, "dunkel");
    t.kasten(-0.26, 0.26, 2.42, 2.438, 0.44, 0.56, "weiss");
    t.kasten(-0.965, 0.965, -2.43, -2.2, 0.42, 0.58, "dunkel");                                        // Stoßstange hinten
    t.kasten(-0.26, 0.26, -2.296, -2.26, 0.66, 0.79, "weiss");                                        // Kennzeichen hinten
    t.kasten(-0.1, 0.1, -2.305, -2.26, 0.86, 0.9, "grau");                                            // Griff der Heckklappe
    t.quader([[-0.74, yh(1.26) - 0.012, 1.26], [0.74, yh(1.26) - 0.012, 1.26], [0.74, yh(1.26) + 0.03, 1.26], [-0.74, yh(1.26) + 0.03, 1.26],
              [-0.7, yh(1.86) - 0.012, 1.86], [0.7, yh(1.86) - 0.012, 1.86], [0.7, yh(1.86) + 0.03, 1.86], [-0.7, yh(1.86) + 0.03, 1.86]], "glas");   // Heckscheibe
    for (const sx of [1, -1]) {
      t.rohr([sx * 0.68, 2.25, 0.945], [sx * 0.68, 2.312, 0.945], 0.105, "grau", 14);               // Scheinwerferring
      t.rohr([sx * 0.68, 2.3, 0.945], [sx * 0.68, 2.324, 0.945], 0.084, "licht", 12);
      t.kasten(sx * 0.6, sx * 0.8, 2.2, 2.292, 0.7, 0.765, "flamme");                                // Blinker vorn
      t.kasten(sx * 0.62, sx * 0.87, -2.3, -2.2, 0.76, 0.93, "rot");                                 // Rückleuchte
      t.kasten(sx * 0.62, sx * 0.87, -2.3, -2.2, 0.936, 1.03, "flamme");                             // Blinker hinten
      wand(sx, 1.2, 2.04, 1.24, 1.86, 0.008, "glas", xo, 1.2, 1.8);                                  // Fenster Fahrerhaus (vorn schräg)
      wand(sx, -0.2, 1.06, 1.24, 1.86, 0.008, "glas");                                               // Fenster Mitte
      wand(sx, -1.9, -0.34, 1.24, 1.86, 0.008, "glas");                                              // Fenster hinten
      for (const z of [1.34, 1.46, 1.58, 1.7]) wand(sx, -2.2, -2.0, z, z + 0.06, 0.006, "dunkel");   // Lüftungsgitter
      wand(sx, 1.125, 1.14, 0.5, 1.07, 0.006, "dunkel", xu); wand(sx, 2.02, 2.035, 0.62, 1.07, 0.006, "dunkel", xu);   // Türfugen Fahrerhaus
      wand(sx, 1.22, 1.36, 0.97, 1.01, 0.012, "grau", xu);                                           // Türgriff
      wand(sx, -2.0, 2.0, 0.36, 0.42, 0.004, "dunkel", xu);                                          // Schweller
      t.rohr([sx * 0.9, 1.98, 1.32], [sx * 1.09, 2.0, 1.4], 0.014, "dunkel", 4);                     // Spiegelarm
      t.kasten(sx * 1.05, sx * 1.19, 1.985, 2.02, 1.3, 1.52, "dunkel");                              // Spiegel
    }
    wand(1, -0.225, -0.21, 0.5, 1.07, 0.006, "dunkel", xu);                                           // Schiebetür (rechts): hintere Fuge
    wand(1, -1.9, -0.22, 1.135, 1.16, 0.01, "dunkel");                                                // Laufschiene
    wand(1, 0.86, 1.0, 0.97, 1.01, 0.012, "grau", xu);                                                // Griff Schiebetür
    // Aufstelldach (zu): flache Schale, vorn die Gepäckwanne, oben eine Dachluke
    t.quader([[-0.75, -1.84, 2.04], [0.75, -1.84, 2.04], [0.75, 0.86, 2.04], [-0.75, 0.86, 2.04],
              [-0.68, -1.74, 2.175], [0.68, -1.74, 2.175], [0.68, 0.7, 2.175], [-0.68, 0.7, 2.175]], "farbe2");
    t.kasten(-0.75, 0.75, 0.86, 1.72, 2.04, 2.1, "farbe2");
    t.kasten(-0.67, 0.67, 0.94, 1.64, 2.06, 2.106, "dunkel");
    t.kasten(-0.3, 0.3, -1.2, -0.55, 2.16, 2.19, "glas");
  };

  // 23.12.2026 (Marc: „so ein Expeditions-Mobil“) — ~ 6,1 m lang, 3,5 m hoch, viel
  // Bodenfreiheit. Fahrerhaus und Koffer in `farbe`; Streifen, Sandbleche und Kanister in `farbe2`; ohne Markenzeichen.
  M.expeditionsmobil = (t, p) => {
    const dr = -p * 2 * PI, R = 0.6, BR = 0.4, ACHSEN = [1.9, -1.65];
    for (const y of ACHSEN) {
      t.rohr([-0.8, y, 0.78], [0.8, y, 0.78], 0.085, "dunkel", 8); t.kugel([0.12, y, 0.78], [0.2, 0.19, 0.19], "dunkel", 5, 8);   // Achse mit Differenzial
      for (const sx of [1, -1]) {
        t.kasten(sx * 0.62, sx * 0.76, y - 0.12, y + 0.12, 0.5, 0.9, "dunkel");                      // Portalgetriebe
        t.rad(sx * 0.93, y, R, R, BR, "grau", dr);
        for (let k = 0; k < 18; k++) {   // Stollen, links und rechts versetzt
          const w = dr + k / 18 * 2 * PI, aussen = k % 2 ? 0 : 1, x0 = 0.93 - BR / 2 + (aussen ? 0.14 : -0.008), x1 = 0.93 + BR / 2 - (aussen ? -0.008 : 0.14);
          t.rohr([sx * x0, y + Math.cos(w) * (R - 0.022), R + Math.sin(w) * (R - 0.022)], [sx * x1, y + Math.cos(w) * (R - 0.022), R + Math.sin(w) * (R - 0.022)], 0.036, "reifen", 4);
        }
        t.rohr([sx * 0.42, y - 0.18, 1.05], [sx * 0.52, y - 0.12, 0.78], 0.055, "grau", 7);         // Stoßdämpfer
      }
    }
    for (const sx of [1, -1]) t.kasten(sx * 0.36, sx * 0.46, -2.85, 2.72, 0.98, 1.14, "dunkel");     // Rahmen
    for (const y of [-2.6, -0.6, 0.6, 2.6]) t.kasten(-0.4, 0.4, y - 0.05, y + 0.05, 1.0, 1.12, "dunkel");
    // Fahrerhaus: kurze, abfallende Haube, steile Scheibe, Dach
    const B = 1.0;
    t.profil([[0.56, 1.1], [1.27, 1.1], [1.27, 1.42], [2.78, 1.42], [2.78, 1.76], [2.7, 1.84], [1.93, 2.0], [0.56, 2.0]], -B, B, "farbe");
    t.quader([[-0.965, 0.6, 1.98], [0.965, 0.6, 1.98], [0.965, 1.9, 1.98], [-0.965, 1.9, 1.98], [-0.9, 0.62, 2.62], [0.9, 0.62, 2.62], [0.9, 1.72, 2.62], [-0.9, 1.72, 2.62]], "glas");
    t.quader([[-0.93, 0.56, 2.6], [0.93, 0.56, 2.6], [0.93, 1.79, 2.6], [-0.93, 1.79, 2.6], [-0.83, 0.62, 2.71], [0.83, 0.62, 2.71], [0.83, 1.66, 2.71], [-0.83, 1.66, 2.71]], "farbe");
    const saeule = (sx, y0, y1, w) => t.quader([
      [sx * 0.93, y0, 1.98], [sx * 0.982, y0, 1.98], [sx * 0.982, y0 + w, 1.98], [sx * 0.93, y0 + w, 1.98],
      [sx * 0.865, y1, 2.62], [sx * 0.917, y1, 2.62], [sx * 0.917, y1 + w, 2.62], [sx * 0.865, y1 + w, 2.62]], "farbe");
    for (const sx of [1, -1]) {
      saeule(sx, 1.83, 1.65, 0.09); saeule(sx, 0.57, 0.6, 0.2);
      t.kasten(sx * 0.98, sx * 1.008, 0.79, 0.805, 1.14, 1.98, "dunkel"); t.kasten(sx * 0.98, sx * 1.008, 1.745, 1.76, 1.46, 1.98, "dunkel");   // Türfugen
      t.kasten(sx * 0.98, sx * 1.02, 0.86, 1.02, 1.84, 1.885, "dunkel");                              // Türgriff
      t.kasten(sx * 0.72, sx * 1.04, 0.72, 1.2, 0.72, 0.78, "dunkel"); t.kasten(sx * 0.98, sx * 1.03, 0.76, 0.8, 0.76, 1.12, "dunkel"); t.kasten(sx * 0.98, sx * 1.03, 1.12, 1.16, 0.76, 1.12, "dunkel");   // Trittstufe
      // Kotflügel vorn
      t.profil([[1.18, 1.16], [1.27, 1.16], [1.4, 1.4], [2.38, 1.4], [2.62, 1.2], [2.72, 1.2], [2.44, 1.49], [1.35, 1.49]], sx * 0.7, sx * 1.15, "dunkel");
      t.rohr([sx * 0.98, 1.84, 2.1], [sx * 1.24, 1.92, 2.16], 0.016, "dunkel", 4); t.rohr([sx * 0.98, 1.8, 2.5], [sx * 1.24, 1.92, 2.46], 0.016, "dunkel", 4);
      t.kasten(sx * 1.15, sx * 1.33, 1.9, 1.94, 2.08, 2.5, "dunkel");                                  // Spiegel
      t.rohr([sx * 0.79, 2.76, 1.6], [sx * 0.79, 2.812, 1.6], 0.125, "grau", 14); t.rohr([sx * 0.79, 2.8, 1.6], [sx * 0.79, 2.826, 1.6], 0.102, "licht", 12);   // Scheinwerfer
      t.kasten(sx * 0.93, sx * 1.12, 2.4, 2.52, 1.49, 1.57, "flamme");                                // Blinker auf dem Kotflügel
      t.kasten(sx * 0.62, sx * 0.76, 2.94, 2.99, 1.0, 1.1, "licht");                                  // Zusatzscheinwerfer im Stoßfänger
    }
    t.kasten(-0.6, 0.6, 2.7, 2.794, 1.46, 1.74, "dunkel");                                            // Kühlergrill
    for (const z of [1.52, 1.6, 1.68]) t.kasten(-0.57, 0.57, 2.75, 2.806, z - 0.014, z + 0.014, "grau");
    t.quader([[-0.4, 1.96, 1.985], [0.4, 1.96, 1.985], [0.34, 2.66, 1.84], [-0.34, 2.66, 1.84], [-0.36, 1.98, 2.03], [0.36, 1.98, 2.03], [0.3, 2.6, 1.895], [-0.3, 2.6, 1.895]], "farbe");   // Haubenbuckel
    for (const x of [-0.55, 0.1]) t.rohr([x, 1.925, 2.02], [x + 0.42, 1.88, 2.2], 0.014, "dunkel", 4);   // Wischer
    t.kasten(-1.08, 1.08, 2.72, 2.95, 0.92, 1.18, "dunkel");                                          // Stoßfänger
    t.rohr([-0.24, 2.98, 1.05], [0.24, 2.98, 1.05], 0.075, "grau", 10); t.kasten(-0.05, 0.05, 3.02, 3.07, 0.98, 1.06, "rot");   // Seilwinde mit Haken
    t.kasten(-0.27, 0.27, 2.94, 2.962, 1.12, 1.23, "weiss");                                          // Kennzeichen
    for (const sx of [1, -1]) t.rohr([sx * 0.55, 2.88, 1.16], [sx * 0.55, 2.9, 1.42], 0.028, "dunkel", 6);
    t.rohr([-0.55, 2.9, 1.42], [0.55, 2.9, 1.42], 0.028, "dunkel", 6);                                // Rammbügel
    t.rohr([1.05, 0.67, 1.3], [1.05, 0.67, 2.74], 0.05, "dunkel", 8); t.kasten(0.97, 1.13, 0.6, 0.78, 2.72, 2.92, "dunkel");   // Schnorchel (rechts, an der hinteren Säule)
    // Dachträger auf dem Fahrerhaus mit Lichtleiste
    for (const sx of [1, -1]) { t.rohr([sx * 0.82, 0.62, 2.84], [sx * 0.82, 1.72, 2.84], 0.024, "dunkel", 6); for (const y of [0.7, 1.62]) t.rohr([sx * 0.8, y, 2.67], [sx * 0.82, y, 2.84], 0.02, "dunkel", 5); }
    for (const y of [0.62, 0.9, 1.18, 1.46, 1.72]) t.rohr([-0.82, y, 2.84], [0.82, y, 2.84], 0.02, "dunkel", 5);
    t.kasten(-0.68, 0.68, 1.74, 1.82, 2.79, 2.9, "dunkel"); for (const x of [-0.51, -0.17, 0.17, 0.51]) t.kasten(x - 0.13, x + 0.13, 1.8, 1.834, 2.805, 2.885, "licht");
    t.kasten(-0.6, 0.1, 0.74, 1.4, 2.86, 3.08, "grau"); t.kasten(-0.61, 0.11, 0.73, 1.41, 3.0, 3.02, "dunkel");   // Alukiste
    t.kasten(0.24, 0.42, 0.8, 1.22, 2.86, 3.14, "farbe2"); t.kasten(0.48, 0.66, 0.8, 1.22, 2.86, 3.14, "farbe2");   // zwei Kanister
    // Wohnkoffer: Heck unten abgeschrägt (Böschungswinkel), oben eine eingezogene Dachkante
    const X = 1.12, y0 = -2.86, y1 = 0.42, z0 = 1.34, z1 = 3.2;
    t.profil([[y1, z0], [y1, z1], [y0, z1], [y0, 1.86], [-2.3, z0]], -X, X, "farbe");
    t.quader([[-X, y0, z1], [X, y0, z1], [X, y1, z1], [-X, y1, z1], [-1.02, y0 + 0.1, 3.3], [1.02, y0 + 0.1, 3.3], [1.02, y1 - 0.1, 3.3], [-1.02, y1 - 0.1, 3.3]], "weiss");
    t.kasten(-0.42, 0.42, 0.38, 0.6, 1.75, 2.5, "dunkel");                                            // Durchstieg (Faltenbalg)
    const wand = (sx, a, b, u, o, d, rolle) => t.kasten(sx * (X - 0.03), sx * (X + d), a, b, u, o, rolle);
    for (const sx of [1, -1]) {
      wand(sx, y0 + 0.004, y1 - 0.004, 3.13, 3.2, 0.014, "grau"); wand(sx, -2.3, y1 - 0.004, 1.345, 1.41, 0.014, "grau");   // Kantenprofile
      wand(sx, y1 - 0.07, y1 + 0.008, 1.35, 3.19, 0.016, "grau"); wand(sx, y0 - 0.008, y0 + 0.07, 1.86, 3.19, 0.016, "grau");
      t.quader([[sx * (X - 0.03), -2.78, 1.96], [sx * (X + 0.008), -2.78, 1.96], [sx * (X + 0.008), 0.34, 1.52], [sx * (X - 0.03), 0.34, 1.52],
                [sx * (X - 0.03), -2.78, 2.16], [sx * (X + 0.008), -2.78, 2.16], [sx * (X + 0.008), 0.34, 1.66], [sx * (X - 0.03), 0.34, 1.66]], "farbe2");   // Zierstreifen
      t.profil([[-2.42, 1.2], [-2.3, 1.32], [-1.0, 1.32], [-0.88, 1.2], [-0.8, 1.2], [-0.96, 1.4], [-2.34, 1.4], [-2.5, 1.2]], sx * 0.72, sx * 1.15, "dunkel");   // Kotflügel hinten
      t.kasten(sx * 0.56, sx * 1.1, -0.72, 0.36, 0.84, 1.3, "grau"); t.kasten(sx * 1.09, sx * 1.112, -0.19, -0.17, 0.86, 1.28, "dunkel");   // Staukästen bzw. Tank
      for (const y of [-0.46, 0.08]) t.kasten(sx * 1.09, sx * 1.124, y - 0.05, y + 0.05, 1.16, 1.2, "dunkel");
      t.kasten(sx * 0.7, sx * 1.02, -2.93, -2.84, 1.92, 2.02, "rot"); t.kasten(sx * 0.7, sx * 1.02, -2.93, -2.84, 2.03, 2.09, "flamme");   // Rückleuchten
    }
    const fenster = (sx, a, b, u, o) => { wand(sx, a, b, u, o, 0.03, "dunkel"); wand(sx, a + 0.05, b - 0.05, u + 0.05, o - 0.05, 0.036, "glas"); };
    fenster(1, -2.5, -1.7, 2.35, 2.9); fenster(-1, -2.5, -1.5, 2.35, 2.9); fenster(-1, -0.65, 0.1, 2.35, 2.9);
    wand(1, -0.72, 0.06, 1.44, 3.04, 0.022, "dunkel"); wand(1, -0.7, 0.04, 1.46, 3.02, 0.03, "farbe"); wand(1, -0.52, -0.14, 2.42, 2.82, 0.038, "glas"); wand(1, -0.66, -0.6, 2.1, 2.26, 0.05, "grau");   // Tür rechts
    // Sandbleche links an der Wand
    for (const z of [1.72, 2.04]) { wand(-1, -1.42, 0.14, z, z + 0.26, 0.06, "farbe2"); for (let k = 0; k < 6; k++) wand(-1, -1.3 + k * 0.25, -1.17 + k * 0.25, z + 0.07, z + 0.19, 0.066, "dunkel"); }
    // Heck: Reserverad, Leiter, Unterfahrschutz
    t.rohr([-0.42, -2.86, 2.36], [-0.42, -3.2, 2.36], 0.55, "reifen", 16); t.rohr([-0.42, -3.19, 2.36], [-0.42, -3.212, 2.36], 0.34, "dunkel", 14); t.rohr([-0.42, -3.2, 2.36], [-0.42, -3.24, 2.36], 0.13, "grau", 10);
    for (const x of [0.5, 0.86]) t.rohr([x, -2.96, 1.9], [x, -2.96, 3.42], 0.022, "grau", 6);
    for (let k = 0; k < 6; k++) t.rohr([0.5, -2.96, 2.16 + k * 0.23], [0.86, -2.96, 2.16 + k * 0.23], 0.018, "grau", 5);
    t.kasten(-0.98, 0.98, -2.98, -2.86, 1.02, 1.16, "dunkel"); for (const sx of [1, -1]) t.kasten(sx * 0.36, sx * 0.46, -2.92, -2.8, 1.02, 1.2, "dunkel");
    t.kasten(-0.27, 0.27, -2.992, -2.97, 1.04, 1.15, "weiss");
    // Dach: Solarmodule, Luke
    for (const y of [-2.55, -1.55]) { t.kasten(-0.86, 0.86, y, y + 0.92, 3.29, 3.345, "grau"); for (const x of [-0.42, 0.42]) t.kasten(x - 0.4, x + 0.4, y + 0.04, y + 0.88, 3.33, 3.352, "glas"); }
    t.kasten(-0.36, 0.36, -0.42, 0.18, 3.28, 3.4, "weiss"); t.kasten(-0.3, 0.3, -0.36, 0.12, 3.39, 3.407, "glas");
  };

  M.bus = (t, p) => {   // Reisebus ~ 12 m; Räder drehen
    // 20.12.2026: Radkästen, Tür vorn rechts, Stoßstangen, Rückleuchten, Heckscheibe, Wischer, Klimaanlage, Gepäckklappen
    const dr = -p * 2 * PI;
    for (const sx of [1, -1]) for (const y of [-3.6, -2.4, 3.8]) { t.rad(1.15 * sx, y, 0.5, 0.5, 0.3, "grau", dr); radkasten(t, sx, 1.27, y, 0.5, 0.36); }
    t.kasten(-1.27, 1.27, -6, 6, 0.35, 1.3, "farbe");
    t.kasten(-1.27, 1.27, -6, 6, 1.3, 1.45, "farbe2");
    for (let k = 0; k < 8; k++) { const y0 = -5.8 + k * 1.4; t.kasten(-1.27, 1.27, y0, y0 + 1.2, 1.45, 2.55, "glas"); t.kasten(-1.27, 1.27, y0 + 1.2, y0 + 1.4, 1.45, 2.55, "weiss"); }
    t.kasten(-1.27, 1.27, -6, -5.8, 1.45, 2.55, "weiss");
    t.kasten(-1.27, 1.27, 5.4, 6, 1.45, 2.55, "weiss");
    t.quader([[-1.25, 6, 1.0], [1.25, 6, 1.0], [1.25, 6.25, 1.0], [-1.25, 6.25, 1.0], [-1.25, 6, 3.0], [1.25, 6, 3.0], [1.2, 6.1, 3.0], [-1.2, 6.1, 3.0]], "glas");
    t.kasten(-1.27, 1.27, -6, 6, 2.55, 3.25, "weiss");
    t.quader([[-1.27, -6, 3.25], [1.27, -6, 3.25], [1.27, 6, 3.25], [-1.27, 6, 3.25],
              [-1.12, -5.9, 3.37], [1.12, -5.9, 3.37], [1.12, 5.85, 3.37], [-1.12, 5.85, 3.37]], "weiss");          // Dachkante
    t.kasten(-0.8, 0.8, -3.6, -0.8, 3.37, 3.52, "grau");                                              // Klimaanlage
    t.kasten(-0.5, 0.5, 2.2, 3.2, 3.37, 3.44, "dunkel");                                              // Dachluke
    t.kasten(-1.29, 1.29, 5.9, 6.32, 0.33, 0.62, "dunkel");                                           // Stoßstange vorn
    t.kasten(-0.28, 0.28, 6.31, 6.33, 0.4, 0.54, "weiss");
    t.kasten(-1.29, 1.29, -6.12, -5.9, 0.33, 0.62, "dunkel");                                         // Stoßstange hinten
    t.kasten(-0.28, 0.28, -6.135, -6.115, 0.4, 0.54, "weiss");
    t.kasten(-1.0, 1.0, -6.02, -5.98, 1.7, 2.5, "glas");                                              // Heckscheibe
    t.kasten(-0.9, 0.9, -6.02, -5.98, 0.75, 1.2, "dunkel");                                           // Motorklappe mit Lüftung
    for (const x of [-0.75, 0.15]) t.rohr([x, 6.265, 1.08], [x + 0.6, 6.2, 1.75], 0.016, "dunkel", 4);  // Wischer
    for (const sx of [1, -1]) {
      t.kasten(0.9 * sx - 0.2, 0.9 * sx + 0.2, 6.2, 6.275, 0.68, 0.88, "licht");
      t.rohr([1.27 * sx, 5.9, 2.6], [1.45 * sx, 6.3, 2.4], 0.04, "dunkel", 5);
      t.kasten(sx * 1.4, sx * 1.5, 6.24, 6.34, 2.0, 2.45, "dunkel");                                 // Spiegel
      t.kasten(sx * 0.85, sx * 1.2, -6.03, -5.98, 0.8, 1.15, "rot");                                 // Rückleuchten
      t.kasten(sx * 0.85, sx * 1.2, -6.032, -5.98, 1.16, 1.27, "flamme");
      for (const y of [-1.5, 0, 1.5]) t.kasten(sx * 1.25, sx * 1.277, y - 0.012, y + 0.012, 0.45, 1.25, "dunkel");   // Fugen der Gepäckklappen
    }
    t.kasten(1.25, 1.285, 4.5, 5.3, 0.45, 2.5, "glas");                                               // Tür vorn (rechts)
    t.kasten(1.25, 1.29, 4.89, 4.91, 0.45, 2.5, "dunkel");
  };

  const fahrrad = (t, p, mtb, ru) => {   // ~ 1,8 m mit Fahrer; Kurbel dreht, Beine treten mit (Füße auf den Pedalen), Räder drehen
    const r = 0.34, d = mtb ? 0.05 : 0.028, th0 = p * 2 * PI, dr = -th0 * 2.2;
    const waag = Math.round((th0 - PI / 2) / PI) * PI + PI / 2, th = mix(th0, waag, ru || 0);   // Ruhe: Pedale waagrecht
    t.laufrad(0.53, r, r, d, dr); t.laufrad(-0.53, r, r, d, dr);
    const hinten = [0, -0.53, r], tret = [0, 0, 0.3], sattel = [0, -0.14, 0.86], steuer = [0, 0.38, 0.84];
    for (const [a, b] of [[hinten, tret], [tret, sattel], [sattel, steuer], [tret, steuer], [hinten, sattel]]) t.rohr(a, b, mtb ? 0.032 : 0.024, "farbe", 6);
    t.rohr(steuer, [0, 0.53, r], mtb ? 0.035 : 0.022, mtb ? "dunkel" : "grau", 6);                   // Gabel
    t.rohr([-0.24, 0.36, 0.95], [0.24, 0.36, 0.95], 0.018, "dunkel", 6); t.rohr(steuer, [0, 0.36, 0.95], 0.02, "grau", 6);
    t.kasten(-0.06, 0.06, -0.26, -0.04, 0.88, 0.93, "dunkel");
    t.rohr([-0.05, 0, 0.3], [0.05, 0, 0.3], 0.07, "grau", 10);                                        // Kettenblatt
    const pedal = [];
    for (const [s, w] of [[1, -th], [-1, -th + PI]]) {   // vorwärts treten: oben → vorn → unten (Marc 08.11.2026: „drehen rückwärts“)
      const pp = [0.09 * s, Math.sin(w) * 0.17, 0.3 - Math.cos(w) * 0.17];
      t.rohr([0.06 * s, 0, 0.3], pp, 0.012, "grau", 4);                                               // Kurbel
      t.kasten(pp[0] - 0.045, pp[0] + 0.045, pp[1] - 0.04, pp[1] + 0.04, pp[2] - 0.012, pp[2] + 0.012, "dunkel");
      pedal.push([pp[0] + 0.01 * s, pp[1], pp[2] + 0.06]);
    }
    t.mensch({ y: -0.16, sitz: 0.97, neig: mtb ? 32 : 38, beine: [{ ziel: pedal[0] }, { ziel: pedal[1] }],
               arme: [{ ziel: [0.22, 0.34, 0.97] }, { ziel: [-0.22, 0.34, 0.97] }], kleid: mtb ? "farbe2" : "farbe", hose: "dunkel",
               kopf: "helm", helm: mtb ? "farbe" : "farbe2", rucksack: mtb ? "farbe" : null });
  };
  M.rad = (t, p, r) => fahrrad(t, p, false, r);
  M.mountainbike = (t, p, r) => fahrrad(t, p, true, r);

  M.wanderer = (t, p, r = 0) => {
    const L = bein(gehen(p), r), Rr = bein(gehen((p + 0.5) % 1), r);
    const m = t.mensch({ neig: mix(6, 2, r), ...schreiten(L, Rr, p, r),
      arme: [{ h: -0.75 * (L.h - 9) + 2, e: 18 }, { h: -0.75 * (Rr.h - 9) + 6, e: 30 }],
      kleid: "farbe", hose: "dunkel", kopf: "kappe", helm: "farbe2", rucksack: "farbe2" });
    const h = m.haende[1];   // Stock in der linken Hand, schwingt mit
    t.rohr([h[0], h[1] - 0.02, h[2] + 0.15], [h[0] + 0.02, h[1] + 0.22, Math.max(0, h[2] - 0.95)], 0.012, "grau", 5);
  };
  M.wanderer_ohne = (t, p, r = 0) => {   // Wanderer ohne Stock: beide Arme schwingen frei
    const L = bein(gehen(p), r), Q = bein(gehen((p + 0.5) % 1), r), arm = (B) => ({ h: -0.8 * (B.h - 9) + 3, e: mix(26, 14, r) });
    t.mensch({ neig: mix(6, 2, r), ...schreiten(L, Q, p, r), arme: [arm(L), arm(Q)], kleid: "farbe", hose: "dunkel", kopf: "kappe", helm: "farbe2", rucksack: "farbe2" });
  };
  M.laeufer = (t, p, r = 0) => {
    const L = bein(laufen(p), r), Rr = bein(laufen((p + 0.5) % 1), r);
    t.mensch({ boden: 0.02 + 0.06 * Math.max(0, Math.sin(4 * PI * p)) * (1 - r), neig: mix(12, 3, r), beine: [L, Rr],
      arme: [{ h: -0.9 * (L.h - mix(12, 1, r)), e: mix(85, 25, r) }, { h: -0.9 * (Rr.h - mix(12, 1, r)), e: mix(85, 25, r) }],
      kleid: "farbe", hose: "dunkel", kopf: "kappe", helm: "farbe2", aermel: false });
  };
  // 23.12.2026 (Nutzerfrage: „Rollstuhl als Fahrzeug“) — Aktivrollstuhl ~ 0,9 m lang, Räder leicht gestürzt (oben enger).
  // Ein Zyklus = ein Schub: 45 % greift die Hand am Greifreifen von hinten oben nach vorn und läuft genau mit dem Rad mit,
  // danach schwingt sie locker zurück. Je Zyklus eine halbe Umdrehung → das Speichenbild schließt sich ohne Sprung.
  M.rollstuhl = (t, p, r = 0) => {
    const R = 0.305, RG = 0.262, STURZ = 5 * PI / 180, SPUR = 0.335, dreh = -PI * p, SCHUB = 0.45;
    // Punkt am Rad (Seite s, y/z ab Nabe, a = Abstand von der Radebene nach außen) → Lage im Modell, mit Sturz
    const amRad = (s, y, z, a) => [s * (SPUR + a * Math.cos(STURZ) - z * Math.sin(STURZ)), y, R + z * Math.cos(STURZ) + a * Math.sin(STURZ)];
    for (const s of [1, -1]) {
      const w = new Teile(), n = 18, P = Array.from({ length: n }, (_, i) => [0.042, Math.cos(i / n * 2 * PI) * RG, Math.sin(i / n * 2 * PI) * RG]);
      w.laufrad(0, 0, R - 0.018, 0.018, dreh);
      for (let i = 0; i < n; i++) w.rohr(P[i], P[(i + 1) % n], 0.011, "weiss", 6);                    // Greifreifen, außen vor dem Rad
      for (let k = 0; k < 4; k++) { const b = dreh + (k + 0.5) / 4 * 2 * PI, c = Math.cos(b) * RG, q = Math.sin(b) * RG; w.rohr([0.004, c, q], [0.042, c, q], 0.006, "grau", 4); }
      for (let i = 0; i < w.pos.length; i += 3) {
        const q = amRad(s, w.pos[i + 1], w.pos[i + 2], w.pos[i]), nx = w.nor[i], nz = w.nor[i + 2];
        t.pos.push(q[0], q[1], q[2]); t.nor.push(s * (nx * Math.cos(STURZ) - nz * Math.sin(STURZ)), w.nor[i + 1], nz * Math.cos(STURZ) + nx * Math.sin(STURZ)); t.rolle.push(w.rolle[i / 3]);
      }
      const x = s * 0.2, vx = s * 0.17;
      t.rohr([x, -0.17, 0.43], [x, 0.3, 0.47], 0.017, "farbe", 8);                                    // Sitzrohr
      t.schlauch([[[x, 0.29, 0.47], 0.017], [[x * 0.98, 0.37, 0.45], 0.017], [[vx, 0.43, 0.36], 0.017], [[vx * 0.9, 0.52, 0.13], 0.016]], "farbe", 8);   // vorn hinunter zur Fußraste
      t.rohr([x, 0.02, 0.44], [x, 0, R], 0.017, "farbe", 8);                                          // Sitz zur Achse
      t.rohr([x, 0, R], [vx, 0.42, 0.37], 0.014, "farbe", 8);                                         // Strebe
      t.rohr([x, -0.16, 0.43], [x, -0.21, 0.84], 0.015, "farbe", 8);                                  // Rückenrohr
      t.rohr([x, -0.205, 0.82], [x, -0.31, 0.83], 0.017, "dunkel", 8);                                // Schiebegriff
      t.quader([[s * 0.222, -0.13, 0.46], [s * 0.232, -0.13, 0.46], [s * 0.232, 0.2, 0.48], [s * 0.222, 0.2, 0.48],
                [s * 0.222, -0.15, 0.62], [s * 0.232, -0.15, 0.62], [s * 0.232, 0.06, 0.6], [s * 0.222, 0.06, 0.6]], "farbe");   // Seitenteil (Kleiderschutz)
      const ly = 0.38, lr = 0.062;                                                                      // Lenkrad vorn, rollt entsprechend schneller
      t.rohr([s * 0.215, ly + 0.035, 0.36], [s * 0.215, ly + 0.035, 0.17], 0.015, "dunkel", 8);
      for (const q of [-0.022, 0.022]) t.rohr([s * 0.215 + q, ly + 0.03, 0.18], [s * 0.215 + q, ly, lr], 0.007, "grau", 6);
      t.rohr([s * 0.215 - 0.015, ly, lr], [s * 0.215 + 0.015, ly, lr], lr, "reifen", 14); t.rohr([s * 0.215 - 0.02, ly, lr], [s * 0.215 + 0.02, ly, lr], lr * 0.55, "grau", 10);
    }
    t.rohr([-SPUR, 0, R], [SPUR, 0, R], 0.02, "grau", 8);                                              // Achse
    t.rohr([-0.2, -0.205, 0.8], [0.2, -0.205, 0.8], 0.012, "farbe", 6);                               // Querrohr hinten
    t.quader([[-0.19, -0.16, 0.44], [0.19, -0.16, 0.44], [0.19, 0.29, 0.475], [-0.19, 0.29, 0.475], [-0.19, -0.16, 0.495], [0.19, -0.16, 0.495], [0.19, 0.29, 0.53], [-0.19, 0.29, 0.53]], "dunkel");   // Sitzkissen
    t.quader([[-0.188, -0.185, 0.5], [0.188, -0.185, 0.5], [0.188, -0.16, 0.5], [-0.188, -0.16, 0.5], [-0.188, -0.225, 0.83], [0.188, -0.225, 0.83], [0.188, -0.2, 0.83], [-0.188, -0.2, 0.83]], "dunkel");   // Rückenbespannung
    t.quader([[-0.14, -0.215, 0.64], [0.14, -0.215, 0.64], [0.14, -0.2, 0.64], [-0.14, -0.2, 0.64], [-0.14, -0.232, 0.76], [0.14, -0.232, 0.76], [0.14, -0.21, 0.76], [-0.14, -0.21, 0.76]], "farbe2");   // Farbfeld hinten
    t.quader([[-0.155, 0.46, 0.105], [0.155, 0.46, 0.105], [0.155, 0.64, 0.125], [-0.155, 0.64, 0.125], [-0.155, 0.46, 0.125], [0.155, 0.46, 0.125], [0.155, 0.64, 0.145], [-0.155, 0.64, 0.145]], "dunkel");   // Fußplatte
    // Hände: Winkel am Greifreifen ab vorn (90° = oben). Schub 118° → 37°, zurück über dem Reifen im Bogen
    const W0 = 118 * PI / 180, W1 = W0 - PI * SCHUB, sch = p < SCHUB, u = sch ? p / SCHUB : (p - SCHUB) / (1 - SCHUB), ue = u * u * (3 - 2 * u);
    const w = sch ? W0 - (W0 - W1) * u : W1 + (W0 - W1) * ue, ab = sch ? 0 : Math.sin(PI * u);
    const vor = sch ? Math.sin(PI * 0.5 * u) : Math.cos(PI * 0.5 * ue);                               // Oberkörper geht mit
    const neig = mix(4 + 13 * vor, 2, r);
    const hand = (s) => { const q = amRad(s, Math.cos(w) * (RG + 0.03 + 0.05 * ab), Math.sin(w) * (RG + 0.03 + 0.05 * ab), 0.045 + 0.03 * ab), ruh = [s * 0.13, 0.27, 0.71];   // Ruhe: Hände auf den Oberschenkeln
      return [0, 1, 2].map((k) => mix(q[k], ruh[k], r)); };
    t.mensch({ y: -0.05, sitz: 0.61, neig, beine: [{ ziel: [0.085, 0.52, 0.195] }, { ziel: [-0.085, 0.52, 0.195] }],
               arme: [1, -1].map((s) => ({ ziel: hand(s), knick: [s * 0.55, -1, 0] })), kleid: "farbe2", hose: "dunkel", kopf: "kappe", helm: "farbe", handschuh: "dunkel" });
  };
  // 20.12.2026 (Marc: „sollen wir eine Weihnachtsversion machen mit einem 3D-Schlitten als Laufpunkt?“ — „und einen
  // Weihnachtsmann als Wanderer am besten auch gleich“). Der Mantel ist immer rot; die Fahrzeugfarben stecken im Schlitten
  // (Farbe), in Kufen und Zierleisten (Farbe 2) und in den Geschenken.
  const NIKOLAUS = { kleid: "rot", hose: "rot", schuhe: "dunkel", kopf: "weihnacht", dick: 1.28, guertel: "dunkel", saum: "weiss", handschuh: "weiss" };
  /** Geschenk mit Schleifenband: Kasten (Rolle) mit zwei gekreuzten Bändern */
  const geschenk = (t, x0, x1, y0, y1, z0, z1, rolle, band) => {
    t.kasten(x0, x1, y0, y1, z0, z1, rolle);
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, b = Math.min(x1 - x0, y1 - y0) * 0.12, e = 0.008;
    t.kasten(mx - b, mx + b, y0 - e, y1 + e, z0 + e, z1 + e, band); t.kasten(x0 - e, x1 + e, my - b, my + b, z0 + 2 * e, z1 + 2 * e, band);
  };
  M.wanderer_weihnachtsmann = (t, p, r = 0) => {   // Weihnachtsmann zu Fuß, Sack über der Schulter
    const L = bein(gehen(p), r), Rr = bein(gehen((p + 0.5) % 1), r);
    const m = t.mensch({ neig: mix(5, 2, r), ...schreiten(L, Rr, p, r),
      arme: [{ h: -0.75 * (L.h - 9) + 2, e: 20 }, { ziel: [-0.2, 0.13, 1.4] }], ...NIKOLAUS });
    const h = m.haende[1], sz = m.hip[2] + 0.33 + Math.sin(4 * PI * p) * 0.012 * (1 - r);   // der Sack wippt im Schritt
    t.kugel([-0.05, -0.36, sz], [0.25, 0.21, 0.31], "jute", 5, 10);
    t.rohr([-0.07, -0.3, sz + 0.26], [-0.14, -0.1, h[2] + 0.07], 0.06, "jute", 6, 0.035);              // Sackhals über die Schulter
    t.rohr([-0.14, -0.1, h[2] + 0.07], [h[0], h[1], h[2] + 0.01], 0.035, "jute", 6, 0.028);
    geschenk(t, -0.02, 0.14, -0.4, -0.24, sz + 0.24, sz + 0.4, "farbe", "farbe2");                    // Geschenk schaut heraus
  };
  /** Rentier ~ 1,9 m lang (y0 = Körpermitte): Schritt wie das Pferd, Geweih, heller Hals, rotes Geschirr mit Glöckchen */
  const rentier = (t, p, r, y0) => {
    const S = 0.8, nick = Math.sin(4 * PI * p) * 0.025 * (1 - r), Y = (y) => y0 + y * S, Z = (z) => z * S;
    tierleib(t, S, y0, nick);                                                                           // Rumpf und Hals als eine Haut
    t.kugel([0, Y(0.83), Z(1.45) + nick * 0.5], [0.16 * S, 0.14 * S, 0.27 * S], "weiss", 5, 10);        // heller Halsbehang
    const kY = Y(1.12), kZ = Z(1.9) + nick;
    t.schlauch([[[0, kY - 0.24 * S, kZ + 0.05 * S], 0.095 * S, 0.115 * S], [[0, kY - 0.08 * S, kZ + 0.03 * S], 0.112 * S, 0.135 * S], [[0, kY + 0.12 * S, kZ - 0.02 * S], 0.09 * S, 0.1 * S],
                [[0, kY + 0.24 * S, kZ - 0.045 * S], 0.07 * S, 0.075 * S]], "fell", 10);              // Kopf
    t.kugel([0, kY + 0.25 * S, kZ - 0.05 * S], [0.082 * S, 0.075 * S, 0.078 * S], "weiss", 4, 8);      // Maul
    t.kugel([0, kY + 0.335 * S, kZ - 0.025 * S], [0.048 * S, 0.045 * S, 0.045 * S], "rot", 4, 8);      // Nase
    for (const s of [1, -1]) {
      t.kugel([s * 0.1 * S, kY + 0.08 * S, kZ + 0.05 * S], [0.02 * S, 0.025 * S, 0.025 * S], "dunkel", 3, 5);   // Auge
      t.rohr([s * 0.09 * S, kY - 0.16 * S, kZ + 0.08 * S], [s * 0.24 * S, kY - 0.22 * S, kZ + 0.13 * S], 0.04 * S, "fell", 4, 0.012 * S);   // Ohr
      // Geweih: Stange nach hinten oben außen, oben nach vorn gebogen, drei Sprossen
      const g0 = [s * 0.06 * S, kY - 0.12 * S, kZ + 0.12 * S], g1 = [s * 0.27 * S, kY - 0.36 * S, kZ + 0.52 * S], g2 = [s * 0.33 * S, kY - 0.24 * S, kZ + 0.86 * S];
      const d = 0.03 * S, auf = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
      t.rohr(g0, g1, d, "geweih", 5, d * 0.8); t.rohr(g1, g2, d * 0.8, "geweih", 5, d * 0.4);
      t.rohr(auf(g0, g1, 0.15), [s * 0.1 * S, kY + 0.12 * S, kZ + 0.3 * S], d * 0.75, "geweih", 4, d * 0.35);            // Augsprosse nach vorn
      t.rohr(auf(g0, g1, 0.75), [s * 0.36 * S, kY - 0.12 * S, kZ + 0.58 * S], d * 0.7, "geweih", 4, d * 0.35);
      t.rohr(g1, [s * 0.36 * S, kY - 0.56 * S, kZ + 0.72 * S], d * 0.7, "geweih", 4, d * 0.35);                           // Sprosse nach hinten
      t.rohr(auf(g1, g2, 0.55), [s * 0.4 * S, kY - 0.08 * S, kZ + 0.84 * S], d * 0.55, "geweih", 4, d * 0.3);
    }
    for (const [x, y, off] of [[0.17, 0.52, 0.25], [-0.17, 0.52, 0.75], [0.17, -0.55, 0.0], [-0.17, -0.55, 0.5]]) {
      const q = (p + off) % 1, a = 22 * Math.cos(2 * PI * q) * (1 - r), k = 8 + 55 * g(q, 0.7, 0.1) * (1 - r), vorn = y > 0;
      const [knie, huf] = glied([x * S, Y(y), Z(1.15)], a, vorn ? k : -k * 0.6, [0.55 * S, 0.58 * S], 0, false);
      tierbein(t, [x * S, Y(y), Z(1.26)], knie, huf, S);
      t.rohr([huf[0], huf[1], huf[2] + 0.025], [huf[0], huf[1] + 0.01, huf[2] - 0.035], 0.044, "dunkel", 8, 0.056);   // Huf
    }
    t.kugel([0, Y(-0.86), Z(1.42)], [0.075 * S, 0.09 * S, 0.13 * S], "weiss", 3, 6);                  // Stummelschwanz
    t.schlauch([[[0, Y(0.4), Z(1.335) + nick * 0.5], 0.335 * S, 0.4 * S], [[0, Y(0.52), Z(1.355) + nick * 0.5], 0.325 * S, 0.395 * S]], "rot", 14);   // Geschirr
    t.kugel([0, Y(0.5), Z(0.93) + nick * 0.5 + Math.sin(4 * PI * p + 1) * 0.01 * (1 - r)], [0.05, 0.05, 0.055], "gold", 4, 8);   // Glöckchen
    return { zuegel: [0.09 * S, kY + 0.2 * S, kZ - 0.06 * S], seite: [0.28 * S, Y(0.3), Z(1.22)] };
  };
  M.schlitten = (t, p, r = 0) => {   // Rentierschlitten ~ 5 m: Rentier im Schritt, Weihnachtsmann an den Zügeln, Sack und Geschenke
    const ren = rentier(t, p, r, 1.25);
    // Schlittenkasten: Seitenwände als Band (hinten hoch, in der Mitte tief, vorn hochgezogen)
    const W = [[-2.5, 1.36, 0.42], [-2.32, 1.3, 0.42], [-2.05, 1.08, 0.42], [-1.65, 0.9, 0.42], [-1.15, 0.86, 0.42], [-0.75, 0.92, 0.44], [-0.5, 1.04, 0.52], [-0.3, 1.24, 0.82]];
    for (const s of [1, -1]) {
      const xa = s * 0.5, xb = s * 0.56;
      for (let i = 0; i + 1 < W.length; i++) { const [y0, o0, u0] = W[i], [y1, o1, u1] = W[i + 1];
        t.quader([[xa, y0, u0], [xb, y0, u0], [xb, y1, u1], [xa, y1, u1], [xa, y0, o0], [xb, y0, o0], [xb, y1, o1], [xa, y1, o1]], "farbe");
        t.rohr([s * 0.53, y0, o0 + 0.01], [s * 0.53, y1, o1 + 0.01], 0.042, "farbe2", 6); }           // Zierleiste auf der Kante
      t.rohr([s * 0.53, -0.3, 1.25], [s * 0.53, -0.36, 1.4], 0.042, "farbe2", 6, 0.03); t.kugel([s * 0.53, -0.4, 1.43], [0.05, 0.06, 0.05], "farbe2", 3, 6);   // Schnecke vorn
      // Kufe mit hochgebogener Spitze, drei Streben
      t.kasten(s * 0.5 - 0.035, s * 0.5 + 0.035, -2.62, -0.5, 0, 0.06, "farbe2");
      let vor = [s * 0.5, -0.5, 0.03];
      for (let a = -65; a <= 115; a += 30) { const w = a * PI / 180, q = [s * 0.5, -0.5 + 0.4 * Math.cos(w), 0.43 + 0.4 * Math.sin(w)]; t.rohr(vor, q, 0.032, "farbe2", 6); vor = q; }
      for (const y of [-2.25, -1.45, -0.72]) t.rohr([s * 0.5, y, 0.05], [s * 0.5, y, 0.44], 0.026, "farbe2", 6);
      t.rohr([s * 0.42, -0.36, 0.72], ren.seite.map((c, k) => k ? c : c * s / 1), 0.028, "holz", 6);   // Deichsel
    }
    t.kasten(-0.52, 0.52, -2.5, -0.46, 0.43, 0.5, "holz");                                            // Boden
    t.kasten(-0.52, 0.52, -2.53, -2.45, 0.43, 1.33, "farbe");                                         // Rückwand
    t.quader([[-0.52, -0.52, 0.5], [0.52, -0.52, 0.5], [0.52, -0.44, 0.5], [-0.52, -0.44, 0.5],
              [-0.52, -0.34, 1.2], [0.52, -0.34, 1.2], [0.52, -0.27, 1.2], [-0.52, -0.27, 1.2]], "farbe");   // Spritzwand
    t.kasten(-0.5, 0.5, -1.72, -1.24, 0.5, 0.8, "holz"); t.kasten(-0.5, 0.5, -1.82, -1.7, 0.5, 1.12, "holz");   // Sitzbank mit Lehne
    // Weihnachtsmann an den Zügeln (Hände gehen leicht mit)
    const zug = Math.sin(4 * PI * p) * 0.02 * (1 - r), hand = [[0.13, -1.02, 1.2 + zug], [-0.13, -1.02, 1.2 - zug]];
    t.mensch({ y: -1.46, sitz: 0.9, neig: 5, beine: [{ ziel: [0.13, -0.92, 0.56] }, { ziel: [-0.13, -0.92, 0.56] }],
               arme: [{ ziel: hand[0] }, { ziel: hand[1] }], ...NIKOLAUS });
    for (const [i, s] of [[0, 1], [1, -1]]) t.rohr(hand[i], [s * ren.zuegel[0], ren.zuegel[1], ren.zuegel[2]], 0.011, "dunkel", 3);   // Zügel
    // Ladung: Sack und Geschenke
    t.kugel([-0.06, -2.1, 1.02], [0.4, 0.3, 0.52], "jute", 5, 10); t.rohr([-0.06, -2.1, 1.48], [-0.06, -2.1, 1.66], 0.07, "jute", 6, 0.12);
    t.rohr([-0.06, -2.1, 1.5], [-0.06, -2.1, 1.54], 0.085, "rot", 8);                                  // Kordel
    geschenk(t, 0.14, 0.46, -2.4, -2.08, 0.5, 1.32, "farbe2", "weiss");
    geschenk(t, 0.16, 0.42, -2.36, -2.12, 1.345, 1.56, "weiss", "rot");
    geschenk(t, -0.44, -0.16, -2.0, -1.84, 0.5, 1.22, "weiss", "farbe2");
  };
  /** Leib eines Pferdes oder Rentiers als eine weiche Haut: Kruppe, Bauch, Brust, Widerrist und Hals in einem Zug
   *  (S Maßstab, y0 Körpermitte, nick Kopfnicken) — vorher zwei Kugeln und ein Rohr mit sichtbaren Übergängen */
  const tierleib = (t, S, y0, nick, rolle = "fell") => {
    const Y = (y) => y0 + y * S, Z = (z) => z * S, n2 = nick * 0.5;
    t.schlauch([[[0, Y(-0.9), Z(1.4) + n2], 0.12 * S, 0.16 * S], [[0, Y(-0.8), Z(1.36) + n2], 0.25 * S, 0.3 * S], [[0, Y(-0.55), Z(1.33) + n2], 0.31 * S, 0.36 * S],
                [[0, Y(-0.1), Z(1.29) + n2], 0.335 * S, 0.385 * S], [[0, Y(0.3), Z(1.3) + n2], 0.325 * S, 0.385 * S], [[0, Y(0.55), Z(1.36) + n2], 0.3 * S, 0.37 * S],
                [[0, Y(0.72), Z(1.5) + n2], 0.22 * S, 0.31 * S], [[0, Y(0.86), Z(1.72) + nick], 0.15 * S, 0.22 * S], [[0, Y(0.99), Z(1.95) + nick], 0.11 * S, 0.15 * S]], rolle, 14);
  };
  /** Bein eines Pferdes oder Rentiers: ein Schlauch von der Schulter/Hüfte über das Gelenk bis zum Huf */
  const tierbein = (t, oben, knie, huf, S, rolle = "fell") => {
    const zw = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
    t.schlauch([[oben, 0.11 * S], [zw(oben, knie, 0.45), 0.085 * S], [knie, 0.058 * S], [zw(knie, huf, 0.5), 0.046 * S], [huf, 0.048 * S]], rolle, 8);
  };
  M.reiter = (t, p, r = 0) => {   // Pferd ~ 2,4 m + Reiter; Schritt (Viertakt: hinten links, vorn links, hinten rechts, vorn rechts)
    const nick = Math.sin(4 * PI * p) * 0.03 * (1 - r);
    const kopfY = 1.18, kopfZ = 1.88 + nick;
    tierleib(t, 1, 0, nick);                                                                          // Rumpf und Hals als eine Haut
    t.schlauch([[[0, kopfY - 0.27, kopfZ + 0.06], 0.1, 0.12], [[0, kopfY - 0.1, kopfZ + 0.04], 0.115, 0.14], [[0, kopfY + 0.12, kopfZ - 0.02], 0.095, 0.11],
                [[0, kopfY + 0.27, kopfZ - 0.06], 0.075, 0.08]], "fell", 10);                         // Kopf
    t.kugel([0, kopfY + 0.29, kopfZ - 0.065], [0.082, 0.07, 0.08], "dunkel", 4, 8);                   // Maul
    for (const s of [1, -1]) t.kugel([s * 0.1, kopfY - 0.02, kopfZ + 0.06], [0.02, 0.03, 0.028], "dunkel", 3, 6);   // Augen
    for (const s of [1, -1]) t.rohr([s * 0.06, 1.02, 2.0 + nick], [s * 0.07, 1.0, 2.12 + nick], 0.03, "fell", 4, 0.01);   // Ohren
    t.rohr([0, 0.7, 1.75], [0, 0.98, 2.08 + nick], 0.06, "dunkel", 6);                                // Mähne
    const beine = [[0.17, 0.52, 0.25], [-0.17, 0.52, 0.75], [0.17, -0.55, 0.0], [-0.17, -0.55, 0.5]];
    for (const [x, y, off] of beine) {
      const q = (p + off) % 1, a = 22 * Math.cos(2 * PI * q) * (1 - r), k = 8 + 55 * g(q, 0.7, 0.1) * (1 - r), vorn = y > 0;
      const [knie, huf] = glied([x, y, 1.15], a, vorn ? k : -k * 0.6, [0.55, 0.58], 0, false);
      tierbein(t, [x, y, 1.26], knie, huf, 1);
      t.rohr([huf[0], huf[1], huf[2] + 0.03], [huf[0], huf[1] + 0.012, huf[2] - 0.04], 0.052, "dunkel", 8, 0.066);   // Huf
    }
    t.rohr([0, -0.8, 1.5], [0, -1.02, 0.95 + Math.sin(2 * PI * p) * 0.05 * (1 - r)], 0.07, "dunkel", 6, 0.03);   // Schweif
    t.kasten(-0.36, 0.36, -0.22, 0.2, 1.62, 1.72, "farbe");                                           // Satteldecke
    t.mensch({ sitz: 1.84 + nick * 1.5, neig: 4, beine: [{ ziel: [0.36, 0.12, 1.1] }, { ziel: [-0.36, 0.12, 1.1] }],
               arme: [{ ziel: [0.12, 0.55, 1.75] }, { ziel: [-0.12, 0.55, 1.75] }], kleid: "farbe2", hose: "dunkel", kopf: "helm", helm: "dunkel" });
    for (const s of [1, -1]) t.rohr([s * 0.12, 0.55, 1.75], [s * 0.1, kopfY + 0.15, kopfZ - 0.02], 0.01, "dunkel", 3);   // Zügel
  };
  M.ski = (t, p, r = 0) => {   // Skifahrer, wiegt sich und setzt die Stöcke abwechselnd
    const w = Math.sin(2 * PI * p) * (1 - r), sx = 0.06 * w;
    for (const s of [0.13, -0.13]) brett(t, s + sx, 0, 0, 0, 1.75, 0.09, "farbe2", 0.54);
    // 28.11.2026 — Ruhe (Halt, Pause, Liftfahrt): aufrechter, Knie nur leicht gebeugt, Stöcke ruhig neben dem Körper
    const bh = mix(42, 14, r), bk = mix(62, 20, r), ah = mix(25, 12, r);
    const m = t.mensch({ x: sx, boden: 0.03, neig: mix(28, 8, r), beine: [{ h: bh, k: bk, seit: -3 * w }, { h: bh, k: bk, seit: -3 * w }],
      arme: [{ h: ah + 25 * Math.max(0, w), e: mix(60, 35, r) }, { h: ah + 25 * Math.max(0, -w), e: mix(60, 35, r) }], kleid: "farbe", hose: "dunkel", kopf: "helm", helm: "weiss" });
    m.haende.forEach((h, i) => { const vor = (i ? -w : w) > 0 ? 0.45 : -0.15;
      t.rohr(h, [h[0] * 1.5, h[1] + vor, 0.02], 0.012, "grau", 5); t.rohr([h[0] * 1.45, h[1] + vor * 0.92, 0.1], [h[0] * 1.45, h[1] + vor * 0.92, 0.11], 0.05, "dunkel", 6); });
  };

  M.kajak = (t, p, r = 0) => {   // ~ 4,8 m mit Paddler; Doppelpaddel taucht abwechselnd links und rechts ein
    t.rumpf([{ a: 2.4, rx: 0.02, rz: 0.05, cz: 0.22 }, { a: 1.6, rx: 0.22, rz: 0.15, cz: 0.18 }, { a: 0, rx: 0.32, rz: 0.18, cz: 0.17 },
             { a: -1.6, rx: 0.22, rz: 0.15, cz: 0.18 }, { a: -2.4, rx: 0.02, rz: 0.05, cz: 0.22 }], 12, () => "farbe", "y", "farbe");
    t.kugel([0, -0.1, 0.33], [0.22, 0.42, 0.04], "dunkel", 3, 10);                                   // Süll
    const a = 2 * PI * p, c = [0, 0.3, 0.88];
    const d0 = norm([Math.cos(0.5 * Math.sin(a)), 0.45 * Math.cos(a), -0.55 * Math.sin(a)]);         // Schaft: kippt und schwingt
    const d = norm([mix(d0[0], 1, r), mix(d0[1], 0, r), mix(d0[2], 0, r)]);                           // Ruhe: quer, waagrecht
    const hL = [c[0] + d[0] * 0.32, c[1] + d[1] * 0.32, c[2] + d[2] * 0.32], hR = [c[0] - d[0] * 0.32, c[1] - d[1] * 0.32, c[2] - d[2] * 0.32];
    t.mensch({ y: -0.1, sitz: 0.36, neig: 8, beine: [{ ziel: [0.12, 0.75, 0.3] }, { ziel: [-0.12, 0.75, 0.3] }],
               arme: [{ ziel: hL }, { ziel: hR }], kleid: "farbe2", kopf: "kappe", helm: "farbe" });
    const e1 = [c[0] + d[0] * 1.05, c[1] + d[1] * 1.05, c[2] + d[2] * 1.05], e2 = [c[0] - d[0] * 1.05, c[1] - d[1] * 1.05, c[2] - d[2] * 1.05];
    t.rohr(e1, e2, 0.016, "grau", 5);
    for (const e of [e1, e2]) t.blatt(e, d, 0.4, 0.15, 0.02, "dunkel", [0, 1, 0]);
  };
  M.sup = (t, p, r = 0) => {   // Board ~ 3,3 m mit Paddler; Paddelzug vorn → hinten, dann über Wasser zurück
    const n = 18, um = Array.from({ length: n }, (_, i) => { const w = i / n * 2 * PI; return [Math.cos(w) * 0.42 * (Math.sin(w) > 0 ? 1 - 0.35 * Math.sin(w) ** 6 : 1), Math.sin(w) * 1.65]; });
    t.platte(um, 0, 0.13, "farbe");
    t.platte(um.map(([x, y]) => [x * 0.75, y * 0.4 - 0.1]), 0.13, 0.14, "dunkel");
    // Paddel an der rechten Seite (Marc 08.11.2026: „SUP paddelt durch seinen Körper durch“): oberer Griff VOR der Brust,
    // Blatt neben dem Board — der Schaft bleibt außerhalb von Rumpf und Hüfte. Zug unter Wasser vorn → hinten, zurück darüber.
    const a = 2 * PI * p, zug = Math.cos(a) * (1 - r), unter = Math.sin(a) > 0 && r < 0.5;   // Ruhe: Paddel senkrecht neben dem Board
    const blatt = [0.62, 0.45 + 0.6 * zug, unter ? -0.04 : 0.32];
    const oben = [0.12, 0.5 + 0.18 * zug, 1.52], schaft = norm(sub(blatt, oben));
    const unterH = [oben[0] + schaft[0] * 0.58, oben[1] + schaft[1] * 0.58, oben[2] + schaft[2] * 0.58];
    t.mensch({ boden: 0.14, neig: mix(8, 3, r) + 10 * Math.max(0, zug), beine: [{ h: 6, k: 12 }, { h: -4, k: 10 }],
               arme: [{ ziel: unterH }, { ziel: [oben[0] - 0.02, oben[1] - 0.03, oben[2] - 0.02] }], kleid: "farbe2", kopf: "kappe", helm: "weiss" });
    t.rohr(oben, blatt, 0.016, "grau", 5);
    t.blatt(blatt, [0, 0, 1], 0.42, 0.18, 0.02, "dunkel", [1, 0, 0]);
    t.rohr([oben[0] - 0.08, oben[1], oben[2]], [oben[0] + 0.08, oben[1], oben[2]], 0.018, "dunkel", 5);
  };
  M.hubschrauber = (t, p) => {   // ~ 12 m mit Rotor; Haupt- und Heckrotor drehen
    const a = 2 * PI * p;
    t.kugel([0, 0.6, 1.5], [1.1, 2.3, 1.15], "farbe", 7, 14);
    t.kugel([0, 2.05, 1.7], [0.92, 0.95, 0.85], "glas", 5, 12);
    t.rohr([0, -1.4, 1.85], [0, -6.2, 2.25], 0.4, "farbe", 10, 0.15);
    t.flosse(2.1, -5.5, -6.5, 0.12, 3.4, -6.2, -6.8, 0.06, "farbe2");
    t.kasten(-0.9, 0.9, -5.6, -5.3, 2.15, 2.25, "farbe2");
    for (let k = 0; k < 2; k++) { const w = a * 2 + k * PI / 2; t.blatt([0.18, -6.3, 2.6], [0, Math.cos(w), Math.sin(w)], 1.2, 0.12, 0.03, "dunkel", [0, 0, 0]); }
    t.rohr([0, 0.6, 2.6], [0, 0.6, 3.05], 0.12, "grau", 8);
    for (let k = 0; k < 4; k++) { const w = a + k * PI / 2, d = [Math.cos(w), Math.sin(w), 0]; t.blatt([d[0] * 3.1, 0.6 + d[1] * 3.1, 3.12], d, 6.0, 0.4, 0.06, "dunkel"); }
    t.kugel([0, 0.6, 3.12], [0.25, 0.25, 0.12], "grau", 3, 8);
    for (const sx of [1, -1]) {
      t.rohr([0.95 * sx, -1.3, 0.08], [0.95 * sx, 2.4, 0.08], 0.06, "grau", 6);
      t.rohr([0.95 * sx, 2.4, 0.08], [0.95 * sx, 2.75, 0.3], 0.06, "grau", 6);
      for (const y of [-0.6, 1.6]) t.rohr([0.95 * sx, y, 0.08], [0.6 * sx, y, 0.75], 0.045, "grau", 5);
    }
  };
  M.drohne = (t, p) => {   // Quadrokopter ~ 0,35 × 0,42 m (Klapparme, Kamera-Gimbal vorn); vier Rotoren drehen paarweise gegenläufig
    // Marc, 10.11.2026: „wir brauchen noch eine Drohne als 3D-Modell“. Gebaut wie eine Reisedrohne, keine Marke nachgebaut.
    const a = 2 * PI * p;
    t.kugel([0, 0.0, 0.0], [0.075, 0.15, 0.045], "farbe", 5, 12);                                   // Rumpf
    t.kugel([0, -0.02, 0.03], [0.06, 0.11, 0.03], "farbe2", 3, 10);                                 // Deckel oben
    t.kugel([0, 0.13, 0.0], [0.05, 0.035, 0.03], "dunkel", 3, 8);                                   // Nase / Sensoren
    for (const sx of [1, -1]) t.kugel([0.025 * sx, 0.155, 0.006], [0.01, 0.006, 0.008], "glas", 2, 6);   // Hindernissensoren
    t.kugel([0, 0.115, -0.048], [0.026, 0.026, 0.026], "grau", 3, 8);                               // Gimbal
    t.kugel([0, 0.14, -0.05], [0.016, 0.006, 0.016], "glas", 3, 8);                                 // Objektiv
    t.kasten(-0.03, 0.03, -0.15, -0.13, -0.01, 0.01, "dunkel");                                    // Akku-Ende
    const motoren = [[0.16, 0.12], [-0.16, 0.12], [0.18, -0.12], [-0.18, -0.12]];
    motoren.forEach(([x, y], k) => {
      const vorn = y > 0, wurzel = [0.05 * Math.sign(x), vorn ? 0.07 : -0.07, vorn ? 0.0 : -0.012];
      const z = vorn ? 0.012 : -0.004;                                                              // hintere Arme tiefer (wie beim Klappen)
      t.rohr(wurzel, [x, y, z], 0.011, vorn ? "farbe2" : "farbe", 6, 0.009);                         // Arm, vordere in Zweitfarbe
      t.rohr([x, y, z - 0.018], [x, y, z + 0.022], 0.017, "grau", 8);                               // Motor
      t.rohr([x, y, z - 0.018], [x, y, z - 0.055], 0.005, "dunkel", 4);                             // Landefuß
      t.kugel([x, y, z - 0.004], [0.006, 0.006, 0.006], vorn ? "licht" : "rot", 2, 5);               // Lichter: vorn weiß, hinten rot
      const dreh = (k === 0 || k === 3 ? 1 : -1) * a * 3 + k;                                       // paarweise gegenläufig
      for (let b = 0; b < 2; b++) {
        const w = dreh + b * PI, d = [Math.cos(w), Math.sin(w), 0];
        t.blatt([x + d[0] * 0.062, y + d[1] * 0.062, z + 0.027], d, 0.12, 0.018, 0.003, "dunkel");
      }
      t.kugel([x, y, z + 0.027], [0.009, 0.009, 0.005], "grau", 2, 6);                              // Nabe
    });
  };
  M.hubschrauber = (t, p) => {   // ~ 12 m mit Rotor; Haupt- und Heckrotor drehen
    const a = 2 * PI * p;
    t.kugel([0, 0.6, 1.5], [1.1, 2.3, 1.15], "farbe", 7, 14);
    t.kugel([0, 2.05, 1.7], [0.92, 0.95, 0.85], "glas", 5, 12);
    t.rohr([0, -1.4, 1.85], [0, -6.2, 2.25], 0.4, "farbe", 10, 0.15);
    t.flosse(2.1, -5.5, -6.5, 0.12, 3.4, -6.2, -6.8, 0.06, "farbe2");
    t.kasten(-0.9, 0.9, -5.6, -5.3, 2.15, 2.25, "farbe2");
    for (let k = 0; k < 2; k++) { const w = a * 2 + k * PI / 2; t.blatt([0.18, -6.3, 2.6], [0, Math.cos(w), Math.sin(w)], 1.2, 0.12, 0.03, "dunkel", [0, 0, 0]); }
    t.rohr([0, 0.6, 2.6], [0, 0.6, 3.05], 0.12, "grau", 8);
    for (let k = 0; k < 4; k++) { const w = a + k * PI / 2, d = [Math.cos(w), Math.sin(w), 0]; t.blatt([d[0] * 3.1, 0.6 + d[1] * 3.1, 3.12], d, 6.0, 0.4, 0.06, "dunkel"); }
    t.kugel([0, 0.6, 3.12], [0.25, 0.25, 0.12], "grau", 3, 8);
    for (const sx of [1, -1]) {
      t.rohr([0.95 * sx, -1.3, 0.08], [0.95 * sx, 2.4, 0.08], 0.06, "grau", 6);
      t.rohr([0.95 * sx, 2.4, 0.08], [0.95 * sx, 2.75, 0.3], 0.06, "grau", 6);
      for (const y of [-0.6, 1.6]) t.rohr([0.95 * sx, y, 0.08], [0.6 * sx, y, 0.75], 0.045, "grau", 5);
    }
  };
  // ── Weitere Drohnen-Formen (10.11.2026, Marc: „such mal einfach verschiedene Drohnen-Modelle und dann baue das an“) ──
  // Bauformen, keine Marken nachgebaut: Mini mit Schutzkäfig (Handflächen-/Selfie-Drohne), FPV mit Ringen um die Rotoren
  // (Cinewhoop), FPV-Racer (X-Rahmen, offene Propeller), 360°-Drohne (je eine Linse oben und unten), Profi-Kameradrohne
  // (Arme schräg nach oben, große Kamera unten). Rotoren drehen paarweise gegenläufig wie bei der Reisedrohne.
  /** Ring in der xy-Ebene aus kurzen Rohren (Schutzbügel) */
  const ringXY = (t, c, r, dicke, rolle, n = 16) => {
    const P = Array.from({ length: n }, (_, i) => [c[0] + Math.cos(i / n * 2 * PI) * r, c[1] + Math.sin(i / n * 2 * PI) * r, c[2]]);
    for (let i = 0; i < n; i++) t.rohr(P[i], P[(i + 1) % n], dicke, rolle, 5);
  };
  /** Hohle Hülse um die senkrechte Achse durch c (Rotor-Ring): Innen-/Außenradius, Höhe h */
  const huelse = (t, c, ri, ra, h, rolle, n = 20) => {
    const z0 = c[2] - h / 2, z1 = c[2] + h / 2;
    const pt = (i, r, z) => { const w = i / n * 2 * PI; return [c[0] + Math.cos(w) * r, c[1] + Math.sin(w) * r, z]; };
    for (let i = 0; i < n; i++) {
      const j = i + 1, wm = (i + 0.5) / n * 2 * PI, aus = [c[0] + Math.cos(wm) * ra * 3, c[1] + Math.sin(wm) * ra * 3, c[2]];
      t.viereck(pt(i, ra, z0), pt(j, ra, z0), pt(j, ra, z1), pt(i, ra, z1), rolle, c);                            // außen
      t.viereck(pt(i, ri, z0), pt(j, ri, z0), pt(j, ri, z1), pt(i, ri, z1), rolle, aus);                          // innen
      t.viereck(pt(i, ri, z1), pt(j, ri, z1), pt(j, ra, z1), pt(i, ra, z1), rolle, [c[0], c[1], z0 - h]);          // Rand oben
      t.viereck(pt(i, ri, z0), pt(j, ri, z0), pt(j, ra, z0), pt(i, ra, z0), rolle, [c[0], c[1], z1 + h]);          // Rand unten
    }
  };
  /** Rotor mit n Blättern um (x, y, z), Radius r; `dreh` Bogenmaß */
  const rotor = (t, x, y, z, r, n, dreh, rolle = "dunkel") => {
    for (let b = 0; b < n; b++) {
      const w = dreh + b * 2 * PI / n, d = [Math.cos(w), Math.sin(w), 0];
      t.blatt([x + d[0] * r * 0.5, y + d[1] * r * 0.5, z], d, r * 0.96, r * 0.17, r * 0.03, rolle);
    }
    t.kugel([x, y, z + r * 0.02], [r * 0.13, r * 0.13, r * 0.07], "grau", 2, 6);
  };
  /** Drehwinkel des Rotors k (0…3) in Phase p — diagonal gegenüberliegende drehen gleich, Nachbarn gegenläufig */
  const rotorDreh = (p, k) => (k === 0 || k === 3 ? 1 : -1) * 2 * PI * p * 3 + k;
  M.drohne_mini = (t, p) => {   // Handflächen-Drohne ~ 0,15 × 0,16 m, Rotoren rundum im Schutzkäfig, Kamera vorn
    t.kugel([0, 0, 0], [0.034, 0.05, 0.02], "farbe", 4, 12);                                          // Rumpf
    t.kugel([0, -0.006, 0.014], [0.028, 0.038, 0.009], "farbe2", 3, 10);                              // Deckel
    t.kugel([0, 0.048, -0.003], [0.017, 0.012, 0.016], "dunkel", 3, 8);                               // Kamerakopf
    t.kugel([0, 0.058, -0.003], [0.009, 0.004, 0.009], "glas", 3, 8);                                 // Objektiv
    const Q = [[0.055, 0.052], [-0.055, 0.052], [0.055, -0.052], [-0.055, -0.052]];
    Q.forEach(([x, y], k) => {
      t.rohr([0.02 * Math.sign(x), 0.025 * Math.sign(y), 0], [x, y, 0.002], 0.006, "farbe", 6);       // Arm
      t.rohr([x, y, -0.006], [x, y, 0.008], 0.009, "grau", 8);                                      // Motor
      rotor(t, x, y, 0.011, 0.036, 2, rotorDreh(p, k));
      ringXY(t, [x, y, 0.016], 0.042, 0.0035, "farbe");                                             // Käfig oben
      ringXY(t, [x, y, -0.008], 0.042, 0.0035, "farbe");                                            // Käfig unten
      for (let s = 0; s < 4; s++) {                                                                  // Gitter oben + Streben
        const w = s * PI / 4 + PI / 8, d = [Math.cos(w) * 0.042, Math.sin(w) * 0.042];
        t.rohr([x - d[0], y - d[1], 0.017], [x + d[0], y + d[1], 0.017], 0.0018, "farbe", 4);
        t.rohr([x + d[0], y + d[1], -0.008], [x + d[0], y + d[1], 0.016], 0.0025, "farbe", 4);
      }
    });
  };
  M.drohne_fpv = (t, p) => {   // FPV mit Ringen um die Rotoren (Cinewhoop) ~ 0,18 × 0,2 m; gedrungen, Kamera vorn, Antennen hinten
    const D = [[0.064, 0.058], [-0.064, 0.058], [0.064, -0.058], [-0.064, -0.058]];
    // 12.11.2026 (Marc: „warum hat die Drohne eine schwarze Platte drunter!? weg damit“) — statt der Bodenplatte schmale Arme
    D.forEach(([x, y], k) => {
      t.rohr([0.018 * Math.sign(x), 0.03 * Math.sign(y), -0.006], [x, y, -0.006], 0.005, "grau", 6);   // Arm zum Motor
      huelse(t, [x, y, -0.002], 0.039, 0.045, 0.03, "farbe");                                         // Ring
      t.rohr([x, y, -0.016], [x, y, 0.0], 0.011, "grau", 8);                                          // Motor
      rotor(t, x, y, 0.003, 0.037, 3, rotorDreh(p, k));
    });
    t.kugel([0, 0, 0.012], [0.04, 0.07, 0.028], "farbe2", 4, 12);                                     // Rumpf
    t.kasten(-0.026, 0.026, -0.065, -0.01, 0.03, 0.05, "dunkel");                                     // Akku oben
    t.kugel([0, 0.07, 0.01], [0.022, 0.016, 0.02], "dunkel", 3, 8);                                   // Kamera
    t.kugel([0, 0.085, 0.01], [0.012, 0.004, 0.012], "glas", 3, 8);
    for (const sx of [1, -1]) t.rohr([0.012 * sx, -0.06, 0.04], [0.032 * sx, -0.095, 0.072], 0.0025, "grau", 4);   // Antennen
  };
  M.drohne_race = (t, p) => {   // FPV-Racer ~ 0,25 × 0,22 m: X-Rahmen aus Carbon, offene Dreiblatt-Propeller, Akku + Actioncam oben
    const R = [[0.095, 0.085], [-0.095, 0.085], [0.095, -0.085], [-0.095, -0.085]];
    R.forEach(([x, y], k) => {
      const l = Math.hypot(x, y), d = [x / l, y / l, 0];
      t.blatt([x / 2, y / 2, 0.003], d, l + 0.02, 0.02, 0.005, "dunkel");                              // Arm
      t.rohr([x, y, 0.005], [x, y, 0.026], 0.012, "grau", 8);                                         // Motor
      rotor(t, x, y, 0.03, 0.064, 3, rotorDreh(p, k), "farbe2");                                      // Propeller in Zweitfarbe
    });
    t.kasten(-0.03, 0.03, -0.06, 0.06, 0.0, 0.006, "dunkel");                                         // Unterplatte
    t.kasten(-0.03, 0.03, -0.055, 0.05, 0.032, 0.036, "dunkel");                                      // Oberplatte
    for (const [x, y] of [[0.026, 0.045], [-0.026, 0.045], [0.026, -0.05], [-0.026, -0.05]]) t.rohr([x, y, 0.006], [x, y, 0.032], 0.003, "grau", 5);
    t.kasten(-0.018, 0.018, -0.045, 0.03, 0.036, 0.066, "farbe");                                     // Akku
    t.kasten(-0.02, 0.02, -0.012, -0.004, 0.035, 0.068, "farbe2");                                    // Gurt
    t.kasten(-0.02, 0.02, 0.03, 0.058, 0.04, 0.074, "dunkel");                                        // Actioncam
    t.kugel([0, 0.06, 0.057], [0.01, 0.004, 0.01], "glas", 3, 8);
    t.kugel([0, 0.066, 0.018], [0.012, 0.01, 0.011], "dunkel", 3, 8);                                 // FPV-Kamera vorn
    t.kugel([0, 0.075, 0.018], [0.007, 0.003, 0.007], "glas", 3, 6);
    t.rohr([0, -0.055, 0.034], [0, -0.09, 0.07], 0.003, "grau", 4);                                   // Antenne
  };
  M.drohne_360 = (t, p) => {   // 360°-Drohne ~ 0,31 × 0,38 m: je eine Linse oben und unten (die Drohne verschwindet beim Zusammensetzen)
    t.kugel([0, 0, 0], [0.06, 0.09, 0.04], "farbe", 5, 12);                                           // Rumpf
    t.kugel([0, -0.01, 0.02], [0.05, 0.07, 0.022], "farbe2", 3, 10);                                  // Deckel
    t.rohr([0, 0, 0.035], [0, 0, 0.06], 0.026, "dunkel", 12);                                         // Linse oben: Fassung
    t.kugel([0, 0, 0.062], [0.022, 0.022, 0.018], "glas", 4, 10);                                     //               Glas
    t.rohr([0, 0, -0.035], [0, 0, -0.06], 0.026, "dunkel", 12);                                       // Linse unten
    t.kugel([0, 0, -0.062], [0.022, 0.022, 0.018], "glas", 4, 10);
    const A = [[0.15, 0.17], [-0.15, 0.17], [0.15, -0.17], [-0.15, -0.17]];
    A.forEach(([x, y], k) => {
      t.rohr([0.045 * Math.sign(x), 0.05 * Math.sign(y), 0], [x, y, 0], 0.01, "farbe", 6, 0.008);    // Arm
      t.rohr([x, y, -0.014], [x, y, 0.016], 0.016, "grau", 8);                                        // Motor
      t.kugel([x, y, 0.0], [0.006, 0.006, 0.006], y > 0 ? "licht" : "rot", 2, 5);
      rotor(t, x, y, 0.02, 0.07, 2, rotorDreh(p, k));
    });
  };
  M.drohne_profi = (t, p) => {   // Profi-Kameradrohne ~ 0,6 × 0,5 m: Arme schräg nach oben (Flugstellung), große Kamera am Gimbal unten
    t.kugel([0, 0, 0], [0.09, 0.17, 0.05], "farbe", 5, 14);                                           // Rumpf
    t.kugel([0, 0.02, 0.03], [0.07, 0.12, 0.025], "farbe2", 3, 12);                                   // Deckel
    t.kugel([0, 0.16, 0.0], [0.05, 0.03, 0.03], "dunkel", 3, 8);                                      // Nase / Sensoren
    t.rohr([0, 0.07, -0.04], [0, 0.07, -0.075], 0.012, "grau", 6);                                    // Gimbal-Aufhängung
    t.kasten(-0.045, 0.045, 0.03, 0.12, -0.14, -0.075, "dunkel");                                     // Kamera
    t.rohr([0, 0.12, -0.108], [0, 0.155, -0.108], 0.026, "dunkel", 12);                               // Objektiv
    t.kugel([0, 0.158, -0.108], [0.02, 0.004, 0.02], "glas", 3, 10);
    for (const sx of [1, -1]) {
      for (const sy of [1, -1]) {
        const k = (sx > 0 ? 0 : 1) + (sy > 0 ? 0 : 2), x = 0.3 * sx, y = 0.2 * sy, z = 0.1;
        t.rohr([0.06 * sx, 0.07 * sy, 0.0], [x, y, z], 0.016, "farbe", 8, 0.012);                   // Arm (Rohr, schräg hoch)
        t.rohr([x, y, z - 0.02], [x, y, z + 0.02], 0.024, "grau", 10);                               // Motor
        t.kugel([x, y, z - 0.024], [0.008, 0.008, 0.008], sy > 0 ? "licht" : "rot", 2, 5);
        rotor(t, x, y, z + 0.026, 0.15, 2, rotorDreh(p, k));
      }
      t.rohr([0.08 * sx, 0.06, -0.02], [0.13 * sx, 0.06, -0.16], 0.008, "grau", 6);                  // Landebeine
      t.rohr([0.08 * sx, -0.08, -0.02], [0.13 * sx, -0.08, -0.16], 0.008, "grau", 6);
      t.rohr([0.13 * sx, 0.12, -0.16], [0.13 * sx, -0.14, -0.16], 0.009, "grau", 6);                 // Kufe
    }
  };
  M.gleitschirm = (t, p, r = 0) => {   // Schirm ~ 11 m Spannweite, Pilot im Gurtzeug, Beine baumeln
    const N = 14, R = 6.2, H = 7.0, sp = 62;
    const pt = (i, y, d) => { const a = (-sp + i / N * 2 * sp) * PI / 180; return [Math.sin(a) * (R + d), y, H - R + Math.cos(a) * (R + d)]; };
    for (let i = 0; i < N; i++) {
      const v0 = 1.3, h0 = -1.3, d = 0.25, rolle = i % 2 ? "farbe2" : "farbe";
      t.quader([pt(i, v0, 0), pt(i, h0, 0.05), pt(i + 1, h0, 0.05), pt(i + 1, v0, 0), pt(i, v0, d), pt(i, h0, d * 0.4), pt(i + 1, h0, d * 0.4), pt(i + 1, v0, d)], rolle);
    }
    for (const i of [0, 3, 7, 11, 14]) for (const y of [0.7, -0.7]) { const q = pt(i, y, 0); t.rohr([Math.sign(q[0]) * 0.25, 0, 1.3], q, 0.012, "dunkel", 4); }
    const sw = 8 * Math.sin(2 * PI * p) * (1 - r);
    t.mensch({ sitz: 0.9, neig: -12, beine: [{ h: 70 + sw, k: 55 }, { h: 70 - sw, k: 55 }],
               arme: [{ ziel: [0.3, 0.05, 1.45] }, { ziel: [-0.3, 0.05, 1.45] }], kleid: "farbe", kopf: "helm", helm: "farbe2" });
    t.kasten(-0.3, 0.3, -0.4, 0.12, 0.7, 1.0, "dunkel");                                              // Gurtzeug
    t.kasten(-0.25, 0.25, -0.5, -0.38, 0.75, 1.35, "dunkel");                                         // Rückenteil
  };
  M.heissluftballon = (t, p) => {   // Hülle ~ 17 m, Korb mit Brenner; Flamme flackert
    const prof = [[4.5, 1.2], [6.0, 2.4], [9.0, 5.0], [12.5, 7.6], [16.0, 8.5], [19.5, 7.8], [22.5, 5.6], [24.6, 2.8], [25.5, 0.3]];
    t.rumpf(prof.map(([z, r]) => ({ a: z, rx: r, rz: r })), 16, (w) => ["farbe", "weiss", "farbe2", "weiss"][Math.floor(w / (2 * PI) * 16) % 4], "z", "farbe");
    t.kasten(-0.75, 0.75, -0.75, 0.75, 0, 1.15, "holz");
    t.kasten(-0.78, 0.78, -0.78, 0.78, 1.1, 1.2, "dunkel");                                          // Korbrand
    t.kasten(-0.3, 0.3, -0.3, 0.3, 2.4, 2.9, "grau");
    const fl = 0.6 + 0.4 * Math.abs(Math.sin(2 * PI * p * 2)) * (0.7 + 0.3 * Math.sin(2 * PI * p * 5));
    t.kugel([0, 0, 3.2 + fl * 0.4], [0.22 * fl, 0.22 * fl, 0.55 * fl], "flamme", 3, 6);
    for (const sx of [1, -1]) for (const sy of [1, -1]) {
      t.rohr([0.7 * sx, 0.7 * sy, 1.15], [0.28 * sx, 0.28 * sy, 2.6], 0.03, "dunkel", 4);
      t.rohr([0.28 * sx, 0.28 * sy, 2.6], [1.0 * sx, 1.0 * sy, 4.6], 0.03, "dunkel", 4);
    }
    for (const sx of [0.35, -0.35]) t.mensch({ x: sx, y: 0.1, s: 1, sitz: 1.5, neig: 0, beine: [{ h: 0, k: 0 }, { h: 0, k: 0 }], arme: [{ h: 10, e: 30 }, { h: 10, e: 30 }], kleid: sx > 0 ? "farbe2" : "farbe", kopf: "haar" });
  };

  M.zug = (t) => {   // Hochgeschwindigkeitszug, ein Wagen ~ 26 m
    t.rumpf([
      { a: 13.2, rx: 0.15, rz: 0.15, cz: 1.2 }, { a: 12.6, rx: 0.9, rz: 0.7, cz: 1.3 }, { a: 11.2, rx: 1.35, rz: 1.35, cz: 1.75 },
      ...Array.from({ length: 19 }, (_, k) => ({ a: 9.0 - k, rx: 1.48, rz: 1.75, cz: 2.15 })),
      // 20.12.2026 (Marc: „alle Modelle … schick“) — auch hinten ein Führerstand statt einer glatten Schnittfläche
      { a: -11.2, rx: 1.35, rz: 1.35, cz: 1.75 }, { a: -12.6, rx: 0.9, rz: 0.7, cz: 1.3 }, { a: -13.2, rx: 0.15, rz: 0.15, cz: 1.2 },
    ], 20, (w, a) => {
      const z = Math.sin(w);
      if (Math.abs(a) > 10.6 && Math.abs(a) < 12.4 && z > 0.25 && z < 0.8) return "glas";
      if (a < 8.8 && a > -8.8 && z > 0.1 && z < 0.45 && Math.round(a + 30) % 3 !== 0) return "glas";
      if (z > -0.35 && z < -0.15) return "farbe";
      if (z > -0.5 && z <= -0.35) return "farbe2";
      if (z < -0.75) return "grau";
      return "weiss";
    }, "y", "weiss");
    for (const sx of [1, -1]) { t.kugel([0.5 * sx, 12.72, 1.02], [0.16, 0.1, 0.09], "licht", 3, 6); t.kugel([0.5 * sx, -12.72, 1.02], [0.16, 0.1, 0.09], "rot", 3, 6); }   // Stirn- und Schlusslicht
    for (const y of [8.5, -8.5]) { t.kasten(-1.2, 1.2, y - 1.4, y + 1.4, 0.1, 0.55, "dunkel"); for (const sx of [1, -1]) for (const dy of [-0.9, 0.9]) t.rad(1.05 * sx, y + dy, 0.4, 0.38, 0.12, "dunkel"); }
    t.rohr([0, 2, 3.85], [0, 0.5, 4.6], 0.04, "dunkel", 5); t.rohr([0, 0.5, 4.6], [0, -1, 4.6], 0.03, "dunkel", 5);   // Stromabnehmer
  };

  const rumpfBoot = (t, L, B, H, oben, unten, wl) => t.rumpf([
    { a: L / 2, rx: 0.02, rz: H * 0.35, cz: H * 0.75 }, { a: L * 0.38, rx: B * 0.32, rz: H * 0.5, cz: H * 0.6 },
    { a: L * 0.15, rx: B * 0.5, rz: H * 0.55, cz: H * 0.5 }, { a: -L * 0.42, rx: B * 0.48, rz: H * 0.5, cz: H * 0.55 }, { a: -L / 2, rx: B * 0.42, rz: H * 0.4, cz: H * 0.65 },
  ], 16, (w) => Math.sin(w) < (wl == null ? -0.2 : wl) ? unten : oben, "y", "weiss");
  M.boot = (t) => {   // Motorboot ~ 8 m
    rumpfBoot(t, 8, 2.6, 1.3, "weiss", "farbe");
    t.kasten(-0.95, 0.95, -1.2, 1.2, 1.25, 1.75, "weiss");
    t.quader([[-0.95, 1.2, 1.75], [0.95, 1.2, 1.75], [0.95, 1.6, 1.75], [-0.95, 1.6, 1.75], [-0.9, 1.2, 2.25], [0.9, 1.2, 2.25], [0.9, 1.3, 2.25], [-0.9, 1.3, 2.25]], "glas");
    t.kasten(-0.95, 0.95, -1.2, 1.2, 1.75, 2.3, "weiss"); t.kasten(-1.0, 1.0, -1.3, 1.35, 2.3, 2.38, "farbe2");
    // 20.12.2026 (Marc: „alle Modelle … schick“): Seitenfenster, Reling am Bug, Außenborder mit Schaft, Badeplattform, Mast
    for (const sx of [1, -1]) {
      t.kasten(sx * 0.94, sx * 0.962, -0.95, 0.95, 1.82, 2.2, "glas");
      const R = [[sx * 0.2, 3.7, 1.75], [sx * 0.85, 2.6, 1.72], [sx * 1.12, 1.3, 1.7]];
      for (let i = 0; i + 1 < R.length; i++) t.rohr(R[i], R[i + 1], 0.022, "grau", 5);
      for (const q of R) t.rohr(q, [q[0], q[1], q[2] - 0.42], 0.018, "grau", 4);
    }
    t.rohr([-0.2, 3.7, 1.75], [0.2, 3.7, 1.75], 0.022, "grau", 5);
    t.kasten(-0.9, 0.9, -1.22, -1.19, 1.82, 2.2, "glas");                                             // Kajüte hinten
    t.kasten(-1.0, 1.0, -4.3, -3.95, 0.62, 0.7, "holz");                                              // Badeplattform
    t.kasten(-0.26, 0.26, -4.4, -3.9, 1.0, 1.62, "dunkel"); t.kasten(-0.2, 0.2, -4.36, -3.94, 1.62, 1.7, "farbe2");   // Außenborder: Haube
    t.kasten(-0.09, 0.09, -4.3, -4.06, 0.15, 1.0, "grau");                                            // Schaft
    t.rohr([0, -0.9, 2.38], [0, -0.9, 3.0], 0.025, "grau", 5); t.kasten(-0.28, 0.28, -0.98, -0.82, 2.95, 3.02, "weiss");   // Mast mit Radar
  };
  M.segelboot = (t) => {   // Segelyacht: Rumpf 10 m, Mast 13 m
    rumpfBoot(t, 10, 3.2, 1.4, "weiss", "farbe2");
    t.kasten(-1.0, 1.0, -2.2, 1.2, 1.35, 1.9, "weiss");
    // 20.12.2026: Kajütfenster, Reling, Steuerrad
    for (const sx of [1, -1]) {
      for (const y of [-1.6, -0.6, 0.4]) t.kasten(sx * 0.99, sx * 1.012, y - 0.3, y + 0.3, 1.55, 1.78, "glas");
      const R = [[sx * 0.15, 4.6, 1.95], [sx * 1.0, 3.0, 1.9], [sx * 1.5, 0.5, 1.85], [sx * 1.45, -3.0, 1.85], [sx * 1.2, -4.6, 1.9]];
      for (let i = 0; i + 1 < R.length; i++) t.rohr(R[i], R[i + 1], 0.02, "grau", 4);
      for (const q of R) t.rohr(q, [q[0], q[1], q[2] - 0.5], 0.016, "grau", 4);
    }
    t.rohr([0, -3.3, 1.4], [0, -3.3, 1.95], 0.03, "grau", 5);
    for (let i = 0; i < 8; i++) { const w0 = i / 8 * 2 * PI, w1 = (i + 1) / 8 * 2 * PI; t.rohr([Math.cos(w0) * 0.3, -3.34, 2.0 + Math.sin(w0) * 0.3], [Math.cos(w1) * 0.3, -3.34, 2.0 + Math.sin(w1) * 0.3], 0.02, "dunkel", 4); }
    t.rohr([0, 1.0, 1.4], [0, 1.0, 14.5], 0.09, "grau", 6);                                        // Mast
    t.rohr([0, 1.0, 2.6], [0, -3.8, 2.6], 0.07, "grau", 6);                                        // Baum
    t.quader([[-0.04, 0.85, 2.7], [-0.04, -3.7, 2.7], [-0.04, 0.8, 14.0], [-0.04, 0.85, 14.0], [0.04, 0.85, 2.7], [0.04, -3.7, 2.7], [0.04, 0.8, 14.0], [0.04, 0.85, 14.0]], "segel");   // Großsegel
    t.quader([[-0.03, 1.2, 1.8], [-0.03, 4.8, 1.6], [-0.03, 1.25, 12.8], [-0.03, 1.2, 12.8], [0.03, 1.2, 1.8], [0.03, 4.8, 1.6], [0.03, 1.25, 12.8], [0.03, 1.2, 12.8]], "farbe");     // Vorsegel
  };
  M.faehre = (t) => {   // Autofähre ~ 60 m
    const bug = (z0, z1, r, ein = 0) => t.platte([[-7 + ein, -30], [7 - ein, -30], [7 - ein, 20], [4 - ein, 27], [0, 30 - ein], [-4 + ein, 27], [-7 + ein, 20]], z0, z1, r);
    bug(0, 3.5, "farbe"); bug(3.5, 6, "weiss");
    t.kasten(-6.5, 6.5, -26, 16, 6, 9, "weiss");
    for (let k = 0; k < 12; k++) { const y0 = -25 + k * 3.4; t.kasten(-6.5, 6.5, y0, y0 + 2.4, 9, 10.4, "glas"); t.kasten(-6.5, 6.5, y0 + 2.4, y0 + 3.4, 9, 10.4, "weiss"); }
    t.kasten(-6.5, 6.5, -26, -25, 9, 10.4, "weiss"); t.kasten(-6.5, 6.5, 15.8, 16, 9, 10.4, "weiss");
    t.kasten(-6.5, 6.5, -26, 16, 10.4, 11.4, "weiss");
    t.kasten(-5, 5, 6, 14, 11.4, 14.0, "weiss"); t.kasten(-5.02, 5.02, 13.0, 14.0, 12.2, 13.6, "glas");   // Brücke
    t.kasten(-1.8, 1.8, -16, -11, 11.4, 17, "farbe2"); t.kasten(-1.8, 1.8, -16, -11, 17, 17.8, "dunkel");   // Schornstein
    // 20.12.2026: Rettungsboote, Mast mit Radar, Reling am Oberdeck, Bullaugen im Rumpf
    for (const sx of [1, -1]) {
      for (const y of [-8, -2]) { t.kugel([sx * 6.9, y, 11.2], [0.8, 2.2, 0.7], "farbe2", 4, 8); t.rohr([sx * 6.2, y, 11.4], [sx * 6.9, y, 12.3], 0.08, "grau", 4); }
      t.rohr([sx * 6.45, -25.5, 12.3], [sx * 6.45, 5.5, 12.3], 0.07, "grau", 4);
      for (let y = -25; y < 6; y += 5) t.rohr([sx * 6.45, y, 11.4], [sx * 6.45, y, 12.3], 0.06, "grau", 4);
      for (let y = -22; y < 18; y += 4) t.kasten(sx * 6.98, sx * 7.03, y, y + 1.2, 4.3, 5.1, "glas");
    }
    t.rohr([0, 10, 14], [0, 10, 18.5], 0.18, "grau", 6); t.kasten(-1.6, 1.6, 9.8, 10.2, 17.2, 17.5, "weiss");
  };

  // ── Normieren + Zwischenspeicher ──────────────────────────────────────────
  const _cache = {};
  // Normierung je Art einmal aus Phase 0 — sonst würde das Modell mit jeder Haltung anders groß/versetzt
  const _norm = {};
  // ── Bauformen ab 28.12.2026 ──
  // ── 28.12.2026 (Nutzer: „verschiedene Motorräder … Sport / Touring / Cross“; Marc: „generell von allen Fahrzeugen ganz
  // verschiedene machen“) — Bauformen je Verkehrsart. Alle Maße in Metern, Räder/Beine/Paddel bewegen sich wie bei den anderen.
  const lin = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  /** Offenes Rad (Motorrad, Roller): Reifen als Wulst, Felge, Speichen beidseitig sichtbar, Bremsscheibe */
  const wulstrad = (t, y, r, d, dreh, o = {}) => {
    const n = 20, x = o.x || 0, z = r, ri = r - d, P = Array.from({ length: n }, (_, i) => [x, y + Math.cos(i / n * 2 * PI) * ri, z + Math.sin(i / n * 2 * PI) * ri]);
    for (let i = 0; i < n; i++) t.rohr(P[i], P[(i + 1) % n], d, "reifen", 8);
    const rf = ri - d * 0.9, Q = P.map((p) => [x, y + (p[1] - y) * rf / ri, z + (p[2] - z) * rf / ri]);
    for (let i = 0; i < n; i++) t.rohr(Q[i], Q[(i + 1) % n], d * 0.32, o.felge || "grau", 5);
    const s = o.speichen || 5;
    for (let k = 0; k < s; k++) { const w = dreh + k / s * 2 * PI; t.rohr([x, y, z], [x, y + Math.cos(w) * rf, z + Math.sin(w) * rf], s > 8 ? 0.006 : 0.016, o.felge || "grau", s > 8 ? 3 : 5); }
    t.rohr([x - d * 1.1, y, z], [x + d * 1.1, y, z], 0.035, "dunkel", 8);
    if (o.scheibe !== false) for (const q of [-1, 1]) t.rohr([x + q * d * 0.9, y, z], [x + q * (d * 0.9 + 0.006), y, z], r * 0.4, "grau", 14);
  };
  /** Schutzblech: Bogen über dem Rad von Winkel a bis b (Grad, 90 = oben) */
  const schutzblech = (t, y, r, breite, a, b, rolle, x = 0) => {
    const n = 7, R1 = r + 0.025, R2 = r + 0.045;
    for (let i = 0; i < n; i++) {
      const w0 = (a + (b - a) * i / n) * PI / 180, w1 = (a + (b - a) * (i + 1) / n) * PI / 180, q = (s, w, R) => [x + s * breite / 2, y + Math.cos(w) * R, r + Math.sin(w) * R];
      t.quader([q(-1, w0, R1), q(1, w0, R1), q(1, w1, R1), q(-1, w1, R1), q(-1, w0, R2), q(1, w0, R2), q(1, w1, R2), q(-1, w1, R2)], rolle);
    }
  };
  /** Gemeinsames Motorrad-Fahrwerk: Räder, Gabel, Schwinge, Rahmen, Motor mit Kühlrippen, Lenker, Lichter */
  const moto = (t, p, o) => {
    const dr = -p * 2 * PI, [yv, rv, dv] = o.vorn, [yh, rh, dh] = o.hinten, [ly, lz, lb] = o.lenker, [gy, gz] = o.gabel;
    wulstrad(t, yv, rv, dv, dr, { speichen: o.speichen, felge: o.felge }); wulstrad(t, yh, rh, dh, dr, { speichen: o.speichen, felge: o.felge });
    for (const s of [1, -1]) {
      const x = s * (dv + 0.035);
      t.rohr([x, yv, rv], lin([x, yv, rv], [x, gy, gz], 0.55), 0.03, o.gabelRolle || "grau", 8); t.rohr(lin([x, yv, rv], [x, gy, gz], 0.5), [x, gy, gz], 0.022, "gold", 8);
      t.rohr([s * (dh + 0.04), yh, rh], [s * 0.1, -0.12, 0.42], 0.026, o.rahmen || "dunkel", 6);                       // Schwinge
      t.rohr([s * 0.09, gy - 0.02, gz - 0.06], [s * 0.12, -0.14, 0.5], 0.024, o.rahmen || "dunkel", 6);                 // Rahmen
      t.schlauch([[[s * 0.05, gy, gz], 0.014], [[s * lb * 0.55, ly + 0.02, lz], 0.014], [[s * lb, ly - 0.05, lz - 0.01], 0.014]], "dunkel", 6);
      t.rohr([s * (lb - 0.11), ly - 0.03, lz], [s * (lb + 0.01), ly - 0.05, lz - 0.01], 0.021, "dunkel", 8);             // Griff
      if (o.spiegel) { t.rohr([s * lb * 0.75, ly, lz], [s * (lb * 0.95), ly + 0.02, lz + 0.14], 0.007, "dunkel", 4); t.kugel([s * (lb * 0.98), ly + 0.02, lz + 0.16], [0.06, 0.015, 0.036], "dunkel", 4, 8); }
      t.rohr([s * 0.1, o.raste[0], o.raste[1]], [s * 0.24, o.raste[0], o.raste[1]], 0.014, "dunkel", 5);                // Fußraste
    }
    t.rohr([-0.09, gy, gz], [0.09, gy, gz], 0.03, "dunkel", 6);
    t.kasten(-0.13, 0.13, -0.16, 0.3, 0.26, 0.48, "dunkel");                                                          // Kurbelgehäuse
    for (const [y0, k] of (o.zyl || [[0.14, 22], [0.0, -12]])) { const w = k * PI / 180;                                // Zylinder mit Rippen
      for (let i = 0; i < 6; i++) { const h = 0.48 + i * 0.034; t.rohr([-0.0, y0 + Math.sin(w) * i * 0.034, h], [0.0, y0 + Math.sin(w) * (i + 0.55) * 0.034, h + 0.019], i % 2 ? 0.085 : 0.1, i % 2 ? "dunkel" : "grau", 10); } }
    for (const s of [1, -1]) t.rohr([s * 0.13, 0.06, 0.37], [s * 0.155, 0.06, 0.37], 0.085, "grau", 12);                  // Motordeckel
  };
  const fahrer = (t, o) => t.mensch({ y: o.y, sitz: o.sitz, neig: o.neig, beine: [1, -1].map((s) => ({ ziel: [s * (o.fx || 0.2), o.fuss[0], o.fuss[1] + 0.06] })),
    arme: [1, -1].map((s) => ({ ziel: [s * o.hand[0], o.hand[1], o.hand[2]], knick: [s * 0.9, -0.3, -0.7] })), kleid: o.kleid || "dunkel", hose: o.hose || "dunkel", schuhe: "dunkel", kopf: "helm", helm: o.helm || "farbe2", handschuh: "dunkel", rucksack: o.rucksack });
  const visier = (t, m) => t.kugel([m.kopf[0], m.kopf[1] + 0.065, m.kopf[2] + 0.015], [0.092, 0.075, 0.05], "glas", 4, 10);
  M.motorrad = (t, p) => {   // Tourer ~ 2,3 m: Verkleidung mit Scheibe, zwei Koffer, Topcase
    moto(t, p, { vorn: [0.8, 0.32, 0.062], hinten: [-0.78, 0.32, 0.085], gabel: [0.5, 0.96], lenker: [0.4, 1.06, 0.38], raste: [0.0, 0.34], spiegel: true });
    schutzblech(t, 0.8, 0.32, 0.16, 30, 165, "farbe"); schutzblech(t, -0.78, 0.32, 0.2, 50, 180, "dunkel");
    t.schlauch([[[0, 0.52, 0.8], 0.1, 0.09], [[0, 0.34, 0.86], 0.18, 0.13], [[0, 0.1, 0.84], 0.17, 0.12], [[0, -0.14, 0.76], 0.11, 0.07]], "farbe", 14);   // Tank
    t.schlauch([[[0, 0.82, 0.9], 0.07, 0.07], [[0, 0.72, 0.92], 0.2, 0.17], [[0, 0.55, 0.92], 0.27, 0.2], [[0, 0.42, 0.88], 0.22, 0.17]], "farbe", 14);    // Verkleidung
    for (const s of [1, -1]) { t.quader([[s * 0.14, 0.12, 0.4], [s * 0.19, 0.12, 0.4], [s * 0.19, 0.56, 0.46], [s * 0.14, 0.56, 0.46], [s * 0.17, 0.2, 0.82], [s * 0.21, 0.2, 0.82], [s * 0.24, 0.62, 0.86], [s * 0.19, 0.62, 0.86]], "farbe");
      t.kugel([s * 0.09, 0.82, 0.94], [0.06, 0.04, 0.045], "licht", 5, 10); t.kugel([s * 0.23, 0.68, 0.98], [0.03, 0.03, 0.02], "flamme", 3, 6); }
    t.quader([[-0.2, 0.74, 1.04], [0.2, 0.74, 1.04], [0.2, 0.71, 1.02], [-0.2, 0.71, 1.02], [-0.15, 0.52, 1.36], [0.15, 0.52, 1.36], [0.15, 0.5, 1.35], [-0.15, 0.5, 1.35]], "glas");
    t.schlauch([[[0, -0.06, 0.8], 0.11, 0.05], [[0, -0.3, 0.81], 0.17, 0.06], [[0, -0.52, 0.86], 0.15, 0.055], [[0, -0.8, 0.88], 0.13, 0.05]], "dunkel", 12);   // Sitzbank
    t.schlauch([[[0, -0.5, 0.76], 0.12, 0.07], [[0, -0.8, 0.8], 0.11, 0.06], [[0, -0.98, 0.83], 0.06, 0.04]], "farbe", 12);
    for (const s of [1, -1]) { t.schlauch([[[s * 0.31, -0.46, 0.6], 0.07, 0.13], [[s * 0.33, -0.54, 0.6], 0.115, 0.19], [[s * 0.33, -0.94, 0.62], 0.115, 0.19], [[s * 0.31, -1.03, 0.62], 0.08, 0.14]], "farbe2", 12);   // Koffer
      t.rohr([s * 0.17, 0.1, 0.32], [s * 0.2, -0.95, 0.36], 0.048, "grau", 10); }
    t.schlauch([[[0, -0.86, 1.04], 0.17, 0.1], [[0, -0.92, 1.05], 0.22, 0.14], [[0, -1.16, 1.05], 0.22, 0.14], [[0, -1.22, 1.04], 0.16, 0.1]], "farbe2", 12);   // Topcase
    t.kasten(-0.1, 0.1, -1.03, -1.0, 0.82, 0.87, "rot"); t.kasten(-0.12, 0.12, -1.09, -1.075, 0.58, 0.7, "weiss");
    visier(t, fahrer(t, { y: -0.24, sitz: 0.95, neig: 10, fuss: [0.0, 0.34], hand: [0.35, 0.36, 1.08], fx: 0.21 }));
  };
  M.motorrad_sport = (t, p) => {   // Supersportler ~ 2,05 m: Vollverkleidung, Stummellenker, hoher Höcker, Fahrer liegt auf dem Tank
    moto(t, p, { vorn: [0.72, 0.3, 0.062], hinten: [-0.68, 0.31, 0.095], gabel: [0.44, 0.86], lenker: [0.42, 0.87, 0.29], raste: [-0.3, 0.42], felge: "farbe2" });
    schutzblech(t, 0.72, 0.3, 0.15, 60, 165, "farbe");
    t.schlauch([[[0, 0.92, 0.76], 0.03, 0.03], [[0, 0.82, 0.8], 0.13, 0.09], [[0, 0.62, 0.86], 0.2, 0.14], [[0, 0.44, 0.86], 0.19, 0.13]], "farbe", 14);
    t.schlauch([[[0, 0.42, 0.84], 0.11, 0.08], [[0, 0.24, 0.88], 0.18, 0.12], [[0, 0.0, 0.83], 0.14, 0.09], [[0, -0.12, 0.77], 0.09, 0.05]], "farbe", 14);
    for (const s of [1, -1]) {
      t.quader([[s * 0.1, -0.12, 0.24], [s * 0.16, -0.12, 0.24], [s * 0.17, 0.4, 0.28], [s * 0.1, 0.4, 0.28], [s * 0.15, 0.05, 0.72], [s * 0.19, 0.05, 0.72], [s * 0.22, 0.66, 0.8], [s * 0.15, 0.66, 0.8]], "farbe");
      t.quader([[s * 0.162, 0.0, 0.34], [s * 0.176, 0.0, 0.34], [s * 0.19, 0.4, 0.42], [s * 0.17, 0.4, 0.42], [s * 0.17, 0.05, 0.43], [s * 0.186, 0.05, 0.43], [s * 0.202, 0.45, 0.52], [s * 0.18, 0.45, 0.52]], "farbe2");
      t.quader([[s * 0.03, 0.885, 0.755], [s * 0.1, 0.835, 0.77], [s * 0.1, 0.82, 0.77], [s * 0.03, 0.86, 0.755], [s * 0.03, 0.885, 0.79], [s * 0.11, 0.825, 0.82], [s * 0.11, 0.81, 0.82], [s * 0.03, 0.86, 0.79]], "licht");
    }
    t.quader([[-0.13, 0.74, 0.92], [0.13, 0.74, 0.92], [0.13, 0.7, 0.92], [-0.13, 0.7, 0.92], [-0.1, 0.5, 1.09], [0.1, 0.5, 1.09], [0.1, 0.48, 1.07], [-0.1, 0.48, 1.07]], "glas");
    t.schlauch([[[0, -0.1, 0.79], 0.1, 0.04], [[0, -0.3, 0.83], 0.13, 0.045], [[0, -0.46, 0.9], 0.1, 0.04]], "dunkel", 10);
    t.schlauch([[[0, -0.36, 0.8], 0.1, 0.05], [[0, -0.56, 0.93], 0.11, 0.07], [[0, -0.78, 1.0], 0.07, 0.045], [[0, -0.92, 1.03], 0.02, 0.015]], "farbe", 12);
    t.kasten(-0.05, 0.05, -0.92, -0.86, 0.965, 0.99, "rot"); t.rohr([0.1, -0.1, 0.34], [0.17, -0.45, 0.42], 0.03, "grau", 8); t.rohr([0.17, -0.42, 0.41], [0.2, -0.76, 0.56], 0.055, "dunkel", 10, 0.045);
    visier(t, fahrer(t, { y: -0.3, sitz: 0.93, neig: 50, fuss: [-0.3, 0.42], hand: [0.27, 0.38, 0.89], fx: 0.18, kleid: "farbe2" }));
  };
  M.motorrad_enduro = (t, p) => {   // Reise-Enduro ~ 2,3 m: hoch, Schnabel, Windschild, Alukoffer, Sturzbügel, Speichenräder
    moto(t, p, { vorn: [0.84, 0.36, 0.056], hinten: [-0.76, 0.34, 0.08], gabel: [0.5, 1.08], lenker: [0.42, 1.2, 0.43], raste: [-0.06, 0.42], speichen: 14, felge: "gold", spiegel: true });
    t.quader([[-0.06, 0.62, 0.9], [0.06, 0.62, 0.9], [0.04, 1.1, 0.84], [-0.04, 1.1, 0.84], [-0.09, 0.6, 0.97], [0.09, 0.6, 0.97], [0.05, 1.1, 0.87], [-0.05, 1.1, 0.87]], "farbe");   // Schnabel
    schutzblech(t, -0.76, 0.34, 0.18, 60, 170, "dunkel");
    t.schlauch([[[0, 0.62, 0.92], 0.1, 0.08], [[0, 0.44, 0.98], 0.21, 0.15], [[0, 0.16, 0.98], 0.19, 0.13], [[0, -0.1, 0.9], 0.11, 0.06]], "farbe", 14);
    t.schlauch([[[0, 0.72, 1.02], 0.09, 0.07], [[0, 0.62, 1.05], 0.14, 0.11], [[0, 0.5, 1.05], 0.12, 0.09]], "dunkel", 12);
    for (const s of [1, -1]) { t.kugel([s * 0.07, 0.72, 1.04], [0.055, 0.035, 0.05], "licht", 5, 10);
      t.schlauch([[[s * 0.12, 0.42, 0.88], 0.014], [[s * 0.27, 0.36, 0.72], 0.014], [[s * 0.27, 0.22, 0.44], 0.014], [[s * 0.12, 0.16, 0.3], 0.014]], "grau", 6);   // Sturzbügel
      t.kasten(s * 0.24, s * 0.5, -1.0, -0.52, 0.5, 0.9, "grau"); t.kasten(s * 0.235, s * 0.505, -1.005, -0.515, 0.9, 0.945, "dunkel"); t.kasten(s * 0.5, s * 0.507, -0.88, -0.64, 0.62, 0.78, "farbe2");
      t.kugel([s * 0.44, 0.42, 1.2], [0.07, 0.08, 0.06], "farbe2", 4, 8); }                                                                                     // Handprotektor
    t.quader([[-0.15, 0.68, 1.14], [0.15, 0.68, 1.14], [0.15, 0.66, 1.13], [-0.15, 0.66, 1.13], [-0.12, 0.52, 1.5], [0.12, 0.52, 1.5], [0.12, 0.5, 1.5], [-0.12, 0.5, 1.5]], "glas");
    t.schlauch([[[0, -0.02, 0.92], 0.1, 0.045], [[0, -0.28, 0.94], 0.16, 0.05], [[0, -0.6, 1.0], 0.14, 0.05], [[0, -0.78, 1.0], 0.11, 0.04]], "dunkel", 12);
    t.schlauch([[[-0.24, -0.86, 1.13], 0.09, 0.1], [[-0.2, -0.86, 1.13], 0.13, 0.13], [[0.2, -0.86, 1.13], 0.13, 0.13], [[0.24, -0.86, 1.13], 0.09, 0.1]], "farbe2", 12, [0, 1, 0]);   // Gepäckrolle quer
    t.kasten(-0.08, 0.08, -1.0, -0.97, 0.92, 0.97, "rot"); t.rohr([0.16, -0.2, 0.42], [0.2, -0.86, 0.72], 0.05, "grau", 10);
    visier(t, fahrer(t, { y: -0.24, sitz: 1.08, neig: 8, fuss: [-0.06, 0.42], hand: [0.4, 0.38, 1.21], fx: 0.21, kleid: "grau" }));
  };
  M.motorrad_cross = (t, p) => {   // Crosser ~ 2,15 m: schmal, langer Federweg, Stollenreifen, Fahrer steht in den Rasten
    moto(t, p, { vorn: [0.78, 0.36, 0.052], hinten: [-0.72, 0.34, 0.068], gabel: [0.44, 1.02], lenker: [0.36, 1.14, 0.41], raste: [-0.1, 0.46], speichen: 14, felge: "dunkel", zyl: [[0.1, 14]] });
    for (const [y, r, d] of [[0.78, 0.36, 0.052], [-0.72, 0.34, 0.068]]) for (let k = 0; k < 24; k++) { const w = -p * 2 * PI + k / 24 * 2 * PI, c = Math.cos(w), s = Math.sin(w);   // Stollen
      t.rohr([0, y + c * (r - 0.012), r + s * (r - 0.012)], [0, y + c * (r + 0.014), r + s * (r + 0.014)], d * 0.75, "reifen", 4); }
    t.quader([[-0.07, 0.42, 0.84], [0.07, 0.42, 0.84], [0.05, 1.12, 0.92], [-0.05, 1.12, 0.92], [-0.09, 0.42, 0.88], [0.09, 0.42, 0.88], [0.06, 1.12, 0.945], [-0.06, 1.12, 0.945]], "farbe");
    t.quader([[-0.11, 0.56, 0.92], [0.11, 0.56, 0.92], [0.11, 0.53, 0.92], [-0.11, 0.53, 0.92], [-0.12, 0.5, 1.16], [0.12, 0.5, 1.16], [0.12, 0.47, 1.16], [-0.12, 0.47, 1.16]], "weiss");   // Startnummer
    t.schlauch([[[0, 0.42, 0.88], 0.07, 0.07], [[0, 0.24, 0.94], 0.12, 0.09], [[0, 0.04, 0.93], 0.08, 0.05]], "farbe", 12);
    for (const s of [1, -1]) { t.quader([[s * 0.1, 0.1, 0.58], [s * 0.14, 0.1, 0.58], [s * 0.18, 0.46, 0.66], [s * 0.13, 0.46, 0.66], [s * 0.1, 0.1, 0.88], [s * 0.13, 0.1, 0.88], [s * 0.17, 0.5, 0.94], [s * 0.12, 0.5, 0.94]], "farbe2");
      t.quader([[s * 0.09, -0.62, 0.72], [s * 0.12, -0.62, 0.72], [s * 0.12, -0.22, 0.62], [s * 0.09, -0.22, 0.62], [s * 0.09, -0.7, 0.93], [s * 0.12, -0.7, 0.93], [s * 0.12, -0.2, 0.88], [s * 0.09, -0.2, 0.88]], "weiss"); }
    t.schlauch([[[0, 0.16, 0.98], 0.07, 0.035], [[0, -0.2, 0.95], 0.09, 0.04], [[0, -0.6, 0.97], 0.08, 0.035]], "dunkel", 10);
    t.quader([[-0.07, -0.55, 0.92], [0.07, -0.55, 0.92], [0.05, -1.0, 1.04], [-0.05, -1.0, 1.04], [-0.08, -0.55, 0.95], [0.08, -0.55, 0.95], [0.06, -1.0, 1.065], [-0.06, -1.0, 1.065]], "farbe");
    t.rohr([0.13, -0.1, 0.62], [0.15, -0.68, 0.8], 0.045, "grau", 10);
    const m = fahrer(t, { y: -0.26, sitz: 1.24, neig: 42, fuss: [-0.1, 0.46], hand: [0.38, 0.31, 1.16], fx: 0.19, kleid: "farbe", hose: "farbe2", helm: "weiss" });
    visier(t, m); t.quader([[-0.08, m.kopf[1] + 0.05, m.kopf[2] + 0.1], [0.08, m.kopf[1] + 0.05, m.kopf[2] + 0.1], [0.07, m.kopf[1] + 0.23, m.kopf[2] + 0.05], [-0.07, m.kopf[1] + 0.23, m.kopf[2] + 0.05], [-0.08, m.kopf[1] + 0.05, m.kopf[2] + 0.12], [0.08, m.kopf[1] + 0.05, m.kopf[2] + 0.12], [0.07, m.kopf[1] + 0.23, m.kopf[2] + 0.062], [-0.07, m.kopf[1] + 0.23, m.kopf[2] + 0.062]], "farbe");
  };
  M.motorrad_chopper = (t, p) => {   // Cruiser/Chopper ~ 2,5 m: lange flache Gabel, Hochlenker, tiefe Sitzmulde, Füße weit vorn
    moto(t, p, { vorn: [1.12, 0.34, 0.052], hinten: [-0.78, 0.32, 0.105], gabel: [0.44, 0.92], lenker: [0.18, 1.22, 0.4], raste: [0.52, 0.36], speichen: 18, zyl: [[0.2, 32], [-0.04, -28]] });
    schutzblech(t, 1.12, 0.34, 0.14, 55, 175, "farbe"); schutzblech(t, -0.78, 0.32, 0.25, 25, 185, "farbe");
    for (const s of [1, -1]) { t.rohr([s * 0.09, 0.42, 0.93], [s * 0.3, 0.26, 1.2], 0.014, "grau", 8); t.rohr([s * 0.17, 0.2, 0.42], [s * 0.19, -1.05, 0.28], 0.045, "grau", 10);
      t.schlauch([[[s * 0.13, 0.24, 0.62], 0.03], [[s * 0.19, 0.32, 0.5], 0.035], [[s * 0.18, 0.2, 0.42], 0.045]], "grau", 8);
      t.schlauch([[[s * 0.25, -0.5, 0.56], 0.05, 0.1], [[s * 0.27, -0.58, 0.55], 0.075, 0.15], [[s * 0.27, -0.92, 0.55], 0.075, 0.15], [[s * 0.25, -1.0, 0.55], 0.05, 0.1]], "dunkel", 12); }
    t.schlauch([[[0, 0.42, 0.86], 0.06, 0.05], [[0, 0.26, 0.87], 0.15, 0.12], [[0, 0.04, 0.8], 0.14, 0.1], [[0, -0.14, 0.7], 0.06, 0.04]], "farbe", 14);
    t.schlauch([[[0, -0.1, 0.66], 0.12, 0.04], [[0, -0.32, 0.63], 0.18, 0.05], [[0, -0.5, 0.7], 0.15, 0.06], [[0, -0.78, 0.76], 0.12, 0.045]], "dunkel", 12);
    t.rohr([0, 0.54, 0.86], [0, 0.68, 0.86], 0.075, "grau", 12); t.kugel([0, 0.68, 0.86], [0.07, 0.03, 0.07], "licht", 5, 12);
    t.schlauch([[[-0.13, -0.86, 0.72], 0.012], [[-0.13, -1.04, 1.1], 0.012], [[0.13, -1.04, 1.1], 0.012], [[0.13, -0.86, 0.72], 0.012]], "grau", 6);
    t.kugel([0, -1.12, 0.6], [0.06, 0.03, 0.04], "rot", 4, 8);
    fahrer(t, { y: -0.34, sitz: 0.8, neig: -6, fuss: [0.52, 0.38], hand: [0.38, 0.14, 1.23], fx: 0.25, kleid: "dunkel", hose: "farbe2", helm: "dunkel" });
  };
  M.motorrad_roller = (t, p) => {   // Motorroller ~ 1,8 m: Beinschild, freier Durchstieg, runde Heckhauben
    const dr = -p * 2 * PI;
    wulstrad(t, 0.62, 0.22, 0.055, dr); wulstrad(t, -0.56, 0.22, 0.06, dr);
    schutzblech(t, 0.62, 0.22, 0.16, 10, 175, "farbe");
    t.rohr([0.09, 0.62, 0.22], [0.02, 0.5, 0.62], 0.025, "grau", 8); t.rohr([0, 0.54, 0.45], [0, 0.4, 0.98], 0.045, "farbe", 10);
    t.quader([[-0.13, 0.46, 0.27], [0.13, 0.46, 0.27], [0.13, 0.41, 0.27], [-0.13, 0.41, 0.27], [-0.23, 0.47, 0.62], [0.23, 0.47, 0.62], [0.23, 0.42, 0.62], [-0.23, 0.42, 0.62]], "farbe");
    t.quader([[-0.23, 0.47, 0.62], [0.23, 0.47, 0.62], [0.23, 0.42, 0.62], [-0.23, 0.42, 0.62], [-0.15, 0.42, 0.9], [0.15, 0.42, 0.9], [0.15, 0.37, 0.9], [-0.15, 0.37, 0.9]], "farbe");
    t.kasten(-0.17, 0.17, -0.12, 0.45, 0.24, 0.3, "farbe2");                                                          // Trittbrett
    t.schlauch([[[0, -0.06, 0.42], 0.15, 0.12], [[0, -0.2, 0.5], 0.2, 0.2], [[0, -0.55, 0.5], 0.22, 0.2], [[0, -0.8, 0.5], 0.15, 0.14], [[0, -0.92, 0.5], 0.06, 0.06]], "farbe", 14);
    for (const s of [1, -1]) { t.kugel([s * 0.19, -0.5, 0.45], [0.09, 0.26, 0.17], "farbe", 6, 14); t.rohr([0, 0.38, 1.0], [s * 0.33, 0.32, 1.02], 0.016, "grau", 8); t.rohr([s * 0.24, 0.335, 1.015], [s * 0.36, 0.315, 1.02], 0.022, "dunkel", 8);
      t.rohr([s * 0.2, 0.34, 1.02], [s * 0.27, 0.34, 1.18], 0.006, "grau", 4); t.kugel([s * 0.27, 0.34, 1.2], [0.05, 0.012, 0.05], "grau", 4, 10); }
    t.kugel([0, 0.4, 1.0], [0.1, 0.1, 0.085], "farbe", 6, 12); t.kugel([0, 0.47, 1.0], [0.06, 0.045, 0.06], "licht", 5, 10);
    t.schlauch([[[0, -0.1, 0.75], 0.12, 0.05], [[0, -0.3, 0.77], 0.17, 0.06], [[0, -0.72, 0.78], 0.14, 0.055]], "dunkel", 12);
    t.kugel([0, -0.92, 0.55], [0.06, 0.03, 0.035], "rot", 4, 8); t.rohr([0.2, -0.45, 0.22], [0.2, -0.78, 0.26], 0.045, "grau", 10);
    t.mensch({ y: -0.24, sitz: 0.9, neig: 4, beine: [1, -1].map((s) => ({ ziel: [s * 0.11, 0.28, 0.37] })), arme: [1, -1].map((s) => ({ ziel: [s * 0.31, 0.31, 1.04] })), kleid: "farbe2", hose: "dunkel", kopf: "helm", helm: "weiss", handschuh: "dunkel" });
  };
  M.motorrad_gespann = (t, p) => {   // Klassisches Gespann ~ 2,2 m: Maschine mit Beiwagen rechts, Beifahrer mit Brille
    const x0 = t.pos.length;
    moto(t, p, { vorn: [0.76, 0.33, 0.055], hinten: [-0.7, 0.33, 0.065], gabel: [0.46, 0.9], lenker: [0.34, 1.02, 0.38], raste: [0.02, 0.32], speichen: 16, zyl: [] });
    schutzblech(t, 0.76, 0.33, 0.15, 20, 175, "farbe"); schutzblech(t, -0.7, 0.33, 0.17, 20, 185, "farbe");
    for (const s of [1, -1]) for (let i = 0; i < 5; i++) t.rohr([s * (0.13 + i * 0.03), 0.08, 0.42], [s * (0.147 + i * 0.03), 0.08, 0.42], i % 2 ? 0.07 : 0.09, "grau", 12);   // Boxermotor
    t.schlauch([[[0, 0.42, 0.8], 0.07, 0.06], [[0, 0.24, 0.82], 0.15, 0.12], [[0, -0.02, 0.76], 0.12, 0.08]], "farbe", 12);
    t.schlauch([[[0, -0.06, 0.8], 0.1, 0.04], [[0, -0.28, 0.83], 0.15, 0.05], [[0, -0.42, 0.82], 0.11, 0.04]], "dunkel", 10); t.kugel([0, 0.58, 0.88], [0.09, 0.08, 0.09], "farbe", 6, 12); t.kugel([0, 0.64, 0.88], [0.07, 0.04, 0.07], "licht", 5, 10);
    const bx = 0.86;                                                                                                   // Beiwagen
    wulstrad(t, -0.3, 0.3, 0.055, -p * 2 * PI, { x: bx + 0.42, speichen: 16, scheibe: false }); schutzblech(t, -0.3, 0.3, 0.15, 10, 170, "farbe", bx + 0.42);
    t.schlauch([[[bx, 1.0, 0.56], 0.03, 0.03], [[bx, 0.82, 0.54], 0.15, 0.13], [[bx, 0.45, 0.52], 0.25, 0.2], [[bx, 0.0, 0.52], 0.28, 0.23], [[bx, -0.4, 0.55], 0.26, 0.24], [[bx, -0.66, 0.6], 0.14, 0.15]], "farbe", 16);
    t.kugel([bx, -0.12, 0.73], [0.23, 0.36, 0.05], "dunkel", 4, 14); t.kasten(0.1, bx + 0.42, -0.32, -0.28, 0.28, 0.32, "grau"); t.kasten(0.1, bx, 0.3, 0.34, 0.3, 0.34, "grau");
    t.quader([[bx - 0.17, 0.3, 0.72], [bx + 0.17, 0.3, 0.72], [bx + 0.17, 0.28, 0.72], [bx - 0.17, 0.28, 0.72], [bx - 0.13, 0.16, 0.95], [bx + 0.13, 0.16, 0.95], [bx + 0.13, 0.14, 0.95], [bx - 0.13, 0.14, 0.95]], "glas");
    t.mensch({ x: bx, y: -0.24, sitz: 0.5, neig: 0, beine: [1, -1].map((s) => ({ ziel: [bx + s * 0.1, 0.5, 0.46] })), arme: [1, -1].map((s) => ({ ziel: [bx + s * 0.16, 0.14, 0.76] })), kleid: "farbe2", kopf: "helm", helm: "dunkel" });
    fahrer(t, { y: -0.24, sitz: 0.95, neig: 8, fuss: [0.02, 0.32], hand: [0.35, 0.3, 1.04], fx: 0.2, helm: "dunkel" });
    for (let i = x0; i < t.pos.length; i += 3) t.pos[i] -= 0.36;                                                          // Gespann um die Mitte
  };
  /** Teile einer Gruppe drehen und verschieben: dreh = Kurswinkel (Grad, + = nach links), roll = Schräglage nach rechts (Grad), nick = nach vorn */
  const gruppe = (t, o, fn) => {
    const w = new Teile(); const erg = fn(w);
    const a = (o.dreh || 0) * PI / 180, b = (o.roll || 0) * PI / 180, c = (o.nick || 0) * PI / 180;
    const D = (v) => { let [x, y, z] = v; [y, z] = [y * Math.cos(c) + z * Math.sin(c), -y * Math.sin(c) + z * Math.cos(c)];
      [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)]; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z]; };
    for (let i = 0; i < w.pos.length; i += 3) { const q = D([w.pos[i], w.pos[i + 1], w.pos[i + 2]]), n = D([w.nor[i], w.nor[i + 1], w.nor[i + 2]]);
      t.pos.push(q[0] + (o.x || 0), q[1] + (o.y || 0), q[2] + (o.z || 0)); t.nor.push(n[0], n[1], n[2]); t.rolle.push(w.rolle[i / 3]); }
    return erg;
  };
  const brille = (t, m, dreh = 0) => { const a = dreh * PI / 180; t.kugel([m.kopf[0] - Math.sin(a) * 0.062, m.kopf[1] + Math.cos(a) * 0.062, m.kopf[2] + 0.02], [0.09, 0.09, 0.038].map((v, i) => i < 2 ? v * 0.8 + 0.01 : v), "glas", 4, 10); };
  // ── Fahrräder ──
  /** Kurbel mit Pedalen (Tretlager y/z, Winkel th) → Fußziele [rechts, links] */
  const kurbel = (t, th, y, z, x = 0) => { const ziel = [];
    t.rohr([x - 0.05, y, z], [x + 0.05, y, z], 0.085, "grau", 12);
    for (const [s, w] of [[1, -th], [-1, -th + PI]]) { const pp = [x + 0.09 * s, y + Math.sin(w) * 0.17, z - Math.cos(w) * 0.17];
      t.rohr([x + 0.06 * s, y, z], pp, 0.012, "grau", 5); t.kasten(pp[0] - 0.045, pp[0] + 0.045, pp[1] - 0.04, pp[1] + 0.04, pp[2] - 0.012, pp[2] + 0.012, "dunkel"); ziel.push({ ziel: [pp[0] + 0.01 * s, pp[1], pp[2] + 0.06] }); }
    return ziel; };
  const tritt = (p, r) => { const th0 = p * 2 * PI; return [mix(th0, Math.round((th0 - PI / 2) / PI) * PI + PI / 2, r || 0), -th0 * 2.2]; };
  const tasche = (t, x, y, z, l, h, rolle) => { t.schlauch([[[x - 0.07, y, z], l * 0.45, h * 0.45], [[x - 0.05, y, z], l / 2, h / 2], [[x + 0.05, y, z], l / 2, h / 2], [[x + 0.07, y, z], l * 0.45, h * 0.45]], rolle, 10, [0, 1, 0]);
    t.kasten(x - 0.077, x + 0.077, y - l * 0.32, y + l * 0.32, z + h * 0.32, z + h * 0.5, "dunkel"); };
  M.rad_renn = (t, p, r = 0) => {   // Rennrad: Hochprofilfelgen, Rennlenker, tiefe Haltung
    const [th, dr] = tritt(p, r), R = 0.34;
    for (const y of [0.52, -0.5]) { t.laufrad(y, R, R, 0.016, dr); const n = 18, P = (i, q) => [0, y + Math.cos(i / n * 2 * PI) * q, R + Math.sin(i / n * 2 * PI) * q]; for (let i = 0; i < n; i++) t.rohr(P(i, R * 0.87), P(i + 1, R * 0.87), 0.024, "dunkel", 6); }
    const h = [0, -0.5, R], tr = [0, 0, 0.29], sa = [0, -0.16, 0.92], st = [0, 0.36, 0.9];
    for (const [a, b, d] of [[h, tr, 0.018], [tr, sa, 0.024], [[0, -0.12, 0.86], st, 0.022], [tr, [0, 0.37, 0.8], 0.032], [h, [0, -0.11, 0.7], 0.013]]) t.rohr(a, b, d, "farbe", 8);
    t.rohr([0, 0.36, 0.92], [0, 0.4, 0.76], 0.026, "farbe2", 8); t.rohr([0, 0.4, 0.76], [0, 0.52, R], 0.019, "farbe2", 8);
    t.schlauch([[[0, -0.28, 0.955], 0.065, 0.02], [[0, -0.18, 0.965], 0.045, 0.02], [[0, -0.02, 0.96], 0.015, 0.015]], "dunkel", 8);
    t.rohr([0, 0.36, 0.93], [0, 0.46, 0.95], 0.016, "dunkel", 6); t.rohr([-0.21, 0.46, 0.95], [0.21, 0.46, 0.95], 0.014, "dunkel", 6);
    for (const s of [1, -1]) { t.schlauch([[[s * 0.2, 0.46, 0.95], 0.016], [[s * 0.21, 0.54, 0.95], 0.017], [[s * 0.21, 0.59, 0.9], 0.016], [[s * 0.21, 0.56, 0.83], 0.016], [[s * 0.21, 0.46, 0.81], 0.016]], "dunkel", 6); t.rohr([s * 0.21, 0.55, 0.96], [s * 0.21, 0.59, 1.02], 0.018, "dunkel", 6, 0.012); }
    t.rohr([0, 0.12, 0.42], [0, 0.2, 0.6], 0.036, "weiss", 8);                                                             // Trinkflasche
    const m = t.mensch({ y: -0.2, sitz: 1.03, neig: 54, beine: kurbel(t, th, 0, 0.29), arme: [1, -1].map((s) => ({ ziel: [s * 0.21, 0.54, 1.0] })), kleid: "farbe", hose: "dunkel", schuhe: "weiss", kopf: "helm", helm: "weiss", aermel: false, handschuh: "dunkel" }); brille(t, m);
  };
  M.rad_ebike = (t, p, r = 0) => {   // E-Bike: tiefer Einstieg, Akku im Unterrohr, Mittelmotor, Gepäckträger mit Korb, aufrecht
    const [th, dr] = tritt(p, r), R = 0.34; t.laufrad(0.58, R, R, 0.03, dr); t.laufrad(-0.55, R, R, 0.03, dr);
    schutzblech(t, 0.58, R, 0.07, 40, 170, "dunkel"); schutzblech(t, -0.55, R, 0.07, 20, 160, "dunkel");
    const h = [0, -0.55, R], tr = [0, -0.02, 0.3], sa = [0, -0.2, 0.84], st = [0, 0.4, 0.84];
    t.schlauch([[[0, 0.42, 0.8], 0.035, 0.045], [[0, 0.3, 0.6], 0.045, 0.06], [[0, 0.12, 0.42], 0.045, 0.06], [[0, -0.02, 0.32], 0.04, 0.05]], "farbe", 10);
    t.schlauch([[[0, 0.35, 0.715], 0.034, 0.03], [[0, 0.17, 0.51], 0.034, 0.03]], "dunkel", 8);                              // Akku
    t.kugel([0, 0, 0.32], [0.07, 0.1, 0.09], "dunkel", 6, 12);                                                              // Motor
    t.rohr(tr, sa, 0.026, "farbe", 8); t.rohr(h, tr, 0.018, "farbe", 6); t.rohr(h, [0, -0.16, 0.7], 0.014, "farbe", 6); t.rohr([0, 0.36, 0.94], [0, 0.44, 0.76], 0.028, "farbe", 8);
    for (const s of [1, -1]) { t.rohr([s * 0.045, 0.45, 0.74], [s * 0.045, 0.58, R], 0.018, "grau", 6); t.schlauch([[[0, 0.35, 1.06], 0.014], [[s * 0.18, 0.36, 1.08], 0.014], [[s * 0.3, 0.24, 1.06], 0.016]], "dunkel", 6);
      t.rohr([s * 0.06, -0.55, R], [s * 0.07, -0.55, 0.74], 0.008, "dunkel", 4); }
    t.rohr([0, 0.36, 0.94], [0, 0.35, 1.06], 0.018, "grau", 6); t.kugel([0, 0.49, 0.86], [0.035, 0.03, 0.035], "licht", 4, 8);
    t.kasten(-0.08, 0.08, -0.82, -0.28, 0.735, 0.755, "dunkel"); t.kasten(-0.03, 0.03, -0.84, -0.82, 0.69, 0.73, "rot");
    t.quader([[-0.14, -0.78, 0.757], [0.14, -0.78, 0.757], [0.14, -0.42, 0.757], [-0.14, -0.42, 0.757], [-0.18, -0.84, 0.97], [0.18, -0.84, 0.97], [0.18, -0.38, 0.97], [-0.18, -0.38, 0.97]], "holz"); t.kugel([0, -0.61, 0.96], [0.15, 0.2, 0.09], "farbe2", 5, 10);
    t.kugel([0, -0.24, 0.92], [0.1, 0.14, 0.04], "dunkel", 4, 10);
    t.mensch({ y: -0.25, sitz: 1.0, neig: 12, beine: kurbel(t, th, -0.02, 0.3), arme: [1, -1].map((s) => ({ ziel: [s * 0.29, 0.25, 1.09] })), kleid: "farbe2", hose: "dunkel", kopf: "helm", helm: "weiss" });
  };
  M.rad_reise = (t, p, r = 0) => {   // Reiserad: vier Packtaschen, Lenkertasche, Zeltrolle
    const [th, dr] = tritt(p, r), R = 0.34; t.laufrad(0.58, R, R, 0.026, dr); t.laufrad(-0.55, R, R, 0.026, dr);
    schutzblech(t, 0.58, R, 0.06, 40, 170, "dunkel"); schutzblech(t, -0.55, R, 0.06, 20, 160, "dunkel");
    const h = [0, -0.55, R], tr = [0, 0, 0.3], sa = [0, -0.18, 0.88], st = [0, 0.4, 0.86];
    for (const [a, b, d] of [[h, tr, 0.016], [tr, sa, 0.022], [[0, -0.16, 0.82], st, 0.02], [tr, [0, 0.42, 0.78], 0.024], [h, [0, -0.15, 0.76], 0.013]]) t.rohr(a, b, d, "farbe", 8);
    t.rohr(st, [0, 0.58, R], 0.02, "farbe", 8); t.rohr([0, 0.39, 0.86], [0, 0.4, 1.0], 0.016, "grau", 6);
    for (const s of [1, -1]) { t.schlauch([[[0, 0.42, 1.0], 0.014], [[s * 0.2, 0.42, 1.01], 0.014], [[s * 0.28, 0.34, 1.0], 0.016]], "dunkel", 6); tasche(t, s * 0.14, 0.6, 0.38, 0.26, 0.3, "farbe2"); tasche(t, s * 0.17, -0.62, 0.5, 0.34, 0.38, "farbe2"); t.rohr([s * 0.06, -0.55, R], [s * 0.07, -0.55, 0.74], 0.008, "dunkel", 4); }
    t.kasten(-0.08, 0.08, -0.84, -0.3, 0.735, 0.755, "dunkel"); t.schlauch([[[0, -0.86, 0.84], 0.085], [[0, -0.84, 0.84], 0.1], [[0, -0.36, 0.84], 0.1], [[0, -0.34, 0.84], 0.085]], "farbe", 12); for (const y of [-0.72, -0.48]) t.rohr([0, y - 0.015, 0.84], [0, y + 0.015, 0.84], 0.106, "dunkel", 12);
    t.schlauch([[[-0.13, 0.52, 0.95], 0.06, 0.08], [[-0.1, 0.52, 0.95], 0.08, 0.1], [[0.1, 0.52, 0.95], 0.08, 0.1], [[0.13, 0.52, 0.95], 0.06, 0.08]], "farbe2", 10, [0, 1, 0]);
    t.kugel([0, -0.2, 0.94], [0.08, 0.14, 0.035], "dunkel", 4, 10); t.rohr([0, 0.14, 0.44], [0, 0.22, 0.6], 0.036, "weiss", 8);
    t.mensch({ y: -0.22, sitz: 1.02, neig: 28, beine: kurbel(t, th, 0, 0.3), arme: [1, -1].map((s) => ({ ziel: [s * 0.27, 0.35, 1.03] })), kleid: "farbe", hose: "dunkel", kopf: "helm", helm: "farbe2" });
  };
  M.rad_lasten = (t, p, r = 0) => {   // Lastenrad ~ 2,5 m: Kiste vorn, Kind darin
    const [th, dr] = tritt(p, r), R = 0.34; t.laufrad(-0.95, R, R, 0.028, dr); t.laufrad(1.2, 0.25, 0.25, 0.03, dr * 1.36);
    schutzblech(t, -0.95, R, 0.07, 20, 160, "dunkel"); schutzblech(t, 1.2, 0.25, 0.07, 30, 170, "dunkel");
    const tr = [0, -0.4, 0.3], sa = [0, -0.58, 0.86], h = [0, -0.95, R];
    for (const [a, b, d] of [[h, tr, 0.018], [tr, sa, 0.026], [h, [0, -0.55, 0.74], 0.014], [tr, [0, -0.02, 0.82], 0.028], [tr, [0, 0.0, 0.24], 0.03], [[0, 0, 0.24], [0, 0.88, 0.24], 0.032], [[0, 0.88, 0.24], [0, 1.02, 0.66], 0.028], [[0, 1.04, 0.62], [0, 1.2, 0.25], 0.022], [[0, 0.0, 0.24], [0, -0.03, 0.98], 0.024]]) t.rohr(a, b, d, "farbe", 8);
    const bx = (z) => 0.25 + (z - 0.29) * 0.14;                                                                             // Kiste: vier Wände + Boden
    for (const s of [1, -1]) t.quader([[s * bx(0.29), 0.06, 0.29], [s * (bx(0.29) + 0.02), 0.06, 0.29], [s * (bx(0.29) + 0.02), 0.82, 0.29], [s * bx(0.29), 0.82, 0.29], [s * bx(0.7), 0.02, 0.72], [s * (bx(0.7) + 0.02), 0.02, 0.72], [s * (bx(0.7) + 0.02), 0.94, 0.72], [s * bx(0.7), 0.94, 0.72]], "holz");
    t.quader([[-0.25, 0.82, 0.29], [0.25, 0.82, 0.29], [0.25, 0.8, 0.29], [-0.25, 0.8, 0.29], [-0.31, 0.95, 0.715], [0.31, 0.95, 0.715], [0.31, 0.93, 0.715], [-0.31, 0.93, 0.715]], "holz");
    t.quader([[-0.25, 0.08, 0.29], [0.25, 0.08, 0.29], [0.25, 0.06, 0.29], [-0.25, 0.06, 0.29], [-0.31, 0.04, 0.715], [0.31, 0.04, 0.715], [0.31, 0.02, 0.715], [-0.31, 0.02, 0.715]], "holz");
    t.kasten(-0.26, 0.26, 0.07, 0.81, 0.275, 0.3, "dunkel"); t.quader([[-0.17, 0.955, 0.5], [0.17, 0.955, 0.5], [0.17, 0.9, 0.5], [-0.17, 0.9, 0.5], [-0.17, 0.975, 0.63], [0.17, 0.975, 0.63], [0.17, 0.92, 0.63], [-0.17, 0.92, 0.63]], "farbe2");
    const k = new Teile(); k.mensch({ sitz: 0.5, neig: 0, beine: [1, -1].map((s) => ({ ziel: [s * 0.1, 0.6, 0.4] })), arme: [1, -1].map((s) => ({ ziel: [s * 0.3, 0.3, 0.85] })), kleid: "farbe2", kopf: "helm", helm: "farbe" });   // Kind (0,62-fach)
    for (let i = 0; i < k.pos.length; i += 3) { t.pos.push(k.pos[i] * 0.62, k.pos[i + 1] * 0.62 + 0.28, (k.pos[i + 2] - 0.5) * 0.62 + 0.46); t.nor.push(k.nor[i], k.nor[i + 1], k.nor[i + 2]); t.rolle.push(k.rolle[i / 3]); }
    for (const s of [1, -1]) t.schlauch([[[0, -0.04, 1.02], 0.014], [[s * 0.2, -0.06, 1.05], 0.014], [[s * 0.3, -0.16, 1.05], 0.016]], "dunkel", 6);
    t.kugel([0, -0.61, 0.92], [0.09, 0.14, 0.04], "dunkel", 4, 10); t.kasten(-0.08, 0.08, -1.2, -0.7, 0.735, 0.755, "dunkel"); t.kugel([0, 1.14, 0.56], [0.03, 0.03, 0.03], "licht", 4, 8);
    t.mensch({ y: -0.62, sitz: 1.0, neig: 10, beine: kurbel(t, th, -0.4, 0.3), arme: [1, -1].map((s) => ({ ziel: [s * 0.29, -0.15, 1.08] })), kleid: "farbe", hose: "dunkel", kopf: "helm", helm: "weiss" });
  };
  M.rad_liege = (t, p, r = 0) => {   // Liegedreirad ~ 1,9 m: zwei Räder vorn, Netzsitz, Tretlager vor den Rädern, Wimpel
    const [th, dr] = tritt(p, r), R = 0.25; t.laufrad(-0.62, 0.3, 0.3, 0.024, dr);
    for (const s of [1, -1]) { gruppe(t, { x: s * 0.38 }, (w) => w.laufrad(0.28, R, R, 0.024, dr * 1.2)); t.rohr([0, 0.2, 0.27], [s * 0.36, 0.28, R], 0.02, "farbe", 8);
      gruppe(t, { x: s * 0.38 }, (w) => schutzblech(w, 0.28, R, 0.07, 60, 175, "dunkel")); }
    t.schlauch([[[0, 0.66, 0.46], 0.03], [[0, 0.42, 0.35], 0.034], [[0, 0.1, 0.25], 0.034], [[0, -0.3, 0.3], 0.03], [[0, -0.62, 0.3], 0.02]], "farbe", 10);
    t.quader([[-0.17, -0.14, 0.31], [0.17, -0.14, 0.31], [0.17, 0.18, 0.36], [-0.17, 0.18, 0.36], [-0.17, -0.14, 0.34], [0.17, -0.14, 0.34], [0.17, 0.18, 0.39], [-0.17, 0.18, 0.39]], "dunkel");
    t.quader([[-0.17, -0.16, 0.32], [0.17, -0.16, 0.32], [0.17, -0.13, 0.34], [-0.17, -0.13, 0.34], [-0.17, -0.58, 0.78], [0.17, -0.58, 0.78], [0.17, -0.55, 0.8], [-0.17, -0.55, 0.8]], "dunkel");
    t.kugel([0, -0.6, 0.86], [0.12, 0.04, 0.06], "farbe2", 4, 8); t.rohr([0, -0.62, 0.3], [0, -0.58, 0.76], 0.014, "farbe", 6);
    t.rohr([0.14, -0.66, 0.3], [0.14, -0.78, 1.5], 0.006, "grau", 4); t.quader([[0.135, -0.78, 1.5], [0.145, -0.78, 1.5], [0.145, -1.04, 1.4], [0.135, -1.04, 1.4], [0.135, -0.77, 1.3], [0.145, -0.77, 1.3], [0.145, -1.04, 1.39], [0.135, -1.04, 1.39]], "farbe2");
    for (const s of [1, -1]) t.schlauch([[[s * 0.2, 0.18, 0.27], 0.012], [[s * 0.28, 0.1, 0.4], 0.013], [[s * 0.28, 0.08, 0.56], 0.017]], "dunkel", 6);
    t.mensch({ y: -0.08, sitz: 0.45, neig: -42,
      beine: kurbel(t, th, 0.64, 0.48).map((b) => ({ ziel: [b.ziel[0], b.ziel[1] - 0.075, b.ziel[2] - 0.12], knick: [0, 0.1, 1], hoch: true })),   // Knie nach oben, Sohle von hinten gegen das Pedal
      arme: [1, -1].map((s) => ({ ziel: [s * 0.28, 0.08, 0.52], knick: [s * 0.8, -0.6, -0.5] })), kleid: "farbe2", hose: "dunkel", schuhe: "weiss", kopf: "helm", helm: "weiss" });
  };
  M.rad_tandem = (t, p, r = 0) => {   // Tandem ~ 2,5 m
    const [th, dr] = tritt(p, r), R = 0.34; t.laufrad(0.92, R, R, 0.024, dr); t.laufrad(-0.92, R, R, 0.024, dr);
    const hv = [0, 0.36, 0.3], hh = [0, -0.4, 0.3], st = [0, 0.76, 0.86], sv = [0, 0.2, 0.88], sh = [0, -0.56, 0.88], ha = [0, -0.92, R];
    for (const [a, b, d] of [[hv, hh, 0.022], [hh, ha, 0.016], [hv, sv, 0.022], [hh, sh, 0.022], [[0, 0.22, 0.82], st, 0.022], [[0, -0.54, 0.82], [0, 0.22, 0.82], 0.02], [hv, st, 0.026], [ha, sh, 0.013], [hh, [0, 0.21, 0.82], 0.016], [st, [0, 0.92, R], 0.022], [[0, 0.75, 0.86], [0, 0.74, 0.98], 0.016], [[0, 0.21, 0.88], [0, 0.0, 0.98], 0.014]]) t.rohr(a, b, d, "farbe", 8);
    for (const [y, n] of [[0.74, 0.7], [0.0, -0.04]]) { t.rohr([-0.26, y, 0.98], [0.26, y, 0.98], 0.015, "dunkel", 6); }
    for (const [y, helm, kl] of [[0.18, "farbe2", "farbe"], [-0.58, "farbe", "farbe2"]]) { t.kugel([0, y, 0.94], [0.08, 0.14, 0.035], "dunkel", 4, 10);
      t.mensch({ y: y - 0.02, sitz: 1.02, neig: 30, beine: kurbel(t, th, y + 0.18, 0.3), arme: [1, -1].map((s) => ({ ziel: [s * 0.24, y + 0.55, 1.0] })), kleid: kl, hose: "dunkel", kopf: "helm", helm }); }
  };
  M.rollstuhl_handbike = (t, p, r = 0) => {   // Handbike: liegend, drei Räder, Kurbel vor der Brust
    const dr = -p * 2 * PI * 2, kw = mix(p * 2 * PI, PI, r);
    for (const s of [1, -1]) gruppe(t, { x: s * 0.33, roll: -s * 9 }, (w) => w.laufrad(-0.45, 0.3, 0.3, 0.02, dr));
    t.laufrad(0.95, 0.25, 0.25, 0.02, dr * 1.2); t.rohr([-0.3, -0.45, 0.3], [0.3, -0.45, 0.3], 0.022, "farbe", 8);
    t.schlauch([[[0, -0.55, 0.26], 0.03], [[0, 0.1, 0.19], 0.035], [[0, 0.55, 0.3], 0.032], [[0, 0.72, 0.6], 0.03]], "farbe", 10);
    for (const s of [1, -1]) { t.rohr([s * 0.05, 0.72, 0.6], [s * 0.05, 0.95, 0.25], 0.016, "farbe2", 6); t.rohr([0, 0.6, 0.3], [s * 0.17, 0.62, 0.22], 0.012, "farbe", 6); }
    t.quader([[-0.19, -0.5, 0.26], [0.19, -0.5, 0.26], [0.19, 0.0, 0.23], [-0.19, 0.0, 0.23], [-0.19, -0.5, 0.3], [0.19, -0.5, 0.3], [0.19, 0.0, 0.28], [-0.19, 0.0, 0.28]], "dunkel");
    t.quader([[-0.18, -0.34, 0.29], [0.18, -0.34, 0.29], [0.18, -0.28, 0.29], [-0.18, -0.28, 0.29], [-0.18, -0.74, 0.62], [0.18, -0.74, 0.62], [0.18, -0.7, 0.66], [-0.18, -0.7, 0.66]], "dunkel");
    const kc = [0, -0.08, 0.86], hy = kc[1] + Math.cos(kw) * 0.12, hz = kc[2] - Math.sin(kw) * 0.12;                          // Hände kurbeln gleichzeitig
    t.schlauch([[[0, 0.72, 0.6], 0.026], [[0, 0.5, 0.8], 0.026], [[0, 0.2, 0.9], 0.024], [kc, 0.024]], "farbe", 8); t.rohr([-0.04, kc[1], kc[2]], [0.04, kc[1], kc[2]], 0.08, "grau", 14);
    for (const s of [1, -1]) { t.rohr([s * 0.06, kc[1], kc[2]], [s * 0.1, hy, hz], 0.013, "grau", 5); t.rohr([s * 0.1, hy, hz], [s * 0.21, hy, hz], 0.018, "dunkel", 6); }
    t.mensch({ y: -0.22, sitz: 0.38, neig: -48, beine: [1, -1].map((s) => ({ ziel: [s * 0.16, 0.6, 0.3], knick: [0, 0.1, 1], hoch: true })), arme: [1, -1].map((s) => ({ ziel: [s * 0.17, hy, hz], knick: [s, -0.3, -0.5] })), kleid: "farbe2", hose: "dunkel", kopf: "helm", helm: "weiss", handschuh: "dunkel" });
  };
  // ── zu Fuß ──
  const stock = (t, h, y, z = 0, x = 0.02) => { t.rohr([h[0], h[1], h[2] + 0.05], [h[0] + x, h[1] + y, z], 0.01, "grau", 5); t.rohr([h[0], h[1], h[2] - 0.05], [h[0], h[1], h[2] + 0.08], 0.018, "dunkel", 6); };
  /** Hund (Schulter ~ 0,6 m × S): Trab, wedelnde Rute */
  const hund = (t, p, r, x, y, S, rolle = "fell", geschirr) => {
    const Y = (v) => y + v * S, Z = (v) => v * S, b = Math.sin(4 * PI * p) * 0.012 * (1 - r);
    t.schlauch([[[x, Y(-0.38), Z(0.52) + b], 0.06 * S, 0.07 * S], [[x, Y(-0.3), Z(0.52) + b], 0.1 * S, 0.12 * S], [[x, Y(0), Z(0.5) + b], 0.1 * S, 0.12 * S], [[x, Y(0.24), Z(0.5) + b], 0.115 * S, 0.15 * S], [[x, Y(0.35), Z(0.57) + b], 0.09 * S, 0.12 * S], [[x, Y(0.42), Z(0.65) + b], 0.075 * S, 0.09 * S]], rolle, 12);
    t.kugel([x, Y(0.5), Z(0.68) + b], [0.085 * S, 0.11 * S, 0.085 * S], rolle, 6, 10); t.schlauch([[[x, Y(0.55), Z(0.655) + b], 0.05 * S], [[x, Y(0.68), Z(0.64) + b], 0.035 * S]], "weiss", 8); t.kugel([x, Y(0.69), Z(0.655) + b], [0.02 * S, 0.02 * S, 0.018 * S], "dunkel", 3, 6);
    for (const s of [1, -1]) { t.rohr([x + s * 0.05 * S, Y(0.46), Z(0.735) + b], [x + s * 0.065 * S, Y(0.43), Z(0.85) + b], 0.03 * S, rolle, 5, 0.006 * S); t.kugel([x + s * 0.045 * S, Y(0.585), Z(0.705) + b], [0.012 * S, 0.012 * S, 0.014 * S], "dunkel", 3, 5);
      for (const [yy, off] of [[0.24, s > 0 ? 0 : 0.5], [-0.28, s > 0 ? 0.5 : 0]]) { const w = 26 * Math.cos(2 * PI * (2 * p + off)) * (1 - r), [k, f] = glied([x + s * 0.065 * S, Y(yy), Z(0.44) + b], w, 10 + 22 * Math.max(0, Math.sin(2 * PI * (2 * p + off))) * (1 - r), [0.2 * S, 0.22 * S], 0, false);
        t.schlauch([[[x + s * 0.065 * S, Y(yy), Z(0.48) + b], 0.05 * S], [k, 0.034 * S], [[f[0], f[1], Math.max(0.025 * S, f[2])], 0.026 * S]], rolle, 6); t.kugel([f[0], f[1] + 0.02 * S, Math.max(0.022 * S, f[2])], [0.032 * S, 0.045 * S, 0.022 * S], "weiss", 3, 6); } }
    t.schlauch([[[x, Y(-0.36), Z(0.56) + b], 0.035 * S], [[x + Math.sin(8 * PI * p) * 0.05 * S * (1 - r), Y(-0.5), Z(0.7) + b], 0.04 * S], [[x + Math.sin(8 * PI * p) * 0.1 * S * (1 - r), Y(-0.52), Z(0.86) + b], 0.018 * S]], rolle, 6);
    if (geschirr) t.schlauch([[[x, Y(0.16), Z(0.5) + b], 0.118 * S, 0.147 * S], [[x, Y(0.22), Z(0.5) + b], 0.124 * S, 0.158 * S]], geschirr, 12);
    return [x, Y(0.2), Z(0.65) + b];
  };
  M.wanderer_trekking = (t, p, r = 0) => {   // Fernwanderer: großer Rucksack mit Isomatte, zwei Stöcke, Hut
    const L = bein(gehen(p), r), Q = bein(gehen((p + 0.5) % 1), r);
    const m = t.mensch({ neig: mix(10, 4, r), ...schreiten(L, Q, p, r), arme: [{ h: -0.7 * (L.h - 9) + 22, e: 62 }, { h: -0.7 * (Q.h - 9) + 22, e: 62 }], kleid: "farbe", hose: "jute", schuhe: "holz", kopf: "haar" });
    stock(t, m.haende[0], -0.02 - 0.006 * (L.h - 9)); stock(t, m.haende[1], -0.02 - 0.006 * (Q.h - 9));
    const [x, y, z] = m.hip, k = m.kopf;
    t.schlauch([[[x, y - 0.22, z + 0.0], 0.15, 0.09], [[x, y - 0.24, z + 0.05], 0.18, 0.12], [[x, y - 0.2, z + 0.42], 0.18, 0.13], [[x, y - 0.17, z + 0.62], 0.16, 0.11], [[x, y - 0.16, z + 0.68], 0.1, 0.07]], "farbe2", 12);
    t.kugel([x, y - 0.17, z + 0.68], [0.17, 0.12, 0.07], "dunkel", 5, 12); t.schlauch([[[x, y - 0.35, z + 0.14], 0.1, 0.03], [[x, y - 0.34, z + 0.32], 0.1, 0.03]], "dunkel", 8);
    t.rohr([x - 0.24, y - 0.23, z - 0.06], [x + 0.24, y - 0.23, z - 0.06], 0.07, "grau", 12); for (const s of [1, -1]) { t.rohr([x + s * 0.24, y - 0.23, z - 0.06], [x + s * 0.243, y - 0.23, z - 0.06], 0.04, "dunkel", 10); t.schlauch([[[x + s * 0.12, y - 0.08, z + 0.53], 0.022], [[x + s * 0.125, y + 0.12, z + 0.44], 0.022], [[x + s * 0.14, y + 0.09, z + 0.18], 0.018]], "dunkel", 6); }
    t.schlauch([[[k[0], k[1] - 0.005, k[2] + 0.045], 0.2, 0.21], [[k[0], k[1] - 0.005, k[2] + 0.058], 0.2, 0.21]], "jute", 16); t.kugel([k[0], k[1] - 0.01, k[2] + 0.06], [0.112, 0.12, 0.1], "jute", 5, 12); t.schlauch([[[k[0], k[1] - 0.01, k[2] + 0.06], 0.115, 0.123], [[k[0], k[1] - 0.01, k[2] + 0.085], 0.112, 0.12]], "dunkel", 12);
  };
  M.wanderer_nordic = (t, p, r = 0) => {   // Nordic Walking: Stöcke schräg nach hinten, Kreuzgang
    const L = bein(gehen(p), r), Q = bein(gehen((p + 0.5) % 1), r), a = (B) => ({ h: mix(-1.15 * (B.h - 9), 0, r) + 4, e: mix(22, 12, r) });
    const m = t.mensch({ neig: mix(8, 2, r), ...schreiten(L, Q, p, r), arme: [a(L), a(Q)], kleid: "farbe", hose: "dunkel", schuhe: "weiss", kopf: "kappe", helm: "farbe2", handschuh: "dunkel" });
    m.haende.forEach((h) => stock(t, h, mix(-0.62, 0.05, r), Math.max(0, h[2] - 0.98)));
    t.schlauch([[[0, m.hip[1] - 0.15, m.hip[2] + 0.08], 0.09, 0.05], [[0, m.hip[1] - 0.15, m.hip[2] + 0.17], 0.09, 0.05]], "farbe2", 10);
  };
  M.wanderer_hund = (t, p, r = 0) => {   // Gassirunde: Spaziergänger mit Hund an der Leine
    const L = bein(gehen(p), r), Q = bein(gehen((p + 0.5) % 1), r);
    const m = t.mensch({ neig: mix(4, 1, r), ...schreiten(L, Q, p, r, { x: -0.28 }), arme: [{ ziel: [0.02, 0.24, 1.08] }, { h: -0.75 * (Q.h - 9) + 4, e: 22 }], kleid: "farbe", hose: "jute", kopf: "muetze", helm: "farbe2" });
    const n = hund(t, p, r, 0.42, 0.45, 1.05, "fell", "farbe2"); t.schlauch([[m.haende[0], 0.01], [lin(m.haende[0], [n[0], n[1], n[2] - 0.12], 0.5), 0.01], [n, 0.01]], "rot", 5);
  };
  M.wanderer_kinderwagen = (t, p, r = 0) => {   // Spaziergang mit Kinderwagen
    const L = bein(gehen(p), r), Q = bein(gehen((p + 0.5) % 1), r), dr = -p * 2 * PI * 1.4;
    t.mensch({ neig: mix(8, 4, r), ...schreiten(L, Q, p, r, { y: -0.42, hub: 0.015, weite: 0.75 }), arme: [1, -1].map((s) => ({ ziel: [s * 0.2, -0.02, 1.04] })), kleid: "farbe", hose: "dunkel", schuhe: "weiss", kopf: "haar" });
    for (const s of [1, -1]) { gruppe(t, { x: s * 0.27 }, (w) => { w.laufrad(0.32, 0.17, 0.17, 0.022, dr); w.laufrad(0.98, 0.14, 0.14, 0.02, dr); });
      t.rohr([s * 0.24, 0.32, 0.17], [s * 0.21, 0.98, 0.62], 0.013, "grau", 6); t.rohr([s * 0.24, 0.98, 0.14], [s * 0.21, 0.3, 0.64], 0.013, "grau", 6); t.rohr([s * 0.21, 0.3, 0.64], [s * 0.22, -0.02, 1.02], 0.014, "grau", 6); }
    t.rohr([-0.23, -0.02, 1.03], [0.23, -0.02, 1.03], 0.02, "dunkel", 8);
    t.schlauch([[[0, 0.26, 0.74], 0.13, 0.08], [[0, 0.34, 0.68], 0.2, 0.13], [[0, 0.65, 0.66], 0.22, 0.15], [[0, 0.96, 0.7], 0.2, 0.12], [[0, 1.05, 0.76], 0.12, 0.07]], "farbe2", 14);
    t.kugel([0, 0.44, 0.82], [0.215, 0.2, 0.25], "farbe2", 7, 14); t.kugel([0, 0.52, 0.8], [0.18, 0.16, 0.19], "dunkel", 5, 12); t.kugel([0, 0.86, 0.77], [0.19, 0.2, 0.06], "weiss", 4, 12);
  };
  M.laeufer_trail = (t, p, r = 0) => {   // Trailrunning: Laufweste, kurze Hose, Stirnband
    const L = bein(laufen(p), r), Q = bein(laufen((p + 0.5) % 1), r), n = mix(16, 3, r);
    const m = t.mensch({ boden: 0.02 + 0.07 * Math.max(0, Math.sin(4 * PI * p)) * (1 - r), neig: n, beine: [L, Q], arme: [L, Q].map((B) => ({ h: -0.95 * (B.h - mix(12, 1, r)), e: mix(88, 25, r) })), kleid: "farbe", hose: "haut", schuhe: "farbe2", kopf: "haar", aermel: false });
    const w = n * PI / 180, P = (y, z) => [m.hip[0], m.hip[1] + y * Math.cos(w) + z * Math.sin(w), m.hip[2] - y * Math.sin(w) + z * Math.cos(w)], k = m.kopf;
    t.schlauch([[P(0, -0.1), 0.18, 0.132], [P(0, 0), 0.178, 0.128], [P(0, 0.05), 0.165, 0.114]], "dunkel", 12);             // Hosenbund
    for (const [i, B] of [[0, L], [1, Q]]) { const s = i ? -1 : 1, st = [m.hip[0] + s * 0.095, m.hip[1], m.hip[2] - 0.03], [kn] = glied(st, B.h, B.k, BEIN, 0); t.schlauch([[st, 0.106], [lin(st, kn, 0.3), 0.1], [lin(st, kn, 0.52), 0.105]], "dunkel", 10); }   // kurze Hose
    t.schlauch([[P(-0.17, 0.16), 0.12, 0.05], [P(-0.18, 0.24), 0.14, 0.07], [P(-0.17, 0.42), 0.14, 0.06], [P(-0.15, 0.5), 0.1, 0.04]], "farbe2", 10);
    for (const s of [1, -1]) { t.schlauch([[P(-0.1, 0.52), 0.03].map((v, i) => i ? v : [v[0] + s * 0.11, v[1], v[2]]), [P(0.11, 0.45), 0.03].map((v, i) => i ? v : [v[0] + s * 0.12, v[1], v[2]]), [P(0.12, 0.25), 0.026].map((v, i) => i ? v : [v[0] + s * 0.12, v[1], v[2]])], "farbe2", 6); }
    t.schlauch([[[k[0], k[1] - 0.004, k[2] + 0.03], 0.108, 0.118], [[k[0], k[1] - 0.004, k[2] + 0.065], 0.107, 0.116]], "farbe2", 12);
  };
  // ── Winter und Rollen ──
  /** Ski / Kufe unter einem Fuß: Lage, Richtung w (Grad, + = Spitze nach links), Länge, Breite, Dicke, Spitze hochgebogen */
  const brett = (t, x, y, z, w, l, b, rolle, vorn = 0.55) => gruppe(t, { x, y, z, dreh: w }, (q) => { const v = l * vorn, h = v - l;
    q.kasten(-b / 2, b / 2, h, v - 0.16, 0, 0.022, rolle); q.quader([[-b / 2, v - 0.16, 0], [b / 2, v - 0.16, 0], [b * 0.4, v - 0.05, 0.03], [-b * 0.4, v - 0.05, 0.03], [-b / 2, v - 0.16, 0.022], [b / 2, v - 0.16, 0.022], [b * 0.4, v - 0.05, 0.05], [-b * 0.4, v - 0.05, 0.05]], rolle);
    q.quader([[-b * 0.4, v - 0.05, 0.03], [b * 0.4, v - 0.05, 0.03], [b * 0.12, v + 0.02, 0.1], [-b * 0.12, v + 0.02, 0.1], [-b * 0.4, v - 0.05, 0.05], [b * 0.4, v - 0.05, 0.05], [b * 0.12, v + 0.02, 0.115], [-b * 0.12, v + 0.02, 0.115]], rolle); });
  /** Schlittschuhschritt (Eis, Inliner, Skating-Ski): ein Bein gleitet unter dem Körper, das andere stößt schräg nach hinten außen ab */
  const gleitschritt = (t, p, r, o) => {
    const w = 2 * PI * p, wieg = Math.sin(w) * (1 - r), hoehe = o.hoehe, hx = 0.09 * wieg;
    const fuss = [1, -1].map((s) => { const u = mix((1 + s * Math.sin(w)) / 2, 0.75, r), heb = 0.11 * Math.max(0, s * Math.cos(w)) * (1 - r);
      return { s, u, ort: [hx * 0.5 + s * mix(o.weit || 0.44, 0.1, u), mix(-0.36, 0.1, u) - 0.02, heb], w: -s * mix(o.winkel || 26, 8, u) * (1 - r) }; });
    fuss.forEach((f) => o.schuh(t, f));
    const arme = o.arme ? o.arme(w, r, hx) : [1, -1].map((s) => ({ h: mix(-52 * s * Math.sin(w) + 8, 4, r), e: mix(48, 14, r), seit: 14 }));
    const m = t.mensch({ x: hx, sitz: mix(o.sitz || 0.8, 0.93, r) + hoehe, neig: mix(o.neig || 30, 6, r), beine: fuss.map((f) => ({ ziel: [f.ort[0], f.ort[1], f.ort[2] + hoehe + 0.055] })), arme, ...o.mensch });
    return m;
  };
  M.ski_schlittschuh = (t, p, r = 0) => {   // Eislaufen
    gleitschritt(t, p, r, { hoehe: 0.075, weit: 0.42, mensch: { kleid: "farbe", hose: "dunkel", schuhe: "weiss", kopf: "muetze", helm: "farbe2", handschuh: "farbe2" },
      schuh: (q, f) => gruppe(q, { x: f.ort[0], y: f.ort[1], z: f.ort[2], dreh: f.w }, (k) => { k.kasten(-0.005, 0.005, -0.12, 0.2, 0, 0.035, "grau"); k.rohr([0, 0.2, 0.017], [0, 0.23, 0.04], 0.012, "grau", 5); for (const y of [-0.08, 0.13]) k.rohr([0, y, 0.03], [0, y, 0.09], 0.016, "grau", 6);
        k.schlauch([[[0, 0.0, 0.1], 0.052, 0.07], [[0, 0.0, 0.2], 0.06, 0.062]], "weiss", 8); }) });
  };
  M.skates = (t, p, r = 0) => {   // Inlineskates: Helm, Knie- und Handschoner
    const dr = -p * 2 * PI * 3, m = gleitschritt(t, p, r, { hoehe: 0.095, sitz: 0.82, neig: 26, mensch: { kleid: "farbe", hose: "dunkel", schuhe: "farbe2", kopf: "helm", helm: "farbe2", handschuh: "dunkel", aermel: false },
      schuh: (q, f) => gruppe(q, { x: f.ort[0], y: f.ort[1], z: f.ort[2], dreh: f.w }, (k) => { k.kasten(-0.014, 0.014, -0.12, 0.19, 0.045, 0.085, "grau"); for (const y of [-0.12, -0.02, 0.09, 0.19]) { k.rohr([-0.013, y, 0.04], [0.013, y, 0.04], 0.04, "flamme", 12); k.rohr([-0.017, y, 0.04], [0.017, y, 0.04], 0.018, "dunkel", 8); }
        k.schlauch([[[0, 0.0, 0.12], 0.054, 0.075], [[0, 0.0, 0.23], 0.064, 0.066]], "farbe2", 8); }) });
    m.fuesse.forEach((f, i) => { const st = [m.hip[0] + (i ? -1 : 1) * 0.095, m.hip[1], m.hip[2] - 0.03], [kn] = zweiGlied(st, f, BEIN, [0, 1, 0.15]); t.kugel([kn[0], kn[1] + 0.03, kn[2]], [0.075, 0.06, 0.085], "grau", 5, 8); });
  };
  const doppelstock = (t, p, r) => (w, rr, hx) => [1, -1].map((s) => { const c = Math.cos(w * 2); return { ziel: [hx + s * 0.28, mix(0.08 + 0.36 * c, 0.2, rr), mix(1.02 + 0.2 * c, 1.0, rr)] }; });
  const skating = (t, p, r, o) => { const m = gleitschritt(t, p, r, { hoehe: 0.03, weit: 0.5, winkel: 22, sitz: 0.86, neig: 24, arme: doppelstock(t, p, r), mensch: o, schuh: (q, f) => { brett(q, f.ort[0], f.ort[1], f.ort[2], f.w, 1.85, 0.046, "farbe2"); } });
    const c = Math.cos(4 * PI * p); m.haende.forEach((h, i) => stock(t, h, mix(-0.42 + 0.3 * c, 0.05, r), Math.max(0, h[2] - mix(1.28, 1.2, r)) + 0.14 * Math.max(0, Math.sin(4 * PI * p)) * (1 - r), (i ? -1 : 1) * 0.08)); return m; };
  M.ski_skating = (t, p, r = 0) => { brille(t, skating(t, p, r, { kleid: "farbe", hose: "dunkel", schuhe: "weiss", kopf: "muetze", helm: "farbe2", handschuh: "dunkel" })); };
  M.ski_biathlon = (t, p, r = 0) => {   // Biathlon: Skating mit Gewehr auf dem Rücken und Startnummer
    const m = skating(t, p, r, { kleid: "farbe", hose: "farbe", schuhe: "weiss", kopf: "muetze", helm: "farbe2", handschuh: "dunkel" }), a = norm(sub(m.chest, m.hip)), q = norm(kreuz([1, 0, 0], a));   // q zeigt nach vorn … oder hinten
    const hi = q[1] > 0 ? q.map((v) => -v) : q, P = (x, h, b) => [m.hip[0] + x + a[0] * h + hi[0] * b, m.hip[1] + a[1] * h + hi[1] * b, m.hip[2] + a[2] * h + hi[2] * b];
    t.rohr(P(-0.02, 0.3, 0.17), P(0.05, 0.98, 0.17), 0.013, "dunkel", 8); t.rohr(P(0.047, 0.9, 0.17), P(0.055, 1.0, 0.17), 0.02, "dunkel", 8);                // Lauf
    t.schlauch([[P(-0.11, -0.12, 0.17), 0.02, 0.06], [P(-0.08, 0.02, 0.17), 0.022, 0.065], [P(-0.05, 0.18, 0.17), 0.022, 0.04], [P(-0.02, 0.42, 0.17), 0.02, 0.028]], "holz", 8); t.rohr(P(-0.03, 0.24, 0.215), P(0.0, 0.52, 0.215), 0.012, "dunkel", 6);
    t.quader([P(-0.03, 0.12, 0.2), P(0.02, 0.12, 0.2), P(0.02, 0.2, 0.2), P(-0.03, 0.2, 0.2), P(-0.03, 0.12, 0.25), P(0.02, 0.12, 0.25), P(0.02, 0.2, 0.25), P(-0.03, 0.2, 0.25)], "dunkel");
    for (const s of [1, -1]) t.schlauch([[P(s * 0.12, 0.5, 0.08), 0.018], [P(s * 0.13, 0.45, -0.125), 0.018], [P(s * 0.15, 0.2, -0.08), 0.016]], "dunkel", 6);
    t.quader([P(-0.1, 0.14, -0.1), P(0.1, 0.14, -0.1), P(0.1, 0.32, -0.1), P(-0.1, 0.32, -0.1), P(-0.1, 0.14, -0.128), P(0.1, 0.14, -0.128), P(0.1, 0.32, -0.128), P(-0.1, 0.32, -0.128)], "weiss"); brille(t, m);
  };
  const diagonal = (t, p, r, o) => {   // Diagonalschritt: Ski parallel, Arme und Beine über Kreuz, Ferse hebt hinten ab
    const c = Math.cos(2 * PI * p) * (1 - r), f = [1, -1].map((s) => [s * 0.1, s * c * o.weit, 0.03 + 0.05 * Math.max(0, -s * c) + 0.055]);
    f.forEach((q, i) => brett(t, q[0], q[1], o.heb ? 0.02 * Math.max(0, Math.sin(2 * PI * p) * (i ? 1 : -1)) * (1 - r) : 0, 0, o.laenge, o.breite, "farbe2", 0.56));
    const m = t.mensch({ sitz: mix(o.sitz, 0.95, r), neig: mix(o.neig, 4, r), beine: f.map((z) => ({ ziel: z })), arme: [1, -1].map((s) => ({ h: mix(o.arm * -s * c + 14, 10, r), e: mix(34, 20, r), seit: 10 })), ...o.mensch });
    m.haende.forEach((h, i) => { const v = (i ? 1 : -1) * c; stock(t, h, mix(-0.3 - 0.35 * -Math.min(0, v) - 0.1 * v, 0.06, r), Math.max(0, h[2] - 1.22)); }); return m; };
  M.ski_langlauf = (t, p, r = 0) => { diagonal(t, p, r, { weit: 0.4, laenge: 2.05, breite: 0.048, sitz: 0.86, neig: 24, arm: 58, mensch: { kleid: "farbe", hose: "dunkel", schuhe: "weiss", kopf: "muetze", helm: "farbe2", handschuh: "dunkel" } }); };
  M.ski_tour = (t, p, r = 0) => {   // Skitour bergauf: breite Ski, Fersen frei, Rucksack mit Helm
    const m = diagonal(t, p, r, { weit: 0.27, laenge: 1.75, breite: 0.1, sitz: 0.91, neig: 16, arm: 30, heb: true, mensch: { kleid: "farbe", hose: "dunkel", schuhe: "farbe2", kopf: "muetze", helm: "farbe2", rucksack: "dunkel", handschuh: "dunkel" } });
    t.kugel([m.hip[0], m.hip[1] - 0.24, m.hip[2] + 0.36], [0.12, 0.1, 0.13], "weiss", 6, 12); brille(t, m); };
  M.ski_snowboard = (t, p, r = 0) => {   // Snowboard: seitlich, tief in den Knien, von Kante zu Kante
    const s = Math.sin(2 * PI * p) * (1 - r);
    gruppe(t, { roll: 13 * s, dreh: -9 * s, z: 0.035 * Math.abs(s) }, (w) => {
      const um = Array.from({ length: 28 }, (_, i) => { const a = i / 28 * 2 * PI, c = Math.cos(a), n = Math.sin(a); return [Math.sign(c) * Math.min(0.15, Math.abs(c) * 0.32) * (1 - 0.13 * (1 - Math.abs(n))), n * 0.62]; });
      w.platte(um, 0.0, 0.022, "farbe2"); w.platte(um.map(([x, y]) => [x * 0.55, y * 0.8]), 0.022, 0.026, "weiss");
      for (const q of [1, -1]) w.quader([[-0.13, q * 0.58, 0.004], [0.13, q * 0.58, 0.004], [0.08, q * 0.79, 0.08], [-0.08, q * 0.79, 0.08], [-0.13, q * 0.58, 0.024], [0.13, q * 0.58, 0.024], [0.08, q * 0.79, 0.098], [-0.08, q * 0.79, 0.098]], "farbe2");
      gruppe(w, { dreh: 90 }, (k) => { const tief = mix(0.66, 0.86, r) + 0.05 * Math.abs(s);
        for (const q of [1, -1]) k.kasten(q * 0.25 - 0.06, q * 0.25 + 0.06, -0.12, 0.13, 0.024, 0.05, "dunkel");
        const m = k.mensch({ y: -0.1, sitz: tief, neig: mix(26, 6, r), kopfdreh: -78, beine: [1, -1].map((q) => ({ ziel: [q * 0.25, 0.0, 0.1] })), arme: [{ ziel: [0.62, 0.24, tief + mix(0.42, 0.2, r)], knick: [0.3, -0.5, -1] }, { ziel: [-0.58, 0.06 - 0.1 * s, tief + mix(0.5, 0.2, r)], knick: [-0.3, -0.5, -1] }], kleid: "farbe", hose: "jute", schuhe: "dunkel", kopf: "helm", helm: "weiss", handschuh: "dunkel" }); brille(k, m, -78); });
    });
  };
  M.skates_board = (t, p, r = 0) => {   // Skateboard: seitlich, federt und lenkt leicht
    const s = Math.sin(2 * PI * p) * (1 - r), dr = -p * 2 * PI * 4;
    const um = Array.from({ length: 24 }, (_, i) => { const a = i / 24 * 2 * PI, c = Math.cos(a), n = Math.sin(a); return [Math.sign(c) * Math.min(0.1, Math.abs(c) * 0.24), n * 0.31]; });
    t.platte(um, 0.1, 0.118, "farbe2"); t.platte(um.map(([x, y]) => [x * 0.94, y * 0.99]), 0.118, 0.122, "dunkel");
    for (const q of [1, -1]) { t.quader([[-0.1, q * 0.27, 0.1], [0.1, q * 0.27, 0.1], [0.06, q * 0.42, 0.155], [-0.06, q * 0.42, 0.155], [-0.1, q * 0.27, 0.118], [0.1, q * 0.27, 0.118], [0.06, q * 0.42, 0.172], [-0.06, q * 0.42, 0.172]], "farbe2");
      t.rohr([-0.09, q * 0.22, 0.045], [0.09, q * 0.22, 0.045], 0.012, "grau", 6); t.kasten(-0.025, 0.025, q * 0.22 - 0.03, q * 0.22 + 0.03, 0.045, 0.1, "grau");
      for (const x of [1, -1]) { t.rohr([x * 0.075, q * 0.22, 0.04], [x * 0.115, q * 0.22, 0.04], 0.04, "weiss", 12); t.rohr([x * 0.1155, q * 0.22 + Math.cos(dr) * 0.02, 0.04 + Math.sin(dr) * 0.02], [x * 0.118, q * 0.22 + Math.cos(dr) * 0.02, 0.04 + Math.sin(dr) * 0.02], 0.009, "dunkel", 5); } }
    gruppe(t, { dreh: 90, roll: 0 }, (k) => { const h = mix(0.84, 0.98, r) + 0.03 * Math.cos(4 * PI * p) * (1 - r);
      k.mensch({ y: -0.04 - 0.03 * s, sitz: h, neig: mix(14, 4, r) + 5 * s, kopfdreh: -76, beine: [1, -1].map((q) => ({ ziel: [q * 0.21, 0.0, 0.18] })), arme: [{ ziel: [0.56, 0.12, h + mix(0.36, 0.1, r) - 0.08 * s], knick: [0.2, -0.6, -1] }, { ziel: [-0.54, -0.02, h + mix(0.42, 0.1, r) + 0.08 * s], knick: [-0.2, -0.6, -1] }], kleid: "farbe", hose: "jute", schuhe: "weiss", kopf: "kappe", helm: "farbe2", aermel: false }); });
  };
  M.skates_scooter = (t, p, r = 0) => {   // E-Scooter
    const dr = -p * 2 * PI * 2; wulstrad(t, 0.5, 0.12, 0.03, dr, { scheibe: false }); wulstrad(t, -0.5, 0.12, 0.03, dr, { scheibe: false });
    t.kasten(-0.09, 0.09, -0.4, 0.3, 0.11, 0.17, "farbe"); t.kasten(-0.08, 0.08, -0.38, 0.26, 0.17, 0.178, "dunkel"); schutzblech(t, -0.5, 0.12, 0.09, 50, 160, "farbe"); schutzblech(t, 0.5, 0.12, 0.08, 60, 170, "farbe");
    t.rohr([0, 0.3, 0.14], [0, 0.42, 0.3], 0.035, "farbe", 8); t.rohr([0, 0.42, 0.28], [0, 0.32, 1.1], 0.028, "farbe", 10); for (const s of [1, -1]) t.rohr([s * 0.045, 0.43, 0.3], [s * 0.045, 0.5, 0.12], 0.014, "grau", 6);
    t.rohr([-0.24, 0.32, 1.1], [0.24, 0.32, 1.1], 0.016, "dunkel", 8); for (const s of [1, -1]) t.rohr([s * 0.14, 0.32, 1.1], [s * 0.26, 0.32, 1.1], 0.021, "dunkel", 8); t.kasten(-0.04, 0.04, 0.3, 0.36, 1.09, 1.135, "dunkel"); t.kugel([0, 0.4, 0.95], [0.03, 0.025, 0.035], "licht", 4, 8); t.kasten(-0.03, 0.03, -0.63, -0.615, 0.17, 0.2, "rot");
    t.mensch({ y: -0.1, sitz: 1.09, neig: 5, beine: [{ ziel: [0.04, 0.12, 0.235] }, { ziel: [-0.04, -0.24, 0.235] }], arme: [1, -1].map((s) => ({ ziel: [s * 0.2, 0.31, 1.13] })), kleid: "farbe2", hose: "dunkel", schuhe: "weiss", kopf: "helm", helm: "weiss", rucksack: "dunkel" });
  };
  M.schlitten_hunde = (t, p, r = 0) => {   // Hundeschlitten ~ 5 m: vier Huskys, Musher steht auf den Kufen
    for (const [x, y, o] of [[0.3, 2.3, 0], [-0.3, 2.3, 0.23], [0.3, 1.1, 0.41], [-0.3, 1.1, 0.66]]) { const n = hund(t, (p + o) % 1, r, x, y, 1, "grau", "farbe2"); t.rohr(n, [0, y - 0.55, 0.42], 0.011, "rot", 4); }
    t.rohr([0, 1.85, 0.42], [0, -0.2, 0.36], 0.014, "rot", 5);
    for (const s of [1, -1]) { t.kasten(s * 0.27 - 0.03, s * 0.27 + 0.03, -2.15, -0.2, 0, 0.03, "holz"); t.schlauch([[[s * 0.27, -0.24, 0.018], 0.022], [[s * 0.27, 0.0, 0.05], 0.022], [[s * 0.25, 0.12, 0.2], 0.022], [[s * 0.2, 0.06, 0.38], 0.02], [[0, 0.0, 0.42], 0.02]], "holz", 6);
      for (const y of [-0.35, -0.95, -1.5]) t.rohr([s * 0.27, y, 0.02], [s * 0.24, y - 0.04, 0.36], 0.016, "holz", 6); t.rohr([s * 0.24, 0.02, 0.36], [s * 0.24, -1.55, 0.36], 0.018, "holz", 6); t.schlauch([[[s * 0.25, -0.5, 0.36], 0.015], [[s * 0.26, -1.2, 0.68], 0.015], [[s * 0.25, -1.6, 1.0], 0.016]], "holz", 6); t.rohr([s * 0.26, -1.55, 0.03], [s * 0.25, -1.6, 1.0], 0.016, "holz", 6); }
    t.schlauch([[[-0.25, -1.6, 1.0], 0.018], [[-0.12, -1.62, 1.08], 0.018], [[0.12, -1.62, 1.08], 0.018], [[0.25, -1.6, 1.0], 0.018]], "holz", 6);
    t.schlauch([[[0, 0.0, 0.46], 0.14, 0.06], [[0, -0.2, 0.52], 0.24, 0.14], [[0, -0.8, 0.56], 0.25, 0.19], [[0, -1.35, 0.58], 0.23, 0.2], [[0, -1.46, 0.56], 0.15, 0.13]], "farbe", 12); for (const y of [-0.45, -0.95]) t.schlauch([[[0, y, 0.55], 0.256, 0.19], [[0, y - 0.05, 0.555], 0.258, 0.193]], "dunkel", 12);
    t.mensch({ y: -1.92, sitz: 0.92, neig: 12, beine: [1, -1].map((s) => ({ ziel: [s * 0.26, -1.9, 0.085] })), arme: [1, -1].map((s) => ({ ziel: [s * 0.18, -1.61, 1.1] })), kleid: "farbe2", hose: "dunkel", kopf: "muetze", helm: "farbe", saum: "weiss", handschuh: "dunkel" });
  };
  M.schlitten_motor = (t, p, r = 0) => {   // Schneemobil ~ 3 m
    for (const s of [1, -1]) { brett(t, s * 0.48, 0.95, 0, 0, 1.05, 0.13, "farbe2", 0.5); t.rohr([s * 0.48, 0.95, 0.03], [s * 0.44, 0.88, 0.3], 0.028, "dunkel", 8); for (const z of [0.26, 0.38]) t.rohr([s * 0.44, 0.88, z], [s * 0.16, 0.7, z + 0.08], 0.018, "grau", 6); t.rohr([s * 0.46, 0.92, 0.2], [s * 0.2, 0.72, 0.6], 0.03, "flamme", 8); }
    const L = [[-1.35, 0.2], [-1.2, 0.36], [0.25, 0.36], [0.42, 0.2], [0.3, 0.04], [-1.15, 0.04]], n = L.length, UM = []; for (let i = 0; i < n; i++) UM.push(Math.hypot(L[(i + 1) % n][0] - L[i][0], L[(i + 1) % n][1] - L[i][1]));   // Raupe
    for (let i = 0; i < n; i++) { const a = L[i], b = L[(i + 1) % n]; t.quader([[-0.19, a[0], a[1] - 0.012], [0.19, a[0], a[1] - 0.012], [0.19, b[0], b[1] - 0.012], [-0.19, b[0], b[1] - 0.012], [-0.19, a[0], a[1] + 0.012], [0.19, a[0], a[1] + 0.012], [0.19, b[0], b[1] + 0.012], [-0.19, b[0], b[1] + 0.012]], "reifen");
      const k = Math.max(1, Math.round(UM[i] / 0.14)); for (let j = 0; j < k; j++) { const u = ((j + p * 2) % k) / k, q = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; t.rohr([-0.2, q[0], q[1]], [0.2, q[0], q[1]], 0.026, "dunkel", 5); } }
    for (const y of [-1.12, -0.6, -0.1, 0.25]) t.rohr([-0.2, y, 0.17], [0.2, y, 0.17], 0.1, "grau", 12);
    t.schlauch([[[0, 1.28, 0.42], 0.1, 0.06], [[0, 1.12, 0.46], 0.27, 0.15], [[0, 0.75, 0.54], 0.34, 0.23], [[0, 0.35, 0.62], 0.29, 0.22], [[0, 0.1, 0.62], 0.2, 0.15]], "farbe", 14); for (const s of [1, -1]) { t.kugel([s * 0.14, 1.12, 0.56], [0.08, 0.07, 0.035], "licht", 4, 10); t.quader([[s * 0.2, 0.3, 0.3], [s * 0.36, 0.3, 0.3], [s * 0.36, 0.95, 0.34], [s * 0.2, 0.95, 0.34], [s * 0.2, 0.3, 0.5], [s * 0.33, 0.3, 0.5], [s * 0.34, 0.9, 0.5], [s * 0.2, 0.9, 0.5]], "farbe2"); t.kasten(s * 0.2, s * 0.36, -0.95, 0.3, 0.3, 0.34, "dunkel"); }
    t.quader([[-0.22, 0.72, 0.74], [0.22, 0.72, 0.74], [0.22, 0.69, 0.74], [-0.22, 0.69, 0.74], [-0.16, 0.44, 1.08], [0.16, 0.44, 1.08], [0.16, 0.42, 1.07], [-0.16, 0.42, 1.07]], "glas");
    t.schlauch([[[0, 0.15, 0.66], 0.12, 0.07], [[0, -0.2, 0.67], 0.17, 0.09], [[0, -0.8, 0.7], 0.16, 0.09], [[0, -1.05, 0.74], 0.12, 0.07]], "dunkel", 12); t.quader([[-0.2, -1.3, 0.42], [0.2, -1.3, 0.42], [0.2, 0.1, 0.42], [-0.2, 0.1, 0.42], [-0.19, -1.36, 0.6], [0.19, -1.36, 0.6], [0.19, 0.1, 0.58], [-0.19, 0.1, 0.58]], "farbe"); t.kasten(-0.12, 0.12, -1.375, -1.33, 0.5, 0.56, "rot");
    t.rohr([0, 0.38, 0.8], [0, 0.26, 0.95], 0.03, "dunkel", 8); t.rohr([-0.34, 0.22, 0.97], [0.34, 0.22, 0.97], 0.018, "dunkel", 8);
    const m = t.mensch({ y: -0.42, sitz: 0.86, neig: 16, beine: [1, -1].map((s) => ({ ziel: [s * 0.28, 0.02, 0.4] })), arme: [1, -1].map((s) => ({ ziel: [s * 0.3, 0.2, 0.99] })), kleid: "farbe2", hose: "dunkel", kopf: "helm", helm: "weiss", handschuh: "dunkel" }); visier(t, m);
  };
  // ── Wasser ──
  const spiegelY = (w) => [Math.sin(w), Math.cos(w)];
  /** Stechpaddel: Zug auf der Seite s, Phase w; Hände [oben, unten] */
  const stechpaddel = (t, x, y, z, s, w, r) => {
    const zug = Math.cos(w) * (1 - r), unter = Math.sin(w) > 0 && r < 0.5, o = [x + s * 0.16, y + 0.32 + 0.1 * zug, z + 0.86], b = [x + s * 0.5, y + 0.36 + 0.5 * zug, unter ? -0.1 : 0.26], d = norm(sub(b, o)), m = [o[0] + d[0] * 0.55, o[1] + d[1] * 0.55, o[2] + d[2] * 0.55];
    t.rohr(o, b, 0.015, "holz", 6); t.blatt(b, d, 0.46, 0.18, 0.02, "holz", [1, 0, 0]); t.rohr([o[0] - 0.06, o[1], o[2]], [o[0] + 0.06, o[1], o[2]], 0.018, "holz", 6); return [o, m]; };
  const paddler = (t, x, y, z, s, w, r, kl, helm) => { const h = stechpaddel(t, x, y, z, s, w, r), a = [h[1], h[0]];
    t.mensch({ x, y, sitz: z + 0.16, neig: 8 + 12 * Math.max(0, Math.cos(w)) * (1 - r), beine: [1, -1].map((q) => ({ ziel: [x + q * 0.12, y + 0.55, z + 0.06] })), arme: (s > 0 ? a : a.reverse()).map((v) => ({ ziel: v })), kleid: kl, hose: "dunkel", kopf: "kappe", helm }); };
  M.kajak_kanadier = (t, p, r = 0) => {   // Kanadier ~ 4,8 m, zwei Paddler, hochgezogene Enden
    const R = [[2.42, 0.02, 0.05, 0.52], [2.25, 0.09, 0.22, 0.3], [1.5, 0.33, 0.19, 0.18], [0, 0.44, 0.18, 0.17], [-1.5, 0.33, 0.19, 0.18], [-2.25, 0.09, 0.22, 0.3], [-2.42, 0.02, 0.05, 0.52]];
    t.rumpf(R.map(([a, rx, rz, cz]) => ({ a, rx, rz, cz })), 14, () => "farbe", "y", "farbe");
    t.platte([[0.17, 1.68], [0.26, 1.4], [0.36, 0.8], [0.39, 0], [0.36, -0.8], [0.26, -1.4], [0.17, -1.68], [-0.17, -1.68], [-0.26, -1.4], [-0.36, -0.8], [-0.39, 0], [-0.36, 0.8], [-0.26, 1.4], [-0.17, 1.68]], 0.385, 0.415, "holz");
    for (const s of [1, -1]) t.schlauch([[[0, 2.36, 0.56], 0.02], [[s * 0.2, 1.9, 0.44], 0.022], [[s * 0.38, 0.9, 0.38], 0.022], [[s * 0.44, 0, 0.36], 0.022], [[s * 0.38, -0.9, 0.38], 0.022], [[s * 0.2, -1.9, 0.44], 0.022], [[0, -2.36, 0.56], 0.02]], "holz", 6);
    t.schlauch([[[-0.16, 0, 0.42], 0.13, 0.13], [[0.16, 0, 0.42], 0.13, 0.13]], "farbe2", 10, [0, 1, 0]); const w = 2 * PI * p; paddler(t, 0, 0.95, 0.4, 1, w, r, "farbe2", "farbe"); paddler(t, 0, -1.15, 0.4, -1, w, r, "weiss", "farbe2");
  };
  M.kajak_rudern = (t, p, r = 0) => {   // Ruderboot ~ 4,2 m: Ruderer sitzt rückwärts, zwei Riemen
    const w = 2 * PI * p, zug = Math.cos(w) * (1 - r), unter = Math.sin(w) > 0 && r < 0.5;
    t.rumpf([[2.1, 0.02, 0.08, 0.42], [1.7, 0.3, 0.26, 0.28], [0.8, 0.58, 0.3, 0.24], [-0.4, 0.66, 0.3, 0.24], [-1.5, 0.54, 0.28, 0.26], [-1.95, 0.44, 0.24, 0.3]].map(([a, rx, rz, cz]) => ({ a, rx, rz, cz })), 14, (q) => Math.sin(q) > -0.1 ? "farbe" : "weiss", "y", "farbe");
    t.platte([[0, 1.75], [0.28, 1.35], [0.5, 0.6], [0.57, -0.4], [0.48, -1.4], [0.4, -1.85], [-0.4, -1.85], [-0.48, -1.4], [-0.57, -0.4], [-0.5, 0.6], [-0.28, 1.35]], 0.515, 0.545, "holz");
    for (const [y, b] of [[1.0, 0.46], [-1.35, 0.52]]) t.kasten(-b, b, y - 0.12, y + 0.12, 0.58, 0.62, "holz");
    const griff = [];
    for (const s of [1, -1]) { t.rohr([s * 0.64, -0.35, 0.5], [s * 0.66, -0.35, 0.68], 0.018, "grau", 6); const d = norm([s * 1, -0.62 * zug, unter ? -0.2 : 0.02]), a = [s * 0.66, -0.35, 0.68], g0 = [a[0] - d[0] * 0.56, a[1] - d[1] * 0.56, a[2] - d[2] * 0.56], e = [a[0] + d[0] * 1.5, a[1] + d[1] * 1.5, a[2] + d[2] * 1.5]; griff.push(g0);
      t.rohr(g0, e, 0.02, "holz", 6); t.blatt(e, d, 0.55, 0.17, 0.025, "farbe2", norm([0, unter ? 0.2 : 1, unter ? 1 : 0.25])); }
    gruppe(t, { dreh: 180, y: 0.15 }, (k) => k.mensch({ y: 0, sitz: 0.72, neig: 4 + 24 * zug, beine: [1, -1].map((q) => ({ ziel: [q * 0.13, 0.62, 0.6] })), arme: [1, 0].map((i) => ({ ziel: [-griff[i][0], -(griff[i][1] - 0.15), griff[i][2] + 0.02] })), kleid: "farbe2", hose: "dunkel", kopf: "kappe", helm: "weiss" }));
    t.kasten(-0.5, 0.5, 0.02, 0.28, 0.58, 0.63, "holz");
  };
  M.kajak_raft = (t, p, r = 0) => {   // Schlauchboot-Rafting ~ 4 m, vier Paddler im Takt
    const w = 2 * PI * p, U = Array.from({ length: 22 }, (_, i) => { const a = i / 22 * 2 * PI, c = Math.cos(a), n = Math.sin(a); return [Math.sign(c) * Math.pow(Math.abs(c), 0.55) * 0.82, Math.sign(n) * Math.pow(Math.abs(n), 0.75) * 1.85, 0.3 + 0.22 * Math.pow(Math.abs(n), 4)]; });
    for (let i = 0; i < 22; i++) t.rohr(U[i], U[(i + 1) % 22], 0.24, i % 11 === 5 || i % 11 === 6 ? "farbe2" : "farbe", 10);
    t.platte(U.map(([x, y]) => [x * 0.9, y * 0.9]), 0.12, 0.18, "dunkel"); for (const y of [0.75, -0.6]) t.schlauch([[[-0.62, y, 0.36], 0.17], [[0.62, y, 0.36], 0.17]], "farbe2", 10);
    for (const [y, kl] of [[0.35, "farbe2"], [-0.95, "weiss"]]) for (const s of [1, -1]) { const z = 0.44, h = stechpaddel(t, s * 0.72, y, z, s, w, r), a = [h[1], h[0]];
      t.mensch({ x: s * 0.72, y, sitz: z + 0.17, neig: 8 + 16 * Math.max(0, Math.cos(w)) * (1 - r), beine: [{ ziel: [s * 0.5 + 0.09, y + 0.42, 0.26] }, { ziel: [s * 0.5 - 0.09, y + 0.42, 0.26] }], arme: (s > 0 ? a : a.reverse()).map((v) => ({ ziel: v })), kleid: kl, hose: "dunkel", kopf: "helm", helm: "rot" }); }
  };
  M.sup_wind = (t, p, r = 0) => {   // Windsurfen: Segel mit Gabelbaum, Surfer hängt im Trapez
    const s = Math.sin(2 * PI * p) * (1 - r) * 0.6, um = Array.from({ length: 20 }, (_, i) => { const a = i / 20 * 2 * PI; return [Math.cos(a) * 0.36 * (Math.sin(a) > 0 ? 1 - 0.4 * Math.sin(a) ** 6 : 1), Math.sin(a) * 1.3]; });
    t.platte(um, 0, 0.12, "farbe"); t.platte(um.map(([x, y]) => [x * 0.7, y * 0.45 - 0.45]), 0.12, 0.13, "dunkel"); t.kasten(-0.012, 0.012, -1.25, -1.0, -0.2, 0.02, "dunkel");
    gruppe(t, { roll: -14 - 3 * s, y: 0.3, z: 0.13, nick: -6 }, (k) => {
      k.schlauch([[[0, 0, 0], 0.026], [[0, 0.02, 1.8], 0.022], [[0, -0.1, 4.0], 0.012]], "dunkel", 8);
      const L = [[0.0, 0.05, 0.35], [1.0, 0.2, 0.75], [1.75, 0.27, 1.15], [1.5, 0.2, 1.75], [1.15, 0.16, 2.5], [0.75, 0.1, 3.3], [0.3, 0.04, 3.95]], V = (z) => [0, 0.02 - Math.max(0, z - 1.8) * 0.055, z];
      for (let i = 0; i + 1 < L.length; i++) { const [a, ba, za] = L[i], [b, bb, zb] = L[i + 1], va = V(i ? za : 0.3), vb = V(zb), ha = [ba * 0.5, va[1] - a, za], hb = [bb * 0.5, vb[1] - b, zb], ma = [ba, va[1] - a * 0.45, (va[2] + za) / 2], mb = [bb, vb[1] - b * 0.45, (vb[2] + zb) / 2], rl = i === 2 || i === 5 ? "farbe2" : "segel", c = [-5, -0.5, 2];
        for (const mt of [c, [5, -0.5, 2]]) { const d = mt[0] < 0 ? 0.012 : 0, q = (v) => [v[0] + d, v[1], v[2]]; k.viereck(q(va), q(vb), q(mb), q(ma), rl, mt); k.viereck(q(ma), q(mb), q(hb), q(ha), rl, mt); } }
      for (const q of [0.02, 0.32]) k.schlauch([[[0, 0.06, 1.42], 0.016], [[q + (q < 0.1 ? -0.16 : 0), -0.6, 1.4], 0.018], [[q < 0.1 ? 0.0 : 0.2, -1.62, 1.35], 0.016]], "dunkel", 6); });
    const m = gruppe(t, { dreh: 90, x: 0.0, y: -0.42 }, (k) => k.mensch({ y: -0.42, sitz: 0.84 - 0.03 * s, neig: -20, kopfdreh: -62, beine: [{ ziel: [0.24, -0.04, 0.2] }, { ziel: [-0.3, -0.02, 0.2] }], arme: [{ ziel: [0.26, -0.13, 1.42] }, { ziel: [-0.2, -0.12, 1.4] }], kleid: "farbe2", hose: "dunkel", schuhe: "haut", kopf: "haar", guertel: "dunkel" }));
  };
  /** Gebogene Segelfläche (Kite, Wing): Mitte, d = Richtung vom Surfer weg, c = zur Vorderkante; Bogenradius R, halber Bogen in Grad,
   *  Tiefe. Aufgeblasene Vorderkante und Querstreben. → P(u −1…1 quer, q −0,5…0,5 längs) */
  const segelbogen = (t, mitte, d, c, R, grad, tiefe) => {
    d = norm(d); const s = norm(kreuz(d, c)); c = norm(kreuz(s, d)); const n = 10, add = (...V) => [0, 1, 2].map((i) => V.reduce((a, [v, k]) => a + v[i] * k, 0));
    const P = (u, q, o = 0) => { const a = u * grad * PI / 180, T = tiefe * (1 - 0.6 * Math.abs(u) ** 2.4), bauch = 0.09 * tiefe * (1 - u * u) * (1 - (2 * q - 0.3) ** 2 / 1.7);
      return add([mitte, 1], [s, R * Math.sin(a)], [d, R * Math.cos(a) - R + bauch + o], [c, q * T - 0.22 * (tiefe - T)]); };
    const innen = add([mitte, 1], [d, -6]), aussen = add([mitte, 1], [d, 6]), Q = [0.5, 0.18, -0.16, -0.5];
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const u0 = i / n * 2 - 1, u1 = (i + 1) / n * 2 - 1, rl = i < 2 || i >= n - 2 ? "farbe2" : j === 1 ? "weiss" : "farbe";
      for (const [m, o] of [[innen, 0.02], [aussen, 0]]) t.viereck(P(u0, Q[j], o), P(u1, Q[j], o), P(u1, Q[j + 1], o), P(u0, Q[j + 1], o), rl, m); }
    t.schlauch(Array.from({ length: 13 }, (_, i) => { const u = i / 6 - 1; return [P(u, 0.5), 0.022 + 0.035 * (1 - u * u)]; }), "dunkel", 8);
    return P;
  };
  /** Surfer quer auf dem Brett, Blick nach links (−x); Ziele der Hände in Weltkoordinaten */
  const quersurfer = (t, y0, o) => gruppe(t, { dreh: 90, y: y0 }, (k) => { const nach = (v) => [v[1] - y0, -v[0], v[2]];
    return k.mensch({ hose: "dunkel", schuhe: "haut", ...o, beine: o.fuesse.map((v) => ({ ziel: nach(v) })), arme: o.haende.map((v) => ({ ziel: nach(v) })) }); });
  const brettform = (l, b, y) => Array.from({ length: 20 }, (_, i) => { const a = i / 20 * 2 * PI, c = Math.cos(a), n = Math.sin(a); return [Math.sign(c) * Math.abs(c) ** 0.6 * b, y + Math.sign(n) * Math.abs(n) ** 0.8 * l]; });
  M.sup_kite = (t, p, r = 0) => {   // Kitesurfen: kurzes Brett, Surfer hängt in den Leinen, Kite schräg voraus
    const w = Math.sin(2 * PI * p) * (1 - r), y0 = -0.35, bar = [0.02, y0 + 0.04, 1.36 + 0.02 * w];
    gruppe(t, { roll: -9, y: y0 }, (k) => { k.platte(brettform(0.74, 0.22, 0), 0.06, 0.12, "farbe"); for (const y of [0.24, -0.24]) k.kasten(-0.1, 0.1, y - 0.07, y + 0.07, 0.12, 0.17, "dunkel"); });
    const K = [-2.0, 1.25 + 0.16 * w, 3.15 + 0.09 * w], d = norm(sub(K, bar)), P = segelbogen(t, K, d, [0.25, 0.75, 0.6], 1.3, 66, 0.95);
    for (const s of [1, -1]) { t.rohr([bar[0], bar[1] + s * 0.24, bar[2]], P(s * 0.98, -0.2), 0.009, "weiss", 4); t.rohr([bar[0], bar[1] + s * 0.03, bar[2]], P(s * 0.45, 0.5), 0.009, "weiss", 4); }
    t.rohr([bar[0], bar[1] - 0.26, bar[2]], [bar[0], bar[1] + 0.26, bar[2]], 0.02, "dunkel", 8);
    quersurfer(t, y0, { y: -0.4, sitz: 0.86 - 0.03 * w, neig: -24, kopfdreh: -55, fuesse: [[0.04, y0 + 0.24, 0.22], [0.04, y0 - 0.24, 0.22]], haende: [[bar[0] + 0.03, bar[1] + 0.17, bar[2]], [bar[0] + 0.03, bar[1] - 0.17, bar[2]]], kleid: "farbe2", kopf: "haar", guertel: "dunkel" });
    for (let i = 0; i < 4; i++) { const u = ((i / 4 + p) % 1); t.kugel([0.2 + 0.25 * u, y0 - 0.6 - 0.65 * u, 0.08 + 0.32 * u * (1 - u) * 2], [0.1 - 0.05 * u, 0.13 - 0.05 * u, 0.08 - 0.04 * u], "weiss", 4, 8); }   // Gischt
  };
  M.sup_wing = (t, p, r = 0) => {   // Wingsurfen: Brett auf dem Foil über dem Wasser, Flügel frei in den Händen
    const w = Math.sin(2 * PI * p) * (1 - r), y0 = -0.1, h = 0.5 + 0.03 * w;
    t.platte(brettform(0.82, 0.32, 0), h, h + 0.12, "farbe"); t.platte(brettform(0.5, 0.24, -0.1), h + 0.12, h + 0.13, "dunkel");
    t.quader([[-0.012, -0.42, 0.06], [0.012, -0.42, 0.06], [0.012, -0.3, 0.06], [-0.012, -0.3, 0.06], [-0.012, -0.42, h], [0.012, -0.42, h], [0.012, -0.3, h], [-0.012, -0.3, h]], "dunkel");
    t.rohr([0, -0.75, 0.05], [0, -0.1, 0.05], 0.022, "dunkel", 6); for (const s of [1, -1]) { t.fluegel(0, -0.08, -0.26, 0.05, 0.025, s * 0.42, -0.2, -0.3, 0.03, 0.01, "farbe2"); t.fluegel(0, -0.68, -0.78, 0.05, 0.02, s * 0.2, -0.73, -0.79, 0.05, 0.01, "farbe2"); }
    const F = [-0.42, 0.12, 2.0 + 0.04 * w], d = norm([-0.75, 0, 0.62 + 0.05 * w]), c = [0, 1, 0.12], P = segelbogen(t, F, d, c, 1.75, 44, 1.15);
    t.rohr(P(0, 0.5, -0.03), P(0, -0.42, -0.04), 0.04, "dunkel", 8, 0.025);                                                       // Mittelstrebe mit Griffen
    const griff = [0.24, -0.1].map((q) => P(0, q, -0.2)); for (const [i, q] of [0.24, -0.1].entries()) { t.rohr(P(0, q + 0.07, -0.05), griff[i], 0.013, "dunkel", 5); t.rohr(P(0, q - 0.07, -0.05), griff[i], 0.013, "dunkel", 5); }
    quersurfer(t, y0, { y: -0.12, sitz: h + 0.9 - 0.02 * w, neig: -8, kopfdreh: -60, fuesse: [[0, y0 + 0.27, h + 0.2], [0, y0 - 0.25, h + 0.2]], haende: griff, kleid: "farbe2", kopf: "helm", helm: "weiss", guertel: "dunkel" });
  };
  M.boot_jetski = (t, p, r = 0) => {   // Jetski ~ 3,1 m
    t.rumpf([[1.6, 0.05, 0.05, 0.5], [1.3, 0.28, 0.18, 0.4], [0.6, 0.5, 0.26, 0.32], [-0.6, 0.56, 0.26, 0.3], [-1.4, 0.52, 0.24, 0.3]].map(([a, rx, rz, cz]) => ({ a, rx, rz, cz })), 16, (q) => Math.sin(q) > 0.15 ? "farbe" : "weiss", "y", "dunkel");
    t.schlauch([[[0, 1.35, 0.56], 0.12, 0.05], [[0, 1.0, 0.68], 0.26, 0.15], [[0, 0.55, 0.82], 0.24, 0.2], [[0, 0.25, 0.8], 0.14, 0.16]], "farbe", 14); t.schlauch([[[0, 1.28, 0.62], 0.05, 0.03], [[0, 0.95, 0.83], 0.1, 0.04], [[0, 0.62, 1.0], 0.1, 0.04]], "farbe2", 10);
    t.schlauch([[[0, 0.28, 0.72], 0.14, 0.12], [[0, -0.2, 0.74], 0.19, 0.16], [[0, -0.55, 0.8], 0.18, 0.18], [[0, -0.95, 0.74], 0.16, 0.14], [[0, -1.15, 0.62], 0.1, 0.08]], "dunkel", 14); for (const s of [1, -1]) { t.kasten(s * 0.3, s * 0.5, -1.2, 0.35, 0.44, 0.47, "dunkel"); t.kasten(s * 0.44, s * 0.545, -1.2, 0.4, 0.44, 0.58, "farbe"); t.rohr([0, 0.5, 1.0], [s * 0.36, 0.38, 1.06], 0.018, "dunkel", 8); t.kugel([s * 0.3, 0.72, 0.98], [0.06, 0.03, 0.04], "glas", 4, 8); }
    t.quader([[-0.14, 0.72, 0.98], [0.14, 0.72, 0.98], [0.14, 0.7, 0.98], [-0.14, 0.7, 0.98], [-0.1, 0.58, 1.18], [0.1, 0.58, 1.18], [0.1, 0.56, 1.18], [-0.1, 0.56, 1.18]], "glas");
    t.mensch({ y: -0.32, sitz: 1.02, neig: 16, beine: [1, -1].map((s) => ({ ziel: [s * 0.36, -0.02, 0.52] })), arme: [1, -1].map((s) => ({ ziel: [s * 0.32, 0.36, 1.08] })), kleid: "farbe2", hose: "dunkel", kopf: "helm", helm: "weiss", aermel: false });
  };
  M.boot_haus = (t) => {   // Hausboot ~ 11 m: Kajüte mit Fensterband, Dachterrasse, Reling
    t.rumpf([[5.4, 0.9, 0.35, 0.5], [4.9, 1.6, 0.55, 0.4], [3, 1.85, 0.6, 0.35], [-4.6, 1.85, 0.6, 0.35], [-5.3, 1.7, 0.5, 0.42]].map(([a, rx, rz, cz]) => ({ a, rx, rz, cz })), 16, (q) => Math.sin(q) > 0.25 ? "weiss" : "farbe", "y", "farbe");
    t.platte([[-1.75, -5.1], [1.75, -5.1], [1.78, 3.4], [1.3, 4.9], [-1.3, 4.9], [-1.78, 3.4]], 0.86, 0.98, "holz"); t.kasten(-1.45, 1.45, -3.9, 2.7, 0.98, 1.55, "weiss"); t.kasten(-1.44, 1.44, -3.88, 2.68, 1.55, 2.4, "glas"); for (const y of [-3.9, -2.4, -0.9, 0.6, 2.05]) t.kasten(-1.46, 1.46, y, y + 0.28, 1.55, 2.4, "weiss"); t.kasten(-1.65, 1.65, -4.3, 3.2, 2.4, 2.55, "farbe");
    t.quader([[-1.4, 2.7, 0.98], [1.4, 2.7, 0.98], [1.4, 3.1, 0.98], [-1.4, 3.1, 0.98], [-1.4, 2.7, 2.4], [1.4, 2.7, 2.4], [1.4, 2.78, 2.4], [-1.4, 2.78, 2.4]], "glas");
    for (const s of [1, -1]) { for (let y = -4.2; y <= 2.4; y += 1.1) t.rohr([s * 1.55, y, 2.55], [s * 1.55, y, 3.3], 0.025, "grau", 5); t.rohr([s * 1.55, -4.2, 3.3], [s * 1.55, 2.4, 3.3], 0.03, "grau", 6); t.rohr([s * 1.55, -4.2, 2.95], [s * 1.55, 2.4, 2.95], 0.018, "grau", 5); for (const y of [-3, -0.5, 2]) t.schlauch([[[s * 1.93, y, 0.85], 0.06], [[s * 1.95, y, 0.7], 0.12], [[s * 1.95, y, 0.35], 0.12], [[s * 1.93, y, 0.2], 0.06]], "dunkel", 8);
      t.rohr([s * 1.6, 3.5, 0.98], [s * 1.6, 3.5, 1.75], 0.025, "grau", 5); t.rohr([s * 1.15, 4.75, 0.98], [s * 1.15, 4.75, 1.75], 0.025, "grau", 5); t.rohr([s * 1.6, 3.5, 1.75], [s * 1.15, 4.75, 1.75], 0.025, "grau", 5); }
    for (const y of [-4.2, 2.4]) t.rohr([-1.55, y, 3.3], [1.55, y, 3.3], 0.03, "grau", 6); t.rohr([-1.15, 4.75, 1.75], [1.15, 4.75, 1.75], 0.025, "grau", 5);
    t.rohr([0.5, -2.2, 2.55], [0.5, -2.2, 4.7], 0.035, "grau", 6); for (let i = 0; i < 8; i++) { const [a, b] = spiegelY(i / 8 * 2 * PI), [c, d] = spiegelY((i + 1) / 8 * 2 * PI); t.dreieck([0.5, -2.2, 4.75], [0.5 + a * 1.25, -2.2 + b * 1.25, 4.35], [0.5 + c * 1.25, -2.2 + d * 1.25, 4.35], i % 2 ? "weiss" : "farbe2", [0.5, -2.2, 3.5]); t.dreieck([0.5, -2.2, 4.7], [0.5 + a * 1.25, -2.2 + b * 1.25, 4.34], [0.5 + c * 1.25, -2.2 + d * 1.25, 4.34], i % 2 ? "weiss" : "farbe2", [0.5, -2.2, 6]); }   // Sonnenschirm
    for (const x of [-0.6, -1.15]) { t.kasten(x - 0.22, x + 0.22, -3.2, -1.8, 2.7, 2.78, "farbe2"); t.quader([[x - 0.22, -3.25, 2.75], [x + 0.22, -3.25, 2.75], [x + 0.22, -3.17, 2.75], [x - 0.22, -3.17, 2.75], [x - 0.22, -3.6, 3.15], [x + 0.22, -3.6, 3.15], [x + 0.22, -3.52, 3.17], [x - 0.22, -3.52, 3.17]], "farbe2"); }
    t.kasten(0.2, 1.2, 0.8, 2.0, 2.55, 3.15, "weiss"); t.rohr([0.7, 0.75, 3.3], [0.7, 0.8, 3.3], 0.28, "holz", 14); t.kasten(0.2, 1.2, 1.94, 1.98, 3.15, 3.55, "glas");
  };
  M.segelboot_kat = (t, p, r = 0) => {   // Katamaran ~ 11 m
    for (const s of [1, -1]) gruppe(t, { x: s * 2.4 }, (k) => k.rumpf([[5.6, 0.03, 0.5, 0.75], [4.8, 0.3, 0.7, 0.6], [2, 0.6, 0.78, 0.52], [-3, 0.62, 0.75, 0.55], [-5.0, 0.5, 0.5, 0.45], [-5.5, 0.42, 0.25, 0.3]].map(([a, rx, rz, cz]) => ({ a, rx, rz, cz })), 14, (q) => Math.sin(q) > -0.25 ? "weiss" : "farbe", "y", "weiss"));
    t.platte([[-2.5, -4.2], [2.5, -4.2], [2.5, 1.8], [-2.5, 1.8]], 0.95, 1.2, "weiss"); t.schlauch([[[0, 2.3, 1.25], 1.4, 0.1], [[0, 1.6, 1.55], 1.9, 0.5], [[0, -0.8, 1.7], 2.0, 0.72], [[0, -2.0, 1.7], 1.9, 0.7]], "weiss", 18); t.schlauch([[[0, 1.95, 1.62], 1.5, 0.12], [[0, 1.5, 1.78], 1.8, 0.24], [[0, -0.8, 1.86], 2.04, 0.3], [[0, -1.7, 1.86], 1.95, 0.28]], "glas", 18); t.kasten(-1.8, 1.8, -4.0, -0.9, 2.55, 2.65, "farbe"); for (const s of [1, -1]) t.rohr([s * 1.7, -3.9, 1.2], [s * 1.7, -3.9, 2.55], 0.04, "grau", 6);
    t.kasten(-2.4, 2.4, 4.3, 4.42, 0.95, 1.05, "grau"); for (let i = -4; i <= 4; i++) t.rohr([i * 0.5, 1.8, 1.02], [i * 0.5, 4.3, 1.02], 0.018, "dunkel", 4); for (let y = 2.2; y < 4.3; y += 0.4) t.rohr([-2.1, y, 1.02], [2.1, y, 1.02], 0.018, "dunkel", 4);
    t.rohr([0, 1.0, 2.2], [0, 0.8, 15.5], 0.09, "grau", 8, 0.05); t.rohr([0, 0.9, 3.4], [0.35, -4.0, 3.3], 0.07, "grau", 8); t.rohr([0, 4.36, 1.05], [0, 0.85, 14.2], 0.012, "grau", 4); for (const s of [1, -1]) t.rohr([s * 2.4, -0.6, 1.2], [0, 0.85, 13.5], 0.012, "grau", 4);
    const segel = (V, H, b, rl) => { const n = 7, c = (i) => { const u = i / n; return [V(u), H(u)]; }; for (let i = 0; i < n; i++) { const [a, b0] = c(i), [d, e] = c(i + 1), mm = (x, y, u) => { const q = lin(x, y, 0.45); return [q[0] + b * Math.sin(PI * Math.min(1, u * 0.85 + 0.12)), q[1], q[2]]; }, m0 = mm(a, b0, i / n), m1 = mm(d, e, (i + 1) / n);
      for (const [sg, o] of [[-20, 0], [20, 0.02]]) { const q = (v) => [v[0] + o, v[1], v[2]], mt = [sg * -1, 0, 6]; t.viereck(q(a), q(d), q(m1), q(m0), rl(i), mt); t.viereck(q(m0), q(m1), q(e), q(b0), rl(i), mt); } } };
    segel((u) => [0.02, 0.88 - 0.1 * u, 3.6 + 11.6 * u], (u) => [0.33 * (1 - u), -3.9 + 4.0 * Math.pow(u, 1.6) + 0.2 * u, 3.6 + 11.4 * u], 0.55, (i) => i === 5 ? "farbe2" : "segel"); segel((u) => [0.02, 4.2 - 3.25 * u, 1.5 + 12.2 * u], (u) => [0.7 * (1 - u), 0.6 + 0.36 * u, 2.4 + 11.3 * u], 0.45, (i) => i === 0 ? "farbe" : "segel");
  };
  M.faehre_kreuzfahrt = (t) => {   // Kreuzfahrtschiff ~ 290 m (Maße in 10 m)
    t.rumpf([[14.5, 0.05, 0.9, 1.1], [13, 0.8, 1.15, 0.85], [10, 1.65, 1.2, 0.8], [-12, 1.8, 1.2, 0.8], [-14.2, 1.5, 0.9, 1.05]].map(([a, rx, rz, cz]) => ({ a, rx, rz, cz })), 18, (q) => Math.sin(q) > -0.15 ? "weiss" : "farbe", "y", "weiss");
    const D = [[-13.6, 10.2, 1.72], [-13.4, 9.6, 1.72], [-13.1, 9.1, 1.7], [-12.8, 8.6, 1.68], [-12.4, 8.1, 1.66], [-11.9, 7.5, 1.6]];
    D.forEach(([h, v, b], i) => { const z = 1.85 + i * 0.36, bug = [[-b, h], [b, h], [b, v - 1.2], [b * 0.6, v], [-b * 0.6, v], [-b, v - 1.2]]; t.platte(bug, z, z + 0.13, "weiss"); t.platte(bug.map(([x, y]) => [x * 0.96, y > 0 ? y - 0.1 : y + 0.1]), z + 0.13, z + 0.36, "glas"); for (let y = h + 0.5; y < v - 1.4; y += 0.75) for (const s of [1, -1]) t.kasten(s * b * 0.955, s * b * 0.985, y, y + 0.1, z + 0.12, z + 0.37, "weiss"); });
    t.platte([[-1.6, -11.8], [1.6, -11.8], [1.6, 6.2], [0.9, 7.3], [-0.9, 7.3], [-1.6, 6.2]], 4.01, 4.13, "weiss"); t.platte([[-0.8, 0.5], [0.8, 0.5], [0.8, 3.2], [-0.8, 3.2]], 4.13, 4.17, "farbe"); t.kasten(-1.75, 1.75, 6.0, 6.9, 3.35, 3.7, "glas"); t.kasten(-1.2, 1.2, -3.6, -0.6, 4.13, 4.6, "weiss");
    t.quader([[-0.6, -8.8, 4.13], [0.6, -8.8, 4.13], [0.6, -6.4, 4.13], [-0.6, -6.4, 4.13], [-0.45, -9.4, 5.9], [0.45, -9.4, 5.9], [0.45, -7.6, 5.9], [-0.45, -7.6, 5.9]], "farbe"); t.quader([[-0.51, -9.12, 5.0], [0.51, -9.12, 5.0], [0.51, -7.05, 5.0], [-0.51, -7.05, 5.0], [-0.47, -9.28, 5.5], [0.47, -9.28, 5.5], [0.47, -7.32, 5.5], [-0.47, -7.32, 5.5]].map(([x, y, z]) => [x * 1.06, y + (y < -8.5 ? -0.03 : 0.03), z]), "farbe2");
    t.schlauch([[[0.9, -4.6, 4.2], 0.12], [[1.2, -5.4, 5.0], 0.12], [[0.2, -5.9, 5.3], 0.12], [[-1.0, -5.3, 4.9], 0.12], [[-0.9, -4.3, 4.3], 0.12]], "farbe2", 8); for (const s of [1, -1]) for (let y = -9; y < 6; y += 1.9) t.schlauch([[[s * 1.86, y, 1.95], 0.1], [[s * 1.88, y + 0.2, 1.95], 0.17], [[s * 1.88, y + 0.9, 1.95], 0.17], [[s * 1.86, y + 1.1, 1.95], 0.1]], "flamme", 8); t.rohr([0, 5, 4.13], [0, 4.8, 5.6], 0.06, "weiss", 6);
  };
  M.faehre_fracht = (t) => {   // Containerschiff ~ 200 m (Maße in 10 m)
    t.rumpf([[10.5, 0.05, 0.9, 1.0], [9.2, 0.75, 1.1, 0.75], [7, 1.4, 1.15, 0.65], [-8.5, 1.5, 1.15, 0.65], [-10, 1.3, 0.9, 0.85]].map(([a, rx, rz, cz]) => ({ a, rx, rz, cz })), 18, (q) => Math.sin(q) > -0.2 ? "farbe" : "rot", "y", "farbe");
    const F = ["farbe2", "farbe", "weiss", "rot", "jute", "farbe2", "grau", "flamme", "weiss"]; let k = 0;
    for (let y = -4.6; y < 7.4; y += 1.32) { const lagen = y > 6 ? 2 : 3 + (Math.round(y * 3) & 1), br = y > 6 ? 2 : 4; for (let l = 0; l < lagen; l++) for (let i = 0; i < br; i++) { const x = (i - br / 2) * 0.64 + 0.02; t.kasten(x, x + 0.6, y, y + 1.2, 1.72 + l * 0.6, 2.28 + l * 0.6, F[(k = (k * 5 + 3) % 97) % F.length]); } }
    t.kasten(-1.35, 1.35, -7.4, -5.6, 1.7, 4.4, "weiss"); for (const z of [2.3, 2.9, 3.5]) t.kasten(-1.2, 1.2, -7.42, -5.58, z, z + 0.22, "glas"); t.kasten(-1.5, 1.5, -7.2, -5.5, 4.4, 4.5, "weiss"); t.kasten(-1.3, 1.3, -7.1, -5.6, 4.5, 4.95, "glas"); t.kasten(-1.4, 1.4, -7.2, -5.5, 4.95, 5.05, "weiss"); t.kasten(-0.55, 0.55, -8.9, -7.8, 1.7, 4.6, "farbe"); t.kasten(-0.57, 0.57, -8.92, -7.78, 3.7, 4.2, "farbe2"); t.rohr([0, -6.3, 5.05], [0, -6.3, 6.1], 0.06, "weiss", 6); t.rohr([0, 9.0, 1.6], [0, 9.0, 2.9], 0.05, "weiss", 6);
  };
  // ── Luft ──
  const propeller = (t, x, y, z, R, w, n = 2) => { t.schlauch([[[x, y + 0.16, z], 0.02], [[x, y + 0.08, z], 0.1], [[x, y - 0.06, z], 0.15]], "farbe2", 10); for (let i = 0; i < n; i++) { const a = w + i / n * 2 * PI, d = [Math.cos(a), 0, Math.sin(a)]; t.blatt([x + d[0] * R / 2, y, z + d[2] * R / 2], d, R, 0.13, 0.05, "dunkel", norm(kreuz(d, [0, 1, 0]))); } };
  M.flugzeug_klein = (t, p) => {   // Sportflugzeug (Hochdecker) ~ 8,3 m
    t.schlauch([[[0, 2.75, 1.35], 0.3, 0.3], [[0, 2.4, 1.36], 0.48, 0.42], [[0, 1.5, 1.42], 0.56, 0.5], [[0, 0.6, 1.5], 0.58, 0.62], [[0, -0.6, 1.5], 0.55, 0.6], [[0, -1.8, 1.55], 0.36, 0.4], [[0, -4.6, 1.75], 0.12, 0.16]], "weiss", 16);
    t.schlauch([[[0, 1.62, 1.62], 0.42, 0.24], [[0, 1.02, 1.86], 0.56, 0.32], [[0, -0.5, 1.88], 0.55, 0.3], [[0, -1.3, 1.78], 0.4, 0.22]], "glas", 16); for (const s of [1, -1]) { t.fluegel(s * 0.4, 1.15, -0.45, 2.2, 0.24, s * 3.4, 1.12, -0.42, 2.3, 0.2, "weiss"); t.fluegel(s * 3.4, 1.12, -0.42, 2.3, 0.2, s * 5.4, 0.92, -0.2, 2.38, 0.12, "farbe"); t.rohr([s * 0.5, 0.45, 1.08], [s * 2.6, 0.4, 2.2], 0.045, "weiss", 6); t.fluegel(0, -3.95, -4.75, 1.78, 0.1, s * 1.65, -4.1, -4.75, 1.78, 0.07, "farbe");
      t.rohr([s * 0.35, 0.1, 1.05], [s * 1.15, 0.05, 0.3], 0.05, "weiss", 6); t.rad(s * 1.2, 0.05, 0.24, 0.24, 0.16); t.schlauch([[[s * 0.45, 2.2, 1.3], 0.05, 0.05], [[s * 0.57, 1.2, 1.32], 0.05, 0.07], [[s * 0.57, -0.4, 1.4], 0.05, 0.07], [[s * 0.35, -2.0, 1.55], 0.05, 0.06]], "farbe", 8); t.kugel([s * 5.42, 0.4, 2.38], [0.05, 0.12, 0.05], s > 0 ? "licht" : "rot", 3, 6); }
    t.kasten(-0.45, 0.45, -0.4, 1.12, 2.13, 2.32, "weiss"); t.flosse(1.8, -3.5, -4.75, 0.14, 3.15, -4.35, -4.95, 0.08, "farbe"); t.rohr([0, 2.2, 1.0], [0, 2.25, 0.25], 0.045, "grau", 6); t.rad(0, 2.25, 0.2, 0.2, 0.14); t.kasten(-0.2, 0.2, 2.72, 2.765, 1.12, 1.28, "dunkel"); propeller(t, 0, 2.86, 1.36, 0.95, p * 2 * PI);
  };
  M.flugzeug_doppel = (t, p) => {   // Doppeldecker ~ 7 m, offenes Cockpit, Sternmotor
    t.schlauch([[[0, 2.2, 1.3], 0.5, 0.5], [[0, 1.9, 1.3], 0.52, 0.52], [[0, 1.2, 1.32], 0.5, 0.52], [[0, 0, 1.34], 0.45, 0.5], [[0, -1.6, 1.4], 0.3, 0.34], [[0, -3.7, 1.55], 0.08, 0.14]], "farbe", 16); t.rohr([0, 2.2, 1.3], [0, 2.26, 1.3], 0.42, "dunkel", 16); for (let i = 0; i < 7; i++) { const a = i / 7 * 2 * PI; t.rohr([Math.cos(a) * 0.12, 2.28, 1.3 + Math.sin(a) * 0.12], [Math.cos(a) * 0.4, 2.28, 1.3 + Math.sin(a) * 0.4], 0.06, "grau", 6); }
    for (const s of [1, -1]) { t.fluegel(0, 1.55, 0.35, 2.75, 0.14, s * 4.2, 1.35, 0.2, 2.8, 0.1, "farbe2"); t.fluegel(s * 0.3, 1.05, -0.1, 1.0, 0.14, s * 3.9, 0.9, -0.2, 1.12, 0.1, "farbe2"); for (const y of [1.2, 0.4]) { t.rohr([s * 3.0, y - 0.45, 1.12], [s * 3.1, y, 2.73], 0.035, "holz", 6); t.rohr([s * 0.35, y, 1.75], [s * 0.6, y, 2.7], 0.03, "holz", 6); } t.rohr([s * 0.6, 0.9, 2.68], [s * 3.0, 0.4, 1.15], 0.009, "grau", 3); t.rohr([s * 3.1, 0.9, 2.72], [s * 0.45, 0.4, 1.08], 0.009, "grau", 3);
      t.fluegel(0, -2.95, -3.75, 1.56, 0.08, s * 1.35, -3.15, -3.75, 1.56, 0.06, "farbe2"); t.rohr([s * 0.3, 1.2, 0.9], [s * 0.75, 1.3, 0.32], 0.04, "farbe", 6); t.rad(s * 0.8, 1.3, 0.3, 0.3, 0.13); }
    t.flosse(1.55, -2.9, -3.75, 0.1, 2.5, -3.35, -3.95, 0.07, "farbe2"); t.rohr([-0.8, 1.3, 0.3], [0.8, 1.3, 0.3], 0.03, "dunkel", 6); t.kugel([0, -0.55, 1.8], [0.28, 0.4, 0.08], "dunkel", 4, 12); t.quader([[-0.2, -0.12, 1.82], [0.2, -0.12, 1.82], [0.2, -0.15, 1.82], [-0.2, -0.15, 1.82], [-0.15, -0.28, 2.05], [0.15, -0.28, 2.05], [0.15, -0.31, 2.05], [-0.15, -0.31, 2.05]], "glas");
    const m = t.mensch({ y: -0.6, sitz: 1.2, neig: 2, beine: [1, -1].map((s) => ({ ziel: [s * 0.1, -0.05, 1.25] })), arme: [1, -1].map((s) => ({ ziel: [s * 0.1, -0.25, 1.5] })), kleid: "holz", kopf: "helm", helm: "holz" }); brille(t, m); t.schlauch([[[0, m.kopf[1] - 0.05, m.kopf[2] - 0.13], 0.07], [[0.08, m.kopf[1] - 0.4, m.kopf[2] - 0.08], 0.06, 0.03], [[-0.03, m.kopf[1] - 0.85, m.kopf[2] - 0.14], 0.05, 0.02]], "weiss", 8); propeller(t, 0, 2.42, 1.3, 1.05, p * 2 * PI);
  };
  M.flugzeug_segel = (t) => {   // Segelflugzeug: 15 m Spannweite, T-Leitwerk
    t.schlauch([[[0, 2.3, 0.9], 0.05, 0.05], [[0, 1.9, 0.92], 0.22, 0.24], [[0, 1.0, 0.98], 0.33, 0.4], [[0, 0, 1.0], 0.3, 0.38], [[0, -1.0, 1.02], 0.16, 0.2], [[0, -4.2, 1.1], 0.08, 0.1]], "weiss", 16); t.schlauch([[[0, 1.85, 1.0], 0.12, 0.12], [[0, 1.3, 1.16], 0.26, 0.24], [[0, 0.5, 1.22], 0.28, 0.26], [[0, 0.1, 1.2], 0.18, 0.17]], "glas", 14);
    for (const s of [1, -1]) { t.fluegel(0, 0.25, -0.6, 1.3, 0.13, s * 4.6, 0.12, -0.5, 1.42, 0.09, "weiss"); t.fluegel(s * 4.6, 0.12, -0.5, 1.42, 0.09, s * 7.2, -0.1, -0.42, 1.6, 0.05, "farbe"); t.quader([[s * 7.2, -0.1, 1.58], [s * 7.2, -0.42, 1.58], [s * 7.23, -0.42, 1.62], [s * 7.23, -0.1, 1.62], [s * 7.3, -0.3, 1.95], [s * 7.3, -0.48, 1.95], [s * 7.33, -0.48, 1.95], [s * 7.33, -0.3, 1.95]], "farbe2"); t.fluegel(0, -4.0, -4.5, 2.25, 0.07, s * 1.35, -4.12, -4.45, 2.28, 0.05, "farbe"); }
    t.flosse(1.1, -3.7, -4.45, 0.1, 2.25, -4.0, -4.55, 0.07, "weiss"); t.rohr([-0.05, 0.25, 0.62], [0.05, 0.25, 0.62], 0.16, "reifen", 12);
  };
  M.gleitschirm_drachen = (t, p, r = 0) => {   // Hängegleiter ~ 10 m Spannweite, Pilot liegt
    const N = [0, 1.55, 2.5], K = [0, -1.55, 2.42], sw = Math.sin(2 * PI * p) * 0.05 * (1 - r);
    for (const s of [1, -1]) { const S = [s * 4.9, -0.75, 2.62], n = 8; let v0 = N, h0 = K;
      for (let i = 1; i <= n; i++) { const u = i / n, v1 = lin(N, S, u), h1 = [s * 4.9 * u, lin(K, S, u)[1] - 0.05 - 0.25 * Math.sin(PI * u), lin(K, S, u)[2] + (i % 2 ? 0.05 : 0)], m0 = lin(v0, h0, 0.4), m1 = lin(v1, h1, 0.4); m0[2] += 0.17 * (1 - (i - 1) / n); m1[2] += 0.17 * (1 - u);
        for (const [mz, d] of [[-9, 0], [14, -0.025]]) { const q = (a) => [a[0], a[1], a[2] + d]; const rl = i > 6 ? "farbe2" : "farbe"; t.viereck(q(v0), q(v1), q(m1), q(m0), rl, [0, 0, mz]); t.viereck(q(m0), q(m1), q(h1), q(h0), i > 6 ? "farbe2" : i < 3 ? "weiss" : "farbe", [0, 0, mz]); } v0 = v1; h0 = h1; }
      t.rohr(N, S, 0.035, "dunkel", 6); t.rohr([0, 0.15, 2.4], [s * 0.72, 0.42, 0.95], 0.022, "grau", 6); t.rohr([s * 0.72, 0.42, 0.95], [s * 2.6, 0.15, 2.5], 0.008, "grau", 3); t.rohr([s * 0.72, 0.42, 0.95], [0, 1.45, 2.45], 0.008, "grau", 3); t.rohr([s * 0.72, 0.42, 0.95], [0, -1.5, 2.4], 0.008, "grau", 3); }
    t.rohr(N, K, 0.032, "grau", 6); t.rohr([-2.6, 0.15, 2.48], [2.6, 0.15, 2.48], 0.026, "grau", 6); t.rohr([-0.72, 0.42, 0.95], [0.72, 0.42, 0.95], 0.022, "dunkel", 8);
    const m = gruppe(t, { x: sw }, (k) => k.mensch({ y: -0.72, sitz: 1.2, neig: 80, beine: [1, -1].map((s) => ({ ziel: [s * 0.07, -1.6, 1.22] })), arme: [1, -1].map((s) => ({ ziel: [s * 0.27, 0.4, 0.97] })), kleid: "farbe2", hose: "dunkel", kopf: "helm", helm: "weiss" })); t.schlauch([[[sw, -0.45, 1.2], 0.2, 0.14], [[sw, -1.0, 1.21], 0.19, 0.15], [[sw, -1.65, 1.23], 0.12, 0.12], [[sw, -1.78, 1.24], 0.06, 0.07]], "dunkel", 12); t.rohr([sw, -0.45, 1.3], [0, 0.1, 2.42], 0.014, "dunkel", 4); t.rohr([sw, -0.95, 1.32], [0, 0.05, 2.42], 0.01, "dunkel", 4);
  };
  // ── Schiene ──
  M.zug_dampf = (t, p) => {   // Dampflok mit Tender ~ 15 m, Treibstange läuft um, Dampf
    const w = -p * 2 * PI; for (const s of [1, -1]) { const zap = [];
      for (const [y, R] of [[5.6, 0.42], [2.9, 0.75], [1.2, 0.75], [-0.5, 0.75], [-4.4, 0.45], [-5.6, 0.45], [-7.0, 0.45]]) { const g0 = R > 0.7; t.rohr([s * 0.68, y, R], [s * 0.8, y, R], R, "dunkel", 20); t.rohr([s * 0.8, y, R], [s * 0.815, y, R], R * 0.86, "rot", 20); for (let k = 0; k < 6; k++) { const a = w * 0.75 / R + k / 6 * 2 * PI; t.rohr([s * 0.825, y, R], [s * 0.825, y + Math.cos(g0 ? w + k / 6 * 2 * PI : a) * R * 0.8, R + Math.sin(g0 ? w + k / 6 * 2 * PI : a) * R * 0.8], 0.04, "dunkel", 4); } if (g0) { const z = [s * 0.93, y + Math.cos(w + (s > 0 ? 0 : PI / 2)) * 0.34, R + Math.sin(w + (s > 0 ? 0 : PI / 2)) * 0.34]; t.rohr([s * 0.82, z[1], z[2]], [s * 0.96, z[1], z[2]], 0.07, "grau", 8); zap.push(z); } }
      t.rohr(zap[0], zap[2], 0.055, "grau", 6); t.rohr([s * 1.0, zap[1][1], zap[1][2]], [s * 1.0, 4.4, 0.8], 0.055, "grau", 6); t.rohr([s * 1.0, 4.4, 0.8], [s * 1.0, 5.2, 0.8], 0.035, "grau", 6); t.rohr([s * 1.0, 5.0, 0.82], [s * 1.0, 6.0, 0.82], 0.3, "dunkel", 14); t.kasten(s * 0.62, s * 1.15, -1.6, 4.9, 1.6, 1.68, "rot"); for (const y of [6.72, -8.05]) t.rohr([s * 0.75, y - 0.2, 0.95], [s * 0.75, y + 0.2, 0.95], 0.16, "dunkel", 10); t.kugel([s * 0.75, 6.55, 1.35], [0.13, 0.1, 0.13], "licht", 5, 10); }
    t.kasten(-0.62, 0.62, -2.9, 6.3, 0.95, 1.25, "rot"); t.kasten(-1.2, 1.2, 6.3, 6.5, 0.75, 1.15, "rot"); t.rohr([0, -1.4, 2.35], [0, 6.0, 2.35], 0.78, "farbe", 20); t.rohr([0, 6.0, 2.35], [0, 6.12, 2.35], 0.7, "dunkel", 20); t.kugel([0, 6.12, 2.35], [0.6, 0.1, 0.6], "dunkel", 5, 16); for (const y of [0.1, 1.8, 3.5, 4.9]) t.rohr([0, y, 2.35], [0, y + 0.08, 2.35], 0.8, "gold", 20);
    t.rohr([0, 5.4, 3.0], [0, 5.4, 3.95], 0.24, "dunkel", 12, 0.3); t.rohr([0, 5.4, 3.95], [0, 5.4, 4.02], 0.35, "dunkel", 12); for (const [y, r] of [[3.9, 0.36], [2.3, 0.4]]) { t.rohr([0, y, 3.0], [0, y, 3.35], r, "farbe", 14); t.kugel([0, y, 3.35], [r, r, 0.22], "gold", 5, 14); } t.kugel([0, 6.3, 3.3], [0.17, 0.12, 0.17], "licht", 5, 10);
    t.kasten(-1.2, 1.2, -3.1, -1.4, 1.25, 2.6, "farbe"); for (const s of [1, -1]) { t.kasten(s * 1.1, s * 1.2, -1.6, -1.4, 2.6, 3.5, "farbe"); t.kasten(s * 1.1, s * 1.2, -3.1, -2.9, 2.6, 3.5, "farbe"); t.kasten(s * 0.35, s * 0.95, -1.43, -1.385, 2.75, 3.3, "glas"); } t.kasten(-1.2, 1.2, -1.42, -1.4, 2.6, 3.5, "farbe"); t.schlauch([[[0, -3.5, 3.45], 1.32, 0.3], [[0, -1.1, 3.45], 1.32, 0.3]], "dunkel", 16);
    t.kasten(-0.62, 0.62, -8.0, -3.6, 0.85, 1.1, "rot"); t.kasten(-1.2, 1.2, -7.9, -3.7, 1.1, 2.7, "farbe"); t.kasten(-1.215, 1.215, -7.6, -4.0, 1.4, 1.5, "gold"); for (let i = 0; i < 9; i++) t.kugel([((i * 37) % 9 - 4) * 0.2, -7.2 + i * 0.38, 2.72 + ((i * 5) % 3) * 0.08], [0.42, 0.42, 0.28], "dunkel", 3, 6);
    for (let i = 0; i < 5; i++) { const u = ((i + p) % 5) / 5; t.kugel([Math.sin(i * 2.1) * 0.25 * u, 5.3 - u * 5.2, 4.25 + u * 1.35], [0.24 + u * 0.55, 0.3 + u * 0.7, 0.22 + u * 0.42], "weiss", 5, 10); }
  };
  M.zug_tram = (t, p) => {   // Straßenbahn ~ 18 m, drei Glieder, Stromabnehmer
    for (const [a, b, kopf] of [[3.1, 8.7, 1], [-2.7, 2.7, 0], [-8.7, -3.1, -1]]) { const v = kopf > 0 ? b - 1.1 : b, h = kopf < 0 ? a + 1.1 : a;
      t.kasten(-1.15, 1.15, h, v, 0.3, 1.25, "farbe"); t.kasten(-1.13, 1.13, h, v, 1.25, 2.45, "glas"); t.kasten(-1.15, 1.15, h, v, 2.45, 3.05, "weiss"); t.kasten(-0.85, 0.85, h + 0.4, v - 0.4, 3.05, 3.3, "grau"); for (let y = h; y < v - 0.1; y += 1.15) t.kasten(-1.15, 1.15, y, y + 0.14, 1.25, 2.45, "weiss"); t.kasten(-1.165, 1.165, h, v, 1.06, 1.2, "farbe2"); for (const s of [1, -1]) t.kasten(s * 1.13, s * 1.175, (h + v) / 2 - 0.65, (h + v) / 2 + 0.65, 0.42, 2.45, "dunkel"); for (const s of [1, -1]) t.kasten(s * 1.13, s * 1.185, (h + v) / 2 - 0.02, (h + v) / 2 + 0.02, 0.42, 2.45, "grau");
      if (kopf) { const y0 = kopf > 0 ? v : h, k = kopf; t.quader([[-1.15, y0, 0.3], [1.15, y0, 0.3], [0.9, y0 + k * 1.1, 0.35], [-0.9, y0 + k * 1.1, 0.35], [-1.15, y0, 1.25], [1.15, y0, 1.25], [0.88, y0 + k * 1.05, 1.2], [-0.88, y0 + k * 1.05, 1.2]], "farbe"); t.quader([[-1.13, y0, 1.25], [1.13, y0, 1.25], [0.86, y0 + k * 1.03, 1.2], [-0.86, y0 + k * 1.03, 1.2], [-1.1, y0, 2.55], [1.1, y0, 2.55], [0.8, y0 + k * 0.45, 2.55], [-0.8, y0 + k * 0.45, 2.55]], "glas"); t.quader([[-1.15, y0, 2.55], [1.15, y0, 2.55], [0.84, y0 + k * 0.5, 2.55], [-0.84, y0 + k * 0.5, 2.55], [-1.1, y0, 3.05], [1.1, y0, 3.05], [0.8, y0 + k * 0.25, 3.0], [-0.8, y0 + k * 0.25, 3.0]], "weiss"); for (const s of [1, -1]) t.kugel([s * 0.62, y0 + k * 1.08, 0.75], [0.16, 0.05, 0.1], k > 0 ? "licht" : "rot", 4, 10); t.kasten(-0.5, 0.5, y0 + k * 0.42, y0 + k * 0.5, 2.62, 2.85, "flamme"); }
      for (const y of kopf ? [(a + b) / 2 - 0.55, (a + b) / 2 + 0.55].map((q) => q - kopf * 0.9) : [-0.6, 0.6]) for (const s of [1, -1]) t.rad(s * 0.82, y, 0.3, 0.3, 0.12, "grau", -p * 2 * PI); }
    for (const y of [2.9, -2.9]) for (let i = 0; i < 3; i++) t.kasten(-1.05 + (i % 2) * 0.06, 1.05 - (i % 2) * 0.06, y - 0.22 + i * 0.15, y - 0.09 + i * 0.15, 0.4, 2.95, "dunkel");
    for (const s of [1, -1]) { t.rohr([s * 0.45, -0.5, 3.3], [s * 0.4, 0.45, 3.85], 0.03, "rot", 6); t.rohr([s * 0.4, 0.45, 3.85], [s * 0.45, -0.35, 4.4], 0.025, "rot", 6); } t.rohr([-0.75, -0.35, 4.42], [0.75, -0.35, 4.42], 0.035, "dunkel", 6);
  };
  // ── Straße ──
  M.bus_doppel = (t, p) => {   // Doppeldeckerbus ~ 11 m
    for (const s of [1, -1]) for (const y of [3.3, -3.2]) { t.rad(s * 1.1, y, 0.5, 0.5, 0.3, "grau", -p * 2 * PI); radkasten(t, s, 1.25, y, 0.5, 0.35); }
    t.kasten(-1.25, 1.25, -5.4, 5.2, 0.35, 1.2, "farbe"); t.kasten(-1.24, 1.24, -5.38, 5.18, 1.2, 2.1, "glas"); t.kasten(-1.25, 1.25, -5.4, 5.2, 2.1, 2.75, "farbe"); t.kasten(-1.24, 1.24, -5.38, 5.18, 2.75, 3.6, "glas"); t.kasten(-1.25, 1.25, -5.4, 5.2, 3.6, 3.95, "farbe"); t.schlauch([[[0, -5.35, 3.92], 1.18, 0.2], [[0, 5.15, 3.92], 1.18, 0.2]], "weiss", 14); t.kasten(-1.265, 1.265, -5.42, 5.22, 2.36, 2.46, "gold");
    for (let y = -5.4; y < 5.2; y += 1.5) { t.kasten(-1.25, 1.25, y, y + 0.13, 1.2, 2.1, "farbe"); t.kasten(-1.25, 1.25, y, y + 0.13, 2.75, 3.6, "farbe"); }
    for (const s of [1, -1]) for (const z of [1.2, 2.75]) t.kasten(s * 1.08, s * 1.255, 5.05, 5.21, z, z + 0.9, "farbe"); t.kasten(-1.1, 1.1, 5.19, 5.24, 1.2, 2.1, "glas"); t.kasten(-1.1, 1.1, 5.19, 5.24, 2.75, 3.6, "glas"); t.kasten(-0.75, 0.75, 5.2, 5.25, 2.2, 2.6, "dunkel"); t.kasten(-0.6, 0.6, 5.24, 5.262, 2.3, 2.5, "flamme"); t.kasten(-0.9, 0.9, 5.19, 5.24, 0.6, 0.95, "dunkel"); t.kasten(-1.27, 1.27, 5.1, 5.32, 0.35, 0.55, "dunkel"); t.kasten(-1.0, 1.0, -5.43, -5.39, 2.8, 3.5, "glas"); t.kasten(-0.9, 0.9, -5.43, -5.39, 0.6, 1.1, "dunkel");
    for (const s of [1, -1]) { t.kugel([s * 1.03, 5.22, 0.78], [0.14, 0.06, 0.12], "licht", 5, 10); t.kasten(s * 1.0, s * 1.2, -5.44, -5.38, 1.0, 1.5, "rot"); t.rohr([s * 1.25, 5.0, 2.0], [s * 1.5, 5.35, 1.95], 0.03, "dunkel", 5); t.kasten(s * 1.44, s * 1.56, 5.3, 5.38, 1.6, 2.0, "dunkel"); } t.kasten(-1.285, -1.24, -5.1, -4.1, 0.4, 2.1, "dunkel"); t.kasten(-1.285, -1.24, 3.95, 4.95, 0.4, 2.1, "dunkel");
  };
  M.auto_lkw = (t, p) => {   // Sattelzug ~ 14 m
    const dr = -p * 2 * PI; for (const s of [1, -1]) { for (const y of [5.4, 2.0, -4.0, -5.15, -6.3]) t.rad(s * 1.05, y, 0.5, 0.5, 0.32, "grau", dr); radkasten(t, s, 1.23, 5.4, 0.5, 0.5); t.kasten(s * 0.8, s * 1.22, 2.75, 4.5, 0.5, 1.05, "grau"); t.kasten(s * 1.18, s * 1.24, -3.1, 1.0, 0.55, 1.1, "grau"); }
    t.kasten(-0.5, 0.5, -7.0, 6.2, 0.62, 0.95, "dunkel"); t.kasten(-1.27, 1.27, -7.2, 3.5, 1.15, 3.9, "weiss"); t.kasten(-1.285, 1.285, -7.0, 3.3, 1.75, 2.15, "farbe2"); t.kasten(-1.285, 1.285, -7.0, 3.3, 2.3, 3.2, "farbe"); t.kasten(-1.29, 1.29, -7.21, 3.51, 1.15, 1.25, "dunkel"); for (const x of [-0.62, 0.62]) t.rohr([x, -7.23, 1.3], [x, -7.23, 3.8], 0.03, "grau", 5); t.kasten(-0.015, 0.015, -7.215, -7.19, 1.25, 3.9, "dunkel");
    t.quader([[-1.23, 4.0, 0.95], [1.23, 4.0, 0.95], [1.23, 6.35, 0.95], [-1.23, 6.35, 0.95], [-1.23, 4.0, 2.0], [1.23, 4.0, 2.0], [1.23, 6.33, 2.0], [-1.23, 6.33, 2.0]], "farbe"); t.quader([[-1.2, 4.75, 2.0], [1.2, 4.75, 2.0], [1.2, 6.32, 2.0], [-1.2, 6.32, 2.0], [-1.18, 4.75, 2.95], [1.18, 4.75, 2.95], [1.18, 6.12, 2.95], [-1.18, 6.12, 2.95]], "glas"); t.kasten(-1.23, 1.23, 4.0, 4.76, 2.0, 2.95, "farbe"); for (const s of [1, -1]) t.quader([[s * 1.14, 6.26, 2.0], [s * 1.235, 6.26, 2.0], [s * 1.235, 6.345, 2.0], [s * 1.14, 6.345, 2.0], [s * 1.12, 6.06, 2.96], [s * 1.215, 6.06, 2.96], [s * 1.215, 6.14, 2.96], [s * 1.12, 6.14, 2.96]], "farbe");
    t.quader([[-1.23, 4.0, 2.95], [1.23, 4.0, 2.95], [1.23, 6.2, 2.95], [-1.23, 6.2, 2.95], [-1.15, 4.0, 3.85], [1.15, 4.0, 3.85], [1.1, 5.0, 3.85], [-1.1, 5.0, 3.85]], "farbe"); t.kasten(-1.25, 1.25, 6.15, 6.48, 0.42, 0.98, "dunkel"); for (let z = 1.15; z < 1.9; z += 0.2) t.kasten(-0.85, 0.85, 6.33, 6.375, z, z + 0.1, "dunkel"); t.kasten(-0.27, 0.27, 6.47, 6.5, 0.5, 0.62, "weiss");
    for (const s of [1, -1]) { t.kasten(s * 0.75, s * 1.15, 6.42, 6.5, 0.7, 0.88, "licht"); t.kasten(s * 1.3, s * 1.45, 6.1, 6.25, 1.95, 2.75, "dunkel"); t.rohr([s * 1.2, 6.15, 2.8], [s * 1.4, 6.18, 2.8], 0.03, "dunkel", 5); t.kasten(s * 0.7, s * 1.15, -7.23, -7.18, 0.95, 1.12, "rot"); t.rohr([s * 1.05, 3.8, 1.0], [s * 1.05, 3.8, 3.5], 0.08, "grau", 8); } t.kasten(-1.15, 1.15, 6.0, 6.35, 2.98, 3.06, "dunkel");
  };
  M.auto_traktor = (t, p) => {   // Traktor ~ 4,4 m
    const dr = -p * 2 * PI; for (const s of [1, -1]) { for (const [y, R, b, x] of [[-0.95, 0.88, 0.48, 0.9], [1.5, 0.55, 0.34, 0.85]]) { t.rad(s * x, y, R, R, b, "gold", dr); for (let k = 0; k < 18; k++) { const a = dr + k / 18 * 2 * PI, c = Math.cos(a), n = Math.sin(a), q = k % 2 ? 1 : -1; t.rohr([s * x - b * 0.45 * q, y + c * (R + 0.01), R + n * (R + 0.01)], [s * x, y + Math.cos(a + 0.1) * (R + 0.01), R + Math.sin(a + 0.1) * (R + 0.01)], 0.045, "reifen", 4); } }
      gruppe(t, { x: s * 0.9 }, (k) => { const n = 7, R1 = 0.98, R2 = 1.03; for (let i = 0; i < n; i++) { const a = (35 + i * 18) * PI / 180, b = (35 + (i + 1) * 18) * PI / 180, q = (x, w, R) => [x, -0.95 + Math.cos(w) * R, 0.88 + Math.sin(w) * R]; k.quader([q(-0.27, a, R1), q(0.27, a, R1), q(0.27, b, R1), q(-0.27, b, R1), q(-0.27, a, R2), q(0.27, a, R2), q(0.27, b, R2), q(-0.27, b, R2)], "farbe"); } });
      t.kasten(s * 0.33, s * 0.375, 0.7, 2.0, 1.08, 1.4, "dunkel"); t.kugel([s * 0.2, 2.18, 1.3], [0.09, 0.05, 0.09], "licht", 5, 10); t.rohr([s * 0.3, 0.15, 0.8], [s * 0.68, 0.12, 0.45], 0.03, "dunkel", 5); }
    t.kasten(-0.25, 0.25, -1.4, 2.0, 0.6, 1.0, "dunkel"); t.schlauch([[[0, 0.45, 1.25], 0.36, 0.34], [[0, 1.6, 1.25], 0.35, 0.33], [[0, 2.05, 1.2], 0.32, 0.29], [[0, 2.16, 1.17], 0.26, 0.23]], "farbe", 14); t.kasten(-0.2, 0.2, 2.14, 2.19, 0.98, 1.32, "dunkel"); t.rohr([0.25, 1.4, 1.5], [0.25, 1.4, 2.25], 0.045, "dunkel", 8); t.rohr([0.25, 1.4, 1.75], [0.25, 1.4, 2.1], 0.075, "dunkel", 8); t.kasten(-0.5, 0.5, -1.2, 0.5, 0.95, 1.05, "dunkel");
    t.quader([[-0.58, -1.35, 1.6], [0.58, -1.35, 1.6], [0.6, 0.45, 1.6], [-0.6, 0.45, 1.6], [-0.56, -1.2, 2.55], [0.56, -1.2, 2.55], [0.56, 0.25, 2.55], [-0.56, 0.25, 2.55]], "glas"); t.quader([[-0.6, -1.35, 1.0], [0.6, -1.35, 1.0], [0.6, 0.45, 1.0], [-0.6, 0.45, 1.0], [-0.6, -1.37, 1.6], [0.6, -1.37, 1.6], [0.61, 0.47, 1.6], [-0.61, 0.47, 1.6]], "farbe"); for (const s of [1, -1]) { t.rohr([s * 0.59, 0.46, 1.6], [s * 0.56, 0.26, 2.55], 0.04, "dunkel", 6); t.rohr([s * 0.59, -1.36, 1.6], [s * 0.56, -1.21, 2.55], 0.04, "dunkel", 6); t.kugel([s * 0.45, 0.35, 2.62], [0.07, 0.05, 0.05], "licht", 4, 8); } t.kasten(-0.68, 0.68, -1.35, 0.4, 2.55, 2.66, "farbe2"); t.rohr([-0.45, -1.0, 2.66], [-0.45, -1.0, 2.82], 0.06, "flamme", 8); t.kasten(-0.35, 0.35, -1.75, -1.35, 0.55, 0.62, "dunkel");
  };
  M.auto_quad = (t, p) => {   // Quad ~ 2,1 m mit Fahrer
    const dr = -p * 2 * PI; for (const s of [1, -1]) for (const y of [0.68, -0.62]) { t.rad(s * 0.48, y, 0.31, 0.31, 0.26, "grau", dr); for (let k = 0; k < 14; k++) { const a = dr + k / 14 * 2 * PI; t.rohr([s * 0.48 - 0.12, y + Math.cos(a) * 0.31, 0.31 + Math.sin(a) * 0.31], [s * 0.48 + 0.12, y + Math.cos(a) * 0.31, 0.31 + Math.sin(a) * 0.31], 0.024, "reifen", 4); } t.rohr([s * 0.12, y * 0.9, 0.42], [s * 0.38, y, 0.32], 0.025, "grau", 6); t.rohr([s * 0.32, y, 0.38], [s * 0.14, y * 0.92, 0.72], 0.032, "flamme", 8); gruppe(t, { x: s * 0.45 }, (k) => schutzblech(k, y, 0.34, 0.34, y > 0 ? 20 : 40, y > 0 ? 140 : 165, "farbe")); }
    t.kasten(-0.16, 0.16, -0.6, 0.65, 0.3, 0.6, "dunkel"); t.schlauch([[[0, 1.02, 0.62], 0.12, 0.08], [[0, 0.8, 0.76], 0.2, 0.13], [[0, 0.4, 0.82], 0.18, 0.13], [[0, 0.1, 0.8], 0.15, 0.09]], "farbe", 12); t.schlauch([[[0, 0.15, 0.83], 0.11, 0.05], [[0, -0.3, 0.84], 0.17, 0.07], [[0, -0.7, 0.86], 0.14, 0.05]], "dunkel", 12); for (const s of [1, -1]) { t.kugel([s * 0.13, 1.0, 0.72], [0.07, 0.04, 0.05], "licht", 4, 10); t.schlauch([[[0, 0.42, 1.0], 0.016], [[s * 0.2, 0.42, 1.05], 0.016], [[s * 0.4, 0.3, 1.04], 0.02]], "dunkel", 6); t.kasten(s * 0.2, s * 0.42, -0.28, 0.32, 0.3, 0.34, "dunkel"); }
    for (const [a, b] of [[0.72, 1.12], [-1.08, -0.66]]) { for (let i = 0; i < 4; i++) t.rohr([-0.32, a + (b - a) * i / 3, 0.97], [0.32, a + (b - a) * i / 3, 0.97], 0.011, "dunkel", 5); for (const s of [1, -1]) { t.rohr([s * 0.32, a, 0.97], [s * 0.32, b, 0.97], 0.012, "dunkel", 5); t.rohr([s * 0.2, (a + b) / 2, 0.7], [s * 0.24, (a + b) / 2, 0.97], 0.012, "dunkel", 5); } } t.kasten(-0.26, 0.26, -1.04, -0.7, 0.985, 1.2, "farbe2"); t.rohr([0, 1.18, 0.45], [0, 1.18, 0.46], 0.01, "dunkel", 4);
    const m = t.mensch({ y: -0.22, sitz: 0.98, neig: 14, beine: [1, -1].map((s) => ({ ziel: [s * 0.3, 0.1, 0.4] })), arme: [1, -1].map((s) => ({ ziel: [s * 0.36, 0.3, 1.07] })), kleid: "farbe2", hose: "dunkel", kopf: "helm", helm: "weiss", handschuh: "dunkel" }); visier(t, m);
  };
  M.auto_oldtimer = (t, p) => {   // Oldtimer ~ 4,2 m: freie Kotflügel, Trittbretter, stehender Kühler, Weißwandreifen
    const dr = -p * 2 * PI; for (const s of [1, -1]) { for (const y of [1.45, -1.25]) { t.rad(s * 0.72, y, 0.37, 0.37, 0.16, "grau", dr); t.rohr([s * 0.803, y, 0.37], [s * 0.806, y, 0.37], 0.3, "weiss", 18); t.rohr([s * 0.808, y, 0.37], [s * 0.813, y, 0.37], 0.2, "farbe2", 16); t.kugel([s * 0.815, y, 0.37], [0.03, 0.07, 0.07], "grau", 4, 8); }
      t.schlauch([[[s * 0.72, 2.02, 0.42], 0.1, 0.03], [[s * 0.72, 1.9, 0.68], 0.15, 0.05], [[s * 0.72, 1.5, 0.84], 0.17, 0.05], [[s * 0.72, 1.05, 0.74], 0.16, 0.05], [[s * 0.72, 0.65, 0.42], 0.15, 0.04], [[s * 0.72, 0.35, 0.33], 0.15, 0.03]], "dunkel", 10); t.schlauch([[[s * 0.72, -0.55, 0.34], 0.15, 0.03], [[s * 0.72, -0.78, 0.6], 0.16, 0.05], [[s * 0.72, -1.2, 0.84], 0.17, 0.05], [[s * 0.72, -1.65, 0.7], 0.16, 0.05], [[s * 0.72, -1.85, 0.42], 0.12, 0.03]], "dunkel", 10); t.kasten(s * 0.58, s * 0.88, -0.6, 0.42, 0.3, 0.345, "dunkel");
      t.rohr([s * 0.48, 1.72, 0.95], [s * 0.48, 1.88, 0.95], 0.15, "grau", 14); t.rohr([s * 0.48, 1.88, 0.95], [s * 0.48, 1.9, 0.95], 0.13, "licht", 14); t.kugel([s * 0.62, -1.88, 0.7], [0.05, 0.03, 0.05], "rot", 4, 8); t.kasten(s * 0.655, s * 0.672, -0.35, 0.5, 0.65, 0.67, "grau"); }
    t.quader([[-0.3, 0.7, 0.45], [0.3, 0.7, 0.45], [0.24, 1.8, 0.45], [-0.24, 1.8, 0.45], [-0.42, 0.7, 1.12], [0.42, 0.7, 1.12], [0.27, 1.8, 1.08], [-0.27, 1.8, 1.08]], "farbe"); t.schlauch([[[0, 0.68, 1.1], 0.4, 0.07], [[0, 1.8, 1.06], 0.26, 0.06]], "farbe", 10); t.kasten(-0.27, 0.27, 1.78, 1.88, 0.45, 1.12, "grau"); t.kasten(-0.22, 0.22, 1.86, 1.89, 0.5, 1.03, "dunkel"); for (let i = -3; i <= 3; i++) t.kasten(i * 0.06 - 0.008, i * 0.06 + 0.008, 1.88, 1.9, 0.5, 1.03, "grau"); t.rohr([0, 1.83, 1.12], [0, 1.83, 1.24], 0.02, "grau", 6);
    t.quader([[-0.64, -1.55, 0.42], [0.64, -1.55, 0.42], [0.6, 0.72, 0.42], [-0.6, 0.72, 0.42], [-0.66, -1.6, 1.15], [0.66, -1.6, 1.15], [0.62, 0.72, 1.15], [-0.62, 0.72, 1.15]], "farbe"); t.quader([[-0.63, -1.48, 1.15], [0.63, -1.48, 1.15], [0.6, 0.66, 1.15], [-0.6, 0.66, 1.15], [-0.58, -1.35, 1.62], [0.58, -1.35, 1.62], [0.56, 0.5, 1.62], [-0.56, 0.5, 1.62]], "glas"); for (const s of [1, -1]) for (const [y, y2] of [[0.6, 0.45], [-0.32, -0.32], [-1.4, -1.27]]) t.quader([[s * 0.58, y - 0.06, 1.15], [s * 0.65, y - 0.06, 1.15], [s * 0.65, y + 0.06, 1.15], [s * 0.58, y + 0.06, 1.15], [s * 0.53, y2 - 0.06, 1.63], [s * 0.6, y2 - 0.06, 1.63], [s * 0.6, y2 + 0.06, 1.63], [s * 0.53, y2 + 0.06, 1.63]], "farbe");
    t.schlauch([[[0, 0.6, 1.63], 0.5, 0.03], [[0, 0.4, 1.68], 0.61, 0.07], [[0, -1.25, 1.68], 0.62, 0.08], [[0, -1.45, 1.6], 0.5, 0.05]], "farbe2", 14); t.kasten(-0.7, 0.7, 2.06, 2.12, 0.42, 0.5, "grau"); t.kasten(-0.68, 0.68, -1.96, -1.9, 0.42, 0.5, "grau"); t.rohr([0, -1.62, 0.85], [0, -1.78, 0.82], 0.33, "reifen", 18); t.rohr([0, -1.78, 0.82], [0, -1.79, 0.82], 0.2, "farbe2", 14);
  };
  // ── Ende Bauformen ──
  function bauen(art, p, r) { const t = new Teile(); (M[art] || M.auto)(t, p || 0, r || 0); return t; }
  /** Netz eines Modells in Phase p (0…1 des Bewegungszyklus, ZYKLUS[art] Sekunden). Bewegte Arten: 48 Stufen je Zyklus zwischengespeichert. */
  /** `ruhe` 0…1 (08.11.2026): 0 = in Bewegung, 1 = Ruhepose; in 8 Stufen zwischengespeichert. */
  function mesh(art, p, ruhe) {
    const bewegt = ZYKLUS[art] != null, stufe = bewegt ? ((Math.round((p || 0) * 48) % 48) + 48) % 48 : 0;
    const rs = bewegt ? Math.max(0, Math.min(8, Math.round((+ruhe || 0) * 8))) : 0, key = art + ":" + stufe + (rs ? ":r" + rs : "");
    if (_cache[key]) return _cache[key];
    if (!_norm[art]) {
      const P = bauen(art, 0).pos, n = P.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[3 * i + k]); hi[k] = Math.max(hi[k], P[3 * i + k]); }
      const luft = LUFT.has(art);
      _norm[art] = { s: 1 / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), c: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, luft ? (lo[2] + hi[2]) / 2 : 0],
                     luft, masse: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
    }
    const N = _norm[art], t = bauen(art, stufe / 48, rs / 8), P = t.pos, n = P.length / 3, pos = new Float32Array(P.length);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) pos[3 * i + k] = (P[3 * i + k] - N.c[k]) * N.s;
    return (_cache[key] = { pos, nor: new Float32Array(t.nor), rolle: t.rolle, luft: N.luft, dreiecke: n / 3, masse: N.masse });
  }

  function rgb(hex, rueck) {
    let h = String(hex || rueck || "#48D6C4").replace("#", "");
    if (h.length === 3) h = h.replace(/(.)/g, "$1$1");
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
  }
  const FEST = { weiss: [0.94, 0.95, 0.96], grau: [0.62, 0.65, 0.68], dunkel: [0.17, 0.19, 0.22], glas: [0.13, 0.19, 0.25], reifen: [0.07, 0.07, 0.08],
                 licht: [1, 0.93, 0.7], rot: [0.85, 0.12, 0.1], holz: [0.55, 0.36, 0.2], haut: [0.93, 0.74, 0.6], fell: [0.45, 0.28, 0.16], segel: [0.97, 0.97, 0.95],
                 haar: [0.3, 0.2, 0.13], schuhe: [0.22, 0.2, 0.19], flamme: [1, 0.62, 0.15],
                 geweih: [0.8, 0.7, 0.54], jute: [0.7, 0.56, 0.36], gold: [0.93, 0.72, 0.22] };
  function farbe(rolle, p) {
    if (rolle === "farbe") return rgb(p && p.farbe, "#48D6C4");
    if (rolle === "farbe2") return rgb(p && p.farbe2, "#FF896B");
    return FEST[rolle] || [0.8, 0.8, 0.8];
  }
  /** Bauformen je Laufpunkt-Form (synchron zu MODELL_FORMEN im Animator) */
  const VARIANTEN = {
    auto: ["auto", "auto_klein", "auto_limousine", "auto_suv", "auto_sport", "auto_cabrio", "auto_pickup", "auto_van", "auto_gelaende", "auto_oldtimer", "auto_quad", "auto_traktor", "auto_lkw"],
    wohnmobil: ["wohnmobil", "wohnmobil_kasten", "wohnmobil_t3"],
    bus: ["bus", "bus_doppel"],
    zug: ["zug", "zug_dampf", "zug_tram"],
    motorrad: ["motorrad", "motorrad_sport", "motorrad_enduro", "motorrad_cross", "motorrad_chopper", "motorrad_roller", "motorrad_gespann"],
    rad: ["rad", "rad_renn", "rad_ebike", "rad_reise", "rad_lasten", "rad_liege", "rad_tandem", "mountainbike"],
    wanderer: ["wanderer", "wanderer_ohne", "wanderer_trekking", "wanderer_nordic", "wanderer_hund", "wanderer_kinderwagen", "wanderer_weihnachtsmann"],
    laeufer: ["laeufer", "laeufer_trail"],
    skates: ["skates", "skates_board", "skates_scooter"],
    rollstuhl: ["rollstuhl", "rollstuhl_handbike"],
    ski: ["ski", "ski_snowboard", "ski_langlauf", "ski_skating", "ski_biathlon", "ski_tour", "ski_schlittschuh"],
    schlitten: ["schlitten", "schlitten_hunde", "schlitten_motor"],
    boot: ["boot", "boot_jetski", "boot_haus"],
    segelboot: ["segelboot", "segelboot_kat"],
    faehre: ["faehre", "faehre_kreuzfahrt", "faehre_fracht"],
    kajak: ["kajak", "kajak_kanadier", "kajak_rudern", "kajak_raft"],
    sup: ["sup", "sup_wind", "sup_kite", "sup_wing"],
    flugzeug: ["flugzeug", "flugzeug_klein", "flugzeug_doppel", "flugzeug_segel"],
    drohne: ["drohne", "drohne_mini", "drohne_fpv", "drohne_race", "drohne_360", "drohne_profi"],
    gleitschirm: ["gleitschirm", "gleitschirm_drachen"],
  };
  const ARTEN = [...Object.values(VARIANTEN).flat(), "expeditionsmobil", "reiter", "hubschrauber", "heissluftballon"];
  const NAMEN = {
    auto: "Auto · Kombi", auto_klein: "Auto · Kleinwagen", auto_limousine: "Auto · Limousine", auto_suv: "Auto · SUV", auto_sport: "Auto · Sportwagen", auto_cabrio: "Auto · Cabrio", auto_pickup: "Auto · Pick-up", auto_van: "Auto · Kleinbus", auto_gelaende: "Auto · Geländewagen", auto_oldtimer: "Auto · Oldtimer", auto_quad: "Auto · Quad", auto_traktor: "Auto · Traktor", auto_lkw: "Auto · Lkw",
    wohnmobil: "Wohnmobil · Alkoven", wohnmobil_kasten: "Wohnmobil · Kastenwagen", wohnmobil_t3: "Wohnmobil · Bus im T3-Stil",
    bus: "Bus · Reisebus", bus_doppel: "Bus · Doppeldecker",
    zug: "Zug · Schnellzug", zug_dampf: "Zug · Dampflok", zug_tram: "Zug · Straßenbahn",
    motorrad: "Motorrad · Tourer", motorrad_sport: "Motorrad · Sportler", motorrad_enduro: "Motorrad · Reise-Enduro", motorrad_cross: "Motorrad · Cross", motorrad_chopper: "Motorrad · Chopper", motorrad_roller: "Motorrad · Motorroller", motorrad_gespann: "Motorrad · Gespann",
    rad: "Rad · Tourenrad", rad_renn: "Rad · Rennrad", rad_ebike: "Rad · E-Bike", rad_reise: "Rad · Reiserad", rad_lasten: "Rad · Lastenrad", rad_liege: "Rad · Liegerad", rad_tandem: "Rad · Tandem", mountainbike: "Rad · Mountainbike",
    wanderer: "zu Fuß · Mit Stock", wanderer_ohne: "zu Fuß · Ohne Stock", wanderer_trekking: "zu Fuß · Trekking", wanderer_nordic: "zu Fuß · Nordic Walking", wanderer_hund: "zu Fuß · Mit Hund", wanderer_kinderwagen: "zu Fuß · Mit Kinderwagen", wanderer_weihnachtsmann: "zu Fuß · Weihnachtsmann",
    laeufer: "Laufen · Läufer", laeufer_trail: "Laufen · Trailläufer",
    skates: "Rollen · Inlineskates", skates_board: "Rollen · Skateboard", skates_scooter: "Rollen · E-Scooter",
    rollstuhl: "Rollstuhl", rollstuhl_handbike: "Rollstuhl · Handbike",
    ski: "Winter · Ski alpin", ski_snowboard: "Winter · Snowboard", ski_langlauf: "Winter · Langlauf klassisch", ski_skating: "Winter · Langlauf Skating", ski_biathlon: "Winter · Biathlon", ski_tour: "Winter · Skitour", ski_schlittschuh: "Winter · Schlittschuh",
    schlitten: "Schlitten · Rentierschlitten", schlitten_hunde: "Schlitten · Hundeschlitten", schlitten_motor: "Schlitten · Motorschlitten",
    boot: "Boot · Motorboot", boot_jetski: "Boot · Jetski", boot_haus: "Boot · Hausboot",
    segelboot: "Segeln · Segelyacht", segelboot_kat: "Segeln · Katamaran",
    faehre: "Schiff · Fähre", faehre_kreuzfahrt: "Schiff · Kreuzfahrtschiff", faehre_fracht: "Schiff · Containerschiff",
    kajak: "Paddeln · Kajak", kajak_kanadier: "Paddeln · Kanadier", kajak_rudern: "Paddeln · Ruderboot", kajak_raft: "Paddeln · Rafting",
    sup: "Board · SUP", sup_wind: "Board · Windsurfen", sup_kite: "Board · Kitesurfen", sup_wing: "Board · Wingsurfen",
    flugzeug: "Flugzeug · Linienflugzeug", flugzeug_klein: "Flugzeug · Sportflugzeug", flugzeug_doppel: "Flugzeug · Doppeldecker", flugzeug_segel: "Flugzeug · Segelflugzeug",
    drohne: "Drohne · Faltdrohne", drohne_mini: "Drohne · Mini mit Schutzkäfig", drohne_fpv: "Drohne · FPV mit Ringen", drohne_race: "Drohne · FPV-Racer", drohne_360: "Drohne · 360°-Drohne", drohne_profi: "Drohne · Profi-Kameradrohne",
    gleitschirm: "Schirm · Gleitschirm", gleitschirm_drachen: "Schirm · Drachenflieger",
    expeditionsmobil: "Expeditionsmobil", reiter: "Reiten", hubschrauber: "Hubschrauber", heissluftballon: "Heißluftballon",
  };
  const LICHT = (() => { const l = [-0.45, 0.55, 0.75], n = Math.hypot(...l); return l.map((x) => x / n); })();   // Ost, Nord, oben
  /** Vorschau als Bild (Auswahlkacheln): Ansicht schräg von vorn rechts oben, Maler-Verfahren (hinten zuerst), Licht wie
   *  im Studio. `p` = { farbe, farbe2, phase, ruhe }. Ergebnis: Canvas `px` × `px`, durchsichtiger Grund. */
  const _vorschauCache = new Map();
  function vorschau(art, px, p) {
    const ph = (p && +p.phase) || 0, ru = (p && +p.ruhe) || 0;
    const key = art + "|" + px + "|" + (p && p.farbe) + "|" + (p && p.farbe2) + "|" + ph + "|" + ru;
    if (_vorschauCache.has(key)) return _vorschauCache.get(key);
    const t = mesh(art, ph, ru), n = t.pos.length / 3, gier = 35 * PI / 180, kipp = 24 * PI / 180;
    const cg = Math.cos(gier), sg = Math.sin(gier), ck = Math.cos(kipp), sk = Math.sin(kipp);
    const sicht = (x, y, z) => { const x1 = x * cg + y * sg, y1 = -x * sg + y * cg; return [x1, y1 * sk + z * ck, y1 * ck - z * sk]; };   // rechts, oben, Tiefe
    const P = [], lo = [1e9, 1e9], hi = [-1e9, -1e9];
    for (let i = 0; i < n; i++) { const q = sicht(t.pos[3 * i], t.pos[3 * i + 1], t.pos[3 * i + 2]); P.push(q); lo[0] = Math.min(lo[0], q[0]); lo[1] = Math.min(lo[1], q[1]); hi[0] = Math.max(hi[0], q[0]); hi[1] = Math.max(hi[1], q[1]); }
    // 09.12.2026 (Marc: „warum haben die nur ein Licht?“) — mit Tiefenspeicher statt Maler-Verfahren: nach der Mitte
    // sortiert malte das große Grillband über den hinteren Scheinwerfer. Jetzt je Bildpunkt das vorderste Dreieck,
    // doppelt so fein gerechnet und verkleinert (glatte Kanten).
    const SS = 2, W = px * SS;
    const s = 0.86 * W / Math.max(hi[0] - lo[0], hi[1] - lo[1], 1e-6), mx = (lo[0] + hi[0]) / 2, my = (lo[1] + hi[1]) / 2;
    const gross = document.createElement("canvas"); gross.width = gross.height = W;
    const gg = gross.getContext("2d"), bild = gg.createImageData(W, W), pix = bild.data, tief = new Float32Array(W * W).fill(Infinity);
    const F = {};
    for (let i = 0; i < n; i += 3) {
      const r = t.rolle[i], f = F[r] || (F[r] = farbe(r, p));
      // Helligkeit je Ecke (weich schattierte Körper haben je Ecke eine eigene Normale), über die Fläche gemischt
      const hv = (q) => 0.42 + 0.62 * Math.max(0, t.nor[3 * q] * LICHT[0] + t.nor[3 * q + 1] * LICHT[1] + t.nor[3 * q + 2] * LICHT[2]) + (r === "licht" ? 0.4 : 0);
      const h0 = hv(i), h1 = hv(i + 1), h2 = hv(i + 2);
      const X = [], Y = [], Z = [];
      for (let k = 0; k < 3; k++) { const q = P[i + k]; X.push(W / 2 + (q[0] - mx) * s); Y.push(W / 2 - (q[1] - my) * s); Z.push(q[2]); }
      const fl = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]);
      if (Math.abs(fl) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(X[0], X[1], X[2]))), x1 = Math.min(W - 1, Math.ceil(Math.max(X[0], X[1], X[2])));
      const y0 = Math.max(0, Math.floor(Math.min(Y[0], Y[1], Y[2]))), y1 = Math.min(W - 1, Math.ceil(Math.max(Y[0], Y[1], Y[2])));
      for (let y = y0; y <= y1; y++) {
        const py = y + 0.5;
        for (let x = x0; x <= x1; x++) {
          const pxm = x + 0.5;
          const w0 = ((X[1] - pxm) * (Y[2] - py) - (X[2] - pxm) * (Y[1] - py)) / fl;
          const w1 = ((X[2] - pxm) * (Y[0] - py) - (X[0] - pxm) * (Y[2] - py)) / fl;
          const w2 = 1 - w0 - w1;
          if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
          const z = w0 * Z[0] + w1 * Z[1] + w2 * Z[2], o = y * W + x;
          if (z >= tief[o]) continue;
          const h = w0 * h0 + w1 * h1 + w2 * h2;
          tief[o] = z; pix[4 * o] = Math.round(255 * Math.min(1, f[0] * h)); pix[4 * o + 1] = Math.round(255 * Math.min(1, f[1] * h)); pix[4 * o + 2] = Math.round(255 * Math.min(1, f[2] * h)); pix[4 * o + 3] = 255;
        }
      }
    }
    gg.putImageData(bild, 0, 0);
    const c = document.createElement("canvas"); c.width = c.height = px;
    const g2 = c.getContext("2d"); g2.imageSmoothingEnabled = true; g2.imageSmoothingQuality = "high";
    g2.drawImage(gross, 0, 0, px, px);
    if (_vorschauCache.size > 200) _vorschauCache.clear();
    _vorschauCache.set(key, c);
    return c;
  }
  /** Zwischengespeicherte Haltungen einer Art freigeben (rz-modellbuehne.js beim Blättern durch viele Modelle) */
  function vergessen(art) { for (const k in _cache) if (k.split(":")[0] === art) delete _cache[k]; }
  window.rzModelle = { WASSER, vergessen, mesh, hang, standflaeche, farbe, vorschau, ARTEN, NAMEN, LUFT, LICHT, ZYKLUS, VARIANTEN };
})();
