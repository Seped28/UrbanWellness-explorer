// UrbanWellness Explorer app.js (v20)
// Every number shown is real and traced to a source file. GWR ("Simple") and MGWR
// ("Detailed") are never mixed: switching model swaps the data field.
// Statistical significance (|t| > 1.96) is real everywhere it is offered:
//   2015-2017 : t-values from GWmodel_coefficients*.csv (Paper 1 output)
//   2023 Simple (GWR)    : t-values from paper2a_gwr_results.csv (re-run export)
//   2023 Detailed (MGWR) : t-values from paper2a_mgwr_tvalues.csv
// Outlines: 2015-17 national view uses Li et al. Global Urban Boundary polygons for the three focus cities.
// 2023 and Compare use the real county outline (Fulton GA, Miami-Dade FL, Los Angeles CA; US Census
// cartographic boundaries via us-atlas) because the 2023 study modeled every tract in those counties.
// Tract shapes: 2020 Census cartographic boundary tracts (1:500,000, simplified); every 2023 tract has its own polygon.
// Tract positions: 2016, 2017 and 2023 share exact tract centers; 2015 positions in the raw file are
// off by about 600 m, so every tract is drawn at its 2016/2017 center in all years.

const V = "?v=22"; // cache-buster: bump when data files change
// Basemaps: Esri Dark/Light Gray Canvas (default; keyless public tile service, terms on the Esri item page), USGS Topo/Imagery (public domain), OpenStreetMap, or plain (no request leaves the site). A failed service falls back to plain automatically.
const USGS_ATTR = '<a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>';
const CREDIT_HTML = 'Tract boundaries: U.S. Census Bureau &middot; <a href="../credits.html" target="_blank" rel="noopener">Credits &amp; licenses</a>';
const NOEST = "#2b3236";   // "no local estimate": drawn distinct from "not significant" gray
let baseOpacity = 0.45;                       // the tract base layer is see-through when a basemap is showing
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
const DIM = { "raster-saturation": -0.55, "raster-brightness-max": 0.62, "raster-contrast": 0.1 };   // tone the basemap down so the data colors stand out
const rasterStyle = (tiles, attribution, maxzoom, paint) => ({ version: 8, sources: { bm: { type: "raster", tiles, tileSize: 256, maxzoom, attribution } }, layers: [{ id: "bm", type: "raster", source: "bm", paint: paint || {} }] });
// Free, key-less, public-domain (USGS) or open-data (OpenStreetMap) basemaps. Source id "bm" is watched for failures (see guardBasemap).
const ESRI_ATTR = '&copy; <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>, HERE, Garmin, &copy; OpenStreetMap contributors, and the GIS user community';
const BASEMAPS = {
  // Esri Canvas tile services use {z}/{y}/{x} order (Esri REST convention). Neutral gray, so data colors stand out. Level 16 is the finest tile in the U.S.
  dark: rasterStyle(["https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"], ESRI_ATTR, 16, {}),
  light: rasterStyle(["https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}"], ESRI_ATTR, 16, {}),
  topo: rasterStyle(["https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}"], USGS_ATTR, 15, DIM),
  streets: rasterStyle(["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], OSM_ATTR, 19, DIM),
  imagery: rasterStyle(["https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"], USGS_ATTR, 16, {}),
  plain: { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#10181a" } }] },
};
const cloneStyle = key => JSON.parse(JSON.stringify(BASEMAPS[key]));
// If a basemap service does not answer at all, say so and fall back to the plain background instead of showing a silently empty map.
let bmOk = 0, bmBad = 0, bmDone = false;
function guardBasemap(m, onFail) {
  m.on("data", e => { if (e.sourceId === "bm" && e.tile) bmOk++; });
  m.on("error", e => { if (!bmDone && e.sourceId === "bm") { bmBad++; if (bmBad >= 6 && bmOk === 0) { bmDone = true; onFail(); } } });
}
const CITY_2023 = { atlanta: "data/atlanta_2023.geojson", miami: "data/miami_2023.geojson", la: "data/la_2023.geojson" };
const CITY_COORD = {
  atlanta: { lon: -84.39, lat: 33.75, zoom: 10 },
  miami:   { lon: -80.19, lat: 25.77, zoom: 10 },
  la:      { lon: -118.25, lat: 34.02, zoom: 9 },
};
const CITY_NAME = { atlanta: "Atlanta", miami: "Miami", la: "Los Angeles" };

let map;
let state = { year: 2023, model: "gwr", city: "atlanta", layer: "greenex", sigOnly: false, showCity: true, showOthers: false, showUrban: true };
function is2023() { return state.year === 2023; }
let loadedSources = new Set();
let p1Loaded = new Set();
let geoCache = {};

function initMap() {
  map = new maplibregl.Map({ container: "map", style: cloneStyle("dark"), center: [-84.39, 33.75], zoom: 10, attributionControl: false });
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: CREDIT_HTML }), "bottom-right");
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  guardBasemap(map, () => switchBasemap("plain", true));
  map.once("style.load", () => { viewCity(0); loadBoundaries(); render(); });   // style.load, not load: the data must not wait for background tiles
  if (window.innerWidth <= 780) setTimeout(() => document.querySelectorAll(".maplibregl-ctrl-attrib").forEach(e => e.classList.remove("maplibregl-compact-show")), 600);   // phones: attribution starts collapsed (tap the i)
}

// Boundary layers always sit below the data layers, whichever finishes loading first (after a basemap switch the data is cached and arrives first).
function addSrc(id, spec) { if (!map.getSource(id)) map.addSource(id, spec); }   // safe to call twice (a fallback or style reload can re-run loaders)
function belowData(id) { const first = map.getStyle().layers.find(l => /-(base|fill|pts|approx)$/.test(l.id)); if (first && map.getLayer(id)) map.moveLayer(id, first.id); }
function addBoundary(spec, before) { if (!map.getLayer(spec.id)) map.addLayer(spec, before); belowData(spec.id); }
// Fit each county to the window (not a fixed zoom), leaving room for the legend at the bottom.
const CITY_BBOX = { atlanta: [-84.8507, 33.5025, -84.0977, 34.1863], miami: [-80.8732, 25.1381, -80.1179, 25.9794], la: [-118.9446, 33.62, -117.6464, 34.8233] };   // LA excludes the offshore islands
function viewCity(duration) {
  const b = CITY_BBOX[state.city], small = window.innerWidth < 700;
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 30, left: 30, right: 30, bottom: small ? 150 : 225 }, duration, maxZoom: 12 });
}
const whenReady = fn => (map.isStyleLoaded() ? fn() : map.once("style.load", fn));   // a fallback or basemap switch can leave the style loading while a fetch returns
function loadBoundaries() {
  fetch("data/cities_focus.geojson" + V).then(r => r.json()).then(gj => whenReady(() => {
    addSrc("focusCities", { type: "geojson", data: gj });
    addBoundary({ id: "focus-line", type: "line", source: "focusCities",
      paint: { "line-color": "#f7f7f2", "line-width": 1.6, "line-opacity": state.showCity ? 0.6 : 0 } });
  }));
  fetch("data/urban_areas_focus.geojson" + V).then(r => r.json()).then(gj => whenReady(() => {
    addSrc("urbanFocus", { type: "geojson", data: gj });
    addBoundary({ id: "urban-fill", type: "fill", source: "urbanFocus",
      paint: { "fill-color": "#e8a33d", "fill-opacity": state.showUrban ? 0.09 : 0 }, layout: { visibility: is2023() ? "visible" : "none" } });
    syncVisibility();
  }));
  fetch("data/counties_focus.geojson" + V).then(r => r.json()).then(gj => whenReady(() => {
    addSrc("countyFocus", { type: "geojson", data: gj });
    addBoundary({ id: "county-line", type: "line", source: "countyFocus",
      paint: { "line-color": "#f7f7f2", "line-width": 1.6, "line-opacity": state.showCity ? 0.6 : 0 }, layout: { visibility: is2023() ? "visible" : "none" } });
    syncVisibility();
  }));
  fetch("data/cities_all.geojson" + V).then(r => r.json()).then(gj => whenReady(() => {
    addSrc("otherCities", { type: "geojson", data: gj });
    addBoundary({ id: "other-line", type: "line", source: "otherCities",
      paint: { "line-color": "#e8a33d", "line-width": 1, "line-opacity": state.showOthers ? 0.5 : 0 } }, map.getLayer("focus-line") ? "focus-line" : undefined);
  }));
}

