// Reisezoom GPS Studio — gemeinsame Util-Funktionen

const api = () => window.pywebview && window.pywebview.api;

function fmtKm(m) {
  if (m == null) return "—";
  return (m / 1000).toFixed(1) + " km";
}
function fmtDur(s) {
  if (s == null) return "—";
  s = Math.floor(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = n => n < 10 ? "0" + n : "" + n;
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}
function fmtMeter(m) {
  if (m == null) return "—";
  return Math.round(m) + " m";
}
function fmtCoord(lat, lon) {
  if (lat == null || lon == null) return "—";
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}
function fmtSeconds(s) {
  if (s == null) return "—";
  const sign = s < 0 ? "-" : "+";
  const abs = Math.abs(Math.round(s));
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const sec = abs % 60;
  const parts = [];
  if (h) parts.push(h + "h");
  if (m) parts.push(m + "m");
  if (sec || !parts.length) parts.push(sec + "s");
  return sign + parts.join(" ");
}

/**
 * v0.9.27 (Nutzer-Feedback): User-freundlicher Parser für Zeit-Offsets.
 * Akzeptiert verschiedene Schreibweisen, gibt Sekunden zurück (oder null bei Fehler).
 *
 * Beispiele:
 *   "4s"      → 4
 *   "-4s"     → -4
 *   "90"      → 90       (reine Zahl ohne Suffix = Sekunden)
 *   "4m"      → 240
 *   "5m30s"   → 330
 *   "1h"      → 3600
 *   "1h30m"   → 5400
 *   "-2h"     → -7200
 *   "1:30:00" → 5400     (Doppelpunkt-Notation)
 *   "1:30"    → 5400     (h:m wenn ≥ 1h plausibel, sonst m:s)
 *
 * Gibt null zurück wenn der String nicht geparst werden kann.
 */
function parseTimeOffset(input) {
  if (typeof input !== "string") return null;
  const s = input.trim().toLowerCase();
  if (!s) return null;
  // Pure Zahl: als Sekunden interpretieren
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    return Math.round(parseFloat(s));
  }
  // Doppelpunkt-Notation: 1:30 oder 1:30:00
  const colonMatch = s.match(/^(-?)(\d+):(\d+)(?::(\d+))?$/);
  if (colonMatch) {
    const sign = colonMatch[1] === "-" ? -1 : 1;
    const a = parseInt(colonMatch[2]);
    const b = parseInt(colonMatch[3]);
    const c = colonMatch[4] != null ? parseInt(colonMatch[4]) : null;
    if (c != null) return sign * (a * 3600 + b * 60 + c);
    // ohne dritte Komponente: h:m
    return sign * (a * 3600 + b * 60);
  }
  // h/m/s-Notation: -1h30m45s, 5m, 4s, 4h
  // Sign erkennen + abschneiden, dann jede Komponente einzeln matchen
  let sign = 1;
  let rest = s;
  if (rest.startsWith("-")) { sign = -1; rest = rest.slice(1); }
  else if (rest.startsWith("+")) { rest = rest.slice(1); }
  const re = /(\d+(?:\.\d+)?)\s*(h|m|s)/g;
  let total = 0;
  let consumed = 0;
  let match;
  while ((match = re.exec(rest)) != null) {
    const n = parseFloat(match[1]);
    const unit = match[2];
    if (unit === "h") total += n * 3600;
    else if (unit === "m") total += n * 60;
    else total += n;
    consumed += match[0].length;
  }
  // Wenn nichts konsumiert oder nicht der ganze String → Fehler
  // (rest erlaubt Whitespace dazwischen)
  const restNoSpace = rest.replace(/\s+/g, "");
  const consumedNoSpace = rest.match(re) ? rest.match(re).join("").replace(/\s+/g, "") : "";
  if (!consumedNoSpace || consumedNoSpace !== restNoSpace) return null;
  return Math.round(sign * total);
}

// Globale Fehler abfangen, damit nichts stillschweigend verschwindet
// 22.08.2026 — Mapbox-Nachzügler: Eine Kachel wird fertig, nachdem die Karte
// beim Modulwechsel schon abgebaut wurde (`style` ist dann undefined →
// „reading 'getOwnLayer'"). Harmlos, nichts zu tun — aber als roter Toast
// hat es einen Beta-Tester neben einem echten Fehler verunsichert. Nur loggen.
function _rzMapboxNachzuegler(ev) {
  const msg = String(ev && (ev.message || (ev.error && ev.error.message)) || "");
  const datei = String(ev && ev.filename || "");
  // 10.09.2026: WebKit-Wortlaut für „Karte schon abgebaut" (map.getLayer nach map.remove():
  // `this.style` ist dann undefined) — gleicher Nachzügler, kein Nutzerfehler.
  return /getOwnLayer|_getDrapedTiles|terrain\._clearRenderCache|this\.style\.(getLayer|getSource|setPaintProperty)|this\.style is undefined/.test(msg) && /mapbox-gl|maplibre-gl/.test(datei);
}
// 08.09.2026 (Marc: „beim ersten Start kam jede Menge Code im Fenster"): WebKits Metal-Übersetzer
// (ANGLE) scheitert sporadisch am Symbol-Shader der Kugel-Projektion („Program failed to link …
// MSL compilation error", ein Uniform wird intern per Referenz in eine Hilfsfunktion gereicht).
// Kam in ~25 Starts heute einmal vor, beim nächsten Start nicht. Statt Quelltext im Dialog:
// betroffene Karten auf Mercator umschalten (der Kugel-Shader wird dann nicht gebraucht),
// einmal loggen, kurzer Hinweis.
function _rzShaderNotfall(ev) {
  const msg = String(ev && (ev.message || (ev.error && ev.error.message)) || "");
  if (!/Program failed to link|MSL compilation error/.test(msg)) return false;
  const karten = [];
  try { if (window.__rzLetzteKarte) karten.push(window.__rzLetzteKarte); } catch (_) {}
  try { if (window.__rzAnimMap && window.__rzAnimMap()) karten.push(window.__rzAnimMap()); } catch (_) {}
  try { if (window.__libMap) karten.push(window.__libMap); } catch (_) {}
  let n = 0;
  for (const m of new Set(karten)) { try { if (m && m.setProjection && m.__rzEngine === "maplibre") { m.setProjection({ type: "mercator" }); n++; } } catch (_) {} }
  try { applog("warn", "[shader] Metal-Übersetzer scheiterte (" + msg.split("\n")[0].slice(0, 120) + ") → " + n + " Karte(n) auf Mercator umgeschaltet"); } catch (_) {}
  try { toast(t("error.shader_fallback", "Grafiktreiber-Fehler beim Kugel-Shader — Karte läuft ohne Weltkugel weiter"), "warn", 7000); } catch (_) {}
  ev.preventDefault();
  return true;
}
window.addEventListener("error", (ev) => {
  if (_rzShaderNotfall(ev)) return;
  if (_rzMapboxNachzuegler(ev)) { try { applog("warn", "[mapbox] Nachzügler nach Karten-Abbau (ignoriert): " + ev.message); } catch (_) {} ev.preventDefault(); return; }
  console.error("[JS-Fehler]", ev.error || ev.message, ev);
  try {
    toast(t("error.js", "JS-Fehler") + ": " + (ev.message || (ev.error && ev.error.message) || t("error.unknown", "unbekannt")), "error", 7000);
  } catch (_) {}
});
window.addEventListener("unhandledrejection", (ev) => {
  console.error("[Unhandled Promise]", ev.reason);
  try {
    const msg = (ev.reason && (ev.reason.message || ev.reason.toString())) || t("error.unknown", "unbekannt");
    toast(t("error.promise", "Promise-Fehler") + ": " + msg, "error", 7000);
  } catch (_) {}
});

// ── Kartenanbieter zur Auswahl (03.09.2026) ─────────────────────────────────
//
// Die Stilliste kommt aus core/mapstyles.py (Brücke `map_catalog`). Hier steht
// der Spiegel von `mapstyles.resolve()`: Stil-Schlüssel + Schlüssel + Track-Lage
// → Engine, Style, Gelände, Nennung. Bei Änderung BEIDE pflegen.
//
// Regel: Mapbox-Stile laufen in Mapbox GL JS (Token), ALLE anderen in MapLibre
// GL JS — Mapbox GL JS darf mit fremden Kacheln lizenzrechtlich nicht betrieben
// werden. Die Engine hängt damit am Stil; ein Wechsel über die Engine-Grenze
// baut die Karte neu (Modul-Remount, siehe `applyMapStyle`).

const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

// Notfall-Katalog, falls die Brücke noch nicht geantwortet hat (Start, Tests).
const _RZ_FALLBACK_CATALOG = {
  default: "free_satellite", default_style: "free_satellite", group_order: ["free"],
  styles: [
    { key: "free_satellite", provider: "gov", kind: "gov", group: "free", label: "Satellit (kostenlos)", terrain: "aws", badge: "free", available: true },
    { key: "osm", provider: "osm", kind: "raster", group: "free", label: "OpenStreetMap", terrain: "aws", badge: "free", available: true,
      tiles: [OSM_TILE_URL], tileSize: 256, maxzoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' },
  ],
  terrain: { aws: { tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 15, encoding: "terrarium", attribution: "Terrain: Mapzen/AWS Terrain Tiles" } },
  regions: [], keys: { mapbox: false, maptiler: false }, key_values: { mapbox: "", maptiler: "" },
};
window.RZ_MAP_CATALOG = null;
function mapCatalog() { return window.RZ_MAP_CATALOG || _RZ_FALLBACK_CATALOG; }
function mapStyleDef(key) { return mapCatalog().styles.find(s => s.key === key) || null; }
function mapStyleKnown(key) { return !!mapStyleDef(key); }
function mapDefaultStyle() { const c = mapCatalog(); return c.default_style || c.default || "free_satellite"; }
/** Kurzer Text zur Rechtelage eines Stils (für Listen und Hinweise). */
function mapStyleBadgeText(key) {
  const d = mapStyleDef(key); const b = d ? d.badge : "free";
  if (b === "video_rights") return t("mapstyle.badge.video_rights", "Video: Rechte nötig");
  if (b === "video_no") return t("mapstyle.badge.video_no", "Video: nicht freigegeben");        // 07.09.2026 Quellen-Register (Server-Regeln)
  if (b === "video_warn") return t("mapstyle.badge.video_warn", "Video: Server-Regeln beachten");
  if (b === "key") return t("mapstyle.badge.key", "Schlüssel nötig");
  return t("mapstyle.badge.free", "kostenlos");
}
/** 07.09.2026 — Spiegel von core/kartenquellen.stil_status: Rechtelage aus dem Quellen-Register.
 *  Rang false > license_required > unknown > true; Server-Regeln „nein" zählen wie false, „absprache" wie unknown. */
const RZ_STIL_ZU_QUELLE = { osm: "osm", topo: "opentopomap", cyclosm: "cyclosm", humanitarian: "hot",
  ofm_liberty: "openfreemap", ofm_bright: "openfreemap", ofm_positron: "openfreemap", ofm_nacht: "openfreemap", ofm_atlas: "openfreemap", kartenlook: "openfreemap",
  maptiler_satellite: "maptiler", maptiler_outdoor: "maptiler", maptiler_streets: "maptiler", maptiler_topo: "maptiler", maptiler_dataviz: "maptiler", maptiler_hybrid: "maptiler",
  satellite: "mapbox", satellite_streets: "mapbox", outdoors: "mapbox", standard: "mapbox", streets: "mapbox", dark: "mapbox", light: "mapbox" };
const RZ_REGION_ZU_QUELLE = { "us-ak": "us", "us-hi": "us" };
const RZ_GOV_GRUNDLAGEN = ["bluemarble", "sentinel", "terrain", "openfreemap"];
function rzQuelle(id) {
  const q = mapCatalog().quellen || [];
  const qid = RZ_REGION_ZU_QUELLE[id] || RZ_STIL_ZU_QUELLE[id] || id;
  return q.find(x => x.id === qid) || null;
}
function rzStilStatus(key, regionIds) {
  const ids = key === "free_satellite" ? RZ_GOV_GRUNDLAGEN.concat((regionIds || []).map(r => RZ_REGION_ZU_QUELLE[r] || r)) : [RZ_STIL_ZU_QUELLE[key] || key];
  const rang = { false: 3, license_required: 2, unknown: 1, true: 0 };
  let st = "true"; const je = {}, server = {};
  for (const i of ids) {
    const q = rzQuelle(i); let s = q ? q.commercial_video : "unknown"; je[i] = s;
    const rs = (q && q.render_server) || "ok";
    if (rs !== "ok") { server[i] = rs; s = rs === "nein" ? "false" : (s === "true" ? "unknown" : s); }
    if ((rang[s] == null ? 1 : rang[s]) > rang[st]) st = s;
  }
  return { status: st, quellen: je, server,
           offen: Object.keys(je).filter(i => je[i] === "unknown"), nein: Object.keys(je).filter(i => je[i] === "false"),
           rechte: Object.keys(je).filter(i => je[i] === "license_required") };
}
window.rzStilStatus = rzStilStatus; window.rzQuelle = rzQuelle;
/** 07.09.2026 — Spiegel von kartenquellen._ids_geordnet/kurz_nennung/quellen_text. */
function rzQuellenIds(ids) {
  const seen = new Set(), out = [];
  for (const i of (ids || [])) { const q = rzQuelle(i); if (!q || seen.has(q.id)) continue; seen.add(q.id); out.push(q.id); }
  const grund = RZ_GOV_GRUNDLAGEN.filter(g => out.includes(g));
  return out.filter(i => !grund.includes(i)).concat(grund);
}
function rzKurzNennung(ids, link) {
  const teile = rzQuellenIds(ids).map(i => { const q = rzQuelle(i); return (q && (q.credit_kurz || q.onscreen_credit)) || i; });
  teile.push(t("attrib.bearbeitet", "bearbeitet"));
  if (link) teile.push(t("attrib.quellen", "Quellen") + ": " + link);
  return teile.join(" · ");
}
function rzQuellenText(ids, link) {
  const z = [t("attrib.text_title", "Karten-, Luftbild- und Geländequellen") + ":"];
  for (const i of rzQuellenIds(ids)) {
    const q = rzQuelle(i); if (!q) continue;
    let s = "- " + q.provider + ": " + q.dataset + " — " + q.license;
    if (q.license_url) s += " (" + q.license_url + ")";
    if (q.dataset_url) s += " — " + q.dataset_url;
    z.push(s);
  }
  z.push(t("attrib.text_bearbeitet", "Daten bearbeitet") + ".");
  if (link) z.push(link);
  return z.join("\n");
}
window.rzKurzNennung = rzKurzNennung; window.rzQuellenText = rzQuellenText;
function mapStyleLabel(key) {
  const d = mapStyleDef(key);
  return d ? t("mapstyle." + key, d.label) : key;
}
/** True, wenn der Stil ohne gekaufte Videorechte veröffentlicht werden darf. */
function mapStyleVideoOk(key) { const d = mapStyleDef(key); return !d || (d.badge !== "video_rights" && d.badge !== "video_no"); }

// Mapbox-URL → Stil-Schlüssel (für alte Aufrufer, die noch `mapboxStyle` übergeben).
function _mapKeyFromMapboxUrl(url) {
  const d = mapCatalog().styles.find(s => s.style_url && s.style_url === url);
  return d ? d.key : null;
}

/** Die Orthofoto-Region für ein Track-Rechteck [lon_min, lat_min, lon_max, lat_max]
 *  — Mittelpunkt, kleinste Fläche gewinnt (Spiegel von mapstyles.region_for_bbox). */
/** Track-Rechteck in [lon_min, lat_min, lon_max, lat_max] — die Brücke liefert
 *  ein Objekt {min_lat, max_lat, min_lon, max_lon} (core/gpx.py), Module rechnen
 *  teils mit Arrays. Beides wird hier angenommen; null, wenn nichts Brauchbares. */
function mapBboxArray(b) {
  if (!b) return null;
  if (Array.isArray(b)) return (b.length >= 4 && b.every(v => isFinite(Number(v)))) ? b.slice(0, 4).map(Number) : null;
  if (typeof b === "object" && b.min_lon != null && b.min_lat != null) {
    const a = [Number(b.min_lon), Number(b.min_lat), Number(b.max_lon), Number(b.max_lat)];
    return a.every(v => isFinite(v)) ? a : null;
  }
  return null;
}
window.mapBboxArray = mapBboxArray;
function mapRegionsForBbox(bbox) {
  bbox = mapBboxArray(bbox);
  if (!bbox) return [];
  const cx = (Number(bbox[0]) + Number(bbox[2])) / 2, cy = (Number(bbox[1]) + Number(bbox[3])) / 2;
  if (!isFinite(cx) || !isFinite(cy)) return [];
  const kv = (mapCatalog().key_values || {}).regions || {};   // 18.09.2026: Schlüssel-Regionen nur mit gesetztem Wert (Spiegel: mapstyles.region_usable)
  const hits = mapCatalog().regions.filter(r => (!r.key || kv[r.key]) && r.bbox[0] <= cx && cx <= r.bbox[2] && r.bbox[1] <= cy && cy <= r.bbox[3]);
  hits.sort((a, b) => ((a.bbox[2]-a.bbox[0])*(a.bbox[3]-a.bbox[1])) - ((b.bbox[2]-b.bbox[0])*(b.bbox[3]-b.bbox[1])));
  return hits;
}
function mapRegionForBbox(bbox) { const h = mapRegionsForBbox(bbox); return h.length ? h[0] : null; }
/** Stapel (Spiegel von mapstyles.region_stack): in Deutschland alle Bundesländer
 *  um den Mittelpunkt, kleinste Fläche oben — die Dienste liefern außerhalb
 *  ihrer Grenzen durchsichtige PNGs. Sonst nur die eine Region. */
/** Regionsname in der Sprache der Oberfläche (i18n `mapregion.<id>`, sonst Katalogname). */
function mapRegionName(r) {
  if (!r) return "";
  try { return (typeof t === "function" ? t("mapregion." + r.id, r.name) : r.name) || r.name; } catch (_) { return r.name; }
}
/** 18.09.2026 — Schlüssel-Regionen, die den Mittelpunkt decken, aber keinen Wert haben (Spiegel: mapstyles.keyed_regions_missing). */
function mapKeyedRegionsMissing(bbox) {
  const b = mapBboxArray(bbox); if (!b) return [];
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  const kv = (mapCatalog().key_values || {}).regions || {};
  return mapCatalog().regions.filter(r => r.key && !kv[r.key] && r.bbox[0] <= cx && cx <= r.bbox[2] && r.bbox[1] <= cy && cy <= r.bbox[3]);
}
function mapRegionStack(bbox) {
  const h = mapRegionsForBbox(bbox);
  if (!h.length) return [];
  return h.slice(0, 4);   // alle Treffer, auch über Ländergrenzen (synchron zu mapstyles.region_stack)
}
function _stackAttribution(stack) {
  const out = [];
  stack.forEach((r, i) => { let a = r.attribution || ""; if (i && a.startsWith("Aerial imagery: ")) a = a.slice(16); if (a && !out.includes(a)) out.push(a); });
  return out.join(" | ");
}
/** Luftbild-Optik — Kern in ui/js/rz-mapadjust.js (05.09.2026, gemeinsam mit dem Render). */
function rzOrthoAdjust(adj) { return window.rzOrthoAdjustNorm(adj, mapCatalog().ortho_adjust_default || {}); }
function rzRasterAdjustPaint(adj) { return window.rzMapAdjustPaint(adj, mapCatalog().ortho_adjust_default || {}); }
/** Live anwenden: Luftbilder (rz-raster-*) per Paint, Vektorkarten per Abdunkel-Ebene. `def` = Standard je Stilart. */
function rzApplyRasterAdjust(map, adj, def) { return window.rzApplyMapAdjust(map, adj, def === undefined ? (mapCatalog().ortho_adjust_default || {}) : def); }
/** Relief-Regler (0…100) aus einem Optik-Dict; fehlend = Werk aus dem Katalog (17.09.2026). */
function rzOrthoRelief(adj) {
  const d = mapCatalog().ortho_relief_default; const def = (typeof d === "number") ? d : 0;
  const v = (adj && typeof adj === "object") ? parseFloat(adj.relief) : NaN;
  return Math.max(0, Math.min(100, isFinite(v) ? v : def));
}
window.rzOrthoRelief = rzOrthoRelief;
/** 23.10.2026 — Schlagschatten 0…100 (Standard 55); Deckkraft der Ebene = Wert × RZ_SCHATTEN_MAX. */
const RZ_SCHATTEN_DEF = 55, RZ_SCHATTEN_MAX = 0.85;
function rzOrthoSchatten(adj) {
  const v = (adj && typeof adj === "object") ? parseFloat(adj.schatten) : NaN;
  return Math.max(0, Math.min(100, isFinite(v) ? v : RZ_SCHATTEN_DEF));
}
window.rzOrthoSchatten = rzOrthoSchatten; window.RZ_SCHATTEN_MAX = RZ_SCHATTEN_MAX;

/** Kacheldichte (07.09.2026, Marc: „die ganze Insel ist unscharf") — Spiegel von
 *  mapstyles.tile_size_for: MapLibre wählt die Kachelstufe aus Zoom und tileSize, nicht
 *  aus dem Pixelmaßstab. Auf Retina (×2) und im Video (Video ÷ Vorschau, ×2,3 … ×4,7)
 *  wird jedes Kachelpixel sonst vergrößert. tileSize je Verdopplung halbieren → eine
 *  Kachelstufe tiefer, ≈ 1:1. Höchstens zwei Stufen. Bei Änderung beide pflegen. */
// 08.09.2026 — Projektion: Kugel nur im Weltraum-Anflug (bis Zoom 7), ab Zoom 9 Mercator, Übergang rein
// über den Zoom. MapLibres «globe» blendet erst zwischen Zoom 11 und 12 (Wanduhr + Fehlerkorrektur), und in
// dieser Zone kippt der Sichtkegel-Test der Kachelwahl je Bild → gröbere Kachel blitzt ein Bild lang auf.
// Kopflos gemessen (Masca): globe 40 Rücksprünge, dieser Ausdruck 3. Spiegel: core/mapstyles.PROJECTION.
const RZ_PROJECTION = { type: ["interpolate", ["linear"], ["zoom"], 7, "vertical-perspective", 9, "mercator"] };
// 25.12.2026 (Nutzerwunsch: „platte Landkartenansicht“ statt Weltkugel) — je Karte: map.__rzFlach (createMap opts.flach, danach applyMapStyle)
const RZ_PROJECTION_FLACH = { type: "mercator" };
const RZ_TILE_DENSITY_MAX_STEPS = 2;
// 16.12.2026 (Marc: „Weg 1“) — Vorschau zeigt die Kachelstufe des VIDEOS: Animator/Tour-Map setzen
// window.__rzKachelStufeVorschau = round(log2(Videobreite ÷ Kartenbreite)) (updateAnimatorViewport, Spiegel von
// core/szene.kachel_stufen). Sonst stand die eingebrannte Kartenschrift auf 100-%-Bildschirmen doppelt so groß in der
// Vorschau wie im Video. Andere Module (Inspektor, Web-Karte …) bleiben beim Bildschirm-Pixelmaß.
const RZ_KACHELSTUFE_MODULE = new Set(["animator", "tourmap", "reiseroute"]);
function rzTileSize(base) {
  const d = Math.max(1, Number(window.devicePixelRatio) || 1);
  let k = Math.round(Math.log2(d));
  let _mod = null; try { _mod = (typeof activeMod !== "undefined") ? activeMod : null; } catch (_) {}
  if (!window.__rzRenderMode && typeof window.__rzKachelStufeVorschau === "number" && RZ_KACHELSTUFE_MODULE.has(_mod)) {
    k = window.__rzKachelStufeVorschau;
  }
  if (RZ_KACHELSTUFE_MODULE.has(_mod)) window.__rzKachelStufeImStil = k;   // womit der aktuelle Stil gebaut ist
  // 07.09.2026 — Vorschau-Qualität (window.__rzTileDensityMax, s. app.js rzPreviewQuality): 0 = alte Dichte
  const maxK = (typeof window.__rzTileDensityMax === "number") ? window.__rzTileDensityMax : RZ_TILE_DENSITY_MAX_STEPS;
  k = Math.max(0, Math.min(maxK, k));
  return Math.max(32, (base || 256) >> k);
}
window.rzTileSize = rzTileSize;

/** 25.10.2026 — Farbkorrektur der Luftbilder (0…100) aus der Optik; wird je Kachel in der Weiche gerechnet
 *  (`?g=…`, core/farbkorrektur.py) statt als Leinwand-Ebene, die auf Apple-Grafik jedes Bild ausbremste. */
function rzOrthoFarbe(adj) {
  const v = (adj && typeof adj === "object") ? parseFloat(adj.grade) : NaN;
  return isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0;
}
window.rzOrthoFarbe = rzOrthoFarbe;
/** Kachel-Adresse der Weiche mit Farbkorrektur (vorhandenes `g=` wird ersetzt). Spiegel: mapstyles.mit_farbe. */
function rzMitFarbe(url, g) {
  const ohne = String(url).replace(/([?&])g=[^&]*(&|$)/, (m, a, b) => (b ? a : "")).replace(/[?&]$/, "");
  return g > 0 ? ohne + (ohne.includes("?") ? "&" : "?") + "g=" + g : ohne;
}
window.rzMitFarbe = rzMitFarbe;
/** 26.10.2026 (Marc: „default 1 … einen Regler bei der Satellitenkarte, dass man die schärfen kann“) —
 *  Nachschärfen der Landesluftbilder 0…200 % (100 = Stärke 1,0), fehlt der Wert: 100. Die Weiche schärft je Kachel (`s=`,
 *  core/farbkorrektur.schaerfen) — Linie, Pfeil, Schrift bleiben unberührt. Spiegel: mapstyles.ortho_schaerfe / mit_schaerfe. */
function rzOrthoSchaerfe(adj) {
  const v = (adj && typeof adj === "object") ? parseFloat(adj.schaerfe) : NaN;
  return isFinite(v) ? Math.max(0, Math.min(200, Math.round(v))) : 100;
}
window.rzOrthoSchaerfe = rzOrthoSchaerfe;
function rzMitSchaerfe(url, s) {
  const ohne = String(url).replace(/([?&])s=[^&]*(&|$)/, (m, a, b) => (b ? a : "")).replace(/[?&]$/, "");
  return s > 0 ? ohne + (ohne.includes("?") ? "&" : "?") + "s=" + s : ohne;
}
window.rzMitSchaerfe = rzMitSchaerfe;
/** 28.11.2026 — Winter: Schnee ab dieser Höhe in m (0 = aus), je Kachel in der Weiche (`w=`, core/schnee.py).
 *  Spiegel: mapstyles.ortho_schnee / mit_schnee. */
function rzOrthoSchnee(adj) {
  const v = (adj && typeof adj === "object") ? parseFloat(adj.schnee) : NaN;
  return isFinite(v) ? Math.max(0, Math.min(9000, Math.round(v))) : 0;
}
window.rzOrthoSchnee = rzOrthoSchnee;
function rzMitSchnee(url, w) {
  const ohne = String(url).replace(/([?&])w=[^&]*(&|$)/, (m, a, b) => (b ? a : "")).replace(/[?&]$/, "");
  return w > 0 ? ohne + (ohne.includes("?") ? "&" : "?") + "w=" + w : ohne;
}
window.rzMitSchnee = rzMitSchnee;

/** 27.10.2026 — Strichmuster für eine Ebene der Breite `ebeneW` zu einer gestrichelten Linie der Breite `lw`
 *  (`muster` in Linienbreiten, z. B. [3, 2]; ohne `ebeneW` = die Linie selbst).
 *  Bei runden Enden ragt jeder Strich um die halbe Ebenenbreite in die Lücke. Kontur (lw + 2 × Kontur) und Schatten
 *  (2,2 × lw) füllten die Lücken deshalb ganz, die Linie wirkte im Video durchgezogen. Jetzt hat jede Ebene die SICHTBARE
 *  Strichlänge der Linie (Kontur nur an den Seiten), dieselbe Periode und denselben Strich-MITTELPUNKT: MapLibre beginnt
 *  jedes Muster mit einem Strich bei 0, also liegt jeder Strich mittig auf 0 — vorn ein halber, hinten der andere halbe
 *  Strich, dazwischen eine winzige Fuge (vom Strich abgezogen, die Periode bleibt exakt), die die runden Enden schließen. Alle Ebenen der Linie (auch die blasse Strecke)
 *  benutzen dieses Muster, damit sie deckungsgleich bleiben. Spiegel: core/animator.py `_dash_fuer_breite`. */
function rzDashFuerBreite(muster, lw, ebeneW) {
  if (!Array.isArray(muster) || muster.length < 2) return null;
  if (!(lw > 0)) return muster.slice();
  const W = ebeneW > 0 ? ebeneW : lw, MIN = 0.04 * W, FUGE = 0.004 * W;
  const striche = []; let pos = 0;
  for (let i = 0; i + 1 < muster.length; i += 2) {
    striche.push({ mitte: pos + muster[i] * lw / 2, sicht: muster[i] * lw + lw });
    pos += (muster[i] + muster[i + 1]) * lw;
  }
  const P = pos, m0 = striche[0].mitte;
  const ber = striche.map(x => { const h = Math.max(MIN / 2, (x.sicht - W) / 2); return [x.mitte - m0 - h, x.mitte - m0 + h]; });
  const px = [ber[0][1]]; let cur = ber[0][1];
  for (let k = 1; k < ber.length; k++) { px.push(Math.max(FUGE, ber[k][0] - cur), ber[k][1] - ber[k][0]); cur = ber[k][1]; }
  px.push(Math.max(FUGE, P + ber[0][0] - cur), -ber[0][0] - FUGE, FUGE);   // die Fuge geht vom halben Strich ab: Periode bleibt P
  return px.map(v => v / W);
}

/** 25.10.2026 (Marc: „Glowstärke beim Track ändert nichts“) — Glow um eine Linie, Stärke 0…10. Vorher wuchs nur die
 *  Weichzeichnung (`line-blur` = Stärke) bei kaum breiterer Linie und 35 % Deckkraft: auf Luftbildern unsichtbar, der
 *  Regler machte „weicher“, nicht „stärker“. Jetzt reicht der Glow `aus` px über die Linie hinaus (2 … 18 px), läuft über
 *  diese Breite weich aus und wird deckender (30 … 75 %). Spiegel: core/animator.py `_glow_mass`, Ausdrücke `rzGlowAusdruck`. */
function rzGlowMass(lw, gs) {
  const g = Math.max(0, Math.min(10, +gs || 0)), aus = 2 + 1.6 * g;
  return { breite: (+lw || 0) + 2 * aus, blur: aus * 0.9, deck: Math.min(0.75, 0.3 + 0.045 * g) };
}
window.rzGlowMass = rzGlowMass;
/** Dieselbe Rechnung als MapLibre-Ausdrücke (Breite/Glow je Feature, z. B. Schwarm). */
function rzGlowAusdruck(breiteExpr, glowExpr) {
  const aus = ["+", 2, ["*", 1.6, ["min", 10, glowExpr]]];
  return { breite: ["+", breiteExpr, ["*", 2, aus]], blur: ["*", 0.9, aus], deck: ["min", 0.75, ["+", 0.3, ["*", 0.045, ["min", 10, glowExpr]]]] };
}
window.rzGlowAusdruck = rzGlowAusdruck;

/** 29.10.2026 (Marc, Masca: „das Startbild sieht verschwommen aus“) — Luftbild schon in der Übersicht? Nur wenn genau
 *  EIN Landesdienst im Stapel ist, sein Rechteck die Tour samt `ortho_frueh_rand_km` Umgebung enthält und kein anderer
 *  Dienst hineinreicht (sonst Nähte). Spiegel: mapstyles.ortho_frueh / ortho_fade. Liefert [von, bis] der Einblendung. */
function rzOrthoFade(stack, bbox) {
  const cat = mapCatalog(), std = cat.ortho_fade || [12, 13.5];
  const b = mapBboxArray(bbox);
  if (!b || !stack || stack.length !== 1 || !cat.ortho_fade_frueh) return std;
  const km = +cat.ortho_frueh_rand_km || 25, cy = (+b[1] + +b[3]) / 2;
  const dy = km / 111.32, dx = km / (111.32 * Math.max(0.05, Math.cos(cy * Math.PI / 180)));
  const u = [+b[0] - dx, +b[1] - dy, +b[2] + dx, +b[3] + dy], r = stack[0].bbox;
  if (!(r[0] <= u[0] && r[1] <= u[1] && u[2] <= r[2] && u[3] <= r[3])) return std;
  const kv = (cat.key_values || {}).regions || {};
  for (const o of cat.regions || []) {
    if (o.id === stack[0].id || (o.key && !kv[o.key])) continue;
    const ob = o.bbox;
    if (ob[0] < u[2] && u[0] < ob[2] && ob[1] < u[3] && u[1] < ob[3]) return std;
  }
  return cat.ortho_fade_frueh;
}
window.rzOrthoFade = rzOrthoFade;
function _stackStyle(stack, ortho, fadeZ) {
  const transparent = true;   // 04.09.2026: auch einzeln als PNG mit Alpha, sonst weiß außerhalb der Grenze (synchron zu mapstyles.stack_style)
  const sources = {}, layers = [];
  const proxy = (mapCatalog().proxy_base || "").replace(/\/$/, "");
  const farbe = proxy ? rzOrthoFarbe(ortho) : 0;
  // Untergrund (NASA Blue Marble) ganz unten: Meer, Ferne, Lücken der Landesdienste.
  const base = mapCatalog().base_layer;
  if (base && base.tiles) {
    sources["rz-base"] = { type: "raster", tiles: base.tiles.slice(), tileSize: rzTileSize(base.tileSize || 256), maxzoom: base.maxzoom || 8, attribution: base.attribution || "" };
    layers.push({ id: "rz-base", type: "raster", source: "rz-base", minzoom: 0 });
  }
  // 05.09.2026 — Sentinel-2 cloudless 2016 (EOX, CC BY-SA) weltweit zwischen Untergrund und Landesdiensten
  const sen = mapCatalog().sentinel_layer;
  if (sen && sen.tiles) {
    // 25.10.2026 — über die Weiche (Farbkorrektur je Kachel); ohne Weiche direkt bei EOX
    const senTiles = proxy ? [rzMitSchnee(rzMitFarbe(proxy + "/tile/sentinel/{z}/{x}/{y}", farbe), rzOrthoSchnee(ortho))] : sen.tiles.slice();   // 28.11.2026 + Schnee
    sources["rz-raster-sentinel"] = { type: "raster", tiles: senTiles, tileSize: rzTileSize(sen.tileSize || 256), maxzoom: sen.maxzoom || 14, attribution: sen.attribution || "" };
    const laySen = { id: "rz-raster-sentinel", type: "raster", source: "rz-raster-sentinel", minzoom: 0 };   // ohne Luftbild-Optik (Meer wurde schwarz)
    layers.push(laySen);
  }
  const orthoMin = mapCatalog().ortho_minzoom || 7;
  for (const r of stack.slice().reverse()) {
    const sid = transparent ? "rz-raster-" + r.id : "rz-raster";
    // Über die lokale Kachel-Weiche (CORS + Zwischenspeicher), wenn die App sie anbietet.
    const tiles = proxy ? [rzMitSchnee(rzMitSchaerfe(rzMitFarbe(proxy + "/tile/" + r.id + "/{z}/{x}/{y}" + (transparent ? "?t=1" : ""), farbe), rzOrthoSchaerfe(ortho)), rzOrthoSchnee(ortho))]
                        : (transparent ? (r.tiles_transparent || r.tiles) : r.tiles);
    const src = { type: "raster", tiles, tileSize: rzTileSize(256), minzoom: r.minzoom || orthoMin, maxzoom: r.maxzoom || 19, attribution: r.attribution || "" };
    if (r.scheme === "tms" && !proxy) src.scheme = "tms";
    sources[sid] = src;
    // 05.09.2026 (Spiegel von mapstyles.stack_style): Landesdienste erst ab ORTHO_FADE_FROM,
    // weich eingeblendet bis ORTHO_FADE_TO — darunter zeigt nur Sentinel-2 (einheitlich, keine Naht).
    const fade = fadeZ || mapCatalog().ortho_fade || [12, 13.5];   // Spiegel von mapstyles.ORTHO_FADE_* (06.09.2026: 12 → 13,5; 29.10.2026 früh: rzOrthoFade)
    const lay = { id: sid, type: "raster", source: sid, minzoom: fade[0] };
    const paint = Object.assign({}, rzRasterAdjustPaint(ortho), { "raster-opacity": ["interpolate", ["linear"], ["zoom"], fade[0], 0, fade[1], 1] });
    lay.paint = paint;
    layers.push(lay);
  }
  // 17.09.2026 — Relief (Hillshade aus den AWS-Geländedaten) über den Luftbildern, unter der
  // Beschriftung (Spiegel von mapstyles.stack_style). ortho.relief 0…100, 0 = unsichtbar.
  const cat = mapCatalog();
  const dem = cat.terrain && cat.terrain.aws ? _terrainSource("aws", "") : null;
  if (dem) {
    const rel = rzOrthoRelief(ortho);
    sources["rz-dem"] = dem;
    const paint = Object.assign({}, cat.relief_paint || {}, { "hillshade-exaggeration": +(rel / 100 * (cat.relief_max || 0.8)).toFixed(3) });
    layers.push({ id: "rz-hillshade", type: "hillshade", source: "rz-dem", minzoom: (cat.relief_minzoom != null ? cat.relief_minzoom : 6),
                  layout: { visibility: rel > 0 ? "visible" : "none" }, paint });
  }
  // 23.10.2026 (Marc: „ich will bessere Kartendarstellungen") — Schlagschatten aus dem Höhenmodell (core/schatten.py
  // über die Kachel-Weiche), über Luftbild und Relief, unter der Beschriftung. ortho.schatten 0…100.
  if (proxy && !window.__rzPreviewOhneSchatten) {   // 25.10.2026 — Vorschau «schnell»: ohne Schlagschatten
    const sch = rzOrthoSchatten(ortho);
    sources["rz-schatten"] = { type: "raster", tiles: [proxy + "/tile/schatten/{z}/{x}/{y}"], tileSize: 256, minzoom: 8, maxzoom: 14 };
    layers.push({ id: "rz-schatten", type: "raster", source: "rz-schatten", minzoom: 8,
                  layout: { visibility: sch > 0 ? "visible" : "none" },
                  paint: { "raster-opacity": +(sch / 100 * RZ_SCHATTEN_MAX).toFixed(3), "raster-resampling": "linear", "raster-fade-duration": 0 } });
  }
  const st = { version: 8, sources, layers };
  if (!window.__rzNoGlobe) st.projection = RZ_PROJECTION;
  return st;
}

/** Beschriftungs-Overlay über Raster-Stile (Spiegel von mapstyles.add_label_overlay).
 *  labels = {places, roads, pois, transit, admin}; null = nichts. */
function _addLabelOverlay(style, labels) {
  if (!labels || !style || typeof style !== "object") return style;
  const ov = mapCatalog().label_overlay;
  if (!ov || !ov.layers || !ov.layers.length) return style;
  style.sources = Object.assign({}, style.sources || {});
  style.sources.openmaptiles = Object.assign({}, ov.sources.openmaptiles, { attribution: ov.attribution || "" });
  style.glyphs = ov.glyphs; style.sprite = ov.sprite;
  style.layers = (style.layers || []).slice();
  for (const l0 of ov.layers) {
    const l = JSON.parse(JSON.stringify(l0));
    const g = (l.metadata && l.metadata.rz_group) || "";
    l.layout = Object.assign({}, l.layout || {}, { visibility: (labels[g] !== false) ? "visible" : "none" });
    style.layers.push(l);
  }
  return style;
}

function _rasterStyle(tiles, tileSize, maxzoom, attribution, scheme) {
  const src = { type: "raster", tiles: tiles, tileSize: rzTileSize(tileSize || 256), maxzoom: maxzoom || 19, attribution: attribution || "" };
  if (scheme === "tms") src.scheme = "tms";
  // KEIN Layer-maxzoom: über der letzten Kachelstufe wird hochskaliert, nicht schwarz.
  const st = { version: 8, sources: { "rz-raster": src }, layers: [{ id: "rz-raster", type: "raster", source: "rz-raster", minzoom: 0 }] };
  if (!window.__rzNoGlobe) st.projection = RZ_PROJECTION;   // Prüfstände ohne GPU: Globus aus
  return st;
}

function _terrainSource(name, maptilerKey) {
  const tdef = mapCatalog().terrain[name];
  if (!tdef) return null;
  const src = { type: "raster-dem", tileSize: tdef.tileSize, maxzoom: tdef.maxzoom };
  if (tdef.url) src.url = tdef.url;
  if (tdef.tiles) src.tiles = tdef.tiles.map(u => u.replace("{maptiler_key}", maptilerKey || ""));
  if (tdef.encoding) src.encoding = tdef.encoding;
  if (tdef.attribution) src.attribution = tdef.attribution;
  return src;
}

/**
 * Stil auflösen — Spiegel von core/mapstyles.resolve().
 * Liefert { key, requested, engine, style, terrain, attribution, region, notes[], badge, videoOk }.
 * `notes` sind Codes: no_mapbox_token | no_maptiler_key | no_coverage | unknown_style
 */
function resolveMapStyle(styleKey, bbox, wantTerrain, labels, ortho, look) {
  const cat = mapCatalog();
  const keys = cat.key_values || { mapbox: window._RZGPS_MAPBOX_TOKEN || "", maptiler: "" };
  const notes = [];
  let key = mapStyleKnown(styleKey) ? styleKey : mapDefaultStyle();
  if (key !== styleKey) notes.push("unknown_style");
  let d = mapStyleDef(key);
  const tok = (keys.mapbox || "").trim(), mt = (keys.maptiler || "").trim();
  if (d.provider === "mapbox" && !(tok.startsWith("pk.") && tok.length > 20)) { notes.push("no_mapbox_token"); key = "free_satellite"; d = mapStyleDef(key) || d; }
  if (d.provider === "maptiler" && !mt) { notes.push("no_maptiler_key"); key = "free_satellite"; d = mapStyleDef(key) || d; }
  let region = null, stack = [], gaps = [];
  if (d.kind === "gov") {
    stack = mapRegionStack(bbox);
    region = stack.length ? stack[0] : null;
    gaps = mapGapsForBbox(bbox);
    for (const g of gaps) notes.push("gap:" + g.id);
    if (!region && mapBboxArray(bbox)) notes.push("no_coverage");   // 05.09.2026: Stapel bleibt (Sentinel-2 weltweit)
    for (const m of mapKeyedRegionsMissing(bbox)) notes.push("no_key:" + m.id);   // 18.09.2026: Luftbild gäbe es, Schlüssel fehlt
  }
  let style;
  if (d.kind === "gov") style = _stackStyle(stack, ortho, rzOrthoFade(stack, bbox));
  else if (d.kind === "raster") style = _rasterStyle(d.tiles, d.tileSize, d.maxzoom, d.attribution);
  else if (d.kind === "look") style = _lookStyle(d, look, cat);
  else style = String(d.style_url || "").replace("{maptiler_key}", mt);
  if (d.kind === "gov") style = _addLabelOverlay(style, labels || null);   // 04.09.2026: Orte/Straßen/… über den Orthofotos
  const engine = d.provider === "mapbox" ? "mapbox" : "maplibre";
  const terrain = (wantTerrain !== false) ? _terrainSource(d.terrain, mt) : null;
  const tdef = cat.terrain[d.terrain] || {};
  return { key, requested: styleKey, engine, style, terrain, attribution: (terrain && tdef.attribution) || "",
           region: region ? { id: region.id, name: stack.map(r => mapRegionName(r)).join("/"), ids: stack.map(r => r.id) } : null, notes,
           badge: d.badge, videoOk: d.badge !== "video_rights" && d.badge !== "video_no", provider: d.provider, kind: d.kind,
           rights: rzStilStatus(key, stack.map(r => r.id)),   // 07.09.2026 Quellen-Register
           gaps: gaps.map(g => ({ id: g.id, name: g.name, reason: g.reason })) };
}

/** 07.10.2026 — Kartenlook (ui/js/kartenlook.js): Look des Projekts über der mitgelieferten Positron-Vorlage.
 *  Schummerung aus den Geländekacheln der Weiche (geklemmt — Meer flach), Meerestiefen aus den ungeklemmten
 *  (`/terrain-aws-roh/`) über das Kachelprotokoll `rztiefe://`. Ohne Übersetzer: das reine Positron. */
function _lookStyle(d, look, cat) {
  const K = window.rzKartenlook, basis = window.RZ_OFM_POSITRON;
  if (!K || !basis) return String(d.style_url || "");
  const L = (look && typeof look === "object") ? look : K.LOOKS.reiseatlas;
  const tdef = (cat && cat.terrain && cat.terrain.aws) || {};
  const dem = (tdef.tiles || [])[0] || "";
  const roh = dem.includes("/terrain-aws/") ? dem.replace("/terrain-aws/", "/terrain-aws-roh/") : dem;
  try { if (L.depths && roh && typeof maplibregl !== "undefined") K.tiefenProtokoll(maplibregl, roh); } catch (_) {}
  return K.stilAusLook(L, basis, { dem: dem || null, tiefen: (L.depths && roh) ? "rztiefe://{z}/{x}/{y}" : null,
                                   demAttribution: tdef.attribution || "" });
}

/** Lesbarer Vermerk zu einer Auflösung (leer, wenn nichts zu sagen ist). */
/** Bekannte Lücken (Spiegel von mapstyles.gaps_for_bbox). */
function mapGapsForBbox(bbox) {
  const b = mapBboxArray(bbox); if (!b) return [];
  return (mapCatalog().known_gaps || []).filter(g => b[0] <= g.bbox[2] && b[2] >= g.bbox[0] && b[1] <= g.bbox[3] && b[3] >= g.bbox[1]);
}

/**
 * Hinweis-Banner AUF der Karte (04.09.2026, Marc: „das muss klar in der App
 * kommuniziert werden … dann kommen solche Fragen erst gar nicht"). Ein Banner
 * je Schlüssel (`gap`, `no_coverage`, `server`); null = weg.
 */
function _escHtml(x) { return String(x == null ? "" : x).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])); }
// 15.10.2026 (Marc: „Die Meldung, dass es keine amtlichen Luftbilder für die Gegend gibt, kann ich gar nicht
// wegklicken.“) — jedes Banner hat ein ✕; weggeklickt bleibt genau DIESE Meldung (Schlüssel + Text) bis zum Neustart aus
const _rzBannerWeg = new Set();
// 01.11.2026 (Marc: „Wenn ich ohne amtliche Luftbilder durch den Assistenten klicke, kommt in jedem Schritt die Nachricht“)
// — jeder Schritt setzt den Kartenstil neu, der Hinweis verschwand und kam groß wieder. Jetzt: einmal groß, danach (nach
// 8 s) nur noch das Zeichen in der Ecke, der Text als Tooltip. Entfernen wartet 1,5 s,
// damit ein Stilwechsel ihn nicht kurz wegnimmt und wieder einblendet.
const _rzBannerGesehen = new Set();
// 03.11.2026 (Nutzer-Meldung: „Aktivierung der MapTiler-Karte war einfach durch Klick möglich, das geht jetzt nicht mehr“)
// — klein in der Ecke fehlten Text und Knöpfe, und ein Klick aufs Zeichen tat nichts. Jetzt klappt der Klick den Hinweis
// wieder auf; aufgeklappt bleibt er offen (auch nach einem Stilwechsel), bis ✕ ihn schließt.
const _rzBannerOffen = new Set();
function _rzBannerKompaktTitel(el, html) {
  const tmp = document.createElement("div"); tmp.innerHTML = html;
  el.title = (tmp.textContent || "") + " — " + t("map.banner.aufklappen", "Klicken zeigt den ganzen Hinweis");
}
function rzMapBanner(map, key, html) {
  if (!map || !map.getContainer) return;
  const c = map.getContainer();
  let wrap = c.querySelector(".rz-map-banners");
  if (!wrap) { wrap = document.createElement("div"); wrap.className = "rz-map-banners"; c.appendChild(wrap); }
  let el = wrap.querySelector(`[data-banner="${key}"]`);
  if (!html || _rzBannerWeg.has(key + "|" + html)) {
    if (el && _rzBannerWeg.has(key + "|" + el.dataset.html)) { el.remove(); return; }
    if (el && !el.__rzWegTimer) el.__rzWegTimer = setTimeout(() => { if (el.isConnected && el.__rzWegTimer) el.remove(); }, 1500);
    return;
  }
  if (el && el.__rzWegTimer) { clearTimeout(el.__rzWegTimer); el.__rzWegTimer = 0; }
  if (el && el.dataset.html === html) return;   // steht schon genau so da
  const sig = key + "|" + html;
  if (!el) { el = document.createElement("div"); el.className = "rz-map-banner"; el.dataset.banner = key; wrap.appendChild(el); }
  el.dataset.html = html;
  const ico = (typeof rzIcon === "function") ? rzIcon("triangle-alert", { size: 15 }) : "";
  const zu = (typeof rzIcon === "function") ? rzIcon("x", { size: 14 }) : "×";
  el.innerHTML = `<span class="rz-map-banner-ico">${ico}</span><span>${html}</span>`
    + `<button type="button" class="rz-map-banner-zu" title="${_escHtml(t("map.banner.zu", "Hinweis ausblenden"))}" aria-label="${_escHtml(t("map.banner.zu", "Hinweis ausblenden"))}">${zu}</button>`;
  el.querySelector(".rz-map-banner-zu").onclick = (ev) => { ev.stopPropagation(); _rzBannerWeg.add(key + "|" + html); _rzBannerOffen.delete(key + "|" + html); el.remove(); };
  // 07.10.2026 (Klicktest) — in kleinen Karten (Schnell-Video-Vorschau 9:16) füllte der Text die ganze Vorschau:
  // dort nur das Zeichen, der Text als Tooltip
  const schmal = !_rzBannerOffen.has(sig) && (((c.clientWidth || 0) > 0 && c.clientWidth < 380) || _rzBannerGesehen.has(sig));
  el.classList.toggle("rz-map-banner-kompakt", schmal);
  wrap.classList.toggle("rz-map-banners-kompakt", !!wrap.querySelector(".rz-map-banner-kompakt") && !wrap.querySelector(".rz-map-banner:not(.rz-map-banner-kompakt)"));   // in die Ecke, nicht über den Titel
  if (schmal) _rzBannerKompaktTitel(el, html); else el.removeAttribute("title");
  el.onclick = (ev) => {
    if (!el.classList.contains("rz-map-banner-kompakt")) return;
    ev.stopPropagation();
    _rzBannerOffen.add(sig);
    el.classList.remove("rz-map-banner-kompakt");
    el.removeAttribute("title");
    wrap.classList.toggle("rz-map-banners-kompakt", !wrap.querySelector(".rz-map-banner:not(.rz-map-banner-kompakt)"));
  };
  // nach 8 s gelesen: in die Ecke als Zeichen (Text als Tooltip) — auch ohne Neuaufbau
  if (!schmal && !_rzBannerOffen.has(sig)) setTimeout(() => {
    if (!el.isConnected || el.dataset.html !== html || _rzBannerOffen.has(sig)) return;
    _rzBannerGesehen.add(sig);
    _rzBannerKompaktTitel(el, html);
    el.classList.add("rz-map-banner-kompakt");
    wrap.classList.toggle("rz-map-banners-kompakt", !wrap.querySelector(".rz-map-banner:not(.rz-map-banner-kompakt)"));
  }, 8000);
}
window.rzMapBanner = rzMapBanner;

/** 19.10.2026 — Kartenstil aus einem Karten-Hinweis heraus wählen. Wer die Karte besitzt, hört auf
 *  „rz-kartenstil-wahl“ am Kartencontainer (Animator/Tour-Map: über #anim-style, also mit Projekt und ⌘Z) und ruft
 *  preventDefault; Archivkarten nehmen den gemeinsamen Archiv-Stil; sonst wird nur diese Karte umgestellt. */
function rzKarteStilWaehlen(map, key) {
  if (!map || !key) return "";
  const c = map.getContainer();
  const ev = new CustomEvent("rz-kartenstil-wahl", { bubbles: true, cancelable: true, detail: { key } });
  c.dispatchEvent(ev);
  if (ev.defaultPrevented) return "modul";
  if (c.classList.contains("rz-archivkarte") && typeof rzArchivStilSetzen === "function") { rzArchivStilSetzen(key); return "archiv"; }
  try { applyMapStyle(map, key, null); } catch (_) {}
  return "karte";
}
window.rzKarteStilWaehlen = rzKarteStilWaehlen;
/** Ist ein MapTiler-Schlüssel eingetragen? (Katalog aus den Einstellungen, wie resolveMapStyle) */
function rzHatMaptilerSchluessel() {
  try { const k = (mapCatalog().key_values || {}).maptiler; return !!String(k || "").trim(); } catch (_) { return false; }
}
// Ziele der beiden Knöpfe im Hinweis „nur grobes Satellitenbild“: MapTiler Satellit MIT Beschriftung (Anlass war
// „Ortsnamen nicht lesbar“) und eine OpenFreeMap-Karte mit Namen (ohne Schlüssel)
const RZ_STIL_SCHAERFER = "maptiler_hybrid", RZ_STIL_NAMEN = "ofm_liberty";

/** Abdeckungs-Banner aus einer Auflösung setzen/entfernen (Lücke, keine Abdeckung). */
function rzMapCoverageBanners(map, spec) {
  if (!map) return;
  const noCov = !!(spec && (spec.notes || []).includes("no_coverage"));
  // 19.10.2026 (Kommentar unter einem Video: „Karte verschwommen, Ortsnamen nicht lesbar“) — außerhalb der amtlichen
  // Luftbilder gibt es mit „Satellit (kostenlos)“ nur Sentinel-2 (10 m). Der Hinweis sagt das klar und bietet die zwei
  // Auswege direkt an. Leise wie bisher (✕ blendet aus), Strich-Symbole, nur in der Vorschau (Render blendet aus).
  const knopf = (aktion, icon, text, tip) => `<button type="button" class="rz-map-banner-aktion" data-rz-banner-aktion="${aktion}" title="${_escHtml(tip)}">`
    + `${typeof rzIcon === "function" ? rzIcon(icon, { size: 13 }) : ""}<span>${_escHtml(text)}</span></button>`;
  rzMapBanner(map, "no_coverage", noCov
    ? _escHtml(t("map.banner.no_coverage", "Hier gibt es keine amtlichen Luftbilder — nur das grobe Satellitenbild (Sentinel-2, 10 m). Straßen und Ortsnamen sind darin kaum zu erkennen."))
      + `<span class="rz-map-banner-aktionen">`
      + knopf("maptiler", "satellite", t("map.banner.no_coverage_maptiler", "MapTiler-Satellit (schärfer, kostenloser Schlüssel)"),
              t("map.banner.no_coverage_maptiler_tip", "Mit Schlüssel: auf MapTiler Satellit mit Beschriftung umstellen. Ohne: zeigt, wie du den kostenlosen Schlüssel bekommst und einträgst."))
      + knopf("namen", "map", t("map.banner.no_coverage_namen", "Kartenstil mit Namen"),
              t("map.banner.no_coverage_namen_tip", "Auf eine Karte mit Straßen und Ortsnamen umstellen (OpenFreeMap Liberty, ohne Schlüssel)"))
      + `</span>`
    : null);
  const el = noCov && map.getContainer().querySelector('.rz-map-banners [data-banner="no_coverage"]');
  if (el) el.querySelectorAll("[data-rz-banner-aktion]").forEach(b => {
    b.onclick = (ev) => {
      ev.stopPropagation();
      const a = b.dataset.rzBannerAktion;
      try { applog("info", "[map] Hinweis grobes Satellitenbild: " + a + (a === "maptiler" ? (rzHatMaptilerSchluessel() ? " (Schlüssel da)" : " (ohne Schlüssel)") : "")); } catch (_) {}
      if (a === "namen") { rzKarteStilWaehlen(map, RZ_STIL_NAMEN); return; }
      if (rzHatMaptilerSchluessel()) { rzKarteStilWaehlen(map, RZ_STIL_SCHAERFER); return; }
      // ohne Schlüssel: Einstellungen → Karten → MapTiler (Erklärung, Eingabefeld, „Wie bekomme ich einen Schlüssel?“)
      try { localStorage.setItem("rz_settings_subtab_karten", "maptiler"); } catch (_) {}
      if (typeof window.openSettingsModal === "function") window.openSettingsModal("karten");
      else if (typeof window.openMapTilerHelpModal === "function") window.openMapTilerHelpModal();
    };
  });
  const gaps = (spec && spec.gaps) || [];
  rzMapBanner(map, "gap", gaps.length
    ? _escHtml(t("map.banner.gap", "Für {gebiet} gibt es derzeit keine amtlichen Luftbilder — gezeigt wird Sentinel-2 (10 m, 2016).").replace("{gebiet}", gaps.map(g => g.name).join(", ")))
      + ` <small>${_escHtml(gaps.map(g => t("map.gap." + g.id + ".reason", g.reason)).join(" "))}</small>`
    : null);
}
window.rzMapCoverageBanners = rzMapCoverageBanners;

function mapStyleNoteText(spec) {
  if (!spec) return "";
  const parts = [];
  for (const n of spec.notes || []) {
    if (n === "no_mapbox_token") parts.push(t("mapstyle.note.no_mapbox_token", "Kein Mapbox-Token — Satellit (kostenlos) wird verwendet."));
    else if (n === "no_maptiler_key") parts.push(t("mapstyle.note.no_maptiler_key", "Kein MapTiler-Schlüssel — Satellit (kostenlos) wird verwendet."));
    else if (n === "no_coverage") parts.push(t("mapstyle.note.no_coverage", "Keine amtlichen Luftbilder für diesen Track — Sentinel-2 (10 m, 2016) wird gezeigt."));
    else if (n.startsWith("no_key:")) { const r = (mapCatalog().regions || []).find(x => x.id === n.slice(7)); parts.push(t("mapstyle.note.no_key", "Für {name} gibt es amtliche Luftbilder — mit eigenem Schlüssel (Einstellungen → Karten → Länder-Schlüssel).").replace("{name}", r ? mapRegionName(r) : n.slice(7))); }
  }
  if (spec.region) parts.push(t("mapstyle.note.region", "Luftbild: {name}").replace("{name}", spec.region.name));
  // 07.09.2026 — Rechtelage aus dem Quellen-Register (nur wenn nicht „geprüft und erlaubt")
  const r = spec.rights;
  if (r && r.status !== "true") {
    const srv = Object.keys(r.server || {});
    if (r.nein && r.nein.length) parts.push(t("mapstyle.note.rights_no", "Nicht für Videos frei: {ids}").replace("{ids}", r.nein.join(", ")));
    if (srv.length && r.status !== "false") parts.push(t("mapstyle.note.rights_server", "Kachelserver: Render nur nach Absprache ({ids})").replace("{ids}", srv.join(", ")));
    const offen = (r.offen || []).filter(i => !srv.includes(i));
    if (offen.length) parts.push(t("mapstyle.note.rights_unknown", "Rechte noch offen ({n} Quellen)").replace("{n}", String(offen.length)));   // 08.09.2026: Namen stehen in der Rechte-Tabelle (Seitenleiste ohne Fließtext)
  }
  return parts.join(" ");
}

/** <option>/<optgroup>-HTML der gemeinsamen Stilliste. opts.extraTop = HTML vor allem anderen. */
/* 09.10.2026 — EIN Kartenstil für alle Karten im Archiv (Medien-Karte, Tour-Seite, Lupe,
   Detailspalte, Ort-Dialog), einmal gewählt und gemerkt; der Animator behält seinen Stil je Projekt. Wählen über
   `rzArchivStilWahlHtml` + `rzArchivStilWahlBinden`; wer eine Karte zeigt, hört auf das Ereignis „rz-archiv-stil“. */
function rzArchivStil() {
  let k = null;
  try { k = localStorage.getItem("rz-archiv-stil"); } catch (_) {}
  const c = mapCatalog();
  const da = (key) => (c.styles || []).some(s => s.key === key && s.available !== false);
  if (k && da(k)) return k;
  if (k && k.startsWith("look:") && window.rzKartenlook && window.rzKartenlook.LOOKS[k.slice(5)]) return k;
  // 09.10.2026 (Marc: „nimm fürs Archiv als Standard die Nachtkarte“) — passt zur dunklen Oberfläche
  return da(RZ_ARCHIV_STANDARD) ? RZ_ARCHIV_STANDARD : mapDefaultStyle();
}
const RZ_ARCHIV_STANDARD = "ofm_nacht";
function rzArchivStilSetzen(key) {
  try { localStorage.setItem("rz-archiv-stil", key); } catch (_) {}
  window.dispatchEvent(new CustomEvent("rz-archiv-stil", { detail: { key } }));
}
function rzArchivStilWahlHtml(id) {
  // 09.10.2026 — die Karten-Looks (wie im Animator) zuerst, darunter alle Karten
  const jetzt = rzArchivStil(), K = window.rzKartenlook;
  const looks = K ? Object.keys(K.LOOKS).filter(x => x !== "natuerlich").map(x =>
    `<option value="look:${x}"${jetzt === "look:" + x ? " selected" : ""}>${t("look." + x, x)}</option>`).join("") : "";
  return `<label class="rz-stilwahl" title="${t("archiv.stil_tip", "Kartenstil für alle Karten im Archiv")}"><span aria-hidden="true">🗺</span>`
    + `<select id="${id}" class="lib-select">${looks ? `<optgroup label="${t("look.titel", "Look")}">${looks}</optgroup>` : ""}${mapStyleOptionsHtml(jetzt)}</select></label>`;
}
function rzArchivStilWahlBinden(root, id) {
  const sel = root && root.querySelector("#" + id);
  if (sel) sel.onchange = () => rzArchivStilSetzen(sel.value);
}

/* 09.10.2026 — Maßstab als Lineal (0 · 1 · 2 · 5 km) unten links, für die Karten im Archiv. Läuft mit MapLibre und
   Mapbox (eigene Steuerung, misst über `distanceTo` zwischen zwei Bildschirmpunkten, also auch bei Neigung richtig). */
function rzMassstab(map, ecke) {
  // Zugleich die Kennung „Archivkarte“: dunkle Zoom-Knöpfe wie im Farbkonzept (app.css)
  try { map.getContainer().classList.add("rz-archivkarte"); } catch (_) {}
  const ctrl = {
    onAdd(m) {
      this._m = m;
      const el = this._el = document.createElement("div");
      el.className = "rz-massstab maplibregl-ctrl mapboxgl-ctrl";
      this._neu = () => rzMassstabZeichnen(m, el);
      m.on("move", this._neu); m.on("resize", this._neu); m.on("load", this._neu);
      requestAnimationFrame(this._neu);
      return el;
    },
    onRemove() {
      const m = this._m;
      if (m) { m.off("move", this._neu); m.off("resize", this._neu); m.off("load", this._neu); }
      if (this._el) this._el.remove();
    },
  };
  try { map.addControl(ctrl, ecke || "bottom-left"); } catch (_) {}
  return ctrl;
}
/* 09.10.2026 — Start und Ziel einer Tour als Koralle-Stecknadeln (wie im Farbkonzept: Türkis = Route und Fotos,
   Koralle = Start/Ziel). `teile` = Liste von Linien; ein Rundweg (Start ≈ Ziel, < 60 m) bekommt nur eine Nadel.
   Gibt die Marker zurück, damit der Aufrufer sie beim Neuzeichnen entfernen kann. */
/** Rand für fitBounds auf Archivkarten: unten Platz für den Maßstab, rechts für die Zoom-Knöpfe. */
const RZ_ARCHIV_RAND = { top: 30, bottom: 52, left: 30, right: 52 };
function rzStartZiel(map, lib, teile) {
  const raus = [];
  const linien = (teile || []).filter(t => Array.isArray(t) && t.length > 1);
  if (!linien.length || !lib || !lib.Marker) return raus;
  const a = linien[0][0], z = linien[linien.length - 1][linien[linien.length - 1].length - 1];
  const nadel = (ll, art) => {
    const el = document.createElement("div");
    el.className = "rz-nadel ist-" + art;
    el.title = art === "start" ? t("archiv.karte_start", "Start") : t("archiv.karte_ziel", "Ziel");
    try { raus.push(new lib.Marker({ element: el, anchor: "bottom" }).setLngLat(ll).addTo(map)); } catch (_) {}
  };
  let rund = false;
  try { rund = new lib.LngLat(a[0], a[1]).distanceTo(new lib.LngLat(z[0], z[1])) < 60; } catch (_) {}
  nadel(a, "start");
  if (!rund) nadel(z, "ziel");
  return raus;
}
function rzMassstabZeichnen(m, el) {
  const LANG = 120;                           // höchstens so viele Pixel breit
  let mpp;
  try {
    const h = m.getContainer().clientHeight, y = Math.max(0, h - 24);
    const a = m.unproject([20, y]), b = m.unproject([20 + LANG, y]);
    mpp = a.distanceTo(b) / LANG;
  } catch (_) { return; }
  if (!isFinite(mpp) || mpp <= 0) { el.innerHTML = ""; return; }
  const max = mpp * LANG;
  const p10 = Math.pow(10, Math.floor(Math.log10(max)));
  const stufe = [5, 2, 1].find(s => s * p10 <= max) || 1;
  const gesamt = stufe * p10;
  // Teilstriche wie im Lineal: 0 1 2 5 · 0 0,5 1 2 · 0 0,5 1
  const alle = stufe === 5 ? [0, 0.2, 0.4, 1] : stufe === 2 ? [0, 0.25, 0.5, 1] : [0, 0.5, 1];
  const km = gesamt >= 1000, einheit = km ? "km" : "m", f = km ? 1000 : 1;
  const sprache = (document.documentElement.lang || undefined);
  const zahl = (v) => (Math.round(v / f * 100) / 100).toLocaleString(sprache);
  const breite = Math.round(gesamt / mpp);
  // Zwischenstriche nur, wo die Zahlen Platz haben (schmale Karte: nur 0 und Ende)
  const teile = [0];
  for (const t of alle.slice(1, -1)) if ((t - teile[teile.length - 1]) * breite >= 24 && (1 - t) * breite >= 30) teile.push(t);
  teile.push(1);
  el.style.width = breite + "px";
  el.innerHTML = `<div class="rz-massstab-linie"></div>` + teile.map((t, i) =>
    `<span class="rz-massstab-strich" style="left:${(t * 100).toFixed(2)}%"></span>`
    + `<span class="rz-massstab-zahl${i === 0 ? " ist-erste" : i === teile.length - 1 ? " ist-letzte" : ""}" style="left:${(t * 100).toFixed(2)}%">${zahl(gesamt * t)}${i === teile.length - 1 ? " " + einheit : ""}</span>`).join("");
}

function mapStyleOptionsHtml(currentKey, opts) {
  opts = opts || {};
  const cat = mapCatalog();
  const groups = cat.group_order || ["free", "maptiler", "mapbox"];
  const gLabel = { free: t("mapstyle.group.free", "Kostenlos · Video erlaubt"),
                   maptiler: t("mapstyle.group.maptiler", "MapTiler · eigener Schlüssel"),
                   mapbox: t("mapstyle.group.mapbox", "Mapbox · Video nur mit gekauften Rechten") };
  let html = opts.extraTop || "";
  for (const g of groups) {
    const items = cat.styles.filter(s => s.group === g);
    if (!items.length) continue;
    html += `<optgroup label="${gLabel[g] || g}">`;
    for (const s of items) {
      const sel = (s.key === currentKey) ? " selected" : "";
      const miss = s.available ? "" : " · " + t("mapstyle.missing_key", "Schlüssel fehlt");
      html += `<option value="${s.key}"${sel}>${mapStyleLabel(s.key)} · ${mapStyleBadgeText(s.key)}${miss}</option>`;
    }
    html += `</optgroup>`;
  }
  if (opts.extraBottom) html += opts.extraBottom;
  return html;
}

// Bis 03.09.2026 die einzige tokenfreie Karte; Leaflet-Module (Web-Karte,
// Tour-Map-HTML) und alte Tests lesen die Liste noch. Sie wird nach dem
// Katalog-Laden um `free_satellite` ergänzt (`_syncOsmTileStyles`).
const OSM_STYLE = _rasterStyle([OSM_TILE_URL], 256, 19, '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
const RZ_OSM_TILE_STYLES = {
  osm:          { label: "OpenStreetMap", url: OSM_TILE_URL, sub: [], max: 19, attr: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
  topo:         { label: "OpenTopoMap",   url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",              sub: ["a","b","c"],    max: 17, attr: 'Map data: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' },
  cyclosm:      { label: "CyclOSM",       url: "https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png", sub: ["a","b","c"], max: 20, attr: '© <a href="https://www.cyclosm.org/">CyclOSM</a> | © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
  humanitarian: { label: "Humanitarian",  url: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png",         sub: ["a","b","c"],    max: 20, attr: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> | Tiles: <a href="https://www.hotosm.org/">HOT</a>' },
};
function _syncOsmTileStyles() {
  RZ_OSM_TILE_STYLES.free_satellite = { label: t("mapstyle.free_satellite", "Satellit (kostenlos, Land wählt sich selbst)"), url: "", sub: [], max: 19, attr: "", gov: true };
}
/** Leaflet-Kachelebene für einen Stil der Web-Exporte; `bbox` = [lon_min, lat_min, lon_max, lat_max]. */
function rzLeafletTileLayer(styleId, bbox) {
  if (styleId === "free_satellite") {
    const stack = mapRegionStack(bbox);
    if (stack.length) {
      const transparent = true;   // 04.09.2026: auch einzeln als PNG mit Alpha, sonst weiß außerhalb der Grenze (synchron zu mapstyles.stack_style)
      const attr = _stackAttribution(stack);
      const orthoMin = mapCatalog().ortho_minzoom || 7;
      const mk = (r, a) => {
        const lf = (transparent && r.leaflet_transparent) ? r.leaflet_transparent : r.leaflet;
        const o = { maxZoom: 22, maxNativeZoom: lf.max || 19, minZoom: orthoMin, attribution: a };
        if (lf.wms) return L.tileLayer.wms(lf.wms.base, Object.assign(o, { layers: lf.wms.layers, format: lf.wms.format || "image/jpeg", version: "1.3.0", transparent: !!lf.wms.transparent }));
        return L.tileLayer(lf.url, Object.assign(o, { tms: !!lf.tms }));
      };
      const base = mapCatalog().base_layer;
      const layers = [];
      if (base && base.tiles) layers.push(L.tileLayer(base.tiles[0], { maxZoom: 22, maxNativeZoom: base.maxzoom || 8, attribution: base.attribution || "" }));
      const rev = stack.slice().reverse();          // groß → klein = unten → oben
      rev.forEach((r, i) => layers.push(mk(r, i === rev.length - 1 ? attr : "")));
      return L.layerGroup(layers);
    }
    styleId = "osm";
  }
  const s = RZ_OSM_TILE_STYLES[styleId] || RZ_OSM_TILE_STYLES.osm;
  // 14.09.2026 — in der App über die lokale Kachel-Weiche (User-Agent + Cache); direkt gesperrt die OSM
  // die WebView-Anfragen („Access blocked"). Exporte bauen ihre Adressen in Python und laden weiter direkt.
  const _weiche = (mapCatalog().proxy_base || "").replace(/\/$/, "");
  const _schluessel = RZ_OSM_TILE_STYLES[styleId] ? styleId : "osm";
  if (_weiche) {
    return L.tileLayer(_weiche + "/tile/" + _schluessel + "/{z}/{x}/{y}", { maxZoom: s.max || 19, attribution: s.attr || "" });
  }
  const urls = (s.sub && s.sub.length) ? s.sub.map((d) => s.url.replace("{s}", d)) : [s.url];
  return L.tileLayer(urls[0], { maxZoom: s.max || 19, subdomains: (s.sub || []).join(""), attribution: s.attr || "" });
}
/** GL-Style-8-Objekt (raster) für einen OSM-Stil — beide Engines rendern das. */
function osmRasterStyle(id) {
  const s = RZ_OSM_TILE_STYLES[id] || RZ_OSM_TILE_STYLES.osm;
  const _weiche = (mapCatalog().proxy_base || "").replace(/\/$/, "");   // 14.09.2026 — s. rzLeafletTileLayer
  if (_weiche) return _rasterStyle([_weiche + "/tile/" + (RZ_OSM_TILE_STYLES[id] ? id : "osm") + "/{z}/{x}/{y}"], 256, s.max, s.attr);
  const urls = (s.sub && s.sub.length) ? s.sub.map((d) => s.url.replace("{s}", d)) : [s.url];
  return _rasterStyle(urls, 256, s.max, s.attr);
}
/** True, wenn `key` ein OSM-Raster-Stil aus RZ_OSM_TILE_STYLES ist (ohne free_satellite). */
function isOsmStyleKey(key) { return !!(key && key !== "free_satellite" && Object.prototype.hasOwnProperty.call(RZ_OSM_TILE_STYLES, key)); }
window.RZ_OSM_TILE_STYLES = RZ_OSM_TILE_STYLES;
window.osmRasterStyle = osmRasterStyle;
window.isOsmStyleKey = isOsmStyleKey;
window.rzLeafletTileLayer = rzLeafletTileLayer;
window.resolveMapStyle = resolveMapStyle;
window.mapStyleOptionsHtml = mapStyleOptionsHtml;
window.mapStyleNoteText = mapStyleNoteText;
window.mapStyleVideoOk = mapStyleVideoOk;
window.mapStyleLabel = mapStyleLabel;
window.mapDefaultStyle = mapDefaultStyle;
window.mapCatalog = mapCatalog;
window.mapRegionForBbox = mapRegionForBbox;
window.mapRegionStack = mapRegionStack;

/** Engine der zuletzt gebauten Karte: "mapbox" | "osm" (= MapLibre). Historischer Name. */
let _mapMode = null;

/** Die GL-Bibliothek der zuletzt gebauten Karte (Marker/Popup-Konstruktoren). */
function mapLib() {
  return _mapMode === "osm" ? maplibregl : mapboxgl;
}
function getMapMode() { return _mapMode; }
function isOsmMode() { return _mapMode === "osm"; }
function isMapboxMode() { return _mapMode === "mapbox"; }

/**
 * Bis 03.09.2026 deckte das die Karten-Render-Module ohne Token ab. Seit der
 * Anbieterauswahl läuft alles auch ohne Token (kostenlose Stile) — die Sperre
 * ist Geschichte. Bleibt als No-op, damit alte Aufrufer nicht stolpern.
 */
function osmBlockOverlay(_targetEl) { return false; }
window.osmBlockOverlay = osmBlockOverlay;

/**
 * Erzeugt eine Karte passend zum Stil.
 *   opts.container, opts.common (Map-Optionen), opts.styleKey (bevorzugt),
 *   opts.mapboxStyle (alt: Mapbox-URL → Schlüssel), opts.bbox (Track-Rechteck für
 *   „Satellit (kostenlos)"), opts.terrain (true = Gelände des Stils gleich anhängen).
 * Returns: { map, engine: "mapbox"|"maplibre", lib, spec, styleKey }
 */
/** 07.09.2026 (Marc, Masca 2: «ruckelt in der Vorschau ganz schön heftig … Regler für schlechtere Qualität
 *  während der Vorschau») — Vorschau-Qualität aus den Einstellungen, NUR im Fenster (nie im Render):
 *  voll   = wie das Video (Kacheldichte 2 Stufen, Pixelmaßstab des Bildschirms, Geländenetz 128)
 *  flott  = Kacheldichte wie vor dem 07.09. (viermal weniger Kacheln je Bild)
 *  schnell = dazu Pixelmaßstab 1 (auf Retina ein Viertel der Pixel) und Geländenetz 64
 *  25.10.2026: flott/schnell = Gelände bis z15 statt z16, schnell = ohne Schlagschatten */
function rzPreviewQuality() {
  if (window.__rzRenderMode) return "voll";
  const q = (_settingsCache && _settingsCache.preview_quality) || "voll";
  return (q === "flott" || q === "schnell") ? q : "voll";
}
function rzApplyPreviewQuality() {
  const q = rzPreviewQuality();
  window.__rzTileDensityMax = (q === "voll") ? undefined : 0;
  // 30.09.2026 — Render: Kacheldichte kann die Szene vorgeben (__rzRenderMode.kachelStufen, 0 = keine Verfeinerung
  // nach Pixelmaßstab = ¼ der Kacheln; fehlt → wie bisher bis zu 2 Stufen)
  if (window.__rzRenderMode && typeof window.__rzRenderMode.kachelStufen === "number") window.__rzTileDensityMax = window.__rzRenderMode.kachelStufen;
  window.__rzPreviewPixelRatio = (q === "schnell") ? 1 : undefined;
  // 25.10.2026 (Marc, MacBook: Vorschau ruckelt seit der neuen Kartendarstellung) — die Lasten seit 0.9.810 auch hier:
  // «flott»/«schnell»: Gelände in der Vorschau nur bis z15 (wie vorher; die Feinstufe z16 vervierfacht die Gelände-
  // kacheln), «schnell»: dazu ohne Schlagschatten. Das Video rendert immer voll (oben: Render-Modus = «voll»).
  window.__rzPreviewDemMax = (q === "voll") ? undefined : 15;
  window.__rzPreviewOhneSchatten = (q === "schnell");
  window.__rzPreviewMesh = undefined;   // 08.09.2026: Netz bleibt 128 — 64 gab in «schnell» 171 statt 136 Flacker-Blöcke (30-fps-Aufnahme Masca) bei kaum Tempo
  return q;
}
window.rzPreviewQuality = rzPreviewQuality; window.rzApplyPreviewQuality = rzApplyPreviewQuality;

/** 20.10.2026 — Karten in Dialogen („Ort setzen“, „Tour aus Fotos“, Schnell-Video …) entstehen, während der Dialog noch
 *  aufgeht: die Zeichenfläche bekam 510 px, der Kasten hatte danach 614 px, rechts stand Sternenhimmel. MapLibre überhört
 *  die erste Größenmeldung seines eigenen Beobachters — kommt die neue Breite genau dann, bleibt die Fläche zu klein.
 *  Diese Wache vergleicht Fläche und Kasten und passt nur bei Abweichung an; im Render (Bild für Bild) ist sie aus. */
function _rzKarteMitwachsen(map) {
  if (typeof ResizeObserver !== "function" || !map || typeof map.getContainer !== "function") return;
  const el = map.getContainer();
  let tmr = 0;
  const pruefen = () => {
    tmr = 0;
    try {
      if (window.__rzStepMode || window.__rzRenderMode || !el.isConnected) return;
      const cv = typeof map.getCanvas === "function" ? map.getCanvas() : null;
      if (!cv) return;
      const w = el.clientWidth, h = el.clientHeight;
      const cw = parseFloat(cv.style.width) || cv.clientWidth, ch = parseFloat(cv.style.height) || cv.clientHeight;
      if (w > 0 && h > 0 && (Math.abs(w - cw) > 1 || Math.abs(h - ch) > 1)) map.resize();
    } catch (_) {}
  };
  const ro = new ResizeObserver(() => { if (!tmr) tmr = setTimeout(pruefen, 60); });
  ro.observe(el);
  try { map.once("remove", () => { try { ro.disconnect(); } catch (_) {} clearTimeout(tmr); }); } catch (_) {}
  map.__rzMitwachsen = pruefen;   // Prüfstand
}

function createMap(opts) {
  // 09.10.2026 — „look:<name>“ (Archiv-Stilwahl): einer der Karten-Looks über der Positron-Vorlage; „natuerlich“ = Luftbild
  if (opts && typeof opts.styleKey === "string" && opts.styleKey.startsWith("look:")) {
    const id = opts.styleKey.slice(5), K = window.rzKartenlook;
    opts = Object.assign({}, opts, id === "natuerlich" || !K || !K.LOOKS[id]
      ? { styleKey: "free_satellite" } : { styleKey: "kartenlook", look: K.LOOKS[id] });
  }
  rzApplyPreviewQuality();   // vor dem Stil-Aufbau: rzTileSize liest __rzTileDensityMax
  let key = opts.styleKey || (opts.mapboxStyle && _mapKeyFromMapboxUrl(opts.mapboxStyle)) || mapDefaultStyle();
  // Gelände IMMER mit auflösen (spec.terrain) — `opts.terrain` sagt nur, ob es
  // hier gleich angehängt wird; der Animator hängt es selbst an (applyTerrain).
  const spec = resolveMapStyle(key, opts.bbox || null, true, opts.labels || null, opts.ortho, opts.look);
  if (opts.flach && spec.engine === "maplibre" && spec.style) spec.style.projection = RZ_PROJECTION_FLACH;
  let map, lib;
  if (spec.engine === "mapbox") {
    _mapMode = "mapbox";
    const token = (mapCatalog().key_values || {}).mapbox || window._RZGPS_MAPBOX_TOKEN || "";
    mapboxgl.accessToken = token;
    lib = mapboxgl;
    // v0.9.246/274: maxZoom 18 — sonst zoomt man ins Daten-Nichts (schwarz).
    map = new mapboxgl.Map(Object.assign({ container: opts.container, style: spec.style, maxZoom: 18, maxPitch: 85, fadeDuration: 0 }, opts.common || {}));   // maxPitch 85: MapLibre-Standard ist 60 → Keyframes mit 76° wurden geklemmt (04.09.2026)   // fadeDuration 0: Symbol-Ebenen (Pfeil) folgen sofort statt 300 ms Überblendung (04.09.2026)
  } else {
    _mapMode = "osm";
    lib = maplibregl;
    const _pq = (window.__rzPreviewPixelRatio ? { pixelRatio: window.__rzPreviewPixelRatio } : {});   // 07.09.2026 Vorschau-Qualität «schnell»
    // 13.11.2026 (Nutzer-Meldung: Kartenbild fürs Fotobuch, ~20 MP) — MapLibre deckelt die Zeichenfläche auf 4096 px und
    // zieht alles darüber weich hoch (betraf auch 4K-Video mit Supersampling). Im Render bis RZ_RENDER_MAX_KANTE (Spiegel von
    // core/animator.py RENDER_MAX_KANTE), höchstens bis zur Grenze der Grafikkarte.
    if (window.__rzRenderMode) _pq.maxCanvasSize = rzRenderMaxCanvas();
    map = new maplibregl.Map(Object.assign({ container: opts.container, style: spec.style, maxZoom: 20, maxPitch: 85, fadeDuration: 0 }, _pq, opts.common || {}));   // maxPitch 85: MapLibre-Standard ist 60 → Keyframes mit 76° wurden geklemmt (04.09.2026)   // fadeDuration 0: Symbol-Ebenen (Pfeil) folgen sofort statt 300 ms Überblendung (04.09.2026)
  }
  map.__rzEngine = spec.engine;
  map.__rzFlach = !!opts.flach;   // 25.12.2026 — flache Karte statt Weltkugel
  // 15.09.2026 (Marc: „bei allen Karten unten der Hinweis, wo es herkommt, wie im Inspektor: klein, aber
  // da und über die ganze Breite"). Nicht in der Animator-/Tour-Map-/Reiseroute-Vorschau: dort ist die
  // Quellenzeile Teil des Videos und wird in den Render-Einstellungen gestaltet (quellenleiste: false).
  if (opts.quellenleiste !== false) {
    try { const c = map.getContainer(); if (c) c.classList.add("rz-quellenleiste"); } catch (_) {}
  }
  // 04.09.2026 (Beta-Tester: „CyclOSM bleibt schwarz") — antwortet ein
  // Kachel-Dienst nicht (502/Timeout), blieb die Karte stumm schwarz. Jetzt
  // einmal je Karte und Dienst ein Hinweis mit dem Host, nicht öfter als
  // alle 30 s.
  try {
    const seen = {};
    map.on("error", (ev) => {
      const e = ev && ev.error; const u = (ev && ev.tile && ev.tile.tileID) ? "" : "";
      const msg = (e && (e.message || String(e))) || "";
      const url = (e && (e.url || (e.resource && e.resource.url))) || (ev && ev.source && ev.source.url) || "";
      const m = /https?:\/\/([^\/]+)/.exec(url || msg); const host = m ? m[1] : "";
      const status = e && (e.status || e.statusCode || (/\((4\d\d|5\d\d)\)/.exec(msg) || /\b(4\d\d|5\d\d)\b/.exec(msg) || [])[1]);
      if (!host && !status) return;
      const key = host || "?"; const now = Date.now();
      // 27.09.2026 (Klicktest IN-26): ohne HTTP-Status („Load failed (0)“) ist das meist eine
      // abgebrochene Kachel — beim Einpassen einer großen Tour springt die Ansicht, MapLibre bricht
      // offene Ladevorgänge ab. Ein einzelner solcher Fehler löste den Hinweis aus, obwohl der Dienst
      // lief. Ohne Status erst ab dem dritten Fehler desselben Dienstes binnen 10 s warnen.
      // 25.10.2026 — die eigene Kachel-Weiche (127.0.0.1) meldet echte Ausfälle des Dienstes dahinter mit HTTP-Status; ohne
      // Status ist das eine abgebrochene/abgewiesene Verbindung (Kartenaufbau unter Last), kein „Dienst antwortet nicht“
      if (!status && /^(127\.0\.0\.1|localhost)(:|$)/.test(key)) { try { applog("info", "[map] Kachel abgebrochen (Weiche) " + key + " " + msg.slice(0, 120)); } catch (_) {} return; }
      if (!status) {
        const f = (seen["~" + key] || []).filter((t0) => now - t0 < 10000);
        f.push(now); seen["~" + key] = f;
        if (f.length < 3) { try { applog("info", "[map] Kachel abgebrochen/fehlgeschlagen " + key + " " + msg.slice(0, 120)); } catch (_) {} return; }
      }
      if (seen[key] && now - seen[key] < 30000) return;
      seen[key] = now;
      const text = t("map.tile_error", "Kartendienst antwortet nicht ({host}{status}) — Kacheln fehlen. Später nochmal versuchen oder anderen Stil wählen.").replace("{host}", key).replace("{status}", status ? " · " + status : "");
      try { rzMapBanner(map, "server", _escHtml(text)); } catch (_) {}
      try { if (map.__rzServerBannerTimer) clearTimeout(map.__rzServerBannerTimer); map.__rzServerBannerTimer = setTimeout(() => { try { rzMapBanner(map, "server", null); } catch (_) {} }, 20000); } catch (_) {}
      try { applog("warn", "[map] Kachel-Fehler " + key + " " + (status || "") + " " + msg.slice(0, 120)); } catch (_) {}
    });
    map.once("load", () => { map.__rzGeladen = true; try { rzMapCoverageBanners(map, spec); } catch (_) {} });   // __rzGeladen: s. onMapReady
  } catch (_) {}
  map.__rzSpec = spec;
  map.__rzStyleKey = spec.key;
  // 04.09.2026 (Marc: „wir wollen überall WYSIWYG") — Beschriftungen in der
  // Vorschau im Render-Maßstab: nach jedem Stil-Aufbau neu skalieren.
  try {
    map.on("style.load", () => { map.__rzLabelOrig = null; setTimeout(() => { try { rzScaleMapLabels(map); } catch (_) {} }, 0); });
    map.once("load", () => { try { rzScaleMapLabels(map); } catch (_) {} });
  } catch (_) {}
  // „Stil fertig" im Mapbox-Sinn (Style-JSON geladen). MapLibres isStyleLoaded()
  // meldet erst true, wenn auch alle Kacheln da sind — bei Raster + Gelände in
  // Bewegung also fast nie; Warteschleifen im Animator drehten sich dann endlos.
  map.__rzStyleReady = false;
  try { map.on("style.load", () => { map.__rzStyleReady = true; rzGlobeForMapLibre(map); }); } catch (_) {}
  if (opts.terrain === true) rzApplyMapTerrain(map, spec, opts.exaggeration);
  // 02.09.2026 — Prüfstand-Haken: die zuletzt gebaute Karte nach außen geben,
  // damit headless (Playwright) Kamera-Zustände auslesbar sind.
  try { window.__rzLetzteKarte = map; } catch (_) {}
  try { _rzKarteMitwachsen(map); } catch (_) {}
  try { applog && applog("info", `[map] ${opts.container}: Stil ${spec.key} (gewünscht ${key}) · ${spec.engine}` + (spec.region ? ` · ${spec.region.name}` : "") + (spec.notes.length ? ` · ${spec.notes.join(",")}` : "")); } catch (_) {}
  return { map, engine: spec.engine, lib, spec, styleKey: spec.key };
}

/** 03.09.2026 (Marc: „ein Weltanflug geht mit dem freien Satellit nicht mehr?") —
 *  MapLibre 5 kann die Weltkugel; Mapbox macht sie von selbst. Für Style-URLs
 *  (OpenFreeMap, MapTiler) nach dem Laden setzen, Raster-Stile tragen sie schon
 *  im JSON. Dazu ein dunkler Hintergrund, sonst schwebt die Kugel vor Weiß. */
function rzGlobeForMapLibre(map) {
  try {
    if (!map) return;
    if (map.__rzEngine === "mapbox") {   // Mapbox: ausdrücklich flach; sonst entscheidet der Stil (null = wieder dessen Vorgabe)
      if (map.__rzFlach && map.setProjection) map.setProjection("mercator");
      else if (map.__rzFlachWar && map.setProjection) map.setProjection(null);
      map.__rzFlachWar = !!map.__rzFlach;
      return;
    }
    if (map.__rzEngine !== "maplibre") return;
    if (map.__rzFlach) {   // flache Karte (steht schon im Stil): dahinter kein Sternenhimmel
      const cf = map.getContainer && map.getContainer();
      if (cf) { if (window.rzStarsApply) rzStarsApply(cf, { enabled: false }); else cf.style.background = "#05070d"; }
      return;
    }
    // Kopflose Prüfstände ohne GPU: der Globus kostet dort Sekunden je Bild und
    // blockiert die Klick-Prüfungen — selftest_ui.py setzt die Flagge.
    if (window.__rzNoGlobe) return;
    if (typeof map.setProjection === "function") {
      const pr = map.getProjection && map.getProjection();
      // 08.09.2026: Zoom-Ausdruck statt «globe» (s. RZ_PROJECTION) — nie mehr auf «globe» zurücksetzen
      if (!pr || JSON.stringify(pr.type) !== JSON.stringify(RZ_PROJECTION.type)) map.setProjection(RZ_PROJECTION);
    }
    const c = map.getContainer && map.getContainer();
    if (c) { if (window.rzStarsApply) rzStarsApply(c, window.__rzStarsOpts); else c.style.background = "#05070d"; }   // Sternenhimmel (rz-stars.js)
  } catch (_) {}
}
window.rzGlobeForMapLibre = rzGlobeForMapLibre;

/** Gelände des Stils an die Karte hängen (Quellname 'mapbox-dem' — historisch). */
/**
 * MapLibre (03.09.2026, Seebensee): Nach dem Einschalten des Geländes blieb
 * `transform.elevation` (Höhe unter dem Bildmittelpunkt) bei 0 m, obwohl das
 * Gelände dort auf 2350 m liegt — die Kamera steckte im Berg, die Vorschau
 * zeigte Fels von innen (der Render setzt die Kamera erst NACH dem Gelände
 * und war korrekt). Weder easeTo noch recalculateZoomAndCenter halfen;
 * `setCenterElevation` mit der gemessenen Höhe schon. Einmal nach dem ersten
 * `idle` (Geländekacheln da) und nach jeder Kamerafahrt nachziehen — eine
 * Abfrage, billig. Wird von rzApplyMapTerrain UND Animator.applyTerrain gerufen
 * (synchron zu animator/tourmap — beide nutzen diesen Helfer).
 */
function rzSeatMapLibreCenter(map) {
  if (!map || map.__rzEngine !== "maplibre" || typeof map.setCenterElevation !== "function") return;
  // halten: nach einer Kamerabewegung die Kamera stehen lassen (s. unten); beim ersten Sitz nach dem Einschalten des
  // Geländes NICHT — da soll der Ausschnitt gleich bleiben, also wie bisher heben
  // 26.12.2026 — der erste Sitz wartet auf `idle`. Spielt inzwischen die ruhige Kamera, kam er erst nach dem Stopp dran und
  // hob sie doch (gemessen 7–77 m). Hat die ruhige Kamera die Stellung schon mit genau diesem Gelände (gleiche Überhöhung)
  // gesetzt, bleibt sie stehen; ohne Gelände oder mit anderer Überhöhung gesetzt → wie bisher heben.
  const seat = (halten) => {
    try {
      if (map.isMoving && map.isMoving()) return;
      // 08.09.2026 (Marc: "im Render folgt die Kamera dem Gelaende, in der Vorschau nicht"):
      // Im Schrittmodus (Render) NIE nachsitzen. Dort setzt rzMlCamApply die Mittelpunkt-Hoehe
      // je Bild selbst (feste Stuetzstellen-Hoehe, ruhige Kamera). Zwischen zwei Renderbildern
      // steht die Karte laenger still als die 300 ms unten (Warten auf Kacheln, gemessen ~380 ms),
      // also feuerte dieser Sitz je Bild und zog die Kamera aufs Gelaende: gemessen 119 Sitze auf
      // 120 Bilder, Mittelpunkt-Hoehe exakt gleich der Gelaendehoehe, Schwankung bis 300 m je Bild.
      // In der Vorschau feuert er nie (0 Sitze gemessen), weil die Uhr jedes Bild neu bewegt.
      if (window.__rzStepMode && window.__rzPreviewStep && window.__rzPreviewStep.ready) return;
      if (map.__rzFlugMitte) return;   // 05.10.2026 — Flug in der Luft: die Mitte liegt bewusst in Flughöhe
      if (!map.getTerrain || !map.getTerrain()) return;
      // 29.10.2026 (Marc, Bildschirmaufnahme „Oderlandweg“, Überhöhung 4: nach einem Klick in die Zeitleiste sprang die
      // Karte an einer Stelle dauernd zwischen zwei Ansichten) — setCenterElevation ist für MapLibre selbst eine
      // Kamerabewegung (moveend → nächster Sitz). Lieferte die Gelände-Abfrage mit der neuen Kamerahöhe eine andere
      // Höhenkachel-Stufe (grob 193 m, fein 469 m), sprang der Sitz endlos hin und her. Darum je Kamerastellung (Mitte,
      // Zoom, Neigung, Drehung) höchstens EIN Sitz; erst eine echte Kamerabewegung erlaubt den nächsten.
      const c = map.getCenter();
      const stellung = [c.lng.toFixed(6), c.lat.toFixed(6), (+map.getZoom()).toFixed(4), (+map.getPitch()).toFixed(2), (+map.getBearing()).toFixed(2)].join(",");
      if (map.__rzSeatStellung === stellung) return;
      const e = map.queryTerrainElevation(c);
      const have = map.getCenterElevation ? map.getCenterElevation() : 0;
      if (e != null && isFinite(e) && Math.abs(e - (have || 0)) > 1) {
        map.__rzSeatStellung = stellung;
        // 31.10.2026 (Marc, MacBook: „wenn ich die Vorschau stoppe, sackt die Kamera minimal ab … manchmal auch ein Stück
        // hoch“) — die ruhige Kamera setzt je Stützstelle eine feste Mittelpunkt-Höhe (wie das Video). Nach dem Stopp zog
        // dieser Sitz die Mitte aufs Gelände, und setCenterElevation verschiebt bei gleicher Mitte und gleichem Zoom die
        // ganze Kamera um den Unterschied (gemessen +15 m / −45 m → 1–2 px, je nach Stelle hoch oder runter). Jetzt bleibt
        // eine Stellung der ruhigen Kamera, die seitdem niemand bewegt hat, wie sie ist — Kamera, Mitte und Zoom. Erst nach
        // Ziehen, Zoomen oder einem Keyframe-Sprung sitzt die Mitte wieder auf. Steckt die Kamera im Gelände (Seebensee:
        // Mitte auf 0 m), wird wie bisher gehoben.
        const fest = map.__rzFestStellung === stellung && (halten === true || map.__rzFestUeberhoehung === map.getTerrain().exaggeration);
        if (!(fest && window.rzMlCamFrei && window.rzMlCamFrei(map, have))) map.setCenterElevation(e);
        if (map.triggerRepaint) map.triggerRepaint();
      }
    } catch (_) {}
  };
  map.once("idle", () => seat(false));
  // Nach Kamerafahrten NICHT bei jedem moveend (der Probelauf feuert eines
  // pro Bild → jeder Sitz ein kleiner Kamerasprung = Ruckeln, Marc 04.09.),
  // sondern erst, wenn die Karte 300 ms still steht.
  if (!map.__rzSeatBound) {
    map.__rzSeatBound = true;
    let timer = null;
    map.on("moveend", () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = null; seat(true); }, 300); });
    map.on("movestart", () => { if (timer) { clearTimeout(timer); timer = null; } });
  }
}
window.rzSeatMapLibreCenter = rzSeatMapLibreCenter;

function rzApplyMapTerrain(map, spec, exaggeration) {
  if (!map || !spec || !spec.terrain) return;
  const run = () => {
    try {
      // Nie mitten in einer Kamerafahrt (MapLibre: „reading 'wrap'"-Absturz).
      if (map.isMoving && map.isMoving()) { map.once("moveend", () => setTimeout(run, 30)); return; }
      if (!map.getSource("mapbox-dem")) map.addSource("mapbox-dem", spec.terrain);
      map.setTerrain({ source: "mapbox-dem", exaggeration: (exaggeration != null ? exaggeration : 1.0) });
      rzSeatMapLibreCenter(map);
    } catch (e) { try { applog("warn", "[map] Gelände: " + e); } catch (_) {} }
  };
  if (map.isStyleLoaded && map.isStyleLoaded()) run(); else map.once("style.load", run);
}
window.rzApplyMapTerrain = rzApplyMapTerrain;
/** Style-JSON geladen? (Mapbox-Semantik; s. createMap.) Für Guards vor addSource/addLayer. */
function rzStyleReady(map) {
  if (!map) return false;
  if (map.__rzStyleReady === true) return true;
  if (map.__rzStyleReady === false) return false;   // wird gerade gewechselt
  // ui-falle-ok: reine Zustandsabfrage für Guards — die Aufrufer holen sich per _whenStyleReady/idle selbst nach
  try { return !map.isStyleLoaded || map.isStyleLoaded(); } catch (_) { return false; }
}
window.rzStyleReady = rzStyleReady;

/**
 * Stil auf eine bestehende Karte anwenden. Bleibt die Engine gleich → setStyle;
 * sonst { needsRemount: true } — der Aufrufer speichert den Stil und ruft
 * `window.remountActiveModule()`.
 */
function applyMapStyle(map, styleKey, bbox, opts) {
  opts = opts || {};
  const spec = resolveMapStyle(styleKey, bbox || null, true, opts.labels || null, opts.ortho, opts.look);
  if (!map) return { needsRemount: true, spec };
  if (map.__rzEngine && spec.engine !== map.__rzEngine) return { needsRemount: true, spec };
  map.__rzSpec = spec; map.__rzStyleKey = spec.key;
  try { rzMapCoverageBanners(map, spec); rzMapBanner(map, "server", null); } catch (_) {}   // Stilwechsel = neuer Versuch
  // MapLibre stolpert, wenn beim Stilwechsel noch Gelände aktiv ist (die
  // DEM-Quelle verschwindet unter dem Gelände weg → „_checkLoaded of undefined",
  // und das Gelände kam danach nie zurück). Erst abhängen, dann wechseln; der
  // Aufrufer hängt es nach `style.load` wieder an.
  // Laufende Kamerafahrt (fitBounds nach dem Track-Laden) erst anhalten: ein
  // setStyle mitten in der Fahrt ließ MapLibre in „Attempting to run(), but is
  // already running" hängen — die Karte war danach tot.
  try { if (map.stop) map.stop(); } catch (_) {}
  try { if (map.getTerrain && map.getTerrain()) map.setTerrain(null); } catch (_) {}
  map.__rzStyleReady = false;
  // Kartenform gleich im Stil: nach dem Laden umgeschaltet blieben Höhenkacheln auf „reloading“ hängen → schwarze Flächen
  if (map.__rzFlach && spec.engine === "maplibre" && spec.style) spec.style.projection = RZ_PROJECTION_FLACH;
  try { map.setStyle(spec.style, { diff: false }); } catch (e) { try { applog("warn", "[map] setStyle: " + e); } catch (_) {} }
  if (opts.terrain === true) rzApplyMapTerrain(map, spec, opts.exaggeration);
  return { needsRemount: false, spec };
}
window.applyMapStyle = applyMapStyle;

/**
 * Kleiner Stil-Schalter über der Karte (Geotagger, Inspektor, Archiv).
 *   o.section — Einstellungs-Abschnitt (Modul-Slug), o.getMap(), o.getBbox(),
 *   o.onApplied(spec) — nach setStyle (Layer neu aufbauen).
 */
function attachMapStyleControl(containerEl, o) {
  if (!containerEl) return null;
  const section = o.section;
  const cur = ((_settingsCache && _settingsCache[section] && _settingsCache[section].map_style) || mapDefaultStyle());
  const wrap = document.createElement("div");
  wrap.className = "rz-style-ctrl";
  wrap.innerHTML = `<select title="${t("animator.field.style", "Karten-Stil")}">${mapStyleOptionsHtml(cur)}</select><div class="rz-style-note muted"></div>`;
  containerEl.appendChild(wrap);
  const sel = wrap.querySelector("select"), note = wrap.querySelector(".rz-style-note");
  const showNote = (spec) => { const txt = mapStyleNoteText(spec); note.textContent = txt; note.hidden = !txt; };
  try { const m = o.getMap && o.getMap(); if (m && m.__rzSpec) showNote(m.__rzSpec); } catch (_) {}
  sel.addEventListener("change", () => {
    const v = sel.value;
    const patch = {}; patch[section] = { map_style: v };
    saveSettings(patch, { immediate: true });
    // Ein Stilwechsel wirft alle Quellen/Ebenen weg — statt jedes Modul seine
    // Ebenen nachbauen zu lassen, wird das Modul neu aufgebaut (dauert einen
    // Wimpernschlag und deckt auch den Engine-Wechsel Mapbox ↔ MapLibre ab).
    if (window.remountActiveModule) window.remountActiveModule();
  });
  return { el: wrap, refresh: (spec) => showNote(spec) };
}
window.attachMapStyleControl = attachMapStyleControl;

/** 28.12.2026 (Nutzerwunsch: eingescannte Fotos von Hand verorten, „den genauen Punkt zu finden ist mühsam“) — Suchfeld für
 *  Orte auf einer Karte: Ort, Adresse oder Koordinate → Treffer, Klick fliegt hin und steckt eine Nadel. Sucht mit Enter
 *  oder nach kurzer Tipppause (route_geocode: Photon/Nominatim, Koordinaten ohne Netz). o: getMap(), getLib(), onOrt(h).
 *  Rückgabe { el, weg() } — weg() beim Verlassen des Moduls rufen. */
function attachOrtSuche(containerEl, o) {
  if (!containerEl) return null;
  const e = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const w = document.createElement("div"); w.className = "rz-ortsuche";
  const ph = t("karte.ortsuche.ph", "Ort, Adresse oder Koordinate suchen");
  w.innerHTML = `<div class="rz-ortsuche-feld">${rzIcon("search", { size: 15 })}<input type="text" placeholder="${e(ph)}" aria-label="${e(ph)}" autocomplete="off" spellcheck="false"><button type="button" hidden title="${e(t("karte.ortsuche.leeren", "Suche leeren"))}">${rzIcon("x", { size: 14 })}</button></div><div class="rz-ortsuche-liste" hidden></div>`;
  containerEl.prepend(w);
  const inp = w.querySelector("input"), x = w.querySelector("button"), li = w.querySelector(".rz-ortsuche-liste");
  let tmr = null, nadel = null, tot = false, treffer = [], an = -1, gesucht = "";
  const nadelWeg = () => { try { if (nadel) nadel.remove(); } catch (_) {} nadel = null; };
  const zu = () => { li.hidden = true; an = -1; };
  const markiere = (i) => { an = i; li.querySelectorAll("[data-i]").forEach((b) => b.classList.toggle("ist-an", +b.dataset.i === i)); };
  const hin = (h) => {
    const map = o.getMap && o.getMap(), lib = o.getLib && o.getLib(), ll = [+h.lon, +h.lat]; if (!map || !isFinite(ll[0]) || !isFinite(ll[1])) return;
    clearTimeout(tmr); inp.value = gesucht = h.name || inp.value; x.hidden = false; zu(); nadelWeg();
    try { if (lib) nadel = new lib.Marker({ color: "#ff896b" }).setLngLat(ll).addTo(map); } catch (_) {}
    map.flyTo({ center: ll, zoom: Math.max(15, map.getZoom()), duration: 1200 });
    if (o.onOrt) o.onOrt(h);
  };
  const suche = async (sofort) => {
    clearTimeout(tmr);
    const txt = inp.value.trim(); if (txt.length < 2) { zu(); return; }
    gesucht = txt; treffer = []; an = -1; li.hidden = false;
    li.innerHTML = `<div class="muted"><span class="spinner"></span> ${e(t("orte.sucht", "Sucht …"))}</div>`;
    let r = null, nah = null;
    try { const m = o.getMap && o.getMap(); if (m && m.getZoom() > 6) { const c = m.getCenter(); nah = [c.lng, c.lat]; } } catch (_) {}
    try { r = await api().route_geocode(txt, 6, nah); } catch (_) {}   // warte-ok: „Sucht …“ steht in der Liste
    if (tot || inp.value.trim() !== txt || gesucht !== txt) return;
    treffer = (r && r.ok && r.results) || [];
    if (!treffer.length) {
      li.innerHTML = `<div class="muted">${e(r && r.ok ? t("karte.ortsuche.nichts", "Nichts gefunden. Versuch es mit Ort und Land.") : t("karte.ortsuche.fehler", "Die Suche ist gerade nicht erreichbar. Prüf die Internetverbindung."))}</div>`;
      return;
    }
    li.innerHTML = treffer.map((h, i) => `<button type="button" data-i="${i}">${rzIcon("map-pin", { size: 14 })}<span>${e(h.name)}</span></button>`).join("");
    li.querySelectorAll("[data-i]").forEach((b) => { b.onclick = () => hin(treffer[+b.dataset.i]); });
    if (sofort && treffer.length === 1) hin(treffer[0]);
  };
  inp.addEventListener("input", () => { clearTimeout(tmr); gesucht = ""; x.hidden = !inp.value; if (inp.value.trim().length < 3) { zu(); return; } tmr = setTimeout(() => suche(false), 500); });
  inp.addEventListener("focus", () => { if (treffer.length > 1) li.hidden = false; });
  inp.addEventListener("keydown", (ev) => {
    ev.stopPropagation();   // Tasten des Moduls (Rücktaste = Foto entfernen, Pfeile) gelten nicht im Suchfeld
    const offen = !li.hidden && treffer.length;
    if (ev.key === "Enter") { ev.preventDefault(); if (offen && gesucht === inp.value.trim()) hin(treffer[Math.max(0, an)]); else suche(true); }
    else if ((ev.key === "ArrowDown" || ev.key === "ArrowUp") && offen) { ev.preventDefault(); markiere((an + (ev.key === "ArrowDown" ? 1 : -1) + treffer.length) % treffer.length); }
    else if (ev.key === "Escape") { zu(); inp.blur(); }
  });
  x.onclick = () => { clearTimeout(tmr); inp.value = gesucht = ""; treffer = []; x.hidden = true; zu(); nadelWeg(); inp.focus(); };
  const draussen = (ev) => { if (!w.contains(ev.target)) zu(); };
  document.addEventListener("pointerdown", draussen, true);
  return { el: w, weg: () => { tot = true; clearTimeout(tmr); document.removeEventListener("pointerdown", draussen, true); nadelWeg(); w.remove(); } };
}
window.attachOrtSuche = attachOrtSuche;

/** Katalog + Schlüssel vom Backend holen, damit die Kartenfabrik ohne async läuft. */
async function initMapToken() {
  try {
    const cat = await api().map_catalog();
    if (cat && cat.styles) window.RZ_MAP_CATALOG = cat;
    const tok = (cat && cat.key_values && cat.key_values.mapbox) || "";
    window._RZGPS_MAPBOX_TOKEN = tok;
    _mapMode = (tok && tok.startsWith("pk.")) ? "mapbox" : "osm";
  } catch (_) {
    try { const tok = await api().get_mapbox_token(); window._RZGPS_MAPBOX_TOKEN = tok || ""; } catch (__) { window._RZGPS_MAPBOX_TOKEN = ""; }
    _mapMode = (window._RZGPS_MAPBOX_TOKEN.startsWith("pk.")) ? "mapbox" : "osm";
  }
  try { _syncOsmTileStyles(); } catch (_) {}
}

// ── Modal-System ────────────────────────────────────────────────────────────

/**
 * Öffnet das globale Modal. Wenn schon offen, wird's einfach gefüllt.
 * options: { title, body (HTML), footer (HTML), closable (default true),
 *            onClose: () => void }
 *
 * Liefert ein Update-Objekt zurück mit `.update({title, body, footer})`
 * und `.close()`.
 */
/* Ein Dialog über dem anderen — mit Rückweg.
 *
 * Es gibt genau EIN Overlay im HTML. Bisher überschrieb jeder neue Dialog
 * dessen Inhalt, und beim Schließen war alles zu. Das traf einen ganz normalen
 * Weg: Einstellungen öffnen → Sprache und Qualität ändern → „Wie bekomme ich
 * einen Token?" anklicken → lesen → „OK" — und der **komplette
 * Einstellungsdialog war weg**, alle Änderungen verloren, ohne jede Meldung.
 * Ebenso über das Hilfe-Menü und den Über-Dialog.
 *
 * Jetzt merkt sich `_modalStack`, was vorher zu sehen war. Schließt der obere
 * Dialog, kommt der darunter zurück. Wer dabei seine Knöpfe wieder verdrahten
 * muss, gibt beim Öffnen des oberen Dialogs `restorePrevious` mit.
 */
const _modalStack = [];

function openModal(options = {}) {
  const overlay = document.getElementById("modal-overlay");
  const titleEl = document.getElementById("modal-title");
  const bodyEl  = document.getElementById("modal-body");
  const footEl  = document.getElementById("modal-footer");
  const closeEl = document.getElementById("modal-close");
  const boxEl   = document.getElementById("modal");

  // `openModal({})` ist im ganzen Code das etablierte Idiom für „mach den
  // aktuellen Dialog zu" — es steht an 43 Stellen hinter OK- und
  // Abbrechen-Knöpfen. Ein Aufruf OHNE Inhalt ist also kein neuer Dialog und
  // darf nichts stapeln: Sonst legt er den offenen Dialog beiseite, und das
  // folgende `.close()` holt ihn sofort wieder hervor — das Fenster bleibt
  // offen, der Knopf wirkt tot. Genau so gemeldet („Über Reisezoom GPS Studio
  // hat der OK Button keine Funktion"), und es traf JEDEN dieser Knöpfe.
  const _hatInhalt = options.title !== undefined || options.body !== undefined
    || options.footer !== undefined;

  // Steht schon ein Dialog offen? Dann beiseitelegen statt überschreiben.
  if (!overlay.hidden && _hatInhalt) {
    // Was der Nutzer eingetippt oder angehakt hat, steht NUR in der
    // Eigenschaft, nicht im Markup — `innerHTML` würde es verlieren. Also
    // vorher ins Attribut spiegeln. Ohne das käme der Einstellungsdialog zwar
    // zurück, aber mit den Werten von vor der Bearbeitung: derselbe Verlust,
    // nur unauffälliger.
    try {
      bodyEl.querySelectorAll("input, textarea, select").forEach(el => {
        if (el.type === "checkbox" || el.type === "radio") {
          if (el.checked) el.setAttribute("checked", "");
          else el.removeAttribute("checked");
        } else if (el.tagName === "SELECT") {
          Array.from(el.options).forEach(o => {
            if (o.selected) o.setAttribute("selected", "");
            else o.removeAttribute("selected");
          });
        } else if (el.tagName === "TEXTAREA") {
          el.textContent = el.value;
        } else {
          el.setAttribute("value", el.value);
        }
      });
    } catch (e) { console.warn("Modal-Zustand sichern:", e); }

    // 28.11.2026 (Klicktest: Datei per Finder geöffnet, während „Neu in Version …“ offen war — danach reagierte
    // „Nein, danke“ nicht, und nach dem × lief der App-Start nicht weiter): Der Dialog darunter kam nur als HTML-Text
    // zurück — ohne seine Knopf-Handler und ohne seinen eigenen ×-/Daneben-Klick (der hing noch am oberen Dialog,
    // dessen onClose da schon verbraucht war; das „Fertig“-Signal des unteren ging verloren). Jetzt: die echten
    // Knoten aufheben (Handler bleiben dran) und ×/Daneben-Klick des unteren Dialogs merken. Wer selbst neu
    // verdrahtet (`restorePrevious`), bekommt wie bisher den HTML-Stand — sonst hinge jeder addEventListener doppelt.
    const _knoten = (el) => { const f = document.createDocumentFragment(); while (el.firstChild) f.appendChild(el.firstChild); return f; };
    const _html = { body: bodyEl.innerHTML, footer: footEl.innerHTML };
    _modalStack.push({
      title: titleEl.textContent,
      body: _html.body,
      footer: _html.footer,
      bodyKnoten: _knoten(bodyEl),
      footerKnoten: _knoten(footEl),
      closeKlick: closeEl.onclick,
      overlayKlick: overlay.onclick,
      closable: closeEl.style.visibility !== "hidden",
      klasse: boxEl ? boxEl.className : "modal",
      restore: typeof options.restorePrevious === "function"
        ? options.restorePrevious : null,
    });
  }

  let onClose = options.onClose;
  let closable = options.closable !== false;

  function render(opts) {
    if (opts.title !== undefined) titleEl.textContent = opts.title;
    if (opts.body  !== undefined) bodyEl.innerHTML = opts.body;
    if (opts.footer !== undefined) footEl.innerHTML = opts.footer;
    if (opts.closable !== undefined) {
      closable = opts.closable;
      closeEl.style.visibility = closable ? "" : "hidden";
    }
    if (opts.onClose !== undefined) onClose = opts.onClose;
  }

  render(options);
  // 02.09.2026, beim Durchtesten gefunden: Ein neuer Dialog, der seine Knöpfe
  // im Rumpf mitbringt (z. B. „Ordner & Einlesen"), ließ die Fußzeile des
  // VORIGEN Dialogs stehen. Nach einem abgebrochenen Löschdialog stand
  // darunter plötzlich ein roter „Tour und diese Projekte löschen" — in einem
  // Fenster, das damit nichts zu tun hat.
  //
  // Nur beim ÖFFNEN leeren, nicht bei `update()`: Dort wird oft nur der Rumpf
  // erneuert, und die Fußzeile soll stehen bleiben.
  if (_hatInhalt && options.footer === undefined) footEl.innerHTML = "";
  // 24.10.2026 — `options.klasse`: Zusatzklasse für dieses Fenster (z. B. breiter Schnell-Einstieg mit Bildern);
  // gilt nur, solange es offen ist — beim Schließen und beim Zurückholen des Dialogs darunter wieder weg.
  if (_hatInhalt && boxEl) boxEl.className = "modal" + (options.klasse ? " " + options.klasse : "");
  overlay.hidden = false;

  function close() {
    const darunter = _modalStack.pop();
    if (darunter) {
      // Den vorherigen Dialog zurückholen statt alles zuzumachen.
      titleEl.textContent = darunter.title;
      if (typeof darunter.restore === "function" || !darunter.bodyKnoten) {
        bodyEl.innerHTML = darunter.body;
        footEl.innerHTML = darunter.footer;
      } else {
        bodyEl.replaceChildren(darunter.bodyKnoten);
        footEl.replaceChildren(darunter.footerKnoten);
      }
      closeEl.style.visibility = darunter.closable ? "" : "hidden";
      closable = darunter.closable;
      if (boxEl) boxEl.className = darunter.klasse || "modal";
      overlay.hidden = false;
      // × und Daneben-Klick gehören wieder dem Dialog darunter (mit SEINEM onClose)
      if (darunter.closeKlick !== undefined) closeEl.onclick = darunter.closeKlick;
      if (darunter.overlayKlick !== undefined) overlay.onclick = darunter.overlayKlick;
      if (typeof onClose === "function") {
        const fn = onClose; onClose = null;
        fn();
      }
      // Der Inhalt allein nützt nichts, wenn danach kein Knopf mehr reagiert:
      // `innerHTML` bringt die Ereignis-Handler nicht zurück.
      if (typeof darunter.restore === "function") {
        try { darunter.restore(); } catch (e) { console.warn("Modal-Restore:", e); }
      }
      return;
    }
    overlay.hidden = true;
    bodyEl.innerHTML = "";
    footEl.innerHTML = "";
    if (boxEl) boxEl.className = "modal";
    closeEl.style.visibility = "";
    closeEl.onclick = null;
    overlay.onclick = null;
    if (typeof onClose === "function") {
      const fn = onClose; onClose = null;
      fn();
    }
  }

  closeEl.onclick = () => { if (closable) close(); };
  overlay.onclick = (e) => { if (e.target === overlay && closable) close(); };

  return { update: render, close };
}

/** Alles zumachen — auch die darunterliegenden Dialoge. Für Abläufe, die
 *  wirklich beim Nullpunkt landen sollen.
 *
 *  Nicht über `openModal({}).close()`: Solange ein Dialog offen ist, legt
 *  `openModal` den aktuellen Zustand auf den Stapel — und `close()` holte ihn
 *  sofort wieder hervor. Das Fenster blieb offen. Also direkt aufräumen. */
function closeAllModals() {
  _modalStack.length = 0;
  const overlay = document.getElementById("modal-overlay");
  if (!overlay) return;
  const bodyEl = document.getElementById("modal-body");
  const footEl = document.getElementById("modal-footer");
  const closeEl = document.getElementById("modal-close");
  overlay.hidden = true;
  if (bodyEl) bodyEl.innerHTML = "";
  if (footEl) footEl.innerHTML = "";
  if (closeEl) { closeEl.style.visibility = ""; closeEl.onclick = null; }
  const boxEl = document.getElementById("modal");
  if (boxEl) boxEl.className = "modal";
  overlay.onclick = null;
}

function toast(msg, type = "info", durationMs = 3200) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className = "toast " + (type || "info");
  t.hidden = false;
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => { t.hidden = true; }, durationMs);
}

// Wartet auf pywebview-Bereitschaft
function whenApiReady() {
  return new Promise(resolve => {
    if (api()) return resolve();
    window.addEventListener("pywebviewready", () => resolve(), { once: true });
  });
}

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k === "html") e.innerHTML = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(e.style, v);
    else e.setAttribute(k, v);
  }
  for (const c of children) {
    if (c == null) continue;
    if (typeof c === "string") e.appendChild(document.createTextNode(c));
    else e.appendChild(c);
  }
  return e;
}

function debounce(fn, ms = 200) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// ── i18n ───────────────────────────────────────────────────────────────────

let _i18nStrings = {};
let _i18nMeta = { active: "en", requested: "auto", system_locale: "en", available: [] };

async function loadI18n() {
  try {
    const res = await api().i18n_get_strings();
    _i18nStrings = res.strings || {};
    _i18nMeta = {
      active: res.active,
      requested: res.requested,
      system_locale: res.system_locale || res.active,
      available: res.available || [],
    };
  } catch (err) {
    console.warn("[i18n] load failed", err);
  }
  uebersetzeMarkup();
  // 31.08.2026 (Beta-Tester: „las pestañas salen en Alemán") — Bausteine, die VOR
  // den Sprachdateien gerendert haben (Topbar-Projekt-Knopf), rendern auf
  // dieses Signal hin neu, statt auf ihrem deutschen Fallback sitzenzubleiben.
  try { window.dispatchEvent(new CustomEvent("rz-i18n-ready")); } catch (_) {}
}

/** Übersetzt festes HTML anhand von `data-i18n`-Attributen.
 *
 * Warum es das gibt (28.08.2026): In `index.html` stehen ein paar
 * Beschriftungen fest im Markup, weil die Seite lädt, bevor die Sprachdateien
 * da sind — „Datei neu wählen", der Titel des Schließen-Knopfs. Die blieben
 * IMMER deutsch, auch in der spanischen Oberfläche; einem Beta-Tester fiel
 * genau das auf. Einzelne Zuweisungen in JS wären dieselbe Falle für die
 * nächste Beschriftung, deshalb ein allgemeiner Weg:
 *
 *   <button data-i18n="gpxbar.pick_again">Datei neu wählen</button>
 *   <button data-i18n-title="common.close" title="Schließen">✕</button>
 *
 * Der deutsche Text im HTML bleibt als Rückfall stehen — fehlt der Schlüssel
 * oder scheitert das Laden, steht dort weiterhin etwas Lesbares.
 */
function uebersetzeMarkup(wurzel) {
  const w = wurzel || document;
  try {
    w.querySelectorAll("[data-i18n]").forEach(el => {
      const wert = t(el.getAttribute("data-i18n"), el.textContent.trim());
      if (wert) el.textContent = wert;
    });
    w.querySelectorAll("[data-i18n-title]").forEach(el => {
      const wert = t(el.getAttribute("data-i18n-title"), el.getAttribute("title") || "");
      if (wert) el.title = wert;
    });
    w.querySelectorAll("[data-i18n-placeholder]").forEach(el => {
      const wert = t(el.getAttribute("data-i18n-placeholder"), el.getAttribute("placeholder") || "");
      if (wert) el.placeholder = wert;
    });
  } catch (err) {
    console.warn("[i18n] Markup:", err);
  }
}

/**
 * Übersetzungs-Lookup mit `{name}`-Platzhaltern.
 *
 * v0.9.459 — zweites Argument darf jetzt ein **Fallback-Text** sein:
 *   t("some.key", "Deutscher Text")   → zeigt den Text, wenn der Key fehlt
 *   t("some.key", { name: x })        → Platzhalter (Alt-Signatur, unverändert)
 *   t("some.key", "Hallo {name}", { name: x }) → Fallback MIT Platzhaltern
 *
 * Der gesamte Code schrieb schon immer `t("key", "Text")` in der Annahme,
 * das zweite Argument sei ein Fallback — war es aber nie: der Text wurde als
 * (unbenutztes) Platzhalter-Objekt behandelt und bei fehlendem Key stand der
 * rohe Key in der UI. Diese Signatur schaltet ~780 vorhandene Fallbacks
 * scharf, ohne die 11 Platzhalter-Aufrufe zu brechen.
 */
/** Pace aus km/h: „5:23 min/km“ (11.10.2026, für Läufer). Unter ~1,5 km/h (Stehen, Pause) „—“ statt einer Riesenzahl.
 *  27.10.2026 — `je` = "mi" rechnet je Meile („8:40 min/mi“). */
function fmtPace(kmh, je) {
  const v = Number(kmh);
  if (!(v >= 1.5) || !isFinite(v)) return "—";
  const mi = je === "mi";
  let sek = Math.round(3600 * (mi ? 1.609344 : 1) / v);
  const m = Math.floor(sek / 60), s = sek - m * 60;
  return m + ":" + String(s).padStart(2, "0") + (mi ? " min/mi" : " min/km");
}
window.fmtPace = fmtPace;

// 11.10.2026 (Beta-Tester unter Windows zog Fotos hinein, nichts passierte) — unter Windows ist Hineinziehen abgeschaltet
// (app.py: WebView2 AllowExternalDrop). Gibt es zu einem Text eine Fassung „<key>@win“, gilt dort diese.
const _RZ_WIN = /Windows/i.test((typeof navigator !== "undefined" && navigator.userAgent) || "");
function t(key, fallbackOrParams, maybeParams) {
  const store = _i18nStrings || {};
  if (_RZ_WIN && store[key + "@win"]) key = key + "@win";
  const hasKey = Object.prototype.hasOwnProperty.call(store, key)
    && store[key] != null && store[key] !== "";
  let s, params;
  if (typeof fallbackOrParams === "string") {
    s = hasKey ? store[key] : fallbackOrParams;   // 2. Arg = Fallback-Text
    params = maybeParams;                          // 3. Arg (optional) = Platzhalter
  } else {
    s = hasKey ? store[key] : key;
    params = fallbackOrParams;                     // 2. Arg = Platzhalter (Alt-Signatur)
  }
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      s = s.split("{" + k + "}").join(String(v));
    }
  }
  return s;
}

/** Anzeigename eines Projekts. Das Backend legt das Standard-Projekt mit dem festen Namen
 *  „Standard" an und erkennt es daran (core/projekte.py) — gespeichert bleibt er deshalb deutsch,
 *  gezeigt wird er in der App-Sprache (29.09.2026, i18n-Durchgang). */
function rzProjektName(name) {
  return (!name || name === "Standard") ? t("topbar.project.default_name", "Standard") : name;
}
window.rzProjektName = rzProjektName;

function i18nMeta() { return _i18nMeta; }

/**
 * „?"-Erklärblasen (v0.9.501, aus dem GPX-Inspektor herausgelöst).
 *
 * Native `title`-Tooltips sind in einer WebView unzuverlässig — sie erscheinen
 * spät, mal gar nicht, und ihr Aussehen lässt sich nicht steuern. Deshalb ein
 * eigenes Popup mit `position: fixed`, das auch aus einem scrollbaren Panel
 * herausragen darf.
 *
 * Aufruf einmal je Modul-Mount mit dem Wurzelelement. Alles mit der Klasse
 * `rz-q` (oder `gpxi-q`, historisch) und einem `data-tip` bekommt die Blase.
 * Klick schaltet um, damit es auch ohne Maus (Touch) erreichbar bleibt.
 */
function initHelpTips(scope) {
  // 09.09.2026 — Nur noch ein Tooltip-System: `.rz-q`/`.gpxi-q` mit `data-tip`
  // bedient der Hover-Helfer unten (.rz-hilfe-tip), der auch `[data-tip]` kennt.
  // Diese Funktion bleibt als Aufrufpunkt der Module bestehen, tut aber nichts
  // mehr — vorher zeichneten beide Helfer je eine Blase übereinander.
  return;
}

/** Ein „?"-Symbol mit Erklärblase. `text` wird als Attribut gesetzt, also escapen. */
function helpTip(text) {
  const sicher = String(text).replace(/&/g, "&amp;").replace(/"/g, "&quot;")
    .replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<span class="rz-q" data-tip="${sicher}" role="button" tabindex="0">?</span>`;
}

/**
 * Zahl aus Nutzereingabe robust parsen (v0.9.459).
 *
 * Deutsche Tastaturen tippen das Dezimalkomma: `parseFloat("2,5")` liefert in
 * JS aber **2** (es stoppt am Komma) — der Nutzer wollte 2,5 und bekam
 * kommentarlos 2. `<input type="number">` filtert je nach macOS-Locale das
 * Komma unterschiedlich, deshalb kann es bis hierher durchrutschen. Wir
 * ersetzen das erste Komma durch einen Punkt und fallen bei Unparsbarem auf
 * `fallback` zurück (statt NaN, das sich stumm weiterfrisst).
 */
function parseNum(value, fallback = 0) {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (value == null) return fallback;
  // Nur das ERSTE Komma ist Dezimaltrenner; Tausenderpunkte gibt es in den
  // Feldern nicht (kleine Zahlen wie 2,5 / 45 / 1920).
  const n = parseFloat(String(value).trim().replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Öffnet das Bug-Report-Modal: zeigt Marc's Mail-Adresse + Subject + Body
 * mit Copy-Buttons. User kopiert was er braucht und fügt's in sein
 * Webmail/Mail-Programm ein. (Der frühere mailto-Knopf ist seit 10.09.2026 weg.)
 *
 * @param {string} context - Optional, z.B. Crash-Kurzfehler
 */
async function openBugReportModal(context = "") {
  const r = await rzWarten("prepare_bug_report", () => api().prepare_bug_report(context || ""));
  if (!r || !r.ok) {
    toast(t("error.bugreport", "Bug-Report konnte nicht vorbereitet werden"), "error", 4000);
    return;
  }
  const escapeHtml = (s) => String(s ?? "").replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));

  openModal({
    title: t("bugreport.title"),
    body: `
      <p class="muted" style="margin:0 0 12px 0; font-size:12px; line-height:1.5;">
        ${t("bugreport.intro")}
      </p>

      <div style="display:flex; gap:8px; align-items:center; margin-bottom:8px;">
        <div style="flex:1; min-width:0;">
          <div style="font-size:11px; color:var(--text-muted); letter-spacing:0.5px; text-transform:uppercase;">${t("bugreport.label.to")}</div>
          <div style="font-family:ui-monospace,Menlo,monospace; font-size:13px; color:var(--accent); word-break:break-all;" id="br-to">${escapeHtml(r.to)}</div>
        </div>
        <button class="btn" data-copy="br-to">📋 ${t("bugreport.copy")}</button>
      </div>

      <div style="display:flex; gap:8px; align-items:center; margin-bottom:8px;">
        <div style="flex:1; min-width:0;">
          <div style="font-size:11px; color:var(--text-muted); letter-spacing:0.5px; text-transform:uppercase;">${t("bugreport.label.subject")}</div>
          <div style="font-size:13px; word-break:break-word;" id="br-subject">${escapeHtml(r.subject)}</div>
        </div>
        <button class="btn" data-copy="br-subject">📋 ${t("bugreport.copy")}</button>
      </div>

      <div style="margin-bottom:8px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
          <div style="font-size:11px; color:var(--text-muted); letter-spacing:0.5px; text-transform:uppercase;">${t("bugreport.label.body")}</div>
          <button class="btn" data-copy="br-body" style="padding:2px 8px; font-size:11px;">📋 ${t("bugreport.copy")}</button>
        </div>
        <textarea id="br-body" readonly
          style="width:100%; height:240px; padding:10px 12px; background:#0a0a0a;
                 border:1px solid var(--border); border-radius:6px;
                 font-family:ui-monospace,Menlo,monospace; font-size:11px;
                 line-height:1.5; color:var(--text-dim); resize:vertical;"
        >${escapeHtml(r.body)}</textarea>
      </div>

      <div style="margin-top:14px; padding:12px 14px; background:rgba(255,138,0,0.08);
                  border:1px solid var(--accent); border-radius:8px;">
        <div style="font-size:12px; line-height:1.5; margin-bottom:10px;">
          ${t("bugreport.dau.hint")}
        </div>
        <!-- 25.08.2026 (Beta-Tester): „¿cuándo tengo que generarlo?“ — er hielt
             das Protokoll für etwas, das nur bei einer Fehlermeldung entsteht,
             und schickte es deshalb NICHT, obwohl genau sein Fall drinstand.
             Der Fenstertitel („informe de errores“) legt das auch nahe. -->
        <div style="font-size:12px; line-height:1.5; margin-bottom:10px; opacity:.85;">
          ℹ️ ${t("bugreport.immer_mit", "Das Protokoll läuft immer mit — du brauchst keine Fehlermeldung abzuwarten. Schick es einfach, nachdem etwas nicht so lief wie erwartet.")}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="btn btn-primary" id="br-desktop">📄 ${t("bugreport.btn.desktop")}</button>
          <button class="btn" id="br-copyfull">📋 ${t("bugreport.btn.copyfull")}</button>
        </div>
      </div>

      <p class="muted" style="margin:14px 0 0 0; font-size:11px; line-height:1.5;">
        ${t("bugreport.hint")}
      </p>
    `,
    // 25.09.2026 (Klicktest AL-08: „statt Abbrechen nur OK und X") — der Knopf löst
    // nichts aus (nichts wird verschickt oder gespeichert), er schließt nur. „OK" klang
    // nach Bestätigen/Absenden; ein zusätzliches „Abbrechen" täte genau dasselbe. Darum
    // heißt er jetzt ehrlich „Schließen".
    footer: `
      <button class="btn btn-primary" id="md-br-ok">${t("common.close", "Schließen")}</button>
    `,
  });

  // Copy-Buttons: nutzen navigator.clipboard.writeText
  document.querySelectorAll("[data-copy]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-copy");
      const src = document.getElementById(id);
      const text = (src.tagName === "TEXTAREA") ? src.value : src.textContent;
      try {
        await navigator.clipboard.writeText(text);
        // Brief feedback per Button-Text-Wechsel
        const old = btn.innerHTML;
        btn.innerHTML = "✓ " + t("bugreport.copied");
        setTimeout(() => { btn.innerHTML = old; }, 1500);
      } catch (e) {
        toast(t("bugreport.copy_failed"), "error", 3000);
      }
    });
  });

  // 10.09.2026 (Marc: „wir machen es generell nur mit Kopieren") — der
  // mailto-Knopf ist weg: ohne Standard-Mailprogramm tat er stumm nichts (ein
  // Beta-Tester hielt den Dialog deshalb für kaputt). Kopieren + Log auf den
  // Schreibtisch decken jeden Weg ab, Webmail eingeschlossen.

  // v0.9.471 — DAU-sicherer Log-Versand: kompletten Log auf den Schreibtisch
  // legen (Nutzer zieht die Datei in die Mail). Behebt den Fall, dass nur der
  // Log-PFAD statt des Logs verschickt wurde.
  const brDesktop = document.getElementById("br-desktop");
  if (brDesktop) brDesktop.onclick = async () => {
    brDesktop.disabled = true;
    try {
      const res = await rzWarten("save_log_to_desktop", () => api().save_log_to_desktop());
      if (res && res.ok) {
        toast(t("bugreport.desktop_ok").replace("{name}", res.name || "Log.txt"), "success", 6000);
      } else {
        toast((res && res.error) ? res.error : t("bugreport.desktop_fail"), "error", 4000);
      }
    } catch (e) {
      toast(t("bugreport.desktop_fail"), "error", 4000);
    } finally {
      brDesktop.disabled = false;
    }
  };

  // v0.9.471 — kompletten Log (nicht nur 3 KB) in die Zwischenablage.
  const brCopyFull = document.getElementById("br-copyfull");
  if (brCopyFull) brCopyFull.onclick = async () => {
    try {
      const res = await api().get_full_log();
      if (!res || !res.ok || !res.text) { toast(t("bugreport.copy_failed"), "error", 3000); return; }
      await navigator.clipboard.writeText(res.text);
      const old = brCopyFull.innerHTML;
      brCopyFull.innerHTML = "✓ " + t("bugreport.copied");
      setTimeout(() => { brCopyFull.innerHTML = old; }, 1500);
    } catch (e) {
      toast(t("bugreport.copy_failed"), "error", 3000);
    }
  };

  document.getElementById("md-br-ok").onclick = () => openModal({}).close();
}
window.openBugReportModal = openBugReportModal;

/**
 * setupSectionAccordions — generalisiertes Akkordeon-Pattern für Modul-
 * Sidebars (v0.6.0). Findet alle `<section data-accordion-section="<slug>">`
 * unter einem Root-Element und macht ihre Header klickbar:
 *
 * Erwartete HTML-Struktur:
 *   <section class="section" data-accordion-section="map">
 *     <button class="section-collapse-header" aria-expanded="false">
 *       <span>${t(...)}</span><span class="collapse-arrow">▸</span>
 *     </button>
 *     <div class="section-collapse-body" hidden>
 *       ... Inhalt ...
 *     </div>
 *   </section>
 *
 * Persistenz: `settings.json[moduleKey].open_sections` ist ein Array (seit 04.09.2026; vorher collapsed_sections)
 * von Slugs, die zugeklappt sind. Beim Klick wird der State sofort
 * gespeichert. Beim ersten App-Start sind ALLE Sektionen zu (Default).
 *
 * Aufruf am Ende des Modul-Mount, nachdem der DOM gerendert ist.
 *
 * @param {string} moduleKey   z.B. "animator", "tourmap"
 * @param {HTMLElement} root   z.B. .panel-Container des Moduls
 */
function setupSectionAccordions(moduleKey, root) {
  const sections = root.querySelectorAll("[data-accordion-section]");
  if (sections.length === 0) return;

  // 04.09.2026 (Marc: „beim 1. Öffnen alles eingeklappt, dann merken, was
  // offen war"): Gespeichert werden die OFFENEN Abschnitte
  // (`settings.json[moduleKey].open_sections`). Fehlt der Eintrag = noch nie
  // angefasst → alles zu. Altbestand `collapsed_sections` wird einmal
  // umgerechnet, damit niemand seinen Stand verliert. Die Einstellung hängt am
  // Modul, nicht am Projekt — gilt also nach Neustart und in neuen Projekten.
  const cur = (_settingsCache && _settingsCache[moduleKey]) || {};
  const slugs = Array.from(sections).map(s => s.dataset.accordionSection);
  let open;
  if (Array.isArray(cur.open_sections)) open = new Set(cur.open_sections);
  else if (Array.isArray(cur.collapsed_sections)) {
    const c = new Set(cur.collapsed_sections); open = new Set(slugs.filter(sl => !c.has(sl)));
  } else open = new Set();
  // Prüfstände (Mock-Brücke) klicken Bedienelemente in den Abschnitten — dort alles auf.
  if (window.__rzTestAllOpen) open = new Set(slugs);
  const persist = () => {
    if (_settingsCache) { _settingsCache[moduleKey] = Object.assign({}, _settingsCache[moduleKey] || {}, { open_sections: Array.from(open) }); }
    saveSettings({ [moduleKey]: { open_sections: Array.from(open) } });
  };

  sections.forEach(section => {
    const slug = section.dataset.accordionSection;
    const header = section.querySelector(".section-collapse-header");
    const body = section.querySelector(".section-collapse-body");
    if (!header || !body) return;

    const isOpen = open.has(slug);
    header.setAttribute("aria-expanded", String(isOpen));
    body.hidden = !isOpen;

    header.addEventListener("click", () => {
      const wasOpen = header.getAttribute("aria-expanded") === "true";
      header.setAttribute("aria-expanded", String(!wasOpen));
      body.hidden = wasOpen;
      if (wasOpen) open.delete(slug); else open.add(slug);
      persist();
    });
  });
}
window.setupSectionAccordions = setupSectionAccordions;

/**
 * correctedZoom(map, renderWidth, renderHeight)
 *
 * Rechnet den AKTUELLEN Mapbox-Zoom der Vorschau-Karte auf den Zoom-Wert um,
 * den der Render mit (renderWidth × renderHeight) Pixeln braucht, damit
 * derselbe Geographie-Ausschnitt sichtbar bleibt.
 *
 * Hintergrund (Bug-Report Beta-Tester, v0.6.1):
 *   Mapbox-Zoom ist relativ zur Viewport-Pixel-Breite: bei Zoom z hat die Welt
 *   2^z × 512 Pixel. Eine 800-px-Vorschau bei Zoom 12 zeigt 800/(2^12·512) der
 *   Welt. Wenn wir denselben Zoom 12 auf eine 3840-px-Render-Canvas anwenden,
 *   sehen wir 4,8× mehr Welt → der Track wirkt herausgezoomt.
 *
 *   Korrektur: zoom_render = zoom_preview + log2(renderWidth / previewWidth)
 *   Bei Letterbox-Aspect-Match liefert width oder height denselben Faktor.
 *
 * @param {object} map        Mapbox/MapLibre Map-Instanz
 * @param {number} renderWidth  Ziel-Render-Breite in Pixeln
 * @param {number} renderHeight Ziel-Render-Höhe in Pixeln (für Sanity-Check)
 * @returns {number} Korrigierter Zoom-Wert
 */
function correctedZoom(map, renderWidth, renderHeight) {
  if (!map) return 0;
  const baseZoom = map.getZoom();
  const container = map.getContainer();
  if (!container) return baseZoom;
  const previewW = container.clientWidth || renderWidth;
  const previewH = container.clientHeight || renderHeight;
  if (previewW <= 0 || renderWidth <= 0) return baseZoom;
  // Bei Letterbox-Aspect-Match sind beide Verhältnisse gleich. Bei minimaler
  // Abweichung (durch Rundung beim Letterbox-Resize) nehmen wir den kleineren
  // Faktor — analog zu Mapbox' eigener fitBounds-Logik, die nach der enger
  // begrenzenden Achse skaliert.
  const factorW = renderWidth / previewW;
  const factorH = renderHeight && previewH ? renderHeight / previewH : factorW;
  const factor = Math.min(factorW, factorH);
  return baseZoom + Math.log2(factor);
}
window.correctedZoom = correctedZoom;

/**
 * Generisches Confirm-Modal für „Workspace leeren" — räumt die geladenen
 * Daten (GPX, Fotos) im aktuellen Modul auf, OHNE Settings wie Mapbox-Token,
 * Map-Style oder Pitch zu ändern.
 *
 * Der eigentliche Cleanup-Code lebt im Modul (kennt seine State-Variablen).
 * Diese Funktion liefert nur das Bestätigungs-Modal.
 *
 * @param {string|null} moduleName - Anzeigename („Animator", …). null/"" =
 *   Workspace-übergreifend (alle Module) → confirm_all-Text.
 * @param {function} onConfirm - async () => Promise — wird gerufen wenn User OK klickt
 */
async function confirmClearWorkspace(moduleName, onConfirm) {
  // v0.9.155: moduleName leer → globaler Clear-Text (alle Module).
  const confirmText = moduleName
    ? t("common.clear_workspace.confirm").replace("{module}", moduleName)
    : t("common.clear_workspace.confirm_all");
  return new Promise(resolve => {
    openModal({
      title: t("common.clear_workspace"),
      body: `
        <p>${confirmText}</p>
        <p class="muted" style="margin-top:8px; font-size:11.5px;">
          ${t("common.clear_workspace.note")}
        </p>
      `,
      footer: `
        <button class="btn" id="md-clear-cancel">${t("common.cancel")}</button>
        <button class="btn btn-primary" id="md-clear-ok">${t("common.clear_workspace.confirm_btn")}</button>
      `,
    });
    document.getElementById("md-clear-cancel").onclick = () => {
      openModal({}).close();
      resolve(false);
    };
    document.getElementById("md-clear-ok").onclick = async () => {
      try { await onConfirm(); } catch (e) { console.warn("clearWorkspace:", e); }
      openModal({}).close();
      toast(t("common.clear_workspace.success"), "success", 2000);
      resolve(true);
    };
  });
}

/* ⏳ Touren-Lade-Modal (28.08.2026, Marc) — global, weil ZWEI Orte es brauchen:
 * Das ARCHIV öffnet es SOFORT beim Klick auf die Übergabe (Marcs Punkt 1: „das
 * modal kommt viel zu spät" — vorher erschien es erst im Animator-Handler,
 * nach Haupt-Track-Load, Modulwechsel und 1,2 s Wartezeit), der ANIMATOR tickt
 * hinein und schließt am Ende.
 *
 * Feste Maße gegen Marcs Punkt 2 („springt die ganze zeit hin und her"):
 * Der Inhalt hat eine feste Breite, Zähler und Tourname je eine eigene Zeile
 * mit fester Höhe; lange Namen werden mit … abgeschnitten statt das Modal zu
 * dehnen.
 */
let _tourenLadeOffen = false;
// 28.08.2026 (Marc): Abbrechen muss gehen — der Knopf setzt nur dieses Flag,
// die Ladeschleifen im Animator prüfen es pro Tour und räumen selbst auf
// (nichts Halbes wird gespeichert, es geht zurück ins Archiv).
let _tourenLadeAbbruch = false;
function tourenLadeModalAbgebrochen() { return _tourenLadeAbbruch; }
// 14.09.2026 (Nachttest: Fenster blieb nach einem Neuaufbau des Moduls ohne Besitzer 2 min stehen):
// Wachhund — kommt 45 s lang kein Fortschritt (Tick/Schritt), schließt das Fenster selbst und sagt es im Log.
let _tourenLadeLetzte = 0, _tourenLadeWachhund = 0;
function _tourenLadeLebt() { _tourenLadeLetzte = Date.now(); }
function tourenLadeModalZeigen() {
  if (_tourenLadeOffen) return false;
  _tourenLadeOffen = true;
  _tourenLadeAbbruch = false;
  _tourenLadeLebt();
  clearInterval(_tourenLadeWachhund);
  _tourenLadeWachhund = setInterval(() => {
    if (!_tourenLadeOffen) { clearInterval(_tourenLadeWachhund); return; }
    if (Date.now() - _tourenLadeLetzte > 45000) {
      clearInterval(_tourenLadeWachhund);
      try { applog("warn", "[touren-laden] Wachhund: 45 s ohne Fortschritt — Fenster geschlossen (letzter Text: " + ((document.getElementById("rz-lade-zaehler") || {}).textContent || "") + ")"); } catch (_) {}
      tourenLadeModalZu();
    }
  }, 5000);
  openModal({
    title: "⏳ " + t("animator.tours.lade_titel", "Touren werden geladen"),
    body: `<div style="width:360px; max-width:100%; text-align:center; padding:14px 6px">
      <div id="rz-lade-zaehler" style="font-size:17px; font-weight:700; height:1.5em">${
        t("animator.tours.lade_vorbereiten", "Touren werden vorbereitet …")}</div>
      <div id="rz-lade-name" style="height:1.5em; line-height:1.5em; white-space:nowrap;
           overflow:hidden; text-overflow:ellipsis; opacity:.75; margin-bottom:8px"></div>
      <div class="hint" style="opacity:.8">${t("animator.tours.lade_warte",
        "Bitte warten — danach baut sich die Vorschau mit allen Touren auf.")}</div>
    </div>`,
    footer: `<button class="btn" id="rz-lade-abbruch">${t("common.cancel", "Abbrechen")}</button>`,
    closable: false,
  });
  const ab = document.getElementById("rz-lade-abbruch");
  if (ab) ab.onclick = () => {
    _tourenLadeAbbruch = true;
    ab.disabled = true;
    tourenLadeModalSchritt(t("animator.tours.lade_abbruch", "Wird abgebrochen …"));
    // Notausstieg (28.08.2026, Marc: „klick ich abbrechen hängt er"): das Flag
    // konsumieren nur die Ladeschleifen im Animator. Läuft keine (Modal beim
    // Boot geöffnet, Animator nie gemountet), wäre der Knopf wirkungslos und
    // das nicht schließbare Modal eine tote App. Konsumiert binnen 5 s niemand,
    // schließen wir hart — das Flag bleibt bewusst stehen, damit eine doch
    // noch laufende Schleife es beim nächsten Blick sieht.
    setTimeout(() => {
      if (_tourenLadeOffen && _tourenLadeAbbruch) {
        _tourenLadeOffen = false;
        try { openModal({}).close(); } catch (_) {}
      }
    }, 5000);
  };
  return true;
}
function tourenLadeModalTick(i, n, name) {
  _tourenLadeLebt();
  const z = document.getElementById("rz-lade-zaehler");
  if (z) z.textContent = t("animator.tours.lade_text", "Lade Tour {i} von {n} …")
    .replace("{i}", i).replace("{n}", n);
  const nm = document.getElementById("rz-lade-name");
  if (nm) nm.textContent = name || "";
}
/** Schritt-Anzeige ohne Zähler — für die Phasen NACH dem Touren-Laden
 *  („Vorschau wird aufgebaut …", „Karte wird gezeichnet …"). Marc, 28.08.2026:
 *  „das modal muss so lange bleiben, bis man mit dem animator arbeiten kann …
 *  immer schön hinschreiben, was passiert." */
function tourenLadeModalSchritt(text) {
  _tourenLadeLebt();
  const z = document.getElementById("rz-lade-zaehler");
  if (z) z.textContent = text || "";
  const nm = document.getElementById("rz-lade-name");
  if (nm) nm.textContent = "";
}
function tourenLadeModalOffen() { return _tourenLadeOffen; }
function tourenLadeModalZu() {
  if (!_tourenLadeOffen) return;
  _tourenLadeOffen = false;
  _tourenLadeAbbruch = false;
  try { openModal({}).close(); } catch (_) {}
}

// ── Settings ───────────────────────────────────────────────────────────────

let _settingsCache = null;
let _settingsSaveTimer = null;
// v0.6.9 — Pending-Patch akkumuliert ALLE Updates die innerhalb der
// 200 ms Debounce-Periode reinkommen. Bug-Fix: vorher hat der zweite
// saveSettings-Call den ersten Patch überschrieben (clearTimeout +
// neuer setTimeout mit nur dem zweiten Patch). Wenn z.B. die Resolution-
// Buttons width+height in zwei aufeinanderfolgenden dispatchEvents
// updaten, ging das erste Update verloren → auf der Disk landete
// alte width × neue height = vertauschte Auflösung.
let _settingsPendingPatch = null;

// v0.8.0: Aktive Session + Projekt. Wenn gesetzt, schreiben Module-
// Settings ans Projekt statt in die globale settings.json. Beim GPX-Load
// wird das über `sessionActivate()` gesetzt; Module-Code merkt nichts.
let _activeSession = null;       // { track_hash, name, stats }
let _activeProject = null;       // { id, name, animator, tourmap, geotagger }
let _projectsList = [];          // [{ id, name, is_active }]
let _projectSaveTimer = null;
let _projectPendingPatch = null; // { module: { key: val, ... } }
let _projectPendingZiel = null;  // { hash, id } — Ziel des offenen Patches

async function loadSettings() {
  if (_settingsCache) return _settingsCache;
  _settingsCache = await api().settings_get();
  try { rzApplyPreviewQuality(); } catch (_) {}
  return _settingsCache;
}

// ── v0.8.0: Sessions + Projekte ─────────────────────────────────────────

function getActiveSession() { return _activeSession; }
function getActiveProject() { return _activeProject; }
function getProjectsList()  { return _projectsList; }

/** Aktiviert eine Session anhand eines Track-Coord-Arrays. Wird beim
 *  GPX-Load gerufen. Lädt das aktive Projekt der Session und setzt es
 *  als Layer "über" den globalen Settings.
 *
 *  Module sollten danach `rebindAllSettings()` rufen damit ihre UI-
 *  Werte aus den Projekt-Settings neu geladen werden.
 */
async function sessionActivate(coords, gpxPath) {
  try {
    const res = await rzWarten("session_open_for_track", () => api().session_open_for_track(coords, gpxPath || ""));
    if (!res || !res.ok) {
      console.warn("sessionActivate failed:", res);
      return null;
    }
    _activeSession = res.session;
    _activeProject = res.active_project;
    _projectsList = res.projects || [];
    // 13.09.2026 — Sicherer Modus nach einem nicht fertig gewordenen Ladevorgang:
    // Schilder und Fotos NUR im Speicher beiseitelegen. Im Projekt bleiben sie
    // unangetastet; saveActiveProjectPatch lässt diese Schlüssel so lange nicht
    // überschreiben (siehe _SICHER_SCHLUESSEL).
    try {
      const st = window.__rzSicherTour;
      const passt = st && _activeProject && ((st.tour_hash && st.tour_hash === res.track_hash)
        || (!st.tour_hash && st.gpx && st.gpx === gpxPath));
      if (passt) {
        const v = { schilder: 0, fotos: 0 };
        for (const k of _SICHER_SCHLUESSEL) {
          const n = Array.isArray(_activeProject[k]) ? _activeProject[k].length : 0;
          if (k === "photos") v.fotos += n; else v.schilder += n;
          _activeProject[k] = [];
        }
        if (!st.tour_hash) st.tour_hash = res.track_hash;
        if (!v.schilder && !v.fotos) {
          // Nichts auszublenden (Echt-App-Test 13.09.2026): kein Banner mit leerer
          // Aufzählung, keine Sperre — das Projekt ist ganz normal offen.
          window.__rzSicherTour = null;
          if (window.applog) window.applog("info", "[ladeflagge] sicher geöffnet: keine Schilder und Fotos im Projekt — normal offen");
          throw { rzNichtsVerdeckt: true };
        }
        window.__rzSicherVerdeckt = v;
        if (window.applog) window.applog("warn", `[ladeflagge] sicher geöffnet: ${v.schilder} Schilder, ${v.fotos} Fotos ausgeblendet`);
        if (typeof window.rzSicherBanner === "function") window.rzSicherBanner(v);
      } else if (window.__rzSicherVerdeckt && typeof window.rzSicherBanner === "function") {
        // anderes Projekt geöffnet → Banner weg, Sperre aufgehoben
        window.__rzSicherVerdeckt = null;
        window.rzSicherBanner(null);
      }
    } catch (e) { if (!(e && e.rzNichtsVerdeckt)) console.warn("sicherer Modus:", e); }
    // 12.09.2026 — Dieselbe Tour aus einer anderen Datei: sagen statt schweigen.
    // Ein Beta-Tester exportierte seine Reise neu, landete im vorhandenen
    // Projekt und hielt die App für kaputt („kann die Tracks nicht auswählen").
    // Eine Tour ist ihr Streckenverlauf, nicht ihr Dateiname — dann muss die
    // Oberfläche das auch sagen.
    try {
      const tourName = (res.session && res.session.name) || "";
      const dateiName = (gpxPath || "").split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
      if (res.bekannt && res.andere_datei !== false && gpxPath && tourName && tourName.trim() !== dateiName.trim()
          && !window.__rzGleicheTourGesagt) {
        window.__rzGleicheTourGesagt = true;
        setTimeout(() => { window.__rzGleicheTourGesagt = false; }, 15000);
        toast(t("session.gleiche_tour",
          "Dieselbe Strecke wie „{tour}“ — die App hat dein vorhandenes Projekt geöffnet. Eine Tour erkennt sie am Streckenverlauf, nicht am Dateinamen.")
          .replace("{tour}", tourName), "info", 8000);
      }
    } catch (_) {}
    // Notify UI-Listener (Topbar-Dropdown rendert sich neu)
    _notifySessionChanged();
    return res;
  } catch (err) {
    console.warn("sessionActivate error:", err);
    return null;
  }
}

/** Aktiviert die Sitzung einer TOURENMENGE (Reise/Schwarm).
 *
 *  Wird nach der Archiv-Übergabe gerufen, wenn alle Pfade bekannt sind. Die
 *  Menge ist die Identität (`menge:<hash>`), nicht die erste Tour — dieselben
 *  Touren wieder wählen heißt: die Arbeit ist wieder da. Alle Projekt-Brücken
 *  arbeiten danach unverändert mit dem Mengen-Schlüssel.
 */
async function sessionActivateMenge(gpxPaths, ablauf, modus, pausen) {
  try {
    const res = await rzWarten("session_open_for_menge", () => api().session_open_for_menge(gpxPaths || [], ablauf || "reise",
      modus || "gleich", pausen !== false));
    if (!res || !res.ok) {
      console.warn("sessionActivateMenge failed:", res);
      return null;
    }
    _activeSession = res.session;
    _activeProject = res.active_project;
    _projectsList = res.projects || [];
    _notifySessionChanged();
    return res;
  } catch (err) {
    console.warn("sessionActivateMenge error:", err);
    return null;
  }
}

/** v0.9.612 — Frei-Kontext aktivieren (leeres Projekt ohne Track). */
async function sessionActivateFrei(kontext) {
  try {
    const res = await rzWarten("session_open_for_frei", () => api().session_open_for_frei(kontext));
    if (!res || !res.ok) { console.warn("sessionActivateFrei failed:", res); return null; }
    _activeSession = res.session;
    _activeProject = res.active_project;
    _projectsList = res.projects || [];
    _notifySessionChanged();
    return res;
  } catch (err) {
    console.warn("sessionActivateFrei error:", err);
    return null;
  }
}

/** 07.10.2026 (Etappen) — „Kartenanimation ohne GPS“: leeres Projekt anlegen, öffnen, in den
 *  Animator und gleich den Etappen-Editor auf — die erste Etappe wird dort der Haupt-Track. Einstiege: Archiv
 *  („Neues Projekt“) und Startseite. */
async function rzKartenanimationOhneGps(name) {
  const tt = (k, f) => (typeof t === "function" ? t(k, f) : f);
  // Klicktest 07.10.: ein schon geladener Track blieb sonst Haupt-Track — die Etappe wurde nur „Tour 2“.
  // Erst schließen (löst auch das alte Projekt sauber, s. clearGlobalGpx), dann das leere Projekt anlegen.
  try { if (typeof getGlobalGpxPath === "function" && getGlobalGpxPath() && typeof window.clearGlobalGpx === "function") window.clearGlobalGpx(); }
  catch (e) { if (typeof applog === "function") applog("warn", "[etappe] ohne GPS: Track schließen: " + e); }
  const r = await rzWarten("projekt_frei_anlegen", () => api().projekt_frei_anlegen(String(name || "").trim() || tt("etappe.ohne_gps_name", "Kartenanimation")))
    .catch((e) => ({ ok: false, error: String(e) }));
  if (!r || !r.ok) { if (typeof toast === "function") toast((r && r.error) || "?", "error"); return false; }
  await sessionActivateFrei(r.track_hash);
  try { if (typeof rebindAllSettings === "function") rebindAllSettings(); } catch (_) {}
  if (typeof switchMod === "function") switchMod("animator");
  for (let i = 0; i < 60 && !(window.__rzEtappe && window.__rzEtappe.neu); i++) await new Promise(res => setTimeout(res, 150));
  await new Promise(res => setTimeout(res, 400));   // Touren-Laden nach dem Projektwechsel abwarten
  try { window.__rzEtappe.neu(); } catch (e) { if (typeof applog === "function") applog("warn", "[etappe] ohne GPS: " + e); }
  try { window.dispatchEvent(new CustomEvent("rz-projekt-angelegt")); } catch (_) {}
  return true;
}
window.rzKartenanimationOhneGps = rzKartenanimationOhneGps;

/** 18.11.2026 — Kartenflug: Kamera-Anflug auf EINEN Ort, ganz ohne Route (Marc: „im Animator einfach ein Projekt
 *  erstellen können mit einer bestimmten Zeit, das man komplett frei animieren kann … einfache Schilder anfliegen“).
 *  Baut auf „Kartenanimation ohne GPS“ + Etappe „Nur die Orte zeigen“ auf: keine Linie, kein Laufpunkt, nur das Ortsschild.
 *  Eine Etappe braucht zwei Stationen — die zweite liegt 30 m daneben, ohne Schild, und ist nur der Anker der Zeitleiste.
 *  Die Kamera kommt als eigene Keyframes (Startsicht → Ort), danach frei im Keyframe-Editor (modules/animator
 *  __rzKartenflugKamera). `vorgabe` (Prüfstand): {ort:{lon,lat,name}, dauer, von} → ohne Dialog anlegen. */
const _KF_VON = { erde: 1.3, land: 5, region: 9 };
async function rzKartenflug(vorgabe) {
  const tt = (k, f) => (typeof t === "function" ? t(k, f) : f);
  const e = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let wahl = vorgabe || null;
  if (!wahl) {
    wahl = await new Promise((fertig) => {
      let ort = null, von = "erde";
      const m = openModal({
        title: tt("kartenflug.titel", "Kartenflug"),
        body: `<p class="muted" style="margin:0 0 10px">${e(tt("kartenflug.hinweis2", "Die Kamera fliegt ohne Route — auf einen Ort zu oder ganz frei. Danach fliegst du von Keyframe zu Keyframe, wohin du willst: Zeitschieber an die Stelle, Karte verschieben, zoomen, drehen, „Hier Keyframe“."))}</p>
          <label class="field-label" for="kf-ort">${e(tt("kartenflug.ort_frei", "Ort (frei lassen = frei fliegen, Start über der Erdkugel)"))}</label>
          <div style="display:flex;gap:6px"><input type="text" id="kf-ort" class="lib-input" style="flex:1" placeholder="${e(tt("kartenflug.ort_ph", "z. B. Masca, Teneriffa"))}">
            <button type="button" class="btn" id="kf-suchen">${e(tt("kartenflug.suchen", "Suchen"))}</button></div>
          <div id="kf-treffer" style="margin:6px 0 10px;display:flex;flex-direction:column;gap:4px"></div>
          <label class="field-label" for="kf-dauer">${e(tt("kartenflug.dauer", "Dauer des Anflugs (Sekunden)"))}</label>
          <input type="number" id="kf-dauer" class="lib-input" min="3" max="120" step="1" value="10" style="width:90px">
          <label style="display:flex;gap:6px;align-items:center;margin-top:10px"><input type="checkbox" id="kf-schild" checked> ${e(tt("kartenflug.schild", "Ortsschild zeigen"))}</label>
          <div class="field-label" style="margin-top:10px">${e(tt("kartenflug.von", "Anflug von"))}</div>
          <div class="anim-pillen" id="kf-von" role="radiogroup">${[["erde", tt("kartenflug.von_erde", "Erdkugel")], ["land", tt("kartenflug.von_land", "Land")], ["region", tt("kartenflug.von_region", "Region")]]
            .map(([k, l]) => `<button type="button" class="anim-pille${k === von ? " is-on" : ""}" data-kf-von="${k}" role="radio" aria-checked="${k === von}">${e(l)}</button>`).join("")}</div>`,
        footer: `<button class="btn" id="kf-ab">${e(tt("common.cancel", "Abbrechen"))}</button>
                 <button class="btn btn-primary" id="kf-ok">${e(tt("kartenflug.los", "Kartenflug anlegen"))}</button>`,
      });
      const $ = (id) => document.getElementById(id);
      const okKnopf = $("kf-ok");
      const treffer = $("kf-treffer");
      const waehle = (h) => {
        ort = h;
        treffer.querySelectorAll("[data-kf-i]").forEach((b) => b.classList.toggle("is-on", b.__h === h));
      };
      const suchen = async () => {
        const txt = String($("kf-ort").value || "").trim();
        if (!txt) return;
        treffer.innerHTML = `<span class="muted"><span class="spinner"></span> ${e(tt("route.wp_searching", "Suche …"))}</span>`;
        let r = null;
        try { r = await rzWarten("route_geocode", () => api().route_geocode(txt, 5, null)); } catch (_) {}
        const hs = (r && r.ok && r.results) || [];
        if (!hs.length) { treffer.innerHTML = `<span class="muted">${e(tt("kartenflug.keiner", "Nichts gefunden — anders schreiben (z. B. mit Land)."))}</span>`; waehle(null); return; }
        treffer.innerHTML = "";
        hs.forEach((h, i) => {
          const b = document.createElement("button");
          // Pillen sind für eine Zeile gebaut (flex: 1 1 0) — untereinander quetschte das die Treffer auf 6 px (Klicktest)
          b.type = "button"; b.className = "anim-pille"; b.dataset.kfI = String(i);
          Object.assign(b.style, { flex: "none", textAlign: "left", borderRadius: "8px" });
          b.textContent = h.display || h.name || `${(+h.lat).toFixed(4)}, ${(+h.lon).toFixed(4)}`;
          b.__h = h; b.onclick = () => waehle(h);
          treffer.appendChild(b);
        });
        waehle(hs[0]);
      };
      $("kf-suchen").onclick = suchen;
      $("kf-ort").addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); suchen(); } });
      $("kf-von").addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-kf-von]"); if (!b) return;
        von = b.dataset.kfVon;
        $("kf-von").querySelectorAll("[data-kf-von]").forEach((x) => { const an = x === b; x.classList.toggle("is-on", an); x.setAttribute("aria-checked", String(an)); });
      });
      $("kf-ab").onclick = () => { m.close(); fertig(null); };
      okKnopf.onclick = async () => {
        // Ort getippt, aber nicht gesucht → jetzt suchen und den ersten Treffer nehmen; Feld leer → frei fliegen
        if (!ort && String($("kf-ort").value || "").trim()) { await suchen(); if (!ort) return; }
        const d = Math.max(3, Math.min(120, parseFloat($("kf-dauer").value) || 10));
        const schild = !!$("kf-schild").checked;
        m.close();
        fertig({ ort, dauer: d, von, schild });
      };
      setTimeout(() => { try { $("kf-ort").focus(); } catch (_) {} }, 50);
    });
  }
  if (!wahl) return false;
  // 18.11.2026 (Marc: „einfach wild irgendwo rumfliegen, ohne einen Track … von Keyframe zu Keyframe“) — ohne Ort: Anker
  // Mitteleuropa, kein Schild, die Kamera steht über der Erdkugel; alle weiteren Keyframes setzt man selbst
  const frei = !wahl.ort;
  const o = wahl.ort || { lon: 10, lat: 48, name: tt("kartenflug.frei_name", "Freier Flug") };
  const name = String(o.name || o.display || tt("kartenflug.titel", "Kartenflug")).split(",")[0].trim();
  applog("info", `[kartenflug] anlegen: ${name} (${(+o.lon).toFixed(4)}, ${(+o.lat).toFixed(4)}), ${wahl.dauer} s, von ${wahl.von}`);
  if (!(await rzKartenanimationOhneGps(tt("kartenflug.projekt", "Kartenflug {ort}").replace("{ort}", name)))) return false;
  for (let i = 0; i < 80 && !(window.__rzEtappe && window.__rzEtappe.editor && window.__rzEtappe.editor()); i++) await new Promise((r) => setTimeout(r, 150));
  const E = window.__rzEtappe && window.__rzEtappe.editor && window.__rzEtappe.editor();
  if (!E) { toast(tt("kartenflug.fehler", "Kartenflug konnte nicht angelegt werden."), "error"); return false; }
  const lon = +o.lon, lat = +o.lat, dLon = 30 / (111320 * Math.max(0.05, Math.cos(lat * Math.PI / 180)));
  const mitSchild = !frei && wahl.schild !== false;
  E.wps = [Object.assign({ lon, lat, label: name, text: name }, mitSchild ? {} : { schild: false }), { lon: lon + dLon, lat, label: name, text: name, schild: false }];
  E.arten = ["flugzeug"]; E.kurve = [false];
  E.nurOrte = true; E.ortS = 1; E.ortKamera = "alles"; E.beschriften = true;
  try { await window.__rzEtappe.berechnen(); } catch (err) { applog("warn", "[kartenflug] Etappe: " + err); }
  for (let i = 0; i < 120 && (window.__rzEtappe.editor() || !(window.__rzAnimBereit && window.__rzAnimBereit().coords)); i++) await new Promise((r) => setTimeout(r, 150));
  await new Promise((r) => setTimeout(r, 600));
  const ok = typeof window.__rzKartenflugKamera === "function"
    && window.__rzKartenflugKamera(frei ? { lon, lat, startZoom: 1.3, endZoom: 1.3, pitch: 0, dauer: wahl.dauer }
      : { lon, lat, startZoom: _KF_VON[wahl.von] != null ? _KF_VON[wahl.von] : _KF_VON.erde, endZoom: 15, pitch: 60, dauer: wahl.dauer });
  if (ok) toast(frei ? tt("kartenflug.fertig_frei", "Freier Flug steht — Zeitschieber an eine Stelle, Karte bewegen, „Hier Keyframe“.")
                     : tt("kartenflug.fertig", "Kartenflug steht — mit ▶ ansehen, Keyframes frei anpassen."), "success", 6000);
  return !!ok;
}
window.rzKartenflug = rzKartenflug;

/** 18.11.2026 (Marc: „Da gibt es jetzt beides … doppelt gemoppelt“) — EIN Einstieg „Kartenanimation ohne GPS“, danach die
 *  Wahl: Strecke animieren (Stationen, Verkehrsmittel → Etappen-Editor) oder Kartenflug (frei fliegen / Ort anfliegen). */
function rzOhneGpsWahl(name) {
  const tt = (k, f) => (typeof t === "function" ? t(k, f) : f);
  const e = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ic = (n) => (typeof rzIcon === "function" ? rzIcon(n, { size: 22 }) : "");
  const m = openModal({
    title: tt("etappe.ohne_gps", "Kartenanimation ohne GPS"),
    body: `<div class="rz-start">
        <button type="button" class="rz-start-karte" data-og="strecke"><span class="rz-start-symbol">${ic("route")}</span>
          <b>${e(tt("ohnegps.strecke", "Strecke animieren"))}</b><span>${e(tt("ohnegps.strecke_text", "Anreise, Flug, Fähre: Stationen eintippen, Verkehrsmittel wählen — die Linie zeichnet sich."))}</span></button>
        <button type="button" class="rz-start-karte" data-og="flug"><span class="rz-start-symbol">${ic("globe")}</span>
          <b>${e(tt("kartenflug.titel", "Kartenflug"))}</b><span>${e(tt("ohnegps.flug_text", "Die Kamera fliegt frei — auf einen Ort zu oder von Keyframe zu Keyframe, ganz ohne Linie."))}</span></button>
      </div>`,
    footer: `<button type="button" class="btn" id="og-ab">${e(tt("common.cancel", "Abbrechen"))}</button>`,
  });
  const box = document.getElementById("modal-body");
  if (box) box.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-og]"); if (!b) return;
    try { m.close(); } catch (_) {}
    if (b.dataset.og === "flug") rzKartenflug();
    else rzKartenanimationOhneGps(name || "");
  });
  const ab = document.getElementById("og-ab"); if (ab) ab.onclick = () => m.close();
}
window.rzOhneGpsWahl = rzOhneGpsWahl;

/** Wechselt das aktive Projekt der aktuellen Session. */
async function projectSetActive(projectId) {
  if (!_activeSession) return null;
  const res = await api().session_set_active_project(_activeSession.track_hash, projectId);
  if (!res || !res.ok) return null;
  _activeProject = res.active_project;
  _projectsList = res.projects || [];
  _notifySessionChanged();
  return res;
}

async function projectCreate(name, copyFromId, vorlageId) {
  if (!_activeSession) return null;
  // 11.09.2026: `vorlageId` = Vorlage für das neue Projekt (leer = Stern/„Mein Standard").
  const res = await rzWarten("session_create_project", () => api().session_create_project(_activeSession.track_hash, name || "", copyFromId || "", vorlageId || ""));
  if (res && res.ok === false && res.grund === "laeuft_bereits" && typeof toast === "function") toast(res.error, "warn");
  // 25.09.2026 (Klicktest PR-02): Andere Fehler nicht mehr still schlucken —
  // sonst steht der Nutzer da und das neue Projekt fehlt einfach.
  else if (res && res.ok === false && res.error && typeof toast === "function") toast(res.error, "error");
  if (!res || !res.ok) return null;
  _activeProject = res.active_project;
  _projectsList = res.projects || [];
  _notifySessionChanged();
  return res;
}

async function projectRename(projectId, newName) {
  if (!_activeSession) return null;
  const res = await api().session_rename_project(_activeSession.track_hash, projectId, newName || "");
  if (!res || !res.ok) return null;
  _projectsList = res.projects || [];
  // Falls aktuell aktives Projekt umbenannt: lokales Cache-Name aktualisieren
  if (_activeProject && _activeProject.id === projectId) {
    _activeProject.name = newName;
  }
  _notifySessionChanged();
  return res;
}

async function projectDelete(projectId) {
  if (!_activeSession) return null;
  const res = await rzWarten("session_delete_project", () => api().session_delete_project(_activeSession.track_hash, projectId));
  if (res && res.ok === false && res.grund === "laeuft_bereits" && typeof toast === "function") toast(res.error, "warn");
  if (!res || !res.ok) return null;
  _activeProject = res.active_project;
  _projectsList = res.projects || [];
  _notifySessionChanged();
  return res;
}

/** v0.8.1: Aktive Session zurücksetzen (kein GPX mehr geladen).
 *  Wird von gpx-bar.js gerufen wenn der User „✕" drückt. */
function _resetActiveSession() {
  // Offene Patches gehören noch dem alten Projekt — erst wegschreiben,
  // sonst verschluckt der Timer sie (Audit 30.08.2026).
  try { _projectFlushNow(); _projectRootFlushNow(); } catch (e) { applog("warn", "[projekt] Flush beim Schliessen: " + e); }
  _activeSession = null;
  _activeProject = null;
  _projectsList = [];
  _notifySessionChanged();
}

/** 17.10.2026 (Beta-Tester: „Projekt gelöscht und ein neues begonnen — das Intro zeigte Tirol bis in die Toskana“) —
 *  Das Archiv löscht Projekte; war eines davon gerade offen, arbeiteten die Module bisher weiter darauf: Track, Touren,
 *  Schilder blieben stehen, jede Änderung ging ins Leere, und „Neues Projekt“ oben rechts legte ein weiteres Projekt
 *  auf die Tour des gelöschten (der alte Track blieb Track 1, eine neue Tour kam als Track 2 daneben).
 *  Jetzt wird das offene Projekt geschlossen wie mit ✕ — ohne Rückfrage, gelöscht ist es ja schon.
 *  `kontexte`: Kontexte der gelöschten Projekte (für ein Projekt, dessen Kennung die Oberfläche noch nicht kennt).
 *  → true, wenn das offene Projekt dabei war. */
async function rzProjekteGeloescht(ids, kontexte) {
  const p = _activeProject, s = _activeSession;
  if (!p || !s) return false;
  const weg = new Set((ids || []).map(String));
  const kx = new Set((kontexte || []).map(String));
  const trifft = (z) => !!z && ((z.id && weg.has(String(z.id))) || (!z.id && kx.has(String(z.hash))));
  if (!trifft({ id: p.id, hash: s.track_hash })) return false;
  // Offene Änderungen gehören dem gelöschten Projekt: verwerfen. Beim Wegschreiben würde ein noch schwebendes
  // Projekt (Kennung "") sonst gleich wieder angelegt — das gelöschte Projekt käme zurück.
  if (trifft(_projectPendingZiel)) { clearTimeout(_projectSaveTimer); _projectPendingPatch = null; _projectPendingZiel = null; }
  if (trifft(_projectRootPendingZiel)) { clearTimeout(_projectRootSaveTimer); _projectRootPendingPatch = null; _projectRootPendingZiel = null; }
  applog("info", "[projekt] offenes Projekt wurde gelöscht — wird geschlossen: " + (p.id || s.track_hash));
  try {
    if (typeof window.rzProjektSchliessen === "function") await window.rzProjektSchliessen();
    else if (typeof window.clearGlobalGpx === "function") window.clearGlobalGpx();
    else _resetActiveSession();
  } catch (e) { applog("warn", "[projekt] Schließen nach dem Löschen: " + e); }
  return true;
}
window.rzProjekteGeloescht = rzProjekteGeloescht;

/** v0.8.4: Wartet bis eine Mapbox-Map-Instanz fertig style-geladen ist.
 *  Robust gegen Race-Conditions: wenn `isStyleLoaded()` bereits true ist,
 *  wird `cb` sofort gerufen; sonst via `on("load")`. Mapbox's `load`-Event
 *  feuert nur EINMAL pro Instanz — wenn er schon vorbei ist BEVOR wir
 *  einen Listener registrieren, wird `once("load")` nie aufgerufen.
 *  Daher der `isStyleLoaded()`-Pre-Check.
 *
 *  Nutzung:
 *    onMapReady(map, () => { rebuildPreviewLayers(); applyGlobalGpx(...); });
 */
// Lebt diese Karte noch? Nach `map.remove()` ist `map.style` weg — ruft dann
// noch jemand eine Karten-Methode auf, wirft Mapbox intern
// „undefined is not an object (evaluating 'this.style.getOwnLayer')". Genau das
// stand im einem Nutzer-Bug-Report zu v0.9.495 mehrfach im Log. Beim Wechsel
// zwischen Modulen wird die alte Karte abgebaut, während ein `load`-Rückruf noch
// aussteht — der darf dann nicht mehr feuern.
function _mapLebt(map) {
  try { return !!(map && map.style && !map._removed); } catch (_) { return false; }
}

function _neuaufbauFertig() {
  try { if (window.rzStatus && window.rzStatus.laeuft("modul-neuaufbau")) { clearTimeout(window.__rzNeuaufbauTimer); window.rzStatus.ende("modul-neuaufbau"); } } catch (_) {}
}
function onMapReady(map, cb) {
  if (!_mapLebt(map)) return;
  const _cb = cb;
  cb = () => { try { _cb(); } finally { _neuaufbauFertig(); } };
  // 27.09.2026 (Sichtprüfung: Geotagger zeigte den Track beim ersten Betreten nicht) —
  // MapLibres isStyleLoaded() ist erst true, wenn auch alle Kacheln da sind. Kam ein
  // Aufruf NACH dem ersten `load`, während noch Kacheln luden, wartete er auf ein
  // `load`, das nie wieder kommt — der Rückruf (hier: Track zeichnen) fiel still aus.
  // Nach dem ersten `load` zählt deshalb „Stil-JSON geladen“ (__rzStyleReady aus
  // createMap); läuft gerade ein Stilwechsel, wird auf dessen `style.load` gewartet.
  const nachLoad = map.__rzGeladen === true;
  const styleReady = nachLoad ? map.__rzStyleReady !== false : map.isStyleLoaded();
  applog("info", `[onMapReady] styleLoaded=${styleReady}${nachLoad ? " (nach load)" : ""}`);
  if (styleReady) { try { cb(); } catch (err) { console.warn("onMapReady cb:", err); applog("error", "[onMapReady cb-sync] " + err); } return; }
  let erledigt = false;
  const einmal = (text) => {
    if (erledigt) return;
    erledigt = true;
    if (!_mapLebt(map)) {
      applog("info", "[onMapReady] Karte war beim load-Event schon abgebaut — Rückruf übersprungen");
      return;
    }
    applog("info", "[onMapReady] " + text);
    try { cb(); } catch (err) { console.warn("onMapReady cb:", err); applog("error", "[onMapReady cb-load] " + err); }
  };
  map.once(nachLoad ? "style.load" : "load", () => einmal("load event fired, calling cb"));
  // 21.10.2026 (Nutzer-Log Windows: Video-Export wartete 240 s auf „Track lädt“) — scheitert eine Quelle des Kartenstils
  // (OpenFreeMap-TileJSON/Sprite: ERR_FAILED, Verbindung vom Netz abgebrochen), kommt MapLibres `load` nie. Der Rückruf
  // (Track auflegen) fiel dann still aus. Steht das Stil-JSON (style.load) seit 8 s, geht es ohne `load` weiter.
  if (!nachLoad) {
    const t0 = Date.now();
    let stilSeit = 0;
    const iv = setInterval(() => {
      if (erledigt || !_mapLebt(map) || Date.now() - t0 > 120000) { clearInterval(iv); return; }
      if (map.__rzStyleReady === true) {
        stilSeit = stilSeit || Date.now();
        if (Date.now() - stilSeit >= 8000) { clearInterval(iv); einmal("load blieb aus (Kartendienst gestört?) — Stil ist da, weiter ohne"); }
      }
    }, 500);
  }
}

// v0.8.4: JS-Logger der in die Python-app.log schreibt — damit Marc
// auch ohne DevTools sieht was passiert. Bei großer Daten schicken wir
// nur ne Kurz-Zusammenfassung damit die log-Datei nicht explodiert.
// v0.8.20 — Globaler Help-Button-Click: jedes `.field-help` Element togglet
// das zugehörige `.field-help-content[data-help-content="<key>"]` ein/aus.
// Pattern wird durch die ganze App benutzt (Animator + Tour-Map + ggf. mehr).
// Single delegated listener auf document — funktioniert auch wenn die Buttons
// nach Mount dynamisch eingefügt werden.
// 09.09.2026 (Marc: „das Hilfe anzeigen/verstecken kann weg, das ? mit dem Tooltip
// reicht"): Klick klappt NICHTS mehr in der Seitenleiste auf — der Hilfeblock bleibt
// versteckt und dient nur noch als Text für den Tooltip beim Überfahren.
document.addEventListener("click", (e) => {
  const btn = e.target.closest(".field-help, .field-help-pill");
  if (!btn) return;
  e.preventDefault();
});

// 09.09.2026 (Marc: „mach die ganzen ? so, dass da nicht ‚Hilfe anzeigen' kommt,
// wenn man hovert, sondern direkt die Hilfe im kleinen Tooltip, solange man über
// dem ? ist"): Ein Hilfe-Marker zeigt beim Überfahren SOFORT seinen Text — den
// Inhalt seines `.field-help-content`-Blocks, sonst seinen `title`. Der native
// title-Tooltip wird dafür beiseitegelegt (sonst käme „Hilfe anzeigen" dazu).
// Klick klappt den Text weiterhin dauerhaft auf (Touch, Nachlesen).
(function () {
  const MARKER = ".field-help, .field-help-pill, .gt-help, .ov-help, .rz-help, .rz-q, .gpxi-q, [data-tip]";
  let tip = null, aktiv = null;
  function textFuer(btn) {
    // Den nativen title IMMER beiseitelegen — auch bei Markern mit Hilfeblock, sonst
    // stehen zwei Tooltips übereinander („Hilfe anzeigen / verstecken" + Text;
    // Marc, 09.09.2026 abends, Screenshot).
    if (btn.title) { btn.dataset.tip = btn.title; btn.removeAttribute("title"); }
    const key = btn.dataset.help;
    if (key) {
      const c = document.querySelector(`.field-help-content[data-help-content="${key}"]`);
      if (c && c.innerHTML.trim()) return { html: c.innerHTML };
    }
    const t = btn.dataset.tip;
    return t ? { text: t } : null;
  }
  function zeigen(btn) {
    const inhalt = textFuer(btn);
    if (!inhalt) return;
    weg();
    tip = document.createElement("div");
    tip.className = "rz-hilfe-tip";
    tip.setAttribute("role", "tooltip");
    if (inhalt.html) tip.innerHTML = inhalt.html; else tip.textContent = inhalt.text;
    document.body.appendChild(tip);
    aktiv = btn;
    setzen();
  }
  function setzen() {
    if (!tip || !aktiv) return;
    const r = aktiv.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = r.left, y = r.bottom + 6;
    if (x + w > window.innerWidth - 8) x = Math.max(8, window.innerWidth - w - 8);
    if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 6);
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  /** 02.10.2026 — beim Scrollen mitwandern statt verschwinden: ein „?" am unteren Rand einer Spalte scrollte
   *  beim Anklicken (Fokus) ein Stück ins Bild, das Scroll-Ereignis schloss die Blase sofort wieder — der Klick
   *  zeigte nichts (selftest_archiv, Detailspalte). Weg erst, wenn der Knopf aus dem Bild ist. */
  function beimScrollen() {
    if (!tip || !aktiv) return;
    const r = aktiv.getBoundingClientRect();
    if (!aktiv.isConnected || r.bottom < 0 || r.top > window.innerHeight || r.width === 0) { weg(); return; }
    setzen();
  }
  function weg() { if (tip) { tip.remove(); tip = null; } aktiv = null; }
  document.addEventListener("mouseover", (e) => {
    const btn = e.target.closest && e.target.closest(MARKER);
    if (!btn || btn === aktiv) return;
    zeigen(btn);
  });
  document.addEventListener("mouseout", (e) => {
    if (!aktiv) return;
    const nach = e.relatedTarget;
    if (nach && aktiv.contains(nach)) return;
    weg();
  });
  document.addEventListener("scroll", beimScrollen, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") weg(); });
  window.__rzHilfeTip = () => tip;   // Prüfstand
  document.addEventListener("focusin", (e) => { const btn = e.target.closest && e.target.closest(MARKER); if (btn) zeigen(btn); });
  document.addEventListener("focusout", weg);
  window.addEventListener("scroll", beimScrollen, true);
  window.addEventListener("resize", weg);
})();

// v0.9.12 — Render-Lock-Helper. Setzt/entfernt `body.is-rendering`
// damit der Render-Lock-Style (siehe app.css) greift. Module rufen das
// beim Start + bei Done/Cancel/Error. Idempotent.
function setRenderingState(on) {
  document.body.classList.toggle("is-rendering", !!on);
}

function applog(level, msg) {
  try {
    if (window.pywebview && window.pywebview.api && window.pywebview.api.log_js) {
      window.pywebview.api.log_js(level, String(msg).slice(0, 500));
    }
  } catch (_) {}
}

/**
 * Einen gefangenen Fehler NICHT stumm schlucken (v0.9.459).
 *
 * Der Code hat hunderte `catch (_) {}` — bewusst, weil einzelne Map-/Render-
 * Aussetzer die App nicht kippen sollen. Der Preis: wenn wirklich mal etwas
 * schiefläuft (fehlende Tour-Linien, verlorene Klicks), gibt es keine Spur.
 *
 * `rzSwallow` ist der explizite Ersatz für `catch (_) {}` an DIAGNOSE-relevanten
 * Stellen: standardmäßig genauso still, aber mit gesetztem Debug-Flag landet der
 * Fehler samt Kontext im app.log. Marc kann das ohne Rebuild einschalten:
 *   localStorage.setItem("rz_debug", "1")   (in der WebView-Konsole)
 * oder zur Laufzeit `window.__rzDebug = true`.
 *
 *   } catch (e) { rzSwallow(e, "applyLineStyle"); }
 */
function rzSwallow(err, context) {
  try {
    const on = window.__rzDebug
      || (window.localStorage && window.localStorage.getItem("rz_debug") === "1");
    if (on) applog("warn", `[swallow${context ? " " + context : ""}] ${err && err.message || err}`);
  } catch (_) {}
}
// Optional: globale Error-Capture
window.addEventListener("error", (e) => {
  // 10.09.2026: Stack mitschreiben — bei Nachzüglern (Karte abgebaut) steht sonst nur
  // „maplibre-gl.js:46", und WER die tote Karte noch anfasst, bleibt unsichtbar.
  let stack = "";
  try { stack = String((e.error && e.error.stack) || "").split("\n").slice(0, 6).map(z => z.trim().replace(/^.*\/(ui|modules)\//, "")).join(" ← "); } catch (_) {}
  if (_rzMapboxNachzuegler(e)) { applog("warn", `[karte] Nachzügler nach Karten-Abbau: ${e.message} | ${stack}`); return; }
  applog("error", `[window.onerror] ${e.message} @ ${e.filename}:${e.lineno}` + (stack ? ` | ${stack}` : ""));
});
window.addEventListener("unhandledrejection", (e) => {
  applog("error", `[unhandledrejection] ${e.reason}`);
});

// v0.9.25 — Shutdown-Flag: Module pollen mit setTimeout-Schleifen (Geotagger
// Thumbs, Animator Render-Status). Wenn der User den X-Button klickt, möchten
// wir, dass NIEMAND mehr `api().xxx()` aufruft — denn ein in-flight Bridge-Call
// während WKWebView die Bridge abräumt kann die App einfrieren lassen.
// `pagehide` feuert verlässlich auf macOS-WKWebView wenn das Fenster zugemacht
// wird, `beforeunload` als Fallback.
// v0.9.28 (Marc-Feedback): globaler Module-Cache für Tab-Wechsel-State.
// Module schreiben beim Unmount ihren live-State (Map-Pose, Selection, ...)
// rein, beim Mount lesen sie ihn (falls vorhanden). Bleibt bis App-Close.
window.__rzgpsModuleCache = window.__rzgpsModuleCache || {};

window.__rzgpsShuttingDown = false;
function _markShuttingDown() {
  if (window.__rzgpsShuttingDown) return;
  window.__rzgpsShuttingDown = true;
  // Bekannte UI-Module-Hooks: Modules können sich registrieren um beim Close
  // sauber zu stoppen (Polling, ResizeObserver, …).
  for (const cb of (window.__rzgpsCloseHandlers || [])) {
    try { cb(); } catch (err) { try { applog("warn", `closeHandler: ${err}`); } catch (_) {} }
  }
}
function onAppClose(cb) {
  window.__rzgpsCloseHandlers = window.__rzgpsCloseHandlers || [];
  window.__rzgpsCloseHandlers.push(cb);
}
window.addEventListener("pagehide", _markShuttingDown);
window.addEventListener("beforeunload", _markShuttingDown);

// Listener-Pattern für UI (Topbar-Dropdown). Mehrere Listener möglich
// damit z.B. auch der Animator beim Projekt-Wechsel re-bindet.
const _sessionListeners = new Set();
function onSessionChanged(cb) { _sessionListeners.add(cb); return () => _sessionListeners.delete(cb); }
function _notifySessionChanged() {
  for (const cb of _sessionListeners) {
    try { cb({ session: _activeSession, project: _activeProject, projects: _projectsList }); }
    catch (err) { console.warn("session listener threw:", err); }
  }
  // 15.09.2026 (Marc: „die App soll im zuletzt geöffneten Modul aufgehen"): Das Modul wurde nur
  // beim WECHSEL gemerkt. Wer eine Tour direkt im Inspektor lädt, öffnet das Projekt ohne Wechsel —
  // es blieb ohne Modul, und der nächste Start ging in den Animator. Jetzt merkt sich jedes
  // aktivierte Projekt das Modul, das gerade offen ist.
  try {
    const mod = (typeof activeMod !== "undefined") ? activeMod : null;
    const p = _activeProject;
    if (p && p.id && mod && !["library", "settings", "help"].includes(mod) && p.letztes_modul !== mod
        && window.pywebview && window.pywebview.api && window.pywebview.api.projekt_modul_merken) {
      p.letztes_modul = mod;
      window.pywebview.api.projekt_modul_merken(p.id, mod);   // warte-ok: winzige Merk-Brücke im Hintergrund
    }
  } catch (_) {}
}

/** Speichert einen Patch im aktiven Projekt (debounced, 200 ms).
 *  `module` = "animator" | "tourmap" | "geotagger".
 *  Cache wird sofort aktualisiert. */
function saveProjectSettings(module, patch, opt) {
  if (!_activeSession || !_activeProject) {
    // Kein Projekt aktiv → fallback auf globale settings.json
    // (z.B. ganz frische App ohne GPX)
    return saveSettings({ [module]: patch });
  }
  // Cache aktualisieren
  if (!_activeProject[module] || typeof _activeProject[module] !== "object") {
    _activeProject[module] = {};
  }
  _mergePatchInto(_activeProject[module], patch);

  // 11.09.2026 — nach einer Änderung das Vorschaubild des Projekts nachziehen.
  try { rzProjektVorschauPlanen(); } catch (_) {}
  // Ziel JETZT festhalten, nicht erst beim Feuern (Audit 30.08.2026).
  // Vorher las der Timer `_activeSession`/`_activeProject` erst nach 200 ms —
  // wer in dieser Zeit das Projekt wechselte, ein neues anlegte oder „✕"
  // drückte, schrieb seine Änderung in das FALSCHE Projekt oder verlor sie
  // kommentarlos (`if (!session || !project) return;`).
  // 07.12.2026 — das Ziel wird geprüft, BEVOR der neue Patch zum offenen dazukommt. Vorher lag er schon im offenen
  // Patch, wenn dieser „erst weggeschrieben“ wurde — die erste Änderung am neuen Projekt landete so auch im alten.
  const ziel = { hash: _activeSession.track_hash, id: _activeProject.id };
  if (_projectPendingZiel && (_projectPendingZiel.hash !== ziel.hash
                              || _projectPendingZiel.id !== ziel.id)) {
    _projectFlushNow();          // anderes Ziel: Offenes erst wegschreiben
  }
  // Pending-Patch akkumulieren (analog saveSettings)
  if (!_projectPendingPatch) _projectPendingPatch = {};
  if (opt && opt.exakt) {
    // 07.12.2026 — ganzer Block (Rückgängig, Assistent abbrechen, Vorlage): der offene Patch dieses Moduls ist damit
    // überholt. `__exakt`/`__weg` reisen im Patch mit (core/projekte.update_settings): Werte genau so setzen (auch
    // verschachtelte, ohne Mischen) und die genannten Schlüssel entfernen. Schon vorgemerkte Löschungen bleiben.
    const vor = _projectPendingPatch[module];
    const vorWeg = (vor && vor.__exakt && Array.isArray(vor.__weg)) ? vor.__weg : [];
    const neu = JSON.parse(JSON.stringify(patch));
    neu.__exakt = true;
    neu.__weg = Array.from(new Set(vorWeg.concat(opt.weg || []))).filter(k => !(k in patch));
    _projectPendingPatch[module] = neu;
  } else {
    if (!_projectPendingPatch[module]) _projectPendingPatch[module] = {};
    _mergePatchInto(_projectPendingPatch[module], patch);
  }
  _projectPendingZiel = ziel;

  clearTimeout(_projectSaveTimer);
  _projectSaveTimer = setTimeout(_projectFlushNow, 200);
}

/** 18.11.2026 (Nutzer-Log Windows: Tour-Map-Bild zeigte gelöschte Etappen, ausgeblendete Zusammenfassung und Bergnamen) —
 *  Speichervorgänge, die schon UNTERWEGS sind. Bei großer Projektdatei und belegter Bibliothek stauten sie sich minutenlang
 *  (je 8–10 s); der Render las das Projekt von der Platte, bevor sie ankamen, und zeichnete einen alten Stand.
 *  `projektFuerRenderSichern` wartet jetzt auch auf diese. */
const _projektSpeichernUnterwegs = new Set();
function _projektSpeichernMerken(p) {
  const m = Promise.resolve(p).catch(() => {});
  _projektSpeichernUnterwegs.add(m);
  m.finally(() => _projektSpeichernUnterwegs.delete(m));
  return p;
}
window.__rzProjektSpeichernUnterwegs = () => _projektSpeichernUnterwegs.size;   // Prüfstand

/** Offenen Projekt-Patch sofort an SEIN Ziel schicken (nicht ans gerade aktive). */
function _projectFlushNow() {
  clearTimeout(_projectSaveTimer);
  const toSend = _projectPendingPatch;
  const ziel = _projectPendingZiel;
  _projectPendingPatch = null;
  _projectPendingZiel = null;
  if (!toSend || !ziel) return;
  if (_festschreibenGesperrt(ziel)) return;
  Object.entries(toSend).forEach(([mod, modPatch]) => {
    _projektSpeichernMerken(api().session_update_project_settings(ziel.hash, ziel.id, mod, modPatch))
      .then(r => _projektAntwortPruefen(r, ziel))
      .catch(err => applog("warn", "[projekt] Speichern von " + mod
                           + " fehlgeschlagen: " + (err && err.message ? err.message : err)));
  });
}

/** 17.10.2026 (Beta-Tester: Projekt gelöscht, neues begonnen — „nicht einmal den Titel konnte ich ändern“) — Antwort
 *  auf einen Speichervorgang auswerten, statt sie zu verwerfen:
 *  · ein SCHWEBENDES Projekt wurde beim Speichern festgeschrieben → seine Kennung übernehmen. Ohne sie wusste die
 *    Oberfläche nie, welches Projekt offen ist (Löschen im Archiv traf es nicht; jedes weitere Speichern hätte ein
 *    gelöschtes Projekt still neu angelegt).
 *  · das Projekt gibt es nicht mehr → einmal sagen. Vorher gingen alle Änderungen kommentarlos verloren. */
const _projektWegGesagt = new Set();
function _projektAntwortPruefen(r, ziel) {
  if (!r || !ziel) return;
  if (r.ok && r.project_id && !ziel.id && _activeProject && !_activeProject.id
      && _activeSession && _activeSession.track_hash === ziel.hash) {
    _activeProject.id = r.project_id;
    delete _activeProject.schwebend;
    applog("info", "[projekt] festgeschrieben: " + r.project_id);
    return;
  }
  if (r.ok === false && r.grund === "projekt_weg") {
    const k = ziel.hash + "|" + ziel.id;
    applog("warn", "[projekt] Speichern ins Leere — Projekt existiert nicht mehr: " + k);
    if (_projektWegGesagt.has(k)) return;
    _projektWegGesagt.add(k);
    try {
      toast(t("projekt.weg_nicht_gespeichert",
        "Dieses Projekt gibt es nicht mehr — Änderungen werden nicht gespeichert. Öffne ein Projekt oder lege ein neues an."), "warn", 8000);
    } catch (_) {}
  }
}

/**
 * v0.9.74 — Schreibt einen Patch direkt auf Projekt-ROOT (= außerhalb der
 * `animator`/`tourmap`/`geotagger`-Subkeys). Genutzt für `photos`, die
 * zwischen Modulen geteilt sind. Anders als `saveProjectSettings`, das
 * eine Modul-Sektion erwartet.
 *
 * Throttling identisch (200 ms debounce).
 *
 * v0.9.78 — `opts.persistOnly: true` skippt den In-Memory-Apply. Das
 * brauchen wir für Fotos: die UI hält die Live-Liste MIT base64-Thumbs
 * im RAM, der Persistenz-Patch ist die STRIPPED Variante ohne Thumbs
 * (sonst würde sessions.json bei 50 Fotos auf 5+ MB explodieren). Ohne
 * persistOnly wurde `_activeProject.photos` auf die stripped Liste
 * überschrieben → Thumbs weg → nächstes attachToMap konnte keine Images
 * laden → keine Pins auf der Karte. Marc-Bug v0.9.77.
 */
let _projectRootPendingPatch = null;
let _projectRootPendingZiel = null;  // { hash, id } — Ziel des offenen Root-Patches
let _projectRootSaveTimer = null;
// 13.09.2026 — im sicheren Modus ausgeblendete, also schreibgeschützte Projekt-Schlüssel
const _SICHER_SCHLUESSEL = ["signs", "tourmap_signs", "photos"];

const RZ_RENDER_MAX_KANTE = 8192;
/** 13.11.2026 — größte Zeichenfläche für den Render: RZ_RENDER_MAX_KANTE, aber nie über MAX_RENDERBUFFER_SIZE /
 *  MAX_VIEWPORT_DIMS der Grafik (sonst schneidet WebGL still ab). Einmal gemessen. */
let _rzMaxCanvas = null;
function rzRenderMaxCanvas() {
  if (_rzMaxCanvas) return _rzMaxCanvas;
  let g = RZ_RENDER_MAX_KANTE;
  try {
    const c = document.createElement("canvas"), gl = c.getContext("webgl2") || c.getContext("webgl");
    if (gl) {
      const rb = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || g, vp = gl.getParameter(gl.MAX_VIEWPORT_DIMS) || [g, g];
      g = Math.min(g, rb, vp[0], vp[1]);
      const ext = gl.getExtension("WEBGL_lose_context"); if (ext) ext.loseContext();
    }
  } catch (_) {}
  // 15.11.2026 — nach einer hängenden Bildaufnahme setzt der Render (core/szene.py KANTE_NOT) eine kleinere Grenze
  try { const n = +window.__rzRenderMaxKante; if (n > 0) g = Math.min(g, n); } catch (_) {}
  _rzMaxCanvas = [g, g];
  try { if (window.applog) window.applog("info", `[render] größte Zeichenfläche ${g} px`); } catch (_) {}
  return _rzMaxCanvas;
}
window.rzRenderMaxCanvas = rzRenderMaxCanvas;

function saveActiveProjectPatch(patch, opts) {
  if (!_activeSession || !_activeProject) return;
  opts = opts || {};
  if (window.__rzSicherVerdeckt && patch) {
    // Die leere Liste im Speicher darf die echte im Projekt nicht überschreiben.
    const gesperrt = Object.keys(patch).filter(k => _SICHER_SCHLUESSEL.includes(k));
    if (gesperrt.length) {
      patch = Object.assign({}, patch);
      gesperrt.forEach(k => delete patch[k]);
      if (window.applog) window.applog("info", `[ladeflagge] gesperrt (sicherer Modus): ${gesperrt.join(", ")}`);
      try {
        if (!window.__rzSicherGesagt) {
          window.__rzSicherGesagt = true;
          setTimeout(() => { window.__rzSicherGesagt = false; }, 8000);
          toast(t("ladeflagge.gesperrt", "Schilder und Fotos sind ausgeblendet — hol sie oben erst dazu, dann lassen sie sich ändern."), "warn", 6000);
        }
      } catch (_) {}
      if (!Object.keys(patch).length) return;
    }
  }
  if (!opts.persistOnly) {
    // In-Memory direkt anwenden — UI darf sich auf _activeProject.<key> verlassen
    for (const [k, v] of Object.entries(patch || {})) {
      _activeProject[k] = v;
    }
  }
  // Ziel beim Einreihen festhalten — gleiche Begründung wie bei
  // `saveProjectSettings`: sonst landen Fotos/Pins im falschen Projekt.
  const zielR = { hash: _activeSession.track_hash, id: _activeProject.id };
  if (_projectRootPendingZiel && (_projectRootPendingZiel.hash !== zielR.hash
                                  || _projectRootPendingZiel.id !== zielR.id)) {
    _projectRootFlushNow();
    if (!_projectRootPendingPatch) _projectRootPendingPatch = {};
  }
  if (!_projectRootPendingPatch) _projectRootPendingPatch = {};
  Object.assign(_projectRootPendingPatch, patch);
  _projectRootPendingZiel = zielR;
  clearTimeout(_projectRootSaveTimer);
  _projectRootSaveTimer = setTimeout(_projectRootFlushNow, 200);
}

/** Offenen Projekt-ROOT-Patch sofort an SEIN Ziel schicken. */
function _projectRootFlushNow() {
  clearTimeout(_projectRootSaveTimer);
  const toSend = _projectRootPendingPatch;
  const ziel = _projectRootPendingZiel;
  _projectRootPendingPatch = null;
  _projectRootPendingZiel = null;
  if (!toSend || !ziel) return;
  if (_festschreibenGesperrt(ziel)) return;
  _projektSpeichernMerken(api().session_update_project_root(ziel.hash, ziel.id, toSend))
    .then(r => _projektAntwortPruefen(r, ziel))   // 17.10.2026 — gelöschtes Projekt melden
    .catch(err => applog("warn", "[projekt] Speichern der Projektdaten fehlgeschlagen: "
                         + (err && err.message ? err.message : err)));
}

/** 28.09.2026 (Marc: „WYSIWYG ist bei den Kartenhinweisen nicht gegeben“ / „Ghost-Tracks in der
 *  Vorschau durchgezogen, im Render gestrichelt“) — Vor dem Rendern: offene Änderungen SOFORT wegschreiben
 *  und ein schwebendes Projekt (frisch geöffnete Tour, noch nichts verstellt → Kennung "") festschreiben.
 *  Ohne Kennung schickte der Render-Knopf `szene_projekt_id: null`, und das Video kam aus dem klassischen
 *  Generator statt aus der Vorschau (core/szene.py) — mit eigener Quellenzeile und eigener Strichelung.
 *  Die Szene liest das GESPEICHERTE Projekt, darum auch das Warten auf die offenen Patches.
 *  → Kennung des Projekts oder null. */
async function projektFuerRenderSichern(modul) {
  const warten = [];
  const _senden = (pending, ziel, fn) => { if (pending && ziel) warten.push(fn(pending, ziel)); };
  clearTimeout(_projectSaveTimer); clearTimeout(_projectRootSaveTimer);
  const p1 = _projectPendingPatch, z1 = _projectPendingZiel, p2 = _projectRootPendingPatch, z2 = _projectRootPendingZiel;
  _projectPendingPatch = null; _projectPendingZiel = null; _projectRootPendingPatch = null; _projectRootPendingZiel = null;
  // 18./19.11.2026 — dauert das Speichern spürbar (lange Warteschlange), steht eine Ladeanzeige da, statt dass der
  // Knopf scheinbar nichts tut. Sie deckt beide Wartephasen ab: die eben abgeschickten offenen Änderungen UND die
  // schon vorher abgeschickten (siehe _projektSpeichernUnterwegs).
  const t0 = Date.now();
  let anzeige = false;
  const zeiger = setTimeout(() => {
    try {
      if (window.rzStatus) {
        window.rzStatus.start("render-projekt-speichern", {
          titel: t("warte.render_projekt_speichern.titel", "Änderungen werden gespeichert"),
          text: t("warte.render_projekt_speichern.text", "Danach startet der Export mit deinem neuesten Stand …"),
        });
        anzeige = true;
      }
    } catch (_) {}
  }, 400);
  try {
    _senden(p1, z1, (pp, z) => Promise.all(Object.entries(pp).map(([mod, mp]) => api().session_update_project_settings(z.hash, z.id, mod, mp))));   // warte-ok: Ladeanzeige oben (zeiger)
    _senden(p2, z2, (pp, z) => api().session_update_project_root(z.hash, z.id, pp));   // warte-ok: Ladeanzeige oben (zeiger)
    try { await Promise.all(warten); } catch (e) { applog("warn", "[projekt] Speichern vor dem Render: " + e); }
    if (_projektSpeichernUnterwegs.size) {
      const n0 = _projektSpeichernUnterwegs.size;
      while (_projektSpeichernUnterwegs.size) await Promise.all([..._projektSpeichernUnterwegs]);
      applog("info", "[projekt] vor dem Render " + n0 + " Speichervorgang/-vorgänge abgewartet (" + (Date.now() - t0) + " ms)");
    }
  } finally {
    clearTimeout(zeiger);
    try { if (anzeige) window.rzStatus.ende("render-projekt-speichern"); } catch (_) {}
  }
  if (_activeSession && _activeProject && !_activeProject.id) {
    try {
      const r = await api().session_update_project_settings(_activeSession.track_hash, "", modul || "animator", {});   // warte-ok: Millisekunden
      if (r && r.ok && r.project_id) {
        _activeProject.id = r.project_id;
        delete _activeProject.schwebend;
        applog("info", "[projekt] vor dem Render festgeschrieben: " + r.project_id);
      }
    } catch (e) { applog("warn", "[projekt] Festschreiben vor dem Render: " + e); }
  }
  return (_activeProject && _activeProject.id) || null;
}
window.projektFuerRenderSichern = projektFuerRenderSichern;

/** 01.11.2026 — Video-Assistent abgebrochen, der für eine frische Tour ein vorläufiges Projekt angelegt hatte: die offene
 *  Tour wieder schwebend machen (Kennung "", nichts Offenes mehr an das Projekt schicken), bevor es gelöscht wird. Sonst
 *  liefen weitere Änderungen ins gelöschte Projekt („Dieses Projekt gibt es nicht mehr“). */
let _festschreibenSperreBis = 0;
/** Schwebendes Projekt gerade losgelassen: Nachzügler (Highlight-Abgleich, Moduldaten des Assistenten) dürfen es nicht sofort
 *  wieder festschreiben — sie sprechen noch vom verworfenen Stand. Gilt nur für Kennung "" und nur kurz. */
function _festschreibenGesperrt(ziel) {
  if (ziel.id || Date.now() > _festschreibenSperreBis) return false;
  applog("info", "[projekt] verworfen (Assistent abgebrochen, nichts festschreiben)");
  return true;
}
function rzProjektLoslassen(id, sperreMs) {
  if (!id || !_activeProject || _activeProject.id !== id) return false;
  _festschreibenSperreBis = Date.now() + (sperreMs || 0);
  clearTimeout(_projectSaveTimer); clearTimeout(_projectRootSaveTimer);
  _projectPendingPatch = null; _projectPendingZiel = null; _projectRootPendingPatch = null; _projectRootPendingZiel = null;
  _activeProject.id = "";
  _activeProject.schwebend = true;
  applog("info", "[projekt] losgelassen (wieder schwebend): " + id);
  return true;
}
/** Sperre vorzeitig aufheben (die Tour ist frisch geladen). */
window.rzFestschreibenFrei = () => { _festschreibenSperreBis = 0; };
window.rzProjektLoslassen = rzProjektLoslassen;

/** Tief-Merge des Patches in target (in-place). Sections werden objekt-merged. */
function _mergePatchInto(target, patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      target[k] = Object.assign({}, target[k] || {}, v);
    } else {
      target[k] = v;
    }
  }
}

/** Persistente Settings für einen Bereich patchen.
 *  Default debounced (200 ms), für Slider/Inputs. Mehrere Aufrufe
 *  innerhalb der Debounce-Periode werden ZUSAMMENGEFÜHRT (nicht
 *  überschrieben) — wichtig wenn z.B. die Resolution-Buttons
 *  width+height nacheinander updaten.
 *
 *  Mit `{immediate:true}` sofort via Bridge schreiben — returns Promise.
 *  Cache wird in beiden Fällen sofort aktualisiert. */
function saveSettings(patch, opts) {
  // Cache sofort updaten, damit Re-Reads sofort konsistent sind
  if (_settingsCache) {
    _mergePatchInto(_settingsCache, patch);
  }
  // Pending-Patch akkumulieren (statt clearTimeout + neuer Patch)
  if (!_settingsPendingPatch) _settingsPendingPatch = {};
  _mergePatchInto(_settingsPendingPatch, patch);

  clearTimeout(_settingsSaveTimer);
  if (opts && opts.immediate) {
    // Sofort schreiben — gesamten akkumulierten Patch
    const toSend = _settingsPendingPatch;
    _settingsPendingPatch = null;
    return api().settings_set(toSend).catch(err => console.warn("settings_set", err));
  }
  _settingsSaveTimer = setTimeout(() => {
    const toSend = _settingsPendingPatch;
    _settingsPendingPatch = null;
    api().settings_set(toSend).catch(err => console.warn("settings_set", err));
  }, 200);
  return Promise.resolve();
}

/**
 * Bindet ein Form-Element an ein Settings-Feld.
 * - Initialisiert den Wert aus den Settings
 * - Speichert bei input/change
 *
 *   bindSetting("anim-pitch", "animator", "pitch", { type: "number", onChange: cb })
 */
// v0.8.0: Registry aller bindSetting-Calls — gebraucht für
// rebindAllSettings() bei Projekt-Wechsel ohne Modul-Re-Mount.
// Wird beim Mount eines Moduls implizit per `bindSetting()` befüllt;
// bei Re-Mount (anderes Modul, gleicher Tab) bleibt sie bestehen — die
// bindSetting-Calls werden dann mit DOM-Elementen vom neuen Modul
// überschrieben (gleiche elementId). Beim Re-Read wird via
// `document.getElementById()` immer das aktuelle Element gefunden.
const _bindRegistry = [];

function bindSetting(elementId, section, key, opts = {}) {
  const el = document.getElementById(elementId);
  if (!el || !_settingsCache) return;
  const type = opts.type || (el.type === "checkbox" ? "bool" : el.type === "number" ? "number" : "string");
  // v0.8.0: Wert kommt aus dem aktiven Projekt wenn vorhanden, sonst aus
  // den globalen Settings (settings.json). Schreibt auch dahin zurück
  // wo's herkam — Projekt wenn aktiv, sonst settings.json.
  const isProjectModule = (section === "animator" || section === "tourmap" || section === "geotagger" || section === "reiseroute" || section === "webkarte");

  const readCurrent = () => {
    const projectSection = (isProjectModule && _activeProject && _activeProject[section]) ? _activeProject[section] : null;
    const globalSection = _settingsCache[section] || {};
    if (projectSection && key in projectSection) return projectSection[key];
    // 05.09.2026 (Marc: „Karte wird gezeichnet" stand ewig): Der Kartenstil
    // kommt ohne Projektwert aus dem Standard-Stil (mapDefaultStyle), NICHT aus
    // der globalen settings.json — so liest es seit 04.09. auch der Karten-Init.
    // Vorher zeigte das Dropdown den globalen Altwert „satellite" (Mapbox), die
    // Karte war MapLibre → applyStyle sah einen Engine-Wechsel → Modul neu →
    // gleicher Zustand → Endlosschleife (Modal blieb offen, App tot).
    if (isProjectModule && key === "map_style" && typeof mapDefaultStyle === "function") return mapDefaultStyle();
    return globalSection[key];
  };

  const applyToElement = (cur) => {
    if (cur === undefined || cur === null) return;
    if (type === "bool") el.checked = !!cur;
    else el.value = String(cur);
    if (opts.onLoad) opts.onLoad(cur);
  };

  // Initial-Apply
  applyToElement(readCurrent());

  // In Registry eintragen (für rebindAllSettings bei Projekt-Wechsel).
  // v0.9.389 — existierenden Eintrag (gleiche elementId+section+key) ERSETZEN statt
  // blind anhängen. Sonst wächst die Registry pro Modul-Mount unbegrenzt und
  // rebindAllSettings() feuert `onLoad`-Closures längst entfernter Mounts (die auf
  // toten Maps operieren → Fehler + Speicher-Leak). Der Kommentar oben beschrieb das
  // Ersetzen schon als Absicht — der Code hängte bisher nur an.
  const _entry = { elementId, section, key, type, opts, isProjectModule };
  // 07.09.2026 — Ersetzen nach elementId ALLEIN. Animator, Reiseroute und Tour-Map sind
  // dasselbe Modul mit denselben Element-IDs, aber verschiedenen Sektionen: der alte
  // Eintrag (anim-mc-roads / "animator") blieb beim Wechsel in die Tour-Map stehen, und
  // rebindAllSettings() schrieb die Animator-Werte in die Tour-Map-Schalter (Straßen/Orte
  // aus, obwohl das Tour-Map-Projekt nichts gesetzt hatte). Ein Element gehört immer nur
  // zu EINER Bindung — die des gerade eingehängten Moduls.
  const _ri = _bindRegistry.findIndex((r) => r.elementId === elementId);
  if (_ri >= 0) _bindRegistry[_ri] = _entry; else _bindRegistry.push(_entry);

  const evName = (el.tagName === "SELECT") ? "change"
                 : (type === "bool") ? "change"
                 : "input";
  // v0.9.327 — Color-Inputs (macOS-Systempicker) feuern beim Ziehen sehr viele
  // 'input'-Events. Vorher löste JEDES einen Bridge-Save + vollen Overlay-Rebuild
  // aus → der Picker wurde träge/„klebrig" (Marc kam kaum raus). Für Color daher:
  // Live-Vorschau pro Animation-Frame gebündelt, Persistenz trailing-debounced.
  const isColor = (el.type === "color");
  let _colorRaf = 0, _colorSaveTimer = 0;
  // 07.12.2026 (Kreuztest: Höhe 99999999 getippt → Vorschau 33 Mio. px hoch, Oberfläche eingefroren, Projekt bleibt so) —
  // Zahlenfelder mit `min`/`max`: was der Nutzer TIPPT, wird auf den Bereich begrenzt gespeichert und beim Verlassen
  // so ins Feld geschrieben. Ein leeres Pflichtfeld (`required`) speichert nichts und bekommt beim Verlassen den
  // gespeicherten Wert zurück (vorher: `null` in der Projektdatei). Nur echte Eingaben (`isTrusted`) — Werte, die die
  // App selbst setzt (Vorgaben, Tempo-Rechnung), bleiben unangetastet.
  const _zahlFeld = (type === "number" && el.type === "number");
  const _zahlKlemmen = (v) => {
    if (!isFinite(v)) return v;
    const mn = parseFloat(el.min), mx = parseFloat(el.max);
    if (isFinite(mn) && v < mn) v = mn;
    if (isFinite(mx) && v > mx) v = mx;
    return v;
  };
  if (_zahlFeld) {
    el.addEventListener("change", (e) => {
      if (!e || !e.isTrusted) return;
      const roh = parseNum(el.value, NaN);
      if (!isFinite(roh)) {
        if (!el.required) return;
        let cur;
        try { cur = (isProjectModule ? (window.rzReadModuleSettings(section) || {}) : ((_settingsCache && _settingsCache[section]) || {}))[key]; } catch (_) {}
        el.value = (cur !== undefined && cur !== null && isFinite(+cur)) ? String(cur) : el.defaultValue;
        return;
      }
      const k = _zahlKlemmen(roh);
      if (k !== roh) el.value = String(k);
    });
  }
  el.addEventListener(evName, (e) => {
    let val;
    if (type === "bool") val = el.checked;
    else if (type === "number") {
      val = parseNum(el.value, NaN);  // v0.9.459: Komma-Dezimal
      if (_zahlFeld && e && e.isTrusted) {
        if (!isFinite(val)) { if (el.required) return; }
        else val = _zahlKlemmen(val);
      }
    }
    else val = el.value;
    if (isColor) {
      // Undo: ein Schritt pro Pick-Geste (Throttle, wie Slider).
      const _panelManaged = window.__rzPanelUndoSections && window.__rzPanelUndoSections.has(section);
      const _uc = window.__rzUndoControllers && window.__rzUndoControllers[section];
      if (_uc && !_panelManaged && !window.__rzUndoSammeln) {   // 17.09.2026: __rzUndoSammeln = Aufrufer hat schon EINEN Schritt gepusht (Look)
        const diffEl = (window.__rzLastUndoEl !== elementId);
        try { _uc.push("Farbe", { force: diffEl }); } catch (_) {}
        window.__rzLastUndoEl = elementId;
      }
      // Live-Vorschau: pro Frame gebündelt (flüssig, kein Jank).
      if (opts.onChange && !_colorRaf) {
        _colorRaf = requestAnimationFrame(() => { _colorRaf = 0; try { opts.onChange(el.value); } catch (_) {} });
      }
      // Persistenz: trailing-debounced (nicht bei jedem Picker-Zucken).
      if (_colorSaveTimer) clearTimeout(_colorSaveTimer);
      _colorSaveTimer = setTimeout(() => {
        const v = el.value;
        if (isProjectModule && _activeSession && _activeProject) saveProjectSettings(section, { [key]: v });
        else saveSettings({ [section]: { [key]: v } });
      }, 140);
      return;
    }
    // v0.9.322 — Undo: VOR dem Speichern den aktuellen (= alten) Modul-Stand in
    // den Undo-Controller der Sektion pushen. Diskrete Controls (Select/Checkbox
    // = "change") als eigener Schritt (force), kontinuierliche (Slider/Color =
    // "input") per Throttle zu einem Schritt pro Geste gebündelt.
    const _panelManaged = window.__rzPanelUndoSections && window.__rzPanelUndoSections.has(section);
    const _uc = window.__rzUndoControllers && window.__rzUndoControllers[section];
    // 17.09.2026 — `window.__rzUndoSammeln`: der Aufrufer (Look-Auswahl) hat VORHER einen Schritt gepusht und
    // stellt jetzt mehrere Regler auf einmal — die sollen zusammen ein einziger ⌘Z-Schritt sein.
    if (_uc && !_panelManaged && !window.__rzUndoSammeln) {
      // Eigener Undo-Schritt bei diskreten Controls ODER beim Wechsel auf ein
      // ANDERES Control; dasselbe Control kontinuierlich ziehen (Slider/Color) =
      // ein Schritt pro Geste (Throttle). (Bei panel-verwalteten Sektionen — z.B.
      // Geotagger — übernimmt der Panel-Controller das Pushen mit Pre-Change-Stand.)
      const diffEl = (window.__rzLastUndoEl !== elementId);
      try { _uc.push("Einstellung", { force: (evName === "change") || diffEl }); } catch (_) {}
      window.__rzLastUndoEl = elementId;
    }
    // Modul-Settings ans Projekt, Sonstige (z.B. "language") an settings.json
    if (isProjectModule && _activeSession && _activeProject) {
      saveProjectSettings(section, { [key]: val });
    } else {
      saveSettings({ [section]: { [key]: val } });
    }
    if (opts.onChange) opts.onChange(val);
  });
}

/** v0.8.0: liest alle DOM-Werte aus der bindRegistry neu — wird nach
 *  Projekt-Wechsel oder Session-Aktivierung gerufen. Nur die Werte
 *  werden gesetzt; Event-Listener bleiben (waren beim ersten Bind
 *  angehängt). */
function rebindAllSettings() {
  for (const r of _bindRegistry) {
    const el = document.getElementById(r.elementId);
    if (!el) continue;
    const projectSection = (r.isProjectModule && _activeProject && _activeProject[r.section]) ? _activeProject[r.section] : null;
    const globalSection = _settingsCache[r.section] || {};
    const cur = (projectSection && r.key in projectSection) ? projectSection[r.key] : globalSection[r.key];
    if (cur === undefined || cur === null) {
      // v0.9.322 — Beim Undo-Apply: ein im Ziel-Snapshot FEHLENDER Wert (z.B. eine
      // Einstellung, die vor der Änderung noch nie gesetzt war / altes Projekt)
      // soll das Control auf seinen HTML-Default zurücksetzen — sonst bliebe es auf
      // dem geänderten Wert hängen (Textfarbe-Bug). Ausserhalb von Undo: wie bisher
      // überspringen (Wert beibehalten).
      if (window.__rzUndoApplying) {
        let dv;
        if (r.type === "bool") { el.checked = el.defaultChecked; dv = el.checked; }
        else if (el.tagName === "SELECT") {
          const def = Array.from(el.options).find(o => o.defaultSelected) || el.options[0];
          if (def) el.value = def.value;
          dv = el.value;
        } else { el.value = el.defaultValue; dv = el.value; }
        if (r.opts.onLoad) { try { r.opts.onLoad(dv); } catch (_) {} }
      }
      continue;
    }
    if (r.type === "bool") el.checked = !!cur;
    else el.value = String(cur);
    if (r.opts.onLoad) {
      try { r.opts.onLoad(cur); } catch (_) {}
    }
  }
  // v0.9.322 — echter Projekt-/Session-Wechsel → Undo-Stacks leeren (man soll
  // nicht in den Stand eines anderen Projekts „zurück"-undoen). NICHT wenn der
  // Aufruf aus einem laufenden Undo-Apply kommt (Flag von createUndoController).
  if (!window.__rzUndoApplying && window.__rzUndoControllers) {
    for (const k in window.__rzUndoControllers) {
      try { window.__rzUndoControllers[k].reset(); } catch (_) {}
    }
  }
}

/** v0.9.322 — Undo-Helfer: nach dem Wiederherstellen eines Settings-Snapshots
 *  für JEDES geänderte Control der Sektion das native input/change-Event feuern,
 *  damit nicht nur der Wert, sondern auch die SICHTBARE Wirkung (z.B. Linienfarbe
 *  auf die Karte, Linienbreite, Overlay-Vorschau) neu angewendet wird — viele
 *  Module hängen ihre apply-Logik an einen separaten input-Listener, nicht an
 *  bindSetting.onChange. `prevSection` = Settings-Stand VOR dem Restore (zum
 *  Vergleich, damit nur tatsächlich geänderte Controls feuern). */
/** v0.9.322 — Liest/Schreibt den Settings-Block einer Modul-Sektion an der
 *  richtigen Stelle: aktives Projekt wenn vorhanden, sonst globale settings.json.
 *  Vom Undo-Controller genutzt, damit Undo auch ohne aktives Projekt greift. */
function _rzIsProjectSection(section) {
  return (section === "animator" || section === "tourmap" || section === "geotagger" || section === "reiseroute" || section === "webkarte");
}
window.rzReadModuleSettings = function (section) {
  if (_rzIsProjectSection(section) && _activeSession && _activeProject && _activeProject[section]) {
    return _activeProject[section];
  }
  return (_settingsCache && _settingsCache[section]) || {};
};
/* ── 11.09.2026 — Vorschaubild des Projekts aus dem letzten Stand ─────────────
 * Marc: „wenn ich Satelliten einstelle und die Farbe vom Track ändere, dass man
 * die direkt auch sieht in dem Vorschaubild." Die Oberfläche fotografiert die
 * Vorschau des offenen Moduls (Karte mit Track im Animator/Tour-Map, Diagramm
 * im Daten-Animator, Karte in der Web-Karte) und schickt sie verkleinert an
 * projekt_vorschau_speichern. Ausgelöst 4 s nach der letzten Änderung und beim
 * Verlassen des Moduls; Bilder ohne Inhalt (leer/schwarz) werden verworfen. */
let _vorschauTimer = null;
function rzProjektVorschauPlanen() {
  clearTimeout(_vorschauTimer);
  const lauf = () => {
    // 14.09.2026 — nicht mitten in einem Probelauf fotografieren (Bild vom halben Lauf,
    // dazu triggerRepaint + Warten auf render im laufenden Takt): später nochmal.
    try { if (typeof window.__rzVorschauSperre === "function" && window.__rzVorschauSperre()) { _vorschauTimer = setTimeout(lauf, 4000); return; } } catch (_) {}
    rzProjektVorschauAufnehmen("geaendert");
  };
  _vorschauTimer = setTimeout(lauf, 4000);
}
function _vorschauVerkleinern(quelle, w, h) {
  const ZW = 480, ZH = 270;
  const cv = document.createElement("canvas");
  cv.width = ZW; cv.height = ZH;
  const cx = cv.getContext("2d");
  cx.fillStyle = "#101418"; cx.fillRect(0, 0, ZW, ZH);
  const s = Math.max(ZW / w, ZH / h);          // cover
  const dw = w * s, dh = h * s;
  cx.drawImage(quelle, (ZW - dw) / 2, (ZH - dh) / 2, dw, dh);
  // Leer/schwarz? (WebGL ohne preserveDrawingBuffer liefert sonst Nichts)
  const px = cx.getImageData(0, 0, ZW, ZH).data;
  let hell = 0;
  for (let i = 0; i < px.length; i += 4 * 97) { if (px[i] + px[i + 1] + px[i + 2] > 60) hell++; }
  if (hell < 8) return null;
  return cv.toDataURL("image/jpeg", 0.82);
}
function _vorschauVonMap(map) {
  return new Promise((resolve) => {
    let fertig = false;
    const nimm = () => {
      if (fertig) return; fertig = true;
      try { const c = map.getCanvas(); resolve(_vorschauVerkleinern(c, c.width, c.height)); }
      catch (_) { resolve(null); }
    };
    try { map.once("render", nimm); map.triggerRepaint(); } catch (_) { nimm(); }
    setTimeout(nimm, 1500);
  });
}
function _vorschauVonSvg(svg) {
  return new Promise((resolve) => {
    try {
      const r = svg.getBoundingClientRect();
      const w = Math.max(2, Math.round(r.width)), h = Math.max(2, Math.round(r.height));
      const klon = svg.cloneNode(true);
      klon.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      klon.setAttribute("width", String(w)); klon.setAttribute("height", String(h));
      const bg = getComputedStyle(svg.parentElement || svg).backgroundColor;
      const xml = new XMLSerializer().serializeToString(klon);
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
        const cx = cv.getContext("2d");
        cx.fillStyle = (bg && bg !== "rgba(0, 0, 0, 0)") ? bg : "#101418"; cx.fillRect(0, 0, w, h);
        cx.drawImage(img, 0, 0);
        resolve(_vorschauVerkleinern(cv, w, h));
      };
      img.onerror = () => resolve(null);
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
    } catch (_) { resolve(null); }
  });
}
function _vorschauVonLeaflet(host) {
  // Kacheln sind <img> (fremde Herkunft → Canvas „tainted"): erst mit Kacheln
  // versuchen, sonst nur die Track-Ebene (SVG) auf dunklem Grund.
  return new Promise(async (resolve) => {
    try {
      const r = host.getBoundingClientRect();
      const w = Math.max(2, Math.round(r.width)), h = Math.max(2, Math.round(r.height));
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      const cx = cv.getContext("2d");
      cx.fillStyle = "#1b2026"; cx.fillRect(0, 0, w, h);
      let mitKacheln = true;
      host.querySelectorAll(".leaflet-tile-container img.leaflet-tile-loaded, img.leaflet-tile").forEach(im => {
        const b = im.getBoundingClientRect();
        try { cx.drawImage(im, b.left - r.left, b.top - r.top, b.width, b.height); } catch (_) { mitKacheln = false; }
      });
      let ok = null;
      try { ok = _vorschauVerkleinern(cv, w, h); } catch (_) { ok = null; mitKacheln = false; }
      if (!mitKacheln || !ok) {
        // Nur die Vektor-Ebene
        const cv2 = document.createElement("canvas"); cv2.width = w; cv2.height = h;
        const c2 = cv2.getContext("2d"); c2.fillStyle = "#1b2026"; c2.fillRect(0, 0, w, h);
        const svg = host.querySelector(".leaflet-overlay-pane svg");
        if (svg) {
          const d = await _vorschauVonSvg(svg);
          resolve(d); return;
        }
        resolve(null); return;
      }
      resolve(ok);
    } catch (_) { resolve(null); }
  });
}
async function rzProjektVorschauAufnehmen(grund) {
  clearTimeout(_vorschauTimer);
  const proj = _activeProject;
  if (!_activeSession || !proj || !proj.id) return false;
  let data = null, quelle = "";
  try {
    const anim = document.getElementById("anim-panel");
    if (anim && anim.offsetParent && typeof window.__rzAnimMap === "function" && window.__rzAnimMap()) {
      quelle = "karte"; data = await _vorschauVonMap(window.__rzAnimMap());
    } else {
      const svg = document.getElementById("height-svg");
      const wk = document.getElementById("wk-map");
      if (svg && svg.offsetParent) { quelle = "diagramm"; data = await _vorschauVonSvg(svg); }
      else if (wk && wk.offsetParent) { quelle = "webkarte"; data = await _vorschauVonLeaflet(wk); }
    }
  } catch (e) { try { applog("warn", "[vorschau] " + e); } catch (_) {} }
  if (!data) return false;
  try {
    const r = await api().projekt_vorschau_speichern(proj.id, data);
    if (r && r.ok) {
      try { applog("info", "[vorschau] Projektbild gespeichert (" + quelle + ", " + grund + ", " + Math.round(data.length / 1024) + " kB)"); } catch (_) {}
      window.dispatchEvent(new CustomEvent("rz-projekt-vorschau", { detail: { id: proj.id } }));
      return true;
    }
  } catch (_) {}
  return false;
}
window.rzProjektVorschauAufnehmen = rzProjektVorschauAufnehmen;
window.rzProjektVorschauPlanen = rzProjektVorschauPlanen;

/** 11.09.2026 — Modul-Block im Speicher ersetzen OHNE Rückschreiben (die Brücke
 *  hat schon gespeichert; z. B. nach vorlage_anwenden). */
window.rzSetModuleSettingsLocal = function (section, obj) {
  if (_activeSession && _activeProject && obj && typeof obj === "object") {
    _activeProject[section] = JSON.parse(JSON.stringify(obj));
  }
};
window.rzActiveModuleForUndo = function () { return _rzActiveModuleForUndo(); };
/** 07.12.2026 (Klicktest: „1 Fotos geladen.“) — Einzahl für genau ein Foto. */
window.rzFotosGeladenText = function (n) {
  const tt = (k, d) => (typeof t === "function" ? t(k, d) : d);
  return (+n === 1) ? tt("photos.toast_loaded_1", "1 Foto geladen.") : tt("photos.toast_loaded", "%n Fotos geladen.").replace("%n", n);
};

window.rzWriteModuleSettings = function (section, obj) {
  if (_rzIsProjectSection(section) && _activeSession && _activeProject) {
    // 07.12.2026 (Klicktest: Assistent abgebrochen, Zeitleiste wieder 17 s — das Video kam mit den Zeitlupen des
    // Assistenten und 19,5 s) — der Block wird GENAU so gespeichert. Vorher wurde er nur dazugemischt: Schlüssel, die es
    // im zurückgeholten Stand nicht gibt (erste Tempo-Abschnitte, erste Wahl der Wohnmobil-Form …), waren im Fenster
    // weg, standen aber weiter in der Projektdatei. Der Export liest die Datei, und nach dem nächsten Öffnen waren
    // sie wieder da. Entfernt wird nur, was die Oberfläche selbst im Block kannte.
    const alt = (_activeProject[section] && typeof _activeProject[section] === "object") ? _activeProject[section] : {};
    const weg = Object.keys(alt).filter(k => !(k in obj));
    _activeProject[section] = JSON.parse(JSON.stringify(obj));
    saveProjectSettings(section, obj, { exakt: true, weg });
  } else {
    if (_settingsCache) _settingsCache[section] = JSON.parse(JSON.stringify(obj));
    saveSettings({ [section]: obj });
  }
};

function rzReapplySection(section, prevSection) {
  const proj = window.rzReadModuleSettings(section);
  for (const r of _bindRegistry) {
    if (r.section !== section) continue;
    const el = document.getElementById(r.elementId);
    if (!el) continue;
    const before = prevSection ? prevSection[r.key] : undefined;
    const after = proj[r.key];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;  // unverändert → kein Event
    const ev = (el.tagName === "SELECT" || el.type === "checkbox") ? "change" : "input";
    try { el.dispatchEvent(new Event(ev, { bubbles: true })); } catch (_) {}
  }
}

// ── Drag & Drop Lib ─────────────────────────────────────────────────────────

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      // Format: "data:image/jpeg;base64,xxxx"
      const result = reader.result;
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function fileToText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file, "utf-8");
  });
}

/**
 * Sammelt rekursiv alle Files aus einem DragEvent.
 *
 * WICHTIG: `dataTransfer.items` und seine Methoden sind nach dem ersten `await`
 * im Drop-Handler nicht mehr garantiert nutzbar — der Browser invalidiert die
 * Items nach Event-Ende. Wir machen daher **erst einen synchronen Snapshot**
 * aller Items, dann erst die async-Traversierung.
 *
 * Strategien:
 *   1) dataTransfer.items + webkitGetAsEntry (Ordner-Support)
 *   2) dataTransfer.items + getAsFile (kein Ordner-Support)
 *   3) dataTransfer.files (Browser-Fallback)
 *
 * Liefert: [{file: File, relPath: "subdir/foo.jpg"}, ...]
 */
async function collectFilesFromDrop(ev) {
  const dt = ev.dataTransfer;
  if (!dt) return [];

  // ── 1) SOFORT alle Refs synchron snapshot-en. Kein await dazwischen! ──
  const snapshot = [];           // [{entry, file}]
  if (dt.items && dt.items.length) {
    for (const item of dt.items) {
      if (item.kind !== "file") continue;
      let entry = null;
      try {
        entry = (typeof item.webkitGetAsEntry === "function")
                ? item.webkitGetAsEntry() : null;
      } catch (e) { console.warn("webkitGetAsEntry", e); }
      let file = null;
      try {
        file = item.getAsFile ? item.getAsFile() : null;
      } catch (e) { console.warn("getAsFile", e); }
      snapshot.push({ entry, file });
    }
  }
  // Zusätzlich dataTransfer.files (synchron lesbar, manche Plattformen
  // liefern hier mehr als über items).
  const filesSnapshot = dt.files ? Array.from(dt.files) : [];

  // ── 2) Jetzt async traversieren ────────────────────────────────────────
  const out = [];
  const seen = new Set();
  function add(file, relPath) {
    if (!file) return;
    const key = relPath + "::" + (file.size || 0) + "::" + (file.lastModified || 0);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ file, relPath });
  }

  function traverseEntry(entry, prefix = "") {
    if (!entry) return Promise.resolve();
    return new Promise(resolve => {
      if (entry.isFile) {
        entry.file(
          f => { add(f, prefix + entry.name); resolve(); },
          err => { console.warn("entry.file error", err); resolve(); }
        );
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const collected = [];
        const readBatch = () => {
          reader.readEntries(
            async (entries) => {
              if (!entries.length) {
                // alle Kinder eingesammelt → rekursiv abarbeiten
                for (const e of collected) {
                  await traverseEntry(e, prefix + entry.name + "/");
                }
                resolve();
                return;
              }
              collected.push(...entries);
              readBatch();
            },
            err => { console.warn("readEntries error", err); resolve(); }
          );
        };
        readBatch();
      } else {
        resolve();
      }
    });
  }

  // Items in parallel verarbeiten — sequential wäre langsam bei vielen Ordnern
  await Promise.all(snapshot.map(async ({ entry, file }) => {
    if (entry) {
      await traverseEntry(entry);
    } else if (file) {
      add(file, file.name);
    }
  }));

  // Fallback: dataTransfer.files — hilft wenn .items leer war
  for (const f of filesSnapshot) {
    add(f, f.name);
  }

  console.log("[Drop] " + out.length + " Files gesammelt", out.map(c => c.relPath));
  return out;
}

// ── v0.9.153 — Native Drag-&-Drop-Pfade (pywebview pywebviewFullPath) ─────────
//
// WKWebView/WebView2/GTK/Qt geben JS NIE den echten Dateipfad eines Drops
// (Browser-Security). pywebview erfasst ihn aber auf der nativen Seite und legt
// ihn in `webview.dom._dnd_state` ab — wir holen ihn synchron über die Bridge
// `consume_drop_paths()`. Damit kann z.B. der Geotagger die ORIGINALE in-place
// taggen statt Wegwerf-Kopien in `_drops/` anzulegen.
//
// WICHTIG: `consume_drop_paths()` LEERT den Puffer → pro Drop genau 1× rufen!
// Deshalb konsumiert `setupDropZone` zentral einmal pro Drop und hängt das
// Ergebnis als `.nativePath` an jede gesammelte Datei. Eigene Drop-Handler
// (Animator/Tour-Map/GPX-Bar) rufen `consumeNativeDropMap()` selbst genau 1×.

/**
 * Holt EINMAL pro Drop die echten Originalpfade aus pywebview.
 * Liefert ein Mapping basename → vollständiger Pfad ({} bei Fehler/alt-OS).
 */
async function consumeNativeDropMap() {
  try {
    const a = (typeof api === "function") ? api() : null;
    if (a && typeof a.consume_drop_paths === "function") {
      const r = await a.consume_drop_paths();
      if (r && r.ok && r.paths) return r.paths;
    }
  } catch (e) { console.warn("consume_drop_paths fehlgeschlagen:", e); }
  return {};
}

/** Basename aus name/relPath → echter Pfad aus der Map, sonst null. */
function nativePathFromMap(map, nameOrRel) {
  if (!map) return null;
  const base = String(nameOrRel || "").split(/[\\/]/).pop();
  return (base && map[base]) || null;
}

/**
 * Hängt Drag-&-Drop-Handler an ein Element.
 * options: {
 *   target,                         // DOM-Element (oder Selector-String)
 *   accept: ["gpx", "jpg", "jpeg"], // erlaubte Endungen (lowercase, ohne Punkt)
 *   onDrop(droppedFiles, ev),       // async, bekommt [{file, relPath, nativePath}]
 *   highlightClass: "drop-active",
 * }
 * v0.9.153: Jede Datei in `droppedFiles` trägt zusätzlich `nativePath`
 * (echter Originalpfad | null). Ist er gesetzt, kann der Konsument die Datei
 * in-place verwenden statt sie nach `_drops/` zu kopieren.
 */
function setupDropZone(opts) {
  const target = typeof opts.target === "string" ? document.querySelector(opts.target) : opts.target;
  if (!target) return;
  const accept = (opts.accept || []).map(x => x.toLowerCase());
  const highlightClass = opts.highlightClass || "drop-active";
  let depth = 0;

  function matches(name) {
    if (!accept.length) return true;
    const lower = name.toLowerCase();
    return accept.some(ext => lower.endsWith("." + ext));
  }

  function setHighlight(on) {
    target.classList.toggle(highlightClass, on);
  }

  target.addEventListener("dragenter", e => {
    e.preventDefault(); e.stopPropagation();
    depth++;
    setHighlight(true);
  });
  target.addEventListener("dragover", e => {
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
  });
  target.addEventListener("dragleave", e => {
    e.preventDefault(); e.stopPropagation();
    depth = Math.max(0, depth - 1);
    if (depth === 0) setHighlight(false);
  });
  target.addEventListener("drop", async e => {
    e.preventDefault(); e.stopPropagation();
    depth = 0;
    setHighlight(false);

    const collected = await collectFilesFromDrop(e);

    // v0.9.153: echte Originalpfade EINMAL pro Drop holen und an jede Datei
    // hängen (nativePath). consume_drop_paths() leert den Puffer → nur 1× hier.
    const nativeMap = await consumeNativeDropMap();
    for (const c of collected) {
      c.nativePath = nativePathFromMap(nativeMap, c.relPath || (c.file && c.file.name));
    }

    // macOS-Auffang: WKWebView liefert dem JS gelegentlich GAR keine
    // File-Objekte. Die nativen Pfade haben wir trotzdem → daraus
    // synthetische Einträge bauen, damit Routing per Endung weiter klappt.
    if (!collected.length && nativeMap) {
      const seen = new Set();
      for (const k in nativeMap) {
        const p = nativeMap[k];
        if (!p || seen.has(p)) continue;
        seen.add(p);
        collected.push({ file: null, relPath: p.split(/[\\/]/).pop(), nativePath: p });
      }
    }

    if (!collected.length) {
      toast(t("error.drop_empty", "Drop enthielt keine Dateien (WKWebView-Bug?). Versuch File-Picker."), "warn", 6000);
      return;
    }
    const filtered = collected.filter(c => matches(c.relPath));
    if (!filtered.length) {
      const got = collected.slice(0, 4).map(c => c.relPath).join(", ");
      const extra = collected.length > 4
        ? " " + t("error.drop_weitere", "…und {n} weitere").replace("{n}", collected.length - 4) : "";
      toast(t("error.drop_falscher_typ", "Falscher Dateityp. Erwartet: {erwartet}. Gefunden: {gefunden}")
        .replace("{erwartet}", accept.join(", ")).replace("{gefunden}", got + extra), "warn", 7000);
      return;
    }
    try {
      await opts.onDrop(filtered, e);
    } catch (err) {
      console.error(err);
      toast(t("error.drop", "Drop-Fehler") + ": " + (err.message || err), "error");
    }
  });
}

/**
 * Liefert nutzbare Pfade für gedroppte Dateien.
 * v0.9.153: Wo ein echter Originalpfad (`nativePath`) vorliegt, wird DIESER
 * direkt zurückgegeben (kein Copy → In-Place-Bearbeitung möglich). Nur für
 * Dateien OHNE nativen Pfad fällt es auf den base64-Weg nach `_drops/<sid>/`
 * zurück (alt-OS / Sonderfälle).
 */
async function persistDroppedFiles(droppedFiles, kind = "binary", onProgress) {
  // Schnellweg: alle haben echte Pfade → keine Drop-Session, keine Kopie.
  if (droppedFiles.length && droppedFiles.every(d => d.nativePath)) {
    const paths = droppedFiles.map(d => d.nativePath);
    if (onProgress) {
      droppedFiles.forEach((d, i) =>
        onProgress(i + 1, droppedFiles.length,
                   String(d.relPath || "").replace(/.*[\\/]/, "")));
    }
    return paths;
  }
  const ses = await api().drop_session_start();
  if (!ses.ok) throw new Error("Drop-Session fehlgeschlagen");
  const paths = [];
  for (let i = 0; i < droppedFiles.length; i++) {
    const { file, relPath, nativePath } = droppedFiles[i];
    // Slashes in Namen → Unterordner würden Python anlegen müssen. Wir flatten
    // zur Sicherheit und ersetzen / durch _.
    const safeName = String(relPath).replace(/[\\/]/g, "_");
    if (nativePath) {
      paths.push(nativePath);                    // Original in-place
    } else if (kind === "text") {
      const text = await fileToText(file);
      const r = await api().drop_save_text_file(ses.session_id, safeName, text);
      if (!r.ok) throw new Error(r.error || "Save Text fehl");
      paths.push(r.path);
    } else {
      const b64 = await fileToBase64(file);
      const r = await api().drop_save_file(ses.session_id, safeName, b64);
      if (!r.ok) throw new Error(r.error || "Save fehl");
      paths.push(r.path);
    }
    if (onProgress) onProgress(i + 1, droppedFiles.length, safeName);
  }
  return paths;
}

// ── v0.9.67 — Generischer Undo/Redo-Controller ──────────────────────────────
//
// Jedes Modul (Animator, Tour-Map, Geotagger) holt sich seinen eigenen
// Controller mit:
//   ctrl = createUndoController({
//     snapshot: () => ({...state}),
//     apply:    (state) => { /* DOM/Project nachziehen */ },
//     toast:    (msg) => toast(msg, "info", 1000),  // optional
//   });
//
// Mutations-Stellen rufen `ctrl.push("Label", {force?})` BEVOR sie das Projekt
// mutieren. Bei kontinuierlichen Edits (Drag) blockt der 800ms-Throttle alle
// bis auf den ersten Push pro „Edit-Session". Discrete Aktionen (Click, Delete)
// nutzen `{force: true}` und pushen immer.
//
// Globaler Keyboard-Listener weiter unten routet Cmd/Ctrl+Z / Cmd/Ctrl+Shift+Z
// zum aktiven Modul. Modul-Detection via `data-module`-Attribut auf dem
// sichtbaren Panel (Animator/Tour-Map/Geotagger).
//
// Stack-Größe 50 Schritte (= Photoshop-Default, solider Standard für
// Creative-Tools).
window.createUndoController = function(opts) {
  opts = opts || {};
  const MAX = opts.max || 50;
  const THROTTLE_MS = opts.throttleMs ?? 800;
  let undoStack = [];
  let redoStack = [];
  let lastSnapAt = 0;
  let isApplying = false;  // Reentrancy-Guard: während apply() KEINE Pushes
  let gebuendelt = false;
  /** 24.12.2026 — mehrere Änderungen eines Klicks als EIN Schritt: vorher sichern, währenddessen keine weiteren Stände
   *  (dauerte der Umbau länger als die 800-ms-Bremse, entstand ein halber Stand). `fn` läuft synchron. */
  function zusammen(label, fn) {
    if (gebuendelt || isApplying) return fn();
    pushSnap(label, { force: true });
    gebuendelt = true;
    try { return fn(); } finally { gebuendelt = false; lastSnapAt = performance.now(); }
  }
  function pushSnap(label, options) {
    if (isApplying || gebuendelt) return;
    options = options || {};
    const now = performance.now();
    if (!options.force && now - lastSnapAt < THROTTLE_MS) return;
    // v0.9.322 — `options.state` erlaubt es, einen explizit VORHER erfassten Zustand
    // zu pushen (DOM-Snapshot-Controller: Wert ist beim input-Event schon geändert).
    const snap = (options.state !== undefined && options.state !== null)
      ? options.state
      : (opts.snapshot ? opts.snapshot() : null);
    if (snap == null) return;
    const top = undoStack[undoStack.length - 1];
    try {
      if (top && JSON.stringify(top.state) === JSON.stringify(snap)) return;
    } catch (_) { /* zyklische Daten unwahrscheinlich, ignorieren */ }
    undoStack.push({ label: label || "Bearbeitung", state: snap });
    if (undoStack.length > MAX) undoStack.shift();
    redoStack = [];
    lastSnapAt = now;
    // 17.09.2026 — Diagnose ins app.log (Marc-Regel): welcher Schritt liegt oben, wie tief ist der Stapel
    try { if (window.applog) applog("debug", "[undo] push " + (label || "Bearbeitung") + " · Stapel " + undoStack.length + (options.force ? " · erzwungen" : "")); } catch (_) {}
  }
  function _gleicherStand(a, b) {
    try { return JSON.stringify(a) === JSON.stringify(b); } catch (_) { return false; }
  }
  /** Diagnose: welche Schlüssel unterscheiden sich (max. 8), flach auf oberster Ebene. */
  function _unterschiede(a, b) {
    try {
      if (!a || !b || typeof a !== "object" || typeof b !== "object") return "?";
      const ks = new Set([...Object.keys(a), ...Object.keys(b)]); const out = [];
      for (const k of ks) { if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) { out.push(k + ":" + JSON.stringify(b[k]) + "→" + JSON.stringify(a[k])); if (out.length >= 8) break; } }
      return out.length ? out.join(" ") : "keine";
    } catch (_) { return "?"; }
  }
  function _runApply(state) {
    if (!opts.apply) return;
    isApplying = true;
    // v0.9.322 — globaler Flag, damit rebindAllSettings den Undo-Stack NICHT
    // zurücksetzt, während ein Undo/Redo gerade angewendet wird (nur echte
    // Projekt-Wechsel sollen resetten).
    window.__rzUndoApplying = true;
    try { opts.apply(state); }
    finally {
      // Mikrotask-Delay, damit auch async-dispatched input-Events während
      // apply() den Guard noch sehen (input-Events laufen synchron im selben
      // Task, aber Defensive ist günstig).
      setTimeout(() => { isApplying = false; window.__rzUndoApplying = false; }, 0);
    }
  }
  function undo() {
    if (undoStack.length === 0) {
      if (opts.toast) opts.toast(t("undo.nothing_undo", "Nichts zum Rückgängig"));
      return false;
    }
    const current = opts.snapshot ? opts.snapshot() : null;
    // 14.09.2026 (Nachttest, Daten-Animator) — Einträge, die dem JETZIGEN Stand gleichen, überspringen:
    // löst eine Änderung zwei Pushes aus (Vorher + ein Nach-Push durch nachgezogene Felder), lag oben
    // der schon geänderte Stand — das erste ⌘Z tat sichtbar nichts.
    let prev = undoStack.pop();
    while (prev && current != null && undoStack.length && _gleicherStand(prev.state, current)) prev = undoStack.pop();
    if (current != null && _gleicherStand(prev.state, current)) {
      if (opts.toast) opts.toast(t("undo.nothing_undo", "Nichts zum Rückgängig"));
      return false;
    }
    if (current != null) redoStack.push({ label: prev.label, state: current });
    try { if (window.applog) applog("debug", "[undo] ↶ " + prev.label + " · Stapel danach " + undoStack.length + " · Unterschiede: " + _unterschiede(prev.state, current)); } catch (_) {}
    _runApply(prev.state);
    if (opts.toast) opts.toast("↶ " + (prev.label || t("undo.undo", "Rückgängig")));
    // 26.10.2026 — wer zu einem Schritt etwas anzeigt (z. B. „Das hat der Assistent gemacht“), räumt es beim ⌘Z weg
    try { window.dispatchEvent(new CustomEvent("rz-undo", { detail: { richtung: "undo", label: prev.label || "" } })); } catch (_) {}
    return true;
  }
  function redo() {
    if (redoStack.length === 0) {
      if (opts.toast) opts.toast(t("undo.nothing_redo", "Nichts zum Wiederherstellen"));
      return false;
    }
    const current = opts.snapshot ? opts.snapshot() : null;
    let next = redoStack.pop();
    while (next && current != null && redoStack.length && _gleicherStand(next.state, current)) next = redoStack.pop();
    if (current != null) undoStack.push({ label: next.label, state: current });
    _runApply(next.state);
    if (opts.toast) opts.toast("↷ " + (next.label || t("undo.redo", "Wiederherstellen")));
    try { window.dispatchEvent(new CustomEvent("rz-undo", { detail: { richtung: "redo", label: next.label || "" } })); } catch (_) {}
    return true;
  }
  function reset() {
    undoStack = [];
    redoStack = [];
    lastSnapAt = 0;
  }
  /** 11.09.2026 (Vorlagen) — einen neuen Zustand
   *  als EINEN Undo-Schritt anwenden: der Stand davor (`before`, sonst der
   *  jetzige Snapshot) kommt auf den Stapel, dann läuft dasselbe `apply` wie
   *  bei Undo/Redo — so zieht das Modul alle sichtbaren Wirkungen nach. */
  function applyState(state, label, before) {
    if (state == null) return false;
    const vorher = (before !== undefined && before !== null) ? before : (opts.snapshot ? opts.snapshot() : null);
    if (vorher != null) pushSnap(label || "Vorlage", { force: true, state: vorher });
    _runApply(state);
    return true;
  }
  return {
    push: pushSnap, zusammen,
    undo, redo, reset, applyState,
    // 11.10.2026 (Video-Assistent als schwebendes Fenster) — einen Stand anwenden OHNE ⌘Z-Schritt: jede Stufe wirkt
    // sofort, der ganze Lauf wird am Ende EIN Schritt (applyState mit dem Ausgangsstand).
    anwenden: (state) => { if (state != null) _runApply(state); },
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    _stackSize: () => undoStack.length,
  };
};

// v0.9.322 — Universeller DOM-Snapshot-Undo-Controller für Module, die ihre
// Einstellungen NICHT über bindSetting/Settings-Dict führen, sondern direkt in den
// Controls halten (z.B. Geotagger, Höhen-Animator). Snapshot = alle input/select/
// textarea-Werte im Panel; apply = Werte zurücksetzen + native Events feuern, damit
// die modul-eigenen input/change-Listener (Neu-Zeichnen, Neuberechnen) anspringen.
//   opts.after(snap)  — optionaler Callback nach dem Restore (z.B. Redraw erzwingen)
window.__rzPanelUndoSections = window.__rzPanelUndoSections || new Set();
window.rzMakePanelUndoController = function (panelId, opts) {
  opts = opts || {};
  // Sektion als „panel-verwaltet" markieren → der bindSetting-Hook pusht für diese
  // Sektion NICHT zusätzlich (sonst Doppel-Push pre+post → Undo daneben).
  if (opts.section) window.__rzPanelUndoSections.add(opts.section);
  const readControls = () => {
    const root = document.getElementById(panelId);
    if (!root) return null;
    const o = {};
    root.querySelectorAll("input, select, textarea").forEach(el => {
      if (!el.id) return;
      o[el.id] = (el.type === "checkbox" || el.type === "radio") ? !!el.checked : el.value;
    });
    return o;
  };
  // v0.9.359 — optionaler Zusatz-Zustand (JS-State, der NICHT in DOM-Controls liegt,
  // z.B. Geotagger: manuelle Pin-Platzierungen, EXIF-Edits, Adressen, Häkchen …).
  // Rückwärtskompatibel: ohne `extraSnapshot` bleibt der Snapshot das flache
  // Controls-Objekt (Animator/Tour-Map/Inspektor unverändert).
  const _hasExtra = typeof opts.extraSnapshot === "function";
  const fullSnap = () => {
    const c = readControls();
    if (!_hasExtra) return c;
    let x = null;
    try { x = opts.extraSnapshot(); } catch (_) { x = null; }
    return { __rzc: c, __rzx: x };
  };
  const ctrl = window.createUndoController({
    snapshot: fullSnap,
    apply: (snap) => {
      if (!snap) return;
      const ctrlSnap = (_hasExtra && snap && snap.__rzc !== undefined) ? snap.__rzc : snap;
      if (ctrlSnap) Object.keys(ctrlSnap).forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.type === "checkbox" || el.type === "radio") {
          if (el.checked !== ctrlSnap[id]) { el.checked = ctrlSnap[id]; el.dispatchEvent(new Event("change", { bubbles: true })); }
        } else if (el.value !== String(ctrlSnap[id])) {
          el.value = String(ctrlSnap[id]);
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
      if (_hasExtra && snap && snap.__rzx !== undefined && typeof opts.extraApply === "function") {
        try { opts.extraApply(snap.__rzx); } catch (_) {}
      }
      _prev = fullSnap();  // neue Baseline nach Undo/Redo
      if (opts.after) { try { opts.after(snap); } catch (_) {} }
    },
    toast: opts.toast,
    throttleMs: opts.throttleMs,
  });
  /** Beschriftung für den Rückgängig-Balken zu einem Bedienelement.
   *
   *  ⚠️ Zweierlei war hier falsch (v0.9.508, beim Test in spanischer
   *  Oberfläche aufgefallen): der Text war fest deutsch („… geändert"), und er
   *  zeigte die technische Element-Kennung statt eines Namens — im Balken stand
   *  „gt-ignore-gps geändert". Jetzt wird die sichtbare Beschriftung des
   *  Elements gesucht; sie ist ohnehin schon übersetzt.
   */
  function _undoNameFuer(el) {
    const putzen = (x) => String(x || "").replace(/\s+/g, " ").trim().replace(/[:：]$/, "");
    // ⚠️ Beschriftungen enthalten oft einen Hilfe-Knopf („?") und den aktuellen
    // Wert („40°") — beides gehört nicht in den Rückgängig-Balken. Deshalb an
    // einer Kopie arbeiten und diese Teile vorher entfernen.
    const textOhneBeiwerk = (node) => {
      if (!node) return "";
      const klon = node.cloneNode(true);
      // ⚠️ `[class*="help"]` statt einer Liste einzelner Klassen: die
      // Hilfe-Marker heißen je Modul anders (`field-help`, `gt-help`,
      // `ov-help`, `rz-help`, `gpxi-stat-help`) — eine Aufzählung wäre schon
      // beim nächsten Modul unvollständig.
      klon.querySelectorAll('button, [class*="help"], .label-val, input, select, textarea')
          .forEach(x => x.remove());
      return putzen(klon.textContent);
    };
    let name = "";
    if (el) {
      const eigen = el.getAttribute && (el.getAttribute("aria-label") || el.getAttribute("title"));
      const zuId = el.id && document.querySelector(`label[for="${el.id}"]`);
      const umhuellt = el.closest && el.closest("label");
      const feld = el.closest && el.closest(".field");
      name = putzen(eigen)
          || textOhneBeiwerk(zuId)
          || textOhneBeiwerk(umhuellt)
          || textOhneBeiwerk(feld && feld.querySelector(".field-label"));
      // Bei umschließenden Labels klebt oft der Wert mit dran („Neigung 40°").
      if (name.length > 34) name = name.slice(0, 33).trimEnd() + "…";
    }
    if (!name) name = t("undo.wert", "Wert");
    return t("undo.x_geaendert", "{name} geändert").replace("{name}", name);
  }

  // Pre-Change-Erfassung: Beim input/change-Event ist der Wert SCHON geändert.
  // Deshalb erfassen wir den Zustand VOR der Änderung bei pointerdown/focusin/keydown
  // und pushen ihn beim input/change. `_prev` = letzter committeter Stand.
  let _prev = null;
  const _capture = () => { _prev = fullSnap(); };
  const _push = (ev, discrete) => {
    const tgt = ev.target;
    if (!tgt || !tgt.id || tgt.closest("#" + panelId) == null) return;
    const force = discrete || (window.__rzLastUndoEl !== tgt.id);
    ctrl.push(_undoNameFuer(tgt), { force, state: _prev });
    window.__rzLastUndoEl = tgt.id;
    _prev = fullSnap();  // ab jetzt ist DAS der „Vorher"-Stand für die nächste Änderung
  };
  function _wire() {
    const root = document.getElementById(panelId);
    if (!root) return false;
    if (root.dataset.rzPanelUndo === "1") return true;
    root.dataset.rzPanelUndo = "1";
    ["pointerdown", "focusin", "keydown"].forEach(evt =>
      root.addEventListener(evt, _capture, true));  // capture-Phase: VOR der Wertänderung
    root.addEventListener("input", (ev) => {
      // v0.9.394 — Checkbox/Radio feuern input UND change fast gleichzeitig; ein
      // Push auf beiden speichert den NACHHER-Zustand als 2. Eintrag → erstes Undo
      // wäre ein No-Op. Sie committen ausschließlich über 'change'.
      const ty = (ev.target && ev.target.type || "").toLowerCase();
      if (ty === "checkbox" || ty === "radio") return;
      _push(ev, false);
    });
    root.addEventListener("change", (ev) => {
      const ty = (ev.target && ev.target.type || "").toLowerCase();
      const tag = (ev.target && ev.target.tagName || "").toLowerCase();
      _push(ev, tag === "select" || ty === "checkbox" || ty === "radio");
    });
    _prev = fullSnap();  // Baseline
    return true;
  }
  // Panel ist evtl. noch nicht im DOM (Controller wird vor body.innerHTML erstellt) →
  // dann das Verdrahten per rAF nachholen, sobald das Panel da ist.
  if (!_wire()) {
    let _tries = 0;
    const _retry = () => { if (_wire() || ++_tries > 60) return; requestAnimationFrame(_retry); };
    requestAnimationFrame(_retry);
  }
  return ctrl;
};

// Modul-Registry: jedes Modul registriert seinen Controller hier beim Mount.
// Globaler Keyboard-Listener routet Cmd/Ctrl+Z zum aktiven Modul.
window.__rzUndoControllers = window.__rzUndoControllers || {};

function _rzActiveModuleForUndo() {
  // Modul-Panel-IDs in Reihenfolge prüfen — das erste mit offsetParent gewinnt.
  const candidates = [
    ["anim-panel", "animator"],
    ["tmap-panel", "tourmap"],
    ["gt-panel",   "geotagger"],
    ["gpxi-panel", "gpxinspect"],  // v0.9.238 — GPX-Inspektor (Track-Edits undoable)
    ["height-panel", "heightanim"],  // v0.9.322 — Höhen-Animator (Einstellungen undoable)
    ["lib-panel",  "library"],       // 28.08.2026 — Archiv (Sammlungs-Aktionen undoable)
    ["wk-panel",   "webkarte"],      // 14.09.2026 — Web-Karte (Beschriftungen/Tracks/Optionen undoable)
  ];
  for (const [id, key] of candidates) {
    const el = document.getElementById(id);
    if (!el || !el.offsetParent) continue;
    // 14.09.2026 (Nachttest) — Animator, Tour-Map und Reiseroute teilen sich dasselbe Panel
    // (#anim-panel, ein mountAnimator mit drei Modi). Das Panel allein sagt also nicht, WELCHES
    // Modul offen ist: ⌘Z in Tour-Map/Reiseroute landete beim Controller „animator" — der vom
    // letzten Animator-Besuch übrig war und dessen Einstellungen unsichtbar zurückdrehte.
    if (key === "animator") {
      const offen = (typeof activeMod !== "undefined") ? activeMod : null;
      if (offen === "tourmap" || offen === "reiseroute") return offen;
    }
    return key;
  }
  return null;
}

window.addEventListener("keydown", (e) => {
  const meta = e.metaKey || e.ctrlKey;
  if (!meta) return;
  const k = (e.key || "").toLowerCase();
  if (k !== "z" && k !== "y") return;
  const mod = _rzActiveModuleForUndo();
  if (!mod) return;
  const ctrl = window.__rzUndoControllers[mod];
  if (!ctrl) return;
  const wantRedo = (k === "y") || (k === "z" && e.shiftKey);
  e.preventDefault();
  if (wantRedo) ctrl.redo(); else ctrl.undo();
}, true);  // capture-phase damit Slider-Inputs den Shortcut nicht abfangen

// v0.9.112 — Click auf Slider-Wert-Label → editierbares Eingabefeld.
// Marc-Spec: „bei den slidern auch antippen und was reintippen können"
// (z.B. Welt-Drehung 720 für 2 volle Drehungen, auch ausserhalb der
// Slider-Range). Globaler Listener auf `.label-val`-Spans: erstes Click
// → in `<input type=number>` umwandeln; Enter/Blur → Wert speichern,
// auf den dazugehörigen Slider anwenden (gleiches `<label>`-Parent),
// `input`+`change` Events feuern.
//
// Wenn der eingegebene Wert ausserhalb [slider.min, slider.max] liegt:
// der Slider clampt visuell, aber wir speichern den ECHTEN Wert als
// `dataset.userValue` — dispatch ein Custom-Event `slider-label-edit`
// damit Caller mit dem ungeclampten Wert weiterarbeiten kann.
document.addEventListener("click", (e) => {
  const lbl = e.target.closest(".label-val");
  if (!lbl) return;
  if (lbl.querySelector("input")) return;  // schon im Edit-Modus
  // Slider finden — der `<input type=range>` ist Geschwister vom
  // `<label>` (nicht Kind), also via:
  //  (1) ID-Heuristik: label-id "xxx-v" → slider-id "xxx"
  //  (2) Fallback: nächster Range-Input im umgebenden .field/.row-Container
  let slider = null;
  if (lbl.id) {
    const sliderId = lbl.id.replace(/[-_]v$/, "");
    if (sliderId !== lbl.id) slider = document.getElementById(sliderId);
  }
  if (!slider) {
    const wrap = lbl.closest(".field, [data-prop], .row-2, .row-3, fieldset, label")
              || lbl.parentElement?.parentElement
              || lbl.parentElement;
    if (wrap) slider = wrap.querySelector("input[type=range]");
  }
  if (!slider) return;
  e.preventDefault();
  e.stopPropagation();
  // Aktuellen Wert aus Slider lesen. Wenn `dataset.userValue` gesetzt
  // (= ungeclampter Override vom letzten Label-Edit / Restore), den
  // bevorzugen — sonst sieht User beim Re-Edit nicht seinen vorher
  // eingegebenen 1440-Wert, sondern den geclampten 720-Wert.
  let curVal;
  if (slider.dataset.userValue != null && slider.dataset.userValue !== "") {
    curVal = parseFloat(slider.dataset.userValue);
  } else {
    curVal = parseFloat(slider.value);
  }
  if (!Number.isFinite(curVal)) return;
  // Original-Label-Inhalt für Wiederherstellung
  const origText = lbl.textContent;
  // Input-Element bauen
  const input = document.createElement("input");
  input.type = "number";
  input.value = String(curVal);
  // Step vom Slider übernehmen für Inkrement
  if (slider.step) input.step = slider.step;
  input.className = "label-val-edit";
  input.style.cssText = "width: 4.5em; font-size: inherit; font-family: inherit; "
                     + "background: rgba(255,255,255,0.08); border: 1px solid var(--accent); "
                     + "border-radius: 3px; padding: 1px 4px; color: inherit; "
                     + "text-align: right; -moz-appearance: textfield;";
  lbl.textContent = "";
  lbl.appendChild(input);
  input.focus();
  input.select();
  let _committed = false;
  function commit() {
    if (_committed) return;
    _committed = true;
    const v = parseFloat(input.value);
    if (!Number.isFinite(v)) {
      lbl.textContent = origText;
      return;
    }
    // Slider auf den (geclampten) Wert setzen
    const lo = parseFloat(slider.min);
    const hi = parseFloat(slider.max);
    const clamped = Math.max(isNaN(lo) ? -Infinity : lo,
                              Math.min(isNaN(hi) ? Infinity : hi, v));
    slider.value = String(clamped);
    // Echten User-Wert für Caller speichern (= ungeclampt)
    slider.dataset.userValue = String(v);
    // Standard-Events dispatchen damit alle bindSetting/onChange-Hooks greifen
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    // Custom-Event für Caller die wissen wollen ob der Wert ausserhalb der
    // Range lag (z.B. Welt-Drehung 720 = 2 Umdrehungen)
    slider.dispatchEvent(new CustomEvent("slider-label-edit", {
      bubbles: true,
      detail: { value: v, clamped: clamped, wasOutOfRange: v !== clamped },
    }));
  }
  input.addEventListener("blur", commit);
  input.addEventListener("keydown", (ke) => {
    if (ke.key === "Enter") { ke.preventDefault(); commit(); input.blur(); }
    else if (ke.key === "Escape") {
      _committed = true;
      lbl.textContent = origText;
      input.blur();
    }
  });
});

// v0.9.114 — Wenn der User den Slider physisch zieht, dataset.userValue
// löschen damit der slider.value wieder als „Wahrheit" greift. Nur
// echte User-Events (e.isTrusted=true) — synthetische Events vom
// Label-Edit haben isTrusted=false und dürfen userValue nicht killen.
document.addEventListener("input", (e) => {
  const t = e.target;
  if (!t || t.tagName !== "INPUT" || t.type !== "range") return;
  if (!e.isTrusted) return;
  if (t.dataset.userValue != null) delete t.dataset.userValue;
}, true);

// v0.9.87 — Slider-Doppelklick = Reset auf Default-Wert (HTML `value`-Attribut).
// Marc-Spec: einheitliches UX-Pattern für alle Range-Slider in der App.
// dispatch input+change → alle bindSetting/onChange-Listener triggern wie
// bei manuellem Slider-Move.
document.addEventListener("dblclick", (e) => {
  const t = e.target;
  if (!t || t.tagName !== "INPUT" || t.type !== "range") return;
  // defaultValue ist das HTML-`value`-Attribut zum Mount-Zeitpunkt.
  // Falls leer (sollte nicht vorkommen): mid-point aus min/max nehmen.
  let dv = t.defaultValue;
  if (dv == null || dv === "") {
    const lo = parseFloat(t.min);
    const hi = parseFloat(t.max);
    if (!isNaN(lo) && !isNaN(hi)) dv = String((lo + hi) / 2);
    else return;
  }
  if (t.value === dv) return;  // bereits Default → kein Repaint nötig
  t.value = dv;
  // Beide Events feuern, damit:
  //   input  → Live-Updates (Label, Map-Preview)
  //   change → Persistierung über bindSetting
  t.dispatchEvent(new Event("input", { bubbles: true }));
  t.dispatchEvent(new Event("change", { bubbles: true }));
  e.preventDefault();
});

// ── v0.9.229 — Shared Render-Engine-Guard (Windows-Bug-Report eines Nutzers) ──
// Render (Animator / Tour-Map / Höhen-Animator) braucht Playwright-Chromium.
// Seit v0.9.229 ist der Browser MIT-GEBÜNDELT → dieser Fall tritt für normale
// User praktisch nicht mehr auf. Bleibt als Sicherheitsnetz (korruptes/fehlendes
// Bundle, Dev-Build) und behebt den alten Bug, dass NUR der Animator ein
// Download-Modal hatte und Tour-Map/Höhe nur einen verwirrenden Toast zeigten.
// EIN gemeinsamer Code-Pfad → kann nicht mehr divergieren.
//   browsersPath: Anzeige-Pfad (aus dem Render-Ergebnis `browsers_path`)
//   onSuccess:    Callback nach erfolgreichem Install (= Render-Retry des Aufrufers)
function showRenderEngineMissingModal(browsersPath, onSuccess) {
  const escapeHtml = (s) => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  openModal({
    title: t("animator.playwright_missing.title"),
    body: `
      <p style="margin:0 0 10px 0;">${t("animator.playwright_missing.body")}</p>
      <p class="muted" style="margin:0 0 12px 0; font-size:11.5px; line-height:1.5;">
        ${t("animator.playwright_missing.body2")}
      </p>
      <p class="muted" style="margin:0; font-size:11px; font-family:ui-monospace,Menlo,monospace; word-break:break-all;">
        ${escapeHtml(browsersPath || "")}
      </p>
      <div id="md-pwm-progress" hidden style="margin-top:14px;">
        <div class="muted" id="md-pwm-status" style="font-size:12px; margin-bottom:6px;">
          ${t("animator.playwright_missing.installing")}
        </div>
        <div class="progress-bar" style="height:6px; background:var(--bg-3); border-radius:3px; overflow:hidden;">
          <div class="progress-bar-indeterminate" style="width:40%; height:100%; background:var(--accent); animation: rzgps-indet 1.4s ease-in-out infinite;"></div>
        </div>
      </div>
      <style>
        @keyframes rzgps-indet {
          0%   { transform: translateX(-100%); }
          50%  { transform: translateX(150%); }
          100% { transform: translateX(250%); }
        }
      </style>
    `,
    footer: `
      <button class="btn" id="md-pwm-cancel">${t("common.cancel")}</button>
      <button class="btn btn-primary" id="md-pwm-install">${t("animator.playwright_missing.btn.install")}</button>
    `,
  });
  document.getElementById("md-pwm-cancel").onclick = () => openModal({}).close();
  document.getElementById("md-pwm-install").onclick = async () => {
    const btn = document.getElementById("md-pwm-install");
    const cancel = document.getElementById("md-pwm-cancel");
    const prog = document.getElementById("md-pwm-progress");
    btn.disabled = true; cancel.disabled = true;
    btn.textContent = t("animator.playwright_missing.installing");
    prog.hidden = false;
    // 30.11.2026 — scheitert der Aufruf selbst, blieben beide Knöpfe gesperrt (Dialog ohne Ausweg): wie ein Fehler behandeln
    const r = await rzWarten("playwright_install_chromium", () => api().playwright_install_chromium()).catch((e) => ({ ok: false, error: String(e) })) || { ok: false };
    if (r.ok) {
      toast(t("animator.playwright_missing.success"), "success", 4000);
      openModal({}).close();
      if (typeof onSuccess === "function") onSuccess();
    } else {
      btn.disabled = false; cancel.disabled = false;
      btn.textContent = t("animator.playwright_missing.btn.install");
      prog.hidden = true;
      toast(t("animator.playwright_missing.failed") + ": " + (r.error || ""), "error", 8000);
    }
  };
}

// 09.09.2026 — Der ältere Helfer `rzHelpTooltip` (.rz-tip, seit v0.9.4xx für
// [data-help]) ist entfernt: Er zeigte neben dem neuen Tooltip den title und,
// nachdem der title weg war, den Hilfe-SCHLÜSSEL („tours"; Marc, Screenshot
// 20:12). Tastatur-Fokus, Scrollen und Größenänderung übernimmt der neue Helfer
// (.rz-hilfe-tip, oben).

// ── v0.9.522 — Warte-Zustand sichtbar machen (alle Module) ─────────────────
// Marc-Regel vom 21.08.2026: JEDER Klick, hinter dem mehr als ein
// Wimpernschlag Arbeit stecken kann, sperrt seinen Knopf und sagt, was
// gerade passiert. Entstanden beim 20.000-Fotos-Test: Ordner-Scan und
// Schreib-Prüfung liefen bis zu einer Minute ohne Feedback, die Knöpfe
// blieben aktiv, und wiederholtes Klicken erzeugte Doppel-Flows.
//
//   const frei = knopfBeschaeftigt("mein-knopf", "modul.busy.x", "Rechne …");
//   if (!frei) return;              // läuft schon
//   await malPause();               // gesperrten Zustand malen lassen
//   try { … } finally { frei(); }
function knopfBeschaeftigt(id, textKey, textFallback) {
  const b = document.getElementById(id);
  if (!b || b.disabled) return null;
  const alt = b.innerHTML;
  b.disabled = true;
  b.innerHTML = "⏳ " + (typeof t === "function" ? t(textKey, textFallback) : textFallback);
  return () => { try { b.disabled = false; b.innerHTML = alt; } catch (_) {} };
}

/** Kurz ans DOM abgeben, damit der gesperrte Knopf auch GEMALT wird, bevor
 *  schwere Arbeit den Thread blockiert. */
function malPause() { return new Promise(r => setTimeout(r, 30)); }

// ── Höhenmeter — EINE Rechnung für die ganze App ─────────────────────────────
// 02.09.2026, Audit-Befund: Archiv, Inspektor und Höhen-Animator zeigten für
// dieselbe Tour drei verschiedene Zahlen. Das Archiv rechnete (richtig)
// geglättet mit 3-m-Schwelle je Etappe, der Inspektor summierte JEDEN
// positiven Höhenunterschied — bei GPS-Rauschen von ±5–10 m pro Punkt kommt
// dabei ein Vielfaches heraus. Wer beide Fenster offen hatte, musste die App
// für kaputt halten; welche Zahl stimmt, war nicht erkennbar.
//
// Diese Funktion ist die JS-Fassung von `core/gpx._compute_ascent_descent`
// samt Etappen-Trennung aus `parse_gpx`. Sie ist die einzige Stelle, an der
// die Oberfläche Höhenmeter rechnet. **Wer sie ändert, ändert core/gpx.py
// mit** — sonst laufen die Zahlen wieder auseinander.
function hoehenmeterAusReihe(eles, fenster, schwelle) {
  const win = Math.max(1, fenster == null ? 5 : fenster);
  const th = schwelle == null ? 3.0 : schwelle;
  if (!eles || eles.length < 2) return { asc: 0, desc: 0 };
  // Punkte OHNE Höhe bekommen den letzten gültigen Wert (wie Python) — sie
  // fallen nicht heraus, sonst verschiebt sich die Glättung.
  let letzte = null;
  const rein = eles.map(e => {
    if (e != null && isFinite(e)) letzte = +e;
    return letzte == null ? 0 : letzte;
  });
  if (rein.every(v => v === 0)) return { asc: 0, desc: 0 };
  const halb = win >> 1;
  const glatt = (win > 1 && rein.length >= win) ? rein.map((_, i) => {
    const lo = Math.max(0, i - halb), hi = Math.min(rein.length, i + halb + 1);
    let s = 0;
    for (let k = lo; k < hi; k++) s += rein[k];
    return s / (hi - lo);
  }) : rein.slice();
  let asc = 0, desc = 0, ref = glatt[0];
  for (let i = 1; i < glatt.length; i++) {
    const dz = glatt[i] - ref;
    if (dz >= th) { asc += dz; ref = glatt[i]; }
    else if (dz <= -th) { desc += -dz; ref = glatt[i]; }
  }
  return { asc, desc };
}

/** Höhenmeter einer Punktliste [{ele, seg}] — je Etappe getrennt, weil der
 *  Höhenunterschied zwischen dem Ende einer Etappe und dem Start der nächsten
 *  (anderes Tal!) kein Anstieg ist. Genau wie `core/gpx.parse_gpx`. */
function hoehenmeter(points) {
  let asc = 0, desc = 0, start = 0;
  const n = (points || []).length;
  for (let i = 1; i <= n; i++) {
    const grenze = (i === n) || ((points[i].seg || 0) !== (points[start].seg || 0));
    if (!grenze) continue;
    const r = hoehenmeterAusReihe(points.slice(start, i).map(p => p.ele));
    asc += r.asc; desc += r.desc;
    start = i;
  }
  return { asc, desc };
}

// ── Fahrtrichtung des Laufpunkt-Pfeils ──────────────────────────────────────
// 02.09.2026 (Marc: „wenn der laufpunkt ein pfeil ist, muss der geglättet
// werden, sonst springt der wie wild hin und her"): Die Richtung kam aus EINEM
// Wegstück. Bei sekündlicher Aufzeichnung sind das 1–3 m — genau die
// Größenordnung, in der GPS rauscht. Der Pfeil zeigte also halb ins Rauschen.
//
// Jetzt: Richtung aus einer Strecke von mindestens `basisM` UND mindestens
// `minPunkte` Punkten, gerechnet als Schwerpunkt der vorderen gegen den der
// hinteren Hälfte (Endpunkt gegen Endpunkt würde das volle Rauschen der beiden
// äußersten Punkte tragen). Ohne Gedächtnis über Bilder hinweg — dasselbe Bild
// sieht in Vorschau und Render gleich aus.
//
// ⚠️ Die Render-Seite hat eine eigene Kopie (`__rzKurs` in core/animator.py),
// weil die erzeugte Seite util.js nicht lädt. Bei Änderungen BEIDE pflegen.
function kursPeilung(a, b) {
  const rad = Math.PI / 180;
  const dLon = (b[0] - a[0]) * rad;
  const y = Math.sin(dLon) * Math.cos(b[1] * rad);
  const x = Math.cos(a[1] * rad) * Math.sin(b[1] * rad)
          - Math.sin(a[1] * rad) * Math.cos(b[1] * rad) * Math.cos(dLon);
  return (Math.atan2(y, x) / rad + 360) % 360;
}
function kursMeter(a, b) {
  const rad = Math.PI / 180, R = 6371000;
  return Math.hypot((b[1] - a[1]) * rad,
                    (b[0] - a[0]) * rad * Math.cos((a[1] + b[1]) / 2 * rad)) * R;
}
/** 29.09.2026 (Marc: „reduziere den track, damit der pfeil ruhig bleibt") — Spur glätten.
 *  Gauß über die Streckenlänge (σ = m / 2), Fenster je Punkt SYMMETRISCH auf den kürzeren
 *  Abstand zu Start/Ende gekürzt: Anfang und Ende bleiben exakt, die Spur schrumpft nicht.
 *  Punktzahl und Reihenfolge bleiben — alle Reihen, die am Punkt-Index hängen (Höhen,
 *  Zeiten, Anker), stimmen weiter. Zusätzliche Werte je Punkt ([lon, lat, …]) bleiben.
 *  Spiegel: core/animator.py spur_glaetten (Wächter tests/test_schnellvideo.py). */
function rzSpurGlaetten(coords, meter) {
  const n = coords ? coords.length : 0, m = +meter || 0;
  if (n < 3 || !(m > 0)) return coords;
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + kursMeter(coords[i - 1], coords[i]));
  const sig = m / 2, ges = cum[n - 1], out = new Array(n);
  let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) {
    const r = Math.min(3 * sig, cum[i], ges - cum[i]);
    if (r <= 0) { out[i] = coords[i].slice(); continue; }
    while (cum[lo] < cum[i] - r) lo++;
    if (hi < i) hi = i;
    while (hi + 1 < n && cum[hi + 1] <= cum[i] + r) hi++;
    let sx = 0, sy = 0, sw = 0;
    // 18.10.2026 (Punktdichte) — die Vorschau hat jetzt alle Punkte (bis 50 000): bei 4 km Glättung lagen ~7000 Punkte
    // im Fenster, die Kamerabahn eines 127 000-Punkte-Tracks brauchte 3,2 s (4× gedrosselt 13 s). Ab 400 Punkten im
    // Fenster jeden k-ten nehmen — darunter (alle bisherigen Fälle mit 800 Punkten) rechnet es genau wie vorher.
    const st = Math.max(1, Math.floor((hi - lo + 1) / 400));
    for (let k = lo; k <= hi; k += st) {
      const d = (cum[k] - cum[i]) / sig, w = Math.exp(-0.5 * d * d);
      sx += coords[k][0] * w; sy += coords[k][1] * w; sw += w;
    }
    const p = coords[i].slice(); p[0] = sx / sw; p[1] = sy / sw; out[i] = p;
  }
  return out;
}
window.rzSpurGlaetten = rzSpurGlaetten;
/** 26.10.2026 (Abgleich mit Blender, Projekt „Mammut“: die Kamera änderte ihr Tempo nur jedes zweite Bild) — die ruhige
 *  Kamera hat 15 Stützstellen je Sekunde; gerade verbunden lief sie bei 30 fps je zwei Bilder gleich schnell, dann kam ein
 *  Tempo-Sprung (230 von 1198 Bildern > 2 m/Bild). Jetzt eine weiche Kurve durch dieselben Stützstellen: monoton kubisch
 *  (Fritsch-Carlson / PCHIP) je Wert — die Bahn trifft jede Stützstelle exakt, schießt nicht über (kein Zurückrollen an
 *  Halten), das Tempo ändert sich in jedem Bild ein wenig.
 *  `pts[k].t` = Zeit, `wert(p)` = Zahl (oder null → für diese Seite gerade). Liefert den Wert bei u (0…1) zwischen i und i+1.
 *  ⚠️ Spiegel: core/animator.py `__rzPchip` (die Render-Seite lädt util.js nicht). Bei Änderungen BEIDE pflegen. */
function rzPchip(pts, i, u, wert) {
  const A = pts[i], B = pts[i + 1];
  const yA = wert(A), yB = wert(B);
  if (yA == null || yB == null) return null;
  const h = (B.t - A.t) || 1e-6, d = (yB - yA) / h;
  const steig = (P, yP, Q, yQ, R, yR) => {   // Steigung am mittleren Knoten Q
    const h0 = Q.t - P.t, h1 = R.t - Q.t;
    if (!(h0 > 0) || !(h1 > 0)) return d;
    const d0 = (yQ - yP) / h0, d1 = (yR - yQ) / h1;
    if (d0 * d1 <= 0) return 0;
    return 3 * (h0 + h1) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
  };
  const P = pts[i - 1], N = pts[i + 2];
  const yP = P ? wert(P) : null, yN = N ? wert(N) : null;
  const mA = yP != null ? steig(P, yP, A, yA, B, yB) : d;
  const mB = yN != null ? steig(A, yA, B, yB, N, yN) : d;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * yA + (u3 - 2 * u2 + u) * h * mA + (-2 * u3 + 3 * u2) * yB + (u3 - u2) * h * mB;
}
window.rzPchip = rzPchip;
// 05.11.2026 — Drehung (Mapbox-Quaternion) weich zwischen den Stützstellen: gerade (nlerp) verbunden änderte die
// Kamera bei 30 fps ihre Drehgeschwindigkeit nur jedes zweite Bild (15 Stützstellen/s) — gleiches Hüpfen wie beim
// Tempo (26.10.2026). Je Anteil rzPchip, die Nachbarn vorher auf dieselbe Seite wie A geklappt (q und −q sind dieselbe
// Drehung), danach normiert. Fehlt eine Drehung, gerade wie bisher.
function rzQuatWeich(pts, i, u, pchip) {
  const A = pts[i] && pts[i].ori, B = pts[i + 1] && pts[i + 1].ori;
  if (!A || !B) return null;
  const seite = (q) => (q && (q[0]*A[0] + q[1]*A[1] + q[2]*A[2] + q[3]*A[3]) < 0) ? [-q[0], -q[1], -q[2], -q[3]] : q;
  const lo = Math.max(0, i - 1), hi = Math.min(pts.length - 1, i + 2), teil = [];
  for (let k = lo; k <= hi; k++) teil.push({ t: pts[k].t, q: seite(pts[k].ori) });
  const j = i - lo, r = [0, 1, 2, 3].map((c) => (pchip || rzPchip)(teil, j, u, (p) => (p.q ? p.q[c] : null)));
  if (r.some((v) => v == null || !isFinite(v))) {
    const b = seite(B), g = [0, 1, 2, 3].map((c) => A[c] + (b[c] - A[c]) * u), n = Math.hypot(...g) || 1;
    return g.map((v) => v / n);
  }
  const n = Math.hypot(r[0], r[1], r[2], r[3]) || 1;
  return [r[0] / n, r[1] / n, r[2] / n, r[3] / n];
}
window.rzQuatWeich = rzQuatWeich;
/** Regler 0–10 → (Basislänge in Metern, Mindestzahl Punkte). */
function kursGlaettung(stufe) {
  const v = Math.max(0, Math.min(10, +stufe || 0));
  const basis = 10 + v * 10;                   // 0 → 10 m, 5 → 60 m, 10 → 110 m
  return { basisM: basis, minPunkte: Math.max(2, Math.round(basis / 3)) };
}
function kursAusSpur(coords, i, basisM, minPunkte) {
  const n = coords ? coords.length : 0;
  if (n < 2) return 0;
  const BAS = basisM == null ? 60 : basisM;
  const MINP = minPunkte == null ? 20 : minPunkte;
  const mitte = Math.max(0, Math.min(n - 1, i));
  let a = mitte, b = mitte, weg = 0;
  const offen = () => (weg < BAS || (b - a + 1) < MINP);
  while (offen() && (a > 0 || b < n - 1)) {
    if (a > 0) { weg += kursMeter(coords[a - 1], coords[a]); a--; }
    if (offen() && b < n - 1) { weg += kursMeter(coords[b], coords[b + 1]); b++; }
  }
  if (a === b) return 0;
  if (kursMeter(coords[a], coords[b]) < 1 && n > 2) {
    a = Math.max(0, mitte - 25); b = Math.min(n - 1, mitte + 25);
    if (a === b) return 0;
  }
  const m = (a + b) >> 1;
  let x1 = 0, y1 = 0, c1 = 0, x2 = 0, y2 = 0, c2 = 0;
  for (let k = a; k <= m; k++) { x1 += coords[k][0]; y1 += coords[k][1]; c1++; }
  for (let k = m; k <= b; k++) { x2 += coords[k][0]; y2 += coords[k][1]; c2++; }
  if (!c1 || !c2) return kursPeilung(coords[a], coords[b]);
  return kursPeilung([x1 / c1, y1 / c1], [x2 / c2, y2 / c2]);
}

/** 29.09.2026 (Marc: „der Pfeil springt") — Pfeilrichtung glatt entlang der Strecke.
 *  kursAusSpur je Punkt, abgewickelt, dann Gauß über die Streckenlänge (σ = basisM): an einer
 *  Spitzkehre dreht der Pfeil über ein Stück Weg, statt in einem Bild umzuklappen. Abgefragt wird
 *  am GEBROCHENEN Index (zwischen zwei Punkten interpoliert), nicht mehr gestuft je Punkt.
 *  Ohne Gedächtnis über Bilder hinweg (nur vom Ort abhängig). Zwischenspeicher je coords-Liste.
 *  σ = sigM (Standard basisM; das Schnell-Video setzt marker_dot_glatt_m je nach Tempo).
 *  Spiegel: __rzKurs in core/animator.py (klassischer Render, KURS_SIGMA_M). */
const _kursReihenCache = new WeakMap();
function kursReihe(coords, basisM, minPunkte, sigM, vektor) {
  const n = coords ? coords.length : 0;
  if (n < 2) return null;
  const sig = Math.max(1, +sigM || basisM), key = basisM + "|" + minPunkte + "|" + sig + (vektor ? "|v" : "");
  let c = _kursReihenCache.get(coords);
  if (c && c[key]) return c[key];
  const u = new Float64Array(n), cum = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h = kursAusSpur(coords, i, basisM, minPunkte);
    if (i === 0) { u[0] = h; continue; }
    let d = (h - u[i - 1]) % 360; if (d > 180) d -= 360; if (d < -180) d += 360;
    u[i] = u[i - 1] + d;
    cum[i] = cum[i - 1] + kursMeter(coords[i - 1], coords[i]);
  }
  const out = new Float64Array(n);
  let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) {
    while (cum[lo] < cum[i] - 3 * sig) lo++;
    if (hi < i) hi = i;
    while (hi + 1 < n && cum[hi + 1] <= cum[i] + 3 * sig) hi++;
    let sw = 0, sx = 0, sy = 0;
    const st = Math.max(1, Math.floor((hi - lo + 1) / 400));   // 18.10.2026 — wie rzSpurGlaetten: große Fenster ausdünnen
    if (vektor) {
      // 01.11.2026 (Marc: „die Autobahnauffahrten … bei Folgen jedes Mal eine Achterbahn“) — Richtungen als PFEILE mitteln,
      // gewichtet nach Strecke: In einer Schleife heben sie sich auf, die Kamera folgt der Gesamtrichtung (Kleeblatt:
      // 90° statt 270° Drehung). Der Winkel-Mittelwert behielt jede Schleife als volle Drehung. Fast null (ein Kreis,
      // der genau zurückführt): die vorige Richtung halten.
      for (let k = lo; k <= hi; k += st) {
        const d = (cum[k] - cum[i]) / sig, w = Math.exp(-0.5 * d * d) * Math.max(0.5, (cum[Math.min(n - 1, k + 1)] - cum[Math.max(0, k - 1)]) / 2);
        sx += Math.cos(u[k] * Math.PI / 180) * w; sy += Math.sin(u[k] * Math.PI / 180) * w; sw += w;
      }
      let h = Math.hypot(sx, sy) > 0.15 * sw ? Math.atan2(sy, sx) * 180 / Math.PI : (i ? out[i - 1] : u[0]);
      if (i) { let d = (h - out[i - 1]) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; h = out[i - 1] + d; }
      out[i] = h;
      continue;
    }
    for (let k = lo; k <= hi; k += st) { const d = (cum[k] - cum[i]) / sig, w = Math.exp(-0.5 * d * d); sx += u[k] * w; sw += w; }
    out[i] = sx / sw;
  }
  if (!c) { c = {}; _kursReihenCache.set(coords, c); }
  c[key] = out;
  return out;
}
function kursGlattAn(coords, f, basisM, minPunkte, sigM, vektor) {
  const r = kursReihe(coords, basisM, minPunkte, sigM, vektor);
  if (!r) return 0;
  const n = r.length, x = Math.max(0, Math.min(n - 1, +f || 0)), i = Math.min(n - 2, Math.floor(x));
  const v = n < 2 ? r[0] : r[i] + (r[i + 1] - r[i]) * (x - i);
  return ((v % 360) + 360) % 360;
}
window.kursGlattAn = kursGlattAn;

/** 30.09.2026 (Marc: „die Pfeilrichtung läuft nicht genau mit der Strecke, wirkt aufgesetzt") — Richtung aus dem
 *  RÜCKBLICK: vom Punkt `meter` zurück (entlang der Strecke) zur aktuellen Position am gebrochenen Index `f`.
 *  Genau die Richtung, aus der die gezeichnete Linie an der Spitze kommt — der Pfeil kann nie neben der Linie
 *  stehen. Streckenlängen je coords-Liste zwischengespeichert. Am Anfang (weniger als `meter` gelaufen) vorwärts. */
const _kursCumCache = new WeakMap();
function kursRueckblickAn(coords, f, meter) {
  const n = coords ? coords.length : 0;
  if (n < 2) return 0;
  let cum = _kursCumCache.get(coords);
  if (!cum) { cum = new Float64Array(n); for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + kursMeter(coords[i - 1], coords[i]); _kursCumCache.set(coords, cum); }
  const x = Math.max(0, Math.min(n - 1, +f || 0)), i0 = Math.min(n - 2, Math.floor(x)), t = x - i0;
  const posAn = (d) => {   // Koordinate bei Streckenlänge d
    let lo = 0, hi = n - 1;
    d = Math.max(0, Math.min(cum[n - 1], d));
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= d) lo = mid; else hi = mid; }
    const span = cum[hi] - cum[lo], u = span > 0 ? (d - cum[lo]) / span : 0;
    return [coords[lo][0] + (coords[hi][0] - coords[lo][0]) * u, coords[lo][1] + (coords[hi][1] - coords[lo][1]) * u];
  };
  const dHier = cum[i0] + (cum[i0 + 1] - cum[i0]) * t, m = Math.max(5, +meter || 50);
  const a = dHier >= m ? posAn(dHier - m) : posAn(0), b = dHier >= m ? posAn(dHier) : posAn(Math.min(cum[n - 1], m));
  return kursPeilung(a, b);
}
window.kursRueckblickAn = kursRueckblickAn;

// 04.09.2026 — Nordpfeil (Spiegel von core/northarrow.py, Wächter tests/test_north_scale.py)
window.RZ_NORTH_SVG = "<svg viewBox=\"0 0 64 64\" xmlns=\"http://www.w3.org/2000/svg\"><circle cx=\"32\" cy=\"32\" r=\"30\" class=\"rz-north-bg\" fill=\"rgba(0,0,0,0.55)\"/><text x=\"32\" y=\"15\" text-anchor=\"middle\" font-size=\"11\" font-weight=\"800\" fill=\"#ffffff\" font-family=\"sans-serif\">N</text><polygon points=\"32,17 40,42 32,37 24,42\" fill=\"#e8452c\"/><polygon points=\"32,58 24,42 32,37 40,42\" fill=\"#ffffff\" fill-opacity=\"0.85\"/></svg>";

// 04.09.2026 (Marc: „Track und Trackpunkt hängen dem Scrubber hinterher, laufen
// nach Stopp weiter bis sie die Position erreichen"): MapLibre schickt JEDES
// setData einzeln an den Worker (JSON.stringify der ganzen Linie, Warteschlange,
// kein Zusammenfassen). Bei langen Tracks dauert ein Durchlauf länger als ein
// Frame → die Schlange wächst, die Karte holt sie nach dem Stopp ab. Dieser
// Wrapper hält pro Quelle höchstens EINEN Auftrag in der Luft und merkt sich nur
// den jüngsten Stand; der geht raus, sobald der Worker frei ist.
// 31.10.2026 — jede gesendete Linienspitze mit ihrer Stelle (`__rzBis`) merken: der Animator erkennt daran,
// welche Fassung eine Kachel gerade zeigt, ohne die Spitze auf der Strecke suchen zu müssen (Hin-und-zurück-Wege).
// Geht die Stelle zurück (Scrubben), beginnt eine neue Reihe.
function _rzGesendetMerken(src, d) {
  src.__rzGesendet = d;
  try {
    if (!d || typeof d.__rzBis !== "number") { src.__rzSpitzen = null; return; }
    const g = d.geometry || {};
    const c = g.type === "LineString" ? g.coordinates : g.type === "MultiLineString" ? g.coordinates[g.coordinates.length - 1] : null;
    const tip = c && c.length ? c[c.length - 1] : null;
    let L = src.__rzSpitzen;
    if (!L || (L.length && d.__rzBis < L[L.length - 1].bis - 1e-6)) { L = src.__rzSpitzen = []; src.__rzSpitzenAb = d.__rzBis; }
    const z = L.length ? L[L.length - 1] : null;
    if (tip && !(z && z.bis === d.__rzBis && z.x === tip[0] && z.y === tip[1])) { L.push({ bis: d.__rzBis, x: tip[0], y: tip[1] }); if (L.length > 240) L.splice(0, L.length - 240); }
  } catch (_) {}
}
window.rzGesendetMerken = _rzGesendetMerken;   // Animator: auch direkte setData-Aufrufe der Linie (Neuaufbau, Stilwechsel)
// 31.10.2026 — Quellen mit `__rzGanzWarten` (Animator-Linie) bekommen die nächste Fassung erst, wenn die vorige
// GEZEICHNET ist (alle Kacheln fertig), nicht schon, wenn der Worker die Daten hat. Vorher baute jede Fassung alle Kacheln
// neu, bevor die vorige fertig war: unter Last waren sie dauernd im Umbau, neue Kacheln (Kamera fährt weiter) kamen nie
// an — die Linie verschwand stellenweise ganz (Klicktest unter Volllast: in 9 von 10 Proben keine Linienkachel geladen).
// Höchstens 250 ms warten (eine hängende Kachel darf die Linie nicht anhalten); im Video wartet jedes Bild ohnehin.
const _rzQuelleFrei = (map, src) => {
  if (src._pendingLoads > 0) return false;
  if (!src.__rzGanzWarten || window.__rzRenderMode || window.__rzStepMode) return true;
  try { if (map.isSourceLoaded(src.id)) return true; } catch (_) { return true; }
  return performance.now() - (src.__rzGesendetT || 0) > 250;
};
window.rzSetDataLatest = function (map, src, data) {
  if (!src) return;
  if (typeof src._pendingLoads !== "number") { src.setData(data); return; }   // Mapbox: kein Zähler → direkt
  if (!_rzQuelleFrei(map, src)) {
    src.__rzPending = data;
    if (!src.__rzFlushHooked) {
      src.__rzFlushHooked = true;
      const flush = () => {
        if (src.__rzPending && _rzQuelleFrei(map, src)) { const d = src.__rzPending; src.__rzPending = null; try { _rzGesendetMerken(src, d); src.__rzGesendetT = performance.now(); src.setData(d); } catch (_) {} }
      };
      try { map.on("sourcedata", (e) => { if (e && e.sourceId === src.id) flush(); }); } catch (_) {}
      try { map.on("error", (e) => { if (e && e.sourceId === src.id) flush(); }); } catch (_) {}
      const tick = () => { flush(); if (src.__rzPending) requestAnimationFrame(tick); else src.__rzTick = false; };
      src.__rzTickStart = () => { if (!src.__rzTick) { src.__rzTick = true; requestAnimationFrame(tick); } };
    }
    if (src.__rzTickStart) src.__rzTickStart();
    return;
  }
  _rzGesendetMerken(src, data);   // 25.10.2026 — zuletzt an MapLibre gegeben (Animator: Laufpunkt am gezeichneten Linienende)
  src.__rzGesendetT = performance.now();
  src.setData(data);
};

/** 04.09.2026 — Beschriftungen (Symbol-Ebenen) der Vorschau im Render-Maßstab.
 *  Der Render malt Text in CSS-Pixeln auf einem 1920 px breiten Viewport; die
 *  Vorschau ist ~800 px breit und zeigt denselben Ausschnitt (Zoom-Korrektur).
 *  Ohne Skalierung wirken Ortsnamen in der Vorschau 2–3× so groß wie im
 *  Video. k = Vorschau-Breite / Render-CSS-Breite (wie --rz-prev-k für die
 *  Quellen-Nennung). Originalwerte werden je Stil gemerkt (style.load setzt
 *  den Speicher zurück), damit ein neues k nicht auf ein altes k aufsetzt. */
function rzScaleMapLabels(map, k) {
  if (!map || !map.getStyle) return;
  if (k == null) k = map.__rzLabelK;
  if (k == null) {
    try { const vp = map.getContainer().closest("#anim-viewport"); const v = vp && parseFloat(vp.style.getPropertyValue("--rz-prev-k")); if (v && isFinite(v)) k = v; } catch (_) {}
  }
  if (!(k > 0) || !isFinite(k)) return;
  map.__rzLabelK = k;
  // 07.09.2026 (Render-Tempo, Marc: „lässt er sich beschleunigen?"): Symbol-Ebenen blenden
  // 300 ms weich über (MapLibre `fadeDuration`); der Render wartet je Bild auf `idle`, und
  // das kommt erst nach der Überblendung — gemessen ~300 ms von ~500 ms Wartezeit je Bild
  // (Schorfheide 1080p). Im Render-Modus ohne Überblendung: Beschriftungen erscheinen sofort,
  // wie die Rasterkacheln (raster-fade-duration 0 unten). Live-Vorschau unverändert.
  // Dazu die Paint-Übergänge (Stil-`transition`, Standard 300 ms): jeder Bildschritt setzt
  // Paint-Eigenschaften (Fortschritt/Verlauf, Laufpunkt), und solange ein Übergang läuft,
  // ist `map.loaded()` falsch — `idle` kam erst nach ~300 ms (gemessen: 1,8 Kacheln je Bild,
  // Überblendung schon 0, Wartezeit blieb 500 ms). Im Render-Modus Übergänge sofort.
  const _keep = window.__rzKeep || {};   // Diagnose-Schalter (core/szene.py, RZ_KEEP)
  if (window.__rzRenderMode) {
    if (!_keep.fade) { try { map._fadeDuration = 0; } catch (_) {} }
    if (!_keep.trans) {
      // Übergangsdauer aus dem Render-Modus (core/szene.py, RZ_TRANS_MS): 0 = sofort
      const _tms = (window.__rzRenderMode && window.__rzRenderMode.transMs != null) ? +window.__rzRenderMode.transMs : 0;
      try { if (map.style && map.style.stylesheet) map.style.stylesheet.transition = { duration: _tms, delay: 0 }; } catch (_) {}
    }
  }
  // 05.09.2026 (Audit): Die Vorschau läuft um c = log2(1/k) Zoomstufen TIEFER als
  // das Video (kleinere Fläche, gleicher Ausschnitt). Größen skalieren allein reicht
  // nicht — Ebenen mit minzoom (POI-Symbole ab z15, Ortsnamen …) und Zoom-Stützstellen
  // sprangen in der Vorschau später an als im Video. Deshalb: Zoomgrenzen und
  // Stützstellen um c verschieben, Ausgaben um k skalieren → preview(z) = k·video(z+c).
  const c = Math.log2(1 / k);
  let layers = [];
  try { layers = (map.getStyle() && map.getStyle().layers) || []; } catch (_) { return; }
  const _frisch = !map.__rzLabelOrig;          // Stil neu (style.load) → Originale neu lesen
  if (!map.__rzLabelOrig) map.__rzLabelOrig = {};
  const orig = map.__rzLabelOrig;
  let _nSym = 0, _probe = "";
  const OWN = /^(preview-|track|mtrack|schwarm|anim-|ghost|dot-|rz-dim|rz-north|rz-sign|rz-base|rz-raster)/;
  // Zoom-Kurven dürfen nur auf oberster Ebene stehen („zoom expression must be
  // top-level"): ["*", ["interpolate", …, ["zoom"], …], k] lehnt MapLibre still
  // ab. Deshalb die AUSGABEN der Kurve skalieren, nicht die Kurve einwickeln.
  const hasZoom = (v) => { try { return JSON.stringify(v).indexOf('["zoom"]') >= 0; } catch (_) { return false; } };
  const isZoomIn = (v) => Array.isArray(v) && v[0] === "zoom";
  const shiftStop = (z) => (typeof z === "number") ? Math.max(0, z - c) : z;
  const scale = (v) => {
    if (typeof v === "number") return v * k;
    if (!Array.isArray(v)) return v;
    const op = v[0];
    if (op === "interpolate" || op === "interpolate-hcl" || op === "interpolate-lab") {
      const zoomed = isZoomIn(v[2]);
      const out = v.slice(0, 3);
      for (let i = 3; i < v.length; i += 2) { out.push(zoomed ? shiftStop(v[i]) : v[i]); out.push(scale(v[i + 1])); }
      return out;
    }
    if (op === "step") {
      const zoomed = isZoomIn(v[1]);
      const out = [v[0], v[1], scale(v[2])];
      for (let i = 3; i < v.length; i += 2) { out.push(zoomed ? shiftStop(v[i]) : v[i]); out.push(scale(v[i + 1])); }
      return out;
    }
    if (op === "case") { const out = [v[0]]; for (let i = 1; i < v.length - 1; i += 2) { out.push(v[i]); out.push(scale(v[i + 1])); } out.push(scale(v[v.length - 1])); return out; }
    if (op === "match") { const out = [v[0], v[1]]; for (let i = 2; i < v.length - 1; i += 2) { out.push(v[i]); out.push(scale(v[i + 1])); } out.push(scale(v[v.length - 1])); return out; }
    if (op === "coalesce") return [v[0]].concat(v.slice(1).map(scale));
    if (op === "let") { const out = v.slice(0, v.length - 1); out.push(scale(v[v.length - 1])); return out; }
    if (!hasZoom(v)) return ["*", v, k];
    return v;   // unbekannte Form mit Zoom: lieber unskaliert als ungültig
  };
  const mul = (v, def) => {
    if (v == null) return def * k;
    if (v && typeof v === "object" && !Array.isArray(v) && Array.isArray(v.stops)) return Object.assign({}, v, { stops: v.stops.map((s) => [shiftStop(s[0]), scale(s[1])]) });
    return scale(v);
  };
  for (const l of layers) {
    if (!l) continue;
    // 06.09.2026 (Marc: „flimmernder Strich an den Kachelnähten" im 4K-Video): Raster-Kacheln
    // blenden beim Nachladen 300 ms weich ein; der Render greift Bild für Bild mitten in der
    // Überblendung ab, und die halb eingeblendete Kachel zeichnet ihren Rand als Linie, die
    // im nächsten Bild weg ist. Im Render-Modus deshalb ohne Überblendung (wie der alte
    // Generator seit v0.9.286); in der Live-Vorschau bleibt sie, da ist sie unsichtbar.
    if (window.__rzRenderMode && !_keep.rfade && l.type === "raster") {
      try { map.setPaintProperty(l.id, "raster-fade-duration", 0); } catch (_) {}
    }
    // 06.09.2026 (WYSIWYG, Marc: Render heller/bunter als Vorschau): Die Einblend-Rampe der
    // Landesluftbilder (`raster-opacity` über Zoom, minzoom) hängt am Zoom — in der Vorschau
    // liegt der Zoom um c tiefer als im Video, also Stützstellen und Zoomgrenze um c
    // verschieben (Ausgaben NICHT skalieren, das sind Deckkräfte).
    if (/^rz-raster/.test(l.id)) {
      try {
        if (!orig[l.id]) orig[l.id] = { mz: (l.minzoom == null ? 0 : l.minzoom), xz: (l.maxzoom == null ? 24 : l.maxzoom), ro: map.getPaintProperty(l.id, "raster-opacity") };
        const o = orig[l.id];
        if (map.setLayerZoomRange && (o.mz > 0 || o.xz < 24)) map.setLayerZoomRange(l.id, Math.max(0, o.mz - c), Math.min(24, o.xz - c > 0 ? o.xz - c : 0.01));
        if (Array.isArray(o.ro) && (o.ro[0] === "interpolate" || o.ro[0] === "step") && hasZoom(o.ro)) {
          const ro = o.ro.slice(); const st = (ro[0] === "step") ? 3 : 3;
          for (let i = st; i < ro.length; i += 2) ro[i] = shiftStop(ro[i]);
          map.setPaintProperty(l.id, "raster-opacity", ro);
        }
      } catch (_) {}
      continue;
    }
    if (OWN.test(l.id)) continue;
    try {
      if (!orig[l.id]) {
        orig[l.id] = { mz: (l.minzoom == null ? 0 : l.minzoom), xz: (l.maxzoom == null ? 24 : l.maxzoom) };
        if (l.type === "symbol") { orig[l.id].ts = map.getLayoutProperty(l.id, "text-size"); orig[l.id].is = map.getLayoutProperty(l.id, "icon-size"); }
      }
      const o = orig[l.id];
      // Zoomgrenzen aller Karten-Ebenen (auch Linien/Flächen): im Video sichtbar ab z → Vorschau ab z−c
      if (map.setLayerZoomRange && (o.mz > 0 || o.xz < 24)) map.setLayerZoomRange(l.id, Math.max(0, o.mz - c), Math.min(24, o.xz - c > 0 ? o.xz - c : 0.01));
      if (l.type !== "symbol") continue;
      map.setLayoutProperty(l.id, "text-size", mul(o.ts, 16));
      if (o.is != null || (l.layout && l.layout["icon-image"])) map.setLayoutProperty(l.id, "icon-size", mul(o.is, 1));
      _nSym++; if (!_probe) { try { _probe = l.id + "=" + JSON.stringify(map.getLayoutProperty(l.id, "text-size")).slice(0, 40); } catch (_) {} }
    } catch (_) {}
  }
  // 09.09.2026 (Marc, zweimal „seltsame Auflösung": Beschriftungen, Linien,
  // Laufpunkt ~3× zu groß, Overlays normal; Leinwand passte laut Log): Spur,
  // was diese Skalierung wirklich tat — nur wenn sich etwas ändert.
  try {
    const tr = map.transform || {};
    map.__rzLabelN = (map.__rzLabelN || 0) + 1;
    const zeile = `#${map.__rzLabelN} k ${k.toFixed(3)} · c ${c.toFixed(2)} · ${_nSym} Beschriftungs-Ebenen · Ebenen gesamt ${layers.length} · Zoom ${map.getZoom().toFixed(2)} · transform ${tr.width}×${tr.height} · frisch ${_frisch ? "ja" : "nein"} · Probe ${_probe || "-"}`;
    if (typeof applog === "function") applog("info", "[label] " + zeile);
  } catch (_) {}
}
window.rzScaleMapLabels = rzScaleMapLabels;

/* ── Touren aus dem Archiv auswählen (09.09.2026) ──────────────────────────
 * Marc: „bei uns ist die Wahrheit das Archiv der Touren" — wer einem Projekt
 * Touren hinzufügt, wählt sie aus dem Archiv, nicht aus dem Dateisystem. Ist
 * eine Tour noch nicht drin, importiert „Datei importieren …" sie ERST ins
 * Archiv und hakt sie dann an. Gemeinsam für Animator (und alles, was danach
 * kommt), seit 09.11.2026 auch für ➕ auf der Projekt-Kachel und „Neues Projekt daraus“ im Archiv-Modul.
 *
 *   const pfade = await rzArchivTourenWaehlen({ ausschliessen: [pfad, …] });
 *   → Liste gewählter Pfade, leer bei Abbrechen. `liste.namen` = { Pfad: Archivname } (18.11.2026).
 *   Optionen: titel · ausschliessen · einzel (nur EINE Tour, wie „Track öffnen")
 *   · okText (Beschriftung des Bestätigen-Knopfs) · schonText (Text am ausgegrauten Eintrag).
 * 08.11.2026 (Nutzer mit über 3000 Touren: „keine Möglichkeit gefunden (Shift, CTRL, CTRL-A), mehrere oder alle Tracks zu
 * markieren“) — Mehrfachauswahl: „Alle“ / „Keine“ (alle sichtbaren Treffer, also nach Filter), Shift-Klick hakt den
 * Bereich seit dem letzten Klick, Strg/⌘+A wählt alle (im Suchfeld nur, wenn es leer ist). Bis 5000 Treffer statt 300.
 */
async function rzArchivTourenWaehlen(opts) {
  const o = opts || {};
  const T = (k, f) => { try { return t(k, f); } catch (_) { return f; } };
  const esc = (x) => String(x ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const nfc = (x) => { try { return String(x || "").normalize("NFC"); } catch (_) { return String(x || ""); } };
  const drin = new Set((o.ausschliessen || []).map(nfc));
  const gewaehlt = new Set();
  let items = [];
  // 18.11.2026 (Nutzer: Web-Karte zeigte „dc89f64186b703b8.gpx“ statt „2019-06-21 Einsiedelei“) — Archivname je Pfad, für
  // alle je gesehenen Treffer. Die Ergebnisliste trägt ihn als `.namen` (Pfad → Name) mit; wer nur Pfade braucht, merkt nichts.
  const _namen = new Map();
  let importiert = [];            // eben importierte, noch nicht im Index
  const thumbs = new Map();       // Bildpfad → data-URL ("" = keins)
  let _beobachter = null;
  let _holTimer = null;
  const _offen = new Set();       // Bildpfade sichtbarer Zeilen ohne Bild
  const bilderHolen = async () => {
    const fehlt = [..._offen].filter(b => !thumbs.has(b)).slice(0, 120);
    _offen.clear();
    if (!fehlt.length) return;
    let r = null;
    try { r = await api().library_thumbs(fehlt); } catch (e) { console.warn("library_thumbs:", e); }
    const th = (r && r.ok && r.thumbs) || {};
    for (const b of fehlt) thumbs.set(b, th[b] || "");
    const el = document.getElementById("rz-tw-liste"); if (!el) return;
    el.querySelectorAll(".rz-tw-bild[data-bild]").forEach(sp => {
      const b = sp.dataset.bild;
      if (!thumbs.has(b) || sp.querySelector("img")) return;
      const url = thumbs.get(b);
      if (url) { const img = document.createElement("img"); img.alt = ""; img.src = url; sp.appendChild(img); }
      else sp.classList.add("ist-leer");
    });
  };
  const bilderBeobachten = () => {
    const el = document.getElementById("rz-tw-liste"); if (!el) return;
    if (_beobachter) _beobachter.disconnect();
    if (typeof IntersectionObserver !== "function") {   // Rückfall: die ersten Zeilen
      el.querySelectorAll(".rz-tw-bild[data-bild]").forEach((sp, i) => { if (i < 60) _offen.add(sp.dataset.bild); });
      bilderHolen(); return;
    }
    _beobachter = new IntersectionObserver((eintraege) => {
      for (const e of eintraege) {
        if (!e.isIntersecting) continue;
        const b = e.target.dataset.bild;
        if (b && !thumbs.has(b)) _offen.add(b);
        _beobachter.unobserve(e.target);
      }
      if (_offen.size) { clearTimeout(_holTimer); _holTimer = setTimeout(bilderHolen, 60); }
    }, { root: el, rootMargin: "200px 0px" });
    el.querySelectorAll(".rz-tw-bild[data-bild]").forEach(sp => { if (!sp.querySelector("img")) _beobachter.observe(sp); });
  };
  const datum = (iso) => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString(); };
  const km = (it) => { const v = it.distance_km != null ? +it.distance_km : (it.distance_m != null ? it.distance_m / 1000 : null);
                       return (v == null || !isFinite(v)) ? "" : v.toFixed(1) + " km"; };
  const zeile = (it, neu) => {
    const pf = nfc(it.path);
    const schon = drin.has(pf);
    const meta = [it.tag_lokal ? tourDatumJS(it) : datum(it.started_at), km(it)].filter(Boolean).join(" · ");   // 19.10.2026 — Ortstag
    // Vorschaubild (Marc, 09.09.2026: „mach im Modal noch die Vorschaubilder
    // dazu"): Platzhalter mit dem Bildpfad; geholt wird erst, wenn die Zeile
    // ins Bild scrollt (library_thumbs, gebündelt) — 300 data-URLs auf einmal
    // wären 8 MB durch die Brücke.
    const bekannt = it.image && thumbs.has(it.image);
    const bild = it.image
      ? `<span class="rz-tw-bild${bekannt && !thumbs.get(it.image) ? " ist-leer" : ""}" data-bild="${esc(it.image)}">${bekannt && thumbs.get(it.image) ? `<img src="${thumbs.get(it.image)}" alt="">` : ""}</span>`
      : `<span class="rz-tw-bild ist-leer"></span>`;
    return `<label class="rz-tw-zeile${schon ? " ist-drin" : ""}${neu ? " ist-neu" : ""}">
      <input type="checkbox" data-tpath="${esc(it.path)}"${gewaehlt.has(pf) ? " checked" : ""}${schon ? " disabled" : ""}>
      ${bild}
      <span class="rz-tw-name">${esc(it.name || it.filename || it.path)}</span>
      <span class="rz-tw-meta">${schon ? esc(o.schonText || T("archiv.waehlen_schon", "schon im Projekt")) : (neu ? esc(T("archiv.waehlen_neu", "gerade importiert")) : esc(meta))}</span>
    </label>`;
  };
  const liste = () => {
    const alle = importiert.map(it => zeile(it, true)).concat(items.filter(it => !importiert.some(x => nfc(x.path) === nfc(it.path))).map(it => zeile(it, false)));
    return alle.join("") || `<p class="muted">${esc(T("library.keine_treffer", "Keine Treffer."))}</p>`;
  };
  const binden = () => {
    const el = document.getElementById("rz-tw-liste"); if (!el) return;
    el.innerHTML = liste();
    if (!o.einzel) el.onclick = (e) => {   // Shift-Klick: Bereich seit dem letzten Klick wie dieser setzen
      const zeile = e.target.closest(".rz-tw-zeile"); if (!zeile) return;
      const cb = zeile.querySelector("[data-tpath]"); if (!cb || cb.disabled) return;
      const alle = [...el.querySelectorAll("[data-tpath]")], i = alle.indexOf(cb);
      if (e.shiftKey && _letzterKlick != null && _letzterKlick !== i && alle[_letzterKlick]) {
        e.preventDefault();
        const an = !gewaehlt.has(nfc(alle[_letzterKlick].dataset.tpath)) ? false : true;
        const [a, b] = _letzterKlick < i ? [_letzterKlick, i] : [i, _letzterKlick];
        for (let k = a; k <= b; k++) { const x = alle[k]; if (x.disabled) continue; x.checked = an; if (an) gewaehlt.add(nfc(x.dataset.tpath)); else gewaehlt.delete(nfc(x.dataset.tpath)); }
        zaehler();
      }
      _letzterKlick = i;
    };
    el.querySelectorAll("[data-tpath]").forEach(cb => cb.onchange = () => {
      const pf = nfc(cb.dataset.tpath);
      if (o.einzel && cb.checked) {                 // nur eine: die anderen abhaken
        gewaehlt.clear();
        el.querySelectorAll("[data-tpath]").forEach(x => { if (x !== cb) x.checked = false; });
      }
      if (cb.checked) gewaehlt.add(pf); else gewaehlt.delete(pf);
      zaehler();
    });
    zaehler();
    bilderBeobachten();
  };
  let _letzterKlick = null;
  /** alle sichtbaren (gefilterten) Treffer an- bzw. abhaken */
  const alleSetzen = (an) => {
    const el = document.getElementById("rz-tw-liste"); if (!el || o.einzel) return;
    el.querySelectorAll("[data-tpath]").forEach(x => { if (x.disabled) return; x.checked = an; if (an) gewaehlt.add(nfc(x.dataset.tpath)); else gewaehlt.delete(nfc(x.dataset.tpath)); });
    _letzterKlick = null;
    zaehler();
  };
  const zaehler = () => {
    const ok = document.getElementById("rz-tw-ok"); if (!ok) return;
    const n = gewaehlt.size;
    const basis = o.okText || T("library.proj_addtours_ok", "Hinzufügen");
    ok.textContent = (n > 1 && !o.okText) ? T("archiv.waehlen_ok_n", "{n} hinzufügen").replace("{n}", n) : basis;
  };
  // Filter wie im Archiv (Marc, 09.09.2026: „blende die Sammlungen auch mit ein
  // und die Suchfunktionen, wie im Archiv auch"): Sammlung, Jahr, Art, Länge,
  // Sortierung, nur Favoriten. Gilt nur für dieses Modal, wird nicht gemerkt.
  const filter = { search: "", collection_id: 0, year: 0, activity: "", min_km: null, max_km: null, sort: "date_desc", fav_only: false };
  const params = () => {
    const p = { search: filter.search || "", limit: o.einzel ? 300 : 5000, with_thumbs: false, sort: filter.sort || "date_desc" };
    if (filter.collection_id) { p.collection_id = filter.collection_id; p.sort = "collection"; }
    if (filter.year) p.year = filter.year;
    if (filter.activity) p.activity = filter.activity;
    if (filter.min_km != null) p.min_km = filter.min_km;
    if (filter.max_km != null) p.max_km = filter.max_km;
    if (filter.fav_only) p.fav_only = true;
    return p;
  };
  let _ladeNr = 0;
  const laden = async (q) => {
    if (q !== undefined) filter.search = q || "";
    const meine = ++_ladeNr;
    try {
      const res = await api().library_query(params());
      if (meine !== _ladeNr) return;                 // eine neuere Anfrage läuft schon
      items = (res && res.items) || [];
      for (const it of items) { const nm = it && (it.display_name || it.name); if (it && it.path && nm) _namen.set(nfc(it.path), String(nm)); }
      const z = document.getElementById("rz-tw-zahl");
      if (z) z.textContent = (res && res.total != null && res.total > items.length)
        ? T("archiv.waehlen_zahl", "{n} von {ges}").replace("{n}", items.length).replace("{ges}", res.total) : "";
    } catch (e) { items = []; console.warn("library_query:", e); }
    binden();
  };
  const filterFuellen = async () => {
    const setz = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
    try {
      const st = await api().library_stats({});
      const jahre = ((st && st.years) || []).slice().reverse();
      setz("rz-tw-jahr", `<option value="0">${esc(T("library.all_years", "Alle Jahre"))}</option>`
        + jahre.map(y => `<option value="${+y.year}">${+y.year} (${y.n || 0})</option>`).join(""));
      const arten = ((st && st.activities) || []).filter(a => a && a.activity);
      setz("rz-tw-art", `<option value="">${esc(T("library.all_activities", "Alle Arten"))}</option>`
        + arten.map(a => `<option value="${esc(a.activity)}">${esc(T("library.act." + a.activity, a.activity))} (${a.n || 0})</option>`).join(""));
    } catch (e) { console.warn("library_stats:", e); }
    try {
      const r = await api().library_collections();
      const cs = (r && r.collections) || [];
      const sel = document.getElementById("rz-tw-sammlung");
      if (sel) {
        sel.innerHTML = `<option value="0">${esc(T("archiv.waehlen_alle", "Ganzes Archiv"))}</option>`
          + cs.map(c => `<option value="${+c.id}">${esc(c.name)}${c.n != null ? ` (${c.n})` : ""}</option>`).join("");
        sel.hidden = !cs.length;
      }
    } catch (e) { console.warn("library_collections:", e); }
  };
  const filterBinden = () => {
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el[ev] = fn; };
    on("rz-tw-sammlung", "onchange", (e) => { filter.collection_id = +e.target.value || 0; laden(); });
    on("rz-tw-jahr", "onchange", (e) => { filter.year = +e.target.value || 0; laden(); });
    on("rz-tw-art", "onchange", (e) => { filter.activity = e.target.value || ""; laden(); });
    on("rz-tw-sort", "onchange", (e) => { filter.sort = e.target.value || "date_desc"; laden(); });
    on("rz-tw-fav", "onchange", (e) => { filter.fav_only = !!e.target.checked; laden(); });
    const km = debounce(() => {
      const a = parseFloat((document.getElementById("rz-tw-kmmin") || {}).value);
      const b = parseFloat((document.getElementById("rz-tw-kmmax") || {}).value);
      filter.min_km = isFinite(a) ? a : null; filter.max_km = isFinite(b) ? b : null; laden();
    }, 300);
    on("rz-tw-kmmin", "oninput", km); on("rz-tw-kmmax", "oninput", km);
  };
  return new Promise((resolve) => {
    let fertig = false, _tasteA = null;
    const ende = (pfade) => { if (fertig) return; fertig = true; try { if (_beobachter) _beobachter.disconnect(); } catch (_) {}
      if (_tasteA) document.removeEventListener("keydown", _tasteA, true); try { m.close(); } catch (_) {} resolve(pfade); };
    const m = openModal({
      title: "➕ " + (o.titel || T("library.proj_addtours", "Touren aus dem Archiv hinzufügen")),
      body: `<div class="rz-tw-filter">
               <input type="search" id="rz-tw-such" class="lib-input rz-tw-such" placeholder="${esc(T("library.search_ph", "Suchen — Name, Gegend, Schlagwort, Notiz …"))}">
               <select id="rz-tw-sammlung" class="lib-select" title="${esc(T("archiv.waehlen_sammlung_tip", "Nur Touren dieser Sammlung — in ihrer Reihenfolge"))}" hidden></select>
               <select id="rz-tw-jahr" class="lib-select"></select>
               <select id="rz-tw-art" class="lib-select"></select>
               <span class="lib-km" title="${esc(T("library.km_range_tip", "Nur Touren in diesem Längenbereich"))}">
                 <input type="number" id="rz-tw-kmmin" class="lib-kmfield" min="0" step="1" placeholder="${esc(T("library.km_from", "ab km"))}">
                 <span class="lib-km-dash">–</span>
                 <input type="number" id="rz-tw-kmmax" class="lib-kmfield" min="0" step="1" placeholder="${esc(T("library.km_to", "bis km"))}">
               </span>
               <select id="rz-tw-sort" class="lib-select">
                 <option value="date_desc">${esc(T("library.sort.date_desc", "Neueste zuerst"))}</option>
                 <option value="date_asc">${esc(T("library.sort.date_asc", "Älteste zuerst"))}</option>
                 <option value="dist_desc">${esc(T("library.sort.dist_desc", "Längste zuerst"))}</option>
                 <option value="dist_asc">${esc(T("library.sort.dist_asc", "Kürzeste zuerst"))}</option>
               </select>
               <label class="rz-tw-fav" title="${esc(T("archiv.waehlen_fav_tip", "Nur Favoriten"))}"><input type="checkbox" id="rz-tw-fav"> ♥</label>
               <span class="muted rz-tw-zahl" id="rz-tw-zahl"></span>
               ${o.einzel ? "" : `<span class="rz-tw-alle">
                 <button type="button" class="btn btn-sm" id="rz-tw-alle" title="${esc(T("archiv.waehlen_alle_tip", "Alle Touren in der Liste anhaken (nach Suche und Filter) — Strg/⌘+A. Bereich: erste anklicken, mit Shift die letzte."))}">${esc(T("archiv.waehlen_alle_an", "Alle"))}</button>
                 <button type="button" class="btn btn-sm" id="rz-tw-keine" title="${esc(T("archiv.waehlen_keine_tip", "Alle Häkchen in der Liste entfernen"))}">${esc(T("archiv.waehlen_keine", "Keine"))}</button>
               </span>`}
             </div>
             <div class="rz-tw-liste" id="rz-tw-liste"></div>
             <p class="muted" style="font-size:11px; margin:8px 0 0;">${esc(T("archiv.waehlen_import_hinweis", "Nicht im Archiv? „Datei importieren …“ nimmt die Datei ins Archiv auf und hakt sie gleich an."))}</p>`,
      footer: `<button class="btn" id="rz-tw-import" style="margin-right:auto;">${esc(T("archiv.waehlen_import", "Datei importieren …"))}</button>
               <button class="btn" id="rz-tw-ab">${esc(T("common.cancel", "Abbrechen"))}</button>
               <button class="btn btn-primary" id="rz-tw-ok">${esc(o.okText || T("library.proj_addtours_ok", "Hinzufügen"))}</button>`,
      onClose: () => ende([]),
    });
    filterBinden();
    filterFuellen();
    laden("");
    const such = document.getElementById("rz-tw-such");
    if (such) { such.oninput = debounce(() => laden(such.value.trim()), 300); try { such.focus(); } catch (_) {} }
    const ab = document.getElementById("rz-tw-ab"); if (ab) ab.onclick = () => ende([]);
    const alleK = document.getElementById("rz-tw-alle"); if (alleK) alleK.onclick = () => alleSetzen(true);
    const keineK = document.getElementById("rz-tw-keine"); if (keineK) keineK.onclick = () => alleSetzen(false);
    // Strg/⌘+A: alle — am ganzen Dokument, solange der Dialog offen ist (ein angeklickter Knopf oder ein Häkchen hat in
    // WebKit keinen Fokus, die Taste käme sonst beim Body an); im Textfeld nur, wenn es leer ist
    if (!o.einzel) {
      _tasteA = (e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey || String(e.key).toLowerCase() !== "a" || !document.getElementById("rz-tw-liste")) return;
        const z = e.target, text = z && ((z.tagName === "INPUT" && /^(search|text|number|url)$/i.test(z.type || "text")) || z.tagName === "TEXTAREA");
        if (text && z.value) return;
        e.preventDefault(); alleSetzen(true);
      };
      document.addEventListener("keydown", _tasteA, true);
    }
    const ok = document.getElementById("rz-tw-ok"); if (ok) ok.onclick = () => {
      if (!gewaehlt.size) { toast(T("library.proj_addtours_leer", "Nichts angehakt — erst Touren auswählen."), "warn", 2600); return; }
      // Reihenfolge wie angezeigt (jüngste zuerst), nicht wie angehakt.
      const reihe = importiert.concat(items).map(it => nfc(it.path)).filter(pf => gewaehlt.has(pf));
      for (const pf of gewaehlt) if (!reihe.includes(pf)) reihe.push(pf);
      const namen = {};
      for (const pf of reihe) { const nm = _namen.get(pf); if (nm) namen[pf] = nm; }
      Object.defineProperty(reihe, "namen", { value: namen, enumerable: false });
      ende(reihe);
    };
    const imp = document.getElementById("rz-tw-import"); if (imp) imp.onclick = async () => {
      imp.disabled = true;
      try {
        const r = await api().library_import_files();   // warte-ok: öffnet erst den Dateidialog
        if (r && r.ok && Array.isArray(r.pfade) && r.pfade.length) {
          if (o.einzel) gewaehlt.clear();
          for (const pf of r.pfade) {
            const name = String(pf).split(/[\\/]/).pop();
            if (!importiert.some(x => nfc(x.path) === nfc(pf))) importiert.unshift({ path: pf, name, filename: name });
            if (!drin.has(nfc(pf)) && (!o.einzel || !gewaehlt.size)) gewaehlt.add(nfc(pf));
          }
          toast(T("archiv.waehlen_importiert", "{n} Datei(en) ins Archiv übernommen und angehakt.").replace("{n}", r.pfade.length), "success", 2600);
          binden();
          try { api().library_scan_start(false); } catch (_) {}
        } else if (r && r.ok) {
          toast(T("archiv.waehlen_import_nichts", "Nichts importiert — die Datei liegt vielleicht schon im Archiv. Dann oben suchen."), "info", 3200);
          await laden(such ? such.value.trim() : "");
        } else if (r && !r.cancelled) {
          toast((r && r.error) || "?", "error");
        }
      } catch (e) { toast(String(e), "error"); }
      imp.disabled = false;
    };
  });
}
window.rzArchivTourenWaehlen = rzArchivTourenWaehlen;

// ── Track-Check (10.09.2026) — Wortlaut der Befunde ──────
// Ein Text je Befund-Art, geteilt zwischen Archiv (Kachel, Detailspalte),
// Inspektor (Befund-Kasten) und Animator (Toast). Die Sprachdatei trägt
// Einzahl|Mehrzahl mit „|" getrennt; Platzhalter {n} {m} {min} {jahr}.
const _RZ_TC_FALLBACK = {
  spikes: "{n} Sprung|{n} Sprünge", cold_start: "Kaltstart-Ausreißer am Anfang ({n} Punkte)",
  ele_garbage: "Höhen-Müll ({n} Werte)", xml_broken: "Datei beschädigt, reparierbar",
  gaps: "{n} Lücke ({m} m)|{n} Lücken (größte {m} m)", missing_ele: "Höhe fehlt ({n} Punkte)",
  gaps_klein: "{n} kleine Lücke ({m} m)|{n} kleine Lücken (größte {m} m)",
  tempo: "Unmögliches Tempo ({n} Stelle)|Unmögliches Tempo ({n} Stellen)", backwards: "Zeit läuft rückwärts ({n})",
  duplicates: "{n} Doppelpunkt|{n} Doppelpunkte", spread_seconds: "{n} Sekunde mehrfach belegt|{n} Sekunden mehrfach belegt (10-Hz-Aufzeichnung)",
  standstill: "Standdrift ({n} Stelle, {min} min)|Standdrift ({n} Stellen, {min} min)", clock_off: "Uhr steht falsch (Datum {jahr})",
  no_time: "Ohne Zeitstempel (geplante Route)", local_time: "Zeiten ohne Zeitzone, als UTC übernommen",
  // 12.09.2026 — Fähre, Flug, Autozug: eine echte Strecke ohne Aufzeichnung.
  // Grau, weil daran nichts zu reparieren ist.
  uebersetzen: "{n} Überfahrt ohne Aufzeichnung ({km} km)|{n} Überfahrten ohne Aufzeichnung ({km} km)",
};
window.rzTrackCheckZeile = function(b) {
  if (!b || !b.key) return "";
  const key = "trackcheck.k_" + b.key;
  const fb = _RZ_TC_FALLBACK[b.key] || (b.key + " {n}");
  const roh = (typeof t === "function") ? t(key, fb) : fb;
  const teile = String(roh).split("|");
  const n = Number(b.n || 0);
  let s = (teile.length > 1 && n !== 1) ? teile[1] : teile[0];
  const d = b.detail || {};
  return s.replace("{n}", n).replace("{m}", d.max_m != null ? d.max_m : "")
          .replace("{km}", d.km_gesamt != null ? d.km_gesamt : (d.max_km != null ? d.max_km : ""))
          .replace("{min}", d.min != null ? d.min : "").replace("{jahr}", d.jahr != null ? d.jahr : "");
};
window.rzTrackCheckKurz = function(befunde, max) {
  const liste = (befunde || []).filter(b => b && b.stufe !== "grau");
  const teile = liste.slice(0, max || 3).map(window.rzTrackCheckZeile).filter(Boolean);
  if (liste.length > (max || 3)) teile.push("…");
  return teile.join(", ");
};
window.rzTrackCheckStufeText = function(stufe) {
  const T = (typeof t === "function") ? t : (k, d) => d;
  return stufe === "rot" ? T("trackcheck.stufe_rot", "sieht man im fertigen Video")
       : stufe === "gelb" ? T("trackcheck.stufe_gelb", "verschlechtert Bild oder Daten")
       : T("trackcheck.stufe_grau", "nur ein Hinweis");
};

// Toast mit einem Knopf (z. B. „Im Inspektor reparieren"). Gleiche Kachel wie toast().
window.rzToastMitKnopf = function(msg, knopf, onClick, type, durationMs) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = "";
  const sp = document.createElement("span"); sp.textContent = msg; el.appendChild(sp);
  const b = document.createElement("button"); b.className = "toast-btn"; b.type = "button"; b.textContent = knopf;
  b.onclick = () => { el.hidden = true; clearTimeout(window._toastTimer); try { onClick && onClick(); } catch (_) {} };
  el.appendChild(b);
  el.className = "toast " + (type || "info");
  el.hidden = false;
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => { el.hidden = true; }, durationMs || 9000);
};
// Lade-Hinweis (Animator-Zeile): einmal je Tour und Sitzung, auch bei
// stummen Ladewegen, nie im Inspektor (dort steht der Kasten). Knopf springt in den Inspektor.
window.__rzTrackCheckGezeigt = new Set();
window.rzTrackCheckHinweis = async function(path) {
  if (!path || window.__rzTrackCheckGezeigt.has(path)) return false;
  if (typeof activeMod !== "undefined" && activeMod === "gpxinspect") return false;
  window.__rzTrackCheckGezeigt.add(path);
  let r = null;
  try { r = await api().trackcheck_datei(path); } catch (_) { return false; }
  if (!r || !r.ok || !r.marke) return false;
  // „Im Inspektor reparieren" aus dem Archiv lädt erst und wechselt dann das Modul —
  // kurz warten und noch einmal nachsehen, sonst liegt der Toast über dem Kasten (Echt-Test 10.09.).
  await new Promise((res) => setTimeout(res, 400));
  if (typeof activeMod !== "undefined" && activeMod === "gpxinspect") return false;
  const T = (typeof t === "function") ? t : (k, d) => d;
  const msg = T("trackcheck.toast", "Track-Check: {liste}.").replace("{liste}", window.rzTrackCheckKurz(r.befunde, 3));
  window.rzToastMitKnopf(msg, T("trackcheck.btn_repair", "Im Inspektor reparieren"),
    () => { if (typeof switchMod === "function") switchMod("gpxinspect"); }, r.marke === "rot" ? "warn" : "info", 10000);
  try { if (window.applog) window.applog("info", "[track-check] Hinweis beim Laden: " + r.marke + " " + (r.befunde || []).map(b => b.key + ":" + b.n).join(" ")); } catch (_) {}
  return true;
};

/* ── 11.09.2026 — Datum/Uhrzeit-Formate, SPIEGEL von core/zeitzone.JS_FORMATE (Test prüft Gleichheit) ── */
function _rzLokal(epoch, offMin){ return new Date((epoch + (offMin||0)*60) * 1000); }
function _rz2(n){ return n < 10 ? '0' + n : '' + n; }
var _RZ_MON_EN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function fmtDateJS(epoch, offMin, lang){
  if (epoch == null) return '—';
  var d = _rzLokal(epoch, offMin), D = d.getUTCDate(), M = d.getUTCMonth(), Y = d.getUTCFullYear();
  if (lang === 'en') return D + ' ' + _RZ_MON_EN[M] + ' ' + Y;
  if (lang === 'es') return _rz2(D) + '/' + _rz2(M + 1) + '/' + Y;
  return _rz2(D) + '.' + _rz2(M + 1) + '.' + Y;
}
function fmtTimeJS(epoch, offMin){
  if (epoch == null) return '—';
  var d = _rzLokal(epoch, offMin);
  return _rz2(d.getUTCHours()) + ':' + _rz2(d.getUTCMinutes());
}
function fmtDateTimeJS(epoch, offMin, lang){ return epoch == null ? '—' : fmtDateJS(epoch, offMin, lang) + ' ' + fmtTimeJS(epoch, offMin); }
function fmtDateRangeJS(e1, e2, offMin, lang){
  if (e1 == null) return '—';
  if (e2 == null) return fmtDateJS(e1, offMin, lang);
  var a = _rzLokal(e1, offMin), b = _rzLokal(e2, offMin);
  var aD = a.getUTCDate(), aM = a.getUTCMonth(), aY = a.getUTCFullYear(), bD = b.getUTCDate(), bM = b.getUTCMonth(), bY = b.getUTCFullYear();
  if (aY === bY && aM === bM && aD === bD) return fmtDateJS(e1, offMin, lang);
  if (lang === 'en') {
    if (aY === bY && aM === bM) return aD + '–' + bD + ' ' + _RZ_MON_EN[aM] + ' ' + aY;
    if (aY === bY) return aD + ' ' + _RZ_MON_EN[aM] + ' – ' + bD + ' ' + _RZ_MON_EN[bM] + ' ' + aY;
    return fmtDateJS(e1, offMin, lang) + ' – ' + fmtDateJS(e2, offMin, lang);
  }
  if (lang === 'es') {
    if (aY === bY && aM === bM) return _rz2(aD) + '–' + _rz2(bD) + '/' + _rz2(aM + 1) + '/' + aY;
    if (aY === bY) return _rz2(aD) + '/' + _rz2(aM + 1) + ' – ' + _rz2(bD) + '/' + _rz2(bM + 1) + '/' + aY;
    return fmtDateJS(e1, offMin, lang) + ' – ' + fmtDateJS(e2, offMin, lang);
  }
  if (aY === bY && aM === bM) return _rz2(aD) + '.–' + _rz2(bD) + '.' + _rz2(aM + 1) + '.' + aY;
  if (aY === bY) return _rz2(aD) + '.' + _rz2(aM + 1) + '.–' + _rz2(bD) + '.' + _rz2(bM + 1) + '.' + aY;
  return fmtDateJS(e1, offMin, lang) + ' – ' + fmtDateJS(e2, offMin, lang);
}
function fmtTimeSpanJS(e1, e2, offMin){ if (e1 == null) return '—'; if (e2 == null) return fmtTimeJS(e1, offMin); return fmtTimeJS(e1, offMin) + ' – ' + fmtTimeJS(e2, offMin); }

/* 19.10.2026 — Datum und Uhrzeit einer TOUR in der Ortszeit ihres Startpunkts. Das Archiv liefert `tag_lokal`
 * (JJJJ-MM-TT) und `tz_minuten` (Versatz zu UTC dort). Vorher formatierte jede Stelle `started_at` (UTC) in der
 * Zeitzone dieses Rechners, der Datumsbaum schnitt dagegen den UTC-Tag ab — eine Tour, die um 00:44 Uhr begann,
 * stand im Baum unter dem Vortag. Ohne die Felder (Dateien von außerhalb des Archivs) bleibt es beim Alten. */
function tourTagJS(it) {
  const t = it && it.tag_lokal;
  return (typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t)) ? t : "";
}
function tourDatumJS(it, opts, loc) {
  if (!it) return "";
  const o = Object.assign({ year: "numeric", month: "2-digit", day: "2-digit" }, opts || {});
  const tag = tourTagJS(it);
  try {
    if (tag) {
      const [y, m, d] = tag.split("-").map(Number);
      return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString(loc || undefined, Object.assign(o, { timeZone: "UTC" }));
    }
    if (!it.started_at) return "";
    const d = new Date(it.started_at);
    return isNaN(d) ? String(it.started_at).slice(0, 10) : d.toLocaleDateString(loc || undefined, o);
  } catch (_) { return tag || String(it.started_at || "").slice(0, 10); }
}
/** Uhrzeit eines Zeitpunkts der Tour (ISO, UTC) in deren Ortszeit (`tzMin`); ohne Versatz in der des Rechners. */
function tourUhrzeitJS(iso, tzMin, loc) {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!isFinite(ms)) return "";
  try {
    if (typeof tzMin === "number" && isFinite(tzMin)) {
      return new Date(ms + tzMin * 60000).toLocaleTimeString(loc || undefined, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
    }
    return new Date(ms).toLocaleTimeString(loc || undefined, { hour: "2-digit", minute: "2-digit" });
  } catch (_) { return ""; }
}

/* ──────────────────────────────────────────────────────────────────────────
 * Ladeanzeige — „schreib hin, was gerade passiert" (Marc, 12.09.2026)
 *
 * Marc nach dem Tester-Hänger: „überall wo etwas geladen wird brauchen wir ab
 * jetzt visuelles feedback, am besten sogar mit einer ausgabe wo genau steht,
 * was passiert. sonst denkt jeder die app hängt, wenn es mal länger dauert."
 *
 * 13.09.2026 — Marc: „bei allem wo man warten muss muss ein sichtbares modal in
 * die mitte des bildschirms, welches genau sagt was passiert und wenn möglich sogar
 * einen fortschritt anzeigt. wenn kein fortschritt geht halt eine animation".
 * Deshalb ist der Normalfall jetzt ein Fenster in der Mitte über abgedunkeltem
 * Hintergrund. Arbeit, auf die niemand wartet (Foto-Bestand im Hintergrund lesen),
 * gibt `hintergrund: true` mit und bleibt der kleine Kasten unten rechts.
 * Das Fenster erscheint erst nach 300 ms — was schneller fertig ist, blitzt nicht.
 * Kommt danach Arbeit, die den Hauptfaden blockiert: vorher `await rzStatus.gemalt(id)`,
 * das zeigt das Fenster sofort und wartet, bis es wirklich auf dem Schirm ist.
 * Die Animationen laufen über transform, damit sie auch weiterdrehen, wenn
 * das Skript kurz beschäftigt ist. Mit `abbrechen` steht ein Knopf da und
 * `rzStatus.abgebrochen(id)` sagt der Schleife, dass sie aufhören soll.
 *
 *   const s = rzStatus.start("fotos", { titel: "Fotos", text: "Vorschaubilder …",
 *                                       gesamt: 2830, abbrechen: true });
 *   rzStatus.schritt("fotos", { n: 120, text: "Vorschaubilder werden geholt" });
 *   if (rzStatus.abgebrochen("fotos")) return;
 *   rzStatus.fertig("fotos", "2830 Fotos bereit");
 * ────────────────────────────────────────────────────────────────────────── */
(function () {
  const _vorgaenge = new Map();   // id → {el, gesamt, abbruch, t0, modal, zeigTimer}
  const _ZEIG_NACH_MS = 300;

  const _KLEIN_KEY = "rz-status-klein";
  function _kleinGemerkt() { try { return localStorage.getItem(_KLEIN_KEY) === "1"; } catch (_) { return false; } }
  function _klein(an) {
    const box = document.getElementById("rz-status-box");
    if (box) {
      box.classList.toggle("ist-klein", !!an);
      box.title = an ? t("status.aufklappen", "Aufklappen") : "";
    }
    try { localStorage.setItem(_KLEIN_KEY, an ? "1" : "0"); } catch (_) { /* ui-falle-ok: Speicher gesperrt — Zustand gilt nur jetzt */ }
  }
  function _behaelter(modal) {
    const id = modal ? "rz-warte-modal" : "rz-status-box";
    let box = document.getElementById(id);
    if (!box) {
      box = document.createElement("div");
      box.id = id;
      if (modal) {
        box.className = "rz-warte-hg";
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.hidden = true;
        box.innerHTML = '<div class="rz-warte-karte" aria-live="polite"></div>';
        // Das Fenster sperrt die Bedienung: Klicks landen nicht im Modul darunter.
        box.addEventListener("mousedown", (e) => e.stopPropagation(), true);
        box.addEventListener("keydown", (e) => { if (e.key === "Escape") e.stopPropagation(); }, true);
      }
      document.body.appendChild(box);
    }
    return modal ? box.querySelector(".rz-warte-karte") : box;
  }

  // 14.09.2026 (Nutzer startete den Bibliotheks-Umzug mehrfach, während der erste noch lief):
  // Die Sperre gilt AB DEM ERSTEN MOMENT — unsichtbar, mit Warte-Mauszeiger; nach 300 ms kommt
  // das abgedunkelte Fenster mit Text dazu. Solange etwas läuft, erreichen weder Klicks noch
  // Tasten (auch ⌘Z, Entf, Enter) die Oberfläche darunter.
  function _modalSichtbarkeit() {
    const box = document.getElementById("rz-warte-modal");
    if (!box) return;
    let sichtbar = false, aktiv = false;
    for (const v of _vorgaenge.values()) if (v.modal) { aktiv = true; if (v.gezeigt) sichtbar = true; }
    box.hidden = !aktiv;
    box.classList.toggle("ist-sperre-leise", aktiv && !sichtbar);
    if (!box.querySelector(".rz-status")) box.remove();
  }
  function rzWartet() {
    for (const v of _vorgaenge.values()) if (v.modal) return true;
    return false;
  }
  window.rzWartet = rzWartet;
  (function _eingabeSperre() {
    const sperren = (e) => {
      if (!rzWartet()) return;
      const box = document.getElementById("rz-warte-modal");
      const drin = box && e.target && box.contains(e.target);
      // Im Wartefenster selbst darf nur der Abbrechen-Knopf bedient werden.
      if (drin && (e.type === "click" || e.type === "mousedown" || e.type === "mouseup" || e.type === "pointerdown" || e.type === "pointerup"
                   || ((e.type === "keydown" || e.type === "keyup") && (e.key === "Enter" || e.key === " " || e.key === "Tab")))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    for (const typ of ["keydown", "keyup", "keypress", "click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup",
                       "contextmenu", "wheel", "dragstart", "drop", "submit"]) {
      document.addEventListener(typ, sperren, { capture: true, passive: false });
    }
  })();

  function _zeigen(v) {
    if (!v || v.gezeigt) return;
    clearTimeout(v.zeigTimer);
    v.gezeigt = true;
    v.el.hidden = false;
    _modalSichtbarkeit();
  }

  function start(id, opt) {
    opt = opt || {};
    const modal = !opt.hintergrund;
    let v = _vorgaenge.get(id);
    if (v && v.modal !== modal) { try { v.el.remove(); } catch (_) {} _vorgaenge.delete(id); v = null; }
    if (!v) {
      const el = document.createElement("div");
      el.className = "rz-status" + (modal ? " rz-status-modal" : "");
      el.innerHTML = `
        <div class="rz-status-kopf">
          <span class="rz-status-punkt"></span>
          <span class="rz-status-titel"></span>
          <button type="button" class="rz-status-ab" hidden>${t("common.cancel", "Abbrechen")}</button>
          ${modal ? "" : `<button type="button" class="rz-status-klein" title="${t("status.einklappen", "Einklappen — läuft weiter")}" aria-label="${t("status.einklappen", "Einklappen — läuft weiter")}">–</button>`}
        </div>
        <div class="rz-status-text"></div>
        <div class="rz-status-balken"><i></i></div>`;
      if (modal) el.hidden = true;
      _behaelter(modal).appendChild(el);
      v = { el, gesamt: 0, abbruch: false, t0: Date.now(), modal, gezeigt: !modal, zeigTimer: 0 };
      _vorgaenge.set(id, v);
      if (modal) {
        // sofort sperren (unsichtbar). Den Fokus lassen wir, wo er ist: Enter/Leertaste auf dem eben
        // geklickten Knopf schluckt die Eingabesperre, und danach geht es dort weiter, wo man war.
        _modalSichtbarkeit();
      }
      // 06.10.2026 (Marc: „das kleine Fenster … muss man minimieren können. Nicht schließen, aber einklappen") —
      // eingeklappt bleibt je Vorgang eine schmale Zeile (Punkt, Titel, Balken); ein Klick darauf klappt wieder auf.
      // Gilt für alle Hintergrund-Kästen zusammen und wird gemerkt.
      const klein = el.querySelector(".rz-status-klein");
      if (klein) klein.onclick = (e) => { e.stopPropagation(); _klein(true); };
      if (!modal) el.addEventListener("click", (e) => {
        if (document.getElementById("rz-status-box")?.classList.contains("ist-klein") && !e.target.closest(".rz-status-ab")) _klein(false);
      });
      if (!modal) _klein(_kleinGemerkt());
      const ab = el.querySelector(".rz-status-ab");
      if (ab) ab.onclick = () => {
        v.abbruch = true;
        ab.disabled = true;
        schritt(id, { text: t("status.wird_abgebrochen", "Wird abgebrochen …") });
      };
      if (modal) v.zeigTimer = setTimeout(() => _zeigen(v), _ZEIG_NACH_MS);
    }
    clearTimeout(v.wegTimer);
    v.abbruch = false;
    v.t0 = Date.now();
    v.gesamt = Number(opt.gesamt || 0);
    v.el.querySelector(".rz-status-titel").textContent = opt.titel || "";
    const ab = v.el.querySelector(".rz-status-ab");
    ab.hidden = !opt.abbrechen; ab.disabled = false;
    v.el.classList.remove("ist-fertig", "ist-fehler");
    schritt(id, { text: opt.text || "", n: v.gesamt > 0 ? 0 : null });
    return id;
  }

  /** Zeigt das Fenster sofort und wartet zwei Bildaufbauten — danach darf Arbeit
   *  kommen, die den Hauptfaden eine Weile belegt, und das Fenster steht trotzdem. */
  function gemalt(id) {
    _zeigen(_vorgaenge.get(id));
    return new Promise((res) => {
      let fertig = false;
      const los = () => { if (!fertig) { fertig = true; res(); } };
      requestAnimationFrame(() => requestAnimationFrame(los));
      setTimeout(los, 120);   // falls das Fenster verdeckt ist und keine Frames kommen
    });
  }

  function schritt(id, opt) {
    const v = _vorgaenge.get(id);
    if (!v) return;
    opt = opt || {};
    if (opt.gesamt != null) v.gesamt = Number(opt.gesamt);
    const txt = v.el.querySelector(".rz-status-text");
    const balken = v.el.querySelector(".rz-status-balken");
    const bal = balken.querySelector("i");
    let zeile = opt.text || "";
    if (opt.n != null && v.gesamt > 0) {
      // Zahlen gehören dazu: „ist es viel oder gleich vorbei?" ist die Frage,
      // die den Eindruck „hängt" verhindert.
      const proz = Math.max(0, Math.min(100, 100 * opt.n / v.gesamt));
      zeile += (zeile ? " — " : "") + `${_rzZahl(opt.n)} / ${_rzZahl(v.gesamt)}`
        + (v.modal ? ` (${Math.floor(proz)} %)` : "");
      bal.style.width = Math.max(2, proz) + "%";
      balken.classList.remove("ist-unbestimmt");
      v.el.classList.remove("ohne-fortschritt");
    } else if (opt.n == null && !(v.gesamt > 0)) {
      balken.classList.add("ist-unbestimmt");
      v.el.classList.add("ohne-fortschritt");
    }
    if (opt.text != null) {
      if (zeile) txt.textContent = zeile;
      v.letzterText = opt.text;
    } else if (opt.n != null && v.gesamt > 0) {
      txt.textContent = (v.letzterText ? v.letzterText + " — " : "") + zeile;
    }
  }

  function abgebrochen(id) {
    const v = _vorgaenge.get(id);
    return !!(v && v.abbruch);
  }

  function _weg(id, verzoegerung) {
    const v = _vorgaenge.get(id);
    if (!v) return;
    clearTimeout(v.zeigTimer);
    // Nie gezeigt (schneller als 300 ms)? Dann auch keine Fertig-Meldung aufblitzen lassen.
    if (v.modal && !v.gezeigt) verzoegerung = 0;
    const weg = () => {
      if (_vorgaenge.get(id) !== v) return;
      try { v.el.remove(); } catch (_) {}
      _vorgaenge.delete(id);
      const box = document.getElementById("rz-status-box");
      if (box && !box.children.length) box.remove();
      _modalSichtbarkeit();
    };
    // Ohne Verzögerung sofort — sonst liegt das sperrende Fenster noch einen Takt über der Antwort.
    if (verzoegerung <= 0) weg(); else v.wegTimer = setTimeout(weg, verzoegerung);
  }

  function fertig(id, text) {
    const v = _vorgaenge.get(id);
    if (!v) return;
    v.el.classList.add("ist-fertig");
    v.el.classList.remove("ohne-fortschritt");
    v.el.querySelector(".rz-status-ab").hidden = true;
    const dauer = Math.round((Date.now() - v.t0) / 1000);
    v.el.querySelector(".rz-status-balken").classList.remove("ist-unbestimmt");
    v.el.querySelector(".rz-status-text").textContent = (text || t("status.fertig", "Fertig"))
      + (dauer >= 3 ? ` (${dauer} s)` : "");
    // Das Fenster sperrt — also nur kurz den Haken zeigen, dann weg.
    _weg(id, v.modal ? 700 : 2200);
  }

  function fehler(id, text) {
    const v = _vorgaenge.get(id);
    if (!v) return;
    v.el.classList.add("ist-fehler");
    v.el.classList.remove("ohne-fortschritt");
    v.el.querySelector(".rz-status-balken").classList.remove("ist-unbestimmt");
    const ab = v.el.querySelector(".rz-status-ab");
    v.el.querySelector(".rz-status-text").textContent = text || t("status.fehler", "Fehlgeschlagen");
    if (v.modal) {
      // Ein Fehler im Fenster bleibt stehen, bis man ihn gelesen hat.
      _zeigen(v);
      ab.hidden = false; ab.disabled = false;
      ab.textContent = t("common.ok", "OK");
      ab.onclick = () => _weg(id, 0);
      _weg(id, 12000);
    } else {
      ab.hidden = true;
      _weg(id, 6000);
    }
  }

  function laeuft(id) { return _vorgaenge.has(id); }

  function _rzZahl(n) {
    let loc = null;
    try { loc = (typeof i18nMeta === "function") ? i18nMeta().active : null; } catch (_) {}
    return Math.round(Number(n) || 0).toLocaleString(loc || undefined);
  }

  /** Schließt ohne Fertig-Meldung — für kurze Wartefenster, deren Ergebnis ohnehin sichtbar wird. */
  function ende(id) { _weg(id, 0); }

  window.rzStatus = { start, schritt, fertig, fehler, abgebrochen, laeuft, gemalt, ende };

  /* 13.09.2026 — Marc: „check mal die ganze app durch nach stellen, wo wir wartefenster
   * brauchen … leg los". Jeder Brückenaufruf, auf dessen Ergebnis man wartet, läuft durch
   * rzWarten: Nach 300 ms steht ein Fenster in der Mitte mit dem, was gerade passiert;
   * ist der Aufruf schneller, sieht man nichts. Fehler meldet weiterhin der Aufrufer —
   * das Fenster schließt in jedem Fall. Texte: i18n `warte.<name>.titel/text`.
   *   const r = await rzWarten("gpxinspect_save", () => api().gpxinspect_save(...));
   */
  const _WARTE_DE = {"eingang_uebernehmen": ["Tour wird übernommen", "Dateien umziehen, Fotos verorten, Archiv einlesen"], "ghosts_laden": ["Geister-Tracks werden geladen", "Die Vergleichstouren werden gelesen"], "highlights_vorschlaege": ["Highlights werden gesucht", "Fotos, Orte und Halte entlang des Tracks"], "photos_time_anchors": ["Fotos werden eingeordnet", "Aufnahmezeit jedes Fotos wird dem Track zugeordnet"], "route_geocode": ["Adresse wird gesucht", "Ort wird im Netz nachgeschlagen"], "route_compute": ["Route wird berechnet", "Der Weg wird über das Straßennetz gelegt"], "animator_load_gpx": ["Track wird geladen", "Datei wird gelesen"], "animator_load_gpx_viele": ["Touren werden geladen", "Alle Dateien der Auswahl werden gelesen"], "tourmap_export_html": ["Karte wird exportiert", "HTML-Datei wird geschrieben"], "geotagger_load_gpx": ["Track wird geladen", "Datei wird gelesen"], "geotagger_load_gpx_viele": ["Tracks werden geladen", "Alle Tracks werden gelesen"], "geotagger_import_gpx_aus_ordner": ["Tracks werden gesucht", "Ordner wird nach Track-Dateien durchsucht"], "geotagger_tracks_fuer_fotos": ["Passende Tracks werden gesucht", "Welche Touren decken die Aufnahmezeiten ab?"], "geotagger_register_photos": ["Fotos werden eingelesen", "Aufnahmedaten und Vorschaubilder werden gelesen"], "geotagger_compute_offset_from_reference": ["Zeitversatz wird berechnet", "Der gewählte Punkt wird mit dem Track verglichen"], "geotagger_export_tagged": ["Fotos werden exportiert", "Getaggte Fotos werden geschrieben"], "gpxinspect_load": ["Track wird geöffnet", "Datei wird gelesen"], "gpxinspect_map_match": ["Track wird an Wege angelegt", "Punkte werden dem Wegenetz zugeordnet"], "gpxinspect_route_ab": ["Strecke wird berechnet", "Weg zwischen den beiden Punkten wird gesucht"], "gpxinspect_track_check": ["Track wird geprüft", "Sprünge, Lücken und Zeitfehler werden gesucht"], "gpxinspect_heal": ["Track wird repariert", "Die gefundenen Stellen werden behoben"], "gpxinspect_luecken": ["Lücken werden gesucht", "Wo fehlen Punkte?"], "logbuch_lesen": ["Logbuch wird erstellt", "Was wann war — Fahrten, Pausen, Wanderungen, höchster Punkt"], "einteilung_aktion": ["Logbuch wird geändert", "Die Einteilung der Tour wird gespeichert"], "library_track_ersetzen": ["Tour wird im Archiv ersetzt", "Neue Fassung wird gespeichert"], "library_hoehen_ergaenzen": ["Höhen werden ergänzt", "Höhen aus dem Gelände werden geholt, dann wird eine neue Version gespeichert"], "gpxinspect_save": ["Track wird gespeichert", "Datei wird geschrieben"], "gpxinspect_werkzeug": ["Werkzeug wird angewendet", "Der Track wird bearbeitet"], "gpxinspect_save_teile": ["Teile werden gespeichert", "Die Teilstücke werden als Dateien geschrieben"], "gpxinspect_append_track": ["Track wird angehängt", "Beide Tracks werden zusammengefügt"], "heightanim_export_html": ["Animation wird exportiert", "HTML-Datei wird geschrieben"], "projekt_duplizieren": ["Projekt wird dupliziert", "Einstellungen, Schilder und Fotos werden kopiert"], "projekt_stand_wiederherstellen": ["Stand wird zurückgeholt", "Das Projekt wird auf den gewählten Stand gesetzt"], "projekt_aus_vorlage_anlegen": ["Projekt wird angelegt", "Die Vorlage wird übernommen"], "vorlage_anwenden": ["Vorlage wird angewendet", "Der Look wird ins Projekt übernommen"], "library_merge": ["Touren werden zusammengeführt", "Eine neue Tour aus der Auswahl entsteht"], "tour_fassung_wiederherstellen": ["Fassung wird zurückgeholt", "Die gewählte Version wird wieder aktiv"], "library_track_check": ["Tour wird geprüft", "Sprünge, Lücken und Zeitfehler werden gesucht"], "library_import_pruefen": ["Dateien werden geprüft", "Kennt das Archiv diese Touren schon?"], "library_import_files": ["Touren werden importiert", "Dateien werden ins Archiv aufgenommen"], "etappe_speichern": ["Etappe wird gespeichert", "Höhen aus dem Gelände werden geholt"], "etappe_ins_archiv": ["Etappe kommt ins Archiv", "Datei wird kopiert und eingelesen"], "library_repair_file": ["Datei wird repariert", "Die beschädigte Datei wird neu geschrieben"], "library_duplicates": ["Doppelte werden gesucht", "Alle Touren werden verglichen"], "tourmap_export_leaflet": ["Karte wird exportiert", "HTML-Datei wird geschrieben"], "webkarte_prepare": ["Web-Karte wird vorbereitet", "Track wird für die Karte aufbereitet"], "webkarte_export": ["Web-Karte wird exportiert", "Dateien werden geschrieben"], "bibliothek_wechseln": ["Bibliothek wird gewechselt", "Die andere Bibliothek wird geöffnet"], "bibliothek_uebernehmen": ["Bibliothek wird übernommen", "Touren und Projekte werden eingelesen"], "bibliothek_wiederherstellen": ["Sicherung wird zurückgeholt", "Die Bibliothek wird aus der Sicherung wiederhergestellt"], "check_for_update": ["Nach Updates suchen", "Neueste Version wird abgefragt"], "assistent_lauf": ["Tour-Assistent arbeitet", "Projekt wird aus Vorlage und Track gebaut"], "schnellvideo_vorschlag": ["Video wird vorbereitet", "Tour wird gelesen"], "schnellvideo_anlegen": ["Video wird angelegt", "Projekt mit Kamerafahrt, Titel und Schlusskarte entsteht"], "schnellvideo_uebernehmen": ["Video wird eingetragen", "Kamerafahrt und Einstellungen kommen ins Projekt"], "datei_speichern_unter": ["Video wird gespeichert", "Die Datei wird an den gewählten Ort gelegt"], "cloud_uebersicht": ["Cloud wird abgefragt", "Was liegt auf deinem Server?"], "cloud_aufraeumen": ["Cloud wird aufgeräumt", "Alte Stände werden entfernt"], "cloud_herunterladen": ["Aus der Cloud laden", "Touren und Projekte werden heruntergeladen"], "cloud_papierkorb_leeren": ["Papierkorb wird geleert", "Alte Einträge werden gelöscht"], "cloud_einrichten": ["Cloud wird eingerichtet", "Server wird vorbereitet"], "cloud_verbinden": ["Cloud wird verbunden", "Verbindung zum Server wird aufgebaut"], "cloud_abgleichen": ["Cloud-Abgleich", "Deine Bibliothek wird mit dem Server abgeglichen"], "fotos_touren": ["Touren werden zugeordnet", "Welche Fotos gehören zu welcher Tour?"], "fotos_einer_tour": ["Fotos der Tour werden geladen", "Alle Aufnahmen im Zeitfenster der Tour"], "fotos_punkte": ["Fotokarte wird aufgebaut", "Aufnahmeorte werden zusammengefasst"], "fotos_abfrage": ["Fotos werden gesucht", "Aufnahmen an dieser Stelle"], "archiv_datei_aufnehmen": ["Tour wird ins Archiv aufgenommen", "Datei wird gelesen und geprüft"], "prepare_bug_report": ["Fehlerbericht wird vorbereitet", "Log und Systemdaten werden gesammelt"], "save_log_to_desktop": ["Log wird gespeichert", "Datei wird auf den Schreibtisch gelegt"], "session_open_for_menge": ["Touren werden geöffnet", "Projekt für alle Touren wird geladen"], "session_open_for_frei": ["Projekt wird geöffnet", "Einstellungen werden geladen"], "playwright_install_chromium": ["Render-Browser wird installiert", "Das dauert einige Minuten"], "bibliothek_umziehen": ["Bibliothek wird verschoben", "Touren, Projekte und Datenbank werden an den neuen Ort kopiert. Das kann einige Minuten dauern — bitte die App nicht schließen."], "bibliothek_festlegen": ["Bibliothek wird eingerichtet", "Der Ordner wird angelegt, vorhandene Daten werden übernommen — bitte die App nicht schließen."], "bibliothek_erneut": ["Bibliothek wird gesucht", "Der Speicherort wird erneut geöffnet — bei Netzlaufwerken kann das dauern"], "bibliothek_zip": ["Bibliothek wird gesichert", "Touren und Projekte werden in eine ZIP-Datei gepackt — das kann einige Minuten dauern"], "cloud_papierkorb": ["Cloud-Papierkorb wird geladen", "Die Einträge werden vom Server abgefragt"], "cloud_papierkorb_eintrag_weg": ["Eintrag wird gelöscht", "Er wird endgültig vom Server entfernt"], "cloud_papierkorb_zurueck": ["Eintrag wird wiederhergestellt", "Die Datei wird vom Server geholt und zurückgelegt"], "fotos_ordner_weg": ["Fotoordner wird entfernt", "Seine Fotos werden aus dem Bestand genommen"], "heightanim_load_gpx": ["Track wird geladen", "Das Höhenprofil wird berechnet"], "install_aufraeumen": ["Installation wird aufgeräumt", "Alte Kopien und Download-Images werden entfernt"], "library_dismiss_all_errors": ["Meldungen werden weggeräumt", "Alle Fehlermeldungen dieser Art werden ausgeblendet"], "library_remove_folder": ["Ordner wird entfernt", "Seine Touren werden aus dem Archiv genommen"], "library_name_quelle": ["Touren werden umbenannt", "Namen kommen jetzt aus der gewählten Quelle"], "library_trash": ["Tour wird entfernt", "Die Datei wandert in den Papierkorb, das Archiv wird aktualisiert"], "photos_from_geotagger": ["Fotos werden übernommen", "Die Fotos aus dem Geotagger werden gelesen"], "photos_load": ["Fotos werden gelesen", "Aufnahmeorte und Vorschaubilder werden geholt"], "projekt_aktivieren": ["Projekt wird geöffnet", "Touren und Einstellungen werden bereitgestellt"], "projekt_exportieren": ["Projekt wird exportiert", "Touren und Projekte werden als .rzproj gepackt"], "projekt_fassung_aktualisieren": ["Projekt wird aktualisiert", "Die neueste Fassung der Touren wird übernommen"], "projekt_frei_anlegen": ["Projekt wird angelegt", "Das leere Projekt wird gespeichert"], "projekt_importieren": ["Projekt wird importiert", "Touren und Projekte aus der Datei werden übernommen"], "projekt_loeschen": ["Projekt wird gelöscht", "Das Projekt wird entfernt"], "projekt_touren_setzen": ["Touren werden hinzugefügt", "Die gewählten Touren kommen ins Projekt"], "projekt_version_setzen": ["Version wird gewechselt", "Das Projekt nutzt jetzt die gewählte Fassung"], "projekte_loeschen": ["Projekte werden gelöscht", "Die ausgewählten Projekte werden entfernt"], "selbst_installieren": ["App wird installiert", "Sie wird in den Programme-Ordner kopiert und startet danach neu — bitte nicht schließen"], "session_create_project": ["Projekt wird angelegt", "Das neue Projekt wird gespeichert"], "session_delete_project": ["Projekt wird gelöscht", "Das Projekt wird entfernt"], "session_open_for_track": ["Projekt wird geladen", "Die Einstellungen der Tour werden geöffnet"], "session_projekte_uebernehmen": ["Projekte werden übertragen", "Alle Projekte ziehen auf die reparierte Tour um"], "tile_cache_clear": ["Kachel-Speicher wird geleert", "Zwischengespeicherte Kartenkacheln werden gelöscht"], "tile_cache_ort": ["Kachel-Speicher zieht um", "Die vorhandenen Kacheln werden verschoben"], "tour_version_daten": ["Version wird gelesen", "Die Kennzahlen der gewählten Fassung werden berechnet"], "tour_version_loeschen": ["Version wird gelöscht", "Die gewählte Fassung der Tour wird entfernt"], "export_current": ["Track wird exportiert", "Der Track wird umgewandelt und gespeichert"]};
  let _warteNr = 0;
  window.rzWarten = function (name, fn, opt) {
    opt = opt || {};
    const de = _WARTE_DE[name] || ["Einen Moment", "Wird bearbeitet …"];
    const id = "warte-" + name + "-" + (++_warteNr);
    start(id, {
      titel: opt.titel || t("warte." + name + ".titel", de[0]),
      text: opt.text || t("warte." + name + ".text", de[1]),
      gesamt: opt.gesamt || 0,
    });
    // 18.09.2026 (Marc: „da müsste stehen, was GPS Studio gerade macht") — solange das Fenster steht, fragt es
    // die Brücke, woran der Aufruf ist (app.py `_vorgang_melden`). Gibt es nichts Genaueres, steht nach 8 s
    // wenigstens, wie lange es schon läuft — dann weiß man: es arbeitet noch.
    const t0 = Date.now() / 1000 - 0.3, grundText = opt.text || t("warte." + name + ".text", de[1]);
    let live = false;
    const takt = setInterval(async () => {
      if (!laeuft(id)) { clearInterval(takt); return; }
      let r = null;
      try { const a = api(); if (a && a.vorgang_stand) r = await a.vorgang_stand(); } catch (_) {}   // warte-ok: Statusabfrage des laufenden Wartefensters
      if (!laeuft(id)) return;
      if (r && r.text && r.t >= t0) {
        live = true;
        schritt(id, { text: r.text, n: r.gesamt > 0 ? r.n : null, gesamt: r.gesamt > 0 ? r.gesamt : undefined });
      } else if (!live) {
        const s = Math.round(Date.now() / 1000 - t0);
        if (s >= 8) schritt(id, { text: grundText + " — " + t("warte.laeuft_seit", "läuft seit {s} s").replace("{s}", s) });
      }
    }, 700);
    const schluss = () => { clearInterval(takt); ende(id); };
    let versprechen;
    try { versprechen = Promise.resolve(fn(id)); }
    catch (e) { schluss(); throw e; }
    return versprechen.then(
      (r) => { schluss(); return r; },
      (e) => { schluss(); throw e; });
  };
})();


/** 13.09.2026 (Echt-App-Test): Datums- und Zahlenformate folgen der App-Sprache, nicht der
 *  Systemsprache — in der spanischen Oberfläche stand „5. Juli 2026". */
function rzSprachCode() {
  try { const a = (typeof i18nMeta === "function") ? i18nMeta().active : null; if (a) return a; } catch (_) {}
  return undefined;
}
window.rzSprachCode = rzSprachCode;


/** 25.09.2026 (Beta-Tester Windows, v0.9.722: „Estadísticas totales — die Felder lassen sich am
 *  ⠿ nicht ziehen", Video: nichts bewegt sich; Klicktest RR-04: Reiseroute-Stationen ebenso).
 *  Alle ⠿-Listen hingen an HTML5-Drag&Drop. Die Windows-WebView (WebView2) startet mit
 *  `AllowExternalDrop=False` (app.py) — das schaltet dort auch das interne Ziehen ab, und in
 *  WebKit kam die Geste im Test ebenfalls nicht zuverlässig an. Dieser Helfer sortiert mit
 *  Pointer-Ereignissen: Maus/Finger am Griff drücken → die Zeile folgt dem Zeiger, die anderen
 *  rücken live nach; Loslassen setzt, Esc bricht ab. Dazu je Zeile ▲▼ als Rückfall (und für
 *  die Tastatur): Knöpfe mit `data-rz-sort="hoch"` / `"runter"` in der Zeile.
 *
 *    rzSortierbar(container, { zeile: ".x-row", griff: ".x-handle", onEnde(von, nach, zeile) })
 *
 *  Die Zeile wird im DOM schon verschoben; `onEnde` bekommt die Positionen unter den
 *  Geschwister-Zeilen (von → nach, wie `splice(von, 1)` + `splice(nach, 0, x)`). Wer die Liste
 *  danach neu zeichnet, darf das. Zeilen mit Klasse `unavail` oder `data-sort-aus` bleiben
 *  stehen. Mehrfacher Aufruf (nach innerHTML-Neuaufbau) aktualisiert nur die Optionen. */
function rzSortierbar(container, opts) {
  if (!container) return;
  container.__rzSortOpts = Object.assign({ zeile: null, griff: null, onEnde: null }, opts || {});
  if (container.__rzSortierbar) return;
  container.__rzSortierbar = true;
  const O = () => container.__rzSortOpts;
  const gesperrt = (r) => !r || r.classList.contains("unavail") || r.hasAttribute("data-sort-aus");
  const geschwister = (r) => Array.from(r.parentElement ? r.parentElement.children : [])
    .filter((x) => x.matches && x.matches(O().zeile));
  const melden = (von, nach, row) => {
    // Pfeile an den neuen Rändern sperren/freigeben (falls die Liste nicht neu gezeichnet wird).
    try {
      const l = geschwister(row);
      l.forEach((r, k) => {
        const h = r.querySelector('[data-rz-sort="hoch"]'), d = r.querySelector('[data-rz-sort="runter"]');
        if (h) h.disabled = (k === 0);
        if (d) d.disabled = (k === l.length - 1);
      });
    } catch (_) {}
    try { if (typeof O().onEnde === "function") O().onEnde(von, nach, row); }
    catch (e) { try { applog && applog("warn", "[sortieren] " + e); } catch (_) {} }
  };
  const scrollEltern = (el) => {
    for (let p = el && el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p).overflowY;
      if ((s === "auto" || s === "scroll") && p.scrollHeight > p.clientHeight) return p;
    }
    return null;
  };
  let zug = null;

  const ende = (abbrechen) => {
    const z = zug; zug = null;
    if (!z) return;
    window.removeEventListener("pointermove", bewegen, true);
    window.removeEventListener("pointerup", loslassen, true);
    window.removeEventListener("pointercancel", abbruch, true);
    window.removeEventListener("keydown", taste, true);
    try { z.griff.releasePointerCapture && z.griff.releasePointerCapture(z.id); } catch (_) {}
    z.row.style.transform = "";
    z.row.classList.remove("rz-sort-zieht");
    document.body.classList.remove("rz-sortiert");
    if (!z.bewegt) return;
    if (abbrechen) {
      try { z.eltern.insertBefore(z.row, z.naechster && z.naechster.parentElement === z.eltern ? z.naechster : null); } catch (_) {}
      return;
    }
    const nach = geschwister(z.row).indexOf(z.row);
    if (nach >= 0 && nach !== z.von) melden(z.von, nach, z.row);
  };
  const bewegen = (e) => {
    const z = zug;
    if (!z || e.pointerId !== z.id) return;
    if (!z.bewegt && Math.abs(e.clientY - z.startY) < 4) return;
    e.preventDefault();
    if (!z.bewegt) {
      z.bewegt = true;
      z.row.classList.add("rz-sort-zieht");
      document.body.classList.add("rz-sortiert");
    }
    // Ziel: vor die erste andere Zeile, deren Mitte unter dem Zeiger liegt.
    const andere = geschwister(z.row).filter((r) => r !== z.row && !gesperrt(r));
    let vor = null;
    for (const r of andere) {
      const b = r.getBoundingClientRect();
      if (e.clientY < b.top + b.height / 2) { vor = r; break; }
    }
    if (vor) { if (z.row.nextElementSibling !== vor) z.eltern.insertBefore(z.row, vor); }
    else if (andere.length) {
      const letzte = andere[andere.length - 1];
      if (letzte.nextSibling !== z.row) z.eltern.insertBefore(z.row, letzte.nextSibling);
    }
    // Die Zeile folgt dem Zeiger (nach dem Umhängen neu gemessen).
    z.row.style.transform = "";
    const oben = z.row.getBoundingClientRect().top;
    z.row.style.transform = `translateY(${Math.round(e.clientY - z.greifY - oben)}px)`;
    // Am Rand der Seitenleiste mitrollen.
    if (z.scroll) {
      const b = z.scroll.getBoundingClientRect();
      if (e.clientY < b.top + 28) z.scroll.scrollTop -= 14;
      else if (e.clientY > b.bottom - 28) z.scroll.scrollTop += 14;
    }
  };
  const loslassen = (e) => { if (zug && e.pointerId === zug.id) ende(false); };
  const abbruch = (e) => { if (zug && e.pointerId === zug.id) ende(true); };
  const taste = (e) => { if (zug && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); ende(true); } };

  container.addEventListener("pointerdown", (e) => {
    if (zug || e.button !== 0 || !O().griff || !O().zeile) return;
    const griff = e.target && e.target.closest ? e.target.closest(O().griff) : null;
    if (!griff || !container.contains(griff)) return;
    const row = griff.closest(O().zeile);
    if (!row || gesperrt(row) || !container.contains(row)) return;
    e.preventDefault();            // keine Textauswahl, kein natives Ziehen
    const liste = geschwister(row);
    zug = { row, griff, id: e.pointerId, von: liste.indexOf(row), eltern: row.parentElement,
            naechster: row.nextSibling, startY: e.clientY,
            greifY: e.clientY - row.getBoundingClientRect().top,
            bewegt: false, scroll: scrollEltern(container) };
    try { griff.setPointerCapture && griff.setPointerCapture(e.pointerId); } catch (_) {}
    window.addEventListener("pointermove", bewegen, true);
    window.addEventListener("pointerup", loslassen, true);
    window.addEventListener("pointercancel", abbruch, true);
    window.addEventListener("keydown", taste, true);
  });
  // Ein Griff ist kein Ziehpunkt für den Browser (Bild-/Link-Ziehen, alte draggable-Reste).
  container.addEventListener("dragstart", (e) => {
    if (e.target && e.target.closest && e.target.closest(O().griff)) e.preventDefault();
  });
  // ▲▼ — eine Position hoch/runter.
  container.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest("[data-rz-sort]") : null;
    if (!b || !container.contains(b)) return;
    const row = b.closest(O().zeile);
    if (!row || gesperrt(row)) return;
    e.preventDefault(); e.stopPropagation();
    const liste = geschwister(row), von = liste.indexOf(row);
    const um = b.getAttribute("data-rz-sort") === "hoch" ? -1 : 1;
    let nach = von + um;
    while (nach >= 0 && nach < liste.length && gesperrt(liste[nach])) nach += um;
    if (von < 0 || nach < 0 || nach >= liste.length) return;
    row.parentElement.insertBefore(row, um < 0 ? liste[nach] : liste[nach].nextSibling);
    melden(von, nach, row);
  });
}
window.rzSortierbar = rzSortierbar;

/** Die zwei kleinen Pfeil-Knöpfe für rzSortierbar (HTML). `i`/`n` sperren oben/unten. */
function rzSortPfeile(i, n) {
  const hoch = (typeof t === "function") ? t("sort.hoch", "Nach oben") : "Nach oben";
  const runter = (typeof t === "function") ? t("sort.runter", "Nach unten") : "Nach unten";
  return `<button type="button" class="rz-sort-pfeil" data-rz-sort="hoch" title="${hoch}" aria-label="${hoch}"${i <= 0 ? " disabled" : ""}>▲</button>`
       + `<button type="button" class="rz-sort-pfeil" data-rz-sort="runter" title="${runter}" aria-label="${runter}"${(n != null && i >= n - 1) ? " disabled" : ""}>▼</button>`;
}
window.rzSortPfeile = rzSortPfeile;


/** 25.09.2026 (Klicktest S-10): API-Schlüssel standen in den Einstellungen im Klartext.
 *  Jedes `input.rz-schluessel` wird verdeckt und bekommt einen Knopf
 *  „Anzeigen"/„Verbergen". Mehrfacher Aufruf ist harmlos.
 *  25.09.2026 (Klicktest S-10, zweiter Lauf) — nur Punkte per `-webkit-text-security`
 *  reichten nicht: die Bedienungshilfen (Accessibility) bekamen den Wert trotzdem im
 *  Klartext. Jetzt echtes `type="password"` (verdeckt auch für VoiceOver & Co.),
 *  „Anzeigen" schaltet auf `type="text"`. `autocomplete="off"` + die Ignorier-Merkmale
 *  der Passwortmanager, damit niemand anbietet, den Schlüssel als Passwort zu sichern. */
function rzSchluesselFelder(wurzel) {
  (wurzel || document).querySelectorAll("input.rz-schluessel").forEach((inp) => {
    if (inp.dataset.verdeckt) return;
    inp.dataset.verdeckt = "1";
    inp.classList.add("ist-verdeckt");
    try { inp.type = "password"; } catch (_) {}
    inp.setAttribute("autocomplete", "off");
    inp.setAttribute("data-lpignore", "true");
    inp.setAttribute("data-1p-ignore", "");
    const zeile = document.createElement("div");
    zeile.className = "rz-schluessel-zeile";
    inp.parentNode.insertBefore(zeile, inp);
    zeile.appendChild(inp);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-small rz-schluessel-zeigen";
    const beschriften = () => {
      const zu = inp.classList.contains("ist-verdeckt");
      b.textContent = zu ? t("settings.key.zeigen", "👁 Anzeigen") : t("settings.key.verbergen", "Verbergen");
      b.setAttribute("aria-pressed", zu ? "false" : "true");
    };
    b.addEventListener("click", (e) => {
      e.preventDefault();
      const zu = !inp.classList.toggle("ist-verdeckt");
      try { inp.type = zu ? "text" : "password"; } catch (_) {}
      beschriften();
    });
    beschriften();
    zeile.appendChild(b);
  });
}
window.rzSchluesselFelder = rzSchluesselFelder;

/* ──────────────────────────────────────────────────────────────────────────
 * Bäume „📅 Nach Datum" und „📁 Nach Ordner" für die Seitenleiste (04.10.2026)
 *
 * Gemeinsam für den Foto-Bestand (ui/js/fotos.js) und das Touren-Archiv (modules/library/ui/module.js) — Marc:
 * „dort einfach genau gleich wie bei Fotos … also auch Ordner und Datum". Hier liegt nur das, was beide gleich
 * machen: Baum bauen, Zeilen zeichnen, was ein Klick bedeutet. Laden, Filter setzen und Neuladen macht jeder selbst.
 * Zeilen tragen data-dbauf/data-dbwahl (Datum) bzw. data-obauf/data-obwahl (Ordner); Klassen .foto-db-* (CSS im
 * Archiv-Modul).
 *
 * Klick-Regel (Marc: „auf eine Jahreszahl oder einen Monat klicken soll das auf- oder zuklappen, wie bei den kleinen
 * Pfeilen"): Knoten mit Kindern klappen um — aufklappen zeigt den Zeitraum/Ordner, zuklappen hebt eine Auswahl darin
 * auf. Blätter (Tag, Ordner ohne Unterordner) werden gewählt bzw. wieder abgewählt.
 * ────────────────────────────────────────────────────────────────────────── */
window.rzBaum = (function () {
  const T = (k, f) => (typeof t === "function" ? t(k, f) : f);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (n) => { try { return Number(n || 0).toLocaleString(sprache()); } catch (_) { return String(n || 0); } };
  function sprache() { try { return (typeof i18nMeta === "function" && i18nMeta().active) || undefined; } catch (_) { return undefined; } }
  function monatName(jahr, monat) {
    try { return new Intl.DateTimeFormat(sprache(), { month: "long" }).format(new Date(jahr, monat - 1, 1)); }
    catch (_) { return String(monat); }
  }
  function tagName(tag) {
    const [y, m, d] = tag.split("-").map(Number);
    try { return new Intl.DateTimeFormat(sprache(), { weekday: "long", day: "numeric", month: "long" }).format(new Date(y, m - 1, d)); }
    catch (_) { return tag; }
  }
  /** „2026" → ganzes Jahr, „2026-03" → ganzer März, „2026-03-04" → der Tag. */
  function zeitraum(k) {
    if (k.length === 4) return [k + "-01-01", k + "-12-31"];
    if (k.length === 7) { const [y, m] = k.split("-").map(Number); const letzter = new Date(y, m, 0).getDate(); return [k + "-01", k + "-" + String(letzter).padStart(2, "0")]; }
    return [k, k];
  }
  /** Text eines Zeitraums für den Chip: „März 2026", „Mittwoch, 4. März 2026", „2026". */
  function datumText(v, b) {
    if (!v || !b) return "";
    if (v === b) return tagName(v) + " " + v.slice(0, 4);
    if (v.slice(5) === "01-01" && b.slice(5) === "12-31" && v.slice(0, 4) === b.slice(0, 4)) return v.slice(0, 4);
    if (v.slice(0, 7) === b.slice(0, 7) && v.endsWith("-01")) { const [y, m] = v.split("-").map(Number); return monatName(y, m) + " " + y; }
    // 12.10.2026 (Shift-Klick) — freier Zeitraum lesbar: „3.–7. März 2026“, „28. Februar – 2. März 2026“
    try {
      const f = new Intl.DateTimeFormat(sprache(), { day: "numeric", month: "long", year: "numeric" });
      const d = (x) => { const [y, m, t] = x.split("-").map(Number); return new Date(y, m - 1, t); };
      if (f.formatRange) return f.formatRange(d(v), d(b));
    } catch (_) {}
    return v + " – " + b;
  }
  function kopfHtml(id, offen, icon, text) {
    return `<button class="lib-nav-title foto-db-kopf" type="button" id="${id}" aria-expanded="${offen}">
        <span class="foto-db-pfeil">${offen ? "▾" : "▸"}</span> ${icon} ${esc(text)}</button>`;
  }
  function zeileHtml(attrAuf, attrWahl, key, klasse, einzug, text, n, hatKinder, auf, an, titel) {
    return `<div class="foto-db-zeile ${klasse}${an ? " is-on" : ""}"${einzug ? ` style="padding-left:${einzug}px"` : ""} data-db="${esc(key)}">
        ${hatKinder ? `<button class="foto-db-auf" type="button" ${attrAuf}="${esc(key)}" aria-expanded="${auf}" aria-label="${esc(auf ? T("fotos.db_zu", "Zuklappen") : T("fotos.db_auf", "Aufklappen"))}">${auf ? "▾" : "▸"}</button>` : `<span class="foto-db-auf-leer"></span>`}
        <button class="foto-db-wahl" type="button" ${attrWahl}="${esc(key)}" title="${esc(titel)}">
          <span class="foto-db-txt">${esc(text)}</span><span class="lib-nav-count">${num(n)}</span></button>
      </div>`;
  }

  /** Datum: Zeilen Jahr → Monat → Tag. `tage` = [{tag, n}], `offen` = Set der aufgeklappten Schlüssel,
      `von`/`bis` = aktiver Filter. */
  function datumHtml(tage, offen, von, bis) {
    const baum = new Map();
    for (const t of tage || []) {
      const y = t.tag.slice(0, 4), m = t.tag.slice(0, 7);
      if (!baum.has(y)) baum.set(y, { n: 0, monate: new Map() });
      const J = baum.get(y); J.n += t.n;
      if (!J.monate.has(m)) J.monate.set(m, { n: 0, tage: [] });
      const M = J.monate.get(m); M.n += t.n; M.tage.push(t);
    }
    // 12.10.2026 (Marc: „mit Shift mehrere Zeilen auswählen“) — markiert ist jede Zeile, die ganz im Zeitraum liegt, deren
    // Eltern-Zeile aber nicht (Monat März statt aller 31 Tage); eine Zeile, die nur teilweise drinliegt, bekommt is-teil
    const drin = (k) => { if (!von || !bis) return false; const [v, b] = zeitraum(k); return v >= von && b <= bis; };
    const teil = (k) => { if (!von || !bis) return false; const [v, b] = zeitraum(k); return v <= bis && b >= von; };
    const tip = (stufe) => (stufe < 3 ? T("fotos.db_zeigen_klappen", "Auf- oder zuklappen und diesen Zeitraum zeigen") : T("fotos.db_zeigen", "Nur diesen Zeitraum zeigen"))
      + "\n" + T("fotos.db_shift", "⇧-Klick: Zeitraum bis hierher erweitern");
    const z = [];
    for (const y of [...baum.keys()].sort().reverse()) {
      const J = baum.get(y);
      const yAn = drin(y);
      z.push(zeileHtml("data-dbauf", "data-dbwahl", y, "foto-db-s1" + (!yAn && teil(y) ? " is-teil" : ""), 0, y, J.n, true, offen.has(y), yAn, tip(1)));
      if (!offen.has(y)) continue;
      for (const m of [...J.monate.keys()].sort()) {
        const M = J.monate.get(m), [yy, mm] = m.split("-").map(Number);
        const mAn = !yAn && drin(m);
        z.push(zeileHtml("data-dbauf", "data-dbwahl", m, "foto-db-s2" + (!yAn && !mAn && teil(m) ? " is-teil" : ""), 0, monatName(yy, mm), M.n, true, offen.has(m), mAn, tip(2)));
        if (!offen.has(m)) continue;
        for (const t of M.tage) z.push(zeileHtml("data-dbauf", "data-dbwahl", t.tag, "foto-db-s3", 0, tagName(t.tag), t.n, false, false, !yAn && !mAn && drin(t.tag), tip(3)));
      }
    }
    return z.join("");
  }
  /** Klick auf eine Datumszeile → neuer Filter {von, bis, anker} (von null = keiner); `offen` wird angepasst.
      `art.shift` + `art.anker` (die zuletzt normal angeklickte Zeile): Zeitraum vom Anker bis hier, wie im Finder —
      klappt nichts um, der Anker bleibt (12.10.2026). */
  function datumKlick(k, offen, von, bis, art) {
    const [v, b] = zeitraum(k);
    if (art && art.shift && art.anker && von) {
      const [a1, a2] = zeitraum(art.anker);
      return { von: a1 < v ? a1 : v, bis: a2 > b ? a2 : b, anker: art.anker };
    }
    const r = datumKlickEinzeln(k, offen, von, bis, v, b);
    r.anker = (r.von === v && r.bis === b) ? k : (r.von ? (art && art.anker) || null : null);
    return r;
  }
  function datumKlickEinzeln(k, offen, von, bis, v, b) {
    if (k.length < 10 && offen.has(k)) {
      offen.delete(k);
      [...offen].forEach(o => { if (o.startsWith(k + "-")) offen.delete(o); });
      return (von && String(von).startsWith(k)) ? { von: null, bis: null } : { von, bis };
    }
    if (von === v && bis === b) return { von: null, bis: null };
    if (k.length < 10) { offen.add(k); if (k.length === 7) offen.add(k.slice(0, 4)); }
    return { von: v, bis: b };
  }

  function sep(p) { return (p.includes("\\") && !p.includes("/")) ? "\\" : "/"; }
  // Audit C-5: Wurzel mit Trennzeichen am Ende (Windows-Laufwerk `D:\`, `/Volumes/Fotos/`) — sonst war der Baum leer
  function unter(p, oben) { return p === oben || (/[\\/]$/.test(oben) ? p.startsWith(oben) : p.startsWith(oben + sep(oben))); }
  function verbinden(a, s, teil) { return /[\\/]$/.test(a) ? a + teil : a + s + teil; }
  /** Ordner: `daten` = {wurzeln: [Pfad], verz: [[Verzeichnis, n], …]} → Knoten mit Summe inkl. Unterordnern. */
  function ordnerKnoten(daten) {
    const raus = [];
    for (const w of (daten && daten.wurzeln) || []) {
      const s = sep(w);
      const knoten = { pfad: w, name: "", n: 0, kinder: new Map() };
      for (const [d, n] of (daten.verz || [])) {
        if (!unter(d, w)) continue;
        knoten.n += n;
        let k = knoten;
        for (const teil of d.slice(w.length).split(s).filter(Boolean)) {
          if (!k.kinder.has(teil)) k.kinder.set(teil, { pfad: verbinden(k.pfad, s, teil), name: teil, n: 0, kinder: new Map() });
          k = k.kinder.get(teil);
          k.n += n;
        }
      }
      raus.push(knoten);
    }
    return raus;
  }
  /** Zeilen des Ordnerbaums; `wurzelText(pfad)` liefert den Namen einer Wurzel. Leere Wurzeln bleiben weg. */
  function ordnerHtml(daten, offen, aktiv, wurzelText) {
    const z = [];
    const sortiert = (m) => [...m.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
    const zeile = (k, tiefe, text) => {
      const hatKinder = k.kinder.size > 0, auf = offen.has(k.pfad);
      z.push(zeileHtml("data-obauf", "data-obwahl", k.pfad, tiefe ? "" : "foto-db-s1", Math.min(tiefe, 8) * 12, text, k.n, hatKinder, auf, aktiv === k.pfad, k.pfad));
      if (hatKinder && auf) for (const c of sortiert(k.kinder)) zeile(c, tiefe + 1, c.name);
    };
    for (const w of ordnerKnoten(daten)) if (w.n) zeile(w, 0, wurzelText(w.pfad));
    return z.join("");
  }
  /** Klick auf eine Ordnerzeile → neuer aktiver Ordner (null = keiner); `offen` wird angepasst. */
  function ordnerKlick(k, hatKinder, offen, aktiv) {
    if (hatKinder && offen.has(k)) {
      offen.delete(k);
      [...offen].forEach(o => { if (o !== k && unter(o, k)) offen.delete(o); });
      return (aktiv && unter(aktiv, k)) ? null : aktiv;
    }
    if (!hatKinder && aktiv === k) return null;
    if (hatKinder) offen.add(k);
    return k;
  }
  /** „Fotos › 2024 › Island": Wurzelname plus Unterordner — für den Chip in der Leiste. */
  function ordnerText(pfad, wurzeln, wurzelText) {
    const w = (wurzeln || []).filter(x => unter(pfad, x)).sort((a, b) => b.length - a.length)[0];
    if (!w) return pfad.split(/[\\/]/).filter(Boolean).slice(-3).join(" › ");
    return [wurzelText(w)].concat(pfad.slice(w.length).split(/[\\/]/).filter(Boolean)).join(" › ");
  }
  /** Gemerkte Auf/Zu-Zustände (localStorage, je Gerät). */
  function offenLaden(schluessel) {
    try { return new Set(JSON.parse(localStorage.getItem(schluessel) || "[\"wurzel\"]")); } catch (_) { return new Set(["wurzel"]); }
  }
  function offenMerken(schluessel, offen) { try { localStorage.setItem(schluessel, JSON.stringify([...offen])); } catch (_) {} }

  return { kopfHtml, datumHtml, datumKlick, datumText, zeitraum, monatName, tagName,
           ordnerHtml, ordnerKlick, ordnerKnoten, ordnerText, unter, offenLaden, offenMerken };
})();

/** 05.10.2026 (Farbkonzept „Nachtkarte“) — eine Farbe aus dem Farbschema (CSS-Variable) als festen Wert, für
 *  Kartenebenen (MapLibre/Mapbox verstehen kein var(--…)). Nur für OBERFLÄCHEN-Farben (Auswahl, Werkzeug-Track) —
 *  Video- und Exportfarben bleiben im Projekt. */
function rzFarbe(name, ersatz) {
  try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || ersatz; } catch (_) { return ersatz; }
}
window.rzFarbe = rzFarbe;

/* 09.10.2026 (Marc: „20 oder 30 lustige Sätze …, die kommen, wenn ihr irgendwo wartet … random ein lustiger Satz
   drunter“) — Wartesprüche. Ein Wächter schaut jede Sekunde nach sichtbaren Ladekringeln (`.ass-spinner`, `.spinner`)
   und Warte-Fenstern (`.rz-status`). Läuft einer länger als RZ_SPRUCH_NACH_MS, kommt darunter ein zufälliger Spruch;
   bei langen Wartezeiten wechselt er alle RZ_SPRUCH_WECHSEL_MS. Verschwindet der Kringel, geht der Spruch mit.
   Nicht in Knöpfen, Menüs, der schmalen Seitenleiste oder mit `data-kein-spruch`; nie im Render.
   09.10.2026 nachmittags (Marc: „bei den Medien rechts unten brauchen wir die nicht … und generell sollten sie gar nicht
   so schnell ändern“): nicht im Hintergrund-Kasten unten rechts (#rz-status-box), Wechsel erst nach einer Minute, und
   baut sich eine Anzeige neu auf, bleibt ihr Spruch (gemerkt je Platz, 2 min). */
const RZ_SPRUCH_N = 30, RZ_SPRUCH_NACH_MS = 3000, RZ_SPRUCH_WECHSEL_MS = 60000, RZ_SPRUCH_MERKEN_MS = 120000;
const _rzSpruchJePlatz = new Map();       // Platz-Schlüssel → { text, seit, zuletzt }
let _rzSpruchLetzter = -1;
function rzWarteSpruch() {
  let i = Math.floor(Math.random() * RZ_SPRUCH_N);
  if (i === _rzSpruchLetzter) i = (i + 1) % RZ_SPRUCH_N;
  _rzSpruchLetzter = i;
  return t("wartespruch." + String(i + 1).padStart(2, "0"), "Gut Ding will Weile haben.");
}
const _rzSpruchSeit = new WeakMap();      // Kringel/Fenster → seit wann sichtbar
const _rzSprueche = new Set();            // gesetzte Spruch-Elemente (mit ._quelle)
function _rzSpruchPlatz(q) {
  // Wohin der Spruch kommt: beim Warte-Fenster unter den Text, sonst unter die Zeile mit dem Kringel
  if (q.closest("#rz-status-box")) return null;           // Hintergrund-Kasten unten rechts: dort nicht
  if (q.classList.contains("rz-status")) return q.querySelector(".rz-status-text");
  if (q.closest("button, .lib-ctxmenu, .ts-menue, .lib-nav-count, .lib-nav, .foto-nav, [data-kein-spruch]")) return null;
  const zeile = q.parentElement;
  if (!zeile || zeile === document.body) return null;
  const breite = (zeile.parentElement || zeile).getBoundingClientRect().width;
  return breite >= 240 ? zeile : null;
}
function _rzSpruchTick() {
  const jetzt = Date.now();
  // erst aufräumen: Quelle weg oder unsichtbar → Spruch weg
  for (const s of [..._rzSprueche]) {
    const q = s._quelle;
    if (!q || !q.isConnected || !q.getClientRects().length || !s.isConnected) { s.remove(); _rzSprueche.delete(s); if (q) q._rzSpruch = null; }
  }
  if (document.body.classList.contains("rz-render-mode")) return;
  document.querySelectorAll(".ass-spinner, .spinner, .rz-status").forEach(q => {
    if (!q.getClientRects().length) { _rzSpruchSeit.delete(q); return; }
    if (!_rzSpruchSeit.has(q)) { _rzSpruchSeit.set(q, jetzt); return; }
    const s = q._rzSpruch;
    if (s) {
      const m = _rzSpruchJePlatz.get(s._platz);
      if (jetzt - s._seit > RZ_SPRUCH_WECHSEL_MS) { s.textContent = rzWarteSpruch(); s._seit = jetzt; if (m) { m.text = s.textContent; m.seit = jetzt; } }
      if (m) m.zuletzt = jetzt;
      return;
    }
    if (jetzt - _rzSpruchSeit.get(q) < RZ_SPRUCH_NACH_MS) return;
    // ein Fenster/Abschnitt mit mehreren Kringeln bekommt nur einen Spruch
    if (q.closest(".rz-status") && !q.classList.contains("rz-status")) return;
    const platz = _rzSpruchPlatz(q);
    if (!platz || (platz.nextElementSibling && platz.nextElementSibling.classList.contains("rz-wartespruch"))) return;
    const el = document.createElement("div");
    el.className = "rz-wartespruch";
    // derselbe Platz (Dialog/Fenster mit id) behält seinen Spruch, auch wenn sich die Anzeige neu aufbaut
    const halter = q.closest("[id]"), platzKey = (halter ? halter.id : "") + "|" + (platz.className || platz.tagName);
    const alt = _rzSpruchJePlatz.get(platzKey);
    const weiter = alt && jetzt - alt.zuletzt < RZ_SPRUCH_MERKEN_MS;
    el.textContent = weiter ? alt.text : rzWarteSpruch();
    el._quelle = q; el._seit = weiter ? alt.seit : jetzt; el._platz = platzKey;
    _rzSpruchJePlatz.set(platzKey, { text: el.textContent, seit: el._seit, zuletzt: jetzt });
    // Ausrichtung der Zeile übernehmen (zentrierte Ladezeilen) und deren großen Innenabstand unten überbrücken
    try {
      const cs = getComputedStyle(platz);
      if (cs.textAlign === "center" || cs.justifyContent === "center") el.style.textAlign = "center";
      const pb = parseFloat(cs.paddingBottom) || 0;
      if (pb > 12) el.style.marginTop = -(pb - 8) + "px";
    } catch (_) {}
    platz.insertAdjacentElement("afterend", el);
    q._rzSpruch = el;
    _rzSprueche.add(el);
  });
}
// nur im Browser — util.js läuft in Tests auch unter Node (Rechen-Vergleiche), dort hielte der Takt den Prozess ewig am Leben
if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
  setInterval(() => { try { _rzSpruchTick(); } catch (_) {} }, 1000);
}
window.rzWarteSpruch = rzWarteSpruch;

/* 09.10.2026 — Kartenbild einer Tour im Archiv-Stil (Marc: Touren als Zeilen mit Kartenbild, „Nachtkarte als Archiv-
   Standard“). Die alten Kartenbilder entstehen in Python aus Satellitenkacheln; die Archiv-Karte (OpenFreeMap-Nacht …)
   gibt es nur als Vektorkarte im Browser — darum zeichnet EINE versteckte Karte die Bilder nacheinander (Linie türkis mit
   Kontur, Start Koralle, Ziel türkis) und gibt ein JPEG zurück. Aufrufer legen es ab (library_kartenbild_speichern). */
const _rzKb = { map: null, lib: null, stil: "", w: 0, h: 0, kette: Promise.resolve(), box: null };
function rzKartenbild(geom, opt) {
  const job = _rzKb.kette.then(() => _rzKartenbildZeichnen(geom, opt || {})).catch(() => null);
  _rzKb.kette = job.then(() => {}, () => {});
  return job;
}
function rzKartenbildWeg() {
  if (_rzKb.map) { try { _rzKb.map.remove(); } catch (_) {} }
  if (_rzKb.box) _rzKb.box.remove();
  Object.assign(_rzKb, { map: null, lib: null, stil: "", box: null });
}
function _rzKbWarten(map, ereignis, ms) {
  return new Promise((ok) => { let fertig = false; const t = setTimeout(() => { if (!fertig) { fertig = true; ok(false); } }, ms);
    map.once(ereignis, () => { if (!fertig) { fertig = true; clearTimeout(t); ok(true); } }); });
}
async function _rzKartenbildZeichnen(geom, opt) {
  const linie = (geom || []).filter(c => Array.isArray(c) && isFinite(c[0]) && isFinite(c[1]));
  if (linie.length < 2 || typeof createMap !== "function") return null;
  const stil = opt.stil || ((typeof rzArchivStil === "function") ? rzArchivStil() : mapDefaultStyle());
  const w = opt.w || 340, h = opt.h || 200;
  if (!_rzKb.map || _rzKb.stil !== stil || _rzKb.w !== w || _rzKb.h !== h) {
    rzKartenbildWeg();
    const box = document.createElement("div");
    box.style.cssText = `position:fixed;left:-${w + 500}px;top:0;width:${w}px;height:${h}px;pointer-events:none;`;
    box.setAttribute("aria-hidden", "true");
    document.body.appendChild(box);
    const c = createMap({ container: box, styleKey: stil, common: { center: linie[0], zoom: 10, interactive: false,
      attributionControl: false, fadeDuration: 0, pixelRatio: 2, preserveDrawingBuffer: true,
      canvasContextAttributes: { preserveDrawingBuffer: true } } });
    Object.assign(_rzKb, { map: c.map, lib: c.lib, stil, w, h, box });
    if (!(c.map.isStyleLoaded && c.map.isStyleLoaded())) await _rzKbWarten(c.map, "load", 15000);
    const m = c.map, leer = { type: "FeatureCollection", features: [] };
    m.addSource("kb-linie", { type: "geojson", data: leer });
    m.addSource("kb-punkte", { type: "geojson", data: leer });
    m.addLayer({ id: "kb-rand", type: "line", source: "kb-linie", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#0f1a20", "line-width": 5, "line-opacity": 0.6 } });
    m.addLayer({ id: "kb-strich", type: "line", source: "kb-linie", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#48d6c4", "line-width": 2.6 } });
    m.addLayer({ id: "kb-punkt", type: "circle", source: "kb-punkte", paint: { "circle-radius": 4.2, "circle-color": ["get", "farbe"], "circle-stroke-color": "#151b22", "circle-stroke-width": 1.6 } });
  }
  const m = _rzKb.map, lib = _rzKb.lib;
  m.getSource("kb-linie").setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: linie } });
  const a = linie[0], z = linie[linie.length - 1];
  m.getSource("kb-punkte").setData({ type: "FeatureCollection", features: [
    { type: "Feature", properties: { farbe: "#48d6c4" }, geometry: { type: "Point", coordinates: z } },
    { type: "Feature", properties: { farbe: "#ff896b" }, geometry: { type: "Point", coordinates: a } }] });
  const b = new lib.LngLatBounds(); linie.forEach(c => b.extend(c));
  m.fitBounds(b, { padding: Math.round(Math.min(w, h) * 0.12), maxZoom: 14, duration: 0 });
  await _rzKbWarten(m, "idle", 9000);
  try { return m.getCanvas().toDataURL("image/jpeg", 0.86); } catch (_) { return null; }
}
window.rzKartenbild = rzKartenbild;
window.rzKartenbildWeg = rzKartenbildWeg;

/* 09.10.2026 (Marc: „Wären jetzt auch die bearbeiteten Bilder im Animator und wo man eben Bilder überall benutzt?“) —
   Stempel der bearbeiteten Fotos (Pfad → Fingerabdruck des Rezepts). Der Animator merkt sich am Foto-Schild, unter
   welchem Stempel sein Bild entstand (`thumb_rz`), und holt es neu, wenn er nicht mehr passt — auch in älteren Projekten.
   Nach jedem Bearbeiten: Ereignis „rz-rezept-geaendert“ → neu laden → „rz-rezept-stempel“. */
window.__rzRezeptStempel = window.__rzRezeptStempel || {};
let _rzStempelErst = null;
function rzRezeptStempelLaden() {
  const p = (async () => {
    try {
      const r = await api().fotos_rezept_stempel();   // warte-ok: Hintergrund, eine Abfrage
      if (r && r.ok) window.__rzRezeptStempel = r.stempel || {};
    } catch (_) {}
    window.dispatchEvent(new CustomEvent("rz-rezept-stempel"));
  })();
  if (!_rzStempelErst) _rzStempelErst = p;
  return p;
}
/** Promise: die Stempel sind (einmal) geladen — Schild-Bilder warten darauf, damit kein veraltetes Bild ins Video kommt. */
function rzRezeptStempelBereit() {
  if (!_rzStempelErst) rzRezeptStempelLaden();
  return Promise.race([_rzStempelErst, new Promise(r => setTimeout(r, 4000))]);
}
window.rzRezeptStempelLaden = rzRezeptStempelLaden;
window.rzRezeptStempelBereit = rzRezeptStempelBereit;
window.addEventListener("rz-rezept-geaendert", () => { rzRezeptStempelLaden(); });

/* ── 18.11.2026 — Laufpfeile auf Linien (MapLibre) ────────────────────────────────────────────────────────────────────
 * Nutzer (Web-Karten auf der eigenen Seite): „Manchmal wäre es nützlich auf dem Track einen Richtungspfeil zu sehen,
 * der anzeigt, in welcher Richtung man den Track gegangen ist … an- und abschaltbar?“ — Web-Karte hat ihn (Leaflet,
 * modules/web-karte rzPfeile). Marc: auch in Tour-Map, Archiv-Karte und GPX-Inspektor. Gleicher Look: weiß gefüllter
 * Pfeil, Rand in der Linienfarbe, zeigt in Zeichenrichtung der Linie (MapLibre dreht Symbole mit „symbol-placement: line“
 * entlang der Linie). `rzPfeileSetzen(map, linienId, an, opt)` legt/entfernt die Symbolebene `<linienId>-pfeile` direkt
 * über der Linie (gleiche Quelle, gleicher Filter). opt: breite (px, Linienbreite), farbe (überschreibt die Linienfarbe),
 * abstand (px), deckkraft. */
function _rzPfeilLinieBild() {
  const d = 2, w = 30 * d, h = 22 * d;   // Rand für den Saum (SDF-Halo)
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.translate(w / 2, h / 2);
  g.fillStyle = "#fff";
  g.beginPath();
  g.moveTo(9 * d, 0);            // Spitze (zeigt nach rechts = Zeichenrichtung der Linie)
  g.lineTo(-7 * d, -7 * d);
  g.lineTo(-3 * d, 0);           // Kerbe
  g.lineTo(-7 * d, 7 * d);
  g.closePath();
  g.fill();
  return g.getImageData(0, 0, w, h);
}
function rzPfeileSetzen(map, linienId, an, opt) {
  opt = opt || {};
  if (!map || typeof map.getLayer !== "function") return false;
  const pid = linienId + "-pfeile";
  try { if (map.getLayer(pid)) map.removeLayer(pid); } catch (_) {}
  if (!an || !map.getLayer(linienId)) return false;
  try {
    if (!map.hasImage("rz-pfeil-linie")) map.addImage("rz-pfeil-linie", _rzPfeilLinieBild(), { pixelRatio: 2, sdf: true });
    const st = map.getStyle(), schichten = (st && st.layers) || [];
    const i = schichten.findIndex((l) => l.id === linienId);
    const L = schichten[i];
    if (!L || !L.source) return false;
    const breite = Math.max(1, +opt.breite || 4);
    let farbe = opt.farbe || null;
    if (!farbe) { try { farbe = map.getPaintProperty(linienId, "line-color"); } catch (_) {} }
    const def = {
      id: pid, type: "symbol", source: L.source,
      layout: {
        "symbol-placement": "line", "symbol-spacing": Math.round(+opt.abstand || Math.max(80, breite * 16)),
        "icon-image": "rz-pfeil-linie", "icon-size": Math.max(0.55, Math.min(1.6, 0.35 + breite / 6)),
        "icon-rotation-alignment": "map", "icon-pitch-alignment": "map", "icon-keep-upright": false,
        "icon-allow-overlap": true, "icon-ignore-placement": true,
      },
      paint: { "icon-color": "#ffffff", "icon-halo-color": farbe || "#35a7ff", "icon-halo-width": 1.6,
               "icon-opacity": opt.deckkraft != null ? +opt.deckkraft : 1 },
    };
    if (L["source-layer"]) def["source-layer"] = L["source-layer"];
    if (L.filter) def.filter = L.filter;
    if (opt.minzoom != null) def.minzoom = +opt.minzoom;
    if (opt.maxzoom != null) def.maxzoom = +opt.maxzoom;
    // opt.ueber: über einer anderen Ebene einordnen (z. B. Punkte, die sonst die Pfeile verdecken)
    const j = opt.ueber ? schichten.findIndex((l) => l.id === opt.ueber) : -1;
    const k = j >= 0 ? j : i;
    const vor = schichten[k + 1] ? schichten[k + 1].id : undefined;
    map.addLayer(def, vor);
    return true;
  } catch (e) {
    try { applog("warn", "[pfeile] " + linienId + ": " + e); } catch (_) {}
    return false;
  }
}
window.rzPfeileSetzen = rzPfeileSetzen;
