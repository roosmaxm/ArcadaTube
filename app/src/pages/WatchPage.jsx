import { Profiler, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApi } from '../api.js';
import { fmtTime, isPlayable, teacherOf } from '../data.js';
import { fmtMinutes, useI18n } from '../i18n.jsx';
import { useMedia, useMediaStore } from '../player/mediaStore.js';
import { countRender, naive, onRender } from '../profile.js';
import { useRole } from '../role.jsx';
import { getProgress, toggleSaved, useStoredState, useUserData, useUserDataReady } from '../storage.js';
import { useTitle } from '../useTitle.js';
import ChapterList from '../components/ChapterList.jsx';
import { ErrorBox, Loading, NotFound } from '../components/Status.jsx';
import VideoPlayer from '../components/VideoPlayer.jsx';
import { EditIcon, SavedIcon, ShareIcon } from '../components/icons.jsx';
import SubscribeButton from '../components/SubscribeButton.jsx';
import { RowCard, Thumbnail } from '../components/VideoCard.jsx';

// Kortkommandona i spelaren, som de visas under videon
const SHORTCUTS = [['k', 'shortcut.play'], ['j / l', 'shortcut.seek10'], ['← / →', 'shortcut.seek5'], ['0–9', 'shortcut.jump'],
  ['c', 'shortcut.captions'], ['m', 'shortcut.mute'], ['f', 'shortcut.fullscreen']];

/*
 * Videosidan i prototyp A, med kursens spellista bredvid videon i stället för
 * prototypens blandade "Nästa"-lista. Läraren ser även sina utkast. Videons
 * tid delas mellan spelaren och kapitellistan via en store (useMediaStore),
 * så att sidan inte renderas om under uppspelningen.
 */
export default function WatchPage() {
  const { courseId, lectureId } = useParams();
  const { isTeacher } = useRole();
  const { data: course, error } = useApi(`course.php?id=${encodeURIComponent(courseId)}${isTeacher ? '&utkast=1' : ''}`);
  const lecture = course?.playlist.find(l => l.id === lectureId);
  // Renderas om en gång när kontots data har kommit, så att spellistan visar hur långt
  // användaren har kommit. Spelaren väntar själv på datan (whenUserDataReady).
  useUserDataReady();
  useTitle(lecture?.title);

  if (error) return error.status === 404 ? <NotFound /> : <ErrorBox />;
  if (!course) return <Loading />;
  const canPlay = l => isPlayable(l) || (isTeacher && l.status === 'utkast');
  if (!lecture || !canPlay(lecture)) return <NotFound />;

  // key gör att videon och meddelanden nollställs när föreläsningen byts
  return <Lecture key={lecture.id} course={course} lecture={{ ...lecture, course }} canPlay={canPlay} />;
}

