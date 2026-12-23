/* Field Tools transfer engine (FTX).
 *
 * Ways to move an export package (the object ftExportSelected() builds) between devices:
 *   - pack / unpack: JSON -> gzip bytes (flag byte first) and back.
 *   - toText / fromText: "FTX1." + base64, for copy / paste through email, Teams, texts.
 *   - QR movie: Encoder makes an endless stream of fountain-coded frames (any K-ish of them rebuild
 *     the data, so missed frames don't matter); QRSender shows them; QRScanner reads them with the
 *     camera (BarcodeDetector where the browser has it, else the bundled jsQR); Decoder rebuilds.
 *     Needs no network at all.
 *   - Relay: an encrypted copy (AES-GCM, key derived from the code) is stored on an HTTPS relay
 *     (ntfy.sh, files kept 3 hours) under a topic name hashed from the code. Plain HTTPS gets through
 *     networks that block PeerJS / WebRTC. The relay never sees the code or the data.
 *   - checkNetwork: which of the online paths work on the current WiFi.
 */
(function (root) {
  'use strict';
  const FTX = {};

  // ---------- bytes ----------
  function concat(parts) {
    let n = 0; parts.forEach(p => n += p.length);
    const out = new Uint8Array(n); let o = 0;
    parts.forEach(p => { out.set(p, o); o += p.length; });
    return out;
  }
  FTX.toB64 = function (u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  };
  FTX.fromB64 = function (s) {
    const b = atob(s.replace(/[\s]/g, '').replace(/-/g, '+').replace(/_/g, '/'));
    const u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  };
  const CRC_T = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  FTX.crc32 = function (u8) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  };
  function putU32(a, o, v) { a[o] = v >>> 24; a[o + 1] = (v >>> 16) & 255; a[o + 2] = (v >>> 8) & 255; a[o + 3] = v & 255; }
  function getU32(a, o) { return ((a[o] << 24) | (a[o + 1] << 16) | (a[o + 2] << 8) | a[o + 3]) >>> 0; }
  function randU32() { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] >>> 0; }

  async function runStream(u8, ts) {
    const r = new Response(new Blob([u8]).stream().pipeThrough(ts));
    return new Uint8Array(await r.arrayBuffer());
  }

  // ---------- pack ----------
  // First byte: 1 = gzip'd JSON, 0 = plain JSON.
  FTX.pack = async function (obj) {
    const raw = new TextEncoder().encode(JSON.stringify(obj));
    if (typeof CompressionStream !== 'undefined') {
      try { return concat([new Uint8Array([1]), await runStream(raw, new CompressionStream('gzip'))]); } catch (e) { /* plain below */ }
    }
    return concat([new Uint8Array([0]), raw]);
  };
  FTX.unpack = async function (u8) {
    let body;
    if (u8[0] === 1) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This phone’s software is too old to open compressed data. Update it, or use Share File.');
      body = await runStream(u8.subarray(1), new DecompressionStream('gzip'));
    } else if (u8[0] === 0) body = u8.subarray(1);
    else if (u8[0] === 0x7B) body = u8; // bare JSON
    else throw new Error('Not Field Tools data');
    return JSON.parse(new TextDecoder().decode(body));
  };

  // ---------- text ----------
  // "FTX1." + base64 + "." The closing dot marks the end, so whatever an email adds after it is ignored,
  // and line breaks or spaces a mail program puts inside are dropped. gzip's own checksum catches damage.
  const TEXT_PREFIX = 'FTX1.';
  FTX.bytesToText = function (u8) { return TEXT_PREFIX + FTX.toB64(u8) + '.'; };
  FTX.toText = async function (obj) { return FTX.bytesToText(await FTX.pack(obj)); };
  // Accepts the FTX1 text (with text around it) or plain JSON.
  FTX.fromText = async function (text) {
    const t = String(text || '').trim();
    if (t[0] === '{') return JSON.parse(t);
    const i = t.indexOf(TEXT_PREFIX);
    if (i < 0) throw new Error('That isn\u2019t Field Tools transfer text');
    const rest = t.slice(i + TEXT_PREFIX.length), j = rest.indexOf('.');
    if (j < 0) throw new Error('The text is cut off. Copy all of it, including the dot at the end.');
    const b64 = rest.slice(0, j).replace(/\s+/g, '');
    if (!b64 || /[^A-Za-z0-9+/=_-]/.test(b64)) throw new Error('The transfer text is damaged. Copy it again.');
    return FTX.unpack(FTX.fromB64(b64));
  };

  // ---------- fountain code ----------
  // Frame = 20-byte header + B data bytes.
  // Header: 'F' 0x46, version 1, session u32, total length u32, block size u16, sequence u32, crc32 u32.
  // Sequence < K is block `seq` itself (one clean pass first); after that each frame is the XOR of a
  // random set of blocks, so any ~K+2 frames finish the job.
  const HDR = 20;
  function mix(a) {
    a = Math.imul(a ^ (a >>> 16), 0x45d9f3b); a = Math.imul(a ^ (a >>> 16), 0x45d9f3b);
    return (a ^ (a >>> 16)) >>> 0;
  }
  function rng(seed) {
    let s = seed >>> 0 || 0x9E3779B9;
    return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  // After the clean pass each frame is the XOR of a random half of the blocks (at most 96 of them),
  // so almost every frame tells a receiver something new. The decoder solves them by elimination.
  function blocksFor(seq, K, sess) {
    if (seq < K) return [seq];
    const r = rng(mix((seq ^ mix(sess)) >>> 0));
    if (K <= 192) {
      const out = [];
      for (let i = 0; i < K; i++) if (r() < 0.5) out.push(i);
      if (!out.length) out.push(Math.floor(r() * K));
      return out;
    }
    const set = new Set();
    while (set.size < 96) set.add(Math.floor(r() * K));
    return Array.from(set);
  }

  FTX.Encoder = function (bytes, blockSize) {
    this.bytes = bytes;
    this.B = blockSize;
    this.L = bytes.length;
    this.K = Math.max(1, Math.ceil(this.L / this.B));
    this.sess = randU32();
    this.crc = FTX.crc32(bytes);
    this.seq = 0;
    this.blocks = [];
    for (let i = 0; i < this.K; i++) {
      const b = new Uint8Array(this.B);
      b.set(bytes.subarray(i * this.B, Math.min(this.L, (i + 1) * this.B)));
      this.blocks.push(b);
    }
  };
  FTX.Encoder.prototype.frame = function (seq) {
    const f = new Uint8Array(HDR + this.B);
    f[0] = 0x46; f[1] = 1;
    putU32(f, 2, this.sess); putU32(f, 6, this.L);
    f[10] = this.B >>> 8; f[11] = this.B & 255;
    putU32(f, 12, seq >>> 0); putU32(f, 16, this.crc);
    const data = f.subarray(HDR);
    blocksFor(seq, this.K, this.sess).forEach(i => { const b = this.blocks[i]; for (let j = 0; j < this.B; j++) data[j] ^= b[j]; });
    return f;
  };
  FTX.Encoder.prototype.next = function () { return this.frame(this.seq++); };
  FTX.Encoder.prototype.nextText = function () { return FTX.toB64(this.next()); };

  FTX.Decoder = function () { this.reset(); };
  FTX.Decoder.prototype.reset = function () {
    this.sess = null; this.K = 0; this.known = null; this.nKnown = 0; this.pending = []; this.seen = new Set(); this.frames = 0; this._lastGE = 0;
  };
  // Add one scanned frame (base64 text or bytes). Returns {ok, got, need, done, bytes?, newSession}
  FTX.Decoder.prototype.add = function (frame) {
    let f;
    try { f = typeof frame === 'string' ? FTX.fromB64(frame) : frame; } catch (e) { return { ok: false }; }
    if (!f || f.length <= HDR || f[0] !== 0x46 || f[1] !== 1) return { ok: false };
    const sess = getU32(f, 2), L = getU32(f, 6), B = (f[10] << 8) | f[11], seq = getU32(f, 12), crc = getU32(f, 16);
    if (!B || f.length !== HDR + B) return { ok: false };
    let newSession = false;
    if (sess !== this.sess) {
      this.reset(); newSession = true;
      this.sess = sess; this.L = L; this.B = B; this.crc = crc;
      this.K = Math.max(1, Math.ceil(L / B));
      this.known = new Array(this.K).fill(null);
    }
    const res = () => ({ ok: true, got: this.nKnown, need: this.K, done: this.nKnown === this.K, newSession });
    if (this.seen.has(seq) || this.nKnown === this.K) return res();
    this.seen.add(seq); this.frames++;
    const idx = new Set(blocksFor(seq, this.K, sess));
    const data = f.slice(HDR);
    this._reduce(idx, data);
    if (idx.size === 1) this._solve(idx.values().next().value, data);
    else if (idx.size > 1) this.pending.push({ idx, data });
    // Peeling stalls near the end; once there are enough equations, solve the rest as a linear system.
    const unknown = this.K - this.nKnown;
    if (unknown && this.pending.length >= unknown && this.pending.length >= this._lastGE + Math.max(1, unknown >> 4)) this._eliminate();
    return res();
  };
  // Gaussian elimination over GF(2) on the pending equations (unknown blocks only).
  FTX.Decoder.prototype._eliminate = function () {
    this._lastGE = this.pending.length;
    const cols = [], pos = new Map();
    this.known.forEach((b, i) => { if (!b) { pos.set(i, cols.length); cols.push(i); } });
    const n = cols.length, W = (n + 31) >>> 5;
    const rows = this.pending.map(p => {
      const bits = new Uint32Array(W);
      p.idx.forEach(i => { const c = pos.get(i); bits[c >>> 5] |= 1 << (c & 31); });
      return { bits, data: p.data.slice() };
    });
    const pivotRow = new Array(n).fill(-1);
    let r = 0;
    for (let c = 0; c < n && r < rows.length; c++) {
      const w = c >>> 5, m = 1 << (c & 31);
      let k = r;
      while (k < rows.length && !(rows[k].bits[w] & m)) k++;
      if (k === rows.length) continue;
      const t = rows[k]; rows[k] = rows[r]; rows[r] = t;
      for (let j = 0; j < rows.length; j++) {
        if (j !== r && (rows[j].bits[w] & m)) {
          const a = rows[j], b = rows[r];
          for (let q = 0; q < W; q++) a.bits[q] ^= b.bits[q];
          for (let q = 0; q < a.data.length; q++) a.data[q] ^= b.data[q];
        }
      }
      pivotRow[c] = r++;
    }
    // A pivot row with no other bits left gives that block outright.
    let solved = 0;
    for (let c = 0; c < n; c++) {
      const pr = pivotRow[c]; if (pr < 0) continue;
      const bits = rows[pr].bits; let cnt = 0;
      for (let q = 0; q < W && cnt < 2; q++) { let v = bits[q]; while (v && cnt < 2) { v &= v - 1; cnt++; } }
      if (cnt === 1) { this._solve(cols[c], rows[pr].data); solved++; }
    }
    return solved;
  };
  FTX.Decoder.prototype._reduce = function (idx, data) {
    for (const i of Array.from(idx)) {
      const k = this.known[i];
      if (k) { for (let j = 0; j < data.length; j++) data[j] ^= k[j]; idx.delete(i); }
    }
  };
  FTX.Decoder.prototype._solve = function (i, data) {
    if (this.known[i]) return;
    this.known[i] = data; this.nKnown++;
    const queue = [i];
    while (queue.length) {
      const s = queue.pop(), sd = this.known[s];
      const keep = [];
      for (const p of this.pending) {
        if (p.idx.has(s)) { p.idx.delete(s); for (let j = 0; j < sd.length; j++) p.data[j] ^= sd[j]; }
        if (p.idx.size === 1) {
          const k = p.idx.values().next().value;
          if (!this.known[k]) { this.known[k] = p.data; this.nKnown++; queue.push(k); }
        } else if (p.idx.size > 1) keep.push(p);
      }
      this.pending = keep;
    }
  };
  FTX.Decoder.prototype.result = function () {
    if (this.nKnown !== this.K) return null;
    const out = new Uint8Array(this.K * this.B);
    this.known.forEach((b, i) => out.set(b, i * this.B));
    const bytes = out.subarray(0, this.L);
    if (FTX.crc32(bytes) !== this.crc) throw new Error('The scanned data didn’t check out. Scan again.');
    return bytes;
  };

  // ---------- QR display ----------
  // Sizes: bytes of data per frame. Bigger = fewer frames but denser codes.
  FTX.QR_SIZES = { easy: 150, normal: 300, fast: 520 };
  FTX.QRSender = function (canvas, bytes, opts) {
    opts = opts || {};
    this.canvas = canvas; this.bytes = bytes;
    this.fps = opts.fps || 6;
    this.onFrame = opts.onFrame || null;
    this.setSize(opts.size || 'normal');
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;';
    document.body.appendChild(holder);
    this.holder = holder;
    // QRCode from lib/qrcode.min.js builds the matrix; we draw it ourselves (crisp modules, quiet zone).
    this.qr = new QRCode(holder, { width: 64, height: 64, correctLevel: QRCode.CorrectLevel.L });
    this.timer = null;
  };
  FTX.QRSender.prototype.setSize = function (size) {
    // A new size is a new session: a receiver part way through starts over.
    this.size = FTX.QR_SIZES[size] ? size : 'normal';
    this.enc = new FTX.Encoder(this.bytes, FTX.QR_SIZES[this.size]);
  };
  FTX.QRSender.prototype.draw = function (text) {
    this.qr.makeCode(text);
    const m = this.qr._oQRCode, n = m.getModuleCount(), quiet = 3;
    const c = this.canvas, ctx = c.getContext('2d');
    const px = Math.max(2, Math.floor(Math.min(c.width, c.height) / (n + quiet * 2)));
    const size = px * (n + quiet * 2), off = Math.floor((c.width - size) / 2);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (m.isDark(r, q)) ctx.fillRect(off + (q + quiet) * px, off + (r + quiet) * px, px, px);
  };
  FTX.QRSender.prototype.step = function () {
    const seq = this.enc.seq;
    this.draw(this.enc.nextText());
    if (this.onFrame) this.onFrame(seq, this.enc.K);
  };
  FTX.QRSender.prototype.start = function () {
    this.stop();
    this.step();
    this.timer = setInterval(() => this.step(), Math.round(1000 / this.fps));
  };
  FTX.QRSender.prototype.stop = function () { if (this.timer) clearInterval(this.timer); this.timer = null; };
  FTX.QRSender.prototype.destroy = function () { this.stop(); if (this.holder) this.holder.remove(); this.holder = null; };
  // Rough seconds for a receiver to get everything (one clean pass + 10%).
  FTX.QRSender.prototype.estimateSeconds = function () { return Math.ceil(this.enc.K * 1.1 / this.fps); };

  // ---------- camera scanner ----------
  FTX.QRScanner = function (video, onText) {
    this.video = video; this.onText = onText; this.stream = null; this.running = false;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.detector = null;
  };
  FTX.QRScanner.prototype.start = async function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser can’t use the camera here.');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    const v = this.video;
    v.setAttribute('playsinline', ''); v.muted = true;
    v.srcObject = this.stream;
    await v.play();
    if ('BarcodeDetector' in root) {
      try {
        const fmts = await root.BarcodeDetector.getSupportedFormats();
        if (fmts.indexOf('qr_code') >= 0) this.detector = new root.BarcodeDetector({ formats: ['qr_code'] });
      } catch (e) { this.detector = null; }
    }
    this.running = true;
    this._loop();
  };
  FTX.QRScanner.prototype._loop = async function () {
    while (this.running) {
      const v = this.video;
      if (v.readyState >= 2 && v.videoWidth) {
        try {
          let text = null;
          if (this.detector) {
            const codes = await this.detector.detect(v);
            if (codes && codes.length) text = codes[0].rawValue;
          } else if (root.jsQR) {
            const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
            const w = Math.round(v.videoWidth * scale), h = Math.round(v.videoHeight * scale);
            if (this.canvas.width !== w) this.canvas.width = w;
            if (this.canvas.height !== h) this.canvas.height = h;
            this.ctx.drawImage(v, 0, 0, w, h);
            const img = this.ctx.getImageData(0, 0, w, h);
            const r = root.jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
            if (r) text = r.data;
          }
          if (text && this.running) this.onText(text);
        } catch (e) { /* keep scanning */ }
      }
      await new Promise(r => setTimeout(r, this.detector ? 30 : 10));
    }
  };
  FTX.QRScanner.prototype.stop = function () {
    this.running = false;
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    try { this.video.srcObject = null; } catch (e) { /* ignore */ }
  };

  // ---------- relay (ntfy.sh) ----------
  FTX.RELAY = 'https://ntfy.sh';
  FTX.RELAY_HOURS = 3;
  const SALT = 'fieldtools-relay-v1|';
  function hex(buf) { return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join(''); }
  async function relayKeys(code) {
    const enc = new TextEncoder();
    const h = hex(await crypto.subtle.digest('SHA-256', enc.encode(SALT + code)));
    const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: enc.encode(SALT + h.slice(32, 48)), iterations: 150000, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { topic: 'ftx' + h.slice(0, 29), key };
  }
  function withTimeout(ms) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms);
    return { signal: c.signal, done: () => clearTimeout(t) };
  }
  FTX.relayAvailable = function () { return !!(root.crypto && crypto.subtle && root.fetch); };
  // Store the packed bytes for `code`. Resolves when the relay has them.
  FTX.relayPut = async function (code, bytes) {
    const { topic, key } = await relayKeys(code);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
    const body = concat([new TextEncoder().encode('FTR1'), iv, ct]);
    const t = withTimeout(Math.max(30000, body.length / 100));   // a big package gets longer (100 KB a second)
    try {
      // POST with an untyped Blob is a "simple" request: no CORS preflight.
      const res = await fetch(FTX.RELAY + '/' + topic + '?filename=fieldtools.bin', { method: 'POST', body: new Blob([body]), signal: t.signal, cache: 'no-store' });
      if (!res.ok) { const e = new Error('Relay said ' + res.status); e.status = res.status; throw e; }
      return true;
    } finally { t.done(); }
  };
  // Fetch the bytes stored for `code`. Resolves null when there's nothing under that code.
  FTX.relayGet = async function (code) {
    const { topic, key } = await relayKeys(code);
    const t = withTimeout(120000);
    let blob;
    try {
      const res = await fetch(FTX.RELAY + '/' + topic + '/json?poll=1&since=all', { signal: t.signal, cache: 'no-store' });
      if (!res.ok) throw new Error('Relay said ' + res.status);
      const lines = (await res.text()).split('\n').filter(Boolean);
      let att = null;
      lines.forEach(l => { try { const m = JSON.parse(l); if (m.attachment && m.attachment.url) att = m.attachment; } catch (e) { /* skip */ } });
      if (!att) return null;
      if (att.expires && att.expires * 1000 < Date.now()) { const e = new Error('That code has expired (codes last ' + FTX.RELAY_HOURS + ' hours). Send again.'); e.expired = true; throw e; }
      const r2 = await fetch(att.url, { signal: t.signal, cache: 'no-store' });
      if (!r2.ok) throw new Error('Relay said ' + r2.status);
      blob = new Uint8Array(await r2.arrayBuffer());
    } finally { t.done(); }
    if (blob.length < 17 || new TextDecoder().decode(blob.subarray(0, 4)) !== 'FTR1') throw new Error('Unexpected data from the relay');
    try {
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.subarray(4, 16) }, key, blob.subarray(16)));
    } catch (e) { throw new Error('Could not unlock the data. Check the code.'); }
  };

  // ---------- network check ----------
  async function reach(url, ms) {
    const t = withTimeout(ms || 8000);
    const t0 = Date.now();
    try { await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: t.signal }); return { ok: true, ms: Date.now() - t0 }; }
    catch (e) { return { ok: false, timeout: e && e.name === 'AbortError' }; }
    finally { t.done(); }
  }
  function stunCheck(ms) {
    return new Promise(resolve => {
      if (typeof RTCPeerConnection === 'undefined') { resolve({ ok: false, unsupported: true }); return; }
      let pc, done = false;
      const finish = r => { if (done) return; done = true; try { pc.close(); } catch (e) { /* ignore */ } resolve(r); };
      try {
        pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] });
        pc.createDataChannel('x');
        pc.onicecandidate = e => {
          if (!e.candidate) { finish({ ok: false }); return; }
          if (/ typ srflx /.test(e.candidate.candidate)) finish({ ok: true });
        };
        pc.createOffer().then(o => pc.setLocalDescription(o)).catch(() => finish({ ok: false }));
        setTimeout(() => finish({ ok: false, timeout: true }), ms || 6000);
      } catch (e) { finish({ ok: false }); }
    });
  }
  // Resolves { online, relay, peer, direct } with {ok} each.
  FTX.checkNetwork = async function () {
    const [relay, peer, direct] = await Promise.all([
      reach(FTX.RELAY + '/v1/health'),
      reach('https://0.peerjs.com/peerjs/id?ts=' + Date.now()),
      stunCheck(),
    ]);
    return { online: navigator.onLine !== false, relay, peer, direct };
  };

  // Codes: no 0/O, 1/I/L.
  FTX.CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  FTX.newCode = function (n) {
    const a = new Uint32Array(n || 6); crypto.getRandomValues(a);
    return Array.from(a, v => FTX.CODE_CHARS[v % FTX.CODE_CHARS.length]).join('');
  };

  root.FTX = FTX;
})(typeof self !== 'undefined' ? self : this);
