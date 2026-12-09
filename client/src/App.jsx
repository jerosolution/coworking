import React, { useEffect, useState } from 'react';
import { api, subscribeRealtime } from './api/client';
import HomePage from './pages/HomePage';
import AdminPage from './pages/AdminPage';
import UserPage from './pages/UserPage';
import MobileBottomNav from './components/MobileBottomNav';

function resolveRouteFromHash() {
  if (window.location.hash === '#/admin') return 'admin';
  if (window.location.hash === '#/registro') return 'register';
  if (window.location.hash === '#/cuenta') return 'user';
  return 'home';
}

export default function App() {
  const [route, setRoute] = useState(resolveRouteFromHash);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [deferredPrompt, setDeferredPrompt] = useState(null);

  async function loadBootstrap() {
    try {
      const payload = await api.getBootstrap();
      setData(payload);
      setError('');
    } catch (err) {
      setError(err.message || 'No se pudo conectar con el servidor.');
    }
  }

  useEffect(() => {
    loadBootstrap();
    const unsub = subscribeRealtime((evt) => {
      if (evt.type === 'settings_updated' || evt.type === 'calendar_updated') {
        loadBootstrap();
      }
    });
    const onHashChange = () => {
      setRoute(resolveRouteFromHash());
    };
    const onBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    return () => {
      unsub();
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    };
  }, []);

  function navigateTo(nextRoute, anchor = '#top') {
    if (nextRoute === 'admin') window.location.hash = '#/admin';
    else if (nextRoute === 'register') window.location.hash = '#/registro';
    else if (nextRoute === 'user') window.location.hash = '#/cuenta';
    else window.location.hash = anchor;
    setRoute(nextRoute);
    if (anchor === '#top') window.scrollTo(0, 0);
  }

  async function handleInstallPwa() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice.catch(() => {});
    setDeferredPrompt(null);
  }

  const bottomNav = (
    <MobileBottomNav
      currentRoute={route}
      onNavigateHome={() => navigateTo('home', '#espacios')}
      onNavigateCalendar={() => {
        navigateTo('home', '#calendario');
        setTimeout(() => {
          document.getElementById('calendario')?.scrollIntoView({ behavior: 'smooth' });
        }, 80);
      }}
      onNavigateUser={() => navigateTo('user')}
      onNavigateAdmin={() => navigateTo('admin')}
      canInstallPwa={Boolean(deferredPrompt)}
      onInstallPwa={handleInstallPwa}
    />
  );

  if (route === 'admin') {
    return (
      <>
        <AdminPage onExitAdmin={() => navigateTo('home')} onPublicRefresh={loadBootstrap} />
        {bottomNav}
      </>
    );
  }

  if (route === 'user' || route === 'register') {
    return (
      <>
        <UserPage
          spaces={data?.spaces || []}
          settings={data?.settings || {}}
          initialAuthMode={route === 'register' ? 'register' : 'login'}
          onExitUser={() => navigateTo('home')}
          onPublicRefresh={loadBootstrap}
        />
        {bottomNav}
      </>
    );
  }

  if (error) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px' }}>
        <div className="panel-card" style={{ maxWidth: '480px', textAlign: 'center' }}>
          <h1 className="font-serif" style={{ marginTop: 0 }}>Servidor no disponible</h1>
          <p style={{ color: 'var(--ink-muted)' }}>{error}</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={loadBootstrap}>
            Reintentar conexión
          </button>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-muted)' }}>
        Cargando espacios...
      </div>
    );
  }

  return (
    <>
      <HomePage
        data={data}
        onOpenUser={() => navigateTo('user')}
        onOpenRegister={() => navigateTo('register')}
        onOpenAdmin={() => navigateTo('admin')}
        onRefresh={loadBootstrap}
        canInstallPwa={Boolean(deferredPrompt)}
        onInstallPwa={handleInstallPwa}
      />
      {bottomNav}
    </>
  );
}
