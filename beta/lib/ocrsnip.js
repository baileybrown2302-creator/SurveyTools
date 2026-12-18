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
 */
(function (root) {
  'use strict';
  const KEY = 'ft_snips';
  const ZOOM = 1.6;                 // CSS px per page point: plan text (6–8 pt) comes out readable on a phone
  const MAX_PX = 2.5e6;             // canvas pixel budget per snippet (phone memory); kept as a small JPEG afterwards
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
  async function draw(pdf, s) {
    const page = await pdf.getPage(s.page), full = page.getViewport({ scale: 1 });
    const rh = Math.max(4, s.y1 - s.y0), ctxH = Math.max(16, rh * 1.6);
    const cx0 = Math.max(0, s.x0 - 14), cx1 = Math.min(full.width, s.x1 + 14);
    const cy0 = Math.max(0, s.y0 - ctxH), cy1 = Math.min(full.height, s.y1 + ctxH);
    const w = cx1 - cx0, h = cy1 - cy0;
    if (w < 2 || h < 2) throw new Error('empty area');
    const dpr = Math.min(3, Math.max(1, root.devicePixelRatio || 1));
    const scale = Math.min(ZOOM * dpr, Math.sqrt(MAX_PX / (w * h)));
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
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.85));
    c.width = c.height = 0;
    if (!blob) throw new Error('no picture');
    return { url: URL.createObjectURL(blob), w: w * ZOOM, h: h * ZOOM, cx0 };
  }
  // One at a time (memory), newest results kept for re-draws of the preview
  function render(pdf, s) {
    const k = keyOf(pdf, s);
    if (cache.has(k)) return cache.get(k);
    const p = chain.then(() => draw(pdf, s));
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
    reg.set(id, { pdf, s });
    return `<div class="ftsnip${opts.always ? ' ftsnip-keep' : ''}" data-snip="${id}" onclick="event.stopPropagation()"><div class="ftsnip-cap">Page ${s.page}: the highlighted row${(s.marks || []).length ? ', doubtful values outlined' : ''}</div><div class="ftsnip-img"><span class="ftsnip-wait">Loading the sheet\u2026</span></div></div>`;
  }
  function row(pdf, s, colspan) { const b = box(pdf, s); return b ? `<tr class="ftsnip-tr"><td colspan="${colspan}">${b}</td></tr>` : ''; }
  async function fill(el) {
    const r = reg.get(el.dataset.snip); if (!r || el.dataset.done) return;
    el.dataset.done = '1';
    const holder = el.querySelector('.ftsnip-img');
    try {
      const pic = await render(r.pdf, r.s), img = new Image();
      img.alt = 'Page ' + r.s.page; img.style.width = pic.w + 'px'; img.style.height = pic.h + 'px';
      holder.innerHTML = ''; holder.appendChild(img);
      img.src = pic.url;
      // centre the first doubtful cell (or the row's start) when the snippet is wider than the screen
      const m = (r.s.marks || [])[0], cx0 = pic.cx0;
      if (m) holder.scrollLeft = Math.max(0, ((m.x0 + m.x1) / 2 - cx0) * ZOOM - holder.clientWidth / 2);
    } catch (e) { holder.innerHTML = '<span class="ftsnip-wait">Could not show this part of the sheet.</span>'; }
  }
  function mount(rootEl) {
    const els = [...(rootEl || document).querySelectorAll('.ftsnip[data-snip]:not([data-done])')];
    if (!els.length) return;
    if (!('IntersectionObserver' in root)) { els.filter(el => el.offsetParent).forEach(fill); return; }
    if (!io) io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); fill(e.target); } }), { rootMargin: '300px 0px' });
    els.forEach(el => io.observe(el));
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
tr.ftsnip-tr>td{padding:0 6px 6px!important;background:transparent!important;white-space:normal!important}
tr.ftsnip-tr .ftsnip{position:sticky;left:0;width:min(calc(100vw - 56px),900px)}
html.ftsnip-off .ftsnip:not(.ftsnip-keep),html.ftsnip-off tr.ftsnip-tr{display:none}`;
    document.head.appendChild(st);
  }

  // Union of boxes (rows that wrap onto more lines)
  function join(a, b) { if (!a) return b; if (!b) return a; return { ...a, x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }; }

  root.FTSnip = { on, set, onChange, toggleHtml, box, row, mount, render, join, ZOOM };
})(typeof window !== 'undefined' ? window : globalThis);
