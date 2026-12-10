/*
 * Testar att läraren kan redigera och ta bort föreläsningar och kurser: först
 * API:t direkt och sedan gränssnittet i Chrome headless. Kräver samma servrar
 * som test-gransnitt.mjs.
 *
 *   node tools/test-gransnitt-redigera.mjs
 *
 * Miljövariabler: BASE (appens adress), SERVER (PHP-serverns adress) och
 * CHROME (sökväg till Chrome). Testet återställer api/data/uploads.json och
 * courses.json efteråt och tar bort de videor som det har laddat upp.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { uploadVideo } from '../app/src/upload.js';
import { setUserData, withUserData } from './anvandardata.mjs';

// Webbläsarens localStorage, där uppladdningsklienten minns påbörjade uppladdningar
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..') + '/';
const BASE = process.env.BASE || 'http://localhost:5173/';
const API = (process.env.SERVER || 'http://localhost:8000') + '/api';
const UPLOADS = ROOT + 'api/data/uploads.json';
const COURSES = ROOT + 'api/data/courses.json';
const backup = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const before = { [UPLOADS]: backup(UPLOADS), [COURSES]: backup(COURSES) };
const results = [];
const check = (name, ok, extra = '') => results.push([ok ? 'OK  ' : 'FAIL', name, extra]);
const media = [];

const video = fs.readFileSync(ROOT + 'testdata/media/v1.mp4');
let n = 0;
async function upload(title, courseId) {
  const file = new File([video], `${title}.mp4`, { type: 'video/mp4', lastModified: Date.now() + n++ });
  const lecture = await uploadVideo(file, { title, courseId, week: 1, description: '', status: 'publicerad', duration: 10 }, { api: API });
  media.push(mediaOf(lecture.id));
  return lecture;
}
const mediaOf = id => JSON.parse(fs.readFileSync(UPLOADS, 'utf8')).find(l => l.id === id)?.media;
const exists = file => !!file && fs.existsSync(ROOT + file);
async function call(method, url, body) {
  const res = await fetch(`${API}/${url}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const lectureBody = (courseId, extra) => ({ title: 'Ny titel', courseId, week: 3, description: 'Ändrad', status: 'utkast', ...extra });

try {
  // ---------- API: föreläsningar ----------
  const me = (await call('GET', 'me.php')).body;
  const course = (await call('POST', 'courses.php', { name: 'Redigeringstest', code: 'RED-1', color: '#3b5bdb' })).body;
  const lecture = await upload('Redigera mig', course.id);

  const put = await call('PUT', `lecture.php?id=${lecture.id}`, lectureBody(course.id));
  check('API: föreläsningen ändras (200)', put.status === 200 && put.body.status === 'utkast', JSON.stringify(put.body));
  const changed = (await call('GET', `course.php?id=${course.id}&utkast=1`)).body.playlist.find(l => l.id === lecture.id);
  check('API: ändringen syns i spellistan', changed?.title === 'Ny titel' && changed.week === 3 && changed.description === 'Ändrad' && changed.editable === true, JSON.stringify(changed));
  check('API: tom titel ger 422', (await call('PUT', `lecture.php?id=${lecture.id}`, lectureBody(course.id, { title: ' ' }))).status === 422);
  const seedPut = await call('PUT', 'lecture.php?id=v1', lectureBody('c1'));
  check('API: testdatans föreläsning går inte att ändra (403 readonly)', seedPut.status === 403 && seedPut.body.code === 'readonly');
  check('API: testdatans föreläsning går inte att ta bort', (await call('DELETE', 'lecture.php?id=v1')).status === 403);
  check('API: okänd föreläsning ger 404', (await call('PUT', 'lecture.php?id=finns-inte', lectureBody('c1'))).status === 404);
  check('API: GET på lecture.php ger 405', (await call('GET', `lecture.php?id=${lecture.id}`)).status === 405);
  // Testdatans id:n kommer från content.json; egna uppladdningar i samma kurs ska vara redigerbara
  const seedIds = new Set(JSON.parse(fs.readFileSync(ROOT + 'testdata/content.json', 'utf8')).lectures.map(l => l.id));
  const all = (await call('GET', 'courses.php?utkast=1')).body;
  const c1 = all.find(c => c.id === 'c1');
  check('API: testdatan är märkt som inte redigerbar', c1.editable === false
    && all.flatMap(c => c.playlist).every(l => l.editable === !seedIds.has(l.id)));

  // ---------- API: kurser ----------
  const coursePut = await call('PUT', `course.php?id=${course.id}`, { name: 'Omdöpt kurs', code: 'RED-1', color: '#7048E8', description: 'Ny' });
  check('API: kursen ändras och behåller sin egen kod och lärare', coursePut.status === 200 && coursePut.body.name === 'Omdöpt kurs' && coursePut.body.color === '#7048e8' && coursePut.body.teacher === me.name, JSON.stringify(coursePut.body));
  const taken = await call('PUT', `course.php?id=${course.id}`, { name: 'X', code: 'it-2041', color: '#3b5bdb' });
  check('API: en kurskod som en annan kurs har ger 422', taken.status === 422 && !!taken.body.fields?.code);
  const seedCourse = await call('PUT', 'course.php?id=c1', { name: 'X', code: 'X-1', color: '#3b5bdb' });
  check('API: testdatans kurs går inte att ändra (403 readonly)', seedCourse.status === 403 && seedCourse.body.code === 'readonly');

  // ---------- API: ta bort ----------
  const file = mediaOf(lecture.id);
  const del = await call('DELETE', `lecture.php?id=${lecture.id}`);
  check('API: föreläsningen tas bort med sin video', del.status === 200 && !mediaOf(lecture.id) && exists(file) === false, file);
  const second = await upload('Följer med kursen', course.id);
  const secondFile = mediaOf(second.id);
  const courseDel = await call('DELETE', `course.php?id=${course.id}`);
  check('API: kursen tas bort med sina föreläsningar och videor', courseDel.status === 200 && courseDel.body.lectures === 1 && !exists(secondFile)
    && (await call('GET', `course.php?id=${course.id}`)).status === 404, JSON.stringify(courseDel.body));
  check('API: testdatans kurs går inte att ta bort', (await call('DELETE', 'course.php?id=c1')).status === 403);

  // ---------- API: PUT och DELETE som POST med X-HTTP-Method-Override ----------
  // Apache på cgi.arcada.fi svarar 403 på PUT och DELETE, så appen skickar dem så här
  const override = async (method, url, body) => {
    const headers = { 'X-HTTP-Method-Override': method, ...(body ? { 'Content-Type': 'application/json' } : {}) };
    const res = await fetch(`${API}/${url}`, { method: 'POST', headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const oCourse = (await call('POST', 'courses.php', { name: 'Override-test', code: 'RED-3', color: '#3b5bdb' })).body;
  const oLecture = await upload('Override', oCourse.id);
  const oPut = await override('PUT', `lecture.php?id=${oLecture.id}`, lectureBody(oCourse.id, { title: 'Via POST' }));
  const oChanged = (await call('GET', `course.php?id=${oCourse.id}&utkast=1`)).body.playlist.find(l => l.id === oLecture.id);
  check('API: PUT som POST med X-HTTP-Method-Override ändrar föreläsningen', oPut.status === 200 && oChanged?.title === 'Via POST', JSON.stringify(oPut.body));
  check('API: POST utan huvudet på lecture.php ger 405', (await call('POST', `lecture.php?id=${oLecture.id}`, lectureBody(oCourse.id))).status === 405);
  const oFile = mediaOf(oLecture.id);
  const oDel = await override('DELETE', `lecture.php?id=${oLecture.id}`);
  check('API: DELETE som POST tar bort föreläsningen och videon', oDel.status === 200 && oDel.body.deleted === true && !mediaOf(oLecture.id) && !exists(oFile), JSON.stringify(oDel.body));
  check('API: DELETE som POST på testdatan ger 403 readonly', (await override('DELETE', 'lecture.php?id=v1')).body.code === 'readonly');
  const oCoursePut = await override('PUT', `course.php?id=${oCourse.id}`, { name: 'Override omdöpt', code: 'RED-3', color: '#3b5bdb' });
  const oCourseDel = await override('DELETE', `course.php?id=${oCourse.id}`);
  check('API: kursen ändras och tas bort som POST med X-HTTP-Method-Override', oCoursePut.status === 200 && oCoursePut.body.name === 'Override omdöpt'
    && oCourseDel.status === 200 && (await call('GET', `course.php?id=${oCourse.id}`)).status === 404, JSON.stringify(oCourseDel.body));

  // ---------- Gränssnittet ----------
  const uiCourse = (await call('POST', 'courses.php', { name: 'UI-redigering', code: 'RED-2', color: '#0b7285' })).body;
  const uiLecture = await upload('UI-föreläsning', uiCourse.id);

  const restoreUserData = await withUserData(API.slice(0, -'/api'.length));
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage();
  const errors = [];
  // Appen ska skicka ändringar som POST med X-HTTP-Method-Override, aldrig som PUT eller DELETE
  const sent = [];
  page.on('request', r => { if (/\/api\/(lecture|course)\.php/.test(r.url()) && r.method() !== 'GET') sent.push(`${r.method()} ${r.headers()['x-http-method-override'] || '-'}`); });
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  page.on('dialog', d => d.accept());
  await page.setViewport({ width: 1366, height: 900 });
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.evaluate(() => localStorage.clear());
  const studio = async () => {
    await page.goto(BASE + '?r=' + n++ + '#/studio', { waitUntil: 'networkidle0' });
    await page.waitForSelector('tbody tr');
  };
  const rows = () => page.$$eval('tbody tr', trs => trs.map(r => ({
    text: r.textContent, edit: !!r.querySelector('.t-actions a'), del: !!r.querySelector('.t-actions button'), note: r.querySelector('.t-actions .card-meta')?.textContent
  })));

  await studio();
  let list = await rows();
  const own = list.find(r => r.text.includes('UI-föreläsning'));
  const seed = list.find(r => r.text.includes('Components and JSX'));
  check('Studio: egna föreläsningar har knappar för att redigera och ta bort', own?.edit && own?.del, JSON.stringify(own));
  check('Studio: testdatan har inga knappar men en upplysning', seed && !seed.edit && !seed.del && seed.note === 'Test data', JSON.stringify(seed));
  check('Studio: knapparna har namn för skärmläsare', await page.$$eval('.t-actions [aria-label]', els => els.every(el => /^(Edit|Delete) ./.test(el.getAttribute('aria-label')))));

  // Redigera föreläsningen genom formuläret
  await page.click(`a[href="#/studio/redigera/${uiLecture.id}"]`);
  await page.waitForSelector('#f-title');
  check('Redigering: formuläret är ifyllt', (await page.$eval('#f-title', el => el.value)) === 'UI-föreläsning' && (await page.$eval('#f-courseId', el => el.value)) === uiCourse.id);
  await page.$eval('#f-title', el => el.select());
  await page.type('#f-title', 'UI ändrad');
  await page.click('input[name="status"][value="utkast"]');
  await page.click('.upload-form button[type="submit"]');
  await page.waitForSelector('#done-h', { timeout: 10000 });
  check('Redigering: sparas och fokus flyttas till bekräftelsen', await page.evaluate(() => document.activeElement?.id === 'done-h'));
  const saved = JSON.parse(fs.readFileSync(UPLOADS, 'utf8')).find(l => l.id === uiLecture.id);
  check('Redigering: ändringen sparas på servern', saved?.title === 'UI ändrad' && saved?.status === 'utkast', JSON.stringify(saved));

  // Videosidan: läraren ser Redigera för uppladdade föreläsningar, inte för testdatan
  await page.goto(BASE + `#/kurs/${uiCourse.id}/${uiLecture.id}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.watch-title');
  check('Videosidan: läraren kan redigera en uppladdad föreläsning', !!(await page.$(`a.pill[href="#/studio/redigera/${uiLecture.id}"]`)));
  await page.goto(BASE + '#/kurs/c1/v1', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.watch-title');
  check('Videosidan: ingen redigering för testdatan', !(await page.$('a.pill[href^="#/studio/redigera/"]')));

  // Redigera kursen. Kursen är skapad via API:t, så testet prenumererar på den på kontot
  // för att sidomenyn ska visa den, och laddar om sidan (?r=) så att appen hämtar datan på nytt.
  await setUserData(API.slice(0, -'/api'.length), { subscriptions: [uiCourse.id] });
  await page.goto(BASE + `?r=prenumeration#/studio/kurs/${uiCourse.id}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#c-name');
  check('Kursredigering: formuläret är ifyllt med kursens lärare', (await page.$eval('#c-name', el => el.value)) === 'UI-redigering'
    && (await page.$eval('#c-teacher', el => el.textContent)).includes(me.name) && (await page.$eval('input[name="color"]:checked', el => el.value)) === '#0b7285');
  await page.$eval('#c-name', el => el.select());
  await page.type('#c-name', 'UI omdöpt');
  await page.click('.upload-form button[type="submit"]');
  await page.waitForSelector('#done-h', { timeout: 10000 });
  await page.waitForFunction(() => [...document.querySelectorAll('#sidebar .nav-course')].some(a => a.textContent === 'UI omdöpt'), { timeout: 5000 }).catch(() => {});
  check('Kursredigering: sparas och sidomenyn visar det nya namnet', await page.$$eval('#sidebar .nav-course', els => els.some(a => a.textContent === 'UI omdöpt')));
  // Bara adressens hash byts, så sidan laddas inte om: samma sida ska ändå börja om
  await page.goto(BASE + '?r=prenumeration#/studio/kurs/c1', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.notice, #c-name', { timeout: 5000 }).catch(() => {});
  check('Kursredigering: testdatans kurs visar en upplysning i stället för formuläret', !!(await page.$('.notice')) && !(await page.$('#c-name')) && !(await page.$('#done-h')));

  // Ta bort föreläsningen i Studio
  await studio();
  await page.evaluate(() => [...document.querySelectorAll('tbody tr')].find(r => r.textContent.includes('UI ändrad')).querySelector('.t-actions button').click());
  // Listan hämtas om efter borttagningen, så testet väntar tills raden är borta
  await page.waitForFunction(() => /deleted/.test(document.querySelector('.studio-message')?.textContent || '')
    && ![...document.querySelectorAll('tbody tr')].some(r => r.textContent.includes('UI ändrad')), { timeout: 10000 }).catch(() => {});
  list = await rows();
  check('Studio: föreläsningen tas bort och ett statusmeddelande visas', !list.some(r => r.text.includes('UI ändrad'))
    && (await page.$eval('.studio-message', el => el.getAttribute('role') === 'status' && el.textContent.includes('UI ändrad'))));
  check('Studio: videon är borttagen från servern', !exists(saved?.media));

  // Ta bort kursen från redigeringssidan; mobil i mörkt tema
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await page.goto(BASE + `#/studio/kurs/${uiCourse.id}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.btn-ghost.danger');
  check('Mobil: ingen horisontell rullning i kursredigeringen', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await page.click('.btn-ghost.danger');
  await page.waitForSelector('#done-h', { timeout: 10000 });
  const coursesLeft = JSON.parse(fs.readFileSync(COURSES, 'utf8'));
  check('Kursen tas bort från redigeringssidan', !coursesLeft.some(c => c.id === uiCourse.id) && await page.evaluate(() => document.activeElement?.id === 'done-h'));
  await studio();
  check('Mobil: ingen horisontell rullning i Studio', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));

  await browser.close();
  await restoreUserData();
  check('Gränssnittet skickar PUT och DELETE som POST med X-HTTP-Method-Override', sent.some(m => m === 'POST PUT') && sent.some(m => m === 'POST DELETE') && sent.every(m => /^POST (PUT|DELETE)$/.test(m)), sent.join(', '));
  check('Inga fel i webbläsaren', errors.length === 0, errors.join(' | '));
} finally {
  // Återställer listorna och tar bort videor som testet har laddat upp
  for (const [file, text] of Object.entries(before)) {
    if (text === null) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, text);
  }
  for (const file of media) if (file) fs.rmSync(ROOT + file, { force: true });
}

for (const r of results) console.log(r.join('  '));
console.log(`${results.filter(r => r[0] === 'OK  ').length}/${results.length} OK`);
process.exitCode = results.every(r => r[0] === 'OK  ') ? 0 : 1;
