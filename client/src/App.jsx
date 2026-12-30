import { useCallback, useEffect, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import Logo from './components/Logo.jsx';
import { markAppReady } from './boot.js';
import { useAuth } from './context/AuthContext.jsx';
import { SettingsProvider, useSettings } from './context/SettingsContext.jsx';
import { TrackerProvider, useTracker } from './context/TrackerContext.jsx';
import { AddBetProvider, useAddBet } from './context/AddBetContext.jsx';
import { AccountPromptProvider } from './context/AccountPromptContext.jsx';
import TrackerBar from './components/TrackerBar.jsx';
import Icon from './components/Icon.jsx';
import Spinner from './components/Spinner.jsx';
import Login from './pages/Login.jsx';
import Onboarding from './pages/Onboarding.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Bets from './pages/Bets.jsx';
import Analytics from './pages/Analytics.jsx';
import Account from './pages/Account.jsx';
import AdminStats from './pages/AdminStats.jsx';
import AdminUsers from './pages/AdminUsers.jsx';
import Pricing from './pages/Pricing.jsx';
import Community from './pages/Community.jsx';
import Racing from './pages/Racing.jsx';
import Offers from './pages/Offers.jsx';
import { CalculatorsIndex, CalculatorPage } from './pages/Calculators.jsx';
import { useCommunityUnread } from './communityUnread.js';
import { FEATURES } from './features.js';
import InstallGate from './components/InstallGate.jsx';
import OfflineBar from './components/OfflineBar.jsx';
import AdConsent from './components/AdConsent.jsx';
import PullToRefresh from './components/PullToRefresh.jsx';
import { PreviewBar } from './components/PreviewSwitch.jsx';
import { onRefreshRequest } from './refresh.js';
import { invalidateData } from './dataCache.js';
import { isStandalone, isIOS, isAndroid, inAppBrowser } from './pwa.js';
import UsageTracker from './components/UsageTracker.jsx';
import Share from './pages/Share.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import Terms from './pages/Terms.jsx';
import Privacy from './pages/Privacy.jsx';
import Blog from './pages/Blog.jsx';
import BlogPost from './pages/BlogPost.jsx';

const NAV_ALL = [
  { to: '/', end: true, icon: 'house', label: 'Dashboard', short: 'Home' },
  { to: '/bets', icon: 'bets', label: 'My bets', short: 'Bets' },
  { to: '/analytics', icon: 'analytics', label: 'Analytics', short: 'Stats' },
  { to: '/offers', icon: 'gift', label: 'Offers', short: 'Offers' },
  { to: '/racing', icon: 'racing', label: 'Racing', short: 'Racing' },
  { to: '/community', icon: 'users', label: 'Community', short: 'Community' },
  { to: '/pricing', icon: 'zap', label: 'Plans', short: 'Plans' },
  { to: '/account', icon: 'account', label: 'Account', short: 'You' },
];

const NAV = NAV_ALL.filter((n) => (FEATURES.community || n.to !== '/community') && (FEATURES.racing || n.to !== '/racing') && (FEATURES.offers || n.to !== '/offers'));

// The mobile bottom bar: Home · Bets · [+ add] · Stats · You. Customise
// (Style) lives inside the You/Account page there to keep the bar to five.
const BOTTOM_NAV = [
  { to: '/', end: true, icon: 'house', short: 'Home' },
  { to: '/bets', icon: 'bets', short: 'Bets' },
  { to: '/analytics', icon: 'analytics', short: 'Stats' },
  { to: '/account', icon: 'account', short: 'You' },
];

function Sidebar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const link = ({ isActive }) => 'nav-link' + (isActive ? ' active' : '');
  const unread = useCommunityUnread();
  return (
    <aside className="sidebar">
      <div className="brand">
        <Logo />
      </div>
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} className={link}>
          <Icon name={n.icon} size={18} /> {n.label}
          {n.to === '/community' && unread > 0 && <span className="nav-dot">{unread > 99 ? '99+' : unread}</span>}
        </NavLink>
      ))}
      {user?.isAdmin && (
        <NavLink to="/admin" className={link}>
          <Icon name="pulse" size={18} /> Insights
        </NavLink>
      )}
      <div className="nav-spacer" />
      <div className="nav-link" style={{ cursor: 'default', fontSize: 13 }}>{user?.username}</div>
      <div className="nav-link" onClick={() => { logout(); navigate('/'); }}>Log out</div>
    </aside>
  );
}

