import React, { useMemo, useState } from 'react';

const CATEGORY_LABELS = {
  all: 'Todos',
  escritorio_flexible: 'Escritorio flexible',
  escritorio_fijo: 'Escritorio dedicado',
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
      return { amount: `${currencySymbol}${space.price_hour}`, unit: 'por hora' };
    }
    if (space.booking_mode === 'daily' && space.price_day > 0) {
      return { amount: `${currencySymbol}${space.price_day}`, unit: 'por día' };
    }
    if (space.price_month > 0) {
      return { amount: `${currencySymbol}${space.price_month}`, unit: 'por mes' };
    }
    if (space.price_day > 0) return { amount: `${currencySymbol}${space.price_day}`, unit: 'por día' };
    return { amount: `${currencySymbol}${space.price_hour}`, unit: 'por hora' };
  }

  return (
    <section id="espacios" className="section">
      <div className="container">
        <div className="section-header">
          <div>
            <div className="eyebrow">Disponibilidad y alquiler en tiempo real</div>
            <h2 className="section-title">Espacios pensados según cómo trabajás hoy.</h2>
          </div>
          <p className="section-lead">
            Consultá en vivo cuántos puestos, escritorios u oficinas están disponibles ahora mismo y elegí la unidad exacta al reservar por hora, día o mes.
          </p>
        </div>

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
              Solo con cupo disponible hoy
            </label>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <label htmlFor="capFilter" className="eyebrow">Capacidad</label>
              <select
                id="capFilter"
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
        </div>

        {filtered.length === 0 ? (
          <div className="panel-card" style={{ textAlign: 'center', padding: '40px' }}>
            No hay espacios que coincidan con ese filtro. Probá quitando algún filtro.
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
                    <span className="space-tag">{CATEGORY_LABELS[space.category] || space.category}</span>
                    <span
                      style={{
                        position: 'absolute',
                        bottom: '10px',
                        left: '10px',
                        backgroundColor: hasFree ? 'rgba(231, 241, 235, 0.96)' : 'rgba(251, 234, 234, 0.96)',
                        color: hasFree ? 'var(--ok)' : 'var(--danger)',
                        border: `1px solid ${hasFree ? '#b7d7c4' : '#e6b8b8'}`,
                        padding: '4px 10px',
                        fontFamily: "'IBM Plex Mono', monospace",
                        fontSize: '0.72rem',
                        fontWeight: 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <span
                        style={{
                          width: '7px',
                          height: '7px',
                          borderRadius: '50%',
                          backgroundColor: hasFree ? 'var(--ok)' : 'var(--danger)'
                        }}
                      />
                      {hasFree
                        ? `${live.availableUnitsCount} de ${live.totalUnits} disponibles hoy`
                        : 'Completo hoy'}
                    </span>
                  </div>

                  <div className="space-card-body">
                    <div className="space-specs">
                      <span>{space.capacity} {space.capacity === 1 ? 'puesto' : 'personas'}</span>
                      <span>·</span>
                      <span>{space.area_sqm} m²</span>
                      <span>·</span>
                      <span>{space.floor_zone}</span>
                    </div>

                    <h3 className="space-title">{space.name}</h3>
                    <p className="space-desc">{space.short_description}</p>

                    {/* Vista previa en vivo de los puestos/unidades */}
                    {live.units && live.units.length > 0 && (
                      <div style={{ marginBottom: '14px', padding: '10px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                        <div className="eyebrow" style={{ fontSize: '0.66rem', marginBottom: '6px' }}>
                          Estado de unidades en tiempo real
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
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
                              title={u.statusText}
                            >
                              #{String(u.unitNumber).padStart(2, '0')} {u.available ? 'Libre' : 'Ocupado'}
                            </span>
                          ))}
                          {live.units.length > 6 && (
                            <span className="font-mono" style={{ fontSize: '0.7rem', color: 'var(--ink-muted)', alignSelf: 'center' }}>
                              +{live.units.length - 6} más
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="space-amenities-inline">
                      {(space.amenities || []).slice(0, 3).map((item, idx) => (
                        <span key={idx} className="chip">{item}</span>
                      ))}
                    </div>

                    <div className="space-card-footer">
                      <div className="price-stack">
                        <strong>{price.amount}</strong>
                        <span>{price.unit}</span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onSelectSpace(space)}
                      >
                        Ver disponibles y reservar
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
