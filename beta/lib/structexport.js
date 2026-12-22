/* Field Tools - structure lists and 3-sheets as tables (window.FTStructX): search text, bid item totals and the Excel / CSV files.
   Used by structures.html (on screen) and export.html (files).
   FTStructX.useAeb(contracts)   AEB quantities for the same bid items (they fill in descriptions and the comparison); returns the map
   FTStructX.file({ lists, sums, view: 'list' | 'item', q, fmt: 'xlsx' | 'csv' })   { n, data, type }: only the rows that match q */
(function () {
'use strict';
let aeb = new Map();
function useAeb(contracts) {
  aeb = new Map();
  // an item can sit in several breakouts: add them up
  for (const c of contracts || []) for (const b of c.breakouts || []) for (const i of b.items || []) {
    const k = FTStruct.bidKey(i.bidItem); if (!k) continue;
    const o = aeb.get(k) || { qty: 0, desc: i.description, unit: i.unitMeas, breakouts: [] };
    o.qty += +i.quantity || 0; if (!o.breakouts.includes(b.no)) o.breakouts.push(b.no);
    aeb.set(k, o);
  }
  return aeb;
}
const plural = (n, w, ws) => `${n} ${n === 1 ? w : (ws || w + 's')}`;
const titleCase = s => String(s || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
// group headings: \u201CLIGHTING\u201D \u2192 Lighting, but short ones like ITS stay as they are
const groupName = s => String(s || '').length <= 4 ? String(s || '') : titleCase(s);
const num = v => v === 'LS' ? 1 : +v || 0;
const listKey = L => L.kind === 'other' ? 'other:' + (L.title || L.label) : L.kind;
const shortLabel = L => String(L.label || '').replace(/\s*Structure List$/i, '') || L.label;
// One search string per note: note, sheet, description, station, item numbers and descriptions
function hay(L, r) {
  const its = Object.keys(r.q).map(k => { const it = L.items.find(i => i.key === k) || {}; return `${it.no || ''} ${k} ${it.desc || ''} ${(aeb.get(k) || {}).desc || ''}`; });
  if (r.struct) return `sheet ${r.sheet} ${Object.values(r.src || {}).join(' ')} structure ${r.struct} ${r.struct.replace('-', '')} ${r.desc} ${its.join(' ')}`.toUpperCase();
  return `sheet ${r.sheet} note ${r.note} ${r.sheet}${r.note} ${FTStruct.tag(r)} ${r.desc} ${r.sta} ${r.county} ${its.join(' ')}`.toUpperCase();
}
function matches(L, r, q) { if (!q) return true; const h = hay(L, r); return q.split(/\s+/).every(w => h.includes(w)); }
const itemDesc = (k, it) => (it && it.desc) || (aeb.get(k) || {}).desc || '';
const isBridge = L => L.rows.length > 0 && L.rows.every(r => r.struct);
const offOf = r => FTStruct.offText(FTStruct.locate(r));
const EMB = 'EMBANKMENT';
const smVal = (r, k) => k === EMB ? r.emb : r.q[k];
const smCols = L => { const c = L.items.map(i => ({ key: i.key, unit: i.unit })), i = c.findIndex(x => x.key === FTSums.NAMES.BORROW); if (L.rows.some(r => r.emb)) c.splice(i < 0 ? c.length : i, 0, { key: EMB, unit: 'CUYD' }); return c; };
const smSum = (rows, k) => { const v = rows.map(r => smVal(r, k)).filter(x => x != null); return v.length ? +v.reduce((s, x) => s + x, 0).toFixed(2) : null; };
const smDim = (r, k) => { const d = r.dim || {}, g = t => (d[t] || {})[k]; return [g('w') != null ? String(g('w')).split(' to ').map(fmtQ).join(' to ') + ' ft' : '', g('d') != null ? fmtQ(g('d')) + ' in' : ''].filter(Boolean).join(' \u00d7 '); };
const smHay = (L, r) => [L.label, r.sheet ? 'sheet ' + r.sheet : '', r.county, r.group, r.desc, r.sta, ...Object.keys(r.q)].join(' ').toUpperCase();
const smRows = (L, q) => L.rows.filter(r => !q || q.split(/\s+/).every(w => smHay(L, r).includes(w)));
const smWhere = r => r.sheet ? 'Sheet ' + r.sheet : r.page ? 'PDF page ' + r.page : '';
const smName = s => String(s || '').replace(/[A-Z]{4,}/g, titleCase).replace(/\bOF\b/g, 'of');
// Export: a table per summary, with width, depth and tons per station beside each course
function smTable(L, q) {
  const rows = smRows(L, q), cols = smCols(L), dims = [['w', 'Width (ft)'], ['d', 'Depth (in)'], ['per', 'Tons per Station']];
  const has = k => rows.some(r => r.dim && r.dim[k] != null), len = has('len'), area = has('area'), out = cols.flatMap(c => [...dims.filter(([t]) => rows.some(r => r.dim && r.dim[t] && r.dim[t][c.key] != null)).map(([t, n]) => ({ h: `${c.key} ${n}`, f: r => ((r.dim || {})[t] || {})[c.key] })), { h: `${c.key} (${c.unit})`, f: r => smVal(r, c.key), sum: c.key }]);
  const lead = ['Summary', 'County', 'Sheet', 'PDF Page', 'Heading', 'Description', 'Station', ...(len ? ['Length (stations)'] : []), ...(area ? ['Area (SQYD)'] : [])], cell = v => v == null ? '' : v;
  return { head: [...lead, ...out.map(o => o.h)], rows: rows.map(r => [L.label, r.county ? titleCase(r.county) : '', r.sheet || '', r.page || '', r.group, r.desc !== r.group ? r.desc : '', r.sta, ...(len ? [cell((r.dim || {}).len)] : []), ...(area ? [cell((r.dim || {}).area)] : []), ...out.map(o => cell(o.f(r)))]),
    total: [...lead.map((_, i) => i ? '' : 'TOTAL'), ...out.map(o => o.sum ? cell(smSum(rows, o.sum)) : '')], n: rows.length };
}
function csvCell(v) { const s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
const ITEM_COLS = ['Bid Item', 'Description', 'Unit', 'Structure List Qty', 'Notes', 'Lists', 'AEB Qty', 'AEB Breakouts', 'Difference'];
// One row per bid item (totals of the given lists), with the AEB quantity and the difference
function itemRows(lists, q) {
  const out = [];
  for (const t of FTStruct.itemTotals(lists).sort((a, b) => a.key.localeCompare(b.key))) {
    if (q) {
      const hit = `${t.no} ${t.key} ${itemDesc(t.key, t)}`.toUpperCase().includes(q)
        || lists.some(L => L.rows.some(r => r.q[t.key] !== undefined && matches(L, r, q)));
      if (!hit) continue;
    }
    const a = aeb.get(t.key), qty = t.unit === 'LS' && t.qty === 1 ? 'LS' : +t.qty.toFixed(3);
    out.push([t.no || t.key, itemDesc(t.key, t), t.unit, qty, t.rows, t.lists.join('; '),
      a ? +a.qty.toFixed(3) : '', a ? a.breakouts.join('; ') : '', a ? +(t.qty - a.qty).toFixed(3) : '']);
  }
  return out;
}
// Bridge list: a row per bid item, sorted by structure (in plan order), then item number
const STRUCT_COLS = ['Structure', 'Name', 'Sheet', 'Bid Item', 'Description', 'Unit', 'Quantity'];
function structRows(lists, q) {
  const out = [];
  for (const L of lists) for (const r of L.rows) if (r.struct && matches(L, r, q)) for (const k of Object.keys(r.q).sort()) {
    const it = L.items.find(i => i.key === k) || {};
    out.push([r.struct, r.desc, (r.src && r.src[k]) || r.sheet, it.no || k, itemDesc(k, it), it.unit || '', r.q[k]]);
  }
  return out;
}
// Like the plan sheet: a row per note (sheet, note, description, station), a column per bid item with the
// item number, description and unit as three header rows, the quantity in each cell, and a TOTAL row.
// withList adds a List column first (CSV of several lists); n counts the notes.
function noteTable(lists, q, withList) {
  const items = new Map(), notes = [];
  for (const L of lists) for (const r of L.rows) {
    if (!matches(L, r, q)) continue;
    notes.push({ L, r });
    for (const k of Object.keys(r.q)) items.set(k, null);
  }
  // Item columns in the plan sheet's order (then any item the list doesn't name)
  for (const L of lists) for (const it of L.items) if (items.has(it.key) && !items.get(it.key)) items.set(it.key, it);
  const cols = [...items].map(([k, it]) => it || { key: k }).sort((a, b) => (a.no ? 0 : 1) - (b.no ? 0 : 1));
  const showCounty = notes.some(({ r }) => r.county), showGroup = notes.some(({ r }) => r.group), showOff = notes.some(({ r }) => offOf(r));
  const lead = [...(withList ? ['List'] : []), ...(showCounty ? ['County'] : []), 'Sheet', ...(showGroup ? ['Group'] : []), 'Note', 'Description', 'Station', ...(showOff ? ['Offset'] : [])];
  const blank = lead.map(() => '');
  const head = [
    [...lead, ...cols.map(it => it.no || it.key)],
    [...blank, ...cols.map(it => itemDesc(it.key, it))],
    [...blank.slice(1), 'Unit', ...cols.map(it => it.unit || '')],
  ];
  const tot = cols.map(() => 0), ls = cols.map(() => false), rows = [];
  for (const { L, r } of notes) {
    rows.push([...(withList ? [L.label] : []), ...(showCounty ? [r.county ? titleCase(r.county) : ''] : []), r.sheet,
      ...(showGroup ? [r.group ? groupName(r.group) : ''] : []), r.note, r.desc, r.sta || (r.plan ? r.plan.sta : ''), ...(showOff ? [offOf(r)] : []),
      ...cols.map((it, i) => { const v = r.q[it.key]; if (v === undefined) return ''; tot[i] += num(v); if (v === 'LS') ls[i] = true; return v; })]);
  }
  const total = [...blank.slice(1), 'TOTAL', ...tot.map((t, i) => ls[i] && cols[i].unit === 'LS' && t === 1 ? 'LS' : +t.toFixed(3))];
  return { head, rows, total, lead: lead.length, n: notes.length };
}
// Numbers stay numbers in Excel so they can be added up; sheet and note numbers like 0101 stay text
const xlNum = v => typeof v === 'string' && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v.trim()) ? +v : v;
function file({ lists, sums, view, q, fmt }) {
  const xl = fmt === 'xlsx'; q = (q || '').trim().toUpperCase(); lists = lists || [];
  let n = 0, data, type;
  if (sums) {
    const ts = sums.map(L => ({ L, ...smTable(L, q) })).filter(t => t.n); n = ts.reduce((s, t) => s + t.n, 0);
    if (xl) data = n ? FTXlsx.build(ts.map(t => ({ name: t.L.label, rows: [t.head, ...t.rows, t.total.map(v => ({ v, bold: true }))], widths: t.head.map((h, i) => [24, 12, 8, 9, 38, 28, 34][i] || 14) }))) : null;
    else data = ts.map(t => [t.head, ...t.rows, t.total].map(r => r.map(csvCell).join(',')).join('\r\n')).join('\r\n\r\n');
  } else if (view === 'item') {
    const rows = itemRows(lists, q); n = rows.length;
    if (xl) data = FTXlsx.build([{ name: 'By bid item', rows: [ITEM_COLS, ...rows.map(r => r.map((v, i) => i === 0 ? { v, bold: true } : v))] }]);
    else data = [ITEM_COLS, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
  } else if (xl) {
    // A tab per list, laid out like the plan sheet, then the bid item totals of the lists exported
    const sheets = [];
    for (const L of lists) {
      const t = noteTable([L], q, false); if (!t.n) continue;
      n += t.n;
      const bold = r => r.map(v => ({ v: xlNum(v), bold: true }));
      sheets.push({ name: shortLabel(L), head: 3, rows: [...t.head, ...t.rows.map(r => r.map((v, i) => i >= t.lead ? xlNum(v) : v)), bold(t.total)],
        widths: t.head[0].map((h, i) => i >= t.lead ? 14 : { Description: 45, Station: 28, Note: 10, Sheet: 8, County: 14, Group: 12 }[h] || 12) });
    }
    // bridges: the items listed structure by structure, a tab right after the bridge table
    const sr = structRows(lists, q);
    if (sr.length) sheets.push({ name: 'Items by structure', rows: [STRUCT_COLS, ...sr.map((r, i) => i && sr[i - 1][0] === r[0] ? r : r.map((v, j) => j < 2 ? { v, bold: true } : v))], widths: [12, 45, 8, 11, 50, 8, 12] });
    if (n) sheets.push({ name: 'Bid item totals', rows: [ITEM_COLS, ...itemRows(lists, q).map(r => r.map((v, i) => i === 0 ? { v, bold: true } : v))] });
    data = n ? FTXlsx.build(sheets) : null;
  } else if (lists.length && lists.every(isBridge)) {
    // the Bridge tab by itself: one line per item, sorted by structure
    const rows = structRows(lists, q); n = rows.length;
    data = [STRUCT_COLS, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
  } else {
    const t = noteTable(lists, q, lists.length > 1); n = t.n;
    data = [...t.head, ...t.rows, t.total].map(r => r.map(csvCell).join(',')).join('\r\n');
  }
  if (!n) return { n: 0 };
  if (xl) type = FTXlsx.MIME; else { data = '\uFEFF' + data + '\r\n'; type = 'text/csv'; }
  return { n, data, type };
}
window.FTStructX = { useAeb, file, smTable, plural, titleCase, groupName, listKey, shortLabel, matches, itemDesc, isBridge, offOf, smCols, smVal, smSum, smDim, smRows, smWhere, smName };
})();
