import { useMutation } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { Link, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router';
import { logOut } from './api.ts';
import { APP_NAME } from './config.ts';
import { SkipLink } from './components/SkipLink.tsx';
import { useI18n } from './i18n/index.tsx';
import { AccuracyPage } from './pages/AccuracyPage.tsx';
import { DrivePage } from './pages/DrivePage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { JoinPage, ResetPage } from './pages/LinkPages.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { SignupPage } from './pages/SignupPage.tsx';
import { TripPage, TripsPage } from './pages/TripPages.tsx';
import { useMe, useSetMe } from './session.ts';

// Loaded when a page with a map is opened: the other pages do not need the engine.
const CityPage = lazy(() =>
  import('./city/CityPage.tsx').then(({ CityPage }) => ({ default: CityPage })),
);
const RidePage = lazy(() =>
  import('./city/RidePage.tsx').then(({ RidePage }) => ({ default: RidePage })),
);
const stage = () => import('./stage/pages.ts');
const MapStage = lazy(() => stage().then((pages) => ({ default: pages.MapStage })));
const DemoPage = lazy(() => stage().then((pages) => ({ default: pages.DemoPage })));
const RiderPage = lazy(() => stage().then((pages) => ({ default: pages.RiderPage })));
const RoutePage = lazy(() => stage().then((pages) => ({ default: pages.RoutePage })));
const WorkspacePage = lazy(() => stage().then((pages) => ({ default: pages.WorkspacePage })));
const RouteEditorPage = lazy(() => stage().then((pages) => ({ default: pages.RouteEditorPage })));

export function App() {
  const { t } = useI18n();
  return (
    <Suspense
      fallback={
        <p className="opening" role="status">
          {t('common.loading')}
        </p>
      }
    >
      <Routes>
        {/* The map fills the screen, and the page brings its own controls. */}
        <Route path="/dehradun" element={<CityPage />} />
        <Route path="/dehradun/ride" element={<RidePage />} />
        <Route element={<MapStage />}>
          <Route path="/demo" element={<DemoPage />} />
          <Route path="/r/:slug" element={<RiderPage />} />
          <Route path="/r/:slug/routes/:routeId" element={<RoutePage />} />
          <Route path="/w/:slug" element={<WorkspacePage />} />
          <Route path="/w/:slug/routes/:routeId" element={<RouteEditorPage />} />
        </Route>
        <Route element={<Paper />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/accuracy" element={<AccuracyPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/join" element={<JoinPage />} />
          <Route path="/reset" element={<ResetPage />} />
          <Route path="/w/:slug/trips" element={<TripsPage />} />
          <Route path="/w/:slug/trips/:tripId" element={<TripPage />} />
          <Route path="/w/:slug/drive" element={<DrivePage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

/** Pages to read or fill in, without a map. */
function Paper() {
  const { t, language, setLanguage } = useI18n();
  return (
    <>
      <SkipLink />
      <header className="site-header">
        <Link to="/" className="brand">
          <img src="/icon.svg" alt="" width="32" height="32" />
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
          aria-label={t('nav.language')}
          onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
        >
          {language === 'en' ? 'हिन्दी' : 'English'}
        </button>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}

function NotFound() {
  const { t } = useI18n();
  return (
    <div className="page narrow">
      <h1>{t('common.notFound')}</h1>
      <Link className="button primary" to="/dehradun">
        {t('landing.map')}
      </Link>
    </div>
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
