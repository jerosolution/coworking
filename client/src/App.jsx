import React, { useEffect, useState } from 'react';
import { api, subscribeRealtime } from './api/client';
import HomePage from './pages/HomePage';
import AdminPage from './pages/AdminPage';

export default function App() {
  const [route, setRoute] = useState(() => (window.location.hash === '#/admin' ? 'admin' : 'home'));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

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
      setRoute(window.location.hash === '#/admin' ? 'admin' : 'home');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      unsub();
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  function navigateTo(nextRoute) {
    window.location.hash = nextRoute === 'admin' ? '#/admin' : '#top';
    setRoute(nextRoute);
    window.scrollTo(0, 0);
  }

  if (route === 'admin') {
    return <AdminPage onExitAdmin={() => navigateTo('home')} onPublicRefresh={loadBootstrap} />;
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

  return <HomePage data={data} onOpenAdmin={() => navigateTo('admin')} onRefresh={loadBootstrap} />;
}
