/* Field Tools \u2014 AEB breakouts (window.FTBreak): which AEB breakout each structure list line and schedule line belongs to.

   A line is one bid item quantity on the plans:
     \u2022 structure lists: one note x one bid item (lib/structlists.js, r.q);
     \u2022 quantity summary sheets (the 3-sheets, lib/sumsheets.js): one row x one column, counted with the structure lists;
     \u2022 schedules: one item x one pay component (lib/sliexport.js components(), bid item from the SLI export's bid item map).
   The AEB (bid items page) says which breakouts carry a bid item and, usually, from which station to which station.
   Those stations can be missing or wrong, so the ranges used here are kept apart from the AEB's own text and can be edited.

   Saved per project in settings 'ftBreakouts:<projectId>' (ftGetBreakouts / ftSaveBreakouts, carried in backups):
     { projectId, mode: 'auto' | 'suggest' | 'manual',
       county: { <breakout key>: ['LYON'] },                                  corrected county of a breakout; [] = any
       counties: { LYON: [{ a: 'X', f, t }] },                               where a county is, when typed in
       lines: { 'X|LYON|MINERAL': { sta, lo, hi } },                         station of a county line when confirmed, and where the notes had it then
       marks: [{ a, sta, cs, mp, lc, where }],                                   county lines printed on the plan sheets (FTPlans.countyMarks), from the last import
       aligns: { CA: 'LYON' },                                               county of an alignment no county heading covers, when confirmed
       ranges: { <breakout key>: [{ a: 'S1', f: 1000, t: 2463.3 }] },       a: alignment ('' = any); [] = no stations
       set: { <line id>: [{ b: <breakout key>, q: 12.5 }] } }               picked by hand; q only when split; [] = not paid
   Many AEBs give every breakout the whole project's stations and repeat the same work per county. Those stations say
   nothing (b.wide), so the county and then the type of work (roadway, hydraulics, signs, SLI) decide.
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
  const FAR = 1e7;                 // an open end: "from here on", or a whole alignment (0 to FAR)
  const rangeText = rs => (rs || []).map(r => (r.a ? `"${r.a}" ` : '') + (r.t < FAR ? fmtSta(r.f) + ' to ' + fmtSta(r.t) : r.f > 0 ? fmtSta(r.f) + ' on' : 'all')).join(', ');

  // ── Counties and types of work ──
  const COUNTIES = ['CARSON CITY', 'CHURCHILL', 'CLARK', 'DOUGLAS', 'ELKO', 'ESMERALDA', 'EUREKA', 'HUMBOLDT', 'LANDER', 'LINCOLN', 'LYON', 'MINERAL', 'NYE', 'PERSHING', 'STOREY', 'WASHOE', 'WHITE PINE'];
  const countiesIn = text => { const t = ' ' + clean(text).toUpperCase().replace(/[^A-Z]+/g, ' ') + ' '; return COUNTIES.filter(c => t.includes(' ' + c + ' ')); };
  // The kind of work a breakout or a line is, to tell apart breakouts with the same bid item in the same place
  function workOf(text) {
    const t = clean(text).toUpperCase();
    if (/\bSLI\b|LIGHTING|\bSIGNALS?\b|\bITS\b|ELECTRICAL/.test(t)) return 'sli';
    if (/HYDRAUL|DRAINAGE|CULVERT/.test(t)) return 'drain';
    if (/\bSIGNS?\b|STRIPING/.test(t)) return 'sign';
    if (/STRUCTURE|BRIDGE|COVERS?\b|CLEANOUT|LANDSCAP|TRAINING|ENGINEERING/.test(t)) return 'other';
    return 'road';
  }
  const lineWork = l => l.work || (l.src === 'sched' || l.kindOf === 'lighting' ? 'sli' : l.kindOf === 'drainage' ? 'drain' : l.kindOf === 'roadway' ? 'road' : '');
  // Where each county is. Typed in (rec.counties), else learned from the notes that sit under a county heading: an
  // alignment with notes of one county is all in it; with two, each reaches to its last note and the stretch between stays open.
  // Each place where two counties meet goes in `found` (countyLines()); a station confirmed there (rec.lines) closes the stretch.
  function countyRanges(all, lines, rec, found = []) {
    const names = [...new Set(all.flatMap(b => b.counties))], out = {}, by = new Map();
    if (names.length < 2) return {};
    for (const l of lines) { const c = countiesIn(l.county)[0]; if (!names.includes(c) || !l.at) continue;
      for (const p of l.at.pts) { if (!p.a) continue; if (!by.has(p.a)) by.set(p.a, {}); const o = by.get(p.a), r = o[c] = o[c] || { f: Infinity, t: -Infinity }; r.f = Math.min(r.f, p.sta); r.t = Math.max(r.t, p.sta); } }
    for (const n of names) out[n] = { ranges: [], edited: false };
    for (const [a, o] of by) {
      const cs = Object.entries(o).sort((x, y) => x[1].f - y[1].f);
      const at = cs.slice(1).map(([d, r], i) => { const [c, q] = cs[i], key = [a, c, d].join('|'); return { key, a, from: c, to: d, lo: q.t, hi: r.f, saved: (rec.lines || {})[key] || null }; });
      // notes that overlap a little around the line still say there is one; a county inside another, or back again, says nothing
      const over = (q, r) => { const d = q.t - r.f; return d > 0 && (d > 1000 || d > (r.t - r.f) / 2 || d > (q.t - q.f) / 2); };
      if (cs.some(([, r], i) => cs.slice(0, i).some(([, q]) => over(q, r)))) continue;
      found.push(...at);
      if (at.some(x => x.lo > x.hi && !x.saved)) continue;         // mixed up until the station is given
      cs.forEach(([c, r], i) => { const p = at[i - 1], n = at[i]; out[c].ranges.push({ a, f: !p ? 0 : p.saved ? p.saved.sta : r.f, t: !n ? FAR : n.saved ? n.saved.sta : r.t }); });
    }
    for (const n of names) if (rec.counties && rec.counties[n]) out[n] = { ranges: rec.counties[n], edited: true };
    return out;
  }

  // The county lines to show and ask about: { key, a, from, to, lo, hi, sta, sure, why, ask }
  //   lo / hi  the last note of one county and the first of the next (lo > hi: they overlap)
  //   sta      the station confirmed, else the one the plans or the AEB point to, else null
  //   ask      nobody has confirmed it, or the plans now read differently and no longer agree with it
  // A county whose stations were typed in needs no question: that is the answer.
  function countyLines(found, all, rec) {
    return found.filter(x => ![x.from, x.to].some(c => (rec.counties || {})[c])).map(x => {
      const o = { key: x.key, a: x.a, from: x.from, to: x.to, lo: x.lo, hi: x.hi, sta: null, sure: false, why: '', ask: true };
      const min = Math.min(x.lo, x.hi) - TOL, max = Math.max(x.lo, x.hi) + TOL, s = x.saved;
      if (s) { o.sta = s.sta; o.sure = true; o.ask = (s.sta < min || s.sta > max) && (Math.abs(s.lo - x.lo) > TOL || Math.abs(s.hi - x.hi) > TOL); if (o.ask) o.why = 'changed'; return o; }
      // printed on a plan sheet: the milepost tabulation (sheet 2) goes ahead of the Location Control sheets (owner, 2026-12-24)
      const near = v => v >= min - 1000 && v <= max + 1000, fits = m => m.sta >= min && m.sta <= max, rank = m => m.mp ? 2 : m.lc ? 1 : 0;
      const ms = (rec.marks || []).filter(m => (!m.a || lab(m.a) === x.a) && near(m.sta) && m.cs.every(c => c === x.from || c === x.to)).sort((p, q) => rank(q) - rank(p) || fits(q) - fits(p));
      if (ms.length) { o.sta = ms[0].sta; o.why = 'printed'; o.mark = ms[0]; o.other = ms.find(m => Math.abs(m.sta - o.sta) > TOL) || null; return o; }
      if (Math.abs(x.lo - x.hi) <= 1) { o.sta = x.hi; o.why = 'notes'; return o; }
      // a breakout of one of the two counties that ends or starts in between
      const ends = new Set(); for (const b of all) if (!b.wide && b.counties.length === 1) for (const r of b.ranges) { if (lab(r.a) && lab(r.a) !== x.a) continue;
        const v = b.counties[0] === x.from ? r.t : b.counties[0] === x.to ? r.f : null; if (v != null && v >= min && v <= max) ends.add(round(v)); }
      if (ends.size === 1) { o.sta = [...ends][0]; o.why = 'aeb'; }
      return o;
    });
  }
  // The station the user gave for a county line; the caller rebuilds and saves
  function setCountyLine(ctx, key, sta) { const x = ctx.ctyLines.find(l => l.key === key); if (x) ctx.rec.lines[key] = { sta: round(sta), lo: x.lo, hi: x.hi }; }

  // An alignment no county heading covers: the county the user confirmed (rec.aligns), else a guess to be checked, from
  // where it runs next to an alignment whose county is known, and from bid items only one county's breakouts have.
  // Adds the alignment to `counties` and returns the guesses: [{ a, c, why }]
  const NEAR = 1000;                 // feet from the other alignment
  function placeAligns(counties, all, lines, rec, aligns) {
    const names = Object.keys(counties), out = [], known = a => names.some(c => counties[c].ranges.some(r => !lab(r.a) || lab(r.a) === a));
    if (names.length < 2) return out;
    const on = new Map(); for (const l of lines) if (l.at) for (const p of l.at.pts) if (p.a && !known(p.a)) { if (!on.has(p.a)) on.set(p.a, []); on.get(p.a).push({ l, sta: p.sta }); }
    const T = root.FTAlign, als = (aligns || []).filter(a => a.poly && a.poly.xs && a.poly.xs.length > 1), found = [];
    for (const [a, ps] of on) {
      const own = (rec.aligns || {})[a]; if (names.includes(own)) { found.push([a, own]); continue; }
      const me = als.find(x => lab(x.name) === a), near = new Map(), others = me ? als.filter(x => lab(x.name) !== a && known(lab(x.name))) : [];
      if (others.length) for (const sta of new Set(ps.map(p => p.sta))) {
        const pt = T.pointAt(me.poly, T.internalSta(me, sta), 0); let best = null;
        for (const o of others) { const so = T.stationOffset(o.poly, pt.x, pt.y); if (so && so.dist <= NEAR && (!best || so.dist < best.d)) best = { o, d: so.dist, sta: T.displaySta(o, so.sta) }; }
        const c = best && names.filter(n => counties[n].ranges.some(r => (!lab(r.a) || lab(r.a) === lab(best.o.name)) && best.sta >= r.f - TOL && best.sta <= r.t + TOL));
        if (c && c.length === 1) near.set(c[0], lab(best.o.name));
      }
      const votes = new Map();
      for (const { l } of ps) { if (!l.bid || l.at.pts.some(p => p.a !== a)) continue;
        const bs = all.filter(b => b.items.has(l.bid)), cs = new Set(bs.flatMap(b => b.counties)); if (bs.length && bs.every(b => b.counties.length === 1) && cs.size === 1) { const c = [...cs][0]; if (!votes.has(c)) votes.set(c, new Set()); votes.get(c).add(l.bid); } }
      const cs = new Set([...near.keys(), ...votes.keys()]); if (cs.size !== 1) continue;       // nothing found, or they disagree
      const c = [...cs][0], v = votes.has(c) ? votes.get(c).size : 0, why = [];
      if (!near.has(c) && v < 2) continue;
      if (near.has(c)) why.push(`it runs next to "${near.get(c)}", which is in that county`);
      if (v) why.push(`${v} of its bid items ${v === 1 ? 'is' : 'are'} only in that county\u2019s breakouts`);
      found.push([a, c]); out.push({ a, c, why: why.join(', and ') });
    }
    for (const [a, c] of found) counties[c].ranges = counties[c].ranges.concat({ a, f: 0, t: FAR });
    return out;
  }

  // ── Breakouts of the project's AEBs ──
  function breakouts(contracts, rec) {
    const out = [], ranges = (rec && rec.ranges) || {};
    for (const c of contracts || []) for (const b of c.breakouts || []) {
      const key = c.id + '|' + b.no, items = new Map();
      if (out.some(x => x.key === key)) continue;
      for (const i of b.items || []) {
        const k = bidKey(i.bidItem); if (!k) continue;
        const o = items.get(k) || { key: k, desc: i.description || '', unit: i.unitMeas || '', qty: 0 };
        o.qty = round(o.qty + (+i.quantity || 0));
        const p = i.unitPrice == null || i.unitPrice === '' ? null : +i.unitPrice;
        o.price = items.has(k) && o.price !== p ? null : p;      // listed twice with different prices: none to give
        items.set(k, o);
      }
      const aeb = aebRange(b);
      out.push({ key, no: String(b.no || ''), desc: b.description || '', type: b.constructionType || '', contract: c.contractNo || '', cid: c.id, from: b.fromStation || '', to: b.toStation || '',
        items, aeb, edited: false, wide: false, ranges: aeb.r, counties: countiesIn(b.county || '') });
      const n = out[out.length - 1]; if (!n.counties.length) n.counties = countiesIn(n.desc + ' ' + n.type);
    }
    // stations that several breakouts share and that cover nearly the whole job are the project's limits, not the breakout's
    const rs = out.filter(b => b.aeb.r.length).map(b => b.aeb.r[0]), len = Math.max(...rs.map(r => r.t)) - Math.min(...rs.map(r => r.f));
    const wide = b => b.aeb.r.length && (b.aeb.r[0].t - b.aeb.r[0].f) >= 0.85 * len;
    if (out.filter(wide).length > 1) out.forEach(b => { b.wide = !!wide(b); });
    for (const b of out) {
      const r = find(ranges, b, out), c = find((rec && rec.county) || {}, b, out);
      if (r) { b.ranges = r; b.edited = true; b.wide = false; }
      if (c) b.counties = c;
    }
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
      const { base, n } = S().noteBase(L, r, seen);
      const from = r.struct ? '' : r.sta || (r.plan ? r.plan.sta : '');
      for (const k of Object.keys(r.q || {})) {
        const it = (L.items || []).find(i => i.key === k) || {}, ls = r.q[k] === 'LS';
        out.push({ id: base + (n > 1 ? '#' + n : '') + '|' + k, src: 'struct', kindOf: L.kind, group: base + '#' + n, list: L.label, sheet: (r.src && r.src[k]) || r.sheet || '', name: r.struct || (r.sheet ? `Sheet ${r.sheet} \u00b7 ` : '') + 'Note ' + (r.note || '\u2013'),
          number: r.note || '', struct: r.struct || '', county: r.county || '', grp: r.group || '', desc: r.desc || '', sta: from, off: r.struct ? '' : S().offText(loc), at,
          bid: bidKey(k), bidDesc: it.desc || '', unit: it.unit || (ls ? 'LS' : ''), qty: ls ? 1 : +r.q[k] || 0, ls });
      }
    }
    return out;
  }
  // Quantity summary sheets. They repeat work that is on the structure lists too (drainage ditches, ITS base): l.dup says where
  function sumLines(sums, listLines, bidOf) {
    const out = [], seen = new Map(), N = root.FTSums ? root.FTSums.NAMES : {};
    for (const L of sums || []) for (const r of L.rows || []) {
      const at = placeOf(S().locate({ sta: r.sta, desc: '', note: '' }));
      const base = ['S', 'sum:' + L.kind, r.county, r.sheet, r.group, r.desc, r.sta].map(v => clean(v).toUpperCase().replace(/\|/g, '/')).join('|');
      const n = (seen.get(base) || 0) + 1; seen.set(base, n);
      for (const k of Object.keys(r.q || {})) {
        const it = (L.items || []).find(i => i.key === k) || {}, b = bidOf(k, it.unit || '');
        out.push({ id: base + (n > 1 ? '#' + n : '') + '|' + k, src: 'struct', kindOf: L.kind, sum: true, group: base + '#' + n, list: L.label, sheet: r.sheet || '', name: (r.sheet ? `Sheet ${r.sheet} \u00b7 ` : '') + (r.desc || k), number: '', struct: '',
          county: r.county || '', grp: r.group || '', desc: r.desc || '', sta: r.sta || '', off: '', at, component: k, bid: b ? bidKey(b.bidItem) : '', bidDesc: b ? b.description || k : k, unit: it.unit || '', qty: +r.q[k] || 0, ls: false, dup: r.aside ? 'Listed beside the earthwork table and not in its total' : '',
          work: k === N.HYDRO || k === N.DRAIN ? 'drain' : /^ITS\b/i.test(r.desc) ? 'sli' : 'road' });
      }
    }
    // the same work on a structure list
    const total = ls => round(ls.reduce((s, l) => s + (+l.qty || 0), 0)), num = v => v.toLocaleString('en-US');
    for (const [kind, own] of [['drainage', out.filter(l => l.work === 'drain')], ['lighting', out.filter(l => l.work === 'sli')]])
      for (const k of new Set(own.map(l => l.component))) {
        const mine = own.filter(l => l.component === k), there = listLines.filter(l => l.kindOf === kind && l.bid && l.bid === mine[0].bid); if (!there.length) continue;
        const a = total(mine), b = total(there);
        for (const l of mine) { l.dup = `Already on the ${there[0].list}`; if (Math.abs(a - b) > Math.max(1, a * 0.005)) l.dupCheck = `Taken as already on the ${there[0].list}, but that has ${num(b)} in all and this sheet has ${num(a)}`; }
      }
    const used = new Set();
    for (const l of out) { if (l.dup || !l.bid || !l.qty) continue;
      const o = listLines.find(o => !used.has(o) && o.kindOf === 'roadway' && o.bid === l.bid && o.qty === l.qty && (!o.at || !l.at || touch(o.at, l.at)));
      if (o) { used.add(o); l.dup = `Already on the ${o.list}: ${o.name}`; } }
    return out;
  }
  const touch = (a, b) => a.pts.some(p => { const m = b.pts.filter(q => q.a === p.a).map(q => q.sta), n = a.pts.filter(q => q.a === p.a).map(q => q.sta); return m.length && Math.min(...m) - 100 <= Math.max(...n) && Math.max(...m) + 100 >= Math.min(...n); });
  function itemPlace(it, items) {
    if (it.kind !== 'conduit') return it.sta == null ? null : { pts: [{ a: lab(it.align), sta: it.sta }], range: false };
    const end = (id, txt) => { const e = (id && items.find(i => i.id === id)) || D().findEndpoint(items, D().endpointRef(txt), it.schedule); return e && e.sta != null ? { a: lab(e.align), sta: e.sta } : null; };
    const pts = [end(it.fromId, it.from), end(it.toId, it.to)].filter(Boolean);
    if (!pts.length) return it.sta == null ? null : { pts: [{ a: lab(it.align), sta: it.sta }], range: false };
    return { pts, range: pts.length === 2 && pts[0].a === pts[1].a && pts[0].sta !== pts[1].sta };
  }
  const lineId = (it, c) => ['I', it.id, c.component, c.unit].join('|');
  // bidOf(component, unit) -> { bidItem, description } or null; skip: components left out (directional drilling)
  // paid(item, component): the schedule it is counted under when that is another one ('' = here), see lib/overlap.js
  function schedLines(items, bidOf, skip, paid) {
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
          from: clean(it.from), to: clean(it.to), component: c.component, count: c.count, length: c.length, bid: b ? bidKey(b.bidItem) : '', bidDesc: b ? b.description || '' : '', unit: c.unit, qty: c.qty, ls: false, paid: paid ? paid(it, c.component) : '' });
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
  // The county a line is in: { c: 'LYON' or '', cross: [{ c, f }] or null }
  function countyOf(line, counties) {
    const all = Object.keys(counties || {}); if (all.length < 2) return { c: '', cross: null };
    const own = countiesIn(line.county)[0]; if (all.includes(own)) return { c: own, cross: null };
    if (!line.at) return { c: '', cross: null };
    const fit = all.map(c => ({ c, f: counties[c].ranges.length ? inside(line.at, counties[c].ranges) : 0 })).filter(x => x.f > 0.02).sort((a, b) => b.f - a.f);
    if (fit.length === 1 && fit[0].f >= 0.98) return { c: fit[0].c, cross: null };
    return { c: '', cross: fit.length > 1 && fit.reduce((s, x) => s + x.f, 0) > 0.9 ? fit : null };
  }
  // Same bid item, same place: the breakout for this type of work, if there is just one
  function byWork(line, set) {
    const w = lineWork(line), same = w ? set.filter(b => workOf(b.desc + ' ' + b.type) === w) : [];
    return same.length === 1 ? same[0] : null;
  }
  // Schedule and lighting / ITS lines go to the SLI breakouts when any of these is one
  function preferSli(line, set) { const s = lineWork(line) === 'sli' ? set.filter(b => workOf(b.desc + ' ' + b.type) === 'sli') : []; return s.length ? s : set; }
  // The breakout for a line, from its bid item, county, stations and type of work, in that order:
  //   { b: key or null, check: '' or what to look at, note: how it was told apart, why: why none was picked, cands: [breakout], split: [{ b, share }] or null,
  //     each: keys of the breakouts a lump sum goes to, 1 in each, or null }
  function propose(line, all, counties) {
    const cands = line.bid ? all.filter(b => b.items.has(line.bid)) : [];
    const none = (why, split) => ({ b: null, check: '', note: '', why, cands, split: split || null, each: null });
    const each = (bs, check) => ({ b: null, check: check || '', note: 'lump sum', why: `Lump sum in ${names(bs)}: 1 in each`, cands, split: null, each: bs.map(b => b.key) });
    const pick = (b, check, note) => ({ b: b.key, check: check || '', note: note || '', why: '', cands, split: null, each: null });
    if (!line.bid) return none('No bid item number yet');
    if (!cands.length) return none('Bid item is not in the AEB');
    const cty = countyOf(line, counties), sta = b => b.wide ? [] : b.ranges, inCounty = (b, c) => !b.counties.length || b.counties.includes(c);
    if (cands.length === 1) {
      const b = cands[0], f = line.at && sta(b).length ? inside(line.at, sta(b)) : 1;
      if (cty.c && !inCounty(b, cty.c)) return pick(b, `Only ${b.no} (${b.counties.join(', ')}) has this bid item, but this is in ${cty.c}`);
      return pick(b, f >= 0.98 ? '' : `Only ${b.no} has this bid item, but ${f > 0.02 ? 'part of this is' : 'this is'} outside its stations`);
    }
    if (line.struct) {               // a bridge: the breakout whose description names it
      const n = (line.struct.match(/\d{2,}[A-Z]*/) || [''])[0], hit = n ? cands.filter(b => new RegExp('(^|[^0-9])' + n + '(?![0-9])', 'i').test(b.desc + ' ' + b.type)) : [];
      if (hit.length === 1) return pick(hit[0]);
    }
    const perCounty = xs => xs.map(x => { const s = preferSli(line, cands.filter(b => inCounty(b, x.c))); return { b: s.length === 1 ? s[0] : byWork(line, s), f: x.f }; });
    const uniq = per => [...new Set(per.map(x => x.b))];
    if (cty.cross) {
      const per = perCounty(cty.cross);
      if (per.every(x => x.b && x.b === per[0].b)) return pick(per[0].b);
      if (line.ls && per.every(x => x.b)) return each(uniq(per));
      const sum = per.reduce((s, x) => s + x.f, 0), out = none(`Crosses from ${cty.cross.map(x => x.c).join(' to ')}: pick one or split it`, line.at.range && per.every(x => x.b) ? per.map(x => ({ b: x.b.key, share: x.f / sum })) : null);
      if (per.every(x => x.b)) out.cross = uniq(per).map(b => b.key);
      return out;
    }
    // a lump sum from one alignment to another, when the county of one of them isn't known
    if (line.ls && !cty.c && line.at && Object.keys(counties || {}).length > 1 && new Set(line.at.pts.map(p => p.a)).size > 1) {
      const per = perCounty(Object.keys(counties).map(c => ({ c, f: 0 })));
      if (per.every(x => x.b) && uniq(per).length > 1) return each(uniq(per), 'Lump sum given to every county: the county of one end isn\u2019t known');
    }
    const place = cty.c ? cands.filter(b => inCounty(b, cty.c)) : cands, set = preferSli(line, place);
    if (!set.length) return none(`This is in ${cty.c}, but ${names(cands)} are not`);
    if (set.length === 1 && set.length < place.length) {         // the one SLI breakout, whatever the stations of the others are
      const b = set[0], f = line.at && sta(b).length ? inside(line.at, sta(b)) : 1;
      return pick(b, f < 0.98 ? `${b.no} is the SLI breakout with this bid item, but ${f > 0.02 ? 'part of this is' : 'this is'} outside its stations`
        : !cty.c && b.counties.length && place.some(o => !o.counties.some(c => b.counties.includes(c))) ? `${b.no} is the only SLI breakout with this bid item, but the county of this isn\u2019t known` : '', 'SLI breakout');
    }
    if (set.length === 1) return pick(set[0], '', cty.c);
    // stations, when they say something
    let left = set;
    const withSta = set.filter(b => sta(b).length), open = set.filter(b => !sta(b).length);
    if (withSta.length && line.at) {
      const fit = withSta.map(b => ({ b, f: inside(line.at, sta(b)) })), full = fit.filter(x => x.f >= 0.98), part = fit.filter(x => x.f > 0.02 && x.f < 0.98);
      if (full.length === 1) return pick(full[0].b, open.length ? `${names(open)} also ha${open.length > 1 ? 've' : 's'} this bid item and ${open.length > 1 ? 'have' : 'has'} no stations` : '');
      if (full.length) left = full.map(x => x.b);
      else if (part.length > 1 && part.reduce((s, x) => s + x.f, 0) < 1.05) {
        if (line.ls) return each(part.map(x => x.b));
        part.forEach(x => { x.f = inside(line.at, x.b.ranges, 0); });
        const sum = part.reduce((s, x) => s + x.f, 0) || 1;
        return none(`Crosses ${names(part.map(x => x.b))}: pick one${line.at.range ? ' or split it' : ''}`, line.at.range ? part.map(x => ({ b: x.b.key, share: x.f / sum })) : null);
      }
      else if (part.length > 1) left = part.map(x => x.b);
      else if (part.length === 1) return open.length ? none(`Partly inside ${part[0].b.no}; ${names(open)} ha${open.length > 1 ? 've' : 's'} no stations`) : pick(part[0].b, `Only ${Math.round(part[0].f * 100)}% of this is inside the stations of ${part[0].b.no}`);
      else if (open.length === 1) return pick(open[0], `Outside the stations of ${names(withSta)}; ${open[0].no} has no stations`);
      else if (!open.length) return none(`Outside the stations of ${names(withSta)}`);
      else left = open;
    }
    const w = byWork(line, left);
    if (w) return pick(w, '', 'type of work');
    const kin = left.filter(b => workOf(b.desc + ' ' + b.type) === lineWork(line)); if (kin.length > 1) left = kin;
    if (!cty.c && Object.keys(counties || {}).length > 1 && new Set(left.map(b => b.counties.join())).size > 1) return none(`Fits ${names(left)}: ${line.at ? 'the plans don\u2019t say which county this station is in' : 'no station or county on the plans'}`);
    if (!line.at && withSta.length) return none(`No station on the plans, and ${names(left)} have this bid item`);
    const out = none(`Fits ${names(left)}: same bid item${cty.c ? ', same county' : ''}${withSta.length ? ', same stations' : ''}`);
    out.left = left.map(b => b.key); return out;
  }

  // What a line is assigned to now: { parts: [{ b: breakout, q }], how: 'hand' | 'auto' | '', notPaid, check, p: proposal }
  function resolve(line, ctx) {
    const p = propose(line, ctx.breakouts, ctx.counties), g = ctx.guess.length && !countiesIn(line.county).length && line.at && ctx.guess.find(x => line.at.pts.some(q => q.a === x.a)), saved = ctx.rec.set[line.id];
    if (line.dup && !saved) return { parts: [], how: 'auto', notPaid: true, check: line.dupCheck || '', p };
    if (g && !p.check && (p.b || p.each)) {      // the pick hangs on a county that was guessed
      const q = propose(line, ctx.breakouts, ctx.sure);
      if (q.b !== p.b || String(q.each) !== String(p.each) || q.check) p.check = `"${g.a}" is taken to be in ${g.c}. Check it under Breakouts, counties and stations`;
    }
    if (saved) {
      const parts = saved.map(s => ({ b: byKey(ctx.breakouts, s.b), q: s.q }));
      if (parts.every(x => x.b)) {
        let check = '';
        if (line.ls) parts.forEach(x => { x.q = 1; });      // a lump sum is 1 in every breakout, never shared out
        else if (parts.length > 1) { const sum = round(parts.reduce((s, x) => s + (+x.q || 0), 0)); if (line.qty != null && Math.abs(sum - line.qty) > 0.005) check = `The split adds up to ${sum}, the plans say ${line.qty}`; }
        else if (parts.length) parts[0].q = line.qty;
        if (!check && line.bid) { const no = parts.filter(x => !x.b.items.has(line.bid)); if (no.length) check = `This bid item is not in ${names(no.map(x => x.b))} of the AEB`; }
        return { parts, how: 'hand', notPaid: !saved.length, check, p };
      }
      return { parts: [], how: '', notPaid: false, check: '', p: { ...p, why: 'Its breakout is no longer in the AEB' } };
    }
    if (ctx.rec.mode === 'auto' && p.each) return { parts: p.each.map(k => ({ b: byKey(ctx.breakouts, k), q: 1 })), how: 'auto', notPaid: false, check: p.check, p };
    if (ctx.rec.mode === 'auto' && p.b) return { parts: [{ b: byKey(ctx.breakouts, p.b), q: line.qty }], how: 'auto', notPaid: false, check: p.check, p };
    return { parts: [], how: '', notPaid: false, check: '', p };
  }
  // One note can hold a bid item's whole quantity for several breakouts. When what the AEB still has open in those
  // breakouts adds up to it, those are the shares.
  function fromAeb(line, r, ctx) {
    const p = r.p, one = line.at && !line.at.range && new Set(line.at.pts.map(x => x.a + x.sta)).size === 1;
    if (r.how || r.notPaid || line.ls || line.paid || !line.bid || !(line.qty > 0) || p.cands.length < 2 || one) return null;
    const used = new Map();
    for (const l of ctx.lines) { if (l === line || l.src !== line.src || l.bid !== line.bid || l.paid) continue;
      const o = ctx.res.get(l.id); if (o.notPaid) continue; if (!o.how) return null;                // another one is open too: can't tell
      for (const x of o.parts) used.set(x.b.key, (used.get(x.b.key) || 0) + (+x.q || 0)); }
    const tol = Math.max(0.01, line.qty * 0.005), open = bs => bs.map(b => ({ b: b.key, q: round(b.items.get(line.bid).qty - (used.get(b.key) || 0)) })).filter(x => x.q > tol);
    for (const bs of [p.cross && p.cross.length > 1 ? p.cands.filter(b => p.cross.includes(b.key)) : null, p.cands]) {
      const xs = bs ? open(bs) : [], sum = xs.reduce((s, x) => s + x.q, 0);
      if (xs.length < 2 || Math.abs(sum - line.qty) > tol) continue;
      xs[xs.length - 1].q = round(line.qty - xs.slice(0, -1).reduce((s, x) => s + x.q, 0));
      return xs;
    }
    return null;
  }
  // The summary sheets give each stretch of road under its own heading, and two breakouts of a county can share the work.
  // The headings whose quantities add up to what the AEB has in a breakout are its; the rest are the other one's. Items
  // that don't add up follow the headings of those that did, to be checked.
  function byHeading(ctx) {
    const sets = new Map(), learned = new Map(), late = [];
    for (const l of ctx.lines) { if (!l.sum || !l.bid) continue; const r = ctx.res.get(l.id); if (r.how || !r.p.left || r.p.left.length !== 2) continue;
      const k = l.bid + '|' + r.p.left.join('|') + '|' + l.cty; if (!sets.has(k)) sets.set(k, { bid: l.bid, left: r.p.left, cty: l.cty, heads: new Map() });
      const h = sets.get(k).heads, g = l.grp || l.desc; if (!h.has(g)) h.set(g, []); h.get(g).push(l); }
    const give = (l, key, note, check) => { const r = ctx.res.get(l.id), b = byKey(ctx.breakouts, key); Object.assign(r.p, { b: key, note, check: check || '', why: '' });
      if (ctx.rec.mode === 'auto') Object.assign(r, { parts: [{ b, q: l.qty }], how: 'auto', check: check || '' }); };
    for (const s of sets.values()) {
      const hs = [...s.heads].map(([g, ls]) => ({ g, ls, q: ls.reduce((t, l) => t + l.qty, 0) })), all = hs.reduce((t, h) => t + h.q, 0);
      const need = s.left.map(k => { let q = byKey(ctx.breakouts, k).items.get(s.bid).qty; for (const l of ctx.lines) if (l.src === 'struct' && l.bid === s.bid) for (const p of ctx.res.get(l.id).parts) if (p.b.key === k) q -= +p.q || 0; return q; });
      const hits = []; if (hs.length <= 14) for (let m = 1; m < (1 << hs.length) - 1; m++) {
        let q = 0, n = 0; for (let i = 0; i < hs.length; i++) if (m >> i & 1) { q += hs[i].q; n++; }
        for (const j of [0, 1]) if (need[j] > 0 && Math.abs(q - need[j]) <= 1) { const rest = Math.abs(all - q - need[1 - j]) <= 1.5; if (rest || n === 1) hits.push({ m, j, n, rest }); }
      }
      // adds up on both sides is one answer seen from each side; one heading alone counts when nothing better does
      const best = hits.some(h => h.rest) ? hits.filter(h => h.rest) : hits, one = new Set(best.map(h => h.j ? h.m : (1 << hs.length) - 1 - h.m)); if (one.size !== 1) { late.push(s); continue; }
      const mask = [...one][0], sure = best[0].rest;
      hs.forEach((h, i) => { const key = s.left[mask >> i & 1], hit = sure || key === s.left[best[0].j];
        { const k = s.cty + '|' + h.g; if (!learned.has(k)) learned.set(k, new Set()); learned.get(k).add(key); }
        for (const l of h.ls) give(l, key, 'adds up by heading', hit ? '' : `${names([byKey(ctx.breakouts, s.left[best[0].j])])} adds up without this heading, so it is taken to be in ${byKey(ctx.breakouts, key).no}`); });
    }
    // headings known from other items stay put; one of the others can make a breakout add up
    const left = (key, bid) => { let q = byKey(ctx.breakouts, key).items.get(bid).qty; for (const l of ctx.lines) if (l.src === 'struct' && l.bid === bid) for (const p of ctx.res.get(l.id).parts) if (p.b.key === key) q -= +p.q || 0; return q; };
    for (const s of late) { const to = g => learned.get(s.cty + '|' + g) || new Set(), sum = ls => ls.reduce((t, l) => t + l.qty, 0), free = [...s.heads].filter(([g]) => to(g).size !== 1), hits = [];
      if (free.length && free.length <= 6) s.left.forEach((key, j) => { const need = left(key, s.bid) - [...s.heads].filter(([g]) => to(g).size === 1 && to(g).has(key)).reduce((t, [, ls]) => t + sum(ls), 0);
        for (let m = 1; m < (1 << free.length); m++) if (Math.abs(free.reduce((t, [, ls], i) => t + (m >> i & 1 ? sum(ls) : 0), 0) - need) <= 1) hits.push([key, m]); });
      if (hits.length === 1) { const [key, m] = hits[0], b = byKey(ctx.breakouts, key), other = s.left.find(k => k !== key);
        for (const [g, ls] of s.heads) { const f = free.findIndex(x => x[0] === g), mine = f >= 0 ? m >> f & 1 : to(g).has(key);
          for (const l of ls) give(l, mine ? key : other, 'adds up by heading', mine ? '' : `${b.no} adds up without this heading, so it is taken to be in ${byKey(ctx.breakouts, other).no}`); }
        s.done = true; } }
    for (const s of late) if (!s.done) for (const [g, ls] of s.heads) { const to = [...(learned.get(s.cty + '|' + g) || [])], key = to.length === 1 && s.left.includes(to[0]) ? to[0] : '';
      for (const l of ls) if (key) give(l, key, 'same heading', `The quantities don\u2019t say which of ${names(s.left.map(k => byKey(ctx.breakouts, k)))} this is. Other items under this heading are in ${byKey(ctx.breakouts, key).no}`);
        else if (to.length > 1) ctx.res.get(l.id).p.why += '. Other items under this heading are in both'; }
  }
  // Structure list notes that fit several breakouts, when just one of those has AEB quantity left for them
  function lastOpen(ctx) {
    const by = new Map();
    for (const l of ctx.lines) { if (l.src !== 'struct' || l.ls || !(l.qty > 0)) continue; const r = ctx.res.get(l.id); if (r.how || !r.p.left) continue; if (!by.has(l.bid)) by.set(l.bid, []); by.get(l.bid).push(l); }
    for (const [bid, ls] of by) {
      const left = ctx.res.get(ls[0].id).p.left; if (ls.some(l => String(ctx.res.get(l.id).p.left) !== String(left))) continue;
      const used = k => ctx.lines.reduce((s, l) => l.src === 'struct' && l.bid === bid ? s + ctx.res.get(l.id).parts.reduce((t, p) => t + (p.b.key === k ? +p.q || 0 : 0), 0) : s, 0);
      const room = left.map(k => ({ k, q: byKey(ctx.breakouts, k).items.get(bid).qty - used(k), used: used(k) })), sum = ls.reduce((s, l) => s + l.qty, 0), fits = room.filter(x => x.q >= sum - 1), full = room.filter(x => x.used > 0 && Math.abs(x.q) <= 1);
      if (fits.length !== 1 || full.length !== room.length - 1) continue;
      const b = byKey(ctx.breakouts, fits[0].k), check = `Taken to be in ${b.no}: ${names(full.map(x => byKey(ctx.breakouts, x.k)))} already add${full.length > 1 ? '' : 's'} up without it`;
      for (const l of ls) { const r = ctx.res.get(l.id); Object.assign(r.p, { b: b.key, note: 'quantity left', check, why: '' }); if (ctx.rec.mode === 'auto') Object.assign(r, { parts: [{ b, q: l.qty }], how: 'auto', check }); }
    }
  }
  function resolveAll(ctx) {
    ctx.res = new Map(ctx.lines.map(l => [l.id, resolve(l, ctx)]));
    byHeading(ctx); lastOpen(ctx);
    const hits = ctx.lines.map(l => [l, fromAeb(l, ctx.res.get(l.id), ctx)]).filter(x => x[1]);
    for (const [l, xs] of hits) {
      const r = ctx.res.get(l.id); r.p.shares = xs; r.p.why = 'The AEB quantities of these breakouts add up to this line';
      if (ctx.rec.mode === 'auto') Object.assign(r, { parts: xs.map(x => ({ b: byKey(ctx.breakouts, x.b), q: x.q })), how: 'auto' });
    }
    return ctx.res;
  }

  // ── Project ──
  async function load(projectId) {
    const [rec0, contracts, sl, items, conf] = await Promise.all([root.ftGetBreakouts(projectId), root.ftGetBidContractsForProject(projectId).catch(() => []), root.ftGetStructureLists(projectId).catch(() => null),
      root.ftGetScheduleItems(projectId).catch(() => []), root.ftGetSetting('ftSliExport', null)]);
    const A = root.FTAlign, aligns = !A ? [] : (await A.getForProject(projectId).catch(() => [])).flatMap(a => { try { const x = A.convertAlign(a, 'usft'); x.poly = A.buildPolyline(x, 'usft'); return [x]; } catch (e) { return []; } });
    const rec = Object.assign({ projectId, mode: 'auto' }, rec0, { projectId });
    rec.ranges = rec.ranges || {}; rec.county = rec.county || {}; rec.counties = rec.counties || {}; rec.aligns = rec.aligns || {}; rec.lines = rec.lines || {}; rec.set = rec.set || {}; if (!MODES.includes(rec.mode)) rec.mode = 'auto';
    const ctx = { projectId, rec, contracts, items, conf: conf || {}, aligns, lists: (sl && sl.lists) || [], sums: (sl && sl.sums) || [], bidItems: X().bidItemsOf(contracts) };
    return rebuild(ctx);
  }
  const isLS = u => /^(LS|L\.S\.|LUMP( SUM)?|LSUM)$/i.test(clean(u));
  // Bid item of a schedule component or a summary sheet column (sum): the one picked, else matched by name
  function bidFor(ctx, c, u, sum) {
    if (!sum) return X().bidFor(c, u, ctx.bidItems, ctx.conf, ctx.projectId);
    if (c in (((ctx.conf || {}).maps || {})[ctx.projectId] || {})) return X().bidFor(c, u, ctx.bidItems, ctx.conf, ctx.projectId);
    const b = root.FTSums && root.FTSums.bidFor(c, ctx.bidItems, u); return b ? { bidItem: b.bidItem, description: b.description, how: 'auto' } : null;
  }
  function rebuild(ctx) {
    ctx.breakouts = breakouts(ctx.contracts, ctx.rec);
    const skip = (ctx.conf.dd || {})[ctx.projectId] === false ? ['DIRECTIONAL DRILL'] : [];
    // items on more than one schedule: each is counted once
    const O = root.FTOverlap; ctx.overlaps = O ? O.state(O.find(ctx.items), ctx.rec.paid) : [];
    const own = structLines(ctx.lists);
    ctx.lines = own.concat(sumLines(ctx.sums, own, (c, u) => bidFor(ctx, c, u, true)), schedLines(ctx.items, (c, u) => bidFor(ctx, c, u), skip, O && O.skipped(ctx.overlaps)));
    const lump = new Set(ctx.breakouts.flatMap(b => [...b.items.values()].filter(i => isLS(i.unit)).map(i => i.key)));
    for (const l of ctx.lines) if (l.ls || isLS(l.unit) || lump.has(l.bid)) { l.ls = true; l.planQty = l.qty; l.qty = 1; }
    const found = []; ctx.counties = countyRanges(ctx.breakouts, ctx.lines, ctx.rec, found);
    ctx.ctyLines = countyLines(found, ctx.breakouts, ctx.rec);
    ctx.guess = placeAligns(ctx.counties, ctx.breakouts, ctx.lines, ctx.rec, ctx.aligns);
    ctx.sure = Object.fromEntries(Object.entries(ctx.counties).map(([c, o]) => [c, { ...o, ranges: o.ranges.filter(r => !ctx.guess.some(g => g.a === r.a && g.c === c)) }]));
    for (const l of ctx.lines) l.cty = countiesIn(l.county)[0] || countyOf(l, ctx.counties).c;
    resolveAll(ctx); return ctx;
  }
  // ── Schedule lines with no new quantity ──
  // Existing items have no quantity, so no bid item to go by: they take the breakout of the schedule lines above and
  // below (Bailey, 2026-12-24). The nearest line on each side that has one counts, in the order of the exported tab.
  // Both sides the same single breakout: that one. Anything else is asked, and the answer is kept in rec.set under
  // quietId(item). An answer counts as a line with a breakout for the lines next to it.
  // -> [{ id, item, tab, how: 'near' | 'hand' | '', none, parts: [breakout], above, below: { number, bs } | null, why }]
  const quietId = it => 'N|' + it.id;
  function quietLines(ctx) {
    const out = []; if (!ctx.breakouts.length) return out;
    const by = new Map();
    for (const l of ctx.lines) if (l.src === 'sched') { const id = l.group.slice(2); if (!by.has(id)) by.set(id, []); by.get(id).push(l); }
    for (const d of X().DISCIPLINES) for (const [tab, list] of X().rowsFor(ctx.items, d)) {
      const rows = list.map(it => {
        // a signal pole's heads are on its line
        const heads = it.kind === 'signalpole' ? ctx.items.filter(h => h.kind === 'head' && h.schedule === d && (h.parentId === it.id || (!h.parentId && h.parentNo === it.itemNo))) : [];
        const ls = [it, ...heads].flatMap(x => by.get(x.id) || []), hand = ls.length ? null : ctx.rec.set[quietId(it)];
        const keys = ls.length ? ls.flatMap(l => ctx.res.get(l.id).parts.map(p => p.b.key)) : (hand || []).map(p => p.b);
        return { it, quiet: !ls.length, hand, bs: [...new Set(keys)].map(k => byKey(ctx.breakouts, k)).filter(Boolean).sort((a, b) => natCmp(a.no, b.no)) };
      });
      rows.forEach((r, i) => {
        if (!r.quiet) return;
        const side = o => o ? { number: String(o.it.itemNo || ''), bs: o.bs } : null, above = side(rows.slice(0, i).reverse().find(o => o.bs.length)), below = side(rows.slice(i + 1).find(o => o.bs.length));
        const q = { id: quietId(r.it), item: r.it, tab, how: '', none: false, parts: [], above, below, why: '' };
        if (r.hand && (r.bs.length || !r.hand.length)) Object.assign(q, { how: 'hand', none: !r.hand.length, parts: r.bs });
        else if (above && below && above.bs.length === 1 && below.bs.length === 1 && above.bs[0] === below.bs[0]) Object.assign(q, { how: 'near', parts: above.bs });
        else q.why = !above && !below ? 'No line in this schedule has a breakout yet' : !above ? 'No line above it has a breakout' : !below ? 'No line below it has a breakout' : above.bs.length === 1 && below.bs.length === 1 ? 'The lines above and below are in different breakouts' : 'The lines above and below are in more than one breakout';
        out.push(q);
      });
    }
    return out;
  }
  const assign = (ctx, ids, parts) => { for (const id of ids) { if (parts) ctx.rec.set[id] = parts; else delete ctx.rec.set[id]; } resolveAll(ctx); };
  // Keep the automatic picks as they are now, so later range changes don't move them
  function lock(ctx, ids) { for (const l of ctx.lines) { const r = ctx.res.get(l.id); if ((!ids || ids.includes(l.id)) && r.how === 'auto') ctx.rec.set[l.id] = r.parts.map(p => r.parts.length > 1 ? { b: p.b.key, q: p.q } : { b: p.b.key }); } resolveAll(ctx); }
  // Stations covered by the lines now in a breakout, one range per alignment (to correct the AEB's stations from the plans)
  function rangeFromLines(ctx, key) {
    const by = new Map();
    for (const l of ctx.lines) if (l.at && ctx.res.get(l.id).parts.some(p => p.b.key === key)) for (const p of l.at.pts) { const o = by.get(p.a) || { a: p.a, f: Infinity, t: -Infinity }; o.f = Math.min(o.f, p.sta); o.t = Math.max(o.t, p.sta); by.set(p.a, o); }
    return [...by.values()];
  }

  // ── Excel export ──
  // One flat table per tab, headers in row 1, the same columns every time (new ones only at the end). See the export guide.
  const COLS = {
    breakouts: ['Contract', 'Breakout', 'Breakout Description', 'Construction Type', 'AEB From Station', 'AEB To Station', 'Alignment', 'From Station', 'To Station', 'From (ft)', 'To (ft)', 'Stations Edited', 'County'],
    struct: ['Contract', 'Breakout', 'Breakout Description', 'Bid Item', 'Bid Description', 'Unit', 'Quantity', 'Assigned By', 'Check', 'Split', 'List', 'County', 'Plan Sheet', 'Group', 'Note', 'Description', 'Station', 'Offset', 'Alignment', 'From (ft)', 'To (ft)', 'Line ID'],
    sched: ['Contract', 'Breakout', 'Breakout Description', 'Bid Item', 'Bid Description', 'Unit', 'Quantity', 'Assigned By', 'Check', 'Split', 'Discipline', 'Schedule', 'Kind', 'Plan Sheet', 'Number', 'Parent Number', 'Component', 'Count', 'Length (LF)', 'Type', 'From', 'To', 'Station', 'Offset', 'Alignment', 'From (ft)', 'To (ft)', 'County', 'Line ID', 'Notes'],
    totals: ['Contract', 'Breakout', 'Breakout Description', 'Bid Item', 'Bid Description', 'Unit', 'AEB Quantity', 'Structure List Quantity', 'Schedule Quantity', 'Check', 'Unit Price'],
    sheetTotals: ['Contract', 'Breakout', 'Bid Item', 'Bid Description', 'Unit', 'Total', 'Use Total', 'Check', 'List', 'County', 'Plan Sheet', 'Label', 'AEB Quantity (Breakouts Listed)', 'Unit Price'],
  };
  const NO_BREAKOUT = '#fef3c7';
  // The TOTAL and USE TOTAL rows printed on the structure lists, one row per total and bid item. Breakout: where the notes under
  // that total went ("03, 05" when there are several). They repeat the notes, so nothing here is counted anywhere else.
  function sheetTotals(ctx) {
    const out = [], val = v => v === undefined ? '' : v === 'LS' ? 1 : v;
    for (const L of ctx.lists) for (const t of L.totals || []) {
      const cs = countiesIn(t.scope || t.county), q = t.q || {}, use = t.use || {};
      for (const it of L.items) {
        if (q[it.key] === undefined && use[it.key] === undefined) continue;
        const under = ctx.lines.filter(l => l.src === 'struct' && !l.sum && l.list === L.label && l.bid === it.key && (!cs.length || cs.includes(l.cty)));
        const bs = [...new Map(under.flatMap(l => ctx.res.get(l.id).parts.map(p => [p.b.key, p.b]))).values()].sort((a, b) => natCmp(a.no, b.no));
        const off = (t.off || {})[it.key];
        // the AEB's quantity in the breakouts named on this row only, never the whole project's
        const aeb = bs.map(b => b.items.get(it.key)).filter(Boolean), ps = [...new Set((aeb.length ? aeb : ctx.breakouts.map(b => b.items.get(it.key)).filter(Boolean)).map(i => i.price))];
        out.push({ contract: [...new Set(bs.map(b => b.contract))].join(', '), no: bs.map(b => b.no).join(', '), key: it.key, desc: it.desc, ls: q[it.key] === 'LS' || use[it.key] === 'LS' || isLS(it.unit), unit: it.unit, total: val(q[it.key]), use: val(use[it.key]),
          check: off === undefined ? '' : off === null ? 'Doesn\u2019t match the notes read' : `The notes read add up to ${off}`, list: L.label, county: t.scope || t.county || '', sheet: t.sheet || '', label: t.label || '',
          aeb: !aeb.length ? '' : aeb.some(i => isLS(i.unit)) ? 1 : round(aeb.reduce((s, i) => s + i.qty, 0)), 
          // lump sums have their own price in each breakout: listed in the order of the Breakout column
          price: ps.length === 1 ? ps[0] ?? '' : aeb.length ? bs.map(b => (b.items.get(it.key) || {}).price ?? '\u2013').join(', ') : '' });
      }
    }
    return out;
  }
  function sheets(ctx, meta) {
    const aebItem = (b, k) => b && b.items.get(k), any = new Map();
    for (const b of ctx.breakouts) for (const [k, i] of b.items) if (!any.has(k)) any.set(k, i);
    const num = k => k ? +k : '';
    const notes = root.FTOverlap ? root.FTOverlap.noteOf(ctx.items, ctx.rec.paid) : () => '', byId = new Map(ctx.items.map(i => ['I|' + i.id, i])), note = l => notes(byId.get(l.group));
    const rowsOf = (src, tail) => {
      const out = [];
      for (const l of ctx.lines) {
        if (l.src !== src) continue;
        const r = ctx.res.get(l.id), parts = r.parts.length ? r.parts : [{ b: null, q: l.qty }];
        const as = l.at ? [...new Set(l.at.pts.map(p => p.a).filter(Boolean))].join(', ') : '', st = l.at ? l.at.pts.map(p => p.sta) : [];
        parts.forEach((p, i) => {
          const it = aebItem(p.b, l.bid) || any.get(l.bid) || {};
          const how = r.notPaid ? 'Not paid' : r.how === 'hand' ? 'Hand' : r.how === 'auto' ? 'Auto' : '';
          const check = r.how ? r.check || (r.notPaid && l.dup) : r.p.why;
          const lead = [p.b ? p.b.contract : '', p.b ? { v: p.b.no, bold: true } : r.notPaid ? '' : { v: '', fill: NO_BREAKOUT }, p.b ? p.b.desc : '', num(l.bid), it.desc || l.bidDesc, l.ls ? 'LS' : l.unit || it.unit || '', p.q ?? '', how,
            check ? (r.check || !r.how ? { v: check, fill: NO_BREAKOUT } : check) : '', parts.length > 1 ? `${i + 1} of ${parts.length}` : ''];
          out.push(lead.concat(tail(l), [as, st.length ? Math.min(...st) : '', st.length ? Math.max(...st) : ''], src === 'sched' ? [l.cty] : [], [l.id], src === 'sched' ? [note(l)] : []));
        });
      }
      return out;
    };
    const st = rowsOf('struct', l => [l.list, l.cty || l.county, l.sheet, l.grp, l.struct || l.number, l.desc, l.sta, l.off]);
    const sc = rowsOf('sched', l => [l.list, l.tab, l.kind, l.sheet, l.number, l.parent, l.component, l.count, l.length ?? '', l.from || l.to ? '' : l.desc, l.from, l.to, l.sta, l.off]);
    const bk = [];
    for (const b of ctx.breakouts) for (const r of b.ranges.length && !b.wide ? b.ranges : [null])   // blank = stations not used to pick; no To = to the end
      bk.push([b.contract, { v: b.no, bold: true }, b.desc, b.type, b.from, b.to, r ? r.a : '', r ? fmtSta(r.f) : '', r && r.t < FAR ? fmtSta(r.t) : '', r ? r.f : '', r && r.t < FAR ? r.t : '', b.edited ? 'X' : '', b.counties.join(', ')]);
    const chk = new Map(verify(ctx).flatMap(v => v.rows.map(x => [x.t.b.key + '|' + v.key, x])));
    const tot = totals(ctx).map(t => [t.b.contract, { v: t.b.no, bold: true }, t.b.desc, num(t.key), t.desc, t.unit, t.aeb ?? '', t.struct ?? '', t.sched ?? '', (x => !x ? '' : x.ok ? x.text : { v: x.text, fill: NO_BREAKOUT })(chk.get(t.b.key + '|' + t.key)), (t.b.items.get(t.key) || {}).price ?? '']);
    const sht = sheetTotals(ctx).map(t => [t.contract, t.no ? { v: t.no, bold: true } : '', /^\d+$/.test(t.key) ? +t.key : '', (any.get(t.key) || {}).desc || t.desc, t.ls ? 'LS' : t.unit, t.total, t.use, t.check ? { v: t.check, fill: NO_BREAKOUT } : '', t.list, t.county, t.sheet, t.label, t.aeb, t.price]);
    const c = count(ctx);
    const info = [['Field', 'Value'], ['Format', FORMAT], ['Project', (meta && meta.project) || ''], ['Contract No.', (meta && meta.contractNo) || ''], ['NDOT EA', (meta && meta.ea) || ''], ['Exported', (meta && meta.at) || new Date().toLocaleString()],
      ['Assignment Mode', { auto: 'Automatic', suggest: 'Suggest', manual: 'Manual' }[ctx.rec.mode]], ['Lines', c.all], ['Lines without a breakout', c.none], ['Lines to check', c.check], ['Structure List Rows', st.length], ['Schedule Rows', sc.length],
      ['Tabs', 'INFO, BREAKOUTS, STRUCTURE LISTS, SCHEDULES, TOTALS, SHEET TOTALS']];
    return [
      { name: 'INFO', rows: info, widths: [28, 50] },
      { name: 'BREAKOUTS', rows: [COLS.breakouts].concat(bk), widths: [11, 10, 40, 20, 18, 18, 11, 12, 12, 11, 11, 10, 14] },
      { name: 'STRUCTURE LISTS', rows: [COLS.struct].concat(st), widths: [11, 10, 30, 11, 38, 8, 11, 10, 34, 8, 26, 14, 8, 12, 9, 45, 30, 16, 11, 11, 11, 40] },
      { name: 'SCHEDULES', rows: [COLS.sched].concat(sc), widths: [11, 10, 30, 11, 38, 8, 11, 10, 34, 8, 11, 28, 15, 8, 11, 10, 26, 8, 10, 18, 20, 20, 26, 12, 11, 11, 11, 12, 40, 40] },
      { name: 'TOTALS', rows: [COLS.totals].concat(tot), widths: [11, 10, 34, 11, 42, 8, 13, 13, 13, 34, 12] },
      { name: 'SHEET TOTALS', rows: [COLS.sheetTotals].concat(sht), widths: [11, 10, 11, 42, 8, 11, 11, 30, 28, 14, 10, 24, 30, 12] },
    ];
  }
  // The SLI structure list and its sheet totals, for the SLI schedule files (FTSli.sheets): the same columns as in the breakout workbook
  function sliTabs(ctx) {
    const own = new Set(ctx.lists.filter(L => L.kind === 'lighting').map(L => L.label)), all = sheets(ctx, {});
    return [['STRUCTURE LISTS', 'SLI STRUCTURE LIST', COLS.struct], ['SHEET TOTALS', 'SLI SHEET TOTALS', COLS.sheetTotals]].map(([from, name, cols]) => {
      const s = all.find(x => x.name === from), i = cols.indexOf('List');
      return { ...s, name, rows: [cols].concat(s.rows.slice(1).filter(r => own.has(r[i]))) };
    });
  }
  // Do the quantities assigned to each breakout add up to the AEB's? For every bid item on the plans:
  //   { key, desc, unit, open: lines not assigned yet, status, rows: [{ t: totals row, val, diff: val - AEB, ok, text }] }
  // status: 'ok'; 'moved' (the item's total is right, its breakouts are not); 'plus' (the AEB is the
  // plans plus 10%, as on many cable and conduit items); 'part' (right where it is on the plans' lists,
  // but other breakouts have it too); 'off'; 'none' (not in the AEB).
  // The structure lists are compared when they have the item, else the schedules: both can hold the same work.
  const num2 = v => (Math.round(v * 100) / 100).toLocaleString('en-US');
  function verify(ctx) {
    const by = new Map(), open = new Map(), src = new Map();
    for (const t of totals(ctx)) { if (!by.has(t.key)) by.set(t.key, []); by.get(t.key).push(t); }
    for (const l of ctx.lines) { if (!l.bid || l.paid) continue; const r = ctx.res.get(l.id); if (r.notPaid) continue;
      if (src.get(l.bid) !== 'struct') src.set(l.bid, l.src); if (!r.how) open.set(l.bid, (open.get(l.bid) || 0) + 1); }
    const close = (val, aeb, unit) => Math.abs(val - aeb) <= Math.max(0.01, unit === 'EACH' ? 0 : 0.005 * aeb, aeb % 1 === 0 && val % 1 ? 1 : 0);   // the AEB rounds to whole units
    const out = [];
    for (const [key, from] of src) {
      const ts = by.get(key) || [], inAeb = ts.some(t => t.aeb != null), first = ts[0] || {}, n = open.get(key) || 0, l = ctx.lines.find(x => x.bid === key);
      const rows = ts.map(t => {
        const val = t[from] || 0, aeb = t.aeb || 0, diff = round(val - aeb), ok = t.aeb != null && close(val, aeb, t.unit), pct = aeb ? Math.round(Math.abs(diff) / aeb * 100) : 0;
        return { t, val, diff, ok, src: from, plus: aeb > val && val >= 20 && t.unit !== 'EACH' && !ok && Math.abs(aeb - val * 1.1) <= Math.max(1.1, 0.005 * aeb), text: t.aeb == null ? 'Not in this breakout of the AEB' : ok ? 'Adds up' : !val ? `Not on the ${from === 'struct' ? 'structure lists' : 'schedules'}: the AEB has ${num2(aeb)}` : `${num2(Math.abs(diff))} ${diff > 0 ? 'more than' : 'less than'} the AEB${pct ? ` (${pct}%)` : ''}` };
      });
      const sum = k => rows.reduce((s, x) => s + (k === 'a' ? x.t.aeb || 0 : x.val), 0);
      out.push({ key, desc: first.desc || (l && l.bidDesc) || '', unit: first.unit || (l && l.unit) || '', open: n, rows, src: from,
        status: !inAeb ? 'none' : rows.every(x => x.ok) ? 'ok' : !n && rows.every(x => x.ok || x.plus) ? 'plus' : !n && !(l && l.ls) && Math.abs(sum('v') - sum('a')) <= Math.max(1, sum('a') * 0.001) ? 'moved' : !n && rows.every(x => x.ok || !x.val) ? 'part' : 'off' });
    }
    return out.sort((a, b) => natCmp(a.key, b.key));
  }
  // Per breakout and bid item: AEB quantity, and what the structure lists and the schedules put there. The lighting & ITS
  // structure list and the schedules can both hold the same work, so the two are kept apart and never added together.
  function totals(ctx) {
    const m = new Map(), get = (b, k, l) => { const id = b.key + '||' + k; if (!m.has(id)) { const i = b.items.get(k); m.set(id, { b, key: k, desc: i ? i.desc : l ? l.bidDesc : '', unit: i ? i.unit : l ? l.unit : '', aeb: i ? i.qty : null, struct: null, sched: null }); } return m.get(id); };
    for (const b of ctx.breakouts) for (const k of b.items.keys()) get(b, k);
    for (const l of ctx.lines) for (const p of ctx.res.get(l.id).parts) { if (!l.bid || l.paid) continue; const t = get(p.b, l.bid, l); t[l.src] = l.ls ? 1 : round((t[l.src] || 0) + (+p.q || 0)); }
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

  root.FTBreak = { FORMAT, MODES, COLS, parseStation, aebRange, rangeText, fmtSta, breakouts, structLines, sumLines, schedLines, bidFor, inside, propose, resolve, resolveAll, countiesIn, workOf, FAR, load, rebuild, setCountyLine, assign, lock, rangeFromLines, sheets, sheetTotals, sliTabs, quietLines, quietId, totals, verify, count, partsOf, placeText, natCmp, bidKey };
})(typeof window !== 'undefined' ? window : globalThis);
