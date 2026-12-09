import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { db, getAllSettings } from '../db.js';
import { optionalUser, signReceiptPreviewToken } from '../auth.js';
import { broadcastEvent, eventsHandler } from '../realtime.js';
import { sendBookingConfirmationEmail } from '../mailer.js';
import {
  createRateLimiter,
  sanitizeImageExtension,
  validateImageMagicBytes
} from '../security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const privateReceiptsDir = path.resolve(__dirname, '../../private_receipts');
fs.mkdirSync(privateReceiptsDir, { recursive: true });

const receiptUploadLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Demasiados comprobantes subidos desde esta IP. Esperá unos minutos.'
});

const publicActionLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Demasiadas solicitudes en poco tiempo. Esperá unos minutos.'
});

const ALLOWED_RECEIPT_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

const receiptStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, privateReceiptsDir),
  filename: (_req, file, cb) => {
    const ext = sanitizeImageExtension(file.originalname, file.mimetype);
    const base = path
      .basename(file.originalname, path.extname(file.originalname))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 32);
    cb(null, `receipt-${Date.now()}-${base || 'comprobante'}${ext}`);
  }
});

const uploadReceipt = multer({
  storage: receiptStorage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_RECEIPT_MIMES.has(file.mimetype)) {
      return cb(new Error('El comprobante debe ser una foto JPG, PNG, WEBP o AVIF.'));
    }
    cb(null, true);
  }
});

const router = express.Router();

const LOCAL_TZ = process.env.COWORKING_TZ || 'America/Montevideo';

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

function getLocalNow() {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: LOCAL_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(new Date());
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    const h = Number(map.hour) === 24 ? 0 : Number(map.hour);
    const m = Number(map.minute) || 0;
    return {
      today: `${map.year}-${map.month}-${map.day}`,
      nowMinutes: h * 60 + m
    };
  } catch {
    const now = new Date();
    const y = now.getFullYear();
    const mo = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return {
      today: `${y}-${mo}-${d}`,
      nowMinutes: now.getHours() * 60 + now.getMinutes()
    };
  }
}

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

