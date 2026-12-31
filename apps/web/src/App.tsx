import { useMutation } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';
import { logOut } from './api.ts';
import { APP_NAME } from './config.ts';
import { useI18n } from './i18n/index.tsx';
import { AccuracyPage } from './pages/AccuracyPage.tsx';
import { DemoPage } from './pages/DemoPage.tsx';
import { DrivePage } from './pages/DrivePage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { JoinPage, ResetPage } from './pages/LinkPages.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { RiderPage } from './pages/RiderPage.tsx';
import { RouteEditorPage } from './pages/RouteEditorPage.tsx';
import { RoutePage } from './pages/RoutePage.tsx';
import { SignupPage } from './pages/SignupPage.tsx';
import { TripPage, TripsPage } from './pages/TripPages.tsx';
import { WorkspacePage } from './pages/WorkspacePage.tsx';
import { useMe, useSetMe } from './session.ts';

/** Loaded only when it is opened: other pages do not need the map engine. */
const CityPage = lazy(() =>
  import('./city/CityPage.tsx').then(({ CityPage }) => ({ default: CityPage })),
);

const RidePage = lazy(() =>
  import('./city/RidePage.tsx').then(({ RidePage }) => ({ default: RidePage })),
);

export function App() {
  const { t, language, setLanguage } = useI18n();
  const { pathname } = useLocation();
  // The city map fills the whole screen and brings its own controls.
  if (pathname.startsWith('/dehradun')) {
    return (
      <Suspense fallback={<p className="notice">{t('common.loading')}</p>}>
        <Routes>
          <Route path="/dehradun/ride" element={<RidePage />} />
          <Route path="*" element={<CityPage />} />
        </Routes>
      </Suspense>
    );
  }
  return (
    <>
      <a className="skip-link" href="#main">
        {t('nav.skip')}
      </a>
      <header className="site-header">
        <Link to="/" className="brand">
          <img src="/icon.svg" alt="" width="30" height="30" />
          {APP_NAME}
        </Link>
        <nav>
          <NavLink to="/dehradun">{t('nav.map')}</NavLink>
          <AccountLink />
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
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/demo" element={<DemoPage />} />
          <Route path="/accuracy" element={<AccuracyPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/join" element={<JoinPage />} />
          <Route path="/reset" element={<ResetPage />} />
          <Route path="/r/:slug" element={<RiderPage />} />
          <Route path="/r/:slug/routes/:routeId" element={<RoutePage />} />
          <Route path="/w/:slug" element={<WorkspacePage />} />
          <Route path="/w/:slug/routes/:routeId" element={<RouteEditorPage />} />
          <Route path="/w/:slug/trips" element={<TripsPage />} />
          <Route path="/w/:slug/trips/:tripId" element={<TripPage />} />
          <Route path="/w/:slug/drive" element={<DrivePage />} />
          <Route path="*" element={<p className="notice">{t('common.notFound')}</p>} />
        </Routes>
      </main>
    </>
  );
}

function AccountLink() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const setMe = useSetMe();
  const me = useMe();
  const leave = useMutation({
    mutationFn: logOut,
    onSuccess: () => {
      setMe({ user: null, orgs: [] });
      void navigate('/');
    },
  });
  if (!me.data) return null;
  if (!me.data.user) return <NavLink to="/login">{t('nav.login')}</NavLink>;
  return (
    <button type="button" disabled={leave.isPending} onClick={() => leave.mutate()}>
      {t('nav.logout')}
    </button>
  );
}
