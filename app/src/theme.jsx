import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useStoredState } from './storage.js';

/*
 * Ljust och mörkt tema. Utan eget val följer sidan operativsystemets
 * inställning (prefers-color-scheme). Ett eget val sparas och sätts som
 * data-theme på <html>, där CSS-variablerna i styles.css tar över.
 * Temat ligger i Context eftersom både sidhuvudet och sidomenyn läser det.
 */
const DARK = '(prefers-color-scheme: dark)';
const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [chosen, setChosen] = useStoredState('theme', null);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(DARK).matches);

  useEffect(() => {
    const mq = window.matchMedia(DARK);
    const onChange = e => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (chosen) document.documentElement.dataset.theme = chosen;
    else delete document.documentElement.dataset.theme;
  }, [chosen]);

  const theme = chosen || (systemDark ? 'dark' : 'light');
  const value = useMemo(() => ({
    theme,
    toggle: () => setChosen(theme === 'dark' ? 'light' : 'dark')
  }), [theme, setChosen]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
