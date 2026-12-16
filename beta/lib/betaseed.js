/* Beta only: adds a sample project ("TEST – Beta Sample") the first time Beta is opened, so every tool has
   something to try. Beta keeps its own storage (see db.js FT_IS_BETA), so this never reaches the main app.
   ftBetaSeed(true) rebuilds the sample from scratch (Reset test project on the Beta home page).          */
const FT_BETA_PROJ = 'beta_test';
const FT_BETA_SEED_VER = '1';

async function ftBetaSeed(force) {
  if (typeof FT_IS_BETA === 'undefined' || !FT_IS_BETA) return false;
  const done = await ftGetSetting('betaSeed', null);
  if (done && !force) { await ftBetaSeedSchedules(false); await ftBetaSeedStructLists(false); return false; }
  if (!window.FTAlign) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'lib/alignments.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  const P = FT_BETA_PROJ, now = new Date().toISOString(), today = new Date().toLocaleDateString('en-CA');

  if (force) {   // clear the old sample first
    await ftDeleteControlPointsForProject(P);
    await FTAlign.deleteProjectData(P);
    await ftDeleteLoopsForProject(P);
    try { await ftDeleteBidContract('beta_test_bid'); } catch (e) {}
    try { await ftDeleteSchedulesForProject(P); } catch (e) {}
  }

  // Project
  await ftSaveProject({ id: P, projectNumber: '0000', name: 'TEST – Beta Sample', contractNumber: '0000', fundingSource: 'Sample',
    contractor: 'Sample Contractor', route: 'Carson City', location: 'Near the District I office', projectId: '', county: 'Carson City',
    designer: '', description: 'Sample data for trying Beta. Safe to edit or delete; Reset test project on the Beta home page puts it back.',
    archived: false, created: now });

  // Alignment, coordinate system and stakeout lists (Station / Offset, Station Photos)
  const xml = await fetch('lib/sample_alignment.xml', { cache: 'no-store' }).then(r => r.text());
  const s = await ftGetSetting('ftStationing', null) || { g: {}, p: {} };
  s.g = s.g || {}; s.p = s.p || {};
  s.p[P] = { zone: 'NV_W', units: 'usft', cf: 1 };
  if (!s.g.projId) s.g.projId = P;
  await ftSetSetting('ftStationing', s);
  await FTAlign.importFiles(P, [new File([xml], 'Sample_Alignment.xml', { type: 'application/xml' })], { units: 'usft', zone: 'NV_W', updateSettings: false });
  const al = (await FTAlign.getForProject(P))[0];
  const pt = (id, name, sta, off, desc) => ({ id, name, alignId: al.id, sta, side: '', off, desc, done: false });
  const s2 = await ftGetSetting('ftStationing', null), ps = s2.p[P];
  ps.stakeLists = [{ id: 'bl_struct', name: 'Structures' },
    { id: 'bl_util', name: 'Utilities', points: [pt('u1', 'WV-1', 1250, -12, 'Water valve box'), pt('u2', 'SSMH-2', 1900, 6, 'Sewer manhole rim'), pt('u3', 'PB-3', 2300, 28, 'Pull box')] }];
  ps.stakeListId = 'bl_struct';
  ps.stakeList = [pt('s1', 'MH-1', 1150, 0, 'Manhole rim'), pt('s2', 'DI-2', 1400, 18, 'Drop inlet grate'), pt('s3', 'SIGN-3', 1750, -20, 'Sign post'),
    pt('s4', 'LP-4', 2000, 22, 'Light pole base'), pt('s5', 'CB-5', 2350, -10, 'Catch basin')];
  ps.stakeActive = ''; ps.target = null;
  await ftSetSetting('ftStationing', s2);

  // Control points beside the alignment
  const poly = FTAlign.buildPolyline(al, 'usft');
  const cps = [['CP 101', 1100, 45, 4652.318, 'undisturbed', 'Rebar & cap'], ['CP 102', 1600, -40, 4655.902, 'disturbed', 'Cap bent, re-check'],
    ['CP 103', 2100, 50, 4649.477, 'undisturbed', 'Mag nail in curb'], ['CP 104', 2440, -35, 4651.064, 'missing', 'Not found'], ['BM-1', 1020, 30, 4650.000, 'undisturbed', 'Brass disk, loop benchmark']];
  for (const [name, sta, off, el, status, note] of cps) {
    const q = FTAlign.pointAt(poly, sta, off);
    await ftSaveControlPoint({ id: 'betacp-' + name.replace(/\W/g, ''), projectId: P, name, status, northing: +q.y.toFixed(3), easting: +q.x.toFixed(3),
      elevation: el, newStation: FTAlign.fmtSta(sta, 'usft'), distanceNew: Math.abs(off), note, statusDate: status === 'uncategorized' ? '' : today, created: now });
  }

  // Level loop: BM-1 → TP1 → TP2 → back to BM-1 (closes +0.003 ft)
  const rows = [], bm = 4650.000;
  rows.push({ id: 'bm-b1', pointName: 'BM-1', elevation: bm, type: 'BM', remarks: 'Starting Benchmark', pointCode: '', pointStadia: null, bsDist: null, fsDist: null, isVoid: false, isDiNiLineLeveling: false });
  const legs = [['BM-1', 5.123, 120, 'TP1', 3.456, 118], ['TP1', 4.210, 110, 'TP2', 6.012, 112], ['TP2', 5.980, 115, 'BM-1', 5.842, 117]];
  let elev = bm;
  legs.forEach(([from, bs, bsd, to, fs, fsd], i) => {
    const hi = +(elev + bs).toFixed(3), e = +(hi - fs).toFixed(3), closing = i === legs.length - 1;
    rows.push({ id: 'bs-b' + i, pointName: to, bs, hi, bsDist: bsd, fsDist: null, remarks: 'BS on ' + from, type: 'SETUP_BS', pointStadia: null, isVoid: false, isDiNiLineLeveling: false });
    rows.push({ id: 'fs-b' + i, pointName: to, uniqueTPName: to, fs, hi, elevation: e, fsDist: fsd, bsDist: null, remarks: 'FS for ' + to + (closing ? ' (Closing)' : ''),
      type: closing ? 'CLOSING_FS' : 'TP_FS', ...(closing ? { closingKnownElev: bm, runType: 'loop' } : {}), pointStadia: bsd - fsd, isVoid: false, isDiNiLineLeveling: false,
      bsOnPrevForM5: bs, hiFromBSForM5: hi, bsDistForM5: bsd, prevPointNameForM5: from, ipsForM5: [] });
    elev = e;
  });
  const lid = 'loop_beta_sample', mis = +(elev - bm).toFixed(3);
  await ftSaveLevelProject({ id: P, number: '0000', desc: 'TEST – Beta Sample', notes: '', created: Date.now(), archived: false,
    loops: [{ id: lid, name: 'Sample loop', date: today, operator: 'Sample', created: Date.now(), lastModified: Date.now(), closed: true, rowCount: rows.length, source: 'new' }] });
  await ftSaveLevelLoop({ id: lid, projectId: P, projectDetails: { units: 'ft', date: today, projectNumber: '0000', description: 'TEST – Beta Sample', operator: 'Sample',
    recorder: '', instrument: 'Sample level', rodType: 'Philly Rod', decimalPrecision: 3 }, levelRows: rows, tpCounter: 2, lastCalculatedElevation: elev, lastPointNameForBS: null,
    misclosureText: `${mis.toFixed(3)} (Calc: ${elev.toFixed(3)}, Known: ${bm.toFixed(3)})` });

  // Bid items contract
  const it = (bidItem, description, quantity, unitMeas, unitPrice) => ({ id: 'bi' + bidItem, bidItem, description, quantity, unitMeas, unitPrice, itemCost: +(quantity * unitPrice).toFixed(2), note: '' });
  await ftSaveBidContract({ id: 'beta_test_bid', created: Date.now(), contractNo: '0000', projectNo: 'TEST – Beta Sample', projectId: '', county: 'Carson City',
    location: 'Near the District I office', contractor: 'Sample Contractor', designer: '', note: '', breakouts: [
      { no: '01', description: 'ROADWAY (SAMPLE)', constructionType: '', fromStation: '10+00.00', toStation: '24+63.30', note: '', items: [
        it('2020285', 'REMOVAL OF CULVERT PIPE', 120, 'LINFT', 55), it('2030140', 'ROADWAY EXCAVATION', 2450, 'CUYD', 18.5),
        it('3020110', 'TYPE 1 CLASS B AGGREGATE BASE', 1820, 'TON', 32), it('4020170', 'PLANTMIX SURFACING (TYPE 2C) (WET)', 1340, 'TON', 98.75),
        it('6030170', '18-INCH REINFORCED CONCRETE PIPE, CLASS III', 240, 'LINFT', 84)] },
      { no: '02', description: 'TRAFFIC CONTROL & STRIPING (SAMPLE)', constructionType: '', fromStation: '10+00.00', toStation: '24+63.30', note: '', items: [
        it('6180100', 'CONSTRUCTION SIGNS', 1, 'LS', 12500), it('6340200', 'PAINTED PAVEMENT MARKING (4-INCH)', 9800, 'LINFT', 0.35),
        it('6270110', 'PERMANENT SIGNS', 64, 'SQFT', 42)] }] });

  await ftBetaSeedSchedules(true);
  await ftBetaSeedStructLists(true);
  await ftSetSetting('betaSeed', { v: FT_BETA_SEED_VER, at: Date.now() });
  return true;
}

