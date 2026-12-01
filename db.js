// db.js — Field Tools IndexedDB layer
'use strict';

// The Beta build (/beta/) keeps its own data so testing never touches the crew's real projects.
const FT_IS_BETA = typeof location !== 'undefined' && /\/beta\//.test(location.pathname);
const FT_DB_NAME = FT_IS_BETA ? 'FieldToolsBetaDB' : 'FieldToolsDB';
const FT_AP_DB_NAME = FT_IS_BETA ? 'FieldToolsBetaStationPhotos' : 'FieldToolsStationPhotos';
const FT_BACKUP_LS = FT_IS_BETA ? 'ftLastBackupBeta' : 'ftLastBackup';
const FT_DB_VERSION = 6;
let _dbPromise = null;

function ftOpenDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(FT_DB_NAME, FT_DB_VERSION);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      // Key-value settings
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings');
      }
      // Unified project registry
      if (!db.objectStoreNames.contains('projects')) {
        const s = db.createObjectStore('projects', { keyPath: 'id' });
        s.createIndex('created', 'created');
      }
      // Leveling project metadata (separate from main registry for compat)
      if (!db.objectStoreNames.contains('levelProjects')) {
        db.createObjectStore('levelProjects', { keyPath: 'id' });
      }
      // Each leveling loop stored separately
      if (!db.objectStoreNames.contains('levelLoops')) {
        const s = db.createObjectStore('levelLoops', { keyPath: 'id' });
        s.createIndex('projectId', 'projectId');
      }
      // Slope stake sessions
      if (!db.objectStoreNames.contains('stakeSessions')) {
        const s = db.createObjectStore('stakeSessions', { keyPath: 'id' });
        s.createIndex('projectId', 'projectId');
      }
      // Slope stake templates (global, not per-project)
      if (!db.objectStoreNames.contains('stakeTemplates')) {
        db.createObjectStore('stakeTemplates', { keyPath: 'id' });
      }
      // Defined stakes list
      if (!db.objectStoreNames.contains('stakesList')) {
        const s = db.createObjectStore('stakesList', { keyPath: 'id' });
        s.createIndex('projectId', 'projectId');
      }
      // Stake ranges
      if (!db.objectStoreNames.contains('stakeRanges')) {
        const s = db.createObjectStore('stakeRanges', { keyPath: 'id' });
        s.createIndex('projectId', 'projectId');
      }
      // Materials data — one record per contract/project
      if (!db.objectStoreNames.contains('materials')) {
        db.createObjectStore('materials', { keyPath: 'id' });
      }
      // Grade calc history (up to 15 entries)
      if (!db.objectStoreNames.contains('gradeHistory')) {
        db.createObjectStore('gradeHistory', { keyPath: 'id' });
      }
      // Area totals
      if (!db.objectStoreNames.contains('areaTotals')) {
        db.createObjectStore('areaTotals', { keyPath: 'id' });
      }
      // Current stake session context (navigation state)
      if (!db.objectStoreNames.contains('stakeContext')) {
        db.createObjectStore('stakeContext');
      }
      // Thinlift Compaction Tests (T335)
      if (!db.objectStoreNames.contains('compactionTests')) {
        const s = db.createObjectStore('compactionTests', { keyPath: 'id' });
        s.createIndex('projectId', 'projectId');
        s.createIndex('created', 'created');
      }
      // Soil Compaction Tests (T103G) — NDOT 040-047
      if (!db.objectStoreNames.contains('soilTests')) {
        const s = db.createObjectStore('soilTests', { keyPath: 'id' });
        s.createIndex('projectId', 'projectId');
        s.createIndex('created', 'created');
      }
      // Control Point Projects
      if (!db.objectStoreNames.contains('controlProjects')) {
        const s = db.createObjectStore('controlProjects', { keyPath: 'id' });
        s.createIndex('created', 'created');
      }
      // Control Points
      if (!db.objectStoreNames.contains('controlPoints')) {
        const s = db.createObjectStore('controlPoints', { keyPath: 'id' });
        s.createIndex('projectId', 'projectId');
        s.createIndex('status', 'status');
      }
      // Bid Estimate contracts (Agreement Estimate PDF imports)
      if (!db.objectStoreNames.contains('bidContracts')) {
        const s = db.createObjectStore('bidContracts', { keyPath: 'id' });
        s.createIndex('created', 'created');
      }
    };
    req.onsuccess = e => {
      const db = e.target.result;
      // Allow future version upgrades to proceed without being blocked
      db.onversionchange = () => { db.close(); _dbPromise = null; };
      resolve(db);
    };
    req.onerror = e => { _dbPromise = null; reject(e.target.error); };
    req.onblocked = () => { _dbPromise = null; reject(new Error('DB blocked — close other tabs and reload.')); };
  });
  return _dbPromise;
}

