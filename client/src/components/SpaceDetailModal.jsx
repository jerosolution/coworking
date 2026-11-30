import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../api/client';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export default function SpaceDetailModal({ space, plan, currencySymbol, onClose, onBooked }) {
  const isPlanOnly = Boolean(plan && !space);
  const availableModes = [];
  if (space) {
    if (space.price_hour > 0) availableModes.push({ id: 'hourly', label: `Por hora (${currencySymbol}${space.price_hour}/h)` });
    if (space.price_day > 0) availableModes.push({ id: 'daily', label: `Jornada completa (${currencySymbol}${space.price_day}/día)` });
    if (space.price_month > 0) availableModes.push({ id: 'monthly', label: `Mensual (${currencySymbol}${space.price_month}/mes)` });
  }

  const [bookingType, setBookingType] = useState(
    isPlanOnly ? 'monthly' : (availableModes[0]?.id || 'daily')
  );
  const [date, setDate] = useState(todayIso());
  const [slots, setSlots] = useState([]);
  const [selectedStart, setSelectedStart] = useState('09:00');
  const [durationHours, setDurationHours] = useState(2);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [form, setForm] = useState({
    customer_name: '',
    customer_email: '',
    customer_phone: '',
    company_name: '',
    guests: space ? Math.min(space.capacity, 1) : 1,
    notes: ''
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdBooking, setCreatedBooking] = useState(null);

  useEffect(() => {
    if (!space || bookingType === 'monthly') return;
    let active = true;
    setLoadingSlots(true);
    api
      .getAvailability(space.id, date)
      .then((res) => {
        if (!active) return;
        setSlots(res.slots || []);
        const firstFree = (res.slots || []).find((s) => s.available);
        if (firstFree) setSelectedStart(firstFree.start);
      })
      .catch(() => {
        if (active) setSlots([]);
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });
    return () => {
      active = false;
    };
  }, [space, date, bookingType]);

  function computeEndTime(start, hours) {
    const h = Number(start.split(':')[0]) + Number(hours);
    return `${String(Math.min(20, h)).padStart(2, '0')}:00`;
  }

  function estimatedTotal() {
    if (isPlanOnly) return plan.price;
    if (!space) return 0;
    if (bookingType === 'hourly') return (space.price_hour || 0) * durationHours;
    if (bookingType === 'daily') return space.price_day || 0;
    return space.price_month || 0;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const payload = {
        space_id: space?.id || null,
        plan_id: plan?.id || null,
        ...form,
        guests: Number(form.guests) || 1,
        booking_type: bookingType,
        booking_date: date,
        start_time: bookingType === 'hourly' ? selectedStart : '08:00',
        end_time: bookingType === 'hourly' ? computeEndTime(selectedStart, durationHours) : '20:00'
      };
      const res = await api.createBooking(payload);
      setCreatedBooking(res.booking);
      if (onBooked) onBooked();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const title = space ? space.name : `Solicitud · ${plan?.name}`;
  const cover = space?.images?.[0] || '/images/hero-lounge.jpg';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', marginBottom: '20px' }}>
          <div>
            <div className="eyebrow">{space ? `${space.floor_zone} · ${space.area_sqm} m² · Máx. ${space.capacity} pers.` : plan?.subtitle}</div>
            <h2 className="font-serif" style={{ margin: '6px 0 0', fontSize: '1.9rem', fontWeight: 400 }}>{title}</h2>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        {createdBooking ? (
          <div className="panel-card" style={{ backgroundColor: 'var(--bg)' }}>
            <div className="badge badge-ok" style={{ marginBottom: '12px' }}>Reserva registrada</div>
            <h3 className="font-serif" style={{ fontSize: '1.5rem', margin: '0 0 8px' }}>
              Código de referencia: <span className="font-mono">{createdBooking.reference_code}</span>
            </h3>
            <p style={{ color: 'var(--ink-muted)', margin: '0 0 18px' }}>
              Recibimos tu solicitud para el <strong>{createdBooking.booking_date}</strong> ({createdBooking.start_time} a {createdBooking.end_time}). Nuestro equipo confirmará el acceso a <strong>{createdBooking.customer_email}</strong>.
            </p>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: '16px' }}>
              <span className="font-mono">Importe estimado: {currencySymbol}{createdBooking.total_price}</span>
              <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
                Volver al sitio
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: space ? '1fr 1.15fr' : '1fr', gap: '28px' }}>
            {space && (
              <div>
                <img
                  src={cover}
                  alt={space.name}
                  style={{ width: '100%', aspectRatio: '16/10', objectFit: 'cover', border: '1px solid var(--border)', marginBottom: '16px' }}
                />
                <p style={{ color: 'var(--ink-muted)', fontSize: '0.92rem', margin: '0 0 16px' }}>{space.description}</p>
                <div className="eyebrow" style={{ marginBottom: '8px' }}>Incluye</div>
                <div className="space-amenities-inline">
                  {(space.amenities || []).map((a, i) => (
                    <span key={i} className="chip">{a}</span>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit}>
              {error && <div className="alert alert-err">{error}</div>}

              {availableModes.length > 1 && (
                <div className="field">
                  <label>Modalidad de alquiler</label>
                  <select className="select" value={bookingType} onChange={(e) => setBookingType(e.target.value)}>
                    {availableModes.map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="field-grid">
                <div className="field">
                  <label>{bookingType === 'monthly' ? 'Fecha de inicio deseada' : 'Fecha de reserva'}</label>
                  <input
                    type="date"
                    className="input"
                    min={todayIso()}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>Cantidad de personas</label>
                  <input
                    type="number"
                    className="input"
                    min={1}
                    max={space ? space.capacity : 20}
                    value={form.guests}
                    onChange={(e) => setForm({ ...form, guests: e.target.value })}
                  />
                </div>
              </div>

              {space && bookingType === 'hourly' && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="eyebrow">Horario de inicio</label>
                    <select
                      className="select"
                      style={{ width: 'auto', padding: '4px 10px' }}
                      value={durationHours}
                      onChange={(e) => setDurationHours(Number(e.target.value))}
                    >
                      {[1, 2, 3, 4, 6, 8].map((h) => (
                        <option key={h} value={h}>{h} {h === 1 ? 'hora' : 'horas'}</option>
                      ))}
                    </select>
                  </div>

                  {loadingSlots ? (
                    <p style={{ fontSize: '0.85rem', color: 'var(--ink-muted)' }}>Consultando disponibilidad...</p>
                  ) : (
                    <div className="slots-grid">
                      {slots.map((slot) => (
                        <button
                          key={slot.start}
                          type="button"
                          disabled={!slot.available}
                          className={`slot-btn ${selectedStart === slot.start ? 'selected' : ''}`}
                          onClick={() => setSelectedStart(slot.start)}
                          title={slot.reason || 'Disponible'}
                        >
                          {slot.start}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="field-grid">
                <div className="field">
                  <label>Nombre completo *</label>
                  <input
                    type="text"
                    className="input"
                    required
                    value={form.customer_name}
                    onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Email *</label>
                  <input
                    type="email"
                    className="input"
                    required
                    value={form.customer_email}
                    onChange={(e) => setForm({ ...form, customer_email: e.target.value })}
                  />
                </div>
              </div>

              <div className="field-grid">
                <div className="field">
                  <label>Teléfono / WhatsApp</label>
                  <input
                    type="text"
                    className="input"
                    value={form.customer_phone}
                    onChange={(e) => setForm({ ...form, customer_phone: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Empresa o estudio (opcional)</label>
                  <input
                    type="text"
                    className="input"
                    value={form.company_name}
                    onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                  />
                </div>
              </div>

              <div className="field">
                <label>Comentarios o requerimientos</label>
                <textarea
                  rows={2}
                  className="textarea"
                  placeholder="Ej. necesitamos adaptador HDMI, café para 6 personas, etc."
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: '16px', marginTop: '8px' }}>
                <div>
                  <span className="eyebrow" style={{ display: 'block' }}>Total estimado</span>
                  <strong className="font-mono" style={{ fontSize: '1.3rem' }}>
                    {currencySymbol}{estimatedTotal()}
                  </strong>
                </div>
                <button type="submit" className="btn btn-accent" disabled={submitting}>
                  {submitting ? 'Enviando...' : 'Confirmar solicitud'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
