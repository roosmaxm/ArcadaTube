import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApi } from '../api.js';
import { isPlayable, lecturesOf } from '../data.js';
import { useI18n } from '../i18n.jsx';
import { inProgress, useUserData } from '../storage.js';
import { useTitle } from '../useTitle.js';
import { ErrorBox, Loading, NotFound } from '../components/Status.jsx';
import SubscribeButton from '../components/SubscribeButton.jsx';
import { VideoCard } from '../components/VideoCard.jsx';

/*
 * Startsidan i prototyp A: filter på kurs, "Fortsätt titta" och ett rutnät
 * med föreläsningar. Med en kurs i adressen (/kurs/c1) visas bara den kursen.
 */
export default function HomePage() {
  const { courseId } = useParams();
  const { t } = useI18n();
  const { data: courses, error } = useApi('courses.php');
  const course = courses?.find(c => c.id === courseId);
  const [notice, setNotice] = useState('');
  // Renderas om när kontots data kommer från servern
  const user = useUserData(d => d);
  useTitle(course ? course.name : null);

  if (error) return <ErrorBox />;
  if (!courses) return <Loading />;
  if (courseId && !course) return <NotFound />;

  const progress = user.progress;
  const all = lecturesOf(courses).filter(isPlayable);
  const shown = course ? all.filter(l => l.course.id === course.id) : all;
  const continuing = course ? [] : inProgress(all, progress).slice(0, 4);
  // De fyra första miniatyrerna i det första rutnätet syns direkt och hämtas därför
  // direkt; den första är oftast sidans största element (LCP). Övriga hämtas lazy.
  const priority = (i, firstGrid) => (!firstGrid || i > 3 ? null : i === 0 ? 'high' : 'eager');

  return (
    <>
      {course ? (
        <>
          <div className="course-head">
            <h1 className="page-title">{course.name}</h1>
            <SubscribeButton course={course} onToggle={setNotice} />
          </div>
          <p className="lead">{[course.code, course.teacher, course.description].filter(Boolean).join(' · ')}</p>
          <p className="watch-notice courses-notice" role="status">{notice}</p>
        </>
      ) : (
        <h1 className="sr-only">{t('home.title')}</h1>
      )}

      <nav className="chips" aria-label={t('home.filter')}>
        <Link className="chip" to="/" aria-current={course ? undefined : 'true'}>{t('home.all')}</Link>
        {courses.map(c => (
          <Link key={c.id} className="chip" to={`/kurs/${c.id}`} aria-current={course?.id === c.id ? 'true' : undefined}>{c.name}</Link>
        ))}
      </nav>

      {continuing.length > 0 && (
        <section aria-labelledby="cont-h">
          <h2 id="cont-h" className="section-title">{t('nav.history')}</h2>
          <ul className="grid">
            {continuing.map((l, i) => <li key={l.id}><VideoCard lecture={l} progress={progress} priority={priority(i, true)} /></li>)}
          </ul>
        </section>
      )}

      <section aria-labelledby="all-h">
        <h2 id="all-h" className="section-title">{t(course ? 'home.allInCourse' : 'home.latest')}</h2>
        {shown.length
          ? <ul className="grid">{shown.map((l, i) => <li key={l.id}><VideoCard lecture={l} progress={progress} priority={priority(i, !continuing.length)} /></li>)}</ul>
          : <p className="empty">{t('home.empty')}</p>}
      </section>
    </>
  );
}