// --- Low-level helpers ---
async function ftGet(store, key) {
  const db = await ftOpenDB();
  return new Promise((res, rej) => {
    const r = db.transaction(store, 'readonly').objectStore(store).get(key);
    r.onsuccess = () => res(r.result ?? null);
    r.onerror = () => rej(r.error);
  });
}
async function ftGetAll(store) {
  const db = await ftOpenDB();
  return new Promise((res, rej) => {
    const r = db.transaction(store, 'readonly').objectStore(store).getAll();
    r.onsuccess = () => res(r.result ?? []);
    r.onerror = () => rej(r.error);
  });
}
async function ftGetByIndex(store, index, value) {
  const db = await ftOpenDB();
  return new Promise((res, rej) => {
    const r = db.transaction(store, 'readonly').objectStore(store).index(index).getAll(value);
    r.onsuccess = () => res(r.result ?? []);
    r.onerror = () => rej(r.error);
  });
}
async function ftPut(store, value, key) {
  const db = await ftOpenDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, 'readwrite');
    const r = key !== undefined ? tx.objectStore(store).put(value, key) : tx.objectStore(store).put(value);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function ftDelete(store, key) {
  const db = await ftOpenDB();
  return new Promise((res, rej) => {
    const r = db.transaction(store, 'readwrite').objectStore(store).delete(key);
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
  });
}
async function ftDeleteByIndex(store, index, value) {
  const db = await ftOpenDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    const req = os.index(index).openCursor(IDBKeyRange.only(value));
    const deletes = [];
    req.onsuccess = e => {
      const cursor = e.target.result;
      if (cursor) { deletes.push(new Promise((r2,j2)=>{ const d=cursor.delete(); d.onsuccess=()=>r2(); d.onerror=()=>j2(d.error); })); cursor.continue(); }
      else { Promise.all(deletes).then(res).catch(rej); }
    };
    req.onerror = () => rej(req.error);
  });
}
async function ftClear(store) {
  const db = await ftOpenDB();
  return new Promise((res, rej) => {
    const r = db.transaction(store, 'readwrite').objectStore(store).clear();
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
  });
}

// --- Settings helpers ---
async function ftGetSetting(key, fallback = null) {
  const v = await ftGet('settings', key);
  return v !== null ? v : fallback;
}
async function ftSetSetting(key, value) {
  return ftPut('settings', value, key);
}

// --- Project helpers ---
async function ftGetAllProjects() { return ftGetAll('projects'); }
async function ftSaveProject(proj) { return ftPut('projects', proj); }
async function ftDeleteProject(id) { return ftDelete('projects', id); }

