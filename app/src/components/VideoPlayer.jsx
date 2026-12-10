import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { fmtTime } from '../data.js';
import { useI18n } from '../i18n.jsx';
import { buildCues, indexAt, useMedia } from '../player/mediaStore.js';
import { countRender } from '../profile.js';
import { getProgress, saveProgress, useStoredState, whenUserDataReady } from '../storage.js';
import {
  BackIcon, CaptionsIcon, ExitFullscreenIcon, ForwardIcon, FullscreenIcon, MuteIcon, PauseIcon, PlayIcon, VolumeIcon
} from './icons.jsx';

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const HIDE_AFTER = 2600;

/*
 * Den egna videospelaren från prototypen, i React. Spelaren bygger på
 * webbläsarens <video> men har egna kontroller: tidslinje med kapitelmarkörer,
 * textning från transkriptionen, hastighet, ±10 s, ljud och helskärm.
 *
 * Prestanda: videons tid finns bara i videoelementet. Komponenterna som visar
 * den (Timeline, TimeDisplay, ChapterLabel, Captions) läser den med useMedia()
 * och är memoiserade, så uppspelningen renderar inte om spelaren eller sidan.
 *
 * Tillgänglighet: kortkommandona fungerar bara när spelaren har fokus
 * (WCAG 2.1.4), tidslinjen är ett ARIA-reglage och hastighetsmenyn en
 * menyknapp enligt W3C:s Authoring Practices.
 */
