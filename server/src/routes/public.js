import express from 'express';
import { db, getAllSettings } from '../db.js';

const router = express.Router();

function parseSpace(row) {
  if (!row) return null;
  return {
    ...row,
    amenities: safeJson(row.amenities_json, []),
    images: safeJson(row.images_json, []),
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

function safeJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function toMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + (m || 0);
}

function timesOverlap(aStart, aEnd, bStart, bEnd) {
  return toMinutes(aStart) < toMinutes(bEnd) && toMinutes(bStart) < toMinutes(aEnd);
}

router.get('/bootstrap', (_req, res) => {
  const settings = getAllSettings();
  const spaces = db
    .prepare('SELECT * FROM spaces WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all()
    .map(parseSpace);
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

router.get('/spaces/:id/availability', (req, res) => {
  const spaceId = Number(req.params.id);
  const date = String(req.query.date || '').trim();
  if (!spaceId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Debe indicar un espacio válido y una fecha YYYY-MM-DD.' });
  }

  const space = db.prepare('SELECT * FROM spaces WHERE id = ? AND is_active = 1').get(spaceId);
  if (!space) {
    return res.status(404).json({ error: 'Espacio no encontrado.' });
  }

  const existingBookings = db
    .prepare(
      `SELECT start_time, end_time, booking_type, status
       FROM bookings
       WHERE space_id = ? AND booking_date = ? AND status IN ('pending', 'confirmed')`
    )
    .all(spaceId, date);

  const blockedSlots = db
    .prepare(
      `SELECT start_time, end_time, reason
       FROM blocked_slots
       WHERE space_id = ? AND block_date = ?`
    )
    .all(spaceId, date);

  const occupied = [
    ...existingBookings.map((b) => ({ start: b.start_time, end: b.end_time, reason: 'Reservado' })),
    ...blockedSlots.map((s) => ({ start: s.start_time, end: s.end_time, reason: s.reason || 'Bloqueado' }))
  ];

  // Franjas horarias estándar de 08:00 a 20:00
  const slots = [];
  for (let h = 8; h < 20; h++) {
    const start = `${String(h).padStart(2, '0')}:00`;
    const end = `${String(h + 1).padStart(2, '0')}:00`;
    const conflict = occupied.find((o) => timesOverlap(start, end, o.start, o.end));
    slots.push({
      start,
      end,
      available: !conflict,
      reason: conflict ? conflict.reason : null
    });
  }

  res.json({
    spaceId,
    date,
    dayAvailable: occupied.length === 0,
    slots,
    occupied
  });
});

router.post('/bookings', (req, res) => {
  const {
    space_id,
    plan_id,
    customer_name,
    customer_email,
    customer_phone = '',
    company_name = '',
    booking_type = 'daily',
    booking_date,
    start_time = '09:00',
    end_time = '18:00',
    guests = 1,
    notes = ''
  } = req.body || {};

  if (!customer_name?.trim() || !customer_email?.trim() || !booking_date) {
    return res.status(400).json({ error: 'Nombre, email y fecha son obligatorios.' });
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(booking_date)) {
    return res.status(400).json({ error: 'Formato de fecha inválido.' });
  }

  let totalPrice = 0;
  let resolvedSpaceId = null;
  let resolvedPlanId = null;

  if (space_id) {
    const space = db.prepare('SELECT * FROM spaces WHERE id = ? AND is_active = 1').get(Number(space_id));
    if (!space) {
      return res.status(404).json({ error: 'El espacio seleccionado no está disponible.' });
    }
    resolvedSpaceId = space.id;

    if (Number(guests) > space.capacity && space.category !== 'escritorio_flexible') {
      return res.status(400).json({ error: `La capacidad máxima de este espacio es de ${space.capacity} personas.` });
    }

    // Validar superposición horaria si es por hora o día (excepto mesas abiertas con múltiples puestos o solicitudes mensuales)
    if (booking_type === 'hourly' || booking_type === 'daily') {
      const checkStart = booking_type === 'daily' ? '08:00' : start_time;
      const checkEnd = booking_type === 'daily' ? '20:00' : end_time;

      if (toMinutes(checkEnd) <= toMinutes(checkStart)) {
        return res.status(400).json({ error: 'La hora de finalización debe ser posterior al inicio.' });
      }

      const blocked = db
        .prepare('SELECT start_time, end_time FROM blocked_slots WHERE space_id = ? AND block_date = ?')
        .all(space.id, booking_date);

      if (blocked.some((b) => timesOverlap(checkStart, checkEnd, b.start_time, b.end_time))) {
        return res.status(409).json({ error: 'La fecha u horario seleccionado está bloqueado por administración.' });
      }

      if (space.category !== 'escritorio_flexible') {
        const overlaps = db
          .prepare(
            `SELECT start_time, end_time FROM bookings
             WHERE space_id = ? AND booking_date = ? AND status IN ('pending', 'confirmed')`
          )
          .all(space.id, booking_date);

        if (overlaps.some((b) => timesOverlap(checkStart, checkEnd, b.start_time, b.end_time))) {
          return res.status(409).json({ error: 'Ese horario ya está reservado. Por favor elegí otra franja.' });
        }
      }

      if (booking_type === 'hourly') {
        const hours = Math.max(1, (toMinutes(checkEnd) - toMinutes(checkStart)) / 60);
        totalPrice = Number((hours * (space.price_hour || 0)).toFixed(2));
      } else {
        totalPrice = Number((space.price_day || 0).toFixed(2));
      }
    } else if (booking_type === 'monthly') {
      totalPrice = Number((space.price_month || 0).toFixed(2));
    }
  } else if (plan_id) {
    const plan = db.prepare('SELECT * FROM plans WHERE id = ? AND is_active = 1').get(Number(plan_id));
    if (!plan) {
      return res.status(404).json({ error: 'El plan seleccionado no existe.' });
    }
    resolvedPlanId = plan.id;
    totalPrice = Number(plan.price || 0);
  } else {
    return res.status(400).json({ error: 'Debe seleccionar un espacio o plan.' });
  }

  const refCode = `AM-${Math.floor(1000 + Math.random() * 9000)}-${Date.now().toString().slice(-3)}`;

  const info = db
    .prepare(
      `INSERT INTO bookings (
        reference_code, space_id, plan_id, customer_name, customer_email, customer_phone,
        company_name, booking_type, booking_date, start_time, end_time, guests, total_price, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    )
    .run(
      refCode,
      resolvedSpaceId,
      resolvedPlanId,
      customer_name.trim(),
      customer_email.trim(),
      customer_phone.trim(),
      company_name.trim(),
      booking_type,
      booking_date,
      booking_type === 'daily' ? '08:00' : start_time,
      booking_type === 'daily' ? '20:00' : end_time,
      Math.max(1, Number(guests) || 1),
      totalPrice,
      notes.trim()
    );

  const created = db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid);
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
  res.status(201).json({ inquiry });
});

export default router;