// --- Project title helper (shared across all tools) ---
// Hierarchy: contractNumber → projectId → projectNumber
// Format: "identifier : name" or just "identifier" if no name
// Fill a <select> with Project Manager projects (titles like "3812 : US 50"). Returns the projects.
async function ftFillProjectSelect(sel, value, noneLabel = '— Select project —') {
  if (!sel) return [];
  const all = await ftGetAllProjects();
  const projs = all.filter(p => !p.archived || p.id === value)
    .sort((a, b) => ftProjectTitle(a).localeCompare(ftProjectTitle(b), undefined, { numeric: true }));
  const h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  sel.innerHTML = `<option value="">${h(noneLabel)}</option>` + projs.map(p => `<option value="${h(p.id)}">${h(ftProjectTitle(p))}</option>`).join('');
  sel.value = value || '';
  return all;
}
// Contract number to print on forms (falls back to the project number)
function ftContractOf(p) { return p ? (p.contractNumber || p.projectNumber || '') : ''; }
function ftProjectTitle(p) {
  if (!p) return 'Unnamed Project';
  const id = p.contractNumber || p.projectId || p.projectNumber || '';
  const name = p.name || '';
  if (id && name) return id + ' : ' + name;
  return id || name || 'Unnamed Project';
}

// --- LevelProject (metadata only, no loop data) ---
async function ftGetLevelProject(id) { return ftGet('levelProjects', id); }
async function ftGetAllLevelProjects() { return ftGetAll('levelProjects'); }
async function ftSaveLevelProject(proj) { return ftPut('levelProjects', proj); }
async function ftDeleteLevelProject(id) { return ftDelete('levelProjects', id); }

// --- LevelLoop (full loop data) ---
async function ftGetLevelLoop(id) { return ftGet('levelLoops', id); }
async function ftGetLoopsForProject(projectId) { return ftGetByIndex('levelLoops', 'projectId', projectId); }
async function ftSaveLevelLoop(loop) { return ftPut('levelLoops', loop); }
async function ftDeleteLevelLoop(id) { return ftDelete('levelLoops', id); }
async function ftDeleteLoopsForProject(projectId) { return ftDeleteByIndex('levelLoops', 'projectId', projectId); }

// --- StakeSessions ---
async function ftGetStakeSessions(projectId) { return ftGetByIndex('stakeSessions', 'projectId', projectId); }
async function ftGetStakeSession(id) { return ftGet('stakeSessions', id); }
async function ftSaveStakeSession(sess) { return ftPut('stakeSessions', sess); }
async function ftDeleteStakeSession(id) { return ftDelete('stakeSessions', id); }
async function ftDeleteStakeSessionsForProject(projectId) { return ftDeleteByIndex('stakeSessions', 'projectId', projectId); }

// --- Templates / Stakes / Ranges ---
async function ftGetAllTemplates() { return ftGetAll('stakeTemplates'); }
async function ftSaveTemplate(t) { return ftPut('stakeTemplates', t); }
async function ftDeleteTemplate(id) { return ftDelete('stakeTemplates', id); }

async function ftGetAllStakesList() { return ftGetAll('stakesList'); }
async function ftSaveStake(s) { return ftPut('stakesList', s); }
async function ftDeleteStake(id) { return ftDelete('stakesList', id); }

async function ftGetAllRanges() { return ftGetAll('stakeRanges'); }
async function ftSaveRange(r) { return ftPut('stakeRanges', r); }
async function ftDeleteRange(id) { return ftDelete('stakeRanges', id); }

// --- Materials ---
async function ftGetMaterials(projectId) { return ftGet('materials', projectId); }
async function ftGetAllMaterials() { return ftGetAll('materials'); }
async function ftSaveMaterials(contract) { return ftPut('materials', contract); }
async function ftDeleteMaterials(projectId) { return ftDelete('materials', projectId); }

// --- Grade history ---
async function ftGetGradeHistory() { return ftGetAll('gradeHistory'); }
async function ftSaveGradeHistory(arr) {
  await ftClear('gradeHistory');
  for (const item of arr) await ftPut('gradeHistory', item);
}

// --- Compaction Tests (T335) ---
async function ftGetAllCompactionTests() { return ftGetAll('compactionTests'); }
async function ftGetCompactionTest(id) { return ftGet('compactionTests', id); }
async function ftSaveCompactionTest(rec) { return ftPut('compactionTests', rec); }
async function ftDeleteCompactionTest(id) { return ftDelete('compactionTests', id); }
async function ftGetCompactionTestsByProject(projectId) { return ftGetByIndex('compactionTests', 'projectId', projectId); }

