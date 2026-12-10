import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getJson } from './api.js';
import { useI18n } from './i18n.jsx';
import { Loading } from './components/Status.jsx';

/*
 * Användarens roll, student eller lärare. Servern avgör vem som är lärare
 * (api/me.php) utifrån Arcadas inloggning och lärarlistan i api/lib.php, och
 * rollen går inte att byta i gränssnittet. Sidhuvudet visar rollen.
 * Komponenterna läser den med useRole() och behöver inte veta varifrån den
 * kommer.
 */
const RoleContext = createContext(null);

export function RoleProvider({ children }) {
  const [me, setMe] = useState(null);

  useEffect(() => {
    const ctrl = new AbortController();
    getJson('me.php', ctrl.signal)
      .then(setMe)
      // Svarar servern inte behandlas användaren som student
      .catch(error => { if (error.name !== 'AbortError') setMe({ user: null, teacher: false }); });
    return () => ctrl.abort();
  }, []);

  const isTeacher = Boolean(me?.teacher);
  const value = useMemo(() => ({
    role: isTeacher ? 'teacher' : 'student', isTeacher,
    user: me?.user ?? null, name: me?.name ?? me?.user ?? '', ready: me !== null
  }), [isTeacher, me]);
  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
}

export function useRole() {
  return useContext(RoleContext);
}

// Lärarens sidor visar en förklaring för studenter i stället för innehållet.
// Det är bara gränssnittet: servern måste själv kontrollera rollen.
export function RequireTeacher({ children }) {
  const { isTeacher, ready } = useRole();
  const { t } = useI18n();
  if (!ready) return <Loading />;
  if (isTeacher) return children;
  return (
    <div className="notice">
      <h1 className="page-title">{t('studio.onlyTeachers')}</h1>
      <p>{t('studio.notTeacher')}</p>
    </div>
  );
}
