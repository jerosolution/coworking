import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, UserCheck, X } from 'lucide-react';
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

export default function SpaceDetailModal({
  space: initialSpace,
  plan,
  spaces = [],
  initialSelection,
  currencySymbol,
  onClose,
  onBooked,
  onOpenUser
}) {
  const savedUser = getSavedUser();

  // Si abrió desde un Plan, permitir elegir cuál de los espacios reales desea reservar
  const [chosenSpaceId, setChosenSpaceId] = useState(() => initialSpace?.id || spaces[0]?.id || null);
  const space = useMemo(() => {
    if (initialSpace) return initialSpace;
    return spaces.find((s) => s.id === Number(chosenSpaceId)) || spaces[0] || null;
  }, [initialSpace, spaces, chosenSpaceId]);

  const availableModes = useMemo(() => {
    const list = [];
    if (space) {
      if (space.price_hour > 0) list.push({ id: 'hourly', label: `Por tiempo / horas (${currencySymbol}${space.price_hour}/h)` });
      if (space.price_day > 0) list.push({ id: 'daily', label: `Por días (${currencySymbol}${space.price_day}/día)` });
      if (space.price_month > 0) list.push({ id: 'monthly', label: `Por meses (${currencySymbol}${space.price_month}/mes)` });
    }
    if (list.length === 0) {
      list.push({ id: 'monthly', label: 'Mensual' });
    }
    return list;
  }, [space, currencySymbol]);

  const [bookingType, setBookingType] = useState(() => {
    if (initialSelection?.bookingType) return initialSelection.bookingType;
    if (plan && !initialSpace) {
      return plan.billing_period?.includes('día') ? 'daily' : 'monthly';
    }
    if (space?.booking_mode === 'hourly' && space?.price_hour > 0) return 'hourly';
    if (space?.booking_mode === 'daily' && space?.price_day > 0) return 'daily';
    if (space?.booking_mode === 'monthly' && space?.price_month > 0) return 'monthly';
    return availableModes[0]?.id || 'daily';
  });

  const [date, setDate] = useState(initialSelection?.date || todayIso());
  const [dayData, setDayData] = useState(null);
  const [calendarDays, setCalendarDays] = useState([]);
  const [selectedStart, setSelectedStart] = useState(initialSelection?.startTime || '09:00');
  const [durationMinutes, setDurationMinutes] = useState(initialSelection?.durationMinutes || 120);
  const [durationUnits, setDurationUnits] = useState(1);
  const [selectedUnitNumber, setSelectedUnitNumber] = useState(1);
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
    const monthStr = date.slice(0, 7);

    Promise.all([
      api.getAvailability(space.id, date, {
        booking_type: bookingType,
        duration_units: durationUnits,
        start_time: selectedStart,
        duration_minutes: durationMinutes
      }),
      api.getSpaceCalendar(space.id, monthStr)
    ])
      .then(([res, cal]) => {
        setDayData(res);
        setCalendarDays((cal.days || []).filter((d) => d.dayStatus !== 'past').slice(0, 14));

        const allowed = res.rules?.allowedDurationsMinutes || [60];
        setDurationMinutes((prev) => (allowed.includes(Number(prev)) ? Number(prev) : allowed[0] || 60));

        // Seleccionar automáticamente la primera unidad libre si la actual está ocupada
        const unitsList = res.units || [];
        setSelectedUnitNumber((prevUnit) => {
          const currentOk = unitsList.find((u) => u.unitNumber === prevUnit && u.available);
          if (currentOk) return prevUnit;
          const firstFreeUnit = unitsList.find((u) => u.available);
          return firstFreeUnit ? firstFreeUnit.unitNumber : prevUnit;
        });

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
  }, [space, date, bookingType, durationUnits, selectedStart, durationMinutes]);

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
  const units = dayData?.units || [];
  const activeSlot = slots.find((s) => s.start === selectedStart);
  const maxFromSelected = activeSlot?.maxDurationMinutes || rules.maxDurationMinutes;
  const selectedUnitObj = units.find((u) => u.unitNumber === selectedUnitNumber);
  const hasAvailableUnit = units.some((u) => u.available);

  function computeEndTime(start, mins) {
    return fromMinutes(toMinutes(start) + Number(mins));
  }

  function estimatedTotal() {
    if (plan && !initialSpace) return Number(((plan.price || 0) * durationUnits).toFixed(2));
    if (!space) return 0;
    if (bookingType === 'hourly') return Number(((space.price_hour || 0) * (durationMinutes / 60)).toFixed(2));
    if (bookingType === 'daily') return Number(((space.price_day || 0) * durationUnits).toFixed(2));
    return Number(((space.price_month || 0) * durationUnits).toFixed(2));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!hasAvailableUnit) {
      setError('No quedan puestos o unidades disponibles en la fecha seleccionada. Por favor elegí otra fecha u horario.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        space_id: space?.id || null,
        plan_id: plan?.id || null,
        unit_number: selectedUnitNumber,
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

  const title = plan ? `${plan.name} · ${space?.name || ''}` : space?.name;
  const cover = space?.images?.[0] || '/images/hero-lounge.jpg';
  const startMin = toMinutes(selectedStart);
  const endMin = startMin + Number(durationMinutes);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        {/* Encabezado fijo dentro del modal para que nunca se corte */}
        <div
          style={{
            position: 'sticky',
            top: '-28px',
            zIndex: 5,
            backgroundColor: 'var(--surface)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '16px',
            paddingBottom: '14px',
            marginBottom: '18px',
            borderBottom: '1px solid var(--border)'
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '4px' }}>
              <span className="eyebrow">
                {space ? `${space.floor_zone} · ${space.area_sqm} m² · Máx. ${space.capacity} pers.` : plan?.subtitle}
              </span>
              <span className="live-badge" style={{ padding: '2px 8px' }}>
                <span className="live-pulse" /> Disponibilidad en tiempo real
              </span>
            </div>
            <h2 className="font-serif" style={{ margin: 0, fontSize: '1.75rem', fontWeight: 400 }}>{title}</h2>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        {createdBooking ? (
          <div className="panel-card" style={{ backgroundColor: 'var(--bg)' }}>
            <div className="badge badge-ok" style={{ marginBottom: '12px' }}>Reserva confirmada en tiempo real</div>
            <h3 className="font-serif" style={{ fontSize: '1.5rem', margin: '0 0 8px' }}>
              Código de referencia: <span className="font-mono">{createdBooking.reference_code}</span>
            </h3>
            <p style={{ color: 'var(--ink-muted)', margin: '0 0 12px' }}>
              Reservaste <strong>{space?.name}</strong> — <strong>{space?.unit_prefix || 'Unidad'} #{String(createdBooking.unit_number || 1).padStart(2, '0')}</strong> para el <strong>{createdBooking.booking_date}</strong>
              {createdBooking.end_date && createdBooking.end_date !== createdBooking.booking_date ? ` al ${createdBooking.end_date}` : ''} ({createdBooking.start_time} a {createdBooking.end_time}).
            </p>
            <p style={{ color: 'var(--ink-muted)', fontSize: '0.88rem', margin: '0 0 18px' }}>
              Esta reserva ya quedó registrada en el calendario y vinculada a tu historial con el correo <strong>{createdBooking.customer_email}</strong>.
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
            {/* Columna izquierda: Foto + Puestos/Unidades disponibles en tiempo real + Próximos días libres */}
            <div>
              {plan && !initialSpace && spaces.length > 0 && (
                <div className="field" style={{ marginBottom: '14px' }}>
                  <label className="eyebrow">Espacio asignado al plan</label>
                  <select
                    className="select"
                    value={chosenSpaceId || ''}
                    onChange={(e) => setChosenSpaceId(Number(e.target.value))}
                  >
                    {spaces.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.live?.availableUnitsCount ?? 1} de {s.live?.totalUnits ?? 1} libres hoy)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {space && (
                <>
                  <img
                    src={cover}
                    alt={space.name}
                    style={{ width: '100%', aspectRatio: '16/10', objectFit: 'cover', border: '1px solid var(--border)', marginBottom: '14px' }}
                  />

                  {/* MAPA EN TIEMPO REAL DE PUESTOS / UNIDADES DISPONIBLES */}
                  <div
                    style={{
                      padding: '14px',
                      backgroundColor: 'var(--bg)',
                      border: '1px solid var(--border)',
                      marginBottom: '14px'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <span className="eyebrow" style={{ color: 'var(--ink)' }}>
                        1. Elegí una unidad disponible
                      </span>
                      <span
                        className={`badge ${dayData?.availableUnitsCount > 0 ? 'badge-ok' : 'badge-danger'}`}
                      >
                        {dayData ? `${dayData.availableUnitsCount} de ${dayData.totalUnits} libres` : 'Verificando...'}
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                      {units.map((u) => {
                        const isSelected = u.unitNumber === selectedUnitNumber && u.available;
                        return (
                          <button
                            key={u.unitNumber}
                            type="button"
                            disabled={!u.available}
                            onClick={() => setSelectedUnitNumber(u.unitNumber)}
                            style={{
                              textAlign: 'left',
                              padding: '9px 10px',
                              borderRadius: '4px',
                              cursor: u.available ? 'pointer' : 'not-allowed',
                              border: isSelected
                                ? '2px solid var(--ink)'
                                : `1px solid ${u.available ? '#b7d7c4' : '#e6b8b8'}`,
                              backgroundColor: isSelected
                                ? 'var(--ink)'
                                : u.available
                                ? 'var(--surface)'
                                : 'var(--danger-soft)',
                              color: isSelected ? '#ffffff' : u.available ? 'var(--ink)' : 'var(--danger)',
                              opacity: u.available ? 1 : 0.78
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: "'IBM Plex Mono', monospace", fontSize: '0.78rem', fontWeight: 600 }}>
                              <span>{u.label}</span>
                              <span>{u.available ? (isSelected ? '✓ Elegido' : '● Libre') : '✕ Ocupado'}</span>
                            </div>
                            <div style={{ fontSize: '0.7rem', marginTop: '2px', opacity: 0.85 }}>
                              {u.statusText}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Tira rápida de días disponibles en tiempo real */}
                  {calendarDays.length > 0 && (
                    <div
                      style={{
                        padding: '12px 14px',
                        backgroundColor: 'var(--bg)',
                        border: '1px solid var(--border)',
                        marginBottom: '14px'
                      }}
                    >
                      <div className="eyebrow" style={{ marginBottom: '8px' }}>
                        Disponibilidad próximos días (clic para cambiar fecha)
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '5px' }}>
                        {calendarDays.slice(0, 14).map((d) => {
                          const isCurrent = d.date === date;
                          const isClosedOrFull = d.dayStatus === 'closed' || d.dayStatus === 'full';
                          return (
                            <button
                              key={d.date}
                              type="button"
                              disabled={isClosedOrFull}
                              onClick={() => setDate(d.date)}
                              style={{
                                padding: '6px 2px',
                                textAlign: 'center',
                                borderRadius: '3px',
                                border: isCurrent ? '1px solid var(--ink)' : '1px solid var(--border)',
                                backgroundColor: isCurrent
                                  ? 'var(--ink)'
                                  : isClosedOrFull
                                  ? 'var(--danger-soft)'
                                  : 'var(--surface)',
                                color: isCurrent ? '#fff' : isClosedOrFull ? 'var(--danger)' : 'var(--ink)',
                                cursor: isClosedOrFull ? 'not-allowed' : 'pointer',
                                fontFamily: "'IBM Plex Mono', monospace",
                                fontSize: '0.7rem'
                              }}
                              title={`${d.date}: ${d.availableUnitsCount ?? d.freeSlotsCount} disponibles`}
                            >
                              <div>{d.date.slice(8, 10)}/{d.date.slice(5, 7)}</div>
                              <div style={{ fontSize: '0.62rem', opacity: 0.85 }}>
                                {isClosedOrFull ? 'Cerr.' : `${d.availableUnitsCount ?? d.freeSlotsCount} lib.`}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <p style={{ color: 'var(--ink-muted)', fontSize: '0.88rem', margin: '0 0 10px' }}>{space.description}</p>
                  <div className="space-amenities-inline">
                    {(space.amenities || []).map((a, i) => (
                      <span key={i} className="chip">{a}</span>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Columna derecha: Formulario de reserva en tiempo real */}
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
                  <label className="eyebrow" style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                    <Clock size={13} /> Cantidad de tiempo ({formatDurationLabel(durationMinutes)})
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
                      {dayData?.freeSlotsCount ?? 0} bloques libres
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
                            title={slot.reason || `Disponible (${slot.remainingUnits} libres)`}
                          >
                            <div>{slot.start}</div>
                            {slot.totalUnits > 1 && slot.available && (
                              <small style={{ fontSize: '0.64rem', opacity: 0.8 }}>{slot.remainingUnits} lib.</small>
                            )}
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

              {/* Confirmación visual en tiempo real de la unidad y período seleccionado */}
              {dayData && (
                <div
                  style={{
                    padding: '10px 12px',
                    marginBottom: '14px',
                    borderRadius: '4px',
                    backgroundColor: hasAvailableUnit ? 'var(--ok-soft)' : 'var(--danger-soft)',
                    border: `1px solid ${hasAvailableUnit ? '#b7d7c4' : '#e6b8b8'}`,
                    color: hasAvailableUnit ? 'var(--ok)' : 'var(--danger)',
                    fontSize: '0.82rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexWrap: 'wrap'
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <CheckCircle2 size={15} />
                    {hasAvailableUnit ? (
                      <>
                        Unidad seleccionada: <strong>{selectedUnitObj?.label || `#${selectedUnitNumber}`}</strong> (Disponible del{' '}
                        <strong className="font-mono">{date}</strong>
                        {dayData.rangeEndDate && dayData.rangeEndDate !== date ? (
                          <> al <strong className="font-mono">{dayData.rangeEndDate}</strong></>
                        ) : null}
                        )
                      </>
                    ) : (
                      <strong>No hay unidades disponibles en esta fecha/horario. Elegí otro día en el calendario.</strong>
                    )}
                  </span>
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
                <button type="submit" className="btn btn-accent" disabled={submitting || !hasAvailableUnit}>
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