// --- Soil Compaction Tests (T103G) ---
async function ftGetAllSoilTests() { return ftGetAll('soilTests'); }
async function ftGetSoilTest(id) { return ftGet('soilTests', id); }
async function ftSaveSoilTest(rec) { return ftPut('soilTests', rec); }
async function ftDeleteSoilTest(id) { return ftDelete('soilTests', id); }
async function ftGetSoilTestsByProject(projectId) { return ftGetByIndex('soilTests', 'projectId', projectId); }

// --- Area totals ---
async function ftGetAreaTotals() { return ftGetAll('areaTotals'); }
async function ftSaveAreaTotals(arr) {
  await ftClear('areaTotals');
  for (const item of arr) await ftPut('areaTotals', item);
}

// --- Control Point Projects ---
async function ftGetAllControlProjects() { return ftGetAll('controlProjects'); }
async function ftGetControlProject(id) { return ftGet('controlProjects', id); }
async function ftSaveControlProject(proj) { return ftPut('controlProjects', proj); }
async function ftDeleteControlProject(id) { return ftDelete('controlProjects', id); }

// --- Control Points ---
async function ftGetControlPointsByProject(projectId) { return ftGetByIndex('controlPoints', 'projectId', projectId); }
async function ftGetControlPoint(id) { return ftGet('controlPoints', id); }
async function ftSaveControlPoint(pt) { return ftPut('controlPoints', pt); }
async function ftDeleteControlPoint(id) { return ftDelete('controlPoints', id); }
async function ftDeleteControlPointsForProject(projectId) { return ftDeleteByIndex('controlPoints', 'projectId', projectId); }

// --- Bid Estimate Contracts ---
async function ftGetAllBidContracts() { return ftGetAll('bidContracts'); }
async function ftGetBidContract(id) { return ftGet('bidContracts', id); }
async function ftSaveBidContract(c) { return ftPut('bidContracts', c); }
async function ftDeleteBidContract(id) { return ftDelete('bidContracts', id); }
// Which bid contracts (AEBs) belong to a project: an explicit link set when the AEB was synced to Project
// Manager, otherwise the same contract number, or the same NDOT Project ID (EA).
function ftBidMatchesProject(b, proj) {
  if (!b || !proj) return false;
  if (b.pmProjectId) return b.pmProjectId === proj.id;
  const n = s => String(s || '').trim().toLowerCase();
  if (b.projectId && b.projectId === proj.id) return true;
  if (n(b.contractNo) && n(b.contractNo) === n(proj.contractNumber)) return true;
  if (n(b.projectId) && n(b.projectId) === n(proj.projectId)) return true;
  return false;
}
async function ftGetBidContractsForProject(projectId) {
  const [proj, all] = await Promise.all([ftGet('projects', projectId), ftGetAllBidContracts()]);
  return all.filter(b => ftBidMatchesProject(b, proj || { id: projectId }));
}

// --- Stake session context (navigation) ---
async function ftGetStakeContext() { return ftGet('stakeContext', 'active'); }
async function ftSetStakeContext(ctx) { return ftPut('stakeContext', ctx, 'active'); }

