import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { db, getAllSettings } from '../db.js';
import { hashPassword, requireAdmin, signToken, verifyPassword } from '../auth.js';
import { broadcastEvent } from '../realtime.js';
import { sendBookingConfirmationEmail, sendTestNotificationEmail } from '../mailer.js';
import {
  createRateLimiter,
  passwordVersion,
  sanitizeImageExtension,
  validateImageMagicBytes
} from '../security.js';

const adminLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 12,
  message: 'Demasiados intentos de ingreso. Esperá unos minutos antes de volver a intentar.'
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.resolve(__dirname, '../../uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = sanitizeImageExtension(file.originalname, file.mimetype);
    const base = path
      .basename(file.originalname, path.extname(file.originalname))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 40);
    cb(null, `${Date.now()}-${base || 'img'}${ext}`);
  }
});

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
      return cb(new Error('Solo se permiten imágenes JPG, PNG, WEBP o AVIF.'));
    }
    cb(null, true);
  }
});

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

const router = express.Router();

function slugify(text) {
  return (
    String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `espacio-${Date.now()}`
  );
}

function safeJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function parseSpaceRow(r) {
  return {
    ...r,
    amenities: safeJson(r.amenities_json, []),
    images: safeJson(r.images_json, []),
    custom_durations: safeJson(r.custom_durations_json, []),
    is_featured: Boolean(r.is_featured),
    is_active: Boolean(r.is_active)
  };
}

/* ---------- Autenticación ---------- */

router.post('/login', adminLoginLimiter, (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Ingrese email y contraseña.' });
  }
  const admin = db.prepare('SELECT * FROM admins WHERE email = ?').get(email.trim().toLowerCase());
  if (!admin || !verifyPassword(password, admin.password_hash)) {
    return res.status(401).json({ error: 'Credenciales incorrectas.' });
  }

  const token = signToken({
    id: admin.id,
    email: admin.email,
    name: admin.name,
    role: 'admin',
    pwdv: passwordVersion(admin.password_hash)
  });
  res.json({
    token,
    admin: { id: admin.id, name: admin.name, email: admin.email }
  });
});

router.use(requireAdmin);

router.get('/me', (req, res) => {
  res.json({ admin: req.admin });
});

router.post('/test-email', async (req, res) => {
  try {
    const { to = '' } = req.body || {};
    const settings = getAllSettings();
    const result = await sendTestNotificationEmail(to, settings);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message || 'No se pudo enviar el correo de prueba.' });
  }
});

router.put('/password', (req, res) => {
  const { currentPassword, newPassword, name, email } = req.body || {};
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(req.admin.id);
  if (!admin) return res.status(404).json({ error: 'Administrador no encontrado.' });

  if (newPassword) {
    if (!currentPassword || !verifyPassword(currentPassword, admin.password_hash)) {
      return res.status(400).json({ error: 'La contraseña actual no coincide.' });
    }
    if (String(newPassword).length < 8) {
      return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 8 caracteres.' });
    }
  }

  const nextName = name?.trim() || admin.name;
  const nextEmail = email?.trim().toLowerCase() || admin.email;
  const nextHash = newPassword ? hashPassword(newPassword) : admin.password_hash;

  db.prepare('UPDATE admins SET name = ?, email = ?, password_hash = ? WHERE id = ?').run(
    nextName,
    nextEmail,
    nextHash,
    admin.id
  );

  const token = signToken({
    id: admin.id,
    email: nextEmail,
    name: nextName,
    role: 'admin',
    pwdv: passwordVersion(nextHash)
  });
  res.json({ admin: { id: admin.id, name: nextName, email: nextEmail }, token });
});

/* ---------- Dashboard completo ---------- */

