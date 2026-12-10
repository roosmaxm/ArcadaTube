/*
 * Laddar upp ett utkast genom React-appens uppladdningssida i Chrome headless och
 * kontrollerar att läraren kan spela upp det och att studenten inte ser det.
 * Kräver samma servrar som test-gransnitt.mjs.
 *
 *   node tools/test-gransnitt-uppladdning.mjs
 *
 * Testet tar bara bort sina egna föreläsningar och filer. Egna uppladdningar
 * i api/data/uploads.json och uploads/ lämnas kvar.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { mockRole } from './roll.mjs';
import fs from 'node:fs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..') + '/';
const BASE = process.env.BASE || 'http://localhost:5173/';
const results = [];
const UPLOADS = ROOT + 'api/data/uploads.json';
const before = fs.existsSync(UPLOADS) ? fs.readFileSync(UPLOADS, 'utf8') : null;
const keep = new Set(before ? JSON.parse(before).map(l => l.id) : []);
const check = (n, ok, x = '') => results.push([ok ? 'OK  ' : 'FAIL', n, x]);
const wait = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
await page.setViewport({ width: 1366, height: 900 });
await page.goto(BASE, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.goto(BASE + '?r=1#/studio/ladda-upp', { waitUntil: 'networkidle0' });
await page.waitForSelector('.upload-form');
const input = await page.$('input[type="file"]');
await input.uploadFile(ROOT + 'testdata/media/v1.mp4');
await wait(800);
check('Titel fylls i från filnamnet', await page.$eval('#f-title', el => el.value) === 'v1');
check('Längd läses ur filen', /min/.test(await page.$eval('.drop span', el => el.textContent)), await page.$eval('.drop span', el => el.textContent));
await page.waitForSelector('.thumb-preview img', { timeout: 5000 }).catch(() => {});
check('Förhandsvisning av miniatyren (första bilden, 640 px)', await page.$eval('.thumb-preview img', img => img.naturalWidth === 640 && img.src.startsWith('data:image/jpeg')).catch(() => false));
await page.$eval('#f-title', el => el.select());
await page.type('#f-title', 'UI-test utkast');
await page.select('#f-courseId', 'c1');
await page.click('.radio:nth-of-type(2) input');
await page.click('.upload-form button[type="submit"]');
await page.waitForSelector('#done-h', { timeout: 20000 });
check('Uppladdningen blir klar', true);
check('Fokus på bekräftelsen', await page.evaluate(() => document.activeElement?.id === 'done-h'));
const href = await page.$eval('.form-actions a.btn-primary', a => a.getAttribute('href'));
await page.click('.form-actions a.btn-primary');
await page.waitForSelector('.watch-title', { timeout: 10000 });
check('Läraren ser utkastet', (await page.$eval('.watch-title', el => el.textContent)) === 'UI-test utkast', href);
check('Utkastmärke på videosidan', !!(await page.$('.desc-box .badge-draft')));
check('Ingen demotext på en uppladdad video', !(await page.$('.demo-note')));
const ok = await page.$eval('video.player-video', v => new Promise(res => { if (v.readyState >= 1) return res(true); v.onloadedmetadata = () => res(true); v.onerror = () => res(false); setTimeout(() => res(false), 5000); }));
check('Den uppladdade videon spelas upp', ok);
const poster = await page.$eval('video.player-video', v => v.getAttribute('poster') || '');
check('Den uppladdade videon har sin miniatyr som poster', /\/uploads\/[0-9a-f]{24}\.jpg$/.test(poster), poster);
const setRole = await mockRole(page);
await setRole('student');
await wait(800);
check('Studenten ser inte utkastet', !!(await page.$('main .status-msg')) && !(await page.$('.watch-title')));
await browser.close();
// Städa: tar bara bort testets egna föreläsningar och filer, användarens uppladdningar lämnas kvar
const after = JSON.parse(fs.readFileSync(UPLOADS, 'utf8'));
for (const l of after) if (!keep.has(l.id)) for (const file of [l.media, l.thumb]) if (file) fs.rmSync(ROOT + file, { force: true });
if (before === null) fs.rmSync(UPLOADS, { force: true }); else fs.writeFileSync(UPLOADS, before);
check('Inga fel', errors.length === 0, errors.join(' | '));
for (const r of results) console.log(r.join('  '));
console.log('uploads/ efter städning:', fs.readdirSync(ROOT + 'uploads'));
process.exitCode = results.every(r => r[0] === 'OK  ') ? 0 : 1;
