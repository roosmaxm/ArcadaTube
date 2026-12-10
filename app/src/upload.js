/*
 * Uppladdning av videor i bitar. Filen delas med Blob.slice() och skickas en
 * bit i taget till upload.php, så att filer på flera GB går igenom trots att
 * servern har en gräns per anrop. Servern svarar med hur många byte den har
 * tagit emot, och en avbruten uppladdning fortsätter därifrån.
 *
 * Modulen använder inte React, så att den kan testas direkt i Node
 * (tools/test-uppladdning.mjs).
 */
const API = import.meta.env?.DEV ? '/api' : '../api';
const RETRIES = 5;

export class UploadError extends Error {
  constructor(message, { status, code, received, max } = {}) {
    super(message);
    Object.assign(this, { status, code, received, max });
  }
}

/*
 * Laddar upp filen och skapar föreläsningen. meta = { title, courseId, week,
 * description, status, duration, thumbnail }, där thumbnail är videons första
 * bild som JPEG-data-URL (videoProbe.js). onProgress anropas efter varje bit med
 * { received, size, resumed }. Avbryts signal pausas uppladdningen; samma fil
 * fortsätter då där den slutade nästa gång funktionen anropas.
 */
export async function uploadVideo(file, meta, { onProgress, signal, api = API, chunkSize } = {}) {
  let session = await resume(file, api, signal);
  const resumed = Boolean(session?.received);
  if (!session) {
    session = await request(`${api}/upload.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: file.name, size: file.size, ...meta }),
      signal
    });
    remember(file, session.id);
  }

  // Servern bestämmer den största biten; ett test kan välja mindre bitar
  const size = Math.min(session.chunkSize, chunkSize || Infinity);
  let received = session.received;
  onProgress?.({ received, size: file.size, resumed });

  for (;;) {
    let result;
    try {
      result = await sendChunk(api, session.id, received, file.slice(received, received + size), signal);
    } catch (err) {
      // Servern har kommit längre eller kortare än vi trodde: fortsätt från dess position
      if (err.code === 'offset') { received = err.received; continue; }
      // Avvisad fil eller utgången uppladdning går inte att återuppta
      if (err.status === 404 || err.status === 415) remember(file, null);
      throw err;
    }
    received = result.received;
    onProgress?.({ received, size: file.size, resumed });
    if (result.done) {
      remember(file, null);
      return result.lecture;
    }
  }
}

// Avbryter helt och tar bort det som redan har kommit fram till servern
export async function cancelUpload(file, { api = API } = {}) {
  const id = remembered(file);
  remember(file, null);
  // DELETE som POST med X-HTTP-Method-Override, eftersom Apache på
  // cgi.arcada.fi svarar 403 på DELETE (se request_method() i api/lib.php)
  if (id) await fetch(`${api}/upload.php?id=${id}`, { method: 'POST', headers: { 'X-HTTP-Method-Override': 'DELETE' } }).catch(() => {});
}

export function fmtBytes(bytes, lang = 'sv') {
  const units = ['B', 'kB', 'MB', 'GB'];
  let i = 0;
  while (bytes >= 1000 && i < units.length - 1) { bytes /= 1000; i++; }
  const number = new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'sv-FI', { maximumFractionDigits: i < 2 ? 0 : 1 }).format(bytes);
  return `${number} ${units[i]}`;
}

/* ---------- Internt ---------- */

// En bit som misslyckas på grund av nätverket eller servern prövas igen med
// allt längre paus. Övriga fel (till exempel fel filtyp) avbryter direkt.
async function sendChunk(api, id, offset, blob, signal) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request(`${api}/upload.php?id=${id}&offset=${offset}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: blob,
        signal
      });
    } catch (err) {
      const retry = err.name === 'TypeError' || err.status >= 500;
      if (!retry || attempt >= RETRIES || signal?.aborted) throw err;
      await wait(1000 * 2 ** attempt, signal);
    }
  }
}

// Frågar servern hur långt en tidigare uppladdning av samma fil kom
async function resume(file, api, signal) {
  const id = remembered(file);
  if (!id) return null;
  try {
    const status = await request(`${api}/upload.php?id=${id}`, { signal });
    if (status.size !== file.size) throw new Error('Annan fil');
    return { id, received: status.received, chunkSize: status.chunkSize };
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    remember(file, null); // okänd eller utgången uppladdning: börja om
    return null;
  }
}

async function request(url, options) {
  const res = await fetch(url, options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new UploadError(body.error || `HTTP ${res.status}`, { status: res.status, ...body });
  return body;
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}

// Samma fil (namn, storlek och ändringstid) återupptar samma uppladdning
const key = file => `arcadatube.app.upload:${file.name}:${file.size}:${file.lastModified}`;

function remember(file, id) {
  try {
    if (id) localStorage.setItem(key(file), id);
    else localStorage.removeItem(key(file));
  } catch { /* privat läge, blockerad lagring eller Node */ }
}

function remembered(file) {
  try { return localStorage.getItem(key(file)); } catch { return null; }
}
