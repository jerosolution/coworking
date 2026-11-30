import React from 'react';

export default function AmenitiesSection({ amenities }) {
  return (
    <section className="section">
      <div className="container">
        <h2 className="section-title" style={{ marginBottom: '24px' }}>Servicios incluidos</h2>

        <div className="amenities-grid">
          {amenities.map((item) => (
            <div key={item.id} className="amenity-cell">
              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
