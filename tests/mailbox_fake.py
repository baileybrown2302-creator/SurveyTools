"""An in-memory stand-in for crew-mailbox/worker.js: same requests, packets and rules, for the sync tests.
When the Worker's rules change, change them here too. Set CREW_MAILBOX=http://127.0.0.1:8787 (wrangler dev in crew-mailbox/)
to run tests/test_sync.py against the real Worker instead; it has to be freshly started, because only one crew can claim it."""
import hashlib, json, re, secrets, struct, time
from urllib.parse import urlparse, parse_qs

CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Invite', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'}


def packet(head, parts):
    h = json.dumps(head).encode()
    return struct.pack('>I', len(h)) + h + b''.join(parts)


class Mailbox:
    url = 'https://mailbox.test'

    def __init__(self):
        self.devices, self.invites, self.items, self.history, self.seq, self.t, self.posts, self.offline = {}, {}, {}, [], 0, 0, 0, False

    def handle(self, route):
        if self.offline:
            return route.abort()
        q = route.request
        if q.method == 'OPTIONS':
            return route.fulfill(status=204, headers=CORS)
        code, body = self.answer(q.method, urlparse(q.url), q.headers, q.post_data_buffer or b'')
        route.fulfill(status=code, headers=CORS, body=body if isinstance(body, bytes) else json.dumps(body))

    def answer(self, method, u, headers, body):
        what, q = method + ' ' + u.path, {k: v[0] for k, v in parse_qs(u.query).items()}
        token = headers.get('authorization', '').replace('Bearer ', '')
        me = self.devices.get(token)
        if me and me['off']:
            return 403, {}
        if what in ('POST /v1/claim', 'POST /v1/join'):
            role = 'office'
            if not me:
                if what.endswith('claim') and self.devices:
                    return 409, {}
                if what.endswith('join'):
                    inv = self.invites.get(headers.get('x-invite'))
                    if not inv or (inv['exp'] and inv['exp'] < time.time() * 1000):
                        return 410, {}
                    role = inv['role']
                me = self.devices[token] = {'id': secrets.token_hex(6), 'role': role, 'label': json.loads(body)['label'], 'joined': 1, 'seen': 1, 'off': 0}
            return 200, {'dev': me['id'], 'role': me['role']}
        if not me:
            return 401, {}
        office = me['role'] == 'office'
        if what == 'GET /v1/items':
            rows = sorted((r for r in self.items.values() if r['s'] > int(q['after'])), key=lambda r: r['s'])
            page = rows[:40]
            return 200, packet({'seq': self.seq, 'used': 1000, 'more': len(rows) > 40, 'items': [{**{k: r[k] for k in ('k', 's', 't', 'dev', 'own', 'c')}, 'n': len(r['d'])} for r in page]}, [r['d'] for r in page])
        if what == 'POST /v1/items':
            return 200, self.save(body, me, office)
        if what == 'GET /v1/versions':
            cur = self.items.get(q['k'])
            rows = ([{**cur, 'side': 0, 'now': 1}] if cur else []) + sorted(({**h, 'now': 0} for h in self.history if h['k'] == q['k']), key=lambda h: -h['t'])
            return 200, packet({'more': False, 'items': [{**{k: r[k] for k in ('s', 't', 'dev', 'side', 'now')}, 'n': len(r['d'])} for r in rows]}, [r['d'] for r in rows])
        if what == 'GET /v1/version':
            s = int(q.get('s', 0)); cur = self.items.get(q['k'])
            r = cur if cur and s in (0, cur['s']) else next((h for h in self.history if h['k'] == q['k'] and h['s'] == s and not h['side']), None)
            return (200, packet({'items': [{**{k: r.get(k) for k in ('s', 't', 'dev', 'own', 'c')}, 'n': len(r['d'])}]}, [r['d']])) if r else (404, {})
        if what == 'GET /v1/devices':
            return 200, {'devices': list(self.devices.values())}
        if not office:
            return 405, {}
        if what == 'GET /v1/asof':
            t = int(q['t'])
            rows = [r for r in self.items.values() if r['t'] <= t] + [h for h in self.history if not h['side'] and h['t'] <= t < h['until']]
            rows = sorted((r for r in rows if r['k'] > q.get('from', '')), key=lambda r: r['k'])
            data = [b'' if r['pic'] else r['d'] for r in rows]
            return 200, packet({'more': False, 'items': [{'k': r['k'], 's': r['s'], 'pic': r['pic'], 'n': len(d)} for r, d in zip(rows, data)]}, data)
        if what == 'POST /v1/devices/off':
            for d in self.devices.values():
                if d['id'] == json.loads(body)['id']:
                    d['off'] = 1
            self.invites = {k: v for k, v in self.invites.items() if v['exp'] is None}
            return 200, {'ok': True}
        if what == 'POST /v1/invites':
            r = json.loads(body); inv = secrets.token_hex(32); exp = int(time.time() * 1000 + r['hours'] * 3600000) if r['hours'] else None
            self.invites[inv] = {'role': r['role'], 'exp': exp}
            return 200, {'invite': inv, 'role': r['role'], 'exp': exp}
        return 404, {}

    def save(self, body, me, office):
        self.posts += 1
        n = struct.unpack('>I', body[:4])[0]
        items, o, before, out = json.loads(body[4:4 + n])['items'], 4 + n, self.seq, []
        now = self.t = max(int(time.time() * 1000), self.t + 1)
        for it in items:
            assert re.fullmatch('[a-f0-9]{32}', it['k']) and it['c'] in 'oma'
            d, o, cur = body[o:o + it['n']], o + it['n'], self.items.get(it['k'])
            if it.get('side'):
                if cur:
                    self.history.append({'k': it['k'], 's': 0, 't': now, 'until': now, 'dev': me['id'], 'pic': 0, 'side': 1, 'd': d})
                out.append(1 if cur else 0); continue
            if cur and not office and cur['c'] != 'a' and cur['own'] != me['id']:
                out.append(-1); continue
            if (cur['s'] if cur else 0) != it['base']:
                out.append(0); continue
            c = cur['c'] if cur else it['c']
            if it.get('purge') and office:
                self.history = [h for h in self.history if h['k'] != it['k']]
            elif cur:
                self.history.append({**{k: cur[k] for k in ('k', 's', 't', 'dev', 'pic', 'd')}, 'until': now, 'side': 0})
            self.seq += 1
            self.items[it['k']] = {'k': it['k'], 's': self.seq, 't': now, 'dev': me['id'], 'own': 'office' if office and c == 'o' else cur['own'] if cur else me['id'], 'c': c, 'pic': cur['pic'] if cur else it.get('pic', 0), 'd': d}
            out.append(self.seq)
        assert o == len(body)
        return {'before': before, 'seq': self.seq, 't': now, 's': out}
