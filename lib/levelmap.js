/* ══════════════════════════════════════════════════════════════
   Field Tools — Level loop map (window.FTLevelMap)
   A full-screen map that opens from the map button in a level loop's header and closes with ✕.
   Shows the project's control points; the ones used in this loop are highlighted and joined in the
   order they were shot. Alignments are drawn faintly for orientation; ◎ shows your GPS position.
   Leaflet and lib/alignments.js are loaded only the first time the map is opened.
   Uses the project's coordinate settings from Station / Offset (ftGetSetting('ftStationing')).
   ══════════════════════════════════════════════════════════════ */
(function () {
'use strict';
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const esriAttr = 'Tiles &copy; Esri, Maxar, Earthstar Geographics, USGS';
const UNIT_M = { usft: 1200 / 3937, ift: 0.3048, m: 1 };
const CP_COLORS = { undisturbed: '#16a34a', disturbed: '#f59e0b', missing: '#dc2626', could_not_locate: '#ea580c', uncategorized: '#7c3aed' };
const CP_LABELS = { undisturbed: 'Undisturbed', disturbed: 'Disturbed', missing: 'Missing', could_not_locate: 'Could not locate', uncategorized: 'Uncategorized' };
const LAYER_KEY = 'ft_lvmap_layer';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const norm = s => String(s == null ? '' : s).trim().toLowerCase();
const num = v => (v == null || v === '' || !isFinite(+v)) ? null : +v;

let ui = null, map = null, layers = null, libs = null, watchId = null, meMarker = null, meAcc = null, lastFit = null;

function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); });
}
function loadLibs() {
  if (libs) return libs;
  if (!document.querySelector('link[href="lib/leaflet/leaflet.css"]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'lib/leaflet/leaflet.css'; document.head.appendChild(l);
  }
  libs = Promise.all([window.L ? null : loadScript('lib/leaflet/leaflet.js'), window.FTAlign ? null : loadScript('lib/alignments.js')])
    .catch(e => { libs = null; throw e; });
  return libs;
}

function buildUI() {
  const st = document.createElement('style');
  st.textContent = `
.lvmap{position:fixed;inset:0;z-index:400;background:var(--ui-bg,#111);display:none;}
.lvmap.open{display:block;}
.lvmap-map{position:absolute;inset:0;background:#e5e7eb;}
.lvmap-close{position:absolute;z-index:1000;top:calc(env(safe-area-inset-top,0px) + 10px);right:calc(env(safe-area-inset-right,0px) + 10px);width:44px;height:44px;border-radius:50%;border:0;
  background:rgba(17,24,39,0.82);color:#fff;font:400 26px/44px -apple-system,Segoe UI,sans-serif;text-align:center;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.35);padding:0;}
.lvmap-close:active{background:rgba(17,24,39,0.95);}
.lvmap-note{position:absolute;z-index:1000;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom,0px) + 28px);max-width:calc(100% - 32px);
  background:rgba(17,24,39,0.85);color:#fff;font:600 13px/1.35 -apple-system,Segoe UI,sans-serif;padding:8px 12px;border-radius:10px;text-align:center;pointer-events:none;}
.lvmap-note:empty{display:none;}
.lvmap .leaflet-top.leaflet-left{top:env(safe-area-inset-top,0px);left:env(safe-area-inset-left,0px);}
.lvmap .leaflet-top.leaflet-right{top:calc(env(safe-area-inset-top,0px) + 56px);right:env(safe-area-inset-right,0px);}
.lvmap .leaflet-control-attribution{font-size:8px;line-height:1.2;max-width:70%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.lvmap-btn{font:800 18px/30px -apple-system,Segoe UI,sans-serif!important;text-align:center;color:#111!important;}
.lvmap .leaflet-bar.on a{background:#dbeafe;}
.lvmap-cp{background:none;border:0;}
.lvmap-cp svg{display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.5));}
.leaflet-tooltip.lvmap-lbl{background:rgba(17,24,39,0.82);color:#fff;border:0;box-shadow:none;font:700 11px/1.2 -apple-system,Segoe UI,sans-serif;padding:2px 5px;border-radius:4px;}
.leaflet-tooltip.lvmap-lbl.inloop{background:#1d4ed8;}
.leaflet-tooltip.lvmap-lbl::before{display:none;}
.lvmap-far .lvmap-lbl:not(.inloop){display:none;}
.lvmap-me{width:18px;height:18px;border-radius:50%;background:#2563eb;border:3px solid #fff;box-shadow:0 0 4px rgba(0,0,0,0.5);box-sizing:border-box;}
.lvmap-key{position:absolute;z-index:1000;left:calc(env(safe-area-inset-left,0px) + 10px);bottom:calc(env(safe-area-inset-bottom,0px) + 28px);background:rgba(255,255,255,0.92);color:#111;
  font:600 11px/1.5 -apple-system,Segoe UI,sans-serif;padding:5px 8px;border-radius:8px;box-shadow:0 1px 4px rgba(0,0,0,0.3);}
.lvmap-key i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;vertical-align:-1px;}
.lvmap-key:empty{display:none;}`;
  document.head.appendChild(st);
  const el = document.createElement('div');
  el.className = 'lvmap no-print'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Loop map');
  el.innerHTML = '<div class="lvmap-map"></div><button type="button" class="lvmap-close" aria-label="Close map" title="Close map">&times;</button><div class="lvmap-key"></div><div class="lvmap-note"></div>';
  document.body.appendChild(el);
  el.querySelector('.lvmap-close').addEventListener('click', close);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && el.classList.contains('open')) close(); });
  return { el, mapEl: el.querySelector('.lvmap-map'), note: el.querySelector('.lvmap-note'), key: el.querySelector('.lvmap-key') };
}

