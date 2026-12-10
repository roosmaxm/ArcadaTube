/*
 * Testar att rollen kommer från servern (api/me.php) i Chrome headless.
 *
 *   php -S localhost:8000 router.php     (i projektroten)
 *   cd app && npm run dev                (Vite på localhost:5173)
 *   node tools/test-gransnitt-roll.mjs
 *
 * Lokalt räknas alla som lärare, så testet byter ut serverns svar från me.php
 * i webbläsaren och prövar en student, en lärare och en server som inte svarar.
 * Rollen går inte att byta i gränssnittet; sidhuvudet visar den som en etikett.
 * Miljövariabler: BASE (appens adress) och CHROME (sökväg till Chrome).
 */
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE || 'http://localhost:5173/';
const results = [];
const check = (name, ok, extra = '') => { results.push([ok ? 'OK  ' : 'FAIL', name, extra]); };

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true
});
const errors = [];

// Öppnar appen med ett eget svar från me.php (null = servern svarar 500)
async function openAs(me, hash) {
  const page = await browser.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.setRequestInterception(true);
  page.on('request', req => {
    if (!req.url().includes('/api/me.php')) return req.continue();
    if (me === null) return req.respond({ status: 500, contentType: 'application/json', body: '{"error":"test"}' });
    req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(me) });
  });
  // En gammal sparad rollväljare (före 9.12.2026) ska inte påverka något
  await page.evaluateOnNewDocument(() => localStorage.setItem('arcadatube.app.role', '"teacher"'));
  await page.goto(BASE + '#' + hash, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => {
    const main = document.querySelector('main');
    return main && main.children.length && !main.querySelector('p.status-msg[role="status"]');
  }, { timeout: 10000 });
  return page;
}

const has = (page, sel) => page.$(sel).then(Boolean);
const text = (page, sel) => page.$eval(sel, el => el.textContent.trim()).catch(() => null);

const badge = page => text(page, '.topbar .role-badge');
const noSwitch = page => page.$('.topbar [aria-pressed], .topbar .role-switch').then(el => !el);

// Student: etiketten Student, ingen rollväljare, ingen Studio i menyn och en förklaring på Studio
let page = await openAs({ user: 'student1', teacher: false }, '/studio');
check('Student: sidhuvudet visar Student', (await badge(page) || '').endsWith('Student'), await badge(page));
check('Student: ingen rollväljare', await noSwitch(page));
check('Student: Studio visar att den är för lärare', /teachers only/i.test(await text(page, 'main h1') || ''));
check('Student: förklaringen nämner inte rollbyte', !/switch the role/i.test(await text(page, 'main .notice p') || ''));
check('Student: ingen länk till Studio i menyn', !(await has(page, '#sidebar a[href="#/studio"]')));
await page.close();

// Lärare: etiketten Teacher, ingen rollväljare och Studio öppnas
page = await openAs({ user: 'bistromd', teacher: true }, '/studio');
check('Lärare: sidhuvudet visar Teacher', (await badge(page) || '').endsWith('Teacher'), await badge(page));
check('Lärare: etiketten har namnet Role för skärmläsare', /^Role:\s*Teacher$/.test(await badge(page) || ''), await badge(page));
check('Lärare: ingen rollväljare', await noSwitch(page));
check('Lärare: Studio öppnas', /studio/i.test(await text(page, 'main h1') || ''), await text(page, 'main h1'));
check('Lärare: länk till Studio i menyn', await has(page, '#sidebar a[href="#/studio"]'));
await page.close();

// Servern svarar inte: behandlas som student
page = await openAs(null, '/');
check('Fel från me.php: sidhuvudet visar Student', (await badge(page) || '').endsWith('Student'), await badge(page));
check('Fel från me.php: ingen Studio i menyn', !(await has(page, '#sidebar a[href="#/studio"]')));
await page.close();

await browser.close();
check('Inga JS-fel', errors.length === 0, errors.join(' | '));
for (const [s, n, e] of results) console.log(s, n, e);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed} av ${results.length} kontroller gick igenom`);
process.exit(failed ? 1 : 0);
