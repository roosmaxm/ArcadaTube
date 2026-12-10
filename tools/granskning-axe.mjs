/*
 * Automatisk tillgänglighetsgranskning med axe-core (WCAG 2.0–2.2, nivå A och AA).
 * Går igenom alla sidor i den byggda appen i ljust och mörkt tema, på dator och
 * mobil, och för videosidan också med textning och hastighetsmenyn öppna.
 *
 *   cd app && npm run build                (skapar dist/)
 *   php -S localhost:8000 router.php       (i projektroten)
 *   node tools/granskning-axe.mjs
 *
 * Lokalt räknas användaren som lärare, så också lärarsidorna granskas.
 * Resultatet sparas i tools/resultat/axe.json. Miljövariabler: SERVER och CHROME.
 * En automatisk granskning hittar bara en del av bristerna; resten kräver
 * manuell kontroll med tangentbord och skärmläsare.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { STARTDATA, withUserData } from './anvandardata.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = process.env.SERVER || 'http://localhost:8000';
const AXE = fs.readFileSync(path.join(ROOT, 'tools/node_modules/axe-core/axe.min.js'), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const wait = ms => new Promise(r => setTimeout(r, ms));

// En uppladdad föreläsning behövs för redigeringssidan; den första i uploads.json används om den finns
const uploads = fs.existsSync(path.join(ROOT, 'api/data/uploads.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'api/data/uploads.json'), 'utf8')) : [];
const PAGES = {
  startsidan: '#/', kurser: '#/kurser', kurssidan: '#/kurs/c1', videosidan: '#/kurs/c1/v2', sok: '#/sok?q=react',
  historik: '#/historik', sparade: '#/sparade', studio: '#/studio', uppladdning: '#/studio/ladda-upp', 'ny kurs': '#/studio/ny-kurs',
  ...(uploads[0] ? { 'redigera föreläsning': `#/studio/redigera/${uploads[0].id}` } : {}),
  'saknas (404)': '#/finns-inte'
};
// Tillstånd som inte syns när sidan laddas
const STATES = {
  'videosidan med textning och meny': async page => {
    await page.click('.player-cc');
    await page.click('.player-speed-btn');
    await page.waitForSelector('[role="menu"]');
  },
  'uppladdning med fel i formuläret': async page => {
    await page.click('.upload-form button[type="submit"]');
    await wait(200);
  },
  // En vald kurs: knappen i läget Subscribed, statusraden och kursen under My courses
  'kurser med en prenumeration': async page => {
    await page.click('.course-item button.subscribe');
    await wait(200);
  },
  'mobil med utfälld meny': async page => {
    await page.click('.topbar .icon-btn');
    await wait(300);
  }
};

// Kontot har startdatan, så att sidan Continue watching har innehåll
const restoreUserData = await withUserData(SERVER, STARTDATA);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });

async function audit(hash, { theme, width, prepare }) {
  const page = await browser.newPage();
  await page.setViewport({ width, height: 900, isMobile: width < 600, hasTouch: width < 600 });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
  await page.evaluateOnNewDocument(() => localStorage.clear());
  await page.goto(`${SERVER}/dist/index.html${hash}`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.querySelector('main')?.children.length && !document.querySelector('main p.status-msg[role="status"]'), { timeout: 10000 }).catch(() => {});
  await wait(300);
  if (prepare) await prepare(page);
  await page.addScriptTag({ content: AXE });
  const result = await page.evaluate(tags => axe.run(document, { runOnly: { type: 'tag', values: tags } }), TAGS);
  await page.close();
  return {
    passes: result.passes.length,
    incomplete: result.incomplete.map(r => ({ id: r.id, nodes: r.nodes.length })),
    violations: result.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map(n => n.target.join(' ')) }))
  };
}

const results = {};
for (const theme of ['light', 'dark']) {
  for (const [name, hash] of Object.entries(PAGES)) {
    results[`${name} (${theme}, dator)`] = await audit(hash, { theme, width: 1366 });
  }
  results[`videosidan med textning och meny (${theme})`] = await audit(PAGES.videosidan, { theme, width: 1366, prepare: STATES['videosidan med textning och meny'] });
  results[`uppladdning med fel i formuläret (${theme})`] = await audit(PAGES.uppladdning, { theme, width: 1366, prepare: STATES['uppladdning med fel i formuläret'] });
  results[`kurser med en prenumeration (${theme})`] = await audit(PAGES.kurser, { theme, width: 1366, prepare: STATES['kurser med en prenumeration'] });
  results[`videosidan (${theme}, mobil)`] = await audit(PAGES.videosidan, { theme, width: 390 });
  results[`startsidan mobil med utfälld meny (${theme})`] = await audit(PAGES.startsidan, { theme, width: 390, prepare: STATES['mobil med utfälld meny'] });
}
await browser.close();
await restoreUserData();

fs.mkdirSync(path.join(ROOT, 'tools/resultat'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'tools/resultat/axe.json'), JSON.stringify({ datum: new Date().toISOString().slice(0, 10), taggar: TAGS, resultat: results }, null, 2));

let total = 0;
for (const [name, r] of Object.entries(results)) {
  total += r.violations.length;
  const list = r.violations.map(v => `${v.id} (${v.impact}, ${v.nodes.length})`).join(', ') || 'inga brister';
  console.log(`${name.padEnd(48)} ${String(r.passes).padStart(3)} regler godkända | ${list}${r.incomplete.length ? ' | att granska manuellt: ' + r.incomplete.map(i => i.id).join(', ') : ''}`);
}
console.log(`\n${Object.keys(results).length} granskningar, ${total} regelbrott sammanlagt`);
