import { useI18n } from '../i18n.jsx';
import { useTheme } from '../theme.jsx';
import { MoonIcon, SunIcon } from './icons.jsx';

// Temaknappen. Visas i sidhuvudet på stora skärmar och i sidomenyn på mobil.
// Språkknappen är borttagen, eftersom sidan till en början bara är på engelska.
export function ThemeButton({ inMenu }) {
  const { t } = useI18n();
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  if (inMenu) {
    return (
      <button type="button" className="nav-item" onClick={toggle}>
        {dark ? <SunIcon /> : <MoonIcon />}<span>{t(dark ? 'theme.light' : 'theme.dark')}</span>
      </button>
    );
  }
  return (
    <button type="button" className="icon-btn" onClick={toggle} aria-label={t(dark ? 'theme.toLight' : 'theme.toDark')}>
      {dark ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}
