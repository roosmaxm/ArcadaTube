/*
 * Testar den egna videospelaren i Chrome headless: återupptagning, kontroller,
 * tidslinjen som reglage, kapitel, textning, hastighetsmenyn, kortkommandon som
 * bara fungerar med fokus i spelaren (WCAG 2.1.4) och kapitel vid uppladdning.
 * Kräver samma servrar som test-gransnitt.mjs.
 *
 *   node tools/test-gransnitt-spelare.mjs
 *
 * Miljövariabler: BASE (appens adress), SERVER (PHP-serverns adress) och
 * CHROME (sökväg till Chrome). Testet återställer api/data/uploads.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { uploadVideo } from '../app/src/upload.js';
import { STARTDATA, withUserData } from './anvandardata.mjs';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..') + '/';
const BASE = process.env.BASE || 'http://localhost:5173/';
const API = (process.env.SERVER || 'http://localhost:8000') + '/api';
const UPLOADS = ROOT + 'api/data/uploads.json';
const before = fs.existsSync(UPLOADS) ? fs.readFileSync(UPLOADS, 'utf8') : null;
const results = [];
const check = (name, ok, extra = '') => results.push([ok ? 'OK  ' : 'FAIL', name, extra]);
const wait = ms => new Promise(r => setTimeout(r, ms));
let media = null;

// Kontot har startdatan (v2 senast sedd vid 19:00) och återställs efteråt
const restoreUserData = await withUserData(API.slice(0, -'/api'.length), STARTDATA);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--autoplay-policy=no-user-gesture-required']
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 1366, height: 900 });
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  // v2 har en sparad position på kontot (1140 s, STARTDATA)
  await page.evaluate(() => localStorage.clear());
  await page.goto(BASE + '?r=1#/kurs/c1/v2', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.player');
  await page.waitForFunction(() => document.querySelector('.player-video').readyState >= 1);
  await wait(300);
  const v = fn => page.$eval('.player-video', fn);

  // ---------- Grunder ----------
  check('Videon har inga inbyggda kontroller', await v(el => !el.controls));
  check('Spelaren fortsätter där användaren slutade (19:00)', Math.abs(await v(el => el.currentTime) - 1140) < 2
    && /19:00/.test(await page.$eval('.watch-notice', el => el.textContent)));
  const buttons = await page.$$eval('.player-controls button', bs => bs.map(b => b.getAttribute('aria-label')));
  check('Alla knappar i spelaren har ett namn', buttons.every(Boolean), JSON.stringify(buttons));
  check('Kortkommandon anges med aria-keyshortcuts', (await page.$$('.player-controls [aria-keyshortcuts]')).length >= 6);

  // ---------- Tidslinjen ----------
  const slider = await page.$eval('[role="slider"].player-timeline', el => ({
    max: Number(el.getAttribute('aria-valuemax')), now: Number(el.getAttribute('aria-valuenow')), text: el.getAttribute('aria-valuetext')
  }));
  check('Tidslinjen är ett reglage med tid och kapitel i texten', slider.max === 2734 && slider.now === 1140 && /19:00 of 45:34, chapter: useState/.test(slider.text), JSON.stringify(slider));
  check('Kapitelmarkörer i tidslinjen (3 st)', (await page.$$('.player-marker')).length === 3);
  await page.focus('.player-timeline');
  await page.keyboard.press('ArrowRight');
  await wait(150);
  check('Pil höger på tidslinjen spolar 5 s framåt', Math.abs(await v(el => el.currentTime) - 1145) < 1.5);
  await page.keyboard.press('Home');
  await wait(150);
  check('Home på tidslinjen går till början', (await v(el => el.currentTime)) < 1);

  // ---------- Kapitel ----------
  const chapters = await page.$$eval('.chapters button', bs => bs.map(b => b.textContent));
  check('Kapitellistan visar fyra kapitel med tid', chapters.length === 4 && /^34:10Common mistakes$/.test(chapters[3]), JSON.stringify(chapters));
  await page.click('.chapters li:nth-child(4) button');
  await wait(400);
  check('Klick på ett kapitel hoppar dit och markerar det', Math.abs(await v(el => el.currentTime) - 2050) < 2
    && await page.$eval('.chapters li:nth-child(4) button', b => b.getAttribute('aria-current') === 'true')
    && (await page.$eval('.player-chapter', el => el.textContent)) === 'Common mistakes');
  check('Fokus stannar i kapitellistan', await page.evaluate(() => document.activeElement?.closest('.chapters') !== null));
  await page.$eval('.player-video', el => el.pause());

  // ---------- Textning ----------
  await page.click('.player-cc');
  await page.waitForSelector('.player-caption', { timeout: 3000 }).catch(() => {});
  const caption = await page.$eval('.player-caption', el => ({ lang: el.lang, text: el.textContent })).catch(() => null);
  check('Textningen visas på svenska med lang="sv"', caption?.lang === 'sv' && /misstag/i.test(caption.text), JSON.stringify(caption));
  check('Textknappen är intryckt (aria-pressed)', await page.$eval('.player-cc', b => b.getAttribute('aria-pressed') === 'true'));

  // ---------- Hastighetsmenyn ----------
  await page.click('.player-speed-btn');
  await page.waitForSelector('[role="menu"]');
  check('Menyn öppnas med fokus på valt alternativ', await page.evaluate(() => document.activeElement?.getAttribute('aria-checked') === 'true'
    && document.querySelector('.player-speed-btn').getAttribute('aria-expanded') === 'true'));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await wait(150);
  check('Pil ned och Enter väljer 1,5× och fokus går tillbaka till knappen', await v(el => el.playbackRate) === 1.5
    && await page.evaluate(() => document.activeElement?.classList.contains('player-speed-btn')) && !(await page.$('[role="menu"]')));
  await page.click('.player-speed-btn');
  await page.waitForSelector('[role="menu"]');
  await page.keyboard.press('Escape');
  await wait(100);
  check('Escape stänger menyn', !(await page.$('[role="menu"]')) && await page.evaluate(() => document.activeElement?.classList.contains('player-speed-btn')));

  // ---------- Kortkommandon bara med fokus (WCAG 2.1.4) ----------
  await page.$eval('.player-video', el => { el.pause(); el.currentTime = 100; });
  await page.focus('.watch-title').catch(() => {});
  await page.evaluate(() => document.querySelector('.desc-box summary').focus());
  await page.keyboard.press('k');
  await page.keyboard.press('5');
  await wait(200);
  check('Utanför spelaren gör k och 5 ingenting', await v(el => el.paused && Math.abs(el.currentTime - 100) < 1));
  await page.click('.player-video');
  await wait(200);
  check('Klick på videon startar den och ger spelaren fokus', await v(el => !el.paused) && await page.evaluate(() => document.activeElement?.classList.contains('player')));
  await page.keyboard.press('k');
  await page.keyboard.press('5');
  await wait(200);
  check('I spelaren pausar k och 5 hoppar till halva videon', await v(el => el.paused && Math.abs(el.currentTime - el.duration / 2) < 2));
  await page.keyboard.press('m');
  check('m stänger av ljudet', await v(el => el.muted) && await page.$eval('.player-volume .player-btn', b => b.getAttribute('aria-pressed') === 'true'));
  await page.keyboard.press('c');
  check('c stänger av textningen', !(await page.$('.player-caption')));

  // ---------- Kontrollerna döljs under uppspelning, men inte med fokus ----------
  await page.$eval('.player-video', el => el.play());
  await page.evaluate(() => document.querySelector('.desc-box summary').focus());
  await page.mouse.move(5, 5);
  await wait(3000);
  const hidden = await page.$eval('.player-controls', el => getComputedStyle(el).opacity);
  await page.focus('.player-timeline');
  await wait(400);
  const focused = await page.$eval('.player-controls', el => getComputedStyle(el).opacity);
  check('Kontrollerna döljs efter 2,6 s men syns när spelaren har fokus', hidden === '0' && focused === '1', `${hidden} / ${focused}`);

  // ---------- Den stora spelknappen tonas ut vid uppspelning och in vid paus ----------
  const big = () => page.$eval('.player-big-play', b => {
    const s = getComputedStyle(b);
    return { shown: b.classList.contains('is-shown'), opacity: s.opacity, visibility: s.visibility, transition: s.transitionProperty };
  });
  const whilePlaying = await big();
  await page.$eval('.player-video', el => el.pause());
  const atPause = await big();
  await wait(400);
  const afterPause = await big();
  check('Stora spelknappen: dold och inte klickbar under uppspelning, med en övergång för opacitet', !whilePlaying.shown && whilePlaying.visibility === 'hidden'
    && whilePlaying.opacity === '0' && whilePlaying.transition.includes('opacity'), JSON.stringify(whilePlaying));
  check('Stora spelknappen: tonas in vid paus', atPause.shown && afterPause.opacity === '1' && afterPause.visibility === 'visible', JSON.stringify(afterPause));
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  const reduced = await page.$eval('.player-big-play', b => getComputedStyle(b).transitionDuration);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  check('Stora spelknappen: tonas också med reducerad rörelse, men växer inte', reduced.startsWith('0.2s'), reduced);

  // ---------- Kapitel vid uppladdning ----------
  const video = fs.readFileSync(ROOT + 'testdata/media/v1.mp4');
  const file = new File([video], 'kapiteltest.mp4', { type: 'video/mp4', lastModified: Date.now() });
  const meta = { title: 'Kapiteltest', courseId: 'c1', week: 9, description: '', status: 'publicerad', duration: 60, chapters: '0:00 Början\n0:30 Mitten' };
  const lecture = await uploadVideo(file, meta, { api: API });
  media = JSON.parse(fs.readFileSync(UPLOADS, 'utf8')).find(l => l.id === lecture.id)?.media;
  const course = await (await fetch(`${API}/course.php?id=c1&lang=en`)).json();
  const uploaded = course.playlist.find(l => l.id === lecture.id);
  check('API: kapitlen från uppladdningen sparas', JSON.stringify(uploaded?.chapters) === '[{"t":0,"title":"Början","lines":[]},{"t":30,"title":"Mitten","lines":[]}]', JSON.stringify(uploaded?.chapters));
  const bad = await fetch(`${API}/lecture.php?id=${lecture.id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...meta, chapters: 'Utan tid' })
  });
  check('API: felaktiga kapitel ger 422', bad.status === 422 && !!(await bad.json()).fields?.chapters);
  await page.goto(BASE + `#/kurs/c1/${lecture.id}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.player');
  check('Utan transkription finns ingen textknapp, men kapitlen visas', !(await page.$('.player-cc')) && (await page.$$('.chapters button')).length === 2);
  const keys = () => page.$$eval('.watch dl kbd', ks => ks.map(k => k.textContent));
  const withoutCaptions = await keys();
  await page.goto(BASE + '#/kurs/c1/v2', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.player');
  const withCaptions = await keys();
  check('Listan med kortkommandon visar c bara när föreläsningen har textning', !withoutCaptions.includes('c') && withoutCaptions.length === 6
    && withCaptions.includes('c') && withCaptions.length === 7, `${withoutCaptions.join(' ')} / ${withCaptions.join(' ')}`);

  // ---------- Mobil ----------
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(BASE + '#/kurs/c1/v2', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.player');
  check('Mobil: ingen horisontell rullning på videosidan', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  const small = await page.$$eval('.player-controls button, .player-timeline', els => els.filter(el => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && (r.width < 24 || r.height < 24);
  }).length);
  check('Mobil: alla kontroller är minst 24 × 24 px (WCAG 2.5.8)', small === 0, `${small} för små`);

  check('Inga JS-fel', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  await restoreUserData();
  if (before === null) fs.rmSync(UPLOADS, { force: true });
  else fs.writeFileSync(UPLOADS, before);
  if (media) fs.rmSync(ROOT + media, { force: true });
}

for (const r of results) console.log(r.join('  '));
console.log(`${results.filter(r => r[0] === 'OK  ').length}/${results.length} OK`);
process.exitCode = results.every(r => r[0] === 'OK  ') ? 0 : 1;
