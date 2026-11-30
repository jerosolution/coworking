import React from 'react';

export default function Navbar({ brand, sections, onOpenAdmin }) {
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
            <span className="brand-monogram">{brand.monogram || 'A·M'}</span>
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
            {sections.showTourForm !== false && (
              <a href="#visita" className="btn btn-outline btn-sm">
                Agendar visita
              </a>
            )}
            <button type="button" onClick={onOpenAdmin} className="btn btn-primary btn-sm">
              Panel Admin
            </button>
          </div>
        </div>
      </header>
    </>
  );
}