function ctrlBtn(html, title, onClick) {
  const C = L.Control.extend({ onAdd() {
    const wrap = L.DomUtil.create('div', 'leaflet-bar'), b = L.DomUtil.create('a', 'lvmap-btn', wrap);
    b.href = '#'; b.innerHTML = html; b.title = title; b.setAttribute('role', 'button');
    L.DomEvent.on(b, 'click', e => { L.DomEvent.stop(e); onClick(b); }); L.DomEvent.disableClickPropagation(wrap);
    return wrap; } });
  return new C({ position: 'topleft' });
}

function createMap() {
  const sat = () => L.tileLayer(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 22, attribution: esriAttr });
  const bases = {
    'Satellite + roads': L.layerGroup([sat(), L.tileLayer(ESRI + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 22 })]),
    'Satellite': sat(),
    'Streets': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 22, attribution: '&copy; OpenStreetMap contributors' }),
    'Topo': L.tileLayer(ESRI + 'World_Topo_Map/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 22, attribution: esriAttr }),
    'Blank (offline)': L.layerGroup([]),
  };
  let want = 'Satellite + roads'; try { const s = localStorage.getItem(LAYER_KEY); if (s && bases[s]) want = s; } catch (e) {}
  if (!navigator.onLine && !localStorage.getItem(LAYER_KEY)) want = 'Blank (offline)';
  const m = L.map(ui.mapEl, { zoomControl: true, maxZoom: 22, zoomSnap: 0.5 });
  m.attributionControl.setPrefix('');
  bases[want].addTo(m);
  L.control.layers(bases, null, { position: 'topright' }).addTo(m);
  m.on('baselayerchange', e => { try { localStorage.setItem(LAYER_KEY, e.name); } catch (er) {} });
  L.control.scale({ imperial: true, metric: false, position: 'bottomright' }).addTo(m);
  ctrlBtn('⛶', 'Zoom to the loop', () => { if (lastFit) m.fitBounds(lastFit, { padding: [40, 40], maxZoom: 19 }); }).addTo(m);
  if (!window.FT_NO_GPS) ctrlBtn('◎', 'Show my position', b => toggleGPS(b)).addTo(m);
  const zcls = () => ui.el.classList.toggle('lvmap-far', m.getZoom() < 16); m.on('zoomend', zcls); zcls();
  layers = { al: L.layerGroup().addTo(m), path: L.layerGroup().addTo(m), cp: L.layerGroup().addTo(m), me: L.layerGroup().addTo(m) };
  m.setView([39.16, -119.77], 10);
  return m;
}

// Project N/E (project units, ground, after check-in shift) → lat/lon. Same maths as Station / Offset.
function makeGridToLL(ps) {
  const A = window.FTAlign, u = UNIT_M[ps.units] || UNIT_M.usft, cf = +ps.cf || 1, bN = +ps.baseN || 0, bE = +ps.baseE || 0;
  return (N, E) => {
    let n = N - (+ps.shiftN || 0), e = E - (+ps.shiftE || 0);
    n = bN + (n - bN) * cf; e = bE + (e - bE) * cf; n *= u; e *= u;
    const r = ps.zone === 'LCC' ? A.lccInverse(e, n, ps.custom) : A.tmInverse(e, n, ps.zone === 'TM' ? ps.custom : (A.ZONES[ps.zone] || A.ZONES.NV_W));
    return (r && isFinite(r.lat) && isFinite(r.lon)) ? [r.lat, r.lon] : null;
  };
}
async function projectSettings(projectId) {
  let s = null; try { s = await ftGetSetting('ftStationing', null); } catch (e) {}
  const ps = Object.assign({ zone: 'NV_W', units: 'usft', cf: 1, baseN: 0, baseE: 0, shiftN: 0, shiftE: 0 }, (s && s.p && projectId && s.p[projectId]) || {});
  ps.custom = Object.assign({ lat0: 34.75, lon0: -118.5833333333, k0: 0.9999, lat1: 0, lat2: 0, fe: 800000, fn: 4000000 }, ps.custom || {});
  return ps;
}

