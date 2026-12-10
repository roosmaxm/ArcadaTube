/*
 * Testar sidan Courses och prenumerationerna i Chrome headless: alla kurser att
 * bläddra bland, knappen Subscribe på kurslistan, kurssidan och videosidan, och
 * att kurserna man prenumererar på visas under "My courses" i sidomenyn.
 *
 *   php -S localhost:8000 router.php     (i projektroten)
 *   cd app && npm run dev                (Vite på localhost:5173)
 *   node tools/test-gransnitt-kurser.mjs
 *
 * Prenumerationerna sparas i webbläsaren (localStorage), så testet ändrar inga
 * filer på servern. Miljövariabler: BASE (appens adress) och CHROME (sökväg till Chrome).
 */
import puppeteer from 'puppeteer-core';
import { mockRole } from './roll.mjs';
import { getUserData, setUserData, withUserData } from './anvandardata.mjs';

const BASE = process.env.BASE || 'http://localhost:5173/';
const SERVER = process.env.SERVER || 'http://localhost:8000';
const KEY = 'arcadatube.app.subscriptions';
const results = [];
const check = (name, ok, extra = '') => { results.push([ok ? 'OK  ' : 'FAIL', name, extra]); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// Kontots data (api/userdata.php) börjar tom och återställs efteråt
const restoreUserData = await withUserData(SERVER);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true
});
const errors = [];
const page = await browser.newPage();
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
// Lokalt räknas alla som lärare; prenumerationerna ska fungera för studenter
const setRole = await mockRole(page, 'student');
await page.setViewport({ width: 1366, height: 900 });
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);

let n = 0;
// ?r= gör att sidan laddas om, så att appen läser localStorage på nytt
const go = async hash => { await page.goto(`${BASE}?r=${++n}#${hash}`, { waitUntil: 'networkidle0' }); await wait(150); };
const menu = () => page.$$eval('#sidebar .nav-course', els => els.map(a => a.textContent));
const button = name => page.$$eval('.course-item', (items, name) => {
  const li = items.find(i => i.querySelector('.course-name').textContent === name);
  const b = li?.querySelector('button.subscribe');
  return b && { pressed: b.getAttribute('aria-pressed'), text: b.textContent };
}, name);
const click = name => page.$$eval('.course-item', (items, name) => {
  items.find(i => i.querySelector('.course-name').textContent === name).querySelector('button.subscribe').click();
}, name);

await page.goto(BASE, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());

// ---------- Sidomenyn utan prenumerationer ----------
await go('/');
check('Sidomenyn: länken Courses finns efter Home',
  await page.$$eval('#sidebar > a.nav-item', els => els[1]?.getAttribute('href') === '#/kurser' && els[1].textContent === 'Courses'));
check('Sidomenyn: My courses visar ett tips och inga kurser utan prenumerationer',
  (await menu()).length === 0 && /Subscribe to a course/.test(await page.$eval('#sidebar .nav-hint', el => el.textContent).catch(() => '')));

// ---------- Sidan Courses ----------
await page.click('#sidebar a[href="#/kurser"]');
await page.waitForSelector('.course-item');
check('Courses: rubriken och sidans titel', (await page.$eval('h1', el => el.textContent)) === 'Courses' && (await page.title()).startsWith('Courses'));
check('Courses: menylänken är markerad som aktuell sida', await page.$eval('#sidebar a[href="#/kurser"]', el => el.getAttribute('aria-current') === 'page'));
const items = await page.$$eval('.course-item', els => els.map(li => ({
  name: li.querySelector('h2.course-name a')?.textContent, href: li.querySelector('h2.course-name a')?.getAttribute('href'),
  meta: li.querySelector('.card-meta')?.textContent, button: li.querySelector('button.subscribe')?.textContent
})));
check('Courses: alla fyra kurserna med rubrik (h2), länk och knapp', items.length === 4
  && items.every(i => i.name && i.href?.startsWith('#/kurs/') && i.button?.startsWith('Subscribe')), JSON.stringify(items.map(i => i.name)));
check('Courses: kod, lärare och antal föreläsningar', /^IT-2041 · Anna Lindholm · \d+ lectures$/.test(items[0].meta), items[0].meta);
check('Courses: knapparna har kursens namn för skärmläsare', items.every(i => i.button === `Subscribe: ${i.name}`), items[0].button);
check('Courses: ingen kurs är vald från början', await page.$$eval('button.subscribe', bs => bs.every(b => b.getAttribute('aria-pressed') === 'false')));

// ---------- Prenumerera ----------
await click('Databases and SQL');
await wait(100);
const db = await button('Databases and SQL');
check('Subscribe: knappen visar Subscribed och aria-pressed="true"', db.pressed === 'true' && db.text.startsWith('Subscribed'), JSON.stringify(db));
check('Subscribe: statusraden meddelar ändringen', (await page.$eval('.courses-notice', el => el.getAttribute('role') === 'status' && el.textContent))
  === 'Added “Databases and SQL” to My courses');
