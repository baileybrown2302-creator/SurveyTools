/* Field Tools - construction notes beside items on the SLI plan sheets (window.FTPlanNotes).
   On the lighting, signal and ITS plan sheets an item's number, such as (10a) or SP-04a, has circled note numbers next to it,
   and the notes are listed on the same sheet. For the items asked for, this finds their plan sheets, the circles beside their
   numbers and the text of those notes. Needs plansheets.js (FTPlans) and schedules.js (FTSched).

   await FTPlanNotes.read(pdf, items, { all, onStatus, cancel, sheets })
     items   schedule items as read by FTSched.readSheets; each gets planNotes: [{ n: '10', text, sheet: 'LT10', page }]
     all     every item of the import, to know which plan sheet a service pedestal is on (the one of the items around it)
     -> { sheets: ['LT10', ...], found: items with a note }

   A plan sheet is found from the item's number: 10a and SP-10a are on LT10, 04a on T04, T04A or T04B. A circle is told apart by its
   picture, compared with the circles in front of the listed notes, so a badly read "10" can't become another note. */
(function (root) {
  'use strict';
  const S = () => root.FTSched, P = () => root.FTPlans;
  const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const PREFIX = { Lighting: 'LT', Signal: 'T', ITS: 'ITS' };
  const split = sh => { const m = String(sh || '').toUpperCase().match(/^([A-Z]+)\s?-?0*(\d+)([A-Z]?)$/); if (!m) return null;
    const b = String(sh).match(/0(\d)8B?$/);          // T05B read as T058
    return b && m[2].length === 2 ? { pre: m[1], n: +b[1], sfx: 'B' } : { pre: m[1], n: +m[2], sfx: m[3] }; };
  const digits = no => { const m = String(no || '').match(/^\D*(\d{2})/); return m ? +m[1] : null; };

  // -- Which sheets --
  // The sheet number an item is on: from its own number, or for anything but a pull box from the pull box next to it
  function sheetsOf(it, all) {
    const n = digits(it.itemNo);
    if (it.kind !== 'pullbox' && it.sta != null) {
      let b = null;
      for (const o of all) if (o !== it && o.schedule === it.schedule && o.kind === 'pullbox' && o.sta != null && (o.align || '') === (it.align || '') && digits(o.itemNo)) { const d = Math.abs(o.sta - it.sta); if (d < 200 && (!b || d < b.d)) b = { d, n: digits(o.itemNo) }; }
      if (b) return [b.n];
    }
    return n ? [n] : [];
  }
  // Sheet number of one page: the text layer, or OCR of the top right corner
  async function sheetNo(pdf, p, ocr) {
    const pdfjs = await P().loadPdfJs(), page = await pdf.getPage(p);
    try {
      const tx = await P().pageTextItems(pdfjs, page, p);
      if (P().textLooksUsable(tx.items)) return S().sheetNoOf(tx.items, tx.w, tx.h);
      const v = page.getViewport({ scale: 1 }), r = { x0: v.width * 0.88, x1: v.width, y0: 0, y1: v.height * 0.12 }, s = 4, c = await P().renderRegion(page, s, r), w = await ocr();
      await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '' });
      const { data } = await w.recognize(c); c.width = c.height = 0;
      return S().sheetNoOf((data.words || []).filter(x => x.text.trim()).map(x => ({ str: x.text.trim(), x0: r.x0 + x.bbox.x0 / s, x1: r.x0 + x.bbox.x1 / s, y: (x.bbox.y0 + x.bbox.y1) / 2 / s })), v.width, v.height);
    } finally { P().freePage(page); }
  }

  // -- Circles --
  // White shapes closed in by a ring: about as wide as high, and a round share of their box. -> [{ x, y, r, lab }] in points
  function circles(model) {
    const { gray, W, H, scale: s } = model, lo = 7 * s, hi = 22 * s, seen = new Uint8Array(W * H), out = [], st = new Int32Array(W * H);
    for (let i0 = 0; i0 < gray.length; i0++) {
      if (seen[i0] || gray[i0] < 170) continue;
      let n = 0, a = W, b = 0, c = H, d = 0, sp = 0; st[sp++] = i0; seen[i0] = 1;
      while (sp) {
        const i = st[--sp], x = i % W, y = (i - x) / W; n++;
        if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y;
        if (x > 0 && !seen[i - 1] && gray[i - 1] >= 170) { seen[i - 1] = 1; st[sp++] = i - 1; }
        if (x < W - 1 && !seen[i + 1] && gray[i + 1] >= 170) { seen[i + 1] = 1; st[sp++] = i + 1; }
        if (y > 0 && !seen[i - W] && gray[i - W] >= 170) { seen[i - W] = 1; st[sp++] = i - W; }
        if (y < H - 1 && !seen[i + W] && gray[i + W] >= 170) { seen[i + W] = 1; st[sp++] = i + W; }
      }
      const w = b - a + 1, h = d - c + 1;
      if (w < lo || w > hi || h < lo || h > hi || w / h > 1.12 || h / w > 1.12 || n / (w * h) < 0.45 || n / (w * h) > 0.8) continue;
      // round: the corners of the box are outside it
      const X = (a + b) / 2, Y = (c + d) / 2, r = (w + h) / 4, corner = (dx, dy) => { let k = 0; for (let t = 0.8; t < 0.96; t += 0.05) { const j = Math.round(Y + dy * r * t) * W + Math.round(X + dx * r * t); if (gray[j] < 170) k++; } return k; };
      let ring = 0; for (let q = 0; q < 32; q++) { let hit = 0; for (let e = -1; e <= 3 && !hit; e++) { const j = Math.round(Y + Math.sin(q * Math.PI / 16) * (r + e)) * W + Math.round(X + Math.cos(q * Math.PI / 16) * (r + e)); if (gray[j] < 170) hit = 1; } ring += hit; }
      if (ring < 28) continue;
      out.push({ x: X / s, y: Y / s, r: r / s });
    }
    return out;
  }
  // What is written in a circle, as a small picture cropped to its ink; null when it is empty
  const GW = 24, GH = 20;
  function glyph(model, c) {
    const { gray, W, scale: s } = model, R = c.r * s * 0.86, X = c.x * s, Y = c.y * s; let a = 1e9, b = -1, t = 1e9, d = -1;
    const ink = (x, y) => (x - X) ** 2 + (y - Y) ** 2 <= R * R ? Math.max(0, 200 - gray[y * W + x]) : 0;
    for (let y = Math.ceil(Y - R); y <= Y + R; y++) for (let x = Math.ceil(X - R); x <= X + R; x++) if (ink(x, y) > 60) { if (x < a) a = x; if (x > b) b = x; if (y < t) t = y; if (y > d) d = y; }
    if (b < 0) return null;
    const w = b - a + 1, h = d - t + 1, g = new Float32Array(GW * GH), k = h / GH;      // same scale both ways, centered
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const x0 = (a + b + 1) / 2 + (i - GW / 2) * k, y0 = t + j * k; let v = 0, m = 0;
      for (let y = Math.floor(y0); y < y0 + k; y++) for (let x = Math.floor(x0); x < x0 + k; x++) { v += ink(x, y); m++; }
      g[j * GW + i] = m ? v / m : 0;
    }
    return { g, asp: w / h };
  }
  function alike(p, q) {
    if (!p || !q || Math.abs(p.asp - q.asp) > 0.35) return 0;
    let best = 0;
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
      let s = 0, a = 0, b = 0;
      for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const x = p.g[j * GW + i], u = i + dx, v = j + dy, y = u < 0 || v < 0 || u >= GW || v >= GH ? 0 : q.g[v * GW + u]; s += x * y; a += x * x; b += y * y; }
      best = Math.max(best, s / Math.sqrt(a * b || 1));
    }
    return best;
  }

  // -- The list of notes --
  // Circles above each other with text beside them -> [{ n, text, c }]
  function legend(cs, words) {
    const cols = [], out = [], used = new Set();
    for (const c of cs) { const k = cols.find(k => Math.abs(k[0].x - c.x) < 1.5 && Math.abs(k[0].r - c.r) < 1); if (k) k.push(c); else cols.push([c]); }
    for (const col of cols) {
      if (used.has(col[0])) continue;
      col.sort((a, b) => a.y - b.y);
      const beside = c => words.filter(w => w.y > c.y - c.r - 1 && w.y < c.y + c.r + 1 && w.x0 > c.x + c.r - 1 && w.x0 < c.x + c.r + 30).sort((a, b) => a.x0 - b.x0)[0];
      const ns = col.map(c => ({ c, w: beside(c) })).filter(o => o.w); if (!ns.length) continue;
      const L = ns.map(o => o.w.x0).sort((a, b) => a - b)[ns.length >> 1], good = ns.filter(o => Math.abs(o.w.x0 - L) < 4);
      good.forEach((o, i) => {
        // its lines, down to the next note or a gap; a line ends at a wide gap (the drawing, or another column of notes)
        const top = o.c.y - o.c.r - 2, end = good[i + 1] ? good[i + 1].c.y - good[i + 1].c.r * 0.9 : 1e9, h = Math.max(4, o.w.h), lines = [];
        for (const w of words.filter(w => w.y >= top && w.y < end && w.x0 >= L - 4).sort((a, b) => a.y - b.y)) { const l = lines.find(l => Math.abs(l.y - w.y) < h * 0.55); if (l) l.ws.push(w); else lines.push({ y: w.y, ws: [w] }); }
        const text = []; let last = null;
        for (const l of lines) {
          l.ws.sort((a, b) => a.x0 - b.x0);
          if (Math.abs(l.ws[0].x0 - L) > 6) continue;
          if (last != null && l.y - last > h * 2.6) break;
          last = l.y; let x = l.ws[0].x0; for (const w of l.ws) { if (w.x0 - x > h * 5) break; text.push(w.str); x = w.x1; }
        }
        const t = clean(text.join(' ')); if ((t.match(/[A-Z]{3,}/g) || []).length >= 3) { out.push({ text: t, c: o.c, col: cols.indexOf(col) }); used.add(o.c); }
      });
    }
    return out;
  }
  // The sheet with its drawing taken off: only shapes the size of letters are left, so the numbers can be read. The rings go too.
  function textOnly(model) {
    const { gray, W, H, scale: s } = model, seen = new Uint8Array(W * H), st = new Int32Array(W * H), big = 9 * s, c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'), id = x.createImageData(W, H), px = id.data; px.fill(255); const parts = [];
    const at = i => gray[i] < 190 && !seen[i];
    for (let i0 = 0; i0 < gray.length; i0++) {
      if (!at(i0)) continue;
      let a = W, b = 0, t = H, d = 0, sp = 1, n = 0; const list = []; st[0] = i0; seen[i0] = 1;
      while (sp) {
        const i = st[--sp], X = i % W, Y = (i - X) / W; if (n++ < 4000) list.push(i);
        if (X < a) a = X; if (X > b) b = X; if (Y < t) t = Y; if (Y > d) d = Y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const u = X + dx, v = Y + dy; if (u < 0 || v < 0 || u >= W || v >= H) continue; const j = v * W + u; if (at(j)) { seen[j] = 1; st[sp++] = j; } }
      }
      if (n < 4000 && b - a < big && d - t < big) { if (d - t > 2.5 * s || b - a > 1.5 * s) parts.push({ x0: a / s, x1: (b + 1) / s, y0: t / s, y1: (d + 1) / s }); for (const i of list) { const v = Math.max(0, (gray[i] - 60) * 1.2); px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v; } }
    }
    x.putImageData(id, 0, 0); c.parts = parts; return c;
  }
  // The numbers of the listed notes. They go up along the list, which settles a doubtful one.
  async function number(notes, model, worker) {
    for (const o of notes) {
      const s = model.scale, R = o.c.r * s, k = 3, m = document.createElement('canvas'), W = Math.round(2 * R * k) + 40; m.width = m.height = W;
      const x = m.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, W); x.save(); x.beginPath(); x.arc(W / 2, W / 2, R * 0.88 * k, 0, 7); x.clip(); x.imageSmoothingEnabled = true;
      x.drawImage(model.canvas, o.c.x * s - R, o.c.y * s - R, 2 * R, 2 * R, 20, 20, 2 * R * k, 2 * R * k); x.restore();
      const one = o.g && o.g.asp < 0.85;
      await worker.setParameters({ tessedit_pageseg_mode: one ? '10' : '7', tessedit_char_whitelist: '0123456789' });
      const { data } = await worker.recognize(m); m.width = m.height = 0;
      const t = (data.text || '').replace(/\D/g, ''); o.n = t.length === (one ? 1 : 2) || (!one && t.length === 1) ? t : ''; o.conf = o.n ? data.confidence : 0;
    }
    // each column of notes goes up: a number out of order gives way to the surer one, and a single gap fills itself
    for (let i = 0; i < notes.length; i++) for (let j = i + 1; j < notes.length; j++) { const a = notes[i], b = notes[j]; if (a.col === b.col && a.n && b.n && +a.n >= +b.n) (a.conf < b.conf ? a : b).n = ''; }
    notes.forEach((o, i) => { const a = notes[i - 1], b = notes[i + 1]; if (!o.n && a && b && a.col === o.col && b.col === o.col && a.n && +b.n === +a.n + 2) o.n = String(+a.n + 1); });
  }

  // -- Item numbers on the drawing --
  // "(10a)", "SP-04a" and the other tags a note can belong to (conduit runs, poles). want: numbers looked for
  const fix = s => s.replace(/[OoQDU@\u00d8\u00f8&]/g, '0').replace(/[Il|!]/g, '1').replace(/Z/g, '2').replace(/S/g, '5');
  function tags(words, n) {
    const out = [], nn = String(n).padStart(2, '0');
    for (const w of words) {
      const t = w.str.replace(/\s+/g, ''); let m, id = null;
      if ((m = t.match(/^S[P5F][-_.~\u2013\u2014]*(..)([a-z]?)\W*$/i))) id = 'SP' + fix(m[1]) + m[2].toLowerCase();
      else if ((m = t.match(/^[(\[{CGt1I]?(..)([a-z0-9])[)\]}JI1l]?\W*$/)) && /[(\[{)\]}]/.test(t)) { const a = fix(m[1]); id = (a !== nn && (a[0] === nn[0] || a[1] === nn[1]) ? nn : a) + ({ 0: 'o', 9: 'g', 1: 'l', 6: 'b' }[m[2]] || m[2]); }
      else if (/^\W?\d{4}\W?$/.test(t)) id = '#' + t.replace(/\D/g, '');
      if (id) out.push({ id, w, x0: w.x0, x1: w.x1, y: w.y, h: w.h });
    }
    return out;
  }
  const tagOf = it => it.kind === 'pullbox' ? String(it.itemNo).toLowerCase() : 'SP' + String(it.itemNo).replace(/^SP|[^\dA-Za-z]/gi, '').toLowerCase();

  // Rows of 4 to 7 letters beside a circle, such as "(10a)" and "SP-04a"
  function rowsAt(parts, c) {
    const near = parts.filter(p => p.x1 > c.x - c.r - 45 && p.x0 < c.x + c.r + 45 && Math.abs((p.y0 + p.y1) / 2 - c.y) < c.r + 18 && !(Math.hypot((p.x0 + p.x1) / 2 - c.x, (p.y0 + p.y1) / 2 - c.y) < c.r)).sort((a, b) => a.x0 - b.x0), rows = [];
    for (const p of near) {
      const y = (p.y0 + p.y1) / 2, r = rows.find(r => Math.abs(r.y - y) < 2.2 && p.x0 - r.x1 < 3.2);
      if (r) { r.x1 = Math.max(r.x1, p.x1); r.y0 = Math.min(r.y0, p.y0); r.y1 = Math.max(r.y1, p.y1); r.ps.push(p); } else rows.push({ ps: [p], y, x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 });
    }
    return rows.filter(r => r.ps.length >= 4 && r.ps.length <= 7 && r.x1 - r.x0 > 12 && r.x1 - r.x0 < 48);
  }
  // One plan sheet: the notes beside the items' numbers -> Map item -> [{ n, text, sheet, page }]
  const SAME = 0.8;
  async function readSheet(pdf, p, sheet, items, worker, dbg) {
    const model = await S().pageModel(pdf, p, { ocrScale: 3, textScale: 3 }), n = split(sheet).n, s = model.scale, plain = model.textOK ? null : textOnly(model);
    // words of a part of the cleaned sheet, drawn larger when small
    const readAt = async (x0, y0, x1, y1, up, psm, wl) => {
      const X = Math.max(0, Math.round(x0 * s)), Y = Math.max(0, Math.round(y0 * s)), w = Math.min(model.W, Math.round(x1 * s)) - X, h = Math.min(model.H, Math.round(y1 * s)) - Y, c = document.createElement('canvas'), m = up > 1 ? 10 : 0;
      c.width = w * up + 2 * m; c.height = h * up + 2 * m; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(plain, X, Y, w, h, m, m, w * up, h * up);
      await worker.setParameters({ tessedit_pageseg_mode: psm || '11', tessedit_char_whitelist: wl ? wl : psm ? '()-0123456789abcdefghijklmnopqrstuvwxyzSP' : '' });
      const { data } = await worker.recognize(c); c.width = c.height = 0;
      const q = v => (v - m) / up / s;
      return (data.words || []).filter(w => w.text.trim()).map(w => ({ str: w.text.trim(), x0: q(w.bbox.x0) + X / s, x1: q(w.bbox.x1) + X / s, y: q((w.bbox.y0 + w.bbox.y1) / 2) + Y / s, h: (w.bbox.y1 - w.bbox.y0) / up / s }));
    };
    if (plain) model.words = await readAt(0, 0, model.w, model.h, 1);
    const cs = circles(model), notes = legend(cs, model.words), got = new Map();
    for (const o of notes) o.g = glyph(model, o.c);
    if (notes.length) await number(notes, model, worker);
    const ls = new Set(notes.map(o => o.c)), free = [];
    for (const c of cs) { if (ls.has(c)) continue; const g = glyph(model, c), b = notes.map(o => ({ o, s: alike(g, o.g) })).sort((x, y) => y.s - x.s)[0]; if (b && b.s >= SAME) free.push({ c, o: b.o, s: b.s }); }
    // the numbers beside those circles again, each by itself and larger: the drawing around them spoils the first reading
    let tg = tags(model.words, n);
    if (plain) {
      const seen = [], near = [];
      for (const { c } of free) for (const g of rowsAt(plain.parts, c)) {
        if (seen.some(q => Math.abs(q.x0 - g.x0) < 2 && Math.abs(q.y0 - g.y0) < 2)) continue; seen.push(g);
        let t = (await readAt(g.x0 - 1.5, g.y0 - 1.5, g.x1 + 1.5, g.y1 + 1.5, 4, '7')).map(w => w.str).join('');
        // "(100)" is (10a), "(119)" is (11q): the letter alone, read as a letter
        if (/^\(?\d\d\d\)?$/.test(t) && /[()]/.test(t) && g.ps.length === 5) { const q = g.ps[3], a = (await readAt(q.x0 - 1, q.y0 - 1, q.x1 + 1, q.y1 + 1, 5, '10', 'abcdefghijkmnopqrstuvwxyz')).map(w => w.str).join(''); if (/^[a-z]$/.test(a)) t = t.replace(/\d(?=\)?$)/, a); }
        if (dbg) dbg.push('#' + t);
        near.push(...tags([{ str: t, x0: g.x0, x1: g.x1, y: (g.y0 + g.y1) / 2, h: g.y1 - g.y0 }], n));
      }
      tg = tg.filter(t => !near.some(q => Math.abs(q.y - t.y) < 5 && q.x0 < t.x1 && q.x1 > t.x0)).concat(near);
    }
    const wantTags = new Map(items.map(it => [tagOf(it), it]));
    for (const { c, o, s: sim } of free) {
      let b = null; for (const t of tg) { const d = Math.hypot(Math.max(t.x0 - c.x, c.x - t.x1, 0), Math.abs(t.y - c.y)) - c.r; if (d < 18 && (!b || d < b.d)) b = { d, t }; }
      let it = b && wantTags.get(b.t.id);
      if (b && !it && /^SP/.test(b.t.id)) { const like = items.filter(i => { const w = tagOf(i); return w.length === b.t.id.length && [...w].filter((x, k) => x !== b.t.id[k]).length === 1; }); if (like.length === 1) it = like[0]; } if (dbg) dbg.push([b && b.t.id, o.n, +sim.toFixed(2), Math.round(c.x), Math.round(c.y)]);
      if (it) { if (!got.has(it)) got.set(it, []); if (!got.get(it).some(x => x.text === o.text)) got.get(it).push({ n: o.n, text: o.text, sheet, page: p }); }
    }
    if (dbg) dbg.push({ sheet, p, circles: cs.length, notes: notes.map(o => [o.n, Math.round(o.conf), o.text]), tags: tg.map(t => t.id).join(' ') });
    // no circle read beside it, but a note of this sheet hands this kind of item to another schedule: that note, marked as such
    for (const it of items) if (!got.has(it) && !it.existing) { const o = notes.find(o => { const x = root.FTOverlap && root.FTOverlap.named(o.text); return x && x !== it.schedule && (it.kind === 'pullbox' ? /PULL ?BOX/ : /SERVICE|PEDESTAL/).test(o.text); }); if (o) got.set(it, [{ n: o.n, text: o.text, sheet, page: p, guess: true }]); }
    model.canvas.width = model.canvas.height = 0; if (plain) plain.width = plain.height = 0;
    return got;
  }

  async function read(pdf, items, opts = {}) {
    const all = opts.all || items, say = t => opts.onStatus && opts.onStatus(t), stop = () => opts.cancel && opts.cancel(), done = [];
    let worker = null; const ocr = async () => worker || (worker = await P().createOcrWorker());
    try {
      for (const sch of Object.keys(PREFIX)) {
        const mine = items.filter(i => i.schedule === sch); if (!mine.length || stop()) continue;
        const src = all.filter(i => i.schedule === sch && i.page), pages = src.map(i => i.page), pre = ((src.map(i => split(i.sheet)).find(Boolean)) || {}).pre || PREFIX[sch];
        if (!pages.length) continue;
        const want = new Set(mine.flatMap(i => sheetsOf(i, all))), found = [];
        // the plan sheets are next to the schedules, usually before them
        for (const [from, step] of [[Math.min(...pages) - 1, -1], [Math.max(...pages) + 1, 1]]) {
          let miss = 0;
          for (let p = from; p > 0 && p <= pdf.numPages && miss < 3 && !stop(); p += step) {
            if ([...want].every(n => found.some(f => f.s.n === n)) && step > 0) break;
            say(`Plan notes: looking for the ${sch.toLowerCase()} plan sheets, page ${p}`);
            const sh = await sheetNo(pdf, p, ocr), s = split(sh); if (opts.debug) opts.debug.push([p, sh]);
            if (!s || s.pre !== pre) { miss++; continue; }
            miss = 0; if (want.has(s.n)) found.push({ p, sh: s.pre + String(s.n).padStart(2, '0') + s.sfx, s });
          }
        }
        for (const f of found.sort((a, b) => a.p - b.p)) {
          if (stop()) break;
          const its = mine.filter(i => !(i.planNotes || []).some(n => !n.guess) && sheetsOf(i, all).includes(f.s.n)); if (!its.length) continue;      // T04A and T04B only for what T04 doesn't have
          say(`Plan notes: reading sheet ${f.sh} (page ${f.p})`); await ocr();
          for (const [it, ns] of await readSheet(pdf, f.p, f.sh, its, worker, opts.debug)) if (!it.planNotes || !ns[0].guess) it.planNotes = ns;
          done.push(f.sh);
        }
      }
    } finally { if (worker) await worker.terminate(); }
    return { sheets: done, found: items.filter(i => (i.planNotes || []).length).length };
  }
  root.FTPlanNotes = { read, readSheet, circles, legend, sheetsOf, split };
})(window);
