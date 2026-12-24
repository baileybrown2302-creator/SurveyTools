/* Field Tools - breakouts of schedule lines with no new quantity (window.FTBkAsk).
   FTBreak.quietLines works them out from the lines above and below; this draws the ones that have to be asked, and a
   folded list of the rest so they can be changed. Used by Breakouts, Export and the Office's quantity tracker page.
   FTBkAsk.render(el, ctx, { onChange })   ctx from FTBreak.load. Saves the answer, then calls onChange()
   FTBkAsk.open(ctx)                       how many still have to be asked
   FTBkAsk.meta(ctx)                       item -> '09', for meta.quiet of FTSli.sheets */
(function (root) {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const B = () => root.FTBreak;
  const open = ctx => ctx ? B().quietLines(ctx).filter(q => !q.how).length : 0;
  function meta(ctx) { const m = new Map(B().quietLines(ctx).map(q => [q.item.id, q.parts.map(b => b.no).join(', ')])); return it => m.get(it.id) || ''; }
  const STYLE = '.bkask .qr{padding:10px 0;border-top:1px solid var(--border-primary,#e5e7eb);}.bkask .qs{color:var(--text-tertiary,#6b7280);font-size:.85em;line-height:1.45;}'
    + '.bkask .qb{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;align-items:center;}.bkask .qb select{width:auto;max-width:100%;flex:0 1 240px;}.bkask summary{cursor:pointer;font-weight:700;font-size:.9em;padding:8px 0;}.bkask h3{font-size:1em;margin:0 0 4px;}';

  const MAX = 6, done0 = new WeakMap(), more = new WeakMap();        // which folded lists are open
  function render(el, ctx, opt) {
    const all = ctx ? B().quietLines(ctx) : [], ask = all.filter(q => !q.how), done = all.filter(q => q.how);
    el.classList.toggle('hidden', !all.length); if (!all.length) { el.innerHTML = ''; return; }
    const multi = ctx.contracts.length > 1, name = b => `${b.no} ${b.desc}${multi && b.contract ? ' (' + b.contract + ')' : ''}`;
    const side = (t, s) => s ? `${t} ${esc(s.number)}: ${esc(s.bs.map(name).join(', '))}` : `${t}: none`;
    const row = q => {
      const near = [...new Set([q.above, q.below].flatMap(s => s ? s.bs : []))], label = (root.FTSched.KINDS[q.item.kind] || { label: q.item.kind }).label;
      return `<div class="qr" data-quiet="${esc(q.id)}"><b>${esc(label)} ${esc(q.item.itemNo)}</b> <span class="qs">${esc(q.item.schedule)}${q.item.sheet || (q.item.source || {}).sheet ? ', sheet ' + esc((q.item.source || {}).sheet || q.item.sheet) : ''}</span>
        <div class="qs">${q.why ? esc(q.why) + '. ' : ''}${side('Above', q.above)} \u00b7 ${side('Below', q.below)}</div>
        <div class="qb">${q.how ? '' : near.map(b => `<button class="btn btn-primary" data-qb="${esc(b.key)}">${esc(name(b))}</button>`).join('')}<select class="input" data-qs aria-label="Breakout of ${esc(label)} ${esc(q.item.itemNo)}">
          <option value="">${q.how === 'near' ? esc(name(q.parts[0])) + ' (from the lines around it)' : q.how ? 'Undo my pick' : near.length ? 'Another breakout\u2026' : 'Pick a breakout\u2026'}</option>${ctx.breakouts.map(b => `<option value="${esc(b.key)}"${q.how === 'hand' && q.parts[0] === b ? ' selected' : ''}>${esc(name(b))}</option>`).join('')}<option value="!none"${q.none ? ' selected' : ''}>No breakout</option></select></div></div>`;
    };
    el.innerHTML = `<style>${STYLE}</style><div class="bkask"><h3>Schedule lines with no new quantity</h3>
      <p class="qs">Existing items take the breakout of the lines above and below them in the schedule. ${ask.length ? `<b>Pick one for ${ask.length === 1 ? 'this line' : `these ${ask.length} lines`}:</b>` : 'Every one has its breakout.'}</p>
      ${ask.slice(0, MAX).map(row).join('')}${ask.length > MAX ? `<details data-more${more.get(el) ? ' open' : ''}><summary>${ask.length - MAX} more to pick</summary>${ask.slice(MAX).map(row).join('')}</details>` : ''}${done.length ? `<details data-done${done0.get(el) ? ' open' : ''}><summary>${done.length} already set</summary>${done.map(row).join('')}</details>` : ''}</div>`;
    const put = async (id, v) => {
      if (!v) delete ctx.rec.set[id]; else ctx.rec.set[id] = v === '!none' ? [] : [{ b: v }];
      await root.ftSaveBreakouts(ctx.rec);
      render(el, ctx, opt); if (opt && opt.onChange) await opt.onChange();
    };
    const idOf = t => t.closest('[data-quiet]').dataset.quiet;
    for (const [k, m] of [['done', done0], ['more', more]]) { const d = el.querySelector(`[data-${k}]`); if (d) d.ontoggle = () => m.set(el, d.open); }
    el.onclick = e => { const t = e.target.closest('[data-qb]'); if (t) put(idOf(t), t.dataset.qb); };
    el.onchange = e => { const t = e.target.closest('[data-qs]'); if (t) put(idOf(t), t.value); };
  }
  root.FTBkAsk = { render, open, meta };
})(window);
