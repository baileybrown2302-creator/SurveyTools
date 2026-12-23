/* Field Tools - the search box on the home page: one search over every active project (window.FTSearch).
   It looks in: the tools themselves, projects, control points, stakeout points, bid items (AEB), structure lists and 3-sheets,
   rebar lists, schedule items, compaction tests, level loops, station photos and materials, with the notes the crew typed on them.
   FTSearch.mount(boxEl, hideEl, tools)   draws the box in boxEl; hideEl gets the class ft-searching while there is a search
                                          opts: { open(url) } opens a result itself and leaves the page's address alone (Office shell)
                                          returns { refresh() }: read the data again
   FTSearch.load()                        reads everything into a list of entries { k, t, s, m, p, u }:
                                          kind, title, second line, more text (shown only when the search matches it), project id, link
   FTSearch.find(entries, text)           -> [{ k, hits }], best kind first
   The picker under the box limits it to one project (setting ftSearchProject); it is shown when there are two or more.
   The list is read when the box is first used and again after the page was in the background. Links carry the item after a #
   (controlpoints.html#project=..&point=..), so the offline copy of a page is not stored once for every item opened. */
(function () {
  'use strict';
  const BASE = document.currentScript.src.replace(/[^\/]*$/, '');   // lib/, also from the Office shell
  const KINDS = {   // name, icon, in the order used when kinds match equally well
    tool: ['Tools', 'home'], project: ['Projects', 'folder'], cp: ['Control points', 'target'], stake: ['Stakeout points', 'compass'],
    bid: ['Bid items', 'clipboard'], struct: ['Structure lists & 3-sheets', 'road'], rebar: ['Rebar', 'layers'], sched: ['Schedules', 'bolt'], test: ['Compaction tests', 'microscope'],
    loop: ['Level loops', 'level'], photo: ['Station photos', 'camera'], mat: ['Materials', 'layers'] };
  const ORDER = Object.keys(KINDS), FEW = 4, MOST = 100;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const enc = encodeURIComponent, up = s => String(s ?? '').toUpperCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
  const join = a => a.filter(x => x || x === 0).join(' \u00b7 ');
  const num = v => (+v || 0).toLocaleString('en-US', { maximumFractionDigits: 3 });
  const wordsOf = q => [...new Set(up(q).split(/\s+/).filter(Boolean))];

  // ── text of the records ──
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function day(v) {   // '2026-12-05' or a time stamp -> Dec 5, 2026
    let m = typeof v === 'string' && v.match(/^(\d{4})-(\d\d)-(\d\d)$/);
    if (!m) { const d = v ? new Date(v) : null; if (!d || isNaN(d)) return ''; m = [0, d.getFullYear(), d.getMonth() + 1, d.getDate()]; }
    return `${MON[m[2] - 1]} ${+m[3]}, ${m[1]}`;
  }
  const slash = v => { const m = day(v).match(/^(\w+) (\d+), (\d+)$/); return m ? `${MON.indexOf(m[1]) + 1}/${m[2]}/${m[3]}` : ''; };   // so 12/5/2026 is found too
  function sta(v, units) {
    if (v == null || v === '') return '';
    if (typeof v === 'string' && !isFinite(+v)) return v;
    const per = units === 'm' ? 1000 : 100, a = Math.round(Math.abs(+v) * 100) / 100, st = Math.floor(a / per + 1e-9), r = +(a - st * per).toFixed(2), [i, d] = String(r).split('.');
    return (+v < 0 ? '-' : '') + st + '+' + i.padStart(units === 'm' ? 3 : 2, '0') + (d ? '.' + d : '');
  }
  const staT = (v, u) => { const s = sta(v, u); return s ? 'Sta. ' + s : ''; };
  const offT = o => o == null || o === '' || !isFinite(+o) ? '' : +o === 0 ? 'on line' : `${num(Math.abs(o))} ${+o < 0 ? 'LT' : 'RT'}`;
  const bidFmt = b => /^\d{7}$/.test(b) ? b.slice(0, 3) + ' ' + b.slice(3) : b;
  function texts(v, out = []) {   // every short text in a record (materials have many kinds of fields), without pictures and ids
    if (Array.isArray(v)) v.forEach(x => texts(x, out));
    else if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) if (!/^(id|created|modified|updatedAt|photos|category)$/.test(k)) texts(x, out); }
    else if ((typeof v === 'string' && v.trim() && v.length < 2000 && !v.startsWith('data:')) || typeof v === 'number') out.push(String(v));
    return out;
  }
  // Text to look in: what is shown, the extra text, and other ways to write it
  const add = (out, k, p, t, s, u, m = [], also = '') => { m = m.map(x => String(x || x === 0 ? x : '').trim()).filter(Boolean); out.push({ k, p: p || '', t: String(t || ''), s: String(s || ''), u, m, h: up([t, s, ...m, also].join('\n')) }); };

  const script = src => new Promise(res => { const s = document.createElement('script'); s.src = src; s.onload = s.onerror = res; document.head.appendChild(s); });
  function allPhotos() {   // one at a time: every record holds a thumbnail, which isn't needed here
    return _ftAlignDB().then(db => new Promise((res, rej) => {
      const out = [], r = db.transaction('photos', 'readonly').objectStore('photos').openCursor();
      r.onsuccess = () => { const c = r.result; if (!c) return res(out); const { thumb, snap, ...p } = c.value; out.push(p); c.continue(); };
      r.onerror = () => rej(r.error);
    }).finally(() => db.close()));
  }

  // ── readers, one for each kind of record: (ctx, out) ──
  const CP_STATUS = { undisturbed: 'Undisturbed', disturbed: 'Disturbed', missing: 'Missing', could_not_locate: 'Could not locate' };
  const READ = {
    async project({ live }, out) {
      for (const p of live) add(out, 'project', p.id, ftProjectTitle(p), join([p.contractNumber && 'Contract ' + p.contractNumber, p.route, p.county]), 'project_manager.html#project=' + enc(p.id),
        [p.name, p.location, p.contractor, p.designer, p.projectId, p.projectNumber, p.description]);
    },
    async cp({ gone }, out) {
      for (const p of await ftGetAll('controlPoints')) if (!gone.has(p.projectId))
        add(out, 'cp', p.projectId, p.name || '(no name)', join([staT(p.newStation), p.elevation != null && p.elevation !== '' ? 'Elev. ' + p.elevation : '', CP_STATUS[p.status]]),
          `controlpoints.html#project=${enc(p.projectId)}&point=${enc(p.id)}`, [p.note, p.statusNote, p.oldStation && 'Old station ' + p.oldStation]);
    },
    async stake({ ids }, out) {
      const set = (await ftGetSetting('ftStationing', null)) || {};
      for (const [pid, ps] of Object.entries(set.p || {})) {
        if (!ids.has(pid)) continue;
        const cur = ps.stakeListId, ls = (ps.stakeLists || []).length ? ps.stakeLists : [{ id: cur || '', name: '' }], open = ls.some(l => l.id === cur) ? cur : ls[0].id;
        for (const l of ls) for (const p of (l.id === open ? ps.stakeList : l.points) || [])
          add(out, 'stake', pid, p.name || staT(p.sta, ps.units), join([staT(p.sta, ps.units), offT(p.off), l.name, p.done ? 'Staked' : '']), `stationing.html?project=${enc(pid)}#list=${enc(l.id)}&stake=${enc(p.id)}`, [p.desc]);
      }
    },
    async bid({ projects, ids }, out) {
      for (const c of await ftGetAllBidContracts()) {
        const own = projects.filter(p => ftBidMatchesProject(c, p)), p = own.find(x => ids.has(x.id));
        if (own.length && !p) continue;   // only in archived projects
        const by = new Map(), base = 'bidestimate.html?contract=' + enc(c.id), name = p ? '' : 'Contract ' + (c.contractNo || '?');
        (c.breakouts || []).forEach((b, i) => {
          if (b.description || b.note) add(out, 'bid', p && p.id, `Breakout ${b.no} ${b.description || ''}`.trim(), join([name, b.fromStation || b.toStation ? `Sta. ${b.fromStation || '?'} to ${b.toStation || '?'}` : '', `${(b.items || []).length} items`]), `${base}#breakout=${i}`, [b.note]);
          for (const it of b.items || []) {   // one line for each bid item, however many breakouts have it
            const raw = String(it.bidItem || ''), k = raw.replace(/\s/g, '') || it.description, g = by.get(k) || { raw, d: it.description || '', unit: it.unitMeas || '', q: 0, nos: [], notes: [] };
            g.q += +it.quantity || 0; g.nos.push(b.no); if (it.note) g.notes.push(it.note); by.set(k, g);
          }
        });
        for (const [k, g] of by) add(out, 'bid', p && p.id, `${bidFmt(k === g.d ? '' : k)} ${g.d}`.trim(), join([name, `${num(g.q)} ${g.unit}`.trim(), `Breakout${g.nos.length > 1 ? 's' : ''} ${[...new Set(g.nos)].join(', ')}`]), `${base}#q=${enc(g.raw || g.d)}`, g.notes, g.raw + ' ' + k);
      }
    },
    async struct({ live }, out) {
      const AREA = { bridge: 'structures', lighting: 'sli' };
      for (const p of live) {
        const rec = await ftGetStructureLists(p.id); if (!rec) continue;
        const url = (area, tab, q) => `structures.html?project=${enc(p.id)}&area=${area}&tab=${enc(tab)}&q=${enc(q)}`;
        for (const L of rec.lists || []) {
          const items = new Map((L.items || []).map(i => [i.key, i])), area = AREA[L.kind] || 'roadway', tab = L.kind === 'other' ? 'other:' + (L.title || L.label) : L.kind;
          for (const r of L.rows || []) {
            const at = r.sta || (r.plan ? r.plan.sta : ''), its = Object.keys(r.q || {}).map(k => { const i = items.get(k) || {}; return `${i.no || k} ${i.desc || ''}`.trim(); });
            add(out, 'struct', p.id, r.struct ? join([r.struct, r.desc]) : r.desc || r.group || 'Note ' + (r.note || ''), join([L.label, r.struct ? '' : r.sheet && 'Sheet ' + r.sheet, r.struct ? '' : r.note && (r.panels ? 'Sign ' : L.kind === 'striping' ? 'Item ' : 'Note ') + r.note, at && 'Sta. ' + at]),
              url(area, tab, r.struct || r.desc || 'NOTE ' + (r.note || '')), its.concat(r.group || '', (r.panels || []).map(x => x.code).join(' '), r.plan ? r.plan.desc : ''), Object.keys(r.q || {}).join(' '));
          }
        }
        // what the crew typed on the notes: opens that note
        const sf = await ftGetStructField(p.id);
        for (const [key, f] of Object.entries((sf && sf.notes) || {})) if (f.note) { const w = f.ref || {};
          add(out, 'struct', p.id, f.note, join(['Field note', w.label, w.sheet && w.list !== 'bridge' && 'Sheet ' + w.sheet, w.note && (w.list === 'bridge' ? w.note : 'Note ' + w.note)]), `structures.html?project=${enc(p.id)}&note=${enc(key)}`, [w.desc, w.sta]); }
        for (const L of rec.sums || []) for (const r of L.rows || [])
          add(out, 'struct', p.id, r.desc || r.group || L.label, join([L.label, r.sheet && 'Sheet ' + r.sheet, r.sta && 'Sta. ' + r.sta]), url('roadway', 'sums', r.desc || r.group || ''), [r.group, ...Object.keys(r.q || {})]);
      }
    },
    async rebar({ live }, out) {   // one line for each bar of the Bill of Materials sheets
      for (const p of live) {
        const rec = await ftGetStructureLists(p.id), all = (rec && rec.rebar) || []; if (!all.length) continue;
        if (!window.FTRebar) await script(BASE + 'rebar.js');
        const R = window.FTRebar;
        for (const S of all) (S.parts || []).forEach((part, i) => {
          const at = `rebar.html?project=${enc(p.id)}#struct=${enc(S.label)}&part=${i}&bar=`, where = join([S.label, part.name + (part.each > 1 ? ' (each)' : ''), part.sheet && 'Sheet ' + part.sheet]);
          const also = ['REBAR BAR MARK', S.label.replace(/ /g, ''), S.label.replace(/[ -]/g, ''), ...R.locations(part)].join(' ');
          (part.bars || []).forEach((b, j) => { const m = R.markText(b);
            add(out, 'rebar', p.id, m, join([`#${b.size}, ${R.lengthText(b)}`, `${num(b.n)} bar${b.n === 1 ? '' : 's'}`, R.kindText(b), where]), at + j, [], also + ' ' + m.replace(/ /g, '')); });
        });
      }
    },
    async sched({ ids }, out) {
      const all = (await ftGetAll('scheduleItems')).filter(i => ids.has(i.projectId)); if (!all.length) return;
      if (!window.FTSched) await script(BASE + 'schedules.js');   // names of the kinds and statuses
      const S = window.FTSched || { KINDS: {}, STATUSES: [] };
      for (const i of all) { const st = i.status && i.status !== 'not_started' && S.STATUSES.find(x => x.k === i.status);
        add(out, 'sched', i.projectId, `${(S.KINDS[i.kind] || { label: i.kind }).label} ${i.itemNo || ''}`.trim(), join([i.schedule, staT(i.sta), i.offAbs != null ? `${i.offAbs} ${i.side || ''}`.trim() : '', i.type, st && st.label]),
          `schedules.html?project=${enc(i.projectId)}#item=${enc(i.id)}`, [i.note, i.comments, i.from && `From ${i.from} to ${i.to || '?'}`, i.source && i.source.sheet && 'Sheet ' + i.source.sheet, ...Object.entries(i.fields || {}).map(([k, v]) => `${k}: ${v}`)]); }
    },
    async test({ gone }, out) {
      for (const r of await ftGetAllCompactionTests()) { if (gone.has(r.projectId)) continue; const d = r.date || String(r.created || '').slice(0, 10);
        const at = r.stationType === 'milemarker' ? (r.beginMM != null ? `MM ${r.beginMM} to ${r.endMM ?? '?'}` : '') : r.beginStation != null ? `Sta. ${sta(r.beginStation)} to ${sta(r.endStation) || '?'}` : '';
        add(out, 'test', r.projectId, r.materialType || 'Thinlift test', join(['Thinlift', day(d), at, r.liftLane]), 'thinlift.html?testId=' + enc(r.id),
          [r.remarks, r.testedBy && 'Tested by ' + r.testedBy, r.gaugeSetNumber && 'Gauge ' + r.gaugeSetNumber, r.lotSublot && 'Lot ' + r.lotSublot, r.linkedMixLabel, !r.projectId && r.contractNumber && 'Contract ' + r.contractNumber], d + ' ' + slash(d)); }
      for (const r of await ftGetAllSoilTests()) { if (gone.has(r.projectId)) continue; const d = r.date || String(r.created || '').slice(0, 10), runs = (r.runs && r.runs.length ? r.runs : [r]).filter(Boolean), one = f => [...new Set(runs.map(x => x[f]).filter(Boolean))];
        const st = one('station');
        add(out, 'test', r.projectId, one('materialType').join(', ') || one('testCode').join(', ') || 'Soil test', join(['Soil', day(d), st.length ? 'Sta. ' + st.join(', ') : '', one('distToCL').join(', ')]), 'soilcompaction.html?testId=' + enc(r.id),
          [r.remarks, r.testedBy && 'Tested by ' + r.testedBy, r.nuclearSetNo && 'Gauge ' + r.nuclearSetNo, r.proctorTestNo && 'Proctor ' + r.proctorTestNo, r.linkedMaterialLabel, ...one('testCode'), ...one('equipment'), !r.projectId && r.contractNumber && 'Contract ' + r.contractNumber], d + ' ' + slash(d)); }
    },
    async loop({ gone }, out) {
      const [ps, data, act] = await Promise.all([ftGetAllLevelProjects(), ftGetAll('levelLoops'), ftGetSetting('levelingActiveLoop', null)]), by = new Map(data.map(l => [l.id, l]));
      if (act && by.has('legacy')) by.set(act.loopId, by.get('legacy'));   // the loop being worked on is kept in the working copy
      for (const p of ps) if (!gone.has(p.id)) for (const l of p.loops || []) {
        const d = by.get(l.id) || {}, rows = (d.levelRows || []).filter(r => !r.isVoid), pts = new Map();
        for (const r of rows) { const n = r.pointName || ''; if (!n) continue; const own = r.remarks && !/^(BS on|FS for|Starting Benchmark)/i.test(r.remarks) ? r.remarks : ''; pts.set(n, join([pts.get(n), own])); }
        add(out, 'loop', p.id, l.name || 'Level loop', join([day(l.date), l.closed ? 'Closed' : 'Open', l.operator]), `leveling_home.html#project=${enc(p.id)}&loop=${enc(l.id)}`,
          [...[...pts].map(([n, r]) => 'Point ' + n + (r ? ': ' + r : '')), d.projectDetails && d.projectDetails.recorder], l.date + ' ' + slash(l.date));
      }
    },
    async photo({ ids }, out) {
      for (const p of await allPhotos()) if (ids.has(p.projId)) { const at = p.staText ? join(['Sta. ' + p.staText, p.offText]) : '';
        add(out, 'photo', p.projId, p.name || p.desc || at || 'Photo', join([p.name || p.desc ? at : '', day(p.takenAt)]), `alignment_photo.html?project=${enc(p.projId)}#photo=${enc(p.id)}`, [p.name ? p.desc : '', p.alignName, p.fileName], slash(p.takenAt)); }
    },
    async mat({ gone }, out) {
      for (const c of await ftGetAllMaterials()) if (!gone.has(c.id) && !c.archived) for (const m of c.materials || []) {
        const t = m.hma_id || m.conc_id || m.gran_name || m.other_name || 'Unnamed material';
        add(out, 'mat', c.id, t, join([m.category, m.hma_plant]), `materials.html#contract=${enc(c.id)}&material=${enc(m.id)}`, texts(m).filter(x => x !== t));
      }
    },
  };

  let names = new Map(), archived = 0, cache = null;
  async function load() {
    const projects = await ftGetAllProjects(), live = projects.filter(p => !p.archived);
    const ctx = { projects, live, ids: new Set(live.map(p => p.id)), gone: new Set(projects.filter(p => p.archived).map(p => p.id)) };
    names = new Map(live.map(p => [p.id, ftProjectTitle(p)])); archived = ctx.gone.size;
    // One kind that can't be read must not stop the others
    const parts = await Promise.all(Object.entries(READ).map(async ([k, f]) => { const out = []; try { await f(ctx, out); } catch (e) { console.warn('[search]', k, e); } return out; }));
    const all = parts.flat();
    for (const e of all) e.ph = up(names.get(e.p) || '');
    return all;
  }

  // ── search ──
  const isWord = c => !c || !/[A-Z0-9]/.test(c);
  function score(e, ws, q) {
    const t = up(e.t); if (t === q) return 5; if (t.startsWith(q)) return isWord(t[q.length]) ? 4 : 3;
    if (ws.every(w => { const i = t.indexOf(w); return i >= 0 && isWord(t[i - 1]); })) return 2;
    return ws.every(w => t.includes(w)) ? 1 : 0;
  }
  // Every word has to be in the item or the name of its project, and at least one in the item itself
  function find(entries, text) {
    const ws = wordsOf(text), q = up(text).trim().replace(/\s+/g, ' '), by = {}; if (!ws.length) return [];
    for (const e of entries) {
      let own = 0, ok = true;
      for (const w of ws) { if (e.h.includes(w)) own++; else if (!(e.ph || '').includes(w)) { ok = false; break; } }
      if (ok && own) (by[e.k] = by[e.k] || []).push({ e, n: score(e, ws, q) });
    }
    return Object.entries(by).map(([k, l]) => { l.sort((a, b) => b.n - a.n || a.e.t.localeCompare(b.e.t, undefined, { numeric: true })); return { k, top: l[0].n, hits: l.map(x => x.e) }; })
      .sort((a, b) => b.top - a.top || ORDER.indexOf(a.k) - ORDER.indexOf(b.k));
  }

  // ── drawing ──
  function mark(s, ws) {   // escaped, with the words searched for marked
    const U = up(s), on = []; if (U.length !== s.length) return esc(s);
    for (const w of ws) for (let i = U.indexOf(w); i >= 0; i = U.indexOf(w, i + w.length)) on.push([i, i + w.length]);
    on.sort((a, b) => a[0] - b[0]); let h = '', at = 0;
    for (const [a, b] of on) { if (b <= at) continue; const x = Math.max(a, at); h += esc(s.slice(at, x)) + '<mark>' + esc(s.slice(x, b)) + '</mark>'; at = b; }
    return h + esc(s.slice(at));
  }
  function extra(e, ws) {   // the text that matched, when it is not already on the two lines above
    const seen = up(e.t + '\n' + e.s), w = ws.find(x => !seen.includes(x) && e.m.some(m => up(m).includes(x))); if (!w) return '';
    const m = e.m.find(x => up(x).includes(w)), i = Math.max(0, up(m).indexOf(w) - 40);
    return (i ? '\u2026' : '') + m.slice(i, i + 120) + (m.length > i + 120 ? '\u2026' : '');
  }
  function hitHtml(e, ws, one) {
    const x = extra(e, ws), p = names.size > 1 && !one && e.k !== 'project' ? names.get(e.p) : '';
    return `<a class="fs-hit" href="${esc(e.u)}"><span class="fs-tx"><b>${mark(e.t, ws)}</b>${e.s ? `<span>${mark(e.s, ws)}</span>` : ''}${x ? `<span class="fs-x">${mark(x, ws)}</span>` : ''}${p ? `<span class="fs-p">${mark(p, ws)}</span>` : ''}</span><span class="fs-go">${FTUI.icon('chevron')}</span></a>`;
  }
  const CSS = `
    .fs-box{position:relative;margin-top:12px;} .fs-box .ft-ic{position:absolute;left:13px;top:13px;width:20px;height:20px;color:var(--ui-muted);pointer-events:none;}
    .fs-box input{width:100%;height:46px;padding:0 46px 0 42px;border:1px solid var(--ui-line-strong);border-radius:12px;background:var(--ui-surface);color:var(--ui-ink);font:500 16px var(--ui-font);-webkit-appearance:none;appearance:none;}
    .fs-box input::-webkit-search-cancel-button{display:none;} .fs-box input::placeholder{color:var(--ui-muted);opacity:1;}
    .fs-box button{position:absolute;right:1px;top:1px;width:44px;height:44px;border:0;background:none;cursor:pointer;} .fs-box button .ft-ic{position:static;}
    .fs-in{display:flex;align-items:center;gap:8px;margin:8px 0 0 4px;font-size:.82em;color:var(--ui-muted);} .fs-in[hidden]{display:none;}
    .fs-in select{flex:1;min-width:0;height:40px;padding:0 10px;border:1px solid var(--ui-line);border-radius:10px;background:var(--ui-surface);color:var(--ui-ink);font:600 16px var(--ui-font);text-overflow:ellipsis;}
    .ft-searching > :not(.fs-root){display:none!important;}
    .fs-out h2{margin:20px 4px 8px;display:flex;align-items:center;gap:7px;} .fs-out h2 .ft-ic{width:16px;height:16px;} .fs-n{font-weight:600;color:var(--ui-muted);}
    .fs-list{background:var(--ui-surface);border:1px solid var(--ui-line);border-radius:14px;overflow:hidden;}
    .fs-hit{display:flex;align-items:center;gap:10px;padding:11px 14px;min-height:52px;text-decoration:none;color:var(--ui-ink)!important;} .fs-list > * + *{border-top:1px solid var(--ui-line)!important;}
    .fs-hit:active{background:var(--ui-surface-2);} @media(hover:hover){.fs-hit:hover{background:var(--ui-surface-2);}}
    .fs-tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;overflow-wrap:anywhere;} .fs-tx b{font-size:.93em;line-height:1.3;} .fs-tx span{font-size:.79em;line-height:1.4;color:var(--ui-ink-2);}
    .fs-tx .fs-p{color:var(--ui-muted);} .fs-tx mark{background:color-mix(in srgb,var(--ui-accent) 38%,transparent);color:inherit;border-radius:3px;} .fs-go{color:var(--ui-faint);flex:none;}
    .fs-more{display:block;width:100%;min-height:46px;border:0;background:none;color:var(--ui-ink);font:650 .85em var(--ui-font);cursor:pointer;} .fs-msg{margin:16px 4px;font-size:.86em;line-height:1.5;color:var(--ui-muted);}
    html.ftd .fs-box,html.ftd .fs-in{max-width:640px;} html.ftd .fs-out{max-width:860px;}`;

  function mount(root, hideEl, tools, opts = {}) {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    root.classList.add('fs-root');
    root.innerHTML = `<div class="fs-box" role="search">${FTUI.icon('search')}<input id="homeSearch" type="search" placeholder="Search points, notes, tests\u2026" aria-label="Search everything" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"><button type="button" hidden aria-label="Clear search">${FTUI.icon('x')}</button></div><label class="fs-in" hidden>Search in <select id="homeSearchProj"></select></label><div class="fs-out" aria-live="polite"></div>`;
    const inp = root.querySelector('input'), clr = root.querySelector('button'), out = root.querySelector('.fs-out'), sel = root.querySelector('select'), own = [];
    for (const t of tools || []) add(own, 'tool', '', t.name, t.desc, t.href);
    let timer = 0, turn = 0, all = new Set();
    // The project to search in, '' for all. A project that was archived or deleted since goes back to all.
    let proj = '';
    async function fillProjects() {
      const live = (await ftGetAllProjects()).filter(p => !p.archived).map(p => [p.id, ftProjectTitle(p)]).sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }));
      const want = await ftGetSetting('ftSearchProject', ''); proj = live.length > 1 && live.some(p => p[0] === want) ? want : '';
      sel.innerHTML = [['', 'All projects'], ...live].map(([id, n]) => `<option value="${esc(id)}">${esc(n)}</option>`).join('');
      sel.value = proj; sel.parentNode.hidden = live.length < 2;
    }
    const setProject = async id => { proj = sel.value = id; all = new Set(); const saved = ftSetSetting('ftSearchProject', id); run(); await saved; };
    sel.onchange = () => setProject(sel.value);
    const read = () => cache || (cache = Promise.all([load(), fillProjects()]).then(r => r[0]).catch(e => { cache = null; throw e; }));
    async function run() {
      const q = inp.value.trim(), ws = wordsOf(q), me = ++turn;
      clr.hidden = !inp.value; hideEl.classList.toggle('ft-searching', !!ws.length);
      // The search stays in the address, so coming back from a result shows the list again
      if (!opts.open) try { const h = ws.length ? '#q=' + enc(q) : ''; if (location.hash !== h) history.replaceState(null, '', location.pathname + location.search + h); } catch (e) {}
      if (!ws.length) { out.innerHTML = ''; return; }
      if (!out.innerHTML) out.innerHTML = '<p class="fs-msg">Searching\u2026</p>';
      let list; try { list = await read(); } catch (e) { if (me === turn) out.innerHTML = `<p class="fs-msg">Could not read the saved data: ${esc(e.message || e)}</p>`; return; }
      if (me !== turn) return;
      const inProj = proj ? list.filter(e => e.p === proj) : list, got = find(own.concat(inProj), q);
      const others = proj ? find(list.filter(e => e.p !== proj), q).reduce((s, g) => s + g.hits.length, 0) : 0;
      const wider = others ? `<div class="fs-list" style="margin-top:16px"><button type="button" class="fs-more" data-all>Search all projects (${others} more)</button></div>` : '';
      const old = archived && !proj ? ' Archived projects are not searched.' : '';
      out.innerHTML = got.map(({ k, hits }) => { const n = all.has(k) ? MOST : FEW, rest = hits.length - FEW;
        return `<section data-kind="${k}"><h2 class="ui-eyebrow">${FTUI.icon(KINDS[k][1])}${esc(KINDS[k][0])} <span class="fs-n">${hits.length}</span></h2><div class="fs-list">${hits.slice(0, n).map(e => hitHtml(e, ws, proj)).join('')}` +
          (rest > 0 && !all.has(k) ? `<button type="button" class="fs-more" data-more="${k}">Show ${hits.length > MOST ? 'the first ' + MOST : 'all ' + hits.length}</button>` : '') +
          (all.has(k) && hits.length > MOST ? `<p class="fs-msg" style="margin:12px 14px">First ${MOST} of ${hits.length} shown. Add a word to narrow it down.</p>` : '') + '</div></section>'; }).join('') +
        (got.length ? wider + (old ? `<p class="fs-msg">${old}</p>` : '') : `<p class="fs-msg">Nothing found for \u201c${esc(q)}\u201d. The search looks through ${proj ? esc(names.get(proj) || 'this project') : 'every project on this device'}: control and stakeout points, bid items, plan notes, rebar, schedules, tests, level loops, photos and materials.${old}</p>` + wider);
    }
    inp.oninput = () => { clearTimeout(timer); all = new Set(); timer = setTimeout(run, 150); };
    inp.onfocus = () => { read().catch(() => {}); };
    inp.onkeydown = e => { if (e.key === 'Enter') { clearTimeout(timer); run(); inp.blur(); } else if (e.key === 'Escape') { inp.value = ''; run(); } };
    clr.onclick = () => { inp.value = ''; clearTimeout(timer); run(); inp.focus(); };
    out.onclick = e => { if (e.target.closest('[data-all]')) { setProject(''); return; } const a = opts.open && e.target.closest('.fs-hit'); if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); opts.open(a.getAttribute('href')); return; } const b = e.target.closest('[data-more]'); if (b) { all.add(b.dataset.more); run(); } };
    const again = () => { cache = null; if (inp.value.trim()) run(); else fillProjects().catch(() => {}); };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) again(); });
    window.addEventListener('pageshow', e => { if (e.persisted) again(); });
    fillProjects().catch(() => {});
    if (opts.open) return { refresh: again };
    const q0 = new URLSearchParams(location.hash.slice(1)).get('q'); if (q0) { inp.value = q0; run(); }
    return { refresh: again };
  }
  window.FTSearch = { mount, load, find };
})();
