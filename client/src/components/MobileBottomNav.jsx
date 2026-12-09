import React from 'react';
import { Building2, CalendarDays, Download, Settings, User } from 'lucide-react';
import { getSavedUser } from '../api/client';

export default function MobileBottomNav({ currentRoute, onNavigateHome, onNavigateCalendar, onNavigateUser, onNavigateAdmin, onInstallPwa, canInstallPwa }) {
  const user = getSavedUser();
  const firstName = user?.name ? user.name.split(' ')[0] : 'Mi Cuenta';

  return (
    <nav className="mobile-bottom-nav" aria-label="Navegación móvil">
      <button
        type="button"
        className={`mobile-tab-btn ${currentRoute === 'home' ? 'active' : ''}`}
        onClick={onNavigateHome}
      >
        <Building2 size={18} />
        <span>Espacios</span>
      </button>

      <button
        type="button"
        className="mobile-tab-btn"
        onClick={onNavigateCalendar}
      >
        <CalendarDays size={18} />
        <span>Calendario</span>
      </button>

      <button
        type="button"
        className={`mobile-tab-btn ${currentRoute === 'user' || currentRoute === 'register' ? 'active' : ''}`}
        onClick={onNavigateUser}
      >
        <User size={18} />
        <span>{firstName}</span>
      </button>

      {canInstallPwa ? (
        <button
          type="button"
          className="mobile-tab-btn highlight"
          onClick={onInstallPwa}
        >
          <Download size={18} />
          <span>Instalar</span>
        </button>
      ) : (
        <button
          type="button"
          className={`mobile-tab-btn ${currentRoute === 'admin' ? 'active' : ''}`}
          onClick={onNavigateAdmin}
        >
          <Settings size={18} />
          <span>Admin</span>
        </button>
      )}
    </nav>
  );
}
