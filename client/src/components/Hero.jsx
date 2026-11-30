import React from 'react';

export default function Hero({ hero, brand }) {
  return (
    <section id="top" className="hero">
      <div className="container hero-grid">
        <div>
          {hero.statusNote && (
            <div className="hero-status">
              <span className="status-dot" />
              <span>{hero.statusNote}</span>
            </div>
          )}
          <div className="eyebrow">{hero.eyebrow}</div>
          <h1 className="hero-title">{hero.title}</h1>
          <p className="hero-subtitle">{hero.subtitle}</p>

          <div className="hero-cta-row">
            <a href="#espacios" className="btn btn-primary">
              {hero.primaryCta || 'Ver espacios'}
            </a>
            <a href="#visita" className="btn btn-outline">
              {hero.secondaryCta || 'Agendar visita'}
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
              <small>Contacto directo</small>
              <span>{brand.phone}</span>
            </div>
          </div>
        </div>

        <figure className="hero-frame" style={{ margin: 0 }}>
          <img src={hero.imageUrl || '/images/hero-lounge.jpg'} alt={brand.name} />
          <figcaption className="hero-caption">
            <span>{hero.imageCaption}</span>
            <span className="font-mono">{brand.city}</span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
