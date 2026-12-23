/* Field Tools — sheet snippets for import previews (window.FTSnip)
 *
 * When a plan sheet or AEB import isn't sure about a row (most often on scanned PDFs read with OCR), the preview can
 * show a picture of that part of the source page under the row, so nobody has to hunt for it in the PDF.
 *
 *   src = { page, x0, y0, x1, y1, marks?: [{ x0, x1 }] }   in page points at scale 1 (rotation applied, top = 0),
 *         the same space as FTPlans.pageTextItems / the OCR words. x0..x1 × y0..y1 is the row; marks are the doubtful cells.
 *
 *   FTSnip.on()                     is the option on? (remembered on the device, on by default)
 *   FTSnip.toggleHtml(label)        checkbox that turns the option on / off
 *   FTSnip.onChange(fn)             called after the option is switched
 *   FTSnip.box(pdf, src, opts)      HTML for a snippet ('' when there is no source). Hidden while the option is off
 *                                   (html.ftsnip-off), unless opts.always (e.g. in an edit dialog)
 *   FTSnip.row(pdf, src, colspan)   the same as a table row to put under the row it shows
 *   FTSnip.mount(root)              draw the snippets inside root as they scroll into view
 *   FTSnip.render(pdf, src)         → { url, w, h, cx0 } (a JPEG kept as a blob URL, cached)
 *   FTSnip.keep(pdf, src)           → a small saved copy { img (data URL), w, h, mx, page } to store with a record that still
 *                                   needs a check; FTSnip.pic(saved) shows it again later, with no PDF
 *   FTSnip.review(opts)             step through the doubtful rows one at a time: the sheet, the values, Correct / Skip
 *   Snippets in a dialog (box opts.always / opts.zoom, pic(saved, caption, true), review) can be zoomed: mouse wheel,
 *   trackpad or two-finger pinch, double-click / double-tap, or the − / + buttons. They are drawn sharper for that.
 */
