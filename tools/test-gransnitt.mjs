/*
 * Testar React-appens gränssnitt i Chrome headless (Puppeteer), på 1366 px och 390 px.
 *
 *   php -S localhost:8000 router.php     (i projektroten)
 *   cd app && npm run dev                (Vite på localhost:5173)
 *   cd tools && npm install              (första gången, installerar puppeteer-core)
 *   node tools/test-gransnitt.mjs
 *
 * Miljövariabler: BASE (appens adress), CHROME (sökväg till Chrome) och
 * SHOTS (mapp för skärmdumpar, valfri). Testet ändrar inga filer på servern.
 */
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { mockRole } from './roll.mjs';
import { withUserData } from './anvandardata.mjs';

const BASE = process.env.BASE || 'http://localhost:5173/';
const SHOTS = process.env.SHOTS;
const results = [];
const check = (name, ok, extra = '') => { results.push([ok ? 'OK  ' : 'FAIL', name, extra]); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// Kontots data (api/userdata.php) börjar tom och återställs efteråt
const restoreUserData = await withUserData(process.env.SERVER || 'http://localhost:8000');
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--autoplay-policy=no-user-gesture-required']
});
const page = await browser.newPage();
// Testet börjar som student. Lokalt är alla lärare, så me.php byts ut (roll.mjs).
const setRole = await mockRole(page, 'student');
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });

page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
const shot = async (name, opts = {}) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name), ...opts }); };
const ready = () => page.waitForFunction(() => {
  const main = document.querySelector('main');
  return main && main.children.length && !main.querySelector('p.status-msg[role="status"]');
}, { timeout: 10000 });
const go = async hash => { await page.goto(BASE + '#' + hash, { waitUntil: 'networkidle0' }); await ready(); await wait(300); };
const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const text = sel => page.$eval(sel, el => el.textContent.trim()).catch(() => null);

// ---------- Skrivbord, ljust ----------
await page.setViewport({ width: 1366, height: 900 });
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
await go('/');
await page.evaluate(() => localStorage.clear());
await go('/');
check('Sidhuvudet visar rollen Student, utan rollväljare', (await text('.topbar .role-badge') || '').endsWith('Student') && !(await page.$('.topbar [aria-pressed]')), await text('.topbar .role-badge'));
check('Studenten har ingen Studio i menyn', !(await page.$('#sidebar a[href="#/studio"]')));
check('Startsidan: sidhuvud, sidomeny och rutnät', !!(await page.$('.topbar')) && !!(await page.$('#sidebar')) && (await page.$$('.grid .card-link')).length > 3);
check('Startsidan: inga Duolingo-klasser kvar', await page.evaluate(() => !document.querySelector('.hero, .course-tile, .streak, .duo')));
// Sidan har för tillfället ingen logotyp och ingen ikon (se arkiv/logo/)
check('Sidhuvudet: namnet ArcadaTube utan logotypbild, och sidan har ingen ikonfil', (await text('.topbar .logo')) === 'ArcadaTube'
  && !(await page.$('.topbar .logo img')) && JSON.stringify(await page.$$eval('link[rel~="icon"], link[rel="apple-touch-icon"]', ls => ls.map(l => l.getAttribute('href')))) === '["data:,"]');
