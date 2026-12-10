import { NavLink } from 'react-router-dom';
import { useApi } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useRole } from '../role.jsx';
import { useSubscriptions } from '../storage.js';
import { CoursesIcon, HistoryIcon, HomeIcon, SavedIcon, StudioIcon } from './icons.jsx';
import { ThemeButton } from './Settings.jsx';

// Sidomenyn från prototyp A. Studio visas bara för lärare. Under "My courses" visas
// de kurser som användaren prenumererar på (sidan Courses, /kurser).
export default function Sidebar() {
  const { t } = useI18n();
  const { isTeacher } = useRole();
  const { data: courses } = useApi('courses.php');
  const subs = useSubscriptions();
  const mine = courses?.filter(c => subs.includes(c.id)) ?? [];

  return (
    <nav id="sidebar" className="sidebar" aria-label={t('nav.label')}>
      <NavLink to="/" end className="nav-item"><HomeIcon /><span>{t('nav.home')}</span></NavLink>
      <NavLink to="/kurser" className="nav-item"><CoursesIcon /><span>{t('nav.browse')}</span></NavLink>
      <NavLink to="/historik" className="nav-item"><HistoryIcon /><span>{t('nav.history')}</span></NavLink>
      <NavLink to="/sparade" className="nav-item"><SavedIcon /><span>{t('nav.saved')}</span></NavLink>
      <hr />
      {courses?.length > 0 && <h2 className="nav-heading">{t('nav.courses')}</h2>}
      {courses?.length > 0 && mine.length === 0 && <p className="nav-hint">{t('nav.noSubscriptions')}</p>}
      {mine.map(c => (
        <NavLink key={c.id} to={`/kurs/${c.id}`} end className="nav-item nav-course">
          <span className="dot" style={{ background: c.color }} aria-hidden="true" />
          <span>{c.name}</span>
        </NavLink>
      ))}
      {isTeacher && (
        <>
          <hr />
          <h2 className="nav-heading">{t('nav.teacher')}</h2>
          <NavLink to="/studio" className="nav-item"><StudioIcon /><span>Studio</span></NavLink>
        </>
      )}
      <div className="sidebar-settings">
        <hr />
        <h2 className="nav-heading">{t('nav.settings')}</h2>
        <ThemeButton inMenu />
      </div>
    </nav>
  );
}
