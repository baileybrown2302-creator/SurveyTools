/* FTXlsx: writes a small .xlsx workbook (Excel / Numbers / Google Sheets) with no outside library, so it works offline.
   FTXlsx.build([{ name, rows, widths, head, merges }]) -> Uint8Array   (merges: ['B5:CS5', ...]; headFrom: first row with the header style, default 1)
     rows: arrays of cells. A cell is a string, a number, null, or { v, bold, fill: '#rrggbb', color: '#rrggbb' (text) }.
     The first row of every sheet is the header (or the first `head` rows): bold, wrapped, frozen; the last
     header row gets the filter buttons.
   Files are stored without compression (a plain zip), which every spreadsheet app reads. */
(function () {
  const enc = new TextEncoder();
  const xml = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Column letters: 0 -> A, 25 -> Z, 26 -> AA
  function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }

  // Sheet names: at most 31 characters, none of : \ / ? * [ ], unique within the workbook
  function sheetNames(list) {
    const used = new Set();
    return list.map((n, i) => {
      let base = String(n || 'Sheet' + (i + 1)).replace(/[:\\\/?*\[\]]/g, '-').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Sheet' + (i + 1), name = base, k = 2;
      while (used.has(name.toLowerCase())) { const tag = ' (' + k++ + ')'; name = base.slice(0, 31 - tag.length) + tag; }
      used.add(name.toLowerCase()); return name;
    });
  }

  function build(sheets) {
    // Styles: 0 = plain, 1 = header; others are made for each bold / fill pair the cells use
    const fills = [], fonts = ['', 'b'], styleKeys = ['plain', 'header'];
    const styleOf = c => {
      if (!c || typeof c !== 'object' || (!c.bold && !c.fill && !c.color)) return 0;
      const f = c.fill ? String(c.fill).replace('#', '').toUpperCase() : '';
      if (f && !fills.includes(f)) fills.push(f);
      const fk = (c.bold ? 'b' : '') + (c.color ? '#' + String(c.color).replace('#', '').toUpperCase() : '');
      if (!fonts.includes(fk)) fonts.push(fk);
      const key = fk + '|' + f;
      let i = styleKeys.indexOf(key); if (i < 0) { styleKeys.push(key); i = styleKeys.length - 1; }
      return i;
    };
    const names = sheetNames(sheets.map(s => s.name));
    const sheetXml = sheets.map(sh => {
      const rows = sh.rows || [], head = sh.head || 1, ncol = Math.max(1, ...rows.map(r => r.length));
      const widths = sh.widths || Array.from({ length: ncol }, (_, ci) => {
        const longest = Math.max(4, ...rows.slice(0, 500).map(r => { const c = r[ci], v = c && typeof c === 'object' ? c.v : c; return v == null ? 0 : Math.max(...String(v).split('\n').map(l => l.length)); }));
        return Math.min(60, longest + 2);
      });
      let body = '';
      rows.forEach((r, ri) => {
        let cells = '';
        r.forEach((c, ci) => {
          const v = c && typeof c === 'object' ? c.v : c;
          const s = ri < head && ri >= (sh.headFrom || 1) - 1 ? 1 : styleOf(c), ref = colName(ci) + (ri + 1), sa = s ? ` s="${s}"` : '';
          if (v == null || v === '') { if (s) cells += `<c r="${ref}"${sa}/>`; return; }
          if (typeof v === 'number' && isFinite(v)) cells += `<c r="${ref}"${sa}><v>${v}</v></c>`;
          else cells += `<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
        });
        body += `<row r="${ri + 1}">${cells}</row>`;
      });
      const last = colName(ncol - 1) + Math.max(1, rows.length);
      return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        (rows.length > head ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : '') +
        '<cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>' +
        `<sheetData>${body}</sheetData>` + (rows.length > head ? `<autoFilter ref="A${head}:${last}"/>` : '') +
        (sh.merges && sh.merges.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map(m => `<mergeCell ref="${xml(m)}"/>`).join('')}</mergeCells>` : '') + '</worksheet>';
    });
    const xfs = styleKeys.map((k, i) => {
      if (i === 0) return '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>';
      if (i === 1) return '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>';
      const [fk, f] = k.split('|'), fi = f ? 3 + fills.indexOf(f) : 0, fo = fonts.indexOf(fk);
      return `<xf numFmtId="0" fontId="${fo}" fillId="${fi}" borderId="0"${fo ? ' applyFont="1"' : ''}${fi ? ' applyFill="1"' : ''}/>`;
    });
    const solid = rgb => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
    const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<fonts count="${fonts.length}">` + fonts.map(fk => `<font>${fk.startsWith('b') ? '<b/>' : ''}<sz val="11"/>${fk.includes('#') ? `<color rgb="FF${fk.split('#')[1]}"/>` : ''}<name val="Calibri"/><family val="2"/></font>`).join('') + '</fonts>' +
      `<fills count="${3 + fills.length}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${solid('E5E7EB')}${fills.map(solid).join('')}</fills>` +
      '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF9CA3AF"/></bottom><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    const workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets>' +
      (sheets.some(s => (s.rows || []).length > (s.head || 1)) ? '<definedNames>' + names.map((n, i) => (sheets[i].rows || []).length > (sheets[i].head || 1) ?
        `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(n.replace(/'/g, "''"))}'!$A$${sheets[i].head || 1}:$${colName(Math.max(1, ...sheets[i].rows.map(r => r.length)) - 1)}$${sheets[i].rows.length}</definedName>` : '').join('') + '</definedNames>' : '') +
      '</workbook>';
    const wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
    const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>';
    const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    return zip([['[Content_Types].xml', types], ['_rels/.rels', rootRels], ['xl/workbook.xml', workbook], ['xl/_rels/workbook.xml.rels', wbRels],
      ['xl/styles.xml', styles], ...sheetXml.map((x, i) => [`xl/worksheets/sheet${i + 1}.xml`, x])]);
  }

  // ── Plain (stored) zip ──
  let crcT = null;
  function crc32(b) {
    if (!crcT) { crcT = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; } }
    let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(files) {
    const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const parts = [], central = []; let off = 0;
    for (const [name, text] of files) {
      const nb = enc.encode(name), data = enc.encode(text), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nb.length, true); h.setUint16(28, 0, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
      parts.push(new Uint8Array(h.buffer), nb, data); central.push(new Uint8Array(c.buffer), nb);
      off += 30 + nb.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
    let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }

  window.FTXlsx = { build, colName, MIME: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
})();