function cpIcon(color, inLoop) {
  const w = inLoop ? 28 : 20, h = inLoop ? 26 : 18;
  const ring = inLoop ? `<circle cx="14" cy="15" r="13" fill="none" stroke="#1d4ed8" stroke-width="2.5"/>` : '';
  const svg = inLoop
    ? `<svg viewBox="0 0 28 28" width="28" height="28">${ring}<path d="M14 5 L22 20 L6 20 Z" fill="${color}" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>`
    : `<svg viewBox="0 0 22 20" width="${w}" height="${h}"><path d="M11 1.5 L20.5 18.5 L1.5 18.5 Z" fill="${color}" stroke="#fff" stroke-width="2" stroke-linejoin="round" opacity="0.9"/></svg>`;
  return L.divIcon({ className: 'lvmap-cp', html: svg, iconSize: inLoop ? [28, 28] : [w, h], iconAnchor: inLoop ? [14, 15] : [w / 2, h * 0.65] });
}
function popupHtml(p, info, units) {
  const u = units === 'm' ? 'm' : 'ft', f = v => (num(v) == null ? '' : (+v).toFixed(3));
  const col = CP_COLORS[p.status] || CP_COLORS.uncategorized;
  const rows = [`<b style="font-size:1.05em">${esc(p.name || 'Control point')}</b> <span style="color:${col};font-weight:700">${esc(CP_LABELS[p.status] || 'Uncategorized')}</span>`];
  if (info) rows.push(`<span style="color:#1d4ed8;font-weight:700">In this loop</span> · shot ${info.count}×`);
  if (num(p.elevation) != null) rows.push(`Known elev: <b>${f(p.elevation)}</b>`);
  if (info && info.elev != null) {
    const d = num(p.elevation) != null ? info.elev - (+p.elevation) : null;
    rows.push(`Loop elev: <b>${f(info.elev)}</b>${d != null ? ` <span style="color:#666">(${d >= 0 ? '+' : ''}${d.toFixed(3)} ${u})</span>` : ''}`);
  }
  rows.push(`<span style="color:#666">N ${f(p.northing)} &nbsp;E ${f(p.easting)}</span>`);
  if (p.note) rows.push(`<span style="color:#666">${esc(p.note)}</span>`);
  return `<div style="min-width:170px;max-width:240px;line-height:1.45;font-size:12.5px">${rows.join('<br>')}</div>`;
}

// What the loop did at each point name: first appearance order, times shot, last elevation
function loopInfo(rows) {
  const info = new Map(), seq = []; let order = 0;
  for (const r of rows || []) {
    if (!r || r.isVoid || !r.pointName) continue;
    const k = norm(r.pointName); let x = info.get(k);
    if (!x) { x = { order: order++, count: 0, elev: null }; info.set(k, x); }
    x.count++; if (num(r.elevation) != null) x.elev = +r.elevation;
    seq.push(k);
  }
  info.seq = seq;   // every shot's point name in order, so a closed loop's line returns to its start
  return info;
}