// --- Alignments (stored by Station / Offset & Station Photos in their own IndexedDB) ---
function _ftAlignDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(FT_AP_DB_NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      ['alignments', 'photos'].forEach(n => { if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: 'id' }); });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function _ftAlignTx(mode, fn) {
  const db = await _ftAlignDB();
  return new Promise((res, rej) => { const tx = db.transaction('alignments', mode); const q = fn(tx.objectStore('alignments')); tx.oncomplete = () => res(q ? q.result : undefined); tx.onerror = () => rej(tx.error); });
}
async function ftGetAlignmentsForProject(projectId) {
  try { return (await _ftAlignTx('readonly', os => os.getAll())).filter(a => a.projId === projectId); } catch (e) { return []; }
}
const ftGetAlignment = id => _ftAlignTx('readonly', os => os.get(id));
const ftSaveAlignment = rec => _ftAlignTx('readwrite', os => os.put(rec));
// Per-project coordinate settings used by Station / Offset (zone, units, combined factor, check-in shift)
async function ftGetStationingSettings(projectId) {
  const s = await ftGetSetting('ftStationing', null);
  const ps = s && s.p && s.p[projectId];
  if (!ps) return null;
  const { lockId, target, stakeActive, ...keep } = ps;
  return keep;
}
async function ftSaveStationingSettingsIfMissing(projectId, ps) {
  if (!ps) return false;
  const s = (await ftGetSetting('ftStationing', null)) || { g: {}, p: {} };
  s.p = s.p || {};
  if (s.p[projectId] && Object.keys(s.p[projectId]).length > 2) return false;
  s.p[projectId] = Object.assign(s.p[projectId] || {}, ps);
  await ftSetSetting('ftStationing', s);
  return true;
}

// --- Backup / Transfer helpers ---

// Load all data associated with a project across every store
async function ftGetProjectManifest(projectId) {
  const [levelProject, controlProject, materials, allBidContracts,
         loops, controlPts, sessions, sList, sRanges, compTests, soilTests, alignments
        ] = await Promise.all([
    ftGetLevelProject(projectId),
    ftGetControlProject(projectId),
    ftGetMaterials(projectId),
    ftGetAllBidContracts(),
    ftGetLoopsForProject(projectId),
    ftGetControlPointsByProject(projectId),
    ftGetStakeSessions(projectId),
    ftGetByIndex('stakesList', 'projectId', projectId),
    ftGetByIndex('stakeRanges', 'projectId', projectId),
    ftGetCompactionTestsByProject(projectId),
    ftGetSoilTestsByProject(projectId),
    ftGetAlignmentsForProject(projectId),
  ]);
  const projRec = await ftGet('projects', projectId);
  return {
    projectId,
    levelProject: levelProject || null,
    controlProject: controlProject || null,
    materials: materials || null,
    bidContracts: allBidContracts.filter(b => ftBidMatchesProject(b, projRec || { id: projectId })),
    levelLoops: loops,
    controlPoints: controlPts,
    stakeSessions: sessions,
    stakesList: sList,
    stakeRanges: sRanges,
    compactionTests: compTests,
    soilTests: soilTests,
    alignments: alignments,
  };
}

// Build an export package from a selection array.
// selProjects: [{ projectId, levelLoops: [id,...], controlPoints: [id,...],
//   stakeSessions: [id,...], materialIndices: [0,1,...], compactionTests: [id,...],
//   soilTests: [id,...], bidContracts: [id,...] }]
// Each array is the exact list of IDs (or material indices) to include.
async function ftExportSelected(selProjects) {
  const allProjects = await ftGetAllProjects();
  const pick = (arr, ids) => arr.filter(r => ids.includes(r.id));
  const result = {
    exportedAt: new Date().toISOString(),
    version: FT_DB_VERSION,
    format: 'surveytoolsbackup-v1',
    projects: [],
  };
  for (const sel of selProjects) {
    const proj = allProjects.find(p => p.id === sel.projectId);
    if (!proj) continue;
    const m = await ftGetProjectManifest(sel.projectId);

    let selectedMaterials = null;
    if (m.materials) {
      const mats = m.materials.materials || [];
      const items = mats.filter((_, i) => sel.materialIndices.includes(i));
      selectedMaterials = { ...m.materials, materials: items };
    }

    const selectedLoops = pick(m.levelLoops, sel.levelLoops);
    const selectedCPs = pick(m.controlPoints, sel.controlPoints);
    const selectedSessions = pick(m.stakeSessions, sel.stakeSessions);

    result.projects.push({
      project: proj,
      levelProject: selectedLoops.length > 0 ? m.levelProject : null,
      levelLoops: selectedLoops,
      controlProject: selectedCPs.length > 0 ? m.controlProject : null,
      controlPoints: selectedCPs,
      stakeSessions: selectedSessions,
      stakesList: selectedSessions.length > 0 ? m.stakesList : [],
      stakeRanges: selectedSessions.length > 0 ? m.stakeRanges : [],
      materials: selectedMaterials,
      compactionTests: pick(m.compactionTests, sel.compactionTests),
      soilTests: pick(m.soilTests, sel.soilTests),
      bidContracts: pick(m.bidContracts, sel.bidContracts),
      alignments: pick(m.alignments, sel.alignments || []),
      stationingSettings: pick(m.alignments, sel.alignments || []).length ? await ftGetStationingSettings(sel.projectId) : null,
    });
  }
  return result;
}