// ---------- data loading ----------
const styleReady = () => (map.isStyleLoaded() ? Promise.resolve() : new Promise(r => map.once("style.load", r)));   // after any network wait, make sure the style has finished (re)loading before touching it
async function ensure2023(city) {
  const key = `2023:${city}`;
  if (loadedSources.has(key)) return;
  if (!geoCache[key]) {
    const [pts, tr] = await Promise.all([fetch(CITY_2023[city] + V).then(r => r.json()), fetch(`data/tracts_${city}.geojson` + V).then(r => r.json())]);
    const poly = {}, dens = {}; tr.features.forEach(f => { poly[f.properties.id] = f.geometry; dens[f.properties.id] = f.properties.dens; }); Object.entries(tr.legacy || {}).forEach(([k, g]) => { if (!poly[k]) poly[k] = g; });
    geoCache[key] = { type: "FeatureCollection", features: pts.features.map(f => ({ type: "Feature", geometry: poly[f.properties.id] || f.geometry, properties: { ...f.properties, dens: dens[f.properties.id] ?? 1000 } })) };
    geoCache[key + ":base"] = tr;
  }
  await styleReady();
  if (loadedSources.has(key)) return;
  addSrc(key + ":base", { type: "geojson", data: geoCache[key + ":base"] });
  map.addLayer({ id: `${key}-base`, type: "fill", source: key + ":base", paint: { "fill-color": "#1d2528", "fill-opacity": baseOpacity, "fill-outline-color": "rgba(255,255,255,0.07)" } });
  addSrc(key, { type: "geojson", data: geoCache[key] });
  map.addLayer({ id: `${key}-fill`, type: "fill", source: key, filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-opacity": DENS_OPACITY, "fill-outline-color": "rgba(14,18,20,0.55)" } });
  map.addLayer({ id: `${key}-pts`, type: "circle", source: key, filter: ["==", ["geometry-type"], "Point"], paint: basePaint() });
  map.addLayer({ id: `${key}-approx`, type: "line", source: key, filter: ["all", ["==", ["geometry-type"], "Polygon"], ["==", ["get", "approx"], 1]], paint: { "line-color": "#f7f7f2", "line-width": 1.1, "line-dasharray": [2, 2], "line-opacity": 0.8 } });
  bindTractClick(`${key}-fill`, "2023"); bindTractClick(`${key}-pts`, "2023");
  loadedSources.add(key);
}
async function ensureP1(year) {
  const key = `p1:${year}`;
  if (p1Loaded.has(year)) return;
  const gj = geoCache[key] || await (await fetch(`data/p1_${year}.geojson` + V)).json();
  geoCache[key] = gj;
  await styleReady();
  if (p1Loaded.has(year)) return;
  addSrc(key, { type: "geojson", data: gj });
  map.addLayer({ id: `${key}-pts`, type: "circle", source: key, paint: basePaint() });
  bindTractClick(`${key}-pts`, "p1");
  p1Loaded.add(year);
}
// Tracts with few residents per square mile (large rural or park tracts) are drawn fainter so empty land does not dominate. Data and colors are unchanged. Density = POP_SQMI from CONUS_censusTract.shp.
const DENS_OPACITY = ["interpolate", ["linear"], ["get", "dens"], 0, 0.22, 400, 0.55, 3000, 0.95];
function basePaint() {
  return { "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 1.4, 10, 4, 14, 7], "circle-opacity": 0.85, "circle-stroke-width": 0 };
}

// ---------- field mapping per year/model (kept strictly separate) ----------
function fieldFor(layerKey) {
  if (is2023()) {
    const m = state.model;
    return { greenex: `g_${m}`, blueex: `b_${m}`, r2: `r2_${m}`, lst: "lst", fmd: "fmd", lstrel: "lstrel", pmrel: "pmrel", hot: "hot", triple: "triple", gc: "gc", ge: "ge", bl: "bl", pm: "pm" }[layerKey];
  }
  return { greenex: "g", blueex: "b", r2: "r2", fmd: "fmd" }[layerKey];
}
function sigFieldFor(layerKey) {
  if (layerKey !== "greenex" && layerKey !== "blueex") return null;
  if (is2023()) return layerKey === "greenex" ? `g_${state.model}_sig` : `b_${state.model}_sig`;
  return layerKey === "greenex" ? "g_sig" : "b_sig";
}
const laBlue = () => is2023() && state.city === "la" && state.layer === "blueex";   // Los Angeles has no local blue estimate
function hasSignificance() { return sigFieldFor(state.layer) !== null && !laBlue(); }

// ---------- color scale ----------
// Raw coefficient sizes differ a lot by year and city (this is real, see the paper's own
// tables), and a few tracts have numerically unstable coefficients in the hundreds.
// The color bound is the 97th percentile of |value| among the points currently shown.
// The true range is always printed, extreme points are capped at the darkest color
// (never hidden), and exact values are on click.
function fmtBound(b) {
  if (b < 0.01) return b.toFixed(4);
  if (b < 1) return b.toFixed(3);
  if (b < 10) return b.toFixed(2);
  return b.toFixed(1);
}
function percentileBound(vals, pct) {
  const abs = vals.map(Math.abs).sort((a, b) => a - b);
  if (!abs.length) return 1;
  const v = abs[Math.min(abs.length - 1, Math.floor(pct * abs.length))];
  return v > 0 ? v : (abs[abs.length - 1] || 1);
}
function shownFeatures(sourceId) { const gj = geoCache[sourceId]; return gj ? gj.features : []; }
function computeBound(sourceId, field) {
  const vals = shownFeatures(sourceId).map(f => f.properties[field]).filter(v => v != null && !isNaN(v));
  return percentileBound(vals, 0.97);
}
function colorExpr(bound) {
  const f = fieldFor(state.layer);
  if (state.layer === "r2") return ["interpolate", ["linear"], ["get", f], 0, "#2A2E2C", 0.5, "#1C7293", 1, "#E8A33D"];
  if (state.layer === "fmd") return ["interpolate", ["linear"], ["get", f], 8, "#1C7293", 15, "#E8A33D", 26, "#D85A30"];
  if (state.layer === "triple") return ["case", ["==", ["get", "triple"], 1], "#D85A30", "#3a4448"];
  if (state.layer === "ge") return ["interpolate", ["linear"], ["get", "ge"], 15, "#3a4448", 35, "#7aa86a", 60, "#1f7a4d"];
  if (state.layer === "bl") return ["interpolate", ["linear"], ["get", "bl"], 0, "#3a4448", 0.001, "#2f7fa8", 0.5, "#1CA3D8", 5, "#bfeaff"];
  if (state.layer === "pmrel") return ["interpolate", ["linear"], ["get", "pmrel"], -bound, "#1C7293", 0, "#EDEBE0", bound, "#D85A30"];
  if (state.layer === "pm") return ["interpolate", ["linear"], ["get", "pm"], 5, "#1C7293", 9, "#E8A33D", 13, "#D85A30"];
  if (state.layer === "gc") return ["interpolate", ["linear"], ["get", "gc"], 0.1, "#3a4448", 0.35, "#7aa86a", 0.65, "#1f7a4d"];
  if (["greenex", "blueex"].includes(state.layer)) {
    // same scale in every view: color = strength of evidence (t), gray = not significant (|t| <= 1.96). Nothing hidden.
    const tf = fieldFor(state.layer) + "_t";
    if (is2023()) return ["case", ["==", ["typeof", ["get", tf]], "number"], ["interpolate", ["linear"], ["get", tf], -4, "#187BAA", -1.96, "#7fb3cf", -1.9599, "#59656a", 1.9599, "#59656a", 1.96, "#e49a6f", 4, "#D85A30"], NOEST];
    const sg = sigFieldFor(state.layer), v = fieldFor(state.layer);
    return ["case", ["all", ["==", ["get", sg], true], [">", ["get", v], 0]], "#D85A30", ["==", ["get", sg], true], "#187BAA", "#59656a"];
  }
  if (state.layer === "hot") return ["case", ["==", ["get", "hot"], 1], "#D85A30", "#3a4448"];
  if (state.layer === "lstrel") return ["interpolate", ["linear"], ["get", "lstrel"], -bound, "#1C7293", 0, "#EDEBE0", bound, "#D85A30"];
  if (state.layer === "lst") return ["interpolate", ["linear"], ["get", f], 20, "#1C7293", 37, "#E8A33D", 55, "#D85A30"];
  return ["interpolate", ["linear"], ["get", f], -bound, "#187BAA", 0, "#EDEBE0", bound, "#D85A30"];
}

let renderToken = 0;
// Visibility is synced synchronously on every render() for every known layer, so a layer
// abandoned mid-load can never stay visible (fixes the earlier stale-layer race).
function syncVisibility() {
  setLayerVisible("county-line", is2023());
  setLayerVisible("urban-fill", is2023());
  setLayerVisible("focus-line", !is2023());
  Object.keys(CITY_2023).forEach(c => ["-base", "-fill", "-approx", "-pts"].forEach(sfx => setLayerVisible(`2023:${c}${sfx}`, is2023() && c === state.city)));
  p1Loaded.forEach(y => setLayerVisible(`p1:${y}-pts`, !is2023() && y === state.year));
}
function render() {
  const myToken = ++renderToken;
  syncVisibility();
  if (is2023()) {
    const city = state.city;
    ensure2023(city).then(() => {
      syncVisibility();
      if (myToken !== renderToken) return;
      paintActive(`2023:${city}-pts`);
    });
  } else {
    const year = state.year;
    ensureP1(year).then(() => {
      syncVisibility();
      if (myToken !== renderToken) return;
      paintActive(`p1:${year}-pts`);
    });
  }
  updateUIForState();
}
function updateLegendRange(bound) {
  const el = document.getElementById("legendRange");
  if (laBlue()) { el.textContent = "Los Angeles: blue space is a single county-wide term (about 0.04 fewer people per 100 per standard deviation, t = −2.0), so there is no map of local values. The dark bar in the legend means no local estimate, not no link."; el.style.display = "block"; return; }
  if (state.layer === "pmrel") {
    el.textContent = `Color scale: ${fmtBound(bound)} µg/m³ cleaner to ${fmtBound(bound)} µg/m³ dirtier than this county's median tract (97th percentile of the tracts shown). The scale is different in every county, so compare patterns, not colors, between counties.`;
    el.style.display = "block";
  } else if (state.layer === "lstrel") {
    el.textContent = `Color scale: ${fmtBound(bound)} °C cooler to ${fmtBound(bound)} °C hotter than this county's median tract (97th percentile of the tracts shown).`;
    el.style.display = "block";
  } else if (state.layer === "greenex" || state.layer === "blueex") {
    el.textContent = is2023() ? "Color = strength of evidence (t-statistic), the same scale in every view: blue = significantly less distress with more nature, orange = significantly more, gray = not significant (|t| ≤ 1.96). The coefficient (per 1 standard deviation of exposure) is on click." : "Blue / orange = significant (|t| > 1.96) less / more distress with more nature; gray = not significant.";
    el.style.display = "block";
  } else { el.style.display = "none"; }
}
function setLayerVisible(id, visible) {
  if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
}
function paintActive(id) {
  if (!map.getLayer(id)) return;
  const f = fieldFor(state.layer);
  const sourceId = id.replace(/-pts$/, "");
  const bound = ["lstrel", "pmrel"].includes(state.layer) ? computeBound(sourceId, f) : 1;
  const expr = colorExpr(bound);
  const conds = [];
  const sf = sigFieldFor(state.layer);
  if (state.sigOnly && sf) conds.push(["==", ["get", sf], true]);
  map.setPaintProperty(id, "circle-color", expr);
  const dim = 1;
  map.setPaintProperty(id, "circle-opacity", 0.85);
  map.setFilter(id, ["all", ["==", ["geometry-type"], "Point"], ...conds]);
  const fillId = sourceId + "-fill";
  if (map.getLayer(fillId)) { map.setPaintProperty(fillId, "fill-color", expr); map.setPaintProperty(fillId, "fill-opacity", dim === 1 ? DENS_OPACITY : ["*", DENS_OPACITY, dim]); map.setFilter(fillId, ["all", ["==", ["geometry-type"], "Polygon"], ...conds]); }
  updateLegendRange(bound);
  updateCountNote(sourceId);
  extraNotes(sourceId);
}
function pearson(a, b) { const n = a.length, ma = a.reduce((x, y) => x + y) / n, mb = b.reduce((x, y) => x + y) / n; let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; } return sab / Math.sqrt(saa * sbb); }
// Live, real numbers computed from the tracts on screen (no hardcoded claims).
function extraNotes(sourceId) {
  const P = shownFeatures(sourceId).map(f => f.properties), note = document.getElementById("legendNote");
  if (!is2023() || !P.length) return;
  if (state.city === "la" && ["greenex", "r2"].includes(state.layer)) setTimeout(() => { note.textContent += " Los Angeles: blue space is entered as one county-wide term, because 89% of tracts have no water within 500 m and a local blue estimate is not stable. Only green space varies by tract." + (state.layer === "r2" ? " This R² is for the Los Angeles semi-parametric fit, so it is not directly comparable with Atlanta and Miami." : ""); }, 0);
  if (state.layer === "lstrel" || state.layer === "hot") {
    const d = P.filter(p => p.lst != null && p.gc != null && p.fmd != null);
    const rG = pearson(d.map(p => p.lst), d.map(p => p.gc)).toFixed(2), rF = pearson(d.map(p => p.lst), d.map(p => p.fmd)).toFixed(2);
    const hot = d.filter(p => p.hot === 1), rest = d.filter(p => p.hot !== 1);
    const avg = a => (a.reduce((x, p) => x + p.fmd, 0) / a.length).toFixed(1);
    note.textContent = `Heat is shown against this county's own typical tract, because summer is hot everywhere. In these ${d.length.toLocaleString()} tracts, hotter goes with less green cover (correlation ${rG}) and with more distress (${rF}). Hot and low-green = hottest quarter AND the quarter with the least green cover: ${hot.length} tracts, average distress ${avg(hot)}% vs ${avg(rest)}% elsewhere. A pattern, not a cause: income and housing also differ in these tracts.`;
  } else if (state.layer === "blueex" || state.layer === "bl") {
    note.textContent = "Blue space here is open water (national land-cover map, Annual NLCD 2023) within 500 m of residents, weighted by population the same way as green space. It is zero in 49% of Atlanta, 32% of Miami and 89% of Los Angeles tracts, because no mapped open water lies within 500 m of most residents there. A second water map (a satellite water index) agrees only partly with this one (ordinary correlation 0.30 in Atlanta, 0.89 in Miami and 0.82 in Los Angeles, but rank correlation only 0.15, 0.36 and 0.17, so they disagree most on small amounts of water), so read blue with care, most of all in Atlanta. Read the color (strength of evidence), not the size. A pattern, not a cause." + (laBlue() ? " Los Angeles: the county-wide blue estimate points to less distress with more water (t = −2.0, right at the cutoff), but it is one number for the county, so there is nothing to map by tract. It also rests on about 25 tracts with the most water: without them it is not clear (robust t = \u22120.29)." : "");
  } else if (state.layer === "ge") {
    const d = P.filter(p => p.ge != null && p.fmd != null && p.lst != null), r1 = pearson(d.map(p => p.ge), d.map(p => p.fmd)).toFixed(2), r2 = pearson(d.map(p => p.ge), d.map(p => p.lst)).toFixed(2);
    note.textContent = `Across these ${d.length.toLocaleString()} tracts, more green nearby goes with less distress (correlation ${r1}) and with cooler surfaces (${r2}). This is the raw pattern, before adjusting for smoking, binge drinking, income and education, which the model layers do. ${({ atlanta: "After that adjustment the county-wide green link is still toward less distress (t = \u22126.7). It is about 2.8 times smaller in the Detailed model, which lets income and smoking vary locally.", miami: "After that adjustment the county-wide link points the other way: slightly more distress with more green (t = +6.4). The Detailed model averages slightly the other way again, so the sign depends on how much local variation is allowed.", la: "After that adjustment it is close to zero and not clear (t = \u22120.1)." })[state.city]} A pattern, not a cause.`;
  } else if (state.layer === "pm" || state.layer === "pmrel") {
    const sdv = (() => { const v = P.filter(p => p.pm != null).map(p => p.pm), m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)); })();
    const d = P.filter(p => p.pm != null && p.ge != null && p.fmd != null), rG = pearson(d.map(p => p.pm), d.map(p => p.ge)).toFixed(2), rF = pearson(d.map(p => p.pm), d.map(p => p.fmd)).toFixed(2);
    note.textContent = `PM2.5 is a regional pattern on a coarse (about 1 km) grid, so neighbouring tracts often share similar values. The spread between tracts is small (standard deviation ${sdv.toFixed(1)} µg/m³ here), which limits what any tract-level test can detect. Across these ${d.length.toLocaleString()} tracts the raw correlation of PM2.5 with green space exposure is ${rG} and with distress is ${rF}. We also tested it formally: adding PM2.5 to the distress model changed no green or blue space result in any county, and the link between green or blue exposure and PM2.5 changed from county to county and year to year. So these data give no support for a pathway through air quality, and they cannot rule one out. A second satellite PM2.5 product (ACAG V6GL02) gives a different pattern in Atlanta and Miami, so read this map as one estimate. A pattern, not a cause.`;
  } else if (state.layer === "triple") {
    const n = P.filter(p => p.triple === 1).length, all = P.filter(p => p.fmd != null).length;
    note.textContent = `Triple burden = hottest quarter of tracts AND the quarter with the least green cover AND highest-distress quarter within this county: ${n} of ${all.toLocaleString()} tracts. ${(() => { const t = P.filter(p => p.triple === 1 && p.inc != null).map(p => p.inc).sort((x, y) => x - y), o = P.filter(p => p.triple !== 1 && p.inc != null).map(p => p.inc).sort((x, y) => x - y), m = a => a[Math.floor(a.length / 2)]; return t.length ? ` Median household income: $${Math.round(m(t)).toLocaleString()} in these tracts vs $${Math.round(m(o)).toLocaleString()} elsewhere.` : ""; })()} A pattern, not a cause: income and housing differ across these same tracts.`;
  }
}
function updateCountNote(sourceId) {
  const el = document.getElementById("matchNote");
  if (!is2023() || !geoCache[sourceId]) { el.textContent = ""; return; }
  const U = { atlanta: "82% of Fulton County is a 2020 Census urban area", miami: "only 22% of Miami-Dade County is a 2020 Census urban area (the rest is not classified as urban)", la: "33% of Los Angeles County is a 2020 Census urban area (the rest is not classified as urban)" };
  el.textContent = `${geoCache[sourceId].features.length.toLocaleString()} census tracts have a 2023 value, out of ${({ atlanta: 327, miami: 706, la: 2495 })[state.city]} tract shapes in ${state.city === "la" ? "Los Angeles County" : state.city === "atlanta" ? "Fulton County" : "Miami-Dade County"} (white line). CDC does not report every tract. Orange tint = 2020 Census urban area: ${U[state.city]}. Dark tracts have no 2023 value. Faint tracts have few residents per square mile.`;
}

