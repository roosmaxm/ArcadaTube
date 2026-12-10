import { useSearchParams } from 'react-router-dom';
import { useApi } from '../api.js';
import { isPlayable, lecturesOf, searchLectures } from '../data.js';
import { useI18n } from '../i18n.jsx';
import { useUserData } from '../storage.js';
import { useTitle } from '../useTitle.js';
import { ErrorBox, Loading } from '../components/Status.jsx';
import { RowCard } from '../components/VideoCard.jsx';

export default function SearchPage() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const q = params.get('q') || '';
  const { data: courses, error } = useApi('courses.php');
  const progress = useUserData(d => d.progress);
  useTitle(t('search.title', { q }));

  if (error) return <ErrorBox />;
  if (!courses) return <Loading />;

  const results = searchLectures(lecturesOf(courses).filter(isPlayable), q);
  return (
    <>
      <h1 className="page-title">{t('search.title', { q })}</h1>
      <p className="lead">{results.length === 1 ? t('search.one') : t('search.many', { n: results.length })}</p>
      {results.length
        ? <ul className="list">{results.map(l => (
            <li key={l.id}><RowCard lecture={l} progress={progress}><p className="card-desc">{l.description}</p></RowCard></li>
          ))}</ul>
        : <p className="empty">{t('search.empty')}</p>}
    </>
  );
}
