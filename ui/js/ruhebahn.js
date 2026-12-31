/* ruhebahn.js — „Ruhiger Flug“: die Kamera fliegt nur grob mit (28.12.2026)
 *
 * Marc: „einen neuen Kameramodus, der wirklich nur grob mitfliegt. Der Laufpunkt muss immer im Bild bleiben, kann aber
 * die Mitte deutlich verlassen, damit die Kamera super ruhig fliegt.“
 *
 * Die Bildmitte ist hier keine geglättete Strecke, sondern die RUHIGSTE Linie, bei der der Laufpunkt die freie Zone in
 * der Bildmitte nie verlässt: kleinste Beschleunigung (Summe der zweiten Differenzen im Quadrat) unter der Bedingung
 * „Punkt in der Zone“, für jede Stelle des Videos. Weil die ganze Strecke bekannt ist, schwenkt die Kamera schon VOR der
 * Kurve an und stößt nie an einen Rand. Gerechnet über die Videozeit, nicht über die Strecke: auch an Fotostopps bremst
 * und beschleunigt sie weich.
 *
 * Verfahren: ADMM — abwechselnd (1) ein lineares Gleichungssystem mit fünf Diagonalen (glatte Linie nahe an der
 * Zwischenlösung) und (2) die Zwischenlösung in die Zone schieben. Reine Rechnung ohne Karte und DOM, daher einzeln
 * prüfbar (node). */
