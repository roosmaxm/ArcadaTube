/*
 * Testar uppladdningen i bitar mot den lokala PHP-servern.
 *
 *   php -S localhost:8000 router.php        (i projektroten, i ett eget fönster)
 *   node tools/test-uppladdning.mjs
 *
 * Testet laddar upp en demovideo i små bitar, pausar mitt i, fortsätter och
 * kontrollerar att föreläsningen går att spela upp. Det prövar också att
 * servern avvisar fel position, fel filtyp och en fil som bara låtsas vara
 * MP4, och att miniatyren sparas men en falsk miniatyr avvisas. Allt som
 * testet laddar upp tas bort efteråt.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cancelUpload, uploadVideo } from '../app/src/upload.js';

// Webbläsarens localStorage, där klienten minns påbörjade uppladdningar
const store = new Map();
globalThis.localStorage = {
  getItem: k => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k)
};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = process.env.SERVER || 'http://localhost:8000';
const API = `${SERVER}/api`;
const UPLOADS_FILE = path.join(ROOT, 'api/data/uploads.json');
const before = fs.existsSync(UPLOADS_FILE) ? fs.readFileSync(UPLOADS_FILE) : null;
const created = [];

const video = fs.readFileSync(path.join(ROOT, 'testdata/media/v1.mp4'));
const newFile = (name = 'test-forelasning.mp4', data = video) => new File([data], name, { type: 'video/mp4', lastModified: Date.now() + created.length });
const meta = { title: 'Testföreläsning', courseId: 'c1', week: 6, description: 'Skapad av testet', status: 'publicerad', duration: 2297 };
const CHUNK = 256 * 1024;

async function step(name, fn) {
  try { await fn(); console.log(`ok    ${name}`); }
  catch (err) { console.log(`FEL   ${name}\n      ${err.message}`); process.exitCode = 1; }
}

try {
  const file = newFile();
  let lecture;

  await step('pausar mitt i och fortsätter där den slutade', async () => {
    const pause = new AbortController();
    let pausedAt = 0;
    await assert.rejects(
      uploadVideo(file, meta, {
        api: API, chunkSize: CHUNK, signal: pause.signal,
        onProgress: p => { pausedAt = p.received; if (p.received >= 2 * CHUNK) pause.abort(); }
      }),
      { name: 'AbortError' }
    );
    assert.ok(pausedAt > 0 && pausedAt < file.size, `pausad vid ${pausedAt} av ${file.size} byte`);

    const first = [];
    lecture = await uploadVideo(file, meta, { api: API, chunkSize: CHUNK, onProgress: p => first.push(p) });
    created.push(lecture);
    assert.equal(first[0].resumed, true, 'klienten fortsätter en tidigare uppladdning');
    assert.equal(first[0].received, pausedAt, 'den fortsätter från samma position');
    assert.equal(first.at(-1).received, file.size);
  });

  await step('föreläsningen finns i kursens spellista och går att spela', async () => {
    const course = await (await fetch(`${API}/course.php?id=c1`)).json();
    const item = course.playlist.find(l => l.id === lecture.id);
    assert.ok(item, 'finns i spellistan');
    assert.equal(item.title, meta.title);
    // Uppladdarens namn kommer från inloggningen (lokalt ett fast namn)
    const me = await (await fetch(`${API}/me.php`)).json();
    assert.equal(item.uploader, me.name, 'uppladdaren är den inloggade användaren');
    const res = await fetch(new URL(item.src, SERVER), { headers: { Range: 'bytes=0-99' } });
    assert.equal(res.status, 206, 'servern svarar med 206 Partial Content');
    assert.equal(Buffer.from(await res.arrayBuffer()).subarray(4, 8).toString(), 'ftyp');
  });

  await step('utkast skickas inte ut till studenter', async () => {
    const draft = await uploadVideo(newFile(), { ...meta, status: 'utkast' }, { api: API });
    created.push(draft);
    const course = await (await fetch(`${API}/course.php?id=c1`)).json();
    assert.ok(!course.playlist.some(l => l.id === draft.id));
  });

  await step('miniatyren sparas bredvid videon och finns i spellistan', async () => {
    const thumbnail = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(ROOT, 'testdata/media/v1.jpg')).toString('base64');
    const withThumb = await uploadVideo(newFile(), { ...meta, thumbnail }, { api: API });
    created.push(withThumb);
    const course = await (await fetch(`${API}/course.php?id=c1`)).json();
    const item = course.playlist.find(l => l.id === withThumb.id);
    assert.ok(item.thumbnail?.endsWith('.jpg'), `miniatyr: ${item.thumbnail}`);
    assert.equal(path.basename(item.thumbnail, '.jpg'), path.basename(item.src, '.mp4'), 'samma slumpade namn som videon');
    const res = await fetch(new URL(item.thumbnail, SERVER));
    assert.equal(res.status, 200);
    assert.deepEqual([...Buffer.from(await res.arrayBuffer()).subarray(0, 3)], [0xff, 0xd8, 0xff], 'filen är en JPEG');
    const plain = course.playlist.find(l => l.id === lecture.id);
    assert.equal(plain.thumbnail, null, 'utan miniatyr blir fältet null');
  });

  await step('en miniatyr som inte är JPEG avvisas innan något laddas upp', async () => {
    const fake = 'data:image/jpeg;base64,' + Buffer.from('<?php echo "hej"; ?>').toString('base64');
    await assert.rejects(uploadVideo(newFile(), { ...meta, thumbnail: fake }, { api: API }), { status: 422, code: 'invalid' });
  });

  await step('fel position ger 409 och serverns position', async () => {
    const res = await fetch(`${API}/upload.php`, { method: 'POST', body: JSON.stringify({ ...meta, fileName: 'a.mp4', size: video.length }) });
    const { id } = await res.json();
    const wrong = await fetch(`${API}/upload.php?id=${id}&offset=999`, { method: 'POST', body: new Uint8Array(10) });
    assert.equal(wrong.status, 409);
    assert.equal((await wrong.json()).received, 0);
    await fetch(`${API}/upload.php?id=${id}`, { method: 'DELETE' });
  });

  await step('fel filtyp avvisas innan något laddas upp', async () => {
    await assert.rejects(uploadVideo(newFile('virus.php'), meta, { api: API }), { status: 415, code: 'type' });
  });

  await step('en fil som bara heter .mp4 avvisas när den är uppladdad', async () => {
    const fake = newFile('falsk.mp4', Buffer.from('<?php echo "hej"; ?>'));
    await assert.rejects(uploadVideo(fake, meta, { api: API }), { status: 415, code: 'type' });
  });

  await step('ofullständiga uppgifter avvisas', async () => {
    await assert.rejects(uploadVideo(newFile(), { ...meta, title: ' ', courseId: 'finns-inte' }, { api: API }), { status: 422, code: 'invalid' });
  });

  await step('en avbruten uppladdning tas bort från servern', async () => {
    const f = newFile('avbryts.mp4');
    const pause = new AbortController();
    await assert.rejects(uploadVideo(f, meta, {
      api: API, chunkSize: CHUNK, signal: pause.signal, onProgress: p => { if (p.received > 0) pause.abort(); }
    }), { name: 'AbortError' });
    const id = [...store.values()].at(-1);
    assert.equal((await fetch(`${API}/upload.php?id=${id}`)).status, 200, 'finns på servern innan');
    await cancelUpload(f, { api: API });
    assert.equal((await fetch(`${API}/upload.php?id=${id}`)).status, 404, 'borta efteråt');
  });
} finally {
  // Städar: återställer uploads.json och tar bort testets videofiler och miniatyrer
  if (fs.existsSync(UPLOADS_FILE)) {
    const list = JSON.parse(fs.readFileSync(UPLOADS_FILE, 'utf8'));
    for (const l of created) {
      const saved = list.find(x => x.id === l.id);
      for (const file of [saved?.media, saved?.thumb]) if (file) fs.rmSync(path.join(ROOT, file), { force: true });
    }
  }
  if (before) fs.writeFileSync(UPLOADS_FILE, before);
  else fs.rmSync(UPLOADS_FILE, { force: true });
}
