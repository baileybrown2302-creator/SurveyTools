/* Field Tools — Schedules: read the lighting / signal / ITS schedule tables in a plan PDF and turn every row into
   a checklist item (pole, signal head, pull box, conduit run, cabinet, service pedestal, DMS / CCTV / RWIS, loop).

   How a table is read (text PDFs and scanned / outlined-text PDFs alike):
     • the page is rendered and the table's ruling lines are found in the pixels (long dark runs);
     • each known table title ("PULL BOX SCHEDULE", …) gives one table: its frame, header rows and data rows;
     • rows are the bands between rules that run the full table width (a conduit run with several conduits is one
       row with sub-rows), columns are the bands between vertical rules;
     • header text gives each column a path ("POLE STATION", "SIGNALS (VEH.) QUAD"), which says what the column holds;
     • cell text comes from the PDF's text layer, or from OCR of the table (rules erased first) when there is none.
   Existing work: what is drawn in green on the sheet, cell by cell, else what the EX. column of its group marks
   (see existingParts). The rest of the row is new work.
   Uses lib/plansheets.js (pdf.js loader, page text, OCR worker). Non-ASCII is written as \uXXXX on purpose. */
(function (root) {
  'use strict';
  const P = () => root.FTPlans;

  // ═══════════════════════ Item kinds, statuses ═══════════════════════
  const KINDS = {
    lightpole: { label: 'Light pole', short: 'Pole' },
    signalpole: { label: 'Signal pole', short: 'Sig pole' },
    head: { label: 'Signal head', short: 'Head' },
    itspole: { label: 'ITS pole', short: 'ITS pole' },
    pullbox: { label: 'Pull box', short: 'Pull box' },
    conduit: { label: 'Conduit run', short: 'Conduit' },
    cabinet: { label: 'Cabinet', short: 'Cabinet' },
    pedestal: { label: 'Service pedestal', short: 'Pedestal' },
    dms: { label: 'DMS sign', short: 'DMS' },
    cctv: { label: 'CCTV camera', short: 'CCTV' },
    rwis: { label: 'RWIS station', short: 'RWIS' },
    loop: { label: 'Loop detector', short: 'Loop' },
  };
  const STATUSES = [
    { k: 'not_started', label: 'Not started', color: '#64748b' },
    { k: 'staked', label: 'Staked out', color: '#7c3aed' },
    { k: 'installed', label: 'Installed', color: '#2563eb' },
    { k: 'inspected', label: 'Inspected', color: '#16a34a' },
    { k: 'issue', label: 'Issue', color: '#dc2626' },
  ];
  const SCHEDULES = ['Lighting', 'Signal', 'ITS'];

  // Table titles (compared without spaces). Order matters: longer / more specific first.
  const TITLES = [
    [/^SIGNALPOLESCHEDULE$/, 'signalpole'],
    [/^(STREET)?(LIGHTING)?LUMINAIRESCHEDULE$/, 'lightpole'],
    [/^(LIGHT(ING)?)?POLESCHEDULE$/, 'pole'],            // ITS pole schedule, or lighting pole schedule (decided by sheet)
    [/^PULLBOXSCHEDULE$/, 'pullbox'],
    [/^CONDUIT(RUN|ANDCONDUCTOR)?SCHEDULE$/, 'conduit'],
    [/^CABINETSCHEDULE$/, 'cabinet'],
    [/^SERVICEPEDESTAL(LOCATION)?SCHEDULE$/, 'pedestal'],
    [/^DMSSCHEDULE$/, 'dms'],
    [/^CCTV(CAMERA)?SCHEDULE$/, 'cctv'],
    [/^RWIS(STATION)?SCHEDULE$/, 'rwis'],
    [/^LOOPDETECTORSCHEDULE$/, 'loop'],
  ];
  const titleKind = s => { const c = String(s || '').replace(/[^A-Z]/gi, '').toUpperCase(); const t = TITLES.find(([rx]) => rx.test(c)); return t ? t[1] : null; };
  // OCR titles: allow one or two misread letters
  function fuzzyTitleKind(s) {
    const c = String(s || '').replace(/[^A-Z0-9]/gi, '').toUpperCase().replace(/0/g, 'O').replace(/[1|]/g, 'I').replace(/5/g, 'S');
    if (!/SCH|HEDU|EDULE/.test(c)) return null;
    const k = titleKind(c); if (k) return k;
    const cands = { SIGNALPOLESCHEDULE: 'signalpole', STREETLIGHTINGLUMINAIRESCHEDULE: 'lightpole', LUMINAIRESCHEDULE: 'lightpole', POLESCHEDULE: 'pole', PULLBOXSCHEDULE: 'pullbox', CONDUITRUNSCHEDULE: 'conduit', CONDUITSCHEDULE: 'conduit', CABINETSCHEDULE: 'cabinet', SERVICEPEDESTALLOCATIONSCHEDULE: 'pedestal', DMSSCHEDULE: 'dms', CCTVSCHEDULE: 'cctv', RWISSCHEDULE: 'rwis', LOOPDETECTORSCHEDULE: 'loop' };
    let best = null;
    for (const [t, k2] of Object.entries(cands)) { const d = lev(c, t); if (d <= Math.max(1, Math.floor(t.length / 8)) && (!best || d < best.d)) best = { d, k: k2 }; }
    return best ? best.k : null;
  }
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 3) return 99;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }

  // ═══════════════════════ Rules (ruling lines) from pixels ═══════════════════════
  // gray: Uint8Array luminance, W×H.  Returns { h:[{y,x0,x1}], v:[{x,y0,y1}] } in pixels.
  function findRules(gray, W, H, minLen) {
    // 190: a hairline that falls between two pixel rows is two rows of gray (163), not one of black. Missing it joined
    // two table rows into one. Text has no runs this long, so the light limit is safe.
    const dark = 190, hs = [], vs = [];
    // horizontal runs per pixel row
    const rowRuns = [];
    for (let y = 0; y < H; y++) {
      const runs = []; let s = -1; const o = y * W;
      for (let x = 0; x <= W; x++) {
        const d = x < W && gray[o + x] < dark;
        if (d) { if (s < 0) s = x; } else if (s >= 0) { if (x - s >= minLen) runs.push([s, x - 1]); s = -1; }
      }
      rowRuns.push(runs);
    }
    // merge runs on adjacent rows (thick lines) into one segment
    let open = [];
    for (let y = 0; y <= H; y++) {
      const runs = y < H ? rowRuns[y] : [], next = [];
      for (const r of runs) {
        const o = open.find(g => g.yEnd === y - 1 && r[0] <= g.x1 + 2 && r[1] >= g.x0 - 2);
        if (o) { o.x0 = Math.min(o.x0, r[0]); o.x1 = Math.max(o.x1, r[1]); o.yEnd = y; o.ys += y; o.n++; next.push(o); }
        else next.push({ x0: r[0], x1: r[1], yStart: y, yEnd: y, ys: y, n: 1 });
      }
      for (const g of open) if (!next.includes(g)) { if (g.yEnd - g.yStart < 6) hs.push({ y: g.ys / g.n, x0: g.x0, x1: g.x1 }); }
      open = next;
    }
    // vertical runs per pixel column
    let vopen = [];
    for (let x = 0; x <= W; x++) {
      const runs = [];
      if (x < W) { let s = -1; for (let y = 0; y <= H; y++) { const d = y < H && gray[y * W + x] < dark; if (d) { if (s < 0) s = y; } else if (s >= 0) { if (y - s >= minLen * 0.6) runs.push([s, y - 1]); s = -1; } } }
      const next = [];
      for (const r of runs) {
        const o = vopen.find(g => g.xEnd === x - 1 && r[0] <= g.y1 + 2 && r[1] >= g.y0 - 2);
        if (o) { o.y0 = Math.min(o.y0, r[0]); o.y1 = Math.max(o.y1, r[1]); o.xEnd = x; o.xs += x; o.n++; next.push(o); }
        else next.push({ y0: r[0], y1: r[1], xStart: x, xEnd: x, xs: x, n: 1 });
      }
      for (const g of vopen) if (!next.includes(g)) { if (g.xEnd - g.xStart < 6) vs.push({ x: g.xs / g.n, y0: g.y0, y1: g.y1 }); }
      vopen = next;
    }
    return { h: hs, v: vs };
  }
  function grayOf(canvas) {
    const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height, d = ctx.getImageData(0, 0, W, H).data, g = new Uint8Array(W * H), green = new Uint8Array(W * H);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) {
      const r = d[i], gg = d[i + 1], b = d[i + 2];
      g[j] = (r * 3 + gg * 6 + b) / 10;
      green[j] = gg > r + 40 && gg > b + 30 && (gg < 235 || r < 170 && b < 170) ? 1 : 0;   // also pure bright green, but not a pale green fill
    }
    return { gray: g, green, W, H };
  }

  // ═══════════════════════ Tables on one page ═══════════════════════
  // page = { words:[{str,x0,x1,y,h,conf?}] in points, rules (points), w, h, titles:[{kind,x0,x1,y,h}] }
  // Two columns with the same header would overwrite each other's values. The usual case: the GROUND / POWER labels over
  // the conductor columns are missing from the text (drawn sideways or as lines), leaving "POWER #8" twice; the standard
  // schedule has GROUND first, then POWER. Other repeats (CON. RUN over sheet # | run #, ...) are left as they are:
  // columnRoles finds those by position.
  function dedupePaths(cols) {
    const by = new Map();
    for (const c of cols) if (c.path) { if (!by.has(c.path)) by.set(c.path, []); by.get(c.path).push(c); }
    for (const [p, list] of by) {
      if (list.length < 2) continue;
      const m = p.match(/^(.*?\b(?:POWER|CONDUCTORS?))\s+((?:#|NO\.\s*)\S+)$/);
      if (m && list.length === 2 && !/\b(GRD|GROUND|PWR)\b/.test(p)) { list[0].path = `${m[1]} GRD ${m[2]}`; list[1].path = `${m[1]} PWR ${m[2]}`; }
    }
  }
  // Returns [{ kind, box, cols:[{x0,x1,path}], rows:[{y0,y1,cells:{colIndex: text}, sub:[{colIndex:text}], conf, green}] }]
  function tablesOnPage(page) {
    const out = [];
    for (const t of page.titles) {
      const tb = tableFrame(page, t); if (!tb) continue;
      const tab = readTable(page, tb, t.kind); if (tab) out.push(tab);
    }
    return out;
  }
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  function tableFrame(page, t) {
    const cx = (t.x0 + t.x1) / 2, H = page.rules.h, V = page.rules.v, th = t.h || 6;
    // top border: the nearest long rule above the title whose span covers the title
    const tops = H.filter(r => r.y < t.y && t.y - r.y < th * 2.6 && r.x0 <= t.x0 + 2 && r.x1 >= t.x1 - 2).sort((a, b) => b.y - a.y);
    let top = tops[0];
    // some tables have no rule above the title: use the first rule below it
    if (!top) { const below = H.filter(r => r.y > t.y && r.y - t.y < th * 2 && r.x0 <= cx && r.x1 >= cx).sort((a, b) => a.y - b.y); if (!below.length) return null; top = { ...below[0], y: t.y - th }; }
    const x0 = top.x0, x1 = top.x1, w = x1 - x0, tol = Math.max(2, w * 0.006);
    // bottom: the left border goes down from the top
    const left = V.filter(v => near(v.x, x0, tol * 2) && v.y0 <= top.y + th * 3 && v.y1 > top.y + th).sort((a, b) => b.y1 - a.y1)[0];
    let bottom = left ? left.y1 : null;
    // or follow full-width rules down while they keep coming
    if (!bottom) {
      let y = top.y; const full = H.filter(r => r.y > top.y && near(r.x0, x0, tol * 3) && r.x1 > x0 + w * 0.6).sort((a, b) => a.y - b.y);
      for (const r of full) { if (r.y - y > th * 8) break; y = r.y; }
      bottom = y;
    }
    // the next title below (several tables in one frame never happens on NDOT sheets, but stop at one anyway)
    const nextTitle = page.titles.filter(o => o !== t && o.y > t.y + th && o.x0 < x1 && o.x1 > x0).sort((a, b) => a.y - b.y)[0];
    if (nextTitle && nextTitle.y - th < bottom) bottom = Math.min(bottom, nextTitle.y - th * 1.5);
    if (bottom - top.y < th * 3) return null;
    return { x0, x1, y0: top.y, y1: bottom, tol, title: t };
  }

  const HEADWORD = /^(COMMENTS?|REMARKS|STATION|OFFSET|NO\.?|FROM|TO|TYPE|SHEET|MOVEMENT)$/;
  function readTable(page, tb, kind) {
    const { x0, x1, y0, y1, tol } = tb, w = x1 - x0;
    const inBox = (x, y) => x >= x0 - 1 && x <= x1 + 1 && y >= y0 - 1 && y <= y1 + 1;
    const words = page.words.filter(wd => inBox((wd.x0 + wd.x1) / 2, wd.y));
    const H = page.rules.h.filter(r => r.y > y0 + 0.5 && r.y <= y1 + 1 && r.x1 > x0 + 2 && r.x0 < x1 - 2);
    const V = page.rules.v.filter(v => v.x > x0 + tol && v.x < x1 - tol && v.y1 > y0 && v.y0 < y1);
    // full-width rules split rows
    const isFull = r => r.x0 <= x0 + tol * 3 && r.x1 >= x1 - tol * 3;
    let fullYs = cluster(H.filter(isFull).map(r => r.y), 1.5);
    fullYs = fullYs.filter(y => y > y0 + 1);
    // header bottom: the first full rule below the COMMENTS header word (it spans every header row), else below the
    // lowest header keyword
    const tH = tb.title.h || 6;
    const hw = words.filter(wd => wd.y > tb.title.y + tH * 0.6 && wd.y < tb.title.y + tH * 9 && HEADWORD.test(wd.str.toUpperCase().replace(/[^A-Z.]/g, '')));
    const comm = hw.filter(wd => /^COMMENTS?$|^REMARKS$/.test(wd.str.toUpperCase().replace(/[^A-Z]/g, '')));
    const anchorY = comm.length ? Math.max(...comm.map(c => c.y)) : hw.length ? Math.max(...hw.map(c => c.y)) : tb.title.y + tH * 2;
    let hb = fullYs.find(y => y > anchorY + 1);
    if (hb == null) return null;
    // a header row with only group labels can have its own full rule below COMMENTS when COMMENTS sits low: keep going
    // while the band below still holds header-only words
    for (let guard = 0; guard < 3; guard++) {
      const nxt = fullYs.find(y => y > hb + 1); if (nxt == null) break;
      const band = words.filter(wd => wd.y > hb && wd.y < nxt);
      if (band.length && band.every(wd => /^[A-Z().#'\/\-]+$/.test(wd.str) && !/\d/.test(wd.str)) && band.some(wd => /^(NO\.|LUM|QUAD|TYPE|EX\.?)$/.test(wd.str))) {
        // header continuation only if no row id is there (an all-letter data row like "CAB" has digits elsewhere)
        hb = nxt;
      } else break;
    }
    // columns: vertical rules that run through the data area
    const dataH = y1 - hb;
    const vx = cluster(V.filter(v => Math.min(v.y1, y1) - Math.max(v.y0, hb) > Math.min(dataH * 0.5, tH * 3)).map(v => v.x), Math.max(1.5, tol));
    const bounds = [x0, ...vx.filter(x => x > x0 + tol && x < x1 - tol), x1];
    const cols = [];
    for (let i = 0; i < bounds.length - 1; i++) if (bounds[i + 1] - bounds[i] > 2) cols.push({ x0: bounds[i], x1: bounds[i + 1], parts: [] });
    if (cols.length < 2) return null;
    // header labels → column paths.  A label belongs to the header cell around it (vertical rules at its height)
    const titleBottom = Math.min(...[...H.filter(r => r.y > tb.title.y && r.y < hb - 0.5).map(r => r.y), hb]);
    const headWords = words.filter(wd => wd.y > titleBottom && wd.y < hb);
    for (const ph of headWords) {
      const cx = (ph.x0 + ph.x1) / 2, part = { y: ph.y, x: ph.x0, str: ph.str };
      const vAt = V.filter(v => v.y0 <= ph.y + 1 && v.y1 >= ph.y - 1).map(v => v.x);
      const L = Math.max(x0, ...vAt.filter(x => x <= cx)), R = Math.min(x1, ...vAt.filter(x => x >= cx));
      const under = cols.filter(c => c.x0 >= L - tol && c.x1 <= R + tol);
      if (under.length) under.forEach(c => c.parts.push(part));
      else { const c = cols.find(cc => cx >= cc.x0 && cx <= cc.x1); if (c) c.parts.push(part); }
    }
    for (const c of cols) c.path = mergeLines(c.parts).replace(/\s+/g, ' ').trim().toUpperCase();
    dedupePaths(cols);
    // rows
    const rowYs = fullYs.filter(y => y > hb + 0.5 && y <= y1 + 1);
    let edges = [hb, ...rowYs]; if (y1 - edges[edges.length - 1] > tH * 1.2) edges.push(y1);
    edges = splitMissedRules(edges, words, cols, H);
    const rows = [];
    for (let i = 0; i < edges.length - 1; i++) {
      const ra = edges[i], rb = edges[i + 1]; if (rb - ra < 2) continue;
      const rw = words.filter(wd => wd.y > ra && wd.y < rb);
      if (!rw.length) continue;
      // sub-row rules inside the row (partial width)
      const subYs = cluster(H.filter(r => !isFull(r) && r.y > ra + 1.5 && r.y < rb - 1.5).map(r => r.y), 1.5);
      const row = { y0: ra, y1: rb, cells: {}, sub: [], conf: 100, words: rw.length, greens: {}, split: new Set() };
      const subWords = [];
      const byCol = new Map();
      for (const wd of rw) {
        const cx = (wd.x0 + wd.x1) / 2;
        let ci = cols.findIndex(c => cx >= c.x0 && cx < c.x1); if (ci < 0) continue;
        if (!byCol.has(ci)) byCol.set(ci, []); byCol.get(ci).push(wd);
        if (wd.conf != null) { row.conf = Math.min(row.conf, wd.conf); row.cconf = row.cconf || {}; row.cconf[ci] = Math.min(row.cconf[ci] == null ? 100 : row.cconf[ci], wd.conf); }
      }
      for (const [ci, ws] of byCol) {
        // sub-row index from the sub-row rules that cross this column
        const c = cols[ci], cmid = (c.x0 + c.x1) / 2;
        const ys = subYs.filter(y => H.some(r => !isFull(r) && near(r.y, y, 1.6) && r.x0 <= cmid && r.x1 >= cmid));
        if (ys.length) {
          row.split.add(ci);
          for (const wd of ws) { const k = ys.filter(y => y < wd.y).length; subWords.push([k, ci, wd]); (row.sub[k] = row.sub[k] || {}); row.sub[k][ci] = joinWords([...(row.sub[k][ci] ? [] : []), wd], row.sub[k][ci]); }
          // a column split into sub-rows also gets the joined text at row level
          row.cells[ci] = joinLines(ws);
        } else row.cells[ci] = joinLines(ws);
      }
      // single-row tables written on several text lines in one row band (no sub-rules): lines become sub-rows
      if (!row.sub.length) {
        const lines = cluster(rw.map(wd => wd.y), Math.max(1.2, median(rw.map(wd => wd.h)) * 0.55));
        if (lines.length > 1) for (const [ci, ws] of byCol) for (const wd of ws) { const k = nearestIndex(lines, wd.y); subWords.push([k, ci, wd]); (row.sub[k] = row.sub[k] || {}); row.sub[k][ci] = joinWords([wd], row.sub[k][ci]); }
      }
      // which cells are drawn in green, for the row and for each of its lines; the row is green when all of them are
      if (page.greenAt) {
        const isGreen = ws => page.greenAt(ws.map(wd => ({ x0: wd.x0, x1: wd.x1, y0: Math.max(ra, wd.y - wd.h * 0.6), y1: Math.min(rb, wd.y + wd.h * 0.6) })));
        for (const [ci, ws] of byCol) row.greens[ci] = isGreen(ws);
        row.subGreens = row.sub.map((s, k) => Object.fromEntries(Object.keys(s).map(ci => [ci, isGreen(subWords.filter(w => w[0] === k && w[1] === +ci).map(w => w[2]))])));
        row.green = allGreen(row, cols);
      }
      row.subGreens = (row.subGreens || []).filter(Boolean); row.sub = row.sub.filter(Boolean);
      noteExInk(page, cols, row);
      rows.push(row);
    }
    return { kind, box: { x0, y0, x1, y1 }, cols, rows, headerBottom: hb, page: page.page };
  }
  // A rule between two rows that wasn't found (faint, broken or not full width on a scan) leaves two rows in one band,
  // read as one item ("05 20" + "05 21" \u2192 052021). A band about twice as tall as the table's usual row, with a
  // new value in its first column on each text line, is split between those lines. A signal pole's head lines
  // don't split: its number is on the first line only.
  function splitMissedRules(edges, words, cols, H) {
    const bands = [];
    for (let i = 0; i < edges.length - 1; i++) bands.push({ a: edges[i], b: edges[i + 1], ws: words.filter(wd => wd.y > edges[i] && wd.y < edges[i + 1]) });
    const hs = bands.filter(b => b.ws.length && b.b - b.a >= 2).map(b => b.b - b.a), typ = median(hs);
    if (!typ || hs.length < 3) return edges;
    const out = [edges[0]];
    for (const bd of bands) {
      if (bd.ws.length && bd.b - bd.a > typ * 1.7) {
        const first = cols.find(c => bd.ws.some(wd => (wd.x0 + wd.x1) / 2 >= c.x0 && (wd.x0 + wd.x1) / 2 < c.x1));
        const wh = median(bd.ws.map(wd => wd.h)) || 6;
        const lines = cluster(bd.ws.map(wd => wd.y), Math.max(1.2, wh * 0.55));
        const idLines = first ? lines.filter(ly => bd.ws.some(wd => Math.abs(wd.y - ly) < wh * 0.55 && (wd.x0 + wd.x1) / 2 >= first.x0 && (wd.x0 + wd.x1) / 2 < first.x1)) : [];
        if (idLines.length >= 2 && idLines.length <= Math.round((bd.b - bd.a) / typ) + 1) {
          for (let k = 1; k < idLines.length; k++) {
            // at a (partial) rule between the two lines when there is one, else halfway
            const lo = Math.max(...lines.filter(ly => ly < idLines[k])), hi = idLines[k];
            const r = H.filter(x => x.y > lo + wh * 0.3 && x.y < hi - wh * 0.3).sort((x, y) => (y.x1 - y.x0) - (x.x1 - x.x0))[0];
            const cut = r ? r.y : (lo + hi) / 2;
            if (cut > bd.a + 1 && cut < bd.b - 1) out.push(cut);
          }
        }
      }
      out.push(bd.b);
    }
    return out;
  }
  // EX. columns: one mark per cell. OCR can read an X as "xX", "X." or "XX" (two lines), or miss a faint (green) one.
  // On scanned sheets readTable notes the EX. cells with ink in them (row.exInk); once the cells are final (after the
  // second OCR pass) a cell with ink and no text gets an X, and its item is marked to check.
  const EX_INK = 0.006;    // densest text-line band of the cell, rules left out: empty cells read 0, an X 0.01 to 0.08
  function noteExInk(page, cols, row) {
    if (!page.inkAt) return;
    for (const [ci, c] of cols.entries()) if (/(^|\s)EX\.?$/.test(c.path || '') && page.inkAt(c.x0, row.y0, c.x1, row.y1) >= EX_INK) (row.exInk = row.exInk || []).push(ci);
  }
  function settleExMarks(row, exCols) {
    const seen = [];
    for (const ci of exCols) {
      const t = clean(row.cells[ci]);
      if (t && /^[xX\u00d7\u2715*\s.,'`]+$/.test(t) && /[xX\u00d7\u2715]/.test(t)) row.cells[ci] = 'X';
      else if (!t && (row.exInk || []).includes(ci)) { row.cells[ci] = 'X'; seen.push(ci); }
    }
    return seen;
  }
  function cluster(vals, tol) {
    const s = [...vals].sort((a, b) => a - b), out = [];
    for (const v of s) { const l = out[out.length - 1]; if (l && v - l.v <= tol) { l.sum += v; l.n++; l.v = v; } else out.push({ v, sum: v, n: 1 }); }
    return out.map(c => c.sum / c.n);
  }
  const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  const nearestIndex = (arr, v) => { let b = 0; arr.forEach((a, i) => { if (Math.abs(a - v) < Math.abs(arr[b] - v)) b = i; }); return b; };
  function joinWords(ws, prev) { const s = ws.sort((a, b) => a.x0 - b.x0).map(w => w.str).join(' '); return prev ? prev + ' ' + s : s; }
  // words → text, line by line (top to bottom), words left to right
  function joinLines(ws) {
    const h = median(ws.map(w => w.h)) || 6, lines = [];
    for (const w of [...ws].sort((a, b) => a.y - b.y)) { const l = lines[lines.length - 1]; if (l && Math.abs(w.y - l.y) < h * 0.55) l.ws.push(w); else lines.push({ y: w.y, ws: [w] }); }
    return lines.map(l => l.ws.sort((a, b) => a.x0 - b.x0).map(w => w.str).join(' ')).join(' ');
  }
  function mergeLines(parts) {
    const lines = []; for (const p of [...parts].sort((a, b) => a.y - b.y)) { const l = lines[lines.length - 1]; if (l && Math.abs(p.y - l.y) < 2) l.ps.push(p); else lines.push({ y: p.y, ps: [p] }); }
    return lines.map(l => l.ps.sort((a, b) => a.x - b.x).map(p => p.str).join(' ')).join(' ');
  }
  // header words → phrases (words close together on one line)
  function phrasesOf(ws) {
    const h = median(ws.map(w => w.h)) || 6, lines = [];
    for (const w of [...ws].sort((a, b) => a.y - b.y)) { const l = lines[lines.length - 1]; if (l && Math.abs(w.y - l.y) < h * 0.5) l.ws.push(w); else lines.push({ y: w.y, ws: [w] }); }
    const out = [];
    for (const l of lines) {
      let cur = null;
      for (const w of l.ws.sort((a, b) => a.x0 - b.x0)) {
        if (cur && w.x0 - cur.x1 < h * 0.9) { cur.str += ' ' + w.str; cur.x1 = w.x1; }
        else { cur = { str: w.str, x0: w.x0, x1: w.x1, y: l.y }; out.push(cur); }
      }
    }
    return out;
  }

  // ═══════════════════════ Rows → items ═══════════════════════
  const clean = s => String(s == null ? '' : s).replace(/[“”″]/g, '"').replace(/[‘’′]/g, "'").replace(/\s+/g, ' ').trim();
  const isX = s => /^[xX×]$/.test(clean(s));
  // Station: "512+34", "512 + 34", OCR "512434" / "512+3O"
  function parseSta(s) {
    const t = clean(s).replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/\s/g, '');
    let m = t.match(/(\d{1,4})\+(\d{2}(?:\.\d+)?)/);
    if (m) return { sta: +m[1] * 100 + +m[2], sure: true };
    m = t.match(/^(\d{1,4})[4t](\d{2})$/); if (m) return { sta: +m[1] * 100 + +m[2], sure: false };
    m = t.match(/^(\d{3,4})(\d{2})$/); if (m) return { sta: +m[1] * 100 + +m[2], sure: false };
    return null;
  }
  function parseOff(s) {
    const t = clean(s).replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
    const m = t.match(/(\d+(?:\.\d+)?)\s*['′`]?/); return m ? +m[1] : null;
  }
  // Is an OCR'd offset doubtful?  cellText = the reading used, checkText = a second, independent read (null: none).
  // → null (fine) or { read, alt }: letters in the cell ("Is" → 1), or the two reads give different numbers.
  function offsetDoubt(cellText, checkText) {
    const t = clean(cellText); if (!t) return null;
    const read = parseOff(t);
    if (/[^0-9'"′`.\s°]/.test(t)) return { read: read == null ? t : read, alt: null };
    if (checkText == null) return null;
    const alt = parseOff(checkText);
    if (alt == null) return { read, alt: null };
    return alt !== read ? { read, alt } : null;
  }
  function parseSide(s) { const t = clean(s).toUpperCase().replace(/[^A-Z]/g, ''); return /^L/.test(t) ? 'LT' : /^R/.test(t) ? 'RT' : t === 'CL' ? 'CL' : ''; }
  const alignOf = s => { const m = clean(s).match(/"?\s*([A-Za-z][A-Za-z0-9]{0,4})\s*"?/); return m ? m[1].toUpperCase() : ''; };
  // Item numbers: "03 01" → 0301, "03 a" → 03a, "04 A" → 04A, "CAB 02B" → CAB 02B
  function itemNoOf(kind, raw) {
    const t = clean(raw).replace(/[()]/g, ' ').trim();
    if (['cabinet', 'pedestal', 'dms', 'cctv', 'rwis'].includes(kind)) return t.replace(/\s+/g, ' ');
    const m = t.match(/^(\d{1,3})\s*[-.\s]?\s*([A-Za-z]{1,2}|\d{1,3})$/);
    if (!m) return t.replace(/\s+/g, '');
    const g = m[1].padStart(2, '0');
    let q = m[2];
    if (/^\d+$/.test(q)) q = q.padStart(2, '0');
    else q = kind === 'pullbox' ? q.toLowerCase() : q.toUpperCase();
    return g + q;
  }
  const searchKey = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  // Find what each column holds, from its header path
  function columnRoles(tab) {
    const cols = tab.cols, roles = {};
    const P2 = cols.map(c => (c.path || '').replace(/\s+/g, ''));
    const find = (rx, from = 0) => { for (let i = from; i < P2.length; i++) if (rx.test(P2[i])) return i; return -1; };
    const all = (rx) => P2.map((p, i) => rx.test(p) ? i : -1).filter(i => i >= 0);
    // id: the first column(s) with the same path (NO. / CON. RUN / LABEL/NAME / SHEET)
    let idc = [0]; if (P2[1] != null && P2[1] === P2[0]) idc.push(1);
    if (tab.kind === 'loop') { const ph = all(/PHASE|CHANNEL/); idc = [find(/SHEET/)].filter(i => i >= 0); roles.phase = ph[0]; roles.channel = ph.length > 1 ? ph[1] : ph[0]; }
    roles.id = idc;
    const st = all(/STATION/); roles.station = st;
    roles.offset = find(/OFFSET/); roles.side = find(/LT[\/I1l|]{0,2}RT|^SIDE$/);
    // EX. column belonging to the main item: the first one after the side column (or after station), not the one of
    // a pole's wires or luminaire
    roles.exAll = all(/EX\.?$/);
    const exs = roles.exAll.filter(i => !/^(IN-?POLE|LUMINAIRE)/.test(P2[i]));
    const after = Math.max(roles.side, roles.offset, st.length ? st[st.length - 1] : -1, idc[idc.length - 1]);
    roles.ex = exs.find(i => i > after); if (roles.ex == null) roles.ex = exs[0];
    if (tab.kind === 'conduit') { roles.ex = exs.find(i => i > find(/LEN/)); if (roles.ex == null) roles.ex = exs[0]; }
    roles.remove = find(/REMOVEEXISTING$/); roles.modify = find(/MODIFYEXISTING/);
    roles.comments = find(/COMMENTS|REMARKS/);
    roles.from = find(/^FROM$/); roles.to = find(/^TO$/); roles.len = find(/^LEN|LINFT|LENGTH/); roles.drill = find(/DIR\.?DRILL/);
    // type: the first TYPE (pole type in a luminaire table; pull box / cabinet type)
    roles.type = find(/TYPE$/);
    if (tab.kind === 'lightpole') { const lt = all(/LUMINAIRE.*TYPE$/); roles.lumType = lt.length ? lt[lt.length - 1] : -1; }
    if (tab.kind === 'signalpole') { roles.hQuad = find(/SIGNALS\(?VEH.*QUAD/); roles.hMount = find(/SIGNALS\(?VEH.*MOUNT/); roles.hType = find(/SIGNALS\(?VEH.*TYPE/); }
    return roles;
  }

  // Is a whole row drawn in green? (its comment and EX. marks can be black)
  function allGreen(row, cols) {
    const known = Object.entries(row.greens).filter(([ci, g]) => g != null && !/COMMENT|REMARK|EX\.?$/.test(cols[ci].path)).map(e => e[1]);
    return known.length > 0 && known.every(Boolean);
  }

  // What is existing in one row: a function (column, sub-row or null) -> true / false.  A cell drawn in green is existing.
  // Each group of columns (CONDUIT, POWER, FIBER ...) can have its own EX. column: when nothing in the group is green
  // (plans printed in black), an X there marks the group. An EX. column without a group stands for the whole row.
  function existingParts(tab, row, R) {
    const path = i => (tab.cols[i] && tab.cols[i].path) || '';
    const groups = R.exAll.map(i => ({ i, pre: path(i).replace(/\s*EX\.?$/, '') })).sort((a, b) => b.pre.length - a.pre.length);
    const groupOf = ci => groups.find(g => g.pre === '' || path(ci).startsWith(g.pre + ' '));
    const says = v => clean(v) && !/^[-\u2013]+$/.test(clean(v));
    const inGreen = new Set(Object.keys(row.cells).filter(ci => row.greens && says(row.cells[ci]) && (row.greens[ci] || (row.subGreens || []).some(s => s[ci]))).map(ci => groupOf(+ci)));
    return (ci, k) => {
      if (ci == null || ci < 0) return false;
      if (row.green) return true;
      const line = k == null ? null : (row.subGreens || [])[k];
      if (line && line[ci] != null ? line[ci] : (row.greens || {})[ci]) return true;
      const g = groupOf(ci); if (!g || inGreen.has(g)) return false;
      const own = k != null && row.split && row.split.has(g.i);        // one mark per line
      return /^X( X)*$/i.test(clean(own ? (row.sub[k] || {})[g.i] : row.cells[g.i]));
    };
  }

  // One table → items.  ctx = { schedule, sheet, page, file }
  function itemsFromTable(tab, ctx) {
    const R = columnRoles(tab), items = [];
    let kind = tab.kind;
    // a conduit table numbered "#" (solar / equipment wiring detail) is not a plan conduit-run schedule
    if (kind === 'conduit' && !/RUN|NO/.test((tab.cols[0].path || '').replace(/\s+/g, ''))) return items;
    if (kind === 'pole') kind = ctx.schedule === 'Lighting' ? 'lightpole' : 'itspole';
    const cell = (row, i) => (i == null || i < 0) ? '' : clean(row.cells[i]);
    for (const row of tab.rows) {
      let idRaw = R.id.map(i => cell(row, i)).join(' ').trim();
      if (/^(NO\.?|TOTAL)$/i.test(idRaw)) continue;
      // a row with data but no readable number is kept (flagged) so it can be fixed in the preview
      const filled = Object.values(row.cells).filter(v => clean(v)).length;
      if (!/[0-9A-Za-z]/.test(idRaw)) { if (filled < 3) continue; idRaw = ''; }
      const it = { kind, schedule: ctx.schedule, sheet: ctx.sheet, page: ctx.page, flags: [], fields: {}, sub: [] };
      // where the row is on the page, for the preview's sheet snippet (not saved)
      const colX = ix => ix.filter(i => i != null && i >= 0 && tab.cols[i]).map(i => ({ x0: tab.cols[i].x0, x1: tab.cols[i].x1 }));
      it.src = { page: ctx.page, x0: tab.box.x0, x1: tab.box.x1, y0: row.y0, y1: row.y1, cols: { number: colX(R.id), station: colX(R.station), offset: colX([R.offset]), side: colX([R.side]), from: colX([R.from, R.to]), ex: colX(R.exAll) } };
      if (kind === 'loop') {
        const ch = cell(row, R.channel), sheet = cell(row, R.id[0]);
        it.itemNo = (sheet + '-' + ch).toUpperCase().replace(/\s+/g, '');
      } else it.itemNo = idRaw ? itemNoOf(kind, idRaw) : '?' + (items.length + 1);
      if (!idRaw) it.flags.push('number unreadable');
      // station
      if (R.station.length) {
        if (row.cconf && R.station.length > 1) it._lconf = row.cconf[R.station[0]];
        if (row.cconf) it._idconf = Math.min(...R.id.map(i => row.cconf[i] == null ? 100 : row.cconf[i]));
        // two station cells: alignment label | NNN+NN (a label can end in a digit, "L1", so parse them apart)
        const two = R.station.length > 1, sTxt = R.station.map(i => cell(row, i)).join(' ');
        const numTxt = two ? R.station.slice(1).map(i => cell(row, i)).join(' ') : sTxt;
        const m = numTxt.match(/^(.*?)(\d[\d\s]*[+4t]?\s*\d{2}(?:\.\d+)?)\s*$/);
        const ps = parseSta(m ? m[2] : numTxt);
        it.align = alignOf(two ? cell(row, R.station[0]) : (m ? m[1] : '')) || '';
        if (ps) { it.sta = ps.sta; if (!ps.sure) it.flags.push('station read uncertain'); } else if (sTxt) it.flags.push('station unreadable'); else it.flags.push('no station');
        it.staText = sTxt;
      }
      if (R.offset >= 0) { const o = parseOff(cell(row, R.offset)); if (o == null) it.flags.push(cell(row, R.offset) ? 'offset unreadable' : 'no offset'); else it.offAbs = o; }
      if (R.side >= 0) { it.side = parseSide(cell(row, R.side)); if (!it.side && it.offAbs) it.flags.push('no LT/RT'); }
      if (it.offAbs != null) it.off = it.side === 'LT' ? -it.offAbs : it.offAbs;
      // it.existing: the item itself (a run's conduit, a pole). Parts of the row that differ from it: exParts / exSub (a run's
      // columns), lumEx (a pole's luminaire). greenCells: what is drawn in green, so exports can show it green ('#' = its number)
      const exSeen = settleExMarks(row, R.exAll);
      const isEx = existingParts(tab, row, R), marked = R.ex != null && R.ex >= 0 && isX(cell(row, R.ex));
      if (row.green) it.green = true;
      it.greenCells = Object.keys(row.cells).filter(ci => row.greens && row.greens[ci]).map(ci => R.id.includes(+ci) ? '#' : tab.cols[ci].path).filter((h, i, a) => h && a.indexOf(h) === i);
      if (kind === 'conduit') {
        const parts = k => Object.keys(k == null ? row.cells : row.sub[k]).filter(ci => clean((k == null ? row.cells : row.sub[k])[ci]) && isEx(+ci, k)).map(ci => tab.cols[ci].path).filter(Boolean);
        const ofRun = (cells, k) => Object.keys(cells).filter(ci => /^CONDUIT/.test(tab.cols[ci].path || '') && !R.exAll.includes(+ci) && clean(cells[ci]) && !/^[-\u2013]+$/.test(clean(cells[ci]))).map(ci => isEx(+ci, k));
        // a cell that isn't split into lines stands for the whole run (one conduit, several circuits in it)
        const whole = Object.fromEntries(Object.entries(row.cells).filter(([ci]) => !row.sub.some(s => clean(s[ci]))));
        const own = row.sub.flatMap((s, k) => ofRun(s, k)).concat(ofRun(whole, null));
        it.existing = own.length ? own.every(Boolean) : marked || !!row.green;
        it.exParts = parts(null); it.exSub = [];
      } else {
        // a green number and X with the type in black: a new box or pedestal where an existing one is replaced
        const greenMark = it.greenCells.includes('#') || (marked && !!(row.greens || {})[R.ex]), typed = !!clean(cell(row, R.type));
        it.existing = !!row.green || (typed && greenMark ? isEx(R.type) : marked || (typed ? isEx(R.type) : it.greenCells.includes('#')));
      }
      if (R.lumType >= 0) it.lumEx = isEx(R.lumType);
      if (R.remove >= 0 && isX(cell(row, R.remove))) it.removeExisting = true;
      if (R.type >= 0) it.type = cell(row, R.type).replace(/\bNO[,.]?\s*(?=\d)/g, 'NO. ').replace(/BOX\.\s*MOD/, 'BOX, MOD');
      if (R.lumType >= 0) it.lumType = cell(row, R.lumType);
      if (R.comments >= 0) it.comments = cell(row, R.comments);
      if (R.from >= 0) it.from = cell(row, R.from);
      if (R.to >= 0) it.to = cell(row, R.to);
      if (R.len >= 0) { const l = parseOff(cell(row, R.len)); if (l != null) it.lengthFt = l; }
      if (row.lenAlt != null) it.flags.push(`OCR not sure: length (read ${it.lengthFt}${row.lenAlt ? ' or ' + row.lenAlt : ''})`);
      if (row.unsure) it.flags.push('OCR not sure: count of ' + row.unsure.join(', '));
      if (R.drill >= 0 && isX(cell(row, R.drill))) it.dirDrill = true;
      // OCR: flag rows whose key cells were read with low confidence
      if (row.cconf) {
        const key = [...R.id, ...R.station, R.offset, R.side].filter(i => i != null && i >= 0);
        const low = key.filter(i => row.cconf[i] != null && row.cconf[i] < 40);
        const what = [...new Set(low.map(i => R.id.includes(i) ? 'number' : R.station.includes(i) ? 'station' : i === R.offset ? 'offset' : 'LT/RT'))];
        // offsets are read twice on scanned sheets; two reads that disagree (or letters in the cell) mean "check it"
        const od = R.offset >= 0 && row.check && R.offset in row.check ? offsetDoubt(cell(row, R.offset), row.check[R.offset]) : (R.offset >= 0 ? offsetDoubt(cell(row, R.offset), null) : null);
        if (od && !what.includes('offset')) what.push('offset');
        if (what.length) it.flags.push('OCR not sure: ' + what.join(', ') + (od && od.alt ? ` (read ${od.read} or ${od.alt})` : ''));
      }
      if (exSeen.length) it.flags.push('EX. mark seen but not read: check existing');
      // "REMOVE EXISTING LIGHTING CONDUCTORS" is about what is in the conduit or on the pole, not the item itself
      const cm = it.comments || '', part = /CONDUCTOR|WIRE|CABLE|LUM(INAIRE|'R)/i.test(cm) && !/CONDUIT|POLE|PULL\s*BOX|VAULT|CABINET|PEDESTAL/i.test(cm);
      if (/REMOVE|SALVAGE/i.test(cm) && !/REPLACE/i.test(cm) && !part) it.remove = true;
      // every other column as a plain field
      tab.cols.forEach((c, i) => { const v = cell(row, i); if (v && !R.id.includes(i)) it.fields[c.path || ('COL ' + (i + 1))] = v; });
      // sub-rows (conduits / circuits / heads) as lists of fields
      row.sub.forEach((s, k) => { const o = {}; for (const [ci, v] of Object.entries(s)) { const c = tab.cols[ci]; if (c && clean(v)) o[c.path || ('COL ' + (+ci + 1))] = clean(v); } if (Object.keys(o).length) { it.sub.push(o); if (it.exSub) it.exSub.push(Object.keys(s).filter(ci => isEx(+ci, k)).map(ci => tab.cols[ci].path)); } });
      items.push(it);
      // signal heads: one item per vehicle-signal sub-row
      if (kind === 'signalpole' && R.hType >= 0) {
        const subs = row.sub.length ? row.sub : [row.cells];
        let n = 0;
        for (const [k, s] of subs.entries()) {
          // a head line has a type or a mount (OCR can lose the one-letter type: keep the line, flag it)
          const real = v => /[A-Za-z0-9]/.test(clean(v));
          const ty = real(s[R.hType]) ? headType(clean(s[R.hType])) : '';
          if (!ty && !real(s[R.hMount])) continue;
          const dash = v => /^[-\u2013\u2014_.]+$/.test(clean(v));
          if (!/\dW/i.test(ty) && dash(s[R.hMount]) && dash(s[R.hQuad])) continue;     // a row of dashes: no head here, the type is a misread dash
          n++;
          items.push({ kind: 'head', schedule: ctx.schedule, sheet: ctx.sheet, page: ctx.page, n, pole: it, src: it.src, type: ty, flags: ty ? [] : ['head type unreadable'], existing: isEx(ty ? R.hType : R.hMount, row.sub.length ? k : null), green: !!row.green, greenCells: [],
            fields: { QUAD: clean(s[R.hQuad]), MOUNT: clean(s[R.hMount]), TYPE: ty }, sub: [] });
        }
      }
    }
    if (tab.rows.some(r => r.cconf)) repairOcr(items.filter(i => i.kind !== 'head'), kind, tab);
    // heads take their pole's number and location (after repairs)
    for (const h of items.filter(i => i.kind === 'head')) {
      const p = h.pole; delete h.pole;
      Object.assign(h, { itemNo: p.itemNo + '-H' + h.n, parentNo: p.itemNo, align: p.align, sta: p.sta, off: p.off, offAbs: p.offAbs, side: p.side });
      delete h.n;
    }
    return items;
  }

  // Ways and colors of a signal head: OCR doubles a letter now and then ("2wW3cC" is 2W3C)
  function headType(t) {
    const m = t.toUpperCase().replace(/\s+/g, '').match(/^(\d)W+(\d)C+(?:\/(\d)C+)?$/);
    return m ? `${m[1]}W${m[2]}C${m[3] ? `/${m[3]}C` : ''}` : t;
  }

  // OCR repairs inside one table: one alignment label, numbering sequence, station digit count
  function repairOcr(items, kind, tab) {
    if (kind === 'pedestal') for (const it of items) it.itemNo = it.itemNo.replace(/^[85$]P/i, 'SP').replace(/^SP(?=\d)/i, 'SP-');
    if (kind === 'cabinet') for (const it of items) it.itemNo = it.itemNo.replace(/^C[A4]B\s*/i, 'CAB ');
    // alignment label: the one most rows agree on (read cleanly) is used for garbled ones
    const ok = l => /^[A-Z]{1,3}\d{0,2}$/.test(l || '') && (l || '').length <= 3;
    const votes = {};
    for (const it of items) if (it.align) it.align = it.align.replace(/^([A-Z])[IL|]$/, '$11').replace(/^([A-Z])O$/, '$10');
    for (const it of items) if (ok(it.align)) votes[it.align] = (votes[it.align] || 0) + ((it._lconf == null || it._lconf >= 70) ? 2 : 1);
    const best = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
    if (best) for (const it of items) if (it.align !== best[0] && (!ok(it.align) || (it._lconf != null && it._lconf < 70 && votes[it.align] < best[1]))) { it.align = best[0]; }
    // station: the hundreds part has the same number of digits down a table; an extra leading digit is a stray mark
    const hd = items.filter(i => i.sta != null).map(i => String(Math.floor(i.sta / 100)).length), mode = hd.sort((a, b) => hd.filter(x => x === b).length - hd.filter(x => x === a).length)[0];
    for (const it of items) if (it.sta != null && mode && String(Math.floor(it.sta / 100)).length === mode + 1) { const h = String(Math.floor(it.sta / 100)).slice(1); it.sta = +h * 100 + (it.sta % 100); it.flags.push('station read uncertain'); }
    // numbering: group = 2 digits, sequence = one letter (pull boxes a, b, c / poles A, B, C) or 2 digits; fill a misread one from its neighbours
    if (!['pullbox', 'signalpole', 'pole', 'itspole', 'lightpole', 'conduit'].includes(kind)) return;
    const seqRx = { pullbox: /^(\d{2})([a-z])$/, signalpole: /^(\d{2})([A-Z])$/, pole: /^(\d{2})([A-Z])$/, itspole: /^(\d{2})([A-Z])$/, lightpole: /^(\d{2})(\d{2})$/, conduit: /^(\d{2})(\d{2})$/ }[kind] || /^(\d{2})(\d{2}|[A-Za-z])$/;
    // a doubled letter ("04CC", "04dd") is one letter read twice
    for (const it of items) { const m = String(it.itemNo).match(/^(\d{2})([A-Za-z])\2$/); if (m) it.itemNo = m[1] + m[2]; }
    const parsed = items.map(it => { const m = String(it.itemNo).match(seqRx); return m ? { g: m[1], q: m[2] } : null; });
    // NDOT lettering skips "o" (… n, p, q …)
    const LET = 'abcdefghijklmnpqrstuvwxyz';
    const qi = q => /\d/.test(q) ? +q - 1 : LET.indexOf(q.toLowerCase());
    const qs = (i, like) => /\d/.test(like) ? String(i + 1).padStart(2, '0') : (/[A-Z]/.test(like) ? LET[i].toUpperCase() : LET[i]);
    // a number already used higher up the table was misread (unless the row really repeats)
    const dupe = items.map((it, i) => parsed[i] && items.slice(0, i).some(o => o.itemNo === it.itemNo));
    // 0424, 0025: the count goes on but the group drops back
    const drop = items.map((it, i) => !!(i && parsed[i] && parsed[i - 1] && +parsed[i].g < +parsed[i - 1].g && qi(parsed[i].q) > 0 && qi(parsed[i].q) === qi(parsed[i - 1].q) + 1));
    const good = i => parsed[i] && !dupe[i] && !drop[i] && (items[i]._idconf == null || items[i]._idconf >= 30);
    const guessAt = [];
    for (let i = 0; i < items.length; i++) {
      if (good(i)) continue;
      let j = i; while (j < items.length && !good(j)) j++;      // run i..j-1 of doubtful numbers
      const A = i > 0 ? parsed[i - 1] : null, B = j < items.length ? parsed[j] : null, n = j - i;
      for (let k = 0; k < n; k++) {
        let g = null, q = null;
        // the read text often still has the group digits ("04°." -> 04)
        const hint = (String(items[i + k].itemNo).match(/^(\d{2})/) || [])[1];
        if (A && B && A.g === B.g && qi(B.q) - qi(A.q) === n + 1) { g = A.g; q = qs(qi(A.q) + 1 + k, A.q); }
        else {
          const back = B && (!A || A.g !== B.g) && qi(B.q) - n >= 0 && (qi(B.q) - n === 0 || !A);
          const fwd = A && (!B || B.g !== A.g);
          const useB = back && (!fwd || hint === B.g || (hint !== A.g && qi(B.q) - n === 0));
          if (useB) { g = B.g; q = qs(qi(B.q) - n + k, B.q); }
          else if (fwd) { g = A.g; q = qs(qi(A.q) + 1 + k, A.q); }
        }
        guessAt[i + k] = g && q && qi(q) >= 0 ? g + q : null;
      }
      i = j - 1;
    }
    for (let i = 0; i < items.length; i++) {
      if (good(i)) continue;
      const guess = guessAt[i];
      if (guess) {
        if (guess !== items[i].itemNo) { if (parsed[i] && !dupe[i] && !drop[i] && items[i]._idconf >= 30) continue; items[i].flags = items[i].flags.filter(f => f !== 'number unreadable'); items[i].flags.push('number guessed from neighbours (read "' + (items[i].itemNo[0] === '?' ? '' : items[i].itemNo) + '")'); items[i].itemNo = guess; }
      } else if (!parsed[i] && !items[i].flags.includes('number unreadable')) items[i].flags.push('number unreadable');
    }
  }

  // Check items: duplicate numbers, numbering gaps, missing data
  function checkItems(items) {
    const seen = new Map();
    for (const it of items) {
      const k = it.schedule + '|' + it.kind + '|' + it.itemNo;
      if (seen.has(k)) { const a = seen.get(k); if (JSON.stringify(a.fields) === JSON.stringify(it.fields)) { it.dupOf = a; continue; } it.flags.push('number used twice'); a.flags.includes('number used twice') || a.flags.push('number used twice'); }
      else seen.set(k, it);
      if (!['conduit', 'loop', 'head'].includes(it.kind) && it.sta == null && !it.flags.some(f => /station/.test(f))) it.flags.push('no station');
      if (it.kind === 'conduit' && !it.from && !it.to) it.flags.push('no From / To');
    }
    movedPoles(items);
    return items.filter(it => !it.dupOf);
  }
  // "REINSTALL POLE 03A" on 05E, with 03A on the same schedule: 05E is 03A moved, not a new pole.
  // moved: 'to' (05E), 'from' (03A), 'with' (the heads of both)
  function movedPoles(items) {
    for (const it of items) {
      const m = /pole$/.test(it.kind) && clean(it.comments).toUpperCase().match(/RE-?(?:INSTALL|SET|LOCATE)D?\b.*?\b(\d{1,3} ?[A-Z])\b/); if (!m) continue;
      const no = m[1].replace(' ', ''), from = items.find(o => o !== it && o.kind === it.kind && o.schedule === it.schedule && String(o.itemNo).toUpperCase() === no); if (!from) continue;
      it.moved = 'to'; from.moved = 'from';
      for (const h of items) if (h.kind === 'head' && h.schedule === it.schedule && [it.itemNo, from.itemNo].includes(h.parentNo)) h.moved = 'with';
    }
  }

  // ═══════════════════════ Browser driver ═══════════════════════
  const SHEET_RX = /^(LT|ITS|T|TS|SL|E|SG|EL|ITSS)\s?-?\d{1,3}[A-Z]?$/;
  function scheduleOfSheet(sheet, pageText) {
    const s = (sheet || '').toUpperCase();
    if (/^ITS/.test(s)) return 'ITS';
    if (/^(LT|L|SL|EL|E)\d/.test(s)) return 'Lighting';
    if (/^(T|TS|SG)\d/.test(s)) return 'Signal';
    const t = (pageText || '').toUpperCase();
    if (/ITS SCHEDULE|INTELLIGENT TRANSPORTATION/.test(t)) return 'ITS';
    if (/SIGNAL/.test(t)) return 'Signal';
    if (/LIGHTING|LUMINAIRE/.test(t)) return 'Lighting';
    return '';
  }
  // Sheet number from the top-right title block ("SHEET NO." cell)
  // OCR: "To1" → T01, "LT1O" → LT10, "1TS02" → ITS02
  function sheetToken(str) {
    const t = String(str || '').replace(/[\s.|\[\]]/g, '').toUpperCase().replace(/^1TS|^IT5|^1T5|^LTS(?=\d)/, m => m[0] === 'L' ? 'LT' : 'ITS');
    const m = t.match(/^(ITS|LT|TS|SL|T)([0-9OQDILZSBGR]{1,3})([A-Z]?)$/); if (!m) return '';
    const d = m[2].replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/Z/g, '2').replace(/S/g, '5').replace(/G/g, '6').replace(/R/g, '7').replace(/B/g, '8');
    return /^\d+$/.test(d) ? m[1] + d + m[3] : '';
  }
  function sheetNoOf(words, w, h) {
    const cand = words.filter(x => x.x0 > w * 0.82 && x.y < h * 0.12).map(x => ({ x, t: sheetToken(x.str) })).filter(c => c.t && SHEET_RX.test(c.t));
    if (!cand.length) return '';
    // prefer the word under the "SHEET" heading
    const head = words.find(x => /^SHEE/i.test(x.str) && x.x0 > w * 0.82 && x.y < h * 0.12);
    if (head) cand.sort((a, b) => Math.abs(a.x.x0 - head.x0) - Math.abs(b.x.x0 - head.x0));
    else cand.sort((a, b) => b.x.x0 - a.x.x0);
    return cand[0].t;
  }

  // Render a page and build the page model. words come from the text layer, or OCR (ocr: worker)
  async function pageModel(pdf, p, opts = {}) {
    const ps = P(), pdfjs = await ps.loadPdfJs(), page = await pdf.getPage(p);
    const tx = await ps.pageTextItems(pdfjs, page, p);
    const textOK = ps.textLooksUsable(tx.items);
    const canvas = await ps.OcrPage.render(page, textOK ? (opts.textScale || 2.2) : (opts.ocrScale || 3.4)), scale = canvas.scale;
    ps.freePage(page);
    const { gray, green, W, H } = grayOf(canvas);
    const rp = findRules(gray, W, H, Math.round(14 * scale));
    const rules = { h: rp.h.map(r => ({ y: r.y / scale, x0: r.x0 / scale, x1: r.x1 / scale })), v: rp.v.map(r => ({ x: r.x / scale, y0: r.y0 / scale, y1: r.y1 / scale })) };
    const model = { page: p, w: tx.w, h: tx.h, rules, words: [], titles: [], textOK, scale };
    // boxes (points) -> is their ink green? null when there is too little ink to tell
    model.greenAt = boxes => {
      let g = 0, k = 0;
      for (const { x0, y0, x1, y1 } of boxes) {
        const X0 = Math.max(0, Math.floor(x0 * scale)), X1 = Math.min(W, Math.ceil(x1 * scale)), Y0 = Math.max(0, Math.floor(y0 * scale) + 2), Y1 = Math.min(H, Math.ceil(y1 * scale) - 2);
        for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { const i = y * W + x; if (green[i]) g++; else if (gray[i] < 110) k++; }
      }
      return g + k < 6 ? null : g > k * 0.6;
    };
    if (textOK) {
      model.words = tx.items.flatMap(splitItem);
    } else {
      // share of dark (or green) pixels in a cell, its edges and rules left out, in its densest band one text line high
      model.inkAt = (x0, y0, x1, y1) => {
        const m = 1, X0 = Math.max(0, Math.floor((x0 + m) * scale)), X1 = Math.min(W, Math.ceil((x1 - m) * scale)), Y0 = Math.max(0, Math.floor((y0 + m) * scale)), Y1 = Math.min(H, Math.ceil((y1 - m) * scale));
        const w = X1 - X0, h = Y1 - Y0; if (w < 2 || h < 2) return 0;
        const dark = new Uint8Array(w * h), rowN = new Uint16Array(h), colN = new Uint16Array(w);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (Y0 + y) * W + X0 + x; if (gray[i] < 110 || green[i]) { dark[y * w + x] = 1; rowN[y]++; colN[x]++; } }
        // rules: a pixel row or column that is mostly dark (the line between sub-rows, a cell border), and the pixels next to it
        const skipR = new Uint8Array(h), skipC = new Uint8Array(w);
        for (let y = 0; y < h; y++) if (rowN[y] > w * 0.5) for (let d = -2; d <= 2; d++) if (y + d >= 0 && y + d < h) skipR[y + d] = 1;
        for (let x = 0; x < w; x++) if (colN[x] > h * 0.5) for (let d = -2; d <= 2; d++) if (x + d >= 0 && x + d < w) skipC[x + d] = 1;
        // the densest band one text line high: a small X in a tall cell (several lines) still counts
        let cols = 0; for (let x = 0; x < w; x++) if (!skipC[x]) cols++;
        if (!cols) return 0;
        const line = new Float64Array(h);
        for (let y = 0; y < h; y++) if (!skipR[y]) { let k = 0; for (let x = 0; x < w; x++) if (!skipC[x]) k += dark[y * w + x]; line[y] = k; }
        const win = Math.max(2, Math.min(h, Math.round(8 * scale)));
        let best = 0, sum = 0, n = 0;
        for (let y = 0; y < h; y++) {
          sum += line[y]; n += skipR[y] ? 0 : 1;
          if (y >= win) { sum -= line[y - win]; n -= skipR[y - win] ? 0 : 1; }
          if (y >= win - 1 && n > win / 2) best = Math.max(best, sum / (n * cols));
        }
        return best;
      };
    }
    model.canvas = canvas; model.gray = gray; model.W = W; model.H = H;
    return model;
  }
  // Titles from text lines (text PDFs)
  function titlesFromWords(words) {
    const out = [], h = median(words.map(w => w.h)) || 6, lines = [];
    for (const w of [...words].sort((a, b) => a.y - b.y)) { let l = lines.find(L => Math.abs(L.y - w.y) < Math.max(1, w.h * 0.45)); if (!l) { l = { y: w.y, ws: [] }; lines.push(l); } l.ws.push(w); }
    for (const l of lines) {
      const ws = l.ws.sort((a, b) => a.x0 - b.x0);
      // split a line into phrases at wide gaps
      let cur = [];
      const flush = () => { if (!cur.length) return; const s = cur.map(w => w.str).join(''); const k = titleKind(s); if (k) out.push({ kind: k, x0: cur[0].x0, x1: cur[cur.length - 1].x1, y: l.y, h: Math.max(...cur.map(w => w.h)), str: cur.map(w => w.str).join(' ') }); cur = []; };
      for (const w of ws) { if (cur.length && w.x0 - cur[cur.length - 1].x1 > Math.max(w.h, 4) * 2.5) flush(); cur.push(w); }
      flush();
    }
    return out;
  }

  // OCR a table area (rules erased) and return words in points
  async function ocrBox(model, worker, box) {
    const s = model.scale, pad = 2;
    const X = Math.max(0, Math.floor((box.x0 - pad) * s)), Y = Math.max(0, Math.floor((box.y0 - pad) * s));
    const Wd = Math.min(model.W - X, Math.ceil((box.x1 - box.x0 + pad * 2) * s)), Ht = Math.min(model.H - Y, Math.ceil((box.y1 - box.y0 + pad * 2) * s));
    const c = document.createElement('canvas'); c.width = Wd; c.height = Ht;
    const ctx = c.getContext('2d'); ctx.drawImage(model.canvas, X, Y, Wd, Ht, 0, 0, Wd, Ht);
    const id = ctx.getImageData(0, 0, Wd, Ht), px = id.data;
    // erase rules (found earlier) and turn coloured (green) text black so OCR reads it like the rest
    const wipe = (x0, y0, x1, y1) => { for (let y = Math.max(0, y0); y <= Math.min(Ht - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(Wd - 1, x1); x++) { const i = (y * Wd + x) * 4; px[i] = px[i + 1] = px[i + 2] = 255; } };
    for (const r of model.rules.h) if (r.y >= box.y0 - pad && r.y <= box.y1 + pad) { const y = Math.round(r.y * s) - Y; wipe(Math.round(r.x0 * s) - X - 1, y - 2, Math.round(r.x1 * s) - X + 1, y + 2); }
    for (const v of model.rules.v) if (v.x >= box.x0 - pad && v.x <= box.x1 + pad) { const x = Math.round(v.x * s) - X; wipe(x - 2, Math.round(v.y0 * s) - Y - 1, x + 2, Math.round(v.y1 * s) - Y + 1); }
    for (let i = 0; i < px.length; i += 4) { const r = px[i], g = px[i + 1], b = px[i + 2], l = (r * 3 + g * 6 + b) / 10; const v = l < 200 || (g > r + 40 && g > b + 30) ? Math.max(0, Math.min(255, (l - 60) * 1.6)) : 255; px[i] = px[i + 1] = px[i + 2] = g > r + 40 && g > b + 30 ? Math.min(v, 60) : v; }
    ctx.putImageData(id, 0, 0);
    await worker.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(c);
    c.width = c.height = 0;
    const words = [];
    for (const w of (data.words || [])) {
      const t = (w.text || '').trim(); if (!t) continue;
      words.push({ str: t, x0: (w.bbox.x0 + X) / s, x1: (w.bbox.x1 + X) / s, y: ((w.bbox.y0 + w.bbox.y1) / 2 + Y) / s, h: (w.bbox.y1 - w.bbox.y0) / s, conf: w.confidence });
    }
    return words;
  }
  // Second OCR pass on the key columns: each column strip on its own, enlarged, with only the characters it can hold
  async function refineColumns(model, worker, tab) {
    const R = columnRoles(tab), s = model.scale, up = 2;
    const jobs = [], UP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', LO = 'abcdefghijklmnopqrstuvwxyz', DIG = '0123456789';
    // item number cells one by one (narrow columns, single characters): group = digits, sequence by kind
    const seqWl = { pullbox: LO, signalpole: UP, pole: UP, itspole: UP, lightpole: DIG, conduit: DIG }[tab.kind];
    if (R.id.length > 1 && seqWl) {
      await ocrCells(model, worker, tab, R.id[0], DIG, '7');
      await ocrCells(model, worker, tab, R.id[1], seqWl, seqWl === DIG ? '7' : '10');
    }
    // the alignment label ("L1" in quotes) cell by cell
    if (R.station.length > 1) { await ocrCells(model, worker, tab, R.station[0], UP + DIG, '7', true); jobs.push({ ci: R.station[R.station.length - 1], wl: '0123456789+.' }); }
    else if (R.station.length) jobs.push({ ci: R.station[0], wl: '"LCXABDEFGHJKMNPRSTUVWYZ0123456789+. ' });
    if (R.offset >= 0) jobs.push({ ci: R.offset, wl: "0123456789.'" });
    if (R.side >= 0) jobs.push({ ci: R.side, wl: 'LRT' });
    if (R.len >= 0) jobs.push({ ci: R.len, wl: "0123456789.'" });
    // loop detector numbers: sheet / phase / channel / count, all narrow
    if (tab.kind === 'loop') {
      if (R.id[0] >= 0) await ocrCells(model, worker, tab, R.id[0], 'T0123456789', '7');
      if (R.phase >= 0 && R.phase !== R.channel) await ocrCells(model, worker, tab, R.phase, DIG, '10');
      if (R.channel >= 0) await ocrCells(model, worker, tab, R.channel, UP, '8');
    }
    // any other cell the page OCR missed (single characters, X marks) but that has ink in it
    for (let ci = 0; ci < tab.cols.length; ci++) {
      const p = (tab.cols[ci].path || '').replace(/\s+/g, '');
      await ocrCells(model, worker, tab, ci, /EX\.?$|DRILL|BASE|LID|BURIED|LOCK$|REQ/.test(p) ? 'Xx' : '', /EX\.?$/.test(p) ? '10' : '7', false, true);
    }
    const y0 = tab.headerBottom, y1 = tab.box.y1;
    for (const job of jobs) {
      const col = tab.cols[job.ci]; if (!col) continue;
      const X = Math.max(0, Math.floor(col.x0 * s) + 2), Y = Math.max(0, Math.floor(y0 * s) + 2);
      const Wd = Math.max(4, Math.min(model.W - X, Math.ceil((col.x1 - col.x0) * s) - 4)), Ht = Math.max(4, Math.min(model.H - Y, Math.ceil((y1 - y0) * s) - 4));
      const c = document.createElement('canvas'); c.width = Wd * up + 40; c.height = Ht * up + 40;
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(model.canvas, X, Y, Wd, Ht, 20, 20, Wd * up, Ht * up);
      const id = ctx.getImageData(0, 0, c.width, c.height), px = id.data, cw = c.width;
      // erase horizontal rules (long dark runs) and make the text black
      for (let y = 0; y < c.height; y++) { let run = 0; for (let x = 0; x < cw; x++) { const i = (y * cw + x) * 4; if (px[i] + px[i + 1] + px[i + 2] < 450) run++; else run = 0; } if (run > cw * 0.5 || rowDark(px, y, cw) > cw * 0.7) for (let x = 0; x < cw; x++) { const i = (y * cw + x) * 4; px[i] = px[i + 1] = px[i + 2] = 255; } }
      for (let i = 0; i < px.length; i += 4) { const r = px[i], g = px[i + 1], b = px[i + 2], l = (r * 3 + g * 6 + b) / 10, gr = g > r + 40 && g > b + 30; const v = gr ? 0 : l < 190 ? Math.max(0, (l - 50) * 1.5) : 255; px[i] = px[i + 1] = px[i + 2] = v; }
      ctx.putImageData(id, 0, 0);
      await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: job.wl, preserve_interword_spaces: '0' });
      const { data } = await worker.recognize(c);
      c.width = c.height = 0;
      const ws = (data.words || []).filter(w => (w.text || '').trim()).map(w => ({ str: w.text.trim(), y: ((w.bbox.y0 + w.bbox.y1) / 2 - 20) / up / s + Y / s, x0: ((w.bbox.x0 - 20) / up + X) / s, x1: ((w.bbox.x1 - 20) / up + X) / s, h: (w.bbox.y1 - w.bbox.y0) / up / s, conf: w.confidence }));
      for (const row of tab.rows) {
        const inRow = ws.filter(w => w.y > row.y0 && w.y < row.y1); if (!inRow.length) continue;
        const txt = joinLines(inRow), conf = Math.min(...inRow.map(w => w.conf));
        const old = row.cells[job.ci], oldConf = row.cconf && row.cconf[job.ci] != null ? row.cconf[job.ci] : (old ? 50 : -1);
        if (!old || conf >= oldConf - 5) { row.cells[job.ci] = txt; row.cconf = row.cconf || {}; row.cconf[job.ci] = conf; }
      }
    }
    // offsets: a second read, cell by cell with other settings, to compare with (see offsetDoubt)
    if (R.offset >= 0) await ocrCells(model, worker, tab, R.offset, "0123456789'", '7', false, false, true);
    await worker.setParameters({ tessedit_char_whitelist: '' });
  }
  // Conduit runs on scans: the counts under each size are single digits, and a run with several circuits has a line for
  // each. Every count cell is read by itself, between the rules that cross its column, so each count stays on its line.
  // Also finishes the size headers the page OCR read without their mark (3 for 3", an empty one for #4).
  const NOT_COUNT = /EX\.?$|DRILL|CIRCUIT|SP#|CKT|VOLTAGE|WIRE|COMMENT|REMARK|SIZE|TYPE|^(FROM|TO|LEN.*|CON\.?RUN|RUN|NO\.?|STATION|OFFSET|SHEET)$|REMOVE|MODIFY/;
  async function refineCounts(model, worker, tab) {
    const s = model.scale, tol = 2, crosses = (r, c) => r.x0 <= c.x0 + (c.x1 - c.x0) * 0.3 && r.x1 >= c.x1 - (c.x1 - c.x0) * 0.3;
    const cols = tab.cols.map((c, ci) => ({ c, ci, p: (c.path || '').replace(/\s+/g, '') }));
    for (const { c, p } of cols) {
      if (/^CONDUIT(PLASTIC|METAL)?\d[\d\-\/]*$/.test(p)) { c.path += '"'; continue; }
      if (!/^(CONDUIT(PLASTIC|METAL)?|(POWER|GROUND|CONDUCTORS?)(GRD|GROUND|PWR|POWER|POW)?#?)$/.test(p)) continue;
      const top = Math.max(tab.box.y0, ...model.rules.h.filter(r => crosses(r, c) && r.y > tab.box.y0 && r.y < tab.headerBottom - 4).map(r => r.y));
      const t = (await ocrText(model, worker, c.x0, top, c.x1, tab.headerBottom, '#0123456789-/"')).replace(/\s+/g, '');
      const m = /^CONDUIT/.test(p) ? t.match(/^(\d(?:-\d\/\d)?)"?$/) : t.match(/^#?(\d{1,2}(?:\/0)?)$/);
      if (m) c.path = c.path.replace(/\s*#$/, '') + (/^CONDUIT/.test(p) ? ` ${m[1]}"` : ` #${m[1]}`);
    }
    // wire sizes by the shape of their digits: #6 is easily read as #5, #8 as #38
    for (const { c } of cols) {
      const m = (c.path || '').match(/^(?:POWER|GROUND|CONDUCTORS?)(?: (?:GRD|GROUND|PWR|POWER|POW))?(?: ?#(\d{0,2}))?$/); if (!m) continue;
      const top = Math.max(tab.box.y0, ...model.rules.h.filter(r => crosses(r, c) && r.y > tab.box.y0 && r.y < tab.headerBottom - 4).map(r => r.y)), n = shapeNumber(model, c.x0, top, c.x1, tab.headerBottom, true);
      if (n && (n.sure || !m[1]) && /^(1|2|3|4|6|8|10|12|14)$/.test(n.t)) c.path = c.path.replace(/ ?#\d*$/, '') + ' #' + n.t;
    }
    // ground and power have the same sizes side by side: one that is still missing is the one in the other half
    const sized = cols.filter(({ c }) => /^(POWER|CONDUCTORS?)( (GRD|GROUND|PWR|POWER|POW))?( ?#\S*)?$/.test(c.path || '')), half = sized.length / 2, size = x => (x.c.path.match(/#(\d\S*)$/) || [])[1] || '';
    if (half >= 2 && half % 1 === 0 && sized.slice(0, half).every((x, i) => !size(x) || !size(sized[half + i]) || size(x) === size(sized[half + i])))
      sized.forEach((x, i) => { const o = size(sized[(i + half) % sized.length]); if (!size(x) && o) x.c.path = x.c.path.replace(/\s*#$/, '') + ' #' + o; });
    dedupePaths(tab.cols);
    // the length multiplies every count, so it is read a second time by shape, which wins when it is clear
    const len = columnRoles(tab).len;
    if (len >= 0) for (const row of tab.rows) {
      const n = shapeNumber(model, tab.cols[len].x0, row.y0, tab.cols[len].x1, row.y1), old = parseOff(clean(row.cells[len])); if (!n || +n.t === old) continue;
      if (n.t) row.cells[len] = n.t;
      if (!n.sure) row.lenAlt = n.t ? old || 0 : 0;
    }
    // the run's number, when all of its digits are clear
    const id = columnRoles(tab).id;
    if (id.length) for (const row of tab.rows) {
      const n = shapeNumber(model, tab.cols[id[0]].x0, row.y0, tab.cols[id[id.length - 1]].x1, row.y1); if (!n || !n.sure || n.t.length !== 4) continue;
      if (id.length === 2) { row.cells[id[0]] = n.t.slice(0, 2); row.cells[id[1]] = n.t.slice(2); } else if (/^\D*\d{4}\D*$/.test(id.map(ci => row.cells[ci] || '').join('').replace(/\s/g, ''))) { id.forEach((ci, i) => { row.cells[ci] = i ? '' : n.t; }); }
    }
    const counts = cols.filter(({ c, ci, p }) => ci > 1 && /^(CONDUIT|CONDUCTOR|POWER|GROUND|FIBER|CABLE|SIGNAL|CCTV|RADAR|ETHERNET|PED|VIDEO|EVP|EVD|ISNS|LOOP)/.test(p) && !NOT_COUNT.test((c.path || '').replace(/\s+/g, '')));
    for (const row of tab.rows) {
      for (const { c, ci } of counts) {
        const ys = cluster(model.rules.h.filter(r => crosses(r, c) && r.y > row.y0 + 3 && r.y < row.y1 - 3).map(r => r.y), tol);
        const edges = [row.y0, ...ys, row.y1], got = [];
        for (let k = 0; k < edges.length - 1; k++) {
          const n = shapeNumber(model, c.x0, edges[k], c.x1, edges[k + 1]);
          if (!n) { got.push(''); continue; }
          let t = n.t;
          if (!n.sure) { const o = (await ocrText(model, worker, c.x0, edges[k], c.x1, edges[k + 1], '0123456789')).replace(/\D/g, ''); if (o !== t) (row.unsure = row.unsure || []).push(`${c.path} (read ${[t, o].filter(Boolean).join(' or ') || 'nothing'})`); t = t || o || '?'; }
          got.push(t);
        }
        if (got.some(x => x)) row.cells[ci] = got.filter(Boolean).join(' '); else delete row.cells[ci];
        for (const l of row.sub) delete l[ci];
        for (const l of row.subGreens || []) delete l[ci];
        if (row.greens) delete row.greens[ci];
        if (row.cconf) delete row.cconf[ci];
        if (!ys.length) continue;
        row.split.add(ci);
        got.forEach((x, k) => {
          while (row.sub.length <= k) row.sub.push({});
          while (row.subGreens.length <= k) row.subGreens.push({});
          if (!x) return;
          row.sub[k][ci] = x; row.subGreens[k][ci] = model.greenAt([{ x0: c.x0 + 1, x1: c.x1 - 1, y0: edges[k], y1: edges[k + 1] }]);
        });
      }
    }
  }
  // Cells the second pass read (or found): is their ink green? The first pass only looked at the words it had.
  function refineGreens(model, tab) {
    for (const row of tab.rows) {
      for (const ci of Object.keys(row.cells)) if (row.greens[ci] == null && clean(row.cells[ci]))
        row.greens[ci] = model.greenAt([{ x0: tab.cols[ci].x0 + 1, x1: tab.cols[ci].x1 - 1, y0: row.y0, y1: row.y1 }]);
      row.green = allGreen(row, tab.cols);
    }
  }
  // The ink of one box (points) as a gray canvas, cropped to it: { c, w, h }, or null when there is none (or only a dash).
  // Gray, not black and white: a 5 turns into a 9 without its soft edges. Green is made as dark as black.
  function inkOf(model, x0, y0, x1, y1) {
    const s = model.scale, X = Math.floor(x0 * s) + 2, Y = Math.floor(y0 * s) + 2, Wd = Math.ceil((x1 - x0) * s) - 4, Ht = Math.ceil((y1 - y0) * s) - 4; if (Wd < 4 || Ht < 4) return null;
    const c = document.createElement('canvas'), ctx = c.getContext('2d'); c.width = Wd; c.height = Ht;
    ctx.drawImage(model.canvas, X, Y, Wd, Ht, 0, 0, Wd, Ht);
    const id = ctx.getImageData(0, 0, Wd, Ht), px = id.data, ink = (x, y) => px[(y * Wd + x) * 4] < 128;
    for (let i = 0; i < px.length; i += 4) { const r = px[i], g = px[i + 1], b = px[i + 2], l = g > r + 40 && g > b + 30 ? (r + b) / 2 - 20 : (r * 3 + g * 6 + b) / 10; px[i] = px[i + 1] = px[i + 2] = Math.max(0, Math.min(255, l)); }
    const white = (x, y) => { const i = (y * Wd + x) * 4; px[i] = px[i + 1] = px[i + 2] = 255; };
    // what is left of the rules: ink along the edges
    for (let x = 0; x < Wd; x++) { let n = 0; for (let y = 0; y < Ht; y++) if (ink(x, y)) n++; if (n > Ht * 0.85) for (let y = 0; y < Ht; y++) white(x, y); }
    for (let y = 0; y < Ht; y++) { let n = 0; for (let x = 0; x < Wd; x++) if (ink(x, y)) n++; if (n > Wd * 0.6) for (let x = 0; x < Wd; x++) white(x, y); }
    let a = Wd, b = -1, t = Ht, u = -1, n = 0;
    for (let y = 0; y < Ht; y++) for (let x = 0; x < Wd; x++) if (ink(x, y)) { n++; a = Math.min(a, x); b = Math.max(b, x); t = Math.min(t, y); u = Math.max(u, y); }
    if (n < 8 || u - t < 1.6 * s) { c.width = c.height = 0; return null; }
    ctx.putImageData(id, 0, 0);
    a = Math.max(0, a - 1); b = Math.min(Wd - 1, b + 1); t = Math.max(0, t - 1); u = Math.min(Ht - 1, u + 1);
    const w = b - a + 1, h = u - t + 1, o = document.createElement('canvas'); o.width = w; o.height = h; o.getContext('2d').drawImage(c, a, t, w, h, 0, 0, w, h); c.width = c.height = 0;
    return { c: o, w, h };
  }
  // Read the few characters in one box with OCR; '' when there is no ink in it
  async function ocrText(model, worker, x0, y0, x1, y1, wl) {
    const k = inkOf(model, x0, y0, x1, y1); if (!k) return '';
    const up = 3, pad = 24, o = document.createElement('canvas'), q = o.getContext('2d');
    o.width = k.w * up + pad * 2; o.height = k.h * up + pad * 2; q.fillStyle = '#fff'; q.fillRect(0, 0, o.width, o.height); q.imageSmoothingQuality = 'high'; q.drawImage(k.c, pad, pad, k.w * up, k.h * up);
    await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: wl, preserve_interword_spaces: '0' });
    const t = ((await worker.recognize(o)).data.text || '').trim();
    k.c.width = o.width = 0; await worker.setParameters({ tessedit_char_whitelist: '' });
    return t;
  }
  // Numbers by the shape of their digits, for the small cells of a scan: OCR takes a lone 6 for a 3 or an 8 there.
  // Each blob of ink is compared with the digits of the plain fonts plan sheets use. -> { t: '155', sure } or null (no ink).
  const GW = 14, GH = 20; let SHAPES = null;
  function glyph(c, x, y, w, h) {
    const o = document.createElement('canvas'), q = o.getContext('2d'); o.width = GW; o.height = GH; q.fillStyle = '#fff'; q.fillRect(0, 0, GW, GH); q.imageSmoothingQuality = 'high'; q.drawImage(c, x, y, w, h, 0, 0, GW, GH);
    const d = q.getImageData(0, 0, GW, GH).data, v = new Float32Array(GW * GH); let m = 0; for (let i = 0; i < v.length; i++) { v[i] = 255 - d[i * 4]; m += v[i]; }
    m /= v.length; let s = 0; for (let i = 0; i < v.length; i++) { v[i] -= m; s += v[i] * v[i]; } s = Math.sqrt(s) || 1; for (let i = 0; i < v.length; i++) v[i] /= s;
    return v;
  }
  // blobs of ink side by side: [{ x, w, y, h }]
  function blobs(c) {
    const W = c.width, H = c.height, d = c.getContext('2d').getImageData(0, 0, W, H).data, out = []; let o = null;
    for (let x = 0; x <= W; x++) {
      let t = -1, u = -1; if (x < W) for (let y = 0; y < H; y++) if (d[(y * W + x) * 4] < 150) { if (t < 0) t = y; u = y; }
      if (t < 0) { if (o) { out.push({ x: o.x, w: x - o.x, y: o.t, h: o.u - o.t + 1 }); o = null; } continue; }
      if (!o) o = { x, t, u }; else { o.t = Math.min(o.t, t); o.u = Math.max(o.u, u); }
    }
    return out;
  }
  function shapes() {
    if (SHAPES) return SHAPES;
    SHAPES = [];
    for (const font of ['Arial, Helvetica, sans-serif', '"Arial Narrow", Arial, sans-serif']) for (const size of [13, 40]) for (const ch of '0123456789') {
      const c = document.createElement('canvas'), q = c.getContext('2d'); c.width = c.height = size * 2; q.fillStyle = '#fff'; q.fillRect(0, 0, c.width, c.height); q.fillStyle = '#000'; q.font = `${size}px ${font}`; q.fillText(ch, size / 2, size * 1.4);
      const b = blobs(c)[0]; if (b) SHAPES.push({ ch, v: glyph(c, b.x, b.y, b.w, b.h) });
    }
    return SHAPES;
  }
  // a 1 with a flag is as wide as a 4, but its lower half and its top are only the stem, on the right
  function flagOne(c, b) {
    const y0 = b.y + Math.round(b.h * 0.45), w = Math.floor(b.w * 0.4), h = b.y + b.h - y0; if (w < 1 || h < 3) return false;
    const none = (y, n) => { const d = c.getContext('2d').getImageData(b.x, y, w, n).data; for (let i = 0; i < d.length; i += 4) if (d[i] < 110) return false; return true; };
    return none(y0, h) && none(b.y, Math.max(2, Math.round(b.h * 0.1)));      // the top of a 7 goes all the way across
  }
  function shapeNumber(model, x0, y0, x1, y1, hash) {      // hash: the number follows a '#'
    const k = inkOf(model, x0, y0, x1, y1); if (!k) return null;
    const all = blobs(k.c), H = Math.max(...all.map(b => b.h)), bs = [];
    for (const b of all) { const n = b.w > H * 0.95 ? Math.round(b.w / (H * 0.7)) : 1; for (let i = 0; i < n; i++) bs.push({ x: Math.round(b.x + b.w * i / n), w: Math.round(b.w / n), y: b.y, h: b.h }); }     // digits that touch
    if (hash) bs.shift();
    let t = '', sure = true;
    for (const b of bs) {
      if (b.h < H * 0.6) { if (b.y > k.h * 0.5 && b.w > 2) sure = false; continue; }          // foot mark, speck
      if (b.w < b.h * 0.42 || flagOne(k.c, b)) { t += '1'; continue; }
      const v = glyph(k.c, b.x, b.y, b.w, b.h), best = {};
      for (const s of shapes()) { let q = 0; for (let i = 0; i < v.length; i++) q += v[i] * s.v[i]; if (!(best[s.ch] > q)) best[s.ch] = q; }
      const r = Object.entries(best).sort((p, q) => q[1] - p[1]);
      if (r[0][1] < 0.7 || r[0][1] - r[1][1] < 0.03) sure = false;
      t += r[0][0];
    }
    k.c.width = 0;
    return { t, sure: sure && !!t };
  }
  // OCR each cell of one column on its own (psm 7 = one line, 10 = one character); noQuotes: wipe quote marks first
  // checkOnly: keep the cell as read, put this reading in row.check[ci] (a second opinion; '' = nothing readable)
  async function ocrCells(model, worker, tab, ci, wl, psm, noQuotes, onlyEmpty, checkOnly) {
    const col = tab.cols[ci], s = model.scale, up = 3; if (!col) return;
    await worker.setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: wl, preserve_interword_spaces: '0' });
    for (const row of tab.rows) {
      if (onlyEmpty && row.cells[ci]) continue;
      if (checkOnly && !clean(row.cells[ci])) continue;
      if (checkOnly) { row.check = row.check || {}; row.check[ci] = ''; }
      const X = Math.floor(col.x0 * s) + 1, Y = Math.floor(row.y0 * s) + 1, Wd = Math.ceil((col.x1 - col.x0) * s) - 2, Ht = Math.ceil((row.y1 - row.y0) * s) - 2;
      if (Wd < 3 || Ht < 3) continue;
      const c = document.createElement('canvas'); c.width = Wd * up + 30; c.height = Ht * up + 30;
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(model.canvas, X, Y, Wd, Ht, 15, 15, Wd * up, Ht * up);
      const id = ctx.getImageData(0, 0, c.width, c.height), px = id.data, cw = c.width, ch = c.height;
      let ink = 0;
      for (let i = 0; i < px.length; i += 4) { const r = px[i], g = px[i + 1], b = px[i + 2], l = (r * 3 + g * 6 + b) / 10, gr = g > r + 40 && g > b + 30; const v = gr || l < 185 ? 0 : 255; px[i] = px[i + 1] = px[i + 2] = v; if (!v) ink++; }
      // wipe what is left of the cell's rules: ink running most of the cell's height or width
      for (let x = 0; x < cw; x++) { let n = 0; for (let y = 0; y < ch; y++) if (!px[(y * cw + x) * 4]) n++; if (n > (ch - 30) * 0.7) { for (let y = 0; y < ch; y++) { const i = (y * cw + x) * 4; if (!px[i]) ink--; px[i] = px[i + 1] = px[i + 2] = 255; } } }
      for (let y = 0; y < ch; y++) { let n = 0; for (let x = 0; x < cw; x++) if (!px[(y * cw + x) * 4]) n++; if (n > (cw - 30) * 0.7) { for (let x = 0; x < cw; x++) { const i = (y * cw + x) * 4; if (!px[i]) ink--; px[i] = px[i + 1] = px[i + 2] = 255; } } }
      if (ink < 12) { c.width = c.height = 0; continue; }
      if (noQuotes) wipeQuotes(px, cw, ch);
      ctx.putImageData(id, 0, 0);
      let { data } = await worker.recognize(c);
      // one-character mode sometimes returns nothing for b / g / q: try again as a word
      if (!(data.text || '').trim() && psm === '10') { await worker.setParameters({ tessedit_pageseg_mode: '8' }); data = (await worker.recognize(c)).data; await worker.setParameters({ tessedit_pageseg_mode: psm }); }
      c.width = c.height = 0;
      const t = (data.text || '').replace(/\s+/g, onlyEmpty ? ' ' : '').trim(), conf = data.confidence;
      if (checkOnly) { row.check[ci] = t; continue; }
      if (!t) continue;
      const oldConf = row.cconf && row.cconf[ci] != null ? row.cconf[ci] : -1;
      if (conf >= oldConf - 10 || !row.cells[ci]) { row.cells[ci] = t; row.cconf = row.cconf || {}; row.cconf[ci] = conf; }
    }
    await worker.setParameters({ tessedit_char_whitelist: '' });
  }
  // Quote marks are short strokes in the top half of the text line: blank ink blobs that don't reach the lower half
  function wipeQuotes(px, cw, ch) {
    let top = ch, bot = 0;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (!px[(y * cw + x) * 4]) { if (y < top) top = y; if (y > bot) bot = y; }
    if (bot - top < 6) return;
    const mid = top + (bot - top) * 0.55;
    // column profile: a column of ink that never goes below mid belongs to a quote mark
    for (let x = 0; x < cw; x++) {
      let lo = -1; for (let y = top; y <= bot; y++) if (!px[(y * cw + x) * 4]) lo = y;
      if (lo >= 0 && lo < mid) for (let y = top; y <= bot; y++) { const i = (y * cw + x) * 4; px[i] = px[i + 1] = px[i + 2] = 255; }
    }
  }
  function rowDark(px, y, cw) { let n = 0; for (let x = 0; x < cw; x++) { const i = (y * cw + x) * 4; if (px[i] + px[i + 1] + px[i + 2] < 450) n++; } return n; }

  // OCR the whole page sparsely at low cost to find table titles + the sheet number (scanned sheets)
  async function ocrTitles(model, worker) {
    const s = model.scale, c = document.createElement('canvas'), k = 0.55;  // downscale: titles are big enough
    c.width = Math.round(model.W * k); c.height = Math.round(model.H * k);
    const ctx = c.getContext('2d'); ctx.drawImage(model.canvas, 0, 0, c.width, c.height);
    await worker.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '0' });
    const { data } = await worker.recognize(c);
    c.width = c.height = 0;
    const words = (data.words || []).filter(w => (w.text || '').trim()).map(w => ({ str: w.text.trim(), x0: w.bbox.x0 / k / s, x1: w.bbox.x1 / k / s, y: (w.bbox.y0 + w.bbox.y1) / 2 / k / s, h: (w.bbox.y1 - w.bbox.y0) / k / s, conf: w.confidence }));
    return words;
  }
  // Scanned sheets: tables are found from their rules (many full-width rules sharing both ends), then only each
  // table's title row is read with OCR. Also reads the sheet number in the top-right title block.
  function framesFromRules(model) {
    const H = model.rules.h.filter(r => r.x1 - r.x0 > 60).sort((a, b) => a.y - b.y), groups = [];
    for (const r of H) {
      const g = groups.find(g => Math.abs(g.x0 - r.x0) < 3 && Math.abs(g.x1 - r.x1) < 3 && r.y - g.ys[g.ys.length - 1] < 75);
      if (g) g.ys.push(r.y); else groups.push({ x0: r.x0, x1: r.x1, ys: [r.y] });
    }
    return groups.filter(g => g.ys.length >= 3);
  }
  async function ocrStrip(model, worker, x0, y0, x1, y1, psm, wl, up = 1.5) {
    const s = model.scale, X = Math.max(0, Math.floor(x0 * s)), Y = Math.max(0, Math.floor(y0 * s));
    const Wd = Math.min(model.W - X, Math.ceil((x1 - x0) * s)), Ht = Math.min(model.H - Y, Math.ceil((y1 - y0) * s));
    if (Wd < 4 || Ht < 4) return { text: '', words: [] };
    const c = document.createElement('canvas'); c.width = Math.round(Wd * up) + 20; c.height = Math.round(Ht * up) + 20;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(model.canvas, X, Y, Wd, Ht, 10, 10, Wd * up, Ht * up);
    cleanCanvas(ctx, c.width, c.height);
    await worker.setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: wl || '', preserve_interword_spaces: '0' });
    const { data } = await worker.recognize(c);
    c.width = c.height = 0;
    const words = (data.words || []).filter(w => (w.text || '').trim()).map(w => ({ str: w.text.trim(), x0: ((w.bbox.x0 - 10) / up + X) / s, x1: ((w.bbox.x1 - 10) / up + X) / s, y: ((w.bbox.y0 + w.bbox.y1) / 2 - 10) / up / s + Y / s, h: (w.bbox.y1 - w.bbox.y0) / up / s, conf: w.confidence }));
    return { text: (data.text || '').replace(/\s+/g, ' ').trim(), words };
  }
  // black text on white (green text too), table rules wiped (ink running over 60% of a row or 40 px of a column)
  function cleanCanvas(ctx, cw, ch) {
    const id = ctx.getImageData(0, 0, cw, ch), px = id.data;
    for (let i = 0; i < px.length; i += 4) { const r = px[i], g = px[i + 1], b = px[i + 2], l = (r * 3 + g * 6 + b) / 10, gr = g > r + 40 && g > b + 30; const v = gr || l < 170 ? 0 : 255; px[i] = px[i + 1] = px[i + 2] = v; }
    const white = i => { px[i] = px[i + 1] = px[i + 2] = 255; };
    for (let y = 0; y < ch; y++) { let run = 0, best = 0; for (let x = 0; x < cw; x++) { if (!px[(y * cw + x) * 4]) { if (++run > best) best = run; } else run = 0; } if (best > Math.max(60, cw * 0.3)) for (let x = 0; x < cw; x++) white((y * cw + x) * 4); }
    for (let x = 0; x < cw; x++) { let run = 0, best = 0; for (let y = 0; y < ch; y++) { if (!px[(y * cw + x) * 4]) { if (++run > best) best = run; } else run = 0; } if (best > Math.max(40, ch * 0.5)) for (let y = 0; y < ch; y++) white((y * cw + x) * 4); }
    ctx.putImageData(id, 0, 0);
  }
  async function ocrTitlesFromFrames(model, worker) {
    const titles = [];
    for (const f of framesFromRules(model)) {
      if (f.x0 > model.w * 0.78 && f.ys[0] > model.h * 0.7) continue;           // the sheet's title block
      const bands = [[f.ys[0] - 14, f.ys[0]], [f.ys[0], f.ys[1]]];
      for (const [a, b] of bands) {
        if (b - a < 3 || b - a > 30) continue;
        const r = await ocrStrip(model, worker, f.x0, a, f.x1, b, '7');
        const k = fuzzyTitleKind(r.text);
        if (k) { const cx = (f.x0 + f.x1) / 2, h = Math.min(8, (b - a) * 0.6); titles.push({ kind: k, x0: cx - 5, x1: cx + 5, y: (a + b) / 2, h, str: r.text }); break; }
      }
    }
    return titles;
  }

  // Title words (OCR) → titles: consecutive words on one line whose letters spell a schedule title
  function titlesFromOcr(words) {
    const out = [], lines = [];
    for (const w of [...words].sort((a, b) => a.y - b.y)) { let l = lines.find(L => Math.abs(L.y - w.y) < Math.max(1.5, w.h * 0.5)); if (!l) { l = { y: w.y, ws: [] }; lines.push(l); } l.ws.push(w); }
    for (const l of lines) {
      const ws = l.ws.sort((a, b) => a.x0 - b.x0);
      for (let i = 0; i < ws.length; i++) {
        if (!/SCH|EDULE|HEDUL/i.test(ws[i].str)) continue;
        // walk left up to 4 words while they stay close
        for (let n = Math.min(i, 4); n >= 0; n--) {
          const grp = ws.slice(i - n, i + 1);
          if (grp.some((w, j) => j && w.x0 - grp[j - 1].x1 > Math.max(w.h, 3) * 3)) continue;
          const k = fuzzyTitleKind(grp.map(w => w.str).join(''));
          if (k) { out.push({ kind: k, x0: grp[0].x0, x1: grp[grp.length - 1].x1, y: l.y, h: Math.max(...grp.map(w => w.h)), str: grp.map(w => w.str).join(' ') }); break; }
        }
      }
    }
    return out;
  }

  // Look for schedule sheets. Text PDFs: every page's text layer. Scanned: OCR of a small render of each page,
  // only if asked (slow), else the user types the pages.
  async function findSheets(pdf, opts = {}) {
    const ps = P(), pdfjs = await ps.loadPdfJs(), found = [];
    let textPages = 0;
    for (let p = 1; p <= pdf.numPages; p++) {
      if (opts.cancel && opts.cancel()) break;
      if (p % 10 === 1 && opts.onStatus) opts.onStatus(`Looking for schedule sheets… page ${p} of ${pdf.numPages}`);
      const page = await pdf.getPage(p), tx = await ps.pageTextItems(pdfjs, page, p);
      ps.freePage(page);
      if (!ps.textLooksUsable(tx.items)) continue;
      textPages++;
      const hit = sheetOfPage(tx, p); if (hit) found.push(hit);
    }
    return { pages: found, scanned: textPages < pdf.numPages * 0.3, textPages };
  }
  // One page's text (FTPlans.pageTextItems) \u2192 { page, sheet, schedule, tables } if it holds schedule tables, else null.
  // Also used by Plan Set Import, which looks for every kind of sheet in one pass.
  function sheetOfPage(tx, p) {
    const words = tx.items;
    const titles = titlesFromWords(words.flatMap(it => it.str.split(/\s+/).length > 1 ? splitItem(it) : [it]));
    if (!titles.length) return null;
    const sheet = sheetNoOf(words, tx.w, tx.h);
    return { page: p, sheet, schedule: scheduleOfSheet(sheet, words.map(w => w.str).join(' ')), tables: titles.map(t => t.kind) };
  }
  function splitItem(it) {
    const cw = (it.x1 - it.x0) / Math.max(1, it.str.length), out = []; let pos = 0;
    for (const wd of it.str.split(/\s+/)) { if (!wd) continue; const i = it.str.indexOf(wd, pos); out.push({ str: wd, x0: it.x0 + i * cw, x1: it.x0 + (i + wd.length) * cw, y: it.y, h: it.h }); pos = i + wd.length; }
    return out;
  }
  // Slow search on scanned sets: a quick OCR of each page's title block for "SCHEDULE"
  async function findSheetsOCR(pdf, opts = {}) {
    const ps = P(), found = [];
    let worker = await ps.createOcrWorker();
    await worker.setParameters({ tessedit_pageseg_mode: '11' });
    try {
      for (let p = 1; p <= pdf.numPages; p++) {
        if (opts.cancel && opts.cancel()) break;
        if (p % ps.OCR_RECYCLE === 0) worker = await ps.freshWorker(worker, '11');
        opts.onStatus && opts.onStatus(`Searching scanned pages… ${p} of ${pdf.numPages}${found.length ? ` · found ${found.map(f => f.page).join(', ')}` : ''}`);
        const page = await pdf.getPage(p), crop = await ps.titleBlock(page, 1.6, 0.78, 0.8);
        ps.freePage(page);
        const { data } = await worker.recognize(crop);
        const t = (data.words || []).map(w => w.text).join(' ').toUpperCase().replace(/[^A-Z]/g, '');
        if (/SCHEDULE|SCHEDUL|CHEDULE/.test(t) && !/PANELSCHEDULE/.test(t)) found.push({ page: p, sheet: '', schedule: /ITS/.test(t) ? 'ITS' : /SIGNAL/.test(t) ? 'Signal' : /LIGHT|LUMIN/.test(t) ? 'Lighting' : '', tables: [] });
        c.width = c.height = crop.width = crop.height = 0;
      }
    } finally { await worker.terminate(); }
    return found;
  }

  // Read the chosen pages → { items, tables, warnings, usedOCR }
  async function readSheets(pdf, pageNos, opts = {}) {
    const ps = P(), items = [], warnings = [], tables = [];
    let worker = null, usedOCR = false;
    try {
      for (const [n, p] of pageNos.entries()) {
        if (opts.cancel && opts.cancel()) break;
        opts.onStatus && opts.onStatus(`Reading page ${p} (${n + 1} of ${pageNos.length})…`);
        const model = await pageModel(pdf, p, opts);
        if (model.textOK) model.titles = titlesFromWords(model.words);
        else {
          usedOCR = true;
          if (!worker) { opts.onStatus && opts.onStatus('Loading OCR engine… (first use downloads ~10 MB)'); worker = await ps.createOcrWorker(); }
          opts.onStatus && opts.onStatus(`Reading page ${p} with OCR (${n + 1} of ${pageNos.length})… this takes a while`);
          model.titles = await ocrTitlesFromFrames(model, worker);
          const corner = await ocrStrip(model, worker, model.w * 0.9, 0, model.w, model.h * 0.12, '11', '', 3);
          const block = await ocrStrip(model, worker, model.w * 0.78, model.h * 0.82, model.w, model.h, '11');
          const tw = [...corner.words, ...block.words];
          model.titleWords = tw;
          // OCR every table's area at full resolution
          const frames = model.titles.map(t => tableFrame(model, t)).filter(Boolean);
          for (const [i, fr] of frames.entries()) {
            opts.onStatus && opts.onStatus(`Reading page ${p} with OCR — table ${i + 1} of ${frames.length}…`);
            model.words.push(...await ocrBox(model, worker, fr));
          }
          // the sheet number: OCR words in the top-right corner
          model.words.push(...corner.words);
        }
        const sheet = opts.sheets && opts.sheets[p] || sheetNoOf(model.words, model.w, model.h);
        const pageText = (model.textOK ? model.words : (model.titleWords || [])).map(w => w.str).join(' ');
        const schedule = (opts.schedules && opts.schedules[p]) || scheduleOfSheet(sheet, pageText);
        // titles inside the sheet's title block (bottom right) name the sheet, not a table
        model.titles = model.titles.filter(t => !(t.x0 > model.w * 0.78 && t.y > model.h * 0.78));
        const tabs = tablesOnPage(model);
        if (!model.textOK) for (const [i, tab] of tabs.entries()) { opts.onStatus && opts.onStatus(`Checking page ${p} \u2014 table ${i + 1} of ${tabs.length}\u2026`); await refineColumns(model, worker, tab); if (tab.kind === 'conduit') await refineCounts(model, worker, tab); refineGreens(model, tab); }
        if (!model.titles.length) warnings.push(`Page ${p}: no schedule table found`);
        else if (!tabs.length) warnings.push(`Page ${p}: found ${model.titles.map(t => t.str).join(', ')} but could not read the table grid`);
        for (const tab of tabs) {
          const sch = schedule || ({ signalpole: 'Signal', head: 'Signal', loop: 'Signal', lightpole: 'Lighting', dms: 'ITS', cctv: 'ITS', rwis: 'ITS' })[tab.kind] || 'Lighting';
          const its = splitJoinedItems(itemsFromTable(tab, { schedule: sch, sheet, page: p, file: opts.fileName }), tab);
          tables.push({ page: p, sheet, schedule: sch, kind: tab.kind, rows: tab.rows.length, items: its.length, cols: tab.cols.map(c => c.path) });
          items.push(...its);
        }
        if (opts.debug) opts.debug.push({ page: p, model: { titles: model.titles, nWords: model.words.length, rulesH: model.rules.h.length, rulesV: model.rules.v.length }, tabs: tabs.map(t => ({ kind: t.kind, box: t.box, cols: t.cols.map(c => c.path), rows: t.rows.map(r => ({ cells: r.cells, sub: r.sub, conf: r.conf, green: r.green, check: r.check })) })) });
        model.canvas.width = model.canvas.height = 0;
      }
    } finally { if (worker) await worker.terminate(); }
    return { items: checkItems(items), tables, warnings, usedOCR };
  }

  // ═══════════════════════ Helpers for the page ═══════════════════════
  const idOf = (projectId, it) => [projectId, it.schedule, it.kind, it.itemNo].join('|');
  const fmtSta = (v) => { if (v == null || !isFinite(v)) return ''; const h = Math.floor(v / 100 + 1e-9), r = v - h * 100; return h + '+' + (Math.abs(r - Math.round(r)) < 0.005 ? String(Math.round(r)).padStart(2, '0') : r.toFixed(2).padStart(5, '0')); };
  // "PULL BOX (01a)" / "POLE (0101)" / "LIGHT POLE 0102" / "SP01" / "CAB 02B" / "ITS VAULT (02c)" → {kind, itemNo}
  function endpointRef(txt) {
    // OCR: "(Ole)" / "(D1e)" / "CAB O1A" → 01 (letters read for the group's digits)
    const t = clean(txt).replace(/(\(|\bCAB\s*|\bSP-?)([ODQoIl|]|\d)([ODQoIl|]|\d)(?=[A-Za-z]?\)?)/g, (m, a, b, c) => a + [b, c].map(x => /[ODQo]/.test(x) ? '0' : /[Il|]/.test(x) ? '1' : x).join('')).toUpperCase();
    let m = t.match(/(?:PULL\s*BOX|VAULT|PB)\s*\(?\s*(\d{1,3})\s*([A-Z])\s*\)?/); if (m) return { kinds: ['pullbox'], itemNo: m[1].padStart(2, '0') + m[2].toLowerCase() };
    m = t.match(/POLE\s*\(?\s*(\d{2})\s*(\d{2})\s*\)?/); if (m) return { kinds: ['lightpole'], itemNo: m[1] + m[2] };
    m = t.match(/POLE\s*\(?\s*(\d{1,3})\s*([A-Z])\s*\)?/); if (m) return { kinds: ['signalpole', 'itspole'], itemNo: m[1].padStart(2, '0') + m[2] };
    m = t.match(/^SP\s*-?\s*(\d{1,3})\s*([A-Z]?)$/); if (m) return { kinds: ['pedestal'], key: searchKey('SP' + m[1].padStart(2, '0') + m[2]), key2: searchKey('SP' + m[1] + m[2]) };
    m = t.match(/^CAB\s*(\w+)$/); if (m) return { kinds: ['cabinet'], key: searchKey('CAB' + m[1]) };
    m = t.match(/^DMS\s*(\w+)$/); if (m) return { kinds: ['dms'], key: searchKey('DMS' + m[1]) };
    return null;
  }
  function findEndpoint(items, ref, schedule) {
    if (!ref) return null;
    const pool = items.filter(i => ref.kinds.includes(i.kind));
    const hit = i => ref.itemNo ? i.itemNo === ref.itemNo : (searchKey(i.itemNo) === ref.key || searchKey(i.itemNo) === ref.key2);
    return pool.find(i => hit(i) && i.schedule === schedule) || pool.find(hit) || null;
  }

  // The row's place on the page with its doubtful cells (from the item's flags), for FTSnip; null when unknown
  function snipOf(it) {
    const s = it && it.src; if (!s) return null;
    const c = s.cols || {}, marks = [];
    for (const f of it.flags || []) {
      // "OCR not sure: number, station" names several cells; the other flags name one
      if (/number/i.test(f)) marks.push(...(c.number || []));
      if (/station/i.test(f)) marks.push(...(c.station || []));
      if (/offset/i.test(f)) marks.push(...(c.offset || []));
      if (/LT\/RT/.test(f)) marks.push(...(c.side || []));
      if (/From \/ To/.test(f)) marks.push(...(c.from || []));
      if (/EX\. mark|existing/i.test(f)) marks.push(...(c.ex || []));
    }
    const seen = new Set();
    return { page: s.page, x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1, marks: marks.filter(m => { const k = Math.round(m.x0) + ':' + Math.round(m.x1); if (seen.has(k)) return false; seen.add(k); return true; }) };
  }

  // ── Fixing a row by hand (import preview, step-through check, item details) ──
  // One typed value onto an item; clears the flag about that cell. list = the other items (signal heads follow their pole).
  // How much of an item is existing: 'all', 'part' (a run with new wires in existing conduit, a new luminaire on an
  // existing pole) or ''
  function modifiedHere(it) {        // a black X under MODIFY EXISTING on an existing item: new work
    const h = Object.keys(it.fields || {}).find(k => /^MODIFYEXISTING(SERVICE)?$/.test(k.replace(/\s+/g, '')) && isX(it.fields[k]));
    return !!(h && it.existing && it.greenCells && !it.greenCells.includes(h));
  }
  function existingState(it) {
    if (it.green) return 'all';
    if (modifiedHere(it)) return 'part';
    if (it.kind === 'conduit' && it.exParts) {
      const lines = (it.sub || []).length ? it.sub.map((f, i) => [f, (it.exSub || [])[i] || []]).concat([[Object.fromEntries(Object.entries(it.fields || {}).filter(([h]) => !it.sub.some(s => h in s))), it.exParts]]) : [[it.fields || {}, it.exParts]];
      const st = lines.flatMap(([f, ex]) => Object.entries(f).filter(([h, v]) => clean(v) && !/^[-\u2013]+$/.test(clean(v)) && !isX(v) && /^(CONDUIT|CONDUCTOR|POWER|GROUND|FIBER|CCTV|RADAR|ETHERNET|CABLE|SIGNAL)/.test(h) && !/CIRCUIT|CKT|VOLTAGE|SP\s*#/.test(h)).map(([h]) => ex.includes(h)));
      return !st.length ? (it.existing ? 'all' : '') : st.every(Boolean) ? 'all' : st.some(Boolean) ? 'part' : '';
    }
    if (it.lumType && it.lumEx != null && !!it.lumEx !== !!it.existing) return 'part';
    return it.existing ? 'all' : '';
  }
  function applyEdit(it, k, v, list) {
    it.flags = it.flags || [];
    if (k === 'sta') { const p = parseSta(v); it.sta = p ? p.sta : null; it.flags = it.flags.filter(f => !/station/i.test(f)); }
    else if (k === 'off') { const n = parseOff(v); it.offAbs = n; it.flags = it.flags.filter(f => !/offset/i.test(f)); }
    else if (k === 'side') { it.side = parseSide(v); it.flags = it.flags.filter(f => !/LT\/RT/i.test(f)); }
    else if (k === 'itemNo') {
      const old = it.itemNo; it.itemNo = String(v).trim(); it.flags = it.flags.filter(f => !/number/i.test(f));
      (list || []).filter(x => x.kind === 'head' && x.parentNo === old && x.schedule === it.schedule).forEach(x => { x.parentNo = it.itemNo; x.itemNo = it.itemNo + x.itemNo.slice(old.length); });
    }
    else if (k === 'align') it.align = String(v).trim().toUpperCase();
    else if (k === 'from' || k === 'to') { it[k] = String(v).trim(); it.flags = it.flags.filter(f => !/From \/ To/.test(f)); }
    // ticked or unticked by hand: goes for the whole item, whatever the sheet's colors say
    else if (k === 'existing') { it.existing = !!v; for (const x of ['green', 'greenCells', 'exParts', 'exSub', 'lumEx']) delete it[x]; it.greenCells = []; }
    else it[k] = v;
    if (it.offAbs != null) it.off = it.side === 'LT' ? -it.offAbs : it.offAbs; else it.off = null;
    if (it.kind === 'signalpole') (list || []).filter(x => x.kind === 'head' && x.parentNo === it.itemNo && x.schedule === it.schedule).forEach(x => Object.assign(x, { align: it.align, sta: it.sta, off: it.off, offAbs: it.offAbs, side: it.side }));
    return it;
  }
  // The values to show in the step-through check, the doubtful ones marked, with the readings to pick from
  function reviewFields(it) {
    const fl = (it.flags || []).join('; '), has = rx => rx.test(fl);
    const ocr = (it.flags || []).find(f => /OCR not sure/.test(f)) || '';
    const alt = ocr.match(/\(read (.+?) or (.+?)\)/);
    const F = [{ k: 'itemNo', label: 'Number', value: /^\?/.test(it.itemNo || '') ? '' : it.itemNo, bad: has(/number/i) }];
    // existing (the EX. mark or green on the sheet): Yes / No; "part" when only some of it is existing (exports keep the parts)
    const exVal = it.existing ? 'Yes' : (it.exParts || []).length || (it.exSub || []).some(x => (x || []).length) || it.lumEx ? 'Part' : 'No';
    const exF = { k: 'existing', label: 'Existing (EX.)', value: exVal, bad: has(/EX\. mark|existing/i), options: [{ v: 'Yes' }, { v: 'No' }] };
    if (it.kind === 'conduit') {
      F.push({ k: 'from', label: 'From', value: it.from || '', bad: has(/From \/ To/) }, { k: 'to', label: 'To', value: it.to || '', bad: has(/From \/ To/) }, exF);
      return F;
    }
    if (it.kind === 'loop') return F;
    F.push(exF);
    const staOpts = [];
    if (it.staText && has(/station/i)) { const raw = String(it.staText).replace(/^\s*"?[A-Za-z][A-Za-z0-9]{0,4}"?\s+/, '').trim(); if (raw && raw !== fmtSta(it.sta)) staOpts.push({ v: raw, label: 'as printed: ' + raw }); }
    F.push({ k: 'align', label: 'Alignment label', value: it.align || '', bad: false },
      { k: 'sta', label: 'Station', value: it.sta != null ? fmtSta(it.sta) : '', bad: has(/station/i), options: staOpts },
      { k: 'off', label: 'Offset (ft)', value: it.offAbs ?? '', bad: has(/offset/i), mode: 'decimal', options: alt ? [alt[1], alt[2]].filter((v, j, a) => a.indexOf(v) === j).map(v => ({ v })) : [] },
      { k: 'side', label: 'LT / RT', value: it.side || '', bad: has(/LT\/RT/), options: [{ v: 'LT' }, { v: 'RT' }] });
    return F;
  }
  // Every typed value onto the item; the row was checked against the sheet, so its flags go
  function applyReview(it, vals, list) {
    if ('sta' in vals && vals.sta && !parseSta(vals.sta)) return 'Station: type it like 12+34.56';
    if ('off' in vals && vals.off && parseOff(vals.off) == null) return 'Offset: type a number of feet';
    if ('itemNo' in vals && !vals.itemNo) return 'Type the item number';
    if ('existing' in vals && !/^(Y|YES|N|NO|PART|X|)$/i.test(String(vals.existing).trim())) return 'Existing: Yes or No';
    const F = reviewFields(it);
    for (const f of F) {
      if (!(f.k in vals) || String(vals[f.k]).trim().toUpperCase() === String(f.value ?? '').toUpperCase()) continue;
      if (f.k === 'existing') { const v = String(vals.existing).trim().toUpperCase(); if (v !== 'PART') applyEdit(it, 'existing', /^(Y|YES|X)$/.test(v), list); }
      else applyEdit(it, f.k, vals[f.k], list);
    }
    it.flags = [];
    it.checked = true;
    return it;
  }

  // ── Two rows the reader joined into one ("05 20" + "05 21" \u2192 052021): split it by hand ──
  // Each cell's text is cut where its first words start again ("PULL BOX (05l) PULL BOX (05m)"), or between two
  // single values ("30' 362'"); otherwise both rows keep it to retype.
  function splitText(v) {
    const t = clean(v); if (!t) return [t, t];
    const w = t.split(' ');
    if (w.length === 2) return w;
    for (let n = Math.min(3, Math.floor(w.length / 2)); n >= 1; n--) {
      const head = w.slice(0, n).join(' ');
      for (let k = n; k <= w.length - n; k++) if (w.slice(k, k + n).join(' ') === head) return [w.slice(0, k).join(' '), w.slice(k).join(' ')];
    }
    if (w.length % 2 === 0) { const h = w.length / 2; return [w.slice(0, h).join(' '), w.slice(h).join(' ')]; }
    return [t, t];
  }
  // A joined number: "052021" \u2192 0520 + 0521, "05 20 05 21" \u2192 0520 + 0521; else the second row's is left to type
  function splitNumber(no) {
    const d = String(no || '').replace(/\s+/g, '');
    if (/^\d{6}$/.test(d)) return [d.slice(0, 4), d.slice(0, 2) + d.slice(4)];
    if (/^\d{8}$/.test(d)) return [d.slice(0, 4), d.slice(4)];
    const m = d.match(/^(\d{2}[A-Za-z])(\d{2}[A-Za-z])$/); if (m) return [m[1], m[2]];
    return [no, ''];
  }
  // Safety net after the table is read: a row about twice the usual height whose number is two numbers in a row
  // (052021 = 0520 + 0521) is two rows whose dividing line wasn't found. Split it, marked "check every value".
  function consecutive(a, b) {
    if (!a || !b || a.length !== b.length || a.slice(0, -2) !== b.slice(0, -2)) return false;
    const x = a.slice(-2), y = b.slice(-2);
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) return +y === +x + 1;
    return x[0] === y[0] && y.charCodeAt(1) === x.charCodeAt(1) + 1;
  }
  function splitJoinedItems(its, tab) {
    const typ = median((tab.rows || []).map(r => r.y1 - r.y0).filter(h => h > 1));
    if (!typ) return its;
    const out = [];
    for (const it of its) {
      out.push(it);
      if (['head', 'signalpole', 'loop'].includes(it.kind) || !it.src) continue;
      const h = it.src.y1 - it.src.y0, [na, nb] = splitNumber(it.itemNo);
      if (h > typ * 1.6 && h < typ * 2.7 && nb && consecutive(na, nb)) out.push(splitRow(it, { itemNo: it.itemNo }));
    }
    return out;
  }
  // Splits `it` in place (the first row) and returns the second row as a new item. vals = what is typed in the
  // check dialog for the joined row (its number is used when given).
  function splitRow(it, vals) {
    const b = JSON.parse(JSON.stringify(it));
    for (const k of ['id', 'checked', 'history', 'status', 'note', 'photos', 'snip', '_keepSnip', 'src', 'missing', 'fromId', 'toId']) delete b[k];
    const [na, nb] = splitNumber(vals && vals.itemNo || it.itemNo);
    it.itemNo = na; b.itemNo = nb || '?' + na + '-2';
    for (const k of ['from', 'to', 'type', 'lumType', 'comments', 'staText']) if (it[k]) { const [x, y] = splitText(it[k]); it[k] = x; b[k] = y; }
    for (const k of Object.keys(it.fields || {})) { const [x, y] = splitText(it.fields[k]); it.fields[k] = x; b.fields[k] = y; }
    const L = Object.keys(it.fields || {}).find(k => /LENGTH/i.test(k));
    if (L) { it.lengthFt = parseOff(it.fields[L]); b.lengthFt = parseOff(b.fields[L]); }
    const half = Math.ceil((it.sub || []).length / 2); b.sub = (it.sub || []).slice(half); it.sub = (it.sub || []).slice(0, half);
    const note = 'split from a joined row: check every value';
    it.flags = [...new Set([...(it.flags || []).filter(f => !/number/i.test(f)), note])];
    b.flags = [...new Set([...(b.flags || []).filter(f => !/number/i.test(f)), note, ...(nb ? [] : ['number unreadable'])])];
    // the sheet snippet: each row is half of the joined band
    if (it.src) { const m = (it.src.y0 + it.src.y1) / 2; b.src = { ...it.src, y0: m }; it.src = { ...it.src, y1: m }; }
    return b;
  }

  const api = { headType, dedupePaths, KINDS, STATUSES, SCHEDULES, titleKind, fuzzyTitleKind, findRules, tablesOnPage, tableFrame, readTable, columnRoles, itemsFromTable, checkItems,
    parseSta, parseOff, parseSide, itemNoOf, searchKey, fmtSta, idOf, endpointRef, findEndpoint, scheduleOfSheet, sheetNoOf, titlesFromWords, titlesFromOcr,
    pageModel, findSheets, sheetOfPage, findSheetsOCR, readSheets, offsetDoubt, snipOf, applyEdit, existingState, reviewFields, applyReview, splitRow, splitText, splitNumber, splitJoinedItems, settleExMarks };
  root.FTSched = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
