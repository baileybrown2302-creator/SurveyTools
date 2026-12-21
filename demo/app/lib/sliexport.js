/* Field Tools — SLI schedule export (window.FTSli), used by sli_export.html (Office version only).

   Turns a project's schedule items (lib/schedules.js, read from the plan PDF) into Excel files for the QT workbook's
   SLI importer: one workbook per discipline (Lighting, Signal, ITS). Every workbook has the same layout on every
   project, so the importer macros can find things by name instead of by column letter:

     • one tab per schedule, named like the workbook's schedule list ("CONDUIT SCHEDULE", "PULL BOX SCHEDULE", ...);
       every schedule tab has the same columns (COLS), in the same order, header in row 1;
     • a QUANTITIES tab: one line per item and pay component (2" conduit, #8 conductor, NO. 5 pull box, ...) with the
       quantity already worked out (count x length for conduit runs), its unit and the bid item number when known;
     • an INFO tab: format tag, project, discipline, export date.

   Existing items (EX. column / green rows) get a line in their tab but no quantities, like the importer's green-font rule.
   Non-ASCII is written as \uXXXX on purpose. */
(function (root) {
  'use strict';
  const FORMAT = 'FT-SLI 1';
  const DISCIPLINES = ['Lighting', 'Signal', 'ITS'];
  // kind -> tab name (the names in the workbook's "SLI Schedule Type" list)
  const TAB = {
    conduit: 'CONDUIT SCHEDULE', pullbox: 'PULL BOX SCHEDULE', cabinet: 'CABINET SCHEDULE', cctv: 'CCTV SCHEDULE',
    dms: 'DMS SCHEDULE', loop: 'LOOP DETECTOR SCHEDULE', lightpole: 'STREET LUMINAIRE SCHEDULE', itspole: 'POLE SCHEDULE',
    rwis: 'RWIS SCHEDULE', pedestal: 'SERVICE PEDESTAL SCHEDULE', signalpole: 'SIGNAL POLE SCHEDULE', head: 'SIGNAL HEADS',
  };
  const TAB_ORDER = ['CONDUIT SCHEDULE', 'PULL BOX SCHEDULE', 'CABINET SCHEDULE', 'SIGNAL CABINET SCHEDULE', 'CCTV SCHEDULE', 'DMS SCHEDULE',
    'LOOP DETECTOR SCHEDULE', 'POLE SCHEDULE', 'RWIS SCHEDULE', 'SERVICE PEDESTAL SCHEDULE', 'SIGNAL POLE SCHEDULE', 'SIGNAL HEADS',
    'STREET LUMINAIRE SCHEDULE'];
  const tabOf = (kind, discipline) => kind === 'cabinet' && discipline === 'Signal' ? 'SIGNAL CABINET SCHEDULE' : (TAB[kind] || String(kind).toUpperCase() + ' SCHEDULE');
  const COLS = ['Discipline', 'Number', 'Plan Sheet', 'Alignment', 'Station', 'Offset', 'LT/RT', 'Station - Offset', 'Type', 'Existing', 'Green',
    'Remove Existing', 'From', 'To', 'Length (LF)', 'Dir. Drill', 'Parent', 'Comments', 'Details', 'OCR Check'];
  const QCOLS = ['Discipline', 'Schedule', 'Number', 'Component', 'Count', 'Length (LF)', 'Quantity', 'Unit', 'Bid Item', 'Bid Description'];
  const LABEL = { lightpole: 'LIGHT POLE', signalpole: 'SIGNAL POLE', head: 'SIGNAL HEAD', itspole: 'ITS POLE', pullbox: 'PULL BOX',
    cabinet: 'CABINET', pedestal: 'SERVICE PEDESTAL', dms: 'DMS', cctv: 'CCTV CAMERA', rwis: 'RWIS STATION', loop: 'LOOP DETECTOR', conduit: 'CONDUIT' };

  const clean = s => String(s == null ? '' : s).replace(/[\u201c\u201d\u2033]|''/g, '"').replace(/[\u2018\u2019\u2032]/g, "'").replace(/\s+/g, ' ').trim();
  const up = s => clean(s).toUpperCase();
  const fmtSta = v => root.FTSched ? root.FTSched.fmtSta(v) : String(v);
  const natCmp = (a, b) => String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });

  // A count in a schedule cell: "3", "X" (one), "" (none). NaN when it can't be read.
  function count(v) {
    const t = clean(v);
    if (!t || /^[-\u2013]+$/.test(t)) return 0;
    if (/^X$/i.test(t)) return 1;
    return /^\d+(\.\d+)?$/.test(t) ? +t : NaN;
  }
  function lengthOf(it) {
    if (it.lengthFt != null && isFinite(it.lengthFt)) return +it.lengthFt;
    const h = Object.keys(it.fields || {}).find(k => /^LEN|LENGTH|LIN\.?\s*FT/i.test(k));
    const n = h ? parseFloat(String(it.fields[h]).replace(/[^\d.]/g, '')) : NaN;
    return isFinite(n) ? n : null;
  }
  const singular = g => g.replace(/\bCONDUCTORS\b/, 'CONDUCTOR').replace(/\bCABLES\b/, 'CABLE').replace(/\bCONDUITS\b/, 'CONDUIT').replace(/\bWIRES\b/, 'WIRE');
  // Conduit-run columns that are not pay components
  const NOT_QTY = /^(CON\.?\s*RUN|RUN|NO\.?|FROM|TO|LEN|LENGTH|LIN\.?\s*FT|EX\.?$|EXIST|DIR\.?\s*DRILL|BORE|COMMENT|REMARK|NOTE|REMOVE|MODIFY|SHEET)/;
  const NOTHING = /^(EMPTY|SPARE|NONE|N\/A|-+)$/;

  // Pay components of one item: [{ component, count, length, qty, unit }]. bad: list to collect unreadable cells into.
  function components(it, bad) {
    bad = bad || [];
    const out = [];
    const add = (component, n, unit, length) => {
      const c = up(component); if (!c || !n) return;
      const q = unit === 'LINFT' ? (length != null ? Math.round(n * length * 100) / 100 : null) : n;
      const o = out.find(x => x.component === c && x.unit === unit);
      if (o) { o.count += n; o.qty = o.qty == null || q == null ? null : o.qty + q; } else out.push({ component: c, count: n, length: unit === 'LINFT' ? length : null, qty: q, unit });
    };
    const label = LABEL[it.kind] || up(it.kind);
    if (it.removeExisting || it.remove) add('REMOVAL OF ' + label, 1, 'EACH');
    if (it.existing || it.remove) return out;
    if (it.kind === 'conduit') {
      const L = lengthOf(it);
      const lines = (it.sub || []).filter(s => s && Object.keys(s).length);
      for (const r of (lines.length ? lines : [it.fields || {}])) {
        const groups = new Map();
        for (const [h0, v] of Object.entries(r)) {
          const h = up(h0); if (!h || NOT_QTY.test(h)) continue;
          const m = h.match(/^(.*?)\s*(SIZE|TYPE|QTY\.?|QUANTITY|NO\.|NUMBER|COUNT)$/);
          if (m && m[1]) { const g = groups.get(m[1]) || {}; g[/SIZE|TYPE/.test(m[2]) ? 'what' : 'n'] = v; g.nh = /SIZE|TYPE/.test(m[2]) ? g.nh : h; groups.set(m[1], g); }
          else groups.set(h, { col: true, n: v, nh: h });
        }
        for (const [g, o] of groups) {
          if (o.col) {                                   // one column per size ("2\" CONDUIT") holding a count
            const n = count(o.n); if (isNaN(n)) bad.push(`${g}: "${clean(o.n)}"`); else add(g, n, 'LINFT', L);
            continue;
          }
          const what = up(o.what);
          if (!what || NOTHING.test(what)) continue;
          const n = o.n == null || clean(o.n) === '' ? 1 : count(o.n);
          if (isNaN(n)) { bad.push(`${o.nh}: "${clean(o.n)}"`); continue; }
          const grp = singular(g);
          add(what.includes(grp) ? what : `${what} ${grp}`, n, 'LINFT', L);
        }
      }
      if (it.dirDrill) add('DIRECTIONAL DRILL', 1, 'LINFT', L);
      return out;
    }
    const ty = up(it.type);
    if (it.kind === 'pullbox') add(!ty ? '' : /PULL\s*BOX|VAULT/.test(ty) ? ty : ty + ' PULL BOX', 1, 'EACH');
    else if (it.kind === 'lightpole') { add(label + (ty ? ' ' + ty : ''), 1, 'EACH'); if (it.lumType) add('LUMINAIRE ' + up(it.lumType), 1, 'EACH'); }
    else add(label + (ty ? ' ' + ty : ''), 1, 'EACH');
    return out;
  }

  // What should be looked at before exporting (OCR doubts and things that would give wrong quantities)
  function problems(it) {
    const p = [...(it.flags || [])];
    if (it.missing) p.push('not in the latest import');
    if (it.existing || it.remove) return p;
    if (it.kind === 'conduit') {
      const bad = [], c = components(it, bad);
      if (lengthOf(it) == null) p.push('no length');
      if (bad.length) p.push('quantity unreadable (' + bad.join(', ') + ')');
      else if (!c.some(x => x.component !== 'DIRECTIONAL DRILL')) p.push('no conduit / conductor quantities read');
    }
    if (it.kind === 'pullbox' && !clean(it.type)) p.push('no pull box type');
    return p;
  }

  function staOff(it) {
    const sta = it.sta != null ? fmtSta(it.sta) : '';
    if (!sta) return '';
    const off = it.offAbs != null ? `, ${it.offAbs} ${it.side || ''}`.trimEnd() : '';
    return (it.align ? `"${it.align}" ` : '') + sta + off;
  }
  const COVERED = /STA(TION)?\.?$|OFFSET$|OFF\.?$|LT\s*\/?\s*RT$|^SIDE$|^EX\.?$|^FROM$|^TO$|^LEN|LENGTH|DIR\.?\s*DRILL|COMMENT|REMARK|REMOVE\s*EXISTING/;
  function details(it) {
    const f = Object.entries(it.fields || {}).filter(([h, v]) => clean(v) && !COVERED.test(up(h)) && !(it.kind === 'conduit' && (it.sub || []).length && (it.sub || []).some(s => h in s)));
    const parts = f.map(([h, v]) => `${clean(h)}: ${clean(v)}`);
    const lines = (it.sub || []).filter(s => s && Object.keys(s).length > 0);
    if (lines.length > 1 || (it.kind === 'conduit' && lines.length)) parts.push(...lines.map((s, i) => `Line ${i + 1}: ` + Object.entries(s).map(([h, v]) => `${clean(h)} ${clean(v)}`).join(', ')));
    return parts.join('; ');
  }

  // ── Bid items ──
  // Normalised description: 2" -> 2-INCH, #8 -> NO. 8, 3 1/2 -> 3-1/2
  function norm(s) {
    return up(s).replace(/(\d)\s*(?:"|IN\.?\b|INCH\b)/g, '$1-INCH').replace(/#\s*(\d)/g, 'NO. $1').replace(/\bNO\.?\s*(\d)/g, 'NO. $1')
      .replace(/(\d)[\s-]+(\d\/\d)/g, '$1-$2').replace(/-+INCH/g, '-INCH').replace(/\s+/g, ' ');
  }
  const words = s => norm(s).split(/[^A-Z0-9.\/-]+/).map(w => w.replace(/^[.-]+|[.-]+$/g, '')).filter(w => w.length > 1 || /\d/.test(w));
  // Best bid item for a component, from the project's AEB items [{ bidItem, description, unitMeas }]; null when unsure
  function suggest(component, unit, bidItems) {
    const c = norm(component), list = (bidItems || []).filter(b => b && b.bidItem && b.description);
    if (!list.length || !c) return null;
    const has = (d, w) => new RegExp('(^|[^0-9A-Z/-])' + w.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&') + '($|[^0-9A-Z/-])').test(d);
    const pick = (ok, avoid) => {
      const hits = list.filter(b => ok(norm(b.description))).sort((a, b) => (avoid(norm(a.description)) - avoid(norm(b.description))) || a.description.length - b.description.length);
      return hits[0] || null;
    };
    const unitOk = b => !b.unitMeas || !unit || (unit === 'LINFT') === /LIN|LF|FT/i.test(b.unitMeas);
    let m;
    if (/REMOV/.test(c)) {
      const what = c.replace(/^REMOVAL OF\s*/, '').replace(/^REMOVE\s*/, '');
      return pick(d => /REMOV/.test(d) && words(what).every(w => d.includes(w)), d => d.length) || null;
    }
    if ((m = c.match(/^(\d+(?:-\d\/\d)?-INCH)\b.*CONDUIT/))) {
      const size = m[1], special = /MULTIDUCT|SPECIAL|HDPE|PVC|STEEL/.exec(c);
      return pick(d => has(d, size) && /CONDUIT/.test(d) && !/REMOV/.test(d), d => (special ? !d.includes(special[0]) : /MULTIDUCT|SPECIAL/.test(d)) ? 1 : 0);
    }
    if ((m = c.match(/^NO\. (\d+)\b.*CONDUCTOR/))) return pick(d => has(d, 'NO. ' + m[1]) && /CONDUCTOR/.test(d) && !/CABLE|REMOV/.test(d), () => 0);
    if ((m = c.match(/^(.*?)\s*PULL BOX/))) {
      const size = m[1].trim();
      return pick(d => /PULL BOX/.test(d) && !/REMOV/.test(d) && (!size || has(d, size)), d => (/MODIFIED/.test(c) ? !/MODIFIED/.test(d) : /MODIFIED/.test(d)) ? 1 : 0);
    }
    // anything else: most of the component's words in the description, numbers all there, unit agrees
    const cw = words(c); if (!cw.length) return null;
    let best = null, bestS = 0;
    for (const b of list) {
      if (!unitOk(b)) continue;
      const d = norm(b.description), dw = new Set(words(d));
      if (cw.some(w => /\d/.test(w) && !dw.has(w))) continue;
      if (/REMOV/.test(d)) continue;
      const hit = cw.filter(w => dw.has(w)).length, s = hit / Math.max(cw.length, dw.size * 0.75);
      if (s > bestS) { best = b; bestS = s; }
    }
    return bestS >= 0.5 ? best : null;
  }

  // ── Workbook ──
  // items: the project's schedule items; meta: { project, contractNo, ea }; bid: component -> { bidItem, description }
  function rowsFor(items, discipline) {
    const list = items.filter(i => i.schedule === discipline);
    const tabs = new Map();
    for (const it of list) { const t = tabOf(it.kind, discipline); if (!tabs.has(t)) tabs.set(t, []); tabs.get(t).push(it); }
    for (const l of tabs.values()) l.sort((a, b) => natCmp(a.itemNo, b.itemNo));
    return [...tabs.entries()].sort((a, b) => (TAB_ORDER.indexOf(a[0]) + 1 || 99) - (TAB_ORDER.indexOf(b[0]) + 1 || 99));
  }
  // Drawn green on the plan sheet: read as green at import, or (older imports) existing with no X in an EX. column
  const isGreen = it => !!it.green || (!!it.existing && !Object.entries(it.fields || {}).some(([h, v]) => /^EX\.?$/i.test(clean(h)) && /^X$/i.test(clean(v))));
  const GREEN = '#008000';
  function itemRow(it, discipline) {
    const p = problems(it), g = isGreen(it), L = it.kind === 'conduit' ? lengthOf(it) : (it.lengthFt ?? null);
    const v = {
      Discipline: discipline, Number: String(it.itemNo || ''), 'Plan Sheet': (it.source && it.source.sheet) || it.sheet || '',
      Alignment: it.align || '', Station: it.sta != null ? fmtSta(it.sta) : '', Offset: it.offAbs ?? '', 'LT/RT': it.side || '',
      'Station - Offset': staOff(it), Type: clean([it.type, it.lumType].filter(Boolean).join(' / ')), Existing: it.existing ? 'X' : '', Green: g ? 'X' : '',
      'Remove Existing': it.removeExisting || it.remove ? 'X' : '', From: clean(it.from), To: clean(it.to), 'Length (LF)': L ?? '',
      'Dir. Drill': it.dirDrill ? 'X' : '', Parent: it.parentNo || '', Comments: clean(it.comments), Details: details(it), 'OCR Check': p.join('; '),
    };
    return COLS.map(c => {
      const x = v[c];
      const color = g ? GREEN : undefined;
      if (c === 'Number' || c === 'Parent') return { v: x, bold: c === 'Number', color, fill: p.length ? '#fef3c7' : undefined };
      if (c === 'OCR Check' && x) return { v: x, color, fill: '#fef3c7' };
      return g && x !== '' && x != null ? { v: x, color } : x;
    });
  }
  function quantityLines(items, discipline, bid) {
    const out = [];
    for (const [tab, list] of rowsFor(items, discipline)) {
      for (const it of list) {
        // signal heads are paid with their pole: their lines go under the pole in SIGNAL POLE SCHEDULE
        const sched = it.kind === 'head' ? 'SIGNAL POLE SCHEDULE' : tab, no = it.kind === 'head' ? (it.parentNo || it.itemNo) : it.itemNo;
        for (const c of components(it)) out.push({ discipline, schedule: sched, number: String(no || ''), ...c, green: isGreen(it), bid: (bid || {})[c.component] || null });
      }
    }
    return out;
  }
  function sheets(items, discipline, meta, bid) {
    const out = [];
    for (const [tab, list] of rowsFor(items, discipline)) out.push({ name: tab, rows: [COLS].concat(list.map(it => itemRow(it, discipline))) });
    const q = quantityLines(items, discipline, bid);
    out.push({ name: 'QUANTITIES', rows: [QCOLS].concat(q.map(l => [l.discipline, l.schedule, { v: l.number, bold: true, color: l.green ? GREEN : undefined }, l.component, l.count, l.length ?? '', l.qty ?? '', l.unit,
      l.bid && l.bid.bidItem ? (/^\d+$/.test(String(l.bid.bidItem).replace(/\s+/g, '')) ? +String(l.bid.bidItem).replace(/\s+/g, '') : String(l.bid.bidItem)) : '',
      l.bid ? l.bid.description || '' : ''])) });
    const n = items.filter(i => i.schedule === discipline), chk = n.filter(i => problems(i).length).length;
    out.push({ name: 'INFO', rows: [['Field', 'Value'], ['Format', FORMAT], ['Discipline', discipline], ['Project', (meta && meta.project) || ''],
      ['Contract No.', (meta && meta.contractNo) || ''], ['NDOT EA', (meta && meta.ea) || ''], ['Exported', (meta && meta.at) || new Date().toLocaleString()],
      ['Items', n.length], ['Items still to check', chk], ['Tabs', out.filter(s => s.name !== 'QUANTITIES').map(s => s.name).join(', ')]] });
    return out;
  }

  root.FTSli = { FORMAT, DISCIPLINES, TAB, TAB_ORDER, COLS, QCOLS, tabOf, components, problems, staOff, details, norm, suggest, rowsFor, quantityLines, sheets, lengthOf, isGreen };
})(typeof window !== 'undefined' ? window : globalThis);