// Sample lighting / signal schedule items (made-up), on alignment label "S1" = SAMPLE CL
async function ftBetaSeedSchedules(force) {
  if (typeof ftSaveScheduleItem !== 'function') return;
  const P = FT_BETA_PROJ;
  if (!force && (await ftGetSetting('betaSeedSched', null))) return;
  if (!(await ftGet('projects', P))) return;
  if (!window.FTAlign) await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'lib/alignments.js'; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
  const al = (await FTAlign.getForProject(P))[0];
  await ftSaveScheduleProject({ projectId: P, alignMap: al ? { S1: al.id } : {}, imports: [{ file: 'Sample schedules (made up)', at: new Date().toISOString(), pages: '', items: 12 }] });
  const id = (sch, kind, no) => [P, sch, kind, no].join('|');
  const base = (sch, kind, itemNo, sta, offAbs, side, extra = {}) => ({ id: id(sch, kind, itemNo), projectId: P, schedule: sch, kind, itemNo, align: sta != null ? 'S1' : null,
    sta, offAbs, side, off: offAbs == null ? null : side === 'LT' ? -offAbs : offAbs, existing: false, flags: [], fields: {}, sub: [], status: 'not_started', history: [], note: '', photos: 0,
    source: { file: 'Sample schedules (made up)', page: 1, sheet: sch === 'Signal' ? 'T01' : 'LT01' }, ...extra });
  const items = [
    base('Lighting', 'lightpole', '0101', 1150, 38, 'RT', { type: 'TYPE 30-A', fields: { 'POLE TYPE': 'TYPE 30-A', 'ARM LENGTH': "15'" } }),
    base('Lighting', 'lightpole', '0102', 1400, 38, 'RT', { type: 'TYPE 30-A', status: 'installed', history: [{ status: 'installed', at: new Date(Date.now() - 864e5).toISOString(), by: 'BB' }] }),
    base('Lighting', 'lightpole', '0103', 1650, 40, 'LT', { type: 'TYPE 30-A' }),
    base('Lighting', 'pullbox', '01a', 1145, 34, 'RT', { type: 'NO. 3 1/2' }),
    base('Lighting', 'pullbox', '01b', 1395, 34, 'RT', { type: 'NO. 3 1/2', existing: true, comments: 'PROTECT IN PLACE' }),
    base('Lighting', 'pullbox', '01c', 1655, 36, 'LT', { type: 'NO. 5', flags: ['OCR not sure: offset'] }),
    base('Lighting', 'pedestal', 'SP-01a', 1100, 52, 'RT', { type: '120/240V' }),
    base('Lighting', 'conduit', '0101', null, null, '', { from: 'SP-01a', to: 'PULL BOX (01a)', lengthFt: 60, sub: [{ SIZE: '2"', QTY: '1' }] }),
    base('Lighting', 'conduit', '0102', null, null, '', { from: 'PULL BOX (01a)', to: 'PULL BOX (01b)', lengthFt: 250 }),
    base('Signal', 'signalpole', '01A', 2050, 42, 'RT', { type: '35A', fields: { 'POLE TYPE': '35A', 'ARM LENGTH': "40'" } }),
    base('Signal', 'head', '01A-H1', 2050, 42, 'RT', { parentNo: '01A', parentId: id('Signal', 'signalpole', '01A'), fields: { QUAD: '2', MOUNT: 'MA', TYPE: 'F' } }),
    base('Signal', 'head', '01A-H2', 2050, 42, 'RT', { parentNo: '01A', parentId: id('Signal', 'signalpole', '01A'), fields: { QUAD: '2', MOUNT: 'MA', TYPE: 'F' } }),
    base('Signal', 'cabinet', 'CAB 01A', 2080, 55, 'RT', { type: 'TYPE 332' }),
  ];
  const ix = no => id('Lighting', no.startsWith('SP') ? 'pedestal' : 'pullbox', no);
  items[7].fromId = ix('SP-01a'); items[7].toId = ix('01a'); items[8].fromId = ix('01a'); items[8].toId = ix('01b');
  for (const it of items) await ftSaveScheduleItem(it);
  await ftSetSetting('betaSeedSched', { at: Date.now() });
}