router.get('/dashboard', (_req, res) => {
  const settings = getAllSettings();
  const spaces = db
    .prepare('SELECT * FROM spaces ORDER BY sort_order ASC, id ASC')
    .all()
    .map(parseSpaceRow);

  const plans = db
    .prepare('SELECT * FROM plans ORDER BY sort_order ASC, id ASC')
    .all()
    .map((r) => ({
      ...r,
      features: safeJson(r.features_json, []),
      is_highlighted: Boolean(r.is_highlighted),
      is_active: Boolean(r.is_active)
    }));

  const amenities = db.prepare('SELECT * FROM amenities ORDER BY sort_order ASC, id ASC').all();
  const testimonials = db.prepare('SELECT * FROM testimonials ORDER BY sort_order ASC, id ASC').all();
  const faqs = db.prepare('SELECT * FROM faqs ORDER BY sort_order ASC, id ASC').all();

  const bookings = db
    .prepare(
      `SELECT b.*, s.name as space_name, p.name as plan_name
       FROM bookings b
       LEFT JOIN spaces s ON s.id = b.space_id
       LEFT JOIN plans p ON p.id = b.plan_id
       ORDER BY b.booking_date DESC, b.id DESC`
    )
    .all();

  const blockedSlots = db
    .prepare(
      `SELECT bs.*, s.name as space_name
       FROM blocked_slots bs
       JOIN spaces s ON s.id = bs.space_id
       ORDER BY bs.block_date DESC, bs.id DESC`
    )
    .all();

  const inquiries = db.prepare('SELECT * FROM inquiries ORDER BY id DESC').all();

  const stats = {
    activeSpaces: spaces.filter((s) => s.is_active).length,
    pendingBookings: bookings.filter((b) => b.status === 'pending').length,
    confirmedBookings: bookings.filter((b) => b.status === 'confirmed').length,
    newInquiries: inquiries.filter((i) => i.status === 'new').length,
    confirmedRevenue: bookings
      .filter((b) => b.status === 'confirmed' || b.status === 'completed')
      .reduce((acc, b) => acc + Number(b.total_price || 0), 0)
  };

  res.json({
    stats,
    settings,
    spaces,
    plans,
    amenities,
    testimonials,
    faqs,
    bookings,
    blockedSlots,
    inquiries
  });
});

/* ---------- Subida de imágenes ---------- */

router.post('/upload', (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Error al subir la imagen.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No se recibió ninguna imagen.' });
    }
    if (!validateImageMagicBytes(req.file.path)) {
      try {
        fs.unlinkSync(req.file.path);
      } catch {
        // ignore
      }
      return res.status(400).json({ error: 'El archivo no es una imagen válida (JPG, PNG, WEBP o AVIF).' });
    }
    res.status(201).json({ url: `/uploads/${req.file.filename}` });
  });
});

/* ---------- Configuración CMS y Reglas de Tiempo ---------- */

