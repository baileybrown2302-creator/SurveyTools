/* ══════════════════════════════════════════════════════════════
   Field Tools — crew sync (window.FTSync)
   Keeps the shared projects the same on every phone and computer of a crew, through the crew's own private mailbox
   (crew-mailbox/worker.js, a small server on the crew's Cloudflare account). Set up and joined in sync.html.
   Everything is locked on this device with the crew key first; the mailbox only stores scrambled names and locked bytes.
   db.js loads this file on every page once the device has joined a crew.

   How it works: every record of a shared project is one item, named "<projectId>|<kind>|<id>". For each item this device
   remembers a fingerprint of the copy it last had in common with the mailbox and the mailbox's change number.
     - here changed, mailbox not   -> send ours       - mailbox changed, here not -> take theirs
     - both changed                -> the one saved later wins, the other goes into the record's older versions
     - gone here but was in common -> sent as deleted; on the others it is deleted only if they haven't changed it since

   Who may change what (the mailbox enforces it, see crew-mailbox/worker.js; CLASS below):
     - office data (project, coordinates, AEB, plan imports): office devices only. A crew device can add points, not change the office's.
     - tests, level loops, slope staking, photos: the device that made them, or the office.
     - field marks on office records (FIELD below: control point status and ELEVATION with its observations, schedule status and
       notes) and everything else: anyone.
   A change that isn't allowed is put back at the next sync, and the changed copy goes into the older versions.
   Changes are SENT from any page, but only APPLIED on pages that set window.FT_SYNC_APPLY (home and Crew Sync), because
   the tools hold their records in memory and could save an old copy over a new one.

   Not synced: photos of Station Photos (not in backups either), what is shown on the map, the open stake list, the check-in shift.
   Storage (settings store, never in backups): 'ftSyncCfg' { url, key, token, dev, role, person, name } and 'ftSyncState'.
   Needs db.js.
   ══════════════════════════════════════════════════════════════ */
