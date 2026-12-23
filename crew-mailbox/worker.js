/* Field Tools crew mailbox: a Cloudflare Worker with one Durable Object that holds one crew's locked records.
 *
 * It only ever sees scrambled names and encrypted bytes: lib/sync.js locks everything on the phone or computer, and the key that
 * opens it never comes here. What it does enforce is who may write. Set-up steps are in README.md.
 *
 * Every device has its own token and is 'office' or 'crew'. The first device to claim the mailbox is the office; it makes the
 * invites the others join with, and it can cut a device off. Each record has a class and an owner:
 *   o  office data: a crew device can add new ones (it then owns them) but not change the office's
 *   m  made by one device (a test, a level loop, a photo): only that device or the office can change it
 *   a  anyone can change it
 * A replaced version is kept 90 days, with who saved it and when.
 *
 *   POST /v1/claim  { label }                       first use: the token sent becomes the office device (409 when already claimed)
 *   POST /v1/join   { label }, X-Invite             -> { dev, role }
 *   GET  /v1/items?after=N                          records saved after change number N, oldest first, about 3 MB at a time
 *   POST /v1/items                                  save. Per record: base = the change number it was made from. Refused when it is not
 *                                                   the current one (0) or not this device's to change (-1). side: only keep it as an
 *                                                   old version. purge: also drop its old versions (office).
 *   GET  /v1/versions?k=K   GET /v1/version?k=K&s=S old versions of a record (newest first); one version
 *   GET  /v1/asof?t=MS&from=K                       every record as it was at that time (office); pictures without their bytes
 *   GET  /v1/devices   POST /v1/devices/off { id }  POST /v1/invites { role, hours }   (the POSTs: office)
 *
 * Packets: 4-byte length (big-endian) + JSON header + the records' bytes one after another (header items' n = byte counts).
 */
import { DurableObject } from 'cloudflare:workers';

const MAX_ITEM = 1900000, MAX_BODY = 8000000, PAGE_BYTES = 3000000, MAX_STORED = 900e6, KEEP_MS = 90 * 86400000;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Invite', 'Access-Control-Max-Age': '86400' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const path = new URL(req.url).pathname;
    if (path === '/') return new Response('Field Tools crew mailbox is running. Copy this page\u2019s address into Field Tools > Crew Sync.', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    if (!path.startsWith('/v1/')) return json({ error: 'not found' }, 404);
    // locationHint: keep the data in the western US
    return env.MAILBOX.get(env.MAILBOX.idFromName('crew'), { locationHint: 'wnam' }).fetch(req);
  },
};

const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const goodToken = t => /^[A-Za-z0-9_-]{40,100}$/.test(t || '');
const goodKey = k => /^[a-f0-9]{32}$/.test(k || '');
const random = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const packet = (head, parts) => {
  const h = new TextEncoder().encode(JSON.stringify(head)), out = new Uint8Array(4 + h.length + parts.reduce((n, p) => n + p.length, 0));
  new DataView(out.buffer).setUint32(0, h.length); out.set(h, 4);
  let o = 4 + h.length;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return new Response(out, { headers: { ...CORS, 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } });
};