function BottomNav() {
  const { openAddBet } = useAddBet();
  const bnav = ({ isActive }) => 'bnav' + (isActive ? ' active' : '');
  const left = BOTTOM_NAV.slice(0, 2);
  const right = BOTTOM_NAV.slice(2);
  const addBet = () => openAddBet();
  return (
    <nav className="bottom-nav">
      {left.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} className={bnav}>
          <Icon name={n.icon} size={22} />
          {n.short}
        </NavLink>
      ))}
      <button type="button" className="bnav-add" aria-label="Add bet" onClick={addBet}>
        <span>+</span>
      </button>
      {right.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} className={bnav}>
          <Icon name={n.icon} size={22} />
          {n.short}
        </NavLink>
      ))}
    </nav>
  );
}

// The signed-in screens. Lives inside the tracker provider so a refresh can re-fetch the trackers too.
// A soft refresh drops cached data and re-opens the page on screen (a new `key`), so whichever page you're
// on loads fresh data, whatever it was or wasn't already listening for.
function AppBody() {
  const { refresh: refreshTrackers, loading: trackersLoading } = useTracker();
  const [rk, setRk] = useState(0);
  const loc = useLocation();
  // Home, My bets and Stats re-read their data in place when it's invalidated, so they just update where
  // they are. Any other page is reopened (a new `key`) so it loads fresh too.
  const reloadsItself = ['/', '/bets', '/analytics'].includes(loc.pathname);
  const soft = useCallback(async () => {
    invalidateData();
    try { await refreshTrackers(); } catch { /* the page's own loading will show any problem */ }
    if (!reloadsItself) setRk((k) => k + 1);
  }, [refreshTrackers, reloadsItself]);
  useEffect(() => onRefreshRequest(soft), [soft]);

  // The home-screen icon's long-press shortcut "Add a bet" opens the app at /?add=1.
  const { openAddBet } = useAddBet();
  const nav = useNavigate();
  useEffect(() => {
    if (trackersLoading) return; // wait to know whether there's a tracker to add to
    const q = new URLSearchParams(loc.search);
    if (q.get('add') !== '1') return;
    q.delete('add');
    const rest = q.toString();
    nav(loc.pathname + (rest ? `?${rest}` : ''), { replace: true });
    openAddBet();
  }, [loc.search, trackersLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PullToRefresh onRefresh={soft} />
      <div className="app-shell">
        <Sidebar />
        <div className="content-col">
          <TrackerBar />
          <OfflineBar />
          <PreviewBar />
          <Routes key={rk}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/bets" element={<Bets />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/calculators" element={<CalculatorsIndex />} />
            <Route path="/calculators/:slug" element={<CalculatorPage />} />
            <Route path="/offers" element={FEATURES.offers ? <Offers /> : <Navigate to="/" replace />} />
            <Route path="/racing" element={FEATURES.racing ? <Racing /> : <Navigate to="/" replace />} />
            <Route path="/customise" element={<Navigate to="/account?open=display,app" replace />} />
            <Route path="/community" element={FEATURES.community ? <Community /> : <Navigate to="/" replace />} />
            <Route path="/pricing" element={<Pricing />} />
            <Route path="/account" element={<Account />} />
            <Route path="/admin" element={<AdminStats />} />
            <Route path="/admin/users" element={<AdminUsers />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </>
  );
}

function ShellInner() {
  const { settings } = useSettings();
  const location = useLocation();
  const showApp = !!settings && !(settings.profile && !settings.profile.onboarded);

  // Lock the document to the viewport only while the app shell is on screen, so
  // just the content area scrolls (kills the small iOS toolbar scroll/snap).
  // Public/long pages (login, onboarding, landing, legal) keep normal scrolling.
  useEffect(() => {
    if (!showApp) return;
    document.body.classList.add('app-view');
    return () => document.body.classList.remove('app-view');
  }, [showApp]);

  // The Dashboard dismisses the boot splash once its own data is in (to avoid a
  // splash → spinner flash). Every other route has its own loading UI, so if a
  // reload lands there (e.g. returning to the installed app), dismiss the splash
  // as soon as the shell is shown rather than leaving it spinning.
  useEffect(() => {
    if (showApp && location.pathname !== '/') markAppReady();
  }, [showApp, location.pathname]);

  // Wait for settings, then send brand-new accounts through the questionnaire.
  // While settings load, the #boot splash overlay stays up; if that safety
  // timer has already cleared it (a slow load), show a spinner, never a blank.
  if (!settings) return <div className="main"><Spinner /></div>;
  if (settings.profile && !settings.profile.onboarded) return <OnboardingReady />;

  return (
    <TrackerProvider>
      <AccountPromptProvider>
        <AddBetProvider>
          <AppBody />
          {/* Mobile-only: bottom tab bar with a centred add button */}
          <BottomNav />
        </AddBetProvider>
      </AccountPromptProvider>
    </TrackerProvider>
  );
}

// Show the "add to home screen" step once, right after sign-up, on phones that can do it
// (not on desktop, not when already installed, not inside X/Instagram's mini-browser).
function wantsInstallGate() {
  try {
    if (localStorage.getItem('bt_install_gate') !== '1') return false;
  } catch { return false; }
  return (isIOS() || isAndroid()) && !isStandalone() && !inAppBrowser();
}

function AppShell() {
  const [gate, setGate] = useState(wantsInstallGate);
  if (gate) {
    return <InstallGate onDone={() => { try { localStorage.removeItem('bt_install_gate'); } catch {} setGate(false); }} />;
  }
  return (
    <SettingsProvider>
      <ShellInner />
    </SettingsProvider>
  );
}

// Login and Onboarding have no data to wait on, so they're "ready" as soon as
// they mount — dismiss the boot splash then.
function LoginReady() {
  useEffect(() => { markAppReady(); }, []);
  return <Login />;
}
function OnboardingReady() {
  useEffect(() => { markAppReady(); }, []);
  return <Onboarding />;
}

// Public pages have no app data to wait for, so drop the boot splash as soon as they mount
// (otherwise a direct visit to a share link, the blog or the legal pages sits behind it).
const PUBLIC_PREFIXES = ['/share/', '/reset-password', '/terms', '/privacy', '/blog', '/calculators'];

export default function App() {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  useEffect(() => {
    if (PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p))) markAppReady();
  }, [pathname]);

  return (
    <>
      <UsageTracker />
      <AdConsent />
      <Routes>
      {/* Public routes — accessible without a session. */}
      <Route path="/share/:publicId" element={<Share />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/privacy" element={<Privacy />} />
      {/* Visitors get the public calculators; signed-in people get them inside the app (see AppBody). */}
      {!user && !loading && <Route path="/calculators" element={<CalculatorsIndex />} />}
      {!user && !loading && <Route path="/calculators/:slug" element={<CalculatorPage />} />}
      <Route path="/blog" element={<Blog />} />
      <Route path="/blog/:slug" element={<BlogPost />} />
      <Route
        path="*"
        element={
          loading ? (
            // The #boot splash overlay covers this until a screen is ready; if
            // the splash safety timer fires first, show a spinner, not a blank.
            <div className="main"><Spinner /></div>
          ) : user ? (
            <AppShell />
          ) : (
            <LoginReady />
          )
        }
      />
      </Routes>
    </>
  );
}
