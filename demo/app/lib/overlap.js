/* Field Tools - items that are on more than one SLI schedule (window.FTOverlap).
   A pull box or service pedestal can be listed on the Lighting, Signal and ITS schedules at once, under a different number on each.
   The files for the tracker keep it on every schedule and say so in the Notes column. In the app its quantity is counted once,
   under the schedule it is paid under: suggested from the plan notes (lib/plannotes.js), picked by the user when they don't tell.

   FTOverlap.find(items)              -> groups [{ id, kind, items: [one per schedule], types: false when the types differ,
                                        unsure: matched without an offset the reader wasn't sure of }]
   FTOverlap.named(text)              the schedule a note says something is paid under: 'Signal' | 'Lighting' | 'ITS' | ''
   FTOverlap.suggest(group)           -> { sch, why } from the plan notes; sch '' when they don't settle it
   FTOverlap.state(groups, picks)     picks: rec.paid of the breakouts record { groupId: schedule | '!each' (separate items) }
                                      -> groups with { paid, how: 'hand' | 'note' | '', each, count: more than one of them has a quantity }
   FTOverlap.skipped(groups)          -> (item, component) => schedule it is counted under instead, or ''
   FTOverlap.noteOf(items, picks)     -> item => 'Also on Signal schedule as 04a' for the export
   FTOverlap.render(el, ctx, { onChange })   the panel; ctx from FTBreak.load. FTOverlap.open(ctx): how many still have to be picked

   Same item: on another schedule, same kind, station and offset within a foot, same side. Where an offset wasn't read for sure, the
   same station, side and type are enough. Conduit runs are left out: two runs
   between the same two boxes are two runs. */
