import React, { useCallback, useEffect, useState } from 'react';
import { UserCheck, X } from 'lucide-react';
import { api, formatDurationLabel, getSavedUser, subscribeRealtime } from '../api/client';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function fromMinutes(total) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export default function SpaceDetailModal({ space, plan, initialSelection, currencySymbol, onClose, onBooked, onOpenUser }) {
  const savedUser = getSavedUser();
  const isPlanOnly = Boolean(plan && !space);
  const availableModes = [];
  if (space) {
    if (space.price_hour > 0) availableModes.push({ id: 'hourly', label: `Por tiempo / horas (${currencySymbol}${space.price_hour}/h)` });
    if (space.price_day > 0) availableModes.push({ id: 'daily', label: `Por días (${currencySymbol}${space.price_day}/día)` });
    if (space.price_month > 0) availableModes.push({ id: 'monthly', label: `Por meses (${currencySymbol}${space.price_month}/mes)` });
  }

  const [bookingType, setBookingType] = useState(
    initialSelection?.bookingType || (isPlanOnly ? 'monthly' : (availableModes[0]?.id || 'daily'))
  );
  const [date, setDate] = useState(initialSelection?.date || todayIso());
  const [dayData, setDayData] = useState(null);
  const [selectedStart, setSelectedStart] = useState(initialSelection?.startTime || '09:00');
  const [durationMinutes, setDurationMinutes] = useState(initialSelection?.durationMinutes || 120);
  const [durationUnits, setDurationUnits] = useState(1);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [form, setForm] = useState({
    customer_name: savedUser?.name || '',
    customer_email: savedUser?.email || '',
    customer_phone: savedUser?.phone || '',
    company_name: savedUser?.company_name || '',
    guests: space ? Math.min(space.capacity, 1) : 1,
    notes: ''
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdBooking, setCreatedBooking] = useState(null);

  const loadAvailability = useCallback(() => {
    if (!space) return;
    setLoadingSlots(true);
    api
      .getAvailability(space.id, date)
      .then((res) => {
        setDayData(res);
        const allowed = res.rules?.allowedDurationsMinutes || [60];
        setDurationMinutes((prev) => (allowed.includes(prev) ? prev : allowed[0] || 60));
        setSelectedStart((prev) => {
          const ok = (res.slots || []).find((s) => s.start === prev && s.available);
          if (ok) return prev;
          const firstFree = (res.slots || []).find((s) => s.available);
          return firstFree ? firstFree.start : prev;
        });
      })
      .catch(() => {
        setDayData(null);
      })
      .finally(() => {
        setLoadingSlots(false);
      });
  }, [space, date]);

  useEffect(() => {
    loadAvailability();
  }, [loadAvailability]);

  useEffect(() => {
    const unsub = subscribeRealtime((evt) => {
      if (evt.type === 'calendar_updated' || evt.type === 'settings_updated') {
        loadAvailability();
      }
    });
    return unsub;
  }, [loadAvailability]);

  const rules = dayData?.rules || {
    openTime: '08:00',
    closeTime: '20:00',
    slotIntervalMinutes: 30,
    minDurationMinutes: 60,
    maxDurationMinutes: 480,
    allowedDurationsMinutes: [60, 120, 180, 240],
    minDays: 1,
    maxDays: 20,
    minMonths: 1,
    maxMonths: 12
  };

  const slots = dayData?.slots || [];
  const activeSlot = slots.find((s) => s.start === selectedStart);
  const maxFromSelected = activeSlot?.maxDurationMinutes || rules.maxDurationMinutes;

  function computeEndTime(start, mins) {
    return fromMinutes(toMinutes(start) + Number(mins));
  }

  function estimatedTotal() {
    if (isPlanOnly) return Number(((plan.price || 0) * durationUnits).toFixed(2));
    if (!space) return 0;
    if (bookingType === 'hourly') return Number(((space.price_hour || 0) * (durationMinutes / 60)).toFixed(2));
    if (bookingType === 'daily') return Number(((space.price_day || 0) * durationUnits).toFixed(2));
    return Number(((space.price_month || 0) * durationUnits).toFixed(2));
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
        start_time: bookingType === 'hourly' ? selectedStart : rules.openTime,
        end_time: bookingType === 'hourly' ? computeEndTime(selectedStart, durationMinutes) : rules.closeTime,
        duration_minutes: bookingType === 'hourly' ? Number(durationMinutes) : 60,
        duration_units: bookingType === 'hourly' ? 1 : Number(durationUnits) || 1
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
  const startMin = toMinutes(selectedStart);
  const endMin = startMin + Number(durationMinutes);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', marginBottom: '18px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '4px' }}>
              <span className="eyebrow">
                {space ? `${space.floor_zone} · ${space.area_sqm} m² · Máx. ${space.capacity} pers.` : plan?.subtitle}
              </span>
              <span className="live-badge" style={{ padding: '2px 8px' }}>
                <span className="live-pulse" /> Tiempo real
              </span>
            </div>
            <h2 className="font-serif" style={{ margin: 0, fontSize: '1.8rem', fontWeight: 400 }}>{title}</h2>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        {createdBooking ? (
          <div className="panel-card" style={{ backgroundColor: 'var(--bg)' }}>
            <div className="badge badge-ok" style={{ marginBottom: '12px' }}>Reserva confirmada en el calendario</div>
            <h3 className="font-serif" style={{ fontSize: '1.5rem', margin: '0 0 8px' }}>
              Código de referencia: <span className="font-mono">{createdBooking.reference_code}</span>
            </h3>
            <p style={{ color: 'var(--ink-muted)', margin: '0 0 18px' }}>
              Registramos tu reserva para el <strong>{createdBooking.booking_date}</strong>
              {createdBooking.end_date && createdBooking.end_date !== createdBooking.booking_date ? ` al ${createdBooking.end_date}` : ''} ({createdBooking.start_time} a {createdBooking.end_time}). Guardada también en tu historial asociado a <strong>{createdBooking.customer_email}</strong>.
            </p>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', borderTop: '1px solid var(--border)', paddingTop: '16px' }}>
              <span className="font-mono">Importe total: {currencySymbol}{createdBooking.total_price}</span>
              <div style={{ display: 'flex', gap: '8px' }}>
                {onOpenUser && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      onClose();
                      onOpenUser();
                    }}
                  >
                    Ver en Mi Cuenta
                  </button>
                )}
                <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="modal-grid">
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
              {savedUser ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', backgroundColor: 'var(--ok-soft)', border: '1px solid #b7d7c4', marginBottom: '14px', fontSize: '0.82rem', color: 'var(--ok)' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <UserCheck size={15} /> Datos precargados de <strong>{savedUser.name}</strong>
                  </span>
                  {onOpenUser && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenUser();
                      }}
                      style={{ background: 'none', border: 'none', textDecoration: 'underline', cursor: 'pointer', color: 'inherit', fontSize: '0.8rem' }}
                    >
                      Mi historial →
                    </button>
                  )}
                </div>
              ) : (
                onOpenUser && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 12px', backgroundColor: 'var(--bg-soft)', border: '1px solid var(--border)', marginBottom: '14px', fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                    <span>¿Querés reservar en 1 clic y guardar tu historial?</span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenUser();
                      }}
                      style={{ background: 'none', border: 'none', textDecoration: 'underline', cursor: 'pointer', color: 'var(--accent)', fontWeight: 600 }}
                    >
                      Ingresar a Mi Cuenta
                    </button>
                  </div>
                )
              )}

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
                  <label>{bookingType === 'hourly' ? 'Fecha de reserva' : 'Fecha de inicio'}</label>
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
                  <label className="eyebrow" style={{ display: 'block', marginBottom: '6px' }}>
                    Cantidad de tiempo ({formatDurationLabel(durationMinutes)})
                  </label>
                  <div className="duration-pills">
                    {(rules.allowedDurationsMinutes || []).map((mins) => {
                      const disabled = activeSlot && mins > maxFromSelected;
                      return (
                        <button
                          key={mins}
                          type="button"
                          disabled={disabled}
                          className={`duration-pill ${Number(durationMinutes) === mins ? 'active' : ''}`}
                          onClick={() => setDurationMinutes(mins)}
                        >
                          {formatDurationLabel(mins)}
                        </button>
                      );
                    })}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="eyebrow">
                      Horario en tiempo real ({selectedStart} – {computeEndTime(selectedStart, durationMinutes)})
                    </label>
                    <span className="font-mono" style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                      Intervalos de {rules.slotIntervalMinutes}m
                    </span>
                  </div>

                  {loadingSlots ? (
                    <p style={{ fontSize: '0.85rem', color: 'var(--ink-muted)' }}>Sincronizando calendario...</p>
                  ) : !dayData?.isDayOpen ? (
                    <div className="alert alert-err">Cerrado en esta fecha. Elegí otro día.</div>
                  ) : (
                    <div className="slots-grid">
                      {slots.map((slot) => {
                        const sMin = toMinutes(slot.start);
                        const isStart = selectedStart === slot.start;
                        const inRange = activeSlot?.available && sMin >= startMin && sMin < endMin;
                        return (
                          <button
                            key={slot.start}
                            type="button"
                            disabled={!slot.available}
                            className={`slot-btn ${isStart ? 'selected' : inRange ? 'in-range' : ''}`}
                            onClick={() => setSelectedStart(slot.start)}
                            title={slot.reason || `Disponible (máx. ${formatDurationLabel(slot.maxDurationMinutes)})`}
                          >
                            {slot.start}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {bookingType === 'daily' && (
                <div className="field">
                  <label>
                    Cantidad de días ({rules.minDays} a {rules.maxDays} días habilitados por administración)
                  </label>
                  <input
                    type="number"
                    className="input"
                    min={rules.minDays}
                    max={rules.maxDays}
                    value={durationUnits}
                    onChange={(e) => setDurationUnits(Math.max(rules.minDays, Math.min(rules.maxDays, Number(e.target.value) || 1)))}
                  />
                </div>
              )}

              {bookingType === 'monthly' && (
                <div className="field">
                  <label>
                    Cantidad de meses ({rules.minMonths} a {rules.maxMonths} meses habilitados por administración)
                  </label>
                  <input
                    type="number"
                    className="input"
                    min={rules.minMonths}
                    max={rules.maxMonths}
                    value={durationUnits}
                    onChange={(e) => setDurationUnits(Math.max(rules.minMonths, Math.min(rules.maxMonths, Number(e.target.value) || 1)))}
                  />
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
                  <span className="eyebrow" style={{ display: 'block' }}>Total calculado</span>
                  <strong className="font-mono" style={{ fontSize: '1.3rem' }}>
                    {currencySymbol}{estimatedTotal()}
                  </strong>
                </div>
                <button type="submit" className="btn btn-accent" disabled={submitting}>
                  {submitting ? 'Confirmando...' : 'Confirmar reserva'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
