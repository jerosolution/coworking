import React from 'react';
import { Download, User } from 'lucide-react';
import { getSavedUser } from '../api/client';

export default function Navbar({ brand, sections, onOpenUser, onOpenAdmin, canInstallPwa, onInstallPwa }) {
  const savedUser = getSavedUser();
  const userLabel = savedUser?.name ? `Mi Cuenta · ${savedUser.name.split(' ')[0]}` : 'Mi Cuenta';

  return (
    <>
      <div className="topbar">
        <div className="container topbar-inner">
          <span>{brand.city} · {brand.address}</span>
          <span>{brand.hoursWeekday}</span>
        </div>
      </div>

      <header className="navbar">
        <div className="container navbar-inner">
          <a href="#top" className="brand-mark">
            <span className="brand-monogram">{brand.monogram || 'CW'}</span>
            <span>
              <span className="brand-name">{brand.name}</span>
              <span className="brand-sub">{brand.tagline}</span>
            </span>
          </a>

          <nav className="nav-links" aria-label="Navegación principal">
            {sections.showSpaces !== false && <a href="#espacios">Espacios</a>}
            {sections.showLiveCalendar !== false && <a href="#calendario">Calendario en vivo</a>}
            {sections.showPlans !== false && <a href="#planes">Tarifas</a>}
            {sections.showAbout !== false && <a href="#arquitectura">El lugar</a>}
            {sections.showFaqs !== false && <a href="#preguntas">Consultas</a>}
          </nav>

          <div className="nav-actions">
            {canInstallPwa && (
              <button type="button" onClick={onInstallPwa} className="btn btn-outline btn-sm">
                <Download size={14} /> Instalar App
              </button>
            )}
            <button type="button" onClick={onOpenUser} className="btn btn-outline btn-sm">
              <User size={14} /> {userLabel}
            </button>
            <button type="button" onClick={onOpenAdmin} className="btn btn-primary btn-sm">
              Panel Admin
            </button>
          </div>
        </div>
      </header>
    </>
  );
}
