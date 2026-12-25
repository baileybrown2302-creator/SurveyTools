// db.js — Field Tools IndexedDB layer
'use strict';

// The Beta build (/beta/) keeps its own data so testing never touches the crew's real projects.
const FT_IS_BETA = typeof location !== 'undefined' && /\/beta\//.test(location.pathname);
const FT_DB_NAME = FT_IS_BETA ? 'FieldToolsBetaDB' : 'FieldToolsDB';
const FT_AP_DB_NAME = FT_IS_BETA ? 'FieldToolsBetaStationPhotos' : 'FieldToolsStationPhotos';
const FT_BACKUP_LS = FT_IS_BETA ? 'ftLastBackupBeta' : 'ftLastBackup';
const FT_SYNC_LS = FT_IS_BETA ? 'ftCrewSyncBeta' : 'ftCrewSync';   // set once this device joins a crew (lib/sync.js)
const FT_DB_VERSION = 7;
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
      // Schedules: lighting / signal / ITS items read from plan schedule sheets (schedules.html)
      if (!db.objectStoreNames.contains('scheduleItems')) {
        const s = db.createObjectStore('scheduleItems', { keyPath: 'id' });
        s.createIndex('projectId', 'projectId');
      }
      if (!db.objectStoreNames.contains('scheduleProjects')) db.createObjectStore('scheduleProjects', { keyPath: 'projectId' });
      if (!db.objectStoreNames.contains('schedulePhotos')) {
        const s = db.createObjectStore('schedulePhotos', { keyPath: 'id' });
        s.createIndex('itemId', 'itemId');
        s.createIndex('projectId', 'projectId');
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
// Records in these stores get updatedAt (ms) each time they're saved, so an import can tell which copy
// is newer (see ftImportSelected). Alignments live in their own database; lib/alignments.js stamps them.
const FT_STAMPED = new Set(['projects', 'levelProjects', 'levelLoops', 'stakeSessions', 'stakesList', 'stakeRanges',
  'materials', 'compactionTests', 'soilTests', 'controlProjects', 'controlPoints', 'bidContracts', 'scheduleItems', 'scheduleProjects']);
async function ftPut(store, value, key) {
  if (key === undefined && FT_STAMPED.has(store) && value && typeof value === 'object') value = { ...value, updatedAt: Date.now() };
  return _ftPutRaw(store, value, key);
}
// Save as given, keeping the record's own updatedAt (imports)
async function _ftPutRaw(store, value, key) {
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

// --- Schedules (lighting / signal / ITS checklist) ---
async function ftGetScheduleProject(projectId) { return ftGet('scheduleProjects', projectId); }
async function ftSaveScheduleProject(rec) { return ftPut('scheduleProjects', rec); }
async function ftGetScheduleItems(projectId) { return ftGetByIndex('scheduleItems', 'projectId', projectId); }
async function ftGetScheduleItem(id) { return ftGet('scheduleItems', id); }
async function ftSaveScheduleItem(it) { return ftPut('scheduleItems', it); }
async function ftDeleteScheduleItem(id) { return ftDelete('scheduleItems', id); }
async function ftGetSchedulePhotos(itemId) { return ftGetByIndex('schedulePhotos', 'itemId', itemId); }
async function ftGetSchedulePhotosForProject(projectId) { return ftGetByIndex('schedulePhotos', 'projectId', projectId); }

// --- Structure lists (roadway / drainage / lighting & ITS lists read from the plan set) ---
// One record per project in the settings store: { projectId, updatedAt, source: {file, importedAt}, lists: [...] }
async function ftGetStructureLists(projectId) { return ftGetSetting('ftStructLists:' + projectId, null); }
async function ftSaveStructureLists(rec) { rec.updatedAt = Date.now(); return ftSetSetting('ftStructLists:' + rec.projectId, rec); }

// --- Field status of the structure list notes: status, date, initials, note and photos ---
// Kept apart from the lists, so reading the plan set again doesn't touch it. One record per project in the settings store:
//   { projectId, updatedAt, notes: { <key>: { status, history: [{ status, at, by, items }], items: { <bid item key>: { done, at, by } }, note, noteAt, noteBy, ref, updatedAt } } }
// history items: the note's bid items at that time. FTStruct.noteState works out from both which bid items are done.
// key: FTStruct.noteBase (the same on every device), ref: what the plans said when it was last marked (FTStruct.refOf).
// Photos are in schedulePhotos with itemId ftStructPhotoItem(projectId, key).
async function ftGetStructField(projectId) { return ftGetSetting('ftStructField:' + projectId, null); }
// Read, change and save in one transaction. fn(notes) changes the notes in place and returns false when nothing changed
async function _ftEditStructField(projectId, fn) {
  const db = await ftOpenDB(), id = 'ftStructField:' + projectId;
  return new Promise((res, rej) => {
    const tx = db.transaction('settings', 'readwrite'), os = tx.objectStore('settings'), q = os.get(id);
    let rec, err;
    q.onsuccess = () => {
      try {
        rec = q.result || { projectId, updatedAt: 0, notes: {} };
        if (fn(rec.notes) !== false) { rec.updatedAt = Date.now(); os.put(rec, id); }
      } catch (e) { err = e; tx.abort(); }
    };
    tx.oncomplete = () => res(rec); tx.onabort = tx.onerror = () => rej(err || tx.error);
  });
}
// marks: [{ key, ref, items: [bid item keys] }]; change: { status, by }, { item, done, by } or { note, by }
async function ftUpdateStructNotes(projectId, marks, change) {
  return _ftEditStructField(projectId, notes => {
    for (const { key, ref, items } of marks) {
      const o = notes[key] || { status: 'not_started', history: [], note: '' }, now = Date.now();
      // never before the last mark, also when the clock of another phone was ahead
      const last = Math.max(0, ...[...o.history, ...Object.values(o.items || {})].map(h => Date.parse(h.at) || 0)), at = new Date(Math.max(now, last + 1)).toISOString();
      if (change.status) {
        o.history = o.history.concat([{ status: change.status, at, by: change.by || '', ...(items ? { items } : {}) }]);
        o.status = change.status;
      }
      if (change.item) o.items = { ...o.items, [change.item]: { done: !!change.done, at, by: change.by || '' } };
      if (change.note !== undefined) { o.note = change.note; o.noteAt = Math.max(now, (o.noteAt || 0) + 1); o.noteBy = change.by || ''; }
      if (ref) o.ref = ref;
      o.updatedAt = Math.max(now, (o.updatedAt || 0) + 1);
      notes[key] = o;
    }
  });
}
// Two copies of the same note's record: every status change of both is kept and the latest one is the status; the
// newer mark of each bid item and the newer note text win. The order of a and b doesn't matter, so phones that swap copies end up the same.
function ftMergeStructNote(a, b) {
  const seen = new Set(), history = [...(a.history || []), ...(b.history || [])]
    .filter(h => { const k = h.at + '|' + h.status + '|' + (h.by || ''); return seen.has(k) ? false : seen.add(k); })
    .sort((x, y) => { const p = x.at + '|' + x.status + '|' + (x.by || ''), q = y.at + '|' + y.status + '|' + (y.by || ''); return p < q ? -1 : p > q ? 1 : 0; });
  const newer = (x, y, k) => (x[k] || 0) !== (y[k] || 0) ? ((x[k] || 0) > (y[k] || 0) ? x : y) : (_ftSameJson(x) >= _ftSameJson(y) ? x : y);
  const t = newer(a, b, 'noteAt'), n = newer(a, b, 'updatedAt'), out = { ...n, history, status: history.length ? history[history.length - 1].status : 'not_started', note: t.note || '' };
  for (const k of ['noteAt', 'noteBy']) if (t[k] !== undefined) out[k] = t[k]; else delete out[k];
  if (a.items || b.items) {
    out.items = { ...a.items };
    for (const [k, y] of Object.entries(b.items || {})) { const x = out.items[k]; if (!x || y.at > x.at || (y.at === x.at && _ftSameJson(y) > _ftSameJson(x))) out.items[k] = y; }
  }
  return out;
}
// Merge the field record of another device into this one's, note by note. Returns { added, updated, same, kept }
async function ftMergeStructField(projectId, incoming) {
  const n = { added: 0, updated: 0, same: 0, kept: 0 };
  await _ftEditStructField(projectId, notes => {
    for (const [key, inc] of Object.entries((incoming && incoming.notes) || {})) {
      const ex = notes[key];
      if (!ex) { notes[key] = inc; n.added++; continue; }
      if (_ftSameJson(ex) === _ftSameJson(inc)) { n.same++; continue; }
      const m = ftMergeStructNote(ex, inc);
      if (_ftSameJson(m) === _ftSameJson(ex)) n.kept++; else { notes[key] = m; n.updated++; }
    }
    return !!(n.added || n.updated);
  });
  return n;
}
const ftStructPhotoItem = (projectId, key) => 'sn|' + projectId + '|' + key;
const _ftStructPhotoRange = projectId => IDBKeyRange.bound('sn|' + projectId + '|', 'sn|' + projectId + '|\uffff');
async function ftGetStructPhotosForProject(projectId) { return ftGetByIndex('schedulePhotos', 'itemId', _ftStructPhotoRange(projectId)); }
// { itemId: number of photos }, without loading the pictures
async function ftCountStructPhotos(projectId) {
  const db = await ftOpenDB(), out = {};
  return new Promise((res, rej) => {
    const r = db.transaction('schedulePhotos', 'readonly').objectStore('schedulePhotos').index('itemId').openKeyCursor(_ftStructPhotoRange(projectId));
    r.onsuccess = () => { const c = r.result; if (!c) return res(out); out[c.key] = (out[c.key] || 0) + 1; c.continue(); };
    r.onerror = () => rej(r.error);
  });
}

// --- AEB breakouts of the structure list and schedule lines (lib/breakouts.js), one record per project in settings ---
async function ftGetBreakouts(projectId) { return ftGetSetting('ftBreakouts:' + projectId, null); }
async function ftSaveBreakouts(rec) { rec.updatedAt = Date.now(); return ftSetSetting('ftBreakouts:' + rec.projectId, rec); }

async function ftSaveSchedulePhoto(ph) { return _ftPutRaw('schedulePhotos', ph); }
async function ftDeleteSchedulePhoto(id) { return ftDelete('schedulePhotos', id); }
async function ftDeleteSchedulesForProject(projectId) {
  await ftDeleteByIndex('scheduleItems', 'projectId', projectId);
  await ftDeleteByIndex('schedulePhotos', 'projectId', projectId);
  await ftDelete('scheduleProjects', projectId);
  await ftDelete('settings', 'ftStructField:' + projectId);   // the photos of the structure list notes went with schedulePhotos
}
// Photos go into an export only when asked (they make the file big): { id, itemId, projectId, at, type, data: base64 }
async function _ftPhotoToJson(ph) {
  const buf = new Uint8Array(await ph.blob.arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  const { blob, ...rest } = ph;
  return { ...rest, type: blob.type || 'image/jpeg', data: btoa(bin) };
}
// opts.putPicture (lib/fullbackup.js): the picture becomes a file of its own beside the JSON instead of text inside it
async function _ftPhotoOut(ph, opts) {
  if (!opts.putPicture) return _ftPhotoToJson(ph);
  const { blob, ...rest } = ph;
  return { ...rest, type: blob.type || 'image/jpeg', file: await opts.putPicture(blob, 'photos/' + ph.id) };
}
// j.load: set by lib/fullbackup.js, reads that file when its turn comes
async function _ftPhotoIn(j) {
  if (!j.load) return _ftPhotoFromJson(j);
  const { load, file, type, ...rest } = j;
  return { ...rest, blob: await load() };
}
function _ftPhotoFromJson(j) {
  const bin = atob(j.data || ''), buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  const { data, type, ...rest } = j;
  return { ...rest, blob: new Blob([buf], { type: type || 'image/jpeg' }) };
}

// --- Plan sheets on the map (lib/sheetlayers.js), as part of an export ---
// Setting 'ftSheetLayers:<projectId>' holds the sheets' places; 'ftSheetImg:<sheetId>' holds one picture each. A picture never
// changes once it is saved (a sheet read again gets a new id), so a sheet that is already on a device only needs its place compared.
const FT_SHEET_PX = 3000;   // long side of a sent picture, the size a phone makes itself
async function ftGetSheetLayers(projectId) { return ftGetSetting('ftSheetLayers:' + projectId, null); }
async function ftCountSheets(projectId) { const r = await ftGetSheetLayers(projectId); return r ? (r.sheets || []).length : 0; }
// 16-gray PNG (a line drawing is about a sixth of the JPEG); gray: one value 0-15 per pixel
async function _ftGrayPng(gray, w, h) {
  const row = 1 + ((w + 1) >> 1), raw = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * row + 1 + (x >> 1)] |= gray[y * w + x] << (x & 1 ? 0 : 4);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const crcOf = u8 => { let c = -1; for (let i = 0; i < u8.length; i++) { c ^= u8[i]; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; } return (c ^ -1) >>> 0; };
  const chunk = (name, data) => {
    const b = new Uint8Array(12 + data.length), v = new DataView(b.buffer);
    v.setUint32(0, data.length); for (let i = 0; i < 4; i++) b[4 + i] = name.charCodeAt(i);
    b.set(data, 8); v.setUint32(8 + data.length, crcOf(b.subarray(4, 8 + data.length)));
    return b;
  };
  const head = new Uint8Array(13), hv = new DataView(head.buffer);
  hv.setUint32(0, w); hv.setUint32(4, h); head[8] = 4;   // 4 bits, gray
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))], { type: 'image/png' });
}
// A sheet picture made small enough to send → { blob, w, h }. A colored sheet stays a JPEG; one that came from another device goes as it is.
async function ftSheetPicToSend(blob) {
  const bmp = await createImageBitmap(blob), k = Math.min(1, FT_SHEET_PX / Math.max(bmp.width, bmp.height));
  if (blob.type === 'image/png' && k === 1) { const r = { blob, w: bmp.width, h: bmp.height }; bmp.close(); return r; }
  const c = document.createElement('canvas'), w = c.width = Math.round(bmp.width * k), h = c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bmp, 0, 0, w, h); bmp.close();
  let out = null;
  if (typeof CompressionStream !== 'undefined') {
    const d = ctx.getImageData(0, 0, w, h).data, gray = new Uint8Array(w * h);
    let color = 0;
    for (let i = 0, p = 0; p < gray.length; i += 4, p++) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      if (Math.max(r, g, b) - Math.min(r, g, b) > 60) color++;
      gray[p] = Math.min(15, Math.round((r * 0.3 + g * 0.59 + b * 0.11) / 242 * 15));   // near-white (JPEG specks) becomes white
    }
    if (color < gray.length * 0.02) out = await _ftGrayPng(gray, w, h);
  }
  if (!out) out = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.7));
  c.width = c.height = 0;
  return { blob: out, w, h };
}
// { updatedAt, file, look, types, sheets: [{ ...place, pic: { type, data } }], gone? }, or null when the project has no sheets
async function _ftSheetsForExport(projectId, opts = {}) {
  const r = await ftGetSheetLayers(projectId);
  if (!r) return null;
  const out = { updatedAt: r.updatedAt, file: r.file || '', look: r.look || 'auto', types: r.types || {}, sheets: [] }, all = r.sheets || [];
  for (let i = 0; i < all.length; i++) {
    if (opts.onStatus) opts.onStatus(`Preparing plan sheet ${i + 1} of ${all.length}\u2026`);
    const blob = await ftGetSetting('ftSheetImg:' + all[i].id, null);
    if (!blob) continue;
    if (opts.putPicture) { out.sheets.push({ ...all[i], pic: { type: blob.type, file: await opts.putPicture(blob, 'plan-sheets/' + all[i].id) } }); continue; }
    const p = await ftSheetPicToSend(blob), { data, type } = await _ftPhotoToJson({ blob: p.blob });
    out.sheets.push({ ...all[i], imgW: p.w, imgH: p.h, pic: { type, data } });
  }
  // only the office's Send to crew passes on which sheets were taken off; a crew member's own clean-up stays on that phone
  if (opts.planSheetsGone && r.gone && Object.keys(r.gone).length) out.gone = r.gone;
  return out.sheets.length || out.gone ? out : null;
}
// Merge sheets into this device's. Newer place wins (sheet.at); what is shown and how see-through stays this device's own.
// ids: only these sheets, null = all. Counts go into n.
async function _ftImportSheets(projectId, inc, ids, n) {
  if (ids && !ids.length && (inc.sheets || []).length) return;   // all unticked
  const have = await ftGetSheetLayers(projectId), r = have || { projectId, updatedAt: 0, look: inc.look || 'auto', types: inc.types || {}, sheets: [] };
  r.sheets = r.sheets || [];
  const place = s => { const { on, pic, imgW, imgH, ...rest } = s; return _ftSameJson(rest); };
  const savePic = async s => ftSetSetting('ftSheetImg:' + s.id, (await _ftPhotoIn(s.pic)).blob), dropPic = id => ftDelete('settings', 'ftSheetImg:' + id);
  let changed = false;
  for (const s of inc.sheets || []) {
    if ((ids && !ids.includes(s.id)) || !s.pic) continue;
    const { pic, ...meta } = s;
    let i = r.sheets.findIndex(x => x.id === s.id);
    if (i >= 0) {
      const ex = r.sheets[i];
      if (place(ex) === place(s)) { n.same++; continue; }
      if ((s.at || 0) <= (ex.at || 0)) { n.kept++; continue; }
      r.sheets[i] = { ...meta, on: ex.on, imgW: ex.imgW, imgH: ex.imgH };   // same picture, new place
      n.updated++; changed = true; continue;
    }
    // the same page of the same plan file, read on this device or read again in the office: one of the two stays
    i = s.file ? r.sheets.findIndex(x => x.file === s.file && x.page === s.page && (x.part || 0) === (s.part || 0)) : -1;
    if (i >= 0 && (s.at || 0) <= (r.sheets[i].at || 0)) { n.kept++; continue; }
    await savePic(s);
    if (i >= 0) { const ex = r.sheets[i]; await dropPic(ex.id); r.sheets[i] = { ...meta, on: ex.on }; n.updated++; }
    else { r.sheets.push(meta); n.added++; }
    if (r.gone) delete r.gone[s.id];
    changed = true;
  }
  for (const [id, at] of Object.entries(inc.gone || {})) {
    const i = r.sheets.findIndex(x => x.id === id);
    if (i < 0 || (r.sheets[i].at || 0) > at) continue;
    r.sheets.splice(i, 1); await dropPic(id); n.updated++; changed = true;
  }
  if (!changed) return;
  r.file = r.file || inc.file; r.updatedAt = Math.max(r.updatedAt || 0, inc.updatedAt || 0);
  await ftSetSetting('ftSheetLayers:' + projectId, r);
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
const ftSaveAlignment = rec => _ftAlignTx('readwrite', os => os.put(rec));   // as given (imports keep their stamp)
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
  const have = s.p[projectId];
  if (have && Object.keys(have).length > 2) {
    // this device's coordinate settings stay, but its empty stakeout list doesn't keep the file's points out
    const points = x => (x.stakeList || []).length || (x.stakeLists || []).some(l => (l.points || []).length);
    if (points(have) || !points(ps)) return false;
    have.stakeList = ps.stakeList || []; have.stakeLists = ps.stakeLists || []; have.stakeListId = ps.stakeListId || '';
    await ftSetSetting('ftStationing', s);
    return true;
  }
  s.p[projectId] = Object.assign(s.p[projectId] || {}, ps);
  await ftSetSetting('ftStationing', s);
  return true;
}