export class Mailbox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    for (const q of ['CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)',
      'CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, role TEXT NOT NULL, label TEXT, joined INTEGER, seen INTEGER, off INTEGER NOT NULL DEFAULT 0)',
      'CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, role TEXT NOT NULL, exp INTEGER)',
      // c = class, own = device id or 'office', pic = 1 for a picture, t = when saved, dev = by which device
      'CREATE TABLE IF NOT EXISTS items (k TEXT PRIMARY KEY, s INTEGER NOT NULL, t INTEGER NOT NULL, dev TEXT NOT NULL, own TEXT NOT NULL, c TEXT NOT NULL, pic INTEGER NOT NULL, d BLOB NOT NULL)',
      'CREATE UNIQUE INDEX IF NOT EXISTS items_s ON items (s)',
      // until = when it was replaced; side = 1 for a version that lost and was never the current one
      'CREATE TABLE IF NOT EXISTS history (k TEXT NOT NULL, s INTEGER NOT NULL, t INTEGER NOT NULL, until INTEGER NOT NULL, dev TEXT NOT NULL, pic INTEGER NOT NULL, side INTEGER NOT NULL, d BLOB NOT NULL)',
      'CREATE INDEX IF NOT EXISTS history_k ON history (k, t)', 'CREATE INDEX IF NOT EXISTS history_until ON history (until)']) this.sql.exec(q);
  }
  one(q, ...a) { return this.sql.exec(q, ...a).toArray()[0] || null; }
  meta(k) { const r = this.one('SELECT v FROM meta WHERE k = ?', k); return r ? r.v : null; }
  setMeta(k, v) { this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, String(v)); }
  addDevice(hash, role, label) {
    const id = random(6), now = Date.now();
    this.sql.exec('INSERT INTO devices (id, hash, role, label, joined, seen) VALUES (?, ?, ?, ?, ?, ?)', id, hash, role, String(label || '').slice(0, 400), now, now);
    return { dev: id, role };
  }

  async fetch(req) {
    const url = new URL(req.url), q = url.searchParams, what = req.method + ' ' + url.pathname, token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (!goodToken(token)) return json({ error: 'no token' }, 401);
    const hash = await sha(token), body = req.method === 'POST' ? await req.arrayBuffer() : null;
    const data = () => { try { return JSON.parse(new TextDecoder().decode(body)) || {}; } catch (e) { return {}; } };
    const inviteHash = what === 'POST /v1/join' ? await sha(req.headers.get('X-Invite') || '') : '';
    // no awaits from here on: each request finishes before the next one starts
    const me = this.one('SELECT * FROM devices WHERE hash = ?', hash);
    if (me && me.off) return json({ error: 'cut off' }, 403);
    if (what === 'POST /v1/claim') {
      if (me) return json({ dev: me.id, role: me.role });
      if (this.one('SELECT id FROM devices LIMIT 1')) return json({ error: 'claimed' }, 409);
      return json(this.addDevice(hash, 'office', data().label));
    }
    if (what === 'POST /v1/join') {
      if (me) return json({ dev: me.id, role: me.role });
      const inv = this.one('SELECT * FROM invites WHERE hash = ?', inviteHash);
      if (!inv || (inv.exp && inv.exp < Date.now())) return json({ error: 'invite' }, 410);
      return json(this.addDevice(hash, inv.role, data().label));
    }
    if (!me) return json({ error: 'unknown device' }, 401);
    if (Date.now() - me.seen > 600000) this.sql.exec('UPDATE devices SET seen = ? WHERE id = ?', Date.now(), me.id);
    const office = me.role === 'office';
    switch (what) {
      case 'GET /v1/items': return this.list(Math.max(0, parseInt(q.get('after')) || 0));
      case 'POST /v1/items': return this.save(body, me, office);
      case 'GET /v1/versions': return goodKey(q.get('k')) ? this.versions(q.get('k')) : json({ error: 'bad key' }, 400);
      case 'GET /v1/version': {
        const r = this.one('SELECT s, t, dev, own, c, d FROM items WHERE k = ? AND (? = 0 OR s = ?)', q.get('k') || '', +q.get('s') || 0, +q.get('s') || 0)
          || this.one('SELECT s, t, dev, d FROM history WHERE k = ? AND s = ? AND side = 0', q.get('k') || '', +q.get('s') || 0);
        return r ? packet({ items: [{ s: r.s, t: r.t, dev: r.dev, own: r.own, c: r.c, n: r.d.byteLength }] }, [new Uint8Array(r.d)]) : json({ error: 'not found' }, 404);
      }
      case 'GET /v1/devices': return json({ devices: this.sql.exec('SELECT id, role, label, joined, seen, off FROM devices ORDER BY joined').toArray() });
    }
    if (!office) return json({ error: 'office only' }, 405);
    switch (what) {
      case 'GET /v1/asof': return this.asof(+q.get('t') || 0, q.get('from') || '');
      case 'POST /v1/devices/off': {
        const id = String(data().id || '');
        if (id === me.id) return json({ error: 'this device' }, 400);
        this.sql.exec('UPDATE devices SET off = 1 WHERE id = ?', id);
        this.sql.exec('DELETE FROM invites WHERE exp IS NOT NULL');   // a join code that device may have seen
        return json({ ok: true });
      }
      case 'POST /v1/invites': {
        const { role, hours } = data();
        return this.invite(role === 'office' ? 'office' : 'crew', hours, random(32));
      }
    }
    return json({ error: 'not found' }, 404);
  }

  // hours: 0 = the office key, which doesn't run out; making a new one ends the one before
  async invite(role, hours, invite) {
    const hash = await sha(invite), exp = hours ? Date.now() + Math.min(168, hours) * 3600000 : null;
    if (!exp && role !== 'office') return json({ error: 'hours' }, 400);
    this.sql.exec('DELETE FROM invites WHERE exp < ?', Date.now());
    if (!exp) this.sql.exec('DELETE FROM invites WHERE exp IS NULL');
    this.sql.exec('INSERT INTO invites (hash, role, exp) VALUES (?, ?, ?)', hash, role, exp);
    return json({ invite, role, exp });
  }

  // Rows until about 3 MB → a packet
  page(rows, max, extra, headOf) {
    const items = [], parts = []; let size = 0, more = false;
    for (const r of rows) {
      const n = r.d ? r.d.byteLength : 0;
      if (items.length === max || (items.length && size + n > PAGE_BYTES)) { more = true; break; }
      items.push({ ...headOf(r), n }); if (n) parts.push(new Uint8Array(r.d)); size += n;
    }
    return packet({ ...extra, more, items }, parts);
  }
  list(after) {
    return this.page(this.sql.exec('SELECT * FROM items WHERE s > ? ORDER BY s LIMIT 501', after), 500, { seq: +(this.meta('seq') || 0), used: this.sql.databaseSize },
      r => ({ k: r.k, s: r.s, t: r.t, dev: r.dev, own: r.own, c: r.c }));
  }
  versions(k) {
    return this.page(this.sql.exec('SELECT s, t, dev, 0 AS side, d, 1 AS now FROM items WHERE k = ? UNION ALL SELECT s, t, dev, side, d, 0 AS now FROM history WHERE k = ? ORDER BY now DESC, t DESC LIMIT 31', k, k), 30, {},
      r => ({ s: r.s, t: r.t, dev: r.dev, side: r.side, now: r.now }));
  }
  asof(t, from) {
    return this.page(this.sql.exec(`SELECT k, s, pic, CASE WHEN pic = 1 THEN NULL ELSE d END AS d FROM items WHERE t <= ? AND k > ?
      UNION ALL SELECT k, s, pic, CASE WHEN pic = 1 THEN NULL ELSE d END AS d FROM history WHERE side = 0 AND t <= ? AND until > ? AND k > ? ORDER BY k LIMIT 501`, t, from, t, t, from), 500, {},
      r => ({ k: r.k, s: r.s, pic: r.pic }));
  }

  save(buf, me, office) {
    if (buf.byteLength > MAX_BODY) return json({ error: 'too big' }, 413);
    let items, o;
    try {
      const n = new DataView(buf).getUint32(0);
      items = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))).items; o = 4 + n;
      let end = o;
      for (const it of items) {
        if (!goodKey(it.k) || !Number.isInteger(it.base) || !Number.isInteger(it.n) || it.n < 1 || !/^[oma]$/.test(it.c)) throw 0;
        if (it.n > MAX_ITEM) return json({ error: 'too big' }, 413);
        end += it.n;
      }
      if (end !== buf.byteLength) throw 0;
    } catch (e) { return json({ error: 'bad packet' }, 400); }
    if (this.sql.databaseSize > MAX_STORED) return json({ error: 'full' }, 507);
    return json(this.ctx.storage.transactionSync(() => {
      const before = +(this.meta('seq') || 0), now = Math.max(Date.now(), +(this.meta('t') || 0) + 1), s = [];
      let seq = before;
      for (const it of items) {
        const d = buf.slice(o, o + it.n), cur = this.one('SELECT * FROM items WHERE k = ?', it.k);
        o += it.n;
        if (it.side) {
          if (cur) this.sql.exec('INSERT INTO history (k, s, t, until, dev, pic, side, d) VALUES (?, 0, ?, ?, ?, 0, 1, ?)', it.k, now, now, me.id, d);
          s.push(cur ? 1 : 0); continue;
        }
        if (cur && !office && cur.c !== 'a' && cur.own !== me.id) { s.push(-1); continue; }
        if ((cur ? cur.s : 0) !== it.base) { s.push(0); continue; }
        const c = cur ? cur.c : it.c, own = office && c === 'o' ? 'office' : cur ? cur.own : me.id;
        if (it.purge && office) this.sql.exec('DELETE FROM history WHERE k = ?', it.k);
        else if (cur) this.sql.exec('INSERT INTO history (k, s, t, until, dev, pic, side, d) VALUES (?, ?, ?, ?, ?, ?, 0, ?)', cur.k, cur.s, cur.t, now, cur.dev, cur.pic, cur.d);
        this.sql.exec('INSERT INTO items (k, s, t, dev, own, c, pic, d) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (k) DO UPDATE SET s = excluded.s, t = excluded.t, dev = excluded.dev, own = excluded.own, d = excluded.d',
          it.k, ++seq, now, me.id, own, c, it.pic ? 1 : 0, d);
        s.push(seq);
      }
      this.setMeta('seq', seq); this.setMeta('t', now);
      if (now - +(this.meta('pruned') || 0) > 86400000) { this.sql.exec('DELETE FROM history WHERE until < ?', now - KEEP_MS); this.setMeta('pruned', now); }
      return { before, seq, t: now, s };
    }));
  }
}
