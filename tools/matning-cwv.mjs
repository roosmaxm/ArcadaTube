/*
 * Mäter Core Web Vitals för den byggda appen (dist/).
 *
 *   cd app && npm run build                (skapar dist/)
 *   ARCADATUBE_ROLL=student php -S localhost:8000 router.php   (i projektroten; i PowerShell:
 *     $env:ARCADATUBE_ROLL = "student"; php -S localhost:8000 router.php)
 *   node tools/matning-cwv.mjs
 *
 * Servern körs som student, eftersom PHP:s utvecklingsserver annars räknar alla
 * som lärare och lärarvyn hämtar utkasten också. Mätningarna i rapporten gäller
 * studentvyn. Kontot sätts till startdatan (tools/anvandardata.mjs) och återställs efteråt.
 *
 * 1. Lighthouse 12 mäter LCP, CLS och Total Blocking Time (TBT) för startsidan
 *    och videosidan, med inställningen för mobil (simulerad långsam 4G och
 *    fyra gånger långsammare processor) och för dator. Lighthouse laddar bara
 *    sidan och mäter därför inte INP; TBT är dess ersättning i labbet.
 * 2. Biblioteket web-vitals mäter INP i Chrome medan skriptet använder sidan:
 *    spelar, öppnar hastighetsmenyn, byter kapitel, slår på textning och söker.
 *    Det görs utan och med fyra gånger långsammare processor.
 *
 * Lighthouse körs tre gånger och INP fem gånger, och medianen redovisas. Resultatet sparas i
 * tools/resultat/cwv.json. Miljövariabler: SERVER och CHROME.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { getUserData, setUserData, STARTDATA } from './anvandardata.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tools/resultat');
const SERVER = process.env.SERVER || 'http://localhost:8000';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const RUNS = 3;
const PAGES = { startsidan: '#/', videosidan: '#/kurs/c1/v2' };
const wait = ms => new Promise(r => setTimeout(r, ms));
const median = xs => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
fs.mkdirSync(OUT, { recursive: true });

// Kontot har startdatan (fyra påbörjade föreläsningar) under alla mätningar och återställs efteråt
const userDataBefore = await getUserData(SERVER);
await setUserData(SERVER, STARTDATA);

// ---------- 1. Lighthouse ----------
const lighthouse = {};
for (const [name, hash] of Object.entries(PAGES)) {
  for (const preset of ['mobil', 'dator']) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      const file = path.join(OUT, `lighthouse-${name}-${preset}.json`);
      const args = ['-y', 'lighthouse@12', `${SERVER}/dist/index.html${hash}`, '--output=json', `--output-path=${file}`,
        '--only-categories=performance', '--quiet', '--chrome-flags=--headless=new'];
      if (preset === 'dator') args.push('--preset=desktop');
      execFileSync('npx', args, { shell: true, stdio: 'ignore', env: { ...process.env, CHROME_PATH: CHROME } });
      const report = JSON.parse(fs.readFileSync(file, 'utf8'));
      const a = report.audits;
      runs.push({
        score: Math.round(report.categories.performance.score * 100),
        lcp: a['largest-contentful-paint'].numericValue,
        cls: a['cumulative-layout-shift'].numericValue,
        tbt: a['total-blocking-time'].numericValue,
        fcp: a['first-contentful-paint'].numericValue,
        bytes: a['total-byte-weight'].numericValue
      });
    }
    lighthouse[`${name}/${preset}`] = Object.fromEntries(Object.keys(runs[0]).map(k => [k, median(runs.map(r => r[k]))]));
    console.log(name, preset, JSON.stringify(lighthouse[`${name}/${preset}`]));
  }
}

// ---------- 2. INP med web-vitals ----------
const vitalsScript = fs.readFileSync(path.join(ROOT, 'tools/node_modules/web-vitals/dist/web-vitals.iife.js'), 'utf8');
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });

async function measureInp(cpu) {
  await setUserData(SERVER, STARTDATA); // uppspelningen sparar positionen på kontot
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.evaluateOnNewDocument(vitalsScript);
  await page.evaluateOnNewDocument(() => {
    localStorage.clear();
    window.__vitals = {};
    addEventListener('DOMContentLoaded', () => {
      const keep = m => { window.__vitals[m.name] = m.value; };
      webVitals.onINP(keep, { reportAllChanges: true });
      webVitals.onLCP(keep, { reportAllChanges: true });
      webVitals.onCLS(keep, { reportAllChanges: true });
    });
  });
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await page.goto(`${SERVER}/dist/index.html#/kurs/c1/v2`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.player-controls');
  // Samma åtgärder som en student gör: spela, hastighet, kapitel, textning, söka
  await page.click('.player-controls .player-btn');
  await wait(800);
  await page.click('.player-speed-btn');
  await wait(300);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await wait(300);
  await page.click('.chapters li:nth-child(3) button');
  await wait(600);
  await page.click('.player-cc');
  await wait(300);
  await page.click('.player-controls .player-btn');
  await page.click('#q');
  await page.type('#q', 'react', { delay: 80 });
  await page.keyboard.press('Enter');
  await page.waitForSelector('main h1');
  await wait(800);
  const vitals = await page.evaluate(() => window.__vitals);
  await page.close();
  return vitals;
}

// INP varierar mer mellan körningar än de andra värdena, så den mäts fem gånger och alla värden sparas
const inp = {};
for (const cpu of [1, 4]) {
  const runs = [];
  for (let i = 0; i < 5; i++) runs.push(await measureInp(cpu));
  inp[`cpu${cpu}x`] = {
    INP: median(runs.map(r => r.INP ?? 0)), LCP: median(runs.map(r => r.LCP ?? 0)), CLS: median(runs.map(r => r.CLS ?? 0)),
    allaINP: runs.map(r => r.INP ?? 0)
  };
  console.log('web-vitals, processor', `${cpu}x`, JSON.stringify(inp[`cpu${cpu}x`]));
}
await browser.close();
await setUserData(SERVER, userDataBefore);

fs.writeFileSync(path.join(OUT, 'cwv.json'), JSON.stringify({
  datum: new Date().toISOString().slice(0, 10), körningar: RUNS, lighthouse, inp
}, null, 2));