// ---------- UI wiring: single map ----------
document.querySelectorAll("#yearRow button").forEach(b => b.onclick = () => {
  document.querySelectorAll("#yearRow button").forEach(x => x.classList.remove("active")); b.classList.add("active");
  state.year = b.dataset.yr === "2023" ? 2023 : b.dataset.yr;
  const y23 = is2023();
  document.getElementById("citySection").style.display = y23 ? "block" : "none";
  document.getElementById("modelSection").style.display = y23 ? "block" : "none";
  document.getElementById("showOthersRow").style.display = y23 ? "none" : "flex";
  document.getElementById("matchNote").style.display = y23 ? "block" : "none";
  ["lstOpt", "lstrelOpt", "hotOpt", "gcOpt", "tripleOpt", "geOpt", "blOpt", "pmOpt", "pmrelOpt"].forEach(i => document.getElementById(i).disabled = !y23);
  if (!y23 && ["lst", "lstrel", "hot", "gc", "triple", "ge", "bl", "pm", "pmrel"].includes(state.layer)) { state.layer = "greenex"; document.getElementById("layerSelect").value = "greenex"; }
  if (y23 && state.city === "la" && state.model === "mgwr") {
    state.model = "gwr"; document.querySelectorAll("#modelRow button").forEach(x => x.classList.toggle("active", x.dataset.m === "gwr"));
  }
  document.getElementById("yearNote").textContent = y23
    ? "2023 is the newest year. It covers every census tract in three counties (Fulton for Atlanta, Miami-Dade, Los Angeles)."
    : `${state.year}: the first study, 185 cities, one census tract each (only tracts the CDC 500 Cities project covers; dark tracts have no data).`;
  if (y23) viewCity(1000); else map.flyTo({ center: [-98, 39], zoom: 3.3, duration: 1000 });
  render();
});

