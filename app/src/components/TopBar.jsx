import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { useRole } from '../role.jsx';
import { MenuIcon, SearchIcon } from './icons.jsx';
import { ThemeButton } from './Settings.jsx';

/*
 * Sidhuvudet från prototyp A: meny, sidans namn, sökfält och användarens roll.
 * Rollen kommer från servern och går inte att byta här. Temaknappen ligger
 * uppe till höger, som på handledarens webbplats.
 */
export default function TopBar({ onMenu, menuExpanded }) {
  const { t } = useI18n();
  const { role, ready } = useRole();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const [query, setQuery] = useState('');

  // Sökfältet visar sökordet på resultatsidan och töms annars
  useEffect(() => { setQuery(pathname === '/sok' ? params.get('q') || '' : ''); }, [pathname, params]);

  function search(e) {
    e.preventDefault();
    const q = query.trim();
    navigate(q ? `/sok?q=${encodeURIComponent(q)}` : '/');
  }

  return (
    <header className="topbar">
      <button type="button" className="icon-btn" onClick={onMenu}
        aria-label={t('nav.menu')} aria-expanded={menuExpanded} aria-controls="sidebar">
        <MenuIcon />
      </button>
      <Link to="/" className="logo" aria-label={t('nav.homeLabel')}>
        <span>Arcada<b>Tube</b></span>
      </Link>
      <form className="search" role="search" onSubmit={search}>
        <label className="sr-only" htmlFor="q">{t('search.label')}</label>
        <input id="q" type="search" value={query} onChange={e => setQuery(e.target.value)}
          placeholder={t('search.placeholder')} autoComplete="off" />
        <button type="submit" aria-label={t('search.submit')}><SearchIcon /></button>
      </form>
      {/* Rollen enligt servern (role.jsx). Visas först när svaret har kommit, så att den inte blinkar till. */}
      {ready && (
        <span className={`role-badge is-${role}`}>
          <span className="sr-only">{t('role.label')}: </span>{t(`role.${role}`)}
        </span>
      )}
      <div className="topbar-tools">
        <ThemeButton />
      </div>
    </header>
  );
}
