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
   *       rucksack (Rolle), dick (Leibesfülle, 1 = normal), guertel (Rolle), saum (Rolle, Fellrand der Jacke), handschuh (Rolle)} → Gelenke */
  Teile.prototype.mensch = function (o) {
    const ne = (o.neig || 0) * PI / 180, R = (v) => [v[0], v[1] * Math.cos(ne) + v[2] * Math.sin(ne), -v[1] * Math.sin(ne) + v[2] * Math.cos(ne)];
    const plus = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    const hip = [o.x || 0, o.y || 0, o.sitz != null ? o.sitz : 0.95];
    const chest = plus(hip, R([0, 0, 0.42])), nack = plus(hip, R([0, 0, 0.56])), kopf = plus(hip, R([0, 0.01, 0.72]));
    const beine = (o.beine || [{ h: 0, k: 5 }, { h: 0, k: 5 }]).map((b, i) => {
      const st = plus(hip, [(i ? -1 : 1) * 0.095, 0, -0.03]);
      return b.ziel ? [st, ...zweiGlied(st, b.ziel, BEIN, [0, 1, 0.15])] : [st, ...glied(st, b.h, b.k, BEIN, (i ? -1 : 1) * (b.seit || 0))];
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
    for (const s of [1, -1]) this.kugel(v(plus(kopf, R([s * 0.035, 0.1, 0.02]))), [0.012, 0.008, 0.014], "dunkel", 3, 5);   // Augen
    this.kugel(v(plus(kopf, R([0, 0.108, -0.01]))), [0.014, 0.02, 0.022], "haut", 3, 5);           // Nase
    const k = o.kopf || "haar";
    if (k === "helm") { this.kugel(v(plus(kopf, R([0, -0.01, 0.04]))), [0.118, 0.13, 0.1], o.helm || "farbe2", 5, 12); }
    else if (k === "muetze") { this.kugel(v(plus(kopf, R([0, -0.005, 0.05]))), [0.106, 0.114, 0.09], o.helm || "farbe2", 4, 12); this.kugel(v(plus(kopf, R([0, 0, 0.14]))), [0.03, 0.03, 0.03], o.helm || "farbe2", 3, 6); }
    else if (k === "weihnacht") {   // 20.12.2026 — rote Zipfelmütze mit Fellrand und Bommel, weißer Bart
      this.kugel(v(plus(kopf, R([0, -0.005, 0.05]))), [0.106, 0.114, 0.095], "rot", 4, 12);
      this.rohr(v(plus(kopf, R([0, -0.004, 0.04]))), v(plus(kopf, R([0, -0.004, 0.085]))), 0.116, "weiss", 12);
      const z1 = plus(kopf, R([0, -0.11, 0.2])), z2 = plus(kopf, R([0, -0.2, 0.1]));
      this.rohr(v(plus(kopf, R([0, -0.01, 0.1]))), v(z1), 0.08, "rot", 8, 0.045); this.rohr(v(z1), v(z2), 0.045, "rot", 6, 0.025);
      this.kugel(v(plus(z2, [0, -0.01, -0.03])), [0.045, 0.045, 0.045], "weiss", 4, 8);
      this.kugel(v(plus(kopf, R([0, 0.07, -0.095]))), [0.088, 0.062, 0.105], "weiss", 4, 10);      // Bart
      for (const s of [1, -1]) this.kugel(v(plus(kopf, R([s * 0.03, 0.105, -0.045]))), [0.036, 0.022, 0.018], "weiss", 3, 6);   // Schnurrbart
    }
    else if (k === "kappe") { this.kugel(v(plus(kopf, R([0, -0.005, 0.05]))), [0.104, 0.112, 0.085], o.helm || "farbe2", 4, 12); this.blatt(v(plus(kopf, R([0, 0.12, 0.06]))), [0, 1, 0], 0.09, 0.15, 0.012, o.helm || "farbe2", [1, 0, 0]); }
    else { this.kugel(v(plus(kopf, R([0, -0.018, 0.04]))), [0.104, 0.112, 0.1], "haar", 4, 12); }
    const zw = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
    for (const [st, kn, fu] of beine) {
      this.schlauch([[v(st), 0.088], [v(zw(st, kn, 0.4)), 0.084], [v(zw(st, kn, 0.85)), 0.066], [v(kn), 0.062], [v(zw(kn, fu, 0.3)), 0.064], [v(zw(kn, fu, 0.75)), 0.05], [v(fu), 0.045]], ho, 10);
      const vor = norm([0, 1, 0]);   // Schuh zeigt nach vorn
      this.kugel(v([fu[0], fu[1] + vor[1] * 0.05, fu[2] - 0.012]), [0.052, 0.115, 0.042], o.schuhe || "schuhe", 4, 10);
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

  // ── Modelle (Meter) ───────────────────────────────────────────────────────
  const M = {};
  const LUFT = new Set(["flugzeug", "hubschrauber", "drohne", "drohne_mini", "drohne_fpv", "drohne_race", "drohne_360", "drohne_profi", "gleitschirm", "heissluftballon"]);
  /** 23.12.2026 — Neigung am Hang (rz-figur3d): Anteil der Hangneigung und größter Winkel. Fahrzeuge und Tiere legen sich ganz
   *  auf den Hang; wer zu Fuß geht, lehnt sich nur halb (sonst fiele er optisch um); auf dem Wasser und in der Luft bleibt es waagrecht. */
  const HANG_AUFRECHT = new Set(["wanderer", "wanderer_weihnachtsmann", "laeufer"]), WASSER = new Set(["boot", "segelboot", "faehre", "kajak", "sup"]);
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
  const ZYKLUS = { wanderer: 1.1, laeufer: 0.7, rollstuhl: 1.1, rad: 0.95, mountainbike: 1.05, reiter: 1.3, ski: 1.8, schlitten: 1.3, wanderer_weihnachtsmann: 1.15, kajak: 1.5, sup: 2.2,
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

  M.motorrad = (t, p) => {   // Tourer ~ 2,2 m, mit Fahrer; Räder drehen
    const dr = -p * 2 * PI;
    for (const y of [0.72, -0.72]) t.rad(0, y, 0.33, 0.33, 0.13, "grau", dr);
    t.rohr([0, 0.72, 0.33], [0, 0.5, 1.0], 0.04, "grau");                                         // Gabel
    t.rohr([-0.38, 0.47, 1.05], [0.38, 0.47, 1.05], 0.025, "dunkel");                               // Lenker
    t.kasten(-0.17, 0.17, -0.15, 0.35, 0.35, 0.68, "grau");                                         // Motor
    t.kugel([0, 0.2, 0.86], [0.2, 0.34, 0.14], "farbe");                                            // Tank
    t.kasten(-0.15, 0.15, -0.6, -0.05, 0.78, 0.88, "dunkel");                                       // Sitz
    t.kasten(-0.13, 0.13, -0.95, -0.55, 0.6, 0.82, "farbe2");                                       // Heck
    t.rohr([0.2, -0.3, 0.45], [0.22, -0.95, 0.55], 0.06, "grau");                                   // Auspuff
    t.kugel([0, 0.62, 1.05], [0.12, 0.08, 0.1], "licht", 4, 8);                                     // Scheinwerfer
    t.kugel([0, 0.56, 1.22], [0.2, 0.04, 0.12], "glas", 3, 8);                                      // Windschild
    t.mensch({ y: -0.28, sitz: 0.95, neig: 28, beine: [{ ziel: [0.2, 0.15, 0.42] }, { ziel: [-0.2, 0.15, 0.42] }],
               arme: [{ ziel: [0.36, 0.45, 1.06] }, { ziel: [-0.36, 0.45, 1.06] }], kleid: "dunkel", hose: "dunkel", kopf: "helm", helm: "farbe2" });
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
    const m = t.mensch({ boden: 0, neig: mix(6, 2, r), beine: [L, Rr],
      arme: [{ h: -0.75 * (L.h - 9) + 2, e: 18 }, { h: -0.75 * (Rr.h - 9) + 6, e: 30 }],
      kleid: "farbe", hose: "dunkel", kopf: "kappe", helm: "farbe2", rucksack: "farbe2" });
    const h = m.haende[1];   // Stock in der linken Hand, schwingt mit
    t.rohr([h[0], h[1] - 0.02, h[2] + 0.15], [h[0] + 0.02, h[1] + 0.22, Math.max(0, h[2] - 0.95)], 0.012, "grau", 5);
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
    const m = t.mensch({ boden: 0, neig: mix(5, 2, r), beine: [L, Rr],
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
    for (const s of [0.13, -0.13]) { t.kasten(s + sx - 0.05, s + sx + 0.05, -0.75, 0.9, 0.0, 0.03, "farbe2"); t.kasten(s + sx - 0.05, s + sx + 0.05, 0.9, 0.98, 0.03, 0.07, "farbe2"); }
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
  const ARTEN = ["auto", "auto_klein", "auto_limousine", "auto_suv", "auto_sport", "auto_cabrio", "auto_pickup", "auto_van", "auto_gelaende",
                 "motorrad", "wohnmobil", "wohnmobil_kasten", "wohnmobil_t3", "expeditionsmobil", "bus", "rad", "mountainbike", "wanderer", "wanderer_weihnachtsmann", "laeufer", "rollstuhl", "reiter", "ski", "schlitten",
                 "zug", "boot", "segelboot", "faehre", "kajak", "sup", "flugzeug", "hubschrauber", "drohne", "drohne_mini", "drohne_fpv", "drohne_race", "drohne_360", "drohne_profi", "gleitschirm", "heissluftballon"];
  const NAMEN = { auto: "Auto · Kombi", auto_klein: "Auto · Kleinwagen", auto_limousine: "Auto · Limousine", auto_suv: "Auto · SUV",
                  auto_sport: "Auto · Sportwagen", auto_cabrio: "Auto · Cabrio", auto_pickup: "Auto · Pick-up", auto_van: "Auto · Kleinbus", auto_gelaende: "Auto · Geländewagen", motorrad: "Motorrad", wohnmobil: "Wohnmobil · Alkoven", wohnmobil_kasten: "Wohnmobil · Kastenwagen", wohnmobil_t3: "Wohnmobil · Bus im T3-Stil", bus: "Bus", rad: "Rad", mountainbike: "Mountainbike", wanderer: "zu Fuß · Wanderer", wanderer_weihnachtsmann: "zu Fuß · Weihnachtsmann",
                  laeufer: "Laufen", expeditionsmobil: "Expeditionsmobil", rollstuhl: "Rollstuhl", reiter: "Reiten", ski: "Ski", schlitten: "Rentierschlitten", zug: "Zug", boot: "Boot", segelboot: "Segelboot", faehre: "Fähre", kajak: "Kajak",
                  sup: "SUP", flugzeug: "Flugzeug", hubschrauber: "Hubschrauber", drohne: "Drohne · Faltdrohne", drohne_mini: "Drohne · Mini mit Schutzkäfig", drohne_fpv: "Drohne · FPV mit Ringen",
                  drohne_race: "Drohne · FPV-Racer", drohne_360: "Drohne · 360°", drohne_profi: "Drohne · Profi-Kamera", gleitschirm: "Gleitschirm", heissluftballon: "Heißluftballon" };
  const LICHT = (() => { const l = [-0.45, 0.55, 0.75], n = Math.hypot(...l); return l.map((x) => x / n); })();   // Ost, Nord, oben
  /** Varianten je Verkehrsart (für eine spätere Auswahl im Studio: Art „auto“ → eine dieser Formen) */
  const VARIANTEN = { auto: ["auto", "auto_klein", "auto_limousine", "auto_suv", "auto_sport", "auto_cabrio", "auto_pickup", "auto_van", "auto_gelaende"],
                      drohne: ["drohne", "drohne_mini", "drohne_fpv", "drohne_race", "drohne_360", "drohne_profi"],
                      wohnmobil: ["wohnmobil", "wohnmobil_kasten", "wohnmobil_t3"],     // 02.12.2026, T3 09.12.2026
                      wanderer: ["wanderer", "wanderer_weihnachtsmann"] };   // 20.12.2026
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
    if (_vorschauCache.size > 120) _vorschauCache.clear();
    _vorschauCache.set(key, c);
    return c;
  }
  window.rzModelle = { mesh, hang, standflaeche, farbe, vorschau, ARTEN, NAMEN, LUFT, LICHT, ZYKLUS, VARIANTEN };
})();
