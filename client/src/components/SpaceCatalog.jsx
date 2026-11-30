import React, { useMemo, useState } from 'react';

const CATEGORY_LABELS = {
  all: 'Todos',
  escritorio_flexible: 'Escritorio compartido',
  escritorio_fijo: 'Escritorio fijo',
  oficina_privada: 'Oficina privada',
  sala_reunion: 'Sala de reunión'
};

export default function SpaceCatalog({ spaces, currencySymbol, onSelectSpace }) {
  const [category, setCategory] = useState('all');
  const [minCapacity, setMinCapacity] = useState(1);
  const [onlyAvailable, setOnlyAvailable] = useState(false);

  const filtered = useMemo(() => {
    return spaces.filter((sp) => {
      if (category !== 'all' && sp.category !== category) return false;
      if (Number(sp.capacity) < Number(minCapacity)) return false;
      if (onlyAvailable && (sp.live?.availableUnitsCount ?? 1) <= 0) return false;
      return true;
    });
  }, [spaces, category, minCapacity, onlyAvailable]);

  function primaryPriceLabel(space) {
    if (space.booking_mode === 'hourly' && space.price_hour > 0) {
      return { amount: `${currencySymbol}${space.price_hour}`, unit: '/ hora' };
    }
    if (space.booking_mode === 'daily' && space.price_day > 0) {
      return { amount: `${currencySymbol}${space.price_day}`, unit: '/ día' };
    }
    if (space.price_month > 0) {
      return { amount: `${currencySymbol}${space.price_month}`, unit: '/ mes' };
    }
    if (space.price_day > 0) return { amount: `${currencySymbol}${space.price_day}`, unit: '/ día' };
    return { amount: `${currencySymbol}${space.price_hour}`, unit: '/ hora' };
  }

  return (
    <section id="espacios" className="section">
      <div className="container">
        <h2 className="section-title" style={{ marginBottom: '24px' }}>Espacios</h2>

        <div className="filter-bar">
          <div className="filter-tabs" role="tablist">
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`filter-tab ${category === key ? 'active' : ''}`}
                onClick={() => setCategory(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.84rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={onlyAvailable}
                onChange={(e) => setOnlyAvailable(e.target.checked)}
              />
              Solo disponibles hoy
            </label>

            <select
              aria-label="Capacidad"
              className="select"
              style={{ width: 'auto', minWidth: '130px' }}
              value={minCapacity}
              onChange={(e) => setMinCapacity(Number(e.target.value))}
            >
              <option value={1}>1+ persona</option>
              <option value={2}>2+ personas</option>
              <option value={4}>4+ personas</option>
              <option value={6}>6+ personas</option>
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="panel-card" style={{ textAlign: 'center', padding: '32px' }}>
            No hay espacios para ese filtro.
          </div>
        ) : (
          <div className="spaces-grid">
            {filtered.map((space) => {
              const price = primaryPriceLabel(space);
              const cover = (space.images && space.images[0]) || '/images/hero-lounge.jpg';
              const live = space.live || { availableUnitsCount: 1, totalUnits: 1, units: [] };
              const hasFree = live.availableUnitsCount > 0;

              return (
                <article key={space.id} className="space-card">
                  <div className="space-card-media">
                    <img src={cover} alt={space.name} loading="lazy" />
                    <span
                      style={{
                        position: 'absolute',
                        bottom: '10px',
                        left: '10px',
                        backgroundColor: hasFree ? 'rgba(231, 241, 235, 0.96)' : 'rgba(251, 234, 234, 0.96)',
                        color: hasFree ? 'var(--ok)' : 'var(--danger)',
                        border: `1px solid ${hasFree ? '#b7d7c4' : '#e6b8b8'}`,
                        padding: '3px 9px',
                        fontFamily: "'IBM Plex Mono', monospace",
                        fontSize: '0.72rem',
                        fontWeight: 500
                      }}
                    >
                      {hasFree
                        ? `${live.availableUnitsCount} de ${live.totalUnits} disponibles`
                        : 'Ocupado hoy'}
                    </span>
                  </div>

                  <div className="space-card-body">
                    <div className="space-specs">
                      <span>{space.capacity} {space.capacity === 1 ? 'persona' : 'personas'}</span>
                      <span>·</span>
                      <span>{space.area_sqm} m²</span>
                      <span>·</span>
                      <span>{space.floor_zone}</span>
                    </div>

                    <h3 className="space-title">{space.name}</h3>
                    <p className="space-desc">{space.short_description}</p>

                    {live.units && live.units.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginBottom: '14px' }}>
                        {live.units.slice(0, 6).map((u) => (
                          <span
                            key={u.unitNumber}
                            className="font-mono"
                            style={{
                              fontSize: '0.7rem',
                              padding: '2px 7px',
                              borderRadius: '3px',
                              backgroundColor: u.available ? 'var(--ok-soft)' : 'var(--danger-soft)',
                              color: u.available ? 'var(--ok)' : 'var(--danger)',
                              border: `1px solid ${u.available ? '#b7d7c4' : '#e6b8b8'}`
                            }}
                          >
                            #{String(u.unitNumber).padStart(2, '0')} {u.available ? 'Libre' : 'Ocupado'}
                          </span>
                        ))}
                        {live.units.length > 6 && (
                          <span className="font-mono" style={{ fontSize: '0.7rem', color: 'var(--ink-muted)', alignSelf: 'center' }}>
                            +{live.units.length - 6}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="space-card-footer">
                      <div className="price-stack">
                        <strong>{price.amount} <small style={{ fontWeight: 400, fontSize: '0.78rem', color: 'var(--ink-muted)' }}>{price.unit}</small></strong>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onSelectSpace(space)}
                      >
                        Reservar
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
