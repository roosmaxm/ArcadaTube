/*
 * Kontots data i testerna och mätningarna (api/userdata.php): tittarhistorik,
 * sparade föreläsningar och prenumerationer. Lokalt hör datan till användaren
 * "local" (PHP:s utvecklingsserver), så ett test börjar från ett känt läge och
 * lämnar datan som den var.
 *
 *   const restore = await withUserData(SERVER, STARTDATA); // sparar läget och sätter startdatan
 *   ...
 *   await restore();                                       // datan som före testet
 *
 * SERVER är PHP-serverns adress, till exempel http://localhost:8000.
 */

// Startvärdena från prototypen: fyra påbörjade föreläsningar, v2 senast sedd vid 19:00.
// Testerna av återupptagningen och mätningarna bygger på dem.
export const STARTDATA = { progress: { v2: 1140, v5: 1480, v7: 600, v1: 2297 } };

const url = server => `${server}/api/userdata.php`;

export async function getUserData(server) {
  const res = await fetch(url(server));
  if (!res.ok) throw new Error(`userdata.php svarade ${res.status}`);
  return res.json();
}

// Ersätter all data. Historiken följer progress-objektets ordning (den senast sedda
// först) eller history om den finns, så att servern får samma ordning som förut.
export async function setUserData(server, data = {}) {
  await fetch(url(server), { method: 'DELETE' });
  const progress = data.progress || {};
  const history = data.history || Object.keys(progress);
  // Servern lägger varje ny position först i historiken, så de äldsta skickas först
  const order = [...Object.keys(progress).filter(id => !history.includes(id)), ...[...history].reverse().filter(id => id in progress)];
  const changes = {};
  if (order.length) changes.progress = Object.fromEntries(order.map(id => [id, progress[id]]));
  if (data.saved?.length) changes.saved = Object.fromEntries([...data.saved].reverse().map(id => [id, true]));
  if (data.subscriptions?.length) changes.subscriptions = Object.fromEntries(data.subscriptions.map(id => [id, true]));
  if (!Object.keys(changes).length) return;
  const res = await fetch(url(server), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes) });
  if (!res.ok) throw new Error(`userdata.php svarade ${res.status}`);
}

// Sparar läget, sätter ny data och returnerar en funktion som återställer läget
export async function withUserData(server, data = {}) {
  const before = await getUserData(server);
  await setUserData(server, data);
  return () => setUserData(server, before);
}
