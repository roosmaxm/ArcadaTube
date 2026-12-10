/*
 * Kompatibilitetstest: samma kontroller av den byggda appen (dist/) i Chrome
 * och Firefox, på dator (1440 × 900) och som mobil (390 × 844 med pekskärm).
 *
 *   cd app && npm run build                (skapar dist/)
 *   php -S localhost:8000 router.php       (i projektroten)
 *   node tools/test-kompatibilitet.mjs
 *
 * Firefox styrs via WebDriver BiDi. En testversion laddas ned med
 *   npx @puppeteer/browsers install firefox@stable --path <mapp>
 * och sökvägen anges med miljövariabeln FIREFOX. Utan den testas bara Chrome.
 * Övriga miljövariabler: SERVER och CHROME. Resultatet sparas i
 * tools/resultat/kompatibilitet.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { getUserData, setUserData, STARTDATA } from './anvandardata.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = process.env.SERVER || 'http://localhost:8000';
const BASE = `${SERVER}/dist/index.html`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const BROWSERS = [{ name: 'Chrome', browser: 'chrome', executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe' }];
if (process.env.FIREFOX) BROWSERS.push({ name: 'Firefox', browser: 'firefox', executablePath: process.env.FIREFOX });
const SIZES = { dator: { width: 1440, height: 900 }, mobil: { width: 390, height: 844, isMobile: true, hasTouch: true } };

async function run(page, size) {
  const results = [];
  const check = (name, ok, extra = '') => results.push({ name, ok: !!ok, extra: String(extra) });
  // En fråga i adressen gör att sidan laddas om helt, så att t.ex. en ändrad roll läses på nytt
  let loads = 0;
  const go = async hash => {
    await page.goto(`${BASE}?n=${loads++}${hash}`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.querySelector('main')?.children.length && !document.querySelector('main p.status-msg[role="status"]'), { timeout: 10000 }).catch(() => {});
    await wait(300);
  };
  const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const video = fn => page.$eval('.player-video', fn);

  // Startsidan
  await go('#/');
  const thumbs = await page.$$eval('.grid .at-thumb-img', imgs => imgs.slice(0, 4).map(i => i.complete && i.naturalWidth > 0));
  check('Startsidan: kurser, rutnät och miniatyrer', (await page.$$('.chip')).length >= 5 && thumbs.length > 0 && thumbs.every(Boolean), JSON.stringify(thumbs));
  check('Startsidan: ingen horisontell rullning', await noScroll());

  // Tema
  await page.evaluate(() => document.querySelector('.topbar-tools button, .sidebar-settings button')?.click());
  await wait(200);
  check('Temat går att byta', await page.evaluate(() => !!document.documentElement.dataset.theme));

  // Videosidan och spelaren
  await go('#/kurs/c1/v2');
  await page.waitForFunction(() => document.querySelector('.player-video')?.readyState >= 1, { timeout: 10000 }).catch(() => {});
  check('Videon laddas och fortsätter vid 19:00', Math.abs(await video(v => v.currentTime) - 1140) < 2, await video(v => `${v.readyState} ${v.currentTime}`));
  await page.click('.player-controls .player-btn');
  await wait(1500);
  const playing = await video(v => !v.paused && v.currentTime > 1140.5);
  await page.click('.player-controls .player-btn');
  check('Spela och pausa med knappen', playing && await video(v => v.paused));
  await page.focus('.player-timeline');
  const before = await video(v => v.currentTime);
  await page.keyboard.press('ArrowRight');
  await wait(300);
  check('Tidslinjen med tangentbordet (+5 s)', Math.abs(await video(v => v.currentTime) - before - 5) < 1.5);
  await page.click('.chapters li:nth-child(4) button');
  await wait(500);
  await page.$eval('.player-video', v => v.pause());
  check('Kapitelhopp', Math.abs(await video(v => v.currentTime) - 2050) < 2);
  await page.click('.player-cc');
  await wait(300);
  check('Textning', /misstag/i.test(await page.$eval('.player-caption', el => el.textContent).catch(() => '')));
  await page.click('.player-speed-btn');
  await page.waitForSelector('[role="menu"]');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await wait(300);
  check('Hastighetsmenyn med tangentbordet', (await video(v => v.playbackRate)) === 1.25);
  check('Videosidan: ingen horisontell rullning', await noScroll());

  // Sökning
  if (size === 'dator') {
    await page.click('#q');
    await page.type('#q', 'react');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash.startsWith('#/sok'), { timeout: 5000 }).catch(() => {});
    await wait(400);
    check('Sökning ger träffar', (await page.$$('main .row-card')).length > 0);
  }

  // Kurslistan: prenumerera på en kurs, som då visas under My courses i sidomenyn
  await go('#/kurser');
  await page.click('.course-item button.subscribe');
  await wait(300);
  check('Kurser: prenumeration och kursen i menyn', (await page.$eval('.course-item button.subscribe', b => b.getAttribute('aria-pressed'))) === 'true'
    && (await page.$$('#sidebar .nav-course')).length === 1 && await noScroll());

  // Studio som lärare (lokalt är alla lärare)
  await go('#/studio');
  check('Studio med tabeller och knappar', (await page.$$('.table tbody tr')).length > 5 && (await page.$$('.t-actions')).length > 5);
  await go('#/studio/ladda-upp');
  check('Uppladdningsformuläret', !!(await page.$('input[type="file"]')) && !!(await page.$('#f-chapters')));
  return results;
}

const report = {};
const userDataBefore = await getUserData(SERVER);
for (const b of BROWSERS) {
  const browser = await puppeteer.launch({ browser: b.browser, executablePath: b.executablePath, headless: true,
    args: b.browser === 'chrome' ? ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] : [],
    extraPrefsFirefox: { 'media.autoplay.default': 0, 'media.volume_scale': '0.0' } });
  const version = await browser.version();
  for (const [size, viewport] of Object.entries(SIZES)) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewport(viewport);
    // Varje körning börjar med startdatan på kontot (v2 senast sedd vid 19:00)
    await setUserData(SERVER, STARTDATA);
    await page.goto(BASE + '#/', { waitUntil: 'networkidle0' });
    await page.evaluate(() => localStorage.clear());
    const results = await run(page, size);
    results.push({ name: 'Inga JavaScript-fel', ok: errors.length === 0, extra: errors.join(' | ') });
    report[`${b.name} ${size}`] = { version, results };
    await page.close();
  }
  await browser.close();
}
await setUserData(SERVER, userDataBefore);

fs.mkdirSync(path.join(ROOT, 'tools/resultat'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'tools/resultat/kompatibilitet.json'), JSON.stringify({ datum: new Date().toISOString().slice(0, 10), resultat: report }, null, 2));
let failed = 0;
for (const [key, r] of Object.entries(report)) {
  const bad = r.results.filter(x => !x.ok);
  failed += bad.length;
  console.log(`${key} (${r.version}): ${r.results.length - bad.length}/${r.results.length} OK${bad.length ? ' | FEL: ' + bad.map(x => `${x.name} ${x.extra}`).join('; ') : ''}`);
}
process.exitCode = failed ? 1 : 0;
