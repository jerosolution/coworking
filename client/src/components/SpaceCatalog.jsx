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

  const filtered = useMemo(() => {
    return spaces.filter((sp) => {
      if (category !== 'all' && sp.category !== category) return false;
      if (Number(sp.capacity) < Number(minCapacity)) return false;
      return true;
    });
  }, [spaces, category, minCapacity]);

  function primaryPriceLabel(space) {
    if (space.price_hour > 0) return { amount: `${currencySymbol}${space.price_hour}`, unit: 'por hora' };
    if (space.price_day > 0) return { amount: `${currencySymbol}${space.price_day}`, unit: 'por día' };
    return { amount: `${currencySymbol}${space.price_month}`, unit: 'por mes' };
  }

  return (
    <section id="espacios" className="section">
      <div className="container">
        <div className="section-header">
          <div>
            <div className="eyebrow">Disponibilidad y alquiler</div>
            <h2 className="section-title">Espacios pensados según cómo trabajás hoy.</h2>
          </div>
          <p className="section-lead">
            Desde puestos individuales por jornada hasta oficinas privadas llave en mano y salas por hora. Todos los precios incluyen servicios e impuestos.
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

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <label htmlFor="capFilter" className="eyebrow">Capacidad mínima</label>
            <select
              id="capFilter"
              className="select"
              style={{ width: 'auto', minWidth: '140px' }}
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
          <div className="panel-card" style={{ textAlign: 'center', padding: '40px' }}>
            No hay espacios activos que coincidan con ese filtro. Probá ampliando la capacidad o categoría.
          </div>
        ) : (
          <div className="spaces-grid">
            {filtered.map((space) => {
              const price = primaryPriceLabel(space);
              const cover = (space.images && space.images[0]) || '/images/hero-lounge.jpg';
              return (
                <article key={space.id} className="space-card">
                  <div className="space-card-media">
                    <img src={cover} alt={space.name} loading="lazy" />
                    <span className="space-tag">{CATEGORY_LABELS[space.category] || space.category}</span>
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
                        className="btn btn-outline btn-sm"
                        onClick={() => onSelectSpace(space)}
                      >
                        Consultar / Reservar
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