document.querySelectorAll("#modelRow button").forEach(b => b.onclick = () => {
  if (state.city === "la" && b.dataset.m === "mgwr") return;
  document.querySelectorAll("#modelRow button").forEach(x => x.classList.remove("active")); b.classList.add("active");
  state.model = b.dataset.m; render();
});

document.querySelectorAll(".city-card").forEach(card => card.addEventListener("click", () => {
  document.querySelectorAll(".city-card").forEach(c => c.classList.remove("active")); card.classList.add("active");
  state.city = card.dataset.city;
  const mgwrBtn = document.querySelector('#modelRow button[data-m="mgwr"]');
  const NOMGWR = ["la"]; mgwrBtn.disabled = NOMGWR.includes(state.city);
  mgwrBtn.title = state.city === "la" ? "The detailed model could not be fit for Los Angeles (no water within 500 m for 89% of tracts)" : "";
  if (NOMGWR.includes(state.city) && state.model === "mgwr") {
    state.model = "gwr"; document.querySelectorAll("#modelRow button").forEach(x => x.classList.toggle("active", x.dataset.m === "gwr"));
  }
  viewCity(1200);
  render();
}));

document.getElementById("layerSelect").addEventListener("change", e => { state.layer = e.target.value; render(); });
document.getElementById("sigOnly").addEventListener("change", e => { state.sigOnly = e.target.checked; render(); });
document.getElementById("showUrban").addEventListener("change", e => {
  state.showUrban = e.target.checked;
  if (map.getLayer("urban-fill")) map.setPaintProperty("urban-fill", "fill-opacity", state.showUrban ? 0.09 : 0);
});
document.getElementById("showCity").addEventListener("change", e => {
  state.showCity = e.target.checked;
  ["focus-line", "county-line"].forEach(id => { if (map.getLayer(id)) map.setPaintProperty(id, "line-opacity", state.showCity ? 0.6 : 0); });
});
document.getElementById("showOthers").addEventListener("change", e => {
  state.showOthers = e.target.checked;
  if (map.getLayer("other-line")) map.setPaintProperty("other-line", "line-opacity", state.showOthers ? 0.5 : 0);
});
function switchBasemap(key, auto) {
  document.querySelectorAll(".bm-btn").forEach(b => b.classList.toggle("active", b.dataset.style === key));
  loadedSources = new Set(); p1Loaded = new Set();
  baseOpacity = key === "plain" ? 0.9 : 0.45;   // let the basemap show through when one is chosen
  bmOk = 0; bmBad = 0; bmDone = key === "plain";
  map.setStyle(cloneStyle(key), { diff: false });   // diff:false = full reload, so style.load fires and the data layers are re-added
  // style.load fires once the new style is fully ready (styledata can fire too early)
  map.once("style.load", () => { loadBoundaries(); render(); });
  const n = document.getElementById("bmNotice");
  if (n) { n.classList.toggle("hidden", !auto); if (auto) n.textContent = "The map background could not be loaded right now, so a plain background is shown. The data on the map is not affected."; }
}
document.querySelectorAll(".bm-btn").forEach(btn => btn.addEventListener("click", () => switchBasemap(btn.dataset.style, false)));

