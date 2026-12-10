import { useEffect, useState, useSyncExternalStore } from 'react';
import { useI18n } from './i18n.jsx';

// Under utvecklingen skickar Vite /api vidare till PHP-servern.
// Den byggda appen ligger i dist/ och når API:t i mappen bredvid.
const API = import.meta.env.DEV ? '/api' : '../api';

/*
 * När läraren ändrar något (skapar en kurs eller laddar upp en föreläsning)
 * räknas versionen upp, och alla komponenter som visar data från API:t hämtar
 * den på nytt. Det gäller också sidomenyn, som aldrig byts ut vid sidbyte.
 */
let version = 0;
const listeners = new Set();
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const getVersion = () => version;

export function refreshApi() {
  version++;
  listeners.forEach(fn => fn());
}

/*
 * Hämtar JSON från PHP-API:t på appens språk (tills vidare bara engelska).
 * Byts sökvägen visas den gamla datan inte, utan sidan väntar på den nya.
 * Vid refreshApi() visas den gamla datan tills den nya har kommit.
 */
export function useApi(path) {
  const { lang } = useI18n();
  const current = useSyncExternalStore(subscribe, getVersion);
  const [state, setState] = useState({ path: null, data: null, error: null });

  useEffect(() => {
    const ctrl = new AbortController();
    const sep = path.includes('?') ? '&' : '?';
    fetch(`${API}/${path}${sep}lang=${lang}`, { signal: ctrl.signal })
      // Vid fel läses svaret ändå färdigt, annars räknar webbläsaren anropet som pågående
      .then(async res => {
        if (res.ok) return res.json();
        await res.text().catch(() => {});
        throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      })
      .then(data => setState({ path, data, error: null }))
      .catch(error => {
        if (error.name !== 'AbortError') setState({ path, data: null, error });
      });
    // Avbryter anropet om vyn byts innan svaret kommit (jfr lärdomen från fas 1)
    return () => ctrl.abort();
  }, [path, lang, current]);

  return state.path === path ? state : { data: null, error: null };
}

// Hämtar JSON en gång, utan språk och utan att följa refreshApi()
export async function getJson(path, signal) {
  const res = await fetch(`${API}/${path}`, { signal });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.json();
}

// PUT och DELETE skickas som POST med huvudet X-HTTP-Method-Override, eftersom
// Apache på cgi.arcada.fi svarar 403 på andra metoder än GET, POST och OPTIONS
// (se request_method() i api/lib.php).
function methodInit(method) {
  return method === 'GET' || method === 'POST'
    ? { method, headers: {} }
    : { method: 'POST', headers: { 'X-HTTP-Method-Override': method } };
}

// Skickar JSON till API:t (POST, PUT eller DELETE). Ett fel kastas med
// HTTP-status och serverns code och fields, på samma sätt som i upload.js.
export async function sendJson(method, path, body, lang) {
  const sep = path.includes('?') ? '&' : '?';
  const init = methodInit(method);
  const res = await fetch(`${API}/${path}${sep}lang=${lang}`, {
    method: init.method,
    headers: body ? { ...init.headers, 'Content-Type': 'application/json' } : init.headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { ...data, status: res.status });
  return data;
}

export const postJson = (path, body, lang) => sendJson('POST', path, body, lang);
