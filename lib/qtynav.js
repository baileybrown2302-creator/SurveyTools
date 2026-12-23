/* Field Tools - the tab strip that joins the pages of the Quantities area (window.FTQty).
   Quantities (quantities.html) -> Roadway and Structures (structures.html?area=...), SLI (schedules.html + structures.html?area=sli),
   Bid Items (bidestimate.html + breakouts.html) and Export (export.html). Several files, but the strip makes each area read as one page.
   FTQty.tabs(el, [{ k, name, n, href }], on, pick)   tabs with an href are links, the others call pick(k)
   FTQty.back(el, projId)                             the page's back link goes to Quantities, on the same project
   FTQty.url(page, projId, extra)                     page + ?project=... (extra: '&tab=sums')
   FTQty.areaOf(list)                                 which area a structure list belongs to */
(function () {
  'use strict';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const css = document.createElement('style');
  css.textContent = `
    .qty-tabs{display:flex;gap:4px;padding:4px;margin:0 0 12px;border-radius:12px;background:var(--ui-surface-3,#e8ebee);}
    .qty-tabs.hidden{display:none;}
    .qty-tabs > *{flex:1 1 auto;min-width:0;min-height:42px;display:flex;align-items:center;justify-content:center;gap:5px;border:0;border-radius:9px;padding:4px 8px;
      background:none;color:var(--ui-ink-2,#2c343e)!important;font:650 0.88em/1.15 var(--ui-font,sans-serif);text-align:center;text-decoration:none;cursor:pointer;}
    .qty-tabs > .on{background:var(--ui-surface,#fff);color:var(--ui-ink,#0b0e11)!important;box-shadow:0 1px 3px rgba(0,0,0,.14);}
    .qty-tabs .c{font-weight:600;font-size:.86em;color:var(--ui-muted,#586370);}
    .qty-tabs.many{overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;} .qty-tabs.many::-webkit-scrollbar{display:none;}
    .qty-tabs.many > *{flex:1 0 auto;white-space:nowrap;padding:4px 11px;}
    html.ftd .qty-tabs{max-width:640px;} html.ftd .qty-tabs.many{max-width:760px;}`;
  document.head.appendChild(css);
  const url = (page, projId, extra) => { const q = (projId ? 'project=' + encodeURIComponent(projId) : '') + (extra || ''); return page + (q ? '?' + q.replace(/^&/, '') : ''); };
  function tabs(el, list, on, pick) {
    el.classList.add('qty-tabs'); el.classList.toggle('many', list.length > 4);   // too many for a phone's width: the strip slides
    el.innerHTML = list.map(t => { const a = `class="${t.k === on ? 'on' : ''}" data-tab="${esc(t.k)}"${t.k === on ? ' aria-current="page"' : ''}`, h = esc(t.name) + (t.n != null ? `<span class="c">${t.n}</span>` : '');
      return t.href && t.k !== on ? `<a ${a} href="${esc(t.href)}">${h}</a>` : `<button type="button" ${a}>${h}</button>`; }).join('');
    const cur = el.querySelector('.on'); if (cur && list.length > 4) el.scrollLeft = cur.offsetLeft - el.offsetLeft - (el.clientWidth - cur.offsetWidth) / 2;
    el.onclick = e => { const b = e.target.closest('button'); if (b && pick) pick(b.dataset.tab); };
  }
  const back = (el, projId) => { el.href = url('quantities.html', projId); };
  const areaOf = L => L.kind === 'bridge' ? 'structures' : L.kind === 'lighting' ? 'sli' : 'roadway';
  // Bid Items (AEB): the contract's items, then the two views of breakouts.html
  const aebTabs = projId => [{ k: 'items', name: 'Bid items', href: url('bidestimate.html', projId) }, { k: 'breakouts', name: 'Breakouts', href: url('breakouts.html', projId) }, { k: 'check', name: 'Check', href: url('breakouts.html', projId, '&view=check') }];
  window.FTQty = { tabs, back, url, areaOf, aebTabs };
})();
