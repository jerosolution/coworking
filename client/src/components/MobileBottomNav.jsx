import React from 'react';
import { Building2, CalendarDays, Download, User } from 'lucide-react';
import { getSavedUser } from '../api/client';

export default function MobileBottomNav({ currentRoute, onNavigateHome, onNavigateCalendar, onNavigateUser, onInstallPwa, canInstallPwa }) {
  const user = getSavedUser();
  const firstName = user?.name ? user.name.split(' ')[0] : 'Mi Cuenta';

  if (currentRoute === 'admin') return null;

  return (
    <nav
      className="mobile-bottom-nav"
      style={{ gridTemplateColumns: `repeat(${canInstallPwa ? 4 : 3}, 1fr)` }}
      aria-label="Navegación móvil"
    >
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

      {canInstallPwa && (
        <button
          type="button"
          className="mobile-tab-btn highlight"
          onClick={onInstallPwa}
        >
          <Download size={18} />
          <span>Instalar</span>
        </button>
      )}
    </nav>
  );
}
