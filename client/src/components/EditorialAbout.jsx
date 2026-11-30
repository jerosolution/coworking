import React from 'react';

export default function EditorialAbout({ about }) {
  return (
    <section id="arquitectura" className="section">
      <div className="container about-grid">
        <div className="about-frame">
          <img src={about.imageUrl || '/images/quiet-desk.jpg'} alt={about.title} loading="lazy" />
        </div>

        <div>
          <div className="eyebrow">{about.eyebrow}</div>
          <h2 className="section-title">{about.title}</h2>

          <div style={{ marginTop: '20px' }}>
            {(about.paragraphs || []).map((p, i) => (
              <p key={i} style={{ color: 'var(--ink-muted)', marginBottom: '16px', fontSize: '1rem' }}>
                {p}
              </p>
            ))}
          </div>

          <div className="highlights-table">
            {(about.highlights || []).map((h, i) => (
              <div key={i} className="highlight-row">
                <span>{h.label}</span>
                <strong style={{ fontWeight: 500 }}>{h.value}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
