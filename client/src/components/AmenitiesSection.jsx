import React from 'react';

export default function AmenitiesSection({ amenities }) {
  return (
    <section className="section">
      <div className="container">
        <div className="section-header">
          <div>
            <div className="eyebrow">Equipamiento y servicios</div>
            <h2 className="section-title">Todo resuelto para que solo traigas tu computadora.</h2>
          </div>
          <p className="section-lead">
            Cada detalle operativo está contemplado en la tarifa, desde la estabilidad de la red hasta la calidad acústica de las cabinas.
          </p>
        </div>

        <div className="amenities-grid">
          {amenities.map((item, index) => (
            <div key={item.id} className="amenity-cell">
              <span className="amenity-num">
                {String(index + 1).padStart(2, '0')} · {item.category}
              </span>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