'use strict';
const FTSync = (() => {
  const EVERY = 120000, SEND_BYTES = 1500000, MAX_ITEM = 1890000;
  const STORES = { project: 'projects', levelProject: 'levelProjects', levelLoops: 'levelLoops', controlProject: 'controlProjects', controlPoints: 'controlPoints',
    stakeSessions: 'stakeSessions', stakesList: 'stakesList', stakeRanges: 'stakeRanges', materials: 'materials', compactionTests: 'compactionTests',
    soilTests: 'soilTests', bidContracts: 'bidContracts', scheduleProject: 'scheduleProjects', scheduleItems: 'scheduleItems' };
  const SETTINGS = { structureLists: 'ftStructLists:', breakouts: 'ftBreakouts:', structField: 'ftStructField:' };
  // Raise when this file learns a new kind of record: devices then read the mailbox again from the start
  const KINDS = 1;
  const CLASS = f => /^(share|project|controlProject|controlPoints|bidContracts|alignments|coords|scheduleProject|scheduleItems|structureLists|breakouts|planSheets|sheetPic)$/.test(f) ? 'o'
    : /^(levelLoops|stakeSessions|compactionTests|soilTests|photo)$/.test(f) ? 'm' : 'a';
  // Fields that stay this device's own
  const LOCAL = { project: ['archived'], alignments: ['visible', 'poly'], planSheets: ['on', 'imgW', 'imgH'] };
  // The crew's part of an office record is an item of its own, so the two can't overwrite each other
  const FIELD = {
    cpField: { of: 'controlPoints', keys: ['elevation', 'preferElevation', 'observations', 'status', 'statusDate', 'statusNote'],
      blank: { elevation: null, observations: [], status: 'uncategorized', statusDate: '', statusNote: '' },
      used: r => r.elevation != null || (r.observations || []).length || r.statusNote || (r.status && r.status !== 'uncategorized') },
    schedField: { of: 'scheduleItems', keys: ['status', 'history', 'note', 'photos'], blank: { status: 'not_started', history: [], note: '', photos: 0 },
      used: r => (r.history || []).length || r.note || r.photos },
  };
  const FIELD_OF = Object.fromEntries(Object.entries(FIELD).map(([f, x]) => [x.of, f]));
  const omit = (r, keys) => { const o = { ...r }; for (const k of keys) delete o[k]; return o; };
  const pick = (r, keys) => { const o = {}; for (const k of keys) if (r[k] !== undefined) o[k] = r[k]; return o; };
  const KIND_NAME = { project: 'Project info', levelLoops: 'Level loop', controlPoints: 'Control point', cpField: 'Control point elevation / status', bidContracts: 'Bid items (AEB)', alignments: 'Alignment',
    coords: 'Coordinate settings', compactionTests: 'Thinlift test', soilTests: 'Soil test', materials: 'Materials', stakeSessions: 'Slope staking', scheduleItems: 'Schedule item', schedField: 'Schedule status',
    structureLists: 'Structure lists', structField: 'Structure list marks', breakouts: 'Breakouts', stakeLists: 'Stakeout list', planSheets: 'Plan sheet', photo: 'Photo' };
  const labelOf = (f, r) => String((f === 'project' ? r.name : f === 'levelLoops' ? (r.projectDetails || {}).description || r.name : f === 'compactionTests' ? [r.materialType, r.liftLane].filter(Boolean).join(' ')
    : f === 'soilTests' ? r.testNo || r.station : f === 'scheduleItems' ? r.itemNo : f === 'planSheets' ? r.sheetNo || 'page ' + r.page : f === 'bidContracts' ? r.contractNo : f === 'stakeSessions' ? r.description : r.name) || '').slice(0, 60);

  // ── small helpers ──
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64u = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const sha = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  const join = parts => { let n = 0; parts.forEach(p => { n += p.length; }); const o = new Uint8Array(n); n = 0; parts.forEach(p => { o.set(p, n); n += p.length; }); return o; };
  const packet = (head, parts) => { const h = enc.encode(JSON.stringify(head)), l = new Uint8Array(4); new DataView(l.buffer).setUint32(0, h.length); return join([l, h, ...parts]); };
  const unpacket = u8 => { const n = new DataView(u8.buffer, u8.byteOffset).getUint32(0); return { head: JSON.parse(dec.decode(u8.subarray(4, 4 + n))), body: u8.subarray(4 + n) }; };
  const pipe = async (u8, t) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(t)).arrayBuffer());
  // Fingerprint of a record, without its save time (53-bit)
  function print(r) {
    const s = _ftSameJson(r); let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }

  // ── keys ──
  let keysFor = '', keys = null;
  async function getKeys(crewKey) {
    if (keysFor === crewKey) return keys;
    keys = { aes: await crypto.subtle.importKey('raw', await sha('ft-crew-lock|' + crewKey), 'AES-GCM', false, ['encrypt', 'decrypt']),
      mac: await crypto.subtle.importKey('raw', await sha('ft-crew-name|' + crewKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) };
    keysFor = crewKey; return keys;
  }
  const hide = async (K, name) => [...new Uint8Array(await crypto.subtle.sign('HMAC', K.mac, enc.encode(name)))].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
  // msg = { n: name, r: record } or { n, del, at } or { n, drop }; raw = picture bytes. The hidden name is tied in, so items can't be swapped.
  async function lock(K, k, msg, raw) {
    const body = await pipe(packet(msg, raw ? [raw] : []), new CompressionStream('gzip')), iv = crypto.getRandomValues(new Uint8Array(12));
    return join([iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(k) }, K.aes, body))]);
  }
  async function unlock(K, k, u8) {
    const body = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.subarray(0, 12), additionalData: enc.encode(k) }, K.aes, u8.subarray(12)));
    const { head, body: raw } = unpacket(await pipe(body, new DecompressionStream('gzip')));
    return { ...head, raw: raw.length ? raw : null };
  }

  // ── the mailbox ──
  async function call(cfg, method, path, body, headers = {}) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 90000);
    let res;
    try { res = await fetch(cfg.url + path, { method, body, cache: 'no-store', signal: c.signal, headers: { Authorization: 'Bearer ' + cfg.token, ...headers } }); }
    catch (e) { const x = new Error('No connection to the crew mailbox.'); x.offline = true; throw x; }
    finally { clearTimeout(t); }
    if (res.ok) return res;
    const why = { 401: 'The crew mailbox doesn\u2019t know this device. Join again with a new join code.', 403: 'The office cut this device off from the crew.',
      409: 'That mailbox is already set up. Join it with a join code, or with the office key.', 410: 'That join code has run out. Ask the office for a new one.', 405: 'Only an office device can do that.',
      413: 'A record is too big for the crew mailbox.', 507: 'The crew mailbox is full. Stop sharing a finished project to make room.' }[res.status];
    const e = new Error(why || (res.status === 429 || res.status >= 500 ? 'The crew mailbox is busy or over its daily limit. It will try again.' : 'The crew mailbox answered ' + res.status + '.'));
    e.status = res.status; throw e;
  }

  // ── settings of this device ──
  const getCfg = () => ftGetSetting('ftSyncCfg', null);
  const blankState = () => ({ cursor: 0, kinds: KINDS, last: 0, used: 0, error: '', share: {}, left: {}, items: {}, tooBig: [], side: [], back: [], people: {} });
  const getState = async () => Object.assign(blankState(), await ftGetSetting('ftSyncState', null));
  const putState = st => ftSetSetting('ftSyncState', st);
  const flag = on => { try { on ? localStorage.setItem(FT_SYNC_LS, '1') : localStorage.removeItem(FT_SYNC_LS); } catch (e) {} };

  // ── this device's records of a project: Map name -> { r } (or { pic: async () => bytes } for a picture) ──
  const COORDS = ps => pick(ps, ['zone', 'units', 'cf', 'baseN', 'baseE', 'custom']);
  const clean = (f, r) => r && (LOCAL[f] ? omit(r, LOCAL[f]) : FIELD_OF[f] ? omit(r, FIELD[FIELD_OF[f]].keys) : r);
  const fieldPart = (F, r) => ({ ...pick(r, F.keys), updatedAt: r.updatedAt });
  async function gather(pid, st) {
    const out = new Map(), add = (f, id, rec) => {
      if (!rec || (f === 'levelLoops' && id === 'legacy')) return;     // 'legacy' = Leveling's copy of the loop that is open
      out.set(pid + '|' + f + '|' + id, { r: clean(f, rec), l: labelOf(f, rec) });
      const ff = FIELD_OF[f], n = pid + '|' + ff + '|' + id;
      if (ff && (FIELD[ff].used(rec) || st.items[n])) out.set(n, { r: fieldPart(FIELD[ff], rec), l: labelOf(f, rec) });
    };
    const project = await ftGet('projects', pid);
    if (!project) return null;
    await _ftAlignTx('readonly', os => os.count());   // the alignments are in a second database: if it can't be read, stop here instead of taking them for deleted
    const m = await ftGetProjectManifest(pid);
    add('project', pid, project);
    for (const f of ['levelProject', 'controlProject', 'materials', 'scheduleProject']) add(f, pid, m[f]);
    for (const f of ['levelLoops', 'controlPoints', 'stakeSessions', 'stakesList', 'stakeRanges', 'compactionTests', 'soilTests', 'bidContracts', 'scheduleItems']) for (const r of m[f] || []) add(f, r.id, r);
    for (const a of m.alignments) add('alignments', a.id, a);
    for (const [f, k] of Object.entries(SETTINGS)) add(f, pid, await ftGetSetting(k + pid, null));
    // coordinate settings, and each stakeout list by itself
    const all = await ftGetSetting('ftStationing', null), ps = all && all.p && all.p[pid];
    if (ps) {
      if (ps.zone) add('coords', pid, COORDS(ps));
      for (const l of listsOf(ps)) if (l.points.length || l.name !== 'List 1') add('stakeLists', l.id, l);
    }
    const sl = await ftGetSheetLayers(pid);
    for (const s of (sl && sl.sheets) || []) {
      add('planSheets', s.id, s);
      out.set(pid + '|sheetPic|' + s.id, { pic: async () => { const b = await ftGetSetting('ftSheetImg:' + s.id, null); if (!b) return null; const p = (await ftSheetPicToSend(b)).blob; return { meta: { type: p.type }, raw: new Uint8Array(await p.arrayBuffer()) }; } });
    }
    for (const ph of await ftGetSchedulePhotosForProject(pid)) if (ph.blob) {
      const { blob, ...meta } = ph;
      out.set(pid + '|photo|' + ph.id, { pic: async () => ({ meta: { ...meta, type: blob.type }, raw: new Uint8Array(await blob.arrayBuffer()) }) });
    }
    return out;
  }
  // The open list's points are kept in ps.stakeList, the others in their own entry
  function listsOf(ps) {
    if (!Array.isArray(ps.stakeLists) || !ps.stakeLists.length) return [];
    return ps.stakeLists.map(l => ({ id: l.id, name: l.name, points: (l.id === ps.stakeListId ? ps.stakeList : l.points) || [] }));
  }

  // ── taking in one item ──
  const newer = (a, b) => (a.updatedAt || a.at || 0) > (b.updatedAt || b.at || 0);
  const FORCE = {};
  // take theirs? base = fingerprint both had in common (undefined = never, FORCE = always)
  const takeIt = (mine, theirs, base) => !mine || base === FORCE || print(mine) === base || !newer(mine, theirs);
  // rows of both, by id; ours first where both have one
  const union = (a, b, id) => { const m = new Map((a || []).map(x => [id(x), x])); for (const x of b || []) if (!m.has(id(x))) m.set(id(x), x); return [...m.values()]; };
  async function withStationing(pid, fn) {
    const s = (await ftGetSetting('ftStationing', null)) || { g: {}, p: {} };
    s.p = s.p || {}; const ps = s.p[pid] = s.p[pid] || {};
    const res = fn(ps); if (res) await ftSetSetting('ftStationing', s);
    return res;
  }
  async function withSheets(pid, fn) {
    const r = (await ftGetSheetLayers(pid)) || { projectId: pid, updatedAt: 0, look: 'auto', types: {}, sheets: [] };
    const res = await fn(r); if (res) { r.updatedAt = Date.now(); await ftSetSetting('ftSheetLayers:' + pid, r); }
    return res;
  }
  // → true when something changed here, null when it can't be used
  async function takeRecord(pid, f, id, r, base) {
    if (FIELD[f]) {
      const F = FIELD[f], rec = await ftGet(STORES[F.of], id); if (!rec) return null;
      const mine = fieldPart(F, rec); let take = r;
      if (print(mine) === print(r)) return false;
      if (base !== FORCE && print(mine) !== base) {      // both changed: every observation / status change of either, the rest from the later one
        const late = newer(mine, r) ? mine : r;
        take = { ...late };
        if (f === 'cpField') take.observations = union(r.observations, mine.observations, o => o.id);
        else { take.history = union(r.history, mine.history, h => h.at + h.status).sort((a, b) => String(a.at).localeCompare(String(b.at))); if (take.history.length) take.status = take.history[take.history.length - 1].status; }
        if (print(take) === print(mine)) return false;
      }
      await _ftPutRaw(STORES[F.of], { ...omit(rec, F.keys), ...pick(take, F.keys), updatedAt: Math.max(rec.updatedAt || 0, r.updatedAt || 0) || undefined });
      return true;
    }
    if (STORES[f]) {
      const rec = await ftGet(STORES[f], id), mine = clean(f, rec);
      if (mine && print(mine) === print(r)) return false;
      if (f === 'materials' && mine && base !== FORCE && base !== undefined && print(mine) !== base) {   // both changed: material by material
        const p = { ...r, updatedAt: Math.max(r.updatedAt || 0, 1) }; if (p.updatedAt === mine.updatedAt) p.updatedAt++;
        const n = (await ftImportSelected({ projects: [{ project: await ftGet('projects', pid), materials: p }] }, null))[0];
        return n.added + n.updated > 0;
      }
      if (!takeIt(mine, r, base)) return false;
      const F = FIELD[FIELD_OF[f]];
      await _ftPutRaw(STORES[f], F ? { ...r, ...(rec ? pick(rec, F.keys) : F.blank) } : LOCAL[f] && rec ? { ...r, ...pick(rec, LOCAL[f]) } : r);
      return true;
    }
    if (f === 'structField' && base !== FORCE && typeof ftMergeStructField === 'function') { const n = await ftMergeStructField(pid, r); return n.added + n.updated > 0; }
    if (SETTINGS[f]) {
      const mine = await ftGetSetting(SETTINGS[f] + pid, null);
      if (mine && print(mine) === print(r) || !takeIt(mine, r, base)) return false;
      await ftSetSetting(SETTINGS[f] + pid, r); return true;
    }
    if (f === 'alignments') {
      const mine = await ftGetAlignment(id), c = clean(f, mine);
      if (c && print(c) === print(r) || !takeIt(c, r, base)) return false;
      await ftSaveAlignment(mine && mine.visible !== undefined ? { ...r, visible: mine.visible } : r); return true;
    }
    if (f === 'coords') return withStationing(pid, ps => { if (print(COORDS(ps)) === print(r)) return false; Object.assign(ps, r); return true; });
    if (f === 'stakeLists') return withStationing(pid, ps => {
      if (!Array.isArray(ps.stakeLists)) ps.stakeLists = [];
      // the empty "List 1" every phone starts with makes room
      if (ps.stakeLists.length === 1 && ps.stakeLists[0].id !== id && ps.stakeLists[0].name === 'List 1' && !(ps.stakeList || []).length) { ps.stakeLists = []; ps.stakeListId = ''; }
      const mine = listsOf(ps).find(l => l.id === id);
      if (mine && print(mine) === print(r)) return false;
      let points = r.points;
      if (mine && base !== FORCE && print(mine) !== base) {   // both changed: every point of either, a point checked off on one stays checked off
        const have = new Map(mine.points.map(p => [p.id, p]));
        points = r.points.map(p => { const q = have.get(p.id); have.delete(p.id); return q && q.done && !p.done ? { ...p, done: q.done } : p; }).concat([...have.values()]);
      }
      let l = ps.stakeLists.find(x => x.id === id);
      if (!l) { ps.stakeLists.push(l = { id }); if (!ps.stakeListId) ps.stakeListId = id; }
      l.name = r.name;
      if (ps.stakeListId === id) { ps.stakeList = points; delete l.points; } else l.points = points;
      return true;
    });
    if (f === 'planSheets') return withSheets(pid, async rec => {
      const i = rec.sheets.findIndex(s => s.id === id), mine = i >= 0 ? rec.sheets[i] : null, c = clean(f, mine);
      if (c && print(c) === print(r) || !takeIt(c, r, base)) return false;
      const local = {}; if (mine) Object.assign(local, pick(mine, LOCAL.planSheets));
      else {
        const b = await ftGetSetting('ftSheetImg:' + id, null); if (!b) return null;   // no drawing: leave it out
        const bmp = await createImageBitmap(b); Object.assign(local, { on: true, imgW: bmp.width, imgH: bmp.height }); bmp.close();
        // this device's own reading of the same page makes way
        const twin = r.file ? rec.sheets.findIndex(s => s.file === r.file && s.page === r.page && (s.part || 0) === (r.part || 0)) : -1;
        if (twin >= 0) { local.on = rec.sheets[twin].on; await ftDelete('settings', 'ftSheetImg:' + rec.sheets[twin].id); rec.sheets.splice(twin, 1); }
      }
      const s = { ...r, ...local }; if (i >= 0) rec.sheets[i] = s; else rec.sheets.push(s);
      return true;
    });
    return false;
  }
  async function takePicture(pid, f, id, meta, raw) {
    const { type, ...rest } = meta, blob = new Blob([raw], { type: type || 'image/jpeg' });
    if (f === 'sheetPic') { if (await ftGetSetting('ftSheetImg:' + id, null)) return false; await ftSetSetting('ftSheetImg:' + id, blob); return true; }
    if (await ftGet('schedulePhotos', id)) return false;
    await ftSaveSchedulePhoto({ ...rest, blob }); return true;
  }
  async function removeRecord(pid, f, id) {
    if (FIELD[f]) return;
    if (STORES[f]) return ftDelete(STORES[f], id);
    if (SETTINGS[f]) return ftDelete('settings', SETTINGS[f] + pid);
    if (f === 'alignments') return _ftAlignTx('readwrite', os => os.delete(id));
    if (f === 'photo') return ftDelete('schedulePhotos', id);
    if (f === 'sheetPic') return ftDelete('settings', 'ftSheetImg:' + id);
    if (f === 'planSheets') return withSheets(pid, rec => { const n = rec.sheets.length; rec.sheets = rec.sheets.filter(s => s.id !== id); return rec.sheets.length < n; });
    if (f === 'stakeLists') return withStationing(pid, ps => {
      if (!Array.isArray(ps.stakeLists)) return false;
      ps.stakeLists = ps.stakeLists.filter(l => l.id !== id);
      if (ps.stakeListId === id) { const next = ps.stakeLists[0]; ps.stakeListId = next ? next.id : ''; ps.stakeList = (next && next.points) || []; if (next) delete next.points; ps.stakeActive = ''; }
      return true;
    });
  }

  // ── one round ──
  const nameParts = n => { const i = n.indexOf('|'), j = n.indexOf('|', i + 1); return [n.slice(0, i), n.slice(i + 1, j), n.slice(j + 1)]; };
  const isPic = f => f === 'sheetPic' || f === 'photo';

  // Read everything new, then take it in. Returns how many records changed here.
  async function pull(cfg, st, onStatus) {
    const K = await getKeys(cfg.key), got = [], skipped = new Set();
    if (st.kinds !== KINDS) { st.cursor = 0; st.kinds = KINDS; }
    let cursor = st.cursor, more = true, changed = 0, rewind = false;
    while (more) {
      const res = await call(cfg, 'GET', '/v1/items?after=' + cursor);
      const { head, body } = unpacket(new Uint8Array(await res.arrayBuffer()));
      st.used = head.used || 0;
      let o = 0;
      for (const it of head.items) {
        const bytes = body.subarray(o, o + it.n); o += it.n; cursor = it.s;
        const known = st.byKey && st.byKey[it.k];
        if (known && st.items[known] && st.items[known].s === it.s) continue;   // our own save coming back
        let msg;
        try { msg = await unlock(K, it.k, bytes); } catch (e) { continue; }     // not something this crew key wrote
        const [pid, f, id] = nameParts(msg.n);
        msg.s = it.s; msg.t = it.t; msg.dev = it.dev; msg.own = it.own; msg.c = it.c; msg.pid = pid; msg.f = f; msg.id = id;
        if (f === 'share') { 
          const was = st.share[pid], ours = st.items[msg.n];
          st.items[msg.n] = { ...tag(msg), h: print(msg.r) };
          if (was && (!ours || ours.h !== print(shareRec(was))) && was.at > msg.r.at) continue;   // switched here later, still to be sent
          st.share[pid] = msg.r;
          if (msg.r.on && !(was && was.on) && (st.cursor > 0 || skipped.has(pid))) rewind = true;
          continue;
        }
        if (msg.raw && isPic(f) && !msg.del && !msg.drop) {   // pictures go straight to storage, not into memory
          if (!wanted(st, pid)) { skipped.add(pid); continue; }
          const old = st.items[msg.n];
          if (old && old.gone) { old.s = it.s; continue; }
          if (await takePicture(pid, f, id, msg.r, msg.raw)) changed++;
          st.items[msg.n] = { ...tag(msg), h: 'pic' }; continue;
        }
        got.push(msg);
      }
      more = head.more;
      if (onStatus && more) onStatus('Getting the crew\u2019s changes\u2026');
    }
    // a project shared just now may have records further back than we started
    if (rewind) { st.cursor = 0; return pull(cfg, st, onStatus); }
    // projects first: the rest of their records need them
    const order = f => f === 'project' ? 0 : FIELD[f] ? 2 : 1;
    got.sort((a, b) => order(a.f) - order(b.f));
    for (const m of got) {
      const { n, s, pid, f, id } = m, old = st.items[n], base = old ? old.h : undefined;
      if (m.drop) { if (old) st.items[n] = { ...tag(m), h: null }; continue; }
      if (!wanted(st, pid)) continue;
      if (old && old.gone) { old.s = s; continue; }            // a sheet this phone took off stays off
      if (m.del) {
        const mine = await current(pid, f, id), stale = mine && !isPic(f) && print(mine) !== base, ok = mayChange(cfg, m);
        if (stale && !ok) st.side.push({ n, r: mine, l: m.l });
        if (mine && (!stale || !ok)) { await removeRecord(pid, f, id); changed++; }
        st.items[n] = { ...tag(m), h: stale && ok ? null : undefined, del: true };   // changed here since: it goes back up
        continue;
      }
      // both changed: the copy that gives way is kept as an older version
      const mine = old && old.h ? await current(pid, f, id) : null, both = mine && print(mine) !== base && print(mine) !== print(m.r), ok = mayChange(cfg, m);
      const took = await takeRecord(pid, f, id, m.r, !ok ? FORCE : base === null ? undefined : base);
      if (took === null) continue;
      if (took) changed++;
      if (both && took && print(await current(pid, f, id)) === print(m.r)) { st.side.push({ n, r: mine, l: m.l }); if (!ok) noteBack(st, m); }
      st.items[n] = { ...tag(m), h: print(m.r) };
    }
    st.cursor = cursor;
    return changed;
  }
  const tag = m => ({ s: m.s, t: m.t, dev: m.dev, own: m.own, c: m.c, l: m.l });
  // may this device change an item? (the mailbox checks it again)
  const mayChange = (cfg, it) => cfg.role === 'office' || !it || !it.c || it.c === 'a' || it.own === cfg.dev;
  const noteBack = (st, x) => { st.back = [{ n: x.n, l: x.l || '', at: Date.now() }, ...st.back.filter(b => b.n !== x.n)].slice(0, 30); };
  const shareRec = sh => ({ on: sh.on, at: sh.at });
  const wanted = (st, pid) => !!(st.share[pid] && st.share[pid].on) && !st.left[pid];
  // this device's copy of one record, in the form that is sent
  async function current(pid, f, id) {
    if (FIELD[f]) { const r = await ftGet(STORES[FIELD[f].of], id); return r ? fieldPart(FIELD[f], r) : null; }
    if (STORES[f]) return clean(f, await ftGet(STORES[f], id));
    if (SETTINGS[f]) return ftGetSetting(SETTINGS[f] + pid, null);
    if (f === 'alignments') return clean(f, await ftGetAlignment(id)) || null;
    if (f === 'photo') return ftGet('schedulePhotos', id);
    if (f === 'sheetPic') return ftGetSetting('ftSheetImg:' + id, null);
    if (f === 'planSheets') { const r = await ftGetSheetLayers(pid), s = r && r.sheets.find(x => x.id === id); return s ? clean(f, s) : null; }
    const s = await ftGetSetting('ftStationing', null), ps = s && s.p && s.p[pid];
    if (f === 'coords') return ps && ps.zone ? COORDS(ps) : null;
    if (f === 'stakeLists') return (ps && listsOf(ps).find(l => l.id === id)) || null;
    return null;
  }

  // Send what changed here. Returns { sent, refused, undo } (refused: someone else saved it first, read again; undo: names of
  // records changed or deleted here that aren't this device's to change)
  async function push(cfg, st, onStatus) {
    const K = await getKeys(cfg.key), res = { sent: 0, refused: 0, undo: [] };
    let batch = [], size = 0;
    const flush = async () => {
      if (!batch.length) return;
      const b = batch; batch = []; size = 0;
      const r = await (await call(cfg, 'POST', '/v1/items', packet({ items: b.map(x => ({ k: x.k, base: x.base, n: x.bytes.length, c: x.c, pic: x.pic, side: x.side, purge: x.purge })) }, b.map(x => x.bytes)), { 'Content-Type': 'application/octet-stream' })).json();
      b.forEach((x, i) => {
        if (x.side) { st.side = st.side.filter(y => y !== x.side0); return; }
        if (r.s[i] > 0) { const old = st.items[x.n]; st.items[x.n] = { ...x.item, s: r.s[i], t: r.t, dev: cfg.dev, c: (old && old.c) || x.c, own: cfg.role === 'office' && x.c === 'o' ? 'office' : (old && old.own) || cfg.dev }; res.sent++; }
        else if (r.s[i] < 0) res.undo.push(x.n); else res.refused++;
      });
      if (r.before === st.cursor) st.cursor = r.seq;   // nobody else saved in between: no need to read our own back
      await saveState(st);
    };
    const send = async (n, msg, raw, item, more = {}) => {
      const k = await hide(K, n), bytes = await lock(K, k, { n, ...msg }, raw), f = nameParts(n)[1];
      if (st.byKey) st.byKey[k] = n;
      if (bytes.length > MAX_ITEM) { if (more.side) st.side = st.side.filter(y => y !== more.side0); else if (!st.tooBig.includes(n)) st.tooBig.push(n); return; }
      if (size + bytes.length > SEND_BYTES || batch.length >= 100) await flush();
      batch.push({ n, k, bytes, item, c: CLASS(f), pic: isPic(f) ? 1 : 0, base: (st.items[n] && st.items[n].s) || 0, ...more }); size += bytes.length;
      if (onStatus && (res.sent + batch.length) % 20 === 0) onStatus(`Sending\u2026 ${res.sent + batch.length} records`);
    };
    for (const x of st.side.slice()) await send(x.n, { r: x.r, l: x.l }, null, null, { side: 1, side0: x });
    for (const [pid, sh] of Object.entries(st.share)) {
      const n = pid + '|share|' + pid, old = st.items[n], rec = shareRec(sh);
      if (cfg.role === 'office' && (!old || old.h !== print(rec))) await send(n, { r: rec }, null, { h: print(rec) });
      if (!sh.on && sh.mine) {   // sharing was stopped on this device: take its records out of the mailbox, older versions too
        for (const [m, it] of Object.entries(st.items)) if (m.startsWith(pid + '|') && m !== n && it.h !== null) await send(m, { drop: true }, null, { h: null }, { purge: 1 });
        continue;
      }
      if (!wanted(st, pid)) continue;
      const here = await gather(pid, st);
      if (!here) { if (st.items[pid + '|project|' + pid]) st.left[pid] = true; continue; }   // deleted on this device: only here
      // pictures first, so a sheet never arrives before its drawing
      for (const [m, x] of [...here].sort((a, b) => !!b[1].pic - !!a[1].pic)) {
        const it = st.items[m];
        if (st.tooBig.includes(m)) continue;
        if (x.pic) {
          if (it && (it.h === 'pic' || it.gone)) continue;
          if (it && it.del) { if (window.FT_SYNC_APPLY) await removeRecord(...nameParts(m)); continue; }   // deleted for everyone: a restored file doesn't bring it back
          const p = await x.pic(); if (p) await send(m, { r: p.meta }, p.raw, { h: 'pic' });
        } else {
          const h = print(x.r); if (it && it.h === h) continue;
          if (!mayChange(cfg, it)) res.undo.push(m); else await send(m, { r: x.r, l: x.l }, null, { h, l: x.l });
        }
      }
      for (const [m, it] of Object.entries(st.items)) {
        if (!m.startsWith(pid + '|') || m === n || here.has(m) || it.del || it.gone || it.h === null) continue;
        const f = nameParts(m)[1];
        if (f === 'coords' || await current(...nameParts(m))) continue;   // still here, only no longer listed under the project
        if (!mayChange(cfg, it)) {
          if (f === 'planSheets' || f === 'sheetPic') it.gone = true; else res.undo.push(m);   // a sheet taken off this phone stays off here only
          continue;
        }
        await send(m, { del: true, l: it.l }, null, { del: true, l: it.l });
      }
    }
    await flush();
    return res;
  }
  // Put back what wasn't this device's to change; the changed copy goes into the older versions
  async function undo(cfg, st, names) {
    for (const n of new Set(names)) {
      const [pid, f, id] = nameParts(n), mine = isPic(f) ? null : await current(pid, f, id), v = await version(cfg, n, 0);
      if (!v) continue;
      if (mine && !v.del) st.side.push({ n, r: mine, l: v.l });
      if (v.del) await removeRecord(pid, f, id); else if (v.raw) await takePicture(pid, f, id, v.r, v.raw); else await takeRecord(pid, f, id, v.r, FORCE);
      st.items[n] = { ...tag(v), h: v.del ? undefined : v.raw ? 'pic' : print(v.r), ...(v.del ? { del: true } : {}) };
      noteBack(st, { n, l: v.l });
    }
  }
  // One version of a record: s = its change number, 0 = the current one
  async function version(cfg, n, s) {
    const K = await getKeys(cfg.key), k = await hide(K, n);
    let res; try { res = await call(cfg, 'GET', '/v1/version?k=' + k + '&s=' + s); } catch (e) { if (e.status === 404) return null; throw e; }
    const { head, body } = unpacket(new Uint8Array(await res.arrayBuffer()));
    return { ...head.items[0], ...await unlock(K, k, body) };
  }
  const saveState = st => { const { byKey, ...keep } = st; return putState(keep); };

  let running = null, next = null;
  // Sync now. Pages other than home and Crew Sync only send. Returns the state, or null when not joined / another page is at it.
  // Called while a sync is under way, it answers with the sync after that one: the current one may have missed the latest changes.
  function run(opts = {}) {
    if (running) return next || (next = running.then(() => { next = null; return run(opts); }));
    running = (async () => {
      const work = async () => {
        const cfg = await getCfg(); if (!cfg) return null;
        const st = await getState(), apply = !!window.FT_SYNC_APPLY; let changed = 0;
        say({ busy: true });
        try {
          const K = await getKeys(cfg.key); st.byKey = {};
          for (const n of Object.keys(st.items)) st.byKey[await hide(K, n)] = n;
          if (apply) { changed += await pull(cfg, st, opts.onStatus); await saveState(st); }
          for (let i = 0; i < 3; i++) {
            const r = await push(cfg, st, opts.onStatus);
            if (!apply || !(r.refused || r.undo.length)) break;
            if (r.undo.length) { await undo(cfg, st, r.undo); changed += r.undo.length; }
            changed += await pull(cfg, st, opts.onStatus); await saveState(st);
          }
          if (apply && Object.values(st.items).some(it => it.dev && !st.people[it.dev])) await people(cfg, st);
          st.last = Date.now(); st.error = ''; st.offline = false;
        } catch (e) { console.warn('[sync]', e); st.error = e.message || String(e); st.offline = !!e.offline; }
        await saveState(st);
        say({ busy: false, state: st, changed });
        return st;
      };
      // one page at a time (tabs, frames)
      if (navigator.locks) return navigator.locks.request('ft-crew-sync' + FT_SYNC_LS, { ifAvailable: true }, l => l ? work() : null);
      return work();
    })().finally(() => { running = null; });
    return running;
  }
  const say = detail => window.dispatchEvent(new CustomEvent('ftsync', { detail }));

  // ── joining ──
  const cleanUrl = u => {
    u = String(u || '').trim(); if (u && !/^https?:/i.test(u)) u = 'https://' + u;
    let x; try { x = new URL(u); } catch (e) { throw new Error('That is not a web address.'); }
    if (x.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(x.hostname)) throw new Error('The mailbox address must start with https://');
    return x.origin;
  };
  // Join code: the mailbox, the key that opens its records, and an invite (crew: a day; the office key: doesn't run out)
  function readJoinCode(text) {
    const m = String(text || '').match(/FTCREW1\.([A-Za-z0-9_-]+)/);
    if (!m) throw new Error('That isn\u2019t a Field Tools join code.');
    let j; try { j = JSON.parse(dec.decode(unb64u(m[1]))); } catch (e) { throw new Error('The join code is cut off. Copy all of it.'); }
    if (!j.k || unb64u(j.k).length !== 32 || !j.i) throw new Error('The join code is damaged.');
    return { url: cleanUrl(j.u), key: j.k, name: j.n || 'Crew', invite: j.i };
  }
  const newKey = () => b64u(crypto.getRandomValues(new Uint8Array(32)));
  const sealText = async (key, t) => { const K = await getKeys(key); return b64u(await lock(K, 'label', { t })); };
  const openText = async (key, x) => { try { return (await unlock(await getKeys(key), 'label', unb64u(x))).t; } catch (e) { return ''; } };
  async function enter(cfg, path, headers) {
    if (!cfg.person) throw new Error('Type your name first.');
    const r = await (await call(cfg, 'POST', path, JSON.stringify({ label: await sealText(cfg.key, cfg.person) }), headers)).json();
    const { invite, ...keep } = { ...cfg, dev: r.dev, role: r.role };
    await ftSetSetting('ftSyncCfg', keep); await putState(blankState()); flag(true);
    return keep;
  }
  const create = (url, name, person) => enter({ url: cleanUrl(url), key: newKey(), token: newKey(), name: String(name || '').trim() || 'Crew', person: String(person || '').trim() }, '/v1/claim');
  async function joinCrew(text, person) {
    const j = readJoinCode(text);
    return enter({ ...j, token: newKey(), person: String(person || '').trim() }, '/v1/join', { 'X-Invite': j.invite });
  }
  async function leave() { await ftDelete('settings', 'ftSyncCfg'); await ftDelete('settings', 'ftSyncState'); flag(false); say({ busy: false, state: null }); }
  // role 'crew' | 'office'; hours 0 = the office key (a new one ends the one before)
  async function invite(role, hours) {
    const cfg = await getCfg(), r = await (await call(cfg, 'POST', '/v1/invites', JSON.stringify({ role, hours }))).json();
    return { code: 'FTCREW1.' + b64u(enc.encode(JSON.stringify({ u: cfg.url, k: cfg.key, n: cfg.name, i: r.invite }))), exp: r.exp };
  }
  async function people(cfg, st) {
    const list = (await (await call(cfg, 'GET', '/v1/devices')).json()).devices;
    for (const d of list) d.name = await openText(cfg.key, d.label) || 'Unknown';
    st.people = Object.fromEntries(list.map(d => [d.id, d.name]));
    return list;
  }
  async function devices() { const cfg = await getCfg(), st = await getState(), list = await people(cfg, st); await putState(st); return list; }
  async function cutOff(id) { await call(await getCfg(), 'POST', '/v1/devices/off', JSON.stringify({ id })); }

  // ── older versions ──
  // Latest changes of the shared projects, from what this device knows: [{ n, pid, kind, label, who, at, del }]
  async function recent(limit = 60) {
    const st = await getState();
    return Object.entries(st.items).filter(([, it]) => it.t).map(([n, it]) => { const [pid, f] = nameParts(n); return { n, pid, f, kind: KIND_NAME[f], label: it.l || '', who: st.people[it.dev] || '', at: it.t, del: !!it.del }; })
      .filter(x => x.kind && wanted(st, x.pid)).sort((a, b) => b.at - a.at).slice(0, limit);
  }
  async function versions(n) {
    const cfg = await getCfg(), st = await getState(), K = await getKeys(cfg.key), k = await hide(K, n), f = nameParts(n)[1];
    const { head, body } = unpacket(new Uint8Array(await (await call(cfg, 'GET', '/v1/versions?k=' + k)).arrayBuffer())), out = [];
    let o = 0;
    for (const it of head.items) {
      const b = body.subarray(o, o + it.n); o += it.n;
      let m; try { m = await unlock(K, k, b); } catch (e) { continue; }
      if (!m.drop) out.push({ ...it, who: st.people[it.dev] || '', del: !!m.del, r: m.r, raw: m.raw, text: m.del ? 'Deleted' : summary(f, m.r) });
    }
    return { list: out, may: mayChange(cfg, st.items[n]) };
  }
  // A line that tells one version from another
  function summary(f, r) {
    if (!r) return '';
    const bits = f === 'cpField' ? [r.elevation != null && 'El ' + r.elevation, ((r.observations || []).find(o => o.id === r.preferElevation) || {}).label, r.status !== 'uncategorized' && r.status, r.statusNote]
      : f === 'controlPoints' ? ['N ' + r.northing, 'E ' + r.easting] : f === 'schedField' ? [String(r.status || '').replace(/_/g, ' '), r.note]
      : f === 'stakeLists' ? [r.points.length + ' points', r.points.filter(p => p.done).length + ' done'] : f === 'materials' ? [(r.materials || []).length + ' materials']
      : f === 'levelLoops' ? [(r.levelRows || []).length + ' rows', r.misclosureText && 'misclosure ' + r.misclosureText] : [labelOf(f, r)];
    return bits.filter(Boolean).join(' \u00b7 ').slice(0, 140);
  }
  // Take a version as this device's own new change; the next sync sends it
  async function bringBack(n, v) {
    const [pid, f, id] = nameParts(n), st = await getState();
    if (v.raw) { await takePicture(pid, f, id, v.r, v.raw); if (st.items[n]) { delete st.items[n].del; delete st.items[n].h; await putState(st); } return; }
    if (f === 'cpField') { const now = await current(pid, f, id); if (now) v = { ...v, r: { ...v.r, observations: union(v.r.observations, now.observations, o => o.id) } }; }   // measured elevations are never dropped
    await takeRecord(pid, f, id, { ...v.r, ...(v.r.at ? { at: Date.now() } : {}), updatedAt: Date.now() }, FORCE);
  }
  // Office: what a project looked like at time t. Returns the records that differ: [{ n, kind, label, v }]
  async function asOf(pid, t, onStatus) {
    const cfg = await getCfg(), st = await getState(), K = await getKeys(cfg.key), names = {}, out = [];
    for (const n of Object.keys(st.items)) names[await hide(K, n)] = n;
    for (let from = '', more = true; more;) {
      const { head, body } = unpacket(new Uint8Array(await (await call(cfg, 'GET', '/v1/asof?t=' + t + '&from=' + from)).arrayBuffer()));
      let o = 0; more = head.more;
      for (const it of head.items) {
        const b = body.subarray(o, o + it.n); o += it.n; from = it.k;
        const known = names[it.k];
        if (it.pic) { if (known && known.startsWith(pid + '|') && st.items[known].del) { const v = await version(cfg, known, it.s); if (v && v.raw) out.push({ n: known, kind: 'Photo', label: '', v }); } continue; }
        let m; try { m = await unlock(K, it.k, b); } catch (e) { continue; }
        const [p, f, id] = nameParts(m.n);
        if (p !== pid || f === 'share' || m.del || m.drop) continue;
        const now = await current(p, f, id);
        if (!now || print(now) !== print(m.r)) out.push({ n: m.n, kind: KIND_NAME[f] || f, label: m.l || '', v: m });
      }
      if (onStatus) onStatus(`Reading\u2026 ${out.length} different so far`);
    }
    return out.sort((a, b) => !!FIELD[nameParts(a.n)[1]] - !!FIELD[nameParts(b.n)[1]] || a.kind.localeCompare(b.kind));
  }

  // Office: share a project with the crew, or stop
  async function share(pid, on) {
    const st = await getState();
    st.share[pid] = { on, at: Date.now(), mine: true };
    delete st.left[pid];
    await putState(st);
  }
  // Put a shared project back that was deleted on this device
  async function getBack(pid) {
    const st = await getState(); delete st.left[pid];
    for (const n of Object.keys(st.items)) if (n.startsWith(pid + '|') && !n.includes('|share|')) delete st.items[n];
    st.cursor = 0; await putState(st);
  }

  // ── by itself: on opening, when signal comes back, when the app is shown or put away, and every 2 minutes ──
  if (localStorage.getItem(FT_SYNC_LS)) setTimeout(run, 1200);
  const auto = () => { if (localStorage.getItem(FT_SYNC_LS) && navigator.onLine !== false) run(); };
  window.addEventListener('online', auto);
  document.addEventListener('visibilitychange', auto);
  setInterval(() => { if (!document.hidden) auto(); }, EVERY);

  return { run, getCfg, getState, create, join: joinCrew, invite, devices, cutOff, leave, share, getBack, recent, versions, bringBack, asOf, readJoinCode, print, KIND_NAME };
})();
