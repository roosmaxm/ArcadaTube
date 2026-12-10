/*
 * Testar att tittarhistoriken, de sparade föreläsningarna och prenumerationerna
 * sparas på kontot (api/userdata.php) och följer med mellan enheter. Varje "enhet"
 * är en egen webbläsarprofil i Chrome headless, med egen localStorage.
 *
 *   php -S localhost:8000 router.php     (i projektroten)
 *   cd app && npm run dev                (Vite på localhost:5173)
 *   node tools/test-gransnitt-konto.mjs
 *
 * Lokalt hör datan till användaren "local". Testet återställer den efteråt.
 * Miljövariabler: BASE (appens adress), SERVER (PHP-serverns adress) och CHROME.
 */
import puppeteer from 'puppeteer-core';
import { getUserData, setUserData, withUserData } from './anvandardata.mjs';

const BASE = process.env.BASE || 'http://localhost:5173/';
const SERVER = process.env.SERVER || 'http://localhost:8000';
const URL = `${SERVER}/api/userdata.php`;
const results = [];
const check = (name, ok, extra = '') => { results.push([ok ? 'OK  ' : 'FAIL', name, extra]); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const post = (body, type = 'application/json', headers = {}) =>
  fetch(URL, { method: 'POST', headers: { 'Content-Type': type, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
// Väntar tills kontot på servern uppfyller ett villkor (ändringar skickas i bakgrunden)
async function until(test, ms = 5000) {
  const end = Date.now() + ms;
  let d;
  while (Date.now() < end) {
    d = await getUserData(SERVER);
    if (test(d)) return d;
    await wait(200);
  }
  return d;
}

const restoreUserData = await withUserData(SERVER);

// ---------- API:t ----------
let d = await getUserData(SERVER);
check('API: tomt konto för användaren local', d.user === 'local' && JSON.stringify([d.progress, d.history, d.saved, d.subscriptions]) === '[{},[],[],[]]', JSON.stringify(d));
await post({ progress: { v2: 600 } });
d = await (await post({ progress: { v3: 120.6 }, saved: { v2: true, v3: true }, subscriptions: { c1: true, c2: true } })).json();
check('API: en ny position läggs först i historiken och avrundas', JSON.stringify(d.history) === '["v3","v2"]' && d.progress.v3 === 121, JSON.stringify(d));
check('API: den senast sparade föreläsningen först, prenumerationerna i ordning', JSON.stringify(d.saved) === '["v3","v2"]' && JSON.stringify(d.subscriptions) === '["c1","c2"]');
d = await (await post({ saved: { v2: false }, subscriptions: { c1: false } })).json();
check('API: ta bort en sparad föreläsning och en prenumeration', JSON.stringify(d.saved) === '["v3"]' && JSON.stringify(d.subscriptions) === '["c2"]');
const status = async (...args) => (await post(...args)).status;
check('API: bara JSON tas emot (415)', await status('{"saved":{"v1":true}}', 'text/plain') === 415);
check('API: ogiltiga ändringar ger 422', await status({ progress: { '1': 5 } }) === 422 && await status({ progress: { v1: -1 } }) === 422
  && await status({ saved: { v1: 'ja' } }) === 422 && await status({ annat: {} }) === 422 && await status({}) === 422);
check('API: PUT stöds inte (405)', (await fetch(URL, { method: 'PUT' })).status === 405);
d = await (await post({ progress: Object.fromEntries(Array.from({ length: 35 }, (_, i) => [`t${i}`, i])) })).json();
check('API: historiken har högst 30 föreläsningar', d.history.length === 30 && d.history[0] === 't34' && Object.keys(d.progress).length === 37);
await post('', 'application/json', { 'X-HTTP-Method-Override': 'DELETE' });
d = await getUserData(SERVER);
check('API: DELETE som POST med X-HTTP-Method-Override tömmer kontot', JSON.stringify([d.progress, d.history, d.saved, d.subscriptions]) === '[{},[],[],[]]');

// ---------- Två enheter ----------
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio']
});
const errors = [];
async function device() {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.setViewport({ width: 1366, height: 900 });
  return page;
}
let n = 0;
const go = async (page, hash) => { await page.goto(`${BASE}?r=${++n}#${hash}`, { waitUntil: 'networkidle0' }); await wait(200); };
const video = (page, fn) => page.$eval('.player-video', fn);
const ready = page => page.waitForFunction(() => document.querySelector('.player-video')?.readyState >= 1, { timeout: 10000 });

try {
  const a = await device();
  const b = await device();

  // Enhet A tittar på föreläsning 3 till 10:00 och pausar
  await go(a, '/kurs/c1/v3');
  await ready(a);
  check('Nytt konto: videon börjar från början', (await video(a, v => v.currentTime)) < 1 && !(await a.$eval('.watch-notice', el => el.textContent)));
  await a.$eval('.player-video', v => { v.currentTime = 600; });
  await a.$eval('.player-video', v => v.play());
  await wait(1200);
  await a.$eval('.player-video', v => v.pause());
  d = await until(x => x.progress.v3 >= 600);
  check('Enhet A: positionen skickas till kontot vid paus', d.progress.v3 >= 600 && d.progress.v3 < 605 && d.history[0] === 'v3', JSON.stringify(d.progress));

  // Enhet B (egen webbläsarprofil, tom localStorage) fortsätter där A slutade
  await go(b, '/kurs/c1/v3');
  await ready(b);
  const at = await video(b, v => v.currentTime);
  check('Enhet B: videon fortsätter där enhet A slutade', Math.abs(at - d.progress.v3) < 2, at);
  check('Enhet B: meddelandet om var videon fortsätter', /Continuing where you left off \(10:0\d\)/.test(await b.$eval('.watch-notice', el => el.textContent)));
  await go(b, '/');
  check('Enhet B: föreläsningen syns under Continue watching', await b.$$eval('section[aria-labelledby="cont-h"] a', as => as.some(x => x.getAttribute('href') === '#/kurs/c1/v3')));

  // Kontots data kommer sent (långsamt nät): spelaren visas ändå direkt och hoppar när datan kommer
  const slow = await device();
  await slow.setRequestInterception(true);
  slow.on('request', async req => {
    if (req.method() === 'GET' && req.url().includes('/api/userdata.php')) await wait(1500);
    req.continue();
  });
  const started = Date.now();
  slow.goto(`${BASE}?r=${++n}#/kurs/c1/v3`).catch(() => {});
  await slow.waitForSelector('.player-video', { timeout: 10000 });
  const shownAfter = Date.now() - started;
  await ready(slow);
  check('Långsamt nät: spelaren visas innan kontots data har kommit', shownAfter < 1400, `${shownAfter} ms`);
  await slow.waitForFunction(() => document.querySelector('.player-video').currentTime > 5, { timeout: 8000 }).catch(() => {});
  check('Långsamt nät: spelaren hoppar till positionen när datan kommer', Math.abs(await video(slow, v => v.currentTime) - d.progress.v3) < 2
    && (await getUserData(SERVER)).progress.v3 === d.progress.v3, await video(slow, v => v.currentTime));
  await slow.close();

  // Sparad på A, syns på B
  await a.click('.watch-bar .actions button.pill[aria-pressed]');
  d = await until(x => x.saved.includes('v3'));
  check('Enhet A: Save sparas på kontot', d.saved[0] === 'v3');
  await go(b, '/sparade');
  check('Enhet B: föreläsningen syns under Saved', (await b.$$eval('main .row-card', els => els.map(e => e.textContent))).some(t => t.includes('Lecture 3')));

  // Prenumeration på B, syns på A
  await go(b, '/kurser');
  await b.click('.course-item:nth-child(2) button.subscribe');
  d = await until(x => x.subscriptions.includes('c2'));
  check('Enhet B: prenumerationen sparas på kontot', JSON.stringify(d.subscriptions) === '["c2"]');
  await go(a, '/');
  check('Enhet A: kursen syns under My courses', JSON.stringify(await a.$$eval('#sidebar .nav-course', els => els.map(e => e.textContent))) === '["Human–computer interaction"]');

  // Videosidan renderas inte om när positionen sparas under uppspelningen
  await a.evaluateOnNewDocument(() => { window.__renders = {}; });
  await go(a, '/kurs/c1/v3');
  await ready(a);
  await a.$eval('.player-video', v => { v.currentTime = 900; return v.play(); });
  await wait(600);
  const before = await a.evaluate(() => window.__renders.sidan);
  await wait(4500);
  const during = await a.evaluate(() => window.__renders.sidan);
  check('Uppspelning: positionen sparas utan att videosidan renderas om', during === before, `${before} → ${during}`);

  // När fliken stängs eller sidan lämnas skickas positionen direkt (keepalive)
  const playing = await video(a, v => v.currentTime);
  await a.goto('about:blank');
  d = await until(x => x.progress.v3 >= 900);
  check('Sidan lämnas: positionen skickas utan paus', d.progress.v3 >= 900 && Math.abs(d.progress.v3 - playing) < 6, `${d.progress.v3} / ${playing}`);

  // ---------- Utan server ----------
  const c = await device();
  let offline = true;
  await c.setRequestInterception(true);
  c.on('request', req => {
    if (offline && req.url().includes('/api/userdata.php')) return req.respond({ status: 401, contentType: 'application/json', body: '{"code":"login"}' });
    req.continue();
  });
  await go(c, '/kurs/c1/v1');
  await ready(c);
  await c.click('.watch-bar .actions button.pill[aria-pressed]');
  await wait(200);
  const local = await c.evaluate(() => ({ saved: localStorage.getItem('arcadatube.app.saved'), pending: localStorage.getItem('arcadatube.app.pending') }));
  check('Utan inloggning: videosidan fungerar och Save sparas i webbläsaren', JSON.parse(local.saved).includes('v1'), local.saved);
  check('Utan inloggning: ändringen väntar på att skickas', JSON.parse(local.pending)?.saved?.v1 === true, local.pending);
  check('Utan inloggning: kontot på servern är orört', !(await getUserData(SERVER)).saved.includes('v1'));
  offline = false;
  await go(c, '/');
  d = await until(x => x.saved.includes('v1'));
  check('Med inloggning igen: den väntande ändringen skickas', d.saved.includes('v1') && d.saved.includes('v3'), JSON.stringify(d.saved));
  check('Med inloggning igen: inget väntar längre', (await c.evaluate(() => localStorage.getItem('arcadatube.app.pending'))) === null);

  // En annan användares väntande ändringar i samma webbläsare skickas inte
  const e = await device();
  await e.evaluateOnNewDocument(() => {
    if (!sessionStorage.getItem('satt')) {
      sessionStorage.setItem('satt', '1');
      localStorage.setItem('arcadatube.app.account', '"annan"');
      localStorage.setItem('arcadatube.app.pending', '{"saved":{"v9":true}}');
    }
  });
  await go(e, '/');
  await wait(500);
  check('Annan användare i samma webbläsare: dennes ändringar skickas inte', !(await getUserData(SERVER)).saved.includes('v9')
    && (await e.evaluate(() => localStorage.getItem('arcadatube.app.account'))) === '"local"');
} finally {
  await browser.close();
  await restoreUserData();
}

check('Inga JS-fel', errors.length === 0, errors.join(' | '));
for (const [s, name, x] of results) console.log(s, name, x);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed} av ${results.length} kontroller gick igenom`);
process.exit(failed ? 1 : 0);
