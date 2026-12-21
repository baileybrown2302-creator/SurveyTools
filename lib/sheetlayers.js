/* ══════════════════════════════════════════════════════════════
   Field Tools — plan sheets as map layers (window.FTSheets)
   Reads a plan set PDF and places each plan sheet on the Station / Offset map by matching the station labels
   printed along the alignment (105+00, 106+00 …) to the project's alignments. A plan view is a scaled,
   turned drawing of the ground, so 2 or more matched labels give the sheet's scale, turn and position.
   Sheets are grouped into layers by sheet type (Roadway, Drainage, SLI, …), each with show / hide and
   see-through. Pages with no station labels (details, typical sections, summaries) are left out; profile and
   cross-section sheets are skipped by their title. Where a sheet prints "MATCH LINE STA …", it is cut there.
   Storage (this device only): setting 'ftSheetLayers:<projectId>' = { projectId, updatedAt, file, look, types, sheets }
   and one picture per sheet in setting 'ftSheetImg:<sheetId>' (JPEG Blob).
   Needs lib/stationing.js (aligns, G, gridToLL, projectLL, esc) and Leaflet; pdf.js comes from lib/plansheets.js.
   ══════════════════════════════════════════════════════════════ */
'use strict';
const FTSheets = (() => {
  const TYPES = [
    { id: 'roadway', label: 'Roadway' },
    { id: 'drainage', label: 'Drainage' },
    { id: 'sli', label: 'SLI (signals, lighting, ITS)' },
    { id: 'siteprep', label: 'Site prep / removals' },
    { id: 'utility', label: 'Utilities' },
    { id: 'signing', label: 'Signing / striping' },
    { id: 'traffic', label: 'Traffic control' },
    { id: 'erosion', label: 'Erosion control' },
    { id: 'landscape', label: 'Landscape' },
    { id: 'other', label: 'Other plan sheets' },
  ];
  const TYPE_RX = [
    ['sli', /LIGHTING|LUMINAIRE|SIGNAL|INTELLIGENT\s*TRANSPORTATION|\bITS\b|\bSLI\b/],
    ['drainage', /DRAINAGE|STORM\s*DRAIN/],
    ['siteprep', /SITE\s*PREP|REMOVAL|DEMOLITION|CLEARING/],
    ['utility', /UTILIT|WATER\s*LINE|SEWER/],
    ['signing', /SIGNING|STRIPING|PAVEMENT\s*MARKING/],
    ['traffic', /TRAFFIC\s*CONTROL|DETOUR|STAGING|PHASING/],
    ['erosion', /EROSION|POLLUTION|STORM\s*WATER|\bBMP/],
    ['landscape', /LANDSCAP|IRRIGATION|AESTHETIC/],
    ['roadway', /ROADWAY|LAYOUT|GEOMETRIC|GRADING|PAVING|SURFACING|PLAN\s*(AND|&)\s*PROFILE/],
  ];
  const SKIP_RX = /CROSS[\s-]*SECTION|TYPICAL\s*SECTION|\bDETAILS?\b|SUMMARY|QUANTIT|INDEX\s*OF\s*SHEETS|TITLE\s*SHEET|GENERAL\s*NOTES/;
  const KEY = id => 'ftSheetLayers:' + id, IMG = id => 'ftSheetImg:' + id;
  const LOOKS = { auto: 'Auto', paper: 'Paper (white sheet)', dark: 'Dark lines (white see-through)', light: 'Light lines (for satellite)' };
  const isPhone = () => !(window.matchMedia && matchMedia('(min-width: 1024px) and (pointer: fine)').matches);
  const E = s => (typeof esc === 'function' ? esc(s) : String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'));

  // ═══════════════════════ Reading a page ═══════════════════════
  // Text items with their direction, in page points at scale 1 (y down): {str, x, y (centre), ux, uy (reading direction), w, h}
  async function pageText(pdfjs, page) {
    const vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent(), out = [];
    for (const it of tc.items) {
      const str = (it.str || '').replace(/\s+/g, ' ').trim(); if (!str) continue;
      const m = pdfjs.Util.transform(vp.transform, it.transform);
      const sx = Math.hypot(m[0], m[1]) || 1, h = Math.hypot(m[2], m[3]) || 8, ux = m[0] / sx, uy = m[1] / sx;
      const w = it.width ? it.width * sx / (Math.hypot(it.transform[0], it.transform[1]) || 1) : str.length * h * 0.55;
      // centre = baseline start + half the width along the text + ~0.35 h towards the top of the letters (up = (uy, -ux))
      out.push({ str, ox: m[4], oy: m[5], x: m[4] + ux * w / 2 + uy * h * 0.35, y: m[5] + uy * w / 2 - ux * h * 0.35, ux, uy, w, h });
    }
    return { items: out, W: vp.width, H: vp.height };
  }
  // "105+00", "STA 105+00.00", "1+000" (metres); a "105" item followed by a "+00" item is joined first
  const STA_RX = /(?:^|[^\d.+])(\d{1,4})\s?\+\s?(\d{2,3}(?:\.\d{1,3})?)(?![\d+])/;
  function staValue(str) {
    const m = String(str).match(STA_RX); if (!m) return null;
    const dec = m[2].split('.')[0].length;
    return { v: +m[1] * (dec === 3 ? 1000 : 100) + parseFloat(m[2]), metric: dec === 3 };
  }
  function stationLabels(items) {
    const out = [], used = new Set();
    items.forEach((it, i) => {
      if (!/^\+\s?\d{2,3}(\.\d+)?$/.test(it.str)) return;
      const left = items.find((o, j) => j !== i && /^\d{1,4}$/.test(o.str) && Math.abs(o.ux * it.ux + o.uy * it.uy) > 0.98
        && Math.hypot(o.ox + o.ux * o.w - it.ox, o.oy + o.uy * o.w - it.oy) < it.h * 0.8);
      if (!left) return;
      used.add(i); used.add(items.indexOf(left));
      const w = left.w + it.w, x = left.ox + left.ux * w / 2 + left.uy * left.h * 0.35, y = left.oy + left.uy * w / 2 - left.ux * left.h * 0.35;
      const s = staValue(left.str + it.str); if (s) out.push({ ...s, x, y, ux: left.ux, uy: left.uy, h: left.h, str: left.str + it.str });
    });
    items.forEach((it, i) => {
      // only a bare station ("105+00", "STA 105+00"): text such as "MATCH LINE STA 110+00" or "PC 104+52.31" is not on the line
      if (used.has(i) || !/^(STA\.?\s*)?\d{1,4}\s?\+\s?\d{2,3}(\.\d{1,3})?$/i.test(it.str)) return;
      const s = staValue(it.str); if (s) out.push({ ...s, x: it.x, y: it.y, ux: it.ux, uy: it.uy, h: it.h, str: it.str });
    });
    return out;
  }
  // Title-block text (bottom and right edges) → sheet type; profile / cross-section / detail sheets → null
  function titleText(items, W, H) { return items.filter(i => i.x > W * 0.55 && i.y > H * 0.8 || i.x > W * 0.86).map(i => i.str).join(' ').toUpperCase(); }
  function sheetType(title, sheetNo) {
    if (SKIP_RX.test(title) || (/PROFILE/.test(title) && !/PLAN/.test(title))) return null;
    for (const [id, rx] of TYPE_RX) if (rx.test(title)) return id;
    const s = String(sheetNo || '').toUpperCase();
    if (/^(ITS|LT|SL|EL|TS|SG|L|E|T)-?\d/.test(s)) return 'sli';
    if (/^D-?\d/.test(s)) return 'drainage';
    if (/^R-?\d/.test(s)) return 'roadway';
    return 'other';
  }
  function sheetNumber(items, W, H) {
    const corner = items.filter(i => i.x > W * 0.6 && (i.y > H * 0.82 || i.y < H * 0.16));
    const head = corner.find(i => /^SHEET(\s*NO\.?)?$/i.test(i.str));
    const cands = corner.filter(i => /^[A-Z]{0,4}-?\d{1,4}[A-Z]?$/i.test(i.str) && !/^\d{5,}$/.test(i.str));
    if (head) cands.sort((a, b) => Math.hypot(a.x - head.x, a.y - head.y) - Math.hypot(b.x - head.x, b.y - head.y));
    return cands.length && head ? cands[0].str.toUpperCase() : '';
  }
  // "MATCH LINE STA 110+00" → station values printed near a MATCH word
  function matchStations(items) {
    const out = [];
    for (const it of items) {
      if (!/MATCH/i.test(it.str)) continue;
      const near = items.filter(o => Math.hypot(o.x - it.x, o.y - it.y) < Math.max(it.w, it.h * 8));
      near.sort((a, b) => Math.hypot(a.x - it.x, a.y - it.y) - Math.hypot(b.x - it.x, b.y - it.y));
      for (const o of near) { const s = staValue(o.str); if (s) { if (!out.some(v => Math.abs(v - s.v) < 0.01)) out.push(s.v); break; } }
    }
    return out;
  }

  // ═══════════════════════ Placing a sheet ═══════════════════════
  // Similarity from page (x right, y down) to project E/N: E = a·x + b·y + tx, N = b·x − a·y + ty  (u = x, v = −y)
  function fitLSQ(P) {
    const n = P.length; let uc = 0, vc = 0, ec = 0, nc = 0;
    for (const p of P) { uc += p.x; vc -= p.y; ec += p.E; nc += p.N; }
    uc /= n; vc /= n; ec /= n; nc /= n;
    let S = 0, A = 0, B = 0;
    for (const p of P) { const du = p.x - uc, dv = -p.y - vc, de = p.E - ec, dn = p.N - nc; S += du * du + dv * dv; A += du * de + dv * dn; B += du * dn - dv * de; }
    if (S < 1e-9) return null;
    const a = A / S, b = B / S;
    return { a, b, tx: ec - a * uc + b * vc, ty: nc - b * uc - a * vc };
  }
  const apply = (T, x, y) => ({ E: T.a * x + T.b * y + T.tx, N: T.b * x - T.a * y + T.ty });
  const inverse = (T, Ev, Nv) => { const s2 = T.a * T.a + T.b * T.b, de = Ev - T.tx, dn = Nv - T.ty; return { x: (T.a * de + T.b * dn) / s2, y: (T.b * de - T.a * dn) / s2 }; };
  const scaleOf = T => Math.hypot(T.a, T.b);
  // Labels → best fit on one of the alignments: { al, T, inliers, rms, scale } or null
  function placeLabels(labels, als, units) {
    const ftPer = units === 'm' ? 1 / 0.3048 : 1;
    let best = null;
    for (const al of als) {
      if (!al.poly) continue;
      const pts = [];
      for (const l of labels) {
        if (l.metric !== (units === 'm')) continue;
        const r = FTAlign.resolveSta(al, l.v);
        if (r.status === 'outside' || r.status === 'gap') continue;
        const g = FTAlign.pointAt(al.poly, r.internal, 0);
        pts.push({ x: l.x, y: l.y, E: g.x, N: g.y, sta: l.v, l });
      }
      if (pts.length < 2) continue;
      const tolPt = 14;
      const score = T => {
        const s = scaleOf(T) * ftPer; if (!(s > 0.04 && s < 40)) return null;
        const tol = tolPt * scaleOf(T), inl = [];
        let ss = 0;
        for (const p of pts) { const q = apply(T, p.x, p.y), d = Math.hypot(q.E - p.E, q.N - p.N); if (d < tol) { inl.push(p); ss += d * d; } }
        const sta = new Set(inl.map(p => Math.round(p.sta * 10)));
        return sta.size >= 2 ? { inl, rms: Math.sqrt(ss / inl.length), nSta: sta.size } : null;
      };
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const p = pts[i], q = pts[j]; if (Math.abs(p.sta - q.sta) < 1e-6) continue;
        const pg = Math.hypot(p.x - q.x, p.y - q.y), gd = Math.hypot(p.E - q.E, p.N - q.N); if (pg < 5 || gd < 1e-3) continue;
        let T = fitLSQ([p, q]); if (!T) continue;
        let sc = score(T); if (!sc) continue;
        for (let k = 0; k < 2 && sc && sc.inl.length > 2; k++) { const T2 = fitLSQ(sc.inl), sc2 = T2 && score(T2); if (sc2 && sc2.inl.length >= sc.inl.length) { T = T2; sc = sc2; } else break; }
        const better = !best || sc.nSta > best.nSta || (sc.nSta === best.nSta && sc.rms < best.rms);
        if (better) best = { al, T, inliers: sc.inl, rms: sc.rms, nSta: sc.nSta, scale: scaleOf(T) };
      }
    }
    if (!best) return null;
    // two label stations on a straight line fit anything: ask for 3, unless the 2 are far apart on the page
    const spread = Math.max(...best.inliers.map(p => Math.hypot(p.x - best.inliers[0].x, p.y - best.inliers[0].y)));
    if (best.nSta < 3 && spread < 200) return null;
    return best;
  }
  // Clip polygon (page points) cut at the match-line stations: keep the side the sheet's own labels are on
  function clipFor(fit, W, H) {
    let poly = [[0, 0], [W, 0], [W, H], [0, H]];
    const al = aligns.find(a => a.id === fit.alignId); if (!al || !al.poly) return poly;
    const labs = fit.labelSta || [], mid = labs.length ? labs.slice().sort((a, b) => a - b)[labs.length >> 1] : null;
    for (const ms of fit.matchSta || []) {
      if (mid == null || Math.abs(ms - mid) < 1) continue;
      const r = FTAlign.resolveSta(al, ms); if (r.status === 'outside' || r.status === 'gap') continue;
      const p = FTAlign.pointAt(al.poly, r.internal, 0), p1 = FTAlign.pointAt(al.poly, r.internal + 1, 0), p0 = FTAlign.pointAt(al.poly, r.internal - 1, 0);
      let tx = p1.x - p0.x, ty = p1.y - p0.y; const n = Math.hypot(tx, ty) || 1; tx /= n; ty /= n;
      const sgn = mid > ms ? 1 : -1;
      const f = ([x, y]) => { const g = apply(fit.T, x, y); return ((g.E - p.x) * tx + (g.N - p.y) * ty) * sgn; };
      const out = [];
      for (let i = 0; i < poly.length; i++) {
        const A = poly[i], B = poly[(i + 1) % poly.length], fa = f(A), fb = f(B);
        if (fa >= 0) out.push(A);
        if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])]); }
      }
      if (out.length >= 3) poly = out;
    }
    return poly.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  }

  // ═══════════════════════ Reading a plan set ═══════════════════════
  async function pdfjsLib() {
    if (!window.FTPlans) await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'lib/plansheets.js'; s.onload = ok; s.onerror = () => bad(new Error('Could not load the PDF reader')); document.head.appendChild(s); });
    return FTPlans.loadPdfJs();
  }
  async function openPdf(data) { const pdfjs = await pdfjsLib(); return pdfjs.getDocument({ data }).promise; }
  // Look at every page → [{ page, sheetNo, type, placed, why, fit:{alignId, alignName, T, n, rms, scale, labelSta, matchSta}, W, H }]
  async function scanPdf(pdf, opts = {}) {
    const pdfjs = await pdfjsLib(), units = opts.units || PS().units, als = aligns.filter(a => a.poly), out = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      if (opts.cancel && opts.cancel()) break;
      if (opts.onStatus) opts.onStatus(`Reading page ${p} of ${pdf.numPages}\u2026 ${out.filter(r => r.placed).length} placed`);
      const page = await pdf.getPage(p), tx = await pageText(pdfjs, page);
      try { page.cleanup(); } catch (e) {}
      const r = { page: p, W: tx.W, H: tx.H, sheetNo: sheetNumber(tx.items, tx.W, tx.H), placed: false };
      if (tx.items.length < 20) { r.why = 'no text (scanned page)'; out.push(r); continue; }
      const title = titleText(tx.items, tx.W, tx.H);
      r.type = sheetType(title, r.sheetNo);
      r.title = (title.match(/(ROADWAY|DRAINAGE|LIGHTING|SIGNAL|SIGNING|STRIPING|UTILITY|SITE PREP\w*|REMOVAL|EROSION|TRAFFIC CONTROL|LANDSCAPE|ITS)[A-Z &/]{0,40}PLANS?/) || [''])[0].trim();
      if (!r.type) { r.why = 'profile / section / detail sheet'; out.push(r); continue; }
      const labels = stationLabels(tx.items);
      if (labels.length < 2) { r.why = 'no station labels'; out.push(r); continue; }
      const b = placeLabels(labels, als, units);
      if (!b) { r.why = 'station labels did not match an alignment'; out.push(r); continue; }
      r.placed = true;
      r.fit = { alignId: b.al.id, alignName: b.al.name, T: b.T, n: b.inliers.length, rms: Math.round(b.rms * 100) / 100, scale: b.scale,
        labelSta: b.inliers.map(q => q.sta), matchSta: matchStations(tx.items) };
      out.push(r);
    }
    return out;
  }
  // Draw a page to a JPEG Blob, long side ≈ px pixels
  async function renderPage(pdf, p, px) {
    const page = await pdf.getPage(p), v = page.getViewport({ scale: 1 }), s = Math.min(px / Math.max(v.width, v.height), Math.sqrt(16e6 / (v.width * v.height)));
    const vp = page.getViewport({ scale: s }), c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    try { page.cleanup(); } catch (e) {}
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
    const r = { blob, w: c.width, h: c.height }; c.width = c.height = 0;
    return r;
  }

  // ═══════════════════════ Storage ═══════════════════════
  let rec = null, recFor = null;
  const blank = id => ({ projectId: id, updatedAt: 0, look: 'auto', types: {}, sheets: [] });
  async function load(projId, force) {
    if (!force && rec && recFor === projId) return rec;
    recFor = projId; rec = projId ? Object.assign(blank(projId), await ftGetSetting(KEY(projId), null)) : blank('');
    return rec;
  }
  async function save() { if (!recFor) return; rec.updatedAt = Date.now(); await ftSetSetting(KEY(recFor), rec); }
  async function addSheets(pdf, found, opts = {}) {
    const r = await load(opts.projId || G.projId), px = opts.px || (isPhone() ? 3000 : 4500);
    let n = 0;
    for (const f of found) {
      if (opts.cancel && opts.cancel()) break;
      if (opts.onStatus) opts.onStatus(`Saving sheet ${n + 1} of ${found.length} (page ${f.page})\u2026`);
      const img = await renderPage(pdf, f.page, px), id = 'sh' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await ftSetSetting(IMG(id), img.blob);
      // a sheet already here for the same page of the same file is replaced
      const old = r.sheets.find(s => s.file === opts.file && s.page === f.page);
      if (old) { r.sheets.splice(r.sheets.indexOf(old), 1); await ftSetSetting(IMG(old.id), null); }
      r.sheets.push({ id, file: opts.file || '', page: f.page, sheetNo: f.sheetNo || '', title: f.title || '', type: f.type || 'other', on: true,
        W: f.W, H: f.H, imgW: img.w, imgH: img.h, fit: f.fit, clip: clipFor(f.fit, f.W, f.H), adj: { dE: 0, dN: 0, rot: 0 } });
      n++;
      await save();
    }
    r.file = opts.file || r.file;
    await save(); redrawAll();
    return n;
  }
  async function removeSheet(id) { const r = rec; if (!r) return; r.sheets = r.sheets.filter(s => s.id !== id); await ftSetSetting(IMG(id), null); urls.delete(id); await save(); redrawAll(); }
  const urls = new Map();   // sheet id → object URL of its picture (only sheets in view)

  // ═══════════════════════ On the map ═══════════════════════
  // page point → project E/N with the sheet's hand adjustment (turn about the sheet centre, then shift)
  function toGround(sh, x, y) {
    const g = apply(sh.fit.T, x, y), a = sh.adj || {}, c = apply(sh.fit.T, sh.W / 2, sh.H / 2), r = (+a.rot || 0) * Math.PI / 180;
    const dx = g.E - c.E, dy = g.N - c.N, cs = Math.cos(r), sn = Math.sin(r);
    return { E: c.E + dx * cs - dy * sn + (+a.dE || 0), N: c.N + dx * sn + dy * cs + (+a.dN || 0) };
  }
  const llOf = (sh, x, y) => { const g = toGround(sh, x, y), r = gridToLL(g.N, g.E); return L.latLng(r.lat, r.lon); };
  const typeOn = t => (rec.types[t] || {}).on !== false;
  const typeOp = t => { const v = (rec.types[t] || {}).op; return v == null ? 0.85 : +v; };
  const lookNow = m => { const l = rec.look || 'auto'; if (l !== 'auto') return l; return /Satellite/.test(G.mapLayer || 'Satellite + roads') ? 'light' : 'dark'; };

  const SheetLayer = L.Layer.extend({
    initialize(sh) { this.sh = sh; },
    onAdd(m) {
      const sh = this.sh, img = this.img = L.DomUtil.create('img', 'ftsheet-img leaflet-zoom-animated');
      img.width = sh.imgW; img.height = sh.imgH; img.alt = ''; img.draggable = false;
      img.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none;max-width:none;';
      const sx = sh.imgW / sh.W, sy = sh.imgH / sh.H;
      if (sh.clip && sh.clip.length >= 3) img.style.clipPath = 'polygon(' + sh.clip.map(([x, y]) => `${(x * sx).toFixed(1)}px ${(y * sy).toFixed(1)}px`).join(',') + ')';
      img.style.opacity = typeOp(sh.type);
      m.getPane('ftsheets').appendChild(img);
      this.corners = [llOf(sh, 0, 0), llOf(sh, sh.W, 0), llOf(sh, 0, sh.H)];
      this._reset(); this.want();
    },
    onRemove() { if (this.img) this.img.remove(); this.img = null; },
    getEvents() { return { zoom: this._reset, viewreset: this._reset, zoomanim: this._anim, moveend: this.want }; },
    _place(f) {
      const [p0, p1, p2] = this.corners.map(f), sh = this.sh;
      this.img.style.transform = `matrix(${(p1.x - p0.x) / sh.imgW},${(p1.y - p0.y) / sh.imgW},${(p2.x - p0.x) / sh.imgH},${(p2.y - p0.y) / sh.imgH},${p0.x},${p0.y})`;
    },
    _reset() { if (this.img) this._place(ll => this._map.latLngToLayerPoint(ll)); },
    _anim(e) { if (this.img) this._place(ll => this._map._latLngToNewLayerPoint(ll, e.zoom, e.center)); },
    // load the picture only while the sheet is on screen and big enough to read; drop it when far away
    async want() {
      const m = this._map; if (!m || !this.img) return;
      const sh = this.sh, b = L.latLngBounds(this.corners.concat([llOf(sh, sh.W, sh.H)])), view = m.getBounds();
      const px = m.latLngToContainerPoint(this.corners[0]).distanceTo(m.latLngToContainerPoint(this.corners[1]));
      const need = view.pad(0.5).intersects(b) && px > 120;
      if (need && !this.img.src) {
        let u = urls.get(sh.id);
        if (!u) { const blob = await ftGetSetting(IMG(sh.id), null); if (!blob || !this.img) return; u = URL.createObjectURL(blob); urls.set(sh.id, u); }
        this.img.src = u;
      } else if (!need && this.img.src && !view.pad(2).intersects(b)) {
        this.img.removeAttribute('src'); const u = urls.get(sh.id); if (u) { URL.revokeObjectURL(u); urls.delete(sh.id); }
      }
    },
  });

  const maps = new Map();   // Leaflet map → { m, el, group, outlines, layers: Map(sheetId → layer), panel }
  function attach(m, el) {
    if (maps.has(m)) return;
    const pane = m.createPane('ftsheets'); pane.style.zIndex = 250; pane.style.pointerEvents = 'none';
    const st = { m, el, group: L.layerGroup().addTo(m), outlines: L.layerGroup().addTo(m), layers: new Map() };
    maps.set(m, st);
    const C = L.Control.extend({ onAdd() {
      const wrap = L.DomUtil.create('div', 'leaflet-bar'), b = L.DomUtil.create('a', 'ftmap-btn', wrap);
      b.href = '#'; b.title = 'Plan sheets on the map'; b.innerHTML = SHEET_ICON;
      L.DomEvent.on(b, 'click', e => { L.DomEvent.stop(e); togglePanel(st); }); L.DomEvent.disableClickPropagation(wrap);
      st.btn = wrap; return wrap; } });
    new C({ position: 'topright' }).addTo(m);
    m.on('baselayerchange', () => applyLook(st));
    load(G.projId).then(() => redraw(st));
  }
  const SHEET_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" style="vertical-align:-3px" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M12 3 2 8l10 5 10-5z"/><path d="m2 13 10 5 10-5"/><path d="m2 18 10 5 10-5" opacity=".5"/></svg>';
  function applyLook(st) {
    const pane = st.m.getPane('ftsheets'), l = rec ? lookNow(st.m) : 'paper';
    pane.style.mixBlendMode = l === 'paper' ? '' : l === 'light' ? 'screen' : 'multiply';
    pane.style.filter = l === 'light' ? 'invert(1)' : '';
  }
  async function redraw(st) {
    const r = await load(G.projId);
    st.group.clearLayers(); st.outlines.clearLayers(); st.layers.clear();
    applyLook(st);
    if (st.btn) st.btn.classList.toggle('on', r.sheets.some(s => s.on !== false && typeOn(s.type)));
    for (const sh of r.sheets) {
      if (sh.on === false || !typeOn(sh.type) || !sh.fit) continue;
      const ly = new SheetLayer(sh); ly.addTo(st.group); st.layers.set(sh.id, ly);
      if (st.adjust === sh.id) L.polygon((sh.clip || []).map(([x, y]) => llOf(sh, x, y)), { color: '#f59e0b', weight: 2, fill: false, dashArray: '6 4', interactive: false }).addTo(st.outlines);
    }
    if (st.panel) renderPanel(st);
  }
  function redrawAll() { maps.forEach(st => redraw(st)); }
  // alignments / coordinate settings changed (or another project picked)
  async function refresh() { await load(G.projId); redrawAll(); }

  // ═══════════════════════ Panel ═══════════════════════
  function togglePanel(st) {
    if (st.panel) { st.panel.remove(); st.panel = null; return; }
    const pn = st.panel = L.DomUtil.create('div', 'ftsheet-pn', st.el);
    L.DomEvent.disableClickPropagation(pn); L.DomEvent.disableScrollPropagation(pn);
    renderPanel(st);
  }
  function renderPanel(st) {
    const pn = st.panel; if (!pn) return;
    const r = rec, by = {};
    for (const s of r.sheets) (by[s.type] = by[s.type] || []).push(s);
    const types = TYPES.filter(t => by[t.id]);
    const lk = r.look || 'auto';
    pn.innerHTML = `<div class="ftf-head"><b>Plan sheets</b><button class="ftf-x" data-x title="Close">\u2715</button></div>
      <div class="ftf-body ftsheet-body">
        ${r.sheets.length ? '' : `<div class="ftsheet-note">Lay the plan sheets over the map. Pick the plan set PDF: every plan sheet with station labels along an alignment of this project is placed on that alignment. Details, typical sections and profiles are left out.</div>`}
        ${types.map(t => `<div class="ftsheet-type"><label><input type="checkbox" data-type="${t.id}" ${typeOn(t.id) ? 'checked' : ''}> ${E(t.label)} <span class="ftsheet-n">${by[t.id].length}</span></label>
          <input type="range" min="0.15" max="1" step="0.05" value="${typeOp(t.id)}" data-op="${t.id}" title="See-through" aria-label="${E(t.label)} see-through"></div>`).join('')}
        ${r.sheets.length ? `<label class="ftsheet-look">Look <select data-look>${Object.entries(LOOKS).map(([k, v]) => `<option value="${k}" ${k === lk ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <details class="ftsheet-list" ${st.listOpen ? 'open' : ''}><summary>Sheets (${r.sheets.length})</summary>
          ${r.sheets.slice().sort((a, b) => a.page - b.page).map(s => `<div class="ftsheet-row${st.adjust === s.id ? ' cur' : ''}">
            <label><input type="checkbox" data-sh="${s.id}" ${s.on !== false ? 'checked' : ''}> <span>${s.sheetNo ? 'Sheet ' + E(s.sheetNo) : 'Page ' + s.page}<small> p.${s.page} \u00b7 ${E((s.fit && s.fit.alignName) || '')}</small></span></label>
            <select data-ty="${s.id}" aria-label="Sheet type">${TYPES.map(t => `<option value="${t.id}" ${t.id === s.type ? 'selected' : ''}>${E(t.label)}</option>`).join('')}</select>
            <span class="ftsheet-acts"><button data-zoom="${s.id}">Zoom</button><button data-adj="${s.id}">${st.adjust === s.id ? 'Done' : 'Adjust'}</button><button data-del="${s.id}" title="Remove this sheet">\u2715</button></span></div>`).join('')}
          </details>` : ''}
        <div class="ftsheet-status" data-status>${E(st.status || '')}</div>
        ${st.found ? foundHtml(st) : `<label class="ftsheet-add">${r.sheets.length ? 'Add sheets from a plan PDF' : 'Pick the plan set PDF'}<input type="file" accept="application/pdf,.pdf" data-file hidden></label>`}
        ${r.sheets.length && !st.found ? '<button class="ftsheet-clear" data-clear>Remove all sheets</button>' : ''}
      </div>`;
    pn.querySelector('[data-x]').onclick = () => { pn.remove(); st.panel = null; };
    pn.querySelectorAll('[data-type]').forEach(i => i.onchange = () => { (r.types[i.dataset.type] = r.types[i.dataset.type] || {}).on = i.checked; save(); redrawAll(); });
    pn.querySelectorAll('[data-op]').forEach(i => i.oninput = () => {
      (r.types[i.dataset.op] = r.types[i.dataset.op] || {}).op = +i.value;
      maps.forEach(s2 => s2.layers.forEach(l => { if (l.sh.type === i.dataset.op && l.img) l.img.style.opacity = i.value; }));
      clearTimeout(st.opT); st.opT = setTimeout(save, 400);
    });
    const lsel = pn.querySelector('[data-look]'); if (lsel) lsel.onchange = () => { r.look = lsel.value; save(); maps.forEach(applyLook); };
    const det = pn.querySelector('details'); if (det) det.ontoggle = () => { st.listOpen = det.open; };
    pn.querySelectorAll('[data-sh]').forEach(i => i.onchange = () => { const s = r.sheets.find(x => x.id === i.dataset.sh); s.on = i.checked; save(); redrawAll(); });
    pn.querySelectorAll('[data-ty]').forEach(i => i.onchange = () => { const s = r.sheets.find(x => x.id === i.dataset.ty); s.type = i.value; save(); redrawAll(); });
    pn.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => zoomTo(st, b.dataset.zoom));
    pn.querySelectorAll('[data-adj]').forEach(b => b.onclick = () => setAdjust(st, st.adjust === b.dataset.adj ? null : b.dataset.adj));
    pn.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (st.adjust === b.dataset.del) setAdjust(st, null); removeSheet(b.dataset.del); });
    const clr = pn.querySelector('[data-clear]');
    if (clr) clr.onclick = async () => {
      if (clr.dataset.sure !== '1') { clr.dataset.sure = '1'; clr.textContent = 'Tap again to remove all ' + r.sheets.length + ' sheets'; return; }
      setAdjust(st, null);
      for (const s of r.sheets) await ftSetSetting(IMG(s.id), null);
      r.sheets = []; urls.clear(); await save(); redrawAll();
    };
    const fi = pn.querySelector('[data-file]'); if (fi) fi.onchange = () => { if (fi.files[0]) importFile(st, fi.files[0]); };
    bindFound(st);
  }
  function setStatus(st, t) { st.status = t; const s = st.panel && st.panel.querySelector('[data-status]'); if (s) s.textContent = t; }
  function zoomTo(st, id) {
    const sh = rec.sheets.find(s => s.id === id); if (!sh) return;
    if (sh.on === false || !typeOn(sh.type)) { sh.on = true; (rec.types[sh.type] = rec.types[sh.type] || {}).on = true; save(); redrawAll(); }
    st.m.fitBounds(L.latLngBounds((sh.clip || [[0, 0], [sh.W, sh.H]]).map(([x, y]) => llOf(sh, x, y))), { padding: [10, 10] });
  }

  // ── Import: pick PDF → read every page → list of placed sheets → save the ticked ones ──
  async function importFile(st, file) {
    if (!G.projId) { setStatus(st, 'Pick a project first.'); return; }
    if (!aligns.some(a => a.poly)) { setStatus(st, 'This project has no alignment yet. Import the alignment first, then the plan sheets.'); return; }
    st.cancel = false; st.found = null;
    try {
      setStatus(st, 'Opening ' + file.name + '\u2026');
      const pdf = await openPdf(new Uint8Array(await file.arrayBuffer()));
      st.pdf = pdf; st.file = file.name;
      const list = await scanPdf(pdf, { onStatus: t => setStatus(st, t), cancel: () => st.cancel });
      st.found = list;
      const placed = list.filter(r => r.placed).length, scanned = list.filter(r => /scanned/.test(r.why || '')).length;
      setStatus(st, placed ? `${placed} plan sheet${placed === 1 ? '' : 's'} placed on an alignment, out of ${list.length} pages.` + (scanned ? ` ${scanned} scanned page${scanned === 1 ? '' : 's'} could not be read yet.` : '')
        : `No plan sheets could be placed: none of the ${list.length} pages has station labels that match this project's alignments.` + (scanned ? ' This looks like a scanned set: reading those is not ready yet.' : ''));
    } catch (e) { setStatus(st, 'Could not read the PDF: ' + (e.message || e)); st.found = null; }
    renderPanel(st);
  }
  function foundHtml(st) {
    const ok = st.found.filter(r => r.placed), no = st.found.filter(r => !r.placed), tl = id => (TYPES.find(t => t.id === id) || TYPES[TYPES.length - 1]).label;
    return `<div class="ftsheet-found">${ok.map(r => `<label class="ftsheet-row"><input type="checkbox" data-pick="${r.page}" checked> <span>${r.sheetNo ? 'Sheet ' + E(r.sheetNo) : 'Page ' + r.page}<small> p.${r.page} \u00b7 ${E(tl(r.type))} \u00b7 ${E(r.fit.alignName)} \u00b7 ${r.fit.n} labels</small></span></label>`).join('')}
      ${no.length ? `<details><summary>Not placed (${no.length})</summary>${no.map(r => `<div class="ftsheet-skip">p.${r.page}${r.sheetNo ? ' \u00b7 ' + E(r.sheetNo) : ''}: ${E(r.why)}</div>`).join('')}</details>` : ''}
      <div class="ftsheet-btns">${ok.length ? `<button class="ftsheet-go" data-go>Add ${ok.length} sheet${ok.length === 1 ? '' : 's'} to the map</button>` : ''}<button data-cancel>Cancel</button></div></div>`;
  }
  function bindFound(st) {
    const pn = st.panel; if (!pn || !st.found) return;
    const go = pn.querySelector('[data-go]'), picks = () => [...pn.querySelectorAll('[data-pick]:checked')].map(i => +i.dataset.pick);
    pn.querySelectorAll('[data-pick]').forEach(i => i.onchange = () => { const n = picks().length; if (go) { go.textContent = `Add ${n} sheet${n === 1 ? '' : 's'} to the map`; go.disabled = !n; } });
    pn.querySelector('[data-cancel]').onclick = () => { st.cancel = true; st.found = null; st.pdf = null; setStatus(st, ''); renderPanel(st); };
    if (go) go.onclick = async () => {
      const want = new Set(picks()), list = st.found.filter(r => r.placed && want.has(r.page));
      go.disabled = true;
      try {
        const n = await addSheets(st.pdf, list, { file: st.file, onStatus: t => setStatus(st, t), cancel: () => st.cancel });
        st.found = null; st.pdf = null;
        setStatus(st, `${n} sheet${n === 1 ? '' : 's'} added. Use Adjust on a sheet if it sits a little off the alignment.`);
        renderPanel(st);
        if (n) { const all = L.latLngBounds([]); rec.sheets.forEach(s => (s.clip || []).forEach(([x, y]) => all.extend(llOf(s, x, y)))); if (all.isValid()) st.m.fitBounds(all, { padding: [10, 10] }); }
      } catch (e) { setStatus(st, 'Could not save the sheets: ' + (e.message || e)); go.disabled = false; }
    };
  }

  // ── Adjust: drag the sheet, or step it 1 ft / turn it 0.1° ──
  function setAdjust(st, id) {
    st.adjust = id;
    let bar = st.el.querySelector('.ftsheet-adj'); if (bar) bar.remove();
    st.m.dragging[id ? 'disable' : 'enable']();
    st.el.classList.toggle('ftsheet-adjusting', !!id);
    if (st.drag) { st.m.getContainer().removeEventListener('pointerdown', st.drag); st.drag = null; }
    redraw(st);
    if (!id) return;
    const sh = rec.sheets.find(s => s.id === id), u = PS().units === 'm' ? 'm' : 'ft', step = u === 'm' ? 0.25 : 1;
    bar = L.DomUtil.create('div', 'ftsheet-adj', st.el);
    L.DomEvent.disableClickPropagation(bar);
    const info = () => { const a = sh.adj; return `Drag to move \u00b7 E ${a.dE.toFixed(1)} N ${a.dN.toFixed(1)} ${u} \u00b7 ${a.rot.toFixed(2)}\u00b0`; };
    bar.innerHTML = `<div class="ftsheet-adj-t"><b>${sh.sheetNo ? 'Sheet ' + E(sh.sheetNo) : 'Page ' + sh.page}</b> <span data-i>${info()}</span></div>
      <div class="ftsheet-adj-b"><button data-m="-1,0">\u2190</button><button data-m="0,1">\u2191</button><button data-m="0,-1">\u2193</button><button data-m="1,0">\u2192</button>
      <button data-r="0.1" title="Turn left">\u27f2</button><button data-r="-0.1" title="Turn right">\u27f3</button><button data-reset>Reset</button><button data-done>Done</button></div>`;
    const moved = () => { bar.querySelector('[data-i]').textContent = info(); const ly = st.layers.get(id); if (ly) { ly.corners = [llOf(sh, 0, 0), llOf(sh, sh.W, 0), llOf(sh, 0, sh.H)]; ly._reset(); }
      st.outlines.clearLayers(); L.polygon((sh.clip || []).map(([x, y]) => llOf(sh, x, y)), { color: '#f59e0b', weight: 2, fill: false, dashArray: '6 4', interactive: false }).addTo(st.outlines);
      clearTimeout(st.adjT); st.adjT = setTimeout(save, 300); };
    bar.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { const [x, y] = b.dataset.m.split(',').map(Number); sh.adj.dE += x * step; sh.adj.dN += y * step; moved(); });
    bar.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { sh.adj.rot += +b.dataset.r; moved(); });
    bar.querySelector('[data-reset]').onclick = () => { sh.adj = { dE: 0, dN: 0, rot: 0 }; moved(); };
    bar.querySelector('[data-done]').onclick = () => { save(); setAdjust(st, null); };
    // drag anywhere on the map: the sheet follows the finger (in project E/N)
    st.drag = e => {
      if (e.target.closest('.leaflet-control, .ftsheet-adj, .ftmap-filt, .ftsheet-pn') || (e.pointerType === 'touch' && !e.isPrimary)) return;
      const c = st.m.getContainer(), p0 = st.m.mouseEventToLatLng(e), g0 = projectLL(p0.lat, p0.lng), a0 = { ...sh.adj };
      const mv = ev => { const p = st.m.mouseEventToLatLng(ev), g = projectLL(p.lat, p.lng); sh.adj.dE = a0.dE + g.E - g0.E; sh.adj.dN = a0.dN + g.N - g0.N; moved(); };
      const up = () => { c.removeEventListener('pointermove', mv); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); };
      c.addEventListener('pointermove', mv); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    };
    st.m.getContainer().addEventListener('pointerdown', st.drag);
  }

  return { attach, refresh, TYPES, pageText, stationLabels, staValue, sheetType, matchStations, placeLabels, fitLSQ, apply, inverse, scanPdf, openPdf, addSheets, load, toGround, clipFor, removeSheet,
    state: () => rec, mapState: m => maps.get(m) };
})();