function updateUIForState() {
  // R² is not exported for the Detailed (MGWR) model, so that option is switched off there.
  const r2Opt = document.getElementById("r2Opt");
  const r2Off = is2023() && state.model === "mgwr";
  r2Opt.disabled = r2Off;
  if (r2Off && state.layer === "r2") { state.layer = "greenex"; document.getElementById("layerSelect").value = "greenex"; }

  const sigRow = document.getElementById("sigRow");
  sigRow.style.opacity = hasSignificance() ? 1 : 0.4;
  document.getElementById("sigOnly").disabled = !hasSignificance();
  if (!hasSignificance()) { document.getElementById("sigOnly").checked = false; state.sigOnly = false; }
  const titles = { pmrel: "Fine particles compared with the rest of this county (µg/m³)", pm: "Fine particles, PM2.5 (annual average, µg/m³)", greenex: "Green space's link to distress", blueex: "Blue space's link to distress", r2: "How well the local model fits", lst: "Summer heat (absolute °C)", lstrel: "Heat compared with the rest of this county", hot: "Hot and low-green tracts", triple: "Triple burden: hot, low-green, high distress", ge: "Green space exposure (% , as used in the models)", bl: "Blue space exposure (open water within 500 m)", gc: "Green cover (share of tract)", fmd: "Frequent mental distress (% of adults)" };
  document.getElementById("legendTitle").textContent = titles[state.layer] + (["greenex", "blueex", "r2"].includes(state.layer) ? (is2023() ? `, ${state.model === "gwr" ? "Simple (GWR)" : "Detailed (MGWR)"}, 2023` : `, ${state.year} (GWR)`) : `, ${state.year}`);
  const grads = {
    r2: ["linear-gradient(90deg,#2A2E2C,#1C7293,#E8A33D)", "worse fit", "better fit"],
    lst: ["linear-gradient(90deg,#1C7293,#E8A33D,#D85A30)", "cooler", "hotter"],
    fmd: ["linear-gradient(90deg,#1C7293,#E8A33D,#D85A30)", "8% of adults", "26% or more"],
    lstrel: ["linear-gradient(90deg,#1C7293,#EDEBE0,#D85A30)", "cooler than typical", "hotter than typical"],
    hot: ["linear-gradient(90deg,#3a4448,#D85A30)", "all other tracts", "hottest and least green cover"],
    ge: ["linear-gradient(90deg,#3a4448,#7aa86a,#1f7a4d)", "less green nearby", "more green nearby"],
    bl: ["linear-gradient(90deg,#3a4448,#2f7fa8,#bfeaff)", "0 (no open water within 500 m)", "5% or more"],
    triple: ["linear-gradient(90deg,#3a4448,#D85A30)", "all other tracts", "hot + low-green + high distress"],
    gc: ["linear-gradient(90deg,#3a4448,#7aa86a,#1f7a4d)", "less green cover", "more green cover"],
    pm: ["linear-gradient(90deg,#1C7293,#E8A33D,#D85A30)", "5 µg/m³ or less", "13 or more"],
    pmrel: ["linear-gradient(90deg,#1C7293,#EDEBE0,#D85A30)", "cleaner than typical", "dirtier than typical"],
    greenex: ["linear-gradient(90deg,#187BAA,#59656a 45%,#59656a 55%,#D85A30)", "significantly less distress with more green space", "significantly more"],
    blueex: ["linear-gradient(90deg,#187BAA,#59656a 45%,#59656a 55%,#D85A30)", "significantly less distress with more blue space (read with care)", "significantly more"],
  };
  const [bg, lo, hi] = grads[state.layer];
  document.getElementById("legendGradient").style.background = bg;
  document.getElementById("legendMin").textContent = lo; document.getElementById("legendMax").textContent = hi;
  if (laBlue()) { document.getElementById("legendGradient").style.background = NOEST; document.getElementById("legendMin").textContent = "no local blue estimate for Los Angeles"; document.getElementById("legendMax").textContent = ""; }
  const notes = {
    r2: "Each local model fits its own neighborhood closely, so high values are expected almost everywhere. This is not a sign that green or blue space explains distress. Not available for the Detailed model.",
    ge: "Population-weighted green space within 500 m, summer 2023 (the green exposure used in the models).",
    bl: "Population-weighted open water within 500 m, 2023, in percent (the blue exposure used in the models). See the note below.",
    pmrel: "Each tract minus the county median PM2.5 (SatPM V6.NA.01, 2023). Atlanta and Miami tracts differ by only about a microgram, so this view stretches the scale to show the pattern. It does not mean the differences are large.",
    pm: "Annual average fine-particle (PM2.5) level in 2023 from the SatPM V6.NA.01 satellite-based surface (about 1 km grid), averaged over each tract. The scale is the same in every county. 2023 only.",
    lstrel: "Each tract minus the county median land surface temperature, summer 2023.",
    hot: "Hottest 25% of tracts and the 25% with the least green cover (share of land that is green) within this county.",
    lst: "Absolute land surface temperature in summer 2023 (nearly everything is hot, so the relative view is more informative). 2023 only, not available for 2015–2017.",
    fmd: "CDC's model-based estimate of the share of adults reporting 14 or more bad mental-health days in the last 30 (not a count of people). 2015 to 2017: CDC 500 Cities. 2023: CDC PLACES. Different releases, so compare levels with care.",
  };
  document.getElementById("legendNote").textContent = notes[state.layer] ||
    "Switch on \"Only show statistically significant places\" to keep only the places where this result is statistically significant.";
  document.getElementById("modelNote").textContent = state.city === "la" && is2023()
    ? "The detailed model could not find a stable answer for Los Angeles, so only the simple version is shown."
    : (is2023() ? (state.city === "atlanta" ? "Simple = GWR (one scale for every factor). Detailed = MGWR (each factor gets its own scale). By AICc, the model-fit score, the two are nearly tied in Atlanta (1061.3 vs 1066.6, Simple slightly lower). Detailed puts 275 of 316 tracts just past the cutoff (|t| up to 2.38), so read it as a county-wide pattern." : "Simple = GWR (one scale for every factor). Detailed = MGWR (each factor gets its own scale). By AICc, Detailed is strongly preferred in Miami.") : "");
}