// --- Backup / Transfer helpers ---

// Load all data associated with a project across every store
async function ftGetProjectManifest(projectId) {
  const [levelProject, controlProject, materials, allBidContracts,
         loops, controlPts, sessions, sList, sRanges, compTests, soilTests, alignments, scheduleProject, scheduleItems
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
    ftGetScheduleProject(projectId),
    ftGetScheduleItems(projectId),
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
    scheduleProject: scheduleProject || null,
    scheduleItems: scheduleItems,
  };
}

// Build an export package from a selection array.
// selProjects: [{ projectId, levelLoops: [id,...], controlPoints: [id,...],
//   stakeSessions: [id,...], materialIndices: [0,1,...], compactionTests: [id,...],
//   soilTests: [id,...], bidContracts: [id,...], scheduleItems: [id,...] }]
// Each array is the exact list of IDs (or material indices) to include.
// opts.schedulePhotos: also include the photos of the selected schedule items and of the structure list notes (off by default: big files)
// opts.planSheets: also include the plan sheets on the map, with their pictures (off by default: big files);
// opts.planSheetsGone: and which ones were removed; opts.onStatus(text): progress while the pictures are prepared
async function ftExportSelected(selProjects, opts = {}) {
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
      // coordinate settings and stakeout lists go with the alignments, or by themselves when the project has none
      stationingSettings: !m.alignments.length || pick(m.alignments, sel.alignments || []).length ? await ftGetStationingSettings(sel.projectId) : null,
    });
    const schedItems = pick(m.scheduleItems, sel.scheduleItems || []), pd = result.projects[result.projects.length - 1];
    // structure lists travel with the project (they are set up in the office) unless the selection leaves them out
    if (sel.structureLists !== false) { const sl = await ftGetStructureLists(sel.projectId); if (sl) pd.structureLists = sl; }
    if (sel.structureLists !== false) {                          // and what the crew marked on their notes
      const sf = await ftGetStructField(sel.projectId);
      if (sf && Object.keys(sf.notes).length) pd.structField = sf;
      if (opts.schedulePhotos) {
        const ph = []; for (const p of await ftGetStructPhotosForProject(sel.projectId)) if (p.blob) ph.push(await _ftPhotoOut(p, opts));
        if (ph.length) pd.structPhotos = ph;
      }
    }
    { const bk = await ftGetBreakouts(sel.projectId); if (bk) pd.breakouts = bk; }   // breakout ranges and picks go with them
    if (opts.planSheets) { const ps = await _ftSheetsForExport(sel.projectId, opts); if (ps) pd.planSheets = ps; }
    if (schedItems.length) {
      pd.scheduleProject = m.scheduleProject;
      pd.scheduleItems = schedItems;
      if (opts.schedulePhotos) {
        const ids = new Set(schedItems.map(i => i.id));
        pd.schedulePhotos = [];
        for (const ph of await ftGetSchedulePhotosForProject(sel.projectId)) if (ids.has(ph.itemId) && ph.blob) pd.schedulePhotos.push(await _ftPhotoOut(ph, opts));
      }
    }
  }
  return result;
}

