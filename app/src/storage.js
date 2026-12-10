import { useEffect, useState, useSyncExternalStore } from 'react';

/*
 * Lagring för användaren, i två delar:
 * - Kontots data: tittarhistoriken (position per föreläsning), sparade föreläsningar
 *   och prenumerationer. Den sparas på servern (api/userdata.php) under användarnamnet
 *   från inloggningen, så att den följer med mellan enheter. En kopia i localStorage
 *   gör att sidan visar den direkt och att den fungerar utan server.
 * - Enhetens val, som tema och autouppspelning (useStoredState). De sparas bara i
 *   webbläsaren, eftersom en mobil och en dator kan behöva olika val.
 * Prefixet skiljer appens data från den klickbara prototypens (arcadatube.*).
 */
const PREFIX = 'arcadatube.app.';

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback; // privat läge eller blockerad lagring
  }
}

export function save(key, value) {
  try {
    if (value === null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch { /* ignoreras */ }
}

export function useStoredState(key, initial) {
  const [value, setValue] = useState(() => load(key, initial));
  useEffect(() => save(key, value), [key, value]);
  return [value, setValue];
}

/* ---------- Kontots data ---------- */

// Under utvecklingen skickar Vite /api vidare till PHP-servern; den byggda appen når API:t bredvid dist/
const API = import.meta.env?.DEV ? '/api' : '../api';
const KEYS = ['progress', 'history', 'saved', 'subscriptions'];
const HISTORY_MAX = 30;

const readLocal = () => ({
  progress: load('progress', {}), history: load('history', []), saved: load('saved', []), subscriptions: load('subscriptions', [])
});

let data = readLocal();
let ready = false;        // true när servern har svarat (eller inte gick att nå)
let markReady;
const readyPromise = new Promise(resolve => { markReady = resolve; });
let synced = false;       // true när servern tar emot ändringar för den inloggade användaren
let pending = load('pending', null); // ändringar som inte har nått servern än
let timer = null;
let due = Infinity;
let sending = false;
const listeners = new Set();

const notify = () => listeners.forEach(fn => fn());

function setData(next) {
  data = next;
  KEYS.forEach(k => save(k, next[k]));
  notify();
}

// Samma regler som på servern (apply_user_changes() i api/lib.php): en ny position flyttar
// föreläsningen först i historiken, en sparad föreläsning hamnar först och en ny prenumeration sist.
function applyChanges(d, changes) {
  if (!changes) return d;
  let { progress, history, saved, subscriptions } = d;
  for (const [id, seconds] of Object.entries(changes.progress || {})) {
    progress = { ...progress, [id]: seconds };
    history = [id, ...history.filter(x => x !== id)].slice(0, HISTORY_MAX);
  }
  for (const [id, on] of Object.entries(changes.saved || {})) {
    saved = saved.filter(x => x !== id);
    if (on) saved = [id, ...saved];
  }
  for (const [id, on] of Object.entries(changes.subscriptions || {})) {
    if (on && !subscriptions.includes(id)) subscriptions = [...subscriptions, id];
    if (!on) subscriptions = subscriptions.filter(x => x !== id);
  }
  return { progress, history, saved, subscriptions };
}

// Lägger ihop två omgångar ändringar. Det som ändrades senast hamnar sist, så att
// servern tar ändringarna i samma ordning som de gjordes.
function mergeChanges(a, b) {
  if (!a) return b;
  if (!b) return a;
  const out = {};
  for (const key of ['progress', 'saved', 'subscriptions']) {
    const merged = { ...(a[key] || {}) };
    for (const [id, value] of Object.entries(b[key] || {})) {
      delete merged[id];
      merged[id] = value;
    }
    if (Object.keys(merged).length) out[key] = merged;
  }
  return out;
}

function change(changes, delay) {
  setData(applyChanges(data, changes));
  pending = mergeChanges(pending, changes);
  save('pending', pending);
  schedule(delay);
}

// Positionen skickas högst var femtonde sekund under uppspelning, men direkt vid paus
// och när användaren sparar eller prenumererar. Utan server väntar ändringarna i pending.
function schedule(delay) {
  if (!synced) return;
  const at = Date.now() + delay;
  if (timer && at >= due) return;
  clearTimeout(timer);
  due = at;
  timer = setTimeout(() => flush(), delay);
}

// Skickar de väntande ändringarna. När sidan stängs används keepalive, så att
// anropet går fram fast sidan försvinner.
async function flush(keepalive = false) {
  clearTimeout(timer);
  timer = null;
  due = Infinity;
  if (!pending || !synced || (sending && !keepalive)) return;
  const body = pending;
  pending = null;
  save('pending', null);
  sending = true;
  try {
    const res = await fetch(`${API}/userdata.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive
    });
    await res.text(); // svaret läses färdigt, annars räknar webbläsaren anropet som pågående
    if (res.status === 401) synced = false; // utloggad: ändringarna sparas tills vidare bara i webbläsaren
    if (!res.ok && res.status !== 422) throw new Error(`HTTP ${res.status}`); // 422: ogiltigt, försöks inte igen
  } catch {
    pending = mergeChanges(body, pending);
    save('pending', pending);
    if (synced) schedule(30000); // nätverksfel: ett nytt försök om en halv minut
  } finally {
    sending = false;
  }
  if (pending && synced && !timer) schedule(0);
}

// Hämtar kontots data från servern. Ändringar som inte har skickats än läggs ovanpå,
// så att de inte går förlorade.
async function refresh() {
  try {
    const res = await fetch(`${API}/userdata.php`, { cache: 'no-store', signal: AbortSignal.timeout?.(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const server = await res.json();
    // Väntande ändringar från en annan användare i samma webbläsare skickas inte till det här kontot
    const account = load('account', null);
    if (account !== null && account !== server.user) pending = null;
    save('account', server.user);
    synced = true;
    const fromServer = {
      progress: server.progress || {}, history: server.history || [], saved: server.saved || [], subscriptions: server.subscriptions || []
    };
    setData(applyChanges(fromServer, pending));
    save('pending', pending);
    if (pending) schedule(0);
  } catch {
    synced = false; // ingen inloggning eller ingen server: bara webbläsaren
  }
  if (!ready) {
    ready = true;
    markReady();
    notify();
  }
}

let started = false;

// Startas en gång i main.jsx
export function startUserData() {
  if (started) return;
  started = true;
  window.addEventListener('pagehide', () => flush(true));
  document.addEventListener('visibilitychange', () => {
    // Fliken göms: skicka det som väntar. Fliken visas igen: hämta det som kanske
    // har ändrats på en annan enhet under tiden.
    if (document.visibilityState === 'hidden') flush(true);
    else if (!pending && !sending) refresh();
  });
  // En annan flik i samma webbläsare har ändrat något
  window.addEventListener('storage', e => {
    if (KEYS.some(k => e.key === PREFIX + k)) {
      data = readLocal();
      notify();
    }
  });
  refresh();
}

function listen(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Väljer ut en del av datan. Komponenten renderas bara om när den delen ändras, så
// att videosidan inte renderas om när positionen sparas under uppspelningen.
export const useUserData = select => useSyncExternalStore(listen, () => select(data));
export const useUserDataReady = () => useSyncExternalStore(listen, () => ready);
// För spelaren, som inte ska renderas om när datan kommer
export const whenUserDataReady = () => readyPromise;

/* ---------- Tittarhistorik (sekunder per föreläsning) ---------- */

export const getProgress = () => data.progress;
export const getHistory = () => data.history;

// now: skicka direkt (paus och slut), annars med nästa omgång
export function saveProgress(id, seconds, now = false) {
  change({ progress: { [id]: Math.round(seconds) } }, now ? 0 : 15000);
}

export function pct(lecture, progress) {
  if (!lecture.duration) return 0;
  return Math.min(100, Math.round(((progress[lecture.id] || 0) / lecture.duration) * 100));
}

export const isDone = (lecture, progress) => pct(lecture, progress) >= 95;

// Påbörjade men inte färdigsedda föreläsningar, den senast sedda först
export function inProgress(lectures, progress) {
  return getHistory()
    .map(id => lectures.find(l => l.id === id))
    .filter(l => l && pct(l, progress) > 0 && !isDone(l, progress));
}

/* ---------- Prenumerationer: kurserna under "My courses" ---------- */

export const useSubscriptions = () => useUserData(d => d.subscriptions);

export function toggleSubscription(id) {
  const on = !data.subscriptions.includes(id);
  change({ subscriptions: { [id]: on } }, 0);
  return on;
}

// En lärare som skapar en kurs får den direkt under "My courses"
export function addSubscription(id) {
  if (!data.subscriptions.includes(id)) change({ subscriptions: { [id]: true } }, 0);
}

/* ---------- Sparade föreläsningar ---------- */

export function toggleSaved(id) {
  const on = !data.saved.includes(id);
  change({ saved: { [id]: on } }, 0);
  return on;
}