// Import a package. selProjects mirrors the selection format; pass null to import everything.
// Merge rule: records whose id already exists in a store are skipped.
// Returns [{ projectId, added, skipped }]
async function ftImportSelected(pkg, selProjects) {
  const summary = [];
  const pick = (arr, ids) => {
    if (!arr || arr.length === 0) return [];
    if (ids === null || ids === undefined) return arr;
    return arr.filter(r => ids.includes(r.id));
  };

  for (const pd of (pkg.projects || [])) {
    const projId = pd.project.id;
    const sel = selProjects ? selProjects.find(s => s.projectId === projId) : null;
    let added = 0, skipped = 0;

    const existProj = await ftGet('projects', projId);
    if (!existProj) { await ftSaveProject(pd.project); added++; } else skipped++;

    if (pd.levelProject) {
      const lp = await ftGetLevelProject(projId);
      if (!lp) { await ftSaveLevelProject(pd.levelProject); added++; } else skipped++;
    }

    for (const loop of pick(pd.levelLoops, sel?.levelLoops)) {
      const ex = await ftGetLevelLoop(loop.id);
      if (!ex) { await ftSaveLevelLoop(loop); added++; } else skipped++;
    }

    if (pd.controlProject) {
      const cp = await ftGetControlProject(projId);
      if (!cp) { await ftSaveControlProject(pd.controlProject); added++; } else skipped++;
    }

    for (const cp of pick(pd.controlPoints, sel?.controlPoints)) {
      const ex = await ftGetControlPoint(cp.id);
      if (!ex) { await ftSaveControlPoint(cp); added++; } else skipped++;
    }

    for (const sess of pick(pd.stakeSessions, sel?.stakeSessions)) {
      const ex = await ftGetStakeSession(sess.id);
      if (!ex) { await ftSaveStakeSession(sess); added++; } else skipped++;
    }

    for (const s of (pd.stakesList || [])) {
      const ex = await ftGet('stakesList', s.id);
      if (!ex) { await ftSaveStake(s); added++; } else skipped++;
    }
    for (const r of (pd.stakeRanges || [])) {
      const ex = await ftGet('stakeRanges', r.id);
      if (!ex) { await ftSaveRange(r); added++; } else skipped++;
    }

    if (pd.materials) {
      const incomingItems = pd.materials.materials || [];
      const selectedItems = (!sel || sel.materialIndices === null || sel.materialIndices === undefined)
        ? incomingItems
        : incomingItems.filter((_, i) => sel.materialIndices.includes(i));
      if (selectedItems.length > 0) {
        const existingMat = await ftGetMaterials(projId);
        if (!existingMat) {
          await ftSaveMaterials({ ...pd.materials, materials: selectedItems });
          added += selectedItems.length;
        } else {
          const merged = [...(existingMat.materials || [])];
          for (const m of selectedItems) {
            const sig = (m.category || '') + '|' + (m.hma_id || m.conc_id || m.gran_name || m.other_name || '');
            const dup = merged.some(e => (e.category || '') + '|' + (e.hma_id || e.conc_id || e.gran_name || e.other_name || '') === sig);
            if (!dup) { merged.push(m); added++; } else skipped++;
          }
          await ftSaveMaterials({ ...existingMat, materials: merged });
        }
      }
    }

    for (const t of pick(pd.compactionTests, sel?.compactionTests)) {
      const ex = await ftGetCompactionTest(t.id);
      if (!ex) { await ftSaveCompactionTest(t); added++; } else skipped++;
    }

    for (const t of pick(pd.soilTests, sel?.soilTests)) {
      const ex = await ftGetSoilTest(t.id);
      if (!ex) { await ftSaveSoilTest(t); added++; } else skipped++;
    }

    for (const bid of pick(pd.bidContracts, sel?.bidContracts)) {
      const ex = await ftGetBidContract(bid.id);
      if (!ex) { await ftSaveBidContract(bid); added++; } else skipped++;
    }

    const alignsIn = pick(pd.alignments, sel?.alignments);
    for (const a of alignsIn) {
      const ex = await ftGetAlignment(a.id);
      if (!ex) { await ftSaveAlignment({ ...a, projId }); added++; } else skipped++;
    }
    if (alignsIn.length && pd.stationingSettings) await ftSaveStationingSettingsIfMissing(projId, pd.stationingSettings);

    summary.push({ projectId: projId, added, skipped });
  }
  return summary;
}

