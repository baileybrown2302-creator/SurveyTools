/* Field Tools - reads an AEB (Agreement Estimate by Breakout) PDF (window.FTAeb).
   Used by Bid Items (bidestimate.html) and by Plan Set Import (planset.html), which can take the AEB along with the plan sets.
   FTAeb.isAeb(pdf)                       is this open PDF an AEB? 'yes' | 'maybe' (no text, letter-size pages) | ''
   FTAeb.read(pdf, { fileName, onStatus, cancel })  the contract, its breakouts and items, with checks (OCR when there is no usable text)
   FTAeb.checks(parsed)                   what adds up and what doesn't: [{ ok: true | false | null (a warning), txt }]
   FTAeb.recheck(breakout, item)          after an item was corrected by hand
   FTAeb.toContract(parsed, existing)     the record to save { contract, summary }; an existing contract keeps its notes and hand-added items */
(function () {
  'use strict';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
  const fmtMoney = v => { const n = parseFloat(v); return isNaN(n) ? String(v ?? '') : '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };

  // ── Tesseract OCR (fallback for Bluebeam-encoded PDFs) ───────────────────────
  const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  let tesseractLoaded = false;

  function loadTesseract() {
    if (tesseractLoaded || window.Tesseract) { tesseractLoaded = true; return Promise.resolve(); }
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TESSERACT_CDN;
      s.onload = () => { tesseractLoaded = true; resolve(); };
      s.onerror = () => reject(new Error('Could not load Tesseract OCR. Check your connection.'));
      document.head.appendChild(s);
    });
  }

  function isTextGarbled(items) {
    if (!items.length) return true;
    const combined = items.map(i => i.str).join('');
    if (combined.length < 50) return true;
    const printable = (combined.match(/[ -~]/g) || []).length;
    if (printable / combined.length < 0.7) return true;
    const lower = combined.toLowerCase();
    return !lower.includes('breakout') && !lower.includes('contract') && !lower.includes('project');
  }

  // PDF.js clips each Type 3 glyph to its declared bounding box before drawing.
  // When the bbox is invalid (zero/negative dimensions — "Bad bounding box" warning),
  // clip() makes the glyph invisible.  For OCR we only need pixels on screen, so
  // we proxy the canvas context and silently drop every clip() call so every
  // glyph renders regardless of its declared bbox.
  function makeNoClipCtx(realCtx) {
    return new Proxy(realCtx, {
      get(target, prop) {
        if (prop === 'clip') return () => {};
        const val = target[prop];
        return typeof val === 'function' ? val.bind(target) : val;
      },
      set(target, prop, value) { target[prop] = value; return true; }
    });
  }

  async function extractTextViaOCR(pdf, updateStatus, onlyPages, cancel) {
    updateStatus('Loading OCR engine… (first use downloads ~10 MB)');
    let worker;
    if (window.FTPlans) worker = await FTPlans.createOcrWorker();     // Plan Set Import: the app's own OCR engine, which works offline once saved
    else {
      await loadTesseract();
      updateStatus('Initializing OCR…');
      worker = await Tesseract.createWorker('eng', 1, {
        logger: m => {
          if (m.status === 'loading tesseract core' || m.status === 'loading language traineddata') {
            updateStatus(`Downloading OCR data… ${((m.progress||0)*100)|0}%`);
          }
        }
      });
    }
    // PSM 11 = sparse text: finds the scattered labels and table cells on these forms
    await worker.setParameters({ tessedit_pageseg_mode: '11' });
    const OCR_SCALE = 3.0;   // pixels per PDF point; results are converted back to points
    const pages = onlyPages || Array.from({ length: pdf.numPages }, (_, i) => i + 1);
    try {
      const allItems = [];
      for (const [n, p] of pages.entries()) {
        if (cancel && cancel()) break;
        updateStatus(`Reading page ${n + 1} / ${pages.length} with OCR…`);
        const page = await pdf.getPage(p);
        const vp = page.getViewport({ scale: OCR_SCALE });
        const canvas = document.createElement('canvas');
        canvas.width = vp.width; canvas.height = vp.height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        // no-clip proxy so Type 3 glyphs with bad bboxes still render
        await page.render({ canvasContext: makeNoClipCtx(ctx), viewport: vp }).promise;
        const { data } = await worker.recognize(canvas);
        for (const w of (data.words || [])) {
          const t = w.text.trim();
          if (!t) continue;
          const b = w.bbox;
          allItems.push({ str: t, x0: b.x0 / OCR_SCALE, x1: b.x1 / OCR_SCALE, y: (b.y0 + b.y1) / 2 / OCR_SCALE, h: (b.y1 - b.y0) / OCR_SCALE, page: p });
        }
      }
      return allItems;
    } finally {
      await worker.terminate();
    }
  }

  // Text items in PDF points: { str, x0, x1, y (vertical centre, top = 0), h, page }
  async function extractAllTextItems(pdf) {
    const items = [], pages = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      pages.push({ page: p, w: vp.width, h: vp.height });
      const tc = await page.getTextContent();
      for (const it of tc.items) {
        const str = (it.str || '').trim();
        if (!str) continue;
        const h = Math.abs(it.height || it.transform[3]) || 8;
        const x0 = it.transform[4];
        items.push({ str, x0, x1: x0 + (it.width || str.length * h * 0.5), y: vp.height - it.transform[5] - h * 0.35, h, page: p });
      }
    }
    return { items, pages };
  }

  // ── Layout helpers ──
  function groupLines(items) {
    const byPage = new Map();
    for (const it of items) { if (!byPage.has(it.page)) byPage.set(it.page, []); byPage.get(it.page).push(it); }
    const lines = [];
    for (const page of [...byPage.keys()].sort((a, b) => a - b)) {
      const its = byPage.get(page).slice().sort((a, b) => a.y - b.y);
      const pl = [];
      for (const it of its) {
        const last = pl[pl.length - 1];
        if (last && Math.abs(it.y - last.y) <= 3.5) { last.items.push(it); last.y = (last.y * (last.items.length - 1) + it.y) / last.items.length; }
        else pl.push({ page, y: it.y, items: [it] });
      }
      for (const l of pl) {
        l.items.sort((a, b) => a.x0 - b.x0);
        // phrases: neighbouring words joined (labels like "PROJECT EA :" become one piece)
        l.phrases = [];
        for (const it of l.items) {
          const ph = l.phrases[l.phrases.length - 1];
          if (ph && ((it.x0 - ph.x1 < Math.max(3, 0.6 * Math.max(ph.h, it.h)) && !/:\s*$/.test(ph.str)) || (it.str === ':' && it.x0 - ph.x1 < 20))) { ph.str += (it.x0 - ph.x1 < 0.8 ? '' : ' ') + it.str; ph.x1 = Math.max(ph.x1, it.x1); }
          else l.phrases.push({ str: it.str, x0: it.x0, x1: it.x1, y: it.y, h: it.h, page });
        }
        l.text = l.phrases.map(p => p.str).join(' ').replace(/\s+/g, ' ').trim();
        lines.push(l);
      }
    }
    return lines;
  }
  const KNOWN_LABEL = /^(MAINTENANCE|OTHER|CAPACITY|BREAKOUT TYPE|AGREEMENT|BID VERSION|DESIGNER|FUNCTIONAL|CLASSIFICATION|PHASE|ACTIVITY|WORK TYPE|BEGIN STATIONING|END STATIONING|PROJECT [A-Z]+|CONTRACT\S*|CONTRACTOR)\b/i;
  const isLabel = s => /:\s*$/.test(s) || (KNOWN_LABEL.test(s) && s === s.toUpperCase());
  // Value written to the right of a label: everything up to the next label, on the label's row or wrapped just above/below it
  function labelValue(pagePhrases, labelPh, { window = 6, below = window } = {}) {
    const row = pagePhrases.filter(p => Math.abs(p.y - labelPh.y) <= Math.max(window, 6) && p.x0 > labelPh.x1 + 1);
    const nextLabel = row.filter(p => isLabel(p.str)).sort((a, b) => a.x0 - b.x0)[0];
    const right = nextLabel ? nextLabel.x0 - 2 : Infinity;
    const vals = pagePhrases.filter(p => p !== labelPh && !isLabel(p.str) && p.x0 > labelPh.x1 + 1 && p.x0 < right && p.y - labelPh.y >= -window && p.y - labelPh.y <= below)
      .sort((a, b) => a.y - b.y || a.x0 - b.x0);
    return vals.map(v => v.str).join(' ').replace(/\s+/g, ' ').trim();
  }
  function findLabel(pagePhrases, rx, nearY) {
    const all = pagePhrases.filter(p => rx.test(p.str.replace(/\s+/g, ' ').trim()));
    if (nearY == null) return all[0];
    return all.filter(p => Math.abs(p.y - nearY) < 90).sort((a, b) => Math.abs(a.y - nearY) - Math.abs(b.y - nearY))[0];   // the one belonging to this breakout
  }

  // OCR clean-ups
  const OCR_DIGIT = s => s.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/[Ss]/g, '5').replace(/[Bb]/g, '8').replace(/[Gg]/g, '6').replace(/[Zz]/g, '2');
  function fixDescription(d) {
    return d.replace(/^['"“‘\s]+/, '')
      .replace(/\bINGH\b/g, 'INCH').replace(/(\d+)-NCH\b/g, '$1-INCH')
      .replace(/\b[C0]F\b/g, 'OF')
      .replace(/\s+/g, ' ').trim();
  }
  const fixStation = s => (s || '').replace(/\b(MP\s+[A-Z]{2}\s+\d+),(\d{3})\b/g, '$1.$2').replace(/\s+/g, ' ').trim();
  const UNIT_NORM = { 'SQVD': 'SQYD', 'UNFT': 'LINFT', 'UNPT': 'LINFT', 'LNFT': 'LINFT', 'LINET': 'LINFT', 'L5': 'LS', '15': 'LS', '1S': 'LS' };

  // Number candidates for a quantity / money cell, most likely first (OCR can drop or swap separators)
  function qtyCandidates(raw) {
    const s = raw.replace(/:/g, ',').replace(/[^\d.,]/g, '');
    const c = [];
    const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length;
    if (dots === 1) c.push(parseFloat(s.replace(/,/g, '')));
    if (dots >= 2) c.push(parseFloat(s.replace(/\.(?=.*\.)/g, '')));                 // 5.496.000 → 5496.000
    if (dots === 0 && commas >= 1) {
      const parts = s.split(','), dec = parts.pop();
      if (dec.length === 3) c.push(parseFloat(parts.join('') + '.' + dec));            // 445,000 → 445.000 (decimal read as comma)
      c.push(parseFloat(s.replace(/,/g, '')));
    }
    if (dots === 0 && commas === 0) { const n = parseInt(s, 10); if (s.length > 3) c.push(n / 1000); c.push(n); }
    return [...new Set(c.filter(isFinite))];
  }
  function moneyCandidates(raw) {
    const s = raw.replace(/:/g, ',').replace(/[^\d.,]/g, '');
    const c = [];
    const m = s.match(/^(.*)[.,](\d{2})$/);
    if (m) c.push(parseFloat(m[1].replace(/[.,]/g, '') + '.' + m[2]));                 // last separator before 2 digits is the decimal
    const plain = s.replace(/,/g, '');
    if (/^\d+\.\d+$/.test(plain)) c.push(parseFloat(plain));
    if (/^\d+$/.test(plain)) { c.push(parseInt(plain, 10) / 100); c.push(parseInt(plain, 10)); } // decimal point dropped
    if (/^\d+\.\d{3,}$/.test(plain)) c.push(parseInt(plain.replace('.', ''), 10) / 100);
    return [...new Set(c.filter(isFinite))];
  }
  // NDOT units of measure; an OCR misread is matched to the closest one
  const KNOWN_UNITS = ['LS','FA','EACH','LINFT','SQYD','SQFT','CUYD','CUFT','TON','POUND','DAY','HOUR','GAL','MGAL','ACRE','MILE','STA','LB','UNIT','SET','MONTH','WEEK','LANEMILE','KIP','CWT','MBM','LF','SY','SF','CY','EA'];
  function editDist(a, b) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] === b[j-1] ? 0 : 1)); return d[a.length][b.length]; }
  function fixUnit(u) {
    if (!u || KNOWN_UNITS.includes(u)) return { unit: u };
    const collapsed = u.replace(/(.)\1+/g, '$1');
    if (KNOWN_UNITS.includes(collapsed)) return { unit: collapsed, fixedFrom: u };
    const best = KNOWN_UNITS.filter(k => k.length >= 4 || u.length <= 3).map(k => [k, editDist(u, k)]).sort((a, b) => a[1] - b[1])[0];
    if (best && best[1] <= (u.length >= 5 ? 2 : 1)) return { unit: best[0], fixedFrom: u };
    return { unit: u, unknown: true };
  }
  const isNumTok = s => /^[\d][\d,.:]*$/.test(s) && /\d/.test(s);
  const lineMathOk = (q, u, a) => Math.abs(q * u - a) <= 0.015 + a * 1e-7;

  // Table columns from the "PAY ITEM NO | QUANTITY UNIT | DESCRIPTION | UNIT PRICE | AMOUNT" header row
  function tableColumns(line) {
    const words = [];
    for (const it of line.items) {
      // split multi-word text items into words with approximate positions
      const parts = it.str.split(/\s+/), cw = (it.x1 - it.x0) / Math.max(1, it.str.length);
      let pos = 0;
      for (const w of parts) { const i = it.str.indexOf(w, pos); words.push({ w: w.toUpperCase(), x0: it.x0 + i * cw, x1: it.x0 + (i + w.length) * cw }); pos = i + w.length; }
    }
    const find = (rx, after = -1) => words.find(w => rx.test(w.w) && w.x0 > after);
    const qty = find(/^QUANTITY$/), desc = find(/^DESCRIPTION$/);
    if (!qty || !desc) return null;
    const unit = words.find(w => /^(UNIT|MEAS)$/.test(w.w) && w.x0 > qty.x0 && w.x0 < desc.x0), price = find(/^PRICE$/, desc.x0), amtW = words.filter(w => w.x0 > (price ? price.x1 : desc.x1)).pop();
    return { qtyRight: qty.x1, unitLeft: unit ? unit.x0 : qty.x1 + 2, descLeft: desc.x0, priceRight: price ? price.x1 : null, amtRight: amtW ? amtW.x1 : null };
  }

  function parseBidItemRow(line, cols, payItemNo) {
    const toks = [];
    for (const it of line.items.slice(1)) {
      // OCR sometimes glues quantity and unit: "1.000LS"
      const g = it.str.match(/^([\d][\d,.:]*)([A-Za-z]{2,6})$/);
      if (g) { const cut = it.x0 + (it.x1 - it.x0) * g[1].length / it.str.length; toks.push({ str: g[1], x0: it.x0, x1: cut }, { str: g[2], x0: cut + 1, x1: it.x1 }); }
      else toks.push(it);
    }
    const qtyParts = [], descParts = [], up = [], amt = [];
    let unit = '';
    for (const t of toks) {
      const s = t.str.trim(), num = isNumTok(s);
      if (cols.priceRight && num && t.x1 > cols.priceRight - 75) {
        const dUp = Math.abs(t.x1 - cols.priceRight), dAmt = cols.amtRight ? Math.abs(t.x1 - cols.amtRight) : Infinity;
        (dUp <= dAmt ? up : amt).push(s);
      } else if (num && t.x1 <= cols.unitLeft + 3) qtyParts.push(s);
      else if (!num && !unit && !descParts.length && t.x0 >= cols.unitLeft - 12 && t.x0 < cols.descLeft - 6 && /^[A-Za-z0-9]{1,8}[.,;:]?$/.test(s)) {
        const u = s.replace(/[.,;:]+$/, '').toUpperCase(); unit = UNIT_NORM[u] || u;
      }
      else if (t.x0 >= cols.unitLeft + 10) descParts.push(s);
    }
    const description = fixDescription(descParts.join(' '));
    const qRaw = qtyParts.join(''), upRaw = up.join(''), amtRaw = amt.join('');
    const qC = qRaw ? qtyCandidates(qRaw) : [], uC = upRaw ? moneyCandidates(upRaw) : [], aC = amtRaw ? moneyCandidates(amtRaw) : [];
    if (!qC.length && (unit === 'LS' || unit === 'FA')) qC.push(1);
    let quantity = qC[0] ?? null, unitPrice = uC[0] ?? null, itemCost = aC[0] ?? null, check = 'ok', flag = '';
    if (quantity != null && unitPrice != null && itemCost != null) {
      let best = null;
      for (let i = 0; i < qC.length && !best; i++) for (let j = 0; j < uC.length && !best; j++) for (let k = 0; k < aC.length && !best; k++)
        if (lineMathOk(qC[i], uC[j], aC[k])) best = [qC[i], uC[j], aC[k]];
      if (best) {
        if (best[0] !== quantity || best[1] !== unitPrice || best[2] !== itemCost) { check = 'fixed'; flag = `Corrected misread numbers (read as ${qRaw} × ${upRaw} = ${amtRaw})`; }
        [quantity, unitPrice, itemCost] = best;
      } else { check = 'mismatch'; flag = `Quantity × unit price (${fmtMoney(quantity * unitPrice)}) doesn't match the amount`; }
    } else {
      check = 'incomplete';
      flag = 'Missing ' + [quantity == null && 'quantity', unitPrice == null && 'unit price', itemCost == null && 'amount'].filter(Boolean).join(', ');
    }
    if (!description) { check = 'incomplete'; flag = flag ? flag + '; no description' : 'No description'; }
    if (!unit) { check = check === 'ok' || check === 'fixed' ? 'incomplete' : check; flag = flag ? flag + '; no unit' : 'No unit'; }
    else {
      const fu = fixUnit(unit); unit = fu.unit;
      if (fu.fixedFrom) { if (check === 'ok') check = 'fixed'; flag = (flag ? flag + '; ' : '') + `Unit read as ${fu.fixedFrom}, corrected to ${fu.unit}`; }
      else if (fu.unknown) { if (check === 'ok') check = 'fixed'; flag = (flag ? flag + '; ' : '') + `Unit "${unit}" isn't a usual NDOT unit — check it`; }
    }
    return { id: uid(), bidItem: payItemNo, quantity, unitMeas: unit, description, unitPrice, itemCost, note: '', check, importFlag: flag };
  }

  // Where a line is on its page (points, top = 0), for the review's sheet snippet; not saved
  function lineBox(line) {
    const its = line.items || []; if (!its.length || !line.page) return null;
    const h = Math.max(6, ...its.map(i => i.h || 0));
    return { page: line.page, x0: Math.min(...its.map(i => i.x0)), x1: Math.max(...its.map(i => i.x1)), y0: line.y - h * 0.75, y1: line.y + h * 0.75 };
  }
  function parseAgreementEstimate(items, { fileName = '', usedOCR = false } = {}) {
    const lines = groupLines(items);
    const contract = { contractNo: '', projectNo: '', projectId: '', location: '', county: '', contractor: '', designer: '', breakouts: [], constructionTotal: null, usedOCR, warnings: [] };
    const pagesNo = [...new Set(lines.map(l => l.page))];
    const phrasesOf = pg => lines.filter(l => l.page === pg).flatMap(l => l.phrases);
    const val = (phs, rx, opts = {}) => { const l = findLabel(phs, rx, opts.nearY); return l ? labelValue(phs, l, opts) : ''; };

    // ── Contract header (first page that has it) ──
    for (const pg of pagesNo) {
      const phs = phrasesOf(pg);
      const set = (k, rx, opts) => { if (!contract[k]) { const v = val(phs, rx, opts); if (v) contract[k] = v; } };
      set('contractNo', /^CONTRACT\s*(#|N[O0]\.?)\s*:?$/i);
      set('projectId', /^PROJECT\s*(EA|ID)\s*:?$/i);
      set('projectNo', /^PROJECT\s*NUMBER\s*:?$/i);
      set('location', /^PROJECT\s*NAME\s*:?$/i, { window: 3.5 });
      set('location', /^LOCATION\s*:?$/i, { window: 3.5, below: 12 });
      set('contractor', /^CONTRACTOR\s*:?$/i);
      set('designer', /^DESIGNER\s*:?$/i, { window: 3.5 });
      set('county', /^COUNTY\s*:?$/i, { window: 3.5 });
      if (!contract.county) {   // "LOCATION DETAILS" table: first row under COUNTY NAME
        const h = phs.find(p => /^COUNTY NAME\b/i.test(p.str));
        if (h) { const v = phs.filter(p => p.y > h.y + 4 && p.y < h.y + 40 && Math.abs(p.x0 - h.x0) < 15).sort((a, b) => a.y - b.y)[0]; if (v) contract.county = v.str.replace(/\s+(US|IR|SR)\d.*$/, '').trim(); }
      }
      if (contract.contractNo && contract.projectId) break;
    }
    contract.contractNo = (contract.contractNo.match(/[A-Z]?\d{3,}[A-Z]?/i) || [''])[0];
    if (!contract.contractNo) {
      const m = fileName.replace(/^[0-9a-f]{8}-/i, '').match(/(?:^|\D)(\d{4,5})(?:\D|$)/);
      if (m) { contract.contractNo = m[1]; contract.warnings.push(`Contract number taken from the file name (${m[1]}) — please check it.`); }
      else contract.warnings.push('Contract number not found — add it after import.');
    }
    contract.projectId = (contract.projectId.match(/^\S+/) || [''])[0];
    contract.county = contract.county.replace(/^[^A-Za-z0-9]+/, '');
    contract.contractor = contract.contractor.replace(/\s*BID VERSION.*$/i, '').replace(/\b([A-Z])([a-z])([A-Z])\b/g, '$1&$3').trim();
    contract.designer = contract.designer.replace(/\s*PHONE.*$/i, '').trim();

    // ── Breakouts, items and totals, in reading order ──
    let bk = null, cols = null, lastItemLine = null;
    const startBreakout = (no, phs, nearY) => {
      if (bk && bk.no === no) return;            // same breakout continued on a new page
      bk = { no, description: '', constructionType: '', fromStation: '', toStation: '', note: '', items: [], subTotal: null, subTotalAt: null, contingency: null, total: null, done: false };
      contract.breakouts.push(bk);
      // three or more description lines spread above and below the label: reach out as far as the next label allows
      const dl = findLabel(phs, /^BREAKOUT\s*DESCRIPTION\s*:?$/i, nearY);
      const next = dl ? Math.min(...phs.filter(p => p !== dl && isLabel(p.str) && Math.abs(p.x0 - dl.x0) < 8).map(p => Math.abs(p.y - dl.y)), 40) : 0;
      bk.description = (dl ? labelValue(phs, dl, { window: Math.max(6, Math.min(14, next * 0.55)) }) : '')
        .replace(/^(\d)(\d{4})(\s|$)/, '$1-$2$3').replace(/^(\d)\d(\d{4})(\s|$)/, '$1-$2$3');   // OCR lost the dash in "1-1088"
      bk.constructionType = val(phs, /^(WORK\s*TYPE|CONSTRUCTION\s*TYPE\s*CODE)\s*:?$/i, { nearY });
      bk.fromStation = fixStation(val(phs, /^(BEGIN\s*STATIONING|FROM\s*STATION)\s*:?$/i, { window: 3.5, nearY }));
      bk.toStation = fixStation(val(phs, /^(END\s*STATIONING|TO\s*STATION)\s*:?$/i, { window: 3.5, nearY }));
    };
    for (const line of lines) {
      const phs = phrasesOf(line.page);
      const bkLabel = line.phrases.find(p => /^BREAKOUT\s*N[O0]\.?\s*:?$/i.test(p.str));
      if (bkLabel) {
        let no = labelValue(phs, bkLabel, { window: 3.5 }).split(' ')[0].toUpperCase();
        no = /^\d+$/.test(no) ? no.padStart(2, '0') : no.replace(/^([A-Z])O$/, '$10');
        if (/^(\d{1,3}|[A-Z]\d)$/.test(no)) { startBreakout(no, phs, bkLabel.y); continue; }
      }
      if (/^PAY\s*ITEM|QUANTITY.*DESCRIPTION/i.test(line.text)) { cols = tableColumns(line) || cols; continue; }
      const money = line.items.map(i => i.str.replace(/^\$/, '')).filter(isNumTok).pop();
      if (/TOTAL\s*CONSTRUCTION\s*ITEM\s*COSTS/i.test(line.text)) { if (money) contract.constructionTotal = moneyCandidates(money)[0]; continue; }
      if (/CONTRACT\s*SUB\s*TOTAL/i.test(line.text)) { if (money) contract.contractSubTotal = moneyCandidates(money)[0]; continue; }
      if (bk && !bk.done && /^CONTINGENCY\b/i.test(line.text) && !/^\d{7}/.test(line.text)) { if (money) bk.contingency = moneyCandidates(money)[0]; continue; }
      if (bk && !bk.done && /^TOTAL\s*COST\s*:/i.test(line.text)) { if (money) bk.total = moneyCandidates(money)[0]; bk.done = true; continue; }
      if (bk && !bk.done && /SUB\s*TOTAL/i.test(line.text)) { if (money && bk.subTotal == null) { bk.subTotal = moneyCandidates(money)[0]; bk.subTotalAt = bk.items.length; } continue; }
      if (bk && !bk.done && /BREAKOUT\s*TOTAL/i.test(line.text) && !/BREAKOUT\s*NO/i.test(line.text)) { if (money) bk.total = moneyCandidates(money)[0]; bk.done = true; continue; }
      if (!bk || bk.done || !cols) continue;
      const first = OCR_DIGIT(line.items[0].str.trim());
      if (/^\d{7}$/.test(first) && line.items[0].x1 < cols.qtyRight - 20) {
        const bi = parseBidItemRow(line, cols, first); bi.src = lineBox(line);
        bk.items.push(bi); lastItemLine = line; continue;
      }
      // Wrapped description: text only in the description column just below an item
      const prev = bk.items[bk.items.length - 1];
      if (prev && lastItemLine && lastItemLine.page === line.page && line.y - lastItemLine.y < 14 && line.items.every(i => i.x0 >= cols.unitLeft + 30 && (!cols.priceRight || i.x1 < cols.priceRight - 75))) {
        prev.description = fixDescription(prev.description + ' ' + line.items.map(i => i.str).join(' ')); lastItemLine = line;
        const b2 = lineBox(line); if (prev.src && b2) prev.src = { ...prev.src, x0: Math.min(prev.src.x0, b2.x0), x1: Math.max(prev.src.x1, b2.x1), y1: Math.max(prev.src.y1, b2.y1) };
      }
    }

    // ── County of each breakout: the summary table ("7 I000 ROADWAY Mineral County 1,000.00 ...") ──
    const CO = /\b(?:(?:Churchill|Clark|Douglas|Elko|Esmeralda|Eureka|Humboldt|Lander|Lincoln|Lyon|Mineral|Nye|Pershing|Storey|Washoe|White Pine) County|Carson City)\b/gi;
    for (const line of lines) {
      const m = line.text.match(/^(\d{1,3}|[A-Z]\d)\s+[A-Z][A-Z0-9]{3}\s/), co = m && /\d[.,]\d{2}\b/.test(line.text) && line.text.match(CO); if (!co) continue;
      const no = /^\d+$/.test(m[1]) ? m[1].padStart(2, '0') : m[1], b = contract.breakouts.find(x => x.no === no);
      if (b && !b.county) b.county = [...new Set(co)].join(', ');
    }

    // ── Checks ──
    const sum = arr => Math.round(arr.reduce((s, i) => s + (i.itemCost || 0), 0) * 100) / 100;
    for (const b of contract.breakouts) {
      b.itemSum = sum(b.items);
      if (b.total != null) b.totalOk = Math.abs(b.itemSum + (b.contingency || 0) - b.total) < 0.05;
      if (b.subTotal != null) b.subTotalOk = Math.abs(sum(b.items.slice(0, b.subTotalAt)) - b.subTotal) < 0.05;
    }
    const constr = contract.breakouts.filter(b => /^\d+$/.test(b.no));
    if (contract.contractSubTotal != null) contract.contractSubTotalOk = Math.abs(contract.breakouts.reduce((s, b) => s + (b.subTotal ?? 0), 0) - contract.contractSubTotal) < 0.05;
    // older AEBs print this total in whole dollars (each breakout rounded), so allow $1 per breakout there
    if (contract.constructionTotal != null) contract.constructionTotalOk = Math.abs(constr.reduce((s, b) => s + (b.total ?? b.itemSum), 0) - contract.constructionTotal) < (Number.isInteger(contract.constructionTotal) ? Math.max(1, constr.length) : 0.05);
    return contract;
  }

  function importedBreakouts(p) {
    return p.breakouts.map(b => ({ no: b.no, description: b.description, constructionType: b.constructionType,
      fromStation: b.fromStation, toStation: b.toStation, ...(b.county ? { county: b.county } : {}), note: '', total: b.total, ...(b.contingency ? { contingency: b.contingency } : {}),
      items: b.items.map(i => ({ id: i.id, bidItem: i.bidItem, unitMeas: i.unitMeas, description: i.description, quantity: i.quantity,
        unitPrice: i.unitPrice, itemCost: i.itemCost, note: '', ...((i.check === 'mismatch' || i.check === 'incomplete') ? { importFlag: i.importFlag } : {}) })) }));
  }

  // ── One call for both pages ──
  async function read(pdf, { fileName = '', onStatus = () => {}, cancel } = {}) {
    onStatus(`Reading ${pdf.numPages} pages\u2026`);
    const { items, pages } = await extractAllTextItems(pdf);
    let all = items, usedOCR = false;
    if (isTextGarbled(items)) {
      // No usable text layer (text drawn as shapes, or a non-standard font encoding): read the pages with OCR
      all = await extractTextViaOCR(pdf, onStatus, null, cancel);
      usedOCR = true;
    } else {
      // Mostly text, but OCR any page that has no text at all (e.g. a scanned page added in)
      const empty = pages.filter(p => !items.some(i => i.page === p.page)).map(p => p.page);
      if (empty.length) all = items.concat(await extractTextViaOCR(pdf, onStatus, empty, cancel));
    }
    return parseAgreementEstimate(all, { fileName, usedOCR });
  }
  async function isAeb(pdf) {
    let txt = '', big = 0;
    for (let p = 1; p <= Math.min(4, pdf.numPages); p++) {
      const page = await pdf.getPage(p), vp = page.getViewport({ scale: 1 });
      big = Math.max(big, vp.width, vp.height);
      txt += ' ' + (await page.getTextContent()).items.map(i => i.str).join(' ');
    }
    const t = txt.replace(/\s+/g, ' ').toUpperCase();
    if (/BREAKOUT ?N[O0]/.test(t) && /PAY ?ITEM|BREAKOUT ?DESCRIPTION|BID ?VERSION/.test(t)) return 'yes';
    // plan sheets are 11 x 17 or larger; a PDF of letter or legal pages with no readable text is most likely an AEB
    const good = (t.match(/[A-Z0-9 .,]/g) || []).length;
    return big <= 1010 && (t.trim().length < 50 || good / t.length < 0.7) ? 'maybe' : '';
  }
  const money = fmtMoney, s = n => n !== 1 ? 's' : '';
  function checks(parsed) {
    const all = parsed.breakouts.flatMap(b => b.items), out = [], line = (ok, txt) => out.push({ ok, txt });
    const bad = all.filter(needsCheck), fixed = all.filter(i => i.check === 'fixed');
    const totals = parsed.breakouts.filter(b => b.total != null), totalsBad = totals.filter(b => !b.totalOk);
    if (parsed.usedOCR) line(null, 'This PDF has no readable text, so it was read with OCR. Check the flagged items.');
    parsed.warnings.forEach(w => line(null, w));
    line(bad.length === 0, bad.length ? `${bad.length} item${bad.length === 1 ? ' needs' : 's need'} checking (math doesn't add up or a value is missing)` : `All ${all.length} items: quantity \u00d7 unit price = amount`);
    if (fixed.length) line(null, `${fixed.length} item${s(fixed.length)} had a misread number or unit corrected (marked in orange) \u2014 worth a quick look`);
    if (totals.length) line(totalsBad.length === 0, totalsBad.length ? `${totalsBad.length} of ${totals.length} breakout totals don't match the items read` : `All ${totals.length} breakout totals match the items read`);
    else line(null, 'No breakout totals found to check against');
    if (parsed.contractSubTotal != null) line(!!parsed.contractSubTotalOk, `Contract subtotal ${money(parsed.contractSubTotal)} ${parsed.contractSubTotalOk ? 'matches' : "doesn't match"} the breakout subtotals`);
    if (parsed.constructionTotal != null) line(!!parsed.constructionTotalOk, `Total construction item costs ${money(parsed.constructionTotal)} ${parsed.constructionTotalOk ? 'matches' : "doesn't match"} the breakouts`);
    return out;
  }
  const needsCheck = i => i.check === 'mismatch' || i.check === 'incomplete';
  function recheck(b, it) {
    const full = it.quantity != null && it.unitPrice != null && it.itemCost != null;
    const ok = full && lineMathOk(it.quantity, it.unitPrice, it.itemCost) && it.description && it.unitMeas;
    it.check = ok ? 'ok' : full ? 'mismatch' : 'incomplete';
    it.importFlag = ok ? '' : 'Still doesn\u2019t add up \u2014 check against the PDF';
    b.itemSum = Math.round(b.items.reduce((t, i) => t + (i.itemCost || 0), 0) * 100) / 100;
    if (b.total != null) b.totalOk = Math.abs(b.itemSum + (b.contingency || 0) - b.total) < 0.05;
    return !!ok;
  }
  function toContract(p, existing) {
    const fresh = importedBreakouts(p);
    if (!existing) return { summary: '', contract: { id: uid(), created: Date.now(), contractNo: p.contractNo, projectNo: p.projectNo, projectId: p.projectId, county: p.county,
      location: p.location, contractor: p.contractor, designer: p.designer, note: '', breakouts: fresh } };
    const c = existing, oldB = c.breakouts || [];
    let kept = 0, carried = 0, changed = 0, removed = 0;
    for (const nb of fresh) {
      const ob = oldB.find(b => b.no === nb.no); if (!ob) continue;
      if (ob.note) { nb.note = ob.note; carried++; }
      const used = new Set();
      for (const ni of nb.items) {
        const oi = (ob.items || []).find(i => i.bidItem === ni.bidItem && !used.has(i));
        if (!oi) continue; used.add(oi); ni.id = oi.id;
        if (oi.note) { ni.note = oi.note; carried++; }
        if (oi.quantity !== ni.quantity || oi.unitPrice !== ni.unitPrice) changed++;
      }
      // items added by hand (no match in the PDF) stay; imported ones that are gone are dropped
      for (const oi of ob.items || []) if (!used.has(oi)) { if (oi.manual || oi.note) { nb.items.push(oi); kept++; } else removed++; }
    }
    Object.assign(c, { projectNo: p.projectNo || c.projectNo, projectId: p.projectId || c.projectId, county: p.county || c.county,
      location: p.location || c.location, contractor: p.contractor || c.contractor, designer: p.designer || c.designer,
      breakouts: fresh, updated: Date.now() });
    return { contract: c, summary: ` \u00b7 ${changed} changed, ${removed} removed${carried ? `, ${carried} note${s(carried)} kept` : ''}${kept ? `, ${kept} not in the PDF kept` : ''}` };
  }
  window.FTAeb = { isAeb, read, checks, needsCheck, recheck, toContract, lineBox, groupLines, parseAgreementEstimate, importedBreakouts };
})();
