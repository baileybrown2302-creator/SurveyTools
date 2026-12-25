// FTFull: the full backup, one .zip with everything in the app on this device, pictures included (Project Manager > Full backup).
//
// FTFull.make(onStatus)            -> { blob, counts }   the zip: backup.json (ftBackupEverything's format plus stationPhotos) and the pictures
// FTFull.isZip(file) / open(file)  -> the package for ftImportSelected / ftRestoreOther / restorePhotos; pictures are read one at a time
// FTFull.restorePhotos(list, onStatus)   Station Photos back into their database -> counts like ftImportSelected
// FTFull.summary(counts), size(bytes)    words for the screen
//
// Pictures are stored as they are (no compression, never all in memory: a phone can hold gigabytes of them), each with its checksum,
// which is compared again on restore. Zips over 4 GB are not written. Needs db.js and lib/alignments.js.
(function (root) {
  'use strict';
  const MAX = 0xFFFFFFFF, DAY0 = 0x21;   // DAY0: 1980-01-01, the zip format's empty date
  const TABLE = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc32 = u8 => { let c = -1; for (let i = 0; i < u8.length; i++) c = TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const bytes = async blob => new Uint8Array(await blob.arrayBuffer());

  // Fixed part of a local (30 bytes) or central (46 bytes) header, followed by the name
  function header(e, central) {
    const at = central ? 2 : 0, h = new Uint8Array((central ? 46 : 30) + e.name.length), v = new DataView(h.buffer);
    v.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);
    if (central) v.setUint16(4, 20, true);
    v.setUint16(4 + at, 20, true); v.setUint16(6 + at, 0x800, true); v.setUint16(12 + at, DAY0, true);   // 0x800: names are UTF-8
    v.setUint32(14 + at, e.crc, true); v.setUint32(18 + at, e.size, true); v.setUint32(22 + at, e.size, true); v.setUint16(26 + at, e.name.length, true);
    if (central) v.setUint32(42, e.offset, true);
    h.set(e.name, central ? 46 : 30);
    return h;
  }
  function zipWriter() {
    const parts = [], entries = [], names = new Set();
    let offset = 0;
    return {
      async add(path, blob) {
        const dot = path.lastIndexOf('.'), [stem, ext] = dot > path.lastIndexOf('/') ? [path.slice(0, dot), path.slice(dot)] : [path, ''];
        for (let i = 2; names.has(path.toLowerCase()); i++) path = `${stem}_${i}${ext}`;
        names.add(path.toLowerCase());
        const e = { name: new TextEncoder().encode(path), size: blob.size, crc: crc32(await bytes(blob)), offset }, h = header(e, false);
        offset += h.length + e.size;
        if (offset > MAX - 1e7 || entries.length >= 65000) throw new Error('there is more than 4 GB of photos. In Station Photos, share the older ones to your phone, then use Free up space, and try again.');
        parts.push(h, blob); entries.push(e);
        return path;
      },
      finish() {
        const dir = entries.map(e => header(e, true)), size = dir.reduce((n, h) => n + h.length, 0), end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
        end.setUint32(12, size, true); end.setUint32(16, offset, true);
        return new Blob([...parts, ...dir, end.buffer], { type: 'application/zip' });
      },
    };
  }
  const BAD = 'this file is incomplete or was changed. Use the original file, not one that was unzipped and zipped again.';
  // -> Map: path -> () => Uint8Array (checked)
  async function readZip(file) {
    const end = file.size >= 22 && new DataView(await file.slice(file.size - 22).arrayBuffer());
    if (!end || end.getUint32(0, true) !== 0x06054b50) throw new Error(BAD);
    const start = end.getUint32(16, true), dir = await bytes(file.slice(start, start + end.getUint32(12, true))), v = new DataView(dir.buffer), files = new Map();
    for (let p = 0, i = 0; i < end.getUint16(10, true); i++) {
      if (p + 46 > dir.length || v.getUint32(p, true) !== 0x02014b50 || v.getUint16(p + 10, true)) throw new Error(BAD);   // 10: compression, always 0 here
      const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true), n = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true) + 30 + n;
      files.set(new TextDecoder().decode(dir.subarray(p + 46, p + 46 + n)), async () => {
        const u8 = await bytes(file.slice(at, at + size));
        if (u8.length !== size || crc32(u8) !== crc) throw new Error(BAD);
        return u8;
      });
      p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return files;
  }

  const EXT = { 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic' };
  const safe = s => String(s).replace(/[^\w .+()-]+/g, '_');
  async function make(onStatus = () => {}) {
    const zip = zipWriter(), counts = { projects: 0, stationPhotos: 0, pictures: 0 };
    onStatus('Preparing projects\u2026');
    const putPicture = async (blob, path) => {
      onStatus(`Preparing pictures: ${++counts.pictures}\u2026`);
      const [folder, name] = path.split('/');
      return zip.add(folder + '/' + safe(name) + (EXT[blob.type] || '.jpg'), blob);
    };
    const pkg = await root.ftBackupEverything({ schedulePhotos: true, planSheets: true, putPicture });
    counts.projects = pkg.projects.length;
    pkg.stationPhotos = [];
    const all = await FTAlign.apGetAll('photos');
    for (const rec of all) {
      onStatus(`Preparing Station Photos: ${++counts.stationPhotos} of ${all.length}\u2026`);
      const out = { rec, files: {} }, name = safe(rec.fileName || rec.id).replace(/\.jpe?g$/i, '') + '.jpg';
      for (const [kind, folder] of [['stamp', 'station-photos/'], ['orig', 'station-photos/originals/']]) {
        const blob = await FTAlign.apGet('blobs', rec.id + ':' + kind);
        if (blob) out.files[kind] = { type: blob.type, file: await zip.add(folder + name, blob) };
      }
      pkg.stationPhotos.push(out);
    }
    await zip.add('backup.json', new Blob([JSON.stringify(pkg)], { type: 'application/json' }));
    return { blob: zip.finish(), counts };
  }
  async function isZip(file) { const u = await bytes(file.slice(0, 4)); return u[0] === 0x50 && u[1] === 0x4b; }
  async function open(file) {
    const files = await readZip(file), json = files.get('backup.json');
    if (!json) throw new Error('this zip is not a Field Tools full backup.');
    const pkg = JSON.parse(new TextDecoder().decode(await json()));
    const link = p => { p.load = async () => { const f = files.get(p.file); if (!f) throw new Error(BAD); return new Blob([await f()], { type: p.type || 'image/jpeg' }); }; };
    for (const pd of pkg.projects || []) {
      [...(pd.schedulePhotos || []), ...(pd.structPhotos || [])].forEach(link);
      ((pd.planSheets && pd.planSheets.sheets) || []).forEach(s => link(s.pic));
    }
    for (const p of pkg.stationPhotos || []) Object.values(p.files).forEach(link);
    return pkg;
  }
  // A photo already here stays as it is, unless only its log entry is here and the file has the picture
  async function restorePhotos(list, onStatus = () => {}) {
    const n = { added: 0, updated: 0, same: 0, kept: 0 };
    for (let i = 0; i < list.length; i++) {
      onStatus(`Photo ${i + 1} of ${list.length}\u2026`);
      const { rec, files } = list[i], have = await FTAlign.apGet('photos', rec.id);
      if (have && !(have.stored === false && files.stamp)) { n.same++; continue; }
      for (const kind in files) await FTAlign.apPut('blobs', await files[kind].load(), rec.id + ':' + kind);
      await FTAlign.apPut('photos', rec);   // last, so a restore that stops halfway picks this photo up again
      n[have ? 'updated' : 'added']++;
    }
    return { projectId: null, ...n, skipped: n.same + n.kept };
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const summary = c => `${plural(c.projects, 'project')}, ${plural(c.stationPhotos, 'Station Photo')}, ${plural(c.pictures, 'other picture')}`;
  const size = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(0.1, b / 1e6).toFixed(1) + ' MB';
  root.FTFull = { make, isZip, open, restorePhotos, summary, size };
})(window);
