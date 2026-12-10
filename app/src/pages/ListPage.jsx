import { useApi } from '../api.js';
import { fmtTime, isPlayable, lecturesOf } from '../data.js';
import { useI18n } from '../i18n.jsx';
import { inProgress, pct, useUserData } from '../storage.js';
import { useTitle } from '../useTitle.js';
import { ErrorBox, Loading } from '../components/Status.jsx';
import { RowCard } from '../components/VideoCard.jsx';

// "Fortsätt titta" (kind="history") och "Sparade" (kind="saved"), som i prototyp A
export default function ListPage({ kind }) {
  const { t } = useI18n();
  const { data: courses, error } = useApi('courses.php');
  const title = t(kind === 'history' ? 'nav.history' : 'nav.saved');
  // Renderas om när kontots data kommer från servern
  const user = useUserData(d => d);
  useTitle(title);

  if (error) return <ErrorBox />;
  if (!courses) return <Loading />;

  const progress = user.progress;
  const all = lecturesOf(courses).filter(isPlayable);
  const list = kind === 'history'
    ? inProgress(all, progress)
    : user.saved.map(id => all.find(l => l.id === id)).filter(Boolean);

  return (
    <>
      <h1 className="page-title">{title}</h1>
      {list.length
        ? <ul className="list">{list.map(l => (
            <li key={l.id}>
              <RowCard lecture={l} progress={progress}>
                <p className="card-meta">{t('list.watched', { pct: pct(l, progress) })} · {fmtTime(l.duration)}</p>
              </RowCard>
            </li>
          ))}</ul>
        : <p className="empty">{t(kind === 'history' ? 'list.emptyHistory' : 'list.emptySaved')}</p>}
    </>
  );
}
