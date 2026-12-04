"""Beta Transfer: Phone to Phone (animated QR), Copy / Paste Text, and Send Code through the relay.

The camera, the real relay (ntfy.sh) and PeerJS can't be reached from a headless test, so:
- QR: the sender's canvas frames are read back with the bundled jsQR and fed to the scanner's decoder,
  some frames dropped, the way a phone camera misses them.
- Relay: requests to ntfy.sh are answered by a small fake that stores what was posted.
"""
import json, re
from conftest import open_beta_with_sample


def _to_send_step2(pg):
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/transfer.html')
    pg.wait_for_selector('#sendTreeWrap .tree-project[data-pid="beta_test"] .tree-cat')
    pg.click('#startSendBtn')
    pg.wait_for_selector('#sendStep2.show')
    assert 'project' in pg.inner_text('#sendSummary')


def _sample_ids(pkg):
    pd = next(p for p in pkg['projects'] if p['project']['id'] == 'beta_test')
    return sorted(c['id'] for c in pd['controlPoints']), len(pd['alignments'])


def test_fountain_code_rebuilds_with_missed_frames(new_page):
    pg = new_page()
    pg.goto(pg.base + 'beta/transfer.html')
    res = pg.evaluate("""() => {
        const out = [];
        for (const [L, B, drop, skip] of [[1, 300, 0, 0], [5000, 300, 0.3, 0], [60000, 300, 0.25, 50], [90000, 150, 0.2, 0]]) {
            const bytes = new Uint8Array(L).map((_, i) => (i * 131 + (i >> 7)) & 255);
            const enc = new FTX.Encoder(bytes, B), dec = new FTX.Decoder();
            for (let i = 0; i < skip; i++) enc.next();          // receiver starts late
            let shown = 0, r;
            let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
            do { const f = enc.nextText(); shown++; if (rnd() < drop) continue; r = dec.add(f); } while (!r.done && shown < enc.K * 5);
            const got = dec.result();
            out.push({ K: enc.K, shown, ok: !!got && got.length === L && got.every((v, i) => v === bytes[i]) });
        }
        return out;
    }""")
    for r in res:
        assert r['ok'], res
        # Missed frames cost little: never more than about 1.7x the pieces at 30% loss
        assert r['shown'] <= max(3, r['K'] * 1.7 + 10), res


def test_qr_movie_scans_into_the_import_list(new_page):
    pg = new_page()
    _to_send_step2(pg)
    pg.click('#showQRBtn')
    pg.wait_for_selector('#sendStepQR.show')
    assert 'piece' in pg.inner_text('#qrMeta')
    pg.evaluate("qrSender.stop()")   # the test drives the frames itself
    pg.add_script_tag(url=pg.base + 'beta/lib/jsQR.js')
    result = pg.evaluate("""async () => {
        const c = document.getElementById('qrCanvas'), ctx = c.getContext('2d');
        const dec = new FTX.Decoder();
        let frames = 0, r = { done: false };
        while (!r.done && frames < 400) {
            qrSender.step(); frames++;
            if (frames % 4 === 0) continue;               // the camera misses some
            const img = ctx.getImageData(0, 0, c.width, c.height);
            const q = jsQR(img.data, c.width, c.height);
            if (!q) return { error: 'jsQR could not read frame ' + frames };
            r = dec.add(q.data);
        }
        const pkg = await FTX.unpack(dec.result());
        return { frames, K: qrSender.enc.K, pkg, sent: sendExportPkg };
    }""")
    assert 'error' not in result, result.get('error')
    assert _sample_ids(result['pkg']) == _sample_ids(result['sent'])
    # Size buttons change the frame size and remember it
    pg.click('#qrSizeSeg button[data-size="easy"]')
    assert pg.evaluate("qrSender.enc.B") == 150
    assert pg.evaluate("localStorage.getItem('ft_qr_size')") == 'easy'
    pg.click('#sendStepQR button:has-text("Stop")')
    pg.wait_for_selector('#sendStep2.show')
    assert pg.evaluate("qrSender") is None

    # The receiving side: feeding scanned frames opens the import list
    pg.click('#receiveTab')
    frames = pg.evaluate("""() => { const e = new FTX.Encoder(sendPacked, 300); return Array.from({ length: e.K + 3 }, () => e.nextText()); }""")
    pg.evaluate("scanDecoder = new FTX.Decoder(); showRecvStep('recvStepScan')")
    pg.evaluate("onScanText('not a field tools code')")
    assert 'isn' in pg.inner_text('#scanMsg')
    for f in frames:
        pg.evaluate("t => onScanText(t)", f)
        if pg.is_visible('#recvStep3'):
            break
    pg.wait_for_selector('#recvStep3.show')
    assert pg.locator('#recvTreeWrap .tree-project[data-pid="beta_test"]').count() == 1


