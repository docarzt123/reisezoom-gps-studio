/* rz-hang.js — Hangfläche unter dem Laufpunkt (23.12.2026)
 *
 * Warum: Ein 3D-Modell kippte bisher nur in Fahrtrichtung (höchstens 25°) und nie zur Seite; am Querhang steckte die
 * bergseitige Hälfte im Gelände. Jetzt wird das Gelände unter der GEZEICHNETEN Standfläche abgetastet: eine Ausgleichs-
 * ebene gibt die Neigung längs und quer, dazu die Höhe, ab der kein Punkt der Standfläche mehr im Boden steckt.
 * Benutzt von rz-figur3d (Modelle, Köpfe der Röhre) und rz-punkt3d (flache Symbole). Gerechnet je Zeichnung nur aus
 * Stelle, Richtung und Größe — Vorschau und Video gleich, auch beim Springen.
 *
 *   const h = rzHang.ebene(map, lng, lat, drehungGrad, halbBreiteM, halbLaengeM, versatzVornM, bahn);   // null ohne Gelände
 *   h = { quer, laengs }   Steigung (Tangens) nach rechts bzw. nach vorn
 *   h.auflage(quer, laengs) → Meter, um die der Körper mit dieser Neigung über der Mitte stehen muss (≥ 0)
 *   rzHang.begrenzt(quer, laengs, maxGrad) → [quer, laengs]  gemeinsam begrenzt (Richtung des Hangs bleibt)
 */
(function () {
  "use strict";
  const N = 2;            // Standfläche: Raster −N…N je Achse (5 × 5)
  const MESS_MIN = 10;    // Neigung mindestens über ±10 m: einzelne Höhenzellen (10–30 m) ließen kleine Modelle sonst wackeln

  /** `bahn` (optional) = [[lng, lat, gewicht], …]: Stellen kurz vor und nach dem Punkt (nach Videozeit). Die Neigung ist ihr
   *  gewichtetes Mittel — ohne sie kippte ein Modell bei schneller Fahrt je Bild um bis zu 8°. Gemessen wird in einem Quadrat in
   *  Ost/Nord, damit eine Kurve allein nichts ändert. */
  function ebene(map, lng, lat, dreh, hb, hl, vorn, bahn) {
    try { if (!map || !map.getTerrain || !map.getTerrain() || !map.queryTerrainElevation) return null; } catch (_) { return null; }
    const b = (+dreh || 0) * Math.PI / 180, sb = Math.sin(b), cb = Math.cos(b);
    const kl = 111320 * Math.max(0.05, Math.cos(lat * Math.PI / 180)), hoehe = (lo, la, ost, nord) => {
      const e = map.queryTerrainElevation([lo + ost / kl, la + nord / 111320]);
      return typeof e === "number" && isFinite(e) ? e : null;
    };
    let mitte = null;
    try { mitte = hoehe(lng, lat, 0, 0); } catch (_) {}
    if (mitte == null) return null;
    const S = bahn && bahn.length ? bahn : [[lng, lat, 1]], r = Math.max(MESS_MIN, 0.75 * Math.max(hb, hl)), v0 = +vorn || 0;
    let gO = 0, gN = 0, gw = 0;
    /** Standfläche an einer Stelle: [rechts, vorn, Höhe über deren Mitte] */
    const fuss = (lo, la, m) => { const F = [];
      for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) {
        const x = i / N * hb, y = v0 + j / N * hl, e = hoehe(lo, la, x * cb + y * sb, y * cb - x * sb);
        if (e != null) F.push([x, y, e - m]);
      }
      return F; };
    const F0 = [];
    try {
      for (const [lo, la, w] of S) {
        let sO = 0, sN = 0, n = 0;   // Quadrat 3 × 3 (ohne Mitte): Ausgleichsebene, beide Richtungen unabhängig
        for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) { if (!i && !j) continue; const e = hoehe(lo, la, i * r, j * r); if (e == null) continue; sO += i * e; sN += j * e; n++; }
        if (n < 8) continue;
        gO += w * sO / (6 * r); gN += w * sN / (6 * r); gw += w;
        const m = hoehe(lo, la, 0, 0); if (m != null) F0.push([w, fuss(lo, la, m)]);
      }
    } catch (_) { return null; }
    if (!(gw > 0)) return null;
    gO /= gw; gN /= gw;
    const hier = fuss(lng, lat, mitte);
    const steht = (F, q, l) => { let h = 0; for (const [x, y, z] of F) h = Math.max(h, z - q * x - l * y); return h; };
    return { quer: gO * cb - gN * sb, laengs: gO * sb + gN * cb, mitte,
             auflage: (q, l) => { let h = 0, w0 = 0; for (const [w, F] of F0) { h += w * steht(F, q, l); w0 += w; } return Math.max(steht(hier, q, l), w0 ? h / w0 : 0); } };
  }

  function begrenzt(quer, laengs, maxGrad) {
    const g = Math.hypot(quer, laengs), m = Math.tan(Math.max(0, Math.min(80, maxGrad)) * Math.PI / 180);
    return g > m && g > 0 ? [quer * m / g, laengs * m / g] : [quer, laengs];
  }

  /** 1 am Boden, 0 in der Luft: weicher Übergang, wenn die Höhe über Grund die halbe bis anderthalbfache Größe erreicht */
  function bodennah(agl, groesse) {
    const u = Math.max(0, Math.min(1, (Math.max(0, +agl || 0) / Math.max(1e-6, groesse)) - 0.5));
    return 1 - u * u * (3 - 2 * u);
  }

  window.rzHang = { ebene, begrenzt, bodennah };
})();