export default function VideoPlayer({ store, lecture, onEnded, onResume }) {
  countRender('spelaren');
  const { t } = useI18n();
  const rootRef = useRef(null);
  const idleTimer = useRef(null);
  const handlers = useRef({ onEnded, onResume });
  handlers.current = { onEnded, onResume };
  const [captions, setCaptions] = useStoredState('captions', false);
  const [speed, setSpeed] = useStoredState('speed', 1);
  const [idle, setIdle] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [failed, setFailed] = useState(false);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const paused = useMedia(store, v => !v || v.paused);

  const chapters = useMemo(() => (lecture.chapters || []).filter(c => !lecture.duration || c.t < lecture.duration), [lecture]);
  const cues = useMemo(() => buildCues(chapters, lecture.duration || 0), [chapters, lecture.duration]);

  // Fortsätter där användaren slutade och sparar positionen var fjärde sekund och vid paus.
  // Kontots data (storage.js) kan komma efter videons metadata. Spelaren väntar då på den
  // utan att sidan väntar, och hoppar bara om uppspelningen inte redan har kommit igång.
  // Tills dess sparas ingen position, så att en tidig nolla inte skriver över kontots.
  useEffect(() => {
    const video = store.ref.current;
    let lastSave = 0;
    let settled = false;
    let active = true;
    const resume = () => {
      if (!active) return;
      const saved = getProgress()[lecture.id] || 0;
      if (video.currentTime < 1 && saved > 5 && saved < video.duration * 0.95) {
        video.currentTime = saved;
        handlers.current.onResume?.(saved);
      }
      settled = true;
    };
    const onMeta = () => {
      video.playbackRate = video.defaultPlaybackRate = speedRef.current;
      whenUserDataReady().then(resume);
    };
    const onTime = () => {
      if (settled && Math.abs(video.currentTime - lastSave) >= 4) {
        lastSave = video.currentTime;
        saveProgress(lecture.id, video.currentTime);
      }
    };
    // Vid paus och slut skickas positionen till kontot direkt, annars med nästa omgång (storage.js)
    const onPause = () => { if (settled && video.currentTime > 0) saveProgress(lecture.id, video.currentTime, true); };
    const onEnd = () => { saveProgress(lecture.id, lecture.duration || video.duration, true); handlers.current.onEnded?.(); };
    const events = { loadedmetadata: onMeta, timeupdate: onTime, pause: onPause, ended: onEnd };
    Object.entries(events).forEach(([name, fn]) => video.addEventListener(name, fn));
    // Städar upp lyssnarna när vyn byts (problemet med sena händelser i fas 1)
    return () => {
      active = false;
      Object.entries(events).forEach(([name, fn]) => video.removeEventListener(name, fn));
    };
  }, [store, lecture.id, lecture.duration]);

  useEffect(() => {
    const video = store.ref.current;
    if (video) video.playbackRate = video.defaultPlaybackRate = speed;
  }, [store, speed]);

  // Kontrollerna döljs efter 2,6 s under uppspelning, men syns vid paus och när spelaren har fokus (CSS)
  function wake() {
    setIdle(false);
    clearTimeout(idleTimer.current);
    if (!store.ref.current?.paused) idleTimer.current = setTimeout(() => setIdle(true), HIDE_AFTER);
  }
  useEffect(() => {
    wake();
    return () => clearTimeout(idleTimer.current);
  }, [paused]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else rootRef.current.requestFullscreen?.().catch(() => {});
  }

  // Kortkommandon, bara när fokus är i spelaren. På en knapp eller i reglaget
  // gäller elementets egna tangenter, och i menyn gäller menyns tangenter.
  function onKeyDown(e) {
    const video = store.ref.current;
    if (!video || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (e.target.closest('[role="menu"], input')) return;
    const onControl = !!e.target.closest('button, [role="slider"]');
    let handled = true;
    switch (e.key) {
      case ' ': if (onControl) handled = false; else store.toggle(); break;
      case 'k': case 'K': store.toggle(); break;
      case 'j': case 'J': store.seek(video.currentTime - 10); break;
      case 'l': case 'L': store.seek(video.currentTime + 10); break;
      case 'ArrowLeft': store.seek(video.currentTime - 5); break;
      case 'ArrowRight': store.seek(video.currentTime + 5); break;
      case 'm': case 'M': video.muted = !video.muted; break;
      case 'f': case 'F': toggleFullscreen(); break;
      case 'c': case 'C': if (cues.length) setCaptions(on => !on); break;
      default:
        if (/^[0-9]$/.test(e.key) && Number.isFinite(video.duration)) store.seek((video.duration * Number(e.key)) / 10);
        else handled = false;
    }
    if (handled) { e.preventDefault(); wake(); }
  }

  // Ett klick på bilden spelar eller pausar och ger spelaren fokus, så att kortkommandona fungerar
  function onVideoClick() {
    store.toggle();
    rootRef.current.focus({ preventScroll: true });
  }

  return (
    <div
      ref={rootRef}
      className={`player${idle ? ' is-idle' : ''}${fullscreen ? ' is-fullscreen' : ''}`}
      data-state={paused ? 'paused' : 'playing'}
      role="region"
      aria-label={t('player.label')}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onPointerMove={wake}
      onFocus={wake}
    >
      <video
        ref={store.ref}
        className="player-video"
        src={lecture.src}
        poster={lecture.thumbnail || undefined}
        preload="metadata"
        playsInline
        onClick={onVideoClick}
        onDoubleClick={toggleFullscreen}
        onError={() => setFailed(true)}
      />
      {/* Den stora knappen är en extra yta för musen; kontrollraden har samma knapp för tangentbordet.
          Den finns alltid kvar och tonas in vid paus och ut vid uppspelning (styles.css). */}
      <button type="button" className={`player-big-play${paused ? ' is-shown' : ''}`} tabIndex={-1} aria-hidden="true" onClick={onVideoClick}>
        <PlayIcon />
      </button>
      {captions && <Captions store={store} cues={cues} />}
      {failed && <p className="player-error" role="alert">{t('player.error')}</p>}

      <div className="player-controls">
        <Timeline store={store} chapters={chapters} fallback={lecture.duration || 0} />
        <div className="player-row">
          <div className="player-group">
            <PlayButton store={store} />
            <button type="button" className="player-btn" aria-label={t('player.back')} aria-keyshortcuts="j"
              onClick={() => store.seek(store.ref.current.currentTime - 10)}><BackIcon /></button>
            <button type="button" className="player-btn" aria-label={t('player.forward')} aria-keyshortcuts="l"
              onClick={() => store.seek(store.ref.current.currentTime + 10)}><ForwardIcon /></button>
            <Volume store={store} />
            <TimeDisplay store={store} fallback={lecture.duration || 0} />
          </div>
          <ChapterLabel store={store} chapters={chapters} />
          <div className="player-group">
            {cues.length > 0 && (
              <button type="button" className="player-btn player-cc" aria-pressed={captions} aria-label={t('player.captions')}
                aria-keyshortcuts="c" onClick={() => setCaptions(on => !on)}><CaptionsIcon /></button>
            )}
            <SpeedMenu speed={speed} setSpeed={setSpeed} />
            <button type="button" className="player-btn" aria-label={t(fullscreen ? 'player.exitFullscreen' : 'player.fullscreen')}
              aria-keyshortcuts="f" onClick={toggleFullscreen}>{fullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

const durationOf = (video, fallback) => (video && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : fallback);

const PlayButton = memo(function PlayButton({ store }) {
  countRender('spelknappen');
  const { t } = useI18n();
  const paused = useMedia(store, v => !v || v.paused);
  return (
    <button type="button" className="player-btn" aria-label={t(paused ? 'player.play' : 'player.pause')} aria-keyshortcuts="k"
      onClick={() => store.toggle()}>{paused ? <PlayIcon /> : <PauseIcon />}</button>
  );
});

// Tidslinjen: ett reglage som går att använda med klick, dragning och tangentbord (WCAG 2.1.1 och 2.5.7)
const Timeline = memo(function Timeline({ store, chapters, fallback }) {
  countRender('tidslinjen');
  const { t } = useI18n();
  const ref = useRef(null);
  const scrubbing = useRef(false);
  const [hover, setHover] = useState(null);
  const duration = useMedia(store, v => durationOf(v, fallback));
  // Kvartssekunder räcker för en jämn rörelse och begränsar antalet renderingar
  const time = useMedia(store, v => (v ? Math.round(v.currentTime * 4) / 4 : 0));
  const buffered = useMedia(store, v => (v && v.buffered.length ? Math.round(v.buffered.end(v.buffered.length - 1)) : 0));

  const pct = x => (duration ? `${Math.min(100, (x / duration) * 100)}%` : '0%');
  const timeAt = e => {
    const box = ref.current.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * duration;
  };
  const chapterTitle = at => chapters[indexAt(chapters, at)]?.title;
  const current = chapterTitle(time);
  const valueText = t(current ? 'player.valuetextChapter' : 'player.valuetext',
    { time: fmtTime(time), duration: fmtTime(duration), chapter: current });

  function onKeyDown(e) {
    const video = store.ref.current;
    const steps = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -60, PageUp: 60 };
    if (e.key in steps) store.seek(video.currentTime + steps[e.key]);
    else if (e.key === 'Home') store.seek(0);
    else if (e.key === 'End') store.seek(duration - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <div
      ref={ref}
      className="player-timeline"
      role="slider"
      tabIndex={0}
      aria-label={t('player.timeline')}
      aria-valuemin={0}
      aria-valuemax={Math.floor(duration)}
      aria-valuenow={Math.floor(time)}
      aria-valuetext={valueText}
      onKeyDown={onKeyDown}
      onPointerDown={e => { scrubbing.current = true; ref.current.setPointerCapture(e.pointerId); store.seek(timeAt(e)); }}
      onPointerMove={e => { const at = timeAt(e); setHover(at); if (scrubbing.current) store.seek(at); }}
      onPointerUp={() => { scrubbing.current = false; }}
      onPointerCancel={() => { scrubbing.current = false; }}
      onPointerLeave={() => setHover(null)}
    >
      <div className="player-track">
        <div className="player-buffer" style={{ width: pct(buffered) }} />
        <div className="player-played" style={{ width: pct(time) }} />
      </div>
      <div className="player-markers" aria-hidden="true">
        {chapters.filter(c => c.t > 0 && c.t < duration).map(c => <span key={c.t} className="player-marker" style={{ left: pct(c.t) }} />)}
      </div>
      <div className="player-handle" style={{ left: pct(time) }} aria-hidden="true" />
      {hover !== null && (
        <div className="player-tip" style={{ left: pct(hover) }} aria-hidden="true">
          <span className="player-tip-time">{fmtTime(hover)}</span>
          {chapterTitle(hover) && <span className="player-tip-chapter">{chapterTitle(hover)}</span>}
        </div>
      )}
    </div>
  );
});

// Hela sekunder: renderas om en gång i sekunden
const TimeDisplay = memo(function TimeDisplay({ store, fallback }) {
  countRender('tiden');
  const time = useMedia(store, v => (v ? Math.floor(v.currentTime) : 0));
  const duration = useMedia(store, v => durationOf(v, fallback));
  return <span className="player-time">{fmtTime(time)} / {fmtTime(duration)}</span>;
});

// Renderas om bara när kapitlet byts
const ChapterLabel = memo(function ChapterLabel({ store, chapters }) {
  countRender('kapitelnamnet');
  const index = useMedia(store, v => indexAt(chapters, v ? v.currentTime : 0));
  return <span className="player-chapter">{chapters[index]?.title || ''}</span>;
});

// Renderas om bara när textraden byts. Transkriptionen är på svenska (WCAG 3.1.2).
const Captions = memo(function Captions({ store, cues }) {
  countRender('textningen');
  const index = useMedia(store, v => indexAt(cues, v ? v.currentTime : 0));
  if (!cues[index]) return null;
  return <div className="player-caption" lang="sv">{cues[index].text}</div>;
});

const Volume = memo(function Volume({ store }) {
  countRender('ljudet');
  const { t } = useI18n();
  const muted = useMedia(store, v => !!v && (v.muted || v.volume === 0));
  const volume = useMedia(store, v => (v ? (v.muted ? 0 : v.volume) : 1));
  return (
    <div className="player-volume">
      <button type="button" className="player-btn" aria-pressed={muted} aria-label={t('player.mute')} aria-keyshortcuts="m"
        onClick={() => {
          const video = store.ref.current;
          video.muted = !video.muted;
          if (!video.muted && video.volume === 0) video.volume = 1;
        }}>{muted ? <MuteIcon /> : <VolumeIcon />}</button>
      <input type="range" min="0" max="1" step="0.05" value={volume} aria-label={t('player.volume')}
        onChange={e => { const video = store.ref.current; video.volume = Number(e.target.value); video.muted = video.volume === 0; }} />
    </div>
  );
});

// Menyknapp enligt W3C:s Authoring Practices: pilar, Home/End, Escape och fokus tillbaka till knappen
function SpeedMenu({ speed, setSpeed }) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const label = s => (s === 1 ? t('player.normal') : `${String(s).replace('.', t('player.decimal'))}×`);
  // Knappens namn innehåller den synliga texten, t.ex. "1×" (WCAG 2.5.3, namn i etikett)
  const shown = `${String(speed).replace('.', t('player.decimal'))}×`;

  useEffect(() => {
    if (!open) return;
    menuRef.current.querySelector('[aria-checked="true"]')?.focus();
    const close = e => { if (!menuRef.current?.parentElement.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  function choose(s) {
    setSpeed(s);
    setOpen(false);
    buttonRef.current.focus();
  }

  function onKeyDown(e) {
    const items = [...menuRef.current.querySelectorAll('[role="menuitemradio"]')];
    const i = items.indexOf(document.activeElement);
    const move = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key];
    if (move !== undefined) items[(move + items.length) % items.length].focus();
    else if (e.key === 'Escape') { setOpen(false); buttonRef.current.focus(); }
    else if (e.key === 'Tab') setOpen(false);
    else return;
    if (e.key !== 'Tab') e.preventDefault();
    e.stopPropagation();
  }

  return (
    <div className="player-speed">
      <button ref={buttonRef} type="button" className="player-btn player-speed-btn" aria-haspopup="menu" aria-expanded={open}
        aria-controls={open ? id : undefined} aria-label={t('player.speed', { speed: shown })}
        onClick={() => setOpen(o => !o)}>{shown}</button>
      {open && (
        <div ref={menuRef} id={id} className="player-menu" role="menu" aria-label={t('player.speedMenu')} onKeyDown={onKeyDown}>
          {SPEEDS.map(s => (
            <button key={s} type="button" role="menuitemradio" aria-checked={s === speed} tabIndex={-1} onClick={() => choose(s)}>{label(s)}</button>
          ))}
        </div>
      )}
    </div>
  );
}
