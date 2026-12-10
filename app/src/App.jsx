import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { useI18n } from './i18n.jsx';
import TopBar from './components/TopBar.jsx';
import Sidebar from './components/Sidebar.jsx';
import { Loading, NotFound } from './components/Status.jsx';
import HomePage from './pages/HomePage.jsx';
import WatchPage from './pages/WatchPage.jsx';
import SearchPage from './pages/SearchPage.jsx';
import ListPage from './pages/ListPage.jsx';
import CoursesPage from './pages/CoursesPage.jsx';

// Lärarens sidor laddas först när de öppnas, så att studenter inte hämtar koden
const StudioPage = lazy(() => import('./pages/StudioPage.jsx'));
const UploadPage = lazy(() => import('./pages/UploadPage.jsx'));
const NewCoursePage = lazy(() => import('./pages/NewCoursePage.jsx'));
const EditCoursePage = lazy(() => import('./pages/NewCoursePage.jsx').then(m => ({ default: m.EditCoursePage })));
const EditLecturePage = lazy(() => import('./pages/EditLecturePage.jsx'));

function useMedia(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = e => setMatches(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/*
 * Layouten från prototyp A: sidhuvud, sidomeny och innehåll. På stora skärmar
 * fäller menyknappen ihop sidomenyn. På små skärmar och på videosidan fälls
 * menyn i stället ut över innehållet.
 */
export default function App() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const mainRef = useRef(null);
  const first = useRef(true);
  const narrow = useMedia('(max-width: 1023px)');
  const isWatch = /^\/kurs\/[^/]+\/[^/]+$/.test(pathname);
  const overlay = narrow || isWatch;
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  // Vid sidbyte stängs menyn och fokus flyttas till innehållet (WCAG 2.4.3)
  useEffect(() => {
    setMenuOpen(false);
    if (first.current) { first.current = false; return; }
    window.scrollTo(0, 0);
    mainRef.current.focus({ preventScroll: true });
  }, [pathname]);

  // Escape stänger en utfälld meny
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = e => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const toggleMenu = () => (overlay ? setMenuOpen(o => !o) : setCollapsed(c => !c));
  // Med HashRouter skulle href="#main" byta route, därför flyttas fokus i koden
  const skip = e => { e.preventDefault(); mainRef.current.focus(); };
  const classes = ['app', collapsed && 'menu-collapsed', menuOpen && 'menu-open', isWatch && 'is-watch'].filter(Boolean).join(' ');

  return (
    <div className={classes}>
      <a className="skip-link" href="#main" onClick={skip}>{t('skip')}</a>
      <TopBar onMenu={toggleMenu} menuExpanded={overlay ? menuOpen : !collapsed} />
      <div className="layout">
        <Sidebar />
        {overlay && menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}
        <main id="main" ref={mainRef} tabIndex={-1}>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/kurs/:courseId" element={<HomePage />} />
              <Route path="/kurs/:courseId/:lectureId" element={<WatchPage />} />
              <Route path="/sok" element={<SearchPage />} />
              <Route path="/historik" element={<ListPage kind="history" />} />
              <Route path="/sparade" element={<ListPage kind="saved" />} />
              <Route path="/kurser" element={<CoursesPage />} />
              <Route path="/studio" element={<StudioPage />} />
              <Route path="/studio/ladda-upp" element={<UploadPage />} />
              <Route path="/studio/ny-kurs" element={<NewCoursePage />} />
              <Route path="/studio/kurs/:courseId" element={<EditCoursePage />} />
              <Route path="/studio/redigera/:lectureId" element={<EditLecturePage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
