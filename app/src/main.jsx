import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import './styles.css';
import { I18nProvider } from './i18n.jsx';
import { ThemeProvider } from './theme.jsx';
import { RoleProvider } from './role.jsx';
import { startUserData } from './storage.js';
import App from './App.jsx';

// Hämtar kontots tittarhistorik, sparade föreläsningar och prenumerationer från servern
startUserData();

// HashRouter (#/kurs/c1) fungerar på skolans PHP-server utan .htaccess
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <HashRouter>
      <I18nProvider>
        <ThemeProvider>
          <RoleProvider>
            <App />
          </RoleProvider>
        </ThemeProvider>
      </I18nProvider>
    </HashRouter>
  </StrictMode>
);
