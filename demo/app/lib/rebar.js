// FTRebar: read the BILL OF MATERIALS sheets of bridge / structure plans (the rebar lists) from the PDF's text layer.
//
// A sheet has a table per part of the structure ("PIER 1N FOOTING", "ABUTMENT 1N & 2N FOOTING (each)"), several side
// by side: BAR MARK, SIZE, LENGTH, NO. BARS, WEIGHT, then the part's steel and concrete totals. A long one goes on in the next
// column or on the next sheet as "(Continued)". The last sheet can have a "Totals" table for the whole structure.
//   one bar:  A 5046 E   5   4' - 6"   10   46.94 lb.          a set:  2 Set  W 7100 E to W 7060 E  5 Bars/Set  163.52 lb.
// The mark itself says the size and length: 5046 = #5, 4'-6" (two digits for #10 and up: 10100 = #10, 10'-0"). A letter in
// front: a bent bar. E behind it: epoxy coated, D: doweled. A set goes evenly from the first length to the last.
//
// FTRebar.isCandidate(words)           quick check on FTPlans.pageTextItems words: a bar table on the page?
// FTRebar.readPage(pdfjs, page, p)     one page -> { rebar: true, page, sheet, struct, label, tables, totals } or null
// FTRebar.combine(pages)               pages -> structures [{ struct, label, sheets, pages: [{ page, sheet }], parts, totals, ok, warnings, notes }], checked
//   part: { name, each, sheet, page, bars, tot: [{ name, unit, qty }] }   each: how many of it there are ("(each)" of 1N & 2N = 2)
//   bar:  { pre, mark, suf, size, ft, in, n, wt }; a set also has { sets, per, to: { pre, mark, suf, ft, in } }, n = all its bars
// FTRebar.merge(old, now)              the structures just read replace the same ones, the others stay
// FTRebar.locations(part)              ['Abutment 1N', 'Abutment 2N'] or ['Deck, rails and other']
// FTRebar.file({ structs, q, fmt })    { n, data, type }: Excel or CSV
(function (root) {
  'use strict';
  const LB_FT = { 3: 0.376, 4: 0.668, 5: 1.043, 6: 1.502, 7: 2.044, 8: 2.67, 9: 3.4, 10: 4.303, 11: 5.313, 14: 7.65, 18: 13.6 };
  const STEEL = 'Reinforcing Steel', EPOXY = 'Reinforcing Steel (Epoxy Coated)', DOWEL = 'Reinforcing Steel (Doweled)', BOTH = 'Reinforcing Steel (Epoxy Coated)(Doweled)';
  const OTHER = 'Deck, rails and other';
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const num = s => parseFloat(String(s).replace(/,/g, ''));
  const straight = s => String(s).replace(/[\u2018\u2019\u2032\u00b4`]/g, "'").replace(/[\u201c\u201d\u2033]/g, '"').replace(/''/g, '"').replace(/[\u2013\u2014\u2212]/g, '-');

  function isCandidate(words) {
    const t = words.map(w => w.str).join(' ').replace(/\s+/g, ' ').toUpperCase();
    return /\bBAR MARK\b/.test(t) && /\bWEIGHT\b/.test(t) && /\bLENGTH\b/.test(t);
  }

  // '5046' -> { size: 5, ft: 4, in: 6 }, or null when it doesn't follow the rule
  function decode(mark) {
    const m = String(mark), two = /^1[0148]/.test(m), size = +m.slice(0, two ? 2 : 1), rest = m.slice(two ? 2 : 1);
    if (!LB_FT[size] || !/^\d{3,4}$/.test(rest) || +rest.slice(2) > 11) return null;
    return { size, ft: +rest.slice(0, 2), in: +rest.slice(2) };
  }
  const feet = b => b.ft + b.in / 12;
  // the weight the bars should have, or null
  function weightOf(b) {
    const u = LB_FT[b.size]; if (!u) return null;
    return u * b.n * (b.to ? (feet(b) + feet(b.to)) / 2 : feet(b));
  }

  const MK = '([A-Z]{1,3})?\\s*(\\d{4,6})\\s*([A-Z]{1,3})?';
  const WT = '([\\d,]*\\.?\\d+)\\s*(?:LBS?\\.?|POUNDS?)?$';
  const BAR_RX = new RegExp('^' + MK + '\\s+(\\d{1,2})\\s+(\\d+)\\s*\'\\s*-?\\s*(\\d+(?:\\s+\\d/\\d+|\\.\\d+)?)\\s*"\\s*([\\d,]+)\\s+' + WT);
  const SET_RX = new RegExp('^(\\d+)\\s*SETS?\\s+' + MK + '\\s+TO\\s+' + MK + '\\s+(\\d+)\\s*BARS?\\s*/\\s*SET\\s+' + WT);
  const TOT_RX = /^(.*[A-Z)])\s+([\d,]*\.?\d+)\s*(LBS?|POUNDS?|C\.?\s?Y|CU\.?\s?YD)\.?$/i;
  const inch = s => { const m = String(s).match(/^(\d+)\s+(\d)\/(\d+)$/); return m ? +m[1] + m[2] / m[3] : +s; };

  function readBar(text) {
    const t = straight(text).toUpperCase();
    let m = t.match(BAR_RX);
    if (m) return { pre: m[1] || '', mark: m[2], suf: m[3] || '', size: +m[4], ft: +m[5], in: inch(m[6]), n: num(m[7]), wt: num(m[8]) };
    m = t.match(SET_RX); if (!m) return null;
    const a = decode(m[3]) || {}, z = decode(m[6]) || {};
    return { pre: m[2] || '', mark: m[3], suf: m[4] || '', size: a.size || 0, ft: a.ft || 0, in: a.in || 0, sets: +m[1], per: +m[8], n: +m[1] * +m[8], wt: num(m[9]),
      to: { pre: m[5] || '', mark: m[6], suf: m[7] || '', size: z.size || 0, ft: z.ft || 0, in: z.in || 0 } };
  }

  // The bar tables of a page (words from FTStruct.pageItems)
  function readTables(px) {
    const ls = FTStruct.lines(px.words), heads = [], tables = [];
    for (const l of ls) l.ws.forEach((w, i) => {
      if (!/^BAR$/i.test(w.s) || !l.ws[i + 1] || !/^MARKS?$/i.test(l.ws[i + 1].s)) return;
      const e = l.ws.findIndex((x, j) => j > i && /^WEIGHT$/i.test(x.s)), n = l.ws.findIndex((x, j) => j > i + 1 && /^BAR$/i.test(x.s));
      if (e < 0 || (n >= 0 && n < e)) return;
      heads.push({ y: l.y, h: l.h, x0: w.x0 - l.h * 4, x1: l.ws[e].x1 + l.h * 7 });
    });
    for (const hd of heads) {
      const col = px.words.filter(w => w.xc > hd.x0 && w.xc < hd.x1);
      const next = heads.filter(o => o.y > hd.y + hd.h && o.x0 < hd.x1 && o.x1 > hd.x0).sort((a, b) => a.y - b.y)[0];
      const above = FTStruct.lines(col.filter(w => w.y < hd.y - hd.h * 0.6 && w.y > hd.y - hd.h * 4)).pop();
      const cap = clean(above ? above.text : ''), t = { name: clean(cap.replace(/\((EACH|CONT(INUED|'?D|\.)?)\)/gi, '')).toUpperCase(), each: /\(EACH\)/i.test(cap), cont: /\(CONT/i.test(cap), bars: [], tot: [], bad: [] };
      // a line of its own above the next table's header is that table's name
      const body = FTStruct.lines(col.filter(w => w.y > hd.y + hd.h * 0.5 && (!next || w.y < next.y - next.h * 0.6)));
      let last = hd.y;
      for (const l of body) {
        if (l.y - last > hd.h * 9) break;
        const s = clean(l.text), b = readBar(s);
        if (b && !t.tot.length) { t.bars.push(b); last = l.y; continue; }
        const m = s.match(TOT_RX);
        if (m && /STEEL|CONCRETE|GROUT/i.test(m[1])) { t.tot.push({ name: clean(m[1]), qty: num(m[2]), unit: /^[LP]/i.test(m[3]) ? 'LB' : 'CUYD' }); last = l.y; continue; }
        if (t.tot.length) break;
        if (/\d/.test(s) && /\bLBS?\b|\bSET\b|\d\s*['\u2019]\s*-/i.test(s)) { t.bad.push(s); last = l.y; }
      }
      if (t.bars.length || t.bad.length) tables.push({ ...t, y: hd.y, x0: hd.x0 });
    }
    // reading order: down each column, then the next one
    const cols = []; for (const t of tables.slice().sort((a, b) => a.x0 - b.x0)) { const c = cols.find(c => Math.abs(c.x0 - t.x0) < px.w * 0.08); c ? c.ts.push(t) : cols.push({ x0: t.x0, ts: [t] }); }
    return cols.flatMap(c => c.ts.sort((a, b) => a.y - b.y)).map(({ y, x0, ...t }) => t);
  }
  // "Totals  Quantity  Unit": steel and concrete of the whole structure
  function readTotals(px) {
    const out = [];
    for (const l of FTStruct.lines(px.words)) {
      const i = l.ws.findIndex((w, j) => /^TOTALS?$/i.test(w.s) && l.ws[j + 1] && /^QUANTITY$/i.test(l.ws[j + 1].s)); if (i < 0) continue;
      const u = l.ws.slice(i).find(w => /^UNITS?$/i.test(w.s)) || l.ws[i + 1], x0 = l.ws[i].x0 - l.h * 2, x1 = u.x1 + l.h * 4;
      let last = l.y;
      for (const r of FTStruct.lines(px.words.filter(w => w.y > l.y + l.h * 0.5 && w.x0 > x0 && w.x1 < x1))) {
        const m = clean(r.text).match(TOT_RX); if (!m || r.y - last > l.h * 5) break;
        out.push({ name: clean(m[1]), qty: num(m[2]), unit: /^[LP]/i.test(m[3]) ? 'LB' : 'CUYD' }); last = r.y;
      }
    }
    return out;
  }
  function readItems(px, p) {
    const tables = readTables(px); if (!tables.length) return null;
    const tb = FTStruct.titleBlockOf(px);
    const rev = clean(FTStruct.lines(px.words).map(l => l.text).join(' ')).match(/SEE REVISED SHEETS?(?:\s+(?:DATED\s+)?(\d{1,2}\/\d{1,2}\/\d{2,4}))?/i);
    return { rebar: true, page: p, sheet: tb.sheet, struct: tb.no, label: tb.label || tb.no, title: tb.title, tables, totals: readTotals(px), revised: rev ? rev[1] || 'yes' : '' };
  }
  async function readPage(pdfjs, page, p) { return readItems(await FTStruct.pageItems(pdfjs, page), p); }

  // Where a part is: "ABUTMENT 1N & 2N FOOTING" is at Abutment 1N and Abutment 2N
  function locations(part) {
    const m = String(part.name || part).toUpperCase().match(/^(ABUTMENT|PIER|BENT)S?\s+(NO\.?\s*)?(\d+[A-Z]?(?:\s*(?:&|,|AND)\s*\d+[A-Z]?)*)(?=\s|$)/);
    if (!m) return [OTHER];
    const w = m[1][0] + m[1].slice(1).toLowerCase();
    return m[3].split(/\s*(?:&|,|\bAND\b)\s*/).filter(Boolean).map(x => w + ' ' + x);
  }
  // the steel total a bar counts in, by its suffix
  const steelOf = b => /E/.test(b.suf) ? (/D/.test(b.suf) ? BOTH : EPOXY) : /D/.test(b.suf) ? DOWEL : STEEL;
  const sameName = (a, b) => a.toUpperCase().replace(/[^A-Z]/g, '') === b.toUpperCase().replace(/[^A-Z]/g, '');
  const markText = b => [b.pre, b.mark, b.suf].filter(Boolean).join(' ') + (b.to ? ' to ' + [b.to.pre, b.to.mark, b.to.suf].filter(Boolean).join(' ') : '');

  function combine(pages) {
    const by = new Map();
    // the same sheet twice in the PDF (a revised sheet): the later one counts
    const use = pages.filter((pg, i) => !pg.sheet || !pages.slice(i + 1).some(o => o.sheet === pg.sheet && o.label === pg.label));
    for (const pg of use) {
      const k = pg.label || '';
      if (!by.has(k)) by.set(k, { struct: pg.struct, label: pg.label || 'Structure', sheets: [], pages: [], parts: [], totals: [], ok: 0, warnings: [], notes: [] });
      const S = by.get(k); S.pages.push({ page: pg.page, sheet: pg.sheet }); if (pg.sheet) S.sheets.push(pg.sheet);
      const old = pages.filter(o => o !== pg && !use.includes(o) && o.sheet === pg.sheet && o.label === pg.label);
      if (old.length) S.notes.push(`Sheet ${pg.sheet} is in the PDF more than once: page ${pg.page} is used.`);
      if (pg.revised) S.notes.push(`Sheet ${pg.sheet} is marked \u201cSee Revised Sheets${pg.revised === 'yes' ? '' : ' ' + pg.revised}\u201d. Check the revised sheets for changes to these bars.`);
      for (const t of pg.tables) {
        const prev = t.cont ? S.parts.slice().reverse().find(x => x.name === t.name) : null;
        if (t.cont && !prev) S.warnings.push(`${t.name} (sheet ${pg.sheet}) goes on from a table that was not read.`);
        if (prev) { prev.bars.push(...t.bars); prev.bad.push(...t.bad); prev.tot.push(...t.tot); continue; }
        S.parts.push({ name: t.name || 'PART ' + (S.parts.length + 1), each: t.each ? Math.max(1, locations(t).length) : 1, sheet: pg.sheet, page: pg.page, bars: t.bars, tot: t.tot, bad: t.bad });
      }
      if (pg.totals.length) S.totals = pg.totals;
    }
    const out = [...by.values()];
    out.forEach(check);
    return out;
  }
  // Every number has a second place to compare with: the mark, the weight, the part's totals, the structure's totals
  function check(S) {
    const bars = S.parts.flatMap(p => p.bars), warn = t => S.warnings.push(t);
    const fits = b => { const d = decode(b.mark); return !!d && d.size === b.size && d.ft === b.ft && d.in === Math.floor(b.in); };
    const rule = bars.filter(fits).length >= bars.length * 0.8;            // another office may number its bars differently
    for (const p of S.parts) {
      for (const t of p.bad) warn(`${p.name}: a line could not be read: "${t}"`);
      delete p.bad;
      for (const b of p.bars) {
        const w = weightOf(b), tag = `${p.name}: ${markText(b)}`;
        if (rule && !fits(b)) { b.flag = 'mark'; warn(`${tag} is listed as #${b.size}, ${lengthText(b)}, which is not what the mark says`); }
        else if (w != null && w && Math.abs(w - b.wt) > Math.max(0.06, w * 0.006)) { b.flag = 'weight'; warn(`${tag} shows ${b.wt} lb, ${b.n} bars of that length weigh ${w.toFixed(2)} lb`); }
        else S.ok++;
      }
      for (const n of [STEEL, EPOXY, DOWEL, BOTH]) {
        const mine = p.bars.filter(b => steelOf(b) === n), t = p.tot.find(x => sameName(x.name, n)); if (!mine.length && !t) continue;
        const sum = mine.reduce((s, b) => s + b.wt, 0);
        if (!t) warn(`${p.name}: no ${n} total was read (the bars add up to ${Math.round(sum).toLocaleString('en-US')} lb)`);
        else if (Math.abs(sum - t.qty) > 1.01) warn(`${p.name}: ${n} shows ${t.qty.toLocaleString('en-US')} lb, the bars add up to ${sum.toLocaleString('en-US', { maximumFractionDigits: 1 })}`);
        else S.ok++;
      }
    }
    for (const t of S.totals) {
      const sum = S.parts.reduce((s, p) => s + p.each * p.tot.filter(x => sameName(x.name, t.name)).reduce((a, x) => a + x.qty, 0), 0);
      if (Math.abs(sum - t.qty) > (t.unit === 'LB' ? S.parts.length + 1 : 0.05)) warn(`${t.name} of the whole structure shows ${t.qty.toLocaleString('en-US')}, the parts read add up to ${(+sum.toFixed(2)).toLocaleString('en-US')}`);
      else S.ok++;
    }
  }

  const inText = v => { const f = Math.floor(v), r = v - f; return r ? `${f} ${Math.round(r * 8) % 2 ? Math.round(r * 8) + '/8' : Math.round(r * 8) % 4 ? Math.round(r * 4) + '/4' : '1/2'}` : String(f); };
  const oneLength = b => `${b.ft}'-${inText(b.in)}"`;
  const lengthText = b => oneLength(b) + (b.to ? ` to ${oneLength(b.to)}` : '');
  const kindText = b => [/^[A-Z]/.test(b.pre) ? 'Bent' : '', /E/.test(b.suf) ? 'Epoxy' : '', /D/.test(b.suf) ? 'Dowel' : ''].filter(Boolean).join(', ');
  const key = s => String(s.label || s.struct).replace(/^[A-Z]+-/, '');
  function merge(old, now) { return [...(old || []).filter(s => !now.some(n => key(n) === key(s))), ...now]; }

  // Search: every word must be in the part's name, or in the bar (mark, #size, length, bent / epoxy / dowel)
  function barHits(p, words, S) {
    const name = `${p.name} ${locations(p).join(' ')} ${S ? S.label + ' ' + S.label.replace(/ /g, '') + ' ' + S.label.replace(/[ -]/g, '') : ''} ${p.sheet}`.toUpperCase();
    const rest = words.filter(w => !name.includes(w)); if (!rest.length) return p.bars;
    return p.bars.filter(b => { const h = `${markText(b)} ${markText(b).replace(/ /g, '')} #${b.size} ${lengthText(b)} ${kindText(b)}`.toUpperCase(); return rest.every(w => /^#\d+$/.test(w) ? '#' + b.size === w : h.includes(w)); });
  }
  const wordsOf = q => String(q || '').trim().toUpperCase().split(/\s+/).filter(Boolean);

  const HEAD = ['Structure', 'Part', 'How Many', 'Sheet', 'Bar Mark', 'To Mark', 'Size', 'Length', 'To Length', 'Sets', 'Bars per Set', 'No. of Bars', 'Weight (lb)', 'Kind'];
  function file({ structs, q, fmt }) {
    const words = wordsOf(q), one = b => [b.pre, b.mark, b.suf].filter(Boolean).join(' '), rows = [], tot = [];
    for (const S of structs || []) for (const p of S.parts) {
      const hits = barHits(p, words, S);
      for (const b of hits) rows.push([S.label, p.name, p.each, p.sheet, one(b), b.to ? one(b.to) : '', '#' + b.size, oneLength(b), b.to ? oneLength(b.to) : '', b.sets || '', b.per || '', b.n, b.wt, kindText(b)]);
      if (hits.length) for (const t of p.tot) tot.push([S.label, p.name, p.sheet, t.name, t.unit, t.qty, p.each, +(t.qty * p.each).toFixed(2)]);
    }
    if (!rows.length) return { n: 0 };
    if (fmt === 'xlsx') return { n: rows.length, type: FTXlsx.MIME, data: FTXlsx.build([
      { name: 'Rebar', rows: [HEAD, ...rows], widths: [12, 42, 8, 8, 12, 12, 7, 10, 10, 7, 8, 9, 12, 16] },
      { name: 'Totals by part', rows: [['Structure', 'Part', 'Sheet', 'Material', 'Unit', 'Quantity Each', 'How Many', 'Quantity'], ...tot], widths: [12, 42, 8, 48, 8, 12, 8, 12] }]) };
    const cell = v => { const s = String(v == null ? '' : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return { n: rows.length, type: 'text/csv', data: '\uFEFF' + [HEAD, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n' };
  }

  root.FTRebar = { isCandidate, readPage, readItems, combine, merge, decode, weightOf, locations, lengthText, oneLength, kindText, markText, barHits, wordsOf, steelOf, file, OTHER };
})(window);