function bindTractClick(layerId, source) {
  map.on("click", layerId, e => showTract(e.features[0].properties, source));
  map.on("mouseenter", layerId, () => map.getCanvas().style.cursor = "pointer");
  map.on("mouseleave", layerId, () => map.getCanvas().style.cursor = "");
}
const yn = v => v == null ? "n/a" : (v ? "yes" : "no");
function showTract(p, source) {
  const card = document.getElementById("tractCard"); const body = document.getElementById("tractBody");
  let rows;
  const mn = v => String(v).replace("-", "\u2212");                       // proper minus sign
  const num = (v, d) => (v == null || Number.isNaN(+v)) ? "n/a" : mn((+v).toFixed(d));
  const pct = v => (v == null) ? "n/a" : Math.round(v * 100) + "%";          // stored as a 0 to 1 share
  const verdict = (t, sig) => (t == null) ? "" : `, t = ${num(t, 1)}, ${sig ? "statistically significant" : "not significant"}`;
  if (source === "2023") {
    const m = state.model; const label = m === "gwr" ? "Simple, GWR" : "Detailed, MGWR";
    const g = p["g_" + m], gt = p["g_" + m + "_t"], gs = p["g_" + m + "_sig"], b = p["b_" + m], bt = p["b_" + m + "_t"], bs = p["b_" + m + "_sig"];
    const blueTxt = b != null ? `${num(b, 3)} people per 100 per standard deviation${verdict(bt, bs)}`
      : (state.city === "la" ? "not estimated by tract (county-wide term: about 0.04 fewer people per 100 per standard deviation, t = \u22122.0)" : "n/a");
    rows = `
      <div><span class="k">Census tract</span> ${p.id}</div>
      <div><span class="k">Distress (CDC estimate)</span> ${p.fmd != null ? p.fmd + "% of adults" : "n/a"}</div>
      <div><span class="k">Green space link (${label})</span> ${g != null ? `${num(g, 3)} people per 100 per standard deviation${verdict(gt, gs)}` : "n/a"}</div>
      <div><span class="k">Blue space link (${label})</span> ${blueTxt}</div>
      ${m === "gwr" ? `<div><span class="k">Model fit (local R\u00b2)</span> ${num(p.r2_gwr, 2)}</div>` : ""}
      <div><span class="k">Summer heat</span> ${p.lst != null ? num(p.lst, 1) + " \u00b0C" : "n/a"}</div>
      <div><span class="k">Green cover (share of land)</span> ${pct(p.gc)}</div>
      <div><span class="k">Fine particles PM2.5 (2023 average)</span> ${p.pm != null ? num(p.pm, 1) + " \u00b5g/m\u00b3" : "n/a"}</div>
      <div><span class="k">Green space exposure (500 m)</span> ${p.ge != null ? num(p.ge, 1) + "%" : "n/a"}</div>
      <div><span class="k">Blue space exposure (500 m)</span> ${p.bl != null ? num(p.bl, 2) + "%" : "n/a"}</div>
      <div><span class="k">Median household income</span> ${p.inc != null ? "$" + Math.round(p.inc).toLocaleString() : "n/a"}</div>
      <div><span class="k">Adults with a college degree or more</span> ${pct(p.edu)}</div>
    `;
  } else {
    rows = `
      <div><span class="k">Distress (CDC estimate)</span> ${p.fmd}% of adults</div>
      <div><span class="k">Green space link</span> ${num(p.g, 2)} in the first study's units, which are not comparable with 2023${verdict(p.g_t, p.g_sig)}</div>
      <div><span class="k">Blue space link</span> ${num(p.b, 2)} in the first study's units, which are not comparable with 2023${verdict(p.b_t, p.b_sig)}</div>
      <div><span class="k">Model fit (local R\u00b2)</span> ${num(p.r2, 2)}</div>
    `;
  }
  body.innerHTML = rows; card.classList.remove("hidden");
}
document.getElementById("tractClose").onclick = () => document.getElementById("tractCard").classList.add("hidden");
document.getElementById("sourcesBtn").onclick = () => document.getElementById("sourcesDrawer").classList.remove("hidden");
document.getElementById("sourcesClose").onclick = () => document.getElementById("sourcesDrawer").classList.add("hidden");

initMap();

