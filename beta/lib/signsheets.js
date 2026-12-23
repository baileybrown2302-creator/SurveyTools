// FTSigns: read the sign and striping quantity sheets of an NDOT plan set (PDF text layer).
//
// SIGN SUMMARY (sheets TS...): one line per sign panel. New panels left of SIGN NO. (size, area, bid item), removals right of
// it, then the message, station, side and the sign numbers (44-3 new, 1-2R removal). A blank line ends a sign location.
// The sheet before them has the totals of each county (ITEM NO., DESCRIPTION, TOTAL, UNIT).
// STRIPING QUANTITIES (on the first striping sheet): a bid item per line, a TOTAL column per county and PROJECT TOTAL.
//
// The lists have the shape of the structure lists (lib/structlists.js), so tabs, field status, breakouts and exports work on them:
//   'sign'      a row per sign location: note '44-3 / 1-2R', q = panel area per bid item, and panels:
//               [{ code, msg, remark, n: { size, area, bid }, r: { size, area, bid }, post: { brace, inner, outer, count, type, height, slope, curb } }]
//   'striping'  a row per bid item and county: note = the item number
//
// FTSigns.isCandidate(words)        quick check on FTPlans.pageTextItems words
// FTSigns.readPage(pdfjs, page, p)  one page -> { page, sheet, kind, label, columns, rows, totals, sign: true } or null
// FTSigns.combine(pages)            pages -> lists, with the totals checked
// Striping summaries of bridge plans name the structures; FTStruct reads those into the bridge list. Needs lib/structlists.js.
(function (root) {
  'use strict';
  const S = () => root.FTStruct;
  const LABEL = { sign: 'Sign Summary', striping: 'Striping Quantities' };
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const up = w => w.s.toUpperCase();
  const NUM = /^\d{1,3}(,\d{3})+(\.\d+)?$|^\d+(\.\d+)?$|^\.\d+$/;
  const val = s => parseFloat(s.replace(/,/g, ''));
  const round = v => +v.toFixed(4);
  const UNIT = /^(LINFT|LNFT|LF|EACH|EA|SQYD|SY|SQFT|SF|LS|MILES?|MI|TON|GAL|STA|HOUR|DAY)$/;

  function isCandidate(words) {
    const t = words.map(w => w.str).join(' ').toUpperCase();
    return /SIGN\s+SUMMARY/.test(t) && /SIGN\s+STATION|BID\s+ITEM/.test(t)
      || /ITEM\s+NO/.test(t) && /DESCRIPTION/.test(t) && /\b\d{3} ?\d{4}\b/.test(t) && (/STRIPING|PAVEMENT\s+MARKING/.test(t) || /PERMANENT\s+SIGN/.test(t));
  }

  // "SHEET NO." box: "TS 102" is two words
  function sheetOf(px) {
    const no = S().sheetNo(px.words, px.w, px.h);
    if (!/^\d+$/.test(no)) return no;
    const w = px.words.filter(x => x.s === no && x.x0 > px.w * 0.6 && (x.y < px.h * 0.15 || x.y > px.h * 0.85)).map(x => px.words.find(o => /^[A-Z]{1,4}$/i.test(o.s) && Math.abs(o.y - x.y) < x.h * 0.5 && x.x0 - o.x1 > -1 && x.x0 - o.x1 < x.h)).find(Boolean);
    return w ? w.s.toUpperCase() + no : no;
  }

  // Bid item at word i of a line: { no: '6270190', n: words used } or null
  function bidAt(ws, i) {
    if (!ws[i]) return null;
    if (/^\d{7}$/.test(ws[i].s)) return { no: ws[i].s, n: 1 };
    return /^\d{3}$/.test(ws[i].s) && ws[i + 1] && /^\d{4}$/.test(ws[i + 1].s) && ws[i + 1].x0 - ws[i].x1 < ws[i].h * 1.2 ? { no: ws[i].s + ws[i + 1].s, n: 2 } : null;
  }
  const countyOf = t => { const m = clean(t).toUpperCase().match(/^([A-Z][A-Z .'-]*?)\s+COUNTY$/); return m ? m[1].trim() : ''; };

  // ── SIGN SUMMARY ──
  function readSummary(px, p) {
    const { words, side } = px, ls = S().lines(words);
    const title = ls.find(l => /SIGN\s+SUMMARY/i.test(l.text)); if (!title) return null;
    // the header: the words between the title and the first line with a bid item
    const isRow = l => l.ws.some((w, i) => bidAt(l.ws, i));
    const first = ls.find(l => l.y > title.y && isRow(l)); if (!first) return null;
    const head = words.filter(w => w.y > title.y - title.h && w.y < first.y), at = rx => head.filter(w => rx.test(w.s));
    const pair = (a, b) => { for (const w of at(a)) { const n = head.find(o => b.test(o.s) && Math.abs(o.y - w.y) < w.h * 0.5 && o.x0 >= w.x1 - 1 && o.x0 - w.x1 < w.h); if (n) return { x0: w.x0, x1: n.x1, xc: (w.x0 + n.x1) / 2, y: w.y, h: w.h }; } return null; };
    const cNo = pair(/^SIGN$/i, /^NO\.?$/i), cSta = pair(/^SIGN$/i, /^STATION$/i), cMsg = pair(/^SIGN$/i, /^MESSAGE$/i);
    if (!cNo || !cSta || !cMsg) return null;
    // the bid item columns, from the item numbers themselves: new ones left of SIGN NO., removals right of it
    const bids = { n: [], r: [] };
    for (const l of ls) if (l.y >= first.y - 1) l.ws.forEach((w, i) => { const b = bidAt(l.ws, i); if (b && w.x0 < cMsg.xc) bids[w.xc < cNo.xc ? 'n' : 'r'].push([w.x0, l.ws[i + b.n - 1].x1]); });
    const edge = (k, d) => bids[k].length ? [Math.min(...bids[k].map(b => b[0])), Math.max(...bids[k].map(b => b[1]))] : d;
    const hn = head.filter(w => /^(NUMBER|ITEM|BID)$/i.test(w.s)), near = f => { const x = hn.filter(f); return x.length ? [Math.min(...x.map(w => w.x0)), Math.max(...x.map(w => w.x1))] : null; };
    const bn = edge('n', near(w => w.xc < cNo.x0) || [cNo.x0 - 60, cNo.x0 - 2]), br = edge('r', near(w => w.xc > cNo.x1 && w.xc < cMsg.x0) || [cMsg.x0 - 60, cMsg.x0 - 2]);
    const sideX = rx => { const s = side.filter(o => rx.test(o.s) && o.y0 < first.y); return s.length ? s[s.length - 1].xc : null; };
    const sizes = at(/^PANEL$/i).sort((a, b) => a.x0 - b.x0), H = first.h;
    const sizeR = sizes.find(w => w.x0 > cNo.x1), noEnd = sizeR ? (cNo.x1 + sizeR.x0) / 2 : cNo.x1 + H;
    const xc = rx => (at(rx)[0] || {}).xc, posts = sideX(/POSTS/i), mount = sideX(/MOUNTING/i), curb = sideX(/CURB/i), slope = xc(/^SLOPE$/i);
    // left of the panel size: the post columns, each word to the nearest header
    const lefts = [['brace', xc(/^BRACE$/i)], ['inner', xc(/^INNER$/i)], ['outer', xc(/^OUTER$/i)], ['count', posts], ['height', mount], ['slope', slope], ['curb', curb]].filter(c => c[1] != null);
    const typeIn = w => posts != null && mount != null && w.xc > posts + H * 0.8 && w.xc < mount - H * 0.8;
    const braceX = lefts.length ? lefts[0][1] - (lefts[1] ? (lefts[1][1] - lefts[0][1]) / 2 : H * 2) : 0;
    const sizeL = sizes.find(w => w.x1 < cNo.x0), sizeStart = curb != null && sizeL ? (curb + sizeL.x0) / 2 : bn[0] - H * 10;
    const loc = sideX(/^LOCATION/i), locX = loc != null ? loc : cSta.x1 + H * 1.5;

    const rows = [], totals = []; let county = '', group = '', cur = null, lastY = null, pitch = 0, headed = false, noArea = 0;
    const bodyTop = first.y, body = ls.filter(l => l.y > title.y && (l.y >= bodyTop - 1 || isHeading(l)));
    // a county heading can stand above the first line with a bid item
    function isHeading(l) { const ws = l.ws.filter(w => w.s !== ':'), t = ws.map(w => w.s).join(' '); return l.y > cMsg.y + cMsg.h && ws.length > 0 && ws.every(w => w.x0 > br[1]) && (countyOf(t) || /^["'\u201c\u201d]/.test(t)); }
    for (const l of body) {
      if (l.y > px.h * 0.97) break;
      const gap = lastY == null ? 0 : l.y - lastY;
      const c = { left: [], type: [], size: [], no: [], rsize: [], msg: [], sta: [], loc: [], num: [] }, b = {};
      for (let i = 0; i < l.ws.length; i++) {
        const w = l.ws[i], bid = w.x0 < br[1] ? bidAt(l.ws, i) : null;
        if (bid) { b[w.xc < cNo.xc ? 'n' : 'r'] = bid.no; i += bid.n - 1; continue; }
        if (w.s === ':' && slope != null && Math.abs(w.xc - slope) < H * 2) { c.left.push(w); continue; }
        if (w.xc > br[1] + 1) (w.x0 >= locX + H * 0.9 ? c.num : w.x0 > cSta.x1 && Math.abs(w.xc - locX) < H * 2 ? c.loc : w.x0 >= cSta.x0 - H * 0.6 ? c.sta : c.msg).push(w);
        else if (w.xc > noEnd) c.rsize.push(w);
        else if (w.xc > bn[1]) c.no.push(w);
        else if (w.xc > sizeStart) c.size.push(w);
        else if (typeIn(w)) c.type.push(w);
        else c.left.push(w);
      }
      const txt = a => clean(a.map(w => w.s).join(' ')), post = {}, remark = [];
      for (const w of c.left) {
        if (w.x1 < braceX + H * 0.3 || !lefts.length) { remark.push(w); continue; }
        const k = lefts.reduce((x, y) => Math.abs(y[1] - w.xc) < Math.abs(x[1] - w.xc) ? y : x)[0]; post[k] = clean((post[k] || '') + ' ' + w.s);
      }
      if (c.type.length) post.type = txt(c.type);
      if (post.slope === ':') delete post.slope; else if (post.slope) post.slope = post.slope.replace(/\s*:\s*/, ':');
      const msg = txt(c.msg), code = txt(c.no), sta = txt(c.sta), num = txt(c.num), any = b.n || b.r || code || c.size.length || c.rsize.length;
      if (!any && !msg && !sta && !num) { cur = null; lastY = l.y; continue; }
      if (pitch && gap > pitch * 1.6) cur = null;
      if (gap > 0 && (!pitch || gap < pitch)) pitch = Math.max(gap, H * 0.9);
      lastY = l.y;
      if (!any && !sta && !num) {
        const cy = countyOf(msg);
        if (cy) { county = cy; group = ''; cur = null; headed = true; continue; }
        if (!cur) { group = msg; continue; }
        const pl = cur.panels[cur.panels.length - 1]; if (pl) pl.msg = clean(pl.msg + ' ' + msg); continue;      // the message goes on
      }
      const staT = sta.replace(/\s*\+\s*/g, '+').replace(/[\u201c\u201d]/g, '"');
      if (!cur || staT && cur.staT) { cur = { county, group, headed, staT: '', side: '', nums: [], panels: [] }; rows.push(cur); }
      if (staT) cur.staT = staT;
      if (c.loc.length && !cur.side) cur.side = txt(c.loc);
      for (const w of c.num) if (!cur.nums.includes(up(w))) cur.nums.push(up(w));
      if (!any) continue;
      // the area is the last number of the panel columns, the size is what stands before it ("36 x 36 x 36")
      const panel = (ws, bid) => {
        if (!ws.length && !bid) return null;
        const t = ws.map(w => w.s), last = ws.length ? ws[ws.length - 1] : null, isArea = last && NUM.test(last.s) && (/\./.test(last.s) || ws.length === 1 || !/^X$/i.test(t[t.length - 2] || ''));
        const o = { size: clean((isArea ? t.slice(0, -1) : t).join(' ')).replace(/\s*X\s*/gi, ' x '), area: isArea ? val(last.s) : null, bid: bid || '' };
        if (bid && o.area == null) noArea++;
        return o;
      };
      const n = panel(c.size, b.n), r = panel(c.rsize, b.r);
      cur.panels.push({ code, msg, ...(remark.length ? { remark: txt(remark) } : {}), ...(n ? { n } : {}), ...(r ? { r } : {}), ...(Object.keys(post).length ? { post } : {}) });
    }
    const sheet = sheetOf(px), cols = new Map(), out = [];
    for (const r of rows) {
      const q = {}; if (!r.panels.length) continue;
      for (const x of r.panels) for (const k of ['n', 'r']) if (x[k] && x[k].bid) { if (!cols.has(x[k].bid)) cols.set(x[k].bid, k); if (x[k].area != null) q[x[k].bid] = round((q[x[k].bid] || 0) + x[k].area); }
      out.push({ sheet, county: r.county, group: r.group, note: r.nums.sort((a, b) => /R$/.test(a) - /R$/.test(b)).join(' / '), desc: r.panels.map(x => x.msg).filter((m, i, a) => m && a.indexOf(m) === i).join('; '),
        sta: clean(r.staT + (/\d\+\d/.test(r.staT) ? ' ' + r.side : '')), q, panels: r.panels, page: p, listSheet: sheet, ...(r.headed ? {} : { cont: true }) });
    }
    if (!out.length) return null;
    return { page: p, sheet, title: 'SIGN SUMMARY', kind: 'sign', label: LABEL.sign, sign: true, noArea,
      columns: [...cols].map(([k, side0]) => ({ key: k, no: S().fmtItem(k), desc: side0 === 'n' ? 'PERMANENT SIGNS' : 'PERMANENT SIGNS, REMOVE', guess: true, unit: 'SQFT' })), rows: out, totals };
  }

  // ── Item tables: ITEM NO., DESCRIPTION, then UNIT and one or more totals in either order ──
  function itemTables(px) {
    const ls = S().lines(px.words), out = [];
    for (const l of ls) for (let i = 0; i < l.ws.length; i++) {
      if (!/^ITEM$/i.test(l.ws[i].s) || !/^(NO\.?|NUMBER)$/i.test((l.ws[i + 1] || {}).s || '')) continue;
      const rest = l.ws.slice(i + 2), end = rest.findIndex(w => /^ITEM$/i.test(w.s) && rest.indexOf(w) > 1), hw = end > 0 ? rest.slice(0, end) : rest;
      const desc = hw.find(w => /^DESCRIPTION$/i.test(w.s)), unit = hw.find(w => /^UNITS?$/i.test(w.s)); if (!desc || !unit) continue;
      const cols = hw.filter(w => /^(TOTALS?|QUANTITY|QUANTITIES|QTY\.?)$/i.test(w.s)).map(w => { const pr = l.ws[l.ws.indexOf(w) - 1], pj = pr && /^(PROJECT|GRAND)$/i.test(pr.s); return { x0: pj ? pr.x0 : w.x0, x1: w.x1, name: '', project: !!pj }; });
      if (!cols.length) continue;
      const h = l.h, x0 = l.ws[i].x0 - h * 3, x1 = Math.max(unit.x1, cols[cols.length - 1].x1) + h * 3;
      const next = Math.min(Infinity, ...ls.filter(o => o.y > l.y + h && o.ws.some((w, j) => /^ITEM$/i.test(w.s) && /^(NO\.?|NUMBER)$/i.test((o.ws[j + 1] || {}).s || '') && Math.abs(w.x0 - l.ws[i].x0) < h * 6)).map(o => o.y));
      const mid = c => (c.x0 + c.x1) / 2, t = { y: l.y, cols, rows: [], structs: false }; let county = '', last = l.y, lost = 0;
      t.structs = hw.some(w => S().structNo(w.s));
      for (const o of ls) {
        if (o.y <= l.y + h * 0.5 || o.y >= next) continue;
        const ws = o.ws.filter(w => w.x0 > x0 && w.x1 < x1); if (!ws.length) continue;
        if (o.y - last > h * 8) break;
        const b = bidAt(ws, 0);
        if (!b) {
          const T = clean(ws.map(w => w.s).join(' ')).toUpperCase(), cy = countyOf(T);
          if (cy) { county = cy; last = o.y; continue; }
          // county names under the TOTAL headers
          if (!t.rows.length && ws.every(w => w.x0 > desc.x1)) { for (const w of ws) { const c = cols.reduce((a, d) => Math.abs(mid(d) - w.xc) < Math.abs(mid(a) - w.xc) ? d : a); c.name = clean(c.name + ' ' + up(w)); } last = o.y; continue; }
          if (t.rows.length && !/TOTAL/.test(T) && ws[0].x0 > l.ws[i + 1].x1 && ws[ws.length - 1].x1 < Math.min(unit.x0, cols[0].x0) && o.y - last < h * 1.8) { t.rows[t.rows.length - 1].desc += ' ' + T; last = o.y; continue; }
          if (t.rows.length && !/TOTAL/.test(T) && ++lost > 1) break;
          continue;
        }
        const r = { no: b.no, desc: '', unit: '', q: cols.map(() => undefined), county }, d = [];
        const right = Math.min(unit.x0, cols[0].x0) - h * 3;
        for (const w of ws.slice(b.n)) {
          const u = up(w).replace(/[.,]$/, '');
          if (!r.unit && UNIT.test(u) && Math.abs(w.xc - unit.xc) < h * 4 && w.xc > right) { r.unit = u; continue; }
          if (w.xc > right && (NUM.test(w.s) || u === 'LS')) { const c = cols.reduce((a, x) => Math.abs(mid(x) - w.xc) < Math.abs(mid(a) - w.xc) ? x : a); r.q[cols.indexOf(c)] = u === 'LS' ? 'LS' : val(w.s); continue; }
          d.push(w.s);
        }
        r.desc = clean(d.join(' ')).toUpperCase(); last = o.y;
        if (r.q.some(v => v !== undefined)) t.rows.push(r);
      }
      if (!t.rows.length) continue;
      t.caption = clean(ls.filter(o => o.y < l.y - h * 0.5 && o.y > l.y - h * 5).map(o => o.ws.filter(w => w.x1 > x0 && w.x0 < x1).map(w => w.s).join(' ')).join(' ')).toUpperCase();
      out.push(t);
    }
    return out;
  }
  const colsOf = ts => { const m = new Map(); for (const t of ts) for (const r of t.rows) if (!m.has(r.no)) m.set(r.no, { key: r.no, no: S().fmtItem(r.no), desc: r.desc, unit: r.unit }); return [...m.values()]; };

  function readTables(px, p) {
    const ts = itemTables(px).filter(t => !t.structs); if (!ts.length) return null;
    const sheet = sheetOf(px), is = (t, rx) => rx.test(t.caption) || t.rows.filter(r => rx.test(r.desc)).length * 2 >= t.rows.length;
    // totals of the sign summary, per county
    const sg = ts.filter(t => is(t, /\bSIGNS?\b/) && !/STRIPING/.test(t.caption));
    if (sg.length) return { page: p, sheet, title: 'SIGN TOTALS', kind: 'sign', label: LABEL.sign, sign: true, noArea: 0, columns: colsOf(sg), rows: [],
      totals: sg.flatMap(t => t.rows.flatMap(r => r.q.flatMap((v, i) => typeof v === 'number' && !t.cols[i].project ? [{ county: r.county || (/^(TOTAL|QUANTITY)?$/.test(t.cols[i].name) ? '' : t.cols[i].name.replace(/\s+COUNTY$/, '')), key: r.no, v }] : []))) };
    const st = ts.filter(t => is(t, /STRIPING|PAVEMENT MARKING/)); if (!st.length) return null;
    // a structure of its own in the caption: a bridge's striping, read by FTStruct
    if (st.some(t => t.caption.split(' ').some(w => S().structNo(w)))) return null;
    const rows = [], totals = [];
    for (const t of st) {
      const pj = t.cols.findIndex(c => c.project), own = t.cols.map((c, i) => i).filter(i => i !== pj), use = own.length ? own : [pj];
      for (const r of t.rows) {
        for (const i of use) if (r.q[i] !== undefined && r.q[i] !== 0) rows.push({ sheet, county: r.county || t.cols[i].name.replace(/\s+COUNTY$/, ''), group: '', note: S().fmtItem(r.no), desc: r.desc, sta: '', q: { [r.no]: r.q[i] }, page: p, listSheet: sheet });
        if (own.length && pj >= 0 && typeof r.q[pj] === 'number') totals.push({ county: '', key: r.no, v: r.q[pj] });
      }
    }
    return rows.length ? { page: p, sheet, title: 'STRIPING QUANTITIES', kind: 'striping', label: LABEL.striping, sign: true, noArea: 0, columns: colsOf(st), rows, totals } : null;
  }
  const readItems = (px, p) => readSummary(px, p) || readTables(px, p);
  // An addendum's corrections are often text boxes placed over the sheet: the page's own text still has the old number.
  // A box with just a number replaces the number under it: px.typed = [{ was, now }]
  async function typedOver(page, px) {
    const vp = page.getViewport({ scale: 1 }); let an = []; try { an = await page.getAnnotations(); } catch (e) { return px; }
    px.typed = [];
    for (const a of an) {
      const t = a.subtype === 'FreeText' ? clean((a.contentsObj && a.contentsObj.str) || a.contents) : ''; if (!NUM.test(t)) continue;
      const [x0, y0, x1, y1] = vp.convertToViewportRectangle(a.rect), l = Math.min(x0, x1), r = Math.max(x0, x1), cy = (y0 + y1) / 2;
      const w = px.words.filter(w => NUM.test(w.s) && w.xc > l - w.h && w.xc < r + w.h && Math.abs(w.y - cy) < w.h * 1.2).sort((a, b) => Math.abs(a.y - cy) - Math.abs(b.y - cy))[0];
      if (w && w.s !== t) { px.typed.push({ was: w.s, now: t }); w.s = t; }
    }
    return px;
  }
  async function readPage(pdfjs, page, p) {
    const px = await typedOver(page, await S().pageItems(pdfjs, page)), t = readItems(px, p);
    if (t && px.typed && px.typed.length) t.typed = px.typed;
    return t;
  }

  const num = v => v === 'LS' ? 1 : +v || 0;
  // marks: FTSums.bookmarks(), for sheets whose number is not in the text
  function combine(pages, marks) {
    const out = [];
    pages = pages.map(g => { if (!g || g.sheet) return g; const s = (marks || {})[g.page] || ''; return { ...g, sheet: s, rows: g.rows.map(r => ({ ...r, sheet: s, listSheet: s })) }; });
    for (const kind of ['sign', 'striping']) {
      const pgs = pages.filter(g => g && g.kind === kind).sort((a, b) => a.page - b.page); if (!pgs.some(g => g.rows.length)) continue;
      const L = { kind, label: LABEL[kind], title: kind === 'sign' ? 'SIGN SUMMARY' : 'STRIPING QUANTITIES', pages: pgs.map(g => ({ page: g.page, sheet: g.sheet })), items: [], rows: [], totals: [], warnings: [], notes: [], ok: 0 };
      let county = '', group = '', noArea = 0; const tot = new Map(), tables = new Map();
      for (const g of pgs) {
        for (const c of g.columns) { const { guess, ...it } = c, ex = L.items.find(i => i.key === c.key); if (!ex) L.items.push(c); else if (ex.guess && !guess) Object.assign(ex, it, { guess: false }); }
        noArea += g.noArea;
        if (g.typed) L.notes.push(`${g.sheet ? 'Sheet ' + g.sheet : 'Page ' + g.page} has corrected numbers typed over the old ones; the corrected ones are used: ${g.typed.map(t => `${t.now} (was ${t.was})`).join(', ')}`);
        // the striping table drawn on more than one sheet counts once
        const same = kind === 'striping' && g.rows.length ? g.rows.map(r => [r.county, r.note].join('|')).sort().join('~') : '';
        if (same && tables.has(same)) { const old = tables.get(same); L.notes.push(`The striping table is on pages ${old.page} and ${g.page}; page ${g.page} is used`); L.rows = L.rows.filter(r => r.page !== old.page); for (const k of [...tot.keys()]) if (tot.get(k).page === old.page) tot.delete(k); }
        if (same) tables.set(same, g);
        for (const { cont, ...r } of g.rows) {              // a sheet goes on in the county of the one before
          if (cont && !r.county) { r.county = county; if (!r.group) r.group = group; }
          county = r.county; group = r.group; L.rows.push(r);
        }
        for (const t of g.totals) tot.set(t.county + '|' + t.key, { ...t, page: g.page });
      }
      L.items.forEach(i => delete i.guess); L.items.sort((a, b) => a.key.localeCompare(b.key));
      for (const t of tot.values()) {
        const rows = L.rows.filter(r => r.q[t.key] !== undefined && (!t.county || r.county.toUpperCase() === t.county)), got = rows.reduce((s, r) => s + num(r.q[t.key]), 0);
        const dec = (String(t.v).split('.')[1] || '').length, it = L.items.find(i => i.key === t.key) || {};
        const id = t.county + '|' + t.page; let T = L.totals.find(x => x.id === id);
        if (!T) L.totals.push(T = { id, label: (t.county ? t.county + ' COUNTY ' : 'PROJECT ') + 'TOTAL', county: t.county, scope: t.county, page: t.page, sheet: (pgs.find(g => g.page === t.page) || {}).sheet || '', q: {} });
        T.q[t.key] = t.v;
        // every panel's area is rounded by itself, so many of them can be a few hundredths off
        if (Math.abs(got - t.v) <= Math.max(0.011, Math.min(0.1, rows.length * 0.005), 0.5 * Math.pow(10, -dec)) + 1e-9) L.ok++;
        else {
          (T.off = T.off || {})[t.key] = +got.toFixed(3);
          L.warnings.push(`${t.county ? t.county + ' County total' : 'Project total'} (page ${t.page}): ${it.no || t.key} shows ${t.v}, the ${kind === 'sign' ? 'signs' : 'counties'} read add up to ${+got.toFixed(3)}`);
        }
      }
      L.totals.forEach(t => delete t.id);
      if (noArea) L.notes.push(`${noArea} sign panel${noArea === 1 ? ' has' : 's have'} a bid item but no area on the sheet, so nothing is added for ${noArea === 1 ? 'it' : 'them'}`);
      if (!L.notes.length) delete L.notes;
      if (kind === 'striping') { const cs = [...new Set(L.rows.map(r => r.county))]; L.rows.sort((a, b) => cs.indexOf(a.county) - cs.indexOf(b.county)); }
      L.rows.forEach((r, i) => { r.id = kind + '_' + (i + 1); });
      out.push(L);
    }
    return out;
  }
  const isSign = L => L.kind === 'sign' || L.kind === 'striping';

  root.FTSigns = { LABEL, isCandidate, readItems, readPage, combine, isSign };
})(typeof window !== 'undefined' ? window : globalThis);