// Same content? Compares records ignoring updatedAt and key order (an exported copy has been through JSON).
function _ftSameJson(v) {
  if (v instanceof Date) return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(x => x === undefined ? 'null' : _ftSameJson(x)).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => k !== 'updatedAt' && v[k] !== undefined && typeof v[k] !== 'function')
    .sort().map(k => JSON.stringify(k) + ':' + _ftSameJson(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
// Newer wins: 'added' (new here), 'same' (no change), 'updated' (incoming saved later), 'kept' (this copy is newer).
// A copy saved before stamping existed counts as oldest; if neither has a stamp, this device's copy is kept.
async function _ftMergeRecord(store, incoming, existing) {
  if (!existing) { await _ftPutRaw(store, incoming); return 'added'; }
  if (_ftSameJson(existing) === _ftSameJson(incoming)) return 'same';
  if ((incoming.updatedAt || 0) > (existing.updatedAt || 0)) { await _ftPutRaw(store, incoming); return 'updated'; }
  return 'kept';
}

// Import a package. selProjects mirrors the selection format; pass null to import everything.
// Merge rule: new records are added; a record that's already here is replaced only when the incoming copy
// was saved more recently (updatedAt). An alignment's show / hide on the map is not a change and is never copied.
// Returns [{ projectId, added, updated, same, kept, skipped }]  (skipped = same + kept)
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
    const n = { added: 0, updated: 0, same: 0, kept: 0 };
    const merge = async (store, rec, existing) => { n[await _ftMergeRecord(store, rec, existing)]++; };

    await merge('projects', pd.project, await ftGet('projects', projId));
    if (pd.levelProject) await merge('levelProjects', pd.levelProject, await ftGetLevelProject(projId));
    for (const loop of pick(pd.levelLoops, sel?.levelLoops)) await merge('levelLoops', loop, await ftGetLevelLoop(loop.id));
    if (pd.controlProject) await merge('controlProjects', pd.controlProject, await ftGetControlProject(projId));
    for (const cp of pick(pd.controlPoints, sel?.controlPoints)) await merge('controlPoints', cp, await ftGetControlPoint(cp.id));
    for (const sess of pick(pd.stakeSessions, sel?.stakeSessions)) await merge('stakeSessions', sess, await ftGetStakeSession(sess.id));
    for (const st of (pd.stakesList || [])) await merge('stakesList', st, await ftGet('stakesList', st.id));
    for (const r of (pd.stakeRanges || [])) await merge('stakeRanges', r, await ftGet('stakeRanges', r.id));

    if (pd.materials) {
      const incomingItems = pd.materials.materials || [];
      const selectedItems = (!sel || sel.materialIndices === null || sel.materialIndices === undefined)
        ? incomingItems
        : incomingItems.filter((_, i) => sel.materialIndices.includes(i));
      if (selectedItems.length > 0) {
        const existingMat = await ftGetMaterials(projId);
        if (!existingMat) {
          await _ftPutRaw('materials', { ...pd.materials, materials: selectedItems });
          n.added += selectedItems.length;
        } else {
          // Materials are one record per project; match items by category + name, newer record wins per item
          const sig = m => (m.category || '') + '|' + (m.hma_id || m.conc_id || m.gran_name || m.other_name || '');
          const incomingNewer = (pd.materials.updatedAt || 0) > (existingMat.updatedAt || 0);
          const merged = [...(existingMat.materials || [])];
          let changed = false;
          for (const m of selectedItems) {
            const i = merged.findIndex(e => sig(e) === sig(m));
            if (i < 0) { merged.push(m); n.added++; changed = true; }
            else if (_ftSameJson(merged[i]) === _ftSameJson(m)) n.same++;
            else if (incomingNewer) { merged[i] = m; n.updated++; changed = true; }
            else n.kept++;
          }
          if (changed) await _ftPutRaw('materials', { ...existingMat, materials: merged,
            updatedAt: Math.max(existingMat.updatedAt || 0, pd.materials.updatedAt || 0) || undefined });
        }
      }
    }

    for (const t of pick(pd.compactionTests, sel?.compactionTests)) await merge('compactionTests', t, await ftGetCompactionTest(t.id));
    for (const t of pick(pd.soilTests, sel?.soilTests)) await merge('soilTests', t, await ftGetSoilTest(t.id));
    for (const bid of pick(pd.bidContracts, sel?.bidContracts)) await merge('bidContracts', bid, await ftGetBidContract(bid.id));

    // Alignments: newer wins too, but the map's show / hide choice (visible) stays this device's own
    const alignsIn = pick(pd.alignments, sel?.alignments);
    for (const a of alignsIn) {
      const ex = await ftGetAlignment(a.id);
      const { poly, ...inc } = { ...a, projId };
      if (!ex) { await ftSaveAlignment(inc); n.added++; continue; }
      const view = r => { const { visible, poly, ...rest } = r; return _ftSameJson(rest); };
      if (view(ex) === view(inc)) n.same++;
      else if ((inc.updatedAt || 0) > (ex.updatedAt || 0)) {
        if (ex.visible !== undefined) inc.visible = ex.visible;
        await ftSaveAlignment(inc); n.updated++;
      } else n.kept++;
    }
    // Coordinate settings and stakeout lists: also for a project without alignments
    if (pd.stationingSettings && (alignsIn.length || !(pd.alignments || []).length)) await ftSaveStationingSettingsIfMissing(projId, pd.stationingSettings);

    // Schedules: items merge one by one (newer wins); the label map / imported sheets record too
    const schedIn = pick(pd.scheduleItems, sel?.scheduleItems);
    if (pd.structureLists && sel?.structureLists !== false) {
      const inc = { ...pd.structureLists, projectId: projId }, ex = await ftGetStructureLists(projId);
      if (!ex) { await ftSetSetting('ftStructLists:' + projId, inc); n.added++; }
      else if (_ftSameJson(ex) === _ftSameJson(inc)) n.same++;
      else if ((inc.updatedAt || 0) > (ex.updatedAt || 0)) { await ftSetSetting('ftStructLists:' + projId, inc); n.updated++; }
      else n.kept++;
    }
    // field status of the notes: merged note by note, so two phones can mark notes of the same project
    if (pd.structField && sel?.structureLists !== false) { const m = await ftMergeStructField(projId, pd.structField); for (const k in m) n[k] += m[k]; }
    if (pd.structPhotos && sel?.structureLists !== false) {
      for (const j of pd.structPhotos) if (!(await ftGet('schedulePhotos', j.id))) { await ftSaveSchedulePhoto(await _ftPhotoIn({ ...j, projectId: projId })); n.added++; }
    }
    if (pd.breakouts) {
      const inc = { ...pd.breakouts, projectId: projId }, ex = await ftGetBreakouts(projId);
      if (!ex) { await ftSetSetting('ftBreakouts:' + projId, inc); n.added++; }
      else if (_ftSameJson(ex) === _ftSameJson(inc)) n.same++;
      else if ((inc.updatedAt || 0) > (ex.updatedAt || 0)) { await ftSetSetting('ftBreakouts:' + projId, inc); n.updated++; }
      else n.kept++;
    }
    if (pd.planSheets) await _ftImportSheets(projId, pd.planSheets, sel?.planSheets || null, n);
    if (schedIn.length && pd.scheduleProject) await merge('scheduleProjects', { ...pd.scheduleProject, projectId: projId }, await ftGetScheduleProject(projId));
    for (const it of schedIn) await merge('scheduleItems', it, await ftGetScheduleItem(it.id));
    if (schedIn.length && pd.schedulePhotos) {
      const ids = new Set(schedIn.map(i => i.id));
      for (const j of pd.schedulePhotos) if (ids.has(j.itemId) && !(await ftGet('schedulePhotos', j.id))) { await ftSaveSchedulePhoto(await _ftPhotoIn({ ...j, projectId: projId })); n.added++; }
    }

    summary.push({ projectId: projId, ...n, skipped: n.same + n.kept });
  }
  return summary;
}

