import express from 'express';
import { db, getAllSettings } from '../db.js';
import { optionalUser } from '../auth.js';
import { broadcastEvent, eventsHandler } from '../realtime.js';

const router = express.Router();

const DEFAULT_RULES = {
  openTime: '08:00',
  closeTime: '20:00',
  slotIntervalMinutes: 30,
  minDurationMinutes: 60,
  maxDurationMinutes: 480,
  bufferMinutes: 0,
  allowedDurationsMinutes: [30, 60, 90, 120, 180, 240, 360, 480],
  minDays: 1,
  maxDays: 20,
  minMonths: 1,
  maxMonths: 12,
  openDays: [1, 2, 3, 4, 5, 6]
};

function safeJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function getUnitPrefix(category) {
  if (category === 'oficina_privada') return 'Oficina';
  if (category === 'sala_reunion') return 'Sala';
  if (category === 'escritorio_fijo') return 'Escritorio';
  return 'Puesto';
}

function parseSpace(row) {
  if (!row) return null;
  return {
    ...row,
    amenities: safeJson(row.amenities_json, []),
    images: safeJson(row.images_json, []),
    custom_durations: safeJson(row.custom_durations_json, []),
    unit_prefix: getUnitPrefix(row.category),
    is_featured: Boolean(row.is_featured),
    is_active: Boolean(row.is_active)
  };
}

function parsePlan(row) {
  return {
    ...row,
    features: safeJson(row.features_json, []),
    is_highlighted: Boolean(row.is_highlighted),
    is_active: Boolean(row.is_active)
  };
}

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

function timesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

function datesOverlap(aStartDate, aEndDate, bStartDate, bEndDate) {
  const aEnd = aEndDate || aStartDate;
  const bEnd = bEndDate || bStartDate;
  return aStartDate <= bEnd && bStartDate <= aEnd;
}

function addDaysIso(dateStr, daysToAdd) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + daysToAdd));
  return dt.toISOString().slice(0, 10);
}

