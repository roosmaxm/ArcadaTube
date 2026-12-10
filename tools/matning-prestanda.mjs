/*
 * Mäter hur mycket av videosidan som renderas om under uppspelning, spolning
 * och kapitelbyte (forskningsfråga 2). Mätningen körs mot profileringsbygget,
 * där React Profiler mäter renderingstiden, och jämför spelarens isolerade
 * lösning med en jämförelsevariant (?naiv) där sidan håller videons tid i
 * sitt eget tillstånd.
 *
 *   cd app && npm run build:profile        (skapar dist-profile/)
 *   ARCADATUBE_ROLL=student php -S localhost:8000 router.php   (i projektroten; i PowerShell:
 *     $env:ARCADATUBE_ROLL = "student"; php -S localhost:8000 router.php)
 *   node tools/matning-prestanda.mjs
 *
 * Servern körs som student, eftersom PHP:s utvecklingsserver annars räknar alla
 * som lärare och lärarvyn hämtar utkasten också. Mätningarna i rapporten gäller
 * studentvyn. Kontot sätts till startdatan (tools/anvandardata.mjs) och återställs efteråt.
 *
 * Processorn bromsas fyra gånger (CPU throttling i Chrome), så att tiderna
 * motsvarar en långsammare dator. Varje scenario körs fem gånger, och
 * medianen redovisas. Resultatet sparas i tools/resultat/prestanda.json.
 * Miljövariabler: SERVER (PHP-serverns adress) och CHROME (sökväg till Chrome).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { getUserData, setUserData, STARTDATA } from './anvandardata.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = process.env.SERVER || 'http://localhost:8000';
const RUNS = 5;
const wait = ms => new Promise(r => setTimeout(r, ms));
const median = xs => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const userDataBefore = await getUserData(SERVER);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio']
});

// Öppnar föreläsning 3 (52 min, fem kapitel) i början av videon och nollställer räknarna
async function open(variant) {
  // Uppspelningen sparar positionen på kontot, så startdatan sätts före varje mätning
  await setUserData(SERVER, STARTDATA);
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.evaluateOnNewDocument(() => {
    localStorage.clear();
    window.__profile = [];
    window.__renders = {};
  });
  const query = variant === 'naiv' ? '?naiv' : '';
  await page.goto(`${SERVER}/dist-profile/index.html${query}#/kurs/c1/v3`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.querySelector('.player-video')?.readyState >= 2, { timeout: 15000 });
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await wait(500);
  await page.evaluate(() => { window.__profile.length = 0; window.__renders = {}; });
  return page;
}

async function collect(page) {
  return page.evaluate(() => {
    const commits = window.__profile.filter(p => p.id === 'videosidan');
    return {
      commits: commits.length,
      renderMs: commits.reduce((s, p) => s + p.ms, 0),
      renders: { ...window.__renders }
    };
  });
}

const scenarios = {
  // Tio sekunders uppspelning från början
  uppspelning: async page => {
    await page.$eval('.player-video', v => v.play());
    await wait(10000);
    await page.$eval('.player-video', v => v.pause());
  },
  // Tjugo steg på fem sekunder med pil höger på tidslinjen
  spolning: async page => {
    await page.focus('.player-timeline');
    for (let i = 0; i < 20; i++) { await page.keyboard.press('ArrowRight'); await wait(100); }
  },
  // Klick på vart och ett av de fem kapitlen; videon spelas en sekund efter varje hopp
  kapitelbyte: async page => {
    const count = await page.$$eval('.chapters button', bs => bs.length);
    for (let i = count; i >= 1; i--) {
      await page.click(`.chapters li:nth-child(${i}) button`);
      await wait(1000);
    }
    await page.$eval('.player-video', v => v.pause());
  }
};

const results = {};
for (const [name, run] of Object.entries(scenarios)) {
  for (const variant of ['isolerad', 'naiv']) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      const page = await open(variant);
      await run(page);
      await wait(300);
      runs.push(await collect(page));
      await page.close();
    }
    const parts = [...new Set(runs.flatMap(r => Object.keys(r.renders)))].sort();
    results[`${name}/${variant}`] = {
      commits: median(runs.map(r => r.commits)),
      renderMs: Math.round(median(runs.map(r => r.renderMs)) * 10) / 10,
      renders: Object.fromEntries(parts.map(p => [p, median(runs.map(r => r.renders[p] || 0))]))
    };
  }
}
await browser.close();
await setUserData(SERVER, userDataBefore);

fs.mkdirSync(path.join(ROOT, 'tools/resultat'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'tools/resultat/prestanda.json'), JSON.stringify({
  datum: new Date().toISOString().slice(0, 10), cpuThrottling: 4, korningar: RUNS, föreläsning: 'v3', resultat: results
}, null, 2));

for (const [key, r] of Object.entries(results)) {
  console.log(`\n${key}: ${r.commits} commits, ${r.renderMs} ms rendering totalt`);
  console.log('  ' + Object.entries(r.renders).map(([p, n]) => `${p} ${n}`).join(', '));
}