function mapBookingsToUnits(overlappingBookings, totalUnits) {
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

  return unitAssignments;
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

  const unitAssignments = mapBookingsToUnits(overlappingBookings, totalUnits);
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
        statusText: 'Disponible',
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
  const { today, nowMinutes } = getLocalNow();
  const isPastDate = date < today;
  const isToday = date === today;
  const dow = dayOfWeekIso(date);
  const isDayOpen = !isPastDate && rules.openDays.includes(dow);

  const openMin = toMinutes(rules.openTime);
  const closeMin = toMinutes(rules.closeTime);
  const interval = rules.slotIntervalMinutes;
  const buffer = rules.bufferMinutes;
  const totalUnits = rules.simultaneousUnits;
  const requestedUnit = Number(queryOpts.unitNumber) || 0;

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

    if (isPastDate) {
      slots.push({
        start: fromMinutes(startMin),
        end: fromMinutes(endMin),
        startMin,
        endMin,
        available: false,
        freeUnitNumbers: [],
        remainingUnits: 0,
        totalUnits,
        maxDurationMinutes: 0,
        reason: 'Fecha pasada'
      });
      continue;
    }

    if (!isDayOpen) {
      slots.push({
        start: fromMinutes(startMin),
        end: fromMinutes(endMin),
        startMin,
        endMin,
        available: false,
        freeUnitNumbers: [],
        remainingUnits: 0,
        totalUnits,
        maxDurationMinutes: 0,
        reason: 'Cerrado'
      });
      continue;
    }

    if (isToday && startMin < nowMinutes) {
      slots.push({
        start: fromMinutes(startMin),
        end: fromMinutes(endMin),
        startMin,
        endMin,
        available: false,
        freeUnitNumbers: [],
        remainingUnits: 0,
        totalUnits,
        maxDurationMinutes: 0,
        reason: 'Horario pasado'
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
        freeUnitNumbers: [],
        remainingUnits: 0,
        totalUnits,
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

    const assignedMap = mapBookingsToUnits(overlappingBookings, totalUnits);
    const freeUnitNumbers = [];
    for (let u = 1; u <= totalUnits; u++) {
      if (!assignedMap.has(u)) freeUnitNumbers.push(u);
    }

    const available = requestedUnit >= 1 && requestedUnit <= totalUnits
      ? freeUnitNumbers.includes(requestedUnit)
      : freeUnitNumbers.length > 0;

    slots.push({
      start: fromMinutes(startMin),
      end: fromMinutes(endMin),
      startMin,
      endMin,
      available,
      freeUnitNumbers,
      remainingUnits: freeUnitNumbers.length,
      totalUnits,
      reason: available ? null : 'Reservado'
    });
  }

  // Calcular maxDurationMinutes garantizando que una MISMA unidad física permanezca libre todo el rango
  for (let i = 0; i < slots.length; i++) {
    if (!slots[i].available) {
      slots[i].maxDurationMinutes = 0;
      continue;
    }

    const candidateUnits = requestedUnit >= 1 && requestedUnit <= totalUnits
      ? [requestedUnit]
      : slots[i].freeUnitNumbers;

    let bestContiguous = 0;
    for (const u of candidateUnits) {
      let contiguousForUnit = 0;
      for (let j = i; j < slots.length; j++) {
        if (slots[j].freeUnitNumbers.includes(u)) {
          contiguousForUnit += interval;
        } else {
          break;
        }
      }
      if (contiguousForUnit > bestContiguous) bestContiguous = contiguousForUnit;
    }

    slots[i].maxDurationMinutes = Math.min(rules.maxDurationMinutes, bestContiguous);
    if (slots[i].maxDurationMinutes < rules.minDurationMinutes) {
      slots[i].available = false;
      slots[i].reason = 'Franja menor al mínimo';
    }
  }

  // Limpiar campo interno antes de devolver slots al cliente
  const publicSlots = slots.map(({ freeUnitNumbers, ...rest }) => rest);

  // Calcular disponibilidad por unidad física para el rango solicitado
  const reqType = queryOpts.bookingType || (space.price_hour > 0 ? 'hourly' : space.price_day > 0 ? 'daily' : 'monthly');
  const reqUnitsCount = Math.max(1, Number(queryOpts.durationUnits) || 1);
  let rangeEndDate = date;
  let checkStartMin = openMin;
  let checkEndMin = closeMin;

  if (reqType === 'hourly') {
    const firstFreeSlot = slots.find((s) => s.available);
    checkStartMin = queryOpts.startTime
      ? toMinutes(queryOpts.startTime)
      : (firstFreeSlot ? firstFreeSlot.startMin : openMin);
    const durMin = Number(queryOpts.durationMinutes) || rules.minDurationMinutes || 60;
    checkEndMin = checkStartMin + durMin;
  } else if (reqType === 'daily') {
    rangeEndDate = addDaysIso(date, reqUnitsCount - 1);
  } else if (reqType === 'monthly') {
    rangeEndDate = addDaysIso(date, reqUnitsCount * 30);
  }

  const unitBreakdown = computeUnitsForRange(space, rules, date, rangeEndDate, checkStartMin, checkEndMin);

  const freeSlotsCount = publicSlots.filter((s) => s.available).length;
  const totalSlotsCount = publicSlots.length;

  // Para estado del día: en modo hourly / calendario, el día solo está 'full' si NO queda ningún slot libre
  let dayStatus = 'available';
  if (isPastDate) {
    dayStatus = 'past';
  } else if (!isDayOpen) {
    dayStatus = 'closed';
  } else if (reqType === 'daily' || reqType === 'monthly') {
    if (unitBreakdown.availableUnitsCount === 0) dayStatus = 'full';
    else if (unitBreakdown.availableUnitsCount < unitBreakdown.totalUnits) dayStatus = 'partial';
  } else {
    if (freeSlotsCount === 0) dayStatus = 'full';
    else if (freeSlotsCount < totalSlotsCount || unitBreakdown.availableUnitsCount < unitBreakdown.totalUnits) dayStatus = 'partial';
  }

  return {
    spaceId: space.id,
    date,
    rangeEndDate,
    isDayOpen,
    dayStatus,
    dayAvailable: isDayOpen && (reqType === 'hourly' ? freeSlotsCount > 0 : unitBreakdown.availableUnitsCount > 0),
    freeSlotsCount,
    totalSlotsCount,
    totalUnits: unitBreakdown.totalUnits,
    availableUnitsCount: unitBreakdown.availableUnitsCount,
    occupiedUnitsCount: unitBreakdown.occupiedUnitsCount,
    units: unitBreakdown.units,
    rules,
    slots: publicSlots,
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
  if (settings.paymentSettings) {
    const { adminNotificationEmail: _hidden, ...publicPaymentSettings } = settings.paymentSettings;
    settings.paymentSettings = publicPaymentSettings;
  }
  const { today } = getLocalNow();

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
  const { today } = getLocalNow();
  const month = String(req.query.month || today.slice(0, 7)).trim();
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
    const summary = computeDayAvailability(space, dateStr, rules, { bookingType: 'hourly' });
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
    durationMinutes: req.query.duration_minutes,
    unitNumber: req.query.unit_number
  });

  res.json({
    ...availability,
    serverTimestamp: new Date().toISOString()
  });
});

