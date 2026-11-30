import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { api, formatDurationLabel, subscribeRealtime } from '../api/client';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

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

export default function LiveCalendarSection({ spaces, currencySymbol, onStartBooking }) {
  const [selectedSpaceId, setSelectedSpaceId] = useState(() => spaces[0]?.id || null);
  const selectedSpace = useMemo(
    () => spaces.find((s) => s.id === Number(selectedSpaceId)) || spaces[0],
    [spaces, selectedSpaceId]
  );

  const [currentMonth, setCurrentMonth] = useState(() => todayIso().slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(() => todayIso());
  const [calendarData, setCalendarData] = useState(null);
  const [dayData, setDayData] = useState(null);
  const [selectedStart, setSelectedStart] = useState('09:00');
  const [selectedDuration, setSelectedDuration] = useState(60);
  const [lastSync, setLastSync] = useState(() => new Date().toLocaleTimeString('es-UY'));

  const fetchCalendarAndDay = useCallback(async () => {
    if (!selectedSpace) return;
    try {
      const [cal, day] = await Promise.all([
        api.getSpaceCalendar(selectedSpace.id, currentMonth),
        api.getAvailability(selectedSpace.id, selectedDate)
      ]);
      setCalendarData(cal);
      setDayData(day);
      setLastSync(new Date().toLocaleTimeString('es-UY'));

      const allowed = day.rules?.allowedDurationsMinutes || [60];
      setSelectedDuration((prev) => (allowed.includes(prev) ? prev : allowed[0] || 60));

      setSelectedStart((prev) => {
        const stillFree = (day.slots || []).find((s) => s.start === prev && s.available);
        if (stillFree) return prev;
        const firstFree = (day.slots || []).find((s) => s.available);
        return firstFree ? firstFree.start : prev;
      });
    } catch {
      // ignore transient errors
    }
  }, [selectedSpace, currentMonth, selectedDate]);

  useEffect(() => {
    fetchCalendarAndDay();
  }, [fetchCalendarAndDay]);

  useEffect(() => {
    const unsubscribe = subscribeRealtime((evt) => {
      if (evt.type === 'calendar_updated' || evt.type === 'settings_updated') {
        fetchCalendarAndDay();
      }
    });
    return unsubscribe;
  }, [fetchCalendarAndDay]);

  function changeMonth(delta) {
    const [y, m] = currentMonth.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    const nextMonth = dt.toISOString().slice(0, 7);
    setCurrentMonth(nextMonth);
  }

  // Construir celdas del calendario (Lunes como primer día)
  const calendarCells = useMemo(() => {
    const [y, m] = currentMonth.split('-').map(Number);
    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0=Dom .. 6=Sab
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

  const activeSlotObj = (dayData?.slots || []).find((s) => s.start === selectedStart);
  const maxFromSelected = activeSlotObj?.maxDurationMinutes || rules.maxDurationMinutes;

  useEffect(() => {
    if (activeSlotObj && selectedDuration > activeSlotObj.maxDurationMinutes && activeSlotObj.maxDurationMinutes > 0) {
      const valid = (rules.allowedDurationsMinutes || []).filter((m) => m <= activeSlotObj.maxDurationMinutes);
      if (valid.length > 0) {
        setSelectedDuration(valid[valid.length - 1]);
      }
    }
  }, [selectedStart, activeSlotObj, selectedDuration, rules.allowedDurationsMinutes]);

  const [yearNum, monthNum] = currentMonth.split('-').map(Number);
  const startMin = toMinutes(selectedStart);
  const endMin = startMin + selectedDuration;
  const computedEnd = fromMinutes(endMin);

  if (!selectedSpace) return null;

  return (
    <section id="calendario" className="section">
      <div className="container">
        <div className="section-header">
          <div>
            <div className="eyebrow">Disponibilidad sincronizada</div>
            <h2 className="section-title">Calendario y horarios en tiempo real.</h2>
          </div>
          <div>
            <div className="live-badge" style={{ marginBottom: '10px' }}>
              <span className="live-pulse" />
              <span>EN VIVO · Actualizado {lastSync}</span>
            </div>
            <p className="section-lead">
              Consultá qué días y franjas están libres ahora mismo. Las opciones de duración se adaptan según la configuración vigente de cada espacio.
            </p>
          </div>
        </div>

        {/* Selector de espacio */}
        <div className="filter-tabs" style={{ marginBottom: '22px' }}>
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
          {/* Columna izquierda: Calendario mensual */}
          <div>
            <div className="cal-header">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => changeMonth(-1)} aria-label="Mes anterior">
                <ChevronLeft size={16} />
              </button>
              <strong className="font-serif" style={{ fontSize: '1.35rem', fontWeight: 400 }}>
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
                    title={`${cell.date} · ${cell.freeSlotsCount} bloques libres`}
                  >
                    <span className="cal-day-num">{dayNumber}</span>
                    {cell.dayStatus !== 'past' && (
                      <span className={`cal-day-dot ${cell.dayStatus}`} />
                    )}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', marginTop: '16px', fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className="cal-day-dot available" /> Libre
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className="cal-day-dot partial" /> Parcialmente reservado
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className="cal-day-dot full" /> Completo / Cerrado
              </span>
            </div>

            <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid var(--border)', fontSize: '0.83rem', color: 'var(--ink-muted)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span>Horario habilitado:</span>
                <strong className="font-mono">{rules.openTime} – {rules.closeTime}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span>Intervalo de bloques:</span>
                <strong className="font-mono">{rules.slotIntervalMinutes} min</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Tiempo mín. / máx. configurado:</span>
                <strong className="font-mono">
                  {formatDurationLabel(rules.minDurationMinutes)} – {formatDurationLabel(rules.maxDurationMinutes)}
                </strong>
              </div>
            </div>
          </div>

          {/* Columna derecha: Duración configurable + Grilla horaria en vivo */}
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderBottom: '1px solid var(--border)', paddingBottom: '12px', marginBottom: '16px' }}>
                <div>
                  <div className="eyebrow">Fecha seleccionada</div>
                  <h3 className="font-serif" style={{ margin: '4px 0 0', fontSize: '1.45rem', fontWeight: 400 }}>
                    {selectedDate} · {selectedSpace.name}
                  </h3>
                </div>
                <span className="font-mono" style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                  {dayData?.freeSlotsCount ?? 0} de {dayData?.totalSlotsCount ?? 0} bloques libres
                </span>
              </div>

              {/* Cantidad de tiempo configurable por el admin */}
              <div>
                <label className="eyebrow" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Clock size={13} /> 1. Elegí la cantidad de tiempo
                </label>
                <div className="duration-pills">
                  {(rules.allowedDurationsMinutes || []).map((mins) => {
                    const exceedsSlot = activeSlotObj && mins > maxFromSelected;
                    return (
                      <button
                        key={mins}
                        type="button"
                        disabled={exceedsSlot}
                        className={`duration-pill ${selectedDuration === mins ? 'active' : ''}`}
                        onClick={() => setSelectedDuration(mins)}
                      >
                        {formatDurationLabel(mins)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Grilla horaria en vivo */}
              <div>
                <label className="eyebrow" style={{ display: 'block', marginBottom: '8px' }}>
                  2. Elegí el horario de inicio ({selectedStart} a {computedEnd})
                </label>

                {!dayData?.isDayOpen ? (
                  <div className="panel-card" style={{ backgroundColor: 'var(--bg)', textAlign: 'center', margin: '12px 0' }}>
                    El coworking permanece cerrado en la fecha seleccionada. Elegí otro día en el calendario.
                  </div>
                ) : (
                  <div className="slots-grid">
                    {(dayData?.slots || []).map((slot) => {
                      const sMin = toMinutes(slot.start);
                      const isStart = slot.start === selectedStart;
                      const inRange = activeSlotObj?.available && sMin >= startMin && sMin < endMin;
                      return (
                        <button
                          key={slot.start}
                          type="button"
                          disabled={!slot.available}
                          className={`slot-btn ${isStart ? 'selected' : inRange ? 'in-range' : ''}`}
                          onClick={() => setSelectedStart(slot.start)}
                          title={
                            slot.available
                              ? `Libre (máx. ${formatDurationLabel(slot.maxDurationMinutes)}${slot.totalUnits > 1 ? ` · ${slot.remainingUnits} cupos` : ''})`
                              : slot.reason
                          }
                        >
                          <div>{slot.start}</div>
                          {slot.totalUnits > 1 && slot.available && (
                            <small style={{ fontSize: '0.66rem', opacity: 0.8 }}>{slot.remainingUnits} disp.</small>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: '16px', marginTop: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <span className="eyebrow" style={{ display: 'block' }}>Resumen de selección</span>
                <strong className="font-mono" style={{ fontSize: '0.95rem' }}>
                  {selectedDate} · {selectedStart} a {computedEnd} ({formatDurationLabel(selectedDuration)})
                </strong>
                {selectedSpace.price_hour > 0 && (
                  <span className="font-mono" style={{ marginLeft: '10px', color: 'var(--accent)', fontWeight: 500 }}>
                    {currencySymbol}{Number(((selectedDuration / 60) * selectedSpace.price_hour).toFixed(2))}
                  </span>
                )}
              </div>

              <button
                type="button"
                className="btn btn-accent"
                disabled={!dayData?.isDayOpen || !activeSlotObj?.available}
                onClick={() =>
                  onStartBooking(selectedSpace, {
                    date: selectedDate,
                    startTime: selectedStart,
                    durationMinutes: selectedDuration,
                    bookingType: selectedSpace.price_hour > 0 ? 'hourly' : selectedSpace.price_day > 0 ? 'daily' : 'monthly'
                  })
                }
              >
                Reservar este horario
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
