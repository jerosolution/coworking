import React from 'react';
import { Download, User, UserPlus } from 'lucide-react';
import { getSavedUser } from '../api/client';

export default function Navbar({ brand, sections, onOpenUser, onOpenRegister, onOpenAdmin, canInstallPwa, onInstallPwa }) {
  const savedUser = getSavedUser();
  const userLabel = savedUser?.name ? savedUser.name.split(' ')[0] : 'Ingresar';

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <a href="#top" className="brand-mark">
          <span className="brand-monogram">{brand.monogram || 'CW'}</span>
          <span className="brand-name">{brand.name}</span>
        </a>

        <nav className="nav-links" aria-label="Navegación principal">
          {sections.showSpaces !== false && <a href="#espacios">Espacios</a>}
          {sections.showLiveCalendar !== false && <a href="#calendario">Calendario</a>}
          {sections.showPlans !== false && <a href="#planes">Planes</a>}
          {sections.showAbout !== false && <a href="#arquitectura">Instalaciones</a>}
          {sections.showFaqs !== false && <a href="#preguntas">Preguntas</a>}
        </nav>

        <div className="nav-actions">
          {canInstallPwa && (
            <button type="button" onClick={onInstallPwa} className="btn btn-outline btn-sm">
              <Download size={14} /> Instalar
            </button>
          )}
          {!savedUser && onOpenRegister && (
            <button type="button" onClick={onOpenRegister} className="btn btn-accent btn-sm btn-register-top">
              <UserPlus size={14} /> Hacerme cliente
            </button>
          )}
          <button type="button" onClick={onOpenUser} className="btn btn-outline btn-sm btn-account">
            <User size={14} /> {userLabel}
          </button>
          <button type="button" onClick={onOpenAdmin} className="btn btn-primary btn-sm btn-admin-top">
            Admin
          </button>
        </div>
      </div>
    </header>
  );
}