function dayOfWeekIso(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function resolveSpaceTimeRules(space, globalRules = {}) {
  const merged = { ...DEFAULT_RULES, ...(globalRules || {}) };
  const customDurations = Array.isArray(space?.custom_durations)
    ? space.custom_durations
    : safeJson(space?.custom_durations_json, []);

  const interval = Number(space?.slot_interval_minutes) > 0
    ? Number(space.slot_interval_minutes)
    : Number(merged.slotIntervalMinutes) || 30;

  const minDur = Number(space?.min_duration_minutes) > 0
    ? Number(space.min_duration_minutes)
    : Number(merged.minDurationMinutes) || 60;

  const maxDur = Number(space?.max_duration_minutes) > 0
    ? Number(space.max_duration_minutes)
    : Number(merged.maxDurationMinutes) || 480;

  const baseAllowed = customDurations.length > 0
    ? customDurations.map(Number)
    : (Array.isArray(merged.allowedDurationsMinutes) ? merged.allowedDurationsMinutes.map(Number) : DEFAULT_RULES.allowedDurationsMinutes);

  const allowedDurationsMinutes = baseAllowed
    .filter((m) => m >= minDur && m <= maxDur)
    .sort((a, b) => a - b);

  if (allowedDurationsMinutes.length === 0) {
    for (let m = minDur; m <= maxDur; m += interval) {
      allowedDurationsMinutes.push(m);
    }
  }

  return {
    openTime: merged.openTime || '08:00',
    closeTime: merged.closeTime || '20:00',
    slotIntervalMinutes: interval,
    minDurationMinutes: minDur,
    maxDurationMinutes: maxDur,
    bufferMinutes: Number(merged.bufferMinutes) || 0,
    allowedDurationsMinutes,
    minDays: Math.max(1, Number(merged.minDays) || 1),
    maxDays: Math.max(1, Number(merged.maxDays) || 20),
    minMonths: Math.max(1, Number(merged.minMonths) || 1),
    maxMonths: Math.max(1, Number(merged.maxMonths) || 12),
    openDays: Array.isArray(merged.openDays) ? merged.openDays.map(Number) : [1, 2, 3, 4, 5, 6],
    simultaneousUnits: Math.max(1, Number(space?.simultaneous_units) || (space?.category === 'escritorio_flexible' ? 12 : 1))
  };
}

function computeUnitsForRange(space, rules, rangeStartDate, rangeEndDate, checkStartMin, checkEndMin) {
  const totalUnits = rules.simultaneousUnits;
  const prefix = getUnitPrefix(space.category);
  const buffer = rules.bufferMinutes;

  const activeBookings = db
    .prepare(
      `SELECT id, reference_code, unit_number, booking_type, booking_date, end_date, start_time, end_time, status
       FROM bookings
       WHERE space_id = ?
         AND status IN ('pending', 'confirmed')`
    )
    .all(space.id);

  const overlappingBookings = activeBookings.filter((b) => {
    const bEndDate = b.end_date || b.booking_date;
    if (!datesOverlap(rangeStartDate, rangeEndDate, b.booking_date, bEndDate)) return false;
    if (b.booking_type === 'daily' || b.booking_type === 'monthly') return true;
    const bStart = toMinutes(b.start_time) - buffer;
    const bEnd = toMinutes(b.end_time) + buffer;
    return timesOverlap(checkStartMin, checkEndMin, bStart, bEnd);
  });

  const blocked = db
    .prepare(
      `SELECT id, block_date, start_time, end_time, reason
       FROM blocked_slots
       WHERE space_id = ? AND block_date >= ? AND block_date <= ?`
    )
    .all(space.id, rangeStartDate, rangeEndDate)
    .filter((bl) => timesOverlap(checkStartMin, checkEndMin, toMinutes(bl.start_time), toMinutes(bl.end_time)));

  // Mapa de unidades ocupadas
  const unitAssignments = new Map();
  const unassigned = [];

  for (const b of overlappingBookings) {
    const uNum = Number(b.unit_number) || 0;
    if (uNum >= 1 && uNum <= totalUnits && !unitAssignments.has(uNum)) {
      unitAssignments.set(uNum, b);
    } else {
      unassigned.push(b);
    }
  }

  for (const b of unassigned) {
    for (let u = 1; u <= totalUnits; u++) {
      if (!unitAssignments.has(u)) {
        unitAssignments.set(u, b);
        break;
      }
    }
  }

  const isEntireSpaceBlocked = blocked.length > 0;
  const units = [];

  for (let u = 1; u <= totalUnits; u++) {
    const code = `${prefix} #${String(u).padStart(2, '0')}`;
    if (isEntireSpaceBlocked) {
      units.push({
        unitNumber: u,
        label: code,
        available: false,
        statusText: blocked[0].reason || 'Bloqueado',
        occupiedUntil: blocked[0].block_date
      });
      continue;
    }

    const assigned = unitAssignments.get(u);
    if (assigned) {
      const endLabel =
        assigned.booking_type === 'hourly'
          ? `${assigned.booking_date} (${assigned.start_time}–${assigned.end_time})`
          : `hasta ${assigned.end_date || assigned.booking_date}`;
      units.push({
        unitNumber: u,
        label: code,
        available: false,
        statusText: `Ocupado ${endLabel}`,
        occupiedUntil: assigned.end_date || assigned.booking_date,
        bookingType: assigned.booking_type
      });
    } else {
      units.push({
        unitNumber: u,
        label: code,
        available: true,
        statusText: 'Disponible ahora',
        occupiedUntil: null
      });
    }
  }

  return {
    totalUnits,
    availableUnitsCount: units.filter((u) => u.available).length,
    occupiedUnitsCount: units.filter((u) => !u.available).length,
    units
  };
}

function computeDayAvailability(space, date, rules, queryOpts = {}) {
  const dow = dayOfWeekIso(date);
  const isDayOpen = rules.openDays.includes(dow);

  const openMin = toMinutes(rules.openTime);
  const closeMin = toMinutes(rules.closeTime);
  const interval = rules.slotIntervalMinutes;
  const buffer = rules.bufferMinutes;
  const units = rules.simultaneousUnits;

  const existingBookings = db
    .prepare(
      `SELECT id, unit_number, start_time, end_time, booking_type, status, booking_date, end_date
       FROM bookings
       WHERE space_id = ?
         AND status IN ('pending', 'confirmed')
         AND (
           booking_date = ?
           OR (end_date != '' AND booking_date <= ? AND end_date >= ?)
         )`
    )
    .all(space.id, date, date, date);

  const blockedSlots = db
    .prepare(
      `SELECT id, start_time, end_time, reason
       FROM blocked_slots
       WHERE space_id = ? AND block_date = ?`
    )
    .all(space.id, date);

  const slots = [];
  for (let startMin = openMin; startMin + interval <= closeMin; startMin += interval) {
    const endMin = startMin + interval;

    if (!isDayOpen) {
      slots.push({
        start: fromMinutes(startMin),
        end: fromMinutes(endMin),
        startMin,
        endMin,
        available: false,
        remainingUnits: 0,
        totalUnits: units,
        maxDurationMinutes: 0,
        reason: 'Cerrado'
      });
      continue;
    }

    const blockConflict = blockedSlots.find((b) =>
      timesOverlap(startMin, endMin, toMinutes(b.start_time), toMinutes(b.end_time))
    );

    if (blockConflict) {
      slots.push({
        start: fromMinutes(startMin),
        end: fromMinutes(endMin),
        startMin,
        endMin,
        available: false,
        remainingUnits: 0,
        totalUnits: units,
        maxDurationMinutes: 0,
        reason: blockConflict.reason || 'Bloqueado'
      });
      continue;
    }

    const overlappingBookings = existingBookings.filter((b) => {
      if (b.booking_type === 'daily' || b.booking_type === 'monthly') return true;
      const bStart = toMinutes(b.start_time) - buffer;
      const bEnd = toMinutes(b.end_time) + buffer;
      return timesOverlap(startMin, endMin, bStart, bEnd);
    });

    const remainingUnits = Math.max(0, units - overlappingBookings.length);
    const available = remainingUnits > 0;

    slots.push({
      start: fromMinutes(startMin),
      end: fromMinutes(endMin),
      startMin,
      endMin,
      available,
      remainingUnits,
      totalUnits: units,
      reason: available ? null : 'Reservado'
    });
  }

  for (let i = 0; i < slots.length; i++) {
    if (!slots[i].available) {
      slots[i].maxDurationMinutes = 0;
      continue;
    }
    let contiguous = 0;
    for (let j = i; j < slots.length; j++) {
      if (slots[j].available) {
        contiguous += interval;
      } else {
        break;
      }
    }
    slots[i].maxDurationMinutes = Math.min(rules.maxDurationMinutes, contiguous);
    if (slots[i].maxDurationMinutes < rules.minDurationMinutes) {
      slots[i].available = false;
      slots[i].reason = 'Franja menor al mínimo';
    }
  }

  // Calcular disponibilidad por unidad física para el rango solicitado
  const reqType = queryOpts.bookingType || (space.price_hour > 0 ? 'hourly' : space.price_day > 0 ? 'daily' : 'monthly');
  const reqUnitsCount = Math.max(1, Number(queryOpts.durationUnits) || 1);
  let rangeEndDate = date;
  let checkStartMin = openMin;
  let checkEndMin = closeMin;

  if (reqType === 'hourly') {
    checkStartMin = queryOpts.startTime ? toMinutes(queryOpts.startTime) : openMin;
    const durMin = Number(queryOpts.durationMinutes) || rules.minDurationMinutes || 60;
    checkEndMin = checkStartMin + durMin;
  } else if (reqType === 'daily') {
    rangeEndDate = addDaysIso(date, reqUnitsCount - 1);
  } else if (reqType === 'monthly') {
    rangeEndDate = addDaysIso(date, reqUnitsCount * 30);
  }

  const unitBreakdown = computeUnitsForRange(space, rules, date, rangeEndDate, checkStartMin, checkEndMin);

  const freeSlotsCount = slots.filter((s) => s.available).length;
  let dayStatus = 'available';
  if (!isDayOpen) dayStatus = 'closed';
  else if (freeSlotsCount === 0 || unitBreakdown.availableUnitsCount === 0) dayStatus = 'full';
  else if (freeSlotsCount < slots.length || unitBreakdown.availableUnitsCount < unitBreakdown.totalUnits) dayStatus = 'partial';

  return {
    spaceId: space.id,
    date,
    rangeEndDate,
    isDayOpen,
    dayStatus,
    dayAvailable: isDayOpen && unitBreakdown.availableUnitsCount > 0,
    freeSlotsCount,
    totalSlotsCount: slots.length,
    totalUnits: unitBreakdown.totalUnits,
    availableUnitsCount: unitBreakdown.availableUnitsCount,
    occupiedUnitsCount: unitBreakdown.occupiedUnitsCount,
    units: unitBreakdown.units,
    rules,
    slots,
    occupied: [
      ...existingBookings.map((b) => ({
        unitNumber: b.unit_number || 1,
        startDate: b.booking_date,
        endDate: b.end_date || b.booking_date,
        start: b.start_time,
        end: b.end_time,
        bookingType: b.booking_type,
        reason: 'Reservado'
      })),
      ...blockedSlots.map((s) => ({
        unitNumber: null,
        startDate: date,
        endDate: date,
        start: s.start_time,
        end: s.end_time,
        bookingType: 'block',
        reason: s.reason || 'Bloqueado'
      }))
    ]
  };
}

/* ---------- Stream SSE en tiempo real ---------- */
router.get('/events', eventsHandler);

router.get('/bootstrap', (_req, res) => {
  const settings = getAllSettings();
  if (!settings.bookingRules) settings.bookingRules = DEFAULT_RULES;
  const today = new Date().toISOString().slice(0, 10);

  const spaces = db
    .prepare('SELECT * FROM spaces WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all()
    .map((raw) => {
      const sp = parseSpace(raw);
      const rules = resolveSpaceTimeRules(sp, settings.bookingRules);
      const todayAvail = computeDayAvailability(sp, today, rules, {
        bookingType: sp.price_hour > 0 ? 'hourly' : sp.price_day > 0 ? 'daily' : 'monthly'
      });
      return {
        ...sp,
        live: {
          date: today,
          isDayOpen: todayAvail.isDayOpen,
          dayStatus: todayAvail.dayStatus,
          totalUnits: todayAvail.totalUnits,
          availableUnitsCount: todayAvail.availableUnitsCount,
          freeSlotsCount: todayAvail.freeSlotsCount,
          totalSlotsCount: todayAvail.totalSlotsCount,
          units: todayAvail.units
        }
      };
    });

  const plans = db
    .prepare('SELECT * FROM plans WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all()
    .map(parsePlan);
  const amenities = db
    .prepare('SELECT * FROM amenities WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();
  const testimonials = db
    .prepare('SELECT * FROM testimonials WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();
  const faqs = db
    .prepare('SELECT * FROM faqs WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();

  res.json({ settings, spaces, plans, amenities, testimonials, faqs });
});

/* ---------- Calendario mensual en tiempo real ---------- */
router.get('/spaces/:id/calendar', (req, res) => {
  const spaceId = Number(req.params.id);
  const month = String(req.query.month || new Date().toISOString().slice(0, 7)).trim();
  if (!spaceId || !/^\d{4}-\d{2}$/.test(month)) {
    return res.status(400).json({ error: 'Parámetros de calendario inválidos (YYYY-MM).' });
  }

  const rawSpace = db.prepare('SELECT * FROM spaces WHERE id = ? AND is_active = 1').get(spaceId);
  if (!rawSpace) return res.status(404).json({ error: 'Espacio no encontrado.' });
  const space = parseSpace(rawSpace);

  const settings = getAllSettings();
  const rules = resolveSpaceTimeRules(space, settings.bookingRules);

  const [year, mon] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const today = new Date().toISOString().slice(0, 10);

  const days = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${month}-${String(d).padStart(2, '0')}`;
    if (dateStr < today) {
      days.push({
        date: dateStr,
        dayStatus: 'past',
        freeSlotsCount: 0,
        totalSlotsCount: 0,
        availableUnitsCount: 0,
        totalUnits: rules.simultaneousUnits
      });
      continue;
    }
    const summary = computeDayAvailability(space, dateStr, rules);
    days.push({
      date: dateStr,
      dayStatus: summary.dayStatus,
      freeSlotsCount: summary.freeSlotsCount,
      totalSlotsCount: summary.totalSlotsCount,
      availableUnitsCount: summary.availableUnitsCount,
      totalUnits: summary.totalUnits
    });
  }

  res.json({
    spaceId,
    month,
    rules,
    days,
    serverTimestamp: new Date().toISOString()
  });
});

/* ---------- Disponibilidad horaria y por puesto en tiempo real ---------- */
router.get('/spaces/:id/availability', (req, res) => {
  const spaceId = Number(req.params.id);
  const date = String(req.query.date || '').trim();
  if (!spaceId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Debe indicar un espacio válido y una fecha YYYY-MM-DD.' });
  }

  const rawSpace = db.prepare('SELECT * FROM spaces WHERE id = ? AND is_active = 1').get(spaceId);
  if (!rawSpace) {
    return res.status(404).json({ error: 'Espacio no encontrado.' });
  }
  const space = parseSpace(rawSpace);

  const settings = getAllSettings();
  const rules = resolveSpaceTimeRules(space, settings.bookingRules);
  const availability = computeDayAvailability(space, date, rules, {
    bookingType: req.query.booking_type,
    durationUnits: req.query.duration_units,
    startTime: req.query.start_time,
    durationMinutes: req.query.duration_minutes
  });

  res.json({
    ...availability,
    serverTimestamp: new Date().toISOString()
  });
});

/* ---------- Crear reserva con validación de puesto/unidad y horario en tiempo real ---------- */
router.post('/bookings', optionalUser, (req, res) => {
  const {
    space_id,
    plan_id,
    unit_number,
    customer_name,
    customer_email,
    customer_phone = '',
    company_name = '',
    booking_type = 'daily',
    booking_date,
    start_time = '09:00',
    duration_minutes,
    duration_units = 1,
    guests = 1,
    notes = ''
  } = req.body || {};

  if (!customer_name?.trim() || !customer_email?.trim() || !booking_date) {
    return res.status(400).json({ error: 'Nombre, email y fecha son obligatorios.' });
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(booking_date)) {
    return res.status(400).json({ error: 'Formato de fecha inválido.' });
  }

  const settings = getAllSettings();
  let totalPrice = 0;
  let resolvedSpaceId = null;
  let resolvedPlanId = null;
  let resolvedUnitNumber = Math.max(1, Number(unit_number) || 1);
  let resolvedStart = start_time;
  let resolvedEnd = '18:00';
  let resolvedEndDate = booking_date;
  let resolvedDurationMinutes = Number(duration_minutes) || 60;
  let resolvedUnits = Math.max(1, Number(duration_units) || 1);

  if (space_id) {
    const rawSpace = db.prepare('SELECT * FROM spaces WHERE id = ? AND is_active = 1').get(Number(space_id));
    if (!rawSpace) {
      return res.status(404).json({ error: 'El espacio seleccionado no está disponible.' });
    }
    const space = parseSpace(rawSpace);
    const rules = resolveSpaceTimeRules(space, settings.bookingRules);
    resolvedSpaceId = space.id;

    if (Number(guests) > space.capacity && space.category !== 'escritorio_flexible') {
      return res.status(400).json({ error: `La capacidad máxima de este espacio es de ${space.capacity} personas.` });
    }

    if (booking_type === 'hourly') {
      if (req.body.end_time && !duration_minutes) {
        resolvedDurationMinutes = toMinutes(req.body.end_time) - toMinutes(start_time);
      }

      if (resolvedDurationMinutes < rules.minDurationMinutes || resolvedDurationMinutes > rules.maxDurationMinutes) {
        return res.status(400).json({
          error: `La duración debe estar entre ${rules.minDurationMinutes} y ${rules.maxDurationMinutes} minutos.`
        });
      }

      const startMin = toMinutes(start_time);
      const endMin = startMin + resolvedDurationMinutes;
      const openMin = toMinutes(rules.openTime);
      const closeMin = toMinutes(rules.closeTime);

      if (startMin < openMin || endMin > closeMin) {
        return res.status(400).json({
          error: `El horario debe estar dentro del rango habilitado (${rules.openTime} a ${rules.closeTime}).`
        });
      }

      resolvedStart = fromMinutes(startMin);
      resolvedEnd = fromMinutes(endMin);
      resolvedEndDate = booking_date;

      const dayAvail = computeDayAvailability(space, booking_date, rules, {
        bookingType: 'hourly',
        startTime: resolvedStart,
        durationMinutes: resolvedDurationMinutes
      });

      if (!dayAvail.isDayOpen) {
        return res.status(409).json({ error: 'El espacio permanece cerrado en el día seleccionado.' });
      }

      const freeUnits = dayAvail.units.filter((u) => u.available);
      if (freeUnits.length === 0) {
        return res.status(409).json({
          error: 'No quedan puestos o unidades disponibles en ese horario. Elegí otra franja.'
        });
      }

      if (unit_number) {
        const chosen = freeUnits.find((u) => u.unitNumber === Number(unit_number));
        if (!chosen) {
          return res.status(409).json({ error: 'El puesto/unidad seleccionado acaba de ocuparse. Elegí otro disponible.' });
        }
        resolvedUnitNumber = chosen.unitNumber;
      } else {
        resolvedUnitNumber = freeUnits[0].unitNumber;
      }

      totalPrice = Number(((resolvedDurationMinutes / 60) * (space.price_hour || 0)).toFixed(2));
    } else if (booking_type === 'daily') {
      if (resolvedUnits < rules.minDays || resolvedUnits > rules.maxDays) {
        return res.status(400).json({
          error: `La cantidad de días debe estar entre ${rules.minDays} y ${rules.maxDays}.`
        });
      }

      resolvedStart = rules.openTime;
      resolvedEnd = rules.closeTime;
      resolvedEndDate = addDaysIso(booking_date, resolvedUnits - 1);
      resolvedDurationMinutes = (toMinutes(rules.closeTime) - toMinutes(rules.openTime)) * resolvedUnits;

      const dayAvail = computeDayAvailability(space, booking_date, rules, {
        bookingType: 'daily',
        durationUnits: resolvedUnits
      });

      if (!dayAvail.isDayOpen) {
        return res.status(409).json({ error: `El día ${booking_date} el coworking permanece cerrado.` });
      }

      const freeUnits = dayAvail.units.filter((u) => u.available);
      if (freeUnits.length === 0) {
        return res.status(409).json({ error: 'No hay puestos/unidades libres para todo ese rango de días.' });
      }

      if (unit_number) {
        const chosen = freeUnits.find((u) => u.unitNumber === Number(unit_number));
        if (!chosen) {
          return res.status(409).json({ error: 'El puesto seleccionado no está libre en esas fechas.' });
        }
        resolvedUnitNumber = chosen.unitNumber;
      } else {
        resolvedUnitNumber = freeUnits[0].unitNumber;
      }

      totalPrice = Number((resolvedUnits * (space.price_day || 0)).toFixed(2));
    } else if (booking_type === 'monthly') {
      if (resolvedUnits < rules.minMonths || resolvedUnits > rules.maxMonths) {
        return res.status(400).json({
          error: `La cantidad de meses debe estar entre ${rules.minMonths} y ${rules.maxMonths}.`
        });
      }
      resolvedStart = rules.openTime;
      resolvedEnd = rules.closeTime;
      resolvedEndDate = addDaysIso(booking_date, resolvedUnits * 30);

      const dayAvail = computeDayAvailability(space, booking_date, rules, {
        bookingType: 'monthly',
        durationUnits: resolvedUnits
      });

      const freeUnits = dayAvail.units.filter((u) => u.available);
      if (freeUnits.length === 0) {
        return res.status(409).json({ error: 'Todas las unidades de este espacio están ocupadas en ese período.' });
      }

      if (unit_number) {
        const chosen = freeUnits.find((u) => u.unitNumber === Number(unit_number));
        if (!chosen) {
          return res.status(409).json({ error: 'La unidad seleccionada ya está reservada en ese período.' });
        }
        resolvedUnitNumber = chosen.unitNumber;
      } else {
        resolvedUnitNumber = freeUnits[0].unitNumber;
      }

      totalPrice = Number((resolvedUnits * (space.price_month || 0)).toFixed(2));
    }
  }

  if (plan_id) {
    const plan = db.prepare('SELECT * FROM plans WHERE id = ? AND is_active = 1').get(Number(plan_id));
    if (!plan) {
      return res.status(404).json({ error: 'El plan seleccionado no existe.' });
    }
    resolvedPlanId = plan.id;
    totalPrice = Number(((plan.price || 0) * resolvedUnits).toFixed(2));
  }

  if (!resolvedSpaceId && !resolvedPlanId) {
    return res.status(400).json({ error: 'Debe seleccionar un espacio o plan.' });
  }

  const refCode = `CW-${Math.floor(1000 + Math.random() * 9000)}-${Date.now().toString().slice(-3)}`;

  let resolvedUserId = req.user?.id || null;
  if (!resolvedUserId && customer_email) {
    const matchedUser = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(customer_email.trim().toLowerCase());
    if (matchedUser) resolvedUserId = matchedUser.id;
  }

  const info = db
    .prepare(
      `INSERT INTO bookings (
        reference_code, user_id, space_id, plan_id, unit_number, customer_name, customer_email, customer_phone,
        company_name, booking_type, booking_date, end_date, start_time, end_time,
        duration_minutes, duration_units, guests, total_price, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    )
    .run(
      refCode,
      resolvedUserId,
      resolvedSpaceId,
      resolvedPlanId,
      resolvedUnitNumber,
      customer_name.trim(),
      customer_email.trim(),
      customer_phone.trim(),
      company_name.trim(),
      booking_type,
      booking_date,
      resolvedEndDate,
      resolvedStart,
      resolvedEnd,
      resolvedDurationMinutes,
      resolvedUnits,
      Math.max(1, Number(guests) || 1),
      totalPrice,
      notes.trim()
    );

  const created = db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid);

  broadcastEvent('calendar_updated', {
    action: 'booking_created',
    spaceId: resolvedSpaceId,
    unitNumber: resolvedUnitNumber,
    date: booking_date
  });

  res.status(201).json({ booking: created });
});

router.post('/inquiries', (req, res) => {
  const { name, email, phone = '', interest = 'Visita guiada', preferred_date = '', message = '' } = req.body || {};
  if (!name?.trim() || !email?.trim()) {
    return res.status(400).json({ error: 'Nombre y email son obligatorios.' });
  }

  const info = db
    .prepare(
      `INSERT INTO inquiries (name, email, phone, interest, preferred_date, message)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(name.trim(), email.trim(), phone.trim(), interest.trim(), preferred_date.trim(), message.trim());

  const inquiry = db.prepare('SELECT * FROM inquiries WHERE id = ?').get(info.lastInsertRowid);
  broadcastEvent('inquiry_created', { id: inquiry.id });
  res.status(201).json({ inquiry });
});

export default router;
