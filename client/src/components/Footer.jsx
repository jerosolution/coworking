import React from 'react';

export default function Footer({ brand, footer, onOpenAdmin }) {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <div className="brand-name" style={{ marginBottom: '6px' }}>{brand.name}</div>
            {footer.note && (
              <p style={{ fontSize: '0.88rem', color: 'var(--ink-muted)', maxWidth: '34ch', margin: 0 }}>
                {footer.note}
              </p>
            )}
          </div>

          <div>
            <div className="eyebrow" style={{ marginBottom: '8px' }}>Dirección</div>
            <p style={{ margin: 0, fontSize: '0.9rem' }}>{brand.address}</p>
            <p style={{ margin: '4px 0', fontSize: '0.9rem', color: 'var(--ink-muted)' }}>{brand.city}</p>
          </div>

          <div>
            <div className="eyebrow" style={{ marginBottom: '8px' }}>Horarios</div>
            <p style={{ margin: 0, fontSize: '0.88rem' }}>{brand.hoursWeekday}</p>
            <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: 'var(--ink-muted)' }}>{brand.hoursWeekend}</p>
          </div>

          <div>
            <div className="eyebrow" style={{ marginBottom: '8px' }}>Contacto</div>
            <p style={{ margin: 0, fontSize: '0.88rem' }}>{brand.email}</p>
            <p style={{ margin: '4px 0 10px', fontSize: '0.88rem', color: 'var(--ink-muted)' }}>{brand.phone}</p>
            <button type="button" onClick={onOpenAdmin} className="btn btn-outline btn-sm">
              Administración
            </button>
          </div>
        </div>

        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} {brand.name}</span>
        </div>
      </div>
    </footer>
  );
}
