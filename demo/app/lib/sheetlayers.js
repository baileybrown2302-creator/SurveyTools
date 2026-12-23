/* ══════════════════════════════════════════════════════════════
   Field Tools — plan sheets as map layers (window.FTSheets)
   Reads a plan set PDF and places each plan sheet on the Station / Offset map by matching the station labels
   printed along the alignment (105+00, 106+00 …) to the project's alignments. A plan view is a scaled,
   turned drawing of the ground, so 2 or more matched labels give the sheet's scale, turn and position.
   Sheets are grouped into layers by sheet type (Roadway, Drainage, SLI, …), each with show / hide and
   see-through. Pages with no station labels (details, typical sections, summaries) are left out; profile and
   cross-section sheets are skipped by their title. Where a sheet prints "MATCH LINE STA …", it is cut there.
   Storage: setting 'ftSheetLayers:<projectId>' = { projectId, updatedAt, file, look, types, sheets, gone: {<removed sheet id>: ms} }
   and one picture per sheet in setting 'ftSheetImg:<sheetId>' (JPEG or PNG Blob, never changed once saved).
   sheet.at (ms) = when its place or type last changed. db.js sends the sheets to other devices and merges them by it.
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
    ['signing', /\bSIGN(S|ING)?\b|STRIPING|PAVEMENT\s*MARKING/],
    ['siteprep', /SITE\s*PREP|REMOVAL|DEMOLITION|CLEARING/],
    ['utility', /UTILIT|WATER\s*LINE|SEWER/],
    ['traffic', /TRAFFIC\s*CONTROL|DETOUR|STAGING|PHASING/],
    ['erosion', /EROSION|POLLUTION|STORM\s*WATER|\bBMP/],
    ['landscape', /LANDSCAP|IRRIGATION|AESTHETIC|PLANTING/],
    ['roadway', /ROADWAY|LAYOUT|GEOMETRIC|GRADING|PAVING|SURFACING|PLAN\s*(AND|&)\s*PROFILE/],
  ];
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
    return { items: mergeRuns(out), W: vp.width, H: vp.height, vp };
  }
  // CAD PDFs often write text one letter at a time: join letters that follow each other on the same line into words
  // (a small gap → same word, a gap up to ~1 letter height → a space), so "1" "0" "5" reads "105"
  function mergeRuns(items) {
    const C = 12, grid = new Map(), k = (x, y) => Math.floor(x / C) + ',' + Math.floor(y / C);
    items.forEach((it, i) => { const kk = k(it.ox, it.oy); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(i); });
    const next = new Array(items.length).fill(-1), prev = new Array(items.length).fill(-1);
    items.forEach((it, i) => {
      const ex = it.ox + it.ux * it.w, ey = it.oy + it.uy * it.w, r = it.h * 1.3 + it.w;
      let best = -1, bd = Infinity;
      for (let gx = Math.floor((ex - r) / C); gx <= Math.floor((ex + r) / C); gx++) for (let gy = Math.floor((ey - r) / C); gy <= Math.floor((ey + r) / C); gy++)
        for (const j of grid.get(gx + ',' + gy) || []) {
          const o = items[j]; if (j === i || prev[j] >= 0 || Math.abs(o.h - it.h) > it.h * 0.25 || o.ux * it.ux + o.uy * it.uy < 0.995) continue;
          // next letter: ahead of this one's start, not far past its end, on the same baseline; the nearest one wins
          const dx = o.ox - it.ox, dy = o.oy - it.oy, fromStart = dx * it.ux + dy * it.uy, perp = Math.abs(-dx * it.uy + dy * it.ux);
          if (fromStart < Math.min(it.w, it.h) * 0.3 || fromStart - it.w > it.h * 1.2 || perp > it.h * 0.2) continue;
          if (fromStart + perp < bd) { bd = fromStart + perp; best = j; }
        }
      if (best >= 0) { next[i] = best; prev[best] = i; }
    });
    const out = [];
    items.forEach((it, i) => {
      if (prev[i] >= 0) return;
      if (next[i] < 0) { out.push(it); return; }
      let str = it.str, j = i, cur = it, n = 0;
      while (next[j] >= 0 && n++ < 400) {
        const o = items[next[j]], gap = (o.ox - (cur.ox + cur.ux * cur.w)) * it.ux + (o.oy - (cur.oy + cur.uy * cur.w)) * it.uy;
        str += (gap > it.h * 0.3 ? ' ' : '') + o.str; j = next[j]; cur = o;
      }
      const w = (cur.ox + cur.ux * cur.w - it.ox) * it.ux + (cur.oy + cur.uy * cur.w - it.oy) * it.uy;
      out.push({ ...it, str, w, x: it.ox + it.ux * w / 2 + it.uy * it.h * 0.35, y: it.oy + it.uy * w / 2 - it.ux * it.h * 0.35 });
    });
    return out;
  }
  // Straight pieces of the drawing (page points): [x1, y1, x2, y2, length]. Station tick marks are short ones.
  async function pageSegments(pdfjs, page, vp) {
    const ops = await page.getOperatorList(), O = pdfjs.OPS, out = [], stack = [];
    let ctm = vp.transform.slice();
    const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
    const push = (x1, y1, x2, y2) => {
      const ax = ctm[0] * x1 + ctm[2] * y1 + ctm[4], ay = ctm[1] * x1 + ctm[3] * y1 + ctm[5], bx = ctm[0] * x2 + ctm[2] * y2 + ctm[4], by = ctm[1] * x2 + ctm[3] * y2 + ctm[5];
      const L = Math.hypot(bx - ax, by - ay); if (L > 0.2) out.push([ax, ay, bx, by, L]);
    };
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i], a = ops.argsArray[i];
      if (fn === O.save) stack.push(ctm);
      else if (fn === O.restore) ctm = stack.pop() || ctm;
      else if (fn === O.transform) ctm = mul(ctm, a);
      else if (fn === O.paintFormXObjectBegin) { stack.push(ctm); if (a && Array.isArray(a[0]) && a[0].length === 6) ctm = mul(ctm, a[0]); }
      else if (fn === O.paintFormXObjectEnd) ctm = stack.pop() || ctm;
      else if (fn === O.constructPath) {
        const pops = a[0], pa = a[1]; let k = 0, cx = 0, cy = 0, sx = 0, sy = 0;
        for (const op of pops) {
          if (op === O.moveTo) { cx = sx = pa[k++]; cy = sy = pa[k++]; }
          else if (op === O.lineTo) { const x = pa[k++], y = pa[k++]; push(cx, cy, x, y); cx = x; cy = y; }
          else if (op === O.curveTo || op === O.curveTo2 || op === O.curveTo3) {
            // arcs (an alignment curve) as 8 straight pieces
            let x1, y1, x2, y2;
            if (op === O.curveTo) { x1 = pa[k++]; y1 = pa[k++]; x2 = pa[k++]; y2 = pa[k++]; }
            else if (op === O.curveTo2) { x1 = cx; y1 = cy; x2 = pa[k++]; y2 = pa[k++]; }
            else { x1 = pa[k++]; y1 = pa[k++]; }
            const x3 = pa[k++], y3 = pa[k++]; if (op === O.curveTo3) { x2 = x3; y2 = y3; }
            let px = cx, py = cy;
            for (let t = 1; t <= 8; t++) {
              const u = t / 8, v = 1 - u, qx = v * v * v * cx + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3, qy = v * v * v * cy + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3;
              push(px, py, qx, qy); px = qx; py = qy;
            }
            cx = x3; cy = y3;
          }
          else if (op === O.closePath) { push(cx, cy, sx, sy); cx = sx; cy = sy; }
          else if (op === O.rectangle) k += 4;
        }
      }
    }
    return out;
  }
  // "105+00", "STA 105+00.00", "1+000" (metres)
  const STA_RX = /(?:^|[^\d.+])(\d{1,4})\s?\+\s?(\d{2,3}(?:\.\d{1,3})?)(?![\d+])/;
  function staValue(str) {
    const m = String(str).match(STA_RX); if (!m) return null;
    const dec = m[2].split('.')[0].length;
    return { v: +m[1] * (dec === 3 ? 1000 : 100) + parseFloat(m[2]), metric: dec === 3 };
  }
  // Station labels: "105+00" (a "105" item followed by a "+00" item is joined first) and, at the tick marks of most plan
  // sheets, a bare "105" (= 105+00, bare: true; only kept where a tick mark is found under it)
  // o continues it (or it continues o) on the same line of text: a digit of a longer word, not a label by itself
  const joined = (it, o) => Math.abs(o.ux * it.ux + o.uy * it.uy) > 0.98 && (Math.hypot(it.ox + it.ux * it.w - o.ox, it.oy + it.uy * it.w - o.oy) < it.h * 0.6
    || Math.hypot(o.ox + o.ux * o.w - it.ox, o.oy + o.uy * o.w - it.oy) < it.h * 0.6);
  function stationLabels(items) {
    const out = [], used = new Set();
    items.forEach((it, i) => {
      if (!/^\+\s?\d{2,3}(\.\d+)?$/.test(it.str)) return;
      const left = items.find((o, j) => j !== i && /^\d{1,4}$/.test(o.str) && Math.abs(o.ux * it.ux + o.uy * it.uy) > 0.98
        && Math.hypot(o.ox + o.ux * o.w - it.ox, o.oy + o.uy * o.w - it.oy) < it.h * 0.8);
      if (!left) return;
      used.add(i); used.add(items.indexOf(left));
      const w = left.w + it.w, x = left.ox + left.ux * w / 2 + left.uy * left.h * 0.35, y = left.oy + left.uy * w / 2 - left.ux * left.h * 0.35;
      const s = staValue(left.str + it.str); if (s) out.push({ ...s, x, y, ux: left.ux, uy: left.uy, w, h: left.h, str: left.str + it.str });
    });
    items.forEach((it, i) => {
      if (used.has(i)) return;
      // only a bare station ("105+00", "STA 105+00"): text such as "MATCH LINE STA 110+00" or "PC 104+52.31" is not on the line
      if (/^(STA\.?\s*)?\d{1,4}\s?\+\s?\d{2,3}(\.\d{1,3})?$/i.test(it.str)) { const s = staValue(it.str); if (s) out.push({ ...s, x: it.x, y: it.y, ux: it.ux, uy: it.uy, w: it.w, h: it.h, str: it.str }); }
      else if (/^\d{1,4}$/.test(it.str) && !items.some(o => o !== it && joined(it, o))) out.push({ v: +it.str * 100, metric: false, bare: true, x: it.x, y: it.y, ux: it.ux, uy: it.uy, w: it.w, h: it.h, str: it.str });
    });
    return out;
  }
  // A station label sits beside its tick mark: find the short mark square to the label's line, next to it, and take the
  // point where the mark meets the alignment line (the mark's end nearest the label, or where a long line runs through it)
  function snapLabels(labels, segs) {
    const C = 40, grid = new Map(), key = (i, j) => i + ',' + j;
    for (const s of segs) {
      if (s[4] > 1500) continue;
      const i0 = Math.floor(Math.min(s[0], s[2]) / C), i1 = Math.floor(Math.max(s[0], s[2]) / C), j0 = Math.floor(Math.min(s[1], s[3]) / C), j1 = Math.floor(Math.max(s[1], s[3]) / C);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 60) continue;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s); }
    }
    const near = (x, y, r) => { const set = new Set(); for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) for (let j = Math.floor((y - r) / C); j <= Math.floor((y + r) / C); j++) (grid.get(key(i, j)) || []).forEach(s => set.add(s)); return [...set]; };
    const onLine = (px, py, ux, uy, minL, list) => list.some(s => {
      if (s[4] < minL) return false;
      const dx = (s[2] - s[0]) / s[4], dy = (s[3] - s[1]) / s[4]; if (Math.abs(dx * ux + dy * uy) < 0.95) return false;
      const t = (px - s[0]) * dx + (py - s[1]) * dy; if (t < -0.5 || t > s[4] + 0.5) return false;
      return Math.abs(-(px - s[0]) * dy + (py - s[1]) * dx) < 0.6;
    });
    for (const l of labels) {
      const ux = l.ux, uy = l.uy, nx = -uy, ny = ux, r = l.h * 4 + l.w / 2, list = near(l.x, l.y, r);
      let best = null;
      for (const s of list) {
        if (s[4] < l.h * 0.3 || s[4] > l.h * 6) continue;
        const dx = (s[2] - s[0]) / s[4], dy = (s[3] - s[1]) / s[4]; if (Math.abs(dx * ux + dy * uy) > 0.17) continue;
        // CAD fonts are often drawn as strokes too: a stroke inside the label's own box is a letter, not the tick
        const inBox = (x, y) => { const dx = x - l.x, dy = y - l.y; return Math.abs(dx * ux + dy * uy) <= l.w / 2 + l.h * 0.15 && Math.abs(dx * nx + dy * ny) <= l.h * 0.7; };
        if (inBox(s[0], s[1]) && inBox(s[2], s[3])) continue;
        const mx = (s[0] + s[2]) / 2 - l.x, my = (s[1] + s[3]) / 2 - l.y, along = mx * ux + my * uy, perp = mx * nx + my * ny;
        if (Math.abs(along) > Math.max(l.w * 0.3, l.h * 0.5) || Math.abs(perp) > l.h * 4) continue;
        const sc = Math.abs(perp) + Math.abs(along) * 2;
        if (!best || sc < best.sc) best = { s, sc };
      }
      if (!best) continue;
      const s = best.s, d0 = Math.hypot(s[0] - l.x, s[1] - l.y), d1 = Math.hypot(s[2] - l.x, s[3] - l.y);
      const nearE = d0 < d1 ? [s[0], s[1]] : [s[2], s[3]], farE = d0 < d1 ? [s[2], s[3]] : [s[0], s[1]], mid = [(s[0] + s[2]) / 2, (s[1] + s[3]) / 2];
      const pick = [nearE, mid, farE].find(p => onLine(p[0], p[1], ux, uy, 1, near(p[0], p[1], 2))) || nearE;
      l.tx = pick[0]; l.ty = pick[1]; l.snapped = true;
    }
    return labels;
  }
  // "MATCH LINE "LE" 119+87 SEE SHEET LT04" → [{ v, x, y }] (station printed in or next to a MATCH item, at that item)
  function matchLines(items) {
    const out = [];
    for (const it of items) {
      // "MATCH LINE" / "BREAK LINE" only: a note such as "MATCH AT SAWCUT" is not a sheet edge
      if (!/MATCH\s*LINE|BREAK\s*LINE/i.test(it.str)) continue;
      const near = items.filter(o => Math.hypot(o.x - it.x, o.y - it.y) < Math.max(it.w * 0.6, it.h * 4));
      near.sort((a, b) => Math.hypot(a.x - it.x, a.y - it.y) - Math.hypot(b.x - it.x, b.y - it.y));
      for (const o of near) { const s = staValue(o.str); if (s) { if (!out.some(m => Math.abs(m.v - s.v) < 0.01)) out.push({ v: s.v, x: it.x, y: it.y, str: it.str }); break; } }
    }
    return out;
  }
  const matchStations = items => matchLines(items).map(m => m.v);
  // Sheet title: the biggest words in the bottom-right title box, plus the biggest words on the page
  function titleText(items, W, H) {
    const box = items.filter(i => i.x > W * 0.7 && i.y > H * 0.75), hb = Math.max(0, ...box.map(i => i.h));
    const hs = items.map(i => i.h).sort((a, b) => a - b), med = hs[hs.length >> 1] || 5;
    const big = items.filter(i => /[A-Z]{3}/.test(i.str) && i.str.length <= 48 && i.h >= med * 1.6).sort((a, b) => b.h - a.h).slice(0, 6);
    return { box: box.filter(i => i.h >= hb * 0.8).map(i => i.str).join(' ').toUpperCase(), big: big.map(i => i.str).join(' ; ').toUpperCase() };
  }
  // Pages that are not plan views: control, schedules, lists, notes, details, sections, index
  const SKIP_RX = /LOCATION\s*CONTROL|LOCATION\s*SKETCH|VICINITY|SCHEDULES?\b|STRUCTURE\s*LIST|SUMMARY|QUANTITIES|GENERAL\s*NOTES|CONSTRUCTION\s*NOTES|TYPICAL\s*SECTION|CROSS[\s-]*SECTION|INDEX\s*OF\s*SHEETS|\bCOVER\b|TITLE\s*SHEET|GEOMETRICS|PROFILE/;
  const isSkip = t => SKIP_RX.test(t) && !/PLAN\s*(AND|&)\s*PROFILE/.test(t) || /DETAILS?\b/.test(t) && !/STRIPING|SIGNING|PAVEMENT\s*MARKING|REMOVAL|SITE\s*PREP/.test(t);
  const PREFIX = [['skip', /^LC\d/], ['sli', /^(ITS|LT|SL|EL|SG|SIG|L|E)\d/], ['drainage', /^(D|DP|DR|H)\d/], ['siteprep', /^SP\d/], ['signing', /^(ST|TS|PM|SS|SN)\d/],
    ['utility', /^(U|UT)\d/], ['traffic', /^(TC|TCP|C)\d/], ['erosion', /^(EC|TE|PC)\d/], ['landscape', /^(LS|LA|IR)\d/], ['roadway', /^(R|RD)?\d+[A-Z]?$/]];
  // → type id, or null for a page that isn't a plan view. title: string or { box, big }
  function sheetType(title, sheetNo) {
    const t = typeof title === 'string' ? { box: title.toUpperCase(), big: '' } : title;
    // a title box that says PLAN is a plan sheet, whatever else is printed big on it
    if (!/\bPLANS?\b/.test(t.box) && (isSkip(t.box) || isSkip(t.big.split(' ; ').slice(0, 2).join(' ; ')))) return null;
    const s = String(sheetNo || '').toUpperCase().replace(/[-\s]/g, '');
    if (/^LC\d/.test(s)) return null;
    for (const [id, rx] of TYPE_RX) if (rx.test(t.box) || rx.test(t.big)) return id;
    for (const [id, rx] of PREFIX) if (rx.test(s)) return id === 'skip' ? null : id;
    return 'other';
  }
  function sheetNumber(items, W, H) {
    const corner = items.filter(i => i.x > W * 0.6 && (i.y > H * 0.82 || i.y < H * 0.16));
    const head = corner.find(i => /^SHEET(\s*NO\.?)?$/i.test(i.str));
    const cands = corner.filter(i => /^[A-Z]{0,4}-?\d{1,4}[A-Z]?$/i.test(i.str) && !/^\d{5,}$/.test(i.str) && i !== head);
    if (head) cands.sort((a, b) => Math.hypot(a.x - head.x, a.y - head.y) - Math.hypot(b.x - head.x, b.y - head.y));
    return cands.length && head && Math.hypot(cands[0].x - head.x, cands[0].y - head.y) < head.h * 8 ? cands[0].str.toUpperCase() : '';
  }
  // Alignment names printed in quotes on the sheet ("LE", "X")
  function namesOn(items, als) {
    const txt = items.map(i => i.str).join(' ').toUpperCase().replace(/\u201c|\u201d/g, '"');
    return als.map(a => normName(a.name)).filter(n => n && new RegExp('"\\s*' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*"').test(txt));
  }
  // Printed scale: 1"=40' (feet per inch)
  function printedScales(items) {
    const out = new Set();
    for (const i of items) { const m = i.str.match(/1\s*(?:"|\u201d|IN\.?|INCH)\s*=\s*(\d{1,4})\s*(?:'|\u2019|FT|FEET)/i); if (m) out.add(+m[1]); }
    return [...out];
  }
  // 'LIGHTING PLAN "LE" 119+87 TO "LE" 134+62' (in any order in the title box) → { name: 'LE', from, to }
  function titleRange(t) {
    t = String(t); if (!/\bTO\b/i.test(t)) return null;
    const nm = t.match(/"([^"]{1,10})"/), st = [...t.matchAll(/(\d{1,4})\s?\+\s?(\d{2}(?:\.\d+)?)/g)].map(m => +m[1] * 100 + parseFloat(m[2]));
    if (!nm || st.length < 2) return null;
    return { name: nm[1].trim(), from: Math.min(...st), to: Math.max(...st) };
  }

  // ═══════════════════════ Placing a sheet ═══════════════════════
  // Similarity from page (x right, y down) to project E/N: E = a·x + b·y + tx, N = b·x − a·y + ty  (u = x, v = −y)
  function fitLSQ(P) {
    let n = 0, uc = 0, vc = 0, ec = 0, nc = 0;
    for (const p of P) { const w = p.w || 1; n += w; uc += w * p.x; vc -= w * p.y; ec += w * p.E; nc += w * p.N; }
    uc /= n; vc /= n; ec /= n; nc /= n;
    let S = 0, A = 0, B = 0;
    for (const p of P) { const w = p.w || 1, du = p.x - uc, dv = -p.y - vc, de = p.E - ec, dn = p.N - nc; S += w * (du * du + dv * dv); A += w * (du * de + dv * dn); B += w * (du * dn - dv * de); }
    if (S < 1e-9) return null;
    const a = A / S, b = B / S;
    return { a, b, tx: ec - a * uc + b * vc, ty: nc - b * uc - a * vc };
  }
  const apply = (T, x, y) => ({ E: T.a * x + T.b * y + T.tx, N: T.b * x - T.a * y + T.ty });
  const inverse = (T, Ev, Nv) => { const s2 = T.a * T.a + T.b * T.b, de = Ev - T.tx, dn = Nv - T.ty; return { x: (T.a * de + T.b * dn) / s2, y: (T.b * de - T.a * dn) / s2 }; };
  const scaleOf = T => Math.hypot(T.a, T.b);
  const normName = s => String(s || '').toUpperCase().replace(/["'\s]/g, '');
  // What each kind of clue is worth: a label at its tick mark (exact), a full station printed by itself (often a note),
  // a match line (right station, but printed beside the alignment). tol = how far off it may be, in page points.
  const KIND = { tick: { w: 1, tol: 6 }, sta: { w: 0.5, tol: 15 }, match: { w: 0.35, tol: 45 } };
  // Clues → best fit on one of the alignments: { al, T, inliers, rms, scale } or null.  opts.range: title "LE" 119+87 TO 134+62
  function placeLabels(labels, als, units, opts = {}) {
    const ftPer = units === 'm' ? 1 / 0.3048 : 1, rg = opts.range, matches = opts.matches || [], cands = new Map();
    opts = { ...opts, units };
    let list = als.filter(a => a.poly);
    if (rg) { const named = list.filter(a => normName(a.name) === normName(rg.name)); if (named.length) list = named; }
    // alignments named on the sheet ("LE") first; the others only if none of those fits
    else if (opts.names && opts.names.length) {
      const named = list.filter(a => opts.names.includes(normName(a.name)));
      if (named.length && named.length < list.length) { const b = placeLabels(labels, named, units, { ...opts, names: null }); if (b) return b; }
    }
    for (const al of list) {
      const pts = [], add = (o, kind) => {
        if (rg && normName(al.name) === normName(rg.name) && (o.v < rg.from - 300 || o.v > rg.to + 300)) return;
        const r = FTAlign.resolveSta(al, o.v);
        if (r.status === 'outside' || r.status === 'gap') return;
        // a station that exists twice (station equation): try both places
        const ints = r.zones && r.zones.length > 1 ? r.zones.map(z => FTAlign.resolveSta(al, o.v, String(z)).internal) : [r.internal];
        for (const i of ints) {
          const g = FTAlign.pointAt(al.poly, i, 0);
          pts.push({ x: kind === 'tick' ? o.tx : o.x, y: kind === 'tick' ? o.ty : o.y, E: g.x, N: g.y, sta: o.v, internal: i, kind, w: KIND[kind].w, l: o });
        }
      };
      for (const l of labels) {
        if (l.metric !== (units === 'm')) continue;
        if (l.snapped) add(l, 'tick'); else if (!l.bare) add(l, 'sta');
      }
      for (const m of matches) add(m, 'match');
      if (pts.length < 2) continue;
      const score = T => {
        const s = scaleOf(T) * ftPer; if (!(s > 0.08 && s < 6)) return null;
        const inl = []; let ss = 0, wt = 0;
        for (const p of pts) {
          const q = apply(T, p.x, p.y), d = Math.hypot(q.E - p.E, q.N - p.N);
          if (d < KIND[p.kind].tol * scaleOf(T)) { inl.push(p); wt += p.w; ss += p.w * d * d; }
        }
        const sta = new Set(inl.map(p => Math.round(p.sta * 10)));
        return sta.size >= 2 ? { inl, wt, rms: Math.sqrt(ss / wt), nSta: sta.size } : null;
      };
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const p = pts[i], q = pts[j]; if (Math.abs(p.sta - q.sta) < 1e-6) continue;
        if (Math.hypot(p.x - q.x, p.y - q.y) < 20 || Math.hypot(p.E - q.E, p.N - q.N) < 1e-3) continue;
        let T = fitLSQ([p, q]); if (!T) continue;
        let sc = score(T); if (!sc) continue;
        for (let k = 0; k < 3 && sc.inl.length > 2; k++) { const T2 = fitLSQ(sc.inl), sc2 = T2 && score(T2); if (sc2 && sc2.wt >= sc.wt - 1e-9) { T = T2; sc = sc2; } else break; }
        // one candidate per place on the alignment (a station equation can put the same labels in two places)
        const mi = sc.inl.map(q => q.internal).sort((x, y) => x - y)[sc.inl.length >> 1], key = al.id + ':' + Math.round(mi / 500), c = cands.get(key);
        if (!c || sc.wt > c.wt + 1e-9 || (Math.abs(sc.wt - c.wt) < 1e-9 && sc.rms < c.rms)) cands.set(key, { al, T, inliers: sc.inl, rms: sc.rms, wt: sc.wt, nSta: sc.nSta, scale: scaleOf(T), midInt: mi });
      }
    }
    // best first; other places on the same alignment that fit about as well are kept as alternatives (picked by page order later)
    const ok = [...cands.values()].sort((x, y) => y.wt - x.wt || x.rms - y.rms).map(c => check(c, opts)).filter(Boolean);
    if (!ok.length) return null;
    const best = ok[0];
    best.alts = ok.slice(1).filter(c => c.al === best.al && c.wt >= best.wt * 0.85 && Math.abs(c.midInt - best.midInt) > 300);
    return best;
  }
  const STD_SCALES = [10, 20, 30, 40, 50, 60, 80, 100, 200];
  // A candidate fit → itself (tightened) or null when it can't be trusted
  function check(best, opts) {
    const ftPer = opts.units === 'm' ? 1 / 0.3048 : 1;
    // labels at their tick marks are exact: with 2 or more, the final fit uses only those
    const tk0 = best.inliers.filter(p => p.kind === 'tick');
    if (new Set(tk0.map(p => p.sta)).size >= 2) { const T = fitLSQ(tk0); if (T) { best.T = T; best.scale = scaleOf(T); } }
    // the sheet's printed scale (1" = 40'): the fit must agree with it, as drawn or on a half-size print
    if (opts.scales && opts.scales.length && !opts.scales.some(X => [X / 72, 2 * X / 72].some(f => Math.abs(best.scale * ftPer / f - 1) < 0.05))) return null;
    // a scanned page whose scale couldn't be read: the fit must still be a usual plan scale (1" = 10', 20', 40', 50' …)
    if (opts.std && !(opts.scales && opts.scales.length) && !STD_SCALES.some(X => [X / 72, 2 * X / 72].some(f => Math.abs(best.scale * ftPer / f - 1) < 0.04))) return null;
    // 2 labels close together fit anything
    const tk = best.inliers.filter(p => p.kind === 'tick');
    if (best.nSta < 3 && Math.max(0, ...best.inliers.map(p => Math.hypot(p.x - best.inliers[0].x, p.y - best.inliers[0].y))) < 250) return null;
    // enough to trust: 2 labels at their tick marks, or 3 clues of any kind
    const nTick = best.inliers.filter(p => p.kind === 'tick').length;
    if (!nTick || !(nTick >= 2 || best.inliers.length >= 3)) return null;
    // labels at tick marks read along the alignment: a fit that turns them across it is a coincidence
    const al = best.al, rot = Math.atan2(best.T.b, best.T.a);
    let along = 0, across = 0;
    for (const p of best.inliers) {
      if (p.kind !== 'tick') continue;
      const g0 = FTAlign.pointAt(al.poly, p.internal - 1, 0), g1 = FTAlign.pointAt(al.poly, p.internal + 1, 0);
      const ta = Math.atan2(g1.y - g0.y, g1.x - g0.x), la = rot - Math.atan2(p.l.uy, p.l.ux);   // label direction on the ground (page y is down)
      if (Math.abs(Math.sin(ta - la)) < 0.26) along++; else across++;
    }
    if (across > along) return null;
    return best;
  }
  // The sheet's drawn border: the outermost long lines near each page edge, as [x0, y0, x1, y1]
  function frameOf(segs, W, H) {
    let x0 = null, x1 = null, y0 = null, y1 = null;
    for (const [ax, ay, bx, by, len] of segs) {
      if (Math.abs(ax - bx) < 1 && len > H * 0.5) { const x = (ax + bx) / 2;
        if (x < W * 0.25 && (x0 == null || x < x0)) x0 = x; if (x > W * 0.75 && (x1 == null || x > x1)) x1 = x; }
      else if (Math.abs(ay - by) < 1 && len > W * 0.5) { const y = (ay + by) / 2;
        if (y < H * 0.25 && (y0 == null || y < y0)) y0 = y; if (y > H * 0.75 && (y1 == null || y > y1)) y1 = y; }
    }
    return [x0 == null ? 0 : x0, y0 == null ? 0 : y0, x1 == null ? W : x1, y1 == null ? H : y1].map(v => Math.round(v * 10) / 10);
  }
  // Clip polygon (page points): just inside the sheet's border, then cut at the match-line stations,
  // keeping the side the sheet's own labels are on
  const halfPlane = (poly, f) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length], fa = f(A), fb = f(B);
      if (fa >= 0) out.push(A);
      if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])]); }
    }
    return out.length >= 3 ? out : poly;
  };
  // keep: [{x, y, nx, ny}] page half-planes to keep (one strip of a sheet that holds two)
  function clipFor(fit, W, H, frame, keep) {
    const [fx0, fy0, fx1, fy1] = frame || [0, 0, W, H], d = frame ? 2.5 : 0;
    let poly = [[fx0 + d, fy0 + d], [fx1 - d, fy0 + d], [fx1 - d, fy1 - d], [fx0 + d, fy1 - d]];
    for (const k of keep || []) poly = halfPlane(poly, ([x, y]) => (x - k.x) * k.nx + (y - k.y) * k.ny);
    const al = aligns.find(a => a.id === fit.alignId); if (!al || !al.poly) return poly;
    const labs = fit.labelSta || [], mid = labs.length ? labs.slice().sort((a, b) => a - b)[labs.length >> 1] : null;
    const lo = labs.length ? Math.min(...labs) : null, hi = labs.length ? Math.max(...labs) : null;
    for (const ms of fit.matchSta || []) {
      if (mid == null || Math.abs(ms - mid) < 1) continue;
      // a sheet edge is at or past the sheet's outer labels, never between them
      if (ms > lo + 60 && ms < hi - 60) continue;
      const r = FTAlign.resolveSta(al, ms); if (r.status === 'outside' || r.status === 'gap') continue;
      // station equation: the place nearest this sheet's own labels
      let I = r.internal;
      if (r.zones && r.zones.length > 1 && fit.midInt != null) I = r.zones.map(z => FTAlign.resolveSta(al, ms, String(z)).internal).sort((x, y) => Math.abs(x - fit.midInt) - Math.abs(y - fit.midInt))[0];
      const p = FTAlign.pointAt(al.poly, I, 0), p1 = FTAlign.pointAt(al.poly, I + 1, 0), p0 = FTAlign.pointAt(al.poly, I - 1, 0);
      let tx = p1.x - p0.x, ty = p1.y - p0.y; const n = Math.hypot(tx, ty) || 1; tx /= n; ty /= n;
      const sgn = mid > ms ? 1 : -1;
      const f = ([x, y]) => { const g = apply(fit.T, x, y); return ((g.E - p.x) * tx + (g.N - p.y) * ty) * sgn; };
      poly = halfPlane(poly, f);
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
  function makeFit(b, matches) {
    const tk = b.inliers.filter(q => q.kind === 'tick'), n = tk.length || 1;
    return { alignId: b.al.id, alignName: b.al.name, T: b.T, n: b.inliers.length, ticks: tk.length, rms: Math.round(b.rms * 100) / 100, scale: b.scale,
      labelSta: b.inliers.filter(q => q.kind !== 'match').map(q => q.sta), matchSta: matches.map(m => m.v),
      midInt: b.inliers.map(q => q.internal).sort((x, y) => x - y)[b.inliers.length >> 1],
      nTickSta: new Set(tk.map(q => q.sta)).size, pivot: { x: tk.reduce((t, q) => t + q.x, 0) / n, y: tk.reduce((t, q) => t + q.y, 0) / n } };
  }
  // Where the labels fit in two places (a station equation brings the same stations back), the sheets of a series run in
  // page order along the alignment: take the place next to the neighbouring pages' sheets
  const normNo = v => String(v).toUpperCase().replace(/[-\s]/g, '');
  // Sheets a page's notes send you to: "SEE SHEETS 9, 10 AND DD1" → ['9', '10', 'DD1']
  function sheetRefs(items) {
    const out = new Set();
    for (const it of items) for (const m of it.str.matchAll(/SEE\s+SHEETS?\s+((?:[A-Z]{0,4}-?\d+[A-Z]?)(?:\s*(?:,|AND|&)\s*[A-Z]{0,4}-?\d+[A-Z]?)*)/gi))
      for (const n of m[1].split(/\s*(?:,|AND|&)\s*/i)) if (n) out.add(normNo(n));
    return [...out];
  }
  function pageOrder(out) {
    // every place a sheet fits is kept, so a sheet put on the wrong side of a station equation can be moved with one tap
    for (const r of out) if (r.alts && r.alts.length) r.others = r.alts.slice();
    const settle = r => { if (r.others) r.others = [r.fit0, ...r.others].filter(f => f && f !== r.fit); };
    for (const r of out) if (r.others) r.fit0 = r.fit;
    const fam = r => String(r.sheetNo || '').toUpperCase().replace(/[-\s]/g, '').replace(/\d.*$/, '') || (r.sheetNo ? '#' : '');
    const placed = out.filter(r => r.placed), lone = [];
    for (const r of placed) {
      if (!r.alts) continue;
      // no sheet of its own series on this alignment to go by (a lone planting or drainage sheet, or an ITS sheet among
      // sheets on another alignment): the place nearest on the ground to the next sheets of its series, else to any sheet
      // that has only one place
      if (!placed.some(x => x.page !== r.page && fam(x) === fam(r) && x.fit.alignId === r.fit.alignId)) { lone.push(r); continue; }
      const same = x => x !== r && x.placed && fam(x) === fam(r) && x.fit.alignId === r.fit.alignId && !x.alts;
      const prev = placed.filter(x => x.page < r.page && same(x)).pop(), next = placed.find(x => x.page > r.page && same(x));
      const ref = prev && next ? (prev.fit.midInt + next.fit.midInt) / 2 : (prev || next) ? (prev || next).fit.midInt : null;
      if (ref == null) continue;
      const all = [r.fit, ...r.alts].sort((x, y) => Math.abs(x.midInt - ref) - Math.abs(y.midInt - ref));
      const was = r.fit; r.fit = all[0]; r.byOrder = all[0] !== was; r.hadAlts = true; delete r.alts;
    }
    // then the lone ones, next to the sheets placed so far
    for (const r of lone) {
      const first = r.part === 2 && out.find(x => x.page === r.page && x.part === 1 && x.placed);
      if (first) {
        const all = [r.fit, ...r.alts].sort((x, y) => Math.abs(x.midInt - first.fit.midInt) - Math.abs(y.midInt - first.fit.midInt));
        const was = r.fit; r.fit = all[0]; r.byOrder = all[0] !== was; r.hadAlts = true; delete r.alts; continue;
      }
      const ctr = (f, q) => apply(f.T, q.W / 2, q.H / 2), others = placed.filter(x => x.page !== r.page && !lone.includes(x) && !x.alts);
      const prev = others.filter(x => x.page < r.page && fam(x) === fam(r)).pop(), next = others.find(x => x.page > r.page && fam(x) === fam(r));
      // the sheet's notes say "SEE SHEETS 9, 10": those sheets are next to it
      const named = others.filter(x => x.sheetNo && (r.refs || []).includes(normNo(x.sheetNo)));
      const ref = named.length ? named : prev || next ? [prev, next].filter(Boolean) : others;
      if (ref.length) {
        const d = f => { const g = ctr(f, r); return Math.min(...ref.map(x => { const h = ctr(x.fit, x); return Math.hypot(g.E - h.E, g.N - h.N); })); };
        const all = [r.fit, ...r.alts].sort((x, y) => d(x) - d(y));
        const was = r.fit; r.fit = all[0]; r.byOrder = all[0] !== was; r.hadAlts = true;
      }
      delete r.alts;
    }
    for (const r of out) { delete r.alts; settle(r); delete r.fit0; }
    return out;
  }
  // Sheets of one series (4, 5, 6 … / ST1, ST2 … / LT03 …) are drawn at one scale: a fit far from the series' scale is
  // a coincidence and is dropped; a fit from only 2 labels takes the series' scale (turned about its labels)
  function seriesCheck(out) {
    const fam = r => { const s = String(r.sheetNo || '').toUpperCase().replace(/[-\s]/g, ''); return s ? (s.replace(/\d.*$/, '') || '#') : ''; };
    const groups = {};
    for (const r of out) if (r.placed && fam(r)) (groups[fam(r)] = groups[fam(r)] || []).push(r);
    for (const [f, g] of Object.entries(groups)) {
      const strong = g.filter(r => r.fit.nTickSta >= 3).map(r => r.fit.scale).sort((a, b) => a - b);
      if (strong.length < 2) continue;
      const med = strong[strong.length >> 1];
      for (const r of g) {
        const k = med / r.fit.scale;
        if (Math.abs(k - 1) > 0.04) { r.placed = false; r.why = `its scale doesn\u2019t match the other ${f === '#' ? 'numbered' : f} sheets`; delete r.fit; continue; }
        if (r.fit.nTickSta < 3) {
          const T = r.fit.T, P = r.fit.pivot, G0 = apply(T, P.x, P.y), a = T.a * k, b = T.b * k;
          r.fit.T = { a, b, tx: G0.E - a * P.x - b * P.y, ty: G0.N - b * P.x + a * P.y }; r.fit.scale = med;
        }
      }
    }
    return out;
  }
  // Two fits on one page are two strips when they sit in different places on the page at the same scale, with their labels
  // apart (two alignments drawn on one view fit the same placement: that is one strip, not two).
  // → the two half-planes [keep for the first, keep for the second], split midway between the strips
  function secondStrip(b, b2, W, H) {
    if (Math.abs(b2.scale / b.scale - 1) > 0.04) return null;
    const g1 = apply(b.T, W / 2, H / 2), g2 = apply(b2.T, W / 2, H / 2);
    if (Math.hypot(g1.E - g2.E, g1.N - g2.N) < Math.hypot(W, H) * 0.1 * b.scale) return null;
    const pts = f => f.inliers.filter(q => q.kind !== 'match');
    const ctr = f => { const P = pts(f); return [P.reduce((t, q) => t + q.x, 0) / P.length, P.reduce((t, q) => t + q.y, 0) / P.length]; };
    // strip direction on the page = the alignment's direction there
    const dir = f => { const P = pts(f).slice().sort((x, y) => x.internal - y.internal), A = P[0], B = P[P.length - 1], L = Math.hypot(B.x - A.x, B.y - A.y) || 1; return [(B.x - A.x) / L, (B.y - A.y) / L]; };
    const c1 = ctr(b), c2 = ctr(b2), d1 = dir(b), d2 = dir(b2), sg = d1[0] * d2[0] + d1[1] * d2[1] < 0 ? -1 : 1;
    let dx = d1[0] + sg * d2[0], dy = d1[1] + sg * d2[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    let nx = -dy, ny = dx; const sep = (c1[0] - c2[0]) * nx + (c1[1] - c2[1]) * ny;
    if (Math.abs(sep) < H * 0.15) return null;
    if (sep < 0) { nx = -nx; ny = -ny; }
    const m = { x: (c1[0] + c2[0]) / 2, y: (c1[1] + c2[1]) / 2 };
    return [{ ...m, nx, ny }, { ...m, nx: -nx, ny: -ny }].map(k => ({ x: Math.round(k.x * 10) / 10, y: Math.round(k.y * 10) / 10, nx: +k.nx.toFixed(4), ny: +k.ny.toFixed(4) }));
  }
  // The second strip often shows only one station label (a planting plan labels every 500 ft): the sheet's scale is
  // known from the first strip and the label reads along the line, stations going up, so one label at its tick places it.
  function oneLabelStrip(b, rest, H) {
    const al = b.al, lo = Math.min(...b.inliers.map(q => q.sta)), hi = Math.max(...b.inliers.map(q => q.sta));
    const ok = rest.filter(l => l.snapped && l.bare && !l.metric && l.v > hi && l.v <= hi + 2 * (hi - lo) + 100);
    if (ok.length !== 1) return null;
    const l = ok[0], c = b.inliers.filter(q => q.kind === 'tick');
    // well clear of the first strip
    if (Math.min(...c.map(q => Math.abs((l.ty - q.y) * l.ux - (l.tx - q.x) * l.uy))) < H * 0.15) return null;
    const r = FTAlign.resolveSta(al, l.v); if (r.status === 'outside' || r.status === 'gap') return null;
    const ints = r.zones && r.zones.length > 1 ? r.zones.map(z => FTAlign.resolveSta(al, l.v, String(z)).internal).sort((x, y) => Math.abs(x - b.midInt) - Math.abs(y - b.midInt)) : [r.internal];
    const fits = ints.map(I => fitOne(b, l, al, I));
    fits[0].alts = fits.slice(1);
    return fits[0];
  }
  function fitOne(b, l, al, I) {
    const g = FTAlign.pointAt(al.poly, I, 0), g1 = FTAlign.pointAt(al.poly, I + 1, 0), g0 = FTAlign.pointAt(al.poly, I - 1, 0);
    let tE = g1.x - g0.x, tN = g1.y - g0.y; const n = Math.hypot(tE, tN) || 1; tE /= n; tN /= n;
    // page (ux, uy) → ground s·(tE, tN):  a = s (tE ux − tN uy), b = s (tE uy + tN ux)
    const sc = b.scale, a = sc * (tE * l.ux - tN * l.uy), bb = sc * (tE * l.uy + tN * l.ux);
    const T = { a, b: bb, tx: g.x - a * l.tx - bb * l.ty, ty: g.y - bb * l.tx + a * l.ty };
    const p = { x: l.tx, y: l.ty, E: g.x, N: g.y, sta: l.v, internal: I, kind: 'tick', w: 1, l };
    return { al, T, inliers: [p], rms: 0, wt: 1, nSta: 1, scale: sc, midInt: I, alts: [], single: true };
  }
  // ── Scanned pages ──
  // Words from the bundled OCR (the same engine as Plan Set Import), plus the page as a dark/light pixel mask
  async function ocrPage(pdf, p, st) {
    const P = window.FTPlans;
    if (!st.worker || st.n >= P.OCR_RECYCLE) { st.worker = st.worker ? await P.freshWorker(st.worker) : await P.createOcrWorker(); st.n = 0; }
    st.n++;
    const page = await pdf.getPage(p), c = await P.OcrPage.render(page, 3), sc = c.scale; P.freePage(page);
    const { words } = await new P.OcrPage(st.worker, c, sc, p).words(null, { psm: '11' });
    const w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data, mask = new Uint8Array(w * h);
    for (let i = 0, j = 0; j < mask.length; i += 4, j++) mask[j] = d[i] + d[i + 1] + d[i + 2] < 450 ? 1 : 0;
    c.width = c.height = 0;
    // OCR boxes hug the letters: the font size is a little more than the box height
    const items = words.filter(o => (o.conf == null || o.conf > 30) && o.x1 > o.x0).map(o => {
      const fh = o.h * 1.2; return { str: o.str, ox: o.x0, oy: o.y + o.h / 2, x: (o.x0 + o.x1) / 2, y: o.y, ux: 1, uy: 0, w: o.x1 - o.x0, h: fh };
    });
    return { items: mergeRuns(items), ras: { mask, w, h, s: sc } };
  }
  // Straight dark runs (vertical and horizontal) in the picture around each station label: the tick marks
  function rasterSegs(ras, labels) {
    const { mask, w, h, s } = ras, out = [];
    const runs = (vert, x0, x1, y0, y1, minL) => {
      // runs along y (vert) in each column x, joined across neighbouring columns into one line
      const A = vert ? [x0, x1, y0, y1] : [y0, y1, x0, x1], groups = [];
      let open = [];
      for (let a = A[0]; a <= A[1]; a++) {
        const now = []; let st = -1;
        for (let b = A[2]; b <= A[3] + 1; b++) {
          const on = b <= A[3] && (vert ? mask[b * w + a] : mask[a * w + b]);
          if (on && st < 0) st = b; else if (!on && st >= 0) { if (b - st >= minL) now.push([st, b - 1]); st = -1; }
        }
        const next = [];
        for (const r of now) {
          const g = open.find(g => Math.min(g.b1, r[1]) - Math.max(g.b0, r[0]) >= 0.7 * Math.min(g.b1 - g.b0, r[1] - r[0]));
          if (g) { g.b0 = Math.min(g.b0, r[0]); g.b1 = Math.max(g.b1, r[1]); g.a1 = a; g.sum += a; g.n++; next.push(g); open.splice(open.indexOf(g), 1); }
          else { const ng = { a0: a, a1: a, b0: r[0], b1: r[1], sum: a, n: 1 }; groups.push(ng); next.push(ng); }
        }
        open = next;
      }
      return groups;
    };
    for (const l of labels) {
      const r = l.h * 5 + l.w / 2, x0 = Math.max(0, Math.floor((l.x - r) * s)), x1 = Math.min(w - 1, Math.ceil((l.x + r) * s));
      const y0 = Math.max(0, Math.floor((l.y - l.h * 5) * s)), y1 = Math.min(h - 1, Math.ceil((l.y + l.h * 5) * s)), thick = l.h * 0.4 * s;
      for (const g of runs(true, x0, x1, y0, y1, Math.max(3, l.h * 0.3 * s))) {
        if (g.a1 - g.a0 + 1 > thick) continue;
        const x = (g.sum / g.n + 0.5) / s; out.push([x, g.b0 / s, x, (g.b1 + 1) / s, (g.b1 + 1 - g.b0) / s]);
      }
      for (const g of runs(false, x0, x1, y0, y1, Math.max(3, l.h * 0.3 * s))) {
        if (g.a1 - g.a0 + 1 > thick) continue;
        const y = (g.sum / g.n + 0.5) / s; out.push([g.b0 / s, y, (g.b1 + 1) / s, y, (g.b1 + 1 - g.b0) / s]);
      }
    }
    return out;
  }
  // The border of a scanned sheet: the outermost long straight lines near each edge of the picture
  function rasterFrame(ras, W, H) {
    const { mask, w, h, s } = ras, colOk = new Uint8Array(w), rowOk = new Uint8Array(h);
    const longest = (n, len, at) => { let best = 0, run = 0; for (let i = 0; i < len; i++) { if (at(i)) { if (++run > best) best = run; } else run = 0; } return best; };
    for (let x = 0; x < w; x++) colOk[x] = longest(x, h, y => mask[y * w + x] || (x > 0 && mask[y * w + x - 1]) || (x < w - 1 && mask[y * w + x + 1])) > h * 0.5 ? 1 : 0;
    for (let y = 0; y < h; y++) rowOk[y] = longest(y, w, x => mask[y * w + x] || (y > 0 && mask[(y - 1) * w + x]) || (y < h - 1 && mask[(y + 1) * w + x])) > w * 0.5 ? 1 : 0;
    // the inner edge of the outermost line on each side
    const inner = (ok, n, from, step, lim) => { let i = from; while (i !== lim && !ok[i]) i += step; if (i === lim) return null; while (i + step !== lim && ok[i + step]) i += step; return i; };
    const x0 = inner(colOk, w, 0, 1, Math.floor(w * 0.25)), x1 = inner(colOk, w, w - 1, -1, Math.floor(w * 0.75));
    const y0 = inner(rowOk, h, 0, 1, Math.floor(h * 0.25)), y1 = inner(rowOk, h, h - 1, -1, Math.floor(h * 0.75));
    const f = (v, d, full) => v == null ? full : Math.round((v + d) / s * 10) / 10;
    return [f(x0, 1, 0), f(y0, 1, 0), f(x1, 0, W), f(y1, 0, H)];
  }
  async function scanPdf(pdf, opts = {}) {
    const pdfjs = await pdfjsLib(), units = opts.units || PS().units, als = aligns.filter(a => a.poly), out = [], ocr = {};
    for (let p = 1; p <= pdf.numPages; p++) {
      if (opts.cancel && opts.cancel()) break;
      if (opts.onStatus) opts.onStatus(`Reading page ${p} of ${pdf.numPages}\u2026 ${out.filter(r => r.placed).length} placed`);
      const page = await pdf.getPage(p);
      let tx = await pageText(pdfjs, page), ras = null;
      try { page.cleanup(); } catch (e) {}
      // a scanned page (a picture, no text): read it with the bundled OCR
      if (tx.items.length < 20 && opts.ocr !== false) {
        if (opts.onStatus) opts.onStatus(`Reading scanned page ${p} of ${pdf.numPages} (this takes a while)\u2026 ${out.filter(r => r.placed).length} placed`);
        try { const o = await ocrPage(pdf, p, ocr); ras = o.ras; tx = { ...tx, items: o.items }; }
        catch (e) { ocr.err = e.message || String(e); }
      }
      const r = { page: p, W: tx.W, H: tx.H, sheetNo: sheetNumber(tx.items, tx.W, tx.H), placed: false };
      if (ras) r.scanned = true;
      if (tx.items.length < 20) { r.why = ocr.err ? 'scanned page: ' + ocr.err : 'no text (scanned page)'; out.push(r); continue; }
      const title = titleText(tx.items, tx.W, tx.H);
      r.type = sheetType(title, r.sheetNo);
      const rg = titleRange(title.box);
      r.title = title.box.slice(0, 80);
      if (!r.type) { r.why = 'not a plan view (control, schedule, list, notes, details or sections)'; out.push(r); continue; }
      const labels = stationLabels(tx.items), matches = matchLines(tx.items);
      if (labels.length + matches.length < 2) { r.why = 'no station labels'; out.push(r); continue; }
      let segs;
      if (ras) { segs = rasterSegs(ras, labels); r.frame = rasterFrame(ras, tx.W, tx.H); ras = null; }
      else { const pg2 = await pdf.getPage(p); segs = await pageSegments(pdfjs, pg2, tx.vp); r.frame = frameOf(segs, tx.W, tx.H); try { pg2.cleanup(); } catch (e) {} }
      // on a scanned page only bare tick labels ("170") are snapped: a full station there is a note's callout with a leader
      snapLabels(r.scanned ? labels.filter(l => l.bare) : labels, segs);
      r.refs = sheetRefs(tx.items);
      const po = { range: rg, matches, scales: printedScales(tx.items), names: namesOn(tx.items, als), std: !!r.scanned };
      const b = placeLabels(labels, als, units, po);
      if (!b) { r.why = 'station labels did not match an alignment'; out.push(r); continue; }
      r.placed = true;
      r.fit = makeFit(b, matches);
      if (b.alts.length) r.alts = b.alts.map(c => makeFit(c, matches));
      if (!r.sheetNo && r.fit.nTickSta < 3) { r.placed = false; r.why = 'too few station labels'; delete r.fit; out.push(r); continue; }
      out.push(r);
      // a sheet drawn as two strips (the line runs across the sheet twice): the labels left over make a second fit
      const used = new Set(b.inliers.map(q => q.l)), rest = labels.filter(l => !used.has(l));
      let b2 = rest.filter(l => l.snapped).length >= 2 ? placeLabels(rest, als, units, { ...po, range: null }) : null;
      if (!b2) b2 = oneLabelStrip(b, rest, tx.H);
      const k = b2 && secondStrip(b, b2, tx.W, tx.H);
      if (k) {
        r.part = 1; r.keep = [k[0]];
        const r2 = { ...r, part: 2, keep: [k[1]], fit: makeFit(b2, matches) }; delete r2.alts;
        if (b2.alts.length) r2.alts = b2.alts.map(c => makeFit(c, matches));
        out.push(r2);
      }
    }
    if (ocr.worker) { try { await ocr.worker.terminate(); } catch (e) {} }
    return seriesCheck(pageOrder(out));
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
  const touch = s => { s.at = Date.now(); };
  const markGone = ids => { rec.gone = rec.gone || {}; for (const id of ids) rec.gone[id] = Date.now(); };
  async function addSheets(pdf, found, opts = {}) {
    const r = await load(opts.projId || G.projId), px = opts.px || (isPhone() ? 3000 : 4500);
    let n = 0;
    for (const f of found) {
      if (opts.cancel && opts.cancel()) break;
      if (opts.onStatus) opts.onStatus(`Saving sheet ${n + 1} of ${found.length} (page ${f.page})\u2026`);
      const img = await renderPage(pdf, f.page, px), id = 'sh' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await ftSetSetting(IMG(id), img.blob);
      // a sheet already here for the same page of the same file is replaced
      const old = r.sheets.find(s => s.file === opts.file && s.page === f.page && (s.part || 0) === (f.part || 0));
      if (old) { r.sheets.splice(r.sheets.indexOf(old), 1); await ftSetSetting(IMG(old.id), null); }
      r.sheets.push({ id, at: Date.now(), file: opts.file || '', page: f.page, part: f.part || 0, sheetNo: f.sheetNo || '', title: f.title || '', type: f.type || 'other', on: true,
        W: f.W, H: f.H, imgW: img.w, imgH: img.h, fit: f.fit, clip: clipFor(f.fit, f.W, f.H, f.frame, f.keep), frame: f.frame || null, keep: f.keep || null, others: f.others || [], adj: { dE: 0, dN: 0, rot: 0 } });
      n++;
      await save();
    }
    r.file = opts.file || r.file;
    await save(); redrawAll();
    return n;
  }
  async function removeSheet(id) { const r = rec; if (!r) return; r.sheets = r.sheets.filter(s => s.id !== id); markGone([id]); await ftSetSetting(IMG(id), null); urls.delete(id); await save(); redrawAll(); }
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
        ${types.map(t => { const list = by[t.id].slice().sort((a, b) => a.page - b.page), on = list.filter(x => x.on !== false).length, open = (st.openTypes || new Set()).has(t.id);
          return `<div class="ftsheet-type"><div class="ftsheet-th"><label><input type="checkbox" data-type="${t.id}" ${typeOn(t.id) && on ? 'checked' : ''}> ${E(t.label)}</label>
            <span class="ftsheet-n">${on === list.length ? list.length : on + ' of ' + list.length}</span><button class="ftf-tw${open ? ' op' : ''}" data-open="${t.id}" title="Show the sheets" aria-label="Show the ${E(t.label)} sheets">›</button></div>
          <input type="range" min="0.15" max="1" step="0.05" value="${typeOp(t.id)}" data-op="${t.id}" title="See-through" aria-label="${E(t.label)} see-through">
          ${open ? `<div class="ftsheet-sheets">${list.map(s => `<div class="ftsheet-row${st.adjust === s.id ? ' cur' : ''}">
            <label><input type="checkbox" data-sh="${s.id}" ${s.on !== false ? 'checked' : ''}> <span>${s.sheetNo ? 'Sheet ' + E(s.sheetNo) : 'Page ' + s.page}${s.part ? ' (' + s.part + ')' : ''}<small> p.${s.page} \u00b7 ${E((s.fit && s.fit.alignName) || '')}</small></span></label>
            <select data-ty="${s.id}" aria-label="Sheet type">${TYPES.map(o => `<option value="${o.id}" ${o.id === s.type ? 'selected' : ''}>${E(o.label)}</option>`).join('')}</select>
            <span class="ftsheet-acts"><button data-zoom="${s.id}">Zoom</button>${s.others && s.others.length ? `<button data-alt="${s.id}" title="Move it to the other place it fits (the other side of a station equation)">Other place</button>` : ''}<button data-adj="${s.id}">${st.adjust === s.id ? 'Done' : 'Adjust'}</button><button data-del="${s.id}" title="Remove this sheet">\u2715</button></span></div>`).join('')}</div>` : ''}</div>`; }).join('')}
        ${r.sheets.length ? `<label class="ftsheet-look">Look <select data-look>${Object.entries(LOOKS).map(([k, v]) => `<option value="${k}" ${k === lk ? 'selected' : ''}>${v}</option>`).join('')}</select></label>` : ''}
        <div class="ftsheet-status" data-status>${E(st.status || '')}</div>
        ${st.found ? foundHtml(st) : `<label class="ftsheet-add">${r.sheets.length ? 'Add sheets from a plan PDF' : 'Pick the plan set PDF'}<input type="file" accept="application/pdf,.pdf" data-file hidden></label>`}
        ${r.sheets.length && !st.found ? '<button class="ftsheet-clear" data-clear>Remove all sheets</button>' : ''}
      </div>`;
    pn.querySelector('[data-x]').onclick = () => { pn.remove(); st.panel = null; };
    // a layer: on / off (turning on a layer whose sheets are all off turns them all on); partly on shows as a dash
    pn.querySelectorAll('[data-type]').forEach(i => {
      const t = i.dataset.type, list = r.sheets.filter(x => x.type === t), on = list.filter(x => x.on !== false).length;
      i.indeterminate = typeOn(t) && on > 0 && on < list.length;
      i.onchange = () => { (r.types[t] = r.types[t] || {}).on = i.checked; if (i.checked && !on) list.forEach(x => { x.on = true; }); save(); redrawAll(); };
    });
    pn.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { const o = st.openTypes = st.openTypes || new Set(), t = b.dataset.open; if (o.has(t)) o.delete(t); else o.add(t); renderPanel(st); });
    pn.querySelectorAll('[data-op]').forEach(i => i.oninput = () => {
      (r.types[i.dataset.op] = r.types[i.dataset.op] || {}).op = +i.value;
      maps.forEach(s2 => s2.layers.forEach(l => { if (l.sh.type === i.dataset.op && l.img) l.img.style.opacity = i.value; }));
      clearTimeout(st.opT); st.opT = setTimeout(save, 400);
    });
    const lsel = pn.querySelector('[data-look]'); if (lsel) lsel.onchange = () => { r.look = lsel.value; save(); maps.forEach(applyLook); };
    // one sheet on / off; turning a sheet on also turns its layer on
    pn.querySelectorAll('[data-sh]').forEach(i => i.onchange = () => { const s = r.sheets.find(x => x.id === i.dataset.sh); s.on = i.checked; if (i.checked) (r.types[s.type] = r.types[s.type] || {}).on = true; save(); redrawAll(); });
    pn.querySelectorAll('[data-ty]').forEach(i => i.onchange = () => { const s = r.sheets.find(x => x.id === i.dataset.ty); s.type = i.value; touch(s); (st.openTypes = st.openTypes || new Set()).add(i.value); save(); redrawAll(); });
    pn.querySelectorAll('[data-alt]').forEach(b => b.onclick = async () => {
      const s = rec && rec.sheets.find(x => x.id === b.dataset.alt); if (!s || !s.others || !s.others.length) return;
      s.others.push(s.fit); s.fit = s.others.shift(); s.clip = clipFor(s.fit, s.W, s.H, s.frame, s.keep); s.adj = { dE: 0, dN: 0, rot: 0 }; touch(s);
      await save(); redrawAll(); zoomTo(st, s.id);
    });
    pn.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => zoomTo(st, b.dataset.zoom));
    pn.querySelectorAll('[data-adj]').forEach(b => b.onclick = () => setAdjust(st, st.adjust === b.dataset.adj ? null : b.dataset.adj));
    pn.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (st.adjust === b.dataset.del) setAdjust(st, null); removeSheet(b.dataset.del); });
    const clr = pn.querySelector('[data-clear]');
    if (clr) clr.onclick = async () => {
      if (clr.dataset.sure !== '1') { clr.dataset.sure = '1'; clr.textContent = 'Tap again to remove all ' + r.sheets.length + ' sheets'; return; }
      setAdjust(st, null);
      for (const s of r.sheets) await ftSetSetting(IMG(s.id), null);
      markGone(r.sheets.map(s => s.id)); r.sheets = []; urls.clear(); await save(); redrawAll();
    };
    const fi = pn.querySelector('[data-file]'); if (fi) fi.onchange = () => { if (fi.files[0]) importFile(st, fi.files[0]); };
    bindFound(st);
  }
  function setStatus(st, t) { st.status = t; const s = st.panel && st.panel.querySelector('[data-status]'); if (s) s.textContent = t; }
  function zoomTo(st, id) {
    const sh = rec.sheets.find(s => s.id === id); if (!sh) return;
    (st.openTypes = st.openTypes || new Set()).add(sh.type);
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
    const moved = () => { touch(sh); bar.querySelector('[data-i]').textContent = info(); const ly = st.layers.get(id); if (ly) { ly.corners = [llOf(sh, 0, 0), llOf(sh, sh.W, 0), llOf(sh, 0, sh.H)]; ly._reset(); }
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

  return { attach, refresh, TYPES, pageText, stationLabels, staValue, sheetType, matchStations, placeLabels, fitLSQ, apply, inverse, scanPdf, openPdf, addSheets, load, toGround, clipFor, frameOf, ocrPage, rasterSegs, rasterFrame, secondStrip, removeSheet,
    state: () => rec, sheetNumberOf: sheetNumber, pageSegments, snapLabels, matchLines, titleText, titleRange, printedScales, pageOrder, mapState: m => maps.get(m) };
})();
