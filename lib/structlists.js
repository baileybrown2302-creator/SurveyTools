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
//
// Bridge / structure plans have no structure list. Their sheets carry QUANTITIES tables instead (ITEM NO., ITEM
// DESCRIPTION, UNIT, QUANTITY, or one quantity column per structure), and striping sheets have a "<structure>
// SUMMARY TOTALS" table for each bridge. Both become the 'bridge' list: one row per structure.
// FTStruct.isBridgeCandidate(words)    quick check: a bid item quantity table on the page?
// FTStruct.readTitleBlock(pdfjs, page, p)  { page, sheet, no, title } of a structure plan sheet, or null
// FTStruct.combine(pages, titles)      titles (from readTitleBlock) name the structures and list their sheets
(function (root) {
  'use strict';

  const UNIT_RX = /^(LINFT|LNFT|LIN\.?FT|LF|EACH|EA|SQYD|SY|SQFT|SF|CUYD|CY|CUFT|LS|LUMP|ACRE|AC|POUND|POUNDS|LB|LBS|TON|TONS|MILE|MI|GAL|GALLON|MGAL|HOUR|HR|DAY|DAYS|STA|MFBM|KIP|KG|M2|M3|M|L)$/;
  const NUM_RX = /^\(?-?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?\)?$/;
  const STA_RX = /\d+\+\d{2}/;
  const NOTE_RX = /^[A-Z]{0,4}-?\d{1,3}[A-Z]?$/;
  // The SLI list's title changes with the work in it: any mix and order of signals, lighting and ITS
  const SLI_RX = /\bLIGHT(S|ING)?\b|LUMINAIRE|SIGNAL|\bITS\b|\bI T S\b|INTELLIGENT|TRANSPORTATION SYSTEM|\bSLI\b|\bS L I\b|ELECTRICAL|FIBER OPTIC/;
  const SLI_NOTE = /^(LT|LTG|ITS|SIG|SG|TS|SLI)-?\d/i;
  const KINDS = [
    { kind: 'drainage', label: 'Drainage Structure List', rx: /DRAINAGE/ },
    { kind: 'lighting', label: 'Lighting & ITS Structure List', rx: SLI_RX },
    { kind: 'bridge', label: 'Bridge Structure List', rx: /BRIDGE/ },
    { kind: 'roadway', label: 'Roadway Structure List', rx: /ROADWAY|^STRUCTURES? LIST$/ },
  ];
  const ORDER = ['roadway', 'drainage', 'sign', 'striping', 'lighting', 'bridge', 'other'];   // sign, striping: lib/signsheets.js

  const bidKey = s => String(s || '').replace(/\D/g, '');
  const fmtItem = s => { const d = bidKey(s); return d.length === 7 ? d.slice(0, 3) + ' ' + d.slice(3) : String(s || '').trim(); };
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const median = a => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };

  function isCandidate(words) {
    const t = words.map(w => w.str).join(' ').toUpperCase();
    return /STRUCTURES?\s*LIST/.test(t);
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
        && w.x1 > head.x0 - head.h * 2 && w.y > head.y - head.h * 0.6 && w.y < head.y + head.h * 6);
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
    const tl = ls.filter(l => /STRUCTURES?\s+LIST/i.test(l.text)).sort((a, b) => a.y - b.y)[0];
    if (!tl) return null;
    const ti = tl.ws.findIndex((w, i) => /^STRUCTURES?$/i.test(w.s) && /^LIST/i.test((tl.ws[i + 1] || {}).s || ''));
    // words of the title: those right before STRUCTURE LIST with no big gap
    let a = ti; while (a > 0 && tl.ws[a].x0 - tl.ws[a - 1].x1 < tl.h * 1.2 && !/^\d/.test(tl.ws[a - 1].s)) a--;
    const tws = tl.ws.slice(a, ti + 2), tx0 = tws[0].x0, tx1 = tws[tws.length - 1].x1;
    // the words of a line that sit over (or under) the title, with their neighbors: a longer line sticks out on both sides
    const near = l => {
      const ws = l.ws.filter(w => w.h > tl.h * 0.7), on = ws.map((w, i) => w.x1 > tx0 - tl.h && w.x0 < tx1 + tl.h ? i : -1).filter(i => i >= 0);
      if (!on.length) return [];
      let f = on[0], t = on[on.length - 1];
      while (f > 0 && ws[f].x0 - ws[f - 1].x1 < tl.h * 1.2) f--;
      while (t < ws.length - 1 && ws[t + 1].x0 - ws[t].x1 < tl.h * 1.2) t++;
      return ws.slice(f, t + 1);
    };
    const text = ws => ws.map(w => w.s).join(' '), TITLE = /^[A-Z ,&/.()\-\u2013]+$/i;
    let above = '', ty = tl.y;
    for (const l of ls.filter(l => l.y < tl.y && l.y > tl.y - tl.h * 6.5).sort((p, q) => q.y - p.y)) {
      const ws = near(l);
      if (!ws.length || ty - l.y > tl.h * 1.8 || !TITLE.test(text(ws))) break;
      above = text(ws) + ' ' + above; ty = l.y;
    }
    const letters = t => clean(t.toUpperCase().replace(/[/\-\u2013]/g, ' ').replace(/[^A-Z ,&]/g, ''));
    let title = letters(above + ' ' + text(tws));
    // "STRUCTURE LIST - ITS", or "(LIGHTING AND SIGNALS)" on the line below: only when it says which list it is
    if (/^STRUCTURES? LIST$/.test(title)) {
      const after = []; for (let i = ti + 2; i < tl.ws.length && tl.ws[i].x0 - tl.ws[i - 1].x1 < tl.h * 1.2 && tl.ws[i].h > tl.h * 0.7; i++) after.push(tl.ws[i]);
      const under = ls.filter(l => l.y > tl.y && l.y - tl.y <= tl.h * 1.8).sort((a, b) => a.y - b.y)[0], uw = under ? near(under) : [];
      const more = [letters(text(after)), TITLE.test(text(uw)) ? letters(text(uw)) : ''].find(t => t && (SLI_RX.test(t) || /DRAINAGE/.test(t)));
      if (more) title = more + ' ' + title;
    }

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
    let sheet = '', county = '', group = '', last = null, lastTot = null, seq = 0, seen = false;
    for (const [xi, x] of prep.entries()) {
      const { q, rest, note } = x;
      let text = clean(x.text.map(w => w.s).join(' '));
      const T = clean(rest.map(w => w.s).join(' ')).toUpperCase(), nq = Object.keys(q).length;
      seq++;
      if (!nq && !T) continue;
      // "USE TOTAL": the total to order and pay from, with the boost of the sheet's footnote. It belongs to the TOTAL row above it
      if (/USE\s+TOTAL/.test(T) && nq) {
        if (!lastTot) totals.push(lastTot = { label: 'USE TOTAL', county: '', q: {}, seq });
        lastTot.use = mapQ(q, cols); lastTot = last = null; continue;
      }
      if (/USE\s+TOTAL/.test(T) || /^\*/.test(T)) continue;
      const tm = T.match(/(?:\b[A-Z]+\s+COUNTY\s+(?:AND\s+[A-Z]+\s+COUNTY\s+)?)?\bTOTALS?\b.*$/);
      if (tm && nq) {
        totals.push(lastTot = { label: rest.map(w => w.s).join(' ').slice(T.indexOf(tm[0])).trim(), county: (tm[0].match(/^([A-Z]+)\s+COUNTY\b/) || [])[1] || '', q: mapQ(q, cols), seq });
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
        rows.push(last); lastTot = null;
      } else if (last) {
        if (desc) last.desc = clean(last.desc + ' ' + desc);
        // a second station line: "LE" 99+45 / "LE" 106+76 reads as "LE" 99+45 to "LE" 106+76
        if (sta) last.sta = clean(last.sta + (last.sta && STA_RX.test(last.sta) && !/\bTO$/i.test(last.sta) && isStaStart(sws.map(s => ({ s })), 0) ? ' to ' : ' ') + sta);
        const mq = mapQ(q, cols);
        for (const k in mq) last.q[k] = last.q[k] ? addQ(last.q[k], mq[k]) : mq[k];
      }
    }
    if (!rows.length) return null;
    let k = kindOf(title);
    // a list titled just "STRUCTURE LIST" whose notes are the SLI sheets (LT03, ITS05) or sit under LIGHTING / ITS / SIGNALS headings
    if (/^STRUCTURES? LIST$/.test(title) && rows.filter(r => SLI_NOTE.test(r.note) || SLI_RX.test((r.group || '').toUpperCase())).length > rows.length / 2) k = KINDS.find(x => x.kind === 'lighting');
    return {
      page: p, sheet: sheetLabel, title, kind: k.kind, label: k.label,
      columns: cols.map((c, i) => ({ key: c.no ? bidKey(c.no) : `p${p}c${i}`, no: c.no, desc: c.desc, unit: c.unit })),
      rows: rows.map(r => ({ ...r, q: keyQ(r.q, cols, p) })),
      totals: totals.map(t => ({ ...t, q: keyQ(t.q, cols, p), ...(t.use ? { use: keyQ(t.use, cols, p) } : {}) })),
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

  // ── bridge / structure plans: quantity tables ──
  // Structure numbers: I-9002, H-9003, G-9001, G9001S, G-9001 N&S. Interstate routes look the same (I-80, I-580).
  const STR_RX = /^([A-Z])-?(\d{2,4})([A-Z]{0,2})$/;
  const ROUTE_RX = /^(I-?(11|15|80|215|515|580)|(US|SR|NV|FR)-?\d+)$/;
  function structNo(s) {
    const t = String(s || '').toUpperCase().replace(/[,;:.()]+$/, '').replace(/^\(/, '');
    const m = ROUTE_RX.test(t) ? null : t.match(STR_RX);
    return m ? `${m[1]}-${m[2]}${m[3]}` : '';
  }
  // The letter in front is the owner / system and sheets of one set can disagree (I-9002 / H-9002): match by number
  const structKey = no => String(no).replace(/^[A-Z]+-/, '');
  const structBase = no => (String(no).match(/\d+/) || [''])[0];
  const ITEM_RX = /^\d{3}$/, ITEM7_RX = /^\d{7}$/;

  function isBridgeCandidate(words) {
    const t = words.map(w => w.str).join(' ').toUpperCase();
    return /\b(ITEM NO\.?|BID ITEM)\b/.test(t) && /\bUNIT\b/.test(t) && /\b\d{3} ?\d{4}\b/.test(t) && /\b(QUANTITY|QUANTITIES|QTY|TOTAL)\b/.test(t);
  }

  // Does the page name a structure at all? (cheap: before reading its title block)
  function isBridgeSheet(words) { return words.some(w => w.str.split(' ').some(s => structNo(s))) && words.some(w => /DEPARTMENT/i.test(w.str)); }

  // Title block of a structure plan sheet (bottom right): the lines between DEPARTMENT OF TRANSPORTATION and the
  // structure number → { sheet, no: 'G-9001', label: 'G-9001 N&S', title }. no is '' when the sheet names no structure.
  function titleBlockOf(px) {
    const { words, w: W, h: H } = px, sheet = sheetNo(words, W, H);
    const dept = words.filter(w => /^DEPARTMENT$/i.test(w.s) && w.x0 > W * 0.7 && w.y > H * 0.7).sort((a, b) => b.y - a.y)[0];
    if (!dept) return { sheet, no: '', label: '', title: '' };
    const ls = lines(words.filter(w => w.x0 > dept.x0 - dept.h * 7 && w.y > dept.y + dept.h * 0.8));
    let at = -1, no = '', label = '';
    ls.forEach((l, i) => {
      const j = l.ws.findIndex(w => structNo(w.s)); if (j < 0) return;
      const rest = l.ws.slice(j).map(w => w.s);
      // the number stands alone at the end of the block ("G-9001 N&S"), not inside a title line
      if (j > 0 || rest.length > 2 || (rest[1] && !/^[NSEWLR](\s*&\s*[NSEWLR])?$/i.test(rest[1]))) return;
      at = i; no = structNo(rest[0]); label = [no, ...rest.slice(1)].join(' ').toUpperCase();
    });
    const title = clean(ls.slice(0, at < 0 ? 4 : at).map(l => l.text).filter(t => /[A-Z0-9]/i.test(t)).join(' '));
    return { sheet, no, label, title };
  }
  async function readTitleBlock(pdfjs, page, p) { const t = titleBlockOf(await pageItems(pdfjs, page)); return t.no ? { page: p, ...t } : null; }

  // Every bid item quantity table on the page → [{ caption, cols: [{ no, total }], rows: [{ no, desc, unit, q: [] }] }]
  function quantityTables(px) {
    const ls = lines(px.words), out = [];
    const heads = [];
    for (const l of ls) for (const [i, u] of l.ws.entries()) {
      if (!/^UNITS?$/i.test(u.s)) continue;
      // back to the ITEM word that starts this table's header ("ITEM NO. ... ITEM DESCRIPTION", "BID ITEM DESCRIPTION")
      let d = i - 1; while (d >= 0 && !/^DESCRIPTION$/i.test(l.ws[d].s)) d--;
      if (d < 1 || i - d > 1) continue;
      let k = d - 1; if (/^ITEM$/i.test(l.ws[k].s) && k > 0 && /^(NO\.?|NUMBER)$/i.test(l.ws[k - 1].s)) k--;
      const dw = l.ws[k + 1];                                   // where the description column's header starts
      if (/^(NO\.?|NUMBER)$/i.test(l.ws[k].s)) k--;
      if (k < 0 || !/^ITEM$/i.test(l.ws[k].s)) continue;
      if (k > 0 && /^BID$/i.test(l.ws[k - 1].s)) k--;
      // quantity headers: the words to the right, up to the next table's header or a wide gap
      const q = [];
      for (let j = i + 1; j < l.ws.length; j++) {
        const w = l.ws[j], S = w.s.toUpperCase();
        if (/^(BID|ITEM|SHEET)$/.test(S)) break;
        if (/^(QTY\.?|QUANTITY|QUANTITIES)$/.test(S) && q.length && q[q.length - 1].no && !q[q.length - 1].done) { q[q.length - 1].x1 = w.x1; q[q.length - 1].done = true; continue; }
        if (/^TOTALS?$/.test(S)) q.push({ x0: w.x0, x1: w.x1, no: '', total: true });
        else if (/^(QTY\.?|QUANTITY|QUANTITIES)$/.test(S)) q.push({ x0: w.x0, x1: w.x1, no: '', total: false });
        else if (structNo(S)) q.push({ x0: w.x0, x1: w.x1, no: structNo(S), total: false });
        else break;
      }
      if (q.length) heads.push({ y: l.y, h: l.h, x0: l.ws[k].x0, xd: dw.x0, u, q });
    }
    for (const hd of heads) {
      const gap = hd.q.length > 1 ? (hd.q[hd.q.length - 1].x1 - hd.q[0].x1) / (hd.q.length - 1) : 0;
      const right = hd.q[hd.q.length - 1].x1 + hd.h * 4, left = hd.x0 - hd.h * 4;
      // the next table's header under this one ends it
      const next = Math.min(Infinity, ...heads.filter(o => o !== hd && o.y > hd.y + hd.h && o.x0 < right && o.q[o.q.length - 1].x1 > left).map(o => o.y));
      const body = lines(px.words.filter(w => w.y > hd.y + hd.h * 0.8 && w.y < next && w.x0 >= left && w.x1 <= right));
      const rows = []; let last = hd.y, lost = 0;
      for (const l of body) {
        const pitch = rows.length > 1 ? rows[rows.length - 1].y - rows[rows.length - 2].y : l.h * 3;
        if (l.y - last > Math.max(l.h * 6, pitch * 2.6)) break;
        const ws = l.ws; let no = '', n = 0;
        if (ITEM7_RX.test(ws[0].s)) { no = ws[0].s; n = 1; }
        else if (ITEM_RX.test(ws[0].s) && ws[1] && /^\d{4}$/.test(ws[1].s)) { no = ws[0].s + ws[1].s; n = 2; }
        if (!no || ws[0].x0 > hd.xd) {
          // a second line of the description; anything else a couple of times over is the end of the table
          if (rows.length && l.y - last < l.h * 2.2 && ws[0].x0 >= hd.xd - l.h && ws[ws.length - 1].x1 < hd.u.x0) { rows[rows.length - 1].desc += ' ' + l.text; last = l.y; continue; }
          if (rows.length && ++lost > 1) break;
          continue;
        }
        let e = ws.length; const q = hd.q.map(() => undefined);
        while (e > n && (isQty(ws[e - 1].s.toUpperCase()) || /^[-\u2013\u2014]+$/.test(ws[e - 1].s)) && ws[e - 1].x1 > hd.u.x1) {
          const w = ws[e - 1]; let c = 0, bd = Infinity;
          hd.q.forEach((h, j) => { const dd = Math.min(Math.abs(h.x1 - w.x1), Math.abs((h.x0 + h.x1) / 2 - w.xc)); if (dd < bd) { bd = dd; c = j; } });
          if (gap && bd > gap * 0.7) break;
          q[c] = /\d|LS/i.test(w.s) ? (w.s.toUpperCase() === 'LS' ? 'LS' : qtyVal(w.s)) : '-';
          e--;
        }
        const uw = ws[e - 1], unit = uw && uw.s.toUpperCase().replace(/[.,]/g, '');
        if (e - 1 > n && (UNIT_RX.test(unit) || uw.x1 > hd.u.x0 - hd.h * 6)) e--;
        rows.push({ no, desc: clean(ws.slice(n, e).map(w => w.s).join(' ')), unit: ws[e] === uw ? unit : '', q, y: l.y }); last = l.y;
      }
      if (!rows.length) continue;
      // the caption: the nearest line above the header, over the table
      const cap = ls.filter(l => l.y < hd.y - hd.h * 0.8 && l.y > hd.y - hd.h * 7).map(l => l.ws.filter(w => w.x1 > left && w.x0 < right)).filter(ws => ws.length && /QUANTIT|SUMMARY|TOTAL/i.test(ws.map(w => w.s).join(' '))).pop() || [];
      out.push({ caption: clean(cap.map(w => w.s).join(' ')).toUpperCase(), capNo: cap.map(w => structNo(w.s)).find(Boolean) || '', cols: hd.q.map(({ no, total }) => ({ no, total })), rows });
    }
    return out;
  }

  // A sheet's quantity tables → a page of the 'bridge' list ({ structs: [{ no, items }] }) or null when no structure is named
  function readBridge(px, p) {
    const tables = quantityTables(px); if (!tables.length) return null;
    const tb = titleBlockOf(px), structs = [], columns = new Map(), warnings = [], notes = []; let ok = 0;
    const totals = [], tag = `page ${p}`;
    const put = (no, name, r, v) => {
      if (v === undefined) return;
      if (v === '-') { notes.push(`${no} (${tag}): ${fmtItem(r.no)} ${r.desc} has no quantity on the sheet, saved as 0`); v = 0; }
      else if (v === 0) return;                               // a 0 in one structure's column: not used there
      let s = structs.find(x => x.no === no); if (!s) structs.push(s = { no, name, q: {} });
      s.q[r.no] = s.q[r.no] === undefined ? v : v === 'LS' || s.q[r.no] === 'LS' ? 'LS' : +(s.q[r.no] + v).toFixed(4);
      if (!columns.has(r.no)) columns.set(r.no, { key: r.no, no: fmtItem(r.no), desc: r.desc, unit: r.unit });
    };
    for (const t of tables) {
      const per = t.cols.filter(c => c.no);
      if (per.length) {
        const ti = t.cols.findIndex(c => c.total);
        for (const r of t.rows) {
          let sum = 0;
          t.cols.forEach((c, i) => { if (c.no) { put(c.no, '', r, r.q[i]); sum += r.q[i] === 'LS' ? 1 : +r.q[i] || 0; } });
          if (ti < 0 || typeof r.q[ti] !== 'number') continue;
          // each column is rounded by itself, so the total can be off by one unit in the last place
          const dec = Math.max(...r.q.map(v => (String(v).split('.')[1] || '').length));
          if (Math.abs(sum - r.q[ti]) <= 0.5 * (per.length + 1) * Math.pow(10, -dec) + 1e-9) ok++;
          else warnings.push(`${tag}: ${fmtItem(r.no)} shows a total of ${r.q[ti]}, the structures read add up to ${+sum.toFixed(3)}`);
        }
        continue;
      }
      const last = t.cols.length - 1, no = t.capNo || (/BRIDGE TOTAL|GRAND|ALL STRUCTURES|TOTAL SUMMARY/.test(t.caption) ? '' : tb.no);
      if (no) t.rows.forEach(r => put(no, '', r, r.q[last])); else totals.push(t);
    }
    if (!structs.length) return null;
    // "VARIOUS BRIDGE TOTAL SUMMARY": all the structures of this sheet together
    for (const t of totals) if (/SUMMARY|TOTAL/.test(t.caption)) for (const r of t.rows) {
      const want = r.q[r.q.length - 1]; if (typeof want !== 'number') continue;
      const sum = structs.reduce((s, x) => s + num(x.q[r.no]), 0);
      if (Math.abs(sum - want) <= 0.011) ok++;
      else warnings.push(`${t.caption} (${tag}): ${fmtItem(r.no)} shows ${want}, the structures read add up to ${+sum.toFixed(3)}`);
    }
    return { page: p, sheet: tb.sheet, title: 'BRIDGE STRUCTURES', kind: 'bridge', label: 'Bridge Structure List', columns: [...columns.values()],
      structs, tb, ok, warnings, notes, rows: structs, totals: [] };
  }

  // ['B101', 'B102', 'B103', 'ST1'] → 'B101 to B103, ST1'
  function sheetRanges(sheets) {
    const out = [];
    for (const s of new Set(sheets.filter(Boolean))) {
      const pre = s.replace(/\d.*$/, ''), n = parseInt(s.slice(pre.length), 10), l = out[out.length - 1];
      if (l && l.pre === pre && n === l.n + 1) { l.b = s; l.n = n; } else out.push({ pre, n, a: s, b: s });
    }
    return out.map(o => o.a === o.b ? o.a : `${o.a} to ${o.b}`).join(', ');
  }

  // Bridge pages → one row per structure in the 'bridge' list L, in plan order, with the bid items of every sheet
  function addStructs(L, pages, titles) {
    const by = new Map(), tbs = (titles || []).slice();
    for (const pg of pages) if (pg.tb.no && !tbs.some(t => t.page === pg.page)) tbs.push({ page: pg.page, ...pg.tb });
    tbs.sort((a, b) => a.page - b.page);
    for (const pg of pages) {
      L.ok0 = (L.ok0 || 0) + pg.ok; L.warnings.push(...pg.warnings); L.notes.push(...pg.notes);
      for (const s of pg.structs) {
        const k = structKey(s.no), own = !!pg.tb.no;           // own: the bridge's sheet, not a summary of several
        if (!by.has(k)) by.set(k, { no: s.no, q: {}, src: {}, alt: new Set(), own });
        const e = by.get(k);
        if (s.no !== e.no) { e.alt.add(own && !e.own ? e.no : s.no); if (own && !e.own) e.no = s.no; }
        if (own) e.own = true;
        for (const i in s.q) {
          const was = e.src[i];
          // the same bridge sheet twice in the PDF (a revised sheet): the later one counts, not both
          if (was && was.own && own) { if (e.q[i] !== s.q[i]) L.notes.push(`${e.no}: ${fmtItem(i)} is on pages ${was.page} (${e.q[i]}) and ${pg.page} (${s.q[i]}); page ${pg.page} is used`); e.q[i] = s.q[i]; }
          else e.q[i] = e.q[i] === undefined ? s.q[i] : e.q[i] === 'LS' || s.q[i] === 'LS' ? 'LS' : +(e.q[i] + s.q[i]).toFixed(4);
          e.src[i] = { page: pg.page, sheet: pg.sheet, own };
        }
      }
    }
    for (const e of by.values()) {
      // its sheets: same number, and the same half when the bridge is a pair ("G-9001 N&S" sheets belong to both)
      const base = structBase(e.no), half = t => t.label.replace(/^[A-Z]+-\d+/, '').replace(/[^A-Z]/g, ''), mySfx = structKey(e.no).replace(/\d/g, '');
      const mine = tbs.filter(t => structBase(t.no) === base && (!half(t) || !mySfx || half(t).includes(mySfx)));
      for (const t of mine) if (structKey(t.no) === structKey(e.no) && t.no !== e.no) e.alt.add(t.no);
      // the bridge's name is on its first sheet ("US 50 - LY 12.34 SAMPLE CREEK BRIDGE")
      const layouts = mine.filter(t => !/STRIPING|DETAILS?\b|SUMMARY/i.test(t.title)), RT = /^(IR?|US|SR|NV|FR)[- ]?\d+/i;
      const named = layouts.find(t => RT.test(t.title)) || layouts[0] || mine[0];
      const keys = Object.keys(e.q).sort(), sheets = [...new Set(keys.map(k => e.src[k].sheet).filter(Boolean))];
      const first = sheets[0] || '', q = {}, src = {};
      for (const k of keys) { q[k] = e.q[k]; if (e.src[k].sheet && e.src[k].sheet !== first) src[k] = e.src[k].sheet; }
      if (e.alt.size) L.notes.push(`${e.no} is also written ${[...e.alt].join(', ')} in the plans; read as the same structure`);
      L.rows.push({ id: '', struct: e.no, sheet: first, county: '', group: '', note: e.no, desc: named ? named.title : '', sta: '', q, src,
        sheets: sheetRanges(mine.map(t => t.sheet)) || first, page: e.src[keys[0]].page, listSheet: first });
    }
  }

  async function readPage(pdfjs, page, p) { const px = await pageItems(pdfjs, page); return readItems(px, p) || readBridge(px, p); }

  // ── pages → lists ──
  function combine(pages, titles) {
    const by = new Map(), structPages = pages.filter(pg => pg && pg.structs);
    for (const pg of pages) {
      if (!pg) continue;
      const key = pg.kind === 'other' ? 'other:' + pg.title : pg.kind;
      if (!by.has(key)) by.set(key, { kind: pg.kind, label: pg.label, title: pg.title, pages: [], items: [], rows: [], totals: [], warnings: [], notes: [] });
      const L = by.get(key);
      L.pages.push({ page: pg.page, sheet: pg.sheet });
      for (const c of pg.columns) {
        const ex = L.items.find(i => i.key === c.key);
        if (!ex) L.items.push({ key: c.key, no: c.no, desc: c.desc, unit: c.unit });
        else { if (!ex.desc && c.desc) ex.desc = c.desc; if (!ex.unit && c.unit) ex.unit = c.unit; }
      }
      if (pg.structs) continue;                               // bridge sheets: rows are made per structure below
      // a page that goes on from the one before ("SHEET 12" rows with no heading yet) keeps its sheet / county / group
      for (const r0 of pg.rows) {
        const { cont, ...r } = r0, cur = L.cur || {};
        if (cont) { if (!r.sheet) r.sheet = cur.sheet || ''; if (!r.group) r.group = cur.group || ''; }
        if (!r.county && cur.county && !pg.rows.some(x => x.county)) r.county = cur.county;   // the county goes on until the next county heading
        L.cur = { sheet: r.sheet, county: r.county, group: r.group };
        L.rows.push({ id: '', ...r });
      }
      pg.totals.forEach(t => L.totals.push({ ...t, page: pg.page, sheet: pg.sheet }));
    }
    const lists = [...by.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    if (structPages.length) addStructs(by.get('bridge'), structPages, titles);
    for (const L of lists) {
      delete L.cur;
      if (structPages.length && L.kind === 'bridge') L.items.sort((a, b) => a.key.localeCompare(b.key));
      if (!L.notes.length) delete L.notes;
      L.rows.forEach((r, i) => { r.id = L.kind + '_' + (i + 1); });
      checkTotals(L); L.ok += L.ok0 || 0; delete L.ok0;
      L.rows.forEach(r => { delete r.seq; }); L.totals.forEach(t => { delete t.seq; });
    }
    return lists;
  }
  // Bridge plans often come as one PDF per structure: the structures just read (L) replace the same ones in the saved
  // bridge list (old), the project's other structures stay
  function mergeBridge(old, L) {
    if (!old || !old.rows || !L.rows.some(r => r.struct)) return L;
    const keep = old.rows.filter(r => r.struct && !L.rows.some(x => x.struct && structKey(x.struct) === structKey(r.struct)));
    if (!keep.length) return L;
    const rows = [...keep, ...L.rows].map((r, i) => ({ ...r, id: 'bridge_' + (i + 1) }));
    const items = [...L.items, ...old.items.filter(i => !L.items.some(x => x.key === i.key))].filter(i => rows.some(r => r.q[i.key] !== undefined));
    items.sort((a, b) => a.key.localeCompare(b.key));
    return { ...L, rows, items };
  }
  const num = v => v === 'LS' ? 1 : +v || 0;
  function sumRows(rows, key) { return rows.reduce((s, r) => s + (r.q[key] !== undefined ? num(r.q[key]) : 0), 0); }
  // Totals on the sheets vs the rows read. A total may cover: its county's rows, the rows since the total before
  // it, the rows with no county, its page, or the whole list. Mismatches are warnings, not errors.
  // A county total that matches the rows since the last total names the county of those rows when they have none.
  // Each total also gets scope: the county it covers ("LYON, MINERAL" for two, '' = the whole list), and off: { bid item key: what the notes add up to }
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
        (t.off = t.off || {})[key] = C && !pools[1].length ? null : +near.toFixed(3);   // null: no notes with this county to compare with
        L.warnings.push(`${t.label} (page ${t.page}): ${it && it.no ? it.no : 'a column'} shows ${t.q[key]}, the notes read add up to ${+near.toFixed(3)}`);
      }
      if (C && segOk && seg.length && seg.every(r => !r.county) && !/\bAND\b/.test(t.label.toUpperCase())) seg.forEach(r => { r.county = t.county; });
      const cs = [...new Set(seg.map(r => r.county))];
      const named = [...t.label.toUpperCase().matchAll(/([A-Z]+)\s+COUNTY\b/g)].map(m => m[1]);   // "LYON COUNTY AND MINERAL COUNTY TOTAL"
      t.scope = named.length ? named.join(', ') : cs.length === 1 ? cs[0] : '';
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

  // ── plan sheets: the note legend ──
  // A plan sheet lists its notes beside the drawing: the circled note number, the station (one or two lines),
  // then the description ("(5) 'S1' 12+40.50 ADJUST MANHOLE COVER 14.25 RT."). The structure list
  // names the sheet and the note; the legend often has the offset the list leaves out.
  const LBL_RX = /^["'\u201c\u201d\u2018\u2019]{1,2}[A-Z0-9]{1,4}["'\u201c\u201d\u2018\u2019]{1,2}$/i;
  const isStaW = s => /^\d+\+\d{2}/.test(s);
  // some sheets draw every word twice a hair apart, and some spell words out letter by letter
  function tidyLines(words) {
    const seen = new Map(), ws = [];
    for (const w of words) {
      const k = w.s, near = seen.get(k) || [];
      if (near.some(o => Math.abs(o.x0 - w.x0) < w.h * 0.8 && Math.abs(o.y - w.y) < w.h * 0.3)) continue;
      near.push(w); seen.set(k, near); ws.push(w);
    }
    const ls = lines(ws);
    for (const l of ls) {
      const out = [];
      for (const w of l.ws) {
        const p = out[out.length - 1];
        if (p && w.x0 - p.x1 < w.h * 0.1 && (p.s.length <= 2 || w.s.length <= 2) && p.sp !== false) {
          p.s += w.s; p.x1 = w.x1; p.xc = (p.x0 + p.x1) / 2; p.sp = true;
        } else out.push({ ...w, sp: w.s.length <= 2 ? undefined : false });
      }
      l.ws = out; l.text = out.map(w => w.s).join(' ');
    }
    return ls;
  }
  function readPlanNotes(px) {
    const ls = tidyLines(px.words), notes = [];
    const staAt = (l, i) => l.ws[i] && (isStaW(l.ws[i].s) || (LBL_RX.test(l.ws[i].s) && l.ws[i + 1] && isStaW(l.ws[i + 1].s)));
    // anchors: a note number with a station just right of it (same line, or a two-line station beside it)
    const anchors = [];
    ls.forEach((l, li) => l.ws.forEach((w, i) => {
      const s = w.s.toUpperCase();
      if (!NOTE_RX.test(s) || s.length > 6 || /^\d{4,}$/.test(s)) return;
      const prev = l.ws[i - 1];
      if (prev && w.x0 - prev.x1 < w.h * 2) return;
      const n = l.ws[i + 1];
      let L = null;
      if (n && staAt(l, i + 1) && n.x0 - w.x1 > w.h * 0.3 && n.x0 - w.x1 < w.h * 6) L = n.x0;
      else {
        for (let k = li - 2; k <= li + 2; k++) {
          const o = ls[k]; if (!o || k === li || Math.abs(o.y - l.y) > w.h * 1.3) continue;
          const j = o.ws.findIndex(x => x.x0 - w.x1 > w.h * 0.3 && x.x0 - w.x1 < w.h * 6);
          if (j >= 0 && staAt(o, j) && (j === 0 || o.ws[j].x0 - o.ws[j - 1].x1 > w.h * 2)) { L = o.ws[j].x0; break; }
        }
      }
      if (L !== null) anchors.push({ note: s, li, w, L });
    }));
    const isAnchorLine = (li, a) => anchors.some(b => b !== a && b.li === li && Math.abs(b.L - a.L) < a.w.h * 3);
    // the words of a line in this note's column: from the station column on, up to the first wide gap
    const seg = (l, a, maxStart) => {
      const h = a.w.h, ws = l.ws.filter(w => w.x0 >= a.L - h * 0.5);
      if (!ws.length || ws[0].x0 > maxStart) return null;
      const out = [ws[0]];
      // a wider gap is fine between the station column and the description
      for (let i = 1; i < ws.length && ws[i].x0 - ws[i - 1].x1 < h * (isStaW(ws[i - 1].s) ? 10 : 3); i++) out.push(ws[i]);
      return out;
    };
    for (const a of anchors) {
      const h = a.w.h, take = [];
      // lines above (the first line of a two-line station), the anchor's line, then the lines below
      for (let k = a.li - 1, n = 0; k >= 0 && n < 2; k--, n++) {
        const l = ls[k], nx = take.length ? take[0].l : ls[a.li];
        if (nx.y - l.y > h * 2 || isAnchorLine(k, a)) break;
        const s = seg(l, a, a.L + h); if (!s || !staAt({ ws: s }, 0)) break;
        take.unshift({ l, s });
      }
      const s0 = seg(ls[a.li], a, a.L + h);
      if (s0) take.push({ l: ls[a.li], s: s0 });
      let last = ls[a.li];
      // where the description starts: right after the station words
      let D = Infinity;
      for (const t of take) {
        let i = 0; while (i < t.s.length && (LBL_RX.test(t.s[i].s) || isStaW(t.s[i].s) || /^(P\.?O\.?T\.?|P\.?C\.?|P\.?T\.?)$/i.test(t.s[i].s))) i++;
        if (i > 0 && t.s[i]) D = Math.min(D, t.s[i].x0);
      }
      if (D === Infinity) D = a.L + h * 14;
      for (let k = a.li + 1; k < ls.length; k++) {
        const l = ls[k];
        if (l.y - last.y > h * 2 || isAnchorLine(k, a) || l.ws.some(w => Math.abs(w.x0 - a.w.x0) < h && NOTE_RX.test(w.s.toUpperCase()) && anchors.some(b => b.w === w))) break;
        const s = seg(l, a, D + h); if (!s) { if (l.y - last.y > h * 1.2) break; continue; }
        take.push({ l, s }); last = l;
      }
      const sta = [], desc = [];
      for (const t of take) {
        // the station column: label / station words at the start of the line, left of the description
        let i = 0; while (i < t.s.length && t.s[i].xc < D - h * 0.3 && (LBL_RX.test(t.s[i].s) || isStaW(t.s[i].s) || /^(P\.?O\.?T\.?|P\.?C\.?|P\.?T\.?)$/i.test(t.s[i].s))) i++;
        const st2 = t.s.slice(0, i).map(w => w.s), de = t.s.slice(i).map(w => w.s);
        if (st2.length) sta.push(st2.join(' '));
        if (de.length) desc.push(de.join(' '));
      }
      if (!sta.length) continue;
      notes.push({ note: a.note, sta: clean(sta.join(' to ')).replace(/\s+P\.?O\.?T\.?/gi, ''), desc: clean(desc.join(' ')) });
    }
    return notes;
  }
  // One plan-set page → { sheet, notes } (notes: [] when the page has no legend)
  async function readPlanPage(pdfjs, page) {
    const px = await pageItems(pdfjs, page);
    return { sheet: sheetNo(px.words, px.w, px.h), notes: readPlanNotes(px) };
  }

  // ── where a note is ──
  // Station text → { label, pts: [{ sta, off, side, label }], range }
  //   'S1' 10+00 TO 'S1' 15+50 RT · "LE" 99+45 to "LE" 106+76 · 'S1' 13+20, 60' LT TO 60' RT · 'S1' 20+10 LT AND RT
  const QUOTES = t => String(t || '').toUpperCase().replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201c\u201d\u2033]/g, '"');
  function parseSta(text) {
    const t = QUOTES(text);
    let label = '';
    const part = s => {
      const o = {};
      s = s.replace(/["']{1,2}\s*([A-Z0-9][A-Z0-9 .-]{0,7}?)\s*["']{1,2}\s*(?=(?:STA\.?\s*)?\d+\+\d)/g, (m0, l) => { if (!o.label) o.label = l.trim(); if (!label) label = l.trim(); return ' '; });
      const stas = [];
      s = s.replace(/(\d+)\+(\d{2}(?:\.\d+)?)/g, (m0, a, b) => { stas.push(+a * 100 + +b); return ' '; });
      const om = s.match(/(\d+(?:\.\d+)?)\s*(?:'|FT\.?|FEET)?\s*(LT|RT|LEFT|RIGHT)\b/) || s.match(/\b(LT|RT|LEFT|RIGHT)\.?\s*(\d+(?:\.\d+)?)\s*(?:'|FT|FEET)/);
      if (om) { const n = /\d/.test(om[1]) ? +om[1] : +om[2], sd = (/\d/.test(om[1]) ? om[2] : om[1])[0] === 'L' ? 'LT' : 'RT'; o.off = sd === 'LT' ? -n : n; o.side = sd; }
      else { const lt = /\b(LT|LEFT)\b/.test(s), rt = /\b(RT|RIGHT)\b/.test(s); o.side = lt && rt ? 'LT & RT' : lt ? 'LT' : rt ? 'RT' : ''; }
      o.stas = stas; return o;
    };
    const parts = t.split(/\bTO\b/).map(part);
    const a = parts[0]; if (!a.stas.length) return null;
    if (parts.length >= 2) {
      const b = parts[1];
      if (b.stas.length || b.off != null) {
        const pa = { sta: a.stas[0], off: a.off, side: a.side || b.side, label: a.label || label }, pb = { sta: b.stas.length ? b.stas[0] : pa.sta, off: b.off != null ? b.off : a.off, side: b.side || a.side, label: b.label || pa.label };
        if (pa.off == null && pb.off != null && pb.sta !== pa.sta) pa.off = pb.off;
        return { label, pts: [pa, pb], range: true };
      }
    }
    return { label, pts: a.stas.map(sta => ({ sta, off: a.off, side: a.side, label })), range: false };
  }
  // "STA, OFF LT" pairs in a description: 'S1' 15+40, 32.0' LT (IE = ...) TO 'S1' 15+52, 30.5' RT
  const PAIR_RX = /(?:["']{1,2}\s*([A-Z0-9]{1,4})\s*["']{1,2}\s*)?(\d+)\+(\d{2}(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*(?:'|FT\.?)?\s*(LT|RT|LEFT|RIGHT)\b/g;
  function offPairs(text) {
    const t = QUOTES(text), out = [];
    for (const m of t.matchAll(PAIR_RX)) out.push({ label: m[1] || '', sta: +m[2] * 100 + +m[3], off: (m[5][0] === 'L' ? -1 : 1) * +m[4], side: m[5][0] === 'L' ? 'LT' : 'RT', at: m.index, end: m.index + m[0].length });
    // "... TO" right before a pair: it ends the span that starts at the pair before it
    out.forEach((p, i) => { if (i && /^[^A-Z]*(\([^)]*\)[^A-Z]*)?TO\s*$/.test(t.slice(out[i - 1].end, p.at))) p.to = true; });
    return out;
  }
  // one offset in a description: "ADJUST MANHOLE COVER 14.25 RT.", "EXISTING 3.0' X 2.0' BOX, 22.4' RT."
  function oneOff(text) {
    const t = QUOTES(text).replace(PAIR_RX, ' ');
    const m = t.match(/(?:^|[\s,(])(\d+(?:\.\d+)?)\s*(?:'|FT\.?)?\s*(LT|RT)\b\.?/);
    if (m) return { off: (m[2] === 'LT' ? -1 : 1) * +m[1], side: m[2] };
    const s = t.match(/[\s,](LT|RT)\.?\s*(?:AND\s+(LT|RT)\.?)?\s*$/);
    return s ? { off: null, side: s[2] ? 'LT & RT' : s[1] } : null;
  }
  const WIDE_FT = 5000;
  // Where a note is, from its station, its description and the note on the plan sheet (plan sheet first):
  // { label, pts: [{ sta, off, side, label }], range, wide, from: 'plan' | 'list' | '' } or null
  function locate(r) {
    if (r.struct) return null;                                // a bridge row has no station
    const plan = r.plan || null;
    let ps = parseSta(r.sta), from = '';
    if (!ps && plan) { ps = parseSta(plan.sta); if (ps) from = 'plan'; }
    if (!ps) return null;
    ps = { ...ps, pts: ps.pts.map(p => ({ ...p })) };
    const texts = [plan && plan.desc, r.desc].filter(Boolean);
    const near = (a, b) => Math.abs(a - b) <= 1.0;
    // offsets written with their stations
    for (const [ti, tx] of texts.entries()) {
      const prs = offPairs(tx); if (!prs.length) continue;
      const i0 = prs.findIndex(p => near(p.sta, ps.pts[0].sta));
      if (i0 < 0) continue;
      const nx = prs[i0 + 1] && prs[i0 + 1].to ? prs[i0 + 1] : null;
      if (ps.pts[0].off == null) { Object.assign(ps.pts[0], { off: prs[i0].off, side: prs[i0].side }); from = from || (ti === 0 && plan ? 'plan' : 'list'); }
      if (ps.range) {
        const p1 = ps.pts[1], hit = nx && near(nx.sta, p1.sta) ? nx : prs.find(p => near(p.sta, p1.sta));
        if (hit && (p1.off == null || p1.off === ps.pts[0].off)) Object.assign(p1, { off: hit.off, side: hit.side });
      } else if (nx && ps.pts.length === 1) {
        // one station on the list, but the note runs FROM it TO another point (a pipe): draw both ends
        ps.pts.push({ sta: nx.sta, off: nx.off, side: nx.side, label: nx.label || ps.pts[0].label }); ps.range = true;
      }
      break;
    }
    // one offset for the whole note
    if (ps.pts.every(p => p.off == null)) {
      for (const [ti, tx] of texts.entries()) {
        const o = oneOff(tx); if (!o) continue;
        if (o.off != null) { ps.pts.forEach(p => { p.off = o.off; p.side = o.side; }); from = from || (ti === 0 && plan ? 'plan' : 'list'); break; }
        ps.pts.forEach(p => { if (!p.side) p.side = o.side; });
      }
    }
    // a range with one offset runs parallel to the alignment
    if (ps.range && ps.pts.length === 2) {
      const [p0, p1] = ps.pts;
      if (p0.off == null && p1.off != null) { p0.off = p1.off; p0.side = p0.side || p1.side; }
      if (p1.off == null && p0.off != null) { p1.off = p0.off; p1.side = p1.side || p0.side; }
    }
    const [a, b] = ps.pts;
    ps.wide = !!(ps.range && b && ((a.label && b.label && a.label !== b.label) || Math.abs(b.sta - a.sta) > WIDE_FT));
    ps.from = ps.pts.some(p => p.off != null) ? from || 'list' : '';
    return ps;
  }
  // "32' LT to 30.5' RT", "14.25' RT", "RT" or ''
  function offText(loc) {
    if (!loc) return '';
    const f = p => p.off != null ? (Math.abs(p.off) % 1 ? Math.abs(p.off).toFixed(2).replace(/0$/, '') : Math.abs(p.off)) + "' " + (p.off < 0 ? 'LT' : 'RT') : p.side || '';
    const a = f(loc.pts[0]), b = loc.pts[1] && loc.range ? f(loc.pts[1]) : a;
    return a === b || !b ? a : a + ' to ' + b;
  }
  // Short name for a note on the map: SHT6-D1 (sheet numbers repeat note numbers)
  const tag = r => r.panels ? 'SIGN ' + (r.note || '\u2013') : (r.sheet ? 'SHT' + r.sheet + '-' : '') + (r.note || '\u2013');

  // Plan-sheet legends → the notes of the lists. pages: [{ page, sheet, notes }]. Adds r.plan = { page, note, sta, desc }.
  // A legend note is matched on the same sheet by its station, then its number and words (the numbers on the plan
  // sheet don't always match the list's). Returns { rows, found, withOff }.
  function linkPlanNotes(lists, pages) {
    const bySheet = new Map();
    for (const pg of pages || []) if (pg && pg.sheet && pg.notes && pg.notes.length) {
      const k = String(pg.sheet).toUpperCase(); if (!bySheet.has(k)) bySheet.set(k, []);
      pg.notes.forEach(n => bySheet.get(k).push({ ...n, page: pg.page }));
    }
    const words = s => new Set(QUOTES(s).split(/[^A-Z0-9]+/).filter(w => w.length > 2 && !/^\d+$/.test(w)));
    let rows = 0, found = 0, withOff = 0;
    for (const L of lists || []) for (const r of L.rows || []) {
      if (r.struct) continue;                                 // a bridge, not a note
      rows++;
      delete r.plan;
      const cand = r.sheet ? bySheet.get(String(r.sheet).toUpperCase()) : null;
      if (cand) {
        const rs = parseSta(r.sta), rw = words(r.desc);
        let best = null, bs = 0;
        for (const n of cand) {
          const ns = parseSta(n.sta), nw = words(n.desc);
          let sc = 0;
          // same station (and alignment) is the best sign; two different stations rule a note out
          if (rs && ns) sc += rs.pts.some(p => ns.pts.some(q => Math.abs(p.sta - q.sta) < 0.05 && (!p.label || !q.label || p.label === q.label))) ? 4 : -3;
          if (n.note === String(r.note || '').toUpperCase()) sc += 2;
          if (rw.size && nw.size) { let c = 0; rw.forEach(w => { if (nw.has(w)) c++; }); sc += 4 * c / Math.max(rw.size, nw.size); }
          if (sc > bs) { bs = sc; best = n; }
        }
        if (best && bs >= 3) { r.plan = { page: best.page, note: best.note, sta: best.sta, desc: best.desc.slice(0, 600) }; found++; }
      }
      const loc = locate(r); if (loc && loc.pts.some(p => p.off != null)) withOff++;
    }
    return { rows, found, withOff };
  }

  // ── Field status of the notes (structures.html; saved by ftUpdateStructNotes in db.js) ──
  // Same steps as FTSched.STATUSES
  const STATUSES = [
    { k: 'not_started', label: 'Not started', color: '#64748b' },
    { k: 'staked', label: 'Staked out', color: '#7c3aed' },
    { k: 'installed', label: 'Installed', color: '#2563eb' },
    { k: 'inspected', label: 'Inspected', color: '#16a34a' },
    { k: 'issue', label: 'Issue', color: '#dc2626' },
  ];
  // What a note is known by: made of what the sheet says, not of the row's position, so it holds when the plan set is
  // read again. seen (a Map, one for all the lists) numbers the notes that say the same: n is 2 for the second one
  function noteBase(L, r, seen) {
    // signs have numbers of their own; one more sign in a revision can move the rest to the next summary sheet
    const base = ['S', L.kind === 'other' ? 'other:' + (L.title || L.label) : L.kind, r.county, L.kind === 'sign' ? '' : r.sheet, r.group, r.struct || r.note, r.sta]
      .map(v => clean(v == null ? '' : String(v)).toUpperCase().replace(/\|/g, '/')).join('|');
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    return { base, n };
  }
  // Where a note stands (f: its field record, keys: its bid items). Bid items can be marked done one at a time. A status
  // set on the whole note counts for the items it had then: Installed and Inspected make them all done, Not started
  // and Staked out none, Issue changes nothing. The later mark wins.
  // { k: a STATUSES key or 'partial', label, color, at, by, done: Map bid item key -> { at, by }, total }
  const PARTIAL = { k: 'partial', label: 'Part done', color: '#b45309' };
  function noteState(f, keys) {
    const hist = (f && f.history) || [], marks = (f && f.items) || {}, done = new Map(), last = hist[hist.length - 1];
    const whole = hist.filter(h => h.status !== 'issue').reverse();
    for (const key of keys) {
      const h = whole.find(x => !x.items || x.items.includes(key)), m = marks[key];
      if (m && (!h || m.at > h.at)) { if (m.done) done.set(key, { at: m.at, by: m.by }); }
      else if (h && (h.status === 'installed' || h.status === 'inspected')) done.set(key, { at: h.at, by: h.by });
    }
    let k = (last && last.status) || 'not_started', by = last;
    const n = done.size, latest = Object.entries(marks).filter(([key]) => keys.includes(key)).map(([, m]) => m).sort((a, b) => a.at < b.at ? 1 : -1)[0];
    if (k !== 'issue' && keys.length) {
      const was = k;
      if (n && n < keys.length) k = 'partial';
      else if (n && k !== 'inspected') k = 'installed';
      else if (!n && (k === 'installed' || k === 'inspected')) k = 'not_started';
      if (latest && (!last || latest.at > last.at) && (k !== was || k === 'partial')) by = latest;
    }
    const s = k === 'partial' ? { ...PARTIAL, label: `${n} of ${keys.length} done` } : STATUSES.find(x => x.k === k) || STATUSES[0];
    return { k: s.k, label: s.label, color: s.color, at: by ? by.at : '', by: by ? by.by : '', done, total: keys.length };
  }
  const upText = s => clean(s).toUpperCase();
  const refOf = (L, r) => ({ list: L.kind === 'other' ? 'other:' + (L.title || L.label) : L.kind, label: L.label || '', sheet: r.sheet || '', note: r.struct || r.note || '', desc: r.desc || '', sta: r.sta || '' });
  // Pairs the notes on the lists with the saved field records (notes: { key: record }).
  // rows: Map key → { L, r, changed }, lost: keys of records whose note is not on the lists any more.
  // A note whose station changed in a new plan set keeps its record when sheet, note number and description still agree.
  function matchField(lists, notes) {
    const seen = new Map(), rows = new Map(), loose = new Map(), looseKey = k => k.replace(/#\d+$/, '').replace(/\|[^|]*$/, '');
    for (const L of lists || []) for (const r of L.rows || []) {
      const { base, n } = noteBase(L, r, seen), key = base + (n > 1 ? '#' + n : ''), lk = looseKey(base);
      rows.set(key, { L, r });
      loose.set(lk, (loose.get(lk) || []).concat(key));
    }
    const left = Object.keys(notes || {}).filter(k => !rows.has(k)), lost = [], move = new Map();
    for (const k of left) {
      const lk = looseKey(k), to = loose.get(lk) || [], x = to.length === 1 && rows.get(to[0]), ref = notes[k].ref || {};
      const ok = x && !notes[to[0]] && (x.r.note || x.r.struct) && upText(ref.desc) === upText(x.r.desc) && left.filter(j => looseKey(j) === lk).length === 1;
      if (ok) move.set(to[0], k); else lost.push(k);
    }
    const out = new Map();                                    // in the order of the lists
    for (const [k, x] of rows) {
      const key = move.get(k) || k, ref = (notes || {})[key] && notes[key].ref;
      out.set(key, { ...x, changed: !!ref && (upText(ref.sta) !== upText(x.r.sta) || upText(ref.desc) !== upText(x.r.desc)) });
    }
    return { rows: out, lost };
  }

  const api = { STATUSES, PARTIAL, noteState, noteBase, refOf, matchField, isCandidate, isBridgeCandidate, isBridgeSheet, readTitleBlock, titleBlockOf, quantityTables, readBridge, structNo, pageItems, lines, sheetNo, readItems, readPlanNotes, readPlanPage, linkPlanNotes, parseSta, offPairs, locate, offText, tag, WIDE_FT, readPage, combine, mergeBridge, itemTotals, bidKey, fmtItem, kindOf, KINDS, ORDER };
  root.FTStruct = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
