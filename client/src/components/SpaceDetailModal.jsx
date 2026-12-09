import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CreditCard, Landmark, Upload, UserPlus, X } from 'lucide-react';
import {
  api,
  formatDurationLabel,
  getSavedUser,
  getUserToken,
  localTodayIso,
  setSavedUser,
  setUserToken,
  subscribeRealtime
} from '../api/client';

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function fromMinutes(total) {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(total)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export default function SpaceDetailModal({
  space: initialSpace,
  plan,
  spaces = [],
  initialSelection,
  currencySymbol,
  paymentSettings = {},
  onClose,
  onBooked,
  onOpenUser
}) {
  const savedUser = getSavedUser();

  const [chosenSpaceId, setChosenSpaceId] = useState(() => initialSpace?.id || spaces[0]?.id || null);
  const space = useMemo(() => {
    if (initialSpace) return initialSpace;
    return spaces.find((s) => s.id === Number(chosenSpaceId)) || spaces[0] || null;
  }, [initialSpace, spaces, chosenSpaceId]);

  const availableModes = useMemo(() => {
    const list = [];
    if (space) {
      if (space.price_hour > 0) list.push({ id: 'hourly', label: `Por hora (${currencySymbol}${space.price_hour}/h)` });
      if (space.price_day > 0) list.push({ id: 'daily', label: `Por día (${currencySymbol}${space.price_day}/día)` });
      if (space.price_month > 0) list.push({ id: 'monthly', label: `Por mes (${currencySymbol}${space.price_month}/mes)` });
    }
    if (list.length === 0) {
      list.push({ id: 'monthly', label: 'Por mes' });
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

  const [date, setDate] = useState(initialSelection?.date || localTodayIso());
  const [dayData, setDayData] = useState(null);
  const [calendarDays, setCalendarDays] = useState([]);
  const [selectedStart, setSelectedStart] = useState(initialSelection?.startTime || '09:00');
  const [durationMinutes, setDurationMinutes] = useState(initialSelection?.durationMinutes || 120);
  const [durationUnits, setDurationUnits] = useState(1);
  const [selectedUnitNumber, setSelectedUnitNumber] = useState(1);
  const [initialLoading, setInitialLoading] = useState(true);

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
  const [emailInfo, setEmailInfo] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('online');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState('');
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  const isLoggedIn = Boolean(getUserToken());
  const [quickPassword, setQuickPassword] = useState('');
  const [registeringAccount, setRegisteringAccount] = useState(false);
  const [registerError, setRegisterError] = useState('');
  const [accountCreated, setAccountCreated] = useState(false);

  const availReqRef = useRef(0);
  const calReqRef = useRef(0);
  const monthStr = date.slice(0, 7);

  // Cargar tira de días del mes SOLO cuando cambia el espacio o el mes (no en cada clic de hora)
  const loadMonthStrip = useCallback(() => {
    if (!space) return;
    const reqId = ++calReqRef.current;
    api
      .getSpaceCalendar(space.id, monthStr)
      .then((cal) => {
        if (reqId !== calReqRef.current) return;
        setCalendarDays((cal.days || []).filter((d) => d.dayStatus !== 'past').slice(0, 14));
      })
      .catch(() => {});
  }, [space, monthStr]);

  // Cargar disponibilidad del día sin desmontar la grilla existente y protegiendo contra respuestas viejas
  const loadAvailability = useCallback(() => {
    if (!space) return;
    const reqId = ++availReqRef.current;

    api
      .getAvailability(space.id, date, {
        booking_type: bookingType,
        duration_units: durationUnits,
        start_time: bookingType === 'hourly' ? selectedStart : undefined,
        duration_minutes: bookingType === 'hourly' ? durationMinutes : undefined
      })
      .then((res) => {
        if (reqId !== availReqRef.current) return;
        setDayData(res);
        setInitialLoading(false);

        const allowed = res.rules?.allowedDurationsMinutes || [60];
        setDurationMinutes((prev) => (allowed.includes(Number(prev)) ? Number(prev) : allowed[0] || 60));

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
          return firstFree ? firstFree.start : '';
        });
      })
      .catch(() => {
        if (reqId !== availReqRef.current) return;
        setInitialLoading(false);
      });
  }, [space, date, bookingType, durationUnits, selectedStart, durationMinutes]);

  useEffect(() => {
    loadMonthStrip();
  }, [loadMonthStrip]);

  useEffect(() => {
    loadAvailability();
  }, [loadAvailability]);

  useEffect(() => {
    const unsub = subscribeRealtime((evt) => {
      if (evt.type === 'calendar_updated' || evt.type === 'settings_updated') {
        loadAvailability();
        loadMonthStrip();
      }
    });
    return unsub;
  }, [loadAvailability, loadMonthStrip]);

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
  const activeSlot = slots.find((s) => s.start === selectedStart && s.available);
  const maxFromSelected = activeSlot ? activeSlot.maxDurationMinutes : 0;
  const hasAvailableUnit = units.some((u) => u.available);

  // Ajustar duración automáticamente si el usuario elige una hora con menos tiempo disponible hasta el cierre o próxima reserva
  useEffect(() => {
    if (bookingType !== 'hourly' || !activeSlot) return;
    if (Number(durationMinutes) > activeSlot.maxDurationMinutes && activeSlot.maxDurationMinutes > 0) {
      const valid = (rules.allowedDurationsMinutes || []).filter((m) => m <= activeSlot.maxDurationMinutes);
      if (valid.length > 0) {
        setDurationMinutes(valid[valid.length - 1]);
      }
    }
  }, [bookingType, selectedStart, activeSlot, durationMinutes, rules.allowedDurationsMinutes]);

  function computeEndTime(start, mins) {
    return fromMinutes(toMinutes(start) + Number(mins));
  }

  function estimatedTotal() {
    if (plan && !initialSpace && bookingType !== 'hourly') {
      return Number(((plan.price || 0) * durationUnits).toFixed(2));
    }
    if (!space) return 0;
    if (bookingType === 'hourly') return Number(((space.price_hour || 0) * (durationMinutes / 60)).toFixed(2));
    if (bookingType === 'daily') return Number(((space.price_day || 0) * durationUnits).toFixed(2));
    return Number(((space.price_month || 0) * durationUnits).toFixed(2));
  }

  const canSubmit =
    !submitting &&
    !uploadingReceipt &&
    hasAvailableUnit &&
    (bookingType !== 'hourly' || Boolean(activeSlot && Number(durationMinutes) <= activeSlot.maxDurationMinutes)) &&
    (paymentMethod !== 'transfer' || Boolean(receiptUrl));

  async function handleReceiptFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploadingReceipt(true);
    try {
      const res = await api.uploadReceipt(file);
      setReceiptUrl(res.url);
      setReceiptPreviewUrl(res.previewUrl || res.url);
    } catch (err) {
      setError(err.message || 'No se pudo subir la foto del comprobante.');
    } finally {
      setUploadingReceipt(false);
      e.target.value = '';
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (paymentMethod === 'transfer' && !receiptUrl) {
      setError('Subí la foto del comprobante de transferencia para continuar.');
      return;
    }
    if (!canSubmit) {
      setError('No hay disponibilidad para la fecha u horario seleccionado.');
      return;
    }
    setSubmitting(true);
    try {
      if (paymentMethod === 'online') {
        await new Promise((r) => setTimeout(r, 650));
      }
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
        duration_units: bookingType === 'hourly' ? 1 : Number(durationUnits) || 1,
        payment_method: paymentMethod,
        payment_receipt_url: paymentMethod === 'transfer' ? receiptUrl : ''
      };
      const res = await api.createBooking(payload);
      setCreatedBooking(res.booking);
      setEmailInfo(res.email || null);
      if (onBooked) onBooked();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const title = plan ? `${plan.name} — ${space?.name || ''}` : space?.name;
  const cover = space?.images?.[0] || '/images/hero-lounge.jpg';
  const startMin = activeSlot ? toMinutes(selectedStart) : 0;
  const endMin = activeSlot ? startMin + Number(durationMinutes) : 0;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            {space && (
              <div className="eyebrow" style={{ marginBottom: '2px' }}>
                {space.floor_zone} · {space.area_sqm} m² · Máx. {space.capacity} {space.capacity === 1 ? 'persona' : 'personas'}
              </div>
            )}
            <h2 className="font-serif" style={{ margin: 0, fontSize: 'clamp(1.35rem, 2.5vw, 1.75rem)', fontWeight: 400 }}>{title}</h2>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {createdBooking ? (
            <div className="panel-card" style={{ backgroundColor: 'var(--bg)', marginBottom: 0 }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
                <span className="badge badge-ok">
                  {createdBooking.payment_status === 'paid' ? 'Pago aprobado · Reserva confirmada' : 'Reserva registrada · Comprobante en revisión'}
                </span>
                {createdBooking.payment_reference && (
                  <span className="badge badge-neutral font-mono">{createdBooking.payment_reference}</span>
                )}
              </div>
              <h3 className="font-serif" style={{ fontSize: '1.45rem', margin: '0 0 8px' }}>
                Código: <span className="font-mono">{createdBooking.reference_code}</span>
              </h3>
              <p style={{ color: 'var(--ink-muted)', margin: '0 0 12px' }}>
                <strong>{space?.name}</strong> ({space?.unit_prefix || 'Unidad'} #{String(createdBooking.unit_number || 1).padStart(2, '0')}) · <strong>{createdBooking.booking_date}</strong>
                {createdBooking.end_date && createdBooking.end_date !== createdBooking.booking_date ? ` al ${createdBooking.end_date}` : ''} ({createdBooking.start_time} a {createdBooking.end_time}).
              </p>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', padding: '10px 12px', backgroundColor: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '4px', marginBottom: '14px' }}>
                <div>
                  <strong>Correo de confirmación ({emailInfo?.from || paymentSettings.senderEmail || 'info@agenxu.com'}):</strong>{' '}
                  {emailInfo?.sent
                    ? `Enviado a ${createdBooking.customer_email}.`
                    : `Registrado para ${createdBooking.customer_email} desde ${emailInfo?.from || 'info@agenxu.com'}.`}
                </div>
                {createdBooking.payment_receipt_url && (
                  <div style={{ marginTop: '6px' }}>
                    Comprobante adjunto:{' '}
                    <a href={receiptPreviewUrl || createdBooking.payment_receipt_url} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
                      Ver foto del comprobante
                    </a>
                  </div>
                )}
              </div>

              {!isLoggedIn && !accountCreated && (
                <div style={{ padding: '14px', backgroundColor: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: '4px', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px', fontWeight: 500, fontSize: '0.92rem' }}>
                    <UserPlus size={15} /> ¿Todavía no sos cliente? Creá tu cuenta en 1 paso
                  </div>
                  <p style={{ margin: '0 0 10px', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                    Usaremos <strong>{createdBooking.customer_email}</strong> y vincularemos automáticamente esta reserva a tu historial para ver comprobantes, repetir o cancelar cuando quieras.
                  </p>
                  {registerError && <div className="alert alert-err" style={{ marginBottom: '10px' }}>{registerError}</div>}
                  <form
                    style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setRegisterError('');
                      setRegisteringAccount(true);
                      try {
                        const reg = await api.userRegister({
                          name: createdBooking.customer_name,
                          email: createdBooking.customer_email,
                          phone: createdBooking.customer_phone || '',
                          company_name: createdBooking.company_name || '',
                          password: quickPassword,
                          claim_reference_code: createdBooking.reference_code
                        });
                        setUserToken(reg.token);
                        setSavedUser(reg.user);
                        setAccountCreated(true);
                      } catch (err) {
                        setRegisterError(err.message || 'No se pudo crear la cuenta.');
                      } finally {
                        setRegisteringAccount(false);
                      }
                    }}
                  >
                    <input
                      type="password"
                      className="input"
                      style={{ flex: '1 1 180px' }}
                      placeholder="Elegí una contraseña (mín. 6 caracteres)"
                      minLength={6}
                      required
                      value={quickPassword}
                      onChange={(e) => setQuickPassword(e.target.value)}
                    />
                    <button type="submit" className="btn btn-accent btn-sm" disabled={registeringAccount}>
                      {registeringAccount ? 'Creando...' : 'Hacerme cliente'}
                    </button>
                  </form>
                </div>
              )}

              {accountCreated && (
                <div className="alert alert-ok" style={{ marginBottom: '14px' }}>
                  ¡Cuenta creada! Esta reserva ya figura en tu perfil de cliente.
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', borderTop: '1px solid var(--border)', paddingTop: '14px' }}>
                <span className="font-mono">Total: {currencySymbol}{createdBooking.total_price}</span>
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
                      Ver mis reservas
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
              <div>
                {plan && !initialSpace && spaces.length > 0 && (
                  <div className="field" style={{ marginBottom: '14px' }}>
                    <label>Espacio</label>
                    <select
                      className="select"
                      value={chosenSpaceId || ''}
                      onChange={(e) => setChosenSpaceId(Number(e.target.value))}
                    >
                      {spaces.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.live?.availableUnitsCount ?? 1}/{s.live?.totalUnits ?? 1} libres)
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

                    <div
                      style={{
                        padding: '12px',
                        backgroundColor: 'var(--bg)',
                        border: '1px solid var(--border)',
                        marginBottom: '12px'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span className="eyebrow" style={{ color: 'var(--ink)' }}>Unidades</span>
                        <span className={`badge ${dayData?.availableUnitsCount > 0 ? 'badge-ok' : 'badge-danger'}`}>
                          {dayData ? `${dayData.availableUnitsCount} de ${dayData.totalUnits} libres` : '...'}
                        </span>
                      </div>

                      <div className="units-grid">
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
                                padding: '8px 10px',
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
                                color: isSelected ? '#ffffff' : u.available ? 'var(--ink)' : 'var(--danger)'
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: "'IBM Plex Mono', monospace", fontSize: '0.77rem', fontWeight: 600 }}>
                                <span>{u.label}</span>
                                <span>{u.available ? 'Libre' : 'Ocupado'}</span>
                              </div>
                              {!u.available && (
                                <div style={{ fontSize: '0.68rem', marginTop: '2px', opacity: 0.85 }}>
                                  {u.statusText}
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {calendarDays.length > 0 && (
                      <div
                        style={{
                          padding: '12px',
                          backgroundColor: 'var(--bg)',
                          border: '1px solid var(--border)',
                          marginBottom: '12px'
                        }}
                      >
                        <div className="eyebrow" style={{ marginBottom: '8px' }}>Próximos días</div>
                        <div className="mini-days-grid">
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
                              >
                                <div>{d.date.slice(8, 10)}/{d.date.slice(5, 7)}</div>
                                <div style={{ fontSize: '0.62rem', opacity: 0.85 }}>
                                  {isClosedOrFull ? 'Ocup.' : `${d.freeSlotsCount} hor.`}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <p style={{ color: 'var(--ink-muted)', fontSize: '0.88rem', margin: 0 }}>{space.description}</p>
                  </>
                )}
              </div>

              <form onSubmit={handleSubmit}>
                {error && <div className="alert alert-err">{error}</div>}

                {availableModes.length > 1 && (
                  <div className="field">
                    <label>Modalidad</label>
                    <select className="select" value={bookingType} onChange={(e) => setBookingType(e.target.value)}>
                      {availableModes.map((m) => (
                        <option key={m.id} value={m.id}>{m.label}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="field-grid">
                  <div className="field">
                    <label>Fecha</label>
                    <input
                      type="date"
                      className="input"
                      min={localTodayIso()}
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Personas</label>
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
                      Duración
                    </label>
                    <div className="duration-pills">
                      {(rules.allowedDurationsMinutes || []).map((mins) => {
                        const disabled = !activeSlot || mins > maxFromSelected;
                        return (
                          <button
                            key={mins}
                            type="button"
                            disabled={disabled}
                            className={`duration-pill ${Number(durationMinutes) === mins && !disabled ? 'active' : ''}`}
                            onClick={() => setDurationMinutes(mins)}
                          >
                            {formatDurationLabel(mins)}
                          </button>
                        );
                      })}
                    </div>

                    <label className="eyebrow" style={{ display: 'block', marginBottom: '6px' }}>
                      {activeSlot
                        ? `Horario (${selectedStart} – ${computeEndTime(selectedStart, durationMinutes)})`
                        : 'Horarios'}
                    </label>

                    {initialLoading && !dayData ? (
                      <p style={{ fontSize: '0.85rem', color: 'var(--ink-muted)' }}>Cargando horarios...</p>
                    ) : !dayData?.isDayOpen ? (
                      <div className="alert alert-err">Cerrado en esta fecha.</div>
                    ) : (dayData?.freeSlotsCount ?? 0) === 0 ? (
                      <div className="alert alert-err">Sin horarios disponibles en esta fecha.</div>
                    ) : (
                      <div className="slots-grid">
                        {slots.map((slot) => {
                          const sMin = toMinutes(slot.start);
                          const isStart = activeSlot && selectedStart === slot.start;
                          const inRange = activeSlot && sMin >= startMin && sMin < endMin;
                          return (
                            <button
                              key={slot.start}
                              type="button"
                              disabled={!slot.available}
                              className={`slot-btn ${isStart ? 'selected' : inRange ? 'in-range' : ''}`}
                              onClick={() => setSelectedStart(slot.start)}
                              title={slot.reason || `Disponible (máx. ${formatDurationLabel(slot.maxDurationMinutes)})`}
                            >
                              {slot.start}–{slot.end}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {bookingType === 'daily' && (
                  <div className="field">
                    <label>Días</label>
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
                    <label>Meses</label>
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

                {!isLoggedIn && onOpenUser && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '9px 12px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '4px', marginBottom: '12px', fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                    <span>¿Ya sos cliente? Iniciá sesión para autocompletar. Si es tu primera vez, al reservar podrás crear tu cuenta en 1 paso.</span>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                      onClick={() => {
                        onClose();
                        onOpenUser();
                      }}
                    >
                      Ingresar
                    </button>
                  </div>
                )}

                <div className="field-grid">
                  <div className="field">
                    <label>Nombre *</label>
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
                    <label>Teléfono</label>
                    <input
                      type="text"
                      className="input"
                      value={form.customer_phone}
                      onChange={(e) => setForm({ ...form, customer_phone: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>Empresa</label>
                    <input
                      type="text"
                      className="input"
                      value={form.company_name}
                      onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                    />
                  </div>
                </div>

                <div className="field">
                  <label>Notas</label>
                  <textarea
                    rows={2}
                    className="textarea"
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  />
                </div>

                <div className="field">
                  <label>Método de pago</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px', marginTop: '4px' }}>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('online')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        padding: '10px',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        fontSize: '0.84rem',
                        fontWeight: 500,
                        border: paymentMethod === 'online' ? '2px solid var(--accent)' : '1px solid var(--border-strong)',
                        backgroundColor: paymentMethod === 'online' ? 'var(--accent-soft)' : 'var(--bg)',
                        color: 'var(--ink)'
                      }}
                    >
                      <CreditCard size={15} /> Pagar online
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('transfer')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        padding: '10px',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        fontSize: '0.84rem',
                        fontWeight: 500,
                        border: paymentMethod === 'transfer' ? '2px solid var(--accent)' : '1px solid var(--border-strong)',
                        backgroundColor: paymentMethod === 'transfer' ? 'var(--accent-soft)' : 'var(--bg)',
                        color: 'var(--ink)'
                      }}
                    >
                      <Landmark size={15} /> Transferencia
                    </button>
                  </div>
                </div>

                {paymentMethod === 'transfer' && (
                  <div style={{ padding: '12px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '4px', marginBottom: '12px', fontSize: '0.82rem' }}>
                    <div className="eyebrow" style={{ marginBottom: '6px' }}>Datos para transferencia</div>
                    <div><strong>Banco:</strong> {paymentSettings.bankName || 'Banco República (BROU)'}</div>
                    <div><strong>Titular:</strong> {paymentSettings.accountHolder || 'Espacio Coworking S.A.'}</div>
                    <div><strong>Cuenta:</strong> <span className="font-mono">{paymentSettings.accountNumber || '001552489-00001'}</span> ({paymentSettings.accountCurrency || 'USD / UYU'})</div>
                    <p style={{ margin: '6px 0 10px', color: 'var(--ink-muted)' }}>
                      {paymentSettings.transferInstructions || 'Realizá la transferencia por el monto total y subí la foto del comprobante.'}
                    </p>
                    <label className="btn btn-outline btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                      <Upload size={14} />
                      {uploadingReceipt ? 'Subiendo foto...' : receiptUrl ? 'Cambiar foto del comprobante' : 'Subir foto del comprobante *'}
                      <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden onChange={handleReceiptFileChange} />
                    </label>
                    {receiptUrl && (
                      <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <img
                          src={receiptPreviewUrl || receiptUrl}
                          alt="Comprobante"
                          style={{ width: '56px', height: '56px', objectFit: 'cover', borderRadius: '4px', border: '1px solid var(--border)' }}
                        />
                        <span style={{ color: 'var(--ok)', fontWeight: 500 }}>Comprobante cargado correctamente</span>
                      </div>
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', borderTop: '1px solid var(--border)', paddingTop: '14px', marginTop: '8px' }}>
                  <div>
                    <span className="eyebrow" style={{ display: 'block' }}>Total</span>
                    <strong className="font-mono" style={{ fontSize: '1.3rem' }}>
                      {currencySymbol}{estimatedTotal()}
                    </strong>
                  </div>
                  <button type="submit" className="btn btn-accent" disabled={!canSubmit}>
                    {submitting
                      ? paymentMethod === 'online'
                        ? 'Procesando pago...'
                        : 'Enviando...'
                      : paymentMethod === 'online'
                      ? `Pagar ${currencySymbol}${estimatedTotal()}`
                      : 'Enviar comprobante y reservar'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