check('Subscribe: kursen syns direkt under My courses, utan omladdning', JSON.stringify(await menu()) === '["Databases and SQL"]' && !(await page.$('#sidebar .nav-hint')));
await click('Web development with React');
await wait(100);
check('Subscribe: My courses följer kursernas ordning', JSON.stringify(await menu()) === '["Web development with React","Databases and SQL"]', JSON.stringify(await menu()));
check('Subscribe: sparas i webbläsaren', JSON.stringify(JSON.parse(await page.evaluate(k => localStorage.getItem(k), KEY)).sort()) === '["c1","c3"]');
await wait(300);
check('Subscribe: sparas på kontot', JSON.stringify((await getUserData(SERVER)).subscriptions) === '["c3","c1"]', JSON.stringify((await getUserData(SERVER)).subscriptions));
await go('/kurser');
check('Subscribe: finns kvar efter omladdning', (await menu()).length === 2 && (await button('Databases and SQL')).pressed === 'true');

// Tangentbordet: Tab till knappen och mellanslag
await page.focus('.course-item:nth-child(2) button.subscribe');
await page.keyboard.press('Space');
await wait(100);
check('Tangentbordet: mellanslag prenumererar', (await button('Human–computer interaction')).pressed === 'true' && (await menu()).includes('Human–computer interaction'));
await page.keyboard.press('Enter');
await wait(100);
check('Tangentbordet: Enter avslutar prenumerationen', (await button('Human–computer interaction')).pressed === 'false'
  && (await page.$eval('.courses-notice', el => el.textContent)) === 'Removed “Human–computer interaction” from My courses');

// ---------- Kurssidan och videosidan ----------
await page.click('#sidebar a.nav-course');
await page.waitForSelector('.course-head');
const head = await page.$eval('.course-head button.subscribe', b => ({ pressed: b.getAttribute('aria-pressed'), text: b.textContent }));
check('Kurssidan: knappen bredvid rubriken visar läget', head.pressed === 'true' && head.text === 'Subscribed: Web development with React', JSON.stringify(head));
await go('/kurs/c1/v2');
await page.waitForSelector('.channel button.subscribe');
check('Videosidan: knappen bredvid kursens namn', (await page.$eval('.channel button.subscribe', b => b.getAttribute('aria-pressed'))) === 'true');
await page.click('.channel button.subscribe');
await wait(100);
check('Videosidan: avsluta prenumerationen, med meddelande och utan kursen i menyn',
  (await page.$eval('.watch-notice', el => el.textContent)) === 'Removed “Web development with React” from My courses'
  && JSON.stringify(await menu()) === '["Databases and SQL"]');

// En kurs som inte finns längre (till exempel borttagen) visas inte
await setUserData(SERVER, { subscriptions: ['c3', 'finns-inte'] });
await go('/');
check('En sparad kurs som inte finns visas inte i menyn', JSON.stringify(await menu()) === '["Databases and SQL"]');

// En annan flik: ändringen följer med via händelsen storage
const other = await browser.newPage();
await other.goto(BASE + '#/kurser', { waitUntil: 'networkidle0' });
await other.evaluate(() => [...document.querySelectorAll('.course-item')].find(i => i.textContent.includes('Algorithms')).querySelector('button.subscribe').click());
await wait(300);
check('En annan flik: menyn uppdateras utan omladdning', (await menu()).includes('Algorithms and data structures'), JSON.stringify(await menu()));
await other.close();

// ---------- Lärare ----------
await setRole('teacher');
check('Läraren: samma meny och knappar', (await menu()).length === 2 && !!(await page.$('#sidebar a[href="#/kurser"]')));

// ---------- Mobil och mörkt tema ----------
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await go('/kurser');
check('Mobil: ingen horisontell rullning', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
const sizes = await page.$$eval('button.subscribe', bs => bs.map(b => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height); }));
check('Mobil: knapparna är minst 24 px (WCAG 2.5.8)', sizes.every(s => s >= 24), JSON.stringify(sizes));
const below = await page.$eval('.course-item', li => li.querySelector('button.subscribe').getBoundingClientRect().top >= li.querySelector('.course-desc').getBoundingClientRect().bottom - 1);
check('Mobil: knappen ligger under kursens text', below);
await page.setViewport({ width: 1366, height: 900 });
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
await go('/kurser');
const dark = await page.$eval('button.subscribe[aria-pressed="true"]', b => [getComputedStyle(b).backgroundColor, getComputedStyle(b).color]);
check('Mörkt tema: vald knapp har ljus bakgrund och mörk text', dark[0] === 'rgb(236, 239, 243)' && dark[1] === 'rgb(18, 20, 23)', JSON.stringify(dark));

await page.evaluate(() => localStorage.clear());
await browser.close();
await restoreUserData();
check('Inga JS-fel', errors.length === 0, errors.join(' | '));
for (const [s, name, e] of results) console.log(s, name, e);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed} av ${results.length} kontroller gick igenom`);
process.exit(failed ? 1 : 0);
