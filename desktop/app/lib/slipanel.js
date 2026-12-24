/* Field Tools \u2014 the SLI schedule export as shown on a page (window.FTSliPanel): what is in the files, the check of what the plan
   reader wasn't sure of, the bid items, and the button per discipline. lib/sliexport.js makes the files; this is the part people use.
   Used by export.html and by the Office version's Quantity Tracker Exports (desktop/pages/quantity_tracker.html).

   The page has the elements #expBtns, #checkArea, #bidArea, #summary, #planAlBox and <datalist id="bidList">, and showToast().
     FTSliPanel.setup({ changed, reload, importAeb })   changed(): a bid item was set; reload(): items were corrected, load again;
                                                        importAeb(projId): the "Import the AEB" button
     await FTSliPanel.load({ projId, project, conf })   conf: the setting ftSliExport (changed in place) -> { items, contracts }
     FTSliPanel.render()
     FTSliPanel.counted(ctx)                            the project's breakouts are loaded: count items on two schedules once
     FTSliPanel.open()                                  what is still open: { check: items, bids: components without a bid item, text } */
(function () {
  'use strict';
  const S = FTSched, X = FTSli, DISC = X.DISCIPLINES;
  let o = {}, projId = null, proj = {}, items = [], contracts = [], bidItems = [], conf = {};
  const $ = id => document.getElementById(id);
  const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const natCmp = (a, b) => String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });

  // ctx of FTBreak.load, once the page has it: an item that is on two schedules counts once in the table of bid items
  let paid = () => '';
  function counted(ctx) { paid = ctx && window.FTOverlap ? FTOverlap.skipped(ctx.overlaps.map(g => ({ ...g, items: g.items.map(i => items.find(x => x.id === i.id) || i) }))) : () => ''; renderBids(); }
  function setup(opts) { o = opts; }
  async function load(p) {
    paid = () => ''; projId = p.projId; proj = p.project || {}; conf = p.conf;
    [items, contracts] = await Promise.all([ftGetScheduleItems(projId), ftGetBidContractsForProject(projId).catch(() => [])]);
    bidItems = X.bidItemsOf(contracts);
    $('bidList').innerHTML = bidItems.map(b => `<option value="${escHtml(b.bidItem)}">${escHtml(b.description)}</option>`).join('');
    await renderPlanAlignments();
    return { items, contracts };
  }
  function render() { renderSummary(); renderCheck(); renderBids(); renderExport(); }
  function open() {
    const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`, check = needCheck().length;
    const bids = new Set(allLines().filter(l => !bidFor(l.component, l.unit)).map(l => l.component)).size;
    return { check, bids, text: [check ? n(check, 'item') + ' to check' : '', bids ? n(bids, 'component') + ' without a bid item' : ''].filter(Boolean).join(' and ') };
  }

  // ── Bid item map: saved per project; the last choice for a component is also the default on other projects ──
  const bidFor = (component, unit) => X.bidFor(component, unit, bidItems, conf, projId);
  async function setBid(component, v) {
    X.setBid(conf, projId, component, v);
    await ftSetSetting('ftSliExport', conf);
    renderBids(); o.changed();
  }
  function bidMap() {
    const out = {};
    for (const l of allLines()) if (!(l.component in out)) { const b = bidFor(l.component, l.unit); if (b) out[l.component] = b; }
    return out;
  }
  // Directional drilling: its own bid item on this project? (asked; No leaves it out of QUANTITIES)
  const DD = 'DIRECTIONAL DRILL';
  const ddOwn = () => (conf.dd || {})[projId];            // true, false or undefined (not asked yet)
  const skip = () => ddOwn() === false ? [DD] : [];
  async function setDd(v) { (conf.dd = conf.dd || {})[projId] = v; await ftSetSetting('ftSliExport', conf); renderSummary(); renderBids(); o.changed(); }
  const allLines = () => DISC.flatMap(d => X.quantityLines(items, d, null, skip()));

  function renderSummary() {
    const tabs = new Map();
    for (const d of DISC) for (const [tab, list] of X.rowsFor(items, d)) { if (!tabs.has(tab)) tabs.set(tab, {}); tabs.get(tab)[d] = list.length; }
    const order = [...tabs.keys()].sort((a, b) => (X.TAB_ORDER.indexOf(a) + 1 || 99) - (X.TAB_ORDER.indexOf(b) + 1 || 99));
    const green = items.filter(X.isGreen).length, part = items.filter(it => !X.isGreen(it) && X.exNote(it) && !X.wholeEx(it)).length;
    $('summary').innerHTML = `<table class="t" style="max-width:720px"><thead><tr><th>Tab (same name on every project)</th>${DISC.map(d => `<th class="num">${d}</th>`).join('')}</tr></thead><tbody>` +
      order.map(t => `<tr><td>${escHtml(t)}</td>${DISC.map(d => `<td class="num">${tabs.get(t)[d] || ''}</td>`).join('')}</tr>`).join('') +
      `<tr><td><b>QUANTITIES</b>, <b>INFO</b></td>${DISC.map(d => `<td class="num">${X.quantityLines(items, d, null, skip()).length ? X.quantityLines(items, d, null, skip()).length + ' lines' : ''}</td>`).join('')}</tr></tbody></table>` +
      (green ? `<p class="muted" style="margin-top:6px"><span class="green">${green} item${green !== 1 ? 's' : ''}</span> drawn green (existing) on the plans: green text in Excel, no quantities.</p>` : '') +
      (part ? `<p class="muted" style="margin-top:6px"><span class="green">${part} line${part !== 1 ? 's' : ''}</span> partly existing: only the existing part is left out of the quantities.</p>` : '') +
      (items.some(it => it.existing && !it.greenCells && it.source) ? `<div class="box warn" id="oldGreen">These schedules were imported before the app read green cell by cell, so a line with any existing work has no quantity at all. <a href="${FTQty.url('planset.html', projId)}"><b>Import the plan set again</b></a> to count the new work on those lines.</div>` : '');
  }

  function needCheck() { return items.filter(it => X.problems(it).length).sort((a, b) => natCmp(a.schedule + a.kind + a.itemNo, b.schedule + b.kind + b.itemNo)); }
  function renderCheck() {
    const rows = needCheck();
    if (!rows.length) { $('checkArea').innerHTML = '<div class="box ok">&#10003; Nothing to check: every number, station and quantity was read cleanly or has been checked.</div>'; return; }
    $('checkArea').innerHTML = `<div class="box warn"><b>${rows.length} item${rows.length !== 1 ? 's' : ''}</b> the plan reader wasn&rsquo;t sure of (OCR) or that would give a wrong quantity.
        Check them against the plan sheet before exporting. Anything left is listed in the <b>OCR Check</b> column of the Excel file.</div>
      <div class="row" style="margin-bottom:6px"><button class="btn btn-primary" id="reviewBtn" onclick="FTSliPanel.review()">Check one by one</button>
        <span class="muted">Shows the picture of the plan sheet kept at import, with the values to correct.</span></div>
      <div class="scroll"><table class="t"><thead><tr><th>Discipline</th><th>Schedule</th><th>Number</th><th>What to check</th><th>Read as</th></tr></thead><tbody>` +
      rows.map(it => `<tr><td>${escHtml(it.schedule)}</td><td>${escHtml(X.tabOf(it.kind, it.schedule))}</td><td><b class="${X.isGreen(it) ? 'green' : ''}">${escHtml(it.itemNo)}</b></td>
        <td>${escHtml(X.problems(it).join('; '))}</td><td class="muted">${escHtml(readAs(it))}</td></tr>`).join('') + '</tbody></table></div>';
  }
  function readAs(it) {
    if (it.kind === 'conduit') { const c = X.components(it); return [X.lengthOf(it) != null ? X.lengthOf(it) + ' LF' : '', c.map(x => `${x.count} x ${x.component}`).join(', ')].filter(Boolean).join(': '); }
    return [X.staOff(it), it.type].filter(Boolean).join(' \u00b7 ');
  }

  function renderBids() {
    const lines = allLines(), comp = new Map();
    for (const l of lines) {
      const k = l.component + '|' + l.unit;
      if (!comp.has(k)) comp.set(k, { component: l.component, unit: l.unit, q: {} });
      const c = comp.get(k); if (!paid(l.item, l.component)) c.q[l.discipline] = (c.q[l.discipline] || 0) + (l.qty || 0);
    }
    const list = [...comp.values()].sort((a, b) => natCmp(a.component, b.component));
    const fmtQ = v => v ? (Math.round(v * 100) / 100).toLocaleString() : '';
    const aeb = contracts.length ? `Suggested from the AEB${contracts.length > 1 ? 's' : ''} linked to this project (${escHtml(contracts.map(c => c.contractNo || c.projectNo || 'contract').join(', '))}). Change any that are wrong; where none was found, pick from the possible items under it.`
      : `No AEB is linked to this project, so nothing could be suggested. <button class="btn btn-primary btn-small" id="aebBtn" onclick="FTSliPanel.importAeb()">&#11014; Import the AEB PDF&hellip;</button>
        Or type the item numbers you know (they are remembered), or leave them blank and enter them in Excel when the importer asks.`;
    const old = $('bidArea').querySelector('.scroll'), top = old ? old.scrollTop : 0;  // keep the list where it was after a pick
    const nDd = items.filter(it => it.kind === 'conduit' && it.dirDrill && !it.existing && !it.remove).length;
    const dd = !nDd ? '' : ddOwn() === false
      ? `<div class="box" id="ddBox">Directional drilling (${nDd} run${nDd !== 1 ? 's' : ''}) is left out of QUANTITIES: not its own bid item on this project. <button class="btn btn-small" onclick="FTSliPanel.setDd(true)">It is a bid item</button></div>`
      : ddOwn() === undefined
      ? `<div class="box warn" id="ddBox"><b>${nDd} conduit run${nDd !== 1 ? 's are' : ' is'} directionally drilled.</b> Is directional drilling its own bid item on this project?
          <div class="row" style="margin-top:6px"><button class="btn btn-primary btn-small" id="ddYes" onclick="FTSliPanel.setDd(true)">Yes, it has a bid item</button>
          <button class="btn btn-small" id="ddNo" onclick="FTSliPanel.setDd(false)">No, leave it out</button></div></div>` : '';
    $('bidArea').innerHTML = `<p class="muted">Each pay component gets a bid item number in the QUANTITIES tab, so the importer can fill the bid item row for you. ${aeb}</p>` + dd +
      (list.length ? `<div class="scroll" style="margin-top:6px"><table class="t"><thead><tr><th>Component (as read from the plans)</th><th>Unit</th>${DISC.map(d => `<th class="num">${d}</th>`).join('')}<th>Bid item</th><th>Description</th></tr></thead><tbody>` +
      list.map(c => { const b = bidFor(c.component, c.unit);
        return `<tr><td>${escHtml(c.component)}</td><td>${c.unit}</td>${DISC.map(d => `<td class="num">${fmtQ(c.q[d])}</td>`).join('')}
          <td><input class="input" list="bidList" value="${escHtml(b ? b.bidItem : '')}" data-c="${escHtml(c.component)}" onchange="FTSliPanel.setBid(this.dataset.c, this.value)" placeholder="item no."></td>
          <td>${b ? escHtml(b.description) : ''} ${b && b.how === 'auto' ? '<span class="tag sugg">suggested</span>' : b && b.how === 'last' ? '<span class="tag">from another project</span>' : ''}${b || !bidItems.length ? '' : candHtml(c)}</td></tr>`; }).join('') +
      '</tbody></table></div>' : '<p class="muted">No quantities: every item is existing, or nothing was read.</p>');
    const sc = $('bidArea').querySelector('.scroll'); if (sc) sc.scrollTop = top;
  }

  // No bid item yet: the AEB items that could be it, to pick with one click
  function candHtml(c) {
    const list = X.candidates(c.component, c.unit, bidItems, 4);
    if (!list.length) return '<span class="muted cand-none">Nothing close in the AEB: type the item number, or leave it for Excel.</span>';
    return '<div class="cands"><span class="muted">Possible:</span> ' + list.map(x => `<button class="cand" data-c="${escHtml(c.component)}" data-b="${escHtml(x.bidItem)}" onclick="FTSliPanel.setBid(this.dataset.c, this.dataset.b)" title="${escHtml(x.unitMeas)}"><b>${escHtml(x.bidItem)}</b> ${escHtml(x.description)}</button>`).join('') + '</div>';
  }
  // AEB import: the page says where (o.importAeb)
  function importAeb() { o.importAeb(projId); }

  function renderExport() {
    const has = DISC.filter(d => items.some(i => i.schedule === d));
    $('expBtns').innerHTML = has.map(d => `<button class="btn btn-primary" data-d="${d}" onclick="FTSliPanel.exportFiles(['${d}'])">${d}</button>`).join('') +
      (has.length > 1 ? `<button class="btn btn-secondary" id="expAll" onclick="FTSliPanel.exportFiles()">All ${has.length}</button>` : '');
  }

  // ── Check one by one (the same check as Schedules, plus the values that drive quantities) ──
  function review() {
    const rows = needCheck();
    if (!rows.length) { showToast('Nothing left to check'); return; }
    FTSnip.review({
      title: 'Check against the plan sheet',
      list: rows.map(it => {
        const p = X.problems(it), has = rx => p.some(f => rx.test(f));
        let fields;
        if (it.kind === 'head') fields = [{ k: 'type', label: 'Head type', value: it.type || '', bad: true }];
        else {
          fields = S.reviewFields(it);
          if (it.kind === 'conduit') fields.push({ k: 'lengthFt', label: 'Length (ft)', value: X.lengthOf(it) ?? '', bad: has(/length/), mode: 'decimal' });
          else if (it.kind !== 'loop') fields.push({ k: 'type', label: 'Type', value: it.type || '', bad: has(/type/) });
        }
        return { label: `${it.schedule} \u00b7 ${X.tabOf(it.kind, it.schedule)} \u00b7 ${it.itemNo}`, why: p.join('; ') + (it.kind === 'conduit' ? ' \u2014 read as ' + (readAs(it) || 'nothing') : ''), saved: it.snip, fields };
      }),
      save: async (j, vals) => {
        const it = rows[j], extra = {};
        for (const k of ['lengthFt', 'type']) if (k in vals) { extra[k] = vals[k]; delete vals[k]; }
        if ('lengthFt' in extra && extra.lengthFt !== '' && !/^\d+(\.\d+)?$/.test(extra.lengthFt.replace(/['\s]|LF/gi, ''))) return 'Length: type a number of feet';
        if (it.kind === 'head') { it.flags = []; it.checked = true; }
        else { const r = S.applyReview(it, vals, items); if (typeof r === 'string') return r; }
        if ('lengthFt' in extra) {
          const n = extra.lengthFt === '' ? null : parseFloat(extra.lengthFt.replace(/[^\d.]/g, ''));
          it.lengthFt = n;
          const h = Object.keys(it.fields || {}).find(k => /^LEN|LENGTH|LIN\.?\s*FT/i.test(k)); if (h && n != null) it.fields[h] = String(n);
        }
        if ('type' in extra) {
          it.type = extra.type.trim();
          const h = Object.keys(it.fields || {}).find(k => /TYPE$/i.test(k) && !/LUMINAIRE/i.test(k)); if (h) it.fields[h] = it.type;
        }
        delete it.snip; it.missing = false;
        await ftSaveScheduleItem(it);
        for (const h of items.filter(x => x.kind === 'head' && x.parentId === it.id)) await ftSaveScheduleItem(h);
      },
      done: async n => { await o.reload(); if (n) showToast(`${n} item${n !== 1 ? 's' : ''} checked`); }
    });
  }

  // ── Export ──
  function fileName(d) {
    const base = (ftProjectTitle(proj) || 'project').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '');
    return `${base}_SLI_${d}_${new Date().toLocaleDateString('en-CA')}.xlsx`;
  }
  async function exportFiles(list) {
    list = (list || DISC).filter(d => items.some(i => i.schedule === d));
    if (!list.length) { showToast('Nothing to export'); return; }
    const left = needCheck().filter(i => list.includes(i.schedule)).length;
    if (left && !confirm(`${left} item${left !== 1 ? 's' : ''} still need${left === 1 ? 's' : ''} a check. Export anyway? They are listed in the OCR Check column (highlighted).`)) return;
    const bid = bidMap();
    const meta = { project: ftProjectTitle(proj), contractNo: proj.contractNumber || (contracts[0] || {}).contractNo || '', ea: proj.projectId || '', at: new Date().toLocaleString(), skip: skip() };
    // AEB breakouts (Breakouts page): FT BREAKOUT and the Breakout columns of QUANTITIES
    // and the SLI structure list with its Total rows, so the tracker needs one file for SLI
    const b = await FTBreak.load(projId).catch(e => { console.error('[export]', e); return null; });
    if (b && contracts.length) meta.parts = (it, c) => FTBreak.partsOf(b, it, c);
    // schedule lines with no new quantity: their breakout, and those still waiting for an answer (lib/bkask.js, where it is loaded)
    if (b && contracts.length && window.FTBkAsk) {
      const wait = FTBreak.quietLines(b).filter(q => !q.how && list.includes(q.item.schedule)).length;
      if (wait && !confirm(`${wait} schedule line${wait !== 1 ? 's' : ''} with no new quantity still need${wait === 1 ? 's' : ''} a breakout. Export anyway?`)) return;
      meta.quiet = FTBkAsk.meta(b);
    }
    if (b && window.FTOverlap) {
      const n = FTOverlap.open(b); if (n && !confirm(`${n} item${n !== 1 ? 's are' : ' is'} on more than one schedule without a pick of where ${n !== 1 ? 'they are' : 'it is'} paid. The files list ${n !== 1 ? 'them' : 'it'} on every schedule either way, with a note. Export now?`)) return;
      meta.notes = FTOverlap.noteOf(items, b.rec.paid);
    }
    if (b) meta.list = FTBreak.sliTabs(b);
    else if (!confirm('The breakouts and the structure list could not be read, so they will be missing from the file. Export anyway?')) return;
    let n = 0;
    for (const d of list) {
      const data = FTXlsx.build(X.sheets(items, d, meta, bid));
      try { if (await ftSaveTextFile(data, fileName(d), FTXlsx.MIME)) n++; } catch (e) { showToast('Export failed: ' + e.message); return; }
      await new Promise(r => setTimeout(r, 400));   // browsers drop downloads started at the same moment
    }
    if (n) showToast(`Exported ${n} file${n !== 1 ? 's' : ''}`);
  }

  // Alignments the plan set import built from the roadway sheets (not on the Location Control sheets)
  async function renderPlanAlignments() {
    const list = (await FTAlign.getForProject(projId).catch(() => [])).filter(a => a && a.fromPlans);
    $('planAlBox').classList.toggle('hidden', !list.length);
    $('planAlBox').innerHTML = list.length ? `<b>Built from the plans, not the Location Control sheets:</b> ` + list.map(a => `alignment &ldquo;${escHtml(a.name)}&rdquo;${a.fromPlans.note ? ' (' + escHtml(a.fromPlans.note) + ')' : ''}`).join('; ') +
      '. Check it against the roadway sheets before staking from it.' : '';
  }

  window.FTSliPanel = { setup, load, render, counted, open, setBid, setDd, bidMap, lines: allLines, review, importAeb, exportFiles };
})();
