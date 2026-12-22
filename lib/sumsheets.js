// FTSums: read the quantity summary sheets of an NDOT plan set (the 3-sheets, between the typical sections and the first
// roadway sheet) from the PDF's text layer: "SUMMARY OF BASE AND SURFACE QUANTITIES", "SUMMARY OF EARTH WORK" (with its
// approach excavation) and the guide post / object marker counts.
//
// These sheets name the work but not the bid item, so a quantity is kept under a component name ("PLANTMIX DENSE GRADE");
// bidFor() finds the AEB item for it. Kept apart from the structure lists (sums, next to lists, in ftStructLists:<projectId>).
//
// FTSums.isCandidate(words)      quick check on FTPlans.pageTextItems words
// FTSums.readPage(pdfjs, page, p)  one page -> { sum: true, page, sheet, kind, label, rows, totals } or null
// FTSums.bookmarks(pdf)          sheet number of each page, from the PDF's bookmarks
// FTSums.combine(pages, marks)          pages -> [{ kind, label, items, rows, totals, pages, warnings, ok }]
(function (root) {
  'use strict';
  const S = () => root.FTStruct || (typeof require === 'function' ? require('./structlists.js') : null);
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const NUM = /^-?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?$/, isNum = s => /\d/.test(s) && NUM.test(s), num = s => parseFloat(s.replace(/,/g, ''));
  const STA = /\d+\+\d{2}/, UNITS = /^(STATIONS|FEET|INCH|CUYD|TONS|SQYD|PER)$/;
  const KINDS = { paving: 'Base & Surface Summary', earth: 'Earthwork Summary', posts: 'Guide Post Summary' };
  const BASE = 'BASE AGGREGATE', DENSE = 'PLANTMIX DENSE GRADE', OPEN = 'PLANTMIX OPEN GRADE', MILL = 'COLD MILLING', MISC = 'MISCELLANEOUS COLD MILLING',
    ROAD = 'ROADWAY EXCAVATION', HYDRO = 'ROADWAY EXCAVATION (HYDRAULICS)', DRAIN = 'DRAINAGE EXCAVATION', BORROW = 'BORROW', EMB = 'EMBANKMENT', COMP = 'REMOVAL OF COMPOSITE SURFACE', POST = 'GUIDE POSTS', MARK = 'OBJECT MARKERS';
  const UNIT = { [BASE]: 'CUYD', [DENSE]: 'TON', [OPEN]: 'TON', [MILL]: 'SQYD', [MISC]: 'SQYD', [ROAD]: 'CUYD', [HYDRO]: 'CUYD', [DRAIN]: 'CUYD', [BORROW]: 'CUYD', [EMB]: 'CUYD', [COMP]: 'CUYD', [POST]: 'EACH', [MARK]: 'EACH' };
  // the AEB item a component is paid as
  const ITEM = { [BASE]: d => /AGGREGATE BASE/.test(d), [DENSE]: d => /PLANT ?MIX/.test(d) && /SURFAC/.test(d) && !/OPEN/.test(d), [OPEN]: d => /PLANT ?MIX/.test(d) && /OPEN/.test(d),
    [MILL]: d => /COLD MILL/.test(d) && !/MISC/.test(d), [MISC]: d => /COLD MILL/.test(d) && /MISC/.test(d), [ROAD]: d => /^ROADWAY EXCAVATION/.test(d), [HYDRO]: d => /^ROADWAY EXCAVATION/.test(d),
    [DRAIN]: d => /^DRAINAGE EXCAVATION/.test(d), [BORROW]: d => /^BORROW/.test(d), [POST]: d => /GUIDE ?POST/.test(d) && !/REMOV/.test(d), [MARK]: d => /OBJECT MARKER/.test(d) && !/REMOV/.test(d) };

  const isCandidate = words => { const t = words.map(w => w.str).join(' ').toUpperCase(); return /SUMMARY\s*OF\s*(BASE|EARTH)|BASE\s*AGGREGATE.*PLANT\s*MIX.*GRADE/.test(t) || (/GUIDE\s*POSTS/.test(t) && /REFLECTORS/.test(t)); };
  // The PDF's own bookmarks, "Sheet 3A [Revised]" -> { page: '3A' }. The sheet number is often not in the text
  async function bookmarks(pdf) {
    const out = {}; let list = []; try { list = (await pdf.getOutline()) || []; } catch (e) { return out; }
    for (const o of list.slice(0, 1000)) {
      const m = String(o.title || '').match(/^\s*SHEET\s+([A-Z]{0,4}-?\d{1,4}[A-Z]?)\s*(?:\[.*\])?\s*$/i); if (!m) continue;
      try { const d = typeof o.dest === 'string' ? await pdf.getDestination(o.dest) : o.dest; if (!d || !d[0]) continue;
        const p = typeof d[0] === 'number' ? d[0] + 1 : (await pdf.getPageIndex(d[0])) + 1; out[p] = m[1].toUpperCase(); } catch (e) { /* a broken bookmark */ }
    }
    return out;
  }
  const upText = l => clean(l.ws.map(w => w.s).join(' ')).toUpperCase();
  const totalOf = t => { const m = t.match(/^(?:([A-Z .'-]+?) COUNTY )?(?:[A-Z]+ )*TOTALS?\b/); return m ? { county: (m[1] || '').trim(), all: !m[1] } : null; };
  const countyOf = t => { const m = t.match(/^([A-Z .'-]+?) COUNTY$/); return m ? m[1].trim() : ''; };
  // words on a location: "E" 10+00.00 to "E" 12+50.00
  const place = ws => clean(ws.map(w => w.s).join(' ')).replace(/["\u201c\u201d]\s*([A-Z0-9]{1,4})\s*["\u201c\u201d]/gi, '"$1"').replace(/\bto\b/i, 'to');

  // Lines of the table -> rows. qtyOf(line) gives { q: { component: value }, rest: [words left of the numbers] }
  function walk(ls, p, qtyOf) {
    const rows = [], totals = []; let county = '', head = [], group = '', fresh = false, n = 0;
    for (const l of ls) {
      const { q, rest, dim } = qtyOf(l), t = clean(rest.map(w => w.s).join(' ')), T = t.toUpperCase(), has = Object.keys(q).length; n++;
      if (!T && !has) continue;
      if (/^SUMMARY OF/.test(T) && rows.length) break;                    // another table under this one
      const tm = totalOf(T);
      if (tm) { if (has) totals.push({ ...tm, label: t, q, page: p, n }); head = []; group = ''; continue; }
      if (!has && !STA.test(T)) {
        const c = countyOf(T);
        if (c) { county = c; head = []; group = ''; continue; }
        if (!/[A-Z]{3}/.test(T)) continue;
        head = fresh ? head.concat(t) : [t]; group = clean(head.join(' ')); fresh = true; continue;      // headings in a row belong together
      }
      fresh = false;
      if (!has) continue;
      for (const k of Object.keys(q)) if (!q[k]) delete q[k];
      if (!Object.keys(q).length) continue;
      const at = rest.findIndex((w, i) => STA.test(w.s) || (/^["\u201c]/.test(w.s) && rest.slice(i, i + 4).some(x => STA.test(x.s))));
      const own = clean((at < 0 ? rest : rest.slice(0, at)).map(w => w.s).join(' '));
      rows.push({ county, group: at < 0 && own && !/^(LT|RT|LT\/RT|RT\/LT)\.?$/i.test(own) ? '' : group, desc: own || group, note: '', sta: at < 0 ? '' : place(rest.slice(at)), q, ...(dim && Object.keys(dim).length ? { dim } : {}), page: p, n });
    }
    return { rows, totals };
  }

  // Base and surface: the units line names every column; the quantities are under CUYD, TONS, TONS, SQYD
  // (dim: the length in stations, and the width, depth and tons per station of each course; a width can be '26 to 17')
  function readPaving(ls, W) {
    const ui = ls.findIndex(l => l.ws.filter(w => UNITS.test(w.s.toUpperCase())).length >= 7 && /CUYD/.test(upText(l)) && /TONS/.test(upText(l)));
    if (ui < 0) return null;
    const cols = ls[ui].ws.filter(w => UNITS.test(w.s.toUpperCase())).map(w => ({ x: w.xc, u: w.s.toUpperCase(), name: '' }));
    const left = cols[0].x - 3 * ls[ui].h, top = ls.slice(Math.max(0, ui - 12), ui).flatMap(l => l.ws);
    const heads = [[/^BASE$/i, BASE], [/^DENSE$/i, DENSE], [/^OPEN$/i, OPEN], [/^COLD$/i, MILL]].map(([rx, name]) => { const w = top.filter(w => rx.test(w.s) && w.x0 > cols[0].x).sort((a, b) => b.y - a.y)[0]; return w && { name, x: w.x0 }; }).filter(Boolean);
    const want = { [BASE]: 'CUYD', [DENSE]: 'TONS', [OPEN]: 'TONS', [MILL]: 'SQYD' };
    // each heading's quantity: the last column of its unit before the next heading's
    const used = new Set();
    for (const name of [BASE, DENSE, OPEN, MILL]) { if (!heads.some(h => h.name === name)) continue; const c = cols.find(c => c.u === want[name] && !used.has(c)); if (c) { c.name = name; used.add(c); } }
    if (![...used].length) return null;
    const DIM = { FEET: 'w', INCH: 'd', PER: 'per' };
    cols.forEach((c, i) => { if (c.name) return; if (c.u === 'STATIONS') c.dim = ['len']; else if (DIM[c.u]) { const n = cols.slice(i).find(x => x.name); if (n) c.dim = [DIM[c.u], n.name]; } });
    const near = x => cols.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a);
    return { from: ls[ui].y + 2, qtyOf: l => {
      const q = {}, rest = [], dim = {}; let num0 = false;
      for (const w of l.ws) {
        if (w.xc < left && !(num0 && isNum(w.s))) { rest.push(w); continue; }
        if (!isNum(w.s)) continue;
        num0 = true; const c = near(w.xc); if (c.name) q[c.name] = num(w.s);
        else if (c.dim) { const [k, n] = c.dim; if (n) { const o = dim[k] = dim[k] || {}, v = num(w.s); o[n] = o[n] == null || o[n] === v ? v : o[n] + ' to ' + v; } else dim[k] = num(w.s); }
      }
      if (q[MILL] != null && /MISC/i.test(rest.map(w => w.s).join(' '))) { q[MISC] = q[MILL]; delete q[MILL]; }
      // approaches have no width: the first column is their area, in square yards or hundreds of them
      const d = (dim.d || {})[BASE]; if (dim.len && !dim.w && d && q[BASE]) for (const f of [1, 100]) if (Math.abs(dim.len * f * d / 36 - q[BASE]) <= 0.03 * q[BASE]) { dim.area = Math.round(dim.len * f * 100) / 100; delete dim.len; break; }
      return { q, rest, dim };
    }, right: W };
  }
  // Earthwork. The AEB's borrow is the embankment less everything dug out of the roadway (composite surface removal included),
  // over the whole breakout: a stretch with material left over makes up for one that needs it. So BORROW is worked out for each
  // row and can be below 0; the sheet's own BORROW column can leave rows blank or the composite surface out.
  // Five CUYD columns, and the approach excavation list beside them
  function readEarth(ls, W) {
    const ui = ls.findIndex(l => l.ws.filter(w => /^CUYD$/i.test(w.s)).length >= 3); if (ui < 0) return null;
    const ap = ls.flatMap(l => l.ws).find(w => /^APPROACH$/i.test(w.s) && w.x0 > ls[ui].ws.filter(u => /^CUYD$/i.test(u.s))[2].x1);
    const us = ls[ui].ws.filter(w => /^CUYD$/i.test(w.s) && (!ap || w.x0 < ap.x0)), top = ls.slice(0, ui).flatMap(l => l.ws);
    const cols = us.map((w, i) => { const lo = i ? (us[i - 1].xc + w.xc) / 2 : w.xc - (us[1].xc - w.xc) / 2, hi = us[i + 1] ? (w.xc + us[i + 1].xc) / 2 : w.xc + (w.xc - us[i - 1].xc) / 2;
      const t = clean(top.filter(x => x.xc > lo && x.xc < hi && x.y > ls[ui].y - 5 * ls[ui].h).sort((a, b) => Math.abs(a.y - b.y) > a.h / 2 ? a.y - b.y : a.x0 - b.x0).map(x => x.s).join(' ')).toUpperCase();
      return { x: w.xc, lo, hi, name: /COMPOSITE/.test(t) ? COMP : /EMBANK/.test(t) ? EMB : /HYDRAUL/.test(t) ? HYDRO : /DRAINAGE/.test(t) ? DRAIN : /ROADWAY/.test(t) ? ROAD : /BORROW/.test(t) ? BORROW : '' }; });
    if (!cols.some(c => c.name)) return null;
    const left = cols[0].lo, right = cols[cols.length - 1].hi;
    const edge = ap ? ap.x0 - ap.h / 2 : right;
    return { from: ls[ui].y + 2, qtyOf: l => {
      const q = {}, rest = [];
      for (const w of l.ws) { if (w.xc < left) rest.push(w); else if (w.xc < edge && isNum(w.s)) { const c = cols.reduce((a, b) => Math.abs(b.x - w.xc) < Math.abs(a.x - w.xc) ? b : a); if (c.name) q[c.name] = num(w.s); } }
      return { q, rest };
    }, side: ap && { x: edge, y: ap.y } };
  }
  function readItems(px, p) {
    const F = S(), { words, w: W, h: H } = px, ls = F.lines(words), all = ls.map(upText).join('\n'), sheet = F.sheetNo(words, W, H);
    const page = (kind, r) => r.rows.length || r.totals.length ? { sum: true, page: p, sheet, kind, label: KINDS[kind], ...r } : null;
    if (/SUMMARY OF EARTH ?WORK/.test(all)) {
      const e = readEarth(ls, W); if (!e) return null;
      const r = walk(ls.filter(l => l.y > e.from), p, e.qtyOf);
      if (e.side) {                                     // "E" 15+50.00 20.25 ... CHURCHILL COUNTY TOTAL 34.50
        const sl = F.lines(words.filter(w => w.x0 > e.side.x && w.y > e.side.y + 2)), n0 = 1e4, own = [];
        for (const l of sl) {
          const T = upText(l), last = l.ws[l.ws.length - 1], v = isNum(last.s) ? num(last.s) : null, tm = totalOf(T);
          if (/SUMMARY/.test(T)) break;
          if (tm && v != null) { r.totals.push({ ...tm, label: 'Approach excavation ' + clean(l.ws.slice(0, -1).map(w => w.s).join(' ')), q: { [ROAD]: v }, page: p, n: n0 + own.length, part: 'APPROACH EXCAVATION' }); own.forEach(x => { x.county = tm.county; }); break; }
          if (v != null && STA.test(T)) own.push({ county: '', group: 'APPROACH EXCAVATION', desc: 'APPROACH EXCAVATION', note: '', sta: place(l.ws.slice(0, -1)), q: { [ROAD]: v }, page: p, n: n0 + own.length, part: 'APPROACH EXCAVATION' });
        }
        r.rows.push(...own);
      }
      return page('earth', r);
    }
    if (/PLANT ?MIX/.test(all) && /BASE AGGREGATE/.test(all)) { const e = readPaving(ls, W); if (e) return page('paving', walk(ls.filter(l => l.y > e.from), p, e.qtyOf)); }
    if (/GUIDE ?POSTS/.test(all) && /REFLECTORS/.test(all)) {
      const rows = []; let n = 0;
      for (const l of ls) {                            // TYPE 1 REFLECTORS (WHITE) PERSHING 30      TYPE 3 OBJECT MARKERS 6
        const T = upText(l); let m;
        for (const rx of [/TYPE \d+ REFLECTORS \([A-Z]+\)(?: ([A-Z]+))? (\d+)/g, /TYPE \d+ OBJECT MARKERS()(?: [A-Z]+)? (\d+)/g]) while ((m = rx.exec(T)))
          rows.push({ county: m[1] || '', group: '', desc: m[0].replace(/ \d+$/, ''), note: '', sta: '', q: { [/OBJECT/.test(m[0]) ? MARK : POST]: +m[2] }, page: p, n: n++ });
      }
      return page('posts', { rows, totals: [] });
    }
    return null;
  }
  async function readPage(pdfjs, page, p) { return readItems(await S().pageItems(pdfjs, page), p); }

  // marks: bookmarks()
  function combine(pages, marks) {
    const out = [];
    pages = pages.map(x => x && { ...x, sheet: x.sheet || (marks || {})[x.page] || '' });
    for (const kind of Object.keys(KINDS)) {
      const ps = pages.filter(x => x && x.kind === kind).sort((a, b) => a.page - b.page); if (!ps.length) continue;
      const rows = ps.flatMap(x => { const c = x.rows; return c.map(r => ({ ...r, sheet: x.sheet, listSheet: x.sheet })); }), totals = ps.flatMap(x => x.totals), at = r => r.page * 1e6 + r.n;
      // a county heading goes on over the next pages; "CHURCHILL COUNTY TOTAL" names the county of the rows above it
      let c = '', g = ''; for (const r of rows) { if (r.part) continue;
        if (r.group) g = r.group; else if (!r.desc && g) r.desc = r.group = g; if (r.county) c = r.county; else if (c && kind !== 'posts') r.county = c; }
      for (const t of totals.filter(t => t.county && !t.part)) for (const r of rows) if (!r.part && !r.county && at(r) < at(t)) r.county = t.county;
      const L = { kind, label: KINDS[kind], pages: ps.map(x => ({ page: x.page, sheet: x.sheet })), items: [], rows, totals: [], warnings: [], ok: 0 };
      for (const k of [...new Set(rows.flatMap(r => Object.keys(r.q)))]) L.items.push({ key: k, no: '', desc: k, unit: UNIT[k] });
      for (const t of totals) for (const k of Object.keys(t.q)) {
        if (k === BORROW && rows.some(r => r.q[EMB])) continue;                       // worked out below
        if (t.all && !t.part && totals.some(x => x.county)) continue;                 // the project total repeats the counties'
        const mine = rows.filter(r => (t.part ? r.part === t.part : !r.part) && (!t.county || r.county === t.county)), add = rs => rs.reduce((s, r) => s + (r.q[k] || 0), 0), sum = add(mine);
        // the ITS row is for information: it can stand under the county but outside its total
        if ([sum, add(mine.filter(r => !/^ITS\b/i.test(r.desc)))].some(v => Math.abs(v - t.q[k]) <= Math.max(1, t.q[k] * 0.0002))) L.ok++; else L.warnings.push(`${L.label}: ${t.label} ${k} is ${t.q[k].toLocaleString('en-US')}, the rows read add up to ${(+sum.toFixed(2)).toLocaleString('en-US')}`);
      }
      if (kind === 'earth' && rows.some(r => r.q[EMB])) {
        for (const r of rows) { if (r.part) continue; const b = Math.round(((r.q[EMB] || 0) - (r.q[ROAD] || 0) - (r.q[COMP] || 0)) * 100) / 100; if (r.q[EMB]) r.emb = r.q[EMB]; delete r.q[EMB]; delete r.q[BORROW]; if (b) r.q[BORROW] = b; }
        L.items = L.items.filter(i => i.key !== EMB && i.key !== BORROW).concat({ key: BORROW, no: '', desc: BORROW, unit: UNIT[BORROW] });
      }
      rows.forEach((r, i) => { if (r.part) r.aside = true; r.id = kind + '_' + (i + 1); delete r.n; delete r.part; });
      L.totals = totals.map(({ n, part, all, ...t }) => t);
      out.push(L);
    }
    return out;
  }
  // AEB item of a component, or null when none or more than one fits
  function bidFor(component, bidItems, unit) {
    // composite surface removal is paid as roadway excavation when the AEB has no item for it
    const f = component === COMP ? ((bidItems || []).some(b => b && /COMPOSITE SURFACE/i.test(b.description || '')) ? d => /COMPOSITE SURFACE/.test(d) : ITEM[ROAD]) : ITEM[component], u = s => String(s || '').toUpperCase().replace(/[^A-Z]/g, '').replace(/S$/, ''); if (!f) return null;
    const hit = (bidItems || []).filter(b => b && b.bidItem && f(String(b.description || '').toUpperCase()) && (!unit || !b.unitMeas || u(b.unitMeas) === u(unit)));   // tons and cubic yards can't be compared
    return new Set(hit.map(b => b.bidItem)).size === 1 ? hit[0] : null;
  }
  const api = { isCandidate, bookmarks, readPage, readItems, combine, bidFor, KINDS, NAMES: { BASE, DENSE, OPEN, MILL, MISC, ROAD, HYDRO, DRAIN, BORROW, COMP, POST, MARK } };
  root.FTSums = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