router.put('/settings/:key', (req, res) => {
  const allowed = ['brand', 'hero', 'about', 'sections', 'footer', 'bookingRules', 'paymentSettings'];
  const { key } = req.params;
  if (!allowed.includes(key)) {
    return res.status(400).json({ error: 'Clave de configuración inválida.' });
  }
  db.prepare(
    `INSERT INTO site_settings (key, value_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
  ).run(key, JSON.stringify(req.body || {}));

  broadcastEvent('settings_updated', { key });
  if (key === 'bookingRules') {
    broadcastEvent('calendar_updated', { action: 'rules_updated' });
  }

  res.json({ key, value: req.body });
});

/* ---------- Espacios ---------- */

router.post('/spaces', (req, res) => {
  const b = req.body || {};
  if (!b.name?.trim()) return res.status(400).json({ error: 'El nombre del espacio es obligatorio.' });

  let slug = slugify(b.slug || b.name);
  const existing = db.prepare('SELECT id FROM spaces WHERE slug = ?').get(slug);
  if (existing) slug = `${slug}-${Date.now().toString().slice(-4)}`;

  const info = db
    .prepare(
      `INSERT INTO spaces (
        slug, name, category, short_description, description,
        capacity, area_sqm, floor_zone, price_hour, price_day, price_month,
        booking_mode, amenities_json, images_json,
        min_duration_minutes, max_duration_minutes, slot_interval_minutes, custom_durations_json, simultaneous_units,
        is_featured, is_active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      slug,
      b.name.trim(),
      b.category || 'escritorio_flexible',
      b.short_description || '',
      b.description || '',
      Number(b.capacity) || 1,
      Number(b.area_sqm) || 10,
      b.floor_zone || 'Planta 2',
      Number(b.price_hour) || 0,
      Number(b.price_day) || 0,
      Number(b.price_month) || 0,
      b.booking_mode || 'hybrid',
      JSON.stringify(Array.isArray(b.amenities) ? b.amenities : []),
      JSON.stringify(Array.isArray(b.images) ? b.images : []),
      Number(b.min_duration_minutes) || 0,
      Number(b.max_duration_minutes) || 0,
      Number(b.slot_interval_minutes) || 0,
      JSON.stringify(Array.isArray(b.custom_durations) ? b.custom_durations.map(Number).filter(Boolean) : []),
      Math.max(1, Number(b.simultaneous_units) || 1),
      b.is_featured ? 1 : 0,
      b.is_active === false ? 0 : 1,
      Number(b.sort_order) || 0
    );

  const row = db.prepare('SELECT * FROM spaces WHERE id = ?').get(info.lastInsertRowid);
  broadcastEvent('calendar_updated', { action: 'space_created', spaceId: row.id });
  res.status(201).json(parseSpaceRow(row));
});

router.put('/spaces/:id', (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const existing = db.prepare('SELECT * FROM spaces WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Espacio no encontrado.' });

  db.prepare(
    `UPDATE spaces SET
      name = ?, category = ?, short_description = ?, description = ?,
      capacity = ?, area_sqm = ?, floor_zone = ?,
      price_hour = ?, price_day = ?, price_month = ?, booking_mode = ?,
      amenities_json = ?, images_json = ?,
      min_duration_minutes = ?, max_duration_minutes = ?, slot_interval_minutes = ?, custom_durations_json = ?, simultaneous_units = ?,
      is_featured = ?, is_active = ?, sort_order = ?
    WHERE id = ?`
  ).run(
    b.name?.trim() || existing.name,
    b.category || existing.category,
    b.short_description ?? existing.short_description,
    b.description ?? existing.description,
    Number(b.capacity ?? existing.capacity),
    Number(b.area_sqm ?? existing.area_sqm),
    b.floor_zone ?? existing.floor_zone,
    Number(b.price_hour ?? existing.price_hour),
    Number(b.price_day ?? existing.price_day),
    Number(b.price_month ?? existing.price_month),
    b.booking_mode ?? existing.booking_mode,
    JSON.stringify(Array.isArray(b.amenities) ? b.amenities : safeJson(existing.amenities_json, [])),
    JSON.stringify(Array.isArray(b.images) ? b.images : safeJson(existing.images_json, [])),
    Number(b.min_duration_minutes ?? existing.min_duration_minutes ?? 0),
    Number(b.max_duration_minutes ?? existing.max_duration_minutes ?? 0),
    Number(b.slot_interval_minutes ?? existing.slot_interval_minutes ?? 0),
    JSON.stringify(
      Array.isArray(b.custom_durations)
        ? b.custom_durations.map(Number).filter(Boolean)
        : safeJson(existing.custom_durations_json, [])
    ),
    Math.max(1, Number(b.simultaneous_units ?? existing.simultaneous_units ?? 1)),
    b.is_featured !== undefined ? (b.is_featured ? 1 : 0) : existing.is_featured,
    b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
    Number(b.sort_order ?? existing.sort_order),
    id
  );

  const row = db.prepare('SELECT * FROM spaces WHERE id = ?').get(id);
  broadcastEvent('calendar_updated', { action: 'space_updated', spaceId: id });
  res.json(parseSpaceRow(row));
});

