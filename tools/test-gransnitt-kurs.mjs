/*
 * Testar att läraren kan skapa en ny kurs (spellista): först API:t direkt
 * och sedan formuläret i Chrome headless. Kräver samma servrar som
 * test-gransnitt.mjs.
 *
 *   node tools/test-gransnitt-kurs.mjs
 *
 * Miljövariabler: BASE (appens adress), SERVER (PHP-serverns adress) och
 * CHROME (sökväg till Chrome). Testet återställer api/data/courses.json
 * efteråt, så att kurser som användaren själv har skapat lämnas kvar.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { mockRole } from './roll.mjs';
import { withUserData } from './anvandardata.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..') + '/';
const BASE = process.env.BASE || 'http://localhost:5173/';
const API = (process.env.SERVER || 'http://localhost:8000') + '/api';
const COURSES = ROOT + 'api/data/courses.json';
const before = fs.existsSync(COURSES) ? fs.readFileSync(COURSES, 'utf8') : null;
const results = [];
const check = (name, ok, extra = '') => results.push([ok ? 'OK  ' : 'FAIL', name, extra]);
const wait = ms => new Promise(r => setTimeout(r, ms));
const post = async body => {
  const res = await fetch(`${API}/courses.php`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

try {
  // ---------- API ----------
  // Läraren kommer från inloggningen (lokalt ett fast namn), inte från anropet
  const me = await (await fetch(`${API}/me.php`)).json();
  const empty = await post({});
  check('API: tomma uppgifter ger 422 med fälten', empty.status === 422 && ['name', 'code', 'color'].every(f => empty.body.fields?.[f]) && !empty.body.fields?.teacher, JSON.stringify(empty.body));
  const taken = await post({ name: 'Kopia', code: 'it-2041', color: '#3b5bdb' });
  check('API: en kurskod som redan finns ger 422', taken.status === 422 && !!taken.body.fields?.code, JSON.stringify(taken.body));
  const created = await post({ name: 'API-test kurs', code: 'API-1', teacher: 'Påhittad lärare', color: '#7048E8', description: 'Skapad av testet' });
  check('API: kursen skapas (201)', created.status === 201 && created.body.id && created.body.playlist?.length === 0 && created.body.color === '#7048e8', JSON.stringify(created.body));
  const all = await (await fetch(`${API}/courses.php?lang=en`)).json();
  check('API: läraren är den inloggade, inte namnet i anropet', !!me.name && all.some(c => c.id === created.body.id && c.teacher === me.name), `me.name=${me.name}`);
  check('API: andra metoder än GET och POST ger 405', (await fetch(`${API}/courses.php`, { method: 'PUT' })).status === 405);

  // ---------- Gränssnittet ----------
  const restoreUserData = await withUserData(API.slice(0, -'/api'.length));
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  await page.setViewport({ width: 1366, height: 900 });
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.evaluate(() => localStorage.clear());
  await page.goto(BASE + '?r=1#/studio', { waitUntil: 'networkidle0' });
  await page.click('a[href="#/studio/ny-kurs"]');
  await page.waitForSelector('#c-name');

  await page.click('.upload-form button[type="submit"]');
  await wait(200);
  check('Tomt formulär: två fel och fokus på namnet', (await page.$$('.field-err')).length === 2 && await page.evaluate(() => document.activeElement?.id === 'c-name'));
  check('Förvald färg är den första som ingen kurs har', await page.$eval('input[name="color"]:checked', el => el.value) === '#364fc7');
  check('Formuläret visar läraren från inloggningen', (await page.$eval('#c-teacher', el => el.textContent)).includes(me.name) && !(await page.$('input[name="teacher"]')));

  await page.type('#c-name', 'UI-test kurs');
  await page.type('#c-code', 'IT-2041');
  await page.click('.upload-form button[type="submit"]');
  await wait(200);
  check('Upptagen kurskod: fel och fokus på koden', await page.evaluate(() => document.activeElement?.id === 'c-code') && (await page.$eval('#c-code', el => el.getAttribute('aria-invalid'))) === 'true');

  await page.$eval('#c-code', el => el.select());
  await page.type('#c-code', 'UI-1');
  await page.click('input[name="color"][value="#c2255c"]');
  await page.click('.upload-form button[type="submit"]');
  await page.waitForSelector('#done-h', { timeout: 10000 });
  check('Kursen skapas och fokus flyttas till bekräftelsen', await page.evaluate(() => document.activeElement?.id === 'done-h'));
  await page.waitForFunction(() => [...document.querySelectorAll('#sidebar .nav-course')].some(a => a.textContent === 'UI-test kurs'), { timeout: 5000 }).catch(() => {});
  check('Sidomenyn visar kursen utan omladdning', await page.$$eval('#sidebar .nav-course', els => els.some(a => a.textContent === 'UI-test kurs')));
  const saved = JSON.parse(fs.readFileSync(COURSES, 'utf8')).find(c => c.name === 'UI-test kurs');
  check('Kursen sparas med vald färg och läraren från inloggningen', saved?.color === '#c2255c' && saved?.code === 'UI-1' && saved?.teacher === me.name, JSON.stringify(saved));

  await page.click('.form-actions a.btn-primary');
  await page.waitForSelector('#f-courseId');
  check('Uppladdningen har kursen förvald', await page.$eval('#f-courseId', el => el.value) === saved?.id);

  await page.goto(BASE + '#/kurs/' + saved?.id, { waitUntil: 'networkidle0' });
  check('Kurssidan visar den tomma kursen', (await page.$eval('.page-title', el => el.textContent)) === 'UI-test kurs' && !!(await page.$('.empty')));
  await page.goto(BASE + '#/studio', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.courses-table tbody tr', { timeout: 5000 }).catch(() => {});
  const rows = await page.$$eval('.courses-table tbody tr', trs => trs.map(r => [r.querySelector('.t-title')?.textContent, r.querySelector('.num')?.textContent]));
  check('Studio listar kursen med 0 föreläsningar', rows.some(([name, n]) => name === 'UI-test kurs' && n === '0'), JSON.stringify(rows));

  // Mobil och mörkt tema
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await page.goto(BASE + '#/studio/ny-kurs', { waitUntil: 'networkidle0' });
  check('Mobil: ingen horisontell rullning i formuläret', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await page.goto(BASE + '#/studio', { waitUntil: 'networkidle0' });
  check('Mobil: ingen horisontell rullning i Studio', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));

  const setRole = await mockRole(page);
  await setRole('student');
  await page.goto(BASE + '#/studio/ny-kurs', { waitUntil: 'networkidle0' });
  await page.waitForSelector('main .notice, #c-name');
  check('Studenten ser inte formuläret', !!(await page.$('.notice')) && !(await page.$('#c-name')));
  await browser.close();
  await restoreUserData();
  check('Inga fel i webbläsaren', errors.length === 0, errors.join(' | '));
} finally {
  if (before === null) fs.rmSync(COURSES, { force: true });
  else fs.writeFileSync(COURSES, before);
}

for (const r of results) console.log(r.join('  '));
console.log(`${results.filter(r => r[0] === 'OK  ').length}/${results.length} OK`);
process.exitCode = results.every(r => r[0] === 'OK  ') ? 0 : 1;
