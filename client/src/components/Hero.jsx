import React from 'react';

export default function Hero({ hero, brand }) {
  return (
    <section id="top" className="hero">
      <div className="container hero-grid">
        <div>
          <h1 className="hero-title">{hero.title}</h1>
          {hero.subtitle && <p className="hero-subtitle">{hero.subtitle}</p>}

          <div className="hero-cta-row">
            <a href="#espacios" className="btn btn-primary">
              {hero.primaryCta || 'Ver espacios'}
            </a>
            <a href="#visita" className="btn btn-outline">
              {hero.secondaryCta || 'Contacto'}
            </a>
          </div>

          <div className="hero-meta-strip">
            <div className="hero-meta-item">
              <small>Dirección</small>
              <span>{brand.address}</span>
            </div>
            <div className="hero-meta-item">
              <small>Horarios</small>
              <span>{brand.hoursWeekday}</span>
            </div>
            <div className="hero-meta-item">
              <small>Teléfono</small>
              <span>{brand.phone}</span>
            </div>
          </div>
        </div>

        <figure className="hero-frame" style={{ margin: 0 }}>
          <img src={hero.imageUrl || '/images/hero-lounge.jpg'} alt={brand.name} />
        </figure>
      </div>
    </section>
  );
}