check('Startsidan: filterchips finns', (await page.$$('.chips .chip')).length >= 4);
// My courses visar bara kurser man prenumererar på (se test-gransnitt-kurser.mjs)
check('Sidomenyn: länken Courses och tomt My courses vid första besöket', !!(await page.$('#sidebar a[href="#/kurser"]')) && (await page.$$('#sidebar .nav-course')).length === 0);
check('Bakgrund vit i ljust tema', await page.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(255, 255, 255)');
check('Ingen horisontell rullning (skrivbord, start)', await noHScroll());
const thumbs = await page.$$eval('.grid .card-link .at-thumb', els => els.map(el => {
  const img = el.querySelector('img.at-thumb-img');
  return { img: !!img, loaded: !!img && img.complete && img.naturalWidth > 0 };
}));
check('Startsidan: miniatyrerna är videons första bild', thumbs.length > 3 && thumbs.every(t => t.img) && thumbs.slice(0, 4).every(t => t.loaded), JSON.stringify(thumbs.slice(0, 4)));
await shot('a-home.png');

// Kursfilter
await page.click('.chips .chip:nth-child(2)');
await wait(500);
check('Chip byter till kursvy', /#\/kurs\/c\d/.test(page.url()), page.url());
check('Chip markerad med aria-current', await page.$eval('.chips .chip:nth-child(2)', el => el.getAttribute('aria-current')) === 'true');

// Menyknappen fäller ihop sidomenyn
await page.click('.topbar .icon-btn');
await wait(200);
check('Menyknapp döljer sidomenyn på stor skärm', await page.$eval('#sidebar', el => getComputedStyle(el).display === 'none'));
await page.click('.topbar .icon-btn');
await wait(200);

// ---------- Videosidan ----------
await go('/kurs/c1/v1');
check('Videosida: video, titel och spellista', !!(await page.$('video.player-video')) && !!(await text('.watch-title')) && (await page.$$('.side-list li')).length > 1);
check('Demotexten säger att demovideon saknar ljud', /utan ljud|without sound/.test(await text('.demo-note') || ''), await text('.demo-note'));
check('Videosida: aktuell föreläsning markerad', !!(await page.$('.side-list [aria-current="true"]')));
check('Videosida: miniatyren är videons poster', /\/v1\.jpg$/.test(await page.$eval('video.player-video', v => v.getAttribute('poster') || '')));
check('Videosida: kommande föreläsningar har färgminiatyr', await page.$$eval('.side-list .at-thumb', els =>
  els.some(el => el.classList.contains('has-img')) && els.some(el => !el.classList.contains('has-img') && el.querySelector('.at-thumb-title'))));
check('Videosida: sidomenyn dold', await page.$eval('#sidebar', el => getComputedStyle(el).display === 'none'));
await page.click('.topbar .icon-btn');
await wait(300);
check('Videosida: menyn fälls ut över innehållet', await page.$eval('#sidebar', el => getComputedStyle(el).display !== 'none' && getComputedStyle(el).position === 'fixed') && !!(await page.$('.scrim')));
await page.keyboard.press('Escape');
await wait(300);
check('Escape stänger menyn', !(await page.$('.scrim')));
const videoOk = await page.$eval('video.player-video', v => new Promise(res => {
  if (v.readyState >= 1) return res(true);
  v.addEventListener('loadedmetadata', () => res(true), { once: true });
  setTimeout(() => res(false), 5000);
}));
check('Videon laddar metadata', videoOk);
// Spara
await page.click('.actions .pill');
await wait(200);
check('Spara-knappen: aria-pressed=true', await page.$eval('.actions .pill', el => el.getAttribute('aria-pressed')) === 'true');
check('Statusmeddelande visas', !!(await text('.watch-notice')));
check('Ingen horisontell rullning (skrivbord, video)', await noHScroll());
await shot('a-watch.png');

await go('/sparade');
check('Sparade listar föreläsningen', (await page.$$('.list li, .grid li')).length === 1);

// Sök
await page.type('#q', 'React');
await page.keyboard.press('Enter');
await wait(500);
check('Sök ger träffar', /#\/sok\?q=React/.test(page.url()) && (await page.$$('main li')).length > 0, page.url());

// ---------- Lärare ----------
await setRole('teacher');
await ready();
check('Sidhuvudet visar rollen Teacher', (await text('.topbar .role-badge') || '').endsWith('Teacher'), await text('.topbar .role-badge'));
check('Lärarroll: Studio i menyn', !!(await page.$('#sidebar a[href="#/studio"]')));
await go('/studio');
check('Studio: statistik och tabell', (await page.$$('.stats .stat')).length === 3 && (await page.$$('.table tbody tr')).length > 3);
check('Studio: utkast syns', await page.$$eval('.status.is-draft', els => els.length) > 0);
check('Studio: kurstabell och knapp för ny kurs', (await page.$$('.courses-table tbody tr')).length >= 4 && !!(await page.$('a[href="#/studio/ny-kurs"]')));
check('Ingen horisontell rullning (Studio)', await noHScroll());
await shot('a-studio.png', { fullPage: true });

await go('/studio/ladda-upp');
await page.click('.upload-form button[type="submit"]');
await wait(200);
check('Uppladdning: tomt formulär ger fel och fokus på filen', (await page.$$('.field-err')).length >= 2 && await page.evaluate(() => document.activeElement?.name === 'file'));
check('Fältkant #767676 (1.4.11)', await page.$eval('#f-title', el => getComputedStyle(el).borderTopColor) === 'rgb(118, 118, 118)');
await shot('a-upload.png', { fullPage: true });

// Studenten ser inte Studio
await setRole('student');
await ready();
check('Studentroll: Studio spärrad', !!(await page.$('.notice')) && !(await page.$('.upload-form')));

// ---------- Mörkt tema och språk ----------
await setRole('teacher');
await go('/');
await page.click('.topbar-tools .icon-btn');
await wait(200);
check('Mörkt tema: data-theme=dark', await page.evaluate(() => document.documentElement.dataset.theme) === 'dark');
check('Mörkt tema: bakgrund #121417', await page.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(18, 20, 23)');
check('Mörkt tema: aktiv chip läsbar', await page.$eval('.chip[aria-current="true"]', el => getComputedStyle(el).color) === 'rgb(18, 20, 23)');
await shot('a-home-dark.png');
await go('/kurs/c1/v2');
await shot('a-watch-dark.png');
// Sidan är bara på engelska: ingen språkknapp, html lang="en", engelska texter även från API:t
check('Engelska: html lang="en"', await page.evaluate(() => document.documentElement.lang) === 'en');
check('Engelska: ingen språkknapp', !(await page.$('.lang-btn')) && !(await page.$('[lang="sv"]')));
check('Engelska: rubriken på engelska', (await text('#playlist-h')) === 'Course playlist', await text('#playlist-h'));
check('Engelska: kursnamnet från API:t på engelska', (await text('.channel-name')) === 'Web development with React', await text('.channel-name'));
await page.click('.topbar-tools .icon-btn');

// ---------- Mobil ----------
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
for (const [hash, name] of [['/', 'start'], ['/kurser', 'kurser'], ['/kurs/c1/v1', 'video'], ['/studio', 'studio'], ['/studio/ladda-upp', 'uppladdning'], ['/sok?q=a', 'sök']]) {
  await go(hash);
  check(`Mobil: ingen horisontell rullning (${name})`, await noHScroll(), await page.evaluate(() => document.documentElement.scrollWidth));
}
await go('/');
check('Mobil: sidomenyn dold och inte nåbar', await page.$eval('#sidebar', el => getComputedStyle(el).visibility === 'hidden'));
await shot('a-mobile-home.png');
await page.click('.topbar .icon-btn');
await wait(400);
check('Mobil: menyn öppnas', await page.$eval('#sidebar', el => getComputedStyle(el).visibility === 'visible'));
check('Mobil: temaknappen i menyn', await page.$eval('.sidebar-settings', el => getComputedStyle(el).display !== 'none' && el.querySelectorAll('button').length === 1));
await shot('a-mobile-menu.png');
await page.click('#sidebar a[href="#/kurser"]');
await wait(500);
check('Mobil: menyn stängs vid sidbyte', await page.$eval('#sidebar', el => getComputedStyle(el).visibility === 'hidden'));
await go('/kurs/c1/v1');
await shot('a-mobile-watch.png', { fullPage: true });

check('Inga JS-fel', errors.length === 0, errors.join(' | '));
await page.evaluate(() => localStorage.clear());
await browser.close();
await restoreUserData();
for (const r of results) console.log(r.join('  '));
console.log(`${results.filter(r => r[0] === 'OK  ').length}/${results.length} OK`);
process.exitCode = results.every(r => r[0] === 'OK  ') ? 0 : 1;
