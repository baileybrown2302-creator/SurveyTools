/* Field Tools Office: loaded first on every page in desktop/app/ (added by tools/build_desktop.py).
   When the page is shown inside the office shell (desktop/index.html) it:
     - hides the phone "‹ Menu" links (the shell's sidebar replaces them)
     - sends the app's own home page back to the shell's dashboard
     - tells the shell which page is open, so the sidebar and the address bar follow along
   Opened on its own (not in the shell) the page behaves exactly like the main app. */
(function () {
  var shell = null;
  try { if (window.parent !== window && window.parent.ftShell) shell = window.parent.ftShell; } catch (e) { shell = null; }
  if (!shell) return;
  var root = document.documentElement;
  root.classList.add('ft-in-shell');
  var page = (location.pathname.split('/').pop() || 'index.html');
  if (page === 'index.html') { shell.home(); return; }
  var css = document.createElement('style');
  css.textContent = 'html.ft-in-shell a[href="index.html"]{display:none !important}';
  root.appendChild(css);
  shell.framed(page + location.search, '');
  document.addEventListener('DOMContentLoaded', function () { shell.framed(page + location.search, document.title); });
  // Links back to the app home go to the shell dashboard instead
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a && a.getAttribute('href') === 'index.html') { e.preventDefault(); shell.home(); }
  }, true);
  // Theme changes in a page reach the shell (they share the ft_theme setting)
  new MutationObserver(function () { shell.theme(root.getAttribute('data-theme')); })
    .observe(root, { attributes: true, attributeFilter: ['data-theme'] });
})();
