import { Link, NavLink, Route, Routes } from 'react-router';
import { APP_NAME } from './config.ts';
import { useI18n } from './i18n/index.tsx';
import { DrivePage } from './pages/DrivePage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { RoutePage } from './pages/RoutePage.tsx';

export function App() {
  const { t, language, setLanguage } = useI18n();
  return (
    <>
      <a className="skip-link" href="#main">
        {t('nav.skip')}
      </a>
      <header className="site-header">
        <Link to="/" className="brand">
          {APP_NAME}
        </Link>
        <nav>
          <NavLink to="/" end>
            {t('nav.home')}
          </NavLink>
          <NavLink to="/drive">{t('nav.drive')}</NavLink>
        </nav>
        <button
          type="button"
          className="language"
          lang={language === 'en' ? 'hi' : 'en'}
          onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
        >
          {t('nav.language')}
        </button>
      </header>
      <main id="main" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/routes/:routeId" element={<RoutePage />} />
          <Route path="/drive" element={<DrivePage />} />
          <Route path="*" element={<p className="notice">{t('common.notFound')}</p>} />
        </Routes>
      </main>
    </>
  );
}
