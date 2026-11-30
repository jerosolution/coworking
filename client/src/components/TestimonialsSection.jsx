import React from 'react';

export default function TestimonialsSection({ testimonials }) {
  return (
    <section className="section">
      <div className="container">
        <div className="section-header">
          <div>
            <div className="eyebrow">Quienes trabajan aquí</div>
            <h2 className="section-title">Estudios, consultoras y equipos remotos.</h2>
          </div>
          <p className="section-lead">
            Una comunidad tranquila de profesionales que valoran el silencio, el trato directo y los espacios bien cuidados.
          </p>
        </div>

        <div className="testimonials-grid">
          {testimonials.map((t) => (
            <blockquote key={t.id} className="quote-card" style={{ margin: 0 }}>
              <p className="quote-text">“{t.quote}”</p>
              <footer className="quote-author">
                <strong>{t.author_name}</strong>
                <span>
                  {t.author_role}
                  {t.company ? ` · ${t.company}` : ''}
                </span>
              </footer>
            </blockquote>
          ))}
        </div>
      </div>
    </section>
  );
}