/* ---------- Subir foto de comprobante de transferencia (almacenamiento privado) ---------- */
router.post('/receipts', receiptUploadLimiter, (req, res) => {
  uploadReceipt.single('file')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'No se pudo subir el comprobante.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Debe adjuntar una imagen del comprobante.' });
    }
    if (!validateImageMagicBytes(req.file.path)) {
      try {
        fs.unlinkSync(req.file.path);
      } catch {
        // ignore
      }
      return res.status(400).json({ error: 'El archivo no es una imagen válida (JPG, PNG, WEBP o AVIF).' });
    }
    const url = `/api/receipts/${req.file.filename}`;
    const rt = signReceiptPreviewToken(req.file.filename);
    res.status(201).json({ url, previewUrl: `${url}?rt=${encodeURIComponent(rt)}` });
  });
});

/* ---------- Crear reserva con validación atómica de puesto/unidad y horario ---------- */
router.post('/bookings', publicActionLimiter, optionalUser, async (req, res) => {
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
    notes = '',
    payment_method = 'online',
    payment_receipt_url = ''
  } = req.body || {};

  if (!customer_name?.trim() || !customer_email?.trim() || !booking_date) {
    return res.status(400).json({ error: 'Nombre, email y fecha son obligatorios.' });
  }

  const normalizedPaymentMethod = payment_method === 'transfer' ? 'transfer' : 'online';
  const cleanReceiptUrl = typeof payment_receipt_url === 'string' ? payment_receipt_url.trim().split('?')[0] : '';

  if (normalizedPaymentMethod === 'transfer') {
    const validReceipt =
      /^\/api\/receipts\/receipt-[0-9]+-[a-z0-9-]+\.(jpg|jpeg|png|webp|avif)$/.test(cleanReceiptUrl) ||
      /^\/uploads\/receipt-[0-9]+-[a-z0-9-]+\.(jpg|jpeg|png|webp|avif)$/.test(cleanReceiptUrl);
    if (!validReceipt) {
      return res.status(400).json({ error: 'Debés subir la foto del comprobante de transferencia para completar la reserva.' });
    }
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(booking_date)) {
    return res.status(400).json({ error: 'Formato de fecha inválido.' });
  }

  const { today, nowMinutes } = getLocalNow();
  if (booking_date < today) {
    return res.status(400).json({ error: 'No se pueden realizar reservas en fechas pasadas.' });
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

  db.exec('BEGIN IMMEDIATE');
  try {
    if (space_id) {
      const rawSpace = db.prepare('SELECT * FROM spaces WHERE id = ? AND is_active = 1').get(Number(space_id));
      if (!rawSpace) {
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'El espacio seleccionado no está disponible.' });
      }
      const space = parseSpace(rawSpace);
      const rules = resolveSpaceTimeRules(space, settings.bookingRules);
      resolvedSpaceId = space.id;

      if (Number(guests) > space.capacity && space.category !== 'escritorio_flexible') {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: `La capacidad máxima de este espacio es de ${space.capacity} personas.` });
      }

      if (booking_type === 'hourly') {
        if (req.body.end_time && !duration_minutes) {
          resolvedDurationMinutes = toMinutes(req.body.end_time) - toMinutes(start_time);
        }

        if (resolvedDurationMinutes < rules.minDurationMinutes || resolvedDurationMinutes > rules.maxDurationMinutes) {
          db.exec('ROLLBACK');
          return res.status(400).json({
            error: `La duración debe estar entre ${rules.minDurationMinutes} y ${rules.maxDurationMinutes} minutos.`
          });
        }

        const startMin = toMinutes(start_time);
        const endMin = startMin + resolvedDurationMinutes;
        const openMin = toMinutes(rules.openTime);
        const closeMin = toMinutes(rules.closeTime);

        if (startMin < openMin || endMin > closeMin) {
          db.exec('ROLLBACK');
          return res.status(400).json({
            error: `El horario debe estar dentro del rango habilitado (${rules.openTime} a ${rules.closeTime}).`
          });
        }

        if (booking_date === today && startMin < nowMinutes) {
          db.exec('ROLLBACK');
          return res.status(400).json({
            error: 'El horario seleccionado ya pasó. Elegí un horario posterior.'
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
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'El espacio permanece cerrado en el día seleccionado.' });
        }

        const freeUnits = dayAvail.units.filter((u) => u.available);
        if (freeUnits.length === 0) {
          db.exec('ROLLBACK');
          return res.status(409).json({
            error: 'No quedan puestos o unidades disponibles en ese horario. Elegí otra franja.'
          });
        }

        if (unit_number) {
          const chosen = freeUnits.find((u) => u.unitNumber === Number(unit_number));
          if (!chosen) {
            db.exec('ROLLBACK');
            return res.status(409).json({ error: 'El puesto/unidad seleccionado acaba de ocuparse. Elegí otro disponible.' });
          }
          resolvedUnitNumber = chosen.unitNumber;
        } else {
          resolvedUnitNumber = freeUnits[0].unitNumber;
        }

        totalPrice = Number(((resolvedDurationMinutes / 60) * (space.price_hour || 0)).toFixed(2));
      } else if (booking_type === 'daily') {
        if (resolvedUnits < rules.minDays || resolvedUnits > rules.maxDays) {
          db.exec('ROLLBACK');
          return res.status(400).json({
            error: `La cantidad de días debe estar entre ${rules.minDays} y ${rules.maxDays}.`
          });
        }

        resolvedStart = rules.openTime;
        resolvedEnd = rules.closeTime;
        resolvedEndDate = addDaysIso(booking_date, resolvedUnits - 1);
        resolvedDurationMinutes = (toMinutes(rules.closeTime) - toMinutes(rules.openTime)) * resolvedUnits;

        // Validar que todos los días del rango estén abiertos
        for (let d = 0; d < resolvedUnits; d++) {
          const checkDate = addDaysIso(booking_date, d);
          if (!rules.openDays.includes(dayOfWeekIso(checkDate))) {
            db.exec('ROLLBACK');
            return res.status(409).json({ error: `El día ${checkDate} el coworking permanece cerrado.` });
          }
        }

        const dayAvail = computeDayAvailability(space, booking_date, rules, {
          bookingType: 'daily',
          durationUnits: resolvedUnits
        });

        const freeUnits = dayAvail.units.filter((u) => u.available);
        if (freeUnits.length === 0) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'No hay puestos/unidades libres para todo ese rango de días.' });
        }

        if (unit_number) {
          const chosen = freeUnits.find((u) => u.unitNumber === Number(unit_number));
          if (!chosen) {
            db.exec('ROLLBACK');
            return res.status(409).json({ error: 'El puesto seleccionado no está libre en esas fechas.' });
          }
          resolvedUnitNumber = chosen.unitNumber;
        } else {
          resolvedUnitNumber = freeUnits[0].unitNumber;
        }

        totalPrice = Number((resolvedUnits * (space.price_day || 0)).toFixed(2));
      } else if (booking_type === 'monthly') {
        if (resolvedUnits < rules.minMonths || resolvedUnits > rules.maxMonths) {
          db.exec('ROLLBACK');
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
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'Todas las unidades de este espacio están ocupadas en ese período.' });
        }

        if (unit_number) {
          const chosen = freeUnits.find((u) => u.unitNumber === Number(unit_number));
          if (!chosen) {
            db.exec('ROLLBACK');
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
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'El plan seleccionado no existe.' });
      }
      resolvedPlanId = plan.id;
      // Solo usar el precio del plan si la modalidad coincide (no cuando el usuario eligió por hora en un espacio)
      if (!resolvedSpaceId || booking_type !== 'hourly') {
        totalPrice = Number(((plan.price || 0) * resolvedUnits).toFixed(2));
      }
    }

    if (!resolvedSpaceId && !resolvedPlanId) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Debe seleccionar un espacio o plan.' });
    }

    const refCode = `CW-${Math.floor(1000 + Math.random() * 9000)}-${Date.now().toString().slice(-3)}`;

    let resolvedUserId = req.user?.id || null;
    if (!resolvedUserId && customer_email) {
      const matchedUser = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(customer_email.trim().toLowerCase());
      if (matchedUser) resolvedUserId = matchedUser.id;
    }

    const bookingStatus = normalizedPaymentMethod === 'online' ? 'confirmed' : 'pending';
    const paymentStatus = normalizedPaymentMethod === 'online' ? 'paid' : 'pending_review';
    const paymentRef =
      normalizedPaymentMethod === 'online'
        ? `PAY-${Math.floor(100000 + Math.random() * 900000)}`
        : `TRF-${Date.now().toString().slice(-6)}`;

    const info = db
      .prepare(
        `INSERT INTO bookings (
          reference_code, user_id, space_id, plan_id, unit_number, customer_name, customer_email, customer_phone,
          company_name, booking_type, booking_date, end_date, start_time, end_time,
          duration_minutes, duration_units, guests, total_price, status, notes,
          payment_method, payment_status, payment_reference, payment_receipt_url, confirmation_email_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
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
        bookingStatus,
        notes.trim(),
        normalizedPaymentMethod,
        paymentStatus,
        paymentRef,
        normalizedPaymentMethod === 'transfer' ? cleanReceiptUrl : ''
      );

    const created = db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid);
    const spaceForEmail = resolvedSpaceId ? db.prepare('SELECT * FROM spaces WHERE id = ?').get(resolvedSpaceId) : null;
    db.exec('COMMIT');

    let emailResult = { sent: false, status: 'pending', from: 'info@agenxu.com' };
    try {
      emailResult = await sendBookingConfirmationEmail(created, spaceForEmail, settings, 'created');
      db.prepare('UPDATE bookings SET confirmation_email_status = ? WHERE id = ?').run(emailResult.status, created.id);
      created.confirmation_email_status = emailResult.status;
    } catch {
      // no bloquear la reserva si falla el correo
    }

    broadcastEvent('calendar_updated', {
      action: 'booking_created',
      spaceId: resolvedSpaceId,
      unitNumber: resolvedUnitNumber,
      date: booking_date
    });

    res.status(201).json({ booking: created, email: emailResult });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    res.status(500).json({ error: err.message || 'No se pudo registrar la reserva.' });
  }
});

router.post('/inquiries', publicActionLimiter, (req, res) => {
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
