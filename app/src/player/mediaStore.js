import { useMemo, useRef, useSyncExternalStore } from 'react';

/*
 * Videoelementet som en extern källa för React. Spelarens tid ligger inte i
 * Reacts tillstånd: varje komponent som visar något om videon väljer ut ett
 * värde med useMedia(), och React renderar om komponenten bara när just det
 * värdet ändras. Tidslinjen renderas alltså om flera gånger i sekunden, men
 * kapitellistan bara när kapitlet byts och sidan runt spelaren inte alls.
 */
const EVENTS = ['timeupdate', 'seeked', 'play', 'pause', 'ended', 'durationchange', 'loadedmetadata', 'volumechange', 'ratechange', 'progress'];

export function useMediaStore() {
  const ref = useRef(null);
  return useMemo(() => ({
    ref,
    subscribe(callback) {
      const video = ref.current;
      if (!video) return () => {};
      EVENTS.forEach(e => video.addEventListener(e, callback));
      return () => EVENTS.forEach(e => video.removeEventListener(e, callback));
    },
    seek(time, play) {
      const video = ref.current;
      if (!video) return;
      const end = Number.isFinite(video.duration) ? video.duration : time;
      video.currentTime = Math.max(0, Math.min(end, time));
      if (play) video.play().catch(() => {});
    },
    toggle() {
      const video = ref.current;
      if (!video) return;
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    }
  }), []);
}

// select får videoelementet (eller null) och ska returnera ett enkelt värde, t.ex. ett tal
export function useMedia(store, select) {
  return useSyncExternalStore(store.subscribe, () => select(store.ref.current));
}

// Index för den sista posten (kapitel eller textrad) som har börjat vid tiden, annars -1
export function indexAt(items, time) {
  let found = -1;
  for (let i = 0; i < items.length; i++) {
    if (items[i].t <= time + 0.25) found = i;
    else break;
  }
  return found;
}

// Textningen byggs av transkriptionen: kapitlets rader fördelas jämnt över kapitlet
export function buildCues(chapters, duration) {
  const cues = [];
  chapters.forEach((chapter, i) => {
    const end = i + 1 < chapters.length ? chapters[i + 1].t : duration;
    const lines = chapter.lines || [];
    lines.forEach((text, j) => cues.push({ t: Math.round(chapter.t + (j * (end - chapter.t)) / lines.length), text }));
  });
  return cues;
}