(function () {
  "use strict";

  /** LDLᵀ-Zerlegung einer symmetrischen Matrix mit fünf Diagonalen (d0 Haupt-, d1 erste, d2 zweite Nebendiagonale). */
  function zerlegen(d0, d1, d2) {
    const n = d0.length, D = new Float64Array(n), L1 = new Float64Array(n), L2 = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let d = d0[i];
      if (i > 0) d -= L1[i - 1] * L1[i - 1] * D[i - 1];
      if (i > 1) d -= L2[i - 2] * L2[i - 2] * D[i - 2];
      D[i] = d;
      if (i + 1 < n) L1[i] = (d1[i] - (i > 0 ? L1[i - 1] * L2[i - 1] * D[i - 1] : 0)) / d;
      if (i + 2 < n) L2[i] = d2[i] / d;
    }
    return { n, D, L1, L2 };
  }
  function loesen(z, b, x) {
    const n = z.n;
    for (let i = 0; i < n; i++) x[i] = b[i] - (i > 0 ? z.L1[i - 1] * x[i - 1] : 0) - (i > 1 ? z.L2[i - 2] * x[i - 2] : 0);
    for (let i = 0; i < n; i++) x[i] /= z.D[i];
    for (let i = n - 1; i >= 0; i--) x[i] -= (i + 1 < n ? z.L1[i] * x[i + 1] : 0) + (i + 2 < n ? z.L2[i] * x[i + 2] : 0);
    return x;
  }

  /** Ruhigste Reihe(n) unter einer Zonen-Bedingung.
   *  soll: [Float64Array …] je Achse · o.dt Sekunden je Stützstelle · o.tau Zug zur Solllinie (s, groß = kaum) ·
   *  o.tauTempo Zug zum Stillstand (s, 0 = aus) · o.randRuhe an den Enden aus dem Stand · o.klemmen(i, d) schiebt die
   *  Abweichung d (Array je Achse, Soll − Lösung) in die Zone. */
  function ruhigste(soll, o) {
    const n = soll[0].length, ax = soll.length;
    if (n < 4) return soll.map(s => Float64Array.from(s));
    const dt = o.dt, mu = Math.pow(dt / o.tau, 4), nu = o.tauTempo > 0 ? Math.pow(dt / o.tauTempo, 2) : 0;
    const d0 = new Float64Array(n), d1 = new Float64Array(n), d2 = new Float64Array(n);
    for (let i = 1; i < n - 1; i++) {   // zweite Differenz an i: (1, −2, 1)
      d0[i - 1] += 1; d0[i] += 4; d0[i + 1] += 1;
      d1[i - 1] += -2; d1[i] += -2; d2[i - 1] += 1;
    }
    const erste = (i, g) => { d0[i] += g; d0[i + 1] += g; d1[i] -= g; };
    if (nu) for (let i = 0; i < n - 1; i++) erste(i, nu);
    if (o.randRuhe) { erste(0, 4); erste(n - 2, 4); }
    const c = soll.map(s => Float64Array.from(s)), z = soll.map(s => Float64Array.from(s)), u = soll.map(() => new Float64Array(n));
    const b = new Float64Array(n), d = new Array(ax);
    const RUNDEN = o.runden || 900;
    // Schrittweite von grob (lange Bögen finden sich schnell) nach fein (Zone wird genau eingehalten)
    const stufen = [3, 1.5, 0.8, 0.5];
    let rhoAlt = 0;
    for (const tr of stufen) {
      const rho = Math.pow(dt / tr, 4);
      if (rhoAlt) for (const a of u) for (let i = 0; i < n; i++) a[i] *= rhoAlt / rho;
      rhoAlt = rho;
      const zl = zerlegen(d0.map(v => v + mu + rho), d1, d2);
      for (let r = 0; r < RUNDEN / stufen.length; r++) {
        for (let k = 0; k < ax; k++) {
          for (let i = 0; i < n; i++) b[i] = mu * soll[k][i] + rho * (z[k][i] - u[k][i]);
          loesen(zl, b, c[k]);
        }
        for (let i = 0; i < n; i++) {
          for (let k = 0; k < ax; k++) d[k] = soll[k][i] - (c[k][i] + u[k][i]);
          o.klemmen(i, d);
          for (let k = 0; k < ax; k++) { const zn = soll[k][i] - d[k]; u[k][i] += c[k][i] - zn; z[k][i] = zn; }
        }
      }
    }
    return c;
  }

  /** Freie Zone am Boden: aus Bildgröße, Neigung und Anteil `h` (0,3 = der Punkt darf 30 % der Bildbreite/-höhe von der
   *  Mitte weg). Maße in Bildpunkten auf Höhe der Bildmitte; schräg gesehen ist hinten mehr Platz als vorn. `dh`: so viel
   *  liegt der Punkt höher als der Boden in der Bildmitte — am Hang rückt er dadurch im Bild nach oben. */
  function zone(W, H, fovGrad, neigung, h, dh) {
    const ab = H / 2 / Math.tan(fovGrad * Math.PI / 360), y = h * H, z = dh || 0;
    const grenzen = (grad) => {
      const p = Math.max(0, Math.min(80, grad)) * Math.PI / 180, s = Math.sin(p), co = Math.cos(p), n = ab * co - y * s;
      const rand = (Y) => (Y * (ab - z * co) - z * s * ab) / (ab * co - Y * s);
      return { vor: n > 1e-6 ? rand(y) : Infinity, zurueck: -rand(-y), s, co };
    };
    // Verdeckt ein Hang den Punkt, stellt sich die Kamera bis zu 41° steiler (sichtausweichen.js) — der Punkt muss auch
    // dann in der Zone liegen, sonst rutscht er beim Aufrichten an den Bildrand.
    const g = grenzen(neigung), a = grenzen(neigung - 20), b = grenzen(neigung - 41);
    const zurueck = Math.min(g.zurueck, a.zurueck, b.zurueck), vor = Math.max(1 - zurueck, Math.min(g.vor, a.vor, b.vor));
    return { vor, zurueck, quer: h * W, schraeg: g.s / ab, grund: 1 - z * g.co / ab };
  }
  /** Abweichung (Welt-Bildpunkte x nach Osten, y nach Süden) bei Blickrichtung `kurs` in die Zone schieben. */
  function klemmen(z, kurs, d) {
    const b = kurs * Math.PI / 180, sb = Math.sin(b), cb = Math.cos(b);
    let v = d[0] * sb - d[1] * cb, q = d[0] * cb + d[1] * sb;
    v = Math.max(-z.zurueck, Math.min(z.vor, v));
    const g = z.quer * Math.max(0.2, z.grund + v * z.schraeg);
    q = Math.max(-g, Math.min(g, q));
    d[0] = v * sb + q * cb; d[1] = -v * cb + q * sb;
  }

  /** Bildmitte über die Videozeit. punkte: [{x, y (Welt 0…1), zoom, kurs, neigung, dh (px)}] in gleichem Zeitabstand dt (s);
   *  o: {W, H, fov, ruhe 0…1, kachel (512)}. Liefert {x, y} (Welt 0…1). Springt der Punkt (zwei Etappen ohne
   *  Verbindung), rechnet jedes Stück für sich. */
  function bahn(punkte, o) {
    const n = punkte.length, X = new Float64Array(n), Y = new Float64Array(n), h = anteil(o.ruhe);
    const zonen = punkte.map(p => zone(o.W, o.H, o.fov, p.neigung, h, p.dh));
    const welt = punkte.map(p => (o.kachel || 512) * Math.pow(2, p.zoom));
    const schritt = (i) => (i > 0 && i < n) ? Math.hypot(punkte[i].x - punkte[i - 1].x, punkte[i].y - punkte[i - 1].y) : 0;
    let von = 0;
    for (let i = 1; i <= n; i++) {
      // Sprung = ein Schritt weiter als das Bild UND viel weiter als die Schritte daneben (schnelle Fahrt nah dran ist keiner)
      const d = schritt(i), sprung = i < n && d * welt[i] > 0.8 * Math.min(o.W, o.H) && d > 5 * Math.max(schritt(i - 1), schritt(i + 1));
      if (i < n && !sprung) continue;
      const m = i - von, v0 = von;
      // in Bildpunkten bei einem gemeinsamen Zoom rechnen, die Zone je Stelle umgerechnet
      let ref = 0; for (let k = v0; k < i; k++) ref = Math.max(ref, welt[k]);
      const sx = new Float64Array(m), sy = new Float64Array(m), x0 = punkte[v0].x, y0 = punkte[v0].y;
      for (let k = 0; k < m; k++) { sx[k] = (punkte[v0 + k].x - x0) * ref; sy[k] = (punkte[v0 + k].y - y0) * ref; }
      const c = ruhigste([sx, sy], { dt: o.dt, tau: 2 + 8 * o.ruhe, randRuhe: true, runden: o.runden,
        klemmen: (k, d) => { const f = welt[v0 + k] / ref; d[0] *= f; d[1] *= f; klemmen(zonen[v0 + k], punkte[v0 + k].kurs, d); d[0] /= f; d[1] /= f; } });
      for (let k = 0; k < m; k++) { X[v0 + k] = x0 + c[0][k] / ref; Y[v0 + k] = y0 + c[1][k] / ref; }
      von = i;
    }
    return { x: X, y: Y };
  }
  /** Regler 0…1 → wie weit der Punkt von der Mitte weg darf (Anteil der Bildbreite bzw. -höhe). 28.12.2026 enger
   *  (vorher 0,1 + 0,24): Marc: „der Pfeil geht ganz schön weit an den Rand … ein bisschen mehr in der Mitte“. */
  function anteil(ruhe) { return 0.06 + 0.18 * Math.max(0, Math.min(1, ruhe)); }

  /** Blickrichtung: dreht nur, wenn die (abgewickelte) Hauptrichtung mehr als die Toleranz abweicht — dann langsam und
   *  schon vorher beginnend. Kehren drehen das Bild nicht mit. */
  function richtung(soll, o) {
    const tol = 15 + 45 * Math.max(0, Math.min(1, o.ruhe));
    // Knicke der Solllinie vorher runden (Gauß σ 2,5 s): eine enge Kurve verlangte sonst eine Drehung in einem Augenblick
    const n = soll.length, sig = 2.5 / o.dt, r = Math.ceil(3 * sig), glatt = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let sw = 0, sx = 0;
      for (let j = -r; j <= r; j++) { const w = Math.exp(-0.5 * (j / sig) * (j / sig)); sx += w * soll[Math.max(0, Math.min(n - 1, i + j))]; sw += w; }
      glatt[i] = sx / sw;
    }
    return ruhigste([glatt], { dt: o.dt, tau: 6 + 14 * o.ruhe, tauTempo: 5, randRuhe: true, runden: o.runden,
      klemmen: (_i, d) => { d[0] = Math.max(-tol, Math.min(tol, d[0])); } })[0];
  }

  const A = { ruhigste, zone, klemmen, bahn, richtung, anteil };
  if (typeof window !== "undefined") window.rzRuheBahn = A;
  else globalThis.rzRuheBahn = A;   // Prüfung ohne Browser (Node)
})();