// --- One-tap full backup + reminder ---
const FT_BACKUP_DAYS = 7;
// Everything in the app, as a Project Manager backup file (all projects, archived included)
async function ftBackupEverything() {
  const projects = await ftGetAllProjects(), sel = [];
  for (const p of projects) {
    const m = await ftGetProjectManifest(p.id), ids = a => (a || []).map(r => r.id);
    sel.push({ projectId: p.id, levelLoops: ids(m.levelLoops), controlPoints: ids(m.controlPoints), stakeSessions: ids(m.stakeSessions),
      materialIndices: m.materials ? (m.materials.materials || []).map((_, i) => i) : [], compactionTests: ids(m.compactionTests), soilTests: ids(m.soilTests),
      bidContracts: ids(m.bidContracts), alignments: ids(m.alignments) });
  }
  const pkg = await ftExportSelected(sel);
  // stake lists / coordinate settings are kept for every project, even ones without alignments
  for (const pd of pkg.projects) if (!pd.stationingSettings && typeof ftGetStationingSettings === 'function') pd.stationingSettings = await ftGetStationingSettings(pd.project.id);
  return pkg;
}
// Save a backup: share sheet on phones (Save to Files / OneDrive / Mail), download elsewhere
async function ftSaveBackupFile(pkg, name) {
  name = name || `fieldtools-backup_${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([JSON.stringify(pkg, null, 1)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (mobile && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); }
    catch (e) { if (e && e.name === 'AbortError') return false; throw e; }
  } else {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  await ftMarkBackedUp();
  return true;
}
// Save any text file (CSV etc.): share sheet on phones, download elsewhere. Returns false if the share was cancelled.
async function ftSaveTextFile(text, name, type = 'text/csv') {
  const blob = new Blob([text], { type }), file = new File([blob], name, { type });
  const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (mobile && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); }
    catch (e) { if (e && e.name === 'AbortError') return false; throw e; }
  } else {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  return true;
}
async function ftMarkBackedUp() { const t = Date.now(); try { localStorage.setItem(FT_BACKUP_LS, t); } catch (e) {} await ftSetSetting('ftLastBackup', t); }
async function ftLastBackup() { const v = await ftGetSetting('ftLastBackup', null); return v || +(localStorage.getItem(FT_BACKUP_LS) || 0) || null; }

// --- Persistent storage request ---
async function ftRequestPersistentStorage() {
  if (navigator.storage && navigator.storage.persist) {
    const granted = await navigator.storage.persist();
    console.log('[FieldTools] Persistent storage:', granted ? 'granted' : 'denied');
    return granted;
  }
  return false;
}

// Init: request persistent storage on first load
ftOpenDB().then(() => ftRequestPersistentStorage()).catch(console.error);

// --- App updates: register the service worker on every page (db.js is loaded everywhere) ---
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').then(r => r.update().catch(() => {})).catch(() => {});
}