// =====================================================================
// Compare mode: any of the 3 focus cities, years 2015, 2016, 2017 or 2023, side by side.
// 2015-2017 use that year's own model. 2023 uses the Simple (GWR) model.
// Each panel's color scale comes from its own data and is disclosed under the map.
// =====================================================================
let cmp = { mapL: null, mapR: null, dataCache: {} };
const currentCompareBase = () => (document.querySelector(".bm-btn.active")?.dataset.style) || "dark";   // compare panels follow the explorer's basemap choice

async function loadCompareCity(city) {
  if (cmp.dataCache[city]) return cmp.dataCache[city];
  const [full, county] = await Promise.all([
    fetch(`data/compare_${city}.json` + V).then(r => r.json()),
    fetch(`data/counties_focus.geojson` + V).then(r => r.json()),
  ]);
  const boundary = county.features.find(f => f.properties.city === city);
  if (!cmp.urban) cmp.urban = await fetch("data/urban_areas_focus.geojson" + V).then(r => r.json());
  const tr = await fetch(`data/tracts_${city}.geojson` + V).then(r => r.json()); const poly = {}, dens = {}; tr.features.forEach(f => { poly[f.properties.id] = f.geometry; dens[f.properties.id] = f.properties.dens; }); Object.entries(tr.legacy || {}).forEach(([k, g]) => { if (!poly[k]) poly[k] = g; });
  cmp.dataCache[city] = { full, boundary, tr, poly, dens };
  return cmp.dataCache[city];
}
function toGeoJSON(points, poly, dens) {
  return { type: "FeatureCollection", features: points.map(p => ({ type: "Feature", geometry: (poly && poly[p.id]) || { type: "Point", coordinates: [p.lon, p.lat] }, properties: { ...p, dens: (dens && dens[p.id]) ?? 1000 } })) };
}
const DIR_COLORS = ["#187BAA", "#5b6468", "#D85A30", NOEST];  // significantly less, not significant, significantly more, no local estimate
function dirClass(v, sig) { return (v == null || sig == null) ? 3 : (sig ? (v > 0 ? 2 : 0) : 1); }
function cmpColorExpr(layerKey, points) {
  if (layerKey === "gd" || layerKey === "bd") return { expr: ["match", ["get", layerKey], 0, DIR_COLORS[0], 2, DIR_COLORS[2], 3, DIR_COLORS[3], DIR_COLORS[1]], bound: null };
  if (layerKey === "r2") return { expr: ["interpolate", ["linear"], ["get", "r2"], 0, "#2A2E2C", 0.5, "#1C7293", 1, "#E8A33D"], bound: null };
  // strength of evidence (t): same scale as the single map in every panel
  return { expr: ["case", ["==", ["typeof", ["get", layerKey]], "number"], ["interpolate", ["linear"], ["get", layerKey], -4, "#187BAA", -1.96, "#7fb3cf", -1.9599, "#59656a", 1.9599, "#59656a", 1.96, "#e49a6f", 4, "#D85A30"], NOEST], bound: null };
}

async function renderComparePanel(side) {
  const city = document.getElementById(`cmpCity${side}`).value;
  const year = +document.getElementById(`cmpYear${side}`).value;
  const layerKey = document.getElementById("cmpLayer").value;
  const { full, boundary } = await loadCompareCity(city);
  const yearData = full[year];
  const coord = CITY_COORD[city];

  const pts = yearData.points.map(p => ({ ...p, gd: dirClass(p.g, p.g_sig), bd: dirClass(p.b, p.b_sig) }));

  let m = cmp[`map${side}`];
  if (!m) {
    m = new maplibregl.Map({ container: `map${side}`, style: cloneStyle(currentCompareBase()), center: [coord.lon, coord.lat], zoom: coord.zoom - 1, attributionControl: false });
    m.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: CREDIT_HTML }), "bottom-right");
    cmp[`map${side}`] = m;
    await new Promise(res => (m.isStyleLoaded() ? res() : m.once("style.load", res)));
    m.getContainer().style.background = "#171b1c";
  } else {
    m.flyTo({ center: [coord.lon, coord.lat], zoom: coord.zoom - 1, duration: 600 });
  }

  const { tr, poly, dens } = cmp.dataCache[city];
  const gj = toGeoJSON(pts, poly, dens);
  if (m.getSource("base")) m.getSource("base").setData(tr);
  else { m.addSource("base", { type: "geojson", data: tr }); m.addLayer({ id: "base-fill", type: "fill", source: "base", paint: { "fill-color": "#1d2528", "fill-outline-color": "rgba(255,255,255,0.07)" } }); }
  if (m.getSource("pts")) { m.getSource("pts").setData(gj); }
  else {
    m.addSource("pts", { type: "geojson", data: gj });
    m.addLayer({ id: "pts-fill", type: "fill", source: "pts", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-opacity": DENS_OPACITY, "fill-outline-color": "rgba(14,18,20,0.55)" } });
    m.addLayer({ id: "pts", type: "circle", source: "pts", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 2, 12, 5], "circle-opacity": 0.95 } });
  }
  const { expr, bound } = cmpColorExpr(layerKey, pts);
  m.setPaintProperty("pts", "circle-color", expr); m.setPaintProperty("pts-fill", "fill-color", expr);

  const urb = { type: "FeatureCollection", features: cmp.urban.features.filter(f => f.properties.city === city) };
  if (m.getSource("urban")) m.getSource("urban").setData(urb);
  else { m.addSource("urban", { type: "geojson", data: urb }); m.addLayer({ id: "urban-fill", type: "fill", source: "urban", paint: { "fill-color": "#e8a33d", "fill-opacity": 0.09 } }, "base-fill"); }
  if (m.getSource("boundary")) { m.getSource("boundary").setData(boundary); }
  else { m.addSource("boundary", { type: "geojson", data: boundary }); m.addLayer({ id: "boundary-line", type: "line", source: "boundary", paint: { "line-color": "#f7f7f2", "line-width": 1.4, "line-opacity": 0.55 } }); }

  // fit the panel to the real county outline
  const bb = []; JSON.stringify(boundary.geometry.coordinates).replace(/\[(-?\d+\.?\d*),(-?\d+\.?\d*)\]/g, (_, x, y) => { bb.push([+x, +y]); return ""; });
  const xs = bb.map(p => p[0]), ys = bb.map(p => p[1]);
  m.resize(); m.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 24, duration: 0 });
  const label = layerKey[0] === "g" ? "Green space" : layerKey[0] === "b" ? "Blue space" : "Model fit";
  const isDir = layerKey === "gd" || layerKey === "bd";
  const rangeTxt = (bound != null && !isDir) ? `. Color scale: −${fmtBound(bound)} to +${fmtBound(bound)} (97th percentile)` : "";
  let sigTxt = "";
  if (layerKey !== "r2") {
    const base = layerKey[0], sk = base + "_sig", layerVal = base;
    const withSig = pts.filter(p => p[sk] != null);
    if (withSig.length) {
      const s = withSig.filter(p => p[sk]);
      const pos = s.filter(p => p[layerVal] > 0).length;
      sigTxt = `. Statistically significant: ${s.length.toLocaleString()} of ${withSig.length.toLocaleString()} (${pos.toLocaleString()} point to more distress, ${(s.length - pos).toLocaleString()} to less)`;
    }
  }
  const noEst = (city === "la" && year === 2023 && layerKey[0] === "b") ? ". No local blue estimate for Los Angeles: blue space is one county-wide term (t = −2.0)" : "";
  const unit = "census tracts";
  const dropTxt = year === 2023 ? "" : `. The first study has data for ${pts.length.toLocaleString()} of this county's ${cmp.dataCache[city].full["2023"].n.toLocaleString()} tracts`;
  document.getElementById(`cap${side}`).textContent =
    `${CITY_NAME[city]}, ${year}. ${label}. ${pts.length.toLocaleString()} ${unit}` +
    (yearData.fmd_mean != null ? `. Average ${yearData.fmd_mean}% often-bad mental health` : "") + sigTxt + rangeTxt + noEst + dropTxt + ".";
}

