import React from 'react';

export default function EditorialAbout({ about }) {
  return (
    <section id="arquitectura" className="section">
      <div className="container about-grid">
        <div className="about-frame">
          <img src={about.imageUrl || '/images/quiet-desk.jpg'} alt={about.title} loading="lazy" />
        </div>

        <div>
          <h2 className="section-title" style={{ marginTop: 0 }}>{about.title}</h2>

          <div style={{ marginTop: '16px' }}>
            {(about.paragraphs || []).map((p, i) => (
              <p key={i} style={{ color: 'var(--ink-muted)', marginBottom: '14px', fontSize: '0.98rem' }}>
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