(function (root) {
  'use strict';
  const KEY = 'ft_snips';
  const ZOOM = 1.6;                 // CSS px per page point: plan text (6–8 pt) comes out readable on a phone
  const MAX_PX = 2.5e6;             // canvas pixel budget per snippet (phone memory); kept as a small JPEG afterwards
  const ZMAX = 5;                   // most a dialog snippet can be zoomed in (FTSnip zoom)
  const KEEP_SCALE = 2, KEEP_PX = 6e5;   // saved snippets (FTSnip.keep): small enough to keep dozens in a project and its backups
  const cache = new Map(), reg = new Map(), docIds = new WeakMap(), listeners = [];
  let nextDoc = 1, nextBox = 1, chain = Promise.resolve(), io = null;

  function on() { try { return localStorage.getItem(KEY) !== '0'; } catch (e) { return true; } }
  function set(v) {
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) {}
    document.querySelectorAll('input.ftsnip-cb').forEach(cb => { cb.checked = !!v; });
    document.documentElement.classList.toggle('ftsnip-off', !v);
    if (v) mount(document);
    listeners.forEach(fn => { try { fn(!!v); } catch (e) { console.error(e); } });
  }
  function onChange(fn) { listeners.push(fn); }
  function toggleHtml(label) {
    css();
    return `<label class="ftsnip-tog"><input type="checkbox" class="ftsnip-cb" ${on() ? 'checked' : ''} onchange="FTSnip.set(this.checked)"> ${label || 'Show the sheet under each row to check'}</label>`;
  }

  const noClip = ctx => new Proxy(ctx, { get(t, p) { if (p === 'clip') return () => {}; const v = t[p]; return typeof v === 'function' ? v.bind(t) : v; }, set(t, p, v) { t[p] = v; return true; } });
  const ok = s => s && s.page >= 1 && [s.x0, s.x1, s.y0, s.y1].every(v => typeof v === 'number' && isFinite(v)) && s.x1 > s.x0 && s.y1 >= s.y0;
  function keyOf(pdf, s) {
    if (!docIds.has(pdf)) docIds.set(pdf, nextDoc++);
    const r = v => Math.round(v);
    return [docIds.get(pdf), s.page, r(s.x0), r(s.y0), r(s.x1), r(s.y1), ...(s.marks || []).map(m => r(m.x0) + '-' + r(m.x1))].join('|');
  }

  // Render the row with some rows above and below it, the row tinted and the doubtful cells outlined
  // keep: a smaller picture at a fixed scale, to be saved with the record (FTSnip.keep)
  async function draw(pdf, s, keep, sharp) {
    const page = await pdf.getPage(s.page), full = page.getViewport({ scale: 1 });
    const rh = Math.max(4, s.y1 - s.y0), ctxH = Math.max(16, rh * 1.6);
    const cx0 = Math.max(0, s.x0 - 14), cx1 = Math.min(full.width, s.x1 + 14);
    const cy0 = Math.max(0, s.y0 - ctxH), cy1 = Math.min(full.height, s.y1 + ctxH);
    const w = cx1 - cx0, h = cy1 - cy0;
    if (w < 2 || h < 2) throw new Error('empty area');
    const dpr = Math.min(3, Math.max(1, root.devicePixelRatio || 1));
    const scale = keep ? Math.min(KEEP_SCALE, Math.sqrt(KEEP_PX / (w * h))) : Math.min(ZOOM * (sharp ? Math.max(2, dpr) * 2 : dpr), Math.sqrt(MAX_PX / (w * h)));
    const vp = page.getViewport({ scale, offsetX: -cx0 * scale, offsetY: -cy0 * scale });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: noClip(g), viewport: vp }).promise;
    const X = x => (x - cx0) * scale, Y = y => (y - cy0) * scale;
    g.fillStyle = 'rgba(255, 196, 0, 0.22)';
    g.fillRect(X(s.x0 - 4), Y(s.y0), (s.x1 - s.x0 + 8) * scale, rh * scale);
    g.strokeStyle = '#ea580c'; g.lineWidth = Math.max(2, scale * 0.9);
    for (const m of s.marks || []) g.strokeRect(X(m.x0 - 2), Y(s.y0 - 1), (m.x1 - m.x0 + 4) * scale, (rh + 2) * scale);
    try { page.cleanup(); } catch (e) {}
    // a JPEG blob instead of the canvas: a phone keeps dozens of these without running out of memory
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', keep ? 0.6 : 0.85));
    c.width = c.height = 0;
    if (!blob) throw new Error('no picture');
    const m = (s.marks || [])[0], mx = m ? ((m.x0 + m.x1) / 2 - cx0) * ZOOM : 0;
    if (keep) return { img: await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); }),
      w: Math.round(w * ZOOM), h: Math.round(h * ZOOM), mx: Math.round(mx), page: s.page };
    return { url: URL.createObjectURL(blob), w: w * ZOOM, h: h * ZOOM, cx0 };
  }
  // A snippet to save with a record that still needs a check, so it can be checked after the PDF is gone:
  // { img: JPEG data URL, w, h (CSS px), mx (CSS px of the first doubtful cell), page }, or null
  function keep(pdf, s) {
    if (!pdf || !ok(s)) return Promise.resolve(null);
    const p = chain.then(() => draw(pdf, s, true));
    chain = p.catch(() => {});
    return p.catch(() => null);
  }
  // HTML for a saved snippet (FTSnip.keep); always shown
  function pic(saved, caption, zoom) {
    if (!saved || !saved.img || !/^data:image\/jpeg;base64,/.test(saved.img)) return '';
    css();
    return `<div class="ftsnip ftsnip-keep ftsnip-saved${zoom ? ' ftsnip-zoom' : ''}" data-mx="${+saved.mx || 0}" onclick="event.stopPropagation()"><div class="ftsnip-cap">${esc(caption || ('Plan sheet, PDF page ' + (saved.page || '?') + ': the highlighted row'))}</div><div class="ftsnip-img"><img alt="Plan sheet" src="${saved.img}" style="width:${+saved.w || 300}px;height:${+saved.h || 60}px"></div></div>`;
  }
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // One at a time (memory), newest results kept for re-draws of the preview
  function render(pdf, s, sharp) {
    const k = keyOf(pdf, s) + (sharp ? '#z' : '');
    if (cache.has(k)) return cache.get(k);
    const p = chain.then(() => draw(pdf, s, false, sharp));
    chain = p.catch(() => {});
    cache.set(k, p);
    p.catch(() => cache.delete(k));
    if (cache.size > 150) { const old = cache.keys().next().value; const op = cache.get(old); cache.delete(old); op.then(r => URL.revokeObjectURL(r.url), () => {}); }
    return p;
  }

  function box(pdf, s, opts = {}) {
    if (!pdf || !ok(s)) return '';
    css();
    const id = 'snip' + (nextBox++);
    const zoom = !!(opts.always || opts.zoom);
    reg.set(id, { pdf, s, zoom });
    return `<div class="ftsnip${opts.always ? ' ftsnip-keep' : ''}${zoom ? ' ftsnip-zoom' : ''}" data-snip="${id}" onclick="event.stopPropagation()"><div class="ftsnip-cap">Page ${esc(pdf.ftLabel ? pdf.ftLabel(s.page) : s.page)}: the highlighted row${(s.marks || []).length ? ', doubtful values outlined' : ''}</div><div class="ftsnip-img"><span class="ftsnip-wait">Loading the sheet\u2026</span></div></div>`;
  }
  function row(pdf, s, colspan) { const b = box(pdf, s); return b ? `<tr class="ftsnip-tr"><td colspan="${colspan}">${b}</td></tr>` : ''; }
  async function fill(el) {
    const r = reg.get(el.dataset.snip); if (!r || el.dataset.done) return;
    el.dataset.done = '1';
    const holder = el.querySelector('.ftsnip-img');
    try {
      const pic = await render(r.pdf, r.s, r.zoom), img = new Image();
      img.alt = 'Page ' + r.s.page; img.style.width = pic.w + 'px'; img.style.height = pic.h + 'px';
      holder.innerHTML = ''; holder.appendChild(img);
      img.src = pic.url;
      // centre the first doubtful cell (or the row's start) when the snippet is wider than the screen
      const m = (r.s.marks || [])[0], cx0 = pic.cx0;
      if (m) holder.scrollLeft = Math.max(0, ((m.x0 + m.x1) / 2 - cx0) * ZOOM - holder.clientWidth / 2);
    } catch (e) { holder.innerHTML = '<span class="ftsnip-wait">Could not show this part of the sheet.</span>'; }
  }
  function mount(rootEl) {
    (rootEl || document).querySelectorAll('.ftsnip-zoom').forEach(zoomable);
    (rootEl || document).querySelectorAll('.ftsnip-saved:not([data-done])').forEach(el => {
      el.dataset.done = '1';
      const h = el.querySelector('.ftsnip-img'), go = () => { h.scrollLeft = Math.max(0, (+el.dataset.mx || 0) - h.clientWidth / 2); };
      requestAnimationFrame(go);
    });
    const els = [...(rootEl || document).querySelectorAll('.ftsnip[data-snip]:not([data-done])')];
    if (!els.length) return;
    if (!('IntersectionObserver' in root)) { els.filter(el => el.offsetParent).forEach(fill); return; }
    if (!io) io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); fill(e.target); } }), { rootMargin: '300px 0px' });
    els.forEach(el => io.observe(el));
  }

  // Zoom a dialog snippet: wheel / trackpad pinch (around the pointer), two-finger pinch, double-click or double-tap,
  // \u2212 / + buttons in the caption. Drag with the mouse (or one finger) to move around the zoomed picture.
  function zoomable(sn) {
    if (sn.dataset.zoomOn) return; sn.dataset.zoomOn = '1';
    const h = sn.querySelector('.ftsnip-img'), cap = sn.querySelector('.ftsnip-cap');
    if (!h || !cap) return;
    cap.insertAdjacentHTML('beforeend', '<span class="ftsnip-zb"><button type="button" data-z="-1" aria-label="Zoom out">\u2212</button><button type="button" data-z="0" aria-label="Back to normal size">1\u00d7</button><button type="button" data-z="1" aria-label="Zoom in">+</button></span>');
    const lbl = cap.querySelector('[data-z="0"]');
    let z = 1;
    const img = () => { const im = h.querySelector('img'); if (im && !im.dataset.bw) { im.dataset.bw = parseFloat(im.style.width) || im.offsetWidth; im.dataset.bh = parseFloat(im.style.height) || im.offsetHeight; } return im; };
    function zoomTo(nz, cx, cy) {
      const im = img(); if (!im || !+im.dataset.bw) return;
      const zmin = Math.min(1, Math.max(0.25, h.clientWidth / im.dataset.bw));
      nz = Math.max(zmin, Math.min(ZMAX, nz));
      if (Math.abs(nz - z) < 1e-3) return;
      if (cx == null) { cx = h.clientWidth / 2; cy = h.clientHeight / 2; }
      const px = (h.scrollLeft + cx) / z, py = (h.scrollTop + cy) / z;
      z = nz;
      im.style.width = im.dataset.bw * z + 'px'; im.style.height = im.dataset.bh * z + 'px';
      h.scrollLeft = px * z - cx; h.scrollTop = py * z - cy;
      lbl.textContent = (Math.round(z * 10) / 10) + '\u00d7';
      sn.classList.toggle('ftsnip-zoomed', z > 1.01);
    }
    const at = (x, y) => { const r = h.getBoundingClientRect(); return [x - r.left, y - r.top]; };
    cap.addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (!b) return; const d = +b.dataset.z; zoomTo(d ? z * (d > 0 ? 1.5 : 1 / 1.5) : 1); });
    h.addEventListener('wheel', e => {
      if (!img()) return;
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      zoomTo(z * Math.exp(-Math.max(-120, Math.min(120, dy)) * (e.ctrlKey ? 0.01 : 0.0025)), ...at(e.clientX, e.clientY));
    }, { passive: false });
    h.addEventListener('dblclick', e => { e.preventDefault(); zoomTo(z > 1.01 ? 1 : 2.5, ...at(e.clientX, e.clientY)); });
    // mouse drag pans (touch already scrolls natively)
    let drag = null;
    h.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button !== 0 || !img()) return; drag = { x: e.clientX, y: e.clientY, l: h.scrollLeft, t: h.scrollTop }; h.setPointerCapture(e.pointerId); e.preventDefault(); });
    h.addEventListener('pointermove', e => { if (!drag) return; h.scrollLeft = drag.l - (e.clientX - drag.x); h.scrollTop = drag.t - (e.clientY - drag.y); });
    const end = () => { drag = null; };
    h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
    // two-finger pinch; a quick second tap with one finger toggles 2.5\u00d7
    let pinch = null, lastTap = 0;
    const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    h.addEventListener('touchstart', e => {
      if (e.touches.length === 2) { pinch = { d: dist(e.touches) || 1, z }; e.preventDefault(); }
      else if (e.touches.length === 1) {
        const now = Date.now(), t = e.touches[0];
        if (now - lastTap < 300) { e.preventDefault(); zoomTo(z > 1.01 ? 1 : 2.5, ...at(t.clientX, t.clientY)); lastTap = 0; } else lastTap = now;
      }
    }, { passive: false });
    h.addEventListener('touchmove', e => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const t = e.touches;
      zoomTo(pinch.z * dist(t) / pinch.d, ...at((t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2));
    }, { passive: false });
    h.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
    h.addEventListener('gesturestart', e => e.preventDefault());   // iOS: don't zoom the whole page
  }

  let cssDone = false;
  function css() {
    if (cssDone || typeof document === 'undefined') return; cssDone = true;
    document.documentElement.classList.toggle('ftsnip-off', !on());
    const st = document.createElement('style');
    st.textContent = `.ftsnip{margin:6px 0 2px;border:1px solid var(--border-color,#cbd5e1);border-radius:8px;background:#fff;overflow:hidden;text-align:left;white-space:normal;cursor:default}
.ftsnip-cap{font-size:11px;font-weight:600;color:#475569;background:#f1f5f9;padding:3px 8px}
.ftsnip-img{overflow-x:auto;-webkit-overflow-scrolling:touch;min-height:40px;max-width:100%}
.ftsnip-img img{display:block;max-width:none}
.ftsnip-wait{display:block;padding:12px 8px;font-size:12px;color:#64748b}
.ftsnip-tog{display:flex;align-items:center;gap:8px;font-size:0.88em;margin:8px 0;cursor:pointer}
.ftsnip-tog input{width:18px;height:18px;flex:none}
.ftsnip-zoom .ftsnip-cap{display:flex;align-items:center;gap:8px}
.ftsnip-zb{margin-left:auto;display:flex;gap:4px;flex:none}
.ftsnip-zb button{min-width:30px;height:26px;padding:0 6px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;color:#0f172a;font-size:14px;font-weight:700;line-height:1;cursor:pointer}
.ftsnip-zoom .ftsnip-img{touch-action:pan-x pan-y;cursor:zoom-in;overscroll-behavior:contain}
.ftsnip-zoom.ftsnip-zoomed .ftsnip-img{cursor:grab}
.ftsnip-zoom .ftsnip-img img{user-select:none;-webkit-user-select:none;-webkit-user-drag:none}
tr.ftsnip-tr>td{padding:0 6px 6px!important;background:transparent!important;white-space:normal!important}
tr.ftsnip-tr .ftsnip{position:sticky;left:0;width:min(calc(100vw - 56px),900px)}
html.ftsnip-off .ftsnip:not(.ftsnip-keep),html.ftsnip-off tr.ftsnip-tr{display:none}`;
    document.head.appendChild(st);
  }

  // Union of boxes (rows that wrap onto more lines)
  function join(a, b) { if (!a) return b; if (!b) return a; return { ...a, x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }; }

  // ── Step through the values a reader wasn't sure of, one row at a time ──
  // FTSnip.review({ title, list, save, done, start })
  //   list[i] = { label, why, pdf + src (live PDF) | saved (FTSnip.keep), fields: [{ k, label, value, bad, options: [{ v, label }], mode }] }
  //   save(i, vals) is called with every field's typed value when the row is confirmed; return a string to show
  //   as an error (the row stays open), anything else moves on. done(checked) runs when the dialog closes.
  //   split(i, vals), optional: the reader joined two rows into one. Return [first, second] list entries (they
  //   replace row i; the first is shown), or a string to show as an error. Rows with canSplit === false get no button.
  function review(o) {
    css(); reviewCss();
    const list = o.list || [];
    if (!list.length) return;
    let i = Math.max(0, Math.min(list.length - 1, o.start || 0)), busy = false;
    const checked = new Set();
    const ov = document.createElement('div');
    ov.className = 'ftrv-ov'; ov.setAttribute('role', 'dialog');
    document.body.appendChild(ov);
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); if (o.done) o.done(checked.size); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    function show() {
      const it = list[i], last = i === list.length - 1;
      const sn = it.saved ? pic(it.saved, '', true) : it.pdf && it.src ? box(it.pdf, it.src, { always: true }) : '';
      ov.innerHTML = `<div class="ftrv">
        <div class="ftrv-hd"><b>${esc(o.title || 'Check against the plan sheet')}</b><span class="ftrv-n">${i + 1} of ${list.length}${checked.size ? ' \u00b7 ' + checked.size + ' checked' : ''}</span><button type="button" class="ftrv-x" data-a="close" aria-label="Close">\u00d7</button></div>
        <div class="ftrv-body">
          <div class="ftrv-lbl">${esc(it.label)}${checked.has(i) ? ' <span class="ftrv-ok">\u2713 checked</span>' : ''}</div>
          ${it.why ? `<div class="ftrv-why">${esc(it.why)}</div>` : ''}
          ${sn || '<div class="ftrv-none">No picture of the sheet for this one (it was imported before pictures were kept). Compare with the plan sheet.</div>'}
          <div class="ftrv-hint">Type what the plan sheet says${(it.fields || []).some(f => (f.options || []).length) ? ', or tap one of the readings' : ''}. Boxes in orange are the ones the reader wasn\u2019t sure of. ${'ontouchstart' in root ? 'Pinch or double-tap' : 'Scroll or double-click'} the picture to zoom.</div>
          <div class="ftrv-fields">${(it.fields || []).map((f, j) => `<label class="ftrv-f${f.bad ? ' bad' : ''}"><span>${esc(f.label)}</span>
            <input type="text" data-k="${esc(f.k)}" value="${esc(f.value ?? '')}" autocomplete="off" autocapitalize="characters" ${f.mode ? `inputmode="${esc(f.mode)}"` : ''}>
            ${(f.options || []).length ? `<span class="ftrv-opts">${f.options.map(op => `<button type="button" data-j="${j}" data-v="${esc(op.v)}">${esc(op.label || op.v)}</button>`).join('')}</span>` : ''}</label>`).join('')}</div>
          ${o.split && it.canSplit !== false ? '<button type="button" class="ftrv-split" data-a="split">\u2702 Split: these are two rows on the sheet</button>' : ''}
          <div class="ftrv-err"></div>
        </div>
        <div class="ftrv-btns">
          <button type="button" class="ftrv-b" data-a="back" ${i ? '' : 'disabled'}>\u2039 Back</button>
          <button type="button" class="ftrv-b" data-a="skip">${last ? 'Skip, finish' : 'Skip'}</button>
          <button type="button" class="ftrv-b pri" data-a="save">${last ? 'Correct, finish' : 'Correct, next \u203a'}</button>
        </div></div>`;
      mount(ov);
      const first = ov.querySelector('.ftrv-f.bad input') || ov.querySelector('.ftrv-f input');
      // no automatic focus on phones: the keyboard would cover the picture
      if (first && !('ontouchstart' in root)) first.focus();
    }
    const next = () => { if (i < list.length - 1) { i++; show(); } else close(); };
    ov.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b || busy) return;
      if (b.dataset.v != null) { const inp = ov.querySelectorAll('.ftrv-f input')[+b.dataset.j]; inp.value = b.dataset.v; inp.closest('.ftrv-f').classList.add('picked'); return; }
      const a = b.dataset.a;
      if (a === 'close') close();
      else if (a === 'back') { if (i) { i--; show(); } }
      else if (a === 'skip') next();
      else if (a === 'split') {
        const vals = {};
        ov.querySelectorAll('.ftrv-f input').forEach(inp => { vals[inp.dataset.k] = inp.value.trim(); });
        busy = true;
        let r;
        try { r = await o.split(i, vals); } catch (err) { r = err.message || String(err); }
        busy = false;
        if (typeof r === 'string' || !Array.isArray(r) || r.length !== 2) { ov.querySelector('.ftrv-err').textContent = typeof r === 'string' ? r : 'Could not split this row'; return; }
        list.splice(i, 1, r[0], r[1]);
        const moved = [...checked].map(k => k > i ? k + 1 : k); checked.clear(); moved.forEach(k => { if (k !== i) checked.add(k); });
        show();
        ov.querySelector('.ftrv-err').textContent = 'Split in two: type the first row\u2019s values, then Correct, next for the second.';
      }
      else if (a === 'save') {
        const vals = {};
        ov.querySelectorAll('.ftrv-f input').forEach(inp => { vals[inp.dataset.k] = inp.value.trim(); });
        busy = true;
        let r;
        try { r = await o.save(i, vals); } catch (err) { r = err.message || String(err); }
        busy = false;
        if (typeof r === 'string' && r) { ov.querySelector('.ftrv-err').textContent = r; return; }
        checked.add(i); next();
      }
    });
    ov.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.ftrv-f input')) { e.preventDefault(); ov.querySelector('[data-a="save"]').click(); } });
    show();
    return { close };
  }
  let rvCss = false;
  function reviewCss() {
    if (rvCss) return; rvCss = true;
    const st = document.createElement('style');
    st.textContent = `.ftrv-ov{position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,.55);display:flex;align-items:flex-end;justify-content:center}
.ftrv{background:var(--ui-bg,#fff);color:var(--ui-ink,#0f172a);width:100%;max-width:760px;max-height:94vh;display:flex;flex-direction:column;border-radius:14px 14px 0 0;box-shadow:0 -6px 30px rgba(0,0,0,.25);padding-bottom:env(safe-area-inset-bottom)}
@media (min-width:700px){.ftrv-ov{align-items:center}.ftrv{border-radius:14px}}
.ftrv-hd{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--ui-line,#e2e8f0)}
.ftrv-hd b{flex:1;font-size:1em}.ftrv-n{font-size:.85em;color:var(--ui-muted,#64748b);white-space:nowrap}
.ftrv-x{border:0;background:none;font-size:26px;line-height:1;color:inherit;cursor:pointer;padding:0 4px}
.ftrv-body{overflow:auto;padding:10px 14px;-webkit-overflow-scrolling:touch}
.ftrv-lbl{font-weight:700;font-size:1.02em}.ftrv-ok{color:#16a34a;font-weight:700;font-size:.85em}
.ftrv-why{font-size:.85em;color:var(--ui-warn,#9a3412);margin-top:2px}
.ftrv-none{font-size:.85em;color:var(--ui-muted,#64748b);border:1px dashed var(--ui-line-strong,#cbd5e1);border-radius:8px;padding:10px;margin:8px 0}
.ftrv-hint{font-size:.8em;color:var(--ui-muted,#64748b);margin:8px 0 4px}
.ftrv-fields{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px}
.ftrv-f{display:flex;flex-direction:column;gap:3px;font-size:.8em;color:var(--ui-ink-2,#475569)}
.ftrv-f input{font-size:16px;padding:8px;border:1px solid var(--ui-line-strong,#cbd5e1);border-radius:8px;background:var(--ui-surface,#fff);color:var(--ui-ink,#0f172a);width:100%;box-sizing:border-box;font-variant-numeric:tabular-nums}
.ftrv-f.bad input{border:2px solid #ea580c;background:#fff7ed;color:#0f172a}
.ftrv-f.picked input{border-color:#16a34a}
.ftrv-opts{display:flex;flex-wrap:wrap;gap:4px}
.ftrv-opts button{font-size:13px;padding:4px 9px;border-radius:14px;border:1px solid #ea580c;background:#fff7ed;color:#9a3412;cursor:pointer}
.ftrv-err{color:#dc2626;font-size:.85em;min-height:1em;margin-top:6px}
.ftrv-split{margin-top:10px;font-size:14px;padding:7px 12px;border-radius:9px;border:1px dashed var(--ui-line-strong,#94a3b8);background:none;color:inherit;cursor:pointer}
.ftrv-btns{display:flex;gap:8px;padding:10px 14px;border-top:1px solid var(--ui-line,#e2e8f0)}
.ftrv-b{flex:1;padding:11px 6px;font-size:15px;font-weight:600;border-radius:10px;border:1px solid var(--ui-line-strong,#cbd5e1);background:var(--ui-surface-2,#f1f5f9);color:inherit;cursor:pointer}
.ftrv-b.pri{flex:1.6;background:var(--ui-accent-strong,#2563eb);border-color:var(--ui-accent-strong,#2563eb);color:#fff}
.ftrv-b:disabled{opacity:.4}
.ftrv .ftsnip-img{max-height:38vh;overflow:auto}`;
    document.head.appendChild(st);
  }

  root.FTSnip = { on, set, onChange, toggleHtml, box, row, mount, render, join, keep, pic, review, ZOOM };
})(typeof window !== 'undefined' ? window : globalThis);
