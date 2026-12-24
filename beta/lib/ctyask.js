/* Field Tools \u2014 county line question (window.FTCtyAsk): a popup that asks whether the station of each county line is right.
   The lines come from lib/breakouts.js (ctx.ctyLines, worked out from the county headings of the structure lists); the answer is
   kept in the project's breakouts (rec.lines) and decides which county, and so which breakout, the work on each side is in.
   Needs db.js and lib/breakouts.js.
     FTCtyAsk.pending(ctx)                      county lines nobody has confirmed yet
     FTCtyAsk.auto(ctx, { onChange })           open the popup when there are any. "Not now" keeps it closed until the app is
                                                opened again; a line found later is still asked
     FTCtyAsk.open(ctx, { onChange, key })      open it for all of them, or for one line (key), also one already confirmed
   onChange runs once, when the popup closes after an answer was saved; ctx is up to date by then. */
(function () {
  'use strict';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const css = document.createElement('style');
  css.textContent = `
    .cty-ask{position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:flex-end;justify-content:center;z-index:150;}
    .cty-ask .cty-box{background:var(--bg-secondary,#fff);color:var(--text-primary,#111827);width:100%;max-width:480px;max-height:90vh;overflow:auto;border-radius:16px 16px 0 0;padding:18px 16px max(16px,env(safe-area-inset-bottom));}
    @media(min-width:700px){.cty-ask{align-items:center;}.cty-ask .cty-box{border-radius:16px;}}
    .cty-ask h3{font-size:1.1em;margin:0 0 8px;} .cty-ask p{font-size:.92em;line-height:1.45;margin:0 0 10px;color:var(--text-secondary,#374151);}
    .cty-ask label{display:block;font-size:.85em;font-weight:700;margin-bottom:4px;}
    .cty-ask input{width:100%;padding:11px 12px;border:1.5px solid var(--input-border,#d1d5db);border-radius:9px;background:var(--input-bg,#fff);color:inherit;font:inherit;font-size:18px;font-weight:700;}
    .cty-ask .cty-err{border-radius:9px;padding:9px 11px;margin-top:8px;font-size:.88em;line-height:1.45;background:var(--warn-bg,#fffbeb);border:1px solid var(--warn-border,#fcd34d);color:var(--warn-text,#92400e);} .cty-ask .cty-err:empty{display:none;}
    .cty-ask .cty-btns{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:14px;}`;
  document.head.appendChild(css);

  const title = c => c.toLowerCase().replace(/\b[a-z]/g, x => x.toUpperCase()), full = c => title(c) + (/CITY/.test(c) ? '' : ' County');
  const sta = v => window.FTBreak.fmtSta(v), TOL = 0.5;
  const pending = ctx => ((ctx && ctx.ctyLines) || []).filter(l => l.ask);
  const later = ctx => 'ft_cty_later:' + ctx.projectId;
  const snoozed = ctx => { try { return JSON.parse(sessionStorage.getItem(later(ctx)) || '[]'); } catch (e) { return []; } };

  function auto(ctx, o) {
    if (document.querySelector('.cty-ask')) return false;
    const no = snoozed(ctx), list = pending(ctx).filter(l => !no.includes(l.key));
    if (list.length) run(ctx, list.map(l => l.key), o || {});
    return !!list.length;
  }
  function open(ctx, o = {}) { run(ctx, o.key ? [o.key] : pending(ctx).map(l => l.key), o); }

  const sheet = m => `The ${m.mp ? 'milepost tabulation' : m.lc ? 'Location Control sheet' : 'plan sheet'} (PDF page ${m.where})`;
  // What the plans say about where the line is
  function evidence(l) {
    const A = full(l.from), B = full(l.to);
    if (l.why === 'changed') return `You gave ${sta(l.sta)} before, but the plans now have ${A} work up to ${sta(l.lo)} and ${B} work from ${sta(l.hi)}.`;
    if (l.why === 'printed') return `${sheet(l.mark)} has the county line there.` + (l.other ? ` ${sheet(l.other)} has it at ${sta(l.other.sta)} instead.` : '')
      + ` The plans have ${A} work up to ${sta(l.lo)} and ${B} work from ${sta(l.hi)}.`;
    if (Math.abs(l.lo - l.hi) <= 1) return `On the plans, ${A} work ends and ${B} work starts there.`;
    if (l.lo > l.hi) return `The plans have ${A} work up to ${sta(l.lo)}, but ${B} work already from ${sta(l.hi)}.`;
    return `The plans have ${A} work up to ${sta(l.lo)} and ${B} work from ${sta(l.hi)}` + (l.why === 'aeb' ? `, and the AEB has a breakout that changes county at ${sta(l.sta)}.` : ', so the line is somewhere between them.');
  }

  function run(ctx, keys, o) {
    const B = window.FTBreak, el = document.createElement('div'); el.className = 'cty-ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'County line station');
    let i = 0, changed = false, was = document.activeElement;
    const close = () => { el.remove(); document.removeEventListener('keydown', key); if (was && was.isConnected) was.focus({ preventScroll: true }); if (changed && o.onChange) o.onChange(ctx); };
    const notNow = () => { try { sessionStorage.setItem(later(ctx), JSON.stringify([...new Set([...snoozed(ctx), ...keys.slice(i)])])); } catch (e) { /* private mode */ } close(); };
    const key = e => { if (e.key === 'Escape') notNow(); };
    const next = () => { i++; draw(); };
    function draw() {
      while (i < keys.length && !ctx.ctyLines.some(l => l.key === keys[i])) i++;
      if (i >= keys.length) { close(); return; }
      const l = ctx.ctyLines.find(x => x.key === keys[i]), known = l.sta != null, v0 = known ? sta(l.sta) : '';
      el.innerHTML = `<div class="cty-box"><h3>${known ? `Is the county line at ${esc(v0)}?` : 'What station is the county line at?'}</h3>
        <p><b>${esc(full(l.from))} to ${esc(full(l.to))}</b> on alignment \u201c${esc(l.a)}\u201d${keys.length > 1 ? ` (${i + 1} of ${keys.length})` : ''}. ${esc(evidence(l))}</p>
        <label for="ctySta">${known ? 'Station (change it if it is wrong)' : 'Station'}</label><input id="ctySta" autocomplete="off" autocapitalize="off" placeholder="like ${esc(sta(Math.round((l.lo + l.hi) / 200) * 100))}" value="${esc(v0)}">
        <div class="cty-err" role="alert"></div>
        <p style="margin:10px 0 0;font-size:.82em">Work before this station goes to the ${esc(title(l.from))} breakouts, and work after it to the ${esc(title(l.to))} ones. A note listed under a county heading keeps its county.</p>
        <div class="cty-btns"><button class="btn btn-secondary" data-later>${l.ask ? 'Not now' : 'Cancel'}</button><button class="btn btn-primary" data-ok></button></div></div>`;
      const inp = el.querySelector('input'), ok = el.querySelector('[data-ok]'), err = el.querySelector('.cty-err'); let warned = '';
      const label = () => { ok.textContent = known && inp.value.trim() === v0 ? 'Yes, that\u2019s right' : warned && warned === inp.value.trim() ? 'Save it anyway' : 'Save this station'; };
      inp.oninput = () => { if (inp.value.trim() !== warned) { warned = ''; err.textContent = ''; } label(); };
      inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ok.click(); } };
      el.querySelector('[data-later]').onclick = () => l.ask ? notNow() : close();
      ok.onclick = async () => {
        const t = inp.value.trim(), p = t === v0 && known ? { a: '', sta: l.sta } : B.parseStation(t, true);
        if (!p) { err.textContent = 'Type a station like 349+46.85'; return; }
        if (p.a && p.a !== l.a) { err.textContent = `That station is on \u201c${p.a}\u201d. This line is on \u201c${l.a}\u201d.`; return; }
        // notes under a county heading on the wrong side of it: most likely a typo
        if (t !== warned && !(known && t === v0) && l.lo <= l.hi && (p.sta < l.lo - TOL || p.sta > l.hi + TOL)) {
          const [c, at] = p.sta < l.lo ? [l.from, l.lo] : [l.to, l.hi]; warned = t; label();
          err.textContent = `The plans have ${full(c)} work ${p.sta < l.lo ? 'up to' : 'from'} ${sta(at)}, on the other side of ${sta(p.sta)}. Check the station, or save it anyway.`; return;
        }
        ok.disabled = true;
        const old = ctx.rec.lines[l.key];
        try { B.setCountyLine(ctx, l.key, p.sta); await window.ftSaveBreakouts(ctx.rec); }
        catch (e) { if (old) ctx.rec.lines[l.key] = old; else delete ctx.rec.lines[l.key]; ok.disabled = false; err.textContent = 'Could not save: ' + e.message; return; }
        changed = true; B.rebuild(ctx); next();
      };
      label(); ok.focus({ preventScroll: true });
    }
    document.body.appendChild(el); document.addEventListener('keydown', key); draw();
  }
  window.FTCtyAsk = { pending, auto, open, title, full };
})();
