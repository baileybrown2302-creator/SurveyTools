const CACHE_NAME = 'survey-tool-beta-v86';
const ASSETS = [
  './',
  './index.html',
  './grade.html',
  './leveling_home.html',
  './materials.html',
  './project_manager.html',
  './sync.html',
  './soilcompaction.html',
  './thinlift.html',
  './leveling.html',
  './area.html',
  './hma.html',
  './manifest.json',
  './db.js',
  './icon.png',
  './controlpoints.html',
  './planset.html',
  './structures.html',
  './rebar.html',
  './lib/rebar.js',
  './breakouts.html',
  './quantities.html',
  './export.html',
  './sli_export.html',
  './lib/breakouts.js', './lib/bkask.js', './lib/overlap.js', './lib/plannotes.js',
  './lib/ctyask.js',
  './lib/structexport.js',
  './lib/qtynav.js',
  './lib/search.js',
  './lib/aebread.js',
  './lib/sliexport.js',
  './lib/slipanel.js',
  './lib/structlists.js',
  './lib/sumsheets.js',
  './manuals.html',
  './lib/manuals.js',
  './lib/ocrsnip.js',
  './csvconverter.html',
  './bidestimate.html',
  './transfer.html',
  './lib/qrcode.min.js',
  './lib/peerjs.min.js',
  './lib/fttransfer.js',
  './lib/sync.js',
  './lib/jsQR.js',
  './stationing.html',
  './alignment_photo.html',
  './lib/alignments.js',
  './lib/desktop.css',
  './lib/ft-ui.css',
  './lib/ft-ui.js',
  './lib/desktop.js',
  './lib/betaseed.js',
  './lib/fullbackup.js',
  './lib/sample_alignment.xml',
  './lib/stationfield.js',
  './lib/stationmap.js',
  './lib/sheetlayers.js',
  './lib/levelmap.js',
  './lib/leaflet/leaflet.js',
  './lib/leaflet/leaflet.css',
  './lib/leaflet/images/layers.png',
  './lib/leaflet/images/layers-2x.png',
  './lib/stationing.js',
  './lib/stationing.css',
  './lib/piexif.js',
  './lib/printpdf.js',
  './lib/jspdf.umd.min.js',
  './lib/html2canvas.min.js',
  './lib/plansheets.js',
  './lib/schedules.js',
  './lib/xlsxwrite.js',
  './schedules.html',
  './lib/pdfjs/pdf.min.js',
  './lib/pdfjs/pdf.worker.min.js'
];
// The How-To Manual (PDF, ~4 MB) and the Quick Start guide live in their own cache that survives app updates, so a new version
// doesn't download it again and a slow download can't hold up an update. Refreshed whenever it is opened online.
const MANUAL_URL = new URL('../manual/Field_Tools_Manual.pdf', self.location).href;
const QUICK_URL = new URL('../manual/Field_Tools_Quick_Start.pdf', self.location).href;  // the Quick Start guide shares that cache
const MANUAL_CACHE = 'ft-manual';
// The OCR engine for scanned plan sheets (~11 MB) is saved the first time it is used, in its own cache that survives
// updates (the files never change under the same name). Not downloaded at install.
const OCR_PREFIX = new URL('../ocr/', self.location).href;
const OCR_CACHE = 'ft-ocr';

// Install: cache all assets
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))  // skip the browser's HTTP cache so a new version never saves old files
      .then(() => caches.open(MANUAL_CACHE).then(c => Promise.all([MANUAL_URL, QUICK_URL].map(u => c.match(u).then(hit => hit || c.add(u))))).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

// Activate: clean old caches
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => /^survey-tool-beta-v\d+$/.test(k) && k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Fetch: everything from this site is network-first so updates show up right away.
// If the network is slow (>3 s) or offline, the saved copy is used instead.
self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // map tiles etc. go straight to the network
  if (req.method !== 'GET') return;
  if (url.href.startsWith(OCR_PREFIX)) {
    event.respondWith(caches.open(OCR_CACHE).then(async c => (await c.match(req, { ignoreSearch: true })) || fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; })));
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open([MANUAL_URL, QUICK_URL].includes(url.href.split(/[?#]/)[0]) ? MANUAL_CACHE : CACHE_NAME);
    const net = fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) cache.put(req, res.clone()); return res; });
    const cached = await cache.match(req, { ignoreSearch: true });
    if (!cached) return net.catch(() => caches.match(req, { ignoreSearch: true }));
    const timeout = new Promise(res => setTimeout(() => res(cached), 3000));
    return Promise.race([net.catch(() => cached), timeout]);
  })());
});