function Lecture({ course, lecture, canPlay }) {
  const { t } = useI18n();
  const { isTeacher } = useRole();
  const navigate = useNavigate();
  const [autoplay, setAutoplay] = useStoredState('autoplay', true);
  // Bara läget för den här föreläsningen, så att sidan inte renderas om när positionen sparas
  const saved = useUserData(d => d.saved.includes(lecture.id));
  const [notice, setNotice] = useState('');
  const timer = useRef(null);
  const media = useMediaStore();
  useEffect(() => () => clearTimeout(timer.current), []);
  countRender('sidan');
  // Bara i jämförelsevarianten (?naiv): sidan läser videons tid och renderas om vid varje tidshändelse
  const tick = useMedia(media, v => (naive && v ? v.currentTime : 0));

  const playlist = course.playlist.map(l => ({ ...l, course }));
  const playable = playlist.filter(canPlay);
  const index = playable.findIndex(l => l.id === lecture.id);
  const next = playable[index + 1];
  const progress = getProgress();
  // Kortkommandot för textning visas bara när föreläsningen har textning, som knappen i spelaren
  const hasCaptions = (lecture.chapters || []).some(c => c.lines?.length);
  const shortcuts = SHORTCUTS.filter(([keys]) => keys !== 'c' || hasCaptions);

  function ended() {
    if (!autoplay || !next) return;
    setNotice(t('watch.nextUp', { title: next.title }));
    timer.current = setTimeout(() => navigate(`/kurs/${course.id}/${next.id}`), 1500);
  }

  function save() {
    const on = toggleSaved(lecture.id);
    setNotice(t(on ? 'watch.savedNotice' : 'watch.unsavedNotice'));
  }

  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setNotice(t('watch.copied'));
    } catch {
      setNotice(window.location.href);
    }
  }

  // Profiler mäter renderingstiden för hela videosidan i profileringsbygget (src/profile.js)
  return (
    <Profiler id="videosidan" onRender={onRender}>
    <div className="watch">
      <div className="watch-main">
        {lecture.demo && <p className="demo-note">{t('watch.demoNote')}</p>}
        <VideoPlayer store={media} lecture={lecture} onEnded={ended}
          onResume={at => setNotice(t('player.resumed', { time: fmtTime(at) }))} />
        <h1 className="watch-title">{lecture.title}</h1>
        <div className="watch-bar">
          <div className="channel">
            <span className="avatar" style={{ background: course.color }} aria-hidden="true">{teacherOf(lecture, course)[0]}</span>
            <div>
              <Link to={`/kurs/${course.id}`} className="channel-name">{course.name}</Link>
              <span className="card-meta">{teacherOf(lecture, course)}</span>
            </div>
            <SubscribeButton course={course} onToggle={setNotice} />
          </div>
          <div className="actions">
            <button type="button" className="pill" aria-pressed={saved} onClick={save}>
              <SavedIcon /><span>{t(saved ? 'watch.saved' : 'watch.save')}</span>
            </button>
            <button type="button" className="pill" onClick={share}><ShareIcon /><span>{t('watch.share')}</span></button>
            {/* Läraren kan redigera föreläsningar som har laddats upp, som i prototyp A */}
            {isTeacher && lecture.editable && (
              <Link className="pill" to={`/studio/redigera/${lecture.id}`}><EditIcon /><span>{t('watch.edit')}</span></Link>
            )}
          </div>
        </div>
        <p className="watch-notice" role="status">{notice}</p>
        <div className="desc-box">
          <p className="card-meta">
            <b>{[t('course.week', { n: lecture.week }), fmtMinutes(lecture.duration)].filter(Boolean).join(' · ')}</b>
            {lecture.status === 'utkast' && <> · <span className="badge-draft">{t('status.utkast')}</span></>}
          </p>
          {lecture.description && <p>{lecture.description}</p>}
          {lecture.chapters?.length > 0 && (
            <>
              <h2 className="sub-title">{t('watch.chapters')}</h2>
              <ChapterList store={media} chapters={lecture.chapters} tick={tick} />
            </>
          )}
          <details className="shortcuts">
            <summary>{t('watch.shortcuts')}</summary>
            <p className="card-meta">{t('watch.shortcutsHelp')}</p>
            <dl>
              {shortcuts.map(([keys, text]) => <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{t(text)}</dd></div>)}
            </dl>
          </details>
        </div>
      </div>

      <aside className="watch-side" aria-labelledby="playlist-h">
        <h2 id="playlist-h" className="section-title">{t('watch.playlist')}</h2>
        <p className="card-meta playlist-pos">
          <Link to={`/kurs/${course.id}`}>{course.name}</Link> · {t('watch.position', { i: index + 1, n: playable.length })}
        </p>
        <label className="autoplay">
          <input type="checkbox" checked={autoplay} onChange={e => setAutoplay(e.target.checked)} /> {t('watch.autoplay')}
        </label>
        <ol className="side-list">
          {playlist.map(l => (
            <li key={l.id}>
              {canPlay(l)
                ? <RowCard lecture={l} progress={progress} current={l.id === lecture.id} inCourse>
                    <p className="card-meta">{t('course.week', { n: l.week })}</p>
                  </RowCard>
                : <div className="row-card">
                    <Thumbnail lecture={l} />
                    <div>
                      <h3 className="card-title">{l.title}</h3>
                      <p className="card-meta">{t('course.week', { n: l.week })} · {t(`status.${l.status}`)}</p>
                    </div>
                  </div>}
            </li>
          ))}
        </ol>
      </aside>
    </div>
    </Profiler>
  );
}
