import { useState } from 'react';
import { Link } from 'react-router-dom';
import { refreshApi, sendJson, useApi } from '../api.js';
import { fmtTime, isPlayable, lecturesOf } from '../data.js';
import { useI18n } from '../i18n.jsx';
import { RequireTeacher } from '../role.jsx';
import { useTitle } from '../useTitle.js';
import { ErrorBox, Loading } from '../components/Status.jsx';
import { DeleteIcon, EditIcon, PlusIcon, UploadIcon } from '../components/icons.jsx';
import { Thumbnail } from '../components/VideoCard.jsx';

/*
 * Lärarens Studio från prototyp A: nyckeltal, kurserna (spellistorna), en
 * tabell över alla föreläsningar (även utkast) och knapparna för att skapa en
 * kurs och ladda upp. Kurser och föreläsningar som lärare har lagt till går att
 * redigera och ta bort härifrån; testdatan går inte att ändra.
 * Sidan laddas med React.lazy.
 */
export default function StudioPage() {
  return <RequireTeacher><Studio /></RequireTeacher>;
}

const STATUS_CLASS = { publicerad: 'is-pub', utkast: 'is-draft', kommande: 'is-upcoming' };

function Studio() {
  const { t, lang } = useI18n();
  const { data: courses, error } = useApi('courses.php?utkast=1');
  // Meddelandet efter en borttagning läses upp av skärmläsare (role="status")
  const [message, setMessage] = useState('');
  useTitle('Studio');

  async function remove(url, question, done) {
    if (!window.confirm(question)) return;
    try {
      const res = await sendJson('DELETE', url, null, lang);
      setMessage(done(res));
      refreshApi();
    } catch {
      setMessage(t('delete.failed'));
    }
  }
  const removeLecture = l => remove(`lecture.php?id=${encodeURIComponent(l.id)}`,
    t('confirm.deleteLecture', { title: l.title }), () => t('studio.deletedLecture', { title: l.title }));
  const removeCourse = c => remove(`course.php?id=${encodeURIComponent(c.id)}`,
    t('confirm.deleteCourse', { name: c.name, n: c.playlist.length }), res => t('studio.deletedCourse', { name: c.name, n: res.lectures }));

  // Redigera och ta bort för det som lärare har lagt till, annars en upplysning
  const actions = (item, title, editUrl, onDelete) => (
    <td className="t-actions">
      {item.editable
        ? <>
            <Link className="icon-btn" to={editUrl} aria-label={t('studio.edit', { title })}><EditIcon /></Link>
            <button type="button" className="icon-btn danger" onClick={onDelete} aria-label={t('studio.delete', { title })}><DeleteIcon /></button>
          </>
        : <span className="card-meta">{t('studio.testData')}</span>}
    </td>
  );

  if (error) return <ErrorBox />;
  if (!courses) return <Loading />;

  const lectures = lecturesOf(courses);
  const count = status => lectures.filter(l => l.status === status).length;
  const seconds = lectures.filter(isPlayable).reduce((sum, l) => sum + (l.duration || 0), 0);
  const hours = new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'sv-FI', { maximumFractionDigits: 1 }).format(seconds / 3600);
  // Testdatan finns bara lokalt (se api/lib.php). Utan den behövs ingen förklaring om vad som går att ändra.
  const hasTestData = courses.some(c => !c.editable) || lectures.some(l => !l.editable);

  return (
    <>
      <div className="studio-head">
        <h1 className="page-title">Studio</h1>
        <div className="studio-actions">
          <Link className="btn-ghost" to="/studio/ny-kurs"><PlusIcon /><span>{t('studio.newCourse')}</span></Link>
          <Link className="btn-primary" to="/studio/ladda-upp"><UploadIcon /><span>{t('studio.upload')}</span></Link>
        </div>
      </div>
      <div className="stats">
        <div className="stat"><span>{t('studio.published')}</span><b>{count('publicerad')}</b><small>{t('studio.hours', { h: hours })}</small></div>
        <div className="stat"><span>{t('studio.drafts')}</span><b>{count('utkast')}</b><small>{t('studio.draftsHelp')}</small></div>
        <div className="stat"><span>{t('studio.upcoming')}</span><b>{count('kommande')}</b><small>{t('studio.upcomingHelp')}</small></div>
      </div>
      <p className="studio-message" role="status">{message}</p>

      <h2 className="section-title">{t('studio.courses')}</h2>
      {courses.length === 0 ? <p className="empty">{t('studio.noCourses')}</p> : (
      <div className="table-wrap">
        <table className="table courses-table">
          <caption className="sr-only">{t('studio.coursesCaption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('studio.colCourse')}</th>
              <th scope="col">{t('studio.colTeacher')}</th>
              <th scope="col" className="num">{t('studio.colLectures')}</th>
              <th scope="col"><span className="sr-only">{t('studio.colActions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {courses.map(c => (
              <tr key={c.id}>
                <td>
                  <div className="t-video">
                    <span className="dot" style={{ background: c.color }} aria-hidden="true" />
                    <div>
                      <Link className="t-title" to={`/kurs/${c.id}`}>{c.name}</Link>
                      <span className="card-meta">{c.code}</span>
                    </div>
                  </div>
                </td>
                <td>{c.teacher}</td>
                <td className="num">{c.playlist.length}</td>
                {actions(c, c.name, `/studio/kurs/${c.id}`, () => removeCourse(c))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      <h2 className="section-title">{t('studio.lectures')}</h2>
      {lectures.length === 0 ? <p className="empty">{t('studio.noLectures')}</p> : (
      <div className="table-wrap">
        <table className="table">
          <caption className="sr-only">{t('studio.caption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('studio.colLecture')}</th>
              <th scope="col">{t('studio.colStatus')}</th>
              <th scope="col" className="num">{t('studio.colLength')}</th>
              <th scope="col"><span className="sr-only">{t('studio.colActions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {lectures.map(l => (
              <tr key={l.id}>
                <td>
                  <div className="t-video">
                    <Thumbnail lecture={l} mini />
                    <div>
                      {l.status === 'kommande'
                        ? <span className="t-title">{l.title}</span>
                        : <Link className="t-title" to={`/kurs/${l.course.id}/${l.id}`}>{l.title}</Link>}
                      <span className="card-meta">{l.course.name} · {t('course.week', { n: l.week })}</span>
                    </div>
                  </div>
                </td>
                <td><span className={`status ${STATUS_CLASS[l.status]}`}>{t(`status.${l.status}`)}</span></td>
                <td className="num">{l.duration ? fmtTime(l.duration) : '–'}</td>
                {actions(l, l.title, `/studio/redigera/${l.id}`, () => removeLecture(l))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
      {hasTestData && <p className="card-meta studio-note">{t('studio.note')}</p>}
    </>
  );
}
