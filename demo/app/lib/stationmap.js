/* ══════════════════════════════════════════════════════════════
   Field Tools — map view (Leaflet) for Station / Offset and Station Photos
   Streets / Satellite / Satellite + roads / Topo / Blank (works offline),
   alignments with station ticks, your position & heading, Navigate target,
   point-list markers, control points, schedule items, structure-list notes and photo markers.
   Pan, pinch-zoom, follow-me, full screen. A tap that lands on several markers lists them to pick from;
   the filter button chooses which layers (and which kinds inside them) are shown.
   Requires lib/leaflet/leaflet.js and lib/stationing.js (gridToLL, aligns, pos, fix …).
   ══════════════════════════════════════════════════════════════ */
'use strict';
const FTMap = (() => {
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  const esriAttr = 'Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics, USGS, and the GIS User Community';
  function makeBases() {
    const sat = () => L.tileLayer(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 22, attribution: esriAttr });
    return {
      'Satellite + roads': L.layerGroup([sat(), L.tileLayer(ESRI + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 22 }),
        L.tileLayer(ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 22 })]),
      'Satellite': sat(),
      'Streets': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 22, attribution: '&copy; OpenStreetMap contributors' }),
      'Topo': L.tileLayer(ESRI + 'World_Topo_Map/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 22, attribution: esriAttr }),
      'Blank (offline)': L.layerGroup([]),
    };
  }
  const maps = new Map();
  const ll = (N, E) => { const r = gridToLL(N, E); return [r.lat, r.lon]; };
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  function btn(html, title, onClick, position) {
    const C = L.Control.extend({ onAdd() {
      const b = L.DomUtil.create('a', 'ftmap-btn'); b.href = '#'; b.innerHTML = html; b.title = title;
      const wrap = L.DomUtil.create('div', 'leaflet-bar'); wrap.appendChild(b);
      L.DomEvent.on(b, 'click', e => { L.DomEvent.stop(e); onClick(b); }); L.DomEvent.disableClickPropagation(wrap);
      return wrap; } });
    return new C({ position: position || 'topleft' });
  }

  function create(el) {
    const m = L.map(el, { zoomControl: true, attributionControl: true, maxZoom: 22, zoomSnap: 0.5, tap: true });
    m.attributionControl.setPrefix('');
    const bases = makeBases(), want = (G.mapLayer && bases[G.mapLayer]) ? G.mapLayer : 'Satellite + roads';
    bases[want].addTo(m);
    L.control.layers(bases, null, { position: 'topright' }).addTo(m);
    m.on('baselayerchange', e => { G.mapLayer = e.name; saveSettings(); });
    L.control.scale({ imperial: true, metric: false, position: 'bottomleft' }).addTo(m);
    const st = { m, el, follow: true, alKey: '', alLayers: new Map(), tickLayer: L.layerGroup().addTo(m), alGroup: L.layerGroup().addTo(m),
      cpGroup: L.layerGroup().addTo(m), markGroup: L.layerGroup().addTo(m), perpGroup: L.layerGroup().addTo(m), photoGroup: L.layerGroup().addTo(m), schGroup: L.layerGroup().addTo(m), strGroup: L.layerGroup().addTo(m), tgtGroup: L.layerGroup().addTo(m), me: null, acc: null, lastTgtKey: '', fitted: false, opts: {} };
    if (!NO_GPS) btn('◎', 'Follow my position', b => { st.follow = true; b.parentNode.classList.add('on'); if (pos) m.setView(ll(pos.N, pos.E), Math.max(m.getZoom(), 17)); }).addTo(m);
    btn('⊥', 'Show / hide perpendicular to the alignment', b => { G.mapPerp = !G.mapPerp; saveSettings(); b.parentNode.classList.toggle('on', G.mapPerp); drawPerp(st); }).addTo(m);
    m.getContainer().querySelector('a[title^="Show / hide perp"]').parentNode.classList.toggle('on', G.mapPerp !== false);
    btn('⤢', 'Full screen', () => { el.classList.toggle('ftmap-full'); document.body.style.overflow = el.classList.contains('ftmap-full') ? 'hidden' : ''; setTimeout(() => m.invalidateSize(), 50); }).addTo(m);
    // Filter: control points / schedule items / structure lists, each with its kinds
    btn(FILT_ICON, 'Map filter: choose what is shown', b => toggleFilter(st, b), 'topright').addTo(m);
    st.filtBtn = m.getContainer().querySelector('a[title^="Map filter"]').parentNode;
    st.filtBtn.classList.toggle('on', hidList().length > 0);
    if (typeof FTSheets !== 'undefined') FTSheets.attach(m, el);   // plan sheets as map layers (only pages that load lib/sheetlayers.js)
    btn('⛶', 'Zoom to alignment', () => { st.follow = false; const b = alBounds(); if (b) m.fitBounds(b, { padding: [20, 20] }); }).addTo(m);
    m.on('dragstart', () => { st.follow = false; });
    m.on('click', () => closePick(st));
    m.on('zoomend moveend', () => drawTicks(st));
    const zcls = () => el.classList.toggle('ftmap-far', m.getZoom() < 17); m.on('zoomend', zcls); zcls();
    // start somewhere sensible
    const b = alBounds(); if (b) m.fitBounds(b, { padding: [20, 20] }); else m.setView([39.16, -119.77], 10);
    return st;
  }
  function alBounds() {
    const pts = [];
    for (const a of aligns) { if (a.visible === false) continue; const [x0, y0, x1, y1] = a.poly.bbox; pts.push(ll(y0, x0), ll(y1, x1)); }
    return pts.length ? L.latLngBounds(pts) : null;
  }
  // Office version (no GPS): move the map to the project when it opens, and again when the project, its alignments
  // or its coordinate system change. Alignments first; a project without any uses its control points.
  function fitProject(st) {
    if (!st.el.offsetParent && !st.el.classList.contains('ftmap-full')) return;
    const ps = PS(), key = [G.projId, aligns.map(a => a.id).join(), ps.zone, ps.units, ps.cf, ps.baseN, ps.baseE, ps.shiftN, ps.shiftE, JSON.stringify(ps.custom)].join('|');
    if (key === st.fitKey) return;
    let b = alBounds();
    if (!b) {
      const pid = G.projId || '';
      if (cpCache.projId !== pid) { cpLoad(false).then(() => { if (cpCache.projId === pid && pid === (G.projId || '')) fitProject(st); }); return; }
      if (cpCache.pts.length) b = L.latLngBounds(cpCache.pts.map(p => ll(parseFloat(p.northing), parseFloat(p.easting))));
    }
    st.fitKey = key;
    if (b) st.m.fitBounds(b, { padding: [20, 20], maxZoom: 18, animate: false });
  }
  function alignKey() { const ps = PS(); return aligns.map(a => a.id + (a.visible === false ? 0 : 1)).join() + '|' + [ps.zone, ps.units, ps.cf, ps.baseN, ps.baseE, ps.shiftN, ps.shiftE, JSON.stringify(ps.custom)].join(); }
  function drawAligns(st) {
    st.alGroup.clearLayers(); st.alLayers.clear(); st.tickCache = {};
    for (const a of aligns) {
      if (a.visible === false) continue;
      const { xs, ys } = a.poly, pts = [];
      for (let i = 0; i < xs.length; i++) pts.push(ll(ys[i], xs[i]));
      const line = L.polyline(pts, { weight: 3, color: '#94a3b8', opacity: 0.95 }).bindTooltip(esc(a.name), { sticky: true });
      line.addTo(st.alGroup); st.alLayers.set(a.id, line);
    }
    st.hlId = null; drawTicks(st);
  }
  function highlight(st, al) {
    const id = al ? al.id : null; if (st.hlId === id) return;
    st.hlId = id;
    st.alLayers.forEach((l, k) => { l.setStyle(k === id ? { color: '#2563eb', weight: 5 } : { color: '#94a3b8', weight: 3 }); if (k === id) l.bringToFront(); });
    drawTicks(st);
  }
  // Station label spacing by zoom band — user-adjustable in Setup (G.mapTicks), per unit system
  const TICK_DEFAULTS = { ft: { close: 50, mid: 100, far: 500, vfar: 1000 }, m: { close: 20, mid: 50, far: 200, vfar: 500 } };
  function tickSpacing(z, u) {
    const sys = u === 'm' ? 'm' : 'ft', cfg = Object.assign({}, TICK_DEFAULTS[sys], (G.mapTicks || {})[sys]);
    const band = z >= 18 ? 'close' : z >= 16 ? 'mid' : z >= 14 ? 'far' : z >= 12 ? 'vfar' : null;
    return band ? +cfg[band] || 0 : 0;
  }
  // Station ticks on the highlighted alignment: square to the line, label beside it on the chosen side
  function drawTicks(st) {
    st.tickLayer.clearLayers();
    const al = aligns.find(a => a.id === st.hlId); if (!al) return;
    const z = st.m.getZoom(), u = unitsOf(al), per = tickSpacing(z, u);
    if (!per) return;
    const key = al.id + ':' + per + ':' + st.alKey;
    st.tickCache = st.tickCache || {};
    if (!st.tickCache[key]) {
      const out = [], { xs, ys, ss } = al.poly;
      for (let i = 0; i < xs.length - 1; i++) {
        const d0 = displaySta(al, ss[i]), d1 = displaySta(al, ss[i + 1]); if (d1 - d0 > per * 200) continue;
        for (let k = Math.ceil((d0 - 1e-6) / per) * per; k <= d1 + 1e-6 && k < d0 + per * 200; k += per) {
          const t = (k - d0) / ((d1 - d0) || 1), x = xs[i] + t * (xs[i + 1] - xs[i]), y = ys[i] + t * (ys[i + 1] - ys[i]);
          if (out.length && Math.abs(out[out.length - 1].k - k) < 1e-6 && Math.hypot(out[out.length - 1].x - x, out[out.length - 1].y - y) < 1) continue;
          const L2 = Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i]) || 1;
          // right-hand normal (looking up-station), in grid units: (dy, -dx)
          const rx = (ys[i + 1] - ys[i]) / L2, ry = -(xs[i + 1] - xs[i]) / L2;
          out.push({ k, x, y, at: ll(y, x), r: ll(y + ry * 50, x + rx * 50), lbl: fmtSta(k, u).replace(/\.\d+$/, '') + sideTxt(staSide(al, ss[i] + t * (ss[i + 1] - ss[i]))) });
        }
      }
      st.tickCache[key] = out;
    }
    const bounds = st.m.getBounds().pad(0.2), side = G.mapTickSide === 'left' ? -1 : 1, TICK = 9, GAP = 4;
    for (const t of st.tickCache[key]) {
      if (!bounds.contains(t.at)) continue;
      // work in screen pixels so ticks/labels keep the same size at every zoom
      // direction from unrounded projected pixels (container points are rounded to whole pixels)
      const p0 = st.m.latLngToContainerPoint(t.at), q0 = st.m.project(t.at, z), qr = st.m.project(t.r, z);
      let ux = qr.x - q0.x, uy = qr.y - q0.y; const n = Math.hypot(ux, uy) || 1; ux = ux / n * side; uy = uy / n * side;
      const tA = st.m.containerPointToLatLng([p0.x - ux * TICK, p0.y - uy * TICK]), tB = st.m.containerPointToLatLng([p0.x + ux * TICK, p0.y + uy * TICK]);
      L.polyline([tA, tB], { color: '#2563eb', weight: 2.5, interactive: false }).addTo(st.tickLayer);
      // text runs outward along the tick direction; flipped 180° when it would read upside down
      let ang = Math.atan2(uy, ux) * 180 / Math.PI;
      const flip = ang > 90 || ang < -90;
      const tf = flip ? `rotate(${ang + 180}deg) translate(calc(-100% - ${GAP}px), -50%)` : `rotate(${ang}deg) translate(${GAP}px, -50%)`;
      L.marker(tB, { interactive: false, icon: L.divIcon({ className: 'ftmap-sta', html: `<span style="transform:${tf}">${t.lbl}</span>`, iconSize: [0, 0] }) }).addTo(st.tickLayer);
    }
  }
  function refreshTicks() { maps.forEach(st => { st.tickCache = {}; drawTicks(st); }); }
  function drawMe(st) {
    if (!pos || !fix) return;
    const p = ll(pos.N, pos.E), h = headingNow(), accFt = fix.acc / UNIT_M[PS().units];
    const html = `<div class="ftmap-me">${h != null ? `<div class="ftmap-cone" style="transform:rotate(${h}deg)"></div>` : ''}<div class="ftmap-dot"></div></div>`;
    if (!st.me) {
      st.acc = L.circle(p, { radius: fix.acc, color: '#3b82f6', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(st.m);
      st.me = L.marker(p, { icon: L.divIcon({ className: '', html, iconSize: [60, 60], iconAnchor: [30, 30] }), interactive: false, zIndexOffset: 1000 }).addTo(st.m);
      st.meHtml = html;
      if (st.follow) st.m.setView(p, Math.max(st.m.getZoom(), 17));
    } else {
      st.me.setLatLng(p); st.acc.setLatLng(p).setRadius(fix.acc);
      if (st.meHtml !== html) { st.me.setIcon(L.divIcon({ className: '', html, iconSize: [60, 60], iconAnchor: [30, 30] })); st.meHtml = html; }
      if (st.follow && !st.opts.target) st.m.panTo(p, { animate: false });
    }
    void accFt;
  }
  // Dotted line square to the alignment from your position, with station/offset label
  function drawPerp(st) {
    st.perpGroup.clearLayers();
    if (G.mapPerp === false || !pos) return;
    const al = aligns.find(a => a.id === st.hlId); if (!al) return;
    const r = stationOffset(al.poly, pos.E, pos.N); if (!r || !r.inRange) return;
    const foot = pointAt(al.poly, r.sta, 0), a = ll(pos.N, pos.E), b = ll(foot.y, foot.x);
    L.polyline([a, b], { color: '#111827', weight: 2.5, dashArray: '2 6', lineCap: 'round', interactive: false }).addTo(st.perpGroup);
    L.polyline([a, b], { color: '#facc15', weight: 2.5, dashArray: '2 6', dashOffset: '4', lineCap: 'round', interactive: false }).addTo(st.perpGroup);
    L.circleMarker(b, { radius: 4, color: '#111827', weight: 2, fillColor: '#facc15', fillOpacity: 1, interactive: false }).addTo(st.perpGroup);
    L.marker(a, { interactive: false, zIndexOffset: 1100, icon: L.divIcon({ className: 'ftmap-perp', html: `<span>${fmtStaEq(al, r.sta)} · ${fmtOff(r.off, unitsOf(al))}</span>`, iconSize: [0, 0] }) }).addTo(st.perpGroup);
  }
  function drawTarget(st, opts) {
    st.tgtGroup.clearLayers();
    const t = opts.target; if (!t) { st.lastTgtKey = ''; return; }
    const tp = ll(t.y, t.x);
    L.marker(tp, { icon: L.divIcon({ className: 'ftmap-tgt', html: '✕', iconSize: [28, 28], iconAnchor: [14, 14] }), interactive: false, zIndexOffset: 900 }).addTo(st.tgtGroup);
    if (pos) L.polyline([ll(pos.N, pos.E), tp], { color: '#dc2626', weight: 2.5, dashArray: '8 6', interactive: false }).addTo(st.tgtGroup);
    const key = t.x.toFixed(2) + ',' + t.y.toFixed(2);
    if (key !== st.lastTgtKey) {   // new target: frame you + target once
      st.lastTgtKey = key;
      const b = L.latLngBounds([tp].concat(pos ? [ll(pos.N, pos.E)] : []));
      st.m.fitBounds(b.pad(0.25), { maxZoom: 19, animate: false });
    } else if (st.follow && pos) {
      const b = L.latLngBounds([tp, ll(pos.N, pos.E)]);
      if (!st.m.getBounds().contains(b)) st.m.fitBounds(b.pad(0.25), { maxZoom: 19, animate: false });
    }
  }
  function drawMarks(st, opts) {
    const marks = opts.marks || [], key = JSON.stringify(marks.map(m => [m.id, m.done, m.active, m.x.toFixed(1), m.y.toFixed(1)]));
    if (key === st.markKey) return; st.markKey = key;
    st.markGroup.clearLayers();
    for (const mk of marks) {
      if (mk.active) continue;
      const col = mk.done ? '#16a34a' : '#f59e0b';
      reg(st, L.circleMarker(ll(mk.y, mk.x), { radius: 7, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1 })
        .bindTooltip(esc(mk.label || ''), { direction: 'top' }), { title: mk.label || 'Point', sub: 'Point list' + (mk.done ? ' · done' : ''), icon: dotSvg(col),
          act: () => opts.onMark && opts.onMark(mk.id) }).addTo(st.markGroup);
    }
  }
  function drawPhotos(st, opts) {
    const ph = (opts.photos || []).filter(p => p.lat != null), key = ph.map(p => p.id).join();
    if (key === st.photoKey) return; st.photoKey = key;
    st.photoGroup.clearLayers();
    for (const p of ph) {
      reg(st, L.marker([p.lat, p.lon], { icon: L.divIcon({ className: 'ftmap-photo', html: '📷', iconSize: [26, 26], iconAnchor: [13, 13] }) }),
        { title: p.name || (p.staText ? 'STA ' + p.staText : 'Photo'), sub: 'Photo' + (p.staText ? ' · ' + p.staText : ''), icon: '<span style="font-size:15px">📷</span>',
          popup: () => `<div style="width:170px"><img src="${p.thumb}" style="width:100%;border-radius:6px;display:block;margin-bottom:4px;"><b>${esc(p.name || (p.staText ? 'STA ' + p.staText : ''))}</b><br>${esc(p.staText ? p.staText + ' · ' + p.offText : '')}<br>${esc(p.desc || '')}</div>` })
        .addTo(st.photoGroup);
    }
  }
  // ── Control points (from the Control Points tool, same project) ──
  const CP_COLORS = { undisturbed: '#16a34a', disturbed: '#f59e0b', missing: '#dc2626', could_not_locate: '#ea580c', uncategorized: '#7c3aed' };
  const CP_LABELS = { undisturbed: 'Undisturbed', disturbed: 'Disturbed', missing: 'Missing', could_not_locate: 'Could not locate', uncategorized: 'Uncategorized' };
  const cpSvg = col => `<svg viewBox="0 0 22 20" width="22" height="20"><path d="M11 1.5 L20.5 18.5 L1.5 18.5 Z" fill="${col}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><circle cx="11" cy="12.5" r="2" fill="#fff"/></svg>`;
  let cpCache = { projId: null, at: 0, pts: [] }, cpBusy = null;
  function cpLoad(force) {
    if (typeof ftGetControlPointsByProject !== 'function') return Promise.resolve();
    const pid = G.projId || '';
    if (!force && cpCache.projId === pid && Date.now() - cpCache.at < 15000) return Promise.resolve();
    if (cpBusy) return cpBusy;
    cpBusy = (pid ? ftGetControlPointsByProject(pid) : Promise.resolve([])).then(pts => {
      cpCache = { projId: pid, at: Date.now(), pts: (pts || []).filter(p => isFinite(parseFloat(p.northing)) && isFinite(parseFloat(p.easting))) };
    }).catch(() => {}).finally(() => { cpBusy = null; maps.forEach(s => { s.cpKey = ''; drawCPs(s); }); });
    return cpBusy;
  }
  const fmtNum = (v, d = 3) => (v == null || v === '' || !isFinite(+v)) ? '' : (+v).toFixed(d);
  function cpWhere(N, E) {
    let best = null;
    for (const a of aligns) { if (a.visible === false) continue; const r = stationOffset(a.poly, E, N); if (r && (!best || (r.inRange ? r.dist : r.dist + 1e6) < (best.r.inRange ? best.r.dist : best.r.dist + 1e6))) best = { a, r }; }
    return best;
  }
  function cpPopup(p) {
    const N = parseFloat(p.northing), E = parseFloat(p.easting), u = PS().units, w = cpWhere(N, E);
    const sheetSta = p.newStation || p.oldStation, sheetDist = p.distanceNew ?? p.distanceOld;
    const away = pos ? Math.hypot(pos.N - N, pos.E - E) : null;
    const rows = [
      `<b style="font-size:1.05em">${esc(p.name || 'Control point')}</b> <span style="color:${CP_COLORS[p.status] || CP_COLORS.uncategorized};font-weight:700">${esc(CP_LABELS[p.status] || 'Uncategorized')}</span>`,
      w ? `Sta/Off: <b>${fmtStaEq(w.a, w.r.sta)} · ${fmtOff(w.r.off, unitsOf(w.a))}</b>${w.r.inRange ? '' : ' (beyond ends)'}<br><span style="color:#666">${esc(w.a.name)}</span>` : '',
      sheetSta || sheetDist != null ? `Control sheet: ${esc([sheetSta ? 'Sta ' + sheetSta : '', sheetDist != null && sheetDist !== '' ? 'Dist ' + sheetDist : ''].filter(Boolean).join(' · '))}` : '',
      `N ${fmtNum(N)} &nbsp;E ${fmtNum(E)}${p.elevation != null && p.elevation !== '' ? ' &nbsp;El ' + fmtNum(p.elevation) : ''}`,
      away != null ? `From you: <b>${away.toFixed(1)} ${u === 'm' ? 'm' : 'ft'}</b>` : '',
      p.note ? `<span style="color:#666">${esc(p.note)}</span>` : '',
      p.statusDate ? `<span style="color:#666">Status set ${esc(p.statusDate)}</span>` : '',
      typeof ftSaveControlPoint === 'function' ? `<div class="ftmap-cpstat">${Object.keys(CP_LABELS).filter(k => k !== 'uncategorized').map(k =>
        `<button data-st="${k}" class="${p.status === k ? 'on' : ''}" style="--c:${CP_COLORS[k]}">${CP_LABELS[k]}</button>`).join('')}</div>` : '',
      typeof window.ftNavigateToGrid === 'function' && w ? `<button class="ftmap-cpnav" data-cp="${esc(p.id)}">➤ Navigate here</button>` : ''
    ].filter(Boolean);
    return `<div style="min-width:180px;max-width:240px;line-height:1.45;font-size:12.5px">${rows.join('<br>')}</div>`;
  }
  // Update a control point's status from the map (same as the Control Points tool's quick status)
  async function setCPStatus(p, status, st) {
    try {
      const rec = (typeof ftGetControlPoint === 'function' && await ftGetControlPoint(p.id)) || p;
      const newStatus = rec.status === status ? 'uncategorized' : status;      // tap the current status again to clear it
      rec.status = newStatus; if (newStatus !== 'uncategorized') rec.statusDate = new Date().toISOString().split('T')[0];
      await ftSaveControlPoint(rec);
      st.m.closePopup(); await cpLoad(true);
      if (typeof toast === 'function') toast(`${rec.name || 'Control point'}: ${CP_LABELS[newStatus]}`);
    } catch (err) { if (typeof toast === 'function') toast('Could not save: ' + err.message); }
  }
  function drawCPs(st) {
    if (!isOn('cp')) { if (st.cpKey !== 'off') { st.cpGroup.clearLayers(); st.cpKey = 'off'; } return; }
    cpLoad(false);
    const key = cpCache.projId + '|' + cpCache.at + '|' + st.alKey + '|' + hidKey();
    if (key === st.cpKey) return; st.cpKey = key;
    st.cpGroup.clearLayers();
    for (const p of cpCache.pts) {
      const stt = CP_LABELS[p.status] ? p.status : 'uncategorized';
      if (!isOn('cp/' + stt)) continue;
      const col = CP_COLORS[stt], svg = cpSvg(col);
      reg(st, L.marker(ll(parseFloat(p.northing), parseFloat(p.easting)), { zIndexOffset: 500, icon: L.divIcon({ className: 'ftmap-cp', iconSize: [22, 20], iconAnchor: [11, 13], html: svg }) })
        .bindTooltip(esc(p.name || ''), { permanent: true, direction: 'right', offset: [8, -3], className: 'ftmap-cplbl' }),
        { title: p.name || 'Control point', sub: 'Control point · ' + CP_LABELS[stt], icon: svg, popup: () => cpPopup(p),
          onOpen: pe => {
            const b = pe.querySelector('.ftmap-cpnav');
            if (b) b.onclick = () => { st.m.closePopup(); window.ftNavigateToGrid(parseFloat(p.northing), parseFloat(p.easting), p.name || 'control point'); };
            pe.querySelectorAll('.ftmap-cpstat button').forEach(sb => sb.onclick = () => setCPStatus(p, sb.dataset.st, st));
          } })
        .addTo(st.cpGroup);
    }
  }
  // ── Schedule items (schedules.html): placed from their alignment label, station and offset ──
  const SCH = { not_started: ['Not started', '#64748b'], staked: ['Staked out', '#7c3aed'], installed: ['Installed', '#2563eb'], inspected: ['Inspected', '#16a34a'], issue: ['Issue', '#dc2626'] };
  const SCH_KIND = { lightpole: 'Light pole', signalpole: 'Signal pole', head: 'Signal head', itspole: 'ITS pole', pullbox: 'Pull box', conduit: 'Conduit run', cabinet: 'Cabinet', pedestal: 'Service pedestal', dms: 'DMS sign', cctv: 'CCTV camera', rwis: 'RWIS station', loop: 'Loop detector' };
  let schCache = { projId: null, at: 0, items: [], map: {} }, schBusy = null;
  function schLoad(force) {
    if (typeof ftGetScheduleItems !== 'function') return Promise.resolve();
    const pid = G.projId || '';
    if (!force && schCache.projId === pid && Date.now() - schCache.at < 15000) return Promise.resolve();
    if (schBusy) return schBusy;
    schBusy = (pid ? Promise.all([ftGetScheduleItems(pid), ftGetScheduleProject(pid)]) : Promise.resolve([[], null])).then(([items, sp]) => {
      schCache = { projId: pid, at: Date.now(), items: (items || []).filter(i => i.kind !== 'head'), map: (sp && sp.alignMap) || {} };
    }).catch(() => {}).finally(() => { schBusy = null; maps.forEach(s => { s.schKey = ''; s.strKey = ''; drawSched(s); drawStruct(s); }); });
    return schBusy;
  }
  // Grid position of a schedule item, or null (no station, alignment not mapped / not loaded)
  function schWhere(it) {
    if (it.sta == null || !isFinite(it.sta)) return null;
    const al = aligns.find(a => a.id === (it.alignId || schCache.map[it.align || ''])); if (!al) return null;
    const k = PS().units === 'm' ? 1200 / 3937 : 1;
    try { const r = resolveSta(al, it.sta * k, ''); if (!r) return null; const p = pointAt(al.poly, r.internal, (it.off || 0) * k); return p ? { al, N: p.y, E: p.x, k } : null; } catch (e) { return null; }
  }
  function schPopup(it, w) {
    const s = SCH[it.status] || SCH.not_started, last = (it.history || [])[it.history ? it.history.length - 1 : 0];
    const away = pos ? Math.hypot(pos.N - w.N, pos.E - w.E) : null;
    const staTxt = it.sta != null ? (Math.floor(it.sta / 100) + '+' + (it.sta % 100).toFixed(it.sta % 1 ? 2 : 0).padStart(it.sta % 1 ? 5 : 2, '0')) : '';
    const rows = [
      `<b style="font-size:1.05em">${esc(it.itemNo)}</b> ${esc(SCH_KIND[it.kind] || it.kind)} <span style="color:${s[1]};font-weight:700">${s[0]}</span>`,
      `${it.align ? '"' + esc(it.align) + '" ' : ''}Sta ${esc(staTxt)} · ${it.offAbs != null ? esc(it.offAbs) + "' " + esc(it.side || '') : ''}${it.existing ? ' · <b>Existing</b>' : ''}`,
      it.type ? `Type: ${esc(it.type)}` : '',
      away != null ? `From you: <b>${away.toFixed(1)} ${PS().units === 'm' ? 'm' : 'ft'}</b>` : '',
      last && last.status ? `<span style="color:#666">${esc((SCH[last.status] || [''])[0])} ${esc(String(last.at || '').slice(0, 10))} ${esc(last.by || '')}</span>` : '',
      it.note ? `<span style="color:#666">${esc(it.note)}</span>` : '',
      typeof ftSaveScheduleItem === 'function' ? `<div class="ftmap-cpstat">${Object.keys(SCH).filter(k => k !== 'not_started').map(k =>
        `<button data-st="${k}" class="${it.status === k ? 'on' : ''}" style="--c:${SCH[k][1]}">${SCH[k][0]}</button>`).join('')}</div>` : '',
      typeof window.ftNavigateToStation === 'function' ? `<button class="ftmap-cpnav ftmap-schnav">➤ Navigate here</button>` : ''
    ].filter(Boolean);
    return `<div style="min-width:180px;max-width:240px;line-height:1.45;font-size:12.5px">${rows.join('<br>')}</div>`;
  }
  async function setSchStatus(it, status, st) {
    try {
      const rec = (await ftGetScheduleItem(it.id)) || it;
      const ns = rec.status === status ? 'not_started' : status;     // tap the current status again to clear it
      let by = ''; try { by = (await ftGetSetting('ftInitials', '')) || ''; } catch (e) {}
      rec.status = ns; rec.history = (rec.history || []).concat([{ status: ns, at: new Date().toISOString(), by }]);
      await ftSaveScheduleItem(rec);
      st.m.closePopup(); await schLoad(true);
      if (typeof toast === 'function') toast(`${rec.itemNo}: ${SCH[ns][0]}`);
    } catch (err) { if (typeof toast === 'function') toast('Could not save: ' + err.message); }
  }
  function drawSched(st) {
    schLoad(false);
    const placed = [];
    for (const it of schCache.items) { const w = schWhere(it); if (w) placed.push({ it, w }); }
    st.schPlaced = placed.length;
    if (!isOn('sch') || !placed.length) { if (st.schKey !== 'off') { st.schGroup.clearLayers(); st.schKey = 'off'; } return; }
    const key = schCache.projId + '|' + schCache.at + '|' + st.alKey + '|' + hidKey();
    if (key === st.schKey) return; st.schKey = key;
    st.schGroup.clearLayers();
    const byId = new Map(placed.map(p => [p.it.id, p]));
    // conduit runs: a line between their From / To items
    for (const c of schCache.items.filter(i => i.kind === 'conduit')) {
      if (!isOn(schId(c))) continue;
      const a = byId.get(c.fromId), b = byId.get(c.toId); if (!a || !b) continue;
      L.polyline([ll(a.w.N, a.w.E), ll(b.w.N, b.w.E)], { color: (SCH[c.status] || SCH.not_started)[1], weight: 3, opacity: 0.8, dashArray: c.existing ? '4 6' : null })
        .bindTooltip(esc('Conduit ' + c.itemNo + (c.lengthFt ? ' · ' + c.lengthFt + ' ft' : '')), { sticky: true }).addTo(st.schGroup);
    }
    for (const { it, w } of placed) {
      if (!isOn(schId(it))) continue;
      const col = (SCH[it.status] || SCH.not_started)[1], sq = it.kind === 'pullbox' || it.kind === 'cabinet' || it.kind === 'pedestal';
      const svg = `<svg viewBox="0 0 18 18" width="18" height="18">${sq ? `<rect x="2" y="2" width="14" height="14" rx="2" fill="${col}" stroke="#fff" stroke-width="2"/>` : `<circle cx="9" cy="9" r="7" fill="${col}" stroke="#fff" stroke-width="2"/>`}${it.existing ? '<circle cx="9" cy="9" r="2.2" fill="#fff"/>' : ''}</svg>`;
      reg(st, L.marker(ll(w.N, w.E), { zIndexOffset: 400, icon: L.divIcon({ className: 'ftmap-cp ftmap-sch', iconSize: [18, 18], iconAnchor: [9, 9], html: svg }) })
        .bindTooltip(esc(it.itemNo), { permanent: true, direction: 'right', offset: [7, 0], className: 'ftmap-cplbl' }),
        { title: it.itemNo, sub: (SCH_KIND[it.kind] || it.kind) + ' · ' + (SCH[it.status] || SCH.not_started)[0], icon: svg, popup: () => schPopup(it, w),
          onOpen: pe => {
            const b = pe.querySelector('.ftmap-schnav');
            if (b) b.onclick = () => { st.m.closePopup(); window.ftNavigateToStation(w.al.id, it.sta * w.k, (it.off || 0) * w.k, it.itemNo); };
            pe.querySelectorAll('.ftmap-cpstat button').forEach(sb => sb.onclick = () => setSchStatus(it, sb.dataset.st, st));
          } })
        .addTo(st.schGroup);
    }
  }
  // ── Structure lists (structures.html): each note placed from its station text ──
  const STR_COL = { roadway: '#ea580c', drainage: '#0891b2', lighting: '#ca8a04', sign: '#7c3aed', striping: '#4d7c0f', bridge: '#78716c', other: '#db2777' };
  let strCache = { projId: null, at: 0, lists: [], field: {}, keys: new Map() }, strBusy = null;
  const strKey = L0 => L0.kind === 'other' ? 'other:' + L0.title : L0.kind;
  function strLoad(force) {
    if (typeof ftGetStructureLists !== 'function') return Promise.resolve();
    const pid = G.projId || '';
    if (!force && strCache.projId === pid && Date.now() - strCache.at < 15000) return Promise.resolve();
    if (strBusy) return strBusy;
    strBusy = (pid ? Promise.all([ftGetStructureLists(pid), ftGetStructField(pid)]) : Promise.resolve([])).then(([rec, sf]) => {
      const lists = (rec && rec.lists) || [], field = (sf && sf.notes) || {}, keys = new Map();
      if (window.FTStruct) for (const [k, x] of FTStruct.matchField(lists, field).rows) keys.set(x.r, k);
      strCache = { projId: pid, at: Date.now(), lists, field, keys };
    }).catch(() => {}).finally(() => { strBusy = null; maps.forEach(s => { s.strKey = ''; drawStruct(s); }); });
    return strBusy;
  }
  // Station text of a note → { label, pts: [{sta, off, side}], range } (FTStruct.parseSta, lib/structlists.js)
  const strParse = t => window.FTStruct ? FTStruct.parseSta(t) : null;
  const strTag = r => window.FTStruct ? FTStruct.tag(r) : (r.sheet ? 'SHT' + r.sheet + '-' : '') + (r.note || '\u2013');
  // Alignment for a label: the Schedules alignment map, else an alignment named like it, else the only alignment
  function strAlign(label) {
    const vis = aligns.filter(a => a.visible !== false);
    if (label) {
      const id = schCache.map[label]; if (id) { const a = aligns.find(x => x.id === id); if (a) return a; }
      const L1 = label.toUpperCase().replace(/\s+/g, ' ');
      const hit = vis.filter(a => { const n = String(a.name || '').toUpperCase(); return n === L1 || n.split(/[^A-Z0-9]+/).includes(L1.replace(/[^A-Z0-9]/g, '')); });
      if (hit.length === 1) return hit[0];
    }
    return vis.length === 1 ? vis[0] : null;
  }
  // Grid points of a note: { al, k, pts: [{N, E, sta, off, side, internal}], line: [[lat, lon] …] } or null
  // where: the note's station, with the offset from its plan sheet note or its description (FTStruct.locate)
  function strWhere(r) {
    const ps = window.FTStruct ? FTStruct.locate(r) : null; if (!ps) return null;
    const al = strAlign(ps.label); if (!al) return null;
    const k = PS().units === 'm' ? 1200 / 3937 : 1, out = [];
    for (const p of ps.pts) {
      let rs = null; try { rs = resolveSta(al, p.sta * k, ''); } catch (e) {}
      if (!rs || !isFinite(rs.internal)) continue;
      const q = pointAt(al.poly, rs.internal, (p.off || 0) * k); if (!q) continue;
      out.push({ N: q.y, E: q.x, sta: p.sta, off: p.off, side: p.side, internal: rs.internal });
    }
    if (!out.length) return null;
    let line = null;
    if (ps.range && out.length === 2) {
      const [a, b] = out, n = Math.max(2, Math.min(200, Math.ceil(Math.abs(b.internal - a.internal) / 10)));
      line = [];
      for (let i = 0; i <= n; i++) {
        const f = i / n, q = pointAt(al.poly, a.internal + (b.internal - a.internal) * f, ((a.off || 0) + ((b.off || 0) - (a.off || 0)) * f) * k);
        if (q) line.push(ll(q.y, q.x));
      }
    }
    return { al, k, pts: out, line, range: !!line, wide: !!ps.wide, from: ps.from };
  }
  // Every note of the project's lists with its place (cached until the lists, alignments or alignment map change)
  let strPl = { key: null, placed: [], notPlaced: 0 };
  function strPlaced() {
    const key = strCache.projId + '|' + strCache.at + '|' + schCache.at + '|' + alignKey();
    if (key === strPl.key) return strPl;
    const placed = []; let notPlaced = 0;
    for (const L0 of strCache.lists) for (const r of L0.rows || []) { const w = strWhere(r); if (w) placed.push({ L0, r, w }); else if (L0.kind !== 'striping') notPlaced++; }
    return (strPl = { key, placed, notPlaced });
  }
  const fmtQ = v => v === 'LS' ? 'LS' : (+v).toLocaleString('en-US', { maximumFractionDigits: 3 });
  // Field status of a note, with the way to its status buttons and photos (structures.html)
  function strStatus(r) {
    const key = strCache.keys.get(r); if (!key) return '';
    const s = FTStruct.noteState(strCache.field[key], Object.keys(r.q || {}));
    return `<b style="color:${s.color}">\u25cf ${esc(s.label)}</b>${s.at ? ' ' + esc([new Date(s.at).toLocaleDateString(), s.by].filter(Boolean).join(' \u00b7 ')) : ''} <a class="ftmap-strst" href="structures.html?project=${encodeURIComponent(strCache.projId)}&note=${encodeURIComponent(key)}">Status and photos</a>`;
  }
  function strPopup(L0, r, w) {
    const items = new Map(L0.items.map(i => [i.key, i])), keys = Object.keys(r.q || {}), u = PS().units;
    const away = pos ? Math.min(...w.pts.map(p => Math.hypot(pos.N - p.N, pos.E - p.E))) : null;
    const rows = [
      `<b style="font-size:1.05em">${esc(strTag(r))}</b>${r.sheet ? ' · Sheet ' + esc(r.sheet) + (r.panels ? '' : ', note ' + esc(r.note || '–')) : ''} <span style="color:${STR_COL[L0.kind] || STR_COL.other};font-weight:700">${esc(L0.label)}</span>`,
      r.desc ? `<b>${esc(r.desc)}</b>` : '',
      strStatus(r),
      `Sta. ${esc(r.sta || (r.plan && r.plan.sta) || '')}`,
      w.wide ? '<span style="color:#666">Project-wide note (hidden on the map unless turned on in the filter)</span>' : '',
      `<span style="color:#666">On map: ${w.pts.map(p => fmtStaEq(w.al, p.internal) + (p.off ? ' · ' + fmtOff(p.off * w.k, unitsOf(w.al)) : p.side ? ' · ' + esc(p.side) : '')).join(w.range ? ' to ' : ', ')} (${esc(w.al.name)})${w.from === 'plan' ? ' · offset from plan sheet ' + esc(r.sheet) : ''}</span>`,
      keys.length ? `<div class="ftmap-stritems">${keys.map(k2 => { const it = items.get(k2) || {}, v = r.q[k2];
        return `<div><b>${esc(it.no || k2)}</b> ${esc(it.desc || '')} <span style="white-space:nowrap">— ${fmtQ(v)}${v === 'LS' ? '' : ' ' + esc(it.unit || '')}</span></div>`; }).join('')}</div>` : '',
      r.county ? `<span style="color:#666">${esc(r.county)} County</span>` : '',
      away != null ? `From you: <b>${away.toFixed(1)} ${u === 'm' ? 'm' : 'ft'}</b>` : '',
      typeof window.ftNavigateToStation === 'function' ? (w.range ? `<div class="ftmap-navpair"><button class="ftmap-cpnav ftmap-strnav" data-i="0">➤ Start</button><button class="ftmap-cpnav ftmap-strnav" data-i="1">➤ End</button></div>`
        : w.pts.map((p, i) => `<button class="ftmap-cpnav ftmap-strnav" data-i="${i}">➤ Navigate here${w.pts.length > 1 ? ' (' + (Math.floor(p.sta / 100) + '+' + String(Math.round(p.sta % 100)).padStart(2, '0')) + ')' : ''}</button>`).join('')) : ''
    ].filter(Boolean);
    return `<div style="min-width:180px;max-width:230px;line-height:1.45;font-size:12.5px">${rows.join('<br>')}</div>`;
  }
  const diaSvg = col => `<svg viewBox="0 0 20 20" width="20" height="20"><path d="M10 1.5 L18.5 10 L10 18.5 L1.5 10 Z" fill="${col}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`;
  // a note shows when its list is on and at least one of its bid items is (notes with no quantities: the "no bid item" entry)
  // project-wide notes ("if soft subgrade is found …", 'S1' 10+00 to 'X' 90+00) are off unless turned on
  const WIDE = 'str/~wide';
  const strNoteOn = (lk, r, w) => (!w || !w.wide || isOn(WIDE)) && strNoteOn1(lk, r);
  const strNoteOn1 = (lk, r) => { const ks = Object.keys(r.q || {}); return isOn('str/' + enc(lk)) && (ks.length ? ks.some(k2 => isOn('str/' + enc(lk) + '/' + k2)) : isOn('str/' + enc(lk) + '/-')); };
  function drawStruct(st) {
    strLoad(false);
    const placed = strPlaced().placed;
    st.strPlaced = placed.length;
    if (!isOn('str') || !placed.length) { if (st.strKey !== 'off') { st.strGroup.clearLayers(); st.strKey = 'off'; } return; }
    const key = strCache.projId + '|' + strCache.at + '|' + st.alKey + '|' + schCache.at + '|' + hidKey();
    if (key === st.strKey) return; st.strKey = key;
    st.strGroup.clearLayers();
    for (const { L0, r, w } of placed) {
      const lk = strKey(L0); if (!strNoteOn(lk, r, w)) continue;
      const col = STR_COL[L0.kind] || STR_COL.other, svg = diaSvg(col), nm = strTag(r);
      const info = { title: nm, sub: L0.label.replace(/ Structure List$/, '') + (r.desc ? ' · ' + r.desc : ''), icon: svg, popup: () => strPopup(L0, r, w),
        onOpen: pe => pe.querySelectorAll('.ftmap-strnav').forEach(b => b.onclick = () => {
          const p = w.pts[+b.dataset.i] || w.pts[0]; st.m.closePopup();
          window.ftNavigateToStation(w.al.id, p.sta * w.k, (p.off || 0) * w.k, strTag(r));
        }) };
      if (w.line && w.line.length > 1) reg(st, L.polyline(w.line, { color: col, weight: 5, opacity: 0.7, lineCap: 'round' }), info).addTo(st.strGroup);
      for (const p of (w.range ? w.pts.slice(0, 1) : w.pts))
        reg(st, L.marker(ll(p.N, p.E), { zIndexOffset: 300, icon: L.divIcon({ className: 'ftmap-cp ftmap-str', iconSize: [20, 20], iconAnchor: [10, 10], html: svg }) })
          .bindTooltip(esc(strTag(r)), { permanent: true, direction: 'right', offset: [8, 0], className: 'ftmap-cplbl' }), info).addTo(st.strGroup);
    }
  }

  // ── Tap handling: one marker → its popup; several close together → a list to pick from ──
  const dotSvg = col => `<svg viewBox="0 0 18 18" width="16" height="16"><circle cx="9" cy="9" r="7" fill="${col}" stroke="#fff" stroke-width="2"/></svg>`;
  const HIT_PX = 22;
  // keep popups clear of the button columns on both sides
  const POP = { maxWidth: 240, autoPanPaddingTopLeft: L.point(48, 10), autoPanPaddingBottomRight: L.point(48, 24) };
  function reg(st, layer, info) {
    layer._ft = info;
    layer.on('click', e => { L.DomEvent.stopPropagation(e); tapAt(st, e, layer); });   // not on to the map (its click closes the list)
    return layer;
  }
  function hitDist(st, l, cp) {
    if (l.getLatLngs) {     // a line: distance to its nearest segment
      const pts = l.getLatLngs().flat(2).map(x => st.m.latLngToContainerPoint(x)); let d = Infinity;
      for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, L.LineUtil.pointToSegmentDistance(cp, pts[i], pts[i + 1]));
      return d + 6;          // markers win over the lines under them
    }
    return cp.distanceTo(st.m.latLngToContainerPoint(l.getLatLng()));
  }
  function tapAt(st, e, layer) {
    const cp = e.containerPoint || st.m.latLngToContainerPoint(e.latlng), at = e.latlng, hits = [];
    for (const g of [st.cpGroup, st.schGroup, st.strGroup, st.markGroup, st.photoGroup])
      g.eachLayer(l => { if (!l._ft) return; const d = hitDist(st, l, cp); if (d <= HIT_PX || l === layer) hits.push({ l, d: l === layer ? Math.min(d, 0) : d }); });
    hits.sort((a, b) => a.d - b.d);
    // one entry per thing (a structure-list range has a line and a marker with the same info)
    const seen = new Set(), list = hits.filter(h => !seen.has(h.l._ft) && seen.add(h.l._ft)).map(h => h.l);
    if (list.length <= 1) return openItem(st, layer, null, at);
    openPick(st, list, at);
  }
  function openItem(st, l, back, at) {
    const f = l._ft; closePick(st);
    if (f.act) { st.m.closePopup(); f.act(); return; }
    const where = l.getLatLng ? l.getLatLng() : at;
    const html = (back ? `<a href="#" class="ftmap-back">‹ ${back.length} items here</a>` : '') + f.popup();
    const pp = L.popup(POP).setLatLng(where).setContent(html).openOn(st.m), pe = pp.getElement();
    if (!pe) return;
    const bk = pe.querySelector('.ftmap-back'); if (bk) bk.onclick = ev => { ev.preventDefault(); st.m.closePopup(); openPick(st, back, at); };
    if (f.onOpen) f.onOpen(pe);
  }
  // The list is a panel over the map (above the buttons), so it fits on a phone-width map
  function closePick(st) { const pn = st.el.querySelector('.ftmap-pickpn'); if (pn) pn.remove(); }
  function openPick(st, list, at) {
    closePick(st); st.m.closePopup();
    const fp = st.el.querySelector('.ftmap-filt'); if (fp) fp.remove();
    const pn = L.DomUtil.create('div', 'ftmap-filt ftmap-pickpn', st.m.getContainer());
    L.DomEvent.disableClickPropagation(pn); L.DomEvent.disableScrollPropagation(pn);
    pn.innerHTML = `<div class="ftf-head"><b>${list.length} items here — pick one</b><button class="ftf-x" aria-label="Close">✕</button></div>
      <div class="ftf-body ftmap-pick">${list.map((l, i) =>
      `<button data-i="${i}"><span class="ic">${l._ft.icon || ''}</span><span class="tx"><b>${esc(l._ft.title)}</b><small>${esc(l._ft.sub || '')}</small></span><span class="ch">›</span></button>`).join('')}</div>`;
    pn.querySelector('.ftf-x').onclick = () => closePick(st);
    pn.querySelectorAll('.ftmap-pick button').forEach(b => b.onclick = () => openItem(st, list[+b.dataset.i], list, at));
    void at;
  }

  // ── Filter: what the map shows. G.mapHide lists the hidden ids; an id is shown when neither it nor any id above it is hidden.
  //    cp · cp/<status>   sch · sch/<schedule> · sch/<schedule>/<kind>   str · str/<list> · str/<list>/<bid item key | ->
  const FILT_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" style="vertical-align:-3px" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"><path d="M3 4.5h18l-7 8.2V19l-4 1.8v-8.1z"/></svg>';
  const enc = s => encodeURIComponent(String(s || ''));
  const schId = it => 'sch/' + enc(it.schedule || 'Schedule') + '/' + enc(it.kind);
  function hidList() {
    if (!Array.isArray(G.mapHide)) {     // first run: carry over the old on/off buttons
      G.mapHide = [];
      if (G.mapCP === false) G.mapHide.push('cp');
      if (G.mapSch === false) G.mapHide.push('sch');
    }
    return G.mapHide;
  }
  const hidKey = () => hidList().join(',') + (G.mapWide ? '|wide' : '');
  function isOn(id) {
    if (id === 'str/~wide') return G.mapWide === true && isOn('str');
    const h = hidList(); if (!h.length) return true;
    const segs = id.split('/');
    for (let i = 1; i <= segs.length; i++) if (h.includes(segs.slice(0, i).join('/'))) return false;
    return true;
  }
  // The tree, from what is loaded for the project (counts = things on the map)
  function filtTree(st) {
    const tree = [];
    const cpKids = Object.keys(CP_LABELS).map(k => ({ id: 'cp/' + k, label: CP_LABELS[k], icon: cpSvg(CP_COLORS[k]), n: cpCache.pts.filter(p => (CP_LABELS[p.status] ? p.status : 'uncategorized') === k).length })).filter(x => x.n);
    tree.push({ id: 'cp', label: 'Control points', icon: cpSvg(CP_COLORS.undisturbed), n: cpCache.pts.length, kids: cpKids });
    const sch = new Map();
    for (const it of schCache.items) {
      if (!schWhere(it)) continue;
      const sk = it.schedule || 'Schedule'; if (!sch.has(sk)) sch.set(sk, new Map());
      const m2 = sch.get(sk); m2.set(it.kind, (m2.get(it.kind) || 0) + 1);
    }
    for (const c of schCache.items) if (c.kind === 'conduit' && c.fromId && c.toId) { const sk = c.schedule || 'Schedule'; if (sch.has(sk)) { const m2 = sch.get(sk); m2.set('conduit', (m2.get('conduit') || 0) + 1); } }
    if (sch.size) tree.push({ id: 'sch', label: 'Schedule items', icon: dotSvg('#64748b'), n: [...sch.values()].reduce((s2, m2) => s2 + [...m2.values()].reduce((a, b) => a + b, 0), 0),
      kids: [...sch].map(([sk, m2]) => ({ id: 'sch/' + enc(sk), label: sk, n: [...m2.values()].reduce((a, b) => a + b, 0),
        kids: [...m2].map(([kd, n]) => ({ id: 'sch/' + enc(sk) + '/' + enc(kd), label: SCH_KIND[kd] || kd, n })) })) });
    const lists = [], SP = strPlaced(), notPlaced = SP.notPlaced;
    let nWide = 0;
    for (const L0 of strCache.lists) {
      const lk = strKey(L0), its = new Map(); let n = 0;
      for (const { r, w } of SP.placed.filter(x => x.L0 === L0)) {
        if (w.wide) { nWide++; continue; }
        n++;
        const ks = Object.keys(r.q || {}); (ks.length ? ks : ['-']).forEach(k2 => its.set(k2, (its.get(k2) || 0) + 1));
      }
      if (!n) continue;
      const items = new Map(L0.items.map(i => [i.key, i]));
      lists.push({ id: 'str/' + enc(lk), label: L0.label, icon: diaSvg(STR_COL[L0.kind] || STR_COL.other), n,
        kids: [...its].sort((a, b) => a[0].localeCompare(b[0])).map(([k2, c]) => { const it = items.get(k2) || {};
          return { id: 'str/' + enc(lk) + '/' + k2, label: k2 === '-' ? 'No bid item' : (it.no || k2) + (it.desc ? ' ' + it.desc : ''), n: c }; }) });
    }
    if (nWide) lists.push({ id: WIDE, label: 'Project-wide notes', icon: diaSvg('#9ca3af'), n: nWide });
    if (lists.length) tree.push({ id: 'str', label: 'Structure lists', icon: diaSvg(STR_COL.roadway), n: lists.reduce((s2, x) => s2 + x.n, 0), kids: lists, note: notPlaced ? `${notPlaced} note${notPlaced === 1 ? '' : 's'} with no station or alignment are not on the map` : '' });
    return tree;
  }
  // checkbox state: on (and every item under it on), some, off
  function nodeState(nd) {
    if (!isOn(nd.id)) return 'off';
    if (!nd.kids || !nd.kids.length) return 'on';
    const ks = nd.kids.map(nodeState);
    return ks.every(x => x === 'on') ? 'on' : ks.every(x => x === 'off') ? 'off' : 'some';
  }
  function setNode(tree, id, on) {
    const h = hidList(), all = []; (function walk(ns) { ns.forEach(n => { all.push(n); if (n.kids) walk(n.kids); }); })(tree);
    const nd = all.find(n => n.id === id); if (!nd) return;
    if (id === WIDE) { G.mapWide = on; if (!on) return; }
    else if (on && WIDE.startsWith(id + '/')) G.mapWide = true;   // turning on all structure lists shows these too
    const under = x => x === id || x.startsWith(id + '/');
    if (!on) { G.mapHide = h.filter(x => !under(x)).concat([id]); return; }
    // turning on: show it and everything under it; if something above it was off, show only this branch there
    let H = h.filter(x => !under(x));
    const segs = id.split('/');
    for (let i = 1; i < segs.length; i++) {
      const anc = segs.slice(0, i).join('/');
      if (!H.includes(anc)) continue;
      H = H.filter(x => x !== anc);
      const an = all.find(n => n.id === anc), next = segs.slice(0, i + 1).join('/');
      (an && an.kids || []).forEach(k => { if (k.id !== next && !H.includes(k.id)) H.push(k.id); });
    }
    G.mapHide = H;
  }
  function toggleFilter(st, b) {
    let pn = st.el.querySelector('.ftmap-filt:not(.ftmap-pickpn)');
    closePick(st);
    if (pn) { pn.remove(); return; }
    pn = L.DomUtil.create('div', 'ftmap-filt', st.m.getContainer());
    L.DomEvent.disableClickPropagation(pn); L.DomEvent.disableScrollPropagation(pn);
    st.filtOpen = new Set(st.filtOpen || []);
    Promise.all([cpLoad(false), schLoad(false), strLoad(false)]).then(() => renderFilter(st, pn));
    renderFilter(st, pn);
    void b;
  }
  function renderFilter(st, pn) {
    if (!pn.isConnected) return;
    const tree = filtTree(st), open = st.filtOpen;
    const row = (nd, lvl) => {
      const s2 = nodeState(nd), kids = nd.kids && nd.kids.length, op = open.has(nd.id);
      return `<div class="ftf-row" style="padding-left:${4 + lvl * 18}px">${kids ? `<button class="ftf-tw${op ? ' op' : ''}" data-tw="${esc(nd.id)}" aria-label="Show the kinds">›</button>` : '<span class="ftf-tw"></span>'}
        <label><input type="checkbox" data-id="${esc(nd.id)}"${s2 === 'off' ? '' : ' checked'}${s2 === 'some' ? ' data-some="1"' : ''}>${nd.icon ? `<span class="ic">${nd.icon}</span>` : ''}<span class="lb">${esc(nd.label)}</span><span class="n">${nd.n}</span></label></div>`
        + (kids && op ? nd.kids.map(k => row(k, lvl + 1)).join('') + (nd.note ? `<div class="ftf-note" style="padding-left:${26 + lvl * 18}px">${esc(nd.note)}</div>` : '') : '');
    };
    pn.innerHTML = `<div class="ftf-head"><b>Show on map</b><button class="ftf-x" aria-label="Close">✕</button></div>
      <div class="ftf-body">${tree.map(n => row(n, 0)).join('') || '<div class="ftf-note">Nothing to filter for this project yet.</div>'}</div>
      <div class="ftf-foot"><button data-all="1">Show all</button><button data-all="0">Hide all</button></div>`;
    pn.querySelectorAll('input[data-some]').forEach(c => { c.indeterminate = true; });
    const apply = () => { saveSettings(); st.filtBtn.classList.toggle('on', hidList().length > 0); maps.forEach(s => { s.cpKey = ''; s.schKey = ''; s.strKey = ''; drawCPs(s); drawSched(s); drawStruct(s); }); renderFilter(st, pn); };
    pn.querySelector('.ftf-x').onclick = () => pn.remove();
    pn.querySelectorAll('[data-tw]').forEach(b => b.onclick = () => { const id = b.dataset.tw; open.has(id) ? open.delete(id) : open.add(id); renderFilter(st, pn); });
    pn.querySelectorAll('input[data-id]').forEach(c => c.onchange = () => { setNode(tree, c.dataset.id, c.dataset.some ? true : c.checked); apply(); });
    pn.querySelectorAll('[data-all]').forEach(b => b.onclick = () => { G.mapHide = b.dataset.all === '1' ? [] : tree.map(n => n.id); G.mapWide = b.dataset.all === '1'; apply(); });
  }

  let lastRun = 0, pending = null;
  function update(el, opts = {}) {
    if (!el || typeof L === 'undefined') return;
    if (!el.offsetParent && !el.classList.contains('ftmap-full')) return; // hidden tab
    let st = maps.get(el);
    if (!st) { st = create(el); maps.set(el, st); }
    if (st.wasHidden) { st.m.invalidateSize(); st.wasHidden = false; }
    st.opts = opts;
    const k = alignKey(); if (k !== st.alKey) { st.alKey = k; drawAligns(st); if (typeof FTSheets !== 'undefined') FTSheets.refresh(); }
    if (NO_GPS) fitProject(st);
    highlight(st, opts.highlight || (current && current.al) || idleAlign());
    // throttle the rest (~6 Hz)
    const now = Date.now();
    if (now - lastRun < 160) { clearTimeout(pending); pending = setTimeout(() => update(el, st.opts), 170); return; }
    lastRun = now;
    drawMe(st); drawPerp(st); drawTarget(st, opts); drawMarks(st, opts); drawPhotos(st, opts); drawCPs(st); drawSched(st); drawStruct(st);
  }
  // Tabs hide maps; make them re-measure when shown again
  function hidden() { maps.forEach(st => { st.wasHidden = true; }); }
  // Zoom a map to the project's schedule items (and show them if the filter hid them). → { placed, total }
  async function fitSched(el) {
    await schLoad(true);
    if (Array.isArray(G.mapHide) && G.mapHide.some(id => id === 'sch' || id.startsWith('sch/'))) { G.mapHide = G.mapHide.filter(id => !(id === 'sch' || id.startsWith('sch/'))); saveSettings(); }
    const pts = [], list = schCache.items.filter(i => i.kind !== 'conduit');   // conduit runs are drawn between their ends
    for (const it of list) { const w = schWhere(it); if (w) pts.push(ll(w.N, w.E)); }
    const st = maps.get(el);
    if (st) {
      st.schKey = ''; drawSched(st); st.follow = false;
      if (pts.length) st.m.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 19 }); else { const b = alBounds(); if (b) st.m.fitBounds(b, { padding: [20, 20] }); }
    }
    return { placed: pts.length, total: list.length };
  }
  return { update, hidden, refreshTicks, fitSched, TICK_DEFAULTS, schedWhere: it => { return schWhere(it); }, schedReload: () => schLoad(true), mapOf: el => (maps.get(el) || {}).m, structParse: strParse, structWhere: (r, L) => strWhere(r, L) };
})();
