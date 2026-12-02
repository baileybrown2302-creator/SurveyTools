/* Field Tools UI - shared look for every page (Beta redesign).
   Load as the first script in <head>:  <script src="lib/ft-ui.js"></script>
   - Themes: Auto (follows the phone) / Light / Dark, stored in localStorage 'ft_ui_theme'.
     Dark also sets data-theme="high-contrast" so each page's own dark rules keep working.
     Main app's 'ft_theme' is read once for the starting value and never written.
   - Any theme button (#themeBtn, .theme-btn, #themeToggle) cycles Auto -> Light -> Dark.
   - FTUI.icon(name) returns an inline SVG line icon; emoji in the page are swapped for these icons. */
(function () {
  'use strict';
  var root = document.documentElement;
  var KEY = 'ft_ui_theme';
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : { matches: false };

  function getPref() {
    var v = null;
    try { v = localStorage.getItem(KEY); } catch (e) {}
    if (v === 'auto' || v === 'light' || v === 'dark') return v;
    try { if (localStorage.getItem('ft_theme') === 'high-contrast') return 'dark'; } catch (e) {}
    return 'auto';
  }
  function resolved(p) { p = p || getPref(); return p === 'auto' ? (mq.matches ? 'dark' : 'light') : p; }

  var applying = false;
  function apply() {
    applying = true;
    var dark = resolved() === 'dark';
    root.setAttribute('data-ui', '');
    root.setAttribute('data-ui-theme', dark ? 'dark' : 'light');
    if (dark) { if (root.getAttribute('data-theme') !== 'high-contrast') root.setAttribute('data-theme', 'high-contrast'); }
    else if (root.hasAttribute('data-theme')) root.removeAttribute('data-theme');
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', dark ? '#0d1013' : '#f2f3f5');
    renderThemeButtons();
    applying = false;
  }

  // Pages toggle data-theme themselves on load; keep ours authoritative.
  new MutationObserver(function () {
    if (applying) return;
    var want = resolved() === 'dark';
    if (want !== (root.getAttribute('data-theme') === 'high-contrast')) apply();
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply);
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(); });

  function setTheme(p) {
    try { localStorage.setItem(KEY, p); } catch (e) {}
    apply();
    window.dispatchEvent(new CustomEvent('ftthemechange', { detail: { pref: p, theme: resolved(p) } }));
  }
  function cycleTheme() { var o = ['auto', 'light', 'dark']; setTheme(o[(o.indexOf(getPref()) + 1) % 3]); }

  /* -- Icons (24x24, 1.75 stroke, currentColor) -- */
  var P = {
    back: '<path d="M15 18l-6-6 6-6"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>',
    auto: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 000-17z" fill="currentColor" stroke="none"/>',
    folder: '<path d="M3.5 7.5a2 2 0 012-2h4l2 2h7a2 2 0 012 2v8a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/>',
    folderOpen: '<path d="M3.5 18V7.5a2 2 0 012-2h4l2 2h6a2 2 0 012 2V11"/><path d="M3.5 18l2.6-6.2a1.5 1.5 0 011.4-.8h13l-2.7 7z"/>',
    layers: '<path d="M12 3.5l8.5 4.5-8.5 4.5L3.5 8z"/><path d="M3.5 12.5l8.5 4.5 8.5-4.5"/><path d="M3.5 16.5l8.5 4.5 8.5-4.5" opacity=".55"/>',
    compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    camera: '<path d="M4 8.5a2 2 0 012-2h1.8l1.4-2h5.6l1.4 2H18a2 2 0 012 2v9a2 2 0 01-2 2H6a2 2 0 01-2-2z"/><circle cx="12" cy="13" r="3.5"/>',
    level: '<path d="M4.5 9.5h12a2 2 0 012 2v0a2 2 0 01-2 2h-12z"/><path d="M18.5 11.5H21"/><path d="M8 13.5L5 21M11 13.5V21M14 13.5l3 7.5"/><path d="M8 9.5V7h5v2.5"/>',
    tripod: '<path d="M9 4h6v4H9z"/><path d="M12 8v3M12 11l-6 9M12 11v9M12 11l6 9"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    flask: '<path d="M9.5 3.5h5M10.5 3.5v5.2L5.2 18a1.8 1.8 0 001.6 2.5h10.4a1.8 1.8 0 001.6-2.5L13.5 8.7V3.5"/><path d="M7.5 14.5h9"/>',
    clipboard: '<rect x="5.5" y="4.5" width="13" height="16.5" rx="2"/><path d="M9 4.5V3.5h6v1M9 10h6M9 13.5h6M9 17h3.5"/>',
    pin: '<path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0113 0c0 4.9-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    ruler: '<path d="M3.5 15.5l12-12 5 5-12 12z"/><path d="M7 12l2 2M10 9l1.5 1.5M13 6l2 2"/>',
    angle: '<path d="M4 20h16M4 20L15 5"/><path d="M9 20a5 5 0 00-1.5-3.6"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    trash: '<path d="M4.5 7h15M10 7V4.5h4V7M6.5 7l1 13h9l1-13"/><path d="M10 11v5.5M14 11v5.5"/>',
    edit: '<path d="M14.5 5.5l4 4L8 20H4v-4z"/><path d="M12.5 7.5l4 4"/>',
    download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
    upload: '<path d="M12 16V5M7 9.5l5-5 5 5M5 20h14"/>',
    share: '<path d="M12 15V3.5M8 7.5l4-4 4 4"/><path d="M8 11H6.5a2 2 0 00-2 2v6a2 2 0 002 2h11a2 2 0 002-2v-6a2 2 0 00-2-2H16"/>',
    print: '<path d="M7 9V3.5h10V9"/><rect x="3.5" y="9" width="17" height="8" rx="2"/><path d="M7 14h10v6.5H7z"/>',
    save: '<path d="M5 3.5h11l3.5 3.5v12a1.5 1.5 0 01-1.5 1.5H6A1.5 1.5 0 014.5 19V5"/><path d="M8 3.5v5h7v-5M8 20.5v-6h8v6"/>',
    file: '<path d="M6 3.5h8l4.5 4.5v12.5H6z"/><path d="M14 3.5V8h4.5"/>',
    note: '<path d="M6 3.5h8l4.5 4.5v12.5H6z"/><path d="M14 3.5V8h4.5M9 12h6M9 15.5h6"/>',
    box: '<path d="M3.5 7.5L12 3.5l8.5 4v9L12 20.5l-8.5-4z"/><path d="M3.5 7.5L12 11.5l8.5-4M12 11.5v9"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 018 0v3"/>',
    warning: '<path d="M12 4l9 16H3z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.3" r=".6" fill="currentColor"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="8" r=".6" fill="currentColor"/>',
    calendar: '<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    loop: '<path d="M17 4.5l3 3-3 3"/><path d="M20 7.5H8.5a4.5 4.5 0 00-4.5 4.5"/><path d="M7 19.5l-3-3 3-3"/><path d="M4 16.5h11.5a4.5 4.5 0 004.5-4.5"/>',
    refresh: '<path d="M20 11.5a8 8 0 10-2.3 5.6"/><path d="M20 4.5v7h-7"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
    map: '<path d="M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2z"/><path d="M9 4.5v13M15 6.5v13"/>',
    signal: '<path d="M5 19.5v-3M9.5 19.5v-6.5M14 19.5V9.5M18.5 19.5V5.5"/>',
    satellite: '<path d="M7 10l3-3 7 7-3 3z"/><path d="M5 12l2-2M12 5l2-2M14.5 19.5a5 5 0 005-5M14.5 16.5a2 2 0 002-2"/>',
    road: '<path d="M8 3.5L4 20.5M16 3.5l4 17M12 4.5v2.5M12 10.5v3M12 17v3"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="9.5" r="1.7"/><path d="M20.5 16l-5-5-8.5 8.5"/>',
    microscope: '<path d="M9 3.5l4 2-3.5 7-4-2z"/><path d="M11 9.5l2 1M5 20.5h14M8 17.5h5a5 5 0 003.5-8.5"/>',
    rock: '<path d="M4 17.5l2.5-7 5-4 6 2.5 2.5 8.5z"/><path d="M6.5 10.5l4.5 2 6.5-3.5M11 12.5l-1.5 5"/>',
    user: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5a7.5 7.5 0 0115 0"/>',
    chart: '<path d="M4 4v16h16"/><path d="M8 15.5v-4M12 15.5v-8M16 15.5v-6"/>',
    bolt: '<path d="M13 3L5.5 13.5H12L11 21l7.5-10.5H12z"/>',
    sign: '<path d="M12 3.5v17M6 5.5h11l2.5 2.5L17 10.5H6zM8.5 13.5h-3L4 15l1.5 1.5H15"/>',
    sweep: '<path d="M14 4l-3.5 8M7 12.5h9l1.5 8h-12z"/><path d="M9 20.5l.5-4M13 20.5v-4"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>',
    party: '<path d="M4 20l5.5-14 8.5 8.5z"/><path d="M14 5.5l1-2M18.5 10l2-1M17 6.5l2.5-2.5"/>',
    ban: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
    skip: '<path d="M5.5 6l8 6-8 6zM17.5 6v12"/>',
    hourglass: '<path d="M7 3.5h10M7 20.5h10M8 3.5c0 5 8 5 8 8.5s-8 3.5-8 8.5M16 3.5c0 5-8 5-8 8.5s8 3.5 8 8.5"/>',
    expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    inbox: '<path d="M3.5 13.5l2.5-8h12l2.5 8v6h-17z"/><path d="M3.5 13.5H9l1 2h4l1-2h5.5"/>',
    home: '<path d="M4 11l8-7 8 7"/><path d="M6 9.5v10.5h12V9.5"/>',
    station: '<path d="M4 12h16"/><path d="M6 9v6M12 7.5v9M18 9v6"/>'
  };
  function icon(name, cls) {
    var b = P[name] || P.info;
    return '<svg class="ft-ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' + b + '</svg>';
  }

  // Emoji -> icon. Plain symbols (arrows, check marks, crosses) are kept: they read fine as type.
  var EMO = {
    '\u{1F4C1}': 'folder', '\u{1F4C2}': 'folderOpen', '\u{1F5C2}': 'layers', '\u{1F9ED}': 'compass', '\u{1F4F8}': 'camera',
    '\u{1F4F7}': 'camera', '\u{1F4E1}': 'tripod', '\u{1F50D}': 'search', '\u{1F9EA}': 'flask', '\u{1F52D}': 'level',
    '\u{1F4CB}': 'clipboard', '\u{1F4CD}': 'pin', '\u{1F4CC}': 'pin', '\u{1F4D0}': 'angle', '\u{1F3AF}': 'target',
    '\u{1F4CF}': 'ruler', '\u{1F319}': 'moon', '\u2600': 'sun', '\u{1F5D1}': 'trash', '\u270F': 'edit', '\u2B07': 'download',
    '\u2B06': 'upload', '\u{1F512}': 'lock', '\u2705': 'check', '\u{1F4C4}': 'file', '\u{1F4E6}': 'box', '\u{1F52C}': 'microscope',
    '\u{1FAA8}': 'rock', '\u{1F4BE}': 'save', '\u{1F5A8}': 'print', '\u{1F4DD}': 'note', '\u{1F4C5}': 'calendar', '\u{1F4F6}': 'signal',
    '\u{1F5FA}': 'map', '\u{1F504}': 'refresh', '\u{1F6E3}': 'road', '\u{1F5BC}': 'image', '\u2699': 'gear', '\u{1F4E4}': 'share',
    '\u23ED': 'skip', '\u{1F501}': 'loop', '\u{1F464}': 'user', '\u{1FAA7}': 'sign', '\u{1F9F9}': 'sweep', '\u26A1': 'bolt',
    '\u{1F4CA}': 'chart', '\u{1F389}': 'party', '\u{1F6AB}': 'ban', '\u23F3': 'hourglass', '\u{1F4F1}': 'phone',
    '\u{1F4E5}': 'inbox', '\u{1F6F0}': 'satellite', '\u26A0\uFE0F': 'warning',
    '\u{1F3E0}': 'home', '\u{1F4B2}': 'clipboard', '\u{1F525}': 'road', '\u{1F4C8}': 'chart'
  };
  // Emoji-presentation characters (plus FE0F variants of text symbols).
  var RE = /(?:[\u{1F300}-\u{1FAFF}]|[\u2600-\u27BF\u2B00-\u2BFF\u23E9-\u23FA]\uFE0F|[\u2705\u2B06\u2B07\u23ED\u23F3\u26A1])\uFE0F?/gu;
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, NOSCRIPT: 1, svg: 1, SVG: 1, CODE: 1, PRE: 1 };
  var PLAIN = { OPTION: 1, OPTGROUP: 1, TITLE: 1, SELECT: 1 };

  function lookup(e) {
    var k = e.replace(/\uFE0F$/, '');
    return EMO[e] || EMO[k] || null;
  }
  function fixText(node) {
    var t = node.nodeValue;
    if (!t || !RE.test(t)) return;
    RE.lastIndex = 0;
    var p = node.parentNode;
    if (!p || p.closest && p.closest('.ft-keep-emoji,[contenteditable="true"]')) return;
    if (PLAIN[p.nodeName]) { node.nodeValue = t.replace(RE, '').replace(/^\s+/, ''); return; }
    var html = '', last = 0, m;
    RE.lastIndex = 0;
    while ((m = RE.exec(t))) {
      html += esc(t.slice(last, m.index));
      var name = lookup(m[0]);
      if (name) html += icon(name, 'ft-emo');
      last = m.index + m[0].length;
      if (!name && t.charAt(last) === ' ') last++;
    }
    html += esc(t.slice(last));
    var span = document.createElement('span');
    span.className = 'ft-emo-wrap';
    span.innerHTML = html;
    // A text node that was only an emoji (an icon slot) -> just the icon.
    if (span.childNodes.length === 1) p.replaceChild(span.firstChild, node);
    else {
      var frag = document.createDocumentFragment();
      while (span.firstChild) frag.appendChild(span.firstChild);
      p.replaceChild(frag, node);
    }
  }
  function esc(s) { return s.replace(/[&<>]/g, function (c) { return c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'; }); }
  function walk(n) {
    if (!n) return;
    if (n.nodeType === 3) { fixText(n); return; }
    if (n.nodeType !== 1 || SKIP[n.nodeName]) return;
    if (n.classList && n.classList.contains('ft-keep-emoji')) return;
    var c = n.firstChild;
    while (c) { var nx = c.nextSibling; walk(c); c = nx; }
  }

  /* -- Theme buttons -- */
  var LBL = { auto: 'Auto', light: 'Light', dark: 'Dark' };
  function isThemeBtn(el) { return el && el.matches && el.matches('#themeBtn, .theme-btn, #themeToggle, [data-ft-theme]'); }
  function renderThemeButtons() {
    if (!document.body) return;
    var p = getPref();
    var ic = p === 'auto' ? 'auto' : p === 'dark' ? 'moon' : 'sun';
    document.querySelectorAll('#themeBtn, .theme-btn, #themeToggle, [data-ft-theme]').forEach(function (b) {
      if (b.getAttribute('data-ft-rendered') === p) return;
      b.setAttribute('data-ft-rendered', p);
      b.classList.add('ft-theme-btn');
      b.innerHTML = icon(ic) + '<span class="ft-theme-lbl">' + LBL[p] + '</span>';
      b.setAttribute('aria-label', 'Theme: ' + LBL[p] + ' (tap to change)');
      b.title = 'Theme: ' + LBL[p];
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('#themeBtn, .theme-btn, #themeToggle, [data-ft-theme]');
    if (!b) return;
    e.preventDefault(); e.stopImmediatePropagation();
    cycleTheme();
  }, true);

  function start() {
    apply();
    walk(document.body);
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (r.type === 'characterData') { fixText(r.target); continue; }
        // A page rewrote a theme button's text (its old toggle code) -> render ours again.
        if (isThemeBtn(r.target)) {
          if (!r.target.querySelector('.ft-theme-lbl')) { r.target.removeAttribute('data-ft-rendered'); renderThemeButtons(); }
          continue;
        }
        for (var j = 0; j < r.addedNodes.length; j++) walk(r.addedNodes[j]);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  apply();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  // Pages often set the theme button text in their own init after load.
  window.addEventListener('load', function () { document.querySelectorAll('[data-ft-rendered]').forEach(function (b) { b.removeAttribute('data-ft-rendered'); }); renderThemeButtons(); });

  window.FTUI = { icon: icon, setTheme: setTheme, cycleTheme: cycleTheme, theme: function () { return resolved(); }, pref: getPref, deEmoji: walk };
})();
