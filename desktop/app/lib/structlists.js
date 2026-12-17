// FTStruct: read NDOT structure list sheets (Roadway "STRUCTURE LIST", "DRAINAGE STRUCTURE LIST",
// "LIGHTING, AND ITS STRUCTURE LIST", ...) from a plan set PDF's text layer.
//
// A structure list sheet has one quantity column per bid item on the left (the item description written
// sideways, the item number, then a units row: LINFT EACH CUYD ... LS), then NOTE NO., DESCRIPTION and
// STATION TO STATION. Rows sit under "SHEET n" lines (the plan sheet the note is on), sometimes under
// county headers, and the list ends with TOTAL rows.
//
// FTStruct.isCandidate(words)          quick check on FTPlans.pageTextItems words: says "STRUCTURE LIST"?
// FTStruct.readPage(pdfjs, page, p)    one page → { page, sheet, title, kind, columns, rows, totals } or null
// FTStruct.combine(pages)              pages → lists (one per kind/title), with totals checked
// FTStruct.bidKey('623 1820')          '6231820' (to match AEB bid items)
(function (root) {
  'use strict';

  const UNIT_RX = /^(LINFT|LNFT|LIN\.?FT|LF|EACH|EA|SQYD|SY|SQFT|SF|CUYD|CY|CUFT|LS|LUMP|ACRE|AC|POUND|POUNDS|LB|LBS|TON|TONS|MILE|MI|GAL|GALLON|MGAL|HOUR|HR|DAY|DAYS|STA|MFBM|KIP|KG|M2|M3|M|L)$/;
  const NUM_RX = /^\(?-?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?\)?$/;
  const STA_RX = /\d+\+\d{2}/;
  const NOTE_RX = /^[A-Z]{0,4}-?\d{1,3}[A-Z]?$/;
  const KINDS = [
    { kind: 'drainage', label: 'Drainage Structure List', rx: /DRAINAGE/ },
    { kind: 'lighting', label: 'Lighting & ITS Structure List', rx: /LIGHTING|\bITS\b|SIGNAL/ },
    { kind: 'bridge', label: 'Bridge Structure List', rx: /BRIDGE/ },
    { kind: 'roadway', label: 'Roadway Structure List', rx: /ROADWAY|^STRUCTURE LIST$/ },
  ];
  const ORDER = ['roadway', 'drainage', 'lighting', 'bridge', 'other'];

  const bidKey = s => String(s || '').replace(/\D/g, '');
  const fmtItem = s => { const d = bidKey(s); return d.length === 7 ? d.slice(0, 3) + ' ' + d.slice(3) : String(s || '').trim(); };
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const median = a => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };

  function isCandidate(words) {
    const t = words.map(w => w.str).join(' ').toUpperCase();
    return /STRUCTURE\s*LIST/.test(t);
  }

  // Every text item, rotated ones too, split into words with an estimated position.
  // Horizontal words: { s, x0, x1, xc, y, h }; sideways items (any rotation): { s, xc, y0, y1, h }.
  async function pageItems(pdfjs, page) {
    const vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent(), words = [], side = [];
    for (const it of tc.items) {
      const str = (it.str || '').replace(/\s+/g, ' ').trim(); if (!str) continue;
      const m = pdfjs.Util.transform(vp.transform, it.transform);
      const h = Math.hypot(m[2], m[3]) || 8, sx = Math.hypot(m[0], m[1]) || h;
      const len = it.width ? it.width * (sx / (Math.hypot(it.transform[0], it.transform[1]) || sx)) : str.length * h * 0.55;
      if (Math.abs(m[1]) > Math.abs(m[0]) * 0.2) {
        // up vector (normalised) of the glyphs on screen; the text body sits that way from the baseline
        const ux = m[2] / h, dx = m[0] / sx, dy = m[1] / sx;
        const xc = m[4] + ux * h * 0.35, ya = m[5], yb = m[5] + dy * len;
        side.push({ s: str, xc, y0: Math.min(ya, yb), y1: Math.max(ya, yb), h, up: dy < 0 });
        continue;
      }
      const cw = len / Math.max(1, str.length); let pos = 0;
      for (const wd of str.split(' ')) {
        const i = str.indexOf(wd, pos); pos = i + wd.length;
        const x0 = m[4] + i * cw, x1 = m[4] + (i + wd.length) * cw;
        words.push({ s: wd, x0, x1, xc: (x0 + x1) / 2, y: m[5] - h * 0.35, h });
      }
    }
    return { words, side, w: vp.width, h: vp.height };
  }

  // Words → lines (top to bottom), each line's words left to right
  function lines(words) {
    const ws = words.slice().sort((a, b) => a.y - b.y || a.x0 - b.x0), out = [];
    for (const w of ws) {
      const l = out.length && out[out.length - 1];
      if (l && Math.abs(w.y - l.y) < Math.max(2, Math.min(w.h, l.h) * 0.45)) { l.ws.push(w); l.y = (l.y * (l.ws.length - 1) + w.y) / l.ws.length; }
      else out.push({ y: w.y, ws: [w], h: w.h });
    }
    for (const l of out) { l.ws.sort((a, b) => a.x0 - b.x0); l.text = l.ws.map(w => w.s).join(' '); }
    return out;
  }

  // The sheet number in the title block (bottom right): the word after / under "SHEET NO."
  function sheetNo(words, W, H) {
    const corner = words.filter(w => w.x0 > W * 0.6 && (w.y > H * 0.85 || w.y < H * 0.15));
    // "SHEET" followed by "NO." (beside or under it), not a "SHEET 4" line of the table
    const heads = corner.filter(w => /^SHEET$/i.test(w.s) && corner.some(n => /^NO\.?$/i.test(n.s) && Math.abs(n.y - w.y) < w.h * 2.2 && n.x0 > w.x0 - w.h * 3 && n.x0 < w.x1 + w.h * 3));
    for (const head of heads) {
      const cx = (head.x0 + head.x1) / 2;
      const cands = corner.filter(w => w !== head && !/^(NO\.?|SHEET|OF|TOTAL)$/i.test(w.s) && /^[A-Z]{0,4}-?\d{1,4}[A-Z]?(\.\d+)?$/i.test(w.s)
        && w.x1 > head.x0 - head.h * 2 && w.y > head.y - head.h * 0.6 && w.y < head.y + head.h * 4);
      cands.sort((a, b) => (Math.abs(a.y - head.y) + Math.abs(a.xc - cx) / 3) - (Math.abs(b.y - head.y) + Math.abs(b.xc - cx) / 3));
      if (cands.length) return cands[0].s.toUpperCase();
    }
    return '';
  }

  function kindOf(title) {
    const t = title.toUpperCase();
    for (const k of KINDS) if (k.rx.test(t)) return k;
    return { kind: 'other', label: clean(title.replace(/\s+,/g, ',')).replace(/\b(\w)(\w*)/g, (_, a, b) => a + b.toLowerCase()) || 'Structure List' };
  }

  const isQty = s => s === 'LS' || (NUM_RX.test(s) && /\d/.test(s));
  const qtyVal = s => s === 'LS' ? 1 : parseFloat(s.replace(/[(),]/g, ''));

  // ── one page ──
  function readItems(px, p) {
    const { words, side, w: W, h: H } = px;
    const ls = lines(words);
    // title: the "... STRUCTURE LIST" line nearest the top
    const tl = ls.filter(l => /STRUCTURE\s+LIST/i.test(l.text)).sort((a, b) => a.y - b.y)[0];
    if (!tl) return null;
    const ti = tl.ws.findIndex((w, i) => /^STRUCTURE$/i.test(w.s) && /^LIST/i.test((tl.ws[i + 1] || {}).s || ''));
    // words of the title: those right before STRUCTURE LIST with no big gap
    let a = ti; while (a > 0 && tl.ws[a].x0 - tl.ws[a - 1].x1 < tl.h * 1.2 && !/^\d/.test(tl.ws[a - 1].s)) a--;
    const tws = tl.ws.slice(a, ti + 2), tx0 = tws[0].x0, tx1 = tws[tws.length - 1].x1;
    let above = '', ty = tl.y;
    for (const l of ls.filter(l => l.y < tl.y && l.y > tl.y - tl.h * 3.2).sort((p, q) => q.y - p.y)) {
      const ws = l.ws.filter(w => w.x1 > tx0 - tl.h && w.x0 < tx1 + tl.h && w.h > tl.h * 0.7);
      if (!ws.length || ty - l.y > tl.h * 1.8 || !/^[A-Z ,&/]+$/i.test(ws.map(w => w.s).join(' '))) break;
      above = ws.map(w => w.s).join(' ') + ' ' + above; ty = l.y;
    }
    const title = clean(above + ' ' + tws.map(w => w.s).join(' ')).toUpperCase().replace(/[^A-Z ,&]/g, '').trim();

    // units row: a line made mostly of unit words, at least three
    let ur = null;
    for (const l of ls) {
      if (l.y <= tl.y) continue;
      const u = l.ws.filter(w => UNIT_RX.test(w.s.toUpperCase().replace(/[.,:]$/, '')));
      const other = l.ws.filter(w => !UNIT_RX.test(w.s.toUpperCase().replace(/[.,:]$/, '')) && !/^(NOTE|NO\.?|DESCRIPTION|STATION|TO|LOCATION|REMARKS|TOTAL|SHEET|STA\.?)$/i.test(w.s));
      if (u.length >= 3 && u.length >= other.length * 1.5) { ur = { l, u }; break; }
    }
    if (!ur) return null;
    // quantity columns: the unit words left of the first non-unit header word
    let cols = ur.u.map(w => ({ x: w.xc, unit: w.s.toUpperCase().replace(/[.,:]$/, ''), no: '', desc: [] }));
    const firstHead = ur.l.ws.find(w => /^(NOTE|DESCRIPTION|STATION|TOTAL)$/i.test(w.s));
    if (firstHead) cols = cols.filter(c => c.x < firstHead.x0);
    if (cols.length < 2) return null;
    const pitch = median(cols.slice(1).map((c, i) => c.x - cols[i].x)) || 40;
    const nearest = x => { let best = null, bd = pitch * 0.55; for (const c of cols) { const d = Math.abs(c.x - x); if (d < bd) { bd = d; best = c; } } return best; };
    const uy = ur.l.y, headTop = tl.y + tl.h;
    const qLeft = cols[0].x - pitch * 0.55, qRight = cols[cols.length - 1].x + pitch * 0.55;

    // item numbers: across ("623 1820" or "6231820") or sideways, between the title and the units row
    let found = 0;
    for (const l of ls) {
      if (l.y <= headTop - 2 || l.y >= uy - 1) continue;
      const ws = l.ws.filter(w => w.xc > qLeft && w.xc < qRight);
      for (let i = 0; i < ws.length; i++) {
        let s = ws[i].s, x0 = ws[i].x0, x1 = ws[i].x1;
        if (/^\d{3}$/.test(s) && ws[i + 1] && /^\d{4}$/.test(ws[i + 1].s)) { x1 = ws[i + 1].x1; s += ' ' + ws[i + 1].s; i++; }
        if (!/^\d{3} ?\d{4}$/.test(s)) continue;
        const c = nearest((x0 + x1) / 2); if (c && !c.no) { c.no = fmtItem(s); found++; }
      }
    }
    const sideHead = side.filter(s => s.y1 > headTop - 4 && s.y0 < uy && s.xc > qLeft && s.xc < qRight);
    for (const s of sideHead) {
      const m = s.s.match(/\b(\d{3}) ?(\d{4})\b/);
      const c = nearest(s.xc); if (!c) continue;
      let rest = s.s;
      if (m) { if (!c.no) { c.no = m[1] + ' ' + m[2]; found++; } rest = s.s.replace(m[0], ''); }
      rest = clean(rest);
      if (rest && !UNIT_RX.test(rest.toUpperCase())) c.desc.push({ t: rest, x: s.xc, y: s.up ? s.y1 : s.y0 });
    }
    if (found < Math.min(3, cols.length)) return null;
    // across descriptions (wide columns): other words in the header band, above the item number
    for (const l of ls) {
      if (l.y <= headTop || l.y >= uy - 1) continue;
      for (const w of l.ws) {
        if (w.xc < qLeft || w.xc > qRight || /^\d{3,7}$/.test(w.s) || UNIT_RX.test(w.s.toUpperCase())) continue;
        const c = nearest(w.xc); if (c) c.desc.push({ t: w.s, x: w.x0, y: l.y, across: true });
      }
    }
    for (const c of cols) {
      const across = c.desc.filter(d => d.across), sd = c.desc.filter(d => !d.across);
      // sideways: first line is the one furthest from the text's "up" side (left for text reading upwards)
      sd.sort((a, b) => a.x - b.x || b.y - a.y);
      across.sort((a, b) => a.y - b.y || a.x - b.x);
      c.desc = clean((sd.length >= across.length ? sd : across).map(d => d.t).join(' '));
    }

    // right-hand headers
    const headWords = ls.filter(l => l.y > headTop && l.y <= uy + 2).flatMap(l => l.ws);
    const hd = rx => headWords.filter(w => rx.test(w.s)).sort((a, b) => b.y - a.y)[0];
    const hNote = hd(/^NOTE$/i), hDesc = hd(/^DESCRIPTION$/i), hSta = hd(/^STATION$/i) || hd(/^LOCATION$/i);
    // right edge: the last header word on the units row, plus a little (keeps the title block out)
    const lastHead = ur.l.ws[ur.l.ws.length - 1];
    const right = Math.max(lastHead.x1, hSta ? hSta.x1 : 0) + Math.max(120, W * 0.08);
    let staLeft = hSta ? (hDesc ? (hDesc.x1 + hSta.x0) / 2 : hSta.x0 - 40) : Infinity;
    const sheetLabel = sheetNo(words, W, H);

    // ── rows ──
    // pass 1: split each body line into quantities, note and text
    const body = ls.filter(l => l.y > uy + 2).map(l => ({ ...l, ws: l.ws.filter(w => w.x0 >= qLeft - 4 && w.x1 <= right) })).filter(l => l.ws.length);
    const prep = [];
    let noteX = hNote ? hNote.x0 : null;
    for (const l of body) {
      const q = {}, rest = [];
      for (const w of l.ws) {
        if (w.xc < qRight && isQty(w.s)) { const c = nearest(w.xc); if (c) { q[cols.indexOf(c)] = w.s; continue; } }
        if (w.xc < qRight && w.x1 < qRight) continue;          // stray marks in the quantity columns
        rest.push(w);
      }
      let note = '';
      const w0 = rest[0];
      if (w0 && NOTE_RX.test(w0.s.toUpperCase()) && w0.xc < staLeft) {
        const gap = rest[1] ? rest[1].x0 - w0.x1 : Infinity;
        const atNote = noteX === null ? true : Math.abs(w0.x0 - noteX) < Math.max(30, pitch * 1.2);
        if (gap > w0.h * 1.2 && atNote) { note = w0.s.toUpperCase(); if (noteX === null && hDesc) noteX = w0.x0; }
      }
      prep.push({ l, q, rest, note, text: (note ? rest.slice(1) : rest) });
    }
    // where the description starts (left-aligned after the note) and where the station column starts:
    // station text is left-aligned in its own column, so its first words line up; stations written inside
    // the description don't
    const isStaStart = (ws, i) => STA_RX.test(ws[i].s) || (/^["'\u201c\u2018]?[A-Z0-9]{1,4}["'\u201d\u2019]$/i.test(ws[i].s) && ws[i + 1] && STA_RX.test(ws[i + 1].s));
    const descLeft = median(prep.filter(x => x.note && x.text.length && !isStaStart(x.text, 0)).map(x => x.text[0].x0)) || (hDesc ? hDesc.x0 - 100 : qRight);
    const bins = new Map();
    for (const x of prep) for (let i = 0; i < x.text.length; i++) {
      const w = x.text[i];
      if (w.x0 < descLeft + w.h * 3 || !isStaStart(x.text, i)) continue;
      if (i > 0 && isStaStart(x.text, i - 1)) continue;
      const k = Math.round(w.x0 / 3); bins.set(k, (bins.get(k) || 0) + 1);
    }
    let staCol = Infinity, best = 0;
    for (const [k, n] of bins) if (n > best || (n === best && k * 3 > staCol)) { best = n; staCol = k * 3; }
    if (best >= 2) staLeft = staCol - 3;

    // pass 2: rows
    const rows = [], totals = [];
    let sheet = '', county = '', group = '', last = null, seq = 0, seen = false;
    for (const [xi, x] of prep.entries()) {
      const { q, rest, note } = x;
      let text = clean(x.text.map(w => w.s).join(' '));
      const T = clean(rest.map(w => w.s).join(' ')).toUpperCase(), nq = Object.keys(q).length;
      seq++;
      if (!nq && !T) continue;
      if (/USE\s+TOTAL/.test(T) || /^\*/.test(T)) continue;
      const tm = T.match(/(?:\b[A-Z]+\s+COUNTY\s+(?:AND\s+[A-Z]+\s+COUNTY\s+)?)?\bTOTALS?\b.*$/);
      if (tm && nq) {
        totals.push({ label: rest.map(w => w.s).join(' ').slice(T.indexOf(tm[0])).trim(), county: (tm[0].match(/^([A-Z]+)\s+COUNTY\b/) || [])[1] || '', q: mapQ(q, cols), seq });
        last = null; continue;
      }
      // a "... COUNTY TOTAL" label with no quantities: the rest of the line is ordinary text
      let ws = x.text;
      if (tm) { const cut = T.indexOf(tm[0]); let n = 0; ws = ws.filter(w => { const at = n; n += w.s.length + 1; return at < cut; }); text = clean(ws.map(w => w.s).join(' ')); if (!text) continue; }
      if (!nq && !note) {
        const sm = T.match(/^SHEETS?\s+(?:NO\.?\s*)?([A-Z]{0,4}-?\d{1,4}[A-Z]?)\b/);
        if (sm && rest.length <= 4) { sheet = sm[1]; group = ''; last = null; seen = true; continue; }
        const cm = T.match(/^([A-Z .'-]+?)\s+COUNTY$/);
        if (cm) { county = cm[1].trim(); group = ''; sheet = ''; last = null; seen = true; continue; }
        // a short centred heading in the description column ("LIGHTING", "ITS"): groups the notes below it
        if (ws.length <= 3 && !/\d/.test(text) && !/[.,;:)]$/.test(text) && ws[0].x0 > descLeft + ws[0].h * 3 && ws[0].xc < staLeft && prep[xi + 1] && (prep[xi + 1].note || /^SHEET|COUNTY$/i.test(clean(prep[xi + 1].rest.map(w => w.s).join(' '))))) {
          group = text; last = null; seen = true; continue;
        }
      }
      const dws = [], sws = [];
      let inSta = false;
      for (let i = 0; i < ws.length; i++) {
        const w = ws[i];
        if (!inSta && w.x0 >= staLeft - 1) inSta = true;
        else if (!inSta && staLeft === Infinity && isStaStart(ws, i)) inSta = true;
        (inSta ? sws : dws).push(w.s);
      }
      const desc = clean(dws.join(' ')), sta = clean(sws.join(' '));
      if (note || (desc && nq)) {
        last = { sheet, county, group, note, desc, sta, q: mapQ(q, cols), page: p, listSheet: sheetLabel, seq, ...(seen ? {} : { cont: true }) };
        rows.push(last);
      } else if (last) {
        if (desc) last.desc = clean(last.desc + ' ' + desc);
        // a second station line: "LE" 99+45 / "LE" 106+76 reads as "LE" 99+45 to "LE" 106+76
        if (sta) last.sta = clean(last.sta + (last.sta && STA_RX.test(last.sta) && !/\bTO$/i.test(last.sta) && isStaStart(sws.map(s => ({ s })), 0) ? ' to ' : ' ') + sta);
        const mq = mapQ(q, cols);
        for (const k in mq) last.q[k] = last.q[k] ? addQ(last.q[k], mq[k]) : mq[k];
      }
    }
    if (!rows.length) return null;
    const k = kindOf(title);
    return {
      page: p, sheet: sheetLabel, title, kind: k.kind, label: k.label,
      columns: cols.map((c, i) => ({ key: c.no ? bidKey(c.no) : `p${p}c${i}`, no: c.no, desc: c.desc, unit: c.unit })),
      rows: rows.map(r => ({ ...r, q: keyQ(r.q, cols, p) })),
      totals: totals.map(t => ({ ...t, q: keyQ(t.q, cols, p) })),
    };
  }
  function mapQ(q, cols) { const o = {}; for (const i in q) o[i] = { s: q[i], v: qtyVal(q[i]) }; return o; }
  function addQ(a, b) { return { s: a.s === 'LS' ? 'LS' : String(+(a.v + b.v).toFixed(4)), v: a.v + b.v }; }
  function keyQ(q, cols, p) {
    const o = {};
    for (const i in q) {
      const c = cols[i], k = c.no ? bidKey(c.no) : `p${p}c${i}`, v = q[i].s === 'LS' ? 'LS' : q[i].v;
      // the same bid item in two columns: add them up
      o[k] = o[k] === undefined ? v : v === 'LS' || o[k] === 'LS' ? 'LS' : +(o[k] + v).toFixed(4);
    }
    return o;
  }

  async function readPage(pdfjs, page, p) { return readItems(await pageItems(pdfjs, page), p); }

  // ── pages → lists ──
  function combine(pages) {
    const by = new Map();
    for (const pg of pages) {
      if (!pg) continue;
      const key = pg.kind === 'other' ? 'other:' + pg.title : pg.kind;
      if (!by.has(key)) by.set(key, { kind: pg.kind, label: pg.label, title: pg.title, pages: [], items: [], rows: [], totals: [], warnings: [] });
      const L = by.get(key);
      L.pages.push({ page: pg.page, sheet: pg.sheet });
      for (const c of pg.columns) {
        const ex = L.items.find(i => i.key === c.key);
        if (!ex) L.items.push({ key: c.key, no: c.no, desc: c.desc, unit: c.unit });
        else { if (!ex.desc && c.desc) ex.desc = c.desc; if (!ex.unit && c.unit) ex.unit = c.unit; }
      }
      // a page that goes on from the one before ("SHEET 12" rows with no heading yet) keeps its sheet / county / group
      for (const r0 of pg.rows) {
        const { cont, ...r } = r0, cur = L.cur || {};
        if (cont) { if (!r.sheet) r.sheet = cur.sheet || ''; if (!r.group) r.group = cur.group || ''; }
        if (!r.county && cur.county && !pg.rows.some(x => x.county)) r.county = cur.county;   // the county goes on until the next county heading
        L.cur = { sheet: r.sheet, county: r.county, group: r.group };
        L.rows.push({ id: '', ...r });
      }
      pg.totals.forEach(t => L.totals.push({ ...t, page: pg.page }));
    }
    const lists = [...by.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    for (const L of lists) {
      delete L.cur;
      L.rows.forEach((r, i) => { r.id = L.kind + '_' + (i + 1); });
      checkTotals(L);
      L.rows.forEach(r => { delete r.seq; }); L.totals.forEach(t => { delete t.seq; });
    }
    return lists;
  }
  const num = v => v === 'LS' ? 1 : +v || 0;
  function sumRows(rows, key) { return rows.reduce((s, r) => s + (r.q[key] !== undefined ? num(r.q[key]) : 0), 0); }
  // Totals on the sheets vs the rows read. A total may cover: its county's rows, the rows since the total before
  // it, the rows with no county, its page, or the whole list. Mismatches are warnings, not errors.
  // A county total that matches the rows since the last total names the county of those rows when they have none.
  function checkTotals(L) {
    L.ok = 0;
    const before = (a, b) => a.page < b.page || (a.page === b.page && (a.seq || 0) < (b.seq || 0));
    let prev = null;
    for (const t of L.totals) {
      const C = t.county.toUpperCase();
      const seg = L.rows.filter(r => (!prev || before(prev, r)) && before(r, t));
      const pools = [seg, L.rows.filter(r => r.county.toUpperCase() === C && C), L.rows.filter(r => !r.county), L.rows.filter(r => r.page === t.page), L.rows];
      let segOk = true;
      for (const key in t.q) {
        const want = num(t.q[key]);
        const sums = pools.map(rs => sumRows(rs, key));
        // a lump sum total (LS) only says the item is used
        // totals are often rounded: 19.66 shows as 20
        const dec = (String(t.q[key]).split('.')[1] || '').length, tol = Math.max(0.01, 0.5 * Math.pow(10, -dec)) + 1e-9;
        const hit = sums.map(s => t.q[key] === 'LS' ? s > 0 : Math.abs(s - want) <= tol);
        if (!hit[0]) segOk = false;
        if (hit.some(Boolean)) { L.ok++; continue; }
        const it = L.items.find(i => i.key === key);
        const near = C && pools[1].length ? sums[1] : seg.length ? sums[0] : sums[4];
        L.warnings.push(`${t.label} (page ${t.page}): ${it && it.no ? it.no : 'a column'} shows ${t.q[key]}, the notes read add up to ${+near.toFixed(3)}`);
      }
      if (C && segOk && seg.length && seg.every(r => !r.county) && !/\bAND\b/.test(t.label.toUpperCase())) seg.forEach(r => { r.county = t.county; });
      prev = t;
    }
  }

  // Quantity per bid item over all lists (for comparing with the AEB)
  function itemTotals(lists) {
    const out = new Map();
    for (const L of lists) for (const it of L.items) {
      if (!out.has(it.key)) out.set(it.key, { key: it.key, no: it.no, desc: it.desc, unit: it.unit, qty: 0, lists: [], rows: 0 });
      const o = out.get(it.key);
      if (!o.desc && it.desc) o.desc = it.desc;
      if (!o.lists.includes(L.label)) o.lists.push(L.label);
      for (const r of L.rows) if (r.q[it.key] !== undefined) { o.qty += num(r.q[it.key]); o.rows++; }
    }
    return [...out.values()];
  }

  const api = { isCandidate, pageItems, lines, readItems, readPage, combine, itemTotals, bidKey, fmtItem, kindOf, KINDS, ORDER };
  root.FTStruct = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
