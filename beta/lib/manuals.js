// FTManuals: the NDOT manuals and standards the crew can open (NDOT Manuals page), and the editions a project uses, read
// from the DESIGN CRITERIA list on the plan set's title sheet ("2024  NDOT STANDARD PLANS FOR ROAD AND BRIDGE CONSTRUCTION").
//
// FTManuals.DOCS                        the manuals: { id, group, name, desc, page, editions: [{ year, url, note }], chapters: [{ name, url }] }
// FTManuals.parse(items)                words with positions (FTPlans.pageTextItems) -> [{ year, title, kind }], year '' when OCR could not read it
// FTManuals.readCover(pdf, opts)        title sheet of an open PDF -> { items, page, rect (where the list is), ocr, scanned }
// FTManuals.linkFor(item)               -> { url, exact, label } or null (exact: that edition's own PDF)
// FTManuals.rowsHtml(items)             read-only list with Open buttons
// FTManuals.editorHtml(items) / readEditor(el)   the same list as boxes to correct
//
// A project keeps its list as project.manuals = { items, file, page, read }. The links go to NDOT's (or FHWA's) own site, so
// opening one needs a connection. To add an edition, add a line to `editions`.
(function (root) {
  'use strict';
  const SPECS_PAGE = 'https://www.dot.nv.gov/doing-business/contractors-construction/contract-services/standard-specifications-and-plans';
  const CONSTR = 'https://www.dot.nv.gov/doing-business/about-ndot/ndot-divisions/operations/construction/';
  const KB = 'https://constructionkb.dot.nv.gov/knowledgebase/';
  const NDOT_DOC = 'https://www.dot.nv.gov/home/showpublisheddocument/';
  // a knowledge base manual is web pages, one for each chapter: [name, file]
  const chapters = (folder, list) => list.map(([name, f]) => ({ name, url: KB + 'topics/' + folder + '/' + f + '.htm' }));
  const GROUPS = [['std', 'Specifications and plans'], ['field', 'Construction and documentation'], ['test', 'Testing'], ['soft', 'AWP and Mobile Inspector'], ['other', 'Traffic control']];
  const DOCS = [
    { id: 'stdspecs', group: 'std', name: 'Standard Specifications', desc: 'Road and Bridge Construction', page: SPECS_PAGE, editions: [
      { year: '2014', url: NDOT_DOC + '6916/636257041112930000' },
      { year: '2001', url: NDOT_DOC + '6914/636257041451370000' }] },
    { id: 'stdplans', group: 'std', name: 'Standard Plans', desc: 'Road and Bridge Construction', page: SPECS_PAGE, editions: [
      { year: '2026', url: NDOT_DOC + '25072/639300736064470000' },
      { year: '2024', url: NDOT_DOC + '23088/638702162862070000' },
      { year: '2022', url: NDOT_DOC + '21537/638150725828230000' },
      { year: '2020', url: NDOT_DOC + '17276/637322602696100000' },
      { year: '2017', url: NDOT_DOC + '6926/636257722022770000' },
      { year: '2010', url: NDOT_DOC + '6924/636257722427270000' },
      { year: '2007', url: NDOT_DOC + '6672/636257721674970000' },
      { year: '2005', url: NDOT_DOC + '6473/636227629971470000' },
      { year: '2003', url: NDOT_DOC + '6467/636252509479230000' },
      { year: '2001', url: NDOT_DOC + '6668/636250119842270000' }] },
    { id: 'ndotrdg', group: 'std', name: 'Road Design Guide', desc: 'NDOT roadway design', page: SPECS_PAGE, editions: [
      { year: '2019', url: 'https://www.nevadadot.com/home/showdocument?id=16066' },
      { year: '2010', url: NDOT_DOC + '1535/636257055521770000' }] },
    { id: 'planprep', group: 'std', name: 'Plan Preparation Guide', desc: 'How NDOT plan sheets are laid out', page: SPECS_PAGE, editions: [{ year: '2020', url: NDOT_DOC + '18896/637487277710300000' }] },
    { id: 'ada', group: 'std', name: 'ADA Design Guidelines', desc: 'Version 2.0', page: SPECS_PAGE, editions: [{ year: '2020', url: NDOT_DOC + '19997/637739607996700000' }] },
    { id: 'adafield', group: 'std', name: 'ADA Field Guide', desc: 'NDOT field guide for accessible ramps and sidewalks', page: SPECS_PAGE, editions: [{ year: '2017', url: NDOT_DOC + '6444/636334666326030000' }] },
    { id: 'specspage', group: 'std', name: 'Older editions and more', desc: 'NDOT\u2019s Standard Specifications and Plans page', page: SPECS_PAGE, editions: [] },
    { id: 'constman', group: 'field', name: 'Construction Manual', desc: 'Contract administration, surveying, testing and inspection', page: KB + 'topics/construction_manual/construction_manual.htm', editions: [], chapters: chapters('construction_manual', [
      ['Introduction', 'introduction'], ['Contract Administration', 'contract_administration'], ['Surveying', 'surveying'],
      ['Sampling and Testing', 'sampling_and_testing'], ['Inspection', 'inspection']]) },
    { id: 'docman', group: 'field', name: 'Documentation Manual', desc: 'Inspector reports, measuring and paying each kind of item', page: KB + 'topics/documentation_manual/construction_documentation_manual.htm', editions: [], chapters: chapters('documentation_manual', [
      ['Introduction', 'introduction'], ['Measurement and Payment Guidelines', 'meas_pay_guidelines'], ['Contract Startup', 'contract_start_up'],
      ['Crew Office Responsibilities', 'office_responsibilities'], ['e-Ticketing', 'e_ticketing'], ['Change Orders', 'change_orders'],
      ['Letters of Authorization', 'letters_of_authorization'], ['Force Account', 'force_account'], ['Progress Payments', 'progress_payments'],
      ['Contract Closeout', 'contract_closeout'], ['Mobile Inspector Daily Reports', 'mobile_inspector_report_guidance'],
      ['Inspector\u2019s Responsibilities', 'inspector_responsibilities'],
      ['Survey Crew Chief Responsibilities', 'survey_crew_chief_responsibilities'], ['AREA Items', 'area_items'], ['EACH Items', 'each_items'],
      ['LENGTH Items', 'length_items'], ['LUMP SUM Items', 'lumpsum_items'], ['TIME Items', 'time_items'], ['VOLUME Items', 'volume_items'],
      ['WEIGHT Items', 'weight_items'], ['Calculation Formulas', 'calculation_formulas'], ['Abbreviations', 'abbreviations']]) },
    { id: 'survman', group: 'field', name: 'Construction Survey Manual', desc: 'Surveying on NDOT construction contracts', page: CONSTR + 'construction-survey-manual', editions: [{ year: '2017', url: NDOT_DOC + '9218/636451510015470000' }], chapters: [
      ['1. Introduction', '9202/636451509939670000'],
      ['2. Analysis of Contract Plans', '9204/636451509949500000'],
      ['3. Data Setup', '9206/636451509960300000'],
      ['4. Preliminary Fieldwork', '9208/636451509970300000'],
      ['5. Robotic Total Station', '9210/636451509978270000'],
      ['6. Global Positioning System (GPS)', '9212/636451509988270000'],
      ['7. Construction Stakeout', '9214/636451509995770000'],
      ['8. Equipment', '9216/636451510006530000'],
      ['Appendices', '9200/636451509932330000'],
      ['Glossary', '9220/636451510025130000']].map(([name, f]) => ({ name, url: NDOT_DOC + f })) },
    { id: 'locinst', group: 'field', name: 'Special Instructions for Location Consultants', desc: 'Location Division: monuments and property lines', page: 'https://www.nevadadot.com/Home/ShowDocument?id=8630', editions: [] },
    { id: 'fig', group: 'field', name: 'Field Inspection Guide', desc: 'What to inspect, by specification section', page: CONSTR + 'field-inspection-guide', editions: [{ year: '2026', url: NDOT_DOC + '24248/639086400983000000' }] },
    { id: 'partner', group: 'field', name: 'Guide to Partnering', desc: 'Partnering on NDOT projects', page: NDOT_DOC + '2063/637332773399300000', editions: [] },
    { id: 'compliance', group: 'field', name: 'Contract Compliance Manual', desc: 'Subcontractors, payrolls and labor compliance', page: NDOT_DOC + '17694/637232257763570000', editions: [] },
    { id: 'kb', group: 'field', name: 'Construction Knowledge Base', desc: 'Search all of the knowledge base manuals', page: KB + 'home.htm', editions: [] },
    { id: 'miguide', group: 'soft', name: 'Mobile Inspector User Guide', desc: 'Daily reports on a phone or tablet', page: KB + 'topics/mobile_inspector_user_guide/mi_front_cover.htm', editions: [], chapters: chapters('mobile_inspector_user_guide', [
      ['Viewing Contract Items', 'viewing_items'], ['Entering Reports', 'entering_reports'],
      ['Locking Reports and SYNC Process', 'locking_reports_and_sync'], ['Copying Reports', 'copying_reports'],
      ['Correcting Reports', 'correcting_reports']]) },
    { id: 'awpguide', group: 'soft', name: 'AWP Construction User Guide', desc: 'DWRs, diaries, change orders and estimates', page: KB + 'topics/awp_construction_user_guide/awp_user_guide.htm', editions: [], chapters: chapters('awp_construction_user_guide', [
      ['General Navigation', 'awp_general_navigation_m'], ['Contract Setup', 'contract_setup_m'], ['Adding Subcontractors', 'subcontractors_m'],
      ['Contract Items', 'contract_items_m'], ['Stockpiles', 'stockpiles_m'], ['Daily Work Reports (DWR)', 'daily_work_reports_m'],
      ['Daily Diaries', 'daily_diaries_m'], ['Change Orders', 'change_orders_m'], ['Payment Estimates', 'payment_estimates_m'],
      ['Crew Closeout', 'field_closeout_m'], ['Change Order Reason Types', 'change_order_types_m']]) },
    { id: 'ftg4', group: 'soft', name: 'AWP User Guides for testing', desc: 'Field Testing Guide, Part 4', page: NDOT_DOC + '23180/638738288025830000', editions: [] },
    { id: 'ftg', group: 'test', name: 'Field Testing Guide', desc: 'Project testing, frequency tables and forms', page: CONSTR + 'field-testing-guide', editions: [] },
    { id: 'synopsis', group: 'test', name: 'Field testing synopsis', desc: 'The test methods used in the field, from the Materials Test Manual', page: CONSTR + 'synopsis-of-materials-division-testing-manual-for-field-testing', editions: [] },
    { id: 'freq', group: 'test', name: 'Sampling and Testing Frequencies', desc: 'Minimum samples and tests, project and IA', page: CONSTR + 'materials-sampling-and-testing-frequencies', editions: [] },
    { id: 'testman', group: 'test', name: 'Materials Test Manual', desc: 'All of the Nevada test methods', page: 'https://www.dot.nv.gov/doing-business/about-ndot/ndot-divisions/operations/materials-section/materials-test-manual', editions: [] },
    { id: 'mutcd', group: 'other', name: 'MUTCD', desc: 'Signs, striping and traffic control (FHWA)', page: 'https://mutcd.fhwa.dot.gov/kno_11th_Edition.htm', editions: [{ year: '2023', note: '11th edition', url: 'https://mutcd.fhwa.dot.gov/pdfs/11th_Edition/mutcd11thedition.pdf' }] },
    { id: 'wzguide', group: 'other', name: 'Work Zone Safety and Mobility Guide', desc: 'NDOT implementation guide', page: 'https://www.nevadadot.com/home/showdocument?id=4756', editions: [] },
  ];
  const doc = id => DOCS.find(d => d.id === id) || null;
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Which manual a title sheet line means ('' = one we have no link for, such as the AASHTO books)
  function kindOf(title) {
    const t = clean(title).toUpperCase();
    if (/MUTCD|UNIFORM TRAFFIC CONTROL/.test(t)) return 'mutcd';
    if (/AASHTO|ROADSIDE/.test(t)) return '';
    if (/STANDARD PLAN/.test(t)) return 'stdplans';
    if (/STANDARD SPEC/.test(t)) return 'stdspecs';
    if (/CONSTRUCTION MANUAL/.test(t)) return 'constman';
    if (/DOCUMENTATION MANUAL/.test(t)) return 'docman';
    if (/SURVEY MANUAL/.test(t)) return 'survman';
    if (/FIELD INSPECTION/.test(t)) return 'fig';
    if (/PLAN PREP/.test(t)) return 'planprep';
    if (/\bADA\b.*FIELD/.test(t)) return 'adafield';
    if (/\bADA\b.*(GUIDE|DESIGN)/.test(t)) return 'ada';
    if (/NDOT.*DESIGN GUIDE|ROAD(WAY)? DESIGN GUIDE/.test(t)) return 'ndotrdg';
    return '';
  }
  // Lettering on the title sheet is all capitals: "NDOT STANDARD PLANS FOR ROAD" -> "NDOT Standard Plans for Road"
  const KEEP = /^(NDOT|AASHTO|MUTCD|FHWA|ADA|ADAAG|PROWAG|LRFD|ITE|ITS|MASH|NCHRP|AREMA)$/, SMALL = /^(A|AN|AND|FOR|OF|ON|THE|IN|TO|WITH)$/;
  const nice = t => /[a-z]/.test(t) ? t : t.split(' ').map((w, i) => KEEP.test(w.replace(/[^A-Z]/g, '')) ? w : i && SMALL.test(w) ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase()).join(' ').replace(/ a Policy/, ' A Policy');

  // The year at the start of a word or phrase. OCR reads 0 as O and 1 as I or l; a year it could only read in part ("201")
  // comes back as '' (ocr only), so the line is kept and the year typed in
  function yearAt(s, ocr) {
    const m = clean(s).match(/^([0-9OIl]{4})(?=\s|$)/), y = m ? m[1].replace(/O/g, '0').replace(/[Il]/g, '1') : '';
    if (/^(19[7-9]|20[0-4])\d$/.test(y)) return { year: y, rest: clean(s).slice(4).trim() };
    return ocr && /^[12][0-9A-Za-z]{2,3}$/.test(clean(s)) ? { year: '', rest: '' } : null;
  }
  function parse(items, ocr) {
    const its = items.filter(i => clean(i.str)).map(i => ({ ...i, str: clean(i.str) }));
    // the heading, as one phrase or two words side by side
    const heads = its.filter(i => /^DESIGN\s*CRITERIA\b/i.test(i.str)).concat(its.filter(i => /^DESIGN$/i.test(i.str) && its.some(j => /^CRITERIA\b/i.test(j.str) && Math.abs(j.y - i.y) < i.h && j.x0 > i.x0 && j.x0 - i.x1 < i.h * 3)));
    let best = [];
    for (const hd of heads) {
      const h = Math.max(4, hd.h), years = [];
      const col = its.map(i => ({ i, y: yearAt(i.str, ocr) })).filter(o => o.y && o.i.y > hd.y + h * 0.5 && Math.abs(o.i.x0 - hd.x0) < h * 8).sort((a, b) => a.i.y - b.i.y);
      for (const o of col) {
        const p = years[years.length - 1];
        if (p && Math.abs(o.i.x0 - years[0].i.x0) > h * 1.5) continue;            // not in the years' column
        if (o.i.y - (p ? p.i.y : hd.y) > h * 7) break;                            // the list has ended
        years.push(o);
      }
      if (!years.length) continue;
      // left edge of the titles, and the words that carry on from it
      const yx = Math.max(...years.map(o => o.y.rest ? o.i.x0 + h * 2 : o.i.x1)), out = []; let x1 = hd.x1;
      years.forEach((o, k) => {
        const top = o.i.y - h * 0.6, end = k + 1 < years.length ? years[k + 1].i.y - h * 0.6 : o.i.y + h * 5;
        const rows = [];
        for (const w of its.filter(w => w !== o.i && w.y >= top && w.y < end && w.x0 >= yx - 1 && !/^[|_\-\u2014]+$/.test(w.str)).sort((a, b) => a.y - b.y)) {
          const r = rows.find(r => Math.abs(r.y - w.y) < h * 0.6); if (r) r.ws.push(w); else rows.push({ y: w.y, ws: [w] });
        }
        const parts = []; let last = o.i.y, left = null;
        if (o.y.rest) parts.push(o.y.rest);
        for (const r of rows) {
          r.ws.sort((a, b) => a.x0 - b.x0);
          let x = null, t = '';
          for (const w of r.ws) {
            if (x == null) { if (Math.abs(r.y - o.i.y) < h * 0.6 ? w.x0 - yx > h * 9 : left != null ? Math.abs(w.x0 - left) > h * 2.5 : w.x0 - yx > h * 9) break; }
            else if (w.x0 - x > h * 2.2) break;                                    // the map or another box beside the list
            t += (t ? ' ' : '') + w.str; if (left == null) left = w.x0; x = w.x1; x1 = Math.max(x1, x + h * 2);
          }
          if (!t || r.y - last > h * 2.2) { if (r.y - last > h * 2.2) break; continue; }
          parts.push(t); last = r.y;
        }
        const title = clean(parts.join(' ')).replace(/[|\s]+$/, '');
        if (/[A-Za-z]{3}/.test(title)) out.push({ year: o.y.year, title: nice(title), kind: kindOf(title) });
      });
      out.rect = { x0: Math.max(0, hd.x0 - h * 5), x1, y0: Math.max(0, hd.y - h * 2), y1: years[years.length - 1].i.y + h * 5 };
      if (out.length > best.length) best = out;
    }
    return best;
  }

  // The title sheet is the first page, or the second behind a cover letter. opts.ocr: read the picture when it has no text;
  // opts.pages: look at these pages instead. scanned: no list in the text, so it may be on a scanned title sheet
  async function readCover(pdf, opts = {}) {
    const P = root.FTPlans, pdfjs = await P.loadPdfJs(), pages = (opts.pages || [1, 2, 3]).filter(p => p <= pdf.numPages);
    for (const p of pages) {
      const pg = await pdf.getPage(p);
      try { const items = parse((await P.pageTextItems(pdfjs, pg, p)).items); if (items.length) return { items, page: p, rect: items.rect, ocr: false, scanned: false }; } finally { P.freePage(pg); }
    }
    if (!opts.ocr) return { items: [], page: 0, ocr: false, scanned: true };
    const off = () => !!(opts.cancel && opts.cancel());
    opts.onStatus && opts.onStatus('Reading the title sheet with OCR (the first time, this downloads about 11 MB)\u2026');
    const w = await P.createOcrWorker();
    try {
      for (const p of opts.pages ? pages : pages.slice(0, 2)) {
        if (off()) break;
        const pg = await pdf.getPage(p);
        try {
          opts.onStatus && opts.onStatus(`Reading the title sheet (page ${p}) with OCR\u2026`);
          const v = pg.getViewport({ scale: 1 });
          const words = async (rect, scale, psm) => {
            const c = await P.renderRegion(pg, scale, rect);
            await w.setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: '' });
            const { data } = await w.recognize(c); c.width = c.height = 0;
            return (data.words || []).map(x => ({ str: x.text, x0: x.bbox.x0 / scale + rect.x0, x1: x.bbox.x1 / scale + rect.x0, y: (x.bbox.y0 + x.bbox.y1) / 2 / scale + rect.y0, h: (x.bbox.y1 - x.bbox.y0) / scale }));
          };
          // find the heading in a quick look at the top of the sheet, then read the list under it enlarged
          const big = Math.max(v.width, v.height), top = await words({ x0: 0, x1: v.width, y0: 0, y1: v.height * 0.4 }, Math.min(3, 2448 / big), '11');
          for (const c of top.filter(x => /CR[I1L]TER/i.test(x.str))) {
            if (off()) break;
            // from the heading's left edge (a border line beside the list upsets the reading), else a wider look
            const u = big / 1224, d = top.find(x => /^DES/i.test(x.str) && Math.abs(x.y - c.y) < c.h && x.x0 < c.x0 && c.x0 - x.x1 < c.h * 3);
            let best = [];
            for (const x0 of [(d ? d.x0 : c.x0 - 30 * u) - 2.5 * u, c.x0 - 60 * u]) {
              const items = parse(await words({ x0: Math.max(0, x0), x1: Math.min(v.width, c.x0 + 180 * u), y0: Math.max(0, c.y - 9 * u), y1: Math.min(v.height, c.y + 100 * u) }, 6 / u, '6'), true);
              const score = l => l.filter(i => i.year).length + l.filter(i => i.kind).length;
              if (score(items) > score(best)) best = items;
              if (best.length > 1 && best.every(i => i.year)) break;
            }
            if (best.length) return { items: best, page: p, rect: best.rect, ocr: true, scanned: true };
          }
        } finally { P.freePage(pg); }
      }
    } finally { try { await w.terminate(); } catch (e) {} }
    return { items: [], page: 0, ocr: !off(), scanned: true };        // stopped: not looked at yet
  }

  function linkFor(it) {
    const d = doc(it.kind || ''); if (!d) return null;
    const e = d.editions.find(e => e.year === String(it.year));
    return e ? { url: e.url, exact: true, label: 'Open' } : { url: d.page, exact: false, label: 'NDOT page' };
  }
  const linkHtml = (url, label, cls = 'btn btn-primary btn-xs') => `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  function rowsHtml(items) {
    return items.map(it => {
      const l = linkFor(it);
      return `<div class="data-item"><div class="data-item-info"><div class="data-item-name">${esc(it.year)} \u00b7 ${esc(it.title)}</div>`
        + (l && !l.exact ? '<div class="data-item-meta">No direct link for this edition: look for it on the page</div>' : '')
        + `</div><div class="data-item-actions">${l ? linkHtml(l.url, l.label, l.exact ? undefined : 'btn btn-secondary btn-xs') : ''}</div></div>`;
    }).join('');
  }
  const editRow = it => `<div class="man-row" style="display:flex;gap:6px;margin-bottom:6px"><input class="input man-y" style="flex:0 0 76px;width:76px" inputmode="numeric" maxlength="4" aria-label="Edition year" placeholder="Year" value="${esc(it.year)}"${it.title && !it.year ? ' data-check="1"' : ''}>`
    + `<input class="input man-t" style="flex:1;min-width:0" aria-label="Manual" placeholder="Manual" list="manNames" value="${esc(it.title)}"><button type="button" class="btn btn-secondary btn-xs" aria-label="Remove" onclick="this.parentElement.remove()">\u2715</button></div>`;
  const NAMES = ['NDOT Standard Plans for Road and Bridge Construction', 'NDOT Standard Specifications for Road and Bridge Construction', 'NDOT Road Design Guide', 'MUTCD', 'AASHTO Policy on Geometric Design of Highways and Streets', 'AASHTO Roadside Design Guide'];
  const editorHtml = items => `<div class="man-edit"><div class="man-rows">${items.map(editRow).join('')}</div><datalist id="manNames">${NAMES.map(n => `<option value="${esc(n)}">`).join('')}</datalist>`
    + '<button type="button" class="btn btn-secondary btn-small btn-sm" onclick="FTManuals.addRow(this)">\uff0b Add a manual</button></div>';
  function addRow(btn) { btn.closest('.man-edit').querySelector('.man-rows').insertAdjacentHTML('beforeend', editRow({ year: '', title: '' })); }
  // -> { items } or { error } when a filled-in row has no four-digit year or no name
  function readEditor(el) {
    const items = [];
    for (const r of el.querySelectorAll('.man-row')) {
      const year = r.querySelector('.man-y').value.trim(), title = clean(r.querySelector('.man-t').value);
      if (!year && !title) continue;
      if (!/^(19|20)\d\d$/.test(year) || !title) return { error: !title ? `Type the manual for ${year}` : `Type a four-digit year for ${title}` };
      items.push({ year, title, kind: kindOf(title) });
    }
    return { items };
  }
  const api = { DOCS, GROUPS, SPECS_PAGE, doc, kindOf, parse, readCover, linkFor, linkHtml, rowsHtml, editorHtml, readEditor, addRow };
  root.FTManuals = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