async function draw(opts) {
  const ps = await projectSettings(opts.projectId), toLL = makeGridToLL(ps);
  layers.al.clearLayers(); layers.path.clearLayers(); layers.cp.clearLayers();
  const bounds = [], loopBounds = [];
  // Alignments, faint, for orientation
  try {
    const A = window.FTAlign;
    const als = opts.projectId ? (await A.getForProject(opts.projectId)).filter(a => a.visible !== false) : [];
    for (const a0 of als) {
      const a = A.convertAlign(A.fixUnitLabel(a0, ps.zone), ps.units), poly = A.buildPolyline(a, ps.units), pts = [];
      const step = Math.max(1, Math.floor(poly.xs.length / 1500));
      for (let i = 0; i < poly.xs.length; i += step) { const q = toLL(poly.ys[i], poly.xs[i]); if (q) pts.push(q); }
      if (pts.length > 1) { L.polyline(pts, { weight: 3, color: '#94a3b8', opacity: 0.85, interactive: false }).addTo(layers.al); bounds.push(pts[0], pts[pts.length - 1]); }
    }
  } catch (e) { /* alignments are only context */ }
  // Control points
  let pts = [];
  try { pts = opts.projectId ? await ftGetControlPointsByProject(opts.projectId) : []; } catch (e) {}
  pts = (pts || []).filter(p => num(p.northing) != null && num(p.easting) != null);
  const info = loopInfo(opts.rows), inLoop = [], atByName = new Map();
  for (const p of pts) {
    const at = toLL(+p.northing, +p.easting); if (!at) continue;
    const li = info.get(norm(p.name)), col = CP_COLORS[p.status] || CP_COLORS.uncategorized;
    L.marker(at, { icon: cpIcon(col, !!li), zIndexOffset: li ? 800 : 300 })
      .bindTooltip(esc(p.name || ''), { permanent: true, direction: 'right', offset: [li ? 12 : 8, -3], className: 'lvmap-lbl' + (li ? ' inloop' : '') })
      .bindPopup(() => popupHtml(p, li, opts.units))
      .addTo(layers.cp);
    bounds.push(at);
    if (li) { inLoop.push(at); loopBounds.push(at); if (!atByName.has(norm(p.name))) atByName.set(norm(p.name), at); }
  }
  // Join the loop's control points in the order they were shot (back to the start on a closed loop)
  const line = [];
  for (const k of info.seq) { const at = atByName.get(k); if (at && line[line.length - 1] !== at) line.push(at); }
  if (line.length > 1) L.polyline(line, { color: '#1d4ed8', weight: 2.5, dashArray: '6 6', opacity: 0.8, interactive: false }).addTo(layers.path);
  // Key + note
  const n = inLoop.length;
  ui.key.innerHTML = pts.length ? `<div><i style="border:2.5px solid #1d4ed8;box-sizing:border-box"></i>In this loop (${n})</div><div><i style="background:#9ca3af"></i>Other control points (${pts.length - n})</div>` : '';
  ui.note.textContent = !opts.projectId ? 'This loop is not in a project, so there are no control points to show.'
    : !pts.length ? 'No control points with coordinates in this project yet. Add them in Control Points.' : '';
  // Fit: the loop's points if it used two or more, else everything
  const fit = loopBounds.length > 1 ? loopBounds : bounds;
  lastFit = fit.length ? L.latLngBounds(fit) : null;
  if (lastFit) map.fitBounds(lastFit, { padding: [50, 50], maxZoom: 18 });
}

function toggleGPS(b) {
  if (watchId != null) { stopGPS(); b.parentNode.classList.remove('on'); return; }
  if (!navigator.geolocation) { ui.note.textContent = 'GPS is not available on this device.'; return; }
  b.parentNode.classList.add('on'); let first = true;
  watchId = navigator.geolocation.watchPosition(p => {
    const at = [p.coords.latitude, p.coords.longitude];
    if (!meMarker) {
      meAcc = L.circle(at, { radius: p.coords.accuracy || 0, color: '#2563eb', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(layers.me);
      meMarker = L.marker(at, { icon: L.divIcon({ className: '', html: '<div class="lvmap-me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 1000, interactive: false }).addTo(layers.me);
    } else { meMarker.setLatLng(at); meAcc.setLatLng(at).setRadius(p.coords.accuracy || 0); }
    if (first) { first = false; map.setView(at, Math.max(map.getZoom(), 17)); }
  }, err => { ui.note.textContent = 'Could not get your position: ' + err.message; stopGPS(); b.parentNode.classList.remove('on'); },
  { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}
function stopGPS() {
  if (watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
  watchId = null; if (layers) layers.me.clearLayers(); meMarker = meAcc = null;
}

async function open(opts = {}) {
  if (!ui) ui = buildUI();
  ui.el.classList.add('open'); document.documentElement.style.overflow = 'hidden';
  ui.note.textContent = 'Loading map…';
  try {
    await loadLibs();
    if (!map) map = createMap();
    map.invalidateSize();
    await draw(opts);
    setTimeout(() => map && map.invalidateSize(), 60);
  } catch (e) { ui.note.textContent = 'Could not open the map: ' + e.message; }
}
function close() {
  if (!ui) return;
  ui.el.classList.remove('open'); document.documentElement.style.overflow = '';
  stopGPS();
  if (map) map.closePopup();
  const g = map && map.getContainer().querySelector('a[title="Show my position"]'); if (g) g.parentNode.classList.remove('on');
}

window.FTLevelMap = { open, close, isOpen: () => !!(ui && ui.el.classList.contains('open')) };
})();