// Sample structure lists (made-up), using bid items of the sample AEB
async function ftBetaSeedStructLists(force) {
  if (typeof ftSaveStructureLists !== 'function') return;
  const P = FT_BETA_PROJ;
  if (!force && (await ftGetSetting('betaSeedStruct', null))) return;
  if (!(await ftGet('projects', P))) return;
  const src = { file: 'sample (made up)', at: new Date().toISOString(), pages: '1-2' };
  const row = (kind, n, sheet, note, desc, sta, q, county) => ({ id: kind + '_' + n, sheet, county: county || '', note, desc, sta, q, page: kind === 'roadway' ? 1 : 2, listSheet: kind === 'roadway' ? 'SL1' : 'SL2' });
  await ftSaveStructureLists({ projectId: P, lists: [
    { kind: 'roadway', label: 'Roadway Structure List', title: 'STRUCTURE LIST', source: src, pages: [{ page: 1, sheet: 'SL1' }], warnings: [], totals: [], ok: 3,
      items: [{ key: '2030140', no: '203 0140', desc: 'ROADWAY EXCAVATION', unit: 'CUYD' }, { key: '6270110', no: '627 0110', desc: 'PERMANENT SIGNS', unit: 'SQFT' }],
      rows: [row('roadway', 1, '3', '1', 'EXCAVATE FOR WIDENING', "'S1' 10+00 TO 'S1' 15+50 RT", { '2030140': 1200 }),
             row('roadway', 2, '3', '2', 'INSTALL SIGN (R2-1, 65 MPH)', "'S1' 12+40 RT", { '6270110': 24 }),
             row('roadway', 3, '4', '1', 'EXCAVATE FOR WIDENING', "'S1' 18+00 TO 'S1' 24+00 LT", { '2030140': 1250 }),
             row('roadway', 4, '4', '3', 'INSTALL SIGNS (W3-1 BOTH DIRECTIONS)', "'S1' 20+10 LT AND RT", { '6270110': 40 })] },
    { kind: 'drainage', label: 'Drainage Structure List', title: 'DRAINAGE STRUCTURE LIST', source: src, pages: [{ page: 2, sheet: 'SL2' }], warnings: [], totals: [], ok: 2,
      items: [{ key: '2020285', no: '202 0285', desc: 'REMOVAL OF CULVERT PIPE', unit: 'LINFT' }, { key: '6030170', no: '603 0170', desc: '18-INCH RCP, CLASS III', unit: 'LINFT' }],
      rows: [row('drainage', 1, '3', 'D1', 'REMOVE AND REPLACE 18-INCH CULVERT', "'S1' 13+20, 60' LT TO 60' RT", { '2020285': 60, '6030170': 120 }, 'CARSON CITY'),
             row('drainage', 2, '4', 'D1', 'REMOVE AND REPLACE 18-INCH CULVERT', "'S1' 21+75", { '2020285': 60, '6030170': 120 }, 'CARSON CITY')] },
  ] });
  await ftSetSetting('betaSeedStruct', { at: Date.now() });
}

// First visit to any Beta page: add the sample, then reload once so the page shows it.
(async () => {
  try { if (await ftBetaSeed(false) && !/index\.html$|\/beta\/$/.test(location.pathname)) location.reload(); } catch (e) { console.warn('[beta seed]', e); }
})();