def test_copy_and_paste_text(new_page):
    pg = new_page()
    _to_send_step2(pg)
    pg.click('#sendStep2 button:has-text("Copy as Text")')
    text = pg.input_value('#sendTextBox')
    assert text.startswith('FTX1.') and text.endswith('.') and len(text) > 100
    sent = pg.evaluate("sendExportPkg")
    pg.click('#receiveTab')
    pg.click('#recvStep1 button:has-text("Paste Text")')
    # An email adds line breaks and a sign-off; still opens
    wrapped = 'Here you go:\n' + '\n'.join(text[i:i + 76] for i in range(0, len(text), 76)) + '\n\nThanks'
    pg.fill('#recvTextBox', wrapped)
    pg.click('#pasteBox button')
    pg.wait_for_selector('#recvStep3.show')
    assert pg.locator('#recvTreeWrap .tree-project[data-pid="beta_test"]').count() == 1
    assert _sample_ids(pg.evaluate("recvReceivedPkg")) == _sample_ids(sent)
    # Junk gives a message, not an error
    pg.evaluate("resetRecv()")
    assert pg.is_visible('#recvTextBox')
    pg.fill('#recvTextBox', 'hello')
    pg.click('#pasteBox button')
    assert 'Couldn' in pg.inner_text('#recvFileMsg')
    pg.fill('#recvTextBox', text[:len(text) // 2])          # cut off
    pg.click('#pasteBox button')
    assert 'cut off' in pg.inner_text('#recvFileMsg')


def test_send_code_through_relay(new_page):
    store = {}   # topic -> body bytes

    def fake_ntfy(route):
        req = route.request
        cors = {'Access-Control-Allow-Origin': '*'}
        m = re.match(r'https://ntfy\.sh/(ftx[0-9a-f]+)(/json)?', req.url)
        fm = re.match(r'https://ntfy\.sh/file/(ftx[0-9a-f]+)\.bin', req.url)
        if req.method == 'POST' and m and not m.group(2):
            assert 'filename=' in req.url
            store[m.group(1)] = req.post_data_buffer
            return route.fulfill(status=200, headers=cors, body=json.dumps({'id': 'x', 'event': 'message'}))
        if req.method == 'GET' and m and m.group(2):
            t = m.group(1)
            line = json.dumps({'event': 'message', 'attachment': {'name': 'fieldtools.bin', 'url': f'https://ntfy.sh/file/{t}.bin', 'expires': 4102444800}}) if t in store else ''
            return route.fulfill(status=200, headers=cors, body=line)
        if fm and fm.group(1) in store:
            return route.fulfill(status=200, headers=cors, body=store[fm.group(1)])
        return route.fulfill(status=404, headers=cors, body='')

    pg = new_page()
    pg.route('https://ntfy.sh/**', fake_ntfy)
    pg.allow_errors = True   # PeerJS can't reach its server in the test
    _to_send_step2(pg)
    pg.click('#getCodeBtn')
    code = pg.inner_text('#sendCodeDisplay').strip()
    assert re.fullmatch(r'[A-Z2-9]{6}', code)
    pg.wait_for_selector('#pathRelay.ok', timeout=15000)
    assert len(store) == 1
    body = next(iter(store.values()))
    assert body[:4] == b'FTR1'
    assert b'beta_test' not in body and b'Beta Sample' not in body   # encrypted
    sent = pg.evaluate("sendExportPkg")

    # Receiver (fresh context = another phone) enters the code
    rx = new_page()
    rx.route('https://ntfy.sh/**', fake_ntfy)
    open_beta_with_sample(rx)   # first visit seeds the sample project (and reloads); wait for that
    rx.goto(rx.base + 'beta/transfer.html')
    rx.click('#receiveTab')
    rx.fill('#recvCodeInput', code.lower())
    rx.click('#recvStep1 button:has-text("Connect")')
    rx.wait_for_selector('#recvStep3.show', timeout=20000)
    assert _sample_ids(rx.evaluate("recvReceivedPkg")) == _sample_ids(sent)
    rx.click('#recvImportBtn')
    rx.wait_for_selector('#recvStep4.show')
    assert 'added' in rx.inner_text('#recvDoneMsg')

    # A wrong code: nothing on the relay, no PeerJS server -> a plain message back on step 1
    rx.allow_errors = True
    rx.goto(rx.base + 'beta/transfer.html')
    rx.click('#receiveTab')
    rx.fill('#recvCodeInput', 'ZZZZZZ')
    rx.click('#recvStep1 button:has-text("Connect")')
    rx.wait_for_selector('#recvStep1.show', timeout=25000)
    assert rx.inner_text('#recvStep1Msg').strip()


def test_wifi_check_reports_each_path(new_page):
    pg = new_page()
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/transfer.html')
    pg.click('#netCheckBtn')
    pg.wait_for_function("document.getElementById('netSummary').textContent.length > 0", timeout=20000)
    # The test browser can't reach anything outside, like a locked-down WiFi
    assert 'Blocked' in pg.inner_text('#netRelay')
    assert 'QR' in pg.inner_text('#netSummary')


def test_main_transfer_qr_and_text(new_page):
    """Main's Transfer (promoted from Beta) works on its own data: QR frames and pasted text both open."""
    pg = new_page()
    pg.goto(pg.base + 'transfer.html')
    pg.evaluate("ftSaveProject({ id: 'mp', contractNo: '3999', name: 'Main Test', created: '2026-12-01' })")
    pg.evaluate("ftSaveControlPoint({ id: 'mc1', projectId: 'mp', name: 'CP 1', n: 1, e: 2, z: 3 })")
    pg.reload()
    pg.wait_for_selector('#sendTreeWrap .tree-project[data-pid="mp"] .tree-cat')
    pg.click('#startSendBtn')
    pg.wait_for_selector('#sendStep2.show')
    pg.click('#showQRBtn')
    pg.wait_for_selector('#sendStepQR.show')
    pg.evaluate("qrSender.stop()")
    pg.add_script_tag(url=pg.base + 'lib/jsQR.js')
    ok = pg.evaluate("""async () => {
        const c = document.getElementById('qrCanvas'), ctx = c.getContext('2d'), dec = new FTX.Decoder();
        let r = { done: false }, n = 0;
        while (!r.done && n++ < 100) { qrSender.step(); const q = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height); if (q) r = dec.add(q.data); }
        const pkg = await FTX.unpack(dec.result());
        return pkg.projects[0].controlPoints[0].name;
    }""")
    assert ok == 'CP 1'
    pg.click('#sendStepQR button:has-text("Stop")')
    pg.click('#sendStep2 button:has-text("Copy as Text")')
    text = pg.input_value('#sendTextBox')
    pg.click('#receiveTab')
    pg.click('#recvStep1 button:has-text("Paste Text")')
    pg.fill('#recvTextBox', text)
    pg.click('#pasteBox button')
    pg.wait_for_selector('#recvStep3.show')
    pg.click('#recvImportBtn')
    pg.wait_for_selector('#recvStep4.show')
    assert 'already up to date' in pg.inner_text('#recvDoneMsg')
