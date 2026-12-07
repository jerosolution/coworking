import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { api, formatDurationLabel, localTodayIso, subscribeRealtime } from '../api/client';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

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

export default function LiveCalendarSection({ spaces, currencySymbol, onStartBooking }) {
  const [selectedSpaceId, setSelectedSpaceId] = useState(() => spaces[0]?.id || null);
  const selectedSpace = useMemo(
    () => spaces.find((s) => s.id === Number(selectedSpaceId)) || spaces[0],
    [spaces, selectedSpaceId]
  );

  const [currentMonth, setCurrentMonth] = useState(() => localTodayIso().slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(() => localTodayIso());
  const [calendarData, setCalendarData] = useState(null);
  const [dayData, setDayData] = useState(null);
  const [selectedStart, setSelectedStart] = useState('09:00');
  const [selectedDuration, setSelectedDuration] = useState(60);

  const calReqRef = useRef(0);
  const dayReqRef = useRef(0);

  const fetchCalendar = useCallback(async () => {
    if (!selectedSpace) return;
    const reqId = ++calReqRef.current;
    try {
      const cal = await api.getSpaceCalendar(selectedSpace.id, currentMonth);
      if (reqId !== calReqRef.current) return;
      setCalendarData(cal);

      // Si selectedDate no pertenece al mes visible, seleccionar automáticamente el primer día habilitado del mes
      if (!selectedDate.startsWith(currentMonth)) {
        const firstOpen = (cal.days || []).find((d) => d.dayStatus !== 'past' && d.dayStatus !== 'closed');
        if (firstOpen) setSelectedDate(firstOpen.date);
      }
    } catch {
      // ignore
    }
  }, [selectedSpace, currentMonth, selectedDate]);

  const fetchDay = useCallback(async () => {
    if (!selectedSpace) return;
    const reqId = ++dayReqRef.current;
    try {
      const day = await api.getAvailability(selectedSpace.id, selectedDate, { booking_type: 'hourly' });
      if (reqId !== dayReqRef.current) return;
      setDayData(day);

      const allowed = day.rules?.allowedDurationsMinutes || [60];
      setSelectedDuration((prev) => (allowed.includes(prev) ? prev : allowed[0] || 60));

      setSelectedStart((prev) => {
        const stillFree = (day.slots || []).find((s) => s.start === prev && s.available);
        if (stillFree) return prev;
        const firstFree = (day.slots || []).find((s) => s.available);
        return firstFree ? firstFree.start : '';
      });
    } catch {
      // ignore
    }
  }, [selectedSpace, selectedDate]);

  useEffect(() => {
    fetchCalendar();
  }, [fetchCalendar]);

  useEffect(() => {
    fetchDay();
  }, [fetchDay]);

  useEffect(() => {
    const unsubscribe = subscribeRealtime((evt) => {
      if (evt.type === 'calendar_updated' || evt.type === 'settings_updated') {
        fetchCalendar();
        fetchDay();
      }
    });
    return unsubscribe;
  }, [fetchCalendar, fetchDay]);

  function changeMonth(delta) {
    const [y, m] = currentMonth.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    const nextMonth = dt.toISOString().slice(0, 7);
    setCurrentMonth(nextMonth);
    const today = localTodayIso();
    if (nextMonth === today.slice(0, 7)) {
      setSelectedDate(today);
    } else {
      setSelectedDate(`${nextMonth}-01`);
    }
  }

  const calendarCells = useMemo(() => {
    const [y, m] = currentMonth.split('-').map(Number);
    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const leadingBlanks = (firstDow + 6) % 7;
    const days = calendarData?.days || [];
    const cells = [];
    for (let i = 0; i < leadingBlanks; i++) cells.push(null);
    for (const d of days) cells.push(d);
    return cells;
  }, [currentMonth, calendarData]);

  const rules = dayData?.rules || calendarData?.rules || {
    openTime: '08:00',
    closeTime: '20:00',
    slotIntervalMinutes: 30,
    minDurationMinutes: 60,
    maxDurationMinutes: 480,
    allowedDurationsMinutes: [60, 120, 240]
  };

  const activeSlotObj = (dayData?.slots || []).find((s) => s.start === selectedStart && s.available);
  const maxFromSelected = activeSlotObj ? activeSlotObj.maxDurationMinutes : 0;

  useEffect(() => {
    if (activeSlotObj && selectedDuration > activeSlotObj.maxDurationMinutes && activeSlotObj.maxDurationMinutes > 0) {
      const valid = (rules.allowedDurationsMinutes || []).filter((m) => m <= activeSlotObj.maxDurationMinutes);
      if (valid.length > 0) {
        setSelectedDuration(valid[valid.length - 1]);
      }
    }
  }, [selectedStart, activeSlotObj, selectedDuration, rules.allowedDurationsMinutes]);

  const [yearNum, monthNum] = currentMonth.split('-').map(Number);
  const startMin = activeSlotObj ? toMinutes(selectedStart) : 0;
  const endMin = activeSlotObj ? startMin + selectedDuration : 0;
  const computedEnd = activeSlotObj ? fromMinutes(endMin) : '';
  const hasAnyFreeSlot = (dayData?.freeSlotsCount ?? 0) > 0;

  if (!selectedSpace) return null;

  return (
    <section id="calendario" className="section">
      <div className="container">
        <h2 className="section-title" style={{ marginBottom: '20px' }}>Calendario y horarios</h2>

        <div className="filter-tabs" style={{ marginBottom: '20px' }}>
          {spaces.map((sp) => (
            <button
              key={sp.id}
              type="button"
              className={`filter-tab ${sp.id === selectedSpace.id ? 'active' : ''}`}
              onClick={() => setSelectedSpaceId(sp.id)}
            >
              {sp.name}
            </button>
          ))}
        </div>

        <div className="live-calendar-shell">
          <div>
            <div className="cal-header">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => changeMonth(-1)} aria-label="Mes anterior">
                <ChevronLeft size={16} />
              </button>
              <strong className="font-serif" style={{ fontSize: '1.3rem', fontWeight: 400 }}>
                {MONTH_NAMES[(monthNum || 1) - 1]} {yearNum}
              </strong>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => changeMonth(1)} aria-label="Mes siguiente">
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="cal-weekdays">
              {WEEKDAYS.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>

            <div className="cal-grid">
              {calendarCells.map((cell, idx) => {
                if (!cell) return <div key={`blank-${idx}`} />;
                const dayNumber = Number(cell.date.slice(-2));
                const isSelected = cell.date === selectedDate;
                const isDisabled = cell.dayStatus === 'past' || cell.dayStatus === 'closed';
                return (
                  <button
                    key={cell.date}
                    type="button"
                    disabled={isDisabled}
                    className={`cal-day ${isSelected ? 'selected' : ''}`}
                    onClick={() => setSelectedDate(cell.date)}
                  >
                    <span className="cal-day-num">{dayNumber}</span>
                    {cell.dayStatus !== 'past' && (
                      <span className={`cal-day-dot ${cell.dayStatus}`} />
                    )}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', marginTop: '14px', fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className="cal-day-dot available" /> Libre
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className="cal-day-dot partial" /> Parcial
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className="cal-day-dot full" /> Completo
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid var(--border)', paddingBottom: '10px', marginBottom: '14px' }}>
                <h3 className="font-serif" style={{ margin: 0, fontSize: '1.35rem', fontWeight: 400 }}>
                  {selectedDate} · {selectedSpace.name}
                </h3>
                <span className="font-mono" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                  {dayData ? `${dayData.freeSlotsCount} de ${dayData.totalSlotsCount} horarios libres` : '...'}
                </span>
              </div>

              <div>
                <label className="eyebrow" style={{ display: 'block', marginBottom: '6px' }}>
                  Duración
                </label>
                <div className="duration-pills">
                  {(rules.allowedDurationsMinutes || []).map((mins) => {
                    const exceedsSlot = !activeSlotObj || mins > maxFromSelected;
                    return (
                      <button
                        key={mins}
                        type="button"
                        disabled={exceedsSlot}
                        className={`duration-pill ${selectedDuration === mins && !exceedsSlot ? 'active' : ''}`}
                        onClick={() => setSelectedDuration(mins)}
                      >
                        {formatDurationLabel(mins)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="eyebrow" style={{ display: 'block', marginBottom: '8px' }}>
                  {activeSlotObj ? `Horario (${selectedStart} a ${computedEnd})` : 'Horarios'}
                </label>

                {!dayData?.isDayOpen ? (
                  <div className="panel-card" style={{ backgroundColor: 'var(--bg)', textAlign: 'center', margin: '12px 0' }}>
                    Cerrado en esta fecha.
                  </div>
                ) : !hasAnyFreeSlot ? (
                  <div className="panel-card" style={{ backgroundColor: 'var(--bg)', textAlign: 'center', margin: '12px 0' }}>
                    Sin horarios disponibles en esta fecha.
                  </div>
                ) : (
                  <div className="slots-grid">
                    {(dayData?.slots || []).map((slot) => {
                      const sMin = toMinutes(slot.start);
                      const isStart = activeSlotObj && slot.start === selectedStart;
                      const inRange = activeSlotObj && sMin >= startMin && sMin < endMin;
                      return (
                        <button
                          key={slot.start}
                          type="button"
                          disabled={!slot.available}
                          className={`slot-btn ${isStart ? 'selected' : inRange ? 'in-range' : ''}`}
                          onClick={() => setSelectedStart(slot.start)}
                          title={slot.reason || `Disponible (máx. ${formatDurationLabel(slot.maxDurationMinutes)})`}
                        >
                          <div>{slot.start}–{slot.end}</div>
                          {slot.available && slot.totalUnits > 1 ? (
                            <small style={{ fontSize: '0.64rem', opacity: 0.8 }}>{slot.remainingUnits} lib.</small>
                          ) : inRange && !isStart ? (
                            <small style={{ fontSize: '0.64rem', opacity: 0.8 }}>Incluido</small>
                          ) : !slot.available ? (
                            <small style={{ fontSize: '0.64rem', opacity: 0.75 }}>
                              {slot.reason === 'Horario pasado' ? 'Pasado' : slot.reason === 'Franja menor al mínimo' ? 'Cierre' : slot.reason || 'No disp.'}
                            </small>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: '14px', marginTop: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <strong className="font-mono" style={{ fontSize: '0.95rem' }}>
                {activeSlotObj ? (
                  <>
                    {selectedDate} · {selectedStart} – {computedEnd}
                    {selectedSpace.price_hour > 0 && (
                      <span style={{ marginLeft: '10px', color: 'var(--accent)' }}>
                        {currencySymbol}{Number(((selectedDuration / 60) * selectedSpace.price_hour).toFixed(2))}
                      </span>
                    )}
                  </>
                ) : (
                  <span style={{ color: 'var(--ink-muted)', fontWeight: 400 }}>Elegí otra fecha con disponibilidad</span>
                )}
              </strong>

              <button
                type="button"
                className="btn btn-accent"
                disabled={!dayData?.isDayOpen || !activeSlotObj}
                onClick={() =>
                  onStartBooking(selectedSpace, {
                    date: selectedDate,
                    startTime: selectedStart,
                    durationMinutes: selectedDuration,
                    bookingType: 'hourly'
                  })
                }
              >
                Reservar
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
