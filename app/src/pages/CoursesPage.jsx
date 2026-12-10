import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useTitle } from '../useTitle.js';
import SubscribeButton from '../components/SubscribeButton.jsx';
import { ErrorBox, Loading } from '../components/Status.jsx';

/*
 * Alla kurser att bläddra bland. Med Subscribe läggs en kurs till under
 * "My courses" i sidomenyn, och kursnamnet leder till kursens sida.
 */
export default function CoursesPage() {
  const { t } = useI18n();
  const { data: courses, error } = useApi('courses.php');
  const [notice, setNotice] = useState('');
  useTitle(t('courses.title'));

  if (error) return <ErrorBox />;
  if (!courses) return <Loading />;

  return (
    <>
      <h1 className="page-title">{t('courses.title')}</h1>
      <p className="lead">{t('courses.intro')}</p>
      <p className="watch-notice courses-notice" role="status">{notice}</p>
      {courses.length === 0 ? <p className="empty">{t('courses.empty')}</p> : (
        <ul className="course-list">
          {courses.map(c => {
            const n = c.playlist.length;
            return (
              <li key={c.id} className="course-item">
                <span className="avatar" style={{ background: c.color }} aria-hidden="true">{(c.teacher || c.name)[0]}</span>
                <div className="course-body">
                  <h2 className="course-name"><Link to={`/kurs/${c.id}`}>{c.name}</Link></h2>
                  <p className="card-meta">
                    {[c.code, c.teacher, t(n === 1 ? 'courses.one' : 'courses.many', { n })].filter(Boolean).join(' · ')}
                  </p>
                  {c.description && <p className="course-desc">{c.description}</p>}
                </div>
                <SubscribeButton course={c} onToggle={setNotice} />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
