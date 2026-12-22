/* Field Tools \u2014 AEB breakouts (window.FTBreak): which AEB breakout each structure list line and schedule line belongs to.

   A line is one bid item quantity on the plans:
     \u2022 structure lists: one note x one bid item (lib/structlists.js, r.q);
     \u2022 schedules: one item x one pay component (lib/sliexport.js components(), bid item from the SLI export's bid item map).
   The AEB (bid items page) says which breakouts carry a bid item and, usually, from which station to which station.
   Those stations can be missing or wrong, so the ranges used here are kept apart from the AEB's own text and can be edited.

   Saved per project in settings 'ftBreakouts:<projectId>' (ftGetBreakouts / ftSaveBreakouts, carried in backups):
     { projectId, mode: 'auto' | 'suggest' | 'manual',
       ranges: { <breakout key>: [{ a: 'S1', f: 1000, t: 2463.3 }] },       a: alignment ('' = any); [] = no stations
       set: { <line id>: [{ b: <breakout key>, q: 12.5 }] } }               picked by hand; q only when split; [] = not paid
   Automatic picks are never saved: they are worked out from the ranges every time, so changing a range moves them.
   Breakout key: <bid contract id>|<breakout no>. Non-ASCII is written as \\uXXXX on purpose. */
(function (root) {
  'use strict';
  const FORMAT = 'FT-BREAKOUTS 1';
  const MODES = ['auto', 'suggest', 'manual'];
  const S = () => root.FTStruct, X = () => root.FTSli, D = () => root.FTSched;
  const bidKey = s => String(s || '').replace(/\D/g, '');
  const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const lab = s => clean(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const round = v => Math.round(v * 1e4) / 1e4;
  const natCmp = (a, b) => String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });
  const fmtSta = v => { if (v == null || !isFinite(v)) return ''; const n = Math.round(v * 100) / 100, h = Math.floor(n / 100), r = n - h * 100; return h + '+' + (Math.abs(r - Math.round(r)) < 0.005 ? String(Math.round(r)).padStart(2, '0') : r.toFixed(2).padStart(5, '0')); };

  // ── Stations ──
  // "10+00.00", '"LE" 512+34', "S1 12+40" (typed: "1240" too) -> { a: 'LE', sta: 51234 } or null. Mileposts are not stations.
  function parseStation(text, typed) {
    const t = clean(text).toUpperCase().replace(/[\u2018\u2019\u201c\u201d\u2032\u2033]/g, '"').replace(/'/g, '"');
    if (!t || /\bMP\b|MILE\s*POST/.test(t)) return null;
    let m = t.match(/^(.*?)(\d{1,5})\s*\+\s*(\d{2}(?:\.\d+)?)/);
    if (!m && typed && (m = t.match(/^(|.*[^\d.])(\d+(?:\.\d+)?)$/))) m = [m[0], m[1], '0', m[2]];
    if (!m) return null;
    const pre = m[1].replace(/\bSTA(TION)?\b\.?/g, ' '), l = pre.match(/"\s*([A-Z0-9][A-Z0-9 .-]{0,7}?)\s*"/) || pre.match(/(?:^|\s)([A-Z][A-Z0-9]{0,4})\s*[:-]?\s*$/);
    return { a: l ? lab(l[1]) : '', sta: +m[2] * 100 + +m[3] };
  }
  // The AEB's Begin / End Stationing of a breakout -> { r: [range], why: '' | 'none' | 'milepost' | 'unread' }
  function aebRange(b) {
    let f = clean(b.fromStation), t = clean(b.toStation);
    if (!f && !t) return { r: [], why: 'none' };
    if (/\bMP\b|MILE\s*POST/i.test(f + ' ' + t)) return { r: [], why: 'milepost' };
    if (f && !t) { const p = f.split(/\s+TO\s+|\s*\u2192\s*/i); if (p.length === 2) { f = p[0]; t = p[1]; } }
    const A = parseStation(f), B = parseStation(t);
    if (!A || !B) return { r: [], why: /\d/.test(f + t) ? 'unread' : 'none' };
    if (A.sta === 0 && B.sta === 0) return { r: [], why: 'none' };
    if (A.a && B.a && A.a !== B.a) return { r: [], why: 'unread' };
    return { r: [{ a: A.a || B.a, f: Math.min(A.sta, B.sta), t: Math.max(A.sta, B.sta) }], why: '' };
  }
  const rangeText = rs => (rs || []).map(r => (r.a ? `"${r.a}" ` : '') + fmtSta(r.f) + ' to ' + fmtSta(r.t)).join(', ');

  // ── Breakouts of the project's AEBs ──
  function breakouts(contracts, rec) {
    const out = [], ranges = (rec && rec.ranges) || {};
    for (const c of contracts || []) for (const b of c.breakouts || []) {
      const key = c.id + '|' + b.no, items = new Map();
      if (out.some(x => x.key === key)) continue;
      for (const i of b.items || []) {
        const k = bidKey(i.bidItem); if (!k) continue;
        const o = items.get(k) || { key: k, desc: i.description || '', unit: i.unitMeas || '', qty: 0 };
        o.qty = round(o.qty + (+i.quantity || 0)); items.set(k, o);
      }
      const aeb = aebRange(b);
      out.push({ key, no: String(b.no || ''), desc: b.description || '', type: b.constructionType || '', contract: c.contractNo || '', cid: c.id, from: b.fromStation || '', to: b.toStation || '',
        items, aeb, edited: false, ranges: aeb.r });
    }
    for (const b of out) { const r = find(ranges, b, out); if (r) { b.ranges = r; b.edited = true; } }
    return out;
  }
  // Something saved under a breakout's key; when the AEB was imported again as a new contract, the same number counts
  function find(map, b, all) {
    if (map[b.key]) return map[b.key];
    const ids = new Set(all.map(x => x.key));
    if (all.filter(x => x.no === b.no).length !== 1) return null;
    const k = Object.keys(map).find(k => !ids.has(k) && k.slice(k.lastIndexOf('|') + 1) === b.no);
    return k ? map[k] : null;
  }
  function byKey(all, key) {
    const b = all.find(x => x.key === key); if (b) return b;
    const no = String(key).slice(String(key).lastIndexOf('|') + 1), same = all.filter(x => x.no === no);
    return same.length === 1 ? same[0] : null;
  }

  // ── Lines ──
  // Where a line is: { pts: [{ a, sta }], range } or null (no station)
  function placeOf(loc) {
    if (!loc || !loc.pts || !loc.pts.length) return null;
    const pts = loc.pts.map(p => ({ a: lab(p.label || loc.label), sta: p.sta }));
    return { pts, range: !!(loc.range && pts.length === 2 && pts[0].a === pts[1].a && pts[0].sta !== pts[1].sta) };
  }
  function structLines(lists) {
    const out = [], seen = new Map();
    for (const L of lists || []) for (const r of L.rows || []) {
      const loc = r.struct ? null : S().locate(r), at = placeOf(loc);
      // the id is made of what the sheet says, not of the row's position, so it holds when the plan set is read again
      const base = ['S', L.kind === 'other' ? 'other:' + (L.title || L.label) : L.kind, r.county, r.sheet, r.group, r.struct || r.note, r.sta].map(v => clean(v).toUpperCase().replace(/\|/g, '/')).join('|');
      const n = (seen.get(base) || 0) + 1; seen.set(base, n);
      const from = r.struct ? '' : r.sta || (r.plan ? r.plan.sta : '');
      for (const k of Object.keys(r.q || {})) {
        const it = (L.items || []).find(i => i.key === k) || {}, ls = r.q[k] === 'LS';
        out.push({ id: base + (n > 1 ? '#' + n : '') + '|' + k, src: 'struct', group: base + '#' + n, list: L.label, sheet: (r.src && r.src[k]) || r.sheet || '', name: r.struct || (r.sheet ? `Sheet ${r.sheet} \u00b7 ` : '') + 'Note ' + (r.note || '\u2013'),
          number: r.note || '', struct: r.struct || '', county: r.county || '', grp: r.group || '', desc: r.desc || '', sta: from, off: r.struct ? '' : S().offText(loc), at,
          bid: bidKey(k), bidDesc: it.desc || '', unit: it.unit || (ls ? 'LS' : ''), qty: ls ? 1 : +r.q[k] || 0, ls });
      }
    }
    return out;
  }
  function itemPlace(it, items) {
    if (it.kind !== 'conduit') return it.sta == null ? null : { pts: [{ a: lab(it.align), sta: it.sta }], range: false };
    const end = (id, txt) => { const e = (id && items.find(i => i.id === id)) || D().findEndpoint(items, D().endpointRef(txt), it.schedule); return e && e.sta != null ? { a: lab(e.align), sta: e.sta } : null; };
    const pts = [end(it.fromId, it.from), end(it.toId, it.to)].filter(Boolean);
    if (!pts.length) return it.sta == null ? null : { pts: [{ a: lab(it.align), sta: it.sta }], range: false };
    return { pts, range: pts.length === 2 && pts[0].a === pts[1].a && pts[0].sta !== pts[1].sta };
  }
  const lineId = (it, c) => ['I', it.id, c.component, c.unit].join('|');
  // bidOf(component, unit) -> { bidItem, description } or null; skip: components left out (directional drilling)
  function schedLines(items, bidOf, skip) {
    const out = [], cache = new Map();
    for (const it of (items || []).slice().sort((a, b) => natCmp(a.schedule, b.schedule) || natCmp(X().tabOf(a.kind), X().tabOf(b.kind)) || natCmp(a.itemNo, b.itemNo))) {
      const cs = X().components(it).filter(c => !(skip || []).includes(c.component)); if (!cs.length) continue;
      const at = itemPlace(it, items), label = (D().KINDS[it.kind] || { label: it.kind }).label;
      for (const c of cs) {
        const ck = c.component + '|' + c.unit; if (!cache.has(ck)) cache.set(ck, bidOf(c.component, c.unit));
        const b = cache.get(ck);
        out.push({ id: lineId(it, c), src: 'sched', group: 'I|' + it.id, list: it.schedule, sheet: (it.source && it.source.sheet) || it.sheet || '', name: `${label} ${it.itemNo}`, number: String(it.itemNo || ''), parent: it.parentNo || '',
          kind: label, tab: X().tabOf(it.kind), desc: it.kind === 'conduit' ? [it.from, it.to].map(clean).filter(Boolean).join(' to ') : clean([it.type, it.lumType].filter(Boolean).join(' / ')),
          sta: it.kind === 'conduit' ? placeText(at) : (it.align ? `"${it.align}" ` : '') + (it.sta != null ? fmtSta(it.sta) : ''), off: it.offAbs != null ? `${it.offAbs}' ${it.side || ''}`.trim() : '', at,
          from: clean(it.from), to: clean(it.to), component: c.component, count: c.count, length: c.length, bid: b ? bidKey(b.bidItem) : '', bidDesc: b ? b.description || '' : '', unit: c.unit, qty: c.qty, ls: false });
      }
    }
    return out;
  }
  const placeText = at => !at ? '' : at.pts.map(p => (p.a ? `"${p.a}" ` : '') + fmtSta(p.sta)).join(at.range || at.pts.length === 2 ? ' to ' : ', ');

  // ── Matching ──
  const TOL = 0.5;                 // feet: a station right on a range's end is inside it
  // Share of a line that is inside a breakout's ranges, 0 to 1
  function inside(at, ranges, tol = TOL) {
    const ok = (r, a) => !lab(r.a) || !a || lab(r.a) === a;
    if (at.range) {
      const a = at.pts[0].a, lo = Math.min(at.pts[0].sta, at.pts[1].sta), hi = Math.max(at.pts[0].sta, at.pts[1].sta);
      const segs = ranges.filter(r => ok(r, a)).map(r => [Math.max(lo, r.f - tol), Math.min(hi, r.t + tol)]).filter(s => s[1] > s[0]).sort((p, q) => p[0] - q[0]);
      let sum = 0, end = -Infinity;
      for (const [f, t] of segs) { if (t <= end) continue; sum += t - Math.max(f, end); end = t; }
      return Math.min(1, sum / (hi - lo));
    }
    return at.pts.filter(p => ranges.some(r => ok(r, p.a) && p.sta >= r.f - tol && p.sta <= r.t + tol)).length / at.pts.length;
  }
  const names = l => l.map(b => b.no).join(l.length === 2 ? ' and ' : ', ');
  // The breakout for a line, from its bid item and its stations:
  //   { b: key or null, check: '' or what to look at, why: why none was picked, cands: [breakout], split: [{ b, share }] or null }
  function propose(line, all) {
    const none = (why, cands, split) => ({ b: null, check: '', why, cands: cands || [], split: split || null });
    if (!line.bid) return none('No bid item number yet');
    const cands = all.filter(b => b.items.has(line.bid));
    if (!cands.length) return none('Bid item is not in the AEB');
    const pick = (b, check) => ({ b: b.key, check: check || '', why: '', cands, split: null });
    if (cands.length === 1) {
      const b = cands[0], f = line.at && b.ranges.length ? inside(line.at, b.ranges) : 1;
      return pick(b, f >= 0.98 ? '' : `Only ${b.no} has this bid item, but ${f > 0.02 ? 'part of this is' : 'this is'} outside its stations`);
    }
    if (line.struct) {               // a bridge: the breakout whose description names it
      const n = (line.struct.match(/\d{2,}[A-Z]*/) || [''])[0], hit = n ? cands.filter(b => new RegExp('(^|[^0-9])' + n + '(?![0-9])', 'i').test(b.desc + ' ' + b.type)) : [];
      if (hit.length === 1) return pick(hit[0]);
    }
    if (!line.at) return none(`No station on the plans, and ${names(cands)} have this bid item`, cands);
    const withSta = cands.filter(b => b.ranges.length), open = cands.filter(b => !b.ranges.length);
    if (!withSta.length) return none(`${names(cands)} have this bid item and none has stations`, cands);
    const fit = withSta.map(b => ({ b, f: inside(line.at, b.ranges) })), full = fit.filter(x => x.f >= 0.98), part = fit.filter(x => x.f > 0.02 && x.f < 0.98);
    if (full.length === 1) return pick(full[0].b, open.length ? `${names(open)} also ha${open.length > 1 ? 've' : 's'} this bid item and ${open.length > 1 ? 'have' : 'has'} no stations` : '');
    if (full.length > 1) return none(`Inside the stations of ${names(full.map(x => x.b))}`, cands);
    if (part.length > 1) {
      part.forEach(x => { x.f = inside(line.at, x.b.ranges, 0); });
      const sum = part.reduce((s, x) => s + x.f, 0) || 1;
      return none(`Crosses ${names(part.map(x => x.b))}: pick one or split it`, cands, part.map(x => ({ b: x.b.key, share: x.f / sum })));
    }
    if (part.length === 1) return open.length ? none(`Partly inside ${part[0].b.no}; ${names(open)} ha${open.length > 1 ? 've' : 's'} no stations`, cands) : pick(part[0].b, `Only ${Math.round(part[0].f * 100)}% of this is inside the stations of ${part[0].b.no}`);
    if (open.length === 1) return pick(open[0], `Outside the stations of ${names(withSta)}; ${open[0].no} has no stations`);
    return none(`Outside the stations of ${names(withSta)}`, cands);
  }

  // What a line is assigned to now: { parts: [{ b: breakout, q }], how: 'hand' | 'auto' | '', notPaid, check, p: proposal }
  function resolve(line, ctx) {
    const p = propose(line, ctx.breakouts), saved = ctx.rec.set[line.id];
    if (saved) {
      const parts = saved.map(s => ({ b: byKey(ctx.breakouts, s.b), q: s.q }));
      if (parts.every(x => x.b)) {
        let check = '';
        if (parts.length > 1) { const sum = round(parts.reduce((s, x) => s + (+x.q || 0), 0)); if (line.qty != null && Math.abs(sum - line.qty) > 0.005) check = `The split adds up to ${sum}, the plans say ${line.qty}`; }
        else if (parts.length) parts[0].q = line.qty;
        if (!check && line.bid) { const no = parts.filter(x => !x.b.items.has(line.bid)); if (no.length) check = `This bid item is not in ${names(no.map(x => x.b))} of the AEB`; }
        return { parts, how: 'hand', notPaid: !saved.length, check, p };
      }
      return { parts: [], how: '', notPaid: false, check: '', p: { ...p, why: 'Its breakout is no longer in the AEB' } };
    }
    if (ctx.rec.mode === 'auto' && p.b) return { parts: [{ b: byKey(ctx.breakouts, p.b), q: line.qty }], how: 'auto', notPaid: false, check: p.check, p };
    return { parts: [], how: '', notPaid: false, check: '', p };
  }
  function resolveAll(ctx) { ctx.res = new Map(ctx.lines.map(l => [l.id, resolve(l, ctx)])); return ctx.res; }

  // ── Project ──
  async function load(projectId) {
    const [rec0, contracts, sl, items, conf] = await Promise.all([root.ftGetBreakouts(projectId), root.ftGetBidContractsForProject(projectId).catch(() => []), root.ftGetStructureLists(projectId).catch(() => null),
      root.ftGetScheduleItems(projectId).catch(() => []), root.ftGetSetting('ftSliExport', null)]);
    const rec = Object.assign({ projectId, mode: 'auto' }, rec0, { projectId });
    rec.ranges = rec.ranges || {}; rec.set = rec.set || {}; if (!MODES.includes(rec.mode)) rec.mode = 'auto';
    const ctx = { projectId, rec, contracts, items, conf: conf || {}, lists: (sl && sl.lists) || [], bidItems: X().bidItemsOf(contracts) };
    return rebuild(ctx);
  }
  function rebuild(ctx) {
    ctx.breakouts = breakouts(ctx.contracts, ctx.rec);
    const skip = (ctx.conf.dd || {})[ctx.projectId] === false ? ['DIRECTIONAL DRILL'] : [];
    ctx.lines = structLines(ctx.lists).concat(schedLines(ctx.items, (c, u) => X().bidFor(c, u, ctx.bidItems, ctx.conf, ctx.projectId), skip));
    resolveAll(ctx); return ctx;
  }
  const assign = (ctx, ids, parts) => { for (const id of ids) { if (parts) ctx.rec.set[id] = parts; else delete ctx.rec.set[id]; } resolveAll(ctx); };
  // Keep the automatic picks as they are now, so later range changes don't move them
  function lock(ctx, ids) { for (const l of ctx.lines) { const r = ctx.res.get(l.id); if ((!ids || ids.includes(l.id)) && r.how === 'auto') ctx.rec.set[l.id] = [{ b: r.parts[0].b.key }]; } resolveAll(ctx); }
  // Stations covered by the lines now in a breakout, one range per alignment (to correct the AEB's stations from the plans)
  function rangeFromLines(ctx, key) {
    const by = new Map();
    for (const l of ctx.lines) if (l.at && ctx.res.get(l.id).parts.some(p => p.b.key === key)) for (const p of l.at.pts) { const o = by.get(p.a) || { a: p.a, f: Infinity, t: -Infinity }; o.f = Math.min(o.f, p.sta); o.t = Math.max(o.t, p.sta); by.set(p.a, o); }
    return [...by.values()];
  }

  // ── Excel export ──
  // One flat table per tab, headers in row 1, the same columns every time (new ones only at the end). See the export guide.
  const COLS = {
    breakouts: ['Contract', 'Breakout', 'Breakout Description', 'Construction Type', 'AEB From Station', 'AEB To Station', 'Alignment', 'From Station', 'To Station', 'From (ft)', 'To (ft)', 'Stations Edited'],
    struct: ['Contract', 'Breakout', 'Breakout Description', 'Bid Item', 'Bid Description', 'Unit', 'Quantity', 'Assigned By', 'Check', 'Split', 'List', 'County', 'Plan Sheet', 'Group', 'Note', 'Description', 'Station', 'Offset', 'Alignment', 'From (ft)', 'To (ft)', 'Line ID'],
    sched: ['Contract', 'Breakout', 'Breakout Description', 'Bid Item', 'Bid Description', 'Unit', 'Quantity', 'Assigned By', 'Check', 'Split', 'Discipline', 'Schedule', 'Kind', 'Plan Sheet', 'Number', 'Parent Number', 'Component', 'Count', 'Length (LF)', 'Type', 'From', 'To', 'Station', 'Offset', 'Alignment', 'From (ft)', 'To (ft)', 'Line ID'],
    totals: ['Contract', 'Breakout', 'Breakout Description', 'Bid Item', 'Bid Description', 'Unit', 'AEB Quantity', 'Structure List Quantity', 'Schedule Quantity'],
  };
  const NO_BREAKOUT = '#fef3c7';
  function sheets(ctx, meta) {
    const aebItem = (b, k) => b && b.items.get(k), any = new Map();
    for (const b of ctx.breakouts) for (const [k, i] of b.items) if (!any.has(k)) any.set(k, i);
    const num = k => k ? +k : '';
    const rowsOf = (src, tail) => {
      const out = [];
      for (const l of ctx.lines) {
        if (l.src !== src) continue;
        const r = ctx.res.get(l.id), parts = r.parts.length ? r.parts : [{ b: null, q: l.qty }];
        const as = l.at ? [...new Set(l.at.pts.map(p => p.a).filter(Boolean))].join(', ') : '', st = l.at ? l.at.pts.map(p => p.sta) : [];
        parts.forEach((p, i) => {
          const it = aebItem(p.b, l.bid) || any.get(l.bid) || {};
          const how = r.notPaid ? 'Not paid' : r.how === 'hand' ? 'Hand' : r.how === 'auto' ? 'Auto' : '';
          const check = r.how ? r.check : r.p.why;
          const lead = [p.b ? p.b.contract : '', p.b ? { v: p.b.no, bold: true } : r.notPaid ? '' : { v: '', fill: NO_BREAKOUT }, p.b ? p.b.desc : '', num(l.bid), it.desc || l.bidDesc, l.unit || it.unit || '', p.q ?? '', how,
            check ? { v: check, fill: NO_BREAKOUT } : '', parts.length > 1 ? `${i + 1} of ${parts.length}` : ''];
          out.push(lead.concat(tail(l), [as, st.length ? Math.min(...st) : '', st.length ? Math.max(...st) : '', l.id]));
        });
      }
      return out;
    };
    const st = rowsOf('struct', l => [l.list, l.county, l.sheet, l.grp, l.struct || l.number, l.desc, l.sta, l.off]);
    const sc = rowsOf('sched', l => [l.list, l.tab, l.kind, l.sheet, l.number, l.parent, l.component, l.count, l.length ?? '', l.from || l.to ? '' : l.desc, l.from, l.to, l.sta, l.off]);
    const bk = [];
    for (const b of ctx.breakouts) for (const r of b.ranges.length ? b.ranges : [null])
      bk.push([b.contract, { v: b.no, bold: true }, b.desc, b.type, b.from, b.to, r ? r.a : '', r ? fmtSta(r.f) : '', r ? fmtSta(r.t) : '', r ? r.f : '', r ? r.t : '', b.edited ? 'X' : '']);
    const tot = totals(ctx).map(t => [t.b.contract, { v: t.b.no, bold: true }, t.b.desc, num(t.key), t.desc, t.unit, t.aeb ?? '', t.struct ?? '', t.sched ?? '']);
    const c = count(ctx);
    const info = [['Field', 'Value'], ['Format', FORMAT], ['Project', (meta && meta.project) || ''], ['Contract No.', (meta && meta.contractNo) || ''], ['NDOT EA', (meta && meta.ea) || ''], ['Exported', (meta && meta.at) || new Date().toLocaleString()],
      ['Assignment Mode', { auto: 'Automatic', suggest: 'Suggest', manual: 'Manual' }[ctx.rec.mode]], ['Lines', c.all], ['Lines without a breakout', c.none], ['Lines to check', c.check], ['Structure List Rows', st.length], ['Schedule Rows', sc.length],
      ['Tabs', 'INFO, BREAKOUTS, STRUCTURE LISTS, SCHEDULES, TOTALS']];
    return [
      { name: 'INFO', rows: info, widths: [28, 50] },
      { name: 'BREAKOUTS', rows: [COLS.breakouts].concat(bk), widths: [11, 10, 40, 20, 18, 18, 11, 12, 12, 11, 11, 10] },
      { name: 'STRUCTURE LISTS', rows: [COLS.struct].concat(st), widths: [11, 10, 30, 11, 38, 8, 11, 10, 34, 8, 26, 14, 8, 12, 9, 45, 30, 16, 11, 11, 11, 40] },
      { name: 'SCHEDULES', rows: [COLS.sched].concat(sc), widths: [11, 10, 30, 11, 38, 8, 11, 10, 34, 8, 11, 28, 15, 8, 11, 10, 26, 8, 10, 18, 20, 20, 26, 12, 11, 11, 11, 40] },
      { name: 'TOTALS', rows: [COLS.totals].concat(tot), widths: [11, 10, 34, 11, 42, 8, 13, 13, 13] },
    ];
  }
  // Per breakout and bid item: AEB quantity, and what the structure lists and the schedules put there. The lighting & ITS
  // structure list and the schedules can both hold the same work, so the two are kept apart and never added together.
  function totals(ctx) {
    const m = new Map(), get = (b, k, l) => { const id = b.key + '||' + k; if (!m.has(id)) { const i = b.items.get(k); m.set(id, { b, key: k, desc: i ? i.desc : l ? l.bidDesc : '', unit: i ? i.unit : l ? l.unit : '', aeb: i ? i.qty : null, struct: null, sched: null }); } return m.get(id); };
    for (const b of ctx.breakouts) for (const k of b.items.keys()) get(b, k);
    for (const l of ctx.lines) for (const p of ctx.res.get(l.id).parts) { if (!l.bid) continue; const t = get(p.b, l.bid, l); t[l.src] = round((t[l.src] || 0) + (+p.q || 0)); }
    const ix = new Map(ctx.breakouts.map((b, i) => [b.key, i]));
    return [...m.values()].sort((a, b) => ix.get(a.b.key) - ix.get(b.b.key) || natCmp(a.key, b.key));
  }
  function count(ctx) {
    const c = { all: ctx.lines.length, done: 0, none: 0, check: 0, hand: 0 };
    for (const r of ctx.res.values()) { if (r.how) c.done++; else c.none++; if (r.check) c.check++; if (r.how === 'hand') c.hand++; }
    return c;
  }
  // For the SLI export: the breakouts of one schedule item component -> [{ no, desc, q }] ([] when it has none)
  function partsOf(ctx, it, c) { const r = ctx.res.get(lineId(it, c)); return r ? r.parts.map(p => ({ no: p.b.no, desc: p.b.desc, q: p.q })) : []; }

  root.FTBreak = { FORMAT, MODES, COLS, parseStation, aebRange, rangeText, fmtSta, breakouts, structLines, schedLines, inside, propose, resolve, resolveAll, load, rebuild, assign, lock, rangeFromLines, sheets, totals, count, partsOf, placeText, natCmp, bidKey };
})(typeof window !== 'undefined' ? window : globalThis);