function renderCompareLegend() {
  const layerKey = document.getElementById("cmpLayer").value;
  const el = document.getElementById("cmpLegend");
  if (layerKey === "r2") {
    el.innerHTML = `<span>worse fit</span><div class="cmp-grad" style="background:linear-gradient(90deg,#2A2E2C,#1C7293,#E8A33D)"></div><span>better fit</span>`;
  } else if (layerKey === "gd" || layerKey === "bd") {
    const w = layerKey === "gd" ? "green" : "blue";
    el.innerHTML = `<span class="dirkey"><i style="background:${DIR_COLORS[0]}"></i>significantly LESS distress with more ${w} space</span><span class="dirkey"><i style="background:${DIR_COLORS[1]}"></i>not significant</span><span class="dirkey"><i style="background:${DIR_COLORS[2]}"></i>significantly MORE distress</span><span class="dirkey"><i style="background:${DIR_COLORS[3]}"></i>no local estimate</span>`;
  } else {
    const word = layerKey === "gt" ? "green" : "blue";
    el.innerHTML = `<span>significantly less distress with more ${word} space</span><div class="cmp-grad" style="background:linear-gradient(90deg,#187BAA,#59656a 45%,#59656a 55%,#D85A30)"></div><span>significantly more</span><span class="dirkey"><i style="background:${NOEST}"></i>no local estimate</span>`;
  }
}
function renderCompareWarning() {
  const yl = +document.getElementById("cmpYearL").value, yr = +document.getElementById("cmpYearR").value;
  const el = document.getElementById("cmpWarn");
  const cross = (yl === 2023) !== (yr === 2023);
  if (cross) {
    el.textContent = "These maps come from two studies with different exposure measurements and units. Compare direction and significance, not coefficient sizes.";
    el.style.display = "block";
  } else { el.style.display = "none"; }
}
function renderCompareBoth() { renderComparePanel("L"); renderComparePanel("R"); renderCompareLegend(); renderCompareWarning(); }

["cmpCityL", "cmpYearL"].forEach(id => document.getElementById(id).addEventListener("change", () => { renderComparePanel("L"); renderCompareWarning(); }));
["cmpCityR", "cmpYearR"].forEach(id => document.getElementById(id).addEventListener("change", () => { renderComparePanel("R"); renderCompareWarning(); }));
document.getElementById("cmpLayer").addEventListener("change", renderCompareBoth);

document.getElementById("compareBtn").addEventListener("click", () => {
  const inCompare = document.getElementById("compareWrap").classList.toggle("hidden") === false;
  document.getElementById("mapWrap").classList.toggle("hidden", inCompare);
  document.getElementById("rail").classList.toggle("hidden", inCompare);
  document.getElementById("compareBtn").textContent = inCompare ? "Back to single map" : "Compare two maps";
  if (inCompare) {
    document.getElementById("cmpLayer").value = "gd";
    document.getElementById("cmpCityL").value = "miami"; document.getElementById("cmpYearL").value = "2017";
    document.getElementById("cmpCityR").value = "miami"; document.getElementById("cmpYearR").value = "2023";
    setTimeout(() => { renderCompareBoth(); if (cmp.mapL) cmp.mapL.resize(); if (cmp.mapR) cmp.mapR.resize(); }, 50);
  }
});


// ===== Story tour: place -> nature -> heat -> health -> the link =====
const STORY = [
  { layer: "pmrel", title: "1. The air", text: "Fine particles (PM2.5) compared with this county's typical tract. Differences are small, and green space and PM2.5 are barely related. Adding PM2.5 to the models changed no green or blue result." },
  { layer: "lstrel", title: "2. Place and heat", text: "Summer is hot everywhere, so heat is shown against this county's own typical tract." },
  { layer: "ge", title: "3. Nature: green", text: "How much green space residents have within 500 m. Compare it with the heat map." },
  { layer: "bl", title: "4. Nature: blue", text: "Open water within 500 m of residents, weighted by population like green space. Most tracts have none, so read blue with care." },
  { layer: "fmd", title: "5. Health", text: "The share of adults reporting 14 or more bad mental-health days. CDC's model-based estimate for each tract, not a head count." },
  { layer: "triple", title: "6. Where it stacks up", text: "Tracts that are hot, low in green and high in distress at once, with income for context." },
  { layer: "greenex", title: "7. The statistical link", text: "Whether green space goes with less distress after accounting for smoking, drinking, income and education. Gray means no clear link." },
];
function showStory(i) {
  const st = STORY[i]; state.layer = st.layer; document.getElementById("layerSelect").value = st.layer;
  if (state.year !== 2023) document.querySelector('#yearRow button[data-yr="2023"]').click();
  document.querySelectorAll("#storySteps button").forEach((b, k) => b.classList.toggle("active", k === i));
  document.getElementById("storyText").textContent = st.text; render();
}
(function () {
  const rail = document.getElementById("rail"), box = document.createElement("div"); box.className = "rail-section";
  box.innerHTML = '<div class="rail-label">Guided tour</div><div class="year-row" id="storySteps">' + STORY.map((s, i) => `<button data-i="${i}">${s.title}</button>`).join("") + '</div><div class="rail-note" id="storyText">Walk through air, heat, nature, health and the link, one county at a time.</div><div class="rail-note"><a href="../index.html" id="tourStoryLink" style="color:inherit">&larr; Back to the story</a></div>';
  rail.insertBefore(box, rail.firstChild);
  box.querySelectorAll("button").forEach(b => b.onclick = () => showStory(+b.dataset.i));
})();

// keyboard access: city cards behave as buttons
document.querySelectorAll(".city-card").forEach(c => { c.tabIndex = 0; c.setAttribute("role", "button"); c.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); c.click(); } }); });

// Long layer notes collapse to a few lines with a "Read more" toggle so they never cover the map.
(function () {
  const n = document.getElementById("legendNote"); if (!n) return;
  const btn = document.createElement("button"); btn.type = "button"; btn.className = "note-toggle"; btn.textContent = "Read more"; btn.hidden = true; n.after(btn);
  let open = false;
  function sync() {
    n.classList.add("clamped");
    const overflow = n.scrollHeight > n.clientHeight + 2;
    btn.hidden = !overflow; if (!overflow || open) n.classList.remove("clamped");
  }
  btn.addEventListener("click", () => { open = !open; btn.textContent = open ? "Show less" : "Read more"; sync(); });
  new MutationObserver(() => { open = false; btn.textContent = "Read more"; sync(); }).observe(n, { childList: true, characterData: true, subtree: true });
})();
