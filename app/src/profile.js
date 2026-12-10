/*
 * Mätning av renderingar (rapporten, avsnitt 3.2 och 5.1). Mätskriptet
 * (tools/matning-prestanda.mjs) sätter window.__profile och window.__renders
 * innan sidan laddas. Annars gör funktionerna ingenting.
 *
 * onRender används av <Profiler>, som bara anropar den i profileringsbygget
 * (npm run build:profile). countRender räknar hur många gånger en komponent
 * renderas, vilket Profiler inte skiljer ut när profilerare är nästlade.
 */
export function onRender(id, phase, actualDuration) {
  window.__profile?.push({ id, phase, ms: actualDuration });
}

export function countRender(name) {
  const counts = window.__renders;
  if (counts) counts[name] = (counts[name] || 0) + 1;
}

// Jämförelsevariant för mätningen: med ?naiv i adressen håller sidan videons tid
// i sitt eget tillstånd, som en naiv lösning skulle göra (se WatchPage).
export const naive = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('naiv');