// "3 added, 2 updated, 10 already up to date, 1 kept (yours was newer)"
function ftImportSummaryText(summary) {
  const t = k => summary.reduce((s, x) => s + (x[k] || 0), 0);
  const parts = [t('added') + ' added'];
  if (t('updated')) parts.push(t('updated') + ' updated');
  parts.push(t('same') + ' already up to date');
  if (t('kept')) parts.push(t('kept') + ' kept (the copy here was newer)');
  return parts.join(', ');
}

// --- One-tap full backup + reminder ---
const FT_BACKUP_DAYS = 7;
// Everything in the app except pictures, as a Project Manager backup file (all projects, archived included).
// With pictures and Station Photos: FTFull (lib/fullbackup.js).
async function ftBackupEverything(opts = {}) {
  const projects = await ftGetAllProjects(), sel = [];
  for (const p of projects) {
    const m = await ftGetProjectManifest(p.id), ids = a => (a || []).map(r => r.id);
    sel.push({ projectId: p.id, levelLoops: ids(m.levelLoops), controlPoints: ids(m.controlPoints), stakeSessions: ids(m.stakeSessions),
      materialIndices: m.materials ? (m.materials.materials || []).map((_, i) => i) : [], compactionTests: ids(m.compactionTests), soilTests: ids(m.soilTests),
      bidContracts: ids(m.bidContracts), alignments: ids(m.alignments), scheduleItems: ids(m.scheduleItems) });
  }
  const pkg = await ftExportSelected(sel, opts);
  // stake lists / coordinate settings are kept for every project, even ones without alignments
  for (const pd of pkg.projects) if (!pd.stationingSettings && typeof ftGetStationingSettings === 'function') pd.stationingSettings = await ftGetStationingSettings(pd.project.id);
  pkg.other = await ftBackupOther(pkg);
  return pkg;
}
// What the projects in pkg don't cover: { stores: { <store>: [records] }, alignments, settings }. Records that belong to no project
// (or were left out of their project's part), calculator results and the app's settings.
const FT_NOT_BACKED_UP = /:|^(ftSyncCfg|ftSyncState|ftLastBackup|betaSeed.*)$/;   // ':' = kept for one project (goes with it); a crew sync key is this device's own
async function ftBackupOther(pkg) {
  const db = await ftOpenDB(), out = { stores: {}, alignments: [], settings: {} }, ids = new Set(pkg.projects.map(pd => pd.project.id));
  const inFile = { projects: 'project', levelProjects: 'levelProject', controlProjects: 'controlProject', scheduleProjects: 'scheduleProject' };   // others: same name as the store
  for (const store of db.objectStoreNames) {
    if (['settings', 'stakeContext', 'schedulePhotos'].includes(store)) continue;
    const key = db.transaction(store).objectStore(store).keyPath, done = new Set();
    for (const pd of pkg.projects) for (const r of [].concat(pd[inFile[store] || store] || [])) done.add(r[key]);
    const left = (await ftGetAll(store)).filter(r => !done.has(r[key]));
    if (left.length) out.stores[store] = left;
  }
  const al = new Set(pkg.projects.flatMap(pd => pd.alignments.map(a => a.id)));
  out.alignments = ((await _ftAlignTx('readonly', os => os.getAll())) || []).filter(a => !al.has(a.id));
  const keys = await new Promise((res, rej) => { const r = db.transaction('settings').objectStore('settings').getAllKeys(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  for (const k of keys) {
    if (FT_NOT_BACKED_UP.test(k)) continue;
    let v = await ftGetSetting(k);
    if (v instanceof Blob) continue;
    if (k === 'ftStationing' && v) v = { ...v, p: Object.fromEntries(Object.entries(v.p || {}).filter(([id]) => !ids.has(id))) };
    out.settings[k] = v;
  }
  return out;
}
function ftCountOther(other) { return other ? Object.values(other.stores || {}).reduce((n, a) => n + a.length, 0) + (other.alignments || []).length : 0; }
// Put them back. Records: newer wins, as in ftImportSelected. Settings: this device's own stay, only missing ones are filled in.
async function ftRestoreOther(other) {
  const n = { added: 0, updated: 0, same: 0, kept: 0 }, db = await ftOpenDB();
  for (const [store, recs] of Object.entries(other.stores || {})) {
    if (!db.objectStoreNames.contains(store)) continue;
    // the Area & Volume list is one running total: never mix two devices' lists
    if (store === 'areaTotals' && (await ftGetAll(store)).some(r => !recs.some(x => x.id === r.id))) { n.kept += recs.length; continue; }
    const key = db.transaction(store).objectStore(store).keyPath;
    for (const r of recs) n[await _ftMergeRecord(store, r, await ftGet(store, r[key]))]++;
  }
  for (const a of other.alignments || []) if (await ftGetAlignment(a.id)) n.same++; else { await ftSaveAlignment(a); n.added++; }
  const plain = v => v && typeof v === 'object' && !Array.isArray(v);
  const fill = (have, inc) => {
    if (have === undefined || have === null || have === '') return inc;
    if (plain(have) && plain(inc)) for (const k of Object.keys(inc)) have[k] = fill(have[k], inc[k]);
    return have;
  };
  for (const [k, v] of Object.entries(other.settings || {})) if (!FT_NOT_BACKED_UP.test(k)) await ftSetSetting(k, fill(await ftGetSetting(k), v));
  return { projectId: null, ...n, skipped: n.same + n.kept };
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

// --- Crew sync: once this device has joined a crew (sync.html, Beta), every page sends its changes ---
try {
  if (typeof document !== 'undefined' && localStorage.getItem(FT_SYNC_LS) && !window.FT_SYNC_PAGE) {
    const s = document.createElement('script'); s.src = new URL('lib/sync.js', document.currentScript.src).href; document.head.appendChild(s);
  }
} catch (e) {}