router.delete('/spaces/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM spaces WHERE id = ?').run(id);
  broadcastEvent('calendar_updated', { action: 'space_deleted', spaceId: id });
  res.json({ deleted: true });
});

/* ---------- Planes ---------- */

router.post('/plans', (req, res) => {
  const b = req.body || {};
  if (!b.name?.trim()) return res.status(400).json({ error: 'El nombre del plan es obligatorio.' });

  const info = db
    .prepare(
      `INSERT INTO plans (name, subtitle, price, billing_period, description, features_json, is_highlighted, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      b.name.trim(),
      b.subtitle || '',
      Number(b.price) || 0,
      b.billing_period || 'por mes',
      b.description || '',
      JSON.stringify(Array.isArray(b.features) ? b.features : []),
      b.is_highlighted ? 1 : 0,
      b.is_active === false ? 0 : 1,
      Number(b.sort_order) || 0
    );

  const row = db.prepare('SELECT * FROM plans WHERE id = ?').get(info.lastInsertRowid);
  broadcastEvent('settings_updated', { key: 'plans' });
  res.status(201).json({ ...row, features: safeJson(row.features_json, []), is_highlighted: Boolean(row.is_highlighted), is_active: Boolean(row.is_active) });
});

router.put('/plans/:id', (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const existing = db.prepare('SELECT * FROM plans WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Plan no encontrado.' });

  db.prepare(
    `UPDATE plans SET name = ?, subtitle = ?, price = ?, billing_period = ?, description = ?,
     features_json = ?, is_highlighted = ?, is_active = ?, sort_order = ? WHERE id = ?`
  ).run(
    b.name?.trim() || existing.name,
    b.subtitle ?? existing.subtitle,
    Number(b.price ?? existing.price),
    b.billing_period ?? existing.billing_period,
    b.description ?? existing.description,
    JSON.stringify(Array.isArray(b.features) ? b.features : safeJson(existing.features_json, [])),
    b.is_highlighted !== undefined ? (b.is_highlighted ? 1 : 0) : existing.is_highlighted,
    b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
    Number(b.sort_order ?? existing.sort_order),
    id
  );

  const row = db.prepare('SELECT * FROM plans WHERE id = ?').get(id);
  broadcastEvent('settings_updated', { key: 'plans' });
  res.json({ ...row, features: safeJson(row.features_json, []), is_highlighted: Boolean(row.is_highlighted), is_active: Boolean(row.is_active) });
});

router.delete('/plans/:id', (req, res) => {
  db.prepare('DELETE FROM plans WHERE id = ?').run(Number(req.params.id));
  broadcastEvent('settings_updated', { key: 'plans' });
  res.json({ deleted: true });
});

/* ---------- Amenidades, Testimonios y FAQs ---------- */

router.post('/amenities', (req, res) => {
  const { title, description = '', category = 'Servicios', sort_order = 0, is_active = true } = req.body || {};
  if (!title?.trim()) return res.status(400).json({ error: 'Título obligatorio.' });
  const info = db
    .prepare('INSERT INTO amenities (title, description, category, sort_order, is_active) VALUES (?, ?, ?, ?, ?)')
    .run(title.trim(), description, category, Number(sort_order) || 0, is_active ? 1 : 0);
  broadcastEvent('settings_updated', { key: 'amenities' });
  res.status(201).json(db.prepare('SELECT * FROM amenities WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/amenities/:id', (req, res) => {
  const id = Number(req.params.id);
  const { title, description, category, sort_order, is_active } = req.body || {};
  const ex = db.prepare('SELECT * FROM amenities WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'No encontrado.' });
  db.prepare('UPDATE amenities SET title = ?, description = ?, category = ?, sort_order = ?, is_active = ? WHERE id = ?').run(
    title ?? ex.title,
    description ?? ex.description,
    category ?? ex.category,
    Number(sort_order ?? ex.sort_order),
    is_active !== undefined ? (is_active ? 1 : 0) : ex.is_active,
    id
  );
  broadcastEvent('settings_updated', { key: 'amenities' });
  res.json(db.prepare('SELECT * FROM amenities WHERE id = ?').get(id));
});

router.delete('/amenities/:id', (req, res) => {
  db.prepare('DELETE FROM amenities WHERE id = ?').run(Number(req.params.id));
  broadcastEvent('settings_updated', { key: 'amenities' });
  res.json({ deleted: true });
});

router.post('/testimonials', (req, res) => {
  const { author_name, author_role = '', company = '', quote, sort_order = 0, is_active = true } = req.body || {};
  if (!author_name?.trim() || !quote?.trim()) return res.status(400).json({ error: 'Autor y testimonio obligatorios.' });
  const info = db
    .prepare('INSERT INTO testimonials (author_name, author_role, company, quote, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)')
    .run(author_name.trim(), author_role, company, quote.trim(), Number(sort_order) || 0, is_active ? 1 : 0);
  broadcastEvent('settings_updated', { key: 'testimonials' });
  res.status(201).json(db.prepare('SELECT * FROM testimonials WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/testimonials/:id', (req, res) => {
  const id = Number(req.params.id);
  const { author_name, author_role, company, quote, sort_order, is_active } = req.body || {};
  const ex = db.prepare('SELECT * FROM testimonials WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'No encontrado.' });
  db.prepare(
    'UPDATE testimonials SET author_name = ?, author_role = ?, company = ?, quote = ?, sort_order = ?, is_active = ? WHERE id = ?'
  ).run(
    author_name ?? ex.author_name,
    author_role ?? ex.author_role,
    company ?? ex.company,
    quote ?? ex.quote,
    Number(sort_order ?? ex.sort_order),
    is_active !== undefined ? (is_active ? 1 : 0) : ex.is_active,
    id
  );
  broadcastEvent('settings_updated', { key: 'testimonials' });
  res.json(db.prepare('SELECT * FROM testimonials WHERE id = ?').get(id));
});

router.delete('/testimonials/:id', (req, res) => {
  db.prepare('DELETE FROM testimonials WHERE id = ?').run(Number(req.params.id));
  broadcastEvent('settings_updated', { key: 'testimonials' });
  res.json({ deleted: true });
});

router.post('/faqs', (req, res) => {
  const { question, answer, sort_order = 0, is_active = true } = req.body || {};
  if (!question?.trim() || !answer?.trim()) return res.status(400).json({ error: 'Pregunta y respuesta obligatorias.' });
  const info = db
    .prepare('INSERT INTO faqs (question, answer, sort_order, is_active) VALUES (?, ?, ?, ?)')
    .run(question.trim(), answer.trim(), Number(sort_order) || 0, is_active ? 1 : 0);
  broadcastEvent('settings_updated', { key: 'faqs' });
  res.status(201).json(db.prepare('SELECT * FROM faqs WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/faqs/:id', (req, res) => {
  const id = Number(req.params.id);
  const { question, answer, sort_order, is_active } = req.body || {};
  const ex = db.prepare('SELECT * FROM faqs WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'No encontrado.' });
  db.prepare('UPDATE faqs SET question = ?, answer = ?, sort_order = ?, is_active = ? WHERE id = ?').run(
    question ?? ex.question,
    answer ?? ex.answer,
    Number(sort_order ?? ex.sort_order),
    is_active !== undefined ? (is_active ? 1 : 0) : ex.is_active,
    id
  );
  broadcastEvent('settings_updated', { key: 'faqs' });
  res.json(db.prepare('SELECT * FROM faqs WHERE id = ?').get(id));
});

router.delete('/faqs/:id', (req, res) => {
  db.prepare('DELETE FROM faqs WHERE id = ?').run(Number(req.params.id));
  broadcastEvent('settings_updated', { key: 'faqs' });
  res.json({ deleted: true });
});

/* ---------- Reservas y Bloqueos (con broadcast en tiempo real) ---------- */

router.post('/bookings', (req, res) => {
  const b = req.body || {};
  if (!b.customer_name?.trim() || !b.customer_email?.trim() || !b.booking_date) {
    return res.status(400).json({ error: 'Cliente, email y fecha son obligatorios.' });
  }

  const startTime = b.start_time || '09:00';
  const endTime = b.end_time || '18:00';
  const startMin = toMinutes(startTime);
  const endMin = toMinutes(endTime);
  if (endMin <= startMin) {
    return res.status(400).json({ error: 'La hora de fin debe ser posterior a la hora de inicio.' });
  }

  const spaceId = b.space_id ? Number(b.space_id) : null;
  const unitNum = Math.max(1, Number(b.unit_number) || 1);
  const computedDuration = Math.max(15, endMin - startMin);

  if (spaceId) {
    const existing = db
      .prepare(
        `SELECT id, start_time, end_time, booking_type FROM bookings
         WHERE space_id = ? AND unit_number = ? AND status IN ('pending', 'confirmed')
           AND (booking_date = ? OR (end_date != '' AND booking_date <= ? AND end_date >= ?))`
      )
      .all(spaceId, unitNum, b.booking_date, b.booking_date, b.booking_date);

    const hasConflict = existing.some((ex) => {
      if (ex.booking_type === 'daily' || ex.booking_type === 'monthly') return true;
      return startMin < toMinutes(ex.end_time) && toMinutes(ex.start_time) < endMin;
    });

    if (hasConflict) {
      return res.status(409).json({ error: `La unidad #${unitNum} ya tiene una reserva superpuesta en ese horario.` });
    }
  }

  const refCode = `CW-${Math.floor(1000 + Math.random() * 9000)}-${Date.now().toString().slice(-3)}`;
  const info = db
    .prepare(
      `INSERT INTO bookings (
        reference_code, space_id, plan_id, unit_number, customer_name, customer_email, customer_phone,
        company_name, booking_type, booking_date, end_date, start_time, end_time,
        duration_minutes, duration_units, guests, total_price, status, notes, admin_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      refCode,
      spaceId,
      b.plan_id ? Number(b.plan_id) : null,
      unitNum,
      b.customer_name.trim(),
      b.customer_email.trim(),
      b.customer_phone || '',
      b.company_name || '',
      b.booking_type || 'hourly',
      b.booking_date,
      b.end_date || b.booking_date,
      startTime,
      endTime,
      Number(b.duration_minutes) || computedDuration,
      Number(b.duration_units) || 1,
      Number(b.guests) || 1,
      Number(b.total_price) || 0,
      b.status || 'confirmed',
      b.notes || '',
      b.admin_notes || ''
    );

  const created = db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid);
  broadcastEvent('calendar_updated', { action: 'admin_booking_created', spaceId: created.space_id, date: created.booking_date });
  res.status(201).json(created);
});

router.patch('/bookings/:id', async (req, res) => {
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'Reserva no encontrada.' });

  const { status, admin_notes, booking_date, start_time, end_time, total_price, payment_status, payment_method } = req.body || {};
  const nextDate = booking_date ?? ex.booking_date;
  const nextStart = start_time ?? ex.start_time;
  const nextEnd = end_time ?? ex.end_time;
  const nextDuration =
    start_time || end_time
      ? Math.max(15, toMinutes(nextEnd) - toMinutes(nextStart))
      : ex.duration_minutes;
  const nextEndDate =
    booking_date && (!ex.end_date || ex.end_date === ex.booking_date)
      ? booking_date
      : ex.end_date;

  const nextPaymentStatus = payment_status ?? ex.payment_status ?? 'pending';
  const nextPaymentMethod = payment_method ?? ex.payment_method ?? 'online';
  const nextStatus =
    status !== undefined
      ? status
      : nextPaymentStatus === 'paid' && ex.status === 'pending'
      ? 'confirmed'
      : ex.status;

  db.prepare(
    `UPDATE bookings
     SET status = ?, admin_notes = ?, booking_date = ?, end_date = ?, start_time = ?, end_time = ?,
         duration_minutes = ?, total_price = ?, payment_status = ?, payment_method = ?
     WHERE id = ?`
  ).run(
    nextStatus,
    admin_notes ?? ex.admin_notes,
    nextDate,
    nextEndDate,
    nextStart,
    nextEnd,
    nextDuration,
    total_price !== undefined ? Number(total_price) : ex.total_price,
    nextPaymentStatus,
    nextPaymentMethod,
    id
  );

  const updated = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);

  if (nextPaymentStatus === 'paid' && ex.payment_status !== 'paid') {
    try {
      const spaceForEmail = updated.space_id ? db.prepare('SELECT * FROM spaces WHERE id = ?').get(updated.space_id) : null;
      const settings = getAllSettings();
      const emailRes = await sendBookingConfirmationEmail(updated, spaceForEmail, settings, 'payment_approved');
      db.prepare('UPDATE bookings SET confirmation_email_status = ? WHERE id = ?').run(emailRes.status, updated.id);
      updated.confirmation_email_status = emailRes.status;
    } catch {
      // ignore email error
    }
  }

  broadcastEvent('calendar_updated', { action: 'booking_updated', spaceId: updated.space_id, date: updated.booking_date });
  res.json(updated);
});

router.delete('/bookings/:id', (req, res) => {
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
  db.prepare('DELETE FROM bookings WHERE id = ?').run(id);
  broadcastEvent('calendar_updated', { action: 'booking_deleted', spaceId: ex?.space_id, date: ex?.booking_date });
  res.json({ deleted: true });
});

router.post('/blocked-slots', (req, res) => {
  const { space_id, block_date, start_time = '00:00', end_time = '23:59', reason = 'Mantenimiento' } = req.body || {};
  if (!space_id || !block_date) {
    return res.status(400).json({ error: 'Espacio y fecha son obligatorios.' });
  }
  const info = db
    .prepare('INSERT INTO blocked_slots (space_id, block_date, start_time, end_time, reason) VALUES (?, ?, ?, ?, ?)')
    .run(Number(space_id), block_date, start_time, end_time, reason);
  const created = db.prepare('SELECT * FROM blocked_slots WHERE id = ?').get(info.lastInsertRowid);
  broadcastEvent('calendar_updated', { action: 'slot_blocked', spaceId: Number(space_id), date: block_date });
  res.status(201).json(created);
});

router.delete('/blocked-slots/:id', (req, res) => {
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM blocked_slots WHERE id = ?').get(id);
  db.prepare('DELETE FROM blocked_slots WHERE id = ?').run(id);
  broadcastEvent('calendar_updated', { action: 'slot_unblocked', spaceId: ex?.space_id, date: ex?.block_date });
  res.json({ deleted: true });
});

/* ---------- Consultas / Visitas ---------- */

router.patch('/inquiries/:id', (req, res) => {
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM inquiries WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'Consulta no encontrada.' });

  const { status, admin_notes } = req.body || {};
  db.prepare('UPDATE inquiries SET status = ?, admin_notes = ? WHERE id = ?').run(
    status ?? ex.status,
    admin_notes ?? ex.admin_notes,
    id
  );
  res.json(db.prepare('SELECT * FROM inquiries WHERE id = ?').get(id));
});

router.delete('/inquiries/:id', (req, res) => {
  db.prepare('DELETE FROM inquiries WHERE id = ?').run(Number(req.params.id));
  res.json({ deleted: true });
});

export default router;
