import React from 'react';

export default function Footer({ brand, footer, onOpenAdmin }) {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <div className="brand-name" style={{ marginBottom: '8px' }}>{brand.name}</div>
            <p style={{ fontSize: '0.88rem', color: 'var(--ink-muted)', maxWidth: '34ch', margin: 0 }}>
              {footer.note}
            </p>
          </div>

          <div>
            <div className="eyebrow" style={{ marginBottom: '10px' }}>Dirección</div>
            <p style={{ margin: 0, fontSize: '0.9rem' }}>{brand.address}</p>
            <p style={{ margin: '4px 0', fontSize: '0.9rem', color: 'var(--ink-muted)' }}>{brand.city}</p>
            {brand.mapUrl && (
              <a href={brand.mapUrl} target="_blank" rel="noreferrer" style={{ fontSize: '0.85rem', color: 'var(--accent)' }}>
                Ver en mapa →
              </a>
            )}
          </div>

          <div>
            <div className="eyebrow" style={{ marginBottom: '10px' }}>Horarios</div>
            <p style={{ margin: 0, fontSize: '0.88rem' }}>{brand.hoursWeekday}</p>
            <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: 'var(--ink-muted)' }}>{brand.hoursWeekend}</p>
          </div>

          <div>
            <div className="eyebrow" style={{ marginBottom: '10px' }}>Contacto</div>
            <p style={{ margin: 0, fontSize: '0.88rem' }}>{brand.email}</p>
            <p style={{ margin: '4px 0 10px', fontSize: '0.88rem', color: 'var(--ink-muted)' }}>{brand.phone}</p>
            <button type="button" onClick={onOpenAdmin} className="btn btn-outline btn-sm">
              Acceso administración
            </button>
          </div>
        </div>

        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} {brand.name}. Todos los derechos reservados.</span>
          <div style={{ display: 'flex', gap: '18px' }}>
            {footer.instagramUrl && <a href={footer.instagramUrl} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Instagram</a>}
            {footer.linkedinUrl && <a href={footer.linkedinUrl} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>LinkedIn</a>}
          </div>
        </div>
      </div>
    </footer>
  );
}