(function (root) {
  'use strict';
  const X = () => root.FTSli;
  const SCH = ['Lighting', 'Signal', 'ITS'], TOL = 1.01, POLE = { lightpole: 1, signalpole: 1, itspole: 1 };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const up = s => String(s == null ? '' : s).toUpperCase().replace(/\s+/g, ' ').trim();
  const natCmp = (a, b) => String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });
  const labelOf = kind => ((root.FTSched && root.FTSched.KINDS[kind]) || { label: kind }).label;
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];

  // "NO. 7 PULL BOX, MOD" and "NO. 7 PULL BOX MODIFIED" are the same type
  const typeKey = it => up(it.type).replace(/\bMODIFIED\b|\bMOD\b/g, 'MOD').replace(/\bNO\b|\bTYPE\b|PULL ?BOX|VAULT/g, '').replace(/3 ?1\/2|3-1\/2/g, '3.5').replace(/[^A-Z0-9./]/g, '').replace(/^\.|\.$/g, '');
  // An offset the reader couldn't read, or wasn't sure of
  const doubt = i => i.offAbs == null || (!i.checked && (i.flags || []).some(f => /offset/i.test(f)));
  const near = (a, b) => a.offAbs != null && b.offAbs != null && Math.abs(a.offAbs - b.offAbs) <= TOL;
  function same(a, b, rare) {
    if (a.schedule === b.schedule || a.sta == null || b.sta == null) return false;
    if (!near(a, b) && !((doubt(a) || doubt(b)) && a.side && a.side === b.side && typeKey(a) && typeKey(a) === typeKey(b))) return false;
    if (a.kind !== b.kind && !(POLE[a.kind] && POLE[b.kind] && typeKey(a) && typeKey(a) === typeKey(b))) return false;
    if (Math.abs(a.sta - b.sta) > TOL || (a.side && b.side && a.side !== b.side)) return false;
    // another alignment is another place, unless the label is one the reader made up (on one or two items only)
    return !a.align || !b.align || up(a.align) === up(b.align) || rare(a.align) || rare(b.align);
  }
  function find(items) {
    const its = (items || []).filter(i => SCH.includes(i.schedule) && !i.missing && !['conduit', 'head', 'loop'].includes(i.kind) && i.sta != null).sort((a, b) => a.sta - b.sta), n = new Map(), out = [], of = new Map();
    for (const i of items || []) if (i.align) n.set(up(i.align), (n.get(up(i.align)) || 0) + 1);
    const most = Math.max(0, ...n.values()), rare = l => n.get(up(l)) <= 2 && most > 6, hits = [];
    for (let i = 0; i < its.length; i++) for (let j = i + 1; j < its.length && its[j].sta - its[i].sta <= TOL; j++) if (same(its[i], its[j], rare)) hits.push({ a: its[i], b: its[j], d: Math.abs(its[i].sta - its[j].sta) + (near(its[i], its[j]) ? Math.abs(its[i].offAbs - its[j].offAbs) : 8) + (typeKey(its[i]) === typeKey(its[j]) ? 0 : 5) + (its[i].itemNo === its[j].itemNo ? 0 : 0.1) });
    // the closest first; an item goes with one item of each other schedule
    for (const { a, b } of hits.sort((x, y) => x.d - y.d)) {
      const g = of.get(a), h = of.get(b); if (g && g === h) continue;
      const all = [...(g || [a]), ...(h || [b])]; if (new Set(all.map(i => i.schedule)).size !== all.length) continue;
      all.forEach(i => of.set(i, all));
    }
    for (const g of new Set(of.values())) {
      const s = g.slice().sort((a, b) => SCH.indexOf(a.schedule) - SCH.indexOf(b.schedule)), ty = s.map(typeKey).filter(Boolean);
      out.push({ id: s[0].kind + '|' + s.map(i => i.schedule + ':' + i.itemNo).join('|'), kind: s[0].kind, items: s, unsure: s.some(i => s.some(o => o !== i && !near(i, o))), types: new Set(ty).size < 2 });
    }
    return out.sort((a, b) => natCmp(a.kind, b.kind) || SCH.indexOf(a.items[0].schedule) - SCH.indexOf(b.items[0].schedule) || natCmp(a.items[0].itemNo, b.items[0].itemNo));
  }

  // -- What the plan notes say --
  const BID = /BID ITEMS?\s*(NO\.?\s*)?[\dO@\u00a9]{3}/, NOPAY = /NO (ADDITIONAL|DIRECT|SEPARATE|EXTRA) PAY|NOT (BE )?PAID|PAID (FOR )?(ELSEWHERE|BY OTHERS)|FOR INFORMATION ONLY/;
  function named(text) {
    const t = up(text), hit = new Set();
    for (const m of t.matchAll(/(QUANTIFIED|PAID|PAYMENT|INCLUDED|INCIDENTAL|MEASURED)\b[^.]{0,60}?\b(?:PART OF|UNDER|WITH|IN|BY|TO|ON)\s+(?:THE\s+)?(SIGNALS?|TRAFFIC SIGNALS?|LIGHTING|ITS)\b(?! (?:POLE|BID))/g)) hit.add(/SIGNAL/.test(m[2]) ? 'Signal' : m[2] === 'ITS' ? 'ITS' : 'Lighting');
    return hit.size === 1 ? [...hit][0] : '';
  }
  const notesOf = it => (it.planNotes || []).concat(it.comments && /PAID|QUANTIF|PAYMENT/i.test(it.comments) ? [{ n: '', text: it.comments, comment: true }] : []);
  const cite = (it, o) => o.comment ? `the ${it.schedule} schedule\u2019s comment on ${it.itemNo}` : `${it.schedule} plan note${o.n ? ' ' + o.n : ''} on sheet ${o.sheet}`;
  function suggest(g) {
    const inG = s => g.items.some(i => i.schedule === s), says = [];
    for (const it of g.items) for (const o of notesOf(it)) { const s = named(o.text); if (s && inG(s)) says.push({ s, it, o }); }
    if (says.length) return new Set(says.map(x => x.s)).size > 1 ? { sch: '', why: 'The plan notes don\u2019t agree' } : { sch: says[0].s, why: `${cite(says[0].it, says[0].o)} says so`, from: says[0].o };
    // "no additional payment" on one sheet, or a bid item in the note of one schedule only
    const pays = it => notesOf(it).some(o => BID.test(up(o.text)) && !NOPAY.test(up(o.text))), no = it => !pays(it) && notesOf(it).some(o => NOPAY.test(up(o.text)));
    const left = g.items.filter(i => !no(i)), off = g.items.filter(no);
    if (off.length && left.length === 1) return { sch: left[0].schedule, why: `${cite(off[0], notesOf(off[0]).find(o => NOPAY.test(up(o.text))))} says there is no payment there` };
    const p = g.items.filter(pays);
    if (p.length === 1 && g.items.every(i => notesOf(i).length)) return { sch: p[0].schedule, why: `Only ${cite(p[0], notesOf(p[0]).find(o => BID.test(up(o.text))))} gives a bid item` };
    return { sch: '', why: g.items.some(i => notesOf(i).length) ? 'The plan notes don\u2019t say which' : 'No plan note was found beside them' };
  }
  // "LUMINAIRE", "REMOVAL", "MODIFY" or the item itself: only the same part of the work is counted twice
  const part = c => (/^(LUMINAIRE|REMOVAL|MODIFY)\b/.exec(c) || ['', 'ITEM'])[1];
  function state(groups, picks) {
    return groups.map(g => {
      const cs = g.items.map(i => new Set(X().components(i).map(c => part(c.component)))), twice = new Set(cs.flatMap((s, k) => [...s].filter(p => cs.some((o, j) => j !== k && o.has(p)))));
      const s = suggest(g), v = (picks || {})[g.id], hand = v === '!each' || g.items.some(i => i.schedule === v);
      return { ...g, sugg: s, twice, count: twice.size > 0, each: v === '!each', paid: v === '!each' ? '' : hand ? v : g.types ? s.sch : '', how: hand ? 'hand' : g.types && s.sch ? 'note' : '' };
    });
  }
  function skipped(groups) {
    const m = new Map(); for (const g of groups) if (g.paid) for (const i of g.items) if (i.schedule !== g.paid) m.set(i, g);
    return (it, component) => { const g = m.get(it); return g && g.twice.has(part(component)) && X().components(g.items.find(i => i.schedule === g.paid)).some(c => part(c.component) === part(component)) ? g.paid : ''; };
  }
  function noteOf(items, picks) {
    const m = new Map();
    for (const g of find(items)) if ((picks || {})[g.id] !== '!each') for (const i of g.items) m.set(i, `Also on ${list(g.items.filter(o => o !== i).map(o => `${o.schedule} schedule as ${o.itemNo}`))}`);
    return it => m.get(it) || '';
  }

  // -- The panel --
  const open = ctx => ctx && ctx.overlaps ? ctx.overlaps.filter(g => g.count && !g.how).length : 0;
  const STYLE = '.ovl .qr{padding:10px 0;border-top:1px solid var(--border-primary,#e5e7eb);}.ovl .qs{color:var(--text-tertiary,#6b7280);font-size:.85em;line-height:1.45;}.ovl .nt{margin:4px 0 0;padding-left:8px;border-left:3px solid var(--border-secondary,#d1d5db);}'
    + '.ovl .qb{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;align-items:center;}.ovl .qb .btn{padding:7px 11px;}.ovl summary{cursor:pointer;font-weight:700;font-size:.9em;padding:8px 0;}.ovl h3{font-size:1em;margin:12px 0 4px;}';
  const shown = new WeakMap();
  function render(el, ctx, opt) {
    const gs = (ctx && ctx.overlaps) || [], ask = gs.filter(g => g.count && !g.how), done = gs.filter(g => g.count && g.how), none = gs.filter(g => !g.count);
    el.classList.toggle('hidden', !gs.length); if (!gs.length) { el.innerHTML = ''; return; }
    const row = g => {
      const notes = g.items.flatMap(i => (i.planNotes || []).map(o => ({ i, o })));
      const at = X().staOff(g.items[0]);
      return `<div class="qr" data-ov="${esc(g.id)}"><b>${esc(labelOf(g.kind))}: ${esc(g.items.map(i => `${i.schedule} ${i.itemNo}`).join(' = '))}</b> <span class="qs">${esc([g.items[0].type, at].filter(Boolean).join(' \u00b7 '))}</span>
        ${g.types ? '' : `<div class="qs"><b>The types differ:</b> ${esc(g.items.map(i => `${i.schedule} ${i.type || 'none'}`).join(', '))}</div>`}
        ${g.unsure ? `<div class="qs"><b>Check the offset:</b> ${esc(g.items.map(i => `${i.schedule} ${i.itemNo} ${i.offAbs == null ? 'not read' : 'read as ' + i.offAbs + "'"}`).join(', '))}. Matched by station, side and type.</div>` : ''}
        ${notes.map(({ i, o }) => `<div class="qs nt"><b>${esc(i.schedule)} sheet ${esc(o.sheet)}, note ${esc(o.n || '(number not read)')}${o.guess ? ' (on the sheet, not read beside this item)' : ''}:</b> ${esc(o.text)}</div>`).join('')}
        ${g.count ? `<div class="qs" style="margin-top:4px">${g.how === 'hand' ? 'Your pick.' : g.how === 'note' ? `<b>Suggested: ${esc(g.paid)}.</b> ${esc(g.sugg.why)}.` : esc(g.sugg.sch ? `${g.sugg.why}, but the types differ` : g.sugg.why) + '. It counts on each schedule until you pick.'}</div>
        <div class="qb"><span class="qs">Paid under</span>${g.items.map(i => `<button class="btn ${g.paid === i.schedule ? 'btn-primary' : 'btn-secondary'}" data-pay="${esc(i.schedule)}" aria-pressed="${g.paid === i.schedule}">${esc(i.schedule)}</button>`).join('')}<button class="btn ${g.each ? 'btn-primary' : 'btn-secondary'}" data-pay="!each" aria-pressed="${g.each}">Separate items</button>${g.how === 'hand' ? '<button class="btn btn-secondary" data-pay="">Undo</button>' : ''}</div>` : ''}</div>`;
    };
    const fold = (k, t, rows) => rows.length ? `<details data-k="${k}"${(shown.get(el) || new Set()).has(k) ? ' open' : ''}><summary>${t}</summary>${rows.map(row).join('')}</details>` : '', n = done.filter(g => g.how === 'note').length;
    el.innerHTML = `<style>${STYLE}</style><div class="ovl"><h3>Items on more than one schedule</h3>
      <div class="box ${ask.length ? 'warn' : 'ok'}"><b>${gs.length} item${gs.length === 1 ? ' is' : 's are'} on more than one schedule.</b> The app counts each one once against the AEB, under the schedule it is paid under. The Excel files keep it on every schedule, with the matching number in the Notes column.</div>
      ${ask.length ? `<p class="qs"><b>Pick where ${ask.length === 1 ? 'this one is' : `these ${ask.length} are`} paid:</b></p>` + ask.map(row).join('') : ''}
      ${fold('done', [n ? `${n} suggested from the plan notes: open to check or change` : '', done.length - n ? `${done.length - n} picked` : ''].filter(Boolean).join(', '), done)}${fold('none', `${none.length} with nothing to count twice`, none)}</div>`;
    for (const d of el.querySelectorAll('details')) d.ontoggle = () => { const s = shown.get(el) || new Set(); if (d.open) s.add(d.dataset.k); else s.delete(d.dataset.k); shown.set(el, s); };
    el.onclick = async e => {
      const t = e.target.closest('[data-pay]'); if (!t) return;
      const id = t.closest('[data-ov]').dataset.ov, v = t.dataset.pay; ctx.rec.paid = ctx.rec.paid || {};
      if (v) ctx.rec.paid[id] = v; else delete ctx.rec.paid[id];
      await root.ftSaveBreakouts(ctx.rec); root.FTBreak.rebuild(ctx);
      render(el, ctx, opt); if (opt && opt.onChange) await opt.onChange();
    };
  }
  root.FTOverlap = { find, named, suggest, state, skipped, noteOf, open, render };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.FTOverlap;
})(typeof window !== 'undefined' ? window : globalThis);
